/**
 * AI 味扫描日志落盘（CARD-1205 第三层闸门，主进程侧）。
 *
 * 写法照 `llm-probe.ts`：`mkdirSync(recursive)` ＋ `appendFileSync`，**全部 try/catch 吞掉**，
 * 只回执不抛错 —— 扫描日志是旁路，任何失败都不许改生成结果或 IPC 返回值。
 *
 * ## 落点（裁定 R1，双分支）
 *
 * - 有仓库目录：`<repo>/.runtime/ai-slop/`
 * - 打包环境（无仓库目录）：`<getGlobalDataRoot()>/ai-slop/`
 *
 * 为什么不一律写全局数据根：日志里的 `sentence` 是**正文切片**，AGENTS §1 把语料样本 / 切片
 * 锁死在 `.runtime/` 下，一律写全局根会破这条线。打包后确实没有仓库目录（ASAR 内无 `.runtime`），
 * 故保留数据根作为退化分支。两处都不入 git。
 *
 * ## 两个文件
 *
 * - `scan-YYYYMMDD.jsonl`：逐章日志，只写 `low` ＋ 达标的 `mid`。
 * - `high-YYYYMM.jsonl`：`high` 按月分片，只给周报聚合；**不混进逐章日志**（否则靠字段过滤
 *   等于逐章视图里仍然有 high，违反设计稿原意）。
 * - `summary-YYYYMM.jsonl`：**每章一行**（SLOP-SUMMARY 补卡），按 `ts` 所属年月分片。命中 0 也写，
 *   否则磁盘上「跑过且 0 命中」与「闸门没跑」长得一样（实机 1206 第 1 章的观测缺口）。
 *
 * 周报脚本本卡不写，本卡只负责写。
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type {
  RecordSlopScanReceipt,
  RecordSlopScanRequest,
  RecordSlopSummaryReceipt,
  RecordSlopSummaryRequest,
} from '../../src/shared/ai-slop-scan'
import { getGlobalDataRoot } from './app-data-locator'

export type { RecordSlopSummaryReceipt, RecordSlopSummaryRequest }

/** 仓库根标记：`package.json` 里必须出现这个包名，避免把任意祖先目录当仓库。 */
const REPO_PACKAGE_NAME = 'ai-novel-writer'
const REPO_RUNTIME_DIRECTORY = '.runtime'
const AI_SLOP_DIRECTORY = 'ai-slop'

export interface AiSlopLogProbe {
  /** 起点目录，默认 `process.cwd()`。 */
  cwd?: string
  /** 读文本；默认 `readFileSync(path, 'utf8')`。测试注入以模拟「有 / 无仓库根」。 */
  readFile?: (path: string) => string
  /** 全局数据根；默认 `getGlobalDataRoot()`。 */
  dataRoot?: () => string
}

/**
 * 单一解析函数：仓库内写 `.runtime/ai-slop/`，否则退回全局数据根。
 *
 * 两条分支都必须有单测（裁定 R6-3）：只判其中一种视为不完整。
 */
export function resolveAiSlopLogDirectory(probe: AiSlopLogProbe = {}): string {
  const repoRoot = findRepoRoot(probe)
  if (repoRoot) return join(repoRoot, REPO_RUNTIME_DIRECTORY, AI_SLOP_DIRECTORY)
  return join((probe.dataRoot ?? getGlobalDataRoot)(), AI_SLOP_DIRECTORY)
}

/** 自起点向上找带本仓库包名的 `package.json`；找不到返回 `null`（= 打包环境）。 */
export function findRepoRoot(probe: AiSlopLogProbe = {}): string | null {
  const readFile = probe.readFile ?? ((path: string) => readFileSync(path, 'utf8'))
  let directory = probe.cwd ?? process.cwd()
  for (;;) {
    try {
      const manifest = JSON.parse(readFile(join(directory, 'package.json'))) as { name?: unknown }
      if (manifest?.name === REPO_PACKAGE_NAME) return directory
    } catch {
      // 该层没有 package.json 或不是本仓库：继续向上。
    }
    const parent = dirname(directory)
    if (parent === directory) return null
    directory = parent
  }
}

