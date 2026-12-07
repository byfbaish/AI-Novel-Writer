import { formatResourceUri } from '../../../shared/project-paths'
/**
 * ManuscriptGroup — 正文章节折叠组（已定稿章节列表）
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronRight, ChevronDown, FileText, FolderOpen, Copy, PenTool, RotateCcw, Trash2 } from 'lucide-react'
import type { FileNode, ProjectSessionContext } from '../../../shared/ipc-channels'
import type { ChapterDeletionOperation } from '../../../shared/chapter-deletion'
import { ipc } from '../../../services/ipc-client'
import { useProjectStore } from '../../../stores/project-store'
import { toast } from '../../ui/Toast'
import { promptReason } from '../../ui/ConfirmReason'
import { globalEventBus } from '../../../shared/event-bus'
import { useLocaleStore } from '../../../stores/locale-store'
import {
  captureProjectSession,
  isProjectSessionCurrent,
  isProjectSessionPath,
} from '../../project-session-gate'

import { openChapterFile } from './sidebar-file-openers'
import { showSidebarMenu } from './sidebar-menu'
import { useChapterRebuildTarget, useChapterStaleness } from './use-chapter-staleness'
import { chapterTitleCache, chapterTitleCacheKey } from './manuscript-title-cache'
import {
  confirmLegacyKnowledgeAbsentAndContinue,
  deleteFinalizedChapter,
} from './finalized-chapter-deletion'
import { confirm } from '../../ui/Confirm'
import { rebuildChaptersFrom } from '../../../services/chapter-rebuild'
import BatchChapterCreationDialog from '../../dialogs/BatchChapterCreationDialog'

type ManuscriptFileNode = FileNode & { chapterTitle?: string }

/**
 * 已定稿 metadata 优先；旧定稿再 fallback 到蓝图和文件首行。
 *
 * @param filePath    manuscript 文件路径
 * @param fallback    兜底显示名（如 "第1章"）
 * @param chapterNumber 章节号（用于定位蓝图文件）
 */
