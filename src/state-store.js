/**
 * Timeline-safe per-floor x per-swipe snapshot store for ST-GM-Director.
 *
 * Uses the active edition's isolated namespace (`edition.settingsKey`) so it
 * never collides with other director plugins or parallel installations.
 */

import { edition } from './edition.js';
import { buildMainModelDirectorView } from './spoiler-firewall.js';
import {
    normalizeFactLedger,
    normalizeDormantLedger,
    normalizeImprovSeeds,
    normalizeDelayedSeeds,
    normalizeEvolvedTraits,
    normalizeStanceLedger,
    normalizeDeathRecords,
} from './fact-ledger.js';

export const APP_VERSION = '2.8.1';
export const STATE_SCHEMA_VERSION = 3;
export const MIN_COMPATIBLE_RECORD_SCHEMA_VERSION = 2;
export const SETTINGS_KEY = edition.settingsKey;
export const METADATA_KEY = SETTINGS_KEY;
export const EXTENSION_PROMPT_KEY = SETTINGS_KEY;
export const READER_MAIN_PROMPT_KEY = `${SETTINGS_KEY}_reader`;

export const VERDICTS = Object.freeze({
    KEEP_EVOLVE: 'KEEP_EVOLVE',
    PARTIAL_REWORK: 'PARTIAL_REWORK',
    FULL_REBUILD: 'FULL_REBUILD',
});

export const MAX_BLUEPRINTS_STORED = 12;
export const MAX_SNAPSHOTS_STORED = 24;
export const MAX_SNAPSHOT_REASONING_KEPT = 6;

export function normalizeSwipeId(msg) {
    if (!msg || typeof msg !== 'object') return 0;
    const n = Number(msg.swipe_id);
    return Number.isInteger(n) && n >= 0 ? n : 0;
}

export function makeSnapshotKey(floorIndex, swipeId = 0) {
    const fi = Number(floorIndex);
    const si = Number(swipeId);
    if (!Number.isInteger(fi) || fi < 0) {
        throw new Error(`Invalid floorIndex: ${String(floorIndex)}`);
    }
    const safeSwipe = Number.isInteger(si) && si >= 0 ? si : 0;
    return `${fi}::${safeSwipe}`;
}

export function parseSnapshotKey(key) {
    const m = /^(\d+)::(\d+)$/.exec(String(key || ''));
    if (!m) return null;
    return { floorIndex: Number(m[1]), swipeId: Number(m[2]) };
}

export function makeBlueprintKey(userFloorIndex, userFingerprint = '') {
    const fi = Number(userFloorIndex);
    if (!Number.isInteger(fi) || fi < 0) {
        throw new Error(`Invalid userFloorIndex: ${String(userFloorIndex)}`);
    }
    const fp = String(userFingerprint || '').trim();
    return `${fi}::${fp || 'any'}`;
}

export function parseBlueprintKey(key) {
    const m = /^(\d+)::(.+)$/.exec(String(key || ''));
    if (!m) return null;
    return { userFloorIndex: Number(m[1]), userFingerprint: m[2] };
}

export function computeMessageFingerprint(text) {
    const src = String(text ?? '').trimEnd();
    let hash = 2166136261;
    for (let i = 0; i < src.length; i++) {
        hash ^= src.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return `${src.length}:${(hash >>> 0).toString(16)}`;
}

function snapshotMatchesMessage(snapshot, message) {
    return !snapshot?.messageFingerprint
        || snapshot.messageFingerprint === computeMessageFingerprint(message?.mes);
}

export function ensureChatStore(chatMetadata) {
    if (!chatMetadata || typeof chatMetadata !== 'object') {
        throw new Error('chatMetadata object is required');
    }
    const cur = chatMetadata[METADATA_KEY];
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) {
        chatMetadata[METADATA_KEY] = {
            version: STATE_SCHEMA_VERSION,
            snapshots: {},
            blueprints: {},
            readerNote: {
                enabled: false,
                scope: 'turn', // 'turn' | 'persistent' (legacy mirror)
                weight: 'low',
                content: '',
                updatedAt: 0,
                turn: { enabled: false, scope: 'turn', weight: 'low', content: '', updatedAt: 0 },
                persistent: { enabled: false, scope: 'persistent', weight: 'low', content: '', updatedAt: 0 },
            },
            loadBearingWalls: [],
            rejectedDrafts: [],
            flavorProfile: null,
            commEra: '',
            pendingSpark: null,
            writersRoomHistory: [],
            vortexSeedRollMap: {},
            vortexSeedHistory: { ids: [], facets: [], floorRolls: {} },
            volumeState: null,
            dormantLedger: [],
            deathRecords: [],
            clockTickKeys: {},
            trackedThread: null,
            wbIndex: null,
            autoAvoidance: [],
            seedHistory: { arcIds: [], beatIds: [], lastBeatFloor: -1 },
            blindBeatPending: null,
            fateCards: null,
            lastUpdatedAt: 0,
        };
    }
    const store = chatMetadata[METADATA_KEY];
    if (Number(store.version) < STATE_SCHEMA_VERSION) {
        const previousVersion = Number(store.version) || 1;
        store.version = STATE_SCHEMA_VERSION;
        store.migratedAt = Date.now();
        store.migrationNote = previousVersion >= MIN_COMPATIBLE_RECORD_SCHEMA_VERSION
            ? `store 已无损升级至 v${STATE_SCHEMA_VERSION}，兼容保留 v${previousVersion} 快照与细纲运行态`
            : '旧版 v1 快照/细纲保留供审计，不直接作为当前运行态注入';
    }
    if (!store.snapshots || typeof store.snapshots !== 'object' || Array.isArray(store.snapshots)) {
        store.snapshots = {};
    }
    if (!store.blueprints || typeof store.blueprints !== 'object' || Array.isArray(store.blueprints)) {
        store.blueprints = {};
    }
    if (!store.readerNote || typeof store.readerNote !== 'object' || Array.isArray(store.readerNote)) {
        store.readerNote = {
            enabled: false,
            scope: 'turn',
            weight: 'low',
            content: '',
            updatedAt: 0,
            turn: { enabled: false, scope: 'turn', weight: 'low', content: '', updatedAt: 0 },
            persistent: { enabled: false, scope: 'persistent', weight: 'low', content: '', updatedAt: 0 },
        };
    }
    if (!Array.isArray(store.loadBearingWalls)) store.loadBearingWalls = [];
    if (!Array.isArray(store.rejectedDrafts)) store.rejectedDrafts = [];
    if (!Array.isArray(store.writersRoomHistory)) store.writersRoomHistory = [];
    if (store.flavorProfile && typeof store.flavorProfile !== 'object') store.flavorProfile = null;
    if (typeof store.commEra !== 'string') store.commEra = '';
    if (store.volumeState && typeof store.volumeState !== 'object') store.volumeState = null;
    if (!Array.isArray(store.dormantLedger)) store.dormantLedger = [];
    if (!Array.isArray(store.deathRecords)) store.deathRecords = [];
    if (!store.clockTickKeys || typeof store.clockTickKeys !== 'object' || Array.isArray(store.clockTickKeys)) store.clockTickKeys = {};
    if (store.trackedThread && typeof store.trackedThread !== 'object') store.trackedThread = null;
    if (store.wbIndex && typeof store.wbIndex !== 'object') store.wbIndex = null;
    if (store.wbIndex) {
        if (!Array.isArray(store.wbIndex.items)) store.wbIndex.items = [];
        if (!Array.isArray(store.wbIndex.batches)) store.wbIndex.batches = [];
        if (!Array.isArray(store.wbIndex.missingIds)) store.wbIndex.missingIds = [];
        if (!Array.isArray(store.wbIndex.pinnedKeys)) store.wbIndex.pinnedKeys = [];
        if (!Array.isArray(store.wbIndex.sourceNames)) store.wbIndex.sourceNames = [];
        if (!store.wbIndex.entryHashes || typeof store.wbIndex.entryHashes !== 'object' || Array.isArray(store.wbIndex.entryHashes)) store.wbIndex.entryHashes = {};
        if (typeof store.wbIndex.scopeKey !== 'string') store.wbIndex.scopeKey = '';
        if (typeof store.wbIndex.snapshotDigest !== 'string') store.wbIndex.snapshotDigest = '';
    }
    if (!Array.isArray(store.autoAvoidance)) store.autoAvoidance = [];
    if (!store.seedHistory || typeof store.seedHistory !== 'object') {
        store.seedHistory = { arcIds: [], beatIds: [], lastBeatFloor: -1 };
    }
    if (!Array.isArray(store.seedHistory.arcIds)) store.seedHistory.arcIds = [];
    if (!Array.isArray(store.seedHistory.beatIds)) store.seedHistory.beatIds = [];
    if (typeof store.seedHistory.lastBeatFloor !== 'number') store.seedHistory.lastBeatFloor = -1;
    if (!Array.isArray(store.seedHistory.beatStyles)) store.seedHistory.beatStyles = [];
    if (!Array.isArray(store.seedHistory.arcStyles)) store.seedHistory.arcStyles = [];
    if (!store.seedHistory.floorBeatIds || typeof store.seedHistory.floorBeatIds !== 'object') store.seedHistory.floorBeatIds = {};
    if (!store.seedHistory.floorBeatCache || typeof store.seedHistory.floorBeatCache !== 'object') store.seedHistory.floorBeatCache = {};
    if (!store.vortexSeedRollMap || typeof store.vortexSeedRollMap !== 'object' || Array.isArray(store.vortexSeedRollMap)) {
        store.vortexSeedRollMap = {};
    }
    if (!store.vortexSeedHistory || typeof store.vortexSeedHistory !== 'object' || Array.isArray(store.vortexSeedHistory)) {
        store.vortexSeedHistory = { ids: [], facets: [], floorRolls: {} };
    }
    if (!Array.isArray(store.vortexSeedHistory.ids)) store.vortexSeedHistory.ids = [];
    if (!Array.isArray(store.vortexSeedHistory.facets)) store.vortexSeedHistory.facets = [];
    if (!store.vortexSeedHistory.floorRolls || typeof store.vortexSeedHistory.floorRolls !== 'object' || Array.isArray(store.vortexSeedHistory.floorRolls)) {
        store.vortexSeedHistory.floorRolls = {};
    }
    if (store.blindBeatPending && typeof store.blindBeatPending !== 'object') store.blindBeatPending = null;
    return store;
}

