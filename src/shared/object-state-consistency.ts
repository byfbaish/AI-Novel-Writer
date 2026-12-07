/**
 * 章内物件状态对账（卡 CH1-K1 · 后置检测）。
 *
 * 判的是同一件事：**同一物件在本章内被两次以上陈述，且两处之间没有任何能造成该变化的动作，
 * 而两处陈述互斥**。只出 finding，不做 IO、不落库、不设阈值 —— 与 `space-time-consistency.ts`
 * 同一范式（纯函数进、`ConsistencyFinding` 出），并入通道直接复用既有那条。
 *
 * 四类冲突（卡面限定，不扩）：
 * - `shape`   形状互斥：先「捋直」后「绕成箍」，中间没有取出重绕的动作；
 * - `space`   空间关系互斥：刚落进堆里又说「正压在…底下」；点着的烟「夹到耳朵上」；
 * - `measure` 计量口径互斥：前文写的是上釉的瓷碗，后文「按废铜称」；
 * - `trace`   去向互斥：抬手去摸烟盒（没摸出来），下一段却「把烟在鞋底按灭」。
 *
 * 三条边界写死：
 * 1. **不判「合理变化」** —— `MIDDLE_ACTION` 命中即放过。铜线捋直之后当然可以再绕成箍，
 *    问题只出在「没有中间动作」。这条护栏是反样本 `expect(...).toEqual([])` 的被测对象。
 * 2. **不做语义推断** —— 认的是「物件类别名 + 形态/位置/口径/去向的固定说法」，不判断
 *    这种写法在文学上成不成立；判不了就不报（fail-open），绝不按猜测定罪。
 * 3. **零数值阈值** —— 没有相似度、密度、配额；相邻关系一律按标点/段边界切，不按字数切。
 *
 * 规则为什么不是只对这五句成立（过拟合自证，卡 §2.5 R1）：每条规则的自变量是
 * 「器物类别 × 一类状态谓词 × 中间有无动作」，不是具体句子。同型的「把铁丝捋直→绕成圈」
 * 「瓷碟按废铁称」「点着后别到耳后」都落在同一条规则上；反样本证明护栏不是给这五句开的后门。
 */

import type { ConsistencyFinding } from './consistency-preflight'

/** 四类冲突，卡面限定，不新增第五类。 */
export type ObjectStateConflictType = 'shape' | 'space' | 'measure' | 'trace'

export interface ObjectStateConflictOptions {
  /** 章号，只用于 finding 的 `sourceChapter`；缺省 0（与既有规则同法）。 */
  chapterNumber?: number
  /** 既有豁免（按 `stableFactKey` 精确匹配；`revoked` 的不算）。 */
  exemptions?: readonly { stableFactKey: string; revoked?: boolean }[]
}

const TYPE_LABEL_ZH: Record<ObjectStateConflictType, string> = {
  shape: '形状互斥',
  space: '空间关系互斥',
  measure: '计量口径互斥',
  trace: '去向互斥',
}

const TYPE_LABEL_EN: Record<ObjectStateConflictType, string> = {
  shape: 'Shape conflict',
  space: 'Spatial conflict',
  measure: 'Measure conflict',
  trace: 'Whereabouts conflict',
}

/** 从句边界：句读、顿号、冒号都算。 */
const CLAUSE_BOUNDARY = /[。！？；，、：:,.!?;\n]/u

/**
 * 可作物件主体的**头部名词**（单字，取类不取具体）。
 *
 * 只用它把「破碗 / 白釉碗 / 民窑的破碗」归成同一件东西 —— 修饰前缀一律丢掉，
 * 键用类别名而不是全称，否则同一个碗会因修饰语不同而永远对不上账。
 */
const OBJECT_HEADS = '线绳管杆丝条棍带袋盒碗碟盘瓶壶盏杯板片块刀剪钳锤表纸布鞋秤烟锁链筐箩桶缸'

