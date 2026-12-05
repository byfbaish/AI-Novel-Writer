/**
 * AI 味扫描表（CARD-1205 第二层闸门）：74 条纯正则 ＋ 分档选择。
 *
 * **纯函数、无 IO、无副作用**，与 `prose-shape.ts` 同层，可在单测里直接调。
 * 不 import 任何 electron / node 模块 —— 渲染侧与主进程共用同一份判定。
 *
 * ## 范围
 *
 * 只有**句法可正则化**的 8 族进表（B1 / B3 / B4 / B5 / B7 / B14 / B15，共 74 条）。
 * B2 / B6 / B8 / B9 / B10 / B11 / B12 / B13 是篇章级或语义级，正则判不了，**不入表**：
 * 宁可漏报，也不要让一堆误报把日志淹掉（`docs/design/product/prose-shape-measurement-design.md` 同一条理由）。
 *
 * ## 纪律
 *
 * - 只产命中与分档，**不改稿、不抛错、不阻断**。
 * - 不落 `review_findings`、不进审稿报告、不加「AI 味分数」这类派生指标。
 * - 正则一律 `new RegExp(p, 'gu')` 在模块加载期编译一次，扫描用 `matchAll`；
 *   不用带 `g` 状态残留的 `test()` 循环（跨次调用会串味）。
 * - `offset` / `sentence` / `matched` 都相对**传入的同一份全文**，调用方必须保证
 *   传进来的就是最终落库的那一版正文。
 */
/** 三档风险。`low` 逐条记、`mid` 同章同族 ≥3 才记、`high` 单独进周报文件。 */
export type AiSlopRisk = 'low' | 'mid' | 'high'

export interface AiSlopScanPattern {
  readonly id: string
  readonly g: string
  /** 正则源串，编译时用 `new RegExp(p, 'gu')`。 */
  readonly p: string
  readonly risk: AiSlopRisk
}

export interface AiSlopHit {
  readonly patternId: string
  readonly group: string
  readonly risk: AiSlopRisk
  readonly matched: string
  /** 命中起点，UTF-16 code unit，相对传入全文。 */
  readonly offset: number
  /** 段落序号，1 基。 */
  readonly paragraph: number
  /** 命中所在整句。 */
  readonly sentence: string
  /** 句首 offset，用于「同句同族只记一次」。 */
  readonly sentenceStart: number
}

/** 去重后的一条待写入日志的命中：`patternIds` 收集同一句同一族（同档）的全部命中 id。 */
export interface AiSlopSelectedHit extends AiSlopHit {
  readonly patternIds: readonly string[]
}

/** 逐章日志的一条记录（`scan-YYYYMMDD.jsonl` / `high-YYYYMM.jsonl` 的行结构）。 */
export interface AiSlopLogEntry {
  ts: string
  runId: string
  batchId: string | null
  chapter: number
  draftId: number
  draftVersion: number
  source: 'write' | 'continue' | 'condense' | 'review' | 'revise'
  group: string
  patternId: string
  patternIds: string[]
  matched: string
  offset: number
  paragraph: number
  sentence: string
  risk: AiSlopRisk
  modelId: string
  platform: 'fanqie' | 'custom' | null
  /** 修稿链专用：修订 / 审稿报告 id 与序号（写稿链不填）。 */
  revisionId?: number
  revisionIndex?: number
}

export interface RecordSlopScanRequest {
  entries: AiSlopLogEntry[]
  high: AiSlopLogEntry[]
}

export interface RecordSlopScanReceipt {
  success: boolean
  written: number
  writtenHigh: number
}

/**
 * 每章一行摘要（`summary-YYYYMM.jsonl`，SLOP-SUMMARY 补卡）。
 *
 * 与 `RecordSlopScanRequest` 的分工：那个只装命中（0 命中根本不发请求），这个**每章发一次、
 * 0 命中照写** —— 没有这一行，磁盘上「跑过且 0 命中」与「闸门没跑」长得一样
 * （实机 1206 第 1 章的观测缺口）。旁路语义相同：失败只回 `success:false`，不改生成结果。
 */
