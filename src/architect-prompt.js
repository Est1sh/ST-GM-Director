/**
 * Stage B Single-Chapter Architect prompt builder, strict/lenient validator, and health inspector.
 */

import { assemblePresetSystemPrompt, getActivePromptPreset } from './prompt-presets.js';
import { buildResponseFormatInstruction, extractTolerantXmlTag, normalizeResponseFormat, parseArchitectJson, scrubXmlForJsonPrompt } from './response-format.js';

const ARCHITECT_REFUSAL_RE = /(?:抱歉[，,\s]*我无法|我不能(?:满足|协助|生成|提供|撰写)|作为(?:一名|一个)?\s*(?:AI|人工智能|语言模型)|无法(?:满足|处理|生成).{0,16}(?:请求|内容|安全|政策)|I['’]?m\s+sorry,?\s+I\s+can(?:not|'t)|I\s+cannot\s+(?:fulfill|comply|assist|generate|create)|As\s+an\s+AI\b|violates?\s+(?:my|our|the)\s+(?:safety|content|usage)\s+polic)/i;
const ARCHITECT_HOLLOW_RE = /(?:(?:内容|剧情|方案|结果|细节|后续)待定(?=[，。；\n\s]|$)|^待定(?=[，。；\n\s]|$)|同上|此处略|敬请期待|继续深锁|请自行补充|\bTBD\b|\bTODO\b|placeholder)/im;
const ARCHITECT_PANEL_RE = /(?:\b(?:HP|MP|SP|EXP)\s*[:：=]?\s*\d+|\bLv\.?\s*\d+)/i;
const ARCHITECT_OFFSCREEN_RE = /(?:玩家|屏幕外操纵者|回合指令|游戏回合|<input>)/;
const ARCHITECT_PROTAG_ALLOWED_RE = /去主角化|无主角光环|主角光环|主角中心|打破主角|反主角|并非[^。\n]{0,12}主角|不是[^。\n]{0,10}主角/g;

