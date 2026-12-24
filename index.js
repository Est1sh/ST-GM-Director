/**
 * ST-GM-Director (Public v1.0.0) — Editorial Studio GM Director Extension for SillyTavern.
 *
 * Features:
 * - Zero SillyTavern core modifications (official `generate_interceptor` + `CHAT_COMPLETION_SETTINGS_READY` fallback)
 * - Isolated namespace (`st_gm_director_public` / `stGmDirectorPublicInterceptor`)
 * - Stage A post-turn macro dramaturgy & dual-track scoring (Hero SVG gauge + 8-turn trend chart)
 * - Stage B toggleable pre-send single-chapter blueprint architect with Fail-Open protection
 * - Low-weight Reader Feedback Board ("读者便签") with standalone draggable sticky window
 * - Tavern-preset-style modular prompt editor (full CRUD, toggle, reorder, import/export JSON, contract checker)
 * - Universal OpenAI-compatible multi-profile API client & 4 injection positions (`in_chat` default depth=1)
 * - Safe config export (strips API keys by default) & dual theme (Obsidian Ivory / Warm Paper)
 */

import { getContext } from '../../../extensions.js';
import { edition } from './src/edition.js';
import { extension_prompt_types, extension_prompt_roles } from '../../../../script.js';
import {
    APP_VERSION,
    ensureChatStore,
    SETTINGS_KEY,
    EXTENSION_PROMPT_KEY,
    READER_MAIN_PROMPT_KEY,
    VERDICTS,
    computeMessageFingerprint,
    saveSnapshot,
    resolveActiveSnapshot,
    resolveRecentTimelineSnapshots,
    countConsecutiveLowScoreSnapshots,
    summarizeAppealScoreTrend,
    findLatestAssistantFloor,
    shouldRunDirectorUpdate,
    deleteSnapshotsFromFloor,
    pruneOrphanedSnapshots,
    clearAllSnapshots,
    listSnapshots,
    saveBlueprint,
    resolveBlueprintForUserMessage,
    listBlueprints,
    deleteBlueprintsFromFloor,
    clearAllBlueprints,
    buildDirectorSlotParts,
    normalizeSwipeId,
} from './src/state-store.js';
import {
    normalizeReaderNote,
    getChatReaderNote,
    saveChatReaderNote,
    clearChatReaderNote,
    getEffectiveReaderNote,
    formatReaderFeedbackBlock,
    consumeTurnReaderNoteIfNeeded,
} from './src/reader-notes.js';
import {
    ensurePromptPresetState,
    getActivePromptPreset,
    assemblePresetSystemPrompt,
    checkPresetContract,
    exportPresetJson,
    importPresetJson,
    resetBuiltinPresetById,
    clonePresetAsCustom,
    getEditablePresetSlot,
    DEFAULT_WRAPPERS,
} from './src/prompt-presets.js';
import {
    buildDirectorContextBundle,
    computeCumulativeBookTelemetry,
    findTurnUserMessageBefore,
    loadStRegexEngine,
    DEFAULT_MVU_SUMMARY_MAX_CHARS,
    DEFAULT_OPENING_PHASE_CHARS,
    DEFAULT_THINKING_TAGS,
    DEFAULT_PROSE_TAG,
    DEFAULT_SKIP_BLOCK_TAGS,
    DEFAULT_CHORE_REGEX,
    DEFAULT_MONEY_REGEX,
    DEFAULT_BYSTANDER_REGEX,
} from './src/context-builder.js';
import {
    buildDirectorUserMessages,
    parseAndValidateDirectorResponse,
    appendValidationRetryFeedback,
    inspectDirectorHealth,
} from './src/director-prompt.js';
import {
    createDefaultApiProfile,
    resolveApiProfile,
    callDirectorWithRetry,
    fetchDirectorModels,
    testDirectorConnection,
    normalizeBaseUrl,
    listActiveTransportGuardTags,
} from './src/director-api.js';
import {
    DEFAULT_TRANSPORT_GUARDS,
    GUARD_PRESETS,
    GUARD_HELP_TEXT,
    normalizeTransportGuards,
    detectGuardPreset,
    describeGuardState,
} from './src/transport-guards.js';
import { createRuntimeLogStore, buildParseFailureHint } from './src/runtime-log.js';
import {
    executeChapterArchitectRun,
    shouldTriggerArchitectInSettingsReady,
} from './src/architect-runner.js';
import { inspectBlueprintHealth } from './src/architect-prompt.js';
import {
    checkRemoteUpdate,
    detectExtensionFolderName,
    triggerExtensionUpdate,
} from './src/update-checker.js';
import { createOnboardingTour } from './src/onboarding-tour.js';

const RUNTIME_SYM = Symbol.for(edition.runtime);
const UI = edition.ui;

const DEFAULT_SETTINGS = Object.freeze({
    settingsVersion: 1,
    matchEditedSnapshots: false,
    enableMultiPov: true,
    ignorePanelAndSkillMarkup: false,
    stopBlueprintAtFormalCombat: false,
    responseFormat: 'xml',
    enabled: true,
    autoRunAfterTurn: true,
    directorUpdateInterval: 1,
    skipFirstMessage: true,
    theme: 'dark', // dark | light
    showFloatingOrb: true,
    orbPos: null,
    stickyOpen: false,
    stickyPos: null,

    // Multi-profile OpenAI-compatible API settings
    apiProfiles: [createDefaultApiProfile()],
    activeProfileId: 'default',
    architectProfileId: '', // empty = inherit activeProfileId
    architectModel: '', // empty = inherit profile model
    temperature: 0.7,
    maxTokens: 32000,
    timeoutSec: 360,
    stream: true,
    autoRetryCount: 2,
    historyTurns: 10,

    // Injection settings (universal native ST default)
    injectPosition: 'in_chat', // in_chat | in_prompt | before_prompt | preset_slot
    injectDepth: 1,
    injectRole: 'system', // system | user
    auditFeedbackMode: 'always', // auto | always | never
    narrativeMode: 'immersive', // immersive | autopilot
    presetSlotToken: '[[GM_DIRECTOR_SLOT]]',
    tailPrefillRegex: '',

    // Reader feedback board (low-weight)
    globalReaderNote: { enabled: false, scope: 'persistent', weight: 'low', content: '', updatedAt: 0 },
    readerNoteToStageA: true,
    readerNoteToStageB: true,
    readerNoteToMain: false,

    // User-configurable context & parsing rules (zero private defaults)
    applyStRegex: true,
    wiRenderEjs: true,
    skipMvuUpdateEntries: true,
    includeCard: true,
    includePersona: true,
    includeMvu: true,
    mvuSummaryMaxChars: DEFAULT_MVU_SUMMARY_MAX_CHARS,
    includeCharacterWorldbook: true,
    extraWorldbookNames: [],
    worldInfoBudgetChars: 0,
    targetMinWords: 0,
    targetMaxWords: 0,
    targetWordMacro: '',
    proseTag: DEFAULT_PROSE_TAG,
    thinkingTags: DEFAULT_THINKING_TAGS,
    skipBlockTags: DEFAULT_SKIP_BLOCK_TAGS,

    // Optional validation & telemetry toggles
    lenientParsing: false,
    blockPanelStats: false,
    blockOffscreenWords: false,
    blockBareProtag: false,
    openingPhaseMaxChars: DEFAULT_OPENING_PHASE_CHARS,
    blueprintIdealMinChars: 400,
    blueprintIdealMaxChars: 1400,
    blueprintHardMaxChars: 4000,
    enableProseTelemetry: false,
    telemetryChoreRegex: DEFAULT_CHORE_REGEX,
    telemetryMoneyRegex: DEFAULT_MONEY_REGEX,
    telemetryBystanderRegex: DEFAULT_BYSTANDER_REGEX,

    // Stage B pre-send architect
    chapterArchitectEnabled: false,
    architectReasoningEffort: 'inherit', // inherit | off | low | medium | high
    architectMaxTokens: 32000,
    architectTimeoutSec: 240,
    architectRetryCount: 1,
    architectTemperature: 0.75,
    architectRegenMode: 'adaptive', // adaptive | always | reuse
    architectReuseOnRegenerate: false, // legacy compatibility field
    architectSkipInCombat: false,
    combatStartRegex: '',
    combatEndRegex: '',
    oocVariableName: '',

    // Modular prompt presets
    promptPresets: [],
    activePresetId: 'full_serialized',

    // Optional transport compatibility guards (all default OFF)
    transportGuards: { ...DEFAULT_TRANSPORT_GUARDS },
    ignoredUpdateVersion: '',
    onboardingTourDone: false,
    ...edition.defaults,
});

const VERDICT_LABELS = {
    [VERDICTS.KEEP_EVOLVE]: '常规演进',
    [VERDICTS.PARTIAL_REWORK]: '局部重修',
    [VERDICTS.FULL_REBUILD]: '整盘重构',
};

let installed = false;
let runningAbort = null;
let architectAbort = null;
let generationCycleSeq = 0;
let architectHandledCycleSeq = 0;
// Only the runner can authorize a blueprint for the current generation.
let approvedBlueprint = null;
let lastProgressRenderAt = 0;
let activeGenType = '';
let pendingTurnNoteToConsume = null;
let activeChatNoteTask = null;
let activeStickyNoteTask = null;
let activeGlobalNoteTask = null;
let resizeClampBound = false;
let onboardingTour = null;
let tourAutoShownThisSession = false;
let tourAutoTimer = null;

function hasConfiguredDirectorApi(ctx = getContext(), cfg = getSettings()) {
    const effective = requestSettings(ctx, cfg);
    const prof = resolveApiProfile(effective, effective.activeProfileId);
    return Boolean(normalizeBaseUrl(prof.apiUrl) && String(prof.model || '').trim());
}

function applyFullSerializedStarter() {
    const s = getSettings();
    s.enabled = true;
    s.autoRunAfterTurn = true;
    s.chapterArchitectEnabled = true;
    s.architectRegenMode = 'adaptive';
    s.architectReuseOnRegenerate = true;
    saveSettings();
    applyExtensionPrompt(null);
    renderOverviewAndOrb();
    const hasWords = Number(s.targetMinWords) > 0 || Number(s.targetMaxWords) > 0 || Boolean(String(s.targetWordMacro || '').trim());
    showTopToast(
        'ready',
        '已切至：完整追更档',
        hasWords ? '已开启单章细纲 + 智能复用。首次安装后请按 Ctrl + F5 完整刷新酒馆。' : '已开启单章细纲 + 智能复用，请在总览填入目标正文字数（并确保首次安装后按 Ctrl + F5 刷新）。',
        { autoHideMs: 4200 },
    );
}

function ensureOnboardingTour() {
    if (onboardingTour) return onboardingTour;
    onboardingTour = createOnboardingTour({
        prefix: UI,
        getRoot: () => modalRootEl,
        setActiveTab,
        getState: () => {
            const s = getSettings();
            return {
                chapterArchitectEnabled: Boolean(s.chapterArchitectEnabled),
                hasTargetWords: Number(s.targetMinWords) > 0 || Number(s.targetMaxWords) > 0 || Boolean(String(s.targetWordMacro || '').trim()),
            };
        },
        onApplyFullPreset: applyFullSerializedStarter,
        onComplete: () => {
            const s = getSettings();
            s.onboardingTourDone = true;
            saveSettings();
            showTopToast('ready', '新手导览已完成', '随时可在「新手教程」点击「重放气泡导览」。', { autoHideMs: 2600 });
        },
        onSkip: () => {
            const s = getSettings();
            s.onboardingTourDone = true;
            saveSettings();
        },
    });
    return onboardingTour;
}

function armPendingTurnNote(readerInfo, ctx = getContext()) {
    if (!readerInfo?.xml || readerInfo.scope !== 'turn') return null;
    const eff = getEffectiveReaderNote({ chatMetadata: ctx?.chatMetadata, settings: getSettings() });
    if (!eff.enabled || eff.scope !== 'turn') return null;
    const token = {
        source: eff.source,
        chatId: ctx?.chatId ?? null,
        updatedAt: eff.updatedAt,
        content: eff.content,
    };
    pendingTurnNoteToConsume = token;
    return token;
}

function consumeTurnNoteToken(token, ctx = getContext(), cfg = getSettings()) {
    if (!token) return false;
    if (token.source === 'chat' && (ctx?.chatId ?? null) !== token.chatId) return false;
    const cur = token.source === 'chat'
        ? getChatReaderNote(ctx?.chatMetadata)
        : normalizeReaderNote(cfg?.globalReaderNote);
    if (!cur.enabled || cur.scope !== 'turn') return false;
    if (cur.updatedAt !== token.updatedAt || cur.content !== token.content) return false;
    return Boolean(consumeTurnReaderNoteIfNeeded({ chatMetadata: ctx?.chatMetadata, settings: cfg, source: token.source })?.consumed);
}

function isDockedPanel(el) {
    return el !== orbWrapEl && (window.innerWidth <= 640 || window.innerHeight <= 480);
}

function clampFloatingEl(el) {
    if (!el || el.classList.contains('is-hidden') || isDockedPanel(el) || !el.style.left || el.style.left === 'auto') return;
    const rect = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(window.innerWidth - rect.width - 8, rect.left))}px`;
    el.style.top = `${Math.max(8, Math.min(window.innerHeight - rect.height - 8, rect.top))}px`;
}

function clampFloatingElementsOnResize() {
    clampFloatingEl(orbWrapEl);
    clampFloatingEl(stickyEl);
    clampFloatingEl(logWinEl);
}

const initialRuntime = {
    phase: 'idle',
    statusText: '待机中',
    lastError: '',
    lastFailure: null,
    lastLatencyMs: 0,
    lastAttempts: 0,
    streamProgress: '',
    lastContextStats: null,
};
let runtimeState = { ...initialRuntime };
const initialArchitect = {
    phase: 'idle',
    statusText: '未开启',
    lastChars: 0,
    lastLatencyMs: 0,
    lastAttempts: 0,
    lastTriggerSource: '',
    lastBypassReason: '',
    lastContextStats: null,
    lastError: '',
    streamProgress: '',
};

let architectRuntime = { ...initialArchitect };
let spoilerUnlocked = false;
let modalOpen = false;
let activeTab = 'overview'; // overview | guide | notes | presets | settings | spoiler
let presetGroup = 'stageA'; // stageA | stageB | wrappers
let selectedModuleId = '';
let selectedSnapshotKey = '';
let selectedBlueprintKey = '';
let cachedModels = [];
let lastApiTestOk = false;
const draggableAbortControllers = new Map();

function createDebouncedTask(fn, delayMs = 350) {
    let timer = null;
    let lastArgs = null;
    const cancel = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        lastArgs = null;
    };
    const run = (...args) => {
        lastArgs = args;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            const pending = lastArgs;
            lastArgs = null;
            if (pending) fn(...pending);
        }, delayMs);
    };
    const flush = () => {
        if (!timer) return;
        clearTimeout(timer);
        timer = null;
        const pending = lastArgs;
        lastArgs = null;
        if (pending) fn(...pending);
    };
    return { run, flush, cancel };
}

function redactSecretString(value) {
    return String(value || '')
        .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
        .replace(/\bsk-[A-Za-z0-9_\-]{8,}\b/g, 'sk-[REDACTED]')
        .slice(0, 220);
}

function extractHostOnly(rawUrl) {
    const clean = normalizeBaseUrl(rawUrl || '');
    if (!clean) return '';
    try {
        const u = new URL(clean);
        return `${u.protocol}//${u.host}`;
    } catch {
        return '[custom-url]';
    }
}

function buildSanitizedDiagnosticReport(ctx = getContext(), cfg = getSettings()) {
    const prof = resolveApiProfile(cfg, cfg.activeProfileId);
    const archProf = cfg.architectProfileId ? resolveApiProfile(cfg, cfg.architectProfileId) : prof;
    const preset = getActivePromptPreset(cfg);
    const contract = checkPresetContract(preset);
    const snaps = ctx?.chatMetadata ? listSnapshots(ctx.chatMetadata) : [];
    const bps = ctx?.chatMetadata ? listBlueprints(ctx.chatMetadata) : [];
    const effNote = getEffectiveReaderNote({ chatMetadata: ctx?.chatMetadata, settings: cfg });

    const report = {
        format: 'st-gm-director-diagnostics',
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        privacyNote: '不含任何 API Key、自定义请求头密钥、正文、导演笔记、细纲或读者留言原文。',
        switches: {
            enabled: Boolean(cfg.enabled),
            autoRunAfterTurn: Boolean(cfg.autoRunAfterTurn),
            directorUpdateInterval: normalizeDirectorUpdateInterval(cfg.directorUpdateInterval),
            chapterArchitectEnabled: Boolean(cfg.chapterArchitectEnabled),
            skipFirstMessage: Boolean(cfg.skipFirstMessage),
            stream: Boolean(cfg.stream),
            lenientParsing: Boolean(cfg.lenientParsing),
            enableProseTelemetry: Boolean(cfg.enableProseTelemetry),
            enableMultiPov: cfg.enableMultiPov !== false,
        ignorePanelAndSkillMarkup: cfg.ignorePanelAndSkillMarkup === true,
        stopBlueprintAtFormalCombat: cfg.stopBlueprintAtFormalCombat === true,
        },
        injection: {
            position: cfg.injectPosition,
            depth: cfg.injectDepth,
            role: cfg.injectRole,
            auditFeedbackMode: cfg.auditFeedbackMode || 'always',
            historyTurns: cfg.historyTurns,
            targetMinWords: cfg.targetMinWords,
            targetMaxWords: cfg.targetMaxWords,
            hasCustomWordMacro: Boolean(String(cfg.targetWordMacro || '').trim()),
            hasProseTag: Boolean(String(cfg.proseTag || '').trim()),
        },
        preset: {
            id: preset?.id || '',
            name: preset?.name || '',
            builtin: Boolean(preset?.builtin),
            stageAModules: Array.isArray(preset?.stageA) ? preset.stageA.filter(m => m?.enabled !== false).length : 0,
            stageBModules: Array.isArray(preset?.stageB) ? preset.stageB.filter(m => m?.enabled !== false).length : 0,
            stageAChars: contract.stageAChars,
            stageBChars: contract.stageBChars,
            stageAContractOk: contract.stageAOk,
            stageBContractOk: contract.stageBOk,
        },
        api: {
            profileCount: Array.isArray(cfg.apiProfiles) ? cfg.apiProfiles.length : 0,
            stageA: {
                transport: prof.transport || 'proxy',
                host: extractHostOnly(prof.apiUrl),
                hasApiKey: Boolean(String(prof.apiKey || '').trim()),
                model: String(prof.model || '').trim(),
                reasoningEffort: prof.reasoningEffort || 'off',
                hasExtraHeaders: Boolean(String(prof.extraHeadersJson || '').trim()),
                hasExtraBody: Boolean(String(prof.extraBodyJson || '').trim()),
            },
            stageB: {
                inheritsStageA: !cfg.architectProfileId,
                transport: archProf.transport || 'proxy',
                model: String(cfg.architectModel || archProf.model || '').trim(),
            },
        },
        readerNote: {
            effectiveEnabled: Boolean(effNote.enabled && effNote.content.trim()),
            effectiveSource: effNote.source || 'none',
            effectiveScope: effNote.scope || 'turn',
            effectiveWeight: effNote.weight || 'low',
            contentChars: effNote.content.trim().length,
            toStageA: Boolean(cfg.readerNoteToStageA),
            toStageB: Boolean(cfg.readerNoteToStageB),
            toMain: Boolean(cfg.readerNoteToMain),
        },
        transportGuards: normalizeTransportGuards(cfg.transportGuards),
        recentLogSummary: runtimeLog.summarizeRecent({ limit: 15 }),
        runtime: {
            chatSnapshotCount: snaps.length,
            chatBlueprintCount: bps.length,
            latestScore: snaps[0]?.appealScore ?? null,
            latestVerdict: snaps[0]?.verdict ?? null,
            stageAPhase: runtimeState.phase,
            stageALatencyMs: runtimeState.lastLatencyMs,
            stageAAttempts: runtimeState.lastAttempts,
            stageALastError: redactSecretString(runtimeState.lastError),
            stageALastFailureMeta: runtimeState.lastFailure ? {
                at: runtimeState.lastFailure.at,
                finishReason: runtimeState.lastFailure.finishReason,
                rawChars: runtimeState.lastFailure.rawChars,
                reasoningChars: runtimeState.lastFailure.reasoningChars,
                issues: (runtimeState.lastFailure.issues || []).map(i => redactSecretString(i)),
            } : null,
            stageBPhase: architectRuntime.phase,
            stageBTrigger: architectRuntime.lastTriggerSource,
            stageBBypassReason: architectRuntime.lastBypassReason,
            stageBLastError: redactSecretString(architectRuntime.lastError),
        },
    };
    return JSON.stringify(report, null, 2);
}

let modalRootEl = null;
let orbWrapEl = null;
let stickyEl = null;
let logWinEl = null;
let logWinOpen = false;
let logErrorsOnly = false;
let toastEl = null;
let toastHideTimer = null;
let toastActionHandler = null;
const runtimeLog = createRuntimeLogStore({ maxEntries: 60 });

function getSettings() {
    const ctx = getContext();
    if (!ctx) {
        const copy = structuredClone(DEFAULT_SETTINGS);
        ensurePromptPresetState(copy);
        return copy;
    }
    if (!ctx.extensionSettings[SETTINGS_KEY] || typeof ctx.extensionSettings[SETTINGS_KEY] !== 'object') {
        ctx.extensionSettings[SETTINGS_KEY] = structuredClone(DEFAULT_SETTINGS);
    }
    const cfg = ctx.extensionSettings[SETTINGS_KEY];
    edition.migrate?.(cfg);
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
        if (cfg[k] === undefined) cfg[k] = structuredClone(v);
    }
    cfg.directorUpdateInterval = normalizeDirectorUpdateInterval(cfg.directorUpdateInterval);
    cfg.responseFormat = ['xml', 'json', 'json_object'].includes(cfg.responseFormat) ? cfg.responseFormat : 'xml';
    if (!Array.isArray(cfg.apiProfiles) || cfg.apiProfiles.length === 0) {
        cfg.apiProfiles = [createDefaultApiProfile()];
        cfg.activeProfileId = cfg.apiProfiles[0].id;
    }
    cfg.transportGuards = normalizeTransportGuards(cfg.transportGuards);
    ensurePromptPresetState(cfg);
    return cfg;
}

function saveSettings() {
    const ctx = getContext();
    ctx?.saveSettingsDebounced?.();
}

function requestSettings(ctx, cfg = getSettings()) {
    return edition.requestSettings?.(ctx, cfg) ?? cfg;
}

async function saveChatMeta() {
    const ctx = getContext();
    if (typeof ctx?.saveMetadata === 'function') {
        try { await ctx.saveMetadata(); } catch (err) { console.warn('[ST-GM-Director] saveMetadata failed:', err); }
    }
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function getValidationRules(cfg) {
    return {
        lenient: Boolean(cfg.lenientParsing),
        blockPanelStats: Boolean(cfg.blockPanelStats),
        blockOffscreenWords: Boolean(cfg.blockOffscreenWords),
        blockBareProtag: Boolean(cfg.blockBareProtag),
        blueprintIdealMinChars: Number(cfg.blueprintIdealMinChars) || 400,
        blueprintIdealMaxChars: Number(cfg.blueprintIdealMaxChars) || 1500,
        blueprintHardMaxChars: Number(cfg.blueprintHardMaxChars) || 4000,
    };
}

function getInjectPositionType(cfg) {
    if (cfg.injectPosition === 'before_prompt') return extension_prompt_types.BEFORE_PROMPT;
    if (cfg.injectPosition === 'in_prompt') return extension_prompt_types.IN_PROMPT;
    return extension_prompt_types.IN_CHAT;
}

function getInjectRoleType(cfg) {
    return cfg.injectRole === 'user' ? extension_prompt_roles.USER : extension_prompt_roles.SYSTEM;
}

function expandLiveMacros(text, ctx = null) {
    let out = String(text ?? '');
    if (!out) return out;
    const c = ctx || getContext();
    if (typeof c?.substituteParams === 'function') {
        try { out = c.substituteParams(out); } catch { /* ignore */ }
    }
    const userName = String(c?.name1 || '').trim();
    if (userName && out.includes('{{user}}')) out = out.split('{{user}}').join(userName);
    return out;
}

function buildReaderNoteXmlForTarget(target = 'stageA') {
    const ctx = getContext();
    const cfg = getSettings();
    if (target === 'stageA' && cfg.readerNoteToStageA === false) return { xml: '', source: 'none', scope: 'turn', weight: 'low' };
    if (target === 'stageB' && cfg.readerNoteToStageB === false) return { xml: '', source: 'none', scope: 'turn', weight: 'low' };
    if (target === 'main' && cfg.readerNoteToMain !== true) return { xml: '', source: 'none', scope: 'turn', weight: 'low' };

    const eff = getEffectiveReaderNote({ chatMetadata: ctx?.chatMetadata, settings: cfg });
    if (!eff.enabled || !eff.content.trim()) return { xml: '', source: 'none', scope: eff.scope, weight: eff.weight };
    const preset = getActivePromptPreset(cfg);
    return {
        xml: formatReaderFeedbackBlock(eff, {
            wrapperHeader: preset?.wrappers?.readerNoteHeader || '',
            editorWrapperHeader: preset?.wrappers?.editorNoteHeader || '',
        }),
        source: eff.source,
        scope: eff.scope,
        weight: eff.weight,
    };
}

function buildLiveSlotPayload(beforeFloorIndex = null, genType = '') {
    const ctx = getContext();
    const cfg = getSettings();
    if (!ctx || !cfg.enabled) {
        return { snap: null, blueprint: null, bookTelemetry: null, consecutiveLowCount: 0, scoreTrend: null, combined: '' };
    }
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const t = String(genType || '').toLowerCase();
    beforeFloorIndex ??= edition.activeFloor?.(cfg);
    const effectiveBefore = Number.isInteger(beforeFloorIndex)
        ? beforeFloorIndex
        : ((t === 'swipe' || t === 'regenerate') && chat.length > 0 && !chat[chat.length - 1]?.is_user ? chat.length - 1 : null);

    const preset = getActivePromptPreset(cfg);
    const snap = ctx.chatMetadata ? resolveActiveSnapshot({ chat, chatMetadata: ctx.chatMetadata, beforeFloorIndex: effectiveBefore, matchEditedMessages: cfg.matchEditedSnapshots === true }) : null;
    const recent = ctx.chatMetadata ? resolveRecentTimelineSnapshots({ chat, chatMetadata: ctx.chatMetadata, beforeFloorIndex: effectiveBefore, limit: 8, matchEditedMessages: cfg.matchEditedSnapshots === true }) : [];
    const consecutiveLowCount = countConsecutiveLowScoreSnapshots(recent);
    const scoreTrend = summarizeAppealScoreTrend(recent);
    const bookTelemetry = computeCumulativeBookTelemetry(chat, {
        beforeFloorIndex: effectiveBefore,
        skipFirstMessage: cfg.skipFirstMessage !== false,
        settings: cfg,
        bookScaleHeader: preset?.wrappers?.bookScaleHeader || '',
        applyStRegex: cfg.applyStRegex !== false,
    });

    const userTurn = findTurnUserMessageBefore(chat, effectiveBefore, { applyStRegex: cfg.applyStRegex !== false, settings: cfg });
    let blueprint = null;
    if (cfg.chapterArchitectEnabled && ctx.chatMetadata && userTurn && approvedBlueprint
        && (!t || t === 'normal' || t === 'regenerate' || t === 'swipe')) {
        const candidate = resolveBlueprintForUserMessage(ctx.chatMetadata, userTurn);
        if (candidate === approvedBlueprint) blueprint = candidate;
    }

    const parts = buildDirectorSlotParts(snap, bookTelemetry, {
        consecutiveLowCount,
        scoreTrend,
        blueprint,
        wrappers: preset?.wrappers || {},
        auditFeedbackMode: cfg.auditFeedbackMode || 'always',
    });
    return {
        snap,
        blueprint,
        bookTelemetry,
        consecutiveLowCount,
        scoreTrend,
        ...parts,
        combined: expandLiveMacros(parts.combined, ctx),
    };
}

function applyExtensionPrompt(beforeFloorIndex = null, genType = '') {
    const ctx = getContext();
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return null;
    const cfg = getSettings();
    const built = buildLiveSlotPayload(beforeFloorIndex, genType);

    if (!cfg.enabled || cfg.injectPosition === 'preset_slot') {
        ctx.setExtensionPrompt(EXTENSION_PROMPT_KEY, '', extension_prompt_types.IN_CHAT, 1, false, extension_prompt_roles.SYSTEM);
    } else {
        const depth = Math.max(0, Math.min(20, Math.floor(Number(cfg.injectDepth) ?? 1)));
        ctx.setExtensionPrompt(
            EXTENSION_PROMPT_KEY,
            built.combined || '',
            getInjectPositionType(cfg),
            depth,
            false,
            getInjectRoleType(cfg),
        );
    }

    const readerMain = buildReaderNoteXmlForTarget('main');
    if (cfg.enabled && readerMain.xml) {
        ctx.setExtensionPrompt(
            READER_MAIN_PROMPT_KEY,
            expandLiveMacros(readerMain.xml, ctx),
            extension_prompt_types.IN_CHAT,
            0,
            false,
            extension_prompt_roles.USER,
        );
    } else {
        ctx.setExtensionPrompt(READER_MAIN_PROMPT_KEY, '', extension_prompt_types.IN_CHAT, 0, false, extension_prompt_roles.USER);
    }
    return built.snap;
}

function afterLastUser(messages, tailPattern) {
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i]?.role === 'user') return i + 1;
    }
    // For system-only templates keep a configured prefill and any assistant tail together.
    let tail;
    if (tailPattern) {
        try { tail = new RegExp(tailPattern, 'i'); } catch { /* use role boundaries */ }
    }
    let end = messages.length;
    while (end > 0) {
        const message = messages[end - 1];
        const content = Array.isArray(message?.content)
            ? message.content.filter(part => part?.type === 'text').map(part => part.text).join(String.fromCharCode(10))
            : String(message?.content || '');
        if (message?.role !== 'assistant' && !(message?.role === 'system' && tail?.test(content))) break;
        end--;
    }
    return end;
}

function injectPresetSlotIntoPayload(generateData) {
    if (!generateData || !Array.isArray(generateData.messages)) return { replaced: false, fallbackUsed: false, skipped: true };
    if (generateData.dry_run || generateData.dryRun) return { replaced: false, fallbackUsed: false, skipped: true };
    const genType = String(generateData.type || activeGenType || '').toLowerCase();
    if (genType === 'quiet' || genType === 'impersonate') return { replaced: false, fallbackUsed: false, skipped: true };

    const cfg = getSettings();
    const slotToken = String(cfg.presetSlotToken || '').trim();
    const usePresetSlot = cfg.enabled && cfg.injectPosition === 'preset_slot';
    const built = usePresetSlot ? buildLiveSlotPayload(null, genType) : { combined: '' };
    const payloadText = usePresetSlot ? (built.combined || '') : '';

    let replaced = false;
    let alreadyInjected = false;
    const inspectAndReplace = text => {
        if (text.includes('<gm_director source="external_director"') || text.includes('<chapter_blueprint source="chapter_architect"')) {
            alreadyInjected = true;
        }
        if (!slotToken || !text.includes(slotToken)) return text;
        const [prefix, ...rest] = text.split(slotToken);
        const insertion = replaced || alreadyInjected ? '' : payloadText;
        replaced = true;
        return prefix + insertion + rest.join('');
    };

    for (const msg of generateData.messages) {
        if (typeof msg?.content === 'string') {
            msg.content = inspectAndReplace(msg.content);
        } else if (Array.isArray(msg?.content)) {
            for (const part of msg.content) {
                if (part && part.type === 'text' && typeof part.text === 'string') {
                    part.text = inspectAndReplace(part.text);
                }
            }
        }
    }

    let fallbackUsed = false;
    if (!replaced && !alreadyInjected && usePresetSlot && payloadText) {
        const insertAt = afterLastUser(generateData.messages, cfg.tailPrefillRegex);
        generateData.messages.splice(insertAt, 0, {
            role: cfg.injectRole === 'user' ? 'user' : 'system',
            content: payloadText,
        });
        fallbackUsed = true;
    }
    return { replaced, fallbackUsed, skipped: false };
}

function hideTopToast() {
    if (toastHideTimer) { clearTimeout(toastHideTimer); toastHideTimer = null; }
    toastActionHandler = null;
    toastEl?.classList.remove('is-visible');
}

function showTopToast(phase, title, sub = '', { autoHideMs = 0, actionLabel = '', onAction = null } = {}) {
    if (typeof document === 'undefined') return;
    // A concurrent score update must leave the active skip button available.
    if (architectAbort && !architectAbort.signal.aborted && toastActionHandler && !onAction
        && ['running', 'retry'].includes(architectRuntime.phase)) return;
    if (!toastEl) {
        const old = document.getElementById('st-gmdp-toast');
        if (old) old.remove();
        const el = document.createElement('div');
        el.id = 'st-gmdp-toast';
        el.setAttribute('role', 'status');
        el.innerHTML = `
            <i class="st-gmdp-toast-icon fa-solid fa-feather-pointed"></i>
            <div class="st-gmdp-toast-body">
                <div class="st-gmdp-toast-title"></div>
                <div class="st-gmdp-toast-sub"></div>
            </div>
            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-toast-action is-hidden"></button>
            <button type="button" class="st-gmdp-icon-btn st-gmdp-toast-close" title="收起">×</button>
            <div class="st-gmdp-toast-bar"></div>
        `;
        el.addEventListener('click', e => {
            if (e.target.closest('.st-gmdp-toast-action')) { e.stopPropagation(); toastActionHandler?.(); return; }
            if (e.target.closest('.st-gmdp-toast-close')) { hideTopToast(); return; }
            openModal('overview');
        });
        document.body.appendChild(el);
        toastEl = el;
    }

    if (toastHideTimer) { clearTimeout(toastHideTimer); toastHideTimer = null; }
    const iconMap = {
        running: 'fa-solid fa-feather-pointed fa-beat-fade',
        retry: 'fa-solid fa-rotate fa-spin',
        ready: 'fa-solid fa-circle-check',
        error: 'fa-solid fa-circle-exclamation',
    };
    toastEl.className = `is-visible is-${phase}`;
    const icon = toastEl.querySelector('.st-gmdp-toast-icon');
    if (icon) icon.className = `st-gmdp-toast-icon ${iconMap[phase] || 'fa-solid fa-book-open'}`;
    toastEl.querySelector('.st-gmdp-toast-title').textContent = title;
    toastEl.querySelector('.st-gmdp-toast-sub').textContent = sub;
    const actBtn = toastEl.querySelector('.st-gmdp-toast-action');
    toastActionHandler = typeof onAction === 'function' ? onAction : null;
    if (actBtn) {
        actBtn.textContent = actionLabel || '';
        actBtn.classList.toggle('is-hidden', !(actionLabel && toastActionHandler));
    }
    if (autoHideMs > 0) {
        toastHideTimer = setTimeout(() => { toastHideTimer = null; toastEl?.classList.remove('is-visible'); }, autoHideMs);
    }
}

function setStatus(phase, statusText, { error = '', streamProgress = '' } = {}) {
    runtimeState = { ...runtimeState, phase, statusText, lastError: error, streamProgress };
    renderOverviewAndOrb();
}

function setArchitectStatus(phase, statusText, extra = {}) {
    architectRuntime = { ...architectRuntime, phase, statusText, ...extra };
    renderOverviewAndOrb();
}

function setPipelineStageStatus(stage, status, target = {}, detail = '') {
    const ctx = getContext();
    if (!ctx?.chatMetadata) return;
    const root = ensureChatStore(ctx.chatMetadata);
    root.pipelineStatus = root.pipelineStatus && typeof root.pipelineStatus === 'object' ? root.pipelineStatus : {};
    root.pipelineStatus[stage] = {
        status,
        floorIndex: Number.isInteger(target.floorIndex) ? target.floorIndex : null,
        swipeId: Number.isInteger(target.swipeId) ? target.swipeId : 0,
        fingerprint: String(target.fingerprint || ''),
        detail: String(detail || '').slice(0, 240),
        updatedAt: Date.now(),
    };
    void saveChatMeta();
    renderReaderNoteViews();
}

