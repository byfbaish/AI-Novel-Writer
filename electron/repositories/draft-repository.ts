/**
 * DraftRepository — 草稿 (drafts 表 + contents 联动)
 *
 * 草稿是创作栈的主线。status='finalized' 代表定稿。
 * 正文统一存储在 contents 表中，drafts 只持有 content_id 外键。
 */
import { createHash } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'
import { getProjectDb } from '../database'
import { ContentRepository } from './content-repository'
import { hasColumn } from './derived-source-ref'
import type { DraftSourceDependency } from '../../src/shared/draft-source-dependency'

const DRAFT_META_SELECT = `
  SELECT drafts.*, finalization_outbox.chapter_title
  FROM drafts
  LEFT JOIN finalization_outbox
    ON drafts.status = 'finalized' AND finalization_outbox.draft_id = drafts.id
`

/** 草稿元数据（不含正文，适合列表查询） */
export interface DraftMeta {
    id: number
    chapterNumber: number
    chapterTitle?: string
    version: number
    status: string
    source: string
    contentId: number
    wordCount: number
    sourceDependencies: DraftSourceDependency[]
    dependenciesStale: boolean
    createdAt: string
    updatedAt: string
}

/** 草稿完整数据（含正文） */
export interface DraftFull extends DraftMeta {
    content: string
}

/** `DraftRepository.forkVersion` 的收据：旧行已归档，新行是新版本。 */
export interface DraftVersionFork {
    archivedDraftId: number
    draftId: number
    version: number
    contentId: number
}

/** `DraftRepository.archiveActiveFrom` 的一行：被转入历史（正文保留）的草稿。 */
export interface ArchivedDraftRow {
    draftId: number
    chapterNumber: number
    version: number
}

function sha256(value: string): string {
    return createHash('sha256').update(value, 'utf8').digest('hex')
}

function parseDependencies(value: unknown): { dependencies: DraftSourceDependency[]; valid: boolean } {
    if (typeof value !== 'string') return { dependencies: [], valid: false }
    try {
        const parsed = JSON.parse(value) as unknown
        if (!Array.isArray(parsed) || parsed.length > 500) return { dependencies: [], valid: false }
        const dependencies: DraftSourceDependency[] = []
        const seen = new Set<number>()
        for (const raw of parsed) {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { dependencies: [], valid: false }
            const dependency = raw as Record<string, unknown>
            const kind = dependency.kind
            if (
                !Number.isSafeInteger(dependency.draftId)
                || (dependency.draftId as number) < 1
                || typeof dependency.contentHash !== 'string'
                || !/^[a-f0-9]{64}$/u.test(dependency.contentHash)
                || seen.has(dependency.draftId as number)
                || !(kind === undefined || kind === 'candidate' || kind === 'finalized' || kind === 'legacy-finalized')
                || ((kind === 'finalized' || kind === 'legacy-finalized') && (
                    !Number.isSafeInteger(dependency.chapterNumber)
                    || (dependency.chapterNumber as number) < 1
                ))
                || (kind === 'finalized' && (
                    typeof dependency.finalizationId !== 'string'
                    || !dependency.finalizationId.trim()
                    || dependency.finalizationId.length > 500
                ))
                || (kind !== 'finalized' && dependency.finalizationId !== undefined)
                || ((kind === undefined || kind === 'candidate') && dependency.chapterNumber !== undefined)
            ) return { dependencies: [], valid: false }
            seen.add(dependency.draftId as number)
            const base = {
                draftId: dependency.draftId as number,
                contentHash: dependency.contentHash,
            }
            dependencies.push(kind === 'finalized'
                ? {
                    ...base,
                    kind,
                    chapterNumber: dependency.chapterNumber as number,
                    finalizationId: dependency.finalizationId as string,
                }
                : kind === 'legacy-finalized'
                    ? { ...base, kind, chapterNumber: dependency.chapterNumber as number }
                    : kind === 'candidate'
                        ? { ...base, kind }
                        : base)
        }
        return { dependencies, valid: true }
    } catch {
        return { dependencies: [], valid: false }
    }
}

interface DraftDependencyState {
    contentHash: string
    chapterNumber: number
    status: string
    sourceDependencies: DraftSourceDependency[]
    sourceDependenciesValid: boolean
    authoritativeFinalized: boolean
    finalizationId: string | null
    receiptContentHash: string | null
    receiptContentMatches: boolean
}

