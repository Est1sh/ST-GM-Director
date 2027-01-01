/**
 * Manual-only, parallelizable large-worldbook indexer with:
 * - Generic full enabled green-light scanning across all bound worldbooks
 * - Zero single-card prefix hardcoding; universal EJS/code stripping
 * - High batch sizes (default 80K, configurable up to 600K chars for RPD saving)
 * - Fault-tolerant compact single-line TSV output protocol (+ legacy JSON fallback)
 * - Per-batch status ledger and missing-ID reconciliation for targeted rescan
 * - 8 generic semantic kinds + local keys/region linkage
 * - Two-tier prompt integration: Stage A remote atlas + quote/region recall +
 *   on-demand detail expansion by book::id pointer (no duplicate raw storage)
 *
 * NEVER runs automatically — indexing executes only on explicit user button click,
 * and every prompt-injection channel defaults to OFF for strict Token control.
 */

import { isMvuUpdateEntry, isNonNarrativeCodeEntry, isRuntimeDynamicEntry } from './worldbook-reader.js';

export const WB_INDEX_SCHEMA = 2;
export const WB_INDEX_BATCH_CHARS = 80000;
export const WB_INDEX_BATCH_CHARS_MIN = 10000;
export const WB_INDEX_BATCH_CHARS_MAX = 600000;
export const WB_INDEX_DEFAULT_ENTRY_CAP = 6000;
export const WB_INDEX_DEFAULT_CONCURRENCY = 2;
export const WB_INDEX_MAX_CONCURRENCY = 6;
export const WB_INDEX_DEFAULT_ATLAS_MAX_CHARS = 12000;
export const WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS = 5;
export const WB_INDEX_DEFAULT_DETAIL_MAX_CHARS = 8000;

export const WB_INDEX_KINDS = Object.freeze([
    'location',
    'character',
    'faction',
    'event',
    'rule',
    'ecology',
    'item',
    'misc',
]);

export const WB_INDEX_KIND_LABELS = Object.freeze({
    location: '地名/区域',
    character: '角色/NPC',
    faction: '势力/组织',
    event: '事件/任务',
    rule: '世界规则',
    ecology: '生物/生态',
    item: '材料/物品',
    misc: '其他',
});

export const WB_INDEX_DEFAULT_ATLAS_KINDS = Object.freeze([
    'location',
    'character',
    'faction',
    'event',
]);

const KIND_SET = new Set(WB_INDEX_KINDS);
const KIND_ALIASES = Object.freeze({
    loc: 'location',
    place: 'location',
    geo: 'location',
    area: 'location',
    region: 'location',
    char: 'character',
    npc: 'character',
    person: 'character',
    org: 'faction',
    group: 'faction',
    nation: 'faction',
    story: 'event',
    quest: 'event',
    history: 'event',
    law: 'rule',
    system: 'rule',
    lore: 'rule',
    world: 'rule',
    monster: 'ecology',
    creature: 'ecology',
    race: 'ecology',
    species: 'ecology',
    weather: 'ecology',
    phenomenon: 'ecology',
    calamity: 'ecology',
    material: 'item',
    plant: 'item',
    equipment: 'item',
    gear: 'item',
    artifact: 'item',
    item_lore: 'item',
    other: 'misc',
});

const KIND_ORDER = new Map(WB_INDEX_KINDS.map((k, idx) => [k, idx]));

function normalizeText(raw) {
    return String(raw || '').replace(/\r\n/g, '\n').trim();
}

export function normalizeWbIndexKind(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (KIND_SET.has(clean)) return clean;
    if (KIND_ALIASES[clean]) return KIND_ALIASES[clean];
    return 'misc';
}

export function wbItemKey(item) {
    const book = String(item?.book || '').trim();
    const id = String(item?.id ?? '').trim();
    return book ? `${book}::${id}` : id;
}

/**
 * Universally strips template code / styling / HTML comments before batching
 * so EJS-heavy worldbooks don't burn Tokens summarizing code plumbing.
 */