function renderPipelineStatus() {
    if (!stickyEl) return;
    const ctx = getContext();
    const cfg = getSettings();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const root = ctx?.chatMetadata?.[SETTINGS_KEY] || {};
    const runs = root.pipelineStatus || {};
    const latestAssistant = findLatestAssistantFloor(chat);
    let latestUser = null;
    for (let index = chat.length - 1; index >= 0; index--) {
        const message = chat[index];
        if (!message || message.is_system || !message.is_user) continue;
        const rawText = String(message.mes ?? '').trim();
        if (rawText) latestUser = { floorIndex: index, rawText, fingerprint: computeMessageFingerprint(rawText) };
        break;
    }
    const snapshot = latestAssistant >= 0
        ? listSnapshots(ctx?.chatMetadata).find(item =>
            item.stale !== true
            && item.floorIndex === latestAssistant
            && item.swipeId === normalizeSwipeId(chat[latestAssistant]))
        : null;
    const priorSnapshot = latestAssistant >= 0
        ? resolveActiveSnapshot({
            chat,
            chatMetadata: ctx?.chatMetadata || null,
            beforeFloorIndex: latestAssistant,
            matchEditedMessages: cfg.matchEditedSnapshots === true,
        })
        : null;
    const directorDue = latestAssistant >= 0 && shouldRunDirectorUpdate({
        chat,
        previousSnapshot: priorSnapshot,
        targetFloor: latestAssistant,
        interval: cfg.directorUpdateInterval,
        skipFirstMessage: cfg.skipFirstMessage,
    });
    const blueprint = latestUser ? resolveBlueprintForUserMessage(ctx?.chatMetadata, latestUser) : null;
    const aRun = runs.stageA;
    const bRun = runs.stageB;
    const aMatches = Boolean(aRun && latestAssistant >= 0
        && aRun.floorIndex === latestAssistant
        && aRun.swipeId === normalizeSwipeId(chat[latestAssistant]));
    const bMatches = Boolean(bRun && latestUser
        && bRun.floorIndex === latestUser.floorIndex
        && bRun.fingerprint === latestUser.fingerprint);
    const describe = (kind, record, matches, artifact, floorIndex) => {
        if (matches && record.status === 'running') return { label: '生成中', icon: '…', tone: 'running', detail: record.detail || '正在处理本轮内容。' };
        if (matches && record.status === 'failed') return { label: '失败，未同步', icon: '!', tone: 'failed', detail: record.detail || '本轮生成失败；面板里仍可能保留上一轮内容。' };
        if (matches && record.status === 'skipped') return { label: '已跳过直出', icon: '·', tone: 'idle', detail: record.detail || '已按直出流程继续正文。' };
        if (artifact) return { label: `已就绪 · #${floorIndex}楼`, icon: '✓', tone: 'ready', detail: `${kind}已保存并可供本轮使用。` };
        const previous = kind === '总编笔记' ? listSnapshots(ctx?.chatMetadata)[0] : listBlueprints(ctx?.chatMetadata)[0];
        if (previous) return {
            label: `未同步 · 仍显示 #${kind === '总编笔记' ? previous.floorIndex : previous.userFloorIndex}楼`,
            icon: '!',
            tone: 'failed',
            detail: `当前轮没有对应的${kind}，面板里的旧内容不会自动代表本轮。${matches && record?.detail ? ` 最近状态：${record.detail}` : ''}`,
        };
        return { label: '本轮尚无记录', icon: '·', tone: 'idle', detail: `当前轮还没有保存${kind}。` };
    };
    const a = aMatches && ['running', 'failed', 'skipped'].includes(aRun.status)
        ? describe('总编笔记', aRun, true, snapshot, latestAssistant)
        : snapshot
            ? describe('总编笔记', aRun, aMatches, snapshot, latestAssistant)
        : !directorDue
            ? {
                label: `按间隔沿用${priorSnapshot ? ` · #${priorSnapshot.floorIndex}楼` : '旧笔记'}`,
                icon: '↻',
                tone: 'idle',
                detail: `尚未达到每 ${normalizeDirectorUpdateInterval(cfg.directorUpdateInterval)} 个定稿回合更新一次的间隔，沿用最近一份总编笔记属于正常状态。`,
            }
            : !cfg.enabled || !cfg.autoRunAfterTurn
                ? { label: '到期，等待自动更新开启或手动重推', icon: '·', tone: 'idle', detail: '本轮已达到更新间隔；自动更新未开启时不会报警。' }
                : aMatches
                    ? describe('总编笔记', aRun, aMatches, null, latestAssistant)
                    : {
                        label: '到期未同步',
                        icon: '!',
                        tone: 'failed',
                        detail: '本轮已达到总编笔记更新间隔，但没有找到本轮保存记录；可能自动更新尚未完成或请求失败。',
                    };
    const assistantAfterUser = Boolean(latestUser && latestAssistant > latestUser.floorIndex);
    const b = bMatches && ['running', 'failed', 'skipped'].includes(bRun.status)
        ? describe('单章细纲', bRun, true, blueprint, latestUser?.floorIndex)
        : blueprint
            ? describe('单章细纲', bRun, bMatches, blueprint, latestUser?.floorIndex)
        : !cfg.chapterArchitectEnabled || !assistantAfterUser
            ? { label: cfg.chapterArchitectEnabled ? '等待本轮生成' : '功能未启用', icon: '·', tone: 'idle', detail: '细纲会在本轮正文生成前整理；此时尚不算生成失败。' }
            : bMatches
                ? describe('单章细纲', bRun, bMatches, null, latestUser?.floorIndex)
                : {
                    label: '本轮未同步',
                    icon: '!',
                    tone: 'failed',
                    detail: '本轮正文已经生成，但没有找到对应的细纲记录；请检查是否跳过或查看日志。',
                };
    const hasIssue = a.tone === 'failed' || b.tone === 'failed';
    for (const [id, name, state] of [
        ['st-gmd-pipeline-a', '总编笔记', a],
        ['st-gmd-pipeline-b', '本轮细纲', b],
    ]) {
        const el = stickyEl.querySelector(`#${id}`);
        if (!el) continue;
        el.className = `st-gmd-pipeline-state is-${state.tone}`;
        el.innerHTML = `<span class="st-gmd-pipeline-mark" aria-hidden="true">${state.icon}</span><span><strong>${name}</strong><small>${escapeHtml(state.label)}</small></span>`;
        el.title = state.detail;
    }
    const detail = stickyEl.querySelector('#st-gmd-pipeline-detail');
    if (detail) {
        detail.textContent = `${hasIssue ? '有内容未同步。' : '本轮状态：'}总编笔记：${a.label}。${a.detail} 单章细纲：${b.label}。${b.detail}`;
        detail.classList.toggle('is-warning', hasIssue);
    }
    const summary = stickyEl.querySelector('#st-gmd-pipeline-summary');
    const issueCount = Number(a.tone === 'failed') + Number(b.tone === 'failed');
    if (summary) summary.innerHTML = `${issueCount ? `<b class="st-gmd-pipeline-alert">${'!'.repeat(issueCount)}</b>` : ''}<span>本轮生成状态</span><i class="fa-solid fa-chevron-down"></i>`;
    stickyEl.querySelector('#st-gmd-pipeline')?.classList.toggle('has-issue', hasIssue);
}

function abortChapterArchitect() {
    if (architectAbort) {
        architectAbort.abort();
        architectAbort = null;
        return true;
    }
    return false;
}

function cancelDirectorWork({ includeStageA = true } = {}) {
    if (includeStageA && runningAbort) {
        runningAbort.abort();
        runningAbort = null;
        runtimeState = { ...initialRuntime };
        hideTopToast();
    }
    if (abortChapterArchitect()) {
        architectRuntime = { ...initialArchitect };
        hideTopToast();
    }
    approvedBlueprint = null;
    architectHandledCycleSeq = generationCycleSeq;
    if (includeStageA) pendingTurnNoteToConsume = null;
}

function renderStatusThrottled(force = false) {
    const now = Date.now();
    if (!force && now - lastProgressRenderAt < 300) return false;
    lastProgressRenderAt = now;
    if (modalOpen && activeTab === 'overview') renderOverviewAndOrb();
    return true;
}

async function runChapterArchitectOnceForCycle(type, { source = 'generate_interceptor' } = {}) {
    const ctx = getContext();
    if (!ctx) return null;
    const cfg = requestSettings(ctx);
    if (!cfg.enabled || !cfg.chapterArchitectEnabled) return null;
    if (Number.isInteger(edition.activeFloor?.(cfg))) return null;

    const requestedType = String(type || activeGenType || 'normal').toLowerCase();
    if (!['normal', 'regenerate', 'swipe'].includes(requestedType)) return null;
    const cycleAtStart = generationCycleSeq;
    if (cycleAtStart > 0 && architectHandledCycleSeq === cycleAtStart) {
        return { status: 'deduped', reason: 'already_handled_cycle', blueprint: null };
    }
    if (cycleAtStart > 0) architectHandledCycleSeq = cycleAtStart;

    if (architectAbort) { architectAbort.abort(); architectAbort = null; }
    const ctrl = new AbortController();
    architectAbort = ctrl;
    approvedBlueprint = null;
    const chatAtStart = ctx.chatId;
    const isCurrent = () => architectAbort === ctrl && generationCycleSeq === cycleAtStart
        && getContext()?.chatId === chatAtStart;
    const skipAction = () => { if (architectAbort === ctrl) ctrl.abort(); };
    let statusUserTurn = findTurnUserMessageBefore(ctx.chat, ctx.chat?.length, {
        applyStRegex: cfg.applyStRegex !== false,
        settings: cfg,
    });
    if (!statusUserTurn) {
        const lastAssistant = findLatestAssistantFloor(ctx.chat);
        if (lastAssistant >= 0) statusUserTurn = findTurnUserMessageBefore(ctx.chat, lastAssistant, {
            applyStRegex: cfg.applyStRegex !== false,
            settings: cfg,
        });
    }

    const readerB = buildReaderNoteXmlForTarget('stageB');

    try {
        if (edition.beforeRequest && !await edition.beforeRequest({
            ctx, cfg, stage: 'B', signal: ctrl.signal, getContext,
            onWaiting: () => setArchitectStatus('running', '等待变量同步'),
        })) return null;
        const result = await executeChapterArchitectRun({
            ctx,
            cfg,
            chat: Array.isArray(ctx.chat) ? ctx.chat : [],
            type: type || activeGenType || 'normal',
            triggerSource: source,
            readerFeedbackXml: readerB.xml,
            signal: ctrl.signal,
            getLiveChatId: () => getContext()?.chatId ?? null,
            expandMacrosFn: text => expandLiveMacros(text, getContext()),
            onPreparing: ({ userTurn }) => {
                if (!isCurrent()) return;
                statusUserTurn = userTurn;
                setPipelineStageStatus('stageB', 'running', {
                    floorIndex: userTurn.floorIndex,
                    fingerprint: userTurn.fingerprint,
                }, '正在为本轮整理单章细纲。');
                setArchitectStatus('running', '读取细纲上下文');
                showTopToast('running', `正在准备细纲 · #${userTurn.floorIndex}楼`, '读取聊天与世界书', {
                    actionLabel: '跳过直出', onAction: skipAction,
                });
            },
            onStart: ({ model, userTurn }) => {
                if (!isCurrent()) return;
                if (readerB.xml && readerB.scope === 'turn') armPendingTurnNote(readerB, ctx);
                runtimeLog.add({
                    stage: 'B', level: 'info', event: 'start', model,
                    summary: `开始精排单章细纲 (#${userTurn.floorIndex}楼 · ${source})`,
                    transportTags: listActiveTransportGuardTags(cfg.transportGuards),
                });
                setArchitectStatus('running', `精排中 (#${userTurn.floorIndex}楼)`, {
                    lastError: '', lastBypassReason: '', lastTriggerSource: source, streamProgress: '',
                });
                showTopToast('running', `单章细纲精排中 · #${userTurn.floorIndex}楼`, `模型：${model}`, {
                    actionLabel: '跳过直出', onAction: skipAction,
                });
            },
            onProgress: ({ contentChars, reasoningChars }) => {
                if (!isCurrent()) return;
                architectRuntime = {
                    ...architectRuntime,
                    phase: 'running',
                    statusText: `精排中 · ${contentChars}c`,
                    streamProgress: `思考 ${reasoningChars}c · 细纲 ${contentChars}c`,
                };
                if (!renderStatusThrottled(false)) return;
                showTopToast('running', '单章细纲精排中', `思考 ${reasoningChars} 字 · 细纲 ${contentChars} 字`, {
                    actionLabel: '跳过直出', onAction: skipAction,
                });
            },
            onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
                if (!isCurrent()) return;
                runtimeLog.add({
                    stage: 'B', level: 'warn', event: 'retry',
                    summary: `细纲重试 ${attempt}/${maxRetries}（${Math.round(delayMs / 1000)}s 后）：${reason}`,
                });
                setArchitectStatus('retry', `重试 ${attempt}/${maxRetries}`, { lastError: reason });
                showTopToast('retry', `单章细纲重试 (${attempt}/${maxRetries})`, `${Math.round(delayMs / 1000)}s 后重试`, {
                    actionLabel: '跳过直出', onAction: skipAction,
                });
            },
            onSaved: async (saved, res, bundle) => {
                if (!isCurrent()) return;
                setPipelineStageStatus('stageB', 'ready', {
                    floorIndex: saved.userFloorIndex,
                    fingerprint: saved.userFingerprint,
                }, '本轮单章细纲已保存并同步。');
                selectedBlueprintKey = saved.key;
                approvedBlueprint = saved;
                void saveChatMeta();
                runtimeLog.add({
                    stage: 'B', level: 'ok', event: 'success', model: saved.model || '',
                    latencyMs: res.latencyMs, attempts: res.attempts || 1,
                    rawChars: saved.blueprintText.length,
                    reasoningChars: String(saved.reasoningText || '').length,
                    summary: `单章细纲已就绪 (${saved.blueprintText.length}字 · #${saved.userFloorIndex}楼)`,
                    transportTags: listActiveTransportGuardTags(cfg.transportGuards),
                });
                // Immediately refresh extension prompt so both Chat Completion AND Text Completion receive the new blueprint this turn
                applyExtensionPrompt(null, type || activeGenType || '');
                setArchitectStatus('ready', `就绪 · ${saved.blueprintText.length}字 · ${(res.latencyMs / 1000).toFixed(1)}s`, {
                    lastChars: saved.blueprintText.length, lastLatencyMs: res.latencyMs, lastAttempts: res.attempts || 1,
                    lastTriggerSource: source, lastBypassReason: '', lastContextStats: bundle?.stats || null, lastError: '', streamProgress: '',
                });
                showTopToast('ready', `单章细纲已就绪 · ${saved.blueprintText.length} 字`, `耗时 ${(res.latencyMs / 1000).toFixed(1)}s · 即将生成正文`, { autoHideMs: 3600 });
                if (spoilerUnlocked) renderSpoilerArea();
            },
            onSkipped: (notice, reason, failMeta = null) => {
                if (!isCurrent()) return;
                if (statusUserTurn) {
                    setPipelineStageStatus('stageB', reason === 'aborted' ? 'skipped' : 'failed', {
                        floorIndex: statusUserTurn.floorIndex,
                        fingerprint: statusUserTurn.fingerprint,
                    }, notice);
                }
                approvedBlueprint = null;
                runtimeLog.add({
                    stage: 'B',
                    level: reason === 'aborted' || reason === 'unconfigured' ? 'warn' : 'error',
                    event: reason === 'aborted' ? 'skip' : 'error',
                    model: failMeta?.model || '',
                    finishReason: failMeta?.finishReason || '',
                    rawChars: failMeta?.rawChars ?? null,
                    reasoningChars: failMeta?.reasoningChars ?? null,
                    issues: failMeta?.issues || [],
                    rawPreview: failMeta?.rawPreview || '',
                    summary: `${reason || 'skipped'}：${notice}`,
                    transportTags: listActiveTransportGuardTags(cfg.transportGuards),
                });
                applyExtensionPrompt(null, type || activeGenType || '');
                setArchitectStatus('skipped', reason === 'aborted' ? '已跳过' : '自动跳过', {
                    lastError: reason === 'aborted' ? '' : notice, lastBypassReason: reason || 'skipped', lastTriggerSource: source, streamProgress: '',
                });
                showTopToast(reason === 'aborted' ? 'ready' : 'error', reason === 'aborted' ? '已跳过单章细纲' : '单章细纲已自动跳过', notice, reason === 'aborted' ? { autoHideMs: 4500 } : {
                    autoHideMs: 12000,
                    actionLabel: '查看日志与排错',
                    onAction: () => {
                        hideTopToast();
                        logErrorsOnly = true;
                        toggleLogWindow(true);
                    },
                });
            },
        });
        if (!isCurrent()) return null;
        if (result?.status === 'bypassed') {
            if (result.reason && result.reason !== 'disabled') {
                runtimeLog.add({ stage: 'B', level: 'info', event: 'skip', summary: `已旁路单章细纲 (${result.reason})` });
            }
            applyExtensionPrompt(null, type || activeGenType || '');
            setArchitectStatus('bypassed', `已旁路 (${result.reason})`, { lastBypassReason: result.reason, lastTriggerSource: source, streamProgress: '' });
        } else if (result?.status === 'reused' && result.blueprint) {
            approvedBlueprint = result.blueprint;
            hideTopToast();
            selectedBlueprintKey = result.blueprint.key;
            runtimeLog.add({ stage: 'B', level: 'ok', event: 'skip', summary: `复用未变细纲 (${result.blueprint.blueprintText.length}字)` });
            applyExtensionPrompt(null, type || activeGenType || '');
            setArchitectStatus('ready', `复用 · ${result.blueprint.blueprintText.length}字`, { lastTriggerSource: `${source}:reused` });
        }
        return result;
    } catch (error) {
        if (isCurrent()) {
            approvedBlueprint = null;
            const reason = String(error?.message || error);
            setArchitectStatus('skipped', '自动跳过', { lastError: reason });
            showTopToast('error', '已跳过单章细纲', reason, { autoHideMs: 4500 });
        }
        return null;
    } finally {
        if (architectAbort === ctrl) architectAbort = null;
    }
}

async function directorInterceptor(_coreChat, _contextSize, _abort, type) {
    await runChapterArchitectOnceForCycle(type, { source: 'generate_interceptor' });
}
globalThis[edition.interceptor] = directorInterceptor;

async function handleChatCompletionSettingsReady(generateData) {
    const cfg = getSettings();
    const check = shouldTriggerArchitectInSettingsReady({
        generateData, cfg, generationCycleSeq, architectHandledCycleSeq, activeGenType,
    });
    if (check.run) {
        const chatId = getContext()?.chatId;
        const cycle = generationCycleSeq;
        const result = await runChapterArchitectOnceForCycle(check.resolvedType, { source: 'settings_ready_fallback' });
        if (getContext()?.chatId !== chatId || generationCycleSeq !== cycle) return;
        // The host assembled these messages before this late hook. Only the new blueprint is missing.
        if (cfg.enabled && cfg.injectPosition !== 'preset_slot' && result?.blueprint === approvedBlueprint && approvedBlueprint) {
            const { blueprintXml } = buildLiveSlotPayload(null, check.resolvedType);
            if (blueprintXml) {
                generateData.messages.splice(afterLastUser(generateData.messages, cfg.tailPrefillRegex), 0, {
                    role: cfg.injectRole === 'user' ? 'user' : 'system',
                    content: expandLiveMacros(blueprintXml),
                });
            }
        }
    }
    return injectPresetSlotIntoPayload(generateData);
}

async function runDirector({ mode = 'auto', floorIndex = null } = {}) {
    const ctx = getContext();
    if (!ctx) return null;
    activeChatNoteTask?.flush();
    activeStickyNoteTask?.flush();
    activeGlobalNoteTask?.flush();
    const cfg = requestSettings(ctx);
    if (mode === 'auto' && Number.isInteger(edition.activeFloor?.(cfg))) return null;
    if (!cfg.enabled && mode === 'auto') return null;

    const profile = resolveApiProfile(cfg, cfg.activeProfileId);
    if (!normalizeBaseUrl(profile.apiUrl) || !String(profile.model || '').trim()) {
        setStatus('error', '未配置 API', { error: '请先在「接口与高级」页填写 Base URL 与模型名称。' });
        return null;
    }

    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const targetFloor = Number.isInteger(floorIndex) && floorIndex >= 0 ? floorIndex : findLatestAssistantFloor(chat);
    const effectiveMode = (mode === 'genesis' || (cfg.skipFirstMessage && targetFloor === 0)) ? 'genesis' : mode;

    if (effectiveMode !== 'genesis') {
        if (targetFloor < 0 || !chat[targetFloor] || chat[targetFloor].is_user) {
            setStatus('idle', '尚无定稿楼层');
            return null;
        }
    } else if (mode === 'auto' && cfg.skipFirstMessage && targetFloor === 0) {
        setStatus('idle', '已跳过首楼开场白');
        return null;
    }

    if (runningAbort) { runningAbort.abort(); runningAbort = null; }
    const ctrl = new AbortController();
    runningAbort = ctrl;

    const targetChatId = ctx.chatId;
    const pendingAtStart = pendingTurnNoteToConsume;
    const targetMsg = targetFloor >= 0 ? chat[targetFloor] : null;
    const targetSwipeId = targetMsg ? normalizeSwipeId(targetMsg) : 0;
    const targetFingerprint = targetMsg ? computeMessageFingerprint(targetMsg.mes) : '';
    setPipelineStageStatus('stageA', 'running', {
        floorIndex: targetFloor,
        swipeId: targetSwipeId,
        fingerprint: targetFingerprint,
    }, '正在生成当前楼的总编笔记。');

    let staleLogged = false;
    const logStaleCancel = (reason) => {
        if (staleLogged) return;
        staleLogged = true;
        runtimeLog.add({
            stage: 'A', level: 'warn', event: 'cancel', model: profile.model || '',
            summary: `Stage A 已取消（${floorTag}）：${reason}`,
        });
    };
    const staleTarget = () => {
        if (runningAbort !== ctrl || ctrl.signal.aborted) {
            logStaleCancel('被新请求取代或手动取消');
            return true;
        }
        if (getContext()?.chatId !== targetChatId) {
            logStaleCancel('对话已切换');
            return true;
        }
        if (effectiveMode === 'genesis') return false;
        const live = getContext()?.chat?.[targetFloor];
        if (live && !live.is_user && !live.is_system && normalizeSwipeId(live) === targetSwipeId) {
            return false;
        }
        logStaleCancel(!live ? '目标楼层已不存在' : '目标 Swipe 已切换');
        syncTimelineAndPrompt();
        if (!architectAbort) hideTopToast();
        return true;
    };

    const beforeFloor = effectiveMode === 'genesis' ? 0 : Math.max(0, targetFloor);
    const previousSnapshot = resolveActiveSnapshot({ chat, chatMetadata: ctx.chatMetadata || null, beforeFloorIndex: beforeFloor, matchEditedMessages: cfg.matchEditedSnapshots === true });
    const recentPrior = resolveRecentTimelineSnapshots({ chat, chatMetadata: ctx.chatMetadata || null, beforeFloorIndex: beforeFloor, limit: 8, matchEditedMessages: cfg.matchEditedSnapshots === true });
    const priorLowStreak = countConsecutiveLowScoreSnapshots(recentPrior);

    const floorTag = `#${targetFloor >= 0 ? targetFloor : 0}楼`;
    setStatus('running', `推演中 (${floorTag})`);
    showTopToast('running', `正在撰写追更总编笔记 · ${floorTag}`, `模型：${profile.model}（点击查看）`);

    const preset = getActivePromptPreset(cfg);
    const readerA = buildReaderNoteXmlForTarget('stageA');
    const readerAToken = readerA.xml && readerA.scope === 'turn'
        ? (() => {
            const eff = getEffectiveReaderNote({ chatMetadata: ctx?.chatMetadata, settings: cfg });
            return eff.enabled && eff.scope === 'turn'
                ? { source: eff.source, chatId: ctx?.chatId ?? null, updatedAt: eff.updatedAt, content: eff.content }
                : null;
        })()
        : null;

    try {
        if (edition.beforeRequest && !await edition.beforeRequest({
            ctx, cfg, stage: 'A', targetFloor, mode: effectiveMode, signal: ctrl.signal, getContext,
            onWaiting: () => setStatus('running', `等待变量同步 (${floorTag})`),
        })) return null;
        if (ctrl.signal.aborted || getContext()?.chatId !== targetChatId) return null;
        const bundle = await buildDirectorContextBundle(ctx, {
            settings: cfg,
            previousSnapshot,
            targetFloorIndex: targetFloor,
            mode: effectiveMode,
            readerFeedbackXml: readerA.xml,
            bookScaleHeader: preset?.wrappers?.bookScaleHeader || '',
        });
        if (staleTarget()) return null;
        bundle.consecutiveLowCount = priorLowStreak;
        bundle.scoreTrend = summarizeAppealScoreTrend(recentPrior);
        runtimeState.lastContextStats = bundle.stats || null;

        const messages = buildDirectorUserMessages(bundle, { settings: cfg, preset, mode: effectiveMode }).map(m => ({
            ...m,
            content: expandLiveMacros(m.content, ctx),
        }));

        const apiCfg = {
            ...profile,
            responseFormat: cfg.responseFormat || 'xml',
            temperature: cfg.temperature,
            maxTokens: cfg.maxTokens,
            timeoutSec: cfg.timeoutSec,
            stream: cfg.stream,
            autoRetryCount: cfg.autoRetryCount,
            transportGuards: cfg.transportGuards || {},
        };

        runtimeLog.add({
            stage: 'A', level: 'info', event: 'start', model: profile.model || '',
            summary: `开始 Stage A 宏观推演（${effectiveMode} · ${floorTag}）`,
            transportTags: listActiveTransportGuardTags(cfg.transportGuards),
        });

        const res = await callDirectorWithRetry(apiCfg, messages, {
            validateAndParse: (content, reasoning, meta) => parseAndValidateDirectorResponse(content, {
                mode: effectiveMode,
                reasoningText: reasoning,
                previousAppealScore: previousSnapshot?.appealScore ?? null,
                lenient: Boolean(cfg.lenientParsing),
                finishReason: meta?.finishReason || '',
                maxTokens: meta?.maxTokens ?? cfg.maxTokens,
                responseFormat: cfg.responseFormat,
            }),
            onBuildRetryMessages: (baseMsgs, err, attempt) => appendValidationRetryFeedback(baseMsgs, err?.issues || [err?.message], attempt, cfg.responseFormat),
            signal: ctrl.signal,
            getRequestHeaders: ctx.getRequestHeaders,
            onProgress: ({ contentChars, reasoningChars }) => {
                if (runningAbort !== ctrl) return;
                runtimeState.streamProgress = `思考 ${reasoningChars}c · 笔记 ${contentChars}c`;
                if (!renderStatusThrottled(false)) return;
                showTopToast('running', `追更总编推演中 · ${floorTag}`, `思考 ${reasoningChars} 字 · 笔记 ${contentChars} 字`);
            },
            onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
                if (runningAbort !== ctrl) return;
                runtimeLog.add({
                    stage: 'A', level: 'warn', event: 'retry', model: profile.model || '',
                    summary: `Stage A 重试 ${attempt}/${maxRetries}（${Math.round(delayMs / 1000)}s 后）：${reason}`,
                });
                setStatus('retry', `重试 ${attempt}/${maxRetries}`, { error: reason });
                showTopToast('retry', `追更总编自动重试 (${attempt}/${maxRetries})`, `${Math.round(delayMs / 1000)}s 后重试`);
            },
        });

        const endCtx = getContext();
        if (staleTarget()) return null;

        const liveTargetMsg = effectiveMode === 'genesis' ? null : endCtx?.chat?.[targetFloor];
        const savedFingerprint = liveTargetMsg ? computeMessageFingerprint(liveTargetMsg.mes) : targetFingerprint;
        const saved = saveSnapshot(endCtx.chatMetadata, {
            floorIndex: effectiveMode === 'genesis' ? 0 : targetFloor,
            swipeId: effectiveMode === 'genesis' ? 0 : targetSwipeId,
            messageFingerprint: savedFingerprint,
            directorText: res.parsed.directorText,
            auditText: res.parsed.auditText,
            reasoningText: res.parsed.reasoningText,
            verdict: res.parsed.verdict,
            appealScore: res.parsed.appealScore,
            dropoffRisk: res.parsed.dropoffRisk,
            model: profile.model,
            latencyMs: res.latencyMs,
            source: effectiveMode === 'genesis' ? 'genesis' : 'auto',
            manualEdited: false,
        });
        setPipelineStageStatus('stageA', 'ready', {
            floorIndex: saved.floorIndex,
            swipeId: saved.swipeId,
            fingerprint: saved.messageFingerprint,
        }, '总编笔记已保存并同步。');

        const consumedA = consumeTurnNoteToken(readerAToken, endCtx, cfg);
        const pendingToken = pendingTurnNoteToConsume === pendingAtStart ? pendingAtStart : null;
        if (pendingToken) pendingTurnNoteToConsume = null;
        const consumedPending = !consumedA && consumeTurnNoteToken(pendingToken, endCtx, cfg);
        if (consumedA || consumedPending) {
            saveSettings();
            renderReaderNoteViews();
        }

        selectedSnapshotKey = saved.key;
        runtimeState.lastFailure = null;
        runtimeState.lastLatencyMs = res.latencyMs;
        runtimeState.lastAttempts = res.attempts;
        await saveChatMeta();
        if (staleTarget()) return null;
        applyExtensionPrompt(null);

        const verdictLabel = VERDICT_LABELS[saved.verdict] || saved.verdict;
        const scoreLabel = saved.appealScore != null ? `${saved.appealScore}/10` : '未评';
        runtimeLog.add({
            stage: 'A', level: 'ok', event: 'success', model: profile.model || '',
            latencyMs: res.latencyMs, attempts: res.attempts || 1,
            rawChars: String(res.rawContent || '').length,
            reasoningChars: String(res.rawReasoning || '').length,
            summary: `推演完成 · ${scoreLabel} · ${verdictLabel} (#${saved.floorIndex}楼)`,
            transportTags: listActiveTransportGuardTags(cfg.transportGuards),
        });
        setStatus('ready', `${scoreLabel} · ${verdictLabel}`);
        showTopToast('ready', `导演笔记已就绪 · 评分 ${scoreLabel}（${verdictLabel}）`, `#${saved.floorIndex}楼 · ${(res.latencyMs / 1000).toFixed(1)}s`, { autoHideMs: 5200 });
        if (spoilerUnlocked) renderSpoilerArea();
        return saved;
    } catch (err) {
        if (staleTarget()) return null;
        if (pendingTurnNoteToConsume === pendingAtStart) pendingTurnNoteToConsume = null;
        const msg = err?.message || String(err);
        if (msg.includes('已取消')) {
            setPipelineStageStatus('stageA', 'skipped', {
                floorIndex: targetFloor,
                swipeId: targetSwipeId,
                fingerprint: targetFingerprint,
            }, '本轮总编笔记已取消，旧笔记仍保留。');
            setStatus('idle', '已取消'); hideTopToast(); return null;
        }
        const failureInfo = {
            at: new Date().toISOString(),
            model: profile.model || '',
            finishReason: String(err?.finishReason || ''),
            rawChars: Number.isFinite(Number(err?.rawChars)) ? Number(err.rawChars) : null,
            reasoningChars: Number.isFinite(Number(err?.reasoningChars)) ? Number(err.reasoningChars) : null,
            issues: Array.isArray(err?.issues) && err.issues.length > 0 ? err.issues.map(String) : [msg],
            rawPreview: String(err?.rawPreview || ''),
        };
        runtimeState.lastFailure = failureInfo;
        setPipelineStageStatus('stageA', 'failed', {
            floorIndex: targetFloor,
            swipeId: targetSwipeId,
            fingerprint: targetFingerprint,
        }, `本轮总编笔记生成失败：${String(msg).slice(0, 180)}`);
        runtimeLog.add({
            stage: 'A', level: 'error', event: 'error', model: profile.model || '',
            finishReason: failureInfo.finishReason,
            rawChars: failureInfo.rawChars,
            reasoningChars: failureInfo.reasoningChars,
            issues: failureInfo.issues,
            rawPreview: failureInfo.rawPreview,
            summary: msg,
            transportTags: listActiveTransportGuardTags(cfg.transportGuards),
        });
        console.warn('[ST-GM-Director] Run failed:', {
            message: msg,
            finishReason: failureInfo.finishReason,
            rawChars: failureInfo.rawChars,
            reasoningChars: failureInfo.reasoningChars,
            issues: failureInfo.issues,
        });
        setStatus('error', '推演失败（保留旧快照）', { error: msg });
        showTopToast('error', '追更总编推演失败', String(msg).slice(0, 72), {
            autoHideMs: 12000,
            actionLabel: '查看日志与排错',
            onAction: () => {
                hideTopToast();
                logErrorsOnly = true;
                toggleLogWindow(true);
            },
        });
        return null;
    } finally {
        if (runningAbort === ctrl) runningAbort = null;
    }
}

function scoreTier(score) {
    if (score === null || score === undefined || !Number.isFinite(Number(score))) {
        return { cls: 'idle', color: '#8c8882', label: '待评分' };
    }
    const n = Number(score);
    if (n >= 9) return { cls: 'gold', color: 'var(--gmdp-tier-gold)', label: '里程碑高潮' };
    if (n >= 7) return { cls: 'high', color: 'var(--gmdp-ok)', label: '扎实推进' };
    if (n >= 5) return { cls: 'mid', color: 'var(--gmdp-warn)', label: '平庸/轻微失衡' };
    return { cls: 'low', color: 'var(--gmdp-err)', label: '红警 · 建议重构' };
}

function applyThemeClass() {
    const cfg = getSettings();
    const isLight = cfg.theme === 'light';
    if (modalRootEl) {
        modalRootEl.classList.toggle('st-gmdp-theme-light', isLight);
        modalRootEl.classList.toggle('st-gmdp-theme-dark', !isLight);
    }
    if (stickyEl) {
        stickyEl.classList.toggle('st-gmdp-theme-light', isLight);
        stickyEl.classList.toggle('st-gmdp-theme-dark', !isLight);
    }
    if (logWinEl) {
        logWinEl.classList.toggle('st-gmdp-theme-light', isLight);
        logWinEl.classList.toggle('st-gmdp-theme-dark', !isLight);
    }
}

function toggleButton(id, label, icon, checked = false) {
    return `<button type="button" id="${UI}-${id}" class="st-gmdp-toggle" role="switch"
        aria-label="${escapeHtml(label)}" aria-checked="${Boolean(checked)}">
        <span class="st-gmdp-switch-track" aria-hidden="true"></span><span>${escapeHtml(label)}</span></button>`;
}

function showToggle(button, value) {
    button?.setAttribute('aria-checked', String(Boolean(value)));
}

function bindToggle(button, change) {
    button?.addEventListener('click', () => {
        const next = button.getAttribute('aria-checked') !== 'true';
        showToggle(button, next);
        change(next);
    });
}

