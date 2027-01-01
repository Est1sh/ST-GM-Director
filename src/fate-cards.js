/**
 * Fate Cards (奇遇抽卡 / 破局抽卡) v4 runtime engine.
 * Pure, DOM-free module:
 * - Single-pull currency: 1 星筹 = 1 次单抽 (schemaVersion: 3; lossless v2 -> v3 migration)
 * - Base rates R 88% / SR 10% / SSR 2%; global 10-pull SR+ pity; SSR soft ramp 26..34 (+7%/pull), hard pity 35
 * - 3 accrual modes calibrated to ~15-18 single pulls/volume (~1.25-1.5 volumes/SSR, 2-vol hard pity):
 *   1. 'words' (default): clean stripped story words (25,000/token, range 5,000..50,000, cap 35)
 *   2. 'floors': committed story floors (4/token, range 1..20, cap 35)
 *   3. 'milestone': Stage A piggyback achievement awards (cap 40, cooldown + dedup + non-canon guard)
 * - Single pull (1 token) vs 5-pull ritual (5 tokens, zero forced discard, 1 free same-tier redraw)
 * - 8-slot per-chat backpack (hand) + hardExclude cap (latest 5 hand cards) + global read-only 300-card codex
 * - 3-state anti-swallow lifecycle: deferred (stays armed) -> active (min hold) -> resolved (archived)
 */

import { FATE_CARDS_300, FATE_CARDS_BY_ID } from './fate-cards-bank.js';
import { ARCANA_CARDS_150, ARCANA_CARDS_BY_ID, ARCANA_SUITS, ARCANA_SUITS_BY_KEY } from './fate-cards-arcana-bank.js';

export { ARCANA_CARDS_150, ARCANA_CARDS_BY_ID, ARCANA_SUITS, ARCANA_SUITS_BY_KEY, FATE_CARDS_300, FATE_CARDS_BY_ID };

export const FATE_POOLS = Object.freeze({
    ARCANA_150: 'arcana_150',
    LEGACY_300: 'legacy_300',
});
export const DEFAULT_FATE_POOL = FATE_POOLS.ARCANA_150;
export const ALL_FATE_CARDS_BY_ID = Object.freeze({ ...FATE_CARDS_BY_ID, ...ARCANA_CARDS_BY_ID });

export function normalizeFatePool(raw) {
    return String(raw ?? '').trim().toLowerCase() === FATE_POOLS.LEGACY_300
        ? FATE_POOLS.LEGACY_300
        : FATE_POOLS.ARCANA_150;
}

export function getFateBankForPool(pool = DEFAULT_FATE_POOL) {
    return normalizeFatePool(pool) === FATE_POOLS.LEGACY_300 ? FATE_CARDS_300 : ARCANA_CARDS_150;
}

export function getFateCardById(cardId) {
    if (!cardId || typeof cardId !== 'string') return null;
    return ALL_FATE_CARDS_BY_ID[cardId] || null;
}

export const FATE_ACCRUAL_MODES = Object.freeze({
    WORDS: 'words',
    FLOORS: 'floors',
    MILESTONE: 'milestone',
});

export const FATE_CARD_SCHEMA_VERSION = 4;
export const FATE_CARD_FLOOR_INTERVAL = 4;
export const FATE_CARD_FLOOR_INTERVAL_MIN = 1;
export const FATE_CARD_FLOOR_INTERVAL_MAX = 20;
export const FATE_CARD_WORD_INTERVAL = 25000;
export const FATE_CARD_WORD_INTERVAL_MIN = 5000;
export const FATE_CARD_WORD_INTERVAL_MAX = 50000;
export const FATE_CARD_PULL_SIZE = 5;
export const FATE_CARD_SINGLE_COST = 1;
export const FATE_CARD_FIVE_COST = 5;
export const FATE_CARD_MAX_PICKS_PER_DRAW = 5;
export const FATE_CARD_MAX_CHARGES = 35;
export const FATE_CARD_MILESTONE_MAX_CHARGES = 40;
export const FATE_CARD_MAX_HAND = 8;
export const FATE_CARD_MAX_ACTIVE_SLOTS = 3;
export const FATE_CARD_MAX_IMPRINTS = 5;
export const FATE_CARD_MAX_IMPRINT_HISTORY = 60;
export const FATE_CARD_HAND_EXCLUDE_RECENT = 5;
export const FATE_CARD_AVOID_LIMIT = 20;
export const FATE_CARD_SR_PITY_THRESHOLD = 5;
export const FATE_CARD_SOFT_PITY_START = 20;
export const FATE_CARD_PITY_THRESHOLD = 30;
export const FATE_CARD_MAX_SETTLED_ANCHORS = 20;
export const FATE_CARD_MAX_AWARDED_MILESTONES = 80;
export const FATE_CARD_DEFERRED_HINT_THRESHOLD = 4;

export const FATE_CARD_LIFECYCLE = Object.freeze({
    R: Object.freeze({ minTurns: 2, maxTurns: 8 }),
    SR: Object.freeze({ minTurns: 5, maxTurns: 15 }),
    SSR: Object.freeze({ minTurns: 0, maxTurns: 0 }),
});

export const FATE_MILESTONE_TIERS = Object.freeze({
    minor: Object.freeze({ label: '小支线', min: 1, max: 1, cooldownFloors: 0 }),
    bond: Object.freeze({ label: '关系突破', min: 1, max: 2, cooldownFloors: 0 }),
    main: Object.freeze({ label: '阶段主线', min: 3, max: 3, cooldownFloors: 0 }),
    volume: Object.freeze({ label: '整卷完结', min: 5, max: 6, cooldownFloors: 5 }),
});

// SHA-256 hex digest of normalized unlock phrase (lowercase, trimmed).
const FATE_UNLOCK_SHA256 = '6b82b73b73f7bb042a6605be41f9fa7a7f8e84f58a0c4cbb1b2f6e420cf2b37a';

export const FATE_TIER_RATES = Object.freeze({ R: 0.88, SR: 0.10, SSR: 0.02 });

export function normalizeFateAccrualMode(raw) {
    const s = String(raw ?? '').trim().toLowerCase();
    if (s === FATE_ACCRUAL_MODES.FLOORS) return FATE_ACCRUAL_MODES.FLOORS;
    if (s === FATE_ACCRUAL_MODES.WORDS) return FATE_ACCRUAL_MODES.WORDS;
    return FATE_ACCRUAL_MODES.MILESTONE;
}

export function normalizeFateFloorInterval(raw) {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n)) return FATE_CARD_FLOOR_INTERVAL;
    return Math.max(FATE_CARD_FLOOR_INTERVAL_MIN, Math.min(FATE_CARD_FLOOR_INTERVAL_MAX, n));
}

export function normalizeFateWordInterval(raw) {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n)) return FATE_CARD_WORD_INTERVAL;
    return Math.max(FATE_CARD_WORD_INTERVAL_MIN, Math.min(FATE_CARD_WORD_INTERVAL_MAX, n));
}

export function getEffectiveMaxCharges(mode = FATE_ACCRUAL_MODES.WORDS) {
    return normalizeFateAccrualMode(mode) === FATE_ACCRUAL_MODES.MILESTONE
        ? FATE_CARD_MILESTONE_MAX_CHARGES
        : FATE_CARD_MAX_CHARGES;
}

/**
 * Returns SSR probability for the upcoming single card given `pityCards` consecutive non-SSR cards.
 * Pulls 1..20 (misses 0..19): 2% | 21..29 (misses 20..28): +8%/pull (10..74%) | 30 (misses >= 29): 100%.
 */
export function getSsrRateForPity(pityCards = 0) {
    const p = Math.max(0, Math.floor(Number(pityCards) || 0));
    if (p >= FATE_CARD_PITY_THRESHOLD - 1) return 1.0;
    if (p >= FATE_CARD_SOFT_PITY_START) {
        return Number((FATE_TIER_RATES.SSR + (p - FATE_CARD_SOFT_PITY_START + 1) * 0.08).toFixed(4));
    }
    return FATE_TIER_RATES.SSR;
}

export function getFateTierRatesForPity(pityCards = 0, srMisses = 0) {
    const ssr = getSsrRateForPity(pityCards);
    if (ssr >= 1) return { R: 0, SR: 0, SSR: 1 };
    const srPity = Math.max(0, Math.floor(Number(srMisses) || 0)) >= FATE_CARD_SR_PITY_THRESHOLD - 1;
    if (srPity) {
        return { R: 0, SR: Number((1 - ssr).toFixed(4)), SSR: ssr };
    }
    const sr = FATE_TIER_RATES.SR;
    const r = Math.max(0, Number((1 - sr - ssr).toFixed(4)));
    return { R: r, SR: sr, SSR: ssr };
}

export function normalizeUnlockAnswer(raw) {
    return String(raw ?? '').trim().toLowerCase();
}

