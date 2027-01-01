/**
 * Unified -100..0..+100 Story Flavor Mixer with hard positive budget cap (sum(pos) <= 100),
 * independent negative range (-100..-1), per-dimension editable literary prompts,
 * custom user flavors, presets, and Delta-Only XML compilation (0 bytes when all 0).
 */

export const FLAVOR_POSITIVE_BUDGET = 100;

export const FLAVOR_GROUPS = Object.freeze([
    { id: 'narrative', label: '叙事节奏与题材' },
    { id: 'emotion', label: '情感与亲密张力' },
    { id: 'edge', label: '暗面与强刺激' },
    { id: 'custom', label: '自定义风味' },
]);

export const BUILTIN_FLAVOR_DIMENSIONS = Object.freeze([
    // Narrative & Genre
    {
        id: 'royal_progression',
        name: '王道成长',
        group: 'narrative',
        builtin: true,
        positivePrompt: "主推清晰的蓄能—试炼—跃迁—余波成长弧，可按局势自由选用或混搭四路：① 硬限制破局（把代价、冷却、距离或克制摆上台面，靠旧手段组合与环境杠杆智胜强敌）；② 撞墙蜕变（先让惯用打法在更高位格前失灵，写出试错舍旧习的磨砺，再凭实绩硬仗证明成长）；③ 旧种子合流（高潮翻盘所用招数、人脉与认知全在前文各自埋过局限，绝境咬合绽放）；④ 镜像升格（借强敌映照自身旧执念，赢下交锋同步打开心境与阶层格局）。严禁无铺垫白捡外挂或把周遭写成排队送经验的降智垫脚石。",
        negativePrompt: "淡化练级破境、实力阶梯考核与资源爬坡打卡，不把叙事重心放在体系升级上。",
    },
    {
        id: 'hot_blood',
        name: '热血破局',
        group: 'narrative',
        builtin: true,
        positivePrompt: "在高势能节点拉满孤注一掷的锐气与破局锋芒，可自由化用四路：① 明知悬殊仍亮剑（算清实力差距与伤残、退路断绝等真实代价，仍为不可退让的底线或某个人主动押注）；② 无言分工托底（混乱高压瞬间靠长期默契交出后背，有人甘扛最苦缺口换队友致命窗口）；③ 极静蓄压后短句爆发（临界时刻收紧修辞、裁掉长篇豪言，用平直硬短句与决绝动作打出反转）；④ 活法信念正面对撞（不丑化对手尊严，借棘手强敌衬出赢局分量）。严禁空洞嘴炮感化或靠对手失智放水凑廉价燃感。",
        negativePrompt: "弱化高烈度正面拼命、生死豪赌与情绪鼓动型对抗，冲突优先走冷静周旋、退让或现实妥协。",
    },
    {
        id: 'mystery_deduction',
        name: '悬疑智斗',
        group: 'narrative',
        builtin: true,
        positivePrompt: "主推公平透明的高智商侦查与心理拆招，可自由化用四路：① 先立唯一解的公平排除链（后台先定唯一真相，前台借现场物理痕迹、时间差与证词矛盾严分观察与推论，越推越通透）；② 心理型红鲱鱼（嫌疑人躲闪遮掩只因另藏欠债、私情或自保小秘密，查穿后反衬真凶冷静）；③ 硬规则漏洞黑客战（把早就公开的死规则当代码反推，在暴露成本下压缩排查半径、诱导对手自触红线）；④ 前提置换与人性破壳（借常识盲区藏底牌，剥开冷逻辑后露出滚烫人情）。严禁临场乱造生僻专词、突发读心，或在非金融案中万能套用查出微小数额异常。",
        negativePrompt: "弱化连环谜案、藏线索式盘问与高强度侦查拆招，不强行把普通人情事扭成悬疑套娃。",
    },
    {
        id: 'faction_intrigue',
        name: '权谋博弈',
        group: 'narrative',
        builtin: true,
        positivePrompt: "主推深水利益博弈与体制张力，可自由化用四路：① 脆弱依赖网（写清各方各自被钱粮、兵权、法统、派系与名声卡住的脖子，令每次让步与越界皆显千钧重量）；② 利益矩阵顺势阳谋（不指望对手犯蠢，搭出对手越理性自保就越不得不入局的阳谋）；③ 信息差空城计与代理人缓冲（借身份包装与中间人隔山打牛、言留半步，代替街头撕破脸）；④ 多方撞车与底层震荡（多股算盘在公共事件撞车留长尾政治债，上层政令直击市井生计）。严禁把政敌写成只懂当面咆哮的脸谱蠢人。",
        negativePrompt: "减少派系倾轧、官场套话与多层利益算计，避免让普通互动处处充满防备与政治试探。",
    },
    {
        id: 'daily_warmth',
        name: '日常烟火',
        group: 'narrative',
        builtin: true,
        positivePrompt: "慷慨分墨给有质感的生活切片与鲜活人味，可自由化用四路：① 空白日常画布（剥离大危机，借一顿饭、避雨、修旧物或并肩赶路放大人物间微妙距离与松弛本性）；② 器物风物立世（借炭火气味、食物火候、衣物磨损、市井叫卖与季节地方小规矩替代说明文）；③ 一鱼多吃低重力暗流（烟火日常同步承载人物反差、羁绊升温或远方风云吹来的极微细沙）；④ 旧物与共享习惯回响（借反复相处沉淀的暗号与旧物对比出岁月温热）。严禁把缺反差与增量的单人跑腿、采买与客套寒暄抻成流水账。",
        negativePrompt: "压缩常规起居、吃饭逛街与舒缓日常过渡，优先用简练蒙太奇掠过并尽快切入核心事件与戏剧冲突。",
    },
    {
        id: 'dry_humor',
        name: '搞笑吐槽',
        group: 'narrative',
        builtin: true,
        positivePrompt: "主推高级反差喜剧与自然冷幽默，可自由化用四路：① 正剧架势演荒诞（用史诗严肃腔调或战略推演架势一本正经处理鸡毛蒜皮，拉满期待落差）；② 缺陷闯祸加现世报（角色因贪财、嘴硬或爱面子自己迈坑，立刻吃一记合乎逻辑的痛快回旋镖）；③ 常识吐槽役坐镇（荒诞撞在清醒正常人的内心干冷吐槽上才响，常识担当被迫同流合污反差更炸）；④ 信息错位鸡同鸭讲（多方误解前提却各说各理滚出社交核爆，见好就收干脆切场不解释笑话）。严禁低幼扮丑、烂梗复读或在严肃真情时刻硬插闹剧毁气氛。",
        negativePrompt: "收敛吐槽、谐谑打趣与反差喜剧感，整体维持严肃克制的正剧语调。",
    },
    // Emotion & Intimacy
    {
        id: 'pure_romance',
        name: '纯爱甜宠',
        group: 'emotion',
        builtin: true,
        positivePrompt: "主推滚烫克制、后劲十足的双向心动，可自由化用四路：① 对等机锋攻守互换（智力与尊严势均力敌的拌嘴试探，轻戳软肋再嘴硬护体面反将一军，透出专属电波默契）；② 话不说破的潜台词（绕开直白宣爱，借争论小物、添衣带伞、多绕半条街或替对方挡去尴尬沉默渗出心意）；③ 被默默记住的偏爱实证（不经意流露连对方自己都忘了提的口味、伤疤或小习惯）；④ 蓄能破冰兑现（借独处或狼狈时刻卸下假面、主动越过一小步界线打破原地客套）。严禁无因果一秒倒贴、干瘪工业糖精或千人一面脸红发软模板。",
        negativePrompt: "弱化直球甜宠与高浓度浪漫示爱，关系发展保持理性克制或以事务、生存与同盟为主轴。",
    },
    {
        id: 'romantic_harem',
        name: '暧昧后宫',
        group: 'emotion',
        builtin: true,
        positivePrompt: "主推高格调多角情感与立体群像拉扯，可自由化用四路：① 横向群像网（多位角色彼此间拥有真实友情、互怼、立场分歧与私下交集，绝不围单人公转）；② 心理手术刀式羁绊（每段感情各自精准照见对方不同侧面的隐秘伤疤、孤寂或骄傲底色，而非相貌标签集邮）；③ 时间沉淀与尊严磨合（正面写出吃醋、占有欲试探、精力分配两难与外人目光压力，靠诚实担当换取可信共存）；④ 体面灰度修罗场与“不在场的在场”（体面人话留半句的温柔较劲，或借旧物习惯投下远方余震）。严禁为捧一人刻意丑化降智另一人。",
        negativePrompt: "避免多角暧昧拉扯与感情竞争修罗场，情感线保持克制或单一稳定聚焦。",
    },
    {
        id: 'intimate_nsfw',
        name: '亲密张力 / 涩涩（NSFW）',
        group: 'emotion',
        builtin: true,
        positivePrompt: "在关系进度、情境张力与人物本性契合时，主动护航高上限感官情欲张力——既护航信任升温后的不受打扰独处与暖色亲密，也护航敌对、交易、猜忌与生死对峙锋芒下的高热度危险色气（绝不因拉高色气而削弱既有立场对立与防线），可自由化用五路：① 延迟与将触未触微距（拉长越线前的呼吸温差、衣料摩擦、落在脉搏上的停顿与借谈正事掩饰失控，替代全景解剖扫描）；② 流动权力摆锤（物理高位者可能在情绪上失守，被动方凭凝视、停顿或直戳心窝的言语反客为主，主导权反复易手）；③ 伪装禁忌与真情失守（试探、交易或对立关系里分不清哪一寸颤栗是演戏还是动真情）；④ 性格声口棱镜（强势掌控者失态仍带锋芒，克制体面者破防透出羞恼反扑，生涩者显出笨拙交付）；⑤ 结构性事后余波（写透潮热退去后的气压骤变、狼狈沉默、意外温柔与关系永久改写）。严禁流水线解剖学词表、油腻套话，亦严禁替用户强行拍板不可逆核心关系升级。",
        negativePrompt: "保持清水克制的叙事边界，避免主动铺陈情欲暗示、感官挑逗或成人向亲密推进，关系重心留在精神默契与故事事件。",
    },
    {
        id: 'melancholy_emo',
        name: '伤感 emo',
        group: 'emotion',
        builtin: true,
        positivePrompt: "主推克制绵长的酸涩与岁月余韵，可自由化用四路：① 无人作恶的错位遗憾（两个好人因成长步调、现实重担、阴差阳错的时机或少迈出的一小步渐行渐远）；② 旧物旧址与季节循环静默对照（重回旧地或重复当年动作，唯独身边已换境遇与故人）；③ 极简冷白描与环境留白（越痛越砍哭嚎独白与形容词，改写冷茶、关门声与照常运转的街景让情绪渗出）；④ 温柔与无常并置（平静欢笑下藏着注定散场的清醒认知）。严禁无病呻吟、矫情叹息或缺乏铺垫的廉价煽情。",
        negativePrompt: "避免长期笼罩在低气压、追悔自怜与压抑忧郁中，保留明快呼吸与向前的行动力。",
    },
    // Dark & High-Stimulus
    {
        id: 'angst_tragedy',
        name: '虐心发刀',
        group: 'edge',
        builtin: true,
        positivePrompt: "在温情厚度攒足后允许沉重必然的悲剧落槌，可自由化用四路：① 温情基座依铁律坍塌（先花耐心立住真实羁绊与日常暖意，再让早埋的世界冷酷规则与人物执念必然咬合出崩塌，绝非随机降祸）；② 价值两难撕裂（救此人必负彼人、守大义必碎私情，无论怎么选都亲手碾碎珍视之物）；③ 主动赴局的悲剧尊严（看清代价后仍因爱、责任或骄傲亲自迈上不归路，化被动惨状为崇高重量）；④ 落刀收墨反差（最痛一刻压低音量冷白描，闪回微小旧约并保留一丝人性体面微光）。严禁无铺垫连续随机发刀或廉价折磨。",
        negativePrompt: "避免强行制造无法挽回的悲剧牺牲、刻意虐心或无出口的持续情绪重创，保留体面的缓冲与回报出口。",
    },
    {
        id: 'dark_grim',
        name: '黑深残压迫',
        group: 'edge',
        builtin: true,
        positivePrompt: "主推冷静写实的制度与生存压迫，可自由化用四路：① 制度与资源分配绞杀（借稀缺物资、等级壁垒、人命标价与善举必付重价的冷硬现实生出寒意，不靠廉价血浆猎奇）；② 善意受罚与缓慢异化（体面人在生存死角里为护在意之人一次次吞下灰色妥协，回首已洗不掉泥）；③ 高位无恨意的例行碾压（对手仅出于公事损耗或冷漠弃子便碾碎底层筹谋，逼出生存韧性）；④ 稀缺微温反差底色（保留极少数真实凡人暖意与笨拙底线防读者麻木）。严禁为黑而黑、全员神经病或违背位格逻辑的无征兆死局。",
        negativePrompt: "弱化极端残酷的制度绞杀、无底线弱肉强食与灰暗绝望底色，保持合理的秩序安全感与人情温度。",
    },
    {
        id: 'betrayal_twist',
        name: '背叛反转',
        group: 'edge',
        builtin: true,
        positivePrompt: "在全卷稀缺关键节点筹备后劲十足的立场倒戈或表里错位反转，可自由化用四路：① 表里双解与克制微违和（表层信任在当时完全合情合理，前期仅极克制埋 1~2 处违背局部利益或成本天平的小破绽，揭穿瞬间旧线索全线咬合）；② 全程零 OOC 视角重构（背叛者性格从未突变，只是己方把算计或绝望误读成了温情）；③ 情感与生存/理念死结（背叛者真心在意过，却在血仇、保命筹码或理念死岔前扣下扳机）；④ 信任坍塌长尾余波（揭穿后旧记忆全线变色并重排周边站队）。严禁为惊讶吃书或按章批发无脑背刺。",
        negativePrompt: "避免安排熟人无兆背刺、盟友突兀反水或刻意制造全员不可信的猜忌反转。",
    },
    {
        id: 'yandere_taboo',
        name: '病娇 / 禁忌扭曲',
        group: 'edge',
        builtin: true,
        positivePrompt: "在严格契合角色档案底色与创伤的前提下刻画危险扭曲的依恋，可自由化用四路：① 畸形自洽的守护闭环（在偏执者逻辑里，监控、隔离与清除外界接触皆出于扭曲而真诚的保护）；② 甜美居家美学 × 冰冷控制欲（用无微不至的照料与温柔语调包裹滴水不漏的退路封锁，越温柔越窒息）；③ 安全港彻底颠覆（风暴中唯一避风港竟正是制造孤立与风暴的源头）；④ 控制权拉锯与反向驯服（被困方同样可能借虚弱、依赖或直戳偏执软肋反向套牢掌控者，形成危险共生）。严禁把普通正常角色凭空改写成脸谱化发疯模板。",
        negativePrompt: "避免滑向病态控制、囚禁占有、偏执自毁或违背人物常态的极端扭曲依恋桥段。",
    },
    {
        id: 'ntr_tension',
        name: 'NTR / 越界情感张力',
        group: 'edge',
        builtin: true,
        positivePrompt: "仅在角色动机、现实掣肘或关系裂缝有扎实因果支撑时，刻画极高心理张力的越界拉扯，可自由化用五路：① 高纯度极性对照基座（先立住值得珍视的温情默契，裂口切自长期忽视、现实无力感、债务位格掣肘或孤独空洞）；② 温水煮蛙合理化滑坡（从只此一次、还人情或替另一半解围的微妥协起步，在愧疚与认知失调中逐格退守直至不可逆依赖）；③ 居家神圣感 × 暗处违和的戏剧反讽（安心叮嘱、旧信物与延迟回信、新习惯、视线躲闪并置，家常话句句双关）；④ 四向分轨（被动失守写否认自欺与无力焦虑；主动攻略写拆解裂缝攻心；默许共谋写游戏失控滑向情感易主；先爱错失写迟疑错过的蚀骨悔恨）；⑤ 惨烈真实的信任余震。严禁机械降智一秒出轨或无视既有因果强毁体验。",
        negativePrompt: "严禁主动引入第三方夺爱、情感出轨、背德越界或刻意引发绿色猜忌与被夺走羞辱感的相关桥段。",
    },
]);

