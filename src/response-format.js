export const RESPONSE_FORMATS = Object.freeze(['xml', 'json', 'json_object']);

export function normalizeResponseFormat(value) {
    return RESPONSE_FORMATS.includes(value) ? value : 'xml';
}

const PROTOCOL_XML_TAG_RE = /<\s*(\/?)\s*(chapter_blueprint|gm_director|director_audit|rebuild_verdict|appeal_score|dropoff_risk|director_red_alert|director_audit_digest|reader_feedback|reader_feedback_board|book_telemetry|book_scale_meter|prose_telemetry|prose_voice_telemetry|active_fate_card|awarded_fate_milestones|camera|updatevariable|auto_swipe_avoidance|world_dynamics_context|story_flavor_profile|erotic_specialization_mode|blind_story_seeds|volume_arc_engine|volume_arc_candidates|worldbook_remote_atlas|worldbook_index_recall|worldbook_index_detail|dormant_recall|dormant_vault_recall|cliche_radar|cliche_radar_alert|fact_ledger|epistemic_fact_ledger|world_entropy|load_bearing_walls|rejected_drafts|tracked_plot_thread|fate_card_scene_constraint|fate_milestone|fate_card_status|chapter_review|settled_fate_anchors|selected_inspiration_spark|fate_card_director_note|cast_memorial_imprints|current_floor_rewrite_critique)\b([^>]*)>/gi;

const PROTOCOL_TAG_LABEL_MAP = Object.freeze({
    chapter_blueprint: 'chapter_blueprint',
    gm_director: 'gm_director',
    director_audit: 'director_audit',
    rebuild_verdict: 'rebuild_verdict',
    appeal_score: 'appeal_score',
    dropoff_risk: 'dropoff_risk',
    director_red_alert: '上轮红警提醒',
    director_audit_digest: '上轮审校摘要',
    reader_feedback: '读者反馈',
    reader_feedback_board: '读者反馈板',
    book_telemetry: '全书统计',
    book_scale_meter: '全书规模标尺',
    prose_telemetry: '上章读感统计',
    prose_voice_telemetry: '上章读感统计',
    active_fate_card: '激活奇遇卡',
    awarded_fate_milestones: '已结算里程碑奖励',
    camera: '多视角切镜',
    updatevariable: '变量更新块',
    auto_swipe_avoidance: '近期自动避雷',
    world_dynamics_context: '外部世界动态',
    story_flavor_profile: '剧情风味调味指令',
    erotic_specialization_mode: '色色特化模式',
    blind_story_seeds: '单章变数候选池',
    volume_arc_engine: '卷级推进蓝图',
    volume_arc_candidates: '卷级推进候选池',
    worldbook_remote_atlas: '世界书远景目录',
    worldbook_index_recall: '世界书索引召回',
    worldbook_index_detail: '世界书详情展开',
    dormant_recall: '沉睡旧印召回',
    dormant_vault_recall: '沉睡旧印召回',
    cliche_radar: '陈旧套路雷达',
    cliche_radar_alert: '陈旧套路雷达',
    fact_ledger: '认知事实底账',
    epistemic_fact_ledger: '认知事实底账',
    world_entropy: '世界动态骰子',
    load_bearing_walls: '承重墙事实约束',
    rejected_drafts: '已否决草案',
    tracked_plot_thread: '追踪暗线',
    fate_card_scene_constraint: '命运王牌场景约束',
    fate_milestone: '奇遇里程碑判奖',
    fate_card_status: '命运王牌状态回执',
    chapter_review: '单楼短评',
    settled_fate_anchors: '已归档奇遇事实',
    selected_inspiration_spark: '已选灵感火花',
    fate_card_director_note: '命运王牌导演备注',
    cast_memorial_imprints: '已消散王牌活体锚点',
    current_floor_rewrite_critique: '本楼重写诊断',
});