export function cleanIndexableContent(raw, { stripEjs = true } = {}) {
    let out = String(raw ?? '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '');
    if (stripEjs) {
        out = out.replace(/<%[\s\S]*?%>/g, '');
    }
    return out
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function normalizeKeysList(raw) {
    const arr = Array.isArray(raw)
        ? raw
        : (typeof raw === 'string' ? raw.split(/[,，]/) : []);
    return arr.map(k => String(k || '').trim()).filter(Boolean).slice(0, 12);
}

/**
 * Generic planner over raw worldbook entries (supports single or multi-book input).
 * By default scans ALL enabled green-light entries (skipping blue constant entries,
 * disabled entries, [mvu_update] rules, and pure CSS/JS code blocks).
 */
export function planWorldbookIndexBatches(entries = [], {
    batchChars = WB_INDEX_BATCH_CHARS,
    maxEntriesPerBatch = 0,
    includeDisabled = false,
    includeBlue = false,
    maxEntryChars = WB_INDEX_DEFAULT_ENTRY_CAP,
    bookName = '',
    stripEjs = true,
} = {}) {
    const cap = Math.max(WB_INDEX_BATCH_CHARS_MIN, Math.min(WB_INDEX_BATCH_CHARS_MAX, Math.floor(Number(batchChars) || WB_INDEX_BATCH_CHARS)));
    const entryLimit = Math.max(0, Math.floor(Number(maxEntriesPerBatch) || 0));
    const singleCap = Math.max(500, Math.floor(Number(maxEntryChars) || WB_INDEX_DEFAULT_ENTRY_CAP));
    const cleaned = [];
    const stats = {
        scannedRaw: 0,
        skippedDisabled: 0,
        skippedBlue: 0,
        skippedMvu: 0,
        skippedDynamic: 0,
        skippedCode: 0,
        skippedEmpty: 0,
        rawChars: 0,
        cleanedChars: 0,
    };

    const list = Array.isArray(entries) ? entries : [];
    for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || typeof e !== 'object') continue;
        stats.scannedRaw++;
        if (!includeDisabled && e.disable === true) {
            stats.skippedDisabled++;
            continue;
        }
        if (!includeBlue && e.constant === true) {
            stats.skippedBlue++;
            continue;
        }
        if (isMvuUpdateEntry(e)) {
            stats.skippedMvu++;
            continue;
        }
        if (isRuntimeDynamicEntry(e)) {
            stats.skippedDynamic++;
            continue;
        }
        if (isNonNarrativeCodeEntry(e)) {
            stats.skippedCode++;
            continue;
        }
        const rawStr = normalizeText(e.content);
        stats.rawChars += rawStr.length;
        const stripped = cleanIndexableContent(rawStr, { stripEjs });
        if (!stripped || stripped.length < 15) {
            stats.skippedEmpty++;
            continue;
        }
        const content = stripped.slice(0, singleCap);
        stats.cleanedChars += content.length;
        const rawId = e.uid ?? e.id ?? i;
        const title = String(e.comment || e.title || e.name || `条目-${rawId}`).trim();
        const book = String(e._bookName || e.book || bookName || '').trim();
        const keys = normalizeKeysList(Array.isArray(e.key) ? e.key : (Array.isArray(e.keys) ? e.keys : e.key));
        const id = book ? `${book}::${rawId}` : String(rawId);
        cleaned.push({
            id,
            rawId: String(rawId),
            book,
            title,
            keys,
            content,
            disabled: Boolean(e.disable),
            constant: Boolean(e.constant),
        });
    }

    const batches = [];
    let current = [];
    let chars = 0;
    for (const item of cleaned) {
        const cost = item.id.length + item.title.length + item.content.length + 80;
        const hitCharCap = current.length > 0 && chars + cost > cap;
        const hitCountCap = entryLimit > 0 && current.length >= entryLimit;
        if (hitCharCap || hitCountCap) {
            batches.push(current);
            current = [];
            chars = 0;
        }
        current.push(item);
        chars += cost;
    }
    if (current.length > 0) batches.push(current);
    return { batches, totalEntries: cleaned.length, entries: cleaned, stats };
}

/**
 * Self-contained independent batch prompt (no priorSummary dependency so batches
 * can run in parallel). Requests ultra-compact single-line pipe-delimited output
 * to cut output Tokens ~50-60% and remain fault-tolerant per line.
 */
export function buildWorldbookIndexBatchMessages(batch = [], { batchIndex = 0, totalBatches = 1 } = {}) {
    const systemPrompt = [
        '你是通用世界书设定索引员。请把下方每个输入条目逐条压缩成 1 行极简索引记录，不得遗漏、合并、扩写或编造。',
        '严格使用单行竖线分隔格式输出（每条恰好 1 行，共 8 列；不要输出 JSON、表头、编号或 Markdown 代码围栏）：',
        'id|kind|region|title|timeHint|prereq|characters|summary',
        '各列规则：',
        '- id：必须原样照抄输入方括号中的短编号（如 b1、b2，不要改成书名或长 ID）',
        '- kind：只能从 8 个通用类别选一：location(地名/城市/区域/建筑/遗迹) / character(角色/NPC/人物) / faction(国家/势力/组织/教派/家族) / event(历史事件/任务/危机/传闻) / rule(世界法则/体系/制度/禁忌) / ecology(魔物/种族/生物/天气/现象/灾厄) / item(材料/植物/装备/道具/特产) / misc(其他)',
        '- region：所属地区或势力（1 个极短词，无则留空）',
        '- title：条目标题（只写核心名，去掉多余方括号分类标签；禁竖线与换行）',
        '- timeHint：时间/卷次/阶段提示（无则留空）',
        '- prereq：触发前置或关联条件（无则留空）',
        '- characters：关联角色名，多个用逗号分隔（无则留空）',
        '- summary：1 句不超过 45 字的核心事实锚点（精炼，禁竖线与换行）',
    ].join('\n');

    const body = batch.map((e, idx) => {
        const shortId = `b${idx + 1}`;
        const keyLine = Array.isArray(e.keys) && e.keys.length > 0 ? `\n关键词：${e.keys.join(', ')}` : '';
        return `[id=${shortId}${e.disabled ? ' disabled' : ''}] 标题：${e.title}${keyLine}\n内容：\n${e.content}`;
    }).join('\n\n---\n\n');

    const userPrompt = [
        `【当前独立批次】：第 ${batchIndex + 1} / ${totalBatches} 批（共 ${batch.length} 条，请务必逐条输出全部 ${batch.length} 行）`,
        body,
    ].join('\n\n');

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
    ];
}

