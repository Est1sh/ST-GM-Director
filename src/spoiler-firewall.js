/**
 * Physical anti-spoiler firewall and white-bear negative-clause scrubber.
 * Ensures backstage vaults ([1.] secrets, [3.] hidden far-anchor motives)
 * never leak into the main prose model while keeping Stage A and Stage B
 * connected to the complete unstripped director note.
 */

// Pass 1: explicitly framed top-level headers requiring either non-decimal dot/colon delimiter (`[1.]` / `【1.】` / `### 1.`)
// OR bracketed header immediately followed by a known section keyword. Rejects decimal sub-sections (`[2.1]`, `### 2.1`).
const SECTION_KW = '(?:后台|底牌|卷级|卷纲|主支线|三层钩子|终局|秘密|外部(?:独立)?(?:舞台|轻生活|高压)|伏笔|远方(?:新角色|独立状态锚)|轻柔切口|博弈支点|(?:双轨)?(?:追更)?雷达|节奏呼吸|压力曲线|人物弧光|群像动态|人物私心|(?:四维)?冷却(?:去重)?)';
const SECTION_KW_RE = new RegExp(SECTION_KW);
const FRAMED_HEADER_RE = new RegExp(
    `(?:^|\\n)[ \\t]*(?:>\\s*|[-*·•]\\s+)*(?:(?:#{1,4}[ \\t]+)(?:\\*{1,2})?(?:[\\[\\u3010]\\s*([1-6一二三四五六])\\s*(?:(?:[.．](?!\\d)|[、:：])[^\\r\\n\\]\\u3011]*)?[\\]\\u3011]|([1-6一二三四五六])\\s*(?:[.．](?!\\d)|[、:：])\\s*[^\\r\\n]+)|(?:\\*{1,2})?[\\[\\u3010]\\s*([1-6一二三四五六])\\s*(?:(?:[.．](?!\\d)|[、:：])[^\\r\\n\\]\\u3011]*[\\]\\u3011]|[\\]\\u3011]\\s*(?:\\*{1,2})?\\s*(?=(?:\\*{1,2})?${SECTION_KW}))(?:\\*{1,2})?)`,
    'g',
);
// Pass 2 (fallback ONLY when Pass 1 found zero framed headers, or merged for late `1.` addenda): bare `1.`–`6.` + optional bold/bullet + known section keywords.
const BARE_HEADER_RE = new RegExp(`(?:^|\\n)[ \\t]*(?:>\\s*|[-*·•]\\s+)*(?:\\*{1,2})?([1-6一二三四五六])\\s*(?:[.．](?!\\d)|[、:：])(?:\\*{1,2})?\\s*(?:\\*{1,2})?(?=${SECTION_KW})[^\\r\\n]+`, 'g');
const CN_NUM = Object.freeze({ '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 });

// Negative meta-spoiler reminder clauses (meta-terms only; preserves in-world dialogue like "不得提前透露货源").
const WHITE_BEAR_SPOILER_RE = /[（(][^）)\n]{0,80}(?:严禁|禁止|切忌|切勿|绝不(?:许|可|要)|不可|不要|不得)[^）)\n]{0,40}(?:剧透|曝光底牌|点破真相|提前(?:曝光|揭露|漏嘴)|提前(?:透露|点破)[^）)\n]{0,12}(?:真相|幕后|底牌|黑手|阴谋|反转|秘密|伏笔)|前台[^）)\n]{0,12}(?:透露|点破))[^）)\n]{0,40}[）)]/g;
const UNPAREN_WHITE_BEAR_RE = /(?:前台(?:正文|对白)?(?:与对白)?\s*)?(?:严禁|禁止|切忌|切勿|绝不(?:许|可|要))\s*(?:提前)?(?:剧透|曝光底牌|点破真相)(?:[，,、；;。\s]|$)/g;
const BACKSTAGE_INLINE_TAG_RE = /(?:【\s*前台严禁剧透\s*】|【\s*严禁剧透\s*】|【\s*深层封存[^】]*】|\[\s*前台严禁剧透\s*\])/g;
const BACKSTAGE_TERM_RE = /(?:幕后真身|终极真相|深层阴谋|核心底牌|表里双解反转|反转答案|深层因果根脚|预期合流引信|表层合理解释|底层真相|真正动机|草蛇灰线|前台\s*0\s*剧透|深层封存)/;
// Fail-closed pure-ignorance guard: bare single clause with CLOSED determiner only between verb and term (zero subject/identity injection).
const PURE_IGNORANCE_LINE_RE = /^\s*(?:[-*·]\s*)?[^。；;：:——，,、（）()\n]{0,16}(?:并?不知道|未曾?知晓|毫不知情|无从得知|看不穿|未察觉)(?:这|此|该|其|上述)?(?:背后)?(?:的)?(?:幕后真身|终极真相|深层阴谋)(?:是谁|为何|的存在|一事)?\s*[。！!？?]*\s*$/;
const BACKSTAGE_LINE_RE = /^\s*(?:[-*]\s*)?(?:.*(?:幕后真身|终极真相|深层阴谋|核心底牌|表里双解反转|反转答案|深层因果根脚|预期合流引信|表层合理解释|底层真相|真正动机|草蛇灰线|前台\s*0\s*剧透|深层封存).*)$/gm;

