import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findRepoRoot, recordAiSlopScan, resolveAiSlopLogDirectory } from '../ai-slop-scan-log'
import type { AiSlopLogEntry } from '../../../src/shared/ai-slop-scan'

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
