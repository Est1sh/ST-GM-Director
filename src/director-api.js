/**
 * Generic OpenAI-compatible API client for ST-GM-Director (Public).
 *
 * - Defaults to standard OpenAI-compatible payload (zero non-standard params unless enabled).
 * - Supports SillyTavern backend proxy (zero CORS) AND optional direct browser fetch.
 * - Supports multiple named API profiles (separate endpoints/models for Stage A & Stage B).
 * - Supports optional custom extra body JSON and extra headers JSON.
 * - Supports SSE streaming capturing both `reasoning_content` and `content`.
 */

import { ACU_FETCH_MARK } from './compat-bridges.js';

const ST_GENERATE_URL = '/api/backends/chat-completions/generate';
const ST_STATUS_URL = '/api/backends/chat-completions/status';

// Lightweight per-endpoint circuit breaker: trips after 3 consecutive timeout/network stalls within 60s.
const circuits = new Map();
const CIRCUIT_OPEN_MS = 60000;
const SAFETY_BLOCK_RE = /\b(?:PROHIBITED_CONTENT|BLOCK_REASON|blockReason|content_filter|RECITATION)\b|违反.*(?:安全|使用).*政策/i;

function getCircuitBucket(key = '__default__') {
    const k = String(key || '__default__');
    if (!circuits.has(k)) circuits.set(k, { consecutiveTimeouts: 0, openUntil: 0 });
    return circuits.get(k);
}

export function isDirectorCircuitOpen(now = Date.now(), key = '__default__') {
    const b = circuits.get(String(key || '__default__'));
    return Boolean(b && b.openUntil > now);
}

export function resetDirectorCircuit(key = null) {
    if (key === null || key === undefined || key === '') {
        circuits.clear();
        return;
    }
    circuits.delete(String(key));
}

function recordCircuitSuccess(key = '__default__') {
    const b = circuits.get(String(key || '__default__'));
    if (b) {
        b.consecutiveTimeouts = 0;
        b.openUntil = 0;
    }
}

function recordCircuitTimeout(key = '__default__', now = Date.now()) {
    const b = getCircuitBucket(key);
    b.consecutiveTimeouts++;
    if (b.consecutiveTimeouts >= 3) {
        b.openUntil = now + CIRCUIT_OPEN_MS;
    }
}

export const LONG_TIMEOUT_NO_RETRY_SEC = 90;
export const MAX_TIMEOUT_SEC = 1800;

export function normalizeTimeoutSec(raw, fallback = 360) {
    if (raw === '' || raw === null || raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    if (n <= 0) return 0;
    return Math.max(15, Math.min(MAX_TIMEOUT_SEC, Math.floor(n)));
}

/**
 * Runs a single direct JSON POST inside an isolated Blob Web Worker (bypasses page-level
 * `window.fetch` interceptors). Returns null when Worker/Blob is unavailable so caller falls back.
 */
async function fetchViaIsolatedWorker(url, { method = 'POST', headers = {}, body = '', timeoutMs = 120000, signal = null } = {}) {
    if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function') {
        return null;
    }
    const workerCode = [
        'self.onmessage = async (ev) => {',
        '  const { url, method, headers, body, timeoutMs } = ev.data;',
        '  const ctrl = new AbortController();',
        '  const t = timeoutMs > 0 ? setTimeout(() => ctrl.abort(), timeoutMs) : null;',
        '  try {',
        '    const r = await fetch(url, { method, headers, body, signal: ctrl.signal });',
        '    const text = await r.text();',
        '    self.postMessage({ ok: true, status: r.status, contentType: r.headers.get("content-type") || "", text });',
        '  } catch (err) {',
        '    self.postMessage({ ok: false, aborted: ctrl.signal.aborted, message: String(err && err.message || err) });',
        '  } finally { if (t !== null) clearTimeout(t); }',
        '};',
    ].join('\n');
    const blobUrl = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
    let worker = null;
    try {
        worker = new Worker(blobUrl);
        return await new Promise((resolve, reject) => {
            const cleanup = () => {
                signal?.removeEventListener('abort', onAbort);
                worker?.terminate();
                URL.revokeObjectURL(blobUrl);
            };
            const onAbort = () => {
                cleanup();
                reject(new DirectorApiError('请求已取消', { retryable: false }));
            };
            if (signal?.aborted) { onAbort(); return; }
            signal?.addEventListener('abort', onAbort, { once: true });
            worker.onmessage = ev => {
                cleanup();
                const d = ev.data || {};
                if (!d.ok) {
                    reject(new DirectorApiError(d.aborted ? '请求超时' : (d.message || 'Worker 请求失败'), { retryable: true, isTimeout: Boolean(d.aborted) }));
                    return;
                }
                resolve({
                    ok: d.status >= 200 && d.status < 300,
                    status: d.status,
                    headers: { get: k => (String(k || '').toLowerCase() === 'content-type' ? d.contentType : '') },
                    text: async () => d.text,
                    body: null,
                });
            };
            worker.onerror = () => {
                cleanup();
                resolve(null); // Signal graceful fallback to regular fetchImpl
            };
            worker.postMessage({ url, method, headers, body, timeoutMs });
        });
    } catch {
        worker?.terminate();
        URL.revokeObjectURL(blobUrl);
        return null;
    }
}