// Cross-stage vault boundaries ([3.]). Any heading/bracket/bullet line carrying the anchor label opens the vault (no fragile modifier list).
// Closing requires indentation <= the opening vault line's indentation and a known non-vault frontstage pool header.
const FAR_VAULT_HEADER_RE = /(?:远方独立状态锚|远方新角色|远方种子)/;
const FAR_VAULT_START_LINE_RE = /^\s*(?:>\s*|#{1,4}[ \t]+|[-*·•]\s+|\d+(?:\.\d+)*[.．、:：)）]\s*|\*\*|\[|【|(?:远方独立状态锚|远方新角色|远方种子)\s*(?:[（(][^）)\n]{0,20}[）)])?\s*[:：]?)/;
const FAR_VAULT_END_HEADING_PREFIX = '(?:>\\s*|#{1,4}[ \\t]+)(?:\\*{1,2})?(?:[【\\[]?\\d+(?:\\.\\d+)*[】\\]]?[.．、)）]?\\s+)?(?:\\*{1,2})?[【\\[]?\\s*';
const FAR_VAULT_END_RE = new RegExp(
    `^\\s*(?:${FAR_VAULT_END_HEADING_PREFIX}(?:开放高能|开放灵感|常规开放灵感|动态伏笔|当前已开启|已知可见线索|前台可见|可见风声)|(?:\\*{1,2})?[【\\[](?:开放高能|开放灵感|常规开放灵感|动态伏笔|当前已开启)|(?:[-*·•]\\s+)?(?:\\*{1,2})?[【\\[]?(?:开放高能剧情灵感池|常规开放灵感))`,
);
const OMENS_LINE_RE = /(?:外在征兆|可见微痕|公共震波|滞后微痕|远端滞后微痕|异象外溢)/;
const SILENT_NO_INTERFACE_RE = /(?:\[\s*(?:后台静默(?:\s*[\/／]\s*无接口)?|无自然接口)\s*\]|【\s*(?:后台静默(?:\s*[\/／]\s*无接口)?|无自然接口)\s*】|\(\s*(?:后台静默(?:\s*[\/／]\s*无接口)?|无自然接口)\s*\)|（\s*(?:后台静默(?:\s*[\/／]\s*无接口)?|无自然接口)\s*）)/;
const DARK_THREAD_DORMANT_RE = /[\[【]\s*暗线\s*[:：]\s*潜伏\s*[\]】]/;
const DARK_THREAD_FERMENT_RE = /[\[【]\s*暗线\s*[:：]\s*发酵\s*[\]】]/;
const DARK_THREAD_TRIGGER_TAIL_RE = /(?:[｜|；;，,]\s*)?(?:引爆(?:条件)?|触发(?:条件)?|底层真相|核心真相|真相|truth)\s*[:：][^\r\n]*/gi;

/**
 * Physical 3-state dark-thread lock:
 * - [暗线:潜伏]: stripped completely (neither truth nor trigger leaks).
 * - [暗线:发酵]: keeps observable surface omen, physically strips trigger/truth tail.
 * - [暗线:临界]: preserved for natural convergence.
 */
/**
 * Block/indent-aware 3-state dark-thread lock:
 * - [暗线:潜伏]: strips the header line AND any indented/nested child bullets below it.
 * - [暗线:发酵]: keeps observable surface omen, strips trigger/truth tail AND nested detail lines.
 * - [暗线:临界]: preserved for natural convergence.
 */
export function applyDarkThreadThreeStateFilter(text = '', { stripDormant = true, stripFermentTrigger = true } = {}) {
    if (!text) return '';
    const lines = String(text).split(/\r?\n/);
    const out = [];
    let dropIndentThreshold = -1; // >= 0 while skipping nested child lines of a stripped dormant dark-thread item
    let fermentIndentThreshold = -1; // >= 0 while filtering child lines of a fermenting thread (keep visible omens, drop secrets/triggers)
    const FERMENT_SECRET_CHILD_RE = /(?:引爆|触发|底层真相|核心真相|嵌套真相|真相|底层|核心底牌|幕后|终极|深层阴谋|truth)/i;

    const leadingIndent = line => {
        const m = line.match(/^[ \t]*/);
        return m ? m[0].replace(/\t/g, '  ').length : 0;
    };

    for (const line of lines) {
        const trimmed = line.trim();
        const indent = leadingIndent(line);
        if (dropIndentThreshold >= 0) {
            if (!trimmed) {
                continue;
            }
            if (indent > dropIndentThreshold) {
                continue;
            }
            dropIndentThreshold = -1;
        }
        if (stripDormant && DARK_THREAD_DORMANT_RE.test(line)) {
            dropIndentThreshold = indent;
            continue;
        }
        if (fermentIndentThreshold >= 0) {
            if (!trimmed) {
                fermentIndentThreshold = -1;
                out.push(line);
                continue;
            }
            if (indent > fermentIndentThreshold) {
                if (FERMENT_SECRET_CHILD_RE.test(line)) {
                    continue;
                }
                out.push(line);
                continue;
            }
            fermentIndentThreshold = -1;
        }
        if (stripFermentTrigger && DARK_THREAD_FERMENT_RE.test(line)) {
            const cleaned = line.replace(DARK_THREAD_TRIGGER_TAIL_RE, '').replace(/[｜|；;，,\s]+$/, '').trimEnd();
            if (cleaned) out.push(cleaned);
            fermentIndentThreshold = indent;
            continue;
        }
        out.push(line);
    }

    return out
        .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
        .join('\n')
        .trim();
}

function isFarVaultStartLine(line) {
    const s = String(line || '');
    return FAR_VAULT_HEADER_RE.test(s) && FAR_VAULT_START_LINE_RE.test(s);
}

export function stripSilentNoInterfaceBlocks(text = '') {
    if (!text) return '';
    const lines = String(text).split(/\r?\n/);
    const out = [];
    let dropIndentThreshold = -1;
    for (const line of lines) {
        const trimmed = line.trim();
        const indent = getLineIndent(line);
        if (dropIndentThreshold >= 0) {
            if (!trimmed) continue;
            if (indent > dropIndentThreshold) continue;
            dropIndentThreshold = -1;
        }
        if (SILENT_NO_INTERFACE_RE.test(line)) {
            dropIndentThreshold = indent;
            continue;
        }
        out.push(line);
    }
    return out
        .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
        .join('\n')
        .trim();
}

function getLineIndent(line) {
    const m = /^[ \t]*/.exec(String(line || ''));
    return m ? m[0].replace(/\t/g, '  ').length : 0;
}

function collectSectionMarkers(text, re) {
    const raw = [];
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
        const token = m[1] || m[2] || m[3];
        const num = CN_NUM[token] || Number(token);
        if (num >= 1 && num <= 6) {
            const lineEnd = text.indexOf('\n', m.index + 1);
            const lineText = text.slice(m.index, lineEnd >= 0 ? lineEnd : text.length);
            raw.push({
                num,
                start: m.index,
                headerEnd: m.index + m[0].length,
                hasKeyword: SECTION_KW_RE.test(lineText),
                isBullet: /^[ \t]*(?:>\s*)*[-*·•]\s+/.test(lineText.replace(/^\n/, '')),
            });
        }
    }
    // For each section number 1..6, prefer keyword-bearing candidates.
    // For n=1, prefer the FIRST candidate that still leaves higher sections after it (guards against late `[1.]` appendix).
    // For n>=2, prefer the LAST keyword candidate after prevStart (guards against fake `[2.]` sub-items inside `[1.]`).
    const chosen = [];
    let prevStart = -1;
    for (let n = 1; n <= 6; n++) {
        const cands = raw.filter(c => c.num === n && c.start > prevStart);
        if (cands.length === 0) continue;
        const kwCands = cands.filter(c => c.hasKeyword);
        const rawPool = kwCands.length > 0 ? kwCands : cands;
        const nonBulletPool = rawPool.filter(c => !c.isBullet);
        const pool = nonBulletPool.length > 0 ? nonBulletPool : rawPool;
        let pick;
        if (n === 1) {
            const withLater = pool.find(c => raw.some(other => other.num >= 2 && other.start > c.start));
            if (!withLater) continue; // Only late/orphan [1.] exists; leave prevStart=-1 so [2.]..[6.] stay intact and extra loop seals [1.].
            pick = withLater;
        } else {
            pick = pool[pool.length - 1];
        }
        chosen.push(pick);
        prevStart = pick.start;
    }
    // Also seal any unmatched framed [1.] marker anywhere in the document so late/mid [1.] addenda can never leak.
    const chosenStarts = new Set(chosen.map(c => c.start));
    for (const extra of raw) {
        if (extra.num === 1 && !chosenStarts.has(extra.start)) {
            chosen.push(extra);
            chosenStarts.add(extra.start);
        }
    }
    return chosen.sort((a, b) => a.start - b.start);
}

