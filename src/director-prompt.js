/**
 * Stage A Macro GM prompt builder, strict/lenient response parser, and spoiler-free inspector.
 * All validation rules and system instructions are configurable via user settings & presets.
 */

import { VERDICTS } from './state-store.js';
import { assemblePresetSystemPrompt, getActivePromptPreset } from './prompt-presets.js';
import { buildResponseFormatInstruction, extractTolerantXmlTag, normalizeResponseFormat, parseDirectorJson, parseRiskLevel, parseScoreInt, scrubXmlForJsonPrompt } from './response-format.js';

export const DIRECTOR_SECTION_DEFS = Object.freeze([
    { num: 1, label: '后台深锁·卷级主支线与三层钩子', minChars: 100 },
    { num: 2, label: '外部独立舞台·多势力与[X/Y]时钟', minChars: 80 },
    { num: 3, label: '伏笔动态轨·开放高能灵感池', minChars: 60 },
    { num: 4, label: '追更雷达·光谱与双向抓手', minChars: 60 },
    { num: 5, label: '人物弧光·成长淬炼舞台', minChars: 50 },
    { num: 6, label: '四维冷却·封锁与偏航缝合', minChars: 40 },
]);

export const AUDIT_SECTION_DEFS = Object.freeze([
    { num: 1, label: '追更看点与弃坑实证' },
    { num: 2, label: '四维重复与ΔState=0专审' },
    { num: 3, label: '双轨潮汐与场面光谱' },
    { num: 4, label: '人物立体度与主体尊严' },
    { num: 5, label: '上轮问责与重构裁决' },
]);

export class DirectorValidationError extends Error {
    constructor(message, issues = []) {
        super(message);
        this.name = 'DirectorValidationError';
        this.isValidationError = true;
        this.issues = Array.isArray(issues) ? issues : [String(message)];
    }
}

export const AUTOPILOT_STAGE_A_OVERRIDE = [
    '',
    '==================== 叙事主导权覆盖：半托管连载（代理模式） ====================',
    '用户已主动切换至【半托管连载模式】。本节仅覆盖前文“绝不规划主线走向/禁预排路线”的限制；社会位格、真实代价、零剧透、反自夸双轨评分、日常/亲密保护区与五项不可逆大抉择护栏依然全部有效。战斗协议仍由当前卡/世界书独立负责。',
    '',
    '1. 宏观卷纲与微观细纲的尺度分工（严禁混层）',
    '- 宏观卷纲（本轮写入 [1.]，紧凑高密度，绝不靠堆字膨胀）负责**多幕戏剧冲突结构与情绪拉扯曲线**，不要把单章级的“展现/铺垫/兑现/余波”四相标签机械硬套成死板卷纲格。',
    '- 单章复合四相（允许自由混合叠加，如展现兼铺垫、兑现收余波）留给 Stage B 单章排戏与疲劳雷达使用。',
    '',
    '2. [1.] 必建三层弹性长篇架构（核销即汰换，严禁只增不减）',
    '- 【全书大主线（2~4 句极简锚点）】：整本书的终极核心矛盾、情绪与审美承诺、长期悬顶大钩（留演化空间，不写死几十章细目）。',
    '- 【当前卷小主线 + 2~3 条并行支线】：本卷独立要解决的阶段核心命题，以及各自自带利益与转折、拒绝全塞同一反派的交织/对照支线。',
    '- 【多幕戏剧弧线（开放参考维度，绝非封闭填空菜单）】：借鉴经典戏剧力学理清情绪如何蓄压、拉扯再释放，以及转折与反转落在何处——可参考“目标与欲望 → 现实阻碍与压迫 → 挣扎试探与代价交换 → 阶段得失与局面升级 → 关键转折 / 表里双解反转 → 核心高潮爆发 → 新格局落定与钩连下一卷”的弹性推进逻辑，严禁套用固定章数配额或廉价平推爽文。',
    '- 【近景动态推进队列（眼前 2~4 章）】：只排眼下最实的 2~4 个节点，每项写明：节点编号 ｜ 在卷弧上的功能 ｜ 核心看点与情绪/权力位移 ｜ 待核销状态差 ΔState ｜ 钩连锚（不提前写死远景几十章防腐烂）。',
    '',
    '3. 4 向滚动改纲闭环与随时改纲主权（好纲为好戏让路）',
    '- 每轮定稿后先对照「上一版队列当前节点 vs 正文实写结果」，在 [1.] 或 [6.] 明确执行其一：① 达成即核销并滑向下一节点、补上新尾锚；② 未写透则加深或压缩，禁复演已写过的桥段；③ 若正文自然改道、角色碰撞出更妙火花或用户本轮输入明确换向，你拥有随时改纲主权——立刻在 [6.] 做客观因果缝合，并滚动重排后续队列乃至修正本卷弧线，绝不把故事硬拽回失效死纲；④ 若连续两轮 ≤5/10 或自检原卷纲平庸套路，果断 FULL_REBUILD 整卷换血。',
    '',
    '4. 不可逆大抉择与保护区底线',
    '- 即使处于半托管模式，除非剧情长期蓄势已水到渠成或用户/高权重编辑指令明示，否则不擅自替用户写死重要具名人物生死、永久阵营背叛、超凡途径定型、永久迁居或核心亲密关系不可逆锁死；若用户当前重心在深聊、日常或亲密，顺势保留缓冲与呼吸。',
].join('\n');

