/**
 * Stage A Macro GM prompt builder, strict/lenient response parser, and spoiler-free inspector.
 * All validation rules and system instructions are configurable via user settings & presets.
 */

import { VERDICTS } from './state-store.js';
import { extractFlavorTailAnchorFromXml, hasNegativeHardNsfw, hasPositiveFlavorNsfw } from './flavor-mixer.js';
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

export const CANON_DIVERGENCE_STAGE_A_OVERRIDE = [
    '',
    '==================== 题材模式覆盖：同人 / 原著分岔演绎 ====================',
    '用户已开启【同人 / 原著分岔模式】。本卡包含既定原著时间线或既有命运节点，请按真实蝴蝶效应推演：',
    '- 在 [1.] 与 [2.] 中区分三类轨迹：① **已改写原著锚点**（已被当前正文实际改变的生死、结盟、事件或关系）；② **蝴蝶连锁后果**（因改写而自然波及的各方利益、势力布局与角色新动机，绝不为了强圆原著结局硬拽剧情回死线）；③ **仍在惯性推进的原著大势**（尚未受 {{user}} 干扰的远端原著事件仍按原时间线与因果潜行，直到产生真实交叉）。',
    '- 严守原著世界观力量体系与人物性格底色：原著角色不会因为蝴蝶效应突然降智或违背核心执念，只会在新的信息与处境下作出符合其本性的新选择。',
].join('\n');

export const NSFW_SLOW_BURN_STAGE_A_OVERRIDE = [
    '',
    '==================== 节奏偏好覆盖：亲密戏慢放深拍（仅限真亲密/重大情感破壁重头戏） ====================',
    '用户已主动开启【亲密戏慢放深拍】。本条**仅在真正进入新鲜亲密/暧昧重头戏或重大情感破壁场次时生效**：允许连续 1~3 章及以上停留在同一晚慢慢写透心理松防与身体细节，评分与压时审计绝不因此扣分，并可合法顺延本卷预估体量。**普通正事问答、赶路、休整或非亲密场景不受本条保护，照常按双轨时间呼吸律利落推进，严禁借此把两分钟常规对话拖成整章。**',
].join('\n');

export const EROTIC_SPECIALIZATION_STAGE_A_OVERRIDE = [
    '',
    '==================== 题材基调特化：色色特化模式（高密度福利 × 零降智不白给） ====================',
    '用户已主动开启【色色特化模式】。本轮严格按「视觉/情境色气供给 × 独立人格与好感防线」双轨正交规划大纲与评分：',
    '- 【轨道 A · 高密度感官与情境福利】：在不打断正事与主线因果的前提下，主动提高全书的感官魅力、福利密度与刺激/禁忌张力——① 常态层面放大角色外貌体态、服饰剪裁贴合感、气息温差与视线拉锯的镜头存在感；② 情境层面顺着角色真实独立日程、空间交汇、私密/半公开边缘与身份位格落差，高频自然长出新鲜不重样的福利契机与禁忌刺激（严禁依赖天降降智巧合硬凑廉价意外，亦严禁反复复用同一老套桥段）。不要求必须先走完漫长告白线才允许高浓度视觉或情境福利。',
    '- 【轨道 B · 智商、性格与好感防线零松动】：高密度福利与色气特写绝不等于剧情降智、绝不等于普通好感角色无因果一秒倒贴白给、绝不扭曲任何角色原本的性格骨头与立场；角色在福利瞬间或禁忌贴近中的反应（冷眼戒备、恼羞反制、不动声色拿捏、克制遮掩或顺势反逗）须 100% 符合其原性格、好感阶段与社会位格，借“强烈诱惑撞上真实防线”榨出高阶反差刺激。',
    '- 【审计与避雷边界】：评分与反套路审计绝不将高密度色气福利判为“低俗注水”，但严格毙掉千篇一律的套路复读与全员降智倒贴；临界不可逆核心关系升级仍留待 {{user}} 拍板；且仍 100% 严守 <story_flavor_profile> 中所有负向硬避雷项（≤-70%），禁忌张力绝不触碰用户明令拉黑的雷区。',
].join('\n');

export const EROTIC_SPECIALIZATION_STAGE_A_COMPACT_SYNERGY = [
    '',
    '==================== 题材基调协同：色色特化模式（已与风味盘融合去重） ====================',
    '- 【双轨正交协同】：在风味盘亲密张力牵引之上，常态保持高密度视觉与情境色气供给（外貌体态、服饰剪裁、气息距离与身份位格落差），同时智商、性格骨头、好感防线与负向硬避雷零松动——不降智、不无因果一秒倒贴，临界核心亲密升级留待 {{user}} 拍板。',
].join('\n');