export interface AiSlopScanLogDeps {
  /** 落点目录；默认 `resolveAiSlopLogDirectory()`。 */
  directory?: string
  now?: () => Date
  ensureDir?: (directory: string) => void
  append?: (file: string, text: string) => void
}

/** `YYYYMMDD` / `YYYYMM`：统一用 ts 的 UTC 口径，避免时区漂移。 */
function dayStamp(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/gu, '')
}

function monthStamp(date: Date): string {
  return date.toISOString().slice(0, 7).replace(/-/gu, '')
}

/** 摘要分片键：按 `ts` 的年月；`ts` 解析不出时退回 `now`（旁路不许因脏时间戳丢行）。 */
function summaryMonthStamp(ts: string, now: Date): string {
  const parsed = typeof ts === 'string' ? new Date(ts) : new Date(Number.NaN)
  return monthStamp(Number.isNaN(parsed.getTime()) ? now : parsed)
}

function jsonLines(records: readonly unknown[]): string {
  return records.map(record => `${JSON.stringify(record)}\n`).join('')
}

/**
 * 落盘一条扫描结果。**失败一律吞掉**：返回 `{success:false, written:0, writtenHigh:0}`，不抛。
 *
 * 调用方（渲染侧）只在落库成功后调一次，`draftId` / `draftVersion` 已就位，一次写清不回填。
 */
export function recordAiSlopScan(
  request: RecordSlopScanRequest,
  deps: AiSlopScanLogDeps = {},
): RecordSlopScanReceipt {
  const entries = Array.isArray(request?.entries) ? request.entries : []
  const high = Array.isArray(request?.high) ? request.high : []
  if (entries.length === 0 && high.length === 0) return { success: true, written: 0, writtenHigh: 0 }
  try {
    const directory = deps.directory ?? resolveAiSlopLogDirectory()
    const now = (deps.now ?? (() => new Date()))()
    const ensureDir = deps.ensureDir ?? ((target: string) => { mkdirSync(target, { recursive: true }) })
    const append = deps.append ?? ((file: string, text: string) => { appendFileSync(file, text, 'utf8') })
    ensureDir(directory)
    if (entries.length > 0) append(join(directory, `scan-${dayStamp(now)}.jsonl`), jsonLines(entries))
    if (high.length > 0) append(join(directory, `high-${monthStamp(now)}.jsonl`), jsonLines(high))
    return { success: true, written: entries.length, writtenHigh: high.length }
  } catch {
    return { success: false, written: 0, writtenHigh: 0 }
  }
}

/**
 * 落盘一条整章摘要（`summary-YYYYMM.jsonl` 的一行）。**失败一律吞掉**：返回
 * `{success:false, written:0}`，不抛。
 *
 * 与 `recordAiSlopScan` 的分工：那个只装命中（0 命中根本不发请求），这个**每章一行、0 命中照写**
 * —— 没有这一行，磁盘上「跑过且 0 命中」与「闸门没跑」长得一样。
 * 落点与它同目录（同一个 `resolveAiSlopLogDirectory`），文件名按 `ts` 年月分片，只追加不覆盖。
 * 请求 / 回执的类型在 `src/shared/ai-slop-scan.ts`（通道契约也要引它），本模块原样再导出。
 */
export function recordAiSlopSummary(
  request: RecordSlopSummaryRequest,
  deps: AiSlopScanLogDeps = {},
): RecordSlopSummaryReceipt {
  if (!request) return { success: true, written: 0 }
  try {
    const directory = deps.directory ?? resolveAiSlopLogDirectory()
    const now = (deps.now ?? (() => new Date()))()
    const ensureDir = deps.ensureDir ?? ((target: string) => { mkdirSync(target, { recursive: true }) })
    const append = deps.append ?? ((file: string, text: string) => { appendFileSync(file, text, 'utf8') })
    ensureDir(directory)
    append(join(directory, `summary-${summaryMonthStamp(request.ts, now)}.jsonl`), `${JSON.stringify(request)}\n`)
    return { success: true, written: 1 }
  } catch {
    return { success: false, written: 0 }
  }
}
