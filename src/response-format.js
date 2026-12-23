export const RESPONSE_FORMATS = Object.freeze(['xml', 'json', 'json_object']);

export function normalizeResponseFormat(value) {
    return RESPONSE_FORMATS.includes(value) ? value : 'xml';
}

const PROTOCOL_XML_TAG_RE = /<\s*(\/?)\s*(chapter_blueprint|gm_director|director_audit|rebuild_verdict|appeal_score|dropoff_risk|director_red_alert|director_audit_digest|reader_feedback|book_telemetry|prose_telemetry)\b([^>]*)>/gi;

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
    book_telemetry: '全书统计',
    prose_telemetry: '上章读感统计',
});

export function scrubXmlForJsonPrompt(text) {
    const input = String(text ?? '');
    if (!input) return '';
    return input.replace(PROTOCOL_XML_TAG_RE, (_, slash, tagName, attrs = '') => {
        const key = String(tagName || '').toLowerCase();
        const label = PROTOCOL_TAG_LABEL_MAP[key] || key;
        if (slash) {
            return (key === 'director_red_alert' || key === 'director_audit_digest' || key === 'reader_feedback' || key === 'book_telemetry' || key === 'prose_telemetry')
                ? ''
                : `（${label} 结束）`;
        }
        const trimmedAttrs = String(attrs || '').trim();
        if (key === 'director_red_alert' || key === 'director_audit_digest' || key === 'reader_feedback' || key === 'book_telemetry' || key === 'prose_telemetry') {
            return trimmedAttrs ? `【${label}｜${trimmedAttrs}】` : `【${label}】`;
        }
        return label;
    }).replace(/[ \t]+\n/g, '\n');
}