async function sha256Hex(text) {
    const s = String(text ?? '');
    if (globalThis.crypto?.subtle?.digest && typeof TextEncoder !== 'undefined') {
        const bytes = new TextEncoder().encode(s);
        const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
    }
    if (typeof process !== 'undefined' && process.versions?.node) {
        const mod = await import('node:crypto');
        return mod.createHash('sha256').update(s, 'utf8').digest('hex');
    }
    throw new Error('当前环境不支持 SHA-256 校验');
}

export async function verifyFateUnlockAnswer(rawInput) {
    const normalized = normalizeUnlockAnswer(rawInput);
    if (!normalized) return false;
    const digest = await sha256Hex(normalized);
    return digest === FATE_UNLOCK_SHA256;
}

export function countCommittedStoryFloors(chatMessages = []) {
    if (!Array.isArray(chatMessages)) return 0;
    let count = 0;
    for (const msg of chatMessages) {
        if (!msg || msg.is_user || msg.is_system) continue;
        if (typeof msg.mes !== 'string') continue;
        if (msg.mes.trim().length < 40) continue;
        count += 1;
    }
    return count;
}

export function createDefaultFateCardsState(
    initialFloorCount = -1,
    floorInterval = FATE_CARD_FLOOR_INTERVAL,
    wordInterval = FATE_CARD_WORD_INTERVAL,
    initialWordCount = -1,
) {
    return {
        schemaVersion: FATE_CARD_SCHEMA_VERSION,
        pool: DEFAULT_FATE_POOL,
        charges: FATE_CARD_SINGLE_COST,
        maxCharges: FATE_CARD_MILESTONE_MAX_CHARGES,
        earnedThroughFloor: Number.isInteger(initialFloorCount) && initialFloorCount >= 0 ? initialFloorCount : -1,
        floorInterval: normalizeFateFloorInterval(floorInterval),
        earnedThroughWords: Number.isInteger(initialWordCount) && initialWordCount >= 0 ? initialWordCount : -1,
        wordInterval: normalizeFateWordInterval(wordInterval),
        pitySsrMisses: 0,
        pitySrMisses: 0,
        currentDrawPicks: 0,
        rerollUsed: true,
        avoidIds: [],
        lastDraw: [],
        hand: [],
        activeSlots: [],
        archivedIds: [],
        settledAnchors: [],
        lastingImprints: [],
        imprintHistory: [],
        awardedMilestones: [],
        milestoneDebt: 0,
        freeModeUsedCount: 0,
        totalPulls: 0,
    };
}

export function syncFateFloorInterval(state, rawInterval, committedFloor = -1) {
    if (!state || typeof state !== 'object') return FATE_CARD_FLOOR_INTERVAL;
    const oldInterval = normalizeFateFloorInterval(state.floorInterval);
    const nextInterval = normalizeFateFloorInterval(rawInterval);
    state.floorInterval = nextInterval;
    const safeFloor = Math.floor(Number(committedFloor));
    if (Number.isInteger(safeFloor) && safeFloor >= 0 && nextInterval < oldInterval) {
        if (state.earnedThroughFloor >= 0 && safeFloor - state.earnedThroughFloor >= nextInterval) {
            state.earnedThroughFloor = safeFloor;
        }
    }
    return nextInterval;
}

export function syncFateWordInterval(state, rawInterval, committedWords = -1) {
    if (!state || typeof state !== 'object') return FATE_CARD_WORD_INTERVAL;
    const oldInterval = normalizeFateWordInterval(state.wordInterval);
    const nextInterval = normalizeFateWordInterval(rawInterval);
    state.wordInterval = nextInterval;
    const safeWords = Math.floor(Number(committedWords));
    if (Number.isInteger(safeWords) && safeWords >= 0 && nextInterval < oldInterval) {
        if (state.earnedThroughWords >= 0 && safeWords - state.earnedThroughWords >= nextInterval) {
            state.earnedThroughWords = safeWords;
        }
    }
    return nextInterval;
}

export function ensureFateCardsState(store, currentFloorCount = 0, floorInterval, opts = {}) {
    const safeFloor = Math.max(0, Math.floor(Number(currentFloorCount) || 0));
    const hasCustomFloorInterval = floorInterval !== undefined && floorInterval !== null;
    const hasWordCount = opts && opts.currentWordCount !== undefined && opts.currentWordCount !== null;
    const safeWords = hasWordCount ? Math.max(0, Math.floor(Number(opts.currentWordCount) || 0)) : -1;
    const hasCustomWordInterval = opts && opts.wordInterval !== undefined && opts.wordInterval !== null;
    const mode = opts && opts.accrualMode ? normalizeFateAccrualMode(opts.accrualMode) : null;

    if (!store.fateCards || typeof store.fateCards !== 'object' || Array.isArray(store.fateCards)) {
        store.fateCards = createDefaultFateCardsState(
            safeFloor,
            hasCustomFloorInterval ? floorInterval : FATE_CARD_FLOOR_INTERVAL,
            hasCustomWordInterval ? opts.wordInterval : FATE_CARD_WORD_INTERVAL,
            safeWords,
        );
        if (mode) store.fateCards.maxCharges = getEffectiveMaxCharges(mode);
        return store.fateCards;
    }

    const st = store.fateCards;
    const prevSchema = Number.isInteger(st.schemaVersion) ? st.schemaVersion : 1;

    // Legacy v1 saves counted pitySsrMisses in 5-pull units instead of single cards.
    const isLegacyV1 = prevSchema < 2
        && st.wordInterval === undefined
        && st.earnedThroughWords === undefined
        && st.currentDrawPicks === undefined;
    if (isLegacyV1 && Number.isFinite(st.pitySsrMisses) && st.pitySsrMisses > 0) {
        st.pitySsrMisses = Math.min(FATE_CARD_PITY_THRESHOLD - 1, Math.floor(st.pitySsrMisses) * FATE_CARD_PULL_SIZE);
    }

    // Lossless v2 -> v3 migration: convert 5-pull tokens to single-pull tokens (x5), preserve card pity.
    if (prevSchema < 3) {
        const rawCharges = Number.isFinite(st.charges) ? Math.max(0, Math.floor(st.charges)) : 1;
        st.charges = rawCharges * FATE_CARD_FIVE_COST;
        if (!Number.isFinite(st.pitySrMisses)) st.pitySrMisses = 0;
        if (st.floorInterval === 5 && !hasCustomFloorInterval) {
            st.floorInterval = FATE_CARD_FLOOR_INTERVAL;
        }
        if (typeof st.rerollUsed !== 'boolean') st.rerollUsed = true;
    }

    st.schemaVersion = FATE_CARD_SCHEMA_VERSION;
    if (!Number.isFinite(st.charges)) st.charges = FATE_CARD_SINGLE_COST;
    // Never truncate earned charges when switching down from milestone (cap 25) to words/floors (cap 18).
    st.charges = Math.max(0, Math.floor(st.charges));
    st.maxCharges = mode
        ? getEffectiveMaxCharges(mode)
        : Math.max(1, Math.floor(Number(st.maxCharges) || FATE_CARD_MAX_CHARGES));
    st.floorInterval = normalizeFateFloorInterval(st.floorInterval);
    st.wordInterval = normalizeFateWordInterval(st.wordInterval);
    if (!Number.isInteger(st.earnedThroughFloor) || (st.earnedThroughFloor < 0 && safeFloor > 0)) {
        st.earnedThroughFloor = safeFloor > 0 ? safeFloor : (Number.isInteger(st.earnedThroughFloor) ? st.earnedThroughFloor : -1);
    }
    if (hasWordCount && safeWords > 0 && (!Number.isInteger(st.earnedThroughWords) || st.earnedThroughWords < 0)) {
        st.earnedThroughWords = safeWords;
    } else if (hasWordCount && st.earnedThroughWords === 0 && st.earnedThroughFloor > 0 && safeWords >= st.wordInterval) {
        st.earnedThroughWords = safeWords;
    } else if (!Number.isInteger(st.earnedThroughWords)) {
        st.earnedThroughWords = -1;
    }
    if (hasCustomFloorInterval) {
        const effectiveFloorIv = (prevSchema < 3 && floorInterval === 5) ? FATE_CARD_FLOOR_INTERVAL : floorInterval;
        syncFateFloorInterval(st, effectiveFloorIv, safeFloor);
    }
    if (hasCustomWordInterval) {
        syncFateWordInterval(st, opts.wordInterval, safeWords);
    }
    st.pitySsrMisses = Math.max(0, Math.floor(Number(st.pitySsrMisses) || 0));
    st.pitySrMisses = Math.max(0, Math.floor(Number(st.pitySrMisses) || 0));
    if (typeof st.rerollUsed !== 'boolean') st.rerollUsed = true;
    if (!Array.isArray(st.avoidIds)) st.avoidIds = [];
    if (!Array.isArray(st.lastDraw)) st.lastDraw = [];
    if (!Number.isInteger(st.currentDrawPicks) || st.currentDrawPicks < 0 || st.lastDraw.length === 0) {
        st.currentDrawPicks = 0;
    }
    if (!Array.isArray(st.hand)) st.hand = [];
    if (!Array.isArray(st.activeSlots)) st.activeSlots = [];
    for (const slot of st.activeSlots) {
        if (!slot || typeof slot !== 'object') continue;
        const life = FATE_CARD_LIFECYCLE[slot.rarity] || FATE_CARD_LIFECYCLE.R;
        if (!Number.isFinite(slot.deferredTurns) || slot.deferredTurns < 0) slot.deferredTurns = 0;
        if (!Number.isFinite(slot.minTurns)) slot.minTurns = life.minTurns;
        if (!Number.isFinite(slot.maxTurns) || (slot.rarity === 'R' && slot.maxTurns === 1) || (slot.rarity === 'SR' && slot.maxTurns === 5)) {
            slot.maxTurns = life.maxTurns;
        }
    }
    if (!Array.isArray(st.archivedIds)) st.archivedIds = [];
    if (!Array.isArray(st.settledAnchors)) st.settledAnchors = [];
    if (!Array.isArray(st.lastingImprints)) st.lastingImprints = [];
    if (!Array.isArray(st.imprintHistory)) st.imprintHistory = [];
    if (!Array.isArray(st.awardedMilestones)) st.awardedMilestones = [];
    st.milestoneDebt = Math.max(0, Math.floor(Number(st.milestoneDebt) || 0));
    st.pool = normalizeFatePool(opts?.pool ?? st.pool);
    st.freeModeUsedCount = Math.max(0, Math.floor(Number(st.freeModeUsedCount) || 0));
    st.totalPulls = Math.max(0, Math.floor(Number(st.totalPulls) || 0));
    return st;
}

