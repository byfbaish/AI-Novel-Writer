import { describe, expect, it } from 'vitest'
import {
  AI_SLOP_MID_TIER_MIN_PER_CHAPTER,
  AI_SLOP_SCAN_PATTERNS,
  aiSlopPlatformOf,
  scanAiSlopHits,
  selectAiSlopLogEntries,
  toAiSlopLogEntries,
  type AiSlopHit,
  type AiSlopRisk,
  type AiSlopSelectedHit,
} from '../ai-slop-scan'
import { AI_SLOP_RULES_BLOCK_EN, AI_SLOP_RULES_BLOCK_ZH } from '../ai-slop-rules'

const GROUP_COUNTS: Record<string, number> = { B1: 34, B3: 6, B4: 8, B5: 7, B7: 2, B14: 3, B15: 14 }

/** T2：每条 pattern 一个正样本。样本只要求「能被自己的 pattern 命中」，不要求独有。 */
const POSITIVE_SAMPLES: Record<string, string> = {
  'B1-01': '嘴角划过一丝弧度',
  'B1-02': '勾起嘴角',
  'B1-03': '嘴角一扯',
  'B1-04': '笑意不达眼底',
  'B1-05': '眸色一沉',
  'B1-06': '眸中闪过',
  'B1-07': '瞳孔骤缩',
  'B1-08': '下颌线绷紧',
  'B1-09': '喉结滚动',
  'B1-10': '后槽牙咬',
  'B1-11': '指甲陷入',
  'B1-12': '指节发白',
  'B1-13': '攥紧拳头',
  'B1-14': '手心全是汗',
  'B1-15': '月牙形的印子',
  'B1-16': '指尖发凉',
  'B1-17': '呼吸一滞',
  'B1-18': '心脏漏跳',
  'B1-19': '脊背发凉',
  'B1-20': '喉咙发紧',
  'B1-21': '深吸一口气',
  'B1-22': '胃里翻江倒海',
  'B1-23': '血液凝固',
  'B1-24': '悬着的心落了地',
  'B1-25': '头皮发麻',
  'B1-26': '眼眶一热',
  'B1-27': '鼻头一酸',
  'B1-28': '目光一沉',
  'B1-29': '眼神一冷',
  'B1-30': '嘴角泛起',
  'B1-31': '胸口一紧',
  'B1-32': '浑身一震',
  'B1-33': '脚步一顿',
  'B1-34': '身形一僵',
  'B3-01': '那种东西碎了',
  'B3-02': '某种说不清',
  'B3-03': '说不清的感觉',
  'B3-04': '一丝凉意',
  'B3-05': '一抹笑意',
  'B3-06': '一阵悸动',
  'B4-01': '仿佛有一只无形的手',
  'B4-02': '像溺水的人',
  'B4-03': '抓住浮木',
  'B4-04': '绷到极限的弦',
  'B4-05': '如同潮水般',
  'B4-06': '像潮水涌过来',
  'B4-07': '像被抽走了力气',
  'B4-08': '像刀子一样割',
  'B5-01': '笑意不减',
  'B5-02': '怒意涌上来',
  'B5-03': '寒意弥漫',
  'B5-04': '杀意一闪',
  'B5-05': '倦意爬上',
  'B5-06': '暖意上来',
  'B5-07': '恨意翻涌',
  'B7-01': '嘴上没说什么却',
  'B7-02': '眼底一片冷却',
  'B14-01': '声音，很轻，很淡',
  'B14-02': '他，也不说，也不动',
  'B14-03': '又冷又硬还扎手',
  'B15-01': '声音不大却',
  'B15-02': '几乎就要',
  'B15-03': '一时之间',
  'B15-04': '不知为何',
  'B15-05': '不容置疑地',
  'B15-06': '不由自主地',
  'B15-07': '下意识地',
  'B15-08': '鬼使神差',
  'B15-09': '缓缓说道',
  'B15-10': '淡淡地说',
  'B15-11': '微微一笑',
  'B15-12': '轻轻地说',
  'B15-13': '没来由',
  'B15-14': '一时间',
}

