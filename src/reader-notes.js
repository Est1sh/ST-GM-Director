/**
 * Reader Feedback / Editor Directive Board ("读者便签 / 编辑指令") state & formatter.
 *
 * Design principles:
 * - Isolated per chat under `chatMetadata.st_gm_director_public.readerNote`,
 *   with an optional global fallback stored inside `extension_settings`.
 * - Reuses the single `<reader_feedback_board>` outer tag with explicit `weight`:
 *   - `low` (default): Casual audience commentary; model freely accepts or ignores.
 *   - `high`: Editorial direction mandate; model prioritizes steering plot/tone toward
 *     the requested direction while weaving it naturally through valid causality.
 * - Supports `turn` (auto-disables after one send cycle) and `persistent` scopes.
 */

import { ensureChatStore, METADATA_KEY } from './state-store.js';

export const DEFAULT_READER_NOTE_WRAPPER = [
    '【低权重 · 读者评论区留言板（仅供灵感参考，非硬性指令）】',
    '可以把你自己理解为正在连载这部作品的作家，以下是读者留下的随口许愿、偏好与评价（比如想看的桥段类型、希望增加的配角、觉得好看或不好看的地方、对前文和节奏的意见）：',
    '— 题材愿望与质量纠偏分别处理。兴趣愿望不是本章待办清单，可按自然因果吸纳或拆分到多个阶段。若留言明确指出已发生的缺陷或不满意的写法，它属于持续质量反馈：不要求下章机械兑现，但不得因“低权重”而反复复发；明确指出的重复、出戏等写法缺陷仍须避免复发。Stage B 应在本章因果有入口时给出可见修正，暂时无入口时说明阻碍与后续触发条件。所有调整仍须尊重硬事实、人物动机和当前戏的节奏。',
].join('\n');

export const DEFAULT_EDITOR_NOTE_WRAPPER = [
    '【高权重 · 编辑部硬性方向指令（须优先落实执行）】',
    '可以把你自己理解为正在连载这部作品的作家，以下是责任编辑发来的正式创作方向要求。这不是随口留言，而是明确的后续剧情与口味调整指令：',
    '— 接下来必须在剧情编排、情绪基调或场景取舍上主动朝该方向落实，不得擅自忽略、敷衍或无限延后；落地时仍须尊重既有硬事实、人物动机与自然因果过渡，严禁靠突兀吃书或机械突变硬掰。',
].join('\n');

export const READER_NOTE_SCOPE_RULE = [
    '便签权重只改变方向优先级，不创造或覆盖硬事实、用户身份、人物底色、关系进度、世界规则、当前核心看点或尚未作出的关键选择。',
    '低权重读者留言默认表达跨后续剧情的兴趣与反馈，不代表当前回合或下一章的时限要求；不得把多项期待全部塞进眼前细纲，不得为证明“采纳了”而立刻兑现亲密场景、角色登场或剧情转折。只有留言明确指定时点且当前因果自然允许时，才按该时点规划。',
    '剧情偏好、质量纠偏与硬事实引用分开理解；支配、调情、自嘲和苦中作乐不能替代真实因果，也不能把一次语气固化成持续人格或关系状态。',
].join('\n');

export function normalizeReaderNote(raw = null) {
    if (!raw || typeof raw !== 'object') {
        return { enabled: false, scope: 'turn', weight: 'low', content: '', updatedAt: 0 };
    }
    const scope = raw.scope === 'persistent' ? 'persistent' : 'turn';
    const weight = raw.weight === 'high' ? 'high' : 'low';
    return {
        enabled: Boolean(raw.enabled),
        scope,
        weight,
        content: String(raw.content ?? ''),
        updatedAt: Math.max(0, Number(raw.updatedAt) || 0),
    };
}

export function getChatReaderNote(chatMetadata) {
    if (!chatMetadata || typeof chatMetadata !== 'object') {
        return normalizeReaderNote(null);
    }
    return normalizeReaderNote(chatMetadata?.[METADATA_KEY]?.readerNote);
}

export function saveChatReaderNote(chatMetadata, patch = {}) {
    const store = ensureChatStore(chatMetadata);
    const cur = normalizeReaderNote(store.readerNote);
    const next = normalizeReaderNote({
        ...cur,
        ...patch,
        updatedAt: Date.now(),
    });
    store.readerNote = next;
    store.lastUpdatedAt = next.updatedAt;
    return next;
}

export function clearChatReaderNote(chatMetadata) {
    return saveChatReaderNote(chatMetadata, { enabled: false, content: '', updatedAt: Date.now() });
}

export function getEffectiveReaderNote({ chatMetadata = null, settings = {} } = {}) {
    const chatNote = getChatReaderNote(chatMetadata);
    if (chatNote.enabled && chatNote.content.trim()) {
        return { ...chatNote, source: 'chat' };
    }
    const globalNote = normalizeReaderNote(settings?.globalReaderNote);
    if (globalNote.enabled && globalNote.content.trim()) {
        return { ...globalNote, source: 'global' };
    }
    return { enabled: false, scope: chatNote.scope, weight: chatNote.weight, content: '', updatedAt: 0, source: 'none' };
}

export function formatReaderFeedbackBlock(note, { wrapperHeader = '', editorWrapperHeader = '' } = {}) {
    const cleanContent = String(note?.content ?? '').trim();
    if (!note?.enabled || !cleanContent) return '';
    const isHigh = note.weight === 'high';
    const scopeLabel = note.scope === 'turn'
        ? (isHigh ? '本轮编辑硬指令' : '本轮随手留言')
        : (isHigh ? '近期持续编辑指令' : '近期持续偏好');
    const header = isHigh
        ? (String(editorWrapperHeader || '').trim() || DEFAULT_EDITOR_NOTE_WRAPPER)
        : (String(wrapperHeader || '').trim() || DEFAULT_READER_NOTE_WRAPPER);
    return [
        `<reader_feedback_board weight="${isHigh ? 'high' : 'low'}" optional="${isHigh ? 'false' : 'true'}" scope="${note.scope === 'turn' ? 'single_turn' : 'persistent'}">`,
        header,
        `[指令类型：${scopeLabel}]`,
        cleanContent,
        '</reader_feedback_board>',
    ].join('\n');
}

/**
 * Consumes a `single_turn` reader note after a generation cycle finishes sending,
 * automatically disabling it while keeping persistent notes untouched.
 */
export function consumeTurnReaderNoteIfNeeded({ chatMetadata = null, settings = null, source = 'none' } = {}) {
    if (source === 'chat' && chatMetadata) {
        const cur = getChatReaderNote(chatMetadata);
        if (cur.enabled && cur.scope === 'turn') {
            saveChatReaderNote(chatMetadata, { enabled: false, content: '' });
            return { consumed: true, source: 'chat' };
        }
    }
    if (source === 'global' && settings?.globalReaderNote) {
        const cur = normalizeReaderNote(settings.globalReaderNote);
        if (cur.enabled && cur.scope === 'turn') {
            settings.globalReaderNote = { ...cur, enabled: false, content: '', updatedAt: Date.now() };
            return { consumed: true, source: 'global' };
        }
    }
    return { consumed: false, source: 'none' };
}
