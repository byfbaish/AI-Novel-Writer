import type { GenerationTask } from '../services/generation/generation-harness'
import type { MainGenerationExecuteReceipt, MainGenerationRunHandle, MainGenerationRunView, MainGenerationSnapshot, MainGenerationReasoningEvent } from '../services/generation/generation-runtime'
import type { WritingSkillStage } from './writing-skills'
import type { GenerationKnowledgeSnapshot } from './generation-knowledge'
import type { ImportGenerationSlot } from './import-generation'
import type { ImportRunExecutionAuthority } from './import-run'
import type {
  RecordSlopScanReceipt,
  RecordSlopScanRequest,
  RecordSlopSummaryReceipt,
  RecordSlopSummaryRequest,
} from './ai-slop-scan'

/** Raw text explicitly supplied for this author action, never inferred candidate text. */
export interface GenerationAuthorInput { id: string; text: string }

/**
 * 架构规划意图里「本次运行包含哪些**前置步骤**」的允许集合与**规范顺序**（唯一真源）。
 *
 * `synopsis` 不在其中：它由 `synopsisRange` 单独表达。
 *
 * ⚠️ 这份集合此前在**三个进程各手抄了一份字面量**（类型 / 渲染层工作流 / 主进程校验器），
 * 2026-10-11 加第五步 `plotStructure` 时只改了两处 ⇒ 主进程 `order` 仍是三步 ⇒
 * 任何「勾了弧光结构 + 任一被校验步骤」的架构运行都在 `generation:begin` 抛
 * `GENERATION_PLANNING_INTENT_INVALID`。**改这里必须同步** `architecture-workflow.ts` 的
 * `sel` 与 `main-generation-plan.ts` 的「每步物理请求预留」。
 */
export const ARCHITECTURE_PRIOR_STEPS = ['premise', 'characters', 'worldbuilding', 'plotStructure'] as const

export type ArchitecturePriorStep = (typeof ARCHITECTURE_PRIOR_STEPS)[number]

/**
 * 架构各步 ↔ 生成操作名 的**唯一真源**（`operation` 是 `BeginGenerationRequest` 上参与
 * 主进程规划校验的字段）。
 *
 * 与 `ARCHITECTURE_PRIOR_STEPS` 同源的教训：这份对应关系此前也被抄在**多处**，2026-10-11
 * 加第五步 `plotStructure` 时漏了两处 ⇒
 * ① `main-generation-plan.ts` 的 `operation → step` 映射没有 `generate-plot-structure`
 * ⇒ `planningGenerationScope()` 对它返回 `null` ⇒ 连续运行推进到「弧光结构」那一步时，
 * 主进程把「这一步没有 planning scope」误读成「意图变了」，抛
 * `GENERATION_PLANNING_INTENT_CHANGED`；
 * ② `agent-generation.ts` 的 `expectedOperations` 同样没有它，智能体工作流会拒绝该子运行。
 *
 * ⚠️ 加步骤时必须**同时**在 `ARCHITECTURE_PRIOR_STEPS` 与这里登记；`synopsis` 只在此处
 * （它不进 `priorSteps`，由 `synopsisRange` 单独表达，但同样是一个步骤键、有自己的操作名）。
 */
export const ARCHITECTURE_STEP_OPERATIONS = Object.freeze({
  premise: 'generate-core-seed',
  characters: 'character-architecture',
  worldbuilding: 'generate-world-building',
  plotStructure: 'generate-plot-structure',
  synopsis: 'generate-plot-outline',
} as const)

export type ArchitectureStepKey = keyof typeof ARCHITECTURE_STEP_OPERATIONS

/** 由操作名反查架构步骤键；非架构步骤的操作返回 `null`。 */
export function architectureStepForOperation(operation: string): ArchitectureStepKey | null {
  const match = (Object.keys(ARCHITECTURE_STEP_OPERATIONS) as ArchitectureStepKey[])
    .find(step => ARCHITECTURE_STEP_OPERATIONS[step] === operation)
  return match ?? null
}

