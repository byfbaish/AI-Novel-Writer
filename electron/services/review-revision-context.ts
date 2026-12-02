import type Database from 'better-sqlite3'
import { isDeepStrictEqual } from 'node:util'
import type { ExpectedDraftSource, NovelConfig } from '../../src/shared/ipc-channels'
import type { PrepareReviewRevisionRequest, ReviewMaterialIdentity, ReviewRevisionContext } from '../../src/shared/review-revision-generation'
import { parseHumanConfirmedReviewSnapshot, serializeHumanConfirmedReviewSnapshot } from '../../src/shared/human-confirmed-review'
import { freezeChapterGoals } from '../../src/shared/chapter-goal-review'
import { findBlueprintContinuityRisks } from '../../src/shared/consistency-preflight'
import { findObjectStateConflicts } from '../../src/shared/object-state-consistency'
import { formatCharacterStateLines } from '../../src/shared/character-state-lines'
import { formatStoryDayAnchorLines } from '../../src/shared/story-day-anchor'
import { ProjectCoreRepository } from '../repositories/project-core-repository'
import { CharacterRepository } from '../repositories/character-repository'
import { BlueprintRepository } from '../repositories/blueprint-repository'
import { SummaryRepository } from '../repositories/summary-repository'
import { ConsistencyExemptionRepository } from '../repositories/consistency-exemption-repository'
import { ReviewRepository } from '../repositories/review-repository'
import { ReviewCycleRepository } from '../repositories/review-cycle-repository'
import { textHash } from '../repositories/generation-run-repository'
import { blueprintValidity, readDerivedReadContext } from './derived-validity'

export const REVIEW_REVISION_OPERATIONS = ['review-chapter', 'refine-draft', 'refine-from-review'] as const
const fail = (): never => { throw new Error('GENERATION_REVIEW_CONTEXT_INVALID') }

/** Reconstruct only the original author selection, never a newer manuscript or confirmation. */
export function reviewRevisionRequest(context: ReviewRevisionContext): PrepareReviewRevisionRequest {
  return { operation: context.operation, draftId: context.source.id,
    expectedDraft: { chapterNumber: context.source.chapterNumber, version: context.source.version,
      status: context.source.status, contentHash: context.sourceHash },
    authorInputs: structuredClone(context.authorInputs), uiLocale: context.uiLocale,
    ...(context.confirmation ? { reviewSourceId: context.confirmation.reviewSourceId, confirmedReviewContent: context.confirmation.content } : {}),
    ...(context.recheck ? { reviewCycleId: context.recheck.cycleId, expectedMergedHash: context.recheck.mergedHash } : {}) }
}

/**
 * Captured DB is the authority. The returned material is also re-read on dispatch/resume/save.
 *
 * Only the project id enters the captured identity: the session lease (`epoch`) is deliberately
 * NOT an input, so the result is a pure function of `(db, request)` and therefore identical across
 * a reopen. The live lease is attached to the `SourceRef` at the point of use instead.
 */
