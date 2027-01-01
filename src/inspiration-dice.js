/**
 * 7-Flavor Breakthrough Inspiration Dice (1 Steady / 1 Twist / 1 Breakthrough).
 * Generates 3 mutually exclusive spoiler-free candidate cards tailored to active
 * story context, Flavor Mixer hard bans, and Swap-Test anti-generic checks.
 */

export const INSPIRATION_FLAVORS = Object.freeze([
    { id: 'auto', name: '🎲 随机盲盒', desc: '由模型按当前戏气自行混搭最有化学反应的方向' },
    { id: 'daily_ripple', name: '日常微澜', desc: '人物反差、配角私生活、旧事回响与笑中带暖的意外' },
    { id: 'spark_intimacy', name: '心动与亲密', desc: '按真实关系刻度生长的暧昧试探、偏爱细节与独处契机' },
    { id: 'fate_twist', name: '命运变数', desc: '意外合作、计划卡壳、认知错位与两难资源取舍' },
    { id: 'dark_undercurrent', name: '暗面与阴影', desc: '体面人的凉薄私心、隐秘利益交换与令人发凉的违和细节' },
    { id: 'wonder_farwave', name: '奇观与远浪', desc: '打破眼前尺度的世界异象、远景圈滞后碎片与旧物新解' },
    { id: 'poignant_heart', name: '戳心动容', desc: '克制的遗憾、隐秘付出、底线尊严与不狗血的情感撞击' },
    { id: 'instant_shift', name: '即时微变', desc: '严锁眼前正在发生的场景（战斗出战术变数，深聊出潜台词破绽）' },
]);

export function buildInspirationDiceMessages({
    flavorIds = ['auto'],
    directorSummary = '',
    recentProse = '',
    flavorProfileXml = '',
    avoidList = [],
    cardSummary = '',
} = {}) {
    const selected = (Array.isArray(flavorIds) && flavorIds.length > 0 ? flavorIds : ['auto'])
        .map(id => INSPIRATION_FLAVORS.find(f => f.id === id))
        .filter(Boolean);
    const chosenText = selected.length > 0
        ? selected.map(f => `${f.name}（${f.desc}）`).join('；')
        : INSPIRATION_FLAVORS[0].name;

    const systemPrompt = [
        '你是长篇连载小说的【破壁灵感顾问】，任务是为下一幕提供 3 张互斥、可介入、绝不剧透后台底牌的剧情火花候选卡。',
        '必须严格执行「1 稳 · 1 拐 · 1 破壁」梯度发散：',
        '- card_a（顺势稳妥）：最贴合当前戏气与人物关系的自然好戏；',
        '- card_b（非 A→B 折光）：出乎意料但回想严丝合缝的第三方变量、认知错位或利益反折；',
        '- card_c（强破壁 · 意料之外）：先显式写出「已毙第一反应俗套」，强制淘汰同类题材最眼熟的陈旧公式，改从被忽略的旧物件、冷门配角执念、世界底层潜规则或远景圈滞后微痕里长出令人拍案叫绝的原生切口。',
        '硬性质量红线：',
        '1. 每张卡须通过 Swap-Test（换个角色/换个世界是否依然成立？若依然成立说明太泛，立刻重写贴死在场人物与环境）；',
        '2. 严禁空壳开场（只写敲门、天气突变、莫名来信、无名响声）；严禁替 {{user}} 做决定或写死结果；',
        '3. 严禁违反 <story_flavor_profile> 中任何负向绝对避雷项；严禁剧透后台 [1.] 未揭底牌；',
        '4. 仅输出合法 JSON，不要 Markdown 代码块围栏或额外寒暄：',
        '{"cards":[{"slot":"steady","tag":"顺势稳妥","title":"6~12字标题","summary":"一句无剧透看点简介","entry":"1~2句具体可介入的起手契机（说明为何是现在/为何是这个人）","caution":"可选风险或已毙俗套"},{"slot":"twist","tag":"非A→B折光","title":"...","summary":"...","entry":"...","caution":"..."},{"slot":"breakthrough","tag":"强破壁","title":"...","summary":"...","entry":"...","caution":"已毙：... → 改用：..."}]}',
    ].join('\n');

    const parts = [
        `【本次请求风味】：${chosenText}`,
    ];
    if (flavorProfileXml) parts.push(flavorProfileXml);
    if (cardSummary) parts.push(`【角色与世界核心摘要】\n${String(cardSummary).slice(0, 2600)}`);
    if (directorSummary) parts.push(`【当前前台可参考局势与独立线索（不含底牌剧透）】\n${String(directorSummary).slice(0, 2800)}`);
    if (recentProse) parts.push(`【近期正文节选】\n${String(recentProse).slice(0, 3200)}`);
    if (Array.isArray(avoidList) && avoidList.length > 0) {
        parts.push(`【避重清单（本轮勿重复以下弃用候选）】\n- ${avoidList.slice(0, 8).join('\n- ')}`);
    }

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: parts.join('\n\n') },
    ];
}

