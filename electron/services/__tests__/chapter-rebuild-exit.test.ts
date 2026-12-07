import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { closeProjectDatabase } from '../../database'
import { openCanonicalProjectFixture } from '../../../test/helpers/canonical-project-fixture'
import { ChapterDeletionRepository } from '../../repositories/chapter-deletion-repository'
import { DraftRepository } from '../../repositories/draft-repository'
import { FinalizationRepository } from '../../repositories/finalization-repository'
import { ChapterDeletionService } from '../chapter-deletion-service'

/**
 * 卡 151fcb00 判据 2：实机 live-run-1130 的卡死链，端到端复现 + 重建出口放行。
 *
 * 第 4 章定稿后又改过 ⇒ 第 5 章草稿冻结的仍是旧哈希 ⇒ 第 6 章 `commit-draft`
 * 永远 `GENERATION_DRAFT_SOURCE_STALE`。调「重建第 5 章起」之后，第 5 章出新版本
 * 并绑定当前上游，第 6 章必须能通过。
 */

const SOURCE_STALE = 'GENERATION_DRAFT_SOURCE_STALE'

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function finalize(
  draftId: number,
  chapterNumber: number,
  content: string,
  finalizationId: string,
): void {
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

function finalizedDependency(draftId: number, chapterNumber: number, content: string, finalizationId: string) {
  return {
    kind: 'finalized' as const,
    draftId,
    chapterNumber,
    finalizationId,
    contentHash: sha256(content),
  }
}

let projectRoot = ''

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-novel-rebuild-exit-'))
  openCanonicalProjectFixture(projectRoot)
})

afterEach(() => {
  closeProjectDatabase()
  fs.rmSync(projectRoot, { recursive: true, force: true })
})

describe('重建第 N 章起 · 上游定稿后再改（卡 151fcb00 §3.1 / 判据 2）', () => {
  it('第 5 章血缘过期挡住第 6 章；重建后第 5 章新版本落地，第 6 章通过', () => {
    // ── 第 4 章定稿 ──────────────────────────────────────────────
    const ch4First = '第4章 初版正文。'
    const ch4Id = DraftRepository.create({
      chapterNumber: 4, source: 'write', content: ch4First, wordCount: ch4First.length,
    })
    finalize(ch4Id, 4, ch4First, 'finalization-ch4-v1')

    // ── 第 5 章按当时的第 4 章写出（血缘冻结在旧哈希上）────────────
    const ch5First = '第5章 按旧版第4章写的。'
    const ch5Id = DraftRepository.create({
      chapterNumber: 5,
      source: 'write',
      content: ch5First,
      wordCount: ch5First.length,
      sourceDependencies: [finalizedDependency(ch4Id, 4, ch4First, 'finalization-ch4-v1')],
    })
    expect(DraftRepository.getMeta(ch5Id)!.dependenciesStale).toBe(false)

    // ── 第 4 章定稿后又被改过：退回草稿 → 改 → 重新定稿（§3.2 的新流程）──
    ChapterDeletionRepository.begin({
      operationId: 'revert-ch4',
      draftId: ch4Id,
      chapterNumber: 4,
      keepDraft: true,
    })
    const ch4Editable = DraftRepository.listByChapter(4).find(draft => draft.status !== 'archived')!
    const ch4Second = '第4章 改过的正文。'
    DraftRepository.updateContent(ch4Editable.id, ch4Second, ch4Second.length)
    finalize(ch4Editable.id, 4, ch4Second, 'finalization-ch4-v2')

    // ── 病灶成立：第 5 章永远「依据已变」，第 6 章永远 commit 不过 ──
    expect(DraftRepository.getMeta(ch5Id)!.dependenciesStale).toBe(true)
    expect(() => DraftRepository.create({
      chapterNumber: 6,
      source: 'write',
      content: '第6章 不应落盘的草稿。',
      wordCount: 11,
      sourceDependencies: [{ draftId: ch5Id, contentHash: sha256(ch5First) }],
    })).toThrow(SOURCE_STALE)
    expect(DraftRepository.listByChapter(6).filter(draft => draft.status !== 'archived')).toEqual([])

    // ── 重建第 5 章起：旧稿转入历史（正文不丢）─────────────────────
    const rebuild = new ChapterDeletionService().rebuildFrom(5)
    expect(rebuild).toMatchObject({
      success: true,
      rebuildFromChapter: 5,
      throughChapter: 5,
      archivedDraftIds: [ch5Id],
    })
    expect(DraftRepository.getMeta(ch5Id)!.status).toBe('archived')
    expect(DraftRepository.getFull(ch5Id)!.content).toBe(ch5First)

    // ── 按当前上游重写第 5 章：新版本草稿、血缘指回改后的第 4 章 ────
    const ch5Second = '第5章 按新版第4章重写。'
    const ch5NewId = DraftRepository.create({
      chapterNumber: 5,
      source: 'rewrite',
      content: ch5Second,
      wordCount: ch5Second.length,
      sourceDependencies: [finalizedDependency(ch4Editable.id, 4, ch4Second, 'finalization-ch4-v2')],
    })
    expect(DraftRepository.getMeta(ch5NewId)).toMatchObject({ version: 2, dependenciesStale: false })
    expect(DraftRepository.getMeta(ch5Id)!.status).toBe('archived')

    // ── 第 6 章这次必须通过 ────────────────────────────────────────
    const ch6Id = DraftRepository.create({
      chapterNumber: 6,
      source: 'write',
      content: '第6章 重建后写出的草稿。',
      wordCount: 12,
      sourceDependencies: [{ draftId: ch5NewId, contentHash: sha256(ch5Second) }],
    })
    expect(DraftRepository.getMeta(ch6Id)).toMatchObject({ chapterNumber: 6, dependenciesStale: false })
  })

  it('起始章号非法时明确拒绝，不归档任何草稿', () => {
    const content = '第5章 草稿。'
    const ch5Id = DraftRepository.create({
      chapterNumber: 5, source: 'write', content, wordCount: content.length,
    })
    const service = new ChapterDeletionService()

    expect(service.rebuildFrom(0)).toMatchObject({ success: false })
    expect(service.rebuildFrom(Number.NaN)).toMatchObject({ success: false })
    expect(DraftRepository.getMeta(ch5Id)!.status).toBe('draft')
    expect(service.rebuildFrom(5)).toMatchObject({ success: true, archivedDraftIds: [ch5Id] })
  })
})