function dependencyStates(
    db: BetterSqlite3.Database,
    dependencyIds: readonly number[],
): Map<number, DraftDependencyState> {
    const states = new Map<number, DraftDependencyState>()
    const pendingIds = [...new Set(dependencyIds)]
    const queuedIds = new Set(pendingIds)
    for (let offset = 0; offset < pendingIds.length;) {
        const chunk = pendingIds.slice(offset, offset + 500)
        offset += chunk.length
        if (chunk.length === 0) continue
        const placeholders = chunk.map(() => '?').join(', ')
        const rows = db.prepare(`
          SELECT drafts.id, drafts.chapter_number, drafts.status, drafts.source_dependencies,
                 contents.body,
                 finalization_outbox.finalization_id,
                 finalization_outbox.content_hash AS receipt_content_hash,
                 finalization_outbox.content_snapshot,
                 NOT EXISTS (
                   SELECT 1 FROM drafts newer
                   WHERE newer.chapter_number = drafts.chapter_number
                     AND newer.status = 'finalized'
                     AND (newer.version > drafts.version OR (newer.version = drafts.version AND newer.id > drafts.id))
                 ) AS authoritative_finalized
          FROM drafts
          JOIN contents ON contents.id = drafts.content_id
          LEFT JOIN finalization_outbox ON finalization_outbox.draft_id = drafts.id
          WHERE drafts.id IN (${placeholders})
        `).all(...chunk) as Array<{
            id: number
            chapter_number: number
            status: string
            source_dependencies: string
            body: string
            finalization_id: string | null
            receipt_content_hash: string | null
            content_snapshot: string | null
            authoritative_finalized: number
        }>
        for (const row of rows) {
            const parsedDependencies = parseDependencies(row.source_dependencies)
            states.set(row.id, {
                contentHash: sha256(row.body),
                chapterNumber: row.chapter_number,
                status: row.status,
                sourceDependencies: parsedDependencies.dependencies,
                sourceDependenciesValid: parsedDependencies.valid,
                authoritativeFinalized: row.authoritative_finalized === 1,
                finalizationId: row.finalization_id,
                receiptContentHash: row.receipt_content_hash,
                receiptContentMatches: row.content_snapshot === null || row.content_snapshot === row.body,
            })
            if (!parsedDependencies.valid) continue
            for (const dependency of parsedDependencies.dependencies) {
                if (queuedIds.has(dependency.draftId)) continue
                queuedIds.add(dependency.draftId)
                pendingIds.push(dependency.draftId)
            }
        }
    }
    return states
}

function dependencyIsCurrent(
    dependency: DraftSourceDependency,
    state: DraftDependencyState | undefined,
): boolean {
    if (!state || state.contentHash !== dependency.contentHash) return false
    if (!('chapterNumber' in dependency)) return true
    if (
        state.status !== 'finalized'
        || !state.authoritativeFinalized
        || state.chapterNumber !== dependency.chapterNumber
    ) return false
    if (dependency.kind === 'legacy-finalized') return state.finalizationId === null
    return 'finalizationId' in dependency
        && state.finalizationId === dependency.finalizationId
        && state.receiptContentHash === dependency.contentHash
        && state.receiptContentMatches
}

function dependencyLineageIsCurrent(
    rootId: number,
    states: ReadonlyMap<number, DraftDependencyState>,
    memo: Map<number, boolean>,
): boolean {
    const cached = memo.get(rootId)
    if (cached !== undefined) return cached

    const visiting = new Set<number>([rootId])
    const stack: Array<{ draftId: number; nextDependencyIndex: number }> = [
        { draftId: rootId, nextDependencyIndex: 0 },
    ]
    while (stack.length > 0) {
        const frame = stack[stack.length - 1]
        if (!frame) break
        if (memo.has(frame.draftId)) {
            visiting.delete(frame.draftId)
            stack.pop()
            continue
        }

        const state = states.get(frame.draftId)
        if (!state || !state.sourceDependenciesValid) {
            memo.set(frame.draftId, false)
            visiting.delete(frame.draftId)
            stack.pop()
            continue
        }

        const dependency = state.sourceDependencies[frame.nextDependencyIndex]
        if (!dependency) {
            memo.set(frame.draftId, state.sourceDependencies.every(source => (
                dependencyIsCurrent(source, states.get(source.draftId))
                && memo.get(source.draftId) === true
            )))
            visiting.delete(frame.draftId)
            stack.pop()
            continue
        }
        frame.nextDependencyIndex += 1

        if (!dependencyIsCurrent(dependency, states.get(dependency.draftId))) {
            memo.set(frame.draftId, false)
            continue
        }
        if (memo.has(dependency.draftId)) continue
        if (visiting.has(dependency.draftId)) {
            memo.set(frame.draftId, false)
            continue
        }

        visiting.add(dependency.draftId)
        stack.push({ draftId: dependency.draftId, nextDependencyIndex: 0 })
    }
    return memo.get(rootId) === true
}