const PROTOCOL_CONTEXT_TAG_SET = new Set([
    'director_red_alert',
    'director_audit_digest',
    'reader_feedback',
    'reader_feedback_board',
    'book_telemetry',
    'book_scale_meter',
    'prose_telemetry',
    'prose_voice_telemetry',
    'active_fate_card',
    'awarded_fate_milestones',
    'camera',
    'updatevariable',
    'auto_swipe_avoidance',
    'world_dynamics_context',
    'story_flavor_profile',
    'erotic_specialization_mode',
    'blind_story_seeds',
    'volume_arc_engine',
    'volume_arc_candidates',
    'worldbook_remote_atlas',
    'worldbook_index_recall',
    'worldbook_index_detail',
    'dormant_recall',
    'dormant_vault_recall',
    'cliche_radar',
    'cliche_radar_alert',
    'fact_ledger',
    'epistemic_fact_ledger',
    'world_entropy',
    'load_bearing_walls',
    'rejected_drafts',
    'tracked_plot_thread',
    'fate_card_scene_constraint',
    'fate_milestone',
    'fate_card_status',
    'chapter_review',
    'settled_fate_anchors',
    'selected_inspiration_spark',
    'fate_card_director_note',
    'cast_memorial_imprints',
    'current_floor_rewrite_critique',
]);

export function scrubXmlForJsonPrompt(text) {
    const input = String(text ?? '');
    if (!input) return '';
    return input.replace(PROTOCOL_XML_TAG_RE, (_, slash, tagName, attrs = '') => {
        const key = String(tagName || '').toLowerCase();
        const label = PROTOCOL_TAG_LABEL_MAP[key] || key;
        if (slash) {
            return PROTOCOL_CONTEXT_TAG_SET.has(key)
                ? ''
                : `（${label} 结束）`;
        }
        const trimmedAttrs = String(attrs || '').trim();
        if (PROTOCOL_CONTEXT_TAG_SET.has(key)) {
            return trimmedAttrs ? `【${label}｜${trimmedAttrs}】` : `【${label}】`;
        }
        return label;
    }).replace(/[ \t]+\n/g, '\n');
}