function hit(overrides: Partial<AiSlopHit> & { patternId: string; group: string; risk: AiSlopRisk }): AiSlopHit {
  return {
    matched: overrides.patternId,
    offset: 0,
    paragraph: 1,
    sentence: '样句。',
    sentenceStart: 0,
    ...overrides,
  }
}

function patternIdsOf(hits: readonly AiSlopSelectedHit[]): string[] {
  return hits.map(item => item.patternId)
}

describe('AI 味扫描表（CARD-1205 §3.2）', () => {
  it('T1 · 74 条、各族条数 34/6/8/7/2/3/14、id 唯一、逐条可编译', () => {
    expect(AI_SLOP_SCAN_PATTERNS).toHaveLength(74)
    const counts: Record<string, number> = {}
    for (const pattern of AI_SLOP_SCAN_PATTERNS) counts[pattern.g] = (counts[pattern.g] ?? 0) + 1
    expect(counts).toEqual(GROUP_COUNTS)
    expect(new Set(AI_SLOP_SCAN_PATTERNS.map(pattern => pattern.id)).size).toBe(74)
    expect(new Set(AI_SLOP_SCAN_PATTERNS.map(pattern => pattern.id)).size).toBe(AI_SLOP_SCAN_PATTERNS.length)
    for (const pattern of AI_SLOP_SCAN_PATTERNS) expect(() => new RegExp(pattern.p, 'gu')).not.toThrow()
    // 反例守卫：表里不许出现 B2 / B6 / B8-B13（正则判不了的族）与「双引号」类规则。
    for (const group of ['B2', 'B6', 'B8', 'B9', 'B10', 'B11', 'B12', 'B13']) {
      expect(AI_SLOP_SCAN_PATTERNS.some(pattern => pattern.g === group)).toBe(false)
    }
  })

  it('T2 · 每条 pattern 都有一个正样本命中', () => {
    const missing: string[] = []
    for (const pattern of AI_SLOP_SCAN_PATTERNS) {
      const sample = POSITIVE_SAMPLES[pattern.id]
      if (!sample) { missing.push(`${pattern.id}(无样本)`); continue }
      if (!scanAiSlopHits(sample).some(item => item.patternId === pattern.id)) missing.push(pattern.id)
    }
    expect(missing).toEqual([])
    // 样本表本身不许漏条目、不许有表中不存在的 id。
    expect(Object.keys(POSITIVE_SAMPLES).sort()).toEqual(AI_SLOP_SCAN_PATTERNS.map(pattern => pattern.id).sort())
  })

  it('T3 · 分档：entries 只含 low 与达标的 mid，high 只含 high', () => {
    const hits: AiSlopHit[] = [
      hit({ patternId: 'B1-05', group: 'B1', risk: 'low', sentenceStart: 0 }),
      hit({ patternId: 'B3-04', group: 'B3', risk: 'mid', sentenceStart: 10 }),
      hit({ patternId: 'B15-07', group: 'B15', risk: 'high', sentenceStart: 20 }),
      hit({ patternId: 'B14-02', group: 'B14', risk: 'mid', sentenceStart: 30 }),
    ]
    const selected = selectAiSlopLogEntries(hits, { chapterNumber: 1 })
    // B3 / B14 的 mid 各只有 1 条，未达门槛 ⇒ 整族压掉。
    expect(patternIdsOf(selected.entries)).toEqual(['B1-05'])
    expect(patternIdsOf(selected.high)).toEqual(['B15-07'])
    expect(selected.suppressedMidGroups.sort()).toEqual(['B14', 'B3'])
  })

  it('T4 · mid 门槛按章计数：2 条不写、3 条全写、换章号重新计数', () => {
    const two = [
      hit({ patternId: 'B3-04', group: 'B3', risk: 'mid', sentenceStart: 0 }),
      hit({ patternId: 'B3-04', group: 'B3', risk: 'mid', sentenceStart: 40 }),
    ]
    expect(selectAiSlopLogEntries(two, { chapterNumber: 1 }).entries).toHaveLength(0)
    expect(selectAiSlopLogEntries(two, { chapterNumber: 1 }).suppressedMidGroups).toEqual(['B3'])

    const three = [...two, hit({ patternId: 'B3-03', group: 'B3', risk: 'mid', sentenceStart: 80 })]
    const selected = selectAiSlopLogEntries(three, { chapterNumber: 1 })
    expect(selected.entries).toHaveLength(3)
    expect(selected.suppressedMidGroups).toEqual([])
    expect(AI_SLOP_MID_TIER_MIN_PER_CHAPTER).toBe(3)

    // 不跨章累计：同样这 3 条挂到第 2 章仍是 3 条（每章单独计数 ⇒ 仍达标）；
    // 关键在「计数只发生在传入的 hits 内」，故单章传入 2 条时第 2 章同样只有 2 条。
    expect(selectAiSlopLogEntries(two, { chapterNumber: 2 }).entries).toHaveLength(0)
  })

  it('T5 · 同一句同一族只记一次，patternIds 收齐', () => {
    const hits = scanAiSlopHits('眸色一沉，目光一沉。')
    const selected = selectAiSlopLogEntries(hits, { chapterNumber: 1 })
    expect(selected.entries).toHaveLength(1)
    expect(selected.entries[0]!.patternId).toBe('B1-05')
    expect([...selected.entries[0]!.patternIds].sort()).toEqual(['B1-05', 'B1-28'])
  })

  it('T6 · offset 是 UTF-16 code unit：含 emoji 与代理对时切片逐条相等', () => {
    const text = '他笑了😀，指节发白。\n\n𠀀深吸一口气，浑身一震。'
    const hits = scanAiSlopHits(text)
    expect(hits.length).toBeGreaterThanOrEqual(3)
    for (const item of hits) {
      expect(text.slice(item.offset, item.offset + item.matched.length)).toBe(item.matched)
    }
    const firstBlock = hits.filter(item => item.paragraph === 1).map(item => item.patternId)
    const secondBlock = hits.filter(item => item.paragraph === 2).map(item => item.patternId)
    expect(firstBlock).toEqual(['B1-12'])
    expect(secondBlock.sort()).toEqual(['B1-21', 'B1-32'])
  })

  it('分档不影响「不改稿」：扫描只读入参，返回的是新数组', () => {
    const text = '他深吸一口气。'
    const before = text
    const hits = scanAiSlopHits(text)
    expect(text).toBe(before)
    expect(hits[0]!.risk).toBe('high')
    expect(hits[0]!.sentence).toBe('他深吸一口气。')
  })

  it('日志行映射：写稿链 17 个键（16 字段 ＋ patternIds），偏移可回切原文', () => {
    const text = '他深吸一口气。'
    const selected = selectAiSlopLogEntries(scanAiSlopHits(text), { chapterNumber: 3 })
    const [entry] = toAiSlopLogEntries(selected.high, {
      ts: '2026-12-05T00:00:00.000Z', runId: 'run-1', batchId: null, chapter: 3,
      draftId: 11, draftVersion: 2, source: 'write', modelId: 'unknown', platform: null,
    })
    expect(Object.keys(entry!).sort()).toEqual([
      'batchId', 'chapter', 'draftId', 'draftVersion', 'group', 'matched', 'modelId', 'offset',
      'paragraph', 'patternId', 'patternIds', 'platform', 'risk', 'runId', 'sentence', 'source', 'ts',
    ].sort())
    expect(Object.keys(entry!)).toHaveLength(17)
    expect(text.slice(entry!.offset, entry!.offset + entry!.matched.length)).toBe(entry!.matched)
  })

  it('日志行映射：修稿链在 17 键上多 revisionId / revisionIndex ⇒ 19 键，别无其它差异', () => {
    const selected = selectAiSlopLogEntries(scanAiSlopHits('他深吸一口气。'), { chapterNumber: 3 })
    const [writeEntry] = toAiSlopLogEntries(selected.high, {
      ts: '2026-12-05T00:00:00.000Z', runId: 'run-1', batchId: null, chapter: 3,
      draftId: 11, draftVersion: 2, source: 'write', modelId: 'unknown', platform: null,
    })
    const [revisionEntry] = toAiSlopLogEntries(selected.high, {
      ts: '2026-12-05T00:00:00.000Z', runId: 'run-1', batchId: null, chapter: 3,
      draftId: 11, draftVersion: 2, source: 'revise', modelId: 'unknown', platform: null,
      revisionId: 91, revisionIndex: 3,
    })
    const added = Object.keys(revisionEntry!).filter(key => !Object.keys(writeEntry!).includes(key)).sort()
    expect(added).toEqual(['revisionId', 'revisionIndex'])
    expect(Object.keys(revisionEntry!)).toHaveLength(19)
    expect(revisionEntry).toMatchObject({ revisionId: 91, revisionIndex: 3, source: 'revise' })
  })

  it('platform 口径：fanqie / 自定义 / 空', () => {
    expect(aiSlopPlatformOf('fanqie')).toBe('fanqie')
    expect(aiSlopPlatformOf('  ')).toBe(null)
    expect(aiSlopPlatformOf('')).toBe(null)
    expect(aiSlopPlatformOf('qidian')).toBe('custom')
    expect(aiSlopPlatformOf('我自己的一档')).toBe('custom')
  })
})