/**
 * E3 逐单元批次（2026-10-20）：请求期只声明「从第几章起、哪个单元、名义上界多少」，
 * **没有 `to`** —— 实际章数由模型按剧情写完后再回填。
 *
 * 与 `synopsisRange` **互斥**（校验见 `plot-outline-contract.ts` 的 `plotOutlineUnitPolicy`）。
 */
export type ArchitectureUnitRange = Readonly<{
  /** 本单元起始章（= 已写章数 + 1） */
  from: number
  /** 单元序号，1 起 */
  unitIndex: number
  /** 本单元名义上界 = 本卷剩余章数 ÷ 剩余单元数（结构派生，不是配额） */
  maxChapters: number
  /** 本卷剩余章数（预算冻结按它，不按 maxChapters × 1.1） */
  volumeRemaining: number
}>

export type ArchitecturePlanningIntent = Readonly<{
  version: 'architecture-action-v1'
  priorSteps: readonly ArchitecturePriorStep[]
  synopsisRange: Readonly<{ from: number; to: number }> | null
  /** E3：逐单元批次；与 `synopsisRange` 互斥，缺省/`null` 表示旧的章号区间模式 */
  synopsisUnit?: ArchitectureUnitRange | null
}>
export type PlanningGenerationScope =
  | Readonly<{ kind: 'architecture'; intent: ArchitecturePlanningIntent; outlineProtocol: 'legacy-range-v1' }>
  | Readonly<{ kind: 'architecture'; intent: ArchitecturePlanningIntent; outlineProtocol: typeof import('./plot-outline-contract').PLOT_OUTLINE_PROTOCOL; outlineContent: typeof import('./plot-outline-contract').PLOT_OUTLINE_CONTENT }>
  | Readonly<{ kind: 'directory'; requestedRange: Readonly<{ mode: 'full' | 'append'; startChapter: number; endChapter: number }> }>

/**
 * 架构意图的**章号上界**（E3，2026-10-20）——只给「授权 / 上界校验」用，**不是请求范围**。
 *
 * 单元模式请求期**没有 `to`**（实际章数由模型写完再回填），但主进程仍需要一个上限来判断
 * "这次要写的章号有没有越过全书"、以及子 run 有没有被授权写这一段。这里按 `起点 + 名义上界`
 * 折算成 `boundTo`（与 `computeSynopsisUnitRange` 同一口径），**不写进检查点、也不进提示词**。
 *
 * 两种模式互斥：range 优先；都没有 ⇒ `null`（调用方据此跳过校验）。
 */
export function architecturePlanningRange(
  intent: ArchitecturePlanningIntent | null | undefined,
): { from: number; to: number } | null {
  if (!intent) return null
  if (intent.synopsisRange) {
    const { from, to } = intent.synopsisRange
    return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 1 && to >= from ? { from, to } : null
  }
  const unit = intent.synopsisUnit
  if (!unit) return null
  const { from, maxChapters } = unit
  if (!Number.isSafeInteger(from) || from < 1) return null
  if (!Number.isSafeInteger(maxChapters) || maxChapters < 1) return null
  return { from, to: from + maxChapters - 1 }
}
export interface DirectoryGenerationProgress {
  operationId: string
  payloadHash: string
  sourceHandle: MainGenerationRunHandle
  requestedRange: { startChapter: number; endChapter: number }
  committedRange: { startChapter: number; endChapter: number }
  remainingRange: { startChapter: number; endChapter: number } | null
  continuationHandle?: MainGenerationRunHandle
  /** Read projection from the original run's immutable source manifest. */
  authorInputs?: readonly GenerationAuthorInput[]
}
export interface VisibleCompositionReceipt {
  algorithm: VisibleCompositionAlgorithm
  text: string
  textHash: string
  artifactIds: string[]
  sources: { artifactId: string; revision: number; textHash: string }[]
  chapters?: { chapterNumber: number; artifactIds: string[]; textHash: string }[]
  authorInputs?: GenerationAuthorInput[]
}
export type VisibleCompositionAlgorithm = 'visible-append-v1' | typeof import('./plot-outline-contract').PLOT_OUTLINE_PROTOCOL | import('./draft-visible-text').DraftVisibleTextVersion
/**
 * S10B 章节材料准入裁决的脱敏收据。
 *
 * 只允许编号、稳定 id、原因码与内容哈希：没有材料正文、没有作者文字、没有路径、
 * 没有凭据。渲染层是唯一能产生它的人（`buildMaterialDecisionReceipt`），主进程按固定
 * 形状逐字段校验后原样冻进 `RunBinding.sourceManifest`，并把它的哈希折进
 * `contextSnapshotHash`——恢复因此无法对着**另一份**准入裁决继续。
 *
 * `contentHash` 是渲染层选择合同冻结的来源内容哈希，与主进程 `sourceRefs` 自己读库得到的
 * 源身份所有权分开：主进程不重算正文，只校验闭集、计数与来源身份后绑定。
 */