function splitCharactersField(raw) {
    return String(raw || '')
        .split(/[,，、;；]+/)
        .map(c => c.trim())
        .filter(Boolean)
        .slice(0, 8);
}

function parseLegacyJsonItems(raw) {
    const s = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start < 0 || end <= start) return [];
    let parsed = null;
    try { parsed = JSON.parse(s.slice(start, end + 1)); } catch { return []; }
    const list = Array.isArray(parsed?.items) ? parsed.items : [];
    return list
        .filter(item => item && typeof item === 'object' && String(item.summary || '').trim())
        .map(item => ({
            id: String(item.id || '').trim().slice(0, 120),
            rawId: String(item.rawId || '').trim().slice(0, 40),
            book: String(item.book || '').trim().slice(0, 120),
            title: String(item.title || '').trim().slice(0, 100),
            kind: normalizeWbIndexKind(item.kind),
            region: String(item.region || '').trim().slice(0, 60),
            timeHint: String(item.timeHint || '').trim().slice(0, 60),
            prereq: String(item.prereq || '').trim().slice(0, 120),
            characters: Array.isArray(item.characters)
                ? item.characters.map(c => String(c || '').trim()).filter(Boolean).slice(0, 8)
                : splitCharactersField(item.characters),
            keys: normalizeKeysList(item.keys),
            summary: String(item.summary || '').trim().slice(0, 140),
        }));
}

function enrichWithBatchMetadata(items, batchEntries = []) {
    if (!Array.isArray(batchEntries) || batchEntries.length === 0) return items;
    const byId = new Map();
    const byShortId = new Map();
    const byRawId = new Map();
    for (let idx = 0; idx < batchEntries.length; idx++) {
        const e = batchEntries[idx];
        if (!e || typeof e !== 'object') continue;
        byId.set(String(e.id), e);
        byShortId.set(`b${idx + 1}`, e);
        if (e.rawId !== undefined && !byRawId.has(String(e.rawId))) {
            byRawId.set(String(e.rawId), e);
        }
    }
    const dedup = new Map();
    for (const it of items) {
        const cleanId = String(it.id || '').replace(/^\[?id\s*=\s*/i, '').replace(/\]$/, '').trim();
        const src = byShortId.get(cleanId.toLowerCase()) || byId.get(cleanId) || byRawId.get(cleanId) || null;
        const resolved = {
            id: src ? String(src.rawId ?? src.id) : (it.rawId || cleanId),
            keyId: src ? String(src.id) : wbItemKey(it),
            book: src ? String(src.book || '') : String(it.book || ''),
            title: String(it.title || src?.title || '').trim().slice(0, 100),
            kind: normalizeWbIndexKind(it.kind),
            region: String(it.region || '').trim().slice(0, 60),
            timeHint: String(it.timeHint || '').trim().slice(0, 60),
            prereq: String(it.prereq || '').trim().slice(0, 120),
            characters: Array.isArray(it.characters) ? it.characters.slice(0, 8) : [],
            keys: src && Array.isArray(src.keys) && src.keys.length > 0 ? src.keys.slice(0, 12) : normalizeKeysList(it.keys),
            summary: String(it.summary || '').trim().slice(0, 140),
        };
        if (!resolved.summary && !resolved.title) continue;
        dedup.set(resolved.keyId, resolved);
    }
    return Array.from(dedup.values());
}

/**
 * Fault-tolerant parser: handles compact single-line pipe format (primary) and
 * legacy JSON format (fallback). Invalid single lines are skipped instead of
 * discarding the entire batch.
 */
export function parseWorldbookIndexBatchResponse(raw = '', batchEntries = []) {
    const cleaned = String(raw || '')
        .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '')
        .replace(/^\s*```[a-z]*\s*\n?/gim, '')
        .replace(/\n?\s*```\s*$/gim, '')
        .replace(/\r\n/g, '\n')
        .trim();
    if (!cleaned) return [];

    const pipeItems = [];
    const lines = cleaned.split('\n');
    for (const rawLine of lines) {
        const line = rawLine.trim().replace(/^[-*]\s+/, '').trim();
        if (!line || !line.includes('|')) continue;
        if (/^id\s*\|\s*kind\s*\|/i.test(line)) continue;
        if (/^[-|:\s]+$/.test(line)) continue;
        const parts = line.split('|');
        if (parts.length < 7) continue;
        let id = '';
        let kind = '';
        let region = '';
        let title = '';
        let timeHint = '';
        let prereq = '';
        let characters = '';
        let summary = '';
        if (parts.length >= 8) {
            [id, kind, region, title, timeHint, prereq, characters] = parts.slice(0, 7);
            summary = parts.slice(7).join('｜');
        } else {
            // Tolerate older 7-column layout: id|kind|title|timeHint|prereq|characters|summary
            [id, kind, title, timeHint, prereq, characters, summary] = parts;
        }
        id = String(id || '').replace(/^\[?id\s*=\s*/i, '').replace(/\]$/, '').trim();
        summary = String(summary || '').trim();
        title = String(title || '').trim();
        if (!id || (!summary && !title)) continue;
        pipeItems.push({
            id: id.slice(0, 120),
            kind: normalizeWbIndexKind(kind),
            region: String(region || '').trim().slice(0, 60),
            title: title.slice(0, 100),
            timeHint: String(timeHint || '').trim().slice(0, 60),
            prereq: String(prereq || '').trim().slice(0, 120),
            characters: splitCharactersField(characters),
            keys: [],
            summary: summary.slice(0, 140),
        });
    }

    if (pipeItems.length > 0) {
        return enrichWithBatchMetadata(pipeItems, batchEntries);
    }

    const jsonItems = parseLegacyJsonItems(cleaned);
    if (jsonItems.length > 0) {
        return enrichWithBatchMetadata(jsonItems, batchEntries);
    }
    return [];
}

