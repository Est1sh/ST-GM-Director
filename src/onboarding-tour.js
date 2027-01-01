/**
 * Lightweight, non-blocking 10-step spotlight tour for ST-GM-Director.
 * Zero external dependencies; accepts a configurable UI prefix.
 * On narrow/short viewports (<= 820px or vh <= 480px), degrades to a bottom-docked card to prevent overlap.
 */

export const ONBOARDING_TOUR_STEPS = Object.freeze([
    Object.freeze({
        id: 'api',
        tab: 'settings',
        targetSuffix: 'api-card',
        title: '① 接口三件套（必填）',
        body: '填写兼容 OpenAI 的 Base URL、API Key 和模型名称（可先填地址与 Key 后点「拉取模型」）。思考强度 reasoning_effort 默认 medium；若旧中转站报错不支持该参数，切回 off。',
    }),
    Object.freeze({
        id: 'test',
        tab: 'settings',
        targetSuffix: 'test-api',
        title: '② 先测通连接再开聊',
        body: '填好后建议点一次「测试连接」，确认网络与模型可用，避免正式聊天中途报错白耗额度。走酒馆代理时「拉取模型」不会带上额外请求头，需要时可切直连或手填模型名。',
    }),
    Object.freeze({
        id: 'switches',
        tab: 'overview',
        targetSuffix: 'console-toggles',
        title: '③ 核心开关 · 要不要开「章前细纲」？',
        body: '「总开关」与「复盘大纲（Stage A）」默认开启；「章前细纲（Stage B）」默认关闭以节省额度、缩短等待。希望每章动笔前先拟一份草稿再开它，首次安装后按 Ctrl + F5 刷新酒馆。',
        actionLabel: '一键开启完整追更档（开细纲 + 智能复用）',
        actionId: 'apply-full',
    }),
    Object.freeze({
        id: 'words',
        tab: 'overview',
        targetSuffix: 'ov-words-group',
        title: '④ 目标正文字数（开细纲建议填）',
        body: '开启细纲后，建议填写你预设要求的正文区间（例如 1000~2000）。细纲建议长度会自动按正文体量缩放，避免骨架太重或太干；暂不开细纲可先保持 0。',
    }),
    Object.freeze({
        id: 'mode',
        tab: 'overview',
        targetSuffix: 'ov-mode-group',
        title: '⑤ 预设口味与导演管多宽',
        body: '内置 3 套完整预设（商业连载均衡 / 轻小说日常慢热 / 暗黑写实高压）。「沉浸扮演」（默认推荐）只管外部世界，不替你做决定；「半托管连载」会提前排卷纲和接下来几章的大致安排。',
    }),
    Object.freeze({
        id: 'sticky',
        tab: 'overview',
        targetSuffix: 'open-sticky',
        title: '⑥ 便签小窗与轻重两档',
        body: '想临时调口味或提示剧情，直接点「便签」或进入「读者便签」：编辑模式优先落实；读者模式会先做逻辑校验——合理意见采纳或延后，违背逻辑的强求直接退回不执行，并在后台留一行审查记录。',
    }),
    Object.freeze({
        id: 'fate',
        tab: 'fate',
        targetSuffix: 'fate-root',
        title: '⑦ 奇遇抽卡（命运王牌 · v4 双池）',
        body: '主池 150 张六系命运牌（可选切回 300 张旧池），默认「成就里程碑」发放星筹（抽卡券，上限 40；可在「接口与高级」改纯净字数/按楼层，上限 35）。每张牌均自带「核心效果 + 必随代价」，可写 1 行定向对象；推荐挂 1~2 张（上限 3 槽），时机不合先慢慢铺垫；48 张人物/器物牌收尾留无增益留痕（上限 5 枚）。R 88% / SR 10% / SSR 2%，单抽五连统一 5 抽必出 SR+、30 抽必 SSR。',
    }),
    Object.freeze({
        id: 'wbindex',
        tab: 'wbindex',
        targetSuffix: 'wbindex-root',
        title: '⑧ 世界书索引（可选 · 玩大地图推荐看）',
        body: '一直窝在一个地方时，导演看不到没触发的远方地名和角色。点开本页按「第 1 步 → 第 2 步 → 第 3 步」走：先手动建一次花名册，再决定要不要开发送开关（默认全关，不点开就不多花字数）。',
    }),
    Object.freeze({
        id: 'creative',
        tab: 'flavor',
        targetSuffix: 'flavor-root',
        title: '⑨ 调味台 · 破壁骰子 · 总编圆桌',
        body: '导航里还配了三件按需工具：「剧情调味台」用 15 维滑杆加料或设避雷（全 0 不占字数）；「破壁骰子」零额外 API 抽单章小波折与整卷方向；「总编圆桌」是独立隔离的幕后讨论室，不污染主聊天。',
    }),
    Object.freeze({
        id: 'vault',
        tab: 'spoiler',
        targetSuffix: 'spoiler-area',
        title: '⑩ 提示词预设与后台剧透箱',
        body: '「提示词预设」支持 3 套导演人格切换、模块微调与导入导出；「后台剧透」默认上锁，用于查阅完整大纲、隐藏暗线与细纲底牌，关闭工作台自动重锁。全部参数说明随时可在「新手教程」查阅。',
    }),
]);

function escapeTourHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function scrollTargetInsideStage(target, stage) {
    if (!target || !stage) return;
    const tRect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : null;
    const sRect = typeof stage.getBoundingClientRect === 'function' ? stage.getBoundingClientRect() : null;
    if (!tRect || !sRect) return;
    const targetTop = stage.scrollTop + (tRect.top - sRect.top) - Math.max(0, (stage.clientHeight - tRect.height) / 2);
    const maxScroll = Math.max(0, stage.scrollHeight - stage.clientHeight);
    stage.scrollTop = Math.max(0, Math.min(maxScroll, targetTop));
}

function clamp(num, min, max) {
    return Math.min(max, Math.max(min, num));
}

export function createOnboardingTour({
    prefix = 'st-gmdp',
    steps = ONBOARDING_TOUR_STEPS,
    getRoot = () => null,
    setActiveTab = () => {},
    getState = () => ({}),
    onComplete = () => {},
    onSkip = () => {},
    onApplyFullPreset = () => {},
} = {}) {
    let active = false;
    let index = 0;
    let ringEl = null;
    let bubbleEl = null;
    let boundStage = null;
    let rafId = 0;

    function isAttached(el) {
        if (!el || typeof document === 'undefined' || !document.body) return false;
        return typeof document.body.contains === 'function' ? document.body.contains(el) : true;
    }

    function ensureElements() {
        if (typeof document === 'undefined' || !document.body) return false;
        if (!isAttached(ringEl)) {
            ringEl = document.getElementById(`${prefix}-tour-ring`);
            if (!ringEl) {
                ringEl = document.createElement('div');
                ringEl.id = `${prefix}-tour-ring`;
                ringEl.className = `${prefix}-tour-ring is-hidden`;
                ringEl.setAttribute?.('aria-hidden', 'true');
                document.body.appendChild(ringEl);
            }
        }
        if (!isAttached(bubbleEl)) {
            bubbleEl = document.getElementById(`${prefix}-tour-bubble`);
            if (!bubbleEl) {
                bubbleEl = document.createElement('div');
                bubbleEl.id = `${prefix}-tour-bubble`;
                bubbleEl.className = `${prefix}-tour-bubble is-hidden`;
                bubbleEl.setAttribute?.('role', 'dialog');
                bubbleEl.setAttribute?.('aria-live', 'polite');
                document.body.appendChild(bubbleEl);
            }
        }
        return true;
    }

    function syncTheme() {
        const root = getRoot?.();
        if (!root || !bubbleEl) return;
        const isLight = root.classList.contains(`${prefix}-theme-light`);
        bubbleEl.classList.toggle(`${prefix}-theme-light`, isLight);
        bubbleEl.classList.toggle(`${prefix}-theme-dark`, !isLight);
        const uiStyle = root.getAttribute?.('data-ui-style') || 'obsidian-gold';
        bubbleEl.setAttribute?.('data-ui-style', uiStyle);
        ringEl?.setAttribute?.('data-ui-style', uiStyle);
    }

    function currentStep() {
        return steps[clamp(index, 0, steps.length - 1)] || null;
    }

    function findTarget(step) {
        const root = getRoot?.();
        if (!root || !step) return null;
        return root.querySelector(`#${prefix}-${step.targetSuffix}`)
            || document.getElementById(`${prefix}-${step.targetSuffix}`);
    }

    function hideElements() {
        ringEl?.classList.add('is-hidden');
        bubbleEl?.classList.add('is-hidden');
    }

    function scheduleReposition() {
        if (!active || typeof requestAnimationFrame !== 'function') return;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
            rafId = 0;
            reposition();
        });
    }

    function bindStageScroll() {
        const root = getRoot?.();
        const nextStage = root?.querySelector(`.${prefix}-stage`) || null;
        if (boundStage === nextStage) return;
        if (boundStage) boundStage.removeEventListener?.('scroll', scheduleReposition);
        boundStage = nextStage;
        if (boundStage) boundStage.addEventListener?.('scroll', scheduleReposition, { passive: true });
    }

    function onKeyDown(e) {
        if (!active) return;
        if (e.key === 'Escape') {
            if (typeof document !== 'undefined') {
                const higherOpen =
                    document.getElementById?.(`${prefix}-confirm-backdrop`) ||
                    document.getElementById?.(`${prefix}-update-modal-backdrop`) ||
                    document.querySelector?.(`.${prefix}-fc-overlay`) ||
                    document.querySelector?.(`.${prefix}-fc-showcase-mount.is-open`) ||
                    document.querySelector?.(`#${prefix}-sticky:not(.is-hidden), #${prefix}-log-win:not(.is-hidden)`) ||
                    document.querySelector?.(`#${prefix}-more-sheet:not(.is-hidden), #${prefix}-top-more-pop:not(.is-hidden), #${prefix}-style-popover:not(.is-hidden)`);
                if (higherOpen) return;
            }
            e.preventDefault();
            e.stopPropagation();
            stop(true, 'skip');
        }
    }

    function reposition() {
        if (!active || !ringEl || !bubbleEl) return;
        const step = currentStep();
        if (!step) return;
        syncTheme();
        const target = findTarget(step);
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;
        const isMobile = vw <= 820 || vh <= 480;
        bubbleEl.classList.toggle('is-mobile', isMobile);

        if (target && typeof target.getBoundingClientRect === 'function') {
            const rect = target.getBoundingClientRect();
            const visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < vh;
            if (visible) {
                const pad = 6;
                const left = clamp(rect.left - pad, 4, Math.max(4, vw - 8));
                const top = clamp(rect.top - pad, 4, Math.max(4, vh - 8));
                const width = Math.max(24, Math.min(vw - left - 4, rect.width + pad * 2));
                const height = Math.max(24, Math.min(vh - top - 4, rect.height + pad * 2));
                ringEl.style.left = `${Math.round(left)}px`;
                ringEl.style.top = `${Math.round(top)}px`;
                ringEl.style.width = `${Math.round(width)}px`;
                ringEl.style.height = `${Math.round(height)}px`;
                ringEl.classList.remove('is-hidden');

                if (!isMobile) {
                    const bubbleWidth = Math.min(360, Math.max(260, vw - 24));
                    bubbleEl.style.width = `${bubbleWidth}px`;
                    bubbleEl.style.right = 'auto';
                    bubbleEl.style.bottom = 'auto';
                    const bRect = bubbleEl.getBoundingClientRect();
                    const bh = bRect.height || 190;
                    const spaceBelow = vh - (top + height) - 14;
                    const spaceAbove = top - 14;
                    const placeBelow = spaceBelow >= bh || spaceBelow >= spaceAbove;
                    const bTop = placeBelow
                        ? clamp(top + height + 12, 12, Math.max(12, vh - bh - 12))
                        : clamp(top - bh - 12, 12, Math.max(12, vh - bh - 12));
                    const bLeft = clamp(left + (width - bubbleWidth) / 2, 12, Math.max(12, vw - bubbleWidth - 12));
                    bubbleEl.style.left = `${Math.round(bLeft)}px`;
                    bubbleEl.style.top = `${Math.round(bTop)}px`;
                    bubbleEl.classList.toggle('is-below', placeBelow);
                    bubbleEl.classList.toggle('is-above', !placeBelow);
                    bubbleEl.classList.remove('is-centered');
                    bubbleEl.classList.remove('is-hidden');
                    return;
                }
            } else {
                ringEl.classList.add('is-hidden');
            }
        } else {
            ringEl.classList.add('is-hidden');
        }

        if (isMobile) {
            bubbleEl.style.left = '';
            bubbleEl.style.top = '';
            bubbleEl.style.right = '';
            bubbleEl.style.bottom = '';
            bubbleEl.style.width = '';
            bubbleEl.classList.remove('is-above', 'is-below', 'is-centered');
        } else {
            const bubbleWidth = Math.min(360, Math.max(260, vw - 24));
            bubbleEl.style.width = `${bubbleWidth}px`;
            bubbleEl.style.left = `${Math.round((vw - bubbleWidth) / 2)}px`;
            bubbleEl.style.top = `${Math.round(clamp(vh * 0.28, 24, Math.max(24, vh - 240)))}px`;
            bubbleEl.style.right = 'auto';
            bubbleEl.style.bottom = 'auto';
            bubbleEl.classList.remove('is-above', 'is-below');
            bubbleEl.classList.add('is-centered');
        }
        bubbleEl.classList.remove('is-hidden');
    }

    function renderStep() {
        if (!active || !ensureElements()) return;
        const step = currentStep();
        if (!step) return;
        const isFirst = index === 0;
        const isLast = index >= steps.length - 1;
        const state = getState?.() || {};
        let extraNote = '';
        if (step.id === 'switches' && state.chapterArchitectEnabled) {
            extraNote = `<div class="${prefix}-tour-status">当前状态：已开启「开启细纲（Stage B）」。</div>`;
        } else if (step.id === 'words' && state.chapterArchitectEnabled && !state.hasTargetWords) {
            extraNote = `<div class="${prefix}-tour-status is-warn">检测到已开启细纲但尚未填写字数，建议顺手填一下或点上方快捷档位。</div>`;
        }
        const actionHtml = step.actionLabel
            ? `<button type="button" class="${prefix}-btn ${prefix}-btn-sm ${prefix}-tour-action" data-tour-action="${escapeTourHtml(step.actionId || '')}">${escapeTourHtml(step.actionLabel)}</button>`
            : '';

        bubbleEl.innerHTML = `
            <div class="${prefix}-tour-head">
                <span class="${prefix}-tour-step-badge">新手导览 · ${index + 1} / ${steps.length}</span>
                <button type="button" class="${prefix}-tour-close" data-tour-action="skip" title="跳过导览" aria-label="跳过导览">&times;</button>
            </div>
            <div class="${prefix}-tour-title">${escapeTourHtml(step.title)}</div>
            <div class="${prefix}-tour-body">${escapeTourHtml(step.body)}</div>
            ${extraNote}
            ${actionHtml ? `<div class="${prefix}-tour-extra">${actionHtml}</div>` : ''}
            <div class="${prefix}-tour-foot">
                <button type="button" class="${prefix}-btn ${prefix}-btn-sm" data-tour-action="skip">跳过</button>
                <div class="${prefix}-tour-nav">
                    <button type="button" class="${prefix}-btn ${prefix}-btn-sm" data-tour-action="prev" ${isFirst ? 'disabled' : ''}>上一步</button>
                    <button type="button" class="${prefix}-btn ${prefix}-btn-sm ${prefix}-btn-primary" data-tour-action="${isLast ? 'done' : 'next'}">${isLast ? '完成并开始' : '下一步'}</button>
                </div>
            </div>
        `;

        bubbleEl.querySelectorAll('[data-tour-action]').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                const action = btn.getAttribute('data-tour-action');
                if (action === 'prev') goTo(index - 1);
                else if (action === 'next') goTo(index + 1);
                else if (action === 'done') stop(true, 'complete');
                else if (action === 'skip') stop(true, 'skip');
                else if (action === 'apply-full') {
                    onApplyFullPreset?.();
                    renderStep();
                }
            });
        });

        setActiveTab?.(step.tab);
        bindStageScroll();
        const scrollAndPlace = () => {
            const target = findTarget(step);
            if (target) {
                const stage = boundStage || getRoot?.()?.querySelector(`.${prefix}-stage`) || null;
                scrollTargetInsideStage(target, stage);
            }
            reposition();
        };
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => requestAnimationFrame(scrollAndPlace));
        } else {
            scrollAndPlace();
        }
    }

    function goTo(nextIndex) {
        if (!active) return;
        index = clamp(nextIndex, 0, steps.length - 1);
        renderStep();
    }

    function start(startIndex = 0) {
        if (!ensureElements()) return false;
        if (!active) {
            window.addEventListener?.('resize', scheduleReposition);
            document.addEventListener?.('keydown', onKeyDown, true);
        }
        active = true;
        index = clamp(startIndex, 0, steps.length - 1);
        renderStep();
        return true;
    }

    function stop(persist = false, reason = 'close') {
        if (rafId && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        if (active) {
            window.removeEventListener?.('resize', scheduleReposition);
            document.removeEventListener?.('keydown', onKeyDown, true);
        }
        if (boundStage) {
            boundStage.removeEventListener?.('scroll', scheduleReposition);
            boundStage = null;
        }
        active = false;
        hideElements();
        if (persist) {
            if (reason === 'complete') onComplete?.();
            else onSkip?.();
        }
    }

    return {
        start,
        stop,
        next: () => goTo(index + 1),
        prev: () => goTo(index - 1),
        goTo,
        reposition,
        syncTheme,
        isActive: () => active,
        getIndex: () => index,
    };
}