export interface RecordSlopSummaryRequest {
  /** ISO 时间戳；分片年月也按它算。 */
  ts: string
  chapter: number
  draftId: number
  draftVersion: number
  runId: string
  batchId: string | null
  /** 落库字数（`countDraftUnits` 口径，与 `drafts.word_count` 同源）。 */
  wordCount: number
  /** 全部原始命中数（含被压制的 mid）。0 是有效读数，不是空请求。 */
  hitsTotal: number
  /** 原始命中里 `risk='high'` 的条数。 */
  hitsHigh: number
  /** 原始命中里 `risk='mid'` 的条数（未达标的族仍在其中，另由 `suppressedMidFamilies` 标出）。 */
  hitsMid: number
  /** 未达 `mid` 门槛、整族被压制（不写逐条日志）的族号；无则 `[]`。 */
  suppressedMidFamilies: string[]
  modelId: string
  platform: AiSlopLogEntry['platform']
}

export interface RecordSlopSummaryReceipt {
  success: boolean
  /** 本次写入行数：成功 1，失败 0。 */
  written: number
}

/**
 * 日志 `platform` 字段的口径（任务书 §5.6）：`'fanqie'` → `'fanqie'`，空 → `null`，
 * 其余（自定义档位文本，以及已知但非番茄的 id）→ `'custom'`。
 *
 * 入参取 `architectureSource.rhythmProfile` **原值**，与 `measureProseShape` 同一个源；
 * 不是 `resolveRhythmProfile()` 解析出的整段模板译文。
 */
export function aiSlopPlatformOf(rhythmProfile: string | null | undefined): 'fanqie' | 'custom' | null {
  const raw = (rhythmProfile ?? '').trim()
  if (!raw) return null
  return raw === 'fanqie' ? 'fanqie' : 'custom'
}

/**
 * 一条日志的公共字段：写稿链与修稿链各自填，命中细节由 `toAiSlopLogEntries` 补齐。
 *
 * 键数（裁定 R12/R13 口径）：写稿链 **17 键**（含 `patternIds`）；修稿链在此基础上多
 * `revisionId` / `revisionIndex` 两个键 ⇒ **19 键**（两处差异只有这两个键）。
 */
export interface AiSlopLogContext {
  ts: string
  runId: string
  batchId: string | null
  chapter: number
  draftId: number
  draftVersion: number
  source: AiSlopLogEntry['source']
  modelId: string
  platform: 'fanqie' | 'custom' | null
  revisionId?: number
  revisionIndex?: number
}

/**
 * 把去重后的命中摊成日志行。纯函数、无 IO。
 *
 * 两个调用点（`GenerateDraftCommand` 写稿链、`ReviewRevisionCommand` 修稿链）共用同一份映射，
 * 免得两处手抄 17 个键 —— 抄错一个键不会有任何编译错误，只会让周报少一列。
 * 修稿链多传 `revisionId` / `revisionIndex` 时出 19 个键（写稿链 17 键，差异只有这两个）。
 */
export function toAiSlopLogEntries(
  hits: readonly AiSlopSelectedHit[],
  context: AiSlopLogContext,
): AiSlopLogEntry[] {
  return hits.map(hit => ({
    ts: context.ts,
    runId: context.runId,
    batchId: context.batchId,
    chapter: context.chapter,
    draftId: context.draftId,
    draftVersion: context.draftVersion,
    source: context.source,
    group: hit.group,
    patternId: hit.patternId,
    patternIds: [...hit.patternIds],
    matched: hit.matched,
    offset: hit.offset,
    paragraph: hit.paragraph,
    sentence: hit.sentence,
    risk: hit.risk,
    modelId: context.modelId,
    platform: context.platform,
    ...(context.revisionId === undefined ? {} : { revisionId: context.revisionId }),
    ...(context.revisionIndex === undefined ? {} : { revisionIndex: context.revisionIndex }),
  }))
}

