/**
 * S1 句法体检器件的规则表（十类 A–J）。
 *
 * 三条口径（与 `.batch/night/reports/s1-syntax-check-design-20261127.md` §1 一致）：
 *  - 单位 = 汉字/词/可见码位（口径同 `src/shared/draft-units.ts:62-72` 的 countDraftUnits）；
 *  - 断句 = 复刻 `src/shared/prose-shape.ts:115` 的 SENTENCE_PATTERN（`.mjs` 无法 import `.ts`，
 *    这是本仓唯一允许的第二份，改动必须两边同步）；
 *  - 对白 = 句中含任一引号（`「『“"”`）。语料里出现过反写闭引号，故 `”` 一并算对白标记。
 *
 * 只检不生成：这里没有任何模型调用，也没有任何批语原句。
 */

export const RULESET_VERSION = '1.0.0'

/**
 * 读数口径常数：**口径常数，不是判据；判据由主人给，本卡不设。**
 * 这里只固定「怎么数」（多少单位算短分句、几项算并列链、链内分句长度区间），
 * 不做任何「命中数超过多少即判为问题」的比较——那属于卡面之外的裁定面。
 * `scripts/lib/syntax/cross-chapter.mjs` 里有同名常量，只放跨章骨架那几项。
 */
export const READINGS_CONSTANTS = Object.freeze({
  /** A4：单位数 ≤ 此值的分句计入短分句读数。 */
  shortClauseUnits: 3,
  /** B3：一句内顿号并列项最少条数。 */
  b3MinItems: 3,
  /** B3：并列项每项单位数上限。 */
  b3MaxUnitsPerItem: 4,
  /** B4：同构短分句链最少长度。 */
  b4MinChain: 3,
  /** B4：链内分句单位数下限。 */
  b4MinUnits: 2,
  /** B4：链内分句单位数上限。 */
  b4MaxUnits: 7,
})

/** 分句切分：以中文逗号/顿号/分号/冒号/问叹号/省略号与半角对应符切，标点随前一段保留。 */
export const CLAUSE_PATTERN = /[^，。！？…；：、,;:!?]+[，。！？…；：、,;:!?]*/gu

/** B3/B4 判形态时要排除的主次连接词（有它们就不是「摊平的清单」）。 */
const LIST_CONNECTORS = ['因为', '所以', '于是', '然后', '接着', '但', '却', '只是', '原来', '只', '才', '便', '倒']

/** 把一句切成分句；零单位残片丢弃，分句序号按存活顺序 1-based。 */
export function splitClauses(sentenceText) {
  const clauses = []
  const pattern = new RegExp(CLAUSE_PATTERN.source, 'gu')
  let match
  while ((match = pattern.exec(sentenceText.normalize('NFC'))) !== null) {
    const raw = match[0]
    const leading = raw.length - raw.trimStart().length
    const trimmed = raw.trim()
    const units = countUnits(trimmed)
    if (units === 0) continue
    clauses.push({
      no: clauses.length + 1,
      text: trimmed,
      units,
      colOffset: match.index + leading,
      narrative: !DIALOGUE_MARKER.test(trimmed),
    })
  }
  return clauses
}

/** 分句级读数：4 个计数 + 2 个占比（全部分句 / 叙述分句），分子是单位数 ≤ shortClauseUnits 的分句。 */
export function clauseReadings(sentences) {
  const clauses = sentences.flatMap(sentence => splitClauses(sentence.text))
  const narrative = clauses.filter(clause => clause.narrative)
  const short = clauses.filter(clause => clause.units <= READINGS_CONSTANTS.shortClauseUnits)
  const narrativeShort = narrative.filter(clause => clause.units <= READINGS_CONSTANTS.shortClauseUnits)
  const ratio = (numerator, denominator) => (denominator === 0 ? 0 : Math.round((numerator / denominator) * 1000) / 1000)
  return {
    clauseCount: clauses.length,
    narrativeClauseCount: narrative.length,
    shortClauseCount: short.length,
    narrativeShortClauseCount: narrativeShort.length,
    shortClauseRatio: ratio(short.length, clauses.length),
    narrativeShortClauseRatio: ratio(narrativeShort.length, narrative.length),
  }
}

