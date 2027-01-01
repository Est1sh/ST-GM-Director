/**
 * Deterministic living-world helpers:
 * - Communication-era propagation lag matrix (ancient / modern_early / modern)
 * - crypto.getRandomValues external vortex outcome dice (signature-persisted, never rolls for {{user}})
 * - Pure-code anti-tunnel-vision diagnostics (frozen clocks / local clustering)
 */

export const COMM_ERAS = Object.freeze({
    auto: {
        id: 'auto',
        label: '自动随世界观识别',
        regionalDays: null,
        distantDays: null,
        instruction: '依据当前世界观实际交通与传讯条件判定信息时滞：远景圈变动未经邮传/电讯/魔导网络抵达前，严禁让近景角色同步获知。',
    },
    ancient: {
        id: 'ancient',
        label: '古代驿传（邻近约4日 · 远方约7日+）',
        regionalDays: 4,
        distantDays: 7,
        instruction: '古代驿马/帆船传讯时滞：中景圈消息通常滞后约 4 天，远景圈大事滞后 7 天以上，抵达近景时宜带误差、口耳传闻与残缺碎片感（如“约数日前的风闻”），重大异象先见商路/物价/调令微痕。',
    },
    modern_early: {
        id: 'modern_early',
        label: '近代电报轮船（邻近约1日 · 远方约2~3日）',
        regionalDays: 1,
        distantDays: 2,
        instruction: '近代电报/报纸/轮船时滞：中景圈约 1 天见报，远景圈跨海事件约 2~3 天传出简讯且受官方审查与口风筛选影响，完整内情仍滞后。',
    },
    modern: {
        id: 'modern',
        label: '现代通讯（即时表象 · 内情仍受封锁）',
        regionalDays: 0,
        distantDays: 0,
        instruction: '现代网络/通讯环境：公开表象几乎零时滞传播，但真假混杂、算法噪声与官方封锁仍制造信息盲区，核心真相不会因网速快而自动透明。',
    },
});

export function getCommEraMeta(eraId) {
    return (typeof eraId === 'string' && Object.prototype.hasOwnProperty.call(COMM_ERAS, eraId))
        ? COMM_ERAS[eraId]
        : COMM_ERAS.auto;
}

function cryptoRandomInt(maxExclusive) {
    const n = Math.max(1, Math.floor(Number(maxExclusive) || 1));
    if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
        const arr = new Uint32Array(1);
        globalThis.crypto.getRandomValues(arr);
        return arr[0] % n;
    }
    return Math.floor(Math.random() * n);
}

/**
 * Rolls deterministic external-world entropy strictly for [2.] independent external vortices.
 * Never rolls for {{user}} actions or combat. Cached by signature so retries reuse the same outcome.
 */
export function resolveWorldEntropyRoll({
    enabled = false,
    signature = '',
    cached = null,
    isCritical = false,
    isMultiDayJump = false,
    recentOutcomes = [],
} = {}) {
    if (!enabled) return null;
    if (cached && cached.signature === signature && cached.outcome) return cached;

    const r = cryptoRandomInt(100);
    // Slightly higher stalemate inertia on major critical thresholds, matching realistic faction friction.
    const advCutoff = isCritical ? 35 : 42;
    const stallCutoff = isCritical ? 75 : 74;
    let outcome = r < advCutoff ? '推进' : r < stallCutoff ? '僵持' : '受挫';
    const prev2 = Array.isArray(recentOutcomes) ? recentOutcomes.slice(-2) : [];
    const streakStalled = prev2.length >= 2 && prev2.every(o => o === '受挫' || o === '僵持');
    if (streakStalled && outcome !== '推进') {
        outcome = '推进';
    }
    const noteMap = {
        推进: '某股外部独立势力在本轮取得实质突破或抢占先机（必须体现具体外场变动、公共风声或滞后微痕，严禁原地冻僵）',
        僵持: '外部势力互掐陷入短暂僵持与暗中损耗（可在表层蓄压、调动、风声外溢或误判上推进一格，严禁借僵持把活跃主线彻底拖离舞台）',
        受挫: '外部某条计划遭遇意外阻力、情报走漏或内部摩擦受挫（仅改变波折形态或迫使其改用新手段，严禁借受挫把活跃主线核心角色连续拖离舞台导致断联）',
    };
    return {
        signature: String(signature || ''),
        roll: r,
        outcome,
        streakBroken: streakStalled,
        isCritical: Boolean(isCritical),
        isMultiDayJump: Boolean(isMultiDayJump),
        instruction: noteMap[outcome],
        rolledAt: Date.now(),
    };
}

