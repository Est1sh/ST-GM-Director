/**
 * Character-Bound Worldbook Reader for ST-GM-Director (Public).
 *
 * Reads the active character's bound worldbook(s) (primary + `charLore` + chat-bound
 * world_info) while skipping disabled entries, optional `[mvu_update]` rules, and
 * pure CSS/JS/UI code blobs. Optionally compiles EJS templates via `ST-Prompt-Template`
 * (`globalThis.EjsTemplate`) inside an isolated read-only shadow environment so chat
 * variables are never mutated. Silently degrades when `EjsTemplate` is absent.
 */

export const DEFAULT_WORLD_INFO_BUDGET_CHARS = 0; // 0 = uncapped
export const MVU_UPDATE_COMMENT_RE = /\[mvu_update\]/i;
export const RUNTIME_DYNAMIC_COMMENT_RE = /^(?:(?:ACU-\[[^\]]+\]-)?TavernDB-ACU-|【彼方】|UBS-(?:衣柜|衣橱|关系|日历|档案|状态|任务|记忆|存档)-|(?:总结条目|小总结条目|重要人物条目)\d+$|STMB-|\[?yuzuki\]?[-_ ]|【世界引擎】|WorldEngine[-_ ])/i;
export const RUNTIME_DYNAMIC_CONTENT_MARKER_RE = /<!--\s*ACU_CUSTOM_TABLE_EXPORT_V1\b/i;
const EJS_TAG_RE = /<%[\s\S]*?%>/;
const NON_DETERMINISTIC_EJS_RE = /\b(?:Math\.random|Date\.now|getRandomValues)\b|\bnew\s+Date\b/i;
const EJS_MUTATION_RE = /\b(?:setvar|setLocalVar|setGlobalVar|setMessageVar|addvar|addGlobalVar|delvar|delLocalVar|delGlobalVar|delMessageVar|incvar|incLocalVar|incGlobalVar|incMessageVar|decvar|decLocalVar|decGlobalVar|decMessageVar|insvar|insertLocalVar|insertGlobalVar|insertMessageVar|insertOrAssignVariables|assignVariables|replaceMvuData|injectPrompt|activateWorldInfo|activewi|activateWorldInfoByKeywords|activateRegex|_\.set|_\.assign|_\.unset)\s*\(/i;

const KNOWN_WI_DECORATORS = new Set([
    '@@activate',
    '@@dont_activate',
    '@@dont_deactivate',
    '@@message_formatting',
    '@@generate_before',
    '@@generate_after',
    '@@render_before',
    '@@render_after',
    '@@dont_preload',
    '@@initial_variables',
    '@@always_enabled',
    '@@only_preload',
    '@@iframe',
    '@@preprocessing',
    '@@if',
    '@@private',
]);

/**
 * Parses leading ST-Prompt-Template decorators from a World Info entry.
 */
export function parseWorldInfoDecorators(content) {
    const src = String(content ?? '');
    if (!src.startsWith('@@')) return { decorators: [], args: [], cleanContent: src };
    const lines = src.split('\n');
    const decorators = [];
    const args = [];
    let contentStartIndex = 0;
    let fallbacked = false;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith('@@')) {
            if (line.startsWith('@@@') && !fallbacked) {
                contentStartIndex = i;
                break;
            }
            const candidate = line.startsWith('@@@') ? line.slice(1) : line;
            const sp = candidate.indexOf(' ');
            const base = sp === -1 ? candidate : candidate.slice(0, sp);
            if (KNOWN_WI_DECORATORS.has(base)) {
                decorators.push(base);
                args.push(sp === -1 ? '' : candidate.slice(sp + 1));
                fallbacked = false;
            } else {
                contentStartIndex = i;
                break;
            }
        } else {
            contentStartIndex = i;
            break;
        }
    }
    return { decorators, args, cleanContent: lines.slice(contentStartIndex).join('\n') };
}

export function isSpecialWorldInfoEntry(entry, decorators = null) {
    const comment = String(entry?.comment ?? '');
    if (comment.includes('[GENERATE:') || comment.includes('[RENDER:') || comment.includes('@INJECT') || comment.includes('[InitialVariables]')) {
        return true;
    }
    const decs = Array.isArray(decorators) ? decorators : parseWorldInfoDecorators(entry?.content).decorators;
    return decs.some(d => (
        d === '@@generate_after'
        || d === '@@generate_before'
        || d === '@@render_after'
        || d === '@@render_before'
        || d === '@@initial_variables'
        || d === '@@only_preload'
    ));
}

