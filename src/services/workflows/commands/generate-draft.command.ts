import { chapterTimeContinuity } from '../../../shared/chapter-time-continuity'
import { formatStoryDayAnchorLine, type StoryDaySource } from '../../../shared/story-day-anchor'
import { keyEventCharTargetsText, keyEventsText } from '../../../shared/blueprint-key-events'
import { analyzeBlueprintVerbatimCopy } from '../../../shared/blueprint-verbatim-overlap'
import { assertNotDegenerateVisibleText, findVisibleTextDegeneracies } from '../../../shared/visible-text-integrity'
import { describeProseShapeViolation, measureProseShape } from '../../../shared/prose-shape'
import { aiSlopPlatformOf, selectAiSlopLogEntries, scanAiSlopHits, toAiSlopLogEntries } from '../../../shared/ai-slop-scan'
import { AI_SLOP_RULES_BLOCK_EN, AI_SLOP_RULES_BLOCK_ZH } from '../../../shared/ai-slop-rules'
import { auditDraftHook } from '../../../shared/hook-payoff-audit'
import { NAME_GRAZE_HINT_DEFAULT_ENABLED } from '../../../shared/hook-name-graze'
import { summarizeDraftCopyFindings } from '../../../shared/hook-payoff-report'
import { buildBoundaryNotice } from '../../../shared/chapter-boundary'
import { projectArchitectureForDraft } from '../../../shared/architecture-projection'
import { notePromptProjection } from '../../prompts/prompt-trace'
import { appErrorMessage } from '../../../i18n/app-errors'
import { sanitizeDraftText, composeDraftVisibleContinuation, DRAFT_CONDENSE_PURPOSE, DRAFT_VISIBLE_TEXT_VERSION, isDraftVisibleTextVersion, type DraftVisibleTextVersion } from '../../../shared/draft-visible-text'
import { DRAFT_RECONCILE_PURPOSE, draftReconciliationBlock } from '../../../shared/draft-reconciliation'
import {
  DRAFT_SHORT_OUTLINE_PREDECESSOR_TAIL_CHARS, DRAFT_SHORT_OUTLINE_PURPOSE,
  draftShortOutlinePredecessor, draftShortOutlinePrompt, draftShortOutlineBlock, shortOutlineSegmentBudget,
} from '../../../shared/draft-short-outline'
export { sanitizeDraftText } from '../../../shared/draft-visible-text'
import { synopsisSettingSectionsForDraft } from '../../../shared/synopsis-projection'
import { projectScopedText } from '../../../shared/text-scope-tags'
export { synopsisSettingSectionsForDraft } from '../../../shared/synopsis-projection'
import { createWorkflowMainGenerationRuntime, type WorkflowMainGenerationRequest } from '../workflow-main-generation'
import { safeProtocolCode } from '../structured-batch-executor'
import { CHAPTER_FAILURE_CODES, incompleteFinishReasonCode, isChapterFailureCode } from '../../../shared/chapter-failure'
import type { MainGenerationRunHandle } from '../../generation/generation-runtime'
import { formatResourceUri } from '../../../shared/project-paths'
import {
  BaseWorkflowCommand,
  injectWritingSkillIntoSession,
  injectWritingSkillIntoTask,
  type CommandExecuteParams,
  type LLMCompletion,
} from './base-command'
import { useLLMStore } from '../../../stores/llm-store'
import { useProjectStore } from '../../../stores/project-store'
import { hashAuthorText } from '../../../shared/source-ref'
import { resolvePromptTemplate } from '../../prompt-templates'
import type { PromptTemplate } from '../../builtin-prompt-templates'
import { ChapterPromptBuilder } from '../../prompts/prompt-builder'
import { resolveRhythmProfile } from '../../prompts/rhythm-profiles'
import { resolveChapterRoleGuidance } from '../../prompts/chapter-role-guidance'
import { pushTraceScope, runTraceScopeTeardown, type TraceScope } from '../../prompts/trace-scope'
import { ipc } from '../../ipc-client'
import { unwrapKnowledgeValue } from '../../knowledge-service'
import { projectSessionContextFromProject, sameProjectSessionContext } from '../../../shared/project-session-context'
import type { ProjectSessionContext } from '../../../shared/ipc-channels'
import {
  requireWorkflowProjectSession,
  workflowUiText,
  workflowWritingLanguage,
} from '../workflow-project-session'
import {
  DIR_PROMPTS
} from '../../../shared/project-paths'
import type { ChapterInfo } from '../chapter-workflow'
import { normalizeChapterWordsTarget } from '../chapter-creation-parameters'
import {
  type CreateGenerationRuntimeOptions,
  type GenerationRuntime,
} from '../../generation/generation-runtime'
import type {
  GenerationAttemptReceipt,
  GenerationOutcome,
  GenerationSession,
} from '../../generation/generation-harness'
import type { WritingLanguage } from '../../../shared/writing-language'
import type { FinalizedContinuityFact, FinalizedContinuityProjection } from '../../../shared/finalized-continuity'
import type { NarrativeThreadView } from '../../../shared/narrative-thread'
import { promptLanguageText } from '../../prompt-language'
import { countDraftUnits, draftAimLowUnits, draftTargetUnitRange } from '../../../shared/draft-units'
import type { RecoveryChapterSource } from '../../../shared/recovery-candidate'
import { characterStateFacts } from '../../../shared/character-state-lines'
import type { PrewriteFact } from '../../../shared/prewrite-consultation'
import type { KeyItemDefinition } from '../../../shared/key-item'
import {
  evaluateCadence,
  type CadenceEntry,
  type CadenceStatus,
  type InstitutionCadence,
} from '../../../shared/institution-cadence'
import type { KnowledgeStateDefinition } from '../../../shared/knowledge-state'
import { abilityStageState, type PowerAbilityDefinition } from '../../../shared/power-ability'
import type { VolumeHandoffDefinition } from '../../../shared/volume-handoff'
import { describeDrift, type DerivedValidity } from '../../../shared/upstream-revisions'
import { extractWorldBuildingRules } from '../../../shared/worldbuilding-rules'
import {
  assembleChapterMaterials,
  ChapterMaterialCapacityError,
  previousChapterEnding,
  type ChapterMaterialAssembly,
  type ChapterMaterialReference,
  type FinalizedMaterialSource,
  type SelectedCandidateDraft,
} from '../chapter-materials'
import type { DraftSourceDependency } from '../../../shared/draft-source-dependency'

export { countDraftUnits } from '../../../shared/draft-units'
export { previousChapterEnding } from '../chapter-materials'

const MAX_AUTO_CONTINUE_ROUNDS = 7
const NEXT_CHAPTER_HEAD_MAX_CHARS = 1200
const CROSS_CHAPTER_REUSE_CJK_NGRAM_CHARS = 8
const CROSS_CHAPTER_REUSE_ENGLISH_NGRAM_CHARS = 20
const CROSS_CHAPTER_REUSE_LONG_RUN_CHARS = 80
const ACTIVE_THREAD_CONTEXT_MAX_CHARS = 1200
const ACTIVE_THREAD_CONTEXT_MAX_ITEMS = 6
const STREAM_PREVIEW_INTERVAL_MS = 250
/**
 * 形态读数单次最多列出的命中条数。
 *
 * 这是**日志卫生**，不是判据：一章排比长句扎堆时报几十条同质行会淹掉真正有用的日志。
 * P17-3 定向重写不受此限——它从 `measureProseShape` 的返回对象取全量 `violations`。
 */
const PROSE_SHAPE_LOG_LIMIT = 5

// 情节大纲的章级投影统一由 `src/shared/synopsis-projection.ts` 提供（见顶部 import/export）：
// 正文侧（设定层投影）与蓝图侧（三段切分投影）共用同一份章标题解析与失败姿态，
// 避免两处口径漂移。此处保留 re-export 以维持既有导入面（跨模块测试直接引用本模块）。

/**
 * 段落级去重指纹。
 *
 * 历史实现用「逐字节精确相等」判重，对「同内容不同 Markdown 形态」完全失效：
 * 旧版项目的 project_core.premise/worldbuilding/synopsis 是带 `#`/`##` 标题的
 * Markdown 大纲，而 novel_config.coreOutline/worldSetting 是同一份内容被剥掉
 * Markdown 标记后的纯文本，两侧切段后字符串永不相等 → 命中 0 段 → 设定整份
 * 注入两遍（实测约 13394 字节 / 占 prompt 26%）。
 *
 * 这里改为「规范化后比较」：只用于判等，不改变最终注入给模型的原文。
 * 仅剥离结构与格式差异（标题符号、列表符号、强调符、空白、标点、大小写），
 * 不做任何语义近似 —— 长度或措辞不同的段落一律视为不重复。
 */
