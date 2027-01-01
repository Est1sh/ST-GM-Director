/**
 * Fate Cards Collector-Grade Tarot UI & Gacha Ceremony Controller.
 *
 * Design invariants:
 * - Zero external image/library dependencies (inline SVG + lightweight 2D Canvas + GPU CSS 3D).
 * - Zero mid-animation innerHTML rebuilds on card flips, phase changes, or inspector transitions.
 * - Particle count capped for smooth rendering; requestAnimationFrame loop halts automatically when idle.
 * - Full browser API feature detection and prefers-reduced-motion support.
 */

import { edition } from './edition.js';
import {
    buildCardFrameSvg,
    buildCardArtSvg,
    buildCardBackSvg,
    getShortFateCategory,
} from './fate-cards-art.js';
import {
    FATE_POOLS,
    ARCANA_CARDS_150,
    ARCANA_SUITS,
    FATE_CARDS_300,
    ALL_FATE_CARDS_BY_ID,
    FATE_ACCRUAL_MODES,
    FATE_CARD_FLOOR_INTERVAL_MIN,
    FATE_CARD_FLOOR_INTERVAL_MAX,
    FATE_CARD_WORD_INTERVAL_MIN,
    FATE_CARD_WORD_INTERVAL_MAX,
    FATE_CARD_SINGLE_COST,
    FATE_CARD_FIVE_COST,
    FATE_CARD_MAX_PICKS_PER_DRAW,
    FATE_CARD_MAX_HAND,
    FATE_CARD_MAX_ACTIVE_SLOTS,
    FATE_CARD_MAX_IMPRINTS,
    FATE_CARD_MILESTONE_MAX_CHARGES,
    FATE_CARD_SR_PITY_THRESHOLD,
    FATE_CARD_SOFT_PITY_START,
    FATE_CARD_PITY_THRESHOLD,
    FATE_CARD_DEFERRED_HINT_THRESHOLD,
    normalizeFatePool,
    getFateCardById,
    normalizeFateAccrualMode,
    normalizeFateFloorInterval,
    normalizeFateWordInterval,
    getEffectiveMaxCharges,
    getSsrRateForPity,
    syncFateFloorInterval,
    syncFateWordInterval,
    verifyFateUnlockAnswer,
    countCommittedStoryFloors,
    ensureFateCardsState,
    ensureFateCodex,
    recordFateCodexDrawn,
    recordFateCodexExperienced,
    getFateCodexStats,
    awardFateCardCharges,
    awardFateCardChargesByWords,
    rollFateCards,
    rerollFateDrawCard,
    dismissFateDraw,
    markDrawCardFlipped,
    saveFateCardToHand,
    stowAllDrawCardsToHand,
    removeFateCardFromHand,
    retractFateCardToHand,
    activateFateCard,
    advanceFateCardSlot,
    toggleImprintSeal,
    removeImprint,
} from './fate-cards.js';

const MAX_PARTICLES = 150;
const DOMINO_STEP_MS = 240;
const BURN_MULTI_MS = 760;
const FLIP_MULTI_START = 650;
const FLIP_MULTI_DUR = 620;
const BURN_SINGLE_MS = 1080;
const FLIP_SINGLE_START = 940;
const FLIP_SINGLE_DUR = 780;

function smootherstep(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * x * (x * (x * 6 - 15) + 10);
}

