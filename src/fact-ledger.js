/**
 * Slim floor-synced epistemic fact ledger stored inside ST-GM-Director chatMetadata snapshots.
 * Tracks what is established fact vs character belief vs hypothesis, plus who holds the info,
 * without touching SillyTavern character or chat worldbooks.
 * v2.1.0: Adds automatic 24-active + 200-dormant vault overflow & zero-API entity/keyword recall.
 */

export const MAX_FACT_LEDGER_RECORDS = 24;
export const MAX_DORMANT_LEDGER_RECORDS = 200;
export const RUMOR_FORGET_TURNS = 6;
export const MAX_IMPROV_SEEDS = 8;
export const MAX_DELAYED_SEEDS = 16;
export const MAX_EVOLVED_TRAITS = 6;
export const MAX_STANCE_RECORDS = 8;
export const MAX_DEATH_RECORDS = 24;
export const EPISTEMIC_TYPES = Object.freeze(['fact', 'belief', 'hypothesis']);
export const STANCE_TIERS = Object.freeze(['敌对', '戒备', '中立', '友善', '亲密']);

const GENERIC_RECALL_TITLES_RE = /^(?:事件|线索|消息|传闻|异常|情况|进展|危机|暗流|伏笔|关系|人物|角色|地点|物品)$/;

export function normalizeFactRecord(raw, fallbackFloor = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const fact = String(raw.fact || '').trim().slice(0, 180);
    if (!fact) return null;
    const ep = EPISTEMIC_TYPES.includes(raw.epistemicType) ? raw.epistemicType : 'fact';
    const holders = Array.isArray(raw.holders)
        ? [...new Set(raw.holders.map(h => String(h || '').trim()).filter(Boolean))].slice(0, 6)
        : String(raw.holders || '').split(/[,，/、]/).map(h => h.trim()).filter(Boolean).slice(0, 6);
    const floor = Number.isInteger(Number(raw.floor)) ? Number(raw.floor) : fallbackFloor;
    const lastMentionedFloor = Number.isInteger(Number(raw.lastMentionedFloor))
        ? Number(raw.lastMentionedFloor)
        : floor;
    return {
        id: String(raw.id || `f_${floor}_${Math.random().toString(36).slice(2, 6)}`),
        fact,
        epistemicType: ep,
        holders,
        floor,
        lastMentionedFloor: Math.max(floor, lastMentionedFloor),
        pinned: Boolean(raw.pinned),
    };
}

export function normalizeFactLedger(list = [], fallbackFloor = 0) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const rec = normalizeFactRecord(item, fallbackFloor);
        if (!rec) continue;
        const key = `${rec.epistemicType}:${rec.fact}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(rec);
    }
    // Keep pinned facts first, then newest by floor, capped strictly at MAX_FACT_LEDGER_RECORDS.
    return out
        .sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.floor - a.floor))
        .slice(0, MAX_FACT_LEDGER_RECORDS);
}

export function normalizeDormantLedger(list = [], fallbackFloor = 0) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const rec = normalizeFactRecord(item, fallbackFloor);
        if (!rec) continue;
        const key = `${rec.epistemicType}:${rec.fact}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(rec);
    }
    return out
        .sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.floor - a.floor))
        .slice(0, MAX_DORMANT_LEDGER_RECORDS);
}

const TAGGED_BRACKET_RE = /^[\[【(（]\s*(已证实|事实|角色信念|信念|待验猜想|猜想|fact|belief|hypothesis)\s*(?:[｜|]\s*知情[:：]\s*([^\]】)）｜|]+))?\s*[\]】)）]\s*[:：]?\s*(.+)$/i;
const TAGGED_BARE_RE = /^(已证实|事实|角色信念|信念|待验猜想|猜想|fact|belief|hypothesis)\s*(?:[｜|]\s*知情[:：]\s*([^｜|:：\n]+))?\s*[:：]\s*(.+)$/i;
const TAGGED_TRAILING_RE = /^(.+?)\s*[\[【(（]\s*(已证实|事实|角色信念|信念|待验猜想|猜想|fact|belief|hypothesis)\s*(?:[｜|]\s*知情[:：]\s*([^\]】)）｜|]+))?\s*[\]】)）]\s*$/i;
const TYPE_NORM = Object.freeze({
    已证实: 'fact',
    事实: 'fact',
    fact: 'fact',
    角色信念: 'belief',
    信念: 'belief',
    belief: 'belief',
    待验猜想: 'hypothesis',
    猜想: 'hypothesis',
    hypothesis: 'hypothesis',
});

function splitHolders(raw) {
    return String(raw || '').split(/[,，/、]/).map(s => s.trim()).filter(Boolean).slice(0, 6);
}