export const MATERIAL_DECISION_RECEIPT_VERSION = 1
export const MATERIAL_DECISION_UNIT_METHOD_VERSION = 'utf8-bytes-v1' as const
export const MATERIAL_DECISION_MAX_INPUT_UNITS = 8 * 1024 * 1024
export const MATERIAL_DECISION_MAX_SOURCES = 1_024
export const MATERIAL_DECISION_CATEGORIES = [
  'author', 'finalized-history', 'future-plan', 'derived-locator', 'reference',
] as const
export type MaterialDecisionCategory = typeof MATERIAL_DECISION_CATEGORIES[number]
export const MATERIAL_DECISION_OMISSION_REASONS = [
  'unknown-provenance', 'locator-statement-not-evidence', 'candidate-not-admitted',
  'invalid-source-ref', 'plot-tree-not-manuscript', 'duplicate-content',
  'duplicate-source-ref', 'budget',
  'source-invalid', 'evidence-not-locatable', 'no-relevant-passage',
  'deduplicated-against-finalized',
] as const
export type MaterialDecisionOmissionReason = typeof MATERIAL_DECISION_OMISSION_REASONS[number]

/** v1 只接收当前写/审/修材料装配器能铸造的稳定、非正文来源 ID。 */
export const MATERIAL_DECISION_SOURCE_ID = /^(?:author:required|(?:finalized|candidate|review:confirmed):[1-9]\d*|reference:(?:0|[1-9]\d*))$/u

export interface MaterialDecisionIncludedSource {
  sourceId: string
  revision: number
  contentHash: string
  category: MaterialDecisionCategory
  required: boolean
  /** 该来源实际进入材料的 UTF-8 字节数（同一来源的多个片段在此合并）。 */
  units: number
}
export interface MaterialDecisionOmittedSource {
  sourceId: string
  revision: number
  contentHash: string
  /** `SourceOmissionReason` 的闭合码；调用方已在源头限定取值，这里只放码不放正文。 */
  reason: MaterialDecisionOmissionReason
  category: MaterialDecisionCategory
  required: boolean
}
export interface MaterialDecisionReceipt {
  version: typeof MATERIAL_DECISION_RECEIPT_VERSION
  /** 只有「必需材料全部纳入」的裁决才会走到生成，因此收据只存在这一种容量裁决。 */
  verdict: 'admitted'
  /** 精确初始 user message 的 UTF-8 SHA-256；main 在首个物理请求前复核。 */
  promptHash: string
  /**
   * 生成前定稿对账请求（`chapter-draft-reconcile`）唯一 user message 的 UTF-8 SHA-256。
   * 存在时，写稿运行的首个物理请求可以是这次对账；随后的首稿提示须等于 promptHash 对应的提示，
   * 或恰好多出由对账输出重算的注入块（见 `src/shared/draft-reconciliation.ts`）。
   */
  reconciliationPromptHash?: string
  /** Frozen input identity of the automatic outline; absent on historical runs. */
  shortOutlinePromptHash?: string
  /** admittedUnits 只统计被选来源块，不冒充完整 user prompt 的总字节数。 */
  capacity: { maxInputUnits: number; methodVersion: typeof MATERIAL_DECISION_UNIT_METHOD_VERSION; admittedUnits: number }
  coverage: { required: number; included: number; complete: boolean }
  included: MaterialDecisionIncludedSource[]
  omitted: MaterialDecisionOmittedSource[]
}
/** 渲染层完成材料选择后、最终 prompt 尚未组装时的内部裁决。 */
export type MaterialDecisionDraft = Omit<MaterialDecisionReceipt, 'promptHash'>
export interface GenerationDraftCommitReceipt {
  success: true
  id: number
  version: number
  contentHash: string
  content: string
}
export type GenerationDraftSaveState =
  | { kind: 'absent' }
  | { kind: 'current'; receipt: GenerationDraftCommitReceipt }
  | { kind: 'changed' }