const CLOCK_PAIR_RE = /[\[\u3010]\s*(\d+)\s*\/\s*(\d+)\s*[\]\u3011]/g;
const OBJECTIVE_DEADLINE_RE = /(?:期限|截止|倒计时|只剩|天内|日内|到期|开战日|审判日|祭典日|月底|旬末|正午|子时)/;

export function classifyClockKind(lineText = '') {
    return OBJECTIVE_DEADLINE_RE.test(String(lineText || '')) ? 'objective_deadline' : 'event_pressure';
}

export function extractDirectorClocks(directorText) {
    const out = [];
    const lines = String(directorText ?? '').split(/\r?\n/);
    for (const line of lines) {
        CLOCK_PAIR_RE.lastIndex = 0;
        let m;
        while ((m = CLOCK_PAIR_RE.exec(line)) !== null) {
            const cur = Number(m[1]);
            const max = Number(m[2]);
            if (Number.isFinite(cur) && Number.isFinite(max) && max > 0 && max <= 30 && cur <= max + 2) {
                const kind = classifyClockKind(line);
                const rawPrefix = line.slice(0, m.index).replace(/^[-*·\s]+/, '').trim().slice(-24);
                const anchor = rawPrefix || `line_${lines.indexOf(line)}_${m.index}`;
                out.push({ cur, max, label: `${cur}/${max}`, kind, anchor });
            }
        }
    }
    return out;
}

/**
 * Applies idempotent clock-tick bookkeeping keyed by `floor:swipe:clockAnchor`.
 * Prevents swipe re-rolls from double-ticking and blocks `objective_deadline` ticks when no time elapsed.
 */
export function applyIdempotentClockTicks(clockTickKeys = {}, clocks = [], {
    floorIndex = 0,
    swipeId = 0,
    noTimeElapsed = false,
} = {}) {
    const next = { ...(clockTickKeys && typeof clockTickKeys === 'object' ? clockTickKeys : {}) };
    const accepted = [];
    const blocked = [];
    for (const clk of (Array.isArray(clocks) ? clocks : [])) {
        const key = `${floorIndex}:${swipeId}:${clk.anchor}`;
        if (next[key]) {
            blocked.push({ clock: clk, reason: 'duplicate_tick' });
            continue;
        }
        if (noTimeElapsed && clk.kind === 'objective_deadline') {
            blocked.push({ clock: clk, reason: 'no_time_elapsed' });
            continue;
        }
        next[key] = clk.label;
        accepted.push(clk);
    }
    // Keep last 120 keys bounded.
    const keys = Object.keys(next);
    if (keys.length > 120) {
        for (const k of keys.slice(0, keys.length - 120)) delete next[k];
    }
    return { nextTickKeys: next, accepted, blocked };
}

const PASSIVE_WAIT_RE = /(?:静观其变|等待时机|暗中观察|暂不动手|按兵不动|继续观望|伺机而动)/;
const COLD_THREAD_RE = /(?:未承接|连续冷处理|暂未搭理|已绕开|搁置中|冷处理|暂未接住)/;
const PRIVATE_SOLO_SCENE_RE = /(?:独自(?:待在|一人|沐浴|洗澡|休息|静坐)|正在洗澡|冲凉|沐浴中|卧室独处|熟睡中|闭关静修|反锁房门)/;
const RETROSPECTIVE_MULTI_DAY_RE = /(?:(?:这是|那是|已是|算起来是|已经是)[^，。；！？\n]{0,16}|(?:来到|来|抵达|进入|住在|待在|留在|离开|初到|初入)[^，。；！？\n]{0,10})的(?:第[一二两三四五六七八九十\d]+[天日]|第二天|次日|翌日)/g;
const MULTI_DAY_FALLBACK_RE = /(?:数日后|三天后|几天后|好几天后|十来天后|十几天后|一周后|七天后|几周后|数周后|半月后|半个月后|一月后|一个月后|数月后|几个月后|半年后|一年后|数年后|几年后|数载之后|下周|次周|隔月|(?:过了|转眼|一晃|一连)\s*(?:好几天|几天|数日|数天|十来天|十几天|几周|数周|半月|半个月|数月|几个月|半年|一年|数年|几年)|(?:数月|几个月|半年|一年|数年|几年)过去)/;

/**
 * MVU-first multi-day / cross-stage time jump detector (>= 2 days / 2880 min).
 * Uses `elapsedMinutes` computed by story-time.js whenever available; falls back to
 * narrative jump phrases ONLY when `elapsedMinutes` is null/non-finite (e.g. non-MVU
 * cards or >1-year leaps exceeding story-time's single-step cap).
 */
