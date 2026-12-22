/**
 * Stage A Macro GM prompt builder, strict/lenient response parser, and spoiler-free inspector.
 * All validation rules and system instructions are configurable via user settings & presets.
 */

import { VERDICTS } from './state-store.js';
import { assemblePresetSystemPrompt, getActivePromptPreset } from './prompt-presets.js';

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

export function buildDirectorUserMessages(contextBundle = {}, { settings = {}, preset = null } = {}) {
    const activePreset = preset || getActivePromptPreset(settings);
    const systemPrompt = assemblePresetSystemPrompt(activePreset, 'stageA');

    const modeNoteMap = {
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
        sections.push(contextBundle.bookTelemetry.formattedXml);
    }
    if (contextBundle.proseVoiceTelemetry?.formattedXml) {
        sections.push(contextBundle.proseVoiceTelemetry.formattedXml);
    }
    const prevScore = Number(contextBundle.previousMeta?.appealScore);
    const lowStreak = Number(contextBundle.consecutiveLowCount) || 0;
    if ((Number.isFinite(prevScore) && prevScore <= 5 && contextBundle.previousMeta?.appealScore != null) || lowStreak >= 1) {
        sections.push(
            `【连续低分重构红警】：上一轮看点分已低至 ${Number.isFinite(prevScore) ? `${prevScore}/10` : '≤5/10'}（连续低分计次：${Math.max(1, lowStreak)}）。若本轮仍停在 ≤5/10 的原地打转状态，必须裁决 <rebuild_verdict>FULL_REBUILD</rebuild_verdict> 整盘换血重塑。`,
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
    if (contextBundle.previousDirectorText) {
        const meta = contextBundle.previousMeta;
        const label = meta
            ? `上一版 <gm_director>（基于 #${meta.floorIndex} 楼 Swipe #${meta.swipeId}，上轮裁决 ${meta.verdict}，评分 ${meta.appealScore ?? '未评'}）`
            : '上一版 <gm_director>';
        sections.push(`=== ${label}（非圣旨，可随时重构） ===\n${contextBundle.previousDirectorText}`);
    } else {
        sections.push('=== 上一版 <gm_director> ===\n（无历史笔记，本轮首次搭建）');
    }
    if (contextBundle.history?.text) {
        sections.push(`=== 最近已定稿正文脉络（楼层：${contextBundle.history.includedFloors.join(', ')}） ===\n${contextBundle.history.text}`);
    } else {
        sections.push('=== 最近已定稿正文脉络 ===\n（尚无已定稿正文，请基于开局设定预推）');
    }
    if (contextBundle.readerFeedbackXml) {
        sections.push(contextBundle.readerFeedbackXml);
    }
    if (settings.narrativeMode === 'autopilot') {
        sections.push(
            '=== 叙事主导权：半托管连载（代理模式） ===\n用户已主动开启半托管连载模式：请把 [1.] 写实为可连续执行的本卷阶段总纲与后续 2~4 章推进路线图（涵盖节点目标、冲突阶梯与阶段兑现，允许为剧情预先规划推荐主线走向，但仍须保留合理因果与代价，严禁零铺垫机械平推或强行吃书）；后续若用户本轮输入明显改道，再顺势滚动修订总纲。',
        );
    }

    return [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: sections.join('\n\n') },
    ];
}

function extractTag(text, tagName) {
    const src = String(text ?? '');
    let searchSrc = src;
    if (tagName.toLowerCase() === 'gm_director') {
        const auditCloseRe = /<\/director_audit\s*>/gi;
        let lastAuditCloseEnd = -1;
        let am;
        while ((am = auditCloseRe.exec(src)) !== null) {
            lastAuditCloseEnd = am.index + am[0].length;
        }
        if (lastAuditCloseEnd >= 0) {
            const afterAudit = src.slice(lastAuditCloseEnd);
            if (/<gm_director\b[^>]*>[\s\S]*?<\/gm_director\s*>/i.test(afterAudit)) {
                searchSrc = afterAudit;
            }
        }
    }
    const isGmDirector = tagName.toLowerCase() === 'gm_director';
    const openRe = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
    const closeRe = new RegExp(`<\\/${tagName}\\s*>`, 'gi');
    const opens = [];
    const closes = [];
    let om;
    while ((om = openRe.exec(searchSrc)) !== null) {
        opens.push({ index: om.index, end: om.index + om[0].length });
    }
    let cm;
    while ((cm = closeRe.exec(searchSrc)) !== null) {
        closes.push({ index: cm.index, end: cm.index + cm[0].length });
    }
    if (opens.length === 0 || closes.length === 0) return '';
    const lastClose = closes[closes.length - 1];
    if (isGmDirector) {
        const firstOpen = opens[0];
        if (lastClose.index < firstOpen.end) return '';
        return searchSrc.slice(firstOpen.end, lastClose.index).trim();
    }
    let pickedOpen = null;
    for (let i = opens.length - 1; i >= 0; i--) {
        if (opens[i].end <= lastClose.index) {
            pickedOpen = opens[i];
            break;
        }
    }
    if (!pickedOpen) return '';
    return searchSrc.slice(pickedOpen.end, lastClose.index).trim();
}

export function normalizeVerdict(raw, mode = 'auto') {
    if (mode === 'rebuild') return VERDICTS.FULL_REBUILD;
    const upper = String(raw ?? '').trim().toUpperCase();
    if (upper.includes('FULL_REBUILD') || upper.includes('REBUILD')) return VERDICTS.FULL_REBUILD;
    if (upper.includes('PARTIAL_REWORK') || upper.includes('REWORK')) return VERDICTS.PARTIAL_REWORK;
    return VERDICTS.KEEP_EVOLVE;
}

export function appendValidationRetryFeedback(messages, issues = [], attempt = 1) {
    if (!Array.isArray(messages) || messages.length === 0) return messages;
    const list = (Array.isArray(issues) && issues.length > 0) ? issues : ['输出格式或栏位不完整'];
    const notice = [
        `【系统格式校验退回 · 第 ${attempt} 次重试】`,
        `上一次输出未通过校验：${list.join('；')}。`,
        '请重新完整输出全部 5 枚闭合顶层标签（<rebuild_verdict>、<appeal_score>、<dropoff_risk>、<director_audit> 1.~5.、<gm_director> [1.]~[6.] 且含 [X/Y] 外部势力时钟）。',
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

function measureDirectorSectionChars(dir) {
    const headerRe = /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?(?:[-*]\s+)?[\[\u3010]\s*([1-6])\s*[.．、:：][^\r\n\]\u3011]*[\]\u3011](?:\*{1,2})?/g;
    const markers = [];
    let m;
    while ((m = headerRe.exec(dir)) !== null) {
        markers.push({ num: Number(m[1]), start: m.index, bodyStart: m.index + m[0].length });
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
    const fr = String(finishReason || '').trim().toLowerCase();
    const rLen = String(reasoningText ?? '').trim().length;
    const maxLabel = Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0 ? String(Math.floor(Number(maxTokens))) : '当前';
    for (const tag of requiredTags) {
        const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'i');
        const closeRe = new RegExp(`<\\/${tag}\\s*>`, 'i');
        if (!openRe.test(raw) || !closeRe.test(raw)) {
            if (!lenient) issues.push(`缺少完整闭合的 <${tag}>...</${tag}>`);
            extracted[tag] = '';
        } else {
            extracted[tag] = extractTag(raw, tag);
        }
    }

    if (lenient) {
        const directorText = extracted.gm_director || raw;
        const auditText = extracted.director_audit || '';
        const parsedScore = Number.parseInt(extracted.appeal_score, 10);
        const appealScore = Number.isFinite(parsedScore) ? Math.min(10, Math.max(1, parsedScore)) : null;
        const cleanRisk = extracted.dropoff_risk.replace(/[^\u4e00-\u9fff]/g, '');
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
            warnings: extracted.gm_director ? [] : ['宽松模式：未检测到 <gm_director>，已按全文保存'],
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
        if (!/[\[\u3010]\s*\d+\s*\/\s*\d+\s*[\]\u3011]/.test(directorText)) {
            issues.push('<gm_director> 缺少外部势力 [X/Y] 离散推进时钟');
        }
    }

    if (auditText) {
        const missingAudit = [];
        for (const num of [1, 2, 3, 4, 5]) {
            const re = new RegExp(`(?:^|\\n)\\s*(?:#{1,4}\\s*)?(?:[-*+]\\s+)?(?:\\*{1,2})?${num}\\s*[.．、）)]`);
            if (!re.test(auditText)) missingAudit.push(`${num}.`);
        }
        if (missingAudit.length > 0) {
            issues.push(`<director_audit> 缺少审计项：${missingAudit.join('、')}`);
        }
    }

    const scoreNum = Number.parseInt(extracted.appeal_score, 10);
    if (!extracted.appeal_score || !Number.isFinite(scoreNum) || scoreNum < 1 || scoreNum > 10) {
        issues.push(`<appeal_score> 须为 1~10 整数（实得 "${String(extracted.appeal_score || '').slice(0, 12)}"）`);
    }
    const cleanRisk = String(extracted.dropoff_risk || '').replace(/[^\u4e00-\u9fff]/g, '');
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
        warnings: [],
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

    const headerRe = /^\s*\[\s*([1-6])\s*[.．、][^\]]*\]/gm;
    const markers = [];
    let m;
    while ((m = headerRe.exec(dir)) !== null) {
        markers.push({ num: Number(m[1]), start: m.index, bodyStart: m.index + m[0].length });
    }
    const sectionMap = new Map();
    for (let i = 0; i < markers.length; i++) {
        const cur = markers[i];
        const end = i + 1 < markers.length ? markers[i + 1].start : dir.length;
        const body = dir.slice(cur.bodyStart, end).replace(/^[（(][^）)\n]{0,40}[）)]\s*/, '').trim();
        sectionMap.set(cur.num, (sectionMap.get(cur.num) || 0) + body.length);
    }

    const directorSections = DIRECTOR_SECTION_DEFS.map(def => {
        const present = sectionMap.has(def.num);
        const chars = sectionMap.get(def.num) || 0;
        return { ...def, present, chars, ok: present && chars >= def.minChars };
    });
    const sectionsPresent = directorSections.filter(s => s.present).length;

    let auditPresent = 0;
    for (const def of AUDIT_SECTION_DEFS) {
        const re = new RegExp(`(?:^|\\n)\\s*${def.num}\\s*[.．、]`);
        if (re.test(audit)) auditPresent++;
    }

    const clockCount = (dir.match(/\[\s*\d+\s*\/\s*\d+\s*\]/g) || []).length;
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
