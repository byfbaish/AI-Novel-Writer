import { randomUUID } from 'node:crypto'

import type {
  ChapterDeletionOperation,
  ChapterDeletionResult,
  DeleteFinalizedChapterRequest,
} from '../../src/shared/chapter-deletion'
import { ChapterDeletionRepository } from '../repositories/chapter-deletion-repository'
import { DraftRepository } from '../repositories/draft-repository'
import { FinalizationRepository } from '../repositories/finalization-repository'
import { PostProcessRepository } from '../repositories/post-process-repository'
import { knowledgeBaseLoader } from './knowledge-base-loader'
import {
  readManuscriptDeletionReservation,
  releaseManuscriptDeletionReservation,
  removePublishedManuscript,
  reserveManuscriptDeletionTarget,
} from './manuscript-publisher'
import { readPortableRuntimeFreeze } from './portable-runtime-freeze'

export interface ChapterDeletionProjectionCleaner {
  removeManuscript(projectRoot: string, targetFileName: string): Promise<void>
  removeKnowledgeDocument(projectRoot: string, documentId: string): Promise<void>
}

/** 「重建第 N 章起」的收据（卡 151fcb00 §3.1）。 */
export interface ChapterRebuildResult {
  success: boolean
  /** 本次重建的起始章（界面按它复查「重建第 N 章起」）。 */
  rebuildFromChapter?: number
  /** 实际被转入历史的最后一章；没有草稿可归档时为 undefined。 */
  throughChapter?: number
  archivedDraftIds?: number[]
  error?: string
}

/** 「退回草稿」的收据（卡 151fcb00 §3.2）：多带一个新承接行的 id。 */
export interface ChapterRevertResult extends ChapterDeletionResult {
  /**
   * 作者退回后**应当编辑的那一行**（新版本草稿）。
   * 旧行已转入历史、正文与哈希永久冻结；界面若仍拿着旧 id 让作者编辑，就会被归档守卫拒掉。
   */
  restoredDraftId?: number
}

export interface ChapterDeletionServiceOptions {
  createOperationId?: () => string
  cleaner?: ChapterDeletionProjectionCleaner
}

const defaultCleaner: ChapterDeletionProjectionCleaner = {
  removeManuscript: removePublishedManuscript,
  async removeKnowledgeDocument(projectRoot, documentId) {
    const result = await knowledgeBaseLoader.run((kb) => kb.removeDocument(documentId, projectRoot))
    if (result !== true) {
      if (result && typeof result === 'object' && 'errorCode' in result) {
        throw new Error('知识库原生模块不可用')
      }
      throw new Error('知识库未确认文档已删除')
    }
  },
}

function operationError(operation: ChapterDeletionOperation): string | undefined {
  const failures = [
    operation.manuscriptStatus === 'failed'
      ? `实体稿清理失败：${operation.manuscriptError || '未知错误'}`
      : '',
    operation.knowledgeStatus === 'failed'
      ? `知识库清理失败：${operation.knowledgeError || '未知错误'}`
      : '',
  ].filter(Boolean)
  return failures.length > 0 ? failures.join('；') : undefined
}

function legacyKnowledgeAuthorizationRequired(
  operation: ChapterDeletionOperation,
): ChapterDeletionResult {
  return {
    success: false,
    committed: false,
    operation,
    error: '旧定稿缺少可靠知识文档身份，已保留章节事实和知识库内容；请人工核对后确认没有需要应用自动删除的知识投影',
  }
}

function frozenLegacyOperation(projectRoot: string, operation: ChapterDeletionOperation): ChapterDeletionResult | null {
  if (!readPortableRuntimeFreeze(projectRoot).isFrozen('chapter_deletion_operations', operation.operationId)) return null
  return { success: false, committed: false, error: '旧项目章节删除操作仅保留为历史，不能在新项目中重试或继续清理' }
}

export class ChapterDeletionService {
  private readonly createOperationId: () => string
  private readonly cleaner: ChapterDeletionProjectionCleaner

  constructor(options: ChapterDeletionServiceOptions = {}) {
    this.createOperationId = options.createOperationId ?? randomUUID
    this.cleaner = options.cleaner ?? defaultCleaner
  }

