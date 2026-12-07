import { describe, expect, it } from 'vitest'
import { freezeChapterGoals } from '../chapter-goal-review'
import { findObjectStateConflicts } from '../object-state-consistency'
import { buildReviewGenerationReport } from '../review-generation-report'

/**
 * 回归样本固定为第 1 章原稿的 5 条硬伤（主人 2026-12-02 批语第 6/10/16/19/22 条），
 * **不取新生成稿** —— 否则改前改后不同源，读数没有意义（卡 §2.4）。
 * 每组只留命中所必需的那几段，段序号即测试文本里的自然段序。
 */
interface PositiveSample {
  name: string
  text: string
  key: string
  evidence: string
}

const POSITIVES: PositiveSample[] = [
  {
    name: '铜线先捋直后绕成箍（形状互斥）',
    text: [
      '他把铜线头一根根从碎砖缝里拣出来，捋直了塞进蛇皮袋。',
      '陈砚把手上那根铜线在指头上绕成个箍，扔进袋里。',
    ].join('\n'),
    key: 'object:线:shape',
    evidence: '「他把铜线头一根根从碎砖缝里拣出来，捋直了塞进蛇皮袋」（第1段）↔「陈砚把手上那根铜线在指头上绕成个箍」（第2段）',
  },
  {
    name: '碗刚落进堆里又说压在弯管底下（空间互斥）',
    text: '手一松，碗落进过秤那一堆里，磕在铜管上闷闷响了一声，滚了半圈才停住，正压在一截弯管底下。',
    key: 'object:碗:space',
    evidence: '「碗落进过秤那一堆里」（第1段）↔「正压在一截弯管底下」（第1段）',
  },
  {
    name: '上釉的碗按废铜称（计量口径互斥）',
    text: [
      '碗壁上挂着一层灰，灰底下是青白釉，釉面不亮，摸上去发涩。',
      '“这个也算你的货？民窑的破碗，搁我这儿按废铜称，二十六一斤。”',
    ].join('\n'),
    key: 'object:碗:measure',
    evidence: '「碗壁上挂着一层灰，灰底下是青白釉」（第1段）↔「民窑的破碗，搁我这儿按废铜称」（第2段）',
  },
  {
    name: '点着的烟夹到耳朵上（空间互斥）',
    text: '“划三根才着。”柳三爷就着火吸了一口，把烟夹到耳朵上，“人也一样，慢。”',
    key: 'object:烟:space',
    evidence: '「柳三爷就着火吸了一口」（第1段）↔「把烟夹到耳朵上」（第1段）',
  },
  {
    name: '摸烟盒没摸出来却把烟按灭（去向互斥）',
    text: [
      '“十八号。”他把这三个字在嘴里过了一圈，抬手去摸烟盒。',
      '笔在夹克口袋里，他没去摸。',
      '他把烟在鞋底按灭，站起来，膝盖响了一声。',
    ].join('\n'),
    key: 'object:烟:trace',
    evidence: '「抬手去摸烟盒」（第1段）↔「他把烟在鞋底按灭」（第3段）',
  },
]

describe('findObjectStateConflicts · 第 1 章原稿 5 条硬伤', () => {
  it.each(POSITIVES)('$name', ({ text, key, evidence }) => {
    const findings = findObjectStateConflicts(text, { chapterNumber: 1 })
    expect(findings.map(finding => finding.stableFactKey)).toEqual([key])
    expect(findings[0]!.evidence).toBe(evidence)
    expect(findings[0]!.severity).toBe('warning')
    expect(findings[0]!.sourceChapter).toBe(1)
    expect(findings[0]!.issue.zhCN).toContain(findings[0]!.stableFactKey.split(':')[2]!)
    expect(findings[0]!.suggestion.zhCN.length).toBeGreaterThan(10)
  })

  it('五种硬伤在同一段正文里一次报齐，且各带两处引文与段序号', () => {
    const findings = findObjectStateConflicts(POSITIVES.map(item => item.text).join('\n'), { chapterNumber: 1 })
    expect(findings).toHaveLength(5)
    for (const finding of findings) {
      expect(finding.evidence).toMatch(/^「.+」（第\d+段）↔「.+」（第\d+段）$/u)
    }
  })
})

describe('findObjectStateConflicts · 反样本（合理变化必须 0 报）', () => {
  it('铜线捋直之后有「抽出来」这个中间动作，再绕成箍不判', () => {
    const text = [
      '他把铜线头一根根从碎砖缝里拣出来，捋直了塞进蛇皮袋。',
      '半个钟头后，他把那根铜线从袋里抽出来，一圈一圈绕成个箍，扔回袋里。',
    ].join('\n')
    expect(findObjectStateConflicts(text, { chapterNumber: 1 })).toEqual([])
  })

  it('同章正常走位（人物从门外走到院内）不判', () => {
    const text = [
      '陈砚从门外走进院子，绕过那堆铜，站到门板跟前。',
      '他把塑料盆拎起来，盆底的水泼了一台阶。',
    ].join('\n')
    expect(findObjectStateConflicts(text, { chapterNumber: 1 })).toEqual([])
  })

  it('点烟之后真的抽出烟再按灭，中间不缺环，不判', () => {
    const text = [
      '他把手伸进夹克口袋摸烟盒，抽出一根点上。',
      '他把烟在鞋底按灭，站起来。',
    ].join('\n')
    expect(findObjectStateConflicts(text, { chapterNumber: 1 })).toEqual([])
  })
})

describe('findObjectStateConflicts · 边界', () => {
  it('空正文与空白正文不抛错、不报', () => {
    expect(findObjectStateConflicts('')).toEqual([])
    expect(findObjectStateConflicts('  \n\n ')).toEqual([])
  })

  it('豁免按 stableFactKey 精确生效', () => {
    const text = POSITIVES[0]!.text
    expect(findObjectStateConflicts(text, {
      chapterNumber: 1,
      exemptions: [{ stableFactKey: 'object:线:shape', revoked: false }],
    })).toEqual([])
    expect(findObjectStateConflicts(text, {
      chapterNumber: 1,
      exemptions: [{ stableFactKey: 'object:线:shape', revoked: true }],
    })).toHaveLength(1)
  })
})

describe('并入既有通道（卡 §5 判据 5）', () => {
  it('findings 经既有 preflight 通道进入 category=确定性一致性预检 的审稿 items', () => {
    const text = POSITIVES[0].text
    const findings = findObjectStateConflicts(text, { chapterNumber: 3 })
    const report = buildReviewGenerationReport({
      content: JSON.stringify({
        summary: '原始总结。',
        items: [{ category: '剧情连贯性', severity: 'pass', description: '未发现矛盾。' }],
      }),
      sourceContent: text,
      frozenGoals: freezeChapterGoals(3, null),
      writingLanguage: 'zh-CN',
      uiLocale: 'zh-CN',
      preflightFindings: findings,
    })
    const merged = report.items.at(-1)!
    expect(merged.category).toBe('确定性一致性预检')
    expect(merged.severity).toBe('warning')
    expect(String(merged.quote)).toContain('↔')
    expect(merged.stableFactKey).toBe('object:线:shape')
  })
})