export const MULTI_POV_OFF_STAGE_A_OVERRIDE = [
    '',
    '==================== 视角选项覆盖：已关闭多视角切镜规划 ====================',
    '用户已在设置中关闭【多视角切镜规划】。本节覆盖前文所有关于 <camera> 多视角切镜、异地远景切入、旁观者焦深（焦深①/②/③）及多视角档位（档 1/档 2）的规划要求：',
    '- 本轮 [2.] 与 [5.] 严禁规划或标记任何 <camera> 切镜、他者视角切换或异地分镜；[2.] 仅维持后台独立势力、[X/Y] 时钟与客观因果推演，不派发切镜提案。',
    '- <director_audit> 不以“缺少多视角”或“未切镜”作为扣分项。',
    '- 前文关于 NPC 独立生活、正事日程、主动行为、三层钩子、零剧透与反重复的要求依然全部有效。',
].join('\n');

export function buildDirectorUserMessages(contextBundle = {}, { settings = {}, preset = null, mode = '' } = {}) {
    const activePreset = preset || getActivePromptPreset(settings);
    const baseSystemPrompt = assemblePresetSystemPrompt(activePreset, 'stageA');
    const isAutopilot = settings.narrativeMode === 'autopilot';
    const responseFormat = normalizeResponseFormat(settings.responseFormat);
    const isJson = responseFormat !== 'xml';
    let systemPrompt = isAutopilot ? `${baseSystemPrompt}\n${AUTOPILOT_STAGE_A_OVERRIDE}` : baseSystemPrompt;
    if (settings.enableMultiPov === false) systemPrompt = `${systemPrompt}\n${MULTI_POV_OFF_STAGE_A_OVERRIDE}`;
    if (settings.ignorePanelAndSkillMarkup === true) systemPrompt = `${systemPrompt}\n- 【视觉小说格式豁免（用户已启用）】：正文内合法出现的面板文字、结构化卡片（如 <action_info> / <char_info> / <item_info> / <task_info>）、<ruby> 注音、CSS 美化块及技能特效符号均属既定表现格式，严禁当作冗余噪音、游戏味出戏或扣分项。`;
    if (isJson) systemPrompt = scrubXmlForJsonPrompt(systemPrompt);
    const formatInstruction = buildResponseFormatInstruction('A', responseFormat);

    const modeNoteMap = isJson
        ? {
            genesis: '【任务模式：开局预推 GENESIS】请依据角色卡、世界书与已有开篇正文，在 JSON 字段 gm_director 中搭建首份实心、立体、零空壳的宏观导演笔记（含外部自主势力 + [X/Y] 时钟 + 主支线与长中短钩子；空白开局给中性起步分）。',
            rebuild: '【任务模式：强制整份推倒重构 FULL_REBUILD】请彻底审视上一轮笔记与近章正文，丢弃无聊、空壳或重复的旧构思，强制将 rebuild_verdict 设为 FULL_REBUILD 并重建一份高上限的新 gm_director 导演笔记。',
            auto: '【任务模式：定稿后常规演进与自由重构】请冷眼审视刚定稿的最新楼层与近章脉络：健康则 KEEP_EVOLVE，局部失衡则 PARTIAL_REWORK，空壳/重复/偏航则果断 FULL_REBUILD。',
        }
        : {
            genesis: '【任务模式：开局预推 GENESIS】请依据角色卡、世界书与已有开篇正文，搭建首份实心、立体、零空壳的 <gm_director>（含外部自主势力 + [X/Y] 时钟 + 主支线与长中短钩子；空白开局给中性起步分）。',
            rebuild: '【任务模式：强制整份推倒重构 FULL_REBUILD】请彻底审视上一轮笔记与近章正文，丢弃无聊、空壳或重复的旧构思，强制输出 <rebuild_verdict>FULL_REBUILD</rebuild_verdict> 并重建一份高上限的新 <gm_director>。',
            auto: '【任务模式：定稿后常规演进与自由重构】请冷眼审视刚定稿的最新楼层与近章脉络：健康则 KEEP_EVOLVE，局部失衡则 PARTIAL_REWORK，空壳/重复/偏航则果断 FULL_REBUILD。',
        };
    const sections = [modeNoteMap[contextBundle.mode] || modeNoteMap.auto];

    if (contextBundle.openingPhase === true || contextBundle.mode === 'genesis') {
        const pureChars = Number(contextBundle.openingPhaseChars) || 0;
        sections.push(
            `=== 本章阶段信号：展现期（开篇） ===\n当前累计净正文约 ${pureChars.toLocaleString('en-US')} 字，处于开篇展现与蓄能期，不计欠爽；但仍需严守垂直读感、剪辑律与原创度门槛。若为尚无正文的空白开局预推，给中性起步分（7/10，风险低或中）。`,
        );
    }
    if (contextBundle.bookTelemetry?.formattedXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.bookTelemetry.formattedXml) : contextBundle.bookTelemetry.formattedXml);
    }
    if (contextBundle.proseVoiceTelemetry?.formattedXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.proseVoiceTelemetry.formattedXml) : contextBundle.proseVoiceTelemetry.formattedXml);
    }
    const rawPrevScore = contextBundle.previousMeta?.appealScore;
    const hasPrevScore = rawPrevScore != null && String(rawPrevScore).trim() !== '';
    const prevScore = hasPrevScore ? Number(rawPrevScore) : NaN;
    const lowStreak = Number(contextBundle.consecutiveLowCount) || 0;
    if ((hasPrevScore && Number.isFinite(prevScore) && prevScore <= 5) || lowStreak >= 1) {
        sections.push(
            isJson
                ? `【连续低分重构红警】：上一轮看点分已低至 ${Number.isFinite(prevScore) ? `${prevScore}/10` : '≤5/10'}（连续低分计次：${Math.max(1, lowStreak)}）。若本轮仍停在 ≤5/10 的原地打转状态，必须将 rebuild_verdict 设为 FULL_REBUILD 整盘换血重塑。`
                : `【连续低分重构红警】：上一轮看点分已低至 ${Number.isFinite(prevScore) ? `${prevScore}/10` : '≤5/10'}（连续低分计次：${Math.max(1, lowStreak)}）。若本轮仍停在 ≤5/10 的原地打转状态，必须裁决 <rebuild_verdict>FULL_REBUILD</rebuild_verdict> 整盘换血重塑。`,
        );
    } else if (hasPrevScore && Number.isFinite(prevScore) && prevScore <= 6) {
        sections.push(
            `【中低分复盘要求】：上一轮只有 ${prevScore}/10，属于明确未达健康区间的成稿。必须从已落盘正文与已有审计证据中找出最影响阅读的原因，判断属于宏观铺排、近景落地、人物一致性、因果衔接还是读感节奏；在本轮评分中继续按证据如实打分，并把能从卷级逻辑调整的方向写明。不得把 6 分描述为顺跑，也不得用抬高分数替代改善。Stage A 只给宏观方向和成立条件，不能预写未来输入下的具体场景或人物动作。`,
        );
    }
    const scoreTrend = contextBundle.scoreTrend;
    if (scoreTrend?.declining === true && Number(scoreTrend.declineSteps) > 0) {
        const scoreTrace = Array.isArray(scoreTrend.scores)
            ? scoreTrend.scores.slice(0, 4).reverse().join('→')
            : '';
        sections.push(
            `【追更评分连续下滑诊断｜分数照实记录，不得抬分】近期已评楼层呈 ${scoreTrace || '连续下滑'}（连续下滑 ${scoreTrend.declineSteps} 次，共 ${scoreTrend.delta} 分）。先检查宏观规划、近景焦点、线索派发与实际正文读感之间的错位，找出最能解释下降的结构原因；分别标记本卷方向需调整的部分与 Stage B 应结合下一次真实输入执行的宽方向。只给卷级目标、因果条件、兑现窗口和风险，不给下一章固定场景、角色动作或结果；尊重未来输入与正文自然改道，不虚报分数改善。`,
        );
    }
    const effectiveRunMode = mode || contextBundle.mode || '';
    if (effectiveRunMode === 'skeptic_audit') {
        sections.push(
            '【质疑重审模式 · 保留既有伏笔与大纲骨架】：用户（读者）当前对近期成稿的追更质感或人物塑造存疑。**本轮严禁沿用上一轮的高分或 KEEP_EVOLVE 惯性，放下护短心态，以零情面重新冷眼审视正文**（重点核查：常驻角色是否干瘪工具化、关系进度是否低好感秒熟或无因果跳步、剧情是否套路平淡或强行顺风）；但**务必保留既有已埋设的伏笔、世界底牌与主线大纲骨架，不要像 FULL_REBUILD 那样推倒重写整卷或与前文脱节**。若确有明显短板，必须如实降分并把保留既有伏笔前提下的具体纠偏方向写清（供 Stage B 在下一章精准补血）。',
        );
    }
    if (contextBundle.cardSummary) {
        sections.push(`=== 当前角色/世界卡摘要 ===\n${contextBundle.cardSummary}`);
    }
    if (contextBundle.personaSummary) {
        sections.push(`=== {{user}} 设定档案（仅作底色边界，严禁预设其后续选择） ===\n${contextBundle.personaSummary}`);
    }
    if (contextBundle.worldbookBundle?.text) {
        const wb = contextBundle.worldbookBundle;
        sections.push(
            `=== 角色绑定世界书（蓝灯 ${wb.blueCount} 条 / 绿灯 ${wb.greenCount} 条，已跳过禁用 ${wb.skippedDisabled} / 代码 ${wb.skippedCode}） ===\n${wb.text}`,
        );
    }
    if (contextBundle.mvuSummary) {
        sections.push(`=== 当前状态变量快照（只读参考） ===\n${contextBundle.mvuSummary}`);
    }
    sections.push('卷级纠偏：若成稿暴露关键缺陷，把方向写成“应改变的叙事结果及其成立条件”，并说明读者届时能从什么变化看出改善。区分需要调整的长线与已经成立、应保留的部分。兑现窗口是叙事条件成熟的时段，不等于要求下一章引入陌生事件或兑现收益。');
    if (contextBundle.previousDirectorText) {
        const meta = contextBundle.previousMeta;
        const dirLabel = isJson ? 'gm_director 宏观笔记' : '<gm_director>';
        const label = meta
            ? `上一版 ${dirLabel}（基于 #${meta.floorIndex} 楼 Swipe #${meta.swipeId}，上轮裁决 ${meta.verdict}，评分 ${meta.appealScore ?? '未评'}）`
            : `上一版 ${dirLabel}`;
        const prevBody = isJson ? scrubXmlForJsonPrompt(contextBundle.previousDirectorText) : contextBundle.previousDirectorText;
        sections.push(`=== ${label}（非圣旨，可随时重构） ===\n${prevBody}`);
    } else {
        sections.push(`=== 上一版 ${isJson ? 'gm_director 宏观笔记' : '<gm_director>'} ===\n（无历史笔记，本轮首次搭建）`);
    }
    if (contextBundle.history?.text) {
        sections.push(`=== 最近已定稿正文脉络（楼层：${contextBundle.history.includedFloors.join(', ')}） ===\n${contextBundle.history.text}`);
    } else {
        sections.push('=== 最近已定稿正文脉络 ===\n（尚无已定稿正文，请基于开局设定预推）');
    }
    if (contextBundle.readerFeedbackXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.readerFeedbackXml) : contextBundle.readerFeedbackXml);
    }
    if (isAutopilot) {
        sections.push(
            '=== 本轮任务提醒：半托管连载模式已启用 ===\n请按系统尾段【半托管连载】协议，在 [1.] 维护“全书大主线 → 当前卷小主线与多幕冲突弧 → 近景 2~4 章动态排期”，并对上一版当前节点执行核销、加深、滚动改纲或整卷重构。',
        );
    }

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: sections.join('\n\n') },
        { role: 'system', content: `【宿主最终输出协议｜${responseFormat.toUpperCase()}】\n${formatInstruction}` },
    ];
}