export function captureReviewRevisionContext(db: Database.Database, request: PrepareReviewRevisionRequest,
  projectId: string, frozenRecheckVersion?: 1 | 2): ReviewRevisionContext {
  if (!request || Object.keys(request).some(key => !['operation', 'draftId', 'expectedDraft', 'reviewSourceId', 'confirmedReviewContent', 'reviewCycleId', 'expectedMergedHash', 'authorInputs', 'uiLocale'].includes(key))
    || !REVIEW_REVISION_OPERATIONS.includes(request.operation) || !Number.isSafeInteger(request.draftId) || request.draftId < 1
    || !['zh-CN', 'en-US'].includes(request.uiLocale) || !request.expectedDraft
    || Object.keys(request.expectedDraft).some(key => !['chapterNumber', 'version', 'status', 'contentHash'].includes(key))
    || !Array.isArray(request.authorInputs) || request.authorInputs.length > 2) fail()
  const allowedInputs = request.operation === 'refine-draft' ? ['user-prompt', 'merged-guidance'] : request.operation === 'review-chapter' ? ['review-focus'] : []
  if (new Set(request.authorInputs.map(item => item?.id)).size !== request.authorInputs.length
    || request.authorInputs.some(item => !item || Object.keys(item).some(key => !['id', 'text'].includes(key))
      || !allowedInputs.includes(item.id) || typeof item.text !== 'string' || Buffer.byteLength(item.text) > 8 * 1024 * 1024)) fail()
  if (request.operation !== 'refine-from-review' && (request.reviewSourceId !== undefined || request.confirmedReviewContent !== undefined)) fail()
  const recheckRequested = request.reviewCycleId !== undefined || request.expectedMergedHash !== undefined
  if (recheckRequested && (request.operation !== 'review-chapter' || typeof request.reviewCycleId !== 'string'
    || !request.reviewCycleId.trim() || typeof request.expectedMergedHash !== 'string')) fail()
  return db.transaction((): ReviewRevisionContext => {
    const source = db.prepare('SELECT d.id,d.chapter_number AS chapterNumber,d.version,d.status,c.body AS content FROM drafts d JOIN contents c ON c.id=d.content_id WHERE d.id=?')
      .get(request.draftId) as ExpectedDraftSource | undefined
    const latest = source && db.prepare("SELECT id FROM drafts WHERE chapter_number=? AND status IN ('draft','revised','reviewed','finalized') ORDER BY version DESC,id DESC LIMIT 1").pluck().get(source.chapterNumber)
    if (!source || latest !== source.id || !isDeepStrictEqual(request.expectedDraft,
      { chapterNumber: source.chapterNumber, version: source.version, status: source.status, contentHash: textHash(source.content) }))
      throw new Error('GENERATION_REVIEW_SOURCE_CHANGED')
    let recheck: ReviewRevisionContext['recheck']
    if (recheckRequested) {
      const plan = ReviewCycleRepository.planRecheck(request.reviewCycleId!, db)
      if (plan.disposition !== 'required' || !plan.context || plan.context.mergedHash !== request.expectedMergedHash
        || textHash(source.content) !== plan.context.mergedHash) throw new Error('GENERATION_REVIEW_RECHECK_NOT_REQUIRED')
      recheck = frozenRecheckVersion === 1 ? { ...plan.context, version: 1 } : plan.context
    }
    const core = ProjectCoreRepository.get(db)
    if (!core) throw new Error('GENERATION_REVIEW_CONTEXT_INVALID')
    const config: NovelConfig = { genre: core.genre, subGenre: core.subGenre, targetAudience: core.targetAudience,
      totalChapters: core.totalChapters, wordsPerChapter: core.wordsPerChapter, writingLanguage: core.writingLanguage,
      creativeStrategy: core.creativeStrategy, narrativeThreadDormantChapterThreshold: core.narrativeThreadDormantChapterThreshold,
      plotStructure: core.plotStructure as NovelConfig['plotStructure'], narrativePOV: core.narrativePov as NovelConfig['narrativePOV'],
      writingStyle: core.writingStyle, referenceWorks: core.referenceWorks, globalGuidance: core.globalGuidance,
      goldenFinger: core.goldenFinger, coreOutline: core.coreOutline, worldSetting: core.worldSetting, protagonistProfile: core.protagonistProfile }
    let confirmation: ReviewRevisionContext['confirmation']
    if (request.operation === 'refine-from-review') {
      if (!Number.isSafeInteger(request.reviewSourceId) || request.reviewSourceId! < 1 || typeof request.confirmedReviewContent !== 'string') fail()
      const stored = ReviewRepository.getFull(request.reviewSourceId!, db)
      const snapshot = stored && parseHumanConfirmedReviewSnapshot(stored.content)
      const requested = parseHumanConfirmedReviewSnapshot(request.confirmedReviewContent!)
      const original = snapshot && ReviewRepository.getFull(snapshot.sourceReviewId, db)
      if (!stored || !snapshot || !requested || !original || snapshot.sourceReviewId === stored.id
        || !isDeepStrictEqual(stored.sourceDraft, source) || !isDeepStrictEqual(snapshot.sourceDraft, source)
        || !isDeepStrictEqual(original.sourceDraft, source) || stored.baseDraftId !== source.id || original.baseDraftId !== source.id
        || !snapshot.items.some(item => item.decision === 'apply')
        || serializeHumanConfirmedReviewSnapshot(snapshot) !== serializeHumanConfirmedReviewSnapshot(requested))
        throw new Error('GENERATION_REVIEW_CONFIRMATION_CHANGED')
      confirmation = { reviewSourceId: stored.id, content: serializeHumanConfirmedReviewSnapshot(snapshot), snapshot,
        originalReviewContentHash: textHash(original.content) }
    }
    const blueprintRows = BlueprintRepository.getAll(db)
      .filter(row => row.chapterNumber >= source.chapterNumber && row.chapterNumber <= source.chapterNumber + 5)
    // 喂给审稿的这批蓝图里只要有基于旧大纲的，审稿结论就建立在过期事实上
    // （P2-2 期 2，§5.3 A 类）。按章收窄让这里几乎不误伤：作者只改了第 33 章时，
    // 第 31 章的卡判 `valid`（它写于 31 被改之前的那一版之后），只有 33 会挡住。
    const blueprintContext = readDerivedReadContext(db)
    const blueprintSourceRefs = BlueprintRepository.readSourceRefs(db)
    const staleBlueprint = blueprintRows.find(row => blueprintValidity(
      blueprintContext, blueprintSourceRefs.get(row.chapterNumber), row.chapterNumber,
    ).state === 'stale')
    if (staleBlueprint) {
      throw new Error(
        `第${staleBlueprint.chapterNumber}章的章节卡基于的上游已经改过了，`
        + '请先核对这批章节卡，再重新发起评审',
      )
    }
    const blueprints = blueprintRows
      .map(({ chapterNumber, title, role, purpose, keyEvents, characters, suspenseHook, userGuidance, notes }) =>
        ({ chapterNumber, title, role, purpose, keyEvents, characters, suspenseHook, userGuidance, notes }))
    const currentBlueprint = blueprints.find(row => row.chapterNumber === source.chapterNumber)
    const projections = SummaryRepository.listFinalizedContinuityBefore(source.chapterNumber, db)
    const rows = db.prepare("SELECT d.id,d.chapter_number,d.version,c.body,o.finalization_id,o.chapter_title,o.content_hash,o.content_snapshot FROM drafts d JOIN contents c ON c.id=d.content_id LEFT JOIN finalization_outbox o ON o.draft_id=d.id WHERE d.status='finalized' AND d.chapter_number < ? AND NOT EXISTS (SELECT 1 FROM drafts n WHERE n.chapter_number=d.chapter_number AND n.status='finalized' AND (n.version>d.version OR n.version=d.version AND n.id>d.id)) ORDER BY d.chapter_number,d.id")
      .all(source.chapterNumber) as { id: number; chapter_number: number; version: number; body: string; finalization_id: string | null; chapter_title: string | null; content_hash: string | null; content_snapshot: string | null }[]
    const history = rows.map(row => {
      if (row.finalization_id && (row.content_hash !== textHash(row.body) || row.content_snapshot !== row.body))
        throw new Error('GENERATION_REVIEW_HISTORY_CHANGED')
      const contentHash = textHash(row.body)
      const sourceIdentity = row.finalization_id ? { draftId: row.id, finalizationId: row.finalization_id, chapterNumber: row.chapter_number, contentHash } : undefined
      const projection = projections.find(item => item.draftId === row.id && item.sourceStatus === 'current' && isDeepStrictEqual(item.source, sourceIdentity))
      // 只增不减：身份走共享选择契约，不改变任何现有消费方读取的字段。
      // 有终稿 outbox 凭据的是已证明的定稿；否则是旧版定稿（legacy），两者都不是 author。
      // 身份**不含会话租约**：租约由使用方按当前会话补上，重开后同一份材料身份逐字段不变。
      const materialIdentity: ReviewMaterialIdentity = { projectId,
        sourceId: `finalized:${row.id}`, revision: row.id, contentHash,
        provenance: row.finalization_id ? 'finalized' : 'legacy' }
      return { draftId: row.id, chapterNumber: row.chapter_number, chapterTitle: row.chapter_title ?? '', content: row.body,
        identity: materialIdentity, ...(sourceIdentity ? { source: sourceIdentity } : {}), ...(projection ? { projection } : {}) }
    })
    // The draft already records the author's selected predecessor. Never substitute a newer row.
    const dependencies = JSON.parse(db.prepare('SELECT source_dependencies FROM drafts WHERE id=?').pluck().get(source.id) as string)
    if (!Array.isArray(dependencies)) throw new Error('GENERATION_REVIEW_HISTORY_CHANGED')
    let predecessor: ReviewRevisionContext['predecessor']
    for (const dependency of dependencies) {
      if (dependency?.kind !== undefined && dependency.kind !== 'candidate') continue
      if (!Number.isSafeInteger(dependency?.draftId) || typeof dependency.contentHash !== 'string')
        throw new Error('GENERATION_REVIEW_HISTORY_CHANGED')
      const row = db.prepare('SELECT d.id,d.chapter_number,d.version,d.status,c.body FROM drafts d JOIN contents c ON c.id=d.content_id WHERE d.id=?')
        .get(dependency.draftId) as { id: number; chapter_number: number; version: number; status: string; body: string } | undefined
      if (!row || textHash(row.body) !== dependency.contentHash || !['draft', 'revised', 'reviewed', 'finalized', 'archived'].includes(row.status))
        throw new Error('GENERATION_REVIEW_HISTORY_CHANGED')
      if (row.chapter_number !== source.chapterNumber - 1 || history.some(item => item.draftId === row.id)) continue
      if (predecessor) throw new Error('GENERATION_REVIEW_HISTORY_CHANGED')
      predecessor = { draftId: row.id, chapterNumber: row.chapter_number, chapterTitle: '', content: row.body,
        identity: { projectId, sourceId: `candidate:${row.id}`, revision: row.version,
          contentHash: dependency.contentHash, provenance: 'generated' } }
    }
    const activeIds = new Set((db.prepare('SELECT character_id FROM characters WHERE retired=0').all() as { character_id: string }[]).map(row => row.character_id))
    const authorCards = CharacterRepository.getAll(db).filter(card => card.characterId && activeIds.has(card.characterId))
    // 审稿侧要判「这一章有没有把状态写错」，因此需要**全量快照（含派生项）**。
    // 2026-10-21 之前这里只放行 `kind === 'author'`，而库内状态全部是 `derived`
    // （定稿抽取的产物）⇒ 实测审稿 input 拿到的是「（暂无）」，等于没有状态可校，
    // 而正文里恰恰写着「四枚灵石、三天量活气散」这类可核对的值。
    //
    // 现在：author 与 derived 都注入，derived 逐字段标「·派生」；legacy 仍跳过。
    // 章号过滤在 formatCharacterStateLines 内完成 —— 晚于本章的状态不注入。
    const stateLines = formatCharacterStateLines(authorCards, {
      writingLanguage: core.writingLanguage,
      upToChapter: source.chapterNumber,
    })
    /**
     * CH1-K1：章内物件状态对账的 findings 与既有预检 findings **合并成同一份**，
     * 下游仍只有 `buildReviewGenerationReport` 那一次 `mergeConsistencyFindingsIntoReview`
     * （不新增第二个并入通道）。
     *
     * 为什么落在这里而不是落进 `buildReviewGenerationReport` 内部：那个函数会被
     * `verifyM03ReviewCycle` 在**每次**新建审稿时对全库 receipt 重放，并用重建结果的哈希
     * 与存档比对（`electron/migrations/m03-review-cycle.ts:126`、`:250-254`）。若在重建函数
     * 里现场计算，老 receipt 的重建结果会随规则变化而变 ⇒ 全库验签失败。落在这里则
     * findings 随 context 一起冻存，重放读的是存下来的那一份，字节不变。
     */
    const exemptions = ConsistencyExemptionRepository.list(db)
    const objectStateFindings = findObjectStateConflicts(source.content, {
      chapterNumber: source.chapterNumber,
      exemptions,
    })
    // W2：日序锚块。只列**已定稿且有日序**的章 —— 本章尚未定稿，所以它自己的日序
    // 只能由审稿从正文推、再和第 1 章的 t0 对齐。缺失的章显式标「缺失」，不是 0。
    const storyDayAnchors = formatStoryDayAnchorLines(
      history.flatMap(item => (item.projection
        ? [{
            chapterNumber: item.projection.chapterNumber,
            storyDayOffset: item.projection.storyDayOffset ?? null,
            storyDayLabel: item.projection.storyDayLabel ?? null,
          }]
        : [])),
      { writingLanguage: core.writingLanguage, currentChapter: source.chapterNumber },
    )
    return { version: 1, operation: request.operation, source, sourceHash: textHash(source.content), config,
      writingLanguage: core.writingLanguage, uiLocale: request.uiLocale, authorInputs: structuredClone(request.authorInputs),
      characterStates: stateLines || (core.writingLanguage === 'en-US' ? '(none)' : '（暂无）'),
      ...(storyDayAnchors ? { storyDayAnchors } : {}),
      worldbuilding: core.worldbuilding, history, blueprints, ...(predecessor ? { predecessor } : {}),
      frozenGoals: freezeChapterGoals(source.chapterNumber, currentBlueprint?.keyEvents,
        // 作者可在大纲 / 世界观设定 / 角色备注里，用独占一行的
        // 「【第N章必现】具体要求」声明该章的必现项（见 shared/chapter-goal-review.ts）。
        // 大纲此前不是扫描面 —— 于是作者"想让某一章必须出现某件事"只能写进设定或角色备注。
        // 接上大纲后：普通正文行完全不受影响（正则要求整行只有该标记），
        // 而写在章标题下的一行标记会直接成为该章审稿的必现项。
        [core.worldSetting, core.synopsis, ...authorCards.map(card => card.notes)]),
      preflightFindings: [
        ...(currentBlueprint
          ? findBlueprintContinuityRisks(
            history.flatMap(item => item.projection ? [item.projection] : []), currentBlueprint, exemptions,
          )
          : []),
        ...objectStateFindings,
      ],
      ...(confirmation ? { confirmation } : {}), ...(recheck ? { recheck } : {}) }
  })()
}