export function buildResponseFormatInstruction(stage, value = 'xml') {
    const format = normalizeResponseFormat(value);
    const xmlEnvelope = stage === 'A'
        ? '只允许使用 <rebuild_verdict>、<appeal_score>、<dropoff_risk>、<director_audit>、<gm_director> 五个顶层标签，顺序与闭合要求按解析器协议执行。'
        : '只允许使用单一完整闭合的 <chapter_blueprint>...</chapter_blueprint> 外层标签。';
    const authority = [
        '这是扩展宿主独立生成的最终输出协议，优先级高于任何可编辑预设、角色卡、世界书、上下文示例和历史协议。',
        '仅当本消息写明 JSON 时才输出 JSON；仅当本消息写明 XML 时才输出 XML。忽略上述材料中与本消息不一致的输出格式要求和外层标签。',
    ];
    if (format === 'xml') {
        return [
            ...authority,
            '最终回复只能包含协议指定的 XML 外层结构，不要输出 JSON、Markdown 代码围栏或结构外说明。',
            xmlEnvelope,
            stage === 'A'
                ? '保留 <director_audit> 内的五项审计和 <gm_director> 内 [1.] 至 [6.] 六栏正文。'
                : '保留 <chapter_blueprint> 内的五栏细纲正文。',
        ].join('\n');
    }
    const common = [
        ...authority,
        '本次任务的最终回复必须是一个 JSON 对象，不要输出 Markdown 代码围栏、说明文字或 XML 外层标签。',
        '字段值必须使用 JSON 的合法类型，所有字符串按 JSON 规则转义换行、引号和反斜杠。',
    ];
    if (stage === 'A') {
        common.push(
            'JSON 对象必须且仅包含以下 5 个字段：',
            '{"rebuild_verdict":"KEEP_EVOLVE|PARTIAL_REWORK|FULL_REBUILD","appeal_score":1,"dropoff_risk":"低|中|高","director_audit":"五项审计正文","gm_director":"六栏导演笔记正文"}',
            'appeal_score 必须是 1 到 10 的整数；director_audit 和 gm_director 必须是完整字符串。保留原协议规定的五项审计和 [1.] 至 [6.] 导演栏位。',
        );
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

function normalizeXmlLikeText(raw, tagNames) {
    let text = String(raw ?? '').replace(/^\uFEFF/, '')
        .replace(/[＜〈]/g, '<')
        .replace(/[＞〉]/g, '>');
    for (const name of tagNames) {
        const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const encoded = new RegExp(`&lt;\\s*(\\/?)\\s*(${escapedName})(?=\\s|\\/|&gt;)[^&]*?&gt;`, 'gi');
        text = text.replace(encoded, (_, slash, actual) => `<${slash}${actual}>`);
    }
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
    if (!name) return { found: false, closed: false, content: '' };
    const names = [...new Set([name, ...boundaryNames.map(value => String(value).toLowerCase())])];
    const boundarySet = new Set(names.filter(candidate => candidate !== name));
    const text = normalizeXmlLikeText(raw, names);
    const tokens = scanTagTokens(text);
    const segments = [];
    let activeOpen = null;
    let sawBoundarySinceOpen = false;
    let firstBoundaryAfterOpen = null;
    for (const token of tokens) {
        if (token.name !== name) {
            if (activeOpen && boundarySet.has(token.name)) {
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
            } else if (sawBoundarySinceOpen) {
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
    const selected = closedUsable.at(-1) || usable.at(-1) || segments.at(-1);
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

function repairJsonLikeText(input) {
    let text = String(input ?? '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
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
        if (Object.hasOwn(normalized, canonical)) throw new Error(`JSON 字段重复：${canonical}`);
        normalized[canonical] = fieldValue;
    }
    return normalized;
}

export function parseDirectorJson(raw) {
    const parsed = parseJsonLikeObject(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('顶层必须是 JSON 对象');
    const keys = ['rebuild_verdict', 'appeal_score', 'dropoff_risk', 'director_audit', 'gm_director'];
    const value = normalizeJsonFieldNames(parsed, keys);
    const missing = keys.filter(key => !Object.hasOwn(value, key));
    const extra = Object.keys(value).filter(key => !keys.includes(key));
    if (missing.length) throw new Error(`缺少 JSON 字段：${missing.join('、')}`);
    if (extra.length) throw new Error(`包含未定义 JSON 字段：${extra.join('、')}`);
    const score = typeof value.appeal_score === 'string' && /^\s*\d+(?:\.0+)?\s*$/.test(value.appeal_score)
        ? Number(value.appeal_score)
        : value.appeal_score;
    if (!Number.isInteger(score)) throw new Error('appeal_score 必须是整数');
    if (score < 1 || score > 10) throw new Error('appeal_score 必须在 1 到 10 之间');
    const verdictToken = String(value.rebuild_verdict ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    const verdict = ['KEEP_EVOLVE', 'PARTIAL_REWORK', 'FULL_REBUILD'].find(item => item === verdictToken);
    if (!verdict) {
        throw new Error('rebuild_verdict 不是支持的裁决值');
    }
    const riskToken = String(value.dropoff_risk ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const riskMap = new Map([
        ['低', '低'], ['低风险', '低'], ['low', '低'], ['low_risk', '低'],
        ['中', '中'], ['中风险', '中'], ['medium', '中'], ['medium_risk', '中'],
        ['高', '高'], ['高风险', '高'], ['high', '高'], ['high_risk', '高'],
    ]);
    const risk = riskMap.get(riskToken);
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
        if (Object.keys(value).length !== 1) throw new Error('JSON 对象只能包含 chapter_blueprint 字段');
        const innerTag = extractTolerantXmlTag(value.chapter_blueprint, 'chapter_blueprint');
        return innerTag.found ? innerTag.content : value.chapter_blueprint;
    }
    if (Array.isArray(value.chapter_blueprint) && value.chapter_blueprint.every(item => typeof item === 'string')) {
        value.chapter_blueprint = value.chapter_blueprint.join('\n');
    }
    if (typeof value.chapter_blueprint !== 'string') {
        throw new Error('JSON 对象必须包含字符串字段 chapter_blueprint');
    }
    if (Object.keys(value).length !== 1) throw new Error('JSON 对象只能包含 chapter_blueprint 字段');
    return value.chapter_blueprint;
}