export const ARCHITECT_SECTION_MARKERS = Object.freeze([
    { key: 'tide', label: '拍子与潮汐', re: /(?:[\[\u3010]\s*拍子与潮汐\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?拍子与潮汐(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
    { key: 'beats', label: '一核多幕实体分镜', re: /(?:[\[\u3010]\s*一核多幕实体分镜\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?一核多幕实体分镜(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
    { key: 'payoff', label: '短线现钞与长线暗扣', re: /(?:[\[\u3010]\s*短线现钞与长线暗扣\s*[\]\u3011]|(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:\d+[.．、]\s*)?短线现钞与长线暗扣(?:\*{1,2})?(?:\s*[:：]|(?=\s|$)))/ },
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

export function buildArchitectUserMessages(contextBundle = {}, { settings = {}, preset = null } = {}) {
    const activePreset = preset || getActivePromptPreset(settings);
    const baseSystemPrompt = assemblePresetSystemPrompt(activePreset, 'stageB');

    const bpRange = resolveEffectiveBlueprintRange(contextBundle.targetWordRange, settings);
    const minBp = bpRange.min;
    const maxBp = bpRange.max;
    const isAutopilot = settings.narrativeMode === 'autopilot';
    const responseFormat = normalizeResponseFormat(settings.responseFormat);
    const isJson = responseFormat !== 'xml';
    let systemPrompt = isAutopilot ? `${baseSystemPrompt}\n${AUTOPILOT_STAGE_B_OVERRIDE}` : baseSystemPrompt;
    if (settings.enableMultiPov === false) systemPrompt = `${systemPrompt}\n${MULTI_POV_OFF_STAGE_B_OVERRIDE}`;
    if (settings.ignorePanelAndSkillMarkup === true) systemPrompt = `${systemPrompt}\n- 【视觉小说格式豁免（用户已启用）】：允许正文配套面板文字、<ruby> 与技能特效符号，不计入冗余噪音。`;
    if (settings.stopBlueprintAtFormalCombat === true) systemPrompt = `${systemPrompt}\n- 【正式战斗停表门禁（用户已启用）】：一旦剧情进入**正式战斗 / 正式切磋 / 生死决战 / 需按回合检定的严肃对决**，细纲必须停在“战斗触发 / 双方拉开阵势”的入口，**严禁在细纲里预演或模拟完整战斗过程与胜负结果**，留待正文与下一回合战斗面板/骰子实算；但**非正式小摩擦/突发短冲突**（如被推搡、突然暴起反手打回一下、未升级为死斗的零星过招）无需停表，可正常在细纲内推演收束。`;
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
            ? '体量偏紧凑，单幕或少数核心幕写透，平淡过渡用蒙太奇'
            : wr.densityTier === 'epic'
                ? '体量宽裕，每幕可从容写深并留足器物与人物呼吸'
                : wr.densityTier === 'standard'
                    ? '目标正文体量充实（扩写交给主模型），细纲保持紧凑骨节'
                    : '依目标篇幅弹性把控每幕深度';
        sections.push(`=== 目标正文篇幅标尺 ===\n目标正文篇幅：${wr.label}（${densityGuide}）`);
    }

    if (contextBundle.openingPhase === true) {
        const pureChars = Number(contextBundle.openingPhaseChars) || 0;
        sections.push(
            `=== 本章阶段信号：展现期（开篇） ===\n当前累计净正文约 ${pureChars.toLocaleString('en-US')} 字，处于开篇阶段且无受压历史，不计欠爽。默认以“展现”为主相（可兼轻量铺垫），把篇幅留给有反差、人物火花与原生异质细节的核心场。`,
        );
    }
    if (contextBundle.bookTelemetry?.formattedXml) {
        sections.push(isJson ? scrubXmlForJsonPrompt(contextBundle.bookTelemetry.formattedXml) : contextBundle.bookTelemetry.formattedXml);
    }
    if (Array.isArray(contextBundle.proseVoiceTelemetry?.alerts) && contextBundle.proseVoiceTelemetry.alerts.length > 0) {
        sections.push(`=== 上章客观读感告警（仅供避坑） ===\n- ${contextBundle.proseVoiceTelemetry.alerts.join(' ｜ ')}`);
    }
    sections.push([
        '=== 本章情节取舍 ===',
        '从已有欲望、关系、权力和未结后果中找本章看点。先推演此刻各方凭已知事实最可能采取什么行动，再安排用户会遇见什么；选与人物和局势最贴合、又能改变读者理解或处境的展开。本轮输入决定起手与用户亲自表达的意图，不限定世界只做日常小事，也不授权改写用户身份、能力、选择或既有关系。',
        '关键转折必须能沿着已成立的因果走到。设定说明某事可以发生，仍要说明它为何此刻进入这条人物线、谁有依据找到当事人、会承担什么结果。身份与关系决定权限、筹码和反应，语气或示好不会自行改变这些条件。意外、帮助、馈赠、冲突与新人物都可入场；若它们承担关键收获，应由已建立动机、线索或当前行动支撑，并留下相称后果。后台方案是未来可能，不是已经发生的铺垫或本章任务。',
        '先接住上章尚未结算、且在下一次有效行动前自然会发生的后果，只快进没有活戏的过程。独立线索按各自利益、人物和既有行动路线发展；同场出现不代表彼此相关。交叉时须有双方独立来路与动机、时机依据和各自利益后果。缺少其中任一依据，就分开推进，不用临时解释补出巧合。不要为把审计、伏笔或势力线全部带上而堆场景；一条因果扎实的主线足够，多余问题可明确留待后续。',
        '本章可以由冲突、交易、试验、追问、亲密互动、关系选择或其他已成立场景承载看点；不要求每章制造人际争执、对手或危机。若现实阻力确实迫使人物选择，就写清选择造成的具体后果；若已有活戏只是氛围、悬念或准备，则沿着它继续到有意义的关系、信息、局势或行动变化，不用新增人物或外部事件冒充结算。远期力量没成熟时可暂缓，当前行为仍应留下与因果相称的变化。亲密与试探承接真实欲望和既有边界，只有人物选择或关系确实变化时才升级。',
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
                '本章不可把用户输入平淡当作剧情平淡的理由；输入只决定起手位置与用户亲自表达的意图，仍须由你在成立的因果中安排看点。判断馈赠、机缘或力量来源是否自然，要核对给予者动机、已有铺垫或识别依据、交换与代价、后续关系或风险是否成立；问题在于便利收益没有这些支撑却独自包办人物弧光，不在于馈赠或偶然本身。偶然发现、帮助、教导、招揽和奇物都可作为入口，但必须接出具体因果与人物反应。不得为制造爽点而改写身份、权力关系或既有性格。',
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
        const dirBody = isJson ? scrubXmlForJsonPrompt(contextBundle.macroDirectorText) : contextBundle.macroDirectorText;
        sections.push(`=== ${head}（[1.] 仅供保一致，禁透传至前台明揭） ===\n${dirBody}`);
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
        sections.push(`=== 角色绑定世界书（蓝灯 ${wb.blueCount} 条 / 绿灯 ${wb.greenCount} 条） ===\n${wb.text}`);
    }
    if (contextBundle.mvuSummary) {
        sections.push(`=== 当前状态变量快照（只读参考） ===\n${contextBundle.mvuSummary}`);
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
        ? `=== 本轮用户最新输入（执行微调/补充方向） ===\n${impulse || '（空）'}`
        : `=== 本轮用户最新输入（必须诚实承接） ===\n${impulse || '（空）'}`);

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: sections.join('\n\n') },
        { role: 'system', content: `【细纲定稿前取舍】先反查承担本章核心收获的那一幕：抽掉这份预定收获，相关人物还会基于已成立的动机，在此时此地做出同样行动吗？若相遇、转交、放行仅为交付收获而发生，改排这幕，沿本轮已成立的关系或冲突交付真实进展；待收益有来路再兑现。身份、关系或能力的变化也必须由当场行为与既有条件挣到。\n\n【宿主最终输出协议｜${responseFormat.toUpperCase()}】\n${formatInstruction}` },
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
    const maxAllowed = Math.max(800, Number(rules.blueprintHardMaxChars) || 4000);
    const lenient = Boolean(rules.lenient);
    const checkPanel = Boolean(rules.blockPanelStats);
    const checkOffscreen = Boolean(rules.blockOffscreenWords);
    const checkProtag = Boolean(rules.blockBareProtag);

    if (!text) {
        issues.push('细纲内容为空');
        return { ok: false, issues, sectionsPresent: 0, sectionsTotal: ARCHITECT_SECTION_MARKERS.length };
    }
    if (ARCHITECT_REFUSAL_RE.test(text)) {
        issues.push('命中模型拒答话术，已拦截');
    }
    if (!lenient) {
        if (text.length < 80) issues.push(`细纲过短（仅 ${text.length} 字）`);
        if (text.length > maxAllowed) issues.push(`细纲超长（${text.length} 字，上限 ${maxAllowed} 字）`);
        if (ARCHITECT_HOLLOW_RE.test(text)) issues.push('包含空壳占位词（如待定/同上/TBD）');
        if (checkPanel && ARCHITECT_PANEL_RE.test(text)) issues.push('包含禁用游戏面板数值（HP/MP/SP/EXP/Lv）');
        if (checkOffscreen && ARCHITECT_OFFSCREEN_RE.test(text)) issues.push('包含戏外称谓（玩家/<input>/回合指令）');
        if (checkProtag && /主角/.test(text.replace(ARCHITECT_PROTAG_ALLOWED_RE, ''))) {
            issues.push('包含裸“主角”称谓');
        }
    }

    let sectionsPresent = 0;
    const missingSections = [];
    for (const sec of ARCHITECT_SECTION_MARKERS) {
        if (sec.re.test(text)) sectionsPresent++;
        else missingSections.push(sec.label);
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
    if (!raw) {
        const fr = String(finishReason || '').trim().toLowerCase();
        const rLen = String(reasoningText ?? '').trim().length;
        const maxLabel = Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0 ? String(Math.floor(Number(maxTokens))) : '当前';
        let detail = '模型返回为空';
        if (fr === 'content_filter') {
            detail = 'finish_reason=content_filter，上游触发内容审核拦截';
        } else if (fr === 'length' || rLen > 0) {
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
    const foundXmlBlueprint = extractTolerantXmlTag(unwrapped, 'chapter_blueprint').found;
    if (ARCHITECT_REFUSAL_RE.test(unwrapped) && !foundXmlBlueprint) {
        const err = new Error('单章细纲触发模型拒答，已拦截丢弃');
        err.isValidationError = true;
        err.isRefusal = true;
        err.issues = ['模型拒答或安全拒绝'];
        throw err;
    }
    let blueprintText = '';
    const warnings = [];
    if (normalizeResponseFormat(responseFormat) !== 'xml') {
        try {
            blueprintText = parseArchitectJson(unwrapped).trim();
        } catch (error) {
            const fallbackXml = extractTolerantXmlTag(unwrapped, 'chapter_blueprint');
            if (fallbackXml.found && fallbackXml.content.trim()) {
                blueprintText = fallbackXml.content.trim();
                warnings.push('JSON 模式收到 XML 细纲，已自动兜底提取');
            } else {
                const err = new Error(`JSON 回复结构无效（${error.message}）`);
                err.isValidationError = true;
                err.issues = [error.message];
                throw err;
            }
        }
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
    const minIdeal = Number(rules.blueprintIdealMinChars) || 400;
    const maxIdeal = Number(rules.blueprintIdealMaxChars) || 1500;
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
    const tideStart = text.indexOf('[拍子与潮汐]');
    if (tideStart >= 0) {
        const tokens = [...text.slice(tideStart, tideStart + 180).matchAll(/(展现|铺垫|兑现|余波)/g)].map(m => m[1]);
        const unique = [...new Set(tokens)];
        if (unique.length >= 2) phaseLabel = `${unique[0]} / ${unique[1]}`;
        else if (unique.length === 1) phaseLabel = unique[0];
    }

    const countMatches = (re, src) => {
        const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
        return (src.match(g) || []).length;
    };
    const hollowHits = countMatches(ARCHITECT_HOLLOW_RE, text);
    const metaLeaks = rules.blockPanelStats ? countMatches(ARCHITECT_PANEL_RE, text) : 0;
    const offscreenLeaks = rules.blockOffscreenWords ? countMatches(ARCHITECT_OFFSCREEN_RE, text) : 0;
    const bareProtagLeaks = rules.blockBareProtag ? countMatches(/主角/, text.replace(ARCHITECT_PROTAG_ALLOWED_RE, '')) : 0;
    const refusalHits = countMatches(ARCHITECT_REFUSAL_RE, text);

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