export function detectMultiDayJump({ elapsedMinutes = null, recentProse = '', userInput = '' } = {}) {
    if (elapsedMinutes !== null && elapsedMinutes !== undefined && Number.isFinite(Number(elapsedMinutes))) {
        return Number(elapsedMinutes) >= 2880;
    }
    const probe = `${String(userInput || '').slice(0, 300)}\n${String(recentProse || '')}`.replace(RETROSPECTIVE_MULTI_DAY_RE, '');
    return MULTI_DAY_FALLBACK_RE.test(probe);
}

/**
 * Pure-code anti-tunnel-vision & space/time diagnostics over recent snapshots.
 * Emits 0 bytes when healthy; fires concise factual nudges only on real triggers.
 */
export function buildWorldDiagnostics(recentSnapshots = [], {
    isOpeningPhase = false,
    latestBookChars = 0,
    recentProse = '',
    userImpulse = '',
    elapsedMinutes = null,
    isMultiDayJump = null,
    dreamFrozen = false,
} = {}) {
    if (dreamFrozen) {
        return ['[梦境楼层冻结] 本轮属于梦境/幻象，暂停推进客观时钟、死亡记录与外部传闻；醒来后再恢复正史结算。'];
    }
    const notes = [];
    const list = Array.isArray(recentSnapshots) ? recentSnapshots : [];

    // 1. Check frozen [X/Y] clocks across 3 consecutive snapshots.
    if (!isOpeningPhase && list.length >= 3) {
        const recent3 = list.slice(0, 3);
        const sigs = recent3.map(s => extractDirectorClocks(s?.directorText).map(c => c.label).sort().join(','));
        if (sigs[0] && sigs[0] === sigs[1] && sigs[1] === sigs[2]) {
            notes.push(`连续 3 轮外部 [X/Y] 时钟刻度完全未变（${sigs[0]}）：请核查是否该按实际戏内时间推进刻度、退场换新漩涡，或说明正当静默理由。`);
        }

        // 2. Check narrow single-city horizon clustering when past early opening (> 25k chars).
        if (latestBookChars >= 25000) {
            const latestDir = String(list[0]?.directorText || '');
            const hasHorizon = /(?:远景圈|中景圈|远方独立状态锚|异域|海外|边疆|跨区|邻域)/.test(latestDir);
            if (!hasHorizon) {
                notes.push('累计体量已逾 2.5 万字且近期导演笔记缺少中/远景圈层与远方状态锚：建议酌情挂 1 条远景圈暗流或 0~1 位远方新角色种子（用微痕渗透即可，勿强抢眼前戏）。');
            }
        }
    }

    // 3. Inertia breaker: offstage factions idling ("静观其变 / 等待时机") for 2 consecutive turns without clock motion.
    if (!isOpeningPhase && list.length >= 2) {
        const d0 = String(list[0]?.directorText || '');
        const d1 = String(list[1]?.directorText || '');
        const c0 = extractDirectorClocks(d0).map(c => c.label).sort().join(',');
        const c1 = extractDirectorClocks(d1).map(c => c.label).sort().join(',');
        if (PASSIVE_WAIT_RE.test(d0) && PASSIVE_WAIT_RE.test(d1) && (!c0 || c0 === c1)) {
            notes.push('[打破观望 · 本轮必须落子] 外部势力已连续 2 轮停在“静观其变/等待时机”且时钟未推进；请让至少一方依自身利益落出具体动作或撤出，禁止全员站桩干等 {{user}}。');
        }
        // 4. 2-turn cold-shoulder release: stop dragging unengaged non-load-bearing branches.
        if (COLD_THREAD_RE.test(d0) && COLD_THREAD_RE.test(d1)) {
            notes.push('[2轮冷处理无痛退回] 检测到有推进线连续 2 轮未被承接：请自动松开不再硬拽，退回自由铺开并保留 1 个低重力[退路]切口供随时无痛转场。');
        }
    }

    // 5. Space & short-time physical gate (prevents bath-time street gossip & same-minute teleportation, NEVER blocks next-turn montage jumps).
    const mins = elapsedMinutes === null || elapsedMinutes === undefined ? null : Number(elapsedMinutes);
    if (mins !== null && Number.isFinite(mins) && mins >= 0 && mins <= 5) {
        notes.push(`[极短时间差门控 · 上轮仅过 ${Math.round(mins)} 分钟] 同一分钟内禁止凭空跨区瞬移或瞬时收到远方长途信使；但绝不阻止下一章开头按节奏用蒙太奇主动跳过平淡时段（数小时/跨日）直接切入新戏。`);
    }
    const hasMultiDay = isMultiDayJump === true
        || (isMultiDayJump === null && detectMultiDayJump({ elapsedMinutes: mins, recentProse, userInput: userImpulse }));
    if (hasMultiDay) {
        if (mins !== null && Number.isFinite(mins) && mins >= 2880) {
            const days = Math.max(2, Math.round(mins / 1440));
            const spanText = days >= 60 ? `约 ${Math.round(days / 30)} 个月（${days} 天）` : `约 ${days} 天`;
            notes.push(`[多日/跨阶段跳跃 · 上轮已过${spanText}] 请同步核对并更新重要离场熟人期间的独立动向、情绪/状态变化与人际变动（遵守各自认知边界与物理距离，不瞬移无故碰面）。`);
        } else {
            notes.push('[多日/跨阶段跳跃] 检测到多日或跨阶段时间跳切：请同步核对并更新重要离场熟人期间的独立动向、情绪/状态变化与人际变动（遵守各自认知边界与物理距离，不瞬移无故碰面）。');
        }
    }
    const liveScene = `${String(userImpulse || '')}\n${String(recentProse || '').slice(-450)}`;
    if (PRIVATE_SOLO_SCENE_RE.test(liveScene)) {
        notes.push('[私密独处物理隔绝] 当前处于独处/休整/私密室内状态：无明确通讯媒介时禁止穿墙灌入无关街头八卦，待人物走出私密空间后正常恢复世界风声与氛围渗透。');
    }

    return notes;
}