/**
 * Global read-only museum codex helpers (stored in extension_settings across chats).
 */
export function ensureFateCodex(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { version: 1, entries: {} };
    }
    if (!raw.entries || typeof raw.entries !== 'object' || Array.isArray(raw.entries)) {
        raw.entries = {};
    }
    raw.version = 1;
    return raw;
}

export function recordFateCodexDrawn(codex, cardIdOrIds, now = Date.now()) {
    const safe = ensureFateCodex(codex);
    const ids = Array.isArray(cardIdOrIds) ? cardIdOrIds : [cardIdOrIds];
    let changed = false;
    for (const id of ids) {
        if (!id || typeof id !== 'string' || !ALL_FATE_CARDS_BY_ID[id]) continue;
        const cur = safe.entries[id];
        if (!cur || typeof cur !== 'object') {
            safe.entries[id] = { firstDrawnAt: now, drawnCount: 1, experienced: false, experiencedAt: 0 };
        } else {
            cur.drawnCount = Math.max(1, Math.floor(Number(cur.drawnCount) || 0) + 1);
            if (!cur.firstDrawnAt) cur.firstDrawnAt = now;
        }
        changed = true;
    }
    return changed;
}

export function recordFateCodexExperienced(codex, cardId, now = Date.now()) {
    if (!cardId || typeof cardId !== 'string' || !ALL_FATE_CARDS_BY_ID[cardId]) return false;
    const safe = ensureFateCodex(codex);
    const cur = safe.entries[cardId];
    if (!cur || typeof cur !== 'object') {
        safe.entries[cardId] = { firstDrawnAt: now, drawnCount: 1, experienced: true, experiencedAt: now };
        return true;
    }
    if (cur.experienced) return false;
    cur.experienced = true;
    cur.experiencedAt = now;
    return true;
}

export function getFateCodexStats(codex, bank = FATE_CARDS_300) {
    const safe = ensureFateCodex(codex);
    const stats = {
        total: bank.length,
        unlocked: 0,
        experienced: 0,
        byRarity: {
            R: { total: 0, unlocked: 0, experienced: 0 },
            SR: { total: 0, unlocked: 0, experienced: 0 },
            SSR: { total: 0, unlocked: 0, experienced: 0 },
        },
    };
    for (const c of bank) {
        const bucket = stats.byRarity[c.rarity] || stats.byRarity.R;
        bucket.total += 1;
        const entry = safe.entries[c.id];
        if (entry && entry.drawnCount > 0) {
            stats.unlocked += 1;
            bucket.unlocked += 1;
            if (entry.experienced) {
                stats.experienced += 1;
                bucket.experienced += 1;
            }
        }
    }
    return stats;
}

/**
 * Monotonically accrues single-pull tokens every `floorInterval` committed story floors.
 */
export function awardFateCardCharges(state, committedFloorCount) {
    if (!state || typeof state !== 'object') return { gained: 0, charges: 0, nextAt: FATE_CARD_FLOOR_INTERVAL };
    const safeFloor = Math.max(0, Math.floor(Number(committedFloorCount) || 0));
    const cap = Math.max(1, Math.floor(Number(state.maxCharges) || FATE_CARD_MAX_CHARGES));
    if (state.earnedThroughFloor < 0) {
        state.earnedThroughFloor = safeFloor;
        return { gained: 0, charges: state.charges, nextAt: safeFloor + state.floorInterval, floorsUntilNext: state.floorInterval };
    }
    if (safeFloor <= state.earnedThroughFloor) {
        return {
            gained: 0,
            charges: state.charges,
            nextAt: state.earnedThroughFloor + state.floorInterval,
            floorsUntilNext: Math.max(0, state.earnedThroughFloor + state.floorInterval - safeFloor),
        };
    }
    const delta = safeFloor - state.earnedThroughFloor;
    if (delta < state.floorInterval) {
        return {
            gained: 0,
            charges: state.charges,
            nextAt: state.earnedThroughFloor + state.floorInterval,
            floorsUntilNext: Math.max(0, state.earnedThroughFloor + state.floorInterval - safeFloor),
        };
    }
    const earned = Math.floor(delta / state.floorInterval);
    if (state.charges >= cap) {
        state.earnedThroughFloor = safeFloor;
        return { gained: 0, charges: state.charges, nextAt: safeFloor + state.floorInterval, floorsUntilNext: state.floorInterval };
    }
    const gained = Math.min(cap - state.charges, earned);
    state.charges += gained;
    state.earnedThroughFloor = state.charges >= cap
        ? safeFloor
        : state.earnedThroughFloor + earned * state.floorInterval;
    return {
        gained,
        charges: state.charges,
        nextAt: state.earnedThroughFloor + state.floorInterval,
        floorsUntilNext: Math.max(0, state.earnedThroughFloor + state.floorInterval - safeFloor),
    };
}

/**
 * Monotonically accrues single-pull tokens every `wordInterval` clean visible story words.
 */
export function awardFateCardChargesByWords(state, committedWordCount) {
    if (!state || typeof state !== 'object') return { gained: 0, charges: 0, nextAt: FATE_CARD_WORD_INTERVAL, wordsUntilNext: FATE_CARD_WORD_INTERVAL };
    const safeWords = Math.max(0, Math.floor(Number(committedWordCount) || 0));
    const interval = normalizeFateWordInterval(state.wordInterval);
    const cap = Math.max(1, Math.floor(Number(state.maxCharges) || FATE_CARD_MAX_CHARGES));
    if (state.earnedThroughWords < 0) {
        state.earnedThroughWords = safeWords;
        return { gained: 0, charges: state.charges, nextAt: safeWords + interval, wordsUntilNext: interval };
    }
    if (safeWords <= state.earnedThroughWords) {
        return {
            gained: 0,
            charges: state.charges,
            nextAt: state.earnedThroughWords + interval,
            wordsUntilNext: Math.max(0, state.earnedThroughWords + interval - safeWords),
        };
    }
    const delta = safeWords - state.earnedThroughWords;
    if (delta < interval) {
        return {
            gained: 0,
            charges: state.charges,
            nextAt: state.earnedThroughWords + interval,
            wordsUntilNext: Math.max(0, state.earnedThroughWords + interval - safeWords),
        };
    }
    const earned = Math.floor(delta / interval);
    if (state.charges >= cap) {
        state.earnedThroughWords = safeWords;
        return { gained: 0, charges: state.charges, nextAt: safeWords + interval, wordsUntilNext: interval };
    }
    const gained = Math.min(cap - state.charges, earned);
    state.charges += gained;
    state.earnedThroughWords = state.charges >= cap
        ? safeWords
        : state.earnedThroughWords + earned * interval;
    return {
        gained,
        charges: state.charges,
        nextAt: state.earnedThroughWords + interval,
        wordsUntilNext: Math.max(0, state.earnedThroughWords + interval - safeWords),
    };
}

function compactText(text, maxLen) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

/**
 * Grants a clamped Stage A milestone reward (single-pull tokens in 'milestone' mode).
 */
