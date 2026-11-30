import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase, getProjectDb } from '../../database'
import { openCanonicalProjectFixture } from '../../../test/helpers/canonical-project-fixture'
import { DraftRepository } from '../draft-repository'
import { FinalizationRepository } from '../finalization-repository'
import { RevisionRepository } from '../revision-repository'

/**
 * 卡 151fcb00 §3.2：修订稿合并（`revision-repository.ts:364` 那条原地写 body 的路径）
 * 对**定稿过**的目标草稿必须拒绝。
 *
 * 现状已经排除（`target.status` 只允许 draft/revised/reviewed），这里按卡面要求
 * 「若现状已排除则加断言固定」——把它钉成契约，防止日后放宽。
 */

const ORIGINAL = '第4章 定稿正文。'

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-revision-merge-guard-'))
  openCanonicalProjectFixture(projectRoot)
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

function seedRevision(draftId: number, chapterNumber: number, version: number): number {
  const db = getProjectDb()!
  return Number(db.prepare(`
    INSERT INTO revisions (
      base_draft_id, revision_index, revision_type, status,
      source_draft_chapter_number, source_draft_version,
      source_draft_status, source_content, content_id
    ) VALUES (?, 1, 'refine', 'pending', ?, ?, 'finalized', ?, ?)
  `).run(
    draftId,
    chapterNumber,
    version,
    ORIGINAL,
    Number(db.prepare('INSERT INTO contents(body) VALUES(?)').run('修订后的正文。').lastInsertRowid),
  ).lastInsertRowid)
}

describe('修订合并不得改写定稿正文（卡 151fcb00 §3.2）', () => {
  it('目标草稿是定稿事实时拒绝合并，正文不动', () => {
    const draftId = DraftRepository.create({
      chapterNumber: 4, source: 'write', content: ORIGINAL, wordCount: ORIGINAL.length,
    })
    FinalizationRepository.commit({
      finalizationId: 'finalization-ch4',
      draftId,
      chapterNumber: 4,
      chapterTitle: '第4章',
      content: ORIGINAL,
      contentHash: sha256(ORIGINAL),
      contentRevision: 1,
      targetFileName: 'chapter-4.md',
    })
    const revisionId = seedRevision(draftId, 4, 1)

    expect(() => RevisionRepository.mergeIntoDraft({
      revisionId,
      targetDraftId: draftId,
      expectedDraftContent: ORIGINAL,
      mergedContent: '修订后的正文。',
      wordCount: 7,
    })).toThrow('目标草稿不是可修改状态')

    expect(DraftRepository.getFull(draftId)!.content).toBe(ORIGINAL)
    expect(DraftRepository.getMeta(draftId)!.status).toBe('finalized')
  })

  it('目标草稿已归档（退回草稿的旧版本）时同样拒绝，旧哈希仍可解析', () => {
    const draftId = DraftRepository.create({
      chapterNumber: 4, source: 'write', content: ORIGINAL, wordCount: ORIGINAL.length,
    })
    FinalizationRepository.commit({
      finalizationId: 'finalization-ch4',
      draftId,
      chapterNumber: 4,
      chapterTitle: '第4章',
      content: ORIGINAL,
      contentHash: sha256(ORIGINAL),
      contentRevision: 1,
      targetFileName: 'chapter-4.md',
    })
    const revisionId = seedRevision(draftId, 4, 1)
    DraftRepository.forkVersion({ draftId, status: 'revised' })

    expect(() => RevisionRepository.mergeIntoDraft({
      revisionId,
      targetDraftId: draftId,
      expectedDraftContent: ORIGINAL,
      mergedContent: '修订后的正文。',
      wordCount: 7,
    })).toThrow('目标草稿不是可修改状态')

    const frozen = DraftRepository.getFull(draftId)!
    expect(frozen.status).toBe('archived')
    expect(sha256(frozen.content)).toBe(sha256(ORIGINAL))
  })
})
