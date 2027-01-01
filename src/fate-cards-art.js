/**
 * v9 Pure-Vector Chiseled Gothic Cathedral Mural Trilogy (viewBox 0 0 240 394).
 * - R  (秘银锻铁): Starlight Cathedral Lantern & Astrolabe (Star + Lantern, zero envelope, zero moon).
 * - SR (暮紫圣银): Lunar Cathedral Sanctuary & Hooded Moon Maiden (100% pure Moon, zero 4-point stars).
 * - SSR(炽日鎏金): Cathedral of the Invictus Sun & Solar Benediction Saintess.
 * Zero creepy nested-circle spandrels, zero WebGL, zero rasterized blur filters, zero bitmaps.
 */
import { SR_SCULPT, SSR_SCULPT } from './fate-cards-art-data.js';

function polar(cx, cy, r, deg) {
    const rad = (deg * Math.PI) / 180;
    return [+(cx + r * Math.cos(rad)).toFixed(2), +(cy + r * Math.sin(rad)).toFixed(2)];
}

function buildCrescentPath(cx, cy, rOuter, hornDeg = 46, innerOffsetFactor = 0.44, rotDeg = 0) {
    const rad = (hornDeg * Math.PI) / 180;
    const xTip = rOuter * Math.cos(rad);
    const yTip = rOuter * Math.sin(rad);
    const d = rOuter * innerOffsetFactor;
    const rInner = Math.hypot(d - xTip, yTip);
    const a = (rotDeg * Math.PI) / 180;
    const c = Math.cos(a), s = Math.sin(a);
    const rot = (x, y) => [+(cx + x * c - y * s).toFixed(2), +(cy + x * s + y * c).toFixed(2)];
    const [tx, ty] = rot(xTip, -yTip);
    const [bx, by] = rot(xTip, yTip);
    return `M ${tx} ${ty} A ${rOuter.toFixed(2)} ${rOuter.toFixed(2)} 0 1 0 ${bx} ${by} A ${rInner.toFixed(2)} ${rInner.toFixed(2)} 0 0 1 ${tx} ${ty} Z`;
}

/** Two-tone faceted 3D prism starburst (lit/shaded split, instant stamped metal relief). */
function buildFacetedSunburst(cx, cy, rInner, rLong, rShort, count, litFill, darkFill) {
    let lit = '';
    let dark = '';
    for (let i = 0; i < count; i++) {
        const ang = (360 / count) * i - 90;
        const isLong = i % 2 === 0;
        const tipR = isLong ? rLong : rShort;
        const spread = isLong ? (360 / count) * 0.34 : (360 / count) * 0.24;
        const [xL, yL] = polar(cx, cy, rInner, ang - spread);
        const [xT, yT] = polar(cx, cy, tipR, ang);
        const [xR, yR] = polar(cx, cy, rInner, ang + spread);
        const [xC, yC] = polar(cx, cy, rInner * 0.82, ang);
        lit += `M ${xC} ${yC} L ${xL} ${yL} L ${xT} ${yT} Z `;
        dark += `M ${xC} ${yC} L ${xT} ${yT} L ${xR} ${yR} Z `;
    }
    return `<path d="${lit}" fill="${litFill}"/><path d="${dark}" fill="${darkFill}"/>`;
}

/** Sculpted wavy solar flame rays alternating with straight forged dagger rays. */
function buildWavyRays(cx, cy, rInner, rOuter, count, strokeColor, sw = 1.1) {
    let out = '';
    for (let i = 0; i < count; i++) {
        const ang = (360 / count) * (i + 0.5) - 90;
        const [x0, y0] = polar(cx, cy, rInner, ang);
        const [x1, y1] = polar(cx, cy, rInner + (rOuter - rInner) * 0.34, ang + 4.5);
        const [x2, y2] = polar(cx, cy, rInner + (rOuter - rInner) * 0.68, ang - 4.5);
        const [x3, y3] = polar(cx, cy, rOuter, ang);
        out += `M ${x0} ${y0} C ${x1} ${y1} ${x2} ${y2} ${x3} ${y3} `;
    }
    return `<path d="${out}" fill="none" stroke="${strokeColor}" stroke-width="${sw}" stroke-linecap="round"/>`;
}

/** Gothic Rose Window tracery with pointed cusped petal arches & radial mullions. */
function buildGothicRoseTracery(cx, cy, rIn, rOut, petals, strokeColor, sw = 1.0, opacity = 0.5) {
    let d = '';
    const step = 360 / petals;
    for (let i = 0; i < petals; i++) {
        const a0 = i * step - 90;
        const am = a0 + step * 0.5;
        const a1 = a0 + step;
        const [ix0, iy0] = polar(cx, cy, rIn, a0);
        const [ox0, oy0] = polar(cx, cy, rOut, a0);
        const [tx, ty] = polar(cx, cy, rOut * 0.99, am);
        const [cx1, cy1] = polar(cx, cy, rIn + (rOut - rIn) * 0.68, a0 + step * 0.16);
        const [cx2, cy2] = polar(cx, cy, rIn + (rOut - rIn) * 0.68, a1 - step * 0.16);
        const [ix1, iy1] = polar(cx, cy, rIn, a1);
        d += `M ${ix0} ${iy0} L ${ox0} ${oy0} `;
        d += `M ${ix0} ${iy0} Q ${cx1} ${cy1} ${tx} ${ty} Q ${cx2} ${cy2} ${ix1} ${iy1} `;
    }
    return `<g fill="none" stroke="${strokeColor}" stroke-width="${sw}" stroke-opacity="${opacity}">`
        + `<circle cx="${cx}" cy="${cy}" r="${rIn}"/>`
        + `<circle cx="${cx}" cy="${cy}" r="${rOut}"/>`
        + `<path d="${d}"/></g>`;
}

/** Faceted 8-point Guiding Star (for R Starlight Lantern & SSR Solar accents — NEVER used on SR!). */
function buildFacetedEightStar(cx, cy, rLong, rShort, rIn, litFill, darkFill) {
    let lit = '';
    let dark = '';
    for (let i = 0; i < 8; i++) {
        const ang = i * 45 - 90;
        const tipR = i % 2 === 0 ? rLong : rShort;
        const [xL, yL] = polar(cx, cy, rIn, ang - 22.5);
        const [xT, yT] = polar(cx, cy, tipR, ang);
        const [xR, yR] = polar(cx, cy, rIn, ang + 22.5);
        lit += `M ${cx} ${cy} L ${xL} ${yL} L ${xT} ${yT} Z `;
        dark += `M ${cx} ${cy} L ${xT} ${yT} L ${xR} ${yR} Z `;
    }
    return `<path d="${lit}" fill="${litFill}"/><path d="${dark}" fill="${darkFill}"/>`;
}

