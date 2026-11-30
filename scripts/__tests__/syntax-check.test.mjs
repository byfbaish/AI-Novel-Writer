import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import {
  READING_RULES,
  RULES,
  UNSUPPORTED,
  a1,
  a2,
  a3,
  a4,
  analyzeSentences,
  b1,
  b2,
  b3,
  b4,
  c1,
  clauseReadings,
  countUnits,
  d1,
  f1,
  g1,
  h1,
  narrativeReadings,
  normalizeForMatch,
  splitClauses,
} from '../lib/syntax/rules.mjs'
import { evaluateGate, tierOf } from '../lib/syntax/gate.mjs'
import { extractRejects, parseInputs, scoreCoverage } from '../lib/syntax/corpus.mjs'
import { findCrossChapterPairs } from '../lib/syntax/cross-chapter.mjs'

// 全部例句为自造，不含任何批语/语料原句。
const CLI = fileURLToPath(new URL('../syntax-check.mjs', import.meta.url))
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'syntax-check-test-'))

function ctxOf(text, phrases = { H: [], G: [] }) {
  const { sentences } = analyzeSentences(text)
  return { text, sentences, phrases }
}

afterAll(() => {
  fs.rmSync(temporaryRoot, { recursive: true, force: true })
})

describe('计数与断句口径', () => {
  it('中文单位只算汉字，标点与空白不计', () => {
    expect(countUnits('你好，世界。')).toBe(4)
    // 拉丁字母串按「词」计一个单位：'ab' 与 'c' 合计 2。
    expect(countUnits('  ab c  ')).toBe(2)
  })

  it('断句沿用 SENTENCE_PATTERN，行号与列号可指回原文', () => {
    const { sentences } = analyzeSentences('第一句。第二句！\n第三句？')
    expect(sentences.map(sentence => sentence.text)).toEqual(['第一句。', '第二句！', '第三句？'])
    expect(sentences[2].lineNo).toBe(2)
    expect(sentences[0].col).toBe(1)
  })

  it('含引导号即视为对白，其余算叙述', () => {
    const { sentences } = analyzeSentences('他点头。“走吧。”')
    expect(sentences[0].narrative).toBe(true)
    expect(sentences[1].narrative).toBe(false)
  })
})

describe('A/B/C/D 清单规则', () => {
  it('A1 抓极短句紧跟长句', () => {
    const ctx = ctxOf('风从巷口灌进来，把檐下的灯笼吹得来回打转。他停住。')
    const hits = a1(ctx)
    expect(hits).toHaveLength(1)
    expect(hits[0].category).toBe('A')
    expect(hits[0].confidence).toBe(0.4)
  })

  it('A2 抓句末悬空功能词，A3 抓单字叙述句', () => {
    expect(a2(ctxOf('他抬手，把。'))).toHaveLength(1)
    expect(a2(ctxOf('他把门关上。'))).toHaveLength(0)
    expect(a3(ctxOf('好。'))).toHaveLength(1)
    expect(a3(ctxOf('“好。”'))).toHaveLength(0)
  })

  it('B1 只对无外壳的裸短叙述句生效，B2 只管对白', () => {
    expect(b1(ctxOf('他点头。'))).toHaveLength(1)
    expect(b1(ctxOf('他点头了。'))).toHaveLength(0)
    expect(b2(ctxOf('“走。”'))).toHaveLength(1)
  })

  it('C1 只留章内高频复现的 2–4 字片段，最多四个候选', () => {
    const hits = c1(ctxOf('灵石在袋里。灵石很沉。又一块灵石。灵石压着腿。'))
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.length).toBeLessThanOrEqual(4)
    expect(hits[0].hint).toContain('count=4')
  })

  it('D1 抓「有比喻标记、极短、无落点」的残缺比喻', () => {
    expect(d1(ctxOf('像刀割。'))).toHaveLength(1)
    expect(d1(ctxOf('像刀割一样。'))).toHaveLength(0)
    expect(d1(ctxOf('他想起那年冬天在北边见过的雪，像刀割似的落在肩上。'))).toHaveLength(0)
  })
})