function extractTag(text, tagName) {
    const tags = ['rebuild_verdict', 'appeal_score', 'dropoff_risk', 'director_audit', 'gm_director'];
    return extractTolerantXmlTag(text, tagName, tags).content;
}

export function normalizeVerdict(raw, mode = 'auto') {
    if (mode === 'rebuild') return VERDICTS.FULL_REBUILD;
    const upper = String(raw ?? '').trim().toUpperCase();
    if (upper.includes('FULL_REBUILD') || upper.includes('REBUILD')) return VERDICTS.FULL_REBUILD;
    if (upper.includes('PARTIAL_REWORK') || upper.includes('REWORK')) return VERDICTS.PARTIAL_REWORK;
    return VERDICTS.KEEP_EVOLVE;
}

export function appendValidationRetryFeedback(messages, issues = [], attempt = 1, responseFormat = 'xml') {
    if (!Array.isArray(messages) || messages.length === 0) return messages;
    const list = (Array.isArray(issues) && issues.length > 0) ? issues : ['输出格式或栏位不完整'];
    const notice = [
        `【系统格式校验退回 · 第 ${attempt} 次重试】`,
        `上一次输出未通过校验：${list.join('；')}。`,
        normalizeResponseFormat(responseFormat) === 'xml'
            ? '请重新完整输出全部 5 枚闭合顶层标签（<rebuild_verdict>、<appeal_score>、<dropoff_risk>、<director_audit> 1.~5.、<gm_director> [1.]~[6.] 且含 [X/Y] 外部势力时钟）。'
            : '请只输出合法 JSON 对象，完整包含 rebuild_verdict、appeal_score、dropoff_risk、director_audit、gm_director 五个字段；正文保留 1.~5. 审计和 [1.]~[6.] 导演栏位及 [X/Y] 时钟。',
    ].join('\n');

    const cloned = messages.map(m => ({ ...m }));
    for (let i = cloned.length - 1; i >= 0; i--) {
        if (cloned[i].role === 'user' && typeof cloned[i].content === 'string') {
            const stripped = cloned[i].content.replace(/\n\n【系统格式校验退回 · 第 \d+ 次重试】[\s\S]*$/, '');
            cloned[i].content = `${stripped}\n\n${notice}`;
            return cloned;
        }
    }
    cloned.push({ role: 'user', content: notice });
    return cloned;
}