/**
 * Reconciles expected input IDs against parsed output items so silent omissions
 * are surfaced and can be targeted in a single rescan batch.
 */
export function reconcileBatchMissingIds(batchEntries = [], parsedItems = []) {
    const gotFull = new Set();
    const gotRaw = new Set();
    for (const it of (Array.isArray(parsedItems) ? parsedItems : [])) {
        if (!it) continue;
        if (it.keyId) gotFull.add(String(it.keyId));
        const composite = wbItemKey(it);
        if (composite) gotFull.add(composite);
        if (it.id !== undefined) {
            const s = String(it.id);
            if (s.includes('::')) gotFull.add(s);
            else gotRaw.add(s);
        }
    }
    const missingIds = [];
    for (const e of (Array.isArray(batchEntries) ? batchEntries : [])) {
        if (!e) continue;
        const fullKey = String(e.id);
        const rawKey = e.rawId !== undefined ? String(e.rawId) : fullKey;
        const isScoped = fullKey.includes('::');
        const matched = gotFull.has(fullKey) || (!isScoped && gotRaw.has(rawKey));
        if (!matched) {
            missingIds.push(fullKey);
        }
    }
    const expectedCount = Array.isArray(batchEntries) ? batchEntries.length : 0;
    return {
        expectedCount,
        receivedCount: Math.max(0, expectedCount - missingIds.length),
        missingIds,
    };
}

/**
 * Merges newly parsed items into existing catalog without duplicate keys or
 * artificial 600-item truncation.
 */
export function mergeWbIndexItems(existingItems = [], newItems = []) {
    const map = new Map();
    for (const it of (Array.isArray(existingItems) ? existingItems : [])) {
        if (!it || typeof it !== 'object') continue;
        const k = String(it.keyId || wbItemKey(it));
        if (!k) continue;
        map.set(k, { ...it, keyId: k, kind: normalizeWbIndexKind(it.kind) });
    }
    for (const it of (Array.isArray(newItems) ? newItems : [])) {
        if (!it || typeof it !== 'object') continue;
        const k = String(it.keyId || wbItemKey(it));
        if (!k) continue;
        map.set(k, { ...it, keyId: k, kind: normalizeWbIndexKind(it.kind) });
    }
    return Array.from(map.values()).sort((a, b) => {
        const ka = KIND_ORDER.get(a.kind) ?? 99;
        const kb = KIND_ORDER.get(b.kind) ?? 99;
        if (ka !== kb) return ka - kb;
        return String(a.title || a.id).localeCompare(String(b.title || b.id), 'zh-Hans-CN');
    });
}

/**
 * Context-aware recall across title, stored keywords, region, characters,
 * timeHint, and prerequisite tokens.
 */
export function selectRelevantIndexedEntries(wbIndex, {
    recentProse = '',
    userInput = '',
    directorText = '',
    storyTimeLabel = '',
    limit = 15,
} = {}) {
    const items = Array.isArray(wbIndex?.items) ? wbIndex.items : [];
    if (items.length === 0) return [];
    const haystack = `${String(storyTimeLabel || '')}\n${String(userInput || '')}\n${String(directorText || '')}\n${String(recentProse || '')}`;
    const scored = [];
    for (const item of items) {
        let score = 0;
        if (item.title && item.title.length >= 2 && haystack.includes(item.title)) score += 4;
        for (const kw of (item.keys || [])) {
            if (kw.length >= 2 && haystack.includes(kw)) {
                score += 3;
                break;
            }
        }
        if (item.region && item.region.length >= 2 && haystack.includes(item.region)) score += 2;
        for (const ch of (item.characters || [])) {
            if (ch.length >= 2 && haystack.includes(ch)) score += 3;
        }
        if (item.timeHint && storyTimeLabel && item.timeHint.includes(storyTimeLabel.slice(0, 4))) score += 2;
        if (item.prereq) {
            const tokens = item.prereq.split(/[，,、;；\s/]+/).filter(t => t.length >= 2);
            const matched = tokens.filter(t => haystack.includes(t)).length;
            if (matched > 0) score += Math.min(4, matched * 2);
            else if (item.kind === 'event' && tokens.length >= 2) score -= 2;
        }
        if (score > 0) scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score);
    const maxItems = Math.max(1, Math.min(40, Math.floor(Number(limit) || 15)));
    return scored.slice(0, maxItems).map(x => x.item);
}