export function buildResponseFormatInstruction(stage, value = 'xml', options = {}) {
    const format = normalizeResponseFormat(value);
    const includeMilestone = stage === 'A' && Boolean(options?.includeMilestone);
    const includeFateCardStatus = stage === 'A' && Boolean(options?.includeFateCardStatus);
    const includeChapterReview = stage === 'A' && Boolean(options?.includeChapterReview);
    const optionalXmlTags = [];
    const optionalXmlExamples = [];
    if (includeChapterReview) {
        optionalXmlTags.push('<chapter_review>');
        optionalXmlExamples.push('<chapter_review>≤100字无剧透主编短评</chapter_review>');
    }
    if (includeMilestone) {
        optionalXmlTags.push('<fate_milestone>');
        optionalXmlExamples.push('<fate_milestone tier="none|minor|bond|main|volume" amount="0" key="唯一语义键">已落盘事实证据≤40字</fate_milestone>');
    }
    if (includeFateCardStatus) {
        optionalXmlTags.push('<fate_card_status>');
        optionalXmlExamples.push('<fate_card_status id="Fxxx" anchor="可选真名·身份或地标·#楼层">deferred|seeding|active|resolved</fate_card_status>');
    }
    const xmlEnvelope = stage === 'A'
        ? (optionalXmlTags.length > 0
            ? `只允许使用 <rebuild_verdict>、<appeal_score>、<dropoff_risk>、<director_audit>、<gm_director> 五个核心顶层标签，并可按需在 </gm_director> 后附带可选顶层标签：${optionalXmlTags.join('、')}。顺序与闭合要求按解析器协议执行。`
            : '只允许使用 <rebuild_verdict>、<appeal_score>、<dropoff_risk>、<director_audit>、<gm_director> 五个顶层标签，顺序与闭合要求按解析器协议执行。')
        : '只允许使用单一完整闭合的 <chapter_blueprint>...</chapter_blueprint> 外层标签。';
    const authority = [
        '这是扩展宿主独立生成的最终输出协议，优先级高于任何可编辑预设、角色卡、世界书、上下文示例和历史协议。',
        '仅当本消息写明 JSON 时才输出 JSON；仅当本消息写明 XML 时才输出 XML。忽略上述材料中与本消息不一致的输出格式要求和外层标签。',
    ];
    if (format === 'xml') {
        const stageASkeleton = [
            '<rebuild_verdict>KEEP_EVOLVE</rebuild_verdict>',
            '<appeal_score>7</appeal_score>',
            '<dropoff_risk>中</dropoff_risk>',
            '<director_audit>\n1. ...\n2. ...\n3. ...\n4. ...\n5. ...\n</director_audit>',
            '<gm_director>\n[1. ...] ...\n[2. ...] ... [1/5]\n[3. ...] ...\n[4. ...] ...\n[5. ...] ...\n[6. ...] ...\n</gm_director>',
            ...optionalXmlExamples,
        ].join('\n');
        return [
            ...authority,
            '最终回复只能包含协议指定的 XML 外层结构，不要输出 JSON、Markdown 代码围栏或结构外说明。',
            xmlEnvelope,
            stage === 'A'
                ? '保留 <director_audit> 内的五项审计和 <gm_director> 内 [1.] 至 [6.] 六栏正文。'
                : '保留 <chapter_blueprint> 内的五栏细纲正文。',
            stage === 'A'
                ? `单值标签只填纯值、不要夹带括号说明，格式骨架示例：\n${stageASkeleton}`
                : '格式骨架示例：\n<chapter_blueprint>\n[拍子与潮汐]\n...\n[一核多幕实体分镜]\n...\n[短线回报与长线伏笔]\n...\n[高上限火花与反雷区]\n...\n[章末落点]\n...\n</chapter_blueprint>',
        ].join('\n');
    }
    const common = [
        ...authority,
        '本次任务的最终回复必须是一个 JSON 对象，不要输出 Markdown 代码围栏、说明文字或 XML 外层标签。',
        '字段值必须使用 JSON 的合法类型，所有字符串按 JSON 规则转义换行、引号和反斜杠。',
    ];
    if (stage === 'A') {
        const optionalParts = [];
        if (includeChapterReview) {
            optionalParts.push('"chapter_review":"≤100字无剧透主编短评"');
        }
        if (includeMilestone) {
            optionalParts.push('"fate_milestone":{"tier":"none|minor|bond|main|volume","amount":0,"key":"唯一语义键","reason":"已落盘事实证据≤40字"}');
        }
        if (includeFateCardStatus) {
            optionalParts.push('"fate_card_status":{"Fxxx":{"status":"deferred|seeding|active|resolved","anchor":"可选真名·身份或地标·#楼层"}}');
        }
        if (optionalParts.length > 0) {
            common.push(
                `JSON 对象必须包含以下 5 个核心字段，并可按需附带可选字段（${optionalParts.map(p => p.split(':')[0]).join('、')}）：`,
                `{"rebuild_verdict":"KEEP_EVOLVE|PARTIAL_REWORK|FULL_REBUILD","appeal_score":1,"dropoff_risk":"低|中|高","director_audit":"五项审计正文","gm_director":"六栏导演笔记正文",${optionalParts.join(',')}}`,
                'appeal_score 必须是 1 到 10 的整数；director_audit 和 gm_director 必须是完整字符串。保留原协议规定的五项审计和 [1.] 至 [6.] 导演栏位。不要添加上述核心与可选字段之外的其他键。',
            );
        } else {
            common.push(
                'JSON 对象必须且仅包含以下 5 个字段：',
                '{"rebuild_verdict":"KEEP_EVOLVE|PARTIAL_REWORK|FULL_REBUILD","appeal_score":1,"dropoff_risk":"低|中|高","director_audit":"五项审计正文","gm_director":"六栏导演笔记正文"}',
                'appeal_score 必须是 1 到 10 的整数；director_audit 和 gm_director 必须是完整字符串。保留原协议规定的五项审计和 [1.] 至 [6.] 导演栏位。',
            );
        }
    } else {
        common.push(
            'JSON 对象必须且仅包含一个字段：{"chapter_blueprint":"五栏单章细纲完整正文"}。',
            'chapter_blueprint 必须是完整字符串，保留原协议规定的五栏标题；不要把内容改成数组或多个字段。',
        );
    }
    common.push('JSON 字符串正文内部请使用纯文本栏位标题（如 1.~5.、[1.]~[6.]、[拍子与潮汐]~[章末落点]），不要输出任何 XML 外层或同名包裹标签。');
    if (format === 'json_object') {
        common.push('接口已开启 JSON Object 约束；仍须填满全部字段并保留所需正文内容。');
    } else {
        common.push('当前接口未启用 JSON Object 约束，请自行保证 JSON 语法正确。');
    }
    return common.join('\n');
}

function compactTagName(name) {
    return String(name ?? '').replace(/[_-]+/g, '').toLowerCase();
}