const CN_SECTION_NUM_MAP = Object.freeze({ '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 });
const DIRECTOR_CLOCK_RE = /(?:[\[\u3010(（]\s*\d+\s*\/\s*\d+\s*[\]\u3011)）]|(?:时钟|进度|倒计时)\s*[:：]?\s*\d+\s*\/\s*\d+)/;

function extractKeyValueFallback(raw, tag) {
    const text = String(raw ?? '');
    if (tag === 'rebuild_verdict') {
        const m = /(?:^|\n)\s*(?:[-*]\s*)?(?:\*{1,2})?(?:rebuild[_-]?verdict|重构裁决|裁决)(?:\*{1,2})?\s*[:：]\s*(KEEP_EVOLVE|PARTIAL_REWORK|FULL_REBUILD)/i.exec(text);
        return m ? m[1].toUpperCase() : '';
    }
    if (tag === 'appeal_score') {
        const m = /(?:^|\n)\s*(?:[-*]\s*)?(?:\*{1,2})?(?:appeal[_-]?score|追更评分|追更看点分|看点分|评分)(?:\*{1,2})?\s*[:：]\s*([^\n]{1,24})/i.exec(text);
        return m ? m[1].trim() : '';
    }
    if (tag === 'dropoff_risk') {
        const m = /(?:^|\n)\s*(?:[-*]\s*)?(?:\*{1,2})?(?:dropoff[_-]?risk|弃坑风险|风险等级)(?:\*{1,2})?\s*[:：]\s*([^\n]{1,24})/i.exec(text);
        return m ? m[1].trim() : '';
    }
    return '';
}

function measureDirectorSectionChars(dir) {
    const headerRe = /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:[-*]\s+)?(?:[\[\u3010]\s*([1-6一二三四五六])\s*(?:[.．、:：\s][^\r\n\]\u3011]*)?[\]\u3011]|([1-6一二三四五六])\s*[.．、:：]\s*[^\r\n]{1,40})(?:\*{1,2})?/g;
    const markers = [];
    let m;
    while ((m = headerRe.exec(dir)) !== null) {
        const token = m[1] || m[2];
        const num = CN_SECTION_NUM_MAP[token] || Number(token);
        if (num >= 1 && num <= 6) {
            markers.push({ num, start: m.index, bodyStart: m.index + m[0].length });
        }
    }
    const map = new Map();
    for (let i = 0; i < markers.length; i++) {
        const cur = markers[i];
        const end = i + 1 < markers.length ? markers[i + 1].start : dir.length;
        const body = dir.slice(cur.bodyStart, end).replace(/^[（(][^）)\n]{0,40}[）)]\s*/, '').trim();
        map.set(cur.num, (map.get(cur.num) || 0) + body.length);
    }
    return map;
}

