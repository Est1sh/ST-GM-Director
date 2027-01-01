/**
 * Stage B Single-Chapter Architect prompt builder, strict/lenient validator, and health inspector.
 */

import { assemblePresetSystemPrompt, getActivePromptPreset } from './prompt-presets.js';
import { extractFlavorTailAnchorFromXml, hasNegativeHardNsfw, hasPositiveFlavorNsfw } from './flavor-mixer.js';
import { applyDarkThreadThreeStateFilter, stripSilentNoInterfaceBlocks } from './spoiler-firewall.js';
import { buildResponseFormatInstruction, extractTolerantXmlTag, normalizeResponseFormat, parseArchitectJson, scrubXmlForJsonPrompt } from './response-format.js';

const ARCHITECT_REFUSAL_RE = /(?:抱歉[，,\s]*我无法|我不能(?:满足|协助|生成|提供|撰写)|作为(?:一名|一个)?\s*(?:AI|人工智能|语言模型)|无法(?:满足|处理|生成).{0,16}(?:请求|内容|安全|政策)|I['’]?m\s+sorry,?\s+I\s+can(?:not|'t)|I\s+cannot\s+(?:fulfill|comply|assist|generate|create)|As\s+an\s+AI\b|violates?\s+(?:my|our|the)\s+(?:safety|content|usage)\s+polic)/i;
const ARCHITECT_HOLLOW_RE = /(?:(?:内容|剧情|方案|结果|细节|后续)待定(?=[，。；\n\s]|$)|^待定(?=[，。；\n\s]|$)|同上|此处略|敬请期待|继续深锁|请自行补充|\bTBD\b|\bTODO\b|placeholder)/im;
const ARCHITECT_PANEL_RE = /(?:\b(?:HP|MP|SP|EXP)\s*[:：=]?\s*\d+|\bLv\.?\s*\d+)/i;
const ARCHITECT_OFFSCREEN_RE = /(?:玩家|屏幕外操纵者|回合指令|游戏回合|<input>)/;
const ARCHITECT_PROTAG_ALLOWED_RE = /去主角化|无主角光环|主角光环|主角中心|打破主角|反主角|并非[^。\n]{0,12}主角|不是[^。\n]{0,10}主角/g;