describe('R9 · 句边界（裁定 2026-12-05）', () => {
  it('`，`、`；`、`：` 都不是句边界：一句内多处命中同一句、同一 sentenceStart', () => {
    const text = '他笑了，眸色一沉；风停了：指节发白。'
    const hits = scanAiSlopHits(text)
    expect(hits.map(item => item.patternId).sort()).toEqual(['B1-05', 'B1-12'])
    for (const item of hits) {
      expect(item.sentence).toBe(text)
      expect(item.sentenceStart).toBe(0)
    }
  })

  it('对白自带句末标点时独立成句：边界连右引号一起吃，sentence 含引号', () => {
    const text = '「眸色一沉。」他目光一沉。'
    const hits = scanAiSlopHits(text)
    const first = hits.find(item => item.patternId === 'B1-05')!
    const second = hits.find(item => item.patternId === 'B1-28')!
    expect(first.sentence).toBe('「眸色一沉。」')
    expect(second.sentence).toBe('他目光一沉。')
    expect(first.sentenceStart).toBe(0)
    expect(second.sentenceStart).toBe(7)
  })

  it('引号内对白没有句末标点也独立成句（右引号即边界）', () => {
    const text = '他低声说：「眸色一沉」然后走开。'
    const hits = scanAiSlopHits(text)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.sentence).toBe('他低声说：「眸色一沉」')
    expect(hits[0]!.sentenceStart).toBe(0)
  })

  it('对白在右引号处断句，其后叙述归下一句，引导语不单独切出（R9 明文口径）', () => {
    const text = '他说：「走吧」然后起身，眼神一冷。'
    const hit = scanAiSlopHits(text).find(item => item.patternId === 'B1-29')!
    expect(hit.sentence).toBe('然后起身，眼神一冷。')
    expect(text.slice(0, hit.sentenceStart)).toBe('他说：「走吧」')
  })

  it('同段两句各命中同族一次 ⇒ 记两条', () => {
    const selected = selectAiSlopLogEntries(scanAiSlopHits('眸色一沉。目光一沉。'), { chapterNumber: 1 })
    expect(selected.entries).toHaveLength(2)
    expect(selected.entries.map(entry => entry.sentenceStart).sort((left, right) => left - right)).toEqual([0, 5])
    expect(selected.entries.every(entry => entry.patternIds.length === 1)).toBe(true)
  })

  it('同一句内两处命中同族 ⇒ 记一条且 patternIds 两项', () => {
    const selected = selectAiSlopLogEntries(scanAiSlopHits('眸色一沉，目光一沉。'), { chapterNumber: 1 })
    expect(selected.entries).toHaveLength(1)
    expect([...selected.entries[0]!.patternIds].sort()).toEqual(['B1-05', 'B1-28'])
  })
})