export function parseDirectorSections(rawText) {
    const text = String(rawText ?? '').replace(/<\/?gm_director\b[^>]*>/gi, '').trim();
    if (!text) return [];
    let markers = collectSectionMarkers(text, FRAMED_HEADER_RE);
    if (markers.length === 0) {
        markers = collectSectionMarkers(text, BARE_HEADER_RE);
    } else {
        // Defense-in-depth: merge any non-overlapping bare keyword-bearing `1. ...` late addendum into framed results.
        const bareOnes = collectSectionMarkers(text, BARE_HEADER_RE).filter(m => m.num === 1);
        for (const bo of bareOnes) {
            if (!markers.some(mk => mk.start === bo.start)) {
                markers.push(bo);
            }
        }
        markers.sort((a, b) => a.start - b.start);
    }
    if (markers.length === 0) return [];
    const out = [];
    for (let i = 0; i < markers.length; i++) {
        const cur = markers[i];
        const end = i + 1 < markers.length ? markers[i + 1].start : text.length;
        const rawBlock = text.slice(cur.start, end).trim();
        const header = text.slice(cur.start, cur.headerEnd).trim();
        const body = text.slice(cur.headerEnd, end).trim();
        out.push({ num: cur.num, header, body, rawBlock });
    }
    return out;
}