/**
 * 74 条扫描表（照任务书 §3.2 全文，一条不许漏、pattern 一个字不许改）。
 *
 * 每族的条数写在下面这张表里，`ai-slop-scan.test.ts` T1 钉死五个数：
 * `B1=34 / B3=6 / B4=8 / B5=7 / B7=2 / B14=3 / B15=14`。
 */
export const AI_SLOP_SCAN_PATTERNS: readonly AiSlopScanPattern[] = [
  { id: 'B1-01', g: 'B1', p: '嘴角(划过|扬起|勾起)[^。！？]{0,2}弧度', risk: 'low' },
  { id: 'B1-02', g: 'B1', p: '勾起(了)?嘴角', risk: 'low' },
  { id: 'B1-03', g: 'B1', p: '嘴角一(扯|抽|撇)', risk: 'mid' },
  { id: 'B1-04', g: 'B1', p: '笑意不达眼底', risk: 'low' },
  { id: 'B1-05', g: 'B1', p: '眸色一(沉|暗)', risk: 'low' },
  { id: 'B1-06', g: 'B1', p: '眸中(闪过|划过)', risk: 'low' },
  { id: 'B1-07', g: 'B1', p: '瞳孔(骤缩|微缩|一缩)', risk: 'low' },
  { id: 'B1-08', g: 'B1', p: '下颌线(绷紧|收紧)', risk: 'low' },
  { id: 'B1-09', g: 'B1', p: '喉结(滚动|上下滚)', risk: 'mid' },
  { id: 'B1-10', g: 'B1', p: '后槽牙.{0,4}(咬|咯吱)', risk: 'low' },
  { id: 'B1-11', g: 'B1', p: '指甲(陷入|掐进)', risk: 'low' },
  { id: 'B1-12', g: 'B1', p: '指节(发白|泛白)', risk: 'low' },
  { id: 'B1-13', g: 'B1', p: '攥紧(了)?拳头', risk: 'mid' },
  { id: 'B1-14', g: 'B1', p: '手心(全是|都是)汗', risk: 'mid' },
  { id: 'B1-15', g: 'B1', p: '月牙形(的)?(印子?|痕迹?)', risk: 'low' },
  { id: 'B1-16', g: 'B1', p: '指尖(发凉|冰凉)', risk: 'mid' },
  { id: 'B1-17', g: 'B1', p: '呼吸一(滞|窒)', risk: 'low' },
  { id: 'B1-18', g: 'B1', p: '心脏漏跳', risk: 'low' },
  { id: 'B1-19', g: 'B1', p: '脊背(发凉|一凉|窜起)', risk: 'low' },
  { id: 'B1-20', g: 'B1', p: '喉咙(发紧|发干|发涩)', risk: 'mid' },
  { id: 'B1-21', g: 'B1', p: '深吸一口气', risk: 'high' },
  { id: 'B1-22', g: 'B1', p: '胃里(一阵)?翻江倒海', risk: 'low' },
  { id: 'B1-23', g: 'B1', p: '血液(凝固|倒流|一凉)', risk: 'low' },
  { id: 'B1-24', g: 'B1', p: '悬着的?心(落了地|放下来|松了)', risk: 'low' },
  { id: 'B1-25', g: 'B1', p: '头皮(发麻|一麻|炸开)', risk: 'mid' },
  { id: 'B1-26', g: 'B1', p: '眼眶一热', risk: 'mid' },
  { id: 'B1-27', g: 'B1', p: '鼻头一酸', risk: 'mid' },
  { id: 'B1-28', g: 'B1', p: '目光一(凝|沉|冷)', risk: 'low' },
  { id: 'B1-29', g: 'B1', p: '眼神(一冷|冷了下来|沉了沉)', risk: 'low' },
  { id: 'B1-30', g: 'B1', p: '嘴角(泛起|浮起)', risk: 'low' },
  { id: 'B1-31', g: 'B1', p: '(心口|胸口)一紧', risk: 'mid' },
  { id: 'B1-32', g: 'B1', p: '浑身一震', risk: 'mid' },
  { id: 'B1-33', g: 'B1', p: '脚步一顿', risk: 'mid' },
  { id: 'B1-34', g: 'B1', p: '身形一僵', risk: 'low' },
  { id: 'B3-01', g: 'B3', p: '(有|那)种?东西(碎了|堵在|塌了|崩了)', risk: 'low' },
  { id: 'B3-02', g: 'B3', p: '某种说不清', risk: 'low' },
  { id: 'B3-03', g: 'B3', p: '说不清(道不明)?的(东西|感觉)', risk: 'mid' },
  { id: 'B3-04', g: 'B3', p: '一丝.{0,4}(凉意|暖意|不安|异样|尴尬|苦涩)', risk: 'mid' },
  { id: 'B3-05', g: 'B3', p: '一抹.{0,4}(弧度|笑意|冷意|红晕)', risk: 'low' },
  { id: 'B3-06', g: 'B3', p: '一阵.{0,4}(悸动|酸楚|恍然)', risk: 'low' },
  { id: 'B4-01', g: 'B4', p: '仿佛?有一只无形的手', risk: 'low' },
  { id: 'B4-02', g: 'B4', p: '像溺水(的)?人', risk: 'low' },
  { id: 'B4-03', g: 'B4', p: '(抓住|抓着)(了)?(一根)?浮木', risk: 'low' },
  { id: 'B4-04', g: 'B4', p: '(像|如)?绷到极限的弦', risk: 'low' },
  { id: 'B4-05', g: 'B4', p: '(如|像)同?潮水般', risk: 'mid' },
  { id: 'B4-06', g: 'B4', p: '像潮水(一样)?(涌|扑)', risk: 'mid' },
  { id: 'B4-07', g: 'B4', p: '像被(抽走|抽干)了(骨头|力气)', risk: 'low' },
  { id: 'B4-08', g: 'B4', p: '像刀(子)?(一样)?(割|扎|刮)', risk: 'mid' },
  { id: 'B5-01', g: 'B5', p: '笑意(不减|更浓|僵在|凝在)', risk: 'low' },
  { id: 'B5-02', g: 'B5', p: '怒意(涌|窜|翻涌|上涌)', risk: 'low' },
  { id: 'B5-03', g: 'B5', p: '寒意(涌|弥漫|逼人|森然)', risk: 'mid' },
  { id: 'B5-04', g: 'B5', p: '杀意(涌动|弥漫|一闪|凛然)', risk: 'low' },
  { id: 'B5-05', g: 'B5', p: '倦意(涌|爬|上来)', risk: 'low' },
  { id: 'B5-06', g: 'B5', p: '[暖冷凉]意(上来|涌上|漫过)', risk: 'low' },
  { id: 'B5-07', g: 'B5', p: '恨意(翻涌|涌动)', risk: 'low' },
  { id: 'B7-01', g: 'B7', p: '嘴上[^。！？]{0,12}却', risk: 'mid' },
  { id: 'B7-02', g: 'B7', p: '眼(底|神)[^。！？]{0,6}却', risk: 'mid' },
  { id: 'B14-01', g: 'B14', p: '，很.{1,4}，很.{1,4}', risk: 'low' },
  { id: 'B14-02', g: 'B14', p: '，也.{1,6}，也.{1,6}', risk: 'mid' },
  { id: 'B14-03', g: 'B14', p: '(既|又).{1,6}(也|又).{1,6}(还|也)', risk: 'high' },
  { id: 'B15-01', g: 'B15', p: '声音不大(却|但|可)', risk: 'low' },
  { id: 'B15-02', g: 'B15', p: '几乎就要', risk: 'low' },
  { id: 'B15-03', g: 'B15', p: '一时之间', risk: 'low' },
  { id: 'B15-04', g: 'B15', p: '不知为何', risk: 'mid' },
  { id: 'B15-05', g: 'B15', p: '不容(置疑|置喙)地', risk: 'low' },
  { id: 'B15-06', g: 'B15', p: '不由自主地', risk: 'mid' },
  { id: 'B15-07', g: 'B15', p: '下意识地', risk: 'high' },
  { id: 'B15-08', g: 'B15', p: '鬼使神差', risk: 'low' },
  { id: 'B15-09', g: 'B15', p: '缓缓(地)?(说|道|开口)', risk: 'mid' },
  { id: 'B15-10', g: 'B15', p: '淡淡(地)?(说|道|开口)', risk: 'low' },
  { id: 'B15-11', g: 'B15', p: '微微(一|地)?(笑|点头|皱眉|一顿)', risk: 'high' },
  { id: 'B15-12', g: 'B15', p: '轻轻地?(叹|笑|说|放)', risk: 'mid' },
  { id: 'B15-13', g: 'B15', p: '没来由(地)?', risk: 'mid' },
  { id: 'B15-14', g: 'B15', p: '一时间', risk: 'high' },
]

