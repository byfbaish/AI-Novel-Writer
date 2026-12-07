import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>
const handlers = new Map<string, IpcHandler>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => handlers.set(channel, handler)),
  },
}))

import { closeProjectDatabase, getProjectDb } from '../../database'
import { openCanonicalProjectFixture as initProjectDatabase } from '../../../test/helpers/canonical-project-fixture'
import { addChunks, closeConnection, listDocuments } from '../../vector-store'
import { removeDocument, searchKnowledgeFTS } from '../../knowledge-base'
import { DraftRepository } from '../../repositories/draft-repository'
import { FinalizationRepository } from '../../repositories/finalization-repository'
import { PostProcessRepository } from '../../repositories/post-process-repository'
import { projectAccess } from '../../services/project-access'
import * as portableFreeze from '../../services/portable-runtime-freeze'
import { ChapterDeletionRepository } from '../../repositories/chapter-deletion-repository'
import { SummaryRepository } from '../../repositories/summary-repository'
import { ChapterDeletionService } from '../../services/chapter-deletion-service'
import { publishManuscript, removePublishedManuscript } from '../../services/manuscript-publisher'
import { registerChapterLifecycleController } from '../chapter-lifecycle-controller'

describe('chapter lifecycle deletion IPC', () => {
  let parentDirectory: string
  let projectRoot: string
  let projectSession: { projectId: string; leaseId: string; projectPath: string }
  let draftId: number
  let targetFileName: string

  beforeAll(() => registerChapterLifecycleController())

  beforeEach(async () => {
    parentDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-chapter-delete-'))
    const project = projectAccess.createProject(parentDirectory, 'novel')
    const lease = projectAccess.beginSession(project)
    projectRoot = lease.rootPath
    projectSession = {
      projectId: lease.projectId,
      leaseId: lease.leaseId,
      projectPath: lease.rootPath,
    }
    initProjectDatabase(projectRoot)

    draftId = DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '目标章节独有关键字',
      wordCount: 9,
    })
    const finalization = FinalizationRepository.commit({
      finalizationId: 'finalization-1',
      draftId,
      chapterNumber: 1,
      chapterTitle: '同名',
      content: '目标章节独有关键字',
      contentHash: 'target-hash',
      contentRevision: 1,
      targetFileName: '第1章 同名.txt',
    })
    targetFileName = finalization.targetFileName
    FinalizationRepository.linkKnowledgeDocument(draftId, 'finalized-document')
    await publishManuscript({
      projectRoot,
      targetFileName,
      chapterNumber: 1,
      chapterTitle: '同名',
      content: '目标章节独有关键字',
    })
    FinalizationRepository.markPublished(finalization.finalizationId)

    PostProcessRepository.createRun({
      triggerSourceType: 'chapter_finalize',
      triggerSourceId: '1',
      sourceLabel: '第1章定稿',
      steps: [{ key: 'kb_import', label: '导入知识库', critical: true }],
    })

    await addChunks(
      projectRoot,
      'finalized-document',
      targetFileName,
      ['目标章节独有关键字'],
      undefined,
      undefined,
      { corpusKind: 'project-knowledge' },
    )
    await addChunks(
      projectRoot,
      'reference-document',
      targetFileName,
      ['参考小说应保留关键字'],
      undefined,
      undefined,
      { corpusKind: 'reference', replacementMode: 'stable-id' },
    )
  })

  afterEach(async () => {
    closeProjectDatabase()
    projectAccess.invalidateCurrentSession()
    closeConnection(projectRoot)
    fs.rmSync(parentDirectory, { recursive: true, force: true })
  })

  it('removes a finalized chapter and only its frozen derived projections', async () => {
    const finalizationId = getProjectDb()!.prepare('SELECT finalization_id FROM finalization_outbox WHERE draft_id=?').pluck().get(draftId) as string
    for (const id of [`finalization:${finalizationId}`, 'finalization:unrelated']) {
      getProjectDb()!.prepare("INSERT INTO post_process_runs(id,trigger_source_type,trigger_source_id) VALUES(?,'chapter_finalize',?)").run(id,id)
      getProjectDb()!.prepare("INSERT INTO post_process_steps(run_id,step_key,label,critical) VALUES(?,'kb_import','知识',1)").run(id)
    }
    const rawHandler = handlers.get('chapter:delete-finalized')
    expect(rawHandler).toBeDefined()

    const result = await rawHandler!(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as {
      success: boolean
      committed: boolean
      operation?: { status: string }
      error?: string
    }

    expect(result).toMatchObject({
      success: true,
      committed: true,
      operation: { status: 'completed' },
    })
    expect(DraftRepository.getFull(draftId)).toBeNull()
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(false)
    expect(PostProcessRepository.getLatestRun('chapter_finalize', '1')).toBeNull()
    expect(PostProcessRepository.getLatestRun('chapter_finalize', `finalization:${finalizationId}`)).toBeNull()
    expect(PostProcessRepository.getLatestRun('chapter_finalize', 'finalization:unrelated')).not.toBeNull()

    await expect(listDocuments(projectRoot)).resolves.toEqual([
      expect.objectContaining({ id: 'reference-document', fileName: targetFileName }),
    ])
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.toEqual([])
    await expect(searchKnowledgeFTS('参考小说应保留关键字', projectRoot)).resolves.toEqual([
      expect.objectContaining({ fileName: targetFileName }),
    ])
  })

  it('库被恢复后，旧的 completed 收据不得冒充「已完成」（2026-10-23 实机）', async () => {
    // 1) 先真的删掉这一章：留下一条 completed 收据
    const remove = handlers.get('chapter:delete-finalized')!
    const first = await remove({}, { draftId, chapterNumber: 1 }, projectRoot, projectSession) as { success: boolean }
    expect(first.success).toBe(true)
    expect(DraftRepository.getFull(draftId)).toBeNull()

    // 2) 模拟「从备份恢复这一章」：同一章重新站起来一条定稿草稿。
    //    恢复不会改删除收据 —— 于是那条 completed 现在描述的是已经不成立的现实。
    const restoredId = DraftRepository.create({
      chapterNumber: 1,
      source: 'write',
      content: '目标章节独有关键字',
      wordCount: 9,
    })
    const restored = FinalizationRepository.commit({
      finalizationId: 'finalization-restored',
      draftId: restoredId,
      chapterNumber: 1,
      chapterTitle: '同名',
      content: '目标章节独有关键字',
      contentHash: 'target-hash',
      contentRevision: 1,
      targetFileName,
    })
    FinalizationRepository.linkKnowledgeDocument(restoredId, 'finalized-document')
    await publishManuscript({
      projectRoot,
      targetFileName,
      chapterNumber: 1,
      chapterTitle: '同名',
      content: '目标章节独有关键字',
    })
    FinalizationRepository.markPublished(restored.finalizationId)
    getProjectDb()!.prepare(
      'UPDATE chapter_deletion_operations SET draft_id = ?, finalization_id = ? WHERE chapter_number = 1',
    ).run(restoredId, 'finalization-restored')

    // 3) 退回草稿必须**真的执行**：拿旧收据回一句「已完成」会让界面报成功而数据不动。
    const revert = handlers.get('chapter:revert-finalized')!
    const result = await revert({}, { draftId: restoredId, chapterNumber: 1 }, projectRoot, projectSession) as {
      success: boolean
      committed: boolean
    }
    expect(result.success).toBe(true)
    expect(result.committed).toBe(true)
    expect(DraftRepository.getMeta(restoredId)!.status).toBe('archived')
    // 退回后同章必须出现 v2 承接行：正文与旧行一致、状态回到「已修订待定稿」（卡 151fcb00 §3.2）
    expect(getProjectDb()!.prepare(
      'SELECT d.version AS version, d.status AS status, c.body AS body'
        + ' FROM drafts d JOIN contents c ON c.id = d.content_id'
        + ' WHERE d.chapter_number = 1 AND d.version = (SELECT version + 1 FROM drafts WHERE id = ?)',
    ).get(restoredId)).toEqual({ version: 2, status: 'revised', body: DraftRepository.getFull(restoredId)!.content })
    expect(getProjectDb()!.prepare('SELECT COUNT(*) FROM finalization_outbox WHERE draft_id=?').pluck().get(restoredId)).toBe(0)
    // 陈旧收据已被作废并重新登记（同 draft 只有一条，且不再是那条旧的）
    const operations = getProjectDb()!.prepare(
      'SELECT chapter_number FROM chapter_deletion_operations WHERE draft_id = ?',
    ).all(restoredId) as Array<{ chapter_number: number }>
    expect(operations).toHaveLength(1)
  })

  it('退回不限链尾，但会显式标记后续章的前提已变（ADR-0023）', async () => {
    // 再定稿第 2 章 ⇒ 第 1 章成为"中间章"
    const secondDraftId = DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: '第二章正文',
      wordCount: 5,
    })
    FinalizationRepository.commit({
      finalizationId: 'finalization-2',
      draftId: secondDraftId,
      chapterNumber: 2,
      chapterTitle: '第二章',
      content: '第二章正文',
      contentHash: 'second-hash',
      contentRevision: 1,
      targetFileName: '第2章 第二章.txt',
    })
    const metaBefore = getProjectDb()!.prepare(
      "SELECT generation, stale_from_chapter AS staleFromChapter FROM continuity_projection_meta WHERE id='main'",
    ).get() as { generation: number; staleFromChapter: number | null }

    const revert = handlers.get('chapter:revert-finalized')!
    const result = await revert({}, { draftId, chapterNumber: 1 }, projectRoot, projectSession) as {
      success: boolean
      committed: boolean
      errorCode?: string
    }

    // 放开后：中间章退回成功，正文保留
    expect(result.success).toBe(true)
    expect(result.committed).toBe(true)
    expect(DraftRepository.getMeta(draftId)!.status).toBe('archived')
    // 退回后同章必须出现 v2 承接行：正文与旧行一致、状态回到「已修订待定稿」（卡 151fcb00 §3.2）
    expect(getProjectDb()!.prepare(
      'SELECT d.version AS version, d.status AS status, c.body AS body'
        + ' FROM drafts d JOIN contents c ON c.id = d.content_id'
        + ' WHERE d.chapter_number = 1 AND d.version = (SELECT version + 1 FROM drafts WHERE id = ?)',
    ).get(draftId)).toEqual({ version: 2, status: 'revised', body: DraftRepository.getFull(draftId)!.content })
    expect(DraftRepository.getFull(draftId)!.content).toBe('目标章节独有关键字')

    // 关键：失效必须被**显式标记**（generation +1、水位落到第 1 章），
    // 否则就是"静默失去前提" —— 那正是链尾守卫原本要防的事。
    const metaAfter = getProjectDb()!.prepare(
      "SELECT generation, stale_from_chapter AS staleFromChapter FROM continuity_projection_meta WHERE id='main'",
    ).get() as { generation: number; staleFromChapter: number | null }
    expect(metaAfter.generation).toBe(metaBefore.generation + 1)
    expect(metaAfter.staleFromChapter).toBe(1)

    // 变更日志必须记下"变的是哪一章"（M13）：判定靠它算"该章之前的最新变化"，
    // 没有它就只能退回全局计数 —— 改后文会把前文一起打回。
    const lastChange = getProjectDb()!.prepare(
      'SELECT chapter_number AS chapterNumber, generation FROM continuity_change_log ORDER BY id DESC LIMIT 1',
    ).get() as { chapterNumber: number; generation: number }
    expect(lastChange).toEqual({ chapterNumber: 1, generation: metaAfter.generation })
  })

  it('删除正文仍只允许链尾（不可逆，后续章没有东西可复核）', async () => {
    const secondDraftId = DraftRepository.create({
      chapterNumber: 2,
      source: 'write',
      content: '第二章正文',
      wordCount: 5,
    })
    FinalizationRepository.commit({
      finalizationId: 'finalization-2',
      draftId: secondDraftId,
      chapterNumber: 2,
      chapterTitle: '第二章',
      content: '第二章正文',
      contentHash: 'second-hash',
      contentRevision: 1,
      targetFileName: '第2章 第二章.txt',
    })

    const remove = handlers.get('chapter:delete-finalized')!
    const rejected = await remove({}, { draftId, chapterNumber: 1 }, projectRoot, projectSession) as {
      success: boolean
      committed: boolean
      errorCode?: string
    }
    expect(rejected.success).toBe(false)
    expect(rejected.committed).toBe(false)
    expect(rejected.errorCode).toBe('FINALIZED_CHAIN_TAIL_REQUIRED')
    // 拒绝必须什么都没发生
    expect(DraftRepository.getMeta(draftId)!.status).toBe('finalized')
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(true)
  })

  it('退回草稿保留正文与草稿行，只作废定稿收据与派生（2026-10-23）', async () => {
    const finalizationId = getProjectDb()!.prepare('SELECT finalization_id FROM finalization_outbox WHERE draft_id=?').pluck().get(draftId) as string
    getProjectDb()!.prepare("INSERT INTO post_process_runs(id,trigger_source_type,trigger_source_id) VALUES(?,'chapter_finalize',?)")
      .run(`finalization:${finalizationId}`, `finalization:${finalizationId}`)
    getProjectDb()!.prepare('INSERT INTO summary_snapshots(draft_id,chapter_number,source_finalization_id,source_content_hash) VALUES(?,?,?,?)')
      .run(draftId, 1, finalizationId, 'target-hash')
    getProjectDb()!.prepare("INSERT INTO resources(resource_id,name,unit,period) VALUES('res-1','灵石','枚','月')").run()
    getProjectDb()!.prepare("INSERT INTO resource_movements(chapter_number,resource_id,delta,unit,evidence,source) VALUES(1,'res-1',10,'枚','十枚','finalized-extract')").run()

    const handler = handlers.get('chapter:revert-finalized')
    expect(handler).toBeDefined()
    const result = await handler!(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as { success: boolean; committed: boolean; operation?: { status: string }; error?: string }

    expect(result).toMatchObject({ success: true, committed: true, operation: { status: 'completed' } })

    // 正文与草稿行必须还在，状态回到「已修订待定稿」
    const draft = DraftRepository.getFull(draftId)
    expect(draft).not.toBeNull()
    expect(draft!.content).toBe('目标章节独有关键字')
    expect(DraftRepository.getMeta(draftId)!.status).toBe('archived')
    // 退回后同章必须出现 v2 承接行：正文与旧行一致、状态回到「已修订待定稿」（卡 151fcb00 §3.2）
    expect(getProjectDb()!.prepare(
      'SELECT d.version AS version, d.status AS status, c.body AS body'
        + ' FROM drafts d JOIN contents c ON c.id = d.content_id'
        + ' WHERE d.chapter_number = 1 AND d.version = (SELECT version + 1 FROM drafts WHERE id = ?)',
    ).get(draftId)).toEqual({ version: 2, status: 'revised', body: DraftRepository.getFull(draftId)!.content })

    // 定稿事实与它的派生必须一并失效
    expect(getProjectDb()!.prepare('SELECT COUNT(*) FROM finalization_outbox WHERE draft_id=?').pluck().get(draftId)).toBe(0)
    expect(getProjectDb()!.prepare('SELECT COUNT(*) FROM summary_snapshots WHERE draft_id=?').pluck().get(draftId)).toBe(0)
    expect(getProjectDb()!.prepare('SELECT COUNT(*) FROM resource_movements WHERE chapter_number=1').pluck().get()).toBe(0)
    expect(PostProcessRepository.getLatestRun('chapter_finalize', `finalization:${finalizationId}`)).toBeNull()

    // 实体稿与知识库文档照删（它们都是定稿的投影）
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(false)
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.toEqual([])
  })

  /**
   * 卡 0dd663f2（151fcb00 QA 遗留项 1）：退回的收据必须告诉界面「该编辑哪一行」。
   *
   * 旧行退回后即归档、正文冻结，界面若还拿请求里的旧 draft id 去开编辑器，会撞归档守卫。
   * 所以 `restoredDraftId` 必须存在、必须是**另一行**，且那一行就是同章的承接版本。
   */
  it('退回草稿的收据带上承接行 id，正文与版本可追溯到旧行（卡 0dd663f2）', async () => {
    const before = DraftRepository.getFull(draftId)!

    const result = await handlers.get('chapter:revert-finalized')!(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as { success: boolean; committed: boolean; restoredDraftId?: number }

    expect(result.success).toBe(true)
    expect(result.committed).toBe(true)
    // 1) 收据必须带新行 id，且不能是请求里的那一行
    expect(typeof result.restoredDraftId).toBe('number')
    expect(result.restoredDraftId).not.toBe(draftId)

    // 2) 按该 id 查库：它就是同章的下一版本承接行，正文与旧行全文一致
    const restored = DraftRepository.getFull(result.restoredDraftId!)
    expect(restored).not.toBeNull()
    expect(restored!.chapterNumber).toBe(1)
    expect(restored!.status).toBe('revised')
    expect(restored!.version).toBe(before.version + 1)
    expect(restored!.content).toBe(before.content)

    // 3) 旧行结论保持现状：退回不删行，只把它转入历史
    expect(DraftRepository.getMeta(draftId)!.status).toBe('archived')
  })

  it('确认无需改动：理由必填、只对定稿章开放、写入绑定当前世代（P0-1 期 3）', async () => {
    // 理由为空 ⇒ 拒绝（静默放行正是要防的东西）
    expect(() => SummaryRepository.acknowledgeChapterStaleness(1, '   '))
      .toThrow('STALENESS_ACK_REASON_REQUIRED')

    // 未定稿章 ⇒ 拒绝（它本来就没有派生可确认）
    const draftOnly = DraftRepository.create({
      chapterNumber: 9, source: 'write', content: '还没定稿', wordCount: 4,
    })
    expect(() => SummaryRepository.acknowledgeChapterStaleness(9, '这章不用管'))
      .toThrow('STALENESS_ACK_CHAPTER_NOT_FINALIZED')

    // 正常：写入一行，世代 = 当前世代
    const generation = getProjectDb()!.prepare(
      "SELECT generation FROM continuity_projection_meta WHERE id='main'",
    ).pluck().get() as number
    expect(SummaryRepository.acknowledgeChapterStaleness(1, '第 1 章没被改动')).toEqual({ generation })
    const row = getProjectDb()!.prepare(
      'SELECT chapter_number AS chapterNumber, acknowledged_generation AS generation, reason FROM chapter_staleness_acknowledgements',
    ).get() as { chapterNumber: number; generation: number; reason: string }
    expect(row).toEqual({ chapterNumber: 1, generation, reason: '第 1 章没被改动' })

    // 判定侧读得到这条确认（该章不再是因为「没有确认」而 stale）
    const snapshot = SummaryRepository.chapterStalenessSnapshot()
    expect(snapshot.chapters.find(chapter => chapter.chapterNumber === 1)?.state).not.toBe('stale')
    expect(DraftRepository.getMeta(draftOnly)).not.toBeNull()
  })

  it('hides frozen deletion history and does not offer legacy authorization on a refused retry',async()=>{
    const operation=ChapterDeletionRepository.begin({operationId:'frozen-operation',draftId,chapterNumber:1})
    const stored=operation
    const guard=vi.spyOn(portableFreeze,'readPortableRuntimeFreeze').mockReturnValue({active:true,isFrozen:()=>true,assertMutable:()=>{throw new Error('PORTABLE_RUNTIME_FROZEN')}})
    try {
      const service=new ChapterDeletionService()
      expect(service.listIncomplete(projectRoot)).toEqual([])
      const result=await service.retry(projectRoot,stored.operationId)
      expect(result).toMatchObject({success:false,committed:false})
      expect(result.operation).toBeUndefined()
      expect(ChapterDeletionRepository.get(stored.operationId)).toEqual(stored)
    } finally { guard.mockRestore() }
  })
  it('persists a failed projection cleanup and completes it after restart retry', async () => {
    registerChapterLifecycleController(new ChapterDeletionService({
      createOperationId: () => 'deletion-retry-1',
      cleaner: {
        removeManuscript: removePublishedManuscript,
        async removeKnowledgeDocument() {
          throw new Error('simulated knowledge cleanup outage')
        },
      },
    }))
    const deleteHandler = handlers.get('chapter:delete-finalized')!
    const first = await deleteHandler(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as {
      success: boolean
      committed: boolean
      operation: { operationId: string; status: string; knowledgeStatus: string; knowledgeError: string }
      error?: string
    }

    expect(first).toMatchObject({
      success: false,
      committed: true,
      operation: {
        operationId: 'deletion-retry-1',
        status: 'failed',
        knowledgeStatus: 'failed',
        knowledgeError: 'simulated knowledge cleanup outage',
      },
      error: expect.stringContaining('知识库清理失败'),
    })
    expect(DraftRepository.getFull(draftId)).toBeNull()
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(false)
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.not.toEqual([])

    await expect(handlers.get('chapter:confirm-legacy-knowledge-absent')!(
      {},
      first.operation.operationId,
      projectRoot,
      projectSession,
    )).resolves.toMatchObject({
      success: false,
      committed: false,
      error: expect.stringContaining('一次性'),
    })

    closeProjectDatabase()
    projectAccess.invalidateCurrentSession()
    closeConnection(projectRoot)
    const reopened = projectAccess.probeExistingProject(projectRoot)
    if (reopened.kind !== 'manifest') throw new Error('test project manifest missing')
    const replacementLease = projectAccess.beginSession(reopened)
    projectSession = {
      projectId: replacementLease.projectId,
      leaseId: replacementLease.leaseId,
      projectPath: replacementLease.rootPath,
    }
    initProjectDatabase(projectRoot)
    registerChapterLifecycleController(new ChapterDeletionService({
      cleaner: {
        removeManuscript: removePublishedManuscript,
        async removeKnowledgeDocument(root, documentId) {
          if (!await removeDocument(documentId, root)) throw new Error('knowledge cleanup failed')
        },
      },
    }))

    const list = await handlers.get('chapter:list-incomplete-deletions')!(
      {},
      projectRoot,
      projectSession,
    ) as { success: boolean; operations: Array<{ operationId: string; status: string }> }
    expect(list).toEqual({
      success: true,
      operations: [expect.objectContaining({ operationId: 'deletion-retry-1', status: 'failed' })],
    })

    const retried = await handlers.get('chapter:retry-deletion')!(
      {},
      'deletion-retry-1',
      projectRoot,
      projectSession,
    ) as { success: boolean; committed: boolean; operation: { status: string; attemptCount: number } }
    expect(retried).toMatchObject({
      success: true,
      committed: true,
      operation: { status: 'completed', attemptCount: 2 },
    })
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.toEqual([])
    await expect(searchKnowledgeFTS('参考小说应保留关键字', projectRoot)).resolves.not.toEqual([])
  })

  it('persists a failed manuscript cleanup and removes the file on retry', async () => {
    registerChapterLifecycleController(new ChapterDeletionService({
      createOperationId: () => 'manuscript-retry-1',
      cleaner: {
        async removeManuscript() {
          throw new Error('simulated manuscript cleanup outage')
        },
        async removeKnowledgeDocument(root, documentId) {
          if (!await removeDocument(documentId, root)) throw new Error('knowledge cleanup failed')
        },
      },
    }))

    const first = await handlers.get('chapter:delete-finalized')!(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as {
      success: boolean
      committed: boolean
      operation: { operationId: string; status: string; manuscriptStatus: string; manuscriptError: string }
    }

    expect(first).toMatchObject({
      success: false,
      committed: true,
      operation: {
        operationId: 'manuscript-retry-1',
        status: 'failed',
        manuscriptStatus: 'failed',
        manuscriptError: 'simulated manuscript cleanup outage',
      },
    })
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(true)
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.toEqual([])
    await expect(searchKnowledgeFTS('参考小说应保留关键字', projectRoot)).resolves.not.toEqual([])

    registerChapterLifecycleController(new ChapterDeletionService())
    const retried = await handlers.get('chapter:retry-deletion')!(
      {},
      'manuscript-retry-1',
      projectRoot,
      projectSession,
    ) as { success: boolean; committed: boolean; operation: { status: string; attemptCount: number } }

    expect(retried).toMatchObject({
      success: true,
      committed: true,
      operation: { status: 'completed', attemptCount: 2 },
    })
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(false)
    await expect(searchKnowledgeFTS('参考小说应保留关键字', projectRoot)).resolves.not.toEqual([])
  })

  it('rejects stale leases and mismatched chapter identities without deleting anything', async () => {
    const handler = handlers.get('chapter:delete-finalized')!
    const staleSession = projectSession
    const reopened = projectAccess.probeExistingProject(projectRoot)
    if (reopened.kind !== 'manifest') throw new Error('test project manifest missing')
    const replacementLease = projectAccess.beginSession(reopened)
    projectSession = {
      projectId: replacementLease.projectId,
      leaseId: replacementLease.leaseId,
      projectPath: replacementLease.rootPath,
    }

    await expect(handler(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      staleSession,
    )).resolves.toMatchObject({
      success: false,
      committed: false,
      error: expect.stringContaining('会话'),
    })
    await expect(handler(
      {},
      { draftId, chapterNumber: 2 },
      projectRoot,
      projectSession,
    )).resolves.toMatchObject({
      success: false,
      committed: false,
      error: expect.stringContaining('身份不匹配'),
    })
    expect(DraftRepository.getFull(draftId)).not.toBeNull()
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(true)
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.not.toEqual([])
  })

  it('replays the completed deletion receipt for duplicate requests', async () => {
    registerChapterLifecycleController(new ChapterDeletionService({
      createOperationId: () => 'stable-deletion-operation',
    }))
    const handler = handlers.get('chapter:delete-finalized')!
    const first = await handler(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as { success: boolean; operation: { operationId: string; attemptCount: number } }
    const duplicate = await handler(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as { success: boolean; operation: { operationId: string; attemptCount: number } }

    expect(first).toMatchObject({
      success: true,
      operation: { operationId: 'stable-deletion-operation', attemptCount: 1 },
    })
    expect(duplicate).toEqual(first)
  })

  it('rejects a duplicate request when its chapter identity differs from the receipt', async () => {
    registerChapterLifecycleController(new ChapterDeletionService({
      createOperationId: () => 'identity-bound-deletion',
    }))
    const handler = handlers.get('chapter:delete-finalized')!
    const first = await handler(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as { success: boolean; operation: { attemptCount: number } }

    expect(first).toMatchObject({ success: true, operation: { attemptCount: 1 } })
    await expect(handler(
      {},
      { draftId, chapterNumber: 2 },
      projectRoot,
      projectSession,
    )).resolves.toMatchObject({
      success: false,
      committed: false,
      error: expect.stringContaining('身份不匹配'),
    })
  })

  it('records an authorization-required receipt without touching an identical reference document', async () => {
    getProjectDb()!.prepare(`
      UPDATE finalization_outbox SET knowledge_document_id = '' WHERE draft_id = ?
    `).run(draftId)
    await removeDocument('finalized-document', projectRoot)
    await removeDocument('reference-document', projectRoot)
    await addChunks(
      projectRoot,
      'identical-reference-document',
      targetFileName,
      ['目标章节独有关键字'],
    )

    const result = await handlers.get('chapter:delete-finalized')!(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as {
      success: boolean
      committed: boolean
      operation?: { operationId: string; status: string; legacyKnowledgeAuthorization: string }
      error?: string
    }

    expect(result).toMatchObject({
      success: false,
      committed: false,
      operation: {
        status: 'authorization_required',
        legacyKnowledgeAuthorization: 'required',
      },
      error: expect.stringContaining('缺少可靠'),
    })
    const listed = await handlers.get('chapter:list-incomplete-deletions')!(
      {},
      projectRoot,
      projectSession,
    ) as { success: boolean; operations: Array<{ operationId: string; status: string }> }
    expect(listed).toMatchObject({
      success: true,
      operations: [
        { operationId: result.operation?.operationId, status: 'authorization_required' },
      ],
    })
    expect(DraftRepository.getFull(draftId)).not.toBeNull()
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(true)
    await expect(listDocuments(projectRoot)).resolves.toEqual([
      expect.objectContaining({ id: 'identical-reference-document', fileName: targetFileName }),
    ])
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.not.toEqual([])
  })

  it('continues a legacy deletion only after explicit knowledge-absence confirmation', async () => {
    getProjectDb()!.prepare(`
      UPDATE finalization_outbox SET knowledge_document_id = '' WHERE draft_id = ?
    `).run(draftId)
    await removeDocument('finalized-document', projectRoot)
    await removeDocument('reference-document', projectRoot)
    await addChunks(
      projectRoot,
      'confirmed-identical-reference',
      targetFileName,
      ['目标章节独有关键字'],
    )

    const blocked = await handlers.get('chapter:delete-finalized')!(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    ) as {
      operation: { operationId: string; legacyKnowledgeAuthorization: string }
    }
    expect(blocked.operation).toMatchObject({ legacyKnowledgeAuthorization: 'required' })

    const confirmed = await handlers.get('chapter:confirm-legacy-knowledge-absent')!(
      {},
      blocked.operation.operationId,
      projectRoot,
      projectSession,
    ) as {
      success: boolean
      committed: boolean
      operation: {
        status: string
        legacyKnowledgeAuthorization: string
        legacyKnowledgeAuthorizedAt: string
      }
    }
    expect(confirmed).toMatchObject({
      success: true,
      committed: true,
      operation: {
        status: 'completed',
        legacyKnowledgeAuthorization: 'consumed',
        legacyKnowledgeAuthorizedAt: expect.any(String),
      },
    })
    expect(confirmed.operation.legacyKnowledgeAuthorizedAt).not.toBe('')
    expect(confirmed.operation).not.toHaveProperty('legacyKnowledgeConfirmedAt')
    expect(confirmed.operation).not.toHaveProperty('legacyKnowledgeConsumedAt')
    expect(DraftRepository.getFull(draftId)).toBeNull()
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(false)
    await expect(listDocuments(projectRoot)).resolves.toEqual([
      expect.objectContaining({
        id: 'confirmed-identical-reference',
        fileName: targetFileName,
      }),
    ])
    await expect(searchKnowledgeFTS('目标章节独有关键字', projectRoot)).resolves.not.toEqual([])

    await expect(handlers.get('chapter:confirm-legacy-knowledge-absent')!(
      {},
      blocked.operation.operationId,
      projectRoot,
      projectSession,
    )).resolves.toMatchObject({
      success: false,
      committed: false,
      error: expect.stringContaining('一次性'),
    })
  })

  it('keeps the chapter fact when legacy knowledge identity is ambiguous', async () => {
    getProjectDb()!.prepare(`
      UPDATE finalization_outbox SET knowledge_document_id = '' WHERE draft_id = ?
    `).run(draftId)
    await addChunks(
      projectRoot,
      'duplicate-finalized-document',
      targetFileName,
      ['目标章节独有关键字'],
    )

    await expect(handlers.get('chapter:delete-finalized')!(
      {},
      { draftId, chapterNumber: 1 },
      projectRoot,
      projectSession,
    )).resolves.toMatchObject({
      success: false,
      committed: false,
      error: expect.stringContaining('缺少可靠'),
    })
    expect(DraftRepository.getFull(draftId)).not.toBeNull()
    expect(fs.existsSync(path.join(projectRoot, targetFileName))).toBe(true)
  })

  /**
   * M23（2026-10-30）：收据的**语义**必须与本次请求一致。
   *
   * 此前 `chapter_deletion_operations` 只按 `draft_id` 唯一且不记语义，`begin` 命中旧收据
   * 只比章号 ⇒ 先删后退会被删除收据接住，界面报「已退回」而 `revertChapterFacts` 一次没跑。
   */
  function registerRealCleanupService() {
    registerChapterLifecycleController(new ChapterDeletionService({
      cleaner: {
        removeManuscript: removePublishedManuscript,
        async removeKnowledgeDocument(root, documentId) {
          if (!await removeDocument(documentId, root)) throw new Error('knowledge cleanup failed')
        },
      },
    }))
  }

  it('先删后退：第二次必须显式报错，不得冒充「已退回」（M23）', async () => {
    registerRealCleanupService()
    const removed = await handlers.get('chapter:delete-finalized')!(
      {}, { draftId, chapterNumber: 1 }, projectRoot, projectSession,
    ) as { success: boolean }
    expect(removed.success).toBe(true)
    expect(DraftRepository.getFull(draftId)).toBeNull()

    const reverted = await handlers.get('chapter:revert-finalized')!(
      {}, { draftId, chapterNumber: 1 }, projectRoot, projectSession,
    ) as { success: boolean; committed: boolean; error?: string }

    // 关键：不能说「已退回」。以前这里返回 success:true 而数据一动没动。
    expect(reverted.success).toBe(false)
    expect(reverted.committed).toBe(false)
    expect(reverted.error).toContain('「删除正文」收据')
    // 正文没被复活（退回不是撤销删除的入口）
    expect(DraftRepository.getFull(draftId)).toBeNull()
  })

  it('中断的「退回草稿」收据不得被删除请求复用（M23）', async () => {
    // 1) 造一条中断的退回收据：影印件清理失败 ⇒ status 停在 failed，keep_draft = 1，草稿与正文都还在
    registerChapterLifecycleController(new ChapterDeletionService({
      cleaner: {
        async removeManuscript() { throw new Error('simulated manuscript outage') },
        async removeKnowledgeDocument() { /* 本轮只让实体稿失败 */ },
      },
    }))
    const interrupted = await handlers.get('chapter:revert-finalized')!(
      {}, { draftId, chapterNumber: 1 }, projectRoot, projectSession,
    ) as { success: boolean; committed: boolean; operation: { keepDraft: boolean; status: string } }
    expect(interrupted).toMatchObject({
      success: false,
      committed: true,
      operation: { keepDraft: true, status: 'failed' },
    })

    // 2) 紧接着发删除请求：必须被语义拦下，**不能**替那次退回跑完清理、更不能删草稿
    registerRealCleanupService()
    const deleted = await handlers.get('chapter:delete-finalized')!(
      {}, { draftId, chapterNumber: 1 }, projectRoot, projectSession,
    ) as { success: boolean; committed: boolean; error?: string }

    expect(deleted.success).toBe(false)
    expect(deleted.committed).toBe(false)
    // 报的必须是「语义不一致」，不是「只有定稿章才能删」—— 后者说明它根本没读到那条收据
    expect(deleted.error).toContain('「退回草稿」收据')
    expect(DraftRepository.getFull(draftId)!.content).toBe('目标章节独有关键字')
    expect(DraftRepository.getMeta(draftId)!.status).toBe('archived')
    // 退回后同章必须出现 v2 承接行：正文与旧行一致、状态回到「已修订待定稿」（卡 151fcb00 §3.2）
    expect(getProjectDb()!.prepare(
      'SELECT d.version AS version, d.status AS status, c.body AS body'
        + ' FROM drafts d JOIN contents c ON c.id = d.content_id'
        + ' WHERE d.chapter_number = 1 AND d.version = (SELECT version + 1 FROM drafts WHERE id = ?)',
    ).get(draftId)).toEqual({ version: 2, status: 'revised', body: DraftRepository.getFull(draftId)!.content })
  })
})