export function formatWorldbookIndexRecallXml(items = []) {
    if (!Array.isArray(items) || items.length === 0) return '';
    const lines = items.map(it => {
        const meta = [
            WB_INDEX_KIND_LABELS[it.kind] || it.kind,
            it.region ? `属地:${it.region}` : '',
            it.timeHint ? `时间:${it.timeHint}` : '',
            it.prereq ? `前置:${it.prereq}` : '',
        ].filter(Boolean).join(' · ');
        const idTag = it.keyId || wbItemKey(it);
        return `- [${idTag}] ${it.title || it.id}（${meta}）${it.summary}`;
    });
    return `<worldbook_index_recall>\n以下为从世界书索引中按当前进度/地区/关键词召回的相关条目（仅供因果一致性参考，勿强行塞进本轮）：\n${lines.join('\n')}\n</worldbook_index_recall>`;
}

function compactAtlasTitle(rawTitle = '', region = '') {
    const t = String(rawTitle || '').trim();
    if (!t) return '';
    const bracketMatches = [];
    const rest = t.replace(/^((?:\[[^\]]+\])+)\s*/, (_m, prefix) => {
        const parts = prefix.match(/\[([^\]]+)\]/g) || [];
        for (const p of parts) {
            bracketMatches.push(p.slice(1, -1).trim());
        }
        return '';
    }).trim();
    if (!rest) return t;
    const genericTail = rest.length <= 4 && bracketMatches.length > 0;
    if (genericTail) {
        const lastTag = bracketMatches[bracketMatches.length - 1];
        if (lastTag && lastTag !== region && !rest.includes(lastTag)) {
            return `${lastTag}·${rest}`;
        }
    }
    return rest;
}

function getDefaultBookName(items = []) {
    const counts = new Map();
    for (const it of items) {
        const b = String(it?.book || '').trim();
        if (!b) continue;
        counts.set(b, (counts.get(b) || 0) + 1);
    }
    let best = '';
    let max = 0;
    for (const [b, c] of counts.entries()) {
        if (c > max) { best = b; max = c; }
    }
    return best;
}

function formatAtlasDisplayId(it, defaultBook) {
    const full = String(it.keyId || wbItemKey(it));
    const book = String(it.book || '').trim();
    if (defaultBook && book === defaultBook && it.id !== undefined && String(it.id) !== '') {
        return String(it.id);
    }
    return full;
}

function pickNewKeywords(keys, existingText, limit = 3) {
    if (!Array.isArray(keys) || keys.length === 0) return [];
    const hay = String(existingText || '');
    const picked = [];
    for (const kw of keys) {
        const clean = String(kw || '').trim();
        if (!clean || clean.length < 2) continue;
        if (hay.includes(clean)) continue;
        picked.push(clean);
        if (picked.length >= limit) break;
    }
    return picked;
}

const ATLAS_CORE_KINDS = new Set(['location', 'character', 'faction', 'event']);

function scoreAtlasItemRelevance(item, normRelText) {
    if (!normRelText) return 0;
    let score = 0;
    const title = String(item?.title || '').trim().toLowerCase();
    if (title.length >= 2 && normRelText.includes(title)) score += 10;
    const region = String(item?.region || '').trim().toLowerCase();
    if (region.length >= 2 && normRelText.includes(region)) score += 6;
    if (Array.isArray(item?.keys)) {
        for (const k of item.keys) {
            const ks = String(k || '').trim().toLowerCase();
            if (ks.length >= 2 && normRelText.includes(ks)) {
                score += 4;
                if (score >= 22) break;
            }
        }
    }
    return score;
}

/**
 * Formats the Stage A-only remote horizon atlas (independent of literal recent-text hits)
 * so Stage A can see distant places, unactivated characters, factions, and events.
 * Supports 3 density modes:
 * - 'hybrid' (recommended): core 4 kinds as compact 1-line anchors, other 4 kinds slash-packed names
 * - 'names': all enabled kinds slash-packed bare `id:title` (maximum coverage, minimum Tokens)
 * - 'brief': all enabled kinds compact 1-line anchors (deduped book prefix & keywords)
 * When `maxChars === 0`, NEVER truncates (honors explicit 0 = unlimited).
 * When `maxChars > 0`, allocates budget using global relevance priority across kinds so one large kind cannot starve others.
 */