function parseFactEntryLine(rawLine, floorIndex) {
    const line = String(rawLine || '').replace(/^[-*·]\s*/, '').trim();
    if (!line || line.length < 6 || line.length > 180) return null;
    if (/^(?:无|暂无|承接顺畅|略|同上|\*+[（(][^）)]*[）)]\*?)$/.test(line)) return null;

    // 1. Leading bracketed tag: [角色信念 ｜ 知情：A、B] 结论  OR  【已证实】结论 ｜ 知情：A、B
    let m = TAGGED_BRACKET_RE.exec(line);
    if (m) {
        const ep = TYPE_NORM[m[1].toLowerCase()] || 'fact';
        let body = m[3].trim();
        let holders = m[2] ? splitHolders(m[2]) : null;
        if (!holders) {
            const tailH = /^(.*?)\s*[｜|]\s*知情[:：]\s*(.+)$/.exec(body);
            if (tailH && tailH[1].trim()) {
                body = tailH[1].trim();
                holders = splitHolders(tailH[2]);
            } else {
                holders = ep === 'fact' ? ['{{user}}'] : [];
            }
        }
        return body.length >= 4 ? { fact: body, epistemicType: ep, holders, floor: floorIndex } : null;
    }

    // 2. Trailing bracketed tag: 结论 [角色信念 ｜ 知情：A、B]
    m = TAGGED_TRAILING_RE.exec(line);
    if (m && m[1].trim().length >= 4) {
        const ep = TYPE_NORM[m[2].toLowerCase()] || 'fact';
        const holders = m[3] ? splitHolders(m[3]) : (ep === 'fact' ? ['{{user}}'] : []);
        return { fact: m[1].trim(), epistemicType: ep, holders, floor: floorIndex };
    }

    // 3. Bare tag requiring explicit colon/pipe delimiter (prevents stripping "事实是...")
    m = TAGGED_BARE_RE.exec(line);
    if (m && m[3].trim().length >= 4) {
        const ep = TYPE_NORM[m[1].toLowerCase()] || 'fact';
        const holders = m[2] ? splitHolders(m[2]) : (ep === 'fact' ? ['{{user}}'] : []);
        return { fact: m[3].trim(), epistemicType: ep, holders, floor: floorIndex };
    }

    // 4. Plain fact with trailing `｜ 知情：A、B`
    const holderMatch = /^(.*?)\s*[｜|]\s*知情[:：]\s*(.+)$/.exec(line);
    if (holderMatch && holderMatch[1].trim().length >= 4) {
        return {
            fact: holderMatch[1].trim(),
            epistemicType: 'fact',
            holders: splitHolders(holderMatch[2]),
            floor: floorIndex,
        };
    }
    return { fact: line, epistemicType: 'fact', holders: [], floor: floorIndex };
}

/**
 * Extracts epistemic anchor lines from Stage A [6.] "已推结论锁" (handling both
 * inline `已推结论锁：a；b` and multi-bullet `\n- ...` lists under [6.]).
 */