export interface GenerationDraftCommitRequest {
  handle: MainGenerationRunHandle
  expectedCompositionHash: string
  chapterNumber: number
  source: 'write'
  batchId?: string
}
export type ShortOutlineRetry = { kind: 'available'; failedAttemptId: string } | { kind: 'unavailable' }
export interface GenerationRecoveryContext {
  planningContinuation?: PlanningContinuation
  blueprintRecovery?: BlueprintRecovery
  plotOutlineRecovery?: import('./plot-outline-contract').PlotOutlineRecovery
  plotOutline?: import('./plot-outline-contract').PlotOutlineProgress
  modelId: string
  handle: MainGenerationRunHandle
  operation: string
  chapterNumber?: number
  authorInputs: GenerationAuthorInput[]
  selectedDraftIds: number[]
  selectedFinalizedDraftIds: number[]
  selectedBlueprintChapterNumbers: number[]
  composition: VisibleCompositionReceipt | null
  lastCompositionFinishReason: string | null
  attemptedPurposes: string[]
  draftSave: GenerationDraftSaveState
  batchId?: string
  knowledgeSnapshot?: GenerationKnowledgeSnapshot
  /**
   * 生成前定稿对账：对账尝试的产物 id（永不作为正文候选），以及首稿应沿用的对账原始输出——首稿尚未发出时为最近一次
   * 完整结束的对账输出；首稿已发出时，只有主进程复核到首稿提示确实带了注入块才返回，否则为 null。
   */
  draftReconciliation?: { artifactIds: string[]; completedOutput: string | null }
  /** Native artifacts and the original dispatched draft task, never trusted prose evidence. */
  draftShortOutline?: { artifactIds: string[]; completedOutput: string | null; promptHash: string; initialDraftTask?: GenerationTask; retry: ShortOutlineRetry }
  /** Present only when the originally selected drafts still match their frozen source references. */
  selectedDrafts?: PreparedDraftContext['selectedDrafts']
}
export interface PlanningContinuationReceipt {
  kind: 'planning-continuation'
  sourceHandle: MainGenerationRunHandle
  nextHandle: MainGenerationRunHandle
  requestHash: string
}
export interface BlueprintAuthorEditReceipt {
  kind: 'blueprint-author-edit'
  operationId: string
  sourceHandle: MainGenerationRunHandle
  requestedRange: { from: number; to: number }
  committedRange: { from: number; to: number }
  remainingRange: { from: number; to: number } | null
  payloadHash: string
}
export interface BlueprintRecovery {
  sourceHandle: MainGenerationRunHandle
  leaseEpoch: string
  draft: string
  editRange: { from: number; to: number } | null
  writeState: 'ready' | 'in-flight' | 'source-changed' | 'author-saved' | 'continued' | 'complete'
  saved: BlueprintAuthorEditReceipt | null
}
export interface PlanningContinuation {
  sourceHandle: MainGenerationRunHandle
  remainingRange: { from: number; to: number } | null
  targetUnits: number
  state: 'ready' | 'in-flight' | 'source-changed' | 'save-prefix' | 'complete' | 'continued'
  nextHandle?: MainGenerationRunHandle
}
export interface PrepareDraftContextRequest {
  chapterNumber: number
  modelId: string
  promptKeys: string[]
  skillStages: WritingSkillStage[]
  authorInputs: GenerationAuthorInput[]
  query: string
  selectedDraftIds: number[]
  batchId?: string
}
export interface PreparedDraftContext {
  preparationId: string
  knowledgeSnapshot: GenerationKnowledgeSnapshot
  selectedDrafts: { draftId: number; chapterNumber: number; version: number; contentHash: string; content: string; required?: boolean }[]
}
/** 单次批量创作的章数边界；渲染层界面与主进程准入共用，主进程据此限定批量根预算（见 batchRootBudget）。 */
export const MIN_BATCH_CHAPTERS = 1
export const MAX_BATCH_CHAPTERS = 10
export interface GenerationBatchIntent {
  mode: 'draft_review' | 'auto_finalize'
  range: { startChapter: number; endChapter: number }
  targetUnits: number
}
export interface BeginGenerationBatchRequest extends GenerationBatchIntent {
  uiActionNonce: string
  modelId: string
  authorInputs: GenerationAuthorInput[]
  promptKeys: string[]
  skillStages: WritingSkillStage[]
}
export interface GenerationBatchProgress extends GenerationBatchIntent {
  modelId: string
  batchId: string
  rootHandle: MainGenerationRunHandle
  completedChapters: { chapterNumber: number; draftId: number; version: number; contentHash: string;
    sourceRunHandle: MainGenerationRunHandle; finalizationId?: string; pendingFinalizationId?: string; postProcessComplete?: boolean }[]
  currentChapterRunHandle?: MainGenerationRunHandle
  /** Null only when all requested effects are confirmed; auto_finalize waits for its outbox. */
  nextChapterNumber: number | null
  authorInputs: GenerationAuthorInput[]
}
export interface GenerationBatchHistory extends GenerationBatchProgress {
  sourceCurrent: boolean
}

