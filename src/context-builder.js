/**
 * Universal context collector & configurable prose cleaner for ST-GM-Director (Public).
 *
 * Zero hardcoded private preset tags, currency lists, or word-count plugins:
 * users configure target word range, prose/thinking/skip XML tags, and optional
 * prose telemetry regexes directly in the settings UI.
 */

import { loadCharacterWorldbookBundle, DEFAULT_WORLD_INFO_BUDGET_CHARS } from './worldbook-reader.js';
import { computeMessageFingerprint } from './state-store.js';
import { composeExternalMemorySummary } from './compat-bridges.js';
import { classifyFloorNarrativeKind, isReadableNarrativeFloor } from './floor-filter.js';

export const DEFAULT_MVU_SUMMARY_MAX_CHARS = 24000;
export const DEFAULT_OPENING_PHASE_CHARS = 15000;

export const DEFAULT_THINKING_TAGS = 'think, thinking, reasoning';
export const DEFAULT_PROSE_TAG = '';
export const DEFAULT_SKIP_BLOCK_TAGS = 'options, status_current_variables, UpdateVariable';
export const DEFAULT_CHORE_REGEX = '刷洗|擦油|搬运|清扫|挑拣|接杂活|跑腿交差|照单采买|洗漱熄灯|换衣整备|卸货|打杂|打短工|杂工|搬砖';
export const DEFAULT_MONEY_REGEX = '(?:铜币|银币|金币|硬币|钞票|美元|人民币|\\d+(?:\\.\\d+)?\\s*(?:元|块)(?:钱|币)?|[一二三四五六七八九十两百千万]+\\s*(?:元|块)(?:钱|币))';
const LEGACY_MONEY_REGEX_SET = new Set([
    '(?:铜币|银币|金币|硬币|钞票|美元|元|块)',
    '(?:铜币|银币|金币|硬币|钞票|美元|人民币|元|块)',
]);
const TELEMETRY_PANEL_CARD_BLOCK_RE = /<(char_info|item_info|task_info|action_info|check_info)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

export function normalizeTelemetryMoneyRegex(raw) {
    if (raw === undefined || raw === null) return DEFAULT_MONEY_REGEX;
    const src = String(raw).trim();
    if (!src) return '';
    if (LEGACY_MONEY_REGEX_SET.has(src)) return DEFAULT_MONEY_REGEX;
    return String(raw);
}