export const FLAVOR_PRESETS = Object.freeze([
    {
        id: 'reset',
        name: '清空归零',
        weights: {},
    },
    {
        id: 'royal_mystery',
        name: '王道热血悬疑',
        weights: { royal_progression: 40, mystery_deduction: 35, hot_blood: 25 },
    },
    {
        id: 'sweet_daily',
        name: '纯爱微甜 · 避雷虐/NTR',
        weights: { daily_warmth: 45, pure_romance: 40, dry_humor: 15, angst_tragedy: -85, ntr_tension: -100 },
    },
    {
        id: 'dark_intrigue',
        name: '暗黑高张力权谋',
        weights: { faction_intrigue: 40, dark_grim: 35, mystery_deduction: 25, dry_humor: -40 },
    },
    {
        id: 'intimate_slowburn',
        name: '暧昧升温 · 护航涩涩',
        weights: { pure_romance: 35, intimate_nsfw: 40, daily_warmth: 25, angst_tragedy: -80, ntr_tension: -100 },
    },
]);

export function createDefaultFlavorProfile() {
    return {
        weights: {},
        overrides: {}, // { [dimId]: { positivePrompt?, negativePrompt? } }
        customDimensions: [], // [{ id, name, group: 'custom', positivePrompt, negativePrompt }]
    };
}