  async delete(
    projectRoot: string,
    request: DeleteFinalizedChapterRequest,
  ): Promise<ChapterDeletionResult> {
    const replayed = await this.resumeExistingOperation(projectRoot, request, '章节删除请求与已冻结操作身份不匹配', false)
    if (replayed) return replayed
    const requiresLegacyKnowledgeAuthorization = this.requiresLegacyKnowledgeAuthorization(request)
    const reserved = this.reserveManuscriptBeforeBegin(projectRoot, request)
    let frozen: ChapterDeletionOperation
    try {
      frozen = ChapterDeletionRepository.begin({
        operationId: this.createOperationId(),
        draftId: request.draftId,
        chapterNumber: request.chapterNumber,
        legacyKnowledgeAuthorizationRequired: requiresLegacyKnowledgeAuthorization,
      })
    } catch (error) {
      // 事务回滚 = 这张收据没落地，本次新建的占位必须撤回，否则这个名字会被永久避开。
      if (reserved) releaseManuscriptDeletionReservation(projectRoot, reserved)
      throw error
    }
    if (requiresLegacyKnowledgeAuthorization) {
      return legacyKnowledgeAuthorizationRequired(frozen)
    }
    return this.resume(projectRoot, frozen.operationId)
  }

  /**
   * 退回草稿（2026-10-23）：撤销定稿事实，**保留正文与草稿行**。
   *
   * 与 `delete` 共用同一条 begin → resume：投影清理（正文实体稿、知识库）完全一样，
   * 差别只在 `begin({ keepDraft: true })` —— 它删收据与派生、但不删 drafts/contents。
   */
  async revert(
    projectRoot: string,
    request: DeleteFinalizedChapterRequest,
  ): Promise<ChapterRevertResult> {
    const replayed = await this.resumeExistingOperation(projectRoot, request, '退回草稿请求与已冻结操作身份不匹配', true)
    if (replayed) return this.withRestoredDraftId(replayed, request)
    /**
     * 旧定稿（无可验证的知识文档 ID）**不开退回通道**。
     *
     * 原因：`confirmLegacyKnowledgeAbsent` 走到的是删除分支（会真的删草稿），
     * 而「退回草稿」绝不能删草稿。与其让作者在确认框里踩一个会毁正文的岔路，
     * 不如在这里直接拒绝并给出可行替代。
     */
    if (this.requiresLegacyKnowledgeAuthorization(request)) {
      return {
        success: false,
        committed: false,
        error: '该章是旧定稿且没有可验证的知识文档身份，退回草稿可能留下无法清理的知识投影；'
          + '请先在知识库手动清理这一章的文档，或使用「删除正文」明确删除整章',
      }
    }
    const reserved = this.reserveManuscriptBeforeBegin(projectRoot, request)
    let begun: ChapterDeletionOperation
    try {
      begun = ChapterDeletionRepository.begin({
        operationId: this.createOperationId(),
        draftId: request.draftId,
        chapterNumber: request.chapterNumber,
        keepDraft: true,
      })
    } catch (error) {
      if (reserved) releaseManuscriptDeletionReservation(projectRoot, reserved)
      throw error
    }
    return this.withRestoredDraftId(await this.resume(projectRoot, begun.operationId), request)
  }

  /**
   * 退回成功后，把「作者该编辑的那一行」一并返回（卡 151fcb00 §3.2）。
   *
   * 退回走的是派生新版本行：旧行归档、正文冻结，可编辑的只有新行。界面若继续拿请求里的
   * 旧 draft id 去开编辑器，会撞上归档守卫（`DRAFT_ARCHIVED_IMMUTABLE`）；所以由主进程直接
   * 告诉它新 id，而不是让界面自己猜「同章 version = max」。
   */
  private withRestoredDraftId(
    result: ChapterDeletionResult,
    request: DeleteFinalizedChapterRequest,
  ): ChapterRevertResult {
    if (!result.success) return result
    const successor = DraftRepository.getLatestByChapter(request.chapterNumber)
    return successor && successor.id !== request.draftId
      ? { ...result, restoredDraftId: successor.id }
      : result
  }