function renderOverviewAndOrb() {
    const ctx = getContext();
    const cfg = getSettings();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const active = ctx?.chatMetadata ? resolveActiveSnapshot({ chat, chatMetadata: ctx.chatMetadata, matchEditedMessages: cfg.matchEditedSnapshots === true }) : null;
    const recent = ctx?.chatMetadata ? resolveRecentTimelineSnapshots({ chat, chatMetadata: ctx.chatMetadata, limit: 8, matchEditedMessages: cfg.matchEditedSnapshots === true }) : [];
    const trend = [...recent].reverse();
    const lowStreak = countConsecutiveLowScoreSnapshots(recent);
    const tier = scoreTier(active?.appealScore ?? null);
    const score = active?.appealScore ?? null;
    const phase = !cfg.enabled ? 'idle' : runtimeState.phase;

    if (orbWrapEl) {
        const badge = orbWrapEl.querySelector('.st-gmdp-orb-score');
        if (badge) {
            badge.className = 'st-gmdp-orb-score';
            if (phase === 'running' || phase === 'retry') {
                badge.classList.add('is-running');
                badge.textContent = '…';
            } else if (score !== null) {
                badge.classList.add(`tier-${tier.cls}`);
                badge.textContent = score <= 4 ? `${score}!` : String(score);
            } else {
                badge.textContent = '—';
            }
        }
        const orbBtn = orbWrapEl.querySelector('#st-gmdp-orb');
        if (orbBtn) {
            orbBtn.title = `追更总编 · ${score !== null ? `评分 ${score}/10 · ` : ''}${!cfg.enabled ? '已停用' : runtimeState.statusText}`;
        }
    }

    const stubBadge = document.getElementById('st-gmdp-stub-badge');
    if (stubBadge) {
        stubBadge.className = `st-gmdp-badge is-${phase}`;
        stubBadge.textContent = score !== null ? `${score}/10 · ${runtimeState.statusText}` : runtimeState.statusText;
    }

    if (!modalRootEl) return;

    showToggle(modalRootEl.querySelector('#st-gmdp-enabled'), cfg.enabled);
    showToggle(modalRootEl.querySelector('#st-gmdp-autorun'), cfg.autoRunAfterTurn);
    showToggle(modalRootEl.querySelector('#st-gmdp-arch-quick'), cfg.chapterArchitectEnabled);
    const statusBadge = modalRootEl.querySelector('#st-gmdp-status-badge');
    if (statusBadge) {
        statusBadge.className = `st-gmdp-badge is-${phase}`;
        statusBadge.textContent = !cfg.enabled ? '已停用' : runtimeState.statusText;
    }

    // Hero Score Gauge & 8-turn Sparkline
    const heroEl = modalRootEl.querySelector('#st-gmdp-hero-card');
    if (heroEl) {
        const circumference = 2 * Math.PI * 44;
        const pct = score !== null ? Math.max(0.05, score / 10) : 0;
        const offset = circumference * (1 - pct);
        const verdictText = active ? (VERDICT_LABELS[active.verdict] || active.verdict) : '尚无快照';
        const riskCls = active?.dropoffRisk === '高' ? 'is-err' : active?.dropoffRisk === '中' ? 'is-warn' : active?.dropoffRisk === '低' ? 'is-ok' : 'is-idle';
        const bookTel = computeCumulativeBookTelemetry(chat, { skipFirstMessage: cfg.skipFirstMessage !== false, settings: cfg, applyStRegex: cfg.applyStRegex !== false });

        const barsHtml = trend.length === 0
            ? '<div style="font-size:11px;color:var(--gmdp-ink-dim);align-self:center;width:100%;text-align:center;">暂无历史走势</div>'
            : trend.map(s => {
                const sc = s.appealScore;
                const bt = scoreTier(sc);
                const h = sc !== null ? Math.max(10, sc * 10) : 14;
                return `
                    <div class="st-gmdp-spark-col" title="#${s.floorIndex}楼 · ${sc !== null ? `${sc}/10` : '未评'}">
                        <span class="st-gmdp-spark-val">${sc ?? '—'}</span>
                        <div class="st-gmdp-spark-bar" style="height:${h}%;background:${bt.color};"></div>
                    </div>
                `;
            }).join('');

        heroEl.innerHTML = `
            <div class="st-gmdp-ring-wrap">
                <svg class="st-gmdp-ring-svg" viewBox="0 0 112 112" aria-label="追更评分">
                    <circle class="st-gmdp-ring-track" cx="56" cy="56" r="44"></circle>
                    <circle class="st-gmdp-ring-fill" cx="56" cy="56" r="44"
                        stroke="${tier.color}"
                        stroke-dasharray="${circumference.toFixed(2)}"
                        stroke-dashoffset="${offset.toFixed(2)}"></circle>
                </svg>
                <div class="st-gmdp-ring-center">
                    <span class="st-gmdp-ring-num" style="color:${tier.color};">${score !== null ? score : '—'}</span>
                    <span class="st-gmdp-ring-unit">${score !== null ? '/ 10 分' : '待评'}</span>
                </div>
            </div>
            <div class="st-gmdp-hero-mid">
                <div class="st-gmdp-hero-label">本轮追更质量 · 零剧透总览</div>
                <div class="st-gmdp-hero-verdict">
                    <span>${escapeHtml(verdictText)}</span>
                    <span class="st-gmdp-badge ${riskCls}">弃坑风险：${escapeHtml(active?.dropoffRisk || '—')}</span>
                    <span class="st-gmdp-badge is-idle">${escapeHtml(tier.label)}</span>
                </div>
                <div class="st-gmdp-hero-meta">
                    <span><i class="fa-solid fa-layer-group"></i> ${active ? `#${active.floorIndex}楼 · Swipe #${active.swipeId}` : '未生成'}</span>
                    <span><i class="fa-solid fa-book-open"></i> ${bookTel.wanChars > 0 ? `约 ${bookTel.wanChars.toFixed(1)} 万字` : '0 字'}</span>
                    <span><i class="fa-solid fa-clock"></i> ${runtimeState.streamProgress || (active?.latencyMs ? `${(active.latencyMs / 1000).toFixed(1)}s` : '—')}</span>
                    ${lowStreak >= 2 ? `<span style="color:var(--gmdp-err);font-weight:600;">⚠ 连续 ${lowStreak} 轮低分预警</span>` : ''}
                </div>
            </div>
            <div class="st-gmdp-spark-box">
                <div class="st-gmdp-spark-title"><span>近 8 轮评分走势</span><span>${trend.length} 条</span></div>
                <div class="st-gmdp-spark-bars">${barsHtml}</div>
            </div>
        `;
    }

    const errLine = modalRootEl.querySelector('#st-gmdp-error-line');
    if (errLine) {
        const errs = [];
        if (runtimeState.lastError) errs.push(`Stage A：${runtimeState.lastError}`);
        if (architectRuntime.lastError) errs.push(`Stage B：${architectRuntime.lastError}`);
        errLine.textContent = errs.length > 0 ? `最近异常：${errs.join(' ｜ ')}` : '';
        errLine.style.display = errs.length > 0 ? 'block' : 'none';
    }
    const failDetails = modalRootEl.querySelector('#st-gmdp-failure-details');
    const failPre = modalRootEl.querySelector('#st-gmdp-failure-pre');
    if (failDetails && failPre) {
        const lf = runtimeState.lastFailure;
        if (lf) {
            const metaLine = [
                `时间：${lf.at}`,
                lf.model ? `模型：${lf.model}` : '',
                `finish_reason：${lf.finishReason || 'none'}`,
                lf.rawChars !== null ? `正文=${lf.rawChars}字` : '',
                lf.reasoningChars !== null ? `思考=${lf.reasoningChars}字` : '',
            ].filter(Boolean).join(' · ');
            const issueLines = (lf.issues || []).map((it, idx) => `${idx + 1}. ${it}`).join('\n');
            const previewBlock = lf.rawPreview
                ? `\n\n--- 原始响应预览（最多 12000 字（头尾保留），仅供本地排查，请勿直接发群） ---\n${lf.rawPreview}`
                : '\n\n（本次无原始响应文本）';
            failPre.textContent = `${metaLine}\n\n校验/错误详情：\n${issueLines}${previewBlock}`;
            failDetails.style.display = 'block';
        } else {
            failPre.textContent = '';
            failDetails.style.display = 'none';
        }
    }

    const rules = getValidationRules(cfg);
    const stageAEl = modalRootEl.querySelector('#st-gmdp-health-a');
    if (stageAEl) {
        const h = inspectDirectorHealth(active, rules);
        if (!h.hasSnapshot) {
            stageAEl.innerHTML = `
                <div class="st-gmdp-card-head"><span class="st-gmdp-card-title"><i class="fa-solid fa-compass"></i> Stage A · 宏观导演体检</span><span class="st-gmdp-pill is-warn">待生成</span></div>
                <div class="st-gmdp-card-sub">定稿后自动运行，也可点击上方「开局预推」或「强制推倒重构」立即生成首份导演笔记。</div>
            `;
        } else {
            const secRows = h.directorSections.map(sec => {
                const ratio = Math.min(100, Math.round((sec.chars / Math.max(1, sec.minChars * 2.2)) * 100));
                const barCls = !sec.present ? 'is-miss' : sec.ok ? 'is-ok' : 'is-warn';
                return `
                    <div class="st-gmdp-sec-row">
                        <span class="st-gmdp-sec-name">[${sec.num}.] ${escapeHtml(sec.label)}</span>
                        <div class="st-gmdp-sec-bar-bg"><div class="st-gmdp-sec-bar-fill ${barCls}" style="width:${ratio}%"></div></div>
                        <span class="st-gmdp-sec-count">${sec.chars}字</span>
                    </div>
                `;
            }).join('');
            stageAEl.innerHTML = `
                <div class="st-gmdp-card-head">
                    <span class="st-gmdp-card-title"><i class="fa-solid fa-compass"></i> Stage A · 宏观导演体检</span>
                    <span class="st-gmdp-pill ${h.overallOk ? 'is-ok' : 'is-warn'}">${h.overallOk ? '✓ 全部达标' : '! 有提示项'}</span>
                </div>
                <div class="st-gmdp-pill-row">
                    <span class="st-gmdp-pill ${h.sectionsPresent === 6 ? 'is-ok' : 'is-warn'}">栏位 ${h.sectionsPresent}/6</span>
                    <span class="st-gmdp-pill ${h.auditPresent === 5 ? 'is-ok' : 'is-warn'}">审计 ${h.auditPresent}/5</span>
                    <span class="st-gmdp-pill ${h.clockCount >= 1 ? 'is-ok' : 'is-warn'}">时钟 ×${h.clockCount}</span>
                    <span class="st-gmdp-pill">笔记 ${h.directorChars} 字</span>
                    <span class="st-gmdp-pill">思考 ${h.reasoningChars} 字</span>
                </div>
                <div class="st-gmdp-sec-list">${secRows}</div>
            `;
        }
    }

    const stageBEl = modalRootEl.querySelector('#st-gmdp-health-b');
    if (stageBEl) {
        const bps = ctx?.chatMetadata ? listBlueprints(ctx.chatMetadata) : [];
        const latestBp = bps[0] || null;
        const bh = inspectBlueprintHealth(latestBp, rules);
        if (!cfg.enabled || !cfg.chapterArchitectEnabled) {
            stageBEl.innerHTML = `
                <div class="st-gmdp-card-head"><span class="st-gmdp-card-title"><i class="fa-solid fa-chess-knight"></i> Stage B · 单章细纲体检</span><span class="st-gmdp-pill">已关闭</span></div>
                <div class="st-gmdp-card-sub">开启上方「单章细纲精排」后，每次发包前自动通过 SillyTavern 原生拦截器先拟定紧凑骨架（失败或跳过自动直出正文，绝不卡死发送）。</div>
            `;
        } else if (!bh.hasBlueprint) {
            stageBEl.innerHTML = `
                <div class="st-gmdp-card-head"><span class="st-gmdp-card-title"><i class="fa-solid fa-chess-knight"></i> Stage B · 单章细纲体检</span><span class="st-gmdp-pill is-warn">${escapeHtml(architectRuntime.statusText)}</span></div>
                <div class="st-gmdp-card-sub">${escapeHtml(architectRuntime.streamProgress || '发送下一条消息或重抽时将自动精排。')}</div>
            `;
        } else {
            const secRows = bh.sections.map(sec => {
                const ratio = Math.min(100, Math.round((sec.chars / Math.max(1, sec.minChars * 2.5)) * 100));
                const barCls = !sec.present ? 'is-miss' : sec.ok ? 'is-ok' : 'is-warn';
                return `
                    <div class="st-gmdp-sec-row">
                        <span class="st-gmdp-sec-name">[${escapeHtml(sec.label)}]</span>
                        <div class="st-gmdp-sec-bar-bg"><div class="st-gmdp-sec-bar-fill ${barCls}" style="width:${ratio}%"></div></div>
                        <span class="st-gmdp-sec-count">${sec.chars}字</span>
                    </div>
                `;
            }).join('');
            stageBEl.innerHTML = `
                <div class="st-gmdp-card-head">
                    <span class="st-gmdp-card-title"><i class="fa-solid fa-chess-knight"></i> Stage B · 单章细纲体检 (#${latestBp.userFloorIndex}楼)</span>
                    <span class="st-gmdp-pill ${bh.overallOk ? 'is-ok' : 'is-warn'}">${bh.overallOk ? '✓ 达标' : '! 有告警'}</span>
                </div>
                <div class="st-gmdp-pill-row">
                    <span class="st-gmdp-pill ${bh.sectionsPresent === 5 ? 'is-ok' : 'is-warn'}">栏位 ${bh.sectionsPresent}/5</span>
                    <span class="st-gmdp-pill ${bh.inIdealRange ? 'is-ok' : 'is-warn'}">${bh.chars} 字</span>
                    <span class="st-gmdp-pill">分幕 ×${bh.beatCount}</span>
                    <span class="st-gmdp-pill">思考 ${bh.reasoningChars} 字</span>
                </div>
                <div class="st-gmdp-sec-list">${secRows}</div>
            `;
        }
    }

    const effNote = getEffectiveReaderNote({ chatMetadata: ctx?.chatMetadata, settings: cfg });
    const noteBadge = modalRootEl.querySelector('#st-gmdp-note-active-badge');
    if (noteBadge) {
        const activeOn = effNote.enabled && effNote.content.trim();
        const isHigh = effNote.weight === 'high';
        noteBadge.className = `st-gmdp-pill ${activeOn ? (isHigh ? 'is-err' : 'is-warn') : ''}`;
        noteBadge.textContent = activeOn
            ? `${isHigh ? '编辑指令·高权重' : '读者便签·低权重'}（${effNote.scope === 'turn' ? '仅本轮' : '持续'} · ${effNote.content.trim().length}字）`
            : '读者便签未启用';
    }
    const ovPreset = modalRootEl.querySelector('#st-gmdp-ov-preset');
    if (ovPreset) {
        const presets = ensurePromptPresetState(cfg);
        ovPreset.innerHTML = presets.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === cfg.activePresetId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
    }

    // 3-step onboarding banner (auto-hidden once API URL & model are configured)
    const banner = modalRootEl.querySelector('#st-gmdp-onboarding-banner');
    if (banner) {
        const effective = requestSettings(ctx, cfg);
        const prof = resolveApiProfile(effective, effective.activeProfileId);
        const hasApi = Boolean(normalizeBaseUrl(prof.apiUrl) && String(prof.model || '').trim());
        banner.classList.toggle('is-hidden', hasApi);
        const s1 = banner.querySelector('[data-onb-step="1"]');
        const s2 = banner.querySelector('[data-onb-step="2"]');
        const s3 = banner.querySelector('[data-onb-step="3"]');
        if (s1) s1.classList.toggle('is-done', hasApi);
        if (s2) s2.classList.toggle('is-done', hasApi && lastApiTestOk);
        if (s3) s3.classList.toggle('is-done', Boolean(active));
    }

    // Prominent word-range alert when Stage B blueprint is enabled without target word range / macro
    const wordAlert = modalRootEl.querySelector('#st-gmdp-word-alert');
    if (wordAlert) {
        const hasWords = Number(cfg.targetMinWords) > 0 || Number(cfg.targetMaxWords) > 0 || Boolean(String(cfg.targetWordMacro || '').trim());
        const showAlert = Boolean(cfg.chapterArchitectEnabled && !hasWords);
        wordAlert.style.display = showAlert ? 'flex' : 'none';
    }
    const ovNarrBtns = modalRootEl.querySelectorAll('[data-narrative-mode]');
    const curNarr = cfg.narrativeMode === 'autopilot' ? 'autopilot' : 'immersive';
    ovNarrBtns.forEach(btn => btn.classList.toggle('is-active', btn.dataset.narrativeMode === curNarr));
    const curAudit = cfg.auditFeedbackMode === 'always' || cfg.auditFeedbackMode === 'never' ? cfg.auditFeedbackMode : 'always';
    modalRootEl.querySelectorAll('[data-audit-mode]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.auditMode === curAudit));
    const curRegen = ['adaptive', 'always', 'reuse'].includes(cfg.architectRegenMode) ? cfg.architectRegenMode : 'adaptive';
    modalRootEl.querySelectorAll('[data-arch-regen]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.archRegen === curRegen));
    const regenDescEl = modalRootEl.querySelector('#st-gmdp-arch-regen-desc');
    if (regenDescEl) {
        const rmMap = {
            adaptive: '每次生成细纲都留完整快照：Input / 上一楼正文 / 大纲 / 变量 / 世界书 / 角色卡 / 便签 / 字数 / 模式 / 预设，只要任意一项改过就必重抽；都没改就秒复用省钱省时间。',
            always: '每次重新生成或 Swipe 都强制重新撰写全新细纲，用来刷不同剧情走向。',
            reuse: '同一楼同 Input 下尽量复用已有细纲（只刷正文文笔最省 Token）。',
        };
        regenDescEl.textContent = rmMap[curRegen];
    }
    const auditDescEl = modalRootEl.querySelector('#st-gmdp-ov-audit-desc');
    if (auditDescEl) {
        const descMap = {
            auto: '仅 ≤5 分 / 高风险 / 连低时向主模型与 Stage B 发送第 1~3 条无剧透诊断。',
            always: '每轮都发完整第 1~5 条客观评价（低分发红警，高分发中性摘要，不吓模型）。',
            never: '完全不发长评，最省 Token，仅注入 <gm_director> 后台大纲。',
        };
        auditDescEl.textContent = descMap[curAudit];
    }
    renderUpdateBanner();
}

function renderReaderNoteViews(force = false) {
    const ctx = getContext();
    const cfg = getSettings();
    const chatNote = getChatReaderNote(ctx?.chatMetadata);
    const globalNote = normalizeReaderNote(cfg.globalReaderNote);

    const syncSticky = () => {
        if (!stickyEl) return;
        const isHigh = chatNote.weight === 'high';
        const en = stickyEl.querySelector('#st-gmdp-sticky-enable');
        const ta = stickyEl.querySelector('#st-gmdp-sticky-text');
        const cnt = stickyEl.querySelector('#st-gmdp-sticky-count');
        const titleEl = stickyEl.querySelector('#st-gmdp-sticky-title-text');
        const rib = stickyEl.querySelector('#st-gmdp-sticky-ribbon');
        showToggle(en, chatNote.enabled);
        if (ta && (force || document.activeElement !== ta)) ta.value = chatNote.content;
        if (cnt) cnt.textContent = `${chatNote.content.trim().length} 字`;
            if (titleEl) titleEl.textContent = isHigh ? '编辑模式 · 指定后续方向' : '读者模式 · 评论和建议';
        if (rib) {
            rib.classList.toggle('is-high', isHigh);
            rib.textContent = isHigh
                    ? '编辑模式：指定后续方向，导演优先纳入规划，并衔接事实与因果。'
                    : '读者模式：反馈不满、后续期待、角色建议或前文问题；作者会参考并按剧情决定怎么处理。';
        }
        stickyEl.classList.toggle('is-high-weight', isHigh);
        stickyEl.querySelectorAll('[data-sticky-scope]').forEach(btn => {
            btn.classList.toggle('is-active', btn.dataset.stickyScope === chatNote.scope);
        });
        stickyEl.querySelectorAll('[data-sticky-weight]').forEach(btn => {
            const match = btn.dataset.stickyWeight === chatNote.weight;
            btn.classList.toggle('is-active', match && !isHigh);
            btn.classList.toggle('is-high-active', match && isHigh);
        });
        stickyEl.classList.toggle('is-hidden', !cfg.stickyOpen);
    };
    syncSticky();
    renderPipelineStatus();
    clampFloatingEl(stickyEl);

    if (!modalRootEl) return;
    const isChatHigh = chatNote.weight === 'high';
    const ce = modalRootEl.querySelector('#st-gmdp-note-enable');
    const ct = modalRootEl.querySelector('#st-gmdp-note-text');
    const cc = modalRootEl.querySelector('#st-gmdp-note-count');
    const mainRib = modalRootEl.querySelector('#st-gmdp-note-ribbon');
    const prevTitle = modalRootEl.querySelector('#st-gmdp-note-preview-title');
    showToggle(ce, chatNote.enabled);
    if (ct && (force || document.activeElement !== ct)) ct.value = chatNote.content;
    if (cc) cc.textContent = `${chatNote.content.trim().length} 字`;
    if (mainRib) {
        mainRib.classList.toggle('is-high', isChatHigh);
        mainRib.innerHTML = isChatHigh
            ? '<i class="fa-solid fa-gavel"></i><span><strong>编辑模式：指定后续方向</strong>。明确写出希望安排或调整的内容，导演会优先纳入后续规划；实际落笔仍会衔接既有事实、人物动机和因果。</span>'
            : '<i class="fa-solid fa-feather"></i><span><strong>读者模式：评论和提建议</strong>。可反馈哪里不满、后续想看什么、希望增加什么角色或补好前文；作者会参考，也可结合剧情节奏决定如何处理。</span>';
    }
    modalRootEl.querySelectorAll('[data-note-scope]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.noteScope === chatNote.scope);
    });
    modalRootEl.querySelectorAll('[data-note-weight]').forEach(btn => {
        const match = btn.dataset.noteWeight === chatNote.weight;
        btn.classList.toggle('is-active', match && !isChatHigh);
        btn.classList.toggle('is-high-active', match && isChatHigh);
    });

    const isGlobalHigh = globalNote.weight === 'high';
    const ge = modalRootEl.querySelector('#st-gmdp-gnote-enable');
    const gt = modalRootEl.querySelector('#st-gmdp-gnote-text');
    showToggle(ge, globalNote.enabled);
    if (gt && document.activeElement !== gt) gt.value = globalNote.content;
    modalRootEl.querySelectorAll('[data-gnote-weight]').forEach(btn => {
        const match = btn.dataset.gnoteWeight === globalNote.weight;
        btn.classList.toggle('is-active', match && !isGlobalHigh);
        btn.classList.toggle('is-high-active', match && isGlobalHigh);
    });

    const prev = modalRootEl.querySelector('#st-gmdp-note-preview');
    if (prev) {
        const eff = getEffectiveReaderNote({ chatMetadata: ctx?.chatMetadata, settings: cfg });
        const preset = getActivePromptPreset(cfg);
        if (prevTitle) prevTitle.textContent = `实际发送的${eff.weight === 'high' ? '高权重编辑指令' : '低权重读者便签'}拼接预览`;
        prev.textContent = formatReaderFeedbackBlock(eff, {
            wrapperHeader: preset?.wrappers?.readerNoteHeader || '',
            editorWrapperHeader: preset?.wrappers?.editorNoteHeader || '',
        }) || '（当前未启用或内容为空，不会发送任何留言板内容）';
    }
}

function ensureEditableActivePreset(cfg = getSettings()) {
    const res = getEditablePresetSlot(cfg);
    if (res.forked) {
        showTopToast(
            'ready',
            '已自动另存为独立自定义预设',
            `内置原版保持纯净，今后更新绝不会覆盖你的修改（随时可点「一键恢复原版」）`,
            { autoHideMs: 4200 },
        );
    }
    return res;
}

function renderPresetsPane() {
    if (!modalRootEl) return;
    const cfg = getSettings();
    const presets = ensurePromptPresetState(cfg);
    const active = getActivePromptPreset(cfg);
    const sel = modalRootEl.querySelector('#st-gmdp-preset-select');
    if (sel) {
        sel.innerHTML = presets.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === active.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
    }
    const desc = modalRootEl.querySelector('#st-gmdp-preset-desc');
    if (desc) desc.textContent = active.description || '';
    const resetBtn = modalRootEl.querySelector('#st-gmdp-preset-reset');
    if (resetBtn) {
        if (active.builtin) {
            resetBtn.textContent = '重置原版';
            resetBtn.title = '将该内置预设恢复为出厂默认原文';
        } else if (active.basedOnBuiltinId && resetBuiltinPresetById(active.basedOnBuiltinId)) {
            resetBtn.textContent = '一键恢复原版';
            resetBtn.title = '立即切回对应的干净内置原版（你的自定义副本会保留）';
        } else {
            resetBtn.textContent = '切回默认原版';
            resetBtn.title = '立即切回「商业连载均衡版」原版（你的自定义预设会保留）';
        }
    }

    const contract = checkPresetContract(active);
    const pillRow = modalRootEl.querySelector('#st-gmdp-preset-contract');
    if (pillRow) {
        const checks = presetGroup === 'stageB' ? contract.bChecks : contract.aChecks;
        pillRow.innerHTML = `
            <span class="st-gmdp-pill">Stage A ${contract.stageAChars} 字</span>
            <span class="st-gmdp-pill">Stage B ${contract.stageBChars} 字</span>
            ${presetGroup === 'wrappers' ? '' : checks.map(c => `<span class="st-gmdp-pill ${c.ok ? 'is-ok' : 'is-err'}">${c.ok ? '✓' : '✗'} ${escapeHtml(c.token)}</span>`).join('')}
        `;
    }

    modalRootEl.querySelectorAll('[data-preset-group]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.presetGroup === presetGroup);
    });

    const modListEl = modalRootEl.querySelector('#st-gmdp-mod-list');
    const editorEl = modalRootEl.querySelector('#st-gmdp-mod-editor');
    if (!modListEl || !editorEl) return;

    if (presetGroup === 'wrappers') {
        const keys = [
            { id: 'directorHeader', name: 'Stage A 注入头契约' },
            { id: 'blueprintHeader', name: 'Stage B 细纲注入头' },
            { id: 'redAlertHeader', name: '低分红警提示头' },
            { id: 'readerNoteHeader', name: '低权重 · 读者留言板说明' },
            { id: 'editorNoteHeader', name: '高权重 · 编辑指令说明' },
            { id: 'bookScaleHeader', name: '全书体量标尺说明' },
        ];
        if (!keys.some(k => k.id === selectedModuleId)) selectedModuleId = keys[0].id;
        const curKey = keys.find(k => k.id === selectedModuleId) || keys[0];
        modListEl.innerHTML = keys.map(k => `
            <div class="st-gmdp-mod-item ${k.id === curKey.id ? 'is-selected' : ''}" data-wrap-id="${escapeHtml(k.id)}">
                <span class="st-gmdp-mod-name">${escapeHtml(k.name)}</span>
            </div>
        `).join('');
        modListEl.querySelectorAll('[data-wrap-id]').forEach(el => {
            el.addEventListener('click', () => { selectedModuleId = el.dataset.wrapId; renderPresetsPane(); });
        });
        const curVal = active.wrappers?.[curKey.id] ?? DEFAULT_WRAPPERS[curKey.id] ?? '';
        const readonlyNote = active.builtin
            ? '<div class="st-gmdp-lowweight-ribbon"><i class="fa-solid fa-shield-halved"></i> 内置原版受只读保护：保存改动时会自动另存为独立自定义副本，永远不会覆盖原版，升级无痛保留。</div>'
            : '';
        editorEl.innerHTML = `
            ${readonlyNote}
            <div class="st-gmdp-field">
                <label>正在编辑包装模板：${escapeHtml(curKey.name)}</label>
                <textarea class="st-gmdp-textarea st-gmdp-textarea-mono" id="st-gmdp-wrap-textarea">${escapeHtml(curVal)}</textarea>
            </div>
            <div class="st-gmdp-btn-row">
                <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" id="st-gmdp-wrap-save">${active.builtin ? '另存为副本并保存' : '保存模板'}</button>
                <button type="button" class="st-gmdp-btn" id="st-gmdp-wrap-reset">还原默认文案</button>
            </div>
        `;
        editorEl.querySelector('#st-gmdp-wrap-save')?.addEventListener('click', () => {
            const val = editorEl.querySelector('#st-gmdp-wrap-textarea').value;
            const { preset: targetPreset, forked } = ensureEditableActivePreset(getSettings());
            if (!targetPreset.wrappers) targetPreset.wrappers = { ...DEFAULT_WRAPPERS };
            targetPreset.wrappers[curKey.id] = val;
            saveSettings();
            applyExtensionPrompt(null);
            renderReaderNoteViews();
            renderPresetsPane();
            if (!forked) showTopToast('ready', '已保存包装模板', curKey.name, { autoHideMs: 2200 });
        });
        editorEl.querySelector('#st-gmdp-wrap-reset')?.addEventListener('click', () => {
            if (active.builtin) {
                showTopToast('ready', '当前已是内置原版', '无需还原包装模板', { autoHideMs: 2200 });
                return;
            }
            const { preset: targetPreset } = ensureEditableActivePreset(getSettings());
            if (!targetPreset.wrappers) targetPreset.wrappers = { ...DEFAULT_WRAPPERS };
            targetPreset.wrappers[curKey.id] = DEFAULT_WRAPPERS[curKey.id] || '';
            saveSettings();
            renderPresetsPane();
        });
        return;
    }

    const list = Array.isArray(active[presetGroup]) ? active[presetGroup] : [];
    if (list.length > 0 && !list.some(m => m.id === selectedModuleId)) selectedModuleId = list[0].id;
    const curMod = list.find(m => m.id === selectedModuleId) || null;

    modListEl.innerHTML = list.map((m, idx) => `
        <div class="st-gmdp-mod-item ${m.id === selectedModuleId ? 'is-selected' : ''} ${m.enabled === false ? 'is-disabled' : ''}" data-mod-id="${escapeHtml(m.id)}">
            <input type="checkbox" ${m.enabled !== false ? 'checked' : ''} data-mod-toggle="${escapeHtml(m.id)}" title="启用/停用该模块" />
            <span class="st-gmdp-mod-name" title="${escapeHtml(m.name)}">${m.locked ? '◈ ' : ''}${escapeHtml(m.name)}</span>
            <span class="st-gmdp-mod-actions">
                <button type="button" class="st-gmdp-icon-btn" data-mod-move="-1" data-mod-idx="${idx}" title="上移">↑</button>
                <button type="button" class="st-gmdp-icon-btn" data-mod-move="1" data-mod-idx="${idx}" title="下移">↓</button>
            </span>
        </div>
    `).join('');

    modListEl.querySelectorAll('[data-mod-id]').forEach(el => {
        el.addEventListener('click', e => {
            if (e.target.closest('input') || e.target.closest('button')) return;
            selectedModuleId = el.dataset.modId;
            renderPresetsPane();
        });
    });
    modListEl.querySelectorAll('[data-mod-toggle]').forEach(cb => {
        cb.addEventListener('change', () => {
            const modId = cb.dataset.modToggle;
            const checked = cb.checked;
            const { preset: targetPreset } = ensureEditableActivePreset(getSettings());
            const targetList = Array.isArray(targetPreset[presetGroup]) ? targetPreset[presetGroup] : [];
            const target = targetList.find(m => m.id === modId);
            if (!target) return;
            target.enabled = checked;
            saveSettings();
            renderPresetsPane();
        });
    });
    modListEl.querySelectorAll('[data-mod-move]').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.modIdx);
            const delta = Number(btn.dataset.modMove);
            const { preset: targetPreset } = ensureEditableActivePreset(getSettings());
            const targetList = Array.isArray(targetPreset[presetGroup]) ? targetPreset[presetGroup] : [];
            const next = idx + delta;
            if (next < 0 || next >= targetList.length) return;
            const [item] = targetList.splice(idx, 1);
            targetList.splice(next, 0, item);
            saveSettings();
            renderPresetsPane();
        });
    });

    if (!curMod) {
        editorEl.innerHTML = '<div class="st-gmdp-card-sub">点击「新增模块」创建自定义提示词条目。</div>';
        return;
    }

    const builtinGuard = active.builtin
        ? '<div class="st-gmdp-lowweight-ribbon"><i class="fa-solid fa-shield-halved"></i> 内置原版受只读保护：保存改动/开关/排序/删增时会自动另存为独立自定义副本，原版永远保持干净，每次更新绝不冲掉你的魔改。</div>'
        : '';
    editorEl.innerHTML = `
        ${builtinGuard}
        <div class="st-gmdp-field">
            <label>模块名称</label>
            <input type="text" id="st-gmdp-mod-name-input" value="${escapeHtml(curMod.name)}" />
        </div>
        ${curMod.contractHint ? `<div class="st-gmdp-lowweight-ribbon"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(curMod.contractHint)}</div>` : ''}
        <div class="st-gmdp-field">
            <label>模块正文（支持 {{user}} 等酒馆原生宏，保存后下轮即时生效）</label>
            <textarea class="st-gmdp-textarea st-gmdp-textarea-mono" id="st-gmdp-mod-content-input">${escapeHtml(curMod.content)}</textarea>
        </div>
        <div class="st-gmdp-btn-row" style="justify-content:space-between;">
            <div class="st-gmdp-btn-row">
                <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" id="st-gmdp-mod-save">${active.builtin ? '另存为副本并保存' : '保存模块'}</button>
                <button type="button" class="st-gmdp-btn" id="st-gmdp-mod-preview">预览完整 System Prompt</button>
            </div>
            <button type="button" class="st-gmdp-btn st-gmdp-btn-danger st-gmdp-btn-sm" id="st-gmdp-mod-del">删除此模块</button>
        </div>
    `;

    editorEl.querySelector('#st-gmdp-mod-save')?.addEventListener('click', () => {
        const nextName = editorEl.querySelector('#st-gmdp-mod-name-input').value.trim() || curMod.name;
        const nextContent = editorEl.querySelector('#st-gmdp-mod-content-input').value;
        const { preset: targetPreset, forked } = ensureEditableActivePreset(getSettings());
        const targetList = Array.isArray(targetPreset[presetGroup]) ? targetPreset[presetGroup] : [];
        const target = targetList.find(m => m.id === curMod.id);
        if (target) {
            target.name = nextName;
            target.content = nextContent;
        }
        saveSettings();
        renderPresetsPane();
        if (!forked) showTopToast('ready', '提示词模块已保存', nextName, { autoHideMs: 2200 });
    });
    editorEl.querySelector('#st-gmdp-mod-del')?.addEventListener('click', () => {
        const { preset: targetPreset } = ensureEditableActivePreset(getSettings());
        const targetList = Array.isArray(targetPreset[presetGroup]) ? targetPreset[presetGroup] : [];
        const idx = targetList.findIndex(m => m.id === curMod.id);
        if (idx >= 0) targetList.splice(idx, 1);
        selectedModuleId = targetList[0]?.id || '';
        saveSettings();
        renderPresetsPane();
    });
    editorEl.querySelector('#st-gmdp-mod-preview')?.addEventListener('click', () => {
        const assembled = assemblePresetSystemPrompt(active, presetGroup);
        showTextPreviewDialog(`完整 ${presetGroup === 'stageA' ? 'Stage A' : 'Stage B'} System Prompt 预览（${assembled.length} 字）`, assembled);
    });
}

function showTextPreviewDialog(title, text) {
    document.getElementById('st-gmdp-confirm-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.id = 'st-gmdp-confirm-backdrop';
    bd.className = getSettings().theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark';
    bd.innerHTML = `
        <div class="st-gmdp-dialog" role="dialog" aria-modal="true">
            <h4>${escapeHtml(title)}</h4>
            <pre class="st-gmdp-readonly-pre" style="max-height:56vh;">${escapeHtml(text)}</pre>
            <div class="st-gmdp-btn-row" style="justify-content:flex-end;">
                <button type="button" class="st-gmdp-btn" data-act="close">关闭</button>
            </div>
        </div>
    `;
    bd.addEventListener('click', e => { if (e.target === bd || e.target.closest('[data-act="close"]')) bd.remove(); });
    document.body.appendChild(bd);
}

function renderSpoilerArea() {
    if (!modalRootEl) return;
    const area = modalRootEl.querySelector('#st-gmdp-spoiler-area');
    if (!area) return;
    if (!spoilerUnlocked) {
        area.innerHTML = `
            <div class="st-gmdp-spoiler-vault">
                <i class="fa-solid fa-lock" style="font-size:28px;color:var(--gmdp-warn);"></i>
                <div style="font-family:var(--gmdp-serif);font-size:16px;font-weight:600;">剧透内容已上锁</div>
                <div class="st-gmdp-card-sub" style="max-width:440px;">未揭露的幕后阴谋、[X/Y] 外部时钟、深审报告与原生思考链默认完全隐藏；关闭窗口或切换聊天后自动重锁。</div>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" id="st-gmdp-unlock-btn"><i class="fa-solid fa-lock-open"></i> 解锁查看后台笔记</button>
            </div>
        `;
        area.querySelector('#st-gmdp-unlock-btn')?.addEventListener('click', showSpoilerConfirm);
        return;
    }

    const ctx = getContext();
    const snaps = listSnapshots(ctx?.chatMetadata);
    if (snaps.length > 0 && !snaps.some(s => s.key === selectedSnapshotKey)) selectedSnapshotKey = snaps[0].key;
    const cur = snaps.find(s => s.key === selectedSnapshotKey) || null;
    const bps = listBlueprints(ctx?.chatMetadata);
    if (bps.length > 0 && !bps.some(b => b.key === selectedBlueprintKey)) selectedBlueprintKey = bps[0].key;
    const curBp = bps.find(b => b.key === selectedBlueprintKey) || null;

    area.innerHTML = `
        <div class="st-gmdp-card">
            <div class="st-gmdp-card-head">
                <span class="st-gmdp-badge is-warn"><i class="fa-solid fa-lock-open"></i> 剧透视图已临时解锁</span>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-lock-btn"><i class="fa-solid fa-lock"></i> 立即上锁</button>
            </div>
            ${bps.length === 0 ? '' : `
                <div class="st-gmdp-field">
                    <label>Stage B · 单章细纲 &lt;chapter_blueprint&gt;</label>
                    <select id="st-gmdp-bp-select">${bps.map(b => `<option value="${escapeHtml(b.key)}" ${b.key === selectedBlueprintKey ? 'selected' : ''}>#${b.userFloorIndex}楼 · ${b.blueprintText.length}字</option>`).join('')}</select>
                    <textarea class="st-gmdp-textarea" id="st-gmdp-bp-editor">${escapeHtml(curBp?.blueprintText || '')}</textarea>
                    <div class="st-gmdp-btn-row"><button type="button" class="st-gmdp-btn st-gmdp-btn-primary st-gmdp-btn-sm" id="st-gmdp-save-bp">保存细纲修改</button></div>
                </div>
            `}
            ${snaps.length === 0 ? '<div class="st-gmdp-card-sub">当前聊天尚无宏观导演快照。</div>' : `
                <div class="st-gmdp-field">
                    <label>Stage A · 宏观导演快照 &lt;gm_director&gt;</label>
                    <select id="st-gmdp-snap-select">${snaps.map(s => `<option value="${escapeHtml(s.key)}" ${s.key === selectedSnapshotKey ? 'selected' : ''}>#${s.floorIndex}楼 · ${s.appealScore ?? '—'}/10 · ${escapeHtml(VERDICT_LABELS[s.verdict] || s.verdict)}</option>`).join('')}</select>
                    <textarea class="st-gmdp-textarea" id="st-gmdp-dir-editor">${escapeHtml(cur?.directorText || '')}</textarea>
                    <div class="st-gmdp-btn-row"><button type="button" class="st-gmdp-btn st-gmdp-btn-primary st-gmdp-btn-sm" id="st-gmdp-save-dir">保存导演笔记修改</button></div>
                </div>
                <div class="st-gmdp-field">
                    <label>Layer 1 · &lt;director_audit&gt; 冷眼深审（0 字注入主模型）</label>
                    <pre class="st-gmdp-readonly-pre">${escapeHtml(cur?.auditText || '（无审计文本）')}</pre>
                </div>
                ${cur?.reasoningText ? `<details><summary style="cursor:pointer;font-size:12px;color:var(--gmdp-ink-dim);">展开 Stage A 原生思考链（${cur.reasoningText.length} 字）</summary><pre class="st-gmdp-readonly-pre" style="margin-top:6px;">${escapeHtml(cur.reasoningText)}</pre></details>` : ''}
            `}
        </div>
    `;

    area.querySelector('#st-gmdp-lock-btn')?.addEventListener('click', lockSpoilers);
    area.querySelector('#st-gmdp-bp-select')?.addEventListener('change', e => { selectedBlueprintKey = e.target.value; renderSpoilerArea(); });
    area.querySelector('#st-gmdp-snap-select')?.addEventListener('change', e => { selectedSnapshotKey = e.target.value; renderSpoilerArea(); });
    area.querySelector('#st-gmdp-save-bp')?.addEventListener('click', async () => {
        if (!curBp) return;
        const val = area.querySelector('#st-gmdp-bp-editor').value.trim();
        if (!val) return;
        saveBlueprint(ctx.chatMetadata, { ...curBp, blueprintText: val, manualEdited: true });
        await saveChatMeta();
        applyExtensionPrompt(null);
        showTopToast('ready', '已保存细纲手改', `#${curBp.userFloorIndex}楼`, { autoHideMs: 2200 });
    });
    area.querySelector('#st-gmdp-save-dir')?.addEventListener('click', async () => {
        if (!cur) return;
        const val = area.querySelector('#st-gmdp-dir-editor').value.trim();
        if (!val) return;
        saveSnapshot(ctx.chatMetadata, { ...cur, directorText: val, manualEdited: true });
        await saveChatMeta();
        applyExtensionPrompt(null);
        renderOverviewAndOrb();
        showTopToast('ready', '已保存导演笔记手改', `#${cur.floorIndex}楼`, { autoHideMs: 2200 });
    });
}

function showSpoilerConfirm() {
    document.getElementById('st-gmdp-confirm-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.id = 'st-gmdp-confirm-backdrop';
    bd.className = getSettings().theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark';
    bd.innerHTML = `
        <div class="st-gmdp-dialog" role="dialog" aria-modal="true" style="max-width:440px;">
            <h4><i class="fa-solid fa-triangle-exclamation"></i> 剧透确认</h4>
            <p>即将展示未揭露的幕后设定、外部时钟、深审报告与后续构思。<strong>确认要解锁查看吗？</strong></p>
            <div class="st-gmdp-btn-row" style="justify-content:flex-end;">
                <button type="button" class="st-gmdp-btn" data-act="cancel">保持锁定</button>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" data-act="confirm">确认解锁</button>
            </div>
        </div>
    `;
    bd.addEventListener('click', e => { if (e.target === bd || e.target.closest('[data-act="cancel"]')) bd.remove(); });
    bd.querySelector('[data-act="confirm"]')?.addEventListener('click', () => { spoilerUnlocked = true; bd.remove(); renderSpoilerArea(); });
    document.body.appendChild(bd);
}

function lockSpoilers() {
    if (!spoilerUnlocked) return;
    spoilerUnlocked = false;
    renderSpoilerArea();
}

function showTextCopyDialog(title, desc, text) {
    document.getElementById('st-gmdp-confirm-backdrop')?.remove();
    const bd = document.createElement('div');
    bd.id = 'st-gmdp-confirm-backdrop';
    bd.innerHTML = `
        <div class="st-gmdp-dialog">
            <h4>${escapeHtml(title)}</h4>
            <p>${escapeHtml(desc)}</p>
            <textarea class="st-gmdp-textarea st-gmdp-textarea-mono" id="st-gmdp-diag-box" readonly>${escapeHtml(text)}</textarea>
            <div class="st-gmdp-btn-row" style="justify-content:flex-end;">
                <button type="button" class="st-gmdp-btn" id="st-gmdp-dialog-cancel">关闭</button>
            </div>
        </div>
    `;
    document.body.appendChild(bd);
    const box = bd.querySelector('#st-gmdp-diag-box');
    if (box) { box.focus(); box.select(); }
    bd.querySelector('#st-gmdp-dialog-cancel')?.addEventListener('click', () => bd.remove());
    bd.addEventListener('click', e => { if (e.target === bd) bd.remove(); });
}

async function copyDiagnosticReport() {
    const text = buildSanitizedDiagnosticReport(getContext(), getSettings());
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            showTopToast('ready', '已复制脱敏诊断报告', '已剥离 API Key 与全部剧情/留言原文', { autoHideMs: 3600 });
            return;
        }
    } catch { /* fall through to manual dialog */ }
    showTextCopyDialog('脱敏诊断报告（请全选复制）', '浏览器未允许自动写入剪贴板。此报告已自动剥离 API Key、请求头密钥与正文/留言原文。', text);
}

function downloadFile(filename, content, mime = 'application/json') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportSafeSettingsJson(cfg) {
    const clone = structuredClone(cfg);
    // Strip ALL API keys & custom headers before exporting!
    if (Array.isArray(clone.apiProfiles)) {
        clone.apiProfiles = clone.apiProfiles
            .filter(p => p && typeof p === 'object')
            .map(p => ({ ...p, apiKey: '', extraHeadersJson: '' }));
    }
    delete clone.apiKey;
    return JSON.stringify({ format: 'st-gm-director-settings', version: APP_VERSION, settings: clone }, null, 2);
}

function setActiveTab(tab) {
    activeTab = tab;
    if (!modalRootEl) return;
    modalRootEl.querySelectorAll('.st-gmdp-nav-btn').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
    modalRootEl.querySelectorAll('.st-gmdp-pane').forEach(p => p.classList.toggle('is-active', p.dataset.pane === tab));
    const stage = modalRootEl.querySelector('.st-gmdp-stage');
    if (stage) stage.scrollTop = 0;
    const rail = modalRootEl.querySelector('.st-gmdp-rail');
    const selected = rail?.querySelector('.is-active');
    if (selected && rail.scrollWidth > rail.clientWidth) {
        rail.scrollLeft += selected.getBoundingClientRect().left - rail.getBoundingClientRect().left - 10;
    }
    if (tab === 'overview') renderOverviewAndOrb();
    if (tab === 'notes') renderReaderNoteViews();
    if (tab === 'presets') renderPresetsPane();
    if (tab === 'spoiler') renderSpoilerArea();
}

const updateState = {
    checked: false,
    checking: false,
    hasUpdate: false,
    remoteVersion: '',
    updating: false,
    updated: false,
    shortCommitHash: '',
    error: '',
    promptDismissedVersion: '',
};

function closeUpdatePromptModal() {
    if (typeof document === 'undefined') return;
    document.getElementById('st-gmdp-update-modal-backdrop')?.remove();
}

function renderUpdatePromptModal() {
    if (!edition.updates || typeof document === 'undefined') return;
    const bd = document.getElementById('st-gmdp-update-modal-backdrop');
    if (!bd) return;
    if (!updateState.hasUpdate && !updateState.updated) {
        bd.remove();
        return;
    }
    const cfg = getSettings();
    bd.className = cfg.theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark';
    const ver = escapeHtml(updateState.remoteVersion || '');
    const curVer = escapeHtml(APP_VERSION);
    const errHtml = updateState.error
        ? `<div class="st-gmdp-update-modal-err">${escapeHtml(updateState.error)}</div>`
        : '';

    if (updateState.updated) {
        bd.innerHTML = `
            <div class="st-gmdp-update-modal" role="dialog" aria-modal="true" aria-labelledby="st-gmdp-upd-title">
                <div class="st-gmdp-update-modal-head">
                    <div class="st-gmdp-update-modal-icon is-done"><i class="fa-solid fa-circle-check"></i></div>
                    <div>
                        <div class="st-gmdp-update-modal-title" id="st-gmdp-upd-title">已更新到 v${ver}</div>
                        <div class="st-gmdp-update-modal-ver">原版本 v${curVer}${updateState.shortCommitHash ? ` · 提交 ${escapeHtml(updateState.shortCommitHash)}` : ''}</div>
                    </div>
                </div>
                <div class="st-gmdp-update-modal-body">新版代码已经下载完成。<strong>是否立即刷新页面</strong>让新版本生效？（不会自动强刷，避免打断当前对话。）</div>
                <div class="st-gmdp-update-modal-actions">
                    <button type="button" class="st-gmdp-btn" data-upd-action="later">稍后手动刷新</button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" data-upd-action="reload"><i class="fa-solid fa-rotate-right"></i> 立即刷新页面</button>
                </div>
            </div>
        `;
    } else if (updateState.updating) {
        bd.innerHTML = `
            <div class="st-gmdp-update-modal" role="dialog" aria-modal="true" aria-labelledby="st-gmdp-upd-title">
                <div class="st-gmdp-update-modal-head">
                    <div class="st-gmdp-update-modal-icon"><i class="fa-solid fa-spinner fa-spin"></i></div>
                    <div>
                        <div class="st-gmdp-update-modal-title" id="st-gmdp-upd-title">正在更新到 v${ver}…</div>
                        <div class="st-gmdp-update-modal-ver">v${curVer} → v${ver}</div>
                    </div>
                </div>
                <div class="st-gmdp-update-modal-body">正在通过酒馆官方接口拉取最新版本，请稍等几秒…</div>
            </div>
        `;
    } else {
        bd.innerHTML = `
            <div class="st-gmdp-update-modal" role="dialog" aria-modal="true" aria-labelledby="st-gmdp-upd-title">
                <div class="st-gmdp-update-modal-head">
                    <div class="st-gmdp-update-modal-icon"><i class="fa-solid fa-cloud-arrow-down"></i></div>
                    <div>
                        <div class="st-gmdp-update-modal-title" id="st-gmdp-upd-title">发现追更总编新版本 v${ver}</div>
                        <div class="st-gmdp-update-modal-ver">当前版本 v${curVer} → 最新版本 v${ver}</div>
                    </div>
                </div>
                <div class="st-gmdp-update-modal-body">要不要现在一键更新？更新过程会调用酒馆官方接口，完成后会再次询问是否刷新页面，<strong>绝不会强刷打断你的聊天</strong>。</div>
                ${errHtml}
                <div class="st-gmdp-update-modal-actions">
                    <button type="button" class="st-gmdp-btn" data-upd-action="skip">跳过此版本</button>
                    <button type="button" class="st-gmdp-btn" data-upd-action="later">稍后提醒</button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" data-upd-action="update"><i class="fa-solid fa-cloud-arrow-down"></i> ${updateState.error ? '重试更新' : '立即更新'}</button>
                </div>
            </div>
        `;
    }

    bd.querySelector('[data-upd-action="update"]')?.addEventListener('click', () => { void handleOneClickUpdate(); });
    bd.querySelector('[data-upd-action="reload"]')?.addEventListener('click', () => {
        if (typeof window !== 'undefined' && window.location) window.location.reload();
    });
    bd.querySelector('[data-upd-action="later"]')?.addEventListener('click', () => {
        updateState.promptDismissedVersion = updateState.remoteVersion;
        closeUpdatePromptModal();
    });
    bd.querySelector('[data-upd-action="skip"]')?.addEventListener('click', () => {
        const s = getSettings();
        s.ignoredUpdateVersion = updateState.remoteVersion;
        saveSettings();
        updateState.promptDismissedVersion = updateState.remoteVersion;
        closeUpdatePromptModal();
        showTopToast('ready', `已跳过 v${updateState.remoteVersion}`, '发布更高版本时会再次提醒', { autoHideMs: 3200 });
    });
}

function showUpdatePromptModal({ force = false } = {}) {
    if (!edition.updates || typeof document === 'undefined' || !document.body) return false;
    if (!updateState.hasUpdate && !updateState.updated) return false;
    const ver = String(updateState.remoteVersion || '').trim();
    if (!ver) return false;
    if (!force && !updateState.updated) {
        const ignored = String(getSettings().ignoredUpdateVersion || '').trim();
        if (ignored && ignored === ver) return false;
        if (updateState.promptDismissedVersion === ver) return false;
    }
    let bd = document.getElementById('st-gmdp-update-modal-backdrop');
    if (!bd) {
        bd = document.createElement('div');
        bd.id = 'st-gmdp-update-modal-backdrop';
        bd.addEventListener('click', e => {
            if (e.target === bd && !updateState.updating) {
                updateState.promptDismissedVersion = updateState.remoteVersion;
                closeUpdatePromptModal();
            }
        });
        document.body.appendChild(bd);
    }
    renderUpdatePromptModal();
    return true;
}

function renderUpdateBanner() {
    const show = Boolean(updateState.hasUpdate || updateState.updated);
    const orbDot = orbWrapEl?.querySelector('#st-gmdp-orb-update-dot') || document.getElementById('st-gmdp-orb-update-dot');
    if (orbDot) {
        orbDot.classList.toggle('is-hidden', !show);
        orbDot.classList.toggle('is-done', updateState.updated);
        orbDot.title = updateState.updated ? '已更新，点击刷新页面' : `发现新版本 v${updateState.remoteVersion}`;
    }
    renderUpdatePromptModal();
    if (!modalRootEl) return;
    const checkBtn = modalRootEl.querySelector('#st-gmdp-update-check-btn');
    if (checkBtn) {
        checkBtn.disabled = updateState.checking;
        checkBtn.innerHTML = updateState.checking
            ? '<i class="fa-solid fa-spinner fa-spin"></i> 检查中'
            : '<i class="fa-solid fa-rotate"></i> 检查更新';
    }
    const banner = modalRootEl.querySelector('#st-gmdp-update-banner');
    const pill = modalRootEl.querySelector('#st-gmdp-update-pill');
    if (pill) {
        pill.classList.toggle('is-hidden', !show);
        pill.textContent = updateState.updated ? '已更新 · 点刷新' : `新版本 v${updateState.remoteVersion}`;
    }
    if (!banner) return;
    banner.classList.toggle('is-hidden', !show);
    banner.classList.toggle('is-done', updateState.updated);
    if (!show) return;
    const textEl = banner.querySelector('#st-gmdp-update-text');
    const btnEl = banner.querySelector('#st-gmdp-update-btn');
    if (updateState.updated) {
        if (textEl) textEl.innerHTML = `<strong>已更新到 v${escapeHtml(updateState.remoteVersion)}</strong>${updateState.shortCommitHash ? `（<code>${escapeHtml(updateState.shortCommitHash)}</code>）` : ''}，刷新页面后生效（不会自动强刷打断聊天）。`;
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = '<i class="fa-solid fa-rotate-right"></i> 立即刷新页面';
            btnEl.dataset.action = 'reload';
        }
    } else if (updateState.updating) {
        if (textEl) textEl.innerHTML = `正在拉取 <strong>v${escapeHtml(updateState.remoteVersion)}</strong> 更新…`;
        if (btnEl) {
            btnEl.disabled = true;
            btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 更新中…';
        }
    } else {
        const errHint = updateState.error ? `<div style="font-size:11.5px;color:var(--gmdp-err);margin-top:3px;">${escapeHtml(updateState.error)}</div>` : '';
        if (textEl) textEl.innerHTML = `<strong>发现新版本 v${escapeHtml(updateState.remoteVersion)}</strong>（当前 v${escapeHtml(APP_VERSION)}），无需再去扩展栏翻找，点右侧即可一键升级。${errHint}`;
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = '<i class="fa-solid fa-cloud-arrow-down"></i> 立即更新';
            btnEl.dataset.action = 'update';
        }
    }
}

