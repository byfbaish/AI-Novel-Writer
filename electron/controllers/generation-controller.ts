import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type Database from 'better-sqlite3'
import type { GenerationOwnerChannels } from '../../src/shared/generation-owner-contract'
import type { CharacterProposalChannels } from '../../src/shared/character-proposal'
import type { FinalizedCharacterGenerationChannels } from '../../src/shared/finalized-character-generation'
import type { ReviewRevisionGenerationInvokeChannels } from '../../src/shared/review-revision-generation'
import type { AgentGenerationChannels } from '../../src/shared/agent-generation'
import type { ImportGenerationChannels } from '../../src/shared/import-generation'
import type { EditorInlineGenerationChannels } from '../../src/shared/editor-inline-generation'
import type { FinalizationGenerationChannels } from '../../src/shared/finalization-generation'
import type { GraphGenerationChannels } from '../../src/shared/graph-generation'
import type { LegacyRosterGenerationChannels } from '../../src/shared/legacy-roster-generation'
import { generationOutputContract } from '../../src/shared/generation-owner-contract'
import type { ModelProfile, ProjectSessionContext } from '../../src/shared/ipc-channels'
import { isProjectSessionContext } from '../../src/shared/project-session-context'
import { getBuiltinPromptTemplate } from '../../src/services/builtin-prompt-templates'
import { readBuiltinWritingSkill } from '../../src/shared/builtin-writing-skills'
import { getProjectDb, getCurrentProjectPath, onProjectDatabaseBeforeClose } from '../database'
import { getGlobalDataRoot } from '../services/app-data-locator'
import { getProjectDataRoot } from '../services/project-data-locator'
import { recordUnclassifiedGenerationError } from '../services/generation-error-diagnostics'
import { projectAccess } from '../services/project-access'
import { ModelExecutionLeaseRegistry } from '../services/model-execution-lease'
import { createMainGenerationOwner } from '../services/main-generation-owner'
import { readMainGenerationPolicy, TaskBudgetPreflightError } from '../services/main-generation-plan'
import { buildGenerationSourceBinding, rebuildGenerationSourceBinding } from '../services/generation-source-binding'
import { LegacyVectorMigrationBlockedError } from '../services/knowledge-base-migration-error'
import { readPortableCurrentAuthority } from '../services/portable-current-authority'
import type { MainGenerationRunHandle } from '../../src/services/generation/generation-runtime'
import type { BlueprintRangeCommitReceipt } from '../repositories/blueprint-repository'
import type { GenerationKnowledgeSnapshot } from '../../src/shared/generation-knowledge'
import { withKnowledgeSourceGate } from '../services/knowledge-source-gate'
import { KnowledgeBaseUnavailableError, knowledgeBaseLoader } from '../services/knowledge-base-loader'
import { getEmbeddingConfig } from './kb-controller'
import { recordAiSlopScan, recordAiSlopSummary } from '../services/ai-slop-scan-log'

type Owner = ReturnType<typeof createMainGenerationOwner>
type OwnerChannels = LegacyRosterGenerationChannels & GraphGenerationChannels & GenerationOwnerChannels & CharacterProposalChannels & FinalizedCharacterGenerationChannels & ReviewRevisionGenerationInvokeChannels & AgentGenerationChannels & ImportGenerationChannels & EditorInlineGenerationChannels & FinalizationGenerationChannels
const owners = new Map<Database.Database, { owner: Owner; session: ProjectSessionContext; subscribers: Set<WebContents> }>()
const ownerSessions = new WeakMap<Owner, ProjectSessionContext>()

/**
 * 兜底压缩会永久丢弃真因，只回显**类名**是最小可用的补偿。
 * 类名可能被人为构造，因此严格按标识符字符集裁剪，绝不透传任意文本。
 */
function safeErrorClassName(value: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/u.test(value) ? value : 'Error'
}

/**
 * 白名单内的错误码：原样透出。返回 `null` 表示这个错误会被压缩成 `GENERATION_REQUEST_FAILED:<类名>`。
 * 压缩时 message 会丢失，调用方据此决定是否落一份诊断记录。
 */