export function formatWorldbookTopEntriesLog(wbBundle, limit = 15) {
    const list = Array.isArray(wbBundle?.topEntries) ? wbBundle.topEntries.slice(0, limit) : [];
    if (list.length === 0) return '';
    const rows = list.map((it, idx) => {
        const lightLabel = it.light === 'blue' ? '蓝' : '绿';
        const srcLabel = it.recursive ? '递归' : '直中';
        return `${idx + 1}. [${lightLabel}·${srcLabel}] ${it.title || '(无标题)'} (${it.chars}字)`;
    });
    const skippedInfo = [];
    if (wbBundle.skippedDynamic > 0) skippedInfo.push(`动态表${wbBundle.skippedDynamic}`);
    if (wbBundle.skippedDecorator > 0) skippedInfo.push(`装饰器过滤${wbBundle.skippedDecorator}`);
    if (wbBundle.skippedMvu > 0) skippedInfo.push(`mvu${wbBundle.skippedMvu}`);
    if (wbBundle.skippedCode > 0) skippedInfo.push(`代码${wbBundle.skippedCode}`);
    const head = `世界书 ${wbBundle.totalChars}字（蓝${wbBundle.blueCount}+绿${wbBundle.greenCount}${skippedInfo.length ? `，过滤:${skippedInfo.join('/')}` : ''}）Top${list.length}：`;
    return `${head}\n${rows.join('\n')}`;
}

export function normalizeKeywords(raw) {
    if (Array.isArray(raw)) {
        return raw.map(k => String(k ?? '').trim()).filter(Boolean);
    }
    if (typeof raw === 'string') {
        return raw.split(/[,，]/).map(k => k.trim()).filter(Boolean);
    }
    return [];
}

export function isMvuUpdateEntry(entry) {
    return MVU_UPDATE_COMMENT_RE.test(String(entry?.comment ?? ''));
}

export function isRuntimeDynamicEntry(entry) {
    const comment = String(entry?.comment ?? entry?.title ?? entry?.name ?? '').trim();
    if (comment && RUNTIME_DYNAMIC_COMMENT_RE.test(comment)) return true;
    const content = String(entry?.content ?? '');
    if (content && RUNTIME_DYNAMIC_CONTENT_MARKER_RE.test(content)) return true;
    return false;
}