export function parseAndValidateDirectorResponse(rawText, {
    mode = 'auto',
    reasoningText = '',
    previousAppealScore = null,
    lenient = false,
    finishReason = '',
    maxTokens = null,
    responseFormat = 'xml',
} = {}) {
    const rawOriginal = String(rawText ?? '').trim();
    const raw = rawOriginal.replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi, '').trim();
    if (!raw) {
        const fr = String(finishReason || '').trim().toLowerCase();
        const rLen = String(reasoningText ?? '').trim().length;
        const maxLabel = Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0 ? String(Math.floor(Number(maxTokens))) : '当前';
        let detail = '';
        if (fr === 'content_filter') {
            detail = 'finish_reason=content_filter，上游触发内容审核拦截';
        } else if (fr === 'length' || rLen > 0) {
            detail = `finish_reason=${fr || 'none'}，思考=${rLen}字，可能 maxTokens=${maxLabel} 被思考耗尽（建议切 60000 档或降 reasoning_effort）`;
        } else if (rawOriginal.length > 0) {
            detail = `原始=${rawOriginal.length}字，全部在 <think> 标签内`;
        } else {
            detail = `finish_reason=${fr || 'none'}，上游返回 0 字正文（可能为空包/限流或审核静默拦截）`;
        }
        throw new DirectorValidationError(`外部导演返回空响应（${detail}）`, [detail]);
    }

    const requiredTags = ['rebuild_verdict', 'appeal_score', 'dropoff_risk', 'director_audit', 'gm_director'];
    const extracted = {};
    const issues = [];
    const fallbackWarnings = [];
    const fr = String(finishReason || '').trim().toLowerCase();
    const rLen = String(reasoningText ?? '').trim().length;
    const maxLabel = Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0 ? String(Math.floor(Number(maxTokens))) : '当前';
    if (normalizeResponseFormat(responseFormat) !== 'xml') {
        try {
            const value = parseDirectorJson(raw);
            extracted.rebuild_verdict = value.rebuild_verdict;
            extracted.appeal_score = String(value.appeal_score);
            extracted.dropoff_risk = value.dropoff_risk;
            extracted.director_audit = value.director_audit;
            extracted.gm_director = value.gm_director;
        } catch (error) {
            const xmlExtracted = {};
            for (const tag of requiredTags) {
                xmlExtracted[tag] = extractTolerantXmlTag(raw, tag, requiredTags);
            }
            const hasXmlFallback = xmlExtracted.gm_director.found
                && xmlExtracted.gm_director.content.trim().length > 0
                && (lenient || xmlExtracted.director_audit.found || xmlExtracted.appeal_score.found);
            if (hasXmlFallback) {
                for (const tag of requiredTags) {
                    if (!xmlExtracted[tag].found && !lenient) issues.push(`未找到 <${tag}> 标签内容`);
                    extracted[tag] = xmlExtracted[tag].content;
                }
                fallbackWarnings.push('JSON 模式收到 XML 导演响应，已自动兜底提取');
            } else {
                throw new DirectorValidationError(`JSON 回复结构无效（${error.message}）`, [error.message]);
            }
        }
    } else for (const tag of requiredTags) {
        const extractedTag = extractTolerantXmlTag(raw, tag, requiredTags);
        if (!extractedTag.found) {
            const kvRescued = extractKeyValueFallback(raw, tag);
            if (kvRescued) {
                extracted[tag] = kvRescued;
                fallbackWarnings.push(`未找到 <${tag}> 标签，已从「键: 值」行自动兜底提取`);
            } else {
                if (!lenient) issues.push(`未找到 <${tag}> 标签内容`);
                extracted[tag] = '';
            }
        } else {
            extracted[tag] = extractedTag.content;
        }
    }

    if (lenient) {
        const directorText = extracted.gm_director || raw;
        const auditText = extracted.director_audit || '';
        const appealScore = parseScoreInt(extracted.appeal_score);
        const cleanRisk = parseRiskLevel(extracted.dropoff_risk);
        const dropoffRisk = ['低', '中', '高'].includes(cleanRisk)
            ? cleanRisk
            : (appealScore !== null && appealScore <= 4 ? '高' : '');
        const verdict = normalizeVerdict(extracted.rebuild_verdict, mode);
        return {
            directorText,
            auditText,
            reasoningText: String(reasoningText ?? '').trim(),
            verdict,
            appealScore,
            dropoffRisk,
            warnings: extracted.gm_director ? fallbackWarnings : [...fallbackWarnings, '宽松模式：未检测到 <gm_director>，已按全文保存'],
        };
    }

    const directorText = extracted.gm_director;
    const auditText = extracted.director_audit;

    if (directorText) {
        if (directorText.length < 180) {
            issues.push(`<gm_director> 内容过短（${directorText.length} 字）`);
        }
        const secMap = measureDirectorSectionChars(directorText);
        const missingSections = [];
        for (const num of [1, 2, 3, 4, 5, 6]) {
            if (!secMap.has(num)) missingSections.push(`[${num}.]`);
        }
        if (missingSections.length > 0) {
            issues.push(`<gm_director> 缺少栏位：${missingSections.join('、')}`);
        }
        const hollowMatches = (directorText.match(/(?:真相|动机|底牌|阴谋)继续深锁|继续深锁待揭|动机未明待定|敬请期待/g) || []).length;
        if (hollowMatches >= 1) {
            issues.push(`检出空壳占位词（${hollowMatches} 处）`);
        }
        if (!DIRECTOR_CLOCK_RE.test(directorText)) {
            issues.push('<gm_director> 缺少外部势力 [X/Y] 离散推进时钟');
        }
    }

    if (auditText) {
        const cnAudit = ['', '一', '二', '三', '四', '五'];
        const missingAudit = [];
        for (const num of [1, 2, 3, 4, 5]) {
            const re = new RegExp(`(?:^|\\n)\\s*(?:#{1,4}\\s*)?(?:[-*+]\\s+)?(?:\\*{1,2})?(?:[\\[\\u3010(（]?${num}[\\]\\u3011)）]?|${cnAudit[num]})\\s*[.．、）)\\]\\u3011:：]`);
            if (!re.test(auditText)) missingAudit.push(`${num}.`);
        }
        if (missingAudit.length > 0) {
            issues.push(`<director_audit> 缺少审计项：${missingAudit.join('、')}`);
        }
    }

    const scoreNum = parseScoreInt(extracted.appeal_score);
    if (!extracted.appeal_score || !Number.isInteger(scoreNum) || scoreNum < 1 || scoreNum > 10) {
        issues.push(`<appeal_score> 须为 1~10 整数（实得 "${String(extracted.appeal_score || '').slice(0, 12)}"）`);
    }
    const cleanRisk = parseRiskLevel(extracted.dropoff_risk);
    if (!extracted.dropoff_risk || !['低', '中', '高'].includes(cleanRisk)) {
        issues.push(`<dropoff_risk> 须为 低/中/高（实得 "${String(extracted.dropoff_risk || '').slice(0, 12)}"）`);
    }

    if (issues.length > 0) {
        const finalIssues = [...issues];
        if (fr === 'length') {
            finalIssues.unshift(`疑似输出被截断（finish_reason=length，当前 maxTokens=${maxLabel}，思考=${rLen}字，建议调大上限或降 reasoning_effort）`);
        } else if (fr === 'content_filter') {
            finalIssues.unshift('上游触发内容审核截断（finish_reason=content_filter）');
        }
        throw new DirectorValidationError(`结构校验未通过（${finalIssues.join('；')}）`, finalIssues);
    }

    const verdict = normalizeVerdict(extracted.rebuild_verdict, mode);
    const appealScore = Math.min(10, Math.max(1, scoreNum));
    let dropoffRisk = cleanRisk;
    if (appealScore <= 4) dropoffRisk = '高';

    const escalationIssues = [];
    if (appealScore <= 4 && verdict === VERDICTS.KEEP_EVOLVE) {
        escalationIssues.push('评分 ≤4/10 时严禁裁决 KEEP_EVOLVE，须至少 PARTIAL_REWORK 或 FULL_REBUILD');
    }
    const prevScoreNum = previousAppealScore != null && previousAppealScore !== '' ? Number(previousAppealScore) : NaN;
    if (Number.isFinite(prevScoreNum) && prevScoreNum <= 5 && appealScore <= 5 && verdict !== VERDICTS.FULL_REBUILD) {
        escalationIssues.push(`连续两轮低分（${prevScoreNum}/10 → ${appealScore}/10）须裁决 FULL_REBUILD`);
    }
    if (escalationIssues.length > 0) {
        throw new DirectorValidationError(`结构校验未通过（${escalationIssues.join('；')}）`, escalationIssues);
    }

    return {
        directorText,
        auditText,
        reasoningText: String(reasoningText ?? '').trim(),
        verdict,
        appealScore,
        dropoffRisk,
        warnings: fallbackWarnings,
    };
}

