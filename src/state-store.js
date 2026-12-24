/**
 * Timeline-safe per-floor x per-swipe snapshot store for ST-GM-Director (Public).
 *
 * Uses an isolated namespace (`st_gm_director_public`) so it never collides with
 * other director plugins or private local installations.
 */

import { edition } from './edition.js';

export const APP_VERSION = '1.5.10';
export const STATE_SCHEMA_VERSION = 2;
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
                scope: 'turn', // 'turn' | 'persistent'
                content: '',
                updatedAt: 0,
            },
            lastUpdatedAt: 0,
        };
    }
    const store = chatMetadata[METADATA_KEY];
    if (Number(store.version) < STATE_SCHEMA_VERSION) {
        store.version = STATE_SCHEMA_VERSION;
        store.migratedAt = Date.now();
        store.migrationNote = '旧版快照/细纲保留供审计，不直接作为当前运行态注入';
    }
    if (!store.snapshots || typeof store.snapshots !== 'object' || Array.isArray(store.snapshots)) {
        store.snapshots = {};
    }
    if (!store.blueprints || typeof store.blueprints !== 'object' || Array.isArray(store.blueprints)) {
        store.blueprints = {};
    }
    if (!store.readerNote || typeof store.readerNote !== 'object' || Array.isArray(store.readerNote)) {
        store.readerNote = { enabled: false, scope: 'turn', content: '', updatedAt: 0 };
    }
    return store;
}

export function saveSnapshot(chatMetadata, {
    floorIndex,
    swipeId = 0,
    messageFingerprint = '',
    directorText = '',
    auditText = '',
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
        reasoningText: String(reasoningText ?? '').trim(),
        verdict: Object.hasOwn(VERDICTS, verdict) ? verdict : VERDICTS.KEEP_EVOLVE,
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
    if (removed > 0) store.lastUpdatedAt = Date.now();
    return removed;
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
    if (!hit || !hit.blueprintText || Number(hit.schemaVersion || 1) < STATE_SCHEMA_VERSION || hit.stale === true) return null;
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
    if (removed > 0) store.lastUpdatedAt = Date.now();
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
            && Number(snap.schemaVersion || 1) >= STATE_SCHEMA_VERSION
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
            && Number(snap.schemaVersion || 1) >= STATE_SCHEMA_VERSION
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
    if (genesis && genesis.source === 'genesis' && genesis.directorText && Number(genesis.schemaVersion || 1) >= STATE_SCHEMA_VERSION && genesis.stale !== true) {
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

export function buildDirectorSlotParts(snapshot, bookTelemetry = null, {
    consecutiveLowCount = 0,
    scoreTrend = null,
    blueprint = null,
    wrappers = {},
    auditFeedbackMode = 'always',
} = {}) {
    const bookScaleMeterXml = String(bookTelemetry?.formattedXml || '').trim();
    const rawDirectorInner = snapshot && String(snapshot.directorText ?? '').trim()
        ? String(snapshot.directorText).replace(/<\/?gm_director\b[^>]*>/gi, '').trim()
        : '';

    let redAlertXml = '';
    let directorXml = '';
    if (rawDirectorInner) {
        redAlertXml = extractSpoilerFreeRedAlert(snapshot, {
            consecutiveLowCount,
            scoreTrend,
            wrapperTemplate: wrappers.redAlertHeader || '',
            mode: auditFeedbackMode,
        });
        const floorLabel = snapshot.source === 'genesis'
            ? '开局预推'
            : `基于第 #${snapshot.floorIndex} 楼定稿（Swipe #${snapshot.swipeId}）`;
        const directorHeader = String(wrappers.directorHeader || '').trim()
            || '【外部剧作导演动态航标】① 承接硬世界连续性、外部独立漩涡的可见震波与 ΔState≠0 要求（禁无故吃书与单边换皮）；② [1.] 后台深锁底牌仅供保一致，前台正文与对白严禁提前剧透；③ [3.] 开放剧情灵感池属非强制创意火花，遇到用户反方向选择时 100% 让位。';
        directorXml = [
            `<gm_director source="external_director" state="${floorLabel}">`,
            directorHeader,
            rawDirectorInner,
            '</gm_director>',
        ].join('\n');
    }

    const rawBlueprintInner = blueprint && String(blueprint.blueprintText ?? '').trim()
        ? String(blueprint.blueprintText).replace(/<\/?chapter_blueprint\b[^>]*>/gi, '').trim()
        : '';
    let blueprintXml = '';
    if (rawBlueprintInner) {
        const floorAttr = Number.isInteger(blueprint.userFloorIndex) ? ` floor="${blueprint.userFloorIndex}"` : '';
        const wordAttr = blueprint.targetWordLabel ? ` target="${String(blueprint.targetWordLabel).replace(/"/g, '')}"` : '';
        const blueprintHeader = String(wrappers.blueprintHeader || '').trim()
            || '【单章细纲精排 · 灵活共创骨架】① 优先演透贴合当前核心看点与主副相的折光、阶段收获与章末余韵；② 若细纲包含针对上轮审校的因果纠偏方向，正文在尊重硬事实与用户当轮明确行动的前提下自然落实，不为迎合清单生造场景或巧合；③ 若细纲存在硬事实冲突、误透 [1.] 底牌、节奏错位、硬造低格局冲突、强压用户选择、角色 OOC/性格塌缩、无硬因果跳过关系阶段、位格倒置、强行让弱势方主导高位者或曲解用户实际意向，主模型保留 100% 否决与调整权（须保持 ΔState≠0）；④ 依目标篇幅弹性压缩过渡段，保留临场发挥空间。';
        blueprintXml = [
            `<chapter_blueprint source="chapter_architect"${floorAttr}${wordAttr}>`,
            blueprintHeader,
            rawBlueprintInner,
            '</chapter_blueprint>',
        ].join('\n');
    }

    if (!directorXml && !blueprintXml) {
        return { bookScaleMeterXml, redAlertXml: '', directorXml: '', blueprintXml: '', combined: '' };
    }
    const combined = [bookScaleMeterXml, redAlertXml, directorXml, blueprintXml].filter(Boolean).join('\n\n');
    return { bookScaleMeterXml, redAlertXml, directorXml, blueprintXml, combined };
}

export function formatInjectedDirectorPrompt(snapshot, bookTelemetry = null, options = {}) {
    return buildDirectorSlotParts(snapshot, bookTelemetry, options).combined;
}
