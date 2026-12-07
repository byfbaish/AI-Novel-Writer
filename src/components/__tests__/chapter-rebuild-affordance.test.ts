import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { safeProtocolCode } from '../../services/workflows/structured-batch-executor'
import { normalizeSourceEol } from '../../../test/source-contract'

function source(file: string) {
  return normalizeSourceEol(readFileSync(resolve(process.cwd(), file), 'utf8'))
}

/**
 * 卡 151fcb00 判据 3：`GENERATION_DRAFT_SOURCE_STALE` 必须原样到达 renderer，
 * 且界面上有可点的出口（「重建第 N 章起」）。
 *
 * 这一层只钉两件事：码不被压掉、出口真的接在界面上。生成链本身的行为由
 * `electron/services/__tests__/chapter-rebuild-exit.test.ts` 端到端覆盖。
 */
describe('重建出口的前端契约（判据 3）', () => {
  it('Electron IPC 包装过的报错仍能打回原码，而不是 GENERATION_REQUEST_FAILED', () => {
    const rejection = new Error(
      "Error invoking remote method 'generation:commit-draft': Error: GENERATION_DRAFT_SOURCE_STALE",
    )
    expect(safeProtocolCode(rejection)).toMatchObject({ code: 'GENERATION_DRAFT_SOURCE_STALE' })
    expect(safeProtocolCode(rejection)?.code).not.toBe('GENERATION_REQUEST_FAILED')
  })

  it('主进程按白名单原样透出这条码', () => {
    expect(source('electron/controllers/generation-controller.ts'))
      .toContain("if (error.message === 'GENERATION_DRAFT_SOURCE_STALE') return error.message")
  })

  it('正文章节列表在最早过期章给出「重建第 N 章起」出口与照抄的文案', () => {
    const manuscript = source('src/components/panels/sidebar/ManuscriptGroup.tsx')

    expect(manuscript).toContain('useChapterRebuildTarget')
    expect(manuscript).toContain('chapter-rebuild-affordance')
    expect(manuscript).toContain('rebuildChaptersFrom')
    expect(manuscript).toContain('重建第 ${rebuildTarget.fromChapter} 章起')
    // 作者文案（卡 §3.1 原文，只把章号换成插值）。
    expect(manuscript).toContain('章定稿后又改过，第 ')
    expect(manuscript).toContain('章起是按旧版写的。')
    expect(manuscript).toContain('点「重建第 ')
    expect(manuscript).toContain('章起」可以照新版重写，现有正文留在历史里，不会丢。')
  })

  it('出口接在主进程的 chapter:rebuild-from 上，渲染层只有一个封装入口', () => {
    const controller = source('electron/controllers/chapter-lifecycle-controller.ts')
    const wrapper = source('src/services/chapter-rebuild.ts')

    expect(controller).toContain("register('chapter:rebuild-from'")
    expect(controller).toContain('service.rebuildFrom(chapterNumber)')
    expect(wrapper).toContain("const CHANNEL = 'chapter:rebuild-from'")
    expect(wrapper).toContain('rebuildChaptersFrom')
  })
})