function stripTelemetryPanelBlocks(text) {
    return stripClassedDivBlocks(String(text ?? '').replace(TELEMETRY_PANEL_CARD_BLOCK_RE, ''), 'panel|status|card|ui|item-card');
}
export const DEFAULT_BYSTANDER_REGEX = '(?:两个|两名|俩|几个|两三个)[^。\\n]{0,22}(?:压低嗓门|压低声音|小声|低声|交头接耳|窃窃私语|议论|嘀咕)';
const PROSE_MONTAGE_SKIP_RE = /几天后|数日后|三天后|四天后|五天后|一周后|半个月后|数月后|几个月后|半年后|一年后|数年后|几年后|数月过去|几年过去|数载之后|一连(?:几|数)天|接下来的(?:几|数)天|转眼(?:便是|到了|过了)|眨眼(?:便是|过了)/;
const PROSE_DIALOGUE_LINE_RE = /^(?:[“「"]|[^“「"\n]{1,36}[：:，,]\s*[“「"])/;
const PROSE_WARM_CUE_RE = /暖|笑|阳光|灯光|火苗|热汤|香气|舒了口气|踏实|轻快|自嘲|吐槽/g;
const PROSE_COLD_CUE_RE = /冰冷|寒意|阴冷|森然|死寂|窒息|血腥|焦黑|绝望/g;

export function parseTagList(raw) {
    return String(raw ?? '')
        .split(/[,，\s]+/)
        .map(t => t.replace(/^[<\/]+|[>\/]+$/g, '').trim())
        .filter(t => /^[a-zA-Z_][\w-]*$/.test(t));
}

function safeCompileRegex(pattern, flags = 'g') {
    const src = String(pattern ?? '').trim();
    if (!src) return null;
    try {
        return new RegExp(src, flags);
    } catch {
        return null;
    }
}

function stripClassedDivBlocks(html, classPattern) {
    const src = String(html ?? '');
    const openRe = new RegExp(`<div\\b[^>]*class=["'](?:[^"']*[\\s_-])?(?:${classPattern})(?:[\\s_-][^"']*)?["'][^>]*>`, 'gi');
    let out = '';
    let cursor = 0;
    let match;
    while ((match = openRe.exec(src)) !== null) {
        if (match.index < cursor) continue;
        out += src.slice(cursor, match.index);
        if (/\/\s*>$/.test(match[0])) {
            cursor = match.index + match[0].length;
            openRe.lastIndex = cursor;
            continue;
        }
        let depth = 1;
        let scanIdx = match.index + match[0].length;
        const tagRe = /<\/?div\b[^>]*>/gi;
        tagRe.lastIndex = scanIdx;
        let t;
        while ((t = tagRe.exec(src)) !== null) {
            if (t[0].startsWith('</')) depth--;
            else if (!/\/\s*>$/.test(t[0])) depth++;
            if (depth === 0) {
                cursor = t.index + t[0].length;
                break;
            }
        }
        if (depth > 0) {
            // Unclosed classed div: preserve trailing prose after the unmatched opening tag instead of dropping to EOF.
            out += src.slice(match.index + match[0].length);
            cursor = src.length;
            break;
        }
        openRe.lastIndex = cursor;
    }
    return out + src.slice(cursor);
}

export function stripConfiguredBlocks(text, { thinkingTags = DEFAULT_THINKING_TAGS, skipBlockTags = DEFAULT_SKIP_BLOCK_TAGS, proseTag = DEFAULT_PROSE_TAG, stripUnclosed = false } = {}) {
    let out = String(text ?? '')
        .replace(/<gm_director\b[^>]*>[\s\S]*?<\/gm_director\s*>/gi, '')
        .replace(/<chapter_blueprint\b[^>]*>[\s\S]*?<\/chapter_blueprint\s*>/gi, '')
        .replace(/<reader_feedback_board\b[^>]*>[\s\S]*?<\/reader_feedback_board\s*>/gi, '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '');

    const escapeRe = s => String(s ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const tag of parseTagList(thinkingTags)) {
        const safe = escapeRe(tag);
        out = out.replace(new RegExp(`<${safe}\\b[^>]*>[\\s\\S]*?<\\/${safe}\\s*>`, 'gi'), '');
        if (stripUnclosed) out = out.replace(new RegExp(`<${safe}\\b[^>]*>[\\s\\S]*$`, 'gi'), '');
    }
    for (const tag of parseTagList(skipBlockTags)) {
        const safe = escapeRe(tag);
        out = out.replace(new RegExp(`<${safe}\\b[^>]*>[\\s\\S]*?<\\/${safe}\\s*>`, 'gi'), '');
        if (stripUnclosed) out = out.replace(new RegExp(`<${safe}\\b[^>]*>[\\s\\S]*$`, 'gi'), '');
    }

    const pTag = parseTagList(proseTag)[0] || '';
    let hasProseTag = false;
    if (pTag) {
        const safeP = escapeRe(pTag);
        const matches = [...out.matchAll(new RegExp(`<${safeP}\\b[^>]*>([\\s\\S]*?)<\\/${safeP}\\s*>`, 'gi'))];
        if (matches.length > 0) {
            hasProseTag = true;
            out = matches.map(m => m[1].trim()).filter(Boolean).join('\n\n');
        }
    }
    return { text: out, hasProseTag };
}

/**
 * Counts clean visible story words without invoking SillyTavern display regexes.
 * Strips XML/HTML containers (including <recorder_thinking> and nested classed <div> cards)
 * and counts CJK characters individually plus Latin/numeric word tokens.
 */
export function countCleanMessageWords(rawMes, settings = {}) {
    const raw = String(rawMes ?? '').trim();
    if (!raw || raw === '...') return { total: 0, cjk: 0, latin: 0, hasProseTag: false };
    const extraThinking = String(settings.thinkingTags ?? DEFAULT_THINKING_TAGS);
    const mergedThinking = /recorder_thinking/i.test(extraThinking) ? extraThinking : `${extraThinking}, recorder_thinking`;
    const { text: stripped, hasProseTag } = stripConfiguredBlocks(raw, {
        thinkingTags: mergedThinking,
        skipBlockTags: settings.skipBlockTags ?? DEFAULT_SKIP_BLOCK_TAGS,
        proseTag: settings.proseTag ?? DEFAULT_PROSE_TAG,
    });
    const clean = stripTelemetryPanelBlocks(stripped)
        .replace(/<image\b[^>]*>[\s\S]*?<\/image\s*>/gi, '')
        .replace(/<img\b[^>]*>/gi, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/<[^>]+>/g, '');
    const cjk = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
    const latin = (clean.match(/[A-Za-z0-9]+/g) || []).length;
    return { total: cjk + latin, cjk, latin, hasProseTag };
}

export function countCommittedStoryWords(chat = [], settings = {}, {
    skipFirstMessage = true,
    isIgnoredFloor = null,
    minFloorWords = 40,
} = {}) {
    if (!Array.isArray(chat) || chat.length === 0) return 0;
    let total = 0;
    for (let i = 0; i < chat.length; i++) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        if (i === 0 && skipFirstMessage) continue;
        if (typeof isIgnoredFloor === 'function' && isIgnoredFloor(msg, i)) continue;
        const w = countCleanMessageWords(msg.mes, settings);
        if (w.total >= minFloorWords) total += w.total;
    }
    return total;
}

export function computeProseVoiceTelemetry(chat = [], {
    beforeFloorIndex = null,
    skipFirstMessage = true,
    settings = {},
    targetWordRange = null,
    applyStRegex = undefined,
    regexEngine = undefined,
} = {}) {
    const empty = {
        floorIndex: -1,
        pureChars: 0,
        paraCount: 0,
        avgParaChars: 0,
        maxParaChars: 0,
        shortBeatCount: 0,
        shortBeatPct: 0,
        longBricks120Count: 0,
        quoteCount: 0,
        dialogueSharePct: 0,
        avgQuoteChars: 0,
        exclamations: 0,
        exclPer1k: 0,
        narrExclamations: 0,
        narrExclPer1k: 0,
        unquotedI: 0,
        warmHits: 0,
        coldHits: 0,
        moneyMentions: 0,
        choreHits: 0,
        choreSamples: [],
        hasMontageSkip: false,
        duplicatePrefixHits: 0,
        bystanderPairHits: 0,
        alerts: [],
        formattedXml: '',
    };
    if (!settings.enableProseTelemetry) return empty;
    if (!Array.isArray(chat) || chat.length === 0) return empty;

    const endExclusive = Number.isInteger(beforeFloorIndex)
        ? Math.min(chat.length, Math.max(0, beforeFloorIndex))
        : chat.length;

    const useRegex = applyStRegex !== undefined ? Boolean(applyStRegex) : settings.applyStRegex !== false;
    const resolvedRegexEngine = regexEngine !== undefined
        ? regexEngine
        : (useRegex ? getCachedStRegexEngine() : null);

    let targetIdx = -1;
    let body = '';
    for (let i = endExclusive - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        const raw = String(msg.mes ?? '').trim();
        if (!raw || raw === '...') continue;

        const regexed = (useRegex && resolvedRegexEngine)
            ? applySafeStPromptRegex(raw, { isUser: false, regexEngine: resolvedRegexEngine }).text
            : raw;
        const { text: stripped, hasProseTag } = stripConfiguredBlocks(regexed, {
            thinkingTags: settings.thinkingTags ?? DEFAULT_THINKING_TAGS,
            skipBlockTags: settings.skipBlockTags ?? DEFAULT_SKIP_BLOCK_TAGS,
            proseTag: settings.proseTag ?? DEFAULT_PROSE_TAG,
        });
        const prose = stripTelemetryPanelBlocks(stripped)
            .replace(/<image\b[^>]*>[\s\S]*?<\/image\s*>/gi, '')
            .replace(/<img\b[^>]*>/gi, '')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/<[^>]+>/g, '')
            .trim();
        const compactLen = prose.replace(/\s+/g, '').length;
        if (i === 0 && skipFirstMessage && (compactLen < 200 || (settings.proseTag && !hasProseTag))) continue;
        if (compactLen < 40) continue;
        targetIdx = i;
        body = prose;
        break;
    }

    if (targetIdx < 0 || !body) return empty;

    const paras = body.split(/\r?\n/).map(p => p.replace(/\s+/g, '')).filter(Boolean);
    const pureChars = paras.reduce((s, p) => s + p.length, 0);
    if (pureChars < 40) return empty;

    const paraCount = paras.length;
    const avgParaChars = Math.round((pureChars / paraCount) * 10) / 10;
    const maxParaChars = paras.reduce((m, p) => Math.max(m, p.length), 0);
    const shortBeatCount = paras.filter(p => p.length < 25).length;
    const shortBeatPct = Math.round((shortBeatCount * 1000) / paraCount) / 10;
    const longBricks120Count = paras.filter(p => p.length >= 120).length;

    const full = paras.join('\n');
    const quotes = [...full.matchAll(/“([^”\n]{1,1200})”|「([^」\n]{1,1200})」|"([^"\n]{1,1200})"/g)].map(m => m[1] || m[2] || m[3] || '');
    const quoteCount = quotes.length;
    const quoteChars = quotes.reduce((s, q) => s + q.length, 0);
    const dialogueSharePct = Math.round((quoteChars * 1000) / pureChars) / 10;
    const avgQuoteChars = quoteCount > 0 ? Math.round((quoteChars / quoteCount) * 10) / 10 : 0;

    const exclamations = (full.match(/[！!]/g) || []).length;
    const exclPer1k = Math.round(((exclamations * 1000) / pureChars) * 100) / 100;
    const outsideQuotes = full.replace(/“[^”\n]*”|「[^」\n]*」|"[^"\n]*"/g, '');
    const narrExclamations = (outsideQuotes.match(/[！!]/g) || []).length;
    const narrExclPer1k = Math.round(((narrExclamations * 1000) / pureChars) * 100) / 100;
    const unquotedI = (outsideQuotes.match(/我/g) || []).length;
    const warmHits = (full.match(PROSE_WARM_CUE_RE) || []).length;
    const coldHits = (full.match(PROSE_COLD_CUE_RE) || []).length;

    const moneyRe = safeCompileRegex(normalizeTelemetryMoneyRegex(settings.telemetryMoneyRegex), 'g');
    const moneyMentions = moneyRe ? (full.match(moneyRe) || []).length : 0;

    const choreRe = safeCompileRegex(settings.telemetryChoreRegex ?? DEFAULT_CHORE_REGEX, 'g');
    const choreMatches = choreRe ? (full.match(choreRe) || []) : [];
    const choreHits = choreMatches.length;
    const choreSamples = [...new Set(choreMatches)].slice(0, 6);
    const narrativeOnly = paras.filter(p => !PROSE_DIALOGUE_LINE_RE.test(p)).join('\n');
    const hasMontageSkip = PROSE_MONTAGE_SKIP_RE.test(narrativeOnly);

    const seenPrefixes = new Set();
    let duplicatePrefixHits = 0;
    for (const p of paras) {
        if (p.length < 18) continue;
        const key = p.slice(0, 18);
        if (seenPrefixes.has(key)) duplicatePrefixHits++;
        else seenPrefixes.add(key);
    }

    const bystanderRe = safeCompileRegex(settings.telemetryBystanderRegex ?? DEFAULT_BYSTANDER_REGEX, 'g');
    const bystanderPairHits = bystanderRe ? (full.match(bystanderRe) || []).length : 0;

    const alerts = [];
    if (choreHits >= 3 && !hasMontageSkip && dialogueSharePct < 45) {
        alerts.push(`跑腿/劳作词命中 ${choreHits} 处且无蒙太奇跳步（抽样：${choreSamples.join('、')}）`);
    }
    if (bystanderPairHits >= 4) {
        alerts.push(`成对路人低声议论线索高达 ${bystanderPairHits} 处（仅提示排查是否属机械全知旁白喂后台机密；酒馆/街市自然议论公开大事件与世界风声属正常氛围，勿误杀）`);
    }
    if (duplicatePrefixHits >= 1) {
        alerts.push(`重复 18 字起头段落 ${duplicatePrefixHits} 处`);
    }
    if (pureChars >= 3000 && dialogueSharePct < 45 && unquotedI <= 1 && narrExclPer1k < 0.8) {
        alerts.push(`声口偏干扁（纯内心无引号“我”=${unquotedI}，旁白感叹脉冲=${narrExclPer1k}/千字；严禁将“我”塞入动作/站位/视线/引号外语言描写）`);
    }
    if (pureChars >= 3000 && shortBeatPct < 15) {
        alerts.push(`短冲击拍偏少（<25字仅 ${shortBeatPct}%，均段 ${avgParaChars} 字）`);
    }

    const targetRangeLabel = (targetWordRange && Number(targetWordRange.max) > 0 && targetWordRange.label)
        ? String(targetWordRange.label).trim()
        : '';
    const wordScaleRefLine = targetRangeLabel
        ? `- 篇幅参照（客观读数，非强制砍字令）：实写 ${pureChars.toLocaleString('en-US')} 字 vs 目标区间 ${targetRangeLabel}${pureChars > Number(targetWordRange.max) ? '（超出目标上限，可自查是否存在同质重墨叠加；高质量单幕重戏或专场可合法顺延）' : ''}`
        : '';

    const formattedXml = [
        '<prose_voice_telemetry readonly="true">',
        `【最新定稿楼层 #${targetIdx} 客观文风与剪辑遥测（粗略正则线索，非评分硬尺）】`,
        '- 独立裁量原则：以下计数由本地正则粗扫得出，易受语境误判影响；你手里握有完整正文与最终独立阅读裁量权——若整章戏剧张力、人物活气与追更欲确实扎实，绝不可因单项读数偏高/偏低（如字数略超、关键词命中或对白占比）机械压分；反之，若正文实读确实空转拖沓、味同嚼蜡，也绝不可因读数表面正常而手软放水。',
        `- 净字数/段落：${pureChars.toLocaleString('en-US')} 字 / ${paraCount} 段 ｜ 均段 ${avgParaChars} 字（最长 ${maxParaChars}）｜ 短拍 ${shortBeatPct}% ｜ ≥120字长砖 ${longBricks120Count} 段`,
        ...(wordScaleRefLine ? [wordScaleRefLine] : []),
        `- 对白与声口：对白占比 ${dialogueSharePct}% / 均句 ${avgQuoteChars} 字（${quoteCount} 句）｜ 旁白感叹 ${narrExclPer1k}/千字 ｜ 纯内心无引号“我”=${unquotedI}（禁入动作/语言标签） ｜ 暖:冷词=${warmHits}:${coldHits}`,
        `- 剪辑与硬痕：货币提及 ${moneyMentions} 处 ｜ 劳作词 ${choreHits} 处（蒙太奇=${hasMontageSkip ? '有' : '无'}）｜ 重复起头=${duplicatePrefixHits} ｜ 成对路人=${bystanderPairHits}`,
        alerts.length > 0 ? `- 【提示】${alerts.join(' ｜ ')}` : '- 【提示】无明显剪辑或声口告警',
        '</prose_voice_telemetry>',
    ].join('\n');

    return {
        floorIndex: targetIdx,
        pureChars,
        paraCount,
        avgParaChars,
        maxParaChars,
        shortBeatCount,
        shortBeatPct,
        longBricks120Count,
        quoteCount,
        dialogueSharePct,
        avgQuoteChars,
        exclamations,
        exclPer1k,
        narrExclamations,
        narrExclPer1k,
        unquotedI,
        warmHits,
        coldHits,
        moneyMentions,
        choreHits,
        choreSamples,
        hasMontageSkip,
        duplicatePrefixHits,
        bystanderPairHits,
        alerts,
        formattedXml,
    };
}

const MVU_NOISE_KEY_RE = /(?:weather_state|weather_forecast|region_forecasts|forecast_list|ui_cache|render_cache|css_theme|layout_prefs|sprite_cache|animation_state)/i;

export function pruneMvuNoise(value, depth = 0) {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
        const t = value.trim();
        return t ? t : undefined;
    }
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (depth > 16) return undefined;

    if (Array.isArray(value)) {
        const cleaned = value.map(item => pruneMvuNoise(item, depth + 1)).filter(item => item !== undefined);
        return cleaned.length > 0 ? cleaned : undefined;
    }
    if (typeof value === 'object') {
        const out = {};
        let kept = 0;
        for (const [k, v] of Object.entries(value)) {
            if (!k || k.startsWith('$') || k === '__meta') continue;
            if (MVU_NOISE_KEY_RE.test(k)) continue;
            const pruned = pruneMvuNoise(v, depth + 1);
            if (pruned !== undefined) {
                out[k] = pruned;
                kept++;
            }
        }
        return kept > 0 ? out : undefined;
    }
    return undefined;
}