export function normalizeFlavorProfile(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const weights = {};
    const rawWeights = src.weights && typeof src.weights === 'object' ? src.weights : {};
    const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
    let posUsed = 0;
    for (const [k, val] of Object.entries(rawWeights)) {
        const key = String(k || '').trim();
        if (!key || FORBIDDEN_KEYS.has(key)) continue;
        let num = Math.round(Number(val));
        if (!Number.isFinite(num) || num === 0) continue;
        num = Math.max(-100, Math.min(100, num));
        if (num > 0) {
            const room = Math.max(0, FLAVOR_POSITIVE_BUDGET - posUsed);
            if (room <= 0) continue;
            num = Math.min(num, room);
            posUsed += num;
        }
        if (num !== 0) weights[key] = num;
    }

    const overrides = {};
    const rawOv = src.overrides && typeof src.overrides === 'object' ? src.overrides : {};
    for (const [k, val] of Object.entries(rawOv)) {
        const key = String(k || '').trim();
        if (!key || FORBIDDEN_KEYS.has(key) || !val || typeof val !== 'object') continue;
        const entry = {};
        if (typeof val.positivePrompt === 'string') entry.positivePrompt = val.positivePrompt.trim();
        if (typeof val.negativePrompt === 'string') entry.negativePrompt = val.negativePrompt.trim();
        if (entry.positivePrompt !== undefined || entry.negativePrompt !== undefined) {
            overrides[key] = entry;
        }
    }

    const customDimensions = [];
    const seen = new Set(BUILTIN_FLAVOR_DIMENSIONS.map(d => d.id));
    if (Array.isArray(src.customDimensions)) {
        for (const item of src.customDimensions) {
            if (!item || typeof item !== 'object') continue;
            const baseId = String(item.id || '').trim().replace(/[^\w-]/g, '_').replace(/^_+|_+$/g, '') || 'custom_item';
            const name = String(item.name || '').trim().slice(0, 32);
            if (!name || FORBIDDEN_KEYS.has(baseId)) continue;
            let id = baseId;
            let suffix = 2;
            while (seen.has(id)) {
                id = `${baseId}_${suffix++}`;
            }
            seen.add(id);
            customDimensions.push({
                id,
                name,
                group: 'custom',
                builtin: false,
                positivePrompt: String(item.positivePrompt || '').trim(),
                negativePrompt: String(item.negativePrompt || '').trim(),
            });
        }
    }
    return { weights, overrides, customDimensions };
}

