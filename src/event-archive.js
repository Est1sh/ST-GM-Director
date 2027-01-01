/**
 * Dual-slot independent minimal backup archive stored under SillyTavern /user/files/.
 * Strictly stores ONLY director/blueprint/ledger/thread/note state (never full chat text,
 * API keys, or prompt previews). Protects against accidental chat metadata loss.
 */

import { edition } from './edition.js';

const ARCHIVE_PREFIX = `${edition.ui}-archive-`;

function fnv1aHex(str) {
    let h = 0x811c9dc5;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

function djb2Hex(str) {
    let h = 5381;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        h = ((h << 5) + h) ^ s.charCodeAt(i);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildArchiveFilename(chatId = '') {
    const owner = String(chatId || 'default').trim() || 'default';
    return `${ARCHIVE_PREFIX}${fnv1aHex(owner)}-${djb2Hex(owner)}.json`;
}

/**
 * Extracts strictly minimal director state (zero chat prose, zero API credentials).
 */
export function buildMinimalArchivePayload(chatStore = {}, ownerId = '') {
    const src = chatStore && typeof chatStore === 'object' ? chatStore : {};
    const sanitize = value => {
        try { return JSON.parse(JSON.stringify(value ?? null)); } catch { return null; }
    };
    const data = {
        schema: src.schema ?? null,
        version: src.version ?? src.schema ?? null,
        snapshots: sanitize(src.snapshots) || {},
        blueprints: sanitize(src.blueprints) || {},
        readerNote: sanitize(src.readerNote) || null,
        loadBearingWalls: sanitize(src.loadBearingWalls) || [],
        rejectedDrafts: sanitize(src.rejectedDrafts ?? src.rejectedDirections) || [],
        volumeState: sanitize(src.volumeState) || null,
        trackedThread: sanitize(src.trackedThread) || null,
        dormantLedger: sanitize(src.dormantLedger) || [],
        deathRecords: sanitize(src.deathRecords) || [],
        clockTickKeys: sanitize(src.clockTickKeys) || {},
        entropyRollMap: sanitize(src.entropyRollMap) || {},
        vortexSeedHistory: sanitize(src.vortexSeedHistory) || null,
        vortexSeedRollMap: sanitize(src.vortexSeedRollMap) || {},
        seedHistory: sanitize(src.seedHistory) || null,
        flavorProfile: sanitize(src.flavorProfile) || null,
        fateCards: sanitize(src.fateCards) || null,
        commEra: typeof src.commEra === 'string' ? src.commEra : null,
        writersRoomHistory: sanitize(src.writersRoomHistory) || [],
        wbIndex: sanitize(src.wbIndex) || null,
        autoAvoidance: sanitize(src.autoAvoidance) || [],
        blindBeatPending: sanitize(src.blindBeatPending) || null,
    };
    return {
        owner: String(ownerId || ''),
        savedAt: Date.now(),
        data,
    };
}

/**
 * Updates dual-slot archive (`current` + `previous`), skipping rotation if payload is byte-identical.
 */
export function rotateDualSlotArchive(existingArchive, nextPayload) {
    const prev = existingArchive && typeof existingArchive === 'object' ? existingArchive : null;
    const nextJson = JSON.stringify(nextPayload?.data ?? {});
    const curJson = prev?.current?.data ? JSON.stringify(prev.current.data) : '';
    if (prev?.current && curJson === nextJson) {
        return { changed: false, archive: prev };
    }
    return {
        changed: true,
        archive: {
            version: 1,
            owner: String(nextPayload?.owner || prev?.owner || ''),
            current: nextPayload,
            previous: prev?.current || null,
        },
    };
}

function toBase64Utf8(text) {
    const s = String(text || '');
    if (typeof Buffer !== 'undefined') return Buffer.from(s, 'utf8').toString('base64');
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
}

/**
 * Reads dual-slot archive from `/user/files/<name>` (returns null on 404 or owner mismatch).
 */
export async function loadDualSlotArchive(chatId, { fetchImpl = globalThis.fetch } = {}) {
    if (typeof fetchImpl !== 'function' || !chatId) return null;
    const filename = buildArchiveFilename(chatId);
    try {
        const res = await fetchImpl(`/user/files/${encodeURIComponent(filename)}`, { method: 'GET', cache: 'no-store' });
        if (!res || !res.ok) return null;
        const parsed = await res.json();
        if (!parsed || typeof parsed !== 'object' || parsed.owner !== String(chatId)) return null;
        return parsed;
    } catch {
        return null;
    }
}

/**
 * Saves minimal dual-slot archive via SillyTavern `/api/files/upload`.
 */
export async function saveDualSlotArchive(chatId, chatStore, {
    fetchImpl = globalThis.fetch,
    getRequestHeaders = () => ({ 'Content-Type': 'application/json' }),
} = {}) {
    if (typeof fetchImpl !== 'function' || !chatId) return { ok: false, skipped: true };
    const existing = await loadDualSlotArchive(chatId, { fetchImpl });
    const nextPayload = buildMinimalArchivePayload(chatStore, chatId);
    const { changed, archive } = rotateDualSlotArchive(existing, nextPayload);
    if (!changed) return { ok: true, skipped: true };
    const filename = buildArchiveFilename(chatId);
    try {
        const res = await fetchImpl('/api/files/upload', {
            method: 'POST',
            headers: { ...getRequestHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: filename,
                data: toBase64Utf8(JSON.stringify(archive)),
            }),
        });
        if (!res || !res.ok) return { ok: false, status: res?.status || 0 };
        return { ok: true, filename, savedAt: nextPayload.savedAt };
    } catch (err) {
        return { ok: false, error: String(err?.message || err) };
    }
}

/**
 * Restores a slot (`current` | `previous`) back onto a chatStore object cleanly.
 */
export function applyArchiveSlotToStore(chatStore, archive, slot = 'current') {
    if (!chatStore || !archive) return false;
    const entry = slot === 'previous' ? archive.previous : archive.current;
    if (!entry?.data || typeof entry.data !== 'object') return false;
    const d = entry.data;
    for (const key of [
        'snapshots', 'blueprints', 'readerNote', 'loadBearingWalls', 'rejectedDrafts',
        'volumeState', 'trackedThread', 'dormantLedger', 'deathRecords',
        'clockTickKeys', 'entropyRollMap', 'vortexSeedHistory', 'vortexSeedRollMap', 'seedHistory', 'flavorProfile', 'fateCards',
        'commEra', 'writersRoomHistory', 'wbIndex', 'autoAvoidance', 'blindBeatPending',
    ]) {
        const val = key === 'rejectedDrafts'
            ? (d.rejectedDrafts ?? d.rejectedDirections)
            : d[key];
        if (val !== undefined && val !== null) {
            chatStore[key] = JSON.parse(JSON.stringify(val));
        }
    }
    if (Number.isInteger(d.version) && d.version >= 1) {
        chatStore.version = d.version;
    }
    return true;
}

const SHARED_WB_INDEX_PREFIX = `${edition.ui}-wbindex-`;

export function buildSharedWbIndexFilename(scopeKey = '') {
    const owner = String(scopeKey || 'default').trim() || 'default';
    return `${SHARED_WB_INDEX_PREFIX}${fnv1aHex(owner)}-${djb2Hex(owner)}.json`;
}

/**
 * Loads a persisted cross-chat worldbook index from `/user/files/<name>`.
 * Returns null on missing file, parse error, or mismatched scopeKey.
 */
export async function loadSharedWbIndex(scopeKey, { fetchImpl = globalThis.fetch } = {}) {
    if (typeof fetchImpl !== 'function' || !scopeKey) return null;
    const filename = buildSharedWbIndexFilename(scopeKey);
    try {
        const res = await fetchImpl(`/user/files/${encodeURIComponent(filename)}`, { method: 'GET', cache: 'no-store' });
        if (!res || !res.ok) return null;
        const parsed = await res.json();
        if (!parsed || typeof parsed !== 'object' || parsed.scopeKey !== String(scopeKey)) return null;
        if (!Array.isArray(parsed.items)) return null;
        return {
            schema: Number(parsed.schema) || 2,
            scopeKey: String(parsed.scopeKey),
            sourceName: String(parsed.sourceName || ''),
            sourceNames: Array.isArray(parsed.sourceNames) ? parsed.sourceNames : [],
            includeDisabled: Boolean(parsed.includeDisabled),
            includeBlue: Boolean(parsed.includeBlue),
            includeGlobalBooks: Boolean(parsed.includeGlobalBooks),
            batchChars: Number(parsed.batchChars) || 0,
            totalEntries: Number(parsed.totalEntries) || parsed.items.length,
            totalBatches: Number(parsed.totalBatches) || 0,
            nextBatchIndex: Number(parsed.nextBatchIndex) || 0,
            status: String(parsed.status || 'done'),
            updatedAt: Number(parsed.updatedAt) || 0,
            sharedSavedAt: Number(parsed.savedAt) || Number(parsed.updatedAt) || 0,
            snapshotDigest: String(parsed.snapshotDigest || ''),
            entryHashes: parsed.entryHashes && typeof parsed.entryHashes === 'object' && !Array.isArray(parsed.entryHashes) ? parsed.entryHashes : {},
            batches: Array.isArray(parsed.batches) ? parsed.batches : [],
            missingIds: Array.isArray(parsed.missingIds) ? parsed.missingIds : [],
            items: parsed.items,
        };
    } catch {
        return null;
    }
}

/**
 * Persists a cross-chat worldbook index (excluding per-chat `pinnedKeys`) via
 * SillyTavern `/api/files/upload` so settings.json never bloats.
 */
export async function saveSharedWbIndex(scopeKey, wbIndex, {
    fetchImpl = globalThis.fetch,
    getRequestHeaders = () => ({ 'Content-Type': 'application/json' }),
} = {}) {
    if (typeof fetchImpl !== 'function' || !scopeKey || !wbIndex || typeof wbIndex !== 'object') {
        return { ok: false, skipped: true };
    }
    const filename = buildSharedWbIndexFilename(scopeKey);
    const savedAt = Date.now();
    const payload = {
        schema: Number(wbIndex.schema) || 2,
        scopeKey: String(scopeKey),
        savedAt,
        updatedAt: Number(wbIndex.updatedAt) || savedAt,
        sourceName: String(wbIndex.sourceName || ''),
        sourceNames: Array.isArray(wbIndex.sourceNames) ? wbIndex.sourceNames : [],
        includeDisabled: Boolean(wbIndex.includeDisabled),
        includeBlue: Boolean(wbIndex.includeBlue),
        includeGlobalBooks: Boolean(wbIndex.includeGlobalBooks),
        batchChars: Number(wbIndex.batchChars) || 0,
        totalEntries: Number(wbIndex.totalEntries) || (Array.isArray(wbIndex.items) ? wbIndex.items.length : 0),
        totalBatches: Number(wbIndex.totalBatches) || 0,
        nextBatchIndex: Number(wbIndex.nextBatchIndex) || 0,
        status: String(wbIndex.status || 'done'),
        snapshotDigest: String(wbIndex.snapshotDigest || ''),
        entryHashes: wbIndex.entryHashes && typeof wbIndex.entryHashes === 'object' && !Array.isArray(wbIndex.entryHashes) ? wbIndex.entryHashes : {},
        batches: Array.isArray(wbIndex.batches) ? wbIndex.batches : [],
        missingIds: Array.isArray(wbIndex.missingIds) ? wbIndex.missingIds : [],
        items: Array.isArray(wbIndex.items) ? wbIndex.items : [],
    };
    try {
        const res = await fetchImpl('/api/files/upload', {
            method: 'POST',
            headers: { ...getRequestHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: filename,
                data: toBase64Utf8(JSON.stringify(payload)),
            }),
        });
        if (!res || !res.ok) return { ok: false, status: res?.status || 0 };
        return { ok: true, filename, savedAt };
    } catch (err) {
        return { ok: false, error: String(err?.message || err) };
    }
}

/**
 * Deletes a persisted cross-chat worldbook index file from `/user/files/<name>`.
 */
export async function deleteSharedWbIndex(scopeKey, {
    fetchImpl = globalThis.fetch,
    getRequestHeaders = () => ({ 'Content-Type': 'application/json' }),
} = {}) {
    if (typeof fetchImpl !== 'function' || !scopeKey) return { ok: false, skipped: true };
    const filename = buildSharedWbIndexFilename(scopeKey);
    try {
        const res = await fetchImpl('/api/files/delete', {
            method: 'POST',
            headers: { ...getRequestHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: `user/files/${filename}` }),
        });
        if (!res || (res.status !== 200 && res.status !== 404 && !res.ok)) {
            return { ok: false, status: res?.status || 0 };
        }
        return { ok: true, filename };
    } catch (err) {
        return { ok: false, error: String(err?.message || err) };
    }
}
