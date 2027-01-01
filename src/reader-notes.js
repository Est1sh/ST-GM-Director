/**
 * Reader Feedback / Editor Directive Board ("读者便签 / 编辑指令") state & formatter.
 *
 * Design principles:
 * - Isolated per chat under `chatMetadata[edition.settingsKey].readerNote`,
 *   with two independent simultaneously active slots:
 *     1. `turn`       — single-turn immediate tweak (auto-clears after one send cycle).
 *     2. `persistent` — long-term ongoing taste/vision (never auto-consumed).
 *   Legacy flat fields are mirrored in sync for zero-breakage compatibility, and
 *   an optional global fallback (`settings.globalReaderNote`) applies only when
 *   neither chat slot is active.
 * - Reuses the `<reader_feedback_board>` outer tag with explicit `weight` & `scope`:
 *   - `low` (default): Casual audience commentary; model freely accepts or ignores.
 *   - `high`: Editorial direction mandate; model prioritizes steering plot/tone toward
 *     the requested direction while weaving it naturally through valid causality.
 */

import { ensureChatStore, METADATA_KEY } from './state-store.js';

export const DEFAULT_READER_NOTE_WRAPPER = [
    '【低权重 · 读者模式评论区留言板（专业分流 · 善意转译，非上帝硬指令）】',
    '可以把你自己理解为正在连载这部作品的成熟作家，以下是读者留下的意见、偏好与构想。请以冷静、开放、不敌视的心态按类拆条评估（绝不因局部瑕疵把整条留言连坐驳回）：',
    '— **① 体验、节奏、场面质感与质量纠偏（积极采纳）**：若留言指出拖沓、重复、OOC、出戏，或希望压缩平淡过渡、加强电影化场面张力、群像立体度与风味基调，只要不破坏当下连续性即积极吸收落实，且质量纠偏不因低权重而忽视或复发。',
    '— **② 长线隐秘设定、高格底牌与大势破局方向及关系终局愿景（善意转译、What/How 分轨）**：若留言提出隐秘身世、深层潜质、高格长线金手指、期待借对立强权/宏大变局正面撞场掀翻僵局，或表达长线关系/情感/色气偏好（如想看某两人在一起、后宫或高浓度色气），**绝不因“来头大/场面大”而动辄扣帽子封杀，更绝不把“想看在一起/色色”误读成“现在立刻跳过敌对与冲突强发傻白甜糖”**；愿景归长线引力目标（What），具体怎么铺垫、用几章、走哪条冲突或反转路径去兑现（How 的过程创作主权）100% 归导演依本世界因果与戏感自主掌控——在战时/阵营/立场对立底色下，前期把猜忌算计、真翻脸甚至真背叛写得越锋利扎实，越能为后续跨越鸿沟后的接纳蓄债立骨，且高浓度色气张力完全可在敌对与刀锋博弈中共生；长线高格设定由后台自主赋价、设制约与多卷慢剥（前期零无脑碾压）。',
    '— **③ 局部理性过滤线（仅过滤单句，绝不连坐）**：仅当某一句要求跳过积累硬改人物感情/立场、无铺垫立刻觉醒无敌打脸、强降对手智商放水、零代价白嫖送赢或推翻已落盘硬事实时，才单独驳回该句（不折中掺水），同一条留言里其余合理构想照常采纳并按自然节奏分阶段落地。',
].join('\n');

export const DEFAULT_EDITOR_NOTE_WRAPPER = [
    '【高权重 · 编辑部硬性方向指令（须优先落实执行）】',
    '可以把你自己理解为正在连载这部作品的作家，以下是责任编辑发来的正式创作方向要求。这不是随口留言，而是明确的后续剧情与口味调整指令：',
    '— 接下来必须在剧情编排、情绪基调或场景取舍上主动朝该方向落实，不得擅自忽略、敷衍或无限延后；落地时仍须尊重既有硬事实、人物动机与自然因果过渡，严禁靠突兀吃书或机械突变硬掰。',
].join('\n');