export function awardFateMilestoneReward(state, reward, {
    floorIndex = 0,
    isNonCanon = false,
    now = Date.now(),
} = {}) {
    if (!state || typeof state !== 'object') return { ok: false, gained: 0, reason: '状态未初始化' };
    if (isNonCanon) return { ok: false, gained: 0, reason: 'non_canon' };
    if (!reward || typeof reward !== 'object') return { ok: false, gained: 0, reason: 'empty' };
    const tier = String(reward.tier || '').trim().toLowerCase();
    if (!tier || tier === 'none') return { ok: false, gained: 0, reason: 'none' };
    const spec = FATE_MILESTONE_TIERS[tier];
    if (!spec) return { ok: false, gained: 0, reason: 'invalid_tier' };

    const key = String(reward.key || '').trim().toLowerCase().replace(/[\s/]+/g, '_').replace(/[^\w\u4e00-\u9fff:-]/g, '').slice(0, 64);
    if (!key) return { ok: false, gained: 0, reason: 'missing_key' };

    if (!Array.isArray(state.awardedMilestones)) state.awardedMilestones = [];
    if (state.awardedMilestones.some(m => m && m.key === key)) {
        return { ok: false, gained: 0, reason: 'duplicate_key' };
    }

    const safeFloor = Math.max(0, Math.floor(Number(floorIndex) || 0));
    if (safeFloor > 0 && state.awardedMilestones.some(m => m && Number.isInteger(m.floor) && m.floor === safeFloor)) {
        return { ok: false, gained: 0, reason: 'same_floor' };
    }
    const lastSameTier = [...state.awardedMilestones].reverse().find(m => m && m.tier === tier);
    if (spec.cooldownFloors > 0 && lastSameTier && Number.isInteger(lastSameTier.floor) && safeFloor - lastSameTier.floor < spec.cooldownFloors) {
        return { ok: false, gained: 0, reason: 'cooldown', cooldownLeft: spec.cooldownFloors - (safeFloor - lastSameTier.floor) };
    }

    const rawAmt = Math.floor(Number(reward.amount) || spec.min);
    const clampedAmt = Math.max(spec.min, Math.min(spec.max, rawAmt));
    const cap = FATE_CARD_MILESTONE_MAX_CHARGES;
    state.maxCharges = Math.max(cap, state.maxCharges || cap);
    const curDebt = Math.max(0, Math.floor(Number(state.milestoneDebt) || 0));
    const debtPaid = Math.min(curDebt, clampedAmt);
    state.milestoneDebt = curDebt - debtPaid;
    const netAmt = clampedAmt - debtPaid;
    const gained = Math.max(0, Math.min(cap - state.charges, netAmt));
    state.charges = Math.min(cap, state.charges + gained);

    const record = {
        key,
        tier,
        label: spec.label,
        amount: clampedAmt,
        gained,
        debtPaid,
        floor: safeFloor,
        reason: compactText(reward.reason || '', 48),
        at: now,
    };
    state.awardedMilestones.push(record);
    if (state.awardedMilestones.length > FATE_CARD_MAX_AWARDED_MILESTONES) {
        state.awardedMilestones = state.awardedMilestones.slice(-FATE_CARD_MAX_AWARDED_MILESTONES);
    }
    return {
        ok: true,
        gained,
        debtPaid,
        milestoneDebt: state.milestoneDebt,
        amount: clampedAmt,
        capped: gained < netAmt,
        charges: state.charges,
        record,
    };
}

function pickFromPool(pool, excludeSet, rng) {
    const filtered = pool.filter(c => !excludeSet.has(c.id));
    const source = filtered.length > 0 ? filtered : pool;
    if (source.length === 0) return null;
    const idx = Math.min(source.length - 1, Math.floor(Math.max(0, Math.min(0.999999, rng())) * source.length));
    return source[idx];
}

function rollRarity(rng, rates = FATE_TIER_RATES) {
    const r = rng();
    if (r < rates.SSR) return 'SSR';
    if (r < rates.SSR + rates.SR) return 'SR';
    return 'R';
}

function buildHardExcludeSet(state, extraIds = []) {
    const recentHandIds = Array.isArray(state?.hand)
        ? state.hand.slice(-FATE_CARD_HAND_EXCLUDE_RECENT).map(h => h.id)
        : [];
    return new Set([
        ...recentHandIds,
        ...(Array.isArray(state?.activeSlots) ? state.activeSlots.map(s => s.id) : []),
        ...(Array.isArray(state?.archivedIds) ? state.archivedIds.slice(-30) : []),
        ...extraIds,
    ]);
}

export function pushAvoidIds(state, ids = []) {
    if (!state || !Array.isArray(ids)) return;
    const next = [...state.avoidIds];
    for (const id of ids) {
        if (!id || typeof id !== 'string') continue;
        const pos = next.indexOf(id);
        if (pos >= 0) next.splice(pos, 1);
        next.push(id);
    }
    state.avoidIds = next.slice(-FATE_CARD_AVOID_LIMIT);
}

export function dismissFateDraw(state) {
    if (!state || typeof state !== 'object') return { ok: false, discarded: 0 };
    const ids = Array.isArray(state.lastDraw) ? state.lastDraw.map(d => d.id) : [];
    if (ids.length > 0) pushAvoidIds(state, ids);
    state.lastDraw = [];
    state.currentDrawPicks = 0;
    state.rerollUsed = true;
    return { ok: true, discarded: ids.length };
}

function recordDrawPick(state, cardId) {
    const wasInDraw = Array.isArray(state.lastDraw) && state.lastDraw.some(d => d.id === cardId);
    if (!wasInDraw) {
        return {
            fromDraw: false,
            drawClosed: false,
            remainingPicks: Array.isArray(state.lastDraw) ? state.lastDraw.length : 0,
        };
    }
    state.lastDraw = state.lastDraw.filter(d => d.id !== cardId);
    state.currentDrawPicks = Math.max(0, Math.floor(Number(state.currentDrawPicks) || 0)) + 1;
    const remainingPicks = state.lastDraw.length;
    const drawClosed = remainingPicks === 0;
    if (drawClosed) {
        state.currentDrawPicks = 0;
        state.rerollUsed = true;
    }
    return { fromDraw: true, drawClosed, remainingPicks };
}

/**
 * Executes a single pull (count=1, cost=1) or 5-pull ritual (count=5, cost=5, grants 1 free same-tier redraw).
 * Uses unified global dual pity (5-pull SR+ for both single and 5-pull, 21..29 SSR soft ramp, 30 SSR hard pity).
 */
