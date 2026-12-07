import { describe, expect, it } from 'vitest'

import {
  chapterRebuildTarget,
  type ChapterStalenessEntryInput,
  type DraftStalenessInput,
} from '../chapter-staleness'

/**
 * 卡 151fcb00 §3.1：重建出口的落点计算（纯函数）。
 *
 * 两个来源必须一起看：只读「已定稿章派生过期」会在实机 live-run-1130 的形态里
 * 什么都算不出来（第 5 章还没定稿，没有派生快照），而卡死的正是那条草稿。
 */

function staleChapter(chapterNumber: number, staleFromChapter: number | null): ChapterStalenessEntryInput {
  return { chapterNumber, state: 'stale', staleFromChapter }
}

function drafts(entries: Array<[number, string, boolean]>): DraftStalenessInput[] {
  return entries.map(([chapterNumber, status, dependenciesStale]) => ({
    chapterNumber,
    status,
    dependenciesStale,
  }))
}

describe('chapterRebuildTarget', () => {
  it('实机形态：第 4 章改过、第 5 章草稿血缘过期 ⇒ 从第 5 章起重建', () => {
    expect(chapterRebuildTarget(
      [
        { chapterNumber: 4, state: 'current', staleFromChapter: null },
        { chapterNumber: 5, state: 'not-finalized', staleFromChapter: null },
      ],
      drafts([[4, 'finalized', false], [5, 'draft', true]]),
    )).toEqual({ fromChapter: 5, throughChapter: 5 })
  })

  it('下游连续过期时覆盖到最后一章脏章', () => {
    expect(chapterRebuildTarget(
      [],
      drafts([[5, 'draft', true], [6, 'draft', true], [7, 'draft', false]]),
    )).toEqual({ fromChapter: 5, throughChapter: 6 })
  })

  it('已定稿章的派生过期按它记录的水位起算', () => {
    expect(chapterRebuildTarget(
      [staleChapter(6, 4), staleChapter(7, 4)],
      drafts([[6, 'finalized', false], [7, 'finalized', false]]),
    )).toEqual({ fromChapter: 4, throughChapter: 4 })
  })

  it('已定稿 / 已归档的草稿不算候选：它们是事实或历史，不在重建范围', () => {
    expect(chapterRebuildTarget(
      [],
      drafts([[3, 'finalized', true], [4, 'archived', true]]),
    )).toBeNull()
  })

  it('一切干净时没有出口', () => {
    expect(chapterRebuildTarget(
      [{ chapterNumber: 1, state: 'current', staleFromChapter: null }],
      drafts([[1, 'finalized', false]]),
    )).toBeNull()
  })

  it('水位为 null 时退回该章自身，不产生 0 或负数', () => {
    expect(chapterRebuildTarget([staleChapter(6, null)], [])).toEqual({ fromChapter: 6, throughChapter: 6 })
  })
})