export function listFlavorDimensions(profile) {
    const norm = normalizeFlavorProfile(profile);
    const builtins = BUILTIN_FLAVOR_DIMENSIONS.map(d => {
        const ov = norm.overrides[d.id] || {};
        return {
            ...d,
            positivePrompt: ov.positivePrompt !== undefined ? ov.positivePrompt : d.positivePrompt,
            negativePrompt: ov.negativePrompt !== undefined ? ov.negativePrompt : d.negativePrompt,
            isOverridden: Boolean(ov.positivePrompt !== undefined || ov.negativePrompt !== undefined),
            value: Number(norm.weights[d.id] || 0),
        };
    });
    const customs = norm.customDimensions.map(d => ({
        ...d,
        isOverridden: false,
        value: Number(norm.weights[d.id] || 0),
    }));
    return [...builtins, ...customs];
}

export function computePositiveBudgetUsage(profile) {
    const weights = profile?.weights && typeof profile.weights === 'object' ? profile.weights : {};
    let used = 0;
    for (const v of Object.values(weights)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) used += Math.round(n);
    }
    used = Math.min(FLAVOR_POSITIVE_BUDGET, used);
    return { used, remaining: Math.max(0, FLAVOR_POSITIVE_BUDGET - used), cap: FLAVOR_POSITIVE_BUDGET };
}