export function rollFateCards(state, {
    count = FATE_CARD_PULL_SIZE,
    freeMode = false,
    rng = Math.random,
    bank = null,
    now = Date.now(),
} = {}) {
    if (!state || typeof state !== 'object') return { ok: false, reason: '状态未初始化' };
    const effectiveBank = Array.isArray(bank) && bank.length > 0 ? bank : getFateBankForPool(state.pool);
    const pullCount = Number(count) === 1 ? 1 : FATE_CARD_PULL_SIZE;
    const tokenCost = pullCount;
    if (!freeMode && state.charges < tokenCost) {
        return {
            ok: false,
            reason: `星筹不足：本次${pullCount === 1 ? '单抽' : '五连'}需要 ${tokenCost} 枚星筹（当前 ${state.charges} 枚）`,
        };
    }

    if (Array.isArray(state.lastDraw) && state.lastDraw.length > 0) {
        const keepIds = new Set([
            ...state.hand.map(h => h.id),
            ...state.activeSlots.map(s => s.id),
        ]);
        pushAvoidIds(state, state.lastDraw.map(d => d.id).filter(id => !keepIds.has(id)));
    }

    const byRarity = {
        R: effectiveBank.filter(c => c.rarity === 'R'),
        SR: effectiveBank.filter(c => c.rarity === 'SR'),
        SSR: effectiveBank.filter(c => c.rarity === 'SSR'),
    };
    const hardExclude = buildHardExcludeSet(state);
    const softExclude = new Set([...hardExclude, ...state.avoidIds]);
    const pickedIds = new Set();
    const picked = [];
    let hardPityTriggered = false;
    let srPityTriggered = false;

    const drawCardForRarity = rarity => {
        const tierPool = byRarity[rarity] || [];
        const exSoft = new Set([...softExclude, ...pickedIds]);
        let card = pickFromPool(tierPool, exSoft, rng);
        if (!card || pickedIds.has(card.id)) {
            const exHard = new Set([...hardExclude, ...pickedIds]);
            card = pickFromPool(tierPool, exHard, rng);
        }
        if (!card || pickedIds.has(card.id)) {
            card = pickFromPool(tierPool, pickedIds, rng);
        }
        if (card) {
            pickedIds.add(card.id);
            picked.push(card);
        }
        return card;
    };

    let ssrMisses = Math.max(0, Math.floor(Number(state.pitySsrMisses) || 0));
    let srMisses = Math.max(0, Math.floor(Number(state.pitySrMisses) || 0));
    let gotSrPlusInBatch = false;
    let fivePullGuaranteed = false;

    for (let i = 0; i < pullCount; i++) {
        const isSsrHard = ssrMisses >= FATE_CARD_PITY_THRESHOLD - 1;
        const isSrHard = !isSsrHard && srMisses >= FATE_CARD_SR_PITY_THRESHOLD - 1;
        const isLastSlotFloor = pullCount === FATE_CARD_PULL_SIZE && i === pullCount - 1 && !gotSrPlusInBatch && isSrHard;
        const rates = getFateTierRatesForPity(ssrMisses, srMisses);
        const rarity = rollRarity(rng, rates);
        if (isSsrHard && rarity === 'SSR') hardPityTriggered = true;
        if (isSrHard && (rarity === 'SR' || rarity === 'SSR')) srPityTriggered = true;
        if (isLastSlotFloor && (rarity === 'SR' || rarity === 'SSR')) fivePullGuaranteed = true;
        const card = drawCardForRarity(rarity);
        if (!card) continue;
        if (card.rarity === 'SSR') {
            ssrMisses = 0;
            srMisses = 0;
            gotSrPlusInBatch = true;
        } else if (card.rarity === 'SR') {
            ssrMisses += 1;
            srMisses = 0;
            gotSrPlusInBatch = true;
        } else {
            ssrMisses += 1;
            srMisses += 1;
        }
    }

    // Shuffle slot positions when the 5-pull SR+ guarantee triggers on the final slot so card #5 isn't predictably purple/gold.
    if (fivePullGuaranteed && picked.length > 1) {
        for (let k = picked.length - 1; k > 0; k--) {
            const j = Math.min(k, Math.floor(Math.max(0, Math.min(0.999999, rng())) * (k + 1)));
            const tmp = picked[k];
            picked[k] = picked[j];
            picked[j] = tmp;
        }
    }

    state.pitySsrMisses = ssrMisses;
    state.pitySrMisses = srMisses;

    if (!freeMode) state.charges = Math.max(0, state.charges - tokenCost);
    else state.freeModeUsedCount += pullCount;
    state.totalPulls += pullCount;
    state.currentDrawPicks = 0;
    state.rerollUsed = pullCount < FATE_CARD_PULL_SIZE;

    state.lastDraw = picked.map(c => ({ id: c.id, rarity: c.rarity, flipped: false, drawnAt: now, pool: c.pool || normalizeFatePool(state.pool) }));
    const hasSsr = picked.some(c => c.rarity === 'SSR');
    const highestRarity = hasSsr ? 'SSR' : (picked.some(c => c.rarity === 'SR') ? 'SR' : 'R');

    return {
        ok: true,
        count: pullCount,
        draw: state.lastDraw,
        cards: picked,
        highestRarity,
        charges: state.charges,
        pitySsrMisses: state.pitySsrMisses,
        pitySrMisses: state.pitySrMisses,
        remainingPicks: picked.length,
        rerollAvailable: !state.rerollUsed,
        hardPityTriggered,
        srPityTriggered,
        fivePullGuaranteed,
    };
}

/**
 * Grants 1 free same-tier redraw ('改命重洗 ×1') per 5-pull draw without altering pity counters.
 */
export function rerollFateDrawCard(state, cardId, {
    rng = Math.random,
    bank = null,
    now = Date.now(),
} = {}) {
    if (!state || typeof state !== 'object') return { ok: false, reason: '状态未初始化' };
    if (state.rerollUsed) return { ok: false, reason: '本轮「改命重洗」机会已用完' };
    if (!Array.isArray(state.lastDraw)) return { ok: false, reason: '当前没有可重洗的抽牌结果' };
    const idx = state.lastDraw.findIndex(d => d && d.id === cardId);
    if (idx < 0) return { ok: false, reason: '该卡已不在当前抽牌台' };

    const effectiveBank = Array.isArray(bank) && bank.length > 0 ? bank : getFateBankForPool(state.lastDraw[idx]?.pool || state.pool);
    const target = state.lastDraw[idx];
    const rarity = target.rarity;
    const tierPool = effectiveBank.filter(c => c.rarity === rarity);
    const drawIds = state.lastDraw.map(d => d.id);
    const hardExclude = buildHardExcludeSet(state, drawIds);
    const softExclude = new Set([...hardExclude, ...state.avoidIds]);

    let nextCard = pickFromPool(tierPool, softExclude, rng);
    if (!nextCard || drawIds.includes(nextCard.id)) {
        nextCard = pickFromPool(tierPool, hardExclude, rng);
    }
    if (!nextCard || nextCard.id === cardId) {
        nextCard = pickFromPool(tierPool, new Set(drawIds), rng);
    }
    if (!nextCard) return { ok: false, reason: '同稀有度卡池暂时无可替换卡牌' };

    pushAvoidIds(state, [cardId]);
    state.lastDraw[idx] = { id: nextCard.id, rarity: nextCard.rarity, flipped: true, drawnAt: now };
    state.rerollUsed = true;
    return {
        ok: true,
        oldId: cardId,
        card: nextCard,
        item: state.lastDraw[idx],
        draw: state.lastDraw,
    };
}

export function markDrawCardFlipped(state, cardId, all = false) {
    if (!state || !Array.isArray(state.lastDraw)) return false;
    let changed = false;
    for (const item of state.lastDraw) {
        if (all || item.id === cardId) {
            if (!item.flipped) {
                item.flipped = true;
                changed = true;
            }
        }
    }
    return changed;
}

export function saveFateCardToHand(state, cardId, bankById = ALL_FATE_CARDS_BY_ID) {
    if (!state || !bankById[cardId]) return { ok: false, reason: '无效卡牌' };
    if (state.hand.some(h => h.id === cardId)) return { ok: false, reason: '已在背包中' };
    if (state.activeSlots.some(s => s.id === cardId)) return { ok: false, reason: '该卡已处于激活中' };
    if (state.hand.length >= FATE_CARD_MAX_HAND) {
        return { ok: false, reason: `背包最多容纳 ${FATE_CARD_MAX_HAND} 张，请先移除或启用一张` };
    }
    state.hand.push({ id: cardId, rarity: bankById[cardId].rarity, pool: bankById[cardId].pool || FATE_POOLS.LEGACY_300, savedAt: Date.now() });
    const pickMeta = recordDrawPick(state, cardId);
    return { ok: true, hand: state.hand, ...pickMeta };
}

export function stowAllDrawCardsToHand(state, bankById = ALL_FATE_CARDS_BY_ID) {
    if (!state || !Array.isArray(state.lastDraw)) return { ok: false, stowed: 0, skipped: 0 };
    let stowed = 0;
    let skipped = 0;
    for (const item of [...state.lastDraw]) {
        const res = saveFateCardToHand(state, item.id, bankById);
        if (res.ok) stowed += 1;
        else skipped += 1;
    }
    return { ok: stowed > 0, stowed, skipped, remaining: state.lastDraw.length };
}

export function removeFateCardFromHand(state, cardId) {
    if (!state) return false;
    const prev = state.hand.length;
    state.hand = state.hand.filter(h => h.id !== cardId);
    return state.hand.length !== prev;
}

export function retractFateCardToHand(state, cardId, bankById = ALL_FATE_CARDS_BY_ID) {
    if (!state || !Array.isArray(state.activeSlots)) return { ok: false, reason: '无效状态' };
    const idx = state.activeSlots.findIndex(s => s && s.id === cardId);
    if (idx < 0) return { ok: false, reason: '槽位不存在' };
    if (state.hand.length >= FATE_CARD_MAX_HAND) {
        return { ok: false, reason: `手牌已满（上限 ${FATE_CARD_MAX_HAND} 张），请先腾出空位再撤回` };
    }
    const [slot] = state.activeSlots.splice(idx, 1);
    const card = bankById[slot.id] || getFateCardById(slot.id);
    if (!state.hand.some(h => h.id === slot.id)) {
        state.hand.push({
            id: slot.id,
            rarity: slot.rarity,
            pool: slot.pool || card?.pool || FATE_POOLS.LEGACY_300,
            savedAt: Date.now(),
        });
    }
    return { ok: true, slot, hand: state.hand };
}