export const READER_NOTE_SCOPE_RULE = [
    '便签权重只改变方向优先级，不创造或覆盖硬事实、用户身份、人物底色、关系进度、世界规则、当前核心看点或尚未作出的关键选择。',
    '低权重读者留言按条拆审、绝不连坐：质量纠偏与节奏/质感偏好积极采纳；长线隐秘身世、带刺高格底牌、大势撞场破局及长线关系/亲密愿景等正向创作构想，遵循「愿景归长线（What）、过程路径与冲突烈度归导演（How）」——只要不违背当前表层硬事实且不求即时无敌或立刻跳步发糖，应积极接住并在后台自由设计深层因果、制约、前期对立/背叛蓄债与代价；仅对硬逼立刻跳步硬改感情、即时无敌打脸、降智放水或无代价白嫖的单句单独驳回（不折中掺水）；合理构想默认跨后续阶段自然分流，不代表下一章必须全部兑现。',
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

function isSlotActive(slot) {
    return Boolean(slot && slot.enabled && String(slot.content || '').trim());
}

/**
 * Normalizes a chat's stored `readerNote` object into two independent slots
 * (`turn` and `persistent`), losslessly migrating legacy single-slot saves.
 */
export function normalizeChatReaderNoteSlots(raw = null) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return {
            turn: normalizeReaderNote({ scope: 'turn' }),
            persistent: normalizeReaderNote({ scope: 'persistent' }),
        };
    }
    const hasExplicitSlots = (raw.turn && typeof raw.turn === 'object') || (raw.persistent && typeof raw.persistent === 'object');
    if (hasExplicitSlots) {
        return {
            turn: normalizeReaderNote({ ...(raw.turn || {}), scope: 'turn' }),
            persistent: normalizeReaderNote({ ...(raw.persistent || {}), scope: 'persistent' }),
        };
    }
    const legacy = normalizeReaderNote(raw);
    if (legacy.scope === 'persistent') {
        return {
            turn: normalizeReaderNote({ scope: 'turn' }),
            persistent: { ...legacy, scope: 'persistent' },
        };
    }
    return {
        turn: { ...legacy, scope: 'turn' },
        persistent: normalizeReaderNote({ scope: 'persistent' }),
    };
}

function buildStoredReaderNote(turn, persistent, preferredScope = null) {
    const t = normalizeReaderNote({ ...turn, scope: 'turn' });
    const p = normalizeReaderNote({ ...persistent, scope: 'persistent' });
    let mirror;
    if (preferredScope === 'turn') {
        mirror = t;
    } else if (preferredScope === 'persistent') {
        mirror = p;
    } else if (isSlotActive(t)) {
        mirror = t;
    } else if (isSlotActive(p)) {
        mirror = p;
    } else {
        mirror = p.updatedAt > t.updatedAt ? p : t;
    }
    return {
        enabled: mirror.enabled,
        scope: mirror.scope,
        weight: mirror.weight,
        content: mirror.content,
        updatedAt: mirror.updatedAt,
        turn: t,
        persistent: p,
    };
}

export function getChatReaderNoteSlots(chatMetadata) {
    if (!chatMetadata || typeof chatMetadata !== 'object') {
        return normalizeChatReaderNoteSlots(null);
    }
    return normalizeChatReaderNoteSlots(chatMetadata?.[METADATA_KEY]?.readerNote);
}

export function saveChatReaderNoteSlot(chatMetadata, slotName = 'turn', patch = {}) {
    const store = ensureChatStore(chatMetadata);
    const slots = normalizeChatReaderNoteSlots(store.readerNote);
    const targetSlot = slotName === 'persistent' ? 'persistent' : 'turn';
    const cur = slots[targetSlot];
    const nextSlot = normalizeReaderNote({
        ...cur,
        ...patch,
        scope: targetSlot,
        updatedAt: Number.isFinite(patch.updatedAt) ? patch.updatedAt : Date.now(),
    });
    const nextTurn = targetSlot === 'turn' ? nextSlot : slots.turn;
    const nextPersistent = targetSlot === 'persistent' ? nextSlot : slots.persistent;
    store.readerNote = buildStoredReaderNote(nextTurn, nextPersistent, targetSlot);
    store.lastUpdatedAt = Math.max(store.lastUpdatedAt || 0, nextSlot.updatedAt);
    return nextSlot;
}

export function clearChatReaderNoteSlot(chatMetadata, slotName = 'turn') {
    const targetSlot = slotName === 'persistent' ? 'persistent' : 'turn';
    return saveChatReaderNoteSlot(chatMetadata, targetSlot, { enabled: false, content: '', updatedAt: Date.now() });
}

/**
 * Legacy single-slot view (returns active turn slot, else active persistent slot,
 * else the most recently touched mirrored slot) for backward compatibility.
 */
export function getChatReaderNote(chatMetadata) {
    if (!chatMetadata || typeof chatMetadata !== 'object') {
        return normalizeReaderNote(null);
    }
    const raw = chatMetadata?.[METADATA_KEY]?.readerNote;
    const slots = normalizeChatReaderNoteSlots(raw);
    if (isSlotActive(slots.turn)) return slots.turn;
    if (isSlotActive(slots.persistent)) return slots.persistent;
    if (raw && typeof raw === 'object' && (raw.scope === 'persistent' || raw.scope === 'turn')) {
        return slots[raw.scope];
    }
    return slots.persistent.updatedAt > slots.turn.updatedAt ? slots.persistent : slots.turn;
}

/**
 * Legacy single-slot writer routed onto the appropriate dual slot without
 * clobbering the sibling slot.
 */