function classifiedErrorMessage(error: unknown): string | null {
  if (!(error instanceof Error)) return null
  if (error.message === 'SOURCE_DRAFT_CHANGED') return error.message
  // 卡 151fcb00 §3.1（判据 3）：上游定稿后又被改过 ⇒ 下游 `commit-draft` 永远抛这个码。
  // 它必须**原样**到 renderer，界面的「重建第 N 章起」才点得出来；压成
  // `GENERATION_REQUEST_FAILED:Error` 就等于让作者只看到「Error」两个字。
  if (error.message === 'GENERATION_DRAFT_SOURCE_STALE') return error.message
  return /^(?:GENERATION|ROOT_BUDGET|ARTIFACT|MAIN|CHARACTER|FINALIZED_CHARACTER|LEGACY_ROSTER)_[A-Z_]+$/u.test(error.message)
    ? error.message
    : null
}
/** Called synchronously inside the same SQLite transaction as the formal effect. */
export function assertGenerationSourcesCurrent(handle: MainGenerationRunHandle, blueprintRange?: { startChapter: number; endChapter: number }): void {
  const database = getProjectDb()
  const entry = database && owners.get(database)
  if (!entry) throw new Error('GENERATION_OWNER_REQUIRED')
  entry.owner.assertSourcesCurrent(handle, blueprintRange)
}
export function assertGenerationSynopsisCommit(handle: MainGenerationRunHandle, synopsis: string, expected: import('../repositories/project-core-repository').ProjectCoreSynopsisExpected): boolean {
  const database = getProjectDb(), entry = database && owners.get(database)
  if (!entry || !database?.inTransaction) throw new Error('GENERATION_OWNER_REQUIRED')
  return entry.owner.assertSynopsisCommit(handle, synopsis, expected)
}
export function commitGenerationPlotOutlineAuthorEdit(request: import('../repositories/project-core-repository').ProjectCoreSynopsisCommitRequest) {
  const database = getProjectDb(), entry = database && owners.get(database)
  if (!entry || !database?.inTransaction) throw new Error('GENERATION_OWNER_REQUIRED')
  return entry.owner.commitPlotOutlineAuthorEdit(request)
}
export function commitGenerationBlueprintAuthorEdit(request: import('../repositories/blueprint-repository').BlueprintRangeCommitRequest) {
  const database = getProjectDb(), entry = database && owners.get(database)
  if (!entry || !database?.inTransaction) throw new Error('GENERATION_OWNER_REQUIRED')
  return entry.owner.commitBlueprintAuthorEdit(request)
}
export function recordGenerationDirectoryCommit(handle: MainGenerationRunHandle, requestedRange: { startChapter: number; endChapter: number }, receipt: BlueprintRangeCommitReceipt) {
  const database = getProjectDb(), entry = database && owners.get(database)
  if (!entry || !database?.inTransaction) throw new Error('GENERATION_DIRECTORY_TRANSACTION_REQUIRED')
  return entry.owner.recordDirectoryCommit(handle, requestedRange, receipt)
}
export function withGenerationAgentChildEffect<T>(handle: MainGenerationRunHandle, effect: () => T): T {
  const database = getProjectDb(), entry = database && owners.get(database)
  if (!entry || !database?.inTransaction) throw new Error('GENERATION_OWNER_REQUIRED')
  return entry.owner.withAgentChildEffect(handle, effect)
}
export function assertImportGenerationSourcesCurrent(handle: MainGenerationRunHandle, slot?: import('../../src/shared/import-generation').ImportGenerationSlot, allowLegacyStyle = false): void {
  const database = getProjectDb(), entry = database && owners.get(database)
  if (!entry || !database?.inTransaction) throw new Error('GENERATION_OWNER_REQUIRED')
  entry.owner.assertImportGenerationSources(handle, slot, allowLegacyStyle)
}

