/**
 * In-memory rolling runtime log store for ST-GM-Director (Stage A / Stage B / API).
 *
 * - Keeps at most 60 entries purely in RAM (never bloats chat `.jsonl` archives).
 * - Automatically redacts API keys, Bearer tokens, and auth headers.
 * - Separates sanitized sharing output (no rawPreview) from full local debugging output.
 */

export const MAX_RUNTIME_LOG_ENTRIES = 60;
export const MAX_LOG_RAW_PREVIEW_CHARS = 12000;

/**
 * Formats an ISO timestamp string into local wall-clock time.
 * Keeps `entry.at` stored as canonical UTC ISO while presenting local time in UI/exports.
 */
export function formatLocalLogTime(iso, { withDate = false, withOffset = false } = {}) {
    const raw = String(iso ?? '').trim();
    if (!raw) return '';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return withDate ? raw : raw.slice(11, 19);
    const pad = n => String(n).padStart(2, '0');
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    let out = withDate ? `${date} ${time}` : time;
    if (withOffset) {
        const offsetMin = -d.getTimezoneOffset();
        const sign = offsetMin >= 0 ? '+' : '-';
        const abs = Math.abs(offsetMin);
        out += `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
    }
    return out;
}

export function clipLogRawPreview(raw, maxChars = MAX_LOG_RAW_PREVIEW_CHARS) {
    const text = String(raw ?? '');
    if (!text || text.length <= maxChars) return text;
    const head = Math.min(4000, Math.floor(maxChars * 0.45));
    const tail = Math.min(4000, Math.floor(maxChars * 0.45));
    const omitted = Math.max(0, text.length - head - tail);
    return `${text.slice(0, head)}\n\n... [已省略中间 ${omitted} 字，保留头 ${head} + 尾 ${tail} 字便于排查截断/缺闭合标签] ...\n\n${text.slice(text.length - tail)}`;
}

export function buildParseFailureHint(e = {}) {
    const isParseOrTrunc = e.event === 'validation_failed'
        || e.finishReason === 'length'
        || /解析|格式|缺少|闭合|标签|JSON|XML/i.test(String(e.summary || ''));
    if (!isParseOrTrunc) return '';
    return '排查建议：① 检查当前模型是否过小或遵循长结构协议不稳定（弱模型/部分中转易漏标签）；② 若 finish=length 说明输出被截断，请调高 max_tokens 或降低推理预算；③ 可在「接口与高级」尝试切换输出格式（支持原生 JSON Mode 时选 json_object 最稳，否则优先 xml，尽量避免纯文本 json）；④ 若多次重试后确认原文勉强可用、仅略微缺栏目或格式偏松，可开启「宽松解析模式」（在「接口与高级 → 导演输出格式」紧邻下方；注：开启后效果通常仍在，但前端上的评分、风险等部分面板字段可能解析不出来或显示缺失，且无法修复 length 截断或空回复）。';
}

export function redactLogSecret(raw) {
    const s = String(raw ?? '');
    if (!s) return '';
    return s
        .replace(/Bearer\s+[A-Za-z0-9._~+/-]{8,}/gi, 'Bearer [REDACTED]')
        .replace(/\bsk-[A-Za-z0-9_-]{12,}/g, 'sk-[REDACTED]')
        .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, 'AIza[REDACTED]')
        .replace(/\b(?:ghp|github_pat)_[A-Za-z0-9_]{16,}/g, '[REDACTED_TOKEN]')
        .replace(/(["']?(?:authorization|x-api-key|api[-_]?key|proxy_password)["']?\s*[:=]\s*["']?)[^"',\s}\]]+/gi, '$1[REDACTED]');
}

export function createRuntimeLogStore({ maxEntries = MAX_RUNTIME_LOG_ENTRIES } = {}) {
    const cap = Math.max(10, Math.min(200, Math.floor(Number(maxEntries) || MAX_RUNTIME_LOG_ENTRIES)));
    let seq = 0;
    const entries = [];
    const listeners = new Set();

    const notify = () => {
        for (const fn of listeners) {
            try {
                fn(entries);
            } catch {
                // Ignore subscriber errors
            }
        }
    };

    function add({
        stage = 'A',
        level = 'info',
        event = 'info',
        model = '',
        latencyMs = null,
        attempts = null,
        finishReason = '',
        rawChars = null,
        reasoningChars = null,
        summary = '',
        issues = [],
        rawPreview = '',
    } = {}) {
        const entry = {
            id: ++seq,
            at: new Date().toISOString(),
            stage: String(stage || 'A').toUpperCase(),
            level: ['info', 'ok', 'warn', 'error'].includes(level) ? level : 'info',
            event: String(event || 'info'),
            model: String(model || '').slice(0, 120),
            latencyMs: Number.isFinite(Number(latencyMs)) ? Math.round(Number(latencyMs)) : null,
            attempts: Number.isFinite(Number(attempts)) ? Math.floor(Number(attempts)) : null,
            finishReason: String(finishReason || ''),
            rawChars: Number.isFinite(Number(rawChars)) ? Math.floor(Number(rawChars)) : null,
            reasoningChars: Number.isFinite(Number(reasoningChars)) ? Math.floor(Number(reasoningChars)) : null,
            summary: redactLogSecret(summary).slice(0, 1600),
            issues: Array.isArray(issues) ? issues.map(i => redactLogSecret(i).slice(0, 320)).filter(Boolean) : [],
            rawPreview: rawPreview ? clipLogRawPreview(redactLogSecret(rawPreview), MAX_LOG_RAW_PREVIEW_CHARS) : '',
        };
        entries.unshift(entry);
        if (entries.length > cap) entries.length = cap;
        notify();
        return entry;
    }

    function list({ errorsOnly = false } = {}) {
        if (errorsOnly) return entries.filter(e => e.level === 'error' || e.level === 'warn');
        return entries.slice();
    }

    function clear() {
        entries.length = 0;
        notify();
    }

    function countErrors() {
        return entries.filter(e => e.level === 'error').length;
    }

    function subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    function formatEntryLine(e, { includeRaw = false } = {}) {
        const meta = [
            `[${formatLocalLogTime(e.at, { withDate: true, withOffset: true })}]`,
            `[Stage ${e.stage}]`,
            `[${e.level.toUpperCase()}/${e.event}]`,
            e.model ? `model=${e.model}` : '',
            e.latencyMs !== null ? `${e.latencyMs}ms` : '',
            e.attempts !== null ? `try=${e.attempts}` : '',
            e.finishReason ? `finish=${e.finishReason}` : '',
            e.rawChars !== null ? `out=${e.rawChars}c` : '',
            e.reasoningChars !== null ? `think=${e.reasoningChars}c` : '',
        ].filter(Boolean).join(' ');
        const lines = [`${meta}\n  ${e.summary}`];
        const hint = buildParseFailureHint(e);
        if (hint) lines.push(`  ${hint}`);
        if (e.issues?.length) {
            lines.push(`  issues:\n${e.issues.map((it, idx) => `    ${idx + 1}. ${it}`).join('\n')}`);
        }
        if (includeRaw && e.rawPreview) {
            lines.push(`  --- rawPreview (<= ${MAX_LOG_RAW_PREVIEW_CHARS}c, local debug only) ---\n${e.rawPreview}`);
        }
        return lines.join('\n');
    }

    function formatSanitizedText({ limit = 40 } = {}) {
        const slice = entries.slice(0, Math.max(1, limit));
        if (slice.length === 0) return '（暂无运行日志）';
        return [
            '# ST-GM-Director Sanitized Runtime Log (No API Keys / No Raw Response)',
            ...slice.map(e => formatEntryLine(e, { includeRaw: false })),
        ].join('\n\n');
    }

    function formatFullLocalText({ limit = 40 } = {}) {
        const slice = entries.slice(0, Math.max(1, limit));
        if (slice.length === 0) return '（暂无运行日志）';
        return [
            '# ST-GM-Director Full Local Runtime Log (Contains rawPreview — DO NOT share publicly without review)',
            ...slice.map(e => formatEntryLine(e, { includeRaw: true })),
        ].join('\n\n');
    }

    function summarizeRecent({ limit = 15 } = {}) {
        return entries.slice(0, Math.max(1, limit)).map(e => ({
            at: e.at,
            stage: e.stage,
            level: e.level,
            event: e.event,
            model: e.model,
            latencyMs: e.latencyMs,
            attempts: e.attempts,
            finishReason: e.finishReason,
            rawChars: e.rawChars,
            reasoningChars: e.reasoningChars,
            summary: e.summary,
            issueCount: e.issues.length,
        }));
    }

    return {
        maxEntries: cap,
        add,
        list,
        clear,
        countErrors,
        subscribe,
        formatSanitizedText,
        formatFullLocalText,
        summarizeRecent,
    };
}