/** mid 档进逐章日志的门槛：同章同族（去重后）≥3 次。 */
export const AI_SLOP_MID_TIER_MIN_PER_CHAPTER = 3

interface CompiledPattern extends AiSlopScanPattern {
  readonly re: RegExp
}

/** 模块加载期编译一次。`u` 必带（pattern 里有中文与 `[^。！？]`）。 */
const COMPILED_PATTERNS: readonly CompiledPattern[] = AI_SLOP_SCAN_PATTERNS
  .map(pattern => ({ ...pattern, re: new RegExp(pattern.p, 'gu') }))

interface TextSpan {
  readonly start: number
  readonly end: number
}

/** 段落：按空行切（`/\n\s*\n/u`），段号 1 基；纯空白段丢弃。 */
function paragraphSpans(text: string): TextSpan[] {
  const spans: TextSpan[] = []
  let start = 0
  for (const match of text.matchAll(/\n\s*\n/gu)) {
    spans.push({ start, end: match.index ?? 0 })
    start = (match.index ?? 0) + match[0].length
  }
  spans.push({ start, end: text.length })
  return spans.filter(span => span.end > span.start)
}

/**
 * 句边界（裁定 R9）：
 * - 中文句末标点 `。！？…`（可连续出现），并**连同其后紧跟的右引号／右括号**一起算边界
 *   —— `。」`、`。”` 这类收尾不会被切到下一句去；
 * - 右引号单独出现也算边界：引号内的对白**独立成句**，即使引号内没有句末标点
 *   （`他说：「走吧」然后起身。` ⇒ 两句）。这一支只收中文右引号，避免英文撇号误切；
 * - 或换行；
 * - `，`、`；`、`：` **不算**边界。
 *
 * 只影响日志 `sentence` 与去重键 `sentenceStart`，不参与命中判定（判定仍按 pattern 匹配全文）。
 */