export function formatWorldbookRemoteAtlasXml(wbIndex, {
    enabledKinds = WB_INDEX_DEFAULT_ATLAS_KINDS,
    mode = 'hybrid',
    maxChars = WB_INDEX_DEFAULT_ATLAS_MAX_CHARS,
    autoExpandEnabled = false,
    relevanceText = '',
    statsOut = null,
} = {}) {
    const items = Array.isArray(wbIndex?.items) ? wbIndex.items : [];
    if (items.length === 0) return '';
    const allow = new Set((Array.isArray(enabledKinds) ? enabledKinds : WB_INDEX_DEFAULT_ATLAS_KINDS).map(normalizeWbIndexKind));
    if (allow.size === 0) return '';

    const cap = Math.max(0, Math.floor(Number(maxChars) || 0));
    const defaultBook = getDefaultBookName(items);
    const normalizedMode = (mode === 'names' || mode === 'brief') ? mode : 'hybrid';
    const grouped = new Map();
    for (const it of items) {
        const kind = normalizeWbIndexKind(it.kind);
        if (!allow.has(kind)) continue;
        if (!grouped.has(kind)) grouped.set(kind, []);
        grouped.get(kind).push(it);
    }
    if (grouped.size === 0) return '';

    const header = [
        '<worldbook_remote_atlas>',
        defaultBook ? `默认书：${defaultBook}（条目方括号内仅列短 id，跨书条目保留“书名::id”）` : '',
        '本目录只是世界地基与【可选素材池】，绝非封闭清单：',
        '- 契合当下因果时自然复用；若照搬会造成多档雷同或不够贴合当前局面，在严守世界底层公理与既成事实的前提下，完全鼓励原创本档独有的新势力、隐秘组织、新角色、新魔物与新支线。',
        '- 仅当你确实点名复用目录中已有的具名条目时，严禁无媒介将其瞬移上门，也严禁凭一句摘要编造其未读原文细节。',
        autoExpandEnabled
            ? '- 准备动用某条已有条目时，在 [1.] 或 [2.] 末尾附轻标签 `[查阅索引:id]`（如 `[查阅索引:1042]`），系统将自动展开该条世界书原文供细纲与后续核对。'
            : '- 如需真正动用某条已有条目，请通过合理因果引入其关键词以触发世界书原文。',
    ].filter(Boolean).join('\n');
    const footer = '\n</worldbook_remote_atlas>';

    let used = header.length + footer.length;
    let truncatedCount = 0;
    const normRel = String(relevanceText || '').trim().toLowerCase();

    // When cap > 0, pick items across ALL kinds by global relevance first (with round-robin tie-breaking across kinds)
    // so a huge low-relevance category (e.g. location) cannot starve high-relevance character/faction/event items.
    const selectedByKind = new Map();
    if (cap > 0) {
        const rankedKinds = WB_INDEX_KINDS.filter(k => grouped.has(k) && grouped.get(k).length > 0);
        const pool = [];
        for (const kind of rankedKinds) {
            const list = grouped.get(kind);
            const scored = list.map((it, idx) => ({
                kind,
                it,
                idx,
                s: normRel ? scoreAtlasItemRelevance(it, normRel) : 0,
            }));
            scored.sort((a, b) => (b.s - a.s) || (a.idx - b.idx));
            scored.forEach((entry, rankInKind) => {
                pool.push({ ...entry, rankInKind });
            });
        }
        pool.sort((a, b) => (b.s - a.s) || (a.rankInKind - b.rankInKind) || (a.idx - b.idx));
        const secOverheadUsed = new Set();
        const kindLineLen = new Map();
        for (const entry of pool) {
            const { kind, it } = entry;
            const packBare = normalizedMode === 'names' || (normalizedMode === 'hybrid' && !ATLAS_CORE_KINDS.has(kind));
            const shortId = formatAtlasDisplayId(it, defaultBook);
            const name = compactAtlasTitle(it.title || it.id, it.region);
            let itemCost = 0;
            if (packBare) {
                const token = `${shortId}:${name}`;
                const prevLen = kindLineLen.get(kind) || 0;
                itemCost = prevLen > 0 ? (token.length + 3) : (token.length + 1);
            } else {
                const regText = it.region && !name.includes(it.region) ? `(${it.region})` : '';
                const summary = normalizedMode === 'hybrid'
                    ? String(it.summary || '').slice(0, 32)
                    : String(it.summary || '');
                const base = `- [${shortId}] ${name}${regText}${summary ? `：${summary}` : ''}`;
                const newKws = normalizedMode === 'brief' ? pickNewKeywords(it.keys, `${name} ${summary}`, 3) : [];
                const kwText = newKws.length > 0 ? ` 词:${newKws.join('/')}` : '';
                itemCost = base.length + kwText.length + 1;
            }
            const secHeadCost = secOverheadUsed.has(kind) ? 0 : (`\n[${WB_INDEX_KIND_LABELS[kind] || kind}]`.length);
            if (used + secHeadCost + itemCost > cap) {
                truncatedCount++;
                continue;
            }
            secOverheadUsed.add(kind);
            used += secHeadCost + itemCost;
            if (packBare) kindLineLen.set(kind, (kindLineLen.get(kind) || 0) + itemCost);
            if (!selectedByKind.has(kind)) selectedByKind.set(kind, []);
            selectedByKind.get(kind).push(it);
        }
    } else {
        for (const kind of WB_INDEX_KINDS) {
            const list = grouped.get(kind);
            if (list && list.length > 0) selectedByKind.set(kind, list);
        }
    }

    const bodyParts = [];
    for (const kind of WB_INDEX_KINDS) {
        const list = selectedByKind.get(kind);
        if (!list || list.length === 0) continue;
        const secHead = `\n[${WB_INDEX_KIND_LABELS[kind] || kind}]`;
        const packBare = normalizedMode === 'names' || (normalizedMode === 'hybrid' && !ATLAS_CORE_KINDS.has(kind));
        if (packBare) {
            const chunks = [];
            let curLine = '';
            for (const it of list) {
                const shortId = formatAtlasDisplayId(it, defaultBook);
                const name = compactAtlasTitle(it.title || it.id, it.region);
                const token = `${shortId}:${name}`;
                const nextLine = curLine ? `${curLine} / ${token}` : token;
                if (nextLine.length > 180 && curLine) {
                    chunks.push(curLine);
                    curLine = token;
                } else {
                    curLine = nextLine;
                }
            }
            if (curLine) chunks.push(curLine);
            if (chunks.length > 0) {
                bodyParts.push(`${secHead}\n${chunks.join('\n')}`);
            }
        } else {
            const secLines = [secHead];
            for (const it of list) {
                const shortId = formatAtlasDisplayId(it, defaultBook);
                const name = compactAtlasTitle(it.title || it.id, it.region);
                const regText = it.region && !name.includes(it.region) ? `(${it.region})` : '';
                const summary = normalizedMode === 'hybrid'
                    ? String(it.summary || '').slice(0, 32)
                    : String(it.summary || '');
                const base = `- [${shortId}] ${name}${regText}${summary ? `：${summary}` : ''}`;
                const newKws = normalizedMode === 'brief' ? pickNewKeywords(it.keys, `${name} ${summary}`, 3) : [];
                const kwText = newKws.length > 0 ? ` 词:${newKws.join('/')}` : '';
                secLines.push(`${base}${kwText}`);
            }
            if (secLines.length > 1) {
                bodyParts.push(secLines.join('\n'));
            }
        }
    }

    if (statsOut && typeof statsOut === 'object') {
        const countsByKind = {};
        for (const kind of WB_INDEX_KINDS) {
            const list = selectedByKind.get(kind);
            if (list && list.length > 0) countsByKind[kind] = list.length;
        }
        statsOut.countsByKind = countsByKind;
        statsOut.truncatedCount = truncatedCount;
        statsOut.capped = cap > 0;
    }

    if (bodyParts.length === 0) return '';
    const truncNote = truncatedCount > 0
        ? `\n（其余 ${truncatedCount} 条因字数上限未列，已按相关度与分类均衡保留前部；设为 0 可完整不限）`
        : '';
    return `${header}\n${bodyParts.join('\n')}${truncNote}${footer}`;
}