export function isNonNarrativeCodeEntry(entry) {
    const content = String(entry?.content ?? '').trim();
    if (!content) return true;
    const comment = String(entry?.comment ?? '');
    if (/^\s*<style\b[\s\S]*<\/style>\s*$/i.test(content)) return true;
    if (/^\s*<script\b[\s\S]*<\/script>\s*$/i.test(content)) return true;
    if (/(?:\[变量\].*(?:公共函数|修改日志)|状态栏代码|样式表|前端脚本)/i.test(comment)) return true;

    const nonEjs = content.replace(/<%[\s\S]*?%>/g, '').trim();
    const codeMarkers = (nonEjs.match(/function\s*\(|const\s+[a-z_$][\w$]*\s*=|let\s+[a-z_$][\w$]*\s*=|var\s+[a-z_$][\w$]*\s*=|document\.|window\.|addEventListener/gi) || []).length;
    if (codeMarkers >= 6 && nonEjs.length > 800) return true;
    if (EJS_TAG_RE.test(content)) return false;
    if (/(?:美化|css|样式表|前端脚本|状态栏代码|变量更新规则)/i.test(comment) && codeMarkers >= 3) return true;
    return false;
}

export function hasMutatingEjsScript(text) {
    const src = String(text ?? '');
    if (!EJS_TAG_RE.test(src)) return false;
    return EJS_MUTATION_RE.test(src);
}

export function createShadowEjsEnv(baseEnv, sharedShadow = null, sharedDefines = null) {
    if (!baseEnv || typeof baseEnv !== 'object') return baseEnv;
    const shadow = sharedShadow || {
        local: new Map(),
        global: new Map(),
        message: new Map(),
        deleted: new Set(),
    };
    const defines = sharedDefines || Object.create(null);
    const getScope = opts => {
        const scope = typeof opts === 'string'
            ? opts
            : (typeof opts === 'object' && opts ? String(opts.scope || 'message') : 'message');
        return scope === 'local' || scope === 'global' ? scope : 'message';
    };
    const pickBucket = opts => shadow[getScope(opts)];
    const delKey = (scope, k) => `${scope}:${k}`;
    const shadowGet = (key, fallbackFn, opts) => {
        const k = String(key ?? '');
        if (!k) return typeof fallbackFn === 'function' ? fallbackFn(key, opts) : undefined;
        const scope = getScope(opts);
        const bucket = shadow[scope];
        if (bucket.has(k)) return bucket.get(k);
        if (shadow.deleted.has(delKey(scope, k))) {
            return (typeof opts === 'object' && opts && 'defaults' in opts) ? opts.defaults : undefined;
        }
        return typeof fallbackFn === 'function' ? fallbackFn.call(baseEnv, key, opts) : undefined;
    };
    const shadowSet = (key, value, opts) => {
        const k = String(key ?? '');
        if (!k) return value;
        const scope = getScope(opts);
        shadow.deleted.delete(delKey(scope, k));
        shadow[scope].set(k, value);
        return value;
    };
    const shadowDel = (key, opts) => {
        const k = String(key ?? '');
        if (!k) return undefined;
        const scope = getScope(opts);
        const bucket = shadow[scope];
        const prev = bucket.get(k);
        bucket.delete(k);
        shadow.deleted.add(delKey(scope, k));
        return prev;
    };
    const shadowInc = (key, delta = 1, fallbackFn, opts) => {
        const cur = Number(shadowGet(key, fallbackFn, opts)) || 0;
        return shadowSet(key, cur + (Number(delta) || 0), opts);
    };

    const origGetvar = typeof baseEnv.getvar === 'function' ? baseEnv.getvar : null;
    const origGetLocal = typeof baseEnv.getLocalVar === 'function' ? baseEnv.getLocalVar : null;
    const origGetGlobal = typeof baseEnv.getGlobalVar === 'function' ? baseEnv.getGlobalVar : null;
    const origGetMessage = typeof baseEnv.getMessageVar === 'function' ? baseEnv.getMessageVar : null;
    const origEvalTemplate = typeof baseEnv.evalTemplate === 'function' ? baseEnv.evalTemplate : null;
    const safeNoop = () => undefined;
    const safeAsyncEmpty = async () => '';
    const cloneShallow = val => {
        if (!val || typeof val !== 'object') return val;
        if (Array.isArray(val)) return val.map(cloneShallow);
        const out = {};
        for (const [k, v] of Object.entries(val)) {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            out[k] = v && typeof v === 'object' ? cloneShallow(v) : v;
        }
        return out;
    };
    const safeDescriptor = Object.getOwnPropertyDescriptor(baseEnv, 'variables');
    const baseCopy = {};
    for (const key of Object.keys(baseEnv)) {
        if (key === 'variables') continue;
        baseCopy[key] = baseEnv[key];
    }

    const safeEnv = Object.assign(Object.create(Object.getPrototypeOf(baseEnv)), baseCopy, defines, {
        variables: safeDescriptor?.get ? cloneShallow(baseEnv.variables) : cloneShallow(baseEnv.variables),
        getvar: (k, opts) => shadowGet(k, origGetvar, opts),
        getLocalVar: (k, opts) => shadowGet(k, origGetLocal || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'local' }),
        getGlobalVar: (k, opts) => shadowGet(k, origGetGlobal || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'global' }),
        getMessageVar: (k, opts) => shadowGet(k, origGetMessage || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'message' }),
        setvar: (k, v, opts) => shadowSet(k, v, opts),
        setLocalVar: (k, v, opts) => shadowSet(k, v, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'local' }),
        setGlobalVar: (k, v, opts) => shadowSet(k, v, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'global' }),
        setMessageVar: (k, v, opts) => shadowSet(k, v, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'message' }),
        delvar: (k, _idx, opts) => shadowDel(k, opts),
        delLocalVar: (k, opts) => shadowDel(k, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'local' }),
        delGlobalVar: (k, opts) => shadowDel(k, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'global' }),
        delMessageVar: (k, opts) => shadowDel(k, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'message' }),
        define: (name, value) => {
            const key = String(name ?? '').trim();
            if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
            const prev = defines[key];
            defines[key] = value;
            safeEnv[key] = value;
            return prev;
        },
        incvar: (k, v = 1, opts) => shadowInc(k, v, origGetvar, opts),
        incLocalVar: (k, v = 1, opts) => shadowInc(k, v, origGetLocal || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'local' }),
        incGlobalVar: (k, v = 1, opts) => shadowInc(k, v, origGetGlobal || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'global' }),
        incMessageVar: (k, v = 1, opts) => shadowInc(k, v, origGetMessage || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'message' }),
        decvar: (k, v = 1, opts) => shadowInc(k, -(Number(v) || 0), origGetvar, opts),
        decLocalVar: (k, v = 1, opts) => shadowInc(k, -(Number(v) || 0), origGetLocal || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'local' }),
        decGlobalVar: (k, v = 1, opts) => shadowInc(k, -(Number(v) || 0), origGetGlobal || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'global' }),
        decMessageVar: (k, v = 1, opts) => shadowInc(k, -(Number(v) || 0), origGetMessage || origGetvar, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'message' }),
        insvar: (k, v, _idx, opts) => shadowSet(k, v, opts),
        insertLocalVar: (k, v, opts) => shadowSet(k, v, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'local' }),
        insertGlobalVar: (k, v, opts) => shadowSet(k, v, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'global' }),
        insertMessageVar: (k, v, opts) => shadowSet(k, v, { ...(typeof opts === 'object' && opts ? opts : {}), scope: 'message' }),
        patchVariables: safeNoop,
        setVariableSchema: safeNoop,
        injectPrompt: safeNoop,
        activateWorldInfo: safeNoop,
        activewi: safeNoop,
        activateWorldInfoByKeywords: safeNoop,
        activateRegex: safeNoop,
        // Neutralize .bind(context) helpers that would execute against the unshadowed host context
        getwi: safeAsyncEmpty,
        getWorldInfo: safeAsyncEmpty,
        getchr: safeAsyncEmpty,
        getchar: safeAsyncEmpty,
        getChara: safeAsyncEmpty,
        getprp: safeAsyncEmpty,
        getpreset: safeAsyncEmpty,
        getPresetPrompt: safeAsyncEmpty,
        evalTemplate: origEvalTemplate
            ? async (tpl, subEnv) => origEvalTemplate(tpl, subEnv ? createShadowEjsEnv(subEnv, shadow, defines) : safeEnv)
            : safeAsyncEmpty,
        execute: safeAsyncEmpty,
    });
    return safeEnv;
}