/**
 * Sets one dimension's weight inside [-100, 100] while enforcing sum(max(0, w)) <= 100
 * without mutating any other slider. Returns { profile, applied, clamped }.
 */
export function setFlavorWeight(profile, dimId, requestedValue) {
    const norm = normalizeFlavorProfile(profile);
    const key = String(dimId || '').trim();
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return { profile: norm, applied: 0, clamped: false, budget: computePositiveBudgetUsage(norm) };
    }
    const rawTarget = Math.round(Number(requestedValue));
    const target = Number.isFinite(rawTarget) ? Math.max(-100, Math.min(100, rawTarget)) : 0;

    let otherPos = 0;
    for (const [k, v] of Object.entries(norm.weights)) {
        if (k === key) continue;
        if (v > 0) otherPos += v;
    }

    let applied = target;
    let clamped = false;
    if (target > 0) {
        const maxAllowed = Math.max(0, FLAVOR_POSITIVE_BUDGET - otherPos);
        if (target > maxAllowed) {
            applied = maxAllowed;
            clamped = true;
        }
    }

    if (applied === 0) delete norm.weights[key];
    else norm.weights[key] = applied;
    return { profile: norm, applied, clamped, budget: computePositiveBudgetUsage(norm) };
}

export function applyFlavorPreset(profile, presetId) {
    const norm = normalizeFlavorProfile(profile);
    const preset = FLAVOR_PRESETS.find(p => p.id === presetId);
    if (!preset) return norm;
    norm.weights = {};
    let cur = norm;
    for (const [k, v] of Object.entries(preset.weights)) {
        cur = setFlavorWeight(cur, k, v).profile;
    }
    return cur;
}

export function updateFlavorDimensionPrompt(profile, dimId, { positivePrompt, negativePrompt } = {}) {
    const norm = normalizeFlavorProfile(profile);
    const key = String(dimId || '').trim();
    const custom = norm.customDimensions.find(d => d.id === key);
    if (custom) {
        if (typeof positivePrompt === 'string') custom.positivePrompt = positivePrompt.trim();
        if (typeof negativePrompt === 'string') custom.negativePrompt = negativePrompt.trim();
        return norm;
    }
    const builtin = BUILTIN_FLAVOR_DIMENSIONS.find(d => d.id === key);
    if (!builtin) return norm;
    const nextOv = { ...(norm.overrides[key] || {}) };
    if (typeof positivePrompt === 'string') {
        const trimmed = positivePrompt.trim();
        if (trimmed === builtin.positivePrompt) delete nextOv.positivePrompt;
        else nextOv.positivePrompt = trimmed;
    }
    if (typeof negativePrompt === 'string') {
        const trimmed = negativePrompt.trim();
        if (trimmed === builtin.negativePrompt) delete nextOv.negativePrompt;
        else nextOv.negativePrompt = trimmed;
    }
    if (Object.keys(nextOv).length === 0) delete norm.overrides[key];
    else norm.overrides[key] = nextOv;
    return norm;
}

export function resetFlavorDimensionPrompt(profile, dimId) {
    const norm = normalizeFlavorProfile(profile);
    delete norm.overrides[String(dimId || '').trim()];
    return norm;
}

