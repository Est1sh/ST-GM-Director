/**
 * Universal Stage B (Single-Chapter Architect) runtime controller & configurable bypass guards.
 *
 * Works natively on stock SillyTavern via `generate_interceptor` AND `CHAT_COMPLETION_SETTINGS_READY`
 * single-flight fallback, with zero private extension dependencies and strict Fail-Open safety.
 */

import {
    findTurnUserMessageBefore,
    buildArchitectContextBundle,
    computeArchitectContextParts,
    computeArchitectContextFingerprint,
    stripConfiguredBlocks,
    DEFAULT_MVU_SUMMARY_MAX_CHARS,
} from './context-builder.js';
import {
    buildArchitectUserMessages,
    parseArchitectResponse,
    appendArchitectRetryFeedback,
    requiresChapterCorrectionBridge,
    resolveEffectiveBlueprintRange,
} from './architect-prompt.js';
import {
    computeMessageFingerprint,
    resolveActiveSnapshot,
    resolveRecentTimelineSnapshots,
    countConsecutiveLowScoreSnapshots,
    summarizeAppealScoreTrend,
    extractSpoilerFreeRedAlert,
    resolveBlueprintForUserMessage,
    saveBlueprint,
} from './state-store.js';
import { callDirectorWithRetry, normalizeBaseUrl, normalizeTimeoutSec, resolveApiProfile } from './director-api.js';
import { getActivePromptPreset } from './prompt-presets.js';
import { scrubXmlForJsonPrompt } from './response-format.js';

function compileUserRegex(pattern, flags = 'i') {
    const s = String(pattern ?? '').trim();
    if (!s) return null;
    try {
        return new RegExp(s, flags);
    } catch {
        return null;
    }
}

/**
 * Checks whether the latest assistant message contains an unclosed combat marker.
 */
export function hasActiveCombat(chat = [], beforeFloorIndex = null, cfg = {}) {
    if (!cfg?.architectSkipInCombat) return false;
    const startRe = compileUserRegex(cfg.combatStartRegex, 'i');
    if (!startRe) return false;
    const endRe = compileUserRegex(cfg.combatEndRegex, 'i');
    if (!Array.isArray(chat) || chat.length === 0) return false;

    const endExclusive = Number.isInteger(beforeFloorIndex)
        ? Math.min(chat.length, Math.max(0, beforeFloorIndex))
        : chat.length;
    for (let i = endExclusive - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        const raw = String(msg.mes ?? '');
        if (!raw.trim() || raw.trim() === '...') continue;
        const text = stripConfiguredBlocks(raw, {
            thinkingTags: cfg.thinkingTags,
            skipBlockTags: '',
            proseTag: '',
        }).text;
        const lastIndexOfMatch = re => {
            if (!re) return -1;
            const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
            const gr = new RegExp(re.source, flags);
            let last = -1;
            let m;
            while ((m = gr.exec(text)) !== null) {
                last = m.index;
                if (m[0].length === 0) gr.lastIndex++;
            }
            return last;
        };
        const lastStart = lastIndexOfMatch(startRe);
        const lastEnd = lastIndexOfMatch(endRe);
        if (lastStart >= 0 && lastStart > lastEnd) return true;
        return false;
    }
    return false;
}

/**
 * Checks an optional user-configured OOC discussion variable name (disabled when empty).
 */
export function isOocDiscussionModeActive(ctx = null, cfg = {}) {
    const varName = String(cfg?.oocVariableName || '').trim();
    if (!ctx || !varName) return false;
    const isTruthy = val => {
        if (val === true || val === 1) return true;
        const s = String(val ?? '').trim().toLowerCase();
        return s !== '' && s !== '0' && s !== 'false' && s !== 'off' && s !== 'no' && !s.includes('getvar::');
    };
    if (isTruthy(ctx.chatMetadata?.variables?.[varName])) return true;
    if (isTruthy(ctx.extensionSettings?.variables?.global?.[varName])) return true;
    if (typeof ctx.substituteParams === 'function') {
        try {
            if (isTruthy(ctx.substituteParams(`{{getvar::${varName}}}`))) return true;
        } catch {
            // ignore
        }
    }
    return false;
}