export function saveChatReaderNote(chatMetadata, patch = {}) {
    const store = ensureChatStore(chatMetadata);
    const curMirror = getChatReaderNote(chatMetadata);
    const targetSlot = patch.scope === 'persistent'
        ? 'persistent'
        : (patch.scope === 'turn' ? 'turn' : curMirror.scope);
    return saveChatReaderNoteSlot(chatMetadata, targetSlot, patch);
}

/**
 * Clears one specific slot when `slotName` is provided, or clears both chat slots
 * when called without a slot name (legacy behavior).
 */
export function clearChatReaderNote(chatMetadata, slotName = null) {
    if (slotName === 'turn' || slotName === 'persistent') {
        return clearChatReaderNoteSlot(chatMetadata, slotName);
    }
    const store = ensureChatStore(chatMetadata);
    const now = Date.now();
    const emptyTurn = normalizeReaderNote({ scope: 'turn', enabled: false, content: '', updatedAt: now });
    const emptyPersist = normalizeReaderNote({ scope: 'persistent', enabled: false, content: '', updatedAt: now });
    store.readerNote = buildStoredReaderNote(emptyTurn, emptyPersist, 'turn');
    store.lastUpdatedAt = now;
    return emptyTurn;
}

/**
 * Returns all currently effective reader notes (up to 2 per chat: persistent + turn,
 * or global fallback when neither chat slot is active).
 */
export function getEffectiveReaderNotes({ chatMetadata = null, settings = {} } = {}) {
    const slots = getChatReaderNoteSlots(chatMetadata);
    const activePersistent = isSlotActive(slots.persistent) ? { ...slots.persistent, source: 'chat' } : null;
    const activeTurn = isSlotActive(slots.turn) ? { ...slots.turn, source: 'chat' } : null;
    if (activePersistent || activeTurn) {
        // Order: long-term persistent backdrop first, immediate single-turn tweak second.
        const items = [activePersistent, activeTurn].filter(Boolean);
        return {
            items,
            persistent: activePersistent,
            turn: activeTurn,
            hasPersistent: Boolean(activePersistent),
            hasTurn: Boolean(activeTurn),
            anyHighWeight: items.some(item => item.weight === 'high'),
            totalChars: items.reduce((sum, item) => sum + item.content.trim().length, 0),
            source: 'chat',
        };
    }
    const globalNote = normalizeReaderNote(settings?.globalReaderNote);
    if (isSlotActive(globalNote)) {
        const gItem = { ...globalNote, source: 'global' };
        return {
            items: [gItem],
            persistent: gItem.scope === 'persistent' ? gItem : null,
            turn: gItem.scope === 'turn' ? gItem : null,
            hasPersistent: gItem.scope === 'persistent',
            hasTurn: gItem.scope === 'turn',
            anyHighWeight: gItem.weight === 'high',
            totalChars: gItem.content.trim().length,
            source: 'global',
        };
    }
    return {
        items: [],
        persistent: null,
        turn: null,
        hasPersistent: false,
        hasTurn: false,
        anyHighWeight: false,
        totalChars: 0,
        source: 'none',
    };
}

/**
 * Legacy single-item effective note getter (prefers active turn, then active persistent,
 * then active global fallback).
 */
export function getEffectiveReaderNote({ chatMetadata = null, settings = {} } = {}) {
    const bundle = getEffectiveReaderNotes({ chatMetadata, settings });
    if (bundle.turn) return bundle.turn;
    if (bundle.persistent) return bundle.persistent;
    const fallback = getChatReaderNote(chatMetadata);
    return { enabled: false, scope: fallback.scope, weight: fallback.weight, content: '', updatedAt: 0, source: 'none' };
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
 * Formats either a multi-slot bundle from `getEffectiveReaderNotes(...)` or a single
 * normalized note into one or two clearly separated `<reader_feedback_board>` blocks.
 */
export function formatReaderFeedbackBlocks(effectiveOrNote, options = {}) {
    if (!effectiveOrNote) return '';
    if (Array.isArray(effectiveOrNote.items)) {
        return effectiveOrNote.items
            .map(item => formatReaderFeedbackBlock(item, options))
            .filter(Boolean)
            .join('\n\n');
    }
    return formatReaderFeedbackBlock(effectiveOrNote, options);
}

/**
 * Consumes ONLY the `turn` reader note after a generation cycle finishes sending,
 * automatically disabling and clearing the `turn` slot while leaving the `persistent`
 * slot completely untouched.
 */
export function consumeTurnReaderNoteIfNeeded({ chatMetadata = null, settings = null, source = 'none' } = {}) {
    if (source === 'chat' && chatMetadata) {
        const slots = getChatReaderNoteSlots(chatMetadata);
        if (slots.turn.enabled) {
            clearChatReaderNoteSlot(chatMetadata, 'turn');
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
