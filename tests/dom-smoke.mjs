/**
 * Zero-dependency real-DOM smoke & runtime integration test for ST-GM-Director (Public).
 *
 * Mounts the REAL `index.js` + `src/` inside a temporary SillyTavern-like folder layout
 * so relative host imports (`../../../extensions.js`, `../../../../script.js`) resolve
 * naturally without modifying any production source file.
 *
 * Exercises initExtension(), mountFloatingModal(), mountStickyNote(), mountFloatingOrb(),
 * and clicks through every core control (catches TDZ crashes, dead listeners, bad selectors,
 * cross-chat debounce leaks, model-picker wiring, temperature=0, import hardening, etc.).
 *
 * Run with: node tests/dom-smoke.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function decodeEntities(str) {
    return String(str ?? '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
}

function camelKey(attr) {
    return attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function matchesSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    let rem = sel.trim();
    if (!rem) return false;
    // Attribute selectors
    const attrRe = /\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
    let m;
    while ((m = attrRe.exec(rem)) !== null) {
        const name = m[1];
        const expected = m[2] ?? m[3] ?? m[4];
        if (!el.hasAttribute(name)) return false;
        if (expected !== undefined && el.getAttribute(name) !== expected) return false;
    }
    rem = rem.replace(attrRe, '');
    // IDs
    const idRe = /#([a-zA-Z0-9_-]+)/g;
    while ((m = idRe.exec(rem)) !== null) {
        if (el.id !== m[1]) return false;
    }
    rem = rem.replace(idRe, '');
    // Classes
    const clsRe = /\.([a-zA-Z0-9_-]+)/g;
    while ((m = clsRe.exec(rem)) !== null) {
        if (!el.classList.contains(m[1])) return false;
    }
    rem = rem.replace(clsRe, '').trim();
    // Tag
    if (rem && rem !== '*' && el.tagName.toLowerCase() !== rem.toLowerCase()) return false;
    return true;
}

function matchesSelector(el, selector) {
    return String(selector).split(',').some(branch => {
        const parts = branch.trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) return false;
        let cur = el;
        if (!matchesSimple(cur, parts[parts.length - 1])) return false;
        for (let i = parts.length - 2; i >= 0; i--) {
            let p = cur.parentNode;
            while (p && p.nodeType === 1 && !matchesSimple(p, parts[i])) p = p.parentNode;
            if (!p || p.nodeType !== 1) return false;
            cur = p;
        }
        return true;
    });
}

class MiniClassList {
    constructor(el) { this._el = el; }
    _set() {
        return new Set(String(this._el._attrs.get('class') || '').split(/\s+/).filter(Boolean));
    }
    _save(set) {
        this._el._attrs.set('class', [...set].join(' '));
    }
    add(...names) { const s = this._set(); for (const n of names) if (n) s.add(n); this._save(s); }
    remove(...names) { const s = this._set(); for (const n of names) s.delete(n); this._save(s); }
    contains(name) { return this._set().has(name); }
    toggle(name, force) {
        const s = this._set();
        const shouldHave = force !== undefined ? Boolean(force) : !s.has(name);
        if (shouldHave) s.add(name); else s.delete(name);
        this._save(s);
        return shouldHave;
    }
}

class MiniNode {
    constructor(nodeType, doc) {
        this.nodeType = nodeType;
        this.ownerDocument = doc;
        this.parentNode = null;
        this.childNodes = [];
    }
    appendChild(child) {
        if (!child) return child;
        if (child.parentNode) child.remove();
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
    }
    remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.childNodes.indexOf(this);
        if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
        this.parentNode = null;
    }
    get textContent() {
        if (this.nodeType === 3) return this._text;
        return this.childNodes.map(c => c.textContent).join('');
    }
    set textContent(v) {
        if (this.nodeType === 3) { this._text = String(v ?? ''); return; }
        this.childNodes = [];
        if (v !== '' && v !== null && v !== undefined) {
            const t = new MiniNode(3, this.ownerDocument);
            t._text = String(v);
            this.appendChild(t);
        }
    }
}

function parseHtmlInto(parent, html) {
    const doc = parent.ownerDocument;
    const stack = [parent];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>/"'=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
        const cur = stack[stack.length - 1];
        if (m[0].startsWith('<!--')) continue;
        if (m[1]) {
            const closeTag = m[1].toLowerCase();
            for (let i = stack.length - 1; i > 0; i--) {
                if (stack[i].tagName.toLowerCase() === closeTag) {
                    stack.length = i;
                    break;
                }
            }
            continue;
        }
        if (m[2]) {
            const tag = m[2].toLowerCase();
            const el = doc.createElement(tag);
            const attrStr = m[3] || '';
            const aRe = /([a-zA-Z0-9_:@.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
            let am;
            while ((am = aRe.exec(attrStr)) !== null) {
                const name = am[1].toLowerCase();
                const val = decodeEntities(am[2] ?? am[3] ?? am[4] ?? '');
                el.setAttribute(name, val);
            }
            cur.appendChild(el);
            if (!m[4] && !VOID_TAGS.has(tag)) stack.push(el);
            continue;
        }
        if (m[5]) {
            const t = new MiniNode(3, doc);
            t._text = decodeEntities(m[5]);
            cur.appendChild(t);
        }
    }
}

class MiniElement extends MiniNode {
    constructor(tagName, doc) {
        super(1, doc);
        this.tagName = String(tagName).toUpperCase();
        this._attrs = new Map();
        this._listeners = new Map();
        this.classList = new MiniClassList(this);
        this.style = {
            setProperty(k, v) { this[k] = v; },
            getPropertyValue(k) { return this[k] || ''; },
            removeProperty(k) { delete this[k]; },
        };
        this._value = undefined;
        this._checked = undefined;
        this._files = [];
        this.scrollTop = 0;
        this.scrollHeight = 1000;
        this.dataset = new Proxy({}, {
            get: (_, prop) => {
                const kebab = String(prop).replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);
                return this._attrs.get(`data-${kebab}`);
            },
            set: (_, prop, val) => {
                const kebab = String(prop).replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);
                this._attrs.set(`data-${kebab}`, String(val));
                return true;
            },
        });
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get className() { return this._attrs.get('class') || ''; }
    set className(v) { this._attrs.set('class', String(v ?? '')); }
    get value() {
        if (this._value !== undefined) return this._value;
        if (this.tagName === 'SELECT') {
            const opts = this.querySelectorAll('option');
            const sel = opts.find(o => o.hasAttribute('selected')) || opts[0];
            return sel ? (sel._attrs.get('value') ?? sel.textContent) : '';
        }
        return this._attrs.get('value') ?? '';
    }
    set value(v) { this._value = String(v ?? ''); this._attrs.set('value', this._value); }
    get checked() { return this._checked !== undefined ? this._checked : this._attrs.has('checked'); }
    set checked(v) { this._checked = Boolean(v); if (this._checked) this._attrs.set('checked', ''); else this._attrs.delete('checked'); }
    get files() { return this._files; }
    set files(v) { this._files = Array.isArray(v) ? v : []; }
    get options() { return this.querySelectorAll('option'); }
    get children() { return this.childNodes.filter(c => c.nodeType === 1); }
    get innerHTML() { return this.textContent; }
    set innerHTML(html) {
        if (this.tagName === 'SELECT') this._value = undefined;
        this.childNodes = [];
        if (html) parseHtmlInto(this, String(html));
    }
    hasAttribute(n) { return this._attrs.has(String(n).toLowerCase()); }
    getAttribute(n) { return this._attrs.get(String(n).toLowerCase()) ?? null; }
    setAttribute(n, v) {
        const k = String(n).toLowerCase();
        this._attrs.set(k, String(v ?? ''));
        if (k === 'value') this._value = String(v ?? '');
        if (k === 'checked') this._checked = true;
    }
    removeAttribute(n) {
        const k = String(n).toLowerCase();
        this._attrs.delete(k);
        if (k === 'checked') this._checked = false;
    }
    addEventListener(type, fn, opts) {
        if (typeof fn !== 'function') return;
        const arr = this._listeners.get(type) || [];
        const entry = { fn, once: Boolean(opts?.once) };
        arr.push(entry);
        this._listeners.set(type, arr);
        if (opts?.signal) {
            opts.signal.addEventListener('abort', () => {
                const list = this._listeners.get(type) || [];
                const idx = list.indexOf(entry);
                if (idx >= 0) list.splice(idx, 1);
            }, { once: true });
        }
    }
    dispatchEvent(evt) {
        const event = evt || { type: '' };
        if (!event.target) event.target = this;
        let stopped = false;
        event.stopPropagation = () => { stopped = true; };
        event.preventDefault = () => {};
        let cur = this;
        while (cur && cur.nodeType === 1) {
            const list = [...(cur._listeners.get(event.type) || [])];
            for (const entry of list) {
                if (entry.once) {
                    const orig = cur._listeners.get(event.type);
                    const i = orig.indexOf(entry);
                    if (i >= 0) orig.splice(i, 1);
                }
                entry.fn.call(cur, event);
            }
            if (stopped || !event.bubbles) break;
            cur = cur.parentNode;
        }
        return true;
    }
    click() {
        if (this.tagName === 'INPUT' && this.getAttribute('type') === 'checkbox') {
            this.checked = !this.checked;
            this.dispatchEvent({ type: 'change', bubbles: true, target: this });
        }
        this.dispatchEvent({ type: 'click', bubbles: true, target: this });
    }
    focus() {}
    scrollTo() {}
    setPointerCapture() {}
    releasePointerCapture() {}
    getBoundingClientRect() { return { left: 20, top: 20, right: 80, bottom: 80, width: 60, height: 60 }; }
    closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
            if (matchesSelector(cur, sel)) return cur;
            cur = cur.parentNode;
        }
        return null;
    }
    querySelectorAll(sel) {
        const out = [];
        const walk = node => {
            for (const c of node.childNodes) {
                if (c.nodeType === 1) {
                    if (matchesSelector(c, sel)) out.push(c);
                    walk(c);
                }
            }
        };
        walk(this);
        return out;
    }
    querySelector(sel) {
        if (/^#[\w-]+$/.test(sel)) {
            const id = sel.slice(1);
            const find = node => {
                for (const child of node.childNodes) {
                    if (child.nodeType !== 1) continue;
                    if (child.id === id) return child;
                    const nested = find(child);
                    if (nested) return nested;
                }
                return null;
            };
            return find(this);
        }
        return this.querySelectorAll(sel)[0] || null;
    }
}

class MiniDocument {
    constructor() {
        this.nodeType = 9;
        this.readyState = 'complete';
        this._listeners = new Map();
        this.documentElement = new MiniElement('html', this);
        this.head = new MiniElement('head', this);
        this.body = new MiniElement('body', this);
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
    }
    createElement(tag) { return new MiniElement(tag, this); }
    createTextNode(text) { const n = new MiniNode(3, this); n._text = String(text ?? ''); return n; }
    getElementById(id) { return this.documentElement.querySelector(`#${id}`); }
    querySelector(sel) { return this.documentElement.querySelector(sel); }
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); }
    addEventListener(type, fn, opts) {
        const arr = this._listeners.get(type) || [];
        arr.push({ fn, once: Boolean(opts?.once) });
        this._listeners.set(type, arr);
    }
    dispatchEvent(evt) {
        const list = [...(this._listeners.get(evt.type) || [])];
        for (const entry of list) entry.fn(evt);
    }
}

function copyDirRecursive(src, dst) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, entry.name);
        const d = path.join(dst, entry.name);
        if (entry.isDirectory()) copyDirRecursive(s, d);
        else fs.copyFileSync(s, d);
    }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
    const timers = new Set();
    const nativeTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (...args) => {
        const handle = nativeTimeout(...args);
        timers.add(handle);
        return handle;
    };
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'st-gmdp-smoke-'));
    try {
        const extDir = path.join(tmpBase, 'public', 'scripts', 'extensions', 'third-party', 'ST-GM-Director');
        fs.mkdirSync(extDir, { recursive: true });
        fs.copyFileSync(path.join(ROOT, 'index.js'), path.join(extDir, 'index.js'));
        copyDirRecursive(path.join(ROOT, 'src'), path.join(extDir, 'src'));

        // Mock SillyTavern host modules at exact relative import paths
        const listeners = new Map();
        const eventSource = {
            on(name, fn) {
                const arr = listeners.get(name) || [];
                arr.push(fn);
                listeners.set(name, arr);
            },
            emit(name, ...args) {
                for (const fn of (listeners.get(name) || [])) fn(...args);
            },
        };
        const chatMetaA = {};
        const chatMetaB = {};
        let currentChatId = 'chat-A';
        const extensionSettings = {};
        const extensionPrompts = new Map();
        const ctx = {
            get chatId() { return currentChatId; },
            get chatMetadata() { return currentChatId === 'chat-A' ? chatMetaA : chatMetaB; },
            chat: [
                { is_user: false, mes: '开场白' },
                { is_user: true, mes: '继续' },
                { is_user: false, mes: '第一章正文足够长，用于验证真实 index.js DOM 集成与评分渲染。'.repeat(6) },
            ],
            characters: [{ name: '测试卡', avatar: 'test.png', description: '世界观' }],
            characterId: 0,
            name1: 'User',
            name2: 'Host',
            extensionSettings,
            eventSource,
            eventTypes: {
                MESSAGE_RECEIVED: 'MESSAGE_RECEIVED',
                GENERATION_STARTED: 'GENERATION_STARTED',
                CHAT_COMPLETION_SETTINGS_READY: 'CHAT_COMPLETION_SETTINGS_READY',
                GENERATION_STOPPED: 'GENERATION_STOPPED',
                CHAT_CHANGED: 'CHAT_CHANGED',
                MESSAGE_SWIPED: 'MESSAGE_SWIPED',
                MESSAGE_SWIPE_DELETED: 'MESSAGE_SWIPE_DELETED',
                MESSAGE_DELETED: 'MESSAGE_DELETED',
                MESSAGE_EDITED: 'MESSAGE_EDITED',
            },
            setExtensionPrompt(key, val, pos, depth, scan, role) {
                extensionPrompts.set(key, { val, pos, depth, scan, role });
            },
            saveSettingsDebounced() {},
            async saveMetadata() {},
            getRequestHeaders() { return { 'Content-Type': 'application/json' }; },
            substituteParams(s) { return s; },
        };
        globalThis.__mockStContext = ctx;
        globalThis.__mockEventSource = eventSource;
        globalThis.__setMockChatId = id => { currentChatId = id; };

        fs.writeFileSync(
            path.join(tmpBase, 'public', 'scripts', 'extensions.js'),
            'export function getContext() { return globalThis.__mockStContext; }\n',
            'utf8',
        );
        fs.writeFileSync(
            path.join(tmpBase, 'public', 'script.js'),
            'export const extension_prompt_types = { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 };\nexport const extension_prompt_roles = { SYSTEM: 0, USER: 1, ASSISTANT: 2 };\n',
            'utf8',
        );

        // Setup DOM + globals
        const doc = new MiniDocument();
        const extSettingsEl = doc.createElement('div'); extSettingsEl.id = 'extensions_settings2';
        const extMenuEl = doc.createElement('div'); extMenuEl.id = 'extensionsMenu';
        doc.body.appendChild(extSettingsEl);
        doc.body.appendChild(extMenuEl);

        const winListeners = new Map();
        const mockWin = {
            innerWidth: 390,
            innerHeight: 844,
            scrollX: 0,
            scrollY: 0,
            scrollTo() { throw new Error('scrollTo must not be called by plugin'); },
            addEventListener(type, fn, opts) {
                const arr = winListeners.get(type) || [];
                const entry = { fn };
                arr.push(entry);
                winListeners.set(type, arr);
                if (opts?.signal) {
                    opts.signal.addEventListener('abort', () => {
                        const i = arr.indexOf(entry);
                        if (i >= 0) arr.splice(i, 1);
                    }, { once: true });
                }
            },
            dispatchEvent(evt) {
                for (const e of [...(winListeners.get(evt.type) || [])]) e.fn(evt);
            },
        };
        globalThis.document = doc;
        globalThis.window = mockWin;
        globalThis.requestAnimationFrame = fn => fn();
        globalThis.URL = globalThis.URL || URL;
        let remoteUpdateChecks = 0;
        globalThis.fetch = async (url, init) => {
            if (String(url).includes('raw.githubusercontent.com/Est1sh/ST-GM-Director/main/manifest.json')) {
                remoteUpdateChecks++;
                return { ok: true, status: 200, async json() { return { version: '1.4.5' }; } };
            }
            if (String(url).includes('/status')) {
                return {
                    ok: true,
                    status: 200,
                    async text() {
                        return JSON.stringify({ data: [{ id: 'gpt-4.1' }, { id: 'gemini-2.5-pro' }] });
                    },
                    async json() {
                        return { data: [{ id: 'gpt-4.1' }, { id: 'gemini-2.5-pro' }] };
                    },
                };
            }
            if (String(url).includes('/generate')) {
                return {
                    ok: true,
                    status: 200,
                    headers: { get: () => 'application/json' },
                    async text() {
                        return JSON.stringify({ choices: [{ message: { content: 'OK' } }] });
                    },
                    async json() {
                        return { choices: [{ message: { content: 'OK' } }] };
                    },
                };
            }
            throw new Error(`Unexpected fetch: ${url} ${init?.method}`);
        };

        // Import REAL index.js!
        await import(pathToFileURL(path.join(extDir, 'index.js')).href);

        // Wait a tick for DOM/init
        assert.ok(globalThis.STGMDirectorPublicAPI, 'STGMDirectorPublicAPI was not mounted (initExtension crashed!)');
        assert.ok(doc.getElementById('st-gmdp-modal-backdrop'), 'modal backdrop missing');
        assert.ok(doc.getElementById('st-gmdp-sticky'), 'sticky note missing');
        assert.ok(doc.getElementById('st-gmd-pipeline'), 'round status panel missing');
        assert.ok(doc.getElementById('st-gmd-pipeline-a'), 'Stage A status missing');
        assert.ok(doc.getElementById('st-gmd-pipeline-b'), 'Stage B status missing');
        assert.ok(doc.getElementById('st-gmdp-orb-wrap'), 'floating orb missing');
        assert.ok(doc.getElementById('st-gmdp-menu-item'), 'extensions menu item missing');

        // 1. Open modal via API & click EVERY nav tab
        globalThis.STGMDirectorPublicAPI.openModal('overview');
        await new Promise(resolve => setTimeout(resolve, 0));
        const bd = doc.getElementById('st-gmdp-modal-backdrop');
        assert.equal(bd.classList.contains('is-hidden'), false, 'modal failed to open');
        assert.equal(remoteUpdateChecks, 1, 'opening the modal must force a fresh version check');
        doc.getElementById('st-gmdp-update-check-btn').click();
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.equal(remoteUpdateChecks, 2, 'manual version check must bypass the cached result');
        for (const tab of ['overview', 'guide', 'notes', 'presets', 'settings', 'spoiler']) {
            const btn = bd.querySelector(`.st-gmdp-nav-btn[data-tab="${tab}"]`);
            assert.ok(btn, `nav button missing for ${tab}`);
            btn.click();
            assert.equal(btn.classList.contains('is-active'), true, `nav button did not activate for ${tab}`);
            const pane = bd.querySelector(`.st-gmdp-pane[data-pane="${tab}"]`);
            assert.ok(pane?.classList.contains('is-active'), `pane did not activate for ${tab}`);
        }

        // 2. Sticky note toggle & Theme toggle
        const sticky = doc.getElementById('st-gmdp-sticky');
        assert.equal(sticky.classList.contains('is-hidden'), true);
        doc.getElementById('st-gmdp-open-sticky').click();
        assert.equal(sticky.classList.contains('is-hidden'), false, 'sticky note did not open');
        doc.getElementById('st-gmdp-theme-toggle').click();
        assert.equal(bd.classList.contains('st-gmdp-theme-light'), true, 'theme did not switch to light');
        doc.getElementById('st-gmdp-theme-toggle').click();
        assert.equal(bd.classList.contains('st-gmdp-theme-dark'), true, 'theme did not switch back to dark');

        // 3. Add profile, Pull models -> #st-gmdp-model-picker populates & selects, Test API succeeds
        doc.querySelector('.st-gmdp-nav-btn[data-tab="settings"]').click();
        const profSel = doc.getElementById('st-gmdp-prof-select');
        const initialProfCount = profSel.options.length;
        doc.getElementById('st-gmdp-prof-add').click();
        assert.equal(profSel.options.length, initialProfCount + 1, 'prof-add did not add a profile');

        const urlInput = doc.getElementById('st-gmdp-api-url');
        urlInput.value = 'https://mock.example.com';
        urlInput.dispatchEvent({ type: 'change', bubbles: true, target: urlInput });

        doc.getElementById('st-gmdp-pull-models').click();
        await sleep(30);
        const picker = doc.getElementById('st-gmdp-model-picker');
        assert.equal(picker.classList.contains('is-hidden'), false, 'model picker stayed hidden after pull');
        assert.ok(picker.options.some(o => o.value === 'gemini-2.5-pro'), 'model picker missing gemini-2.5-pro');
        picker.value = 'gemini-2.5-pro';
        picker.dispatchEvent({ type: 'change', bubbles: true, target: picker });
        assert.equal(doc.getElementById('st-gmdp-model').value, 'gemini-2.5-pro', 'selecting from model picker did not sync input');

        doc.getElementById('st-gmdp-test-api').click();
        await sleep(40);
        const toastTitle = doc.getElementById('st-gmdp-toast')?.querySelector('.st-gmdp-toast-title')?.textContent || '';
        assert.ok(toastTitle.includes('成功'), `expected test API success toast, got: ${toastTitle}`);

        // 4. temperature = 0 persists as 0 (not 0.7), defaults use 32000 & no quick-preset clutter
        const tempInput = doc.getElementById('st-gmdp-temp');
        tempInput.value = '0';
        tempInput.dispatchEvent({ type: 'change', bubbles: true, target: tempInput });
        assert.equal(extensionSettings.st_gm_director_public.temperature, 0, 'temperature=0 reverted to 0.7');
        assert.equal(doc.querySelector('[data-maxtok-preset]'), null, 'quick maxTokens preset clutter must be removed');
        assert.equal(doc.querySelector('[data-arch-maxtok-preset]'), null, 'Stage B quick maxTokens preset clutter must be removed');
        assert.equal(extensionSettings.st_gm_director_public.architectMaxTokens, 32000, 'default architectMaxTokens must be 32000');
        const enabledToggle = doc.getElementById('st-gmdp-enabled');
        assert.ok(enabledToggle && enabledToggle.getAttribute('role') === 'switch', 'prominent injection toggle missing');
        assert.equal(enabledToggle.getAttribute('aria-checked'), 'true');
        const autorunToggle = doc.getElementById('st-gmdp-autorun');
        const responseFormatSelect = doc.getElementById('st-gmdp-response-format');
        responseFormatSelect.value = 'json';
        responseFormatSelect.dispatchEvent({ type: 'change', bubbles: true, target: responseFormatSelect });
        assert.equal(extensionSettings.st_gm_director_public.responseFormat, 'json', 'JSON response mode did not persist');
        responseFormatSelect.value = 'json_object';
        responseFormatSelect.dispatchEvent({ type: 'change', bubbles: true, target: responseFormatSelect });
        assert.equal(extensionSettings.st_gm_director_public.responseFormat, 'json_object', 'JSON Object response mode did not persist');
        responseFormatSelect.value = 'xml';
        responseFormatSelect.dispatchEvent({ type: 'change', bubbles: true, target: responseFormatSelect });
        const directorInterval = doc.getElementById('st-gmdp-director-interval');
        directorInterval.value = '3';
        directorInterval.dispatchEvent({ type: 'change', bubbles: true, target: directorInterval });
        assert.equal(extensionSettings.st_gm_director_public.directorUpdateInterval, 3, 'director cadence did not persist');
        directorInterval.value = '1';
        directorInterval.dispatchEvent({ type: 'change', bubbles: true, target: directorInterval });
        const matchEditedToggle = doc.getElementById('st-gmdp-match-edited');
        assert.ok(matchEditedToggle && !matchEditedToggle.checked
            && extensionSettings.st_gm_director_public.matchEditedSnapshots === false,
            'edited-snapshot strict mode must default off');
        matchEditedToggle.click();
        assert.equal(extensionSettings.st_gm_director_public.matchEditedSnapshots, true, 'edited-snapshot strict mode did not enable');
        matchEditedToggle.click();
        assert.equal(extensionSettings.st_gm_director_public.matchEditedSnapshots, false, 'edited-snapshot strict mode did not disable');
        autorunToggle.click();
        assert.equal(extensionSettings.st_gm_director_public.autoRunAfterTurn, false);
        assert.equal(autorunToggle.getAttribute('aria-checked'), 'false');
        autorunToggle.click();
        enabledToggle.click();
        assert.equal(extensionSettings.st_gm_director_public.enabled, false);
        assert.equal(enabledToggle.getAttribute('aria-checked'), 'false');
        enabledToggle.click();
        assert.equal(extensionSettings.st_gm_director_public.enabled, true);
        const noteToggle = doc.getElementById('st-gmdp-note-enable');
        noteToggle.click();
        assert.equal(chatMetaA.st_gm_director_public?.readerNote?.enabled, true);
        noteToggle.click();
        assert.equal(chatMetaA.st_gm_director_public?.readerNote?.enabled, false);
        const archOnBtn = doc.getElementById('st-gmdp-arch-quick');
        assert.ok(archOnBtn, 'Stage B prominent toggle missing');
        archOnBtn.click();
        assert.equal(extensionSettings.st_gm_director_public.chapterArchitectEnabled, true);
        assert.equal(archOnBtn.getAttribute('aria-checked'), 'true');
        const regenAlwaysBtn = doc.querySelector('[data-arch-regen="always"]');
        assert.ok(regenAlwaysBtn, 'Stage B regen mode buttons missing');
        regenAlwaysBtn.click();
        assert.equal(extensionSettings.st_gm_director_public.architectRegenMode, 'always');

        const { edition } = await import(pathToFileURL(path.join(extDir, 'src', 'edition.js')).href);
        const byId = suffix => doc.getElementById(`${edition.ui}-${suffix}`);
        const change = (id, value) => {
            const el = byId(id);
            el.value = value;
            el.dispatchEvent({ type: 'change', bubbles: true });
        };
        const tab = name => doc.querySelector(`.${edition.ui}-nav-btn[data-tab="${name}"]`).click();
        const failures = [];
        const check = (condition, label) => { if (!condition) failures.push(label); };

        // A second pull finishes after switching profiles. Neither the old list nor its late response belongs to the new profile.
        byId('pull-models').click();
        change('prof-select', profSel.options[0].value);
        await sleep(0);
        for (const id of ['model-picker', 'arch-model-picker']) {
            check(byId(`${id}-wrap`).classList.contains('is-hidden') && !byId(id).options.some(o => o.value === 'gemini-2.5-pro'), `${id} kept models from another profile`);
        }
        check(byId('model-list').options.length === 0, 'old model suggestions survived profile switch');

        // Exercise the entry point, transport, metadata and actual host injection together.
        const cfg = extensionSettings[edition.settingsKey];
        const originalSettings = structuredClone(cfg);
        const mockFetch = globalThis.fetch;
        const runStageB = async type => {
            eventSource.emit('GENERATION_STARTED', type);
            await globalThis[edition.interceptor](ctx.chat, 0, null, type);
        };
        Object.assign(cfg, {
            enabled: true, chapterArchitectEnabled: true, injectPosition: 'in_chat', lenientParsing: true,
            apiProfiles: [{ id: 'mock', model: 'mock', apiUrl: 'https://mock.invalid' }],
            activeProfileId: 'mock', architectRetryCount: 0, autoRetryCount: 0,
        });
        let sends = 0;
        globalThis.fetch = async () => {
            sends++;
            return new Response(JSON.stringify({ choices: [{ message: { content: '<chapter_blueprint>TEST_BLUEPRINT</chapter_blueprint>' } }] }));
        };
        await runStageB('regenerate');
        const injected = () => extensionPrompts.get(edition.settingsKey)?.val || '';
        assert.ok(Object.keys(ctx.chatMetadata[edition.settingsKey].blueprints).length, 'blueprint was not stored');
        assert.ok(injected().includes('TEST_BLUEPRINT'), 'fresh blueprint missing from native injection');
        cfg.architectRegenMode = 'reuse';
        cfg.injectPosition = 'preset_slot';
        await runStageB('swipe');
        const payload = { type: 'swipe', messages: [{ role: 'user', content: cfg.presetSlotToken.repeat(2) }, { role: 'assistant', content: 'tail' }] };
        const api = globalThis[edition.apiName];
        api.injectPresetSlotIntoPayload(payload);
        api.injectPresetSlotIntoPayload(payload);
        assert.equal(sends, 1);
        assert.equal(payload.messages[0].content.split('TEST_BLUEPRINT').length, 2);
        assert.equal(payload.messages.at(-1).content, 'tail');
        cfg.tailPrefillRegex = 'LOCK';
        const systemOnly = { type: 'swipe', messages: [
            { role: 'system', content: 'prefix' },
            { role: 'system', content: [{ type: 'text', text: 'LOCK' }] },
            { role: 'assistant', content: 'tail' },
        ] };
        api.injectPresetSlotIntoPayload(systemOnly);
        assert.ok(systemOnly.messages[1].content.includes('TEST_BLUEPRINT'));
        assert.equal(systemOnly.messages[2].content[0].text, 'LOCK');
        cfg.injectPosition = 'in_chat';
        cfg.architectRegenMode = 'always';
        const ready = listeners.get('CHAT_COMPLETION_SETTINGS_READY')[0];
        const records = process.env.DIRECTOR_TEST_PAYLOAD
            ? JSON.parse(fs.readFileSync(process.env.DIRECTOR_TEST_PAYLOAD, 'utf8')).messages
            : [{ role: 'system', content: 'prefix' }, { role: 'user', content: [{ type: 'text', text: 'request' }] }];
        const originals = [...records, { role: 'system', content: 'tail lock' }, { role: 'assistant', content: 'prefill' }];
        const late = { type: 'regenerate', messages: structuredClone(originals) };
        eventSource.emit('GENERATION_STARTED', late.type);
        await ready(late);
        await ready(late);
        assert.equal(sends, 2);
        const additions = late.messages.filter(m => String(m.content).includes('TEST_BLUEPRINT'));
        assert.equal(additions.length, 1, 'settings-ready fallback missed the assembled request');
        assert.deepEqual(late.messages.filter(m => !additions.includes(m)), originals);
        assert.deepEqual(late.messages.slice(-2), originals.slice(-2));
        globalThis.fetch = async () => new Response('offline', { status: 503 });
        await runStageB('regenerate');
        assert.ok(!injected().includes('TEST_BLUEPRINT'), 'failed generation reused the previous blueprint');
        const originalText = ctx.chat[2].mes;
        globalThis.fetch = async () => {
            ctx.chat[2].mes = 'edited while waiting by script';
            return new Response(JSON.stringify({ choices: [{ message: { content: '<gm_director>SCRIPT_MUTATED_OK</gm_director>' } }] }));
        };
        const mutatedSaved = await api.runDirector({ mode: 'auto' });
        assert.ok(mutatedSaved && mutatedSaved.directorText.includes('SCRIPT_MUTATED_OK'), 'Stage A must survive same-floor/same-swipe script mutations');
        assert.ok(JSON.stringify(ctx.chatMetadata).includes('SCRIPT_MUTATED_OK'));
        const origSwipe = ctx.chat[2].swipe_id ?? 0;
        globalThis.fetch = async () => {
            ctx.chat[2].swipe_id = origSwipe + 1;
            return new Response(JSON.stringify({ choices: [{ message: { content: '<gm_director>STALE_SWIPE_RESULT</gm_director>' } }] }));
        };
        assert.equal(await api.runDirector({ mode: 'auto' }), null, 'late Stage A response accepted after swipe switch');
        assert.ok(!JSON.stringify(ctx.chatMetadata).includes('STALE_SWIPE_RESULT'));
        ctx.chat[2].swipe_id = origSwipe;
        ctx.chat[2].mes = originalText;
        globalThis.fetch = mockFetch;
        Object.assign(cfg, originalSettings);

        const advanced = { 'min-words': '2200', 'max-words': '3500', turns: '17', pos: 'in_prompt' };
        for (const [id, value] of Object.entries(advanced)) change(id, value);
        tab('overview');
        for (const [id, value] of Object.entries(advanced)) check(byId(`ov-${id}`).value === value, `overview mismatch: ${id}`);

        const { saveSnapshot } = await import(pathToFileURL(path.join(extDir, 'src', 'state-store.js')).href);
        saveSnapshot(chatMetaA, { floorIndex: 2, directorText: 'CHAT A SNAPSHOT' });
        tab('spoiler');
        byId('unlock-btn').click();
        byId('confirm-backdrop').querySelector('[data-act="confirm"]').click();
        assert.ok(byId('dir-editor').textContent.includes('CHAT A SNAPSHOT'));
        globalThis.__setMockChatId('chat-B');
        eventSource.emit('CHAT_CHANGED');
        check(byId('unlock-btn') && !byId('dir-editor') && !byId('spoiler-area').textContent.includes('CHAT A SNAPSHOT'), 'previous chat editor is still visible');
        globalThis.__setMockChatId('chat-A');
        eventSource.emit('CHAT_CHANGED');

        // 5. Cross-chat debounce cancellation
        doc.querySelector('.st-gmdp-nav-btn[data-tab="notes"]').click();
        const noteText = doc.getElementById('st-gmdp-note-text');
        noteText.value = 'CHAT A SECRET';
        noteText.dispatchEvent({ type: 'input', bubbles: true, target: noteText });
        globalThis.__setMockChatId('chat-B');
        eventSource.emit('CHAT_CHANGED');
        await sleep(420);
        assert.equal(chatMetaB.st_gm_director_public?.readerNote?.content || '', '', 'debounced chat-A note leaked into chat-B');

        // 6. import-cfg hardening (prototype pollution + null profile + bad numeric)
        tab('settings');
        change('temp', '1.2');
        const cfgFile = doc.getElementById('st-gmdp-cfg-file');
        cfgFile.files = [{
            async text() {
                return JSON.stringify({
                    settings: {
                        ['__proto__']: { polluted: true },
                        showFloatingOrb: false,
                        stream: false,
                        unknownJunkKey: 'nope',
                        temperature: 0,
                        historyTurns: 'NaN',
                        apiProfiles: [null, { id: 'p2', name: 'P2', apiUrl: 'https://x.test', model: 'm2' }],
                        promptPresets: [null],
                    },
                });
            },
        }];
        cfgFile.dispatchEvent({ type: 'change', bubbles: true, target: cfgFile });
        await sleep(30);
        assert.equal(({}).polluted, undefined, 'prototype pollution succeeded');
        assert.equal('unknownJunkKey' in extensionSettings.st_gm_director_public, false, 'unknown key was imported');
        assert.equal(extensionSettings.st_gm_director_public.temperature, 0, 'imported temperature=0 failed');
        assert.equal(extensionSettings.st_gm_director_public.historyTurns, 10, 'NaN historyTurns not sanitized');
        assert.ok(extensionSettings.st_gm_director_public.apiProfiles.every(p => p && typeof p === 'object'), 'null profile leaked');
        assert.equal(extensionSettings.st_gm_director_public.promptPresets.length, 3, '3 builtin presets must be restored on null import');
        assert.ok(doc.getElementById('st-gmdp-advanced-details') && !doc.getElementById('st-gmdp-advanced-details').hasAttribute('open'), 'advanced settings <details> must start collapsed');
        assert.ok(doc.getElementById('st-gmdp-transport-details') && !doc.getElementById('st-gmdp-transport-details').hasAttribute('open'), 'transport guards <details> must start collapsed');
        assert.equal(doc.getElementById('st-gmdp-tg-jb').checked, false, 'jbEnabled must default OFF');
        assert.equal(doc.getElementById('st-gmdp-tg-esc-mode').value, 'off', 'escapeMode must default off');
        assert.equal(doc.getElementById('st-gmdp-tg-trunc-mode').value, 'off', 'antiTruncMode must default off');
        assert.equal(doc.getElementById('st-gmdp-tg-trunc-str').disabled, true, 'segment count dropdown must be disabled when antiTruncMode is off');
        assert.equal(doc.getElementById('st-gmdp-tg-esc-str').disabled, true, 'escape range must be disabled when escapeMode is off');
        assert.equal(doc.getElementById('st-gmdp-tg-force-tool').disabled, true, 'force-tool must be disabled outside tool_transport');
        assert.equal(doc.getElementById('st-gmdp-tg-jb-cp').disabled, true, 'anti-distract checkpoint must be disabled when jbEnabled is off');
        // Click 轻度 preset -> jb + checkpoint + broken_bar only (NO padding, NO segment shell)
        doc.querySelector('[data-tg-preset="light"]').click();
        assert.equal(doc.getElementById('st-gmdp-tg-jb-cp').disabled, false, '轻度 must enable anti-distract checkpoint');
        assert.equal(doc.getElementById('st-gmdp-tg-esc-mode').value, 'broken_bar', '轻度 must use broken_bar');
        assert.equal(doc.getElementById('st-gmdp-tg-esc-str').disabled, false, '轻度 must enable escape range');
        assert.equal(doc.getElementById('st-gmdp-tg-pad').value, '0', '轻度 must keep padding at 0');
        assert.equal(doc.getElementById('st-gmdp-tg-trunc-str').disabled, true, '轻度 must keep segment count disabled');
        assert.equal(doc.getElementById('st-gmdp-tg-help-box').classList.contains('is-hidden'), false, 'clicking preset must show plain-Chinese help box');
        assert.ok(doc.getElementById('st-gmdp-tg-status').textContent.includes('轻度'));
        // Click 中度 preset -> enables segments & 2000-char neutral padding
        doc.querySelector('[data-tg-preset="medium"]').click();
        assert.equal(doc.getElementById('st-gmdp-tg-trunc-str').disabled, false, '中度 must enable segment count');
        assert.equal(doc.getElementById('st-gmdp-tg-pad').value, '2000', '中度 must set 2000-char neutral padding');
        // Click 完全关闭 -> disables sub-controls cleanly again
        doc.querySelector('[data-tg-preset="off"]').click();
        assert.equal(doc.getElementById('st-gmdp-tg-trunc-str').disabled, true, '完全关闭 must re-disable segment count');
        assert.equal(doc.getElementById('st-gmdp-tg-esc-str').disabled, true, '完全关闭 must re-disable escape range');
        assert.equal(doc.getElementById('st-gmdp-tg-pad').value, '0', '完全关闭 must reset padding to 0');

        check(!byId('modal-backdrop').classList.contains('is-hidden'), 'settings import closed the modal');
        check(byId('temp').value === '0' && byId('turns').value === '10' && !byId('stream').checked, 'imported form values out of sync');
        check(byId('orb-wrap').classList.contains('is-hidden'), 'imported orb setting ignored');

        tab('presets');
        const { exportPresetJson } = await import(pathToFileURL(path.join(extDir, 'src', 'prompt-presets.js')).href);
        const template = JSON.parse(exportPresetJson(extensionSettings[edition.settingsKey].promptPresets[0]));
        for (const name of ['First copy', 'Second copy']) {
            const file = byId('preset-file');
            file.files = [{ async text() { return JSON.stringify({ ...template, id: 'my_custom_preset', name }); } }];
            file.dispatchEvent({ type: 'change', bubbles: true });
            await sleep(0);
        }
        const settings = extensionSettings[edition.settingsKey];
        const copies = settings.promptPresets.filter(p => ['First copy', 'Second copy'].includes(p.name));
        const selected = settings.promptPresets.find(p => p.id === settings.activePresetId);
        check(new Set(copies.map(p => p.id)).size === 2 && selected?.name === 'Second copy'
            && byId('preset-select').value === selected.id, 'second import is shadowed by first copy');
        assert.deepEqual(failures, [], 'UI state regressions');

        // 6b. Always-visible runtime log button & floating log drawer
        const openLogsBtn = doc.getElementById('st-gmdp-open-logs');
        const logWin = doc.getElementById('st-gmdp-log-win');
        assert.ok(openLogsBtn && logWin, 'permanent log button and floating log window must exist');
        assert.equal(logWin.classList.contains('is-hidden'), true, 'log window starts hidden');
        openLogsBtn.click();
        assert.equal(logWin.classList.contains('is-hidden'), false, 'clicking 日志 button must open log window');
        doc.getElementById('st-gmdp-log-erronly').checked = true;
        doc.getElementById('st-gmdp-log-erronly').dispatchEvent({ type: 'change', bubbles: true, target: doc.getElementById('st-gmdp-log-erronly') });
        doc.getElementById('st-gmdp-log-clear').click();
        doc.getElementById('st-gmdp-log-close').click();
        assert.equal(logWin.classList.contains('is-hidden'), true, 'closing log window must hide it');

        // 7. Close modal via #st-gmdp-close
        doc.getElementById('st-gmdp-close').click();
        assert.equal(byId('modal-backdrop').classList.contains('is-hidden'), true, '#st-gmdp-close failed to close modal');

        console.log('PASS dom-smoke: real index.js init, all tabs, sticky, theme, pull-models picker, test-api, temp=0, cross-chat debounce, spoiler relock, model isolation, quick controls, import refresh and collisions, close');
    } finally {
        globalThis.setTimeout = nativeTimeout;
        for (const handle of timers) clearTimeout(handle);
        fs.rmSync(tmpBase, { recursive: true, force: true });
    }
}

await main();