export function evaluateArchitectBypass({
    ctx = null,
    cfg = {},
    chat = null,
    type = 'normal',
} = {}) {
    const normType = String(type || 'normal').trim().toLowerCase();
    const liveChat = Array.isArray(chat) ? chat : (Array.isArray(ctx?.chat) ? ctx.chat : []);

    if (!cfg?.enabled || !cfg?.chapterArchitectEnabled) {
        return { bypass: true, reason: 'disabled', normType, beforeFloor: liveChat.length, userTurn: null };
    }
    if (normType !== 'normal' && normType !== 'regenerate' && normType !== 'swipe') {
        return { bypass: true, reason: `unsupported_type:${normType}`, normType, beforeFloor: liveChat.length, userTurn: null };
    }
    if (isOocDiscussionModeActive(ctx, cfg)) {
        return { bypass: true, reason: 'ooc_discussion', normType, beforeFloor: liveChat.length, userTurn: null };
    }

    const isReroll = normType === 'regenerate' || normType === 'swipe';
    const beforeFloor = (isReroll && liveChat.length > 0 && !liveChat[liveChat.length - 1]?.is_user)
        ? liveChat.length - 1
        : liveChat.length;

    if (hasActiveCombat(liveChat, beforeFloor, cfg)) {
        return { bypass: true, reason: 'active_combat', normType, beforeFloor, userTurn: null };
    }

    const userTurn = findTurnUserMessageBefore(liveChat, beforeFloor, { applyStRegex: false, settings: cfg });
    if (!userTurn) {
        return { bypass: true, reason: 'no_user_turn', normType, beforeFloor, userTurn: null };
    }

    return { bypass: false, reason: '', normType, beforeFloor, userTurn };
}

export function shouldTriggerArchitectInSettingsReady({
    generateData = null,
    cfg = {},
    generationCycleSeq = 0,
    architectHandledCycleSeq = 0,
    activeGenType = '',
} = {}) {
    if (!cfg?.enabled || !cfg?.chapterArchitectEnabled) return { run: false, reason: 'disabled' };
    if (!generateData || !Array.isArray(generateData.messages)) return { run: false, reason: 'no_messages' };
    if (generateData.dry_run || generateData.dryRun) return { run: false, reason: 'dry_run' };
    if (generationCycleSeq <= 0) return { run: false, reason: 'no_mainline_cycle' };
    if (architectHandledCycleSeq === generationCycleSeq) return { run: false, reason: 'already_handled_cycle' };

    const resolvedType = String(generateData.type || activeGenType || 'normal').trim().toLowerCase();
    if (resolvedType !== 'normal' && resolvedType !== 'regenerate' && resolvedType !== 'swipe') {
        return { run: false, reason: `unsupported_type:${resolvedType}` };
    }

    const slotToken = String(cfg.presetSlotToken || '').trim();
    let hasSlotToken = false;
    for (const msg of generateData.messages) {
        const txt = typeof msg?.content === 'string'
            ? msg.content
            : (Array.isArray(msg?.content)
                ? msg.content.filter(p => p?.type === 'text').map(p => p.text).join('\n')
                : '');
        if (!txt) continue;
        if (txt.includes('<chapter_blueprint source="chapter_architect"')) {
            return { run: false, reason: 'already_injected' };
        }
        if (slotToken && txt.includes(slotToken)) hasSlotToken = true;
    }

    if (cfg.injectPosition === 'preset_slot' && slotToken && !hasSlotToken) {
        const msgTextLen = m => {
            if (typeof m?.content === 'string') return m.content.length;
            if (Array.isArray(m?.content)) {
                return m.content.reduce((acc, p) => acc + (p?.type === 'text' ? String(p.text || '').length : 256), 0);
            }
            return String(m?.content || '').length;
        };
        const looksLikeAuxUtility = generateData.messages.length <= 2
            && generateData.messages.every(m => msgTextLen(m) < 3000);
        if (looksLikeAuxUtility) {
            return { run: false, reason: 'aux_payload_without_slot' };
        }
    }

    return { run: true, reason: '', resolvedType };
}

export function resolveArchitectRegenMode(cfg = {}) {
    const raw = String(cfg?.architectRegenMode || '').trim().toLowerCase();
    if (raw === 'adaptive' || raw === 'always' || raw === 'reuse') return raw;
    return 'adaptive';
}

