import { ipcMain } from 'electron'

import { isProjectSessionContext } from '../../src/shared/project-session-context'
import type { DeleteFinalizedChapterRequest } from '../../src/shared/chapter-deletion'
import { getCurrentProjectPath } from '../database'
import {
  chapterDeletionService,
  type ChapterDeletionService,
} from '../services/chapter-deletion-service'
import { projectAccess } from '../services/project-access'
import { assertRequiredExpectedProjectPath } from '../utils/project-context'

type ChapterLifecycleHandler = (event: unknown, ...args: never[]) => unknown

export function registerChapterLifecycleController(
  service: ChapterDeletionService = chapterDeletionService,
): void {
  const register = (channel: string, handler: ChapterLifecycleHandler) => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      const candidate = args.at(-1)
      const context = isProjectSessionContext(candidate) ? candidate : undefined
      if (context) args.pop()
      try {
        const lease = projectAccess.assertCurrentProjectContext(context, getCurrentProjectPath())
        return await (handler as (event: unknown, ...handlerArgs: unknown[]) => unknown)(
          event,
          ...args,
          lease.rootPath,
        )
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined
        const details = error && typeof error === 'object'
          && 'chapterNumber' in error && 'latestFinalizedChapter' in error
          ? {
              chapterNumber: Number((error as { chapterNumber: unknown }).chapterNumber),
              latestFinalizedChapter: Number((error as { latestFinalizedChapter: unknown }).latestFinalizedChapter),
            }
          : undefined
        return {
          success: false,
          committed: false,
          error: error instanceof Error ? error.message : String(error),
          // 只透传已知的机器码，别把任意 code 当成契约漏出去。
          ...(code === 'FINALIZED_CHAIN_TAIL_REQUIRED'
            ? { errorCode: code, ...(details ? { errorDetails: details } : {}) }
            : {}),
        }
      }
    })
  }

  register('chapter:delete-finalized', async (
    _event,
    request: DeleteFinalizedChapterRequest,
    expectedProjectPath: string,
    projectRoot: string,
  ) => {
    assertRequiredExpectedProjectPath(projectRoot, expectedProjectPath)
    return service.delete(projectRoot, request)
  })

  register('chapter:revert-finalized', async (
    _event,
    request: DeleteFinalizedChapterRequest,
    expectedProjectPath: string,
    projectRoot: string,
  ) => {
    assertRequiredExpectedProjectPath(projectRoot, expectedProjectPath)
    return service.revert(projectRoot, request)
  })

  register('chapter:retry-deletion', async (
    _event,
    operationId: string,
    expectedProjectPath: string,
    projectRoot: string,
  ) => {
    assertRequiredExpectedProjectPath(projectRoot, expectedProjectPath)
    return service.retry(projectRoot, operationId)
  })

  register('chapter:confirm-legacy-knowledge-absent', async (
    _event,
    operationId: string,
    expectedProjectPath: string,
    projectRoot: string,
  ) => {
    assertRequiredExpectedProjectPath(projectRoot, expectedProjectPath)
    return service.confirmLegacyKnowledgeAbsent(projectRoot, operationId)
  })

  register('chapter:list-incomplete-deletions', async (
    _event,
    expectedProjectPath: string,
    projectRoot: string,
  ) => {
    assertRequiredExpectedProjectPath(projectRoot, expectedProjectPath)
    return { success: true, operations: service.listIncomplete(projectRoot) }
  })

  /**
   * 卡 151fcb00 §3.1：上游定稿后又改过 ⇒ 下游草稿血缘永远过期时的重建出口。
   *
   * 入参 `(chapterNumber, expectedProjectPath, projectSession?)`，返回
   * `ChapterRebuildResult`（`rebuildFromChapter / throughChapter / archivedDraftIds`）。
   * 只归档第 N 章起仍在用的草稿（正文保留）；重写本身走既有批量创作通道。
   */
  register('chapter:rebuild-from', async (
    _event,
    chapterNumber: number,
    expectedProjectPath: string,
    projectRoot: string,
  ) => {
    assertRequiredExpectedProjectPath(projectRoot, expectedProjectPath)
    return service.rebuildFrom(chapterNumber)
  })
}