export function mergeSnapshotFactLedger(previousLedger = [], directorText = '', floorIndex = 0) {
    const base = normalizeFactLedger(previousLedger, floorIndex).filter(r => r.floor <= floorIndex);
    const text = String(directorText ?? '').replace(/<\/?gm_director\b[^>]*>/gi, '');
    const sec6Start = text.search(/(?:^|\n)[ \t]*(?:#{1,4}[ \t]+)?(?:\*{1,2})?(?:[\[\u3010]\s*[6六](?:\s*[.．、:：\s\]]|[\u3011])|[6六]\s*[.．、:：]\s*(?:冷却|四维|已化解|已推|偏航))/);
    if (sec6Start < 0) return base;
    const sec6Body = text.slice(sec6Start);
    const extracted = [];

    // Prefer a dedicated bullet/line starting with `已推结论锁` over mentioning it in the `[6.]` heading title.
    const bodyAfterHeader = sec6Body.replace(/^\s*[^\n]*\n?/, '');
    const dedicatedMatch = /(?:^|\n)[ \t]*(?:[-*·]\s*)?\*{0,2}已推结论锁\*{0,2}/.exec(bodyAfterHeader);
    const scanTarget = dedicatedMatch ? bodyAfterHeader.slice(dedicatedMatch.index + dedicatedMatch[0].length) : '';
    const fallbackIdx = !dedicatedMatch ? bodyAfterHeader.indexOf('已推结论锁') : -1;
    const rawAfter = dedicatedMatch
        ? scanTarget
        : (fallbackIdx >= 0 ? bodyAfterHeader.slice(fallbackIdx + '已推结论锁'.length) : '');
    if (rawAfter) {
        const after = /^[^：:\n]*[：:]/.test(rawAfter)
            ? rawAfter.replace(/^[^：:\n]*[：:]/, '')
            : rawAfter.replace(/^\*{0,2}\s*(?:[（(][^）)\n]{0,30}[）)])?\s*/, '');
        const lines = after.split(/\r?\n/);
        for (let i = 0; i < lines.length && extracted.length < 8; i++) {
            const rawLine = lines[i].trim();
            if (!rawLine) {
                if (i > 0 && extracted.length > 0) break;
                continue;
            }
            const unbulleted = rawLine.replace(/^[-*·]\s*/, '').trim();
            if (i > 0 && (
                /^(?:\[\d|【\d)/.test(rawLine)
                || /^(?:已化解|对正文|冷却(?:去重|名单)?|水下封锁|偏航(?:缝合)?|近期(?:已耗尽|冷却|已用过|封锁|去重))\s*[:：]/.test(unbulleted)
                || /^(?:冷却去重|已化解旧威胁|水下封锁名单|偏航缝合)/.test(unbulleted)
            )) break;
            // Preserve semicolon clauses when a line carries an explicit trailing `｜ 知情：...` attribution.
            const parts = /[｜|]\s*知情[:：]/.test(rawLine) ? [rawLine] : rawLine.split(/[；;]/);
            for (const part of parts) {
                const parsed = parseFactEntryLine(part, floorIndex);
                if (parsed) extracted.push(parsed);
            }
        }
    }
    return normalizeFactLedger([...extracted, ...base], floorIndex);
}

/**
 * Merges Stage A [6.] epistemic anchors into the active 24-record ledger,
 * automatically sinking displaced older records and stale (>6 turns unmentioned)
 * secondhand beliefs/hypotheses into the dormant vault (up to 200 records, 0 token at rest).
 */
export function mergeFactLedgerWithDormant(previousActive = [], previousDormant = [], directorText = '', floorIndex = 0, {
    rumorForgetTurns = RUMOR_FORGET_TURNS,
    recentProse = '',
} = {}) {
    const prevActiveClean = normalizeFactLedger(previousActive, floorIndex).filter(r => r.floor <= floorIndex);
    const prevDormantClean = normalizeDormantLedger(previousDormant, floorIndex).filter(r => r.floor <= floorIndex);
    const mergedRaw = mergeSnapshotFactLedger(prevActiveClean, directorText, floorIndex);
    const forgetLimit = Number.isFinite(Number(rumorForgetTurns)) ? Math.max(1, Math.floor(Number(rumorForgetTurns))) : RUMOR_FORGET_TURNS;
    const proseHaystack = String(recentProse || '');
    const mentionProbe = `${proseHaystack}\n${String(directorText || '')}`;

    const nextActive = [];
    const forgotten = [];
    for (const rec of mergedRaw) {
        // Refresh lastMentionedFloor when a key entity/phrase from the record is actively discussed.
        const tokens = extractRecallTokens(rec.fact).filter(t => t.length >= 2 && !GENERIC_RECALL_TITLES_RE.test(t));
        const holderHit = rec.holders.some(h => h.length >= 2 && proseHaystack.includes(h));
        const coreHit = tokens.length > 0 && tokens.slice(0, 6).filter(t => mentionProbe.includes(t)).length >= Math.min(2, tokens.length);
        const refreshed = (holderHit && coreHit) || (coreHit && tokens.length >= 2)
            ? { ...rec, lastMentionedFloor: Math.max(Number(rec.lastMentionedFloor ?? rec.floor) || 0, floorIndex) }
            : rec;

        const isSecondhand = refreshed.epistemicType === 'belief' || refreshed.epistemicType === 'hypothesis';
        const lastTouch = Number(refreshed.lastMentionedFloor ?? refreshed.floor) || 0;
        const ageFloors = Math.max(0, floorIndex - lastTouch);
        if (isSecondhand && !refreshed.pinned && ageFloors >= forgetLimit * 2) {
            forgotten.push(refreshed);
        } else {
            nextActive.push(refreshed);
        }
    }
    const activeKeys = new Set(nextActive.map(r => `${r.epistemicType}:${r.fact}`));
    const overflow = prevActiveClean.filter(r => !activeKeys.has(`${r.epistemicType}:${r.fact}`));
    const longDormantSeeds = extractLongDelayedDormantRecords(directorText, floorIndex);
    const nextDormant = normalizeDormantLedger([...longDormantSeeds, ...forgotten, ...overflow, ...prevDormantClean], floorIndex)
        .filter(r => !activeKeys.has(`${r.epistemicType}:${r.fact}`));
    return { activeLedger: nextActive, dormantLedger: nextDormant, forgottenCount: forgotten.length };
}

function deterministicHashInt(str = '') {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

export function normalizeImprovSeeds(list = [], fallbackFloor = 0) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const text = String(typeof item === 'string' ? item : (item?.text || '')).trim().slice(0, 140);
        if (!text || text.length < 4 || seen.has(text)) continue;
        seen.add(text);
        out.push({
            text,
            floor: Number.isInteger(Number(item?.floor)) ? Number(item.floor) : fallbackFloor,
        });
    }
    return out.sort((a, b) => b.floor - a.floor).slice(0, MAX_IMPROV_SEEDS);
}

export function mergeImprovSeeds(previous = [], directorText = '', floorIndex = 0) {
    const base = normalizeImprovSeeds(previous, floorIndex).filter(item => item.floor <= floorIndex);
    const extracted = [];
    const lines = String(directorText || '').split(/\r?\n/);
    for (const rawLine of lines) {
        const m = /(?:[\[【]\s*(?:即兴苗头|正文即兴|即兴新苗头)\s*[\]】]|^\s*(?:[-*·]\s*)?(?:即兴苗头|正文即兴|即兴新苗头))\s*[:：]?\s*([^\r\n]+)/.exec(rawLine);
        if (!m) continue;
        const body = String(m[1] || '').trim().slice(0, 140);
        if (body.length >= 4 && !/^(?:无|暂无|略)$/.test(body)) {
            extracted.push({ text: body, floor: floorIndex });
        }
    }
    return normalizeImprovSeeds([...extracted, ...base], floorIndex);
}

const DELAYED_SEED_LINE_RE = /(?:[\[【]\s*(?:沉睡旧印|心底旧印|延时因果)(?:\s*[:：\/｜|]\s*(短|中|中期|长|长期|跨阶段))?\s*[\]】]|^\s*(?:[-*·]\s*)?(?:沉睡旧印|心底旧印|延时因果)(?:\s*[:：\/｜|]\s*(短|中|中期|长|长期|跨阶段))?)\s*[:：]?\s*([^\r\n]+)/;

function resolveDelayedTierAndTurns(rawTier = '', body = '', createdFloor = 0, existingSleepTurns = null) {
    let tier = 'short';
    let cleanBody = String(body || '').trim();
    const tierHint = String(rawTier || '').trim();
    if (/^(?:long|长|长期|跨阶段)$/i.test(tierHint)) {
        tier = 'long';
    } else if (/^(?:mid|中|中期)$/i.test(tierHint)) {
        tier = 'mid';
    } else {
        const inlineTag = /^[（(]\s*(短|中|中期|长|长期|跨阶段)\s*[）)]\s*[:：]?\s*(.+)$/.exec(cleanBody);
        if (inlineTag) {
            if (/^(?:长|长期|跨阶段)$/.test(inlineTag[1])) tier = 'long';
            else if (/^(?:中|中期)$/.test(inlineTag[1])) tier = 'mid';
            cleanBody = inlineTag[2].trim();
        }
    }
    const h = deterministicHashInt(`${createdFloor}:${cleanBody}`);
    const parsedTurns = Number(existingSleepTurns);
    let sleepTurns;
    if (tier === 'long') {
        sleepTurns = (Number.isFinite(parsedTurns) && parsedTurns >= 26)
            ? Math.min(80, Math.round(parsedTurns))
            : (30 + (h % 31));
    } else if (tier === 'mid') {
        sleepTurns = (Number.isFinite(parsedTurns) && parsedTurns >= 12)
            ? Math.min(25, Math.round(parsedTurns))
            : (12 + (h % 14));
    } else {
        sleepTurns = (Number.isFinite(parsedTurns) && parsedTurns >= 5 && parsedTurns <= 8)
            ? Math.round(parsedTurns)
            : (5 + (h % 4));
    }
    return { tier, sleepTurns, cleanBody: cleanBody.slice(0, 160) };
}

function extractLongDelayedDormantRecords(directorText = '', floorIndex = 0) {
    const out = [];
    const lines = String(directorText || '').split(/\r?\n/);
    for (const rawLine of lines) {
        const m = DELAYED_SEED_LINE_RE.exec(rawLine);
        if (!m) continue;
        const rawTier = m[1] || m[2] || '';
        const { tier, cleanBody } = resolveDelayedTierAndTurns(rawTier, m[3], floorIndex);
        if (tier !== 'long' || cleanBody.length < 4 || /^(?:无|暂无|略)$/.test(cleanBody)) continue;
        out.push({
            fact: `[跨阶段旧印] ${cleanBody}`.slice(0, 180),
            epistemicType: 'fact',
            holders: [],
            floor: floorIndex,
            lastMentionedFloor: floorIndex,
            pinned: false,
        });
    }
    return out;
}

export function normalizeDelayedSeeds(list = [], fallbackFloor = 0) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const rawText = String(item.text || '').trim().slice(0, 160);
        if (!rawText || rawText.length < 4) continue;
        const createdFloor = Number.isInteger(Number(item.createdFloor)) ? Number(item.createdFloor) : fallbackFloor;
        const inferredTier = item.tier
            || (Number(item.sleepTurns) >= 26 ? 'long' : (Number(item.sleepTurns) >= 12 ? 'mid' : 'short'));
        const { tier, sleepTurns, cleanBody } = resolveDelayedTierAndTurns(inferredTier, rawText, createdFloor, item.sleepTurns);
        if (!cleanBody || cleanBody.length < 4 || seen.has(cleanBody)) continue;
        seen.add(cleanBody);
        const wakeAfterFloor = Number.isInteger(Number(item.wakeAfterFloor))
            ? Number(item.wakeAfterFloor)
            : (createdFloor + sleepTurns * 2);
        out.push({
            text: cleanBody,
            tier,
            createdFloor,
            sleepTurns,
            wakeAfterFloor,
            triggered: Boolean(item.triggered),
        });
    }
    return out.sort((a, b) => b.createdFloor - a.createdFloor).slice(0, MAX_DELAYED_SEEDS);
}

