/**
 * External memory-plugin & host-interceptor compatibility bridges:
 * - ST-BaiBai-Book (柏宝书): read-only window.STBaiBaiBook.getInjectedHistory().relativeText
 * - LittleWhiteBox (小白X): passive capture of extension_prompts['LittleWhiteBox_StorySummary'] into chat_metadata
 * - ACU database plugin (数据库): enumerable fetch init mark Symbol.for('acu.internal-generation-fetch')
 * - YuzukiMemory (柚月记忆): idempotent U+200B prefix shield preventing sanitizer deletion of summary headers
 */

import { edition } from './edition.js';

export const ACU_FETCH_MARK = Symbol.for('acu.internal-generation-fetch');
export const LWB_EXT_PROMPT_KEY = 'LittleWhiteBox_StorySummary';
export function getLwbSnapshotMetaKey() {
    return `${edition.settingsKey}_lwbSummary`;
}

const YZM_MEMORY_MARKERS = Object.freeze([
    '【前情提要 -',
    '【前情提要】',
    '【当前世界状态参考 -',
    '【记忆只读数据库 -',
    '【剧情摘要】',
]);
const YZM_SHIELD_CHAR = '\u200B';

export function getBbsHistoryText({ enabled = false } = {}) {
    if (!enabled) return '';
    try {
        const api = typeof globalThis !== 'undefined' ? (globalThis.window?.STBaiBaiBook || globalThis.STBaiBaiBook) : null;
        if (!api || typeof api.getInjectedHistory !== 'function') return '';
        const h = api.getInjectedHistory();
        return (h && typeof h.relativeText === 'string') ? h.relativeText.trim() : '';
    } catch {
        return '';
    }
}

export function extractLwbSummaryFromPrompts(extPrompts) {
    try {
        const slot = extPrompts && extPrompts[LWB_EXT_PROMPT_KEY];
        return slot && typeof slot.value === 'string' ? slot.value.trim() : '';
    } catch {
        return '';
    }
}

export function captureLwbSummary(chatMetadata, extPrompts, { enabled = false, metaKey = getLwbSnapshotMetaKey() } = {}) {
    if (!enabled || !chatMetadata || typeof chatMetadata !== 'object') return false;
    const text = extractLwbSummaryFromPrompts(extPrompts);
    if (!text) return false;
    if (chatMetadata[metaKey] === text) return false;
    chatMetadata[metaKey] = text;
    return true;
}

export function getLwbSummaryText(chatMetadata, { enabled = false, metaKey = getLwbSnapshotMetaKey() } = {}) {
    if (!enabled || !chatMetadata || typeof chatMetadata !== 'object') return '';
    try {
        return typeof chatMetadata[metaKey] === 'string' ? chatMetadata[metaKey].trim() : '';
    } catch {
        return '';
    }
}

export function yzmMemoryPresent() {
    try {
        const yz = typeof globalThis !== 'undefined' ? (globalThis.window?.YuzukiMemory || globalThis.YuzukiMemory) : null;
        return Boolean(yz && yz.loaded);
    } catch {
        return false;
    }
}

export function yzmShieldText(text = '') {
    let out = String(text ?? '');
    for (const marker of YZM_MEMORY_MARKERS) {
        if (out.includes(marker)) {
            out = out.split(marker).join(`【${YZM_SHIELD_CHAR}${marker.slice(1)}`);
        }
    }
    return out;
}

export function yzmShieldMessages(messages, { enabled = true, force = false } = {}) {
    if (!enabled || !Array.isArray(messages)) return messages;
    if (!force && !yzmMemoryPresent()) return messages;
    let changed = false;
    const out = messages.map(m => {
        if (!m || typeof m.content !== 'string') return m;
        const shielded = yzmShieldText(m.content);
        if (shielded === m.content) return m;
        changed = true;
        return { ...m, content: shielded };
    });
    return changed ? out : messages;
}

export function composeExternalMemorySummary({
    enabledBbs = false,
    enabledLwb = false,
    enabledYzm = true,
    chatMetadata = null,
    metaKey = getLwbSnapshotMetaKey(),
} = {}) {
    const parts = [];
    const bbs = getBbsHistoryText({ enabled: enabledBbs });
    if (bbs) {
        parts.push(`【柏宝书 · 早期隐藏楼层历史摘要（时间在下方最近正文之前）】\n${bbs}`);
    }
    const lwb = getLwbSummaryText(chatMetadata, { enabled: enabledLwb, metaKey });
    if (lwb) {
        parts.push(`【小白X · 早期剧情总结（时间在下方最近正文之前）】\n${lwb}`);
    }
    if (parts.length === 0) return '';
    const joined = parts.join('\n\n');
    return (enabledYzm && yzmMemoryPresent()) ? yzmShieldText(joined) : joined;
}