export const ARCHITECT_SECTION_MARKERS = Object.freeze([
    { key: 'tide', label: '拍子与潮汐', re: /(?:[\[\u3010]\s*拍子与潮汐\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?拍子与潮汐(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
    { key: 'beats', label: '一核多幕实体分镜', re: /(?:[\[\u3010]\s*一核多幕实体分镜\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?一核多幕实体分镜(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
    { key: 'payoff', label: '短线回报与长线伏笔', re: /(?:[\[\u3010]\s*(?:短线回报与长线伏笔|短线现钞与长线暗扣)\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?(?:短线回报与长线伏笔|短线现钞与长线暗扣)(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
    { key: 'sparks', label: '高上限火花与反雷区', re: /(?:[\[\u3010]\s*高上限火花与反雷区\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?高上限火花与反雷区(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
    { key: 'ending', label: '章末落点', re: /(?:[\[\u3010]\s*章末落点\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?章末落点(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
]);

export function resolveEffectiveBlueprintRange(targetWordRange = null, settings = {}) {
    const rawMin = Number(settings.blueprintIdealMinChars) || 400;
    const rawMax = Number(settings.blueprintIdealMaxChars) || 1400;
    const isDefault = rawMin === 400 && rawMax === 1400;
    const refMax = Number(targetWordRange?.max) || Number(targetWordRange?.min) || 0;
    if (isDefault && refMax > 0) {
        if (refMax <= 2500) return { min: 300, max: 550, scaled: true };
        if (refMax <= 4500) return { min: 450, max: 800, scaled: true };
        if (refMax <= 7500) return { min: 650, max: 1100, scaled: true };
        return { min: 800, max: 1350, scaled: true };
    }
    return { min: rawMin, max: rawMax, scaled: false };
}

export function requiresChapterCorrectionBridge(redAlertXml = '') {
    const text = String(redAlertXml || '');
    if (!text) return false;
    if (text.includes('<director_red_alert') || /\btrend="declining"/i.test(text)) return true;
    const score = Number(/<(?:director_red_alert|director_audit_digest)\b[^>]*\bscore="([^"]+)"/i.exec(text)?.[1]);
    const streak = Number(/<(?:director_red_alert|director_audit_digest)\b[^>]*\bstreak="([^"]+)"/i.exec(text)?.[1]);
    return (Number.isFinite(score) && score <= 6) || (Number.isFinite(streak) && streak >= 2);
}

export const AUTOPILOT_STAGE_B_OVERRIDE = [
    '',
    '==================== 叙事主导权覆盖：半托管连载（代理模式） ====================',
    '用户已主动切换至【半托管连载模式】。本节仅覆盖前文“仅被动等待用户输入起手方向”的限制；五栏骨架、三引擎剪辑、禁剧透 [1.] 终局底牌、日常/亲密保护区、五项不可逆大抉择护栏与动态字数上限依然全部有效。战斗协议仍由当前卡/世界书独立负责。',
    '',
    '1. 优先承接当前卷纲节点（活戏执行，禁念大纲）',
    '- 读取 <gm_director>[1.] 中「近景动态推进队列」的当前待拍节点，理解它在当前卷多幕弧线（目标/阻碍/试探/代价/转折/反转/高潮/余波钩连）中的戏剧位置与情绪拉扯方向，把它落实为本单章的具体物理空间、冲突折光与天平位移。',
    '- 严禁把 [1.] 里尚属后台深锁的卷末底牌、终局真相或反转答案提前透传到前台。',
    '',
    '2. 复合四相执行（自由叠加，非机械四选一）',
    '- “展现 / 铺垫 / 兑现 / 余波”只作本单章排戏工具，允许按戏气自由混合叠加（如展现兼铺垫、兑现兼收余波），不必死抠单一标签。',
    '',
    '3. 用户输入定位与偏航让位权',
    '- 默认把本轮用户输入视作执行细节、台词口味或临时微调，丝滑融入当前节点的推进中；',
    '- 一旦用户输入明显与当前节点反方向（如主动逃离、掀桌改道、或明确只想放松/深聊/亲密），立刻以用户输入优先，不硬掰回旧节点，并在 [章末落点] 简短标明“本轮已偏离当前节点，待宏观滚动修订”。',
].join('\n');

export const MULTI_POV_OFF_STAGE_B_OVERRIDE = [
    '',
    '==================== 视角选项覆盖：已关闭多视角切镜规划 ====================',
    '用户已在设置中关闭【多视角切镜规划】。本节覆盖前文所有关于 <camera> 多视角切镜、他者视点、档 1/档 2 及焦深①/②/③的排戏要求：',
    '- 本章全程锚定 {{user}} 单一主视角，[一核多幕实体分镜] 与 [章末落点] 严禁输出任何 <camera> 切镜指示、他者限知视点切换或异地平行镜头。',
    '- 若 <gm_director> 中残留任何 <camera> 切镜建议，本轮一律忽略不落地；仍保留 [章末落点] 等五栏锁定标题与正常钩子收束。',
    '- 前文关于 NPC 独立正事、主动行为、因果衔接与日常/亲密保护区的要求依然全部有效。',
].join('\n');

export const CANON_DIVERGENCE_STAGE_B_OVERRIDE = [
    '',
    '==================== 题材提醒：同人 / 原著分岔模式 ====================',
    '用户已开启【同人 / 原著分岔模式】。本单章必须尊重已被正文改写的原著节点与蝴蝶连锁后果，绝不为了强圆原著剧情硬把人物或事件拽回原书死线；未受干扰的远端原著线按其自身惯性继续，直到与当下自然交叉。',
].join('\n');

export const NSFW_SLOW_BURN_STAGE_B_OVERRIDE = [
    '',
    '==================== 节奏偏好覆盖：亲密戏慢放深拍（仅限真亲密/重大情感破壁重头戏） ====================',
    '用户已主动开启【亲密戏慢放深拍】。本条**仅在真正发生新鲜亲密/暧昧重头戏或重大情感破壁时生效**：细纲严禁跳过、严禁蒙太奇概括或一章强行完事切回谈正事，支持 1~3 章层层铺开前戏拉扯、心理松防与身体连续性细节。**普通正事问答、赶路、逃亡、交易或非亲密室内对话不受本条保护，严禁借此把 2 分钟常规对话拉成整章慢动作。**',
].join('\n');

export const EROTIC_SPECIALIZATION_STAGE_B_OVERRIDE = [
    '',
    '==================== 题材基调特化：色色特化模式（高密度福利 × 零降智不白给） ====================',
    '用户已主动开启【色色特化模式】。排布本章 [拍子与潮汐] 与 [一核多幕实体分镜] 时，严格落实「视觉/情境色气供给 × 独立人格与好感防线」双轨正交：',
    '- 顺着当下正事、任务或日常，主动安排高浓度感官特写切口（外貌体态、服饰剪裁与材质贴合感、气息距离、视线交锋）与由人物真实日程、私密/半公开空间或身份位格落差自然长出的新鲜福利及禁忌拉扯，严禁靠天降降智巧合硬凑廉价意外，亦严禁复读老套福利模板。',
    '- 严守剧情智商与角色骨头：普通好感角色绝不因此一秒倒贴白给，傲娇、高冷、强势、腹黑、笨拙各按本性做出真实反差反应；社会位格差是禁忌感燃料绝不可删；临界不可逆核心关系升级留待 {{user}} 拍板；且 100% 服从 <story_flavor_profile> 中所有负向硬避雷项（≤-70%）。',
].join('\n');

export const EROTIC_SPECIALIZATION_STAGE_B_COMPACT_SYNERGY = [
    '',
    '==================== 题材基调协同：色色特化模式（已与风味盘融合去重） ====================',
    '- 【双轨正交协同】：在风味盘亲密张力之上，顺着当下正事自然放大感官特写与位格落差带来的新鲜福利张力，同时角色性格骨头、智商、好感防线与负向硬避雷零松动——不靠降智巧合凑意外，不无因果秒倒贴，临界升级留待 {{user}} 拍板。',
].join('\n');

export const EROTIC_SPECIALIZATION_STAGE_B_SUPPRESSED_NOTICE = '- 【色色特化让位硬避雷】：当前风味盘已对亲密张力/NSFW 启用硬避雷（≤-70%），本轮暂停色色特化覆盖，严格优先服从硬避雷要求。';

export function buildArchitectUserMessages(contextBundle = {}, { settings = {}, preset = null } = {}) {
    const activePreset = preset || getActivePromptPreset(settings);
    const baseSystemPrompt = assemblePresetSystemPrompt(activePreset, 'stageB', {
        includeGenreCodex: typeof settings.enableGenreCraftCodex === 'boolean' ? settings.enableGenreCraftCodex : undefined,
    });

    const bpRange = resolveEffectiveBlueprintRange(contextBundle.targetWordRange, settings);
    const minBp = bpRange.min;
    const maxBp = bpRange.max;
    const isAutopilot = settings.narrativeMode === 'autopilot';
    const responseFormat = normalizeResponseFormat(settings.responseFormat);
    const isJson = responseFormat !== 'xml';
    let systemPrompt = isAutopilot ? `${baseSystemPrompt}\n${AUTOPILOT_STAGE_B_OVERRIDE}` : baseSystemPrompt;
    if (settings.enableMultiPov === false) systemPrompt = `${systemPrompt}\n${MULTI_POV_OFF_STAGE_B_OVERRIDE}`;
    if (settings.canonDivergenceEnabled === true) systemPrompt = `${systemPrompt}\n${CANON_DIVERGENCE_STAGE_B_OVERRIDE}`;
    if (settings.nsfwSlowBurnFocus === true) systemPrompt = `${systemPrompt}\n${NSFW_SLOW_BURN_STAGE_B_OVERRIDE}`;
    const hasFlavorNsfw = hasPositiveFlavorNsfw(contextBundle.flavorProfileXml);
    const hasHardNegNsfw = hasNegativeHardNsfw(contextBundle.flavorProfileXml);
    if (settings.eroticSpecializationEnabled === true) {
        if (hasHardNegNsfw) {
            systemPrompt = `${systemPrompt}\n${EROTIC_SPECIALIZATION_STAGE_B_SUPPRESSED_NOTICE}`;
        } else {
            systemPrompt = `${systemPrompt}\n${hasFlavorNsfw ? EROTIC_SPECIALIZATION_STAGE_B_COMPACT_SYNERGY : EROTIC_SPECIALIZATION_STAGE_B_OVERRIDE}`;
        }
    }
    if (settings.ignorePanelAndSkillMarkup !== false) systemPrompt = `${systemPrompt}\n- 【视觉小说格式豁免】：正文内合法出现的面板文字、结构化卡片、<ruby> 技能符文/注音及冲击 Emoji 美化块均属既定视觉小说表现格式，不计入冗余噪音，**严禁在 [高上限火花与反雷区] 下令封杀此类合法美化符号**。`;
    if (settings.stopBlueprintAtFormalCombat === true) systemPrompt = `${systemPrompt}\n- 【正式战斗停表门禁（三轨分流）】：① **围绕 {{user}} 亲自参战的正式战斗 / 严肃对决 / 需回合检定或战斗面板结算的冲突**：细纲可铺清起因、地形、站位与起手，但必须停在交锋入口，**严禁在细纲里预演或写死任何人的交锋过程、伤亡、逃脱或胜负结果**（交回正文与主预设/世界书战斗协议接管）；② **纯旁观他人交锋（{{user}} 未卷入回合战斗）**：无需停表，可按真实战力层级与因果放开编排完整大场面视觉冲突与胜负结果（仅禁替 {{user}} 拍板是否插手）；③ **非正式小摩擦 / 突发短冲突**（如推搡、反手一击或未升级为正式交战的零星试探）：无需停表，可正常在细纲内推演收束。`;
    if (settings.diceCheckCompat === true) systemPrompt = `${systemPrompt}\n- 【骰子/检定规则兼容（非战斗风险动作不停表、不写死成败）】：若剧情涉及需按角色卡/世界书进行骰子或属性检定的风险动作（如说服、潜行、开锁、偷窃、侦查、议价、解除机关等），细纲**无需停表**，仍正常给出完整参考走向，但只铺清尝试动机、风险筹码与假定主线，不把检定结果写死为必成或必败，保持后续幕松散可随正文实际骰果自由分叉。`;
    if (isJson) systemPrompt = scrubXmlForJsonPrompt(systemPrompt);
    const formatInstruction = buildResponseFormatInstruction('B', responseFormat);

    const sections = [
        isJson
            ? `【任务模式：单章细纲精排 STAGE B】请仅针对接下来这一单章，在 JSON 字段 chapter_blueprint 中输出约 ${minBp}~${maxBp} 字紧凑纯骨架（不给过往章节打分、不重写全卷大纲、不透传后台底牌）。`
            : `【任务模式：单章细纲精排 STAGE B】请仅针对接下来这一单章，输出约 ${minBp}~${maxBp} 字紧凑纯骨架 <chapter_blueprint>...</chapter_blueprint>（不给过往章节打分、不重写全卷大纲、不透传后台底牌）。`,
    ];

    const wr = contextBundle.targetWordRange;
    if (wr && wr.label) {
        const densityGuide = wr.densityTier === 'compact'
            ? '单章篇幅紧凑，只聚焦 1 处【重墨戏眼】写透，允许单章专注纯铺垫、情绪消化或单场日常，其余过场果断蒙太奇，绝不强塞第二场戏或逼推大主线'
            : wr.densityTier === 'epic'
                ? '单章篇幅宽裕，可从容排布 2~3 处【重墨戏眼】并留足器物与人物呼吸；不强逼每章打大架，纯日常/低谷/铺垫有真看点（人物摩擦、反差、微增量或世界重量）照样成立，但严禁拿无核心角色、无摩擦的吃喝报物价/路人问路科普充作重墨，亦忌把独立的两大跨时段高潮硬压扁进同一章'
                : wr.densityTier === 'standard'
                    ? '中等单章篇幅，快切过渡几乎不占字数，真正吃篇幅的是【重墨戏眼】叠加——常态吃透 1 处绝对主轴，若排 2 处【重墨】须在看点维度上正交异质（严禁两幕同质情绪/感官拉锯撑爆篇幅）；不强逼每章大推进，纯日常/低谷/铺垫有活人摩擦、反差、微增量或世界重量照常满载即收，但无摩擦吃喝报物价、路人科普问路指坐标一律只归【百字快切】/【轻垫过桥】不得充作重墨或借“满载即收/留待下章”停在门外；仅当真看点戏肉已满载或遇重大抉择窗时在当前时段自然收口、把后续跨时段/异地大事件留给下一章完整引爆，绝不把末幕硬挤成凑巧喂情报'
                    : '按重戏体量弹性匹配单章容量，真看点戏肉已满载或遇重大抉择窗时在当前时段自然收口，严禁拿无摩擦问路科普冒充满载在门外停表';
        sections.push(`=== 目标正文篇幅标尺 ===\n目标正文篇幅：${wr.label}（${densityGuide}）`);
    }

    if (contextBundle.openingPhase === true) {
        const pureChars = Number(contextBundle.openingPhaseChars) || 0;
        sections.push(
            `=== 本章阶段信号：开篇双轨自适应（累计约 ${pureChars.toLocaleString('en-US')} 字） ===\n处于开篇窗口，请依当前开局自身势能分轨定节奏：① 慢热/日常/成长类开局默认以“展现”为主相（可兼轻量铺垫），把篇幅留给有反差、人物火花与原生异质细节的核心场，不计欠爽；② 若开局本身已架起高危死局、生死倒计时或强动机对撞，则在立稳首醒感官着陆后放开按黄金三章打法推进，鼓励在前 2~3 章拉满角色动机冲突、小高潮、大爆点与紧凑局势反转（仍守单章容量守恒，不把跨时段多场重戏生压扁进同一章）。`,
        );
    }
    if (contextBundle.bookTelemetry?.formattedXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.bookTelemetry.formattedXml) : contextBundle.bookTelemetry.formattedXml);
    }
    if (Array.isArray(contextBundle.proseVoiceTelemetry?.alerts) && contextBundle.proseVoiceTelemetry.alerts.length > 0) {
        sections.push(`=== 上章客观读感告警（仅供避坑） ===\n- ${contextBundle.proseVoiceTelemetry.alerts.join(' ｜ ')}`);
    }
    sections.push([
        '=== 本章情节取舍（剧情好看 × 世界串联 × 双轨时间呼吸） ===',
        '先问本章最抓人的戏剧焦点是什么：从已有欲望、关系张力、活跃主线气压与未结后果中挑出最能让读者追下去的核心活戏。本轮输入决定起手意图与方向，不限定时间跨度，也不授权改写用户身份、能力、既有关系或替其拍板五项不可逆大抉择。',
        '【世界气压串联 · 反跑团分地图】：切到新地点或市井驿站时，优先寻找眼前生活场景（物价、封路、盘查、伤兵、茶余闲谈、人物利害）与当前活跃主线的自然接口，让远方大势像真实空气一样笼罩全场——既不把每个小人物写成阴谋暗探，也绝不把主线与当前地图割裂成平行副本。',
        '【双轨时间呼吸 · 零二极管】：重大高潮对决、真亲密/情感破壁重头戏与高含金量信息交锋从容慢拍；普通问答、赶路、补给、休整或无新花样的室内停滞果断用 100~300 字蒙太奇掠过，直接把镜头切进下一个真有变化或张力的节点，严禁把几分钟琐碎对话硬吹成整章。',
        '【因果底线护栏】：关键转折、馈赠、助力或冲突须有成立的人物动机、线索与相称后果（不降智、不白给、不凭空跳过关系进度）；若上下文底账存在【成型演化特质】或【立场迟滞锁】，人物反应服从已成型演化；【极短时间差门控】只禁同分钟瞬移，绝不阻止本章开头用蒙太奇主动跨过平淡数小时或跨日。',
    ].join('\n'));
    if (contextBundle.redAlertXml) {
        const isDigest = String(contextBundle.redAlertXml).includes('<director_audit_digest');
        const requiresCorrectionBridge = requiresChapterCorrectionBridge(contextBundle.redAlertXml);
        const alertBody = isJson ? scrubXmlForJsonPrompt(contextBundle.redAlertXml) : contextBundle.redAlertXml;
        sections.push(isDigest
            ? `=== 上轮客观审校摘要（${requiresCorrectionBridge ? '保留已验证优点，并为明确缺陷建立本章纠偏闭环' : '保持优点，按证据处理审校点'}） ===\n${alertBody}`
            : `=== 上轮红警提醒（仅供结构破冰，严禁破坏放松/亲密意向） ===\n${alertBody}`);
        if (requiresCorrectionBridge) {
            sections.push([
                '=== 本章纠偏闭环（A 管宏观诊断；B 只处理本章） ===',
                'Stage A 的审计结论是问题证据和卷级方向，不是下一章分镜命令。先把其中的具体失误与长期方向分开，再对照当前用户输入、人物身份关系、现场事实和最近正文，选择与本章因果入口最贴近的一项作为主要纠偏目标；只有同一条现成因果自然覆盖第二项时才兼顾。其余问题逐项标明暂缓或不适用，不为清空审计清单添场景、人物或新事件。',
                '本章不可把用户输入平淡当作剧情平淡的理由；它只决定起手位置与用户亲自表达的意图，仍须由你在成立的因果中安排本章看点。判断一项馈赠、机缘或力量来源是否自然，要核对给予者动机、已有铺垫或识别依据、交换与代价、后续关系或风险是否成立；问题在于便利收益没有这些支撑却独自包办人物弧光，不在于馈赠或偶然本身。偶然发现、帮助、教导、招揽和奇物都可作为入口，但必须接出具体因果与人物反应。不得为制造爽点而改写身份、权力关系或既有性格。',
                '跨卷方向、势力真相或远期兑现若尚无自然入口，本章不得强行兑现；允许明确写“本章无可自然修复事项”，但要说明缺少的因果条件和以后何种已建立事实或新变化构成入口，不能假装已经改善。低权重读者留言中的未来愿望仍可分阶段处理；留言中明确指出的不满意写法属于质量纠偏，不能以“低权重”名义再次原样复发。',
                '这类审计是诊断依据，不是逐项清单或下一章剧本。结合本轮输入和现场因果，自然处理最贴近当前行动的问题；若暂时没有入口，就说明缺少的条件，继续推进当前已有戏。让实际人物选择、关系、信息或局势变化承载纠偏，不为证明“已采纳”而添场景、人物或巧合，也不催熟远期收益。',
            ].join('\n'));
        }
    }
    if (contextBundle.macroDirectorText) {
        const m = contextBundle.macroMeta;
        const dirLabel = isJson ? 'gm_director 宏观笔记' : '<gm_director>';
        const head = m
            ? `当前宏观 ${dirLabel}（基于 #${m.floorIndex} 楼，裁决 ${m.verdict}，评分 ${m.appealScore ?? '未评'}）`
            : `当前宏观 ${dirLabel}`;
        const filteredDir = stripSilentNoInterfaceBlocks(
            applyDarkThreadThreeStateFilter(contextBundle.macroDirectorText, {
                stripDormant: true,
                stripFermentTrigger: true,
            }),
        );
        const dirBody = isJson ? scrubXmlForJsonPrompt(filteredDir) : filteredDir;
        sections.push(`=== ${head}（[1.] 仅供保一致，禁透传至前台明揭；未临界暗线已物理锁止） ===\n${dirBody}`);
    } else {
        sections.push(`=== 当前宏观 ${isJson ? 'gm_director 宏观笔记' : '<gm_director>'} ===\n（尚无宏观笔记，请直接基于设定与本轮输入精排本章细纲）`);
    }
    if (contextBundle.cardSummary) {
        sections.push(`=== 当前角色/世界卡摘要 ===\n${contextBundle.cardSummary}`);
    }
    if (contextBundle.personaSummary) {
        sections.push(`=== {{user}} 设定档案（仅作底色边界，禁预设抉择） ===\n${contextBundle.personaSummary}`);
    }
    if (contextBundle.worldbookBundle?.text) {
        const wb = contextBundle.worldbookBundle;
        sections.push(`=== 角色绑定世界书（蓝灯 ${wb.blueCount} 条 / 绿灯 ${wb.greenCount} 条｜底层硬规则与既成事实必守；若夹带随机/DLC 奇遇事件模板且与当前戏眼冲突，视作可延后或去白送改写的编辑提案，不强塞抢戏） ===\n${wb.text}`);
    }
    if (contextBundle.mvuSummary) {
        sections.push(`=== 当前状态变量快照（只读参考） ===\n${contextBundle.mvuSummary}`);
    }
    // v2.0 overlays (Delta-Only flavor profile, comm-era lag, selected inspiration spark, epistemic ledger)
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
    if (contextBundle.selectedSparkXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.selectedSparkXml) : contextBundle.selectedSparkXml);
    }
    if (contextBundle.volumeArcXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.volumeArcXml) : contextBundle.volumeArcXml);
    }
    if (contextBundle.blindBeatSeedXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.blindBeatSeedXml) : contextBundle.blindBeatSeedXml);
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
    if (contextBundle.activeFateCardStageBXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.activeFateCardStageBXml) : contextBundle.activeFateCardStageBXml);
    }
    if (contextBundle.settledFateAnchorsXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.settledFateAnchorsXml) : contextBundle.settledFateAnchorsXml);
    }
    if (contextBundle.wbIndexRecallXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.wbIndexRecallXml) : contextBundle.wbIndexRecallXml);
    }
    if (contextBundle.wbIndexDetailXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.wbIndexDetailXml) : contextBundle.wbIndexDetailXml);
    }
    if (settings.climaxBlankEnabled !== false) {
        sections.push('=== 留白与减速保护（默认开） ===\n若本轮正处于情感高潮、深层告白、亲密温存或大战刚落幕，请主动让戏（只排「消化余波 / 人物互动 / 环境留白」三种放松节奏，绝不硬插新危机或新支线抢气氛；新鲜或用户聚焦的重头亲密/破壁戏禁单章快进包圆，允许跨章延续）。本条保护的是有温度、有人物或有情绪密度的真看点，不豁免无核心角色、无摩擦的跑腿问路报物价水字数，也不在连续多轮过渡铺垫后继续一刀切拦戏。');
    }
    if (contextBundle.history?.text) {
        sections.push(`=== 最近已定稿正文脉络（楼层：${contextBundle.history.includedFloors.join(', ')}） ===\n${contextBundle.history.text}`);
    }
    if (contextBundle.readerFeedbackXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.readerFeedbackXml) : contextBundle.readerFeedbackXml);
    }

    if (isAutopilot) {
        sections.push(
            `=== 本轮任务提醒：半托管连载模式已启用 ===\n请按系统尾段【半托管连载】协议优先承接 ${isJson ? 'gm_director 宏观笔记' : '<gm_director>'}[1.] 当前待拍节点（严守 [1.] 底牌零剧透），把下方用户输入作执行微调；若明显改道则以用户输入优先并在 [章末落点] 标注偏航待修订。`,
        );
    }

    const impulse = String(contextBundle.userImpulse || '').trim();
    sections.push(isAutopilot
        ? `=== 本轮用户最新输入（主观意图/执行微调 · 非既成事实，须经规则与因果独立结算） ===\n${impulse || '（空）'}`
        : `=== 本轮用户最新输入（起手主观意图/尝试 · 非既成事实，须经规则与因果独立结算） ===\n${impulse || '（空）'}`);

    const rawFlavorTailB = extractFlavorTailAnchorFromXml(contextBundle.flavorProfileXml, { target: 'stageB' });
    const flavorStepNum = contextBundle.completionToken ? '④' : '③';
    const flavorTailClauseB = rawFlavorTailB
        ? ` ${flavorStepNum} ${isJson ? scrubXmlForJsonPrompt(rawFlavorTailB) : rawFlavorTailB}`
        : '';

    const dualCoreTailAnchorB = [
        '【最高裁决尾锚 · 剧情精彩度 × 读者留存（压倒一切机械填表）】',
        '前文附带的品类参考库、社交细则、台账与校验项都只是服务好故事的工具箱，绝非写作目的。定稿细纲前只先冷眼自问两件事：',
        '1. **这章排出来真精彩吗？** 主线气压与真实世界氛围有没有连着眼前这一幕、戏肉够不够抓人，还是沦为了原地抠琐事、孤立跑团副本或把两分钟对话拉长水字数？',
        `2. **连追几万字的读者看完会点下一章还是弃坑？** 紧凑控在动态骨架体量（约 ${minBp}~${maxBp} 字），无张力过场果断蒙太奇快切，把篇幅全留给高含金量碰撞、张力或用户聚焦的真亲密戏。`,
        '- 防走偏护栏：此最高权重专杀机械保守与填表腔，不豁免硬骨头——人物不降智、好感/筹码不白给、五项不可逆大抉择不越权替拍板、不把人际与博弈偷懒浓缩到空心抽象物件上、一切常规名词（器物/服饰/地形/建筑/设施）禁多层硬焊且用素名词配动静画面（高格调留给核心专名与高光）。',
    ].join('\n');

    const rawTailB = `${dualCoreTailAnchorB}\n\n【定稿轻核】① 关键收获须长在成立的人物动机与因果上，非金融案禁靠翻账本/换皮官腔单据破局；允许酒馆与街市自然议论公开主线风声，仅禁路人全知背诵后台机密。${contextBundle.blindBeatSeedXml ? '② 本轮已注入 <blind_story_seeds>：按【破壳取核 · 顺路寄生】自然挂靠到眼前正事与已有角色；仅在实际采纳时于 [高上限火花与反雷区] 末附 1 行 `盲抽采纳：<编号>`（未采纳直接不写，零空白填表）。' : '② 若注入变数候选，须【破壳取核 · 顺路寄生】挂靠眼前正事与已有角色。'}${contextBundle.completionToken ? `③ 若本轮已将锁定线自然收束，请在细纲首句内嵌入一次隐藏口令 \`${contextBundle.completionToken}\`（系统读取后自动清除）。` : ''}${flavorTailClauseB}\n\n`;
    const tailPrefixB = isJson ? scrubXmlForJsonPrompt(rawTailB) : rawTailB;
    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: sections.join('\n\n') },
        { role: 'system', content: `${tailPrefixB}【宿主最终输出协议｜${responseFormat.toUpperCase()}】\n${formatInstruction}` },
    ];
}

function stripOuterCodeFences(raw) {
    let text = String(raw ?? '').replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi, '').trim();
    const fenceMatch = /^```(?:xml|markdown|md|html|text)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(text);
    if (fenceMatch) return fenceMatch[1].trim();
    const embeddedFence = /```(?:xml|markdown|md|html|text)?\s*\r?\n([\s\S]*?<chapter_blueprint\b[\s\S]*?<\/chapter_blueprint\s*>[\s\S]*?)\r?\n```/i.exec(text);
    if (embeddedFence) return embeddedFence[1].trim();
    return text;
}