export function saveSnapshot(chatMetadata, {
    floorIndex,
    swipeId = 0,
    messageFingerprint = '',
    directorText = '',
    auditText = '',
    chapterReview = '',
    reasoningText = '',
    verdict = VERDICTS.KEEP_EVOLVE,
    appealScore = null,
    dropoffRisk = '',
    model = '',
    latencyMs = 0,
    source = 'auto',
    manualEdited = false,
    promptFingerprint = '',
    consistencyVersion = '',
    factLedger = null,
    dormantLedger = null,
    improvSeeds = null,
    delayedSeeds = null,
    evolvedTraits = null,
    stanceLedger = null,
    deathRecords = null,
    volumeState = null,
} = {}) {
    const cleanDirector = String(directorText ?? '').trim();
    if (!cleanDirector) {
        throw new Error('Cannot save empty directorText snapshot');
    }
    const store = ensureChatStore(chatMetadata);
    const key = makeSnapshotKey(floorIndex, swipeId);
    const now = Date.now();
    const numScore = appealScore === null || appealScore === '' || appealScore === undefined
        ? NaN
        : Number(appealScore);
    const record = {
        key,
        floorIndex: Number(floorIndex),
        swipeId: Math.max(0, Number(swipeId) || 0),
        messageFingerprint: String(messageFingerprint || ''),
        directorText: cleanDirector,
        auditText: String(auditText ?? '').trim(),
        chapterReview: String(chapterReview ?? '').trim().slice(0, 100),
        reasoningText: String(reasoningText ?? '').trim(),
        verdict: Object.prototype.hasOwnProperty.call(VERDICTS, verdict) ? verdict : VERDICTS.KEEP_EVOLVE,
        appealScore: Number.isFinite(numScore) ? Math.min(10, Math.max(1, Math.round(numScore))) : null,
        dropoffRisk: String(dropoffRisk || '').trim(),
        model: String(model || '').trim(),
        latencyMs: Math.max(0, Math.round(Number(latencyMs) || 0)),
        source: String(source || 'auto'),
        manualEdited: Boolean(manualEdited),
        schemaVersion: STATE_SCHEMA_VERSION,
        promptFingerprint: String(promptFingerprint || '').trim(),
        consistencyVersion: String(consistencyVersion || '').trim(),
        stale: false,
        staleReason: '',
        factLedger: Array.isArray(factLedger) ? normalizeFactLedger(factLedger, Number(floorIndex)) : [],
        dormantLedger: Array.isArray(dormantLedger) ? normalizeDormantLedger(dormantLedger, Number(floorIndex)) : [],
        improvSeeds: Array.isArray(improvSeeds) ? normalizeImprovSeeds(improvSeeds, Number(floorIndex)) : [],
        delayedSeeds: Array.isArray(delayedSeeds) ? normalizeDelayedSeeds(delayedSeeds, Number(floorIndex)) : [],
        evolvedTraits: Array.isArray(evolvedTraits) ? normalizeEvolvedTraits(evolvedTraits, Number(floorIndex)) : [],
        stanceLedger: Array.isArray(stanceLedger) ? normalizeStanceLedger(stanceLedger, Number(floorIndex)) : [],
        deathRecords: Array.isArray(deathRecords) ? normalizeDeathRecords(deathRecords, Number(floorIndex)) : [],
        volumeState: volumeState && typeof volumeState === 'object' ? JSON.parse(JSON.stringify(volumeState)) : null,
        updatedAt: now,
    };
    store.snapshots[key] = record;

    const sorted = Object.values(store.snapshots)
        .filter(item => item && item.key && item.directorText)
        .sort((a, b) => (b.floorIndex - a.floorIndex) || (b.updatedAt - a.updatedAt));
    if (sorted.length > MAX_SNAPSHOTS_STORED) {
        const keepKeys = new Set(sorted.slice(0, MAX_SNAPSHOTS_STORED).map(e => e.key));
        if (store.snapshots['0::0']?.source === 'genesis') keepKeys.add('0::0');
        for (const k of Object.keys(store.snapshots)) {
            if (!keepKeys.has(k)) delete store.snapshots[k];
        }
    }
    const afterPrune = Object.values(store.snapshots)
        .filter(item => item && item.key && item.directorText)
        .sort((a, b) => (b.floorIndex - a.floorIndex) || (b.updatedAt - a.updatedAt));
    for (let i = MAX_SNAPSHOT_REASONING_KEPT; i < afterPrune.length; i++) {
        if (afterPrune[i].reasoningText) afterPrune[i].reasoningText = '';
    }

    store.lastUpdatedAt = now;
    return record;
}