export function scrubWhiteBearClauses(text) {
    if (!text) return '';
    return String(text)
        .replace(WHITE_BEAR_SPOILER_RE, '')
        .replace(BACKSTAGE_INLINE_TAG_RE, '')
        .replace(UNPAREN_WHITE_BEAR_RE, '')
        .replace(/[ \t]{2,}/g, ' ')
        .split(/\r?\n/)
        .filter(line => !/^\s*[-*·]\s*$/.test(line))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function stripMixedBackstageClauses(line) {
    const src = String(line || '');
    if (!BACKSTAGE_TERM_RE.test(src)) return src;
    // Fail-closed pure-ignorance rule: keep ONLY if the ENTIRE line is a single pure-ignorance clause
    // with zero preceding revelation/semicolon/backstage term.
    const backstageHits = src.match(new RegExp(BACKSTAGE_TERM_RE.source, 'g')) || [];
    if (
        backstageHits.length === 1
        && PURE_IGNORANCE_LINE_RE.test(src)
        && !/(?:其实|实为|却是|但是|然而|暗中|秘密|原来|本身|真正|卧底|暗桩|凶手|叛徒|假死|下毒|纵火|灭口|却|但|仍|勾结|伪装|冒充|顶替|害死|毒害|杀害|背叛|出卖|通敌|造反|谋反|潜伏|投毒|剧毒|叛变|偷换|盗走|前台\s*0\s*剧透|深层封存|表里双解反转|反转答案|核心底牌)/.test(src)
    ) {
        return src;
    }
    if (!OMENS_LINE_RE.test(src)) return '';
    const leadMatch = /^(\s*(?:[-*·•]\s*)?)/.exec(src);
    const lead = leadMatch ? leadMatch[1] : '';
    const body = src.slice(lead.length);
    // Split ONLY on sentence/clause boundaries (`；;｜|。`). Never try to salvage comma-subclauses inside a tainted sentence:
    // once any segment contains a backstage term, drop that entire segment and every following segment (fail-closed).
    const tokens = body.split(/([；;｜|。])/);
    const kept = [];
    for (let i = 0; i < tokens.length; i += 2) {
        const seg = (tokens[i] || '').trim();
        const sep = tokens[i + 1] || '';
        if (!seg) continue;
        if (BACKSTAGE_TERM_RE.test(seg)) break;
        kept.push({ seg, sep });
    }
    if (kept.length === 0) return '';
    const joined = kept.map((k, idx) => (idx < kept.length - 1 ? `${k.seg}${k.sep}` : `${k.seg}${k.sep === '。' ? '。' : ''}`)).join('');
    return `${lead}${joined}`;
}

function replaceBalancedParens(text, replacer) {
    const src = String(text || '');
    let out = '';
    let i = 0;
    while (i < src.length) {
        const ch = src[i];
        if (ch !== '（' && ch !== '(') {
            out += ch;
            i++;
            continue;
        }
        let depth = 1;
        let j = i + 1;
        while (j < src.length && depth > 0 && src[j] !== '\n') {
            if (src[j] === '（' || src[j] === '(') depth++;
            else if (src[j] === '）' || src[j] === ')') depth--;
            j++;
        }
        if (depth === 0) {
            const full = src.slice(i, j);
            const inner = src.slice(i + 1, j - 1);
            out += replacer(full, inner);
            i = j;
        } else {
            out += ch;
            i++;
        }
    }
    return out;
}

function scrubSectionRefsAndParens(text, strip3 = false) {
    const targetRe = strip3
        ? /[\[\u3010](?:1|3)(?:[.．、:：](?!\d)[^\]\u3011\n]{0,60})?[\]\u3011]/
        : /[\[\u3010]1(?:[.．、:：](?!\d)[^\]\u3011\n]{0,60})?[\]\u3011]/;
    const targetGlobal = strip3
        ? /[\[\u3010](?:1|3)(?:[.．、:：](?!\d)[^\]\u3011\n]{0,60})?[\]\u3011]/g
        : /[\[\u3010]1(?:[.．、:：](?!\d)[^\]\u3011\n]{0,60})?[\]\u3011]/g;
    // Balanced parenthetical removal: drops outer nested parens referencing stripped [1.] (or [3.]).
    let out = replaceBalancedParens(text, (full, inner) => {
        if (!targetRe.test(inner)) return full;
        if (/[\[\u3010](?:2|4|5|6)\.?[\]\u3011]/.test(inner)) {
            const cleaned = inner
                .replace(strip3 ? /(?:与|和|及|、)?\s*[\[\u3010](?:1|3)(?:[.．、:：](?!\d)[^\]\u3011\n]{0,60})?[\]\u3011]\s*(?=[与和及、\]\u3011\[\u3010，,。；;\s]|相关|有关|$)/g : /(?:与|和|及|、)?\s*[\[\u3010]1(?:[.．、:：](?!\d)[^\]\u3011\n]{0,60})?[\]\u3011]\s*(?=[与和及、\]\u3011\[\u3010，,。；;\s]|相关|有关|$)/g, '')
                .replace(/^(?:与|和|及|、|,|，|;|；|\s)+|(?:与|和|及|、|,|，|;|；|\s)+$/g, '')
                .replace(/(?:与|和|及)\s*(?=相关|有关)/g, '')
                .replace(/(详见|见)\s*(?:与|和|及|，|,)\s*/g, '$1')
                .trim();
            // Only keep mixed parenthetical if remaining text is pure citation/reference wording (no leaked narrative).
            const isCitationOnly = /^(?:参见|参考|详见|见|联动|涉及|说明)?[\s[\u3010\]\u30111-6.、,，和与及相关有关对应]+$/.test(cleaned);
            return cleaned && isCitationOnly ? `（${cleaned}）` : '';
        }
        return '';
    });
    if (strip3) {
        out = out.replace(/已在\s*[\[\u3010](?:1|3)\.?[\]\u3011]\s*(?:[、,，和与及]\s*[\[\u3010](?:1|3)\.?[\]\u3011]\s*)*登记(?:状态锚)?/g, '已登记在后台');
        out = out.replace(/(?:参见|参考|见)\s*[\[\u3010](?:1|3)\.?[\]\u3011]\s*(?:与|和|及|、)?\s*[\[\u3010](?:1|3)\.?[\]\u3011]/g, '参考后台线索');
        out = out.replace(/与\s*[\[\u3010](?:1|3)\.?[\]\u3011]\s*/g, '与后台');
        out = out.replace(/[\[\u3010](?:1|3)\.?[\]\u3011]\s*(?:预期合流引信|远方种子|远方独立状态锚|后台深锁)/g, '后台线索');
    } else {
        out = out.replace(/已在\s*[\[\u3010]1\.?[\]\u3011]\s*登记(?:状态锚)?/g, '已登记在后台');
        out = out.replace(/与\s*[\[\u3010]1\.?[\]\u3011]\s*/g, '与后台');
        out = out.replace(/[\[\u3010]1\.?[\]\u3011]\s*(?:预期合流引信|后台深锁)/g, '后台线索');
    }
    out = out.replace(/(参见|参考|见)\s*[\[\u3010](?:1|3)\.?[\]\u3011](?=\s*[。；;])/g, (m, verb) => (strip3 || /[\[\u3010]1\.?[\]\u3011]/.test(m) ? `${verb}后台线索` : m));
    out = out.replace(targetGlobal, '');
    out = out.replace(/[、,，；;]\s*(?=[、,，；;。])/g, '');
    out = out.replace(/[ \t]{2,}/g, ' ');
    return out;
}