async function readChapterTitle(
  filePath: string,
  fallback: string,
  projectSession: ProjectSessionContext,
  chapterNumber?: number,
  authoritativeTitle?: string,
): Promise<string | null> {
  if (!isProjectSessionCurrent(projectSession)) return null
  const cacheKey = chapterTitleCacheKey(projectSession.projectPath, filePath)
  if (chapterNumber && authoritativeTitle?.trim()) {
    const prefix = `第${chapterNumber}章`
    const title = authoritativeTitle.trim().startsWith(prefix)
      ? authoritativeTitle.trim().slice(prefix.length).trim()
      : authoritativeTitle.trim()
    const display = title ? `${fallback} ${title}` : fallback
    chapterTitleCache.set(cacheKey, display)
    return display
  }
  if (chapterTitleCache.has(cacheKey)) return chapterTitleCache.get(cacheKey)!

  // 旧定稿没有 outbox 标题时，沿用蓝图 fallback。
  if (chapterNumber) {
    try {
      const bpResult = await ipc.invokeWithProjectSession(
        projectSession,
        'db:blueprint-get',
        chapterNumber,
        projectSession.projectPath,
      )
      if (!isProjectSessionCurrent(projectSession)) return null
      if (bpResult) {
        const display = `第${chapterNumber}章 ${bpResult.title}`
        chapterTitleCache.set(cacheKey, display)
        return display
      }
    } catch { /* 蓝图读取失败时 fallback 到文件首行 */ }
  }

  // fallback: 读取正文首行
  let fileContent = ''
  if (filePath.startsWith('ai-novel://')) {
    const { readResourceContent } = await import('../../../services/resource-protocol')
    fileContent = await readResourceContent(filePath, projectSession)
  } else {
    const result = await ipc.invokeWithProjectSession(
      projectSession,
      'fs:read-file',
      filePath,
      projectSession.projectPath,
    )
    if (result.success) fileContent = result.content
  }

  if (!isProjectSessionCurrent(projectSession)) return null

  if (!fileContent) return fallback
  const firstLine = fileContent.split('\n').find((l: string) => l.trim())
  if (!firstLine) return fallback
  const title = firstLine.replace(/^#+\s*/, '').trim()
  const display = title || fallback
  chapterTitleCache.set(cacheKey, display)
  return display
}

// ===== 正文章节组件 =====

export default function ManuscriptGroup({ files, projectPath }: { files: ManuscriptFileNode[]; projectPath: string }) {
  /** P0-1：哪几章的前提已变（退回过更早的章之后）。 */
  const staleness = useChapterStaleness(projectPath)
  /** 卡 151fcb00 §3.1：上游改过 ⇒ 下游草稿血缘过期时的重建出口。 */
  const rebuildTarget = useChapterRebuildTarget(projectPath)
  const [rebuildDialogStart, setRebuildDialogStart] = useState<number | null>(null)
  const [rebuilding, setRebuilding] = useState(false)


  const [open, setOpen] = useState(true)
  const text = useLocaleStore(s => s.text)
  const currentProject = useProjectStore(s => s.currentProject)
  const [deletionState, setDeletionState] = useState<{
    projectPath: string
    operations: ChapterDeletionOperation[]
  }>({ projectPath: '', operations: [] })
  const incompleteDeletions = deletionState.projectPath === projectPath
    ? deletionState.operations
    : []
  const deletionLoadSequence = useRef(0)
  // 文件路径 → 显示名称的映射（异步加载）
  const [titleMap, setTitleMap] = useState<Record<string, string>>({})

  /**
   * 处置之一：确认这一章**无需改动**（P0-1 期 3）。
   *
   * 三条处置里最省的一条 —— 不重写正文、不重跑模型，只记一条带理由的确认。
   * 理由必填：判定只看世代，理由是留给三个月后的自己看的。
   */
  const acknowledgeChapter = useCallback(async (chapterNumber: number) => {
    const session = captureProjectSession(currentProject)
    if (!session || !isProjectSessionPath(session, projectPath)) return
    const reason = await promptReason(text(
      `确认第 ${chapterNumber} 章在当前改动之后仍然成立？\n\n` +
      '这只记录你的判断，不会改动正文或派生；下次任何一章再被退回或修改，这条确认会自动失效。',
      `Confirm Chapter ${chapterNumber} still holds after the change?\n\n` +
      'This only records your judgement; nothing is rewritten. Any later revert or edit invalidates it automatically.',
    ), {
      title: text('确认无需改动', 'Confirm no change needed'),
      confirmText: text('记录确认', 'Record'),
    })
    if (!reason || !isProjectSessionCurrent(session)) return
    const result = await ipc.invokeWithProjectSession(
      session,
      'db:chapter-staleness-ack',
      chapterNumber,
      reason,
      projectPath,
    )
    if (!isProjectSessionCurrent(session)) return
    if (!result.success) {
      toast.error(text(
        `确认未记录：${result.errorCode === 'REASON_REQUIRED' ? '理由不能为空'
          : result.errorCode === 'CHAPTER_NOT_FINALIZED' ? '这一章不是定稿章'
            : result.error ?? '未知错误'}`,
        `Confirmation was not recorded: ${result.error ?? 'unknown error'}`,
      ))
      return
    }
    toast.success(text(`已记录：第 ${chapterNumber} 章无需改动`, `Recorded: Chapter ${chapterNumber} needs no change`))
    globalEventBus.emit('CHAPTER_DELETION_UPDATED', { projectPath, projectSession: session })
  }, [currentProject, projectPath, text])

  /**
   * 卡 151fcb00 §3.1：把第 N 章起仍在用的草稿转入历史，再把作者带到既有的
   * 批量创作通道上按当前上游重写（不新造生成引擎、不绕过一致性预检与跨卷闸门）。
   */
  const rebuildFromChapter = useCallback(async (chapterNumber: number) => {
    const session = captureProjectSession(currentProject)
    if (!session || !isProjectSessionPath(session, projectPath)) return
    const accepted = await confirm(text(
      `把第 ${chapterNumber} 章起仍在用的草稿转入历史，并按当前上游重写？\n\n`
        + '现有正文不会丢：它们会留在草稿箱的历史里，随时可以打开对照。',
      `Move the drafts from chapter ${chapterNumber} onward into history and rewrite them against the current upstream?\n\n`
        + 'Nothing is lost: they stay readable in the draft box history.',
    ), {
      title: text(`重建第 ${chapterNumber} 章起`, `Rebuild from chapter ${chapterNumber}`),
      confirmText: text('转入历史并继续', 'Move to history and continue'),
    })
    if (!accepted || !isProjectSessionCurrent(session)) return
    setRebuilding(true)
    try {
      const result = await rebuildChaptersFrom(session, chapterNumber)
      if (!isProjectSessionCurrent(session)) return
      if (!result.success) {
        toast.error(text(
          `重建没有开始：${result.error ?? '未知错误'}`,
          `The rebuild did not start: ${result.error ?? 'unknown error'}`,
        ))
        return
      }
      toast.success(text(
        `第 ${chapterNumber} 章起的旧稿已转入历史；接下来确认按新版重写`,
        `Drafts from chapter ${chapterNumber} moved to history; confirm the rewrite next`,
      ))
      globalEventBus.emit('REFRESH_RESOURCE', {
        resources: ['drafts', 'fileTree'],
        projectPath,
        projectSession: session,
      })
      setRebuildDialogStart(chapterNumber)
    } finally {
      if (isProjectSessionCurrent(session)) setRebuilding(false)
    }
  }, [currentProject, projectPath, text])

  // 每次 files 变化时异步读取各文件标题（命中缓存的路径直接跳过 IPC）
  const filesDep = files.map(f => `${f.path}\u0000${f.chapterTitle ?? ''}`).join(',')
  useEffect(() => {
    if (files.length === 0) return
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectPath)) return
    let cancelled = false
    const load = async () => {
      // 只读取当前 state 中还没有的路径（增量更新，避免重复 IPC 调用）
      const missing = files.filter(f => (
        !f.name.includes('_notes')
        && !titleMap[chapterTitleCacheKey(projectPath, f.path)]
      ))
      if (missing.length === 0) return
      const entries: Record<string, string> = {}
      await Promise.all(
        missing.map(async (f) => {
          const rawName = f.name.replace(/\.[^.]+$/, '')
          const chMatch = rawName.match(/^chapter_(\d+)$/)
          const fallback = chMatch ? text(`第${parseInt(chMatch[1], 10)}章`, `Chapter ${parseInt(chMatch[1], 10)}`) : rawName
          const chNum = chMatch ? parseInt(chMatch[1], 10) : undefined
          try {
            const title = await readChapterTitle(f.path, fallback, projectSession, chNum, f.chapterTitle)
            if (title !== null) entries[chapterTitleCacheKey(projectPath, f.path)] = title
          } catch {
            // 读取失败时保留界面上的兜底名称；不把失败当成空正文或缓存结果。
          }
        })
      )
      if (!cancelled && isProjectSessionCurrent(projectSession)) {
        setTitleMap(prev => ({ ...prev, ...entries }))
      }
    }
    void load()
    return () => { cancelled = true }
  }, [files, filesDep, projectPath, titleMap, text, currentProject])

  const getDisplay = (f: ManuscriptFileNode) => {
    const rawName = f.name.replace(/\.[^.]+$/, '')
    const chMatch = rawName.match(/^chapter_(\d+)$/)
    const chapterNumber = chMatch ? parseInt(chMatch[1], 10) : undefined
    const fallback = chapterNumber
      ? text(`第${chapterNumber}章`, `Chapter ${chapterNumber}`)
      : rawName
    if (chapterNumber && f.chapterTitle?.trim()) {
      const prefix = `第${chapterNumber}章`
      const title = f.chapterTitle.trim().startsWith(prefix)
        ? f.chapterTitle.trim().slice(prefix.length).trim()
        : f.chapterTitle.trim()
      return title ? `${fallback} ${title}` : fallback
    }
    return titleMap[chapterTitleCacheKey(projectPath, f.path)] ?? fallback
  }

  // 只显示正文章节（过滤掉旧的 _notes 文件）
  const chapterFiles = files.filter(f => !f.name.includes('_notes'))

  const fetchIncompleteDeletions = useCallback(async (projectSession: ProjectSessionContext) => {
    const requestId = ++deletionLoadSequence.current
    const result = await ipc.invokeWithProjectSession(
      projectSession,
      'chapter:list-incomplete-deletions',
      projectPath,
    )
    if (
      requestId !== deletionLoadSequence.current
      || !isProjectSessionCurrent(projectSession)
    ) return null
    return result.success ? result.operations ?? [] : []
  }, [projectPath])

  const loadIncompleteDeletions = useCallback(async (projectSession: ProjectSessionContext) => {
    const operations = await fetchIncompleteDeletions(projectSession)
    if (operations === null) return
    setDeletionState({
      projectPath,
      operations,
    })
  }, [fetchIncompleteDeletions, projectPath])

  useEffect(() => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectPath)) return
    void fetchIncompleteDeletions(projectSession).then(operations => {
      if (operations === null) return
      setDeletionState({ projectPath, operations })
    })
  }, [currentProject, fetchIncompleteDeletions, projectPath])

  useEffect(() => globalEventBus.on('CHAPTER_DELETION_UPDATED', payload => {
    if (
      !isProjectSessionPath(payload.projectSession, projectPath)
      || !isProjectSessionCurrent(payload.projectSession)
    ) return
    void loadIncompleteDeletions(payload.projectSession)
  }), [loadIncompleteDeletions, projectPath])

  const deleteManuscriptChapter = async (
    filePath: string,
    displayName: string,
    chapterNumber: number | undefined,
  ) => {
    const match = filePath.match(/^ai-novel:\/\/manuscript\/(\d+)$/)
    if (!match || chapterNumber === undefined) {
      toast.error(text('当前章节路径不支持直接删除', 'This chapter path cannot be deleted directly.'))
      return
    }
    await deleteFinalizedChapter({
      project: currentProject,
      projectPath,
      draftId: Number(match[1]),
      chapterNumber,
      displayName,
      tabFilePath: filePath,
      surface: 'manuscript',
    })
  }

  const retryDeletion = async (operation: ChapterDeletionOperation) => {
    const projectSession = captureProjectSession(currentProject)
    if (!projectSession || !isProjectSessionPath(projectSession, projectPath)) return
    const result = await ipc.invokeWithProjectSession(
      projectSession,
      'chapter:retry-deletion',
      operation.operationId,
      projectPath,
    )
    if (!isProjectSessionCurrent(projectSession)) return
    await loadIncompleteDeletions(projectSession)
    if (result.success) {
      globalEventBus.emit('REFRESH_RESOURCE', {
        resources: ['drafts', 'fileTree'],
        projectPath,
        projectSession,
      })
      toast.success(text(`第${operation.chapterNumber}章派生投影清理完成`, `Chapter ${operation.chapterNumber} projection cleanup completed.`))
    } else {
      toast.error(text(
        `重试清理失败\n\n${result.error ?? '未知错误'}`,
        `Cleanup retry failed\n\n${result.error ?? 'Unknown error'}`,
      ))
    }
  }

  const confirmLegacyDeletion = async (operation: ChapterDeletionOperation) => {
    const displayName = operation.chapterTitle
      ? text(`第${operation.chapterNumber}章 ${operation.chapterTitle}`, `Chapter ${operation.chapterNumber} ${operation.chapterTitle}`)
      : text(`第${operation.chapterNumber}章`, `Chapter ${operation.chapterNumber}`)
    await confirmLegacyKnowledgeAbsentAndContinue({
      project: currentProject,
      projectPath,
      draftId: operation.draftId,
      chapterNumber: operation.chapterNumber,
      displayName,
      tabFilePath: formatResourceUri({ kind: 'manuscript', id: operation.draftId }),
      surface: 'manuscript',
    }, operation.operationId)
  }

  return (
    <div>
      <div
        className="tree-item gap-1.5 cursor-pointer select-none"
        style={{ paddingLeft: 10 }}
        onClick={() => setOpen(v => !v)}
      >
        {open
          ? <ChevronDown size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          : <ChevronRight size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
        }
        <PenTool size={14} style={{ color: 'var(--color-text-muted)' }} />
        <span className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>{text('正文章节', 'Manuscript chapters')}</span>
        {chapterFiles.length > 0 && (
          <span className="ml-auto text-[0.7rem]" style={{ color: 'var(--color-text-muted)' }}>
            {text(`${chapterFiles.length} 章`, `${chapterFiles.length} chapters`)}
          </span>
        )}
      </div>
      {open && (
        <div>
          {rebuildTarget && (
            <div
              data-testid="chapter-rebuild-affordance"
              className="flex items-start gap-1.5 py-1 pr-2"
              style={{ paddingLeft: 30, color: 'var(--color-warning-text)' }}
            >
              <AlertTriangle size={11} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="flex-1">
                <div className="text-xs leading-snug">
                  {text(
                    `第 ${rebuildTarget.fromChapter - 1} 章定稿后又改过，第 ${rebuildTarget.fromChapter} 章起是按旧版写的。`
                      + `点「重建第 ${rebuildTarget.fromChapter} 章起」可以照新版重写，现有正文留在历史里，不会丢。`,
                    `Chapter ${rebuildTarget.fromChapter - 1} was edited after it was finalized, so the chapters from `
                      + `${rebuildTarget.fromChapter} were written against the older text. "Rebuild from chapter `
                      + `${rebuildTarget.fromChapter}" rewrites them against the new version; the current text is kept in history.`,
                  )}
                </div>
                <button
                  type="button"
                  className="mt-1 flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.7rem] hover:bg-[var(--color-hover)] disabled:opacity-60"
                  disabled={rebuilding}
                  onClick={() => void rebuildFromChapter(rebuildTarget.fromChapter)}
                >
                  <RotateCcw size={10} />
                  {text(`重建第 ${rebuildTarget.fromChapter} 章起`, `Rebuild from chapter ${rebuildTarget.fromChapter}`)}
                </button>
              </div>
            </div>
          )}
          {incompleteDeletions.map(operation => {
            const requiresLegacyConfirmation = operation.legacyKnowledgeAuthorization === 'required'
            const details = [
              operation.manuscriptStatus === 'failed' ? operation.manuscriptError : '',
              operation.knowledgeStatus === 'failed' ? operation.knowledgeError : '',
              requiresLegacyConfirmation
                ? text('旧定稿缺少可验证的知识文档身份，需要人工核对', 'Legacy finalization needs manual knowledge-projection verification')
                : '',
            ].filter(Boolean).join('；')
            return (
              <div
                key={operation.operationId}
                className="flex items-center gap-1.5 py-1 pr-2"
                style={{ paddingLeft: 30, color: 'var(--color-warning)' }}
                title={details}
              >
                <AlertTriangle size={11} style={{ flexShrink: 0 }} />
                <span className="text-xs flex-1 truncate">
                  {requiresLegacyConfirmation
                    ? text(`第${operation.chapterNumber}章待人工确认知识投影`, `Chapter ${operation.chapterNumber} awaits knowledge-projection confirmation`)
                    : text(`第${operation.chapterNumber}章清理${operation.status === 'failed' ? '失败' : '待完成'}`, `Chapter ${operation.chapterNumber} cleanup ${operation.status === 'failed' ? 'failed' : 'pending'}`)}
                </span>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.7rem] hover:bg-[var(--color-hover)]"
                  title={requiresLegacyConfirmation
                    ? text('确认人工核对并继续', 'Confirm manual review and continue')
                    : text('重试清理', 'Retry cleanup')}
                  onClick={() => void (requiresLegacyConfirmation
                    ? confirmLegacyDeletion(operation)
                    : retryDeletion(operation))}
                >
                  <RotateCcw size={10} />
                  {requiresLegacyConfirmation
                    ? text('确认人工核对并继续', 'Confirm and continue')
                    : text('重试清理', 'Retry cleanup')}
                </button>
              </div>
            )
          })}
          {chapterFiles.length === 0 ? (
            <div className="text-xs py-1" style={{ paddingLeft: 34, color: 'var(--color-text-muted)' }}>
              {text('暂无定稿章节', 'No finalized chapters')}
            </div>
          ) : (
            chapterFiles.map(f => {
              const displayName = getDisplay(f)
              const chapterMatch = f.name.replace(/\.[^.]+$/, '').match(/^chapter_(\d+)$/)
              const chapterNumber = chapterMatch ? Number(chapterMatch[1]) : undefined
              return (
                <div
                  key={f.path}
                  className="tree-item gap-1.5 cursor-pointer"
                  style={{ paddingLeft: 30 }}
                  onClick={() => openChapterFile(f.path, displayName)}
                  onContextMenu={e => showSidebarMenu([
                    {
                      key: 'open',
                      label: text('打开章节', 'Open chapter'),
                      icon: <FolderOpen size={13} />,
                      onClick: () => openChapterFile(f.path, displayName),
                    },
                    { key: 'div1', type: 'divider' as const },
                    {
                      key: 'copy-path',
                      label: text('复制文件路径', 'Copy file path'),
                      icon: <Copy size={13} />,
                      onClick: () => navigator.clipboard.writeText(f.path).catch(() => { }),
                    },
                    { key: 'div2', type: 'divider' as const },
                    {
                      key: 'delete',
                      label: text('删除正文', 'Delete manuscript'),
                      icon: <Trash2 size={13} />,
                      danger: true,
                      onClick: () => deleteManuscriptChapter(f.path, displayName, chapterNumber),
                    },
                  ], e)}
                  title={text(`点击打开 — ${displayName}`, `Open — ${displayName}`)}
                >
                  <FileText size={11} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
                  <span className="text-sm truncate flex-1" style={{ color: 'var(--color-text-secondary)' }}>
                    {displayName}
                  </span>
                  {chapterNumber !== undefined && staleness.get(chapterNumber)?.state === 'stale' && (
                    <span
                      data-testid="chapter-stale-badge"
                      className="text-[0.7rem] flex-shrink-0 cursor-pointer underline decoration-dotted"
                      title={text(
                        `第 ${staleness.get(chapterNumber)?.staleFromChapter ?? '?'} 章已退回或修改，本章派生相对它已过期；请重新定稿、修复后处理，或确认无需改动`,
                        `Chapter ${staleness.get(chapterNumber)?.staleFromChapter ?? '?'} was reverted or edited; this chapter's derived facts are now stale. Re-finalize, rebuild post-processing, or confirm it needs no change.`,
                      )}
                      style={{ color: 'var(--color-warning-text)' }}
                    >
                      ⚠ {text('前提已变', 'Stale')}
                    </span>
                  )}
                  {chapterNumber !== undefined && staleness.get(chapterNumber)?.state === 'stale' && (
                    <button
                      type="button"
                      className="text-[0.7rem] flex-shrink-0 underline decoration-dotted"
                      title={text('处置这一章', 'Resolve this chapter')}
                      style={{ color: 'var(--color-warning-text)' }}
                      onClick={(event) => {
                        event.stopPropagation()
                        showSidebarMenu([
                          {
                            key: 'ack',
                            label: text('确认无需改动（记理由）', 'Confirm no change needed (records a reason)'),
                            onClick: () => void acknowledgeChapter(chapterNumber),
                          },
                          {
                            key: 'open',
                            label: text('打开这一章（改后重新定稿）', 'Open this chapter (edit, then re-finalize)'),
                            onClick: () => openChapterFile(f.path, displayName),
                          },
                        ], event)
                      }}
                    >
                      {text('处置', 'Resolve')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="opacity-70 hover:opacity-100 rounded p-0.5"
                    title={text('删除正文', 'Delete manuscript')}
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteManuscriptChapter(f.path, displayName, chapterNumber)
                    }}
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
              )
            })
          )}
        </div>
      )}
      {/* 归档完成后把作者带到既有的批量创作通道（章节范围由它自己按「第一张没有草稿的章」算）。 */}
      <BatchChapterCreationDialog
        isOpen={rebuildDialogStart !== null}
        startChapterNumber={rebuildDialogStart}
        onClose={() => setRebuildDialogStart(null)}
      />
    </div>
  )
}