/** Selection and semantic intent only. Main owns identity, source hashes and budgets. */
export interface BeginGenerationRequest {
  importSlot?: ImportGenerationSlot
  /** Admission authority only; never persisted in the source manifest. */
  importExecution?: ImportRunExecutionAuthority
  operation: string
  uiActionNonce: string
  modelId: string
  chapterNumber?: number
  selectedDraftIds: number[]
  selectedFinalizedDraftIds: number[]
  selectedBlueprintChapterNumbers?: number[]
  promptKeys: string[]
  skillStages: WritingSkillStage[]
  authorInputs?: GenerationAuthorInput[]
  output: 'visible-text' | 'structured-data'
  /** Finite semantic exceptions frozen before dispatch; no renderer-time contract changes. */
  outputOverrides?: { purpose: string; output: 'visible-text' | 'structured-data' }[]
  parentRootActionId?: string
  /** Explicit next-stage navigation from an atomically committed directory range. */
  continueDirectoryOperationId?: string
  /** Explicit batch lineage; only main creates the immutable batch intent. */
  batchId?: string
  batchIntent?: GenerationBatchIntent
  /** Main-issued before asynchronous drafting context reads. */
  preparationId?: string
  /** Main-issued context for identity-bound extraction from immutable finalized prose. */
  finalizedCharacterContextId?: string
  reviewRevisionContextId?: string
  /** Main-issued registration from an actual, confirmed Agent tool action. */
  agentWorkflowRegistrationId?: string
  /**
   * S10B 章节材料准入裁决（脱敏收据）。写稿在 begin 时提供；审稿/修稿在运行已开出、
   * 首个物理请求尚未产生时通过受控绑定 IPC 补入。主进程校验后冻进 sourceManifest。
   */
  materialDecision?: MaterialDecisionReceipt
}
export interface ExecuteGenerationRequest {
  handle: MainGenerationRunHandle
  invocationNonce: string
  task: GenerationTask
}
/**
 * D2：批次收口。
 *
 * 缺陷现场：批次写完后 `generation_runs.status` 永远停在 `running`，只有进程重启时
 * `recoverInterrupted()` 才会把它改写成 `paused` —— 也就是「成功」和「崩了」在库里长得一样。
 * 根因不是某条分支漏写，而是**没有任何一条路径负责写终态**。
 *
 * 写入点只此一处：渲染侧 workflow run 收尾 → 一个 IPC → 主进程按 root 幂等收口。
 * 边界取「workflow run 收尾」而不是「每次 attempt 结束」，否则「这一单元还要接着写」
 * 会被误判成整批完成。
 *
 * `aborted` 与 `failed` 不是一回事：`failed` = 工作流跑到了失败分支（有人执行了收口），
 * `aborted` = 执行者已经没了、由启动时的租约 fence 判死（D2 方案甲，2026-11-04）。
 * 混用会让「这批到底有没有跑过」重新失去答案 —— 那正是 D2 要消除的东西。
 * 它不由 seal 写入（`generation:seal` 只接前三个），只在主进程启动恢复时落库。
 */