describe('F 称谓规则', () => {
  const padding = '山上的雾散得慢。'.repeat(30)

  it('姓+称谓首次出现且前 300 字无引入时报', () => {
    const hits = f1(ctxOf(`${padding}李执事把账本推开。`))
    expect(hits).toHaveLength(1)
    expect(hits[0].hint).toContain('term=李执事')
  })

  it('自称与普通名词靠姓表过滤，不报', () => {
    expect(f1(ctxOf(`${padding}老身不便多留。`))).toHaveLength(0)
    expect(f1(ctxOf(`${padding}老师站在门口。`))).toHaveLength(0)
    expect(f1(ctxOf(`${padding}跟执事房对线没好处。`))).toHaveLength(0)
    expect(f1(ctxOf(`${padding}他看见一只老鼠跑过去。`))).toHaveLength(0)
  })

  it('有引入动作词时不报；章首 200 字内不报', () => {
    expect(f1(ctxOf(`${padding}有人叫他老周。`))).toHaveLength(0)
    expect(f1(ctxOf('老周推门进来。'))).toHaveLength(0)
  })
})

describe('H/G 词表规则', () => {
  it('H 逐条计数，G 命中带 requires=setting-domain', () => {
    const hits = h1(ctxOf('他占位词条。', { H: ['占位词条'], G: [] }))
    expect(hits).toHaveLength(1)
    expect(hits[0].confidence).toBe(0.9)
    const twice = h1(ctxOf('他占位词条，占位词条。', { H: ['占位词条'], G: [] }))
    expect(twice).toHaveLength(2)
    const system = g1(ctxOf('额度已经超了。', { H: [], G: ['额度'] }))
    expect(system[0].requires).toBe('setting-domain')
  })

  it('词表为空时两条规则都零命中（默认骨架是零词表）', () => {
    expect(h1(ctxOf('他占位词条。'))).toHaveLength(0)
    expect(g1(ctxOf('额度已经超了。'))).toHaveLength(0)
  })
})

describe('读数与闸门', () => {
  it('A 类读数含均长、P50 与 ≤5 字占比', () => {
    const readings = narrativeReadings(analyzeSentences('他点头。风把门吹开了，檐下的灯笼撞在柱子上响了一下。').sentences)
    expect(readings.count).toBe(2)
    expect(readings.p50).toBeGreaterThan(0)
    expect(readings.shortRatio).toBe(0.5)
  })

  it('两臂密度不过 1/3 线即降 report 并产 WARN', () => {
    const gate = evaluateGate([
      { arm: 'human', units: 1000, hits: [{ category: 'H' }] },
      { arm: 'ai-baseline', units: 1000, hits: [{ category: 'H' }] },
    ])
    expect(gate.hasArms).toBe(true)
    expect(gate.decisions.get('H').passes).toBe(false)
    expect(tierOf('H', gate)).toBe('report')
    expect(gate.warnings[0]).toMatch(/^WARN: category H below false-positive gate \(human=1 ai=1\)$/)
  })

  it('过线时保持设计口径 tier；没有臂标签时按设计口径', () => {
    const gate = evaluateGate([
      { arm: 'human', units: 1000, hits: [] },
      { arm: 'ai-baseline', units: 1000, hits: [{ category: 'H' }, { category: 'H' }, { category: 'H' }] },
    ])
    expect(gate.decisions.get('H').passes).toBe(true)
    expect(tierOf('H', gate)).toBe('verdict')
    const noArms = evaluateGate([{ arm: null, units: 1000, hits: [{ category: 'H' }] }])
    expect(noArms.hasArms).toBe(false)
    expect(tierOf('H', noArms)).toBe('verdict')
    expect(tierOf('A', noArms)).toBe('report')
  })

  it('规则表与不落清单的字段齐全且类目一致', () => {
    for (const rule of RULES) {
      expect(typeof rule.id).toBe('string')
      expect('ABCDEFGHIJ').toContain(rule.category)
      expect(['verdict', 'report']).toContain(rule.tier)
      expect(rule.evidence.length).toBeGreaterThan(8)
      expect(typeof rule.impl).toBe('function')
    }
    expect(RULES.length).toBe(10)
    expect(UNSUPPORTED.map(item => item.category)).toEqual(['E', 'I', 'J'])
  })
})