export function getSnapshotAt(chatMetadata, floorIndex, swipeId = 0) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.snapshots) return null;
    return store.snapshots[makeSnapshotKey(floorIndex, swipeId)] || null;
}

export function listSnapshots(chatMetadata) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.snapshots) return [];
    return Object.values(store.snapshots)
        .filter(item => item && Number.isInteger(item.floorIndex) && item.directorText)
        .sort((a, b) => (b.floorIndex - a.floorIndex) || (b.updatedAt - a.updatedAt));
}

function parseRollMapFloor(key) {
    const m = /:(\d+):(?:\d+::\d+|genesis)$/.exec(String(key || ''));
    return m ? Number(m[1]) : NaN;
}

function pruneFloorScopedState(store, threshold) {
    let changed = false;
    if (store.clockTickKeys && typeof store.clockTickKeys === 'object') {
        for (const tk of Object.keys(store.clockTickKeys)) {
            const floorPart = Number(tk.split(':')[0]);
            if (Number.isInteger(floorPart) && floorPart >= threshold) {
                delete store.clockTickKeys[tk];
                changed = true;
            }
        }
    }
    if (store.entropyRollMap && typeof store.entropyRollMap === 'object') {
        for (const rk of Object.keys(store.entropyRollMap)) {
            const floorPart = parseRollMapFloor(rk);
            if (Number.isInteger(floorPart) && floorPart >= threshold) {
                delete store.entropyRollMap[rk];
                changed = true;
            }
        }
    }
    if (store.vortexSeedRollMap && typeof store.vortexSeedRollMap === 'object') {
        for (const rk of Object.keys(store.vortexSeedRollMap)) {
            const floorPart = parseRollMapFloor(rk);
            if (Number.isInteger(floorPart) && floorPart >= threshold) {
                delete store.vortexSeedRollMap[rk];
                changed = true;
            }
        }
    }
    if (store.vortexSeedHistory && typeof store.vortexSeedHistory === 'object') {
        const fr = store.vortexSeedHistory.floorRolls;
        if (fr && typeof fr === 'object') {
            const prunedIds = new Set();
            const prunedFacetCounts = new Map();
            for (const fk of Object.keys(fr)) {
                const fNum = Number(fk);
                if (Number.isInteger(fNum) && fNum >= threshold) {
                    if (fr[fk]?.id) prunedIds.add(fr[fk].id);
                    if (fr[fk]?.facet) {
                        prunedFacetCounts.set(fr[fk].facet, (prunedFacetCounts.get(fr[fk].facet) || 0) + 1);
                    }
                    delete fr[fk];
                    changed = true;
                }
            }
            if (prunedIds.size > 0 || prunedFacetCounts.size > 0) {
                const remainingIds = new Set(
                    Object.values(fr).map(val => val?.id).filter(Boolean),
                );
                const toRemoveIds = new Set([...prunedIds].filter(id => !remainingIds.has(id)));
                if (toRemoveIds.size > 0 && Array.isArray(store.vortexSeedHistory.ids)) {
                    store.vortexSeedHistory.ids = store.vortexSeedHistory.ids.filter(id => !toRemoveIds.has(id)).slice(-48);
                }
                if (prunedFacetCounts.size > 0 && Array.isArray(store.vortexSeedHistory.facets)) {
                    const remainingFacets = [];
                    for (let i = store.vortexSeedHistory.facets.length - 1; i >= 0; i--) {
                        const f = store.vortexSeedHistory.facets[i];
                        const left = prunedFacetCounts.get(f) || 0;
                        if (left > 0) {
                            prunedFacetCounts.set(f, left - 1);
                        } else {
                            remainingFacets.push(f);
                        }
                    }
                    store.vortexSeedHistory.facets = remainingFacets.reverse().slice(-12);
                }
            }
        }
    }
    if (store.seedHistory?.floorBeatCache && typeof store.seedHistory.floorBeatCache === 'object') {
        for (const ck of Object.keys(store.seedHistory.floorBeatCache)) {
            const floorPart = Number(ck.split('::')[0]);
            if (Number.isInteger(floorPart) && floorPart >= threshold) {
                delete store.seedHistory.floorBeatCache[ck];
                changed = true;
            }
        }
    }
    if (store.seedHistory?.floorBeatIds && typeof store.seedHistory.floorBeatIds === 'object') {
        for (const fk of Object.keys(store.seedHistory.floorBeatIds)) {
            const floorPart = Number(fk);
            if (Number.isInteger(floorPart) && floorPart >= threshold) {
                delete store.seedHistory.floorBeatIds[fk];
                changed = true;
            }
        }
    }
    if (Array.isArray(store.deathRecords)) {
        const nextDeaths = store.deathRecords.filter(d => Number(d?.floor || 0) < threshold);
        if (nextDeaths.length !== store.deathRecords.length) {
            store.deathRecords = nextDeaths;
            changed = true;
        }
    }
    if (Array.isArray(store.dormantLedger)) {
        const nextDormant = store.dormantLedger.filter(d => Number(d?.floor || 0) < threshold);
        if (nextDormant.length !== store.dormantLedger.length) {
            store.dormantLedger = nextDormant;
            changed = true;
        }
    }
    const ttFloor = Number(store.trackedThread?.lockedAtFloor ?? store.trackedThread?.startedAtFloor ?? -1);
    if (store.trackedThread && Number.isInteger(ttFloor) && ttFloor >= threshold) {
        store.trackedThread = null;
        changed = true;
    }
    if (store.fateCards && typeof store.fateCards === 'object' && Array.isArray(store.fateCards.awardedMilestones)) {
        const kept = [];
        let reclaim = 0;
        let removedAny = false;
        for (const m of store.fateCards.awardedMilestones) {
            const mf = Number(m?.floor);
            if (m && Number.isInteger(mf) && mf >= threshold) {
                reclaim += Math.max(0, Math.floor(Number(m.gained) || 0))
                    + Math.max(0, Math.floor(Number(m.debtPaid) || 0));
                removedAny = true;
            } else {
                kept.push(m);
            }
        }
        if (removedAny) {
            store.fateCards.awardedMilestones = kept;
            const curCharges = Math.max(0, Math.floor(Number(store.fateCards.charges) || 0));
            const curDebt = Math.max(0, Math.floor(Number(store.fateCards.milestoneDebt) || 0));
            const deducted = Math.min(curCharges, reclaim);
            store.fateCards.charges = curCharges - deducted;
            store.fateCards.milestoneDebt = curDebt + (reclaim - deducted);
            changed = true;
        }
    }
    if (store.pipelineStatus && typeof store.pipelineStatus === 'object') {
        for (const stageKey of ['stageA', 'stageB']) {
            const entry = store.pipelineStatus[stageKey];
            if (entry && Number.isInteger(entry.floorIndex) && entry.floorIndex >= threshold) {
                store.pipelineStatus[stageKey] = {
                    status: 'idle',
                    floorIndex: null,
                    swipeId: 0,
                    fingerprint: '',
                    detail: '',
                    updatedAt: Date.now(),
                };
                changed = true;
            }
        }
    }
    return changed;
}