/**
 * Extracts index keys requested by Stage A via `[查阅索引: id1, id2]` (or explicit
 * full keyId mentions) for zero-API local raw worldbook expansion.
 */
export function extractRequestedIndexKeys(text = '', wbIndex = null, { maxCount = WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS } = {}) {
    const items = Array.isArray(wbIndex?.items) ? wbIndex.items : [];
    const src = String(text || '');
    if (!src || items.length === 0) return [];

    const byKey = new Map();
    const byRawId = new Map();
    const byTitle = new Map();
    for (const it of items) {
        const k = String(it.keyId || wbItemKey(it));
        byKey.set(k, k);
        if (it.id !== undefined) {
            const rid = String(it.id);
            if (!byRawId.has(rid)) byRawId.set(rid, k);
        }
        if (it.title && it.title.length >= 2 && !byTitle.has(it.title)) {
            byTitle.set(it.title, k);
        }
    }

    const picked = [];
    const seen = new Set();
    const addKey = k => {
        if (!k || seen.has(k)) return;
        seen.add(k);
        picked.push(k);
    };

    const re = /[\[\u3010]查阅索引\s*[:：]\s*([^\]\u3011]+)[\]\u3011]/g;
    let m;
    while ((m = re.exec(src)) !== null) {
        const tokens = String(m[1] || '').split(/[,，、;；\s]+/).map(t => t.trim()).filter(Boolean);
        for (const tok of tokens) {
            if (byKey.has(tok)) addKey(byKey.get(tok));
            else if (byRawId.has(tok)) addKey(byRawId.get(tok));
            else if (byTitle.has(tok)) addKey(byTitle.get(tok));
            if (picked.length >= maxCount) return picked;
        }
    }

    return picked.slice(0, Math.max(0, maxCount));
}

export function formatWorldbookDetailExpansionXml(detailEntries = []) {
    if (!Array.isArray(detailEntries) || detailEntries.length === 0) return '';
    const blocks = detailEntries.map(d => `[${d.keyId}] ${d.title || d.id}${d.pinned ? ' · 手动钉选' : ' · 按需展开'}\n${d.content}`);
    return `<worldbook_index_detail>\n以下为从世界书原文按索引书签展开的设定详情（仅供后台事实核对与筹划伏笔，角色/事件入场仍须符合当前因果接口）：\n\n${blocks.join('\n\n---\n\n')}\n</worldbook_index_detail>`;
}