async function maybeCheckForUpdate(force = false, { promptOnUpdate = false, forcePrompt = false } = {}) {
    if (!edition.updates) return { ok: false, error: 'updates_disabled' };
    if (updateState.checking) return { ok: false, error: 'check_in_progress' };
    if (updateState.updated) {
        if (promptOnUpdate) showUpdatePromptModal({ force: forcePrompt });
        return { ok: true, updated: true, hasUpdate: false, remoteVersion: updateState.remoteVersion };
    }
    updateState.checking = true;
    renderUpdateBanner();
    try {
        const res = await checkRemoteUpdate({ currentVersion: APP_VERSION, force });
        updateState.checked = true;
        if (res?.ok) {
            updateState.remoteVersion = res.remoteVersion;
            updateState.hasUpdate = Boolean(res.hasUpdate);
            updateState.error = '';
            if (res.hasUpdate && promptOnUpdate) {
                showUpdatePromptModal({ force: forcePrompt });
            }
        } else {
            updateState.error = res?.error || '检查失败';
        }
        return res;
    } catch (err) {
        updateState.error = String(err?.message || err);
        return { ok: false, error: updateState.error };
    } finally {
        updateState.checking = false;
        renderUpdateBanner();
    }
}

async function handleManualUpdateCheck() {
    const res = await maybeCheckForUpdate(true, { promptOnUpdate: true, forcePrompt: true });
    if (res?.updated) {
        showTopToast('ready', `更新 v${res.remoteVersion} 已拉取`, '刷新页面后生效', { autoHideMs: 4500 });
    } else if (res?.ok && res.hasUpdate) {
        showTopToast('ready', `发现新版本 v${res.remoteVersion}`, `当前 v${APP_VERSION} · 可在弹窗内一键更新`, { autoHideMs: 6000 });
    } else if (res?.ok) {
        showTopToast('ready', '已是最新版本', `当前版本 v${APP_VERSION}`, { autoHideMs: 3500 });
    } else {
        showTopToast('error', '检查更新失败', String(res?.error || '网络暂不可用').slice(0, 90), { autoHideMs: 5000 });
    }
}

async function handleOneClickUpdate() {
    if (!edition.updates) return;
    if (updateState.updated) {
        if (typeof window !== 'undefined' && window.location) window.location.reload();
        return;
    }
    if (updateState.updating) return;
    updateState.updating = true;
    updateState.error = '';
    renderUpdateBanner();
    try {
        const extName = detectExtensionFolderName(import.meta.url);
        const res = await triggerExtensionUpdate({
            extensionName: extName,
            getRequestHeaders: getContext()?.getRequestHeaders,
        });
        if (res.ok) {
            updateState.updated = true;
            updateState.hasUpdate = false;
            updateState.shortCommitHash = res.shortCommitHash || '';
            showTopToast('ready', `已更新至 v${updateState.remoteVersion}`, '点击横幅或按 Ctrl+F5 刷新生效', { autoHideMs: 6000 });
        } else {
            updateState.error = res.error || '更新失败，请在酒馆扩展面板手动点更新。';
            showTopToast('error', '自动更新失败', updateState.error.slice(0, 64), { autoHideMs: 6000 });
        }
    } finally {
        updateState.updating = false;
        renderUpdateBanner();
    }
}

function openModal(tab = 'overview') {
    if (!modalRootEl) mountFloatingModal();
    modalOpen = true;
    applyThemeClass();
    modalRootEl.classList.remove('is-hidden');
    setActiveTab(tab);
    renderUpdateBanner();
    void maybeCheckForUpdate(true, { promptOnUpdate: true });
    const cfg = getSettings();
    if (!cfg.onboardingTourDone && !tourAutoShownThisSession && !hasConfiguredDirectorApi(getContext(), cfg)) {
        tourAutoShownThisSession = true;
        if (tourAutoTimer) clearTimeout(tourAutoTimer);
        tourAutoTimer = setTimeout(() => {
            tourAutoTimer = null;
            if (modalOpen && !hasConfiguredDirectorApi(getContext(), getSettings())) {
                ensureOnboardingTour().start(0);
            }
        }, 120);
        tourAutoTimer?.unref?.();
    }
}

function closeModal() {
    if (!modalRootEl) return;
    if (tourAutoTimer) {
        clearTimeout(tourAutoTimer);
        tourAutoTimer = null;
    }
    onboardingTour?.stop(false, 'close');
    activeChatNoteTask?.flush();
    activeGlobalNoteTask?.flush();
    document.getElementById('st-gmdp-confirm-backdrop')?.remove();
    modalOpen = false;
    modalRootEl.classList.add('is-hidden');
    lockSpoilers();
}

function toggleStickyNote(forceOpen = null) {
    const cfg = getSettings();
    cfg.stickyOpen = forceOpen === null ? !cfg.stickyOpen : Boolean(forceOpen);
    saveSettings();
    if (!stickyEl) mountStickyNote();
    applyThemeClass();
    renderReaderNoteViews();
}

function updateLogBadge() {
    const errCount = runtimeLog.countErrors();
    const badge = document.getElementById('st-gmdp-log-badge');
    if (badge) {
        badge.textContent = errCount > 0 ? String(errCount) : '';
        badge.style.display = errCount > 0 ? 'inline-flex' : 'none';
    }
}

function renderLogWindow() {
    updateLogBadge();
    if (!logWinEl) return;
    logWinEl.classList.toggle('is-hidden', !logWinOpen);
    if (!logWinOpen) return;
    const body = logWinEl.querySelector('#st-gmdp-log-list');
    const meta = logWinEl.querySelector('#st-gmdp-log-meta');
    const items = runtimeLog.list({ errorsOnly: logErrorsOnly });
    const allCount = runtimeLog.list().length;
    const errCount = runtimeLog.countErrors();
    if (meta) meta.textContent = `共 ${allCount} 条 · 错误 ${errCount} 条（纯内存保留最近 60 条，不进存档）`;
    if (!body) return;
    if (items.length === 0) {
        body.innerHTML = `<div class="st-gmdp-log-empty">${logErrorsOnly ? '暂无错误或重试日志。' : '暂无运行日志。点击「开局预推」或聊天定稿后会自动记录 Stage A / Stage B 全流程。'}</div>`;
        return;
    }
    body.innerHTML = items.map(e => {
        const metaParts = [
            e.at.slice(11, 19),
            `Stage ${escapeHtml(e.stage)}`,
            escapeHtml(e.event),
            e.model ? escapeHtml(e.model) : '',
            e.latencyMs !== null ? `${(e.latencyMs / 1000).toFixed(1)}s` : '',
            e.finishReason ? `结束原因=${escapeHtml(e.finishReason)}` : '',
            e.rawChars !== null ? `输出=${e.rawChars}字` : '',
            e.reasoningChars !== null ? `思考=${e.reasoningChars}字` : '',
        ].filter(Boolean).join(' · ');
        const tagHtml = e.transportTags?.length
            ? `<div class="st-gmdp-log-tags">${e.transportTags.map(t => `<span class="st-gmdp-pill">${escapeHtml(t)}</span>`).join('')}</div>`
            : '';
        const issueHtml = e.issues?.length
            ? `<div class="st-gmdp-log-issues">${e.issues.map((it, i) => `${i + 1}. ${escapeHtml(it)}`).join('<br>')}</div>`
            : '';
        const hintText = buildParseFailureHint(e);
        const hintHtml = hintText
            ? `<div class="st-gmdp-log-issues" style="margin-top:4px;opacity:0.9;">${escapeHtml(hintText)}</div>`
            : '';
        const rawHtml = e.rawPreview
            ? `<details class="st-gmdp-log-raw"><summary>查看原始返回片段（rawPreview，头尾保留最多 12000 字，仅本地排查）</summary><pre>${escapeHtml(e.rawPreview)}</pre></details>`
            : '';
        return `<div class="st-gmdp-log-item is-${escapeHtml(e.level)}">
            <div class="st-gmdp-log-head"><span class="st-gmdp-log-lvl">${escapeHtml(e.level.toUpperCase())}</span><span class="st-gmdp-log-time">${metaParts}</span></div>
            <div class="st-gmdp-log-msg">${escapeHtml(e.summary)}</div>
            ${tagHtml}${hintHtml}${issueHtml}${rawHtml}
        </div>`;
    }).join('');
}

function mountLogWindow() {
    document.getElementById('st-gmdp-log-win')?.remove();
    const el = document.createElement('div');
    el.id = 'st-gmdp-log-win';
    el.className = 'is-hidden';
    el.innerHTML = `
        <div class="st-gmdp-log-win-head" id="st-gmdp-log-drag">
            <span class="st-gmdp-log-win-title"><i class="fa-solid fa-terminal"></i> 运行日志（Stage A + B）</span>
            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-log-close" title="关闭">×</button>
        </div>
        <div class="st-gmdp-log-toolbar">
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;cursor:pointer;"><input type="checkbox" id="st-gmdp-log-erronly" ${logErrorsOnly ? 'checked' : ''} /> 仅看错误/重试</label>
            <div class="st-gmdp-btn-row">
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-log-copy-safe">复制脱敏日志</button>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-log-copy-full">复制完整日志</button>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-log-clear">清空</button>
            </div>
        </div>
        <div class="st-gmdp-log-meta" id="st-gmdp-log-meta"></div>
        <div class="st-gmdp-log-list" id="st-gmdp-log-list"></div>
    `;
    document.body.appendChild(el);
    logWinEl = el;

    el.querySelector('#st-gmdp-log-close')?.addEventListener('click', () => toggleLogWindow(false));
    el.querySelector('#st-gmdp-log-erronly')?.addEventListener('change', e => { logErrorsOnly = e.target.checked; renderLogWindow(); });
    el.querySelector('#st-gmdp-log-clear')?.addEventListener('click', () => { runtimeLog.clear(); renderLogWindow(); });
    const copyText = async (txt, title, sub) => {
        try {
            if (navigator?.clipboard?.writeText) await navigator.clipboard.writeText(txt);
            else {
                const ta = document.createElement('textarea');
                ta.value = txt; document.body.appendChild(ta); ta.select();
                document.execCommand?.('copy'); ta.remove();
            }
            showTopToast('ready', title, sub, { autoHideMs: 3200 });
        } catch {
            showTopToast('error', '复制失败', '请手动选中日志内容复制', { autoHideMs: 3200 });
        }
    };
    el.querySelector('#st-gmdp-log-copy-safe')?.addEventListener('click', () => void copyText(runtimeLog.formatSanitizedText(), '已复制脱敏日志', '已剥离 API Key 与 rawPreview'));
    el.querySelector('#st-gmdp-log-copy-full')?.addEventListener('click', () => void copyText(runtimeLog.formatFullLocalText(), '已复制完整日志（本地排查）', '包含 rawPreview，发群前请自查'));

    // Drag support for desktop
    makeDraggable(el, el.querySelector('#st-gmdp-log-drag'));
    runtimeLog.subscribe(() => renderLogWindow());
    applyThemeClass();
}

function toggleLogWindow(forceOpen = null) {
    logWinOpen = forceOpen === null ? !logWinOpen : Boolean(forceOpen);
    if (!logWinEl) mountLogWindow();
    applyThemeClass();
    renderLogWindow();
    clampFloatingEl(logWinEl);
}

function buildApiProfileOptions(cfg, selectedId) {
    return (cfg.apiProfiles || []).map(p => (
        `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(p.name)}（${escapeHtml(p.model || '未填模型')}）</option>`
    )).join('');
}

