// Optional browser integration test. Provide PUPPETEER_CORE and CHROME_PATH when not installed locally.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url));
const puppeteer = createRequire(import.meta.url)(process.env.PUPPETEER_CORE || 'puppeteer-core');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true });
const errors = [];
try {
    const page = await browser.newPage();
    page.on('pageerror', err => errors.push(err.message));
    await page.setRequestInterception(true);
    const base = '/scripts/extensions/third-party/test/';
    const host = new Map([
        ['/', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="'+base+'style.css"><script type="module" src="'+base+'index.js"></script>'],
        ['/scripts/extensions.js', `const ctx={chatId:'test',chat:[],chatMetadata:{},extensionSettings:{},setExtensionPrompt(){},saveSettingsDebounced(){}}; export const getContext=()=>ctx;`],
        ['/script.js', 'export const extension_prompt_types={IN_CHAT:1},extension_prompt_roles={SYSTEM:0};'],
    ]);
    page.on('request', req => {
        const {origin, pathname} = new URL(req.url());
        if (origin !== 'https://test.invalid') return req.abort();
        let body = host.get(pathname);
        const name = pathname.slice(base.length);
        if (pathname.startsWith(base) && /^(index\.js|style\.css|src\/[\w-]+\.js)$/.test(name)) {
            body = readFileSync(resolve(root, name));
        }
        if (!body) return req.abort();
        return req.respond({body, contentType: pathname === '/' ? 'text/html' : pathname.endsWith('.css') ? 'text/css' : 'text/javascript'});
    });
    await page.setViewport({width:320,height:568,isMobile:true,hasTouch:true});
    await page.goto('https://test.invalid/');
    assert.deepEqual(errors, []);
    const ui = await page.evaluate(() => document.querySelector('[id$="-orb-wrap"]').id.replace('-orb-wrap',''));
    await page.tap(`#${ui}-orb`);
    const issues = [];
    for (const [width,height] of [[320,568],[390,844],[667,320],[844,390],[1280,800]]) {
        await page.setViewport({width,height,isMobile:true,hasTouch:true});
        const result = await page.evaluate(ui => {
            const el = key => document.getElementById(`${ui}-${key}`);
            const problems = [];
            const check = (key, node = el(key)) => {
                const r = node.getBoundingClientRect();
                if (!r.width || r.left < -1 || r.right > innerWidth+1 || r.top < -1 || r.bottom > innerHeight+1) {
                    problems.push(`${key}: ${[r.x,r.y,r.width,r.height].map(Math.round)}`);
                }
            };
            const stage = document.querySelector(`.${ui}-stage`);
            check('close');
            const bar = document.querySelector(`.${ui}-topbar`);
            if (bar.offsetHeight > 90) problems.push(`topbar: ${bar.offsetHeight}`);
            for (const tab of document.querySelectorAll(`.${ui}-nav-btn`)) {
                tab.click();
                if (stage.scrollWidth > stage.clientWidth + 2 || stage.clientHeight < 110) {
                    const clipped = [...stage.querySelectorAll('input,button,select,textarea')].filter(n => n.getBoundingClientRect().right > stage.getBoundingClientRect().right + 1);
                    problems.push(`${tab.dataset.tab}: ${stage.scrollWidth}/${stage.clientWidth} h=${stage.clientHeight} ${clipped.map(n => n.id||n.className).join(' ')}`);
                }
            }
            const checkbox = document.querySelector(`#${ui}-modal-backdrop input[type="checkbox"]`);
            const switchButton = document.querySelector(`.${ui}-toggle`);
            if (!checkbox || !switchButton) problems.push('missing one-way switch');
            else {
                const checkboxStyle = getComputedStyle(checkbox);
                const track = switchButton.querySelector(`.${ui}-switch-track`);
                if (checkboxStyle.width !== '50px' || checkboxStyle.height !== '28px' || checkboxStyle.appearance !== 'none') {
                    problems.push(`checkbox switch dimensions ${checkboxStyle.width}x${checkboxStyle.height}`);
                }
                if (!track || getComputedStyle(track).width !== '50px') problems.push('button switch track is not compact');
            }
            const bg = () => getComputedStyle(el('window')).backgroundColor;
            const dark = bg();
            el('theme-toggle').click();
            if (dark === bg()) problems.push('theme unchanged');
            el('theme-toggle').click();
            el('open-sticky').click();
            check('sticky-close');
            el('sticky-more').click();
            if (el('sticky').offsetWidth) problems.push('sticky obscures full editor');
            el('sticky-close').click();
            el('open-logs').click();
            check('log-close');
            const logSwitch = getComputedStyle(el('log-erronly'));
            if (logSwitch.width !== '50px' || logSwitch.height !== '28px' || logSwitch.appearance !== 'none') {
                problems.push(`log checkbox switch dimensions ${logSwitch.width}x${logSwitch.height}`);
            }
            if (getComputedStyle(el('log-win')).backgroundColor === 'rgba(0, 0, 0, 0)') problems.push('transparent log');
            el('log-close').click();
            return problems;
        },ui);
        console.log(width,height,result);
        issues.push(...result);
    }
    await page.click(`#${ui}-close`);
    const orb = await page.$(`#${ui}-orb`);
    const box = await orb.boundingBox();
    await page.touchscreen.touchStart(box.x+22,box.y+22);
    await page.touchscreen.touchMove(1278,798);
    await page.touchscreen.touchEnd();
    const after = await orb.boundingBox();
    if (after.x+after.width > 1280 || after.y+after.height > 800) issues.push(`dragged offscreen ${JSON.stringify(after)}`);
    assert.deepEqual(errors, []);
    assert.deepEqual(issues, []);
} finally {
    await browser.close();
}