export const EROTIC_SPECIALIZATION_STAGE_A_SUPPRESSED_NOTICE = '- 【色色特化让位硬避雷】：当前风味盘已对亲密张力/NSFW 启用硬避雷（≤-70%），本轮暂停色色特化覆盖，严格优先服从硬避雷要求。';

export function buildFateMilestoneStageAOverride(isJson = false) {
    const fmtLine = isJson
        ? '- JSON 格式：额外可选字段 `"fate_milestone": { "tier": "none|minor|bond|main|volume", "amount": 0, "key": "档位_对象或事件_阶段", "reason": "已落盘事实证据≤40字" }`'
        : '- XML 格式：`<fate_milestone tier="none|minor|bond|main|volume" amount="0" key="档位_对象或事件_阶段">已落盘事实证据≤40字</fate_milestone>`';
    return [
        '',
        '==================== 奇遇里程碑成就判奖（后台可选协议） ====================',
        '当前已开启「沉浸里程碑成就模式」。请仅依据刚落盘正文已经真实完成的结果，额外附带一个可选判奖结果（缺省视为 none，绝不影响常规评分与大纲输出）：',
        fmtLine,
        '- 四档克制口径（未真正结案则写 none）：',
        '  - `minor`（1 枚）：完整收束一条独立支线、揭开关键真相或了结具体困局。',
        '  - `bond`（1~2 枚）：经前文真实铺垫促成的重要关系质变（破冰成挚友/至交评 1；生死托付/告白确立恋爱评 2），同一对象同阶仅评一次。',
        '  - `main`（3 枚）：阶段性主线冲突彻底清算或重大阴谋落幕。',
        '  - `volume`（5~6 枚）：整卷核心漩涡彻底完结并进入跨卷过渡。',
        '- 防刷与命名边界：接任务、预告、口头承诺、无铺垫秒熟、梦境、番外、小剧场及已在历史已结算里程碑清单（若存在）中领过奖的事件或同人同阶关系一律填 `none`，严禁换名或换 key 重报；`key` 请使用稳定语义键（如 `bond_周砚_挚友`、`minor_蓝釉账本失窃`）。仅向后台记录客观事实证据，不在正文或对白中提及抽卡与奖励。',
    ].join('\n');
}

export const FATE_MILESTONE_STAGE_A_OVERRIDE = buildFateMilestoneStageAOverride(false);

export function buildChapterReviewStageAHint(isJson = false) {
    const fmtLine = isJson
        ? '- JSON 格式：额外可选字段 `"chapter_review": "≤100字无剧透单楼短评"`'
        : '- XML 格式：`<chapter_review>≤100字无剧透单楼短评</chapter_review>`';
    return [
        '',
        '==================== 无剧透单楼主编短评（后台可选协议） ====================',
        '请在常规输出末尾附带一句给读者看的单楼短评（100 字以内），仅评论刚定稿这一章已呈现的阅读质感、节奏、人物互动亮点或具体短板，严禁剧透任何后台伏笔、势力暗线或未发生情节：',
        fmtLine,
    ].join('\n');
}