export function activateFateCard(state, cardId, {
    bankById = ALL_FATE_CARDS_BY_ID,
    now = Date.now(),
    currentFloor = 0,
    replaceSameGroup = false,
    orientation = 'upright',
    targetHint = '',
} = {}) {
    const card = bankById[cardId];
    if (!state || !card) return { ok: false, reason: '未找到指定卡牌' };
    if (state.activeSlots.some(s => s.id === cardId)) return { ok: false, reason: '该卡已在生效槽中' };

    const isArcana = card.pool === FATE_POOLS.ARCANA_150;
    if (isArcana) {
        if (state.activeSlots.length >= FATE_CARD_MAX_ACTIVE_SLOTS) {
            return {
                ok: false,
                reason: `同时生效上限为 ${FATE_CARD_MAX_ACTIVE_SLOTS} 张（建议保持 1–2 张更稳），请先暂停、撤回或结清一张`,
            };
        }
    } else {
        const isLight = card.rarity === 'R';
        const conflictIdx = state.activeSlots.findIndex(s => s.pool !== FATE_POOLS.ARCANA_150 && (s.rarity === 'R') === isLight);
        if (conflictIdx >= 0) {
            if (!replaceSameGroup) {
                const label = isLight ? '轻度（R）' : '主位（SR/SSR）';
                return { ok: false, reason: `${label}生效槽已占用，请先暂停/退场当前卡或确认替换`, conflictId: state.activeSlots[conflictIdx].id };
            }
            const [oldSlot] = state.activeSlots.splice(conflictIdx, 1);
            if (!state.archivedIds.includes(oldSlot.id)) state.archivedIds.push(oldSlot.id);
        }
    }

    const life = FATE_CARD_LIFECYCLE[card.rarity] || FATE_CARD_LIFECYCLE.R;
    const minTurns = isArcana && Number.isFinite(card.minTurns) ? card.minTurns : life.minTurns;
    const maxTurns = isArcana && Number.isFinite(card.maxTurns) ? card.maxTurns : life.maxTurns;
    const slot = {
        id: card.id,
        pool: isArcana ? FATE_POOLS.ARCANA_150 : FATE_POOLS.LEGACY_300,
        rarity: card.rarity,
        stage: 'armed',
        turnsElapsed: 0,
        seedingTurns: 0,
        deferredTurns: 0,
        minTurns,
        maxTurns,
        seedFirst: isArcana ? Boolean(card.seedFirst) : false,
        castsAnchor: isArcana ? Boolean(card.castsAnchor) : false,
        catalystOnly: isArcana ? Boolean(card.catalystOnly) : false,
        deferredHintAt: isArcana && Number.isFinite(card.deferredHintAt) ? card.deferredHintAt : FATE_CARD_DEFERRED_HINT_THRESHOLD,
        orientation: orientation === 'inverted' ? 'inverted' : 'upright',
        targetHint: compactText(targetHint, 40),
        maxReached: false,
        paused: false,
        armedAt: now,
        lastProcessedFloor: Math.max(0, Math.floor(Number(currentFloor) || 0)),
    };
    state.activeSlots.push(slot);
    state.hand = state.hand.filter(h => h.id !== cardId);
    const pickMeta = recordDrawPick(state, cardId);
    return { ok: true, slot, card, ...pickMeta };
}

export function recordLastingImprint(state, card, anchorText = '', floorIndex = 0, now = Date.now()) {
    if (!state || !card || !card.castsAnchor) return null;
    if (!Array.isArray(state.lastingImprints)) state.lastingImprints = [];
    if (!Array.isArray(state.imprintHistory)) state.imprintHistory = [];
    const safeFloor = Math.max(0, Math.floor(Number(floorIndex) || 0));
    const cleanAnchor = compactText(anchorText || `${card.title}·已落定·#${safeFloor || '?'}`, 56);
    const imp = {
        id: `${card.id}_${safeFloor || 0}_${now}`,
        cardId: card.id,
        title: card.title,
        suit: card.suit || '',
        suitLabel: card.suitLabel || '',
        rarity: card.rarity,
        anchor: cleanAnchor,
        floor: safeFloor,
        sealed: false,
        createdAt: now,
    };
    state.imprintHistory.unshift({ ...imp });
    state.imprintHistory = state.imprintHistory.slice(0, FATE_CARD_MAX_IMPRINT_HISTORY);
    state.lastingImprints.push(imp);
    // Keep at most FATE_CARD_MAX_IMPRINTS unsealed plaques injected into prompt; auto-seal oldest if overflow.
    const active = state.lastingImprints.filter(x => x && !x.sealed);
    if (active.length > FATE_CARD_MAX_IMPRINTS) {
        const overflow = active.length - FATE_CARD_MAX_IMPRINTS;
        for (let i = 0; i < overflow; i++) {
            active[i].sealed = true;
        }
    }
    return imp;
}

export function toggleImprintSeal(state, imprintId) {
    if (!state || !Array.isArray(state.lastingImprints)) return { ok: false, reason: '无铭牌记录' };
    const imp = state.lastingImprints.find(x => x && x.id === imprintId);
    if (!imp) return { ok: false, reason: '未找到指定铭牌' };
    if (imp.sealed) {
        const unsealedCount = state.lastingImprints.filter(x => x && !x.sealed).length;
        if (unsealedCount >= FATE_CARD_MAX_IMPRINTS) {
            return { ok: false, reason: `同时挂载铭牌上限为 ${FATE_CARD_MAX_IMPRINTS} 枚，请先封印一枚旧铭牌` };
        }
        imp.sealed = false;
    } else {
        imp.sealed = true;
    }
    return { ok: true, imprint: imp };
}

export function removeImprint(state, imprintId) {
    if (!state || !Array.isArray(state.lastingImprints)) return false;
    const prev = state.lastingImprints.length;
    state.lastingImprints = state.lastingImprints.filter(x => x && x.id !== imprintId);
    return state.lastingImprints.length !== prev;
}

export function buildShortSettledAnchor(card) {
    if (!card) return '';
    const base = `${card.title}：${String(card.teaser || '').split('。')[0]}`;
    return base.replace(/\s+/g, '').slice(0, 38);
}

export function advanceFateCardSlot(state, cardId, action, {
    bankById = ALL_FATE_CARDS_BY_ID,
    anchorText = '',
    floorIndex = -1,
} = {}) {
    if (!state || !Array.isArray(state.activeSlots)) return { ok: false, reason: '无效状态' };
    const idx = state.activeSlots.findIndex(s => s.id === cardId);
    if (idx < 0) return { ok: false, reason: '槽位不存在' };
    const slot = state.activeSlots[idx];
    const card = bankById[cardId] || getFateCardById(cardId) || null;
    const life = FATE_CARD_LIFECYCLE[slot.rarity] || FATE_CARD_LIFECYCLE.R;

    if (action === 'togglePause') {
        slot.paused = !slot.paused;
        return { ok: true, slot, archived: false };
    }

    if (action === 'defer') {
        if (slot.stage === 'armed' || slot.stage === 'seeding') {
            slot.deferredTurns = (Number(slot.deferredTurns) || 0) + 1;
            if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
        }
        return { ok: true, slot, archived: false, deferred: true };
    }

    if (action === 'archive' || action === 'resolve') {
        state.activeSlots.splice(idx, 1);
        if (!state.archivedIds.includes(slot.id)) state.archivedIds.push(slot.id);
        let settledAnchor = '';
        let imprint = null;
        if (action === 'resolve' && card) {
            if (card.pool === FATE_POOLS.ARCANA_150) {
                if (card.castsAnchor) {
                    imprint = recordLastingImprint(state, card, anchorText, floorIndex);
                    settledAnchor = imprint?.anchor || '';
                }
            } else if (card.rarity === 'R') {
                settledAnchor = (String(anchorText || '').trim() || buildShortSettledAnchor(card)).slice(0, 40);
                if (settledAnchor) {
                    state.settledAnchors.push({ id: card.id, text: settledAnchor, at: Date.now() });
                    state.settledAnchors = state.settledAnchors.slice(-FATE_CARD_MAX_SETTLED_ANCHORS);
                }
            }
        }
        return { ok: true, slot: null, archived: true, settledAnchor, imprint, card };
    }

    if (action === 'landed') {
        if (slot.stage === 'armed' || slot.stage === 'seeding') {
            slot.stage = 'active';
            slot.turnsElapsed = Math.max(1, (Number(slot.turnsElapsed) || 0) + (slot.turnsElapsed === 0 ? 1 : 0));
            slot.deferredTurns = 0;
            if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
        }
        return { ok: true, slot, archived: false };
    }

    if (action === 'tick') {
        if (slot.paused) return { ok: true, slot, archived: false, skipped: 'paused' };
        if (floorIndex >= 0 && slot.lastProcessedFloor === floorIndex) {
            return { ok: true, slot, archived: false, skipped: 'same_floor' };
        }
        if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
        if (slot.stage === 'armed' || slot.stage === 'seeding') {
            return { ok: true, slot, archived: false, skipped: 'still_armed' };
        }

        slot.turnsElapsed = (Number(slot.turnsElapsed) || 0) + 1;
        const minTurns = Number.isFinite(slot.minTurns) ? slot.minTurns : life.minTurns;
        const maxTurns = Number.isFinite(slot.maxTurns) ? slot.maxTurns : life.maxTurns;
        if (slot.pool === FATE_POOLS.ARCANA_150) {
            if (minTurns > 0 && slot.turnsElapsed >= minTurns) slot.stage = 'resolving';
            if (maxTurns > 0 && slot.turnsElapsed >= maxTurns) slot.maxReached = true;
            return { ok: true, slot, archived: false };
        }
        if (slot.rarity !== 'SSR') {
            if (maxTurns > 0 && slot.turnsElapsed >= maxTurns) {
                return advanceFateCardSlot(state, cardId, 'resolve', { bankById, anchorText, floorIndex });
            }
            if (minTurns > 0 && slot.turnsElapsed >= minTurns) {
                slot.stage = 'resolving';
            }
        }
        return { ok: true, slot, archived: false };
    }

    return { ok: false, reason: `未知动作: ${action}` };
}