export type GenerationSealOutcome = 'completed' | 'failed' | 'cancelled'
export interface SealGenerationRequest {
  handle: MainGenerationRunHandle
  outcome: GenerationSealOutcome
  /** 只接受白名单失败码；任意字符串会被主进程拒收，避免把自由文本写进账本。 */
  code?: string
}
export interface GenerationSealReceipt {
  runId: string
  rootActionId: string
  /** 该 root 下所有 run 收口后的状态（本次写的值）。 */
  runStatus: GenerationSealOutcome
  rootStatus: 'active' | 'paused' | 'cancelled' | 'sealed'
  /** 本次真正被改写的 run 条数；幂等重放时为 0。 */
  settledRuns: number
  /**
   * `runs-settled` = 只写了 run 终态，root 保留（还能接着写）；
   * `sealed` = root 一并封口（确认没有后续续写）；
   * `already-terminal` = 重放，什么都没改。
   */
  verdict: 'runs-settled' | 'sealed' | 'already-terminal'
}
export interface GenerationOwnerChannels {
  'generation:prepare-draft-context': { args: [PrepareDraftContextRequest]; return: PreparedDraftContext }
  'generation:commit-draft': { args: [GenerationDraftCommitRequest]; return: GenerationDraftCommitReceipt }
  /** CARD-1205：AI 味扫描日志落盘（旁路，失败只回 `success:false`，不影响生成/修稿）。 */
  'generation:record-slop-scan': { args: [RecordSlopScanRequest]; return: RecordSlopScanReceipt }
  /** SLOP-SUMMARY：每章一行扫描摘要（0 命中也写；同为旁路，失败只回 `success:false`）。 */
  'generation:record-slop-summary': { args: [RecordSlopSummaryRequest]; return: RecordSlopSummaryReceipt }
  'generation:read-context': { args: [{ handle: MainGenerationRunHandle }]; return: GenerationRecoveryContext }
  'generation:retry-draft-short-outline': { args: [{ handle: MainGenerationRunHandle; failedAttemptId: string }]; return: MainGenerationExecuteReceipt }
  'generation:begin-batch': { args: [BeginGenerationBatchRequest]; return: GenerationBatchProgress }
  'generation:read-batch': { args: [{ batchId: string }]; return: GenerationBatchProgress }
  'generation:list-batches': { args: []; return: GenerationBatchHistory[] }
  'generation:confirm-batch-finalization': { args: [{ batchId: string; chapterNumber: number; finalizationId: string }]; return: GenerationBatchProgress }
  'generation:list-directory-progress': { args: []; return: DirectoryGenerationProgress[] }
  'generation:compose-visible': { args: [MainGenerationRunHandle, string[], string | undefined, VisibleCompositionAlgorithm?]; return: VisibleCompositionReceipt }
  'generation:read-visible-composition': { args: [MainGenerationRunHandle]; return: VisibleCompositionReceipt | null }
  'generation:begin': { args: [BeginGenerationRequest]; return: MainGenerationRunView }
  'generation:bind-material-decision': { args: [{ handle: MainGenerationRunHandle; materialDecision: MaterialDecisionReceipt }]; return: MainGenerationRunView }
  'generation:execute': { args: [ExecuteGenerationRequest]; return: MainGenerationExecuteReceipt }
  'generation:read': { args: [MainGenerationRunHandle]; return: MainGenerationRunView }
  'generation:list': { args: []; return: MainGenerationRunView[] }
  /** D16：只回最近一次实际调用用过的模型；不回产物全文（启动期轻量回填用）。 */
  'generation:last-model': { args: []; return: { modelId: string; modelName: string } | null }
  'generation:cancel': { args: [MainGenerationRunHandle]; return: MainGenerationRunView }
  'generation:pause': { args: [MainGenerationRunHandle]; return: MainGenerationRunView }
  'generation:seal': { args: [SealGenerationRequest]; return: GenerationSealReceipt }
  'generation:resume': { args: [MainGenerationRunHandle]; return: MainGenerationRunView }
  'generation:restart': { args: [MainGenerationRunHandle, BeginGenerationRequest]; return: MainGenerationRunView }
  'generation:discard-candidate': { args: [MainGenerationRunHandle, string]; return: MainGenerationRunView }
}
export interface GenerationOwnerEvents {
  'generation:snapshot': MainGenerationSnapshot
  /** Volatile provider text for the active Writer display; never part of a run view or receipt. */
  'generation:reasoning': MainGenerationReasoningEvent
}