export function addCustomFlavorDimension(profile, { name, positivePrompt = '', negativePrompt = '' } = {}) {
    const norm = normalizeFlavorProfile(profile);
    const cleanName = String(name || '').trim().slice(0, 32);
    if (!cleanName) return { profile: norm, error: '风味名称不能为空' };
    const id = `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    norm.customDimensions.push({
        id,
        name: cleanName,
        group: 'custom',
        builtin: false,
        positivePrompt: String(positivePrompt || '').trim() || `在合适时机自然体现「${cleanName}」的戏剧质感与细节层次，服从硬事实与人物性格边界。`,
        negativePrompt: String(negativePrompt || '').trim() || `避免主动引入「${cleanName}」相关桥段或刻意堆砌该要素。`,
    });
    return { profile: norm, id, error: '' };
}

export function removeCustomFlavorDimension(profile, dimId) {
    const norm = normalizeFlavorProfile(profile);
    const key = String(dimId || '').trim();
    norm.customDimensions = norm.customDimensions.filter(d => d.id !== key);
    delete norm.weights[key];
    return norm;
}

/**
 * Classifies active flavor dimensions into absolute + relative hybrid tiers so
 * high-budget multi-flavor blends (e.g. 40/35/25) establish clear lead anchors
 * without letting a lone +10% light sprinkle hijack the story.
 */
export function classifyFlavorTiers(profile) {
    const dims = listFlavorDimensions(profile);
    const posAll = dims
        .filter(d => Number(d.value || 0) > 0 && String(d.positivePrompt || '').trim().length > 0)
        .sort((a, b) => b.value - a.value);
    const negAll = dims
        .filter(d => Number(d.value || 0) < 0 && String(d.negativePrompt || '').trim().length > 0)
        .sort((a, b) => a.value - b.value);
    const posUsed = posAll.reduce((acc, d) => acc + Number(d.value || 0), 0);
    const maxPos = posAll.length > 0 ? Number(posAll[0].value || 0) : 0;

    const posPrimary = [];
    const posSecondary = [];
    const posLight = [];
    for (const d of posAll) {
        const v = Number(d.value || 0);
        const isPrimary = v >= 60 || (posUsed >= 60 && v >= 35 && v >= maxPos - 5);
        if (isPrimary) posPrimary.push(d);
        else if (v >= 25) posSecondary.push(d);
        else posLight.push(d);
    }

    const negHard = [];
    const negSoft = [];
    for (const d of negAll) {
        const v = Number(d.value || 0);
        if (v <= -70) negHard.push(d);
        else negSoft.push(d);
    }

    return {
        posPrimary,
        posSecondary,
        posLight,
        negSoft,
        negHard,
        posUsed,
        maxPos,
        posCount: posAll.length,
        negCount: negAll.length,
        activeCount: posAll.length + negAll.length,
    };
}

/**
 * Delta-Only compiler: returns "" when all dimensions are 0 (0 token injection).
 * Never emits noise for untouched items. Uses each dimension's literary prompt text,
 * hybrid relative+absolute primary anchoring, active negative diversion, and
 * multi-flavor unified coordination grammar when >= 2 dimensions are active.
 */
export function compileFlavorProfileXml(profile) {
    const {
        posPrimary,
        posSecondary,
        posLight,
        negSoft,
        negHard,
        posCount,
        negCount,
        activeCount,
    } = classifyFlavorTiers(profile);

    if (activeCount === 0) {
        return '';
    }

    const lines = ['<story_flavor_profile>'];
    lines.push('【剧情风味调味指令（仅列用户显式调整项；未列维度顺其自然演化，无需刻意削弱）】');

    const pushPos = (title, list) => {
        const items = list.filter(d => String(d.positivePrompt || '').trim());
        if (items.length === 0) return;
        lines.push(`- ${title}：`);
        for (const d of items) {
            lines.push(`  · ${d.name}（+${d.value}%）：${String(d.positivePrompt).trim()}`);
        }
    };
    const pushNeg = (title, list) => {
        const items = list.filter(d => String(d.negativePrompt || '').trim());
        if (items.length === 0) return;
        lines.push(`- ${title}：`);
        for (const d of items) {
            lines.push(`  · ${d.name}（${d.value}%）：${String(d.negativePrompt).trim()}`);
        }
    };

    const primaryTitle = posPrimary.length > 1
        ? '核心联合主调（高占比领衔锚定，主动牵引事件骨架与叙事重心）'
        : '核心主调（高权重优先锚定，主动牵引事件骨架与叙事重心）';
    pushPos(primaryTitle, posPrimary);
    pushPos('协同偏向（自然融入同一场景的人物关系、情绪纹理与博弈质感）', posSecondary);
    pushPos('轻量点缀（契机合适时顺势点出，不硬抢主戏）', posLight);
    pushNeg('尽量少写并主动分流（非硬因果不主动触发，同类冲突优先改走正向主调或其余自然路线）', negSoft);
    pushNeg('强烈避开/硬避雷与主动改道（除非硬因果或保护区铁律迫不得已，严禁主动编排；将原本张力空位转向正向主调或现实博弈/人物成长等安全引擎）', negHard);

    if (posCount >= 2 || (posCount >= 1 && negCount >= 1)) {
        lines.push('- 【多风味统一协调律】：同时存在多项正/负风味时，严禁按幕切块拼盘导致画风撕裂，亦严禁机械追求单章按百分比塞齐全部要素；应按“核心主调定事件骨架与推进引擎 → 协同偏向定人物关系、情绪纹理与博弈质感 → 轻量点缀顺势出彩 → 负向项统一净空并将张力空位分流至正向主调”的原则，将多种风味化学融合在同一条因果链与同一批活人的真实反应上（表面反差大的双主调既可以一者作外部局势/世界底色、另一者作关系温度形成反差共生，更鼓励在暗黑/背叛/权谋与亲密色气同场时直接于同一段关系内部正面对撞、冰火同炉——在立场敌对、互相利用与刀锋试探里同步榨出高浓度危险张力，严禁机械把敌对全推到门外而把门内关系洗成傻白甜暖恋）。');
    }

    if (posPrimary.length > 0 || negHard.length > 0) {
        lines.push('- 【优先级与总边界】：当前已确立的核心主调（含高占比领衔/联合主轴）与硬避雷项（≤-70%）优先于预设默认的冷暖比例与默认评分倾向（含惯性节奏）；所有风味调控仍服从已落盘硬事实、人物性格骨头、社会位格逻辑、用户本轮实际意向（放松/亲密保护区不被负向日常权重强行打断）与五项不可逆战略抉择护栏，严禁突兀 OOC、白给外挂或跳过因果铺垫。');
    } else {
        lines.push('- 【优先级与总边界】：以上为轻中度风味倾向，顺势牵引并保持自然，不得生硬扭曲剧情；所有风味调控仍服从已落盘硬事实、人物性格骨头、社会位格逻辑、用户本轮实际意向（放松/亲密保护区不被负向日常权重强行打断）与五项不可逆战略抉择护栏，严禁突兀 OOC、白给外挂或跳过因果铺垫。');
    }
    lines.push('</story_flavor_profile>');
    return lines.join('\n');
}

function formatFlavorTailAnchorFromSummary(summary, target = 'stageA') {
    const clean = String(summary || '').trim();
    if (!clean) return '';
    if (target === 'stageB') {
        return `当前已启用风味配比（${clean}）：请在 [拍子与潮汐] 与 [一核多幕实体分镜] 中主动落实正向主调牵引与负向净空改道，多项风味须化学融合在同一因果链与活人反应上（禁分幕拼盘撕裂、禁为凑比例硬塞、严守硬事实与性格/位格底线）。`;
    }
    return `【本轮风味牵引与统一协调尾锚】当前风味配比（${clean}）：请在 [1.]~[5.] 中主动向正向主调牵引事件与张力，对负向/避雷项主动净空改道，多项风味须化学融合在同一因果链与统一色调下（禁分幕拼盘撕裂，且严守硬事实、性格骨头与位格边界）；仅在正文明显偏离主调或触碰硬避雷时，在 <director_audit> 末附 1 行 \`风味校验：偏离（原因≤18字）\`（贴合时无需写回执）。`;
}