export function parseChapterReviewPayload(rawText, jsonObj = null) {
    let val = '';
    if (jsonObj && typeof jsonObj === 'object' && typeof jsonObj.chapter_review === 'string') {
        val = jsonObj.chapter_review;
    } else {
        const text = String(rawText ?? '');
        const m = /<chapter_review\b[^>]*>([\s\S]*?)<\/chapter_review\s*>/i.exec(text);
        if (m) val = m[1] || '';
    }
    const clean = String(val || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean.length > 100 ? `${clean.slice(0, 99)}…` : clean;
}

export function buildFateCardStatusStageAHint(isJson = false) {
    const fmtLine = isJson
        ? '- JSON 格式：额外可选字段 `"fate_card_status": { "A029": { "status": "deferred|seeding|active|resolved", "anchor": "可选真名·身份或地标·#楼层" } }`（也可简写 `"A029": "seeding"`）'
        : '- XML 格式：`<fate_card_status id="A029" anchor="可选真名·身份或地标·#楼层">deferred|seeding|active|resolved</fate_card_status>`（非铸核卡可省略 anchor）';
    return [
        '',
        '==================== 命运王牌 / 奇遇卡消化状态回执（后台可选协议） ====================',
        '本轮存在激活中的 `<active_fate_card>`。请依据刚落盘的正文客观判断每张卡的当前火候，为每张卡各输出一条可选回执（缺失默认视作 deferred，避免误吞未演入的卡）：',
        fmtLine,
        '- 四态判定口径：',
        '  - `deferred`（静候窗口）：本楼正处战斗/亲密高潮/用户明显转向，或当下场合完全不适合引入该卡，**零硬塞**；',
        '  - `seeding`（埋种蓄压）：尚未让人物/伴宠空降或引爆高潮，但已借风声、传闻、旧账裂缝、吃苦磨砺或侧面微兆埋下暗种铺垫；',
        '  - `active`（入局发酵）：已正式登场/落袋/入局/拉开碰撞或正在消化余波（切勿强迫一章演完，未彻底落定前继续报 active）；',
        '  - `resolved`（结清消散）：核心命题与余波已真正演透落定，可体面消散。若该卡标注需要刻录铭牌，请在 `anchor` 属性填入 1 句无剧透真名锚点（如 `沈四爷·港口买办·#14` / `雾灯茶馆·中立据点·#21`）。',
    ].join('\n');
}

export const FATE_CARD_STATUS_STAGE_A_HINT = buildFateCardStatusStageAHint(false);

export function parseFateMilestonePayload(rawText, jsonObj = null) {
    if (jsonObj && typeof jsonObj === 'object' && jsonObj.fate_milestone && typeof jsonObj.fate_milestone === 'object') {
        const fm = jsonObj.fate_milestone;
        const tier = String(fm.tier || '').trim().toLowerCase();
        if (!tier || tier === 'none') return null;
        return {
            tier,
            amount: Number(fm.amount) || 0,
            key: String(fm.key || '').trim(),
            reason: String(fm.reason || fm.evidence || '').trim(),
        };
    }
    const text = String(rawText ?? '');
    const m = /<fate_milestone\b([^>]*)>([\s\S]*?)<\/fate_milestone\s*>/i.exec(text);
    if (!m) return null;
    const attrs = m[1] || '';
    const reason = (m[2] || '').trim();
    const tierM = /\btier\s*=\s*["']?([a-zA-Z]+)["']?/i.exec(attrs);
    const tier = tierM ? tierM[1].toLowerCase() : 'none';
    if (!tier || tier === 'none') return null;
    const amtM = /\bamount\s*=\s*["']?(-?\d+)["']?/i.exec(attrs);
    const keyM = /\bkey\s*=\s*["']([^"']{1,80})["']/i.exec(attrs) || /\bkey\s*=\s*([^\s>"']{1,80})/i.exec(attrs);
    return {
        tier,
        amount: amtM ? Number(amtM[1]) : 0,
        key: keyM ? keyM[1].trim() : '',
        reason,
    };
}

export function parseFateCardStatusPayload(rawText, jsonObj = null) {
    const out = Object.create(null);
    const valid = new Set(['deferred', 'seeding', 'active', 'resolved']);
    const isSafeKey = k => k && !['__proto__', 'constructor', 'prototype'].includes(k);
    const normalizeAnchor = raw => String(raw ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60);
    if (jsonObj && typeof jsonObj === 'object' && jsonObj.fate_card_status && typeof jsonObj.fate_card_status === 'object' && !Array.isArray(jsonObj.fate_card_status)) {
        for (const [id, rawVal] of Object.entries(jsonObj.fate_card_status)) {
            const safeId = String(id).trim();
            if (!isSafeKey(safeId)) continue;
            if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
                const status = String(rawVal.status || rawVal.state || '').trim().toLowerCase();
                if (!valid.has(status)) continue;
                const anchor = normalizeAnchor(rawVal.anchor || '');
                out[safeId] = anchor ? { status, anchor } : status;
            } else {
                const val = String(rawVal || '').trim().toLowerCase();
                if (valid.has(val)) out[safeId] = val;
            }
        }
        return out;
    }
    const text = String(rawText ?? '');
    const re = /<fate_card_status\b([^>]*)>([\s\S]*?)<\/fate_card_status\s*>/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
        const attrs = m[1] || '';
        const idM = /\bid\s*=\s*["']?([A-Za-z0-9_-]+)["']?/i.exec(attrs);
        const id = idM ? idM[1].trim() : '';
        const val = (m[2] || '').trim().toLowerCase();
        if (!isSafeKey(id) || !valid.has(val)) continue;
        const ancM = /\banchor\s*=\s*"([^"]{0,80})"/i.exec(attrs) || /\banchor\s*=\s*'([^']{0,80})'/i.exec(attrs);
        const anchor = ancM ? normalizeAnchor(ancM[1]) : '';
        out[id] = anchor ? { status: val, anchor } : val;
    }
    return out;
}

export function buildDirectorUserMessages(contextBundle = {}, { settings = {}, preset = null, mode = '' } = {}) {
    const activePreset = preset || getActivePromptPreset(settings);
    const baseSystemPrompt = assemblePresetSystemPrompt(activePreset, 'stageA', {
        includeGenreCodex: typeof settings.enableGenreCraftCodex === 'boolean' ? settings.enableGenreCraftCodex : undefined,
    });
    const isAutopilot = settings.narrativeMode === 'autopilot';
    const responseFormat = normalizeResponseFormat(settings.responseFormat);
    const isJson = responseFormat !== 'xml';
    let systemPrompt = isAutopilot ? `${baseSystemPrompt}\n${AUTOPILOT_STAGE_A_OVERRIDE}` : baseSystemPrompt;
    if (settings.enableMultiPov === false) systemPrompt = `${systemPrompt}\n${MULTI_POV_OFF_STAGE_A_OVERRIDE}`;
    if (settings.canonDivergenceEnabled === true) systemPrompt = `${systemPrompt}\n${CANON_DIVERGENCE_STAGE_A_OVERRIDE}`;
    if (settings.nsfwSlowBurnFocus === true) systemPrompt = `${systemPrompt}\n${NSFW_SLOW_BURN_STAGE_A_OVERRIDE}`;
    const hasFlavorNsfw = hasPositiveFlavorNsfw(contextBundle.flavorProfileXml);
    const hasHardNegNsfw = hasNegativeHardNsfw(contextBundle.flavorProfileXml);
    if (settings.eroticSpecializationEnabled === true) {
        if (hasHardNegNsfw) {
            systemPrompt = `${systemPrompt}\n${EROTIC_SPECIALIZATION_STAGE_A_SUPPRESSED_NOTICE}`;
        } else {
            systemPrompt = `${systemPrompt}\n${hasFlavorNsfw ? EROTIC_SPECIALIZATION_STAGE_A_COMPACT_SYNERGY : EROTIC_SPECIALIZATION_STAGE_A_OVERRIDE}`;
        }
    }
    if (settings.ignorePanelAndSkillMarkup !== false) systemPrompt = `${systemPrompt}\n- 【视觉小说格式豁免】：正文内合法出现的面板文字、结构化卡片（如 <action_info> / <char_info> / <item_info> / <task_info>）、<ruby> 注音、技能符文/冲击 Emoji 美化块及 CSS 美化块均属既定视觉小说表现格式，严禁当作冗余噪音、游戏味出戏或扣分项，亦严禁在卷级建议中要求封杀此类合法特效。`;
    const includeMilestone = settings.fateAccrualMode === 'milestone';
    const includeFateCardStatus = Boolean(contextBundle.activeFateCardXml);
    const includeChapterReview = true;
    systemPrompt = `${systemPrompt}\n${buildChapterReviewStageAHint(isJson)}`;
    if (includeMilestone) systemPrompt = `${systemPrompt}\n${buildFateMilestoneStageAOverride(isJson)}`;
    if (includeFateCardStatus) systemPrompt = `${systemPrompt}\n${buildFateCardStatusStageAHint(isJson)}`;
    if (isJson) systemPrompt = scrubXmlForJsonPrompt(systemPrompt);
    const formatInstruction = buildResponseFormatInstruction('A', responseFormat, {
        includeMilestone,
        includeFateCardStatus,
        includeChapterReview,
    });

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
        const blankNote = contextBundle.userImpulse
            ? '若尚无已定稿助手正文但下方已附 {{user}} 开局输入，请直接围绕该开局输入与角色/世界设定预排，绝不得称其为空白开局，给中性起步分（7/10，风险低或中）。'
            : '若为尚无正文的空白开局预推，给中性起步分（7/10，风险低或中）。';
        sections.push(
            `=== 本章阶段信号：开篇双轨自适应（累计约 ${pureChars.toLocaleString('en-US')} 字） ===\n处于开篇窗口，按开局自身势能双轨定档：① 慢热/日常/成长开局保展现与蓄能豁免、不计欠爽；② 若开局本身已立起高危死局或强动机对撞，支持按黄金三章在前 2~3 章拉满角色动机冲突、小高潮、大爆点与紧凑局势反转（但立稳首醒感官着陆、不单章塞爆）。仍须严守垂直读感、剪辑律与原创度门槛。${blankNote}`,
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
    // v2.0 KV-cache-friendly dynamic overlays (appended after static card/worldbook context)
    if (contextBundle.flavorProfileXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.flavorProfileXml) : contextBundle.flavorProfileXml);
    }
    if (contextBundle.loadBearingWallsXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.loadBearingWallsXml) : contextBundle.loadBearingWallsXml);
    }
    if (contextBundle.rejectedDraftsXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.rejectedDraftsXml) : contextBundle.rejectedDraftsXml);
    }
    if (contextBundle.factLedgerXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.factLedgerXml) : contextBundle.factLedgerXml);
    }
    if (contextBundle.worldEntropyXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.worldEntropyXml) : contextBundle.worldEntropyXml);
    }
    if (contextBundle.volumeArcXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.volumeArcXml) : contextBundle.volumeArcXml);
    }
    if (contextBundle.dormantRecallXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.dormantRecallXml) : contextBundle.dormantRecallXml);
    }
    if (contextBundle.clicheRadarXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.clicheRadarXml) : contextBundle.clicheRadarXml);
    }
    if (contextBundle.autoAvoidanceXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.autoAvoidanceXml) : contextBundle.autoAvoidanceXml);
    }
    if (contextBundle.trackedThreadXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.trackedThreadXml) : contextBundle.trackedThreadXml);
    }
    if (contextBundle.activeFateCardXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.activeFateCardXml) : contextBundle.activeFateCardXml);
    }
    if (contextBundle.awardedFateMilestonesXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.awardedFateMilestonesXml) : contextBundle.awardedFateMilestonesXml);
    }
    if (contextBundle.settledFateAnchorsXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.settledFateAnchorsXml) : contextBundle.settledFateAnchorsXml);
    }
    if (contextBundle.wbIndexAtlasXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.wbIndexAtlasXml) : contextBundle.wbIndexAtlasXml);
    }
    if (contextBundle.wbIndexRecallXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.wbIndexRecallXml) : contextBundle.wbIndexRecallXml);
    }
    if (contextBundle.wbIndexDetailXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.wbIndexDetailXml) : contextBundle.wbIndexDetailXml);
    }
    const evoGuide = settings.longFormEvolutionEnabled !== false
        ? ' 另可按需用可选轻标签沉淀长篇演化（无则省略）：[即兴苗头] 记录正文撞出的好细节；[沉睡旧印] 埋入将静默沉睡的重大选择与延迟因果（默认 5~8 轮；长线可标 [沉睡旧印:中] 12~25 轮或 [沉睡旧印:长] 跨阶段关键字触发，沉入 0 Token 休眠库待命）；[演化特质] 记录角色经反复经历定型、优先于初始白板的新习惯；[立场：角色名=敌对/戒备/中立/友善/亲密（可选细态说明）] 记录核心对手或关键人物立场（主词仅限这五档，勿自造近义词；细分态度写在括号内；恶化即时生效，软化须受迟滞锁缓冲，敌对禁单轮嘴炮洗白）；[已故：角色名｜未目击｜遗愿/遗物：...] 记录角色确实死亡与留痕（离场未目击须标“未目击”，防无媒介全知与复活重演）；某条支线连续未被承接时请明确标 `暂未接住` 或 `冷处理`，并尽量在 [3.] 留 1 枚低重力 [退路] 切口供随时无痛转场。'
        : '';
    const climaxGuide = settings.climaxBlankEnabled !== false
        ? ' 若刚经历情感高潮、关键告白、温存独处或大战落幕，主动留出 1~2 章「减速缓口气」窗口（只写消化余波、人物互动或环境留白，别急着硬塞新危机或强推主线）。'
        : '';
    sections.push(`卷级纠偏：若成稿暴露关键缺陷，把方向写成“应改变的叙事结果及其成立条件”，并说明读者届时能从什么变化看出改善。区分需要调整的长线与已经成立、应保留的部分。处理重大势力交锋时，顺手在 [1.]/[2.] 点清质性要素（参与方、核心诉求、底线、筹码、可破局口），不写抽象空话。兑现窗口是叙事条件成熟的时段，不等于要求下一章引入陌生事件或兑现收益。后台 [2.] 中暂无 {{user}} 自然生活接口的远方动态，请在行首或末尾标明 \`[后台静默/无接口]\`，不强行塞路人播报密室机密（自然公开风声照常放行）；未成熟暗线请标 \`[暗线:潜伏]\`（整行隐藏）或 \`[暗线:发酵]\`（仅露表象），仅成熟可爆发时标 \`[暗线:临界]\`。${evoGuide}${climaxGuide}`);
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
    } else if (effectiveRunMode === 'genesis' && contextBundle.userImpulse) {
        sections.push('=== 最近已定稿正文脉络 ===\n（尚无已定稿助手正文，请结合下方 {{user}} 开局输入与开局设定预推）');
    } else {
        sections.push('=== 最近已定稿正文脉络 ===\n（尚无已定稿正文，请基于开局设定预推）');
    }
    const alreadyInHistory = Number.isInteger(contextBundle.firstTurnUserFloor)
        && Array.isArray(contextBundle.history?.includedFloors)
        && contextBundle.history.includedFloors.includes(contextBundle.firstTurnUserFloor);
    if (effectiveRunMode === 'genesis' && contextBundle.userImpulse && !alreadyInHistory) {
        sections.push(`=== {{user}} 本轮开局输入（请结合开场白与本条开局意图预排首版大纲，严禁预设其后续选择或结局） ===\n${contextBundle.userImpulse}`);
    }
    if (contextBundle.readerFeedbackXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.readerFeedbackXml) : contextBundle.readerFeedbackXml);
        if (contextBundle.readerNoteRefreshWeight === 'high') {
            sections.push(
                '=== 本次重跑原因：编辑便签已更新（高权重指令） ===\n'
                + '本次重新生成大纲是因为编辑部便签刚有变动。请对照上一版大纲核查并优先按新指令调整后续规划与节奏安排；落地时仍须尊重既有硬事实、人物动机与自然因果过渡。',
            );
        } else if (contextBundle.readerNoteRefreshWeight === 'low') {
            sections.push(
                '=== 本次重跑原因：读者便签已更新（低权重参考 · 按条分流、绝不连坐） ===\n'
                + '本次重新生成大纲是因为读者便签刚有变动，但其仍属低权重评论区建议。请按三轨善意转译检视其中是否有值得吸收的点：① 节奏、体验、场面质感与质量纠偏类反馈，只要不破坏当下连续性即积极采纳；② 长线隐秘身世、带刺高格底牌、大势撞场破局及长线关系/亲密愿景，遵循「愿景归长线（What）、过程路径与冲突烈度归导演（How）」——绝不因体量较大而误判驳回，也绝不跳过敌对与积累强发傻白甜糖；③ 仅对硬逼立刻跳步改感情、即时无敌打脸、降智放水、无代价白嫖或推翻已落盘硬事实的单句单独驳回（不折中掺水），同条其余合理构想照常按自然节奏分阶段落地。若本轮确无须调整，保留原大纲骨架即可。',
            );
        }
    }
    if (isAutopilot) {
        sections.push(
            '=== 本轮任务提醒：半托管连载模式已启用 ===\n请按系统尾段【半托管连载】协议，在 [1.] 维护“全书大主线 → 当前卷小主线与多幕冲突弧 → 近景 2~4 章动态排期”，并对上一版当前节点执行核销、加深、滚动改纲或整卷重构。',
        );
    }

    const arcTailAnchor = (() => {
        const arcRaw = String(contextBundle.volumeArcXml || '');
        if (!arcRaw) return '';
        if (arcRaw.includes('待补齐固化蓝图')) {
            return '【本轮卷纲固化尾锚】：当前已锁定本卷推进原型但尚未落成固化蓝图。请在 [1.] 末尾**必输出**三行：`本卷预估体量：<动态万字预估>`、`本卷格局命题：<开放世界沸点与立足层级地平线>`、`本卷推进蓝图：<120~350 字四段式动态骨架：起手立局 / 中段拉扯 / 危局反噬 / 高潮余波>`（并可顺手标明 `当前阶段：<当前阶段>`），自然嫁接已有角色/势力、严禁预设 {{user}} 选择或结局，后台静默运行。\n\n';
        }
        if (arcRaw.includes('volume_arc_candidates')) {
            return '【本轮卷纲选种尾锚】：当前处于开卷/切卷候选池阶段。请在 [1.] 末尾按 `卷引擎锁定：<编号或无>`、`当前阶段：起势`、`本卷预估体量：<动态万字预估>`、`本卷格局命题：<开放世界沸点与立足层级地平线>`、`本卷推进蓝图：<120~350 字四段式骨架>` 五行回执（全不搭可写 `卷引擎锁定：无`）。\n\n';
        }
        return '';
    })();

    const rawFlavorTailAnchor = extractFlavorTailAnchorFromXml(contextBundle.flavorProfileXml, { target: 'stageA' });
    const flavorTailAnchor = rawFlavorTailAnchor
        ? `${isJson ? scrubXmlForJsonPrompt(rawFlavorTailAnchor) : rawFlavorTailAnchor}\n\n`
        : '';

    const dualCoreTailAnchorA = [
        '【最高裁决尾锚 · 剧情精彩度 × 读者留存（压倒一切机械填表）】',
        '前文附带的所有品类参考库、世界书索引、社交/攻略细则、台账与校验项都只是服务好故事的工具箱，绝非写作目的。落笔复盘与规划前，先跳出“填表思维”冷眼裁决两件事：',
        '1. **剧情真精彩吗？** 把这章当连载小说发出去，主线气压有没有活在当前世界里、戏肉有没有抓人的悬念/碰撞/真实氛围，还是滑成了“原地算硬币、换地图丢主线、微距水字数”的跑团记录？',
        '2. **连追几万字的读者会点下一章还是弃坑？** 合法的真高潮/真亲密与舒服余波照常护航（用户主动深戏可合法顺延本卷预估体量）；若是无增量停滞与主线失联，绝不心软发 7 分奖状，果断收紧过场并拉回世界串联。',
        '- 防走偏护栏：此最高权重专杀机械保守与形式主义，不豁免硬骨头——人物不降智、好感/筹码不白给、五项不可逆大抉择不越权替拍板、不把人际与博弈偷懒浓缩到空心抽象物件上、一切常规名词（器物/服饰/地形/建筑/设施）禁多层硬焊且用素名词配动静画面（高格调留给核心专名与高光）。',
    ].join('\n');

    const rawTailA = `${dualCoreTailAnchorA}\n\n${arcTailAnchor}${flavorTailAnchor}`;
    const tailPrefixA = isJson ? scrubXmlForJsonPrompt(rawTailA) : rawTailA;
    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: sections.join('\n\n') },
        { role: 'system', content: `${tailPrefixA}【宿主最终输出协议｜${responseFormat.toUpperCase()}】\n${formatInstruction}` },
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
            ? '请重新完整输出全部 5 枚闭合核心顶层标签（<rebuild_verdict>、<appeal_score>、<dropoff_risk>、<director_audit> 1.~5.、<gm_director> [1.]~[6.] 且含 [X/Y] 外部势力时钟），如当前协议已开启可选标签（<chapter_review>、<fate_milestone>、<fate_card_status>），请一并保留。'
            : '请只输出合法 JSON 对象，完整包含 rebuild_verdict、appeal_score、dropoff_risk、director_audit、gm_director 五个字段（以及当前协议开启的可选字段）；正文保留 1.~5. 审计和 [1.]~[6.] 导演栏位及 [X/Y] 时钟。',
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
const DIRECTOR_CLOCK_TOKEN_RE = /(?:([\[\u3010]\s*\d+\s*\/\s*\d+\s*[\]\u3011])(?!\s*(?:%|％|概率|比例|胜率|人|份|次))|((?:时钟|进度|倒计时)\s*[:：]?\s*\d+\s*\/\s*\d+))/g;
const DIRECTOR_CLOCK_RATIO_PREFIX_RE = /(?:概率|比例|胜率|成功率|命中率|占比|约占|仅为|不足|不到|第)\s*$/;