function renderProfileEditorFields() {
    if (!modalRootEl) return;
    const cfg = getSettings();
    const prof = resolveApiProfile(cfg, cfg.activeProfileId);
    const sel = modalRootEl.querySelector('#st-gmdp-prof-select');
    if (sel) sel.innerHTML = buildApiProfileOptions(cfg, prof.id);
    const archSel = modalRootEl.querySelector('#st-gmdp-arch-prof-select');
    if (archSel) {
        archSel.innerHTML = `<option value="" ${!cfg.architectProfileId ? 'selected' : ''}>继承主配置</option>${buildApiProfileOptions(cfg, cfg.architectProfileId)}`;
    }
    const setVal = (id, v) => { const el = modalRootEl.querySelector(id); if (el) el.value = v; };
    setVal('#st-gmdp-prof-name', prof.name);
    setVal('#st-gmdp-api-url', prof.apiUrl);
    setVal('#st-gmdp-api-key', prof.apiKey);
    setVal('#st-gmdp-model', prof.model);
    setVal('#st-gmdp-effort', prof.reasoningEffort || 'off');
    setVal('#st-gmdp-extra-headers', prof.extraHeadersJson || '');
    setVal('#st-gmdp-extra-body', prof.extraBodyJson || '');
    const tr = prof.transport === 'direct' ? 'direct' : 'proxy';
    modalRootEl.querySelectorAll('[data-transport]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.transport === tr));
    const roleVal = cfg.injectRole === 'user' ? 'user' : 'system';
    modalRootEl.querySelectorAll('[data-inject-role]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.injectRole === roleVal));
}

function mountFloatingModal() {
    document.getElementById('st-gmdp-modal-backdrop')?.remove();
    const cfg = getSettings();
    const prof = resolveApiProfile(cfg, cfg.activeProfileId);

    const bd = document.createElement('div');
    bd.id = 'st-gmdp-modal-backdrop';
    bd.className = `is-hidden ${cfg.theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark'}`;
    bd.innerHTML = `
        <div id="st-gmdp-window" role="dialog" aria-modal="true" aria-label="追更总编工作台">
            <div class="st-gmdp-topbar">
                <div class="st-gmdp-brand">
                    <div class="st-gmdp-brand-mark"><i class="fa-solid fa-feather-pointed"></i></div>
                    <div style="min-width:0;">
                        <h3 class="st-gmdp-brand-title">追更总编 · ST-GM-Director</h3>
                        <div class="st-gmdp-brand-sub">拍细纲 · 盯评分 · 收便签——让酒馆聊天变成长篇追更</div>
                    </div>
                </div>
                <div class="st-gmdp-top-actions">
                    <button type="button" class="st-gmdp-update-pill is-hidden" id="st-gmdp-update-pill" title="点击跳转到总览更新"></button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-open-logs" title="打开常驻运行日志小窗（Stage A + B）"><i class="fa-solid fa-terminal"></i> 日志<span id="st-gmdp-log-badge" class="st-gmdp-log-badge" style="display:none;"></span></button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-open-sticky" title="弹出角落读者便利贴"><i class="fa-regular fa-note-sticky"></i> 便签小窗</button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-theme-toggle" title="切换暗色/纸感亮色"><i class="fa-solid fa-circle-half-stroke"></i></button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-close" title="关闭并自动上锁">×</button>
                </div>
            </div>

            <div class="st-gmdp-shell">
                <nav class="st-gmdp-rail" aria-label="工作台导航">
                    <button type="button" class="st-gmdp-nav-btn is-active" data-tab="overview"><i class="fa-solid fa-gauge-high st-gmdp-nav-icon"></i> 总览与评分</button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="guide"><i class="fa-solid fa-graduation-cap st-gmdp-nav-icon"></i> 新手教程 <span class="st-gmdp-nav-tag is-accent">必读</span></button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="notes"><i class="fa-regular fa-comments st-gmdp-nav-icon"></i> 读者便签 <span class="st-gmdp-nav-tag">双权重</span></button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="presets"><i class="fa-solid fa-scroll st-gmdp-nav-icon"></i> 提示词预设 <span class="st-gmdp-nav-tag">可改</span></button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="settings"><i class="fa-solid fa-sliders st-gmdp-nav-icon"></i> 接口与高级</button>
                    ${edition.navigation || ''}
                    <button type="button" class="st-gmdp-nav-btn" data-tab="spoiler"><i class="fa-solid fa-lock st-gmdp-nav-icon"></i> 后台剧透</button>
                    <div class="st-gmdp-rail-foot">
                        <span class="st-gmdp-rail-version">v${APP_VERSION} · Est1sh</span>
                        ${edition.updates ? '<button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-update-check-btn" id="st-gmdp-update-check-btn" title="检查公开版是否有新版本"><i class="fa-solid fa-rotate"></i> 检查更新</button>' : ''}
                    </div>
                </nav>

                <main class="st-gmdp-stage">
                    <!-- Overview -->
                    <section class="st-gmdp-pane is-active" data-pane="overview">
                        <div class="st-gmdp-update-banner is-hidden" id="st-gmdp-update-banner" role="status">
                            <div id="st-gmdp-update-text" style="flex:1 1 220px;min-width:0;"></div>
                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-update-btn" data-action="update"><i class="fa-solid fa-cloud-arrow-down"></i> 立即更新</button>
                        </div>
                        <div class="st-gmdp-onboarding is-hidden" id="st-gmdp-onboarding-banner">
                            <div class="st-gmdp-onboarding-head">
                                <span class="st-gmdp-onboarding-title"><i class="fa-solid fa-compass" style="color:var(--gmdp-accent);"></i> 首次使用 · 3 步快速启动（配置好自动隐藏）</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-onb-tour"><i class="fa-solid fa-route"></i> 开始 1 分钟气泡导览</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-onb-guide"><i class="fa-solid fa-graduation-cap"></i> 打开〈新手教程〉</button>
                                </div>
                            </div>
                            <div class="st-gmdp-step-grid">
                                <div class="st-gmdp-step-card" data-onb-step="1">
                                    <span class="st-gmdp-step-num">① 填写 API 与模型</span>
                                    <span class="st-gmdp-step-desc">任意 OpenAI 兼容接口都可以，默认思考强度为 中（medium）；旧中转不支持时切 关闭（off）。</span>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-onb-step1">去填写接口</button>
                                </div>
                                <div class="st-gmdp-step-card" data-onb-step="2">
                                    <span class="st-gmdp-step-num">② 一键测试连接</span>
                                    <span class="st-gmdp-step-desc">确认反代/直连畅通，不会在聊天中途报错白跑 Token。</span>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-onb-step2">前往测速</button>
                                </div>
                                <div class="st-gmdp-step-card" data-onb-step="3">
                                    <span class="st-gmdp-step-num">③ 开局预推或直接开聊</span>
                                    <span class="st-gmdp-step-desc">点「开局预推」先布置活舞台，或直接发消息让导演自动跟进。</span>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-onb-step3">了解玩法</button>
                                </div>
                            </div>
                        </div>
                        <div class="st-gmdp-hero" id="st-gmdp-hero-card"></div>
                        <div class="st-gmdp-card st-gmdp-console">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-sliders"></i> 推演控制</span>
                                <div class="st-gmdp-btn-row">
                                    <span id="st-gmdp-status-badge" class="st-gmdp-badge is-idle">待机中</span>
                                    <span id="st-gmdp-note-active-badge" class="st-gmdp-pill">读者便签未启用</span>
                                </div>
                            </div>
                            <div class="st-gmdp-toggle-grid" id="st-gmdp-console-toggles" role="group" aria-label="推演开关">
                                ${toggleButton('enabled', '启用注入', 'power-off', cfg.enabled)}
                                ${toggleButton('autorun', '定稿自动推演', 'arrows-rotate', cfg.autoRunAfterTurn)}
                                ${toggleButton('arch-quick', '发包前单章细纲', 'list-check', cfg.chapterArchitectEnabled)}
                            </div>
                            <div id="st-gmdp-word-alert" class="st-gmdp-warn-note" style="display:none;flex-direction:column;gap:8px;margin-top:8px;">
                                <div><strong>提醒：你已开启「发包前单章细纲」，但还没填目标正文字数。</strong>建议立刻填入你预设里要求的正文区间（例如 <code>1000~2000</code>），细纲建议长度会自动跟着正文体量缩放，不会写出过重或过干的骨架。如果你靠主预设里的字数宏动态控制，也可以在「接口与高级 → 字数宏」里填写宏名。</div>
                                <div class="st-gmdp-btn-row" style="gap:6px;">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-quick-words="1000,2000">1000~2000 字</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-quick-words="2000,4000">2000~4000 字</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-quick-words="4000,6000">4000~6000 字</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-quick-words="6000,8000">6000~8000 字</button>
                                </div>
                            </div>
                            <div id="st-gmdp-error-line" class="st-gmdp-error-line" style="display:none;"></div>
                            <details id="st-gmdp-failure-details" style="display:none;margin-top:6px;">
                                <summary style="cursor:pointer;font-size:12px;color:var(--gmdp-ink-dim);">查看最近一次失败详情（仅存本地内存，不进存档或脱敏报告）</summary>
                                <pre class="st-gmdp-readonly-pre" id="st-gmdp-failure-pre" style="margin-top:6px;max-height:220px;overflow:auto;white-space:pre-wrap;word-break:break-word;"></pre>
                            </details>
                            <div class="st-gmdp-btn-row st-gmdp-run-actions">
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" id="st-gmdp-run-auto"><i class="fa-solid fa-play"></i> 重推当前楼</button>
                                <button type="button" class="st-gmdp-btn" id="st-gmdp-run-skeptic" title="保留既有伏笔与大纲骨架，带读者质疑视角重新冷眼审视并如实打分"><i class="fa-solid fa-magnifying-glass-chart"></i> 质疑重审</button>
                        <button type="button" class="st-gmdp-btn" id="st-gmdp-run-rebuild"><i class="fa-solid fa-rotate"></i> 强制推倒重构</button>
                                <button type="button" class="st-gmdp-btn" id="st-gmdp-run-genesis"><i class="fa-solid fa-seedling"></i> 开局预推</button>
                                <div class="st-gmdp-btn-row st-gmdp-utility">
                                    <button type="button" class="st-gmdp-btn" id="st-gmdp-err-open-logs" title="运行日志" aria-label="运行日志"><i class="fa-solid fa-terminal"></i></button>
                                    <button type="button" class="st-gmdp-btn" id="st-gmdp-export-chat" title="导出本聊快照" aria-label="导出本聊快照"><i class="fa-solid fa-download"></i></button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-danger" id="st-gmdp-clear-chat" title="清空本聊快照" aria-label="清空本聊快照"><i class="fa-regular fa-trash-can"></i></button>
                                </div>
                            </div>
                        </div>
                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-bolt"></i> 常用快捷控制</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-ov-guide"><i class="fa-solid fa-circle-question"></i> 新手教程</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-ov-sticky"><i class="fa-regular fa-note-sticky"></i> 弹出读者便签</button>
                                </div>
                            </div>
                            <div class="st-gmdp-field-grid-3">
                                <div class="st-gmdp-span-2 st-gmdp-tour-subgrid" id="st-gmdp-ov-words-group">
                                    <div class="st-gmdp-field">
                                        <label>目标单章最小字数（0=动态）</label>
                                        <input type="number" id="st-gmdp-ov-min-words" min="0" max="50000" step="100" value="${cfg.targetMinWords}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>目标单章最大字数（0=动态）</label>
                                        <input type="number" id="st-gmdp-ov-max-words" min="0" max="50000" step="100" value="${cfg.targetMaxWords}" />
                                    </div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>读取历史楼层数（1~50）</label>
                                    <input type="number" id="st-gmdp-ov-turns" min="1" max="50" value="${cfg.historyTurns}" />
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-2">
                                    <label>当前生效提示词预设</label>
                                    <select id="st-gmdp-ov-preset">${(cfg.promptPresets || []).map(p => `<option value="${escapeHtml(p.id)}" ${p.id === cfg.activePresetId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>注入位置</label>
                                    <select id="st-gmdp-ov-pos">
                                        <option value="in_chat" ${cfg.injectPosition === 'in_chat' ? 'selected' : ''}>聊天内 IN_CHAT</option>
                                        <option value="in_prompt" ${cfg.injectPosition === 'in_prompt' ? 'selected' : ''}>主提示末尾</option>
                                        <option value="before_prompt" ${cfg.injectPosition === 'before_prompt' ? 'selected' : ''}>最前置</option>
                                        <option value="preset_slot" ${cfg.injectPosition === 'preset_slot' ? 'selected' : ''}>预设占位符</option>
                                    </select>
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-3" id="st-gmdp-ov-mode-group">
                                    <label>叙事主导权（双边一键切换，随时可改）</label>
                                    <div class="st-gmdp-mode-grid" id="st-gmdp-ov-narrative-mode" role="group" aria-label="叙事主导权">
                                        <button type="button" class="st-gmdp-mode-card ${(cfg.narrativeMode || 'immersive') === 'immersive' ? 'is-active' : ''}" data-narrative-mode="immersive">
                                            <div class="st-gmdp-mode-card-head">
                                                <span><i class="fa-solid fa-masks-theater"></i> 沉浸扮演</span>
                                                <span class="st-gmdp-mode-badge">默认推荐</span>
                                            </div>
                                            <span class="st-gmdp-mode-desc">只锁外部世界与势力暗流，绝不预设你的选择；你的 Input 视为角色念头/意图，世界随你改写。</span>
                                        </button>
                                        <button type="button" class="st-gmdp-mode-card ${cfg.narrativeMode === 'autopilot' ? 'is-active' : ''}" data-narrative-mode="autopilot">
                                            <div class="st-gmdp-mode-card-head">
                                                <span><i class="fa-solid fa-compass-drafting"></i> 半托管连载</span>
                                                <span class="st-gmdp-mode-badge">代理模式</span>
                                            </div>
                                            <span class="st-gmdp-mode-desc">提前排好「全书大主线 → 本卷多幕冲突弧 → 近景 2~4 章排期」，细纲按节点演进，明显改道仍随你滚动改纲。</span>
                                        </button>
                                    </div>
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-3">
                                    <label>细纲重抽策略（重新生成 / Swipe 时）</label>
                                    <div class="st-gmdp-segmented is-wide" role="group" aria-label="细纲重抽策略">
                                        <button type="button" class="st-gmdp-seg-btn ${(cfg.architectRegenMode || 'adaptive') === 'adaptive' ? 'is-active' : ''}" data-arch-regen="adaptive">智能复用（推荐）</button>
                                        <button type="button" class="st-gmdp-seg-btn ${cfg.architectRegenMode === 'always' ? 'is-active' : ''}" data-arch-regen="always">总是重抽</button>
                                        <button type="button" class="st-gmdp-seg-btn ${cfg.architectRegenMode === 'reuse' ? 'is-active' : ''}" data-arch-regen="reuse">总是复用</button>
                                    </div>
                                    <div class="st-gmdp-hint" id="st-gmdp-arch-regen-desc" style="margin-top:4px;">每次生成细纲都留完整快照：Input / 上一楼正文 / 大纲 / 变量 / 世界书 / 角色卡 / 便签 / 字数 / 模式 / 预设，只要任意一项改过就必重抽；都没改就秒复用省钱省时间。</div>
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-3">
                                    <label>上轮长评（&lt;director_audit&gt;）注入策略（含主模型与 Stage B，0 剧透后台底牌）</label>
                                    <div class="st-gmdp-segmented is-wide" id="st-gmdp-ov-audit-mode" role="group" aria-label="上轮长评注入策略">
                                        <button type="button" class="st-gmdp-seg-btn ${(cfg.auditFeedbackMode || 'always') === 'auto' ? 'is-active' : ''}" data-audit-mode="auto">自动红警</button>
                                        <button type="button" class="st-gmdp-seg-btn ${cfg.auditFeedbackMode === 'always' ? 'is-active' : ''}" data-audit-mode="always">每轮始终发送</button>
                                        <button type="button" class="st-gmdp-seg-btn ${cfg.auditFeedbackMode === 'never' ? 'is-active' : ''}" data-audit-mode="never">从不发送</button>
                                    </div>
                                    <div class="st-gmdp-hint" id="st-gmdp-ov-audit-desc" style="margin-top:4px;">默认策略：每轮向主模型与 Stage B 发送上一轮已落盘正文的无剧透审校摘要；可手动切换为自动红警或从不发送。</div>
                                </div>
                            </div>
                        </div>
                        <div class="st-gmdp-two-col">
                            <div class="st-gmdp-card" id="st-gmdp-health-a"></div>
                            <div class="st-gmdp-card" id="st-gmdp-health-b"></div>
                        </div>
                    </section>

                    <!-- Beginner Tutorial Guide -->
                    <section class="st-gmdp-pane" data-pane="guide">
                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-graduation-cap"></i> 新手教程 · 3 分钟上手追更总编</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-guide-replay-tour"><i class="fa-solid fa-route"></i> 重放气泡导览</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-to-settings"><i class="fa-solid fa-plug"></i> 去配 API</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-copy-diag"><i class="fa-solid fa-stethoscope"></i> 复制脱敏诊断</button>
                                </div>
                            </div>
                            <div class="st-gmdp-hint">不需要折腾世界书、不需要改酒馆核心。它是一个外置「连载总编」，帮你把容易水日常、原地打转的聊天拉升成真正有悬念、有起伏、会自己往前演的故事。</div>
                            <table class="st-gmdp-compare-table">
                                <thead>
                                    <tr>
                                        <th style="width:20%;">体验维度</th>
                                        <th style="width:38%;">普通聊天模式</th>
                                        <th style="width:42%;">追更总编 · 双阶外置编辑</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr>
                                        <td><strong>剧情推进</strong></td>
                                        <td>你推一下，NPC 动一下；逛三天街、吃五顿饭还在原地打转。</td>
                                        <td class="st-gmdp-compare-win">后台独立运行 1~2 条正交外部事件 <code>[X/Y]</code> 时钟，哪怕你转身离开，世界也照常往前演。</td>
                                    </tr>
                                    <tr>
                                        <td><strong>节奏与爽感</strong></td>
                                        <td>要么无限前戏卡门缝，要么无代价天降外挂廉价平推。</td>
                                        <td class="st-gmdp-compare-win">「展现 → 铺垫 → 兑现 → 余波」四相循环 + 双向压打爽点账本，跳过无火花跑腿流水。</td>
                                    </tr>
                                    <tr>
                                        <td><strong>质量把关</strong></td>
                                        <td>聊着聊着越来越 AI 味，自己看不出哪一轮开始水了。</td>
                                        <td class="st-gmdp-compare-win">每轮定稿后冷静打分（1~10 分），连低自动触发 <code>FULL_REBUILD</code> 换血，默认 0 剧透保护。</td>
                                    </tr>
                                    <tr>
                                        <td><strong>你的掌控权</strong></td>
                                        <td>想改导演理念只能硬改代码，要么被写死单一口味。</td>
                                        <td class="st-gmdp-compare-win">内置 3 套完整风味预设 + 全模块可自由编辑导入导出 + 双权重「读者便签」随手调口味。</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-title"><i class="fa-solid fa-sliders"></i> 起步配置推荐 · 要不要开「发包前单章细纲」？</div>
                            <div class="st-gmdp-hint">默认关闭细纲（Stage B），防止新手刚安装就额外多耗 1 次 API 调用或被等待时间吓到。按你的预算和体验偏好任选其一即可：</div>
                            <div class="st-gmdp-start-profiles">
                                <div class="st-gmdp-start-profile">
                                    <div class="st-gmdp-start-profile-head">
                                        <span>省钱尝鲜档（默认）</span>
                                        <span class="st-gmdp-pill">每轮 1 次调用</span>
                                    </div>
                                    <div>只开 <strong>Stage A 事后总编</strong>（定稿后异步盘大局、打分、追伏笔），不拖慢发消息速度；适合先验证 API 与文风感受。</div>
                                </div>
                                <div class="st-gmdp-start-profile is-featured">
                                    <div class="st-gmdp-start-profile-head">
                                        <span>完整追更档（推荐体验）</span>
                                        <span class="st-gmdp-pill">双阶完全体</span>
                                    </div>
                                    <div>开启 <strong>Stage B 发包前单章细纲</strong> + <code>智能复用</code> + 填好目标正文字数；首次安装后须按 <strong><code>Ctrl + F5</code></strong> 完整刷新酒馆以加载原生拦截器。</div>
                                    <div class="st-gmdp-btn-row" style="margin-top:4px;">
                                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-guide-apply-full"><i class="fa-solid fa-bolt"></i> 一键开启完整追更档</button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-title"><i class="fa-solid fa-star"></i> 推荐玩法甜点区 · 上手必看 4 条</div>
                            <div class="st-gmdp-guide-grid">
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-solid fa-ruler-horizontal" style="color:var(--gmdp-accent);"></i> 开了细纲，先填目标正文字数</h5>
                                    <p>在「总览」填好你预设的正文区间（如 <code>1000~2000</code>），Stage B 细纲建议长度会自动跟着缩放：<code>≤2500</code> 字正文 → <code>300~550</code> 字轻骨架；<code>2500~4500</code> → <code>450~800</code>；<code>4500~7500</code> → <code>650~1100</code>；<code>&gt;7500</code> → <code>800~1350</code>（若在高级设置改过理想上下限则以你手填为准）。</p>
                                </div>
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-solid fa-user-pen" style="color:var(--gmdp-accent);"></i> Input 甜点区：角色念头 vs 上帝视角</h5>
                                    <p>本扩展默认按<strong>「扮演角色的内心念头 / 动作意图」</strong>设计——同时建议确认你的主预设也把 Input 当成未定稿意图，而不是已发生的上帝事实。想直接下“下一章必须写什么剧情”的<strong>上帝指令</strong>，请写进<strong>「读者便签 → 高权重（编辑指令）」</strong>，别混进聊天输入框和细纲打架。</p>
                                </div>
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-solid fa-heart-pulse" style="color:var(--gmdp-accent);"></i> 怎么判断总编大纲是不是“写拐了”？</h5>
                                    <p><strong>别盲追固定字数，看 6 栏是否实心</strong>：复杂长篇配高配模型常见 <code>3,000~7,000</code> 字；短篇/轻小说 <code>1,500~3,500</code> 字高密度无废话也完全正常。真正该换模型或调大 <code>maxTokens</code> 的信号是：<strong>总字数跌破 <code>800~1,200</code> 字、满篇“待定/继续深锁”空壳，或日志报 <code>finish_reason=length</code> 截断</strong>。</p>
                                </div>
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-solid fa-compass-drafting" style="color:var(--gmdp-accent);"></i> 沉浸扮演 vs 半托管连载（代理模式）</h5>
                                    <p>总览可一键双边切换：<strong>沉浸扮演（默认）</strong>只锁外部世界，绝不预设你的选择；<strong>半托管连载</strong>里，大纲负责「全书大主线 → 本卷多幕冲突弧（目标/阻碍/试探/代价/转折反转/高潮/新格局）→ 近景 2~4 章排期」，单章细纲用可自由叠加的复合四相拍活戏，正文改道仍随时滚动改纲。</p>
                                </div>
                            </div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-title"><i class="fa-solid fa-diagram-project"></i> 一轮对话里，导演是怎么干活的？</div>
                            <div class="st-gmdp-flow-strip">
                                <div class="st-gmdp-flow-node">
                                    <strong>1. 你发送消息</strong>
                                    <span>正常聊天即可；想微调口味可随时在角落「读者便签」写一句话。</span>
                                </div>
                                <div class="st-gmdp-flow-node is-highlight">
                                    <strong>2. Stage B 写前细纲（可选）</strong>
                                    <span>发包前自动拟定紧凑骨架；报错、超时或点「跳过直出」会立刻放行，绝不卡死。</span>
                                </div>
                                <div class="st-gmdp-flow-node">
                                    <strong>3. 主模型写正文</strong>
                                    <span>自动读取后台导演笔记与低权重便签，写出更有张力与画面感的正文。</span>
                                </div>
                                <div class="st-gmdp-flow-node is-highlight">
                                    <strong>4. Stage A 事后导演</strong>
                                    <span>定稿后异步复盘打分、更新大纲与 <code>[X/Y]</code> 外部时钟，不影响你阅读速度。</span>
                                </div>
                            </div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-title"><i class="fa-solid fa-wand-magic-sparkles"></i> 四大核心功能一眼看懂</div>
                            <div class="st-gmdp-guide-grid">
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-solid fa-gauge-high" style="color:var(--gmdp-accent);"></i> 评分环 &amp; 0 剧透锁</h5>
                                    <p><strong>9~10</strong> 香槟金（里程碑高潮） · <strong>7~8</strong> 翡翠绿（扎实好看） · <strong>5~6</strong> 琥珀黄（平淡/轻微失衡） · <strong>≤4</strong> 绯红警示（原地空转建议重构）。幕后底牌默认全部上锁，想看再点「后台剧透」手动解锁，关窗即重新锁回。</p>
                                </div>
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-regular fa-note-sticky" style="color:var(--gmdp-accent);"></i> 读者便签 / 编辑指令（双权重）</h5>
                                    <p><strong>读者模式（低权重）</strong>就像在小说作者的评论区留言：可以说你对当前剧情哪里不满、希望后续怎么走、想看哪类情节或新配角，也可以点评前面哪段没写好。作者会参考，但可因节奏、人物和因果选择采纳、改写或暂缓。<strong>编辑模式（高权重）</strong>相当于直接给作者下方向要求：明确写出希望必须出现或调整的内容，导演会优先安排进后续大纲；具体写法仍要接上既有事实和合理因果。<strong>「本轮」</strong>只附给下一次对应请求，<strong>「持续」</strong>会继续附注，直到你关闭或修改。</p>
                                </div>
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-solid fa-scroll" style="color:var(--gmdp-accent);"></i> 3 套完整风味预设 + 模块化编辑器</h5>
                                    <p>开箱自带 3 套完整骨架预设：<strong>商业连载均衡版</strong>（起伏驱动 + 动态看点定焦）、<strong>轻小说日常慢热版</strong>（关系羁绊 / 化学反应）、<strong>暗黑写实高压版</strong>（权谋 / 悬疑 / 代价）。每段指令都可开关、排序、改写、导入导出；大改标签后记得去「接口与高级」勾选<strong>宽松解析模式</strong>。</p>
                                </div>
                                <div class="st-gmdp-guide-item">
                                    <h5><i class="fa-solid fa-circle-dot" style="color:var(--gmdp-accent);"></i> 悬浮球快捷操作</h5>
                                    <p><strong>单击</strong>打开/关闭工作台；<strong>按住拖动</strong>可移到屏幕任意位置（拖动超过 10px 才算移动，不怕手抖点不开）；<strong>鼠标悬停</strong>展开快捷栏：弹出便签 / 重推当前楼 / 打开预设 / 打开设置。弄丢位置了去「接口与高级」点「重置悬浮球/便签位置」。</p>
                                </div>
                            </div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-title"><i class="fa-solid fa-shield-halved"></i> API 配置防坑 &amp; 常见排查</div>
                            <div class="st-gmdp-warn-note">
                                <strong>通道说明（重要）：</strong>默认 <strong>proxy（酒馆后端代理）</strong>兼容性最好、不怕跨域；但注意 proxy 模式下点「拉取模型」走酒馆原生通道，<strong>不会转发自定义请求头（extraHeadersJson）</strong>。如果你的中转站依赖自定义请求头，请切到 <strong>direct（浏览器直连）</strong>或直接手动输入模型名。
                            </div>
                            <div class="st-gmdp-faq">
                                <details open>
                                    <summary>刚装好插件，开启了 Stage B「发包前单章细纲」但好像没触发？</summary>
                                    <p>首次安装扩展后，请<strong>完整刷新一次酒馆页面</strong>（桌面端 <code>Ctrl + F5</code>），让 SillyTavern 注册 <code>manifest.json</code> 里的原生拦截器 <code>generate_interceptor</code>。另外确保「启用注入」和「发包前单章细纲」都已勾选。</p>
                                </details>
                                <details>
                                    <summary>各家中转站 / Claude / DeepSeek / Ollama 推荐怎么填参数？</summary>
                                    <p>Base URL 一般填到 <code>/v1</code>（如 <code>https://api.example.com/v1</code>）；<strong>reasoning_effort 默认 <code>medium</code></strong>（若旧中转站报错不支持该参数，再切回 <code>off</code>）；注入位置保持推荐的 <strong><code>in_chat</code> depth=1</strong>，既不改你的主预设也不破坏缓存。</p>
                                </details>
                                <details>
                                    <summary>我自己改了提示词，结果总报校验失败 / 重试怎么办？</summary>
                                    <p>先点报错浮层里的<strong>「查看日志与排错」</strong>，看 Stage A/B 的输出字数、结束原因和解析问题；展开“原始返回片段”确认模型有没有输出标签/JSON。如果模型有内容但格式不合，再到「接口与高级 → 导演输出格式」依次尝试 <strong>JSON</strong>（只在提示词中要求 JSON）或 <strong>JSON Object</strong>（在接口请求体强制 JSON，要求服务端支持）。自定义预设标签后，再考虑开启<strong>宽松解析模式</strong>；它放宽字段完整性校验，不会让完全不同的格式自动变成可识别字段。仍失败时复制脱敏日志用于反馈。</p>
                                </details>
                                <details>
                                    <summary>日志里“输出=0字”或没有原始返回，说明什么？</summary>
                                    <p>通常是接口没有返回可解析的正文内容，或者只返回了思考/错误信息。先核对接口连接、模型名、请求错误和结束原因；切换解析模式只解决“有内容但封套不匹配”，不会补出模型没有返回的正文。若有原始返回片段但看不到任何协议字段，检查提示词预设是否保留该模式要求的 XML/JSON 结构，再尝试 JSON 或 JSON Object。</p>
                                </details>
                                <details>
                                    <summary>XML、JSON、JSON Object 有什么区别？该怎么试？</summary>
                                    <p><strong>XML（默认）</strong>靠协议标签分栏；<strong>JSON</strong>通过提示词要求模型返回 JSON，适合标签总漏、模型更擅长结构化输出时试用；<strong>JSON Object</strong>还会向兼容接口发送 <code>response_format: { type: "json_object" }</code>，约束更强，但服务端不支持时可能直接报 API 参数错误。出错时先看日志，再一次切换一种模式重试；如果日志显示 HTTP 参数不支持，就退回 JSON 或 XML。</p>
                                </details>
                                <details>
                                    <summary>遇到报错想来 Discord 反馈，怎么提供信息不泄露 Key 和聊天？</summary>
                                    <p>直接点击下方按钮复制<strong>「脱敏诊断报告」</strong>：会自动剥离全部 <code>apiKey</code>、自定义请求头、正文、导演笔记与留言原文，只保留版本号、预设长度、通道摘要与报错信息。</p>
                                </details>
                            </div>
                            <div class="st-gmdp-btn-row">
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-primary" id="st-gmdp-guide-copy-diag-2"><i class="fa-solid fa-copy"></i> 一键复制脱敏诊断报告</button>
                                <button type="button" class="st-gmdp-btn" id="st-gmdp-guide-to-presets"><i class="fa-solid fa-scroll"></i> 切换 3 套风味预设</button>
                                <button type="button" class="st-gmdp-btn" id="st-gmdp-guide-to-notes"><i class="fa-regular fa-comments"></i> 试试双权重便签</button>
                            </div>
                        </div>

                        <div class="st-gmdp-card" id="st-gmdp-guide-glossary">
                            <div class="st-gmdp-card-title"><i class="fa-solid fa-book"></i> 接口与高级设置 · 全参数大白话速查词典</div>
                            <div class="st-gmdp-hint">第一次用完全不用全调！只需填好 <strong>API Base URL + API Key + 模型名称</strong>，其余保持默认就能直接开玩。以后想细调再按这张表查。</div>
                            <div class="st-gmdp-glossary-wrap">
                                <table class="st-gmdp-glossary-table">
                                    <thead>
                                        <tr><th style="width:24%;">设置项</th><th style="width:52%;">大白话解释（它到底干嘛用？）</th><th style="width:24%;">推荐 / 谁需要改</th></tr>
                                    </thead>
                                    <tbody>
                                        <tr><td colspan="3" class="st-gmdp-glossary-cat">一、API 连接与注入位置</td></tr>
                                        <tr><td><strong>API 配置 / 配置名称</strong></td><td>一组可重复使用的连接信息；Stage A 选择此配置，Stage B 默认沿用，也可在下方单独指定另一组。</td><td>多模型或多服务商时分别建配置</td></tr>
                                        <tr><td><strong>API Base URL / API Key / 模型名称</strong></td><td>分别是接口地址、鉴权密钥和服务商要求的模型 ID。Base URL 通常以 <code>/v1</code> 结尾；模型列表拉取失败时可直接手填。</td><td>按服务商文档填写</td></tr>
                                        <tr><td><strong>请求通道：后端代理 / 浏览器直连</strong></td><td>后端代理由酒馆服务器代发，通常更少遇到浏览器跨域问题；浏览器直连由页面直接访问服务商，适用于必须带自定义请求头等情况。代理模式的“拉取模型”不转发自定义请求头。</td><td>默认后端代理；按接口要求切换</td></tr>
                                        <tr><td><strong>reasoning_effort</strong></td><td>控制支持“深度思考”的模型想多久。部分旧中转站/模型不支持该参数，报错时请切回 <code>off</code>。</td><td>默认 <code>medium</code>（报错切 <code>off</code>）</td></tr>
                                        <tr><td><strong>温度 / 最大输出 / 超时</strong></td><td>温度影响输出随机度；最大输出限制单次回包长度；超时是请求最多等待时间。日志出现 <code>finish_reason=length</code> 时优先检查最大输出。</td><td>先用默认值；截断时再调大输出上限</td></tr>
                                        <tr><td><strong>Stage A / Stage B 重试次数</strong></td><td>表示失败后额外请求次数，不含首次请求。两阶段都能重试解析校验、网络/超时和 429/5xx；Stage A 默认 <code>2</code>（最多 <code>5</code>），细纲默认 <code>1</code>（最多 <code>2</code>）。错误日志会记录每次原因；每次重试都会额外请求并消耗额度。</td><td>建议保持默认；费用敏感可设为 <code>0</code></td></tr>
                                        <tr><td><strong>额外请求头 / 额外请求体 JSON</strong></td><td>给特殊服务商追加自定义 Header 或请求参数，必须是 JSON 对象。用来填写服务商文档明确要求的字段；重复设置核心参数可能覆盖默认行为。</td><td>普通接口留空；先确认字段名</td></tr>
                                        <tr><td><strong>IN_CHAT 深度 / 注入角色</strong></td><td>把导演笔记插在聊天记录倒数第几条前面（<code>1</code> = 最新消息之前，最省缓存也不干扰尾部）。<code>user</code> 角色仅用于拒收 system 消息的特殊反代。</td><td>默认 <code>in_chat / 1 / system</code></td></tr>
                                        <tr><td><strong>预设占位符 / 尾锁正则</strong></td><td>只有把注入位置改成 <code>preset_slot</code> 时才用到：把导演内容塞进预设里的指定占位符。默认插在最后一条用户消息之后；没有用户消息时，尾锁正则可识别末尾的系统预填充句。</td><td>新手跳过，留默认</td></tr>
                                        <tr><td><strong>上轮长评注入策略</strong></td><td>决定上一轮 <code>&lt;director_audit&gt;</code> 长评发不发给主模型和 Stage B：<strong>自动红警</strong>仅低分发 1~3 条；<strong>每轮始终发送</strong>发完整 1~5 条（高分发中性摘要不吓模型）；<strong>从不发送</strong>省 Token。</td><td>默认使用 <code>始终发送</code>；需要节省调用量时再选 <code>自动红警</code></td></tr>

                                        <tr><td colspan="3" class="st-gmdp-glossary-cat">二、上下文读取与文本清洗（喂给导演什么材料）</td></tr>
                                        <tr><td><strong>读取历史楼层数</strong></td><td>限制导演回看多少条聊天消息来判断当前剧情。过少容易丢近期线索，过多会增加上下文长度与 Token 消耗。</td><td>默认值；长篇按需要增加</td></tr>
                                        <tr><td><strong>读角色卡 / 读用户人设</strong></td><td>把当前<strong>角色卡设定</strong>和你在酒馆左上角填的 <strong>Persona（你的个人角色档案，不是账号名）</strong> 发给导演，让导演知道“你是谁、什么性格底色”，防止把剧情编 OOC。</td><td>默认都勾上</td></tr>
                                        <tr><td><strong>读角色绑定世界书 / 编译 EJS</strong></td><td>自动读取角色卡绑定的蓝灯/绿灯世界书（含 1 跳递归）。如果装了 ST-Prompt-Template 插件会只读编译 EJS，没装则自动跳过不报错。</td><td>默认都勾上</td></tr>
                                        <tr><td><strong>跳过 [mvu_update] / 读 stat_data</strong></td><td>很多扩展卡里会塞给变量更新用的长说明（<code>[mvu_update]</code>）和状态 JSON（<code>stat_data</code>）。跳过说明省 Token，读取裁剪后的状态能让导演知道当前道具/关系/进度。</td><td>默认都勾上；纯聊天卡无影响</td></tr>
                                        <tr><td><strong>应用酒馆正则</strong></td><td>把你酒馆里开启的显示/过滤正则跑一遍后再喂给导演，避免导演读到一堆界面装饰代码。</td><td>默认勾上</td></tr>
                                        <tr><td><strong>正文提取 XML / 思考隐藏 / 忽略块标签</strong></td><td>如果你用的预设把正文包在 <code>&lt;content&gt;</code> 这类标签里，就在「正文提取」填标签名（留空=直读纯文本）。「思考隐藏」和「忽略块」里的标签会在发给导演前自动剥掉，省 Token 防干扰。</td><td>纯文本卡留空即可</td></tr>
                                        <tr><td><strong>开篇展现期字数阈值</strong></td><td>全书累计净字数低于这个数（默认 15,000 字）时，告诉导演“刚开局，别急着逼着爆发大高潮”。</td><td>默认 <code>15000</code></td></tr>
                                        <tr><td><strong>细纲理想下限 / 上限字数</strong></td><td>只用于 Stage B 体检栏提示“细纲是不是太短或太啰嗦”，不会强行截断模型输出。</td><td>默认 <code>400 / 1400</code></td></tr>

                                        <tr><td colspan="3" class="st-gmdp-glossary-cat">三、导演输出体检（仅检查导演自己写的笔记，绝不改你的聊天正文！）</td></tr>
                                        <tr><td><strong>导演输出格式</strong></td><td><strong>XML</strong>按标签拆分；<strong>JSON</strong>通过提示词要求模型返回 JSON；<strong>JSON Object</strong>额外在 API 请求体声明 <code>response_format</code>，只有服务端支持时才可用。</td><td>XML 默认；解析结构不稳定时按日志尝试 JSON</td></tr>
                                        <tr><td><strong>宽松解析模式</strong></td><td>预设自定义了栏目名或可选字段时，放宽部分完整性校验；仍要求输出包含插件能识别的主要内容字段，不能修复空回复或任意新格式。</td><td>改预设后按日志判断再开</td></tr>
                                        <tr><td><strong>体检：禁戏外词（玩家/&lt;input&gt;）</strong></td><td>如果导演在后台笔记里写“玩家”“&lt;input&gt;”“回合指令”这种打破第四面墙的话，就在体检栏提示（并要求重试）。<strong>注意：它不会删改你发的任何消息！</strong></td><td>默认关，追求极致沉浸再勾</td></tr>
                                        <tr><td><strong>体检：禁面板词（HP/MP/Lv）</strong></td><td>提醒导演别在文学化笔记里堆 <code>HP:100</code>、<code>Lv.5</code> 这类网游数值词。</td><td>默认关，纯小说向可勾</td></tr>
                                        <tr><td><strong>体检：禁裸“主角”</strong></td><td>提醒导演别写“主角接下来去……”这种出戏词，改叫角色本名或 <code>{{user}}</code>。</td><td>默认关，按口味勾</td></tr>
                                        <tr><td><strong>开启中文读感遥测</strong></td><td>用本地规则统计中文正文的短拍占比、对白密度、感叹号、跑腿词等，喂给导演辅助打分。英文卡或纯抒情散文建议关闭。</td><td>默认关，中文长篇可勾</td></tr>

                                        <tr><td colspan="3" class="st-gmdp-glossary-cat">四、Stage B 跳过与运行开关</td></tr>
                                        <tr><td><strong>Stage B API 配置 / 覆盖模型 / 思考强度</strong></td><td>可让发包前细纲使用独立服务商或模型；留空/继承时使用上方主配置。</td><td>新手保持继承</td></tr>
                                        <tr><td><strong>Stage B 重抽 / 复用策略</strong></td><td>重新生成或切 Swipe 时，智能复用会在输入、上下文、预设都没变时复用细纲；总是重抽每次重新请求；总是复用沿用已有细纲。</td><td>推荐智能复用</td></tr>
                                        <tr><td><strong>Stage A 导演笔记更新频率</strong></td><td>控制定稿多少个助手回合后自动更新一次宏观导演笔记；手动推演不受影响，Stage B 仍按每次发包生成或复用细纲。</td><td>默认每回合；想省 Token 可调长</td></tr>
                                        <tr><td><strong>战斗开始/结束正则 &amp; 场外讨论变量名</strong></td><td>如果你玩带战斗回合或场外聊天模式的特殊卡，填上对应的开始/结束正则或变量名，命中时 Stage B 会自动跳过不添乱。</td><td>普通卡留空</td></tr>
                                        <tr><td><strong>日志 / 脱敏诊断 / 配置备份</strong></td><td>运行日志保留最近请求、结束原因、校验问题和有限原始片段；完整日志只留本地排查，可能含模型返回内容。脱敏诊断会去掉密钥、请求头和剧情原文，适合分享问题。</td><td>先查看日志；对外只发脱敏内容</td></tr>
                                        <tr><td><strong>SSE 流式 / 跳过首楼 / 显示悬浮球</strong></td><td>「流式」可实时看推演进度；「跳过首楼」避免把开场白当成第 1 章打分；「显示悬浮球」隐藏后仍可从顶部扩展菜单打开。</td><td>默认全勾</td></tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </section>

                    <!-- Reader Notes -->
                    <section class="st-gmdp-pane" data-pane="notes">
                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-regular fa-comments"></i> 读者评论区留言板（按聊天独立）</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-pop-sticky"><i class="fa-solid fa-up-right-from-square"></i> 弹出独立便签小窗</button>
                                </div>
                            </div>
                            <div class="st-gmdp-lowweight-ribbon" id="st-gmdp-note-ribbon">
                                <i class="fa-solid fa-feather"></i>
                                <span><strong>读者模式：评论和提建议</strong>。可写“这段推进太慢，希望下回合多一点角色互动”“想看一个立场复杂的新配角”“前面某处处理得不够好，后面希望补足”。作者会参考你的意见，但可按人物动机、剧情节奏和因果决定怎么处理。</span>
                            </div>
                            <div class="st-gmdp-card-head">
                                ${toggleButton('note-enable', '本聊便签', 'note-sticky')}
                                <div class="st-gmdp-btn-row">
                                    <div class="st-gmdp-segmented" title="切换指令权重模式">
                                        <button type="button" class="st-gmdp-seg-btn" data-note-weight="low">读者模式 · 评论建议</button>
                                        <button type="button" class="st-gmdp-seg-btn" data-note-weight="high">编辑模式 · 指定方向</button>
                                    </div>
                                    <div class="st-gmdp-segmented" title="切换生效轮次">
                                        <button type="button" class="st-gmdp-seg-btn" data-note-scope="turn">仅本轮</button>
                                        <button type="button" class="st-gmdp-seg-btn" data-note-scope="persistent">持续生效</button>
                                    </div>
                                </div>
                            </div>
                            <textarea class="st-gmdp-textarea" id="st-gmdp-note-text" style="min-height:130px;" placeholder="读者模式：这段哪里不满、后续想看什么、想加什么配角、前文哪里希望补好。编辑模式：明确写出要求后续优先安排的剧情方向或调整项。"></textarea>
                            <div class="st-gmdp-hint" style="margin-top:6px;">读者模式表达期待，作者可结合剧情决定是否采纳；编辑模式明确指定方向，导演会优先写入后续规划。两种模式都按当前聊天单独保存。</div>
                            <div class="st-gmdp-card-head">
                                <span id="st-gmdp-note-count" style="font-size:11.5px;color:var(--gmdp-ink-dim);">0 字</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-note-clear">清空留言</button>
                                </div>
                            </div>
                            <div class="st-gmdp-divider"></div>
                            <div class="st-gmdp-check-row">
                                <label title="负责后续连载方向和长期节奏规划"><input type="checkbox" id="st-gmdp-note-to-a" ${cfg.readerNoteToStageA !== false ? 'checked' : ''} /> 发给大纲（Stage A）</label>
                                <label title="负责当前这次生成前的单章安排"><input type="checkbox" id="st-gmdp-note-to-b" ${cfg.readerNoteToStageB !== false ? 'checked' : ''} /> 发给细纲（Stage B）</label>
                                <label><input type="checkbox" id="st-gmdp-note-to-main" ${cfg.readerNoteToMain ? 'checked' : ''} /> 同时附注给主模型（默认关，防权重叠加过高）</label>
                            </div>
                            <div class="st-gmdp-hint" style="margin-top:6px;">大纲和细纲可独立勾选：只勾大纲、只勾细纲，或两者都勾。读者模式传给细纲时仍表示长期兴趣，不要求本章立刻演完；主模型直收为额外选项。</div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">全局默认偏好（仅在本聊未开启便签时兜底）</span>
                                <div class="st-gmdp-segmented">
                                    <button type="button" class="st-gmdp-seg-btn" data-gnote-weight="low">读者模式</button>
                                    <button type="button" class="st-gmdp-seg-btn" data-gnote-weight="high">编辑模式</button>
                                </div>
                            </div>
                            ${toggleButton('gnote-enable', '全局默认便签', 'globe')}
                            <textarea class="st-gmdp-textarea" id="st-gmdp-gnote-text" style="min-height:76px;" placeholder="可填跨存档通用的阅读口味……"></textarea>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-title" id="st-gmdp-note-preview-title">实际发送的低权重读者便签拼接预览</div>
                            <pre class="st-gmdp-readonly-pre" id="st-gmdp-note-preview"></pre>
                        </div>
                    </section>

                    <!-- Presets IDE -->
                    <section class="st-gmdp-pane" data-pane="presets">
                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <div class="st-gmdp-btn-row st-gmdp-preset-picker">
                                    <select id="st-gmdp-preset-select" class="st-gmdp-preset-select"></select>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-preset-new">另存副本</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-preset-export">导出 JSON</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-preset-import">导入 JSON</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-preset-reset">重置内置</button>
                                    <input type="file" id="st-gmdp-preset-file" accept=".json,application/json" style="display:none;" />
                                </div>
                            </div>
                            <div class="st-gmdp-card-sub" id="st-gmdp-preset-desc"></div>
                            <div class="st-gmdp-pill-row" id="st-gmdp-preset-contract"></div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <div class="st-gmdp-segmented">
                                    <button type="button" class="st-gmdp-seg-btn is-active" data-preset-group="stageA">Stage A 宏观导演</button>
                                    <button type="button" class="st-gmdp-seg-btn" data-preset-group="stageB">Stage B 单章细纲</button>
                                    <button type="button" class="st-gmdp-seg-btn" data-preset-group="wrappers">注入包装模板</button>
                                </div>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-mod-add"><i class="fa-solid fa-plus"></i> 新增模块</button>
                            </div>
                            <div class="st-gmdp-ide">
                                <div class="st-gmdp-mod-list" id="st-gmdp-mod-list"></div>
                                <div id="st-gmdp-mod-editor" style="display:flex;flex-direction:column;gap:10px;"></div>
                            </div>
                        </div>
                    </section>

                    <!-- Settings -->
                    <section class="st-gmdp-pane" data-pane="settings">
                        <div class="st-gmdp-card" id="st-gmdp-api-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">API 连接配置（支持多配置 Profile）</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-settings-glossary"><i class="fa-solid fa-circle-question"></i> 参数大白话词典</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-prof-add">新建配置</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-pull-models">拉取模型</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-test-api">测试连接</button>
                                </div>
                            </div>
                            <div class="st-gmdp-field-grid">
                                <div class="st-gmdp-field">
                                    <label>当前选用配置（Stage A）</label>
                                    <select id="st-gmdp-prof-select">${buildApiProfileOptions(cfg, prof.id)}</select>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>配置名称</label>
                                    <input type="text" id="st-gmdp-prof-name" value="${escapeHtml(prof.name)}" />
                                </div>
                                <div class="st-gmdp-field st-gmdp-field-full">
                                    <label>API Base URL（OpenAI 兼容）</label>
                                    <input type="text" id="st-gmdp-api-url" value="${escapeHtml(prof.apiUrl)}" placeholder="https://api.example.com/v1" />
                                </div>
                                <div class="st-gmdp-field st-gmdp-field-full">
                                    <label>API Key（仅存本地，导出配置时默认自动剥离）</label>
                                    <input type="password" id="st-gmdp-api-key" value="${escapeHtml(prof.apiKey)}" placeholder="sk-..." autocomplete="off" />
                                </div>
                                <div class="st-gmdp-field">
                                    <label>模型名称（可直接手填或点「拉取模型」后下拉选）</label>
                                    <input type="text" id="st-gmdp-model" list="st-gmdp-model-list" value="${escapeHtml(prof.model)}" placeholder="例如：gpt-4.1 / gemini-2.5-pro / deepseek-reasoner" />
                                    <datalist id="st-gmdp-model-list"></datalist>
                                    <div class="st-gmdp-model-picker-wrap is-hidden" id="st-gmdp-model-picker-wrap">
                                        <select id="st-gmdp-model-picker" aria-label="选择已拉取模型"></select>
                                    </div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>请求通道</label>
                                    <div class="st-gmdp-segmented is-wide" id="st-gmdp-transport" role="group" aria-label="请求通道">
                                        <button type="button" class="st-gmdp-seg-btn ${prof.transport !== 'direct' ? 'is-active' : ''}" data-transport="proxy">后端代理（推荐）</button>
                                        <button type="button" class="st-gmdp-seg-btn ${prof.transport === 'direct' ? 'is-active' : ''}" data-transport="direct">浏览器直连</button>
                                    </div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>思考强度（reasoning_effort）</label>
                                    <select id="st-gmdp-effort">
                                        <option value="off" ${prof.reasoningEffort === 'off' ? 'selected' : ''}>关闭（off，旧中转兼容）</option>
                                        <option value="low" ${prof.reasoningEffort === 'low' ? 'selected' : ''}>低（low）</option>
                                        <option value="medium" ${prof.reasoningEffort === 'medium' ? 'selected' : ''}>中（medium，推荐）</option>
                                        <option value="high" ${prof.reasoningEffort === 'high' ? 'selected' : ''}>高（high）</option>
                                    </select>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>Stage A 重试次数（解析/API失败，0~5）</label>
                                    <input type="number" id="st-gmdp-retry" min="0" max="5" value="${cfg.autoRetryCount}" />
                                    <div class="st-gmdp-hint">填写失败后额外请求次数；解析校验、网络/超时与 429/5xx 会重试，认证或不支持参数等错误会直接提示。</div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>温度（temperature）/ 最大输出（max_tokens）/ 超时(秒)</label>
                                    <div class="st-gmdp-triple-grid">
                                        <input type="number" id="st-gmdp-temp" min="0" max="2" step="0.05" value="${cfg.temperature}" title="temperature" />
                                        <input type="number" id="st-gmdp-maxtok" min="512" max="128000" step="512" value="${cfg.maxTokens}" title="max_tokens" />
                                        <input type="number" id="st-gmdp-timeout" min="15" max="600" value="${cfg.timeoutSec}" title="超时秒数" />
                                    </div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>读取历史楼层数（1~50）</label>
                                    <input type="number" id="st-gmdp-turns" min="1" max="50" value="${cfg.historyTurns}" />
                                </div>
                                <div class="st-gmdp-field">
                                    <label>导演回复格式（Stage A 与 B 共用）</label>
                                    <select id="st-gmdp-response-format">
                                        <option value="xml" ${cfg.responseFormat === 'xml' ? 'selected' : ''}>XML 标签（默认）</option>
                                        <option value="json" ${cfg.responseFormat === 'json' ? 'selected' : ''}>JSON（提示模型输出，兼容面广）</option>
                                        <option value="json_object" ${cfg.responseFormat === 'json_object' ? 'selected' : ''}>JSON Object（接口强制合法 JSON，需服务端支持）</option>
                                    </select>
                        <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;" title="多次重试后若确认输出内容勉强可用、仅缺次要栏目或格式偏松可勾选；注：开启后正文效果通常仍在，但前端评分、风险等部分面板字段可能无法正常显示"><input type="checkbox" id="st-gmdp-lenient" ${cfg.lenientParsing ? 'checked' : ''} /> 宽松解析模式（开启后部分前端面板/评分可能显示不全）</label>
                                    <div class="st-gmdp-hint">JSON 只改变回包外壳，内部导演正文和细纲仍保留原有栏位检查。若接口不支持 JSON Object，选「JSON」即可。</div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>额外请求头 JSON（可选）</label>
                                    <input type="text" id="st-gmdp-extra-headers" value="${escapeHtml(prof.extraHeadersJson || '')}" placeholder='{"X-Custom":"1"}' />
                                </div>
                                <div class="st-gmdp-field">
                                    <label>额外请求体 JSON（可选）</label>
                                    <input type="text" id="st-gmdp-extra-body" value="${escapeHtml(prof.extraBodyJson || '')}" placeholder='{"top_p":0.9}' />
                                </div>
                                <div class="st-gmdp-field st-gmdp-field-full">
                                    <div class="st-gmdp-inline-status is-hidden" id="st-gmdp-pull-status"></div>
                                </div>
                            </div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">Stage B · 发包前单章细纲</span>
                                <span class="st-gmdp-pill">默认沿用上方主 API 连接</span>
                            </div>
                            <div class="st-gmdp-hint">默认直接继承上方 API 地址、密钥、模型与思考强度（输出上限默认 32000，如需微调可在下方高级设置里改）；细纲解析校验、网络/超时与 429/5xx 按下方重试次数重试，仍失败会自动跳过并直出正文。</div>
                            <div class="st-gmdp-field" style="margin-top:4px;">
                                <label>重新生成 / Swipe 时要不要重抽细纲</label>
                                <div class="st-gmdp-segmented is-wide" role="group" aria-label="重新生成细纲策略">
                                    <button type="button" class="st-gmdp-seg-btn ${(cfg.architectRegenMode || 'adaptive') === 'adaptive' ? 'is-active' : ''}" data-arch-regen="adaptive">智能复用（改快照必重抽）</button>
                                    <button type="button" class="st-gmdp-seg-btn ${cfg.architectRegenMode === 'always' ? 'is-active' : ''}" data-arch-regen="always">总是重抽</button>
                                    <button type="button" class="st-gmdp-seg-btn ${cfg.architectRegenMode === 'reuse' ? 'is-active' : ''}" data-arch-regen="reuse">总是复用</button>
                                </div>
                            </div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">诊断与配置备份</span>
                            </div>
                            <div class="st-gmdp-btn-row">
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-copy-diag"><i class="fa-solid fa-stethoscope"></i> 复制脱敏诊断报告</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-export-cfg">导出配置（自动剥离 API Key）</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-import-cfg">导入配置</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-reset-pos">重置悬浮球/便签位置</button>
                                <input type="file" id="st-gmdp-cfg-file" accept=".json,application/json" style="display:none;" />
                            </div>
                            <div class="st-gmdp-hint">反馈 Bug 时优先点「复制脱敏诊断报告」：自动剥离 API Key、请求头与所有剧情/留言原文。proxy 模式下「拉取模型」不转发自定义请求头，需要时请切 direct 或手填模型名。</div>
                        </div>

                        <details id="st-gmdp-advanced-details" class="st-gmdp-card">
                            <summary style="cursor:pointer;font-weight:600;font-size:13px;padding:2px 0;">高级设置（默认已调优，新手请勿乱改）</summary>
                            <div style="display:flex;flex-direction:column;gap:12px;margin-top:12px;">
                                <div class="st-gmdp-card-title">注入位置与角色（零侵入原生接口，不改写世界书）</div>
                                <div class="st-gmdp-field-grid-3">
                                    <div class="st-gmdp-field">
                                        <label>注入位置</label>
                                        <select id="st-gmdp-pos">
                                            <option value="in_chat" ${cfg.injectPosition === 'in_chat' ? 'selected' : ''}>聊天内插入（in_chat，推荐）</option>
                                            <option value="in_prompt" ${cfg.injectPosition === 'in_prompt' ? 'selected' : ''}>主提示末尾（in_prompt）</option>
                                            <option value="before_prompt" ${cfg.injectPosition === 'before_prompt' ? 'selected' : ''}>最前面（before_prompt）</option>
                                            <option value="preset_slot" ${cfg.injectPosition === 'preset_slot' ? 'selected' : ''}>预设占位符（preset_slot）</option>
                                        </select>
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>插入深度（1=最新输入前）</label>
                                        <input type="number" id="st-gmdp-depth" min="0" max="20" value="${cfg.injectDepth}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>注入角色</label>
                                        <div class="st-gmdp-segmented is-wide" id="st-gmdp-role" role="group" aria-label="注入角色">
                                            <button type="button" class="st-gmdp-seg-btn ${cfg.injectRole !== 'user' ? 'is-active' : ''}" data-inject-role="system">system（推荐）</button>
                                            <button type="button" class="st-gmdp-seg-btn ${cfg.injectRole === 'user' ? 'is-active' : ''}" data-inject-role="user">user（兼容）</button>
                                        </div>
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>预设占位符（仅 preset_slot 模式）</label>
                                        <input type="text" id="st-gmdp-slot-token" value="${escapeHtml(cfg.presetSlotToken || '')}" placeholder="[[GM_DIRECTOR_SLOT]]" />
                                    </div>
                                    <div class="st-gmdp-field st-gmdp-field-full">
                                        <label>自定义尾锁识别正则（可选，防止占位符兜底误插在 prefill 后）</label>
                                        <input type="text" id="st-gmdp-tail-re" value="${escapeHtml(cfg.tailPrefillRegex || '')}" placeholder="无用户消息时可指定系统尾锁" />
                                    </div>
                                </div>
                                <div class="st-gmdp-divider"></div>
                                <div class="st-gmdp-card-title">Stage B 高级参数</div>
                                <div class="st-gmdp-field-grid-3">
                                    <div class="st-gmdp-field">
                                        <label>细纲 API 配置</label>
                                        <select id="st-gmdp-arch-prof-select"><option value="">继承主配置</option>${buildApiProfileOptions(cfg, cfg.architectProfileId)}</select>
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>细纲覆盖模型（可选）</label>
                                        <input type="text" id="st-gmdp-arch-model" list="st-gmdp-model-list" value="${escapeHtml(cfg.architectModel || '')}" placeholder="留空继承配置" />
                                        <div class="st-gmdp-model-picker-wrap is-hidden" id="st-gmdp-arch-model-picker-wrap">
                                            <select id="st-gmdp-arch-model-picker" aria-label="选择细纲模型"></select>
                                        </div>
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>细纲思考强度（reasoning_effort）</label>
                                        <select id="st-gmdp-arch-effort">
                                            <option value="inherit" ${(cfg.architectReasoningEffort || 'inherit') === 'inherit' ? 'selected' : ''}>跟随主配置（inherit）</option>
                                            <option value="off" ${cfg.architectReasoningEffort === 'off' ? 'selected' : ''}>关闭（off）</option>
                                            <option value="low" ${cfg.architectReasoningEffort === 'low' ? 'selected' : ''}>低（low）</option>
                                            <option value="medium" ${cfg.architectReasoningEffort === 'medium' ? 'selected' : ''}>中（medium）</option>
                                            <option value="high" ${cfg.architectReasoningEffort === 'high' ? 'selected' : ''}>高（high）</option>
                                        </select>
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>细纲重试次数（0~2）/ 超时(s) / MaxTok</label>
                                        <div class="st-gmdp-triple-grid">
                                            <input type="number" id="st-gmdp-arch-retry" min="0" max="2" value="${cfg.architectRetryCount}" />
                                            <input type="number" id="st-gmdp-arch-timeout" min="15" max="600" value="${cfg.architectTimeoutSec}" />
                                            <input type="number" id="st-gmdp-arch-maxtok" min="1024" max="65536" step="512" value="${cfg.architectMaxTokens}" />
                                        </div>
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>战斗开始标记正则（可选）</label>
                                        <input type="text" id="st-gmdp-combat-start" value="${escapeHtml(cfg.combatStartRegex || '')}" placeholder="留空不检测" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>战斗结束标记正则（可选）</label>
                                        <input type="text" id="st-gmdp-combat-end" value="${escapeHtml(cfg.combatEndRegex || '')}" placeholder="留空不检测" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>场外讨论变量名（可选）</label>
                                        <input type="text" id="st-gmdp-ooc-var" value="${escapeHtml(cfg.oocVariableName || '')}" placeholder="留空不检测" />
                                    </div>
                                </div>
                                <div class="st-gmdp-divider"></div>
                                <div class="st-gmdp-card-title">自填规则：目标字数、标签清洗、上下文读取与输出体检</div>
                                <div class="st-gmdp-hint">下方所有“输出体检”开关<strong>仅检查导演自己生成的后台笔记，绝不会删改你的聊天正文或用户输入</strong>。拿不准含义可点上方「参数大白话词典」。</div>
                                <div class="st-gmdp-field-grid-3">
                                    <div class="st-gmdp-field">
                                        <label title="希望主正文每章大概多少字；填 0 代表按上下文动态适配">目标最小字数（0=动态）</label>
                                        <input type="number" id="st-gmdp-min-words" min="0" max="50000" value="${cfg.targetMinWords}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="希望主正文每章大概上限多少字；填 0 代表动态适配">目标最大字数（0=动态）</label>
                                        <input type="number" id="st-gmdp-max-words" min="0" max="50000" value="${cfg.targetMaxWords}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="可选：如果你使用的酒馆预设里有字数宏，可填在这里自动读取">自定义字数宏（可选）</label>
                                        <input type="text" id="st-gmdp-word-macro" value="${escapeHtml(cfg.targetWordMacro || '')}" placeholder="如 {{getvar::len}}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="如果主模型正文被包在自定义 XML 标签内（如 <content>...</content>），在这里填标签名；纯文本留空">正文提取 XML 标签（留空=纯文本）</label>
                                        <input type="text" id="st-gmdp-prose-tag" value="${escapeHtml(cfg.proseTag || '')}" placeholder="如 content 或留空" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="逗号分隔。发给导演前自动剔除这些思考标签里的内容，省 Token 防干扰">思考隐藏标签列表（自动剔除）</label>
                                        <input type="text" id="st-gmdp-think-tags" value="${escapeHtml(cfg.thinkingTags || '')}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="逗号分隔。发给导演前自动忽略这些非正文块（如状态栏/选项/变量更新）">忽略块标签列表（自动剔除）</label>
                                        <input type="text" id="st-gmdp-skip-tags" value="${escapeHtml(cfg.skipBlockTags || '')}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="全书累计净字数小于该值时视作开篇展现期，提醒导演先立世不急着强行爆发大高潮">开篇展现期字数阈值</label>
                                        <input type="number" id="st-gmdp-open-chars" min="0" max="200000" step="1000" value="${cfg.openingPhaseMaxChars}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="仅用于 Stage B 体检栏提示细纲是否偏短，不会截断输出">细纲理想下限字数</label>
                                        <input type="number" id="st-gmdp-bp-min" min="100" max="3000" value="${cfg.blueprintIdealMinChars}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label title="仅用于 Stage B 体检栏提示细纲是否偏长，不会截断输出">细纲理想上限字数</label>
                                        <input type="number" id="st-gmdp-bp-max" min="300" max="6000" value="${cfg.blueprintIdealMaxChars}" />
                                    </div>
                                </div>
                                <div class="st-gmdp-check-group">
                                    <div class="st-gmdp-check-group-title">① 导演输出体检 <span class="st-gmdp-check-group-sub">（只校验导演笔记，不改你的聊天消息）</span></div>
                                    <div class="st-gmdp-check-row">
                                        <label title="检测导演笔记里是否误写了 HP/MP/SP/EXP/Lv 等游戏面板数值词"><input type="checkbox" id="st-gmdp-chk-panel" ${cfg.blockPanelStats ? 'checked' : ''} /> 禁面板数值词（HP/MP/Lv）</label>
                                        <label title="检测导演笔记里是否打破第四面墙写出“玩家 / <input> / 回合指令”，不会删改你的输入"><input type="checkbox" id="st-gmdp-chk-offscreen" ${cfg.blockOffscreenWords ? 'checked' : ''} /> 禁打破第四面墙（“玩家”/&lt;input&gt;）</label>
                                        <label title="提醒导演改用角色本名或 {{user}} 称呼你，不要直接写裸“主角”二字"><input type="checkbox" id="st-gmdp-chk-protag" ${cfg.blockBareProtag ? 'checked' : ''} /> 禁裸写“主角”（改叫本名或 {{user}}）</label>
                                        <label title="默认保留已编辑章节原来的评分与趋势；开启后，只有正文与评分时一致的章节才参与当前评分和后续走势"><input type="checkbox" id="st-gmdp-match-edited" ${cfg.matchEditedSnapshots ? 'checked' : ''} /> 严格匹配编辑后的正文（默认关闭）</label>
                                        <label title="用本地规则统计中文对话比例、感叹号、跑腿词等读感数据给导演参考；英文卡建议关闭"><input type="checkbox" id="st-gmdp-telemetry" ${cfg.enableProseTelemetry ? 'checked' : ''} /> 中文读感遥测（英文卡建议关）</label>
                                        <label title="允许 Stage A/B 在满足三道防滥用门槛时规划 &lt;camera&gt; 多视角切镜；关闭后全程锚定 {{user}} 单一主视角，不规划也不扣分"><input type="checkbox" id="st-gmdp-chk-multipov" ${cfg.enableMultiPov !== false ? 'checked' : ''} /> 启用多视角切镜规划（&lt;camera&gt;）</label>
                        <label title="开启后 Stage A/B 将面板文字、<ruby>、CSS 卡片与技能特效符号视为合法视觉小说格式，不作为冗余或扣分项"><input type="checkbox" id="st-gmdp-chk-ignore-panels" ${cfg.ignorePanelAndSkillMarkup === true ? 'checked' : ''} /> 豁免面板文字与技能符号（视觉小说模式）</label>
                        <label title="开启后 Stage B 遇到正式战斗/正式切磋/生死对决时须停在开战入口，禁预演胜负；非正式小摩擦不受限"><input type="checkbox" id="st-gmdp-chk-stop-combat" ${cfg.stopBlueprintAtFormalCombat === true ? 'checked' : ''} /> 细纲遇正式战斗自动停表（交由正文掷骰）</label>
                                    </div>
                                </div>
                                <div class="st-gmdp-check-group">
                                    <div class="st-gmdp-check-group-title">② 上下文读取与清洗 <span class="st-gmdp-check-group-sub">（决定发给导演参考哪些资料）</span></div>
                                    <div class="st-gmdp-check-row">
                                        <label title="读取当前角色卡自带的蓝灯/绿灯世界书条目（含 1 跳递归）"><input type="checkbox" id="st-gmdp-wi" ${cfg.includeCharacterWorldbook ? 'checked' : ''} /> 读角色绑定世界书</label>
                                        <label title="若安装了 ST-Prompt-Template，只读编译 EJS 动态世界书；没装会自动跳过不报错"><input type="checkbox" id="st-gmdp-ejs" ${cfg.wiRenderEjs !== false ? 'checked' : ''} /> 编译 EJS（无插件自动跳过）</label>
                                        <label title="自动过滤世界书中标记了 [mvu_update] 的变量更新指令条目，省 Token 防干扰"><input type="checkbox" id="st-gmdp-skip-mvu" ${cfg.skipMvuUpdateEntries !== false ? 'checked' : ''} /> 跳过 [mvu_update] 变量指令</label>
                                        <label title="把你酒馆里开启的显示/清洗正则跑一遍后再交给导演，避免读到界面装饰代码"><input type="checkbox" id="st-gmdp-regex" ${cfg.applyStRegex !== false ? 'checked' : ''} /> 应用酒馆正则</label>
                                        <label title="把当前角色卡的人物与世界设定摘要发给导演"><input type="checkbox" id="st-gmdp-card" ${cfg.includeCard ? 'checked' : ''} /> 读角色卡设定</label>
                                        <label title="把你在酒馆设置的个人角色档案（Persona）发给导演，方便理解你的性格底色防 OOC"><input type="checkbox" id="st-gmdp-persona" ${cfg.includePersona ? 'checked' : ''} /> 读你的 Persona 人设档案</label>
                                        <label title="如果卡片使用 MVU 状态变量（stat_data），裁剪噪声后发给导演参考当前道具/进度"><input type="checkbox" id="st-gmdp-mvu" ${cfg.includeMvu ? 'checked' : ''} /> 读 stat_data 状态变量</label>
                                    </div>
                                    <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--gmdp-line, rgba(255,255,255,0.12));">
                                        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                                            <span style="font-size:12px;font-weight:600;">额外勾选全局世界书</span>
                                            <span id="st-gmdp-extra-wb-count" style="font-size:11px;opacity:0.8;">已选 ${(Array.isArray(cfg.extraWorldbookNames) ? cfg.extraWorldbookNames : []).length} 本</span>
                                        </div>
                                        <div style="font-size:11px;opacity:0.75;margin-bottom:6px;">默认留空（防误带数 MB 无关大书）；仅勾选需交给 Stage A/B 参考的全局规则书（与角色绑定书自动去重，仍跳过禁用/[mvu_update]/代码条目）。</div>
                                        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">
                                            <input type="text" id="st-gmdp-extra-wb-search" placeholder="搜索世界书名…" style="flex:1;min-width:130px;" />
                                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-extra-wb-pick-active">勾选当前启用全局书</button>
                                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-extra-wb-clear">清空</button>
                                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-extra-wb-refresh">刷新列表</button>
                                        </div>
                                        <div id="st-gmdp-extra-wb-list" style="max-height:170px;overflow-y:auto;border:1px solid var(--gmdp-line, rgba(255,255,255,0.16));border-radius:8px;padding:6px 8px;display:flex;flex-direction:column;gap:4px;">
                                            <span style="font-size:11px;opacity:0.7;">正在读取世界书列表…</span>
                                        </div>
                                    </div>
                                </div>
                                <div class="st-gmdp-check-group">
                                    <div class="st-gmdp-check-group-title">③ 运行与界面开关</div>
                                    <div class="st-gmdp-field" style="max-width:260px;margin:4px 0 8px;">
                                        <label title="仅控制 Stage A 导演笔记的自动更新频率；手动推演不受影响，Stage B 仍按每次发包生成或复用细纲">导演笔记更新频率</label>
                                        <select id="st-gmdp-director-interval">
                                            <option value="1" ${cfg.directorUpdateInterval === 1 ? 'selected' : ''}>每个定稿回合</option>
                                            <option value="2" ${cfg.directorUpdateInterval === 2 ? 'selected' : ''}>每 2 个定稿回合</option>
                                            <option value="3" ${cfg.directorUpdateInterval === 3 ? 'selected' : ''}>每 3 个定稿回合</option>
                                            <option value="5" ${cfg.directorUpdateInterval === 5 ? 'selected' : ''}>每 5 个定稿回合</option>
                                            <option value="10" ${cfg.directorUpdateInterval === 10 ? 'selected' : ''}>每 10 个定稿回合</option>
                                        </select>
                                    </div>
                                    <div class="st-gmdp-check-row">
                                        <label title="开启后可实时在顶部提示条和总览里看到生成字数进度"><input type="checkbox" id="st-gmdp-stream" ${cfg.stream ? 'checked' : ''} /> SSE 流式输出</label>
                                        <label title="避免把第 0 楼的开场白当成第 1 章去复盘打分"><input type="checkbox" id="st-gmdp-skip0" ${cfg.skipFirstMessage ? 'checked' : ''} /> 跳过首楼开场白</label>
                                        <label title="隐藏右下角悬浮球后，仍可在酒馆扩展菜单或扩展面板里打开工作台"><input type="checkbox" id="st-gmdp-show-orb" ${cfg.showFloatingOrb !== false ? 'checked' : ''} /> 显示右下角悬浮球</label>
                                    </div>
                                </div>
                                <div class="st-gmdp-divider"></div>
                                <details id="st-gmdp-transport-details">
                                    <summary style="cursor:pointer;font-weight:600;font-size:12.5px;padding:2px 0;">破限 · 防路由 · 防截断（默认全关）</summary>
                                    <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
                                        <div class="st-gmdp-warn-note">只影响导演自己的后台请求，不改预设、世界书和主聊天。平时保持「完全关闭」；鼠标放选项上或点小问号 <b>?</b> 可看超详细大白话解释。</div>
                                        <div class="st-gmdp-btn-row" id="st-gmdp-tg-preset-row">
                                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-tg-preset-btn" data-tg-preset="off" title="${escapeHtml(GUARD_HELP_TEXT.preset_off)}">完全关闭</button>
                                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-tg-preset-btn" data-tg-preset="light" title="${escapeHtml(GUARD_HELP_TEXT.preset_light)}">轻度（推荐先试）</button>
                                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-tg-preset-btn" data-tg-preset="medium" title="${escapeHtml(GUARD_HELP_TEXT.preset_medium)}">中度</button>
                                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-tg-preset-btn" data-tg-preset="heavy" title="${escapeHtml(GUARD_HELP_TEXT.preset_heavy)}">重度</button>
                                            <button type="button" class="st-gmdp-tg-q" data-tg-help="preset_light" title="点看 4 档说明">?</button>
                                        </div>
                                        <div class="st-gmdp-tg-status" id="st-gmdp-tg-status">${escapeHtml(describeGuardState(cfg.transportGuards))}</div>
                                        <div class="st-gmdp-tg-help is-hidden" id="st-gmdp-tg-help-box"></div>
                                        <details id="st-gmdp-tg-custom-details" style="border:1px solid var(--gmdp-line);border-radius:9px;padding:8px 10px;background:var(--gmdp-bg-elev);">
                                            <summary style="cursor:pointer;font-size:12px;color:var(--gmdp-ink-2);font-weight:600;">手动细调（一般不用动，关着的主项会自动禁用对应子项）</summary>
                                            <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
                                                <div class="st-gmdp-check-row">
                                                    <label title="${escapeHtml(GUARD_HELP_TEXT.jbEnabled)}"><input type="checkbox" id="st-gmdp-tg-jb" ${cfg.transportGuards?.jbEnabled ? 'checked' : ''} /> 破限 <button type="button" class="st-gmdp-tg-q" data-tg-help="jbEnabled">?</button></label>
                                                    <label id="st-gmdp-tg-jb-cp-wrap" title="${escapeHtml(GUARD_HELP_TEXT.jbInjectCheckpoint)}"><input type="checkbox" id="st-gmdp-tg-jb-cp" ${cfg.transportGuards?.jbInjectCheckpoint !== false ? 'checked' : ''} /> 让模型别想歪 <button type="button" class="st-gmdp-tg-q" data-tg-help="jbInjectCheckpoint">?</button></label>
                                                    <label title="${escapeHtml(GUARD_HELP_TEXT.antiRouteClean)}"><input type="checkbox" id="st-gmdp-tg-route-clean" ${cfg.transportGuards?.antiRouteClean ? 'checked' : ''} /> 防路由清洗 <button type="button" class="st-gmdp-tg-q" data-tg-help="antiRouteClean">?</button></label>
                                                    <label title="${escapeHtml(GUARD_HELP_TEXT.streamToolAntiRoute)}"><input type="checkbox" id="st-gmdp-tg-route-tool" ${cfg.transportGuards?.streamToolAntiRoute ? 'checked' : ''} /> 流式假工具防路由 <button type="button" class="st-gmdp-tg-q" data-tg-help="streamToolAntiRoute">?</button></label>
                                                </div>
                                                <div class="st-gmdp-field-grid-3">
                                                    <div class="st-gmdp-field">
                                                        <label title="${escapeHtml(GUARD_HELP_TEXT.paddingChars)}">开头中性噪音稀释 <button type="button" class="st-gmdp-tg-q" data-tg-help="paddingChars">?</button></label>
                                                        <select id="st-gmdp-tg-pad">
                                                            <option value="0" ${(Number(cfg.transportGuards?.paddingChars) || 0) === 0 ? 'selected' : ''}>关闭（0 字）</option>
                                                            <option value="2000" ${Number(cfg.transportGuards?.paddingChars) === 2000 ? 'selected' : ''}>轻度（约 2000 字）</option>
                                                            <option value="4000" ${Number(cfg.transportGuards?.paddingChars) === 4000 ? 'selected' : ''}>较强（约 4000 字）</option>
                                                        </select>
                                                    </div>
                                                    <div class="st-gmdp-field">
                                                        <label title="${escapeHtml(GUARD_HELP_TEXT.escapeMode)}">内容转义 <button type="button" class="st-gmdp-tg-q" data-tg-help="escapeMode">?</button></label>
                                                        <select id="st-gmdp-tg-esc-mode">
                                                            <option value="off" ${(cfg.transportGuards?.escapeMode || 'off') === 'off' ? 'selected' : ''}>关闭（off）</option>
                                                            <option value="broken_bar" ${cfg.transportGuards?.escapeMode === 'broken_bar' ? 'selected' : ''}>截断符轻转（¦，最省 Token）</option>
                                                            <option value="b64" ${cfg.transportGuards?.escapeMode === 'b64' ? 'selected' : ''}>Base64 编码</option>
                                                            <option value="unicode" ${cfg.transportGuards?.escapeMode === 'unicode' ? 'selected' : ''}>Unicode 编码</option>
                                                        </select>
                                                    </div>
                                                    <div class="st-gmdp-field" id="st-gmdp-tg-esc-str-wrap">
                                                        <label title="${escapeHtml(GUARD_HELP_TEXT.escapeStrength)}">转义范围 <button type="button" class="st-gmdp-tg-q" data-tg-help="escapeStrength">?</button></label>
                                                        <select id="st-gmdp-tg-esc-str">
                                                            <option value="medium" ${(cfg.transportGuards?.escapeStrength || 'medium') === 'medium' ? 'selected' : ''}>只转敏感词句（medium）</option>
                                                            <option value="high" ${cfg.transportGuards?.escapeStrength === 'high' ? 'selected' : ''}>转全部剧情（high）</option>
                                                            <option value="extreme" ${cfg.transportGuards?.escapeStrength === 'extreme' ? 'selected' : ''}>短块强转（extreme）</option>
                                                        </select>
                                                    </div>
                                                    <div class="st-gmdp-field">
                                                        <label title="${escapeHtml(GUARD_HELP_TEXT.antiTruncMode)}">防截断方式 <button type="button" class="st-gmdp-tg-q" data-tg-help="antiTruncMode">?</button></label>
                                                        <select id="st-gmdp-tg-trunc-mode">
                                                            <option value="off" ${(cfg.transportGuards?.antiTruncMode || 'off') === 'off' ? 'selected' : ''}>关闭（off）</option>
                                                            <option value="curtain" ${cfg.transportGuards?.antiTruncMode === 'curtain' ? 'selected' : ''}>分幕标签包裹（最稳）</option>
                                                            <option value="json_shell" ${cfg.transportGuards?.antiTruncMode === 'json_shell' ? 'selected' : ''}>JSON 分段包裹</option>
                                                            <option value="tool_transport" ${cfg.transportGuards?.antiTruncMode === 'tool_transport' ? 'selected' : ''}>走工具通道返回</option>
                                                        </select>
                                                    </div>
                                                    <div class="st-gmdp-field" id="st-gmdp-tg-trunc-str-wrap">
                                                        <label title="${escapeHtml(GUARD_HELP_TEXT.antiTruncStrength)}">分几段输出 <span id="st-gmdp-tg-trunc-str-note"></span> <button type="button" class="st-gmdp-tg-q" data-tg-help="antiTruncStrength">?</button></label>
                                                        <select id="st-gmdp-tg-trunc-str">
                                                            <option value="low" ${cfg.transportGuards?.antiTruncStrength === 'low' ? 'selected' : ''}>3 段（low）</option>
                                                            <option value="medium" ${(cfg.transportGuards?.antiTruncStrength || 'medium') === 'medium' ? 'selected' : ''}>6 段（medium）</option>
                                                            <option value="high" ${cfg.transportGuards?.antiTruncStrength === 'high' ? 'selected' : ''}>10 段（high）</option>
                                                        </select>
                                                    </div>
                                                    <div class="st-gmdp-field">
                                                        <label title="${escapeHtml(GUARD_HELP_TEXT.antiTruncPostscript)}">结尾防截断尾巴 <button type="button" class="st-gmdp-tg-q" data-tg-help="antiTruncPostscript">?</button></label>
                                                        <select id="st-gmdp-tg-trunc-ps">
                                                            <option value="off" ${(cfg.transportGuards?.antiTruncPostscript || 'off') === 'off' ? 'selected' : ''}>关闭（off）</option>
                                                            <option value="standard" ${cfg.transportGuards?.antiTruncPostscript === 'standard' ? 'selected' : ''}>客观摘要尾巴</option>
                                                            <option value="boost_words" ${cfg.transportGuards?.antiTruncPostscript === 'boost_words' ? 'selected' : ''}>公会铭文尾巴</option>
                                                        </select>
                                                    </div>
                                                </div>
                                                <div class="st-gmdp-check-row" id="st-gmdp-tg-tool-only-row">
                                                    <label id="st-gmdp-tg-force-tool-wrap" title="${escapeHtml(GUARD_HELP_TEXT.antiTruncForceToolCall)}"><input type="checkbox" id="st-gmdp-tg-force-tool" ${cfg.transportGuards?.antiTruncForceToolCall ? 'checked' : ''} /> 强制用工具返回 <button type="button" class="st-gmdp-tg-q" data-tg-help="antiTruncForceToolCall">?</button></label>
                                                    <label id="st-gmdp-tg-outer-cover-wrap" title="${escapeHtml(GUARD_HELP_TEXT.antiTruncOuterCover)}"><input type="checkbox" id="st-gmdp-tg-outer-cover" ${cfg.transportGuards?.antiTruncOuterCover ? 'checked' : ''} /> 开头加掩护短文 <button type="button" class="st-gmdp-tg-q" data-tg-help="antiTruncOuterCover">?</button></label>
                                                </div>
                                            </div>
                                        </details>
                                    </div>
                                </details>
                            </div>
                        </details>
                    </section>

                    ${edition.pane?.({ cfg, toggleButton, escapeHtml }) || ''}
                    <!-- Spoiler -->
                    <section class="st-gmdp-pane" data-pane="spoiler">
                        <div id="st-gmdp-spoiler-area"></div>
                    </section>
                </main>
            </div>
        </div>
    `;
    document.body.appendChild(bd);

    const parseFinite = (v, fallback, min = -Infinity, max = Infinity) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    };
    const bindCheck = (sel, key, fn) => {
        bd.querySelector(sel)?.addEventListener('change', e => {
            const s = getSettings(); s[key] = e.target.checked; saveSettings(); fn?.(e.target.checked);
        });
    };
    const bindVal = (sel, key, xform = v => v, fn) => {
        bd.querySelector(sel)?.addEventListener('change', e => {
            const s = getSettings(); s[key] = xform(e.target.value); saveSettings(); fn?.(s[key]);
        });
    };
    const syncQuickWords = () => {
        const s = getSettings();
        for (const id of ['#st-gmdp-min-words', '#st-gmdp-ov-min-words']) { const el = bd.querySelector(id); if (el) el.value = String(s.targetMinWords); }
        for (const id of ['#st-gmdp-max-words', '#st-gmdp-ov-max-words']) { const el = bd.querySelector(id); if (el) el.value = String(s.targetMaxWords); }
        for (const id of ['#st-gmdp-turns', '#st-gmdp-ov-turns']) { const el = bd.querySelector(id); if (el) el.value = String(s.historyTurns); }
        for (const id of ['#st-gmdp-pos', '#st-gmdp-ov-pos']) { const el = bd.querySelector(id); if (el) el.value = s.injectPosition; }
        renderOverviewAndOrb();
    };
    bd.querySelectorAll('[data-quick-words]').forEach(btn => {
        btn.addEventListener('click', () => {
            const [lo, hi] = String(btn.dataset.quickWords || '').split(',').map(Number);
            if (!Number.isFinite(lo) || !Number.isFinite(hi)) return;
            const s = getSettings();
            s.targetMinWords = lo;
            s.targetMaxWords = hi;
            saveSettings();
            syncQuickWords();
            showTopToast('ready', `已设置目标正文 ${lo}~${hi} 字`, '细纲建议字数将自动按此体量缩放', { autoHideMs: 2800 });
        });
    });

    bd.addEventListener('click', e => { if (e.target === bd) closeModal(); });
    bd.querySelector('#st-gmdp-ov-sticky')?.addEventListener('click', () => toggleStickyNote());
    bd.querySelector('#st-gmdp-ov-guide')?.addEventListener('click', () => setActiveTab('guide'));
    bd.querySelector('#st-gmdp-settings-glossary')?.addEventListener('click', () => {
        setActiveTab('guide');
        const stage = bd.querySelector('.st-gmdp-stage');
        const target = bd.querySelector('#st-gmdp-guide-glossary');
        if (stage && target) {
            requestAnimationFrame(() => {
                const top = Math.max(0, target.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop - 10);
                stage.scrollTo({ top, behavior: 'smooth' });
            });
        }
    });
    bd.querySelector('#st-gmdp-onb-tour')?.addEventListener('click', () => ensureOnboardingTour().start(0));
    bd.querySelector('#st-gmdp-guide-replay-tour')?.addEventListener('click', () => ensureOnboardingTour().start(0));
    bd.querySelector('#st-gmdp-guide-apply-full')?.addEventListener('click', () => applyFullSerializedStarter());
    bd.querySelector('#st-gmdp-onb-guide')?.addEventListener('click', () => setActiveTab('guide'));
    bd.querySelector('#st-gmdp-onb-step1')?.addEventListener('click', () => { setActiveTab('settings'); bd.querySelector('#st-gmdp-api-url')?.focus(); });
    bd.querySelector('#st-gmdp-onb-step2')?.addEventListener('click', () => { setActiveTab('settings'); bd.querySelector('#st-gmdp-test-api')?.focus(); });
    bd.querySelector('#st-gmdp-onb-step3')?.addEventListener('click', () => setActiveTab('guide'));
    bd.querySelector('#st-gmdp-guide-to-settings')?.addEventListener('click', () => setActiveTab('settings'));
    bd.querySelector('#st-gmdp-guide-to-presets')?.addEventListener('click', () => setActiveTab('presets'));
    bd.querySelector('#st-gmdp-guide-to-notes')?.addEventListener('click', () => setActiveTab('notes'));
    bd.querySelector('#st-gmdp-guide-copy-diag')?.addEventListener('click', () => void copyDiagnosticReport());
    bd.querySelector('#st-gmdp-guide-copy-diag-2')?.addEventListener('click', () => void copyDiagnosticReport());
    bd.querySelector('#st-gmdp-copy-diag')?.addEventListener('click', () => void copyDiagnosticReport());
    bindVal('#st-gmdp-ov-min-words', 'targetMinWords', v => Math.floor(parseFinite(v, 0, 0, 100000)), syncQuickWords);
    bindVal('#st-gmdp-ov-max-words', 'targetMaxWords', v => Math.floor(parseFinite(v, 0, 0, 100000)), syncQuickWords);
    bindVal('#st-gmdp-ov-turns', 'historyTurns', v => Math.floor(parseFinite(v, 10, 1, 50)), syncQuickWords);
    bindVal('#st-gmdp-ov-pos', 'injectPosition', String, () => { syncQuickWords(); applyExtensionPrompt(null); });
    bd.querySelector('#st-gmdp-update-pill')?.addEventListener('click', () => setActiveTab('overview'));
    bd.querySelector('#st-gmdp-update-btn')?.addEventListener('click', () => { void handleOneClickUpdate(); });
    bd.querySelector('#st-gmdp-update-check-btn')?.addEventListener('click', e => {
        e.stopPropagation();
        void handleManualUpdateCheck();
    });
    bd.querySelectorAll('[data-narrative-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            const s = getSettings();
            s.narrativeMode = btn.dataset.narrativeMode === 'autopilot' ? 'autopilot' : 'immersive';
            saveSettings();
            renderOverviewAndOrb();
            showTopToast(
                'ready',
                s.narrativeMode === 'autopilot' ? '已切至：半托管连载' : '已切至：沉浸扮演',
                s.narrativeMode === 'autopilot' ? 'Stage A 维护多幕卷纲与近景排期，明显改道仍随你修订' : '恢复默认零干涉模式，绝不预设你的选择',
                { autoHideMs: 2800 },
            );
        });
    });
    bd.querySelectorAll('[data-audit-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            const v = btn.dataset.auditMode;
            const s = getSettings();
            s.auditFeedbackMode = v === 'always' || v === 'never' ? v : 'auto';
            saveSettings();
            applyExtensionPrompt(null);
            renderOverviewAndOrb();
        });
    });
    bd.querySelector('#st-gmdp-ov-preset')?.addEventListener('change', e => {
        const s = getSettings(); s.activePresetId = e.target.value; selectedModuleId = ''; saveSettings(); renderPresetsPane();
    });
    bd.querySelector('#st-gmdp-close')?.addEventListener('click', closeModal);
    bd.querySelector('#st-gmdp-open-logs')?.addEventListener('click', () => toggleLogWindow());
    bd.querySelector('#st-gmdp-err-open-logs')?.addEventListener('click', () => toggleLogWindow(true));
    bd.querySelector('#st-gmdp-open-sticky')?.addEventListener('click', () => toggleStickyNote());
    bd.querySelector('#st-gmdp-pop-sticky')?.addEventListener('click', () => toggleStickyNote(true));
    bd.querySelector('#st-gmdp-theme-toggle')?.addEventListener('click', () => {
        const s = getSettings();
        s.theme = s.theme === 'light' ? 'dark' : 'light';
        saveSettings();
        applyThemeClass();
    });
    bd.querySelectorAll('.st-gmdp-nav-btn').forEach(btn => btn.addEventListener('click', () => setActiveTab(btn.dataset.tab)));

    bindToggle(bd.querySelector('#st-gmdp-enabled'), value => {
        if (!value) cancelDirectorWork();
        getSettings().enabled = value; saveSettings(); applyExtensionPrompt(null); renderOverviewAndOrb();
    });
    bindToggle(bd.querySelector('#st-gmdp-autorun'), value => {
        getSettings().autoRunAfterTurn = value; saveSettings(); renderOverviewAndOrb();
    });
    bd.querySelectorAll('[data-arch-regen]').forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = ['adaptive', 'always', 'reuse'].includes(btn.dataset.archRegen) ? btn.dataset.archRegen : 'adaptive';
            const s = getSettings();
            s.architectRegenMode = mode;
            s.architectReuseOnRegenerate = mode !== 'always';
            saveSettings(); renderOverviewAndOrb();
        });
    });
    bindToggle(bd.querySelector('#st-gmdp-arch-quick'), value => {
        if (!value) cancelDirectorWork({ includeStageA: false });
        getSettings().chapterArchitectEnabled = value; saveSettings(); applyExtensionPrompt(null); renderOverviewAndOrb();
    });
    bindCheck('#st-gmdp-note-to-a', 'readerNoteToStageA');
    bindCheck('#st-gmdp-note-to-b', 'readerNoteToStageB');
    bindCheck('#st-gmdp-note-to-main', 'readerNoteToMain', () => applyExtensionPrompt(null));
    bindCheck('#st-gmdp-lenient', 'lenientParsing');
    bindCheck('#st-gmdp-chk-panel', 'blockPanelStats', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-chk-offscreen', 'blockOffscreenWords', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-chk-protag', 'blockBareProtag', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-match-edited', 'matchEditedSnapshots', () => {
        applyExtensionPrompt(null);
        renderOverviewAndOrb();
        renderSpoilerArea();
    });
    bindCheck('#st-gmdp-telemetry', 'enableProseTelemetry');
    bindCheck('#st-gmdp-chk-multipov', 'enableMultiPov');
    bindCheck('#st-gmdp-chk-ignore-panels', 'ignorePanelAndSkillMarkup');
    bindCheck('#st-gmdp-chk-stop-combat', 'stopBlueprintAtFormalCombat');
    bindCheck('#st-gmdp-wi', 'includeCharacterWorldbook');
    bindCheck('#st-gmdp-ejs', 'wiRenderEjs');
    bindCheck('#st-gmdp-skip-mvu', 'skipMvuUpdateEntries');
    bindCheck('#st-gmdp-regex', 'applyStRegex');
    bindCheck('#st-gmdp-card', 'includeCard');
    bindCheck('#st-gmdp-persona', 'includePersona');
    bindCheck('#st-gmdp-mvu', 'includeMvu');
    bindCheck('#st-gmdp-stream', 'stream');
    bindCheck('#st-gmdp-skip0', 'skipFirstMessage');
    bindCheck('#st-gmdp-show-orb', 'showFloatingOrb', v => orbWrapEl?.classList.toggle('is-hidden', !v));
    edition.bindControls?.({
        bd, bindCheck, bindVal, bindToggle, getSettings, saveSettings,
        applyExtensionPrompt, renderOverviewAndOrb,
    });

    // Global worldbook opt-in multi-select picker (safe dynamic import for headless tests)
    const wbListEl = bd.querySelector('#st-gmdp-extra-wb-list');
    const wbCountEl = bd.querySelector('#st-gmdp-extra-wb-count');
    const wbSearchEl = bd.querySelector('#st-gmdp-extra-wb-search');
    let cachedWorldNames = [];
    let cachedActiveGlobals = [];
    const getSelectedExtraWbs = () => {
        const s = getSettings();
        if (!Array.isArray(s.extraWorldbookNames)) s.extraWorldbookNames = [];
        return s.extraWorldbookNames;
    };
    const renderExtraWbList = () => {
        if (!wbListEl) return;
        const selected = new Set(getSelectedExtraWbs());
        if (wbCountEl) wbCountEl.textContent = `已选 ${selected.size} 本`;
        const q = String(wbSearchEl?.value || '').trim().toLowerCase();
        const allNames = [...new Set([...cachedWorldNames, ...selected])].filter(Boolean);
        const filtered = q ? allNames.filter(n => n.toLowerCase().includes(q)) : allNames;
        if (filtered.length === 0) {
            wbListEl.innerHTML = `<span style="font-size:11px;opacity:0.7;">${allNames.length === 0 ? '暂未读取到世界书列表' : '无匹配的世界书'}</span>`;
            return;
        }
        const activeSet = new Set(cachedActiveGlobals);
        wbListEl.innerHTML = filtered.map(name => {
            const chk = selected.has(name) ? 'checked' : '';
            const badge = activeSet.has(name) ? '<span style="font-size:10px;opacity:0.75;margin-left:4px;">[启用中]</span>' : '';
            return `<label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;line-height:1.35;"><input type="checkbox" class="st-gmdp-extra-wb-chk" data-wb-name="${escapeHtml(name)}" ${chk} /><span>${escapeHtml(name)}${badge}</span></label>`;
        }).join('');
        wbListEl.querySelectorAll('.st-gmdp-extra-wb-chk').forEach(inp => {
            inp.addEventListener('change', e => {
                const name = String(e.target.dataset.wbName || '').trim();
                if (!name) return;
                const s = getSettings();
                const cur = new Set(Array.isArray(s.extraWorldbookNames) ? s.extraWorldbookNames : []);
                if (e.target.checked) cur.add(name);
                else cur.delete(name);
                s.extraWorldbookNames = [...cur];
                saveSettings();
                if (wbCountEl) wbCountEl.textContent = `已选 ${s.extraWorldbookNames.length} 本`;
            });
        });
    };
    const loadExtraWbCatalog = async () => {
        try {
            const wiMod = await import('../../../world-info.js');
            cachedWorldNames = Array.isArray(wiMod?.world_names) ? [...wiMod.world_names].filter(Boolean) : [];
            cachedActiveGlobals = Array.isArray(wiMod?.selected_world_info) ? [...wiMod.selected_world_info].filter(Boolean) : [];
        } catch {
            cachedWorldNames = [];
            cachedActiveGlobals = [];
        }
        renderExtraWbList();
    };
    wbSearchEl?.addEventListener('input', () => renderExtraWbList());
    bd.querySelector('#st-gmdp-extra-wb-refresh')?.addEventListener('click', () => { void loadExtraWbCatalog(); });
    bd.querySelector('#st-gmdp-extra-wb-pick-active')?.addEventListener('click', async () => {
        await loadExtraWbCatalog();
        if (cachedActiveGlobals.length === 0) return;
        const s = getSettings();
        s.extraWorldbookNames = [...new Set([...(Array.isArray(s.extraWorldbookNames) ? s.extraWorldbookNames : []), ...cachedActiveGlobals])];
        saveSettings();
        renderExtraWbList();
    });
    bd.querySelector('#st-gmdp-extra-wb-clear')?.addEventListener('click', () => {
        const s = getSettings();
        s.extraWorldbookNames = [];
        saveSettings();
        renderExtraWbList();
    });
    void loadExtraWbCatalog();

    const syncGuardUiState = () => {
        const g = normalizeTransportGuards(getSettings().transportGuards);
        const setChk = (sel, v) => { const el = bd.querySelector(sel); if (el) el.checked = Boolean(v); };
        const setVal = (sel, v) => { const el = bd.querySelector(sel); if (el) el.value = String(v); };
        setChk('#st-gmdp-tg-jb', g.jbEnabled);
        setChk('#st-gmdp-tg-jb-cp', g.jbInjectCheckpoint);
        setChk('#st-gmdp-tg-route-clean', g.antiRouteClean);
        setChk('#st-gmdp-tg-route-tool', g.streamToolAntiRoute);
        setChk('#st-gmdp-tg-force-tool', g.antiTruncForceToolCall);
        setChk('#st-gmdp-tg-outer-cover', g.antiTruncOuterCover);
        setVal('#st-gmdp-tg-pad', g.paddingChars);
        setVal('#st-gmdp-tg-esc-mode', g.escapeMode);
        setVal('#st-gmdp-tg-esc-str', g.escapeStrength);
        setVal('#st-gmdp-tg-trunc-mode', g.antiTruncMode);
        setVal('#st-gmdp-tg-trunc-str', g.antiTruncStrength);
        setVal('#st-gmdp-tg-trunc-ps', g.antiTruncPostscript);

        // Disable dependent sub-controls clearly when parent toggle is OFF
        const setDis = (inputSel, wrapSel, disabled) => {
            const el = bd.querySelector(inputSel);
            if (el) el.disabled = Boolean(disabled);
            bd.querySelector(wrapSel)?.classList.toggle('is-disabled', Boolean(disabled));
        };
        setDis('#st-gmdp-tg-jb-cp', '#st-gmdp-tg-jb-cp-wrap', !g.jbEnabled);
        setDis('#st-gmdp-tg-esc-str', '#st-gmdp-tg-esc-str-wrap', g.escapeMode === 'off');
        const usesSegments = g.antiTruncMode === 'curtain' || g.antiTruncMode === 'json_shell';
        setDis('#st-gmdp-tg-trunc-str', '#st-gmdp-tg-trunc-str-wrap', !usesSegments);
        const segNote = bd.querySelector('#st-gmdp-tg-trunc-str-note');
        if (segNote) segNote.textContent = usesSegments ? '' : '（未生效）';
        const isToolMode = g.antiTruncMode === 'tool_transport';
        setDis('#st-gmdp-tg-force-tool', '#st-gmdp-tg-force-tool-wrap', !isToolMode);
        setDis('#st-gmdp-tg-outer-cover', '#st-gmdp-tg-outer-cover-wrap', !isToolMode);

        const activePreset = detectGuardPreset(g);
        bd.querySelectorAll('.st-gmdp-tg-preset-btn').forEach(btn => {
            btn.classList.toggle('st-gmdp-btn-primary', btn.dataset.tgPreset === activePreset);
        });
        const statusEl = bd.querySelector('#st-gmdp-tg-status');
        if (statusEl) statusEl.textContent = describeGuardState(g);
    };
    const showGuardHelp = key => {
        const box = bd.querySelector('#st-gmdp-tg-help-box');
        if (!box) return;
        const txt = GUARD_HELP_TEXT[key];
        if (!txt) { box.classList.add('is-hidden'); return; }
        box.textContent = txt;
        box.classList.remove('is-hidden');
    };
    bd.querySelectorAll('.st-gmdp-tg-preset-btn').forEach(btn => btn.addEventListener('click', () => {
        const presetKey = btn.dataset.tgPreset;
        const p = GUARD_PRESETS[presetKey];
        if (!p) return;
        const s = getSettings();
        s.transportGuards = normalizeTransportGuards({ ...p });
        saveSettings();
        syncGuardUiState();
        showGuardHelp(`preset_${presetKey}`);
    }));
    bd.querySelectorAll('.st-gmdp-tg-q').forEach(btn => btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        showGuardHelp(btn.dataset.tgHelp);
    }));
    const bindGuardCheck = (sel, key) => {
        bd.querySelector(sel)?.addEventListener('change', e => {
            const s = getSettings();
            s.transportGuards = normalizeTransportGuards({ ...(s.transportGuards || {}), [key]: e.target.checked });
            saveSettings();
            syncGuardUiState();
        });
    };
    const bindGuardVal = (sel, key, xf = v => v) => {
        bd.querySelector(sel)?.addEventListener('change', e => {
            const s = getSettings();
            s.transportGuards = normalizeTransportGuards({ ...(s.transportGuards || {}), [key]: xf(e.target.value) });
            saveSettings();
            syncGuardUiState();
        });
    };
    bindGuardCheck('#st-gmdp-tg-jb', 'jbEnabled');
    bindGuardCheck('#st-gmdp-tg-jb-cp', 'jbInjectCheckpoint');
    bindGuardCheck('#st-gmdp-tg-route-clean', 'antiRouteClean');
    bindGuardCheck('#st-gmdp-tg-route-tool', 'streamToolAntiRoute');
    bindGuardCheck('#st-gmdp-tg-force-tool', 'antiTruncForceToolCall');
    bindGuardCheck('#st-gmdp-tg-outer-cover', 'antiTruncOuterCover');
    bindGuardVal('#st-gmdp-tg-pad', 'paddingChars', v => Number(v) || 0);
    bindGuardVal('#st-gmdp-tg-esc-mode', 'escapeMode');
    bindGuardVal('#st-gmdp-tg-esc-str', 'escapeStrength');
    bindGuardVal('#st-gmdp-tg-trunc-mode', 'antiTruncMode');
    bindGuardVal('#st-gmdp-tg-trunc-str', 'antiTruncStrength');
    bindGuardVal('#st-gmdp-tg-trunc-ps', 'antiTruncPostscript');
    syncGuardUiState();

    bindVal('#st-gmdp-pos', 'injectPosition', String, () => { syncQuickWords(); applyExtensionPrompt(null); });
    bindVal('#st-gmdp-depth', 'injectDepth', v => Math.max(0, Math.min(20, Math.floor(Number(v) || 0))), () => applyExtensionPrompt(null));
    bd.querySelectorAll('[data-inject-role]').forEach(btn => {
        btn.addEventListener('click', () => {
            const s = getSettings();
            s.injectRole = btn.dataset.injectRole === 'user' ? 'user' : 'system';
            saveSettings();
            bd.querySelectorAll('[data-inject-role]').forEach(b => b.classList.toggle('is-active', b.dataset.injectRole === s.injectRole));
            applyExtensionPrompt(null);
        });
    });
    bindVal('#st-gmdp-slot-token', 'presetSlotToken', v => String(v || '').trim());
    bindVal('#st-gmdp-tail-re', 'tailPrefillRegex', v => String(v || '').trim());
    bindVal('#st-gmdp-retry', 'autoRetryCount', v => Math.max(0, Math.min(5, Math.floor(Number(v) || 0))));
    bindVal('#st-gmdp-temp', 'temperature', v => parseFinite(v, 0.7, 0, 2));
    bindVal('#st-gmdp-maxtok', 'maxTokens', v => Math.max(512, Math.min(128000, Math.floor(parseFinite(v, 32000, 512, 128000)))));
    bindVal('#st-gmdp-timeout', 'timeoutSec', v => Math.max(15, Math.min(600, Math.floor(parseFinite(v, 360, 15, 600)))));
    bindVal('#st-gmdp-turns', 'historyTurns', v => Math.floor(parseFinite(v, 10, 1, 50)), syncQuickWords);
    bindVal('#st-gmdp-response-format', 'responseFormat', v => ['xml', 'json', 'json_object'].includes(v) ? v : 'xml');
    bindVal('#st-gmdp-director-interval', 'directorUpdateInterval', v => normalizeDirectorUpdateInterval(v), renderOverviewAndOrb);
    bindVal('#st-gmdp-arch-prof-select', 'architectProfileId', String, () => renderModelPickers());
    bindVal('#st-gmdp-arch-model', 'architectModel', v => String(v || '').trim());
    bindVal('#st-gmdp-arch-effort', 'architectReasoningEffort', v => (['off', 'low', 'medium', 'high'].includes(v) ? v : 'inherit'));
    bindVal('#st-gmdp-arch-retry', 'architectRetryCount', v => Math.max(0, Math.min(2, Math.floor(Number(v) || 0))));
    bindVal('#st-gmdp-arch-timeout', 'architectTimeoutSec', v => Math.max(15, Math.min(600, Math.floor(Number(v) || 240))));
    bindVal('#st-gmdp-arch-maxtok', 'architectMaxTokens', v => Math.max(1024, Math.min(65536, Math.floor(parseFinite(v, 32000, 1024, 65536)))));
    bindVal('#st-gmdp-combat-start', 'combatStartRegex', v => String(v || '').trim());
    bindVal('#st-gmdp-combat-end', 'combatEndRegex', v => String(v || '').trim());
    bindVal('#st-gmdp-ooc-var', 'oocVariableName', v => String(v || '').trim());
    bindVal('#st-gmdp-min-words', 'targetMinWords', v => Math.floor(parseFinite(v, 0, 0, 100000)), syncQuickWords);
    bindVal('#st-gmdp-max-words', 'targetMaxWords', v => Math.floor(parseFinite(v, 0, 0, 100000)), syncQuickWords);
    bindVal('#st-gmdp-word-macro', 'targetWordMacro', v => String(v || '').trim(), () => renderOverviewAndOrb());
    bindVal('#st-gmdp-prose-tag', 'proseTag', v => String(v || '').trim());
    bindVal('#st-gmdp-think-tags', 'thinkingTags', v => String(v || '').trim());
    bindVal('#st-gmdp-skip-tags', 'skipBlockTags', v => String(v || '').trim());
    bindVal('#st-gmdp-open-chars', 'openingPhaseMaxChars', v => Math.max(0, Math.floor(Number(v) || 0)));
    bindVal('#st-gmdp-bp-min', 'blueprintIdealMinChars', v => Math.max(100, Math.floor(Number(v) || 400)));
    bindVal('#st-gmdp-bp-max', 'blueprintIdealMaxChars', v => Math.max(300, Math.floor(Number(v) || 1400)));

    // A profile change invalidates both rendered suggestions and pending replies.
    let profileOperation = 0;
    const resetProfileFeedback = (clearModels = true) => {
        profileOperation++;
        lastApiTestOk = false;
        if (clearModels) cachedModels = [];
        renderModelPickers();
        setPullStatus('', '');
        renderOverviewAndOrb();
    };

    // Profile fields
    const bindProfField = (sel, key, xform = v => v) => {
        bd.querySelector(sel)?.addEventListener('change', e => {
            const s = getSettings();
            const p = resolveApiProfile(s, s.activeProfileId);
            p[key] = xform(e.target.value);
            if (key !== 'name') resetProfileFeedback(['apiUrl', 'apiKey', 'extraHeadersJson'].includes(key));
            saveSettings();
            if (key === 'name' || key === 'model') renderProfileEditorFields();
        });
    };
    bd.querySelector('#st-gmdp-prof-select')?.addEventListener('change', e => {
        const s = getSettings(); s.activeProfileId = e.target.value; resetProfileFeedback(); saveSettings(); renderProfileEditorFields();
    });
    bd.querySelector('#st-gmdp-prof-add')?.addEventListener('click', () => {
        const s = getSettings();
        const id = `prof_${Date.now().toString(36)}`;
        s.apiProfiles.push(createDefaultApiProfile({ id, name: `配置 ${s.apiProfiles.length + 1}` }));
        s.activeProfileId = id;
        resetProfileFeedback();
        saveSettings();
        renderProfileEditorFields();
    });
    bindProfField('#st-gmdp-prof-name', 'name', v => String(v || '').trim() || '未命名配置');
    bindProfField('#st-gmdp-api-url', 'apiUrl', v => normalizeBaseUrl(v));
    bindProfField('#st-gmdp-api-key', 'apiKey', v => String(v || ''));
    bindProfField('#st-gmdp-model', 'model', v => String(v || '').trim());
    bd.querySelectorAll('[data-transport]').forEach(btn => {
        btn.addEventListener('click', () => {
            const s = getSettings();
            const p = resolveApiProfile(s, s.activeProfileId);
            p.transport = btn.dataset.transport === 'direct' ? 'direct' : 'proxy';
            resetProfileFeedback();
            saveSettings();
            bd.querySelectorAll('[data-transport]').forEach(b => b.classList.toggle('is-active', b.dataset.transport === p.transport));
        });
    });
    bindProfField('#st-gmdp-effort', 'reasoningEffort', String);
    bindProfField('#st-gmdp-extra-headers', 'extraHeadersJson', v => String(v || '').trim());
    bindProfField('#st-gmdp-extra-body', 'extraBodyJson', v => String(v || '').trim());

    const syncLiveProfileFromDom = () => {
        const s = getSettings();
        const p = resolveApiProfile(s, s.activeProfileId);
        const urlEl = bd.querySelector('#st-gmdp-api-url');
        const keyEl = bd.querySelector('#st-gmdp-api-key');
        const modEl = bd.querySelector('#st-gmdp-model');
        const efEl = bd.querySelector('#st-gmdp-effort');
        const ehEl = bd.querySelector('#st-gmdp-extra-headers');
        const ebEl = bd.querySelector('#st-gmdp-extra-body');
        if (urlEl) p.apiUrl = normalizeBaseUrl(urlEl.value);
        if (keyEl) p.apiKey = String(keyEl.value || '');
        if (modEl) p.model = String(modEl.value || '').trim();
        if (efEl) p.reasoningEffort = String(efEl.value || 'off');
        if (ehEl) p.extraHeadersJson = String(ehEl.value || '').trim();
        if (ebEl) p.extraBodyJson = String(ebEl.value || '').trim();
        saveSettings();
        return { s, p };
    };
    const renderModelPickers = (models = cachedModels) => {
        const s = getSettings();
        const p = resolveApiProfile(s, s.activeProfileId);
        const dl = bd.querySelector('#st-gmdp-model-list');
        if (dl) dl.innerHTML = models.map(m => `<option value="${escapeHtml(m)}"></option>`).join('');
        const mainWrap = bd.querySelector('#st-gmdp-model-picker-wrap');
        const mainSel = bd.querySelector('#st-gmdp-model-picker');
        if (mainWrap && mainSel) {
            if (models.length > 0) {
                mainSel.innerHTML = `<option value="">— 已拉取 ${models.length} 个模型，点击选择 —</option>`
                    + models.map(m => `<option value="${escapeHtml(m)}" ${m === p.model ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('');
                mainWrap.classList.remove('is-hidden');
            } else {
                mainSel.innerHTML = '';
                mainWrap.classList.add('is-hidden');
            }
        }
        const archWrap = bd.querySelector('#st-gmdp-arch-model-picker-wrap');
        const archSel = bd.querySelector('#st-gmdp-arch-model-picker');
        const sameProfile = !s.architectProfileId || s.architectProfileId === p.id;
        const archInput = bd.querySelector('#st-gmdp-arch-model');
        if (sameProfile) archInput?.setAttribute('list', 'st-gmdp-model-list');
        else archInput?.removeAttribute('list');
        if (archWrap && archSel) {
            if (sameProfile && models.length > 0) {
                archSel.innerHTML = `<option value="">— 留空继承主配置（或选模型）—</option>`
                    + models.map(m => `<option value="${escapeHtml(m)}" ${m === s.architectModel ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('');
                archWrap.classList.remove('is-hidden');
            } else {
                archSel.innerHTML = '';
                archWrap.classList.add('is-hidden');
            }
        }
    };
    const setPullStatus = (cls, msg) => {
        const el = bd.querySelector('#st-gmdp-pull-status');
        if (!el) return;
        el.className = `st-gmdp-inline-status ${cls || ''}`;
        el.textContent = msg || '';
        if (!msg) el.classList.add('is-hidden');
    };
    bd.querySelector('#st-gmdp-model-picker')?.addEventListener('change', e => {
        const val = String(e.target.value || '').trim();
        if (!val) return;
        const s = getSettings();
        const p = resolveApiProfile(s, s.activeProfileId);
        p.model = val;
        resetProfileFeedback(false);
        const inp = bd.querySelector('#st-gmdp-model');
        if (inp) inp.value = val;
        saveSettings();
        renderProfileEditorFields();
        renderOverviewAndOrb();
    });
    bd.querySelector('#st-gmdp-arch-model-picker')?.addEventListener('change', e => {
        const val = String(e.target.value || '').trim();
        const s = getSettings();
        s.architectModel = val;
        const inp = bd.querySelector('#st-gmdp-arch-model');
        if (inp) inp.value = val;
        saveSettings();
    });
    renderModelPickers();

    bd.querySelector('#st-gmdp-pull-models')?.addEventListener('click', async () => {
        const { p } = syncLiveProfileFromDom();
        const op = ++profileOperation;
        setPullStatus('', '正在拉取模型列表…');
        try {
            const fetched = await fetchDirectorModels({
                apiUrl: p.apiUrl, apiKey: p.apiKey, transport: p.transport, extraHeadersJson: p.extraHeadersJson,
                getRequestHeaders: getContext()?.getRequestHeaders,
            });
            if (op !== profileOperation) return;
            cachedModels = fetched;
            renderModelPickers();
            setPullStatus('is-ok', `✓ 已拉取 ${cachedModels.length} 个模型，请在上方「模型名称」下方下拉框直接选择。`);
            showTopToast('ready', `已拉取 ${cachedModels.length} 个模型`, '已展开下方模型下拉框（手机/电脑直接点选）', { autoHideMs: 3200 });
        } catch (err) {
            const msg = String(err?.message || err);
            if (op !== profileOperation) return;
            setPullStatus('is-err', `✗ 拉取失败：${msg.slice(0, 140)}`);
            showTopToast('error', '拉取模型失败', msg.slice(0, 68), { autoHideMs: 5000 });
        }
    });
    bd.querySelector('#st-gmdp-test-api')?.addEventListener('click', async () => {
        const { p } = syncLiveProfileFromDom();
        const op = ++profileOperation;
        setPullStatus('', `正在测试连接：${p.model || '未填模型'}…`);
        try {
            const r = await testDirectorConnection({ ...p, timeoutSec: 25 }, { getRequestHeaders: getContext()?.getRequestHeaders });
            if (op !== profileOperation) return;
            lastApiTestOk = true;
            renderOverviewAndOrb();
            setPullStatus('is-ok', `✓ 连接成功（${(r.latencyMs / 1000).toFixed(2)}s）：${r.replyPreview || 'OK'}`);
            showTopToast('ready', `连接成功 · ${(r.latencyMs / 1000).toFixed(2)}s`, r.replyPreview || 'OK', { autoHideMs: 4000 });
        } catch (err) {
            const msg = String(err?.message || err);
            if (op !== profileOperation) return;
            lastApiTestOk = false;
            renderOverviewAndOrb();
            setPullStatus('is-err', `✗ 连接测试失败：${msg.slice(0, 140)}`);
            showTopToast('error', '连接测试失败', msg.slice(0, 80), { autoHideMs: 6000 });
        }
    });

    // Overview actions
    bd.querySelector('#st-gmdp-run-auto')?.addEventListener('click', () => { void runDirector({ mode: 'auto' }); });
    bd.querySelector('#st-gmdp-run-skeptic')?.addEventListener('click', () => { void runDirector({ mode: 'skeptic_audit' }); });
    bd.querySelector('#st-gmdp-run-rebuild')?.addEventListener('click', () => { void runDirector({ mode: 'rebuild' }); });
    bd.querySelector('#st-gmdp-run-genesis')?.addEventListener('click', () => { void runDirector({ mode: 'genesis' }); });
    bd.querySelector('#st-gmdp-clear-chat')?.addEventListener('click', async () => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        if (!window.confirm('清空本聊天的全部导演笔记和细纲？聊天正文与便签会保留。')) return;
        cancelDirectorWork();
        const n = clearAllSnapshots(ctx.chatMetadata);
        const nb = clearAllBlueprints(ctx.chatMetadata);
        selectedSnapshotKey = ''; selectedBlueprintKey = '';
        await saveChatMeta(); applyExtensionPrompt(null); renderOverviewAndOrb(); renderSpoilerArea();
        showTopToast('ready', '已清空本聊快照', `移除 ${n} 条导演笔记 / ${nb} 条细纲`, { autoHideMs: 2800 });
    });
    bd.querySelector('#st-gmdp-export-chat')?.addEventListener('click', () => {
        const ctx = getContext();
        const payload = {
            format: 'st-gm-director-chat-backup',
            exportedAt: new Date().toISOString(),
            snapshots: listSnapshots(ctx?.chatMetadata),
            blueprints: listBlueprints(ctx?.chatMetadata),
            readerNote: getChatReaderNote(ctx?.chatMetadata),
        };
        downloadFile(`gm-director-chat-${Date.now()}.json`, JSON.stringify(payload, null, 2));
    });

    // Reader notes (debounced text saves to prevent keystroke write storms)
    const updateChatNote = async patch => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        saveChatReaderNote(ctx.chatMetadata, patch);
        await saveChatMeta();
        applyExtensionPrompt(null);
        renderReaderNoteViews();
        renderOverviewAndOrb();
    };
    const chatNoteSave = createDebouncedTask(payload => {
        const ctx = getContext();
        if (!ctx?.chatMetadata || (ctx.chatId ?? null) !== payload.chatId) return;
        void updateChatNote({ content: payload.content });
    }, 350);
    activeChatNoteTask = chatNoteSave;
    const globalNoteSave = createDebouncedTask(content => {
        const s = getSettings(); s.globalReaderNote = { ...normalizeReaderNote(s.globalReaderNote), content, updatedAt: Date.now() };
        saveSettings(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
    }, 350);
    activeGlobalNoteTask = globalNoteSave;
    bindToggle(bd.querySelector('#st-gmdp-note-enable'), enabled => {
        chatNoteSave.flush(); void updateChatNote({ enabled });
    });
    bd.querySelector('#st-gmdp-note-text')?.addEventListener('input', e => {
        const val = e.target.value;
        const cnt = bd.querySelector('#st-gmdp-note-count');
        if (cnt) cnt.textContent = `${val.trim().length} 字`;
        chatNoteSave.run({ chatId: getContext()?.chatId ?? null, content: val });
    });
    bd.querySelectorAll('[data-note-scope]').forEach(btn => btn.addEventListener('click', () => { chatNoteSave.flush(); void updateChatNote({ scope: btn.dataset.noteScope }); }));
    bd.querySelectorAll('[data-note-weight]').forEach(btn => btn.addEventListener('click', () => { chatNoteSave.flush(); void updateChatNote({ weight: btn.dataset.noteWeight }); }));
    bd.querySelector('#st-gmdp-note-clear')?.addEventListener('click', async () => {
        chatNoteSave.cancel();
        activeStickyNoteTask?.cancel();
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        clearChatReaderNote(ctx.chatMetadata); await saveChatMeta(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
    });
    bindToggle(bd.querySelector('#st-gmdp-gnote-enable'), enabled => {
        globalNoteSave.flush();
        const s = getSettings(); s.globalReaderNote = { ...normalizeReaderNote(s.globalReaderNote), enabled, updatedAt: Date.now() };
        saveSettings(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
    });
    bd.querySelectorAll('[data-gnote-weight]').forEach(btn => btn.addEventListener('click', () => {
        globalNoteSave.flush();
        const s = getSettings(); s.globalReaderNote = { ...normalizeReaderNote(s.globalReaderNote), weight: btn.dataset.gnoteWeight, updatedAt: Date.now() };
        saveSettings(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
    }));
    bd.querySelector('#st-gmdp-gnote-text')?.addEventListener('input', e => {
        globalNoteSave.run(e.target.value);
    });

    // Presets IDE actions
    bd.querySelector('#st-gmdp-preset-select')?.addEventListener('change', e => {
        const s = getSettings(); s.activePresetId = e.target.value; selectedModuleId = ''; saveSettings(); renderPresetsPane();
    });
    bd.querySelectorAll('[data-preset-group]').forEach(btn => {
        btn.addEventListener('click', () => { presetGroup = btn.dataset.presetGroup; selectedModuleId = ''; renderPresetsPane(); });
    });
    bd.querySelector('#st-gmdp-mod-add')?.addEventListener('click', () => {
        if (presetGroup === 'wrappers') return;
        const { preset: active } = ensureEditableActivePreset(getSettings());
        const id = `custom_${Date.now().toString(36)}`;
        active[presetGroup].push({ id, name: '新自定义模块', group: presetGroup, enabled: true, locked: false, contractHint: '', content: '' });
        selectedModuleId = id;
        saveSettings(); renderPresetsPane();
    });
    bd.querySelector('#st-gmdp-preset-new')?.addEventListener('click', () => {
        const s = getSettings();
        const cur = getActivePromptPreset(s);
        const copy = clonePresetAsCustom(cur, { suffix: '副本', basedOnBuiltinId: cur.builtin ? cur.id : (cur.basedOnBuiltinId || '') });
        s.promptPresets.push(copy);
        s.activePresetId = copy.id;
        saveSettings(); renderPresetsPane();
    });
    bd.querySelector('#st-gmdp-preset-export')?.addEventListener('click', () => {
        const p = getActivePromptPreset(getSettings());
        downloadFile(`gm-director-preset-${p.id}.json`, exportPresetJson(p));
    });
    bd.querySelector('#st-gmdp-preset-import')?.addEventListener('click', () => bd.querySelector('#st-gmdp-preset-file')?.click());
    bd.querySelector('#st-gmdp-preset-file')?.addEventListener('change', async e => {
        const file = e.target.files?.[0]; if (!file) return;
        try {
            const imported = importPresetJson(await file.text());
            const s = getSettings();
            const baseId = imported.id;
            const used = new Set(s.promptPresets.map(p => p.id));
            for (let i = 2; used.has(imported.id); i++) imported.id = `${baseId}_${i}`;
            s.promptPresets.push(imported);
            s.activePresetId = imported.id;
            selectedModuleId = '';
            saveSettings(); renderPresetsPane();
            showTopToast('ready', '预设导入成功', imported.name, { autoHideMs: 2800 });
        } catch (err) {
            showTopToast('error', '预设导入失败', err.message, { autoHideMs: 4500 });
        }
        e.target.value = '';
    });
    bd.querySelector('#st-gmdp-preset-reset')?.addEventListener('click', () => {
        const s = getSettings();
        const cur = getActivePromptPreset(s);
        if (cur.builtin) {
            const fresh = resetBuiltinPresetById(cur.id);
            if (!fresh) return;
            const idx = s.promptPresets.findIndex(p => p.id === cur.id);
            if (idx >= 0) s.promptPresets[idx] = fresh;
            saveSettings(); renderPresetsPane();
            showTopToast('ready', '已还原内置原版', fresh.name, { autoHideMs: 2600 });
            return;
        }
        const targetId = cur.basedOnBuiltinId && resetBuiltinPresetById(cur.basedOnBuiltinId)
            ? cur.basedOnBuiltinId
            : 'full_serialized';
        s.activePresetId = targetId;
        selectedModuleId = '';
        saveSettings(); renderPresetsPane();
        const restored = getActivePromptPreset(s);
        showTopToast('ready', '已切回内置原版', `${restored.name}（你的自定义副本已保留）`, { autoHideMs: 3200 });
    });

    // Safe settings export/import & reset pos
    bd.querySelector('#st-gmdp-export-cfg')?.addEventListener('click', () => {
        downloadFile(`gm-director-settings-${Date.now()}.json`, exportSafeSettingsJson(getSettings()));
        showTopToast('ready', '已安全导出配置', '已自动剥离全部 API Key', { autoHideMs: 3000 });
    });
    bd.querySelector('#st-gmdp-import-cfg')?.addEventListener('click', () => bd.querySelector('#st-gmdp-cfg-file')?.click());
    bd.querySelector('#st-gmdp-cfg-file')?.addEventListener('change', async e => {
        const file = e.target.files?.[0]; if (!file) return;
        try {
            const parsed = JSON.parse(await file.text());
            const src = parsed?.settings && typeof parsed.settings === 'object' ? parsed.settings : parsed;
            if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('无效配置文件');
            chatNoteSave.flush();
            globalNoteSave.flush();
            activeStickyNoteTask?.flush();
            const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
            const ALLOWED_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));
            const current = getSettings();
            const s = structuredClone(current);
            for (const [k, v] of Object.entries(src)) {
                if (FORBIDDEN_KEYS.has(k) || !ALLOWED_KEYS.has(k)) continue;
                if (typeof DEFAULT_SETTINGS[k] === 'boolean' && typeof v !== 'boolean') continue;
                if (k === 'directorUpdateInterval') {
                    s[k] = normalizeDirectorUpdateInterval(v);
                    continue;
                }
                if (k === 'responseFormat') {
                    s[k] = ['xml', 'json', 'json_object'].includes(v) ? v : 'xml';
                    continue;
                }
                if (['apiProfiles', 'promptPresets'].includes(k) && !Array.isArray(v)) throw new Error('配置列表格式错误');
                if (k === 'apiProfiles') {
                    const profiles = v.filter(p => p && typeof p === 'object' && !Array.isArray(p))
                        .map(p => {
                            const profile = createDefaultApiProfile(p);
                            const old = current.apiProfiles.find(item => item.id === profile.id
                                && normalizeBaseUrl(item.apiUrl) === normalizeBaseUrl(profile.apiUrl));
                            profile.apiKey = old?.apiKey || '';
                            profile.extraHeadersJson = old?.extraHeadersJson || '';
                            return profile;
                        });
                    if (!profiles.length || new Set(profiles.map(p => p.id)).size !== profiles.length) {
                        throw new Error('请检查接口配置列表及重复的配置 ID');
                    }
                    s.apiProfiles = profiles;
                } else if (k === 'promptPresets' && Array.isArray(v)) {
                    s.promptPresets = v.filter(p => p && typeof p === 'object' && typeof p.id === 'string' && p.id.trim() && Array.isArray(p.stageA) && Array.isArray(p.stageB));
                } else if (k === 'transportGuards' && v && typeof v === 'object') {
                    s.transportGuards = normalizeTransportGuards(v);
                } else if (k === 'extraWorldbookNames') {
                    s.extraWorldbookNames = Array.isArray(v) ? [...new Set(v.map(x => String(x || '').trim()).filter(Boolean))] : [];
                } else if (k === 'narrativeMode') {
                    s.narrativeMode = v === 'autopilot' ? 'autopilot' : 'immersive';
                } else if (k === 'architectRegenMode') {
                    s.architectRegenMode = ['adaptive', 'always', 'reuse'].includes(v) ? v : 'adaptive';
                } else if (k === 'temperature') {
                    s.temperature = parseFinite(v, DEFAULT_SETTINGS.temperature, 0, 2);
                } else if (k === 'maxTokens') {
                    s.maxTokens = Math.floor(parseFinite(v, DEFAULT_SETTINGS.maxTokens, 512, 128000));
                } else if (k === 'timeoutSec') {
                    s.timeoutSec = Math.floor(parseFinite(v, DEFAULT_SETTINGS.timeoutSec, 15, 600));
                } else if (k === 'historyTurns') {
                    s.historyTurns = Math.floor(parseFinite(v, DEFAULT_SETTINGS.historyTurns, 1, 50));
                } else if (k === 'injectDepth') {
                    s.injectDepth = Math.floor(parseFinite(v, DEFAULT_SETTINGS.injectDepth, 0, 20));
                } else if (k === 'autoRetryCount') {
                    s.autoRetryCount = Math.floor(parseFinite(v, DEFAULT_SETTINGS.autoRetryCount, 0, 5));
                } else if (k === 'targetMinWords') {
                    s.targetMinWords = Math.floor(parseFinite(v, 0, 0, 100000));
                } else if (k === 'targetMaxWords') {
                    s.targetMaxWords = Math.floor(parseFinite(v, 0, 0, 100000));
                } else if (k === 'openingPhaseMaxChars') {
                    s.openingPhaseMaxChars = Math.floor(parseFinite(v, DEFAULT_SETTINGS.openingPhaseMaxChars, 0, 500000));
                } else if (k === 'blueprintIdealMinChars') {
                    s.blueprintIdealMinChars = Math.floor(parseFinite(v, DEFAULT_SETTINGS.blueprintIdealMinChars, 100, 10000));
                } else if (k === 'blueprintIdealMaxChars') {
                    s.blueprintIdealMaxChars = Math.floor(parseFinite(v, DEFAULT_SETTINGS.blueprintIdealMaxChars, 300, 20000));
                } else if (k === 'architectMaxTokens') {
                    s.architectMaxTokens = Math.floor(parseFinite(v, DEFAULT_SETTINGS.architectMaxTokens, 1024, 65536));
                } else if (k === 'architectTimeoutSec') {
                    s.architectTimeoutSec = Math.floor(parseFinite(v, DEFAULT_SETTINGS.architectTimeoutSec, 15, 600));
                } else if (k === 'architectRetryCount') {
                    s.architectRetryCount = Math.floor(parseFinite(v, DEFAULT_SETTINGS.architectRetryCount, 0, 2));
                } else {
                    s[k] = v;
                }
            }
            if (!Array.isArray(s.apiProfiles) || s.apiProfiles.length === 0) {
                s.apiProfiles = [createDefaultApiProfile()];
                s.activeProfileId = s.apiProfiles[0].id;
            }
            if (!s.apiProfiles.some(p => p.id === s.activeProfileId)) s.activeProfileId = s.apiProfiles[0].id;
            if (!s.apiProfiles.some(p => p.id === s.architectProfileId)) s.architectProfileId = '';
            ensurePromptPresetState(s);
            profileOperation++;
            cachedModels = [];
            lastApiTestOk = false;
            cancelDirectorWork();
            Object.assign(current, s);
            saveSettings();
            mountFloatingModal();
            mountFloatingOrb();
            mountStickyNote();
            renderProfileEditorFields();
            syncTimelineAndPrompt();
            if (modalOpen) openModal(activeTab);
            showTopToast('ready', '配置已导入', '仅沿用相同配置 ID 和接口地址的本地凭据', { autoHideMs: 3200 });
        } catch (err) {
            showTopToast('error', '导入配置失败', err.message, { autoHideMs: 4500 });
        }
        e.target.value = '';
    });
    bd.querySelector('#st-gmdp-reset-pos')?.addEventListener('click', () => {
        const s = getSettings(); s.orbPos = null; s.stickyPos = null; saveSettings();
        mountFloatingOrb(); mountStickyNote(); renderReaderNoteViews();
        showTopToast('ready', '已重置悬浮球与便签位置', '', { autoHideMs: 2000 });
    });
    modalRootEl = bd;
}

function makeDraggable(el, handleEl, { onEnd = null, onClick = null } = {}) {
    const key = el.id || handleEl.id || el;
    draggableAbortControllers.get(key)?.abort();
    const abortCtrl = new AbortController();
    draggableAbortControllers.set(key, abortCtrl);
    const { signal } = abortCtrl;

    let dragging = false; let moved = false; let activePointerId = null;
    let sx = 0; let sy = 0; let sl = 0; let st = 0;
    const DRAG_THRESHOLD_PX = 10;
    handleEl.addEventListener('pointerdown', e => {
        if (dragging || isDockedPanel(el) || (e.button !== 0 && e.pointerType === 'mouse')) return;
        if (handleEl !== el && e.target.closest('button, input, textarea, select') && e.target.closest('button') !== handleEl) return;
        dragging = true; moved = false; activePointerId = e.pointerId;
        try { handleEl.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        const r = el.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; sl = r.left; st = r.top;
    }, { signal });
    window.addEventListener('pointermove', e => {
        if (!dragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
        const dx = e.clientX - sx; const dy = e.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        moved = true;
        el.style.right = 'auto'; el.style.bottom = 'auto';
        el.style.left = `${sl + dx}px`; el.style.top = `${st + dy}px`;
        clampFloatingEl(el);
    }, { signal });
    const finish = e => {
        if (!dragging || (e && activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId)) return;
        dragging = false;
        const pid = activePointerId;
        activePointerId = null;
        if (pid !== null) { try { handleEl.releasePointerCapture?.(pid); } catch { /* ignore */ } }
        if (moved) {
            const r = el.getBoundingClientRect();
            onEnd?.({ left: Math.round(r.left), top: Math.round(r.top) });
        } else {
            onClick?.();
        }
    };
    window.addEventListener('pointerup', finish, { signal });
    window.addEventListener('pointercancel', e => {
        if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
        dragging = false; activePointerId = null;
    }, { signal });
}

function mountStickyNote() {
    document.getElementById('st-gmdp-sticky')?.remove();
    const cfg = getSettings();
    const el = document.createElement('div');
    el.id = 'st-gmdp-sticky';
    el.className = `${cfg.stickyOpen ? '' : 'is-hidden'} ${cfg.theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark'}`;
    el.innerHTML = `
        <div class="st-gmdp-sticky-head" id="st-gmdp-sticky-handle">
            <span class="st-gmdp-sticky-title"><i class="fa-regular fa-note-sticky"></i> <span id="st-gmdp-sticky-title-text">读者便签（低权重）</span></span>
            <button type="button" class="st-gmdp-icon-btn" id="st-gmdp-sticky-close" title="收起">×</button>
        </div>
        <div class="st-gmdp-sticky-body">
            <div class="st-gmdp-lowweight-ribbon" id="st-gmdp-sticky-ribbon">读者模式：反馈不满、后续期待、角色建议或前文问题；作者会参考并按剧情决定怎么处理。</div>
            <details class="st-gmd-pipeline" id="st-gmd-pipeline">
                <summary id="st-gmd-pipeline-summary"><span>本轮生成状态</span><i class="fa-solid fa-chevron-down"></i></summary>
                <div class="st-gmd-pipeline-grid">
                    <div class="st-gmd-pipeline-state is-idle" id="st-gmd-pipeline-a"></div>
                    <div class="st-gmd-pipeline-state is-idle" id="st-gmd-pipeline-b"></div>
                </div>
                <div class="st-gmd-pipeline-detail" id="st-gmd-pipeline-detail"></div>
            </details>
            <div class="st-gmdp-card-head">
                ${toggleButton('sticky-enable', '本聊便签', 'note-sticky')}
                <div class="st-gmdp-segmented">
                    <button type="button" class="st-gmdp-seg-btn" data-sticky-scope="turn">本轮</button>
                    <button type="button" class="st-gmdp-seg-btn" data-sticky-scope="persistent">持续</button>
                </div>
            </div>
            <div class="st-gmdp-segmented" style="display:grid;grid-template-columns:1fr 1fr;">
                <button type="button" class="st-gmdp-seg-btn" data-sticky-weight="low">读者模式</button>
                <button type="button" class="st-gmdp-seg-btn" data-sticky-weight="high">编辑模式</button>
            </div>
            <textarea class="st-gmdp-sticky-textarea" id="st-gmdp-sticky-text" placeholder="随手写下想看的剧情走向、节奏建议或喜好…"></textarea>
            <div class="st-gmdp-card-head">
                <span id="st-gmdp-sticky-count" style="font-size:11px;color:var(--gmdp-ink-dim);">0 字</span>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-sticky-more">展开完整页</button>
            </div>
        </div>
    `;
    if (cfg.stickyPos && Number.isFinite(cfg.stickyPos.left) && Number.isFinite(cfg.stickyPos.top)) {
        el.style.right = 'auto'; el.style.bottom = 'auto';
        el.style.left = `${Math.max(8, Math.min(window.innerWidth - 120, cfg.stickyPos.left))}px`;
        el.style.top = `${Math.max(8, Math.min(window.innerHeight - 100, cfg.stickyPos.top))}px`;
    }
    document.body.appendChild(el);
    stickyEl = el;

    makeDraggable(el, el.querySelector('#st-gmdp-sticky-handle'), {
        onEnd: pos => { const s = getSettings(); s.stickyPos = pos; saveSettings(); },
    });
    const update = async patch => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        saveChatReaderNote(ctx.chatMetadata, patch); await saveChatMeta(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
    };
    const stickyTextSave = createDebouncedTask(payload => {
        const ctx = getContext();
        if (!ctx?.chatMetadata || (ctx.chatId ?? null) !== payload.chatId) return;
        void update({ content: payload.content });
    }, 350);
    activeStickyNoteTask = stickyTextSave;
    el.querySelector('#st-gmdp-sticky-close')?.addEventListener('click', () => { stickyTextSave.flush(); toggleStickyNote(false); });
    el.querySelector('#st-gmdp-sticky-more')?.addEventListener('click', () => { stickyTextSave.flush(); toggleStickyNote(false); openModal('notes'); });
    bindToggle(el.querySelector('#st-gmdp-sticky-enable'), enabled => {
        stickyTextSave.flush(); void update({ enabled });
    });
    el.querySelector('#st-gmdp-sticky-text')?.addEventListener('input', e => {
        const val = e.target.value;
        const cnt = el.querySelector('#st-gmdp-sticky-count');
        if (cnt) cnt.textContent = `${val.trim().length} 字`;
        stickyTextSave.run({ chatId: getContext()?.chatId ?? null, content: val });
    });
    el.querySelectorAll('[data-sticky-scope]').forEach(btn => btn.addEventListener('click', () => { stickyTextSave.flush(); void update({ scope: btn.dataset.stickyScope }); }));
    el.querySelectorAll('[data-sticky-weight]').forEach(btn => btn.addEventListener('click', () => { stickyTextSave.flush(); void update({ weight: btn.dataset.stickyWeight }); }));
}

function mountFloatingOrb() {
    document.getElementById('st-gmdp-orb-wrap')?.remove();
    const cfg = getSettings();
    const wrap = document.createElement('div');
    wrap.id = 'st-gmdp-orb-wrap';
    wrap.className = cfg.showFloatingOrb === false ? 'is-hidden' : '';
    wrap.innerHTML = `
        <div class="st-gmdp-orb-dock">
            <button type="button" class="st-gmdp-dock-btn" data-dock="note" title="弹出/收起读者便签"><i class="fa-regular fa-note-sticky"></i></button>
            <button type="button" class="st-gmdp-dock-btn" data-dock="run" title="立即重推当前楼"><i class="fa-solid fa-rotate"></i></button>
            <button type="button" class="st-gmdp-dock-btn" data-dock="presets" title="提示词预设"><i class="fa-solid fa-scroll"></i></button>
            <button type="button" class="st-gmdp-dock-btn" data-dock="settings" title="接口与高级"><i class="fa-solid fa-sliders"></i></button>
        </div>
        <button type="button" id="st-gmdp-orb" aria-label="打开追更总编">
            <i class="fa-solid fa-feather-pointed"></i>
            <span class="st-gmdp-orb-score">—</span>
            <span class="st-gmdp-orb-update-dot is-hidden" id="st-gmdp-orb-update-dot"></span>
        </button>
    `;
    if (cfg.orbPos && Number.isFinite(cfg.orbPos.left) && Number.isFinite(cfg.orbPos.top)) {
        wrap.style.right = 'auto'; wrap.style.bottom = 'auto';
        wrap.style.left = `${Math.max(8, Math.min(window.innerWidth - 60, cfg.orbPos.left))}px`;
        wrap.style.top = `${Math.max(8, Math.min(window.innerHeight - 60, cfg.orbPos.top))}px`;
    }
    document.body.appendChild(wrap);
    orbWrapEl = wrap;
    clampFloatingEl(wrap);
    wrap.querySelector('#st-gmdp-orb').addEventListener('click', e => {
        if (e.detail === 0) openModal('overview');
    });

    makeDraggable(wrap, wrap.querySelector('#st-gmdp-orb'), {
        onEnd: pos => { const s = getSettings(); s.orbPos = pos; saveSettings(); },
        onClick: () => { if (modalOpen) closeModal(); else openModal('overview'); },
    });
    wrap.querySelector('[data-dock="note"]')?.addEventListener('click', () => toggleStickyNote());
    wrap.querySelector('[data-dock="run"]')?.addEventListener('click', () => { void runDirector({ mode: 'auto' }); });
    wrap.querySelector('[data-dock="presets"]')?.addEventListener('click', () => openModal('presets'));
    wrap.querySelector('[data-dock="settings"]')?.addEventListener('click', () => openModal('settings'));
}

function mountExtensionsMenuItem() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu || document.getElementById('st-gmdp-menu-item')) return;
    const item = document.createElement('div');
    item.id = 'st-gmdp-menu-item';
    item.className = 'list-group-item flex-container flexGap5';
    item.style.cursor = 'pointer';
    item.innerHTML = '<i class="fa-solid fa-feather-pointed extensionsMenuExtensionButton"></i><span>追更总编</span>';
    item.addEventListener('click', () => {
        if (typeof window.jQuery === 'function') window.jQuery('#extensionsMenu').hide();
        openModal('overview');
    });
    menu.appendChild(item);
}

function mountDrawerStub() {
    const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!container) return;
    document.getElementById('st-gmdp-root')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'st-gmdp-root';
    wrap.innerHTML = `
        <div class="inline-drawer st-gmdp-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>追更总编 (ST-GM-Director)</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content st-gmdp-stub">
                <span id="st-gmdp-stub-badge" class="st-gmdp-badge is-idle">待机中</span>
                <div style="display:flex;gap:6px;">
                    <button type="button" class="menu_button" id="st-gmdp-stub-note">便签</button>
                    <button type="button" class="menu_button" id="st-gmdp-stub-open">打开工作台</button>
                </div>
            </div>
        </div>
    `;
    container.appendChild(wrap);
    wrap.querySelector('#st-gmdp-stub-open')?.addEventListener('click', () => openModal('overview'));
    wrap.querySelector('#st-gmdp-stub-note')?.addEventListener('click', () => toggleStickyNote());
}