  /**
   * 已存在同一草稿的操作收据时，怎么回应这次请求。`null` = 收据已作废，走全新流程。
   *
   * 关键一条：`completed` 不等于「现在也是完成态」。库被恢复/回滚之后，收据还写着
   * 已完成，事实却回到了定稿态；此时若直接返回成功，界面会报「已退回/已删除」，
   * 而数据一动没动 —— 2026-10-23 实机就是这么骗了作者一次。所以先复核事实。
   *
   * 第二条（M23）：收据的**语义**必须与本次请求一致。`delete` 与 `revert` 共用这张表
   * （按 `draft_id` 唯一），投影清理一样、只有 `begin` 里分岔，所以语义不一致时
   * 绝不能复用 —— 那会出现「报已退回、实则一次没跑」，或「退回请求把中断的删除跑完」。
   * 注意顺序：**先**作废陈旧收据（事实已回滚，那条收据本来就不描述现实），**再**比语义。
   * 反过来会让恢复过数据的历史草稿永远退不回去。
   */
  private async resumeExistingOperation(
    projectRoot: string,
    request: DeleteFinalizedChapterRequest,
    mismatchError: string,
    keepDraft: boolean,
  ): Promise<ChapterDeletionResult | null> {
    const existing = ChapterDeletionRepository.getByDraftId(request.draftId)
    if (!existing) return null
    if (existing.draftId !== request.draftId || existing.chapterNumber !== request.chapterNumber) {
      return { success: false, committed: false, error: mismatchError }
    }
    const frozen = frozenLegacyOperation(projectRoot, existing)
    if (frozen) return frozen
    if (
      existing.status === 'completed'
      && ChapterDeletionRepository.factsStillActionable(request.draftId)
    ) {
      ChapterDeletionRepository.discard(existing.operationId)
      return null
    }
    if (existing.keepDraft !== keepDraft) {
      return {
        success: false,
        committed: false,
        operation: existing,
        error: existing.keepDraft
          ? '该章已有一条「退回草稿」收据，不能当作「删除正文」继续；请先在草稿箱确认该章状态再重试'
          : '该章已有一条「删除正文」收据，不能当作「退回草稿」继续；请先在草稿箱确认该章状态再重试',
      }
    }
    if (existing.legacyKnowledgeAuthorization === 'required') {
      return legacyKnowledgeAuthorizationRequired(existing)
    }
    return this.resume(projectRoot, existing.operationId)
  }

  private requiresLegacyKnowledgeAuthorization(request: DeleteFinalizedChapterRequest): boolean {
    const finalization = FinalizationRepository.getByDraftId(request.draftId)
    if (!finalization || finalization.knowledgeDocumentId) return false
    const run = PostProcessRepository.getLatestRun('chapter_finalize', String(request.chapterNumber))
    const hasKnowledgeProjection = !run || PostProcessRepository.getSteps(run.id)
      .some(step => step.stepKey === 'kb_import')
    return hasKnowledgeProjection
  }

  async confirmLegacyKnowledgeAbsent(
    projectRoot: string,
    operationId: string,
  ): Promise<ChapterDeletionResult> {
    const existing = ChapterDeletionRepository.get(operationId)
    if (existing) {
      const frozen = frozenLegacyOperation(projectRoot, existing)
      if (frozen) return frozen
    }
    const operation = ChapterDeletionRepository.confirmLegacyKnowledgeAbsent(operationId)
    return this.resume(projectRoot, operation.operationId)
  }

  async retry(projectRoot: string, operationId: string): Promise<ChapterDeletionResult> {
    const operation = ChapterDeletionRepository.get(operationId)
    if (!operation) {
      return { success: false, committed: false, error: '未找到可重试的章节删除操作' }
    }
    const frozen = frozenLegacyOperation(projectRoot, operation)
    if (frozen) return frozen
    if (operation.legacyKnowledgeAuthorization === 'required') {
      return legacyKnowledgeAuthorizationRequired(operation)
    }
    return this.resume(projectRoot, operationId)
  }

  listIncomplete(projectRoot: string): ChapterDeletionOperation[] {
    const freeze = readPortableRuntimeFreeze(projectRoot)
    return ChapterDeletionRepository.listIncomplete().filter(operation => !freeze.isFrozen('chapter_deletion_operations', operation.operationId))
  }

  /**
   * 「重建第 N 章起」（卡 151fcb00 §3.1 的 (c) 出口）。
   *
   * 只做**归档半边**：把第 N 章起仍在用的草稿转入历史（正文不删），随后由作者在
   * 既有的「批量创作」通道上按当前上游重写 —— 本卡不新造生成引擎，也不绕过
   * 既有的一致性预检与跨卷交接闸门。
   *
   * 已定稿章不在这里动：定稿是事实，要改必须走「退回草稿」（§3.2）。
   */
  rebuildFrom(chapterNumber: number): ChapterRebuildResult {
    if (!Number.isSafeInteger(chapterNumber) || chapterNumber < 1) {
      return { success: false, error: `重建起始章号无效：${String(chapterNumber)}` }
    }
    const archived = DraftRepository.archiveActiveFrom(chapterNumber)
    return {
      success: true,
      rebuildFromChapter: chapterNumber,
      throughChapter: archived.length > 0
        ? archived[archived.length - 1].chapterNumber
        : undefined,
      archivedDraftIds: archived.map(row => row.draftId),
    }
  }