/**
 * 中间动作：命中即认为「两处之间发生了能改变该状态的动作」，规则放过（卡 §2.5 R2）。
 *
 * **按冲突类型分开列**，不做一张万能动词表：一段三四十段长的章里，任何一张大表都会
 * 被无关段落里的同形词误触发（实测：「对折的表」里的「折」会挡住碗的计量口径对账）。
 */
const MIDDLE_ACTION_BY_TYPE: Record<ObjectStateConflictType, RegExp> = {
  // 形态：真的把这件东西取出来改过形，才算中间动作。
  shape: /(抽出|掏出|拿出|取出|拣出|捡出|翻出|捞起|重新|另取|另拿|掰|折|剪|锯|锤|砸)/u,
  // 位置：挪动/翻动过它，才有资格说「底下」是后一次摆放的结果。
  space: /(拿起|拣出|捡起|抓起|翻过来|翻了个面|挪|搬|提出|取出|抽出|扶正|扶起)/u,
  // 口径：只有当场改口/重新过秤才算把计价改回来。
  measure: /(改口|重新称|换称|另算|按件|按废瓷)/u,
  // 去向：中间必须真的把烟取出来并点上。
  trace: /(抽出|掏出|拿出|取出|点上|点着|点燃|叼|吸了一口|含在嘴)/u,
}