describe('R12 · 同句同族合并取最高档（裁定 2026-12-05）', () => {
  it('同句同时命中 low 与 high ⇒ 只出一行、risk=high、落 high 档文件', () => {
    const selected = selectAiSlopLogEntries(scanAiSlopHits('他深吸一口气，指节发白。'), { chapterNumber: 1 })
    expect(selected.entries).toHaveLength(0)
    expect(selected.high).toHaveLength(1)
    expect(selected.high[0]!.risk).toBe('high')
    expect(selected.high[0]!.patternId).toBe('B1-21')
    expect([...selected.high[0]!.patternIds].sort()).toEqual(['B1-12', 'B1-21'])
  })

  it('同一档内多条命中时 patternId 取 id 最小者（B15-07 与 B15-14 都是 high）', () => {
    const selected = selectAiSlopLogEntries(scanAiSlopHits('他下意识地一时间愣住。'), { chapterNumber: 1 })
    const all = [...selected.entries, ...selected.high]
    expect(all).toHaveLength(1)
    expect(all[0]!.risk).toBe('high')
    expect(all[0]!.patternId).toBe('B15-07')
    expect([...all[0]!.patternIds].sort()).toEqual(['B15-07', 'B15-14'])
  })

  it('合并后 mid 计数按合并行算：同句 low+mid 合并成 mid 一行，只计一次', () => {
    const selected = selectAiSlopLogEntries(scanAiSlopHits('他喉结滚动，指节发白。'), { chapterNumber: 1 })
    expect(selected.high).toHaveLength(0)
    expect(selected.entries).toHaveLength(0)
    expect(selected.suppressedMidGroups).toEqual(['B1'])
  })
})