export function mergeDelayedSeeds(previous = [], directorText = '', floorIndex = 0) {
    const base = normalizeDelayedSeeds(previous, floorIndex)
        .filter(item => item.createdFloor <= floorIndex)
        .map(item => (item.wakeAfterFloor <= floorIndex ? { ...item, triggered: true } : item));
    const extracted = [];
    const lines = String(directorText || '').split(/\r?\n/);
    for (const rawLine of lines) {
        const m = DELAYED_SEED_LINE_RE.exec(rawLine);
        if (!m) continue;
        const rawTier = m[1] || m[2] || '';
        const { tier, sleepTurns, cleanBody } = resolveDelayedTierAndTurns(rawTier, m[3], floorIndex);
        if (cleanBody.length < 4 || /^(?:无|暂无|略)$/.test(cleanBody)) continue;
        extracted.push({
            text: cleanBody,
            tier,
            createdFloor: floorIndex,
            sleepTurns,
            wakeAfterFloor: floorIndex + sleepTurns * 2,
            triggered: false,
        });
    }
    return normalizeDelayedSeeds([...extracted, ...base], floorIndex);
}

export function getMatureDelayedSeeds(delayedSeeds = [], currentFloor = 0, { recentProse = '' } = {}) {
    const prose = String(recentProse || '').trim();
    const proseLower = prose.toLowerCase();
    return normalizeDelayedSeeds(delayedSeeds, currentFloor)
        .filter(item => {
            if (item.triggered) return false;
            if (currentFloor >= item.wakeAfterFloor) return true;
            if (item.tier === 'long' && prose && currentFloor >= item.createdFloor + 12) {
                const toks = extractRecallTokens(item.text).filter(t => t.length >= 2 && !GENERIC_RECALL_TITLES_RE.test(t));
                let hits = 0;
                for (const tok of toks) {
                    if (proseLower.includes(tok.toLowerCase())) {
                        hits += tok.length >= 3 ? 2 : 1;
                        if (hits >= 2) return true;
                    }
                }
            }
            return false;
        })
        .slice(0, 3);
}