function restoreSnapshotDerivedState(store) {
    const remaining = Object.values(store.snapshots)
        .filter(item => item && Number.isInteger(item.floorIndex))
        .sort((a, b) => (b.floorIndex - a.floorIndex) || (b.updatedAt - a.updatedAt));
    const restoredVol = remaining.find(item => item.volumeState && typeof item.volumeState === 'object');
    store.volumeState = restoredVol ? JSON.parse(JSON.stringify(restoredVol.volumeState)) : null;
    if (remaining.length === 0) {
        store.dormantLedger = [];
        store.deathRecords = [];
        return;
    }
    const latest = remaining[0];
    if (Array.isArray(latest.dormantLedger)) {
        store.dormantLedger = JSON.parse(JSON.stringify(latest.dormantLedger));
    }
    if (Array.isArray(latest.deathRecords)) {
        store.deathRecords = JSON.parse(JSON.stringify(latest.deathRecords));
    }
}

export function deleteSnapshotsFromFloor(chatMetadata, minFloorIndex) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.snapshots) return 0;
    const threshold = Number(minFloorIndex);
    if (!Number.isInteger(threshold) || threshold < 0) return 0;
    let removed = 0;
    for (const key of Object.keys(store.snapshots)) {
        const parsed = parseSnapshotKey(key);
        if (parsed && parsed.floorIndex >= threshold) {
            delete store.snapshots[key];
            removed++;
        }
    }
    if (removed > 0) {
        restoreSnapshotDerivedState(store);
    }
    const secondaryPruned = pruneFloorScopedState(store, threshold);
    if (removed > 0 || secondaryPruned) {
        store.lastUpdatedAt = Date.now();
    }
    return removed;
}

export function resolveVolumeStateFromSnapshots(chatMetadata, maxFloorIndex = null) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.snapshots) return null;
    const cap = maxFloorIndex === null || maxFloorIndex === undefined ? Infinity : Number(maxFloorIndex);
    const matches = Object.values(store.snapshots)
        .filter(item => item && Number.isInteger(item.floorIndex) && item.floorIndex <= cap && item.volumeState && typeof item.volumeState === 'object')
        .sort((a, b) => (b.floorIndex - a.floorIndex) || (b.updatedAt - a.updatedAt));
    return matches.length > 0 ? JSON.parse(JSON.stringify(matches[0].volumeState)) : null;
}

export function clearAllSnapshots(chatMetadata) {
    const store = ensureChatStore(chatMetadata);
    const count = Object.keys(store.snapshots).length;
    store.snapshots = {};
    store.lastUpdatedAt = Date.now();
    return count;
}

export function saveBlueprint(chatMetadata, {
    userFloorIndex,
    userFingerprint = '',
    contextFingerprint = '',
    contextFingerprintParts = null,
    blueprintText = '',
    reasoningText = '',
    model = '',
    latencyMs = 0,
    attempts = 1,
    triggerSource = '',
    contextStats = null,
    targetWordLabel = '',
    sectionsPresent = 0,
    sectionsTotal = 5,
    warnings = [],
    manualEdited = false,
    promptFingerprint = '',
    consistencyVersion = '',
} = {}) {
    const cleanText = String(blueprintText ?? '')
        .replace(/<\/?chapter_blueprint\b[^>]*>/gi, '')
        .trim();
    if (!cleanText) {
        throw new Error('Cannot save empty blueprintText');
    }
    const store = ensureChatStore(chatMetadata);
    const key = makeBlueprintKey(userFloorIndex, userFingerprint);
    const now = Date.now();
    const record = {
        key,
        userFloorIndex: Number(userFloorIndex),
        userFingerprint: String(userFingerprint || ''),
        contextFingerprint: String(contextFingerprint || ''),
        contextFingerprintParts: contextFingerprintParts && typeof contextFingerprintParts === 'object' ? { ...contextFingerprintParts } : null,
        blueprintText: cleanText,
        reasoningText: String(reasoningText ?? '').trim(),
        model: String(model || '').trim(),
        latencyMs: Math.max(0, Math.round(Number(latencyMs) || 0)),
        attempts: Math.max(0, Math.floor(Number(attempts) || 0)),
        triggerSource: String(triggerSource || '').trim(),
        contextStats: contextStats && typeof contextStats === 'object' ? { ...contextStats } : null,
        targetWordLabel: String(targetWordLabel || '').trim(),
        sectionsPresent: Math.max(0, Number(sectionsPresent) || 0),
        sectionsTotal: Math.max(1, Number(sectionsTotal) || 5),
        warnings: Array.isArray(warnings) ? warnings.map(String).slice(0, 12) : [],
        manualEdited: Boolean(manualEdited),
        schemaVersion: STATE_SCHEMA_VERSION,
        promptFingerprint: String(promptFingerprint || '').trim(),
        consistencyVersion: String(consistencyVersion || '').trim(),
        stale: false,
        staleReason: '',
        updatedAt: now,
    };
    store.blueprints[key] = record;

    const entries = Object.values(store.blueprints)
        .filter(item => item && item.key && item.blueprintText)
        .sort((a, b) => (b.updatedAt - a.updatedAt) || (b.userFloorIndex - a.userFloorIndex));
    if (entries.length > MAX_BLUEPRINTS_STORED) {
        const keepKeys = new Set(entries.slice(0, MAX_BLUEPRINTS_STORED).map(e => e.key));
        for (const k of Object.keys(store.blueprints)) {
            if (!keepKeys.has(k)) delete store.blueprints[k];
        }
    }
    store.lastUpdatedAt = now;
    return record;
}

export function resolveBlueprintForUserMessage(chatMetadata, userTurn = null, { expectedContextFingerprint = '' } = {}) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.blueprints || !userTurn || !Number.isInteger(userTurn.floorIndex)) return null;
    const fp = userTurn.fingerprint || computeMessageFingerprint(userTurn.rawText || '');
    const exactKey = makeBlueprintKey(userTurn.floorIndex, fp);
    const hit = store.blueprints[exactKey];
    if (!hit || !hit.blueprintText || Number(hit.schemaVersion || 1) < MIN_COMPATIBLE_RECORD_SCHEMA_VERSION || hit.stale === true) return null;
    if (expectedContextFingerprint) {
        if (!hit.contextFingerprint || hit.contextFingerprint !== expectedContextFingerprint) return null;
    }
    return hit;
}