export function generationOutputContract(selection: BeginGenerationRequest): string | Readonly<Record<string, unknown>> {
  const overrides = selection.outputOverrides
  if (!['visible-text', 'structured-data'].includes(selection.output)
    || overrides !== undefined && (!Array.isArray(overrides) || overrides.length === 0 || overrides.length > 8
      || overrides.some(item => !item || Object.keys(item).some(key => !['purpose', 'output'].includes(key))
        || !/^[a-z0-9][a-z0-9:_-]{0,127}$/u.test(item.purpose)
        || !['visible-text', 'structured-data'].includes(item.output))
      || new Set(overrides.map(item => item.purpose)).size !== overrides.length))
    throw new Error('GENERATION_OUTPUT_CONTRACT_INVALID')
  return overrides ? { primary: selection.output, overrides: structuredClone(overrides) } : selection.output
}

/**
 * 输出合同的解析出口。
 *
 * ★ 合同有两种形态，**判形态只能走这两个函数，不要在调用点 `contract === 'visible-text'` 硬比**：
 * - 无 `outputOverrides` ⇒ 合同就是字符串 `'visible-text' | 'structured-data'`
 * - 有 `outputOverrides` ⇒ 合同是 `{ primary, overrides }` 对象
 *
 * 硬比字符串的后果是「带例外的 run 一律判失败」：W6 波 1 给世界观加了自审 + 资源抽取两个
 * `structured-data` 例外后，世界观主产物的 `composeVisible` 必然抛
 * `GENERATION_COMPOSITION_OUTPUT_INVALID`，而主产物本身完全合法。
 */
export function generationPrimaryOutput(contract: unknown): string | undefined {
  if (typeof contract === 'string') return contract
  if (!contract || typeof contract !== 'object') return undefined
  const primary = (contract as { primary?: unknown }).primary
  return typeof primary === 'string' ? primary : undefined
}

/**
 * 某次具体调用该产出什么形态：先在该 purpose 的显式例外里找，找不到回退主产物。
 *
 * 与 `generationPrimaryOutput` 的分工：**主产物通道**（`composeVisible` / 目录进度）
 * 只看 primary——例外 purpose 的结构化产物不是正文，不该被拼成 visible 正文；
 * **单次调用校验**（`main-generation-owner` 派发前比对 `task.output`）必须按 purpose 解析。
 */
export function generationOutputForPurpose(contract: unknown, purpose: string): string | undefined {
  if (typeof contract === 'string') return contract
  if (!contract || typeof contract !== 'object') return undefined
  const overrides = (contract as { overrides?: unknown }).overrides
  if (Array.isArray(overrides)) {
    const hit = overrides.find(item => !!item && typeof item === 'object'
      && (item as { purpose?: unknown }).purpose === purpose)
    const output = (hit as { output?: unknown } | undefined)?.output
    if (typeof output === 'string') return output
  }
  return generationPrimaryOutput(contract)
}