function filterFrontstageSection3(rawBlock, sectionNum = 3) {
    const lines = String(rawBlock || '').split(/\r?\n/);
    if (lines.length === 0) return '';
    // If the header line itself opens a far-vault block (e.g. "[3.] 远方独立状态锚"), seal lines unconditionally until FAR_VAULT_END_RE.
    let inFarVaultBlock = FAR_VAULT_HEADER_RE.test(lines[0]);
    let farVaultIndent = inFarVaultBlock ? getLineIndent(lines[0]) : 0;
    const bareLabel = sectionNum ? `[${sectionNum}.]` : '';
    let firstLine = inFarVaultBlock ? bareLabel : lines[0];
    if (!inFarVaultBlock && BACKSTAGE_TERM_RE.test(firstLine)) {
        const cleanedHeader = stripMixedBackstageClauses(firstLine);
        firstLine = cleanedHeader || bareLabel;
    }
    const kept = firstLine ? [firstLine] : [];
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (isFarVaultStartLine(line)) {
            const indent = getLineIndent(line);
            farVaultIndent = inFarVaultBlock ? Math.min(farVaultIndent, indent) : indent;
            inFarVaultBlock = true;
            continue;
        }
        if (inFarVaultBlock) {
            // Stop skipping ONLY when a known non-vault frontstage header begins at indent <= vault opening indent.
            if (FAR_VAULT_END_RE.test(line) && getLineIndent(line) <= farVaultIndent) {
                inFarVaultBlock = false;
            } else {
                continue;
            }
        }
        if (BACKSTAGE_TERM_RE.test(line)) {
            const cleaned = stripMixedBackstageClauses(line);
            if (cleaned) kept.push(cleaned);
            continue;
        }
        kept.push(line);
    }
    if (kept.length === 0 || (bareLabel && kept.length === 1 && kept[0] === bareLabel)) return '';
    return kept.join('\n').trim();
}