export class DirectorApiError extends Error {
    constructor(message, { status = undefined, retryable = true, isTimeout = false } = {}) {
        super(message);
        this.name = 'DirectorApiError';
        this.status = status;
        this.retryable = retryable;
        this.isTimeout = isTimeout;
    }
}

export function normalizeBaseUrl(url) {
    const u = String(url ?? '').trim().replace(/\/+$/, '');
    if (!u) return '';
    if (/\/chat\/completions$/i.test(u)) return u.replace(/\/chat\/completions$/i, '');
    if (/\/models$/i.test(u)) return u.replace(/\/models$/i, '');
    if (/^https?:\/\/[^/?#]+$/i.test(u)) return `${u}/v1`;
    return u;
}

function alternateBaseUrl(url) {
    return /\/v1$/i.test(url) ? url.replace(/\/v1$/i, '') : `${url}/v1`;
}

export function parseOptionalJsonObject(raw, fieldLabel = 'JSON') {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return {};
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch {
        throw new DirectorApiError(`${fieldLabel} 格式无效，请填写合法 JSON 对象`, { retryable: false });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new DirectorApiError(`${fieldLabel} 必须是 JSON 对象（如 {"key":"value"}）`, { retryable: false });
    }
    return parsed;
}

export function extractModelIdsFromResponse(data) {
    const rawList = Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.models)
            ? data.models
            : Array.isArray(data)
                ? data
                : [];
    const seen = new Set();
    const ids = [];
    for (const item of rawList) {
        const id = typeof item === 'string'
            ? item.trim()
            : String(item?.id || item?.name || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
    }
    ids.sort((a, b) => a.localeCompare(b));
    return ids;
}

export function createDefaultApiProfile(overrides = {}) {
    return {
        id: overrides.id || 'default',
        name: overrides.name || '默认接口配置',
        apiUrl: String(overrides.apiUrl || ''),
        apiKey: String(overrides.apiKey || ''),
        model: String(overrides.model || ''),
        transport: overrides.transport === 'direct' ? 'direct' : 'proxy', // proxy | direct
        reasoningEffort: ['off', 'low', 'medium', 'high', 'xhigh'].includes(overrides.reasoningEffort)
            ? overrides.reasoningEffort
            : 'medium',
        extraHeadersJson: String(overrides.extraHeadersJson || ''),
        extraBodyJson: String(overrides.extraBodyJson || ''),
    };
}

export function resolveApiProfile(settings = {}, profileId = '') {
    const profiles = Array.isArray(settings.apiProfiles) && settings.apiProfiles.length > 0
        ? settings.apiProfiles
        : [createDefaultApiProfile({
            id: 'default',
            name: '默认接口配置',
            apiUrl: settings.apiUrl || '',
            apiKey: settings.apiKey || '',
            model: settings.model || '',
            reasoningEffort: settings.reasoningEffort || 'medium',
        })];
    const targetId = String(profileId || settings.activeProfileId || 'default');
    return profiles.find(p => p && p.id === targetId) || profiles[0];
}

export function buildDirectorRequestBody(config, messages) {
    const baseUrl = normalizeBaseUrl(config.apiUrl);
    if (!baseUrl) {
        throw new DirectorApiError('请先填写 API Base URL', { retryable: false });
    }
    const model = String(config.model || '').trim();
    if (!model) {
        throw new DirectorApiError('请先填写或拉取模型名称', { retryable: false });
    }

    const extraBody = parseOptionalJsonObject(config.extraBodyJson, '自定义请求体');
    const extraHeaders = parseOptionalJsonObject(config.extraHeadersJson, '自定义请求头');
    const effort = String(config.reasoningEffort || 'off').trim().toLowerCase();
    const useEffort = ['low', 'medium', 'high', 'xhigh'].includes(effort);
    const bodyExtras = { ...extraBody };
    if (config.responseFormat === 'json_object' && !bodyExtras.response_format && !bodyExtras.tools) {
        bodyExtras.response_format = { type: 'json_object' };
    }
    if (useEffort && bodyExtras.reasoning_effort === undefined) {
        bodyExtras.reasoning_effort = effort;
    }

    const common = {
        model,
        messages,
        temperature: Number.isFinite(Number(config.temperature)) ? Number(config.temperature) : 0.7,
        max_tokens: Number.isFinite(Number(config.maxTokens)) ? Math.max(512, Math.floor(Number(config.maxTokens))) : 8192,
        stream: config.stream !== false,
    };

    if (config.transport === 'direct') {
        return {
            __direct: true,
            url: `${baseUrl}/chat/completions`,
            headers: {
                'Content-Type': 'application/json',
                ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
                ...extraHeaders,
            },
            payload: { ...common, ...bodyExtras },
        };
    }

    const hasCustomFields = Object.keys(bodyExtras).length > 0 || Object.keys(extraHeaders).length > 0;
    if (hasCustomFields) {
        const headers = {
            ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
            ...extraHeaders,
        };
        return {
            chat_completion_source: 'custom',
            custom_url: baseUrl,
            custom_include_headers: JSON.stringify(headers),
            custom_include_body: JSON.stringify(bodyExtras),
            ...common,
        };
    }

    return {
        chat_completion_source: 'openai',
        reverse_proxy: baseUrl,
        proxy_password: config.apiKey || '',
        ...common,
    };
}

export function extractContentAndReasoningFromJson(data) {
    if (typeof data === 'string') return { content: data.trim(), reasoning: '' };
    if (!data || typeof data !== 'object') return { content: '', reasoning: '' };
    if (data.error) {
        const msg = typeof data.error === 'string' ? data.error : data.error.message || 'API 返回错误';
        throw new DirectorApiError(msg, { retryable: !SAFETY_BLOCK_RE.test(msg) });
    }
    const choice = data.choices?.[0];
    let content = '';
    let reasoning = '';
    let finishReason = '';

    if (choice) {
        if (typeof choice.finish_reason === 'string') finishReason = choice.finish_reason;
        if (typeof choice.message?.content === 'string') content = choice.message.content;
        else if (Array.isArray(choice.message?.content)) {
            content = choice.message.content.map(p => (typeof p === 'string' ? p : p?.text ?? '')).join('');
        } else if (typeof choice.text === 'string') {
            content = choice.text;
        }
        const toolArgs = Array.isArray(choice.message?.tool_calls) && choice.message.tool_calls.length > 0
            ? choice.message.tool_calls
                .map(tc => (typeof tc?.function?.arguments === 'string' ? tc.function.arguments : ''))
                .find(a => a.trim()) || ''
            : '';
        content = selectPrimaryPayload(content, toolArgs, finishReason);
        if (typeof choice.message?.reasoning_content === 'string') {
            reasoning = choice.message.reasoning_content;
        } else if (typeof choice.message?.reasoning === 'string') {
            reasoning = choice.message.reasoning;
        }
    } else if (typeof data.content === 'string') {
        content = data.content;
    }

    return { content: content.trim(), reasoning: reasoning.trim(), finishReason };
}

export function parseSseLine(line) {
    const trimmed = String(line ?? '').trim();
    if (!trimmed || !trimmed.startsWith('data:')) return null;
    const payload = trimmed.slice(5).trim();
    if (!payload) return null;
    if (payload === '[DONE]') return { done: true };
    let json;
    try {
        json = JSON.parse(payload);
    } catch {
        return null;
    }
    if (json?.error) {
        const msg = typeof json.error === 'string' ? json.error : json.error.message || '流式接口返回错误';
        throw new DirectorApiError(msg, { retryable: !SAFETY_BLOCK_RE.test(msg) });
    }
    const flattenText = val => {
        if (typeof val === 'string') return val;
        if (Array.isArray(val)) return val.map(p => (typeof p === 'string' ? p : p?.text ?? '')).join('');
        return '';
    };
    const delta = json?.choices?.[0]?.delta;
    const msgObj = json?.choices?.[0]?.message;
    const contentChunk = flattenText(delta?.content)
        || flattenText(msgObj?.content)
        || (typeof json?.choices?.[0]?.text === 'string' ? json.choices[0].text : '');
    const reasoningChunk = typeof delta?.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta?.reasoning === 'string'
            ? delta.reasoning
            : typeof msgObj?.reasoning_content === 'string'
                ? msgObj.reasoning_content
                : typeof msgObj?.reasoning === 'string'
                    ? msgObj.reasoning
                    : '';
    const extractToolCallArgs = calls => {
        if (!Array.isArray(calls)) return '';
        let out = '';
        for (const tc of calls) {
            if (typeof tc?.function?.arguments === 'string') out += tc.function.arguments;
        }
        return out;
    };
    const toolCallChunk = extractToolCallArgs(delta?.tool_calls) || extractToolCallArgs(msgObj?.tool_calls);
    const finishReason = typeof json?.choices?.[0]?.finish_reason === 'string' ? json.choices[0].finish_reason : '';
    return { done: false, contentChunk, reasoningChunk, toolCallChunk, finishReason };
}

function looksLikeSsePayload(text) {
    const lines = String(text ?? '').split(/\r\n?|\n/).map(line => line.trim());
    const firstDataLine = lines.find(line => line && !line.startsWith(':'));
    if (!firstDataLine) return false;
    if (/^data:\s*(?:\{|\[DONE\])/i.test(firstDataLine)) return true;
    return /^event:/i.test(firstDataLine) && lines.some(line => /^data:\s*(?:\{|\[DONE\])/i.test(line));
}

export async function readSseDirectorStream(resp, { onProgress = null, onActivity = null } = {}) {
    const reader = resp.body?.getReader?.();
    if (!reader && !resp.text) return extractContentAndReasoningFromJson(await resp.json());
    const decoder = reader ? new TextDecoder() : null;
    let buf = '';
    let content = '';
    let reasoning = '';
    let toolArgs = '';
    let finishReason = '';
    let eof = false;

    const handleLine = line => {
        const parsed = parseSseLine(line);
        if (!parsed || parsed.done) return parsed?.done;
        if (parsed.reasoningChunk) reasoning += parsed.reasoningChunk;
        if (parsed.contentChunk) content += parsed.contentChunk;
        if (parsed.toolCallChunk) toolArgs += parsed.toolCallChunk;
        if (parsed.finishReason) finishReason = parsed.finishReason;
        if ((parsed.reasoningChunk || parsed.contentChunk || parsed.toolCallChunk) && typeof onProgress === 'function') {
            try {
                onProgress({ contentChars: content.length + toolArgs.length, reasoningChars: reasoning.length });
            } catch {
                // Ignore progress errors
            }
        }
    };

    try {
        while (reader) {
            const { done, value } = await reader.read();
            if (done) { eof = true; break; }
            if (typeof onActivity === 'function') {
                try { onActivity(); } catch { /* ignore timer hook errors */ }
            }
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split(/\r\n?|\n/);
            buf = lines.pop() ?? '';
            if (lines.some(handleLine)) break;
        }
        if (!reader || eof) {
            buf += reader ? decoder.decode() : await resp.text();
            if (!reader && buf.trimStart().startsWith('{')) {
                return extractContentAndReasoningFromJson(JSON.parse(buf));
            }
            buf.split(/\r\n?|\n/).some(handleLine);
        }
    } finally {
        if (reader && !eof) reader.cancel().catch(() => {});
        reader?.releaseLock?.();
    }

    const finalContent = selectPrimaryPayload(content, toolArgs, finishReason);
    return { content: finalContent, reasoning: reasoning.trim(), finishReason };
}

function selectPrimaryPayload(content, toolArgs, finishReason = '') {
    const text = String(content ?? '').trim();
    const args = String(toolArgs ?? '').trim();
    if (!args) return text;
    if (!text) return args;
    if (args === '{}' || args === '""') return text;
    if (finishReason === 'tool_calls' || args.length >= text.length) {
        return args;
    }
    return text;
}

export async function fetchDirectorModels({
    apiUrl,
    apiKey,
    transport = 'proxy',
    extraHeadersJson = '',
    timeoutSec = 25,
    getRequestHeaders = null,
    fetchImpl = fetch,
} = {}) {
    const baseUrl = normalizeBaseUrl(apiUrl);
    if (!baseUrl) throw new DirectorApiError('请先填写 API Base URL 再拉取模型', { retryable: false });
    const extraHeaders = parseOptionalJsonObject(extraHeadersJson, '自定义请求头');

    const tryFetch = async url => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Math.max(5000, timeoutSec * 1000));
        try {
            const resp = transport === 'direct'
                ? await fetchImpl(`${url}/models`, {
                    method: 'GET',
                    headers: {
                        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                        ...extraHeaders,
                    },
                    signal: ctrl.signal,
                })
                : await fetchImpl(ST_STATUS_URL, {
                    method: 'POST',
                    headers: typeof getRequestHeaders === 'function' ? getRequestHeaders() : { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        chat_completion_source: 'openai',
                        reverse_proxy: url,
                        proxy_password: apiKey || '',
                    }),
                    signal: ctrl.signal,
                });
            if (!resp.ok) {
                const txt = await resp.text().catch(() => '');
                throw new DirectorApiError(`拉取模型失败 (${resp.status}): ${txt.slice(0, 180)}`, { status: resp.status, retryable: resp.status >= 500 });
            }
            const rawText = await resp.text().catch(() => '');
            let data;
            try {
                data = JSON.parse(rawText);
            } catch {
                throw new DirectorApiError('接口返回非 JSON 内容（可能 URL 填错或被网关拦截）', { status: resp.status, retryable: false });
            }
            if (data?.error) {
                throw new DirectorApiError(typeof data.error === 'string' ? data.error : data.error.message || '接口返回错误', { retryable: false });
            }
            return extractModelIdsFromResponse(data);
        } finally {
            clearTimeout(timer);
        }
    };

    const models = await tryFetch(baseUrl).catch(async err => {
        if (err?.status === 401 || err?.status === 403) throw err;
        const alt = alternateBaseUrl(baseUrl);
        if (alt !== baseUrl) {
            return tryFetch(alt).catch(altErr => {
                if (altErr?.status === 404 && err?.status && err.status !== 404) throw err;
                throw altErr;
            });
        }
        throw err;
    });
    if (models.length === 0) {
        const alt = alternateBaseUrl(baseUrl);
        if (alt !== baseUrl) {
            const altModels = await tryFetch(alt).catch(() => []);
            if (altModels.length > 0) return altModels;
        }
    }
    return models;
}

export async function testDirectorConnection(config, { getRequestHeaders = null, fetchImpl = fetch } = {}) {
    const startAt = Date.now();
    const res = await singleGenerateCall(
        { ...config, maxTokens: 1024, reasoningEffort: 'off', stream: false, circuitBreaker: false, timeoutSec: Math.min(30, normalizeTimeoutSec(config.timeoutSec, 25) || 25) },
        [{ role: 'user', content: 'Ping. Reply with OK.' }],
        { getRequestHeaders, fetchImpl },
    );
    if (!res.content) {
        if (res.reasoning) {
            return {
                ok: true,
                latencyMs: Date.now() - startAt,
                replyPreview: '（仅返回思考内容，接口已连通）',
            };
        }
        throw new DirectorApiError('接口未返回有效回复，请检查模型和接口地址', { retryable: false });
    }
    return {
        ok: true,
        latencyMs: Date.now() - startAt,
        replyPreview: String(res.content || '').slice(0, 60),
    };
}

async function singleGenerateCall(config, messages, { signal, getRequestHeaders, onProgress, fetchImpl = fetch } = {}) {
    const circuitKey = `${normalizeBaseUrl(config?.apiUrl) || 'proxy'}::${String(config?.model || '').trim()}`;
    if (config?.circuitBreaker !== false && isDirectorCircuitOpen(Date.now(), circuitKey)) {
        throw new DirectorApiError('连续超时，60s 熔断保护中（跳过本次后台调用，稍后自动恢复）', { retryable: false });
    }
    const built = buildDirectorRequestBody(config, messages);
    const timeoutSec = normalizeTimeoutSec(config.timeoutSec, 120);
    const ctrl = new AbortController();
    let timedOut = false;

    const onExtAbort = () => ctrl.abort();
    if (signal?.aborted) onExtAbort();
    else signal?.addEventListener('abort', onExtAbort, { once: true });

    let timer = null;
    const resetTimer = () => {
        if (timeoutSec <= 0) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            timedOut = true;
            ctrl.abort();
        }, timeoutSec * 1000);
    };
    resetTimer();

    try {
        const isDirect = Boolean(built.__direct);
        const targetUrl = isDirect ? built.url : ST_GENERATE_URL;
        const headers = isDirect
            ? built.headers
            : (typeof getRequestHeaders === 'function' ? getRequestHeaders() : { 'Content-Type': 'application/json' });
        const payload = isDirect ? built.payload : built;
        const serializedBody = JSON.stringify(payload);

        let resp = null;
        if (isDirect && !payload.stream && config?.useIsolatedWorker === true) {
            resp = await fetchViaIsolatedWorker(targetUrl, {
                method: 'POST',
                headers,
                body: serializedBody,
                timeoutMs: timeoutSec > 0 ? timeoutSec * 1000 : 0,
                signal: ctrl.signal,
            });
        }
        if (!resp) {
            const fetchInit = {
                method: 'POST',
                headers,
                body: serializedBody,
                signal: ctrl.signal,
                ...(!isDirect && config?.compatAcuMark !== false ? { [ACU_FETCH_MARK]: true } : {}),
            };
            resp = await fetchImpl(targetUrl, fetchInit);
        }
        if (!resp.ok) {
            const txt = await resp.text().catch(() => '');
            const retryable = !SAFETY_BLOCK_RE.test(txt) && (resp.status === 429 || resp.status >= 500 || resp.status === 408);
            const effortHint = (resp.status === 400 && /reasoning_effort|unknown parameter|unrecognized/i.test(txt))
                ? '（提示：当前模型/中转可能不支持 reasoning_effort，请切回 off 重试）'
                : '';
            throw new DirectorApiError(`请求失败 (${resp.status}): ${txt.slice(0, 220)}${effortHint}`, { status: resp.status, retryable });
        }
        const ctype = String(resp.headers?.get?.('content-type') || '').toLowerCase();
        if (ctype.includes('text/event-stream')) {
            resetTimer();
            const streamRes = await readSseDirectorStream(resp, { onProgress, onActivity: resetTimer });
            recordCircuitSuccess(circuitKey);
            return streamRes;
        }
        const rawBodyText = await resp.text();
        if (/^\s*<(?:!doctype\s+html|html|head|body)\b/i.test(rawBodyText)) {
            throw new DirectorApiError('接口返回 HTML 网页，请检查接口地址或网关状态', { retryable: false });
        }
        if (looksLikeSsePayload(rawBodyText)) {
            const streamRes = await readSseDirectorStream({ body: null, text: async () => rawBodyText }, { onProgress });
            recordCircuitSuccess(circuitKey);
            return streamRes;
        }
        let data;
        try {
            data = JSON.parse(rawBodyText);
        } catch {
            throw new DirectorApiError(`接口返回非 JSON/SSE 文本: ${rawBodyText.slice(0, 180)}`, { retryable: false });
        }
        recordCircuitSuccess(circuitKey);
        return extractContentAndReasoningFromJson(data);
    } catch (err) {
        if (timedOut || err?.isTimeout) {
            recordCircuitTimeout(circuitKey);
            const noAutoRetry = timeoutSec >= LONG_TIMEOUT_NO_RETRY_SEC;
            if (err instanceof DirectorApiError && err.isTimeout) {
                if (noAutoRetry) err.retryable = false;
                throw err;
            }
            const msg = noAutoRetry
                ? `请求超时 (>${timeoutSec}s，长耗时已停止自动重试防重复计费；慢模型可将超时设为 0 不限)`
                : `请求超时 (>${timeoutSec}s)`;
            throw new DirectorApiError(msg, { retryable: !noAutoRetry, isTimeout: true });
        }
        if (ctrl.signal.aborted) throw new DirectorApiError('请求已取消', { retryable: false });
        if (err instanceof DirectorApiError) throw err;
        recordCircuitTimeout(circuitKey);
        throw new DirectorApiError(err?.message || String(err), { retryable: true });
    } finally {
        if (timer) clearTimeout(timer);
        signal?.removeEventListener('abort', onExtAbort);
    }
}