export function cleanEntryContent(raw, { stripUncompiledEjs = false } = {}) {
    let out = String(raw ?? '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '');
    if (stripUncompiledEjs) {
        out = out.replace(/<%[\s\S]*?%>/g, '');
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function getEjsTemplateApi(globalObj = globalThis) {
    try {
        const api = globalObj?.EjsTemplate;
        if (api && typeof api.prepareContext === 'function' && typeof api.evalTemplate === 'function') {
            return api;
        }
    } catch {
        // Ignore unavailable globalThis
    }
    return null;
}

export async function renderWorldbookEntryEjs(text, entry, ctx, {
    renderEjs = true,
    ejsApi = null,
    sharedShadow = null,
    sharedDefines = null,
    contextEnd = -1,
    isPrivate = false,
} = {}) {
    const raw = String(text ?? '');
    if (!raw || !renderEjs) {
        return { text: raw, compiled: false, skippedMutatingEjs: false, failed: false };
    }

    let out = raw;
    if (ctx && typeof ctx.substituteParams === 'function') {
        try {
            out = ctx.substituteParams(out);
        } catch {
            out = raw;
        }
    }

    if (!EJS_TAG_RE.test(out)) {
        return { text: out, compiled: false, skippedMutatingEjs: false, failed: false };
    }

    const api = ejsApi || getEjsTemplateApi();
    if (!api) {
        return { text: out, compiled: false, skippedMutatingEjs: false, failed: false };
    }

    try {
        // Exported globalThis.EjsTemplate.prepareContext signature is (context = {}, end = -1).
        const env = await api.prepareContext({ world_info: entry }, contextEnd);
        const safeEnv = createShadowEjsEnv(env, sharedShadow, sharedDefines);
        const codeToEval = isPrivate
            ? (/\bawait\b/.test(out) ? `<% await (async ()=>{%>${out}<%})(); %>` : `<% (()=>{%>${out}<%})(); %>`)
            : out;
        const rendered = await api.evalTemplate(codeToEval, safeEnv);
        if (typeof rendered === 'string') {
            return { text: rendered, compiled: true, skippedMutatingEjs: false, failed: false };
        }
        return { text: out, compiled: false, skippedMutatingEjs: false, failed: true };
    } catch (err) {
        console.warn('[ST-GM-Director] EJS render failed for entry:', entry?.comment || entry?.uid, err);
        return { text: out, compiled: false, skippedMutatingEjs: false, failed: true };
    }
}

function matchSingleKeyword(rawKey, haystack, caseSensitive) {
    const k = String(rawKey ?? '').trim();
    if (!k) return false;
    if (k.length >= 3 && k.startsWith('/')) {
        const lastSlash = k.lastIndexOf('/');
        if (lastSlash > 1) {
            const pattern = k.slice(1, lastSlash);
            const rawFlags = k.slice(lastSlash + 1);
            if (/^[gimsuy]*$/.test(rawFlags)) {
                try {
                    const flags = rawFlags.replace(/g/g, '') + (!caseSensitive && !rawFlags.includes('i') ? 'i' : '');
                    const re = new RegExp(pattern, flags);
                    return re.test(haystack);
                } catch {
                    // Fall through to literal match
                }
            }
        }
    }
    const needle = caseSensitive ? k : k.toLowerCase();
    return Boolean(needle && haystack.includes(needle));
}

export function matchEntryKeywords(entry, scanTextLower, scanTextRaw) {
    const primaryKeys = normalizeKeywords(entry?.key);
    if (primaryKeys.length === 0) return false;
    const caseSensitive = Boolean(entry?.caseSensitive);
    const haystack = caseSensitive ? scanTextRaw : scanTextLower;

    const primaryMatched = primaryKeys.some(k => matchSingleKeyword(k, haystack, caseSensitive));
    if (!primaryMatched) return false;

    const secondaryKeys = normalizeKeywords(entry?.keysecondary);
    if (entry?.selective && secondaryKeys.length > 0) {
        const logic = Number(entry?.selectiveLogic) || 0;
        const hits = secondaryKeys.map(k => matchSingleKeyword(k, haystack, caseSensitive));
        if (logic === 0) return hits.some(Boolean);
        if (logic === 1) return !hits.every(Boolean);
        if (logic === 2) return !hits.some(Boolean);
        if (logic === 3) return hits.every(Boolean);
    }
    return true;
}

export function selectCharacterWorldbookEntries({
    books = [],
    scanText = '',
    budgetChars = DEFAULT_WORLD_INFO_BUDGET_CHARS,
    skipMvuUpdateEntries = true,
    stripUncompiledEjs = false,
} = {}) {
    const maxChars = Math.max(0, Math.floor(Number(budgetChars) || 0));
    const scanRaw = String(scanText ?? '');
    const scanLower = scanRaw.toLowerCase();

    const blueCandidates = [];
    const greenCandidates = [];
    let skippedDisabled = 0;
    let skippedMvu = 0;
    let skippedDynamic = 0;
    let skippedDecorator = 0;
    let skippedCode = 0;

    for (const book of books) {
        const entriesObj = book?.data?.entries;
        if (!entriesObj || typeof entriesObj !== 'object') continue;
        const entriesList = Array.isArray(entriesObj) ? entriesObj : Object.values(entriesObj);
        for (const entry of entriesList) {
            if (!entry || typeof entry !== 'object') continue;
            if (entry.disable === true) {
                skippedDisabled++;
                continue;
            }
            if (skipMvuUpdateEntries && isMvuUpdateEntry(entry)) {
                skippedMvu++;
                continue;
            }
            if (isRuntimeDynamicEntry(entry)) {
                skippedDynamic++;
                continue;
            }
            const parsedDec = parseWorldInfoDecorators(entry.content);
            if (isSpecialWorldInfoEntry(entry, parsedDec.decorators)
                || parsedDec.decorators.includes('@@dont_activate')
                || parsedDec.decorators.includes('@@dont_deactivate')) {
                skippedDecorator++;
                continue;
            }
            const entryForCheck = parsedDec.decorators.length > 0 ? { ...entry, content: parsedDec.cleanContent } : entry;
            if (isNonNarrativeCodeEntry(entryForCheck)) {
                skippedCode++;
                continue;
            }
            const clean = cleanEntryContent(parsedDec.cleanContent, { stripUncompiledEjs });
            if (!clean) {
                skippedCode++;
                continue;
            }
            const order = Number.isFinite(Number(entry.order)) ? Number(entry.order) : 100;
            const title = String(entry.comment || entry.name || '').trim();
            const isBlue = Boolean(entry.constant) || parsedDec.decorators.includes('@@activate');

            if (isBlue) {
                blueCandidates.push({ book: book.name, title, content: clean, order, light: 'blue', recursive: false, decorators: parsedDec.decorators, decoratorArgs: parsedDec.args, rawEntry: entry });
            } else if (matchEntryKeywords(entry, scanLower, scanRaw)) {
                greenCandidates.push({ book: book.name, title, content: clean, order, light: 'green', recursive: false, decorators: parsedDec.decorators, decoratorArgs: parsedDec.args, rawEntry: entry });
            }
        }
    }

    blueCandidates.sort((a, b) => b.order - a.order);
    greenCandidates.sort((a, b) => b.order - a.order);

    const picked = [];
    const seen = new Set();
    let blueCount = 0;
    let greenCount = 0;

    const makeBlock = item => {
        const header = item.title
            ? `[${item.light === 'blue' ? '蓝灯' : '绿灯'} · ${item.title}]`
            : `[${item.light === 'blue' ? '蓝灯' : '绿灯'}]`;
        return `${header}\n${item.content}`;
    };

    const sigOf = item => {
        const uidPart = item.rawEntry?.uid !== undefined ? `u${item.rawEntry.uid}` : item.title;
        return `${item.book || ''}::${uidPart}::${item.content.slice(0, 80)}`;
    };

    if (maxChars === 0) {
        for (const list of [blueCandidates, greenCandidates]) {
            for (const item of list) {
                const sig = sigOf(item);
                if (seen.has(sig)) continue;
                seen.add(sig);
                picked.push({ ...item, block: makeBlock(item) });
                if (item.light === 'blue') blueCount++;
                else greenCount++;
            }
        }
    } else {
        const greenReserve = greenCandidates.length > 0 ? Math.floor(maxChars * 0.45) : 0;
        const blueCap = maxChars - greenReserve;
        let usedBlue = 0;
        let usedGreen = 0;

        for (const item of blueCandidates) {
            const sig = sigOf(item);
            if (seen.has(sig)) continue;
            const block = makeBlock(item);
            if (usedBlue + block.length > blueCap) continue;
            seen.add(sig);
            picked.push({ ...item, block });
            usedBlue += block.length + 2;
            blueCount++;
        }

        const remainingForGreen = Math.max(0, maxChars - usedBlue);
        for (const item of greenCandidates) {
            const sig = sigOf(item);
            if (seen.has(sig)) continue;
            const block = makeBlock(item);
            if (usedGreen + block.length > remainingForGreen) continue;
            seen.add(sig);
            picked.push({ ...item, block });
            usedGreen += block.length + 2;
            greenCount++;
        }

        let totalUsed = usedBlue + usedGreen;
        for (const item of blueCandidates) {
            const sig = sigOf(item);
            if (seen.has(sig)) continue;
            const block = makeBlock(item);
            if (totalUsed + block.length > maxChars) continue;
            seen.add(sig);
            picked.push({ ...item, block });
            totalUsed += block.length + 2;
            blueCount++;
        }
    }

    const text = picked.map(p => p.block).join('\n\n').trim();
    return {
        text,
        pickedEntries: picked,
        blueCount,
        greenCount,
        skippedDisabled,
        skippedMvu,
        skippedDynamic,
        skippedDecorator,
        skippedCode,
        ejsCompiledCount: 0,
        ejsSkippedMutatingCount: 0,
        ejsFailedCount: 0,
        totalChars: text.length,
        topEntries: [],
    };
}

export function resolveBoundCharacterWorldbookNames(ctx, {
    worldInfoSettings = null,
    includeCharacterBound = true,
    extraWorldbookNames = [],
} = {}) {
    const names = [];
    const addName = n => {
        const clean = String(n ?? '').trim();
        if (clean && !names.includes(clean)) names.push(clean);
    };

    if (includeCharacterBound !== false) {
        const rawCid = ctx?.characterId;
        const charIdx = (rawCid === null || rawCid === undefined || rawCid === '' || typeof rawCid === 'boolean') ? -1 : Number(rawCid);
        const char = Array.isArray(ctx?.characters) && Number.isInteger(charIdx) && charIdx >= 0
            ? ctx.characters[charIdx]
            : null;
        if (char) {
            addName(char?.data?.extensions?.world);

            const charLore = worldInfoSettings?.charLore
                ?? ctx?.extensionSettings?.world_info?.charLore
                ?? ctx?.worldInfoSettings?.charLore
                ?? null;
            if (Array.isArray(charLore) && char.avatar) {
                const avatarFull = String(char.avatar).trim();
                const avatarBase = avatarFull.replace(/\.[^.]+$/, '');
                const charName = String(char.name || '').trim();
                for (const item of charLore) {
                    const itemName = String(item?.name || '').trim();
                    const matchesChar = itemName && (
                        itemName === avatarFull
                        || itemName === avatarBase
                        || (charName && itemName === charName)
                    );
                    if (matchesChar && Array.isArray(item.extraBooks)) {
                        for (const b of item.extraBooks) addName(b);
                    }
                }
            }
        }

        addName(ctx?.chatMetadata?.world_info);
    }

    if (Array.isArray(extraWorldbookNames)) {
        for (const b of extraWorldbookNames) addName(b);
    }
    return names;
}

export async function loadCharacterWorldbookBundle(ctx, {
    scanText = '',
    budgetChars = DEFAULT_WORLD_INFO_BUDGET_CHARS,
    renderEjs = true,
    skipMvuUpdateEntries = true,
    includeCharacterBound = true,
    extraWorldbookNames = [],
    loadWorldInfoFn = null,
    worldInfoSettings = null,
    ejsApi = null,
    contextEnd = -1,
} = {}) {
    let loader = loadWorldInfoFn;
    let resolvedWiSettings = worldInfoSettings;
    let resolvedWiRecursive = (typeof worldInfoSettings?.world_info_recursive === 'boolean')
        ? worldInfoSettings.world_info_recursive
        : (typeof worldInfoSettings?.recursive === 'boolean' ? worldInfoSettings.recursive : undefined);
    if (typeof loader !== 'function' || !resolvedWiSettings || resolvedWiRecursive === undefined) {
        try {
            const wiMod = await import('../../../../world-info.js');
            if (typeof loader !== 'function') loader = wiMod?.loadWorldInfo;
            if (!resolvedWiSettings) resolvedWiSettings = wiMod?.world_info || null;
            if (resolvedWiRecursive === undefined && typeof wiMod?.world_info_recursive === 'boolean') {
                resolvedWiRecursive = wiMod.world_info_recursive;
            }
        } catch {
            // Unavailable outside browser runtime or unsupported ST builds
        }
    }

    const bookNames = resolveBoundCharacterWorldbookNames(ctx, {
        worldInfoSettings: resolvedWiSettings,
        includeCharacterBound,
        extraWorldbookNames,
    });
    if (bookNames.length === 0 || typeof loader !== 'function') {
        return {
            bookNames,
            text: '',
            blueCount: 0,
            greenCount: 0,
            skippedDisabled: 0,
            skippedMvu: 0,
            skippedDynamic: 0,
            skippedDecorator: 0,
            skippedCode: 0,
            ejsCompiledCount: 0,
            ejsSkippedMutatingCount: 0,
            ejsFailedCount: 0,
            totalChars: 0,
            topEntries: [],
        };
    }

    const books = [];
    for (const name of bookNames) {
        try {
            const data = await loader(name);
            if (data) books.push({ name, data });
        } catch (err) {
            console.warn(`[ST-GM-Director] Failed loading worldbook "${name}":`, err);
        }
    }

    const selected = selectCharacterWorldbookEntries({
        books,
        scanText,
        budgetChars,
        skipMvuUpdateEntries,
        stripUncompiledEjs: false,
    });

    const api = renderEjs ? (ejsApi || getEjsTemplateApi()) : null;
    const sharedShadow = {
        local: new Map(),
        global: new Map(),
        message: new Map(),
        deleted: new Set(),
    };
    const sharedDefines = Object.create(null);

    if (renderEjs && api) {
        const preWarmEntries = [];
        for (const book of books) {
            const entriesObj = book?.data?.entries;
            if (!entriesObj || typeof entriesObj !== 'object') continue;
            const list = Array.isArray(entriesObj) ? entriesObj : Object.values(entriesObj);
            for (const entry of list) {
                if (!entry || entry.disable === true) continue;
                if ((skipMvuUpdateEntries && isMvuUpdateEntry(entry)) || isNonNarrativeCodeEntry(entry)) continue;
                const rawContent = String(entry.content ?? '');
                if (/@@generate_before\b/i.test(rawContent) && EJS_TAG_RE.test(rawContent)) {
                    preWarmEntries.push(entry);
                }
            }
        }
        preWarmEntries.sort((a, b) => (Number(b.order) || 100) - (Number(a.order) || 100));
        for (const entry of preWarmEntries) {
            const stripped = String(entry.content ?? '').replace(/^\s*@@[a-z_][a-z0-9_ -]*\r?\n?/gim, '');
            await renderWorldbookEntryEjs(stripped, entry, ctx, {
                renderEjs: true,
                ejsApi: api,
                sharedShadow,
                sharedDefines,
                contextEnd,
            });
        }
    }

    let ejsCompiledCount = 0;
    let ejsSkippedMutatingCount = 0;
    let ejsFailedCount = 0;
    let skippedDecoratorRuntime = 0;
    let skippedBudget = 0;
    let finalBlue = 0;
    let finalGreen = 0;
    const finalBlocks = [];
    const stableBlocks = [];
    const entrySizes = [];
    let hasNonDeterministicEjs = false;
    const emittedForRecursion = [];
    const pickedKeys = new Set();

    let finalChars = 0;
    const hasBudget = Number.isFinite(Number(budgetChars)) && Number(budgetChars) > 0;
    const budgetLimit = hasBudget ? Number(budgetChars) : Infinity;

    const processPickedItem = async (item, { enforceBudget = false } = {}) => {
        const keyId = `${item.book || ''}::${item.rawEntry?.uid ?? item.title}`;
        if (pickedKeys.has(keyId)) return;
        pickedKeys.add(keyId);
        const decs = Array.isArray(item.decorators) ? item.decorators : [];
        const decArgs = Array.isArray(item.decoratorArgs) ? item.decoratorArgs : [];
        if (renderEjs && api) {
            for (let di = 0; di < decs.length; di++) {
                if (decs[di] !== '@@if') continue;
                const expr = String(decArgs[di] ?? '').trim();
                if (!expr) continue;
                const condRes = await renderWorldbookEntryEjs(`<%- !!(${expr}) %>`, item.rawEntry, ctx, {
                    renderEjs: true,
                    ejsApi: api,
                    sharedShadow,
                    sharedDefines,
                    contextEnd,
                });
                if (condRes.failed) {
                    ejsFailedCount++;
                    continue;
                }
                if (condRes.compiled && String(condRes.text).trim() === 'false') {
                    skippedDecoratorRuntime++;
                    return;
                }
            }
        }
        let bodyText = item.content;
        const hadEjs = EJS_TAG_RE.test(bodyText);
        const isNonDeterministicEjs = Boolean(renderEjs && hadEjs && NON_DETERMINISTIC_EJS_RE.test(bodyText));
        if (renderEjs && hadEjs) {
            if (!api) {
                ejsFailedCount++;
                return;
            }
            const res = await renderWorldbookEntryEjs(bodyText, item.rawEntry, ctx, {
                renderEjs,
                ejsApi: api,
                sharedShadow,
                sharedDefines,
                contextEnd,
                isPrivate: decs.includes('@@private'),
            });
            if (res.compiled) ejsCompiledCount++;
            if (res.skippedMutatingEjs) {
                ejsSkippedMutatingCount++;
                return;
            }
            if (res.failed || !res.compiled) {
                ejsFailedCount++;
                return;
            }
            bodyText = res.text;
        }
        const header = item.title
            ? `[${item.light === 'blue' ? '蓝灯' : '绿灯'} · ${item.title}]`
            : `[${item.light === 'blue' ? '蓝灯' : '绿灯'}]`;
        if (isNonDeterministicEjs) {
            hasNonDeterministicEjs = true;
            stableBlocks.push(`${header}\n[ejs_template:${keyId}]\n${item.content}`);
        }
        const cleaned = cleanEntryContent(bodyText, { stripUncompiledEjs: !api });
        if (!cleaned) return;
        if (hadEjs && !EJS_TAG_RE.test(cleaned)) {
            const postCodeMarkers = (cleaned.match(/function\s*\(|const\s+[a-z_$][\w$]*\s*=|let\s+[a-z_$][\w$]*\s*=|var\s+[a-z_$][\w$]*\s*=|document\.|window\.|addEventListener/gi) || []).length;
            if (postCodeMarkers >= 6 && cleaned.length > 800) return;
        }
        const block = `${header}\n${cleaned}`;
        if (enforceBudget && hasBudget && finalChars + block.length > budgetLimit) {
            skippedBudget++;
            return;
        }
        if (!item.rawEntry?.preventRecursion) {
            emittedForRecursion.push(cleaned);
        }
        finalBlocks.push(block);
        entrySizes.push({ title: item.title || keyId, light: item.light, recursive: Boolean(item.recursive), chars: block.length });
        if (!isNonDeterministicEjs) {
            stableBlocks.push(block);
        }
        finalChars += block.length + 2;
        if (item.light === 'blue') finalBlue++;
        else finalGreen++;
    };

    for (const item of selected.pickedEntries) {
        await processPickedItem(item);
    }

    const allowRecursion = resolvedWiRecursive !== false;
    if (allowRecursion && emittedForRecursion.length > 0) {
        const recRaw = emittedForRecursion.join('\n');
        const recLower = recRaw.toLowerCase();
        const recCandidates = [];
        for (const book of books) {
            const entriesObj = book?.data?.entries;
            if (!entriesObj || typeof entriesObj !== 'object') continue;
            const list = Array.isArray(entriesObj) ? entriesObj : Object.values(entriesObj);
            for (const entry of list) {
                if (!entry || typeof entry !== 'object' || entry.disable === true || entry.constant) continue;
                if (entry.excludeRecursion === true) continue;
                if ((skipMvuUpdateEntries && isMvuUpdateEntry(entry)) || isRuntimeDynamicEntry(entry)) continue;
                const parsedDec = parseWorldInfoDecorators(entry.content);
                if (isSpecialWorldInfoEntry(entry, parsedDec.decorators)
                    || parsedDec.decorators.includes('@@dont_activate')
                    || parsedDec.decorators.includes('@@dont_deactivate')) continue;
                const entryForCheck = parsedDec.decorators.length > 0 ? { ...entry, content: parsedDec.cleanContent } : entry;
                if (isNonNarrativeCodeEntry(entryForCheck)) continue;
                const keyId = `${book.name || ''}::${entry.uid ?? String(entry.comment || entry.name || '').trim()}`;
                if (pickedKeys.has(keyId)) continue;
                if (!matchEntryKeywords(entry, recLower, recRaw)) continue;
                const clean = cleanEntryContent(parsedDec.cleanContent, { stripUncompiledEjs: false });
                if (!clean) continue;
                recCandidates.push({
                    book: book.name,
                    title: String(entry.comment || entry.name || '').trim(),
                    content: clean,
                    order: Number.isFinite(Number(entry.order)) ? Number(entry.order) : 100,
                    light: 'green',
                    recursive: true,
                    decorators: parsedDec.decorators,
                    decoratorArgs: parsedDec.args,
                    rawEntry: entry,
                });
            }
        }
        recCandidates.sort((a, b) => b.order - a.order);
        for (const item of recCandidates) {
            await processPickedItem(item, { enforceBudget: true });
        }
    }

    const text = finalBlocks.join('\n\n').trim();
    const stableText = hasNonDeterministicEjs ? stableBlocks.join('\n\n').trim() : text;
    const topEntries = entrySizes.sort((a, b) => b.chars - a.chars).slice(0, 15);
    return {
        bookNames,
        text,
        stableText,
        hasNonDeterministicEjs,
        blueCount: finalBlue,
        greenCount: finalGreen,
        skippedDisabled: selected.skippedDisabled,
        skippedMvu: selected.skippedMvu,
        skippedDynamic: selected.skippedDynamic,
        skippedDecorator: selected.skippedDecorator + skippedDecoratorRuntime,
        skippedCode: selected.skippedCode + ejsSkippedMutatingCount,
        skippedBudget,
        ejsCompiledCount,
        ejsSkippedMutatingCount,
        ejsFailedCount,
        totalChars: text.length,
        topEntries,
    };
}
