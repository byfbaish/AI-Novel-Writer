#!/usr/bin/env node
/**
 * watch-report.mjs —— DSH 侧「等报告文件落盘」的看护。
 *
 * 为什么需要它（2026-12-06 定）：
 *   外部执行方（豆包／WorkBuddy）跨 Harness，**它写 `@某人` 发不出去**，任何
 *   「交件后通知我」都是做不到的话；而 relay 目前 `agent-not-loaded` 全线不可投，
 *   信号件写了也送不到。于是叫醒责任回到 DSH 侧：派单时指定盯哪个报告文件，
 *   文件一出现就退出并打印读数，宿主把「后台任务结束」当作叫醒。
 *
 * 用法：
 *   node scripts/doubao/watch-report.mjs --path <报告绝对路径> [--interval 30] [--max 20] [--min-bytes 200]
 *   node scripts/doubao/watch-report.mjs --path <路径> --once      # 只查一次（自测／已存在时直接用）
 *
 * 退出码：
 *   0 = 文件已就绪（打印 path／bytes／lines／sha16）
 *   1 = 超时（--max 次内没出现或没长够）
 *   2 = 用法错误
 *
 * 判据（三选一即可视为「已写完」，取最保守的可用项）：
 *   ① 末字节是换行或 `<!-- DONE -->`（外部件惯例）；
 *   ② 连续两次读到的 size+mtimeMs 完全相同（默认要求，AND）；
 *   ③ 显式 `--once`（调用方自己已确认）。
 * 默认 ①② 同时满足才判就绪，避免「文件刚被创建、内容还没写完」被当成交件。
 */

import { createHash } from 'node:crypto'
import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs'

function parseArgs(argv) {
  const args = { interval: 30, max: 20, minBytes: 200, once: false }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    const next = () => {
      const value = argv[i + 1]
      if (value === undefined) throw new Error(`缺少参数值：${key}`)
      i += 1
      return value
    }
    if (key === '--path') args.path = next()
    else if (key === '--interval') args.interval = Number(next())
    else if (key === '--max') args.max = Number(next())
    else if (key === '--min-bytes') args.minBytes = Number(next())
    else if (key === '--once') args.once = true
    else if (key === '--help' || key === '-h') args.help = true
    else throw new Error(`未知参数：${key}`)
  }
  return args
}

function readTail(file, bytes = 64) {
  const fd = openSync(file, 'r')
  try {
    const size = statSync(file).size
    const length = Math.min(bytes, size)
    const buffer = Buffer.alloc(length)
    readSync(fd, buffer, 0, length, size - length)
    return buffer.toString('utf8')
  } finally {
    closeSync(fd)
  }
}

function describe(file) {
  const buffer = readFileSync(file)
  const text = buffer.toString('utf8')
  const tail = readTail(file, 64)
  return {
    path: file,
    bytes: buffer.length,
    lines: text.split(/\r?\n/).length,
    sha16: createHash('sha256').update(buffer).digest('hex').slice(0, 16),
    tailEndsWithNewline: /\n$/.test(tail),
    tailHasDone: /<!--\s*DONE\s*-->/.test(tail),
  }
}

function ready(file, minBytes) {
  try {
    const stat = statSync(file)
    if (!stat.isFile() || stat.size < minBytes) return null
    const info = describe(file)
    const signature = `${stat.size}:${stat.mtimeMs}`
    return { info, signature, doneByMarker: info.tailHasDone }
  } catch {
    return null
  }
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(String(error.message))
    process.exit(2)
  }
  if (args.help || !args.path) {
    console.error('用法: node scripts/doubao/watch-report.mjs --path <报告绝对路径> [--interval 30] [--max 20] [--min-bytes 200] [--once]')
    process.exit(2)
  }

  const first = ready(args.path, args.minBytes)
  if (args.once) {
    if (!first) {
      console.error(`[watch-report] 未就绪（不存在或 < ${args.minBytes}B）：${args.path}`)
      process.exit(1)
    }
    console.log(JSON.stringify({ status: 'ready', ...first.info }, null, 2))
    return
  }

  let previous = null
  for (let attempt = 1; attempt <= args.max; attempt += 1) {
    const current = ready(args.path, args.minBytes)
    if (current) {
      // ① 末字节写完 & ② 两次读数一致；`<!-- DONE -->` 命中的件放宽 ②（外部会在末尾补标记后立刻停手）
      const stable = previous !== null && previous.signature === current.signature
      const tailSettled = current.info.tailEndsWithNewline || current.info.tailHasDone
      if (current.doneByMarker || (stable && tailSettled)) {
        console.log(JSON.stringify({ status: 'ready', attempt, ...current.info }, null, 2))
        return
      }
      previous = current
    }
    if (attempt < args.max) await sleep(args.interval * 1000)
  }

  console.error(`[watch-report] 超时：${args.max} 次 × ${args.interval}s 内未就绪：${args.path}`)
  process.exit(1)
}

main().catch(error => {
  console.error(`[watch-report] 失败：${error?.stack ?? error}`)
  process.exit(1)
})