function formatUiCardCopy(raw) {
    return String(raw ?? '')
        .replace(/（[^）]*）/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .replace(/([，。；：、])\1+/g, '$1')
        .trim();
}

/**
 * Single-clock C²-continuous physics timeline:
 * 1) Organic jagged fire burns the dark obsidian '?' parchment from outer edges & corners inward,
 *    shedding real tumbling charred ash flakes & glowing embers beyond the card border.
 * 2) With ZERO shake, ZERO dead stop, and ZERO CSS keyframe seams, the card smoothly glides
 *    along one continuous elevation + scale + 3D rotateX/rotateY curve into its revealed front.
 */
function runUnifiedBurnAndFlip({
    backEl,
    innerEl,
    haloEl = null,
    stageEngine = null,
    rarity = 'R',
    burnMs = BURN_SINGLE_MS,
    flipStartMs = FLIP_SINGLE_START,
    flipDurMs = FLIP_SINGLE_DUR,
    onBackRevealed = null,
    onFlipMidpoint = null,
    onSettled = null,
    registerCleanup = null,
} = {}) {
    if (!backEl || !innerEl || typeof document === 'undefined' || typeof requestAnimationFrame !== 'function' || prefersReducedMotion()) {
        onBackRevealed?.();
        onFlipMidpoint?.();
        onSettled?.();
        return () => {};
    }

    const rect = typeof backEl.getBoundingClientRect === 'function' ? backEl.getBoundingClientRect() : { left: 0, top: 0, width: 220, height: 340 };
    const cssW = Math.max(120, Math.round(rect.width || 220));
    const cssH = Math.max(180, Math.round(rect.height || 340));
    const gridW = 68;
    const gridH = Math.max(96, Math.round(gridW * (cssH / cssW)));
    const totalMs = Math.max(burnMs, flipStartMs + flipDurMs);
    const fadeOutMs = 1350;
    const endWithFadeMs = totalMs + fadeOutMs;

    const burnCanvas = document.createElement('canvas');
    burnCanvas.className = `${edition.ui}-fc-burn-canvas`;
    burnCanvas.width = cssW;
    burnCanvas.height = cssH;
    burnCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:11;pointer-events:none;border-radius:inherit;';

    let ctx = null;
    try { ctx = burnCanvas.getContext('2d'); } catch { ctx = null; }
    if (!ctx) {
        onBackRevealed?.();
        onFlipMidpoint?.();
        onSettled?.();
        return () => {};
    }

    // Expanded local ash canvas fallback when no full-screen stageEngine is mounted (inline fan)
    let localAshCanvas = null;
    let localAshCtx = null;
    const localPad = 72;
    const localAsh = [];
    if (!stageEngine && backEl.parentElement) {
        localAshCanvas = document.createElement('canvas');
        localAshCanvas.width = cssW + localPad * 2;
        localAshCanvas.height = cssH + localPad * 2;
        localAshCanvas.style.cssText = `position:absolute;left:-${localPad}px;top:-${localPad}px;width:${cssW + localPad * 2}px;height:${cssH + localPad * 2}px;z-index:20;pointer-events:none;`;
        try { localAshCtx = localAshCanvas.getContext('2d'); } catch { localAshCtx = null; }
        if (localAshCtx) backEl.parentElement.appendChild(localAshCanvas);
    }

    // Pre-render exact matte obsidian '?' parchment at grid resolution
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = gridW;
    srcCanvas.height = gridH;
    const sctx = srcCanvas.getContext('2d');
    const bgGrad = sctx.createRadialGradient(gridW * 0.5, gridH * 0.42, 4, gridW * 0.5, gridH * 0.5, gridH * 0.72);
    bgGrad.addColorStop(0, '#27232d');
    bgGrad.addColorStop(0.68, '#131117');
    bgGrad.addColorStop(1, '#09080c');
    sctx.fillStyle = bgGrad;
    sctx.fillRect(0, 0, gridW, gridH);
    sctx.strokeStyle = 'rgba(218, 206, 184, 0.24)';
    sctx.lineWidth = 1;
    sctx.strokeRect(4.5, 4.5, gridW - 9, gridH - 9);
    sctx.fillStyle = 'rgba(238, 230, 214, 0.88)';
    sctx.font = `700 ${Math.round(gridW * 0.44)}px Georgia, serif`;
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText('?', gridW * 0.5, gridH * 0.46);
    const srcPixels = sctx.getImageData(0, 0, gridW, gridH).data;

    // Precompute multi-octave organic edge-inward burn field (edges & bottom corners catch first)
    const phaseA = Math.random() * 6.28;
    const phaseB = Math.random() * 6.28;
    const phaseC = Math.random() * 6.28;
    const field = new Float32Array(gridW * gridH);
    for (let y = 0; y < gridH; y++) {
        const ny = y / (gridH - 1);
        for (let x = 0; x < gridW; x++) {
            const nx = x / (gridW - 1);
            const edgeX = Math.min(nx, 1 - nx) * 2;
            const edgeY = Math.min(ny * 1.12, (1 - ny) * 0.84) * 2;
            const edgeDist = Math.min(edgeX, edgeY);
            const bottomBias = (1 - ny) * 0.32;
            const n1 = Math.sin(nx * 9.5 + phaseA) * Math.cos(ny * 8.2 + phaseB) * 0.14;
            const n2 = Math.sin((nx * 19.3 - ny * 15.7) + phaseC) * 0.08;
            const n3 = Math.cos((nx * 31.0 + ny * 27.4) + phaseA * 1.7) * 0.045;
            field[y * gridW + x] = Math.max(0, Math.min(1, edgeDist * 0.62 + bottomBias + 0.18 + n1 + n2 + n3));
        }
    }

    const workCanvas = document.createElement('canvas');
    workCanvas.width = gridW;
    workCanvas.height = gridH;
    const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
    const outImg = wctx.createImageData(gridW, gridH);
    const outData = outImg.data;

    const staticVeil = backEl.querySelector('[class*="-fc-burn-veil"]');
    if (staticVeil) staticVeil.style.opacity = '0';
    backEl.appendChild(burnCanvas);

    // Dynamic full-card bloom sheen overlays on both back and front (peaks at burn finish, carries through flip, fades softly)
    const frontEl = innerEl.querySelector(`.${edition.ui}-tarot-front`);
    const tierCls = rarity === 'SSR' ? 'tier-ssr' : (rarity === 'SR' ? 'tier-sr' : 'tier-r');
    const makeBloom = parent => {
        if (!parent) return null;
        const el = document.createElement('div');
        el.className = `${edition.ui}-fc-bloom-sheen ${tierCls}`;
        el.style.opacity = '0';
        parent.appendChild(el);
        return el;
    };
    const makeSweep = parent => {
        if (!parent) return null;
        const el = document.createElement('div');
        el.className = `${edition.ui}-fc-foil-sweep ${tierCls}`;
        el.style.opacity = '0';
        parent.appendChild(el);
        return el;
    };
    const backBloom = makeBloom(backEl);
    const frontBloom = makeBloom(frontEl);
    const frontSweep = makeSweep(frontEl);

    // Take full, uninterrupted control of card transform (zero competing CSS transitions/animations)
    innerEl.style.transition = 'none';
    innerEl.style.willChange = 'transform';

    let rafId = 0;
    let disposed = false;
    let backRevealedFired = false;
    let flipMidFired = false;
    let settledFired = false;
    let lastTs = performance.now();
    const startTs = lastTs;

    const cleanup = (restoreTransform = true) => {
        if (disposed) return;
        disposed = true;
        if (rafId) cancelAnimationFrame(rafId);
        burnCanvas.remove();
        localAshCanvas?.remove();
        backBloom?.remove();
        frontBloom?.remove();
        frontSweep?.remove();
        if (restoreTransform) {
            innerEl.style.transform = '';
            innerEl.style.transition = '';
            innerEl.style.willChange = '';
        }
        if (haloEl) {
            haloEl.style.opacity = '';
            haloEl.style.transform = '';
        }
        onDisposeSelf?.();
    };
    let onDisposeSelf = null;
    const cancelHandle = () => cleanup(true);
    const unregister = registerCleanup?.(cancelHandle);
    if (typeof unregister === 'function') onDisposeSelf = unregister;

    const emitAshAt = (gx, gy, count = 1) => {
        if (stageEngine && stageEngine.canvas) {
            const cr = stageEngine.canvas.getBoundingClientRect();
            const br = backEl.getBoundingClientRect();
            const sx = (br.left - cr.left) + (gx / gridW) * br.width;
            const sy = (br.top - cr.top) + (gy / gridH) * br.height;
            stageEngine.spawnAshFlakes(sx, sy, count, rarity);
        } else if (localAshCtx && localAsh.length < 44) {
            const lx = localPad + (gx / gridW) * cssW;
            const ly = localPad + (gy / gridH) * cssH;
            for (let k = 0; k < count; k++) {
                const isEmber = Math.random() < 0.36;
                localAsh.push({
                    x: lx + (Math.random() - 0.5) * 6,
                    y: ly + (Math.random() - 0.5) * 4,
                    vx: (Math.random() - 0.5) * 42 + (lx < localPad + cssW * 0.5 ? -18 : 18),
                    vy: -(34 + Math.random() * 68),
                    rot: Math.random() * Math.PI * 2,
                    vrot: (Math.random() - 0.5) * 7,
                    size: isEmber ? (1.4 + Math.random() * 1.8) : (3.2 + Math.random() * 4.4),
                    life: 0,
                    maxLife: isEmber ? (0.45 + Math.random() * 0.35) : (0.75 + Math.random() * 0.55),
                    phase: Math.random() * 6.28,
                    isEmber,
                });
            }
        }
    };

    const step = now => {
        if (disposed) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        const elapsed = now - startTs;
        const totalU = Math.min(1, elapsed / totalMs);
        const totalSmooth = smootherstep(totalU);

        // 1) Organic burning paper canvas (0 -> burnMs)
        const burnRaw = Math.min(1, elapsed / Math.max(200, burnMs));
        if (burnRaw < 1) {
            const burnEase = burnRaw < 0.45
                ? (1.35 * burnRaw * burnRaw + 0.32 * burnRaw)
                : (1 - Math.pow(1 - burnRaw, 1.7) * 0.48);
            const threshold = -0.05 + Math.min(1.22, burnEase * 1.27);
            const flick = Math.sin(now * 0.026) * 0.011;
            let emitted = 0;

            for (let i = 0, px = 0; i < field.length; i++, px += 4) {
                const d = field[i] - threshold;
                if (d < 0) {
                    outData[px + 3] = 0;
                    continue;
                }
                if (d < 0.044 + flick) {
                    const k = d / Math.max(0.01, 0.044 + flick);
                    outData[px] = 255;
                    outData[px + 1] = Math.round(244 - k * 145);
                    outData[px + 2] = Math.round(190 - k * 170);
                    outData[px + 3] = 252;
                    if (emitted < 5 && (i & 63) === ((Math.floor(now) & 63)) && Math.random() < 0.45) {
                        emitAshAt(i % gridW, Math.floor(i / gridW), 1);
                        emitted += 1;
                    }
                } else if (d < 0.10) {
                    const k = (d - 0.044) / 0.056;
                    outData[px] = Math.round(156 * (1 - k) + 11 * k);
                    outData[px + 1] = Math.round(28 * (1 - k) + 8 * k);
                    outData[px + 2] = Math.round(6 * (1 - k) + 8 * k);
                    outData[px + 3] = 255;
                } else {
                    outData[px] = srcPixels[px];
                    outData[px + 1] = srcPixels[px + 1];
                    outData[px + 2] = srcPixels[px + 2];
                    outData[px + 3] = 255;
                }
            }
            wctx.putImageData(outImg, 0, 0);
            ctx.clearRect(0, 0, cssW, cssH);
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(workCanvas, 0, 0, cssW, cssH);
        } else if (!backRevealedFired) {
            backRevealedFired = true;
            ctx.clearRect(0, 0, cssW, cssH);
            burnCanvas.remove();
            onBackRevealed?.();
        }

        // 2) Render local unclipped flying ash flakes (inline fan fallback)
        if (localAshCtx) {
            localAshCtx.clearRect(0, 0, localAshCanvas.width, localAshCanvas.height);
            for (let i = localAsh.length - 1; i >= 0; i--) {
                const a = localAsh[i];
                a.life += dt;
                if (a.life >= a.maxLife) { localAsh.splice(i, 1); continue; }
                const t = a.life / a.maxLife;
                a.x += (a.vx + Math.sin(a.life * 5.2 + a.phase) * 24) * dt;
                a.y += a.vy * dt;
                a.vx *= Math.pow(0.95, dt * 60);
                a.rot += a.vrot * dt;
                const alpha = Math.max(0, 1 - t);
                localAshCtx.save();
                localAshCtx.translate(a.x, a.y);
                localAshCtx.rotate(a.rot);
                if (a.isEmber) {
                    localAshCtx.globalAlpha = alpha;
                    localAshCtx.fillStyle = t < 0.4 ? '#ffe9a6' : '#ff6f1c';
                    localAshCtx.beginPath();
                    localAshCtx.arc(0, 0, a.size * (1 - t * 0.4), 0, Math.PI * 2);
                    localAshCtx.fill();
                } else {
                    const curl = 0.35 + 0.65 * Math.abs(Math.cos(a.life * 7.5 + a.phase));
                    localAshCtx.globalAlpha = alpha * 0.92;
                    localAshCtx.fillStyle = '#1b1617';
                    localAshCtx.beginPath();
                    localAshCtx.ellipse(0, 0, a.size, a.size * 0.46 * curl, 0, 0, Math.PI * 2);
                    localAshCtx.fill();
                    if (t < 0.42) {
                        localAshCtx.strokeStyle = `rgba(255, 114, 28, ${((1 - t / 0.42) * 0.9).toFixed(3)})`;
                        localAshCtx.lineWidth = 1;
                        localAshCtx.stroke();
                    }
                }
                localAshCtx.restore();
            }
        }

        // 3) Single C² continuous transform (ZERO shake, ZERO pause, ZERO seam!)
        const flipU = elapsed <= flipStartMs ? 0 : Math.min(1, (elapsed - flipStartMs) / Math.max(120, flipDurMs));
        const flipSmooth = smootherstep(flipU);
        const rotY = 180 * flipSmooth;
        const rotX = 7.5 * Math.sin(Math.PI * flipSmooth);
        const liftY = -12 * Math.sin(Math.PI * totalSmooth);
        const scale = 1 + 0.08 * Math.sin(Math.PI * totalSmooth);
        innerEl.style.transform = `translate3d(0, ${liftY.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;

        // 4) Strictly continuous C¹ full-card bloom curve (ZERO step jumps!):
        //    - During burn (0->burnMs): smoothly ramps 0 -> 1.0 as '?' ash disappears
        //    - Across flip (burnMs->totalMs): glides gently 1.0 -> 0.78 carrying light onto the front
        //    - After landing (totalMs->totalMs+1350ms): silky exponential afterglow decay 0.78 -> 0
        let bloom = 0;
        if (elapsed < burnMs) {
            bloom = smootherstep(elapsed / Math.max(200, burnMs));
        } else if (elapsed < totalMs) {
            const f = smootherstep((elapsed - burnMs) / Math.max(100, totalMs - burnMs));
            bloom = 1.0 - f * 0.22;
        } else {
            const d = Math.min(1, (elapsed - totalMs) / fadeOutMs);
            bloom = 0.78 * Math.pow(1 - d, 2.4) * (1 - 0.15 * smootherstep(d));
        }
        const backMix = elapsed < burnMs ? (0.72 + 0.28 * Math.min(1, elapsed / Math.max(1, burnMs))) : 1.0;
        if (backBloom) backBloom.style.opacity = (bloom * backMix).toFixed(3);
        if (frontBloom) frontBloom.style.opacity = (bloom * 0.92).toFixed(3);

        // Diagonal specular foil sweep gliding cleanly across the card front as it reveals & settles
        if (frontSweep) {
            const sweepStart = flipStartMs + flipDurMs * 0.35;
            const sweepDur = 920;
            if (elapsed <= sweepStart || elapsed >= sweepStart + sweepDur) {
                frontSweep.style.opacity = '0';
            } else {
                const su = (elapsed - sweepStart) / sweepDur;
                const ss = smootherstep(su);
                const xPct = -135 + ss * 270;
                const sAlpha = Math.sin(Math.PI * su) * 0.85;
                frontSweep.style.opacity = sAlpha.toFixed(3);
                frontSweep.style.transform = `translate3d(${xPct.toFixed(1)}%, 0, 0) skewX(-24deg)`;
            }
        }

        if (haloEl) {
            const haloLevel = Math.min(0.36, bloom * 0.36);
            const haloScale = 0.78 + bloom * 0.56;
            haloEl.style.opacity = haloLevel.toFixed(3);
            haloEl.style.transform = `scale(${haloScale.toFixed(3)})`;
        }

        if (!flipMidFired && rotY >= 90) {
            flipMidFired = true;
            onFlipMidpoint?.();
        }

        if (!settledFired && totalU >= 1) {
            settledFired = true;
            onSettled?.();
            // Hand transform back cleanly to final .is-flipped CSS state while bloom continues fading smoothly
            innerEl.style.transform = '';
            innerEl.style.transition = '';
            innerEl.style.willChange = '';
        }

        if (elapsed < endWithFadeMs || (localAshCtx && localAsh.length > 0 && elapsed < endWithFadeMs + 150)) {
            rafId = requestAnimationFrame(step);
        } else {
            cleanup(false);
        }
    };

    rafId = requestAnimationFrame(step);
    return cancelHandle;
}

const TIER_META = Object.freeze({
    R: {
        code: 'R',
        cls: 'tier-r',
        crestTitle: '星灯蓝徽',
        tierTag: '轻度变数',
        omenTitle: '星灯微明',
        omenSub: '一缕轻巧的变数悄然落入局中',
        colorPrimary: '#5ea8ff',
        colorSecondary: '#c4e0ff',
        colorGlow: 'rgba(94, 168, 255, 0.82)',
    },
    SR: {
        code: 'SR',
        cls: 'tier-sr',
        crestTitle: '月龛紫徽',
        tierTag: '中度漩涡',
        omenTitle: '月龛潮涌',
        omenSub: '暗流改道，一股打破常规的力量正在成形',
        colorPrimary: '#b08fff',
        colorSecondary: '#e8dcff',
        colorGlow: 'rgba(164, 132, 250, 0.88)',
    },
    SSR: {
        code: 'SSR',
        cls: 'tier-ssr',
        crestTitle: '炽日冠徽',
        tierTag: '重度异数',
        omenTitle: '炽日降临',
        omenSub: '稀有法则撕开既定剧本，重塑命运走向',
        colorPrimary: '#f0c975',
        colorSecondary: '#fff1c2',
        colorGlow: 'rgba(240, 201, 117, 0.95)',
    },
});

function getTierMeta(rarity) {
    return TIER_META[rarity] || TIER_META.R;
}

function prefersReducedMotion() {
    try {
        return Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    } catch {
        return false;
    }
}

function isCoarsePointer() {
    try {
        return Boolean(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches);
    } catch {
        return false;
    }
}

function getHighestRarity(drawList = []) {
    if (!Array.isArray(drawList) || drawList.length === 0) return 'R';
    if (drawList.some(d => d?.rarity === 'SSR')) return 'SSR';
    if (drawList.some(d => d?.rarity === 'SR')) return 'SR';
    return 'R';
}

// ==================== Lightweight 2D Canvas Particle & Shockwave Engine ====================

class FateParticleEngine {
    constructor(canvas) {
        this.canvas = canvas || null;
        this.ctx = null;
        this.width = 0;
        this.height = 0;
        this.dpr = 1;
        this.particles = [];
        this.shockwaves = [];
        this.beams = [];
        this.rafId = null;
        this.lastTs = 0;
        this.ambientActive = false;
        this.ambientTimer = 0;
        this.disposed = false;

        try {
            if (this.canvas && typeof this.canvas.getContext === 'function') {
                this.ctx = this.canvas.getContext('2d');
            }
        } catch {
            this.ctx = null;
        }
        this.resize();
    }

    isReady() {
        return Boolean(
            !this.disposed
            && this.ctx
            && this.canvas
            && typeof requestAnimationFrame === 'function'
            && !prefersReducedMotion()
        );
    }

    resize() {
        if (!this.canvas || !this.ctx) return;
        const rect = typeof this.canvas.getBoundingClientRect === 'function'
            ? this.canvas.getBoundingClientRect()
            : { width: 0, height: 0 };
        const w = Math.max(1, Math.floor(rect.width || this.canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 960)));
        const h = Math.max(1, Math.floor(rect.height || this.canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 640)));
        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        if (w === this.width && h === this.height && dpr === this.dpr) return;
        this.width = w;
        this.height = h;
        this.dpr = dpr;
        this.canvas.width = Math.floor(w * dpr);
        this.canvas.height = Math.floor(h * dpr);
        if (typeof this.ctx.setTransform === 'function') {
            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
    }

    pushParticle(p) {
        if (this.particles.length >= MAX_PARTICLES) {
            this.particles.shift();
        }
        this.particles.push(p);
    }

    ensureLoop() {
        if (!this.isReady() || this.rafId !== null) return;
        this.lastTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const tick = now => {
            if (this.disposed) {
                this.rafId = null;
                return;
            }
            const dt = Math.min(0.05, Math.max(0.008, (now - this.lastTs) / 1000));
            this.lastTs = now;
            this.step(dt);
            this.draw();
            if (this.particles.length > 0 || this.shockwaves.length > 0 || this.beams.length > 0 || this.ambientActive) {
                this.rafId = requestAnimationFrame(tick);
            } else {
                this.rafId = null;
            }
        };
        this.rafId = requestAnimationFrame(tick);
    }

    setAmbientEmbers(active) {
        this.ambientActive = Boolean(active) && this.isReady();
        if (this.ambientActive) this.ensureLoop();
    }

    spawnImplode(cx, cy, count = 34, color = '#f0c975') {
        if (!this.isReady()) return;
        this.resize();
        const n = Math.min(count, 42);
        for (let i = 0; i < n; i++) {
            const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.4;
            const dist = 120 + Math.random() * Math.min(this.width, this.height) * 0.34;
            const x = cx + Math.cos(angle) * dist;
            const y = cy + Math.sin(angle) * dist;
            this.pushParticle({
                kind: 'implode',
                x, y,
                tx: cx, ty: cy,
                vx: -Math.sin(angle) * (40 + Math.random() * 55),
                vy: Math.cos(angle) * (40 + Math.random() * 55),
                size: 1.4 + Math.random() * 2.4,
                color: i % 3 === 0 ? '#fff4d2' : color,
                life: 0,
                maxLife: 0.44 + Math.random() * 0.16,
                alpha: 0.95,
            });
        }
        this.shockwaves.push({
            x: cx, y: cy,
            r: Math.min(this.width, this.height) * 0.28,
            targetR: 18,
            color,
            lineWidth: 2,
            life: 0,
            maxLife: 0.52,
        });
        this.ensureLoop();
    }

    spawnMeteor(rarity = 'R') {
        if (!this.isReady()) return;
        this.resize();
        const meta = getTierMeta(rarity);
        const cx = this.width * 0.5;
        const cy = this.height * 0.46;
        const sx = this.width * 0.12;
        const sy = this.height * 0.08;
        this.beams.push({
            sx, sy,
            ex: cx, ey: cy,
            color: meta.colorPrimary,
            core: meta.colorSecondary,
            life: 0,
            maxLife: 0.46,
        });
        this.shockwaves.push({
            x: cx, y: cy,
            r: 12,
            targetR: Math.min(this.width, this.height) * (rarity === 'SSR' ? 0.52 : 0.38),
            color: meta.colorPrimary,
            lineWidth: rarity === 'SSR' ? 3.2 : 2.2,
            life: 0,
            maxLife: 0.58,
        });
        const burstCount = rarity === 'SSR' ? 36 : (rarity === 'SR' ? 28 : 20);
        for (let i = 0; i < burstCount; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 90 + Math.random() * 240;
            this.pushParticle({
                kind: 'spark',
                x: cx, y: cy,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                drag: 0.94,
                gravity: 22,
                size: 1.6 + Math.random() * 2.6,
                color: i % 3 === 0 ? meta.colorSecondary : meta.colorPrimary,
                life: 0,
                maxLife: 0.5 + Math.random() * 0.35,
                alpha: 1,
            });
        }
        this.ensureLoop();
    }

    spawnSsrFracture() {
        if (!this.isReady()) return;
        this.resize();
        const cx = this.width * 0.5;
        const cy = this.height * 0.46;
        // Double molten-gold shockwaves
        this.shockwaves.push({
            x: cx, y: cy,
            r: 14,
            targetR: Math.min(this.width, this.height) * 0.62,
            color: '#f0c975',
            lineWidth: 4,
            life: 0,
            maxLife: 0.72,
        });
        this.shockwaves.push({
            x: cx, y: cy,
            r: 8,
            targetR: Math.min(this.width, this.height) * 0.42,
            color: '#fff3c4',
            lineWidth: 2,
            life: 0,
            maxLife: 0.52,
        });
        // Gold shards + tumbling foil leaves
        for (let i = 0; i < 42; i++) {
            const isFoil = i >= 22;
            const ang = Math.random() * Math.PI * 2;
            const spd = isFoil ? (70 + Math.random() * 190) : (140 + Math.random() * 320);
            this.pushParticle({
                kind: isFoil ? 'foil' : 'spark',
                x: cx + (Math.random() - 0.5) * 24,
                y: cy + (Math.random() - 0.5) * 24,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - (isFoil ? 75 : 20),
                drag: isFoil ? 0.96 : 0.93,
                gravity: isFoil ? 95 : 40,
                size: isFoil ? (4 + Math.random() * 4.5) : (2 + Math.random() * 3),
                rot: Math.random() * Math.PI * 2,
                vrot: (Math.random() - 0.5) * 9,
                color: i % 4 === 0 ? '#fff6d6' : (i % 5 === 0 ? '#ffd778' : '#f0c975'),
                life: 0,
                maxLife: isFoil ? (1.1 + Math.random() * 0.75) : (0.55 + Math.random() * 0.4),
                alpha: 1,
            });
        }
        this.ensureLoop();
    }

    spawnAshFlakes(x, y, count = 2, rarity = 'R') {
        if (!this.isReady()) return;
        this.resize();
        const cx = this.width * 0.5;
        for (let i = 0; i < count; i++) {
            const isEmber = Math.random() < 0.36;
            const outDir = x < cx ? -1 : 1;
            this.pushParticle({
                kind: isEmber ? 'ember' : 'ash',
                x: x + (Math.random() - 0.5) * 8,
                y: y + (Math.random() - 0.5) * 6,
                vx: outDir * (12 + Math.random() * 38) + (Math.random() - 0.5) * 28,
                vy: -(42 + Math.random() * 82),
                drag: 0.97,
                gravity: isEmber ? -12 : -6,
                size: isEmber ? (1.6 + Math.random() * 2.0) : (3.8 + Math.random() * 5.2),
                rot: Math.random() * Math.PI * 2,
                vrot: (Math.random() - 0.5) * 7.5,
                phase: Math.random() * 6.28,
                color: isEmber
                    ? (rarity === 'SSR' ? '#ffe596' : '#ff8a2b')
                    : (Math.random() < 0.5 ? '#231c1e' : '#312829'),
                life: 0,
                maxLife: isEmber ? (0.55 + Math.random() * 0.45) : (0.95 + Math.random() * 0.75),
                alpha: 0.95,
            });
        }
        this.ensureLoop();
    }

    spawnFlipBurst(x, y, rarity = 'R') {
        if (!this.isReady()) return;
        this.resize();
        const meta = getTierMeta(rarity);
        const count = rarity === 'SSR' ? 32 : (rarity === 'SR' ? 22 : 14);
        this.shockwaves.push({
            x, y,
            r: 10,
            targetR: rarity === 'SSR' ? 148 : (rarity === 'SR' ? 112 : 84),
            color: meta.colorPrimary,
            lineWidth: rarity === 'SSR' ? 3 : 2,
            life: 0,
            maxLife: rarity === 'SSR' ? 0.58 : 0.42,
        });
        if (rarity === 'SSR') {
            this.shockwaves.push({
                x, y,
                r: 6,
                targetR: 96,
                color: '#fff4cf',
                lineWidth: 1.6,
                life: 0,
                maxLife: 0.4,
            });
        }
        for (let i = 0; i < count; i++) {
            const isFoil = rarity === 'SSR' && i >= 18;
            const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
            const spd = (rarity === 'SSR' ? 110 : 75) + Math.random() * (rarity === 'SSR' ? 190 : 120);
            this.pushParticle({
                kind: isFoil ? 'foil' : 'spark',
                x, y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - (isFoil ? 40 : 10),
                drag: 0.93,
                gravity: isFoil ? 85 : 30,
                size: isFoil ? (3.5 + Math.random() * 3.5) : (1.5 + Math.random() * 2.5),
                rot: Math.random() * Math.PI * 2,
                vrot: (Math.random() - 0.5) * 8,
                color: i % 3 === 0 ? meta.colorSecondary : meta.colorPrimary,
                life: 0,
                maxLife: isFoil ? (0.9 + Math.random() * 0.55) : (0.45 + Math.random() * 0.32),
                alpha: 1,
            });
        }
        this.ensureLoop();
    }

    step(dt) {
        if (this.ambientActive) {
            this.ambientTimer += dt;
            if (this.ambientTimer >= 0.16 && this.particles.length < 28) {
                this.ambientTimer = 0;
                this.pushParticle({
                    kind: 'ember',
                    x: this.width * (0.12 + Math.random() * 0.76),
                    y: this.height * (0.65 + Math.random() * 0.32),
                    vx: (Math.random() - 0.5) * 18,
                    vy: -(24 + Math.random() * 38),
                    size: 1.3 + Math.random() * 2.1,
                    color: Math.random() > 0.4 ? '#f0c975' : '#fff0be',
                    life: 0,
                    maxLife: 1.8 + Math.random() * 1.4,
                    alpha: 0.78,
                });
            }
        }

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life += dt;
            if (p.life >= p.maxLife) {
                this.particles.splice(i, 1);
                continue;
            }
            const t = p.life / p.maxLife;
            if (p.kind === 'implode') {
                const pull = 7.5 + t * 14;
                p.vx += (p.tx - p.x) * pull * dt;
                p.vy += (p.ty - p.y) * pull * dt;
                p.vx *= 0.9;
                p.vy *= 0.9;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
            } else if (p.kind === 'ember') {
                p.x += (p.vx + Math.sin(p.life * 3.5 + i) * 10) * dt;
                p.y += p.vy * dt;
            } else if (p.kind === 'ash') {
                const drag = Math.pow(p.drag || 0.97, dt * 60);
                p.vx *= drag;
                p.x += (p.vx + Math.sin(p.life * 4.8 + (p.phase || i)) * 28) * dt;
                p.y += p.vy * dt;
                p.rot = (p.rot || 0) + (p.vrot || 4) * dt;
            } else {
                const drag = Math.pow(p.drag || 0.94, dt * 60);
                p.vx *= drag;
                p.vy = p.vy * drag + (p.gravity || 0) * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                if (p.kind === 'foil') p.rot += (p.vrot || 4) * dt;
            }
        }

        for (let i = this.shockwaves.length - 1; i >= 0; i--) {
            const s = this.shockwaves[i];
            s.life += dt;
            if (s.life >= s.maxLife) {
                this.shockwaves.splice(i, 1);
            }
        }

        for (let i = this.beams.length - 1; i >= 0; i--) {
            const b = this.beams[i];
            b.life += dt;
            if (b.life >= b.maxLife) {
                this.beams.splice(i, 1);
            }
        }
    }

    draw() {
        if (!this.ctx) return;
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        // Meteor beams
        for (const b of this.beams) {
            const t = b.life / b.maxLife;
            const headT = Math.min(1, t * 2.1);
            const tailT = Math.max(0, t * 1.65 - 0.55);
            const hx = b.sx + (b.ex - b.sx) * headT;
            const hy = b.sy + (b.ey - b.sy) * headT;
            const tx = b.sx + (b.ex - b.sx) * tailT;
            const ty = b.sy + (b.ey - b.sy) * tailT;
            const alpha = Math.max(0, 1 - t);
            ctx.save();
            ctx.globalAlpha = alpha;
            const grad = ctx.createLinearGradient(tx, ty, hx, hy);
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(0.65, b.color);
            grad.addColorStop(1, b.core);
            ctx.strokeStyle = grad;
            ctx.lineWidth = 5 * (1 - t * 0.45);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(hx, hy);
            ctx.stroke();

            ctx.fillStyle = b.core;
            ctx.beginPath();
            ctx.arc(hx, hy, 5.5 * (1 - t * 0.5), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Expanding / collapsing shockwaves
        for (const s of this.shockwaves) {
            const t = s.life / s.maxLife;
            const ease = 1 - Math.pow(1 - t, 3);
            const curR = s.r + (s.targetR - s.r) * ease;
            const alpha = Math.max(0, (1 - t) * 0.85);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = s.color;
            ctx.lineWidth = Math.max(0.6, s.lineWidth * (1 - t * 0.65));
            ctx.beginPath();
            ctx.arc(s.x, s.y, Math.max(1, curR), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        // Particles
        for (const p of this.particles) {
            const t = p.life / p.maxLife;
            const fade = p.kind === 'ember'
                ? Math.sin(t * Math.PI) * (p.alpha || 0.75)
                : Math.max(0, (1 - t) * (p.alpha || 1));
            if (fade <= 0.01) continue;
            ctx.save();
            ctx.globalAlpha = fade;
            ctx.fillStyle = p.color;
            if (p.kind === 'ash') {
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot || 0);
                const curl = 0.32 + 0.68 * Math.abs(Math.cos(p.life * 7 + (p.phase || 0)));
                ctx.beginPath();
                ctx.ellipse(0, 0, p.size, p.size * 0.45 * curl, 0, 0, Math.PI * 2);
                ctx.fill();
                if (t < 0.42) {
                    ctx.strokeStyle = `rgba(255, 118, 28, ${((1 - t / 0.42) * 0.92).toFixed(3)})`;
                    ctx.lineWidth = 1.1;
                    ctx.stroke();
                }
            } else if (p.kind === 'foil') {
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot || 0);
                const w = p.size;
                const h = p.size * (0.45 + 0.45 * Math.abs(Math.cos(p.life * 9)));
                ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
            } else {
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size * (1 - t * 0.35), 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    clear() {
        this.particles.length = 0;
        this.shockwaves.length = 0;
        this.beams.length = 0;
        this.ambientActive = false;
        if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        if (this.ctx) {
            try { this.ctx.clearRect(0, 0, this.width, this.height); } catch { /* noop */ }
        }
    }

    dispose() {
        this.disposed = true;
        this.clear();
        this.canvas = null;
        this.ctx = null;
    }
}

// ==================== Harmonic Web Audio Synthesizer (Opt-In) ====================

class FateAudioSynth {
    constructor(isEnabled) {
        this.isEnabled = isEnabled;
        this.ac = null;
    }

        ensureContext() {
        if (!this.isEnabled()) return null;
        try {
            const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
            if (!AudioCtx) return null;
            if (!this.ac || this.ac.state === 'closed') {
                this.ac = new AudioCtx();
            }
            if (this.ac.state === 'suspended' && typeof this.ac.resume === 'function') {
                void this.ac.resume().catch(() => {});
            }
            return this.ac;
        } catch {
            return null;
        }
    }

    unlock() {
        this.ensureContext();
    }

    tone(ac, { freq, endFreq = null, type = 'sine', start = 0, dur = 0.2, gain = 0.04 }) {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        if (endFreq && endFreq !== freq) {
            osc.frequency.exponentialRampToValueAtTime(endFreq, start + dur * 0.72);
        }
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(gain, start + Math.min(0.025, dur * 0.2));
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(g);
        g.connect(ac.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
    }

    play(kind = 'flip-r') {
        const ac = this.ensureContext();
        if (!ac) return;
        try {
            const t = ac.currentTime;
            if (kind === 'summon') {
                this.tone(ac, { freq: 146.83, endFreq: 220, type: 'triangle', start: t, dur: 0.45, gain: 0.045 });
                this.tone(ac, { freq: 293.66, endFreq: 440, type: 'sine', start: t + 0.06, dur: 0.42, gain: 0.03 });
            } else if (kind === 'omen-r') {
                this.tone(ac, { freq: 523.25, type: 'sine', start: t, dur: 0.35, gain: 0.035 });
                this.tone(ac, { freq: 783.99, type: 'sine', start: t + 0.06, dur: 0.32, gain: 0.022 });
            } else if (kind === 'omen-sr') {
                [392, 493.88, 587.33].forEach((f, idx) => {
                    this.tone(ac, { freq: f, type: 'triangle', start: t + idx * 0.055, dur: 0.46, gain: 0.032 });
                });
            } else if (kind === 'omen-ssr-crack') {
                // Cyan shimmer followed by radiant molten-gold chord
                this.tone(ac, { freq: 440, endFreq: 466.16, type: 'triangle', start: t, dur: 0.24, gain: 0.03 });
                [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
                    this.tone(ac, { freq: f, type: idx === 0 ? 'triangle' : 'sine', start: t + 0.26 + idx * 0.045, dur: 0.72, gain: 0.042 });
                });
            } else if (kind === 'deal') {
                this.tone(ac, { freq: 360, endFreq: 240, type: 'triangle', start: t, dur: 0.075, gain: 0.022 });
            } else if (kind === 'flip-ssr') {
                [523.25, 659.25, 783.99, 987.77, 1174.66].forEach((f, idx) => {
                    this.tone(ac, { freq: f, type: idx < 2 ? 'triangle' : 'sine', start: t + idx * 0.04, dur: 0.62, gain: 0.038 });
                });
            } else if (kind === 'flip-sr') {
                this.tone(ac, { freq: 493.88, type: 'triangle', start: t, dur: 0.34, gain: 0.034 });
                this.tone(ac, { freq: 739.99, type: 'sine', start: t + 0.045, dur: 0.36, gain: 0.028 });
            } else if (kind === 'confirm') {
                this.tone(ac, { freq: 196, endFreq: 130.81, type: 'triangle', start: t, dur: 0.16, gain: 0.048 });
                this.tone(ac, { freq: 587.33, type: 'sine', start: t + 0.05, dur: 0.42, gain: 0.032 });
                this.tone(ac, { freq: 880, type: 'sine', start: t + 0.11, dur: 0.45, gain: 0.024 });
            } else {
                this.tone(ac, { freq: 440, endFreq: 523.25, type: 'sine', start: t, dur: 0.16, gain: 0.028 });
            }
        } catch { /* silent fallback */ }
    }
}

// ==================== Collector-Grade Inline SVG Builders ====================

function buildAstrolabeSvg(clsPrefix) {
    return `
        <svg class="${clsPrefix}-astro-svg" viewBox="0 0 260 260" aria-hidden="true">
            <defs>
                <radialGradient id="${clsPrefix}-core-glow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stop-color="currentColor" stop-opacity="0.9"/>
                    <stop offset="45%" stop-color="currentColor" stop-opacity="0.24"/>
                    <stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
                </radialGradient>
            </defs>
            <circle cx="130" cy="130" r="118" fill="url(#${clsPrefix}-core-glow)" opacity="0.28"/>
            <g class="${clsPrefix}-astro-ring-outer">
                <circle cx="130" cy="130" r="114" fill="none" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.55"/>
                <circle cx="130" cy="130" r="106" fill="none" stroke="currentColor" stroke-width="0.8" stroke-opacity="0.4" stroke-dasharray="2 6"/>
                <path d="M130 12 L134 22 L130 26 L126 22 Z M130 248 L134 238 L130 234 L126 238 Z M12 130 L22 126 L26 130 L22 134 Z M248 130 L238 126 L234 130 L238 134 Z" fill="currentColor" opacity="0.85"/>
                <circle cx="130" cy="130" r="96" fill="none" stroke="currentColor" stroke-width="1" stroke-opacity="0.32" stroke-dasharray="18 8 3 8"/>
            </g>
            <g class="${clsPrefix}-astro-ring-mid">
                <circle cx="130" cy="130" r="78" fill="none" stroke="currentColor" stroke-width="1.35" stroke-opacity="0.72"/>
                <polygon points="130,52 197.5,169 62.5,169" fill="none" stroke="currentColor" stroke-width="0.95" stroke-opacity="0.46"/>
                <polygon points="130,208 62.5,91 197.5,91" fill="none" stroke="currentColor" stroke-width="0.95" stroke-opacity="0.36"/>
                <circle cx="130" cy="52" r="3.2" fill="currentColor"/>
                <circle cx="197.5" cy="169" r="3.2" fill="currentColor"/>
                <circle cx="62.5" cy="169" r="3.2" fill="currentColor"/>
            </g>
            <g class="${clsPrefix}-astro-ring-inner">
                <circle cx="130" cy="130" r="44" fill="none" stroke="currentColor" stroke-width="1.4" stroke-opacity="0.85"/>
                <circle cx="130" cy="130" r="35" fill="none" stroke="currentColor" stroke-width="0.75" stroke-opacity="0.55" stroke-dasharray="3 4"/>
                <path d="M130 88 L136 124 L172 130 L136 136 L130 172 L124 136 L88 130 L124 124 Z" fill="currentColor" opacity="0.9"/>
                <circle cx="130" cy="130" r="9" fill="#fff7dc" opacity="0.95"/>
            </g>
        </svg>
    `;
}

function buildTierCrestSvg(rarity) {
    if (rarity === 'SSR') {
        return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><path d="M12 2 L13.4 6.6 M12 17.4 L12 22 M2 12 L6.6 12 M17.4 12 L22 12 M4.9 4.9 L8.1 8.1 M15.9 15.9 L19.1 19.1 M19.1 4.9 L15.9 8.1 M8.1 15.9 L4.9 19.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
    }
    if (rarity === 'SR') {
        return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.2 4.2 A8 8 0 1 0 19.8 16.4 A6.2 6.2 0 1 1 15.2 4.2 Z" fill="currentColor"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 L14.1 9.9 L21.5 12 L14.1 14.1 L12 21.5 L9.9 14.1 L2.5 12 L9.9 9.9 Z" fill="currentColor"/></svg>`;
}

function buildWaxSealSvg(unlocked) {
    if (unlocked) {
        return `
            <svg viewBox="0 0 44 44" aria-hidden="true">
                <circle cx="22" cy="22" r="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 3"/>
                <circle cx="22" cy="22" r="14.5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.4"/>
                <path d="M22 11 L24.8 19.2 L33 22 L24.8 24.8 L22 33 L19.2 24.8 L11 22 L19.2 19.2 Z" fill="currentColor"/>
            </svg>
        `;
    }
    return `
        <svg viewBox="0 0 44 44" aria-hidden="true">
            <path d="M22 3 L26.5 5.4 L31.6 5.2 L34.4 9.5 L38.8 12.2 L38.6 17.3 L41 22 L38.6 26.7 L38.8 31.8 L34.4 34.5 L31.6 38.8 L26.5 38.6 L22 41 L17.5 38.6 L12.4 38.8 L9.6 34.5 L5.2 31.8 L5.4 26.7 L3 22 L5.4 17.3 L5.2 12.2 L9.6 9.5 L12.4 5.2 L17.5 5.4 Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.3"/>
            <circle cx="22" cy="22" r="12.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-opacity="0.75"/>
            <circle cx="22" cy="19.5" r="3.4" fill="none" stroke="currentColor" stroke-width="1.6"/>
            <path d="M20.4 22.8 L19.4 28.5 L24.6 28.5 L23.6 22.8 Z" fill="currentColor"/>
        </svg>
    `;
}

// ==================== Controller Factory ====================

export function createFateCardsController(deps) {
    const P = deps?.prefix || edition.ui;
    const {
        getContext,
        getSettings,
        saveSettings,
        saveChatMeta,
        ensureChatStore,
        getModalRoot,
        getActiveTab,
        showTopToast,
        renderOverviewAndOrb,
        escapeHtml,
        renderParamHelpBtn,
        showSettledAnchors = false,
        getCommittedWords = null,
        getCodex = null,
        saveCodex = null,
        onJumpToAccrualSettings = null,
    } = deps;

    const synth = new FateAudioSynth(() => Boolean(getSettings()?.fateSoundEnabled));
    let memoryCodex = ensureFateCodex(null);

    let peekBackIds = new Set();
    let burningCardIds = new Set();
    let activeBurnCleanups = new Set();
    let inlineShowcaseCardId = '';
    let inlineShowcaseEl = null;
    let overlayEl = null;
    let particleEngine = null;
    let ceremonyTimers = [];
    let dominoTimers = [];
    let ceremonyPhase = 'idle'; // 'idle' | 'summon' | 'omen' | 'crack' | 'deal' | 'interactive'
    let ceremonyShowcaseCardId = '';
    let showcaseViewMode = 'art'; // 'art' | 'text' | 'back'
    let showcaseTargetHint = '';
    let helpPopoverMode = null; // null | 'accrual' | 'guide'
    let codexOpen = false;
    let codexPool = FATE_POOLS.ARCANA_150;
    let codexSuit = 'ALL';
    let codexFilter = 'ALL'; // 'ALL' | 'R' | 'SR' | 'SSR' | 'UNLOCKED' | 'EXPERIENCED'
    let codexShowcaseOnly = false;
    let inlineDrawSig = '';
    let resizeHandler = null;
    let escHandler = null;

    function readCodex() {
        const raw = typeof getCodex === 'function' ? getCodex() : memoryCodex;
        const safe = ensureFateCodex(raw);
        memoryCodex = safe;
        return safe;
    }

    function persistCodex() {
        if (typeof saveCodex === 'function') saveCodex(memoryCodex);
    }

    function isFreeModeActive(cfg = getSettings()) {
        return Boolean(cfg?.fateFreeModeUnlocked && cfg?.fateFreeModeEnabled);
    }

    function getChargeDotVisible(ctx = getContext(), cfg = getSettings()) {
        if (!ctx?.chatMetadata || isFreeModeActive(cfg)) return false;
        const st = ensureChatStore(ctx.chatMetadata);
        const mode = normalizeFateAccrualMode(cfg?.fateAccrualMode);
        const words = typeof getCommittedWords === 'function' ? getCommittedWords(ctx.chat || [], cfg) : undefined;
        const fc = ensureFateCardsState(st, countCommittedStoryFloors(ctx.chat || []), cfg?.fateFloorInterval, {
            currentWordCount: words,
            wordInterval: cfg?.fateWordInterval,
            accrualMode: mode,
        });
        return fc.charges >= 1;
    }

    function updateNavDot() {
        if (typeof document === 'undefined') return;
        const hidden = !getChargeDotVisible();
        const dot = document.getElementById(`${P}-fate-nav-dot`);
        if (dot) dot.classList.toggle('is-hidden', hidden);
        const mDot = document.getElementById(`${P}-mnav-fate-dot`);
        if (mDot) mDot.classList.toggle('is-hidden', hidden);
    }

    function clearTimers() {
        for (const t of ceremonyTimers) clearTimeout(t);
        ceremonyTimers = [];
        for (const t of dominoTimers) clearTimeout(t);
        dominoTimers = [];
        for (const fn of activeBurnCleanups) {
            try { fn(); } catch { /* ignore */ }
        }
        activeBurnCleanups.clear();
        burningCardIds.clear();
    }

    function getCurrentFateState() {
        const ctx = getContext();
        if (!ctx?.chatMetadata) return null;
        const cfg = getSettings();
        const store = ensureChatStore(ctx.chatMetadata);
        const floors = countCommittedStoryFloors(ctx.chat || []);
        const words = typeof getCommittedWords === 'function' ? getCommittedWords(ctx.chat || [], cfg) : 0;
        const mode = normalizeFateAccrualMode(cfg?.fateAccrualMode);
        const fc = ensureFateCardsState(store, floors, cfg?.fateFloorInterval, {
            currentWordCount: words,
            wordInterval: cfg?.fateWordInterval,
            accrualMode: mode,
        });
        return { ctx, store, floors, words, mode, fc };
    }

    function getRemainingPicks(fc) {
        return Array.isArray(fc?.lastDraw) ? fc.lastDraw.length : 0;
    }

    function syncTheme() {
        const cfg = getSettings();
        const isLight = cfg?.theme === 'light';
        const uiStyle = String(cfg?.uiStyle || 'obsidian-gold');
        if (overlayEl) {
            overlayEl.classList.toggle(`${P}-theme-light`, isLight);
            overlayEl.classList.toggle(`${P}-theme-dark`, !isLight);
            overlayEl.setAttribute('data-ui-style', uiStyle);
        }
        if (inlineShowcaseEl) {
            inlineShowcaseEl.classList.toggle(`${P}-theme-light`, isLight);
            inlineShowcaseEl.classList.toggle(`${P}-theme-dark`, !isLight);
            inlineShowcaseEl.setAttribute('data-ui-style', uiStyle);
        }
    }

    // ==================== 3D Pointer Tilt & Specular Foil Tracking ====================

    function attachCardTilt(cardEl) {
        if (!cardEl || prefersReducedMotion() || isCoarsePointer()) return;
        if (cardEl.dataset.fcTiltBound === '1') return;
        cardEl.dataset.fcTiltBound = '1';
        let rafPending = false;
        let lastEvent = null;

        const update = () => {
            rafPending = false;
            if (!lastEvent || typeof cardEl.getBoundingClientRect !== 'function') return;
            const rect = cardEl.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const px = Math.max(0, Math.min(1, (lastEvent.clientX - rect.left) / rect.width));
            const py = Math.max(0, Math.min(1, (lastEvent.clientY - rect.top) / rect.height));
            const rx = (0.5 - py) * 16;
            const ry = (px - 0.5) * 18;
            cardEl.style.setProperty('--fc-mx', `${(px * 100).toFixed(1)}%`);
            cardEl.style.setProperty('--fc-my', `${(py * 100).toFixed(1)}%`);
            cardEl.style.setProperty('--fc-rx', `${rx.toFixed(2)}deg`);
            cardEl.style.setProperty('--fc-ry', `${ry.toFixed(2)}deg`);
        };

        cardEl.addEventListener('pointermove', e => {
            lastEvent = e;
            cardEl.classList.add('is-tilting');
            if (!rafPending && typeof requestAnimationFrame === 'function') {
                rafPending = true;
                requestAnimationFrame(update);
            }
        });
        cardEl.addEventListener('pointerleave', () => {
            cardEl.classList.remove('is-tilting');
            cardEl.style.setProperty('--fc-rx', '0deg');
            cardEl.style.setProperty('--fc-ry', '0deg');
            cardEl.style.setProperty('--fc-mx', '50%');
            cardEl.style.setProperty('--fc-my', '35%');
        });
    }

    // ==================== Shared Collector Card Markup ====================

    function buildTarotCardHtml(item, idx, total, { inOverlay = false } = {}) {
        const c = getFateCardById(item.id);
        if (!c) return '';
        const meta = getTierMeta(c.rarity);
        const isArcana = c.pool === FATE_POOLS.ARCANA_150;
        const shortType = isArcana
            ? `${c.suitLabel || '王牌'}`
            : getShortFateCategory(c.category, meta.tierTag.slice(0, 2));
        const rowLen = total > 5 ? 5 : total;
        const col = idx % rowLen;
        const mid = (rowLen - 1) / 2;
        const offset = col - mid;
        const rot = total <= 5 ? (offset * 4.4) : (offset * 1.8);
        const lift = total <= 5 ? (Math.abs(offset) * 9) : (Math.abs(offset) * 3);
        const startX = -offset * (inOverlay ? 150 : 90);
        const startY = total > 5 && idx >= 5 ? -140 : 40;
        const delayMs = idx * (total > 5 ? 58 : 85);
        const uid = `${P}-${inOverlay ? 'ov' : 'in'}-${c.id}-${idx}`;

        return `
            <div class="${P}-tarot-slot ${meta.cls} ${item.flipped ? 'is-revealed is-burned' : ''}"
                 style="--fc-idx:${idx};--fc-rot:${rot.toFixed(2)}deg;--fc-lift:${lift.toFixed(1)}px;--fc-sx:${startX.toFixed(0)}px;--fc-sy:${startY}px;--fc-delay:${delayMs}ms;"
                 data-fc-slot="${c.id}">
                <div class="${P}-tarot-tilt" data-fc-tilt="${c.id}">
                    <div class="${P}-tarot-inner ${item.flipped ? 'is-flipped' : ''}" data-fc-flip="${c.id}">
                        <div class="${P}-tarot-face ${P}-tarot-back ${meta.cls}">
                            ${buildCardFrameSvg(c.rarity, `${uid}-bf`)}
                            ${buildCardBackSvg(c.rarity, `${uid}-b`)}
                            <div class="${P}-tarot-back-caption">
                                <span class="${P}-tarot-back-label">${c.rarity === 'SSR' ? '炽日圣封' : (c.rarity === 'SR' ? '月龛圣封' : '星灯缄封')}</span>
                            </div>
                            <div class="${P}-fc-burn-veil" aria-label="未启封">
                                <div class="${P}-fc-burn-rim" aria-hidden="true"></div>
                                <div class="${P}-fc-burn-glyph">?</div>
                                <div class="${P}-fc-burn-hint">点击揭晓</div>
                            </div>
                        </div>
                        <div class="${P}-tarot-face ${P}-tarot-front is-summary-mode ${meta.cls}">
                            <div class="${P}-tarot-art-layer">${buildCardArtSvg(c.rarity, `${uid}-a`)}</div>
                            <div class="${P}-tarot-foil" aria-hidden="true"></div>
                            ${buildCardFrameSvg(c.rarity, `${uid}-f`)}
                            <div class="${P}-tarot-art-head">
                                <span class="${P}-tarot-crest ${meta.cls}">
                                    <span class="${P}-tarot-crest-ico">${buildTierCrestSvg(c.rarity)}</span>
                                    <span>${c.rarity}</span>
                                </span>
                                <span class="${P}-tarot-id">${c.id}</span>
                            </div>
                            <div class="${P}-tarot-summary-scrim" aria-hidden="true"></div>
                            <div class="${P}-tarot-summary-dock">
                                <div class="${P}-tarot-art-caption-type">${escapeHtml(shortType)}</div>
                                <div class="${P}-tarot-art-caption-title">${escapeHtml(c.title)}</div>
                                <div class="${P}-tarot-card-brief">${escapeHtml(formatUiCardCopy(isArcana ? c.upright : c.teaser))}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    function buildShowcaseHtml(cardId, fc, { inOverlay = false, readOnlyCodex = false } = {}) {
        const c = getFateCardById(cardId);
        if (!c) return '';
        const meta = getTierMeta(c.rarity);
        const isArcana = c.pool === FATE_POOLS.ARCANA_150;
        const shortType = isArcana
            ? `${c.suitLabel || '王牌'} · ${c.minTurns}–${c.maxTurns}章 · ${c.seedFirst ? '慢慢铺垫' : '当章切入'}`
            : getShortFateCategory(c.category, meta.tierTag.slice(0, 2));
        const primaryTxt = formatUiCardCopy(isArcana ? (c.effect || c.upright) : c.teaser);
        const secondaryLabel = '必随代价';
        const secondaryTxt = formatUiCardCopy(c.costHint || c.inverted || '');
        const alreadyActive = fc.activeSlots.some(s => s.id === c.id);
        const alreadyHand = fc.hand.some(h => h.id === c.id);
        const handFull = fc.hand.length >= FATE_CARD_MAX_HAND;
        const inCurrentDraw = Array.isArray(fc.lastDraw) && fc.lastDraw.some(d => d.id === c.id);
        const canReroll = !readOnlyCodex && inCurrentDraw && !fc.rerollUsed;
        const uid = `${P}-sc-${c.id}`;
        const isArt = showcaseViewMode === 'art';
        const isBack = showcaseViewMode === 'back';
        const codexEntry = readCodex().entries[c.id];
        const codexBadge = codexEntry
            ? (codexEntry.experienced ? '已亲历' : `已收藏 ×${codexEntry.drawnCount}`)
            : '未解锁';

        return `
            <div class="${P}-fc-showcase-backdrop" data-fc-showcase-close="1"></div>
            <div class="${P}-fc-showcase-dialog ${meta.cls}" role="dialog" aria-modal="true" aria-label="命运王牌赏析">
                <div class="${P}-fc-showcase-card-wrap">
                    <div class="${P}-tarot-tilt ${P}-fc-showcase-tilt" data-fc-tilt="showcase-${c.id}">
                        <div class="${P}-tarot-inner ${isBack ? 'is-flipped' : ''}">
                            <div class="${P}-tarot-face ${P}-tarot-front ${P}-fc-showcase-card ${meta.cls} ${isArt ? 'is-art-mode' : ''}">
                                <div class="${P}-tarot-art-layer">${buildCardArtSvg(c.rarity, `${uid}-a`)}</div>
                                <div class="${P}-tarot-reading-veil" aria-hidden="true"></div>
                                <div class="${P}-tarot-foil" aria-hidden="true"></div>
                                ${buildCardFrameSvg(c.rarity, `${uid}-f`)}
                                <div class="${P}-tarot-text-layer">
                                    <div class="${P}-tarot-front-head">
                                        <span class="${P}-tarot-crest ${meta.cls}">
                                            <span class="${P}-tarot-crest-ico">${buildTierCrestSvg(c.rarity)}</span>
                                            <span>${c.rarity}</span>
                                        </span>
                                        <span class="${P}-tarot-id">${c.id}</span>
                                    </div>
                                    <div class="${P}-tarot-cat">${escapeHtml(shortType)}</div>
                                    <div class="${P}-tarot-title">${escapeHtml(c.title)}</div>
                                    <div class="${P}-tarot-divider" aria-hidden="true"><span>❖</span></div>
                                    <div class="${P}-tarot-teaser">${escapeHtml(primaryTxt)}</div>
                                    <div class="${P}-tarot-risk">
                                        <span class="${P}-tarot-risk-tag">${secondaryLabel}</span>
                                        <span class="${P}-tarot-risk-txt">${escapeHtml(secondaryTxt)}</span>
                                    </div>
                                </div>
                                <div class="${P}-tarot-art-caption">
                                    <div class="${P}-tarot-art-caption-type">${escapeHtml(shortType)}</div>
                                    <div class="${P}-tarot-art-caption-title">${escapeHtml(c.title)}</div>
                                </div>
                            </div>
                            <div class="${P}-tarot-face ${P}-tarot-back ${meta.cls}">
                                ${buildCardFrameSvg(c.rarity, `${uid}-bf`)}
                                ${buildCardBackSvg(c.rarity, `${uid}-b`)}
                                <div class="${P}-tarot-back-caption">
                                    <span class="${P}-tarot-back-label">${c.rarity === 'SSR' ? '炽日圣封' : (c.rarity === 'SR' ? '月龛圣封' : '星灯缄封')}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="${P}-fc-showcase-meta">
                    <div class="${P}-fc-showcase-tier-pill ${meta.cls}">${c.rarity} · ${escapeHtml(shortType)}${c.castsAnchor ? ' · 留痕印记' : ''}${c.catalystOnly ? ' · 剧情引子' : ''} · ${escapeHtml(codexBadge)}</div>
                    <h3 class="${P}-fc-showcase-heading">《${escapeHtml(c.title)}》</h3>
                    ${isArcana ? `<div class="${P}-hint" style="margin:-2px 0 6px;opacity:.86;">${c.seedFirst ? '⏳ 慢慢铺垫：为保持剧情自然，会先借传闻、远景或细节引入（并非未生效）。' : '⚡ 当章切入：节奏合适时通常当章即可自然触发。'}</div>` : ''}
                    <p class="${P}-fc-showcase-note">${escapeHtml(primaryTxt)}</p>
                    <div class="${P}-tarot-risk is-inline" style="margin:0;">
                        <span class="${P}-tarot-risk-tag">${secondaryLabel}</span>
                        <span class="${P}-tarot-risk-txt">${escapeHtml(secondaryTxt)}</span>
                    </div>
                    ${isArcana && !readOnlyCodex && !alreadyActive ? `
                        <div class="${P}-fc-target-pin">
                            <input type="text" id="${P}-fc-target-input" class="${P}-input" maxlength="40"
                                   placeholder="指定落点（选填，如：周砚 / 铜质门禁卡；留空由导演择机）"
                                   value="${escapeHtml(showcaseTargetHint)}" />
                        </div>
                    ` : ''}
                    <div class="${P}-fc-showcase-viewbar">
                        <button type="button" class="${P}-btn ${P}-btn-sm ${isArt ? 'is-active' : ''}" data-fc-viewmode="art">纯赏纹样</button>
                        <button type="button" class="${P}-btn ${P}-btn-sm ${(!isArt && !isBack) ? 'is-active' : ''}" data-fc-viewmode="text">细读设定</button>
                        <button type="button" class="${P}-btn ${P}-btn-sm ${isBack ? 'is-active' : ''}" data-fc-viewmode="back">卡背</button>
                    </div>
                    <div class="${P}-fc-showcase-actions">
                        ${readOnlyCodex ? `
                            <span class="${P}-hint">图鉴为跨存档只读典藏，不可直接投入当前存档。</span>
                        ` : `
                            <button type="button" class="${P}-fc-ritual-btn is-gold" data-fc-act="activate" data-fc-id="${c.id}" ${alreadyActive ? 'disabled' : ''}>
                                <span>✦</span> ${alreadyActive ? '已在生效槽中' : '投入命运'}
                            </button>
                            <button type="button" class="${P}-fc-ritual-btn is-brass" data-fc-act="hand" data-fc-id="${c.id}" ${(alreadyActive || alreadyHand || handFull) ? 'disabled' : ''}>
                                <span>❖</span> ${alreadyHand ? '已在背包' : (handFull ? `背包已满 (${FATE_CARD_MAX_HAND}/${FATE_CARD_MAX_HAND})` : '收入背包')}
                            </button>
                            ${canReroll ? `
                                <button type="button" class="${P}-fc-ritual-btn is-ghost" data-fc-act="reroll" data-fc-id="${c.id}">
                                    <span>↻</span> 改命重洗 ×1
                                </button>
                            ` : ''}
                        `}
                        <button type="button" class="${P}-fc-ritual-btn is-ghost" data-fc-showcase-close="1">
                            <span>↩</span> ${inOverlay ? '归回扇阵' : '收起赏析'}
                        </button>
                    </div>
                </div>
            </div>
        `;
    }

    // ==================== Shared Action Execution ====================

    function executeCardAction(act, id, { fromOverlay = false } = {}) {
        const cur = getCurrentFateState();
        if (!cur) return;
        const { fc, floors } = cur;

        if (act === 'dismiss-draw') {
            dismissFateDraw(fc);
            inlineShowcaseCardId = '';
            ceremonyShowcaseCardId = '';
            showTopToast('ready', '已收起本轮牌组', '其余卡牌已暂缓出现', { autoHideMs: 2200 });
            void saveChatMeta();
            renderOverviewAndOrb();
            updateNavDot();
            if (fromOverlay) closeCeremonyOverlay();
            inlineDrawSig = '';
            renderPane();
            return;
        }

        if (act === 'activate') {
            const targetCard = getFateCardById(id);
            const fromHandOrShowcase = inlineShowcaseCardId === id || ceremonyShowcaseCardId === id;
            const tHint = (targetCard?.pool === FATE_POOLS.ARCANA_150 && fromHandOrShowcase) ? showcaseTargetHint : '';
            let res = activateFateCard(fc, id, { currentFloor: floors, targetHint: tHint });
            if (!res.ok && res.conflictId) {
                const oldCard = getFateCardById(res.conflictId);
                const okConfirm = typeof window !== 'undefined' && typeof window.confirm === 'function'
                    ? window.confirm(`当前槽位已有《${oldCard?.title || res.conflictId}》，确认替换并让旧卡退场吗？`)
                    : true;
                if (!okConfirm) return;
                res = activateFateCard(fc, id, { currentFloor: floors, replaceSameGroup: true, targetHint: tHint });
            }
            if (!res.ok) {
                showTopToast('error', '无法投入命运', res.reason, { autoHideMs: 2800 });
                return;
            }
            synth.play('confirm');
            if (recordFateCodexExperienced(readCodex(), res.card.id)) persistCodex();
            inlineShowcaseCardId = '';
            ceremonyShowcaseCardId = '';
            showcaseTargetHint = '';
            codexShowcaseOnly = false;
            const toastSub = res.drawClosed
                ? '本轮牌组已全部收完'
                : (res.fromDraw ? `本轮还余 ${res.remainingPicks} 张可收藏或启用` : '已作为高优先级走势启用（含代价），按自然节奏推进');
            showTopToast('ready', `已拍出：《${res.card.title}》`, toastSub, { autoHideMs: 2600 });
            void saveChatMeta();
            renderOverviewAndOrb();
            updateNavDot();
            if (fromOverlay) {
                if (res.drawClosed || fc.lastDraw.length === 0) closeCeremonyOverlay();
                else rebuildOverlayDeckInPlace(fc);
            }
            inlineDrawSig = '';
            renderPane();
            return;
        }

        if (act === 'inspect-hand') {
            showcaseViewMode = 'text';
            showcaseTargetHint = '';
            codexShowcaseOnly = false;
            inlineShowcaseCardId = id;
            renderShowcaseMount(ensureInlineShowcaseMount(), id, fc, { inOverlay: false });
            return;
        }

        if (act === 'retract') {
            const res = retractFateCardToHand(fc, id);
            if (!res.ok) {
                showTopToast('error', '无法撤回手牌', res.reason, { autoHideMs: 2600 });
                return;
            }
            peekBackIds.delete(id);
            showTopToast('ready', '已安全撤回手牌', '未损耗寿命，随时可重新拍出', { autoHideMs: 2200 });
            void saveChatMeta();
            renderOverviewAndOrb();
            updateNavDot();
            renderPane();
            return;
        }

        if (act === 'imprint-seal') {
            const res = toggleImprintSeal(fc, id);
            if (!res.ok) {
                showTopToast('error', '无法切换铭牌状态', res.reason, { autoHideMs: 2600 });
                return;
            }
            void saveChatMeta();
            renderPane();
            return;
        }

        if (act === 'imprint-remove') {
            removeImprint(fc, id);
            void saveChatMeta();
            renderPane();
            return;
        }

        if (act === 'hand') {
            const res = saveFateCardToHand(fc, id);
            if (!res.ok) {
                showTopToast('error', '收入背包失败', res.reason, { autoHideMs: 2600 });
                return;
            }
            synth.play('deal');
            inlineShowcaseCardId = '';
            ceremonyShowcaseCardId = '';
            const toastSub = res.drawClosed
                ? '本轮牌组已全部收藏'
                : `本轮还余 ${res.remainingPicks} 张 · 收藏 ${fc.hand.length}/${FATE_CARD_MAX_HAND}`;
            showTopToast('ready', '已收入收藏', toastSub, { autoHideMs: 2400 });
            void saveChatMeta();
            renderOverviewAndOrb();
            updateNavDot();
            if (fromOverlay) {
                if (res.drawClosed || fc.lastDraw.length === 0) closeCeremonyOverlay();
                else rebuildOverlayDeckInPlace(fc);
            }
            inlineDrawSig = '';
            renderPane();
            return;
        }

        if (act === 'stow-all') {
            const res = stowAllDrawCardsToHand(fc);
            if (!res.ok) {
                showTopToast('error', '无法全部收入背包', `背包已满（${fc.hand.length}/${FATE_CARD_MAX_HAND}），请先移出或启用旧卡`, { autoHideMs: 2600 });
                return;
            }
            synth.play('deal');
            inlineShowcaseCardId = '';
            ceremonyShowcaseCardId = '';
            const sub = res.skipped > 0
                ? `已收入 ${res.stowed} 张，尚余 ${res.skipped} 张（背包已满）`
                : `已全部收入背包（${fc.hand.length}/${FATE_CARD_MAX_HAND}）`;
            showTopToast('ready', '已收入背包', sub, { autoHideMs: 2400 });
            void saveChatMeta();
            renderOverviewAndOrb();
            updateNavDot();
            if (fromOverlay) {
                if (fc.lastDraw.length === 0) closeCeremonyOverlay();
                else rebuildOverlayDeckInPlace(fc);
            }
            inlineDrawSig = '';
            renderPane();
            return;
        }

        if (act === 'reroll') {
            const res = rerollFateDrawCard(fc, id);
            if (!res.ok) {
                showTopToast('error', '改命重洗失败', res.reason, { autoHideMs: 2400 });
                return;
            }
            if (recordFateCodexDrawn(readCodex(), res.card.id)) persistCodex();
            synth.play(`flip-${res.card.rarity.toLowerCase()}`);
            showTopToast('ready', `改命重洗 → 《${res.card.title}》`, `保持 ${res.card.rarity} 稀有度，保底进度不变`, { autoHideMs: 2600 });
            void saveChatMeta();
            if (fromOverlay) {
                ceremonyShowcaseCardId = res.card.id;
                rebuildOverlayDeckInPlace(fc);
                renderShowcaseMount(overlayEl?.querySelector(`#${P}-ov-showcase`), res.card.id, fc, { inOverlay: true });
            } else {
                inlineShowcaseCardId = res.card.id;
                inlineDrawSig = '';
                renderPane();
                renderShowcaseMount(ensureInlineShowcaseMount(), res.card.id, fc, { inOverlay: false });
            }
            return;
        }

        if (act === 'codex-peek') {
            const entry = readCodex().entries[id];
            if (!entry || !entry.drawnCount) return;
            codexShowcaseOnly = true;
            showcaseViewMode = 'art';
            inlineShowcaseCardId = id;
            renderShowcaseMount(ensureInlineShowcaseMount(), id, fc, { inOverlay: false, readOnlyCodex: true });
            return;
        }

        if (act === 'drop-hand') {
            removeFateCardFromHand(fc, id);
        } else if (act === 'pause') {
            advanceFateCardSlot(fc, id, 'togglePause');
        } else if (act === 'landed') {
            advanceFateCardSlot(fc, id, 'landed', { floorIndex: floors });
        } else if (act === 'resolve') {
            advanceFateCardSlot(fc, id, 'resolve', { floorIndex: floors });
            peekBackIds.delete(id);
        } else if (act === 'archive') {
            advanceFateCardSlot(fc, id, 'archive');
            peekBackIds.delete(id);
        } else if (act === 'peek') {
            if (peekBackIds.has(id)) {
                peekBackIds.delete(id);
            } else {
                const okConfirm = typeof window !== 'undefined' && typeof window.confirm === 'function'
                    ? window.confirm('揭封卡背将显示完整机制与代价边界（含剧透风险），确认查看？')
                    : true;
                if (!okConfirm) return;
                peekBackIds.add(id);
            }
        }
        void saveChatMeta();
        renderOverviewAndOrb();
        updateNavDot();
        renderPane();
    }

    // ==================== In-Place Flip Helper (ZERO innerHTML Rebuild) ====================

    function getElementCenterInCanvas(el, canvas) {
        if (!el || !canvas || typeof el.getBoundingClientRect !== 'function' || typeof canvas.getBoundingClientRect !== 'function') {
            return { x: 480, y: 320 };
        }
        const er = el.getBoundingClientRect();
        const cr = canvas.getBoundingClientRect();
        return {
            x: er.left - cr.left + er.width * 0.5,
            y: er.top - cr.top + er.height * 0.5,
        };
    }

    function flipCardInPlace(cardId, { inOverlay = false } = {}) {
        const cur = getCurrentFateState();
        if (!cur) return false;
        const { fc } = cur;
        const item = fc.lastDraw.find(d => d.id === cardId);
        if (!item) return false;

        if (!item.flipped) {
            if (burningCardIds.has(cardId)) return false;
            const modalRoot = getModalRoot?.();
            const inlineRoot = modalRoot?.querySelector(`#${P}-fate-root`);
            const applyBoth = fn => {
                for (const container of [inlineRoot, overlayEl]) {
                    if (!container) continue;
                    const slot = container.querySelector(`[data-fc-slot="${cardId}"]`);
                    const inner = container.querySelector(`[data-fc-flip="${cardId}"]`);
                    if (slot || inner) fn(slot, inner, container === overlayEl);
                }
            };

            const finalizeFlip = ({ withBurst = true } = {}) => {
                burningCardIds.delete(cardId);
                markDrawCardFlipped(fc, cardId, false);
                if (recordFateCodexDrawn(readCodex(), cardId)) persistCodex();
                void saveChatMeta();

                let ovSlotRef = null;
                applyBoth((slot, inner, isOv) => {
                    slot?.classList.remove('is-burning');
                    slot?.classList.add('is-burned', 'is-revealed');
                    inner?.classList.add('is-flipped');
                    if (isOv) ovSlotRef = slot;
                });

                const allFlipped = fc.lastDraw.every(d => d.flipped);
                const syncFlipBtn = btn => {
                    if (!btn) return;
                    btn.disabled = allFlipped;
                    if (allFlipped) btn.textContent = '已全部启封';
                };
                syncFlipBtn(modalRoot?.querySelector(`#${P}-fc-flip-all`));
                syncFlipBtn(overlayEl?.querySelector(`#${P}-ov-flip-all`));

                if (withBurst) {
                    const tierKey = item.rarity.toLowerCase();
                    const burstDelay = prefersReducedMotion() ? 0 : 180;
                    ceremonyTimers.push(setTimeout(() => {
                        synth.play(`flip-${tierKey}`);
                        if (inOverlay && particleEngine && ovSlotRef) {
                            const pt = getElementCenterInCanvas(ovSlotRef, particleEngine.canvas);
                            particleEngine.spawnFlipBurst(pt.x, pt.y, item.rarity);
                        }
                    }, burstDelay));
                }
            };

            if (prefersReducedMotion()) {
                finalizeFlip();
                return true;
            }

            // Single continuous C² timeline: organic edge burn + flying ash -> seamless 3D flip (zero pause/shake!)
            burningCardIds.add(cardId);
            synth.play('summon');
            let primaryBackEl = null;
            let primaryInnerEl = null;
            let primarySlotEl = null;
            applyBoth((slot, inner, isOv) => {
                slot?.classList.add('is-burning');
                const backEl = slot?.querySelector(`.${P}-tarot-back`);
                if (backEl && inner && ((inOverlay && isOv) || (!inOverlay && !isOv) || !primaryBackEl)) {
                    primaryBackEl = backEl;
                    primaryInnerEl = inner;
                    primarySlotEl = slot;
                }
            });

            if (primaryBackEl && primaryInnerEl) {
                runUnifiedBurnAndFlip({
                    backEl: primaryBackEl,
                    innerEl: primaryInnerEl,
                    stageEngine: inOverlay ? particleEngine : null,
                    rarity: item.rarity,
                    burnMs: BURN_MULTI_MS,
                    flipStartMs: FLIP_MULTI_START,
                    flipDurMs: FLIP_MULTI_DUR,
                    onBackRevealed: () => {
                        applyBoth(slot => slot?.classList.add('is-burned'));
                        synth.play(`omen-${item.rarity.toLowerCase()}`);
                    },
                    onFlipMidpoint: () => {
                        synth.play(`flip-${item.rarity.toLowerCase()}`);
                        if (inOverlay && particleEngine && primarySlotEl) {
                            const pt = getElementCenterInCanvas(primarySlotEl, particleEngine.canvas);
                            particleEngine.spawnFlipBurst(pt.x, pt.y, item.rarity);
                        }
                    },
                    onSettled: () => {
                        finalizeFlip({ withBurst: false });
                    },
                    registerCleanup: fn => {
                        activeBurnCleanups.add(fn);
                        return () => activeBurnCleanups.delete(fn);
                    },
                });
            } else {
                finalizeFlip();
            }
            return true;
        }
        return false;
    }

    function runDominoFlipAll({ inOverlay = false } = {}) {
        const cur = getCurrentFateState();
        if (!cur) return;
        const unflipped = cur.fc.lastDraw.filter(d => !d.flipped);
        if (unflipped.length === 0) return;

        for (const t of dominoTimers) clearTimeout(t);
        dominoTimers = [];

        if (prefersReducedMotion()) {
            unflipped.forEach(item => flipCardInPlace(item.id, { inOverlay }));
            return;
        }

        unflipped.forEach((item, idx) => {
            const t = setTimeout(() => {
                flipCardInPlace(item.id, { inOverlay });
            }, idx * DOMINO_STEP_MS);
            dominoTimers.push(t);
        });
    }

    // ==================== Center Showcase Inspector (In-Place Update) ====================

    function ensureInlineShowcaseMount() {
        if (typeof document === 'undefined' || !document.body) return null;
        if (!inlineShowcaseEl || !document.body.contains(inlineShowcaseEl)) {
            const existing = document.getElementById(`${P}-fc-inline-showcase`);
            if (existing) existing.remove();
            inlineShowcaseEl = document.createElement('div');
            inlineShowcaseEl.id = `${P}-fc-inline-showcase`;
            const isLight = getSettings()?.theme === 'light';
            inlineShowcaseEl.className = `${P}-fc-showcase-mount is-inline-mount ${isLight ? `${P}-theme-light` : `${P}-theme-dark`}`;
            inlineShowcaseEl.setAttribute('data-ui-style', String(getSettings()?.uiStyle || 'obsidian-gold'));
            document.body.appendChild(inlineShowcaseEl);
        }
        return inlineShowcaseEl;
    }

    function closeInlineShowcase() {
        inlineShowcaseCardId = '';
        if (inlineShowcaseEl) {
            inlineShowcaseEl.remove();
            inlineShowcaseEl = null;
        }
    }

    function renderShowcaseMount(mountEl, cardId, fc, { inOverlay = false, readOnlyCodex = false } = {}) {
        if (!mountEl) return;
        const cardObj = cardId ? getFateCardById(cardId) : null;
        if (!cardObj) {
            mountEl.classList.remove('is-open');
            mountEl.innerHTML = '';
            codexShowcaseOnly = false;
            if (!inOverlay) closeInlineShowcase();
            return;
        }
        mountEl.innerHTML = buildShowcaseHtml(cardId, fc, { inOverlay, readOnlyCodex });
        mountEl.classList.add('is-open');
        const tiltEl = mountEl.querySelector('[data-fc-tilt]');
        if (tiltEl) attachCardTilt(tiltEl);

        const tInput = mountEl.querySelector(`#${P}-fc-target-input`);
        tInput?.addEventListener('input', e => {
            showcaseTargetHint = String(e.target.value || '').slice(0, 40);
        });
        mountEl.querySelectorAll('[data-fc-viewmode]').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                showcaseViewMode = btn.dataset.fcViewmode || 'art';
                renderShowcaseMount(mountEl, cardId, fc, { inOverlay, readOnlyCodex });
            });
        });
        mountEl.querySelectorAll('[data-fc-showcase-close]').forEach(el => {
            el.addEventListener('click', () => {
                if (inOverlay) ceremonyShowcaseCardId = '';
                else inlineShowcaseCardId = '';
                renderShowcaseMount(mountEl, '', fc, { inOverlay, readOnlyCodex });
            });
        });
        mountEl.querySelectorAll('[data-fc-act]').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                executeCardAction(btn.dataset.fcAct, btn.dataset.fcId, { fromOverlay: inOverlay });
            });
        });
    }

    // ==================== Single-Pull Interactive Fire-Burn '?' Seal Ceremony ====================

    function openSinglePullCeremonyOverlay(fc, card, { animate = true } = {}) {
        if (!card || typeof document === 'undefined' || !document.body) return;
        closeCeremonyOverlay();

        const meta = getTierMeta(card.rarity);
        const isArcana = card.pool === FATE_POOLS.ARCANA_150;
        const shortType = isArcana
            ? `${card.suitLabel || '王牌'}`
            : getShortFateCategory(card.category, meta.tierTag.slice(0, 2));
        const subTypeLine = isArcana
            ? `${card.suitLabel || '王牌'} · ${card.minTurns}–${card.maxTurns}章`
            : shortType;
        const isLight = getSettings()?.theme === 'light';
        const uid = `${P}-single-${card.id}`;

        const el = document.createElement('div');
        el.id = `${P}-fate-ceremony-overlay`;
        el.className = `${P}-fc-overlay ${P}-fc-single-overlay ${isLight ? `${P}-theme-light` : `${P}-theme-dark`} ${meta.cls}`;
        el.setAttribute('data-ui-style', String(getSettings()?.uiStyle || 'obsidian-gold'));
        el.dataset.phase = animate && !prefersReducedMotion() ? 'awaiting' : 'settled';

        el.innerHTML = `
            <div class="${P}-fc-ov-veil" aria-hidden="true"></div>
            <canvas class="${P}-fc-ov-canvas" id="${P}-ov-canvas" aria-hidden="true"></canvas>
            <div class="${P}-fc-ov-topbar">
                <div class="${P}-fc-ov-brand">
                    <span class="${P}-fc-ov-brand-glyph">✦</span>
                    <span>单抽启封</span>
                </div>
                <div class="${P}-fc-ov-top-actions">
                    <button type="button" class="${P}-fc-ov-btn" id="${P}-ov-skip">跳过演出 ⏭</button>
                    <button type="button" class="${P}-fc-ov-btn is-close" id="${P}-ov-close">收起 ✕</button>
                </div>
            </div>
            <div class="${P}-fc-single-stage" id="${P}-single-stage">
                <div class="${P}-fc-mystery-halo ${meta.cls}" aria-hidden="true"></div>
                <div class="${P}-fc-mystery-card ${meta.cls}" id="${P}-mystery-card">
                    <div class="${P}-fc-mystery-inner" id="${P}-mystery-inner">
                        <div class="${P}-fc-mystery-back ${P}-tarot-back ${meta.cls}">
                            ${buildCardFrameSvg(card.rarity, `${uid}-bf`)}
                            ${buildCardBackSvg(card.rarity, `${uid}-b`)}
                            <div class="${P}-tarot-back-caption">
                                <span class="${P}-tarot-back-label">${card.rarity === 'SSR' ? '炽日圣封' : (card.rarity === 'SR' ? '月龛圣封' : '星灯缄封')}</span>
                            </div>
                            <div class="${P}-fc-burn-veil" aria-label="未启封">
                                <div class="${P}-fc-burn-rim" aria-hidden="true"></div>
                                <div class="${P}-fc-burn-glyph">?</div>
                                <div class="${P}-fc-burn-hint">点击揭晓</div>
                            </div>
                        </div>
                        <div class="${P}-fc-mystery-front ${P}-tarot-front is-summary-mode ${meta.cls}">
                            <div class="${P}-tarot-art-layer">${buildCardArtSvg(card.rarity, `${uid}-a`)}</div>
                            <div class="${P}-tarot-foil" aria-hidden="true"></div>
                            ${buildCardFrameSvg(card.rarity, `${uid}-f`)}
                            <div class="${P}-tarot-art-head">
                                <span class="${P}-tarot-crest ${meta.cls}">
                                    <span class="${P}-tarot-crest-ico">${buildTierCrestSvg(card.rarity)}</span>
                                    <span>${card.rarity}</span>
                                </span>
                                <span class="${P}-tarot-id">${card.id}</span>
                            </div>
                            <div class="${P}-tarot-summary-scrim" aria-hidden="true"></div>
                            <div class="${P}-tarot-summary-dock">
                                <div class="${P}-tarot-art-caption-type">${escapeHtml(shortType)}</div>
                                <div class="${P}-tarot-art-caption-title">${escapeHtml(card.title)}</div>
                                <div class="${P}-tarot-card-brief">${escapeHtml(formatUiCardCopy(isArcana ? card.upright : card.teaser))}</div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="${P}-fc-single-prompt" id="${P}-single-prompt">轻点卡面，揭晓本轮命运</div>
                <div class="${P}-fc-single-caption" id="${P}-single-caption">
                    <div class="${P}-fc-single-tier ${meta.cls}">${card.rarity} · ${escapeHtml(subTypeLine)}${card.castsAnchor ? ' · 留痕印记' : ''}</div>
                    <div class="${P}-fc-single-title">《${escapeHtml(card.title)}》</div>
                    <div class="${P}-fc-single-summary">${escapeHtml(formatUiCardCopy(isArcana ? card.upright : card.teaser))}</div>
                    <div class="${P}-fc-single-actions">
                        <button type="button" class="${P}-fc-ritual-btn is-brass" id="${P}-single-hand">收入手牌</button>
                        <button type="button" class="${P}-fc-ritual-btn is-gold" id="${P}-single-inspect">详情 · 拍出</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(el);
        overlayEl = el;
        const canvas = el.querySelector(`#${P}-ov-canvas`);
        particleEngine = new FateParticleEngine(canvas);

        resizeHandler = () => { particleEngine?.resize(); };
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', resizeHandler);
            window.addEventListener('orientationchange', resizeHandler);
        }

        const finishSettle = ({ fromAnimation = false } = {}) => {
            // Only abort active burn/bloom animation on manual skip/force-close!
            // On natural flip landing, let the single rAF clock finish its silky 1.35s bloom fadeout undisturbed.
            if (!fromAnimation) clearTimers();
            el.dataset.phase = 'settled';
            const cardEl = el.querySelector(`#${P}-mystery-card`);
            const inner = el.querySelector(`#${P}-mystery-inner`);
            cardEl?.classList.remove('is-burning');
            cardEl?.classList.add('is-burned');
            inner?.classList.add('is-flipped');
            const skipBtn = el.querySelector(`#${P}-ov-skip`);
            if (skipBtn) skipBtn.classList.add('is-hidden');
            if (!fc.lastDraw.every(d => d.flipped)) {
                markDrawCardFlipped(fc, card.id, false);
                if (recordFateCodexDrawn(readCodex(), card.id)) persistCodex();
                void saveChatMeta();
            }
            if (card.rarity === 'SSR') particleEngine?.setAmbientEmbers(true);
            renderPane();
        };

        const igniteBurnSequence = () => {
            if (el.dataset.phase !== 'awaiting') return;
            el.dataset.phase = 'running';
            const cardEl = el.querySelector(`#${P}-mystery-card`);
            const innerEl = el.querySelector(`#${P}-mystery-inner`);
            const backEl = el.querySelector(`.${P}-fc-mystery-back`);
            const haloEl = el.querySelector(`.${P}-fc-mystery-halo`);
            cardEl?.classList.add('is-burning');
            synth.play('summon');

            if (backEl && innerEl) {
                runUnifiedBurnAndFlip({
                    backEl,
                    innerEl,
                    haloEl,
                    stageEngine: particleEngine,
                    rarity: card.rarity,
                    burnMs: BURN_SINGLE_MS,
                    flipStartMs: FLIP_SINGLE_START,
                    flipDurMs: FLIP_SINGLE_DUR,
                    onBackRevealed: () => {
                        if (!overlayEl || el.dataset.phase === 'settled') return;
                        cardEl?.classList.add('is-burned');
                        synth.play(`omen-${card.rarity.toLowerCase()}`);
                    },
                    onFlipMidpoint: () => {
                        if (!overlayEl || el.dataset.phase === 'settled') return;
                        synth.play(`flip-${card.rarity.toLowerCase()}`);
                        if (particleEngine) {
                            particleEngine.resize();
                            particleEngine.spawnFlipBurst(particleEngine.width * 0.5, particleEngine.height * 0.44, card.rarity);
                        }
                        markDrawCardFlipped(fc, card.id, false);
                        if (recordFateCodexDrawn(readCodex(), card.id)) persistCodex();
                        void saveChatMeta();
                    },
                    onSettled: () => {
                        if (!overlayEl || el.dataset.phase === 'settled') return;
                        finishSettle({ fromAnimation: true });
                    },
                    registerCleanup: fn => {
                        activeBurnCleanups.add(fn);
                        return () => activeBurnCleanups.delete(fn);
                    },
                });
            } else {
                finishSettle();
            }
        };

        escHandler = e => {
            if (e.key !== 'Escape') return;
            if (typeof document !== 'undefined' && (document.getElementById(`${P}-confirm-backdrop`) || document.getElementById(`${P}-update-modal-backdrop`))) return;
            closeCeremonyOverlay();
        };
        document.addEventListener('keydown', escHandler);

        el.querySelector(`#${P}-ov-close`)?.addEventListener('click', () => closeCeremonyOverlay());
        el.querySelector(`#${P}-ov-skip`)?.addEventListener('click', finishSettle);
        el.querySelector(`#${P}-mystery-card`)?.addEventListener('click', e => {
            e.stopPropagation();
            synth.unlock();
            if (el.dataset.phase === 'awaiting') {
                igniteBurnSequence();
            } else if (el.dataset.phase !== 'settled') {
                finishSettle();
            }
        });
        el.querySelector(`#${P}-single-stage`)?.addEventListener('click', e => {
            if (e.target.closest('button') || e.target.closest(`#${P}-mystery-card`)) return;
            synth.unlock();
            if (el.dataset.phase === 'awaiting') igniteBurnSequence();
            else if (el.dataset.phase !== 'settled') finishSettle();
        });
        el.querySelector(`#${P}-single-hand`)?.addEventListener('click', () => {
            executeCardAction('hand', card.id, { fromOverlay: true });
        });
        el.querySelector(`#${P}-single-inspect`)?.addEventListener('click', () => {
            closeCeremonyOverlay();
            showcaseViewMode = 'art';
            showcaseTargetHint = '';
            codexShowcaseOnly = false;
            inlineShowcaseCardId = card.id;
            renderShowcaseMount(ensureInlineShowcaseMount(), card.id, fc, { inOverlay: false });
        });

        if (!animate || prefersReducedMotion()) {
            finishSettle();
            return;
        }
        // Stay at 'awaiting' (uniform '?' seal) until user clicks to burn!
        synth.play('deal');
    }

    // ==================== Full-Screen Gacha Ceremony Overlay ====================

    function setOverlayPhase(phase) {
        ceremonyPhase = phase;
        if (!overlayEl) return;
        overlayEl.dataset.phase = phase;
        const skipBtn = overlayEl.querySelector(`#${P}-ov-skip`);
        if (skipBtn) skipBtn.classList.toggle('is-hidden', phase === 'interactive');
    }

    function bindSpreadInteractions(spreadEl, { inOverlay = false } = {}) {
        if (!spreadEl) return;
        spreadEl.querySelectorAll('[data-fc-tilt]').forEach(attachCardTilt);
        spreadEl.querySelectorAll('[data-fc-flip]').forEach(innerEl => {
            innerEl.addEventListener('click', () => {
                if (inOverlay && ceremonyPhase !== 'interactive') return;
                const cardId = innerEl.dataset.fcFlip;
                const cur = getCurrentFateState();
                if (!cur) return;
                const item = cur.fc.lastDraw.find(d => d.id === cardId);
                if (!item) return;
                if (!item.flipped) {
                    flipCardInPlace(cardId, { inOverlay });
                } else {
                    if (inOverlay) {
                        ceremonyShowcaseCardId = cardId;
                        renderShowcaseMount(overlayEl?.querySelector(`#${P}-ov-showcase`), cardId, cur.fc, { inOverlay: true });
                    } else {
                        inlineShowcaseCardId = cardId;
                        renderShowcaseMount(ensureInlineShowcaseMount(), cardId, cur.fc, { inOverlay: false });
                    }
                }
            });
        });
    }

    function rebuildOverlayDeckInPlace(fc) {
        if (!overlayEl) return;
        const fanEl = overlayEl.querySelector(`#${P}-ov-fan`);
        const showcaseEl = overlayEl.querySelector(`#${P}-ov-showcase`);
        const pickChip = overlayEl.querySelector(`#${P}-ov-pick-chip`);
        if (pickChip) pickChip.textContent = `本轮尚余 ${getRemainingPicks(fc)} 张${fc.rerollUsed ? '' : ' · 可改命重洗 ×1'}`;
        if (showcaseEl) renderShowcaseMount(showcaseEl, '', fc, { inOverlay: true });
        if (!fanEl) return;
        fanEl.classList.remove('is-ten');
        fanEl.innerHTML = fc.lastDraw.map((item, i) => buildTarotCardHtml(item, i, fc.lastDraw.length, { inOverlay: true })).join('');
        bindSpreadInteractions(fanEl, { inOverlay: true });
    }

    function closeCeremonyOverlay() {
        clearTimers();
        ceremonyPhase = 'idle';
        ceremonyShowcaseCardId = '';
        if (particleEngine) {
            particleEngine.dispose();
            particleEngine = null;
        }
        if (resizeHandler && typeof window !== 'undefined') {
            window.removeEventListener('resize', resizeHandler);
            window.removeEventListener('orientationchange', resizeHandler);
            resizeHandler = null;
        }
        if (escHandler && typeof document !== 'undefined') {
            document.removeEventListener('keydown', escHandler);
            escHandler = null;
        }
        if (overlayEl) {
            overlayEl.remove();
            overlayEl = null;
        }
    }

    function openCeremonyOverlay(fc, { animate = true } = {}) {
        if (typeof document === 'undefined' || !document.body) return;
        closeCeremonyOverlay();

        const highest = getHighestRarity(fc.lastDraw);
        const meta = getTierMeta(highest);
        const isSsr = highest === 'SSR';
        const isLight = getSettings()?.theme === 'light';
        const allFlipped = fc.lastDraw.length > 0 && fc.lastDraw.every(d => d.flipped);

        const el = document.createElement('div');
        el.id = `${P}-fate-ceremony-overlay`;
        el.className = `${P}-fc-overlay ${isLight ? `${P}-theme-light` : `${P}-theme-dark`} omen-r`;
        el.setAttribute('data-ui-style', String(getSettings()?.uiStyle || 'obsidian-gold'));
        el.dataset.phase = animate && !prefersReducedMotion() ? 'deal' : 'interactive';

        el.innerHTML = `
            <div class="${P}-fc-ov-veil" aria-hidden="true"></div>
            <canvas class="${P}-fc-ov-canvas" id="${P}-ov-canvas" aria-hidden="true"></canvas>
            <div class="${P}-fc-ov-topbar">
                <div class="${P}-fc-ov-brand">
                    <span class="${P}-fc-ov-brand-glyph">✦</span>
                    <span>命运启封</span>
                    <span class="${P}-fc-ov-omen-chip">五连待揭晓</span>
                </div>
                <div class="${P}-fc-ov-top-actions">
                    <button type="button" class="${P}-fc-ov-btn" id="${P}-ov-skip">跳过发牌 ⏭</button>
                    <button type="button" class="${P}-fc-ov-btn is-close" id="${P}-ov-close">收起舞台 ✕</button>
                </div>
            </div>
            <div class="${P}-fc-ov-rig" id="${P}-ov-rig" aria-hidden="true">
                ${buildAstrolabeSvg(P)}
            </div>
            <div class="${P}-fc-ov-deck-wrap">
                <div class="${P}-fate-fan ${P}-fc-ov-fan ${fc.lastDraw.length > 5 ? 'is-ten' : ''}" id="${P}-ov-fan">
                    ${fc.lastDraw.map((item, idx) => buildTarotCardHtml(item, idx, fc.lastDraw.length, { inOverlay: true })).join('')}
                </div>
            </div>
            <div class="${P}-fc-ov-bottombar">
                <button type="button" class="${P}-fc-ritual-btn is-gold" id="${P}-ov-flip-all" ${allFlipped ? 'disabled' : ''}>
                    <span>✦</span> ${allFlipped ? '已全部揭晓' : '全部揭晓'}
                </button>
                <button type="button" class="${P}-fc-ov-btn" id="${P}-ov-stow-all">全部收藏</button>
                <span class="${P}-fc-ov-hint" id="${P}-ov-pick-chip">本轮尚余 ${getRemainingPicks(fc)} 张${fc.rerollUsed ? '' : ' · 可改命重洗 ×1'}</span>
                <button type="button" class="${P}-fc-ov-btn" id="${P}-ov-dismiss-draw">收起牌组</button>
                <span class="${P}-fc-ov-hint">点击卡面揭晓，再点查看详情或启用</span>
            </div>
            <div class="${P}-fc-showcase-mount" id="${P}-ov-showcase"></div>
        `;

        document.body.appendChild(el);
        overlayEl = el;

        const canvas = el.querySelector(`#${P}-ov-canvas`);
        particleEngine = new FateParticleEngine(canvas);

        resizeHandler = () => { particleEngine?.resize(); };
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', resizeHandler);
            window.addEventListener('orientationchange', resizeHandler);
        }

        escHandler = e => {
            if (e.key !== 'Escape') return;
            if (typeof document !== 'undefined' && (document.getElementById(`${P}-confirm-backdrop`) || document.getElementById(`${P}-update-modal-backdrop`))) return;
            if (ceremonyShowcaseCardId) {
                ceremonyShowcaseCardId = '';
                const cur = getCurrentFateState();
                if (cur) renderShowcaseMount(el.querySelector(`#${P}-ov-showcase`), '', cur.fc, { inOverlay: true });
            } else {
                closeCeremonyOverlay();
            }
        };
        document.addEventListener('keydown', escHandler);

        bindSpreadInteractions(el.querySelector(`#${P}-ov-fan`), { inOverlay: true });

        el.querySelector(`#${P}-ov-close`)?.addEventListener('click', () => closeCeremonyOverlay());
        el.querySelector(`#${P}-ov-flip-all`)?.addEventListener('click', () => runDominoFlipAll({ inOverlay: true }));
        el.querySelector(`#${P}-ov-stow-all`)?.addEventListener('click', () => executeCardAction('stow-all', '', { fromOverlay: true }));
        el.querySelector(`#${P}-ov-dismiss-draw`)?.addEventListener('click', () => executeCardAction('dismiss-draw', '', { fromOverlay: true }));

        const jumpToInteractive = () => {
            clearTimers();
            if (isSsr) {
                el.classList.add('is-gold-broken');
                const tEl = el.querySelector(`#${P}-ov-omen-title`);
                const sEl = el.querySelector(`#${P}-ov-omen-sub`);
                if (tEl) tEl.textContent = TIER_META.SSR.omenTitle;
                if (sEl) sEl.textContent = TIER_META.SSR.omenSub;
                particleEngine?.setAmbientEmbers(true);
            }
            setOverlayPhase('interactive');
        };
        el.querySelector(`#${P}-ov-skip`)?.addEventListener('click', jumpToInteractive);

        if (!animate || prefersReducedMotion()) {
            jumpToInteractive();
            return;
        }

        // Clean zero-spoiler fan deal into 5 uniform '?' mystery cards ready for fire-burn reveal
        setOverlayPhase('deal');
        synth.play('deal');
        particleEngine.resize();
        ceremonyTimers.push(setTimeout(() => {
            if (!overlayEl) return;
            setOverlayPhase('interactive');
        }, 620));
    }

    // ==================== Advanced Settings Wax-Seal Unlock Card ====================

    function renderUnlockSettingsCard() {
        const modalRoot = getModalRoot?.();
        const body = modalRoot?.querySelector(`#${P}-fate-adv-body`);
        const badge = modalRoot?.querySelector(`#${P}-fate-unlock-badge`);
        if (!body) return;
        const cfg = getSettings();
        const curMode = normalizeFateAccrualMode(cfg.fateAccrualMode);
        const curFloorInterval = normalizeFateFloorInterval(cfg.fateFloorInterval);
        const curWordInterval = normalizeFateWordInterval(cfg.fateWordInterval);
        const modeSummary = curMode === FATE_ACCRUAL_MODES.MILESTONE
            ? '成就里程碑模式（Stage A 后台判奖，上限 40 单抽）'
            : (curMode === FATE_ACCRUAL_MODES.FLOORS
                ? `每 ${curFloorInterval} 个有效正文楼层 +1 单抽`
                : `每 ${curWordInterval.toLocaleString('en-US')} 纯净正文字数 +1 单抽`);
        if (badge) {
            badge.textContent = cfg.fateFreeModeUnlocked ? '鎏金已解封' : '火漆封印中';
            badge.className = `${P}-tag ${cfg.fateFreeModeUnlocked ? 'is-ok' : ''}`;
        }

        const paramRowHtml = curMode === FATE_ACCRUAL_MODES.WORDS
            ? `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;">
                    <span style="font-size:12px;">每多少纯净正文字数 +1 枚星筹</span>
                    <div style="display:inline-flex;align-items:center;gap:6px;">
                        <input type="number" id="${P}-fate-word-interval" class="${P}-input" min="${FATE_CARD_WORD_INTERVAL_MIN}" max="${FATE_CARD_WORD_INTERVAL_MAX}" step="1000" value="${curWordInterval}" style="width:94px;text-align:center;" />
                        <span style="font-size:12px;opacity:.8;">字 +1 枚</span>
                    </div>
                </div>
                <div class="${P}-hint" style="margin-top:6px;">参考档位：轻量 10,000｜常规 15,000｜重度长篇 25,000（自动剥离思考链与 HTML）。1 枚星筹 = 1 次单抽，上限 35 枚（刚好够囤满 35 抽硬保底），下调不追溯补发。</div>
            `
            : (curMode === FATE_ACCRUAL_MODES.FLOORS
                ? `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;">
                        <span style="font-size:12px;">每多少个有效楼层 +1 枚星筹（单抽）</span>
                        <div style="display:inline-flex;align-items:center;gap:6px;">
                            <span style="font-size:12px;opacity:.8;">每</span>
                            <input type="number" id="${P}-fate-floor-interval" class="${P}-input" min="${FATE_CARD_FLOOR_INTERVAL_MIN}" max="${FATE_CARD_FLOOR_INTERVAL_MAX}" step="1" value="${curFloorInterval}" style="width:68px;text-align:center;" />
                            <span style="font-size:12px;opacity:.8;">楼 +1 枚</span>
                        </div>
                    </div>
                    <div class="${P}-hint" style="margin-top:6px;">纯对话/短章建议 8~12 楼 · 常规默认 4 楼 · 万字大章建议 1~2 楼（上限存 35 枚单抽，下调不追溯补发）。</div>
                `
                : `
                    <div class="${P}-hint" style="margin-top:8px;">
                        ${cfg.autoRunAfterTurn ? '✅ Stage A 已开启，将按已落盘剧情在后台顺风车判奖。' : '⚠ 当前未开启 Stage A（大纲与点评），成就模式无法自动发奖，请先在总览打开 Stage A。'}
                        档位：小支线 +1 · 关系突破 +1~2 · 阶段主线 +2~3 · 整卷完结 +4~5（单位为单抽星筹，取消字数/楼层低保，上限 40 枚，永久去重+冷却）。
                    </div>
                `);

        const curPool = normalizeFatePool(cfg.fatePool);
        const intervalCardHtml = `
            <div class="${P}-fc-seal-card" style="margin-bottom:10px;">
                <div class="${P}-fc-seal-content">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
                        <strong style="font-size:12.5px;">抽卡主牌池</strong>
                        <select id="${P}-fate-pool-select" class="${P}-input" style="min-width:210px;">
                            <option value="arcana_150" ${curPool === 'arcana_150' ? 'selected' : ''}>命运王牌 · 150 张六花色（默认）</option>
                            <option value="legacy_300" ${curPool === 'legacy_300' ? 'selected' : ''}>异数奇物 · 300 张旧池（副池）</option>
                        </select>
                    </div>
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                        <strong style="font-size:12.5px;">星筹供给模式</strong>
                        <select id="${P}-fate-accrual-mode" class="${P}-input" style="min-width:210px;">
                            <option value="milestone" ${curMode === 'milestone' ? 'selected' : ''}>沉浸里程碑成就模式（默认 · 上限 40）</option>
                            <option value="words" ${curMode === 'words' ? 'selected' : ''}>纯净字数模式（上限 35）</option>
                            <option value="floors" ${curMode === 'floors' ? 'selected' : ''}>按楼层模式（上限 35）</option>
                        </select>
                    </div>
                    ${paramRowHtml}
                </div>
            </div>
        `;

        const bindIntervalInput = () => {
            const poolEl = body.querySelector(`#${P}-fate-pool-select`);
            poolEl?.addEventListener('change', () => {
                const nextPool = normalizeFatePool(poolEl.value);
                getSettings().fatePool = nextPool;
                const cur = getCurrentFateState();
                if (cur) {
                    cur.fc.pool = nextPool;
                    void saveChatMeta();
                }
                saveSettings();
                codexPool = nextPool;
                renderPane();
            });
            const modeEl = body.querySelector(`#${P}-fate-accrual-mode`);
            modeEl?.addEventListener('change', () => {
                const nextMode = normalizeFateAccrualMode(modeEl.value);
                getSettings().fateAccrualMode = nextMode;
                saveSettings();
                const cur = getCurrentFateState();
                if (cur) {
                    cur.fc.maxCharges = getEffectiveMaxCharges(nextMode);
                    if (nextMode === FATE_ACCRUAL_MODES.WORDS && cur.fc.earnedThroughWords < 0 && cur.words > 0) {
                        cur.fc.earnedThroughWords = cur.words;
                    }
                    void saveChatMeta();
                }
                renderUnlockSettingsCard();
                renderOverviewAndOrb();
                updateNavDot();
                if (getActiveTab?.() === 'fate') renderPane();
            });
            const wordEl = body.querySelector(`#${P}-fate-word-interval`);
            wordEl?.addEventListener('change', () => {
                const next = normalizeFateWordInterval(wordEl.value);
                wordEl.value = String(next);
                getSettings().fateWordInterval = next;
                saveSettings();
                const cur = getCurrentFateState();
                if (cur) {
                    syncFateWordInterval(cur.fc, next, cur.words);
                    void saveChatMeta();
                }
                renderUnlockSettingsCard();
                renderOverviewAndOrb();
                updateNavDot();
                if (getActiveTab?.() === 'fate') renderPane();
            });
            const intervalEl = body.querySelector(`#${P}-fate-floor-interval`);
            intervalEl?.addEventListener('change', () => {
                const next = normalizeFateFloorInterval(intervalEl.value);
                intervalEl.value = String(next);
                getSettings().fateFloorInterval = next;
                saveSettings();
                const cur = getCurrentFateState();
                if (cur) {
                    syncFateFloorInterval(cur.fc, next, cur.floors);
                    void saveChatMeta();
                }
                renderUnlockSettingsCard();
                renderOverviewAndOrb();
                updateNavDot();
                if (getActiveTab?.() === 'fate') renderPane();
            });
        };

        if (cfg.fateFreeModeUnlocked) {
            body.innerHTML = `
                ${intervalCardHtml}
                <div class="${P}-fc-seal-card is-unlocked">
                    <div class="${P}-fc-seal-emblem is-unlocked" aria-hidden="true">${buildWaxSealSvg(true)}</div>
                    <div class="${P}-fc-seal-content">
                        <div class="${P}-fc-seal-head">
                            <strong>自由抽卡权限已解封</strong>
                            <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fate-free-relock">重新落印锁定</button>
                        </div>
                        <label class="${P}-fc-seal-toggle">
                            <input type="checkbox" id="${P}-fate-free-toggle" ${cfg.fateFreeModeEnabled ? 'checked' : ''} />
                            <span>开启自由抽卡模式（无星筹次数限制）</span>
                        </label>
                        <div class="${P}-hint">开启后取消“${modeSummary}”限制，适合试玩、测试与沙盒创作；关闭即恢复当前供给模式节奏。</div>
                    </div>
                </div>
            `;
            bindIntervalInput();
            body.querySelector(`#${P}-fate-free-toggle`)?.addEventListener('change', e => {
                getSettings().fateFreeModeEnabled = Boolean(e.target.checked);
                saveSettings();
                renderOverviewAndOrb();
                updateNavDot();
                if (getActiveTab?.() === 'fate') renderPane();
            });
            body.querySelector(`#${P}-fate-free-relock`)?.addEventListener('click', () => {
                const s = getSettings();
                s.fateFreeModeUnlocked = false;
                s.fateFreeModeEnabled = false;
                saveSettings();
                renderUnlockSettingsCard();
                renderOverviewAndOrb();
                updateNavDot();
                if (getActiveTab?.() === 'fate') renderPane();
            });
            return;
        }

        body.innerHTML = `
            ${intervalCardHtml}
            <div class="${P}-fc-seal-card is-locked" id="${P}-fc-seal-box">
                <div class="${P}-fc-seal-emblem is-locked" aria-hidden="true">${buildWaxSealSvg(false)}</div>
                <div class="${P}-fc-seal-content">
                    <div class="${P}-fc-seal-desc">当前为<strong>${modeSummary}</strong>。如需解封无次数限制的自由抽卡模式，请回答：<strong>本插件作者的署名是什么？</strong></div>
                    <div class="${P}-fc-seal-form">
                        <input type="text" id="${P}-fate-unlock-input" class="${P}-input ${P}-fc-seal-input" placeholder="输入作者署名（忽略大小写）" />
                        <button type="button" class="${P}-fc-ritual-btn is-gold is-compact" id="${P}-fate-unlock-btn"><span>✦</span> 验印解封</button>
                    </div>
                    <div class="${P}-hint ${P}-fc-seal-msg" id="${P}-fate-unlock-msg"></div>
                </div>
            </div>
        `;
        bindIntervalInput();
        const box = body.querySelector(`#${P}-fc-seal-box`);
        const input = body.querySelector(`#${P}-fate-unlock-input`);
        const msgEl = body.querySelector(`#${P}-fate-unlock-msg`);
        const doVerify = async () => {
            const ok = await verifyFateUnlockAnswer(input?.value || '');
            if (ok) {
                const s = getSettings();
                s.fateFreeModeUnlocked = true;
                s.fateFreeModeEnabled = true;
                saveSettings();
                synth.play('confirm');
                renderUnlockSettingsCard();
                renderOverviewAndOrb();
                updateNavDot();
                if (getActiveTab?.() === 'fate') renderPane();
                showTopToast('ready', '自由抽卡模式已解封', '可随时在高级设置或抽卡页切换', { autoHideMs: 2800 });
                return;
            }
            if (box) {
                box.classList.remove('is-shake', 'is-error');
                void box.offsetWidth;
                box.classList.add('is-shake', 'is-error');
            }
            if (msgEl) msgEl.textContent = '印记校验未通过，提示：可查看插件发布页或仓库的作者署名。';
        };
        body.querySelector(`#${P}-fate-unlock-btn`)?.addEventListener('click', () => { void doVerify(); });
        input?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); void doVerify(); } });
    }

    // ==================== Main Fate Tab Render ====================

    function buildActiveSlotProgressHtml(slot) {
        const isArcana = slot.pool === FATE_POOLS.ARCANA_150;
        const steps = isArcana
            ? [
                { key: 'armed', label: '待入场' },
                { key: 'seeding', label: '铺垫' },
                { key: 'active', label: '发酵' },
                { key: 'resolving', label: '可结清' },
            ]
            : [
                { key: 'armed', label: '待入场' },
                { key: 'active', label: '活跃中' },
                { key: 'resolving', label: '收束窗口' },
            ];
        const curIdx = isArcana
            ? (slot.stage === 'resolving' ? 3 : (slot.stage === 'active' ? 2 : (slot.stage === 'seeding' ? 1 : 0)))
            : (slot.stage === 'resolving' ? 2 : (slot.stage === 'active' ? 1 : 0));
        return `
            <div class="${P}-fc-progress-track ${slot.paused ? 'is-paused' : ''}">
                ${steps.map((st, idx) => `
                    <span class="${P}-fc-progress-step ${idx <= curIdx ? 'is-done' : ''} ${idx === curIdx ? 'is-current' : ''} ${st.key === 'seeding' && idx === curIdx ? 'is-seeding' : ''}">
                        <span class="${P}-fc-progress-node"></span>
                        <span>${st.label}</span>
                    </span>
                `).join('')}
            </div>
        `;
    }

    function renderPane() {
        const modalRoot = getModalRoot?.();
        const root = modalRoot?.querySelector(`#${P}-fate-root`);
        if (!root) return;
        const cur = getCurrentFateState();
        const cfg = getSettings();
        if (!cur) {
            inlineDrawSig = '';
            root.innerHTML = `<div class="${P}-empty">请先打开一个聊天存档，再进入奇遇抽卡。</div>`;
            return;
        }
        const { fc, floors, words, mode } = cur;
        const freeMode = isFreeModeActive(cfg);
        const effCap = getEffectiveMaxCharges(mode);

        // Immediately settle any already-earned tokens on open (idempotent; watermark advances past threshold).
        if (!freeMode && fc.charges < effCap) {
            let autoAward = { gained: 0 };
            if (mode === FATE_ACCRUAL_MODES.WORDS && fc.earnedThroughWords >= 0 && words > 0) {
                autoAward = awardFateCardChargesByWords(fc, words);
            } else if (mode === FATE_ACCRUAL_MODES.FLOORS && fc.earnedThroughFloor >= 0 && floors > 0) {
                autoAward = awardFateCardCharges(fc, floors);
            }
            if (autoAward.gained > 0) {
                void saveChatMeta();
                renderOverviewAndOrb();
                updateNavDot();
                showTopToast('ready', `奇遇星筹 +${autoAward.gained}`, `已自动结算，当前可用 ${fc.charges}/${effCap} 枚`, { autoHideMs: 2800 });
            }
        }

        const isOverflow = fc.charges > effCap;
        const highestLast = getHighestRarity(fc.lastDraw);
        const allFlipped = fc.lastDraw.length > 0 && fc.lastDraw.every(d => d.flipped);

        // Charge meter adapts to the active accrual mode (words / floors / milestone)
        let chargePipsHtml = '';
        if (freeMode) {
            chargePipsHtml = `<div class="${P}-fc-free-banner"><span>✦</span> 自由占命模式 · 无限星筹（已抽 ${fc.freeModeUsedCount} 次）</div>`;
        } else if (mode === FATE_ACCRUAL_MODES.MILESTONE) {
            const pct = Math.min(100, Math.round((fc.charges / Math.max(1, effCap)) * 100));
            chargePipsHtml = `
                <div class="${P}-fc-tokens-group">
                    <div class="${P}-fc-tokens-row" title="成就模式星筹上限 ${FATE_CARD_MILESTONE_MAX_CHARGES} 枚">
                        <span class="${P}-fc-token ${fc.charges > 0 ? 'is-lit' : ''}" aria-hidden="true"><span>✦</span></span>
                        <span class="${P}-fc-tokens-num"><strong>${fc.charges}</strong>/${effCap} 枚星筹 · 成就模式</span>
                    </div>
                    <div class="${P}-fc-floor-meter">
                        <div class="${P}-fc-floor-bar"><span style="width:${pct}%"></span></div>
                        <span class="${P}-fc-floor-txt">${cfg.autoRunAfterTurn ? 'Stage A 后台按支线/关系/主线/整卷自动判奖' : '⚠ 请先开启 Stage A（大纲与点评）以启用自动判奖'}</span>
                    </div>
                </div>
            `;
        } else if (mode === FATE_ACCRUAL_MODES.WORDS) {
            const wInt = normalizeFateWordInterval(fc.wordInterval);
            const anchorW = fc.earnedThroughWords >= 0 ? fc.earnedThroughWords : words;
            const remWords = Math.max(0, anchorW + wInt - words);
            const progWords = fc.charges >= effCap ? wInt : Math.max(0, wInt - remWords);
            const wordPct = Math.min(100, Math.round((progWords / Math.max(1, wInt)) * 100));
            const statusText = fc.charges >= effCap
                ? (isOverflow ? `当前持有 ${fc.charges} 枚（切换前溢出已完整保留）` : '星筹已满盈')
                : (remWords === 0 ? `✦ 已达标，等待结算（${wInt.toLocaleString('en-US')}/${wInt.toLocaleString('en-US')}）` : `距下枚星筹还需 ${remWords.toLocaleString('en-US')} 纯字（${progWords.toLocaleString('en-US')}/${wInt.toLocaleString('en-US')}）`);
            chargePipsHtml = `
                <div class="${P}-fc-tokens-group">
                    <div class="${P}-fc-tokens-row" title="星筹储量：${fc.charges}/${effCap}">
                        <span class="${P}-fc-token ${fc.charges > 0 ? 'is-lit' : ''}" aria-hidden="true"><span>✦</span></span>
                        <span class="${P}-fc-tokens-num"><strong>${fc.charges}</strong>/${effCap} 枚星筹${isOverflow ? ' · 溢出保留' : ''}</span>
                    </div>
                    <div class="${P}-fc-floor-meter">
                        <div class="${P}-fc-floor-bar"><span style="width:${wordPct}%"></span></div>
                        <span class="${P}-fc-floor-txt">${statusText}</span>
                    </div>
                </div>
            `;
        } else {
            const remFloors = Math.max(0, fc.earnedThroughFloor + fc.floorInterval - floors);
            const progFloors = fc.charges >= effCap ? fc.floorInterval : Math.max(0, fc.floorInterval - remFloors);
            const floorPct = Math.min(100, Math.round((progFloors / Math.max(1, fc.floorInterval)) * 100));
            const statusText = fc.charges >= effCap
                ? (isOverflow ? `当前持有 ${fc.charges} 枚（切换前溢出已完整保留）` : '星筹已满盈')
                : (remFloors === 0 ? `✦ 已达标，等待结算（${fc.floorInterval}/${fc.floorInterval}）` : `距下枚星筹还需 ${remFloors} 楼（${progFloors}/${fc.floorInterval}）`);
            chargePipsHtml = `
                <div class="${P}-fc-tokens-group">
                    <div class="${P}-fc-tokens-row" title="星筹储量：${fc.charges}/${effCap}">
                        <span class="${P}-fc-token ${fc.charges > 0 ? 'is-lit' : ''}" aria-hidden="true"><span>✦</span></span>
                        <span class="${P}-fc-tokens-num"><strong>${fc.charges}</strong>/${effCap} 枚星筹${isOverflow ? ' · 溢出保留' : ''}</span>
                    </div>
                    <div class="${P}-fc-floor-meter">
                        <div class="${P}-fc-floor-bar"><span style="width:${floorPct}%"></span></div>
                        <span class="${P}-fc-floor-txt">${statusText}</span>
                    </div>
                </div>
            `;
        }

        // Dual pity: SSR 30-pull hard pity (1..20 = 2%, 21..29 +8%/pull, 30 = 100%) + unified global 5-pull SR+ pity
        const pityTotalPips = 12;
        const ssrMisses = Math.max(0, Math.floor(Number(fc.pitySsrMisses) || 0));
        const srMisses = Math.max(0, Math.floor(Number(fc.pitySrMisses) || 0));
        const curSsrRate = getSsrRateForPity(ssrMisses);
        const pityHot = ssrMisses >= FATE_CARD_PITY_THRESHOLD - 1;
        const pityRamp = ssrMisses >= FATE_CARD_SOFT_PITY_START && !pityHot;
        const srLeft = Math.max(1, FATE_CARD_SR_PITY_THRESHOLD - srMisses);
        const ssrLeft = Math.max(1, FATE_CARD_PITY_THRESHOLD - ssrMisses);
        const pityLitPips = pityHot
            ? pityTotalPips
            : (ssrMisses <= 0 ? 0 : Math.max(1, Math.min(pityTotalPips - 1, Math.floor((ssrMisses / FATE_CARD_PITY_THRESHOLD) * pityTotalPips))));
        const pityLabel = pityHot
            ? '✦ 炽日必出已就绪'
            : (pityRamp ? `炽日概率 UP · ${Math.round(curSsrRate * 100)}%` : '双轨保底');
        const srCountTxt = srLeft === 1 ? '必出' : `${srLeft}抽`;
        const ssrCountTxt = ssrLeft === 1 ? '必出' : `${ssrLeft}抽`;
        const pityTrackHtml = `
            <div class="${P}-fc-pity-track ${(pityHot || pityRamp) ? 'is-hot' : ''}" title="1~20 抽基础 2%；21~29 抽每抽 +8%（10%~74%）；第 30 抽必出 SSR；单抽五连统一每 5 抽必出 SR+（连出 4 张 R 后第 5 抽必出，出金双清零）。当前：SSR 已垫 ${ssrMisses}/${FATE_CARD_PITY_THRESHOLD}，SR+ 已垫 ${srMisses}/${FATE_CARD_SR_PITY_THRESHOLD}">
                <span class="${P}-fc-pity-label">${pityLabel}</span>
                <div class="${P}-fc-pity-pips">
                    ${Array.from({ length: pityTotalPips }, (_, idx) => `
                        <span class="${P}-fc-pity-pip ${idx < pityLitPips ? 'is-lit' : ''}"></span>
                    `).join('')}
                </div>
                <span class="${P}-fc-pity-num">距 SR+ ${srCountTxt} · 距 SSR ${ssrCountTxt}</span>
            </div>
        `;

        // Active slots (4-state long-breathing lifecycle for arcana_150, legacy compat for legacy_300)
        const curPool = normalizeFatePool(cfg.fatePool);
        fc.pool = curPool;
        const activeNoticeHtml = `<div class="${P}-hint" style="margin:0 0 6px;opacity:.82;">同时生效上限 ${FATE_CARD_MAX_ACTIVE_SLOTS} 张（建议保持 1~2 张）；重磅牌与铸核牌会按自然节奏经历「待入场 → 铺垫 → 发酵 → 结清消散」，绝不强迫一章演完。</div>`;
        const activeHtml = fc.activeSlots.length === 0
            ? `${activeNoticeHtml}<div class="${P}-fc-empty-tray">当前无生效卡牌。翻开卡面查看效果与必随代价（可选填落点）拍出，即可按自然节奏织入故事。</div>`
            : activeNoticeHtml + fc.activeSlots.map(slot => {
                const card = getFateCardById(slot.id);
                if (!card) return '';
                const isArcana = card.pool === FATE_POOLS.ARCANA_150;
                const meta = getTierMeta(card.rarity);
                const defCount = Number(slot.deferredTurns) || 0;
                const seedCount = Number(slot.seedingTurns) || 0;
                const turnBadge = slot.paused
                    ? '已暂停'
                    : (slot.stage === 'armed'
                        ? (defCount > 0 ? `待入场 · 顺延 ${defCount} 轮` : '待自然入场')
                        : (slot.stage === 'seeding'
                            ? `🌱 铺垫蓄压（已 ${seedCount} 章）`
                            : (isArcana
                                ? `${slot.turnsElapsed}/${slot.maxTurns} 章（底线 ${slot.minTurns}）`
                                : (slot.maxTurns > 0
                                    ? `第 ${slot.turnsElapsed}/${slot.maxTurns} 轮（保底 ${slot.minTurns || 0}）`
                                    : `常驻 · 已历 ${slot.turnsElapsed} 轮`))));
                const defThreshold = Number(slot.deferredHintAt) || FATE_CARD_DEFERRED_HINT_THRESHOLD;
                const showDefWarn = slot.stage === 'armed' && defCount >= defThreshold;
                const showMaxNudge = isArcana && slot.maxReached;
                const peeked = peekBackIds.has(slot.id);
                const effectTxt = formatUiCardCopy(isArcana ? (card.effect || card.upright) : card.teaser);
                const costTxt = formatUiCardCopy(card.costHint || card.inverted || '');
                const shortCat = isArcana ? card.suitLabel : getShortFateCategory(card.category, meta.tierTag.slice(0, 2));
                const paceBadgeHtml = isArcana
                    ? `<span class="${P}-fc-pace-pill ${card.seedFirst ? 'is-seed' : 'is-instant'}">${card.seedFirst ? '慢慢铺垫' : '当章切入'}</span>`
                    : '';
                const showSeedReassure = isArcana && card.seedFirst && !slot.paused && (slot.stage === 'armed' || slot.stage === 'seeding') && !showDefWarn;
                return `
                    <div class="${P}-fc-tray-card ${meta.cls} ${slot.paused ? 'is-paused' : ''}">
                        <div class="${P}-fc-tray-accent" aria-hidden="true"></div>
                        <div class="${P}-fc-tray-body">
                            <div class="${P}-fc-tray-head">
                                <span class="${P}-tarot-crest ${meta.cls}">
                                    <span class="${P}-tarot-crest-ico">${buildTierCrestSvg(card.rarity)}</span>
                                    <span>${card.rarity}</span>
                                </span>
                                <strong class="${P}-fc-tray-title">《${escapeHtml(card.title)}》</strong>
                                <span class="${P}-fc-tray-cat">${escapeHtml(shortCat)}</span>
                                ${paceBadgeHtml}
                                <span class="${P}-fc-tray-turn">${turnBadge}</span>
                            </div>
                            ${buildActiveSlotProgressHtml(slot)}
                            ${slot.targetHint ? `<div class="${P}-fc-slot-target">🎯 指定落点：${escapeHtml(slot.targetHint)}</div>` : ''}
                            ${showSeedReassure ? `<div class="${P}-hint" style="margin:4px 0;opacity:.82;">铺垫型卡牌：正在借传闻或侧面细节慢慢引入，并非未触发。</div>` : ''}
                            ${showDefWarn ? `<div class="${P}-hint" style="margin:4px 0;color:#d9a441;">已连续顺延 ${defCount} 轮（未扣寿命），后续合适时导演会优先评估是否先埋暗种；也可撤回手牌换张先打。</div>` : ''}
                            ${showMaxNudge ? `<div class="${P}-hint" style="margin:4px 0;color:#d9a441;">已达建议宽上限 ${slot.maxTurns} 章（未强砍剧情）：若仍在发酵可留着继续演，已完结可点「标记已消散」。</div>` : ''}
                            <div class="${P}-fc-tray-teaser">${escapeHtml(effectTxt)}</div>
                            ${costTxt ? `
                                <div class="${P}-tarot-risk is-inline">
                                    <span class="${P}-tarot-risk-tag">必随代价</span>
                                    <span class="${P}-tarot-risk-txt">${escapeHtml(costTxt)}</span>
                                </div>
                            ` : ''}
                            <div class="${P}-fc-scroll-reveal ${peeked ? 'is-open' : ''}">
                                ${peeked ? `
                                    <div class="${P}-fc-back-scroll">
                                        ${isArcana
                                            ? `<div><strong>核心效果：</strong>${escapeHtml(card.effect || card.upright)}</div><div><strong>必随代价：</strong>${escapeHtml(card.costHint || card.inverted)}</div><div><strong>节奏：</strong>底线 ${slot.minTurns} 章 / 宽上限 ${slot.maxTurns} 章${card.castsAnchor ? ' · 消散后刻真名铭牌' : ''}${card.catalystOnly ? ' · 因果催化（禁凭空灌顶）' : ''}</div>`
                                            : `<div><strong>完整机制：</strong>${escapeHtml(card.mechanism)}</div><div><strong>代价细则：</strong>${escapeHtml(card.cost)}</div><div><strong>退场边界：</strong>${escapeHtml(card.exitBoundary)}</div>`}
                                    </div>
                                ` : ''}
                            </div>
                            <div class="${P}-fc-tray-actions">
                                ${(slot.stage === 'armed' || slot.stage === 'seeding') ? `<button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="landed" data-fc-id="${card.id}">标记已入局</button>` : ''}
                                ${slot.stage !== 'armed' && (isArcana || card.rarity !== 'SSR') ? `<button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="resolve" data-fc-id="${card.id}">${isArcana ? '标记已消散' : '标记已消化'}</button>` : ''}
                                <button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="retract" data-fc-id="${card.id}" title="未损耗寿命退回手牌">撤回手牌</button>
                                <button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="pause" data-fc-id="${card.id}">${slot.paused ? '继续生效' : '暂停'}</button>
                                <button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="archive" data-fc-id="${card.id}">立即退场</button>
                                <button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="peek" data-fc-id="${card.id}">${peeked ? '收起详情' : '查看详情'}</button>
                            </div>
                        </div>
                    </div>
                `;
            }).join('');

        // Hand / Backpack tray (8 slots)
        const handHtml = fc.hand.length === 0
            ? ''
            : `
                <div class="${P}-fate-section">
                    <div class="${P}-fate-subhead">
                        <span>手牌收藏</span>
                        <span class="${P}-fate-subcount">${fc.hand.length} / ${FATE_CARD_MAX_HAND}</span>
                    </div>
                    <div class="${P}-fate-hand-grid">
                        ${fc.hand.map(h => {
                            const c = getFateCardById(h.id);
                            if (!c) return '';
                            const isArcana = c.pool === FATE_POOLS.ARCANA_150;
                            const meta = getTierMeta(c.rarity);
                            const shortType = isArcana
                                ? `${c.suitLabel} · ${c.minTurns}–${c.maxTurns}章`
                                : getShortFateCategory(c.category, meta.tierTag.slice(0, 2));
                            const teaser = formatUiCardCopy(isArcana ? c.upright : c.teaser);
                            return `
                                <div class="${P}-fc-tray-card is-hand ${meta.cls}">
                                    <div class="${P}-fc-tray-accent" aria-hidden="true"></div>
                                    <div class="${P}-fc-tray-body">
                                        <div class="${P}-fc-tray-head">
                                            <span class="${P}-tarot-crest ${meta.cls}">
                                                <span class="${P}-tarot-crest-ico">${buildTierCrestSvg(c.rarity)}</span>
                                                <span>${c.rarity}</span>
                                            </span>
                                            <strong class="${P}-fc-tray-title">《${escapeHtml(c.title)}》</strong>
                                            <span class="${P}-fc-tray-cat">${escapeHtml(shortType)}</span>
                                            ${isArcana ? `<span class="${P}-fc-pace-pill ${c.seedFirst ? 'is-seed' : 'is-instant'}">${c.seedFirst ? '慢慢铺垫' : '当章切入'}</span>` : ''}
                                        </div>
                                        <div class="${P}-fc-tray-teaser">${escapeHtml(teaser)}</div>
                                        <div class="${P}-fc-tray-actions">
                                            <button type="button" class="${P}-fc-ritual-btn is-gold is-compact" data-fc-act="${isArcana ? 'inspect-hand' : 'activate'}" data-fc-id="${c.id}"><span>✦</span> ${isArcana ? '查看并拍出' : '投入命运'}</button>
                                            <button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="drop-hand" data-fc-id="${c.id}">移出</button>
                                        </div>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;

        // Cast memorial plaques (max 5 unsealed injected; ZERO ongoing buffs)
        const imprintsList = Array.isArray(fc.lastingImprints) ? fc.lastingImprints : [];
        const activeImprintCount = imprintsList.filter(x => x && !x.sealed).length;
        const imprintsHtml = imprintsList.length === 0
            ? ''
            : `
                <div class="${P}-fate-section">
                    <div class="${P}-fate-subhead">
                        <span>铸核真名铭牌（无特权 · 仅防失忆）</span>
                        <span class="${P}-fate-subcount">挂载 ${activeImprintCount} / ${FATE_CARD_MAX_IMPRINTS}（共 ${imprintsList.length} 枚）</span>
                    </div>
                    <div class="${P}-fc-imprint-grid">
                        ${imprintsList.slice().reverse().map(imp => `
                            <div class="${P}-fc-imprint-card ${imp.sealed ? 'is-sealed' : ''}">
                                <div class="${P}-fc-imprint-head">
                                    <span class="${P}-fc-imprint-badge">${escapeHtml(imp.suitLabel || '铭牌')} · ${escapeHtml(imp.rarity || 'SR')}</span>
                                    <strong>《${escapeHtml(imp.title || imp.cardId)}》</strong>
                                    <span class="${P}-fc-imprint-state">${imp.sealed ? '已封印' : '挂载中'}</span>
                                </div>
                                <div class="${P}-fc-imprint-anchor">${escapeHtml(imp.anchor || '')}</div>
                                <div class="${P}-fc-tray-actions" style="margin-top:4px;">
                                    <button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="imprint-seal" data-fc-id="${escapeHtml(imp.id)}">${imp.sealed ? '重新挂载' : '封印腾位'}</button>
                                    <button type="button" class="${P}-btn ${P}-btn-sm" data-fc-act="imprint-remove" data-fc-id="${escapeHtml(imp.id)}">移除</button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;

        // Global Read-Only Dual-Tab Museum Codex (150 arcana + 300 legacy)
        const codex = readCodex();
        const activeCodexBank = codexPool === FATE_POOLS.LEGACY_300 ? FATE_CARDS_300 : ARCANA_CARDS_150;
        const cStats = getFateCodexStats(codex, activeCodexBank);
        const arcanaStats = getFateCodexStats(codex, ARCANA_CARDS_150);
        const legacyStats = getFateCodexStats(codex, FATE_CARDS_300);
        const codexFiltered = codexOpen
            ? activeCodexBank.filter(c => {
                if (codexPool === FATE_POOLS.ARCANA_150 && codexSuit !== 'ALL' && c.suit !== codexSuit) return false;
                const entry = codex.entries[c.id];
                if (codexFilter === 'R' || codexFilter === 'SR' || codexFilter === 'SSR') return c.rarity === codexFilter;
                if (codexFilter === 'UNLOCKED') return Boolean(entry && entry.drawnCount > 0);
                if (codexFilter === 'EXPERIENCED') return Boolean(entry && entry.experienced);
                return true;
            })
            : [];
        const codexHtml = `
            <div class="${P}-fate-section ${P}-fc-codex-section">
                <div class="${P}-fate-subhead">
                    <span>万象图鉴（跨存档只读典藏）</span>
                    <div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span class="${P}-fate-subcount">王牌 ${arcanaStats.unlocked}/${arcanaStats.total} · 异数 ${legacyStats.unlocked}/${legacyStats.total}</span>
                        <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fc-codex-toggle">${codexOpen ? '收起图鉴' : '展开图鉴'}</button>
                    </div>
                </div>
                ${codexOpen ? `
                    <div class="${P}-fc-codex-pooltabs">
                        <button type="button" class="${P}-btn ${P}-btn-sm ${codexPool === FATE_POOLS.ARCANA_150 ? 'is-active' : ''}" data-fc-codex-pool="arcana_150">命运王牌（${arcanaStats.unlocked}/${arcanaStats.total}）</button>
                        <button type="button" class="${P}-btn ${P}-btn-sm ${codexPool === FATE_POOLS.LEGACY_300 ? 'is-active' : ''}" data-fc-codex-pool="legacy_300">异数奇物（${legacyStats.unlocked}/${legacyStats.total}）</button>
                    </div>
                    ${codexPool === FATE_POOLS.ARCANA_150 ? `
                        <div class="${P}-fc-codex-filters" style="margin-top:6px;">
                            <button type="button" class="${P}-btn ${P}-btn-sm ${codexSuit === 'ALL' ? 'is-active' : ''}" data-fc-codex-suit="ALL">全部花色</button>
                            ${ARCANA_SUITS.map(s => `<button type="button" class="${P}-btn ${P}-btn-sm ${codexSuit === s.key ? 'is-active' : ''}" data-fc-codex-suit="${s.key}">${s.label}</button>`).join('')}
                        </div>
                    ` : ''}
                    <div class="${P}-fc-codex-filters">
                        ${[
                            ['ALL', `全部 ${cStats.total}`],
                            ['R', `R ${cStats.byRarity.R.unlocked}/${cStats.byRarity.R.total}`],
                            ['SR', `SR ${cStats.byRarity.SR.unlocked}/${cStats.byRarity.SR.total}`],
                            ['SSR', `SSR ${cStats.byRarity.SSR.unlocked}/${cStats.byRarity.SSR.total}`],
                            ['UNLOCKED', `已收藏 ${cStats.unlocked}`],
                            ['EXPERIENCED', `已亲历 ${cStats.experienced}`],
                        ].map(([key, label]) => `
                            <button type="button" class="${P}-btn ${P}-btn-sm ${codexFilter === key ? 'is-active' : ''}" data-fc-codex-filter="${key}">${label}</button>
                        `).join('')}
                    </div>
                    <div class="${P}-fc-codex-grid">
                        ${codexFiltered.map(c => {
                            const entry = codex.entries[c.id];
                            const unlocked = Boolean(entry && entry.drawnCount > 0);
                            const experienced = Boolean(entry && entry.experienced);
                            const meta = getTierMeta(c.rarity);
                            const shortType = c.pool === FATE_POOLS.ARCANA_150
                                ? c.suitLabel
                                : getShortFateCategory(c.category, meta.tierTag.slice(0, 2));
                            return `
                                <button type="button" class="${P}-fc-codex-tile ${meta.cls} ${unlocked ? 'is-unlocked' : 'is-locked'}"
                                        ${unlocked ? `data-fc-act="codex-peek" data-fc-id="${c.id}"` : 'disabled'}>
                                    <span class="${P}-fc-codex-top">
                                        <span class="${P}-fc-codex-tier">${c.rarity}</span>
                                        <span class="${P}-fc-codex-id">${c.id}</span>
                                    </span>
                                    <span class="${P}-fc-codex-type">${unlocked ? escapeHtml(shortType) : '封印'}</span>
                                    <span class="${P}-fc-codex-name">${unlocked ? escapeHtml(c.title) : '？？？'}</span>
                                    <span class="${P}-fc-codex-mark">${experienced ? '已亲历' : (unlocked ? '已收藏' : '未启封')}</span>
                                </button>
                            `;
                        }).join('')}
                    </div>
                ` : ''}
            </div>
        `;

        // Settled anchors
        const anchorsHtml = (!showSettledAnchors || fc.settledAnchors.length === 0)
            ? ''
            : `
                <div class="${P}-fate-section">
                    <div class="${P}-fate-subhead">
                        <span>已沉淀轻度奇遇</span>
                        <span class="${P}-fate-subcount">${fc.settledAnchors.length}</span>
                    </div>
                    <div class="${P}-fc-anchor-list">
                        ${fc.settledAnchors.slice(-6).map(a => `<div class="${P}-fc-anchor-chip">✦ ${escapeHtml(a.text)}</div>`).join('')}
                    </div>
                </div>
            `;

        // Milestone reward ledger (only in milestone mode)
        const milestoneLogHtml = (mode === FATE_ACCRUAL_MODES.MILESTONE && Array.isArray(fc.awardedMilestones) && fc.awardedMilestones.length > 0)
            ? `
                <div class="${P}-fate-section">
                    <div class="${P}-fate-subhead">
                        <span>最近里程碑赏赐</span>
                        <span class="${P}-fate-subcount">${fc.awardedMilestones.length}</span>
                    </div>
                    <div class="${P}-fc-anchor-list">
                        ${fc.awardedMilestones.slice(-6).reverse().map(m => `<div class="${P}-fc-anchor-chip">✦ +${m.amount} · ${escapeHtml(m.label || m.tier)}${m.reason ? `｜${escapeHtml(m.reason)}` : ''}</div>`).join('')}
                    </div>
                </div>
            `
            : '';

        // Inline tarot deck stage
        const poolLabel = curPool === FATE_POOLS.LEGACY_300 ? '异数奇物 · 三百旧池' : '命运王牌 · 150 张六花色';
        const modeShortLabel = mode === FATE_ACCRUAL_MODES.MILESTONE
            ? '成就里程碑'
            : (mode === FATE_ACCRUAL_MODES.FLOORS
                ? `每 ${normalizeFateFloorInterval(fc.floorInterval)} 楼 +1`
                : `每 ${normalizeFateWordInterval(fc.wordInterval).toLocaleString('en-US')} 字 +1`);
        const accrualHelpHtml = helpPopoverMode === 'accrual' ? `
            <div class="${P}-fc-accrual-popover" role="dialog" aria-label="星筹获取方式说明">
                <div class="${P}-fc-accrual-pop-head">
                    <strong>星筹获取方式 · ${escapeHtml(modeShortLabel)}</strong>
                    <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fc-accrual-close">收起</button>
                </div>
                <div class="${P}-fc-accrual-pop-body">
                    ${mode === FATE_ACCRUAL_MODES.MILESTONE ? `
                        <div class="${P}-fc-accrual-grid">
                            <span>小支线完结</span><strong>+1 筹</strong>
                            <span>关系实质突破</span><strong>+1~2 筹</strong>
                            <span>阶段主线清算</span><strong>+3 筹</strong>
                            <span>整卷彻底完结</span><strong>+5~6 筹</strong>
                        </div>
                        <p class="${P}-hint" style="margin:6px 0 0;">Stage A 后台顺风车判奖 · 已领事件自动防重 · 上限 ${FATE_CARD_MILESTONE_MAX_CHARGES} 筹。想改用「纯净字数」或「按楼层」，请前往「接口与高级」切换。</p>
                    ` : `<p class="${P}-hint" style="margin:0;">当前按 ${escapeHtml(modeShortLabel)} 自动发放星筹（上限 ${FATE_CARD_MAX_CHARGES} 筹）。可前往「接口与高级」切回「成就里程碑」模式。</p>`}
                    <div style="margin-top:8px;display:flex;justify-content:flex-end;">
                        <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fc-accrual-jump">前往「接口与高级」切换 →</button>
                    </div>
                </div>
            </div>
        ` : (helpPopoverMode === 'guide' ? `
            <div class="${P}-fc-accrual-popover" role="dialog" aria-label="奇遇玩法指南与六花色场景速查">
                <div class="${P}-fc-accrual-pop-head">
                    <strong>玩法指南 · 推荐用法与六花色场景速查</strong>
                    <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fc-accrual-close">收起</button>
                </div>
                <div class="${P}-fc-accrual-pop-body">
                    <ul class="${P}-fc-guide-tips">
                        <li><strong>双池定位：</strong>默认<strong>「命运王牌 · 150」</strong>重剧情节奏、人物与暗线铺垫，每卡必带代价且自然收尾，无永久数值外挂；副池<strong>「异数奇物 · 300」</strong>含较多带刺异能、怪奇道具与法则/时间脑洞，金手指感更强（SSR 占 30%），想整活或偏奇幻爽感时再切。</li>
                        <li><strong>克制挂槽：</strong>上限 ${FATE_CARD_MAX_ACTIVE_SLOTS} 槽，长篇建议同时只挂 <strong>1~2 张</strong>，避免多条走势互抢戏份。</li>
                        <li><strong>收益必伴代价：</strong>每张牌都自带<strong>核心效果 + 对应代价</strong>（无白给外挂），可填 1 行定向对象；全员自然收尾，48 张人物/器物牌收尾后留下无增益留痕（上限 5 枚）。</li>
                        <li><strong>入场快慢有别：</strong>150 张主池中 <strong>42 张「当章切入」</strong>可即刻触发，<strong>108 张「慢慢铺垫」</strong>会先借传闻与细节逐步引入。</li>
                        <li><strong>顺势铺垫不拒单：</strong>若当下在激战或场合不合，系统先延后 1 轮或暗中铺垫，随自然节奏展开。</li>
                    </ul>
                    <div class="${P}-fc-guide-grid">
                        <span><b>权柄</b>（节奏/改局）</span><span>卡文平淡、想放慢特写或掀翻僵局时</span>
                        <span><b>缘契</b>（关键人物）</span><span>需要新关键人物自然入场、补足对手或羁绊时</span>
                        <span><b>遗物</b>（关键道具）</span><span>想添一件带代价的关键道具、信物或异宝时</span>
                        <span><b>暗网</b>（势力门槛）</span><span>想把故事拉进隐秘圈层、旧债或地下交易时</span>
                        <span><b>蜕变</b>（破境/伴生）</span><span>长期铺垫到期，或想引出非人伴生伙伴时</span>
                        <span><b>场域</b>（据点/天时）</span><span>准备换地图、落脚新据点或改变大环境氛围时</span>
                    </div>
                </div>
            </div>
        ` : '');

        const revealedCards = fc.lastDraw.filter(d => d.flipped);
        const highestRevealed = revealedCards.length > 0 ? getHighestRarity(revealedCards) : 'R';
        const drawHtml = fc.lastDraw.length === 0
            ? `
                <div class="${P}-fate-altar is-idle">
                    <div class="${P}-fc-altar-rig">${buildAstrolabeSvg(P)}</div>
                    <div class="${P}-fate-altar-title">${poolLabel}</div>
                    <div class="${P}-hint" style="margin:2px 0 6px;opacity:.88;">${curPool === FATE_POOLS.ARCANA_150 ? '六系命运牌 · 每卡必伴代价 · 自然收尾 · 建议同时挂 1~2 张' : '抽到可仅作收藏，不点「投入命运」不会影响正文。'}</div>
                    <div class="${P}-fc-altar-rates">
                        <span class="${P}-fc-rate-pill tier-r">R 星灯 88%</span>
                        <span class="${P}-fc-rate-pill tier-sr">SR 月龛 10%</span>
                        <span class="${P}-fc-rate-pill tier-ssr">SSR 炽日 2%</span>
                    </div>
                    <div class="${P}-hint">1 星筹 = 1 单抽 · 每 5 抽必出 SR+（单抽/五连统一 · 含金） · 21~29 抽软保底 · 30 抽必出 SSR · 五连赠「改命重洗 ×1」</div>
                </div>
            `
            : `
                <div class="${P}-fate-stage omen-${highestRevealed.toLowerCase()}">
                    <div class="${P}-fate-fan" id="${P}-fc-inline-fan">
                        ${fc.lastDraw.map((item, idx) => buildTarotCardHtml(item, idx, fc.lastDraw.length, { inOverlay: false })).join('')}
                    </div>
                    <div class="${P}-fate-stage-bar">
                        <button type="button" class="${P}-fc-ritual-btn is-brass is-compact" id="${P}-fc-flip-all" ${allFlipped ? 'disabled' : ''}>
                            <span>✦</span> ${allFlipped ? '已全部启封' : '骨牌连翻'}
                        </button>
                        <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fc-stow-all">全部收藏</button>
                        <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fc-open-stage">全屏展开</button>
                        <button type="button" class="${P}-btn ${P}-btn-sm" id="${P}-fc-dismiss-draw">收起牌组</button>
                        <span class="${P}-hint">余 ${getRemainingPicks(fc)} 张${fc.rerollUsed ? '' : ' · 可改命重洗 ×1'}</span>
                    </div>
                </div>
            `;

        root.innerHTML = `
            <div class="${P}-fc-dashboard">
                <div class="${P}-fc-dash-top">
                    <div class="${P}-fc-dash-brand">
                        <span class="${P}-fc-dash-glyph">✦</span>
                        <div>
                            <div class="${P}-fc-dash-title">奇遇抽卡 · ${curPool === FATE_POOLS.ARCANA_150 ? '命运王牌' : '异数秘匣'} ${renderParamHelpBtn('fateCardsDraw')}</div>
                            <div class="${P}-fc-dash-sub">${curPool === FATE_POOLS.ARCANA_150 ? '150 张六花色 · 必随代价 · 单抽问号启封 · 消散留铭牌' : '300 则旧池 · 五连享改命重洗 ×1 · 跨存档典藏'}</div>
                        </div>
                    </div>
                    <div class="${P}-fc-dash-pills">
                        <span class="${P}-fc-accrual-pill">
                            <span>获取：${escapeHtml(modeShortLabel)}</span>
                            <button type="button" class="${P}-fc-qmark-btn" id="${P}-fc-accrual-help" title="查看星筹获取方式与推荐玩法">?</button>
                            <button type="button" class="${P}-fc-accrual-link" id="${P}-fc-accrual-link" title="前往「接口与高级」切换获取方式">调整</button>
                        </span>
                        <button type="button" class="${P}-fc-guide-btn" id="${P}-fc-guide-btn" title="查看奇遇推荐用法与六花色场景速查">玩法指南</button>
                        <label class="${P}-fc-sound-pill" title="默认静音，可开启 Web Audio 轻钟鸣与翻牌音效">
                            <input type="checkbox" id="${P}-fc-sound" ${cfg.fateSoundEnabled ? 'checked' : ''} />
                            <span>${cfg.fateSoundEnabled ? '🔊 音效' : '🔇 静音'}</span>
                        </label>
                    </div>
                </div>
                ${accrualHelpHtml}
                <div class="${P}-fc-pool-bar">
                    <div class="${P}-fc-pool-switch" role="group" aria-label="切换抽卡卡池">
                        <button type="button" class="${P}-fc-pool-btn ${curPool === FATE_POOLS.ARCANA_150 ? 'is-active' : ''}" data-fc-pool-switch="arcana_150" aria-pressed="${curPool === FATE_POOLS.ARCANA_150}">
                            <strong>命运王牌 · 150</strong>
                            <span>默认推荐</span>
                        </button>
                        <button type="button" class="${P}-fc-pool-btn ${curPool === FATE_POOLS.LEGACY_300 ? 'is-active is-alt' : ''}" data-fc-pool-switch="legacy_300" aria-pressed="${curPool === FATE_POOLS.LEGACY_300}">
                            <strong>异数奇物 · 300</strong>
                            <span>偏金手指 / 脑洞</span>
                        </button>
                    </div>
                    <div class="${P}-fc-pool-desc ${curPool === FATE_POOLS.LEGACY_300 ? 'is-alt' : ''}">
                        ${curPool === FATE_POOLS.ARCANA_150
                            ? '<strong>当前为主池（默认推荐）：</strong>聚焦剧情节奏、人物入局、道具与暗线铺垫。每张牌自带代价并自然收尾，<strong>不含永久数值外挂</strong>，不破坏原世界观，最适合长篇稳步追更。'
                            : '<strong>已切至旧池（副池）：</strong>收录较多带刺异能、怪奇道具、时间/因果脑洞与规则怪谈，<strong>金手指与超自然感更强</strong>（SSR 占 30%，虽仍有限制与代价）。适合偏奇幻爽感、想整点离奇变数时切来玩；抽到不挂槽不影响正文。'}
                    </div>
                </div>
                <div class="${P}-fc-dash-controls">
                    <div class="${P}-fc-dash-meters">
                        ${chargePipsHtml}
                        ${pityTrackHtml}
                    </div>
                    <div class="${P}-fc-dash-pullbox">
                        <button type="button" class="${P}-fc-ritual-btn is-brass" id="${P}-fc-pull-one" ${(!freeMode && fc.charges < FATE_CARD_SINGLE_COST) ? 'disabled' : ''}>
                            <span>✶</span> 单抽（1 筹）
                        </button>
                        <button type="button" class="${P}-fc-ritual-btn is-gold is-hero" id="${P}-fc-pull" ${(!freeMode && fc.charges < FATE_CARD_FIVE_COST) ? 'disabled' : ''}>
                            <span class="${P}-fc-btn-sheen" aria-hidden="true"></span>
                            <span>✦</span> 五连仪式（5 筹）
                        </button>
                    </div>
                </div>
            </div>
            ${drawHtml}
            <div class="${P}-fate-section">
                <div class="${P}-fate-subhead">
                    <span>当前生效槽</span>
                    <span class="${P}-fate-subcount">${fc.activeSlots.length} / ${FATE_CARD_MAX_ACTIVE_SLOTS} · 推荐挂 1~2 张</span>
                </div>
                <div class="${P}-fate-active-list">${activeHtml}</div>
            </div>
            ${imprintsHtml}
            ${handHtml}
            ${codexHtml}
            ${milestoneLogHtml}
            ${anchorsHtml}
        `;

        inlineDrawSig = fc.lastDraw.map(d => d.id).join(',');

        // Bind dashboard controls
        const jumpToSettings = () => {
            helpPopoverMode = null;
            if (typeof onJumpToAccrualSettings === 'function') {
                onJumpToAccrualSettings();
            } else {
                const advBtn = modalRoot?.querySelector('[data-tab="settings"]');
                advBtn?.click?.();
            }
        };
        root.querySelector(`#${P}-fc-accrual-help`)?.addEventListener('click', () => {
            helpPopoverMode = helpPopoverMode === 'accrual' ? null : 'accrual';
            renderPane();
        });
        root.querySelector(`#${P}-fc-guide-btn`)?.addEventListener('click', () => {
            helpPopoverMode = helpPopoverMode === 'guide' ? null : 'guide';
            renderPane();
        });
        root.querySelector(`#${P}-fc-accrual-close`)?.addEventListener('click', () => {
            helpPopoverMode = null;
            renderPane();
        });
        root.querySelector(`#${P}-fc-accrual-link`)?.addEventListener('click', jumpToSettings);
        root.querySelector(`#${P}-fc-accrual-jump`)?.addEventListener('click', jumpToSettings);
        root.querySelectorAll('[data-fc-pool-switch]').forEach(btn => {
            btn.addEventListener('click', () => {
                const nextPool = normalizeFatePool(btn.dataset.fcPoolSwitch);
                if (nextPool === normalizeFatePool(getSettings().fatePool)) return;
                getSettings().fatePool = nextPool;
                fc.pool = nextPool;
                codexPool = nextPool;
                codexSuit = 'ALL';
                codexFilter = 'ALL';
                saveSettings();
                void saveChatMeta();
                renderUnlockSettingsCard();
                renderPane();
            });
        });
        root.querySelector(`#${P}-fc-sound`)?.addEventListener('change', e => {
            getSettings().fateSoundEnabled = Boolean(e.target.checked);
            saveSettings();
            if (getSettings().fateSoundEnabled) synth.play('flip-r');
            renderPane();
        });
        root.querySelector(`#${P}-fc-pull-one`)?.addEventListener('click', () => {
            const res = rollFateCards(fc, { count: 1, freeMode });
            if (!res.ok) {
                showTopToast('error', '无法单抽', res.reason, { autoHideMs: 2800 });
                return;
            }
            inlineShowcaseCardId = '';
            ceremonyShowcaseCardId = '';
            showcaseViewMode = 'text';
            showcaseTargetHint = '';
            void saveChatMeta();
            renderOverviewAndOrb();
            updateNavDot();
            renderPane();
            if (res.cards[0]) {
                openSinglePullCeremonyOverlay(fc, res.cards[0], { animate: true });
            }
        });
        root.querySelector(`#${P}-fc-pull`)?.addEventListener('click', () => {
            const res = rollFateCards(fc, { count: 5, freeMode });
            if (!res.ok) {
                showTopToast('error', '无法启匣占命', res.reason, { autoHideMs: 2800 });
                return;
            }
            inlineShowcaseCardId = '';
            ceremonyShowcaseCardId = '';
            showcaseViewMode = 'art';
            void saveChatMeta();
            renderOverviewAndOrb();
            updateNavDot();
            renderPane();
            openCeremonyOverlay(fc, { animate: true });
        });

        root.querySelector(`#${P}-fc-flip-all`)?.addEventListener('click', () => runDominoFlipAll({ inOverlay: false }));
        root.querySelector(`#${P}-fc-stow-all`)?.addEventListener('click', () => executeCardAction('stow-all', '', { fromOverlay: false }));
        root.querySelector(`#${P}-fc-open-stage`)?.addEventListener('click', () => openCeremonyOverlay(fc, { animate: false }));
        root.querySelector(`#${P}-fc-dismiss-draw`)?.addEventListener('click', () => executeCardAction('dismiss-draw', '', { fromOverlay: false }));
        root.querySelector(`#${P}-fc-codex-toggle`)?.addEventListener('click', () => {
            codexOpen = !codexOpen;
            renderPane();
        });
        root.querySelectorAll('[data-fc-codex-pool]').forEach(btn => {
            btn.addEventListener('click', () => {
                codexPool = normalizeFatePool(btn.dataset.fcCodexPool);
                codexSuit = 'ALL';
                codexFilter = 'ALL';
                renderPane();
            });
        });
        root.querySelectorAll('[data-fc-codex-suit]').forEach(btn => {
            btn.addEventListener('click', () => {
                codexSuit = btn.dataset.fcCodexSuit || 'ALL';
                renderPane();
            });
        });
        root.querySelectorAll('[data-fc-codex-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
                codexFilter = btn.dataset.fcCodexFilter || 'ALL';
                renderPane();
            });
        });

        const inlineFan = root.querySelector(`#${P}-fc-inline-fan`);
        if (inlineFan) bindSpreadInteractions(inlineFan, { inOverlay: false });

        if (inlineShowcaseCardId && (codexShowcaseOnly || fc.lastDraw.some(d => d.id === inlineShowcaseCardId && d.flipped))) {
            renderShowcaseMount(ensureInlineShowcaseMount(), inlineShowcaseCardId, fc, { inOverlay: false, readOnlyCodex: codexShowcaseOnly });
        } else {
            closeInlineShowcase();
        }

        root.querySelectorAll('[data-fc-act]').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                executeCardAction(btn.dataset.fcAct, btn.dataset.fcId, { fromOverlay: false });
            });
        });

        updateNavDot();
    }

    function teardown() {
        closeCeremonyOverlay();
        closeInlineShowcase();
        inlineDrawSig = '';
        peekBackIds.clear();
        codexShowcaseOnly = false;
    }

    return {
        isFreeModeActive,
        getChargeDotVisible,
        updateNavDot,
        renderPane,
        renderUnlockSettingsCard,
        syncTheme,
        teardown,
    };
}