function extractJsonObject(raw) {
    const s = String(raw ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let searchFrom = 0;
    let foundAny = false;
    while (searchFrom < s.length) {
        const start = s.indexOf('{', searchFrom);
        if (start < 0) break;
        foundAny = true;
        let depth = 0;
        let inStr = false;
        let esc = false;
        for (let i = start; i < s.length; i++) {
            const ch = s[i];
            if (inStr) {
                if (esc) esc = false;
                else if (ch === '\\') esc = true;
                else if (ch === '"') inStr = false;
                continue;
            }
            if (ch === '"') inStr = true;
            else if (ch === '{') depth++;
            else if (ch === '}') {
                depth--;
                if (depth === 0) {
                    try {
                        const parsed = JSON.parse(s.slice(start, i + 1));
                        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.cards)) return parsed;
                    } catch {
                        // Try subsequent JSON object block.
                    }
                    break;
                }
            }
        }
        searchFrom = start + 1;
    }
    if (!foundAny) throw new Error('灵感骰子返回中未找到 JSON 对象');
    throw new Error('灵感骰子返回 JSON 未正确闭合或缺少 cards 列表');
}

export function parseInspirationDiceResponse(rawText) {
    const obj = extractJsonObject(rawText);
    const list = Array.isArray(obj?.cards) ? obj.cards : [];
    if (list.length === 0) throw new Error('灵感骰子未返回 cards 候选列表');
    const slotOrder = ['steady', 'twist', 'breakthrough'];
    const tagFallback = ['顺势稳妥', '非A→B折光', '强破壁'];
    const cards = list.slice(0, 3).map((item, i) => {
        const title = typeof item?.title === 'string' ? item.title.trim() : '';
        const entry = typeof item?.entry === 'string' ? item.entry.trim() : '';
        if (!title || !entry) throw new Error(`第 ${i + 1} 张灵感卡缺少有效的字符串 title 或 entry`);
        return {
            id: `spark_${Date.now().toString(36)}_${i}`,
            slot: typeof item?.slot === 'string' ? item.slot : (slotOrder[i] || 'twist'),
            tag: typeof item?.tag === 'string' ? item.tag : (tagFallback[i] || '灵感'),
            title: title.slice(0, 40),
            summary: (typeof item?.summary === 'string' ? item.summary : title).trim().slice(0, 120),
            entry: entry.slice(0, 320),
            caution: (typeof item?.caution === 'string' ? item.caution : '').trim().slice(0, 220),
        };
    });
    return { cards };
}

/**
 * Builds a scene-locked one-shot "instant shift" prompt strictly anchored to what is happening
 * right now (combat → tactical beat, deep talk → subtext crack, date → interaction spark).
 * Zero new subplots, throwaway after one use.
 */
export function buildInstantShiftMessages({
    recentProse = '',
    userInput = '',
    flavorProfileXml = '',
    avoidList = [],
} = {}) {
    return buildInspirationDiceMessages({
        flavorIds: ['instant_shift'],
        directorSummary: '【即时锁场模式】：严禁引入外来新角色或新支线；仅围绕眼前正在发生的对话/战斗/约会/调查给出 3 个马上就能用上的小变化，用完即丢。',
        recentProse: `${String(userInput || '').slice(0, 400)}\n${String(recentProse || '').slice(-2600)}`,
        flavorProfileXml,
        avoidList,
    });
}

export function formatSelectedSparkXml(card) {
    if (!card || !card.entry) return '';
    // Keep only positive native direction for Stage B (strip rejected cliché prefix to prevent priming).
    const cleanCaution = String(card.caution || '').replace(/已毙[^→]*→\s*(?:改用[:：]?\s*)?/g, '').trim();
    return [
        '<selected_inspiration_spark priority="preferred_hook">',
        `【本轮选定灵感火花 · ${card.tag || '灵感'}】${card.title}`,
        `- 切入契机：${card.entry}`,
        cleanCaution ? `- 切入提示：${cleanCaution}` : '',
        '- 执行边界：作为优先考虑的自然起手契机，严守硬事实、人物动机、位格逻辑与五项不可逆战略抉择护栏；若与承重墙（<load_bearing_walls>）或已打回黑名单（<rejected_drafts>）冲突，一律以后两者为准；若用户本轮输入明显指向别处或直接否定该切口，立刻作废不硬拽，绝不替 {{user}} 决定选择。',
        '</selected_inspiration_spark>',
    ].filter(Boolean).join('\n');
}