export function estimateWbIndexInjectionChars(wbIndex, settings = {}) {
    const items = Array.isArray(wbIndex?.items) ? wbIndex.items : [];
    const atlasStats = {};
    const atlasChars = (settings.wbIndexSendAtlas && items.length > 0)
        ? formatWorldbookRemoteAtlasXml(wbIndex, {
            enabledKinds: settings.wbIndexAtlasKinds,
            mode: settings.wbIndexAtlasMode || 'hybrid',
            maxChars: settings.wbIndexAtlasMaxChars ?? WB_INDEX_DEFAULT_ATLAS_MAX_CHARS,
            autoExpandEnabled: Boolean(settings.wbIndexAutoExpandDetail),
            statsOut: atlasStats,
        }).length
        : 0;
    const atlasKindSummary = (atlasStats.capped && atlasStats.truncatedCount > 0 && atlasStats.countsByKind)
        ? Object.entries(atlasStats.countsByKind)
            .map(([k, n]) => `${(WB_INDEX_KIND_LABELS[k] || k).split('/')[0]}${n}`)
            .join(' · ')
        : '';
    const pinnedCount = Array.isArray(wbIndex?.pinnedKeys) ? wbIndex.pinnedKeys.length : 0;
    const recallCap = settings.wbIndexSendRecall ? '按命中≤15条' : '关';
    const detailCap = settings.wbIndexAutoExpandDetail
        ? `自动≤${settings.wbIndexDetailMaxItems ?? WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS}条/${settings.wbIndexDetailMaxChars ?? WB_INDEX_DEFAULT_DETAIL_MAX_CHARS}字`
        : (pinnedCount > 0 ? `仅钉选${pinnedCount}条` : '关');
    return {
        atlasChars,
        atlasKindSummary,
        atlasTruncatedCount: atlasStats.truncatedCount || 0,
        pinnedCount,
        recallCap,
        detailCap,
        totalItems: items.length,
    };
}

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

export function computeWbIndexScopeKey(bookNames = [], { includeDisabled = false, includeBlue = false } = {}) {
    const uniq = Array.from(new Set(
        (Array.isArray(bookNames) ? bookNames : [])
            .map(n => String(n || '').trim())
            .filter(Boolean),
    )).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    if (uniq.length === 0) return '';
    return `${uniq.join('|')}::dis=${includeDisabled ? 1 : 0}::blue=${includeBlue ? 1 : 0}`;
}

export function computeWbEntryFingerprint(entry) {
    if (!entry || typeof entry !== 'object') return '';
    const title = String(entry.title || entry.comment || entry.name || '').trim();
    const keys = Array.isArray(entry.keys)
        ? entry.keys.map(k => String(k || '').trim()).filter(Boolean).join('\x1f')
        : '';
    const content = String(entry.content || '');
    const flags = `${entry.disabled || entry.disable ? 1 : 0}:${entry.constant ? 1 : 0}`;
    const payload = `${title}\0${keys}\0${flags}\0${content}`;
    return `${fnv1aHex(payload)}-${djb2Hex(payload)}`;
}

export function buildWbEntryHashMap(entries = []) {
    const map = {};
    for (const e of (Array.isArray(entries) ? entries : [])) {
        if (!e || typeof e !== 'object') continue;
        const id = String(e.id ?? '').trim();
        if (!id) continue;
        map[id] = computeWbEntryFingerprint(e);
    }
    return map;
}

export function computeWbIndexSnapshotDigest(entryHashes = {}) {
    const src = entryHashes && typeof entryHashes === 'object' ? entryHashes : {};
    const keys = Object.keys(src).sort();
    if (keys.length === 0) return '';
    const joined = keys.map(k => `${k}=${src[k]}`).join('\n');
    return `${fnv1aHex(joined)}-${djb2Hex(joined)}`;
}

/**
 * Compares a saved per-entry hash snapshot against freshly planned live green-light entries.
 * Returns exact added / modified / removed IDs for 0-Token change detection and incremental updates.
 */
export function diffWbIndexSnapshot(savedHashes = null, liveEntries = []) {
    const liveHashes = buildWbEntryHashMap(liveEntries);
    const liveDigest = computeWbIndexSnapshotDigest(liveHashes);
    const hasSnapshot = Boolean(savedHashes && typeof savedHashes === 'object' && !Array.isArray(savedHashes) && Object.keys(savedHashes).length > 0);
    if (!hasSnapshot) {
        return {
            hasSnapshot: false,
            hasChanges: false,
            addedIds: [],
            modifiedIds: [],
            removedIds: [],
            liveHashes,
            liveDigest,
        };
    }
    const addedIds = [];
    const modifiedIds = [];
    const removedIds = [];
    for (const [id, hash] of Object.entries(liveHashes)) {
        if (!(id in savedHashes)) addedIds.push(id);
        else if (String(savedHashes[id]) !== String(hash)) modifiedIds.push(id);
    }
    for (const id of Object.keys(savedHashes)) {
        if (!(id in liveHashes)) removedIds.push(id);
    }
    return {
        hasSnapshot: true,
        hasChanges: addedIds.length > 0 || modifiedIds.length > 0 || removedIds.length > 0,
        addedIds,
        modifiedIds,
        removedIds,
        liveHashes,
        liveDigest,
    };
}

export function createEmptyWbIndexState() {
    return {
        schema: WB_INDEX_SCHEMA,
        status: 'idle', // 'idle' | 'running' | 'paused' | 'done' | 'partial'
        batchChars: WB_INDEX_BATCH_CHARS,
        includeDisabled: false,
        includeBlue: false,
        nextBatchIndex: 0,
        totalBatches: 0,
        totalEntries: 0,
        updatedAt: 0,
        sharedSavedAt: 0,
        scopeKey: '',
        snapshotDigest: '',
        entryHashes: {},
        sourceName: '',
        sourceNames: [],
        batches: [],
        missingIds: [],
        pinnedKeys: [],
        items: [],
    };
}