export function listBlueprints(chatMetadata) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.blueprints) return [];
    return Object.values(store.blueprints)
        .filter(item => item && Number.isInteger(item.userFloorIndex) && item.blueprintText)
        .sort((a, b) => (b.userFloorIndex - a.userFloorIndex) || (b.updatedAt - a.updatedAt));
}

export function deleteBlueprintsFromFloor(chatMetadata, minFloorIndex) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.blueprints) return 0;
    const threshold = Number(minFloorIndex);
    if (!Number.isInteger(threshold) || threshold < 0) return 0;
    let removed = 0;
    for (const key of Object.keys(store.blueprints)) {
        const parsed = parseBlueprintKey(key);
        if (parsed && parsed.userFloorIndex >= threshold) {
            delete store.blueprints[key];
            removed++;
        }
    }
    if (removed > 0) store.lastUpdatedAt = Date.now();
    return removed;
}

export function clearAllBlueprints(chatMetadata) {
    const store = ensureChatStore(chatMetadata);
    const count = Object.keys(store.blueprints).length;
    store.blueprints = {};
    store.lastUpdatedAt = Date.now();
    return count;
}

export function pruneOrphanedSnapshots(chatMetadata, chat = []) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.snapshots || !Array.isArray(chat)) return 0;
    let removed = 0;
    for (const key of Object.keys(store.snapshots)) {
        const parsed = parseSnapshotKey(key);
        if (!parsed) continue;
        const { floorIndex, swipeId } = parsed;
        if (floorIndex === 0 && store.snapshots[key]?.source === 'genesis') continue;
        if (floorIndex >= chat.length) {
            delete store.snapshots[key];
            removed++;
            continue;
        }
        const msg = chat[floorIndex];
        if (!msg || msg.is_user || msg.is_system) {
            delete store.snapshots[key];
            removed++;
            continue;
        }
        if (Array.isArray(msg.swipes) && swipeId >= msg.swipes.length) {
            delete store.snapshots[key];
            removed++;
        }
    }
    if (removed > 0) {
        restoreSnapshotDerivedState(store);
    }
    const secondaryPruned = pruneFloorScopedState(store, chat.length);
    if (removed > 0 || secondaryPruned) {
        store.lastUpdatedAt = Date.now();
    }
    return removed;
}

export function resolveRecentTimelineSnapshots({
    chat = [],
    chatMetadata = null,
    beforeFloorIndex = null,
    limit = 8,
    matchEditedMessages = false,
} = {}) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.snapshots || !Array.isArray(chat) || chat.length === 0) return [];

    const maxExclusive = Number.isInteger(beforeFloorIndex)
        ? Math.min(chat.length, Math.max(0, beforeFloorIndex))
        : chat.length;
    const cap = Math.max(1, Math.floor(Number(limit) || 8));
    const results = [];

    for (let i = maxExclusive - 1; i >= 0 && results.length < cap; i--) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        const rawMes = String(msg.mes ?? '').trim();
        if (!rawMes || rawMes === '...') continue;
        const swipeId = normalizeSwipeId(msg);
        if (Array.isArray(msg.swipes) && swipeId >= msg.swipes.length) continue;
        const snap = store.snapshots[makeSnapshotKey(i, swipeId)];
        if (snap && snap.directorText
            && Number(snap.schemaVersion || 1) >= MIN_COMPATIBLE_RECORD_SCHEMA_VERSION
            && snap.stale !== true
            && (!matchEditedMessages || snapshotMatchesMessage(snap, msg))) {
            results.push({
                ...snap,
                resolvedForBeforeFloor: maxExclusive,
                fingerprintMatches: snapshotMatchesMessage(snap, msg),
            });
        }
    }
    return results;
}

export function countConsecutiveLowScoreSnapshots(recentSnapshots = []) {
    if (!Array.isArray(recentSnapshots) || recentSnapshots.length === 0) return 0;
    let streak = 0;
    for (const snap of recentSnapshots) {
        const low = (snap?.appealScore !== null && snap?.appealScore !== undefined && Number.isFinite(Number(snap.appealScore)) && Number(snap.appealScore) <= 5)
            || String(snap?.dropoffRisk || '').trim() === '高';
        if (low) streak++;
        else break;
    }
    return streak;
}

export function summarizeAppealScoreTrend(recentSnapshots = []) {
    if (!Array.isArray(recentSnapshots)) {
        return { scores: [], declineSteps: 0, delta: 0, declining: false };
    }
    const scores = [];
    for (const snapshot of recentSnapshots) {
        const rawScore = snapshot?.appealScore;
        if (rawScore === null || rawScore === undefined || String(rawScore).trim() === '') break;
        const score = Number(rawScore);
        if (!Number.isFinite(score) || score < 1 || score > 10) break;
        scores.push(score);
    }
    let declineSteps = 0;
    let strictDrops = 0;
    let peakScore = scores[0] ?? 0;
    for (let index = 0; index < scores.length - 1; index++) {
        if (scores[index] > scores[index + 1]) break;
        if (scores[index] < scores[index + 1]) {
            strictDrops++;
            peakScore = scores[index + 1];
        }
        declineSteps++;
    }
    const delta = strictDrops > 0 ? peakScore - scores[0] : 0;
    const declining = strictDrops > 0 && delta > 0;
    return {
        scores,
        declineSteps: declining ? strictDrops : 0,
        delta,
        declining,
    };
}

export function resolveActiveSnapshot({
    chat = [],
    chatMetadata = null,
    beforeFloorIndex = null,
    matchEditedMessages = false,
} = {}) {
    const store = chatMetadata?.[METADATA_KEY];
    if (!store?.snapshots || !Array.isArray(chat) || chat.length === 0) return null;

    const maxExclusive = Number.isInteger(beforeFloorIndex)
        ? Math.min(chat.length, Math.max(0, beforeFloorIndex))
        : chat.length;

    for (let i = maxExclusive - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        const rawMes = String(msg.mes ?? '').trim();
        if (!rawMes || rawMes === '...') continue;
        const swipeId = normalizeSwipeId(msg);
        if (Array.isArray(msg.swipes) && swipeId >= msg.swipes.length) continue;
        const snap = store.snapshots[makeSnapshotKey(i, swipeId)];
        if (snap && snap.directorText
            && Number(snap.schemaVersion || 1) >= MIN_COMPATIBLE_RECORD_SCHEMA_VERSION
            && snap.stale !== true
            && (!matchEditedMessages || snapshotMatchesMessage(snap, msg))) {
            return {
                ...snap,
                resolvedForBeforeFloor: maxExclusive,
                fingerprintMatches: snapshotMatchesMessage(snap, msg),
            };
        }
    }

    const genesis = store.snapshots['0::0'];
    if (genesis && genesis.source === 'genesis' && genesis.directorText && Number(genesis.schemaVersion || 1) >= MIN_COMPATIBLE_RECORD_SCHEMA_VERSION && genesis.stale !== true) {
        return {
            ...genesis,
            resolvedForBeforeFloor: maxExclusive,
            fingerprintMatches: true,
        };
    }

    return null;
}