  /**
   * 删除收据落地**之前**先登记占位（卡 d9117e48）。
   *
   * 时机不能挪到 `resume`：`begin` 会把 outbox 与草稿事实一起删掉，之后再也读不到
   * 「当初发布的是哪份正文」，占位就分不清盘上那份是旧稿还是作者刚放回的新稿。
   * 抢在 `begin` 前登记，还顺带堵住「begin 成功、进程被杀」的窗口。
   *
   * @returns 本次新建的目标文件名；已有占位（重试）时返回 `null`，绝不覆盖快照。
   */
  private reserveManuscriptBeforeBegin(
    projectRoot: string,
    request: DeleteFinalizedChapterRequest,
  ): string | null {
    const finalization = FinalizationRepository.getByDraftId(request.draftId)
    if (!finalization || !finalization.targetFileName) return null
    const created = reserveManuscriptDeletionTarget({
      projectRoot,
      targetFileName: finalization.targetFileName,
      finalizationId: finalization.finalizationId,
      chapterNumber: finalization.chapterNumber,
      chapterTitle: finalization.chapterTitle,
      content: finalization.contentSnapshot,
    })
    return created ? finalization.targetFileName : null
  }

  /**
   * 续跑清理前补登记占位。正常路径在 `begin` 前已经登记过，这里只兜底旧收据
   * （本机制之前落库、还没清完的）：那类收据的 outbox 已随 `begin` 删掉，
   * 读不到冻结正文，于是以「所有权不明」(`contentDigest` 空) 登记 ——
   * 清理时保留盘上文件、只清收据，绝不再按文件名猜着删。
   */
  private ensureManuscriptReservation(
    projectRoot: string,
    operation: ChapterDeletionOperation,
  ): void {
    if (operation.manuscriptStatus === 'not_required' || !operation.targetFileName) return
    if (readManuscriptDeletionReservation(projectRoot, operation.targetFileName)) return
    const finalization = FinalizationRepository.getByDraftId(operation.draftId)
    reserveManuscriptDeletionTarget({
      projectRoot,
      targetFileName: operation.targetFileName,
      finalizationId: finalization?.finalizationId || operation.finalizationId,
      chapterNumber: operation.chapterNumber,
      chapterTitle: finalization?.chapterTitle || operation.chapterTitle,
      content: finalization ? finalization.contentSnapshot : null,
    })
  }

  private async resume(projectRoot: string, operationId: string): Promise<ChapterDeletionResult> {
    let operation = ChapterDeletionRepository.get(operationId)
    if (!operation) return { success: false, committed: false, error: '章节删除操作不存在' }
    const frozen = frozenLegacyOperation(projectRoot, operation)
    if (frozen) return frozen
    if (operation.status === 'completed') {
      return { success: true, committed: true, operation }
    }

    operation = ChapterDeletionRepository.startAttempt(operationId)
    if (operation.manuscriptStatus === 'pending' || operation.manuscriptStatus === 'failed') {
      try {
        this.ensureManuscriptReservation(projectRoot, operation)
        await this.cleaner.removeManuscript(projectRoot, operation.targetFileName)
        operation = ChapterDeletionRepository.markProjection(operationId, 'manuscript', 'completed')
      } catch (error) {
        operation = ChapterDeletionRepository.markProjection(
          operationId,
          'manuscript',
          'failed',
          error instanceof Error ? error.message : String(error),
        )
      }
    }

    if (operation.knowledgeStatus === 'pending' || operation.knowledgeStatus === 'failed') {
      try {
        await this.cleaner.removeKnowledgeDocument(projectRoot, operation.knowledgeDocumentId)
        operation = ChapterDeletionRepository.markProjection(operationId, 'knowledge', 'completed')
      } catch (error) {
        operation = ChapterDeletionRepository.markProjection(
          operationId,
          'knowledge',
          'failed',
          error instanceof Error ? error.message : String(error),
        )
      }
    }

    operation = ChapterDeletionRepository.get(operationId) ?? operation
    const error = operationError(operation)
    return {
      success: operation.status === 'completed',
      committed: true,
      operation,
      ...(error ? { error } : {}),
    }
  }
}

export const chapterDeletionService = new ChapterDeletionService()