function syncTimelineAndPrompt() {
    const snap = applyExtensionPrompt(null);
    if (snap) {
        const sLabel = snap.appealScore != null ? `${snap.appealScore}/10 · ` : '';
        setStatus('ready', `${sLabel}${VERDICT_LABELS[snap.verdict] || snap.verdict}`);
    } else {
        setStatus('idle', '尚无导演快照');
    }
    renderReaderNoteViews();
    if (spoilerUnlocked) renderSpoilerArea();
}

function normalizeDirectorUpdateInterval(value) {
    const n = Math.floor(Number(value));
    return [1, 2, 3, 5, 10].includes(n) ? n : 1;
}

function shouldRunScheduledDirector(cfg, chat, chatMetadata, targetFloor) {
    const interval = normalizeDirectorUpdateInterval(cfg.directorUpdateInterval);
    if (interval <= 1 || !Array.isArray(chat) || !Number.isInteger(targetFloor) || targetFloor < 0) return true;
    const previous = resolveActiveSnapshot({
        chat,
        chatMetadata,
        beforeFloorIndex: targetFloor,
        matchEditedMessages: cfg.matchEditedSnapshots === true,
    });
    return shouldRunDirectorUpdate({ chat, previousSnapshot: previous, targetFloor, interval, skipFirstMessage: cfg.skipFirstMessage });
}