export function applyFateCardStatusVerdict(state, statusMap = {}, {
    floorIndex = -1,
    isBreathFloor = false,
    bankById = ALL_FATE_CARDS_BY_ID,
} = {}) {
    if (!state || !Array.isArray(state.activeSlots) || state.activeSlots.length === 0) {
        return { changed: false, archivedCards: [], deferredIds: [], seededIds: [] };
    }
    let changed = false;
    const archivedCards = [];
    const deferredIds = [];
    const seededIds = [];

    for (const slot of [...state.activeSlots]) {
        if (!slot || slot.paused) continue;
        if (floorIndex >= 0 && slot.lastProcessedFloor === floorIndex) continue;

        if (isBreathFloor) {
            if (slot.stage === 'armed' || slot.stage === 'seeding') {
                slot.deferredTurns = (Number(slot.deferredTurns) || 0) + 1;
                deferredIds.push(slot.id);
                if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
                changed = true;
            }
            continue;
        }

        const rawEntry = statusMap && typeof statusMap === 'object' ? statusMap[slot.id] : '';
        const verdict = typeof rawEntry === 'object' && rawEntry !== null
            ? String(rawEntry.status || rawEntry.state || '').trim().toLowerCase()
            : String(rawEntry || '').trim().toLowerCase();
        const anchorText = typeof rawEntry === 'object' && rawEntry !== null
            ? String(rawEntry.anchor || '').trim()
            : '';

        const isArcana = slot.pool === FATE_POOLS.ARCANA_150;
        const life = FATE_CARD_LIFECYCLE[slot.rarity] || FATE_CARD_LIFECYCLE.R;
        const minTurns = Number.isFinite(slot.minTurns) ? slot.minTurns : life.minTurns;
        const maxTurns = Number.isFinite(slot.maxTurns) ? slot.maxTurns : life.maxTurns;

        if (verdict === 'seeding') {
            if (slot.stage === 'armed' || slot.stage === 'seeding') {
                slot.stage = 'seeding';
                slot.seedingTurns = (Number(slot.seedingTurns) || 0) + 1;
                slot.deferredTurns = 0;
                seededIds.push(slot.id);
                if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
                changed = true;
                continue;
            }
        }

        if (slot.stage === 'armed' || slot.stage === 'seeding') {
            if (verdict === 'active' || verdict === 'resolved') {
                slot.stage = 'active';
                slot.turnsElapsed = 1;
                slot.deferredTurns = 0;
                if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
                changed = true;
                // Fix: allow minTurns <= 1 arcana cards to resolve cleanly on the exact chapter they fully execute.
                if (isArcana) {
                    if (minTurns > 0 && slot.turnsElapsed >= minTurns) slot.stage = 'resolving';
                    if (verdict === 'resolved' && slot.turnsElapsed >= minTurns) {
                        const res = advanceFateCardSlot(state, slot.id, 'resolve', { bankById, anchorText, floorIndex });
                        if (res.archived) archivedCards.push({ id: slot.id, settledAnchor: res.settledAnchor, imprint: res.imprint, card: res.card });
                    } else if (maxTurns > 0 && slot.turnsElapsed >= maxTurns) {
                        slot.maxReached = true;
                    }
                }
            } else {
                slot.deferredTurns = (Number(slot.deferredTurns) || 0) + 1;
                deferredIds.push(slot.id);
                if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
                changed = true;
            }
            continue;
        }

        if (verdict === 'deferred') {
            slot.deferredTurns = (Number(slot.deferredTurns) || 0) + 1;
            deferredIds.push(slot.id);
            if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
            changed = true;
            continue;
        }

        if (floorIndex >= 0) slot.lastProcessedFloor = floorIndex;
        slot.turnsElapsed = (Number(slot.turnsElapsed) || 0) + 1;
        changed = true;

        if (isArcana) {
            if (minTurns > 0 && slot.turnsElapsed >= minTurns) slot.stage = 'resolving';
            if (verdict === 'resolved' && slot.turnsElapsed >= minTurns) {
                const res = advanceFateCardSlot(state, slot.id, 'resolve', { bankById, anchorText, floorIndex });
                if (res.archived) archivedCards.push({ id: slot.id, settledAnchor: res.settledAnchor, imprint: res.imprint, card: res.card });
            } else if (maxTurns > 0 && slot.turnsElapsed >= maxTurns) {
                slot.maxReached = true;
            }
            continue;
        }

        if (slot.rarity !== 'SSR') {
            if (minTurns > 0 && slot.turnsElapsed >= minTurns) {
                slot.stage = 'resolving';
            }
            const canResolveByVerdict = verdict === 'resolved' && slot.turnsElapsed >= minTurns;
            const hitSoftCap = maxTurns > 0 && slot.turnsElapsed >= maxTurns;
            if (canResolveByVerdict || hitSoftCap) {
                const res = advanceFateCardSlot(state, slot.id, 'resolve', { bankById, anchorText, floorIndex });
                if (res.archived) archivedCards.push({ id: slot.id, settledAnchor: res.settledAnchor, card: res.card });
            }
        }
    }

    return { changed, archivedCards, deferredIds, seededIds };
}

export function getActivePromptSlots(state) {
    if (!state || !Array.isArray(state.activeSlots)) return [];
    return state.activeSlots.filter(s => s && !s.paused && s.stage !== 'archived');
}

export function formatLastingImprintsXml(state) {
    if (!state || !Array.isArray(state.lastingImprints)) return '';
    const active = state.lastingImprints.filter(x => x && !x.sealed && x.anchor).slice(-FATE_CARD_MAX_IMPRINTS);
    if (active.length === 0) return '';
    const lines = active.map(x => `- [${x.suitLabel || '铭牌'} · ${x.title}] ${compactText(x.anchor, 60)}`);
    return `<cast_memorial_imprints>\n【已由命运王牌铸成并消散的活体锚点（仅防失忆，无任何持续特权或保命 buff，后续生死归世界因果）】\n${lines.join('\n')}\n</cast_memorial_imprints>`;
}