describe('AI 味规则块（CARD-1205 §2）', () => {
  it('中文块 ≤ 1,500 字符，15 族齐、编号连续、顺序不乱', () => {
    expect(AI_SLOP_RULES_BLOCK_ZH.length).toBeLessThanOrEqual(1500)
    const numbers = [...AI_SLOP_RULES_BLOCK_ZH.matchAll(/^B(\d+)/gmu)].map(match => Number(match[1]))
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
    expect(AI_SLOP_RULES_BLOCK_ZH.startsWith('【AI 味硬规则】')).toBe(true)
  })

  it('英文块 15 族齐、Direction/Example 体例不变', () => {
    const numbers = [...AI_SLOP_RULES_BLOCK_EN.matchAll(/^B(\d+) /gmu)].map(match => Number(match[1]))
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
    expect(AI_SLOP_RULES_BLOCK_EN.startsWith('[AI-slop hard rules]')).toBe(true)
    expect(AI_SLOP_RULES_BLOCK_EN).toContain('Direction:')
    expect(AI_SLOP_RULES_BLOCK_EN).toContain('Example:')
  })

  it('B14 的反例是「非语料·改写说明」，不冒充真句（裁定 R7）', () => {
    expect(AI_SLOP_RULES_BLOCK_ZH).toContain('非语料·改写说明')
    expect(AI_SLOP_RULES_BLOCK_EN).toContain('non-corpus, paraphrase only')
  })

  it('与【叙述语域】块不重复装载：语域块的真句不进 AI 味块', () => {
    // 第 1 章真句已作为示例写进语域块，同一轮里装载两遍同一句属重复装载。
    expect(AI_SLOP_RULES_BLOCK_ZH).not.toContain('拎秤那只手把秤钩捏得死紧')
  })
})
