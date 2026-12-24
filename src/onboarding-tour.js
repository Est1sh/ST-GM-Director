/**
 * Lightweight, non-blocking 6-step spotlight tour for ST-GM-Director.
 * Zero external dependencies; accepts edition UI prefix (`st-gmdp` / `st-gmd`).
 * On narrow viewports (<= 720px), degrades to a bottom-docked card to prevent overlap.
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
        body: '填好后建议点一次「测试连接」，确认网络与模型可用，避免正式聊天中途报错白耗额度。proxy 模式下「拉取模型」不转发自定义请求头，必要时可切 direct 或手填模型名。',
    }),
    Object.freeze({
        id: 'switches',
        tab: 'overview',
        targetSuffix: 'console-toggles',
        title: '③ 核心开关 · 要不要开「发包前单章细纲」？',
        body: '「启用注入」与「定稿自动推演」默认开启；「发包前单章细纲（Stage B）」默认关闭以节省额度、避免拖慢发包。想体验双阶完全体请开启它，并在首次安装后按 Ctrl + F5 完整刷新酒馆以加载拦截器。',
        actionLabel: '一键开启完整追更档（开细纲 + 智能复用）',
        actionId: 'apply-full',
    }),
    Object.freeze({
        id: 'words',
        tab: 'overview',
        targetSuffix: 'ov-words-group',
        title: '④ 目标正文字数（开细纲建议填）',
        body: '开启细纲后，建议填写你预设要求的正文区间（例如 1000~2000）。细纲建议长度会自动按正文体量缩放，避免骨架过重或过干；暂不开细纲可先保持 0。',
    }),
    Object.freeze({
        id: 'mode',
        tab: 'overview',
        targetSuffix: 'ov-mode-group',
        title: '⑤ 预设口味与叙事主导权',
        body: '内置 3 套完整预设（商业连载均衡 / 轻小说日常慢热 / 暗黑写实高压）。「沉浸扮演」（默认推荐）只演外部世界，绝不预设你的选择；「半托管连载」会维护卷纲与近景排期。',
    }),
    Object.freeze({
        id: 'sticky',
        tab: 'overview',
        targetSuffix: 'open-sticky',
        title: '⑥ 便签小窗与悬浮球',
        body: '以后想临时调口味、催剧情或提意见，无需进后台，直接点「便签小窗」即可：读者模式温和参考，编辑模式优先落实。本导览可随时在「新手教程」中重放。',
    }),
]);

function escapeTourHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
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
        const isMobile = vw <= 720;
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
            extraNote = `<div class="${prefix}-tour-status">当前状态：已开启「发包前单章细纲」。</div>`;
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
            if (target && typeof target.scrollIntoView === 'function') {
                target.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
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
        isActive: () => active,
        getIndex: () => index,
    };
}