export function formatFateCardForStageA(state, bankById = ALL_FATE_CARDS_BY_ID) {
    const slots = getActivePromptSlots(state);
    const imprintsXml = formatLastingImprintsXml(state);
    if (slots.length === 0) return imprintsXml;
    const blocks = [];
    for (const slot of slots) {
        const card = bankById[slot.id] || getFateCardById(slot.id);
        if (!card) continue;
        if (card.pool === FATE_POOLS.ARCANA_150) {
            const effect = card.effect || card.upright;
            const cost = card.costHint || card.inverted || '';
            const stageLabel = slot.stage === 'armed' ? '待自然入场' : (slot.stage === 'seeding' ? `埋种蓄压中（已铺垫 ${slot.seedingTurns || 0} 章）` : (slot.stage === 'resolving' ? '已过底线 · 可评估结清' : '入局发酵中'));
            const defCnt = Number(slot.deferredTurns) || 0;
            const defTh = Number(slot.deferredHintAt) || FATE_CARD_DEFERRED_HINT_THRESHOLD;
            const lines = [
                `<active_fate_card id="${card.id}" pool="arcana_150" suit="${card.suit}" rarity="${card.rarity}" stage="${slot.stage}" priority="high" turns="${slot.turnsElapsed}/${slot.maxTurns}" min="${slot.minTurns}">`,
                `【高权重命运王牌 · 《${card.title}》（${card.suitLabel} · ${stageLabel}）】`,
                `- 必兑现核心走势：${compactText(effect, 240)}`,
                cost ? `- 必随代价与伴生风险：${compactText(cost, 220)}` : '',
                slot.targetHint ? `- 指定落点：${compactText(slot.targetHint, 48)}` : '- 指定落点：未限定（请结合当前上下文挑选最自然切口）',
                `- 节奏与有机兑现（min=${slot.minTurns} / max=${slot.maxTurns}）：这是用户已拍定生效的高权重走势，应顺着剧情自然兑现、不悄悄遗忘或无限搁置；正处生死战斗或核心情感高潮当口可顺延 1 轮（\`deferred\`），其余时机若直接登场尚早，优先在远景、风声、微兆或侧面温和埋种铺垫（回执报 \`seeding\`），并同步带出上述「必随代价」，按自然节奏走完「铺垫 → 入局发酵（\`active\`） → 兑现余波 → 结清（\`resolved\`）」，绝不强迫一章硬演完，也不破坏既有硬事实与 OOC 底线。`,
            ].filter(Boolean);
            if (defCnt >= defTh && (slot.stage === 'armed' || slot.stage === 'seeding')) {
                lines.push(`- 温和搭桥提示：已连续延期 ${defCnt} 轮；若本轮无高潮/战斗冲突，请优先评估是否可先落 1 粒轻度暗种（\`seeding\`），绝不催空降。`);
            }
            if (card.catalystOnly) {
                lines.push('- 因果催化铁律：本牌仅催化前文已有积累与人设根基；若当前毫无铺垫，严禁凭空灌顶白给，先走 `seeding` 写足磨砺与瓶颈。');
            }
            if (card.castsAnchor) {
                lines.push('- 铸核铭牌要求：本牌在正文正式落定并报 `resolved` 时，请在 `<fate_card_status>` 的 `anchor` 属性填入 1 句无剧透真名锚点（如 `沈四爷·港口买办·#14`），卡效随后彻底消散。');
            }
            lines.push('- 底线：须按当前世界观做原生形态转译，不照抄卡面元词汇，不替 {{user}} 决定选择，不与硬事实/承重墙冲突。');
            lines.push('</active_fate_card>');
            blocks.push(lines.join('\n'));
            continue;
        }
        const turnsLabel = slot.maxTurns > 0 ? `${slot.turnsElapsed}/${slot.maxTurns}` : `${slot.turnsElapsed}`;
        const lines = [
            `<active_fate_card id="${card.id}" rarity="${card.rarity}" stage="${slot.stage}" turns="${turnsLabel}">`,
            `【奇遇设定卡 · ${card.title}（${slot.stage === 'armed' ? '待自然入场' : (slot.stage === 'resolving' ? '可评估收束消化' : '消化生效中')}）】`,
            `- 机制与本地化：${compactText(card.mechanism, 220)}`,
            `- 带刺代价与边界：${compactText(card.cost, 200)}`,
        ];
        if (slot.stage === 'armed') {
            const defCnt = Number(slot.deferredTurns) || 0;
            const defHint = defCnt >= FATE_CARD_DEFERRED_HINT_THRESHOLD
                ? `（已连续延期 ${defCnt} 轮，若当前无高潮/战斗冲突，请优先评估是否可轻度自然入场）`
                : '';
            lines.push(`- 自然入场钩子（仅首轮入场使用，严禁硬塞路人播报）${defHint}：${compactText(card.hook, 160)}`);
        }
        lines.push(`- 退场与防 OOC 边界：${compactText(card.exitBoundary, 160)}`);
        lines.push('- 导演裁量要求：请按当前世界观做原生形态转译，不照抄卡面元词汇；若本轮正处战斗/亲密高潮/用户明显转向则延期让路，绝不与承重墙/已打回黑名单冲突，亦绝不向台前一次剧透底牌或替 {{user}} 决定选择。');
        lines.push('</active_fate_card>');
        blocks.push(lines.join('\n'));
    }
    if (imprintsXml) blocks.push(imprintsXml);
    return blocks.join('\n\n');
}

export function formatFateCardForStageB(state, bankById = ALL_FATE_CARDS_BY_ID) {
    const slots = getActivePromptSlots(state);
    const imprintsXml = formatLastingImprintsXml(state);
    if (slots.length === 0) return imprintsXml;
    const items = [];
    for (const slot of slots) {
        const card = bankById[slot.id] || getFateCardById(slot.id);
        if (!card) continue;
        if (card.pool === FATE_POOLS.ARCANA_150) {
            const effect = card.effect || card.upright;
            const cost = card.costHint || card.inverted || '';
            const lines = [
                `<fate_card_scene_constraint id="${card.id}" pool="arcana_150" rarity="${card.rarity}" stage="${slot.stage}" priority="high">`,
                `【高权重命运王牌 · 《${card.title}》（${slot.stage === 'seeding' ? '埋种蓄压' : (slot.stage === 'armed' ? '待寻自然切口' : '入局发酵')}）】`,
                `- 必兑现方向：${compactText(effect, 170)}`,
                cost ? `- 必随代价：${compactText(cost, 150)}` : '',
                slot.targetHint ? `- 指定落点：${compactText(slot.targetHint, 44)}` : '',
                `- 排戏纪律：本牌已拍定生效，应顺着剧情自然兑现、不悄悄置之不理；当下直接进场尚早时，优先从远景、风声或侧面温和埋种铺垫，同步带出「必随代价」，顺着剧情慢慢长进主线，绝不强迫一章硬演完；${card.catalystOnly ? '无前文积累禁凭空灌顶，须先写磨砺瓶颈。' : '禁替 {{user}} 决策、禁破坏硬事实与 OOC 底线。'}`,
                '</fate_card_scene_constraint>',
            ].filter(Boolean);
            items.push(lines.join('\n'));
            continue;
        }
        const lines = [
            `<fate_card_scene_constraint id="${card.id}" rarity="${card.rarity}" stage="${slot.stage}">`,
            `【当前激活奇遇 · ${card.title}（仅织入本轮合理切口，严守主预设文风）】`,
            slot.stage === 'armed'
                ? `- 本轮入场参考${(Number(slot.deferredTurns) || 0) >= FATE_CARD_DEFERRED_HINT_THRESHOLD ? `（已延期 ${Number(slot.deferredTurns)} 轮，无冲突时优先轻度织入）` : ''}：${compactText(card.hook, 110)}`
                : `- 当前阶段：${slot.stage === 'resolving' ? '自然收束余波' : '维持既定机制与阻力'}（勿重复触发初遇钩子）`,
            `- 必须保留的代价约束：${compactText(card.cost, 120)}`,
            '- 红线：仅作低抢戏度参考，不可替 {{user}} 做决定，若当前场景高潮/战斗/用户转向则留待下轮。',
            '</fate_card_scene_constraint>',
        ];
        items.push(lines.join('\n'));
    }
    if (imprintsXml) items.push(imprintsXml);
    return items.join('\n\n');
}

export function formatFateCardDirectFallbackXml(state, bankById = ALL_FATE_CARDS_BY_ID) {
    const slots = getActivePromptSlots(state).slice(0, FATE_CARD_MAX_ACTIVE_SLOTS);
    const imprintsXml = formatLastingImprintsXml(state);
    if (slots.length === 0) return imprintsXml;
    const blocks = [];
    for (const slot of slots) {
        const card = bankById[slot.id] || getFateCardById(slot.id);
        if (!card) continue;
        if (card.pool === FATE_POOLS.ARCANA_150) {
            const effect = card.effect || card.upright;
            const cost = card.costHint || card.inverted || '';
            const target = slot.targetHint ? `｜落点：${compactText(slot.targetHint, 28)}` : '';
            const body = compactText(`【王牌·《${card.title}》${target}】${effect}${cost ? ` 代价：${cost}` : ''}`, 190);
            blocks.push(`<fate_card_director_note id="${card.id}" pool="arcana_150" priority="high">${body} 已拍定必生效，严禁拒绝或无限拖延，且须同步兑现必随代价；当下直塞不自然就立刻开始侧面铺垫融入，亦禁强迫一章演完；${card.catalystOnly ? '无积累禁凭空灌顶。' : '顺剧情自然推进。'}禁代{{user}}决策、禁剧透。</fate_card_director_note>`);
            continue;
        }
        const hookOrRule = slot.stage === 'armed' ? card.hook : card.mechanism;
        const body = compactText(`【奇遇·${card.title}】${hookOrRule} 代价：${card.cost}`, 100);
        blocks.push(`<fate_card_director_note id="${card.id}" priority="low">${body} 服从主预设文风，高潮或转向则延后，禁代{{user}}决策、禁剧透。</fate_card_director_note>`);
    }
    if (imprintsXml) blocks.push(imprintsXml);
    return blocks.join('\n');
}

export function formatSettledFateAnchorsXml(state, limit = 3) {
    if (!state || !Array.isArray(state.settledAnchors) || state.settledAnchors.length === 0) return '';
    const recent = state.settledAnchors.slice(-Math.max(1, limit)).filter(a => a && a.text);
    if (recent.length === 0) return '';
    const lines = recent.map(a => `- ${compactText(a.text, 48)}`);
    return `<settled_fate_anchors>\n【已落地归档的轻度奇遇事实（仅供因果连贯参考，勿重复触发）】\n${lines.join('\n')}\n</settled_fate_anchors>`;
}

export function formatAwardedMilestonesXml(state, limit = 30) {
    if (!state || !Array.isArray(state.awardedMilestones) || state.awardedMilestones.length === 0) return '';
    const recent = state.awardedMilestones.slice(-Math.max(1, limit)).filter(m => m && m.key);
    if (recent.length === 0) return '';
    const lines = recent.map(m => `- #${Number.isInteger(m.floor) ? m.floor : '?'} [${m.tier}] ${m.key}${m.reason ? `｜${compactText(m.reason, 48)}` : ''}`);
    return `<awarded_fate_milestones>\n【本存档已结算的里程碑奖励（严禁换名或换 key 重复领奖）】\n${lines.join('\n')}\n</awarded_fate_milestones>`;
}