function waitForRetry(ms, signal) {
    if (signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
        const finish = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, ms);
        signal?.addEventListener('abort', finish, { once: true });
    });
}

export async function callDirectorWithRetry(config, messages, {
    validateAndParse = null,
    onBuildRetryMessages = null,
    signal = null,
    getRequestHeaders = null,
    onProgress = null,
    onRetry = null,
    fetchImpl = fetch,
    sleepFn = waitForRetry,
    baseDelayMs = 2000,
} = {}) {
    const maxRetries = Math.max(0, Math.min(5, Math.floor(Number(config.autoRetryCount ?? 0))));
    let lastError = null;
    const startAt = Date.now();

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (signal?.aborted) {
            throw new DirectorApiError('请求已取消', { retryable: false });
        }
        let attemptMessages = messages;
        if (attempt > 0) {
            const delayMs = baseDelayMs * (2 ** (attempt - 1));
            if (typeof onRetry === 'function') {
                onRetry({
                    attempt,
                    maxRetries,
                    delayMs,
                    reason: lastError?.message || '未知错误',
                    isValidationError: Boolean(lastError?.isValidationError),
                });
            }
            if (typeof onBuildRetryMessages === 'function' && lastError?.isValidationError) {
                attemptMessages = onBuildRetryMessages(messages, lastError, attempt) || messages;
            }
            await sleepFn(delayMs, signal);
            if (signal?.aborted) {
                throw new DirectorApiError('请求已取消', { retryable: false });
            }
        }
        let attemptMeta = null;
        try {
            const result = await singleGenerateCall(config, attemptMessages, {
                signal,
                getRequestHeaders,
                onProgress,
                fetchImpl,
            });
            attemptMeta = {
                finishReason: result.finishReason || '',
                rawChars: String(result.content ?? '').length,
                reasoningChars: String(result.reasoning ?? '').length,
                rawPreview: (() => { const t = String(result.content ?? ''); return t.length <= 12000 ? t : `${t.slice(0, 4000)}\n\n... [已省略中间 ${t.length - 8000} 字] ...\n\n${t.slice(-4000)}`; })(),
            };
            const parsed = typeof validateAndParse === 'function'
                ? validateAndParse(result.content, result.reasoning, {
                    finishReason: result.finishReason || '',
                    maxTokens: config.maxTokens,
                    reasoningChars: (result.reasoning || '').length,
                })
                : result;
            return {
                parsed,
                rawContent: result.content,
                rawReasoning: result.reasoning,
                attempts: attempt + 1,
                latencyMs: Date.now() - startAt,
            };
        } catch (err) {
            if (err && typeof err === 'object' && attemptMeta) {
                err.finishReason = attemptMeta.finishReason;
                err.rawChars = attemptMeta.rawChars;
                err.reasoningChars = attemptMeta.reasoningChars;
                err.rawPreview = attemptMeta.rawPreview;
            }
            lastError = err;
            if (err?.isRefusal || err?.isContentFilter) break;
            if (err instanceof DirectorApiError && !err.retryable) break;
            if (attempt >= maxRetries) break;
        }
    }

    throw lastError || new DirectorApiError('调用失败');
}