/**
 * Builds a compact 1-line high-attention tail anchor directly from a flavor profile.
 * Returns "" (0 bytes) when all dimensions are 0.
 */
export function compileFlavorTailAnchor(profile, { target = 'stageA' } = {}) {
    const { posPrimary, posSecondary, posLight, negSoft, negHard, activeCount } = classifyFlavorTiers(profile);
    if (activeCount === 0) return '';
    const fmt = list => list.map(d => `${d.name}(${d.value > 0 ? `+${d.value}` : d.value}%)`).join('、');
    const parts = [];
    if (posPrimary.length > 0) parts.push(`主调：${fmt(posPrimary)}`);
    if (posSecondary.length > 0) parts.push(`协同：${fmt(posSecondary)}`);
    if (posLight.length > 0) parts.push(`轻点：${fmt(posLight)}`);
    if (negSoft.length > 0) parts.push(`弱化分流：${fmt(negSoft)}`);
    if (negHard.length > 0) parts.push(`硬避雷：${fmt(negHard)}`);
    return formatFlavorTailAnchorFromSummary(parts.join('｜'), target);
}

/**
 * Extracts a compact 1-line high-attention tail anchor from compiled <story_flavor_profile> XML.
 * Returns "" (0 bytes) when empty or no active items exist.
 */
const NSFW_DIM_NAME_RE = /(?:亲密张力|涩涩|色色|intimate_nsfw|\bNSFW\b)/i;
const NSFW_NEG_PREFIX_RE = /^(?:反|禁|非|无|去|避|少|零|严禁|杜绝|不)|(?:禁|反|避开|减少|弱化|严禁|杜绝|零)(?:亲密|涩涩|色色|NSFW)/i;

function isNsfwFlavorName(name = '') {
    const clean = String(name || '').trim();
    if (!clean || NSFW_NEG_PREFIX_RE.test(clean)) return false;
    return NSFW_DIM_NAME_RE.test(clean);
}

export function hasPositiveFlavorNsfw(flavorXml = '') {
    const raw = String(flavorXml || '').trim();
    if (!raw) return false;
    const lines = raw.split(/\r?\n/);
    let inPositiveTier = false;
    for (const line of lines) {
        const trimmed = line.trim();
        if (/^-\s*(?:核心(?:联合)?主调|协同偏向|重要偏向|轻量点缀)/.test(trimmed)) {
            inPositiveTier = true;
            continue;
        }
        if (/^-\s*(?:尽量少写|强烈避开|【)/.test(trimmed)) {
            inPositiveTier = false;
            continue;
        }
        if (!inPositiveTier) continue;
        const m = /^·\s*(.+?)（\+[1-9]\d*%）/.exec(trimmed);
        if (m && isNsfwFlavorName(m[1])) {
            return true;
        }
    }
    return false;
}

export function hasNegativeHardNsfw(flavorXml = '') {
    const raw = String(flavorXml || '').trim();
    if (!raw) return false;
    const lines = raw.split(/\r?\n/);
    let inHardNegTier = false;
    for (const line of lines) {
        const trimmed = line.trim();
        if (/^-\s*强烈避开/.test(trimmed)) {
            inHardNegTier = true;
            continue;
        }
        if (/^-\s*/.test(trimmed)) {
            inHardNegTier = false;
            continue;
        }
        if (!inHardNegTier) continue;
        const m = /^·\s*(.+?)（(-\d+)%）/.exec(trimmed);
        if (m && Number(m[2]) <= -70 && isNsfwFlavorName(m[1])) {
            return true;
        }
    }
    return false;
}