describe('语料解析与召回', () => {
  const corpusText = [
    '# 自造对照',
    '',
    '## P01',
    '',
    '山上的雾散得慢，檐下的水一滴一滴砸在石阶上。',
    '他推门出来，看见院子里那棵老槐树。',
    '',
    '- Q1：　无',
    '- ”檐下的水一滴一滴砸在石阶上“，这句断得不对。',
    '',
    '## P02',
    '',
    '他占位词条。',
    '',
    '- Q1：　有',
    '- 整体画面感弱。',
  ].join('\n')

  it('按篇切分且行号与文件一致，批语只取被引片段', () => {
    const inputs = parseInputs('fixture.md', corpusText)
    expect(inputs.map(input => input.id)).toEqual(['P01', 'P02'])
    const items = extractRejects(inputs)
    expect(items).toHaveLength(2)
    expect(items.filter(item => item.countable)).toHaveLength(1)
    expect(items[0].chapter).toBe('P01')
  })

  it('命中句前后各一句归一化后包含片段即算覆盖', () => {
    const inputs = parseInputs('fixture.md', corpusText)
    const items = extractRejects(inputs)
    const sentences = new Map(inputs.map(input => [input.id, analyzeSentences(input.text).sentences]))
    const hits = new Map([[ 'P01', [{ sentenceIndex: 0, category: 'A' }] ], ['P02', []]])
    const coverage = scoreCoverage(items, hits, sentences, new Set(['H']))
    expect(coverage.total).toBe(1)
    expect(coverage.covered).toBe(1)
    expect(coverage.verdictCovered).toBe(0)
  })
})

describe('CLI 契约', () => {
  const fixtureDir = path.join(temporaryRoot, 'cli')
  fs.mkdirSync(fixtureDir, { recursive: true })
  const corpusPath = path.join(fixtureDir, 'fixture.md')
  fs.writeFileSync(corpusPath, [
    '## P01',
    '',
    '他推门出来，风把檐下的灯笼吹得打转。',
    '',
    '- Q1：　无',
    '- ”风把檐下的灯笼吹得打转“，这句不自然。',
    '',
    '## P02',
    '',
    '他占位词条。',
    '',
    '- Q1：　有',
    '- ”占位词条“，套路。',
  ].join('\n'), 'utf8')
  fs.writeFileSync(`${fixtureDir}/fixture.key.json`, JSON.stringify({
    items: [{ id: 'P01', arm: 'human' }, { id: 'P02', arm: 'ai-baseline' }],
  }, null, 2), 'utf8')
  const phrasesPath = path.join(fixtureDir, 'phrases.json')
  fs.writeFileSync(phrasesPath, JSON.stringify({ version: 'test', H: ['占位词条'], G: [] }), 'utf8')

  function run(args) {
    return spawnSync(process.execPath, [CLI, ...args], { cwd: fixtureDir, encoding: 'utf8' })
  }

  it('同一输入跑两次 --json 输出逐字节相同', () => {
    const first = run(['fixture.md', '--json', '--phrases', 'phrases.json'])
    const second = run(['fixture.md', '--json', '--phrases', 'phrases.json'])
    expect(first.status).toBe(0)
    expect(second.status).toBe(0)
    expect(first.stdout).toBe(second.stdout)
    const document = JSON.parse(first.stdout)
    expect(document.schemaVersion).toBe(1)
    expect(document.tool.phrasesVersion).toBe('test')
    expect(document.unsupported.map(item => item.category)).toEqual(['E', 'I', 'J'])
  })

  it('没有 --phrases 时打 H: disabled 并把 H 移出判定集', () => {
    const result = run(['fixture.md', '--stats'])
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('H: disabled (no phrase table)')
    expect(result.stdout).toMatch(/denominator: T=2 \(2 quoted fragments - 0 summary-only, non-countable\)/)
    expect(result.stdout).not.toMatch(/verdict_covered=1/)
  })

  it('--extract-rejects 拒绝写成 .runtime/ 之外的路径', () => {
    const result = run(['fixture.md', '--extract-rejects', 'leak.json'])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('refusing to write outside .runtime')
    expect(fs.existsSync(path.join(fixtureDir, 'leak.json'))).toBe(false)
  })

  it('未知参数与缺失输入都退出 2', () => {
    expect(run(['fixture.md', '--only', 'H,F']).status).toBe(2)
    expect(run(['missing.md', '--json']).status).toBe(2)
  })

  it('归一化只去空白与标点，保留汉字与字母', () => {
    expect(normalizeForMatch('他说：“走吧——快！”')).toBe('他说走吧快')
  })
})