/**
 * Strips backstage sections and white-bear spoiler reminders for the main prose model.
 * Keeps observable world continuity, visible shockwaves, pacing, NPC routines, and cooldowns.
 */
export function buildMainModelDirectorView(directorText, {
    physicalAntiSpoiler = true,
    stripWhiteBear = true,
    hasActiveBlueprint = false,
} = {}) {
    const raw = String(directorText ?? '').replace(/<\/?gm_director\b[^>]*>/gi, '').trim();
    if (!raw) return { text: '', strippedSections: [], strippedChars: 0, mode: 'empty' };
    if (!physicalAntiSpoiler) {
        let out = applyDarkThreadThreeStateFilter(raw, { stripDormant: true, stripFermentTrigger: false });
        out = stripSilentNoInterfaceBlocks(out);
        if (stripWhiteBear) out = scrubWhiteBearClauses(out);
        return {
            text: out,
            strippedSections: [],
            strippedChars: Math.max(0, raw.length - out.length),
            mode: stripWhiteBear ? 'scrub_only' : 'passthrough',
        };
    }

    const sections = parseDirectorSections(raw);
    if (sections.length === 0) {
        let fallback = applyDarkThreadThreeStateFilter(filterFrontstageSection3(raw, ''));
        fallback = stripSilentNoInterfaceBlocks(fallback).replace(BACKSTAGE_LINE_RE, '').trim();
        fallback = scrubSectionRefsAndParens(fallback, hasActiveBlueprint);
        if (stripWhiteBear) fallback = scrubWhiteBearClauses(fallback);
        return {
            text: fallback,
            strippedSections: ['unstructured_backstage'],
            strippedChars: Math.max(0, raw.length - fallback.length),
            mode: 'fallback_strip',
        };
    }

    const strippedSections = [];
    const keptBlocks = [];
    for (const sec of sections) {
        // Section [1.] is strictly backstage vault: never sent to main prose model.
        if (sec.num === 1) {
            strippedSections.push(1);
            continue;
        }
        // When Stage B blueprint is active, strip [3.] raw idea sparks & far-vault lines while preserving
        // active foreshadowing tracking lines (动态伏笔分层状态) so the main model never loses planted threads.
        if (sec.num === 3 && hasActiveBlueprint) {
            const filteredS3 = filterFrontstageSection3(sec.rawBlock, sec.num);
            const keptForeshadow = filteredS3.split(/\r?\n/).slice(1).filter(line => {
                const t = line.trim();
                if (!t) return false;
                if (/(?:开放高能|开放灵感|常规开放灵感|高能剧情灵感|创意火花|非强制灵感|已毙第\s*1\s*反应|远方独立状态锚|远方新角色|远方种子|博弈支点)/.test(t)) return false;
                return /(?:动态伏笔|伏笔分层|已埋未动|正在升温|本轮可自然回收|冷静封存|未落地储备|轻埋新种)/.test(t);
            });
            if (keptForeshadow.length === 0) {
                strippedSections.push(3);
                continue;
            }
            let block3 = applyDarkThreadThreeStateFilter(['[3. 伏笔动态轨（已剥离灵感池）]', ...keptForeshadow].join('\n'));
            block3 = stripSilentNoInterfaceBlocks(block3);
            block3 = scrubSectionRefsAndParens(block3, hasActiveBlueprint);
            if (stripWhiteBear) block3 = scrubWhiteBearClauses(block3);
            if (block3 && block3 !== '[3. 伏笔动态轨（已剥离灵感池）]') keptBlocks.push(block3);
            strippedSections.push(3);
            continue;
        }
        // Defense-in-depth: apply far-vault sealing, 3-state dark-thread lock, and [后台静默/无接口]
        // stripping across ALL kept frontstage sections ([2.]–[5.]), not just [2.].
        let block = applyDarkThreadThreeStateFilter(filterFrontstageSection3(sec.rawBlock, sec.num));
        block = stripSilentNoInterfaceBlocks(block)
            .split(/\r?\n/)
            .map(line => (sec.num === 2 ? stripMixedBackstageClauses(line) : line))
            .filter(Boolean)
            .join('\n')
            .trim();
        block = scrubSectionRefsAndParens(block, hasActiveBlueprint);
        if (stripWhiteBear) {
            block = scrubWhiteBearClauses(block);
        }
        if (block) keptBlocks.push(block);
    }

    const finalText = keptBlocks.join('\n\n').trim();
    return {
        text: finalText,
        strippedSections,
        strippedChars: Math.max(0, raw.length - finalText.length),
        mode: hasActiveBlueprint ? 'physical_plus_blueprint' : 'physical_frontstage',
    };
}

export function extractFrontstageOmens(directorText) {
    const sections = parseDirectorSections(directorText);
    const s2 = sections.find(s => s.num === 2);
    if (!s2) return [];
    const filtered = stripSilentNoInterfaceBlocks(
        applyDarkThreadThreeStateFilter(filterFrontstageSection3(s2.rawBlock, 2)),
    );
    const lines = filtered.split(/\r?\n/).slice(1).map(l => l.trim()).filter(Boolean);
    return lines
        .filter(l => OMENS_LINE_RE.test(l))
        .map(l => scrubWhiteBearClauses(scrubSectionRefsAndParens(stripMixedBackstageClauses(l.replace(/^[-*]\s*/, '')), false)))
        .filter(Boolean)
        .slice(0, 4);
}