export function validateArchitectBlueprint(innerText, rules = {}) {
    const text = String(innerText ?? '').trim();
    const issues = [];
    const bpRange = resolveEffectiveBlueprintRange(rules.targetWordRange || null, rules);
    const dynamicHardMax = Math.max(1900, Math.round((Number(bpRange.max) || 1350) * 1.65));
    const rawHardMax = Number(rules.blueprintHardMaxChars);
    const maxAllowed = Math.max(800, rawHardMax > 0 ? rawHardMax : (dynamicHardMax || 2200));
    const lenient = Boolean(rules.lenient);
    const checkPanel = Boolean(rules.blockPanelStats);
    const checkOffscreen = Boolean(rules.blockOffscreenWords);
    const checkProtag = Boolean(rules.blockBareProtag);

    if (!text) {
        issues.push('细纲内容为空');
        return { ok: false, issues, sectionsPresent: 0, sectionsTotal: ARCHITECT_SECTION_MARKERS.length };
    }
    let sectionsPresent = 0;
    const missingSections = [];
    for (const sec of ARCHITECT_SECTION_MARKERS) {
        if (sec.re.test(text)) sectionsPresent++;
        else missingSections.push(sec.label);
    }
    const textWithoutQuotes = text.replace(/[“"「『][^”"」』\n]{1,120}[”"」』]/g, '');
    if (ARCHITECT_REFUSAL_RE.test(textWithoutQuotes) && sectionsPresent < 3) {
        issues.push('命中模型拒答话术，已拦截');
    }
    if (!lenient) {
        if (text.length < 80) issues.push(`细纲过短（仅 ${text.length} 字）`);
        if (text.length > maxAllowed) issues.push(`细纲超长（${text.length} 字，上限 ${maxAllowed} 字）`);
        if (ARCHITECT_HOLLOW_RE.test(textWithoutQuotes)) issues.push('包含空壳占位词（如待定/同上/TBD）');
        if (checkPanel && ARCHITECT_PANEL_RE.test(text)) issues.push('包含禁用游戏面板数值（HP/MP/SP/EXP/Lv）');
        if (checkOffscreen && ARCHITECT_OFFSCREEN_RE.test(text)) issues.push('包含戏外称谓（玩家/<input>/回合指令）');
        if (checkProtag && /主角/.test(text.replace(ARCHITECT_PROTAG_ALLOWED_RE, ''))) {
            issues.push('包含裸“主角”称谓');
        }
    }

    if (!lenient && sectionsPresent < 3) {
        issues.push(`缺少核心栏位（${sectionsPresent}/${ARCHITECT_SECTION_MARKERS.length}，缺失：${missingSections.join('、')}）`);
    }
    return {
        ok: issues.length === 0,
        issues,
        sectionsPresent,
        sectionsTotal: ARCHITECT_SECTION_MARKERS.length,
    };
}

export function parseArchitectResponse(rawContent, { reasoningText = '', rules = {}, finishReason = '', maxTokens = null, responseFormat = 'xml' } = {}) {
    const rawOriginal = String(rawContent ?? '').trim();
    const raw = rawOriginal.replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi, '').trim();
    const fr = String(finishReason || '').trim().toLowerCase();
    if (fr === 'content_filter') {
        const detail = '上游触发内容审核拦截（finish_reason=content_filter）';
        const err = new Error(`单章细纲${detail}`);
        err.isValidationError = true;
        err.isContentFilter = true;
        err.issues = [detail];
        throw err;
    }
    if (!raw) {
        const rLen = String(reasoningText ?? '').trim().length;
        const maxLabel = Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0 ? String(Math.floor(Number(maxTokens))) : '当前';
        let detail = '模型返回为空';
        if (fr === 'length' || rLen > 0) {
            detail = `finish_reason=${fr || 'none'}，思考=${rLen}字，可能 Stage B MaxTok=${maxLabel} 被思考耗尽（建议调大 MaxTok 或单独降低 Stage B 思考强度）`;
        } else if (rawOriginal.length > 0) {
            detail = `原始=${rawOriginal.length}字，全部在 <think> 标签内`;
        } else {
            detail = `finish_reason=${fr || 'none'}，上游返回 0 字细纲`;
        }
        const err = new Error(`单章细纲模型返回为空（${detail}）`);
        err.isValidationError = true;
        err.issues = [detail];
        throw err;
    }
    const unwrapped = stripOuterCodeFences(raw);
    let blueprintText = '';
    const warnings = [];
    let parsedJsonOk = false;
    if (normalizeResponseFormat(responseFormat) !== 'xml') {
        try {
            blueprintText = parseArchitectJson(unwrapped).trim();
            parsedJsonOk = Boolean(blueprintText);
        } catch (error) {
            const fallbackXml = extractTolerantXmlTag(unwrapped, 'chapter_blueprint');
            if (fallbackXml.found && fallbackXml.content.trim()) {
                blueprintText = fallbackXml.content.trim();
                warnings.push('JSON 模式收到 XML 细纲，已自动兜底提取');
            } else {
                if (ARCHITECT_REFUSAL_RE.test(unwrapped)) {
                    const refErr = new Error('单章细纲触发模型拒答，已拦截丢弃');
                    refErr.isValidationError = true;
                    refErr.isRefusal = true;
                    refErr.issues = ['模型拒答或安全拒绝'];
                    throw refErr;
                }
                const err = new Error(`JSON 回复结构无效（${error.message}）`);
                err.isValidationError = true;
                err.issues = [error.message];
                throw err;
            }
        }
    }
    const foundXmlBlueprint = extractTolerantXmlTag(unwrapped, 'chapter_blueprint').found;
    if (!parsedJsonOk && !foundXmlBlueprint && ARCHITECT_REFUSAL_RE.test(unwrapped)) {
        const err = new Error('单章细纲触发模型拒答，已拦截丢弃');
        err.isValidationError = true;
        err.isRefusal = true;
        err.issues = ['模型拒答或安全拒绝'];
        throw err;
    }
    const xmlBlueprint = normalizeResponseFormat(responseFormat) === 'xml'
        ? extractTolerantXmlTag(unwrapped, 'chapter_blueprint')
        : null;
    if (normalizeResponseFormat(responseFormat) === 'xml' && !xmlBlueprint?.found && !rules.lenient) {
        const matchedStarts = ARCHITECT_SECTION_MARKERS
            .map(sec => sec.re.exec(unwrapped))
            .filter(Boolean)
            .map(m => m.index);
        if (matchedStarts.length >= 4 && unwrapped.length >= 80) {
            blueprintText = unwrapped.slice(Math.min(...matchedStarts)).trim();
            warnings.push('未检测到 <chapter_blueprint> 外层标签，已按五栏骨架自动兜底提取');
        } else {
            const err = new Error('未找到 <chapter_blueprint> 标签内容');
            err.isValidationError = true;
            err.issues = ['未找到 <chapter_blueprint> 标签内容'];
            throw err;
        }
    } else if (normalizeResponseFormat(responseFormat) === 'xml') {
        blueprintText = String(xmlBlueprint?.content || (rules.lenient ? unwrapped : '')).trim();
    }
    const check = validateArchitectBlueprint(blueprintText, rules);
    if (!check.ok) {
        const err = new Error(`单章细纲未通过校验：${check.issues.join('；')}`);
        err.isValidationError = true;
        err.issues = check.issues;
        throw err;
    }
    const bpRange = resolveEffectiveBlueprintRange(rules.targetWordRange || null, rules);
    if (blueprintText.length > Math.round((Number(bpRange.max) || 1350) * 1.4)) {
        warnings.push(`细纲偏长（${blueprintText.length} 字，动态建议 ${bpRange.min}~${bpRange.max} 字），可能压缩正文发挥空间`);
    }
    const microHits = Array.from(new Set(blueprintText.match(/骤然|半拍|指腹|眼底|迎面骨|指节/g) || []));
    if (microHits.length > 0) {
        warnings.push(`细纲含易传染微词：${microHits.join('、')}`);
    }
    return {
        blueprintText,
        reasoningText: String(reasoningText ?? '').trim(),
        sectionsPresent: check.sectionsPresent,
        sectionsTotal: check.sectionsTotal,
        chars: blueprintText.length,
        warnings,
    };
}

export function appendArchitectRetryFeedback(baseMessages = [], issues = [], attempt = 1, responseFormat = 'xml') {
    const list = (Array.isArray(issues) ? issues : [String(issues || '格式不符')])
        .map(s => String(s || '').trim())
        .filter(Boolean);
    const feedback = [
        `【系统格式校验退回 · 第 ${attempt} 次修正重试】`,
        '上一版输出未通过单章细纲校验，原因如下：',
        ...list.map((item, idx) => `${idx + 1}. ${item}`),
        normalizeResponseFormat(responseFormat) === 'xml'
            ? '请仅输出单一完整闭合的 <chapter_blueprint>...</chapter_blueprint> 块，不加代码块围栏或寒暄说明。'
            : '请只输出合法 JSON 对象，完整包含字符串字段 chapter_blueprint，不要输出 Markdown 代码围栏或其他字段。',
    ].join('\n');

    const cloned = baseMessages.map(m => ({ ...m }));
    for (let i = cloned.length - 1; i >= 0; i--) {
        if (cloned[i].role === 'user' && typeof cloned[i].content === 'string') {
            const stripped = cloned[i].content.replace(/\n\n【系统格式校验退回 · 第 \d+ 次修正重试】[\s\S]*$/, '');
            cloned[i].content = `${stripped}\n\n${feedback}`;
            return cloned;
        }
    }
    cloned.push({ role: 'user', content: feedback });
    return cloned;
}

export function inspectBlueprintHealth(blueprint = null, rules = {}) {
    const bpRange = resolveEffectiveBlueprintRange(rules.targetWordRange || null, rules);
    const minIdeal = bpRange.min;
    const maxIdeal = bpRange.max;
    if (!blueprint || !String(blueprint.blueprintText || '').trim()) {
        return {
            hasBlueprint: false,
            overallOk: false,
            chars: 0,
            inIdealRange: false,
            reasoningChars: 0,
            sectionsPresent: 0,
            sectionsTotal: ARCHITECT_SECTION_MARKERS.length,
            sections: ARCHITECT_SECTION_MARKERS.map(sec => ({
                key: sec.key,
                label: sec.label,
                present: false,
                chars: 0,
                minChars: 30,
                ok: false,
            })),
            beatCount: 0,
            hollowHits: 0,
            metaLeaks: 0,
            offscreenLeaks: 0,
            bareProtagLeaks: 0,
            refusalHits: 0,
            issuesCount: 0,
            phaseLabel: '',
            targetWordLabel: '',
            latencyMs: 0,
            attempts: 0,
            triggerSource: '',
            contextStats: null,
        };
    }

    const text = String(blueprint.blueprintText || '').trim();
    const reasoningChars = String(blueprint.reasoningText || '').trim().length;
    const validation = validateArchitectBlueprint(text, rules);

    const foundHeaders = [];
    for (const sec of ARCHITECT_SECTION_MARKERS) {
        const m = sec.re.exec(text);
        if (m) foundHeaders.push({ key: sec.key, start: m.index, bodyStart: m.index + m[0].length });
    }
    foundHeaders.sort((a, b) => a.start - b.start);
    const charByKey = new Map();
    for (let i = 0; i < foundHeaders.length; i++) {
        const cur = foundHeaders[i];
        const end = i + 1 < foundHeaders.length ? foundHeaders[i + 1].start : text.length;
        charByKey.set(cur.key, text.slice(cur.bodyStart, end).trim().length);
    }

    const minCharsMap = { tide: 30, beats: 120, payoff: 40, sparks: 40, ending: 30 };
    const sections = ARCHITECT_SECTION_MARKERS.map(sec => {
        const present = charByKey.has(sec.key);
        const chars = charByKey.get(sec.key) || 0;
        const minChars = minCharsMap[sec.key] || 30;
        return { key: sec.key, label: sec.label, present, chars, minChars, ok: present && chars >= minChars };
    });

    const beatMatches = text.match(/(?:^|\n)\s*[-*•]?\s*幕\s*[1-9一二三四五六七八九]/g);
    const beatCount = beatMatches ? beatMatches.length : 0;

    let phaseLabel = '';
    const tideSec = ARCHITECT_SECTION_MARKERS.find(s => s.key === 'tide');
    const tideMatch = tideSec ? tideSec.re.exec(text) : null;
    if (tideMatch) {
        const tokens = [...text.slice(tideMatch.index, tideMatch.index + 180).matchAll(/(展现|铺垫|兑现|余波)/g)].map(m => m[1]);
        const unique = [...new Set(tokens)];
        if (unique.length >= 2) phaseLabel = `${unique[0]} / ${unique[1]}`;
        else if (unique.length === 1) phaseLabel = unique[0];
    }

    const countMatches = (re, src) => {
        const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
        return (src.match(g) || []).length;
    };
    const textWithoutQuotes = text.replace(/[“"「『][^”"」』\n]{1,120}[”"」』]/g, '');
    const hollowHits = countMatches(ARCHITECT_HOLLOW_RE, textWithoutQuotes);
    const metaLeaks = rules.blockPanelStats ? countMatches(ARCHITECT_PANEL_RE, text) : 0;
    const offscreenLeaks = rules.blockOffscreenWords ? countMatches(ARCHITECT_OFFSCREEN_RE, text) : 0;
    const bareProtagLeaks = rules.blockBareProtag ? countMatches(/主角/, text.replace(ARCHITECT_PROTAG_ALLOWED_RE, '')) : 0;
    const refusalHits = validation.issues.some(i => i.includes('拒答')) ? 1 : 0;

    const chars = text.length;
    const inIdealRange = chars >= minIdeal && chars <= maxIdeal;
    const sectionsPresent = sections.filter(s => s.present).length;
    const overallOk = validation.ok && hollowHits === 0 && refusalHits === 0 && metaLeaks === 0 && offscreenLeaks === 0 && bareProtagLeaks === 0;

    return {
        hasBlueprint: true,
        overallOk,
        chars,
        inIdealRange,
        reasoningChars,
        sectionsPresent,
        sectionsTotal: ARCHITECT_SECTION_MARKERS.length,
        sections,
        beatCount,
        hollowHits,
        metaLeaks,
        offscreenLeaks,
        bareProtagLeaks,
        refusalHits,
        issuesCount: validation.issues.length,
        phaseLabel,
        targetWordLabel: String(blueprint.targetWordLabel || '').trim(),
        latencyMs: Math.max(0, Number(blueprint.latencyMs) || 0),
        attempts: Math.max(0, Number(blueprint.attempts) || 0),
        triggerSource: String(blueprint.triggerSource || '').trim(),
        contextStats: blueprint.contextStats && typeof blueprint.contextStats === 'object' ? { ...blueprint.contextStats } : null,
    };
}