/**
 * Estimates how many active external vortices/clocks are currently running inside [2.] of directorText.
 * Used by the Story-First macro vortex seeder to respect the <=2 active slot cap.
 */
export function countActiveDirectorVortices(directorText = '') {
    const text = String(directorText ?? '');
    if (!text.trim()) return 0;
    const sec2Match = /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*{1,2})?[\[\u3010]\s*2\s*(?:[.．](?!\d)|[、:：\]\u3011])[^\r\n]*([\s\S]*?)(?=(?:\n\s*(?:#{1,4}\s*)?(?:\*{1,2})?[\[\u3010]\s*[3-6]\s*(?:[.．](?!\d)|[、:：\]\u3011]))|$)/.exec(text);
    const body = sec2Match ? sec2Match[1] : text;
    const clocks = extractDirectorClocks(body);
    const activeClocks = clocks.filter(c => c.cur < c.max);
    return activeClocks.length;
}

export function formatWorldEntropyBlock({ commEra = 'auto', entropyRoll = null, diagnostics = [], isOpeningPhase = false, vortexSeedNote = '' } = {}) {
    const era = getCommEraMeta(commEra);
    const cleanVortexNote = String(vortexSeedNote || '').trim();
    const lines = [];
    if (era.id !== 'auto' || entropyRoll || cleanVortexNote || (Array.isArray(diagnostics) && diagnostics.length > 0)) {
        lines.push('<world_dynamics_context>');
        lines.push(`- 传讯时滞口径（${era.label}）：${era.instruction}`);
        if (entropyRoll?.outcome) {
            const phaseNote = isOpeningPhase
                ? '（当前处展现期或关系重心期：结果仅记入远景后台刻度，严禁借掷骰强推上门或抢前台戏）'
                : '';
            lines.push(`- 本轮外部独立漩涡命运熵掷骰（仅作用于 [2.] 外部势力，绝不替 {{user}} 掷骰或干涉战斗）：结果 = 【${entropyRoll.outcome}】（随机值=${entropyRoll.roll}/99）——${entropyRoll.instruction}${phaseNote}`);
        }
        if (cleanVortexNote) {
            lines.push(cleanVortexNote);
        }
        if (Array.isArray(diagnostics) && diagnostics.length > 0) {
            lines.push('- 代码层客观视野体检（仅作核查线索）：');
            for (const d of diagnostics) lines.push(`  · ${d}`);
        }
        lines.push('</world_dynamics_context>');
    }
    return lines.join('\n');
}

const INTIMATE_CLIMAX_RE = /(?:亲密|深聊|深谈|独处|表白|告白|拥抱|接吻|热吻|缠绵|喘息|滚床单|别打扰|专注相处|情绪高潮|主线高潮|决战|死斗|摊牌|质问|临终|诀别|NSFW|做爱|交欢|床戏)/i;

/**
 * Scene Breath Valve: automatically mutes blind mechanism seeds and external turbulence
 * during active combat, focused intimacy, main-plot climax, or high-intensity emotional scenes.
 */
export function evaluateSceneBreathValve({
    recentProse = '',
    userImpulse = '',
    hasActiveCombatFlag = false,
} = {}) {
    if (hasActiveCombatFlag) {
        return { muted: true, reason: '当前处于正式战斗中，已自动静默变数机制抽屉' };
    }
    const impulse = String(userImpulse || '').trim();
    if (impulse && INTIMATE_CLIMAX_RE.test(impulse)) {
        return { muted: true, reason: '本轮输入指向亲密/深聊/高潮/决战保护区，已自动静默变数机制抽屉' };
    }
    const tail = String(recentProse || '').slice(-600);
    if (tail && /(?:喘息未定|衣衫半解|紧贴着|十指相扣|泪水顺着|声嘶力竭|咽下最后一口气|杀意骤起|剑拔弩张|撕破了?脸皮|泣不成声)/.test(tail)) {
        return { muted: true, reason: '上章处于高浓度情绪/亲密/对峙高潮余韵中，已自动静默变数机制抽屉' };
    }
    return { muted: false, reason: '' };
}

const CLICHE_PATTERNS = Object.freeze([
    { label: '高频微表情套词（瞳孔微缩/喉结滚动/指节发白/呼吸一滞）', re: /(?:瞳孔(?:骤然|微微)?一?缩|喉结(?:上下)?滚动|指节(?:微微)?发白|呼吸一滞|微不可察地)/ },
    { label: '高频氛围套词（空气仿佛凝固/陷入短暂沉默/意味深长）', re: /(?:空气仿佛凝固|陷入了?短暂的沉默|意味深长地|不动声色地|嘴角勾起一抹)/ },
    { label: '可疑便利掉宝句式（怀里掉出/缝里发现/恰好滚出）', re: /(?:怀里掉出|衣袋里滑出|缝隙里(?:竟然|恰好)?发现|恰好滚出|正巧在[^。]{0,12}发现)/ },
    { label: '高频“门外/远处闷响”被动收尾', re: /(?:门外传来|远处传来一阵|窗外夜色|静静等待着明日)[^。！？\n]{0,40}$/ },
]);

/**
 * Pure-code cliché radar (0 extra API): scans the last 3–5 assistant turns for
 * recurring sensory clichés, convenient-drop phrasing, or repetitive passive endings.
 */
export function runClicheRadar(recentAssistantTexts = []) {
    const list = (Array.isArray(recentAssistantTexts) ? recentAssistantTexts : [])
        .map(t => String(t || '').trim())
        .filter(Boolean)
        .slice(-5);
    if (list.length < 2) return [];
    const alerts = [];
    for (const pat of CLICHE_PATTERNS) {
        let hitTurns = 0;
        for (const txt of list) {
            if (pat.re.test(txt)) hitTurns++;
        }
        if (hitTurns >= Math.min(3, list.length) || (pat.label.includes('掉宝') && hitTurns >= 2)) {
            alerts.push(`近 ${list.length} 章中有 ${hitTurns} 章重复命中「${pat.label}」：本章请换用具体物理动作、器物反馈或自然因果推进，避免套话复读。`);
        }
    }
    return alerts.slice(0, 3);
}

export function formatClicheRadarXml(alerts = []) {
    if (!Array.isArray(alerts) || alerts.length === 0) return '';
    return [
        '<cliche_radar_alert>',
        '【代码层高频套路雷达（近 5 章实测 · 0 额外 API）】',
        ...alerts.map(a => `- ${a}`),
        '</cliche_radar_alert>',
    ].join('\n');
}

/**
 * Parses lightweight volume progress tag emitted by Stage A in [1.], e.g.:
 * `卷进度：第 2 卷《灰雾债局》｜阶段：高潮` or `卷进度：第1卷｜阶段：换卷`
 */
export function parseVolumeProgressFromDirector(directorText = '') {
    const text = String(directorText || '');
    if (!text) return null;
    const m = /卷进度\s*[:：]\s*第?\s*(\d+)\s*卷\s*(?:[《「【]([^》」】\n]{1,30})[》」】])?\s*(?:[｜|·]\s*(?:阶段\s*[:：]\s*)?(起势|发酵|蓄压|推进|中盘变阵|高潮|收尾|收束|换卷))?/i.exec(text);
    if (!m) return null;
    const volumeNumber = Math.max(1, Number(m[1]) || 1);
    const volumeTitle = String(m[2] || '').trim();
    const phase = String(m[3] || '推进').trim();
    return {
        volumeNumber,
        volumeTitle,
        phase,
        shouldAdvanceVolume: phase === '换卷',
    };
}