/** 引文首尾的引号/标点不属于证据本身，去掉。 */
function cleanQuote(raw: string): string {
  return raw.replace(/^[“”"'‘’、，,：:\s]+/u, '').replace(/[“”"'‘’、，,\s]+$/u, '').trim()
}

/** 形状：把某物弄直。 */
const STRAIGHTEN = /(捋直|拉直|抻直|绷直|校直)/u
/** 形状：把某物弄成环形/结。 */
const LOOP = /(绕成|盘成|卷成|弯成|打成|挽成)[^。！？；，]*?(箍|圈|环|结)/u
/** 空间：刚「落进/放进」某处，同句又说「（正）压在…底下」。 */
const PLACED_THEN_UNDER = /(落进|掉进|扔进|丢进|放进|搁进|塞进|丢到|扔到|放到|搁到|落在|掉在|扔在)[^。！？；]*?(?:正)?压在([^。！？；]*?)底下/u
/** 计量：上釉/瓷/陶/民窑 —— 材质侧陈述。 */
const CERAMIC_MATERIAL = /(釉|青花|白瓷|青瓷|民窑|瓷胎|陶胎)/u
/** 计量：按废铜/废铁…称 —— 计价侧陈述。 */
const SCRAP_PRICING = /按(废铜|废铁|废钢|废铝|废锡|废铅|废品)称/u
/** 空间：点着后夹到耳朵上。 */
const LIT_THEN_TO_EAR = /(吸了一口|吸了口|点着|点上)[^。！？；]*?把(?:那根|那支|这)?(?:烟|香烟|烟卷)(?:夹|别|搁|架)到耳朵上/u
/** 去向：抬手摸烟盒。 */
const REACH_FOR_PACK = /(?:抬手|伸手|低头)?去?摸(?:了)?(?:摸)?(?:夹克|上衣|裤)?(?:口袋)?(?:里的)?烟盒/u
/** 去向：把烟按灭。 */
const STUB_OUT = /把(?:那根|那支|手里那根|手里的)?烟(?:在鞋底|在脚底|往鞋底)?(?:上)?(?:按灭|踩灭|碾灭|掐灭)/u

interface Clause {
  text: string
  /** 相对**整篇正文**的起止偏移（与 `Statement.start` 同坐标系）。 */
  start: number
  end: number
}

interface Paragraph {
  /** 段序号，1 起（只数非空行）。 */
  number: number
  text: string
  /** 整篇正文里的起始偏移。 */
  start: number
  clauses: Clause[]
}

interface Statement {
  type: ObjectStateConflictType
  /** 对账用的物件名（类别头部名词）。 */
  object: string
  /** 同一 `type` 下不同 `value` 即互斥。 */
  value: string
  quote: string
  paragraph: number
  /** 整篇正文里的起止偏移，用于「中间动作」判定与排序。 */
  start: number
  end: number
  /** 这一处被判为「后一处」时的改法方向（一句话，不给完整改写）。 */
  suggestionZh: string
  suggestionEn: string
}

/**
 * 切段：按非空行切。本章原稿与生成稿都是「空行分段、一行一段」；
 * 若正文写成整块无换行，则整篇算一段 —— 跨段对账退化为段内对账，宁少报不错报。
 */
function splitParagraphs(text: string): Paragraph[] {
  const paragraphs: Paragraph[] = []
  const line = /[^\r\n]+/gu
  let match: RegExpExecArray | null
  while ((match = line.exec(text)) !== null) {
    const raw = match[0]
    if (!raw.trim()) continue
    paragraphs.push({
      number: paragraphs.length + 1,
      text: raw,
      start: match.index,
      clauses: splitClauses(raw, match.index),
    })
  }
  return paragraphs
}

function splitClauses(paragraphText: string, offset: number): Clause[] {
  const clauses: Clause[] = []
  let cursor = 0
  for (let index = 0; index <= paragraphText.length; index += 1) {
    const atEnd = index === paragraphText.length
    if (!atEnd && !CLAUSE_BOUNDARY.test(paragraphText[index]!)) continue
    const raw = paragraphText.slice(cursor, index)
    if (raw.trim()) {
      const leading = raw.length - raw.trimStart().length
      clauses.push({
        text: raw.trim(),
        start: offset + cursor + leading,
        end: offset + cursor + raw.trimEnd().length,
      })
    }
    cursor = index + 1
  }
  return clauses
}

/** 某偏移（整篇坐标系）所属的从句下标；落在边界上时归前一个。 */
function clauseIndexAt(paragraph: Paragraph, position: number): number {
  for (let index = paragraph.clauses.length - 1; index >= 0; index -= 1) {
    if (paragraph.clauses[index]!.start <= position) return index
  }
  return 0
}

/**
 * 物件名：从命中处**向前**找最近的头部件名词。
 *
 * 先找本从句，本从句没有（如「捋直了塞进蛇皮袋」的动词在句首）再退到前一个从句；
 * 只按从句边界退，不按字数窗退，避免「离多远才算同一句」这种阈值。
 */
function objectNameAt(paragraph: Paragraph, position: number): string | undefined {
  const heads = new Set([...OBJECT_HEADS])
  const first = clauseIndexAt(paragraph, position)
  for (let index = first; index >= 0 && index >= first - 1; index -= 1) {
    const clause = paragraph.clauses[index]!
    const slice = paragraph.text.slice(clause.start - paragraph.start, position - paragraph.start)
    for (let cursor = slice.length - 1; cursor >= 0; cursor -= 1) {
      const character = slice[cursor]!
      if (heads.has(character)) return character
    }
  }
  return undefined
}

/** 命中处所在从句的原文；`require` 不在其中时向前再扩一个从句（用于让引文带上物件名）。 */
function quoteAround(paragraph: Paragraph, start: number, end: number, require?: string): string {
  const last = clauseIndexAt(paragraph, Math.max(start, end - 1))
  let first = clauseIndexAt(paragraph, start)
  let quote = paragraph.text.slice(
    paragraph.clauses[first]!.start - paragraph.start,
    paragraph.clauses[last]!.end - paragraph.start,
  )
  while (require && !quote.includes(require) && first > 0) {
    first -= 1
    quote = paragraph.text.slice(
      paragraph.clauses[first]!.start - paragraph.start,
      paragraph.clauses[last]!.end - paragraph.start,
    )
  }
  return cleanQuote(quote)
}

function collectShapeStatements(paragraphs: readonly Paragraph[]): Statement[] {
  const statements: Statement[] = []
  for (const paragraph of paragraphs) {
    for (const match of paragraph.text.matchAll(new RegExp(STRAIGHTEN.source, 'gu'))) {
      const start = paragraph.start + (match.index ?? 0)
      const end = start + match[0].length
      const object = objectNameAt(paragraph, start)
      if (!object) continue
      statements.push({
        type: 'shape', object, value: 'straight',
        quote: quoteAround(paragraph, start, end, object),
        paragraph: paragraph.number, start, end,
        suggestionZh: '把后一处的形态说法改成不承诺具体形状的动作，或在两处之间补一句「取出来重新绕」的动作。',
        suggestionEn: 'Either drop the shape claim in the later mention, or add the action of taking it out and reshaping it between the two mentions.',
      })
    }
    for (const match of paragraph.text.matchAll(new RegExp(LOOP.source, 'gu'))) {
      const start = paragraph.start + (match.index ?? 0)
      const end = start + match[0].length
      const object = objectNameAt(paragraph, start)
      if (!object) continue
      statements.push({
        type: 'shape', object, value: 'loop',
        quote: quoteAround(paragraph, start, end, object),
        paragraph: paragraph.number, start, end,
        suggestionZh: '把后一处的形态说法改成不承诺「箍」的动作，或在两处之间补一句「取出来重新绕」的动作。',
        suggestionEn: 'Either soften the later mention so it does not claim a looped shape, or add the action of taking it out and reshaping it between the two mentions.',
      })
    }
  }
  return statements
}

function collectSpaceStatements(paragraphs: readonly Paragraph[]): Statement[] {
  const statements: Statement[] = []
  for (const paragraph of paragraphs) {
    for (const match of paragraph.text.matchAll(new RegExp(PLACED_THEN_UNDER.source, 'gu'))) {
      const localStart = match.index ?? 0
      const start = paragraph.start + localStart
      const placedEnd = start + (match[1]?.length ?? 0)
      const underLocal = paragraph.text.indexOf('压在', localStart)
      if (underLocal < 0) continue
      const underStart = paragraph.start + underLocal
      const underEnd = underStart + 2 + (match[2]?.length ?? 0) + 2
      const object = objectNameAt(paragraph, start)
      if (!object) continue
      statements.push({
        type: 'space', object, value: 'placed-on',
        quote: quoteAround(paragraph, start, placedEnd, object),
        paragraph: paragraph.number, start, end: placedEnd,
        suggestionZh: '把后一处的方位改成与「落进/放进」相容的说法（例如「靠在弯管边上」），或在中间补一个挪动它的动作。',
        suggestionEn: 'Either change the later wording so the position is compatible with being dropped in, or add the action of moving it between the two mentions.',
      })
      statements.push({
        type: 'space', object, value: 'underneath',
        quote: quoteAround(paragraph, underStart, underEnd),
        paragraph: paragraph.number, start: underStart, end: underEnd,
        suggestionZh: '把这一处「压在…底下」的方位改掉：刚落进去的东西只能压在别的东西上面，不能在自己被放进去的同时又压在底下。',
        suggestionEn: 'Fix this "pressed underneath" claim: something just dropped in can only lie on top of the pile, not underneath it at the same moment.',
      })
    }
    for (const match of paragraph.text.matchAll(new RegExp(LIT_THEN_TO_EAR.source, 'gu'))) {
      const localStart = match.index ?? 0
      const start = paragraph.start + localStart
      const earOffset = match[0].lastIndexOf('把')
      if (earOffset < 0) continue
      const earStart = start + earOffset
      statements.push({
        type: 'space', object: '烟', value: 'lit-in-hand',
        quote: quoteAround(paragraph, start, earStart),
        paragraph: paragraph.number, start, end: earStart,
        suggestionZh: '先把烟掐掉再往耳上放，或整句删掉「夹到耳朵上」。',
        suggestionEn: 'Put the cigarette out before tucking it behind the ear, or drop the "behind the ear" clause entirely.',
      })
      statements.push({
        type: 'space', object: '烟', value: 'behind-ear',
        quote: quoteAround(paragraph, earStart, start + match[0].length, '烟'),
        paragraph: paragraph.number, start: earStart, end: start + match[0].length,
        suggestionZh: '点着的烟不能夹在耳朵上：改成先按灭，或换成一个不烧人的放置方式。',
        suggestionEn: 'A lit cigarette cannot rest behind an ear: put it out first, or choose a placement that does not burn.',
      })
    }
  }
  return statements
}

function collectMeasureStatements(paragraphs: readonly Paragraph[]): Statement[] {
  const statements: Statement[] = []
  const ceramicHead = /(碗|碟|盘|瓶|壶|盏|杯)/u
  const ceramicHeads = '碗碟盘瓶壶盏杯'
  for (const paragraph of paragraphs) {
    for (const match of paragraph.text.matchAll(new RegExp(CERAMIC_MATERIAL.source, 'gu'))) {
      const start = paragraph.start + (match.index ?? 0)
      const end = start + match[0].length
      const object = objectNameAt(paragraph, start)
      if (!object || !ceramicHeads.includes(object)) continue
      statements.push({
        type: 'measure', object, value: 'ceramic',
        quote: quoteAround(paragraph, start, end, object),
        paragraph: paragraph.number, start, end,
        suggestionZh: '把后一处的计价品类改成与材质相符的说法（瓷器按废瓷/按件），或让说话人当场改口。',
        suggestionEn: 'Either price it as what it is made of (ceramic scrap, or per piece), or have the speaker correct himself on the spot.',
      })
    }
    for (const match of paragraph.text.matchAll(new RegExp(SCRAP_PRICING.source, 'gu'))) {
      const localStart = match.index ?? 0
      const start = paragraph.start + localStart
      const end = start + match[0].length
      const headMatch = [...paragraph.text.slice(0, localStart).matchAll(new RegExp(ceramicHead.source, 'gu'))].at(-1)
      if (!headMatch) continue
      const object = headMatch[1]!
      statements.push({
        type: 'measure', object, value: 'metal-scrap',
        quote: quoteAround(paragraph, start, end, object),
        paragraph: paragraph.number, start, end,
        suggestionZh: '把这一处的计价品类从「废铜」改成与碗的材质相符的说法，或让说话人明确改口。',
        suggestionEn: 'Change the pricing category here from scrap copper to something that matches a ceramic bowl, or have the speaker correct himself explicitly.',
      })
    }
  }
  return statements
}

function collectTraceStatements(paragraphs: readonly Paragraph[]): Statement[] {
  const statements: Statement[] = []
  const stubParagraph = paragraphs.find(paragraph => STUB_OUT.test(paragraph.text))
  if (!stubParagraph) return statements
  const stubMatch = STUB_OUT.exec(stubParagraph.text)
  if (!stubMatch) return statements
  const stubStart = stubParagraph.start + stubMatch.index
  const stubEnd = stubStart + stubMatch[0].length
  const reach = paragraphs
    .filter(paragraph => paragraph.start < stubParagraph.start)
    .flatMap(paragraph => [...paragraph.text.matchAll(new RegExp(REACH_FOR_PACK.source, 'gu'))]
      .map(match => ({ paragraph, at: paragraph.start + (match.index ?? 0), length: match[0].length })))
    .at(-1)
  if (!reach) return statements
  statements.push({
    type: 'trace', object: '烟', value: 'reached-pack',
    quote: quoteAround(reach.paragraph, reach.at, reach.at + reach.length, '烟盒'),
    paragraph: reach.paragraph.number, start: reach.at, end: reach.at + reach.length,
    suggestionZh: '在两处之间补上「抽出烟、点上」这一步，或把后一处改成处置手里已有的东西。',
    suggestionEn: 'Add the step of taking out and lighting a cigarette between the two mentions, or make the later mention handle something already in hand.',
  })
  statements.push({
    type: 'trace', object: '烟', value: 'stubbed-out',
    quote: quoteAround(stubParagraph, stubStart, stubEnd, '烟'),
    paragraph: stubParagraph.number, start: stubStart, end: stubEnd,
    suggestionZh: '把这一处改成处置手里已有的东西（例如把烟盒按回去），或先补「抽出一根点上」再把烟按灭。',
    suggestionEn: 'Make this mention handle something already in hand (e.g. push the pack back), or first take out and light a cigarette before stubbing one out.',
  })
  return statements
}

/** 两处之间有没有「能造该类型状态变化」的动作；有就不判（卡 §2.5 R2）。 */
function hasMiddleAction(
  text: string,
  from: number,
  to: number,
  type: ObjectStateConflictType,
): boolean {
  if (to <= from) return false
  return MIDDLE_ACTION_BY_TYPE[type].test(text.slice(from, to))
}

function findingFor(
  earlier: Statement,
  later: Statement,
  chapterNumber: number,
): ConsistencyFinding {
  return {
    stableFactKey: `object:${later.object}:${later.type}`,
    severity: 'warning',
    sourceChapter: chapterNumber,
    evidence: `「${earlier.quote}」（第${earlier.paragraph}段）↔「${later.quote}」（第${later.paragraph}段）`,
    issue: {
      zhCN: `${TYPE_LABEL_ZH[later.type]}（${later.type}）：「${later.object}」在第${earlier.paragraph}段与第${later.paragraph}段被两次陈述为互斥状态，两处之间没有任何能造成这一变化的动作。裁决方向：以先出现的一处为准，改后一处；若后一处才是本意，请在两处之间补足中间动作。`,
      enUS: `${TYPE_LABEL_EN[later.type]} (${later.type}): “${later.object}” is stated two mutually exclusive ways in paragraph ${earlier.paragraph} and paragraph ${later.paragraph}, with no intervening action that could change it. Ruling: keep the earlier statement and fix the later one; if the later one is intended, add the missing action in between.`,
    },
    suggestion: { zhCN: later.suggestionZh, enUS: later.suggestionEn },
  }
}

/**
 * 对账入口：只出 finding，不读写任何外部状态。
 *
 * 输出顺序按「后一处」在正文里的出现顺序，稳定；同一 `stableFactKey` 只留第一条。
 */
export function findObjectStateConflicts(
  draftText: string,
  opts: ObjectStateConflictOptions = {},
): ConsistencyFinding[] {
  if (typeof draftText !== 'string' || !draftText.trim()) return []
  const requested = opts.chapterNumber
  const chapterNumber = typeof requested === 'number' && Number.isSafeInteger(requested) && requested >= 0
    ? requested
    : 0
  const exempted = new Set(
    (opts.exemptions ?? []).filter(item => !item.revoked).map(item => item.stableFactKey),
  )
  const paragraphs = splitParagraphs(draftText)
  if (!paragraphs.length) return []
  const statements = [
    ...collectShapeStatements(paragraphs),
    ...collectSpaceStatements(paragraphs),
    ...collectMeasureStatements(paragraphs),
    ...collectTraceStatements(paragraphs),
  ].sort((a, b) => a.start - b.start || a.end - b.end)

  const findings: ConsistencyFinding[] = []
  const seen = new Set<string>()
  for (let later = 0; later < statements.length; later += 1) {
    const current = statements[later]!
    for (let earlier = 0; earlier < later; earlier += 1) {
      const previous = statements[earlier]!
      if (previous.type !== current.type || previous.object !== current.object) continue
      if (previous.value === current.value) continue
      const key = `object:${current.object}:${current.type}`
      if (seen.has(key) || exempted.has(key)) break
      if (hasMiddleAction(draftText, previous.end, current.start, current.type)) continue
      seen.add(key)
      findings.push(findingFor(previous, current, chapterNumber))
      break
    }
  }
  return findings
}