export function inspectDirectorHealth(snapshot, rules = {}) {
    if (!snapshot || !String(snapshot.directorText ?? '').trim()) {
        return {
            hasSnapshot: false,
            directorChars: 0,
            auditChars: 0,
            reasoningChars: 0,
            sectionsPresent: 0,
            sectionsTotal: DIRECTOR_SECTION_DEFS.length,
            directorSections: DIRECTOR_SECTION_DEFS.map(d => ({ ...d, present: false, chars: 0, ok: false })),
            auditPresent: 0,
            auditTotal: AUDIT_SECTION_DEFS.length,
            clockCount: 0,
            hollowHits: 0,
            panelStatLeaks: 0,
            offscreenLeaks: 0,
            bareProtagLeaks: 0,
            scoreRiskConsistent: true,
            overallOk: false,
        };
    }

    const dir = String(snapshot.directorText ?? '');
    const audit = String(snapshot.auditText ?? '');
    const reasoning = String(snapshot.reasoningText ?? '');
    const checkPanelStats = Boolean(rules.blockPanelStats);
    const checkOffscreen = Boolean(rules.blockOffscreenWords);
    const checkBareProtag = Boolean(rules.blockBareProtag);

    const sectionMap = measureDirectorSectionChars(dir);

    const directorSections = DIRECTOR_SECTION_DEFS.map(def => {
        const present = sectionMap.has(def.num);
        const chars = sectionMap.get(def.num) || 0;
        return { ...def, present, chars, ok: present && chars >= def.minChars };
    });
    const sectionsPresent = directorSections.filter(s => s.present).length;

    const cnAudit = ['', '一', '二', '三', '四', '五'];
    let auditPresent = 0;
    for (const def of AUDIT_SECTION_DEFS) {
        const re = new RegExp(`(?:^|\\n)\\s*(?:#{1,4}\\s*)?(?:[-*+]\\s+)?(?:\\*{1,2})?(?:[\\[\\u3010(（]?${def.num}[\\]\\u3011)）]?|${cnAudit[def.num]})\\s*[.．、）)\\]\\u3011:：]`);
        if (re.test(audit)) auditPresent++;
    }

    const clockCount = (dir.match(new RegExp(DIRECTOR_CLOCK_RE.source, 'g')) || []).length;
    const hollowHits = (dir.match(/(?:真相|动机|底牌|阴谋)继续深锁|继续深锁待揭|动机未明待定|敬请期待/g) || []).length;
    const panelStatLeaks = checkPanelStats ? (dir.match(/\b(?:EXP|HP|MP|SP|Lv\.?\s*\d+)\b/gi) || []).length : 0;
    const offscreenLeaks = checkOffscreen ? (dir.match(/玩家|<input>|回合指令|游戏回合/g) || []).length : 0;
    const protagAllowedRe = /去主角化|无主角光环|主角光环|主角中心/g;
    const bareProtagLeaks = checkBareProtag ? (dir.replace(protagAllowedRe, '').match(/主角/g) || []).length : 0;
    const score = snapshot.appealScore;
    const scoreRiskConsistent = !(score != null && score <= 4 && snapshot.dropoffRisk !== '高');

    const overallOk = sectionsPresent === DIRECTOR_SECTION_DEFS.length
        && auditPresent === AUDIT_SECTION_DEFS.length
        && clockCount >= 1
        && hollowHits === 0
        && panelStatLeaks === 0
        && offscreenLeaks === 0
        && bareProtagLeaks === 0
        && scoreRiskConsistent;

    return {
        hasSnapshot: true,
        directorChars: dir.length,
        auditChars: audit.length,
        reasoningChars: reasoning.length,
        sectionsPresent,
        sectionsTotal: DIRECTOR_SECTION_DEFS.length,
        directorSections,
        auditPresent,
        auditTotal: AUDIT_SECTION_DEFS.length,
        clockCount,
        hollowHits,
        panelStatLeaks,
        offscreenLeaks,
        bareProtagLeaks,
        scoreRiskConsistent,
        overallOk,
    };
}
