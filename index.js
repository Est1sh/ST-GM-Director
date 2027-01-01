/**
 * ST-GM-Director (Public v1.0.0) — Editorial Studio GM Director Extension for SillyTavern.
 *
 * Features:
 * - Zero SillyTavern core modifications (official `generate_interceptor` + `CHAT_COMPLETION_SETTINGS_READY` fallback)
 * - Isolated namespace via `edition.settingsKey` / `edition.interceptor`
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
    getSnapshotAt,
    resolveActiveSnapshot,
    resolveRecentTimelineSnapshots,
    countConsecutiveLowScoreSnapshots,
    summarizeAppealScoreTrend,
    findLatestAssistantFloor,
    shouldRunDirectorUpdate,
    deleteSnapshotsFromFloor,
    resolveVolumeStateFromSnapshots,
    pruneOrphanedSnapshots,
    clearAllSnapshots,
    listSnapshots,
    saveBlueprint,
    resolveBlueprintForUserMessage,
    listBlueprints,
    deleteBlueprintsFromFloor,
    clearAllBlueprints,
    buildDirectorSlotParts,
    extractCurrentFloorRewriteCritique,
    normalizeSwipeId,
} from './src/state-store.js';
import {
    normalizeReaderNote,
    getChatReaderNote,
    getChatReaderNoteSlots,
    saveChatReaderNote,
    saveChatReaderNoteSlot,
    clearChatReaderNote,
    clearChatReaderNoteSlot,
    getEffectiveReaderNote,
    getEffectiveReaderNotes,
    formatReaderFeedbackBlock,
    formatReaderFeedbackBlocks,
    consumeTurnReaderNoteIfNeeded,
} from './src/reader-notes.js';
import {
    PRESET_SCHEMA_VERSION,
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
    cleanMessageProse,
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
    normalizeTelemetryMoneyRegex,
    countCommittedStoryWords,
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
    normalizeTimeoutSec,
} from './src/director-api.js';
import { createRuntimeLogStore, buildParseFailureHint, formatLocalLogTime } from './src/runtime-log.js';
import { formatWorldbookTopEntriesLog } from './src/worldbook-reader.js';
import {
    executeChapterArchitectRun,
    shouldTriggerArchitectInSettingsReady,
    hasActiveCombat,
} from './src/architect-runner.js';
import { inspectBlueprintHealth } from './src/architect-prompt.js';
import {
    checkRemoteUpdate,
    detectExtensionFolderName,
    triggerExtensionUpdate,
} from './src/update-checker.js';
import { createOnboardingTour } from './src/onboarding-tour.js';
import {
    FLAVOR_GROUPS,
    FLAVOR_PRESETS,
    createDefaultFlavorProfile,
    normalizeFlavorProfile,
    listFlavorDimensions,
    computePositiveBudgetUsage,
    setFlavorWeight,
    applyFlavorPreset,
    updateFlavorDimensionPrompt,
    resetFlavorDimensionPrompt,
    addCustomFlavorDimension,
    removeCustomFlavorDimension,
    compileFlavorProfileXml,
    exportFlavorPackJson,
    importFlavorPackJson,
    FLAVOR_SLOT_COUNT,
    normalizeFlavorSlots,
    saveFlavorSlot,
    renameFlavorSlot,
    clearFlavorSlot,
    summarizeFlavorSlot,
} from './src/flavor-mixer.js';
import {
    COMM_ERAS,
    resolveWorldEntropyRoll,
    detectMultiDayJump,
    buildWorldDiagnostics,
    extractDirectorClocks,
    countActiveDirectorVortices,
    applyIdempotentClockTicks,
    formatWorldEntropyBlock,
    evaluateSceneBreathValve,
    runClicheRadar,
    formatClicheRadarXml,
    parseVolumeProgressFromDirector,
} from './src/world-entropy.js';
import {
    resolveMacroVortexSeed,
    formatMacroVortexSeedNote,
} from './src/world-vortex-seeds.js';
import {
    INSPIRATION_FLAVORS,
    buildInspirationDiceMessages,
    buildInstantShiftMessages,
    parseInspirationDiceResponse,
    formatSelectedSparkXml,
} from './src/inspiration-dice.js';
import {
    buildWritersRoomMessages,
    parseWritersRoomResponse,
} from './src/writers-room.js';
import {
    mergeSnapshotFactLedger,
    mergeFactLedgerWithDormant,
    mergeImprovSeeds,
    mergeDelayedSeeds,
    getMatureDelayedSeeds,
    mergeEvolvedTraits,
    mergeStanceLedger,
    mergeDeathRecords,
    recallDormantFacts,
    formatFactLedgerXml,
    formatDormantRecallXml,
} from './src/fact-ledger.js';
import {
    FATE_CARDS_300,
    FATE_CARDS_BY_ID,
} from './src/fate-cards-bank.js';
import {
    FATE_ACCRUAL_MODES,
    FATE_CARD_FLOOR_INTERVAL,
    FATE_CARD_MAX_CHARGES,
    FATE_CARD_MAX_HAND,
    FATE_CARD_PITY_THRESHOLD,
    normalizeFateAccrualMode,
    verifyFateUnlockAnswer,
    countCommittedStoryFloors,
    ensureFateCardsState,
    ensureFateCodex,
    recordFateCodexExperienced,
    awardFateCardCharges,
    awardFateCardChargesByWords,
    awardFateMilestoneReward,
    applyFateCardStatusVerdict,
    rollFateCards,
    markDrawCardFlipped,
    saveFateCardToHand,
    removeFateCardFromHand,
    activateFateCard,
    advanceFateCardSlot,
    formatFateCardForStageA,
    formatFateCardForStageB,
    formatFateCardDirectFallbackXml,
    formatSettledFateAnchorsXml,
    formatAwardedMilestonesXml,
} from './src/fate-cards.js';
import { createFateCardsController } from './src/fate-cards-ui.js';
import { estimateElapsedMinutes, isNoTimeElapsed, extractStoryTimestamp } from './src/story-time.js';
import { classifyFloorNarrativeKind, isReadableNarrativeFloor } from './src/floor-filter.js';
import {
    WB_INDEX_BATCH_CHARS,
    WB_INDEX_BATCH_CHARS_MIN,
    WB_INDEX_BATCH_CHARS_MAX,
    WB_INDEX_DEFAULT_CONCURRENCY,
    WB_INDEX_MAX_CONCURRENCY,
    WB_INDEX_DEFAULT_ATLAS_MAX_CHARS,
    WB_INDEX_DEFAULT_ATLAS_KINDS,
    WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS,
    WB_INDEX_DEFAULT_DETAIL_MAX_CHARS,
    WB_INDEX_KINDS,
    WB_INDEX_KIND_LABELS,
    cleanIndexableContent,
    planWorldbookIndexBatches,
    buildWorldbookIndexBatchMessages,
    parseWorldbookIndexBatchResponse,
    reconcileBatchMissingIds,
    mergeWbIndexItems,
    selectRelevantIndexedEntries,
    formatWorldbookIndexRecallXml,
    formatWorldbookRemoteAtlasXml,
    extractRequestedIndexKeys,
    formatWorldbookDetailExpansionXml,
    estimateWbIndexInjectionChars,
    createEmptyWbIndexState,
    wbItemKey,
    computeWbIndexScopeKey,
    buildWbEntryHashMap,
    computeWbIndexSnapshotDigest,
    diffWbIndexSnapshot,
} from './src/worldbook-indexer.js';
import { resolveBoundCharacterWorldbookNames } from './src/worldbook-reader.js';
import {
    loadDualSlotArchive,
    saveDualSlotArchive,
    applyArchiveSlotToStore,
    loadSharedWbIndex,
    saveSharedWbIndex,
    deleteSharedWbIndex,
} from './src/event-archive.js';
import {
    SEED_STYLES,
    STORY_ARC_SEEDS,
    STORY_BEAT_SEEDS,
    STORY_SCALE_TIERS,
    DEFAULT_ALLOWED_ARC_REQUIREMENTS,
    normalizeStoryScale,
    getStoryScaleMeta,
    parseCustomSeedBank,
    drawWeightedBlindSeed,
    drawBlindSeedBatch,
    parseAdoptedSeedFromBlueprint,
    parseVolumeBlueprintFromDirector,
    rollProbabilityHit,
    formatVolumeBlueprintXml,
    formatBlindArcSeedXml,
    formatBlindBeatBatchXml,
} from './src/story-seed-bank.js';
import { buildMainModelDirectorView, scrubWhiteBearClauses } from './src/spoiler-firewall.js';
import { captureLwbSummary, yzmShieldMessages } from './src/compat-bridges.js';
import { PARAM_HELP_TEXT, GUIDE_PARAM_GROUPS, UI_STYLE_THEMES, TAB_PAGE_BRIEFS } from './src/help-texts.js';

function renderParamHelpBtn(key) {
    const tip = PARAM_HELP_TEXT[key];
    if (!tip) return '';
    return `<button type="button" class="st-gmdp-q" data-param-help="${escapeHtml(key)}" title="${escapeHtml(tip)}" aria-label="查看说明">?</button>`;
}

function renderGuideGlossaryHtml() {
    return GUIDE_PARAM_GROUPS.map(group => `
        <tr><td colspan="3" class="st-gmdp-glossary-cat">${escapeHtml(group.title)}</td></tr>
        ${group.items.map(([name, def, desc]) => `
            <tr><td><strong>${escapeHtml(name)}</strong></td><td>${escapeHtml(desc)}</td><td>${escapeHtml(def)}</td></tr>
        `).join('')}
    `).join('');
}

function renderGuidePaneHtml() {
    const featCard = (title, badgeCls, badgeText, what, fix, risk) => `
                                <article class="st-gmdp-feat-card">
                                    <div class="st-gmdp-feat-head">
                                        <strong>${title}</strong>
                                        <span class="st-gmdp-rec-badge ${badgeCls}">${badgeText}</span>
                                    </div>
                                    <dl class="st-gmdp-feat-rows">
                                        <dt>作用</dt><dd>${what}</dd>
                                        <dt>改善</dt><dd>${fix}</dd>
                                        <dt>注意</dt><dd>${risk}</dd>
                                    </dl>
                                </article>`;
    return `
                    <!-- Beginner Tutorial Guide (Luxury Collapsible Manual) -->
                    <section class="st-gmdp-pane" data-pane="guide">
                        <div class="st-gmdp-card st-gmdp-guide-hero">
                            <div class="st-gmdp-guide-hero-top">
                                <div class="st-gmdp-guide-hero-brand">
                                    <span class="st-gmdp-guide-crest"><i class="fa-solid fa-graduation-cap"></i></span>
                                    <div>
                                        <div class="st-gmdp-guide-hero-title">追更总编 · 使用手册 <span class="st-gmdp-tag is-ok">v${APP_VERSION}</span></div>
                                        <div class="st-gmdp-guide-hero-sub">不改世界书 · 不改酒馆核心 · 长段说明默认收起，随查随展</div>
                                    </div>
                                </div>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-guide-replay-tour"><i class="fa-solid fa-route"></i> 重放 10 步气泡导览</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-to-settings"><i class="fa-solid fa-plug"></i> 去配 API</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-apply-full"><i class="fa-solid fa-bolt"></i> 一键完整追更档</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-copy-diag"><i class="fa-solid fa-stethoscope"></i> 复制脱敏诊断</button>
                                </div>
                            </div>
                        </div>

                        <details class="st-gmdp-card st-gmdp-lux-fold">
                            <summary class="st-gmdp-lux-fold-head">
                                <span class="st-gmdp-lux-fold-title"><i class="fa-solid fa-compass"></i> 四步启航路径</span>
                                <span class="st-gmdp-lux-fold-sub">配副 API → 确认字数 → 选档位 → 直接开聊</span>
                                <span class="st-gmdp-lux-fold-chevron"><i class="fa-solid fa-chevron-down"></i></span>
                            </summary>
                            <div class="st-gmdp-lux-fold-body">
                                <div class="st-gmdp-guide-steps">
                                    <div class="st-gmdp-guide-step"><span class="st-gmdp-step-num-orb">01</span><strong>配副 API 并测通</strong>在「接口与高级」填写任意 OpenAI 兼容接口并点测试确认连通。</div>
                                    <div class="st-gmdp-guide-step"><span class="st-gmdp-step-num-orb">02</span><strong>确认单章字数范围</strong>在「总览」填写期望单章字数区间，供细纲与节奏标尺自动对齐。</div>
                                    <div class="st-gmdp-guide-step"><span class="st-gmdp-step-num-orb">03</span><strong>挑一套推荐档位</strong>展开下方三套推荐配装选一档；拿不准就先保持默认「稳妥通用档」。</div>
                                    <div class="st-gmdp-guide-step"><span class="st-gmdp-step-num-orb">04</span><strong>直接开聊与奇遇手牌</strong>每章写完后台自动更新大纲和点评；默认按「成就里程碑」发放星筹（抽卡券，可在「接口与高级」改纯净字数或按楼层），手动去「奇遇抽卡」抽命运王牌；若某章写偏，可点「按本楼痛点重写正文」。</div>
                                </div>
                            </div>
                        </details>

                        <details class="st-gmdp-card st-gmdp-lux-fold">
                            <summary class="st-gmdp-lux-fold-head">
                                <span class="st-gmdp-lux-fold-title"><i class="fa-solid fa-wand-magic-sparkles"></i> 三套推荐配装方案</span>
                                <span class="st-gmdp-lux-fold-sub">稳妥通用档 · 重剧情追更档 · 日常慢节奏档</span>
                                <span class="st-gmdp-lux-fold-chevron"><i class="fa-solid fa-chevron-down"></i></span>
                            </summary>
                            <div class="st-gmdp-lux-fold-body">
                                <div class="st-gmdp-btn-row" style="margin-bottom:10px;">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-to-presets"><i class="fa-solid fa-scroll"></i> 切换 3 套导演预设</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-to-notes"><i class="fa-regular fa-comments"></i> 试试读者便签</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-guide-copy-diag-2"><i class="fa-solid fa-copy"></i> 复制诊断报告</button>
                                </div>
                                <div class="st-gmdp-rec-grid">
                                    <div class="st-gmdp-rec-card">
                                        <strong>稳妥通用档（推荐起步）</strong>
                                        开：总开关、大纲与点评（Stage A）、长篇记忆与人物成长、外部兼容防误拦。<br/>
                                        关：开启细纲（Stage B）、每章随机小变化、整卷大纲抽签；奇遇抽卡按兴致纯手动。<br/>
                                        <em>适合：先稳稳跑起来，省钱也不抢戏。</em>
                                    </div>
                                    <div class="st-gmdp-rec-card">
                                        <strong>重剧情追更档</strong>
                                        在通用档基础上再开：开启细纲（Stage B）+ 整卷大纲抽签 + 每章随机小变化（概率 25~35%，放「只从现有人物生小波折」），偶发搭配奇遇抽卡破局。<br/>
                                        <em>适合：想追有起承转合、暗线回收的长篇连载。</em>
                                    </div>
                                    <div class="st-gmdp-rec-card">
                                        <strong>日常 / 恋爱慢节奏档</strong>
                                        开启细纲可开可关；<strong>关掉</strong>整卷大纲抽签和「有征兆时允许突发危机/两难」，保持「战斗/亲密时免打扰」开启；去「剧情调味台」拉高甜度或日常互动。<br/>
                                        <em>适合：慢慢相处，不想被剧情赶着跑。</em>
                                    </div>
                                </div>
                            </div>
                        </details>

                        <details class="st-gmdp-card st-gmdp-lux-fold">
                            <summary class="st-gmdp-lux-fold-head">
                                <span class="st-gmdp-lux-fold-title"><i class="fa-solid fa-list-check"></i> 核心功能图鉴（值不值得开一览）</span>
                                <span class="st-gmdp-lux-fold-sub">覆盖大纲、细纲、奇遇 v4、便签、世界书索引、圆桌、骰子、调味台、预设、剧透与插件兼容</span>
                                <span class="st-gmdp-lux-fold-chevron"><i class="fa-solid fa-chevron-down"></i></span>
                            </summary>
                            <div class="st-gmdp-lux-fold-body">
                                <div class="st-gmdp-feat-grid">
                                    ${featCard('复盘大纲（Stage A）', 'is-must', '推荐必开', '每章写完后在后台更新大纲、记录伏笔并评分点评，不挡输入。', '缓解剧情走平、遗忘前情与原地打转。', '每章多 1 次后台 API 调用；想省额度可把更新频率调成每 2~5 轮。')}
                                    ${featCard('章前细纲（Stage B）', 'is-taste', '按需开启', '发消息前先拟一份建议级剧情骨架，文风仍以主预设为准。', '减少主模型这一章缺乏推进、写成流水账。', '每次发消息多等几秒并多 1 次副 API；副模型较弱时建议关闭（主模型有权改写）。')}
                                    ${featCard('奇遇抽卡（v4）', 'is-taste', '命运王牌', '默认 150 张六系命运牌主池（可选切回 300 张旧池）；默认「成就里程碑」发放星筹（上限 40；字数/楼层上限 35），每张牌自带代价与 1 行定向。', '启用后按高优先级自然融入并兑现代价；时机不合会先慢慢铺垫或延后 1 轮，无永久增益。', '上限 3 槽（建议挂 1~2 张）、8 格手牌与只读图鉴；48 张人物/器物牌收尾后留下无增益留痕（上限 5 枚）。')}
                                    ${featCard('读者便签（轻重两档）', 'is-must', '随手调口味', '不靠正文出戏喊话，通过独立留言板或悬浮便签给大纲与细纲递纸条。', '避免随口吐槽被盲目照搬：读者模式会先做逻辑校验，违背逻辑的强求直接退回（后台留一行审查记录）；编辑模式优先落实。', '默认不发给写正文的主模型，以免叠加成压制文风的硬命令。')}
                                    ${featCard('世界书索引（绿灯目录）', 'is-taste', '大地图推荐', '手动扫描角色书里启用的绿灯建短目录，让大纲提前看见未触发的远方设定并按需展开原文。', '避免长期停留在单一地点时，导演看不到远处城市、势力与人物。', '发送开关默认全关（0 字开销）；开启后才占用对应目录/原文 Token。')}
                                    ${featCard('按本楼痛点重写正文', 'is-taste', '按需手动点', '带着最新一楼的低分问题新建 Swipe 重写这一章（旧版保留可对比）。', '用于挽救某章写偏、对白僵硬或旧毛病复发，无需另装重写插件。', '会立刻再调一次主模型生成正文；建议仅在确实失水准时手动点击。')}
                                    ${featCard('物理防剧透 & 清理反向提示', 'is-taste', '弱模型可选', '默认关闭让强模型吃透因果伏笔；易提前漏底的模型可手动开启，在发包前剥离后台底牌。', '缓解部分模型看到大纲后过早说破未揭晓真相。', '强模型通常无需开启；「清理反向剧透提示」保持默认开启即可。')}
                                    ${featCard('长篇记忆与人物成长', 'is-must', '推荐必开', '打包 4 项 0 额外 API 能力：记录正文即兴细节、延后发酵旧事、人物随经历自然变化、防止刚结下的冲突两句话和好。', '改善角色聊久了停在初设、关系转折过快。', '偶发会记偏某句玩笑话；不需要长线追踪可一键关闭。')}
                                    ${featCard('战斗/亲密免打扰 & 旧伏笔记忆', 'is-must', '推荐必开', '战斗、亲密或高潮时自动暂停随机变化；近 5 章检测重复套路；旧伏笔再次被提到时唤回。', '避免气氛正浓时被突兀插曲打断、反复出现同类桥段。', '基本无副作用；英文卡建议额外关掉「文风节奏检测」。')}
                                    ${featCard('每章随机小变化（破壁骰子）', 'is-taste', '按需开启', '按概率或固定轮数围绕眼前的你和身边人抽 0~1 条小波折，不合适直接跳过。', '打破剧情过于平淡、总是顺着上一句原地打转。', '偏爱纯粹自由发展的话保持关闭即可。')}
                                    ${featCard('整卷大纲抽签（破壁骰子）', 'is-off', '慢热先关', '5 选 0~1 锁定一整卷的起承转合四步大纲，不写死具体事件，改道时可微调。', '避免长篇跑着跑着散成没有高潮的碎片日常。', '偏爱自由漫游的话可能会觉得节奏偏紧，保持关闭即可。')}
                                    ${featCard('剧情调味台', 'is-taste', '按口味调', '用滑杆调整 15 维题材比例（向右加重、向左压低或设为避雷，正向总和封顶 100%）。', '想增加悬疑、甜度、压迫感，或减少误会与虐恋。', '全 0 时 0 Token 零注入；同时拉满多项会互相稀释，平时调 2~3 项即可。')}
                                    ${featCard('总编圆桌（幕后军师）', 'is-taste', '按需讨论', '独立隔离的幕后编剧讨论室，记录绝不混入主楼层，结论可一键钉入便签或底线。', '适合卡文、推演人物互动或提前商量后续反转。', '每次发言消耗 1 次副 API；默认关闭剧透顾问模式以防自剧透。')}
                                    ${featCard('提示词预设工坊', 'is-taste', '可改可导入', '内置 3 套导演人格（商业连载均衡 / 轻小说日常慢热 / 暗黑写实高压），支持模块编辑与 JSON 导入导出。', '按题材一键切换节奏与冲突烈度，无需手改源码。', '自定义编辑时请保留核心 XML/JSON 协议标签，以免解析报错。')}
                                    ${featCard('后台剧透保险箱', 'is-off', '默认上锁', '集中存放复盘大纲、隐藏暗线底账与章前细纲全文，关闭工作台自动上锁。', '方便排查走偏或核对底牌，同时保护盲盒追更体验。', '解锁后会直接看到未揭晓的反转与真相，不想被剧透请保持锁定。')}
                                    ${featCard('同人 / 原著分岔模式', 'is-off', '原创卡关闭', '追踪原著节点改写后的连锁后果，以及仍按惯性推进的远端大势。', '避免同人卡中改写关键事件后，世界仍当作没发生。', '原创卡无需开启，否则只会多占提示词字数。')}
                                    ${featCard('外部插件兼容', 'is-off', '按需勾选', '数据库防误拦和柚月防误删零风险默认开；柏宝书/小白X 桥接默认关。', '防止数据库误拦导演请求，或早期楼层被摘要插件隐藏导致遗忘。', '开启柏宝书/小白X 桥接后会附带对应摘要，增加相应 Token。')}
                                </div>
                            </div>
                        </details>

                        <div class="st-gmdp-card" id="st-gmdp-guide-glossary">
                            <details class="st-gmdp-glossary-fold">
                                <summary><i class="fa-solid fa-book"></i> 展开查看全部参数大白话字典（平时点选项旁的小 ? 圆徽也能即时查看）</summary>
                                <div class="st-gmdp-glossary-wrap">
                                    <table class="st-gmdp-compare-table">
                                        <thead>
                                            <tr><th style="width:24%;">参数 / 功能名</th><th style="width:58%;">简明说明</th><th style="width:18%;">默认 / 推荐</th></tr>
                                        </thead>
                                        <tbody>
                                            ${renderGuideGlossaryHtml()}
                                        </tbody>
                                    </table>
                                </div>
                            </details>
                        </div>
                    </section>`;
}

const RUNTIME_SYM = Symbol.for(edition.runtime);
const UI = edition.ui;

const DEFAULT_SETTINGS = Object.freeze({
    settingsVersion: 1,
    matchEditedSnapshots: false,
    enableMultiPov: true,
    ignorePanelAndSkillMarkup: true,
    stopBlueprintAtFormalCombat: false,
    diceCheckCompat: false,
    responseFormat: 'xml',
    enabled: true,
    autoRunAfterTurn: true,
    directorUpdateInterval: 1,
    skipFirstMessage: true,
    theme: 'dark', // dark | light
    uiStyle: 'obsidian-gold', // obsidian-gold | celestial-ink | crimson-velvet | jade-scroll | minimal-studio
    showFloatingOrb: true,
    showTopToast: true,
    orbPos: null,
    orbPosMobile: null,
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
    autoRetryCount: 0,
    historyTurns: 10,

    // Injection settings (universal native ST default)
    injectPosition: 'in_chat', // in_chat | in_prompt | before_prompt | preset_slot
    injectDepth: 1,
    injectRole: 'system', // system | user
    auditFeedbackMode: 'always', // auto | always | never
    narrativeMode: 'immersive', // immersive | autopilot
    storyScale: 'long', // short | medium | long (default: long 40~80万字/卷)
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
    worldInfoScanDepth: 0,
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
    blueprintHardMaxChars: 0,
    enableProseTelemetry: false,
    telemetryChoreRegex: DEFAULT_CHORE_REGEX,
    telemetryMoneyRegex: DEFAULT_MONEY_REGEX,
    telemetryBystanderRegex: DEFAULT_BYSTANDER_REGEX,

    // Stage B pre-send architect
    chapterArchitectEnabled: false,
    architectReasoningEffort: 'inherit', // inherit | off | low | medium | high | xhigh
    architectMaxTokens: 32000,
    architectTimeoutSec: 240,
    architectRetryCount: 0,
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

    ignoredUpdateVersion: '',
    onboardingTourDone: false,
    // Optional token-adding enhancements (default OFF to keep baseline light)
    enableGenreCraftCodex: false,
    nsfwSlowBurnFocus: false,
    eroticSpecializationEnabled: false,
    autoGenesisOnFirstTurn: false,
    // Anti-spoiler, world dynamics & flavor defaults (physicalAntiSpoiler defaults OFF for strong models; opt-in for weaker models)
    physicalAntiSpoiler: false,
    stripWhiteBear: true,
    commEra: 'auto',
    enableWorldEntropyDice: true,
    macroVortexSeedEnabled: false,
    globalFlavorProfile: createDefaultFlavorProfile(),
    flavorSlots: [null, null, null, null, null],
    // v2.2 Blind Storycraft Mechanisms (default OFF, prominent in Overview) & Zero-API Safeguards (default ON)
    blindBeatMode: 'off', // 'off' | 'prob' | 'every_n'
    blindBeatProb: 30,
    blindBeatInterval: 3,
    blindBeatBatchSize: 5, // 5 or 10 (N-pick-0~1)
    blindBeatSeedMode: 'character_micro', // 'character_micro' | 'distant_bg'
    blindBeatAllowCrisis: false,
    volumeArcAutoEnabled: false,
    arcAllowSpecialMechanic: false,
    customBeatSeedsText: '',
    sceneBreathValveEnabled: true,
    clicheRadarEnabled: true,
    dormantRecallEnabled: true,
    autoSwipeAvoidanceEnabled: true,
    // v2.4.0 Tier 1 & Tier 2 switches
    climaxBlankEnabled: true,
    filterSidestoryFloors: true,
    includeHiddenNarrativeFloors: true,
    adaptiveHistoryContext: false,
    useIsolatedWorker: false,
    // v2.3.0 Clear Branch Toggles (only 2 switches; remaining 5 safeguards are zero-switch underlying code)
    longFormEvolutionEnabled: true,
    canonDivergenceEnabled: false,
    // External plugin compatibility: zero-risk shields ON, token-adding bridges OFF
    compatAcuMark: true,
    compatYzmShield: true,
    compatIncludeBbs: false,
    compatIncludeLwb: false,
    fateFreeModeUnlocked: false,
    fateFreeModeEnabled: false,
    fateSoundEnabled: false,
    fatePool: 'arcana_150',
    fateAccrualMode: 'milestone',
    fateWordInterval: 25000,
    fateFloorInterval: 4,
    // Worldbook parallel indexer (all send channels default OFF for strict Token control)
    wbIndexBatchChars: WB_INDEX_BATCH_CHARS,
    wbIndexConcurrency: WB_INDEX_DEFAULT_CONCURRENCY,
    wbIndexMaxTokens: 0,
    wbIndexStreamMode: 'inherit', // 'inherit' | 'stream' | 'nonstream'
    wbIndexIncludeDisabled: false,
    wbIndexIncludeGlobalBooks: false,
    wbIndexPersistShared: true,
    wbIndexSendAtlas: false,
    wbIndexAtlasMode: 'hybrid',
    wbIndexAtlasMaxChars: WB_INDEX_DEFAULT_ATLAS_MAX_CHARS,
    wbIndexAtlasKinds: [...WB_INDEX_DEFAULT_ATLAS_KINDS],
    wbIndexSendRecall: false,
    wbIndexAutoExpandDetail: false,
    wbIndexDetailMaxItems: WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS,
    wbIndexDetailMaxChars: WB_INDEX_DEFAULT_DETAIL_MAX_CHARS,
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
let architectInGenesis = false;
let generationCycleSeq = 0;
let architectHandledCycleSeq = 0;
let autoGenesisHandledCycleSeq = 0;
// Only the runner can authorize a blueprint for the current generation.
let approvedBlueprint = null;
let oneShotFloorCritique = null;
const ONE_SHOT_CRITIQUE_TTL_MS = 5 * 60 * 1000;
let lastProgressRenderAt = 0;
let activeGenType = '';
let mainGenerationActive = false;
let pendingTurnNoteToConsume = null;
let pendingOneShotOverlays = null;
let activeChatNoteTask = null;
let activeStickyNoteTask = null;
let activeGlobalNoteTask = null;
let activeNoteSlot = 'turn';
let resizeClampBound = false;
let onboardingTour = null;
let tourAutoShownThisSession = false;
let tourAutoTimer = null;
let lastDiceCards = [];
let diceBusy = false;
let diceAbortCtrl = null;
let diceSeq = 0;
let diceSelectedFlavors = ['auto'];
let diceAvoidTitles = [];
let writersRoomBusy = false;
let writersRoomAbortCtrl = null;
let writersRoomSeq = 0;
let writersRoomSpoilerAware = false;
const openFlavorDrawers = new Set();
let activeFlavorSlotIndex = 0;
let savingFlavorSlotMode = false;
let renamingFlavorSlotIndex = -1;
const swipeCountByFloor = new Map();

function getActiveFlavorProfile(ctx = getContext(), cfg = getSettings()) {
    const store = ctx?.chatMetadata ? ensureChatStore(ctx.chatMetadata) : null;
    if (store?.flavorProfile && typeof store.flavorProfile === 'object') {
        return normalizeFlavorProfile(store.flavorProfile);
    }
    return normalizeFlavorProfile(cfg?.globalFlavorProfile);
}

function getActiveFlavorXml(ctx = getContext(), cfg = getSettings()) {
    return compileFlavorProfileXml(getActiveFlavorProfile(ctx, cfg));
}

function getActiveFactLedgerXml(ctx = getContext(), snap = null, { target = 'main', currentFloor = null, cfg = getSettings() } = {}) {
    if (!snap) return '';
    const floor = Number.isInteger(currentFloor) ? currentFloor : (Array.isArray(ctx?.chat) ? ctx.chat.length : (snap.floorIndex || 0));
    const evoOn = cfg?.longFormEvolutionEnabled !== false;
    const matureDelayedSeeds = (evoOn && target === 'stageA')
        ? getMatureDelayedSeeds(snap.delayedSeeds || [], floor)
        : [];
    return formatFactLedgerXml(snap.factLedger || [], {
        improvSeeds: snap.improvSeeds || [],
        evolvedTraits: snap.evolvedTraits || [],
        stanceLedger: snap.stanceLedger || [],
        deathRecords: snap.deathRecords || [],
        matureDelayedSeeds,
        longFormEvolutionEnabled: evoOn,
        target,
    });
}

function appendSettledAnchorToSnapshot(store, anchorText, floorIndex, targetKey = '') {
    const clean = String(anchorText || '').trim();
    if (!store?.snapshots || !clean) return false;
    let snap = targetKey ? store.snapshots[targetKey] : null;
    if (!snap) {
        const list = Object.values(store.snapshots)
            .filter(item => item && Number.isInteger(item.floorIndex))
            .sort((a, b) => (b.floorIndex - a.floorIndex) || (b.updatedAt - a.updatedAt));
        snap = list[0] || null;
    }
    if (!snap) return false;
    const cur = Array.isArray(snap.factLedger) ? snap.factLedger : [];
    if (cur.some(item => item && item.fact === clean)) return false;
    snap.factLedger = [...cur, { fact: clean, epistemicType: 'fact', holders: [], floor: Number.isInteger(floorIndex) ? floorIndex : (snap.floorIndex || 0) }].slice(-24);
    store.lastUpdatedAt = Date.now();
    return true;
}

function generateCompletionToken() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return `※GM${code}※`;
}

function formatTrackedThreadXml(thread) {
    if (!thread || thread.status !== 'active' || !String(thread.goal || '').trim()) return '';
    const turnsDone = Number(thread.turnsElapsed) || 0;
    const targetTurns = Math.max(2, Math.min(12, Number(thread.targetTurns) || 4));
    const phase = turnsDone === 0 ? '起势切入' : (turnsDone >= targetTurns - 1 ? '自然收束窗口' : '持续展开');
    return [
        '<tracked_plot_thread>',
        `【用户主动锁定的想追之线（可选推进 · 进度 ${turnsDone + 1}/${targetTurns} · ${phase}）】`,
        `- 核心线：${String(thread.goal).trim()}`,
        '- 约束：仅在符合当前场景与人物动机时顺势推进；若用户明显改道或正处战斗/亲密高潮则自动让路暂停，绝不强行拉回死线。',
        '</tracked_plot_thread>',
    ].join('\n');
}

function stripAndDetectCompletionToken(msg, token) {
    if (!msg || !token) return false;
    let found = false;
    if (typeof msg.mes === 'string' && msg.mes.includes(token)) {
        found = true;
        msg.mes = msg.mes.split(token).join('').replace(/^[ \t]+(?=\S)/, '');
    }
    const sid = Number.isInteger(msg.swipe_id) ? msg.swipe_id : 0;
    if (Array.isArray(msg.swipes) && typeof msg.swipes[sid] === 'string' && msg.swipes[sid].includes(token)) {
        found = true;
        msg.swipes[sid] = msg.swipes[sid].split(token).join('').replace(/^[ \t]+(?=\S)/, '');
    }
    return found;
}

function getWbIndexRecallXml(ctx, cfg, userInput = '', recentProse = '', directorText = '') {
    if (!cfg?.wbIndexSendRecall) return '';
    const store = ctx?.chatMetadata ? ensureChatStore(ctx.chatMetadata) : null;
    if (!store?.wbIndex?.items?.length) return '';
    const ts = extractStoryTimestamp(recentProse) || extractStoryTimestamp(userInput);
    const items = selectRelevantIndexedEntries(store.wbIndex, {
        recentProse,
        userInput,
        directorText,
        storyTimeLabel: ts?.label || '',
        limit: 15,
    });
    return formatWorldbookIndexRecallXml(items);
}

function getWbIndexAtlasXml(ctx, cfg, relevanceText = '') {
    if (!cfg?.wbIndexSendAtlas) return '';
    const store = ctx?.chatMetadata ? ensureChatStore(ctx.chatMetadata) : null;
    if (!store?.wbIndex?.items?.length) return '';
    const kinds = Array.isArray(cfg.wbIndexAtlasKinds) ? cfg.wbIndexAtlasKinds : [...WB_INDEX_DEFAULT_ATLAS_KINDS];
    return formatWorldbookRemoteAtlasXml(store.wbIndex, {
        enabledKinds: kinds,
        mode: (cfg.wbIndexAtlasMode === 'names' || cfg.wbIndexAtlasMode === 'brief') ? cfg.wbIndexAtlasMode : 'hybrid',
        maxChars: Math.max(0, Math.floor(Number(cfg.wbIndexAtlasMaxChars ?? WB_INDEX_DEFAULT_ATLAS_MAX_CHARS))),
        autoExpandEnabled: Boolean(cfg.wbIndexAutoExpandDetail),
        relevanceText,
    });
}

async function getWbIndexDetailXml(ctx, cfg, directorText = '') {
    const store = ctx?.chatMetadata ? ensureChatStore(ctx.chatMetadata) : null;
    const wbIndex = store?.wbIndex;
    if (!wbIndex?.items?.length || typeof ctx?.loadWorldInfo !== 'function') return '';

    const pinnedList = Array.isArray(wbIndex.pinnedKeys) ? wbIndex.pinnedKeys.filter(Boolean) : [];
    const maxItems = Math.max(1, Math.min(20, Math.floor(Number(cfg?.wbIndexDetailMaxItems) || WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS)));
    const maxChars = Math.max(500, Math.floor(Number(cfg?.wbIndexDetailMaxChars) || WB_INDEX_DEFAULT_DETAIL_MAX_CHARS));
    const autoKeys = cfg?.wbIndexAutoExpandDetail
        ? extractRequestedIndexKeys(directorText, wbIndex, { maxCount: maxItems })
        : [];
    if (pinnedList.length === 0 && autoKeys.length === 0) return '';

    const pinnedSet = new Set(pinnedList);
    const orderedKeys = [];
    const seen = new Set();
    for (const k of [...pinnedList, ...autoKeys]) {
        if (!k || seen.has(k)) continue;
        seen.add(k);
        orderedKeys.push(k);
    }

    const byKey = new Map(wbIndex.items.map(it => [String(it.keyId || wbItemKey(it)), it]));
    const bookCache = new Map();
    const details = [];
    let usedChars = 0;

    for (const k of orderedKeys) {
        if (!pinnedSet.has(k) && details.length >= maxItems + pinnedList.length) break;
        const meta = byKey.get(k);
        if (!meta) continue;
        const bookName = String(meta.book || wbIndex.sourceName || '');
        if (!bookName) continue;
        if (!bookCache.has(bookName)) {
            const loaded = await ctx.loadWorldInfo(bookName).catch(() => null);
            const entriesObj = loaded?.entries;
            const list = entriesObj && typeof entriesObj === 'object'
                ? (Array.isArray(entriesObj) ? entriesObj : Object.values(entriesObj))
                : [];
            const map = new Map();
            for (const e of list) {
                if (!e || typeof e !== 'object') continue;
                map.set(String(e.uid ?? e.id ?? ''), e);
            }
            bookCache.set(bookName, map);
        }
        const rawEntry = bookCache.get(bookName)?.get(String(meta.id));
        if (!rawEntry) continue;
        const cleaned = cleanIndexableContent(rawEntry.content, { stripEjs: true });
        if (!cleaned) continue;
        const remain = maxChars - usedChars;
        if (!pinnedSet.has(k) && remain < 120) break;
        const body = remain > 0 ? cleaned.slice(0, Math.min(4000, Math.max(remain, pinnedSet.has(k) ? 1200 : 0))) : cleaned.slice(0, 1200);
        details.push({
            keyId: k,
            id: meta.id,
            title: meta.title || String(rawEntry.comment || ''),
            content: body,
            pinned: pinnedSet.has(k),
        });
        usedChars += body.length;
        if (!pinnedSet.has(k) && usedChars >= maxChars) break;
    }

    return formatWorldbookDetailExpansionXml(details);
}

function getLoadBearingWalls(ctx = getContext()) {
    if (!ctx?.chatMetadata) return [];
    const store = ensureChatStore(ctx.chatMetadata);
    return Array.isArray(store.loadBearingWalls) ? store.loadBearingWalls : [];
}

function formatLoadBearingWallsXml(ctx = getContext()) {
    const walls = getLoadBearingWalls(ctx);
    if (walls.length === 0) return '';
    return [
        '<load_bearing_walls>',
        '【常驻底线（用户钉死的长期规则/不可破坏的核心线，即便触发 FULL_REBUILD 也严禁掐断或违背）】',
        ...walls.map((w, i) => `${i + 1}. ${String(w.text || w).trim()}`),
        '</load_bearing_walls>',
    ].join('\n');
}

const REJECTED_DRAFT_DEFAULT_TTL_TURNS = 5;

function summarizeRejectedDirectorText(rawText, maxChars = 120) {
    const cleaned = String(rawText ?? '')
        .replace(/\r/g, '')
        .replace(/^\s*\[\s*\d+\s*[.．、][^\n]*\n?/gm, '')
        .replace(/^\s*【[^】\n]{1,40}】\s*$/gm, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/^\s*[-*•]\s+/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
    const fallback = String(rawText ?? '').replace(/\s+/g, ' ').trim();
    const text = cleaned || fallback;
    return text.length > maxChars ? `${text.slice(0, maxChars - 1).trimEnd()}…` : text;
}

function evaluateRejectedDraftStatus(entry, chat = []) {
    if (!entry || typeof entry !== 'object' || !Number.isInteger(entry.floorIndex) || entry.floorIndex < 0) {
        return { active: true, legacy: true, remainingTurns: null, label: '旧记录 · 常驻直至移除' };
    }
    const ttl = Number.isInteger(entry.ttlTurns) && entry.ttlTurns > 0
        ? entry.ttlTurns
        : REJECTED_DRAFT_DEFAULT_TTL_TURNS;
    let elapsedTurns = 0;
    if (Array.isArray(chat)) {
        for (let i = entry.floorIndex + 1; i < chat.length; i++) {
            const msg = chat[i];
            if (msg && !msg.is_user && !msg.is_system && String(msg.mes ?? '').trim()) elapsedTurns++;
        }
    }
    const remainingTurns = Math.max(0, ttl - elapsedTurns);
    if (elapsedTurns >= ttl) {
        return { active: false, legacy: false, remainingTurns: 0, label: '已过期 · 自动停发' };
    }
    return { active: true, legacy: false, remainingTurns, label: `剩 ${remainingTurns} 轮` };
}

function formatRejectedDraftsXml(ctx = getContext()) {
    if (!ctx?.chatMetadata) return '';
    const store = ensureChatStore(ctx.chatMetadata);
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const list = (Array.isArray(store.rejectedDrafts) ? store.rejectedDrafts : [])
        .filter(d => evaluateRejectedDraftStatus(d, chat).active)
        .slice(-5);
    if (list.length === 0) return '';
    return [
        '<rejected_drafts>',
        '【废案禁区（近期已被否决或推倒的旧构思，请避开同款套路与旧走向）】',
        ...list.map((d, i) => {
            const rawSum = typeof d === 'string' ? d : String(d.summary || '');
            const cleanSum = summarizeRejectedDirectorText(rawSum, 120);
            const reason = typeof d === 'object' && d?.reason ? String(d.reason).trim() : '';
            return `${i + 1}. ${cleanSum}${reason ? `（原因：${reason}）` : ''}`;
        }),
        '</rejected_drafts>',
    ].join('\n');
}

function isOwnCommEra(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(COMM_ERAS, id);
}

function getActiveCommEra(ctx = getContext(), cfg = getSettings()) {
    if (ctx?.chatMetadata) {
        const store = ensureChatStore(ctx.chatMetadata);
        if (store.commEra && isOwnCommEra(store.commEra)) return store.commEra;
    }
    return isOwnCommEra(cfg?.commEra) ? cfg.commEra : 'auto';
}

function getMsgStatData(msg) {
    if (!msg || typeof msg !== 'object') return null;
    return msg.variables?.[msg.swipe_id ?? 0]?.stat_data ?? msg.extra?.stat_data ?? null;
}

function commitPendingVortexHistory(store, pendingVortex, targetFloor) {
    if (!store || !pendingVortex?.hit || !pendingVortex.seed?.id) return false;
    const vHist = store.vortexSeedHistory;
    if (!vHist || typeof vHist !== 'object') return false;
    const floorKey = String(targetFloor);
    if (vHist.floorRolls[floorKey]?.id === pendingVortex.seed.id) return false;
    vHist.ids = [...vHist.ids.filter(id => id !== pendingVortex.seed.id), pendingVortex.seed.id].slice(-48);
    vHist.facets = [...vHist.facets, pendingVortex.seed.facet].slice(-12);
    vHist.floorRolls[floorKey] = { id: pendingVortex.seed.id, facet: pendingVortex.seed.facet };
    const fKeys = Object.keys(vHist.floorRolls);
    if (fKeys.length > 64) {
        for (const k of fKeys.slice(0, fKeys.length - 64)) delete vHist.floorRolls[k];
    }
    return true;
}

function buildV2WorldEntropyXml(ctx, cfg, recentSnaps = [], bookTelemetry = null, targetFloor = 0, pendingVortexRef = null) {
    const commEra = getActiveCommEra(ctx, cfg);
    const store = ctx?.chatMetadata ? ensureChatStore(ctx.chatMetadata) : null;
    if (store && (!store.entropyRollMap || typeof store.entropyRollMap !== 'object' || Array.isArray(store.entropyRollMap))) {
        store.entropyRollMap = {};
    }
    const sig = `${ctx?.chatId || 'none'}:${targetFloor}:${recentSnaps[0]?.key || 'genesis'}`;
    const latestDir = String(recentSnaps[0]?.directorText || '');
    const latestMsg = ctx?.chat?.[targetFloor] || null;
    const latestProse = String(latestMsg?.mes || '');
    const latestUserImpulse = (() => {
        const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
        for (let i = Math.min(targetFloor, chatArr.length - 1); i >= 0; i--) {
            if (chatArr[i]?.is_user) return String(chatArr[i].mes || '').slice(0, 240);
        }
        return '';
    })();
    const prevAssistantMsg = (() => {
        const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
        for (let i = Math.min(targetFloor - 1, chatArr.length - 1); i >= 0; i--) {
            if (chatArr[i] && !chatArr[i].is_user && !chatArr[i].is_system) return chatArr[i];
        }
        return null;
    })();
    const prevProse = String(prevAssistantMsg?.mes || '');
    const elapsedMinutes = estimateElapsedMinutes({
        prevText: prevProse,
        currentText: latestProse,
        userInput: latestUserImpulse,
        prevStatData: cfg?.includeMvu !== false ? getMsgStatData(prevAssistantMsg) : null,
        currentStatData: cfg?.includeMvu !== false ? getMsgStatData(latestMsg) : null,
    });
    const dreamFrozen = classifyFloorNarrativeKind(latestMsg, { enabled: cfg?.filterSidestoryFloors !== false }).freezeState;
    const isCritical = /临界|爆发/.test(latestDir);
    const isMultiDayJump = detectMultiDayJump({ elapsedMinutes, recentProse: latestProse, userInput: latestUserImpulse });
    const pureChars = Number(bookTelemetry?.totalPureProseChars || 0);
    const isOpening = pureChars < Number(cfg?.openingPhaseMaxChars ?? DEFAULT_OPENING_PHASE_CHARS);
    let entropyRoll = null;
    if (cfg?.enableWorldEntropyDice && store && !dreamFrozen) {
        // Deduplicate by floor index (keeping latest rolled entry per floor) so parallel swipes on
        // the SAME floor are not miscounted as consecutive timeline turns for the stall breaker.
        const curFloorNum = Number.isInteger(Number(targetFloor)) ? Number(targetFloor) : -1;
        const latestByFloor = new Map();
        for (const r of Object.values(store.entropyRollMap || {})) {
            if (!r || !r.signature || r.signature === sig || !r.outcome) continue;
            const fm = /:(\d+):/.exec(String(r.signature));
            const rFloor = fm ? Number(fm[1]) : -1;
            if (curFloorNum >= 0 && rFloor === curFloorNum) continue;
            const key = rFloor >= 0 ? `f:${rFloor}` : `s:${r.signature}`;
            const prev = latestByFloor.get(key);
            if (!prev || (Number(r.rolledAt) || 0) >= (Number(prev.rolledAt) || 0)) {
                latestByFloor.set(key, r);
            }
        }
        const recentEntropyOutcomes = [...latestByFloor.values()]
            .sort((a, b) => (Number(a.rolledAt) || 0) - (Number(b.rolledAt) || 0))
            .slice(-2)
            .map(r => r.outcome);
        entropyRoll = resolveWorldEntropyRoll({
            enabled: true,
            signature: sig,
            cached: store.entropyRollMap[sig] || null,
            isCritical,
            isMultiDayJump,
            recentOutcomes: recentEntropyOutcomes,
        });
        if (entropyRoll) {
            if (Object.prototype.hasOwnProperty.call(store.entropyRollMap, sig)) {
                delete store.entropyRollMap[sig];
            }
            store.entropyRollMap[sig] = entropyRoll;
            const keys = Object.keys(store.entropyRollMap);
            if (keys.length > 24) {
                for (const k of keys.slice(0, keys.length - 24)) delete store.entropyRollMap[k];
            }
        }
    }
    let vortexSeedNote = '';
    if (cfg?.macroVortexSeedEnabled === true && store && !dreamFrozen) {
        const combatActive = hasActiveCombat(Array.isArray(ctx?.chat) ? ctx.chat : [], targetFloor, cfg);
        const breathMuted = cfg?.sceneBreathValveEnabled !== false
            ? evaluateSceneBreathValve({ recentProse: latestProse, userImpulse: latestUserImpulse, hasActiveCombatFlag: combatActive }).muted
            : combatActive;
        const activeVortexCount = countActiveDirectorVortices(latestDir);
        const missingHorizon = !isOpening && pureChars >= 25000 && !/(?:远景圈|中景圈|远方独立状态锚|异域|海外|边疆|跨区|邻域)/.test(latestDir);
        const prevCachedVortex = store.vortexSeedRollMap[sig] || null;
        const vortexRoll = resolveMacroVortexSeed({
            enabled: true,
            signature: sig,
            cached: prevCachedVortex,
            activeVortexCount,
            elapsedMinutes,
            isMultiDayJump,
            isOpeningPhase: isOpening,
            dreamFrozen,
            breathValveMuted: breathMuted,
            missingHorizon,
            flavorWeights: getActiveFlavorProfile(ctx, cfg)?.weights || {},
            activePresetId: cfg?.activePresetId || 'full_serialized',
            recentIds: store.vortexSeedHistory?.ids || [],
            recentFacets: store.vortexSeedHistory?.facets || [],
        });
        if (vortexRoll) {
            if (Object.prototype.hasOwnProperty.call(store.vortexSeedRollMap, sig)) {
                delete store.vortexSeedRollMap[sig];
            }
            store.vortexSeedRollMap[sig] = vortexRoll;
            const vKeys = Object.keys(store.vortexSeedRollMap);
            if (vKeys.length > 24) {
                for (const k of vKeys.slice(0, vKeys.length - 24)) delete store.vortexSeedRollMap[k];
            }
            if (vortexRoll.hit && vortexRoll.seed?.id) {
                if (pendingVortexRef && typeof pendingVortexRef === 'object') {
                    pendingVortexRef.pending = vortexRoll;
                }
            }
            vortexSeedNote = formatMacroVortexSeedNote(vortexRoll, { isOpeningPhase: isOpening });
        }
    }
    const diagnostics = buildWorldDiagnostics(recentSnaps, {
        isOpeningPhase: isOpening,
        dreamFrozen,
        latestBookChars: pureChars,
        recentProse: latestProse,
        userImpulse: latestUserImpulse,
        elapsedMinutes,
        isMultiDayJump,
    });
    return formatWorldEntropyBlock({ commEra, entropyRoll, diagnostics, isOpeningPhase: isOpening, vortexSeedNote });
}

function getPendingSparkXml(ctx = getContext()) {
    if (!ctx?.chatMetadata) return '';
    const store = ensureChatStore(ctx.chatMetadata);
    return store.pendingSpark ? formatSelectedSparkXml(store.pendingSpark) : '';
}

function getActiveDormantRecallXml(ctx = getContext(), cfg = getSettings(), snap = null, queryText = '') {
    if (!cfg?.dormantRecallEnabled || !ctx?.chatMetadata) return '';
    const store = ensureChatStore(ctx.chatMetadata);
    const dormant = (snap && Array.isArray(snap.dormantLedger) && snap.dormantLedger.length > 0)
        ? snap.dormantLedger
        : (Array.isArray(store.dormantLedger) ? store.dormantLedger : []);
    if (dormant.length === 0) return '';
    const recalled = recallDormantFacts(dormant, queryText, {
        activeLedger: Array.isArray(snap?.factLedger) ? snap.factLedger : [],
        limit: 5,
    });
    return formatDormantRecallXml(recalled);
}

function getActiveClicheRadarXml(ctx = getContext(), cfg = getSettings()) {
    if (!cfg?.clicheRadarEnabled || !Array.isArray(ctx?.chat)) return '';
    const recentAssistant = ctx.chat
        .filter(m => m && !m.is_user && !m.is_system && String(m.mes || '').trim() && String(m.mes || '').trim() !== '...')
        .slice(-5)
        .map(m => String(m.mes || ''));
    const alerts = runClicheRadar(recentAssistant);
    return formatClicheRadarXml(alerts);
}

function sanitizeAutoAvoidanceExcerpt(raw = '', cfg = getSettings()) {
    const src = String(raw || '').trim();
    if (!src) return '';
    const prose = cleanMessageProse(src, {
        maxChars: 180,
        settings: cfg,
        includeTimePlace: false,
        stripUnclosed: true,
    });
    return String(prose || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
}

function sanitizeStoredAvoidanceSummary(summary = '') {
    const s = String(summary || '').trim();
    if (!s) return '';
    if (/<\/?(?:recorder_|tp\b|style\b|action_info\b|gametxt\b|mvu|updatevariable\b|chapter_blueprint\b|gm_director\b|char_info\b|item_info\b|task_info\b|tableedit\b|div\b|span\b)/i.test(s)
        || /（避开类似展开：“[^”]*<[^>]*$/.test(s)) {
        const cutIdx = s.indexOf('（避开类似展开：');
        return cutIdx >= 0 ? s.slice(0, cutIdx).trim() : '';
    }
    return s;
}

function getActiveAutoAvoidanceXml(ctx = getContext(), cfg = getSettings()) {
    if (!cfg?.autoSwipeAvoidanceEnabled || !ctx?.chatMetadata) return '';
    const store = ensureChatStore(ctx.chatMetadata);
    const curFloor = Array.isArray(ctx.chat) ? ctx.chat.length : 0;
    const active = (Array.isArray(store.autoAvoidance) ? store.autoAvoidance : [])
        .filter(item => item && item.summary && Number(item.expiresAtTurn || 0) >= curFloor)
        .map(item => ({ ...item, summary: sanitizeStoredAvoidanceSummary(item.summary) }))
        .filter(item => item.summary)
        .slice(-5);
    if (active.length === 0) return '';
    return [
        '<auto_swipe_avoidance>',
        '【近期滑卡/删楼自动避雷（8 轮自动衰减，避免重复踩中近期已否决的写法或走向）】',
        ...active.map((a, i) => `${i + 1}. ${a.summary}`),
        '</auto_swipe_avoidance>',
    ].join('\n');
}

function recordSwipeOrDeleteAvoidance(ctx = getContext(), cfg = getSettings(), reason = '', excerpt = '') {
    if (!cfg?.autoSwipeAvoidanceEnabled || !ctx?.chatMetadata) return;
    const store = ensureChatStore(ctx.chatMetadata);
    const curFloor = Array.isArray(ctx.chat) ? ctx.chat.length : 0;
    const cleanExcerpt = sanitizeAutoAvoidanceExcerpt(excerpt, cfg);
    const summary = cleanExcerpt ? `${reason}（避开类似展开：“${cleanExcerpt}…”）` : reason;
    if (!summary) return;
    const list = (Array.isArray(store.autoAvoidance) ? store.autoAvoidance : [])
        .filter(item => item && Number(item.expiresAtTurn || 0) >= curFloor && item.summary !== summary);
    list.push({
        id: `av_${Date.now().toString(36)}`,
        summary,
        floor: curFloor,
        expiresAtTurn: curFloor + 8,
        createdAt: Date.now(),
    });
    store.autoAvoidance = list.slice(-6);
    void saveChatMeta();
}

function getAllowedArcRequirements(cfg = getSettings()) {
    return cfg?.arcAllowSpecialMechanic
        ? [...DEFAULT_ALLOWED_ARC_REQUIREMENTS, 'special_mechanic']
        : [...DEFAULT_ALLOWED_ARC_REQUIREMENTS];
}

function computeVolumeProgressMetrics(ctx = getContext(), cfg = getSettings(), volumeState = null, bookTelemetry = null) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const totalChars = Number(bookTelemetry?.totalPureProseChars);
    const totalTurns = Number(bookTelemetry?.assistantChapters);
    const vNum = Number(volumeState?.volumeNumber) || 1;
    const lockFloor = Number.isInteger(volumeState?.lockedAtFloor) ? volumeState.lockedAtFloor : 0;
    if (vNum <= 1 && lockFloor <= 2 && Number.isFinite(totalChars) && Number.isFinite(totalTurns)) {
        return { volumeChars: Math.max(0, totalChars), volumeTurns: Math.max(0, totalTurns) };
    }
    const startIdx = vNum <= 1 ? 0 : Math.max(0, lockFloor);
    let volumeTurns = 0;
    let rawVolChars = 0;
    let rawAllChars = 0;
    for (let i = 0; i < chat.length; i++) {
        const m = chat[i];
        if (!m || m.is_user || m.is_system) continue;
        if (i === 0 && cfg?.skipFirstMessage !== false) continue;
        const len = cleanMessageProse(m.mes || '', {
            settings: cfg,
            includeTimePlace: false,
            stripUnclosed: true,
        }).replace(/\s+/g, '').length;
        if (len < 40) continue;
        rawAllChars += len;
        if (i >= startIdx) {
            volumeTurns++;
            rawVolChars += len;
        }
    }
    const scaledChars = (Number.isFinite(totalChars) && totalChars > 0 && rawAllChars > 0)
        ? Math.round(totalChars * (rawVolChars / rawAllChars))
        : rawVolChars;
    return { volumeChars: Math.max(0, scaledChars), volumeTurns };
}

function ensureOrAdvanceVolumeArc(ctx = getContext(), cfg = getSettings(), { parsedVolume = null, parsedBlueprint = null, forceReroll = false, styleFilter = '', bookTelemetry = null, baseVolumeState = null } = {}) {
    if (!ctx?.chatMetadata) return null;
    if (!cfg?.volumeArcAutoEnabled && !forceReroll) return null;
    const store = ensureChatStore(ctx.chatMetadata);
    const flavorWeights = getActiveFlavorProfile(ctx, cfg)?.weights || {};
    const allowedRequirements = getAllowedArcRequirements(cfg);
    const cur = (baseVolumeState && typeof baseVolumeState === 'object') ? baseVolumeState : store.volumeState;
    const curFloor = Array.isArray(ctx.chat) ? ctx.chat.length : 0;
    const scaleMeta = getStoryScaleMeta(cfg?.storyScale);
    const volProg = computeVolumeProgressMetrics(ctx, cfg, cur, bookTelemetry);
    const hasLockedArc = Boolean(cur?.arcSeed && (cur?.blueprintText || cur?.arcSeed?.id));
    const isPrematureAutoRotate = !forceReroll && hasLockedArc && volProg.volumeTurns < scaleMeta.minTurnsBeforeAutoAdvance;
    const sanitizeEarlyPhase = (rawPhase, fallbackPhase = '') => {
        const p = String(rawPhase || '').trim();
        if (isPrematureAutoRotate && /^(?:换卷|收尾|收束)$/.test(p)) {
            return (fallbackPhase && !/^(?:换卷|收尾|收束)$/.test(fallbackPhase)) ? fallbackPhase : '发酵';
        }
        return p;
    };

    // Apply Stage A's explicit lock / reject / blueprint localization response first.
    if (parsedBlueprint) {
        if (parsedBlueprint.explicitlyRejected && !isPrematureAutoRotate) {
            store.volumeState = {
                volumeNumber: parsedVolume?.volumeNumber || cur?.volumeNumber || 1,
                volumeTitle: parsedVolume?.volumeTitle || cur?.volumeTitle || '',
                phase: '起势',
                arcSeed: null,
                blueprintText: '',
                estimatedChars: 0,
                estimatedLabel: '',
                volumeGoal: '',
                pendingArcCandidates: [],
                adaptedCount: cur?.adaptedCount || 0,
                lockedAtFloor: curFloor,
            };
            void saveChatMeta();
            return store.volumeState;
        }
        if (parsedBlueprint.shouldAdvanceVolume && !isPrematureAutoRotate) {
            const oldId = cur?.arcSeed?.id;
            if (oldId) store.seedHistory.arcIds = [...store.seedHistory.arcIds.filter(id => id !== oldId), oldId].slice(-15);
            if (cur?.arcSeed?.style) store.seedHistory.arcStyles = [...(store.seedHistory.arcStyles || []), cur.arcSeed.style].slice(-6);
            const candidates = drawBlindSeedBatch({
                pool: 'arc',
                count: 5,
                flavorWeights,
                recentIds: store.seedHistory.arcIds,
                recentStyles: store.seedHistory.arcStyles || [],
                styleFilter,
                allowedRequirements,
            });
            store.volumeState = {
                volumeNumber: Math.max((cur?.volumeNumber || 1) + 1, parsedVolume?.volumeNumber || 1),
                volumeTitle: parsedVolume?.volumeTitle || '',
                phase: '起势',
                arcSeed: null,
                blueprintText: '',
                estimatedChars: 0,
                estimatedLabel: '',
                volumeGoal: '',
                pendingArcCandidates: candidates,
                adaptedCount: 0,
                lockedAtFloor: curFloor,
            };
            void saveChatMeta();
            return store.volumeState;
        }
        const hasPendingCandidates = Array.isArray(cur?.pendingArcCandidates) && cur.pendingArcCandidates.length > 0 && !cur?.arcSeed && !cur?.blueprintText;
        const hasCommitment = Boolean(parsedBlueprint.matchedSeed || parsedBlueprint.blueprintText);
        if (hasCommitment || (!hasPendingCandidates && (parsedBlueprint.estimatedChars || parsedBlueprint.volumeGoal || isPrematureAutoRotate))) {
            // When premature rotation is blocked (arc already locked and turns < minTurns),
            // do NOT let a next-volume title/blueprint/budget overwrite the current locked volume.
            const blockVolumeOverwrite = isPrematureAutoRotate && Boolean(parsedBlueprint.shouldAdvanceVolume || parsedVolume?.shouldAdvanceVolume || (parsedVolume?.volumeNumber && parsedVolume.volumeNumber > (cur?.volumeNumber || 1)));
            const nextSeed = (isPrematureAutoRotate && cur?.arcSeed) ? cur.arcSeed : (parsedBlueprint.matchedSeed || cur?.arcSeed || null);
            if (nextSeed?.id) {
                store.seedHistory.arcIds = [...store.seedHistory.arcIds.filter(id => id !== nextSeed.id), nextSeed.id].slice(-15);
                if (nextSeed.style) store.seedHistory.arcStyles = [...(store.seedHistory.arcStyles || []), nextSeed.style].slice(-6);
            }
            const nextBlueprintText = blockVolumeOverwrite ? (cur?.blueprintText || '') : (parsedBlueprint.blueprintText || cur?.blueprintText || '');
            const didAdapt = Boolean(!blockVolumeOverwrite && cur?.blueprintText && parsedBlueprint.blueprintText && parsedBlueprint.blueprintText !== cur.blueprintText);
            store.volumeState = {
                volumeNumber: isPrematureAutoRotate ? (cur?.volumeNumber || 1) : (parsedVolume?.volumeNumber || cur?.volumeNumber || 1),
                volumeTitle: blockVolumeOverwrite ? (cur?.volumeTitle || '') : (parsedVolume?.volumeTitle || cur?.volumeTitle || ''),
                phase: sanitizeEarlyPhase(parsedBlueprint.phase || parsedVolume?.phase || cur?.phase || '推进', cur?.phase || '') || '发酵',
                arcSeed: nextSeed,
                blueprintText: nextBlueprintText,
                estimatedChars: blockVolumeOverwrite ? (cur?.estimatedChars || 0) : (parsedBlueprint.estimatedChars || cur?.estimatedChars || 0),
                estimatedLabel: blockVolumeOverwrite ? (cur?.estimatedLabel || '') : (parsedBlueprint.estimatedLabel || cur?.estimatedLabel || ''),
                volumeGoal: blockVolumeOverwrite ? (cur?.volumeGoal || '') : (parsedBlueprint.volumeGoal || cur?.volumeGoal || ''),
                pendingArcCandidates: [],
                adaptedCount: (cur?.adaptedCount || 0) + (didAdapt ? 1 : 0),
                lockedAtFloor: cur?.lockedAtFloor ?? curFloor,
            };
            void saveChatMeta();
            return store.volumeState;
        }
        if (hasPendingCandidates && (parsedBlueprint.estimatedChars || parsedBlueprint.volumeGoal)) {
            // Preserve pending candidates on partial Stage A output instead of wiping and rerolling.
            store.volumeState = {
                ...cur,
                estimatedChars: parsedBlueprint.estimatedChars || cur?.estimatedChars || 0,
                estimatedLabel: parsedBlueprint.estimatedLabel || cur?.estimatedLabel || '',
                volumeGoal: parsedBlueprint.volumeGoal || cur?.volumeGoal || '',
            };
            void saveChatMeta();
            return store.volumeState;
        }
    }

    if (forceReroll || (parsedVolume?.shouldAdvanceVolume && !isPrematureAutoRotate) || (!cur?.arcSeed && !cur?.blueprintText && !(Array.isArray(cur?.pendingArcCandidates) && cur.pendingArcCandidates.length > 0))) {
        const nextNum = (parsedVolume?.shouldAdvanceVolume && !isPrematureAutoRotate)
            ? Math.max((cur?.volumeNumber || 1) + 1, parsedVolume.volumeNumber || 1)
            : (parsedVolume?.volumeNumber || cur?.volumeNumber || 1);
        const candidates = drawBlindSeedBatch({
            pool: 'arc',
            count: 5,
            flavorWeights,
            recentIds: store.seedHistory.arcIds,
            recentStyles: store.seedHistory.arcStyles || [],
            styleFilter,
            allowedRequirements,
        });
        store.volumeState = {
            volumeNumber: nextNum,
            volumeTitle: parsedVolume?.volumeTitle || (forceReroll ? '' : (cur?.volumeTitle || '')),
            phase: '起势',
            arcSeed: null,
            blueprintText: '',
            estimatedChars: 0,
            estimatedLabel: '',
            volumeGoal: '',
            pendingArcCandidates: candidates,
            adaptedCount: 0,
            lockedAtFloor: curFloor,
        };
        void saveChatMeta();
    } else if (parsedVolume) {
        const blockVolumeOverwrite = isPrematureAutoRotate && Boolean(parsedVolume.shouldAdvanceVolume || (parsedVolume.volumeNumber && parsedVolume.volumeNumber > (cur?.volumeNumber || 1)));
        store.volumeState = {
            ...cur,
            volumeNumber: isPrematureAutoRotate ? (cur?.volumeNumber || 1) : (parsedVolume.volumeNumber || cur.volumeNumber || 1),
            volumeTitle: blockVolumeOverwrite ? (cur?.volumeTitle || '') : (parsedVolume.volumeTitle || cur.volumeTitle || ''),
            phase: sanitizeEarlyPhase(parsedVolume.phase || cur.phase || '推进', cur?.phase || '') || '发酵',
        };
        void saveChatMeta();
        return store.volumeState;
    }
    return cur || store.volumeState;
}

function prepareBlindBeatBatchForStageB(ctx = getContext(), cfg = getSettings(), { userImpulse = '', recentProse = '', currentFloor = 0, cacheKey = '', forceReroll = false } = {}) {
    const seedMode = cfg?.blindBeatSeedMode === 'distant_bg' ? 'distant_bg' : 'character_micro';
    if (!ctx?.chatMetadata) return { candidates: [], xml: '', isManual: false, mutedReason: '', seedMode };
    const store = ensureChatStore(ctx.chatMetadata);
    const combatActive = hasActiveCombat(Array.isArray(ctx.chat) ? ctx.chat : [], currentFloor, cfg);
    if (cfg?.sceneBreathValveEnabled !== false) {
        const valve = evaluateSceneBreathValve({ recentProse, userImpulse, hasActiveCombatFlag: combatActive });
        if (valve.muted) {
            return { candidates: [], xml: '', isManual: false, mutedReason: valve.reason, seedMode };
        }
    }
    if (store.blindBeatPending && Array.isArray(store.blindBeatPending.candidates) && store.blindBeatPending.candidates.length > 0) {
        const pMode = store.blindBeatPending.seedMode || seedMode;
        return {
            candidates: store.blindBeatPending.candidates,
            xml: formatBlindBeatBatchXml(store.blindBeatPending.candidates, { isManual: true, seedMode: pMode }),
            isManual: true,
            mutedReason: '',
            seedMode: pMode,
        };
    }
    const mode = String(cfg?.blindBeatMode || 'off');
    if (mode === 'off') return { candidates: [], xml: '', isManual: false, mutedReason: '', seedMode };
    const batchSize = Number(cfg?.blindBeatBatchSize) === 10 ? 10 : 5;
    const allowCrisisGated = Boolean(cfg?.blindBeatAllowCrisis);
    const beatCache = store.seedHistory?.floorBeatCache;
    if (!forceReroll && cacheKey && beatCache && typeof beatCache === 'object') {
        const cached = beatCache[cacheKey];
        if (cached && cached.mode === mode && cached.batchSize === batchSize && cached.seedMode === seedMode && Boolean(cached.allowCrisisGated) === allowCrisisGated) {
            const cachedCandidates = Array.isArray(cached.candidates) ? cached.candidates : [];
            return {
                candidates: cachedCandidates,
                xml: cachedCandidates.length > 0 ? formatBlindBeatBatchXml(cachedCandidates, { isManual: false, seedMode }) : '',
                isManual: false,
                mutedReason: '',
                seedMode,
            };
        }
    }
    let triggered = false;
    if (mode === 'prob') {
        triggered = rollProbabilityHit(cfg?.blindBeatProb ?? 30);
    } else if (mode === 'every_n') {
        const interval = Math.max(1, Math.floor(Number(cfg?.blindBeatInterval) || 3));
        const lastFloor = Number(store.seedHistory?.lastBeatFloor ?? -1);
        triggered = lastFloor < 0 || (currentFloor - lastFloor) >= interval;
    }
    if (!triggered) {
        if (cacheKey && store.seedHistory) {
            if (!store.seedHistory.floorBeatCache || typeof store.seedHistory.floorBeatCache !== 'object') store.seedHistory.floorBeatCache = {};
            store.seedHistory.floorBeatCache[cacheKey] = { mode, batchSize, seedMode, allowCrisisGated, candidates: [] };
            const cKeys = Object.keys(store.seedHistory.floorBeatCache);
            if (cKeys.length > 12) {
                for (const oldK of cKeys.slice(0, cKeys.length - 12)) delete store.seedHistory.floorBeatCache[oldK];
            }
            void saveChatMeta();
        }
        return { candidates: [], xml: '', isManual: false, mutedReason: '', seedMode };
    }
    const customSeeds = parseCustomSeedBank(cfg?.customBeatSeedsText || '');
    const flavorWeights = getActiveFlavorProfile(ctx, cfg)?.weights || {};
    const floorKey = String(currentFloor);
    const sameFloorSeen = Array.isArray(store.seedHistory?.floorBeatIds?.[floorKey]) ? store.seedHistory.floorBeatIds[floorKey] : [];
    const candidates = drawBlindSeedBatch({
        pool: 'beat',
        count: batchSize,
        customSeeds,
        flavorWeights,
        recentIds: store.seedHistory?.beatIds || [],
        recentStyles: store.seedHistory?.beatStyles || [],
        excludeIds: sameFloorSeen,
        seedMode,
        allowCrisisGated,
    });
    if (candidates.length > 0 && store.seedHistory) {
        if (!store.seedHistory.floorBeatIds || typeof store.seedHistory.floorBeatIds !== 'object') store.seedHistory.floorBeatIds = {};
        store.seedHistory.floorBeatIds[floorKey] = [...new Set([...sameFloorSeen, ...candidates.map(c => c.id)])].slice(-20);
        const fKeys = Object.keys(store.seedHistory.floorBeatIds);
        if (fKeys.length > 8) {
            for (const oldK of fKeys.slice(0, fKeys.length - 8)) delete store.seedHistory.floorBeatIds[oldK];
        }
    }
    if (cacheKey && store.seedHistory) {
        if (!store.seedHistory.floorBeatCache || typeof store.seedHistory.floorBeatCache !== 'object') store.seedHistory.floorBeatCache = {};
        store.seedHistory.floorBeatCache[cacheKey] = { mode, batchSize, seedMode, allowCrisisGated, candidates };
        const cKeys = Object.keys(store.seedHistory.floorBeatCache);
        if (cKeys.length > 12) {
            for (const oldK of cKeys.slice(0, cKeys.length - 12)) delete store.seedHistory.floorBeatCache[oldK];
        }
        void saveChatMeta();
    }
    return {
        candidates,
        xml: formatBlindBeatBatchXml(candidates, { isManual: false, seedMode }),
        isManual: false,
        mutedReason: '',
        seedMode,
    };
}

function buildCardContextSnippet(ctx = getContext()) {
    const char = ctx?.characters?.[ctx?.characterId];
    if (!char) return '';
    const parts = [];
    if (char.name) parts.push(`角色/世界：${char.name}`);
    if (char.description) parts.push(String(char.description).slice(0, 1200));
    if (char.scenario) parts.push(`开局场景：${String(char.scenario).slice(0, 800)}`);
    return parts.join('\n');
}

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
    if (!readerInfo?.xml || !readerInfo.hasTurn) return null;
    const bundle = getEffectiveReaderNotes({ chatMetadata: ctx?.chatMetadata, settings: getSettings() });
    const turnItem = bundle.turn;
    if (!turnItem?.enabled || turnItem.scope !== 'turn') return null;
    const token = {
        source: turnItem.source,
        chatId: ctx?.chatId ?? null,
        updatedAt: turnItem.updatedAt,
        content: turnItem.content,
    };
    pendingTurnNoteToConsume = token;
    return token;
}

function consumeTurnNoteToken(token, ctx = getContext(), cfg = getSettings()) {
    if (!token) return false;
    if (token.source === 'chat' && (ctx?.chatId ?? null) !== token.chatId) return false;
    const cur = token.source === 'chat'
        ? getChatReaderNoteSlots(ctx?.chatMetadata).turn
        : normalizeReaderNote(cfg?.globalReaderNote);
    if (!cur.enabled || cur.scope !== 'turn') return false;
    if (cur.updatedAt !== token.updatedAt || cur.content !== token.content) return false;
    return Boolean(consumeTurnReaderNoteIfNeeded({ chatMetadata: ctx?.chatMetadata, settings: cfg, source: token.source })?.consumed);
}

function armPendingOneShotOverlays(ctx = getContext(), { sparkId = '', manualBeat = null } = {}) {
    const cleanSparkId = String(sparkId || '').trim();
    const hasManualBeat = Boolean(manualBeat && typeof manualBeat === 'object');
    if (!cleanSparkId && !hasManualBeat) return null;
    const token = {
        chatId: ctx?.chatId ?? null,
        sparkId: cleanSparkId,
        manualBeatCreatedAt: hasManualBeat && manualBeat.createdAt !== undefined && manualBeat.createdAt !== null
            ? manualBeat.createdAt
            : null,
        manualBeatRef: hasManualBeat ? manualBeat : null,
    };
    pendingOneShotOverlays = token;
    return token;
}

function consumePendingOneShotOverlays(token, ctx = getContext()) {
    if (!token || !ctx?.chatMetadata) return false;
    if ((ctx.chatId ?? null) !== token.chatId) return false;
    const st = ensureChatStore(ctx.chatMetadata);
    let changed = false;
    if (token.sparkId && st.pendingSpark && st.pendingSpark.id === token.sparkId) {
        st.pendingSpark = null;
        changed = true;
    }
    if (token.manualBeatRef && st.blindBeatPending) {
        const curBeat = st.blindBeatPending;
        const matches = token.manualBeatCreatedAt !== null
            ? curBeat.createdAt === token.manualBeatCreatedAt
            : curBeat === token.manualBeatRef;
        if (matches) {
            st.blindBeatPending = null;
            changed = true;
        }
    }
    return changed;
}

function isMobileOrbViewport() {
    if (typeof window === 'undefined') return false;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    // Match modal mobile shell width (<=820px); only treat short height as mobile when also narrow/coarse so tablet split-screen or soft keyboards don't flip layouts
    const isShortPhone = vh <= 480 && vw <= 920 && !(window.visualViewport && window.visualViewport.height < vh - 120);
    return vw <= 820 || isShortPhone;
}

function getSafeViewportBounds() {
    const winW = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
    const winH = typeof window !== 'undefined' ? (window.innerHeight || 720) : 720;
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const hasVV = Boolean(vv && Number.isFinite(vv.width) && vv.width > 0 && Number.isFinite(vv.height) && vv.height > 0);
    const vLeft = hasVV ? Math.max(0, Number(vv.offsetLeft) || 0) : 0;
    const vTop = hasVV ? Math.max(0, Number(vv.offsetTop) || 0) : 0;
    const vW = hasVV ? vv.width : winW;
    const vH = hasVV ? vv.height : winH;
    const keyboardOpen = hasVV && (winH - vv.height > 120);
    const margin = 8;
    return {
        minLeft: vLeft + margin,
        minTop: vTop + margin,
        maxRight: vLeft + vW - margin,
        maxBottom: vTop + vH - margin,
        keyboardOpen,
    };
}

let lastOrbMobile = null;

function isDockedPanel(el) {
    return el !== orbWrapEl && isMobileOrbViewport();
}

function clampFloatingEl(el) {
    if (!el || el.classList.contains('is-hidden') || isDockedPanel(el) || !el.style.left || el.style.left === 'auto') return;
    const rect = el.getBoundingClientRect();
    const w = rect.width || (el === orbWrapEl ? 48 : (el === stickyEl ? 320 : 360));
    const h = rect.height || (el === orbWrapEl ? 48 : 220);
    const vp = getSafeViewportBounds();
    const maxLeft = Math.max(vp.minLeft, vp.maxRight - w);
    const maxTop = Math.max(vp.minTop, vp.maxBottom - h);
    const curLeft = Number.isFinite(rect.left) ? rect.left : (parseFloat(el.style.left) || vp.minLeft);
    const curTop = Number.isFinite(rect.top) ? rect.top : (parseFloat(el.style.top) || vp.minTop);
    el.style.left = `${Math.max(vp.minLeft, Math.min(maxLeft, curLeft))}px`;
    el.style.top = `${Math.max(vp.minTop, Math.min(maxTop, curTop))}px`;
}

function applyOrbSavedPos(el, cfg) {
    if (!el) return;
    const mobile = isMobileOrbViewport();
    lastOrbMobile = mobile;
    const pos = mobile ? cfg?.orbPosMobile : cfg?.orbPos;
    if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) {
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.left = `${pos.left}px`;
        el.style.top = `${pos.top}px`;
        clampFloatingEl(el);
    } else {
        el.style.left = '';
        el.style.top = '';
        el.style.right = '';
        el.style.bottom = '';
    }
}

function bringFloatingWinToFront(el) {
    if (!el) return;
    if (el === stickyEl) {
        if (stickyEl) stickyEl.style.zIndex = '98501';
        if (logWinEl) logWinEl.style.zIndex = '98500';
    } else if (el === logWinEl) {
        if (logWinEl) logWinEl.style.zIndex = '98501';
        if (stickyEl) stickyEl.style.zIndex = '98500';
    }
}

function syncOpenPopoverLayer() {
    if (typeof document === 'undefined' || !document.body) return;
    const stylePop = modalRootEl?.querySelector('#st-gmdp-style-popover');
    const topMorePop = modalRootEl?.querySelector('#st-gmdp-top-more-pop');
    const anyOpen = Boolean(
        modalOpen && (
            (stylePop && !stylePop.classList.contains('is-hidden')) ||
            (topMorePop && !topMorePop.classList.contains('is-hidden'))
        ),
    );
    document.body.classList.toggle('st-gmdp-popover-open', anyOpen);
}

function clampFloatingElementsOnResize() {
    const vp = getSafeViewportBounds();
    const mobile = isMobileOrbViewport();
    // Avoid flipping orb layout mode or overwriting saved anchor while soft keyboard is open
    if (!vp.keyboardOpen && orbWrapEl && lastOrbMobile !== null && lastOrbMobile !== mobile) {
        applyOrbSavedPos(orbWrapEl, getSettings());
    } else {
        clampFloatingEl(orbWrapEl);
    }
    clampFloatingEl(stickyEl);
    clampFloatingEl(logWinEl);
    if (typeof window !== 'undefined' && window.innerWidth > 820 && window.innerHeight > 480) {
        const moreSheet = modalRootEl?.querySelector('#st-gmdp-more-sheet');
        if (moreSheet && !moreSheet.classList.contains('is-hidden')) {
            closeMobilePopovers();
        }
    }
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
    const effNoteBundle = getEffectiveReaderNotes({ chatMetadata: ctx?.chatMetadata, settings: cfg });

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
            ignorePanelAndSkillMarkup: cfg.ignorePanelAndSkillMarkup !== false,
            stopBlueprintAtFormalCombat: cfg.stopBlueprintAtFormalCombat === true,
            diceCheckCompat: cfg.diceCheckCompat === true,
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
            effectiveEnabled: effNoteBundle.items.length > 0,
            effectiveSource: effNoteBundle.source || 'none',
            effectiveScope: effNoteBundle.hasTurn && effNoteBundle.hasPersistent
                ? 'both'
                : (effNoteBundle.hasTurn ? 'turn' : (effNoteBundle.hasPersistent ? 'persistent' : 'none')),
            effectiveWeight: effNoteBundle.anyHighWeight ? 'high' : 'low',
            hasTurn: effNoteBundle.hasTurn,
            hasPersistent: effNoteBundle.hasPersistent,
            contentChars: effNoteBundle.totalChars,
            toStageA: Boolean(cfg.readerNoteToStageA),
            toStageB: Boolean(cfg.readerNoteToStageB),
            toMain: Boolean(cfg.readerNoteToMain),
        },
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
let instantShiftInFlight = false;
const runtimeLog = createRuntimeLogStore({ maxEntries: 60 });

function deepClone(value) {
    if (value === undefined) return undefined;
    if (typeof structuredClone === 'function') {
        try { return structuredClone(value); } catch { /* fall through */ }
    }
    return JSON.parse(JSON.stringify(value));
}

function getSettings() {
    const ctx = getContext();
    if (!ctx) {
        const copy = deepClone(DEFAULT_SETTINGS);
        ensurePromptPresetState(copy);
        return copy;
    }
    if (!ctx.extensionSettings[SETTINGS_KEY] || typeof ctx.extensionSettings[SETTINGS_KEY] !== 'object') {
        ctx.extensionSettings[SETTINGS_KEY] = deepClone(DEFAULT_SETTINGS);
    }
    const cfg = ctx.extensionSettings[SETTINGS_KEY];
    edition.migrate?.(cfg);
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
        if (cfg[k] === undefined) cfg[k] = deepClone(v);
    }
    cfg.directorUpdateInterval = normalizeDirectorUpdateInterval(cfg.directorUpdateInterval);
    cfg.telemetryMoneyRegex = normalizeTelemetryMoneyRegex(cfg.telemetryMoneyRegex);
    cfg.responseFormat = ['xml', 'json', 'json_object'].includes(cfg.responseFormat) ? cfg.responseFormat : 'xml';
    if (cfg.blindBeatSeedMode !== 'character_micro') cfg.blindBeatSeedMode = 'character_micro';
    if (!Array.isArray(cfg.apiProfiles) || cfg.apiProfiles.length === 0) {
        cfg.apiProfiles = [createDefaultApiProfile()];
        cfg.activeProfileId = cfg.apiProfiles[0].id;
    }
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
        blueprintIdealMaxChars: Number(cfg.blueprintIdealMaxChars) || 1400,
        blueprintHardMaxChars: Math.max(0, Number(cfg.blueprintHardMaxChars) || 0),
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
    if (target === 'stageA' && cfg.readerNoteToStageA === false) return { xml: '', source: 'none', scope: 'turn', hasTurn: false, hasPersistent: false, weight: 'low' };
    if (target === 'stageB' && cfg.readerNoteToStageB === false) return { xml: '', source: 'none', scope: 'turn', hasTurn: false, hasPersistent: false, weight: 'low' };
    if (target === 'main' && cfg.readerNoteToMain !== true) return { xml: '', source: 'none', scope: 'turn', hasTurn: false, hasPersistent: false, weight: 'low' };

    const bundle = getEffectiveReaderNotes({ chatMetadata: ctx?.chatMetadata, settings: cfg });
    if (bundle.items.length === 0) return { xml: '', source: 'none', scope: 'turn', hasTurn: false, hasPersistent: false, weight: 'low' };
    const preset = getActivePromptPreset(cfg);
    return {
        xml: formatReaderFeedbackBlocks(bundle, {
            wrapperHeader: preset?.wrappers?.readerNoteHeader || '',
            editorWrapperHeader: preset?.wrappers?.editorNoteHeader || '',
        }),
        source: bundle.source,
        scope: bundle.hasTurn ? 'turn' : 'persistent',
        hasTurn: bundle.hasTurn,
        hasPersistent: bundle.hasPersistent,
        weight: bundle.anyHighWeight ? 'high' : 'low',
    };
}

function getActiveOneShotCritique(ctx, { targetFloor = null } = {}) {
    if (!oneShotFloorCritique) return null;
    if (Date.now() - Number(oneShotFloorCritique.createdAt || 0) > ONE_SHOT_CRITIQUE_TTL_MS) {
        oneShotFloorCritique = null;
        return null;
    }
    if ((ctx?.chatId ?? null) !== oneShotFloorCritique.chatId) {
        oneShotFloorCritique = null;
        return null;
    }
    if (Number.isInteger(targetFloor) && targetFloor !== oneShotFloorCritique.floorIndex) {
        return null;
    }
    return oneShotFloorCritique;
}

function resolveLatestAuditSnapshot(ctx) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    if (!ctx?.chatMetadata || chat.length === 0) return null;
    const floorIndex = chat.length - 1;
    const msg = chat[floorIndex];
    if (!msg || msg.is_user || msg.is_system) return null;
    const swipeId = normalizeSwipeId(msg);
    const exact = getSnapshotAt(ctx.chatMetadata, floorIndex, swipeId);
    if (!exact?.directorText || exact.source === 'genesis') return null;
    return { floorIndex, swipeId, snapshot: exact };
}

function triggerRewriteByCurrentFloorAudit() {
    const ctx = getContext();
    const cfg = getSettings();
    if (!ctx) return false;
    if (!cfg.enabled) {
        showTopToast('error', '总开关已关闭', '请先开启「总开关」再使用按本楼痛点重写正文。', { autoHideMs: 3600 });
        return false;
    }
    if (document.querySelector('.last_mes .edit_textarea')) {
        showTopToast('error', '正在编辑消息', '请先完成或取消当前消息编辑再重写。', { autoHideMs: 3200 });
        return false;
    }
    const stopBtn = document.getElementById('mes_stop');
    if (stopBtn && stopBtn.style.display !== 'none' && stopBtn.offsetParent !== null) {
        showTopToast('error', '正在生成中', '请等待当前生成结束或先停止后再重写。', { autoHideMs: 3200 });
        return false;
    }
    const target = resolveLatestAuditSnapshot(ctx);
    if (!target) {
        showTopToast('error', '暂无本楼评分', '请先确保最新一条消息是 AI 回复且已有本楼 Stage A 评分。', { autoHideMs: 3600 });
        return false;
    }
    const critiqueXml = extractCurrentFloorRewriteCritique(target.snapshot);
    if (!critiqueXml) {
        showTopToast('error', '无法提取本楼缺陷', '当前快照缺少可用的审校文本。', { autoHideMs: 3200 });
        return false;
    }
    const targetMsg = ctx.chat?.[target.floorIndex];
    if (!targetMsg || targetMsg.is_user || targetMsg.is_system) {
        showTopToast('error', '无法重写此楼', '目标楼层不是可重生成的 AI 回复。', { autoHideMs: 3600 });
        return false;
    }
    const isUnswipeable = targetMsg.extra?.swipeable === false
        || Boolean(targetMsg.extra?.isSmallSys)
        || targetMsg.extra?.overswipe_behavior === 'none';
    const mesDom = document.querySelector(`#chat .mes[mesid="${target.floorIndex}"]`);
    const canUseSwipeApi = !isUnswipeable && Boolean(mesDom) && typeof ctx.swipe?.to === 'function';
    const swipeBtn = document.querySelector('#chat .mes:last-of-type .swipe_right, .last_mes .swipe_right');
    const swipesCheckbox = document.getElementById('swipes-checkbox');
    const canUseSwipeBtn = !isUnswipeable
        && (!swipesCheckbox || swipesCheckbox.checked !== false)
        && Boolean(swipeBtn && !swipeBtn.classList.contains('disabled') && typeof swipeBtn.click === 'function');
    const regenBtn = document.getElementById('option_regenerate');
    const canUseRegenBtn = Boolean(regenBtn && typeof regenBtn.click === 'function');
    if (!canUseSwipeApi && !canUseSwipeBtn && !canUseRegenBtn) {
        showTopToast('error', '无法触发重写', '未找到可用的酒馆滑卡接口或重新生成按钮。', { autoHideMs: 4200 });
        return false;
    }
    const armedCritique = {
        chatId: ctx.chatId ?? null,
        floorIndex: target.floorIndex,
        swipeId: target.swipeId,
        xml: critiqueXml,
        forceStageBReroll: true,
        createdAt: Date.now(),
    };
    oneShotFloorCritique = armedCritique;
    const scoreText = target.snapshot.appealScore !== null && target.snapshot.appealScore !== undefined
        ? `${target.snapshot.appealScore}/10`
        : '未评';
    if (canUseSwipeApi) {
        const nextSwipeId = Math.max(1, Array.isArray(targetMsg.swipes) ? targetMsg.swipes.length : 1);
        showTopToast('running', `按本楼痛点重写正文 · #${target.floorIndex}楼`, `原版 ${scoreText} · 正在新开 Swipe 重写正文（保留旧版对比）`, { autoHideMs: 4000 });
        applyExtensionPrompt(target.floorIndex, 'swipe');
        if (modalOpen && typeof closeModal === 'function') closeModal();
        try {
            Promise.resolve(ctx.swipe.to(null, 'right', {
                source: 'swipe_picker',
                forceMesId: target.floorIndex,
                forceSwipeId: nextSwipeId,
                forceDuration: 0,
            })).catch(err => {
                if (oneShotFloorCritique === armedCritique) oneShotFloorCritique = null;
                showTopToast('error', '触发痛点重写失败', String(err?.message || err || '未知错误').slice(0, 80), { autoHideMs: 4500 });
            });
        } catch (err) {
            if (oneShotFloorCritique === armedCritique) oneShotFloorCritique = null;
            showTopToast('error', '触发痛点重写失败', String(err?.message || err || '未知错误').slice(0, 80), { autoHideMs: 4500 });
            return false;
        }
        return true;
    }
    if (canUseSwipeBtn) {
        showTopToast('running', `按本楼痛点重写正文 · #${target.floorIndex}楼`, `原版 ${scoreText} · 正在新开 Swipe 重写正文（保留旧版对比）`, { autoHideMs: 4000 });
        applyExtensionPrompt(target.floorIndex, 'swipe');
        if (modalOpen && typeof closeModal === 'function') closeModal();
        swipeBtn.click();
        return true;
    }
    showTopToast('running', `按本楼痛点重写正文 · #${target.floorIndex}楼`, `原版 ${scoreText} · 当前未启用滑卡，改为直接重生成本楼`, { autoHideMs: 4000 });
    applyExtensionPrompt(target.floorIndex, 'regenerate');
    if (modalOpen && typeof closeModal === 'function') closeModal();
    regenBtn.click();
    return true;
}

function buildLiveSlotPayload(beforeFloorIndex = null, genType = '') {
    const ctx = getContext();
    const cfg = getSettings();
    if (!ctx || !cfg.enabled) {
        return { snap: null, blueprint: null, bookTelemetry: null, consecutiveLowCount: 0, combined: '' };
    }
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const t = String(genType || '').toLowerCase();
    beforeFloorIndex ??= edition.activeFloor?.(cfg);
    const effectiveBefore = Number.isInteger(beforeFloorIndex)
        ? beforeFloorIndex
        : ((t === 'swipe' || t === 'regenerate') && chat.length > 0 && !chat[chat.length - 1]?.is_user ? chat.length - 1 : null);
    const activeOneShot = (!t || t === 'swipe' || t === 'regenerate')
        ? getActiveOneShotCritique(ctx, { targetFloor: effectiveBefore })
        : null;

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
        physicalAntiSpoiler: cfg.physicalAntiSpoiler === true,
        stripWhiteBear: cfg.stripWhiteBear !== false,
        flavorProfileXml: getActiveFlavorXml(ctx, cfg),
        factLedgerXml: getActiveFactLedgerXml(ctx, snap, { target: 'main', currentFloor: effectiveBefore ?? chat.length, cfg }),
        rewriteCritiqueXml: activeOneShot?.xml || '',
        eroticSpecializationEnabled: cfg.eroticSpecializationEnabled === true,
        stopBlueprintAtFormalCombat: cfg.stopBlueprintAtFormalCombat === true,
        diceCheckCompat: cfg.diceCheckCompat === true,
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

function showTopToast(phase, title, sub = '', { autoHideMs = 0, actionLabel = '', onAction = null, force = false } = {}) {
    if (typeof document === 'undefined') return;
    if (!force && phase !== 'error' && getSettings().showTopToast === false) return;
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

function markRunningPipelineStagesStopped(reason = '已中断', { includeStageA = true, includeStageB = true } = {}) {
    const ctx = getContext();
    const runs = ctx?.chatMetadata?.[SETTINGS_KEY]?.pipelineStatus;
    if (!runs || typeof runs !== 'object') return;
    if (includeStageA && runs.stageA?.status === 'running') {
        setPipelineStageStatus('stageA', 'skipped', runs.stageA, `${reason}，旧笔记仍保留。`);
    }
    if (includeStageB && runs.stageB?.status === 'running') {
        setPipelineStageStatus('stageB', 'skipped', runs.stageB, `${reason}，旧细纲仍保留。`);
    }
}

function evaluateCurrentTurnPipeline(ctx = getContext(), cfg = getSettings()) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const root = ctx?.chatMetadata?.[SETTINGS_KEY] || {};
    const runs = root.pipelineStatus || {};
    const latestAssistant = findLatestAssistantFloor(chat);
    const latestMsg = latestAssistant >= 0 ? chat[latestAssistant] : null;
    let latestUser = null;
    for (let index = chat.length - 1; index >= 0; index--) {
        const message = chat[index];
        if (!message || message.is_system || !message.is_user) continue;
        const rawText = String(message.mes ?? '').trim();
        if (rawText) latestUser = { floorIndex: index, rawText, fingerprint: computeMessageFingerprint(rawText) };
        break;
    }
    const aLive = Boolean(runningAbort && !runningAbort.signal?.aborted);
    const bLive = Boolean(architectAbort && !architectAbort.signal?.aborted && !architectInGenesis);
    const latestProseRaw = latestMsg ? String(latestMsg.mes ?? '').trim() : '';
    const proseInProgress = Boolean(
        mainGenerationActive
        || isAutoRewriteActive()
        || autoDirectorPending
        || autoDirectorTimer !== null
        || Boolean(autoDirectorPromise)
        || (latestAssistant >= 0 && (!latestProseRaw || latestProseRaw === '...')),
    );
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
    const describe = (kind, record, matches, artifact, floorIndex, isLive) => {
        if (matches && record.status === 'running') {
            if (isLive) return { label: '生成中', icon: '…', tone: 'running', detail: record.detail || '正在处理本轮内容。' };
            return {
                label: '中断未完成',
                icon: '!',
                tone: 'failed',
                detail: record.detail ? `${record.detail}（运行已中断或页面刷新，未能完成）` : '上一次生成已中断，未完成；面板里仍可能保留旧内容。',
            };
        }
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
    const isEmptyOrNoChat = !ctx?.chatId || chat.length === 0 || latestAssistant < 0 || !latestUser;
    const isGreetingOnly = cfg.skipFirstMessage !== false && latestAssistant === 0;
    const a = aLive
        ? { label: '生成中', icon: '…', tone: 'running', detail: runtimeState.statusText || '正在生成当前楼的总编笔记。' }
        : (isEmptyOrNoChat || isGreetingOnly)
            ? {
                label: isGreetingOnly ? '开场白已跳过' : '等待首轮正文',
                icon: '·',
                tone: 'idle',
                detail: isGreetingOnly
                    ? '已开启「跳过首楼开场白」，等首轮正式正文生成后再同步总编笔记。'
                    : '尚未开始正式对话，暂不提示同步状态。',
            }
            : aMatches && ['running', 'failed', 'skipped'].includes(aRun.status)
                ? (proseInProgress && aRun.status === 'failed'
                    ? { label: '正文生成中，完成后重试', icon: '·', tone: 'idle', detail: '当前楼正文尚未收尾，暂不提示总编笔记失败。' }
                    : describe('总编笔记', aRun, true, snapshot, latestAssistant, aLive))
                : snapshot
                    ? describe('总编笔记', aRun, aMatches, snapshot, latestAssistant, aLive)
                    : !directorDue
                        ? {
                            label: `按间隔沿用${priorSnapshot ? ` · #${priorSnapshot.floorIndex}楼` : '旧笔记'}`,
                            icon: '↻',
                            tone: 'idle',
                            detail: `尚未达到每 ${normalizeDirectorUpdateInterval(cfg.directorUpdateInterval)} 个定稿回合更新一次的间隔，沿用最近一份总编笔记属于正常状态。`,
                        }
                        : !cfg.enabled || !cfg.autoRunAfterTurn
                            ? { label: '到期，等待自动更新开启或手动重推', icon: '·', tone: 'idle', detail: '本轮已达到更新间隔；自动更新未开启时不会报警。' }
                            : proseInProgress
                                ? { label: '正文生成中，完成后自动同步', icon: '·', tone: 'idle', detail: '当前楼正文尚未收尾或正在排队自动同步，完成后会自动生成总编笔记。' }
                                : aMatches
                                    ? describe('总编笔记', aRun, aMatches, null, latestAssistant, aLive)
                                    : {
                                        label: '到期未同步',
                                        icon: '!',
                                        tone: 'failed',
                                        detail: '本轮已达到总编笔记更新间隔，但没有找到本轮保存记录；可能自动更新尚未完成或请求失败。',
                                    };
    const b = bLive
        ? { label: '生成中', icon: '…', tone: 'running', detail: architectRuntime.statusText || '正在精排本轮单章细纲。' }
        : isEmptyOrNoChat
            ? { label: cfg.chapterArchitectEnabled ? '等待本轮生成' : '功能未启用', icon: '·', tone: 'idle', detail: '尚未开始正式对话，暂不提示细纲状态。' }
            : bMatches && ['running', 'failed', 'skipped'].includes(bRun.status)
                ? (proseInProgress && bRun.status !== 'running'
                    ? { label: '正文生成中', icon: '·', tone: 'idle', detail: '当前楼正文尚未收尾，暂不提示细纲状态。' }
                    : describe('单章细纲', bRun, true, blueprint, latestUser?.floorIndex, bLive))
                : blueprint
                    ? describe('单章细纲', bRun, bMatches, blueprint, latestUser?.floorIndex, bLive)
                    : {
                        label: cfg.chapterArchitectEnabled ? (proseInProgress ? '正文生成中' : '等待本轮生成') : '功能未启用',
                        icon: '·',
                        tone: 'idle',
                        detail: cfg.chapterArchitectEnabled
                            ? '未记录本轮细纲执行失败（可能为旧楼层、战斗/场外旁路或尚未触发），不作报错处理。'
                            : '细纲功能未启用。',
                    };
    const issueCount = Number(a.tone === 'failed') + Number(b.tone === 'failed');
    return { a, b, hasIssue: issueCount > 0, issueCount, proseInProgress, latestAssistant, latestUser, snapshot, blueprint, aLive, bLive };
}

function renderPipelineStatus(precomputedPipeline = null) {
    if (!stickyEl) return;
    const ctx = getContext();
    const cfg = getSettings();
    const { a, b, hasIssue, issueCount } = precomputedPipeline || evaluateCurrentTurnPipeline(ctx, cfg);
    for (const [id, name, state] of [
        ['st-gmdp-pipeline-a', '总编笔记', a],
        ['st-gmdp-pipeline-b', '本轮细纲', b],
    ]) {
        const el = stickyEl.querySelector(`#${id}`);
        if (!el) continue;
        el.className = `st-gmdp-pipeline-state is-${state.tone}`;
        el.innerHTML = `<span class="st-gmdp-pipeline-mark" aria-hidden="true">${state.icon}</span><span><strong>${name}</strong><small>${escapeHtml(state.label)}</small></span>`;
        el.title = state.detail;
    }
    const detail = stickyEl.querySelector('#st-gmdp-pipeline-detail');
    if (detail) {
        detail.textContent = `${hasIssue ? '有内容未同步。' : '本轮状态：'}总编笔记：${a.label}。${a.detail} 单章细纲：${b.label}。${b.detail}`;
        detail.classList.toggle('is-warning', hasIssue);
    }
    const summary = stickyEl.querySelector('#st-gmdp-pipeline-summary');
    if (summary) summary.innerHTML = `${issueCount ? `<b class="st-gmdp-pipeline-alert">${'!'.repeat(issueCount)}</b>` : ''}<span>本轮生成状态</span><i class="fa-solid fa-chevron-down"></i>`;
    stickyEl.querySelector('#st-gmdp-pipeline')?.classList.toggle('has-issue', hasIssue);
}

function abortChapterArchitect() {
    architectInGenesis = false;
    if (architectAbort) {
        architectAbort.abort();
        architectAbort = null;
        if (architectRuntime.phase === 'running' || architectRuntime.phase === 'retry') {
            architectRuntime = {
                ...architectRuntime,
                phase: 'skipped',
                statusText: '已中断',
                lastBypassReason: 'aborted',
                streamProgress: '',
            };
            renderOverviewAndOrb();
        }
        return true;
    }
    return false;
}

function clearQueuedAutoDirector() {
    autoDirectorPending = false;
    autoDirectorWakeRequested = false;
    if (autoDirectorTimer) {
        clearTimeout(autoDirectorTimer);
        autoDirectorTimer = null;
    }
}

function cancelDirectorWork({ includeStageA = true } = {}) {
    if (includeStageA) clearQueuedAutoDirector();
    if (includeStageA && runningAbort) {
        runningAbort.abort();
        runningAbort = null;
        markRunningPipelineStagesStopped('已取消', { includeStageA: true, includeStageB: false });
        runtimeState = { ...initialRuntime };
        hideTopToast();
    }
    if (abortChapterArchitect()) {
        markRunningPipelineStagesStopped('已取消', { includeStageA: false, includeStageB: true });
        architectRuntime = { ...initialArchitect };
        hideTopToast();
    }
    approvedBlueprint = null;
    architectHandledCycleSeq = generationCycleSeq;
    if (includeStageA) {
        pendingTurnNoteToConsume = null;
        pendingOneShotOverlays = null;
    }
}

function stopActiveDirectorRuns(reasonText = '已手动停止') {
    clearQueuedAutoDirector();
    let stoppedAny = false;
    if (runningAbort) {
        runningAbort.abort();
        runningAbort = null;
        markRunningPipelineStagesStopped(reasonText, { includeStageA: true, includeStageB: false });
        runtimeState = { ...initialRuntime, phase: 'idle', statusText: reasonText };
        runtimeLog.add({ stage: 'A', level: 'warn', event: 'cancel', summary: `Stage A ${reasonText}` });
        stoppedAny = true;
    }
    if (abortChapterArchitect()) {
        markRunningPipelineStagesStopped(reasonText, { includeStageA: false, includeStageB: true });
        architectRuntime = { ...initialArchitect, phase: 'skipped', statusText: reasonText };
        runtimeLog.add({ stage: 'B', level: 'warn', event: 'skip', summary: `Stage B ${reasonText}` });
        stoppedAny = true;
    }
    if (!stoppedAny) markRunningPipelineStagesStopped(reasonText);
    approvedBlueprint = null;
    architectHandledCycleSeq = generationCycleSeq;
    pendingTurnNoteToConsume = null;
    pendingOneShotOverlays = null;
    hideTopToast();
    renderOverviewAndOrb();
    return stoppedAny;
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

    if (shouldAutoGenesisOnFirstTurn(ctx, cfg)
        && (cycleAtStart === 0 || autoGenesisHandledCycleSeq !== cycleAtStart)) {
        if (cycleAtStart > 0) autoGenesisHandledCycleSeq = cycleAtStart;
        architectInGenesis = true;
        showTopToast('running', '首楼预排大纲中…', '完成后自动继续排细纲（点右侧跳过）', {
            actionLabel: '跳过',
            onAction: skipAction,
        });
        try {
            await runDirector({ mode: 'genesis', floorIndex: 0, abortSignal: ctrl.signal, toastTitle: '首楼预排大纲中…', onSkip: skipAction });
        } catch (err) {
            runtimeLog.add({
                stage: 'A', level: 'warn', event: 'genesis_fallback',
                summary: `首楼预排大纲跳过：${String(err?.message || err).slice(0, 120)}`,
            });
        } finally {
            architectInGenesis = false;
        }
        if (!isCurrent()) {
            return { status: 'aborted', reason: 'aborted_during_genesis', blueprint: null };
        }
    }
    const freshCtxB = getContext() || ctx;
    const isRerollB = requestedType === 'regenerate' || requestedType === 'swipe';
    const rawChatB = Array.isArray(freshCtxB?.chat) ? freshCtxB.chat : [];
    const beforeFloorB = (isRerollB && rawChatB.length > 0 && !rawChatB[rawChatB.length - 1]?.is_user)
        ? rawChatB.length - 1
        : rawChatB.length;
    const liveChatB = beforeFloorB < rawChatB.length ? rawChatB.slice(0, beforeFloorB) : rawChatB;
    const ctxForOverlaysB = liveChatB === rawChatB ? freshCtxB : { ...freshCtxB, chat: liveChatB };
    const targetFloorForB = (isRerollB && rawChatB.length > 0 && !rawChatB[rawChatB.length - 1]?.is_user)
        ? rawChatB.length - 1
        : null;
    const oneShotForB = isRerollB ? getActiveOneShotCritique(freshCtxB, { targetFloor: targetFloorForB }) : null;

    let statusUserTurn = findTurnUserMessageBefore(liveChatB, liveChatB.length, {
        applyStRegex: cfg.applyStRegex !== false,
        settings: cfg,
    });
    if (!statusUserTurn) {
        const lastAssistant = findLatestAssistantFloor(liveChatB);
        if (lastAssistant >= 0) statusUserTurn = findTurnUserMessageBefore(liveChatB, lastAssistant, {
            applyStRegex: cfg.applyStRegex !== false,
            settings: cfg,
        });
    }

    const readerB = buildReaderNoteXmlForTarget('stageB');
    const bRecentSnaps = ctxForOverlaysB?.chatMetadata
        ? resolveRecentTimelineSnapshots({ chat: liveChatB, chatMetadata: ctxForOverlaysB.chatMetadata, beforeFloorIndex: beforeFloorB, limit: 4 })
        : [];
    const bSnap = bRecentSnaps[0] || null;
    const bBook = computeCumulativeBookTelemetry(liveChatB, {
        skipFirstMessage: cfg.skipFirstMessage !== false,
        settings: cfg,
        applyStRegex: cfg.applyStRegex !== false,
    });
    const bIsOpening = Number(bBook?.totalPureProseChars || 0) < Number(cfg?.openingPhaseMaxChars ?? DEFAULT_OPENING_PHASE_CHARS);
    const startSparkId = ctxForOverlaysB?.chatMetadata ? (ensureChatStore(ctxForOverlaysB.chatMetadata).pendingSpark?.id || '') : '';
    const latestUserTurnB = findTurnUserMessageBefore(liveChatB, liveChatB.length, { applyStRegex: false, settings: cfg });
    const latestUserImpulseB = String(latestUserTurnB?.rawText || '');
    const beatCacheKeyB = latestUserTurnB ? `${latestUserTurnB.floorIndex}::${latestUserTurnB.fingerprint}` : '';
    const latestAssistantProseB = String([...liveChatB].reverse().find(m => m && !m.is_user && !m.is_system)?.mes || '');
    const activeVolStateB = cfg?.volumeArcAutoEnabled ? ensureOrAdvanceVolumeArc(ctxForOverlaysB, cfg, { bookTelemetry: bBook }) : null;
    const bVolProg = activeVolStateB ? computeVolumeProgressMetrics(ctxForOverlaysB, cfg, activeVolStateB, bBook) : { volumeChars: null, volumeTurns: null };
    const blindBeatBatch = prepareBlindBeatBatchForStageB(ctxForOverlaysB, cfg, {
        userImpulse: latestUserImpulseB,
        recentProse: latestAssistantProseB,
        currentFloor: liveChatB.length,
        cacheKey: beatCacheKeyB,
        forceReroll: Boolean(oneShotForB?.forceStageBReroll),
    });
    if (blindBeatBatch.mutedReason) {
        runtimeLog.add({ stage: 'B', level: 'info', event: 'breath_valve', summary: blindBeatBatch.mutedReason });
    }
    const [latestAssistantMsgB, prevAssistantMsgB] = (() => {
        let latest = null;
        for (let i = liveChatB.length - 1; i >= 0; i--) {
            const m = liveChatB[i];
            if (!m || m.is_user || m.is_system) continue;
            if (!latest) { latest = m; continue; }
            return [latest, m];
        }
        return [latest, null];
    })();
    const prevAssistantProseB = String(prevAssistantMsgB?.mes || '');
    const elapsedB = estimateElapsedMinutes({
        prevText: prevAssistantProseB,
        currentText: latestAssistantProseB,
        userInput: latestUserImpulseB,
        prevStatData: cfg?.includeMvu !== false ? getMsgStatData(prevAssistantMsgB) : null,
        currentStatData: cfg?.includeMvu !== false ? getMsgStatData(latestAssistantMsgB) : null,
    });
    const bDreamFrozen = classifyFloorNarrativeKind([...liveChatB].reverse().find(m => m && !m.is_user && !m.is_system), { enabled: cfg?.filterSidestoryFloors !== false }).freezeState;
    const bIsMultiDayJump = detectMultiDayJump({
        elapsedMinutes: elapsedB,
        recentProse: latestAssistantProseB,
        userInput: latestUserImpulseB,
    });
    const bSpaceTimeDiag = buildWorldDiagnostics([], {
        recentProse: latestAssistantProseB,
        userImpulse: latestUserImpulseB,
        elapsedMinutes: elapsedB,
        isMultiDayJump: bIsMultiDayJump,
        dreamFrozen: bDreamFrozen,
    });
    const bStore = ctxForOverlaysB?.chatMetadata ? ensureChatStore(ctxForOverlaysB.chatMetadata) : null;
    const bThread = bStore?.trackedThread?.status === 'active' ? bStore.trackedThread : null;
    let completionToken = '';
    if (bThread && (Number(bThread.turnsElapsed) || 0) >= Math.max(1, (Number(bThread.targetTurns) || 4) - 2)) {
        if (!bThread.completionToken) {
            bThread.completionToken = generateCompletionToken();
            void saveChatMeta();
        }
        completionToken = bThread.completionToken;
    }
    const bFateState = bStore ? ensureFateCardsState(bStore, countCommittedStoryFloors(liveChatB), cfg.fateFloorInterval, {
        currentWordCount: getFateCommittedWords(liveChatB, cfg),
        wordInterval: cfg.fateWordInterval,
        accrualMode: cfg.fateAccrualMode,
    }) : null;
    const bundleOverlays = {
        flavorProfileXml: getActiveFlavorXml(ctxForOverlaysB, cfg),
        loadBearingWallsXml: formatLoadBearingWallsXml(ctxForOverlaysB),
        rejectedDraftsXml: formatRejectedDraftsXml(ctxForOverlaysB),
        factLedgerXml: getActiveFactLedgerXml(ctxForOverlaysB, bSnap, { target: 'stageB', currentFloor: statusUserTurn?.floorIndex ?? liveChatB.length, cfg }),
        worldEntropyXml: formatWorldEntropyBlock({ commEra: getActiveCommEra(ctxForOverlaysB, cfg), diagnostics: bSpaceTimeDiag, isOpeningPhase: bIsOpening }),
        selectedSparkXml: getPendingSparkXml(ctxForOverlaysB),
        volumeArcXml: cfg?.volumeArcAutoEnabled ? formatBlindArcSeedXml(activeVolStateB, {
            storyScale: cfg?.storyScale,
            narrativeMode: cfg?.narrativeMode,
            volumeChars: bVolProg.volumeChars,
            volumeTurns: bVolProg.volumeTurns,
        }) : '',
        blindBeatSeedXml: blindBeatBatch.xml,
        dormantRecallXml: getActiveDormantRecallXml(ctxForOverlaysB, cfg, bSnap, `${latestUserImpulseB}\n${latestAssistantProseB.slice(-600)}`),
        clicheRadarXml: getActiveClicheRadarXml(ctxForOverlaysB, cfg),
        autoAvoidanceXml: getActiveAutoAvoidanceXml(ctxForOverlaysB, cfg),
        trackedThreadXml: formatTrackedThreadXml(bThread),
        activeFateCardStageBXml: bFateState ? formatFateCardForStageB(bFateState) : '',
        settledFateAnchorsXml: bFateState ? formatSettledFateAnchorsXml(bFateState) : '',
        wbIndexRecallXml: getWbIndexRecallXml(ctxForOverlaysB, cfg, latestUserImpulseB, latestAssistantProseB.slice(-1600), bSnap?.directorText || ''),
        wbIndexDetailXml: await getWbIndexDetailXml(ctxForOverlaysB, cfg, bSnap?.directorText || ''),
        completionToken,
    };

    try {
        if (edition.beforeRequest && !await edition.beforeRequest({
            ctx, cfg, stage: 'B', signal: ctrl.signal, getContext,
            onWaiting: () => setArchitectStatus('running', '等待变量同步'),
        })) return null;
        if (!isCurrent()) return null;
        const freshChatAfterWaitB = Array.isArray(getContext()?.chat) ? getContext().chat : rawChatB;
        const result = await executeChapterArchitectRun({
            ctx,
            cfg,
            chat: freshChatAfterWaitB,
            type: type || activeGenType || 'normal',
            triggerSource: source,
            readerFeedbackXml: readerB.xml,
            rewriteCritiqueXml: oneShotForB?.xml || '',
            forceReroll: Boolean(oneShotForB?.forceStageBReroll),
            bundleOverlays,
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
            onStart: ({ model, userTurn, bundle }) => {
                if (!isCurrent()) return;
                if (readerB.xml && readerB.scope === 'turn') armPendingTurnNote(readerB, ctx);
                const wbTopSummary = formatWorldbookTopEntriesLog(bundle?.worldbookBundle);
                runtimeLog.add({
                    stage: 'B', level: 'info', event: 'start', model,
                    summary: `开始精排单章细纲 (#${userTurn.floorIndex}楼 · ${source})${wbTopSummary ? `\n${wbTopSummary}` : ''}`,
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
                if (getContext()?.chatMetadata) {
                    const st = ensureChatStore(getContext().chatMetadata);
                    const bpToken = st.trackedThread?.status === 'active' ? String(st.trackedThread.completionToken || '') : '';
                    if (bpToken && typeof saved.blueprintText === 'string' && saved.blueprintText.includes(bpToken)) {
                        saved.blueprintText = saved.blueprintText.split(bpToken).join('').replace(/^[ \t]+(?=\S)/gm, '');
                        if (st.blueprints?.[saved.key]) st.blueprints[saved.key].blueprintText = saved.blueprintText;
                        st.trackedThread.pendingClose = true;
                        st.trackedThread.completionToken = '';
                    }
                    if (startSparkId && st.pendingSpark && st.pendingSpark.id === startSparkId) {
                        armPendingOneShotOverlays(getContext(), {
                            sparkId: startSparkId,
                            manualBeat: blindBeatBatch.isManual ? st.blindBeatPending : null,
                        });
                    } else if (blindBeatBatch.isManual && st.blindBeatPending) {
                        armPendingOneShotOverlays(getContext(), { manualBeat: st.blindBeatPending });
                    }
                    if (blindBeatBatch.candidates.length > 0) {
                        const adopted = parseAdoptedSeedFromBlueprint(saved.blueprintText, blindBeatBatch.candidates);
                        if (adopted) {
                            st.seedHistory.beatIds = [...(st.seedHistory.beatIds || []).filter(id => id !== adopted.id), adopted.id].slice(-20);
                            if (adopted.style) st.seedHistory.beatStyles = [...(st.seedHistory.beatStyles || []), adopted.style].slice(-8);
                            st.seedHistory.lastBeatFloor = saved.userFloorIndex;
                            runtimeLog.add({
                                stage: 'B', level: 'info', event: 'blind_seed_adopted',
                                summary: `暗箱盲抽（${blindBeatBatch.candidates.length} 选 1）：已自然采纳 1 枚（0 剧透，已入冷却池）`,
                            });
                        } else {
                            runtimeLog.add({
                                stage: 'B', level: 'info', event: 'blind_seed_skipped',
                                summary: `暗箱盲抽（${blindBeatBatch.candidates.length} 选 1）：本轮全部放弃（不与正文打架），下轮可重抽新一批`,
                            });
                        }
                    }
                }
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
                });
                const bpWarnings = Array.isArray(saved.warnings) ? saved.warnings : (Array.isArray(res?.parsed?.warnings) ? res.parsed.warnings : []);
                if (bpWarnings.length > 0) {
                    runtimeLog.add({
                        stage: 'B', level: 'warn', event: 'warning', model: saved.model || '',
                        summary: `单章细纲提醒（${bpWarnings.length}项 · #${saved.userFloorIndex}楼）：${bpWarnings.join('；')}`,
                    });
                }
                // Immediately refresh extension prompt so both Chat Completion AND Text Completion receive the new blueprint this turn
                applyExtensionPrompt(null, type || activeGenType || '');
                const warnSuffix = bpWarnings.length > 0 ? ` · ${bpWarnings.length}项提醒` : '';
                setArchitectStatus('ready', `就绪 · ${saved.blueprintText.length}字 · ${(res.latencyMs / 1000).toFixed(1)}s${warnSuffix}`, {
                    lastChars: saved.blueprintText.length, lastLatencyMs: res.latencyMs, lastAttempts: res.attempts || 1,
                    lastTriggerSource: source, lastBypassReason: '', lastContextStats: bundle?.stats || null, lastError: '', streamProgress: '',
                });
                showTopToast('ready', `单章细纲已就绪 · ${saved.blueprintText.length} 字${warnSuffix}`, `耗时 ${(res.latencyMs / 1000).toFixed(1)}s · 即将生成正文`, { autoHideMs: 3600 });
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
                runtimeLog.add({ stage: 'B', level: 'info', event: 'skip', summary: `已跳过细纲 (${result.reason})` });
            }
            applyExtensionPrompt(null, type || activeGenType || '');
            setArchitectStatus('bypassed', `已旁路 (${result.reason})`, { lastBypassReason: result.reason, lastTriggerSource: source, streamProgress: '' });
        } else if (result?.status === 'reused' && result.blueprint) {
            if (getContext()?.chatMetadata) {
                const st = ensureChatStore(getContext().chatMetadata);
                const reuseSparkId = (startSparkId && st.pendingSpark && st.pendingSpark.id === startSparkId) ? startSparkId : '';
                const reuseManualBeat = (blindBeatBatch.isManual && st.blindBeatPending) ? st.blindBeatPending : null;
                if (reuseSparkId || reuseManualBeat) {
                    armPendingOneShotOverlays(getContext(), { sparkId: reuseSparkId, manualBeat: reuseManualBeat });
                }
            }
            approvedBlueprint = result.blueprint;
            hideTopToast();
            selectedBlueprintKey = result.blueprint.key;
            runtimeLog.add({ stage: 'B', level: 'ok', event: 'skip', summary: `复用未变细纲 (${result.blueprint.blueprintText.length}字)` });
            applyExtensionPrompt(null, type || activeGenType || '');
            setArchitectStatus('ready', `复用 · ${result.blueprint.blueprintText.length}字`, { lastTriggerSource: `${source}:reused` });
        } else if (result?.status === 'saved' && Array.isArray(result.adaptiveMissReasons) && result.adaptiveMissReasons.length > 0 && !(result.adaptiveMissReasons.length === 1 && result.adaptiveMissReasons[0] === 'no_existing_blueprint')) {
            runtimeLog.add({
                stage: 'B', level: 'info', event: 'adaptive_miss',
                summary: `智能复用未命中，已重算（变更项：${result.adaptiveMissReasons.join(', ')}）`,
            });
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
        if (architectAbort === ctrl) {
            architectAbort = null;
            renderOverviewAndOrb();
        }
    }
}

async function directorInterceptor(_coreChat, _contextSize, _abort, type) {
    await runChapterArchitectOnceForCycle(type, { source: 'generate_interceptor' });
}
globalThis[edition.interceptor] = directorInterceptor;

function syncTargetWordFields() {
    const cfg = getSettings();
    for (const id of ['st-gmdp-min-words', 'st-gmdp-ov-min-words']) {
        const input = modalRootEl?.querySelector(`#${id}`);
        if (input) input.value = String(cfg.targetMinWords);
    }
    for (const id of ['st-gmdp-max-words', 'st-gmdp-ov-max-words']) {
        const input = modalRootEl?.querySelector(`#${id}`);
        if (input) input.value = String(cfg.targetMaxWords);
    }
    if (modalRootEl) renderOverviewAndOrb();
}

async function handleChatCompletionSettingsReady(generateData) {
    const cfg = getSettings();
    const ctxReady = getContext();
    if (cfg.compatIncludeLwb && ctxReady?.chatMetadata && ctxReady?.extensionPrompts) {
        if (captureLwbSummary(ctxReady.chatMetadata, ctxReady.extensionPrompts, { enabled: true })) {
            void saveChatMeta();
        }
    }
    if (cfg.compatYzmShield !== false && Array.isArray(generateData?.messages)) {
        generateData.messages = yzmShieldMessages(generateData.messages, { enabled: true });
    }
    const presetWordRange = cfg.syncPresetWordRange !== false
        ? (edition.extractPresetWordRange?.(generateData?.messages) ?? null)
        : null;
    if (presetWordRange && (cfg.targetMinWords !== presetWordRange.min || cfg.targetMaxWords !== presetWordRange.max)) {
        cfg.targetMinWords = presetWordRange.min;
        cfg.targetMaxWords = presetWordRange.max;
        saveSettings();
        syncTargetWordFields();
    }
    const check = shouldTriggerArchitectInSettingsReady({
        generateData, cfg, generationCycleSeq, architectHandledCycleSeq, activeGenType,
    });
    const readyGenType = String(generateData?.type || activeGenType || 'normal').toLowerCase();
    if (!cfg.chapterArchitectEnabled && shouldAutoGenesisOnFirstTurn(ctxReady, cfg)
        && (generationCycleSeq === 0 || autoGenesisHandledCycleSeq !== generationCycleSeq)
        && !generateData?.dry_run && !generateData?.dryRun
        && ['normal', 'regenerate', 'swipe'].includes(readyGenType)) {
        if (generationCycleSeq > 0) autoGenesisHandledCycleSeq = generationCycleSeq;
        const chatId = ctxReady.chatId;
        const cycle = generationCycleSeq;
        try {
            await runDirector({ mode: 'genesis', floorIndex: 0, toastTitle: '首楼预排大纲中…' });
        } catch (err) {
            runtimeLog.add({
                stage: 'A', level: 'warn', event: 'genesis_fallback',
                summary: `首楼预排大纲跳过：${String(err?.message || err).slice(0, 120)}`,
            });
        }
        if (getContext()?.chatId !== chatId || generationCycleSeq !== cycle) return;
        if (cfg.enabled && cfg.injectPosition !== 'preset_slot') {
            const { directorXml } = buildLiveSlotPayload(null, readyGenType);
            if (directorXml && !generateData.messages.some(m => typeof m?.content === 'string' && m.content.includes('<gm_director source="external_director"'))) {
                generateData.messages.splice(afterLastUser(generateData.messages, cfg.tailPrefillRegex), 0, {
                    role: cfg.injectRole === 'user' ? 'user' : 'system',
                    content: expandLiveMacros(directorXml),
                });
            }
        }
    }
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
    if (cfg.enabled && ctxReady?.chatMetadata && Array.isArray(generateData?.messages)) {
        const fcStore = ensureChatStore(ctxReady.chatMetadata);
        const fcState = ensureFateCardsState(fcStore, countCommittedStoryFloors(ctxReady.chat || []), cfg.fateFloorInterval, {
            currentWordCount: getFateCommittedWords(ctxReady.chat || [], cfg),
            wordInterval: cfg.fateWordInterval,
            accrualMode: cfg.fateAccrualMode,
        });
        let fallbackState = null;
        if (!cfg.chapterArchitectEnabled) {
            fallbackState = fcState;
        } else {
            const bpAt = Number(approvedBlueprint?.updatedAt) || 0;
            if (!approvedBlueprint || bpAt <= 0) {
                fallbackState = fcState;
            } else {
                const lateSlots = (fcState.activeSlots || []).filter(s => s && !s.paused && (Number(s.armedAt) || 0) > bpAt);
                if (lateSlots.length > 0) {
                    fallbackState = { ...fcState, activeSlots: lateSlots, lastingImprints: [] };
                }
            }
        }
        const fcNote = fallbackState ? formatFateCardDirectFallbackXml(fallbackState) : '';
        if (fcNote) {
            const insertAt = afterLastUser(generateData.messages, cfg.tailPrefillRegex);
            const targetIdx = Math.max(0, insertAt - 1);
            const targetMsg = generateData.messages[targetIdx];
            if (targetMsg && targetMsg.role === 'user' && typeof targetMsg.content === 'string') {
                if (!targetMsg.content.includes('<fate_card_director_note')) {
                    targetMsg.content = `${targetMsg.content}\n\n${fcNote}`;
                }
            } else {
                generateData.messages.splice(insertAt, 0, { role: 'user', content: fcNote });
            }
        }
    }
    return injectPresetSlotIntoPayload(generateData);
}

function getOpeningDraftTextareaFallback() {
    if (typeof document === 'undefined') return '';
    const el = document.getElementById('send_textarea');
    return el && typeof el.value === 'string' ? el.value.trim() : '';
}

function shouldAutoGenesisOnFirstTurn(ctx, cfg) {
    if (!cfg?.enabled || cfg.autoGenesisOnFirstTurn !== true) return false;
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    if (findLatestAssistantFloor(chat) > 0) return false;
    const hasSnapshot = Boolean(ctx?.chatMetadata && listSnapshots(ctx.chatMetadata).some(s => s && s.stale !== true));
    if (hasSnapshot) return false;
    return chat.some(m => m && !m.is_system && m.is_user && String(m.mes ?? '').trim());
}

async function runDirector({ mode = 'auto', floorIndex = null, abortSignal = null, toastTitle = '', onSkip = null, noteRefresh = false } = {}) {
    const ctx = getContext();
    if (!ctx) return null;
    activeChatNoteTask?.flush();
    activeStickyNoteTask?.flush();
    activeGlobalNoteTask?.flush();
    const cfg = requestSettings(ctx);
    if (mode === 'auto' && Number.isInteger(edition.activeFloor?.(cfg))) return null;
    if (!cfg.enabled && mode === 'auto') {
        if (noteRefresh) showTopToast('error', '总开关已关闭', '请先开启「总开关」后再根据便签重跑大纲。', { autoHideMs: 3600 });
        return null;
    }

    const preset = getActivePromptPreset(cfg);
    const readerA = buildReaderNoteXmlForTarget('stageA');
    if (noteRefresh) {
        if (cfg.readerNoteToStageA === false) {
            showTopToast('error', '未开启「发给大纲（Stage A）」', '请先在读者便签页勾选「发给大纲（Stage A）」后再根据便签重跑大纲。', { autoHideMs: 3600 });
            return null;
        }
        if (!readerA.xml) {
            showTopToast('error', '当前没有生效的便签', '请先开启便签并填写内容后再根据便签重跑大纲。', { autoHideMs: 3600 });
            return null;
        }
    }

    const profile = resolveApiProfile(cfg, cfg.activeProfileId);
    if (!normalizeBaseUrl(profile.apiUrl) || !String(profile.model || '').trim()) {
        setStatus('error', '未配置 API', { error: '请先在「接口与高级」页填写 Base URL 与模型名称。' });
        if (noteRefresh) showTopToast('error', '未配置 API', '请先在「接口与高级」页填写 Base URL 与模型名称。', { autoHideMs: 3600 });
        return null;
    }

    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const targetFloor = Number.isInteger(floorIndex) && floorIndex >= 0 ? floorIndex : findLatestAssistantFloor(chat);
    const effectiveMode = (mode === 'genesis' || (cfg.skipFirstMessage && targetFloor === 0)) ? 'genesis' : mode;

    if (effectiveMode !== 'genesis') {
        if (targetFloor < 0 || !chat[targetFloor] || chat[targetFloor].is_user) {
            setStatus('idle', '尚无定稿楼层');
            if (noteRefresh) showTopToast('error', '尚无定稿楼层', '请先至少生成一轮正文后再根据便签重跑大纲。', { autoHideMs: 3600 });
            return null;
        }
    } else if (mode === 'auto' && cfg.skipFirstMessage && targetFloor === 0) {
        setStatus('idle', '已跳过首楼开场白');
        if (noteRefresh) showTopToast('error', '当前只有开场白', '已开启「跳过首楼开场白」，请先推进一轮正文后再根据便签重跑大纲。', { autoHideMs: 3600 });
        return null;
    }

    if (runningAbort) { runningAbort.abort(); runningAbort = null; }
    const ctrl = new AbortController();
    runningAbort = ctrl;
    const onParentAbort = () => { if (runningAbort === ctrl) ctrl.abort(); };
    if (abortSignal) {
        if (abortSignal.aborted) ctrl.abort();
        else abortSignal.addEventListener('abort', onParentAbort, { once: true });
    }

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
    const stopStageALabel = onSkip ? '跳过' : '停止生成';
    const stopStageAAction = onSkip || (() => { stopActiveDirectorRuns('已手动停止'); });
    setStatus('running', `生成中 (${floorTag})`);
    const effectiveToastTitle = toastTitle || (noteRefresh
        ? (readerA.weight === 'high' ? `根据便签重跑大纲（编辑模式） · ${floorTag}` : `根据便签重跑大纲（读者模式） · ${floorTag}`)
        : `正在撰写追更总编笔记 · ${floorTag}`);
    showTopToast('running', effectiveToastTitle, onSkip ? `模型：${profile.model}（点右侧跳过）` : `模型：${profile.model}（点右侧停止）`, {
        actionLabel: stopStageALabel,
        onAction: stopStageAAction,
    });

    const readerAToken = readerA.xml && readerA.hasTurn
        ? (() => {
            const bundle = getEffectiveReaderNotes({ chatMetadata: ctx?.chatMetadata, settings: cfg });
            const turnItem = bundle.turn;
            return turnItem?.enabled && turnItem.scope === 'turn'
                ? { source: turnItem.source, chatId: ctx?.chatId ?? null, updatedAt: turnItem.updatedAt, content: turnItem.content }
                : null;
        })()
        : null;

    try {
        if (edition.beforeRequest && !await edition.beforeRequest({
            ctx, cfg, stage: 'A', targetFloor, mode: effectiveMode, signal: ctrl.signal, getContext,
            onWaiting: () => setStatus('running', `等待变量同步 (${floorTag})`),
        })) {
            setPipelineStageStatus('stageA', 'skipped', {
                floorIndex: targetFloor,
                swipeId: targetSwipeId,
                fingerprint: targetFingerprint,
            }, '已取消等待变量同步。');
            return null;
        }
        if (ctrl.signal.aborted || getContext()?.chatId !== targetChatId) return null;
        const bundle = await buildDirectorContextBundle(ctx, {
            settings: cfg,
            previousSnapshot,
            targetFloorIndex: targetFloor,
            mode: effectiveMode,
            includeFirstTurnUser: effectiveMode === 'genesis',
            draftUserInput: effectiveMode === 'genesis' ? getOpeningDraftTextareaFallback() : '',
            readerFeedbackXml: readerA.xml,
            bookScaleHeader: preset?.wrappers?.bookScaleHeader || '',
        });
        if (staleTarget()) return null;
        bundle.consecutiveLowCount = priorLowStreak;
        bundle.scoreTrend = summarizeAppealScoreTrend(recentPrior);
        bundle.flavorProfileXml = getActiveFlavorXml(ctx, cfg);
        bundle.loadBearingWallsXml = formatLoadBearingWallsXml(ctx);
        bundle.rejectedDraftsXml = formatRejectedDraftsXml(ctx);
        bundle.factLedgerXml = getActiveFactLedgerXml(ctx, previousSnapshot, { target: 'stageA', currentFloor: targetFloor, cfg });
        const pendingVortexRef = { pending: null };
        bundle.worldEntropyXml = buildV2WorldEntropyXml(ctx, cfg, recentPrior, bundle.bookTelemetry, targetFloor, pendingVortexRef);
        const priorVolStateA = effectiveMode !== 'genesis' && previousSnapshot?.volumeState && typeof previousSnapshot.volumeState === 'object'
            ? JSON.parse(JSON.stringify(previousSnapshot.volumeState))
            : null;
        const activeVolStateA = cfg?.volumeArcAutoEnabled ? ensureOrAdvanceVolumeArc(ctx, cfg, { bookTelemetry: bundle.bookTelemetry, baseVolumeState: priorVolStateA }) : null;
        const aVolProg = activeVolStateA ? computeVolumeProgressMetrics(ctx, cfg, activeVolStateA, bundle.bookTelemetry) : { volumeChars: null, volumeTurns: null };
        bundle.volumeArcXml = cfg?.volumeArcAutoEnabled ? formatBlindArcSeedXml(activeVolStateA, {
            storyScale: cfg?.storyScale,
            narrativeMode: cfg?.narrativeMode,
            volumeChars: aVolProg.volumeChars,
            volumeTurns: aVolProg.volumeTurns,
        }) : '';
        bundle.dormantRecallXml = getActiveDormantRecallXml(ctx, cfg, previousSnapshot, String(ctx?.chat?.[targetFloor]?.mes || '').slice(-1200));
        bundle.clicheRadarXml = getActiveClicheRadarXml(ctx, cfg);
        bundle.autoAvoidanceXml = getActiveAutoAvoidanceXml(ctx, cfg);
        bundle.trackedThreadXml = formatTrackedThreadXml(ensureChatStore(ctx.chatMetadata).trackedThread);
        const aFateState = ensureFateCardsState(ensureChatStore(ctx.chatMetadata), countCommittedStoryFloors(ctx?.chat || []), cfg.fateFloorInterval, {
            currentWordCount: getFateCommittedWords(ctx?.chat || [], cfg),
            wordInterval: cfg.fateWordInterval,
            accrualMode: cfg.fateAccrualMode,
        });
        bundle.activeFateCardXml = formatFateCardForStageA(aFateState);
        bundle.awardedFateMilestonesXml = normalizeFateAccrualMode(cfg.fateAccrualMode) === FATE_ACCRUAL_MODES.MILESTONE
            ? formatAwardedMilestonesXml(aFateState)
            : '';
        bundle.settledFateAnchorsXml = formatSettledFateAnchorsXml(aFateState);
        const atlasRelevance = `${effectiveMode === 'genesis' ? (bundle.userImpulse || '') : ''}\n${String(ctx?.chat?.[targetFloor]?.mes || '').slice(-1600)}\n${previousSnapshot?.directorText || ''}`;
        bundle.wbIndexAtlasXml = getWbIndexAtlasXml(ctx, cfg, atlasRelevance);
        bundle.wbIndexRecallXml = getWbIndexRecallXml(ctx, cfg, effectiveMode === 'genesis' ? (bundle.userImpulse || '') : '', String(ctx?.chat?.[targetFloor]?.mes || '').slice(-1600), previousSnapshot?.directorText || '');
        bundle.wbIndexDetailXml = await getWbIndexDetailXml(ctx, cfg, previousSnapshot?.directorText || '');
        if (noteRefresh && readerA.xml) {
            bundle.readerNoteRefreshWeight = readerA.weight === 'high' ? 'high' : 'low';
        }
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
        };

        const wbTopSummaryA = formatWorldbookTopEntriesLog(bundle?.worldbookBundle);
        runtimeLog.add({
            stage: 'A', level: 'info', event: 'start', model: profile.model || '',
            summary: `开始 Stage A 大纲与点评（${effectiveMode} · ${floorTag}）${wbTopSummaryA ? `\n${wbTopSummaryA}` : ''}`,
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
                showTopToast('running', `大纲与点评生成中 · ${floorTag}`, `思考 ${reasoningChars} 字 · 内容 ${contentChars} 字`, {
                    actionLabel: stopStageALabel,
                    onAction: stopStageAAction,
                });
            },
            onRetry: ({ attempt, maxRetries, delayMs, reason }) => {
                if (runningAbort !== ctrl) return;
                runtimeLog.add({
                    stage: 'A', level: 'warn', event: 'retry', model: profile.model || '',
                    summary: `Stage A 重试 ${attempt}/${maxRetries}（${Math.round(delayMs / 1000)}s 后）：${reason}`,
                });
                setStatus('retry', `重试 ${attempt}/${maxRetries}`, { error: reason });
                showTopToast('retry', `追更总编自动重试 (${attempt}/${maxRetries})`, `${Math.round(delayMs / 1000)}s 后重试`, {
                    actionLabel: stopStageALabel,
                    onAction: stopStageAAction,
                });
            },
        });

        const endCtx = getContext();
        if (staleTarget()) return null;

        const liveTargetMsg = effectiveMode === 'genesis' ? null : endCtx?.chat?.[targetFloor];
        const savedFingerprint = liveTargetMsg ? computeMessageFingerprint(liveTargetMsg.mes) : targetFingerprint;
        const targetFloorIdx = effectiveMode === 'genesis' ? 0 : targetFloor;
        const endStore = ensureChatStore(endCtx.chatMetadata);
        const floorKind = effectiveMode === 'genesis'
            ? { freezeState: false }
            : classifyFloorNarrativeKind(liveTargetMsg, { enabled: cfg?.filterSidestoryFloors !== false });
        const prevDormant = previousSnapshot?.dormantLedger
            || (effectiveMode === 'genesis'
                ? (endStore.dormantLedger || [])
                : (endStore.dormantLedger || []).filter(d => Number(d?.floor || 0) < targetFloorIdx));
        const prevDeaths = previousSnapshot?.deathRecords
            || (effectiveMode === 'genesis'
                ? (endStore.deathRecords || [])
                : (endStore.deathRecords || []).filter(d => Number(d?.floor || 0) < targetFloorIdx));
        const liveProseForLedger = String(liveTargetMsg?.mes || '');
        const { activeLedger: mergedLedger, dormantLedger: mergedDormant } = floorKind.freezeState
            ? { activeLedger: previousSnapshot?.factLedger || [], dormantLedger: prevDormant }
            : mergeFactLedgerWithDormant(
                previousSnapshot?.factLedger || [],
                prevDormant,
                res.parsed.directorText,
                targetFloorIdx,
                { recentProse: liveProseForLedger },
            );
        const evoOn = cfg?.longFormEvolutionEnabled !== false && !floorKind.freezeState;
        const mergedImprovs = evoOn ? mergeImprovSeeds(previousSnapshot?.improvSeeds || [], res.parsed.directorText, targetFloorIdx) : (previousSnapshot?.improvSeeds || []);
        const mergedDelayed = evoOn ? mergeDelayedSeeds(previousSnapshot?.delayedSeeds || [], res.parsed.directorText, targetFloorIdx) : (previousSnapshot?.delayedSeeds || []);
        const mergedTraits = evoOn ? mergeEvolvedTraits(previousSnapshot?.evolvedTraits || [], res.parsed.directorText, targetFloorIdx) : (previousSnapshot?.evolvedTraits || []);
        const mergedStances = evoOn ? mergeStanceLedger(previousSnapshot?.stanceLedger || [], res.parsed.directorText, targetFloorIdx) : (previousSnapshot?.stanceLedger || []);
        const mergedDeaths = floorKind.freezeState
            ? prevDeaths
            : mergeDeathRecords(prevDeaths, res.parsed.directorText, targetFloorIdx);
        endStore.dormantLedger = mergedDormant;
        endStore.deathRecords = mergedDeaths;
        if (!floorKind.freezeState) {
            const parsedClocks = extractDirectorClocks(res.parsed.directorText);
            const prevMsgA = (() => {
                const arr = Array.isArray(endCtx?.chat) ? endCtx.chat : [];
                for (let i = Math.min(targetFloorIdx - 1, arr.length - 1); i >= 0; i--) {
                    if (arr[i] && !arr[i].is_user && !arr[i].is_system) return arr[i];
                }
                return null;
            })();
            const prevProseA = String(prevMsgA?.mes || '');
            const userInputA = (() => {
                const arr = Array.isArray(endCtx?.chat) ? endCtx.chat : [];
                for (let i = Math.min(targetFloorIdx, arr.length - 1); i >= 0; i--) {
                    if (arr[i]?.is_user) return String(arr[i].mes || '').slice(0, 240);
                }
                return '';
            })();
            const elapsedA = estimateElapsedMinutes({
                prevText: prevProseA,
                currentText: liveProseForLedger,
                userInput: userInputA,
                prevStatData: cfg?.includeMvu !== false ? getMsgStatData(prevMsgA) : null,
                currentStatData: cfg?.includeMvu !== false ? getMsgStatData(endCtx?.chat?.[targetFloorIdx]) : null,
            });
            const { nextTickKeys } = applyIdempotentClockTicks(endStore.clockTickKeys, parsedClocks, {
                floorIndex: targetFloorIdx,
                swipeId: effectiveMode === 'genesis' ? 0 : targetSwipeId,
                noTimeElapsed: isNoTimeElapsed(elapsedA),
            });
            endStore.clockTickKeys = nextTickKeys;
        }
        const parsedVol = parseVolumeProgressFromDirector(res.parsed.directorText);
        const curVolBeforeSave = priorVolStateA || endStore.volumeState;
        const parsedBp = parseVolumeBlueprintFromDirector(res.parsed.directorText, curVolBeforeSave?.pendingArcCandidates || []);
        const nextVolState = (cfg?.volumeArcAutoEnabled && (parsedVol || parsedBp))
            ? ensureOrAdvanceVolumeArc(endCtx, cfg, { parsedVolume: parsedVol, parsedBlueprint: parsedBp, bookTelemetry: bundle.bookTelemetry, baseVolumeState: curVolBeforeSave })
            : (parsedVol
                ? {
                    ...(curVolBeforeSave && typeof curVolBeforeSave === 'object' ? curVolBeforeSave : {}),
                    volumeNumber: parsedVol.shouldAdvanceVolume
                        ? Math.max((curVolBeforeSave?.volumeNumber || 1) + 1, parsedVol.volumeNumber || 1)
                        : (parsedVol.volumeNumber || curVolBeforeSave?.volumeNumber || 1),
                    volumeTitle: parsedVol.volumeTitle || curVolBeforeSave?.volumeTitle || '',
                    phase: parsedVol.phase || curVolBeforeSave?.phase || '推进',
                }
                : (curVolBeforeSave || null));
        if (nextVolState) endStore.volumeState = nextVolState;
        const saved = saveSnapshot(endCtx.chatMetadata, {
            floorIndex: targetFloorIdx,
            swipeId: effectiveMode === 'genesis' ? 0 : targetSwipeId,
            messageFingerprint: savedFingerprint,
            directorText: res.parsed.directorText,
            auditText: res.parsed.auditText,
            chapterReview: res.parsed.chapterReview || '',
            reasoningText: res.parsed.reasoningText,
            verdict: res.parsed.verdict,
            appealScore: res.parsed.appealScore,
            dropoffRisk: res.parsed.dropoffRisk,
            model: profile.model,
            latencyMs: res.latencyMs,
            source: effectiveMode === 'genesis' ? 'genesis' : 'auto',
            manualEdited: false,
            factLedger: mergedLedger,
            dormantLedger: mergedDormant,
            improvSeeds: mergedImprovs,
            delayedSeeds: mergedDelayed,
            evolvedTraits: mergedTraits,
            stanceLedger: mergedStances,
            deathRecords: mergedDeaths,
            volumeState: nextVolState,
        });
        if (pendingVortexRef.pending) {
            commitPendingVortexHistory(endStore, pendingVortexRef.pending, targetFloorIdx);
        }
        if (endCtx?.chatId) {
            void saveDualSlotArchive(endCtx.chatId, endStore, {
                getRequestHeaders: typeof endCtx.getRequestHeaders === 'function' ? endCtx.getRequestHeaders : undefined,
            }).catch(() => {});
        }
        setPipelineStageStatus('stageA', 'ready', {
            floorIndex: saved.floorIndex,
            swipeId: saved.swipeId,
            fingerprint: saved.messageFingerprint,
        }, '总编笔记已保存并同步。');

        const keepTurnNoteForNextStage = noteRefresh && (Boolean(cfg.readerNoteToStageB) || Boolean(cfg.readerNoteToMain));
        const consumedA = keepTurnNoteForNextStage ? false : consumeTurnNoteToken(readerAToken, endCtx, cfg);
        const pendingToken = pendingTurnNoteToConsume === pendingAtStart ? pendingAtStart : null;
        if (pendingToken && !keepTurnNoteForNextStage) pendingTurnNoteToConsume = null;
        const consumedPending = !consumedA && !keepTurnNoteForNextStage && consumeTurnNoteToken(pendingToken, endCtx, cfg);
        if (consumedA || consumedPending) {
            saveSettings();
            renderReaderNoteViews();
        }

        const fcStoreEnd = ensureChatStore(endCtx.chatMetadata);
        const fcWordsEnd = getFateCommittedWords(endCtx.chat || [], cfg);
        const fcStateEnd = ensureFateCardsState(fcStoreEnd, countCommittedStoryFloors(endCtx.chat || []), cfg.fateFloorInterval, {
            currentWordCount: fcWordsEnd,
            wordInterval: cfg.fateWordInterval,
            accrualMode: cfg.fateAccrualMode,
        });
        const liveTargetNonCanon = effectiveMode !== 'genesis' && liveTargetMsg
            ? (!isReadableNarrativeFloor(liveTargetMsg, saved.floorIndex, {
                skipFirstMessage: cfg?.skipFirstMessage !== false,
                includeHiddenNarrative: cfg?.includeHiddenNarrativeFloors !== false,
                filterSidestories: cfg?.filterSidestoryFloors !== false,
            }) || classifyFloorNarrativeKind(liveTargetMsg, { enabled: cfg?.filterSidestoryFloors !== false }).freezeState)
            : false;
        let fcPostChanged = false;
        if (effectiveMode !== 'genesis' && fcStateEnd.activeSlots.length > 0) {
            const stRes = applyFateCardStatusVerdict(fcStateEnd, res.parsed.fateCardStatus || {}, {
                floorIndex: saved.floorIndex,
                isBreathFloor: liveTargetNonCanon,
            });
            if (stRes.changed) fcPostChanged = true;
            for (const arch of stRes.archivedCards) {
                if (arch?.id) {
                    const extS = getSettings();
                    extS.fateCodex = ensureFateCodex(extS.fateCodex);
                    if (recordFateCodexExperienced(extS.fateCodex, arch.id)) saveSettings();
                }
                if (arch.imprint?.anchor) {
                    showTopToast('ready', `铸核铭牌已刻录：《${arch.card?.title || arch.id}》`, `${arch.imprint.anchor}（卡效已消散）`, { autoHideMs: 3800 });
                } else if (arch.settledAnchor) {
                    appendSettledAnchorToSnapshot(endStore, arch.settledAnchor, saved.floorIndex, saved.key);
                }
            }
        }
        if (normalizeFateAccrualMode(cfg.fateAccrualMode) === FATE_ACCRUAL_MODES.MILESTONE && res.parsed.fateMilestone) {
            const msRes = awardFateMilestoneReward(fcStateEnd, res.parsed.fateMilestone, {
                floorIndex: saved.floorIndex,
                isNonCanon: liveTargetNonCanon,
            });
            if (msRes.ok && msRes.gained > 0) {
                fcPostChanged = true;
                showTopToast('ready', `奇遇里程碑 · 星筹 +${msRes.gained}`, `${msRes.record.label}${msRes.record.reason ? `：${msRes.record.reason}` : ''}（${msRes.charges}/${fcStateEnd.maxCharges}）`, { autoHideMs: 4200 });
            }
        }
        if (fcPostChanged && activeTab === 'fate') renderFateCardsPane();

        selectedSnapshotKey = saved.key;
        runtimeState.lastFailure = null;
        runtimeState.lastLatencyMs = res.latencyMs;
        runtimeState.lastAttempts = res.attempts;
        await saveChatMeta();
        if (fcPostChanged) renderOverviewAndOrb();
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
        });
        console.warn('[ST-GM-Director] Run failed:', {
            message: msg,
            finishReason: failureInfo.finishReason,
            rawChars: failureInfo.rawChars,
            reasoningChars: failureInfo.reasoningChars,
            issues: failureInfo.issues,
        });
        setStatus('error', '推演失败（保留旧快照）', { error: msg });
        showTopToast('error', '大纲与点评失败', String(msg).slice(0, 72), {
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
        if (abortSignal) abortSignal.removeEventListener('abort', onParentAbort);
        if (runningAbort === ctrl) {
            runningAbort = null;
            renderOverviewAndOrb();
        }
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

function normalizeUiStyle(raw) {
    const id = String(raw || '').trim();
    return UI_STYLE_THEMES.some(t => t.id === id) ? id : 'obsidian-gold';
}

function applyThemeClass() {
    const cfg = getSettings();
    const isLight = cfg.theme === 'light';
    const uiStyle = normalizeUiStyle(cfg.uiStyle);
    const applyOn = el => {
        if (!el) return;
        el.classList.toggle('st-gmdp-theme-light', isLight);
        el.classList.toggle('st-gmdp-theme-dark', !isLight);
        el.setAttribute('data-ui-style', uiStyle);
    };
    applyOn(modalRootEl);
    applyOn(stickyEl);
    applyOn(logWinEl);
    applyOn(document.getElementById('st-gmdp-confirm-backdrop'));
    applyOn(document.getElementById('st-gmdp-update-modal-backdrop'));
    if (orbWrapEl) orbWrapEl.setAttribute('data-ui-style', uiStyle);
    if (toastEl) toastEl.setAttribute('data-ui-style', uiStyle);
    const styleObj = UI_STYLE_THEMES.find(t => t.id === uiStyle) || UI_STYLE_THEMES[0];
    const lbl = modalRootEl?.querySelector('#st-gmdp-style-current');
    if (lbl) lbl.textContent = styleObj.name;
    modalRootEl?.querySelectorAll('[data-ui-style-pick]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.uiStylePick === uiStyle);
    });
    fateCardsController?.syncTheme();
    onboardingTour?.syncTheme?.();
}

function renderTabBriefBar(tab) {
    const briefEl = modalRootEl?.querySelector('#st-gmdp-tab-brief');
    if (!briefEl) return;
    const data = TAB_PAGE_BRIEFS[tab] || TAB_PAGE_BRIEFS.overview;
    if (!data) {
        briefEl.classList.add('is-hidden');
        return;
    }
    briefEl.classList.remove('is-hidden');
    briefEl.open = false;
    const ico = briefEl.querySelector('#st-gmdp-tab-brief-ico');
    const title = briefEl.querySelector('#st-gmdp-tab-brief-title');
    const tagline = briefEl.querySelector('#st-gmdp-tab-brief-tagline');
    const body = briefEl.querySelector('#st-gmdp-tab-brief-body');
    if (ico) ico.innerHTML = `<i class="${escapeHtml(data.icon)}"></i>`;
    if (title) title.textContent = data.title;
    if (tagline) tagline.textContent = data.tagline;
    if (body) {
        body.innerHTML = `
            <div class="st-gmdp-brief-col"><span class="st-gmdp-brief-k">核心定位</span><p>${escapeHtml(data.role)}</p></div>
            <div class="st-gmdp-brief-col"><span class="st-gmdp-brief-k">推荐使用</span><p>${escapeHtml(data.usage)}</p></div>
            <div class="st-gmdp-brief-col"><span class="st-gmdp-brief-k">边界注意</span><p>${escapeHtml(data.caution)}</p></div>
        `;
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

function computeOrbHealthState(ctx, cfg, pipeline = null) {
    if (!cfg?.enabled) {
        return { cls: 'is-off', label: '已停用', isWorking: false };
    }
    const aRunning = Boolean(runningAbort && !runningAbort.signal?.aborted);
    const bRunning = Boolean(architectAbort && !architectAbort.signal?.aborted && !architectInGenesis);
    const aRetry = aRunning && runtimeState.phase === 'retry';
    const bRetry = bRunning && architectRuntime.phase === 'retry';
    if (aRetry || bRetry) {
        const who = (aRetry && bRetry) ? '大纲与细纲' : (aRetry ? '大纲' : '细纲');
        return { cls: 'is-retry', label: `自动重试中（${who}）`, isWorking: true };
    }
    if (aRunning || bRunning) {
        const who = (aRunning && bRunning) ? '大纲与细纲' : (aRunning ? '大纲' : '细纲');
        return { cls: 'is-running', label: `运行中（${who}）`, isWorking: true };
    }
    const aError = runtimeState.phase === 'error';
    const bError = architectRuntime.phase === 'skipped'
        && ['api_error', 'validation_failed', 'refusal'].includes(architectRuntime.lastBypassReason);
    if (aError || bError) {
        const reason = String((aError ? runtimeState.lastError : architectRuntime.lastError) || '最近一次请求失败').trim();
        return { cls: 'is-error', label: `异常：${reason.slice(0, 60)}`, isWorking: false };
    }
    const p = pipeline || evaluateCurrentTurnPipeline(ctx, cfg);
    if (!p.proseInProgress && p.hasIssue) {
        const parts = [];
        if (p.a.tone === 'failed') parts.push(`大纲：${p.a.label}`);
        if (p.b.tone === 'failed') parts.push(`细纲：${p.b.label}`);
        return { cls: 'is-error', label: parts.join(' / ') || '本轮未同步', isWorking: false };
    }
    const effective = requestSettings(ctx, cfg);
    const issues = [];
    const profA = resolveApiProfile(effective, effective.activeProfileId);
    if (!normalizeBaseUrl(profA.apiUrl) || !String(profA.model || '').trim()) {
        issues.push('大纲 API 地址或模型未填');
    }
    if (effective.chapterArchitectEnabled) {
        const profB = resolveApiProfile(effective, effective.architectProfileId || effective.activeProfileId);
        const modelB = String(effective.architectModel || '').trim() || String(profB.model || '').trim();
        if (!normalizeBaseUrl(profB.apiUrl) || !modelB) {
            issues.push('细纲 API 地址或模型未填');
        }
    }
    if (effective.injectPosition === 'preset_slot' && !String(effective.presetSlotToken || '').trim()) {
        issues.push('预设槽位标记为空');
    }
    if (issues.length > 0) {
        return { cls: 'is-warn', label: `配置不完整：${issues.join('；')}`, isWorking: false };
    }
    if (p.proseInProgress) {
        return { cls: 'is-ready', label: '正文生成中，完成后自动同步', isWorking: false };
    }
    return { cls: 'is-ready', label: '准备就绪', isWorking: false };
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
    const pipeline = evaluateCurrentTurnPipeline(ctx, cfg);
    const health = computeOrbHealthState(ctx, cfg, pipeline);
    const isWorking = health.isWorking;
    const isError = health.cls === 'is-error';

    if (orbWrapEl) {
        const badge = orbWrapEl.querySelector('.st-gmdp-orb-score');
        if (badge) {
            badge.className = 'st-gmdp-orb-score';
            if (isWorking) {
                badge.classList.add('is-running');
                badge.textContent = '…';
            } else if (isError) {
                badge.classList.add('is-error');
                badge.textContent = '!';
            } else if (score !== null) {
                badge.classList.add(`tier-${tier.cls}`);
                badge.textContent = score <= 4 ? `${score}!` : String(score);
            } else {
                badge.textContent = '—';
            }
        }
        const fcReady = getFateChargeDotVisible(ctx, cfg);
        const orbBtn = orbWrapEl.querySelector('#st-gmdp-orb');
        if (orbBtn) {
            orbWrapEl.classList.toggle('is-running', isWorking);
            orbBtn.classList.toggle('is-running', isWorking);
            orbBtn.classList.toggle('has-fate-charge', fcReady);
            orbBtn.title = `追更总编 · ${score !== null ? `评分 ${score}/10 · ` : ''}${health.label}${fcReady ? ' · 有可用奇遇抽卡' : ''}`;
            const dockRunBtn = orbWrapEl.querySelector('[data-dock="run"]');
            if (dockRunBtn) {
                dockRunBtn.title = isWorking ? '停止当前生成' : '立即重推当前楼';
                const ico = dockRunBtn.querySelector('i');
                if (ico) ico.className = isWorking ? 'fa-solid fa-stop' : 'fa-solid fa-rotate';
            }
            const mFateDot = modalRootEl?.querySelector('#st-gmdp-mnav-fate-dot');
            if (mFateDot) mFateDot.classList.toggle('is-hidden', !fcReady);
        }
    }

    const stubBadge = document.getElementById('st-gmdp-stub-badge');
    if (stubBadge) {
        const stubTone = isWorking ? 'running' : (isError ? 'error' : phase);
        const stubLabel = (isWorking || isError) ? health.label : runtimeState.statusText;
        stubBadge.className = `st-gmdp-badge is-${stubTone}`;
        stubBadge.textContent = score !== null ? `${score}/10 · ${stubLabel}` : stubLabel;
    }

    renderPipelineStatus(pipeline);

    if (!modalRootEl) return;

    showToggle(modalRootEl.querySelector('#st-gmdp-enabled'), cfg.enabled);
    const masterToggleLabel = modalRootEl.querySelector('#st-gmdp-enabled > span:last-child');
    if (masterToggleLabel) masterToggleLabel.textContent = cfg.enabled ? '已开启' : '已关闭';
    modalRootEl.querySelector('#st-gmdp-enabled')?.setAttribute('aria-label', cfg.enabled ? '总开关：已开启' : '总开关：已关闭');
    showToggle(modalRootEl.querySelector('#st-gmdp-autorun'), cfg.autoRunAfterTurn);
    showToggle(modalRootEl.querySelector('#st-gmdp-arch-quick'), cfg.chapterArchitectEnabled);
    const masterBar = modalRootEl.querySelector('#st-gmdp-master-bar');
    if (masterBar) masterBar.classList.toggle('is-off', !cfg.enabled);
    const masterBadge = modalRootEl.querySelector('#st-gmdp-master-state');
    if (masterBadge) {
        masterBadge.className = `st-gmdp-badge ${cfg.enabled ? 'is-ok' : 'is-err'}`;
        masterBadge.textContent = cfg.enabled ? '运行中' : '已关闭';
    }
    const subToggles = modalRootEl.querySelector('#st-gmdp-console-toggles');
    if (subToggles) subToggles.classList.toggle('is-master-off', !cfg.enabled);
    const ovVolArcEl = modalRootEl.querySelector('#st-gmdp-ov-vol-arc');
    if (ovVolArcEl) ovVolArcEl.checked = Boolean(cfg.volumeArcAutoEnabled);
    const ovCodexEl = modalRootEl.querySelector('#st-gmdp-ov-genre-codex');
    if (ovCodexEl) ovCodexEl.checked = cfg.enableGenreCraftCodex === true;
    const ovSlowBurnEl = modalRootEl.querySelector('#st-gmdp-ov-nsfw-slowburn');
    if (ovSlowBurnEl) ovSlowBurnEl.checked = cfg.nsfwSlowBurnFocus === true;
    const ovEroticSpecEl = modalRootEl.querySelector('#st-gmdp-ov-erotic-spec');
    if (ovEroticSpecEl) ovEroticSpecEl.checked = cfg.eroticSpecializationEnabled === true;
    const ovAutoGenEl = modalRootEl.querySelector('#st-gmdp-ov-auto-genesis');
    if (ovAutoGenEl) ovAutoGenEl.checked = cfg.autoGenesisOnFirstTurn === true;
    const ovTelemetryEl = modalRootEl.querySelector('#st-gmdp-ov-telemetry');
    if (ovTelemetryEl) ovTelemetryEl.checked = Boolean(cfg.enableProseTelemetry);
    const setTelemetryEl = modalRootEl.querySelector('#st-gmdp-telemetry');
    if (setTelemetryEl) setTelemetryEl.checked = Boolean(cfg.enableProseTelemetry);
    const ovCanonEl = modalRootEl.querySelector('#st-gmdp-ov-canon-div');
    if (ovCanonEl) ovCanonEl.checked = Boolean(cfg.canonDivergenceEnabled);
    const ovBlindModeEl = modalRootEl.querySelector('#st-gmdp-ov-blind-mode');
    if (ovBlindModeEl) ovBlindModeEl.value = ['off', 'prob', 'every_n'].includes(String(cfg.blindBeatMode || 'off')) ? String(cfg.blindBeatMode || 'off') : 'off';
    const ovBlindProbEl = modalRootEl.querySelector('#st-gmdp-ov-blind-prob');
    if (ovBlindProbEl) ovBlindProbEl.value = String(cfg.blindBeatProb ?? 30);
    const ovBlindBatchEl = modalRootEl.querySelector('#st-gmdp-ov-blind-batch');
    if (ovBlindBatchEl) ovBlindBatchEl.value = Number(cfg.blindBeatBatchSize) === 10 ? '10' : '5';
    const rewriteBtn = modalRootEl.querySelector('#st-gmdp-rewrite-by-audit');
    if (rewriteBtn) {
        const latestAudit = resolveLatestAuditSnapshot(ctx);
        const lowOrRisky = Boolean(latestAudit && ((latestAudit.snapshot.appealScore !== null && latestAudit.snapshot.appealScore !== undefined && Number(latestAudit.snapshot.appealScore) <= 6) || latestAudit.snapshot.dropoffRisk === '高'));
        rewriteBtn.disabled = !cfg.enabled || !latestAudit;
        rewriteBtn.classList.toggle('is-alert', Boolean(cfg.enabled && lowOrRisky));
        rewriteBtn.title = !cfg.enabled
            ? '请先开启总开关'
            : latestAudit
                ? `带第 #${latestAudit.floorIndex} 楼低分问题（${latestAudit.snapshot.appealScore ?? '未评'}/10）新建 Swipe 重写，保留旧版对比且不依赖外部重写插件`
                : '最新消息需为 AI 回复且已有本楼 Stage A 评分';
    }
    const statusBadge = modalRootEl.querySelector('#st-gmdp-status-badge');
    if (statusBadge) {
        statusBadge.className = `st-gmdp-badge is-${phase}`;
        statusBadge.textContent = !cfg.enabled ? '已停用' : runtimeState.statusText;
    }
    const stopRunBtn = modalRootEl.querySelector('#st-gmdp-stop-run');
    if (stopRunBtn) {
        const isWorkingNow = phase === 'running' || phase === 'retry' || Boolean(runningAbort) || Boolean(architectAbort);
        stopRunBtn.style.display = isWorkingNow ? 'inline-flex' : 'none';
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
        const ovVol = active?.volumeState || (ctx?.chatMetadata ? ensureChatStore(ctx.chatMetadata).volumeState : null);
        const volBadgeText = ovVol?.volumeNumber
            ? `第 ${ovVol.volumeNumber} 卷${ovVol.volumeTitle ? `《${ovVol.volumeTitle}》` : ''}${ovVol.phase ? ` · ${ovVol.phase}` : ''}`
            : '';
        const chapterReviewHtml = active?.chapterReview
            ? `<div style="margin-top:8px;padding:6px 10px;border-left:2px solid var(--gmdp-accent);background:rgba(255,255,255,0.03);border-radius:0 6px 6px 0;font-size:12px;line-height:1.5;color:var(--gmdp-ink);"><span style="opacity:.68;margin-right:6px;">本楼短评</span>${escapeHtml(active.chapterReview)}</div>`
            : '';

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
                    ${volBadgeText ? `<span title="当前剧情卷次与动态卷名（无剧透）"><i class="fa-solid fa-bookmark"></i> ${escapeHtml(volBadgeText)}</span>` : ''}
                    <span title="全书已过滤后的累计净正文字数"><i class="fa-solid fa-book-open"></i> ${bookTel.wanChars > 0 ? `累计约 ${bookTel.wanChars.toFixed(1)} 万字` : '累计 0 字'}</span>
                    <span><i class="fa-solid fa-clock"></i> ${runtimeState.streamProgress || (active?.latencyMs ? `${(active.latencyMs / 1000).toFixed(1)}s` : '—')}</span>
                    ${lowStreak >= 2 ? `<span style="color:var(--gmdp-err);font-weight:600;">⚠ 连续 ${lowStreak} 轮低分预警</span>` : ''}
                </div>
                ${chapterReviewHtml}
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
                <div class="st-gmdp-card-head"><span class="st-gmdp-card-title"><i class="fa-solid fa-compass"></i> Stage A · 大纲与点评状态</span><span class="st-gmdp-pill is-warn">待生成</span></div>
                <div class="st-gmdp-card-sub">定稿后自动运行，也可点击上方「先生成开局大纲」或「推倒重排大纲」立即生成首份大纲与点评。</div>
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
                    <span class="st-gmdp-card-title"><i class="fa-solid fa-compass"></i> Stage A · 大纲与点评状态</span>
                    <span class="st-gmdp-pill ${pipeline.a.tone === 'failed' ? 'is-err' : pipeline.a.tone === 'running' ? 'is-info' : (h.overallOk ? 'is-ok' : 'is-warn')}" title="${escapeHtml(pipeline.a.detail)}">${pipeline.a.tone === 'failed' || pipeline.a.tone === 'running' ? `! ${escapeHtml(pipeline.a.label)}` : (h.overallOk ? '✓ 全部达标' : '! 有提示项')}</span>
                </div>
                <div class="st-gmdp-pill-row">
                    <span class="st-gmdp-pill ${h.sectionsPresent === 6 ? 'is-ok' : 'is-warn'}">栏位 ${h.sectionsPresent}/6</span>
                    <span class="st-gmdp-pill ${h.auditPresent === 5 ? 'is-ok' : 'is-warn'}">评分栏 ${h.auditPresent}/5</span>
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
                <div class="st-gmdp-card-head"><span class="st-gmdp-card-title"><i class="fa-solid fa-chess-knight"></i> Stage B · 细纲状态</span><span class="st-gmdp-pill">已关闭</span></div>
                <div class="st-gmdp-card-sub">开启上方「开启细纲（Stage B）」后，每次发消息前会自动拟一份建议草稿（失败或跳过直接写正文，绝不卡发送）。</div>
            `;
        } else if (!bh.hasBlueprint) {
            stageBEl.innerHTML = `
                <div class="st-gmdp-card-head"><span class="st-gmdp-card-title"><i class="fa-solid fa-chess-knight"></i> Stage B · 细纲状态</span><span class="st-gmdp-pill is-warn">${escapeHtml(architectRuntime.statusText)}</span></div>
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
                    <span class="st-gmdp-card-title"><i class="fa-solid fa-chess-knight"></i> Stage B · 细纲状态 (#${latestBp.userFloorIndex}楼)</span>
                    <span class="st-gmdp-pill ${pipeline.b.tone === 'failed' ? 'is-err' : pipeline.b.tone === 'running' ? 'is-info' : (bh.overallOk ? 'is-ok' : 'is-warn')}" title="${escapeHtml(pipeline.b.detail)}">${pipeline.b.tone === 'failed' || pipeline.b.tone === 'running' ? `! ${escapeHtml(pipeline.b.label)}` : (bh.overallOk ? '✓ 达标' : '! 有告警')}</span>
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

    const effBundle = getEffectiveReaderNotes({ chatMetadata: ctx?.chatMetadata, settings: cfg });
    const noteBadge = modalRootEl.querySelector('#st-gmdp-note-active-badge');
    if (noteBadge) {
        const activeOn = effBundle.items.length > 0;
        const isHigh = effBundle.anyHighWeight;
        noteBadge.className = `st-gmdp-pill ${activeOn ? (isHigh ? 'is-err' : 'is-warn') : ''}`;
        if (!activeOn) {
            noteBadge.textContent = '读者便签未启用';
        } else if (effBundle.source === 'global') {
            noteBadge.textContent = `全局${isHigh ? '编辑' : '读者'}便签（${effBundle.totalChars}字）`;
        } else if (effBundle.hasTurn && effBundle.hasPersistent) {
            noteBadge.textContent = `本轮 + 常驻双生效（${effBundle.totalChars}字）`;
        } else if (effBundle.hasTurn) {
            noteBadge.textContent = `${isHigh ? '编辑·本轮' : '读者·本轮'}（${effBundle.totalChars}字）`;
        } else {
            noteBadge.textContent = `${isHigh ? '编辑·常驻' : '读者·常驻'}（${effBundle.totalChars}字）`;
        }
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
    const curScale = normalizeStoryScale(cfg.storyScale);
    modalRootEl.querySelectorAll('[data-story-scale]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.storyScale === curScale));
    const scaleDescEl = modalRootEl.querySelector('#st-gmdp-ov-scale-desc');
    if (scaleDescEl) {
        scaleDescEl.textContent = getStoryScaleMeta(curScale).desc;
    }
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
    const slots = getChatReaderNoteSlots(ctx?.chatMetadata);
    const curSlotName = activeNoteSlot === 'persistent' ? 'persistent' : 'turn';
    const curNote = slots[curSlotName];
    const isHigh = curNote.weight === 'high';
    const curLen = curNote.content.trim().length;
    const isEnabled = Boolean(curNote.enabled);
    const turnArmed = Boolean(slots.turn.enabled && slots.turn.content.trim());
    const persistArmed = Boolean(slots.persistent.enabled && slots.persistent.content.trim());
    const globalNote = normalizeReaderNote(cfg.globalReaderNote);
    const slotLabel = curSlotName === 'persistent' ? '常驻便签' : '本轮便签';
    const slotHintWhenOff = curLen > 0
        ? `已关闭（${slotLabel}已保留 ${curLen} 字，开启后自动展开）`
        : `已关闭（开启后展开${slotLabel}输入框）`;

    const applyTabDots = (root, attrName) => {
        root.querySelectorAll(`[${attrName}]`).forEach(btn => {
            const sName = btn.getAttribute(attrName);
            btn.classList.toggle('is-active', sName === curSlotName);
            const isArmed = sName === 'persistent' ? persistArmed : turnArmed;
            const isSlotHigh = sName === 'persistent' ? slots.persistent.weight === 'high' : slots.turn.weight === 'high';
            btn.classList.toggle('has-armed-dot', isArmed);
            btn.classList.toggle('has-high-dot', isArmed && isSlotHigh);
        });
    };

    const syncSticky = () => {
        if (!stickyEl) return;
        const en = stickyEl.querySelector('#st-gmdp-sticky-enable');
        const ta = stickyEl.querySelector('#st-gmdp-sticky-text');
        const hint = stickyEl.querySelector('#st-gmdp-sticky-collapsed-hint');
        const cnt = stickyEl.querySelector('#st-gmdp-sticky-count');
        const titleEl = stickyEl.querySelector('#st-gmdp-sticky-title-text');
        const rib = stickyEl.querySelector('#st-gmdp-sticky-ribbon');
        const clr = stickyEl.querySelector('#st-gmdp-sticky-clear');
        showToggle(en, isEnabled);
        if (en) {
            en.setAttribute('aria-label', slotLabel);
            const labelEl = en.querySelector('span:last-child');
            if (labelEl) labelEl.textContent = slotLabel;
        }
        if (ta) {
            ta.classList.toggle('is-hidden', !isEnabled);
            ta.placeholder = curSlotName === 'persistent'
                ? '长期持续生效（永不自动清空），放全书口味、隐秘底牌与长线愿景…'
                : '仅对下一章生效（用完自动清），随手写本轮想调整的走向或镜头…';
            if (force || document.activeElement !== ta) ta.value = curNote.content;
        }
        if (hint) {
            hint.classList.toggle('is-hidden', isEnabled);
            hint.textContent = slotHintWhenOff;
        }
        if (cnt) cnt.textContent = `${curLen} 字`;
        if (clr) clr.title = `清空${slotLabel}内容`;
        if (titleEl) titleEl.textContent = isHigh ? `编辑模式 · 指定后续方向` : `读者模式 · 评论和建议`;
        if (rib) {
            rib.classList.toggle('is-high', isHigh);
            rib.textContent = isHigh
                ? '编辑模式：指定后续方向，导演优先纳入规划，并衔接事实与因果。'
                : '读者模式：反馈不满、后续期待、角色建议或前文问题；作者会参考并按剧情决定怎么处理。';
        }
        stickyEl.classList.toggle('is-high-weight', isHigh && isEnabled);
        applyTabDots(stickyEl, 'data-sticky-scope');
        stickyEl.querySelectorAll('[data-sticky-weight]').forEach(btn => {
            const match = btn.dataset.stickyWeight === curNote.weight;
            btn.classList.toggle('is-active', match && !isHigh);
            btn.classList.toggle('is-high-active', match && isHigh);
        });
        stickyEl.classList.toggle('is-hidden', !cfg.stickyOpen);
    };
    syncSticky();
    renderPipelineStatus();
    clampFloatingEl(stickyEl);

    if (!modalRootEl) return;
    const ce = modalRootEl.querySelector('#st-gmdp-note-enable');
    const ct = modalRootEl.querySelector('#st-gmdp-note-text');
    const chint = modalRootEl.querySelector('#st-gmdp-note-collapsed-hint');
    const cc = modalRootEl.querySelector('#st-gmdp-note-count');
    const cclr = modalRootEl.querySelector('#st-gmdp-note-clear');
    const mainRib = modalRootEl.querySelector('#st-gmdp-note-ribbon');
    const prevTitle = modalRootEl.querySelector('#st-gmdp-note-preview-title');
    showToggle(ce, isEnabled);
    if (ce) {
        ce.setAttribute('aria-label', slotLabel);
        const labelEl = ce.querySelector('span:last-child');
        if (labelEl) labelEl.textContent = slotLabel;
    }
    if (ct) {
        ct.classList.toggle('is-hidden', !isEnabled);
        ct.placeholder = curSlotName === 'persistent'
            ? '长期持续生效（永不自动清空）：适合放跨卷隐秘底牌、全书基调、群像含金量与长线关系愿景；不要把已演完的一次性桥段留在常驻框里。'
            : '仅对下一章生效（用完自动清）：写本轮想微调的节奏、镜头、角色表现或前文纠偏；不会影响常驻便签。';
        if (force || document.activeElement !== ct) ct.value = curNote.content;
    }
    if (chint) {
        chint.classList.toggle('is-hidden', isEnabled);
        chint.textContent = slotHintWhenOff;
    }
    if (cc) cc.textContent = `${curLen} 字`;
    if (cclr) cclr.textContent = curSlotName === 'persistent' ? '清空常驻' : '清空本轮';
    if (mainRib) {
        mainRib.classList.toggle('is-high', isHigh);
        mainRib.innerHTML = isHigh
            ? '<i class="fa-solid fa-gavel"></i><span><strong>编辑模式：指定后续方向</strong>。明确写出希望安排或调整的内容，导演会优先纳入后续规划；实际落笔仍会衔接既有事实、人物动机和因果。</span>'
            : '<i class="fa-solid fa-feather"></i><span><strong>读者模式：评论和提建议</strong>。可反馈哪里不满、后续想看什么、希望增加什么角色或补好前文；作者会参考，也可结合剧情节奏决定如何处理。</span>';
    }
    applyTabDots(modalRootEl, 'data-note-scope');
    modalRootEl.querySelectorAll('[data-note-weight]').forEach(btn => {
        const match = btn.dataset.noteWeight === curNote.weight;
        btn.classList.toggle('is-active', match && !isHigh);
        btn.classList.toggle('is-high-active', match && isHigh);
    });

    const isGlobalHigh = globalNote.weight === 'high';
    const ge = modalRootEl.querySelector('#st-gmdp-gnote-enable');
    const gt = modalRootEl.querySelector('#st-gmdp-gnote-text');
    showToggle(ge, globalNote.enabled);
    if (gt) {
        gt.classList.toggle('is-hidden', !globalNote.enabled);
        if (document.activeElement !== gt) gt.value = globalNote.content;
    }
    modalRootEl.querySelectorAll('[data-gnote-weight]').forEach(btn => {
        const match = btn.dataset.gnoteWeight === globalNote.weight;
        btn.classList.toggle('is-active', match && !isGlobalHigh);
        btn.classList.toggle('is-high-active', match && isGlobalHigh);
    });

    const prev = modalRootEl.querySelector('#st-gmdp-note-preview');
    if (prev) {
        const bundle = getEffectiveReaderNotes({ chatMetadata: ctx?.chatMetadata, settings: cfg });
        const preset = getActivePromptPreset(cfg);
        if (prevTitle) {
            prevTitle.textContent = bundle.items.length > 1
                ? '实际发送的双槽便签拼接预览（常驻 + 本轮）'
                : `实际发送的${bundle.anyHighWeight ? '高权重编辑指令' : '低权重读者便签'}拼接预览`;
        }
        prev.textContent = formatReaderFeedbackBlocks(bundle, {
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
    const staleWarn = modalRootEl.querySelector('#st-gmdp-preset-stale-warn');
    if (staleWarn) {
        const curSchema = Number(active.schemaVersion) || 1;
        const isStaleCustom = active.builtin !== true && curSchema < PRESET_SCHEMA_VERSION;
        staleWarn.classList.toggle('is-hidden', !isStaleCustom);
        if (isStaleCustom) {
            staleWarn.innerHTML = `<span>提醒：当前自定义预设副本基于旧版 schema v${curSchema}（内置最新版为 v${PRESET_SCHEMA_VERSION}）。副本不会被自动覆盖，如需新版规则可切换回原版，或直接基于新版另存一份干净副本。</span> <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-preset-clone-latest">基于新版另存副本</button>`;
            staleWarn.querySelector('#st-gmdp-preset-clone-latest')?.addEventListener('click', () => {
                const s = getSettings();
                const baseId = active.basedOnBuiltinId && resetBuiltinPresetById(active.basedOnBuiltinId)
                    ? active.basedOnBuiltinId
                    : 'full_serialized';
                const fresh = resetBuiltinPresetById(baseId);
                if (!fresh) return;
                const copy = clonePresetAsCustom(fresh, { suffix: `v${PRESET_SCHEMA_VERSION}新版副本`, basedOnBuiltinId: fresh.id });
                s.promptPresets.push(copy);
                s.activePresetId = copy.id;
                selectedModuleId = '';
                saveSettings();
                renderPresetsPane();
                showTopToast('ready', '已基于新版另存副本', copy.name, { autoHideMs: 2800 });
            });
        } else {
            staleWarn.innerHTML = '';
        }
    }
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
            { id: 'directorHeader', name: '后台大纲发给正文前的引导语' },
            { id: 'blueprintHeader', name: '单章细纲发给正文前的引导语' },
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
            const s = getSettings();
            if (modId === 'a_genre_craft_codex' || modId === 'b_genre_craft_codex') {
                s.enableGenreCraftCodex = checked;
                const active = getActivePromptPreset(s);
                if (active) {
                    for (const grp of ['stageA', 'stageB']) {
                        for (const mod of (active[grp] || [])) {
                            if (mod && (mod.id === 'a_genre_craft_codex' || mod.id === 'b_genre_craft_codex')) {
                                mod.enabled = checked;
                            }
                        }
                    }
                }
                saveSettings();
                renderOverviewAndOrb();
                renderPresetsPane();
                return;
            }
            const { preset: targetPreset } = ensureEditableActivePreset(s);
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
    const cfg = getSettings();
    const bd = document.createElement('div');
    bd.id = 'st-gmdp-confirm-backdrop';
    bd.className = cfg.theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark';
    bd.setAttribute('data-ui-style', normalizeUiStyle(cfg.uiStyle));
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
                    <select id="st-gmdp-bp-select">${bps.map(b => `<option value="${escapeHtml(b.key)}" ${b.key === selectedBlueprintKey ? 'selected' : ''}>#${b.userFloorIndex}楼 · ${b.blueprintText.length}字${b.manualEdited ? '（手改）' : ''}${Array.isArray(b.warnings) && b.warnings.length ? ` · ${b.warnings.length}项提醒` : ''}</option>`).join('')}</select>
                    ${Array.isArray(curBp?.warnings) && curBp.warnings.length > 0 ? `<div style="margin:4px 0;padding:5px 8px;border-left:2px solid var(--gmdp-warn);background:var(--gmdp-warn-soft, rgba(240,185,90,0.12));border-radius:0 6px 6px 0;font-size:11.5px;line-height:1.45;color:var(--gmdp-ink-2);"><b>提醒（${curBp.warnings.length}）：</b>${escapeHtml(curBp.warnings.join('；'))}</div>` : ''}
                    <textarea class="st-gmdp-textarea" id="st-gmdp-bp-editor">${escapeHtml(curBp?.blueprintText || '')}</textarea>
                    <div class="st-gmdp-btn-row">
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-primary st-gmdp-btn-sm" id="st-gmdp-save-bp">保存细纲修改</button>
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-copy-bp"><i class="fa-regular fa-copy"></i> 复制细纲</button>
                    </div>
                </div>
            `}
            ${snaps.length === 0 ? '<div class="st-gmdp-card-sub">当前聊天尚无大纲与点评记录。</div>' : `
                <div class="st-gmdp-field">
                    <label>Stage A · 大纲与点评记录 &lt;gm_director&gt;</label>
                    <select id="st-gmdp-snap-select">${snaps.map(s => `<option value="${escapeHtml(s.key)}" ${s.key === selectedSnapshotKey ? 'selected' : ''}>#${s.floorIndex}楼 · ${s.appealScore ?? '—'}/10 · ${escapeHtml(VERDICT_LABELS[s.verdict] || s.verdict)}${s.manualEdited ? '（手改）' : ''}</option>`).join('')}</select>
                    <textarea class="st-gmdp-textarea" id="st-gmdp-dir-editor">${escapeHtml(cur?.directorText || '')}</textarea>
                    <div class="st-gmdp-btn-row">
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-primary st-gmdp-btn-sm" id="st-gmdp-save-dir">保存导演笔记修改</button>
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-copy-dir"><i class="fa-regular fa-copy"></i> 复制导演笔记</button>
                    </div>
                </div>
                <div class="st-gmdp-field">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                        <label style="margin:0;">Layer 1 · &lt;director_audit&gt; 冷眼深审（0 字注入主模型）</label>
                        ${cur?.auditText ? '<button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-copy-audit"><i class="fa-regular fa-copy"></i> 复制深审</button>' : ''}
                    </div>
                    <pre class="st-gmdp-readonly-pre">${escapeHtml(cur?.auditText || '（无点评文本）')}</pre>
                </div>
                ${cur?.reasoningText ? `<details><summary style="cursor:pointer;font-size:12px;color:var(--gmdp-ink-dim);">展开 Stage A 原生思考链（${cur.reasoningText.length} 字）</summary><div style="margin-top:6px;display:flex;justify-content:flex-end;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-copy-reasoning"><i class="fa-regular fa-copy"></i> 复制思考链</button></div><pre class="st-gmdp-readonly-pre" style="margin-top:6px;">${escapeHtml(cur.reasoningText)}</pre></details>` : ''}
            `}
        </div>
    `;

    const copySpoilerText = async (label, raw) => {
        const text = String(raw || '');
        if (!text.trim()) {
            showTopToast('warn', `无可复制的${label}`, '', { autoHideMs: 1800 });
            return;
        }
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                showTopToast('ready', `已复制${label}`, `${text.length} 字`, { autoHideMs: 1800 });
                return;
            }
        } catch { /* fall through to manual dialog */ }
        showTextCopyDialog(`复制${label}`, '浏览器未允许自动写入剪贴板，请全选复制。', text);
    };

    area.querySelector('#st-gmdp-lock-btn')?.addEventListener('click', lockSpoilers);
    area.querySelector('#st-gmdp-bp-select')?.addEventListener('change', e => { selectedBlueprintKey = e.target.value; renderSpoilerArea(); });
    area.querySelector('#st-gmdp-snap-select')?.addEventListener('change', e => { selectedSnapshotKey = e.target.value; renderSpoilerArea(); });
    area.querySelector('#st-gmdp-copy-bp')?.addEventListener('click', () => {
        const ed = area.querySelector('#st-gmdp-bp-editor');
        void copySpoilerText('单章细纲', ed ? ed.value : curBp?.blueprintText);
    });
    area.querySelector('#st-gmdp-copy-dir')?.addEventListener('click', () => {
        const ed = area.querySelector('#st-gmdp-dir-editor');
        void copySpoilerText('导演笔记', ed ? ed.value : cur?.directorText);
    });
    area.querySelector('#st-gmdp-copy-audit')?.addEventListener('click', () => void copySpoilerText('冷眼深审', cur?.auditText));
    area.querySelector('#st-gmdp-copy-reasoning')?.addEventListener('click', () => void copySpoilerText('原生思考链', cur?.reasoningText));
    area.querySelector('#st-gmdp-save-bp')?.addEventListener('click', async () => {
        if (!curBp) return;
        const val = area.querySelector('#st-gmdp-bp-editor').value.trim();
        if (!val) return;
        saveBlueprint(ctx.chatMetadata, { ...curBp, blueprintText: val, manualEdited: true });
        await saveChatMeta();
        applyExtensionPrompt(null);
        renderSpoilerArea();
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
        renderSpoilerArea();
        showTopToast('ready', '已保存导演笔记手改', `#${cur.floorIndex}楼`, { autoHideMs: 2200 });
    });
}

function showSpoilerConfirm() {
    document.getElementById('st-gmdp-confirm-backdrop')?.remove();
    const cfg = getSettings();
    const bd = document.createElement('div');
    bd.id = 'st-gmdp-confirm-backdrop';
    bd.className = cfg.theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark';
    bd.setAttribute('data-ui-style', normalizeUiStyle(cfg.uiStyle));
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
    const cfg = getSettings();
    const bd = document.createElement('div');
    bd.id = 'st-gmdp-confirm-backdrop';
    bd.className = cfg.theme === 'light' ? 'st-gmdp-theme-light' : 'st-gmdp-theme-dark';
    bd.setAttribute('data-ui-style', normalizeUiStyle(cfg.uiStyle));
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
    const clone = deepClone(cfg);
    // Strip ALL API keys & custom headers before exporting!
    if (Array.isArray(clone.apiProfiles)) {
        clone.apiProfiles = clone.apiProfiles
            .filter(p => p && typeof p === 'object')
            .map(p => ({ ...p, apiKey: '', extraHeadersJson: '' }));
    }
    delete clone.apiKey;
    return JSON.stringify({ format: 'st-gm-director-settings', version: APP_VERSION, settings: clone }, null, 2);
}

const FLAVOR_COLORS = ['#d4af6f', '#60a5fa', '#34d399', '#f472b6', '#a78bfa', '#fb923c', '#38bdf8', '#facc15', '#fb7185', '#4ade80'];
let flavorSaveTimer = null;
let flavorSaveChatId = null;

function saveActiveFlavorProfile(nextProfile, scope = 'chat', { debounceMs = 0 } = {}) {
    const ctx = getContext();
    const norm = normalizeFlavorProfile(nextProfile);
    if (scope === 'global' || !ctx?.chatMetadata) {
        const s = getSettings();
        s.globalFlavorProfile = norm;
        saveSettings();
    } else {
        const store = ensureChatStore(ctx.chatMetadata);
        store.flavorProfile = norm;
        if (flavorSaveTimer) clearTimeout(flavorSaveTimer);
        if (debounceMs > 0) {
            const startChatId = ctx.chatId ?? null;
            flavorSaveChatId = startChatId;
            flavorSaveTimer = setTimeout(() => {
                flavorSaveTimer = null;
                const pendingChat = flavorSaveChatId;
                flavorSaveChatId = null;
                if ((getContext()?.chatId ?? null) === pendingChat) {
                    applyExtensionPrompt(null);
                    void saveChatMeta();
                }
            }, debounceMs);
            flavorSaveTimer?.unref?.();
        } else {
            flavorSaveChatId = null;
            applyExtensionPrompt(null);
            void saveChatMeta();
        }
    }
    if (scope === 'global' || !ctx?.chatMetadata) applyExtensionPrompt(null);
}

function flushFlavorSave() {
    if (!flavorSaveTimer) return;
    clearTimeout(flavorSaveTimer);
    flavorSaveTimer = null;
    const pendingChat = flavorSaveChatId;
    flavorSaveChatId = null;
    if ((getContext()?.chatId ?? null) === pendingChat) {
        applyExtensionPrompt(null);
        void saveChatMeta();
    }
}

function renderLoadBearingWallsUI() {
    if (!modalRootEl) return;
    const listEl = modalRootEl.querySelector('#st-gmdp-wall-list');
    if (!listEl) return;
    const ctx = getContext();
    const walls = getLoadBearingWalls(ctx);
    const rejected = ctx?.chatMetadata ? (ensureChatStore(ctx.chatMetadata).rejectedDrafts || []) : [];
    const wallHtml = walls.length === 0
        ? '<div class="st-gmdp-hint">暂未钉住常驻底线。用大白话写下你不想被改掉的规矩即可，哪怕触发「强制推倒重构」也不会丢。示例：① 保持慢热克制、别突然表白 ② 某重要角色绝不能写死 ③ 维持现实冷峻基调。</div>'
        : walls.map((w, i) => `
            <div class="st-gmdp-wall-item">
                <span><strong>常驻底线 #${i + 1}</strong> ${escapeHtml(String(w.text || w))}</span>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" data-wall-del="${i}">移除</button>
            </div>
        `).join('');
    const rejHtml = rejected.length === 0
        ? ''
        : `<div class="st-gmdp-hint" style="margin-top:6px;"><strong>被否掉的走向（${rejected.length}/5）：</strong></div>` + rejected.map((d, i) => {
            const st = evaluateRejectedDraftStatus(d, Array.isArray(ctx?.chat) ? ctx.chat : []);
            const body = typeof d === 'string' ? d : String(d.reason || d.summary || '').trim();
            const opacityStyle = st.active ? '' : 'opacity:0.65;';
            const tagColor = st.active ? 'var(--gmdp-ink-dim)' : '#c78c4e';
            return `
            <div class="st-gmdp-wall-item" style="align-items:flex-start;${opacityStyle}">
                <span style="flex:1;min-width:0;white-space:pre-wrap;word-break:break-word;"><strong>废案 #${i + 1}</strong> <small style="color:${tagColor};margin-right:4px;">[${escapeHtml(st.label)}]</small>${escapeHtml(body)}</span>
                <span style="display:inline-flex;gap:4px;flex-shrink:0;">
                    ${st.active ? '' : `<button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-rej-renew="${i}">续期</button>`}
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-rej-del="${i}">移除</button>
                </span>
            </div>`;
        }).join('');
    listEl.innerHTML = wallHtml + rejHtml;
    listEl.querySelectorAll('[data-wall-del]').forEach(btn => {
        btn.addEventListener('click', () => {
            const c = getContext(); if (!c?.chatMetadata) return;
            const store = ensureChatStore(c.chatMetadata);
            const idx = Number(btn.dataset.wallDel);
            store.loadBearingWalls = store.loadBearingWalls.filter((_, j) => j !== idx);
            void saveChatMeta();
            renderLoadBearingWallsUI();
        });
    });
    listEl.querySelectorAll('[data-rej-renew]').forEach(btn => {
        btn.addEventListener('click', () => {
            const c = getContext(); if (!c?.chatMetadata) return;
            const store = ensureChatStore(c.chatMetadata);
            const idx = Number(btn.dataset.rejRenew);
            const list = Array.isArray(store.rejectedDrafts) ? store.rejectedDrafts : [];
            if (list[idx] && typeof list[idx] === 'object') {
                const latestFloor = findLatestAssistantFloor(Array.isArray(c.chat) ? c.chat : []);
                list[idx] = {
                    ...list[idx],
                    floorIndex: latestFloor >= 0 ? latestFloor : 0,
                    ttlTurns: REJECTED_DRAFT_DEFAULT_TTL_TURNS,
                    at: Date.now(),
                };
                store.rejectedDrafts = list;
                void saveChatMeta();
                renderLoadBearingWallsUI();
            }
        });
    });
    listEl.querySelectorAll('[data-rej-del]').forEach(btn => {
        btn.addEventListener('click', () => {
            const c = getContext(); if (!c?.chatMetadata) return;
            const store = ensureChatStore(c.chatMetadata);
            const idx = Number(btn.dataset.rejDel);
            store.rejectedDrafts = (store.rejectedDrafts || []).filter((_, j) => j !== idx);
            void saveChatMeta();
            renderLoadBearingWallsUI();
        });
    });
}

function renderFlavorMixerPane() {
    if (!modalRootEl) return;
    const root = modalRootEl.querySelector('#st-gmdp-flavor-root');
    if (!root) return;
    const stageEl = modalRootEl.querySelector('.st-gmdp-stage');
    const prevStageScrollTop = stageEl ? stageEl.scrollTop : 0;
    const ctx = getContext();
    const profile = getActiveFlavorProfile(ctx, getSettings());
    const dims = listFlavorDimensions(profile);
    const budget = computePositiveBudgetUsage(profile);
    const posItems = dims.filter(d => d.value > 0).sort((a, b) => b.value - a.value);
    const barHtml = posItems.length > 0
        ? posItems.map((d, idx) => `<div class="st-gmdp-flavor-seg" style="width:${d.value}%;background:${FLAVOR_COLORS[idx % FLAVOR_COLORS.length]};" title="${escapeHtml(d.name)} +${d.value}%"></div>`).join('')
        : '';
    const compiledXml = compileFlavorProfileXml(profile);
    const flavorSlots = normalizeFlavorSlots(getSettings().flavorSlots);
    if (activeFlavorSlotIndex < 0 || activeFlavorSlotIndex >= FLAVOR_SLOT_COUNT) activeFlavorSlotIndex = 0;
    const selectedSlot = flavorSlots[activeFlavorSlotIndex] || null;
    const isRenamingAny = selectedSlot && renamingFlavorSlotIndex === activeFlavorSlotIndex;
    const slotChipsHtml = flavorSlots.map((slot, idx) => {
        const isDefaultName = slot && slot.name === `方案 ${idx + 1}`;
        const label = slot && !isDefaultName ? `${idx + 1}·${slot.name}` : String(idx + 1);
        const title = slot ? `${slot.name}（${summarizeFlavorSlot(slot, 3)}）${savingFlavorSlotMode ? ' — 点击覆盖保存' : ' — 点击直接应用'}` : `槽位 ${idx + 1}（空）${savingFlavorSlotMode ? ' — 点击存入' : ''}`;
        const cls = [
            'st-gmdp-flavor-slot-chip',
            slot ? 'is-filled' : '',
            idx === activeFlavorSlotIndex && !savingFlavorSlotMode ? 'is-selected' : '',
            savingFlavorSlotMode ? 'is-save-target' : '',
        ].filter(Boolean).join(' ');
        return `<button type="button" class="${cls}" data-flavor-slot-pick="${idx}" title="${escapeHtml(title)}">${escapeHtml(label)}</button>`;
    }).join('');

    const groupHtml = FLAVOR_GROUPS.map(g => {
        const items = dims.filter(d => d.group === g.id);
        if (g.id === 'custom' && items.length === 0) {
            return `<div class="st-gmdp-flavor-group-title">${escapeHtml(g.label)}</div><div class="st-gmdp-hint">暂无自定义风味，可在下方新增。</div>`;
        }
        return `
            <div class="st-gmdp-flavor-group-title">${escapeHtml(g.label)}</div>
            <div class="st-gmdp-flavor-list">
                ${items.map(d => {
                    const cls = d.value > 0 ? 'is-pos' : d.value < 0 ? 'is-neg' : '';
                    const isOpen = openFlavorDrawers.has(d.id);
                    const valLabel = d.value > 0 ? `+${d.value}%` : `${d.value}%`;
                    return `
                    <div class="st-gmdp-flavor-row ${cls} ${isOpen ? 'is-open' : ''}" data-flavor-row="${escapeHtml(d.id)}">
                        <div class="st-gmdp-flavor-row-top">
                            <span class="st-gmdp-flavor-name">${escapeHtml(d.name)}${d.isOverridden ? ' <span class="st-gmdp-pill">已改</span>' : ''}</span>
                            <input type="range" class="st-gmdp-flavor-slider" min="-100" max="100" step="5" value="${d.value}" data-flavor-slider="${escapeHtml(d.id)}" />
                            <span class="st-gmdp-flavor-val ${cls}" data-flavor-val="${escapeHtml(d.id)}">${valLabel}</span>
                            <div class="st-gmdp-btn-row" style="gap:4px;">
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-flavor-zero="${escapeHtml(d.id)}" title="归零">0</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-flavor-toggle="${escapeHtml(d.id)}">编辑提示词</button>
                                ${d.builtin ? '' : `<button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" data-flavor-del="${escapeHtml(d.id)}">删</button>`}
                            </div>
                        </div>
                        <div class="st-gmdp-flavor-drawer">
                            <label>正向风味注入指令（权重 > 0 时写入 &lt;story_flavor_profile&gt;，不影响 28 类剧作库）</label>
                            <textarea data-flavor-pos="${escapeHtml(d.id)}">${escapeHtml(d.positivePrompt)}</textarea>
                            <label>负向风味回避指令（权重 < 0 时写入 &lt;story_flavor_profile&gt;，≤-70 视作硬避雷并主动改道）</label>
                            <textarea data-flavor-neg="${escapeHtml(d.id)}">${escapeHtml(d.negativePrompt)}</textarea>
                            <div class="st-gmdp-btn-row" style="gap:6px;">
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" data-flavor-save-prompt="${escapeHtml(d.id)}">保存此项提示词</button>
                                ${d.builtin ? `<button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-flavor-reset-prompt="${escapeHtml(d.id)}">还原内置默认</button>` : ''}
                            </div>
                        </div>
                    </div>`;
                }).join('')}
            </div>`;
    }).join('');

    root.innerHTML = `
        <div class="st-gmdp-card-head">
            <span class="st-gmdp-card-title"><i class="fa-solid fa-wand-magic-sparkles"></i> 剧情调味台（-100 ~ 0 ~ +100）</span>
            <div class="st-gmdp-btn-row" style="gap:6px;">
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-flavor-save-global">存为全局默认</button>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-flavor-export">导出调味包</button>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-flavor-import">导入</button>
                <input type="file" id="st-gmdp-flavor-file" accept=".json,application/json" style="display:none;" />
            </div>
        </div>
        <div class="st-gmdp-flavor-budget">
            <div class="st-gmdp-flavor-budget-head">
                <span id="st-gmdp-flavor-budget-text">正向预算：已用 ${budget.used}% / 100%（剩余 ${budget.remaining}%）</span>
                <div class="st-gmdp-chip-row">
                    ${FLAVOR_PRESETS.map(p => `<button type="button" class="st-gmdp-chip-btn" data-flavor-preset="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`).join('')}
                </div>
            </div>
            <div class="st-gmdp-flavor-bar" id="st-gmdp-flavor-bar">${barHtml}</div>
            <div class="st-gmdp-flavor-hint" id="st-gmdp-flavor-hint">档位：+1~24% 轻点 ｜ +25~59% 协同偏向 ｜ 单项 ≥60% 或高预算领衔自动升为核心主调 ｜ ≤-70% 硬避雷改道（多风味自动融合协调，全 0 时 0 Token）。</div>
        </div>
        <div class="st-gmdp-flavor-slot-bar">
            <span class="st-gmdp-flavor-slot-label">${savingFlavorSlotMode ? '点槽存入：' : '方案槽：'}</span>
            <div class="st-gmdp-flavor-slot-chips">${slotChipsHtml}</div>
            <div class="st-gmdp-flavor-slot-tools">
                ${isRenamingAny
                    ? `<input type="text" class="st-gmdp-flavor-slot-rename-input" id="st-gmdp-flavor-slot-rename-input" maxlength="20" value="${escapeHtml(selectedSlot.name)}" placeholder="输入名称" />
                       <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" data-flavor-slot-rename-ok="${activeFlavorSlotIndex}">确定</button>
                       <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-flavor-slot-rename-cancel="1">取消</button>`
                    : `<button type="button" class="st-gmdp-btn st-gmdp-btn-sm ${savingFlavorSlotMode ? 'st-gmdp-btn-primary' : ''}" data-flavor-slot-save-mode="1">${savingFlavorSlotMode ? '取消保存' : '保存'}</button>
                       <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-flavor-slot-rename="${activeFlavorSlotIndex}" ${selectedSlot ? '' : 'disabled'} title="给当前选中的槽位命名">改名</button>
                       <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" data-flavor-slot-clear="${activeFlavorSlotIndex}" ${selectedSlot ? '' : 'disabled'} title="清空当前选中的槽位">清空</button>`
                }
            </div>
        </div>
        ${groupHtml}
        <div class="st-gmdp-divider"></div>
        <div class="st-gmdp-card-title" style="font-size:12.5px;">新增自定义风味</div>
        <div class="st-gmdp-field-grid">
            <div class="st-gmdp-field"><label>风味名称</label><input type="text" id="st-gmdp-flavor-new-name" placeholder="例如：克系未知恐惧 / 慢热师徒" /></div>
            <div class="st-gmdp-field"><label>操作</label><button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-flavor-add-custom">添加自定义项</button></div>
            <div class="st-gmdp-field st-gmdp-field-full"><label>正向指令（可选，留空自动生成模板）</label><input type="text" id="st-gmdp-flavor-new-pos" placeholder="描述该风格拉高时的具体剧作写法与边界" /></div>
            <div class="st-gmdp-field st-gmdp-field-full"><label>负向指令（可选，留空自动生成模板）</label><input type="text" id="st-gmdp-flavor-new-neg" placeholder="描述该风格拉低/拉黑时的回避边界" /></div>
        </div>
        <details style="margin-top:8px;">
            <summary id="st-gmdp-flavor-preview-summary" style="cursor:pointer;font-size:12px;color:var(--gmdp-ink-dim);">预览实际编译注入的 &lt;story_flavor_profile&gt;（${compiledXml.length} 字符）</summary>
            <pre id="st-gmdp-flavor-preview-pre" class="st-gmdp-readonly-pre" style="margin-top:6px;max-height:220px;overflow:auto;white-space:pre-wrap;">${escapeHtml(compiledXml || '（当前全为 0，0 Token 不注入）')}</pre>
        </details>
    `;

    const refreshBudgetVisual = (nextProf, clamped = false) => {
        const b = computePositiveBudgetUsage(nextProf);
        const bt = root.querySelector('#st-gmdp-flavor-budget-text');
        if (bt) bt.textContent = `正向预算：已用 ${b.used}% / 100%（剩余 ${b.remaining}%）`;
        const hint = root.querySelector('#st-gmdp-flavor-hint');
        if (hint) {
            hint.classList.toggle('is-warn', clamped);
            hint.textContent = clamped
                ? '正向预算已满 100%，先回调任意正向项即可继续分配。'
                : '档位：+1~24% 轻点 ｜ +25~59% 协同偏向 ｜ 单项 ≥60% 或高预算领衔自动升为核心主调 ｜ ≤-70% 硬避雷改道（多风味自动融合协调，全 0 时 0 Token）。';
        }
        const bar = root.querySelector('#st-gmdp-flavor-bar');
        if (bar) {
            const pList = listFlavorDimensions(nextProf).filter(x => x.value > 0).sort((a, z) => z.value - a.value);
            bar.innerHTML = pList.map((d, i) => `<div class="st-gmdp-flavor-seg" style="width:${d.value}%;background:${FLAVOR_COLORS[i % FLAVOR_COLORS.length]};" title="${escapeHtml(d.name)} +${d.value}%"></div>`).join('');
        }
        const liveXml = compileFlavorProfileXml(nextProf);
        const sumEl = root.querySelector('#st-gmdp-flavor-preview-summary');
        const preEl = root.querySelector('#st-gmdp-flavor-preview-pre');
        if (sumEl) sumEl.textContent = `预览实际编译注入的 <story_flavor_profile>（${liveXml.length} 字符）`;
        if (preEl) preEl.textContent = liveXml || '（当前全为 0，0 Token 不注入）';
    };

    root.querySelectorAll('[data-flavor-slider]').forEach(sl => {
        sl.addEventListener('input', () => {
            const id = sl.dataset.flavorSlider;
            const curProf = getActiveFlavorProfile(getContext(), getSettings());
            const res = setFlavorWeight(curProf, id, sl.value);
            sl.value = String(res.applied);
            const row = root.querySelector(`[data-flavor-row="${id}"]`);
            const valEl = root.querySelector(`[data-flavor-val="${id}"]`);
            const cls = res.applied > 0 ? 'is-pos' : res.applied < 0 ? 'is-neg' : '';
            if (row) { row.classList.toggle('is-pos', res.applied > 0); row.classList.toggle('is-neg', res.applied < 0); }
            if (valEl) { valEl.className = `st-gmdp-flavor-val ${cls}`; valEl.textContent = res.applied > 0 ? `+${res.applied}%` : `${res.applied}%`; }
            saveActiveFlavorProfile(res.profile, 'chat', { debounceMs: 280 });
            refreshBudgetVisual(res.profile, res.clamped);
        });
        sl.addEventListener('change', () => flushFlavorSave());
    });
    root.querySelectorAll('[data-flavor-zero]').forEach(btn => btn.addEventListener('click', () => {
        const res = setFlavorWeight(getActiveFlavorProfile(), btn.dataset.flavorZero, 0);
        saveActiveFlavorProfile(res.profile, 'chat');
        renderFlavorMixerPane();
    }));
    root.querySelectorAll('[data-flavor-preset]').forEach(btn => btn.addEventListener('click', () => {
        const next = applyFlavorPreset(getActiveFlavorProfile(), btn.dataset.flavorPreset);
        saveActiveFlavorProfile(next, 'chat');
        renderFlavorMixerPane();
    }));
    root.querySelectorAll('[data-flavor-slot-pick]').forEach(btn => btn.addEventListener('click', () => {
        flushFlavorSave();
        const idx = Number(btn.dataset.flavorSlotPick);
        const s = getSettings();
        activeFlavorSlotIndex = idx;
        if (savingFlavorSlotMode) {
            const had = Boolean(normalizeFlavorSlots(s.flavorSlots)[idx]);
            s.flavorSlots = saveFlavorSlot(s.flavorSlots, idx, getActiveFlavorProfile(getContext(), s));
            saveSettings();
            savingFlavorSlotMode = false;
            renamingFlavorSlotIndex = -1;
            renderFlavorMixerPane();
            const savedSlot = s.flavorSlots[idx];
            showTopToast('ready', had ? `已覆盖槽位 ${idx + 1}` : `已存入槽位 ${idx + 1}`, `${savedSlot?.name || `方案 ${idx + 1}`}：${summarizeFlavorSlot(savedSlot, 3)}`, { autoHideMs: 2200 });
            return;
        }
        const slot = normalizeFlavorSlots(s.flavorSlots)[idx];
        renamingFlavorSlotIndex = -1;
        if (!slot) {
            renderFlavorMixerPane();
            showTopToast('idle', `槽位 ${idx + 1} 还是空的`, '点「保存」再点此槽即可存入', { autoHideMs: 2000 });
            return;
        }
        saveActiveFlavorProfile(slot.profile, 'chat');
        renderFlavorMixerPane();
        showTopToast('ready', `已应用「${slot.name}」`, summarizeFlavorSlot(slot, 3), { autoHideMs: 2200 });
    }));
    root.querySelectorAll('[data-flavor-slot-save-mode]').forEach(btn => btn.addEventListener('click', () => {
        savingFlavorSlotMode = !savingFlavorSlotMode;
        renamingFlavorSlotIndex = -1;
        renderFlavorMixerPane();
    }));
    root.querySelectorAll('[data-flavor-slot-rename]').forEach(btn => btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.flavorSlotRename);
        if (!normalizeFlavorSlots(getSettings().flavorSlots)[idx]) return;
        savingFlavorSlotMode = false;
        renamingFlavorSlotIndex = idx;
        renderFlavorMixerPane();
        const inp = root.querySelector('#st-gmdp-flavor-slot-rename-input');
        if (inp) { inp.focus(); try { inp.select(); } catch { /* ignore */ } }
    }));
    const commitSlotRename = idx => {
        const inp = root.querySelector('#st-gmdp-flavor-slot-rename-input');
        const s = getSettings();
        s.flavorSlots = renameFlavorSlot(s.flavorSlots, idx, inp?.value ?? '');
        saveSettings();
        renamingFlavorSlotIndex = -1;
        renderFlavorMixerPane();
    };
    root.querySelectorAll('[data-flavor-slot-rename-ok]').forEach(btn => btn.addEventListener('click', () => {
        commitSlotRename(Number(btn.dataset.flavorSlotRenameOk));
    }));
    root.querySelectorAll('[data-flavor-slot-rename-cancel]').forEach(btn => btn.addEventListener('click', () => {
        renamingFlavorSlotIndex = -1;
        renderFlavorMixerPane();
    }));
    const renameInp = root.querySelector('#st-gmdp-flavor-slot-rename-input');
    if (renameInp) {
        renameInp.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commitSlotRename(renamingFlavorSlotIndex); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renamingFlavorSlotIndex = -1; renderFlavorMixerPane(); }
        });
    }
    root.querySelectorAll('[data-flavor-slot-clear]').forEach(btn => btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.flavorSlotClear);
        const s = getSettings();
        const prev = normalizeFlavorSlots(s.flavorSlots)[idx];
        if (!prev) return;
        s.flavorSlots = clearFlavorSlot(s.flavorSlots, idx);
        saveSettings();
        savingFlavorSlotMode = false;
        if (renamingFlavorSlotIndex === idx) renamingFlavorSlotIndex = -1;
        renderFlavorMixerPane();
        showTopToast('ready', `已清空槽位 ${idx + 1}`, `已移除「${prev.name}」`, { autoHideMs: 2000 });
    }));
    root.querySelectorAll('[data-flavor-toggle]').forEach(btn => btn.addEventListener('click', () => {
        const id = btn.dataset.flavorToggle;
        if (openFlavorDrawers.has(id)) openFlavorDrawers.delete(id);
        else openFlavorDrawers.add(id);
        root.querySelector(`[data-flavor-row="${id}"]`)?.classList.toggle('is-open', openFlavorDrawers.has(id));
    }));
    root.querySelectorAll('[data-flavor-save-prompt]').forEach(btn => btn.addEventListener('click', () => {
        const id = btn.dataset.flavorSavePrompt;
        const pos = root.querySelector(`[data-flavor-pos="${id}"]`)?.value ?? '';
        const neg = root.querySelector(`[data-flavor-neg="${id}"]`)?.value ?? '';
        const next = updateFlavorDimensionPrompt(getActiveFlavorProfile(), id, { positivePrompt: pos, negativePrompt: neg });
        saveActiveFlavorProfile(next, 'chat');
        showTopToast('ready', '已保存风味提示词', '下次推演与细纲即刻生效', { autoHideMs: 2200 });
        renderFlavorMixerPane();
    }));
    root.querySelectorAll('[data-flavor-reset-prompt]').forEach(btn => btn.addEventListener('click', () => {
        const next = resetFlavorDimensionPrompt(getActiveFlavorProfile(), btn.dataset.flavorResetPrompt);
        saveActiveFlavorProfile(next, 'chat');
        renderFlavorMixerPane();
    }));
    root.querySelectorAll('[data-flavor-del]').forEach(btn => btn.addEventListener('click', () => {
        const next = removeCustomFlavorDimension(getActiveFlavorProfile(), btn.dataset.flavorDel);
        saveActiveFlavorProfile(next, 'chat');
        renderFlavorMixerPane();
    }));
    root.querySelector('#st-gmdp-flavor-add-custom')?.addEventListener('click', () => {
        const name = root.querySelector('#st-gmdp-flavor-new-name')?.value || '';
        const pos = root.querySelector('#st-gmdp-flavor-new-pos')?.value || '';
        const neg = root.querySelector('#st-gmdp-flavor-new-neg')?.value || '';
        const res = addCustomFlavorDimension(getActiveFlavorProfile(), { name, positivePrompt: pos, negativePrompt: neg });
        if (res.error) { showTopToast('error', '添加失败', res.error, { autoHideMs: 2500 }); return; }
        saveActiveFlavorProfile(res.profile, 'chat');
        renderFlavorMixerPane();
    });
    root.querySelector('#st-gmdp-flavor-save-global')?.addEventListener('click', () => {
        saveActiveFlavorProfile(getActiveFlavorProfile(), 'global');
        showTopToast('ready', '已存为全局默认风味', '新聊天未单独调整时将沿用此配比', { autoHideMs: 2600 });
    });
    root.querySelector('#st-gmdp-flavor-export')?.addEventListener('click', () => {
        downloadFile(`gm-flavor-pack-${Date.now()}.json`, exportFlavorPackJson(getActiveFlavorProfile()));
    });
    root.querySelector('#st-gmdp-flavor-import')?.addEventListener('click', () => root.querySelector('#st-gmdp-flavor-file')?.click());
    root.querySelector('#st-gmdp-flavor-file')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        const startChatId = getContext()?.chatId ?? null;
        try {
            const rawText = await file.text();
            if ((getContext()?.chatId ?? null) !== startChatId) return;
            const prof = importFlavorPackJson(rawText);
            saveActiveFlavorProfile(prof, 'chat');
            renderFlavorMixerPane();
            showTopToast('ready', '调味包已导入', '已应用到当前聊天', { autoHideMs: 2400 });
        } catch (err) {
            showTopToast('error', '导入失败', String(err?.message || err), { autoHideMs: 3600 });
        } finally {
            e.target.value = '';
        }
    });
    if (stageEl && prevStageScrollTop > 0) stageEl.scrollTop = prevStageScrollTop;
}

// ==================== v2.5 Fate Cards Gacha (Collector-Grade Tarot UI) ====================
let fateCardsController = null;

function getFateCommittedWords(chat = [], cfg = getSettings()) {
    return countCommittedStoryWords(chat, cfg, {
        skipFirstMessage: cfg?.skipFirstMessage !== false,
        isIgnoredFloor: (msg, idx) => !isReadableNarrativeFloor(msg, idx, {
            skipFirstMessage: cfg?.skipFirstMessage !== false,
            includeHiddenNarrative: cfg?.includeHiddenNarrativeFloors !== false,
            filterSidestories: cfg?.filterSidestoryFloors !== false,
        }),
    });
}

function isBreathProtectedFloorForFate(msg, floorIndex = 1, cfg = getSettings()) {
    if (!msg || typeof msg !== 'object') return false;
    if (!isReadableNarrativeFloor(msg, floorIndex, {
        skipFirstMessage: cfg?.skipFirstMessage !== false,
        includeHiddenNarrative: cfg?.includeHiddenNarrativeFloors !== false,
        filterSidestories: cfg?.filterSidestoryFloors !== false,
    })) return true;
    if (classifyFloorNarrativeKind(msg, { enabled: cfg?.filterSidestoryFloors !== false }).freezeState) return true;
    return /\{回合结束\}|<battle_init>|<combat_route>|接吻|拥吻|交缠|床榻|喘息|情欲|告白/.test(String(msg.mes ?? ''));
}

function getFateCardsUI() {
    if (!fateCardsController) {
        fateCardsController = createFateCardsController({
            prefix: UI,
            getContext,
            getSettings,
            saveSettings,
            saveChatMeta,
            ensureChatStore,
            getModalRoot: () => modalRootEl,
            getActiveTab: () => activeTab,
            showTopToast,
            renderOverviewAndOrb,
            escapeHtml,
            renderParamHelpBtn,
            showSettledAnchors: false,
            getCommittedWords: getFateCommittedWords,
            getCodex: () => {
                const s = getSettings();
                s.fateCodex = ensureFateCodex(s.fateCodex);
                return s.fateCodex;
            },
            saveCodex: nextCodex => {
                const s = getSettings();
                s.fateCodex = ensureFateCodex(nextCodex);
                saveSettings();
            },
            onJumpToAccrualSettings: () => {
                const advBtn = modalRootEl?.querySelector(`[data-tab="settings"], .${UI}-tab[data-tab="settings"]`);
                advBtn?.click?.();
                setTimeout(() => {
                    const el = modalRootEl?.querySelector(`#${UI}-fate-adv-card`) || modalRootEl?.querySelector(`#${UI}-fate-adv-body`);
                    if (el) {
                        const stage = modalRootEl?.querySelector(`.${UI}-stage`);
                        if (stage && typeof el.getBoundingClientRect === 'function' && typeof stage.getBoundingClientRect === 'function') {
                            const eRect = el.getBoundingClientRect();
                            const sRect = stage.getBoundingClientRect();
                            const nextTop = Math.max(0, Math.min(Math.max(0, stage.scrollHeight - stage.clientHeight), stage.scrollTop + (eRect.top - sRect.top) - Math.max(0, (stage.clientHeight - eRect.height) / 2)));
                            if (typeof stage.scrollTo === 'function') stage.scrollTo({ top: nextTop, behavior: 'smooth' });
                            else stage.scrollTop = nextTop;
                        }
                        el.classList?.remove('is-flash-target');
                        void el.offsetWidth;
                        el.classList?.add('is-flash-target');
                        setTimeout(() => el.classList?.remove('is-flash-target'), 1400);
                    }
                }, 60);
            },
        });
    }
    return fateCardsController;
}

function isFateFreeModeActive(cfg = getSettings()) {
    return getFateCardsUI().isFreeModeActive(cfg);
}

function getFateChargeDotVisible(ctx = getContext(), cfg = getSettings()) {
    return getFateCardsUI().getChargeDotVisible(ctx, cfg);
}

function updateFateNavDot() {
    getFateCardsUI().updateNavDot();
}

function renderFateUnlockSettingsCard() {
    getFateCardsUI().renderUnlockSettingsCard();
}

function renderFateCardsPane() {
    getFateCardsUI().renderPane();
}

function renderDicePane() {
    if (!modalRootEl) return;
    const root = modalRootEl.querySelector('#st-gmdp-dice-root');
    if (!root) return;
    const ctx = getContext();
    const cfg = getSettings();
    const store = ctx?.chatMetadata ? ensureChatStore(ctx.chatMetadata) : null;
    const pendingBatch = store?.blindBeatPending;
    const volState = store?.volumeState;
    const customList = parseCustomSeedBank(cfg.customBeatSeedsText || '');
    const mode = ['off', 'prob', 'every_n'].includes(String(cfg.blindBeatMode || 'off')) ? String(cfg.blindBeatMode || 'off') : 'off';
    const modeIdx = mode === 'prob' ? 1 : mode === 'every_n' ? 2 : 0;
    const batchSize = Number(cfg.blindBeatBatchSize) === 10 ? 10 : 5;
    const modeLabel = mode === 'prob'
        ? `按概率抽（${cfg.blindBeatProb ?? 30}%）`
        : mode === 'every_n'
            ? `每 ${cfg.blindBeatInterval ?? 3} 轮抽一次`
            : '已关闭';
    const volStatusText = cfg.volumeArcAutoEnabled
        ? (volState?.arcSeed
            ? `当前已锁定：第 ${volState.volumeNumber || 1} 卷${volState.volumeTitle ? `《${escapeHtml(volState.volumeTitle)}》` : ''} · 阶段：${escapeHtml(volState.phase || '起势')}（内容隐藏防剧透）`
            : '已开启：下一轮后台更新大纲时，会自动为你悄悄挑 1 套第 1 卷大方向（内容隐藏防剧透）')
        : '当前已关闭：剧情完全自由发展，不预设整卷冲突大框架。';

    const switchHtml = (id, checked, label, helpKey = '') => `
        <span style="display:inline-flex;align-items:center;gap:6px;">
            <label class="st-gmdp-switch">
                <input type="checkbox" id="${id}" ${checked ? 'checked' : ''} />
                <span class="st-gmdp-switch-track"><span class="st-gmdp-switch-knob"></span></span>
                <span>${label}</span>
            </label>
            ${helpKey ? renderParamHelpBtn(helpKey) : ''}
        </span>
    `;

    root.innerHTML = `
        <div class="st-gmdp-card-head">
            <span class="st-gmdp-card-title"><i class="fa-solid fa-dice"></i> 破壁骰子（4 块独立玩法 · 默认不剧透 · 不合适就跳过）</span>
            <div class="st-gmdp-btn-row">
                <span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-instant-shift-btn" ${instantShiftInFlight ? 'disabled' : ''} title="只围绕眼前正在发生的对话/战斗/约会出 3 个小变数，用完即丢不开新线">⚡ 就眼前这幕给个小变数</button>${renderParamHelpBtn('instantShift')}</span>
            </div>
        </div>
        <div class="st-gmdp-dice-stack">
            <!-- Sub-card 1: Near-scene random twists -->
            <div class="st-gmdp-dice-subcard">
                <div class="st-gmdp-dice-subcard-head">
                    <span class="st-gmdp-dice-subcard-title"><i class="fa-solid fa-sparkles"></i> 身边眼前 · 每章随机小变化 ${renderParamHelpBtn('blindBeatMode')}</span>
                    <div class="st-gmdp-seg-sliding" id="st-gmdp-dice-mode-seg" style="--seg-idx:${modeIdx};" role="radiogroup" aria-label="每章随机小变化开关">
                        <span class="st-gmdp-seg-thumb" aria-hidden="true"></span>
                        <button type="button" class="st-gmdp-seg-btn ${mode === 'off' ? 'is-active' : ''}" data-dice-mode="off">关闭</button>
                        <button type="button" class="st-gmdp-seg-btn ${mode === 'prob' ? 'is-active' : ''}" data-dice-mode="prob">按概率抽</button>
                        <button type="button" class="st-gmdp-seg-btn ${mode === 'every_n' ? 'is-active' : ''}" data-dice-mode="every_n">每几轮抽</button>
                    </div>
                </div>
                <div class="st-gmdp-hint">只围绕<strong>眼前的你和身边人</strong>制造小波折（直接影响下一章细纲），不会凭空扯远方新闻。当前状态：<strong id="st-gmdp-dice-mode-label">${modeLabel}</strong></div>
                <div class="st-gmdp-field-grid-3" id="st-gmdp-dice-mode-params" style="gap:8px;${mode === 'off' ? 'display:none;' : ''}">
                    <div class="st-gmdp-field" id="st-gmdp-dice-prob-wrap" style="${mode === 'prob' ? '' : 'display:none;'}">
                        <label>每轮触发概率（%）</label>
                        <input type="number" id="st-gmdp-dice-blind-prob" min="5" max="100" step="5" value="${cfg.blindBeatProb ?? 30}" />
                    </div>
                    <div class="st-gmdp-field" id="st-gmdp-dice-interval-wrap" style="${mode === 'every_n' ? '' : 'display:none;'}">
                        <label>每隔几轮抽一次</label>
                        <input type="number" id="st-gmdp-dice-blind-interval" min="1" max="20" step="1" value="${cfg.blindBeatInterval ?? 3}" />
                    </div>
                    <div class="st-gmdp-field">
                        <label>每次先抽几条备选（合适用1条，不合适全跳）</label>
                        <select id="st-gmdp-dice-blind-batch">
                            <option value="5" ${batchSize === 5 ? 'selected' : ''}>一次抽 5 条（克制）</option>
                            <option value="10" ${batchSize === 10 ? 'selected' : ''}>一次抽 10 条（选择宽）</option>
                        </select>
                    </div>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                    ${switchHtml('st-gmdp-dice-allow-crisis', Boolean(cfg.blindBeatAllowCrisis), '有征兆时允许突发危机 / 两难', 'blindBeatAllowCrisis')}
                    <div class="st-gmdp-btn-row" style="gap:6px;">
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-blind-roll-now">🎲 现在先抽一批（${batchSize} 条 · 0 API）</button>
                        ${pendingBatch?.candidates?.length ? `<button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-blind-clear">撤掉这批备选</button>` : ''}
                    </div>
                </div>
                ${pendingBatch?.candidates?.length ? `<div class="st-gmdp-warn-note">🔒 已提前抽好 <strong>${pendingBatch.candidates.length} 条</strong>备选（隐藏防剧透），下一次排细纲时会挑 0~1 条顺势结合剧情，都不搭就跳过。</div>` : ''}
                <details style="margin-top:2px;">
                    <summary style="cursor:pointer;font-size:12px;color:var(--gmdp-ink-dim);">自己加几条随机小变化（可选 · 已识别 ${customList.length} 条）</summary>
                    <div class="st-gmdp-field" style="margin-top:6px;">
                        <textarea id="st-gmdp-dice-custom-seeds" rows="4" placeholder="每行写一条「标题：内容」&#10;例如：失约的接头人：约好的熟人临时没来，只留下一张揉皱的字条">${escapeHtml(cfg.customBeatSeedsText || '')}</textarea>
                        <div class="st-gmdp-btn-row" style="margin-top:6px;">
                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-dice-save-custom">保存自定义内容</button>
                        </div>
                    </div>
                </details>
            </div>

            <!-- Sub-card 2: External world (unrelated to user) -->
            <div class="st-gmdp-dice-subcard">
                <div class="st-gmdp-dice-subcard-head">
                    <span class="st-gmdp-dice-subcard-title"><i class="fa-solid fa-earth-asia"></i> 外面世界 · 后台随机</span>
                    <span class="st-gmdp-pill">和你无关 · 藏后台慢慢演</span>
                </div>
                <div class="st-gmdp-hint">跟上面的「身边眼前」完全分开：只管<strong>与你无关的外部世界</strong>（远 / 中 / 近都有，大事小事都有），绝不刷路人八卦，等你自己撞上物价、信件或走到那儿再发现。</div>
                <div class="st-gmdp-dice-switch-row">
                    <div class="st-gmdp-dice-switch-box">
                        ${switchHtml('st-gmdp-entropy-dice', cfg.enableWorldEntropyDice !== false, '外部势力随机输赢', 'enableWorldEntropyDice')}
                        <div class="st-gmdp-hint">默认开 · 外面的势力自己有输有赢有僵持，不总顺着剧本拐，不碰你和战斗。</div>
                    </div>
                    <div class="st-gmdp-dice-switch-box">
                        ${switchHtml('st-gmdp-macro-vortex', cfg.macroVortexSeedEnabled === true, '外部世界随机事件', 'macroVortexSeedEnabled')}
                        <div class="st-gmdp-hint">默认关 · 300 条远/中/近大小事（战乱/政局/商贸/组织/文化/灾异/背叛/丑闻/暗面），优先读 MVU 时间差、藏后台演化。</div>
                    </div>
                </div>
                <div class="st-gmdp-field">
                    <label>远方消息传多慢 ${renderParamHelpBtn('commEra')}</label>
                    <select id="st-gmdp-comm-era">
                        ${Object.values(COMM_ERAS).map(e => `<option value="${e.id}" ${getActiveCommEra(ctx, cfg) === e.id ? 'selected' : ''}>${escapeHtml(e.label)}</option>`).join('')}
                    </select>
                </div>
            </div>

            <!-- Sub-card 3: Volume outline draw -->
            <div class="st-gmdp-dice-subcard">
                <div class="st-gmdp-dice-subcard-head">
                    <span class="st-gmdp-dice-subcard-title"><i class="fa-solid fa-book-open"></i> 整卷大纲抽签 ${renderParamHelpBtn('volumeArcAutoEnabled')}</span>
                    ${switchHtml('st-gmdp-dice-vol-arc', Boolean(cfg.volumeArcAutoEnabled), '开启整卷大纲抽签')}
                </div>
                <div class="st-gmdp-hint"><strong>功能说明：</strong>从 100 套不写死具体情节的冲突框架里，后台挑选 1 套作为本卷大方向，避免长篇散架；不剧透，也不强制剧情路线。<br/><strong>换卷方式：</strong>本卷完结后才切换下一卷；删楼自动回退；随时可点下方按钮重抽候选。</div>
                <div class="st-gmdp-dice-switch-row" style="align-items:center;">
                    <div class="st-gmdp-dice-switch-box">
                        ${switchHtml('st-gmdp-dice-allow-special', Boolean(cfg.arcAllowSpecialMechanic), '允许脑洞设定（循环 / 失忆等）', 'arcAllowSpecialMechanic')}
                        <div class="st-gmdp-hint">默认关 · 只抽写实通用套路；玩奇幻、循环、规则怪谈再打开。</div>
                    </div>
                    <div class="st-gmdp-dice-switch-box" style="justify-content:center;gap:6px;">
                        <div class="st-gmdp-hint" style="margin:0;">${volStatusText}</div>
                        <div><button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-dice-vol-reroll">换一批 5 条候选</button></div>
                    </div>
                </div>
            </div>

            <!-- Sub-card 4: Active thread focus -->
            <div class="st-gmdp-dice-subcard">
                <div class="st-gmdp-dice-subcard-head">
                    <span class="st-gmdp-dice-subcard-title"><i class="fa-solid fa-route"></i> 主动追一条线（怕跑偏时填） ${renderParamHelpBtn('trackedThread')}</span>
                    ${store?.trackedThread ? `<span class="st-gmdp-pill">${store.trackedThread.status === 'active' ? `进行中 ${Number(store.trackedThread.turnsElapsed) || 0}/${store.trackedThread.targetTurns || 4}` : store.trackedThread.status === 'paused' ? '已暂停' : '已收束'}</span>` : ''}
                </div>
                <div class="st-gmdp-hint">想盯紧某个钩子就写在这里连追 3~5 章，中途想拐弯随时暂停或放弃；留空就完全不插手。</div>
                <div class="st-gmdp-thread-row">
                    <input type="text" id="st-gmdp-thread-goal" placeholder="例如：查清那枚旧徽章到底是谁塞进背包的" value="${escapeHtml(store?.trackedThread?.goal || '')}" style="flex:1 1 200px;" />
                    <select id="st-gmdp-thread-turns" style="width:92px;">
                        <option value="3" ${(Number(store?.trackedThread?.targetTurns) || 4) === 3 ? 'selected' : ''}>3 章</option>
                        <option value="4" ${(Number(store?.trackedThread?.targetTurns) || 4) === 4 ? 'selected' : ''}>4 章</option>
                        <option value="5" ${(Number(store?.trackedThread?.targetTurns) || 4) === 5 ? 'selected' : ''}>5 章</option>
                    </select>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-thread-lock">锁定追线</button>
                    ${store?.trackedThread?.status === 'active' ? '<button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-thread-pause">暂停</button>' : ''}
                    ${store?.trackedThread?.status === 'paused' ? '<button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-thread-resume">恢复</button>' : ''}
                    ${store?.trackedThread ? '<button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-thread-clear">放弃</button>' : ''}
                </div>
            </div>
        </div>
    `;

    // Sliding 3-way snap toggle: update DOM in-place so the thumb glides smoothly!
    const segEl = root.querySelector('#st-gmdp-dice-mode-seg');
    const modeParamsEl = root.querySelector('#st-gmdp-dice-mode-params');
    const probWrap = root.querySelector('#st-gmdp-dice-prob-wrap');
    const intervalWrap = root.querySelector('#st-gmdp-dice-interval-wrap');
    const modeLabelEl = root.querySelector('#st-gmdp-dice-mode-label');
    const syncDiceModeLabel = (s) => {
        if (!modeLabelEl) return;
        modeLabelEl.textContent = s.blindBeatMode === 'prob'
            ? `按概率抽（${s.blindBeatProb ?? 30}%）`
            : s.blindBeatMode === 'every_n'
                ? `每 ${s.blindBeatInterval ?? 3} 轮抽一次`
                : '已关闭';
    };
    segEl?.querySelectorAll('[data-dice-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            const nextMode = ['off', 'prob', 'every_n'].includes(btn.dataset.diceMode) ? btn.dataset.diceMode : 'off';
            const s = getSettings();
            s.blindBeatMode = nextMode;
            s.blindBeatSeedMode = 'character_micro';
            saveSettings();
            const nextIdx = nextMode === 'prob' ? 1 : nextMode === 'every_n' ? 2 : 0;
            segEl.style.setProperty('--seg-idx', String(nextIdx));
            segEl.querySelectorAll('[data-dice-mode]').forEach(b => b.classList.toggle('is-active', b.dataset.diceMode === nextMode));
            if (modeParamsEl) modeParamsEl.style.display = nextMode === 'off' ? 'none' : '';
            if (probWrap) probWrap.style.display = nextMode === 'prob' ? '' : 'none';
            if (intervalWrap) intervalWrap.style.display = nextMode === 'every_n' ? '' : 'none';
            syncDiceModeLabel(s);
            renderOverviewAndOrb();
        });
    });
    root.querySelector('#st-gmdp-dice-blind-prob')?.addEventListener('change', e => {
        const s = getSettings();
        s.blindBeatProb = Math.max(5, Math.min(100, Math.round(Number(e.target.value) || 30)));
        saveSettings();
        syncDiceModeLabel(s);
        renderOverviewAndOrb();
    });
    root.querySelector('#st-gmdp-dice-blind-interval')?.addEventListener('change', e => {
        const s = getSettings();
        s.blindBeatInterval = Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 3)));
        saveSettings();
        syncDiceModeLabel(s);
    });
    root.querySelector('#st-gmdp-dice-blind-batch')?.addEventListener('change', e => {
        const s = getSettings();
        s.blindBeatBatchSize = Number(e.target.value) === 10 ? 10 : 5;
        saveSettings();
        const rollBtn = root.querySelector('#st-gmdp-blind-roll-now');
        if (rollBtn) rollBtn.textContent = `🎲 现在先抽一批（${s.blindBeatBatchSize} 条 · 0 API）`;
        renderOverviewAndOrb();
    });
    root.querySelector('#st-gmdp-dice-allow-crisis')?.addEventListener('change', e => {
        const s = getSettings();
        s.blindBeatAllowCrisis = Boolean(e.target.checked);
        saveSettings();
    });
    root.querySelector('#st-gmdp-entropy-dice')?.addEventListener('change', e => {
        const s = getSettings();
        s.enableWorldEntropyDice = Boolean(e.target.checked);
        saveSettings();
        renderOverviewAndOrb();
    });
    root.querySelector('#st-gmdp-macro-vortex')?.addEventListener('change', e => {
        const s = getSettings();
        s.macroVortexSeedEnabled = Boolean(e.target.checked);
        saveSettings();
        renderOverviewAndOrb();
    });
    root.querySelector('#st-gmdp-comm-era')?.addEventListener('change', e => {
        const val = isOwnCommEra(e.target.value) ? e.target.value : 'auto';
        const s = getSettings();
        s.commEra = val;
        saveSettings();
        const c = getContext();
        if (c?.chatMetadata) { ensureChatStore(c.chatMetadata).commEra = val; void saveChatMeta(); }
    });
    root.querySelector('#st-gmdp-dice-allow-special')?.addEventListener('change', e => {
        const s = getSettings();
        s.arcAllowSpecialMechanic = Boolean(e.target.checked);
        saveSettings();
    });
    root.querySelector('#st-gmdp-dice-vol-arc')?.addEventListener('change', e => {
        const s = getSettings();
        s.volumeArcAutoEnabled = Boolean(e.target.checked);
        saveSettings();
        if (s.volumeArcAutoEnabled) ensureOrAdvanceVolumeArc(getContext(), s);
        setTimeout(() => { renderDicePane(); renderOverviewAndOrb(); }, 200);
    });
    root.querySelector('#st-gmdp-dice-vol-reroll')?.addEventListener('click', () => {
        const s = getSettings();
        s.volumeArcAutoEnabled = true;
        saveSettings();
        ensureOrAdvanceVolumeArc(getContext(), s, { forceReroll: true });
        showTopToast('ready', '已悄悄重抽本卷大方向', '内容隐藏防剧透，会在后续后台大纲生效', { autoHideMs: 2600 });
        renderDicePane();
        renderOverviewAndOrb();
    });
    root.querySelector('#st-gmdp-blind-roll-now')?.addEventListener('click', () => {
        const c = getContext(); if (!c?.chatMetadata) return;
        const s = getSettings();
        const st = ensureChatStore(c.chatMetadata);
        const count = Number(s.blindBeatBatchSize) === 10 ? 10 : 5;
        const candidates = drawBlindSeedBatch({
            pool: 'beat',
            count,
            customSeeds: parseCustomSeedBank(s.customBeatSeedsText || ''),
            flavorWeights: getActiveFlavorProfile(c, s)?.weights || {},
            recentIds: st.seedHistory?.beatIds || [],
            seedMode: 'character_micro',
            allowCrisisGated: Boolean(s.blindBeatAllowCrisis),
        });
        st.blindBeatPending = { candidates, seedMode: 'character_micro', createdAt: Date.now() };
        void saveChatMeta();
        showTopToast('ready', `已提前抽好 ${candidates.length} 条备选（0 API）`, '隐藏防剧透，下轮细纲会挑 0~1 条自然融入', { autoHideMs: 2800 });
        renderDicePane();
    });
    root.querySelector('#st-gmdp-blind-clear')?.addEventListener('click', () => {
        const c = getContext(); if (!c?.chatMetadata) return;
        ensureChatStore(c.chatMetadata).blindBeatPending = null;
        void saveChatMeta();
        renderDicePane();
    });
    root.querySelector('#st-gmdp-dice-save-custom')?.addEventListener('click', () => {
        const val = String(root.querySelector('#st-gmdp-dice-custom-seeds')?.value || '');
        const s = getSettings();
        s.customBeatSeedsText = val;
        saveSettings();
        const parsed = parseCustomSeedBank(val);
        showTopToast('ready', `已保存自定义小变化（${parsed.length} 条）`, '下次抽备选时会一起混入候选', { autoHideMs: 2400 });
        renderDicePane();
    });
    root.querySelector('#st-gmdp-instant-shift-btn')?.addEventListener('click', async () => {
        if (instantShiftInFlight) return;
        const c = getContext();
        const s = getSettings();
        if (!c?.chatMetadata) return;
        const targetChatId = c.chatId;
        const btn = root.querySelector('#st-gmdp-instant-shift-btn');
        const prof = resolveApiProfile(requestSettings(c, s), s.activeProfileId);
        if (!normalizeBaseUrl(prof.apiUrl) || !prof.model) {
            showTopToast('error', '请先配置 API', '在「接口与高级」填好 Base URL 和模型', { autoHideMs: 3000 });
            return;
        }
        const existingTurnBefore = getChatReaderNoteSlots(c.chatMetadata).turn;
        const needsOverwriteConfirm = note => note?.enabled && note.content?.trim();
        let overwriteConfirmed = false;
        if (needsOverwriteConfirm(existingTurnBefore)) {
            const label = existingTurnBefore.weight === 'high' ? '本轮高权重编辑指令' : '本轮读者便签';
            if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                && !window.confirm(`当前「本轮微调」槽已有「${label}」生效。\n用「即时小变数」写入会替换本轮槽内容（不会影响常驻便签），确认替换吗？`)) {
                return;
            }
            overwriteConfirmed = true;
        }
        const chatArr = Array.isArray(c.chat) ? c.chat : [];
        const latestAsst = String([...chatArr].reverse().find(m => m && !m.is_user && !m.is_system)?.mes || '');
        const latestUser = String([...chatArr].reverse().find(m => m && m.is_user)?.mes || '');
        const msgs = buildInstantShiftMessages({
            recentProse: latestAsst,
            userInput: latestUser,
            flavorProfileXml: getActiveFlavorXml(c, s),
        });
        instantShiftInFlight = true;
        if (btn) btn.disabled = true;
        showTopToast('running', '即时小变数生成中…', '仅锁眼前场景，不另开支线');
        try {
            const res = await callDirectorWithRetry(
                { ...prof, stream: false, autoRetryCount: 0, maxTokens: 4000, timeoutSec: s.timeoutSec, temperature: 0.9, compatAcuMark: s.compatAcuMark, useIsolatedWorker: s.useIsolatedWorker },
                msgs,
                {
                    getRequestHeaders: c.getRequestHeaders,
                    validateAndParse: text => parseInspirationDiceResponse(text),
                },
            );
            const liveCtx = getContext();
            if (!liveCtx?.chatMetadata || liveCtx.chatId !== targetChatId) return;
            const cards = res.parsed?.cards || [];
            if (cards.length > 0) {
                const existingTurnAfter = getChatReaderNoteSlots(liveCtx.chatMetadata).turn;
                if (!overwriteConfirmed && needsOverwriteConfirm(existingTurnAfter)) {
                    const label = existingTurnAfter.weight === 'high' ? '本轮高权重编辑指令' : '本轮读者便签';
                    if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                        && !window.confirm(`生成期间检测到新的「${label}」，确认替换本轮槽吗（不影响常驻便签）？`)) {
                        return;
                    }
                }
                const pick = cards[0];
                saveChatReaderNoteSlot(liveCtx.chatMetadata, 'turn', { enabled: true, weight: 'low', content: `【眼前即时小变数 · 仅本轮参考】${pick.title}：${pick.entry}` });
                void saveChatMeta();
                applyExtensionPrompt(null);
                renderReaderNoteViews();
                showTopToast('ready', `已挂上即时小变数：${pick.title}`, '已写入「本轮微调」槽（用完自动清，常驻便签不受影响）', { autoHideMs: 3600 });
            }
        } catch (err) {
            showTopToast('error', '即时小变数失败', String(err?.message || err).slice(0, 80), { autoHideMs: 4000 });
        } finally {
            instantShiftInFlight = false;
            if (btn) btn.disabled = false;
        }
    });
    root.querySelector('#st-gmdp-thread-lock')?.addEventListener('click', () => {
        const c = getContext(); if (!c?.chatMetadata) return;
        const goal = String(root.querySelector('#st-gmdp-thread-goal')?.value || '').trim();
        if (!goal) { showTopToast('error', '请先填想追的线', '用一句话写下想锁定追 3~5 章的钩子', { autoHideMs: 2600 }); return; }
        const targetTurns = Number(root.querySelector('#st-gmdp-thread-turns')?.value) || 4;
        const st = ensureChatStore(c.chatMetadata);
        const latestAsstFloor = findLatestAssistantFloor(Array.isArray(c.chat) ? c.chat : []);
        const lockedAtFloor = latestAsstFloor >= 0 ? latestAsstFloor : Math.max(0, (Array.isArray(c.chat) ? c.chat.length : 1) - 1);
        st.trackedThread = { goal: goal.slice(0, 140), status: 'active', turnsElapsed: 0, targetTurns, completionToken: '', lockedAtFloor, createdAt: Date.now() };
        void saveChatMeta(); renderDicePane();
        showTopToast('ready', `已锁定追线（${targetTurns} 章）`, goal.slice(0, 40), { autoHideMs: 2600 });
    });
    root.querySelector('#st-gmdp-thread-pause')?.addEventListener('click', () => {
        const c = getContext(); if (!c?.chatMetadata) return;
        const st = ensureChatStore(c.chatMetadata);
        if (st.trackedThread) st.trackedThread.status = 'paused';
        void saveChatMeta(); renderDicePane();
    });
    root.querySelector('#st-gmdp-thread-resume')?.addEventListener('click', () => {
        const c = getContext(); if (!c?.chatMetadata) return;
        const st = ensureChatStore(c.chatMetadata);
        if (st.trackedThread) st.trackedThread.status = 'active';
        void saveChatMeta(); renderDicePane();
    });
    root.querySelector('#st-gmdp-thread-clear')?.addEventListener('click', () => {
        const c = getContext(); if (!c?.chatMetadata) return;
        ensureChatStore(c.chatMetadata).trackedThread = null;
        void saveChatMeta(); renderDicePane();
    });
}

const wbIndexUiState = {
    kindFilter: 'all',
    search: '',
    pageSize: 120,
    running: false,
    abortCtrl: null,
    progressChars: {},
    lastRenderAt: 0,
    adv1Open: false,
    adv2Open: false,
    syncKey: '',
    syncing: false,
    diff: null,
};

function getWbIndexHeaders(ctx) {
    return typeof ctx?.getRequestHeaders === 'function' ? ctx.getRequestHeaders() : { 'Content-Type': 'application/json' };
}

function getWbIndexScopeForContext(ctx, cfg) {
    const includeGlobal = Boolean(cfg?.wbIndexIncludeGlobalBooks);
    const includeDisabled = Boolean(cfg?.wbIndexIncludeDisabled);
    const bookNames = resolveBoundCharacterWorldbookNames(ctx, {
        includeCharacterBound: true,
        extraWorldbookNames: includeGlobal && Array.isArray(cfg?.extraWorldbookNames) ? cfg.extraWorldbookNames : [],
    });
    const scopeKey = computeWbIndexScopeKey(bookNames, { includeDisabled, includeBlue: false });
    return { bookNames, scopeKey, includeGlobal, includeDisabled };
}

function applySharedWbIndexToStore(store, shared) {
    if (!store || !shared || !Array.isArray(shared.items)) return false;
    const keepPinned = Array.isArray(store.wbIndex?.pinnedKeys) ? store.wbIndex.pinnedKeys : [];
    const present = new Set(shared.items.map(it => String(it.keyId || wbItemKey(it))));
    store.wbIndex = {
        ...createEmptyWbIndexState(),
        ...JSON.parse(JSON.stringify(shared)),
        pinnedKeys: keepPinned.filter(k => present.has(String(k))),
    };
    return true;
}

async function persistSharedWbIndexIfEnabled(ctx, cfg, wbIndex) {
    if (cfg?.wbIndexPersistShared === false || !wbIndex?.scopeKey) return;
    const res = await saveSharedWbIndex(wbIndex.scopeKey, wbIndex, {
        getRequestHeaders: () => getWbIndexHeaders(ctx),
    });
    if (res?.ok && res.savedAt) {
        wbIndex.sharedSavedAt = res.savedAt;
    }
}

async function syncSharedWbIndexAndDiff(ctx = getContext(), cfg = getSettings(), { force = false, rerender = true } = {}) {
    if (wbIndexUiState.running || wbIndexUiState.syncing || !ctx?.chatMetadata) return;
    const { bookNames, scopeKey, includeDisabled } = getWbIndexScopeForContext(ctx, cfg);
    const chatKey = String(ctx.chatId || ctx.characterId || '');
    const syncKey = `${chatKey}::${scopeKey}::${cfg?.wbIndexPersistShared !== false ? 1 : 0}`;
    if (!force && wbIndexUiState.syncKey === syncKey) return;
    wbIndexUiState.syncKey = syncKey;
    if (!scopeKey) {
        wbIndexUiState.diff = null;
        return;
    }

    wbIndexUiState.syncing = true;
    try {
        const st = ensureChatStore(ctx.chatMetadata);
        if (cfg?.wbIndexPersistShared !== false) {
            const shared = await loadSharedWbIndex(scopeKey);
            const localItemsLen = Array.isArray(st.wbIndex?.items) ? st.wbIndex.items.length : 0;
            const localScope = String(st.wbIndex?.scopeKey || '');
            const localUpdated = Number(st.wbIndex?.updatedAt || 0);
            const sharedUpdated = Number(shared?.updatedAt || shared?.sharedSavedAt || 0);
            const shouldAdopt = Boolean(shared && shared.items.length > 0 && (
                localItemsLen === 0
                || (localScope && localScope !== scopeKey)
                || sharedUpdated > localUpdated
            ));
            if (shouldAdopt && applySharedWbIndexToStore(st, shared)) {
                void saveChatMeta();
            }
        }

        // Only compute snapshot diff when we have an existing index matching this scope
        const hasIndex = Array.isArray(st.wbIndex?.items) && st.wbIndex.items.length > 0;
        const savedHashes = st.wbIndex?.entryHashes;
        const hasSnapshot = Boolean(savedHashes && typeof savedHashes === 'object' && Object.keys(savedHashes).length > 0);
        const matchesScope = !st.wbIndex?.scopeKey || st.wbIndex.scopeKey === scopeKey || st.wbIndex.sourceName === bookNames.join(' | ');
        if (hasIndex && hasSnapshot && matchesScope) {
            const { entries: rawEntries } = await loadAllBoundWorldbookEntries(ctx, cfg);
            const planned = planWorldbookIndexBatches(rawEntries, {
                batchChars: Math.max(WB_INDEX_BATCH_CHARS_MIN, Math.min(WB_INDEX_BATCH_CHARS_MAX, Math.floor(Number(cfg?.wbIndexBatchChars) || WB_INDEX_BATCH_CHARS))),
                maxEntriesPerBatch: 0,
                includeDisabled,
                includeBlue: false,
                stripEjs: true,
            });
            wbIndexUiState.diff = diffWbIndexSnapshot(savedHashes, planned.entries);
        } else {
            wbIndexUiState.diff = null;
        }
    } finally {
        wbIndexUiState.syncing = false;
        if (rerender && activeTab === 'wbindex' && modalRootEl) {
            renderWbIndexPane();
        }
    }
}

function resolveWbIndexStream(settings) {
    const mode = String(settings?.wbIndexStreamMode || 'inherit');
    if (mode === 'stream') return true;
    if (mode === 'nonstream') return false;
    return Boolean(settings?.stream);
}

function cancelWbIndexRun() {
    if (!wbIndexUiState.running || !wbIndexUiState.abortCtrl) return;
    wbIndexUiState.abortCtrl.abort();
    showTopToast('retry', '正在中止建索引…', '已发出取消信号，正在停止所有在途请求', { autoHideMs: 2400 });
}

async function loadAllBoundWorldbookEntries(ctx, cfg) {
    const includeGlobal = Boolean(cfg?.wbIndexIncludeGlobalBooks);
    const bookNames = resolveBoundCharacterWorldbookNames(ctx, {
        includeCharacterBound: true,
        extraWorldbookNames: includeGlobal && Array.isArray(cfg?.extraWorldbookNames) ? cfg.extraWorldbookNames : [],
    });
    const loadFn = typeof ctx?.loadWorldInfo === 'function' ? ctx.loadWorldInfo.bind(ctx) : null;
    if (!loadFn || bookNames.length === 0) return { bookNames: [], entries: [] };
    const entries = [];
    for (const name of bookNames) {
        const rawBook = await loadFn(name).catch(() => null);
        const rawEntries = rawBook?.entries;
        if (!rawEntries || typeof rawEntries !== 'object') continue;
        const list = Array.isArray(rawEntries) ? rawEntries : Object.values(rawEntries);
        for (const e of list) {
            if (!e || typeof e !== 'object') continue;
            entries.push({ ...e, _bookName: name });
        }
    }
    return { bookNames, entries };
}

function recomputeWbIndexSummary(wbIndex) {
    if (!wbIndex || typeof wbIndex !== 'object') return;
    const batches = Array.isArray(wbIndex.batches) ? wbIndex.batches : [];
    wbIndex.totalBatches = batches.length;
    wbIndex.nextBatchIndex = batches.filter(b => b.status === 'done').length;
    const missingSet = new Set();
    for (const b of batches) {
        for (const mid of (Array.isArray(b.missingIds) ? b.missingIds : [])) {
            if (mid) missingSet.add(String(mid));
        }
    }
    // Remove any ID that has since been recovered into items
    const presentKeys = new Set((wbIndex.items || []).map(it => String(it.keyId || wbItemKey(it))));
    wbIndex.missingIds = Array.from(missingSet).filter(k => !presentKeys.has(k));
}

async function runWbIndexBatches({ mode = 'all' } = {}) {
    if (wbIndexUiState.running) return;
    const c = getContext();
    const s = getSettings();
    if (!c?.chatMetadata) return;
    const prof = resolveApiProfile(requestSettings(c, s), s.activeProfileId);
    if (!normalizeBaseUrl(prof.apiUrl) || !prof.model) {
        showTopToast('error', '请先配置 API', '并行建索引需要先填好副 API 地址与模型', { autoHideMs: 3200 });
        return;
    }

    const batchChars = Math.max(WB_INDEX_BATCH_CHARS_MIN, Math.min(WB_INDEX_BATCH_CHARS_MAX, Math.floor(Number(s.wbIndexBatchChars) || WB_INDEX_BATCH_CHARS)));
    const concurrency = Math.max(1, Math.min(WB_INDEX_MAX_CONCURRENCY, Math.floor(Number(s.wbIndexConcurrency) || WB_INDEX_DEFAULT_CONCURRENCY)));
    const includeDisabled = Boolean(s.wbIndexIncludeDisabled);
    const includeGlobal = Boolean(s.wbIndexIncludeGlobalBooks);
    const maxTokens = Number(s.wbIndexMaxTokens) > 0
        ? Math.floor(Number(s.wbIndexMaxTokens))
        : Math.max(Number(s.maxTokens) || 0, Number(prof.maxTokens) || 0, 65536);

    const { bookNames, entries: rawEntries } = await loadAllBoundWorldbookEntries(c, s);
    if (bookNames.length === 0 || rawEntries.length === 0) {
        showTopToast('error', '未检测到可用角色世界书', '当前角色卡没有可索引的世界书条目（全局书默认不扫）', { autoHideMs: 3200 });
        return;
    }

    const planned = planWorldbookIndexBatches(rawEntries, {
        batchChars,
        maxEntriesPerBatch: 0,
        includeDisabled,
        includeBlue: false,
        stripEjs: true,
    });
    if (planned.batches.length === 0) {
        showTopToast('error', '没有可索引的绿灯条目', '蓝灯、停用条目与纯代码已跳过', { autoHideMs: 3200 });
        return;
    }

    const st = ensureChatStore(c.chatMetadata);
    const sourceKey = bookNames.join(' | ');
    const scopeKey = computeWbIndexScopeKey(bookNames, { includeDisabled, includeBlue: false });
    const entryById = new Map(planned.entries.map(e => [String(e.id), e]));
    const liveHashMap = buildWbEntryHashMap(planned.entries);

    let workBatches = [];
    let isIncremental = false;
    if (mode === 'incremental') {
        const diff = diffWbIndexSnapshot(st.wbIndex?.entryHashes, planned.entries);
        if (!diff.hasSnapshot) {
            showTopToast('error', '暂无旧指纹快照', '请先点一次「① 重新整理」建立快照，之后才能增量更新', { autoHideMs: 3600 });
            return;
        }
        if (diff.removedIds.length > 0) {
            const remSet = new Set(diff.removedIds);
            st.wbIndex.items = (st.wbIndex.items || []).filter(it => !remSet.has(String(it.keyId || wbItemKey(it))));
            st.wbIndex.pinnedKeys = (st.wbIndex.pinnedKeys || []).filter(k => !remSet.has(String(k)));
            if (st.wbIndex.entryHashes && typeof st.wbIndex.entryHashes === 'object') {
                for (const rid of diff.removedIds) delete st.wbIndex.entryHashes[rid];
            }
            for (const b of (st.wbIndex.batches || [])) {
                if (Array.isArray(b.missingIds)) b.missingIds = b.missingIds.filter(mid => !remSet.has(String(mid)));
            }
        }
        const dirtyIds = [...diff.addedIds, ...diff.modifiedIds];
        if (dirtyIds.length === 0) {
            st.wbIndex.scopeKey = scopeKey;
            st.wbIndex.sourceName = sourceKey;
            st.wbIndex.sourceNames = bookNames;
            st.wbIndex.totalEntries = planned.totalEntries;
            st.wbIndex.entryHashes = liveHashMap;
            st.wbIndex.snapshotDigest = computeWbIndexSnapshotDigest(liveHashMap);
            st.wbIndex.updatedAt = Date.now();
            recomputeWbIndexSummary(st.wbIndex);
            st.wbIndex.status = st.wbIndex.missingIds.length > 0 ? 'partial' : 'done';
            wbIndexUiState.diff = null;
            void saveChatMeta();
            await persistSharedWbIndexIfEnabled(c, s, st.wbIndex);
            renderWbIndexPane();
            showTopToast('ready', `已完成本地同步（移除 ${diff.removedIds.length} 条 · 0 次 API 请求）`, sourceKey, { autoHideMs: 3200 });
            return;
        }
        const dirtyEntries = dirtyIds.map(id => entryById.get(String(id))).filter(Boolean);
        const incPlan = planWorldbookIndexBatches(
            dirtyEntries.map(e => ({
                uid: e.rawId,
                _bookName: e.book,
                comment: e.title,
                key: e.keys,
                content: e.content,
                disable: e.disabled,
                constant: false,
            })),
            { batchChars, maxEntriesPerBatch: 0, includeDisabled: true, includeBlue: true, stripEjs: false },
        );
        workBatches = incPlan.batches.map((items, idx) => ({ targetIdx: -1, label: `增量-${idx + 1}`, items }));
        isIncremental = true;
    } else if (mode === 'missing' && Array.isArray(st.wbIndex?.missingIds) && st.wbIndex.missingIds.length > 0) {
        const missingEntries = st.wbIndex.missingIds.map(id => entryById.get(String(id))).filter(Boolean);
        if (missingEntries.length === 0) {
            st.wbIndex.missingIds = [];
            recomputeWbIndexSummary(st.wbIndex);
            void saveChatMeta();
            renderWbIndexPane();
            showTopToast('ready', '无须补扫', '没有可定位的缺漏条目', { autoHideMs: 2400 });
            return;
        }
        const missPlan = planWorldbookIndexBatches(
            missingEntries.map(e => ({
                uid: e.rawId,
                _bookName: e.book,
                comment: e.title,
                key: e.keys,
                content: e.content,
                disable: e.disabled,
                constant: false,
            })),
            { batchChars, maxEntriesPerBatch: 0, includeDisabled: true, includeBlue: true, stripEjs: false },
        );
        workBatches = missPlan.batches.map((items, idx) => ({ targetIdx: -1, label: `补扫-${idx + 1}`, items }));
    } else {
        const canReuseLedger = mode === 'failed'
            && st.wbIndex
            && st.wbIndex.sourceName === sourceKey
            && Number(st.wbIndex.batchChars) === batchChars
            && Boolean(st.wbIndex.includeDisabled) === includeDisabled
            && Boolean(st.wbIndex.includeGlobalBooks) === includeGlobal
            && Array.isArray(st.wbIndex.batches)
            && st.wbIndex.batches.length === planned.batches.length;

        if (!canReuseLedger) {
            st.wbIndex = {
                ...createEmptyWbIndexState(),
                status: 'running',
                batchChars,
                includeDisabled,
                includeGlobalBooks: includeGlobal,
                includeBlue: false,
                scopeKey,
                sourceName: sourceKey,
                sourceNames: bookNames,
                totalEntries: planned.totalEntries,
                totalBatches: planned.batches.length,
                entryHashes: mode === 'all' ? {} : { ...(st.wbIndex?.entryHashes || {}) },
                pinnedKeys: Array.isArray(st.wbIndex?.pinnedKeys) ? st.wbIndex.pinnedKeys : [],
                batches: planned.batches.map((b, bi) => ({
                    index: bi,
                    status: 'pending',
                    expectedCount: b.length,
                    receivedCount: 0,
                    missingIds: [],
                    error: '',
                })),
                items: mode === 'all' ? [] : (Array.isArray(st.wbIndex?.items) ? st.wbIndex.items : []),
            };
        }
        st.wbIndex.status = 'running';
        workBatches = planned.batches
            .map((items, bi) => ({ targetIdx: bi, label: `${bi + 1}/${planned.batches.length}`, items }))
            .filter(w => mode !== 'failed' || st.wbIndex.batches[w.targetIdx]?.status !== 'done');
    }

    if (workBatches.length === 0) {
        recomputeWbIndexSummary(st.wbIndex);
        st.wbIndex.status = st.wbIndex.missingIds.length > 0 ? 'partial' : 'done';
        void saveChatMeta();
        renderWbIndexPane();
        return;
    }

    wbIndexUiState.running = true;
    wbIndexUiState.abortCtrl = new AbortController();
    wbIndexUiState.progressChars = {};
    const runSignal = wbIndexUiState.abortCtrl.signal;
    const useStream = resolveWbIndexStream(s);
    renderWbIndexPane();
    showTopToast('running', `开始并行建索引（并发 ${Math.min(concurrency, workBatches.length)} · 共 ${workBatches.length} 批 · ${useStream ? '流式' : '非流式'}）`, `${sourceKey} · ${planned.totalEntries} 条启用绿灯`);

    let cursor = 0;
    const workerCount = Math.min(concurrency, workBatches.length);
    const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < workBatches.length) {
            if (runSignal.aborted) break;
            const job = workBatches[cursor++];
            const bi = job.targetIdx;
            if (bi >= 0 && st.wbIndex.batches[bi]) {
                st.wbIndex.batches[bi].status = 'running';
                st.wbIndex.batches[bi].error = '';
                wbIndexUiState.progressChars[bi] = 0;
                renderWbIndexPane();
            }
            try {
                const msgs = buildWorldbookIndexBatchMessages(job.items, {
                    batchIndex: bi >= 0 ? bi : 0,
                    totalBatches: bi >= 0 ? planned.batches.length : workBatches.length,
                });
                const res = await callDirectorWithRetry(
                    {
                        ...prof,
                        stream: useStream,
                        autoRetryCount: 0,
                        maxTokens,
                        timeoutSec: (() => {
                            const raw = Number(s.timeoutSec);
                            if (s.timeoutSec !== '' && s.timeoutSec !== null && s.timeoutSec !== undefined && Number.isFinite(raw) && raw <= 0) return 0;
                            return Math.max(Number(s.timeoutSec) || 120, 360);
                        })(),
                        temperature: 0.2,
                        compatAcuMark: s.compatAcuMark,
                        useIsolatedWorker: s.useIsolatedWorker,
                    },
                    msgs,
                    {
                        signal: runSignal,
                        getRequestHeaders: c.getRequestHeaders,
                        onProgress: ({ contentChars = 0, reasoningChars = 0 } = {}) => {
                            if (bi < 0 || runSignal.aborted) return;
                            wbIndexUiState.progressChars[bi] = contentChars + reasoningChars;
                            const now = Date.now();
                            if (now - wbIndexUiState.lastRenderAt >= 600) {
                                wbIndexUiState.lastRenderAt = now;
                                renderWbIndexPane();
                            }
                        },
                        validateAndParse: (text, _reasoning, meta) => {
                            const parsed = parseWorldbookIndexBatchResponse(text, job.items);
                            if (!Array.isArray(parsed) || parsed.length === 0) {
                                const rawStr = String(text || '');
                                const finish = meta?.finishReason ? ` finish=${meta.finishReason}` : '';
                                const preview = rawStr.replace(/\s+/g, ' ').slice(0, 120);
                                throw new Error(`索引返回为空或格式无法解析 (len=${rawStr.length}${finish}${preview ? ` preview=${preview}` : ''})`);
                            }
                            return parsed;
                        },
                    },
                );
                const parsed = Array.isArray(res.parsed) ? res.parsed : [];
                if (parsed.length === 0) {
                    throw new Error('索引返回为空，未推进进度');
                }
                const rec = reconcileBatchMissingIds(job.items, parsed);
                st.wbIndex.items = mergeWbIndexItems(st.wbIndex.items, parsed);
                if (!st.wbIndex.entryHashes || typeof st.wbIndex.entryHashes !== 'object') st.wbIndex.entryHashes = {};
                const missSet = new Set((rec.missingIds || []).map(String));
                for (const je of job.items) {
                    const jid = String(je.id);
                    if (!missSet.has(jid) && liveHashMap[jid]) {
                        st.wbIndex.entryHashes[jid] = liveHashMap[jid];
                    }
                }
                st.wbIndex.scopeKey = scopeKey;
                st.wbIndex.snapshotDigest = computeWbIndexSnapshotDigest(st.wbIndex.entryHashes);
                if (bi >= 0 && st.wbIndex.batches[bi]) {
                    st.wbIndex.batches[bi].status = 'done';
                    st.wbIndex.batches[bi].receivedCount = rec.receivedCount;
                    st.wbIndex.batches[bi].expectedCount = rec.expectedCount;
                    st.wbIndex.batches[bi].missingIds = rec.missingIds;
                    st.wbIndex.batches[bi].error = '';
                } else {
                    const cleared = new Set(job.items.map(e => String(e.id)).filter(id => !missSet.has(id)));
                    for (const b of (st.wbIndex.batches || [])) {
                        if (Array.isArray(b.missingIds)) b.missingIds = b.missingIds.filter(mid => !cleared.has(String(mid)));
                    }
                }
                st.wbIndex.updatedAt = Date.now();
                recomputeWbIndexSummary(st.wbIndex);
                void saveChatMeta();
                renderWbIndexPane();
            } catch (err) {
                const cancelled = runSignal.aborted || /已取消/.test(String(err?.message || ''));
                const msg = cancelled ? '已手动取消' : String(err?.message || err).slice(0, 120);
                if (bi >= 0 && st.wbIndex.batches[bi]) {
                    st.wbIndex.batches[bi].status = cancelled ? 'pending' : 'failed';
                    st.wbIndex.batches[bi].error = cancelled ? '' : msg;
                }
                void saveChatMeta();
                renderWbIndexPane();
            }
        }
    });

    await Promise.all(workers);
    const wasCancelled = runSignal.aborted;
    wbIndexUiState.running = false;
    wbIndexUiState.abortCtrl = null;
    wbIndexUiState.progressChars = {};
    recomputeWbIndexSummary(st.wbIndex);
    const hasFailed = (st.wbIndex.batches || []).some(b => b.status === 'failed' || b.status === 'pending');
    if (hasFailed) st.wbIndex.status = 'paused';
    else if ((st.wbIndex.missingIds || []).length > 0) st.wbIndex.status = 'partial';
    else st.wbIndex.status = 'done';
    st.wbIndex.scopeKey = scopeKey;
    st.wbIndex.sourceName = sourceKey;
    st.wbIndex.sourceNames = bookNames;
    st.wbIndex.totalEntries = planned.totalEntries;
    if (isIncremental && !wasCancelled && !hasFailed) {
        wbIndexUiState.diff = diffWbIndexSnapshot(st.wbIndex.entryHashes, planned.entries);
    } else if (!wasCancelled && !hasFailed) {
        wbIndexUiState.diff = diffWbIndexSnapshot(st.wbIndex.entryHashes, planned.entries);
    }
    void saveChatMeta();
    await persistSharedWbIndexIfEnabled(c, s, st.wbIndex);
    renderWbIndexPane();
    const failedList = (st.wbIndex.batches || []).filter(b => b.status === 'failed');
    const firstErr = failedList.find(b => b.error)?.error || '';
    showTopToast(
        wasCancelled ? 'retry' : (hasFailed ? 'error' : 'ready'),
        wasCancelled
            ? `已手动取消（保留已完成 ${st.wbIndex.items.length} 条）`
            : (hasFailed
                ? `索引部分完成（${st.wbIndex.items.length} 条 · ${failedList.length} 批失败可重试）`
                : `世界书索引完成（${st.wbIndex.items.length} 条${planned.stats.skippedDynamic ? ` · 跳过动态 ${planned.stats.skippedDynamic}` : ''}${st.wbIndex.missingIds.length ? ` · 缺 ${st.wbIndex.missingIds.length} 条` : ''}）`),
        wasCancelled ? '之后可点「重试没跑完的」继续' : (hasFailed && firstErr ? firstErr : sourceKey),
        { autoHideMs: hasFailed ? 6000 : 3600 },
    );
}

function renderWbIndexPane() {
    const root = modalRootEl?.querySelector('#st-gmdp-wbindex-root');
    if (!root) return;
    const c = getContext();
    const s = getSettings();
    const store = c?.chatMetadata ? ensureChatStore(c.chatMetadata) : null;
    const wbIndex = store?.wbIndex || createEmptyWbIndexState();
    const items = Array.isArray(wbIndex.items) ? wbIndex.items : [];
    const batches = Array.isArray(wbIndex.batches) ? wbIndex.batches : [];
    const doneBatches = batches.filter(b => b.status === 'done').length;
    const failedBatches = batches.filter(b => b.status === 'failed').length;
    const pendingBatches = batches.filter(b => b.status === 'pending').length;
    const missingCount = Array.isArray(wbIndex.missingIds) ? wbIndex.missingIds.length : 0;
    const pinnedSet = new Set(Array.isArray(wbIndex.pinnedKeys) ? wbIndex.pinnedKeys : []);
    const selectedKinds = new Set(Array.isArray(s.wbIndexAtlasKinds) ? s.wbIndexAtlasKinds : [...WB_INDEX_DEFAULT_ATLAS_KINDS]);
    const est = estimateWbIndexInjectionChars(wbIndex, s);
    const previewBooks = resolveBoundCharacterWorldbookNames(c, {
        includeCharacterBound: true,
        extraWorldbookNames: s.wbIndexIncludeGlobalBooks && Array.isArray(s.extraWorldbookNames) ? s.extraWorldbookNames : [],
    });
    const extraGlobalCount = Array.isArray(s.extraWorldbookNames) ? s.extraWorldbookNames.filter(Boolean).length : 0;
    const firstBatchErr = batches.find(b => b.status === 'failed' && b.error)?.error || '';
    const diffState = wbIndexUiState.diff;
    const hasDiffNotice = Boolean(!wbIndexUiState.running && diffState?.hasChanges && items.length > 0);
    const diffSummaryParts = hasDiffNotice ? [
        diffState.addedIds.length ? `+${diffState.addedIds.length} 新增` : '',
        diffState.modifiedIds.length ? `~${diffState.modifiedIds.length} 改动` : '',
        diffState.removedIds.length ? `-${diffState.removedIds.length} 关闭/移除` : '',
    ].filter(Boolean).join(' · ') : '';
    const sharedBadge = (s.wbIndexPersistShared !== false && wbIndex.sharedSavedAt) ? ' · 已跨档保存' : '';
    void syncSharedWbIndexAndDiff(c, s, { rerender: true });

    const kindCounts = new Map();
    for (const it of items) {
        kindCounts.set(it.kind, (kindCounts.get(it.kind) || 0) + 1);
    }

    const q = String(wbIndexUiState.search || '').trim().toLowerCase();
    const filtered = items.filter(it => {
        const k = String(it.keyId || wbItemKey(it));
        if (wbIndexUiState.kindFilter === 'pinned' && !pinnedSet.has(k)) return false;
        if (wbIndexUiState.kindFilter !== 'all' && wbIndexUiState.kindFilter !== 'pinned' && it.kind !== wbIndexUiState.kindFilter) return false;
        if (!q) return true;
        return [it.title, it.region, it.summary, ...(it.keys || []), ...(it.characters || [])]
            .some(v => String(v || '').toLowerCase().includes(q));
    });
    const shown = filtered.slice(0, wbIndexUiState.pageSize);
    const pct = batches.length ? Math.round((doneBatches / batches.length) * 100) : 0;

    root.innerHTML = `
        <div class="st-gmdp-card-head">
            <span class="st-gmdp-card-title"><i class="fa-solid fa-book-atlas"></i> 世界书索引${renderParamHelpBtn('wbIndex')}</span>
            <span class="st-gmdp-pill">${items.length ? `${items.length} 条 · ${doneBatches}/${batches.length || 0} 批${missingCount ? ` · 缺${missingCount}` : ''}${sharedBadge}` : '未建档'}</span>
        </div>

        <div class="st-gmdp-wbi-section">
            <div class="st-gmdp-card-head" style="margin-bottom:4px;">
                <span class="st-gmdp-card-title" style="font-size:13px;">第 1 步：生成目录</span>
                <span class="st-gmdp-hint" style="margin:0;">${previewBooks.length ? escapeHtml(previewBooks.join('、')) : '未检测到角色世界书'}</span>
            </div>
            <div class="st-gmdp-hint" style="margin:2px 0 4px;">建议在未开局、未被其他插件写入存档数据的纯净世界书上建索引；会自动跳过已知插件动态条目（常见数据库 / 状态栏等），未知插件自定义命名需自行核对。</div>
            ${(Array.isArray(c?.chat) && c.chat.length > 2) ? `<div class="st-gmdp-hint" style="margin:0 0 4px;color:#e5a93c;">提示：当前对话已有 ${c.chat.length} 条消息；若装有会往世界书写入存档数据的插件，建议切回纯净新档再建索引。</div>` : ''}
            ${hasDiffNotice ? `<div class="st-gmdp-wbi-estimate" style="margin-top:4px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <span>检测到绿灯变动：<b>${escapeHtml(diffSummaryParts)}</b>（未自动调用 API）</span>
                <span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-wbi-run-inc">增量更新（仅变动）</button>${renderParamHelpBtn('wbIndexIncremental')}</span>
            </div>` : ''}
            ${batches.length ? `<div class="st-gmdp-wb-progress"><div style="width:${pct}%"></div></div>` : ''}
            ${batches.length ? `<div class="st-gmdp-wbi-batches">${batches.map(b => {
                const cls = b.status === 'done' ? 'is-done' : (b.status === 'running' ? 'is-running' : (b.status === 'failed' ? 'is-failed' : ''));
                const miss = Array.isArray(b.missingIds) && b.missingIds.length ? ` 缺${b.missingIds.length}` : '';
                const prog = Number(wbIndexUiState.progressChars?.[b.index] || 0);
                const label = b.status === 'done'
                    ? `${b.receivedCount}/${b.expectedCount}${miss}`
                    : (b.status === 'running'
                        ? (prog > 0 ? `生成中 ${prog}字` : '等待首字…')
                        : (b.status === 'failed' ? '失败' : '待跑'));
                return `<span class="st-gmdp-wbi-batch-pill ${cls}" title="${escapeHtml(b.error || '')}">#${b.index + 1} ${label}</span>`;
            }).join('')}</div>` : ''}
            ${firstBatchErr ? `<div class="st-gmdp-hint" style="margin-top:6px;color:#f14668;">失败原因：${escapeHtml(firstBatchErr)}</div>` : ''}
            <div class="st-gmdp-btn-row" style="margin-top:8px;">
                <span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-wbi-run-all" ${wbIndexUiState.running ? 'disabled' : ''}>${wbIndexUiState.running ? '生成中…' : (items.length ? '① 重新整理' : '① 开始整理')}</button>${renderParamHelpBtn('wbIndexRunAll')}</span>
                ${wbIndexUiState.running ? `<button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-wbi-cancel"><i class="fa-solid fa-stop"></i> 停止</button>` : ''}
                ${(failedBatches > 0 || pendingBatches > 0) ? `<span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-wbi-run-failed" ${wbIndexUiState.running ? 'disabled' : ''}>重试未完（${failedBatches + pendingBatches}）</button>${renderParamHelpBtn('wbIndexRunFailed')}</span>` : ''}
                ${missingCount > 0 ? `<span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-wbi-run-missing" ${wbIndexUiState.running ? 'disabled' : ''}>补缺（${missingCount}）</button>${renderParamHelpBtn('wbIndexRunMissing')}</span>` : ''}
                ${items.length ? `<span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-wbi-clear" ${wbIndexUiState.running ? 'disabled' : ''}>清空</button>${renderParamHelpBtn('wbIndexClear')}</span>` : ''}
            </div>
            <details class="st-gmdp-wbi-adv" id="st-gmdp-wbi-adv-1" ${wbIndexUiState.adv1Open ? 'open' : ''}>
                <summary>高级设置</summary>
                <div class="st-gmdp-wbi-grid">
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">单批字数${renderParamHelpBtn('wbIndexBatchChars')}</span>
                        <input type="number" id="st-gmdp-wbi-batch-chars" min="${WB_INDEX_BATCH_CHARS_MIN}" max="${WB_INDEX_BATCH_CHARS_MAX}" step="10000" value="${Math.floor(Number(s.wbIndexBatchChars) || WB_INDEX_BATCH_CHARS)}">
                    </div>
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">并发数${renderParamHelpBtn('wbIndexConcurrency')}</span>
                        <input type="number" id="st-gmdp-wbi-concurrency" min="1" max="${WB_INDEX_MAX_CONCURRENCY}" step="1" value="${Math.max(1, Math.min(WB_INDEX_MAX_CONCURRENCY, Math.floor(Number(s.wbIndexConcurrency) || WB_INDEX_DEFAULT_CONCURRENCY)))}">
                    </div>
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">回复上限${renderParamHelpBtn('wbIndexMaxTokens')}</span>
                        <input type="number" id="st-gmdp-wbi-max-tokens" min="0" max="131072" step="1000" value="${Math.max(0, Math.floor(Number(s.wbIndexMaxTokens) || 0))}">
                    </div>
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">请求方式${renderParamHelpBtn('wbIndexStreamMode')}</span>
                        <select id="st-gmdp-wbi-stream-mode">
                            <option value="inherit" ${(s.wbIndexStreamMode || 'inherit') === 'inherit' ? 'selected' : ''}>跟随 API（${s.stream ? '流式' : '非流'}）</option>
                            <option value="stream" ${s.wbIndexStreamMode === 'stream' ? 'selected' : ''}>流式</option>
                            <option value="nonstream" ${s.wbIndexStreamMode === 'nonstream' ? 'selected' : ''}>非流式</option>
                        </select>
                    </div>
                </div>
                <div class="st-gmdp-wbi-checks">
                    <span style="display:inline-flex;align-items:center;gap:4px;"><label><input type="checkbox" id="st-gmdp-wbi-persist-shared" ${s.wbIndexPersistShared !== false ? 'checked' : ''}> 跨存档保存</label>${renderParamHelpBtn('wbIndexPersistShared')}</span>
                    <span style="display:inline-flex;align-items:center;gap:4px;"><label><input type="checkbox" id="st-gmdp-wbi-include-global" ${s.wbIndexIncludeGlobalBooks ? 'checked' : ''}> 扫全局书${extraGlobalCount ? `（${extraGlobalCount}）` : ''}</label>${renderParamHelpBtn('wbIndexIncludeGlobalBooks')}</span>
                    <span style="display:inline-flex;align-items:center;gap:4px;"><label><input type="checkbox" id="st-gmdp-wbi-include-disabled" ${s.wbIndexIncludeDisabled ? 'checked' : ''}> 含关闭条目</label>${renderParamHelpBtn('wbIndexIncludeDisabled')}</span>
                </div>
            </details>
        </div>

        <div class="st-gmdp-wbi-section">
            <div class="st-gmdp-card-head" style="margin-bottom:4px;">
                <span class="st-gmdp-card-title" style="font-size:13px;">第 2 步：发给导演（默认全关）</span>
            </div>
            <div class="st-gmdp-wbi-checks">
                <span style="display:inline-flex;align-items:center;gap:4px;"><label><input type="checkbox" id="st-gmdp-wbi-send-atlas" ${s.wbIndexSendAtlas ? 'checked' : ''}> ① 目录给大纲看</label>${renderParamHelpBtn('wbIndexSendAtlas')}</span>
                <span style="display:inline-flex;align-items:center;gap:4px;"><label><input type="checkbox" id="st-gmdp-wbi-auto-expand" ${s.wbIndexAutoExpandDetail ? 'checked' : ''}> ② 大纲触发绿灯</label>${renderParamHelpBtn('wbIndexAutoExpandDetail')}</span>
                <span style="display:inline-flex;align-items:center;gap:4px;"><label><input type="checkbox" id="st-gmdp-wbi-send-recall" ${s.wbIndexSendRecall ? 'checked' : ''}> ③ 额外捞相关目录</label>${renderParamHelpBtn('wbIndexSendRecall')}</span>
            </div>
            <div class="st-gmdp-wbi-estimate">
                预计每轮额外：目录 <b>${est.atlasChars}</b> 字 · 绿灯 <b>${escapeHtml(est.detailCap)}</b> · 额外捞 <b>${escapeHtml(est.recallCap)}</b>${est.pinnedCount ? `（钉选 ${est.pinnedCount}）` : ''}${est.atlasKindSummary ? `<div style="margin-top:3px;font-size:11px;color:var(--gmdp-ink-dim);">上限保留：${escapeHtml(est.atlasKindSummary)}（其余 ${est.atlasTruncatedCount} 条未列，填 0 可不限）</div>` : ''}
            </div>
            <details class="st-gmdp-wbi-adv" id="st-gmdp-wbi-adv-2" ${wbIndexUiState.adv2Open ? 'open' : ''}>
                <summary>高级设置</summary>
                <div class="st-gmdp-wbi-grid">
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">精简度${renderParamHelpBtn('wbIndexAtlasMode')}</span>
                        <select id="st-gmdp-wbi-atlas-mode">
                            <option value="hybrid" ${(s.wbIndexAtlasMode || 'hybrid') === 'hybrid' ? 'selected' : ''}>分档（推荐）</option>
                            <option value="names" ${s.wbIndexAtlasMode === 'names' ? 'selected' : ''}>纯名字</option>
                            <option value="brief" ${s.wbIndexAtlasMode === 'brief' ? 'selected' : ''}>带简介</option>
                        </select>
                    </div>
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">目录最多几字（0=不限）${renderParamHelpBtn('wbIndexAtlasMaxChars')}</span>
                        <input type="number" id="st-gmdp-wbi-atlas-max" min="0" max="100000" step="1000" value="${Math.max(0, Math.floor(Number(s.wbIndexAtlasMaxChars ?? WB_INDEX_DEFAULT_ATLAS_MAX_CHARS)))}">
                    </div>
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">绿灯最多几条${renderParamHelpBtn('wbIndexDetailMaxItems')}</span>
                        <input type="number" id="st-gmdp-wbi-detail-items" min="1" max="20" step="1" value="${Math.max(1, Math.min(20, Math.floor(Number(s.wbIndexDetailMaxItems) || WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS)))}">
                    </div>
                    <div class="st-gmdp-wbi-field">
                        <span style="display:inline-flex;align-items:center;gap:4px;">绿灯最多几字${renderParamHelpBtn('wbIndexDetailMaxChars')}</span>
                        <input type="number" id="st-gmdp-wbi-detail-chars" min="500" max="60000" step="500" value="${Math.max(500, Math.floor(Number(s.wbIndexDetailMaxChars) || WB_INDEX_DEFAULT_DETAIL_MAX_CHARS))}">
                    </div>
                </div>
                <div class="st-gmdp-hint" style="margin-top:8px;display:flex;align-items:center;gap:4px;">包含类别：${renderParamHelpBtn('wbIndexAtlasKinds')}</div>
                <div class="st-gmdp-wbi-checks">
                    ${WB_INDEX_KINDS.map(k => `<label><input type="checkbox" data-wbi-kind="${k}" ${selectedKinds.has(k) ? 'checked' : ''}> ${WB_INDEX_KIND_LABELS[k]} (${kindCounts.get(k) || 0})</label>`).join('')}
                </div>
            </details>
        </div>

        <div class="st-gmdp-wbi-section">
            <div class="st-gmdp-card-head" style="margin-bottom:4px;">
                <span class="st-gmdp-card-title" style="font-size:13px;display:inline-flex;align-items:center;gap:4px;">第 3 步：翻看与钉选（${filtered.length}/${items.length}）${renderParamHelpBtn('wbIndexPin')}</span>
                <input type="text" class="st-gmdp-wbi-search" id="st-gmdp-wbi-search" style="max-width:220px;" placeholder="搜标题 / 关键词 / 简介" value="${escapeHtml(wbIndexUiState.search)}">
            </div>
            <div class="st-gmdp-wbi-tabs">
                <button type="button" class="st-gmdp-wbi-tab ${wbIndexUiState.kindFilter === 'all' ? 'is-active' : ''}" data-wbi-tab="all">全部 (${items.length})</button>
                <button type="button" class="st-gmdp-wbi-tab ${wbIndexUiState.kindFilter === 'pinned' ? 'is-active' : ''}" data-wbi-tab="pinned">已钉选原文 (${pinnedSet.size})</button>
                ${WB_INDEX_KINDS.map(k => `<button type="button" class="st-gmdp-wbi-tab ${wbIndexUiState.kindFilter === k ? 'is-active' : ''}" data-wbi-tab="${k}">${WB_INDEX_KIND_LABELS[k]} (${kindCounts.get(k) || 0})</button>`).join('')}
            </div>
            <div class="st-gmdp-wbi-table-wrap">
                ${shown.length === 0 ? `<div class="st-gmdp-hint" style="padding:12px;">${items.length ? '当前筛选下没有匹配条目。' : '还没有生成目录。先在上面「第 1 步」点「① 开始整理目录」。'}</div>` : shown.map(it => {
                    const key = String(it.keyId || wbItemKey(it));
                    const isPinned = pinnedSet.has(key);
                    const meta = [it.region ? `属地:${it.region}` : '', it.timeHint ? `时间:${it.timeHint}` : '', it.prereq ? `前置:${it.prereq}` : '', Array.isArray(it.keys) && it.keys.length ? `词:${it.keys.slice(0, 6).join('/')}` : ''].filter(Boolean).join(' · ');
                    return `<div class="st-gmdp-wbi-row">
                        <span class="st-gmdp-pill">${escapeHtml(WB_INDEX_KIND_LABELS[it.kind] || it.kind)}</span>
                        <div><b>${escapeHtml(it.title || it.id)}</b><div class="st-gmdp-wbi-row-meta">${escapeHtml(key)}</div></div>
                        <div>${escapeHtml(it.summary || '')}${meta ? `<div class="st-gmdp-wbi-row-meta">${escapeHtml(meta)}</div>` : ''}</div>
                        <div class="st-gmdp-btn-row" style="gap:4px;flex-wrap:nowrap;">
                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm ${isPinned ? 'st-gmdp-btn-primary' : ''}" data-wbi-pin="${escapeHtml(key)}" title="把这一条在世界书里的完整原文直接带给导演">${isPinned ? '已钉选' : '钉选原文'}</button>
                            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" data-wbi-del="${escapeHtml(key)}" title="从目录里移除这一条">删</button>
                        </div>
                    </div>`;
                }).join('')}
            </div>
            ${filtered.length > shown.length ? `<div class="st-gmdp-btn-row" style="margin-top:8px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-wbi-more">再显示 120 条（剩余 ${filtered.length - shown.length} 条）</button></div>` : ''}
        </div>
    `;

    root.querySelector('#st-gmdp-wbi-adv-1')?.addEventListener('toggle', e => {
        wbIndexUiState.adv1Open = Boolean(e.target.open);
    });
    root.querySelector('#st-gmdp-wbi-adv-2')?.addEventListener('toggle', e => {
        wbIndexUiState.adv2Open = Boolean(e.target.open);
    });
    root.querySelector('#st-gmdp-wbi-batch-chars')?.addEventListener('change', e => {
        const cfg = getSettings();
        cfg.wbIndexBatchChars = Math.max(WB_INDEX_BATCH_CHARS_MIN, Math.min(WB_INDEX_BATCH_CHARS_MAX, Math.floor(Number(e.target.value) || WB_INDEX_BATCH_CHARS)));
        saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-concurrency')?.addEventListener('change', e => {
        const cfg = getSettings();
        cfg.wbIndexConcurrency = Math.max(1, Math.min(WB_INDEX_MAX_CONCURRENCY, Math.floor(Number(e.target.value) || WB_INDEX_DEFAULT_CONCURRENCY)));
        saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-max-tokens')?.addEventListener('change', e => {
        const cfg = getSettings();
        cfg.wbIndexMaxTokens = Math.max(0, Math.min(131072, Math.floor(Number(e.target.value) || 0)));
        saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-stream-mode')?.addEventListener('change', e => {
        const cfg = getSettings();
        const v = String(e.target.value || 'inherit');
        cfg.wbIndexStreamMode = (v === 'stream' || v === 'nonstream') ? v : 'inherit';
        saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-cancel')?.addEventListener('click', () => { cancelWbIndexRun(); });
    root.querySelector('#st-gmdp-wbi-persist-shared')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexPersistShared = Boolean(e.target.checked); saveSettings();
        wbIndexUiState.syncKey = '';
        renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-include-global')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexIncludeGlobalBooks = Boolean(e.target.checked); saveSettings();
        wbIndexUiState.syncKey = '';
        renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-include-disabled')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexIncludeDisabled = Boolean(e.target.checked); saveSettings();
        wbIndexUiState.syncKey = '';
        renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-send-atlas')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexSendAtlas = Boolean(e.target.checked); saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-send-recall')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexSendRecall = Boolean(e.target.checked); saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-auto-expand')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexAutoExpandDetail = Boolean(e.target.checked); saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-atlas-mode')?.addEventListener('change', e => {
        const cfg = getSettings();
        const v = String(e.target.value || 'hybrid');
        cfg.wbIndexAtlasMode = (v === 'names' || v === 'brief') ? v : 'hybrid';
        saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-atlas-max')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexAtlasMaxChars = Math.max(0, Math.min(100000, Math.floor(Number(e.target.value) || 0))); saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-detail-items')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexDetailMaxItems = Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || WB_INDEX_DEFAULT_DETAIL_MAX_ITEMS))); saveSettings(); renderWbIndexPane();
    });
    root.querySelector('#st-gmdp-wbi-detail-chars')?.addEventListener('change', e => {
        const cfg = getSettings(); cfg.wbIndexDetailMaxChars = Math.max(500, Math.min(60000, Math.floor(Number(e.target.value) || WB_INDEX_DEFAULT_DETAIL_MAX_CHARS))); saveSettings(); renderWbIndexPane();
    });
    root.querySelectorAll('[data-wbi-kind]').forEach(el => el.addEventListener('change', e => {
        const k = el.dataset.wbiKind;
        const cfg = getSettings();
        const cur = new Set(Array.isArray(cfg.wbIndexAtlasKinds) ? cfg.wbIndexAtlasKinds : [...WB_INDEX_DEFAULT_ATLAS_KINDS]);
        if (e.target.checked) cur.add(k); else cur.delete(k);
        cfg.wbIndexAtlasKinds = WB_INDEX_KINDS.filter(x => cur.has(x));
        saveSettings(); renderWbIndexPane();
    }));
    root.querySelector('#st-gmdp-wbi-run-all')?.addEventListener('click', () => { void runWbIndexBatches({ mode: 'all' }); });
    root.querySelector('#st-gmdp-wbi-run-inc')?.addEventListener('click', () => { void runWbIndexBatches({ mode: 'incremental' }); });
    root.querySelector('#st-gmdp-wbi-run-failed')?.addEventListener('click', () => { void runWbIndexBatches({ mode: 'failed' }); });
    root.querySelector('#st-gmdp-wbi-run-missing')?.addEventListener('click', () => { void runWbIndexBatches({ mode: 'missing' }); });
    root.querySelector('#st-gmdp-wbi-clear')?.addEventListener('click', async () => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        const cfg = getSettings();
        const st = ensureChatStore(ctx.chatMetadata);
        const oldScope = String(st.wbIndex?.scopeKey || getWbIndexScopeForContext(ctx, cfg).scopeKey || '');
        st.wbIndex = createEmptyWbIndexState();
        wbIndexUiState.diff = null;
        void saveChatMeta();
        if (cfg?.wbIndexPersistShared !== false && oldScope) {
            await deleteSharedWbIndex(oldScope, { getRequestHeaders: () => getWbIndexHeaders(ctx) });
            showTopToast('ready', '已清空本聊与跨档缓存', '世界书原件未受影响', { autoHideMs: 2400 });
        }
        renderWbIndexPane();
    });
    root.querySelectorAll('[data-wbi-tab]').forEach(btn => btn.addEventListener('click', () => {
        wbIndexUiState.kindFilter = btn.dataset.wbiTab || 'all';
        wbIndexUiState.pageSize = 120;
        renderWbIndexPane();
    }));
    const wbiSearchEl = root.querySelector('#st-gmdp-wbi-search');
    if (wbiSearchEl) {
        let isComposing = false;
        const applySearch = (val, caret) => {
            wbIndexUiState.search = String(val || '');
            wbIndexUiState.pageSize = 120;
            const prevWrap = modalRootEl?.querySelector('.st-gmdp-wbi-table-wrap');
            const prevScroll = prevWrap ? prevWrap.scrollTop : 0;
            renderWbIndexPane();
            const nextWrap = modalRootEl?.querySelector('.st-gmdp-wbi-table-wrap');
            if (nextWrap) nextWrap.scrollTop = prevScroll;
            const nextInput = modalRootEl?.querySelector('#st-gmdp-wbi-search');
            if (nextInput) {
                nextInput.focus();
                try { nextInput.setSelectionRange(caret, caret); } catch { /* ignore */ }
            }
        };
        wbiSearchEl.addEventListener('compositionstart', () => { isComposing = true; });
        wbiSearchEl.addEventListener('compositionend', e => {
            isComposing = false;
            const pos = e.target.selectionStart ?? String(e.target.value || '').length;
            applySearch(e.target.value, pos);
        });
        wbiSearchEl.addEventListener('input', e => {
            if (isComposing || e.isComposing) return;
            const pos = e.target.selectionStart ?? String(e.target.value || '').length;
            applySearch(e.target.value, pos);
        });
    }
    root.querySelector('#st-gmdp-wbi-more')?.addEventListener('click', () => {
        wbIndexUiState.pageSize += 120;
        renderWbIndexPane();
    });
    root.querySelectorAll('[data-wbi-pin]').forEach(btn => btn.addEventListener('click', () => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        const st = ensureChatStore(ctx.chatMetadata);
        if (!st.wbIndex) return;
        const key = btn.dataset.wbiPin;
        const set = new Set(Array.isArray(st.wbIndex.pinnedKeys) ? st.wbIndex.pinnedKeys : []);
        if (set.has(key)) set.delete(key); else set.add(key);
        st.wbIndex.pinnedKeys = Array.from(set);
        void saveChatMeta(); renderWbIndexPane();
    }));
    root.querySelectorAll('[data-wbi-del]').forEach(btn => btn.addEventListener('click', () => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        const st = ensureChatStore(ctx.chatMetadata);
        if (!st.wbIndex) return;
        const key = btn.dataset.wbiDel;
        st.wbIndex.items = (st.wbIndex.items || []).filter(it => String(it.keyId || wbItemKey(it)) !== key);
        st.wbIndex.pinnedKeys = (st.wbIndex.pinnedKeys || []).filter(k => k !== key);
        recomputeWbIndexSummary(st.wbIndex);
        void saveChatMeta();
        void persistSharedWbIndexIfEnabled(ctx, getSettings(), st.wbIndex);
        renderWbIndexPane();
    }));
}

async function sendWritersRoomMessage(text) {
    const clean = String(text || '').trim();
    if (!clean || writersRoomBusy) return;
    const ctx = getContext();
    const cfg = getSettings();
    if (!ctx?.chatMetadata) return;
    const profile = resolveApiProfile(requestSettings(ctx, cfg), cfg.activeProfileId);
    if (!normalizeBaseUrl(profile.apiUrl) || !profile.model) {
        showTopToast('error', '请先配置 API', '在「接口与高级」填好 Base URL 和模型', { autoHideMs: 3000 });
        return;
    }
    const startChatId = ctx?.chatId ?? null;
    const mySeq = ++writersRoomSeq;
    writersRoomAbortCtrl?.abort();
    const ctrl = new AbortController();
    writersRoomAbortCtrl = ctrl;
    const store = ensureChatStore(ctx.chatMetadata);
    store.writersRoomHistory.push({ role: 'user', content: clean, at: Date.now() });
    void saveChatMeta();
    writersRoomBusy = true;
    renderWritersRoomPane();
    try {
        const recent = resolveRecentTimelineSnapshots({ chat: Array.isArray(ctx.chat) ? ctx.chat : [], chatMetadata: ctx.chatMetadata, limit: 1 });
        const rawDir = recent[0]?.directorText || '';
        const dirText = writersRoomSpoilerAware ? rawDir : buildMainModelDirectorView(rawDir, { physicalAntiSpoiler: true, stripWhiteBear: true }).text;
        const messages = buildWritersRoomMessages({
            history: store.writersRoomHistory.slice(0, -1),
            userMessage: clean,
            spoilerAware: writersRoomSpoilerAware,
            directorText: dirText,
            cardSummary: buildCardContextSnippet(ctx),
            flavorProfileXml: getActiveFlavorXml(ctx, cfg),
            loadBearingWalls: getLoadBearingWalls(ctx),
        });
        const res = await callDirectorWithRetry({
            ...profile,
            responseFormat: 'json',
            temperature: 0.75,
            maxTokens: 4096,
            timeoutSec: 90,
            stream: false,
            autoRetryCount: 0,
        }, messages, {
            validateAndParse: content => parseWritersRoomResponse(content),
            getRequestHeaders: ctx.getRequestHeaders,
            signal: ctrl.signal,
        });
        if (mySeq !== writersRoomSeq || (getContext()?.chatId ?? null) !== startChatId) return;
        store.writersRoomHistory.push({ role: 'assistant', content: res.parsed.reply, summary: res.parsed.summary, at: Date.now() });
        store.writersRoomHistory = store.writersRoomHistory.slice(-24);
        await saveChatMeta();
    } catch (err) {
        if (mySeq !== writersRoomSeq || (getContext()?.chatId ?? null) !== startChatId || ctrl.signal.aborted) return;
        store.writersRoomHistory.push({ role: 'assistant', content: `调用失败：${String(err?.message || err)}`, summary: '', at: Date.now() });
    } finally {
        if (mySeq === writersRoomSeq) {
            writersRoomBusy = false;
            if (writersRoomAbortCtrl === ctrl) writersRoomAbortCtrl = null;
            renderWritersRoomPane();
        }
    }
}

function renderWritersRoomPane() {
    if (!modalRootEl) return;
    const root = modalRootEl.querySelector('#st-gmdp-roundtable-root');
    if (!root) return;
    const ctx = getContext();
    const hist = ctx?.chatMetadata ? (ensureChatStore(ctx.chatMetadata).writersRoomHistory || []) : [];
    root.innerHTML = `
        <div class="st-gmdp-card-head">
            <span class="st-gmdp-card-title"><i class="fa-solid fa-mug-hot"></i> 场外总编圆桌（不污染主聊天）</span>
            <div class="st-gmdp-btn-row" style="gap:6px;">
                <label style="font-size:12px;display:flex;align-items:center;gap:5px;"><input type="checkbox" id="st-gmdp-wr-spoiler" ${writersRoomSpoilerAware ? 'checked' : ''} /> 剧透顾问模式${renderParamHelpBtn('writersRoomSpoilerAware')}</label>
                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-wr-clear">清空对话</button>
            </div>
        </div>
        <div class="st-gmdp-wr-log" id="st-gmdp-wr-log">
            ${hist.length === 0 ? '<div class="st-gmdp-hint">随时和导演聊剧情思路、人物走向或哪里觉得不对劲；聊出好点子可直接点按钮钉成便签或常驻底线。默认不剧透。</div>' : hist.map((m, idx) => `
                <div class="st-gmdp-wr-msg ${m.role === 'user' ? 'is-user' : 'is-assistant'}">
                    <div class="st-gmdp-wr-msg-text">${escapeHtml(String(m.content || '').trim())}</div>
                    ${m.summary ? `
                        <div class="st-gmdp-wr-summary">
                            <span><strong>可落地共识：</strong>${escapeHtml(m.summary)}</span>
                            <div class="st-gmdp-btn-row" style="gap:5px;">
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" data-wr-pin-next="${idx}" title="只用于下一章细纲，生效一次后自动清空">只用于下一章</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-wr-pin-low="${idx}">钉入读者便签</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-wr-pin-high="${idx}">钉入编辑指令</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" data-wr-pin-wall="${idx}">钉为常驻底线</button>
                            </div>
                        </div>` : ''}
                </div>
            `).join('')}
        </div>
        <div class="st-gmdp-btn-row" style="margin-top:8px;gap:6px;">
            <input type="text" id="st-gmdp-wr-input" placeholder="例如：想让两人关系自然升温但不突兀，给我两个切口" style="flex:1 1 220px;" />
            <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-wr-send" ${writersRoomBusy ? 'disabled' : ''}>${writersRoomBusy ? '思考中…' : '发送'}</button>
        </div>
    `;
    const log = root.querySelector('#st-gmdp-wr-log');
    if (log) log.scrollTop = log.scrollHeight;
    root.querySelector('#st-gmdp-wr-spoiler')?.addEventListener('change', e => { writersRoomSpoilerAware = Boolean(e.target.checked); });
    root.querySelector('#st-gmdp-wr-clear')?.addEventListener('click', () => {
        const c = getContext(); if (!c?.chatMetadata) return;
        ensureChatStore(c.chatMetadata).writersRoomHistory = [];
        void saveChatMeta();
        renderWritersRoomPane();
    });
    const sendAction = () => {
        const inp = root.querySelector('#st-gmdp-wr-input');
        const val = inp?.value || '';
        if (inp) inp.value = '';
        void sendWritersRoomMessage(val);
    };
    root.querySelector('#st-gmdp-wr-send')?.addEventListener('click', sendAction);
    root.querySelector('#st-gmdp-wr-input')?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAction(); } });
    const pinNote = (idx, weight, scope = 'persistent') => {
        const c = getContext(); const s = scrubWhiteBearClauses(hist[idx]?.summary || '');
        if (!c?.chatMetadata || !s) return;
        const slotName = scope === 'turn' ? 'turn' : 'persistent';
        saveChatReaderNoteSlot(c.chatMetadata, slotName, { enabled: true, weight, content: s });
        void saveChatMeta(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
        const label = slotName === 'turn' ? '已写入「本轮微调」槽' : (weight === 'high' ? '已写入「常驻编辑指令」槽' : '已写入「常驻读者便签」槽');
        showTopToast('ready', label, s.slice(0, 40), { autoHideMs: 2600 });
    };
    root.querySelectorAll('[data-wr-pin-next]').forEach(b => b.addEventListener('click', () => pinNote(Number(b.dataset.wrPinNext), 'high', 'turn')));
    root.querySelectorAll('[data-wr-pin-low]').forEach(b => b.addEventListener('click', () => pinNote(Number(b.dataset.wrPinLow), 'low')));
    root.querySelectorAll('[data-wr-pin-high]').forEach(b => b.addEventListener('click', () => pinNote(Number(b.dataset.wrPinHigh), 'high')));
    root.querySelectorAll('[data-wr-pin-wall]').forEach(b => b.addEventListener('click', () => {
        const c = getContext(); const s = scrubWhiteBearClauses(hist[Number(b.dataset.wrPinWall)]?.summary || '');
        if (!c?.chatMetadata || !s) return;
        const st = ensureChatStore(c.chatMetadata);
        st.loadBearingWalls = [...(st.loadBearingWalls || []), { text: s, at: Date.now() }].slice(-3);
        void saveChatMeta(); renderLoadBearingWallsUI();
        showTopToast('ready', '已钉为常驻底线', s.slice(0, 40), { autoHideMs: 2600 });
    }));
}

function bindV2Events(bd) {
    bd.querySelector('#st-gmdp-ov-flavor')?.addEventListener('click', () => setActiveTab('flavor'));
    bd.querySelector('#st-gmdp-ov-dice')?.addEventListener('click', () => setActiveTab('dice'));
    bd.querySelector('#st-gmdp-wall-add')?.addEventListener('click', () => {
        const ctx = getContext(); const inp = bd.querySelector('#st-gmdp-wall-input');
        const text = String(inp?.value || '').trim();
        if (!ctx?.chatMetadata || !text) return;
        const st = ensureChatStore(ctx.chatMetadata);
        st.loadBearingWalls = [...(st.loadBearingWalls || []), { text, at: Date.now() }].slice(-3);
        if (inp) inp.value = '';
        void saveChatMeta(); renderLoadBearingWallsUI();
    });
    bd.querySelector('#st-gmdp-physical-antispoiler')?.addEventListener('change', e => {
        getSettings().physicalAntiSpoiler = Boolean(e.target.checked); saveSettings(); applyExtensionPrompt(null);
    });
    bd.querySelector('#st-gmdp-strip-whitebear')?.addEventListener('change', e => {
        getSettings().stripWhiteBear = Boolean(e.target.checked); saveSettings(); applyExtensionPrompt(null);
    });
    bd.querySelector('#st-gmdp-archive-restore')?.addEventListener('click', async () => {
        const c = getContext(); if (!c?.chatId || !c?.chatMetadata) return;
        const archive = await loadDualSlotArchive(c.chatId);
        if (!archive) {
            showTopToast('error', '未找到本地存档备份', '当前聊天还没有独立备份文件', { autoHideMs: 3000 });
            return;
        }
        const st = ensureChatStore(c.chatMetadata);
        const ok = applyArchiveSlotToStore(st, archive, 'current') || applyArchiveSlotToStore(st, archive, 'previous');
        if (ok) {
            void saveChatMeta(); renderOverviewAndOrb(); renderDicePane();
            showTopToast('ready', '已从本地备份恢复', '大纲、伏笔、追线与便签已还原', { autoHideMs: 3000 });
        }
    });
    bd.querySelector('#st-gmdp-tpl-export')?.addEventListener('click', () => {
        const ctx = getContext();
        const snap = ctx?.chatMetadata ? resolveActiveSnapshot({ chat: Array.isArray(ctx.chat) ? ctx.chat : [], chatMetadata: ctx.chatMetadata }) : null;
        const payload = {
            format: 'st_gm_template_v2',
            exportedAt: new Date().toISOString(),
            commEra: getActiveCommEra(ctx, getSettings()),
            flavorProfile: getActiveFlavorProfile(ctx, getSettings()),
            loadBearingWalls: getLoadBearingWalls(ctx),
            genesisDirectorText: snap?.directorText || '',
        };
        downloadFile(`gm-genesis-template-${Date.now()}.json`, JSON.stringify(payload, null, 2));
    });
    bd.querySelector('#st-gmdp-tpl-import')?.addEventListener('click', () => bd.querySelector('#st-gmdp-tpl-file')?.click());
    bd.querySelector('#st-gmdp-tpl-file')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        const startCtx = getContext();
        const startChatId = startCtx?.chatId ?? null;
        if (!startCtx?.chatMetadata) {
            e.target.value = '';
            return;
        }
        try {
            const rawText = await file.text();
            const ctx = getContext();
            if (!ctx?.chatMetadata || (ctx?.chatId ?? null) !== startChatId) return;
            const data = JSON.parse(rawText);
            if (!data || typeof data !== 'object' || Array.isArray(data) || data.format !== 'st_gm_template_v2') {
                throw new Error('非有效的 st_gm_template_v2 开局格局模板文件');
            }
            if (data.genesisDirectorText !== undefined && data.genesisDirectorText !== null && typeof data.genesisDirectorText !== 'string') {
                throw new Error('模板中的 genesisDirectorText 字段必须是字符串');
            }
            if (data.flavorProfile !== undefined && data.flavorProfile !== null && (typeof data.flavorProfile !== 'object' || Array.isArray(data.flavorProfile))) {
                throw new Error('模板中的 flavorProfile 字段必须是对象');
            }
            const nextDirectorText = typeof data.genesisDirectorText === 'string' ? data.genesisDirectorText.trim() : '';
            const normFlavor = data.flavorProfile ? normalizeFlavorProfile(data.flavorProfile) : null;
            const nextEra = (data.commEra && isOwnCommEra(data.commEra)) ? data.commEra : null;
            const nextWalls = Array.isArray(data.loadBearingWalls)
                ? data.loadBearingWalls
                    .filter(w => w && (typeof w === 'string' || typeof w.text === 'string'))
                    .map(w => ({ text: String(typeof w === 'string' ? w : w.text).trim().slice(0, 120), at: Date.now() }))
                    .filter(w => w.text)
                    .slice(0, 3)
                : null;
            const st = ensureChatStore(ctx.chatMetadata);
            if (nextDirectorText && st.snapshots?.['0::0'] && !window.confirm('当前聊天已存在 #0 开局预推快照，确认覆盖吗？')) {
                return;
            }
            if (normFlavor) st.flavorProfile = normFlavor;
            if (nextEra) st.commEra = nextEra;
            if (nextWalls) st.loadBearingWalls = nextWalls;
            if (nextDirectorText) {
                saveSnapshot(ctx.chatMetadata, {
                    floorIndex: 0, swipeId: 0, directorText: nextDirectorText,
                    source: 'genesis', verdict: VERDICTS.KEEP_EVOLVE, appealScore: 7, dropoffRisk: '低',
                });
            }
            await saveChatMeta(); applyExtensionPrompt(null); renderOverviewAndOrb(); renderLoadBearingWallsUI();
            showTopToast('ready', '开局格局模板已导入', '已加载调味台、传讯时代与初始大纲', { autoHideMs: 2800 });
        } catch (err) {
            showTopToast('error', '模板导入失败', String(err?.message || err), { autoHideMs: 3600 });
        } finally {
            e.target.value = '';
        }
    });
}

function closeTopPopoversOnly() {
    if (!modalRootEl) return;
    modalRootEl.querySelector('#st-gmdp-top-more-pop')?.classList.add('is-hidden');
    modalRootEl.querySelector('#st-gmdp-style-popover')?.classList.add('is-hidden');
    syncOpenPopoverLayer();
}

function closeMobilePopovers() {
    if (!modalRootEl) return;
    modalRootEl.querySelector('#st-gmdp-more-sheet')?.classList.add('is-hidden');
    modalRootEl.querySelector('#st-gmdp-more-backdrop')?.classList.add('is-hidden');
    modalRootEl.querySelector('#st-gmdp-mnav-more')?.setAttribute('aria-expanded', 'false');
    document.body?.classList.remove('st-gmdp-more-open');
    closeTopPopoversOnly();
}

function setActiveTab(tab) {
    flushFlavorSave();
    activeTab = tab;
    if (!modalRootEl) return;
    closeMobilePopovers();
    modalRootEl.querySelectorAll('.st-gmdp-nav-btn').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
    modalRootEl.querySelectorAll('.st-gmdp-pane').forEach(p => p.classList.toggle('is-active', p.dataset.pane === tab));
    modalRootEl.querySelectorAll('.st-gmdp-more-item').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
    const primaryTabs = new Set(['overview', 'notes', 'fate', 'flavor']);
    modalRootEl.querySelectorAll('.st-gmdp-mnav-btn').forEach(b => {
        if (b.dataset.tab) b.classList.toggle('is-active', b.dataset.tab === tab);
        else if (b.id === 'st-gmdp-mnav-more') b.classList.toggle('is-active', !primaryTabs.has(tab));
    });
    renderTabBriefBar(tab);
    const stage = modalRootEl.querySelector('.st-gmdp-stage');
    if (stage) stage.scrollTop = 0;
    if (tab === 'overview') { renderOverviewAndOrb(); renderLoadBearingWallsUI(); }
    if (tab === 'notes') renderReaderNoteViews();
    if (tab === 'presets') renderPresetsPane();
    if (tab === 'flavor') renderFlavorMixerPane();
    if (tab === 'dice') renderDicePane();
    if (tab === 'fate') renderFateCardsPane();
    if (tab === 'wbindex') renderWbIndexPane();
    if (tab === 'roundtable') renderWritersRoomPane();
    if (tab === 'settings') renderFateUnlockSettingsCard();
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
    bd.setAttribute('data-ui-style', normalizeUiStyle(cfg.uiStyle));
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
    const mobileCheckBtn = modalRootEl.querySelector('#st-gmdp-mobile-update-btn');
    if (mobileCheckBtn) {
        mobileCheckBtn.disabled = updateState.checking;
        mobileCheckBtn.innerHTML = updateState.checking
            ? '<i class="fa-solid fa-spinner fa-spin"></i> 检查中'
            : (show ? `<i class="fa-solid fa-cloud-arrow-down"></i> ${updateState.updated ? '已更新' : `v${escapeHtml(updateState.remoteVersion)}`}` : '<i class="fa-solid fa-rotate"></i> 检查更新');
    }
    const topMoreDot = modalRootEl.querySelector('#st-gmdp-top-more-dot');
    if (topMoreDot) {
        topMoreDot.classList.toggle('is-hidden', !(show || runtimeLog.countErrors() > 0));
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
        let manifestUrl = '';
        try {
            manifestUrl = new URL('./manifest.json', import.meta.url).href;
        } catch {
            manifestUrl = '';
        }
        const res = await triggerExtensionUpdate({
            extensionName: extName,
            getRequestHeaders: getContext()?.getRequestHeaders,
            currentVersion: APP_VERSION,
            expectedVersion: updateState.remoteVersion,
            manifestUrl,
        });
        if (res.ok) {
            updateState.updated = true;
            updateState.hasUpdate = false;
            updateState.shortCommitHash = res.shortCommitHash || '';
            const verLabel = res.verifiedVersion || updateState.remoteVersion;
            showTopToast(
                'ready',
                res.alreadyOnDisk ? `磁盘已是 v${verLabel}` : `已更新至 v${verLabel}`,
                res.alreadyOnDisk ? '请按 Ctrl+F5（手机清缓存强刷）加载新版' : '点击横幅或按 Ctrl+F5 强刷生效',
                { autoHideMs: 6000 },
            );
        } else {
            updateState.error = res.error || '更新失败，请在酒馆扩展面板手动点更新。';
            showTopToast('error', '未完成更新', updateState.error.slice(0, 64), { autoHideMs: 6500 });
        }
    } finally {
        updateState.updating = false;
        renderUpdateBanner();
    }
}

function openModal(tab = 'overview') {
    if (!modalRootEl) mountFloatingModal();
    modalOpen = true;
    document.body?.classList.toggle('st-gmdp-modal-open', true);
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
    flushFlavorSave();
    document.getElementById('st-gmdp-confirm-backdrop')?.remove();
    closeMobilePopovers();
    fateCardsController?.teardown();
    modalOpen = false;
    document.body?.classList.toggle('st-gmdp-modal-open', false);
    modalRootEl.classList.add('is-hidden');
    syncOpenPopoverLayer();
    lockSpoilers();
}

function toggleStickyNote(forceOpen = null) {
    const cfg = getSettings();
    const buriedByPopover = Boolean(
        cfg.stickyOpen
        && typeof document !== 'undefined'
        && document.body?.classList?.contains('st-gmdp-popover-open'),
    );
    cfg.stickyOpen = forceOpen === null ? (buriedByPopover ? true : !cfg.stickyOpen) : Boolean(forceOpen);
    saveSettings();
    if (cfg.stickyOpen) closeMobilePopovers();
    if (!stickyEl || stickyEl.isConnected === false) mountStickyNote();
    applyThemeClass();
    renderReaderNoteViews();
    if (cfg.stickyOpen) bringFloatingWinToFront(stickyEl);
}

function updateLogBadge() {
    const errCount = runtimeLog.countErrors();
    const badge = document.getElementById('st-gmdp-log-badge');
    if (badge) {
        badge.textContent = errCount > 0 ? String(errCount) : '';
        badge.style.display = errCount > 0 ? 'inline-flex' : 'none';
    }
    const mBadge = document.getElementById('st-gmdp-top-log-badge');
    if (mBadge) {
        mBadge.textContent = errCount > 0 ? String(errCount) : '';
        mBadge.style.display = errCount > 0 ? 'inline-flex' : 'none';
    }
    const topMoreDot = modalRootEl?.querySelector('#st-gmdp-top-more-dot');
    if (topMoreDot) {
        topMoreDot.classList.toggle('is-hidden', !(errCount > 0 || updateState.hasUpdate || updateState.updated));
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
            formatLocalLogTime(e.at),
            `Stage ${escapeHtml(e.stage)}`,
            escapeHtml(e.event),
            e.model ? escapeHtml(e.model) : '',
            e.latencyMs !== null ? `${(e.latencyMs / 1000).toFixed(1)}s` : '',
            e.finishReason ? `结束原因=${escapeHtml(e.finishReason)}` : '',
            e.rawChars !== null ? `输出=${e.rawChars}字` : '',
            e.reasoningChars !== null ? `思考=${e.reasoningChars}字` : '',
        ].filter(Boolean).join(' · ');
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
            ${hintHtml}${issueHtml}${rawHtml}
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
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(txt);
                showTopToast('ready', title, sub, { autoHideMs: 3200 });
                return;
            }
        } catch { /* fall through to execCommand fallback */ }
        try {
            const ta = document.createElement('textarea');
            ta.value = txt;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            const ok = document.execCommand?.('copy');
            ta.remove();
            if (ok) {
                showTopToast('ready', title, sub, { autoHideMs: 3200 });
                return;
            }
        } catch { /* fall through to manual dialog */ }
        showTextCopyDialog(title, '浏览器未允许自动写入剪贴板，请全选复制。', txt);
    };
    el.querySelector('#st-gmdp-log-copy-safe')?.addEventListener('click', () => void copyText(runtimeLog.formatSanitizedText(), '已复制脱敏日志', '已剥离 API Key 与 rawPreview'));
    el.querySelector('#st-gmdp-log-copy-full')?.addEventListener('click', () => void copyText(runtimeLog.formatFullLocalText(), '已复制完整日志（本地排查）', '包含 rawPreview，发群前请自查'));

    // Drag support for desktop
    el.addEventListener('pointerdown', () => bringFloatingWinToFront(el));
    makeDraggable(el, el.querySelector('#st-gmdp-log-drag'));
    runtimeLog.subscribe(() => renderLogWindow());
    applyThemeClass();
}

function toggleLogWindow(forceOpen = null) {
    const buriedByPopover = Boolean(
        logWinOpen
        && typeof document !== 'undefined'
        && document.body?.classList?.contains('st-gmdp-popover-open'),
    );
    logWinOpen = forceOpen === null ? (buriedByPopover ? true : !logWinOpen) : Boolean(forceOpen);
    if (logWinOpen) closeMobilePopovers();
    if (!logWinEl || logWinEl.isConnected === false) mountLogWindow();
    applyThemeClass();
    renderLogWindow();
    clampFloatingEl(logWinEl);
    if (logWinOpen) bringFloatingWinToFront(logWinEl);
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
    bd.setAttribute('data-ui-style', normalizeUiStyle(cfg.uiStyle));
    const activeStyleObj = UI_STYLE_THEMES.find(t => t.id === normalizeUiStyle(cfg.uiStyle)) || UI_STYLE_THEMES[0];
    bd.innerHTML = `
        <div id="st-gmdp-window" role="dialog" aria-modal="true" aria-label="追更总编工作台">
            <div class="st-gmdp-topbar">
                <div class="st-gmdp-brand">
                    <div class="st-gmdp-brand-mark"><i class="fa-solid fa-feather-pointed"></i></div>
                    <div style="min-width:0;">
                        <h3 class="st-gmdp-brand-title">追更总编</h3>
                        <div class="st-gmdp-brand-sub">拍细纲 · 盯评分 · 收便签——让酒馆聊天变成长篇追更</div>
                    </div>
                </div>
                <div class="st-gmdp-top-actions">
                    <button type="button" class="st-gmdp-update-pill is-hidden st-gmdp-desktop-only" id="st-gmdp-update-pill" title="点击跳转到总览更新"></button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-desktop-only" id="st-gmdp-open-logs" title="打开常驻运行日志小窗（复盘大纲 + 章前细纲）"><i class="fa-solid fa-terminal"></i> 日志<span id="st-gmdp-log-badge" class="st-gmdp-log-badge" style="display:none;"></span></button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-open-sticky" title="弹出角落读者便签"><i class="fa-regular fa-note-sticky"></i> 便签</button>
                    <div class="st-gmdp-style-picker-wrap st-gmdp-desktop-only">
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-style-trigger" id="st-gmdp-style-toggle" title="切换 5 套前端视觉风格与配色"><i class="fa-solid fa-palette"></i> <span id="st-gmdp-style-current">${escapeHtml(activeStyleObj.name)}</span></button>
                        <div class="st-gmdp-style-popover is-hidden" id="st-gmdp-style-popover" role="menu" aria-label="选择外观风格">
                            <div class="st-gmdp-style-pop-head">
                                <span>前端风格与色板</span>
                                <span class="st-gmdp-style-pop-sub">可与暗/亮按钮自由组合</span>
                            </div>
                            <div class="st-gmdp-style-grid">
                                ${UI_STYLE_THEMES.map(t => `
                                    <button type="button" class="st-gmdp-style-item ${t.id === activeStyleObj.id ? 'is-active' : ''}" data-ui-style-pick="${t.id}" role="menuitem">
                                        <span class="st-gmdp-style-swatches">${t.swatches.map(hex => `<i style="background:${hex};"></i>`).join('')}</span>
                                        <span class="st-gmdp-style-meta">
                                            <strong>${escapeHtml(t.name)} <em>${escapeHtml(t.tag)}</em></strong>
                                            <small>${escapeHtml(t.desc)}</small>
                                        </span>
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-desktop-only" id="st-gmdp-theme-toggle" title="切换暗色/纸感亮色"><i class="fa-solid fa-circle-half-stroke"></i></button>
                    <div class="st-gmdp-top-more-wrap">
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-top-more-btn" id="st-gmdp-top-more-btn" aria-label="更多操作" title="日志、主题与外观"><i class="fa-solid fa-ellipsis"></i><span class="st-gmdp-top-more-dot is-hidden" id="st-gmdp-top-more-dot" aria-hidden="true"></span></button>
                        <div class="st-gmdp-top-more-pop is-hidden" id="st-gmdp-top-more-pop" role="menu" aria-label="快捷工具">
                            <button type="button" class="st-gmdp-top-more-item" id="st-gmdp-top-open-logs" role="menuitem"><i class="fa-solid fa-terminal"></i><span>运行日志</span><span id="st-gmdp-top-log-badge" class="st-gmdp-log-badge" style="display:none;margin-left:auto;"></span></button>
                            <button type="button" class="st-gmdp-top-more-item" id="st-gmdp-top-theme-toggle" role="menuitem"><i class="fa-solid fa-circle-half-stroke"></i><span>切换明暗外观</span></button>
                            <div class="st-gmdp-top-more-styles" aria-label="外观配色">
                                ${UI_STYLE_THEMES.map(t => `
                                    <button type="button" class="st-gmdp-style-swatch-btn ${t.id === activeStyleObj.id ? 'is-active' : ''}" data-ui-style-pick="${t.id}" title="${escapeHtml(t.name)}">
                                        <span class="st-gmdp-style-swatch-dot" style="background:${t.swatches[1]};"></span>
                                        <span>${escapeHtml(t.name.slice(0, 2))}</span>
                                    </button>
                                `).join('')}
                            </div>
                            <div class="st-gmdp-top-more-meta">
                                <span>v${APP_VERSION}</span>
                                ${edition.updates ? '<button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-mobile-update-btn"><i class="fa-solid fa-rotate"></i> 检查更新</button>' : ''}
                            </div>
                        </div>
                    </div>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-close" title="关闭并自动上锁" aria-label="关闭工作台">×</button>
                </div>
            </div>

            <div class="st-gmdp-shell">
                <nav class="st-gmdp-rail" aria-label="工作台导航">
                    <div class="st-gmdp-rail-group">日常追更</div>
                    <button type="button" class="st-gmdp-nav-btn is-active" data-tab="overview"><i class="fa-solid fa-gauge-high st-gmdp-nav-icon"></i> 总览与评分</button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="notes"><i class="fa-regular fa-comments st-gmdp-nav-icon"></i> 读者便签 <span class="st-gmdp-nav-tag">轻重两档</span></button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="fate"><i class="fa-solid fa-wand-sparkles st-gmdp-nav-icon"></i> 奇遇抽卡 <span id="st-gmdp-fate-nav-dot" class="st-gmdp-fate-dot is-hidden" aria-hidden="true"></span></button>
                    <div class="st-gmdp-rail-group">剧情工具</div>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="flavor"><i class="fa-solid fa-wand-magic-sparkles st-gmdp-nav-icon"></i> 剧情调味台</button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="dice"><i class="fa-solid fa-dice st-gmdp-nav-icon"></i> 破壁骰子</button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="wbindex"><i class="fa-solid fa-book-atlas st-gmdp-nav-icon"></i> 世界书索引</button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="roundtable"><i class="fa-solid fa-mug-hot st-gmdp-nav-icon"></i> 总编圆桌</button>
                    <div class="st-gmdp-rail-group">设置与参考</div>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="guide"><i class="fa-solid fa-graduation-cap st-gmdp-nav-icon"></i> 新手教程 <span class="st-gmdp-nav-tag is-accent">入门</span></button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="presets"><i class="fa-solid fa-scroll st-gmdp-nav-icon"></i> 提示词预设 <span class="st-gmdp-nav-tag">可改</span></button>
                    <button type="button" class="st-gmdp-nav-btn" data-tab="settings"><i class="fa-solid fa-sliders st-gmdp-nav-icon"></i> 接口与高级</button>
                    ${edition.navigation || ''}
                    <button type="button" class="st-gmdp-nav-btn" data-tab="spoiler"><i class="fa-solid fa-lock st-gmdp-nav-icon"></i> 后台剧透</button>
                    <div class="st-gmdp-rail-foot">
                        <span class="st-gmdp-rail-version">v${APP_VERSION}</span>
                        ${edition.updates ? '<button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-update-check-btn" id="st-gmdp-update-check-btn" title="检查公开版是否有新版本"><i class="fa-solid fa-rotate"></i> 检查更新</button>' : ''}
                    </div>
                </nav>

                <main class="st-gmdp-stage">
                    <details class="st-gmdp-tab-brief" id="st-gmdp-tab-brief">
                        <summary class="st-gmdp-tab-brief-head">
                            <span class="st-gmdp-tab-brief-ico" id="st-gmdp-tab-brief-ico"></span>
                            <span class="st-gmdp-tab-brief-title" id="st-gmdp-tab-brief-title"></span>
                            <span class="st-gmdp-tab-brief-tagline" id="st-gmdp-tab-brief-tagline"></span>
                            <span class="st-gmdp-tab-brief-chevron"><span>本页导览</span> <i class="fa-solid fa-chevron-down"></i></span>
                        </summary>
                        <div class="st-gmdp-tab-brief-body" id="st-gmdp-tab-brief-body"></div>
                    </details>
                    <div class="st-gmdp-help-bar is-hidden" id="st-gmdp-param-help-bar">
                        <span class="st-gmdp-help-bar-ico" aria-hidden="true"><i class="fa-solid fa-circle-info"></i></span>
                        <span id="st-gmdp-param-help-text"></span>
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-param-help-close">收起</button>
                    </div>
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
                                    <span class="st-gmdp-step-num">③ 先生成开局大纲或直接开聊</span>
                                    <span class="st-gmdp-step-desc">点「先生成开局大纲」先布置活舞台，或直接发消息让导演自动跟进。</span>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-onb-step3">了解玩法</button>
                                </div>
                            </div>
                        </div>
                        <div class="st-gmdp-hero" id="st-gmdp-hero-card"></div>
                        <div class="st-gmdp-card st-gmdp-console">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-sliders"></i> 运行控制</span>
                                <div class="st-gmdp-btn-row">
                                    <span id="st-gmdp-status-badge" class="st-gmdp-badge is-idle">待机中</span>
                                    <span id="st-gmdp-note-active-badge" class="st-gmdp-pill">读者便签未启用</span>
                                </div>
                            </div>
                            <div class="st-gmdp-master-switch-bar ${cfg.enabled ? '' : 'is-off'}" id="st-gmdp-master-bar">
                                <div class="st-gmdp-master-info">
                                    <div class="st-gmdp-master-title">
                                        <span>总开关</span>
                                        <span id="st-gmdp-master-state" class="st-gmdp-badge ${cfg.enabled ? 'is-ok' : 'is-err'}">${cfg.enabled ? '运行中' : '已关闭'}</span>
                                    </div>
                                    <div class="st-gmdp-master-sub">控制所有注入、章前细纲（Stage B）与复盘大纲（Stage A）；关闭后不向主模型发送任何内容（手动重评仍可调试）</div>
                                </div>
                                ${toggleButton('enabled', cfg.enabled ? '已开启' : '已关闭', 'power-off', cfg.enabled)}
                            </div>
                            <div class="st-gmdp-toggle-grid ${cfg.enabled ? '' : 'is-master-off'}" id="st-gmdp-console-toggles" role="group" aria-label="子功能开关">
                                <span>${toggleButton('autorun', '复盘大纲（Stage A）', 'arrows-rotate', cfg.autoRunAfterTurn)}</span>
                                <span>${toggleButton('arch-quick', '章前细纲（Stage B）', 'list-check', cfg.chapterArchitectEnabled)}</span>
                            </div>
                            <div id="st-gmdp-word-alert" class="st-gmdp-warn-note" style="display:none;flex-direction:column;gap:8px;margin-top:8px;">
                                <div><strong>提醒：你已开启「开启细纲（Stage B）」，但还没填目标正文字数。</strong>建议立刻填入你预设里要求的正文区间（例如 <code>1000~2000</code>），细纲建议长度会自动跟着正文体量缩放，不会写出过重或过干的骨架。如果你靠主预设里的字数宏动态控制，也可以在「接口与高级 → 字数宏」里填写宏名。</div>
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
                                <span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-btn-primary" id="st-gmdp-run-auto"><i class="fa-solid fa-play"></i> 重跑大纲与点评</button>${renderParamHelpBtn('runDirectorNow')}</span>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-danger" id="st-gmdp-stop-run" style="display:none;"><i class="fa-solid fa-stop"></i> 停止生成</button>
                                <span style="display:inline-flex;align-items:center;gap:4px;"><button type="button" class="st-gmdp-btn st-gmdp-rewrite-audit-btn" id="st-gmdp-rewrite-by-audit" title="带本楼最新低分问题新建 Swipe 重写本楼正文（保留旧版正文对比，不依赖外部重写插件）"><i class="fa-solid fa-wand-sparkles"></i> 按本楼痛点重写正文</button>${renderParamHelpBtn('rewriteAuditBtn')}</span>
                                <button type="button" class="st-gmdp-btn" id="st-gmdp-run-skeptic" title="保留既有伏笔与大纲骨架，带挑刺视角重新审视并如实打分"><i class="fa-solid fa-magnifying-glass-chart"></i> 严格重评</button>
                        <button type="button" class="st-gmdp-btn" id="st-gmdp-run-rebuild"><i class="fa-solid fa-rotate"></i> 推倒重排大纲</button>
                                <button type="button" class="st-gmdp-btn" id="st-gmdp-run-genesis"><i class="fa-solid fa-seedling"></i> 先生成开局大纲</button>
                                <div class="st-gmdp-btn-row st-gmdp-utility">
                                    <button type="button" class="st-gmdp-btn" id="st-gmdp-err-open-logs" title="运行日志" aria-label="运行日志"><i class="fa-solid fa-terminal"></i></button>
                                    <button type="button" class="st-gmdp-btn" id="st-gmdp-export-chat" title="导出本聊快照" aria-label="导出本聊快照"><i class="fa-solid fa-download"></i></button>
                                    <button type="button" class="st-gmdp-btn" id="st-gmdp-import-chat" title="导入本聊快照备份" aria-label="导入本聊快照备份"><i class="fa-solid fa-upload"></i></button>
                                    <input type="file" id="st-gmdp-import-chat-file" accept=".json,application/json" style="display:none;" />
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-danger" id="st-gmdp-clear-chat" title="清空本聊快照" aria-label="清空本聊快照"><i class="fa-regular fa-trash-can"></i></button>
                                </div>
                            </div>
                        </div>
                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-bolt"></i> 常用快捷控制</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-ov-flavor"><i class="fa-solid fa-wand-magic-sparkles"></i> 调味台</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-ov-dice"><i class="fa-solid fa-dice"></i> 破壁骰子</button>
                                    <label class="st-gmdp-toast-toggle-pill" title="在画面边缘显示悬浮球入口与运行呼吸灯"><input type="checkbox" id="st-gmdp-ov-show-orb" ${cfg.showFloatingOrb !== false ? 'checked' : ''} /> <span>悬浮球</span></label>
                                    <label class="st-gmdp-toast-toggle-pill" title="关掉后后台推演、重试与完成不再弹顶部生成横条（改看悬浮球慢呼吸灯），仅报错时提醒"><input type="checkbox" id="st-gmdp-ov-show-toast" ${cfg.showTopToast !== false ? 'checked' : ''} /> <span>顶部生成横条</span></label>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-ov-guide"><i class="fa-solid fa-circle-question"></i> 新手教程</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-ov-sticky"><i class="fa-regular fa-note-sticky"></i> 弹出便签</button>
                                </div>
                            </div>
                            <div class="st-gmdp-field-grid-3">
                                <div class="st-gmdp-span-2 st-gmdp-tour-subgrid" id="st-gmdp-ov-words-group">
                                    <div class="st-gmdp-field">
                                        <label>目标单章最小字数（0=动态）${renderParamHelpBtn('targetWords')}</label>
                                        <input type="number" id="st-gmdp-ov-min-words" min="0" max="50000" step="100" value="${cfg.targetMinWords}" />
                                    </div>
                                    <div class="st-gmdp-field">
                                        <label>目标单章最大字数（0=动态）</label>
                                        <input type="number" id="st-gmdp-ov-max-words" min="0" max="50000" step="100" value="${cfg.targetMaxWords}" />
                                    </div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>读取历史楼层数（1~50）${renderParamHelpBtn('historyTurns')}</label>
                                    <input type="number" id="st-gmdp-ov-turns" min="1" max="50" value="${cfg.historyTurns}" />
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-2">
                                    <label>当前生效提示词预设</label>
                                    <select id="st-gmdp-ov-preset">${(cfg.promptPresets || []).map(p => `<option value="${escapeHtml(p.id)}" ${p.id === cfg.activePresetId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>注入位置${renderParamHelpBtn('injectPosition')}</label>
                                    <select id="st-gmdp-ov-pos">
                                        <option value="in_chat" ${cfg.injectPosition === 'in_chat' ? 'selected' : ''}>聊天内 IN_CHAT</option>
                                        <option value="in_prompt" ${cfg.injectPosition === 'in_prompt' ? 'selected' : ''}>主提示末尾</option>
                                        <option value="before_prompt" ${cfg.injectPosition === 'before_prompt' ? 'selected' : ''}>最前置</option>
                                        <option value="preset_slot" ${cfg.injectPosition === 'preset_slot' ? 'selected' : ''}>预设占位符</option>
                                    </select>
                                </div>
                                <div class="st-gmdp-field">
                                    <label title="控制 Stage A 大纲与点评自动更新的间隔；细纲（Stage B）仍按每次发消息运行">大纲与点评频率${renderParamHelpBtn('directorUpdateInterval')}</label>
                                    <select id="st-gmdp-ov-interval">
                                        <option value="1" ${cfg.directorUpdateInterval === 1 ? 'selected' : ''}>每个定稿回合</option>
                                        <option value="2" ${cfg.directorUpdateInterval === 2 ? 'selected' : ''}>每 2 个定稿回合</option>
                                        <option value="3" ${cfg.directorUpdateInterval === 3 ? 'selected' : ''}>每 3 个定稿回合</option>
                                        <option value="5" ${cfg.directorUpdateInterval === 5 ? 'selected' : ''}>每 5 个定稿回合</option>
                                        <option value="10" ${cfg.directorUpdateInterval === 10 ? 'selected' : ''}>每 10 个定稿回合</option>
                                    </select>
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-3" id="st-gmdp-ov-mode-group">
                                    <label>导演管多宽（随时可改）${renderParamHelpBtn('narrativeMode')}</label>
                                    <div class="st-gmdp-mode-grid" id="st-gmdp-ov-narrative-mode" role="group" aria-label="导演管多宽">
                                        <button type="button" class="st-gmdp-mode-card ${(cfg.narrativeMode || 'immersive') === 'immersive' ? 'is-active' : ''}" data-narrative-mode="immersive">
                                            <div class="st-gmdp-mode-card-head">
                                                <span><i class="fa-solid fa-masks-theater"></i> 沉浸扮演</span>
                                                <span class="st-gmdp-mode-badge">默认推荐</span>
                                            </div>
                                            <span class="st-gmdp-mode-desc">只管外部世界，不替你做决定；你的输入就是角色想法，世界随你改写。</span>
                                        </button>
                                        <button type="button" class="st-gmdp-mode-card ${cfg.narrativeMode === 'autopilot' ? 'is-active' : ''}" data-narrative-mode="autopilot">
                                            <div class="st-gmdp-mode-card-head">
                                                <span><i class="fa-solid fa-compass-drafting"></i> 半托管连载</span>
                                                <span class="st-gmdp-mode-badge">多管一点</span>
                                            </div>
                                            <span class="st-gmdp-mode-desc">提前排好「全书大主线 → 本卷冲突 → 接下来 2~4 章的大致安排」，你中途改道也会跟着改。</span>
                                        </button>
                                    </div>
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-3" id="st-gmdp-ov-scale-group">
                                    <label>小说体量档位（控制单卷动态尺度，随时可改）${renderParamHelpBtn('storyScale')}</label>
                                    <div class="st-gmdp-segmented is-wide" id="st-gmdp-ov-story-scale" role="group" aria-label="小说体量档位">
                                        <button type="button" class="st-gmdp-seg-btn ${normalizeStoryScale(cfg.storyScale) === 'short' ? 'is-active' : ''}" data-story-scale="short">短篇 · 5~15万字/卷</button>
                                        <button type="button" class="st-gmdp-seg-btn ${normalizeStoryScale(cfg.storyScale) === 'medium' ? 'is-active' : ''}" data-story-scale="medium">中篇 · 15~35万字/卷</button>
                                        <button type="button" class="st-gmdp-seg-btn ${normalizeStoryScale(cfg.storyScale) === 'long' ? 'is-active' : ''}" data-story-scale="long">长篇（默认）· 40~80万字/卷</button>
                                    </div>
                                    <div class="st-gmdp-hint" id="st-gmdp-ov-scale-desc" style="margin-top:4px;">${escapeHtml(getStoryScaleMeta(cfg.storyScale).desc)}</div>
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-3">
                                    <label>细纲重抽策略（重新生成 / Swipe 时）${renderParamHelpBtn('architectRegenMode')}</label>
                                    <div class="st-gmdp-segmented is-wide" role="group" aria-label="细纲重抽策略">
                                        <button type="button" class="st-gmdp-seg-btn ${(cfg.architectRegenMode || 'adaptive') === 'adaptive' ? 'is-active' : ''}" data-arch-regen="adaptive">智能复用（推荐）</button>
                                        <button type="button" class="st-gmdp-seg-btn ${cfg.architectRegenMode === 'always' ? 'is-active' : ''}" data-arch-regen="always">总是重抽</button>
                                        <button type="button" class="st-gmdp-seg-btn ${cfg.architectRegenMode === 'reuse' ? 'is-active' : ''}" data-arch-regen="reuse">总是复用</button>
                                    </div>
                                    <div class="st-gmdp-hint" id="st-gmdp-arch-regen-desc" style="margin-top:4px;">每次生成细纲都留完整快照：Input / 上一楼正文 / 大纲 / 变量 / 世界书 / 角色卡 / 便签 / 字数 / 模式 / 预设，只要任意一项改过就必重抽；都没改就秒复用省钱省时间。</div>
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-3">
                                    <label>上一章评分发不发给 AI（发给主模型和细纲，不剧透后台底牌）${renderParamHelpBtn('auditFeedbackMode')}</label>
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
                        <div class="st-gmdp-card" id="st-gmdp-token-enh-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-layer-group"></i> 按需增强功能（会增加 Token · 默认轻量）</span>
                            </div>
                            <div class="st-gmdp-hint" style="margin-bottom:8px;">以下功能各有明显增益，但会额外消耗 Token 或 API；默认按轻量配置关闭重型项，可按你的模型强度和口味开启（上方「开启细纲 Stage B」每轮额外 +1 次 API，下方「随机小变化」开启后注入候选种子，跨插件摘要桥见「接口与高级」）。</div>
                            <div class="st-gmdp-v21-toggles">
                                <label title="【好处】让其他角色与远方势力有独立镜头和群像呼吸感，不像全员干等你；【代价】偶尔切离主视角，死守单一沉浸感可关"><input type="checkbox" id="st-gmdp-ov-multipov" ${cfg.enableMultiPov !== false ? 'checked' : ''} /> <span>多视角切镜（&lt;camera&gt; · 默认开，关则死守单主视角）</span>${renderParamHelpBtn('enableMultiPov')}</label>
                                <label title="【好处】大上下文强模型开启后，智斗/权谋/感情/反转更有章法、更少套路与硬凑降智；【代价】每阶 +约 1.4 万字（双阶 +2.9 万字），弱模型易分散注意力建议关"><input type="checkbox" id="st-gmdp-ov-genre-codex" ${cfg.enableGenreCraftCodex === true ? 'checked' : ''} /> <span>28 品类剧作参考库（<strong>+1.4万字/阶</strong> · 强模型推荐开，更少套路降智）</span>${renderParamHelpBtn('enableGenreCraftCodex')}</label>
                                <label title="【好处】除高度雷同例行重复外，新鲜亲密戏禁跳过/禁蒙太奇/禁一章抢跑，支持 1~3 章写透且不扣压时分；【代价】主线推进变慢（约 +120 字，关着 0 字）"><input type="checkbox" id="st-gmdp-ov-nsfw-slowburn" ${cfg.nsfwSlowBurnFocus === true ? 'checked' : ''} /> <span>亲密戏慢放深拍（禁抢跑跳过 · 约 +120字）</span>${renderParamHelpBtn('nsfwSlowBurnFocus')}</label>
                                <label title="【好处】不占调味台预算，四脑全透传：放大感官特写、自然动线福利与刺激禁忌感，同时严守零降智、不扭曲性格、普通好感不白给及调味台硬避雷；【代价】全书色气密度提高（约 +420~680 字/阶，关着 0 字）"><input type="checkbox" id="st-gmdp-ov-erotic-spec" ${cfg.eroticSpecializationEnabled === true ? 'checked' : ''} /> <span>色色特化模式（高密度福利与感官特写 · 零降智不白给 · 约 +420~680字/阶）</span>${renderParamHelpBtn('eroticSpecializationEnabled')}</label>
                                <label title="【好处】发第 1 条消息时先结合开场白与你的开局输入预排 Stage A 首版大纲，再自动接 Stage B 细纲（关着 Stage B 也会直接注入主模型）；【代价】仅第 1 轮多 1 次 Stage A 等待与 Token，失败或跳过会自动放行"><input type="checkbox" id="st-gmdp-ov-auto-genesis" ${cfg.autoGenesisOnFirstTurn === true ? 'checked' : ''} /> <span>首楼先排大纲再写细纲（仅第 1 轮多 1 次 Stage A）</span>${renderParamHelpBtn('autoGenesisOnFirstTurn')}</label>
                                <label title="【优势】统计中文对话比例、感叹号密度与琐事词，辅助识别旁白灌水与流水账；【代价】略增 Token，英文卡或纯抒情慢文易误判建议关"><input type="checkbox" id="st-gmdp-ov-telemetry" ${cfg.enableProseTelemetry ? 'checked' : ''} /> <span>文风节奏检测（防灌水 · 略增 Token）</span>${renderParamHelpBtn('enableProseTelemetry')}</label>
                                <label title="【好处】防原著大卡硬掰回死线、让蝴蝶效应真实滚下去；【代价】原创卡开了白占字数且易误找原著锚点（原创卡关着 0 字）"><input type="checkbox" id="st-gmdp-ov-canon-div" ${cfg.canonDivergenceEnabled ? 'checked' : ''} /> <span>同人 / 原著分岔模式（防强圆原著 · 原创卡 0 字）</span>${renderParamHelpBtn('canonDivergenceEnabled')}</label>
                            </div>
                        </div>
                        <div class="st-gmdp-card" id="st-gmdp-v21-guard-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-wand-magic-sparkles"></i> 防重复、护气氛与随机变化（0 额外 API）</span>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-ov-to-dice"><i class="fa-solid fa-dice"></i> 去「破壁骰子」设置随机事件 / 外部世界</button>
                            </div>
                            <div class="st-gmdp-field-grid-3" style="gap:8px;margin-bottom:8px;">
                                <div class="st-gmdp-field">
                                    <label>身边眼前 · 每章随机小变化（围绕你和在场人）</label>
                                    <select id="st-gmdp-ov-blind-mode">
                                        <option value="off" ${(cfg.blindBeatMode || 'off') === 'off' ? 'selected' : ''}>关闭（默认 · 按剧情自然走）</option>
                                        <option value="prob" ${cfg.blindBeatMode === 'prob' ? 'selected' : ''}>按概率抽</option>
                                        <option value="every_n" ${cfg.blindBeatMode === 'every_n' ? 'selected' : ''}>每几轮抽</option>
                                    </select>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>触发概率（%） / 备选数</label>
                                    <div style="display:flex;gap:6px;">
                                        <input type="number" id="st-gmdp-ov-blind-prob" min="5" max="100" step="5" value="${cfg.blindBeatProb ?? 30}" style="width:45%;" />
                                        <select id="st-gmdp-ov-blind-batch" style="width:55%;">
                                            <option value="5" ${(Number(cfg.blindBeatBatchSize) || 5) === 5 ? 'selected' : ''}>抽 5 条（合适用1条）</option>
                                            <option value="10" ${Number(cfg.blindBeatBatchSize) === 10 ? 'selected' : ''}>抽 10 条（合适用1条）</option>
                                        </select>
                                    </div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>整卷大纲抽签（默认关 · 详见「破壁骰子」）</label>
                                    <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--gmdp-line-strong);border-radius:8px;background:var(--gmdp-bg-elev);cursor:pointer;font-size:12px;color:var(--gmdp-ink-2);min-height:34px;box-sizing:border-box;">
                                        <input type="checkbox" id="st-gmdp-ov-vol-arc" ${cfg.volumeArcAutoEnabled ? 'checked' : ''} /> 开启整卷大纲抽签${renderParamHelpBtn('volumeArcAutoEnabled')}
                                    </label>
                                </div>
                            </div>
                            <div class="st-gmdp-v21-toggles">
                                <label><input type="checkbox" id="st-gmdp-ov-breath-valve" ${cfg.sceneBreathValveEnabled !== false ? 'checked' : ''} /> <span>战斗/亲密时免打扰（不插随机变化）</span></label>
                                <label><input type="checkbox" id="st-gmdp-ov-cliche-radar" ${cfg.clicheRadarEnabled !== false ? 'checked' : ''} /> <span>重复套路提醒（近 5 章防复读与掉宝）</span></label>
                                <label><input type="checkbox" id="st-gmdp-ov-dormant-recall" ${cfg.dormantRecallEnabled !== false ? 'checked' : ''} /> <span>旧伏笔自动想起来（默认开）</span></label>
                                <label><input type="checkbox" id="st-gmdp-ov-auto-avoid" ${cfg.autoSwipeAvoidanceEnabled !== false ? 'checked' : ''} /> <span>重摇或删楼后自动避开同类写法</span></label>
                                <label title="顺手记下正文里冒出的好细节、暂时不急的旧事几轮后再冒头、人物随经历自然变化、防止刚结下的仇两句话就莫名和好（0 额外 API）"><input type="checkbox" id="st-gmdp-ov-longform-evo" ${cfg.longFormEvolutionEnabled !== false ? 'checked' : ''} /> <span>长篇记忆与人物成长（0 额外 API）</span>${renderParamHelpBtn('longFormEvolutionEnabled')}</label>
                                <label><input type="checkbox" id="st-gmdp-ov-climax-blank" ${cfg.climaxBlankEnabled !== false ? 'checked' : ''} /> <span>关键戏份自动让戏（高潮/温存不插新线）</span>${renderParamHelpBtn('climaxBlankEnabled')}</label>
                                <label><input type="checkbox" id="st-gmdp-ov-filter-side" ${cfg.filterSidestoryFloors !== false ? 'checked' : ''} /> <span>番外/小剧场/梦境隔离（不污染正史）</span>${renderParamHelpBtn('filterSidestoryFloors')}</label>
                                <label><input type="checkbox" id="st-gmdp-ov-read-hidden" ${cfg.includeHiddenNarrativeFloors !== false ? 'checked' : ''} /> <span>读隐藏剧情楼层（跳过系统通知）</span>${renderParamHelpBtn('includeHiddenNarrativeFloors')}</label>
                            </div>
                        </div>
                        <div class="st-gmdp-card" id="st-gmdp-walls-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title"><i class="fa-solid fa-shield-heart"></i> 常驻底线（重构不丢 · 最多 3 条）</span>
                            </div>
                            <div class="st-gmdp-btn-row" style="gap:6px;">
                                <input type="text" id="st-gmdp-wall-input" placeholder="用大白话写下不想被改掉的底线（如：保持慢热别突然表白 / 某角色不能死 / 维持现实冷峻感）" style="flex:1 1 220px;" />
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-wall-add">钉为常驻底线</button>
                            </div>
                            <div class="st-gmdp-wall-list" id="st-gmdp-wall-list"></div>
                        </div>
                    </section>

                    ${renderGuidePaneHtml()}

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
                                ${toggleButton('note-enable', '本轮便签', 'note-sticky')}
                                <div class="st-gmdp-btn-row">
                                    <div class="st-gmdp-segmented" title="切换指令权重模式">
                                        <button type="button" class="st-gmdp-seg-btn" data-note-weight="low">读者模式 · 评论建议</button>
                                        <button type="button" class="st-gmdp-seg-btn" data-note-weight="high">编辑模式 · 指定方向</button>
                                    </div>
                                    <div class="st-gmdp-segmented" title="切换编辑哪个独立槽位（两槽可同时生效、互不覆盖）">
                                        <button type="button" class="st-gmdp-seg-btn" data-note-scope="turn">本轮</button>
                                        <button type="button" class="st-gmdp-seg-btn" data-note-scope="persistent">常驻</button>
                                    </div>
                                </div>
                            </div>
                            <textarea class="st-gmdp-textarea" id="st-gmdp-note-text" style="min-height:130px;" placeholder="读者模式：这段哪里不满、后续想看什么、想加什么配角、前文哪里希望补好。编辑模式：明确写出要求后续优先安排的剧情方向或调整项。"></textarea>
                            <div class="st-gmdp-note-collapsed-hint is-hidden" id="st-gmdp-note-collapsed-hint"></div>
                            <div class="st-gmdp-hint" style="margin-top:6px;">读者模式表达期待，作者可结合剧情决定是否采纳；编辑模式明确指定方向，导演会优先写入后续规划。「本轮」与「常驻」各自独立保存并可同时开启（点开关关闭只隐藏文本框并保留内容）。</div>
                            <div class="st-gmdp-card-head">
                                <span id="st-gmdp-note-count" style="font-size:11.5px;color:var(--gmdp-ink-dim);">0 字</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-note-rerun-a" title="根据当前已生效便签重跑一次大纲（Stage A）"><i class="fa-solid fa-rotate"></i> 根据便签重跑大纲</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-note-clear">清空当前</button>
                                </div>
                            </div>
                            <div class="st-gmdp-divider"></div>
                            <div class="st-gmdp-check-row">
                                <label title="负责后续连载方向和长期节奏规划"><input type="checkbox" id="st-gmdp-note-to-a" ${cfg.readerNoteToStageA !== false ? 'checked' : ''} /> 发给大纲（Stage A）</label>
                                <label title="负责当前这次生成前的单章安排"><input type="checkbox" id="st-gmdp-note-to-b" ${cfg.readerNoteToStageB !== false ? 'checked' : ''} /> 发给细纲（Stage B）</label>
                                <label><input type="checkbox" id="st-gmdp-note-to-main" ${cfg.readerNoteToMain ? 'checked' : ''} /> 同时附注给主模型（默认关）${renderParamHelpBtn('readerNoteToMain')}</label>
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
                            <div class="st-gmdp-preset-stale-warn is-hidden" id="st-gmdp-preset-stale-warn"></div>
                            <div class="st-gmdp-pill-row" id="st-gmdp-preset-contract"></div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <div class="st-gmdp-segmented">
                                    <button type="button" class="st-gmdp-seg-btn is-active" data-preset-group="stageA">Stage A 大纲与点评</button>
                                    <button type="button" class="st-gmdp-seg-btn" data-preset-group="stageB">Stage B 单章细纲</button>
                                    <button type="button" class="st-gmdp-seg-btn" data-preset-group="wrappers">发给正文时的引导语</button>
                                </div>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-mod-add"><i class="fa-solid fa-plus"></i> 新增模块</button>
                            </div>
                            <div class="st-gmdp-ide">
                                <div class="st-gmdp-mod-list" id="st-gmdp-mod-list"></div>
                                <div id="st-gmdp-mod-editor" style="display:flex;flex-direction:column;gap:10px;"></div>
                            </div>
                        </div>
                    </section>

                    <!-- v2.0 Flavor Mixer -->
                    <section class="st-gmdp-pane" data-pane="flavor">
                        <div class="st-gmdp-card" id="st-gmdp-flavor-root"></div>
                    </section>

                    <!-- v2.0 Inspiration Dice -->
                    <section class="st-gmdp-pane" data-pane="dice">
                        <div class="st-gmdp-card" id="st-gmdp-dice-root"></div>
                    </section>

                    <!-- v2.5 Fate Cards Gacha -->
                    <section class="st-gmdp-pane" data-pane="fate">
                        <div class="st-gmdp-card st-gmdp-fate-shell" id="st-gmdp-fate-root"></div>
                    </section>

                    <!-- Worldbook Parallel Indexer -->
                    <section class="st-gmdp-pane" data-pane="wbindex">
                        <div class="st-gmdp-card" id="st-gmdp-wbindex-root"></div>
                    </section>

                    <!-- v2.0 Writers' Room Roundtable -->
                    <section class="st-gmdp-pane" data-pane="roundtable">
                        <div class="st-gmdp-card" id="st-gmdp-roundtable-root"></div>
                    </section>

                    <!-- Settings -->
                    <section class="st-gmdp-pane" data-pane="settings">
                        <div class="st-gmdp-card" id="st-gmdp-api-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">API 连接配置（支持多配置 Profile）</span>
                                <div class="st-gmdp-btn-row">
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-settings-glossary"><i class="fa-solid fa-circle-question"></i> 参数大白话词典</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-prof-add">新建配置</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-prof-dup" title="复制当前 API 配置">复制</button>
                                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-danger" id="st-gmdp-prof-del" title="删除当前 API 配置（至少保留 1 条）">删除</button>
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
                                    <label>思考强度（reasoning_effort）${renderParamHelpBtn('reasoningEffort')}</label>
                                    <select id="st-gmdp-effort">
                                        <option value="off" ${prof.reasoningEffort === 'off' ? 'selected' : ''}>关闭（off，旧中转兼容）</option>
                                        <option value="low" ${prof.reasoningEffort === 'low' ? 'selected' : ''}>低（low）</option>
                                        <option value="medium" ${prof.reasoningEffort === 'medium' ? 'selected' : ''}>中（medium，推荐）</option>
                                        <option value="high" ${prof.reasoningEffort === 'high' ? 'selected' : ''}>高（high）</option>
                                        <option value="xhigh" ${prof.reasoningEffort === 'xhigh' ? 'selected' : ''}>超高（xhigh）</option>
                                    </select>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>Stage A 重试次数（默认 0，0~5）</label>
                                    <input type="number" id="st-gmdp-retry" min="0" max="5" value="${cfg.autoRetryCount}" />
                                    <div class="st-gmdp-hint">默认 0（不自动重试，防慢模型/大上下文重复计费）。手动调大后仅对短耗时抖动、429/5xx 或校验失败重试；单次 ≥90s 超时仍强制不自动重试。</div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>温度（temperature）/ 最大输出（max_tokens）/ 超时(秒, 0=不限)</label>
                                    <div class="st-gmdp-triple-grid">
                                        <input type="number" id="st-gmdp-temp" min="0" max="2" step="0.05" value="${cfg.temperature}" title="temperature" />
                                        <input type="number" id="st-gmdp-maxtok" min="512" max="128000" step="512" value="${cfg.maxTokens}" title="max_tokens" />
                                        <input type="number" id="st-gmdp-timeout" min="0" max="1800" value="${cfg.timeoutSec}" title="超时秒数（0 表示不限，流式持续吐字自动续期）" />
                                    </div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>请求方式（流式 / 非流式）</label>
                                    <select id="st-gmdp-stream-mode">
                                        <option value="stream" ${cfg.stream ? 'selected' : ''}>流式输出（SSE，推荐 · 防 120s 掐断）</option>
                                        <option value="nonstream" ${!cfg.stream ? 'selected' : ''}>非流式输出</option>
                                    </select>
                                    <div class="st-gmdp-hint">假流式/长生成模型务必选「流式输出」，只有流式会持续发心跳防网关超时取消。</div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>读取历史楼层数（1~50）</label>
                                    <input type="number" id="st-gmdp-turns" min="1" max="50" value="${cfg.historyTurns}" />
                                </div>
                                <div class="st-gmdp-field">
                                    <label>导演回复格式（Stage A 与 B 共用）${renderParamHelpBtn('responseFormat')}</label>
                                    <select id="st-gmdp-response-format">
                                        <option value="xml" ${cfg.responseFormat === 'xml' ? 'selected' : ''}>XML 标签（默认）</option>
                                        <option value="json" ${cfg.responseFormat === 'json' ? 'selected' : ''}>JSON（提示模型输出，兼容面广）</option>
                                        <option value="json_object" ${cfg.responseFormat === 'json_object' ? 'selected' : ''}>JSON Object（接口强制合法 JSON，需服务端支持）</option>
                                    </select>
                        <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;" title="多次重试后若确认输出内容勉强可用、仅缺次要栏目或格式偏松可勾选；注：开启后正文效果通常仍在，但前端评分、风险等部分面板字段可能无法正常显示"><input type="checkbox" id="st-gmdp-lenient" ${cfg.lenientParsing ? 'checked' : ''} /> 宽松解析模式（开启后部分前端面板/评分可能显示不全）${renderParamHelpBtn('lenientParsing')}</label>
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
                                <span class="st-gmdp-card-title">Stage B · 开启细纲</span>
                                <span class="st-gmdp-pill">默认沿用上方主 API 连接</span>
                            </div>
                            <div class="st-gmdp-hint">默认继承上方 API 配置（输出上限默认 32000）；可在此直接为细纲指定独立配置、便宜快模型或思考强度。解析/网络失败按重试次数自动重试，仍失败则跳过直出正文。</div>
                            <div class="st-gmdp-field-grid-3" style="margin-top:8px;">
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
                                        <option value="xhigh" ${cfg.architectReasoningEffort === 'xhigh' ? 'selected' : ''}>超高（xhigh）</option>
                                    </select>
                                </div>
                            </div>
                            <div class="st-gmdp-field" style="margin-top:6px;">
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
                                <span class="st-gmdp-card-title">防剧透与开局模板</span>
                            </div>
                            <div class="st-gmdp-field-grid-3">
                                <div class="st-gmdp-field">
                                    <label><input type="checkbox" id="st-gmdp-physical-antispoiler" ${cfg.physicalAntiSpoiler === true ? 'checked' : ''} /> 真·物理防剧透（可选）${renderParamHelpBtn('physicalAntiSpoiler')}</label>
                                    <div class="st-gmdp-hint">默认关闭以保留主模型伏笔与因果连贯；弱模型易漏嘴时再手动开启。</div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label><input type="checkbox" id="st-gmdp-strip-whitebear" ${cfg.stripWhiteBear !== false ? 'checked' : ''} /> 删掉“别剧透”的反向提醒${renderParamHelpBtn('stripWhiteBear')}</label>
                                    <div class="st-gmdp-hint">防止 AI 越被叮嘱“别剧透”反而越容易漏嘴。</div>
                                </div>
                                <div class="st-gmdp-field">
                                    <label>开局设定模板（导出/导入大纲、口味与底线）</label>
                                    <div class="st-gmdp-btn-row" style="gap:6px;">
                                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-tpl-export">导出模板</button>
                                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-tpl-import">导入模板</button>
                                        <input type="file" id="st-gmdp-tpl-file" accept=".json,application/json" style="display:none;" />
                                    </div>
                                </div>
                            </div>
                            <div class="st-gmdp-hint" style="margin-top:8px;">「外部势力随机输赢」「外部世界随机事件」和「远方消息传多慢」已统一归口到左侧「破壁骰子」标签页。</div>
                        </div>

                        <div class="st-gmdp-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">诊断与配置备份</span>
                            </div>
                            <div class="st-gmdp-btn-row">
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-copy-diag"><i class="fa-solid fa-stethoscope"></i> 复制脱敏诊断报告</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-export-cfg">导出配置（自动剥离 API Key）</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-import-cfg">导入配置</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-archive-restore">从本地备份恢复本聊数据</button>
                                <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-reset-pos">重置悬浮球/便签位置</button>
                                <input type="file" id="st-gmdp-cfg-file" accept=".json,application/json" style="display:none;" />
                            </div>
                            <div class="st-gmdp-hint">反馈 Bug 时优先点「复制脱敏诊断报告」：自动去掉 API Key 和剧情原文。用后端代理时拉取模型不带自定义请求头，需要时可切浏览器直连或手填模型名。</div>
                        </div>

                        <div class="st-gmdp-card" id="st-gmdp-practical-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">常用玩法、资料读取与外部兼容</span>
                                <span class="st-gmdp-pill">按需自由开关</span>
                            </div>
                            <div class="st-gmdp-check-group">
                                <div class="st-gmdp-check-group-title">① 常用玩法与界面显示</div>
                                <div class="st-gmdp-field-grid-3" style="margin:4px 0 8px;">
                                    <div class="st-gmdp-field">
                                        <label title="仅控制 Stage A 大纲与点评的自动更新频率；手动重跑不受影响，Stage B 仍按每次发消息生成或复用细纲">大纲与点评频率</label>
                                        <select id="st-gmdp-director-interval">
                                            <option value="1" ${cfg.directorUpdateInterval === 1 ? 'selected' : ''}>每个定稿回合</option>
                                            <option value="2" ${cfg.directorUpdateInterval === 2 ? 'selected' : ''}>每 2 个定稿回合</option>
                                            <option value="3" ${cfg.directorUpdateInterval === 3 ? 'selected' : ''}>每 3 个定稿回合</option>
                                            <option value="5" ${cfg.directorUpdateInterval === 5 ? 'selected' : ''}>每 5 个定稿回合</option>
                                            <option value="10" ${cfg.directorUpdateInterval === 10 ? 'selected' : ''}>每 10 个定稿回合</option>
                                        </select>
                                    </div>
                                    <div class="st-gmdp-field st-gmdp-span-2">
                                        <label title="如果主模型正文被包在自定义 XML 标签内（如 <content>...</content>），在这里填标签名；纯文本留空">正文提取 XML 标签（留空=纯文本）</label>
                                        <input type="text" id="st-gmdp-prose-tag" value="${escapeHtml(cfg.proseTag || '')}" placeholder="如 content 或留空" />
                                    </div>
                                </div>
                                <div class="st-gmdp-check-row">
                                    <label title="允许 Stage A/B 在满足三道防滥用门槛时规划 &lt;camera&gt; 多视角切镜；关闭后全程锚定 {{user}} 单一主视角，不规划也不扣分"><input type="checkbox" id="st-gmdp-chk-multipov" ${cfg.enableMultiPov !== false ? 'checked' : ''} /> 允许切到别人视角写一段（&lt;camera&gt;）${renderParamHelpBtn('enableMultiPov')}</label>
                                    <label title="用本地规则统计中文对话比例、感叹号密度与琐事词等节奏数据供导演参考；英文卡建议关闭"><input type="checkbox" id="st-gmdp-telemetry" ${cfg.enableProseTelemetry ? 'checked' : ''} /> 文风节奏检测（英文卡建议关）${renderParamHelpBtn('enableProseTelemetry')}</label>
                                    <label title="开启后 Stage A/B 将面板文字、<ruby>、CSS 卡片与技能特效符号视为合法视觉小说格式，不作为冗余或扣分项"><input type="checkbox" id="st-gmdp-chk-ignore-panels" ${cfg.ignorePanelAndSkillMarkup !== false ? 'checked' : ''} /> 不把面板和技能符号当废话扣分</label>
                                    <label title="开启后（三轨分流）：①围绕 {{user}} 参战的正式战斗/严肃对决，细纲停在交锋入口禁预演胜负（正文具体停在开战面板还是当回合直接起骰开打仍由主预设/世界书决定）；②纯旁观他人交锋或③非正式小摩擦不停表"><input type="checkbox" id="st-gmdp-chk-stop-combat" ${cfg.stopBlueprintAtFormalCombat === true ? 'checked' : ''} /> 正式战斗时细纲停在开战前</label>
                                    <label title="开启后（面向骰子/跑团/非战斗检定卡）：Stage B 遇说服/潜行/开锁/窃听/议价等风险动作不停表但不写死成败；正文触及主预设或世界书检定规则时须如实摇骰，并完全以真实骰果为准临时改写当幕及后续剧情（允许大幅偏离甚至推翻后续细纲）"><input type="checkbox" id="st-gmdp-chk-dice-compat" ${cfg.diceCheckCompat === true ? 'checked' : ''} /> 骰子/检定规则兼容（实骰覆盖细纲）</label>
                                    <label title="开启后可实时在顶部提示条和总览里看到生成字数进度"><input type="checkbox" id="st-gmdp-stream" ${cfg.stream ? 'checked' : ''} /> 边生成边回传（防超时断连）</label>
                                    <label title="避免把第 0 楼的开场白当成第 1 章去复盘打分"><input type="checkbox" id="st-gmdp-skip0" ${cfg.skipFirstMessage ? 'checked' : ''} /> 跳过首楼开场白</label>
                                    <label title="隐藏右下角悬浮球后，仍可在酒馆扩展菜单或扩展面板里打开工作台"><input type="checkbox" id="st-gmdp-show-orb" ${cfg.showFloatingOrb !== false ? 'checked' : ''} /> 显示右下角悬浮球</label>
                                    <label title="关掉后后台推演、重试与完成不再弹顶部进度条（改看悬浮球慢呼吸灯），仅报错时提醒"><input type="checkbox" id="st-gmdp-show-toast" ${cfg.showTopToast !== false ? 'checked' : ''} /> 显示生成中顶部弹窗</label>
                                </div>
                            </div>
                            <div class="st-gmdp-check-group">
                                <div class="st-gmdp-check-group-title">② 上下文读取与额外世界书 <span class="st-gmdp-check-group-sub">（决定发给导演参考哪些资料）</span></div>
                                <div class="st-gmdp-check-row">
                                    <label title="读取当前角色卡自带的蓝灯/绿灯世界书条目（含 1 跳递归）"><input type="checkbox" id="st-gmdp-wi" ${cfg.includeCharacterWorldbook ? 'checked' : ''} /> 读角色绑定世界书</label>
                                    <label title="若安装了 ST-Prompt-Template，只读编译 EJS 动态世界书；没装会自动跳过不报错"><input type="checkbox" id="st-gmdp-ejs" ${cfg.wiRenderEjs !== false ? 'checked' : ''} /> 编译 EJS（无插件自动跳过）${renderParamHelpBtn('wiRenderEjs')}</label>
                                    <label title="自动过滤世界书中标记了 [mvu_update] 的变量更新指令条目，省 Token 防干扰"><input type="checkbox" id="st-gmdp-skip-mvu" ${cfg.skipMvuUpdateEntries !== false ? 'checked' : ''} /> 跳过 [mvu_update] 变量指令</label>
                                    <label title="把你酒馆里开启的显示/清洗正则跑一遍后再交给导演，避免读到界面装饰代码"><input type="checkbox" id="st-gmdp-regex" ${cfg.applyStRegex !== false ? 'checked' : ''} /> 应用酒馆正则</label>
                                    <label title="把当前角色卡的人物与世界设定摘要发给导演"><input type="checkbox" id="st-gmdp-card" ${cfg.includeCard ? 'checked' : ''} /> 读角色卡设定</label>
                                    <label title="把你在酒馆设置的个人角色档案（Persona）发给导演，方便理解你的性格底色防 OOC"><input type="checkbox" id="st-gmdp-persona" ${cfg.includePersona ? 'checked' : ''} /> 读你的 Persona 人设档案</label>
                                    <label title="如果卡片使用 MVU 状态变量（背包/数值/时间），裁剪噪声后发给导演参考当前进度"><input type="checkbox" id="st-gmdp-mvu" ${cfg.includeMvu ? 'checked' : ''} /> 读卡片状态变量（背包/数值/时间）</label>
                                </div>
                                <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--gmdp-line, rgba(255,255,255,0.12));display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
                                    <label style="font-size:12px;display:inline-flex;align-items:center;gap:6px;" title="限制发给导演的世界书总字数上限；填 0 表示不限制。可结合运行日志里的世界书 Top 15 字数明细决定数值。">世界书字数上限 <input type="number" id="st-gmdp-wi-budget" min="0" step="10000" value="${Number(cfg.worldInfoBudgetChars) || 0}" style="width:92px;" /> <span style="opacity:.7;font-size:11px;">字（0=不限）</span></label>
                                    <label style="font-size:12px;display:inline-flex;align-items:center;gap:6px;" title="仅控制用最近几楼的正文去触发绿灯关键词（不影响导演看到的历史轮数）；填 0 表示跟全部历史轮数一起扫，填 2 可对齐主酒馆默认深度。">绿灯扫最近 <input type="number" id="st-gmdp-wi-scandepth" min="0" max="50" step="1" value="${Number(cfg.worldInfoScanDepth) || 0}" style="width:62px;" /> <span style="opacity:.7;font-size:11px;">楼（0=跟全部历史）</span></label>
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
                                <div class="st-gmdp-check-group-title">③ 外部插件兼容 <span class="st-gmdp-check-group-sub">（没装对应插件时自动零开销跳过）</span></div>
                                <div class="st-gmdp-check-row">
                                    <label><input type="checkbox" id="st-gmdp-compat-acu" ${cfg.compatAcuMark !== false ? 'checked' : ''} /> 数据库（ACU）防误拦${renderParamHelpBtn('compatAcuMark')}</label>
                                    <label><input type="checkbox" id="st-gmdp-compat-yzm" ${cfg.compatYzmShield !== false ? 'checked' : ''} /> 柚月记忆防误删${renderParamHelpBtn('compatYzmShield')}</label>
                                    <label><input type="checkbox" id="st-gmdp-compat-bbs" ${cfg.compatIncludeBbs ? 'checked' : ''} /> 柏宝书历史摘要桥${renderParamHelpBtn('compatIncludeBbs')}</label>
                                    <label><input type="checkbox" id="st-gmdp-compat-lwb" ${cfg.compatIncludeLwb ? 'checked' : ''} /> 小白X 剧情总结桥${renderParamHelpBtn('compatIncludeLwb')}</label>
                                    <label><input type="checkbox" id="st-gmdp-adaptive-hist" ${cfg.adaptiveHistoryContext ? 'checked' : ''} /> 旧楼层自动精简（省 Token）${renderParamHelpBtn('adaptiveHistoryContext')}</label>
                                    <label><input type="checkbox" id="st-gmdp-isolated-worker" ${cfg.useIsolatedWorker ? 'checked' : ''} /> 后台请求放独立线程（防卡页面）${renderParamHelpBtn('useIsolatedWorker')}</label>
                                    <label title="默认保留已编辑章节原来的评分与趋势；开启后，只有正文与评分时一致的章节才参与当前评分和后续走势"><input type="checkbox" id="st-gmdp-match-edited" ${cfg.matchEditedSnapshots ? 'checked' : ''} /> 严格匹配编辑后的正文（默认关）${renderParamHelpBtn('matchEditedSnapshots')}</label>
                                </div>
                            </div>
                        </div>

                        <div class="st-gmdp-card" id="st-gmdp-inject-tags-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">注入参数与标签清洗</span>
                                <span class="st-gmdp-pill">适配特殊预设时调</span>
                            </div>
                            <div class="st-gmdp-field-grid-3">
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
                                <div class="st-gmdp-field">
                                    <label title="逗号分隔。发给导演前自动剔除这些思考标签里的内容，省 Token 防干扰">思考隐藏标签列表（自动剔除）</label>
                                    <input type="text" id="st-gmdp-think-tags" value="${escapeHtml(cfg.thinkingTags || '')}" />
                                </div>
                                <div class="st-gmdp-field st-gmdp-span-2">
                                    <label title="逗号分隔。发给导演前自动忽略这些非正文块（如状态栏/选项/变量更新）">忽略块标签列表（自动剔除）</label>
                                    <input type="text" id="st-gmdp-skip-tags" value="${escapeHtml(cfg.skipBlockTags || '')}" />
                                </div>
                            </div>
                        </div>

                        <details id="st-gmdp-advanced-details" class="st-gmdp-card">
                            <summary style="cursor:pointer;font-weight:600;font-size:13px;padding:2px 0;">冷门高级参数（默认已调优，一般无需改动）</summary>
                            <div style="display:flex;flex-direction:column;gap:12px;margin-top:12px;">
                                <div class="st-gmdp-card-title">尾锁正则与注入位置同步</div>
                                <div class="st-gmdp-field-grid-3">
                                    <div class="st-gmdp-field">
                                        <label>注入位置（与总览同步）</label>
                                        <select id="st-gmdp-pos">
                                            <option value="in_chat" ${cfg.injectPosition === 'in_chat' ? 'selected' : ''}>聊天内插入（in_chat，推荐）</option>
                                            <option value="in_prompt" ${cfg.injectPosition === 'in_prompt' ? 'selected' : ''}>主提示末尾（in_prompt）</option>
                                            <option value="before_prompt" ${cfg.injectPosition === 'before_prompt' ? 'selected' : ''}>最前面（before_prompt）</option>
                                            <option value="preset_slot" ${cfg.injectPosition === 'preset_slot' ? 'selected' : ''}>预设占位符（preset_slot）</option>
                                        </select>
                                    </div>
                                    <div class="st-gmdp-field st-gmdp-span-2">
                                        <label>自定义尾锁识别正则（可选，防止占位符兜底误插在 prefill 后）</label>
                                        <input type="text" id="st-gmdp-tail-re" value="${escapeHtml(cfg.tailPrefillRegex || '')}" placeholder="无用户消息时可指定系统尾锁" />
                                    </div>
                                </div>
                                <div class="st-gmdp-divider"></div>
                                <div class="st-gmdp-card-title">Stage B 重试、战斗标记与 OOC 变量</div>
                                <div class="st-gmdp-field-grid-3">
                                    <div class="st-gmdp-field">
                                        <label>细纲重试（默认 0，0~2）/ 超时(s, 0=不限) / MaxTok</label>
                                        <div class="st-gmdp-triple-grid">
                                            <input type="number" id="st-gmdp-arch-retry" min="0" max="2" value="${cfg.architectRetryCount}" />
                                            <input type="number" id="st-gmdp-arch-timeout" min="0" max="1800" value="${cfg.architectTimeoutSec}" title="超时秒数（0 表示不限，流式持续吐字自动续期）" />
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
                                <div class="st-gmdp-card-title">自填规则：字数宏、阈值与输出体检</div>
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
                                    <div class="st-gmdp-check-group-title">导演输出体检 <span class="st-gmdp-check-group-sub">（只校验导演笔记，不改你的聊天消息）</span></div>
                                    <div class="st-gmdp-check-row">
                                        <label title="检测导演笔记里是否误写了 HP/MP/SP/EXP/Lv 等游戏面板数值词"><input type="checkbox" id="st-gmdp-chk-panel" ${cfg.blockPanelStats ? 'checked' : ''} /> 禁面板数值词（HP/MP/Lv）</label>
                                        <label title="检测导演笔记里是否打破第四面墙写出“玩家 / <input> / 回合指令”，不会删改你的输入"><input type="checkbox" id="st-gmdp-chk-offscreen" ${cfg.blockOffscreenWords ? 'checked' : ''} /> 禁打破第四面墙（“玩家”/&lt;input&gt;）</label>
                                        <label title="提醒导演改用角色本名或 {{user}} 称呼你，不要直接写裸“主角”二字"><input type="checkbox" id="st-gmdp-chk-protag" ${cfg.blockBareProtag ? 'checked' : ''} /> 禁裸写“主角”（改叫本名或 {{user}}）</label>
                                    </div>
                                </div>
                            </div>
                        </details>

                        <div class="st-gmdp-card st-gmdp-fate-adv-card" id="st-gmdp-fate-adv-card">
                            <div class="st-gmdp-card-head">
                                <span class="st-gmdp-card-title">奇遇抽卡 · 高级自由模式 ${renderParamHelpBtn('fateCardsFreeMode')}</span>
                                <span class="st-gmdp-tag" id="st-gmdp-fate-unlock-badge">${cfg.fateFreeModeUnlocked ? '已解锁' : '未解锁'}</span>
                            </div>
                            <div id="st-gmdp-fate-adv-body"></div>
                        </div>
                    </section>

                    ${edition.pane?.({ cfg, toggleButton, escapeHtml, renderParamHelpBtn }) || ''}
                    <!-- Spoiler -->
                    <section class="st-gmdp-pane" data-pane="spoiler">
                        <div id="st-gmdp-spoiler-area"></div>
                    </section>
                </main>
                <nav class="st-gmdp-mobile-nav" id="st-gmdp-mobile-nav" aria-label="移动端导航">
                    <button type="button" class="st-gmdp-mnav-btn is-active" data-tab="overview"><i class="fa-solid fa-gauge-high"></i><span>总览</span></button>
                    <button type="button" class="st-gmdp-mnav-btn" data-tab="notes"><i class="fa-regular fa-comments"></i><span>便签</span></button>
                    <button type="button" class="st-gmdp-mnav-btn" data-tab="fate"><i class="fa-solid fa-wand-sparkles"></i><span>抽卡</span><span id="st-gmdp-mnav-fate-dot" class="st-gmdp-mnav-dot is-hidden" aria-hidden="true"></span></button>
                    <button type="button" class="st-gmdp-mnav-btn" data-tab="flavor"><i class="fa-solid fa-wand-magic-sparkles"></i><span>调味</span></button>
                    <button type="button" class="st-gmdp-mnav-btn" id="st-gmdp-mnav-more" aria-expanded="false" aria-controls="st-gmdp-more-sheet"><i class="fa-solid fa-grip"></i><span>更多</span></button>
                </nav>
            </div>
            <div class="st-gmdp-more-backdrop is-hidden" id="st-gmdp-more-backdrop" aria-hidden="true"></div>
            <div class="st-gmdp-more-sheet is-hidden" id="st-gmdp-more-sheet" role="dialog" aria-label="全部功能">
                <div class="st-gmdp-more-drag-zone" id="st-gmdp-more-drag-zone">
                    <div class="st-gmdp-more-handle" aria-hidden="true"></div>
                    <div class="st-gmdp-more-head">
                        <strong>全部功能</strong>
                        <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-more-close" aria-label="收起">收起</button>
                    </div>
                </div>
                <div class="st-gmdp-more-group-label">剧情工具</div>
                <div class="st-gmdp-more-grid">
                    <button type="button" class="st-gmdp-more-item" data-tab="dice"><i class="fa-solid fa-dice"></i><span>破壁骰子</span></button>
                    <button type="button" class="st-gmdp-more-item" data-tab="wbindex"><i class="fa-solid fa-book-atlas"></i><span>世界书索引</span></button>
                    <button type="button" class="st-gmdp-more-item" data-tab="roundtable"><i class="fa-solid fa-mug-hot"></i><span>总编圆桌</span></button>
                </div>
                <div class="st-gmdp-more-group-label">设置与参考</div>
                <div class="st-gmdp-more-grid">
                    <button type="button" class="st-gmdp-more-item" data-tab="guide"><i class="fa-solid fa-graduation-cap"></i><span>新手教程</span></button>
                    <button type="button" class="st-gmdp-more-item" data-tab="presets"><i class="fa-solid fa-scroll"></i><span>提示词预设</span></button>
                    <button type="button" class="st-gmdp-more-item" data-tab="settings"><i class="fa-solid fa-sliders"></i><span>接口与高级</span></button>
                    <button type="button" class="st-gmdp-more-item" data-tab="spoiler"><i class="fa-solid fa-lock"></i><span>后台剧透</span></button>
                </div>
                <div class="st-gmdp-more-foot">
                    <span>追更总编 v${APP_VERSION}</span>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-more-logs"><i class="fa-solid fa-terminal"></i> 运行日志</button>
                </div>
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
                s.narrativeMode === 'autopilot' ? 'Stage A 维护多幕卷纲与近景排期，明显改道仍随你修订' : '恢复默认零干涉模式，卷目标只定开放地平线，绝不预设你的选择',
                { autoHideMs: 2800 },
            );
        });
    });
    bd.querySelectorAll('[data-story-scale]').forEach(btn => {
        btn.addEventListener('click', () => {
            const s = getSettings();
            s.storyScale = normalizeStoryScale(btn.dataset.storyScale);
            saveSettings();
            renderOverviewAndOrb();
            const meta = getStoryScaleMeta(s.storyScale);
            showTopToast('ready', `体量档位已切至：${meta.label}（${meta.badge}）`, meta.desc, { autoHideMs: 2800 });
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
    const stylePopover = bd.querySelector('#st-gmdp-style-popover');
    bd.querySelector('#st-gmdp-style-toggle')?.addEventListener('click', e => {
        e.stopPropagation();
        setMoreSheetOpen(false);
        bd.querySelector('#st-gmdp-top-more-pop')?.classList.add('is-hidden');
        stylePopover?.classList.toggle('is-hidden');
        syncOpenPopoverLayer();
    });
    bd.querySelectorAll('[data-ui-style-pick]').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const s = getSettings();
            s.uiStyle = normalizeUiStyle(btn.dataset.uiStylePick);
            saveSettings();
            applyThemeClass();
            stylePopover?.classList.add('is-hidden');
            syncOpenPopoverLayer();
        });
    });
    bd.addEventListener('click', e => {
        if (stylePopover && !stylePopover.classList.contains('is-hidden') && !e.target?.closest?.('.st-gmdp-style-picker-wrap')) {
            stylePopover.classList.add('is-hidden');
        }
        const topMorePop = bd.querySelector('#st-gmdp-top-more-pop');
        if (topMorePop && !topMorePop.classList.contains('is-hidden') && !e.target?.closest?.('.st-gmdp-top-more-wrap')) {
            topMorePop.classList.add('is-hidden');
        }
        syncOpenPopoverLayer();
    });
    const winEl = bd.querySelector('#st-gmdp-window');
    const moreSheet = bd.querySelector('#st-gmdp-more-sheet');
    const moreBackdrop = bd.querySelector('#st-gmdp-more-backdrop');
    if (winEl && moreBackdrop && moreSheet) {
        winEl.appendChild(moreBackdrop);
        winEl.appendChild(moreSheet);
    }
    const moreTrigger = bd.querySelector('#st-gmdp-mnav-more');
    let moreSheetOpenedAt = 0;
    const setMoreSheetOpen = open => {
        const nextOpen = Boolean(open);
        if (moreSheet) moreSheet.style.transform = '';
        moreSheet?.classList.toggle('is-hidden', !nextOpen);
        moreBackdrop?.classList.toggle('is-hidden', !nextOpen);
        moreTrigger?.setAttribute('aria-expanded', String(nextOpen));
        document.body?.classList.toggle('st-gmdp-more-open', nextOpen);
        if (nextOpen) {
            closeTopPopoversOnly();
            moreSheetOpenedAt = Date.now();
            if (moreSheet) moreSheet.scrollTop = 0;
        }
    };
    moreTrigger?.addEventListener('click', e => {
        e.stopPropagation();
        setMoreSheetOpen(Boolean(moreSheet?.classList.contains('is-hidden')));
    });
    bd.querySelector('#st-gmdp-more-close')?.addEventListener('click', e => {
        e.stopPropagation();
        setMoreSheetOpen(false);
    });
    moreBackdrop?.addEventListener('click', e => {
        e.stopPropagation();
        if (Date.now() - moreSheetOpenedAt < 260) return;
        setMoreSheetOpen(false);
    });
    if (moreSheet) {
        let dragStartY = null;
        let dragDeltaY = 0;
        let dragEligible = false;
        let dragInHandle = false;
        let snapBackTimer = null;
        moreSheet.addEventListener('touchstart', e => {
            if (!e.touches || e.touches.length !== 1) return;
            if (snapBackTimer) { clearTimeout(snapBackTimer); snapBackTimer = null; }
            moreSheet.style.transition = '';
            dragInHandle = Boolean(e.target?.closest?.('#st-gmdp-more-drag-zone'));
            const st = moreSheet.scrollTop;
            dragEligible = dragInHandle || st <= 1;
            dragStartY = dragEligible ? e.touches[0].clientY : null;
            dragDeltaY = 0;
        }, { passive: true });
        moreSheet.addEventListener('touchmove', e => {
            if (!dragEligible || dragStartY === null || !e.touches || e.touches.length !== 1) return;
            if (moreSheet.scrollTop < 0 && !dragInHandle) {
                dragEligible = false;
                dragDeltaY = 0;
                moreSheet.style.transform = '';
                return;
            }
            const dy = e.touches[0].clientY - dragStartY;
            if (dy < 0 && (moreSheet.scrollTop > 0 || (!dragInHandle && dy < -6))) {
                dragEligible = false;
                dragDeltaY = 0;
                moreSheet.style.transform = '';
                return;
            }
            if (dy > 0) {
                dragDeltaY = dy;
                moreSheet.style.transform = `translateY(${Math.min(dy, 220)}px)`;
                if (dy > 8 && e.cancelable) e.preventDefault();
            } else {
                dragDeltaY = 0;
                moreSheet.style.transform = '';
            }
        }, { passive: false });
        const finishDrag = () => {
            if (dragStartY === null) return;
            const shouldClose = dragDeltaY >= 64;
            const hadDrag = dragDeltaY > 0;
            dragStartY = null;
            dragDeltaY = 0;
            dragEligible = false;
            dragInHandle = false;
            if (shouldClose) {
                moreSheet.style.transition = '';
                moreSheet.style.transform = '';
                setMoreSheetOpen(false);
            } else if (hadDrag) {
                moreSheet.style.transition = 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)';
                moreSheet.style.transform = '';
                snapBackTimer = setTimeout(() => {
                    snapBackTimer = null;
                    moreSheet.style.transition = '';
                }, 200);
            } else {
                moreSheet.style.transform = '';
            }
        };
        moreSheet.addEventListener('touchend', finishDrag, { passive: true });
        moreSheet.addEventListener('touchcancel', finishDrag, { passive: true });
    }
    bd.querySelector('#st-gmdp-more-logs')?.addEventListener('click', () => { setMoreSheetOpen(false); toggleLogWindow(true); });
    bd.querySelector('#st-gmdp-top-more-btn')?.addEventListener('click', e => {
        e.stopPropagation();
        setMoreSheetOpen(false);
        stylePopover?.classList.add('is-hidden');
        bd.querySelector('#st-gmdp-top-more-pop')?.classList.toggle('is-hidden');
        syncOpenPopoverLayer();
    });
    bd.querySelector('#st-gmdp-top-open-logs')?.addEventListener('click', () => { closeMobilePopovers(); toggleLogWindow(true); });
    bd.querySelector('#st-gmdp-top-theme-toggle')?.addEventListener('click', () => {
        const s = getSettings();
        s.theme = s.theme === 'light' ? 'dark' : 'light';
        saveSettings();
        applyThemeClass();
        closeMobilePopovers();
    });
    bd.querySelector('#st-gmdp-mobile-update-btn')?.addEventListener('click', e => {
        e.stopPropagation();
        closeMobilePopovers();
        void handleManualUpdateCheck();
    });
    bd.querySelectorAll('.st-gmdp-nav-btn').forEach(btn => btn.addEventListener('click', () => setActiveTab(btn.dataset.tab)));
    bd.querySelectorAll('.st-gmdp-mnav-btn[data-tab], .st-gmdp-more-item[data-tab]').forEach(btn => {
        btn.addEventListener('click', () => { setMoreSheetOpen(false); setActiveTab(btn.dataset.tab); });
    });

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
    // v2.1.0 Overview top-level controls
    bd.querySelector('#st-gmdp-ov-to-dice')?.addEventListener('click', () => setActiveTab('dice'));
    bd.querySelector('#st-gmdp-ov-blind-mode')?.addEventListener('change', e => {
        const s = getSettings();
        s.blindBeatMode = ['off', 'prob', 'every_n'].includes(e.target.value) ? e.target.value : 'off';
        saveSettings();
        if (activeTab === 'dice') renderDicePane();
    });
    bd.querySelector('#st-gmdp-ov-blind-prob')?.addEventListener('change', e => {
        const s = getSettings();
        s.blindBeatProb = Math.max(5, Math.min(100, Math.round(Number(e.target.value) || 30)));
        saveSettings();
    });
    bd.querySelector('#st-gmdp-ov-blind-batch')?.addEventListener('change', e => {
        const s = getSettings();
        s.blindBeatBatchSize = Number(e.target.value) === 10 ? 10 : 5;
        saveSettings();
        if (activeTab === 'dice') renderDicePane();
    });
    bindCheck('#st-gmdp-ov-vol-arc', 'volumeArcAutoEnabled', () => {
        const s = getSettings();
        if (s.volumeArcAutoEnabled) ensureOrAdvanceVolumeArc(getContext(), s);
        if (activeTab === 'dice') renderDicePane();
    });
    bindCheck('#st-gmdp-ov-breath-valve', 'sceneBreathValveEnabled');
    bindCheck('#st-gmdp-ov-cliche-radar', 'clicheRadarEnabled');
    bindCheck('#st-gmdp-ov-dormant-recall', 'dormantRecallEnabled');
    bindCheck('#st-gmdp-ov-auto-avoid', 'autoSwipeAvoidanceEnabled');
    bindCheck('#st-gmdp-ov-longform-evo', 'longFormEvolutionEnabled', () => applyExtensionPrompt(null));
    bindCheck('#st-gmdp-ov-canon-div', 'canonDivergenceEnabled');
    bindCheck('#st-gmdp-ov-nsfw-slowburn', 'nsfwSlowBurnFocus');
    bindCheck('#st-gmdp-ov-erotic-spec', 'eroticSpecializationEnabled', () => applyExtensionPrompt(null));
    bindCheck('#st-gmdp-ov-auto-genesis', 'autoGenesisOnFirstTurn');
    bindCheck('#st-gmdp-ov-genre-codex', 'enableGenreCraftCodex', () => {
        const s = getSettings();
        const nextVal = s.enableGenreCraftCodex === true;
        const active = getActivePromptPreset(s);
        if (active) {
            for (const grp of ['stageA', 'stageB']) {
                for (const mod of (active[grp] || [])) {
                    if (mod && (mod.id === 'a_genre_craft_codex' || mod.id === 'b_genre_craft_codex')) {
                        mod.enabled = nextVal;
                    }
                }
            }
            saveSettings();
        }
        if (activeTab === 'presets') renderPresetsPane();
    });
    bindCheck('#st-gmdp-ov-telemetry', 'enableProseTelemetry', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-ov-climax-blank', 'climaxBlankEnabled');
    bindCheck('#st-gmdp-ov-filter-side', 'filterSidestoryFloors');
    bindCheck('#st-gmdp-ov-read-hidden', 'includeHiddenNarrativeFloors');
    bindCheck('#st-gmdp-adaptive-hist', 'adaptiveHistoryContext');
    bindCheck('#st-gmdp-isolated-worker', 'useIsolatedWorker');
    bindCheck('#st-gmdp-compat-acu', 'compatAcuMark');
    bindCheck('#st-gmdp-compat-yzm', 'compatYzmShield');
    bindCheck('#st-gmdp-compat-bbs', 'compatIncludeBbs');
    bindCheck('#st-gmdp-compat-lwb', 'compatIncludeLwb');
    renderFateUnlockSettingsCard();
    const paramHelpBar = bd.querySelector('#st-gmdp-param-help-bar');
    const paramHelpText = bd.querySelector('#st-gmdp-param-help-text');
    let activeHelpBtn = null;
    bd.querySelector('#st-gmdp-param-help-close')?.addEventListener('click', () => {
        paramHelpBar?.classList.add('is-hidden');
        activeHelpBtn?.classList.remove('is-active');
        activeHelpBtn = null;
    });
    bd.addEventListener('click', e => {
        const btn = e.target?.closest?.('.st-gmdp-q');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        if (activeHelpBtn === btn && !paramHelpBar?.classList.contains('is-hidden')) {
            paramHelpBar?.classList.add('is-hidden');
            btn.classList.remove('is-active');
            activeHelpBtn = null;
            return;
        }
        const txt = PARAM_HELP_TEXT[btn.dataset.paramHelp];
        if (!txt || !paramHelpBar || !paramHelpText) return;
        activeHelpBtn?.classList.remove('is-active');
        activeHelpBtn = btn;
        btn.classList.add('is-active');
        paramHelpText.textContent = txt;
        paramHelpBar.classList.remove('is-hidden');
    });
    bindCheck('#st-gmdp-lenient', 'lenientParsing');
    bindCheck('#st-gmdp-chk-panel', 'blockPanelStats', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-chk-offscreen', 'blockOffscreenWords', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-chk-protag', 'blockBareProtag', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-match-edited', 'matchEditedSnapshots', () => {
        applyExtensionPrompt(null);
        renderOverviewAndOrb();
        renderSpoilerArea();
    });
    bindCheck('#st-gmdp-telemetry', 'enableProseTelemetry', () => renderOverviewAndOrb());
    bindCheck('#st-gmdp-chk-ignore-panels', 'ignorePanelAndSkillMarkup');
    bindCheck('#st-gmdp-chk-stop-combat', 'stopBlueprintAtFormalCombat', () => applyExtensionPrompt(null));
    bindCheck('#st-gmdp-chk-dice-compat', 'diceCheckCompat', () => applyExtensionPrompt(null));
    bindCheck('#st-gmdp-chk-multipov', 'enableMultiPov', v => {
        const ov = bd.querySelector('#st-gmdp-ov-multipov');
        if (ov) ov.checked = Boolean(v);
    });
    bindCheck('#st-gmdp-ov-multipov', 'enableMultiPov', v => {
        const set = bd.querySelector('#st-gmdp-chk-multipov');
        if (set) set.checked = Boolean(v);
    });
    bindCheck('#st-gmdp-wi', 'includeCharacterWorldbook');
    bindCheck('#st-gmdp-ejs', 'wiRenderEjs');
    bindCheck('#st-gmdp-skip-mvu', 'skipMvuUpdateEntries');
    bindCheck('#st-gmdp-regex', 'applyStRegex');
    bindCheck('#st-gmdp-card', 'includeCard');
    bindCheck('#st-gmdp-persona', 'includePersona');
    bindCheck('#st-gmdp-mvu', 'includeMvu');
    bindCheck('#st-gmdp-stream', 'stream', v => {
        const sel = bd.querySelector('#st-gmdp-stream-mode');
        if (sel) sel.value = v ? 'stream' : 'nonstream';
    });
    bd.querySelector('#st-gmdp-stream-mode')?.addEventListener('change', e => {
        const next = e.target.value !== 'nonstream';
        const s = getSettings();
        s.stream = next;
        saveSettings();
        const chk = bd.querySelector('#st-gmdp-stream');
        if (chk) chk.checked = next;
        if (activeTab === 'wbindex') renderWbIndexPane();
    });
    bindCheck('#st-gmdp-skip0', 'skipFirstMessage');
    bindCheck('#st-gmdp-show-orb', 'showFloatingOrb', v => {
        orbWrapEl?.classList.toggle('is-hidden', !v);
        const ovOrb = bd.querySelector('#st-gmdp-ov-show-orb');
        if (ovOrb) ovOrb.checked = Boolean(v);
    });
    bindCheck('#st-gmdp-ov-show-orb', 'showFloatingOrb', v => {
        orbWrapEl?.classList.toggle('is-hidden', !v);
        const setOrb = bd.querySelector('#st-gmdp-show-orb');
        if (setOrb) setOrb.checked = Boolean(v);
    });
    bindCheck('#st-gmdp-show-toast', 'showTopToast', v => {
        if (!v) hideTopToast();
        const ovToast = bd.querySelector('#st-gmdp-ov-show-toast');
        if (ovToast) ovToast.checked = Boolean(v);
    });
    bindCheck('#st-gmdp-ov-show-toast', 'showTopToast', v => {
        if (!v) hideTopToast();
        const setToast = bd.querySelector('#st-gmdp-show-toast');
        if (setToast) setToast.checked = Boolean(v);
    });
    edition.bindControls?.({
        bd, bindCheck, bindVal, bindToggle, getSettings, saveSettings,
        applyExtensionPrompt, renderOverviewAndOrb,
    });

    // Global worldbook opt-in multi-select picker (safe dynamic import)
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
    bindVal('#st-gmdp-timeout', 'timeoutSec', v => normalizeTimeoutSec(v, 360));
    bindVal('#st-gmdp-turns', 'historyTurns', v => Math.floor(parseFinite(v, 10, 1, 50)), syncQuickWords);
    bindVal('#st-gmdp-wi-budget', 'worldInfoBudgetChars', v => Math.max(0, Math.floor(parseFinite(v, 0, 0, 2000000))));
    bindVal('#st-gmdp-wi-scandepth', 'worldInfoScanDepth', v => Math.max(0, Math.floor(parseFinite(v, 0, 0, 50))));
    bindVal('#st-gmdp-response-format', 'responseFormat', v => ['xml', 'json', 'json_object'].includes(v) ? v : 'xml');
    bindVal('#st-gmdp-director-interval', 'directorUpdateInterval', v => normalizeDirectorUpdateInterval(v), () => {
        const ov = bd.querySelector('#st-gmdp-ov-interval');
        if (ov) ov.value = String(getSettings().directorUpdateInterval);
        renderOverviewAndOrb();
    });
    bindVal('#st-gmdp-ov-interval', 'directorUpdateInterval', v => normalizeDirectorUpdateInterval(v), () => {
        const set = bd.querySelector('#st-gmdp-director-interval');
        if (set) set.value = String(getSettings().directorUpdateInterval);
        renderOverviewAndOrb();
    });
    bindVal('#st-gmdp-arch-prof-select', 'architectProfileId', String, () => renderModelPickers());
    bindVal('#st-gmdp-arch-model', 'architectModel', v => String(v || '').trim());
    bindVal('#st-gmdp-arch-effort', 'architectReasoningEffort', v => (['off', 'low', 'medium', 'high', 'xhigh'].includes(v) ? v : 'inherit'));
    bindVal('#st-gmdp-arch-retry', 'architectRetryCount', v => Math.max(0, Math.min(2, Math.floor(Number(v) || 0))));
    bindVal('#st-gmdp-arch-timeout', 'architectTimeoutSec', v => normalizeTimeoutSec(v, 240));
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
    bd.querySelector('#st-gmdp-prof-dup')?.addEventListener('click', () => {
        const s = getSettings();
        const cur = resolveApiProfile(s, s.activeProfileId);
        const id = `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        const copy = createDefaultApiProfile({ ...deepClone(cur), id, name: `${cur.name || '配置'} 副本` });
        s.apiProfiles.push(copy);
        s.activeProfileId = id;
        resetProfileFeedback();
        saveSettings();
        renderProfileEditorFields();
        showTopToast('ready', '已复制 API 配置', copy.name, { autoHideMs: 2200 });
    });
    bd.querySelector('#st-gmdp-prof-del')?.addEventListener('click', () => {
        const s = getSettings();
        if (!Array.isArray(s.apiProfiles) || s.apiProfiles.length <= 1) {
            showTopToast('warn', '无法删除最后一条配置', '至少需要保留 1 条 API 配置', { autoHideMs: 2400 });
            return;
        }
        const cur = resolveApiProfile(s, s.activeProfileId);
        if (!window.confirm(`确定删除 API 配置「${cur.name || cur.id}」？`)) return;
        s.apiProfiles = s.apiProfiles.filter(p => p.id !== cur.id);
        s.activeProfileId = s.apiProfiles[0].id;
        if (s.architectProfileId === cur.id) s.architectProfileId = '';
        resetProfileFeedback();
        saveSettings();
        renderProfileEditorFields();
        renderModelPickers();
        showTopToast('ready', '已删除 API 配置', cur.name || cur.id, { autoHideMs: 2200 });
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
    bd.querySelector('#st-gmdp-stop-run')?.addEventListener('click', () => { stopActiveDirectorRuns('已手动停止'); });
    bd.querySelector('#st-gmdp-rewrite-by-audit')?.addEventListener('click', () => { triggerRewriteByCurrentFloorAudit(); });
    bd.querySelector('#st-gmdp-run-skeptic')?.addEventListener('click', () => { void runDirector({ mode: 'skeptic_audit' }); });
    bd.querySelector('#st-gmdp-run-rebuild')?.addEventListener('click', () => {
        const ctx = getContext();
        const reason = typeof window.prompt === 'function' ? window.prompt('可选：一句话记录推倒重来的原因（会记进「被否掉的走向」，留空直接重排）', '') : '';
        if (reason === null) return;
        if (ctx?.chatMetadata) {
            const store = ensureChatStore(ctx.chatMetadata);
            const cur = resolveActiveSnapshot({ chat: Array.isArray(ctx.chat) ? ctx.chat : [], chatMetadata: ctx.chatMetadata });
            if (cur?.directorText) {
                const summary = summarizeRejectedDirectorText(cur.directorText, 120);
                const latestFloor = findLatestAssistantFloor(Array.isArray(ctx.chat) ? ctx.chat : []);
                store.rejectedDrafts = [
                    ...(Array.isArray(store.rejectedDrafts) ? store.rejectedDrafts : []),
                    {
                        summary,
                        reason: String(reason).trim(),
                        floorIndex: latestFloor >= 0 ? latestFloor : 0,
                        ttlTurns: REJECTED_DRAFT_DEFAULT_TTL_TURNS,
                        at: Date.now(),
                    },
                ].slice(-5);
                void saveChatMeta();
            }
        }
        void runDirector({ mode: 'rebuild' });
    });
    bindV2Events(bd);
    bd.querySelector('#st-gmdp-run-genesis')?.addEventListener('click', () => { void runDirector({ mode: 'genesis' }); });
    bd.querySelector('#st-gmdp-clear-chat')?.addEventListener('click', async () => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        if (!window.confirm('清空本聊天的全部大纲点评记录和细纲？聊天正文、便签、常驻底线和被否掉的走向会保留。')) return;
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
    bd.querySelector('#st-gmdp-import-chat')?.addEventListener('click', () => bd.querySelector('#st-gmdp-import-chat-file')?.click());
    bd.querySelector('#st-gmdp-import-chat-file')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const ctx = getContext();
            if (!ctx?.chatMetadata) throw new Error('当前没有可写入的聊天');
            const parsed = JSON.parse(await file.text());
            if (!parsed || typeof parsed !== 'object' || (parsed.format && parsed.format !== 'st-gm-director-chat-backup')) {
                throw new Error('不支持的聊天快照备份格式');
            }
            const snapsIn = Array.isArray(parsed.snapshots) ? parsed.snapshots : [];
            const bpsIn = Array.isArray(parsed.blueprints) ? parsed.blueprints : [];
            const hasNote = Boolean(parsed.readerNote && typeof parsed.readerNote === 'object' && !Array.isArray(parsed.readerNote));
            if (snapsIn.length === 0 && bpsIn.length === 0 && !hasNote) {
                throw new Error('备份文件中没有可导入的快照、细纲或便签');
            }
            if (!window.confirm(`将导入 ${snapsIn.length} 条导演笔记、${bpsIn.length} 条细纲${hasNote ? '及读者便签' : ''}到当前聊天（同楼层记录会被覆盖），确定继续？`)) return;
            let importedSnaps = 0;
            for (const s of snapsIn) {
                if (!s || typeof s !== 'object' || !String(s.directorText || '').trim()) continue;
                saveSnapshot(ctx.chatMetadata, { ...s });
                importedSnaps++;
            }
            let importedBps = 0;
            for (const b of bpsIn) {
                if (!b || typeof b !== 'object' || !String(b.blueprintText || '').trim()) continue;
                saveBlueprint(ctx.chatMetadata, { ...b });
                importedBps++;
            }
            if (hasNote) {
                saveChatReaderNote(ctx.chatMetadata, parsed.readerNote);
            }
            await saveChatMeta();
            syncTimelineAndPrompt();
            renderOverviewAndOrb();
            if (spoilerUnlocked) renderSpoilerArea();
            showTopToast('ready', '已导入本聊快照备份', `${importedSnaps} 条导演笔记 / ${importedBps} 条细纲${hasNote ? ' / 已恢复便签' : ''}`, { autoHideMs: 3200 });
        } catch (err) {
            showTopToast('error', '导入本聊快照失败', String(err?.message || err), { autoHideMs: 4200, force: true });
        } finally {
            e.target.value = '';
        }
    });

    // Reader notes (tabbed view over two independent slots: turn & persistent)
    const updateChatNoteSlot = async (slotName, patch) => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        saveChatReaderNoteSlot(ctx.chatMetadata, slotName, patch);
        renderReaderNoteViews();
        await saveChatMeta();
        applyExtensionPrompt(null);
        renderReaderNoteViews();
        renderOverviewAndOrb();
    };
    const chatNoteSave = createDebouncedTask(payload => {
        const ctx = getContext();
        if (!ctx?.chatMetadata || (ctx.chatId ?? null) !== payload.chatId) return;
        void updateChatNoteSlot(payload.slotName, { content: payload.content });
    }, 350);
    activeChatNoteTask = chatNoteSave;
    const globalNoteSave = createDebouncedTask(content => {
        const s = getSettings(); s.globalReaderNote = { ...normalizeReaderNote(s.globalReaderNote), content, updatedAt: Date.now() };
        saveSettings(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
    }, 350);
    activeGlobalNoteTask = globalNoteSave;
    bindToggle(bd.querySelector('#st-gmdp-note-enable'), enabled => {
        chatNoteSave.flush(); void updateChatNoteSlot(activeNoteSlot, { enabled });
    });
    bd.querySelector('#st-gmdp-note-text')?.addEventListener('input', e => {
        const val = e.target.value;
        const cnt = bd.querySelector('#st-gmdp-note-count');
        if (cnt) cnt.textContent = `${val.trim().length} 字`;
        chatNoteSave.run({ chatId: getContext()?.chatId ?? null, slotName: activeNoteSlot, content: val });
    });
    bd.querySelectorAll('[data-note-scope]').forEach(btn => btn.addEventListener('click', () => {
        chatNoteSave.flush();
        activeStickyNoteTask?.flush();
        activeNoteSlot = btn.dataset.noteScope === 'persistent' ? 'persistent' : 'turn';
        renderReaderNoteViews(true);
    }));
    bd.querySelectorAll('[data-note-weight]').forEach(btn => btn.addEventListener('click', () => {
        chatNoteSave.flush();
        void updateChatNoteSlot(activeNoteSlot, { weight: btn.dataset.noteWeight });
    }));
    bd.querySelector('#st-gmdp-note-rerun-a')?.addEventListener('click', e => {
        const btn = e.currentTarget;
        activeChatNoteTask?.flush();
        activeStickyNoteTask?.flush();
        globalNoteSave.flush();
        runNoteRerunWithFeedback(btn);
    });
    bd.querySelector('#st-gmdp-note-clear')?.addEventListener('click', async () => {
        chatNoteSave.cancel();
        activeStickyNoteTask?.cancel();
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        clearChatReaderNoteSlot(ctx.chatMetadata, activeNoteSlot); await saveChatMeta(); applyExtensionPrompt(null); renderReaderNoteViews(true); renderOverviewAndOrb();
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
            activeChatNoteTask?.flush();
            globalNoteSave.flush();
            activeStickyNoteTask?.flush();
            const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
            const ALLOWED_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));
            const current = getSettings();
            const s = deepClone(current);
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
                } else if (k === 'extraWorldbookNames') {
                    s.extraWorldbookNames = Array.isArray(v) ? [...new Set(v.map(x => String(x || '').trim()).filter(Boolean))] : [];
                } else if (k === 'flavorSlots') {
                    s.flavorSlots = normalizeFlavorSlots(v);
                } else if (k === 'narrativeMode') {
                    s.narrativeMode = v === 'autopilot' ? 'autopilot' : 'immersive';
                } else if (k === 'architectRegenMode') {
                    s.architectRegenMode = ['adaptive', 'always', 'reuse'].includes(v) ? v : 'adaptive';
                } else if (k === 'architectReasoningEffort') {
                    s.architectReasoningEffort = ['inherit', 'off', 'low', 'medium', 'high', 'xhigh'].includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : 'inherit';
                } else if (k === 'temperature') {
                    s.temperature = parseFinite(v, DEFAULT_SETTINGS.temperature, 0, 2);
                } else if (k === 'maxTokens') {
                    s.maxTokens = Math.floor(parseFinite(v, DEFAULT_SETTINGS.maxTokens, 512, 128000));
                } else if (k === 'timeoutSec') {
                    s.timeoutSec = normalizeTimeoutSec(v, DEFAULT_SETTINGS.timeoutSec);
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
                    s.architectTimeoutSec = normalizeTimeoutSec(v, DEFAULT_SETTINGS.architectTimeoutSec);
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
        const s = getSettings(); s.orbPos = null; s.orbPosMobile = null; s.stickyPos = null; saveSettings();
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
        const pid = activePointerId;
        const wasMoved = moved;
        dragging = false; moved = false; activePointerId = null;
        if (pid !== null) { try { handleEl.releasePointerCapture?.(pid); } catch { /* ignore */ } }
        if (wasMoved) clampFloatingEl(el);
    }, { signal });
}

function runNoteRerunWithFeedback(btn) {
    if (btn && !btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-rotate fa-spin"></i> 重跑中…';
    }
    void runDirector({ mode: 'auto', noteRefresh: true }).then(ok => {
        if (!btn || !btn.isConnected) return;
        btn.disabled = false;
        if (getSettings().showTopToast === false && ok !== false) {
            btn.innerHTML = '<i class="fa-solid fa-check"></i> 已更新';
            setTimeout(() => { if (btn.isConnected && btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml; }, 1800);
        } else if (btn.dataset.origHtml) {
            btn.innerHTML = btn.dataset.origHtml;
        }
    }).catch(() => {
        if (!btn || !btn.isConnected) return;
        btn.disabled = false;
        if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
    });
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
            <details class="st-gmdp-pipeline" id="st-gmdp-pipeline">
                <summary id="st-gmdp-pipeline-summary"><span>本轮生成状态</span><i class="fa-solid fa-chevron-down"></i></summary>
                <div class="st-gmdp-pipeline-grid">
                    <div class="st-gmdp-pipeline-state is-idle" id="st-gmdp-pipeline-a"></div>
                    <div class="st-gmdp-pipeline-state is-idle" id="st-gmdp-pipeline-b"></div>
                </div>
                <div class="st-gmdp-pipeline-detail" id="st-gmdp-pipeline-detail"></div>
            </details>
            <div class="st-gmdp-card-head">
                ${toggleButton('sticky-enable', '本轮便签', 'note-sticky')}
                <div class="st-gmdp-segmented" title="切换编辑槽位（本轮与常驻独立保存、可同时开启）">
                    <button type="button" class="st-gmdp-seg-btn" data-sticky-scope="turn">本轮</button>
                    <button type="button" class="st-gmdp-seg-btn" data-sticky-scope="persistent">常驻</button>
                </div>
            </div>
            <div class="st-gmdp-segmented" style="display:grid;grid-template-columns:1fr 1fr;">
                <button type="button" class="st-gmdp-seg-btn" data-sticky-weight="low">读者模式</button>
                <button type="button" class="st-gmdp-seg-btn" data-sticky-weight="high">编辑模式</button>
            </div>
            <textarea class="st-gmdp-sticky-textarea" id="st-gmdp-sticky-text" placeholder="随手写下想看的剧情走向、节奏建议或喜好…"></textarea>
            <div class="st-gmdp-note-collapsed-hint is-hidden" id="st-gmdp-sticky-collapsed-hint"></div>
            <div class="st-gmdp-card-head">
                <span id="st-gmdp-sticky-count" style="font-size:11px;color:var(--gmdp-ink-dim);">0 字</span>
                <div class="st-gmdp-btn-row" style="gap:4px;">
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm st-gmdp-btn-primary" id="st-gmdp-sticky-rerun-a" title="根据当前已生效便签重跑一次大纲（Stage A）"><i class="fa-solid fa-rotate"></i> 根据便签重跑大纲</button>
                    <button type="button" class="st-gmdp-btn st-gmdp-btn-sm" id="st-gmdp-sticky-more">展开完整页</button>
                </div>
            </div>
        </div>
    `;
    if (cfg.stickyPos && Number.isFinite(cfg.stickyPos.left) && Number.isFinite(cfg.stickyPos.top)) {
        el.style.right = 'auto'; el.style.bottom = 'auto';
        el.style.left = `${cfg.stickyPos.left}px`;
        el.style.top = `${cfg.stickyPos.top}px`;
    }
    document.body.appendChild(el);
    stickyEl = el;
    clampFloatingEl(el);
    el.addEventListener('pointerdown', () => bringFloatingWinToFront(el));

    makeDraggable(el, el.querySelector('#st-gmdp-sticky-handle'), {
        onEnd: pos => { const s = getSettings(); s.stickyPos = pos; saveSettings(); },
    });
    const updateSlot = async (slotName, patch) => {
        const ctx = getContext(); if (!ctx?.chatMetadata) return;
        saveChatReaderNoteSlot(ctx.chatMetadata, slotName, patch);
        renderReaderNoteViews();
        await saveChatMeta(); applyExtensionPrompt(null); renderReaderNoteViews(); renderOverviewAndOrb();
    };
    const stickyTextSave = createDebouncedTask(payload => {
        const ctx = getContext();
        if (!ctx?.chatMetadata || (ctx.chatId ?? null) !== payload.chatId) return;
        void updateSlot(payload.slotName, { content: payload.content });
    }, 350);
    activeStickyNoteTask = stickyTextSave;
    el.querySelector('#st-gmdp-sticky-close')?.addEventListener('click', () => { stickyTextSave.flush(); toggleStickyNote(false); });
    el.querySelector('#st-gmdp-sticky-rerun-a')?.addEventListener('click', e => {
        stickyTextSave.flush();
        activeChatNoteTask?.flush();
        activeGlobalNoteTask?.flush();
        runNoteRerunWithFeedback(e.currentTarget);
    });
    el.querySelector('#st-gmdp-sticky-more')?.addEventListener('click', () => { stickyTextSave.flush(); toggleStickyNote(false); openModal('notes'); });
    bindToggle(el.querySelector('#st-gmdp-sticky-enable'), enabled => {
        stickyTextSave.flush(); void updateSlot(activeNoteSlot, { enabled });
    });
    el.querySelector('#st-gmdp-sticky-text')?.addEventListener('input', e => {
        const val = e.target.value;
        const cnt = el.querySelector('#st-gmdp-sticky-count');
        if (cnt) cnt.textContent = `${val.trim().length} 字`;
        stickyTextSave.run({ chatId: getContext()?.chatId ?? null, slotName: activeNoteSlot, content: val });
    });
    el.querySelectorAll('[data-sticky-scope]').forEach(btn => btn.addEventListener('click', () => {
        stickyTextSave.flush();
        activeChatNoteTask?.flush();
        activeNoteSlot = btn.dataset.stickyScope === 'persistent' ? 'persistent' : 'turn';
        renderReaderNoteViews(true);
    }));
    el.querySelectorAll('[data-sticky-weight]').forEach(btn => btn.addEventListener('click', () => {
        stickyTextSave.flush();
        void updateSlot(activeNoteSlot, { weight: btn.dataset.stickyWeight });
    }));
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
    document.body.appendChild(wrap);
    orbWrapEl = wrap;
    applyOrbSavedPos(wrap, cfg);
    wrap.querySelector('#st-gmdp-orb').addEventListener('click', e => {
        if (e.detail === 0) { if (modalOpen) closeModal(); else openModal('overview'); }
    });

    makeDraggable(wrap, wrap.querySelector('#st-gmdp-orb'), {
        onEnd: pos => {
            const s = getSettings();
            if (isMobileOrbViewport()) s.orbPosMobile = pos;
            else s.orbPos = pos;
            saveSettings();
        },
        onClick: () => { if (modalOpen) closeModal(); else openModal('overview'); },
    });
    wrap.querySelector('[data-dock="note"]')?.addEventListener('click', () => toggleStickyNote());
    wrap.querySelector('[data-dock="run"]')?.addEventListener('click', () => {
        if (runningAbort || architectAbort || runtimeState.phase === 'running' || runtimeState.phase === 'retry' || architectRuntime.phase === 'running' || architectRuntime.phase === 'retry') {
            stopActiveDirectorRuns('已手动停止');
        } else {
            void runDirector({ mode: 'auto' });
        }
    });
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
    const liveCtx = getContext();
    if (liveCtx?.chatMetadata && snap) {
        const st = ensureChatStore(liveCtx.chatMetadata);
        if (snap.volumeState && typeof snap.volumeState === 'object') {
            st.volumeState = JSON.parse(JSON.stringify(snap.volumeState));
        } else {
            const fallbackVol = resolveVolumeStateFromSnapshots(liveCtx.chatMetadata, snap.floorIndex);
            st.volumeState = fallbackVol ? JSON.parse(JSON.stringify(fallbackVol)) : null;
        }
        if (Array.isArray(snap.dormantLedger)) {
            st.dormantLedger = JSON.parse(JSON.stringify(snap.dormantLedger));
        }
        if (Array.isArray(snap.deathRecords)) {
            st.deathRecords = JSON.parse(JSON.stringify(snap.deathRecords));
        }
    }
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
let autoDirectorRewriteRetryCount = 0;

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
    const msgFp = computeMessageFingerprint(message.mes);
    return listSnapshots(ctx.chatMetadata).some(snapshot =>
        snapshot.stale !== true
        && snapshot.floorIndex === floorIndex
        && snapshot.swipeId === swipeId
        && (!snapshot.messageFingerprint || snapshot.messageFingerprint === msgFp));
}

function queueAutoDirectorRun({ delayMs = 900, recoverLatest = false, rewriteSettled = false } = {}) {
    const cfg = getSettings();
    if (!cfg.enabled || !cfg.autoRunAfterTurn) return;
    if (rewriteSettled) {
        autoDirectorLastAttemptSignature = '';
        autoDirectorRewriteRetryCount = 0;
    }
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
        void flushAutoDirectorRun({ rewriteSettled });
    }, Math.max(0, delayMs));
}

async function flushAutoDirectorRun({ rewriteSettled = false } = {}) {
    if (!autoDirectorPending || autoDirectorPromise || document.hidden) return;
    const cfg = getSettings();
    if (!cfg.enabled || !cfg.autoRunAfterTurn) {
        autoDirectorPending = false;
        return;
    }
    if (isAutoRewriteActive()) {
        if (rewriteSettled && autoDirectorRewriteRetryCount < 5) {
            autoDirectorRewriteRetryCount++;
            clearTimeout(autoDirectorTimer);
            autoDirectorTimer = setTimeout(() => {
                autoDirectorTimer = null;
                void flushAutoDirectorRun({ rewriteSettled: true });
            }, 600);
            runtimeLog.add({
                stage: 'A', level: 'info', event: 'auto_wait',
                summary: `重写收尾中，延迟 0.6s 再触发 Stage A（第 ${autoDirectorRewriteRetryCount}/5 次）`,
            });
            return;
        }
        runtimeLog.add({
            stage: 'A', level: 'info', event: 'auto_skip',
            summary: '自动 Stage A 暂挂：自动重写仍在执行或等待中',
        });
        return;
    }
    autoDirectorRewriteRetryCount = 0;

    const ctx = getContext();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const floorIndex = findLatestAssistantFloor(chat);
    const message = chat[floorIndex];
    if (!ctx || floorIndex < 0 || !message || String(message.mes || '').trim() === '...') return;
    if (!shouldRunScheduledDirector(cfg, chat, ctx.chatMetadata || null, floorIndex)) {
        autoDirectorPending = false;
        runtimeLog.add({
            stage: 'A', level: 'info', event: 'auto_skip',
            summary: `自动 Stage A 跳过：未到更新间隔（#${floorIndex}楼）`,
        });
        return;
    }
    if (matchingSnapshotExists(ctx, floorIndex)) {
        autoDirectorPending = false;
        runtimeLog.add({
            stage: 'A', level: 'info', event: 'auto_skip',
            summary: `自动 Stage A 跳过：#${floorIndex}楼已有匹配快照`,
        });
        return;
    }

    const runningStatus = ctx.chatMetadata?.[SETTINGS_KEY]?.pipelineStatus?.stageA;
    const swipeId = normalizeSwipeId(message);
    const msgFp = computeMessageFingerprint(message.mes);
    const signature = `${ctx.chatId || ''}:${floorIndex}:${swipeId}:${msgFp}`;
    if (!rewriteSettled && signature === autoDirectorLastAttemptSignature) {
        autoDirectorPending = false;
        runtimeLog.add({
            stage: 'A', level: 'info', event: 'auto_skip',
            summary: `自动 Stage A 跳过：#${floorIndex}楼同页同指纹本会话已尝试过`,
        });
        return;
    }
    if (runningAbort && !runningAbort.signal?.aborted
        && runningStatus?.status === 'running'
        && runningStatus.floorIndex === floorIndex
        && runningStatus.swipeId === swipeId
        && (!runningStatus.fingerprint || runningStatus.fingerprint === msgFp)) {
        runtimeLog.add({
            stage: 'A', level: 'info', event: 'auto_skip',
            summary: `自动 Stage A 暂挂：#${floorIndex}楼状态仍标记为 running`,
        });
        return;
    }

    autoDirectorLastAttemptSignature = signature;
    autoDirectorPromise = Promise.resolve(runDirector({ mode: 'auto', floorIndex }));
    try {
        await autoDirectorPromise;
        autoDirectorPending = false;
    } finally {
        autoDirectorPromise = null;
        if (autoDirectorWakeRequested) {
            autoDirectorWakeRequested = false;
            queueAutoDirectorRun({ delayMs: 250, recoverLatest: true, rewriteSettled: true });
        }
    }
}

let initRetryCount = 0;
function initExtension() {
    if (installed) return;
    const ctx = getContext();
    if (!ctx) {
        if (initRetryCount < 5) {
            initRetryCount += 1;
            setTimeout(initExtension, 250);
        } else {
            console.warn('[ST-GM-Director] SillyTavern getContext() unavailable after retries.');
        }
        return;
    }
    installed = true;
    const events = ctx.eventTypes || {};
    const on = (name, fn) => { if (name && ctx.eventSource?.on) ctx.eventSource.on(name, fn); };

    on(events.MESSAGE_RECEIVED, (id, type) => {
        if (type !== 'quiet') {
            oneShotFloorCritique = null;
            mainGenerationActive = false;
        }
        const cfg = getSettings();
        const floor = Number(id);
        const liveCtx = getContext();
        const validFloor = Number.isInteger(floor) ? floor : findLatestAssistantFloor(liveCtx?.chat || []);
        const willAutoRunA = Boolean(cfg.enabled && cfg.autoRunAfterTurn && type !== 'first_message' && type !== 'quiet'
            && shouldRunScheduledDirector(cfg, liveCtx?.chat || [], liveCtx?.chatMetadata || null, validFloor));
        // Check & strip early-closing ※GMxxxxx※ token from both message.mes and swipes[swipe_id].
        if (liveCtx?.chatMetadata && type !== 'first_message' && type !== 'quiet') {
            const st = ensureChatStore(liveCtx.chatMetadata);
            const committedFloors = countCommittedStoryFloors(liveCtx.chat || []);
            const committedWords = getFateCommittedWords(liveCtx.chat || [], cfg);
            const accrualMode = normalizeFateAccrualMode(cfg.fateAccrualMode);
            const fc = ensureFateCardsState(st, committedFloors, cfg.fateFloorInterval, {
                currentWordCount: committedWords,
                wordInterval: cfg.fateWordInterval,
                accrualMode,
            });
            let awardRes = { gained: 0 };
            if (accrualMode === FATE_ACCRUAL_MODES.WORDS) {
                awardRes = awardFateCardChargesByWords(fc, committedWords);
            } else if (accrualMode === FATE_ACCRUAL_MODES.FLOORS) {
                awardRes = awardFateCardCharges(fc, committedFloors);
            }
            if (awardRes.gained > 0 && !cfg.fateFreeModeEnabled) {
                showTopToast('ready', `奇遇抽卡次数 +${awardRes.gained}`, `当前可用 ${fc.charges}/${fc.maxCharges} 枚星筹`, { autoHideMs: 2800 });
            }
            let fcChanged = awardRes.gained > 0;
            // When Stage A is scheduled to run on this floor, defer lifecycle verdict until Stage A returns; otherwise use breath-valve fallback.
            if (!willAutoRunA && fc.activeSlots.length > 0) {
                const isBreath = isBreathProtectedFloorForFate(liveCtx.chat?.[validFloor], validFloor, cfg);
                for (const slot of [...fc.activeSlots]) {
                    if (slot.paused) continue;
                    const res = isBreath
                        ? advanceFateCardSlot(fc, slot.id, 'defer', { floorIndex: validFloor })
                        : (slot.stage === 'armed'
                            ? advanceFateCardSlot(fc, slot.id, 'landed', { floorIndex: validFloor })
                            : advanceFateCardSlot(fc, slot.id, 'tick', { floorIndex: validFloor }));
                    if (res?.archived && res.settledAnchor) {
                        appendSettledAnchorToSnapshot(st, res.settledAnchor, validFloor);
                    }
                    fcChanged = true;
                }
            }
            if (fcChanged) {
                void saveChatMeta();
                renderOverviewAndOrb();
                if (activeTab === 'fate') renderFateCardsPane();
            }
            const msg = liveCtx.chat?.[validFloor];
            if (st.trackedThread?.status === 'active' && msg && !msg.is_user) {
                const hitPending = Boolean(st.trackedThread.pendingClose);
                const hit = hitPending || (st.trackedThread.completionToken && stripAndDetectCompletionToken(msg, st.trackedThread.completionToken));
                if (hit) {
                    st.trackedThread.status = 'done';
                    st.trackedThread.pendingClose = false;
                    st.trackedThread.completionToken = '';
                    void saveChatMeta();
                    showTopToast('ready', '锁定追线已自然收束', String(st.trackedThread.goal || '').slice(0, 36), { autoHideMs: 2800 });
                } else {
                    st.trackedThread.turnsElapsed = (Number(st.trackedThread.turnsElapsed) || 0) + 1;
                    if (st.trackedThread.turnsElapsed >= Math.max(2, Number(st.trackedThread.targetTurns) || 4)) {
                        st.trackedThread.status = 'done';
                        st.trackedThread.completionToken = '';
                    }
                    void saveChatMeta();
                }
            }
        }
        if (pendingOneShotOverlays && type !== 'first_message' && type !== 'quiet') {
            const ovToken = pendingOneShotOverlays;
            pendingOneShotOverlays = null;
            if (consumePendingOneShotOverlays(ovToken, getContext())) {
                void saveChatMeta();
                renderOverviewAndOrb();
            }
        }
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
        autoDirectorLastAttemptSignature = '';
        autoDirectorPending = true;
        queueAutoDirectorRun();
    });
    edition.installHooks?.({ ctx, scheduleAutoDirector: () => queueAutoDirectorRun({ delayMs: 0, recoverLatest: true, rewriteSettled: true }), getSettings });
    const recoverAutoDirector = () => queueAutoDirectorRun({ delayMs: 0, recoverLatest: false });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) recoverAutoDirector();
    });
    window.addEventListener('pageshow', recoverAutoDirector);
    window.addEventListener('focus', recoverAutoDirector);

    on(events.GENERATION_STARTED, (type, _options, dryRun) => {
        if (dryRun) return;
        const normType = String(type || 'normal').trim().toLowerCase();
        if (normType === 'normal' || normType === 'regenerate' || normType === 'swipe') {
            if (normType === 'normal') oneShotFloorCritique = null;
            mainGenerationActive = true;
            abortChapterArchitect();
            approvedBlueprint = null;
            pendingTurnNoteToConsume = null;
            pendingOneShotOverlays = null;
            activeChatNoteTask?.flush();
            activeStickyNoteTask?.flush();
            activeGlobalNoteTask?.flush();
            generationCycleSeq++;
            activeGenType = normType;
            renderOverviewAndOrb();
            renderPipelineStatus();
        }
        applyExtensionPrompt(null, type || '');
        if ((normType === 'normal' || normType === 'regenerate' || normType === 'swipe') && !pendingTurnNoteToConsume) {
            const rMain = buildReaderNoteXmlForTarget('main');
            if (rMain.xml && rMain.scope === 'turn') armPendingTurnNote(rMain, getContext());
        }
    });

    on(events.CHAT_COMPLETION_SETTINGS_READY, data => handleChatCompletionSettingsReady(data));
    on(events.GENERATION_ENDED, () => {
        if (mainGenerationActive) {
            mainGenerationActive = false;
            renderOverviewAndOrb();
            renderPipelineStatus();
        }
    });
    on(events.GENERATION_STOPPED, () => {
        mainGenerationActive = false;
        if (abortChapterArchitect()) {
            hideTopToast();
            setArchitectStatus('skipped', '已停止', { streamProgress: '' });
        }
        approvedBlueprint = null;
        oneShotFloorCritique = null;
        pendingTurnNoteToConsume = null;
        pendingOneShotOverlays = null;
        architectHandledCycleSeq = generationCycleSeq;
        applyExtensionPrompt(null);
        renderOverviewAndOrb();
        renderPipelineStatus();
    });
    on(events.CHAT_CHANGED, () => {
        mainGenerationActive = false;
        oneShotFloorCritique = null;
        autoDirectorLastAttemptSignature = '';
        swipeCountByFloor.clear();
        cancelDirectorWork();
        activeChatNoteTask?.cancel();
        activeStickyNoteTask?.cancel();
        if (flavorSaveTimer) { clearTimeout(flavorSaveTimer); flavorSaveTimer = null; flavorSaveChatId = null; }
        diceSeq++;
        diceAbortCtrl?.abort();
        diceAbortCtrl = null;
        diceBusy = false;
        writersRoomSeq++;
        writersRoomAbortCtrl?.abort();
        writersRoomAbortCtrl = null;
        writersRoomBusy = false;
        lastDiceCards = [];
        diceAvoidTitles = [];
        activeGenType = '';
        runtimeState = { ...initialRuntime };
        wbIndexUiState.diff = null;
        wbIndexUiState.syncKey = '';
        if (getSettings().wbIndexPersistShared !== false) {
            void syncSharedWbIndexAndDiff(getContext(), getSettings(), { force: true, rerender: true });
        }
        architectRuntime = { ...initialArchitect };
        hideTopToast();
        document.getElementById('st-gmdp-confirm-backdrop')?.remove();
        fateCardsController?.teardown();
        lockSpoilers();
        renderReaderNoteViews(true);
        selectedSnapshotKey = '';
        selectedBlueprintKey = '';
        syncTimelineAndPrompt();
        renderLoadBearingWallsUI();
        if (activeTab === 'flavor') renderFlavorMixerPane();
        if (activeTab === 'dice') renderDicePane();
        if (activeTab === 'fate') renderFateCardsPane();
        if (activeTab === 'roundtable') renderWritersRoomPane();
    });
    on(events.MESSAGE_SWIPED, id => {
        if (!globalThis.__stAutoRewriteReplayExternalOnly?.active) {
            clearQueuedAutoDirector();
        }
        const c = getContext();
        const cfg = getSettings();
        if (c?.chatMetadata && Array.isArray(c.chat)) {
            if (pruneOrphanedSnapshots(c.chatMetadata, c.chat) > 0) void saveChatMeta();
            const floor = Number.isInteger(Number(id)) ? Number(id) : (c.chat.length - 1);
            const swipedMsg = c.chat[floor];
            if (swipedMsg && !swipedMsg.is_user && !swipedMsg.is_system) {
                const swipedId = normalizeSwipeId(swipedMsg);
                const stA = c.chatMetadata?.[SETTINGS_KEY]?.pipelineStatus?.stageA;
                if (runningAbort && stA?.floorIndex === floor && stA.swipeId !== swipedId) {
                    runningAbort.abort();
                    runningAbort = null;
                    hideTopToast();
                }
            }
            const floorKey = `${c.chatId || 'chat'}:${floor}`;
            const cnt = (swipeCountByFloor.get(floorKey) || 0) + 1;
            swipeCountByFloor.set(floorKey, cnt);
            if (cnt >= 2 && cfg?.autoSwipeAvoidanceEnabled) {
                const msg = c.chat[floor];
                const prevIdx = Math.max(0, (Number(msg?.swipe_id) || 1) - 1);
                const skippedText = Array.isArray(msg?.swipes) ? String(msg.swipes[prevIdx] || '') : '';
                recordSwipeOrDeleteAvoidance(c, cfg, `第 #${floor} 楼连续滑卡 ${cnt} 次，请换一种更自然的切入与展开方式`, skippedText);
            }
        }
        syncTimelineAndPrompt();
    });
    on(events.MESSAGE_SWIPE_DELETED, () => {
        const c = getContext();
        if (c?.chatMetadata && Array.isArray(c.chat) && pruneOrphanedSnapshots(c.chatMetadata, c.chat) > 0) void saveChatMeta();
        syncTimelineAndPrompt();
    });
    on(events.MESSAGE_DELETED, () => {
        oneShotFloorCritique = null;
        autoDirectorLastAttemptSignature = '';
        const c = getContext();
        const cfg = getSettings();
        if (c?.chatMetadata && Array.isArray(c.chat)) {
            const prefix = `${c.chatId || 'chat'}:`;
            for (const key of [...swipeCountByFloor.keys()]) {
                if (key.startsWith(prefix)) {
                    const floorNum = Number(key.slice(prefix.length));
                    if (Number.isInteger(floorNum) && floorNum >= c.chat.length) swipeCountByFloor.delete(key);
                }
            }
            deleteSnapshotsFromFloor(c.chatMetadata, c.chat.length);
            deleteBlueprintsFromFloor(c.chatMetadata, c.chat.length);
            pruneOrphanedSnapshots(c.chatMetadata, c.chat);
            if (cfg?.autoSwipeAvoidanceEnabled) {
                recordSwipeOrDeleteAvoidance(c, cfg, `第 #${c.chat.length} 楼被删楼重来，请换一种更自然的因果切入与推进方式`, '');
            }
            void saveChatMeta();
        }
        syncTimelineAndPrompt();
    });
    on(events.MESSAGE_EDITED, () => {
        approvedBlueprint = null;
        autoDirectorLastAttemptSignature = '';
        syncTimelineAndPrompt();
    });

    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const dialog = document.getElementById('st-gmdp-confirm-backdrop');
        if (dialog) { e.stopPropagation(); dialog.remove(); return; }
        const upd = document.getElementById('st-gmdp-update-modal-backdrop');
        if (upd) {
            e.stopPropagation();
            if (!updateState.updating) {
                updateState.promptDismissedVersion = updateState.remoteVersion;
                closeUpdatePromptModal();
            }
            return;
        }
        if (document.querySelector('.st-gmdp-fc-overlay')) return;
        const inlineShowcase = document.querySelector('.st-gmdp-fc-showcase-mount.is-inline-mount.is-open');
        if (inlineShowcase) {
            e.stopPropagation();
            inlineShowcase.querySelector('[data-fc-showcase-close]')?.click();
            return;
        }
        const moreSheet = modalRootEl?.querySelector('#st-gmdp-more-sheet');
        if (moreSheet && !moreSheet.classList.contains('is-hidden')) {
            e.stopPropagation();
            closeMobilePopovers();
            return;
        }
        const openPop = modalRootEl?.querySelector('#st-gmdp-top-more-pop:not(.is-hidden), #st-gmdp-style-popover:not(.is-hidden)');
        if (openPop) {
            e.stopPropagation();
            closeTopPopoversOnly();
            return;
        }
        if (stickyEl && !stickyEl.classList.contains('is-hidden')) {
            e.stopPropagation();
            activeStickyNoteTask?.flush();
            toggleStickyNote(false);
            return;
        }
        if (logWinOpen) { e.stopPropagation(); toggleLogWindow(false); return; }
        if (onboardingTour?.isActive?.()) return;
        if (modalOpen) closeModal();
    });
    if (!resizeClampBound && typeof window !== 'undefined') {
        resizeClampBound = true;
        let vvScrollRaf = 0;
        const onVvScrollThrottled = () => {
            if (vvScrollRaf) return;
            if (typeof requestAnimationFrame === 'function') {
                vvScrollRaf = requestAnimationFrame(() => {
                    vvScrollRaf = 0;
                    clampFloatingElementsOnResize();
                });
            } else {
                clampFloatingElementsOnResize();
            }
        };
        const scheduleClamp = () => {
            clampFloatingElementsOnResize();
            if (typeof requestAnimationFrame === 'function') {
                requestAnimationFrame(() => clampFloatingElementsOnResize());
            }
            setTimeout(() => clampFloatingElementsOnResize(), 120);
        };
        window.addEventListener('resize', clampFloatingElementsOnResize);
        window.addEventListener('orientationchange', scheduleClamp);
        window.visualViewport?.addEventListener?.('resize', clampFloatingElementsOnResize);
        window.visualViewport?.addEventListener?.('scroll', onVvScrollThrottled);
    }

    const safeInitStep = (stepName, fn) => {
        try {
            fn();
        } catch (err) {
            console.error(`[ST-GM-Director] init step "${stepName}" failed:`, err);
        }
    };
    safeInitStep('mountDrawerStub', mountDrawerStub);
    safeInitStep('mountFloatingModal', mountFloatingModal);
    safeInitStep('mountStickyNote', mountStickyNote);
    safeInitStep('mountLogWindow', mountLogWindow);
    safeInitStep('mountFloatingOrb', mountFloatingOrb);
    safeInitStep('mountExtensionsMenuItem', mountExtensionsMenuItem);
    safeInitStep('syncTimelineAndPrompt', syncTimelineAndPrompt);
    void loadStRegexEngine().then(eng => { if (eng) safeInitStep('syncTimelineAndPrompt:regex', syncTimelineAndPrompt); });
    void maybeCheckForUpdate(false, { promptOnUpdate: true });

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