export function extractFlavorTailAnchorFromXml(flavorXml, { target = 'stageA' } = {}) {
    const raw = String(flavorXml || '').trim();
    if (!raw) return '';
    const lines = raw.split(/\r?\n/);
    const buckets = { primary: [], secondary: [], light: [], softNeg: [], hardNeg: [] };
    let cur = '';
    for (const line of lines) {
        const trimmed = line.trim();
        if (/^-\s*核心(?:联合)?主调/.test(trimmed)) { cur = 'primary'; continue; }
        if (/^-\s*(?:协同偏向|重要偏向)/.test(trimmed)) { cur = 'secondary'; continue; }
        if (/^-\s*轻量点缀/.test(trimmed)) { cur = 'light'; continue; }
        if (/^-\s*尽量少写/.test(trimmed)) { cur = 'softNeg'; continue; }
        if (/^-\s*强烈避开/.test(trimmed)) { cur = 'hardNeg'; continue; }
        if (/^-\s*【/.test(trimmed)) { cur = ''; continue; }
        if (!cur) continue;
        const m = /^·\s*(.+)（([+-]?\d+%)）：/.exec(trimmed);
        if (m) buckets[cur].push(`${m[1].trim()}(${m[2]})`);
    }
    const parts = [];
    if (buckets.primary.length > 0) parts.push(`主调：${buckets.primary.join('、')}`);
    if (buckets.secondary.length > 0) parts.push(`协同：${buckets.secondary.join('、')}`);
    if (buckets.light.length > 0) parts.push(`轻点：${buckets.light.join('、')}`);
    if (buckets.softNeg.length > 0) parts.push(`弱化分流：${buckets.softNeg.join('、')}`);
    if (buckets.hardNeg.length > 0) parts.push(`硬避雷：${buckets.hardNeg.join('、')}`);
    if (parts.length === 0) return '';
    return formatFlavorTailAnchorFromSummary(parts.join('｜'), target);
}

export function exportFlavorPackJson(profile) {
    const norm = normalizeFlavorProfile(profile);
    return JSON.stringify({
        schema: 'st_gm_flavor_pack_v1',
        exportedAt: new Date().toISOString(),
        profile: norm,
    }, null, 2);
}

export function importFlavorPackJson(rawJson) {
    const parsed = JSON.parse(String(rawJson || ''));
    const body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.profile && typeof parsed.profile === 'object'
        ? parsed.profile
        : parsed;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('调味包 JSON 格式无效');
    return normalizeFlavorProfile(body);
}

export const FLAVOR_SLOT_COUNT = 5;

function sanitizeFlavorSlotName(rawName, index) {
    const fallback = `方案 ${index + 1}`;
    const clean = String(rawName ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    return clean ? clean.slice(0, 20) : fallback;
}

export function normalizeFlavorSlots(raw = null) {
    const src = Array.isArray(raw) ? raw : [];
    const out = [];
    for (let i = 0; i < FLAVOR_SLOT_COUNT; i++) {
        const item = src[i];
        if (!item || typeof item !== 'object' || Array.isArray(item) || !item.profile || typeof item.profile !== 'object') {
            out.push(null);
            continue;
        }
        out.push({
            name: sanitizeFlavorSlotName(item.name, i),
            profile: normalizeFlavorProfile(item.profile),
            savedAt: Math.max(0, Number(item.savedAt) || 0),
        });
    }
    return out;
}

export function saveFlavorSlot(rawSlots, index, profile, { name = null } = {}) {
    const slots = normalizeFlavorSlots(rawSlots);
    const idx = Math.floor(Number(index));
    if (!Number.isInteger(idx) || idx < 0 || idx >= FLAVOR_SLOT_COUNT) return slots;
    const prev = slots[idx];
    const nextName = name !== null && name !== undefined
        ? sanitizeFlavorSlotName(name, idx)
        : (prev?.name || `方案 ${idx + 1}`);
    slots[idx] = {
        name: nextName,
        profile: normalizeFlavorProfile(profile),
        savedAt: Date.now(),
    };
    return slots;
}

export function renameFlavorSlot(rawSlots, index, name) {
    const slots = normalizeFlavorSlots(rawSlots);
    const idx = Math.floor(Number(index));
    if (!Number.isInteger(idx) || idx < 0 || idx >= FLAVOR_SLOT_COUNT || !slots[idx]) return slots;
    slots[idx] = {
        ...slots[idx],
        name: sanitizeFlavorSlotName(name, idx),
    };
    return slots;
}

export function clearFlavorSlot(rawSlots, index) {
    const slots = normalizeFlavorSlots(rawSlots);
    const idx = Math.floor(Number(index));
    if (!Number.isInteger(idx) || idx < 0 || idx >= FLAVOR_SLOT_COUNT) return slots;
    slots[idx] = null;
    return slots;
}

export function summarizeFlavorSlot(slot, maxItems = 3) {
    if (!slot || typeof slot !== 'object' || !slot.profile) return '空槽位';
    const dims = listFlavorDimensions(normalizeFlavorProfile(slot.profile));
    const active = dims
        .filter(d => d.value !== 0)
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    if (active.length === 0) return '全 0（默认）';
    const top = active.slice(0, maxItems).map(d => `${d.name}${d.value > 0 ? `+${d.value}` : d.value}`);
    const rest = active.length - top.length;
    return rest > 0 ? `${top.join(' · ')} +${rest}` : top.join(' · ');
}