export function parseScoreInt(raw) {
    if (typeof raw === 'number') {
        return Number.isInteger(raw) && raw >= 1 && raw <= 10 ? raw : null;
    }
    const text = String(raw ?? '').trim();
    if (!text) return null;
    if (/^\d+(?:\.0+)?$/.test(text)) {
        const n = Number(text);
        return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
    }
    const slashMatch = /(?:^|[^\d])(10|[1-9])\s*(?:\/\s*10|分)/.exec(text);
    if (slashMatch) return Number(slashMatch[1]);
    const leadMatch = /^(?:评分|分数|得分|看点分)?\s*[:：]?\s*(10|[1-9])(?=$|[^\d.])/.exec(text);
    if (leadMatch) return Number(leadMatch[1]);
    return null;
}

export function parseRiskLevel(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return '';
    if (/^[低中高]$/.test(text)) return text;
    const stripped = text.replace(/(?:并?非|不(?:算|是|会|偏|算太)?|绝非|无|未(?:达|至)?)\s*[低中高]/g, '');
    const cnMatch = /[低中高]/.exec(stripped);
    if (cnMatch) return cnMatch[0];
    const lower = text.toLowerCase().replace(/\b(?:not|non|never|no)\s*[-]?\s*(?:low|medium|moderate|mid|high)\b/g, '');
    if (/\blow\b/.test(lower)) return '低';
    if (/\bmedium\b|\bmoderate\b|\bmid\b/.test(lower)) return '中';
    if (/\bhigh\b/.test(lower)) return '高';
    return '';
}

function normalizeXmlLikeText(raw, tagNames) {
    let text = String(raw ?? '').replace(/^\uFEFF/, '')
        .replace(/＜/g, '<')
        .replace(/＞/g, '>');
    const compactSet = new Set(tagNames.map(compactTagName));
    text = text.replace(/〈\s*(\/?)\s*([a-z][a-z0-9:_-]*)\b([^〉]*)〉/gi, (full, slash, actual, rest) => {
        return compactSet.has(compactTagName(actual)) ? `<${slash}${actual}${rest}>` : full;
    });
    text = text.replace(/&lt;\s*(\/?)\s*([a-z][a-z0-9:_-]*)(?=\s|\/|&gt;)[^&]*?&gt;/gi, (full, slash, actual) => {
        return compactSet.has(compactTagName(actual)) ? `<${slash}${actual}>` : full;
    });
    return text;
}

function scanTagTokens(text) {
    const tokens = [];
    const re = /<\s*(\/?)\s*([a-z][a-z0-9:_-]*)\b([^>]*)>/gi;
    let match;
    while ((match = re.exec(text)) !== null) {
        const rawTail = match[3] || '';
        tokens.push({
            name: match[2].toLowerCase(),
            compact: compactTagName(match[2]),
            closing: Boolean(match[1]),
            selfClosing: !match[1] && /\/\s*$/.test(rawTail),
            start: match.index,
            end: re.lastIndex,
        });
    }
    return tokens;
}

export function extractTolerantXmlTag(raw, tagName, boundaryNames = []) {
    const name = String(tagName || '').toLowerCase();
    const targetCompact = compactTagName(name);
    if (!targetCompact) return { found: false, closed: false, content: '' };
    const names = [...new Set([name, ...boundaryNames.map(value => String(value).toLowerCase())])];
    const boundarySet = new Set(names.map(compactTagName).filter(candidate => candidate !== targetCompact));
    const text = normalizeXmlLikeText(raw, names);
    const tokens = scanTagTokens(text);
    const SINGLE_VALUE_LEAF_TAGS = new Set(['appealscore', 'dropoffrisk', 'rebuildverdict']);
    const segments = [];
    let activeOpen = null;
    let sawBoundarySinceOpen = false;
    let firstBoundaryAfterOpen = null;
    for (const token of tokens) {
        if (token.compact !== targetCompact) {
            if (activeOpen && boundarySet.has(token.compact)) {
                sawBoundarySinceOpen = true;
                if (!firstBoundaryAfterOpen) firstBoundaryAfterOpen = token;
            }
            continue;
        }
        if (!token.closing) {
            if (token.selfClosing) {
                segments.push({ start: token.end, end: token.end, closed: true });
            } else if (!activeOpen) {
                activeOpen = token;
                sawBoundarySinceOpen = false;
                firstBoundaryAfterOpen = null;
            } else if (sawBoundarySinceOpen || SINGLE_VALUE_LEAF_TAGS.has(targetCompact)) {
                segments.push({
                    start: activeOpen.end,
                    end: firstBoundaryAfterOpen ? firstBoundaryAfterOpen.start : token.start,
                    closed: false,
                });
                activeOpen = token;
                sawBoundarySinceOpen = false;
                firstBoundaryAfterOpen = null;
            }
        } else if (activeOpen) {
            segments.push({ start: activeOpen.end, end: token.start, closed: true });
            activeOpen = null;
            sawBoundarySinceOpen = false;
            firstBoundaryAfterOpen = null;
        }
    }
    if (activeOpen) {
        segments.push({
            start: activeOpen.end,
            end: firstBoundaryAfterOpen ? firstBoundaryAfterOpen.start : text.length,
            closed: false,
        });
    }
    const usable = segments.filter(segment => text.slice(segment.start, segment.end).trim());
    const closedUsable = usable.filter(segment => segment.closed);
    const selected = closedUsable[closedUsable.length - 1] || usable[usable.length - 1] || segments[segments.length - 1];
    if (!selected) return { found: false, closed: false, content: '' };
    return {
        found: true,
        closed: selected.closed,
        content: text.slice(selected.start, selected.end).trim(),
    };
}