export function normalizeEvolvedTraits(list = [], fallbackFloor = 0) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const text = String(typeof item === 'string' ? item : (item?.text || '')).trim().slice(0, 140);
        if (!text || text.length < 4 || seen.has(text)) continue;
        seen.add(text);
        out.push({
            text,
            floor: Number.isInteger(Number(item?.floor)) ? Number(item.floor) : fallbackFloor,
            priority: 'override',
        });
    }
    return out.sort((a, b) => b.floor - a.floor).slice(0, MAX_EVOLVED_TRAITS);
}

export function mergeEvolvedTraits(previous = [], directorText = '', floorIndex = 0) {
    const base = normalizeEvolvedTraits(previous, floorIndex).filter(item => item.floor <= floorIndex);
    const extracted = [];
    const lines = String(directorText || '').split(/\r?\n/);
    for (const rawLine of lines) {
        const m = /(?:[\[【]\s*(?:演化特质|成型习惯|成型演化特质)\s*[\]】]|^\s*(?:[-*·]\s*)?(?:演化特质|成型习惯|成型演化特质))\s*[:：]?\s*([^\r\n]+)/.exec(rawLine);
        if (!m) continue;
        const body = String(m[1] || '').trim().slice(0, 140);
        if (body.length >= 4 && !/^(?:无|暂无|略)$/.test(body)) {
            extracted.push({ text: body, floor: floorIndex, priority: 'override' });
        }
    }
    return normalizeEvolvedTraits([...extracted, ...base], floorIndex);
}

