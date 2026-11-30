/**
 * F 跨章桥段重复（跨章模块，确定性、零模型、零外部数据）。
 *
 * 为什么单独一份：`runRules` 逐章跑、`buildDocument` 按 input 收集，两者都没有跨章视野；
 * 把跨章状态塞进 `runRules` 会污染「同输入两次 `--json` 逐字节相同」的确定性。
 *
 * 口径：只给位置（章A:行 ↔ 章B:行），不判好坏。
 * 同一人物跨章重复的习惯动作与真「桥段复制」由规则分不开，所以分级只影响人看的顺序。
 */

import { normalizeForMatch, splitClauses } from './rules.mjs'

/**
 * 跨章读数口径常数：**口径常数，不是判据；判据由主人给，本卡不设。**
 * 只固定「骨架取多长算对得上」与「一次最多列多少对给人看」。
 */
export const READINGS_CONSTANTS = Object.freeze({
  /** 候选分句的最少汉字数。 */
  minClauseHanUnits: 5,
  /** 骨架（最长公共连续子串）最短长度，低于此不配。 */
  minCommonLength: 5,
  /** 骨架 ≥ 此长度记「复制级」，否则记「改写级」。 */
  strongCommonLength: 8,
  /** 一次最多列出的配对数（超出部分只报总数与 truncated）。 */
  maxPairs: 20,
})

/** 动作动词字表（含「带物件位移/加工」的字；不收走看说站坐这类通用词）。 */
const ACTION_CHARS = '拿端拎提推拉拽拔搬抬扛翻倒盛递捧抱背架插扯撕按拍敲挖剁磨扫擦洗晾捆缠系解'

/** 骨架里出现即不计入「非停用汉字」的虚词/代词。 */
const STOP_HAN = '的了着过他她它去来在把被就都也还又很和与同我你'

const HAN_RUN = /\p{Script=Han}/gu

function countHan(text) {
  return text.match(HAN_RUN)?.length ?? 0
}

function actionCharsOf(text) {
  const found = new Set()
  for (const char of text) {
    if (ACTION_CHARS.includes(char)) found.add(char)
  }
  return [...found]
}

function nonStopHanCount(text) {
  let count = 0
  for (const char of text) {
    if (/\p{Script=Han}/u.test(char) && !STOP_HAN.includes(char)) count += 1
  }
  return count
}

function hasActionChar(text) {
  for (const char of text) {
    if (ACTION_CHARS.includes(char)) return true
  }
  return false
}

/** 最长公共连续子串：返回 { length, text }；同长取 a 中靠前者（确定性）。 */
function longestCommonSubstring(a, b) {
  if (a.length === 0 || b.length === 0) return { length: 0, text: '' }
  let previous = new Array(b.length + 1).fill(0)
  let best = 0
  let bestEnd = 0
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array(b.length + 1).fill(0)
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = previous[j - 1] + 1
        if (current[j] > best) {
          best = current[j]
          bestEnd = i
        }
      }
    }
    previous = current
  }
  return { length: best, text: a.slice(bestEnd - best, bestEnd) }
}

function collectCandidates(chapters) {
  const candidates = []
  for (const chapter of chapters) {
    chapter.sentences.forEach((sentence, sentenceIndex) => {
      for (const clause of splitClauses(sentence.text)) {
        if (!clause.narrative) continue
        if (countHan(clause.text) < READINGS_CONSTANTS.minClauseHanUnits) continue
        if (!hasActionChar(clause.text)) continue
        candidates.push({
          chapterId: chapter.id,
          sentenceNo: sentenceIndex + 1,
          clauseNo: clause.no,
          lineNo: sentence.lineNo,
          col: sentence.col + clause.colOffset,
          normalized: normalizeForMatch(clause.text),
          actionChars: actionCharsOf(clause.text),
        })
      }
    })
  }
  return candidates
}

function compare(left, right) {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/**
 * @param {{ id: string, sentences: Array<{ text: string, lineNo: number, col: number }> }[]} chapters
 * @returns {{ pairs: object[], total: number, truncated: boolean, skipped: string|null }}
 */
export function findCrossChapterPairs(chapters) {
  if (!Array.isArray(chapters) || chapters.length < 2) {
    return { pairs: [], total: 0, truncated: false, skipped: 'single input' }
  }
  const candidates = collectCandidates(chapters)
  const byAction = new Map()
  candidates.forEach((candidate, index) => {
    for (const char of candidate.actionChars) {
      if (!byAction.has(char)) byAction.set(char, [])
      byAction.get(char).push(index)
    }
  })
  const visited = new Set()
  const found = []
  for (const bucket of byAction.values()) {
    for (let left = 0; left < bucket.length; left += 1) {
      for (let right = left + 1; right < bucket.length; right += 1) {
        const first = bucket[left]
        const second = bucket[right]
        const low = Math.min(first, second)
        const high = Math.max(first, second)
        const key = `${low}|${high}`
        if (visited.has(key)) continue
        visited.add(key)
        const a = candidates[low]
        const b = candidates[high]
        if (a.chapterId === b.chapterId) continue
        const common = longestCommonSubstring(a.normalized, b.normalized)
        if (common.length < READINGS_CONSTANTS.minCommonLength) continue
        if (!hasActionChar(common.text)) continue
        if (nonStopHanCount(common.text) < 2) continue
        found.push({
          a: { input_id: a.chapterId, line_no: a.lineNo, sentence_no: a.sentenceNo, clause_no: a.clauseNo },
          b: { input_id: b.chapterId, line_no: b.lineNo, sentence_no: b.sentenceNo, clause_no: b.clauseNo },
          l1: common.length,
          level: common.length >= READINGS_CONSTANTS.strongCommonLength ? 'strong' : 'weak',
          skeleton_len: common.length,
        })
      }
    }
  }
  found.sort((left, right) => right.l1 - left.l1
    || compare(left.a.input_id, right.a.input_id)
    || left.a.line_no - right.a.line_no
    || compare(left.b.input_id, right.b.input_id)
    || left.b.line_no - right.b.line_no)
  const total = found.length
  return {
    pairs: found.slice(0, READINGS_CONSTANTS.maxPairs),
    total,
    truncated: total > READINGS_CONSTANTS.maxPairs,
    skipped: null,
  }
}