const REGEX_PLACEMENT_FALLBACK = Object.freeze({ USER_INPUT: 1, AI_OUTPUT: 2 });
let cachedRegexEngine = null;

export function getCachedStRegexEngine() {
    return cachedRegexEngine;
}

export async function loadStRegexEngine() {
    if (cachedRegexEngine) return cachedRegexEngine;
    try {
        const mod = await import('../../../regex/engine.js');
        if (mod && typeof mod.getRegexedString === 'function') {
            cachedRegexEngine = {
                getRegexedString: mod.getRegexedString,
                regex_placement: mod.regex_placement || REGEX_PLACEMENT_FALLBACK,
            };
            return cachedRegexEngine;
        }
    } catch {
        // Unavailable outside browser runtime
    }
    return null;
}

export function applySafeStPromptRegex(rawText, { isUser = false, regexEngine = null } = {}) {
    const src = String(rawText ?? '');
    if (!src.trim() || !regexEngine || typeof regexEngine.getRegexedString !== 'function') {
        return { text: src, applied: false, fellBack: false };
    }
    const pl = regexEngine.regex_placement || REGEX_PLACEMENT_FALLBACK;
    const placement = isUser ? pl.USER_INPUT : pl.AI_OUTPUT;
    try {
        const out = String(regexEngine.getRegexedString(src, placement, { isPrompt: true, depth: 0 }) ?? '');
        const origLen = src.trim().length;
        const outLen = out.trim().length;
        if ((origLen >= 100 && outLen === 0) || (origLen >= 200 && outLen < 10)) {
            return { text: src, applied: false, fellBack: true };
        }
        return { text: out, applied: out !== src, fellBack: false };
    } catch {
        return { text: src, applied: false, fellBack: true };
    }
}