export function normalizeStanceLedger(list = [], fallbackFloor = 0) {
    if (!Array.isArray(list)) return [];
    const byName = new Map();
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const name = String(item.name || '').trim().slice(0, 30);
        const stance = STANCE_TIERS.includes(item.stance) ? item.stance : '';
        if (!name || !stance) continue;
        byName.set(name, {
            name,
            stance,
            floor: Number.isInteger(Number(item.floor)) ? Number(item.floor) : fallbackFloor,
            softenStreak: Math.max(0, Math.floor(Number(item.softenStreak) || 0)),
            lockedNotice: String(item.lockedNotice || '').trim().slice(0, 60),
        });
    }
    return [...byName.values()]
        .sort((a, b) => b.floor - a.floor)
        .slice(0, MAX_STANCE_RECORDS);
}

/**
 * Explicit-tag stance hysteresis lock (zero regex guessing on free prose).
 * Parses optional `[立场：角色名=敌对/戒备/中立/友善/亲密]` tags emitted by Stage A.
 * - Deterioration applies immediately.
 * - Softening steps at most +1 tier per turn; `敌对` requires 2 consecutive non-hostile turns to soften to `戒备`.
 */
export function mergeStanceLedger(previous = [], directorText = '', floorIndex = 0) {
    const prevMap = new Map();
    for (const rec of normalizeStanceLedger(previous, floorIndex).filter(r => r.floor <= floorIndex)) {
        prevMap.set(rec.name, rec);
    }
    const tagRe = /[\[【]\s*立场\s*[:：]\s*([^=\]】\n:：]{1,24})\s*[=＝:：]\s*(敌对|戒备|中立|友善|亲密)(?:\s*[（(|｜][^\]】\n]{0,120})?\s*[\]】]/g;
    let m;
    const text = String(directorText || '');
    while ((m = tagRe.exec(text)) !== null) {
        const name = String(m[1] || '').trim();
        const requested = m[2];
        if (!name) continue;
        const prev = prevMap.get(name);
        if (!prev) {
            prevMap.set(name, { name, stance: requested, floor: floorIndex, softenStreak: 0, lockedNotice: '' });
            continue;
        }
        const prevRank = STANCE_TIERS.indexOf(prev.stance);
        const reqRank = STANCE_TIERS.indexOf(requested);
        if (reqRank < prevRank) {
            prevMap.set(name, { name, stance: requested, floor: floorIndex, softenStreak: 0, lockedNotice: '' });
        } else if (reqRank > prevRank) {
            if (prevRank === 0) {
                const nextStreak = prev.softenStreak + 1;
                if (nextStreak >= 2) {
                    prevMap.set(name, { name, stance: STANCE_TIERS[1], floor: floorIndex, softenStreak: 0, lockedNotice: '敌对经连续缓冲松动至戒备' });
                } else {
                    prevMap.set(name, { name, stance: STANCE_TIERS[0], floor: floorIndex, softenStreak: nextStreak, lockedNotice: '迟滞锁生效：敌对禁单轮嘴炮洗白（缓冲 1/2）' });
                }
            } else {
                const clampedRank = Math.min(prevRank + 1, reqRank);
                const notice = clampedRank < reqRank ? `迟滞锁限步：单轮至多软化 1 档至${STANCE_TIERS[clampedRank]}` : '';
                prevMap.set(name, { name, stance: STANCE_TIERS[clampedRank], floor: floorIndex, softenStreak: 0, lockedNotice: notice });
            }
        } else {
            prevMap.set(name, { ...prev, floor: floorIndex, softenStreak: 0, lockedNotice: '' });
        }
    }
    return normalizeStanceLedger([...prevMap.values()], floorIndex);
}

function extractRecallTokens(text = '') {
    const src = String(text || '').trim();
    if (!src) return [];
    const tokens = new Set();
    const latin = src.match(/[A-Za-z][A-Za-z0-9_-]{2,20}/g) || [];
    for (const w of latin) tokens.add(w.toLowerCase());
    const STOP = new Set([
        '我们', '你们', '他们', '她们', '这个', '那个', '什么', '怎么', '为什么',
        '可以', '已经', '现在', '自己', '一下', '没有', '不是', '就是', '然后',
        '但是', '因为', '所以', '如果', '虽然', '还是', '觉得', '知道', '看到',
        '听到', '时候', '地方', '东西', '事情',
    ]);
    const runs = src.match(/[\u4e00-\u9fa5]{2,}/g) || [];
    for (const run of runs) {
        if (run.length <= 4 && !STOP.has(run)) {
            tokens.add(run);
        }
        for (let i = 0; i <= run.length - 2 && tokens.size < 120; i++) {
            const bi = run.slice(i, i + 2);
            if (!STOP.has(bi)) tokens.add(bi);
        }
    }
    return [...tokens];
}