function findJsonObjectText(raw) {
    const text = String(raw ?? '').replace(/^\uFEFF/, '').trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```\s*$/, '')
        .trim();
    const start = text.indexOf('{');
    if (start < 0) throw new Error('未找到 JSON 对象');
    let depth = 0;
    let quote = '';
    let escaped = false;
    for (let i = start; i < text.length; i++) {
        const c = text[i];
        if (quote) {
            if (escaped) escaped = false;
            else if (c === '\\') escaped = true;
            else if (c === quote) quote = '';
            continue;
        }
        if (c === '"' || c === "'") quote = c;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
    }
    throw new Error('JSON 对象没有完整闭合');
}

function stripJsonCommentsOutsideStrings(input) {
    const text = String(input ?? '');
    let out = '';
    let quote = '';
    let escaped = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        const next = text[i + 1];
        if (quote) {
            out += c;
            if (escaped) escaped = false;
            else if (c === '\\') escaped = true;
            else if (c === quote) quote = '';
            continue;
        }
        if (c === '"' || c === "'") {
            quote = c;
            out += c;
            continue;
        }
        if (c === '/' && next === '/') {
            i += 2;
            while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
            i--;
            continue;
        }
        if (c === '/' && next === '*') {
            i += 2;
            while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
            i++;
            continue;
        }
        out += c;
    }
    return out;
}

function repairJsonLikeText(input) {
    let text = stripJsonCommentsOutsideStrings(input).replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    let singleQuoted = '';
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (inDouble) {
            if (c === '\r' || c === '\n') {
                singleQuoted += '\\n';
                if (c === '\r' && text[i + 1] === '\n') i++;
            } else {
                singleQuoted += c;
            }
            if (escaped) escaped = false;
            else if (c === '\\') escaped = true;
            else if (c === '"') inDouble = false;
            continue;
        }
        if (!inSingle) {
            if (c === '"') {
                inDouble = true;
                singleQuoted += c;
            } else if (c === "'") {
                inSingle = true;
                singleQuoted += '"';
            } else {
                singleQuoted += c;
            }
            continue;
        }
        if (escaped) {
            singleQuoted += c === '"' ? '\\"' : `\\${c}`;
            escaped = false;
        } else if (c === '\\') {
            escaped = true;
        } else if (c === "'") {
            inSingle = false;
            singleQuoted += '"';
        } else if (c === '\r' || c === '\n') {
            singleQuoted += '\\n';
            if (c === '\r' && text[i + 1] === '\n') i++;
        } else {
            singleQuoted += c === '"' ? '\\"' : c;
        }
    }
    if (escaped) singleQuoted += '\\';
    if (inSingle) singleQuoted += '"';

    let keyed = '';
    inDouble = false;
    escaped = false;
    for (let i = 0; i < singleQuoted.length;) {
        const c = singleQuoted[i];
        if (inDouble) {
            keyed += c;
            if (escaped) escaped = false;
            else if (c === '\\') escaped = true;
            else if (c === '"') inDouble = false;
            i++;
            continue;
        }
        if (c === '"') {
            inDouble = true;
            keyed += c;
            i++;
            continue;
        }
        if (/[A-Za-z_$]/.test(c)) {
            const start = i;
            i++;
            while (i < singleQuoted.length && /[A-Za-z0-9_$-]/.test(singleQuoted[i])) i++;
            const key = singleQuoted.slice(start, i);
            const rest = singleQuoted.slice(i);
            if (/^\s*:/.test(rest) && /[,{]\s*$/.test(keyed)) keyed += `"${key}"`;
            else keyed += key;
            continue;
        }
        keyed += c;
        i++;
    }

    let cleaned = '';
    inDouble = false;
    escaped = false;
    for (let i = 0; i < keyed.length; i++) {
        const c = keyed[i];
        if (inDouble) {
            cleaned += c;
            if (escaped) escaped = false;
            else if (c === '\\') escaped = true;
            else if (c === '"') inDouble = false;
            continue;
        }
        if (c === '"') {
            inDouble = true;
            cleaned += c;
            continue;
        }
        if (c === ',') {
            let next = i + 1;
            while (next < keyed.length && /\s/.test(keyed[next])) next++;
            if (keyed[next] === '}' || keyed[next] === ']') continue;
        }
        cleaned += c;
    }
    return cleaned;
}

function parseJsonLikeObject(raw) {
    const text = findJsonObjectText(raw);
    try {
        return JSON.parse(text);
    } catch (strictError) {
        try {
            return JSON.parse(repairJsonLikeText(text));
        } catch (repairError) {
            repairError.cause = strictError;
            throw repairError;
        }
    }
}

function normalizeJsonFieldNames(value, allowedFields) {
    const fieldByCompactName = new Map(allowedFields.map(field => [field.replace(/[^a-z0-9]/gi, '').toLowerCase(), field]));
    const normalized = {};
    for (const [key, fieldValue] of Object.entries(value)) {
        const canonical = fieldByCompactName.get(key.replace(/[^a-z0-9]/gi, '').toLowerCase()) || key;
        if (Object.prototype.hasOwnProperty.call(normalized, canonical)) throw new Error(`JSON 字段重复：${canonical}`);
        normalized[canonical] = fieldValue;
    }
    return normalized;
}

export function parseDirectorJson(raw) {
    const parsed = parseJsonLikeObject(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('顶层必须是 JSON 对象');
    const keys = ['rebuild_verdict', 'appeal_score', 'dropoff_risk', 'director_audit', 'gm_director'];
    const optionalKeys = ['fate_milestone', 'fate_card_status', 'chapter_review'];
    const value = normalizeJsonFieldNames(parsed, [...keys, ...optionalKeys]);
    const missing = keys.filter(key => !Object.prototype.hasOwnProperty.call(value, key));
    if (missing.length) throw new Error(`缺少 JSON 字段：${missing.join('、')}`);
    const score = parseScoreInt(value.appeal_score);
    if (!Number.isInteger(score)) throw new Error('appeal_score 必须是 1 到 10 的整数');
    const verdictToken = String(value.rebuild_verdict ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    const verdict = ['KEEP_EVOLVE', 'PARTIAL_REWORK', 'FULL_REBUILD'].includes(verdictToken) ? verdictToken : '';
    if (!verdict) {
        throw new Error('rebuild_verdict 不是支持的裁决值');
    }
    const risk = parseRiskLevel(value.dropoff_risk);
    if (!risk) throw new Error('dropoff_risk 必须是低、中或高');
    value.appeal_score = score;
    value.rebuild_verdict = verdict;
    value.dropoff_risk = risk;
    for (const key of ['director_audit', 'gm_director']) {
        if (Array.isArray(value[key]) && value[key].every(item => typeof item === 'string')) value[key] = value[key].join('\n');
    }
    for (const key of ['director_audit', 'gm_director']) {
        if (typeof value[key] !== 'string') throw new Error(`${key} 必须是字符串`);
    }
    return value;
}

export function parseArchitectJson(raw) {
    const parsed = parseJsonLikeObject(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON 顶层必须是对象');
    }
    const value = normalizeJsonFieldNames(parsed, ['chapter_blueprint']);
    if (typeof value.chapter_blueprint === 'string') {
        const innerTag = extractTolerantXmlTag(value.chapter_blueprint, 'chapter_blueprint');
        return innerTag.found ? innerTag.content : value.chapter_blueprint;
    }
    if (Array.isArray(value.chapter_blueprint) && value.chapter_blueprint.every(item => typeof item === 'string')) {
        value.chapter_blueprint = value.chapter_blueprint.join('\n');
    }
    if (typeof value.chapter_blueprint !== 'string') {
        throw new Error('JSON 对象必须包含字符串字段 chapter_blueprint');
    }
    return value.chapter_blueprint;
}