let autoDirectorPending = false;
let autoDirectorTimer = null;
let autoDirectorPromise = null;
let autoDirectorWakeRequested = false;
let autoDirectorLastAttemptSignature = '';

function isAutoRewriteActive() {
    try {
        return Boolean(edition.isAutoRewritePendingOrActive?.());
    } catch {
        return false;
    }
}

function matchingSnapshotExists(ctx, floorIndex) {
    const message = ctx?.chat?.[floorIndex];
    if (!message) return false;
    const swipeId = normalizeSwipeId(message);
    return listSnapshots(ctx.chatMetadata).some(snapshot =>
        snapshot.stale !== true
        && snapshot.floorIndex === floorIndex
        && snapshot.swipeId === swipeId);
}

function queueAutoDirectorRun({ delayMs = 900, recoverLatest = false, rewriteSettled = false } = {}) {
    const cfg = getSettings();
    if (!cfg.enabled || !cfg.autoRunAfterTurn) return;
    if (recoverLatest) autoDirectorPending = true;
    if (!autoDirectorPending || typeof document === 'undefined') return;
    if (autoDirectorPromise) {
        if (rewriteSettled) autoDirectorWakeRequested = true;
        return;
    }
    if (document.hidden) {
        clearTimeout(autoDirectorTimer);
        autoDirectorTimer = null;
        return;
    }
    clearTimeout(autoDirectorTimer);
    autoDirectorTimer = setTimeout(() => {
        autoDirectorTimer = null;
        void flushAutoDirectorRun();
    }, Math.max(0, delayMs));
}