export function findLatestAssistantFloor(chat = []) {
    if (!Array.isArray(chat)) return -1;
    for (let i = chat.length - 1; i >= 0; i--) {
        const msg = chat[i];
        if (msg && !msg.is_user && !msg.is_system && String(msg.mes ?? '').trim()) {
            return i;
        }
    }
    return -1;
}

export function shouldRunDirectorUpdate({ chat = [], previousSnapshot = null, targetFloor = -1, interval = 1, skipFirstMessage = false } = {}) {
    const n = Math.floor(Number(interval));
    const cadence = [1, 2, 3, 5, 10].includes(n) ? n : 1;
    if (cadence === 1) return true;
    if (!Array.isArray(chat) || !Number.isInteger(targetFloor) || targetFloor < 0) return false;
    let firstFloor = Number.isInteger(previousSnapshot?.floorIndex) ? previousSnapshot.floorIndex + 1 : 0;
    if (skipFirstMessage && firstFloor === 0 && targetFloor > 0) firstFloor = 1;
    let assistantTurns = 0;
    for (let i = firstFloor; i <= targetFloor && i < chat.length; i++) {
        const message = chat[i];
        if (message && !message.is_user && !message.is_system && String(message.mes ?? '').trim()) assistantTurns++;
    }
    return assistantTurns >= cadence;
}

export function extractSpoilerFreeRedAlert(snapshot, {
    consecutiveLowCount = 0,
    scoreTrend = null,
    wrapperTemplate = '',
    mode = 'always',
} = {}) {
    if (!snapshot) return '';
    const resolvedMode = mode === 'always' || mode === 'never' || mode === 'auto' ? mode : 'always';
    if (resolvedMode === 'never') return '';
    if (snapshot.source === 'genesis' || (Number.isInteger(snapshot.floorIndex) && snapshot.floorIndex <= 0)) {
        return '';
    }
    const hasScore = snapshot.appealScore !== null && snapshot.appealScore !== undefined && Number.isFinite(Number(snapshot.appealScore));
    const score = hasScore ? Number(snapshot.appealScore) : null;
    const risk = String(snapshot.dropoffRisk || '').trim();
    const trend = scoreTrend && typeof scoreTrend === 'object'
        ? scoreTrend
        : { scores: [], declineSteps: 0, delta: 0, declining: false };
    const trendScores = Array.isArray(trend.scores) ? trend.scores : [];
    const isDeclining = trend.declining === true && Number(trend.declineSteps) > 0;
    const isSignificantDecline = isDeclining && (Number(trend.declineSteps) >= 2 || (score !== null && score <= 6));
    const isRed = (score !== null && score <= 5) || risk === '高' || consecutiveLowCount >= 2 || isSignificantDecline;
    const needsVisibleCorrection = score !== null && score <= 6;
    if (resolvedMode === 'auto' && !isRed && !needsVisibleCorrection) return '';

    const rawAudit = String(snapshot.auditText || '')
        .replace(/<\/?gm_director\b[^>]*>/gi, '')
        .replace(/<\/?director_audit\b[^>]*>/gi, '')
        .trim();

    const maxItem = resolvedMode === 'always' || isRed || needsVisibleCorrection ? 5 : 3;
    const maxChars = resolvedMode === 'always' || isRed || needsVisibleCorrection ? 2200 : 850;
    let excerpt = '';
    if (rawAudit) {
        const itemRe = /(?:^|\n)\s*([1-5])\s*[.．、][^\n]*(?:\n(?![ \t]*[1-5]\s*[.．、])[^\n]*)*/g;
        const picked = [];
        let m;
        while ((m = itemRe.exec(rawAudit)) !== null) {
            const num = Number(m[1]);
            if (num >= 1 && num <= maxItem) picked.push(m[0].trim());
        }
        excerpt = (picked.length > 0 ? picked.join('\n') : rawAudit).replace(/\n{3,}/g, '\n\n').trim();
        if (excerpt.length > maxChars) {
            excerpt = excerpt.slice(0, maxChars - 4).trimEnd() + '……';
        }
    }

    const scoreTag = score !== null ? `${score}/10` : (isRed ? '低分' : '未评');
    const riskTag = risk || (isRed ? '高' : '低');
    const streakNote = consecutiveLowCount >= 2 ? `（已连续 ${consecutiveLowCount} 轮低分预警）` : '';
    const trendTag = trendScores.length > 1
        ? ` ｜ 近期评分 ${trendScores.slice(0, 4).reverse().join('→')}/10${isSignificantDecline ? `（连续下滑 ${trend.declineSteps} 次，共 ${trend.delta} 分）` : ''}`
        : '';

    if (!isRed) {
        const digestHeader = score !== null && score <= 6
            ? '【上轮客观审校摘要 · 仅含已落盘正文评估，不含后台底牌】：上一轮尚有明确可修缺口，不得称为运行顺畅或把问题缩成微调；本轮按当前因果选择能落实的一步，并说明宏观项如何保留。'
            : '【上轮客观审校摘要 · 仅含已落盘正文评估，不含后台底牌】：上一轮整体表现稳定；保留已成立的亮点，同时据实处理审校点，不推定所有问题都已解决。';
        return [
            `<director_audit_digest score="${score ?? ''}" risk="${riskTag}" streak="${consecutiveLowCount}" trend="${isSignificantDecline ? 'declining' : 'stable'}">`,
            `${digestHeader}\n评分：${scoreTag} ｜ 弃坑风险：${riskTag}${streakNote}${trendTag}`,
            excerpt || '上一轮整体节奏与质量良好，暂无额外结构瑕疵记录。',
            '</director_audit_digest>',
        ].join('\n');
    }

    const headerNote = String(wrapperTemplate || '').trim()
        || '【上轮结构诊断红警 · 仅含已落盘结构诊断，不含后台底牌】：本轮质量出现原地打转、单边换皮空转或门缝早停倾向；请在本轮推进中交付肉眼可见的状态变化与有效阅读收获。若当前用户意向指向放松日常、关系升温或亲密互动，则顺势把关系与世界质感写活，不强塞外部突袭。';

    return [
        `<director_red_alert score="${score ?? ''}" risk="${riskTag}" streak="${consecutiveLowCount}" trend="${isSignificantDecline ? 'declining' : 'stable'}">`,
        `${headerNote}\n评分：${scoreTag} ｜ 弃坑风险：${riskTag}${streakNote}${trendTag}\n评分照实记录，禁止为达成目标抬高分数。本章必须依据审校实证修正可由当前因果承接的问题；宏观方向可以留待 Stage A 滚动更新，但不得把下滑归咎于输入平淡或用户没有替故事安排剧情。`,
        excerpt || '上轮正文出现重复桥段、单边换皮空转或门缝停笔；本轮须打破原地打转，交付真实状态跃迁。',
        '</director_red_alert>',
    ].join('\n');
}