function dependenciesAreCurrent(
    dependencies: readonly DraftSourceDependency[],
    states: ReadonlyMap<number, DraftDependencyState>,
    memo: Map<number, boolean>,
): boolean {
    return dependencies.every(dependency => (
        dependencyIsCurrent(dependency, states.get(dependency.draftId))
        && dependencyLineageIsCurrent(dependency.draftId, states, memo)
    ))
}

function rowsToMeta(db: BetterSqlite3.Database, rows: Record<string, unknown>[]): DraftMeta[] {
    const parsed = rows.map(row => ({ row, ...parseDependencies(row.source_dependencies) }))
    const states = dependencyStates(
        db,
        parsed.flatMap(item => item.dependencies.map(dependency => dependency.draftId)),
    )
    const memo = new Map<number, boolean>()
    return parsed.map(({ row, dependencies, valid }) => rowToMeta(row, dependencies, valid, states, memo))
}

/** DB 行 → DraftMeta */
function rowToMeta(
    row: Record<string, unknown>,
    sourceDependencies: DraftSourceDependency[],
    dependenciesValid: boolean,
    states: ReadonlyMap<number, DraftDependencyState>,
    memo: Map<number, boolean>,
): DraftMeta {
    const chapterTitle = typeof row.chapter_title === 'string' && row.chapter_title.trim()
        ? row.chapter_title
        : undefined
    return {
        id: row.id as number,
        chapterNumber: row.chapter_number as number,
        ...(chapterTitle ? { chapterTitle } : {}),
        version: row.version as number,
        status: row.status as string,
        source: row.source as string,
        contentId: row.content_id as number,
        wordCount: row.word_count as number,
        sourceDependencies,
        dependenciesStale: !dependenciesValid || !dependenciesAreCurrent(sourceDependencies, states, memo),
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
    }
}

