/**
 * Off-chat Writers' Room Roundtable ("场外总编圆桌").
 * Runs as an independent advisory chat reading current snapshot + card/worldbook context
 * without polluting main chat history. Produces { reply, summary } so accepted ideas can be
 * pinned into Reader Notes (low/high weight) or Load-Bearing Walls.
 */

import { buildMainModelDirectorView } from './spoiler-firewall.js';

export function buildWritersRoomMessages({
    history = [],
    userMessage = '',
    spoilerAware = false,
    directorText = '',
    cardSummary = '',
    flavorProfileXml = '',
    loadBearingWalls = [],
} = {}) {
    const modeNote = spoilerAware
        ? '【已开启剧透顾问模式】：你可结合后台 [1.] 底牌与用户坦诚探讨结构、反转与伏笔时机，但仍须提醒哪些不宜过早泄露给正文。'
        : '【默认零剧透模式】：你绝对不得透露任何未在正文中出现的后台阴谋、幕后黑手、反转真相或隐藏底牌；仅就已落盘正文、人物动机、节奏与可执行方向做专业探讨。';

    const systemPrompt = [
        '你是正在与作者对谈的【连载小说总编圆桌顾问】。你的职责是冷静、诚恳、反讨好地帮用户推敲剧情方向、人物化学反应、破局切口与节奏取舍。',
        modeNote,
        '原则：',
        '1. 直指真实病灶（如强行降智、节奏失衡、OOC 风险），不迎合吹捧；同时提供「慢热高张力」与「直接利落」两种开放思路供取舍；',
        '2. 若用户已形成可执行共识，在 summary 字段压缩为 1~2 句干净的便签指令（不含寒暄、不含剧透后台词；用户可选择仅用于下一章、长期便签或常驻底线）；若仅在闲聊探讨未敲定方向，summary 留空字符串 "";',
        '3. 仅输出合法 JSON，不要 Markdown 代码块围栏：{"reply":"自然专业、简洁直白的对话回复","summary":"可选的可一键钉入便签/承重墙的精炼指令，无则留空"}',
    ].join('\n');

    const ctxBlocks = [];
    if (flavorProfileXml) ctxBlocks.push(flavorProfileXml);
    if (Array.isArray(loadBearingWalls) && loadBearingWalls.length > 0) {
        ctxBlocks.push(`【当前承重墙（不可掐断）】\n- ${loadBearingWalls.map(w => w.text || w).join('\n- ')}`);
    }
    if (cardSummary) ctxBlocks.push(`【角色与世界摘要】\n${String(cardSummary).slice(0, 2200)}`);
    if (directorText) {
        const safeDir = spoilerAware
            ? String(directorText)
            : buildMainModelDirectorView(directorText, { physicalAntiSpoiler: true, stripWhiteBear: true }).text;
        if (safeDir) ctxBlocks.push(`【当前大纲参考】\n${safeDir.slice(0, 3200)}`);
    }

    const messages = [{ role: 'system', content: systemPrompt }];
    if (ctxBlocks.length > 0) {
        messages.push({ role: 'user', content: `【背景资料（仅作讨论依据，勿机械复述）】\n\n${ctxBlocks.join('\n\n')}` });
        messages.push({ role: 'assistant', content: '{"reply":"已阅当前资料，请说你想讨论哪段剧情或人物方向。","summary":""}' });
    }
    for (const h of (Array.isArray(history) ? history.slice(-8) : [])) {
        if (!h || !h.content) continue;
        messages.push({
            role: h.role === 'assistant' ? 'assistant' : 'user',
            content: h.role === 'assistant' ? JSON.stringify({ reply: String(h.content), summary: String(h.summary || '') }) : String(h.content),
        });
    }
    messages.push({ role: 'user', content: String(userMessage || '').trim() });
    return messages;
}

function extractBalancedJson(raw) {
    const s = String(raw ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let searchFrom = 0;
    while (searchFrom < s.length) {
        const start = s.indexOf('{', searchFrom);
        if (start < 0) break;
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
                    const slice = s.slice(start, i + 1);
                    try {
                        const parsed = JSON.parse(slice);
                        if (parsed && typeof parsed === 'object' && typeof parsed.reply === 'string' && parsed.reply.trim()) return parsed;
                    } catch {
                        // Try subsequent JSON object block.
                    }
                    break;
                }
            }
        }
        searchFrom = start + 1;
    }
    return null;
}

export function parseWritersRoomResponse(rawText) {
    const obj = extractBalancedJson(rawText);
    if (obj) {
        const reply = String(obj.reply ?? '').trim();
        const summary = String(obj.summary ?? '').trim();
        if (reply) return { reply, summary: summary.slice(0, 300) };
    }
    return { reply: String(rawText ?? '').trim() || '（无回复）', summary: '' };
}
