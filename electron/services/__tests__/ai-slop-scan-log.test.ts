import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  findRepoRoot,
  recordAiSlopScan,
  recordAiSlopSummary,
  resolveAiSlopLogDirectory,
} from '../ai-slop-scan-log'
import type { AiSlopLogEntry, RecordSlopSummaryRequest } from '../../../src/shared/ai-slop-scan'

const entry = (overrides: Partial<AiSlopLogEntry> = {}): AiSlopLogEntry => ({
  ts: '2026-12-05T00:00:00.000Z',
  runId: 'run-1',
  batchId: null,
  chapter: 1,
  draftId: 42,
  draftVersion: 3,
  source: 'write',
  group: 'B1',
  patternId: 'B1-21',
  patternIds: ['B1-21'],
  matched: '深吸一口气',
  offset: 2,
  paragraph: 1,
  sentence: '他深吸一口气。',
  risk: 'high',
  modelId: 'unknown',
  platform: null,
  ...overrides,
})

const cleanup: string[] = []
function tempDir(): string {
  const directory = mkdtempSync(join(tmpdir(), 'ai-slop-log-'))
  cleanup.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of cleanup.splice(0)) rmSync(directory, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('AI 味日志落点（裁定 R1 双分支）', () => {
  it('有仓库根 → 写 <repo>/.runtime/ai-slop/', () => {
    const repo = join('C:', 'synthetic', 'AI-writer')
    const directory = resolveAiSlopLogDirectory({
      cwd: join(repo, 'src', 'shared'),
      readFile: path => {
        if (path === join(repo, 'package.json')) return JSON.stringify({ name: 'ai-novel-writer' })
        throw new Error('ENOENT')
      },
      dataRoot: () => join('D:', 'data'),
    })
    expect(directory).toBe(join(repo, '.runtime', 'ai-slop'))
    expect(findRepoRoot({
      cwd: join(repo, 'src'),
      readFile: path => {
        if (path === join(repo, 'package.json')) return JSON.stringify({ name: 'ai-novel-writer' })
        throw new Error('ENOENT')
      },
    })).toBe(repo)
  })

  it('无仓库根（打包环境）→ 退回全局数据根', () => {
    const directory = resolveAiSlopLogDirectory({
      cwd: join('C:', 'Program Files', 'AI Writer', 'resources', 'app.asar'),
      readFile: () => { throw new Error('ENOENT') },
      dataRoot: () => join('D:', 'data', 'ai-novel-writer'),
    })
    expect(directory).toBe(join('D:', 'data', 'ai-novel-writer', 'ai-slop'))
    expect(findRepoRoot({ cwd: join('C:', 'nowhere'), readFile: () => { throw new Error('ENOENT') } })).toBe(null)
  })

  it('祖先里有 package.json 但不是本仓库时不认（避免把任意目录当仓库）', () => {
    const directory = resolveAiSlopLogDirectory({
      cwd: join('C:', 'other', 'nested'),
      readFile: () => JSON.stringify({ name: 'some-other-app' }),
      dataRoot: () => join('D:', 'data'),
    })
    expect(directory).toBe(join('D:', 'data', 'ai-slop'))
  })
})

describe('AI 味日志落盘（CARD-1205 §7 T13 / T14）', () => {
  it('T13 · 目录不存在时递归创建，scan 只写 low+mid、high 单独一个文件，每行可解析', () => {
    const root = tempDir()
    const directory = join(root, 'not', 'yet', 'created')
    const receipt = recordAiSlopScan({
      entries: [entry({ risk: 'low', patternId: 'B1-05', patternIds: ['B1-05'] }), entry({ risk: 'mid', patternId: 'B3-04' })],
      high: [entry()],
    }, { directory, now: () => new Date('2026-12-05T10:00:00.000Z') })

    expect(receipt).toEqual({ success: true, written: 2, writtenHigh: 1 })

    const scanLines = readFileSync(join(directory, 'scan-20261205.jsonl'), 'utf8').split('\n').filter(Boolean)
    expect(scanLines).toHaveLength(2)
    expect(scanLines.map(line => JSON.parse(line) as AiSlopLogEntry).map(item => item.patternId))
      .toEqual(['B1-05', 'B3-04'])

    const highLines = readFileSync(join(directory, 'high-202612.jsonl'), 'utf8').split('\n').filter(Boolean)
    expect(highLines).toHaveLength(1)
    expect((JSON.parse(highLines[0]!) as AiSlopLogEntry).patternId).toBe('B1-21')
  })

  it('T13 · 空请求不建目录、不写文件', () => {
    const directory = join(tempDir(), 'empty-run')
    const receipt = recordAiSlopScan({ entries: [], high: [] }, { directory })
    expect(receipt).toEqual({ success: true, written: 0, writtenHigh: 0 })
    expect(() => readFileSync(join(directory, 'scan-20261205.jsonl'), 'utf8')).toThrow()
  })

  it('T14 · 写盘失败被吞：返回 success:false 且不抛', () => {
    const append = () => { throw new Error('EACCES: readonly') }
    const receipt = recordAiSlopScan({ entries: [entry()], high: [] }, { directory: tempDir(), append })
    expect(receipt).toEqual({ success: false, written: 0, writtenHigh: 0 })
  })

  it('T14 · 建目录失败同样被吞', () => {
    const ensureDir = () => { throw new Error('EPERM: mkdir') }
    const receipt = recordAiSlopScan({ entries: [entry()], high: [entry()] }, { directory: tempDir(), ensureDir })
    expect(receipt).toEqual({ success: false, written: 0, writtenHigh: 0 })
  })
})

/** 摘要请求：缺省「本章 0 命中」——这正是本补卡要让它留下痕迹的情形。 */
const summary = (overrides: Partial<RecordSlopSummaryRequest> = {}): RecordSlopSummaryRequest => ({
  ts: '2026-12-05T10:00:00.000Z',
  chapter: 1,
  draftId: 42,
  draftVersion: 2,
  runId: 'run-1',
  batchId: null,
  wordCount: 2508,
  hitsTotal: 0,
  hitsHigh: 0,
  hitsMid: 0,
  suppressedMidFamilies: [],
  modelId: 'unknown',
  platform: null,
  ...overrides,
})

describe('每章摘要（SLOP-SUMMARY）', () => {
  it('S1 · 0 命中仍写一行：目录递归创建、文件名按 ts 年月、JSON 可解析且 hitsTotal=0', () => {
    const directory = join(tempDir(), 'not', 'yet', 'created')
    const receipt = recordAiSlopSummary(summary(), {
      directory,
      now: () => new Date('2026-12-31T23:00:00.000Z'),
    })
    expect(receipt).toEqual({ success: true, written: 1 })

    const lines = readFileSync(join(directory, 'summary-202612.jsonl'), 'utf8').split('\n').filter(Boolean)
    expect(lines).toHaveLength(1)
    console.log('SUMMARY_LINE_SAMPLE=' + lines[0])
    const row = JSON.parse(lines[0]!) as Record<string, unknown>
    // 判据原文：这一行必须自己说清「跑过且 0 命中」。
    expect(row).toEqual({ ...summary(), suppressedMidFamilies: [] })
    expect(row.hitsTotal).toBe(0)
  })

  it('S1 · 与逐条日志同一落点（默认目录取同一个 resolveAiSlopLogDirectory），只追加不覆盖', () => {
    const files: string[] = []
    const deps = { ensureDir: () => {}, append: (file: string) => { files.push(file) } }
    recordAiSlopSummary(summary(), { ...deps, now: () => new Date('2026-12-05T10:00:00.000Z') })
    recordAiSlopSummary(summary({ chapter: 2 }), { ...deps, now: () => new Date('2026-12-05T11:00:00.000Z') })
    expect(files).toHaveLength(2)
    expect(files.every(file => dirname(file) === resolveAiSlopLogDirectory())).toBe(true)
    expect(files.map(file => basename(file))).toEqual(['summary-202612.jsonl', 'summary-202612.jsonl'])
  })

  it('S1 · 追加写：同月连写两次是两行，第二行不覆盖第一行', () => {
    const root = tempDir()
    recordAiSlopSummary(summary(), { directory: root })
    recordAiSlopSummary(summary({ chapter: 2, hitsTotal: 8, hitsHigh: 2, hitsMid: 3 }), { directory: root })
    const rows = readFileSync(join(root, 'summary-202612.jsonl'), 'utf8').split('\n').filter(Boolean)
      .map(line => JSON.parse(line) as RecordSlopSummaryRequest)
    expect(rows.map(row => [row.chapter, row.hitsTotal])).toEqual([[1, 0], [2, 8]])
  })

  it('S2 · 写盘 / 建目录失败被吞：返回 success:false 且不抛', () => {
    expect(recordAiSlopSummary(summary(), {
      directory: tempDir(),
      append: () => { throw new Error('EACCES: readonly') },
    })).toEqual({ success: false, written: 0 })
    expect(recordAiSlopSummary(summary(), {
      directory: tempDir(),
      ensureDir: () => { throw new Error('EPERM: mkdir') },
    })).toEqual({ success: false, written: 0 })
  })
})