export function cleanMessageProse(rawText, {
    maxChars = 0,
    isUser = false,
    applyStRegex = false,
    regexEngine = null,
    settings = {},
    includeTimePlace = true,
    stripUnclosed = false,
} = {}) {
    let text = String(rawText ?? '');
    if (!text.trim()) return '';

    if (applyStRegex && regexEngine) {
        text = applySafeStPromptRegex(text, { isUser, regexEngine }).text;
    }

    const tpMatch = includeTimePlace ? /<tp\b[^>]*>([\s\S]*?)<\/tp\s*>/i.exec(text) : null;
    const tpLine = tpMatch ? `[时空] ${tpMatch[1].trim()}\n` : '';
    const stripped = stripConfiguredBlocks(text, {
        thinkingTags: settings.thinkingTags ?? DEFAULT_THINKING_TAGS,
        skipBlockTags: settings.skipBlockTags ?? DEFAULT_SKIP_BLOCK_TAGS,
        proseTag: settings.proseTag ?? DEFAULT_PROSE_TAG,
        stripUnclosed,
    }).text;

    text = stripClassedDivBlocks(stripped, 'panel|status|card|ui|item-card')
        .replace(/<image\b[^>]*>[\s\S]*?<\/image\s*>/gi, '')
        .replace(/<img\b[^>]*>/gi, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/<(item|char|task|action)_info\b[^>]*>\s*<\/\1_info\s*>/gi, '')
        .replace(/<\/?(?:div|span|p|br|details|summary|section|article|table|tr|td|th|ul|ol|li|b|i|em|strong|small|font|center)\b[^>]*>/gi, ' ')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const combined = (tpLine + text).trim();
    if (maxChars > 0 && combined.length > maxChars) {
        return combined.slice(0, maxChars).trimEnd() + '\n…（单楼超长已截断）';
    }
    return combined;
}