function deduplicationFingerprint(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/^\s*#{1,6}\s*/gmu, '') // 去 Markdown 标题前缀
    .replace(/^\s*[-*+>]\s+/gmu, '') // 去列表 / 引用前缀
    .replace(/[*_`~]/gu, '') // 去行内强调 / 代码符号
    .replace(/[\s\p{P}\p{S}]+/gu, '') // 折叠空白与标点，只留实义字符
    .toLowerCase()
}

function splitParagraphs(content: string): string[] {
  return content.split(/\r?\n\s*\r?\n/u).map(paragraph => paragraph.trim()).filter(Boolean)
}

function paragraphFingerprints(values: readonly string[]): ReadonlySet<string> {
  const fingerprints = new Set<string>()
  for (const value of values) {
    for (const paragraph of splitParagraphs(value)) {
      const fingerprint = deduplicationFingerprint(paragraph)
      if (fingerprint) fingerprints.add(fingerprint)
    }
  }
  return fingerprints
}

function authoredFactFingerprints(values: readonly string[]): ReadonlySet<string> {
  const fingerprints = new Set<string>(paragraphFingerprints(values))
  // 整块指纹：某个作者配置字段整体就等于架构里的某一字段时，
  // 其内部单个段落可能换行方式不同而导致段级指纹不匹配；整块指纹兜住这种情况。
  for (const value of values) {
    const whole = deduplicationFingerprint(value)
    if (whole) fingerprints.add(whole)
  }
  return fingerprints
}

/**
 * 按规范化指纹剔除与作者配置重复的段落，并保留未重复段落的原文。
 * 只有「规范化后完全相等」才剔除；其余一律原样保留。
 */
function withoutDuplicateParagraphs(content: string, duplicates: ReadonlySet<string>): string {
  const kept = splitParagraphs(content).filter(paragraph => {
    const fingerprint = deduplicationFingerprint(paragraph)
    return !fingerprint || !duplicates.has(fingerprint)
  })
  // 若去重后只剩下「纯标题」这类结构残骸（其正文段落已被作者配置覆盖），
  // 该块不再贡献任何事实，整块省略，避免留下 `# 世界观` 这种孤立标题。
  if (kept.every(isHeadingOnlyParagraph)) return ''
  return kept.join('\n\n')
}

/** 段落在去掉 Markdown 标题符号后没有实义字符时，视为纯结构标记。 */
function isHeadingOnlyParagraph(paragraph: string): boolean {
  const withoutHeadingMarkers = paragraph.replace(/^\s*(?:#{1,6}|[-*+>])\s*/gmu, '').trim()
  return withoutHeadingMarkers.length === 0
}

/** 整块与作者配置相同（规范化后相等）时返回 true，用于整块级兜底。 */
function isFullyDuplicatedBlock(content: string, duplicates: ReadonlySet<string>): boolean {
  const fingerprint = deduplicationFingerprint(content)
  return Boolean(fingerprint) && duplicates.has(fingerprint)
}


const THINKING_TAGS = ['<think>', '</think>'] as const

/**
 * Convert the cumulative raw stream into safe provisional prose. A suffix that
 * could still become a thinking tag is withheld so split tags never flash in
 * the writing panel before the next chunk arrives.
 */
export function visibleDraftStreamText(rawText: string): string {
  const lower = rawText.toLowerCase()
  let safeEnd = rawText.length
  const longestTag = Math.max(...THINKING_TAGS.map(tag => tag.length))
  for (let length = 1; length < longestTag && length <= rawText.length; length += 1) {
    const suffix = lower.slice(-length)
    if (THINKING_TAGS.some(tag => tag.startsWith(suffix))) {
      safeEnd = rawText.length - length
    }
  }
  return sanitizeDraftText(rawText.slice(0, safeEnd))
}

function createDraftStreamPreview(
  replaceText: ((text: string) => void) | undefined,
  composeVisibleText: (rawText: string) => string,
  initialRenderedText = '',
): { push(chunk: string): void; snapshot(): string; stop(): void } {
  let active = true
  let rawText = ''
  let renderedText = initialRenderedText
  let lastRenderedAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const render = () => {
    timer = undefined
    if (!active || !replaceText) return
    const nextText = composeVisibleText(rawText)
    if (nextText === renderedText) return
    renderedText = nextText
    lastRenderedAt = Date.now()
    replaceText(nextText)
  }

  return {
    push(chunk) {
      if (!active) return
      rawText += chunk
      if (!replaceText || timer) return
      if (lastRenderedAt === 0) {
        render()
        return
      }
      const delay = Math.max(0, STREAM_PREVIEW_INTERVAL_MS - (Date.now() - lastRenderedAt))
      timer = setTimeout(render, delay)
    },
    snapshot() {
      return composeVisibleText(rawText)
    },
    stop() {
      active = false
      if (timer) clearTimeout(timer)
      timer = undefined
    },
  }
}

export const DRAFT_GENERATION_BUDGET = Object.freeze({
  maxAttempts: 9,
  maxRequestedOutputTokens: 32_768,
  maxRequestedOutputTokensPerAttempt: 8192,
  deadlineMs: 20 * 60_000,
})

export interface GenerateDraftCommandDependencies {
  createRuntime(options: CreateGenerationRuntimeOptions, mainRequest?: WorkflowMainGenerationRequest): Promise<GenerationRuntime>
}

export interface GenerateDraftCommandOptions {
  /** Exact saved draft versions selected by this batch; never inferred as finalized history. */
  readonly selectedCandidateDrafts?: readonly SelectedCandidateDraft[]
  readonly resumeHandle?: MainGenerationRunHandle
  readonly batchId?: string
  readonly dependencies?: Partial<GenerateDraftCommandDependencies>
}

const DEFAULT_DEPENDENCIES: GenerateDraftCommandDependencies = {
  createRuntime: (_options, mainRequest) => {
    if (!mainRequest) throw new Error('DRAFT_MAIN_GENERATION_REQUEST_REQUIRED')
    return createWorkflowMainGenerationRuntime(mainRequest)
  },
}

/**
 * 渲染进 prompt 的章节蓝图投影。
 *
 * `keyEvents` 在此**收敛为「一行一条」文本** —— 结构化事件清单是领域契约，
 * 但写稿 prompt 的「必需事件」「authorInputs 指纹」都按文本消费（设计稿 §3 消费侧取值规则），
 * 因此投影后仍是字符串，写稿载荷与改造前逐字一致。
 */
type WriterChapterInfo = Omit<Pick<ChapterInfo,
  | 'chapterNumber'
  | 'title'
  | 'role'
  | 'purpose'
  | 'characters'
  | 'keyEvents'
  | 'suspenseHook'
  | 'userGuidance'
>, 'keyEvents'> & { keyEvents: string }

/** Keep workflow metadata out of both initial and continuation writer prompts. */
/**
 * CARD-1207-PARA-DIALOGUE：整段无对白的段落计数（开篇参考，只记日志不拦生成）。
 *
 * 段落按空行切（连续空行算一次）；「有对白」＝段落里出现中文引号或英文双引号。
 * 为什么只报第 1–3 章：番茄那批经验只在开篇成立，后文整段描写是常态，报了也是噪声。
 * 为什么是 advisory 而不是闸门：模型不听话时，拦下来只会逼作者重跑，作者要的是提示。
 */
export function measureDialogueFreeParagraphs(text: string): { total: number; withoutDialogue: number } {
  const paragraphs = text.split(/\n\s*\n/).map(paragraph => paragraph.trim()).filter(Boolean)
  const withoutDialogue = paragraphs.filter(paragraph => !/[“”"「」]/.test(paragraph)).length
  return { total: paragraphs.length, withoutDialogue }
}

/**
 * CARD-1207-PARA-DIALOGUE：把计数翻成一行 advisory；不该报的时候返回 null。
 * 抽成纯函数是为了让「第 4 章不报」这一条能单测，不必起整条生成链。
 */
export function dialogueFreeParagraphAdvisory(chapterNumber: number, text: string): { withoutDialogue: number; total: number; percent: number } | null {
  if (chapterNumber > 3) return null
  const { total, withoutDialogue } = measureDialogueFreeParagraphs(text)
  if (withoutDialogue === 0 || total === 0) return null
  return { withoutDialogue, total, percent: Math.round(withoutDialogue / total * 100) }
}

/**
 * CARD-1207-OPENING-CAST：开篇同场出场人物数的阈值（超过才报）。
 *
 * **阈值待第 1 章真实样本校准后由 admin 定**，这里只是一处常量，便于改；
 * 不要在调用点另写一份数字。
 */
export const OPENING_CAST_ADVISORY_THRESHOLD = 4

/**
 * CARD-1207-OPENING-CAST：开篇同场出场人物数（只对第 1 章报，advisory 不拦生成）。
 *
 * 数据来源只有两样已加载的东西：`readCharacterProfiles` 匹配到的角色名（本章蓝图点名、
 * 名册里确有卡片的那批）＋本章正文。**0 次新增 DB 读**。
 *
 * 「同场」的取法：第 1 章开篇通常就在一场里，按「本章正文里出现的角色数」近似；
 * 这是本卡已知的粗糙处，误报率要靠真实样本回溯校准（报告里写「近似」，不写「同场」）。
 *
 * 名字按长度倒序匹配、命中后从余文里删掉再匹配短名，避免「张三」被「张三丰」重复计一次。
 * `hasRosterGap`（蓝图点名但名册缺卡）为真时返回 null：那种情况已有既有告警，
 * 不叠加成两条（卡面 §2 第 4 条）。
 */
export function openingCastAdvisory(
  chapterNumber: number,
  characterNames: readonly string[],
  draftText: string,
  hasRosterGap = false,
): { count: number; names: string[] } | null {
  if (chapterNumber !== 1 || hasRosterGap) return null
  const unique = [...new Set(characterNames.map(name => name.trim()).filter(Boolean))]
    .sort((left, right) => right.length - left.length)
  let rest = draftText
  const appearing: string[] = []
  for (const name of unique) {
    if (!rest.includes(name)) continue
    appearing.push(name)
    rest = rest.split(name).join('')
  }
  if (appearing.length < OPENING_CAST_ADVISORY_THRESHOLD) return null
  return { count: appearing.length, names: appearing }
}

function toWriterChapterInfo(chapterInfo: ChapterInfo): WriterChapterInfo {
  return {
    chapterNumber: chapterInfo.chapterNumber,
    title: chapterInfo.title,
    role: chapterInfo.role,
    purpose: chapterInfo.purpose,
    characters: chapterInfo.characters,
    keyEvents: keyEventsText(chapterInfo.keyEvents),
    suspenseHook: chapterInfo.suspenseHook,
    userGuidance: chapterInfo.userGuidance,
  }
}

/**
 * P1 Phase 2 · 渲染进 prompt 的章节蓝图投影。
 *
 * 背景：`user_guidance` 在**初始请求**里会被渲染两次 ——
 * 一次是 `BasePromptBuilder.build()` 追加的内置模板 `systemSuffix`
 * 里的 ★【作者对本步骤的额外指导（最高优先级）】★ 块；
 * 一次是蓝图 JSON 的 `userGuidance` 字段（Phase 0 实测 D6 = 2）。
 *
 * 但**续写 / 压缩请求不走 `build()`**（它们由 `draftAuthorMaterialBlock` 手工拼装，
 * 只带【本章蓝图】JSON），那里没有 ★ 块，`userGuidance` 只能靠蓝图 JSON 承载。
 * 实测：初始请求 `usrStar=true`、续写 `usrStar=false usrGuide=false`。
 *
 * 因此按请求类型区分：
 * - 初始请求：模板已渲染 ★ 块 → 从蓝图投影里移除 `userGuidance`，收敛为 1 次；
 * - 续写 / 压缩：无 ★ 块 → 保留 `userGuidance`，否则作者指导会整段丢失。
 *
 * 注意：**不改 `toWriterChapterInfo` / `writerChapterInfo` 本身** ——
 * 它还用于 `authorInputs` 的恢复指纹（`JSON.stringify(writerChapterInfo)`），
 * 改动会让进行中的 resume handle 报 `GENERATION_DRAFT_RECOVERY_AUTHOR_INPUT_CHANGED`。
 * 这里只做「渲染投影」，影响面严格限制在 prompt 文本。
 */
function toBlueprintProjection(
  chapterInfo: WriterChapterInfo,
  options: { dropUserGuidance?: boolean; dropSuspenseHook?: boolean; keyEvents?: string } = {},
): Record<string, unknown> {
  // `keyEvents` 覆盖只改**渲染文本**，不动 `writerChapterInfo` 本身
  // （后者参与 `draft:chapter-info` 的恢复指纹，改了会让进行中的 resume 报
  //  `GENERATION_DRAFT_RECOVERY_AUTHOR_INPUT_CHANGED`）。
  const projected = options.keyEvents === undefined
    ? chapterInfo
    : { ...chapterInfo, keyEvents: options.keyEvents }
  if (!options.dropUserGuidance && !options.dropSuspenseHook) return { ...projected }
  const { userGuidance, suspenseHook, ...rest } = projected
  return {
    ...rest,
    ...(options.dropUserGuidance ? {} : { userGuidance }),
    ...(options.dropSuspenseHook ? {} : { suspenseHook }),
  }
}

/** 开头重演的统计读数：连续重合的段数与总码元数（判据与「修正说明」共用一份算法）。 */
export interface PreviousChapterReuseMeasurement {
  /** 达到「大段重合」判据的连续段数。 */
  runs: number
  /** 这些连续段合计覆盖的码元数（归一化后，不含标点与空白）。 */
  units: number
}

/**
 * 量一次「新章开头重演上一章结尾」的程度。
 *
 * 判据不变（归一化 + ngram 覆盖 + 连续段阈值），从「命中就返回 true」改成「把命中量出来」，
 * 是为了让带原因重跑能说清「重合几处、共几字」——按 D12 卡面要求，这段数字要进修正说明，
 * 而修正说明**不得**包含任何被判废正文或上一章原文的片段（例子会被逐字抄成内容）。
 */
export function measurePreviousChapterReuse(
  previousEnding: string,
  draft: string,
  writingLanguage: WritingLanguage,
): PreviousChapterReuseMeasurement {
  const ngramCharacters = writingLanguage === 'en-US'
    ? CROSS_CHAPTER_REUSE_ENGLISH_NGRAM_CHARS
    : CROSS_CHAPTER_REUSE_CJK_NGRAM_CHARS
  const normalize = (text: string) => text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
  const previous = normalize(previousEnding)
  const nextHead = normalize(draft.slice(0, NEXT_CHAPTER_HEAD_MAX_CHARS))
  if (previous.length < ngramCharacters || nextHead.length < ngramCharacters) {
    return { runs: 0, units: 0 }
  }

  const previousNgrams = new Set<string>()
  for (let index = 0; index <= previous.length - ngramCharacters; index += 1) {
    previousNgrams.add(previous.slice(index, index + ngramCharacters))
  }

  const covered = new Uint8Array(nextHead.length)
  for (let index = 0; index <= nextHead.length - ngramCharacters; index += 1) {
    if (!previousNgrams.has(nextHead.slice(index, index + ngramCharacters))) continue
    for (let offset = index; offset < index + ngramCharacters; offset += 1) {
      covered[offset] = 1
    }
  }

  let runs = 0
  let units = 0
  let runLength = 0
  for (let index = 0; index <= covered.length; index += 1) {
    if (covered[index]) {
      runLength += 1
      continue
    }
    if (runLength >= CROSS_CHAPTER_REUSE_LONG_RUN_CHARS) {
      runs += 1
      units += runLength
    }
    runLength = 0
  }
  return { runs, units }
}

function hasSubstantialPreviousChapterReuse(
  previousEnding: string,
  draft: string,
  writingLanguage: WritingLanguage,
): boolean {
  return measurePreviousChapterReuse(previousEnding, draft, writingLanguage).runs > 0
}

/**
 * 带原因重跑时追加到第 2 次请求末尾的【修正说明】。
 *
 * 只说判法（重合几处、共几字），**不给例子**：贴回任何片段都会被逐字抄成正文。
 * 文字逐字取自 D12 卡面 §2.2，改措辞须同步卡面与判据。
 */
export function draftReplayCorrectionText(
  writingLanguage: WritingLanguage,
  measurement: PreviousChapterReuseMeasurement,
): string {
  return writingLanguage === 'en-US'
    ? `[Correction] The previous draft's opening overlapped the previous chapter's ending in `
      + `${measurement.runs} run(s), ${measurement.units} units in total. Rewrite the whole chapter: `
      + `start at the moment after the previous chapter's last action and write only what happens in this chapter. `
      + `Do not retell, confirm, or replay any event, action, or imagery already completed in the previous chapter, `
      + `and do not summarize it.`
    : `【修正说明】上一稿开头与上一章结尾连续重合 ${measurement.runs} 处、共 ${measurement.units} 字。`
      + `请整章重写：从上一章最后一个动作结束之后的时间点起笔，只写本章新发生的事件；`
      + `不得复述、确认或回放上一章已经发生的事件、动作与意象，也不得摘要上一章。`
}

function observeWorkflowCancellation(context: CommandExecuteParams['context']): {
  signal: AbortSignal
  dispose(): void
} {
  const controller = new AbortController()
  const timer = setInterval(() => {
    if (context.cancelled) controller.abort()
  }, 25)
  if (context.cancelled) controller.abort()
  return {
    signal: controller.signal,
    dispose: () => clearInterval(timer),
  }
}

/**
 * 生成尝试的预算日志。
 *
 * 语义澄清（避免误读）：一次物理请求涉及三个互不相同的量——
 * 1. 本次实际请求输出 requestedOutputTokens：模型本次被要求生成的输出量。
 * 2. 单次预留上限 reservedOutputTokens：为「模型能力未知」等预留的额度上限，
 *    与本次实际请求无关，常见远大于第 1 项（旧文案把它写成「租约请求上限」，
 *    导致用户误以为要生成 6 万多 token）。
 * 3. 本次输入估算上界 estimatedInputTokens：真正会推高成本的是输入，不是预留。
 * 累计行同样区分「实际请求累计」与「工作流总额度」。
 */
function logDraftAttempt(
  callbacks: CommandExecuteParams['callbacks'],
  context: CommandExecuteParams['context'],
  phase: { zhCN: string; enUS: string },
  receipt: GenerationAttemptReceipt,
): void {
  const { budget } = receipt
  const reservedOutputTokens = receipt.promptBudget?.reservedOutputTokens
  const estimatedInputTokens = receipt.promptBudget?.estimatedInputTokens
  const attemptLabel = `${budget.attempt}/${budget.maxAttempts}`
  callbacks.log(workflowUiText(
    context,
    `  ${phase.zhCN}：本次请求输出 ${budget.requestedOutputTokens} Tokens`
      + (typeof estimatedInputTokens === 'number' ? `；输入估算上界 ${estimatedInputTokens} Tokens` : '')
      + `；尝试 ${attemptLabel}`
      + `（单次预留上限 ${typeof reservedOutputTokens === 'number' ? reservedOutputTokens : budget.maxRequestedOutputTokensPerAttempt}`
      + `；本工作流累计请求 ${budget.cumulativeRequestedOutputTokens}/${budget.maxRequestedOutputTokens}）`,
    `  ${phase.enUS}: requested output ${budget.requestedOutputTokens} tokens`
      + (typeof estimatedInputTokens === 'number' ? `; estimated input upper bound ${estimatedInputTokens} tokens` : '')
      + `; attempt ${attemptLabel}`
      + ` (per-attempt reservation ${typeof reservedOutputTokens === 'number' ? reservedOutputTokens : budget.maxRequestedOutputTokensPerAttempt}`
      + `; workflow cumulative request ${budget.cumulativeRequestedOutputTokens}/${budget.maxRequestedOutputTokens})`,
  ))
}

function completionFromOutcome(outcome: GenerationOutcome): LLMCompletion {
  return { content: outcome.content, finishReason: outcome.finishReason, receipt: outcome.receipt }
}

function workflowGenerationModelId(context: CommandExecuteParams['context']): string | undefined {
  return context.generationModelId?.trim() || undefined
}

function recoveryFailureCode(error: unknown, cancelled: boolean): string {
  if (cancelled) return 'CANCELLED'
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code.slice(0, 160)
  }
  // D13 §5.4 B 路：跨 IPC（Electron 包装）会丢类身份与 `code` 属性，只剩
  // `Error invoking remote method '<channel>': Error: <协议码>` 形态的 message ——
  // 用生产正则 `safeProtocolCode` 取码（导出复用，不复制第二份判据），不再一律兜底 GENERATION_FAILED。
  const protocol = safeProtocolCode(error)
  if (protocol) return protocol.code
  return 'GENERATION_FAILED'
}

type DraftCandidate = { text: string; finishReason: 'stop' | 'length' }

/**
 * D13 §5.4：短细纲失败必须是**受控码**（词表 `DRAFT_SHORT_OUTLINE_FAILED`）。
 * message 保留既有英文串——既有测试与日志按子串匹配它；机器判定一律走 `code`
 * （`recoveryFailureCode` 先读 `error.code`，再退回 `safeProtocolCode`）。
 */
function draftShortOutlineFailedError(): Error {
  return Object.assign(new Error('GENERATION_DRAFT_SHORT_OUTLINE_FAILED'),
    { code: CHAPTER_FAILURE_CODES.DRAFT_SHORT_OUTLINE_FAILED })
}

function draftTooShortError(
  context: CommandExecuteParams['context'],
  units: number,
  targetUnits: number,
): Error {
  return Object.assign(new Error(workflowUiText(
    context,
    `模型已声明生成结束，但正文仅约 ${units}/${targetUnits} 字，明显未达到章节目标，结果未保存。` +
      '请提高最大输出 Tokens、降低本章目标字数，或改用输出能力更强的模型后重试。',
    `The model reported completion, but the draft is only about ${units}/${targetUnits} units and clearly misses the chapter target, so it was not saved. ` +
      'Increase the maximum output tokens, lower the chapter target, or use a model with greater output capacity and try again.',
  )), { code: CHAPTER_FAILURE_CODES.DRAFT_TOO_SHORT })
}

function chapterLengthContractText(writingLanguage: WritingLanguage, targetUnits: number): string {
  const { minimum, maximum } = draftTargetUnitRange(targetUnits)
  const aimLow = draftAimLowUnits(targetUnits)
  return promptLanguageText(
    writingLanguage,
    `【本章篇幅合同】\n目标 ${targetUnits} 字（按汉字计，不含标点）；请写到约 ${aimLow}–${targetUnits} 字。${maximum} 字是参考上限，超出时只提示并保留完整正文；少于 ${minimum} 字会被退回。篇幅紧张时，压缩描写与过渡、减少场景数量，而不是删掉必需事件；本章蓝图中的全部作者任务和必需事件都要落实，不得删除、改写或截断，也不要为凑字数增加无关内容。`,
    `[Chapter length contract]\nTarget: ${targetUnits} words (counted as words, excluding punctuation); aim for about ${aimLow}-${targetUnits} words. ${maximum} words is a reference maximum; longer complete drafts are kept with a notice. Drafts under ${minimum} words are rejected. When space is tight, compress description and transitions and use fewer scenes rather than dropping required events; realize every author task and required event in the chapter blueprint without deleting, rewriting, or truncating them, and do not add unrelated content to fill space.`,
  )
}

/**
 * 正文请求末尾的显式任务锚点（2026-11-08 补）：把「本次写哪一章」放到最靠近生成点的位置。
 *
 * 背景（实测）：第 2 章的正文请求里「第2章」出现 0 次、「第一章」6 次，章号只存在于蓝图 JSON
 * 的 `"chapterNumber": 2`；9B 因此把上一章整章重写了一遍（8-gram 重合 98.2%、开头逐字相同）。
 * 这里只写一句请求，不是规则清单；且**不用「续写」**—— 那是 continuation 分支的专有名词
 *（【操作边界】「续写及无进展恢复只接续已有正文，不重写旧文」）。
 */
export function chapterTaskAnchorText(
  writingLanguage: WritingLanguage,
  chapterNumber: number,
  chapterTitle: string,
): string {
  const named = promptLanguageText(
    writingLanguage,
    chapterTitle ? `第 ${chapterNumber} 章《${chapterTitle}》` : `第 ${chapterNumber} 章`,
    chapterTitle ? `Chapter ${chapterNumber} "${chapterTitle}"` : `Chapter ${chapterNumber}`,
  )
  const hasPreviousChapter = chapterNumber > 1
  return promptLanguageText(
    writingLanguage,
    hasPreviousChapter
      ? `【本次任务】\n本次只写${named}：上一章正文只作事实依据，不得复述、摘要或重写其中已写的内容，从上一章最终状态之后开始本章的新事件。`
      : `【本次任务】\n本次只写${named}：按本章蓝图的事件写完整的一章，不要提前写后续章节的事件。`,
    hasPreviousChapter
      ? `[This task]\nWrite only ${named} this time: the previous chapter's prose is reference for facts only — do not restate, summarize, or rewrite anything already written there; begin after the previous chapter's final state with this chapter's new events.`
      : `[This task]\nWrite only ${named} this time: complete one chapter from this chapter's brief and do not advance later chapters' events.`,
  )
}

/**
 * P1 Phase 1 · 判断生效模板是否会把「本章信息」渲染进请求。
 *
 * `chapterExecutionContractText().authorItems`（作者原文重列）是**兜底**：
 * 当自定义模板删掉了 `{{chapter_info}}` 占位符时，作者三个字段（必需事件/章节钩子/作者本章指导）
 * 就只剩这一处呈现，必须注入。
 *
 * 但内置模板（first/next_chapter_draft）都含 `{{chapter_info}}`，
 * 且其 JSON 已逐字包含同样的三个字段 —— 此时再注入 authorItems 就是**同一份作者原文在同一轮请求里装两遍**
 * （Phase 0 实测 D1：初始与续写各 2 次）。
 *
 * 所以统一按「模板是否渲染 chapter_info」来决定是否注入兜底，而不是无条件注入。
 */
function templateRendersChapterInfo(template: Pick<PromptTemplate, 'content' | 'systemSuffix' | 'taskGuidance'>): boolean {
  return [template.content, template.systemSuffix, template.taskGuidance]
    .some(section => typeof section === 'string' && section.includes('{{chapter_info}}'))
}

/**
 * 固定解释规则与作者原文分开角色；规则仅按写作语言和是否有前驱分支。
 * 首稿、续写、压缩和历史恢复共用规则，但不扩大各次请求的操作范围。
 *
 * ★ 本章叙事定位块放在**本函数体内**拼装，不要抽成外面的小函数：
 * `review-execution-contract.test.ts` 靠扫描本函数源码抓 `【…】` 条款标题并断言条数，
 * 标题一旦挪到函数外，护栏就抓不到新条款、静默失效。
 * 选执行合同而不选模板正文，是因为模板正文会被作者覆盖版**整体替换**（静默失效零报错）；
 * 执行合同由代码拼装，四条正文链（首稿/短细纲/续写/压缩）共用这一处。
 */
function chapterExecutionContractText(writingLanguage: WritingLanguage, chapterInfo: WriterChapterInfo): {
  rules: string
  authorItems: string
} {
  const executionItems = [
    { zhCN: '必需事件', enUS: 'Required events', value: chapterInfo.keyEvents },
    { zhCN: '章节钩子', enUS: 'Chapter hook', value: chapterInfo.suspenseHook },
    { zhCN: '作者本章指导', enUS: 'Author guidance for this chapter', value: chapterInfo.userGuidance },
  ]
  const zhItems = executionItems.flatMap(item => item.value?.trim() ? [`- ${item.zhCN}: ${item.value}`] : []).join('\n')
  const enItems = executionItems.flatMap(item => item.value?.trim() ? [`- ${item.enUS}: ${item.value}`] : []).join('\n')
  const hasPredecessor = chapterInfo.chapterNumber > 1
  const roleGuidance = resolveChapterRoleGuidance(chapterInfo.role, writingLanguage)
  const roleBlock = roleGuidance
    ? promptLanguageText(
      writingLanguage,
      `【本章叙事定位】\n${roleGuidance}\n`,
      `[Narrative function of this chapter]\n${roleGuidance}\n`,
    )
    : ''
  const rules = promptLanguageText(
    writingLanguage,
    `【本章执行合同】
【作者本章任务】按作者原文含义遵循：明确要求在本章发生的事件与收束须由正文动作或结果落实；持续状态、知情边界、禁止事项和文风要求是叙述约束，不要仅为证明遵守而新增或反复确认动作、对话或解释。悬念按原文揭示时点处理，留待后文的事不得提前写成已完成；作者明确要求的回顾、回忆、动作、揭示或反复仍按原文执行。后一项动作必须承接正文实际形成的物品持有、人物知情和计划完成状态。
【本章可推进的事件】可以写与既有事实相容的新行动和结果；普通无代价情节无需增加代价。
${roleBlock}【远期设定边界】世界设定与故事架构是全书事实源，其中属于后文才展开的内容（尚未揭示的真相、终局谜底、远期阶段才启用的规则）本章不得提前写出其结论或明示；它仍是必须遵守的事实边界，不得写出相反内容。${hasPredecessor ? `
【前文已定稿事实】本章蓝图、章节计划或必需事件的措辞与已定稿章节中确立的事实（包括作者在定稿中的最新更正）冲突时，以定稿事实为准：按与定稿事实一致的方式落实该条目，不得把已撤回、取消或被取代的计划追溯写成已执行。人物身份、物品持有、人物知情、付款与收回及事件时点应承接前文；付款、收回、失去等状态改变必须按事件先后写清，不能把同一笔钱款或物品同时写成已收回与仍然失去。
【前文计划与本章决定】人物的等待、暂停或撤回是当时的计划状态，不是作者禁令；本章可以先写出人物基于既有事实作出的新决定、理由及连续性依据，再推进或替换计划，但不能违反作者明确禁令、必需呈现或既成事实。
【本章事件兑现】作者或本章蓝图要求在本章发生的事件，必须在本章通过具体行动及其实际后果发生；复述、确认或记账前章已发生的结果不能替代本章要求发生的动作或结果。
【前文待核实问题】定稿只发现疑点、提出猜测或写明待核实时，不能把某一解释、原因或哪一方出错写成已确认事实；本章可以通过新线索和调查推进并解决疑点，但须先写出与既有事实相容且足以支持结论的核验过程与证据，证据不足时保留疑点，结论的方向、时间和因果前后必须一致。
${chapterTimeContinuity('zh-CN')}` : ''}
【操作边界】本合同不扩大本次请求的操作范围：续写及无进展恢复只接续已有正文，不重写旧文；已达目标篇幅时只补完断句并收束。压缩只删减既有正文，不新增情节或修补缺失事件。`,
    `[Current-chapter execution contract]
[Author tasks for this chapter] Follow the author text according to its meaning: events and outcomes explicitly required in this chapter must be realized through manuscript action or outcome. Ongoing states, knowledge boundaries, prohibitions, and style requests are narrative constraints; do not add or repeatedly confirm actions, dialogue, or explanations merely to prove compliance. Follow the reveal timing specified by the author; do not present what is reserved for later chapters as already completed. Still carry out explicitly requested recollections, flashbacks, actions, reveals, or repetition. Each later action must continue from the item ownership, character knowledge, and plan-completion state actually established in the prose.
[Events this chapter may advance] New actions and outcomes consistent with established facts are allowed. Ordinary events need no added cost.
${roleBlock}[Later-stage setting boundary] The world setting and story architecture are the book-wide source of truth. Content reserved for later chapters (unrevealed truths, the endgame mystery, rules that only apply in a later phase) must not have its conclusions stated or made explicit in this chapter; it remains a binding factual boundary, so do not write anything contrary to it.${hasPredecessor ? `
[Established finalized facts] When the chapter blueprint, chapter plans, or the wording of required events conflict with facts established in finalized chapters (including the author's latest corrections in them), the finalized facts prevail: realize the item consistently and never retroactively portray a withdrawn, cancelled, or superseded plan as executed. Preserve identities, item ownership, character knowledge, payments and recoveries, and event times from prior prose. Keep the order and result of paying, recovering, or losing money or property consistent; do not describe the same amount or item as both recovered and still lost.
[Prior plans and current decisions] Characters' waiting, paused, or withdrawn plans describe their prior intention, not an author prohibition; this chapter may first show a new decision grounded in established facts, the character's reason, and continuity evidence, then advance or replace the plan without violating explicit author prohibitions, required on-page events, or completed facts.
[Required events in this chapter] Events required by the author or this chapter blueprint to happen in this chapter must happen through concrete action and actual consequence here; merely repeating, confirming, or accounting for an outcome already completed in an earlier chapter cannot replace the action or outcome required in this chapter.
[Unverified prior questions] If a finalized chapter only discovers a discrepancy, raises a suspicion, or leaves a question for verification, do not present an explanation, cause, or which side is wrong as confirmed. This chapter may pursue new clues and resolve the question, but first show a verification process and evidence sufficient for a conclusion consistent with established facts; otherwise keep it unresolved. The conclusion's direction, timing, and causality must remain consistent throughout.
${chapterTimeContinuity('en-US')}` : ''}
[Operation boundary] This contract does not expand the current request's scope: continuation and no-progress recovery only append to existing prose without rewriting it; at the target length, only finish the truncated sentence and close. Condensing only cuts existing prose and must not add plot or repair missing events.`,
  )
  return { rules, authorItems: promptLanguageText(writingLanguage, zhItems, enItems) }
}

/**
 * 【叙述语域】块（CH1-K2）：语域声明 ＋ 成对示例，中英各一份。
 *
 * 为什么落在材料块而不是执行合同：写进执行合同要同步改审稿侧对照表与
 * `review-execution-contract.test.ts` 里的条款计数，属契约级改动；本卡只改「默认值」。
 * 为什么插在【文风要求】之前：紧随其后的【文风适用边界】写着「文风仅用于选择表达方式、
 * 无需逐条强行兑现」，语域条款排在它之后会被读成文风偏好而降权。
 *
 * 口径：正面声明「叙述层用当代口语底盘」，不做禁令清单（作者写年代文、冷硬派时旧式腔正当，
 * 禁词式清单会误伤，也会把已达标的对话一起改坏）；示例只作参照，不作模板。
 *
 * 补正 02（主人裁定）：改前样本换成第 1 章**真实问题句**，覆盖四类真病灶
 * （倒装后置 / 散句残缺 / 惜墨式省略 / 线性平铺）。上一版的「旧式腔」例句文青含量不足、
 * 是网文常用句式，拿它当反面样本会让模型以为「连这种都要改」。
 * 逐条可追溯：`review/chapter1-critique-20261202.md` 的批语条号与件内行号见测试里的简短映射。
 */
const PROSE_REGISTER_BLOCK_ZH = `【叙述语域】
本作叙述层以当代口语为基准：写眼前正在发生的事，用听一遍就懂的说法，把事讲清即算达标，讲好故事优先于句式与词汇。旧式书面腔与旧译腔的句式不作参照。下列示例是参照，不是模板，左边是原句，右边是应有的写法：
- 原句（后置）「黄的。」→ 改法「碗是黄的。」
- 原句（后置）「火苗他没往上递。」→ 改法「他没把火苗往上递。」
- 原句（散句）「指缝里的锈蹭在袋面上，一道一道。」→ 改法「指缝里的铁锈在袋子上蹭出一道一道的痕迹。」
- 原句（散句）「指腹上留了一层红」「没抹净」→ 改法「指腹上留了一层红，没抹净。」
- 原句（省略）「怕割手。」→ 改法「他怕割手。」
- 原句（平铺）「拎秤那只手把秤钩捏得死紧，钩尖在掌心里硌出一道印，硌完了才松开。」→ 改法「拎秤的手攥紧秤钩，钩尖硌着掌心，许久才松开，留下一道印。」

`

const PROSE_REGISTER_BLOCK_EN = `[Narrative register]
The narrative layer uses the same contemporary spoken baseline as the dialogue: write what is happening now, in wording a listener understands the first time, and count the passage as clear once the event has landed. Telling the story well comes before sentence shape and vocabulary. Old-fashioned literary or translation-style phrasing is not the reference. The pairs below are reference points, not templates; left is the original line, right is how it should read:
- Original (postposed) "Yellow." → Fix: "The bowl was yellow."
- Original (postposed) "The flame, he did not pass up." → Fix: "He did not pass the flame up."
- Original (fragmented) "Rust from between his fingers smeared on the bag, one streak after another." → Fix: "The rust between his fingers left streak after streak across the bag."
- Original (fragmented) "A layer of red stayed on his fingertip." "Not wiped off." → Fix: "A layer of red stayed on his fingertip, not wiped off."
- Original (elliptical) "Afraid of cutting his hand." → Fix: "He was afraid of cutting his hand."
- Original (flat sequence) "The hand on the scale squeezed the hook dead tight, the tip pressed a mark into his palm, and only then did he let go." → Fix: "The hand on the scale tightened around the hook, the tip pressing into his palm; he let go only much later, leaving a mark."

`

/**
 * 块头锚点：**只在行首**（`^` 或换行后，允许前导空白）出现时才算块头，否则返回 -1。
 *
 * 为什么不能 `indexOf` / `includes`：块正文里会引用别的块名（作者原文同样可能提到）。
 * 首稿先插语域块、再插 AI 味块，第二次按 `indexOf` 找锚点会先命中正文里的引用，
 * 于是整块规则被插进句子中间；用 `includes` 判「模板已带块头」则会让整块被静默跳过。
 * （2026-12-06 实测缺陷，卡 `CARD-1206-BRACKET-TRUNC`。）
 *
 * 找不到行首块头时返回 -1，由调用方走「接在段末」退化分支；**不要退回 `lastIndexOf`**：
 * 「行内块头只可能出现在块尾」只是当前拼接顺序的巧合，正文引用落在块尾时同样会落错。
 */
function headingOffsetInPrompt(prompt: string, heading: string): number {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const match = new RegExp(`(?:^|\\r?\\n)[ \\t]*${escaped}`, 'u').exec(prompt)
  if (!match) return -1
  // 匹配串 = 可选换行 + 前导空白 + 块名；插入点要落在块名首字符，不能落在换行 / 空白上。
  return match.index + match[0].length - heading.length
}

/**
 * 首稿请求的语域注入（补正 01）：把**同一份**语域块按「全局写作要求之后、文风要求之前」
 * 的语序接进模板渲染结果。
 *
 * 首稿不走 `draftAuthorMaterialBlock`（那条只服务续写 / 压缩），文风段来自模板正文，
 * 所以只能在组装处按同一语序插入：优先插在文风块头之前，其次插在文风边界块头之前；
 * 作者改写过模板、两处块头都没有时，退化为接在模板段末尾——块仍在请求里，只降序不丢块。
 * 模板哪天自己带上【叙述语域】，这里直接返回原文，不会重复装载。
 */
function injectProseRegisterIntoInitialPrompt(writingLanguage: WritingLanguage, prompt: string): string {
  const heading = promptLanguageText(writingLanguage, '【叙述语域】', '[Narrative register]')
  // 「模板自己带块头」必须是**行首块头**：正文里提到块名不算，否则整块会被静默跳过。
  if (headingOffsetInPrompt(prompt, heading) >= 0) return prompt
  const block = promptLanguageText(writingLanguage, PROSE_REGISTER_BLOCK_ZH, PROSE_REGISTER_BLOCK_EN)
  const styleHeadings = writingLanguage === 'en-US'
    ? ['[Writing style]', '[Writing-style applicability]']
    : ['【文风要求（如有）】', '【文风要求】', '【文风适用边界】']
  const insertAt = styleHeadings
    .map(styleHeading => headingOffsetInPrompt(prompt, styleHeading))
    .filter(index => index >= 0)
    .sort((left, right) => left - right)[0]
  if (insertAt === undefined) return `${prompt}\n\n${block.trimEnd()}`
  return `${prompt.slice(0, insertAt)}${block}${prompt.slice(insertAt)}`
}

/**
 * 首稿请求的【AI 味硬规则】注入（CARD-1205）。
 *
 * 与 `injectProseRegisterIntoInitialPrompt` **逐字同构**：同一组文风标题、同一个
 * `indexOf` 排序、同一条退化分支，只把注入的块换成 `AI_SLOP_RULES_BLOCK_*`。
 * 复用而不是另起一套判据，是为了两块永远落在同一条缝里。
 *
 * 语序靠调用顺序保证：`injectAiSlopRulesIntoInitialPrompt(.., injectProseRegisterIntoInitialPrompt(..))`
 * ⇒ 语域块先落，AI 味块再插在同一个文风标题之前 ⇒ 结果必然是
 * 【叙述语域】→【AI 味硬规则】→【文风要求】。**顺序不可交换**：
 * 反过来的话两块都会挤在文风标题前、先后倒置，且 AI 味块会被读成语域的一部分。
 *
 * 模板自己带上块头时直接返回原文，不重复装载。
 */
function injectAiSlopRulesIntoInitialPrompt(writingLanguage: WritingLanguage, prompt: string): string {
  const heading = promptLanguageText(writingLanguage, '【AI 味硬规则】', '[AI-slop hard rules]')
  // 同上：正文引用块名不得让整块被跳过。
  if (headingOffsetInPrompt(prompt, heading) >= 0) return prompt
  const block = promptLanguageText(writingLanguage, AI_SLOP_RULES_BLOCK_ZH, AI_SLOP_RULES_BLOCK_EN)
  const styleHeadings = writingLanguage === 'en-US'
    ? ['[Writing style]', '[Writing-style applicability]']
    : ['【文风要求（如有）】', '【文风要求】', '【文风适用边界】']
  const insertAt = styleHeadings
    .map(styleHeading => headingOffsetInPrompt(prompt, styleHeading))
    .filter(index => index >= 0)
    .sort((left, right) => left - right)[0]
  if (insertAt === undefined) return `${prompt}\n\n${block.trimEnd()}`
  return `${prompt.slice(0, insertAt)}${block}${prompt.slice(insertAt)}`
}

/** 自动续写与压缩修订共用的作者资料块：本章蓝图、全局写作要求、叙述语域、文风、小说配置事实与章节材料。 */
function draftAuthorMaterialBlock(writingLanguage: WritingLanguage, material: {
  chapterInfo: WriterChapterInfo
  globalGuidance: string
  writingStyle: string
  novelConfigFacts: string
  chapterMaterials: string
  /** 生成前定稿对账注入块；无对账时为空。 */
  reconciliation?: string
  /**
   * 是否追加「作者原文重列」兜底（authorItems）。
   *
   * 本块开头的【本章蓝图】JSON 已逐字包含必需事件/章节钩子/作者本章指导三个字段，
   * 再拼一份 authorItems 就是同一轮内重复装载（Phase 0 实测 D1）。
   * 仅当本轮 system / 模板都未呈现这些字段时才需要兜底 → 默认不追加。
   */
  includeAuthorItemsFallback?: boolean
  /**
   * 本步「生成规则」文本（BasePromptBuilder.buildStepRules() 的产物）。
   *
   * 存在的理由（P8 D6）：本块历史上只复刻**材料**，不复刻**规则**——模板正文 / taskGuidance /
   * systemSuffix 三段都不进续写请求。于是任何写在规则区的风格与质量约束，在
   * 「首稿失败 → 续写重写」这条路径上静默失效（2026-10-17 实机就是这种形态）。
   * 传入后按【本章生成规则】插入，与材料严格分开。
   */
  stepRules?: string
}): string {
  const reconciliation = material.reconciliation ? `${material.reconciliation}\n\n` : ''
  const authorItems = material.includeAuthorItemsFallback
    ? chapterExecutionContractText(writingLanguage, material.chapterInfo).authorItems
    : ''
  // 续写 / 压缩请求没有 ★ 额外指导★ 块（那只在 promptBuilder.build() 中渲染），
  // 故 blueprint JSON 必须继续承载 userGuidance，否则作者指导会整段丢失。
  const blueprintJson = JSON.stringify(toBlueprintProjection(material.chapterInfo), null, 2)
  // stepRules 由调用方以 omitVariables: ['user_guidance'] 渲染，★ 块不出现，故不与蓝图 JSON 重复。
  const rulesBlockZh = material.stepRules?.trim()
    ? `【本章生成规则（续写与压缩同样适用）】\n${material.stepRules.trim()}\n\n`
    : ''
  const rulesBlockEn = material.stepRules?.trim()
    ? `[Chapter generation rules (also apply to continuations and compression)]\n${material.stepRules.trim()}\n\n`
    : ''
  return promptLanguageText(
    writingLanguage,
    `【本章蓝图】
${blueprintJson}

【全局写作要求】
${material.globalGuidance}

${PROSE_REGISTER_BLOCK_ZH}${AI_SLOP_RULES_BLOCK_ZH}【文风要求】
${material.writingStyle || '（无）'}

【文风适用边界】
- 文风仅用于选择表达方式，不是新增事实或事件要求；无需逐条强行兑现。
- 作者明确事实与指导、实际前文、本章关键因果和本章篇幅优先。不得用文风改写这些内容或仅为兑现文风增加场景、动作或事件；不得把作者明确事实或要求降格为推测。

${rulesBlockZh}【小说配置事实】
${material.novelConfigFacts}

${material.chapterMaterials}

${reconciliation}${authorItems}`,
    `[Current chapter blueprint]
${blueprintJson}

[Project-wide writing guidance]
${material.globalGuidance}

${PROSE_REGISTER_BLOCK_EN}${AI_SLOP_RULES_BLOCK_EN}[Writing style]
${material.writingStyle || '(none)'}

[Writing-style applicability]
- Writing style selects expression only; it adds no facts or events, and not every item must be forced into the manuscript.
- Explicit author facts and guidance, actual prior prose, the chapter's key causality, and its target length take priority. Do not use style guidance to rewrite them, relabel explicit author facts or requirements as guesses, or add scenes, actions, or events merely to satisfy style guidance.

${rulesBlockEn}[Novel configuration facts]
${material.novelConfigFacts}

${material.chapterMaterials}

${reconciliation}${authorItems}`,
  )
}

function recoveryChapterSource(chapter: ChapterInfo): RecoveryChapterSource {
  return {
    chapterNumber: chapter.chapterNumber,
    title: chapter.title,
    role: chapter.role,
    purpose: chapter.purpose,
    keyEvents: chapter.keyEvents,
    characters: [...chapter.characters],
    suspenseHook: chapter.suspenseHook ?? '',
    userGuidance: chapter.userGuidance ?? '',
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Join a visible continuation without allowing a repeated prompt tail to count as new prose. */
export function appendVisibleDraftContinuation(draft: string, continuation: string,
  version: DraftVisibleTextVersion = DRAFT_VISIBLE_TEXT_VERSION): string {
  return composeDraftVisibleContinuation(draft, continuation, version)
}

export class GenerateDraftCommand extends BaseWorkflowCommand {
  private readonly dependencies: GenerateDraftCommandDependencies
  private readonly selectedCandidateDrafts: readonly SelectedCandidateDraft[]
  private readonly resumeHandle?: MainGenerationRunHandle
  private readonly batchId?: string

  constructor(
    private chapterInfo: ChapterInfo,
    options: GenerateDraftCommandOptions = {},
  ) {
    super()
    this.dependencies = { ...DEFAULT_DEPENDENCIES, ...options.dependencies }
    this.resumeHandle = options.resumeHandle ? Object.freeze({ ...options.resumeHandle }) : undefined
    this.batchId = options.batchId
    this.selectedCandidateDrafts = Object.freeze([...(options.selectedCandidateDrafts ?? [])])
  }

  async execute({ step, context, callbacks }: CommandExecuteParams): Promise<string> {
    const uiText = (zhCNText: string, enUSText: string) => workflowUiText(context, zhCNText, enUSText)
    const expectedProjectPath = this.chapterInfo.projectPath
    const projectSession = requireWorkflowProjectSession(context)
    const project = useProjectStore.getState().currentProject
    if (!project || !sameProjectSessionContext(
      projectSession,
      projectSessionContextFromProject(project),
    )) {
      throw new Error(uiText(
        '当前项目已切换，章节生成已停止',
        'The project changed, so chapter generation was stopped.',
      ))
    }
    const novelConfig = Object.freeze({ ...project.novelConfig })
    const writingLanguage = workflowWritingLanguage(context)
    const defaultMain = this.dependencies.createRuntime === DEFAULT_DEPENDENCIES.createRuntime
    const isFirstChapter = this.chapterInfo.chapterNumber === 1
    const templateKey = isFirstChapter ? 'first_chapter_draft' : 'next_chapter_draft'
    const writerChapterInfo = toWriterChapterInfo(this.chapterInfo)
    const targetChars = normalizeChapterWordsTarget(this.chapterInfo.wordsTarget, novelConfig.wordsPerChapter)
    const knowledgeQueryHint = this.chapterInfo.knowledgeQueryHint?.trim() ?? ''
    const searchQuery = [knowledgeQueryHint, this.chapterInfo.title, keyEventsText(this.chapterInfo.keyEvents),
      this.chapterInfo.characters.join(' ')].filter(Boolean).join(' ')
    const authorInputs = [{ id: 'draft:chapter-info', text: JSON.stringify(writerChapterInfo) },
      { id: 'draft:author-config', text: JSON.stringify(novelConfig) },
      { id: 'draft:target-units', text: String(targetChars) }]
    const earlyRecovery = defaultMain && this.resumeHandle
      ? await ipc.invokeWithProjectSession(projectSession, 'generation:read-context', { handle: this.resumeHandle }) : null
    if (earlyRecovery?.draftSave.kind === 'changed') throw new Error('GENERATION_DRAFT_RECEIPT_INVALID')
    if (earlyRecovery?.draftSave.kind === 'current') {
      const saved = earlyRecovery.draftSave.receipt
      if (earlyRecovery.operation !== 'chapter-draft' || earlyRecovery.chapterNumber !== this.chapterInfo.chapterNumber
        || saved.contentHash !== await sha256Hex(saved.content)) throw new Error('GENERATION_DRAFT_RECOVERY_SCOPE_INVALID')
      this.assertNotCancelled(context)
      context.mainGenerationRunHandle = this.resumeHandle
      return this.publishSavedDraft({ context, callbacks, projectSession, expectedProjectPath,
        cleanDraftText: saved.content, id: saved.id, nextVersion: saved.version, mergedGuidance: '',
        targetChars: Number(earlyRecovery.authorInputs.find(input => input.id === 'draft:target-units')?.text) })
    }
    if (defaultMain) context.generationModelId = workflowGenerationModelId(context) || useLLMStore.getState().defaultModelId || undefined
    const prepared = defaultMain && !this.resumeHandle
      ? await ipc.invokeWithProjectSession(projectSession, 'generation:prepare-draft-context', {
        chapterNumber: this.chapterInfo.chapterNumber, modelId: context.generationModelId!,
        promptKeys: [templateKey], skillStages: ['drafting'], authorInputs, query: searchQuery,
        selectedDraftIds: [...new Set(this.selectedCandidateDrafts.filter(item => item.chapterNumber < this.chapterInfo.chapterNumber).map(item => item.draftId))],
        ...(this.batchId ? { batchId: this.batchId } : {}),
      }).catch(error => {
        const code = error instanceof Error ? /(?:^|:\s)(KNOWLEDGE_BASE_NATIVE_UNAVAILABLE|LEGACY_VECTOR_MIGRATION_BLOCKED)$/u.exec(error.message)?.[1] : undefined
        if (code) throw Object.assign(new Error(appErrorMessage(context.uiLocale ?? 'zh-CN', { code })), { code })
        throw error
      }) : null
    const knowledgeSnapshot = prepared?.knowledgeSnapshot ?? earlyRecovery?.knowledgeSnapshot
    // Recovery uses the original main snapshot, including retrieval hints outside the writer prompt.
    if (defaultMain && (!knowledgeSnapshot || prepared && knowledgeSnapshot.query !== searchQuery))
      throw new Error('GENERATION_DRAFT_KNOWLEDGE_SNAPSHOT_REQUIRED')
    const sourceDraft = await ipc.invokeWithProjectSession(
      projectSession,
      'db:draft-get-latest',
      this.chapterInfo.chapterNumber,
      expectedProjectPath,
    )

    callbacks.log(uiText(
      '拼装章节上下文 (强类型注入中)...',
      'Building chapter context...',
    ))

    const { coreOutline, worldSetting, goldenFinger, protagonistProfile } = novelConfig
    const authoredConfigFacts = [coreOutline, worldSetting, goldenFinger, protagonistProfile]
      .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
    // P1-2a：架构里的「整节远期」设定（§3【隐喻与深层危机】）对正文只作边界、不逐字下发。
    // 否则写第 2 章时请求里已经躺着「终极谜团 / 零号档案 / 终极抉择」（ch2 实机：architecture
    // 6,854 字 = user 消息的 39.9%，是单块最大的材料）。fail-open：找不到该节则逐字返回。
    const architectureSource = await this.readArchitecture(expectedProjectPath, projectSession, authoredConfigFacts)
    // v7：平台节奏画像。空 = 中性（模板里的【节奏推荐（如有…）】整段裁掉），
    // 不给老项目一个它没选过的默认节奏。解析放在这里，`readArchitecture` 只做纯读。
    const rhythmProfile = resolveRhythmProfile(architectureSource.rhythmProfile, writingLanguage)
    const architectureProjection = projectArchitectureForDraft(architectureSource.text, writingLanguage)
    const architecture = architectureProjection.text
    // P0-2：规则摘录取**落库的世界观原文**，不取投影后的 `architecture` —— 投影只保证
    // 「能匹配到远期节标题」时才压第 3 维，标题被覆盖版改写时它 fail-open 逐字放行；
    // 规则抽取必须自己按维度号排除第 3 维（判据 DP），不能把剧透防线挂在别处。
    // 老项目可能只写了「核心世界观设定」而没有架构世界观，那时退回 `worldSetting`。
    const worldBuildingSource = architectureSource.worldBuilding.trim() || (worldSetting ?? '').trim()
    // P1-3′ 可观测性：把这次投影（剥了哪节、省了多少字）登记给 trace，供事后核对。
    if (architectureProjection.projection) notePromptProjection(architectureProjection.projection)
    const projectPrompts = await this.readProjectPrompts(
      expectedProjectPath,
      projectSession,
      writingLanguage,
    )
    // 自由文本按步骤分区（段级标签）：正文链只取「正文」档与未标注段。
    // 两个来源（作者全局写作要求 / 项目级补充指导）是两段独立自由文本 → 标签各自生效，故先投影再合并。
    // 无标签时 `projectScopedText` 逐字返回原文，旧项目行为不变。
    const mergedGuidance = [
      projectScopedText(novelConfig.globalGuidance?.trim() || '', 'draft').text,
      projectScopedText(projectPrompts, 'draft').text,
    ].filter(Boolean).join('\n\n')

    const characterProfilesResult = await this.readCharacterProfiles(
      expectedProjectPath,
      projectSession,
      writingLanguage,
      this.chapterInfo.characters,
    )
    const characterProfiles = characterProfilesResult.text
    if (characterProfilesResult.missingNames.length > 0) {
      // 数据缺口软提示：蓝图点名了角色，但名册里没有对应卡片。不阻断生成，
      // 只把缺口显式告知作者，避免「明明写了却没注入」的静默困惑。
      const missing = characterProfilesResult.missingNames.join('、')
      callbacks.log(uiText(
        `  提示：本章出场角色「${missing}」在角色名册里没有卡片，将不注入其档案。`
          + '如需其设定参与生成，请先为该角色创建角色卡。',
        `  Notice: chapter character(s) "${missing}" have no card in the character roster, so no profile was injected. `
          + 'Create a character card for them if their settings should inform this chapter.',
      ))
    }
    // P1-1：后续计划只作为「禁写边界」下发 —— 压成按章分组的事件要点，不再逐字搬全文。
    // 逐个后续章只给首句要点（上限 80 字），模型因此看不出「这件事长什么样」，只看到「别在本章做」。
    // 若一个后续蓝图都没有（或都无事件），保留兜底文案，块本身恒在（核心合同按名引用了它的标题）。
    let futureBlueprintsStr = promptLanguageText(
      writingLanguage,
      '（无后续蓝图）',
      '(no future chapter blueprints)',
    )
    try {
      const { loadDirectoryBlueprints } = await import('../directory-workflow')
      const allBlueprints = await loadDirectoryBlueprints(expectedProjectPath, projectSession)
      const futureBlueprintsArr = allBlueprints.filter(
        b => b.chapterNumber > this.chapterInfo.chapterNumber && b.chapterNumber <= this.chapterInfo.chapterNumber + 5
      )
      if (futureBlueprintsArr.length > 0) {
        const notice = buildBoundaryNotice(writingLanguage, {
          chapters: futureBlueprintsArr.map(b => ({
            chapterNumber: b.chapterNumber,
            title: b.title,
            keyEvents: b.keyEvents,
          })),
        })
        if (notice.text) futureBlueprintsStr = notice.text
        if (notice.projection) notePromptProjection(notice.projection)
      }
    } catch { /* 忽略 */ }

    const template = await resolvePromptTemplate(templateKey, projectSession, writingLanguage)
    if (!template) throw new Error(uiText(
      `未找到模板: ${templateKey}`,
      `Template not found: ${templateKey}`,
    ))

    // ==========================================
    // Prompt 构建——按「稳定前缀 → 可变后缀」排列
    // 以最大化 LLM 上下文缓存命中率
    // ==========================================
    // 文风与参考作品同样走段级标签投影：两者都只在正文链注入（架构侧没有这两个槽位），
    // 打标签时按「正文」档取舍；不打标签则逐字不变。
    const writingStyle = projectScopedText(novelConfig.writingStyle?.trim() || '', 'draft').text
    // 参考作品与文风同属「表达层」配置：它们只影响怎么写，不影响写什么。
    // 单独成段注入（而非塞进 novel_config JSON），既让模型看清其「仅供借鉴」的边界，
    // 也避免与【不可偏离的作者事实】混为一谈。
    const referenceWorks = projectScopedText(novelConfig.referenceWorks?.trim() || '', 'draft').text
    const promptOnlyConfigKeys = new Set([
      'globalGuidance',
      'writingStyle',
      'referenceWorks',
      'coreOutline',
      'worldSetting',
      'goldenFinger',
      'protagonistProfile',
    ])
    const novelConfigFacts = Object.fromEntries(
      Object.entries(novelConfig).filter(([key]) => !promptOnlyConfigKeys.has(key)),
    )
    const novelConfigFactsJson = JSON.stringify(novelConfigFacts, null, 2)
    let knowledgeReferences: ChapterMaterialReference[] = []
    try {
      callbacks.log(uiText(
        '  检索知识库相关片段...',
        '  Searching the knowledge base for relevant passages...',
      ))
      if (knowledgeQueryHint) {
        callbacks.log(uiText(
          `  追加用户检索关键词：${knowledgeQueryHint}`,
          `  Added author search keywords: ${knowledgeQueryHint}`,
        ))
      }
      const results = defaultMain ? knowledgeSnapshot!.items : unwrapKnowledgeValue(await ipc.invokeWithProjectSession(
        projectSession,
        'kb:search-writing-context',
        searchQuery,
        5,
        expectedProjectPath,
      ))
      if (results.length > 0) {
        knowledgeReferences = results.map((result: { fileName: string; score: number; text: string }, index: number) => ({
          text: result.text,
          rendered: promptLanguageText(
            writingLanguage,
            `[${index + 1}] (${result.fileName}, 相关度 ${(result.score * 100).toFixed(0)}%)\n${result.text}`,
            `[${index + 1}] (${result.fileName}, relevance ${(result.score * 100).toFixed(0)}%)\n${result.text}`,
          ),
          deduplicateAgainstFinalized: true,
        }))
      } else {
        const emptyContext = promptLanguageText(writingLanguage, '（知识库中无相关内容）', '(no relevant knowledge-base context)')
        knowledgeReferences = [{ text: emptyContext, rendered: emptyContext }]
      }
    } catch {
      const unavailableContext = promptLanguageText(writingLanguage, '（知识库检索不可用）', '(knowledge-base search unavailable)')
      knowledgeReferences = [{ text: unavailableContext, rendered: unavailableContext }]
    }
    const chapterLengthContract = chapterLengthContractText(writingLanguage, targetChars)
    // 2026-11-08：末尾再补一条显式任务锚点（章号+标题）。B1 之后的六项顺序不动，只追加在最后。
    const chapterTaskAnchor = chapterTaskAnchorText(
      writingLanguage,
      this.chapterInfo.chapterNumber,
      this.chapterInfo.title?.trim() || '',
    )
    const promptBuilder = new ChapterPromptBuilder(template, writingLanguage)
      // ---- 缓存命中区（跨章稳定，前缀对齐）----
      .withArchitecture(architecture)
      .withGlobalGuidance(mergedGuidance)
      .withWritingStyle(writingStyle)
      .withReferenceWorks(referenceWorks)
      .withNovelConfig(novelConfigFactsJson)
      .withWordNumber(targetChars)
      // v7：平台节奏画像是全书稳定值（与 novelConfig / wordNumber 同级），放在稳定前缀区内。
      // 空串 = 中性，模板里的【节奏推荐（如有…）】整段会被裁掉，老项目行为不变。
      // 注：`composeInitialPrompt` 把逐章变化的材料块拼在模板之前，真实缓存前缀断在那里，
      // 所以这里只是"模板内部稳定"，不是整体缓存优化。
      .withRhythmProfile(rhythmProfile)
      // 章号 / 标题逐章变化 —— 放章节公共区（不进上面的跨章稳定前缀）。
      // 模板正文用它们点名「本次写哪一章」；见 chapterTaskAnchorText。
      .withChapterNumber(this.chapterInfo.chapterNumber)
      .withChapterTitle(this.chapterInfo.title?.trim() || '')
      // ---- 章节公共区（首章与后续章都必须完整注入）----
      // P1 Phase 2：初始请求的 ★额外指导★ 块（build() 追加的 systemSuffix）已承载 user_guidance，
      // 故蓝图 JSON 投影里不再重复携带，避免同一轮内逐字出现 2 次（Phase 0 实测 D6）。
      // 续写 / 压缩请求没有 ★ 块，走 draftAuthorMaterialBlock，那里保留 userGuidance。
      // 结尾钩子改由【本章结尾钩子】块「唯一承载」：它排在 `keyEvents` 之后，埋在 JSON
      // 末尾容易被当作元数据忽略，而它决定结尾的悬念感。从 JSON 投影里摘掉同名键是必须的
      // —— 项目去重不变量要求同一轮内作者字段各只出现一次（见本文件的 split 断言）。
      // 覆盖版模板若不含该块，由 `appendRequiredPromptContext` 兜底追加，仍恰好一次。
      .withChapterInfo(toBlueprintProjection(writerChapterInfo, { dropUserGuidance: true, dropSuspenseHook: true }))
      .withSuspenseHook(this.chapterInfo.suspenseHook?.trim() || '')
      // 这一格**刻意留空**：角色状态并进了作者材料块（`readCharacterProfiles` 的
      // 注释里写了原因 —— 续写轮不带模板变量，只带材料块）。留空也让下面的
      // 「空段裁剪」照常生效：整段【剧情记忆库】在没有 global_summary 时被一起裁掉，
      // 不会留下一个只有标签的空行。
      .withCharacterStates('')
      .withFutureBlueprints('')
      .withFilteredContext('')
      .withUserGuidance(this.chapterInfo.userGuidance?.trim() || promptLanguageText(
        writingLanguage,
        '（无微操指导）',
        '(no author guidance)',
      ))

    let finalizedSources: FinalizedMaterialSource[] = []
    let storyDayAnchorLine = ''
    let activeThreadContext = ''
    // P0-2：前文事实只在第 2 章起才有（第 1 章没有「前文」）。本书规则则每章都要。
    let consultationFacts: PrewriteFact[] = []
    // R6：上一章要点，只给短细纲这一步用（正文那一步仍按既有形态，见 R2/R3）。
    let predecessorNotes = ''
    // P1-1 制度：日序轴上「本章是第几天」没人知道（这一章还没写）。用**最近一个登记了
    // 日序的已定稿章**当作当前位置 —— 它只会比真实日序早，所以逾期只会少报、不会多报。
    let currentStoryDayOffset: number | null = null
    // P1-1：关键物品不受「有没有前文」影响 —— 第 1 章也可能一开场就有一把刀。
    const keyItems = await this.readKeyItems(expectedProjectPath, projectSession)
    if (!isFirstChapter) {
      const finalized = await this.readFinalizedMaterials(
        expectedProjectPath,
        this.chapterInfo.chapterNumber,
        projectSession,
        this.chapterInfo.characters,
      )
      finalizedSources = finalized.sources
      consultationFacts = finalized.consultationFacts
      predecessorNotes = finalized.predecessorNotes
      // 晚于「最近一章」的日序不往回退：这里只取**最近一个非 null 的日序**，
      // 中间有缺日序的章就跳过它（W2 的「缺就说缺」只约束给模型的锚点文案，
      // 周期事件没有「第几天」这个输出，用更早的一天只会少报逾期）。
      currentStoryDayOffset = finalized.storyDayAnchors
        .filter(anchor => anchor.storyDayOffset !== null && anchor.storyDayOffset !== undefined)
        .sort((left, right) => right.chapterNumber - left.chapterNumber)[0]?.storyDayOffset ?? null
      // W2：把「上一章是第几天」作为一条可算术的锚点并进作者资料。
      // 缺日序时它写明「缺失」，不让模型退回按章号推算。
      storyDayAnchorLine = formatStoryDayAnchorLine(finalized.storyDayAnchors, {
        writingLanguage,
        currentChapter: this.chapterInfo.chapterNumber,
      })
      callbacks.log(uiText(
        `  已定位定稿连续性原文（${finalized.locatedFactCandidates} 条候选）`,
        `  Located finalized continuity excerpts (${finalized.locatedFactCandidates} candidates)`,
      ))
      const activeThreads = await this.readActiveNarrativeThreads(
        expectedProjectPath,
        projectSession,
        writingLanguage,
      )
      callbacks.log(uiText(
        `  已加载相关活跃叙事线索（${activeThreads.count} 条）`,
        `  Loaded relevant active narrative threads (${activeThreads.count})`,
      ))
      activeThreadContext = activeThreads.text
      promptBuilder
        // Old summaries, currentState and previous-ending slots stay empty. One
        // source-labelled material package is appended below.
        .withGlobalSummary('')
        .withPreviousEnding('')
        .withShortSummary('')
    }

    // P1-1 制度：判定要用到本章位置，所以放在定稿材料之后（日序锚从那一步来）。
    const cadences = await this.readCadences(expectedProjectPath, projectSession, currentStoryDayOffset)
    // P1-1 信息流：谁知道什么。**期界在这里落**（`learnedChapter > 本章` 一律不取），
    // 所以第 1 章也能安全调用 —— 它只会取到「第 1 章之前就知道」的行，而那通常是空的。
    const knowledgeStates = await this.readKnowledgeStates(expectedProjectPath, projectSession)
    // P1-1 能力：`ahead`（`stage_chapter > 本章`）在这里就滤掉 —— 未来的能力不能进上下文。
    const abilities = await this.readAbilities(expectedProjectPath, projectSession)
    // P1-2 跨卷记忆：`last_chapter < 本章` 里章号最大的那一份交接单（只注上一卷）。
    // 第 1 章必然为 null —— 没有任何卷结束在它之前。
    const volumeHandoff = await this.readVolumeHandoff(expectedProjectPath, projectSession)

    if (defaultMain && earlyRecovery?.selectedDraftIds.length && !earlyRecovery.selectedDrafts)
      throw new Error('GENERATION_DRAFT_SOURCE_CHANGED')
    const explicitlyRequiredDraftIds = new Set(this.selectedCandidateDrafts
      .filter(candidate => candidate.required === true).map(candidate => candidate.draftId))
    const selectedCandidateDrafts = (defaultMain ? prepared?.selectedDrafts ?? earlyRecovery?.selectedDrafts ?? [] : this.selectedCandidateDrafts)
      .filter(candidate => candidate.chapterNumber < this.chapterInfo.chapterNumber)
      .map(candidate => explicitlyRequiredDraftIds.has(candidate.draftId) && candidate.required !== true
        ? { ...candidate, required: true }
        : candidate)
      .sort((left, right) => left.chapterNumber - right.chapterNumber)
    const previousChapterNumber = this.chapterInfo.chapterNumber - 1
    const hasRequiredPreviousCandidate = selectedCandidateDrafts.some(candidate => (
      candidate.chapterNumber === previousChapterNumber && Boolean(candidate.content.trim())
    ))
    const requiredFinalizedSource = finalizedSources.find(source => (
      source.chapterNumber === previousChapterNumber
      && source.sourceStatus !== 'invalid'
      && Boolean(source.content.trim())
    ))
    if (!isFirstChapter && !hasRequiredPreviousCandidate && !requiredFinalizedSource) {
      throw new Error(uiText(
        `无法固定第 ${previousChapterNumber} 章的必需定稿来源，已停止生成。请修复或重新定稿该章后再试。`,
        `The required finalized source for Chapter ${previousChapterNumber} could not be fixed, so generation stopped. Repair or re-finalize that chapter and try again.`,
      ))
    }

    /**
     * P0-1：前章定稿虽然还在，但它的**前提已变**（更早的章被退回或改过）⇒ 不能继续往下写。
     *
     * 与上一条"取不到定稿来源"是两件事：那条是**没有**来源，这条是**有但不可信**。
     * 放在同一处检查，是为了让失败路径只有一条说法；文案不同，处置入口相同。
     */
    if (!isFirstChapter && requiredFinalizedSource) {
      const staleness = await ipc.invokeWithProjectSession(
        projectSession,
        'db:chapter-staleness-list',
        this.chapterInfo.projectPath,
      )
      const previousIsStale = staleness.success === true
        && (staleness.chapters ?? []).some(chapter => (
          chapter.chapterNumber === previousChapterNumber && chapter.state === 'stale'
        ))
      if (previousIsStale) {
        throw new Error(uiText(
          `第 ${previousChapterNumber} 章的前提已变（更早的章被退回或修改过），已停止生成第 ${this.chapterInfo.chapterNumber} 章。`
            + `请先重新定稿第 ${previousChapterNumber} 章、修复其后处理，或确认它无需改动。`,
          `Chapter ${previousChapterNumber}'s facts are stale because an earlier chapter was reverted or edited, so Chapter ${this.chapterInfo.chapterNumber} was not drafted. `
            + `Re-finalize Chapter ${previousChapterNumber}, repair its post-processing, or confirm it needs no change.`,
        ))
      }
    }
    let chapterMaterials: ChapterMaterialAssembly
    try {
      chapterMaterials = await assembleChapterMaterials({
        identity: { projectId: projectSession.projectId, epoch: projectSession.leaseId },
        writingLanguage,
        budgetChars: 8_000,
        authorProjectFacts: storyDayAnchorLine ? [...authoredConfigFacts, storyDayAnchorLine] : authoredConfigFacts,
        characterProfiles,
        futurePlans: futureBlueprintsStr,
        references: [
          ...(activeThreadContext ? [{ text: activeThreadContext, rendered: activeThreadContext }] : []),
          ...knowledgeReferences,
        ],
        finalized: finalizedSources,
        candidates: selectedCandidateDrafts,
        relevanceTerms: [
          this.chapterInfo.title,
          keyEventsText(this.chapterInfo.keyEvents),
          ...this.chapterInfo.characters,
        ],
        // P0-2 写前查阅。规则在第 1 章也要（世界规则不受「有没有前文」影响）。
        prewrite: {
          handoff: volumeHandoff,
          facts: consultationFacts,
          items: keyItems,
          cadences,
          knowledge: knowledgeStates,
          abilities,
          chapterNumber: this.chapterInfo.chapterNumber,
          chapterCharacters: this.chapterInfo.characters,
          rules: extractWorldBuildingRules(worldBuildingSource),
        },
      })
    } catch (error) {
      if (!(error instanceof ChapterMaterialCapacityError)) throw error
      const blocked = error.decision.decision === 'capacity-conflict'
        ? `${error.decision.blockingSourceId}:${error.decision.blockingReason}`
        : error.decision.remainingRequired.join('、')
      callbacks.log(uiText(
        `  必需材料超出上下文容量（${error.decision.decision}）：${blocked}`,
        `  Required material exceeds the context capacity (${error.decision.decision}): ${blocked}`,
      ))
      throw new Error(uiText(
        '本章必需材料（作者资料、角色档案、后续计划、上一章正文）超出上下文容量，已停止生成。请精简这些内容后重试。',
        'The required material for this chapter (author facts, character profiles, future plans, previous chapter prose) exceeds the context capacity, so generation stopped. Trim it and try again.',
      ))
    }
    // 只报条数、不报内容（公开日志不放正文）。作者据此判断这一轮到底注入了没有，
    // 不必每次都去翻 prompt trace。
    if (chapterMaterials.prewrite.factCount > 0 || chapterMaterials.prewrite.ruleCount > 0
      || chapterMaterials.prewrite.itemCount > 0 || chapterMaterials.prewrite.cadenceCount > 0
      || chapterMaterials.prewrite.knowledgeCount > 0 || chapterMaterials.prewrite.abilityCount > 0
      || chapterMaterials.prewrite.handoffCount > 0) {
      callbacks.log(uiText(
        `  已注入写前查阅：前文事实 ${chapterMaterials.prewrite.factCount} 条 / 关键物品 ${chapterMaterials.prewrite.itemCount} 条 / 制度 ${chapterMaterials.prewrite.cadenceCount} 条 / 知情 ${chapterMaterials.prewrite.knowledgeCount} 条 / 能力 ${chapterMaterials.prewrite.abilityCount} 条 / 本书规则 ${chapterMaterials.prewrite.ruleCount} 条 / 上一卷交接 ${chapterMaterials.prewrite.handoffCount} 份`,
        `  Injected pre-writing reference: ${chapterMaterials.prewrite.factCount} facts / ${chapterMaterials.prewrite.itemCount} key items / ${chapterMaterials.prewrite.cadenceCount} cadences / ${chapterMaterials.prewrite.knowledgeCount} knowledge states / ${chapterMaterials.prewrite.abilityCount} abilities / ${chapterMaterials.prewrite.ruleCount} world rules / ${chapterMaterials.prewrite.handoffCount} volume handoff(s)`,
      ))
    }
    const admittedCandidateSourceIds = new Set(chapterMaterials.selection.included
      .map(material => material.ref.sourceId)
      .filter(sourceId => sourceId.startsWith('candidate:')))
    if (selectedCandidateDrafts.length > 0 && admittedCandidateSourceIds.size === 0) {
      throw new Error('GENERATION_DRAFT_REQUIRED_PREDECESSOR_NOT_ADMITTED')
    }
    if (selectedCandidateDrafts.length === 0 && requiredFinalizedSource
      && !chapterMaterials.selection.included.some(material => material.ref.sourceId === `finalized:${requiredFinalizedSource.draftId}`)) {
      throw new Error('GENERATION_DRAFT_REQUIRED_PREDECESSOR_NOT_ADMITTED')
    }
    if (chapterMaterials.omissions.length > 0) {
      callbacks.log(uiText(
        `  可选材料覆盖缺口：${chapterMaterials.omissions.length} 项`,
        `  Optional material coverage gaps: ${chapterMaterials.omissions.length}`,
      ))
    }
    // 仅历史恢复沿用已记录的对账块；新 run 直接使用作者材料与定稿事实。
    const chapterExecutionContract = chapterExecutionContractText(writingLanguage, writerChapterInfo)
    const systemRole = `${promptBuilder.getSystemRole()}\n\n${chapterExecutionContract.rules}`
    // P1 Phase 1：生效模板已渲染 {{chapter_info}}（其 JSON 逐字含作者三字段）时，
    // 不再追加 authorItems 兜底，避免同一份作者原文在同一轮请求里装两遍。
    const templateCoversAuthorFields = templateRendersChapterInfo(template)
    const authorItemsFallback = templateCoversAuthorFields ? '' : chapterExecutionContract.authorItems
    // B1：上一章正文全文从材料区中段挪到末尾 recency 区，紧跟【本章篇幅合同】之前；
    // 材料内容一字不改，续写 / 压缩仍走 `chapterMaterials.text`（整包，含该块）。
    // 依据与改动范围见 docs/design/prompt/chapter-prompt-block-ordering-design.md 第 3 节 B1。
    // 2026-11-08：六项顺序不动，只在末尾（篇幅合同之后）追加显式任务锚点。
    // 2026-12-03（补正 01）：语域块也要进首稿——首稿是最需要定档位的地方，
    // 而它不走 `draftAuthorMaterialBlock`。这里在模板渲染结果上按同一语序插入。
    // 2026-12-05（CARD-1205）：AI 味硬规则块紧跟语域块插同一条缝，**顺序不可交换**。
    const composeInitialPrompt = (reconciliationBlock: string) => [chapterMaterials.textWithoutPredecessor,
      injectAiSlopRulesIntoInitialPrompt(writingLanguage, injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build())),
      reconciliationBlock, authorItemsFallback, chapterMaterials.predecessorBlock,
      chapterLengthContract, chapterTaskAnchor]
      .filter(Boolean)
      .join('\n\n')
    const prompt = composeInitialPrompt('')
    const previousEnding = chapterMaterials.previousEnding
    // P0-1：短细纲只喂该步材料。此前它直接吃 `prompt`（整份初始正文 prompt，实测
    // 16,736 字：全书设定池 5,049 / 参考作品 3,071 / 文风要求 1,492 / 全局写作要求 315 /
    // 篇幅合同 / 黄金第一章法则 / AI 味反制…），而这一步的调用**没有 system 消息** ——
    // 模型看到的唯一输入就是「指令 + 正文写作材料」，材料形态本身在教它写散文
    //（实测输出 1,747 字）。取舍与裁定见 docs/design/prompt/p0-1-short-outline-scoping-design.md §6。
    const outlinePrompt = draftShortOutlinePrompt(writingLanguage, {
      // 本步没有 system 消息，作者本章指导只能靠蓝图 JSON 承载 → 不 drop userGuidance。
      chapterInfo: JSON.stringify(toBlueprintProjection(writerChapterInfo), null, 2),
      // R6（作者 2026-11-04 裁定）：前驱 = 上一章**要点** + 结尾 ≤300 字，不再是全文。
      // 全文会让这一步把上一章事件重新排成本章分段（D12 成对记录：同一蓝图 + 218 字强指导，
      // 9B 4 次全重演）；而「上一章已完成的事」要点就是直接答案。
      // 首章没有前驱 → 两块都空 → 整块省略（正常态，不是错误）。
      predecessor: draftShortOutlinePredecessor(writingLanguage, {
        notes: predecessorNotes,
        // 只截 300：`previousEnding` 本身是 1,000 字（同一个函数，默认值不同），
        // 1,000 那个上限是给开头重演守卫用的，不要顺手改它。
        ending: previousChapterEnding(previousEnding, DRAFT_SHORT_OUTLINE_PREDECESSOR_TAIL_CHARS),
      }),
      executionContract: chapterExecutionContract.rules,
      // 预算只依赖蓝图与本章目标字数：算不出（无 keyEvents）就整块省略，退回要点模式。
      segmentBudget: shortOutlineSegmentBudget(writingLanguage, this.chapterInfo.keyEvents, targetChars),
    })
    const withSkill = (content: string) => injectWritingSkillIntoTask({ purpose: 'chapter-draft', output: 'visible-text',
      messages: [{ role: 'user', content }] }, context, 'drafting').task.messages[0]!.content
    const materialDecision = { ...chapterMaterials.decision, promptHash: await hashAuthorText(withSkill(prompt)),
      ...(!this.resumeHandle ? { shortOutlinePromptHash: await hashAuthorText(withSkill(outlinePrompt)) } : {}) }

    callbacks.log(uiText(
      '调用 AI 生成章节草稿...',
      'Calling AI to generate the chapter draft...',
    ))
    let mainOwned = false
    let alreadySaved = false
    let draftPersisted = false
    let recoverableDraftCandidate = ''
    // D12：首稿命中「开头重演上一章结尾」时，本卡只给一次带原因整章重写的机会（本卡内不再重试）。
    let replayRewriteAttempted = false
    const priorSave = this.resumeHandle
      ? await ipc.invokeWithProjectSession(projectSession, 'generation:read-context', { handle: this.resumeHandle })
      : null
    if (priorSave?.draftSave.kind === 'changed') throw new Error('GENERATION_DRAFT_RECEIPT_INVALID')
    let planning = true
    const workflowStepId = step && typeof step === 'object' && 'id' in step && typeof step.id === 'string'
      ? step.id
      : 'generate-draft'
    try {
      this.assertNotCancelled(context)
      const cancellation = observeWorkflowCancellation(context)
      // 正文生成不经过 `executeWithGenerationRuntime`（它需要专用预算并自建 runtime），
      // 因此在这里手动广播追踪作用域：否则 `build()` 期间的提示词装配会落在作用域外，
      // 提示词追踪既拿不到 runHandle、也定位不到落盘目录。
      // 必须放在本层 try 内，才能与下面的 finally 配对（内层 try 只有 catch）。
      const traceScope: TraceScope = {
        operation: 'chapter-draft',
        chapterNumber: this.chapterInfo.chapterNumber,
        projectSession,
      }
      const disposeTraceScope = pushTraceScope(traceScope)
      let runtime: GenerationRuntime | null = null
      let cleanDraftText: string
      // CARD-1205：扫描在「全文就绪」处算（与落库同一份正文），写盘在落库成功后一次写清。
      // 声明在函数体级：计算在 `if (!alreadySaved)` 块内，写盘在 `draftPersisted = true` 之后，
      // 两段之间要跨作用域保存，声明在块内就拿不到。
      let slopScan: ReturnType<typeof scanAiSlopHits> | undefined
      let acknowledgedPreview = ''
      let replacingPreview = false
      let compositionVersion: DraftVisibleTextVersion = DRAFT_VISIBLE_TEXT_VERSION
      // 对账输出不是正文：对账请求进行期间不把它的快照显示到写作面板。
      const mainCallbacks = { ...callbacks,
        appendText: (text: string) => { if (!planning) callbacks.appendText(text) },
        ...(callbacks.replaceText ? { replaceText: (text: string) => {
          if (!planning) callbacks.replaceText?.(replacingPreview ? text : composeDraftVisibleContinuation(acknowledgedPreview, text, compositionVersion))
        } } : {}),
      }
      try {
        const generationModelId = workflowGenerationModelId(context)
        if (priorSave?.draftSave.kind === 'current') {
          if (priorSave.operation !== 'chapter-draft' || priorSave.chapterNumber !== this.chapterInfo.chapterNumber)
            throw new Error('GENERATION_DRAFT_RECOVERY_SCOPE_INVALID')
          mainOwned = true
          alreadySaved = true
          context.mainGenerationRunHandle = this.resumeHandle
          cleanDraftText = priorSave.draftSave.receipt.content
        } else {
        runtime = await this.dependencies.createRuntime({
          budget: DRAFT_GENERATION_BUDGET,
          ...(generationModelId ? { modelId: generationModelId } : {}),
        }, { context, callbacks: mainCallbacks, selection: {
          operation: 'chapter-draft', chapterNumber: this.chapterInfo.chapterNumber,
          ...(prepared ? { preparationId: prepared.preparationId } : {}),
          ...(this.batchId ? { batchId: this.batchId } : {}),
          promptKeys: [templateKey], skillStages: ['drafting'], output: 'visible-text',
          selectedDraftIds: [...new Set(selectedCandidateDrafts.map(item => item.draftId))],
          selectedFinalizedDraftIds: [...new Set(chapterMaterials.consumedFinalizedSources.map(item => item.draftId))],
          selectedBlueprintChapterNumbers: Array.from({ length: 6 }, (_, index) => this.chapterInfo.chapterNumber + index),
          // S10B 步骤 3：本次准入的脱敏收据随冻结上下文一起进主进程，并被恢复指纹绑定。
          materialDecision,
          authorInputs: [{ id: 'draft:chapter-info', text: JSON.stringify(writerChapterInfo) },
            { id: 'draft:author-config', text: JSON.stringify(novelConfig) },
            { id: 'draft:target-units', text: String(targetChars) }],
          ...(this.resumeHandle ? { resumeHandle: this.resumeHandle } : {}),
        } })
        mainOwned = (runtime as { mainOwned?: boolean }).mainOwned === true
        cleanDraftText = await runtime.execute(async ({ session }) => {
          // runHandle 由 begin 阶段写入 context，必须进入执行体之后才能读到；
          // 写回作用域对象，让落盘时能用它以 `项目/纪元/运行` 做文件名与归并键。
          const openedHandle = context.mainGenerationRunHandle
          traceScope.runHandle = openedHandle
            ? `${openedHandle.projectId}/${openedHandle.epoch}/${openedHandle.runId}`
            : undefined
          let recovery = mainOwned && this.resumeHandle
            ? await ipc.invokeWithProjectSession(projectSession, 'generation:read-context', { handle: context.mainGenerationRunHandle! })
            : null
          if (recovery?.draftSave.kind === 'changed') throw new Error('GENERATION_DRAFT_RECEIPT_INVALID')
          if (this.resumeHandle && !mainOwned) throw new Error('GENERATION_DRAFT_LEGACY_RESUME_REFUSED')
          let reconciliationArtifactIds = new Set([...(recovery?.draftReconciliation?.artifactIds ?? []), ...(recovery?.draftShortOutline?.artifactIds ?? [])])
          const retryOutline = recovery?.draftShortOutline?.retry?.kind === 'available'
          const outlinedOnly = !!recovery?.draftShortOutline?.completedOutput && !recovery.composition
            && recovery.attemptedPurposes.every(purpose => purpose === DRAFT_SHORT_OUTLINE_PURPOSE)
          // 对账已完成而首稿尚未发出（如进程在两者之间中断）：沿用记录的对账结果直接生成首稿。
          const reconciledOnly = !!recovery && !recovery.composition && recovery.draftSave.kind === 'absent' && recovery.attemptedPurposes.length > 0
            && recovery.attemptedPurposes.every(purpose => purpose === DRAFT_RECONCILE_PURPOSE)
          const failedBatchView = recovery && this.batchId && recovery.batchId === this.batchId
            && !recovery.composition && recovery.draftSave.kind === 'absent' && recovery.lastCompositionFinishReason === null
            && recovery.attemptedPurposes.at(-1) === 'chapter-draft'
            ? await ipc.invokeWithProjectSession(projectSession, 'generation:read', this.resumeHandle!) : null
          const lastAttempt = failedBatchView?.budgetDiagnostics?.at(-1)
          const retryFailedBatch = !!failedBatchView && failedBatchView.status === 'running' && !failedBatchView.nonReplayable
            && failedBatchView.handle.runId === this.resumeHandle?.runId && (failedBatchView.ledger?.physicalRequests ?? 0) > 0
            && !failedBatchView.ledger?.blockedCode && lastAttempt?.finishReason === null
            && (lastAttempt.failureCode === 'GENERATION_PROVIDER_FAILED' || lastAttempt.failureCode === 'NETWORK_ERROR')
            && ![...failedBatchView.artifacts, ...(failedBatchView.candidates ?? [])].some(artifact => !reconciliationArtifactIds.has(artifact.artifactId) && artifact.text.trim())
            && !failedBatchView.unsavedTails?.some(tail => tail.text.trim())
          if (recovery && (recovery.operation !== 'chapter-draft'
            || recovery.chapterNumber !== this.chapterInfo.chapterNumber
            || !retryOutline && !retryFailedBatch && !reconciledOnly && !outlinedOnly && (!recovery.composition || !isDraftVisibleTextVersion(recovery.composition.algorithm)
              || !['stop', 'length'].includes(recovery.lastCompositionFinishReason ?? ''))))
            throw new Error('GENERATION_DRAFT_RECOVERY_EVIDENCE_REQUIRED')
          if (recovery?.composition && isDraftVisibleTextVersion(recovery.composition.algorithm))
            compositionVersion = recovery.composition.algorithm
          const expectedInputs = [{ id: 'draft:chapter-info', text: JSON.stringify(writerChapterInfo) },
            { id: 'draft:author-config', text: JSON.stringify(novelConfig) },
            { id: 'draft:target-units', text: String(targetChars) }]
          const recoveredAuthorInputs = recovery?.authorInputs
          if (recoveredAuthorInputs && expectedInputs.some(input => recoveredAuthorInputs.find(item => item.id === input.id)?.text !== input.text))
            throw new Error('GENERATION_DRAFT_RECOVERY_AUTHOR_INPUT_CHANGED')
          const sameIds = (a: readonly number[], b: readonly number[]) => JSON.stringify([...new Set(a)].sort((a, b) => a - b)) === JSON.stringify([...new Set(b)].sort((a, b) => a - b))
          if (recovery && (!sameIds(recovery.selectedDraftIds, selectedCandidateDrafts.map(item => item.draftId))
            || !sameIds(recovery.selectedFinalizedDraftIds, chapterMaterials.consumedFinalizedSources.map(item => item.draftId))
            || !sameIds(recovery.selectedBlueprintChapterNumbers, Array.from({ length: 6 }, (_, index) => this.chapterInfo.chapterNumber + index))))
            throw new Error('GENERATION_DRAFT_RECOVERY_SOURCE_SELECTION_CHANGED')
          let acknowledgedIds: string[] = [...(recovery?.composition?.artifactIds ?? [])]
          acknowledgedPreview = recovery?.composition?.text ?? ''
          const acknowledge = async (outcome: GenerationOutcome, text: string) => {
            if (!mainOwned || !text || !['stop', 'length'].includes(outcome.finishReason)) return
            const handle = context.mainGenerationRunHandle
            const artifact = outcome.receipt.visibleArtifact
            if (!handle || !artifact) throw new Error('GENERATION_COMPOSITION_ARTIFACT_REQUIRED')
            if (reconciliationArtifactIds.has(artifact.artifactId)) throw new Error('GENERATION_COMPOSITION_SOURCE_INVALID')
            const hash = await sha256Hex(text)
            const expectedIds = [...acknowledgedIds, artifact.artifactId]
            const receipt = await ipc.invokeWithProjectSession(projectSession, 'generation:compose-visible',
              handle, expectedIds, hash, compositionVersion)
            if (receipt.text !== text || receipt.textHash !== hash || receipt.algorithm !== compositionVersion
              || JSON.stringify(receipt.artifactIds) !== JSON.stringify(expectedIds))
              throw new Error('GENERATION_COMPOSITION_RECEIPT_MISMATCH')
            acknowledgedIds = [...receipt.artifactIds]
            acknowledgedPreview = receipt.text
          }
          const draftingSession = injectWritingSkillIntoSession(session, context, 'drafting')
          if (context.writingSkills?.drafting) {
            callbacks.log(uiText(
              `本次 drafting 阶段使用已冻结写作 Skill：${context.writingSkills.drafting.name}`,
              `Using the workflow-start-frozen writing skill for drafting: ${context.writingSkills.drafting.name}`,
            ))
          }
          const recordedReconciliation = recovery?.draftReconciliation?.completedOutput
          let shortOutline = recovery?.draftShortOutline?.completedOutput ?? ''
          // 首次生成必须排在重试分支之前：全新运行时 recovery 为 null，重试分支必然被跳过；
          // 首次失败会落成 run 里唯一的 attempt，重试授权随即可用，紧随其后的分支据此自动重试一次。
          // 见 docs/design/prompt/short-outline-first-failure-retry-design.md
          let outlined: GenerationOutcome | undefined
          if (!recovery) {
            callbacks.log(uiText('生成短细纲...', 'Generating a short chapter outline...'))
            outlined = await draftingSession.complete({ purpose: DRAFT_SHORT_OUTLINE_PURPOSE, output: 'visible-text',
              reasoningStage: 'planning', budgetDemand: { kind: 'draft-units', writingLanguage, requestedUnits: 500, segmentable: false },
              messages: [{ role: 'user', content: outlinePrompt }] }, { signal: cancellation.signal })
            logDraftAttempt(callbacks, context, { zhCN: '短细纲', enUS: 'Short outline' }, outlined.receipt)
            if (outlined.status === 'completed' && outlined.finishReason === 'stop' && outlined.content.trim()) {
              shortOutline = outlined.content
            } else if (mainOwned) {
              // 首次失败已落库 ⇒ 重试授权此时可用，重读上下文取得它。
              recovery = await ipc.invokeWithProjectSession(projectSession, 'generation:read-context', { handle: context.mainGenerationRunHandle! })
              if (recovery.draftSave.kind === 'changed') throw new Error('GENERATION_DRAFT_RECEIPT_INVALID')
            }
          }
          if (recovery?.draftShortOutline?.retry?.kind === 'available') {
            this.assertNotCancelled(context)
            callbacks.log(uiText('重新生成短细纲...', 'Retrying the short chapter outline...'))
            const retried = await ipc.invokeWithProjectSession(projectSession, 'generation:retry-draft-short-outline', {
              handle: context.mainGenerationRunHandle!, failedAttemptId: recovery.draftShortOutline.retry.failedAttemptId,
            })
            outlined = retried.outcome
            // 日志无条件记录：重试失败也要留痕（校验保持条件式）。
            logDraftAttempt(callbacks, context, { zhCN: '短细纲', enUS: 'Short outline' }, outlined.receipt)
            if (outlined.status === 'completed' && outlined.finishReason === 'stop' && outlined.content.trim()) {
              recovery = await ipc.invokeWithProjectSession(projectSession, 'generation:read-context', { handle: context.mainGenerationRunHandle! })
              if (recovery.draftSave.kind === 'changed') throw new Error('GENERATION_DRAFT_RECEIPT_INVALID')
              shortOutline = recovery.draftShortOutline?.completedOutput ?? ''
              if (shortOutline !== outlined.content || !outlined.receipt.visibleArtifact
                || !recovery.draftShortOutline?.artifactIds.includes(outlined.receipt.visibleArtifact.artifactId))
                throw draftShortOutlineFailedError()
              reconciliationArtifactIds = new Set([...(recovery.draftReconciliation?.artifactIds ?? []), ...recovery.draftShortOutline.artifactIds])
            }
          }
          // 两条分支的 outcome 在此统一判定：以可读文案说明失败原因，代码以子串保留供既有断言匹配。
          if (outlined && (outlined.status !== 'completed' || outlined.finishReason !== 'stop' || !outlined.content.trim())) {
            const reason = outlined.finishReason === 'length'
              ? uiText('模型输出被截断', 'the model output was truncated')
              : !outlined.content.trim() ? uiText('模型未返回可见内容', 'the model returned no visible content')
                : uiText('模型未正常完成输出', 'the model did not complete the output normally')
            throw Object.assign(new Error(uiText(`短细纲生成失败：${reason}。正文尚未开始。`,
              `The short chapter outline failed: ${reason}. Drafting has not started.`)
              + ` (GENERATION_DRAFT_SHORT_OUTLINE_FAILED; status=${outlined.status}; finishReason=${outlined.finishReason})`),
            { code: CHAPTER_FAILURE_CODES.DRAFT_SHORT_OUTLINE_FAILED })
          }
          if (recovery?.draftShortOutline && !shortOutline) throw draftShortOutlineFailedError()
          // 短细纲退化只丢弃、不阻断：它不落正文库，丢掉等价于退回「无细纲」路径，代价最低。
          // **不跑 meta-leak**：细纲本来就写「本章 / 蓝图 / 分段预算」，且会逐字复制 keyEvents，
          // 跑它必然自相残杀。恢复路径不在此丢弃，否则会破坏下面的 initialDraftTask 身份校验。
          if (!recovery?.draftShortOutline && shortOutline
            && findVisibleTextDegeneracies(shortOutline, {
              classes: ['verbatim-repeat', 'placeholder-leak'],
              writingLanguage,
            }).some(finding => finding.severity === 'blocking')) {
            callbacks.log(uiText(
              '  短细纲出现复读或占位语，已丢弃，本次改用无细纲路径继续',
              '  The short outline repeated itself or leaked placeholder text, so it was discarded; continuing without one',
            ))
            shortOutline = ''
          }
          const reconciliationBlock = [recordedReconciliation ? draftReconciliationBlock(writingLanguage, recordedReconciliation) : '',
            shortOutline ? draftShortOutlineBlock(writingLanguage, shortOutline) : ''].filter(Boolean).join('\n\n')
          // `861ab163`：正常路径的篇幅预算由短细纲承载（短细纲指令要求「段数与字数一律
          // 照抄【分段预算】」），但**没有短细纲时正文请求里一个字数目标都没有** ——
          // 蓝图 `keyEvents` 走 `keyEventsText()`，它只给事件、丢掉 `estimatedUnits`。
          // 这条降级路径（短细纲失败 / 被判复读丢弃 / 恢复句柄里没有它）因此补一张
          // 只带场次序号的篇幅表：不复述事件原文，避免破坏「同一轮内作者字段各只出现一次」。
          const initialPrompt = shortOutline ? `${prompt}\n\n${draftShortOutlineBlock(writingLanguage, shortOutline)}`
            : [composeInitialPrompt(reconciliationBlock),
              keyEventCharTargetsText(this.chapterInfo.keyEvents, targetChars, writingLanguage)]
              .filter(Boolean).join('\n\n')
          const originalDraftTask = recovery?.draftShortOutline?.initialDraftTask
          if (recovery?.draftShortOutline && (recovery.draftShortOutline.promptHash !== await hashAuthorText(withSkill(outlinePrompt))
            || recovery.attemptedPurposes.includes('chapter-draft') && !originalDraftTask
            || originalDraftTask && (originalDraftTask.messages.find(message => message.role === 'user')?.content !== withSkill(initialPrompt)
              || originalDraftTask.messages.find(message => message.role === 'system')?.content !== systemRole)))
            throw new Error('GENERATION_DRAFT_SHORT_OUTLINE_IDENTITY_CHANGED')
          planning = false
          this.assertNotCancelled(context)
          callbacks.setProgress(10)
          const preview = createDraftStreamPreview(
            callbacks.replaceText,
            visibleDraftStreamText,
          )
          let initialVisibleDraft: string
          let initialFinishReason: LLMCompletion['finishReason']
          let initialFailureCode: GenerationAttemptReceipt['failureCode']
          let initialReasoning = true
          if (recovery?.composition) {
            initialVisibleDraft = recovery.composition!.text
            initialFinishReason = recovery.lastCompositionFinishReason as 'stop' | 'length'
            preview.stop()
          } else {
            let initialOutcome: GenerationOutcome
            try {
              initialOutcome = await draftingSession.complete({
                purpose: 'chapter-draft',
                budgetDemand: { kind: 'draft-units', writingLanguage, requestedUnits: targetChars, segmentable: false },
                reasoningStage: 'drafting',
                output: 'visible-text',
                messages: [
                  { role: 'system', content: systemRole },
                  { role: 'user', content: initialPrompt },
                ],
              }, {
                signal: cancellation.signal,
                ...(!mainOwned ? { onChunk: (chunk: string) => {
                  if (context.cancelled) return
                  preview.push(chunk)
                } } : {}),
              })
            } catch (error) {
              recoverableDraftCandidate = preview.snapshot()
              throw error
            } finally {
              preview.stop()
            }
            const initialCompletion = completionFromOutcome(initialOutcome)
            logDraftAttempt(
              callbacks,
              context,
              { zhCN: '初始生成', enUS: 'Initial generation' },
              initialOutcome.receipt,
            )
            callbacks.log(uiText(
              `  初始生成响应结束：finishReason=${initialCompletion.finishReason}`,
              `  Initial generation response ended: finishReason=${initialCompletion.finishReason}`,
            ))
            initialVisibleDraft = sanitizeDraftText(this.stripThinkingTags(initialCompletion.content), compositionVersion)
            initialFinishReason = initialCompletion.finishReason
            initialFailureCode = initialOutcome.receipt.failureCode
            initialReasoning = initialOutcome.receipt.capabilities.reasoning === true
            let adoptedOutcome: GenerationOutcome = initialOutcome
            const initialReuse = measurePreviousChapterReuse(previousEnding, initialVisibleDraft, writingLanguage)
            if (initialReuse.runs > 0) {
              replayRewriteAttempted = true
              callbacks.log(uiText(
                `  开头重演上一章结尾（${initialReuse.runs} 处 / ${initialReuse.units} 字），带原因整章重写一次`,
                `  The opening replays the previous ending (${initialReuse.runs} run(s) / ${initialReuse.units} units); rewriting the chapter once with the reason attached`,
              ))
              try {
                const rewritten = await draftingSession.complete({
                  // 主进程只允许「首稿之外的变体正文请求」走这三个 purpose（main-generation-owner.ts:607）；
                  // 带原因整章重写最贴近 no-progress-recovery：同样是「这一稿不能用，按原因再要一次」。
                  purpose: 'chapter-draft-no-progress-recovery',
                  budgetDemand: { kind: 'draft-units', writingLanguage, requestedUnits: targetChars, segmentable: false },
                  reasoningStage: 'drafting',
                  output: 'visible-text',
                  messages: [
                    { role: 'system', content: systemRole },
                    { role: 'user', content: `${initialPrompt}\n\n${draftReplayCorrectionText(writingLanguage, initialReuse)}` },
                  ],
                }, { signal: cancellation.signal })
                logDraftAttempt(
                  callbacks,
                  context,
                  { zhCN: '带原因重写', enUS: 'Reasoned rewrite' },
                  rewritten.receipt,
                )
                const rewrittenCompletion = completionFromOutcome(rewritten)
                initialVisibleDraft = sanitizeDraftText(this.stripThinkingTags(rewrittenCompletion.content), compositionVersion)
                initialFinishReason = rewrittenCompletion.finishReason
                initialFailureCode = rewritten.receipt.failureCode
                initialReasoning = rewritten.receipt.capabilities.reasoning === true
                adoptedOutcome = rewritten
              } catch {
                // 重写请求本身失败（provider / 网络 / 预算不足）：首稿不能让出去，按原行为往下走。
                callbacks.log(uiText(
                  '  重写请求失败，沿用首稿',
                  '  The rewrite request failed; keeping the initial draft',
                ))
              }
            }
            // `acknowledge` 只认 `generation:compose-visible` 恰好一次：重写与否，都只在这里签收最终采用的那一稿。
            await acknowledge(adoptedOutcome, initialVisibleDraft)
            }
          recoverableDraftCandidate = initialVisibleDraft
          // 退化早失败：占位拒绝语与工序词一旦出现，后续续写不会把它们消除，早阻断省掉续写与压缩预算。
          // 复读不在此处判——首稿通常还没写满，比例失真，交给全文就绪后的最终闸。
          assertNotDegenerateVisibleText(initialVisibleDraft, context.uiLocale ?? 'zh-CN', {
            classes: ['placeholder-leak', 'meta-leak'],
            writingLanguage,
          })
          callbacks.log(uiText(
            `  初始生成可见单位：visibleUnits=${countDraftUnits(initialVisibleDraft)}`,
            `  Initial generation visible units: visibleUnits=${countDraftUnits(initialVisibleDraft)}`,
          ))
          callbacks.replaceText?.(initialVisibleDraft)
          callbacks.setProgress(90)
          this.assertNotCancelled(context)
          // 规则块只渲染一次：续写轮不带 ★ user_guidance（蓝图 JSON 已承载该字段）。
          const stepRules = promptBuilder.buildStepRules({ omitVariables: ['user_guidance'] })
          const completedDraft = await this.extendDraftIfNeeded({
            session: draftingSession,
            compositionVersion,
            mainOwned,
            acknowledge,
            signal: cancellation.signal,
            initialDraft: initialVisibleDraft,
            initialFinishReason,
            initialFailureCode,
            initialRounds: recovery?.attemptedPurposes.filter(purpose => purpose === 'chapter-draft-continuation' || purpose === 'chapter-draft-no-progress-recovery').length,
            noProgressRecoveryUsed: recovery?.attemptedPurposes.includes('chapter-draft-no-progress-recovery'),
            targetChars,
            callbacks,
            context,
            systemRole,
            chapterInfo: writerChapterInfo,
            globalGuidance: mergedGuidance,
            writingStyle,
            novelConfigFacts: novelConfigFactsJson,
            chapterMaterials: chapterMaterials.text,
            reconciliation: reconciliationBlock,
            stepRules,
            writingLanguage,
            reasoning: initialReasoning,
            // 续写的【本章蓝图】JSON 已含作者三字段；仅模板未渲染 chapter_info 时才需兜底。
            includeAuthorItemsFallback: !templateCoversAuthorFields,
            onRecoverableCandidate: candidate => { recoverableDraftCandidate = candidate },
          })
          recoverableDraftCandidate = completedDraft.text
          replacingPreview = true
          const lengthCheckedDraft = await this.condenseDraftIfNeeded({
            session: draftingSession,
            compositionVersion,
            acknowledge,
            signal: cancellation.signal,
            candidate: completedDraft,
            alreadyAttempted: recovery?.attemptedPurposes.includes(DRAFT_CONDENSE_PURPOSE) === true,
            targetChars,
            callbacks,
            context,
            systemRole,
            chapterInfo: writerChapterInfo,
            globalGuidance: mergedGuidance,
            writingStyle,
            novelConfigFacts: novelConfigFactsJson,
            chapterMaterials: chapterMaterials.text,
            reconciliation: reconciliationBlock,
            writingLanguage,
            // 压缩同理：本块蓝图 JSON 已含作者三字段，仅模板未渲染时才兜底。
            includeAuthorItemsFallback: !templateCoversAuthorFields,
          })
          recoverableDraftCandidate = lengthCheckedDraft
          return lengthCheckedDraft
        })
        }
      } catch (error) {
        if (context.cancelled) throw new Error(uiText('工作流已取消', 'Workflow was cancelled.'))
        throw error
      } finally {
        // 落盘收尾必须排在退出作用域之前：此刻真实请求的 messages 与模型输出都已就绪，
        // 且作用域仍在栈顶，落盘器能读到 runHandle。追踪是旁路，失败不影响生成结果。
        await runTraceScopeTeardown()
        disposeTraceScope()
        cancellation.dispose()
        if (runtime) {
          try { await runtime.close() } catch { /* execute close failure already fails before persistence */ }
        }
      }
      this.assertNotCancelled(context)
      if (!alreadySaved) {
        const units = countDraftUnits(cleanDraftText)
        const range = draftTargetUnitRange(targetChars)
        if (units < range.minimum) throw draftTooShortError(context, units, targetChars)
      }
      // 退化与照搬都放到「全文就绪」这一处判：中间轮次的结果会被续写 / 压缩替换，
      // 只有这里判才覆盖得到「各轮各自通过、合并后出现跨轮复读」的漏网。
      if (!alreadySaved) {
        assertNotDegenerateVisibleText(cleanDraftText, context.uiLocale ?? 'zh-CN', { writingLanguage })
        const blueprintCopy = analyzeBlueprintVerbatimCopy(cleanDraftText, writerChapterInfo.keyEvents, { writingLanguage })
        if (blueprintCopy.severity === 'blocking') {
          throw Object.assign(new Error(uiText(
            `正文与本章必需事件连续重合 ${blueprintCopy.runs.length} 处、共 ${blueprintCopy.coveredUnits} 字（${Math.round(blueprintCopy.ratio * 100)}%），已构成照搬细纲，结果未保存。请重新生成：把事件写成场景，不要复用必需事件的原句。`,
            `The draft repeats ${blueprintCopy.runs.length} run(s) of the chapter's required events verbatim (${blueprintCopy.coveredUnits} units, ${Math.round(blueprintCopy.ratio * 100)}%), so it was not saved. Regenerate it and dramatize the events instead of reusing their wording.`,
          )), { code: CHAPTER_FAILURE_CODES.DRAFT_BLUEPRINT_COPY })
        }
        if (blueprintCopy.severity === 'advisory') {
          callbacks.log(uiText(
            `  与本章必需事件连续重合 ${blueprintCopy.runs.length} 处，共 ${blueprintCopy.coveredUnits} 字（${Math.round(blueprintCopy.ratio * 100)}%）`,
            `  Verbatim overlap with the chapter's required events: ${blueprintCopy.runs.length} run(s), ${blueprintCopy.coveredUnits} units (${Math.round(blueprintCopy.ratio * 100)}%)`,
          ))
        }
        // CARD-1207-PARA-DIALOGUE：开篇整段无对白只记日志（advisory），不拦生成。
        const dialogueAdvisory = dialogueFreeParagraphAdvisory(writerChapterInfo.chapterNumber, cleanDraftText)
        if (dialogueAdvisory) {
          callbacks.log(uiText(
            `第 ${writerChapterInfo.chapterNumber} 章：整段无对白的段落 ${dialogueAdvisory.withoutDialogue}/${dialogueAdvisory.total}（${dialogueAdvisory.percent}%），参考：开篇建议每段至少一句对白`,
            `Chapter ${writerChapterInfo.chapterNumber}: ${dialogueAdvisory.withoutDialogue}/${dialogueAdvisory.total} paragraphs (${dialogueAdvisory.percent}%) carry no dialogue; reference: opening chapters read better with at least one line per paragraph.`,
          ))
        }
        // CARD-1207-OPENING-CAST：开篇出场人物数只对第 1 章记一条日志（advisory），不拦生成。
        // 名单与缺口都来自上面那次 `readCharacterProfiles`，本段 0 次新增 DB 读。
        const castAdvisory = openingCastAdvisory(
          writerChapterInfo.chapterNumber,
          characterProfilesResult.names,
          cleanDraftText,
          characterProfilesResult.missingNames.length > 0,
        )
        if (castAdvisory) {
          const cast = castAdvisory.names.join('、')
          callbacks.log(uiText(
            `第 ${writerChapterInfo.chapterNumber} 章：开篇出场人物 ${castAdvisory.count} 人（${cast}），参考：开篇同场建议不超过 ${OPENING_CAST_ADVISORY_THRESHOLD - 1} 人`,
            `Chapter ${writerChapterInfo.chapterNumber}: ${castAdvisory.count} characters appear in the opening (${castAdvisory.names.join(', ')}); reference: keep the opening scene to ${OPENING_CAST_ADVISORY_THRESHOLD - 1} or fewer.`,
          ))
        }
      }
      if (!alreadySaved && hasSubstantialPreviousChapterReuse(previousEnding, cleanDraftText, writingLanguage)) {
        const replayMeasurement = measurePreviousChapterReuse(previousEnding, cleanDraftText, writingLanguage)
        const replayRewriteNote = replayRewriteAttempted
          ? `已自动重写一次仍未通过（${replayMeasurement.runs} 处 / ${replayMeasurement.units} 字）。`
          : ''
        const replayRewriteNoteEn = replayRewriteAttempted
          ? ` An automatic rewrite was already attempted once and did not pass (${replayMeasurement.runs} run(s) / ${replayMeasurement.units} units).`
          : ''
        throw Object.assign(new Error(uiText(
          `新章节开头与上一章结尾存在大段重演，结果未保存。${replayRewriteNote}请重新生成，并让本章从上一章已完成事件之后继续。`,
          `The new chapter substantially replays the previous ending, so it was not saved.${replayRewriteNoteEn} Regenerate it and continue after the events already completed in the previous chapter.`,
        )), { code: CHAPTER_FAILURE_CODES.DRAFT_PREVIOUS_ENDING_REPLAY })
      }

      // P17-2 形态读数：**测量仪，不是裁判**（`docs/design/product/prose-shape-measurement-design.md`）。
      // 位置与上面两处退化闸同址：中间轮次的结果会被续写 / 压缩替换，只有这里的
      // `cleanDraftText` 才是最终落库的那一版。
      // **只写日志，不抛错、不落库、不进审稿报告**——平台是可换的属性，
      // 一旦落成 findings，作者把番茄改成起点后旧结论全部失效（评估稿 §7.2 定则三）。
      // 入参取 `architectureSource.rhythmProfile` **原值**，不是上面 `rhythmProfile` 变量：
      // 那个是 `resolveRhythmProfile` 解析出的**整段模板译文**，不是 id。
      // 空值 / 自定义文本由 `measureProseShape` 自己返回 `null` 并静默跳过——
      // 老项目没选过平台档位是常态，每章打一行「跳过」纯属噪音。
      if (!alreadySaved) {
        const proseShape = measureProseShape(cleanDraftText, architectureSource.rhythmProfile)
        if (proseShape) {
          const { metrics, violations } = proseShape
          const dialoguePercent = (metrics.dialogueRatio * 100).toFixed(1)
          callbacks.log(uiText(
            `  正文形态（单章样本）：段数=${metrics.paragraphCount} 对白段=${metrics.dialogueParagraphCount} `
              + `段长P50=${metrics.narrativeParagraphUnitsP50} 最长段=${metrics.paragraphUnitsMax} `
              + `句长均值=${metrics.narrativeSentenceUnitsMean} 对话占比=${dialoguePercent}% 命中=${violations.length}`,
            `  Prose shape (single-chapter sample): paragraphs=${metrics.paragraphCount} `
              + `dialogueParagraphs=${metrics.dialogueParagraphCount} `
              + `paragraphUnitsP50=${metrics.narrativeParagraphUnitsP50} longestParagraph=${metrics.paragraphUnitsMax} `
              + `sentenceUnitsMean=${metrics.narrativeSentenceUnitsMean} dialogueRatio=${dialoguePercent}% `
              + `violations=${violations.length}`,
          ))
          const proseShapeLocale = context.uiLocale ?? 'zh-CN'
          for (const violation of violations.slice(0, PROSE_SHAPE_LOG_LIMIT)) {
            callbacks.log(uiText(
              `    [形态] ${describeProseShapeViolation(violation, proseShapeLocale)}`,
              `    [shape] ${describeProseShapeViolation(violation, proseShapeLocale)}`,
            ))
          }
          if (violations.length > PROSE_SHAPE_LOG_LIMIT) {
            callbacks.log(uiText(
              `    [形态] 另有 ${violations.length - PROSE_SHAPE_LOG_LIMIT} 条未列出`,
              `    [shape] ${violations.length - PROSE_SHAPE_LOG_LIMIT} more not listed`,
            ))
          }
        }
        // CARD-1205 AI 味扫描：只算不写（落库成功后由下面 `draftPersisted` 之后一次写盘）。
        // 位置与上面两处退化闸、形态读数同址：只有这里的 `cleanDraftText` 才是最终落库那一版。
        slopScan = scanAiSlopHits(cleanDraftText)
      }

      // 落于数据库
      if (!sameProjectSessionContext(
        projectSession,
        projectSessionContextFromProject(useProjectStore.getState().currentProject),
      )) {
        throw new Error(uiText(
          '当前项目已切换，已拒绝保存章节草稿',
          'The project changed, so saving the chapter draft was refused.',
        ))
      }
      this.assertNotCancelled(context)
      if (mainOwned && !alreadySaved
        && JSON.stringify(useProjectStore.getState().currentProject?.novelConfig) !== JSON.stringify(novelConfig))
        // D13 §5.2：身份挪进 `code` 字段（消息保留原码名，既有测试 :833 断言消息包含该串，本卡不得改既有断言）。
        throw Object.assign(new Error('GENERATION_DRAFT_AUTHOR_CONFIG_CHANGED'), { code: CHAPTER_FAILURE_CODES.DRAFT_AUTHOR_CONFIG_CHANGED })
      const createResult = mainOwned ? await (async () => {
        const handle = context.mainGenerationRunHandle
        if (!handle) throw new Error('GENERATION_COMPOSITION_HANDLE_REQUIRED')
        const saved = await ipc.invokeWithProjectSession(projectSession, 'generation:commit-draft', {
          handle, chapterNumber: this.chapterInfo.chapterNumber, source: 'write',
          ...(this.batchId ? { batchId: this.batchId } : {}),
          expectedCompositionHash: await sha256Hex(cleanDraftText),
        })
        if (saved.content !== cleanDraftText || saved.contentHash !== await sha256Hex(cleanDraftText))
          throw new Error('GENERATION_DRAFT_COMMIT_RECEIPT_MISMATCH')
        return saved
      })() : await (async () => {
        const nextVersion: number = await ipc.invokeWithProjectSession(
          projectSession,
          'db:draft-next-version',
          this.chapterInfo.chapterNumber,
          expectedProjectPath,
        )
        this.assertNotCancelled(context)
        const finalizedDependencies: DraftSourceDependency[] = await Promise.all(
          chapterMaterials.consumedFinalizedSources.map(async source => source.sourceIdentity?.kind === 'finalized'
            ? {
                kind: 'finalized' as const,
                draftId: source.draftId,
                chapterNumber: source.chapterNumber,
                finalizationId: source.sourceIdentity.finalizationId,
                contentHash: source.sourceIdentity.contentHash,
              }
            : {
                kind: 'legacy-finalized' as const,
                draftId: source.draftId,
                chapterNumber: source.chapterNumber,
                contentHash: await sha256Hex(source.content),
              }),
        )
        const finalizedDraftIds = new Set(finalizedDependencies.map(dependency => dependency.draftId))
        const candidateDependencies: DraftSourceDependency[] = await Promise.all(
          selectedCandidateDrafts
            .filter(candidate => admittedCandidateSourceIds.has(`candidate:${candidate.draftId}`)
              && !finalizedDraftIds.has(candidate.draftId))
            .map(async candidate => ({
              draftId: candidate.draftId,
              contentHash: await sha256Hex(candidate.content),
            })),
        )
        const saved = await ipc.invokeWithProjectSession(projectSession, 'db:draft-create', {
          chapterNumber: this.chapterInfo.chapterNumber,
          version: nextVersion,
          source: 'write',
          content: cleanDraftText,
          wordCount: countDraftUnits(cleanDraftText),
          sourceDependencies: [...candidateDependencies, ...finalizedDependencies],
        }, expectedProjectPath)
          return { ...saved, version: nextVersion }
      })()
      const nextVersion = createResult.version
      if (!createResult.success || !createResult.id) {
        throw new Error(('error' in createResult ? String(createResult.error) : '') || uiText('章节草稿保存失败', 'Failed to save the chapter draft.'))
      }
      this.assertNotCancelled(context)
      draftPersisted = true
      // CARD-1205 · AI 味扫描日志：落库成功后**一次写清**（`draftId` / `draftVersion` 已就位，不回填）。
      // 旁路中的旁路：写盘失败只记一行，不改返回值、不重试、不落 recovery 候选。
      // 空命中不发起 IPC —— 没命中的章不该在磁盘上留空文件，也不该多一次跨进程调用。
      if (slopScan && slopScan.length > 0) {
        try {
          const selected = selectAiSlopLogEntries(slopScan, { chapterNumber: this.chapterInfo.chapterNumber })
          const base = {
            ts: new Date().toISOString(),
            runId: context.runId,
            batchId: this.batchId ?? null,
            chapter: this.chapterInfo.chapterNumber,
            draftId: createResult.id,
            draftVersion: nextVersion,
            source: 'write' as const,
            modelId: workflowGenerationModelId(context) ?? 'unknown',
            platform: aiSlopPlatformOf(architectureSource.rhythmProfile),
          }
          const receipt = await ipc.invokeWithProjectSession(projectSession, 'generation:record-slop-scan', {
            entries: toAiSlopLogEntries(selected.entries, base),
            high: toAiSlopLogEntries(selected.high, base),
          })
          if (!receipt?.success) throw new Error('AI_SLOP_SCAN_LOG_NOT_WRITTEN')
        } catch {
          callbacks.log(uiText(
            'AI 味扫描日志写入失败（本次命中未保存）',
            'AI-slop scan log write failed (this run\'s hits were not saved).',
          ))
        }
      }
      // SLOP-SUMMARY：每章一行摘要，**0 命中照写**——否则磁盘上「跑过且 0 命中」与「闸门没跑」
      // 长得一样（实机 1206 第 1 章的观测缺口）。与上面逐条日志是两个 IPC，不合并；
      // 同址（主进程 `recordAiSlopSummary` 复用 `resolveAiSlopLogDirectory`）、同旁路语义：
      // 写盘失败只记一行，不改返回值、不重试、不落 recovery 候选。
      // `slopScan` 未定义只发生在「续跑已有草稿」（`alreadySaved`，本进程没算过命中），那种情况
      // 上一轮已经写过摘要，这里不重复写。
      if (slopScan) {
        try {
          const summarySelection = selectAiSlopLogEntries(slopScan, { chapterNumber: this.chapterInfo.chapterNumber })
          const receipt = await ipc.invokeWithProjectSession(projectSession, 'generation:record-slop-summary', {
            ts: new Date().toISOString(),
            chapter: this.chapterInfo.chapterNumber,
            draftId: createResult.id,
            draftVersion: nextVersion,
            runId: context.runId,
            batchId: this.batchId ?? null,
            wordCount: countDraftUnits(cleanDraftText),
            hitsTotal: slopScan.length,
            hitsHigh: slopScan.filter(hit => hit.risk === 'high').length,
            hitsMid: slopScan.filter(hit => hit.risk === 'mid').length,
            suppressedMidFamilies: summarySelection.suppressedMidGroups,
            modelId: workflowGenerationModelId(context) ?? 'unknown',
            platform: aiSlopPlatformOf(architectureSource.rhythmProfile),
          })
          if (!receipt?.success) throw new Error('AI_SLOP_SUMMARY_LOG_NOT_WRITTEN')
        } catch {
          callbacks.log(uiText(
            'AI 味扫描摘要写入失败（本章摘要未保存）',
            'AI-slop scan summary write failed (this chapter\'s summary was not saved).',
          ))
        }
      }
      // 判的是「正文末段是否把注入的钩子整句搬走」——只写步骤日志，不改稿、不阻断。
      try {
        // 专名表取本章蓝图 characters（就是注入 prompt 的那份）；取不到就关掉蹭线提示。
        const properNouns = Array.isArray(this.chapterInfo.characters)
          ? this.chapterInfo.characters.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          : []
        const hookFindings = auditDraftHook({
          hookText: this.chapterInfo.suspenseHook?.trim() || '',
          draft: cleanDraftText,
          nameGraze: properNouns.length > 0
            ? { properNouns, enabled: NAME_GRAZE_HINT_DEFAULT_ENABLED }
            : { properNouns: [], enabled: false },
        })
        const hookReport = summarizeDraftCopyFindings(hookFindings, uiText)
        if (hookReport) callbacks.log(hookReport)
      } catch {
        callbacks.log(uiText(
          '钩子照抄体检跳过（内部错误）。草稿已保存。',
          'Hook copy check was skipped due to an internal error. The draft was saved.',
        ))
      }
      return this.publishSavedDraft({ context, callbacks, projectSession, expectedProjectPath,
        cleanDraftText, id: createResult.id, nextVersion, mergedGuidance, targetChars })
    } catch (error) {
      // D13 §5.4 A 路：跨 IPC 的失败（如组装层 GENERATION_COMPOSITION_NO_PROGRESS）到渲染层只剩
      // message 里那一串，Electron 会把 `code` 属性丢掉。判出的**受控码**（chapter-failure 词表内）
      // 挂回抛出的对象，上层与恢复候选才能按码分流（判据 2），不必各自再解析一次 message。
      // 只给词表内的码赋值：词表外的失败（含 provider 回传的不受信文本）保持不带 `code`，
      // 既有不变量「不把不受信失败文本变成展示码」照旧成立（QA 判据 5 打回点）。
      const failureCode = recoveryFailureCode(error, context.cancelled)
      if (error && typeof error === 'object' && typeof (error as { code?: unknown }).code !== 'string'
        && isChapterFailureCode(failureCode)) {
        Object.assign(error, { code: failureCode })
      }
      // D13 裁定 2=A（§7.1：让生产也留候选，2026-11-06 作者裁定 A 后落地）：
      // 候选落库不再以 `!mainOwned` 为前提——生产里 mainOwned 恒为真，原条件让这条
      // 分支在生产不可达。只放开本条件；落库形态沿用 db:recovery-candidate-record，
      // 不改汇编码、不加超时/心跳/run 终态兜底（§5.6 / §6 划界照旧）。
      if (!draftPersisted && recoverableDraftCandidate) {
        callbacks.replaceText?.(recoverableDraftCandidate)
        const failureReason = error instanceof Error ? error.message : String(error)
        try {
          const result = await ipc.invokeWithProjectSession(
            projectSession,
            'db:recovery-candidate-record',
            {
              runId: context.runId,
              stepId: workflowStepId,
              chapterNumber: this.chapterInfo.chapterNumber,
              chapterTitle: this.chapterInfo.title,
              source: recoveryChapterSource(this.chapterInfo),
              sourceDraft: sourceDraft ? { id: sourceDraft.id, version: sourceDraft.version } : null,
              visibleText: recoverableDraftCandidate,
              failureCode,
              failureReason,
            },
            expectedProjectPath,
          )
          if (!result.success || !result.candidate) {
            throw new Error(result.error || uiText('未知存储错误', 'Unknown storage error.'))
          }
          callbacks.log(uiText(
            '生成未能安全完成；已收到的可见正文已保存为项目恢复候选，未进入草稿库。',
            'Generation could not complete safely. The visible prose was saved as a project recovery candidate and was not added to the draft library.',
          ))
        } catch (persistenceError) {
          const persistenceReason = persistenceError instanceof Error
            ? persistenceError.message
            : String(persistenceError)
          callbacks.log(uiText(
            `恢复候选保存失败；可见正文仍保留在当前步骤中：${persistenceReason}`,
            `Saving the recovery candidate failed. The visible prose remains in the current step: ${persistenceReason}`,
          ))
          throw new Error(uiText(
            `${failureReason}；恢复候选保存失败：${persistenceReason}`,
            `${failureReason}; saving the recovery candidate failed: ${persistenceReason}`,
          ))
        }
      } else if (!mainOwned && !draftPersisted) {
        callbacks.replaceText?.('')
      }
      throw error
    }
  }

  private async publishSavedDraft({ context, callbacks, projectSession, expectedProjectPath,
    cleanDraftText, id, nextVersion, mergedGuidance, targetChars }: {
    context: CommandExecuteParams['context']; callbacks: CommandExecuteParams['callbacks']
    projectSession: ProjectSessionContext; expectedProjectPath: string
    cleanDraftText: string; id: number; nextVersion: number; mergedGuidance: string; targetChars: number
  }): Promise<string> {
    const uiText = (zh: string, en: string) => workflowUiText(context, zh, en)
    callbacks.replaceText?.(cleanDraftText)

    const pseudoPath = formatResourceUri({ kind: 'draft', id })

    context.data.draft = cleanDraftText
    context.data.draftContent = cleanDraftText
    context.data.draftPath = pseudoPath
    context.data.draftId = id
    context.data.draftVersion = nextVersion
    context.data.chapterNumber = this.chapterInfo.chapterNumber
    context.data.chapterInfo = this.chapterInfo
    context.data.mergedGuidance = mergedGuidance
    context.data.shortSummary = ''

    await useProjectStore.getState().refreshFileTree(expectedProjectPath, undefined, projectSession)
    try {
      const { useDraftStore } = await import('../../../stores/draft-store')
      await useDraftStore.getState().loadAllDrafts(expectedProjectPath, projectSession)
    } catch { /* 忽略 */ }

    try {
      if (!sameProjectSessionContext(
        projectSession,
        projectSessionContextFromProject(useProjectStore.getState().currentProject),
      )) throw new Error(uiText(
        '当前项目已切换，已拒绝打开旧草稿',
        'The project changed, so opening the old draft was refused.',
      ))
      const { useEditorStore } = await import('../../../stores/editor-store')
      useEditorStore.getState().openFile({
        id: pseudoPath,
        name: uiText(
        `第${this.chapterInfo.chapterNumber}章 ${this.chapterInfo.title} v${nextVersion}`,
        `Chapter ${this.chapterInfo.chapterNumber} ${this.chapterInfo.title} v${nextVersion}`,
        ),
        type: 'chapter',
        filePath: pseudoPath,
        content: cleanDraftText,
        savedContent: cleanDraftText,
        projectKey: expectedProjectPath,
      })
    } catch { /* 忽略 */ }

    callbacks.log(uiText(
      `草稿已自动入库保存为版本 v${nextVersion}（${countDraftUnits(cleanDraftText)} 字）`,
      `Draft saved automatically as version v${nextVersion} (${countDraftUnits(cleanDraftText)} units)`,
    ))
    const units = countDraftUnits(cleanDraftText), { maximum } = draftTargetUnitRange(targetChars)
    if (units > maximum) callbacks.log(uiText(
      `第${this.chapterInfo.chapterNumber}章字数超过约定`,
      `Chapter ${this.chapterInfo.chapterNumber} exceeds the agreed length.`,
    ))
    return cleanDraftText
  }

  private shouldAutoContinue(
    currentText: string,
    targetChars: number,
    rounds: number,
    finishReason: LLMCompletion['finishReason'],
  ): boolean {
    if (rounds >= MAX_AUTO_CONTINUE_ROUNDS) return false
    const currentChars = countDraftUnits(currentText)
    if (currentChars > draftTargetUnitRange(targetChars).maximum) return false
    if (finishReason === 'stop') {
      // 与退回断言（本章 :1338、:1788）不同：这里判的是「写得够不够」，不是「能不能落库」。
      // 用 minimum 会把「贴着退回线收手」当成合格，篇幅合同的 2125 一半从此永不生效。
      return currentChars < draftAimLowUnits(targetChars)
    }
    return finishReason === 'length'
  }

  private async extendDraftIfNeeded(params: {
    session: GenerationSession
    compositionVersion: DraftVisibleTextVersion
    mainOwned?: boolean
    acknowledge?: (outcome: GenerationOutcome, text: string) => Promise<void>
    signal: AbortSignal
    initialDraft: string
    initialRounds?: number
    noProgressRecoveryUsed?: boolean
    initialFinishReason: LLMCompletion['finishReason']
    initialFailureCode?: GenerationAttemptReceipt['failureCode']
    targetChars: number
    callbacks: CommandExecuteParams['callbacks']
    context: CommandExecuteParams['context']
    systemRole: string
    chapterInfo: WriterChapterInfo
    globalGuidance: string
    writingStyle: string
    novelConfigFacts: string
    chapterMaterials: string
    reconciliation?: string
    /**
     * 本步生成规则（buildStepRules 产物）。续写轮必须携带，否则写在模板正文 /
     * taskGuidance / systemSuffix 里的风格与质量约束在"首稿失败 → 续写重写"路径上丢失（P8 D6）。
     */
    stepRules: string
    writingLanguage: WritingLanguage
    reasoning: boolean
    /** P1 Phase 1：本轮是否需要追加 authorItems 兜底（见 draftAuthorMaterialBlock）。 */
    includeAuthorItemsFallback?: boolean
    onRecoverableCandidate(candidate: string): void
  }): Promise<DraftCandidate> {
    const uiText = (zhCNText: string, enUSText: string) => workflowUiText(
      params.context,
      zhCNText,
      enUSText,
    )
    let draft = params.initialDraft
    let rounds = params.initialRounds ?? 0
    let lastFinishReason = params.initialFinishReason
    let lastFailureCode = params.initialFailureCode
    let noProgressRecoveryUsed = params.noProgressRecoveryUsed ?? false
    let recoveryPending = false

    if (
      params.reasoning
      && lastFinishReason === 'length'
      && countDraftUnits(draft) < 100
    ) {
      throw new Error(
        uiText(
          '模型的输出预算主要消耗在推理阶段，尚未产生足够正文。无法安全续接隐藏推理过程；' +
            '请关闭模型思考模式、提高最大输出 Tokens，或改用更适合正文创作的非推理模型。',
          'The model spent most of its output budget on reasoning and did not produce enough prose. Hidden reasoning cannot be continued safely. ' +
            'Disable reasoning mode, increase the maximum output tokens, or use a non-reasoning model better suited to drafting.',
        ),
      )
    }

    while (this.shouldAutoContinue(draft, params.targetChars, rounds, lastFinishReason)) {
      if (params.context.cancelled) break
      rounds += 1
      const currentChars = countDraftUnits(draft)
      params.callbacks.log(uiText(
        `  自动续写第 ${rounds} 段：当前约 ${currentChars}/${params.targetChars} 字`,
        `  Auto-continuation ${rounds}: currently about ${currentChars}/${params.targetChars} units`,
      ))

      // 续写额度：未到目标时补足剩余篇幅；已到目标（长度截断）时只允许补完断句并收束。两者都不得越过门禁上限。
      const range = draftTargetUnitRange(params.targetChars)
      const remaining = Math.max(0, params.targetChars - currentChars)
      const ceiling = Math.max(0, range.maximum - currentChars)
      const allowance = remaining > 0 ? Math.min(remaining, ceiling) : Math.min(150, ceiling)
      const visibleDraft = sanitizeDraftText(draft, params.compositionVersion)
      const recoveryInstruction = recoveryPending
        ? promptLanguageText(
            params.writingLanguage,
            '上一轮续写没有增加足够的新正文（达到输出上限，或在复读已经写过的内容），已被全部丢弃。\n'
              + '这是本次任务唯一一次无进展恢复机会：请直接推进下一事件、动作或对话，禁止复述已写末尾。\n\n',
            'The previous continuation did not add enough new prose (it hit the output limit, or it repeated text already written), so it was discarded in full.\n'
              + 'This is the only no-progress recovery attempt: advance directly to the next event, action, or line of dialogue without repeating the existing ending.\n\n',
          )
        : ''
      // 差额指令：续写轮是整条链上唯一能拿到准确字数的地方，把「还差多少」直接给模型，
      // 比让它自己数汉字可靠。差额必须靠「推进未落地事件」补，否则会写成注水尾。
      //
      // 只给**一个**目标数：到本章目标还差多少（remaining）。
      // 历史坑：这里曾同时给「距合格线还差 348 字」与「补足约 723 字」两个数，
      // 模型会取大的那个并自己猜该服从谁 —— 同一段里只能有一个目标。
      const deficitInstruction = remaining > 0
        ? promptLanguageText(
            params.writingLanguage,
            `- 本章已写约 ${currentChars} 字，目标 ${params.targetChars} 字，还差 ${remaining} 字。请把差额写满：推进本章蓝图内尚未落地的事件、动作或对话，不要用总结句、心理旁白或景物堆砌凑数。\n`,
            `- About ${currentChars} units are written; the target is ${params.targetChars}, so ${remaining} more are needed. Fill the gap by advancing events, actions, or dialogue still unrealized in the chapter blueprint; do not pad with summary sentences, inner monologue, or scenery.\n`,
          )
        : ''
      const lengthInstruction = remaining > 0
        ? promptLanguageText(
            params.writingLanguage,
            `${deficitInstruction}- 新增部分绝不超过 ${ceiling} 字；接近目标时按本章结束状态收束，停在完整句子和自然段落末尾。`,
            `${deficitInstruction}- Never add more than ${ceiling} words in this continuation; as you approach the target, close at the chapter's ending state and stop at the end of a complete sentence and paragraph.`,
          )
        : promptLanguageText(
            params.writingLanguage,
            `- 本章已达到目标篇幅：只补完被截断的句子并收束当前场景，新增部分约 ${allowance} 字以内、绝不超过 ${ceiling} 字，不要展开新事件。`,
            `- The chapter has reached its target length: only finish the truncated sentence and close the current scene in about ${allowance} words or fewer, never more than ${ceiling}; do not start new events.`,
          )
      const authorMaterial = draftAuthorMaterialBlock(params.writingLanguage, params)
      const lengthContract = chapterLengthContractText(params.writingLanguage, params.targetChars)
      const continuationPrompt = promptLanguageText(
        params.writingLanguage,
        `${recoveryInstruction}请无缝续写当前章节正文。

【硬性要求】
- 只输出新增正文，不要复述已写内容。
- 根据下方本章已写正文全文，从末尾自然接下去，保持同一场景逻辑或合理转场。
${lengthInstruction}
- 不要输出标题、解释、总结、Markdown、思考过程或“点我继续”。
- 避免重复已写正文中的整句、整段、动作链和意象。
- 不提前写后续章节，只完成本章蓝图允许的内容。

${lengthContract}

${authorMaterial}

【本章已写正文全文】
${visibleDraft}`,
        `${recoveryInstruction}Continue the current chapter seamlessly.

[Requirements]
- Output only new manuscript prose; do not repeat existing text.
- Read the full existing manuscript below and continue naturally from its ending, preserving the same scene logic or making a justified transition.
${lengthInstruction}
- Do not output a title, explanation, summary, Markdown, reasoning, or an interface continuation prompt.
- Avoid repeating complete sentences, paragraphs, action sequences, or imagery from the existing manuscript.
- Complete only the current chapter blueprint; do not advance later chapters.

${lengthContract}

${authorMaterial}

[Full existing manuscript for this chapter]
${visibleDraft}`,
      )

      const preview = createDraftStreamPreview(
        params.callbacks.replaceText,
        rawText => appendVisibleDraftContinuation(draft, visibleDraftStreamText(rawText)),
        draft,
      )
      let outcome: GenerationOutcome
      try {
        outcome = await params.session.complete({
          purpose: recoveryPending
            ? 'chapter-draft-no-progress-recovery'
            : 'chapter-draft-continuation',
          reasoningStage: 'drafting',
          output: 'visible-text',
          budgetDemand: { kind: 'draft-units', writingLanguage: params.writingLanguage, requestedUnits: Math.max(1, allowance), segmentable: false },
          messages: [
            { role: 'system', content: params.systemRole },
            { role: 'user', content: continuationPrompt },
          ],
        }, {
          signal: params.signal,
          ...(!params.mainOwned ? { onChunk: (chunk: string) => {
            if (params.context.cancelled) return
            preview.push(chunk)
          } } : {}),
        })
      } catch (error) {
        params.onRecoverableCandidate(preview.snapshot())
        throw error
      } finally {
        preview.stop()
      }
      const addition = completionFromOutcome(outcome)
      lastFailureCode = outcome.receipt.failureCode
      logDraftAttempt(
        params.callbacks,
        params.context,
        { zhCN: `自动续写第 ${rounds} 段`, enUS: `Auto-continuation ${rounds}` },
        outcome.receipt,
      )
      params.callbacks.log(uiText(
        `  自动续写第 ${rounds} 段响应结束：finishReason=${addition.finishReason}`,
        `  Auto-continuation ${rounds} response ended: finishReason=${addition.finishReason}`,
      ))
      this.assertNotCancelled(params.context)
      const beforeChars = countDraftUnits(draft)
      const visibleAddition = sanitizeDraftText(this.stripThinkingTags(addition.content), params.compositionVersion)
      const candidateDraft = appendVisibleDraftContinuation(
        draft,
        visibleAddition,
        params.compositionVersion,
      )
      const mergedDelta = countDraftUnits(candidateDraft) - beforeChars
      // 退化门禁与「无进展」共用同一个丢弃 + 恢复分支：两套机制分开判，会各自消耗一次恢复额度。
      // source 传当前 draft，避免把「上一轮已写过的句子」算成本轮复读。
      const degenerate = findVisibleTextDegeneracies(visibleAddition, {
        source: draft,
        writingLanguage: params.writingLanguage,
      }).some(finding => finding.severity === 'blocking')
      const noProgress = addition.finishReason === 'length' && mergedDelta < 300
      const accepted = !degenerate && (addition.finishReason === 'stop' || mergedDelta >= 300)
      params.callbacks.log(uiText(
        `  自动续写可见单位：visibleUnitsBefore=${beforeChars} `
          + `candidateVisibleUnits=${countDraftUnits(visibleAddition)} `
          + `mergedDelta=${mergedDelta} accepted=${accepted} degenerate=${degenerate}`,
        `  Auto-continuation visible units: visibleUnitsBefore=${beforeChars} `
          + `candidateVisibleUnits=${countDraftUnits(visibleAddition)} `
          + `mergedDelta=${mergedDelta} accepted=${accepted} degenerate=${degenerate}`,
      ))
      if (noProgress || degenerate) {
        params.callbacks.replaceText?.(draft)
        if (noProgressRecoveryUsed) {
          throw Object.assign(new Error(uiText(
            '唯一一次无进展恢复请求仍未增加足够的新正文，结果未保存。请缩短章节目标后重试。',
            'The single no-progress recovery request still did not add enough new prose, so the result was not saved. Shorten the chapter target and try again.',
          )), { code: CHAPTER_FAILURE_CODES.DRAFT_NO_PROGRESS })
        }
        noProgressRecoveryUsed = true
        recoveryPending = true
        lastFinishReason = addition.finishReason
        params.callbacks.log(uiText(
          '  本轮内容已丢弃（低增量截断或复读退化），将使用剩余预算执行一次无进展恢复请求',
          '  Discarded this continuation (low progress or degenerate repetition); using the remaining budget for one no-progress recovery request',
        ))
        continue
      }
      await params.acknowledge?.(outcome, candidateDraft)
      draft = candidateDraft
      params.onRecoverableCandidate(draft)
      params.callbacks.replaceText?.(draft)
      lastFinishReason = addition.finishReason
      recoveryPending = false
      if (mergedDelta < 300) break
    }

    this.assertNotCancelled(params.context)
    if (lastFinishReason === 'length'
      && countDraftUnits(draft) > draftTargetUnitRange(params.targetChars).maximum) return { text: draft, finishReason: lastFinishReason }
    if (lastFinishReason !== 'stop') {
      const error = this.createIncompleteCompletionError(lastFinishReason)
      if (lastFailureCode === 'GENERATION_PROVIDER_FAILED' || lastFailureCode === 'NETWORK_ERROR')
        Object.assign(error, { code: lastFailureCode })
      else {
        // D13 §5.2：非 stop 终态按 BoundedCompletionFailure.failureCode 映射成 DRAFT_INCOMPLETE_*（不许新增兜底码）。
        // 只映射设计稿列出的 4 个 reason；'error' 不映射（既有测试 :5341 钉死「不可信失败文本不得变成显示码」，
        // 且 'error' 的 message 可能夹带外部文本，只有 finishReason 判定不够安全）。
        const code = incompleteFinishReasonCode(lastFinishReason)
        if (code) Object.assign(error, { code })
      }
      error.message = uiText(error.message, (() => {
        switch (lastFinishReason) {
          case 'length':
            return 'AI output reached the model maximum length and is incomplete. Increase the maximum output tokens or shorten the task, then try again.'
          case 'content_filter':
            return 'AI output was stopped by content restrictions, so the result was not saved.'
          case 'cancelled':
            return 'AI generation was cancelled, so the result was not saved.'
          default:
            return 'AI generation did not complete normally, so the result was not saved.'
        }
      })())
      throw error
    }

    const lowerBound = draftTargetUnitRange(params.targetChars).minimum
    const draftUnits = countDraftUnits(draft)
    if (draftUnits < lowerBound) throw draftTooShortError(params.context, draftUnits, params.targetChars)

    return { text: draft, finishReason: lastFinishReason }
  }

  private async condenseDraftIfNeeded(params: {
    session: GenerationSession
    compositionVersion: DraftVisibleTextVersion
    acknowledge: (outcome: GenerationOutcome, text: string) => Promise<void>
    signal: AbortSignal
    candidate: DraftCandidate
    alreadyAttempted: boolean
    targetChars: number
    callbacks: CommandExecuteParams['callbacks']
    context: CommandExecuteParams['context']
    systemRole: string
    chapterInfo: WriterChapterInfo
    globalGuidance: string
    writingStyle: string
    novelConfigFacts: string
    chapterMaterials: string
    reconciliation?: string
    writingLanguage: WritingLanguage
    /** P1 Phase 1：本轮是否需要追加 authorItems 兜底（见 draftAuthorMaterialBlock）。 */
    includeAuthorItemsFallback?: boolean
  }): Promise<string> {
    const uiText = (zhCNText: string, enUSText: string) => workflowUiText(params.context, zhCNText, enUSText)
    const range = draftTargetUnitRange(params.targetChars)
    const original = () => {
      this.assertNotCancelled(params.context)
      // D13 裁决（现场）：本守卫（压缩轮回退原稿）**不加码**——既有测试
      // generate-draft.command.test.ts:4760 钉死 recovery-candidate-record.failureCode === 'GENERATION_FAILED'，
      // 而该断言不在卡面许可改动清单（§8.5 唯一许可 main-generation-owner.test.ts:2418），红线禁止改既有断言。
      if (params.candidate.finishReason !== 'stop') throw this.createIncompleteCompletionError(params.candidate.finishReason)
      params.callbacks.replaceText?.(params.candidate.text)
      return params.candidate.text
    }
    const originalUnits = countDraftUnits(params.candidate.text)
    if (originalUnits <= range.maximum || params.alreadyAttempted) return original()
    params.callbacks.log(uiText(
      `  正文约 ${originalUnits} 字，超出参考上限 ${range.maximum} 字，执行唯一一次压缩修订`,
      `  Draft is about ${originalUnits} units, above the reference maximum of ${range.maximum}; running the single condense revision`,
    ))
    // 顺序：任务与硬性要求 → 作者资料块 → 篇幅合同 → 待压缩正文；固定执行规则在 system。
    const authorMaterial = draftAuthorMaterialBlock(params.writingLanguage, params)
    const lengthContract = chapterLengthContractText(params.writingLanguage, params.targetChars)
    // 篇幅现状：告知模型待压缩正文当前长度与需删量（只说“须落入区间”时，模型常原样返回而压缩不足）。
    // 压缩仅在 originalUnits > range.maximum 时触发，故 cutUnits > 0；ceilUnits 不超过 range.maximum 且必大于 aimUnits。
    const aimUnits = Math.round(params.targetChars * 0.89)
    const ceilUnits = Math.min(range.maximum, Math.max(Math.round(params.targetChars * 1.05), aimUnits + 1))
    const cutUnits = originalUnits - aimUnits
    const cutPercent = Math.round(cutUnits / originalUnits * 100)
    const condensePrompt = promptLanguageText(
      params.writingLanguage,
      `请把下面的本章正文压缩修订到可接受篇幅内，输出修订后的完整正文。

【篇幅现状】待压缩正文当前约 ${originalUnits} 字，超出上限。请压缩到约 ${aimUnits} 字（参考上限 ${ceilUnits} 字），即删去约 ${cutUnits} 字，约占全文 ${cutPercent}%。做法：逐段压缩，每段都删减描写、重复动作和心理，不要只删某一段。

【硬性要求】
- 修订后正文建议在 ${range.minimum}–${range.maximum} 字之间；完整事件和作者事实优先，仍超长时保留完整正文。按下方篇幅合同写到约 ${Math.round(params.targetChars * 0.85)}–${params.targetChars} 字。
- 保留本章蓝图中的全部必需事件、作者任务和情节事实，保留人物身份与关系，保留本章结尾的收束与钩子。
- 只通过删减冗余描写、重复动作、重复心理和啰嗦对话来缩短；不得新增情节、人物、设定或事实，不得改变事件顺序与因果。
- 只输出修订后的完整正文；不要输出标题、解释、总结、Markdown、思考过程或“点我继续”。

${authorMaterial}

${lengthContract}

【待压缩正文】
${params.candidate.text}`,
      `Condense the chapter manuscript below into the acceptable length and output the complete revised manuscript.

[Current length] The manuscript to condense is about ${originalUnits} words, above the ceiling. Condense it to about ${aimUnits} words (reference maximum ${ceilUnits} words), which means cutting about ${cutUnits} words, roughly ${cutPercent}% of the text. Method: condense paragraph by paragraph, trimming description, repeated actions, and repeated introspection in every paragraph rather than cutting only one part.

[Requirements]
- Aim for between ${range.minimum} and ${range.maximum} words; complete events and author facts take priority, and a longer complete manuscript is retained. Following the length contract below, aim for about ${Math.round(params.targetChars * 0.85)}-${params.targetChars} words.
- Keep every required event, author task, and plot fact from the chapter blueprint, keep character identities and relationships, and keep the chapter ending and hook.
- Shorten only by cutting redundant description, repeated actions, repeated introspection, and wordy dialogue; do not add plot, characters, setting, or facts, and do not change event order or causality.
- Output only the complete revised manuscript; do not output a title, explanation, summary, Markdown, reasoning, or an interface continuation prompt.

${authorMaterial}

${lengthContract}

[Manuscript to condense]
${params.candidate.text}`,
    )
    let outcome: GenerationOutcome
    try {
      outcome = await params.session.complete({
        purpose: DRAFT_CONDENSE_PURPOSE,
        reasoningStage: 'drafting',
        output: 'visible-text',
        budgetDemand: { kind: 'draft-units', writingLanguage: params.writingLanguage, requestedUnits: params.targetChars, segmentable: false },
        messages: [
          { role: 'system', content: params.systemRole },
          { role: 'user', content: condensePrompt },
        ],
      }, { signal: params.signal })
    } catch (error) {
      if (params.context.cancelled || params.signal.aborted) throw error
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
      if (code !== 'GENERATION_PROVIDER_FAILED' && code !== 'NETWORK_ERROR') throw error
      params.callbacks.log(uiText(
        `  压缩修订未完成，保留原稿：${error instanceof Error ? error.message : String(error)}`,
        `  Condense revision did not complete; keeping the original draft: ${error instanceof Error ? error.message : String(error)}`,
      ))
      return original()
    }
    this.assertNotCancelled(params.context)
    if (outcome.finishReason === 'cancelled') throw Object.assign(
      this.createIncompleteCompletionError('cancelled'),
      // D13 §5.2：压缩轮取消 → DRAFT_CANCELLED（与 CANCELLED 二选一，本卡选 DRAFT_CANCELLED）。
      { code: CHAPTER_FAILURE_CODES.DRAFT_CANCELLED },
    )
    logDraftAttempt(params.callbacks, params.context, { zhCN: '压缩修订', enUS: 'Condense revision' }, outcome.receipt)
    const condensed = sanitizeDraftText(this.stripThinkingTags(outcome.content), params.compositionVersion)
    const units = countDraftUnits(condensed)
    // 压缩轮也可能压缩出复读 / 占位语；不接受就保留原稿（原稿已过首稿闸与最终闸）。
    const degenerate = findVisibleTextDegeneracies(condensed, { writingLanguage: params.writingLanguage })
      .some(finding => finding.severity === 'blocking')
    const accepted = outcome.finishReason === 'stop' && units >= range.minimum && !degenerate
    params.callbacks.log(uiText(
      `  压缩修订响应结束：finishReason=${outcome.finishReason} visibleUnits=${units} accepted=${accepted} degenerate=${degenerate}`,
      `  Condense revision response ended: finishReason=${outcome.finishReason} visibleUnits=${units} accepted=${accepted}`,
    ))
    if (!accepted) return original()
    await params.acknowledge(outcome, condensed)
    params.callbacks.replaceText?.(condensed)
    return condensed
  }

  // --- 抽取自原文件的辅助方法 ---
  /**
   * 读取「故事架构」原文用于 `{{architecture}}`。
   *
   * P0-2（2026-10-23）：额外回传**未经投影**的 `worldBuilding`，给「本书规则」摘录用。
   * `text` 的语义与拼接顺序完全不变（既有 `split` 去重断言依赖它），只是把
   * `core.worldbuilding` 这一段同时留了个原件——投影会压掉整节远期设定，摘录需要原始维度。
   *
   * v7（2026-10-24）：再回传 `rhythmProfile` **原值**（`qidian` / `fanqie` / 自定义文本 / `''`）。
   * 这里不解码成提示词文本，因为解析要 `writingLanguage`，而本方法只负责读库——
   * 解码交给调用点的 `resolveRhythmProfile`，与本方法"纯读"的定位一致。
   */
  private async readArchitecture(
    projectPath: string,
    projectSession: ProjectSessionContext,
    authoredConfigFacts: readonly string[],
  ): Promise<{ text: string; worldBuilding: string; rhythmProfile: string }> {
    const core = await ipc.invokeWithProjectSession(projectSession, 'db:project-core-get', projectPath)
    const duplicates = authoredFactFingerprints(authoredConfigFacts)
    const parts: string[] = []
    const append = (content: string | undefined) => {
      if (!content?.trim()) return
      // 整块已被作者配置覆盖时整块省略；否则只剔除逐字重复的段落，保留其余原文。
      if (isFullyDuplicatedBlock(content, duplicates)) return
      const remaining = withoutDuplicateParagraphs(content, duplicates)
      if (remaining) parts.push(remaining)
    }
    append(core?.premise)
    append(core?.worldbuilding)
    // 情节大纲只投影「非章级设定段」。分层为 弧光 → 情节大纲 → 章节蓝图 → 正文：
    // 大纲的章级条目与本章蓝图（chapter_info）说的是同一件事，此前两者并排进入正文
    // prompt 且没有任何优先级声明，模型会在两份表述之间自由取舍。实机核对见
    // docs/plans/llm-probe-observation-plan.md。章级内容一律由蓝图承载。
    if (core?.synopsis) append(synopsisSettingSectionsForDraft(core.synopsis))
    return {
      text: parts.filter(Boolean).join('\n\n---\n\n'),
      worldBuilding: typeof core?.worldbuilding === 'string' ? core.worldbuilding : '',
      rhythmProfile: typeof core?.rhythmProfile === 'string' ? core.rhythmProfile : '',
    }
  }

  private async readProjectPrompts(
    projectPath: string,
    projectSession: ProjectSessionContext,
    writingLanguage: WritingLanguage,
  ): Promise<string> {
    try {
      const files = await ipc.invokeWithProjectSession(
        projectSession,
        'fs:list-dir',
        `${projectPath}/${DIR_PROMPTS}`,
        projectPath,
      )
      const mdFiles = files.filter((f: { isDir: boolean; name: string }) => !f.isDir && f.name.endsWith('.md'))
      if (mdFiles.length === 0) return ''
      const parts: string[] = []
      for (const f of mdFiles) {
        const result = await ipc.invokeWithProjectSession(projectSession, 'fs:read-file', f.path, projectPath)
        if (result.success && result.content.trim()) {
          parts.push(promptLanguageText(
            writingLanguage,
            `## 项目专属指导（${f.name.replace(/\.md$/, '')}）\n${result.content.trim()}`,
            `## Project-specific guidance (${f.name.replace(/\.md$/, '')})\n${result.content.trim()}`,
          ))
        }
      }
      return parts.join('\n\n')
    } catch { return '' }
  }

  /**
   * 读取本章出场角色的作者档案与**当前状态**。
   *
   * 返回注入文本，以及「蓝图点名但名册里没有卡片 / 无法唯一匹配」的角色名，
   * 供调用方给出软提示 —— 章节蓝图可能提到尚无卡片的人物，这是数据缺口而非组装错误，
   * 因此不阻断生成，只把缺口显式告知作者，避免静默跳过。
   *
   * 状态为什么走这里、而不是模板变量 `character_states`（2026-10-21）：
   * 续写轮（写长后接续）的请求正文是 `draftAuthorMaterialBlock(...)`，它带作者材料块，
   * **不带**模板变量。状态若只注入 `character_states`，续写轮就没有任何状态可用 ——
   * 而续写轮恰恰是最容易把伤势、余量、持有物写错的地方。所以状态并进档案事实，
   * 两个请求都覆盖。代价是它要跟材料块一起过 8k 预算裁剪，这在语义上也是对的：
   * 状态是「可省信息」，蓝图与必现项才是「不可省信息」。
   */
  private async readCharacterProfiles(
    projectPath: string,
    projectSession: ProjectSessionContext,
    writingLanguage: WritingLanguage,
    relevantCharacterNames: readonly string[],
  ): Promise<{ text: string; missingNames: string[]; names: string[] }> {
    try {
      const roster = await ipc.invokeWithProjectSession(projectSession, 'db:character-roster-read', projectPath)
      if (roster.status !== 'ready' && roster.status !== 'empty') {
        return {
          text: promptLanguageText(
            writingLanguage,
            '（角色资料来源未知或待修复；未作为作者事实注入）',
            '(character-profile provenance is unknown or needs repair; it was not injected as author fact)',
          ),
          missingNames: [],
          names: [],
        }
      }
      const profiles: string[] = []
      const relevantNames = new Set(relevantCharacterNames.map(name => name.trim()).filter(Boolean))
      const selected = new Set<typeof roster.entries[number]>()
      const matchedNames = new Set<string>()
      const missingNames: string[] = []
      for (const name of relevantNames) {
        const named = roster.entries.filter(card => card.name === name)
        const renamed = roster.entries.filter(card => card.name !== name && card.characterId
          && roster.aliases?.some(alias => alias.name === name && alias.characterId === card.characterId))
        // 旧名被另一角色复用时无法判断蓝图指谁，宁可不注入也不注入错的档案或中断写稿。
        if (renamed.length === 0) {
          if (named.length === 0) missingNames.push(name)
          for (const card of named) { selected.add(card); matchedNames.add(name) }
        } else if (named.length === 0 && renamed.length === 1) {
          selected.add(renamed[0]); matchedNames.add(name)
        } else if (named.length === 0) {
          // 旧名被多个角色复用，无法唯一匹配：不计入缺口（是歧义而非无卡）。
          matchedNames.add(name)
        }
      }
      for (const card of selected) {
        const facts = [
          card.gender && `gender: ${card.gender}`,
          card.age && `age: ${card.age}`,
          card.appearance && `appearance: ${card.appearance}`,
          card.personality && `personality: ${card.personality}`,
          card.background && `background: ${card.background}`,
          card.abilities && `abilities: ${card.abilities}`,
          card.motivation && `motivation: ${card.motivation}`,
          card.arc && `arc: ${card.arc}`,
          card.notes && `notes: ${card.notes}`,
        ].filter(Boolean)
        for (const relationship of card.relationships ?? []) {
          const target = relationship.target?.trim()
          const relation = relationship.relation?.trim()
          if (target && relation) facts.push(`relationship: ${target} (${relation})`)
        }
        const legacyRelationshipNotes = card.legacyRelationshipNotes?.trim()
        if (legacyRelationshipNotes) {
          facts.push(promptLanguageText(
            writingLanguage,
            `relationship（legacy 来源未知）: ${legacyRelationshipNotes}`,
            `relationship (legacy provenance unknown): ${legacyRelationshipNotes}`,
          ))
        }
        // 当前状态（author 与 derived 都注入，derived 标「·派生」；晚于本章的不注入）。
        // 2026-10-21 之前这里只放行 author，而库内状态全是定稿抽取的 derived ⇒
        // 正文 prompt 里从来没有真实状态，模型只能按印象补伤势与余量。
        facts.push(...characterStateFacts(card.currentState, {
          writingLanguage,
          upToChapter: this.chapterInfo.chapterNumber,
        }))
        profiles.push(`${card.name} (${card.role || 'unknown'})${facts.length ? ` | ${facts.join(' | ')}` : ''}`)
      }
      return {
        text: profiles.length > 0 ? profiles.join('\n') : '',
        missingNames: missingNames.sort((left, right) => left.localeCompare(right, 'zh-CN')),
        // CARD-1207-OPENING-CAST：蓝图里点名、名册里确有卡片的角色名（沿用蓝图拼写，
        // 因为正文里的称呼跟蓝图一致的概率最高）。这份名单来自上面已读的那一次名册，
        // 不额外读库；歧义匹配（旧名被多个角色复用）不计入。
        names: [...matchedNames].sort((left, right) => left.localeCompare(right, 'zh-CN')),
      }
    } catch {
      return {
        text: promptLanguageText(
          writingLanguage,
          '（角色资料读取失败；未把旧 currentState 或 characters_arch 当作作者事实）',
          '(character profiles unavailable; legacy currentState and characters_arch were not treated as author facts)',
        ),
        missingNames: [],
        names: [],
      }
    }
  }

  private async readFinalizedMaterials(
    projectPath: string,
    currentChapter: number,
    projectSession: ProjectSessionContext,
    currentEntities: readonly string[],
  ): Promise<{
    sources: FinalizedMaterialSource[]
    locatedFactCandidates: number
    /** 每章日序锚（含缺失章的 null）：正文侧据此给出「第几天」，缺失就明说。 */
    storyDayAnchors: StoryDaySource[]
    /**
     * P0-2 写前查阅：可注入的「前文事实」（陈述 + 来源章 + 逐字引文），新章在前。
     *
     * 只收 `timeline` / `plot` 两类：`character-state` 已由六槽承载
     * （`readCharacterProfiles` → `characterStateFacts`），`open-thread` 已由活跃线索块承载；
     * 同一轮再渲染一遍就是两份措辞不一致的同一件事。
     */
    consultationFacts: PrewriteFact[]
    /**
     * R6：上一章的**要点**（`summary_snapshots.chapter_notes`，与连续性事实同源）。
     *
     * 短细纲的前驱用它回答「上一章已经发生了什么」，替代原来的上一章全文 —— 全文会让
     * 这一步把上一章事件重新排成本章分段（D12 实测 4/4 全错）。取快照而不取
     * `blueprints.notes`：两者在定稿后处理里同写一份（`finalization-generation.ts:107-112`），
     * 但快照是本链连续性事实的唯一来源，跟着它走才不会出现「要点说一套、事实说另一套」。
     */
    predecessorNotes: string
  }> {
    const FULL_WINDOW = 5
    let finalizedContinuity: FinalizedContinuityProjection[] = []
    try {
      finalizedContinuity = await ipc.invokeWithProjectSession(
        projectSession,
        'db:continuity-list-before',
        currentChapter,
        projectPath,
      )
    } catch { /* Optional derived index may be unavailable; finalized prose still loads below. */ }

    const selected = finalizedContinuity.flatMap(projection => {
      const isRecent = projection.chapterNumber >= currentChapter - FULL_WINDOW
      // 相关度判据只有一份：证据定位与「前文事实」共用它。另写一套会让两块材料
      // 对「哪条与本章相关」给出不同答案（既有断言「无关事实哨兵不得出现」依赖这一处）。
      const relevantFacts = (projection.facts ?? []).filter(fact => {
        const entityRelevant = fact.entities.some(entity => currentEntities.includes(entity))
          || currentEntities.some(entity => (
            fact.statement.includes(entity) || fact.evidence.includes(entity)
          ))
        return isRecent || entityRelevant
      })
      const factEvidence = relevantFacts.map(fact => fact.evidence).filter(Boolean)
      const candidateEvidence = (projection.characterStateCandidates ?? [])
        .filter(candidate => isRecent || currentEntities.includes(candidate.characterName))
        .map(candidate => candidate.value || candidate.characterName)
        .filter(Boolean)
      const evidence = [...new Set([...factEvidence, ...candidateEvidence])]
      return evidence.length > 0 ? [{ projection, evidence, facts: relevantFacts }] : []
    }).sort((left, right) => right.projection.chapterNumber - left.projection.chapterNumber).slice(0, 12)

    const consultationFacts: PrewriteFact[] = []
    const seenFacts = new Set<string>()
    const sources: FinalizedMaterialSource[] = []
    for (const { projection, evidence, facts } of selected) {
      try {
        const sourceDraftId = projection.sourceStatus === 'stale' && projection.currentFinalizedDraftId
          ? projection.currentFinalizedDraftId : projection.draftId
        const sourceRead = await ipc.invokeWithProjectSession(
          projectSession,
          'db:continuity-read-source',
          sourceDraftId,
          projectPath,
        )
        const content = sourceRead.status === 'valid'
          ? sourceRead.snapshot.content
          : sourceRead.status === 'legacy'
            ? sourceRead.content
            : ''
        if (projection.chapterNumber === currentChapter - 1 && !content.trim()) continue
        sources.push({
          chapterNumber: projection.chapterNumber,
          draftId: sourceDraftId,
          title: sourceRead.status === 'valid' ? sourceRead.snapshot.chapterTitle : sourceRead.status === 'legacy' ? sourceRead.chapterTitle : projection.chapterTitle,
          content,
          evidence,
          includeEnding: projection.chapterNumber === currentChapter - 1,
          sourceStatus: sourceRead.status === 'invalid'
            ? 'invalid'
            : sourceRead.status === 'legacy'
              ? 'legacy'
              : projection.sourceStatus ?? 'current',
          ...(sourceRead.status === 'valid'
            ? {
                sourceIdentity: {
                  kind: 'finalized' as const,
                  finalizationId: sourceRead.snapshot.source.finalizationId,
                  contentHash: sourceRead.snapshot.source.contentHash,
                },
              }
            : sourceRead.status === 'legacy'
              ? { sourceIdentity: { kind: 'legacy-finalized' as const } }
              : {}),
        })
        // P0-2：只有**本次确实读到已定稿正文**（来源身份校验通过）且投影不是过时/遗留的，
        // 它的陈述才敢当「前文事实」注入。stale 投影的陈述就是被改掉的那一版
        // （`chapter-materials.ts:414` 已明令旧陈述不进提示词），legacy 来源未知同理。
        if (sourceRead.status === 'valid' && projection.sourceStatus !== 'stale' && projection.sourceStatus !== 'legacy') {
          const isRelevant = (fact: FinalizedContinuityFact) =>
            fact.entities.some(entity => currentEntities.includes(entity))
            || currentEntities.some(entity => fact.statement.includes(entity) || fact.evidence.includes(entity))
          const ordered = [...facts].sort((left, right) => Number(!isRelevant(right)) - Number(!isRelevant(left)))
          for (const fact of ordered) {
            if (fact.category !== 'timeline' && fact.category !== 'plot') continue
            if (!fact.statement.trim() || !fact.evidence.trim()) continue
            const key = `${fact.category}:${fact.statement.trim()}`
            if (seenFacts.has(key)) continue
            seenFacts.add(key)
            consultationFacts.push({
              category: fact.category,
              statement: fact.statement.trim(),
              sourceChapter: fact.sourceChapter,
              evidence: fact.evidence.trim(),
            })
          }
        }
      } catch {
        if (projection.chapterNumber === currentChapter - 1) continue
        sources.push({
          chapterNumber: projection.chapterNumber,
          draftId: projection.draftId,
          title: projection.chapterTitle,
          content: '',
          evidence,
          includeEnding: projection.chapterNumber === currentChapter - 1,
          sourceStatus: 'invalid',
        })
      }
    }

    if (!sources.some(source => (
      source.chapterNumber === currentChapter - 1
      && source.sourceStatus !== 'invalid'
      && Boolean(source.content.trim())
    ))) {
      try {
        const meta = await ipc.invokeWithProjectSession(
          projectSession,
          'db:draft-get-finalized',
          currentChapter - 1,
          projectPath,
        )
        if (meta) {
          try {
            const sourceRead = await ipc.invokeWithProjectSession(
              projectSession,
              'db:continuity-read-source',
              meta.id,
              projectPath,
            )
            sources.push({
              chapterNumber: currentChapter - 1,
              draftId: meta.id,
              title: sourceRead.status === 'valid'
                ? sourceRead.snapshot.chapterTitle
                : sourceRead.status === 'legacy'
                  ? sourceRead.chapterTitle
                  : meta.chapterTitle ?? '',
              content: sourceRead.status === 'valid'
                ? sourceRead.snapshot.content
                : sourceRead.status === 'legacy'
                  ? sourceRead.content
                  : '',
              evidence: [],
              includeEnding: true,
              sourceStatus: sourceRead.status === 'valid' ? 'current' : sourceRead.status,
              ...(sourceRead.status === 'valid'
                ? {
                    sourceIdentity: {
                      kind: 'finalized' as const,
                      finalizationId: sourceRead.snapshot.source.finalizationId,
                      contentHash: sourceRead.snapshot.source.contentHash,
                    },
                  }
                : sourceRead.status === 'legacy'
                  ? { sourceIdentity: { kind: 'legacy-finalized' as const } }
                  : {}),
            })
          } catch {
            sources.push({
              chapterNumber: currentChapter - 1,
              draftId: meta.id,
              title: meta.chapterTitle ?? '',
              content: '',
              evidence: [],
              includeEnding: true,
              sourceStatus: 'invalid',
            })
          }
        }
      } catch { /* Existing guard owns absence; do not invent a source identity. */ }
    }
    return {
      sources,
      locatedFactCandidates: selected.reduce((sum, item) => sum + item.evidence.length, 0),
      // 日序锚：保留全部快照（含 offset 为 null 的章）—— 若最近一章缺失，
      // 应当如实说「这一章缺失」，不能悄悄退回到更早一章的日序当锚（W2）。
      storyDayAnchors: finalizedContinuity.map(projection => ({
        chapterNumber: projection.chapterNumber,
        storyDayOffset: projection.storyDayOffset ?? null,
        storyDayLabel: projection.storyDayLabel ?? null,
      })),
      consultationFacts,
      predecessorNotes: finalizedContinuity
        .find(projection => projection.chapterNumber === currentChapter - 1)?.chapterNotes?.trim() ?? '',
    }
  }

  /**
   * 读取作者登记的关键物品，按「本章角色持有」优先排序。
   *
   * P1-1：物品是**客观事实**（谁拿着什么），不是账本余额 —— 所以不受 ADR-0022 限制。
   * 排序只做一件事：本章蓝图点名的角色手里的东西排前面，其余按表内顺序兜在后面，
   * 由渲染侧的条数上限裁掉。这里**不做**任何「该不该在手」的推断（那是 findings 的事）。
   */
  private async readKeyItems(projectPath: string, projectSession: ProjectSessionContext): Promise<KeyItemDefinition[]> {
    try {
      const result = await ipc.invokeWithProjectSession(
        projectSession,
        'db:key-items-list',
        projectPath,
      ) as { success?: boolean; items?: KeyItemDefinition[] }
      if (!result?.success) return []
      const onStage = new Set(this.chapterInfo.characters.map(name => name.trim()).filter(Boolean))
      const items = result.items ?? []
      return [
        ...items.filter(item => item.holderCharacter && onStage.has(item.holderCharacter)),
        ...items.filter(item => !item.holderCharacter || !onStage.has(item.holderCharacter)),
      ]
    } catch { return [] }
  }

  /**
   * 读取作者登记的周期事件，按**本章位置**判定并排序（P1-1 制度）。
   *
   * 排序只服务一件事：这一章真要处理的那几条排前面（`due` → `overdue` → `unknown` → `not_due`）。
   * 「未知」排在「未到」前面是刻意的：未到 = 已经确认过、这章不用管；未知 = 「我还不知道」，
   * 作者越早看见越好。渲染侧的条数上限会从尾部裁，所以排在前面的就是最要紧的。
   *
   * `storyDayOffset` 由调用方给出（最近一个登记了日序的已定稿章）：新章自己的日序是 null ——
   * 这一章还没写，没人知道它是第几天。
   */
  private async readCadences(
    projectPath: string,
    projectSession: ProjectSessionContext,
    storyDayOffset: number | null,
  ): Promise<CadenceEntry[]> {
    try {
      const result = await ipc.invokeWithProjectSession(
        projectSession,
        'db:cadences-list',
        projectPath,
      ) as { success?: boolean; cadences?: InstitutionCadence[] }
      if (!result?.success) return []
      const position = { chapterNumber: this.chapterInfo.chapterNumber, storyDayOffset }
      const rank: Record<CadenceStatus, number> = { due: 0, overdue: 1, unknown: 2, not_due: 3 }
      return (result.cadences ?? [])
        .map(cadence => ({ cadence, evaluation: evaluateCadence(cadence, position) }))
        // 同状态按名字的码元序（不用 localeCompare：它的结果随宿主 locale 变，测试会飘）。
        .sort((left, right) => rank[left.evaluation.status] - rank[right.evaluation.status]
          || (left.cadence.name < right.cadence.name ? -1 : left.cadence.name > right.cadence.name ? 1 : 0))
    } catch { return [] }
  }

  /**
   * 读取作者登记的知情关系（谁知道什么），并在此处完成**期界过滤**（P1-1 信息流）。
   *
   * 两道闸都在这里，渲染层不重复判：
   * 1. `learnedChapter <= 本章` —— 未来的知识就是剧透，一律不取。第 1 章也能安全调用。
   * 2. `refState === 'valid'` —— 引用已对不上定稿（`stale` / `unverifiable`）的行不注入；
   *    它们指的是「这条登记失效了」，不是「这个角色不知道」，所以既不能注入也不能反着读。
   *
   * 排序（本章出场角色优先）在共享层按 `chapterCharacters` 做，这里只透传本章角色名。
   * 失败降级成空数组：这一格缺了不该让整章生成停摆（与关键物品、制度同一纪律）。
   */
  private async readKnowledgeStates(
    projectPath: string,
    projectSession: ProjectSessionContext,
  ): Promise<KnowledgeStateDefinition[]> {
    try {
      const result = await ipc.invokeWithProjectSession(
        projectSession,
        'db:knowledge-list',
        projectPath,
      ) as { success?: boolean; entries?: KnowledgeStateDefinition[] }
      if (!result?.success) return []
      const chapterNumber = this.chapterInfo.chapterNumber
      return (result.entries ?? [])
        .filter(entry => entry.learnedChapter <= chapterNumber && entry.refState === 'valid')
    } catch { return [] }
  }

  /**
   * 读取作者登记的能力（本书级规则），并在此处完成**期界过滤**（P1-1 能力）。
   *
   * `ahead`（`stage_chapter > 本章`）一律不取：未来的能力写进本章就是剧透。`undated`
   * （`stage_chapter IS NULL`）照常取 —— 真实数据里这是主路径，不注入等于这一节白建。
   *
   * 失败降级成空数组：这一格缺了不该让整章生成停摆（与物品、制度、知情同一纪律）。
   * 渲染层还会再滤一次 `ahead`（那里才知道本章章号），这里过滤是为了「上下文里根本没有」。
   */
  private async readAbilities(
    projectPath: string,
    projectSession: ProjectSessionContext,
  ): Promise<PowerAbilityDefinition[]> {
    try {
      const result = await ipc.invokeWithProjectSession(
        projectSession,
        'db:abilities-list',
        projectPath,
      ) as { success?: boolean; abilities?: PowerAbilityDefinition[] }
      if (!result?.success) return []
      const chapterNumber = this.chapterInfo.chapterNumber
      return (result.abilities ?? [])
        .filter(ability => abilityStageState(ability, chapterNumber) !== 'ahead')
    } catch { return [] }
  }

  /**
   * P1-2：上一卷交接单。本章不属于任何已登记区间之后时返回 null（第 1 章必然如此）。
   *
   * **过期就拒绝**（P2-2 期 2）：交接单会进每一次正文请求，它是 §5.3 五处必拦点里
   * 最靠前的一处。这里只把「读失败」与「读到了但过期」分开 —— 前者 fail-open
   * （读不到不该拦住写作，项目既有纪律），后者是**成功判定了它过期**，必须拒绝。
   */
  private async readVolumeHandoff(
    projectPath: string,
    projectSession: ProjectSessionContext,
  ): Promise<VolumeHandoffDefinition | null> {
    let result: {
      success?: boolean
      entry?: VolumeHandoffDefinition | null
      validity?: DerivedValidity
    } | null = null
    try {
      result = await ipc.invokeWithProjectSession(
        projectSession, 'db:volume-handoffs-before',
        this.chapterInfo.chapterNumber, projectPath,
      ) as { success?: boolean; entry?: VolumeHandoffDefinition | null; validity?: DerivedValidity }
    } catch { return null }
    if (!result?.success) return null
    const entry = result.entry ?? null
    if (!entry) return null
    // 不能写成 `result?.success ? result.entry ?? null : null` —— 那正是 v1 的写法，
    // 它把 `success:false` 与「这卷没有前置」压成同一个 null。
    if (result.validity?.state === 'stale') {
      throw new Error(
        `上一卷交接单基于的${describeDrift(result.validity.behind)}已经改过了，`
        + '请先按当前内容核对并保存这份交接单，再生成正文',
      )
    }
    return entry
  }

  private async readActiveNarrativeThreads(
    projectPath: string,
    projectSession: ProjectSessionContext,
    writingLanguage: WritingLanguage,
  ): Promise<{ text: string; count: number }> {
    let threads: NarrativeThreadView[] = []
    try {
      threads = await ipc.invokeWithProjectSession(
        projectSession,
        'db:narrative-thread-list-relevant',
        {
          chapterNumber: this.chapterInfo.chapterNumber,
          title: this.chapterInfo.title,
          keyEvents: this.chapterInfo.keyEvents,
          characters: [...this.chapterInfo.characters],
        },
        projectPath,
      )
    } catch {
      return { text: '', count: 0 }
    }

    const header = promptLanguageText(
      writingLanguage,
      '【当前相关活跃叙事线索】',
      '[Relevant active narrative threads]',
    )
    const lines: string[] = []
    let usedChars = header.length + 1
    for (const thread of threads.slice(0, ACTIVE_THREAD_CONTEXT_MAX_ITEMS)) {
      const source = thread.events.at(-1)
      const line = promptLanguageText(
        writingLanguage,
        `- ${thread.title} [${thread.status}]（目标第${thread.targetStartChapter}–${thread.targetEndChapter}章；作者意图：${thread.authorIntent}${source ? `；来源第${source.chapterNumber}章：${source.evidence}` : ''}）`,
        `- ${thread.title} [${thread.status}] (target Chapters ${thread.targetStartChapter}–${thread.targetEndChapter}; author intent: ${thread.authorIntent}${source ? `; source Chapter ${source.chapterNumber}: ${source.evidence}` : ''})`,
      )
      const nextLength = line.length + (lines.length > 0 ? 1 : 0)
      if (usedChars + nextLength > ACTIVE_THREAD_CONTEXT_MAX_CHARS) break
      lines.push(line)
      usedChars += nextLength
    }
    if (lines.length === 0) return { text: '', count: 0 }
    return {
      text: `${header}\n${lines.join('\n')}`,
      count: lines.length,
    }
  }
}