/** Sleek Carved Gothic Pointed Scroll-Tracery replacing the old nested 4-circle spandrels! */
function buildSpandrelGothicScroll(stroke, accentFill) {
    return `<g fill="none" stroke="${stroke}" stroke-linecap="round" stroke-linejoin="round">`
        // Left upper spandrel carved Gothic lancet vine & pointed leaf
        + `<path d="M 22 66 C 22 40 40 24 68 24" stroke-width="1.25" stroke-opacity="0.72"/>`
        + `<path d="M 25 56 C 30 38 44 29 58 27" stroke-width="0.95" stroke-opacity="0.58"/>`
        + `<path d="M 27 42 C 33 42 38 37 38 31 C 32 31 27 36 27 42 Z" fill="${accentFill}" fill-opacity="0.82" stroke-width="0.9"/>`
        + `<path d="M 42 30 C 44 35 41 40 36 42" stroke-width="0.85" stroke-opacity="0.65"/>`
        // Right upper spandrel mirror
        + `<path d="M 218 66 C 218 40 200 24 172 24" stroke-width="1.25" stroke-opacity="0.72"/>`
        + `<path d="M 215 56 C 210 38 196 29 182 27" stroke-width="0.95" stroke-opacity="0.58"/>`
        + `<path d="M 213 42 C 207 42 202 37 202 31 C 208 31 213 36 213 42 Z" fill="${accentFill}" fill-opacity="0.82" stroke-width="0.9"/>`
        + `<path d="M 198 30 C 196 35 199 40 204 42" stroke-width="0.85" stroke-opacity="0.65"/>`
        + `</g>`;
}

/** 3-layer pure-vector chiseled relief stack: deep carved trench + metallic body + top-left bevel highlight. */
function chiseledGroup(pathsHtml, { trench, body, rim, tx = 1.15, ty = 1.65, rx = -0.55, ry = -0.55, rimOpacity = 0.52 }) {
    return `<g>`
        + `<g transform="translate(${tx},${ty})" fill="${trench}" opacity="0.92">${pathsHtml}</g>`
        + `<g fill="${body}">${pathsHtml}</g>`
        + `<g transform="translate(${rx},${ry})" fill="${rim}" opacity="${rimOpacity}">${pathsHtml}</g>`
        + `</g>`;
}