const ARCHITECT_OVERLAY_KEYS = Object.freeze([
    'flavorProfileXml',
    'loadBearingWallsXml',
    'rejectedDraftsXml',
    'factLedgerXml',
    'worldEntropyXml',
    'selectedSparkXml',
    'volumeArcXml',
    'blindBeatSeedXml',
    'dormantRecallXml',
    'clicheRadarXml',
    // Volatile delete/swipe avoidance notes stay in outbound Stage B prompts on regeneration,
    // but must not invalidate adaptive blueprint reuse fingerprints on their own.
    'trackedThreadXml',
    'activeFateCardStageBXml',
    'settledFateAnchorsXml',
    'wbIndexRecallXml',
    'wbIndexDetailXml',
]);

const COMPLETION_TOKEN_CLAUSE_RE = /③ 若本轮已将锁定线自然收束，请在细纲首句内嵌入一次隐藏口令 `[^`]+`（系统读取后自动清除）。( ④ )?/g;
const COMPLETION_TOKEN_VALUE_RE = /※GM[A-Z0-9]{5}※/g;

function normalizeSerializedMessagesForReuse(serialized, completionToken = '') {
    let out = String(serialized ?? '').replace(COMPLETION_TOKEN_CLAUSE_RE, (_m, nextStep) => (nextStep ? ' ③ ' : ''));
    if (completionToken) out = out.split(String(completionToken)).join('[COMPLETION_TOKEN]');
    return out.replace(COMPLETION_TOKEN_VALUE_RE, '[COMPLETION_TOKEN]');
}

const AUTO_AVOIDANCE_XML_BLOCK_RE = /\n{0,2}<auto_swipe_avoidance>[\s\S]*?<\/auto_swipe_avoidance>\n{0,2}/g;
const AUTO_AVOIDANCE_SCRUBBED_BLOCK_RE = /\n{0,2}【自动滑卡避坑[^】]*】[\s\S]*?（(?:自动滑卡避坑|auto_swipe_avoidance)\s*结束）\n{0,2}/g;

function stripAutoAvoidanceFromContent(content, rawXml = '', expandMacrosFn = null) {
    let out = String(content ?? '');
    const raw = String(rawXml ?? '').trim();
    if (raw) {
        const expanded = typeof expandMacrosFn === 'function'
            ? String(expandMacrosFn(raw) ?? raw).trim()
            : raw;
        const scrubbedRaw = scrubXmlForJsonPrompt(raw);
        const scrubbedExpanded = scrubXmlForJsonPrompt(expanded);
        const candidates = [...new Set([
            raw,
            expanded,
            scrubbedRaw,
            scrubbedExpanded,
            scrubbedRaw.trim(),
            scrubbedExpanded.trim(),
        ].filter(Boolean))].sort((a, b) => b.length - a.length);
        for (const cand of candidates) {
            if (!out.includes(cand)) continue;
            const idx = out.indexOf(cand);
            const before = out.slice(0, idx).replace(/\n+$/, '');
            const after = out.slice(idx + cand.length).replace(/^\n+/, '');
            out = (before && after) ? `${before}\n\n${after}` : `${before}${after}`;
        }
    }
    const collapseSep = (match, offset, str) => {
        const hasBefore = offset > 0;
        const hasAfter = offset + match.length < str.length;
        return (hasBefore && hasAfter) ? '\n\n' : '';
    };
    return out
        .replace(AUTO_AVOIDANCE_XML_BLOCK_RE, collapseSep)
        .replace(AUTO_AVOIDANCE_SCRUBBED_BLOCK_RE, collapseSep);
}

function buildArchitectReuseParts(sourceParts, bundle, messages, expandMacrosFn = null) {
    const parts = { ...sourceParts };
    parts.history = bundle?.history?.text ? computeMessageFingerprint(bundle.history.text) : 'none';
    parts.redAlert = bundle?.redAlertXml ? computeMessageFingerprint(bundle.redAlertXml) : 'none';
    for (const key of ARCHITECT_OVERLAY_KEYS) {
        const val = bundle?.[key];
        parts[`overlay:${key}`] = val ? computeMessageFingerprint(String(val)) : 'none';
    }
    const wbRaw = String(bundle?.worldbookBundle?.text || '');
    const wbExpanded = (wbRaw && typeof expandMacrosFn === 'function')
        ? String(expandMacrosFn(wbRaw) ?? wbRaw)
        : wbRaw;
    const wbPlaceholder = `[WORLDBOOK_STABLE:${sourceParts.worldbook || 'none'}]`;
    const avRaw = String(bundle?.autoAvoidanceXml || '');
    const normalizedMsgs = (Array.isArray(messages) ? messages : []).map(m => {
        if (!m || typeof m.content !== 'string') return m;
        let c = m.content;
        if (wbExpanded && c.includes(wbExpanded)) c = c.split(wbExpanded).join(wbPlaceholder);
        else if (wbRaw && c.includes(wbRaw)) c = c.split(wbRaw).join(wbPlaceholder);
        if (bundle?.worldbookBundle?.hasNonDeterministicEjs) {
            c = c.replace(/=== 角色绑定世界书（蓝灯 \d+ 条 \/ 绿灯 \d+ 条） ===/g, '=== 角色绑定世界书（稳定快照） ===');
        }
        c = stripAutoAvoidanceFromContent(c, avRaw, expandMacrosFn);
        return { ...m, content: c };
    });
    const normalizedMessages = normalizeSerializedMessagesForReuse(JSON.stringify(normalizedMsgs), bundle?.completionToken || '');
    parts.messages = computeMessageFingerprint(normalizedMessages);
    return parts;
}

function diffArchitectFingerprintParts(savedParts, currentParts) {
    if (!savedParts || typeof savedParts !== 'object') return ['legacy_fingerprint'];
    const keys = new Set([...Object.keys(savedParts), ...Object.keys(currentParts)]);
    const changed = [];
    for (const key of keys) {
        if (savedParts[key] !== currentParts[key]) changed.push(key);
    }
    return changed;
}

// Host worldbook loaders may not accept an AbortSignal. Bound the wait and
// detach the result on cancellation so it cannot start a late API request.
async function prepareContext(ctx, options, signal, timeoutSec) {
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    const prepTimeoutSec = timeoutSec > 0 ? timeoutSec : 120;
    let timer;
    let cancel;
    const interruption = new Promise((_, reject) => {
        cancel = () => reject(new DOMException('已取消', 'AbortError'));
        signal?.addEventListener('abort', cancel, { once: true });
        timer = setTimeout(() => reject(new Error('细纲上下文读取超时')), prepTimeoutSec * 1000);
    });
    try {
        return await Promise.race([interruption, buildArchitectContextBundle(ctx, options)]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
    }
}

export async function executeChapterArchitectRun({
    ctx,
    cfg,
    chat = null,
    type = 'normal',
    triggerSource = '',
    readerFeedbackXml = '',
    rewriteCritiqueXml = '',
    forceReroll = false,
    bundleOverlays = null,
    signal = null,
    getLiveChatId = null,
    expandMacrosFn = null,
    callApiFn = callDirectorWithRetry,
    loadWorldInfoFn = null,
    regexEngine = undefined,
    ejsApi = null,
    onPreparing = null,
    onStart = null,
    onProgress = null,
    onRetry = null,
    onSaved = null,
    onSkipped = null,
} = {}) {
    const bypassCheck = evaluateArchitectBypass({ ctx, cfg, chat, type });
    if (bypassCheck.bypass) {
        return { status: 'bypassed', reason: bypassCheck.reason, blueprint: null };
    }

    const liveChat = Array.isArray(chat) ? chat : (Array.isArray(ctx?.chat) ? ctx.chat : []);
    const { normType, beforeFloor, userTurn } = bypassCheck;
    const expectedChatKey = ctx?.chatId ?? null;
    const expectedLength = liveChat.length;
    const useContextChat = liveChat === ctx?.chat;
    const checkTurn = () => {
        const currentId = typeof getLiveChatId === 'function' ? getLiveChatId() : ctx?.chatId;
        if ((currentId ?? null) !== expectedChatKey) {
            return { status: 'discarded', reason: 'chat_changed', blueprint: null };
        }
        if (signal?.aborted) {
            onSkipped?.('已跳过单章细纲，直出正文', 'aborted');
            return { status: 'aborted', reason: 'aborted', blueprint: null };
        }
        const currentChat = useContextChat ? ctx.chat : liveChat;
        const msg = currentChat?.[userTurn.floorIndex];
        if (currentChat?.length !== expectedLength || !msg?.is_user || msg.is_system
            || String(msg.mes ?? '').trim() !== userTurn.rawText) {
            onSkipped?.('本轮输入已变化，已跳过旧细纲', 'turn_changed');
            return { status: 'skipped', reason: 'turn_changed', blueprint: null };
        }
        return null;
    };
    const invalid = checkTurn();
    if (invalid) return invalid;

    const activeSnapshot = ctx?.chatMetadata
        ? resolveActiveSnapshot({ chat: liveChat, chatMetadata: ctx.chatMetadata, beforeFloorIndex: beforeFloor, matchEditedMessages: cfg.matchEditedSnapshots === true })
        : null;
    const mvuMaxChars = Number(cfg.mvuSummaryMaxChars ?? DEFAULT_MVU_SUMMARY_MAX_CHARS);
    const regenMode = resolveArchitectRegenMode(cfg);

    // Fast path for explicit 'reuse' mode: reuse existing blueprint for this exact userTurn (incl. failed-gen 'normal' retry).
    if (!forceReroll && regenMode === 'reuse' && ctx?.chatMetadata) {
        const existingFast = resolveBlueprintForUserMessage(ctx.chatMetadata, userTurn, {});
        if (existingFast) {
            return { status: 'reused', reason: 'reuse_always', blueprint: existingFast };
        }
    }

    const profile = resolveApiProfile(cfg, cfg.architectProfileId || cfg.activeProfileId);
    const effectiveModel = String(cfg.architectModel || '').trim() || String(profile.model || '').trim();
    if (!normalizeBaseUrl(profile.apiUrl) || !effectiveModel) {
        onSkipped?.('未配置 API 或模型，已跳过单章细纲直出正文', 'unconfigured');
        return { status: 'skipped', reason: 'unconfigured', blueprint: null };
    }

    const preset = getActivePromptPreset(cfg);
    const recentSnaps = ctx?.chatMetadata
        ? resolveRecentTimelineSnapshots({ chat: liveChat, chatMetadata: ctx.chatMetadata, beforeFloorIndex: beforeFloor, limit: 5, matchEditedMessages: cfg.matchEditedSnapshots === true })
        : [];
    const consecutiveLowCount = countConsecutiveLowScoreSnapshots(recentSnaps);
    const scoreTrend = summarizeAppealScoreTrend(recentSnaps);
    const cleanRewriteCritique = String(rewriteCritiqueXml || '').trim();
    const redAlertXml = cleanRewriteCritique || extractSpoilerFreeRedAlert(activeSnapshot, {
        consecutiveLowCount,
        scoreTrend,
        wrapperTemplate: preset?.wrappers?.redAlertHeader || '',
        mode: cfg.auditFeedbackMode || 'always',
    });

    try {
        const timeoutSec = normalizeTimeoutSec(cfg.architectTimeoutSec, 240);
        onPreparing?.({ model: effectiveModel, userTurn });
        const bundle = await prepareContext(
            { ...ctx, chat: liveChat },
            {
                settings: cfg,
                activeSnapshot,
                redAlertXml,
                readerFeedbackXml,
                bookScaleHeader: preset?.wrappers?.bookScaleHeader || '',
                beforeFloorIndex: beforeFloor,
                loadWorldInfoFn,
                regexEngine,
                ejsApi,
                isInPlace: type === 'swipe' || type === 'append' || type === 'continue' || type === 'appendFinal',
            },
            signal, timeoutSec,
        );
        const changed = checkTurn();
        if (changed) return changed;
        const sourceParams = {
            chat: liveChat,
            userTurn,
            activeSnapshot,
            includeMvu: cfg.includeMvu !== false,
            mvuMaxChars,
            worldbookText: bundle.worldbookBundle?.stableText ?? bundle.worldbookBundle?.text ?? '',
            extraWorldbookNames: Array.isArray(cfg.extraWorldbookNames) ? cfg.extraWorldbookNames : [],
            cardSummary: bundle.cardSummary || '',
            personaSummary: bundle.personaSummary || '',
            readerFeedbackXml: bundle.readerFeedbackXml || '',
            targetWordLabel: bundle.targetWordRange?.label || '',
            narrativeMode: cfg.narrativeMode || 'immersive',
            activePresetId: cfg.activePresetId || preset?.id || '',
        };
        const sourceParts = computeArchitectContextParts(sourceParams);
        const sourceFingerprint = computeArchitectContextFingerprint(sourceParams);

        if (bundleOverlays && typeof bundleOverlays === 'object') {
            if (bundleOverlays.flavorProfileXml) bundle.flavorProfileXml = bundleOverlays.flavorProfileXml;
            if (bundleOverlays.loadBearingWallsXml) bundle.loadBearingWallsXml = bundleOverlays.loadBearingWallsXml;
            if (bundleOverlays.rejectedDraftsXml) bundle.rejectedDraftsXml = bundleOverlays.rejectedDraftsXml;
            if (bundleOverlays.factLedgerXml) bundle.factLedgerXml = bundleOverlays.factLedgerXml;
            if (bundleOverlays.worldEntropyXml) bundle.worldEntropyXml = bundleOverlays.worldEntropyXml;
            if (bundleOverlays.selectedSparkXml) bundle.selectedSparkXml = bundleOverlays.selectedSparkXml;
            if (bundleOverlays.volumeArcXml) bundle.volumeArcXml = bundleOverlays.volumeArcXml;
            if (bundleOverlays.blindBeatSeedXml) bundle.blindBeatSeedXml = bundleOverlays.blindBeatSeedXml;
            if (bundleOverlays.dormantRecallXml) bundle.dormantRecallXml = bundleOverlays.dormantRecallXml;
            if (bundleOverlays.clicheRadarXml) bundle.clicheRadarXml = bundleOverlays.clicheRadarXml;
            if (bundleOverlays.autoAvoidanceXml) bundle.autoAvoidanceXml = bundleOverlays.autoAvoidanceXml;
            if (bundleOverlays.trackedThreadXml) bundle.trackedThreadXml = bundleOverlays.trackedThreadXml;
            if (bundleOverlays.activeFateCardStageBXml) bundle.activeFateCardStageBXml = bundleOverlays.activeFateCardStageBXml;
            if (bundleOverlays.settledFateAnchorsXml) bundle.settledFateAnchorsXml = bundleOverlays.settledFateAnchorsXml;
            if (bundleOverlays.wbIndexRecallXml) bundle.wbIndexRecallXml = bundleOverlays.wbIndexRecallXml;
            if (bundleOverlays.wbIndexDetailXml) bundle.wbIndexDetailXml = bundleOverlays.wbIndexDetailXml;
            if (bundleOverlays.completionToken) bundle.completionToken = bundleOverlays.completionToken;
        }
        let messages = buildArchitectUserMessages(bundle, { settings: cfg, preset });
        if (typeof expandMacrosFn === 'function') {
            messages = messages.map(m => ({ ...m, content: expandMacrosFn(m.content) }));
        }
        // Include actual history, inline preset edits and macro values in adaptive reuse (with non-deterministic EJS worldbook stabilized).
        const contextFingerprintParts = buildArchitectReuseParts(sourceParts, bundle, messages, expandMacrosFn);
        const contextFingerprint = `${sourceFingerprint}|${contextFingerprintParts.messages}`;

        let adaptiveMissReasons = [];
        // Adaptive snapshot check: reuse for this exact userTurn (incl. failed-gen 'normal' retry) ONLY when ALL context elements match.
        if (!forceReroll && regenMode === 'adaptive' && ctx?.chatMetadata) {
            const existingAny = resolveBlueprintForUserMessage(ctx.chatMetadata, userTurn, {});
            if (existingAny) {
                if (existingAny.contextFingerprint && existingAny.contextFingerprint === contextFingerprint) {
                    return { status: 'reused', reason: 'reuse_adaptive_match', blueprint: existingAny };
                }
                adaptiveMissReasons = diffArchitectFingerprintParts(existingAny.contextFingerprintParts, contextFingerprintParts);
                if (adaptiveMissReasons.length === 0) adaptiveMissReasons = ['fingerprint_mismatch'];
            } else {
                adaptiveMissReasons = ['no_existing_blueprint'];
            }
        }

        onStart?.({ model: effectiveModel, userTurn, bundle });

        const archEffort = String(cfg.architectReasoningEffort || 'inherit').trim().toLowerCase();
        const architectApiCfg = {
            ...profile,
            model: effectiveModel,
            responseFormat: cfg.responseFormat || 'xml',
            reasoningEffort: ['off', 'low', 'medium', 'high', 'xhigh'].includes(archEffort) ? archEffort : (profile.reasoningEffort || 'off'),
            stream: cfg.stream !== false,
            maxTokens: Math.max(1024, Math.min(65536, Math.floor(Number(cfg.architectMaxTokens) || 32000))),
            timeoutSec,
            autoRetryCount: Math.max(0, Math.min(2, Math.floor(Number(cfg.architectRetryCount) || 0))),
            temperature: Number.isFinite(Number(cfg.architectTemperature)) ? Number(cfg.architectTemperature) : 0.75,
            circuitBreaker: cfg.circuitBreaker,
            compatAcuMark: cfg.compatAcuMark !== false,
            useIsolatedWorker: Boolean(cfg.useIsolatedWorker),
        };

        const effectiveBpRange = resolveEffectiveBlueprintRange(bundle.targetWordRange, cfg);
        const validationRules = {
            lenient: Boolean(cfg.lenientParsing),
            blockPanelStats: Boolean(cfg.blockPanelStats),
            blockOffscreenWords: Boolean(cfg.blockOffscreenWords),
            blockBareProtag: Boolean(cfg.blockBareProtag),
            targetWordRange: bundle.targetWordRange || null,
            blueprintIdealMinChars: Number(cfg.blueprintIdealMinChars) || 400,
            blueprintIdealMaxChars: Number(cfg.blueprintIdealMaxChars) || 1400,
            blueprintHardMaxChars: Number(cfg.blueprintHardMaxChars) > 0
                ? Number(cfg.blueprintHardMaxChars)
                : Math.max(1900, Math.round((Number(effectiveBpRange.max) || 1350) * 1.65)),
        };

        const res = await callApiFn(architectApiCfg, messages, {
            validateAndParse: (content, reasoning, meta) => parseArchitectResponse(content, {
                reasoningText: reasoning,
                rules: validationRules,
                finishReason: meta?.finishReason || '',
                maxTokens: meta?.maxTokens ?? architectApiCfg.maxTokens,
                responseFormat: cfg.responseFormat,
            }),
            onBuildRetryMessages: (baseMsgs, err, attempt) => appendArchitectRetryFeedback(baseMsgs, err?.issues || [err?.message], attempt, cfg.responseFormat),
            signal,
            getRequestHeaders: ctx?.getRequestHeaders,
            onProgress,
            onRetry,
        });

        const stale = checkTurn();
        if (stale) return stale;

        const warnings = Array.isArray(res.parsed.warnings) ? res.parsed.warnings : [];
        const saved = saveBlueprint(ctx.chatMetadata, {
            userFloorIndex: userTurn.floorIndex,
            userFingerprint: userTurn.fingerprint,
            contextFingerprint,
            contextFingerprintParts,
            blueprintText: res.parsed.blueprintText,
            reasoningText: res.parsed.reasoningText,
            model: effectiveModel,
            latencyMs: res.latencyMs,
            attempts: res.attempts,
            triggerSource,
            contextStats: bundle.stats || null,
            targetWordLabel: bundle.targetWordRange?.label || '',
            sectionsPresent: res.parsed.sectionsPresent,
            sectionsTotal: res.parsed.sectionsTotal,
            warnings,
            manualEdited: false,
        });
        await onSaved?.(saved, res, bundle);
        return { status: 'saved', reason: '', blueprint: saved, attempts: res.attempts, latencyMs: res.latencyMs, adaptiveMissReasons, warnings };
    } catch (err) {
        const stale = checkTurn();
        if (stale) return stale;
        const msg = String(err?.message || err || '');
        const isAbort = Boolean(signal?.aborted || err?.name === 'AbortError' || msg.includes('已取消'));
        if (isAbort) {
            onSkipped?.('已跳过单章细纲，直出正文', 'aborted');
            return { status: 'aborted', reason: 'aborted', blueprint: null };
        }
        const reason = err?.isRefusal ? 'refusal' : err?.isValidationError ? 'validation_failed' : 'api_error';
        onSkipped?.(`单章细纲未通过校验或请求失败，已自动跳过并直出正文（${msg.slice(0, 140)}）`, reason, {
            finishReason: String(err?.finishReason || ''),
            rawChars: Number.isFinite(Number(err?.rawChars)) ? Number(err.rawChars) : null,
            reasoningChars: Number.isFinite(Number(err?.reasoningChars)) ? Number(err.reasoningChars) : null,
            issues: Array.isArray(err?.issues) && err.issues.length > 0 ? err.issues.map(String) : [msg],
            rawPreview: String(err?.rawPreview || ''),
            model: effectiveModel,
        });
        return { status: 'skipped', reason, error: msg, blueprint: null };
    }
}