export const DEFAULT_BLUEPRINT_HEADER = [
    '【剧情参考草稿 · 建议级权重（非命令）｜主预设文风与你的原创判断优先】',
    '1. 优先级：主预设文风与格式协议 ＞ 当前正文硬事实与用户本轮行动 ＞ 本细纲。本细纲仅作剧情方向与冲突参考；文风、叙事腔调、句式节奏、人称视角、对白密度与人物声线完全以主预设和当前世界书为准，不要照搬细纲的措辞或行文腔调。',
    '2. 审核与原创权：请先以读者的眼光独立判断这条细纲是否足够精彩、有无抓人的看点、节奏松紧是否失衡。凡是觉得剧情不够精彩或缺乏读者吸引力、节奏过赶或过水/过度保守、出现降智、硬凑巧合、强行冲突、角色 OOC、无因果跳步熟稔、位格倒置、曲解用户意向、泄露未成立真相，或者单纯写得平庸套路时，你拥有 100% 舍弃、改写或按更自然的活人逻辑自由原创权——细纲内任何“留待下章/暂不展开/绝不接触”等节奏限制一律只作参考、不具硬约束力，无需照单执行也不必解释（改写的唯一目标是让本章更有看点、人物更活、节奏更对味，严禁把本来扎实锋利的冲突或转折改回平淡敷衍的安全解）。',
    '3. 纠偏与篇幅：若细纲里附带了针对上轮审校的因果纠偏，仅在与当前事实和用户行动相容时顺势落实；过渡段可随目标篇幅自由压缩，把篇幅留给更有看点的正戏。',
].join('\n');

export const FORMAL_COMBAT_BLUEPRINT_HANDOFF = '正式战斗交接：若本细纲在 {{user}} 参与的正式战斗入口收口，这仅代表细纲不预演胜负、把战斗控制权交回正文；至于本轮正文应停在开战/面板入口等下一回合操作，还是按当前主预设/世界书规则直接起骰开打，完全以你的主预设与世界书战斗协议为准（纯旁观他人交锋或小摩擦照常顺写）。';

export const DICE_CHECK_BLUEPRINT_HANDOFF = '检定/骰子优先：本细纲默认不包含也不覆盖任何骰子或属性检定结果；凡正文触及主预设或世界书规定的检定动作，须按原规则如实检定，并完全以实际骰果为准临时改写当幕及后续剧情走向（即便与细纲原假定大幅偏离、甚至推翻后续分镜也 100% 允许，严禁为贴合细纲硬保成功或篡改骰果）。';

export function resolveBlueprintHeader(rawHeader = '', { physicalAntiSpoiler = false, stopBlueprintAtFormalCombat = false, diceCheckCompat = false } = {}) {
    const clean = String(rawHeader || '').trim();
    let resolved;
    if (!clean || (clean.startsWith('【单章细纲精排') && !clean.includes('主预设文风'))) {
        resolved = DEFAULT_BLUEPRINT_HEADER;
    } else {
        const base = clean.includes('主预设文风')
            ? clean
            : `${DEFAULT_BLUEPRINT_HEADER}\n补充说明：${clean}`;
        resolved = physicalAntiSpoiler
            ? base.replace(/(?:误透|泄露|参考)\s*\[1\.\]\s*(?:底牌|秘密)?/g, '泄露未在正文中成立的隐藏真相')
            : base;
    }
    const extras = [];
    if (stopBlueprintAtFormalCombat === true && !resolved.includes('正式战斗交接')) {
        extras.push(FORMAL_COMBAT_BLUEPRINT_HANDOFF);
    }
    if (diceCheckCompat === true && !resolved.includes('检定/骰子优先')) {
        extras.push(DICE_CHECK_BLUEPRINT_HANDOFF);
    }
    if (extras.length > 0) {
        return [resolved, ...extras.map((text, idx) => `${4 + idx}. ${text}`)].join('\n');
    }
    return resolved;
}

