/**
 * Lightweight remote version check & native SillyTavern one-click updater
 * for ST-GM-Director (Public).
 *
 * Uses raw GitHub manifest polling (in-memory cached, silent on failure) and
 * delegates installation to SillyTavern's official `/api/extensions/update`.
 * Never forces a page reload; the user explicitly chooses when to refresh.
 */

export const REMOTE_MANIFEST_URL = 'https://raw.githubusercontent.com/Est1sh/ST-GM-Director/main/manifest.json';
export const DEFAULT_EXTENSION_NAME = 'ST-GM-Director';
const CACHE_TTL_MS = 30 * 60 * 1000;

let cachedCheck = null;

function parseSemverParts(version) {
    const clean = String(version ?? '').trim().replace(/^v/i, '');
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(clean);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareSemver(a, b) {
    const pa = parseSemverParts(a);
    const pb = parseSemverParts(b);
    if (!pa || !pb) return 0;
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

export function detectExtensionFolderName(moduleUrl = '') {
    try {
        const m = /\/third-party\/([^/?#]+)\//i.exec(String(moduleUrl || ''));
        if (m && m[1]) return decodeURIComponent(m[1]);
    } catch {
        // fallback below
    }
    return DEFAULT_EXTENSION_NAME;
}

export function resetUpdateCheckCache() {
    cachedCheck = null;
}

export async function checkRemoteUpdate({
    currentVersion,
    manifestUrl = REMOTE_MANIFEST_URL,
    fetchFn = null,
    timeoutMs = 5000,
    force = false,
} = {}) {
    const now = Date.now();
    if (!force && cachedCheck && (now - cachedCheck.checkedAt) < CACHE_TTL_MS) {
        const hasUpdate = compareSemver(cachedCheck.remoteVersion, currentVersion) > 0;
        return { ...cachedCheck, hasUpdate, currentVersion: String(currentVersion || ''), cached: true };
    }

    const doFetch = fetchFn || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!doFetch) {
        return { ok: false, hasUpdate: false, currentVersion: String(currentVersion || ''), remoteVersion: '', error: 'no_fetch' };
    }

    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
        const res = await doFetch(manifestUrl, {
            method: 'GET',
            cache: 'no-store',
            ...(ctrl ? { signal: ctrl.signal } : {}),
        });
        if (!res?.ok) {
            return { ok: false, hasUpdate: false, currentVersion: String(currentVersion || ''), remoteVersion: '', error: `http_${res?.status || 0}` };
        }
        const data = await res.json();
        const remoteVersion = String(data?.version || '').trim();
        if (!parseSemverParts(remoteVersion)) {
            return { ok: false, hasUpdate: false, currentVersion: String(currentVersion || ''), remoteVersion: '', error: 'invalid_version' };
        }
        const result = {
            ok: true,
            currentVersion: String(currentVersion || ''),
            remoteVersion,
            hasUpdate: compareSemver(remoteVersion, currentVersion) > 0,
            checkedAt: now,
            cached: false,
        };
        cachedCheck = result;
        return result;
    } catch (err) {
        return {
            ok: false,
            hasUpdate: false,
            currentVersion: String(currentVersion || ''),
            remoteVersion: '',
            error: String(err?.name === 'AbortError' ? 'timeout' : (err?.message || err)),
        };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export async function detectExtensionInstallScope({
    extensionName = DEFAULT_EXTENSION_NAME,
    fetchFn = null,
    getRequestHeaders = null,
} = {}) {
    const doFetch = fetchFn || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!doFetch) return null;
    try {
        const headers = typeof getRequestHeaders === 'function' ? getRequestHeaders() : {};
        const res = await doFetch('/api/extensions/discover', { method: 'GET', headers });
        if (!res?.ok) return null;
        const list = await res.json();
        if (!Array.isArray(list)) return null;
        const target = `third-party/${extensionName}`.toLowerCase();
        const hit = list.find(item => String(item?.name || '').toLowerCase() === target);
        if (hit?.type === 'global') return true;
        if (hit?.type === 'local') return false;
        return null;
    } catch {
        return null;
    }
}

export async function triggerExtensionUpdate({
    extensionName = DEFAULT_EXTENSION_NAME,
    fetchFn = null,
    getRequestHeaders = null,
    global = null,
} = {}) {
    const doFetch = fetchFn || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!doFetch) {
        return { ok: false, error: '当前环境不支持 fetch 更新请求' };
    }
    const headers = {
        'Content-Type': 'application/json',
        ...(typeof getRequestHeaders === 'function' ? getRequestHeaders() : {}),
    };

    let resolvedGlobal = typeof global === 'boolean' ? global : await detectExtensionInstallScope({ extensionName, fetchFn: doFetch, getRequestHeaders });
    const tryOrder = typeof resolvedGlobal === 'boolean' ? [resolvedGlobal] : [false, true];

    let lastStatus = 0;
    let lastError = '';
    for (const isGlobal of tryOrder) {
        try {
            const res = await doFetch('/api/extensions/update', {
                method: 'POST',
                headers,
                body: JSON.stringify({ extensionName, global: isGlobal }),
            });
            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                return {
                    ok: true,
                    global: isGlobal,
                    isUpToDate: Boolean(data?.isUpToDate),
                    shortCommitHash: String(data?.shortCommitHash || ''),
                };
            }
            lastStatus = res.status;
            lastError = String(await res.text().catch(() => '') || res.statusText || '').trim();
            // Retry alternate scope only on 404 (installed in the other directory)
            if (res.status !== 404) break;
        } catch (err) {
            lastError = String(err?.message || err);
        }
    }

    const hint = lastStatus === 403
        ? '无权限更新全局扩展（需要管理员账号，或请在扩展栏手动更新）'
        : (lastError || `更新失败（HTTP ${lastStatus || 0}）`);
    return { ok: false, status: lastStatus, error: hint };
}