export function registerGenerationController(options: {
  modelExecutionLeases: ModelExecutionLeaseRegistry
  loadModel: (id: string) => ModelProfile | null
  applyProxyConfig: () => void
}) {
  onProjectDatabaseBeforeClose(({ database }) => {
    const entry = owners.get(database)
    if (entry) { entry.owner.suspendForProjectClose(); owners.delete(database) }
  })
  const authorizedOwner = (session: ProjectSessionContext, event: IpcMainInvokeEvent) => {
    projectAccess.assertCurrentProjectContext(session, getCurrentProjectPath())
    const database = getProjectDb()
    if (!database) throw new Error('GENERATION_DATABASE_NOT_READY')
    let entry = owners.get(database)
    if (entry && (entry.session.projectId !== session.projectId || entry.session.leaseId !== session.leaseId)) {
      entry.owner.suspendForProjectClose()
      owners.delete(database)
      entry = undefined
    }
    if (!entry) {
      const captured = Object.freeze({ ...session })
      const subscribers = new Set<WebContents>()
      const sourceDependencies = { db: database, projectStorageRoot: getProjectDataRoot(captured.projectPath),
        globalDataRoot: getGlobalDataRoot(), readBuiltinSkill: readBuiltinWritingSkill,
        readBuiltinPrompt: (key: string, language: 'zh-CN' | 'en-US') => {
          const template = getBuiltinPromptTemplate(key, language)
          if (!template) throw new Error('GENERATION_BUILTIN_PROMPT_MISSING')
          return JSON.stringify(template)
        } }
      const owner = createMainGenerationOwner({ database, projectId: captured.projectId, epoch: captured.leaseId,
        assertCurrent: () => { projectAccess.assertCurrentProjectContext(captured, getCurrentProjectPath());
          if (getProjectDb() !== database) throw new Error('GENERATION_DATABASE_CHANGED') },
        leases: options.modelExecutionLeases, loadModel: options.loadModel, beforeDispatch: options.applyProxyConfig,
        transferOrigin: () => readPortableCurrentAuthority({ database, projectStorageRoot: sourceDependencies.projectStorageRoot,
          projectId: captured.projectId })?.originProjectId,
        buildBinding: (selection, modelReceipt, policy) => buildGenerationSourceBinding(sourceDependencies, { ...selection,
          projectId: captured.projectId, epoch: captured.leaseId, modelReceipt, policy, outputContract: generationOutputContract(selection) }).binding,
        rebuildBinding: (previous, modelReceipt) => rebuildGenerationSourceBinding(sourceDependencies, previous, captured.leaseId,
          modelReceipt, readMainGenerationPolicy(previous.sourceManifest.policy)).binding,
        onSnapshot: snapshot => { for (const subscriber of subscribers) {
          if (subscriber.isDestroyed()) subscribers.delete(subscriber)
          else subscriber.send('generation:snapshot', snapshot)
        } },
        onReasoning: reasoning => { for (const subscriber of subscribers) {
          if (subscriber.isDestroyed()) subscribers.delete(subscriber)
          else subscriber.send('generation:reasoning', reasoning)
        } },
      })
      entry = { owner, session: captured, subscribers }
      ownerSessions.set(owner, captured)
      owners.set(database, entry)
    }
    entry.subscribers.add(event.sender)
    return entry.owner
  }
  const guardKnowledge = async <T>(owner: Owner, snapshot: GenerationKnowledgeSnapshot | undefined, operation: () => T | Promise<T>): Promise<T> => {
    if (!snapshot) return operation()
    const session = ownerSessions.get(owner)!
    const projectStorageRoot = getProjectDataRoot(session.projectPath)
    return withKnowledgeSourceGate(projectStorageRoot, async () => {
      const { verifyGenerationKnowledge } = await import('../services/generation-knowledge-source')
      await verifyGenerationKnowledge({ projectStorageRoot, snapshot })
      projectAccess.assertCurrentProjectContext(session, getCurrentProjectPath())
      return operation()
    })
  }
  const readActionContext = (owner: Owner, handle: MainGenerationRunHandle) => {
    const context = owner.readContext(handle)
    if (context.draftSave.kind === 'changed') throw new Error('GENERATION_DRAFT_RECEIPT_INVALID')
    return context
  }
  function register<C extends keyof OwnerChannels>(channel: C, arity: number,
    handler: (owner: Owner, ...args: OwnerChannels[C]['args']) => OwnerChannels[C]['return'] | Promise<OwnerChannels[C]['return']>) {
    ipcMain.handle(channel, async (event, ...raw: unknown[]) => {
      const sessionCandidate = raw.pop()
      const session = isProjectSessionContext(sessionCandidate) ? sessionCandidate : undefined
      try {
        if (!session || raw.length !== arity && !(channel === 'generation:compose-visible' && raw.length === 3)) throw new Error('GENERATION_PROJECT_SESSION_REQUIRED')
        const result = await handler(authorizedOwner(session, event), ...raw as OwnerChannels[C]['args'])
        projectAccess.assertCurrentProjectContext(session, getCurrentProjectPath())
        return result
      } catch (error) {
        if (error instanceof TaskBudgetPreflightError) throw new Error(error.message)
        if (error instanceof KnowledgeBaseUnavailableError || error instanceof LegacyVectorMigrationBlockedError) throw new Error(error.code)
        const classified = classifiedErrorMessage(error)
        // 白名单之外的错误一律压成同一个码，真因会永久消失；带上类名至少能区分
        // 「第三方/Node 错误」与「本项目守卫写错文案」。只带类名，不带 message——
        // 所以完整原因落到项目自己的 debug/ 下（与 prompt-trace 同一约定），否则无从排查。
        if (!classified && session) recordUnclassifiedGenerationError(session.projectPath, String(channel), error)
        throw new Error(classified ?? `GENERATION_REQUEST_FAILED:${error instanceof Error ? safeErrorClassName(error.name) : 'NonError'}`)
      }
    })
  }
  register('generation:prepare-draft-context', 1, async (owner, request) => {
    const baseline = owner.draftPreparationBinding(request)
    const session = ownerSessions.get(owner)!
    const kb = await knowledgeBaseLoader.load()
    const knowledge = await kb.captureWritingKnowledgeSnapshot(request.query, session.projectPath, getEmbeddingConfig())
    return guardKnowledge(owner, knowledge, () => owner.prepareDraftContext(request, knowledge, baseline))
  })
  register('generation:begin', 1, (owner, request) => {
    if (request.operation === 'chapter-draft' && !request.preparationId) throw new Error('GENERATION_DRAFT_PREPARATION_REQUIRED')
    if (request.operation === 'chapter-draft' && !request.materialDecision) throw new Error('GENERATION_MATERIAL_DECISION_REQUIRED')
    if (request.operation !== 'chapter-draft' && request.materialDecision) throw new Error('GENERATION_MATERIAL_DECISION_INVALID')
    return guardKnowledge(owner, request.preparationId ? owner.preparedKnowledge(request.preparationId) : undefined, () => owner.begin(request))
  })
  register('generation:bind-material-decision', 1, (owner, request) =>
    owner.bindMaterialDecision(request.handle, request.materialDecision))
  register('character-proposal:stage', 1, (owner, request) => {
    if (request.source?.kind === 'legacy-roster-generation') throw new Error('GENERATION_LEGACY_ADMISSION_REQUIRED')
    return owner.characterProposals.stage(request.source)
  })
  register('character-proposal:read', 1, (owner, request) => owner.characterProposals.read(request.proposalBatchId))
  register('character-proposal:list-history', 0, owner => owner.characterProposals.listHistory())
  register('character-proposal:list-declined', 0, owner => owner.characterProposals.declinedCandidateNames())
  register('character-cast:list', 0, owner => owner.characterProposals.listCastDecisions())
  register('character-cast:register', 1, (owner, request) => owner.characterProposals.registerCastDecision(request))
  register('character-cast:revoke', 1, (owner, request) => owner.characterProposals.revokeCastDecision(request))
  register('character-proposal:list-pending-finalized', 0, owner => owner.characterProposals.listPendingFinalized())
  register('character-proposal:read-pending-finalized', 1, (owner, request) => owner.characterProposals.readPendingFinalized(request.proposalBatchId))
  register('character-proposal:approve', 1, (owner, request) => owner.approveCharacterProposal(request))
  register('character-proposal:cancel', 1, (owner, request) => owner.characterProposals.cancel(request))
  register('character-proposal:reopen', 1, (owner, request) => owner.characterProposals.reopen(request))
  register('character-identity:read', 0, owner => owner.characterProposals.identitySnapshot())
  register('finalized-character:read-context', 1, (owner, request) => owner.readFinalizedCharacterContext(request.draftId))
  register('finalized-character:commit', 1, (owner, request) => owner.commitFinalizedCharacterStates(request))
  register('finalized-character:list-state-candidates', 0, owner => owner.listPendingFinalizedCharacterStateCandidates())
  register('finalized-character:read-state-candidate', 1, (owner, request) => owner.readPendingFinalizedCharacterStateCandidate(request))
  register('finalized-character:decide-state-candidate', 1, (owner, request) => owner.decideFinalizedCharacterStateCandidate(request))
  register('finalized-character:list-card-deltas', 0, owner => owner.listPendingFinalizedCharacterCardDeltas())
  register('finalized-character:decide-card-delta', 1, (owner, request) => owner.decideFinalizedCharacterCardDelta(request))
  register('finalization-generation:read', 1, (owner, request) => owner.readFinalizationGeneration(request))
  register('finalization-generation:begin', 1, (owner, request) => owner.beginFinalizationGeneration(request))
  register('finalization-generation:execute', 1, (owner, request) => owner.executeFinalizationGeneration(request))
  register('finalization-generation:commit', 1, (owner, request) => owner.commitFinalizationGeneration(request))
  register('finalization-generation:cancel', 1, (owner, request) => owner.cancelFinalizationGeneration(request))
  register('graph-generation:begin', 1, (owner, request) => owner.beginGraphGeneration(request))
  register('graph-generation:read', 1, (owner, request) => owner.readGraphGeneration(request))
  register('graph-generation:execute', 1, (owner, request) => owner.executeGraphGeneration(request))
  register('graph-generation:confirm', 1, (owner, request) => owner.confirmGraphGeneration(request))
  register('graph-generation:cancel', 1, (owner, request) => owner.cancelGraphGeneration(request))
  register('legacy-roster:read-source', 0, owner => owner.readLegacyRosterSource())
  register('legacy-roster:adopt-existing', 1, (owner, request) => owner.adoptLegacyCards(request))
  register('legacy-roster:begin', 1, (owner, request) => owner.beginLegacyRosterGeneration(request))
  register('legacy-roster:read', 1, (owner, request) => owner.readLegacyRosterGeneration(request))
  register('legacy-roster:execute', 1, (owner, request) => owner.executeLegacyRosterGeneration(request))
  register('legacy-roster:stage', 1, (owner, request) => owner.stageLegacyRosterGeneration(request))
  register('legacy-roster:cancel', 1, (owner, request) => owner.cancelLegacyRosterGeneration(request))
  register('review-revision:prepare', 1, (owner, request) => owner.prepareReviewRevision(request))
  register('review-revision:commit-review', 1, (owner, request) => owner.commitReview(request))
  register('review-revision:commit-revision', 1, (owner, request) => owner.commitRevision(request))
  register('review-revision:read-recovery', 1, (owner, request) => owner.readReviewRevisionRecovery(request.handle))
  register('review-revision:probe-recovery', 1, (owner, request) => owner.probeReviewRevisionRecovery(request.handle))
  register('agent-generation:begin', 1, (owner, request) => owner.agents.begin(request))
  register('agent-generation:read', 1, (owner, request) => owner.agents.read(request.handle))
  register('import-generation:read', 1, (owner, request) => owner.readImportGeneration(request.slot))
  register('import-generation:execute', 1, (owner, request) => owner.executeImportGeneration(request))
  register('editor-inline:begin', 1, (owner, request) => owner.beginEditorInline(request))
  register('editor-inline:read-recovery', 1, (owner, request) => owner.readEditorInlineRecovery(request.handle))
  register('editor-inline:execute', 1, (owner, request) => owner.executeEditorInline(request.handle))
  register('editor-inline:cancel', 1, (owner, request) => owner.cancelEditorInline(request.handle))
  register('agent-generation:resume', 1, (owner, request) => owner.agents.resume(request.handle))
  register('agent-generation:round', 1, (owner, request) => owner.agents.executeRound(request))
  register('agent-generation:claim-tool', 1, (owner, request) => owner.agents.claimTool(request))
  register('agent-generation:finish-tool', 1, (owner, request) => owner.agents.finishTool(request))
  register('agent-generation:register-workflow', 1, (owner, request) => owner.agents.registerWorkflow(request.ref))
  register('agent-generation:commit-domain-tool', 1, (owner, request) => owner.agents.commitDomainTool(request.ref))
  register('generation:execute', 1, async (owner, request) => {
    const context = readActionContext(owner, request.handle)
    // Release the short KB guard after dispatch starts; author edits during generation remain possible.
    const started = await guardKnowledge(owner, context.knowledgeSnapshot, () => ({ result: owner.execute(request) }))
    return started.result
  })
  register('generation:retry-draft-short-outline', 1, async (owner, request) => {
    const context = readActionContext(owner, request.handle)
    const started = await guardKnowledge(owner, context.knowledgeSnapshot, () => ({ result: owner.retryDraftShortOutline(request) }))
    return started.result
  })
  register('generation:read', 1, (owner, handle) => owner.read(handle))
  register('generation:compose-visible', 4, (owner, handle, ids, hash, algorithm) => owner.composeVisible(handle, ids, hash, algorithm))
  register('generation:commit-draft', 1, (owner, request) => {
    const context = readActionContext(owner, request.handle)
    return guardKnowledge(owner, context.draftSave.kind === 'current' ? undefined : context.knowledgeSnapshot, () => owner.commitDraft(request))
  })
  register('generation:read-context', 1, (owner, request) => owner.readContext(request.handle))
  // CARD-1205：AI 味扫描日志落盘。旁路通道，不读 owner、不碰生成账本；
  // 不新增任何权限声明，只沿用主进程既有写盘能力（裁定 R5）。
  register('generation:record-slop-scan', 1, (_owner, request) => recordAiSlopScan(request))
  // SLOP-SUMMARY：每章一行扫描摘要（0 命中也写）。同为旁路，不读 owner、不碰生成账本。
  register('generation:record-slop-summary', 1, (_owner, request) => recordAiSlopSummary(request))
  register('generation:begin-batch', 1, (owner, request) => owner.beginBatch(request))
  register('generation:read-batch', 1, (owner, request) => owner.readBatch(request.batchId))
  register('generation:list-batches', 0, owner => owner.listBatches())
  register('generation:confirm-batch-finalization', 1, (owner, request) => owner.confirmBatchFinalization(request))
  register('generation:read-visible-composition', 1, (owner, handle) => owner.readVisibleComposition(handle))
  register('generation:list', 0, owner => owner.list())
  // D16：轻量通道，只回最近一次实际调用用过的模型，不返回产物全文（列表太重，不适合启动期拉）。
  register('generation:last-model', 0, owner => owner.lastModel())
  register('generation:list-directory-progress', 0, owner => owner.listDirectoryProgress())
  register('generation:pause', 1, (owner, handle) => owner.pause(handle))
  // D2：批次收口。渲染侧 workflow run 收尾调一次，主进程按 root 幂等 —— 唯一的终态写入点。
  register('generation:seal', 1, (owner, request) => owner.seal(request.handle, request.outcome, request.code))
  register('generation:cancel', 1, (owner, handle) => owner.cancel(handle))
  register('generation:resume', 1, (owner, handle) => guardKnowledge(owner, readActionContext(owner, handle).knowledgeSnapshot, () => owner.resume(handle)))
  register('generation:restart', 2, (owner, handle, request) => {
    if (request.operation === 'chapter-draft' && !request.preparationId) throw new Error('GENERATION_DRAFT_PREPARATION_REQUIRED')
    if (request.operation === 'chapter-draft' && !request.materialDecision) throw new Error('GENERATION_MATERIAL_DECISION_REQUIRED')
    if (request.operation !== 'chapter-draft' && request.materialDecision) throw new Error('GENERATION_MATERIAL_DECISION_INVALID')
    return guardKnowledge(owner, request.preparationId ? owner.preparedKnowledge(request.preparationId) : undefined, () => owner.restart(handle, request))
  })
  register('generation:discard-candidate', 2, (owner, handle, artifactId) => owner.discardCandidate(handle, artifactId))
}
