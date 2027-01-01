/**
 * Non-mainline / side-story / dream floor classifier and hidden narrative floor filter.
 * Prevents IF routes, mini-theaters, out-of-story skits, and dream turns from polluting
 * mainline fact ledgers, objective clocks, death records, and evolved traits.
 */

const SIDESTORY_TITLE_RE = /(?:^|\n|\s)(?:【\s*(?:IF|if|平行线|小剧场|画外|番外|幕间彩蛋|非正史|平行世界|假设线|娱乐番外)\s*】|\[\s*(?:IF|if|小剧场|画外|番外|OOC\s*剧场)\s*\]|<{1,2}\s*(?:小剧场|IF线?|番外)\s*>{1,2})/;
const DREAM_MARKER_RE = /(?:【\s*(?:梦境|梦中|幻梦|魇梦|虚幻梦境|噩梦|黄粱梦)\s*】|\[\s*(?:梦境|梦中|幻梦)\s*\]|(?:^|\n)\s*#+\s*(?:梦境|梦中|虚幻))|\b<dream_sequence\b/i;
const DREAM_PROSE_RE = /(?:原来只是(?:一场)?梦|全是一场梦|黄粱一梦|坠入.{0,6}梦境之中|意识沉入.{0,6}梦乡)/;
const ST_SYSTEM_NOTICE_RE = /^(?:\[?(?:System|SYSTEM|OOC|Note)\]?\s*[:：]|You (?:joined|left) the chat|Chat (?:started|saved|loaded)|Error:|⚠️?\s*(?:API|Network|Generation)|\(Generating|\.{3}\s*$|\s*$)/i;

/**
 * Classifies a chat message as mainline, side-story (skip completely), or dream (freeze state mutations).
 * @param {object} msg
 * @param {{ enabled?: boolean }} [opts]
 * @returns {{ kind: 'main'|'sidestory'|'dream'|'system_notice', skipForContext: boolean, freezeState: boolean, reason: string }}
 */
export function classifyFloorNarrativeKind(msg, { enabled = true } = {}) {
    if (!msg || typeof msg !== 'object') {
        return { kind: 'system_notice', skipForContext: true, freezeState: true, reason: 'empty' };
    }
    const text = String(msg.mes || '');
    if (isSystemNoticeMessage(msg)) {
        return { kind: 'system_notice', skipForContext: true, freezeState: true, reason: 'st_system_notice' };
    }
    if (!enabled) {
        return { kind: 'main', skipForContext: false, freezeState: false, reason: '' };
    }
    const head = text.slice(0, 260);
    if (SIDESTORY_TITLE_RE.test(head)) {
        return { kind: 'sidestory', skipForContext: true, freezeState: true, reason: 'sidestory_tag' };
    }
    if (DREAM_MARKER_RE.test(head) || (text.length <= 4500 && DREAM_PROSE_RE.test(head))) {
        return { kind: 'dream', skipForContext: false, freezeState: true, reason: 'dream_floor' };
    }
    return { kind: 'main', skipForContext: false, freezeState: false, reason: '' };
}

/**
 * Distinguishes true SillyTavern system notifications from hidden narrative floors (`is_system: true`
 * created by summary/memory/database plugins when hiding old story turns).
 */
export function isSystemNoticeMessage(msg) {
    if (!msg || typeof msg !== 'object') return true;
    const text = String(msg.mes || '').trim();
    if (!text) return true;
    if (msg.extra?.type === 'system' || msg.extra?.isSmallSys === true) return true;
    if (msg.name === 'SillyTavern System' && msg.is_system) return true;
    if (msg.is_system && text.length < 160 && ST_SYSTEM_NOTICE_RE.test(text)) return true;
    return false;
}

/**
 * Returns true if the message should be included in story context (including hidden narrative floors
 * when `includeHiddenNarrative` is enabled).
 */
export function isReadableNarrativeFloor(msg, floorIndex, {
    skipFirstMessage = true,
    includeHiddenNarrative = true,
    filterSidestories = true,
} = {}) {
    if (!msg || typeof msg !== 'object') return false;
    if (skipFirstMessage && floorIndex === 0) return false;
    if (isSystemNoticeMessage(msg)) return false;
    if (msg.is_system && !includeHiddenNarrative) return false;
    if (filterSidestories) {
        const cls = classifyFloorNarrativeKind(msg, { enabled: true });
        if (cls.skipForContext) return false;
    }
    return true;
}