describe('扩三类读数：A 只出数 / B 形态 / F 跨章（判据①–⑦）', () => {
  it('判据① 分句以中文标点切分，序号与字数逐项可指回', () => {
    const clauses = splitClauses('他把碗放下，抬手，走了。')
    expect(clauses.map(clause => clause.text)).toEqual(['他把碗放下，', '抬手，', '走了。'])
    expect(clauses.map(clause => clause.units)).toEqual([5, 2, 2])
    expect(clauses.map(clause => clause.no)).toEqual([1, 2, 3])
  })

  it('判据① 读数同时给「全部分句」与「叙述分句」两套分母', () => {
    const readings = clauseReadings(analyzeSentences('他拿碗。他说：“走。”短。').sentences)
    expect(readings.clauseCount).toBe(4)
    expect(readings.shortClauseCount).toBe(4)
    expect(readings.shortClauseRatio).toBe(1)
    // 叙述口径按「分句内不含引号」判：收尾的闭引号会把「短。」并进对白残片，故叙述分句是 2 条。
    expect(readings.narrativeClauseCount).toBe(2)
    expect(readings.narrativeShortClauseCount).toBe(2)
    expect(readings.narrativeShortClauseRatio).toBe(1)
  })

  it('判据①⑥ A4 位置清单给句序号/行号/字数，且 tier=report、不入判定集', () => {
    const hits = a4(ctxOf('他拿碗，走。\n他把门推开。'))
    expect(hits).toHaveLength(2)
    expect(hits[0].hint).toBe('A4:units=3 clause=1')
    expect(hits[0].clause_no).toBe(1)
    expect(hits[0].line_no).toBe(1)
    expect(hits[0].readingOnly).toBe(true)
    expect(READING_RULES.find(rule => rule.id === 'A4').tier).toBe('report')
    expect(tierOf('A', evaluateGate([{ arm: null, units: 1000, hits: [] }]))).toBe('report')
  })

  it('判据①（判据 8 回归）表格行与分隔行不产生分句', () => {
    const corpusText = ['## P01', '', '他拿碗。', '', '| P01 | 说明 |', '| --- | --- |', '', '- Q1：　无'].join('\n')
    const inputs = parseInputs('table.md', corpusText)
    expect(inputs).toHaveLength(1)
    expect(inputs[0].text).not.toContain('|')
    expect(analyzeSentences(inputs[0].text).sentences.map(sentence => sentence.text)).toEqual(['他拿碗。'])
  })

  it('判据② B3 抓三项/四项顿号链，两项与含「于是」的不报', () => {
    expect(b3(ctxOf('他拿碗、筷、勺。'))).toHaveLength(1)
    const four = b3(ctxOf('他拿碗、筷、勺、盘。'))
    expect(four).toHaveLength(1)
    expect(four[0].hint).toBe('B3:items=4')
    expect(b3(ctxOf('他拿碗、筷。'))).toHaveLength(0)
    expect(b3(ctxOf('他于是拿碗、筷、勺。'))).toHaveLength(0)
  })

  it('判据② B4 抓三链/五链，链内插连接词与超长分句断链', () => {
    const three = b4(ctxOf('他拿碗，他拿筷，他拿勺。'))
    expect(three).toHaveLength(1)
    expect(three[0].hint).toBe('B4:chain=3')
    const five = b4(ctxOf('他抬手，他转身，他迈步，他停住，他回头。'))
    expect(five).toHaveLength(1)
    expect(five[0].hint).toBe('B4:chain=5')
    expect(b4(ctxOf('他拿碗，于是他拿筷，他拿勺。'))).toHaveLength(0)
    expect(b4(ctxOf('他拿碗，他把大碗端起来放，他拿勺。'))).toHaveLength(0)
  })

  it('判据③ F 强配对：同故事两章近逐字复现记 strong，并按相似度排序', () => {
    const result = findCrossChapterPairs([
      { id: 'P01', sentences: analyzeSentences('他把竹篓扛到柴房门口，抬手擦了把汗。').sentences },
      { id: 'P03', sentences: analyzeSentences('他把竹篓扛到柴房门口，转身把门推开。').sentences },
    ])
    expect(result.total).toBe(1)
    expect(result.pairs[0].level).toBe('strong')
    expect(result.pairs[0].a.input_id).toBe('P01')
    expect(result.pairs[0].b.input_id).toBe('P03')
    expect(result.pairs_truncated ?? result.truncated).toBe(false)
  })

  it('判据③ F 弱配对 L1=6 记 weak；同章不成对；纯称谓骨架被排除', () => {
    const weak = findCrossChapterPairs([
      { id: 'P01', sentences: analyzeSentences('他拎起木桶往井边走。').sentences },
      { id: 'P04', sentences: analyzeSentences('他拎起木桶往灶台搁。').sentences },
    ])
    expect(weak.pairs[0].level).toBe('weak')
    expect(weak.pairs[0].l1).toBe(6)
    const sameChapter = findCrossChapterPairs([
      { id: 'P01', sentences: analyzeSentences('他拎起木桶往井边走。\n他拎起木桶往灶台搁。').sentences },
      { id: 'P02', sentences: analyzeSentences('山上的雾散得慢。').sentences },
    ])
    expect(sameChapter.total).toBe(0)
    const nameOnly = findCrossChapterPairs([
      { id: 'P01', sentences: analyzeSentences('李执事站在门口。').sentences },
      { id: 'P05', sentences: analyzeSentences('李执事站在窗前。').sentences },
    ])
    expect(nameOnly.total).toBe(0)
  })

  it('判据③ F 单章输入跳过并标 single input', () => {
    const result = findCrossChapterPairs([
      { id: 'P01', sentences: analyzeSentences('他拎起木桶往井边走。').sentences },
    ])
    expect(result.pairs).toEqual([])
    expect(result.skipped).toBe('single input')
  })

  it('判据④ 读数相关源码不出现「阈值」类字样（在测试内读文件）', () => {
    const scriptsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
    const sources = [
      'lib/syntax/rules.mjs',
      'lib/syntax/gate.mjs',
      'lib/syntax/corpus.mjs',
      'lib/syntax/cross-chapter.mjs',
      'syntax-check.mjs',
    ]
    for (const relative of sources) {
      const source = fs.readFileSync(path.join(scriptsRoot, relative), 'utf8')
      expect({ file: relative, hit: /threshold|阈值/u.test(source) }).toEqual({ file: relative, hit: false })
    }
  })
})

