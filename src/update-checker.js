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
    const extract = value => {
        const s = String(value || '');
        const m = /\/third-party\/([^/?#&]+)\//i.exec(s);
        if (!m || !m[1]) return '';
        const name = decodeURIComponent(m[1]).trim();
        if (!name || name === '.' || name === '..') return '';
        return name;
    };
    try {
        const raw = String(moduleUrl || '');
        const direct = extract(raw);
        if (direct) return direct;
        if (raw) {
            try {
                const parsed = new URL(raw, 'http://localhost');
                for (const key of ['path', 'file', 'module', 'url']) {
                    const param = parsed.searchParams.get(key);
                    if (!param) continue;
                    const nested = extract(decodeURIComponent(param));
                    if (nested) return nested;
                }
            } catch {
                // ignore malformed URL
            }
        }
    } catch {
        // fallback below
    }
    return DEFAULT_EXTENSION_NAME;
}

export async function verifyLocalManifestVersion({
    manifestUrl = '',
    fetchFn = null,
    timeoutMs = 4000,
} = {}) {
    if (!manifestUrl) return { ok: false, version: '', error: 'missing_manifest_url' };
    const doFetch = fetchFn || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!doFetch) return { ok: false, version: '', error: 'no_fetch' };
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
        const hashIdx = manifestUrl.indexOf('#');
        const basePart = hashIdx >= 0 ? manifestUrl.slice(0, hashIdx) : manifestUrl;
        const hashPart = hashIdx >= 0 ? manifestUrl.slice(hashIdx) : '';
        const sep = basePart.includes('?') ? '&' : '?';
        const bustUrl = `${basePart}${sep}t=${Date.now()}${hashPart}`;
        const res = await doFetch(bustUrl, {
            method: 'GET',
            cache: 'no-store',
            ...(ctrl ? { signal: ctrl.signal } : {}),
        });
        if (!res?.ok) return { ok: false, version: '', error: `http_${res?.status || 0}` };
        const data = await res.json();
        const version = String(data?.version || '').trim();
        if (!parseSemverParts(version)) return { ok: false, version: '', error: 'invalid_version' };
        return { ok: true, version };
    } catch (err) {
        return { ok: false, version: '', error: String(err?.name === 'AbortError' ? 'timeout' : (err?.message || err)) };
    } finally {
        if (timer) clearTimeout(timer);
    }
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
    expectedVersion = '',
    currentVersion = '',
    manifestUrl = '',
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
                const isUpToDate = Boolean(data?.isUpToDate);
                const shortCommitHash = String(data?.shortCommitHash || '');
                const expectsNewer = Boolean(expectedVersion && currentVersion && compareSemver(expectedVersion, currentVersion) > 0);
                let verifiedVersion = '';
                let diskCheck = null;
                if (manifestUrl && (expectsNewer || !isUpToDate)) {
                    diskCheck = await verifyLocalManifestVersion({ manifestUrl, fetchFn: doFetch });
                    if (diskCheck.ok) verifiedVersion = diskCheck.version;
                }
                if (isUpToDate && expectsNewer) {
                    if (diskCheck?.ok && compareSemver(diskCheck.version, expectedVersion) >= 0) {
                        return {
                            ok: true,
                            global: isGlobal,
                            isUpToDate: true,
                            alreadyOnDisk: true,
                            verifiedVersion: diskCheck.version,
                            shortCommitHash,
                        };
                    }
                    const curOnDisk = diskCheck?.ok ? `v${diskCheck.version}` : (currentVersion ? `v${currentVersion}` : '旧版本');
                    return {
                        ok: false,
                        global: isGlobal,
                        isUpToDate: true,
                        reason: 'still_old_on_disk',
                        verifiedVersion,
                        shortCommitHash,
                        error: `接口返回“已是最新”（未拉到新提交），但本地仍是 ${curOnDisk}（目标 v${expectedVersion}）。请到酒馆扩展列表核对真实目录/分支或检查是否重复安装了两份（目录名：${extensionName}）。`,
                    };
                }
                if (!isUpToDate && diskCheck?.ok && expectedVersion && compareSemver(diskCheck.version, expectedVersion) < 0) {
                    return {
                        ok: false,
                        global: isGlobal,
                        isUpToDate: false,
                        reason: 'version_unchanged_after_pull',
                        verifiedVersion: diskCheck.version,
                        shortCommitHash,
                        error: `拉取完成但磁盘 manifest 仍为 v${diskCheck.version}（期望 v${expectedVersion}），请到酒馆扩展列表检查分支或强刷重试。`,
                    };
                }
                return {
                    ok: true,
                    global: isGlobal,
                    isUpToDate,
                    verifiedVersion,
                    shortCommitHash,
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
