import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, getProjectDb } from '../../database'
import { openCanonicalProjectFixture } from '../../../test/helpers/canonical-project-fixture'
import { DraftRepository } from '../draft-repository'
import { FinalizationRepository } from '../finalization-repository'
import { ChapterDeletionRepository } from '../chapter-deletion-repository'

/**
 * 卡 151fcb00 §3.2（新产品规则）+ 判据 1。
 *
 * 「定稿后再改正文」过去是原地改写同一条 content：实机 live-run-1130 的第 4 章
 * 就是这样把 `finalization_outbox.content_revision` 推到 2，而第 5 章冻结的仍是
 * 旧哈希 —— 第 6 章从此永远 `GENERATION_DRAFT_SOURCE_STALE`。
 * 现在退回草稿必须派生**新版本行**，旧行的 id / 正文 / 哈希永久冻结。
 */

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

let projectRoot = ''

function createDraft(chapterNumber: number, content: string, sourceDependencies?: unknown): number {
  return DraftRepository.create({
    chapterNumber,
    source: 'write',
    content,
    wordCount: content.length,
    ...(sourceDependencies ? { sourceDependencies: sourceDependencies as never } : {}),
  })
}

function finalize(draftId: number, chapterNumber: number, content: string, finalizationId: string): void {
  FinalizationRepository.commit({
    finalizationId,
    draftId,
    chapterNumber,
    chapterTitle: `第${chapterNumber}章`,
    content,
    contentHash: sha256(content),
    contentRevision: 1,
    targetFileName: `chapter-${chapterNumber}.md`,
  })
}

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-draft-fork-'))
  openCanonicalProjectFixture(projectRoot)
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('定稿正文不可原地改（卡 151fcb00 §3.2）', () => {
  it('退回草稿派生新版本行：旧行归档、正文与哈希原样留着（判据 1③）', () => {
    const original = '第4章 定稿正文。'
    const draftId = createDraft(4, original)
    finalize(draftId, 4, original, 'finalization-ch4')
    const originalContentId = DraftRepository.getMeta(draftId)!.contentId

    ChapterDeletionRepository.begin({
      operationId: 'revert-ch4',
      draftId,
      chapterNumber: 4,
      keepDraft: true,
    })

    // 退回的是**新版本行**：版本号递增、状态回到可编辑，正文一字不差带过来。
    const drafts = DraftRepository.listByChapter(4)
    expect(drafts).toHaveLength(2)
    const [archived, editable] = drafts
    expect(archived).toMatchObject({ id: draftId, version: 1, status: 'archived' })
    expect(editable).toMatchObject({ version: 2, status: 'revised' })
    expect(editable.id).not.toBe(draftId)
    expect(editable.contentId).not.toBe(originalContentId)

    // 旧 id 的正文永久冻结：内容、哈希、content_id 都不动。
    const freed = DraftRepository.getFull(draftId)!
    expect(freed.content).toBe(original)
    expect(sha256(freed.content)).toBe(sha256(original))
    expect(freed.contentId).toBe(originalContentId)

    // 作者在新行上改，旧行不受影响。
    DraftRepository.updateContent(editable.id, '第4章 改写后的正文。', 11)
    expect(DraftRepository.getFull(draftId)!.content).toBe(original)
    expect(DraftRepository.getFull(editable.id)!.content).toBe('第4章 改写后的正文。')
  })

  it('再次定稿写在新版本行上，旧行的旧哈希仍可解析（判据 1①）', () => {
    const original = '第4章 初版正文。'
    const draftId = createDraft(4, original)
    finalize(draftId, 4, original, 'finalization-ch4')
    ChapterDeletionRepository.begin({
      operationId: 'revert-ch4',
      draftId,
      chapterNumber: 4,
      keepDraft: true,
    })
    const editableId = DraftRepository.listByChapter(4)
      .find(draft => draft.status !== 'archived')!.id
    DraftRepository.updateContent(editableId, '第4章 二版正文。', 11)
    finalize(editableId, 4, '第4章 二版正文。', 'finalization-ch4-v2')

    const fresh = DraftRepository.getFinalizedByChapter(4)!
    expect(fresh.id).toBe(editableId)
    expect(fresh.version).toBe(2)

    const frozen = DraftRepository.getFull(draftId)!
    expect(frozen.status).toBe('archived')
    expect(frozen.content).toBe(original)
    expect(sha256(frozen.content)).toBe(sha256(original))

    const receipt = getProjectDb()!.prepare(
      'SELECT content_hash AS contentHash FROM finalization_outbox WHERE draft_id = ?',
    ).get(editableId) as { contentHash: string }
    expect(receipt.contentHash).toBe(sha256('第4章 二版正文。'))
    expect(receipt.contentHash).not.toBe(sha256(original))
  })

  it('对归档行写正文 / 再定稿都被拒，且错误码可判定（判据 1②）', () => {
    const original = '第4章 定稿正文。'
    const draftId = createDraft(4, original)
    finalize(draftId, 4, original, 'finalization-ch4')
    ChapterDeletionRepository.begin({
      operationId: 'revert-ch4',
      draftId,
      chapterNumber: 4,
      keepDraft: true,
    })

    let editError: unknown
    try {
      DraftRepository.updateContent(draftId, '偷偷改旧版。', 6)
    } catch (error) {
      editError = error
    }
    expect(editError).toBeInstanceOf(Error)
    expect((editError as { code?: string }).code).toBe('DRAFT_ARCHIVED_IMMUTABLE')

    let commitError: unknown
    try {
      finalize(draftId, 4, '偷偷改旧版。', 'finalization-ch4-again')
    } catch (error) {
      commitError = error
    }
    expect(commitError).toBeInstanceOf(Error)
    expect((commitError as { code?: string }).code).toBe('FINALIZATION_DRAFT_BODY_IMMUTABLE')
    expect((commitError as Error).message).toContain('退回草稿')

    // 拒绝必须什么都没写。
    expect(DraftRepository.getFull(draftId)!.content).toBe(original)
    expect(getProjectDb()!.prepare(
      'SELECT COUNT(*) FROM finalization_outbox WHERE draft_id = ?',
    ).pluck().get(draftId)).toBe(0)
  })

  it('归档行不能被 generic status 更新复活', () => {
    const original = '第4章 定稿正文。'
    const draftId = createDraft(4, original)
    finalize(draftId, 4, original, 'finalization-ch4')
    ChapterDeletionRepository.begin({
      operationId: 'revert-ch4',
      draftId,
      chapterNumber: 4,
      keepDraft: true,
    })

    expect(() => DraftRepository.updateStatus(draftId, 'draft'))
      .toThrow('归档留档')
    expect(DraftRepository.getMeta(draftId)!.status).toBe('archived')
  })
})