export class DraftRepository {
    /**
     * 创建草稿（先写 contents 再建 draft 记录）
     * 返回新建的 draft ID
     */
    static create(params: {
        chapterNumber: number
        version?: number
        source: 'write' | 'rewrite'
        content: string
        wordCount: number
        sourceDependencies?: DraftSourceDependency[]
    }, capturedDatabase?: BetterSqlite3.Database): number {
        const db = capturedDatabase ?? getProjectDb()
        if (!db) throw new Error('[DraftRepository] 数据库未连接')

        // 事务内原子分配 version，避免 getNextVersion + create 竞态
        const tx = db.transaction(() => {
            const serializedDependencies = JSON.stringify(params.sourceDependencies ?? [])
            const parsedDependencies = parseDependencies(serializedDependencies)
            if (!parsedDependencies.valid) throw new Error('GENERATION_DRAFT_SOURCE_INVALID')
            const states = dependencyStates(
                db,
                parsedDependencies.dependencies.map(dependency => dependency.draftId),
            )
            // 必须是白名单码：中文 message 会被 IPC 网关压成 `GENERATION_REQUEST_FAILED:Error`，
            // 作者只能看到「Error」两个字（2026-10-24 实测）。
            if (!dependenciesAreCurrent(parsedDependencies.dependencies, states, new Map())) {
                throw new Error('GENERATION_DRAFT_SOURCE_STALE')
            }

            const row = db.prepare(`
        SELECT MAX(version) as maxVer FROM drafts WHERE chapter_number = ?
      `).get(params.chapterNumber) as { maxVer: number | null }
            const version = (row.maxVer ?? 0) + 1

            const contentId = Number(db.prepare('INSERT INTO contents(body) VALUES(?)').run(params.content).lastInsertRowid)
            const result = db.prepare(`
        INSERT INTO drafts (
          chapter_number, version, source, content_id, word_count, source_dependencies
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(
                params.chapterNumber,
                version,
                params.source,
                contentId,
                params.wordCount,
                serializedDependencies,
            )
            return Number(result.lastInsertRowid)
        })

        return tx()
    }

    /**
     * 从一条既有草稿派生「同章下一个版本」（卡 151fcb00 §3.2 / 判据 1①③）。
     *
     * 定稿过的正文是既成事实：旧行的 `content_id` 与正文哈希是下游血缘的锚点，
     * 原地改写会让下游永久「依据已变」（实机 live-run-1130 第 6 章就是这么卡死的：
     * `finalization_outbox.content_revision` 已经到 2，下游还记着旧哈希）。
     * 所以派生 = 旧行**归档**（正文与 id 永久冻结、仍可读）+ 新行 `version=max+1`
     * 带一份**新的** contents 行，作者只在适合编辑的那一行上动手。
     */
    static forkVersion(params: {
        draftId: number
        /** 新行状态：退回草稿回到 `revised`，其余场景默认 `draft`。 */
        status?: 'draft' | 'revised'
    }, capturedDatabase?: BetterSqlite3.Database): DraftVersionFork {
        const db = capturedDatabase ?? getProjectDb()
        if (!db) throw new Error('[DraftRepository] 数据库未连接')

        const tx = db.transaction(() => {
            const target = db.prepare(`
                SELECT id, chapter_number, version, status, source, content_id, word_count, source_dependencies
                FROM drafts WHERE id = ?
            `).get(params.draftId) as {
                id: number
                chapter_number: number
                version: number
                status: string
                source: string
                content_id: number
                word_count: number
                source_dependencies: string
            } | undefined
            if (!target) throw new Error(`草稿不存在：${params.draftId}`)
            if (target.status === 'archived') {
                throw Object.assign(new Error('这一稿已经在历史里归档，正文不可再改'), {
                    code: 'DRAFT_ALREADY_ARCHIVED' as const,
                })
            }

            const body = db.prepare('SELECT body FROM contents WHERE id = ?')
                .get(target.content_id) as { body: string } | undefined
            const versionRow = db.prepare(
                'SELECT MAX(version) as maxVer FROM drafts WHERE chapter_number = ?',
            ).get(target.chapter_number) as { maxVer: number | null }
            const version = (versionRow.maxVer ?? 0) + 1

            const contentId = Number(
                db.prepare('INSERT INTO contents(body) VALUES(?)').run(body?.body ?? '').lastInsertRowid,
            )
            const outlineRev = hasColumn(db, 'drafts', 'outline_rev')
                ? (db.prepare('SELECT outline_rev AS outlineRev FROM drafts WHERE id = ?')
                    .get(target.id) as { outlineRev: number | null } | undefined)?.outlineRev ?? null
                : null
            const inserted = outlineRev === null
                ? db.prepare(`
                    INSERT INTO drafts (
                        chapter_number, version, status, source, content_id, word_count, source_dependencies
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                `).run(
                    target.chapter_number,
                    version,
                    params.status ?? 'draft',
                    target.source,
                    contentId,
                    target.word_count,
                    target.source_dependencies,
                )
                : db.prepare(`
                    INSERT INTO drafts (
                        chapter_number, version, status, source, content_id, word_count, source_dependencies, outline_rev
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `).run(
                    target.chapter_number,
                    version,
                    params.status ?? 'draft',
                    target.source,
                    contentId,
                    target.word_count,
                    target.source_dependencies,
                    outlineRev,
                )

            // 旧行只换状态，正文/哈希/id 一律不动 —— 下游仍能解析到它当初记下的那一份。
            db.prepare("UPDATE drafts SET status = 'archived', updated_at = datetime('now') WHERE id = ?")
                .run(target.id)

            return {
                archivedDraftId: target.id,
                draftId: Number(inserted.lastInsertRowid),
                version,
                contentId,
            }
        })

        return tx()
    }

    /**
     * 「重建第 N 章起」的归档半边（卡 151fcb00 §3.1）：第 N 章起仍在用的草稿
     * 转入历史，正文保留；已定稿/已归档的行不动（定稿是事实，要改必须先退回草稿）。
     *
     * 归档必须在生成**之前**落地：作者点的是「重建」，承诺的是「现有正文留在历史里」。
     */
    static archiveActiveFrom(chapterNumber: number): ArchivedDraftRow[] {
        const db = getProjectDb()
        if (!db) throw new Error('[DraftRepository] 数据库未连接')

        const tx = db.transaction(() => {
            const rows = db.prepare(`
                SELECT id, chapter_number, version FROM drafts
                WHERE chapter_number >= ? AND status NOT IN ('finalized', 'archived')
                ORDER BY chapter_number ASC, version ASC
            `).all(chapterNumber) as Array<{ id: number; chapter_number: number; version: number }>
            if (rows.length === 0) return []
            db.prepare(`
                UPDATE drafts SET status = 'archived', updated_at = datetime('now')
                WHERE chapter_number >= ? AND status NOT IN ('finalized', 'archived')
            `).run(chapterNumber)
            return rows.map(row => ({
                draftId: row.id,
                chapterNumber: row.chapter_number,
                version: row.version,
            }))
        })

        return tx()
    }

    /** 列出章节的所有草稿（不含正文，按版本升序） */
    static listByChapter(chapterNumber: number): DraftMeta[] {
        const db = getProjectDb()
        if (!db) return []

        const rows = db.prepare(`
      ${DRAFT_META_SELECT}
      WHERE drafts.chapter_number = ?
      ORDER BY drafts.version ASC
    `).all(chapterNumber) as Record<string, unknown>[]

        return rowsToMeta(db, rows)
    }

    /** 列出全部章节的草稿元数据（按章节、版本升序） */
    static listAll(): DraftMeta[] {
        const db = getProjectDb()
        if (!db) return []

        const rows = db.prepare(`
      ${DRAFT_META_SELECT}
      ORDER BY drafts.chapter_number ASC, drafts.version ASC
    `).all() as Record<string, unknown>[]

        return rowsToMeta(db, rows)
    }

    /** 获取草稿元数据 */
    static getMeta(id: number): DraftMeta | null {
        const db = getProjectDb()
        if (!db) return null

        const row = db.prepare(`
          ${DRAFT_META_SELECT}
          WHERE drafts.id = ?
        `).get(id) as Record<string, unknown> | undefined

        return row ? rowsToMeta(db, [row])[0] ?? null : null
    }

    /** 获取草稿完整数据（含正文） */
    static getFull(id: number): DraftFull | null {
        const meta = DraftRepository.getMeta(id)
        if (!meta) return null

        const body = ContentRepository.getBody(meta.contentId)
        return { ...meta, content: body ?? '' }
    }

    /** 获取章节最新版本的草稿 */
    static getLatestByChapter(chapterNumber: number): DraftMeta | null {
        const db = getProjectDb()
        if (!db) return null

        const row = db.prepare(`
      ${DRAFT_META_SELECT}
      WHERE drafts.chapter_number = ?
      ORDER BY drafts.version DESC LIMIT 1
    `).get(chapterNumber) as Record<string, unknown> | undefined

        return row ? rowsToMeta(db, [row])[0] ?? null : null
    }

    /** 获取章节已定稿的草稿 */
    static getFinalizedByChapter(chapterNumber: number): DraftMeta | null {
        const db = getProjectDb()
        if (!db) return null

        const row = db.prepare(`
      ${DRAFT_META_SELECT}
      WHERE drafts.chapter_number = ? AND drafts.status = 'finalized'
      ORDER BY drafts.version DESC LIMIT 1
    `).get(chapterNumber) as Record<string, unknown> | undefined

        return row ? rowsToMeta(db, [row])[0] ?? null : null
    }

    /** 获取下一个可用版本号 */
    static getNextVersion(chapterNumber: number): number {
        const db = getProjectDb()
        if (!db) return 1

        const row = db.prepare(`
      SELECT MAX(version) as maxVer FROM drafts WHERE chapter_number = ?
    `).get(chapterNumber) as { maxVer: number | null }

        return (row.maxVer ?? 0) + 1
    }

    /** 获取最大的已定稿章节号，如果没有则返回 0 */
    static getMaxFinalizedChapter(): number {
        const db = getProjectDb()
        if (!db) return 0
        const row = db.prepare(`
            SELECT MAX(chapter_number) as maxChapter
            FROM drafts
            WHERE status = 'finalized'
        `).get() as { maxChapter: number | null }
        return row?.maxChapter ?? 0
    }

    /** 更新草稿状态 */
    static updateStatus(id: number, status: string, wordCount?: number): void {
        const db = getProjectDb()
        if (!db) return
        const meta = DraftRepository.getMeta(id)
        if (!meta) return
        if (meta.status === 'finalized' && status !== 'finalized') {
            throw new Error('已定稿正文为不可变事实；如需再编辑，请创建新草稿或处理定稿冲突')
        }
        if (meta.status !== 'finalized' && status === 'finalized') {
            throw new Error('定稿必须通过原子定稿提交，不能单独更新草稿状态')
        }
        if (meta.status === 'archived' && status !== 'archived') {
            throw Object.assign(
                new Error('这一稿已归档留档，不能再改状态；请在新版本草稿上继续'),
                { code: 'DRAFT_ARCHIVED_IMMUTABLE' as const },
            )
        }

        if (wordCount !== undefined) {
            db.prepare(`
        UPDATE drafts SET status = ?, word_count = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(status, wordCount, id)
        } else {
            db.prepare(`
        UPDATE drafts SET status = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(status, id)
        }
    }

    /** 更新草稿正文（同时更新 contents 表） */
    static updateContent(id: number, content: string, wordCount: number): void {
        const meta = DraftRepository.getMeta(id)
        if (!meta) return
        if (meta.status === 'finalized') {
            throw new Error('已定稿正文为不可变事实；如需再编辑，请创建新草稿或处理定稿冲突')
        }
        // 卡 151fcb00 §3.2：定稿过的正文只读留档。归档行的正文是历史的锚点，
        // 下游血缘记着它的哈希；改它 = 在背后把下游的依据换掉。
        if (meta.status === 'archived') {
            throw Object.assign(
                new Error('这一稿已归档留档，正文不可再改；请在新版本草稿上编辑'),
                { code: 'DRAFT_ARCHIVED_IMMUTABLE' as const },
            )
        }

        ContentRepository.updateBody(meta.contentId, content)

        const db = getProjectDb()
        if (!db) return

        db.prepare(`
      UPDATE drafts SET word_count = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(wordCount, id)
    }

    /** 删除草稿（级联删除 revisions/reviews，但 contents 需手动清理） */
    static delete(id: number): void {
        const db = getProjectDb()
        if (!db) return

        db.transaction(() => {
            // 状态必须与 DELETE 位于同一权威事务；菜单打开时的 renderer 状态
            // 不能授权删除在确认期间已经定稿的事实。
            const target = db.prepare(`
              SELECT status, content_id FROM drafts WHERE id = ?
            `).get(id) as { status: string; content_id: number } | undefined
            if (!target) return
            if (target.status === 'finalized') {
                throw Object.assign(
                    new Error('草稿已定稿，请通过定稿删除入口清理正文及派生投影'),
                    { code: 'FINALIZED_DRAFT_DELETE_REQUIRED' as const },
                )
            }

            db.prepare('DELETE FROM drafts WHERE id = ?').run(id)

            // 【DB 迁移备注】：如果 contents.id 仍被 revision 或 review 引用，
            // SQLite 外键约束会阻止删除；此处保留原有孤立内容兼容策略。
            try { ContentRepository.delete(target.content_id) } catch { /* 被外键保护 */ }
        })()
    }

    /** 清空所有生成正文与派生产物，不删除角色卡或项目配置 */
    static clearAll(): void {
        const db = getProjectDb()
        if (!db) throw new Error('[DraftRepository] 数据库未连接')

        const tx = db.transaction(() => {
            db.prepare('DELETE FROM finalized_draft_import_operations').run()
            db.prepare('DELETE FROM post_process_steps').run()
            db.prepare('DELETE FROM post_process_runs').run()
            db.prepare('DELETE FROM reviews').run()
            db.prepare('DELETE FROM revisions').run()
            db.prepare('DELETE FROM drafts').run()
            db.prepare('DELETE FROM contents').run()
            db.prepare('DELETE FROM summary_snapshots').run()
        })

        tx()
    }
}