async function flushAutoDirectorRun() {
    if (!autoDirectorPending || autoDirectorPromise || document.hidden) return;
    const cfg = getSettings();
    if (!cfg.enabled || !cfg.autoRunAfterTurn) {
        autoDirectorPending = false;
        return;
    }
    if (isAutoRewriteActive()) return;

    const ctx = getContext();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const floorIndex = findLatestAssistantFloor(chat);
    const message = chat[floorIndex];
    if (!ctx || floorIndex < 0 || !message || String(message.mes || '').trim() === '...') return;
    if (!shouldRunScheduledDirector(cfg, chat, ctx.chatMetadata || null, floorIndex)) {
        autoDirectorPending = false;
        return;
    }
    if (matchingSnapshotExists(ctx, floorIndex)) {
        autoDirectorPending = false;
        return;
    }

    const runningStatus = ctx.chatMetadata?.[SETTINGS_KEY]?.pipelineStatus?.stageA;
    const swipeId = normalizeSwipeId(message);
    const signature = `${ctx.chatId || ''}:${floorIndex}:${swipeId}`;
    if (signature === autoDirectorLastAttemptSignature) {
        autoDirectorPending = false;
        return;
    }
    if (runningStatus?.status === 'running'
        && runningStatus.floorIndex === floorIndex
        && runningStatus.swipeId === swipeId) return;

    autoDirectorLastAttemptSignature = signature;
    autoDirectorPromise = Promise.resolve(runDirector({ mode: 'auto', floorIndex }));
    try {
        const result = await autoDirectorPromise;
        autoDirectorPending = false;
    } finally {
        autoDirectorPromise = null;
        if (autoDirectorWakeRequested) {
            autoDirectorWakeRequested = false;
            queueAutoDirectorRun({ delayMs: 250, recoverLatest: true });
        }
    }
}

function initExtension() {
    if (installed) return;
    const ctx = getContext();
    if (!ctx) return;
    installed = true;
    const events = ctx.eventTypes || {};
    const on = (name, fn) => { if (name && ctx.eventSource?.on) ctx.eventSource.on(name, fn); };

    on(events.MESSAGE_RECEIVED, (id, type) => {
        const cfg = getSettings();
        const floor = Number(id);
        const validFloor = Number.isInteger(floor) ? floor : findLatestAssistantFloor(getContext()?.chat || []);
        const willAutoRunA = Boolean(cfg.enabled && cfg.autoRunAfterTurn && type !== 'first_message' && type !== 'quiet'
            && shouldRunScheduledDirector(cfg, getContext()?.chat || [], getContext()?.chatMetadata || null, validFloor));
        if (pendingTurnNoteToConsume && !willAutoRunA) {
            const token = pendingTurnNoteToConsume;
            pendingTurnNoteToConsume = null;
            if (consumeTurnNoteToken(token, getContext(), cfg)) {
                void saveChatMeta();
                saveSettings();
                renderReaderNoteViews();
            }
        }
        if (!willAutoRunA) return;
        autoDirectorPending = true;
        queueAutoDirectorRun();
    });
    edition.installHooks?.({ ctx, scheduleAutoDirector: () => queueAutoDirectorRun({ delayMs: 0, recoverLatest: true, rewriteSettled: true }), getSettings });
    const recoverAutoDirector = () => queueAutoDirectorRun({ delayMs: 0, recoverLatest: true });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) recoverAutoDirector();
    });
    window.addEventListener('pageshow', recoverAutoDirector);
    window.addEventListener('focus', recoverAutoDirector);

    on(events.GENERATION_STARTED, (type, _options, dryRun) => {
        if (dryRun) return;
        const normType = String(type || 'normal').trim().toLowerCase();
        if (normType === 'normal' || normType === 'regenerate' || normType === 'swipe') {
            abortChapterArchitect();
            approvedBlueprint = null;
            pendingTurnNoteToConsume = null;
            activeChatNoteTask?.flush();
            activeStickyNoteTask?.flush();
            activeGlobalNoteTask?.flush();
            generationCycleSeq++;
            activeGenType = normType;
        }
        applyExtensionPrompt(null, type || '');
        if ((normType === 'normal' || normType === 'regenerate' || normType === 'swipe') && !pendingTurnNoteToConsume) {
            const rMain = buildReaderNoteXmlForTarget('main');
            if (rMain.xml && rMain.scope === 'turn') armPendingTurnNote(rMain, getContext());
        }
    });

    on(events.CHAT_COMPLETION_SETTINGS_READY, data => handleChatCompletionSettingsReady(data));
    on(events.GENERATION_STOPPED, () => {
        if (abortChapterArchitect()) {
            hideTopToast();
            setArchitectStatus('skipped', '已停止', { streamProgress: '' });
        }
        approvedBlueprint = null;
        pendingTurnNoteToConsume = null;
        architectHandledCycleSeq = generationCycleSeq;
        applyExtensionPrompt(null);
    });
    on(events.CHAT_CHANGED, () => {
        cancelDirectorWork();
        activeChatNoteTask?.cancel();
        activeStickyNoteTask?.cancel();
        activeGenType = '';
        runtimeState = { ...initialRuntime };
        architectRuntime = { ...initialArchitect };
        hideTopToast();
        document.getElementById('st-gmdp-confirm-backdrop')?.remove();
        lockSpoilers();
        renderReaderNoteViews(true);
        selectedSnapshotKey = '';
        selectedBlueprintKey = '';
        syncTimelineAndPrompt();
    });
    on(events.MESSAGE_SWIPED, () => {
        const c = getContext();
        if (c?.chatMetadata && Array.isArray(c.chat) && pruneOrphanedSnapshots(c.chatMetadata, c.chat) > 0) void saveChatMeta();
        syncTimelineAndPrompt();
    });
    on(events.MESSAGE_SWIPE_DELETED, () => {
        const c = getContext();
        if (c?.chatMetadata && Array.isArray(c.chat) && pruneOrphanedSnapshots(c.chatMetadata, c.chat) > 0) void saveChatMeta();
        syncTimelineAndPrompt();
    });
    on(events.MESSAGE_DELETED, () => {
        const c = getContext();
        if (c?.chatMetadata && Array.isArray(c.chat)) {
            deleteSnapshotsFromFloor(c.chatMetadata, c.chat.length);
            deleteBlueprintsFromFloor(c.chatMetadata, c.chat.length);
            pruneOrphanedSnapshots(c.chatMetadata, c.chat);
            void saveChatMeta();
        }
        syncTimelineAndPrompt();
    });
    on(events.MESSAGE_EDITED, () => {
        approvedBlueprint = null;
        syncTimelineAndPrompt();
    });

    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const updDialog = document.getElementById('st-gmdp-update-modal-backdrop');
        const dialog = document.getElementById('st-gmdp-confirm-backdrop');
        if (updDialog) {
            if (!updateState.updating) {
                updateState.promptDismissedVersion = updateState.remoteVersion;
                updDialog.remove();
            }
        } else if (dialog) dialog.remove();
        else if (logWinOpen) toggleLogWindow(false);
        else if (modalOpen) closeModal();
    });
    if (!resizeClampBound && typeof window !== 'undefined') {
        resizeClampBound = true;
        window.addEventListener('resize', clampFloatingElementsOnResize);
    }

    mountDrawerStub();
    mountFloatingModal();
    mountStickyNote();
    mountLogWindow();
    mountFloatingOrb();
    mountExtensionsMenuItem();
    syncTimelineAndPrompt();
    void loadStRegexEngine().then(eng => { if (eng) syncTimelineAndPrompt(); });
    if (edition.updates && typeof setTimeout === 'function') {
        const updTimer = setTimeout(() => {
            void maybeCheckForUpdate(false, { promptOnUpdate: true });
        }, 3000);
        updTimer?.unref?.();
    }

    const api = {
        version: APP_VERSION,
        openModal,
        closeModal,
        toggleStickyNote,
        toggleLogWindow,
        getRuntimeLogs: (opts = {}) => runtimeLog.list(opts),
        runDirector,
        syncTimelineAndPrompt,
        injectPresetSlotIntoPayload,
        buildSlotPayload: (beforeFloorIndex = null) => buildLiveSlotPayload(beforeFloorIndex, ''),
        buildSanitizedDiagnosticReport: () => buildSanitizedDiagnosticReport(getContext(), getSettings()),
        lockSpoilers,
    };
    edition.extendApi?.(api, getSettings);
    globalThis[edition.apiName] = api;
    globalThis[RUNTIME_SYM] = api;
}

if (typeof jQuery === 'function') {
    jQuery(() => initExtension());
} else if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initExtension, { once: true });
    else initExtension();
}