const SENTENCE_BOUNDARY_RE = /[。！？…]+[」』”’"'）)】》〉\]}]*|[」』”’]+|\n/gu

/** 段内切句：句首 offset 取上一个边界之后，句尾含边界本身。 */
function sentenceSpans(text: string, paragraph: TextSpan): TextSpan[] {
  const spans: TextSpan[] = []
  let start = paragraph.start
  const segment = text.slice(paragraph.start, paragraph.end)
  for (const match of segment.matchAll(SENTENCE_BOUNDARY_RE)) {
    const end = paragraph.start + (match.index ?? 0) + match[0].length
    if (end > start) spans.push({ start, end })
    start = end
  }
  if (start < paragraph.end) spans.push({ start, end: paragraph.end })
  return spans
}

/** 全量命中，不做分档过滤。纯函数，无 IO。 */
export function scanAiSlopHits(text: string): AiSlopHit[] {
  if (!text) return []
  const paragraphs = paragraphSpans(text)
  const sentencesByParagraph = paragraphs.map(paragraph => sentenceSpans(text, paragraph))
  const hits: AiSlopHit[] = []
  for (const pattern of COMPILED_PATTERNS) {
    for (const match of text.matchAll(pattern.re)) {
      const offset = match.index ?? 0
      let paragraphIndex = paragraphs.length - 1
      for (let index = 0; index < paragraphs.length; index += 1) {
        if (offset < paragraphs[index]!.end) { paragraphIndex = index; break }
      }
      const sentence = sentencesByParagraph[paragraphIndex]!.find(span => offset >= span.start && offset < span.end)
        ?? { start: offset, end: offset + match[0].length }
      hits.push({
        patternId: pattern.id,
        group: pattern.g,
        risk: pattern.risk,
        matched: match[0],
        offset,
        paragraph: paragraphIndex + 1,
        sentence: text.slice(sentence.start, sentence.end).trim(),
        sentenceStart: sentence.start,
      })
    }
  }
  return hits
}

/**
 * 分档过滤（任务书 §6）。纯函数，无 IO。返回要写入逐章日志的条目。
 *
 * - `low`：逐条进 `scan-*.jsonl`。
 * - `mid`：同章同族**去重后** ≥3 次才写；达标则把该族**全部**去重后的 mid 写出；
 *   未达标整族压掉，族名进 `suppressedMidGroups`。
 * - `high`：不进逐章日志，单独进 `high-YYYYMM.jsonl`（周报聚合用）。
 *
 * 「同章」由调用方保证：一次调用 = 一章，`chapterNumber` 只作为分组键的一部分，
 * 计数在传入的 `hits` 内做，**不跨章累计**。
 *
 * ### 合并口径（裁定 R12）
 *
 * 去重键只有 `sentenceStart|group`（同一句同一族只出一行）。一行里命中多个 pattern 时：
 * 取**最高档**（high > mid > low）定该行的 `risk`，`patternId` 取该档内 id 最小者，
 * `patternIds` 全收（按命中出现序去重）。这样 `他深吸一口气，指节发白。` 只出一行
 * （B1-21 high ＋ B1-12 low ⇒ risk='high'，落 high 档文件），不会被拆成两行。
 *
 * `high` 不参与 mid 的族计数：`mid` 达标只看去重后 `risk === 'mid'` 的行。
 */
const RISK_ORDER: Record<AiSlopRisk, number> = { low: 0, mid: 1, high: 2 }

export function selectAiSlopLogEntries(
  hits: readonly AiSlopHit[],
  options: { chapterNumber: number },
): { entries: AiSlopSelectedHit[]; high: AiSlopSelectedHit[]; suppressedMidGroups: string[] } {
  const grouped = new Map<string, AiSlopHit[]>()
  for (const hit of hits) {
    const key = `${hit.sentenceStart}|${hit.group}`
    const bucket = grouped.get(key)
    if (bucket) bucket.push(hit)
    else grouped.set(key, [hit])
  }
  const selected: AiSlopSelectedHit[] = [...grouped.values()].map(bucket => {
    const risk = bucket.reduce<AiSlopRisk>(
      (best, hit) => (RISK_ORDER[hit.risk] > RISK_ORDER[best] ? hit.risk : best),
      'low',
    )
    const tier = bucket.filter(hit => hit.risk === risk)
    const patternId = tier.map(hit => hit.patternId).sort()[0]!
    const base = tier.find(hit => hit.patternId === patternId)!
    const patternIds: string[] = []
    for (const hit of bucket) if (!patternIds.includes(hit.patternId)) patternIds.push(hit.patternId)
    return { ...base, patternIds }
  })
  const midCounts = new Map<string, number>()
  for (const hit of selected) {
    if (hit.risk !== 'mid') continue
    const key = `${options.chapterNumber}|${hit.group}`
    midCounts.set(key, (midCounts.get(key) ?? 0) + 1)
  }
  const qualifies = (hit: AiSlopSelectedHit): boolean => hit.risk !== 'mid'
    || (midCounts.get(`${options.chapterNumber}|${hit.group}`) ?? 0) >= AI_SLOP_MID_TIER_MIN_PER_CHAPTER
  const entries = selected.filter(hit => hit.risk !== 'high' && qualifies(hit))
  const high = selected.filter(hit => hit.risk === 'high')
  const suppressedMidGroups: string[] = []
  for (const [key, count] of midCounts) {
    if (count >= AI_SLOP_MID_TIER_MIN_PER_CHAPTER) continue
    suppressedMidGroups.push(key.slice(key.indexOf('|') + 1))
  }
  return { entries, high, suppressedMidGroups }
}