describe('重建出口的归档半边（卡 151fcb00 §3.1）', () => {
  it('只归档第 N 章起仍在用的草稿，正文保留，已定稿章不动', () => {
    const ch4Content = '第4章 已定稿正文。'
    const ch4 = createDraft(4, ch4Content)
    finalize(ch4, 4, ch4Content, 'finalization-ch4')
    const ch5Content = '第5章 按旧版写的草稿。'
    const ch5 = createDraft(5, ch5Content)
    const ch6Content = '第6章 按旧版写的草稿。'
    const ch6 = createDraft(6, ch6Content)
    const ch3Content = '第3章 早期草稿。'
    const ch3 = createDraft(3, ch3Content)

    const archived = DraftRepository.archiveActiveFrom(5)
    expect(archived).toEqual([
      { draftId: ch5, chapterNumber: 5, version: 1 },
      { draftId: ch6, chapterNumber: 6, version: 1 },
    ])

    expect(DraftRepository.getMeta(ch5)!.status).toBe('archived')
    expect(DraftRepository.getMeta(ch6)!.status).toBe('archived')
    expect(DraftRepository.getFull(ch5)!.content).toBe(ch5Content)
    expect(DraftRepository.getFull(ch6)!.content).toBe(ch6Content)
    // 起始章之前、以及定稿章都不在归档范围里。
    expect(DraftRepository.getMeta(ch3)!.status).toBe('draft')
    expect(DraftRepository.getMeta(ch4)!.status).toBe('finalized')

    // 归档后同一章再建草稿仍从下一版开始，正文不覆盖。
    expect(DraftRepository.getNextVersion(5)).toBe(2)
    expect(DraftRepository.getFull(ch5)!.content).toBe(ch5Content)
  })

  it('没有可归档的草稿时返回空表，不动任何行', () => {
    const content = '第4章 已定稿正文。'
    const ch4 = createDraft(4, content)
    finalize(ch4, 4, content, 'finalization-ch4')

    expect(DraftRepository.archiveActiveFrom(5)).toEqual([])
    expect(DraftRepository.getMeta(ch4)!.status).toBe('finalized')
  })
})