/** 同 `src/shared/prose-shape.ts:115`。 */
export const SENTENCE_PATTERN = /[^。！？…；!?;]+[。！？…；!?;]*/gu

const HAN_PATTERN = /\p{Script=Han}/gu
const WORD_PATTERN = /\p{L}[\p{L}\p{M}]*(?:['’]\p{L}[\p{L}\p{M}]*)*/gu
const WHITESPACE_OR_PUNCTUATION_OR_SYMBOL = /[\s\p{P}\p{S}]/gu
const DIALOGUE_MARKER = /[「『“"”]/
const HAN_ONLY_RUN = /\p{Script=Han}+/gu

/** 同 `countDraftUnits`：汉字、Unicode 词、其余可见码位各计一；空白/标点/符号不计。 */
export function countUnits(text) {
  const normalized = text.normalize('NFC')
  const han = normalized.match(HAN_PATTERN)?.length ?? 0
  const withoutHan = normalized.replace(HAN_PATTERN, ' ')
  const words = withoutHan.match(WORD_PATTERN)?.length ?? 0
  const others = [...withoutHan
    .replace(WORD_PATTERN, '')
    .replace(WHITESPACE_OR_PUNCTUATION_OR_SYMBOL, '')]
    .length
  return han + words + others
}

/**
 * 把正文切成句，带行号、列号与绝对偏移（偏移用于回看前 300 字）。
 * 返回 { sentences, units }，units = 全文可见单位数。
 */
export function analyzeSentences(text) {
  const sentences = []
  const lines = text.split(/\r?\n/)
  let lineOffset = 0
  for (const [index, line] of lines.entries()) {
    const pattern = new RegExp(SENTENCE_PATTERN.source, 'gu')
    let match
    while ((match = pattern.exec(line)) !== null) {
      const raw = match[0]
      const leading = raw.length - raw.trimStart().length
      const trimmed = raw.trim()
      if (trimmed === '') continue
      // 断句正则会把收尾的闭引号单独切出来（"…”），零单位残片不算句，否则 B2 会重复计数。
      const units = countUnits(trimmed)
      if (units === 0) continue
      sentences.push({
        text: trimmed,
        lineNo: index + 1,
        col: match.index + leading + 1,
        start: lineOffset + match.index + leading,
        end: lineOffset + match.index + leading + trimmed.length,
        units,
        narrative: !DIALOGUE_MARKER.test(trimmed),
      })
    }
    lineOffset += line.length + 1
  }
  return { sentences, units: countUnits(text) }
}

function excerpt(text) {
  return countUnits(text) <= 80 ? text : `${text.slice(0, 160)}…`
}

function hit(ctx, sentenceIndex, category, confidence, hint, requires = null) {
  const sentence = ctx.sentences[sentenceIndex]
  return {
    category,
    confidence,
    sentenceIndex,
    line_no: sentence.lineNo,
    col: sentence.col,
    sentence: excerpt(sentence.text),
    hint,
    requires,
  }
}

function sentenceIndexAt(ctx, offset) {
  return ctx.sentences.findIndex(item => item.start <= offset && offset < item.end)
}

/** A2 的句末悬空功能词（设计件 §1 A 的清单原样）。 */
const A2_DANGLING_WORDS = [
  '跟着', '把', '被', '让', '给', '从', '向', '往', '跟', '和', '与', '在', '就', '也',
  '还', '却', '才', '都', '又', '为', '对', '朝', '沿', '顺', '等', '要是', '既然',
]

/** B1/B2 的状语/补语外壳标记。 */
const B_SHELL_MARKERS = ['了', '着', '过', '在', '往', '向', '里', '上', '下', '得', '地', '，']

/** F 的称谓排除表（v1 十四条：自称类四条 + 实测误报十条，来源见说明件 §F）。 */
const F_EXCLUSIONS = [
  '老身', '老朽', '老夫', '老子',
  '老眼', '老规矩', '老账', '老派', '老教主', '老齐', '老就', '老写', '老教', '老鼠',
]

/** 常见姓（只用于「老+姓」「姓+称谓」两项称谓形态，不是分词器）。 */
const SURNAMES = new Set([
  ...'赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳唐薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧',
])

/**
 * F 的引入动作词。设计件的 300 字窗口里若塞进裸「是」，几乎恒真、F 永不命中，
 * 故只留结构性引入词（含「便是/正是」，不含单字「是」）。
 */
const F_INTRO_MARKERS = ['叫', '走进', '跟着', '身后', '旁边', '身边', '来了', '便是', '正是', '喊', '见过']

/** C1 复现片段的起始字排除表（虚词/代词开头的不算候选）。 */
const C1_STOP_CHARS = new Set([
  ...'的了着过是在有和与或而而且便才只把被给让从向对往于他她它我你您这那其之一个们不也都就又还',
  '，', '。',
])

/** D1 的比喻标记与落点收尾词。 */
const D_METAPHOR_MARKERS = ['像', '如', '似', '仿佛', '宛如', '犹如']
const D_LANDING_WORDS = ['一样', '似的', '般', '那样']

/** A1：极短句（≤4）紧跟长句（≥15）。 */
export function a1(ctx) {
  const hits = []
  for (let index = 1; index < ctx.sentences.length; index += 1) {
    const sentence = ctx.sentences[index]
    if (sentence.units <= 4 && ctx.sentences[index - 1].units >= 15) {
      hits.push(hit(ctx, index, 'A', 0.4, `A1:units=${sentence.units} prev=${ctx.sentences[index - 1].units}`))
    }
  }
  return hits
}

/** A2：句体（去尾部标点）以悬空功能词结尾。 */
export function a2(ctx) {
  const hits = []
  ctx.sentences.forEach((sentence, index) => {
    const body = sentence.text.replace(/[。！？…；!?;\s]+$/u, '')
    if (A2_DANGLING_WORDS.some(word => body.endsWith(word))) {
      hits.push(hit(ctx, index, 'A', 0.5, `A2:ends=${body.slice(-3)}`))
    }
  })
  return hits
}

/** A3：叙述句 ≤2 字。 */
export function a3(ctx) {
  const hits = []
  ctx.sentences.forEach((sentence, index) => {
    if (sentence.narrative && sentence.units <= 2) {
      hits.push(hit(ctx, index, 'A', 0.3, `A3:units=${sentence.units}`))
    }
  })
  return hits
}

/**
 * A4（读数，tier=report）：逐个 ≤3 单位的分句出位置。
 * 默认**含对白**（主人批语命中的正是引号内那一句）；位置四项＝章号/句序号/行号/字数。
 * 只出数，不判好坏，也不产 violation。
 */
export function a4(ctx) {
  const hits = []
  ctx.sentences.forEach((sentence, index) => {
    for (const clause of splitClauses(sentence.text)) {
      if (clause.units > READINGS_CONSTANTS.shortClauseUnits) continue
      const base = hit(ctx, index, 'A', 0.3, `A4:units=${clause.units} clause=${clause.no}`)
      hits.push({
        ...base,
        col: sentence.col + clause.colOffset,
        ruleId: 'A4',
        clause_no: clause.no,
        narrative: clause.narrative,
        readingOnly: true,
      })
    }
  })
  return hits
}

/** B1：叙述句 2–6 字且无状语外壳。 */
export function b1(ctx) {
  const hits = []
  ctx.sentences.forEach((sentence, index) => {
    if (!sentence.narrative) return
    if (sentence.units < 2 || sentence.units > 6) return
    if (B_SHELL_MARKERS.some(marker => sentence.text.includes(marker))) return
    hits.push(hit(ctx, index, 'B', 0.3, `B1:units=${sentence.units}`))
  })
  return hits
}

/** B2：对白句 ≤5 字且无状语外壳。 */
export function b2(ctx) {
  const hits = []
  ctx.sentences.forEach((sentence, index) => {
    if (sentence.narrative) return
    if (sentence.units > 5) return
    if (B_SHELL_MARKERS.some(marker => sentence.text.includes(marker))) return
    hits.push(hit(ctx, index, 'B', 0.35, `B2:units=${sentence.units}`))
  })
  return hits
}

/**
 * B3（读数，tier=report）：一句内 ≥3 个顿号并列项、每项 ≤4 单位，且整句无主次连接词。
 * 只给位置（句序号/行号/项数），不判好坏。
 */
export function b3(ctx) {
  const hits = []
  ctx.sentences.forEach((sentence, index) => {
    if (LIST_CONNECTORS.some(marker => sentence.text.includes(marker))) return
    const items = sentence.text
      .split('、')
      .map(item => item.trim())
      .filter(item => countUnits(item) > 0)
    if (items.length < READINGS_CONSTANTS.b3MinItems) return
    if (!items.every(item => countUnits(item) <= READINGS_CONSTANTS.b3MaxUnitsPerItem)) return
    hits.push({
      ...hit(ctx, index, 'B', 0.3, `B3:items=${items.length}`),
      ruleId: 'B3',
      item_count: items.length,
      readingOnly: true,
    })
  })
  return hits
}

/** 取分句首个可见字（跳过空白/标点/符号），用于「同构链首字相同」的比较。 */
function firstVisibleChar(text) {
  for (const char of text.normalize('NFC')) {
    if (!/[\s\p{P}\p{S}]/u.test(char)) return char
  }
  return ''
}

function isB4Unit(clause) {
  if (clause.units < READINGS_CONSTANTS.b4MinUnits || clause.units > READINGS_CONSTANTS.b4MaxUnits) return false
  if (!firstVisibleChar(clause.text)) return false
  return !LIST_CONNECTORS.some(marker => clause.text.includes(marker))
}

/**
 * B4（读数，tier=report）：连续 ≥3 个分句同首字、每个 2–7 单位、链内无连接词。
 * 命中后跳过整条链，避免同一条链反复报；只给首分句位置与链长。
 */
export function b4(ctx) {
  const clauses = []
  ctx.sentences.forEach((sentence, sentenceIndex) => {
    for (const clause of splitClauses(sentence.text)) {
      clauses.push({ clause, sentenceIndex, line_no: sentence.lineNo, col: sentence.col })
    }
  })
  const hits = []
  let index = 0
  while (index < clauses.length) {
    const head = clauses[index]
    let length = isB4Unit(head.clause) ? 1 : 0
    if (length === 1) {
      const key = firstVisibleChar(head.clause.text)
      while (index + length < clauses.length
        && isB4Unit(clauses[index + length].clause)
        && firstVisibleChar(clauses[index + length].clause.text) === key) {
        length += 1
      }
    }
    if (length >= READINGS_CONSTANTS.b4MinChain) {
      hits.push({
        ...hit(ctx, head.sentenceIndex, 'B', 0.3, `B4:chain=${length}`),
        col: head.col + head.clause.colOffset,
        ruleId: 'B4',
        clause_no: head.clause.no,
        chain_length: length,
        readingOnly: true,
      })
      index += length
    } else {
      index += 1
    }
  }
  return hits
}

/** C1：章内 2–4 字中文片段出现 ≥3 次，取次数最高 4 个。 */
export function c1(ctx) {
  const counts = new Map()
  const runs = ctx.text.normalize('NFC').match(new RegExp(HAN_ONLY_RUN.source, 'gu')) ?? []
  for (const run of runs) {
    for (let length = 2; length <= 4; length += 1) {
      for (let index = 0; index + length <= run.length; index += 1) {
        const gram = run.slice(index, index + length)
        if (C1_STOP_CHARS.has(gram[0])) continue
        counts.set(gram, (counts.get(gram) ?? 0) + 1)
      }
    }
  }
  const candidates = [...counts]
    .filter(([, count]) => count >= 3)
    .sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))
    .slice(0, 4)
  const hits = []
  for (const [gram, count] of candidates) {
    const index = sentenceIndexAt(ctx, ctx.text.indexOf(gram))
    if (index < 0) continue
    hits.push(hit(ctx, index, 'C', 0.3, `C1:gram=${gram} count=${count}`))
  }
  return hits
}

/** D1：含比喻标记、≤14 字、无落点收尾。 */
export function d1(ctx) {
  const hits = []
  ctx.sentences.forEach((sentence, index) => {
    if (!D_METAPHOR_MARKERS.some(marker => sentence.text.includes(marker))) return
    if (sentence.units > 14) return
    if (D_LANDING_WORDS.some(word => sentence.text.includes(word))) return
    hits.push(hit(ctx, index, 'D', 0.3, `D1:units=${sentence.units}`))
  })
  return hits
}

/** F1：称谓首现前 300 字内无同词复现、无引入动作词（章首 200 字内不报）。 */
export function f1(ctx) {
  const exclusions = new Set([...F_EXCLUSIONS, ...(ctx.exclusions ?? [])])
  const patterns = [/老(\p{Script=Han})/gu, /(\p{Script=Han})(?:执事|师兄|师侄|管事|掌柜)/gu]
  const firstOffsets = new Map()
  for (const source of patterns) {
    const regex = new RegExp(source.source, 'gu')
    let match
    while ((match = regex.exec(ctx.text)) !== null) {
      // 只有「姓」才可能是称谓：「老师」「老眼」「跟执事」这类靠首字过滤掉。
      if (!SURNAMES.has(match[1])) continue
      const word = match[0]
      if (exclusions.has(word)) continue
      const offset = match.index
      if (offset < 200 || firstOffsets.has(word)) continue
      const lookback = ctx.text.slice(Math.max(0, offset - 300), offset)
      if (F_INTRO_MARKERS.some(marker => lookback.includes(marker))) continue
      firstOffsets.set(word, offset)
    }
  }
  const hits = []
  for (const [word, offset] of firstOffsets) {
    const index = sentenceIndexAt(ctx, offset)
    if (index < 0) continue
    hits.push(hit(ctx, index, 'F', 0.5, `F1:term=${word}`))
  }
  return hits
}

/** G1：系统腔词表命中（默认零词表，由 --phrases 加载）。 */
export function g1(ctx) {
  const hits = []
  for (const phrase of ctx.phrases?.G ?? []) {
    ctx.sentences.forEach((sentence, index) => {
      if (sentence.text.includes(phrase)) {
        hits.push(hit(ctx, index, 'G', 0.3, `G1:phrase=${phrase}`, 'setting-domain'))
      }
    })
  }
  return hits
}

/** H1：套路词组逐条计数（默认零词表，由 --phrases 加载）。 */
export function h1(ctx) {
  const hits = []
  for (const phrase of ctx.phrases?.H ?? []) {
    ctx.sentences.forEach((sentence, index) => {
      const count = sentence.text.split(phrase).length - 1
      for (let occurrence = 0; occurrence < count; occurrence += 1) {
        hits.push(hit(ctx, index, 'H', 0.9, `H1:phrase=${phrase} count=${count}`))
      }
    })
  }
  return hits
}

/**
 * 十类规则表。`tier` 是**设计口径**；`--stats` 若实测不过误报闸门，运行时会降为 report。
 * `evidence` 一句话写依据（都指设计件实测表，不写「可能/大概」）。
 */
export const RULES = [
  { id: 'A1', category: 'A', tier: 'report', evidence: '极短句紧跟长句：句号落在不该断的地方（逐章区间重叠，只作清单）', impl: a1 },
  { id: 'A2', category: 'A', tier: 'report', evidence: '句末悬空功能词：句体停在连接词上，是「断在半句」的可检形态', impl: a2 },
  { id: 'A3', category: 'A', tier: 'report', evidence: '叙述句 ≤2 字：单字成句，与「断句切碎」同源（只出读数，不作判定）', impl: a3 },
  { id: 'B1', category: 'B', tier: 'report', evidence: '裸短叙述句 2–6 字且无状语外壳：主谓宾极简（逐章不判，仅语料级聚合可判）', impl: b1 },
  { id: 'B2', category: 'B', tier: 'report', evidence: '裸短对白 ≤5 字且无状语外壳：同上，对白子规则', impl: b2 },
  { id: 'C1', category: 'C', tier: 'report', evidence: '章内 2–4 字片段高频复现：清单式描写的旁证（实测比 1.00，零区分度）', impl: c1 },
  { id: 'D1', category: 'D', tier: 'report', evidence: '比喻标记出现但极短且无落点：残缺比喻的唯一可检形态', impl: d1 },
  { id: 'F1', category: 'F', tier: 'verdict', evidence: '称谓首现前 300 字无同词复现、无引入动作：凭空冒出（本卡语料名家 0 / 生成 5）', impl: f1 },
  { id: 'G1', category: 'G', tier: 'report', evidence: '系统腔词表命中：设定域无法自动判，必须人审（requires=setting-domain）', impl: g1 },
  { id: 'H1', category: 'H', tier: 'verdict', evidence: '套路词组按篇计数：主人点名的高置信提示（本卡语料 v2 词表名家 0 / 生成 17）', impl: h1 },
]

/**
 * 读数规则（本卡扩的三类）：一律 `tier: 'report'`，不参与判定集、不参与误报闸门，
 * 命中项带 `readingOnly: true`，在 `--stats` 里与判定项物理分段。
 * 单列成表而不是塞进 `RULES`，是因为 `RULES` 的长度被既有测试钉在 10（本卡禁改既有断言）；
 * 它们仍然是规则，只是「只出数」的规则。
 */
export const READING_RULES = [
  { id: 'A4', category: 'A', tier: 'report', evidence: '≤3 单位分句的位置清单：只出数不判好坏（占比不能跨稿当判据）', impl: a4 },
  { id: 'B3', category: 'B', tier: 'report', evidence: '顿号并列链：可核形态，只给位置（现有语料召回未证）', impl: b3 },
  { id: 'B4', category: 'B', tier: 'report', evidence: '同构短分句链：可核形态，只给位置（现有语料召回未证）', impl: b4 },
]

/** 纯规则抓不到的三类，只留 schema 占位，不建空规则。 */
export const UNSUPPORTED = [
  { category: 'E', reason: 'needs-spatial-model' },
  { category: 'I', reason: 'needs-event-graph' },
  { category: 'J', reason: 'needs-syntax' },
]

/** 跑全部规则（含只出数的读数规则）；`categories` 可限子集（如只跑判定项）。 */
export function runRules(ctx, categories = null) {
  const hits = []
  for (const rule of [...RULES, ...READING_RULES]) {
    if (categories && !categories.includes(rule.category)) continue
    hits.push(...rule.impl(ctx))
  }
  return hits
}

/** A 类读数（只报数，不产 violation）：叙述句均长 / P50 / ≤5 字占比。 */
export function narrativeReadings(sentences) {
  const units = sentences.filter(sentence => sentence.narrative).map(sentence => sentence.units)
  if (units.length === 0) return { mean: 0, p50: 0, shortRatio: 0, count: 0 }
  const sorted = [...units].sort((left, right) => left - right)
  const mean = units.reduce((sum, value) => sum + value, 0) / units.length
  const short = units.filter(value => value <= 5).length
  return {
    mean: Math.round(mean * 100) / 100,
    p50: sorted[Math.floor((sorted.length - 1) / 2)],
    shortRatio: Math.round((short / units.length) * 1000) / 1000,
    count: units.length,
  }
}

/** 文本归一化：NFC → 去全部空白与标点符号（含引号、破折号、省略号）。 */
export function normalizeForMatch(text) {
  return text.normalize('NFC').replace(WHITESPACE_OR_PUNCTUATION_OR_SYMBOL, '')
}