/**
 * Pure-code zero-API entity/keyword recall from the dormant vault.
 * Returns up to `limit` (default 5) relevant older facts/foreshadowings not already in activeLedger.
 * Strips noisy prefixes and penalizes overly generic labels.
 */
export function recallDormantFacts(dormantLedger = [], queryText = '', { activeLedger = [], limit = 5 } = {}) {
    const dormant = normalizeDormantLedger(dormantLedger);
    if (dormant.length === 0) return [];
    const tokens = extractRecallTokens(queryText);
    if (tokens.length === 0) return [];
    const activeKeys = new Set(normalizeFactLedger(activeLedger).map(r => `${r.epistemicType}:${r.fact}`));
    const scored = [];
    for (const rec of dormant) {
        if (activeKeys.has(`${rec.epistemicType}:${rec.fact}`)) continue;
        const strippedFact = rec.fact.replace(/^(?:【[^】]{1,12}】|\[[^\]]{1,12}\]|关于|据说|传闻)\s*/, '').trim();
        let score = 0;
        const factLower = strippedFact.toLowerCase();
        const holdersLower = rec.holders.map(h => h.toLowerCase());
        let specificHits = 0;
        for (const tok of tokens) {
            if (GENERIC_RECALL_TITLES_RE.test(tok)) continue;
            if (holdersLower.some(h => h.includes(tok) || tok.includes(h))) {
                score += 3;
                specificHits++;
            } else if (factLower.includes(tok)) {
                score += tok.length >= 3 ? 2 : 1;
                if (tok.length >= 3) specificHits++;
            }
        }
        // Penalize records that only hit short/generic tokens with no specific match.
        if (strippedFact.length <= 6 && specificHits === 0) score -= 2;
        if (score >= 2) {
            scored.push({ rec, score });
        }
    }
    return scored
        .sort((a, b) => (b.score - a.score) || (b.rec.floor - a.rec.floor))
        .slice(0, Math.max(1, Math.min(8, Number(limit) || 5)))
        .map(item => item.rec);
}

const DEATH_TAG_RE = /[\[\u3010]\s*(?:已故|死亡|陨落)\s*[:：]\s*([^\]\u3011\n]{1,160})[\]\u3011]/g;

export function normalizeDeathRecords(list = [], fallbackFloor = 0) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const name = String(raw.name || '').trim().slice(0, 32);
        if (!name || seen.has(name)) continue;
        seen.add(name);
        const traces = Array.isArray(raw.traces)
            ? raw.traces.map(t => String(t || '').trim().slice(0, 90)).filter(Boolean).slice(0, 6)
            : [];
        out.push({
            name,
            floor: Number.isInteger(Number(raw.floor)) ? Number(raw.floor) : fallbackFloor,
            revealed: raw.revealed !== false,
            traces,
        });
        if (out.length >= MAX_DEATH_RECORDS) break;
    }
    return out;
}

/**
 * Extracts explicit `[已故：角色名｜未目击｜遗愿/遗物：...]` records from Stage A text.
 * Unwitnessed (`未目击` / `幕后`) deaths are kept as `revealed: false` so main prose gets rumor framing instead of omniscience.
 */