function parseInStoryDayNumber(tpText) {
    const src = String(tpText ?? '').trim();
    if (!src) return null;
    const dayN = /第\s*(\d+)\s*天/.exec(src);
    if (dayN) return Number(dayN[1]);
    const ymd = /(?:(\d{1,4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/.exec(src);
    if (ymd) {
        const y = ymd[1] ? Number(ymd[1]) : 2000;
        const m = Math.max(1, Math.min(12, Number(ymd[2])));
        const d = Math.max(1, Math.min(31, Number(ymd[3])));
        return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
    }
    const iso = /(\d{3,4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(src);
    if (iso) {
        const y = Number(iso[1]);
        const m = Math.max(1, Math.min(12, Number(iso[2])));
        const d = Math.max(1, Math.min(31, Number(iso[3])));
        return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
    }
    return null;
}

export function computeCumulativeBookTelemetry(chat = [], {
    beforeFloorIndex = null,
    skipFirstMessage = true,
    settings = {},
    bookScaleHeader = '',
    applyStRegex = undefined,
    regexEngine = undefined,
} = {}) {
    const empty = {
        assistantChapters: 0,
        totalPureProseChars: 0,
        wanChars: 0,
        equivalentCommercialChapters: 0,
        firstTp: '',
        latestTp: '',
        elapsedDays: null,
        formattedLine: '',
        formattedXml: '',
    };
    if (!Array.isArray(chat) || chat.length === 0) return empty;

    const endExclusive = Number.isInteger(beforeFloorIndex)
        ? Math.min(chat.length, Math.max(0, beforeFloorIndex))
        : chat.length;

    const useRegex = applyStRegex !== undefined ? Boolean(applyStRegex) : settings.applyStRegex !== false;
    const resolvedRegexEngine = regexEngine !== undefined
        ? regexEngine
        : (useRegex ? getCachedStRegexEngine() : null);

    let assistantChapters = 0;
    let totalPureProseChars = 0;
    let firstTp = '';
    let latestTp = '';

    for (let i = 0; i < endExclusive; i++) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        const raw = String(msg.mes ?? '').trim();
        if (!raw || raw === '...') continue;

        const regexed = (useRegex && resolvedRegexEngine)
            ? applySafeStPromptRegex(raw, { isUser: false, regexEngine: resolvedRegexEngine }).text
            : raw;
        const tpMatch = /<tp\b[^>]*>([\s\S]*?)<\/tp\s*>/i.exec(regexed);
        const tpText = tpMatch ? tpMatch[1].replace(/\s+/g, ' ').trim() : '';

        const { text: stripped, hasProseTag } = stripConfiguredBlocks(regexed, {
            thinkingTags: settings.thinkingTags ?? DEFAULT_THINKING_TAGS,
            skipBlockTags: settings.skipBlockTags ?? DEFAULT_SKIP_BLOCK_TAGS,
            proseTag: settings.proseTag ?? DEFAULT_PROSE_TAG,
        });
        const body = stripTelemetryPanelBlocks(stripped)
            .replace(/<image\b[^>]*>[\s\S]*?<\/image\s*>/gi, '')
            .replace(/<img\b[^>]*>/gi, '')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/<[^>]+>/g, '')
            .replace(/\s+/g, '');

        const pureChars = body.length;
        if (i === 0 && skipFirstMessage && (pureChars < 200 || (settings.proseTag && !hasProseTag))) continue;
        if (pureChars < 20) continue;

        assistantChapters++;
        totalPureProseChars += pureChars;
        if (tpText) {
            if (!firstTp) firstTp = tpText;
            latestTp = tpText;
        }
    }

    if (assistantChapters === 0 || totalPureProseChars === 0) return empty;

    const wanChars = Number((totalPureProseChars / 10000).toFixed(1));
    const equivalentCommercialChapters = Math.max(1, Math.round(totalPureProseChars / 3000));
    const d1 = parseInStoryDayNumber(firstTp);
    const d2 = parseInStoryDayNumber(latestTp);
    const elapsedDays = (d1 !== null && d2 !== null && d2 >= d1) ? (d2 - d1 + 1) : null;

    const tpSpan = firstTp && latestTp
        ? (firstTp === latestTp
            ? `戏内时空：${latestTp}${elapsedDays ? `（约第 ${elapsedDays} 天）` : ''}`
            : `戏内时空：${firstTp.slice(0, 28)} → ${latestTp.slice(0, 28)}${elapsedDays ? `（戏内约 ${elapsedDays} 天）` : ''}`)
        : '';

    const formattedLine = [
        `已连载 ${assistantChapters} 轮`,
        `累计净正文约 ${wanChars.toFixed(1)} 万字（${totalPureProseChars.toLocaleString('en-US')} 字，按 3,000 字/章折合第 ${equivalentCommercialChapters} 章体量）`,
        tpSpan,
    ].filter(Boolean).join(' ｜ ');

    const header = String(bookScaleHeader || '').trim()
        || '【全书客观体量标尺（纯节奏与疲劳度参考，绝非死剧本配额，完全服从用户输入主权）】';

    const formattedXml = [
        '<book_scale_meter>',
        `${header}：${formattedLine}`,
        '参考提示：审视长线大谜底继续慢剥留背影 × 短线近 1~3 轮是否持续交付肉眼可见的新变化与多元看点；无论 {{user}} 迎难入局还是退避改道，外部世界皆依真实因果继续流转。',
        '</book_scale_meter>',
    ].join('\n');

    return {
        assistantChapters,
        totalPureProseChars,
        wanChars,
        equivalentCommercialChapters,
        firstTp,
        latestTp,
        elapsedDays,
        formattedLine,
        formattedXml,
    };
}

export function extractRecentChatHistory(chat = [], {
    historyTurns = 10,
    maxFloorChars = 0,
    maxTotalHistoryChars = 0,
    upToFloorExclusive = null,
    applyStRegex = false,
    regexEngine = null,
    settings = {},
} = {}) {
    if (!Array.isArray(chat) || chat.length === 0) {
        return { text: '', includedFloors: [], assistantFloors: 0, totalChars: 0, scanText: '' };
    }
    const safeTurns = Math.max(1, Math.min(50, Math.floor(Number(historyTurns) || 10)));
    const endExclusive = Number.isInteger(upToFloorExclusive)
        ? Math.min(chat.length, Math.max(0, upToFloorExclusive))
        : chat.length;

    const selectedIndices = [];
    const filterSidestories = settings.filterSidestoryFloors !== false;
    const includeHiddenNarrative = settings.includeHiddenNarrativeFloors !== false;
    let assistantCount = 0;
    for (let i = endExclusive - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!isReadableNarrativeFloor(msg, i, { skipFirstMessage: false, includeHiddenNarrative, filterSidestories })) continue;
        selectedIndices.push(i);
        if (!msg.is_user) {
            assistantCount++;
            if (assistantCount >= safeTurns) {
                if (i - 1 >= 0 && chat[i - 1]?.is_user && isReadableNarrativeFloor(chat[i - 1], i - 1, { skipFirstMessage: false, includeHiddenNarrative, filterSidestories })) {
                    selectedIndices.push(i - 1);
                }
                break;
            }
        }
    }
    selectedIndices.reverse();

    const blocks = [];
    let totalChars = 0;
    let includedAssistant = 0;
    const adaptiveTrim = settings.adaptiveHistoryContext === true;
    for (let k = selectedIndices.length - 1; k >= 0; k--) {
        const idx = selectedIndices[k];
        const msg = chat[idx];
        const hiddenTag = msg.is_system ? ' · 隐藏楼层' : '';
        const dreamTag = !msg.is_user && classifyFloorNarrativeKind(msg, { enabled: filterSidestories }).kind === 'dream' ? ' · 梦境冻结' : '';
        const roleLabel = msg.is_user
            ? `【第 #${idx} 楼 · {{user}} 输入${hiddenTag}】`
            : `【第 #${idx} 楼 · 已定稿正文${msg.swipe_id ? ` (Swipe #${msg.swipe_id})` : ''}${hiddenTag}${dreamTag}】`;
        // Adaptive incremental context: keep newest 3 assistant turns verbatim, trim older floors when enabled.
        const effectiveFloorCap = (adaptiveTrim && !msg.is_user && includedAssistant >= 3)
            ? (maxFloorChars > 0 ? Math.min(maxFloorChars, 1400) : 1400)
            : maxFloorChars;
        const cleaned = cleanMessageProse(msg.mes, {
            maxChars: msg.is_user ? 0 : effectiveFloorCap,
            isUser: Boolean(msg.is_user),
            applyStRegex,
            regexEngine,
            settings,
        });
        if (!cleaned) continue;
        const entry = `${roleLabel}\n${cleaned}`;
        if (maxTotalHistoryChars > 0 && totalChars + entry.length > maxTotalHistoryChars && blocks.length > 0) {
            break;
        }
        blocks.push({ idx, isUser: Boolean(msg.is_user), entry, cleaned, fullCleaned: msg.is_user || effectiveFloorCap <= 0 });
        if (!msg.is_user) includedAssistant++;
        totalChars += entry.length + 2;
    }
    blocks.reverse();

    const cleanedByFloor = {};
    for (const b of blocks) {
        if (b.fullCleaned) cleanedByFloor[b.idx] = b.cleaned;
    }
    const joined = blocks.map(b => b.entry).join('\n\n');
    return {
        text: joined,
        includedFloors: blocks.map(b => b.idx),
        assistantFloors: includedAssistant,
        totalChars: joined.length,
        scanText: joined,
        cleanedByFloor,
    };
}

export function extractCharacterCardSummary(ctx, { maxChars = 0, settings = {} } = {}) {
    const rawCid = ctx?.characterId;
    const charIdx = (rawCid === null || rawCid === undefined || rawCid === '' || typeof rawCid === 'boolean') ? -1 : Number(rawCid);
    const char = Array.isArray(ctx?.characters) && Number.isInteger(charIdx) && charIdx >= 0
        ? ctx.characters[charIdx]
        : null;
    if (!char) return '';
    const d = char.data || {};
    const parts = [];
    if (char.name) parts.push(`角色/世界卡名：${String(char.name).trim()}`);
    if (d.description || char.description) parts.push(`设定摘要：\n${cleanMessageProse(d.description || char.description, { settings })}`);
    if (d.scenario || char.scenario) parts.push(`舞台场景：\n${cleanMessageProse(d.scenario || char.scenario, { settings })}`);
    if (d.personality || char.personality) parts.push(`性格底色：\n${cleanMessageProse(d.personality || char.personality, { settings })}`);
    const out = parts.join('\n\n').trim();
    return maxChars > 0 && out.length > maxChars ? out.slice(0, maxChars).trimEnd() + '\n…' : out;
}

export function extractUserPersonaSummary(ctx, { maxChars = 0, settings = {} } = {}) {
    const raw = ctx?.powerUserSettings?.persona_description
        ?? globalThis.power_user?.persona_description
        ?? '';
    return cleanMessageProse(raw, { maxChars, settings });
}

export function extractCompactMvuSummary(chat = [], {
    upToFloorExclusive = null,
    maxChars = DEFAULT_MVU_SUMMARY_MAX_CHARS,
} = {}) {
    if (!Array.isArray(chat) || chat.length === 0) return '';
    const endExclusive = Number.isInteger(upToFloorExclusive)
        ? Math.min(chat.length, Math.max(0, upToFloorExclusive))
        : chat.length;
    for (let i = endExclusive - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        const rawVars = msg.variables?.[msg.swipe_id ?? 0]?.stat_data
            ?? msg.extra?.stat_data
            ?? null;
        if (rawVars && typeof rawVars === 'object' && Object.keys(rawVars).length > 0) {
            try {
                const pruned = pruneMvuNoise(rawVars);
                const json = JSON.stringify(pruned ?? rawVars);
                return maxChars > 0 && json.length > maxChars ? json.slice(0, maxChars) + '…' : json;
            } catch {
                return '';
            }
        }
    }
    return '';
}

export function findTurnUserMessageBefore(chat = [], beforeFloorIndex = null, {
    applyStRegex = true,
    regexEngine = undefined,
    settings = {},
} = {}) {
    if (!Array.isArray(chat) || chat.length === 0) return null;
    const useRegex = applyStRegex !== undefined ? Boolean(applyStRegex) : settings.applyStRegex !== false;
    const resolvedRegexEngine = regexEngine !== undefined
        ? regexEngine
        : (useRegex ? getCachedStRegexEngine() : null);
    const endExclusive = Number.isInteger(beforeFloorIndex)
        ? Math.min(chat.length, Math.max(0, beforeFloorIndex))
        : chat.length;
    for (let i = endExclusive - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_system) continue;
        if (msg.is_user) {
            const raw = String(msg.mes ?? '').trim();
            if (!raw) return null;
            return {
                floorIndex: i,
                rawText: raw,
                cleanedText: cleanMessageProse(raw, { isUser: true, applyStRegex: useRegex, regexEngine: resolvedRegexEngine, settings }) || raw,
                fingerprint: computeMessageFingerprint(raw),
            };
        }
        return null;
    }
    return null;
}

/**
 * Resolves the user-configured target word range (zero private preset coupling).
 * Optionally expands a user-supplied macro string via `ctx.substituteParams`.
 */
export function resolveTargetWordRange(ctx = null, settings = {}) {
    const classify = maxVal => (maxVal <= 4500 ? 'compact' : maxVal <= 9500 ? 'standard' : 'epic');
    const minVal = Number(settings.targetMinWords) || 0;
    const maxVal = Number(settings.targetMaxWords) || 0;

    if (minVal > 0 && maxVal >= minVal) {
        return { min: minVal, max: maxVal, mode: 'range', label: `${minVal}~${maxVal} 字`, densityTier: classify(maxVal), source: 'user_config' };
    }
    if (minVal > 0) {
        return { min: minVal, max: minVal, mode: 'target', label: `约 ${minVal} 字`, densityTier: classify(minVal), source: 'user_config' };
    }
    if (maxVal > 0) {
        return { min: Math.round(maxVal * 0.7), max: maxVal, mode: 'max', label: `≤${maxVal} 字`, densityTier: classify(maxVal), source: 'user_config' };
    }

    const customMacro = String(settings.targetWordMacro || '').trim();
    if (customMacro && typeof ctx?.substituteParams === 'function') {
        try {
            const expanded = String(ctx.substituteParams(customMacro) ?? '').trim();
            if (expanded && expanded !== customMacro) {
                const mRange = /(\d{3,5})\s*(?:[-~～至到])\s*(\d{3,5})/.exec(expanded);
                if (mRange) {
                    const lo = Number(mRange[1]);
                    const hi = Number(mRange[2]);
                    if (hi >= lo) return { min: lo, max: hi, mode: 'range', label: `${lo}~${hi} 字`, densityTier: classify(hi), source: 'custom_macro' };
                }
                const mOne = /(\d{3,5})/.exec(expanded);
                if (mOne) {
                    const n = Number(mOne[1]);
                    return { min: n, max: n, mode: 'target', label: `约 ${n} 字`, densityTier: classify(n), source: 'custom_macro' };
                }
            }
        } catch {
            // Ignore macro evaluation errors
        }
    }

    return { min: null, max: null, mode: 'dynamic', label: '依当前对话自然篇幅弹性伸缩', densityTier: 'dynamic', source: 'dynamic' };
}

export function computeArchitectContextParts({
    chat = [],
    userTurn = null,
    activeSnapshot = null,
    includeMvu = true,
    mvuMaxChars = DEFAULT_MVU_SUMMARY_MAX_CHARS,
    worldbookText = '',
    extraWorldbookNames = [],
    cardSummary = '',
    personaSummary = '',
    readerFeedbackXml = '',
    targetWordLabel = '',
    narrativeMode = 'immersive',
    activePresetId = '',
} = {}) {
    const uFp = userTurn?.fingerprint || computeMessageFingerprint(userTurn?.rawText || '');
    const upToUser = Number.isInteger(userTurn?.floorIndex) ? userTurn.floorIndex : (Array.isArray(chat) ? chat.length : 0);

    let prevAsstFp = 'none';
    if (Array.isArray(chat)) {
        for (let i = Math.min(chat.length, Math.max(0, upToUser)) - 1; i >= 0; i--) {
            const m = chat[i];
            if (!m || m.is_user || m.is_system) continue;
            const raw = String(m.mes ?? '').trim();
            if (!raw || raw === '...') continue;
            prevAsstFp = `${i}:${m.swipe_id ?? 0}:${computeMessageFingerprint(raw)}`;
            break;
        }
    }

    const gmFp = activeSnapshot?.directorText
        ? `${activeSnapshot.key || ''}:${activeSnapshot.updatedAt || 0}:${computeMessageFingerprint(activeSnapshot.directorText)}`
        : 'none';

    const mvuStr = includeMvu !== false
        ? extractCompactMvuSummary(chat, { upToFloorExclusive: upToUser, maxChars: mvuMaxChars })
        : '';
    const mvuFp = mvuStr ? computeMessageFingerprint(mvuStr) : 'none';

    const wbFp = worldbookText ? computeMessageFingerprint(worldbookText) : 'none';
    const extraWbFp = Array.isArray(extraWorldbookNames) && extraWorldbookNames.length > 0
        ? computeMessageFingerprint([...extraWorldbookNames].map(s => String(s || '').trim()).filter(Boolean).sort().join('\u0001'))
        : 'none';
    const cardFp = cardSummary ? computeMessageFingerprint(cardSummary) : 'none';
    const personaFp = personaSummary ? computeMessageFingerprint(personaSummary) : 'none';
    const noteFp = readerFeedbackXml ? computeMessageFingerprint(readerFeedbackXml) : 'none';
    const metaFp = [
        String(targetWordLabel || '').trim() || 'dyn',
        narrativeMode === 'autopilot' ? 'autopilot' : 'immersive',
        String(activePresetId || '').trim() || 'default',
    ].join(':');

    return {
        user: uFp,
        prevAssistant: prevAsstFp,
        snapshot: gmFp,
        mvu: mvuFp,
        worldbook: wbFp,
        extraWorldbooks: extraWbFp,
        card: cardFp,
        persona: personaFp,
        readerNote: noteFp,
        meta: metaFp,
    };
}

export function computeArchitectContextFingerprint(params = {}) {
    const parts = computeArchitectContextParts(params);
    return computeMessageFingerprint([
        parts.user,
        parts.prevAssistant,
        parts.snapshot,
        parts.mvu,
        parts.worldbook,
        parts.extraWorldbooks,
        parts.card,
        parts.persona,
        parts.readerNote,
        parts.meta,
    ].join('|'));
}

function findOpeningUserMessage(chat = [], {
    applyStRegex = true,
    regexEngine = undefined,
    settings = {},
} = {}) {
    if (!Array.isArray(chat) || chat.length === 0) return null;
    const useRegex = applyStRegex !== undefined ? Boolean(applyStRegex) : settings.applyStRegex !== false;
    const resolvedRegexEngine = regexEngine !== undefined
        ? regexEngine
        : (useRegex ? getCachedStRegexEngine() : null);
    for (let i = chat.length - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_system) continue;
        if (msg.is_user) {
            const raw = String(msg.mes ?? '').trim();
            if (!raw) continue;
            return {
                floorIndex: i,
                rawText: raw,
                cleanedText: cleanMessageProse(raw, { isUser: true, applyStRegex: useRegex, regexEngine: resolvedRegexEngine, settings }) || raw,
                fingerprint: computeMessageFingerprint(raw),
            };
        }
        // Skip empty/interrupted assistant stubs; stop once a real assistant body past floor 0 is hit.
        if (String(msg.mes ?? '').trim()) {
            if (i > 0) return null;
        }
    }
    return null;
}

export function buildWorldbookScanText({
    chat = [],
    upToFloorExclusive = null,
    scanDepth = 0,
    historyScanText = '',
    cleanedByFloor = null,
    cardSummary = '',
    personaSummary = '',
    userImpulse = '',
    applyStRegex = false,
    regexEngine = null,
    settings = {},
} = {}) {
    const depth = Math.max(0, Math.floor(Number(scanDepth) || 0));
    let chatPart = historyScanText;
    if (depth > 0 && Array.isArray(chat) && chat.length > 0) {
        const endExclusive = Number.isInteger(upToFloorExclusive)
            ? Math.min(chat.length, Math.max(0, upToFloorExclusive))
            : chat.length;
        const start = Math.max(0, endExclusive - depth);
        const recentParts = [];
        for (let i = start; i < endExclusive; i++) {
            const msg = chat[i];
            if (!msg || msg.is_system) continue;
            const cached = cleanedByFloor && typeof cleanedByFloor === 'object' ? cleanedByFloor[i] : undefined;
            const cleaned = typeof cached === 'string'
                ? cached
                : cleanMessageProse(msg.mes, {
                    isUser: Boolean(msg.is_user),
                    applyStRegex,
                    regexEngine,
                    settings,
                });
            if (cleaned) recentParts.push(cleaned);
        }
        chatPart = recentParts.join('\n\n');
    }
    return [cardSummary, personaSummary, chatPart, userImpulse].filter(Boolean).join('\n');
}

export async function buildDirectorContextBundle(ctx, {
    settings = {},
    previousSnapshot = null,
    targetFloorIndex = -1,
    mode = 'auto',
    includeFirstTurnUser = false,
    draftUserInput = '',
    readerFeedbackXml = '',
    bookScaleHeader = '',
    loadWorldInfoFn = null,
    regexEngine = undefined,
    ejsApi = null,
    isInPlace = false,
} = {}) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const upToFloorExclusive = targetFloorIndex >= 0 ? targetFloorIndex + 1 : chat.length;
    const historyTurns = Math.max(1, Math.min(50, Number(settings.historyTurns) || 10));
    const useRegex = settings.applyStRegex !== false;
    const resolvedRegexEngine = regexEngine !== undefined
        ? regexEngine
        : (useRegex ? await loadStRegexEngine() : null);

    const bookTelemetry = computeCumulativeBookTelemetry(chat, {
        beforeFloorIndex: upToFloorExclusive,
        skipFirstMessage: settings.skipFirstMessage !== false,
        settings,
        bookScaleHeader,
        applyStRegex: useRegex,
        regexEngine: resolvedRegexEngine,
    });
    const targetWordRange = resolveTargetWordRange(ctx, settings);
    const proseVoiceTelemetry = computeProseVoiceTelemetry(chat, {
        beforeFloorIndex: upToFloorExclusive,
        skipFirstMessage: settings.skipFirstMessage !== false,
        settings,
        targetWordRange,
        applyStRegex: useRegex,
        regexEngine: resolvedRegexEngine,
    });
    const openingPhaseChars = Number(bookTelemetry?.totalPureProseChars) || 0;
    const openingThreshold = Math.max(0, Number(settings.openingPhaseMaxChars ?? DEFAULT_OPENING_PHASE_CHARS));
    const openingPhase = openingThreshold > 0 && openingPhaseChars < openingThreshold;

    const history = extractRecentChatHistory(chat, {
        historyTurns,
        maxFloorChars: 0,
        maxTotalHistoryChars: 0,
        upToFloorExclusive,
        applyStRegex: useRegex,
        regexEngine: resolvedRegexEngine,
        settings,
    });
    const extMemory = composeExternalMemorySummary({
        enabledBbs: Boolean(settings.compatIncludeBbs),
        enabledLwb: Boolean(settings.compatIncludeLwb),
        enabledYzm: settings.compatYzmShield !== false,
        chatMetadata: ctx?.chatMetadata || null,
    });
    if (extMemory) {
        history.text = history.text ? `${extMemory}\n\n${history.text}` : extMemory;
        history.totalChars = history.text.length;
    }

    const cardSummary = settings.includeCard !== false ? extractCharacterCardSummary(ctx, { settings }) : '';
    const personaSummary = settings.includePersona !== false ? extractUserPersonaSummary(ctx, { settings }) : '';
    const mvuMaxChars = Number(settings.mvuSummaryMaxChars ?? DEFAULT_MVU_SUMMARY_MAX_CHARS);
    const mvuSummary = settings.includeMvu !== false ? extractCompactMvuSummary(chat, { upToFloorExclusive, maxChars: mvuMaxChars }) : '';

    let worldbookBundle = {
        bookNames: [], text: '', blueCount: 0, greenCount: 0,
        skippedDisabled: 0, skippedMvu: 0, skippedDynamic: 0, skippedDecorator: 0, skippedCode: 0,
        ejsCompiledCount: 0, ejsSkippedMutatingCount: 0, ejsFailedCount: 0, totalChars: 0, topEntries: [],
    };
    const includeBoundWb = settings.includeCharacterWorldbook !== false;
    const extraWbNames = Array.isArray(settings.extraWorldbookNames) ? settings.extraWorldbookNames : [];
    const firstTurnUser = (mode === 'genesis' && includeFirstTurnUser)
        ? findOpeningUserMessage(chat, {
            applyStRegex: useRegex,
            regexEngine: resolvedRegexEngine,
            settings,
        })
        : null;
    const cleanDraftInput = (mode === 'genesis' && includeFirstTurnUser && !firstTurnUser)
        ? String(draftUserInput || '').trim()
        : '';
    const userImpulse = firstTurnUser
        ? (firstTurnUser.cleanedText
            || (firstTurnUser.rawText ? (cleanMessageProse(firstTurnUser.rawText, { isUser: true, applyStRegex: useRegex, regexEngine: resolvedRegexEngine, settings }) || firstTurnUser.rawText) : ''))
        : (cleanDraftInput
            ? (cleanMessageProse(cleanDraftInput, { isUser: true, applyStRegex: useRegex, regexEngine: resolvedRegexEngine, settings }) || cleanDraftInput)
            : '');
    if (includeBoundWb || extraWbNames.length > 0) {
        const scanText = buildWorldbookScanText({
            chat,
            upToFloorExclusive,
            scanDepth: settings.worldInfoScanDepth,
            historyScanText: history.scanText,
            cleanedByFloor: history.cleanedByFloor,
            cardSummary,
            personaSummary,
            userImpulse,
            applyStRegex: useRegex,
            regexEngine: resolvedRegexEngine,
            settings,
        });
        worldbookBundle = await loadCharacterWorldbookBundle(ctx, {
            scanText,
            budgetChars: Number(settings.worldInfoBudgetChars ?? DEFAULT_WORLD_INFO_BUDGET_CHARS),
            renderEjs: settings.wiRenderEjs !== false,
            skipMvuUpdateEntries: settings.skipMvuUpdateEntries !== false,
            includeCharacterBound: includeBoundWb,
            extraWorldbookNames: extraWbNames,
            loadWorldInfoFn,
            ejsApi,
            contextEnd: -1 - Number(Boolean(isInPlace)),
        });
    }

    return {
        mode,
        targetFloorIndex,
        userImpulse,
        firstTurnUserFloor: firstTurnUser ? firstTurnUser.floorIndex : null,
        bookTelemetry,
        proseVoiceTelemetry,
        openingPhase,
        openingPhaseChars,
        history,
        cardSummary,
        personaSummary,
        mvuSummary,
        worldbookBundle,
        readerFeedbackXml: String(readerFeedbackXml || '').trim(),
        stats: {
            historyFloors: history.includedFloors.length,
            assistantFloors: history.assistantFloors,
            historyChars: history.totalChars,
            blueCount: worldbookBundle.blueCount,
            greenCount: worldbookBundle.greenCount,
            worldbookChars: worldbookBundle.totalChars,
            skippedMvu: worldbookBundle.skippedMvu,
            skippedDynamic: worldbookBundle.skippedDynamic,
            skippedDecorator: worldbookBundle.skippedDecorator,
            skippedDisabled: worldbookBundle.skippedDisabled,
            skippedCode: worldbookBundle.skippedCode,
            ejsCompiledCount: worldbookBundle.ejsCompiledCount,
            regexActive: Boolean(useRegex && resolvedRegexEngine),
            personaChars: personaSummary.length,
            mvuChars: mvuSummary.length,
        },
        previousDirectorText: previousSnapshot?.directorText || '',
        previousMeta: previousSnapshot ? {
            floorIndex: previousSnapshot.floorIndex,
            swipeId: previousSnapshot.swipeId,
            verdict: previousSnapshot.verdict,
            appealScore: previousSnapshot.appealScore,
        } : null,
    };
}