export function extractCurrentFloorRewriteCritique(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return '';
    if (snapshot.source === 'genesis' || !Number.isInteger(snapshot.floorIndex) || snapshot.floorIndex < 0) return '';
    const hasScore = snapshot.appealScore !== null && snapshot.appealScore !== undefined && Number.isFinite(Number(snapshot.appealScore));
    const score = hasScore ? Number(snapshot.appealScore) : null;
    const risk = String(snapshot.dropoffRisk || '').trim() || (score !== null && score <= 5 ? '高' : '中');
    const swipeId = Math.max(0, Number(snapshot.swipeId) || 0);
    const rawAudit = String(snapshot.auditText || '')
        .replace(/<\/?gm_director\b[^>]*>/gi, '')
        .replace(/<\/?director_audit\b[^>]*>/gi, '')
        .trim();
    const itemRe = /(?:^|\n)\s*([1-5])\s*[.．、][^\n]*(?:\n(?![ \t]*[1-5]\s*[.．、])[^\n]*)*/g;
    const picked = [];
    let m;
    while ((m = itemRe.exec(rawAudit)) !== null) {
        const cleanedItem = m[0].trim();
        if (!cleanedItem || /\[1\.\s*(?:后台|深锁|暗线|底牌)/.test(cleanedItem)) continue;
        picked.push(cleanedItem);
    }
    let excerpt = (picked.length > 0 ? picked.join('\n') : rawAudit)
        .replace(/^\s*.*\[1\.\s*(?:后台|深锁|暗线|底牌).*$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    if (excerpt.length > 2600) {
        excerpt = excerpt.slice(0, 2596).trimEnd() + '……';
    }
    const scoreTag = score !== null ? `${score}/10` : '未评';
    return [
        `<current_floor_rewrite_critique floor="${snapshot.floorIndex}" swipe="${swipeId}" score="${score ?? ''}" risk="${risk}">`,
        `【本楼重写缺陷清单 · 仅用于重修本楼废稿（第 #${snapshot.floorIndex} 楼 Swipe #${swipeId}），不代表下一章剧情，不含后台底牌】`,
        `原版评分：${scoreTag} ｜ 弃坑风险：${risk}`,
        '请对照下方具体痛点重写本楼（优先修实质缺陷：降智、套路、OOC、节奏拖沓或没兑现看点）；硬事实与用户本轮行动不变，主预设文风与声线 100% 优先。',
        excerpt || '原版未留存分条审计文本；请避免复演原版拖沓、平淡或套路化桥段，交付更鲜活自然的推进。',
        '</current_floor_rewrite_critique>',
    ].join('\n');
}

export const EROTIC_SPECIALIZATION_MAIN_XML = [
    '<erotic_specialization_mode active="true">',
    '【色色特化模式已开启（高密度福利与感官特写 · 零降智不白给）】',
    '- 镜头与情境轴：在推进正事与真实因果的同时，放开写足感官微距特写（外貌体态魅力、服饰剪裁与材质贴合感、气息温差、贴身距离压迫与视线拉锯）以及由人物真实动线、私密/半公开边缘与身份位格落差自然长出的新鲜福利和禁忌刺激；每章构图求变，严禁靠天降降智巧合硬凑廉价意外，严禁流水线解剖学词表与油腻套话复读。',
    '- 人格与好感防线轴：严禁因此降低剧情智商、扭曲角色原有性格或让普通好感角色无因果一秒倒贴白给；当事人的恼羞、戒备、反拿捏、克制遮掩或顺势反逗须 100% 长在原性格骨头、真实好感阶段与位格差上；临界不可逆核心关系升级留待 {{user}} 决定，并 100% 严守 <story_flavor_profile> 中所有负向硬避雷项（≤-70%）。',
    '</erotic_specialization_mode>',
].join('\n');

export function buildDirectorSlotParts(snapshot, bookTelemetry = null, {
    consecutiveLowCount = 0,
    scoreTrend = null,
    blueprint = null,
    wrappers = {},
    auditFeedbackMode = 'always',
    physicalAntiSpoiler = false,
    stripWhiteBear = true,
    flavorProfileXml = '',
    factLedgerXml = '',
    rewriteCritiqueXml = '',
    eroticSpecializationEnabled = false,
    stopBlueprintAtFormalCombat = false,
    diceCheckCompat = false,
} = {}) {
    const bookScaleMeterXml = String(bookTelemetry?.formattedXml || '').trim();
    const cleanRewriteCritique = String(rewriteCritiqueXml || '').trim();
    const rawDirectorInner = snapshot && String(snapshot.directorText ?? '').trim()
        ? String(snapshot.directorText).replace(/<\/?gm_director\b[^>]*>/gi, '').trim()
        : '';

    let redAlertXml = '';
    let directorXml = '';
    let firewallMeta = { strippedSections: [], strippedChars: 0, mode: 'empty' };
    const hasActiveBlueprint = Boolean(blueprint && String(blueprint.blueprintText ?? '').trim());
    if (rawDirectorInner) {
        redAlertXml = cleanRewriteCritique
            ? ''
            : extractSpoilerFreeRedAlert(snapshot, {
                consecutiveLowCount,
                scoreTrend,
                wrapperTemplate: wrappers.redAlertHeader || '',
                mode: auditFeedbackMode,
            });
        const view = buildMainModelDirectorView(rawDirectorInner, {
            physicalAntiSpoiler: Boolean(physicalAntiSpoiler),
            stripWhiteBear: Boolean(stripWhiteBear),
            hasActiveBlueprint,
        });
        firewallMeta = {
            strippedSections: view.strippedSections,
            strippedChars: view.strippedChars,
            mode: view.mode,
        };
        const floorLabel = snapshot.source === 'genesis'
            ? '开局预推'
            : `基于第 #${snapshot.floorIndex} 楼定稿（Swipe #${snapshot.swipeId}）`;
        const rawHeader = String(wrappers.directorHeader || '').trim();
        const defaultHeader = physicalAntiSpoiler
            ? '【外部剧作导演动态航标（已启用物理防剧透隔离）】① 承接硬世界连续性、符合社会位格的外部漩涡可见震波与 ΔState≠0 要求（禁无故吃书、禁把小事硬吹大、禁单边换皮）；② 未揭底牌已在发送前物理剥离，仅依眼前可见事实自然推演；③ 若建议出现角色 OOC、位格倒置、曲解用户意向或设计平庸套路，主模型享有 100% 否决纠偏与改道权。'
            : '【外部剧作导演动态航标】① 承接硬世界连续性、外部独立漩涡的可见震波与 ΔState≠0 要求（禁无故吃书与单边换皮）；② 后台深锁底牌仅供保一致，前台正文与对白严禁提前剧透；③ 开放剧情灵感池属非强制创意火花，遇到用户反方向选择时 100% 让位。';
        const hasStaleHeaderCue = /\[1\.\]|\[3\.\]|严禁提前剧透|后台未揭底牌|开放剧情灵感池/.test(rawHeader);
        let directorHeader = (physicalAntiSpoiler && (!rawHeader || hasStaleHeaderCue))
            ? defaultHeader
            : (rawHeader || defaultHeader);
        if (hasActiveBlueprint && /开放剧情灵感池/.test(directorHeader)) {
            directorHeader = directorHeader
                .replace(/[；;。]?\s*(?:[①②③④⑤]\s*)?[^；;。\n]*开放剧情灵感池[^；;。\n]*/g, '')
                .replace(/^(?:【[^】]+】)\s*[；;，,]+/, m => m.replace(/[；;，,]+$/, ''))
                .replace(/[；;]{2,}/g, '；')
                .trim();
        }
        if (view.text) {
            directorXml = [
                `<gm_director source="external_director" state="${floorLabel}">`,
                directorHeader,
                view.text,
                '</gm_director>',
            ].join('\n');
        }
    }

    const rawBlueprintInner = blueprint && String(blueprint.blueprintText ?? '').trim()
        ? String(blueprint.blueprintText).replace(/<\/?chapter_blueprint\b[^>]*>/gi, '').trim()
        : '';
    let blueprintXml = '';
    if (rawBlueprintInner) {
        const floorAttr = Number.isInteger(blueprint.userFloorIndex) ? ` floor="${blueprint.userFloorIndex}"` : '';
        const wordAttr = blueprint.targetWordLabel ? ` target="${String(blueprint.targetWordLabel).replace(/"/g, '')}"` : '';
        const blueprintHeader = resolveBlueprintHeader(wrappers.blueprintHeader, { physicalAntiSpoiler, stopBlueprintAtFormalCombat, diceCheckCompat });
        blueprintXml = [
            `<chapter_blueprint source="chapter_architect"${floorAttr}${wordAttr}>`,
            blueprintHeader,
            rawBlueprintInner,
            '</chapter_blueprint>',
        ].join('\n');
    }

    const cleanFlavor = String(flavorProfileXml || '').trim();
    const cleanLedger = String(factLedgerXml || '').trim();
    const eroticSpecializationXml = eroticSpecializationEnabled === true ? EROTIC_SPECIALIZATION_MAIN_XML : '';
    if (!directorXml && !blueprintXml && !cleanFlavor && !cleanLedger && !cleanRewriteCritique && !eroticSpecializationXml) {
        return {
            bookScaleMeterXml,
            redAlertXml: '',
            rewriteCritiqueXml: '',
            directorXml: '',
            blueprintXml: '',
            flavorProfileXml: '',
            eroticSpecializationXml: '',
            firewallMeta,
            combined: '',
        };
    }
    const combined = [
        bookScaleMeterXml,
        cleanLedger,
        cleanRewriteCritique || redAlertXml,
        directorXml,
        blueprintXml,
        cleanFlavor,
        eroticSpecializationXml,
    ].filter(Boolean).join('\n\n');
    return {
        bookScaleMeterXml,
        redAlertXml,
        rewriteCritiqueXml: cleanRewriteCritique,
        directorXml,
        blueprintXml,
        flavorProfileXml: cleanFlavor,
        eroticSpecializationXml,
        firewallMeta,
        combined,
    };
}

export function formatInjectedDirectorPrompt(snapshot, bookTelemetry = null, options = {}) {
    return buildDirectorSlotParts(snapshot, bookTelemetry, options).combined;
}