// ============================================================================
// 1. Tiered Architectural Packaging Frames (viewBox 0 0 240 394)
// ============================================================================
export function buildCardFrameSvg(tier = 'R', uid = 'fr') {
    if (tier === 'SSR') {
        return `
<svg class="fc-frame-svg frame-ssr" viewBox="0 0 240 394" preserveAspectRatio="none" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-gold-rim" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#fff6d4"/>
            <stop offset="28%" stop-color="#ecc260"/>
            <stop offset="52%" stop-color="#fff9e2"/>
            <stop offset="76%" stop-color="#c48b29"/>
            <stop offset="100%" stop-color="#7c5212"/>
        </linearGradient>
    </defs>
    <rect x="4.5" y="4.5" width="231" height="385" rx="12" fill="none" stroke="#080504" stroke-width="3.6" opacity="0.8"/>
    <rect x="4" y="4" width="232" height="386" rx="12" fill="none" stroke="url(#${uid}-gold-rim)" stroke-width="2.4"/>
    <rect x="9.5" y="9.5" width="221" height="375" rx="8" fill="none" stroke="#f0c975" stroke-opacity="0.62" stroke-width="1.15"/>
    <rect x="13" y="13" width="214" height="368" rx="6" fill="none" stroke="#7d5314" stroke-opacity="0.72" stroke-width="0.9"/>
    <!-- Architectural cathedral corner bosses -->
    <g fill="#1c1409" stroke="url(#${uid}-gold-rim)" stroke-width="1.25">
        <path d="M 9.5 34 L 9.5 9.5 L 34 9.5 L 26 17.5 L 17.5 17.5 L 17.5 26 Z"/>
        <path d="M 230.5 34 L 230.5 9.5 L 206 9.5 L 214 17.5 L 222.5 17.5 L 222.5 26 Z"/>
        <path d="M 9.5 360 L 9.5 384.5 L 34 384.5 L 26 376.5 L 17.5 376.5 L 17.5 368 Z"/>
        <path d="M 230.5 360 L 230.5 384.5 L 206 384.5 L 214 376.5 L 222.5 376.5 L 222.5 368 Z"/>
    </g>
    <!-- Top radiant 12-ray Solar Crown clasp & bottom solar diamond seal -->
    <g transform="translate(120, 11)">
        ${buildFacetedSunburst(0, 0, 3.2, 10.5, 6.8, 12, '#fff8de', '#a6721c')}
        <circle cx="0" cy="0" r="3.2" fill="#1c1409" stroke="#fff3c4" stroke-width="0.9"/>
    </g>
    <g transform="translate(120, 383)">
        <path d="M -18 0 L 0 -6 L 18 0 L 0 6 Z" fill="#1c1409" stroke="url(#${uid}-gold-rim)" stroke-width="1.2"/>
        <circle cx="0" cy="0" r="2.8" fill="#fff5cc"/>
    </g>
    <!-- Side solar studs -->
    <circle cx="9.5" cy="197" r="3.2" fill="#1c1409" stroke="url(#${uid}-gold-rim)" stroke-width="1.2"/>
    <circle cx="9.5" cy="197" r="1.2" fill="#fff8de"/>
    <circle cx="230.5" cy="197" r="3.2" fill="#1c1409" stroke="url(#${uid}-gold-rim)" stroke-width="1.2"/>
    <circle cx="230.5" cy="197" r="1.2" fill="#fff8de"/>
</svg>`;
    }

    if (tier === 'SR') {
        // 100% PURE MOON FRAME — ZERO 4-point stars anywhere!
        return `
<svg class="fc-frame-svg frame-sr" viewBox="0 0 240 394" preserveAspectRatio="none" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-sr-rim" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#f0f9ff"/>
            <stop offset="46%" stop-color="#9ad4ff"/>
            <stop offset="100%" stop-color="#b492ff"/>
        </linearGradient>
    </defs>
    <rect x="4.5" y="4.5" width="231" height="385" rx="12" fill="none" stroke="#080614" stroke-width="3.2" opacity="0.8"/>
    <rect x="4" y="4" width="232" height="386" rx="12" fill="none" stroke="url(#${uid}-sr-rim)" stroke-width="2.0"/>
    <rect x="9.5" y="9.5" width="221" height="375" rx="8" fill="none" stroke="#c3b4ff" stroke-opacity="0.54" stroke-width="1.0"/>
    <!-- Chiseled corner bevel brackets with pure Crescent Moon inlays (zero 4-point stars!) -->
    <g fill="#15102b" stroke="url(#${uid}-sr-rim)" stroke-width="1.15">
        <path d="M 9.5 32 L 9.5 9.5 L 32 9.5 L 24 17.5 L 17.5 17.5 L 17.5 24 Z"/>
        <path d="M 230.5 32 L 230.5 9.5 L 208 9.5 L 216 17.5 L 222.5 17.5 L 222.5 24 Z"/>
        <path d="M 9.5 362 L 9.5 384.5 L 32 384.5 L 24 376.5 L 17.5 376.5 L 17.5 370 Z"/>
        <path d="M 230.5 362 L 230.5 384.5 L 208 384.5 L 216 376.5 L 222.5 376.5 L 222.5 370 Z"/>
    </g>
    <path d="${buildCrescentPath(15.5, 15.5, 4.2, 48, 0.45, 45)}" fill="#eef8ff"/>
    <path d="${buildCrescentPath(224.5, 15.5, 4.2, 48, 0.45, 135)}" fill="#eef8ff"/>
    <path d="${buildCrescentPath(15.5, 378.5, 4.2, 48, 0.45, -45)}" fill="#d3bfff"/>
    <path d="${buildCrescentPath(224.5, 378.5, 4.2, 48, 0.45, -135)}" fill="#d3bfff"/>
    <!-- Top, bottom & side lunar phase clasps -->
    <path d="${buildCrescentPath(120, 10, 5.6, 46, 0.48, -90)}" fill="#e6f5ff"/>
    <path d="${buildCrescentPath(120, 384, 5.6, 46, 0.48, 90)}" fill="#c8b6ff"/>
    <path d="${buildCrescentPath(9.5, 197, 3.8, 48, 0.46, 0)}" fill="#bfe8ff"/>
    <path d="${buildCrescentPath(230.5, 197, 3.8, 48, 0.46, 180)}" fill="#c8b6ff"/>
</svg>`;
    }

    // R tier: Starlight Cathedral Lantern forged-pewter frame (Star + Lantern, ZERO moon!)
    return `
<svg class="fc-frame-svg frame-r" viewBox="0 0 240 394" preserveAspectRatio="none" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-r-rim" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#edf6ff"/>
            <stop offset="50%" stop-color="#9cc0e3"/>
            <stop offset="100%" stop-color="#5d82ab"/>
        </linearGradient>
    </defs>
    <rect x="4.5" y="4.5" width="231" height="385" rx="11" fill="none" stroke="#080d17" stroke-width="3.0" opacity="0.8"/>
    <rect x="4" y="4" width="232" height="386" rx="11" fill="none" stroke="url(#${uid}-r-rim)" stroke-width="1.8"/>
    <rect x="9.5" y="9.5" width="221" height="375" rx="7" fill="none" stroke="#8fb3d9" stroke-opacity="0.45" stroke-width="0.95"/>
    <g fill="none" stroke="#cde3fa" stroke-width="1.35">
        <path d="M 9.5 28 L 28 9.5 M 9.5 22 L 22 9.5"/>
        <path d="M 230.5 28 L 212 9.5 M 230.5 22 L 218 9.5"/>
        <path d="M 9.5 366 L 28 384.5 M 9.5 372 L 22 384.5"/>
        <path d="M 230.5 366 L 212 384.5 M 230.5 372 L 218 384.5"/>
    </g>
    <!-- Top & bottom Guiding Star clasps -->
    <g transform="translate(120, 10)">
        ${buildFacetedEightStar(0, 0, 6.2, 3.6, 1.8, '#eef7ff', '#5d82ab')}
    </g>
    <g transform="translate(120, 384)">
        <polygon points="-10,0 0,-4.5 10,0 0,4.5" fill="#131c2b" stroke="#b6d2ee" stroke-width="1.05"/>
        <circle cx="0" cy="0" r="1.6" fill="#eef7ff"/>
    </g>
    <circle cx="9.5" cy="197" r="2.2" fill="#cde3fa" stroke="#101826" stroke-width="0.8"/>
    <circle cx="230.5" cy="197" r="2.2" fill="#cde3fa" stroke="#101826" stroke-width="0.8"/>
</svg>`;
}

