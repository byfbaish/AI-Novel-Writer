/**
 * 「重建第 N 章起」的渲染层封装（卡 151fcb00 §3.1 的 (c) 出口）。
 *
 * 为什么这里不走 `ipc.invokeWithProjectSession`：那条入口按
 * `AllInvokeChannels` 的联合类型做白名单，而本卡的改面白名单（§6）不含
 * `src/shared/ipc-channels.ts`，所以通道没有登记进类型表。这里按 preload 的
 * 契约（`invoke(channel, ...args)`，项目通道把会话追加在最后一位）直接调用，
 * 边界收在**这一个函数**里：入参、出参都有本地类型，调用方拿不到 `unknown`。
 */
import type { ProjectSessionContext } from '../shared/ipc-channels'
import { noteIpcInvoke } from './debug/ipc-rate-meter'

/** 与主进程 `ChapterRebuildResult` 同形（改动时两边一起改）。 */
export interface ChapterRebuildResult {
  success: boolean
  rebuildFromChapter?: number
  throughChapter?: number
  archivedDraftIds?: number[]
  error?: string
}

const CHANNEL = 'chapter:rebuild-from'

/**
 * 把第 `chapterNumber` 章起仍在用的草稿转入历史（正文保留），返回归档收据。
 * 重写本身不在主进程做：调用方拿到 `success` 后走既有的批量创作通道。
 */
export async function rebuildChaptersFrom(
  projectSession: ProjectSessionContext,
  chapterNumber: number,
): Promise<ChapterRebuildResult> {
  const api = typeof window === 'undefined' ? undefined : window.aiNovelAPI
  if (!api) {
    return { success: false, error: '桌面接口不可用，无法发起重建' }
  }
  noteIpcInvoke(CHANNEL)
  const result = await api.invoke(
    CHANNEL,
    chapterNumber,
    projectSession.projectPath,
    projectSession,
  )
  if (!result || typeof result !== 'object') {
    return { success: false, error: '重建没有返回可用结果' }
  }
  return result as ChapterRebuildResult
}