describe('扩三类 CLI 契约（判据⑤⑥⑦）', () => {
  const fixtureDir = path.join(temporaryRoot, 'cli-s1ext')
  fs.mkdirSync(fixtureDir, { recursive: true })
  fs.writeFileSync(path.join(fixtureDir, 'story.md'), [
    '## P01',
    '',
    '他把竹篓扛到柴房门口，抬手擦了把汗。',
    '',
    '## P02',
    '',
    '他拎起木桶往井边走。',
    '',
    '## P03',
    '',
    '他把竹篓扛到柴房门口，转身把门推开。',
    '',
  ].join('\n'), 'utf8')

  function run(args) {
    return spawnSync(process.execPath, [CLI, ...args], { cwd: fixtureDir, encoding: 'utf8' })
  }

  it('判据⑤ 多章输入两次 --json 逐字节相同', () => {
    const first = run(['story.md', '--json'])
    const second = run(['story.md', '--json'])
    expect(first.status).toBe(0)
    expect(second.status).toBe(0)
    expect(first.stdout).toBe(second.stdout)
    const document = JSON.parse(first.stdout)
    expect(document.pairs.length).toBeGreaterThan(0)
    expect(document.readings[0].readingsOnly).toBe(true)
  })

  it('判据⑥ --stats 有独立读数段，verdict_covered 口径不变', () => {
    const result = run(['story.md', '--stats'])
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('readings (no verdict)')
    expect(result.stdout).toContain('denominator=all|narrative')
    expect(result.stdout).toMatch(/verdict_covered=0\/0/)
    expect(result.stdout).toContain('cross-chapter pairs=1')
  })

  it('判据⑦ --no-cross-chapter 只去掉 pairs，不改 hits', () => {
    const withPairs = JSON.parse(run(['story.md', '--json']).stdout)
    const without = JSON.parse(run(['story.md', '--json', '--no-cross-chapter']).stdout)
    expect(without.pairs).toEqual([])
    expect(without.hits).toEqual(withPairs.hits)
    expect(without.pairs_truncated).toBe(false)
  })
})