// ============================================================================
// 2. Full-Card Connected Chiseled Gothic Cathedral Mural Art (viewBox 0 0 240 394)
// ============================================================================
export function buildCardArtSvg(tier = 'R', uid = 'art') {
    // ------------------------------------------------------------------------
    // SSR: CATHEDRAL OF THE INVICTUS SUN (v9 Solar Benediction Saintess, Zero Bear Ears, Zero Lotuses)
    // ------------------------------------------------------------------------
    if (tier === 'SSR') {
        const archPath = 'M 22 338 L 22 114 Q 22 44 120 24 Q 218 44 218 114 L 218 338 Z';
        const innerArch = 'M 28 334 L 28 116 Q 28 52 120 32 Q 212 52 212 116 L 212 334';
        // Fit x=70..1010 (w=940, center=528) & y=92..1390 (h=1298) cleanly inside Gothic arch x=22..218, y=318!
        const sc = 0.204;
        const tx = +(120 - 528 * sc).toFixed(2);
        const ty = +(318 - 1390 * sc).toFixed(2);
        const haloCy = +(ty + 304 * sc).toFixed(1);
        return `
<svg class="fc-art-svg art-ssr" viewBox="0 0 240 394" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-gold-lit" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#fff8dd"/>
            <stop offset="42%" stop-color="#f2c866"/>
            <stop offset="76%" stop-color="#ffe8a6"/>
            <stop offset="100%" stop-color="#be8626"/>
        </linearGradient>
        <linearGradient id="${uid}-gold-statue" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#fff8dd"/>
            <stop offset="42%" stop-color="#f2c866"/>
            <stop offset="76%" stop-color="#ffe8a6"/>
            <stop offset="100%" stop-color="#be8626"/>
        </linearGradient>
        <linearGradient id="${uid}-gold-dark" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#b57d22"/>
            <stop offset="100%" stop-color="#583608"/>
        </linearGradient>
        <radialGradient id="${uid}-sun-aura" cx="50%" cy="28%" r="52%">
            <stop offset="0%" stop-color="#ffde82" stop-opacity="0.38"/>
            <stop offset="50%" stop-color="#b87a1c" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#140f0c" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}-statue-bg" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#241a0f"/>
            <stop offset="55%" stop-color="#15100d"/>
            <stop offset="100%" stop-color="#1e150b"/>
        </linearGradient>
        <clipPath id="${uid}-vault-clip"><path d="${archPath}"/></clipPath>
    </defs>

    <!-- 1. Recessed Gothic Cathedral Sanctuary + Monumental Byzantine Halo & Solar Monstrance -->
    <path d="${archPath}" fill="#140f0c"/>
    <g clip-path="url(#${uid}-vault-clip)">
        <rect x="20" y="20" width="200" height="320" fill="url(#${uid}-sun-aura)"/>
        <!-- Cathedral vertical nave masonry flutings -->
        <g stroke="#704a12" stroke-opacity="0.32" stroke-width="0.9">
            <line x1="48" y1="54" x2="48" y2="322"/>
            <line x1="76" y1="38" x2="76" y2="322"/>
            <line x1="164" y1="38" x2="164" y2="322"/>
            <line x1="192" y1="54" x2="192" y2="322"/>
        </g>
        <!-- Monumental 16-Ray 2-Tone Forged-Gold Solar Monstrance radiating from behind her halo! -->
        <g opacity="0.90">
            ${buildFacetedSunburst(120, haloCy, 44, 152, 98, 16, `url(#${uid}-gold-lit)`, `url(#${uid}-gold-dark)`)}
            ${buildWavyRays(120, haloCy, 52, 124, 16, '#f2cc70', 1.05)}
        </g>
        <!-- Byzantine Cathedral Double-Ring Sacred Aureole Halo directly framing her crown -->
        ${buildGothicRoseTracery(120, haloCy, 46, 58, 12, '#ffe59c', 1.1, 0.82)}
        <circle cx="120" cy="${haloCy}" r="58" fill="none" stroke="#080503" stroke-width="3.6" transform="translate(0.9,1.2)" opacity="0.8"/>
        <circle cx="120" cy="${haloCy}" r="58" fill="none" stroke="url(#${uid}-gold-lit)" stroke-width="2.2"/>
        <circle cx="120" cy="${haloCy}" r="46" fill="none" stroke="#fff4cc" stroke-width="1.35" stroke-opacity="0.88"/>
        <!-- Outer subtle cathedral rose-window ring behind shoulders -->
        ${buildGothicRoseTracery(120, haloCy, 76, 94, 24, '#c78f2e', 0.85, 0.46)}
    </g>

    <!-- 2. Twin Fluted Gothic Columns & Carved Spandrel Gothic Scroll Tracery (Zero Creepy Circles!) -->
    <g fill="none">
        ${buildSpandrelGothicScroll('#e5b450', '#241a0d')}
        <path d="${archPath}" stroke="#070402" stroke-width="4.2" transform="translate(1.2,1.6)" opacity="0.85"/>
        <path d="${archPath}" stroke="url(#${uid}-gold-lit)" stroke-width="2.4"/>
        <path d="${innerArch}" stroke="#ffe8a6" stroke-opacity="0.58" stroke-width="0.95"/>
        <line x1="25" y1="114" x2="25" y2="320" stroke="#7c5212" stroke-width="1.2"/>
        <line x1="215" y1="114" x2="215" y2="320" stroke="#7c5212" stroke-width="1.2"/>
        <path d="M 18 114 L 30 114 M 210 114 L 222 114" stroke="url(#${uid}-gold-lit)" stroke-width="2.2"/>
        <path d="M 18 120 L 30 120 M 210 120 L 222 120" stroke="#9e6a19" stroke-width="1.2"/>
    </g>

    <!-- 3. Sculpted High-Relief Solar Benediction Saintess -->
    <g transform="translate(${tx}, ${ty}) scale(${sc})">
        <g fill="url(#${uid}-statue-bg)">${SSR_SCULPT.mask}</g>
        ${chiseledGroup(SSR_SCULPT.inner, {
            trench: '#090604', body: '#dfae4b', rim: '#fff4cb',
            tx: 2.6, ty: 3.4, rx: -1.3, ry: -1.3, rimOpacity: 0.4,
        })}
        ${chiseledGroup(SSR_SCULPT.heavy, {
            trench: '#060402', body: `url(#${uid}-gold-statue)`, rim: '#fffbe6',
            tx: 3.6, ty: 5.0, rx: -1.8, ry: -1.8, rimOpacity: 0.6,
        })}
        <!-- Glowing 8-Ray Sun Medallion Chest Pendant -->
        <g fill="#fff4c4" stroke="#181108" stroke-width="4.5">${SSR_SCULPT.pendant}</g>
    </g>

    <!-- 4. Sculpted Solar Cathedral Altar Plinth Locking Saintess Physically Into Bottom Frame -->
    <g>
        <path d="M 22 318 L 218 318 L 218 338 L 22 338 Z" fill="#1b140b" stroke="url(#${uid}-gold-lit)" stroke-width="1.6"/>
        <line x1="28" y1="322" x2="212" y2="322" stroke="#9e6a19" stroke-width="0.85"/>
        <line x1="28" y1="334" x2="212" y2="334" stroke="#9e6a19" stroke-width="0.85"/>
        <g transform="translate(120, 328)">
            <path d="M -38 0 L -24 -6 L 24 -6 L 38 0 L 24 6 L -24 6 Z" fill="#140e07" stroke="url(#${uid}-gold-lit)" stroke-width="1.15"/>
            ${buildFacetedSunburst(0, 0, 2.5, 7.2, 4.6, 12, '#fff7d6', '#a8721b')}
            <circle cx="-16" cy="0" r="2.0" fill="#ffe59c"/>
            <circle cx="16" cy="0" r="2.0" fill="#ffe59c"/>
        </g>
    </g>
</svg>`;
    }

    // ------------------------------------------------------------------------
    // SR: LUNAR CATHEDRAL SANCTUARY (100% PURE MOON — ZERO 4-POINT STARS, ZERO SUN!)
    // ------------------------------------------------------------------------
    if (tier === 'SR') {
        const archPath = 'M 22 338 L 22 114 Q 22 44 120 24 Q 218 44 218 114 L 218 338 Z';
        const innerArch = 'M 28 334 L 28 116 Q 28 52 120 32 Q 212 52 212 116 L 212 334';
        const tx = -45.24, ty = 47, sc = 0.54;
        return `
<svg class="fc-art-svg art-sr" viewBox="0 0 240 394" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-sr-lit" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#f2faff"/>
            <stop offset="44%" stop-color="#c6b8ff"/>
            <stop offset="100%" stop-color="#76ccf2"/>
        </linearGradient>
        <linearGradient id="${uid}-sr-statue" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f2faff"/>
            <stop offset="44%" stop-color="#c6b8ff"/>
            <stop offset="100%" stop-color="#76ccf2"/>
        </linearGradient>
        <radialGradient id="${uid}-moon-aura" cx="50%" cy="42%" r="48%">
            <stop offset="0%" stop-color="#8ec5ff" stop-opacity="0.28"/>
            <stop offset="56%" stop-color="#5d48b0" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#110d24" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}-sr-statue-bg" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#201842"/>
            <stop offset="60%" stop-color="#130f29"/>
            <stop offset="100%" stop-color="#191536"/>
        </linearGradient>
        <clipPath id="${uid}-sr-vault"><path d="${archPath}"/></clipPath>
    </defs>

    <!-- 1. Recessed Gothic Lunar Niche + 16-Petal Rose Window + Five-Phase Moon Vault -->
    <path d="${archPath}" fill="#110e24"/>
    <g clip-path="url(#${uid}-sr-vault)">
        <rect x="20" y="20" width="200" height="320" fill="url(#${uid}-moon-aura)"/>
        <g stroke="#504296" stroke-opacity="0.34" stroke-width="0.9">
            <line x1="50" y1="54" x2="50" y2="322"/>
            <line x1="190" y1="54" x2="190" y2="322"/>
        </g>
        ${buildGothicRoseTracery(120, 150, 62, 86, 16, '#8fb8eb', 0.95, 0.44)}
        ${buildGothicRoseTracery(120, 150, 42, 62, 8, '#b69eff', 0.85, 0.36)}
        <!-- Five-Phase Lunar Arch Crown -->
        <g opacity="0.94">
            <path d="M 48 80 Q 120 32 192 80" fill="none" stroke="#a6c8f5" stroke-opacity="0.5" stroke-width="0.95"/>
            <circle cx="120" cy="46" r="6.4" fill="url(#${uid}-sr-lit)" stroke="#130f29" stroke-width="1"/>
            <path d="${buildCrescentPath(86, 56, 5.4, 48, 0.35, 180)}" fill="#d8eeff"/>
            <path d="${buildCrescentPath(154, 56, 5.4, 48, 0.35, 0)}" fill="#d8eeff"/>
            <path d="${buildCrescentPath(58, 74, 4.8, 52, 0.56, 165)}" fill="#b6a4ff"/>
            <path d="${buildCrescentPath(182, 74, 4.8, 52, 0.56, 15)}" fill="#b6a4ff"/>
        </g>
        <!-- Concentric silver lunar-eclipse halo rings peeking behind her right shoulder (pure moon, zero sun spikes!) -->
        <g fill="none" stroke="#c8dcff">
            <circle cx="146" cy="153" r="24" stroke-opacity="0.62" stroke-width="1.3"/>
            <circle cx="146" cy="153" r="32" stroke-opacity="0.34" stroke-width="0.9" stroke-dasharray="3 4"/>
            <path d="${buildCrescentPath(152, 153, 18, 48, 0.44, 180)}" fill="#d6ebff" fill-opacity="0.36" stroke="none"/>
        </g>
    </g>

    <!-- 2. Twin Fluted Gothic Columns & Carved Gothic Scroll Spandrels (Zero Creepy Circles!) -->
    <g fill="none">
        ${buildSpandrelGothicScroll('#a8cfff', '#1d163d')}
        <path d="${archPath}" stroke="#060412" stroke-width="4.0" transform="translate(1.2,1.6)" opacity="0.85"/>
        <path d="${archPath}" stroke="url(#${uid}-sr-lit)" stroke-width="2.2"/>
        <path d="${innerArch}" stroke="#d6e8ff" stroke-opacity="0.5" stroke-width="0.9"/>
        <path d="M 18 114 L 30 114 M 210 114 L 222 114" stroke="url(#${uid}-sr-lit)" stroke-width="2.0"/>
    </g>

    <!-- 3. Sculpted High-Relief Hooded Moon Maiden (Pure-Moon Scepter & Brooch, Zero 4-Point Stars!) -->
    <g transform="translate(${tx}, ${ty}) scale(${sc})">
        ${chiseledGroup(SR_SCULPT.halo, {
            trench: '#08061a', body: `url(#${uid}-sr-statue)`, rim: '#ffffff',
            tx: 1.8, ty: 2.4, rx: -0.9, ry: -0.9, rimOpacity: 0.52,
        })}
        <g fill="url(#${uid}-sr-statue-bg)">${SR_SCULPT.mask}</g>
        ${chiseledGroup(SR_SCULPT.inner, {
            trench: '#09071c', body: '#b5c8f5', rim: '#eef8ff',
            tx: 1.2, ty: 1.6, rx: -0.6, ry: -0.6, rimOpacity: 0.35,
        })}
        ${chiseledGroup(SR_SCULPT.heavy, {
            trench: '#060414', body: `url(#${uid}-sr-statue)`, rim: '#ffffff',
            tx: 1.8, ty: 2.5, rx: -0.8, ry: -0.8, rimOpacity: 0.56,
        })}
        <!-- Pure-moon sculpted crescent scepter, lunar chest brooch & bowl crescents -->
        <g fill="#f0faff">${SR_SCULPT.facetsLight}</g>
        <g fill="#7588db">${SR_SCULPT.facetsDark}</g>
    </g>

    <!-- 4. Carved Gothic Lunar Shrine Plinth (Pure Moons — ZERO 4-Point Stars!) -->
    <g>
        <path d="M 22 318 L 218 318 L 218 338 L 22 338 Z" fill="#171230" stroke="url(#${uid}-sr-lit)" stroke-width="1.5"/>
        <line x1="28" y1="322" x2="212" y2="322" stroke="#6d5fb0" stroke-width="0.85"/>
        <line x1="28" y1="334" x2="212" y2="334" stroke="#6d5fb0" stroke-width="0.85"/>
        <g transform="translate(120, 328)">
            <path d="M -34 0 L -22 -5.8 L 22 -5.8 L 34 0 L 22 5.8 L -22 5.8 Z" fill="#110d24" stroke="url(#${uid}-sr-lit)" stroke-width="1.1"/>
            <path d="${buildCrescentPath(0, 0, 5.0, 46, 0.44, -90)}" fill="#e6f5ff"/>
            <circle cx="-15" cy="0" r="2.2" fill="#c8dcff"/>
            <circle cx="15" cy="0" r="2.2" fill="#c8dcff"/>
        </g>
    </g>
</svg>`;
    }

    // ------------------------------------------------------------------------
    // R: STARLIGHT CATHEDRAL LANTERN & ASTROLABE (Pure Star + Lantern, ZERO Envelope, ZERO Moon!)
    // ------------------------------------------------------------------------
    const archPath = 'M 22 338 L 22 114 Q 22 44 120 24 Q 218 44 218 114 L 218 338 Z';
    const innerArch = 'M 28 334 L 28 116 Q 28 52 120 32 Q 212 52 212 116 L 212 334';
    return `
<svg class="fc-art-svg art-r" viewBox="0 0 240 394" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-r-lit" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#f2f8ff"/>
            <stop offset="48%" stop-color="#abc9e8"/>
            <stop offset="100%" stop-color="#658ab5"/>
        </linearGradient>
        <linearGradient id="${uid}-r-dark" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#5d7fa6"/>
            <stop offset="100%" stop-color="#223550"/>
        </linearGradient>
        <radialGradient id="${uid}-r-glow" cx="50%" cy="46%" r="48%">
            <stop offset="0%" stop-color="#c6e6ff" stop-opacity="0.38"/>
            <stop offset="52%" stop-color="#4e79a8" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#111824" stop-opacity="0"/>
        </radialGradient>
        <clipPath id="${uid}-r-vault"><path d="${archPath}"/></clipPath>
    </defs>

    <!-- 1. Recessed Gothic Starlight Vault + Celestial Astrolabe & Guiding Starburst -->
    <path d="${archPath}" fill="#111824"/>
    <g clip-path="url(#${uid}-r-vault)">
        <rect x="20" y="20" width="200" height="320" fill="url(#${uid}-r-glow)"/>
        <!-- Subtle leaded diamond glass tracery -->
        <g stroke="#5b7fa6" stroke-opacity="0.18" stroke-width="0.85">
            <path d="M 20 80 L 220 280 M 20 140 L 220 340 M 20 20 L 220 220 M 80 20 L 220 160"/>
            <path d="M 220 80 L 20 280 M 220 140 L 20 340 M 220 20 L 20 220 M 160 20 L 20 160"/>
        </g>
        <!-- Concentric Celestial Star-Astrolabe Halo centered on the Lantern Heart (120, 178) -->
        <g>
            <circle cx="120" cy="178" r="84" fill="none" stroke="#8fb3d9" stroke-width="1.15" stroke-opacity="0.58"/>
            <circle cx="120" cy="178" r="72" fill="none" stroke="#9ec0e6" stroke-width="0.85" stroke-dasharray="3 4" stroke-opacity="0.5"/>
            <circle cx="120" cy="178" r="56" fill="none" stroke="#8fb3d9" stroke-width="0.95" stroke-opacity="0.44"/>
            <!-- Grand 8-Point Faceted Guiding Starburst behind lantern -->
            <g opacity="0.72">
                ${buildFacetedEightStar(120, 178, 86, 54, 16, `url(#${uid}-r-lit)`, `url(#${uid}-r-dark)`)}
            </g>
        </g>
        <!-- Cardinal celestial axis locking cleanly into arch piers -->
        <line x1="22" y1="178" x2="218" y2="178" stroke="#8fb3d9" stroke-opacity="0.38" stroke-width="1"/>
        <line x1="120" y1="24" x2="120" y2="322" stroke="#8fb3d9" stroke-opacity="0.38" stroke-width="1"/>
        <!-- Hanging starlight chains flanking the lantern cleanly inside the Gothic vault -->
        <g stroke="#a8c9eb" stroke-opacity="0.62" stroke-width="0.9">
            <line x1="60" y1="68" x2="60" y2="122" stroke-dasharray="2.5 3"/>
            <line x1="180" y1="68" x2="180" y2="122" stroke-dasharray="2.5 3"/>
            <line x1="56" y1="234" x2="56" y2="278" stroke-dasharray="2.5 3"/>
            <line x1="184" y1="234" x2="184" y2="278" stroke-dasharray="2.5 3"/>
        </g>
        ${buildFacetedEightStar(60, 126, 7.5, 4.4, 2.0, '#eef7ff', '#628ab5')}
        ${buildFacetedEightStar(180, 126, 7.5, 4.4, 2.0, '#eef7ff', '#628ab5')}
        ${buildFacetedEightStar(56, 282, 6.2, 3.6, 1.6, '#dceeff', '#587fa8')}
        ${buildFacetedEightStar(184, 282, 6.2, 3.6, 1.6, '#dceeff', '#587fa8')}
        ${buildFacetedEightStar(120, 56, 7.2, 4.2, 1.9, '#f2f8ff', '#628ab5')}
    </g>

    <!-- 2. Gothic Archway Frame & Carved Gothic Scroll Spandrels (Zero Creepy Circles!) -->
    <g fill="none">
        ${buildSpandrelGothicScroll('#a6c6e8', '#141e2e')}
        <path d="${archPath}" stroke="#060a12" stroke-width="3.8" transform="translate(1.1,1.5)" opacity="0.85"/>
        <path d="${archPath}" stroke="url(#${uid}-r-lit)" stroke-width="2.1"/>
        <path d="${innerArch}" stroke="#cde3fa" stroke-opacity="0.46" stroke-width="0.9"/>
        <path d="M 18 114 L 30 114 M 210 114 L 222 114" stroke="url(#${uid}-r-lit)" stroke-width="1.9"/>
    </g>

    <!-- 3. Forged Wrought-Iron Starlight Brackets Locking Lantern Physically to Columns -->
    <g fill="none" stroke-linecap="round">
        <path d="M 26 218 C 48 218 58 188 82 188 M 214 218 C 192 218 182 188 158 188"
              stroke="#070c14" stroke-width="3.4" transform="translate(1,1.4)"/>
        <path d="M 26 218 C 48 218 58 188 82 188 M 214 218 C 192 218 182 188 158 188"
              stroke="url(#${uid}-r-lit)" stroke-width="1.9"/>
        <path d="M 26 236 C 48 236 62 218 76 226 C 84 230 82 242 72 240"
              stroke="#8fb3d9" stroke-width="1.2"/>
        <path d="M 214 236 C 192 236 178 218 164 226 C 156 230 158 242 168 240"
              stroke="#8fb3d9" stroke-width="1.2"/>
    </g>

    <!-- 4. Hero Sculpted Chiseled Hexagonal Cathedral Star-Lantern (Centered at y=86..270!) -->
    <g>
        <!-- Suspension chain dropping straight from keystone apex (120,26) down to ring (120,86) -->
        <line x1="120" y1="26" x2="120" y2="86" stroke="#060a12" stroke-width="3.4" transform="translate(1,1)"/>
        <line x1="120" y1="26" x2="120" y2="86" stroke="url(#${uid}-r-lit)" stroke-width="2.0" stroke-dasharray="5 2.5"/>
        <circle cx="120" cy="91" r="6.5" fill="#131e30" stroke="url(#${uid}-r-lit)" stroke-width="2.0"/>

        <!-- Drop trench behind lantern -->
        <g transform="translate(1.8, 2.5)" fill="#060a12" opacity="0.84">
            <path d="M 120 97 L 164 126 L 156 224 L 120 264 L 84 224 L 76 126 Z"/>
        </g>
        <!-- 2-Tone Faceted Stepped Cupola Roof (Left lit silver / Right deep slate) -->
        <path d="M 120 97 L 76 126 L 120 126 Z" fill="url(#${uid}-r-lit)" stroke="#0c1524" stroke-width="1.3"/>
        <path d="M 120 97 L 164 126 L 120 126 Z" fill="url(#${uid}-r-dark)" stroke="#0c1524" stroke-width="1.3"/>
        <rect x="74" y="124" width="92" height="7" rx="1.5" fill="url(#${uid}-r-lit)" stroke="#0c1524" stroke-width="1.3"/>

        <!-- Sculpted Cathedral Glass Chamber (y=131..218) -->
        <path d="M 82 131 L 158 131 L 150 218 L 90 218 Z" fill="#142238" stroke="url(#${uid}-r-lit)" stroke-width="2.0"/>
        <!-- Inner faceted window mullions & pointed Gothic inner arch -->
        <line x1="103" y1="131" x2="106" y2="218" stroke="url(#${uid}-r-lit)" stroke-width="1.5"/>
        <line x1="137" y1="131" x2="134" y2="218" stroke="url(#${uid}-r-dark)" stroke-width="1.5"/>
        <path d="M 90 218 L 90 162 Q 90 138 120 135 Q 150 138 150 162 L 150 218"
              fill="none" stroke="#d8ebff" stroke-opacity="0.62" stroke-width="1.1"/>
        <!-- Blazing 8-Point Faceted Guiding Star Flame inside Lantern! -->
        <circle cx="120" cy="176" r="18" fill="#82bdf2" fill-opacity="0.16"/>
        ${buildFacetedEightStar(120, 176, 23, 12.5, 4.6, '#ffffff', '#7ba9d9')}
        <circle cx="120" cy="176" r="3.4" fill="#ffffff"/>

        <!-- Stepped Hexagonal Base + Pointed Finial Chained Into Star Altar Plinth -->
        <path d="M 82 218 L 158 218 L 148 228 L 92 228 Z" fill="url(#${uid}-r-lit)" stroke="#0c1524" stroke-width="1.3"/>
        <path d="M 96 228 L 120 258 L 120 228 Z" fill="url(#${uid}-r-lit)" stroke="#0c1524" stroke-width="1.2"/>
        <path d="M 144 228 L 120 258 L 120 228 Z" fill="url(#${uid}-r-dark)" stroke="#0c1524" stroke-width="1.2"/>
        <!-- Lower anchor pendant chain locking lantern cleanly into plinth (y=258..318) -->
        <line x1="120" y1="258" x2="120" y2="318" stroke="#060a12" stroke-width="3.2" transform="translate(1,1)"/>
        <line x1="120" y1="258" x2="120" y2="318" stroke="url(#${uid}-r-lit)" stroke-width="1.8" stroke-dasharray="4 2.5"/>
        <!-- Suspended Star Pendulum Jewel at (120, 288) -->
        ${buildFacetedEightStar(120, 288, 12.5, 7.2, 3.2, '#f2f9ff', '#5d82ab')}
    </g>

    <!-- 5. Carved Starlight Stone Plinth Locking Structure Into Bottom Frame -->
    <g>
        <path d="M 22 318 L 218 318 L 218 338 L 22 338 Z" fill="#152033" stroke="url(#${uid}-r-lit)" stroke-width="1.5"/>
        <line x1="28" y1="322" x2="212" y2="322" stroke="#5d82ab" stroke-width="0.85"/>
        <line x1="28" y1="334" x2="212" y2="334" stroke="#5d82ab" stroke-width="0.85"/>
        <g transform="translate(120, 328)">
            <path d="M -34 0 L -22 -5.8 L 22 -5.8 L 34 0 L 22 5.8 L -22 5.8 Z" fill="#101826" stroke="url(#${uid}-r-lit)" stroke-width="1.1"/>
            ${buildFacetedEightStar(0, 0, 5.8, 3.4, 1.5, '#eef7ff', '#5d82ab')}
            <circle cx="-15" cy="0" r="1.8" fill="#9ec0e6"/>
            <circle cx="15" cy="0" r="1.8" fill="#9ec0e6"/>
        </g>
    </g>
</svg>`;
}

// ============================================================================
// 3. Matching Chiseled Gothic Card Backs (R Star / SR Pure Moon / SSR Sun)
// ============================================================================
export function buildCardBackSvg(tier = 'R', uid = 'bk') {
    if (tier === 'SSR') {
        return `
<svg class="fc-back-svg back-ssr" viewBox="0 0 240 394" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-ssr-bk" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#fff6d4"/>
            <stop offset="48%" stop-color="#ecc260"/>
            <stop offset="100%" stop-color="#966418"/>
        </linearGradient>
        <linearGradient id="${uid}-ssr-bkd" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#a6721c"/>
            <stop offset="100%" stop-color="#4f3006"/>
        </linearGradient>
    </defs>
    <path d="M 32 197 Q 32 56 120 30 Q 208 56 208 197 Q 208 338 120 364 Q 32 338 32 197 Z"
          fill="none" stroke="url(#${uid}-ssr-bk)" stroke-width="1.5" stroke-opacity="0.72"/>
    <line x1="120" y1="30" x2="120" y2="364" stroke="#f0c975" stroke-opacity="0.34" stroke-width="1"/>
    <line x1="32" y1="197" x2="208" y2="197" stroke="#f0c975" stroke-opacity="0.34" stroke-width="1"/>
    ${buildFacetedSunburst(120, 197, 26, 82, 56, 16, `url(#${uid}-ssr-bk)`, `url(#${uid}-ssr-bkd)`)}
    ${buildGothicRoseTracery(120, 197, 52, 74, 12, '#f5d27b', 1.0, 0.62)}
    <circle cx="120" cy="197" r="28" fill="#1a130a" stroke="url(#${uid}-ssr-bk)" stroke-width="1.8"/>
    ${buildFacetedSunburst(120, 197, 8, 22, 14, 12, '#fff8de', '#9c6818')}
    <circle cx="120" cy="197" r="6" fill="#fff9e2"/>
    <text x="120" y="72" text-anchor="middle" fill="#f5d98a" font-family="Georgia, serif" font-size="10" letter-spacing="4" opacity="0.88">SOL INVICTUS</text>
    <text x="120" y="330" text-anchor="middle" fill="#f5d98a" font-family="Georgia, serif" font-size="10" letter-spacing="4" opacity="0.88">ARCANA · III</text>
</svg>`;
    }

    if (tier === 'SR') {
        // 100% PURE MOON CARD BACK — ZERO 4-point stars!
        return `
<svg class="fc-back-svg back-sr" viewBox="0 0 240 394" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-sr-bk" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#eff9ff"/>
            <stop offset="50%" stop-color="#a8cfff"/>
            <stop offset="100%" stop-color="#b492ff"/>
        </linearGradient>
    </defs>
    <path d="M 32 197 Q 32 56 120 30 Q 208 56 208 197 Q 208 338 120 364 Q 32 338 32 197 Z"
          fill="none" stroke="url(#${uid}-sr-bk)" stroke-width="1.4" stroke-opacity="0.68"/>
    <line x1="120" y1="30" x2="120" y2="364" stroke="#a8cfff" stroke-opacity="0.3" stroke-width="0.9"/>
    ${buildGothicRoseTracery(120, 197, 46, 70, 16, '#c6b8ff', 1.0, 0.58)}
    <!-- Central Lunar Eclipse Medallion: Single iconic sculpted Crescent cradling a glowing Full-Moon Orb -->
    <circle cx="120" cy="197" r="30" fill="#15102b" stroke="url(#${uid}-sr-bk)" stroke-width="1.6"/>
    <circle cx="120" cy="197" r="24" fill="none" stroke="#a8cfff" stroke-opacity="0.38" stroke-width="0.9" stroke-dasharray="2.5 3.5"/>
    <path d="${buildCrescentPath(116, 197, 17, 46, 0.44, 0)}" fill="url(#${uid}-sr-bk)"/>
    <circle cx="127" cy="197" r="6.2" fill="#f0f9ff" stroke="#15102b" stroke-width="1.1"/>
    <circle cx="127" cy="197" r="9.5" fill="none" stroke="#c8dcff" stroke-opacity="0.52" stroke-width="0.8"/>
    <path d="${buildCrescentPath(120, 74, 11, 46, 0.46, -90)}" fill="#e6f4ff" opacity="0.92"/>
    <path d="${buildCrescentPath(120, 320, 11, 46, 0.46, 90)}" fill="#d3bfff" opacity="0.92"/>
</svg>`;
    }

    // R Back: Guiding Star & Celestial Astrolabe Medallion (Pure Star, ZERO moon!)
    return `
<svg class="fc-back-svg back-r" viewBox="0 0 240 394" aria-hidden="true">
    <defs>
        <linearGradient id="${uid}-r-bk" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="394">
            <stop offset="0%" stop-color="#eff7ff"/>
            <stop offset="52%" stop-color="#9ec0e6"/>
            <stop offset="100%" stop-color="#5d82ab"/>
        </linearGradient>
    </defs>
    <path d="M 36 197 L 120 36 L 204 197 L 120 358 Z"
          fill="none" stroke="url(#${uid}-r-bk)" stroke-width="1.2" stroke-opacity="0.48"/>
    <line x1="120" y1="36" x2="120" y2="358" stroke="#9ec0e6" stroke-opacity="0.32" stroke-width="0.9"/>
    <line x1="36" y1="197" x2="204" y2="197" stroke="#9ec0e6" stroke-opacity="0.32" stroke-width="0.9"/>
    <circle cx="120" cy="197" r="60" fill="none" stroke="url(#${uid}-r-bk)" stroke-width="1.4" stroke-opacity="0.72"/>
    <circle cx="120" cy="197" r="46" fill="none" stroke="#9ec0e6" stroke-width="0.9" stroke-dasharray="3 4" stroke-opacity="0.5"/>
    ${buildFacetedEightStar(120, 197, 58, 34, 12, `url(#${uid}-r-bk)`, '#2b4466')}
    <circle cx="120" cy="197" r="18" fill="#131c2e" stroke="url(#${uid}-r-bk)" stroke-width="1.5"/>
    ${buildFacetedEightStar(120, 197, 13, 7.5, 3.2, '#f2f8ff', '#5d82ab')}
    ${buildFacetedEightStar(120, 78, 7.5, 4.4, 2.0, '#dceeff', '#5d82ab')}
    ${buildFacetedEightStar(120, 316, 7.5, 4.4, 2.0, '#dceeff', '#5d82ab')}
</svg>`;
}

export const FATE_CATEGORY_SHORT_MAP = Object.freeze({
    '怪趣物件与小道具': '道具',
    '活态异物与高风险道具': '异物',
    '古怪感官与微体质': '体质',
    '怪癖伙伴与微灵': '微灵',
    '奇异店铺与微场所': '场所',
    '社交乌龙与日常微变': '奇遇',
    '带刺规则型奇能与代价法则': '异能',
    '反套路命运契约与带刺异能': '契约',
    '高概念法则改写与代价信仰': '法则',
    '结构级困局、认知灾厄与终极变数': '困局',
    '时间结构、因果倒置与认知异变': '时序',
    '异质空间、异常生态与规则场': '空间',
    '意识博弈、身份错位与社会实验': '博弈',
    '隐秘圈层、暗市与地下机构': '暗市',
    '元叙事觉醒、身份镜像与异质舞台': '镜像',
});

export function getShortFateCategory(rawCategory, fallback = '奇遇') {
    const key = String(rawCategory || '').trim();
    if (!key) return fallback;
    if (FATE_CATEGORY_SHORT_MAP[key]) return FATE_CATEGORY_SHORT_MAP[key];
    return key.length <= 4 ? key : key.slice(0, 2);
}