function countDirectorClocks(text) {
    const s = String(text ?? '');
    const re = new RegExp(DIRECTOR_CLOCK_TOKEN_RE.source, 'g');
    let count = 0;
    let m;
    while ((m = re.exec(s)) !== null) {
        if (m[1] && DIRECTOR_CLOCK_RATIO_PREFIX_RE.test(s.slice(0, m.index))) {
            continue;
        }
        count++;
    }
    return count;
}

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
        const valErr = new DirectorValidationError(`外部导演返回空响应（${detail}）`, [detail]);
        if (fr === 'content_filter') valErr.isContentFilter = true;
        throw valErr;
    }

    const requiredTags = ['rebuild_verdict', 'appeal_score', 'dropoff_risk', 'director_audit', 'gm_director'];
    const extracted = {};
    const issues = [];
    const fallbackWarnings = [];
    const fr = String(finishReason || '').trim().toLowerCase();
    const rLen = String(reasoningText ?? '').trim().length;
    const maxLabel = Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0 ? String(Math.floor(Number(maxTokens))) : '当前';
    let parsedJsonObj = null;
    if (normalizeResponseFormat(responseFormat) !== 'xml') {
        try {
            const value = parseDirectorJson(raw);
            parsedJsonObj = value;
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
        const dropoffRisk = (appealScore !== null && appealScore <= 4)
            ? '高'
            : (['低', '中', '高'].includes(cleanRisk) ? cleanRisk : '');
        let verdict = normalizeVerdict(extracted.rebuild_verdict, mode);
        const lenientWarnings = extracted.gm_director ? [...fallbackWarnings] : [...fallbackWarnings, '宽松模式：未检测到 <gm_director>，已按全文保存'];
        if (appealScore !== null && appealScore <= 4 && verdict === VERDICTS.KEEP_EVOLVE) {
            verdict = VERDICTS.PARTIAL_REWORK;
            lenientWarnings.push('宽松模式已拦截低分 KEEP_EVOLVE，自动升级为 PARTIAL_REWORK');
        }
        const prevLenientScore = previousAppealScore != null && previousAppealScore !== '' ? Number(previousAppealScore) : NaN;
        if (appealScore !== null && Number.isFinite(prevLenientScore) && prevLenientScore <= 5 && appealScore <= 5 && verdict !== VERDICTS.FULL_REBUILD) {
            verdict = VERDICTS.FULL_REBUILD;
            lenientWarnings.push(`宽松模式检测到连续低分（${prevLenientScore}→${appealScore}），自动升级为 FULL_REBUILD`);
        }
        return {
            directorText,
            auditText,
            reasoningText: String(reasoningText ?? '').trim(),
            verdict,
            appealScore,
            dropoffRisk,
            fateMilestone: parseFateMilestonePayload(raw, parsedJsonObj),
            fateCardStatus: parseFateCardStatusPayload(raw, parsedJsonObj),
            chapterReview: parseChapterReviewPayload(raw, parsedJsonObj),
            warnings: lenientWarnings,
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
        const directorTextNoQuotes = directorText.replace(/[“"「『`][^”"」』`\n]{1,60}[”"」』`]/g, '');
        const hollowMatches = (directorTextNoQuotes.match(/(?:真相|动机|底牌|阴谋)继续深锁|继续深锁待揭|动机未明待定|敬请期待/g) || []).length;
        if (hollowMatches >= 1) {
            issues.push(`检出空壳占位词（${hollowMatches} 处）`);
        }
        if (countDirectorClocks(directorText) === 0) {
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
    const verdictTokenStrict = String(extracted.rebuild_verdict ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (extracted.rebuild_verdict && !['KEEP_EVOLVE', 'PARTIAL_REWORK', 'FULL_REBUILD'].includes(verdictTokenStrict)) {
        issues.push(`<rebuild_verdict> 须为 KEEP_EVOLVE / PARTIAL_REWORK / FULL_REBUILD（实得 "${String(extracted.rebuild_verdict).slice(0, 24)}"）`);
    }

    if (issues.length > 0) {
        const finalIssues = [...issues];
        if (fr === 'length') {
            finalIssues.unshift(`疑似输出被截断（finish_reason=length，当前 maxTokens=${maxLabel}，思考=${rLen}字，建议调大上限或降 reasoning_effort）`);
        } else if (fr === 'content_filter') {
            finalIssues.unshift('上游触发内容审核截断（finish_reason=content_filter）');
        }
        const valErr = new DirectorValidationError(`结构校验未通过（${finalIssues.join('；')}）`, finalIssues);
        if (fr === 'content_filter') valErr.isContentFilter = true;
        throw valErr;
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
        fateMilestone: parseFateMilestonePayload(raw, parsedJsonObj),
        fateCardStatus: parseFateCardStatusPayload(raw, parsedJsonObj),
        chapterReview: parseChapterReviewPayload(raw, parsedJsonObj),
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

    const clockCount = countDirectorClocks(dir);
    const hollowHits = (dir.match(/(?:真相|动机|底牌|阴谋)继续深锁|继续深锁待揭|动机未明待定|敬请期待/g) || []).length;
    const panelStatLeaks = checkPanelStats ? (dir.match(/\b(?:EXP|HP|MP|SP|Lv\.?\s*\d+)\b/gi) || []).length : 0;
    const offscreenLeaks = checkOffscreen ? (dir.match(/玩家|<input>|回合指令|游戏回合/g) || []).length : 0;
    const protagAllowedRe = /去主角化|无主角光环|主角光环|主角中心|打破主角|反主角|并非[^。\n]{0,12}主角|不是[^。\n]{0,10}主角/g;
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