export function mergeDeathRecords(previous = [], directorText = '', floorIndex = 0) {
    const map = new Map();
    const floorCap = Number.isInteger(Number(floorIndex)) ? Number(floorIndex) : Infinity;
    for (const rec of normalizeDeathRecords(previous, floorIndex)) {
        if (Number(rec.floor || 0) <= floorCap) map.set(rec.name, rec);
    }
    const text = String(directorText || '');
    DEATH_TAG_RE.lastIndex = 0;
    let m;
    while ((m = DEATH_TAG_RE.exec(text)) !== null) {
        const parts = m[1].split(/[｜|]/).map(p => p.trim()).filter(Boolean);
        if (parts.length === 0) continue;
        const name = parts[0].replace(/[（(].*$/, '').trim().slice(0, 32);
        if (!name) continue;
        let revealed = true;
        const traces = [];
        for (const part of parts.slice(1)) {
            if (/未目击|幕后|离场|未公开/.test(part)) {
                revealed = false;
            } else {
                const cleaned = part.replace(/^(?:遗愿|遗物|盘算|留痕|线索)\s*[:：]\s*/, '').trim();
                if (cleaned) traces.push(cleaned.slice(0, 90));
            }
        }
        const prev = map.get(name);
        if (prev) {
            const mergedTraces = [...new Set([...prev.traces, ...traces])].slice(0, 6);
            map.set(name, { ...prev, revealed: prev.revealed || revealed, traces: mergedTraces });
        } else {
            map.set(name, { name, floor: floorIndex, revealed, traces: traces.slice(0, 6) });
        }
    }
    return normalizeDeathRecords([...map.values()], floorIndex);
}

export function formatFactLedgerXml(ledger = [], {
    improvSeeds = [],
    evolvedTraits = [],
    stanceLedger = [],
    matureDelayedSeeds = [],
    deathRecords = [],
    longFormEvolutionEnabled = true,
    target = 'main',
} = {}) {
    const list = normalizeFactLedger(ledger);
    const evoOn = longFormEvolutionEnabled !== false;
    const traits = evoOn ? normalizeEvolvedTraits(evolvedTraits) : [];
    const stances = evoOn ? normalizeStanceLedger(stanceLedger) : [];
    const improvs = evoOn && target === 'stageA' ? normalizeImprovSeeds(improvSeeds) : [];
    const matures = evoOn && target === 'stageA' ? normalizeDelayedSeeds(matureDelayedSeeds) : [];
    const deaths = normalizeDeathRecords(deathRecords);
    if (list.length === 0 && traits.length === 0 && stances.length === 0 && improvs.length === 0 && matures.length === 0 && deaths.length === 0) {
        return '';
    }
    const typeLabel = { fact: '已证实', belief: '角色信念', hypothesis: '待验猜想' };
    const lines = ['<epistemic_fact_ledger>'];
    lines.push('【轻量硬事实与演化底账（随楼层回退，防长篇失忆、白板人物与全知穿帮）】');
    for (const r of list.slice(0, 16)) {
        const h = r.holders.length > 0 ? ` ｜ 知情：${r.holders.join('、')}` : '';
        lines.push(`- [${typeLabel[r.epistemicType] || '已证实'} · #${r.floor}] ${r.fact}${h}`);
    }
    if (deaths.length > 0) {
        const confirmed = deaths.filter(d => d.revealed);
        const unconfirmed = deaths.filter(d => !d.revealed);
        if (confirmed.length > 0) {
            lines.push('- 【已故人物铁律（严禁无交代复活重演，可留遗愿/遗物余波）】：');
            for (const d of confirmed.slice(0, 8)) {
                lines.push(`  · ${d.name}（#${d.floor}）${d.traces.length ? ` ｜ 留痕：${d.traces.join('；')}` : ''}`);
            }
        }
        if (unconfirmed.length > 0 && target === 'stageA') {
            lines.push(`- 【离场未目击变故（严禁无媒介全知，仅可按延迟转为传闻或空位线索）】：${unconfirmed.map(d => d.name).join('、')}`);
        }
    }
    if (traits.length > 0) {
        lines.push('- 【成型演化特质（优先覆写角色初始白板人设）】：');
        for (const t of traits) {
            lines.push(`  · [#${t.floor}] ${t.text}`);
        }
    }
    if (stances.length > 0) {
        const stanceItems = stances.map(s => `${s.name}=${s.stance}${s.lockedNotice ? `（${s.lockedNotice}）` : ''}`);
        lines.push(`- 【立场迟滞锁（恶化即生效，软化单轮至多 1 档，敌对禁嘴炮秒洗白）】：${stanceItems.join(' ； ')}`);
    }
    if (improvs.length > 0) {
        lines.push('- 【正文即兴新苗头（可顺势呼应放大，未接住可自然放行）】：');
        for (const imp of improvs.slice(0, 5)) {
            lines.push(`  · [#${imp.floor}] ${imp.text}`);
        }
    }
    if (matures.length > 0) {
        lines.push('- 【已成熟延时旧印（沉睡期满，仅作后台因果触发参考，无自然接口仍可暂缓）】：');
        for (const d of matures) {
            const tierSuffix = d.tier === 'long' ? ' · 跨阶段回响' : (d.tier === 'mid' ? ' · 中期回响' : '');
            lines.push(`  · [埋于 #${d.createdFloor}${tierSuffix}] ${d.text}`);
        }
    }
    lines.push('</epistemic_fact_ledger>');
    return lines.join('\n');
}

export function formatDormantRecallXml(recalled = []) {
    if (!Array.isArray(recalled) || recalled.length === 0) return '';
    const typeLabel = { fact: '已证实', belief: '角色信念', hypothesis: '待验猜想' };
    const lines = ['<dormant_vault_recall>'];
    lines.push('【休眠库自动召回（按当前实词/人物命中，平时 0 Token，仅供承接远期伏笔与旧案，勿强行一次性全塞入本章）】');
    for (const r of recalled.slice(0, 6)) {
        const h = r.holders?.length > 0 ? ` ｜ 知情：${r.holders.join('、')}` : '';
        lines.push(`- [${typeLabel[r.epistemicType] || '已证实'} · #${r.floor}] ${r.fact}${h}`);
    }
    lines.push('</dormant_vault_recall>');
    return lines.join('\n');
}
