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
const EJS_TAG_RE = /<%[\s\S]*?%>/;
const EJS_MUTATION_RE = /\b(?:setvar|setLocalVar|setGlobalVar|addvar|addGlobalVar|delvar|insertOrAssignVariables|assignVariables|replaceMvuData|_\.set|_\.assign|_\.unset)\s*\(/i;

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

export function isNonNarrativeCodeEntry(entry) {
    const content = String(entry?.content ?? '').trim();
    if (!content) return true;
    const comment = String(entry?.comment ?? '');
    if (/^\s*<style\b[\s\S]*<\/style>\s*$/i.test(content)) return true;
    if (/^\s*<script\b[\s\S]*<\/script>\s*$/i.test(content)) return true;
    if (/(?:\[变量\].*(?:公共函数|修改日志)|状态栏代码|样式表|前端脚本)/i.test(comment)) return true;

    const nonEjs = content.replace(/<%[\s\S]*?%>/g, '').trim();
    if (EJS_TAG_RE.test(content)) return false;

    const codeMarkers = (nonEjs.match(/function\s*\(|const\s+[a-z_$][\w$]*\s*=|let\s+[a-z_$][\w$]*\s*=|var\s+[a-z_$][\w$]*\s*=|document\.|window\.|addEventListener/gi) || []).length;
    if (codeMarkers >= 6 && nonEjs.length > 800) return true;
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
    const pickBucket = opts => {
        const scope = typeof opts === 'string'
            ? opts
            : (typeof opts === 'object' && opts ? String(opts.scope || 'message') : 'message');
        if (scope === 'local') return shadow.local;
        if (scope === 'global') return shadow.global;
        return shadow.message;
    };
    const shadowGet = (key, fallbackFn, opts) => {
        const k = String(key ?? '');
        if (!k) return typeof fallbackFn === 'function' ? fallbackFn(key, opts) : undefined;
        const bucket = pickBucket(opts);
        if (bucket.has(k)) return bucket.get(k);
        if (shadow.local.has(k)) return shadow.local.get(k);
        if (shadow.message.has(k)) return shadow.message.get(k);
        if (shadow.global.has(k)) return shadow.global.get(k);
        if (shadow.deleted.has(k)) {
            return (typeof opts === 'object' && opts && 'defaults' in opts) ? opts.defaults : undefined;
        }
        return typeof fallbackFn === 'function' ? fallbackFn.call(baseEnv, key, opts) : undefined;
    };
    const shadowSet = (key, value, opts) => {
        const k = String(key ?? '');
        if (!k) return value;
        const bucket = pickBucket(opts);
        shadow.deleted.delete(k);
        bucket.set(k, value);
        return value;
    };
    const shadowDel = (key, opts) => {
        const k = String(key ?? '');
        if (!k) return undefined;
        const bucket = pickBucket(opts);
        const prev = bucket.get(k);
        bucket.delete(k);
        shadow.deleted.add(k);
        return prev;
    };

    const origGetvar = typeof baseEnv.getvar === 'function' ? baseEnv.getvar : null;
    const origGetLocal = typeof baseEnv.getLocalVar === 'function' ? baseEnv.getLocalVar : null;
    const origGetGlobal = typeof baseEnv.getGlobalVar === 'function' ? baseEnv.getGlobalVar : null;
    const origGetMessage = typeof baseEnv.getMessageVar === 'function' ? baseEnv.getMessageVar : null;

    const safeEnv = Object.assign(Object.create(Object.getPrototypeOf(baseEnv)), baseEnv, defines, {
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
        define: (name, value) => {
            const key = String(name ?? '').trim();
            if (!key) return undefined;
            const prev = defines[key];
            defines[key] = value;
            safeEnv[key] = value;
            return prev;
        },
        incvar: (k, v = 1, opts) => {
            const cur = Number(shadowGet(k, origGetvar, opts)) || 0;
            return shadowSet(k, cur + (Number(v) || 0), opts);
        },
        decvar: (k, v = 1, opts) => {
            const cur = Number(shadowGet(k, origGetvar, opts)) || 0;
            return shadowSet(k, cur - (Number(v) || 0), opts);
        },
        insvar: (k, v, _idx, opts) => shadowSet(k, v, opts),
        patchVariables: () => undefined,
        setVariableSchema: () => undefined,
        execute: async () => '',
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
        const env = await api.prepareContext({ world_info: entry });
        const safeEnv = createShadowEjsEnv(env, sharedShadow, sharedDefines);
        const rendered = await api.evalTemplate(out, safeEnv);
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
            if (isNonNarrativeCodeEntry(entry)) {
                skippedCode++;
                continue;
            }
            const clean = cleanEntryContent(entry.content, { stripUncompiledEjs });
            if (!clean) {
                skippedCode++;
                continue;
            }
            const order = Number.isFinite(Number(entry.order)) ? Number(entry.order) : 100;
            const title = String(entry.comment || entry.name || '').trim();
            const isBlue = Boolean(entry.constant);

            if (isBlue) {
                blueCandidates.push({ book: book.name, title, content: clean, order, light: 'blue', rawEntry: entry });
            } else if (matchEntryKeywords(entry, scanLower, scanRaw)) {
                greenCandidates.push({ book: book.name, title, content: clean, order, light: 'green', rawEntry: entry });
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
        skippedCode,
        ejsCompiledCount: 0,
        ejsSkippedMutatingCount: 0,
        ejsFailedCount: 0,
        totalChars: text.length,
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
} = {}) {
    let loader = loadWorldInfoFn;
    let resolvedWiSettings = worldInfoSettings;
    if (typeof loader !== 'function' || !resolvedWiSettings) {
        try {
            const wiMod = await import('../../../../world-info.js');
            if (typeof loader !== 'function') loader = wiMod?.loadWorldInfo;
            if (!resolvedWiSettings) resolvedWiSettings = wiMod?.world_info || null;
        } catch {
            // Unavailable in headless tests or unsupported ST builds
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
            skippedCode: 0,
            ejsCompiledCount: 0,
            ejsSkippedMutatingCount: 0,
            ejsFailedCount: 0,
            totalChars: 0,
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
            });
        }
    }

    let ejsCompiledCount = 0;
    let ejsSkippedMutatingCount = 0;
    let ejsFailedCount = 0;
    let finalBlue = 0;
    let finalGreen = 0;
    const finalBlocks = [];
    const emittedForRecursion = [];
    const pickedKeys = new Set();

    const processPickedItem = async (item) => {
        const keyId = `${item.book || ''}::${item.rawEntry?.uid ?? item.title}`;
        if (pickedKeys.has(keyId)) return;
        pickedKeys.add(keyId);
        let bodyText = item.content;
        const hadEjs = EJS_TAG_RE.test(bodyText);
        if (renderEjs && hadEjs) {
            const res = await renderWorldbookEntryEjs(bodyText, item.rawEntry, ctx, {
                renderEjs,
                ejsApi: api,
                sharedShadow,
                sharedDefines,
            });
            if (res.compiled) ejsCompiledCount++;
            if (res.skippedMutatingEjs) {
                ejsSkippedMutatingCount++;
                return;
            }
            if (res.failed) ejsFailedCount++;
            bodyText = res.text;
        }
        const cleaned = cleanEntryContent(bodyText, { stripUncompiledEjs: !api });
        if (!cleaned) return;
        if (hadEjs && !EJS_TAG_RE.test(cleaned)) {
            const postCodeMarkers = (cleaned.match(/function\s*\(|const\s+[a-z_$][\w$]*\s*=|let\s+[a-z_$][\w$]*\s*=|document\.|window\.|addEventListener/gi) || []).length;
            if (postCodeMarkers >= 6 && cleaned.length > 800) return;
        }
        if (!item.rawEntry?.preventRecursion) {
            emittedForRecursion.push(cleaned);
        }
        const header = item.title
            ? `[${item.light === 'blue' ? '蓝灯' : '绿灯'} · ${item.title}]`
            : `[${item.light === 'blue' ? '蓝灯' : '绿灯'}]`;
        finalBlocks.push(`${header}\n${cleaned}`);
        if (item.light === 'blue') finalBlue++;
        else finalGreen++;
    };

    for (const item of selected.pickedEntries) {
        await processPickedItem(item);
    }

    if (emittedForRecursion.length > 0) {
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
                if ((skipMvuUpdateEntries && isMvuUpdateEntry(entry)) || isNonNarrativeCodeEntry(entry)) continue;
                const keyId = `${book.name || ''}::${entry.uid ?? String(entry.comment || entry.name || '').trim()}`;
                if (pickedKeys.has(keyId)) continue;
                if (!matchEntryKeywords(entry, recLower, recRaw)) continue;
                const clean = cleanEntryContent(entry.content, { stripUncompiledEjs: false });
                if (!clean) continue;
                recCandidates.push({
                    book: book.name,
                    title: String(entry.comment || entry.name || '').trim(),
                    content: clean,
                    order: Number.isFinite(Number(entry.order)) ? Number(entry.order) : 100,
                    light: 'green',
                    rawEntry: entry,
                });
            }
        }
        recCandidates.sort((a, b) => b.order - a.order);
        for (const item of recCandidates) {
            await processPickedItem(item);
        }
    }

    const text = finalBlocks.join('\n\n').trim();
    return {
        bookNames,
        text,
        blueCount: finalBlue,
        greenCount: finalGreen,
        skippedDisabled: selected.skippedDisabled,
        skippedMvu: selected.skippedMvu,
        skippedCode: selected.skippedCode + ejsSkippedMutatingCount,
        ejsCompiledCount,
        ejsSkippedMutatingCount,
        ejsFailedCount,
        totalChars: text.length,
    };
}