export async function buildArchitectContextBundle(ctx, {
    settings = {},
    activeSnapshot = null,
    redAlertXml = '',
    readerFeedbackXml = '',
    bookScaleHeader = '',
    userTurn = null,
    beforeFloorIndex = null,
    loadWorldInfoFn = null,
    regexEngine = undefined,
    ejsApi = null,
    isInPlace = false,
} = {}) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const historyTurns = Math.max(1, Math.min(20, Number(settings.architectHistoryTurns) || Math.min(Number(settings.historyTurns) || 10, 8)));
    const useRegex = settings.applyStRegex !== false;
    const resolvedRegexEngine = regexEngine !== undefined
        ? regexEngine
        : (useRegex ? await loadStRegexEngine() : null);
    const resolvedTurn = userTurn || findTurnUserMessageBefore(chat, beforeFloorIndex, {
        applyStRegex: useRegex,
        regexEngine: resolvedRegexEngine,
        settings,
    });
    const upToFloorExclusive = resolvedTurn ? resolvedTurn.floorIndex : (Number.isInteger(beforeFloorIndex) ? beforeFloorIndex : chat.length);

    const bookTelemetry = computeCumulativeBookTelemetry(chat, {
        beforeFloorIndex: upToFloorExclusive,
        skipFirstMessage: settings.skipFirstMessage !== false,
        settings,
        bookScaleHeader,
        applyStRegex: useRegex,
        regexEngine: resolvedRegexEngine,
    });
    const targetWordRange = resolveTargetWordRange(ctx, settings);
    const proseVoiceTelemetry = computeProseVoiceTelemetry(chat, {
        beforeFloorIndex: upToFloorExclusive,
        skipFirstMessage: settings.skipFirstMessage !== false,
        settings,
        targetWordRange,
        applyStRegex: useRegex,
        regexEngine: resolvedRegexEngine,
    });
    const openingPhaseChars = Number(bookTelemetry?.totalPureProseChars) || 0;
    const openingThreshold = Math.max(0, Number(settings.openingPhaseMaxChars ?? DEFAULT_OPENING_PHASE_CHARS));
    const openingPhase = openingThreshold > 0 && openingPhaseChars < openingThreshold;

    const history = extractRecentChatHistory(chat, {
        historyTurns,
        maxFloorChars: 0,
        maxTotalHistoryChars: 0,
        upToFloorExclusive,
        applyStRegex: useRegex,
        regexEngine: resolvedRegexEngine,
        settings,
    });
    const extMemory = composeExternalMemorySummary({
        enabledBbs: Boolean(settings.compatIncludeBbs),
        enabledLwb: Boolean(settings.compatIncludeLwb),
        enabledYzm: settings.compatYzmShield !== false,
        chatMetadata: ctx?.chatMetadata || null,
    });
    if (extMemory) {
        history.text = history.text ? `${extMemory}\n\n${history.text}` : extMemory;
        history.totalChars = history.text.length;
    }

    const cardSummary = settings.includeCard !== false ? extractCharacterCardSummary(ctx, { settings }) : '';
    const personaSummary = settings.includePersona !== false ? extractUserPersonaSummary(ctx, { settings }) : '';
    const mvuMaxChars = Number(settings.mvuSummaryMaxChars ?? DEFAULT_MVU_SUMMARY_MAX_CHARS);
    const mvuSummary = settings.includeMvu !== false ? extractCompactMvuSummary(chat, { upToFloorExclusive, maxChars: mvuMaxChars }) : '';
    const userImpulse = resolvedTurn?.cleanedText
        || (resolvedTurn?.rawText ? (cleanMessageProse(resolvedTurn.rawText, { isUser: true, applyStRegex: useRegex, regexEngine: resolvedRegexEngine, settings }) || resolvedTurn.rawText) : '');

    let worldbookBundle = {
        bookNames: [], text: '', blueCount: 0, greenCount: 0,
        skippedDisabled: 0, skippedMvu: 0, skippedDynamic: 0, skippedDecorator: 0, skippedCode: 0,
        ejsCompiledCount: 0, ejsSkippedMutatingCount: 0, ejsFailedCount: 0, totalChars: 0, topEntries: [],
    };
    const includeBoundWb = settings.includeCharacterWorldbook !== false;
    const extraWbNames = Array.isArray(settings.extraWorldbookNames) ? settings.extraWorldbookNames : [];
    if (includeBoundWb || extraWbNames.length > 0) {
        const scanText = buildWorldbookScanText({
            chat,
            upToFloorExclusive,
            scanDepth: settings.worldInfoScanDepth,
            historyScanText: history.scanText,
            cleanedByFloor: history.cleanedByFloor,
            cardSummary,
            personaSummary,
            userImpulse,
            applyStRegex: useRegex,
            regexEngine: resolvedRegexEngine,
            settings,
        });
        worldbookBundle = await loadCharacterWorldbookBundle(ctx, {
            scanText,
            budgetChars: Number(settings.worldInfoBudgetChars ?? DEFAULT_WORLD_INFO_BUDGET_CHARS),
            renderEjs: settings.wiRenderEjs !== false,
            skipMvuUpdateEntries: settings.skipMvuUpdateEntries !== false,
            includeCharacterBound: includeBoundWb,
            extraWorldbookNames: extraWbNames,
            loadWorldInfoFn,
            ejsApi,
            contextEnd: -1 - Number(Boolean(isInPlace)),
        });
    }

    return {
        userTurn: resolvedTurn,
        userImpulse,
        targetWordRange,
        bookTelemetry,
        proseVoiceTelemetry,
        openingPhase,
        openingPhaseChars,
        redAlertXml: String(redAlertXml || '').trim(),
        readerFeedbackXml: String(readerFeedbackXml || '').trim(),
        macroDirectorText: activeSnapshot?.directorText || '',
        macroMeta: activeSnapshot ? {
            floorIndex: activeSnapshot.floorIndex,
            swipeId: activeSnapshot.swipeId,
            verdict: activeSnapshot.verdict,
            appealScore: activeSnapshot.appealScore,
            dropoffRisk: activeSnapshot.dropoffRisk,
        } : null,
        history,
        cardSummary,
        personaSummary,
        mvuSummary,
        worldbookBundle,
        stats: {
            historyFloors: history.includedFloors.length,
            assistantFloors: history.assistantFloors,
            historyChars: history.totalChars,
            blueCount: worldbookBundle.blueCount,
            greenCount: worldbookBundle.greenCount,
            worldbookChars: worldbookBundle.totalChars,
            skippedDynamic: worldbookBundle.skippedDynamic,
            skippedDecorator: worldbookBundle.skippedDecorator,
            personaChars: personaSummary.length,
            cardChars: cardSummary.length,
            mvuChars: mvuSummary.length,
            targetWordLabel: targetWordRange.label,
        },
    };
}
