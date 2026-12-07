import { normalizeKeyEvents } from '../../../../shared/blueprint-key-events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'

import { useProjectStore } from '../../../../stores/project-store'
import { useEditorStore } from '../../../../stores/editor-store'
import { useLocaleStore } from '../../../../stores/locale-store'
import type { StepCallbacks, WorkflowContext } from '../../../../stores/workflow-store'
import type {
  LLMFinishReason,
  ModelExecutionLeaseReceipt,
} from '../../../../shared/ipc-channels'
import type { NarrativeThreadView } from '../../../../shared/narrative-thread'
import type { KeyItemDefinition } from '../../../../shared/key-item'
import type { InstitutionCadence } from '../../../../shared/institution-cadence'
import type { KnowledgeStateDefinition } from '../../../../shared/knowledge-state'
import type { PowerAbilityDefinition } from '../../../../shared/power-ability'
import type { VolumeHandoffDefinition } from '../../../../shared/volume-handoff'
import {
  createGenerationRuntime,
  type GenerationRuntime,
  type GenerationRuntimeEnvironment,
  type GenerationRuntimeScope,
  type MainGenerationRunHandle,
  type MainGenerationRunView,
} from '../../../generation/generation-runtime'
import type {
  GenerationAttemptReceipt,
  GenerationOutcome,
  GenerationTask,
} from '../../../generation/generation-harness'
import { EN_US_BUILTIN_PROMPTS } from '../../../prompt-language'
import { BUILTIN_PROMPTS, clearProjectCustomPrompts } from '../../../prompt-templates'
import { composeDraftVisibleContinuation, DRAFT_VISIBLE_TEXT_VERSION } from '../../../../shared/draft-visible-text'
import { stripDraftShortOutlineBlock } from '../../../../shared/draft-short-outline'
import { parseDraftReconciliation, renderDraftReconciliationBlock } from '../../../../shared/draft-reconciliation'
import { appendVisibleTextContinuation } from '../../bounded-completion'
import {
  DRAFT_GENERATION_BUDGET,
  GenerateDraftCommand,
  countDraftUnits,
  previousChapterEnding,
  sanitizeDraftText,
  synopsisSettingSectionsForDraft,
  measureDialogueFreeParagraphs,
  dialogueFreeParagraphAdvisory,
  openingCastAdvisory,
  OPENING_CAST_ADVISORY_THRESHOLD,
  type GenerateDraftCommandDependencies,
} from '../generate-draft.command'
import { assembleChapterMaterials } from '../../chapter-materials'
import { MATERIAL_DECISION_MAX_INPUT_UNITS } from '../../../../shared/generation-owner-contract'

// 默认原样透传真实装配；只有个别测试用 mockImplementationOnce 改写一次返回值，
// 用来验证命令层对装配结果的独立复核。
vi.mock('../../chapter-materials', async importOriginal => {
  const actual = await importOriginal<typeof import('../../chapter-materials')>()
  return { ...actual, assembleChapterMaterials: vi.fn(actual.assembleChapterMaterials) }
})

/**
 * 块头位置：行首锚定（`^` 或换行后、允许前导空格）。
 *
 * 块正文里可能引用别的块名（如「不受【文风适用边界】…豁免」），那种引用**不是块头**；
 * 位置断言测的是「块头先后」，所以一律用本函数，不用裸 `indexOf`。
 */
function headingIndexRaw(text: string, heading: string): number {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const anchored = new RegExp(`(?:^|\\n)[ \\t]*(${escaped})`, 'gu')
  const match = anchored.exec(text)
  if (match) return match.index + match[0].length - match[1]!.length
  // 行内块头只可能出现在块尾（拼接时贴到上一块末尾），取最后一次出现；不用 indexOf（那是这次红的根因）。
  return text.lastIndexOf(heading)
}

describe('headingIndexRaw · 块头定位', () => {
  it('正文引用在前、真块头在后：取真块头，不取引用', () => {
    const text = '【叙述语域】\n…本条是硬规则，不受【文风适用边界】「无需逐条强行兑现」的豁免。\n\n【文风适用边界】\n- 文风仅用于选择表达方式'
    expect(headingIndexRaw(text, '【文风适用边界】')).toBe(text.lastIndexOf('【文风适用边界】'))
    expect(text.indexOf('【文风适用边界】')).toBeLessThan(headingIndexRaw(text, '【文风适用边界】'))
  })

  it('块名只在行首出现：返回该位置', () => {
    const text = '正文\n【本章篇幅合同】\n内容'
    expect(headingIndexRaw(text, '【本章篇幅合同】')).toBe(text.indexOf('【本章篇幅合同】'))
  })

  it('完全没有该块名：返回 -1', () => {
    expect(headingIndexRaw('正文里没有任何块头', '【本章篇幅合同】')).toBe(-1)
  })
})

describe('CARD-1207-PARA-DIALOGUE · 整段无对白计数（advisory 不拦生成）', () => {
  it('一段有对白、一段没有：比例 1/2', () => {
    const text = '他把碗放下，没抬头。\n\n“多少钱？”\n'
    expect(measureDialogueFreeParagraphs(text)).toEqual({ total: 2, withoutDialogue: 1 })
  })

  it('超长单段仍按空行切，不按句切：整段算 1 段', () => {
    const text = '他走了一路，风从巷口灌进来。'.repeat(120)
    expect(measureDialogueFreeParagraphs(text)).toEqual({ total: 1, withoutDialogue: 1 })
  })

  it('全是有对白的段落：无对白 0 段', () => {
    const text = '“一。”\n\n“二。”\n'
    expect(measureDialogueFreeParagraphs(text).withoutDialogue).toBe(0)
  })

  it('第 4 章不出 advisory；第 1 章出，且给百分比', () => {
    const text = '他把碗放下，没抬头。\n\n“多少钱？”\n'
    expect(dialogueFreeParagraphAdvisory(4, text)).toBeNull()
    expect(dialogueFreeParagraphAdvisory(1, text)).toEqual({ withoutDialogue: 1, total: 2, percent: 50 })
  })
})

describe('CARD-1207-OPENING-CAST · 开篇出场人物数（advisory 不拦生成）', () => {
  const cast = ['林舟', '顾九', '沈砚', '阿禾']
  const text = '林舟推门进来，顾九在擦刀。沈砚把茶推过去，阿禾缩在门边没吭声。'

  it('第 1 章同场 4 人：触发，日志给人数与角色名', () => {
    expect(OPENING_CAST_ADVISORY_THRESHOLD).toBe(4)
    expect(openingCastAdvisory(1, cast, text)).toEqual({ count: 4, names: cast })
  })

  it('同文第 2 章：不触发', () => {
    expect(openingCastAdvisory(2, cast, text)).toBeNull()
  })

  it('同场 2–3 人：不触发', () => {
    expect(openingCastAdvisory(1, cast, '林舟推门进来，顾九在擦刀，沈砚把茶推过去。')).toBeNull()
  })

  it('名册缺人（hasRosterGap）：不叠加，交既有告警', () => {
    expect(openingCastAdvisory(1, cast, text, true)).toBeNull()
  })

  it('长短名互为前缀时按长度倒序匹配，不把一个人算两次', () => {
    const names = ['张三', '张三丰']
    expect(openingCastAdvisory(1, names, '张三丰提着剑站在门口。')).toBeNull()
    expect(openingCastAdvisory(1, [...names, '李四', '王五', '赵六'], '张三、李四、王五、赵六都到了。')).toEqual({ count: 4, names: ['张三', '李四', '王五', '赵六'] })
  })
})

describe('generate draft command text cleanup', () => {
  it('主进程正文投影保持旧续接规则且不改原始片段', () => {
    const first = `<think>内部推理</think>\n${'林舟守在海港等待潮汐。'.repeat(12)}\n\n未完待续`
    const second = `${'林舟守在海港等待潮汐。'.repeat(8)}\n\n钟楼终于亮起灯。`
    const original = [first, second]
    const oldProjection = sanitizeDraftText(appendVisibleTextContinuation(sanitizeDraftText(first), sanitizeDraftText(second)))
    expect(DRAFT_VISIBLE_TEXT_VERSION).toBe('draft-visible-v2')
    expect(composeDraftVisibleContinuation(first, second)).toBe(oldProjection)
    expect([first, second]).toEqual(original)
    expect(composeDraftVisibleContinuation(first, second)).not.toContain('内部推理')
    expect(composeDraftVisibleContinuation(first, second)).toContain('钟楼终于亮起灯。')
  })
  it.each(['```', '~~~'])('keeps quoted chapter examples inside %s fences verbatim', (fence) => {
    const synopsis = `全局说明\n${fence}text\n## 第1章：示例\n作者不可丢事实甲\n## 第2章：示例\n作者不可丢事实乙\n${fence}\n全局尾部`
    expect(synopsisSettingSectionsForDraft(synopsis)).toBe(synopsis)
  })

  it('drops every chapter entry from an explicit Chinese chapter outline and keeps only the global sections', () => {
    const synopsis = `# 全书总纲
潮门只能由守钟人开启。

## 第1章：失钟
顾舟遗失潮汐钟。

## 第2章：回港
顾舟在退潮前回到月桂港。

## 第3章：潮门
顾舟找到潮门。

## 全局禁则
潮门真相只能在终章揭晓。`

    const projected = synopsisSettingSectionsForDraft(synopsis)

    expect(projected).toContain('潮门只能由守钟人开启')
    expect(projected).toContain('潮门真相只能在终章揭晓')
    expect(projected).not.toContain('## 第2章：回港')
    expect(projected).not.toContain('顾舟在退潮前回到月桂港')
    expect(projected).not.toContain('顾舟遗失潮汐钟')
    expect(projected).not.toContain('顾舟找到潮门')
  })

  it('drops an outline that has no setting-level sections at all instead of leaking a dangling title', () => {
    // 机器生成的大纲就是这种形态：# 情节大纲 + 逐章条目，没有非章级段落。
    expect(synopsisSettingSectionsForDraft('# 情节大纲\n\n## 第1章：零点\n爆发。\n\n## 第2章：回港\n回港。')).toBe('')
  })

  it('keeps an ambiguous chapter outline verbatim instead of guessing which facts to drop', () => {
    const synopsis = `## 第1章：甲
事实甲。

### 第2章：乙
事实乙。`

    expect(synopsisSettingSectionsForDraft(synopsis)).toBe(synopsis)
  })

  it('does not treat ordinary prose mentioning a later chapter as a chapter heading', () => {
    const synopsis = `全局说明：第2章发生的事将在未来改变潮门归属。

普通正文仍属于全局大纲，不含 Markdown 章节标题。`

    expect(synopsisSettingSectionsForDraft(synopsis)).toBe(synopsis)
  })

  it('removes thinking residue and continue UI prompts from draft text', () => {
    const text = sanitizeDraftText(`<think>分析过程</think>

点我继续生成后续内容

林岚推开办公室的门，屏幕上的航班编号仍在闪烁。`)

    expect(text).not.toContain('<think>')
    expect(text).not.toContain('点我继续')
    expect(text).toContain('林岚推开办公室的门')
  })

  it('removes a long malformed thinking prefix before visible draft prose', () => {
    const text = sanitizeDraftText(`推理过程：${'隐藏步骤。'.repeat(61)}</think>

林岚推开办公室的门。`)

    expect(text).toBe('林岚推开办公室的门。')
  })

  it('preserves the same long refrain in two different scenes', () => {
    const refrain = '他又读了一遍石碑上的旧誓言，声音一字不差，像是在回答二十年前的自己：无论谁来到门前，我们都将为他留下一盏灯。'
    const first = `第一次仪式开始了。\n\n${refrain}`
    const second = `二十年后，他带着女儿再次站在石碑前。\n\n${refrain}`
    const manuscript = `${first}\n\n${second}`

    expect(sanitizeDraftText(manuscript)).toBe(manuscript)
    expect(composeDraftVisibleContinuation(first, second)).toBe(manuscript)
  })

  it('counts Chinese characters and English words for auto-continue thresholds', () => {
    expect(countDraftUnits('林岚\n\n 推门')).toBe(4)
    expect(countDraftUnits('林岚 walked into the room.')).toBe(6)
  })

  it('does not delete previous manuscript when a later continuation contains dangling think residue', () => {
    const previous = '林岚已经写下第一段正文。'.repeat(80)
    const text = sanitizeDraftText(`${previous}

碎片
</think>

周砚推门走进监控室。`)

    expect(text).toContain('林岚已经写下第一段正文')
    expect(text).toContain('周砚推门走进监控室')
    expect(text).not.toContain('</think>')
  })

  it('starts the previous-chapter window at a natural prose boundary', () => {
    const completeEnding = '完整事件已经结束。'.repeat(100)
    const content = `${'前'.repeat(1001)}被截断的半句。${completeEnding}`

    const ending = previousChapterEnding(content)

    expect(ending).toHaveLength(completeEnding.length)
    expect(ending).toBe(completeEnding)
  })
})

describe('built-in author-guidance prompt boundaries', () => {
  it('keeps global guidance compact and out of the chapter-outline role in both languages', () => {
    const zh = BUILTIN_PROMPTS.find(template => template.key === 'generate_global_config')
    const zhField = BUILTIN_PROMPTS.find(template => template.key === 'generate_novel_config_field')
    const en = EN_US_BUILTIN_PROMPTS.generate_global_config
    const enField = EN_US_BUILTIN_PROMPTS.generate_novel_config_field

    expect(`${zh?.content}\n${zh?.systemSuffix}`).toMatch(/globalGuidance[\s\S]*禁止逐章/u)
    expect(zhField?.systemSuffix).toMatch(/globalGuidance[\s\S]*禁止逐章/u)
    expect(`${en.content}\n${en.systemSuffix}`).toMatch(/globalGuidance[\s\S]*must not enumerate chapters/i)
    expect(en.content).toContain('no more than 600 characters')
    expect(enField.systemSuffix).toMatch(/globalGuidance[\s\S]*must not enumerate chapters/i)
  })

  it('keeps generic draft conventions subordinate to the current chapter brief', () => {
    const zhFirst = BUILTIN_PROMPTS.find(template => template.key === 'first_chapter_draft')
    const zhNext = BUILTIN_PROMPTS.find(template => template.key === 'next_chapter_draft')
    const enFirst = EN_US_BUILTIN_PROMPTS.first_chapter_draft
    const enNext = EN_US_BUILTIN_PROMPTS.next_chapter_draft

    expect(`${zhFirst?.content}\n${zhFirst?.systemSuffix}`).toContain('仅当【本章信息】明确要求时才展现主角的金手指')
    expect(zhFirst?.content).toContain('不得仅为展示信息而让角色公开说出只由其私下感知、尚未转述的内容')
    expect(zhFirst?.content).not.toContain('全部改成"角色对话 + 神态描写 + 动作互动"')
    expect(zhFirst?.content).toContain('{{chapter_info}}')
    expect(zhFirst?.content).toContain('{{global_guidance}}')
    expect(zhFirst?.systemSuffix).toContain('{{user_guidance}}')
    expect(`${zhFirst?.content}\n${zhFirst?.systemSuffix}`).not.toContain('留置一个强力钩子')
    expect(`${zhNext?.content}\n${zhNext?.systemSuffix}`).toContain('不因此成为已发生事件')
    expect(`${zhNext?.content}\n${zhNext?.systemSuffix}`).not.toContain('上述事件已经发生完毕')
    expect(`${zhNext?.content}\n${zhNext?.systemSuffix}`).not.toContain('必须卡在一个剧情的小高潮点或突发变故上')
    expect(`${enFirst.content}\n${enFirst.systemSuffix}`).toContain('only when the chapter brief explicitly requires it')
    expect(enFirst.content).toContain('Do not turn private perception into public dialogue merely to expose information')
    expect(enFirst.content).toContain('{{chapter_info}}')
    expect(enFirst.content).toContain('{{global_guidance}}')
    expect(enFirst.systemSuffix).toContain('{{user_guidance}}')
    expect(`${enNext.content}\n${enNext.systemSuffix}`).toContain('do not thereby become completed events')
    expect(`${enNext.content}\n${enNext.systemSuffix}`).not.toContain('Those events have already happened')
  })
})

function attemptReceipt(
  finishReason: LLMFinishReason,
  attempt = 1,
  reasoning = false,
): GenerationAttemptReceipt {
  const requestedOutputTokens = 4096
  return {
    model: {
      id: 'frozen-model',
      configurationRevision: 'a'.repeat(64),
      endpointFingerprint: 'b'.repeat(64),
    },
    capabilities: {
      contextWindowTokens: null,
      maxOutputTokens: 384_000,
      reasoning,
      structuredOutput: false,
      usage: false,
      source: {
        contextWindowTokens: 'unknown',
        maxOutputTokens: 'user-operational-cap',
        featureFlags: 'unknown',
      },
    },
    budget: {
      attempt,
      maxAttempts: DRAFT_GENERATION_BUDGET.maxAttempts,
      requestedOutputTokens,
      cumulativeRequestedOutputTokens: attempt * requestedOutputTokens,
      maxRequestedOutputTokens: DRAFT_GENERATION_BUDGET.maxRequestedOutputTokens,
      maxRequestedOutputTokensPerAttempt: DRAFT_GENERATION_BUDGET.maxRequestedOutputTokensPerAttempt,
      deadlineAt: Date.now() + DRAFT_GENERATION_BUDGET.deadlineMs,
    },
    finishReason,
  }
}

function outcome(
  content: string,
  finishReason: LLMFinishReason,
  attempt = 1,
  reasoning = false,
): GenerationOutcome {
  const receipt = attemptReceipt(finishReason, attempt, reasoning)
  return finishReason === 'stop'
    ? { status: 'completed', content, finishReason, receipt }
    : { status: 'incomplete', content, finishReason, receipt }
}

function fakeRuntime(
  completeAttempt: (
    attempt: number,
    task: GenerationTask,
    options?: { signal?: AbortSignal; onChunk?: (chunk: string) => void },
  ) => GenerationOutcome | Promise<GenerationOutcome>,
  // 生成前定稿对账单独记录，默认返回不可解析的输出（按无对账继续），不计入正文尝试。
  reconcileAttempt: (task: GenerationTask) => GenerationOutcome | Promise<GenerationOutcome> = () => outcome('{}', 'stop'),
) {
  let attempt = 0
  const reconcile = vi.fn(async (task: GenerationTask) => reconcileAttempt(task))
  const outline = vi.fn<(task: GenerationTask) => Promise<GenerationOutcome>>(async () => outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'))
  const complete = vi.fn(async (task: GenerationTask, options?: { signal?: AbortSignal }) => {
    attempt += 1
    return completeAttempt(attempt, task, options)
  })
  const routed = async (task: GenerationTask, options?: { signal?: AbortSignal }) => task.purpose === 'chapter-draft-reconcile'
    ? reconcile(task) : task.purpose === 'chapter-draft-short-outline' ? outline(task) : complete(task, options)
  const execute = vi.fn(async (operation: (scope: GenerationRuntimeScope) => Promise<unknown>) => operation({
    session: {
      budget: {
        maxAttempts: DRAFT_GENERATION_BUDGET.maxAttempts,
        maxRequestedOutputTokens: DRAFT_GENERATION_BUDGET.maxRequestedOutputTokens,
        maxRequestedOutputTokensPerAttempt: DRAFT_GENERATION_BUDGET.maxRequestedOutputTokensPerAttempt,
        deadlineAt: Date.now() + DRAFT_GENERATION_BUDGET.deadlineMs,
      },
      complete: routed,
    },
  }))
  const close = vi.fn().mockResolvedValue(undefined)
  const runtime = { execute, close } as unknown as GenerationRuntime
  const createRuntime = vi.fn<GenerateDraftCommandDependencies['createRuntime']>()
    .mockResolvedValue(runtime)
  return { complete, reconcile, outline, execute, close, createRuntime }
}

function fakeOutcomes(...outcomes: GenerationOutcome[]) {
  return fakeRuntime((attempt) => {
    const result = outcomes[attempt - 1]
    if (!result) throw new Error(`unexpected draft attempt ${attempt}`)
    return result
  })
}

function leaseReceipt(overrides: Partial<ModelExecutionLeaseReceipt> = {}): ModelExecutionLeaseReceipt {
  return {
    leaseId: 'draft-lease-a',
    modelId: 'model-a',
    provider: 'custom',
    protocol: 'openai',
    modelName: 'model-a-v1',
    modelRevision: 'a'.repeat(64),
    endpointFingerprint: 'b'.repeat(64),
    capabilityEvidence: {
      source: {
        contextWindowTokens: 'verified-provider-preset',
        maxOutputTokens: 'verified-provider-preset',
        featureFlags: 'verified-provider-preset',
      },
      subjectFingerprint: 'c'.repeat(64),
      contextWindowTokens: 384_000,
      maxOutputTokens: 384_000,
      reasoning: false,
      structuredOutput: false,
      usage: true,
    },
    createdAt: Date.now(),
    expiresAt: Date.now() + 30 * 60_000,
    ...overrides,
  }
}

// 只钉住共享合同的行为锚点和接线，避免复制整段生产提示词。
const FINALIZED_FACT_PRECEDENCE = {
  'zh-CN': {
    heading: '【本章执行合同】',
    unresolved: '定稿只发现疑点、提出猜测或写明待核实时，不能把某一解释、原因或哪一方出错写成已确认事实',
    verification: '本章可以通过新线索和调查推进并解决疑点',
    planDecision: '人物的等待、暂停或撤回是当时的计划状态，不是作者禁令',
    supportedDecision: '本章可以先写出人物基于既有事实作出的新决定、理由及连续性依据',
    authorBoundary: '不能违反作者明确禁令、必需呈现或既成事实',
    noRetroactiveExecution: '不得把已撤回、取消或被取代的计划追溯写成已执行',
    newAction: '作者或本章蓝图要求在本章发生的事件，必须在本章通过具体行动及其实际后果发生；复述、确认或记账前章已发生的结果不能替代本章要求发生的动作或结果',
    actionConsistency: '付款、收回、失去等状态改变必须按事件先后写清',
    timeRuleStart: '本章紧接上一章结尾：作者没有写明跨日或时间间隔时，视为同一天内的紧接发展',
    timeRuleEnd: '则写“昨晚”“昨天傍晚”）。',
    lengthContract: '【本章篇幅合同】',
  },
  'en-US': {
    heading: '[Current-chapter execution contract]',
    unresolved: 'do not present an explanation, cause, or which side is wrong as confirmed',
    verification: 'This chapter may pursue new clues and resolve the question',
    planDecision: "Characters' waiting, paused, or withdrawn plans describe their prior intention, not an author prohibition",
    supportedDecision: "this chapter may first show a new decision grounded in established facts, the character's reason, and continuity evidence",
    authorBoundary: 'without violating explicit author prohibitions, required on-page events, or completed facts',
    noRetroactiveExecution: 'never retroactively portray a withdrawn, cancelled, or superseded plan as executed',
    newAction: 'Events required by the author or this chapter blueprint to happen in this chapter must happen through concrete action and actual consequence here; merely repeating, confirming, or accounting for an outcome already completed in an earlier chapter cannot replace the action or outcome required in this chapter',
    actionConsistency: 'Keep the order and result of paying, recovering, or losing money or property consistent',
    timeRuleStart: "This chapter follows directly on the previous chapter's ending: when the author states no day change or time gap",
    timeRuleEnd: '"earlier this evening"; if it says "evening" and this chapter is "the next morning", write "last night" or "yesterday evening").',
    lengthContract: '[Chapter length contract]',
  },
} as const

describe('GenerateDraftCommand generation runtime boundary', () => {
  const projectPath = 'C:\\novels\\generation-runtime'
  const editorState = useEditorStore.getState()

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    clearProjectCustomPrompts()
    useProjectStore.setState({ currentProject: null })
    useEditorStore.setState(editorState, true)
  })

  function setup(options: {
    runtime: Pick<ReturnType<typeof fakeRuntime>, 'createRuntime' | 'complete' | 'execute' | 'close'>
    mainDefault?: boolean
    resumeHandle?: MainGenerationRunHandle
    batchId?: string
    wordsPerChapter?: number
    wordsTarget?: number
    premise?: string
    charactersArch?: string
    worldbuilding?: string
    synopsis?: string
    blueprints?: Array<{ chapterNumber: number; title: string; keyEvents: string }>
    userGuidance?: string
    globalGuidance?: string
    writingStyle?: string
    referenceWorks?: string
    coreOutline?: string
    worldSetting?: string
    goldenFinger?: string
    protagonistProfile?: string
    writingLanguage?: 'zh-CN' | 'en-US'
    uiLocale?: 'zh-CN' | 'en-US'
    chapterNumber?: number
    /** 本章标题；缺省按章号取固定值。传空串 = 无标题章节（用于锁「不渲染空书名号」）。 */
    chapterTitle?: string
    /**
     * 章节定位（`blueprints.role` 的自由文本）。
     * 默认保持 '开端'（不在七档内）⇒ 既有用例全部走「认不出 → 零字节」路径，
     * 不会因新增的【本章叙事定位】块而改变既有断言。
     */
    role?: string
    characters?: string[]
    characterAliases?: Array<{ name: string; characterId: string }>
    continuity?: Array<{
      draftId: number
      currentFinalizedDraftId?: number
      chapterNumber: number
      chapterTitle: string
      chapterNotes: string
      sourceStatus?: 'current' | 'stale' | 'legacy'
      facts?: Array<{
        category: 'character-state' | 'timeline' | 'open-thread' | 'plot'
        entities: string[]
        statement: string
        sourceChapter: number
        evidence: string
      }>
    }>
    continuitySourceContents?: Record<number, string>
    invalidContinuitySourceIds?: number[]
    narrativeThreads?: NarrativeThreadView[]
    /** P1-1：作者登记的关键物品（谁拿着什么）。缺省空 = 本项目还没登记。 */
    keyItems?: KeyItemDefinition[]
    /** P1-1 期 2：作者登记的周期事件（制度）。缺省空 = 本项目还没登记。 */
    cadences?: InstitutionCadence[]
    /** P1-1 期 3：作者登记的知情关系（谁知道什么）。缺省空 = 本项目还没登记。 */
    knowledgeStates?: KnowledgeStateDefinition[]
    /** P1-1 期 4：作者登记的能力规则（本书级）。缺省空 = 本项目还没登记。 */
    abilities?: PowerAbilityDefinition[]
    /** P1-2：上一卷交接单。缺省 null = 本章之前没有任何卷结束（第 1 章必然如此）。 */
    volumeHandoff?: VolumeHandoffDefinition | null
    /** P0-1：哪些章判定为「前提已变」。缺省空 = 正常路径（阻断用例显式给值）。 */
    staleChapters?: number[]
    previousFinalizedContent?: string
    selectedCandidateDrafts?: Array<{
      chapterNumber: number
      draftId: number
      version: number
      content: string
      required?: boolean
    }>
    knowledgeResults?: Array<{ text: string; score: number; fileName: string }>
    keyEvents?: string
    suspenseHook?: string
    knowledgeQueryHint?: string
    /** v7 平台节奏画像原始值（`qidian` | `fanqie` | 自定义文本 | `''`）。缺省 = 中性。 */
    rhythmProfile?: string
    characterCards?: Array<{
      name: string
      role: string
      currentState: Record<string, unknown>
      [key: string]: unknown
    }>
    sourceDraft?: { id: number; version: number }
    customDraftTemplate?: typeof BUILTIN_PROMPTS[number]
    /**
     * CARD-1205：AI 味扫描日志通道（`generation:record-slop-scan`）的行为。
     * 缺省成功回执 —— 既有用例都会走到这条旁路，缺省抛错会让它们凭空多一行失败日志。
     */
    slopScanLog?: 'ok' | 'throw' | 'fail'
  }) {
    let recoveryCandidateSequence = 0
    // 夹具仍以文本声明关键事件；IPC 模拟返回领域形态（结构化清单），与真实 repository 一致。
    const normalizedBlueprints = () => (options.blueprints ?? []).map(blueprint => ({
      ...blueprint,
      keyEvents: normalizeKeyEvents(blueprint.keyEvents, { chapterNumber: blueprint.chapterNumber }),
    }))
    const invoke = vi.fn(async (channel: string, ...args: unknown[]): Promise<unknown> => {
      if (channel === 'prompt:load-global') return { templates: [], diagnostics: [] }
      if (channel === 'fs:check-exists' && String(args[0]).endsWith('/.ai-novel/prompts')) return Boolean(options.customDraftTemplate)
      if (channel === 'fs:list-dir' && options.customDraftTemplate) return [{
        isDir: false,
        name: `${options.customDraftTemplate.key}.${options.customDraftTemplate.writingLanguage}.json`,
        path: `${projectPath}/.ai-novel/prompts/${options.customDraftTemplate.key}.${options.customDraftTemplate.writingLanguage}.json`,
      }]
      if (channel === 'fs:read-file' && options.customDraftTemplate) return {
        success: true, content: JSON.stringify(options.customDraftTemplate),
      }
      if (channel === 'db:project-core-get') {
        return {
          premise: options.premise ?? '故事前提',
          charactersArch: options.charactersArch ?? '',
          worldbuilding: options.worldbuilding ?? '',
          synopsis: options.synopsis ?? '',
          rhythmProfile: options.rhythmProfile ?? '',
        }
      }
      if (channel === 'db:blueprint-get-all') return normalizedBlueprints()
      if (channel === 'db:blueprint-get') {
        return normalizedBlueprints().find(blueprint => blueprint.chapterNumber === args[0]) ?? null
      }
      if (channel === 'db:continuity-list-before') return options.continuity ?? []
      if (channel === 'db:continuity-read-source') {
        const draftId = Number(args[0])
        if (options.invalidContinuitySourceIds?.includes(draftId)) return { status: 'invalid' }
        const content = options.continuitySourceContents?.[draftId]
        if (content) {
          const projection = options.continuity?.find(item => item.draftId === draftId)
          return {
            status: 'valid',
            snapshot: {
              source: {
                draftId,
                finalizationId: `finalization-${draftId}`,
                chapterNumber: projection?.chapterNumber ?? 1,
                contentHash: createHash('sha256').update(content, 'utf8').digest('hex'),
              },
              projectionGeneration: 0,
              chapterTitle: projection?.chapterTitle ?? '',
              content,
            },
          }
        }
        const projection = options.continuity?.find(item => item.draftId === draftId)
        if (!projection) {
          return options.previousFinalizedContent && draftId === 77
            ? {
                status: 'legacy',
                draftId,
                chapterNumber: (options.chapterNumber ?? 1) - 1,
                chapterTitle: '',
                content: options.previousFinalizedContent,
              }
            : { status: 'invalid' }
        }
        return {
          status: 'legacy',
          draftId,
          chapterNumber: projection.chapterNumber,
          chapterTitle: projection.chapterTitle,
          content: options.previousFinalizedContent
            && projection.chapterNumber === (options.chapterNumber ?? 1) - 1
            ? options.previousFinalizedContent
            : projection.facts?.map(fact => fact.evidence).join('\n\n') ?? '',
        }
      }
      if (channel === 'db:narrative-thread-list-relevant') return options.narrativeThreads ?? []
      if (channel === 'db:draft-get-finalized') {
        return options.previousFinalizedContent ? { id: 77 } : null
      }
      if (channel === 'db:draft-get-full') {
        const draftId = Number(args[0])
        const projection = options.continuity?.find(item => item.draftId === draftId)
        if (projection) {
          return {
            id: draftId,
            content: options.previousFinalizedContent && projection.chapterNumber === (options.chapterNumber ?? 1) - 1
              ? options.previousFinalizedContent
              : projection.facts?.map(fact => fact.evidence).join('\n\n') ?? '',
          }
        }
        return options.previousFinalizedContent && draftId === 77
          ? { id: 77, content: options.previousFinalizedContent }
          : null
      }
      if (channel === 'generation:prepare-draft-context') return {
        preparationId: '合成准备', selectedDrafts: (options.selectedCandidateDrafts ?? []).map(candidate => ({
          chapterNumber: candidate.chapterNumber, draftId: candidate.draftId,
          version: candidate.version, content: candidate.content,
        })),
        knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent',
          query: (args[0] as { query: string }).query, topK: 5, canonicalRevision: null, documentsRevision: null,
          items: options.knowledgeResults ?? [] },
      }
      if (channel === 'kb:search-writing-context') return options.knowledgeResults ?? []
      if (channel === 'db:character-get-all') return options.characterCards ?? []
      if (channel === 'db:character-roster-read') return {
        status: 'ready',
        entries: options.characterCards ?? [],
        aliases: options.characterAliases ?? [],
      }
      if (channel === 'db:draft-get-latest') return options.sourceDraft ?? null
      if (channel === 'fs:list-dir') return []
      if (channel === 'db:draft-next-version') return 1
      if (channel === 'db:draft-create') return { success: true, id: 1 }
      if (channel === 'db:recovery-candidate-record') {
        recoveryCandidateSequence += 1
        return {
          success: true,
          candidate: {
            ...(args[0] as Record<string, unknown>),
            candidateId: `candidate-${recoveryCandidateSequence}`,
          },
        } as { success: boolean; candidate?: { candidateId: string }; error?: string }
      }
      // P0-1 期 2 加了「前章前提已变则拒绝写下一章」的闸门，本文件的用例测的都是正常路径，
      // 所以默认回答「没有任何章处于 stale」。要测阻断请另写用例覆盖该通道。
      if (channel === 'db:chapter-staleness-list') {
        return {
          success: true,
          chapters: (options.staleChapters ?? []).map(chapterNumber => ({
            chapterNumber,
            state: 'stale' as const,
            snapshotGeneration: 0,
            staleFromChapter: chapterNumber,
          })),
        }
      }
      // P1-1：关键物品每章都会读（第 1 章也可能一开场就有一把刀），缺省给空表。
      if (channel === 'db:key-items-list') return { success: true, items: options.keyItems ?? [] }
      // P1-1 期 2：制度同样每章都会读（第 1 章也可能一开场就是送账日），缺省给空表。
      if (channel === 'db:cadences-list') return { success: true, cadences: options.cadences ?? [] }
      if (channel === 'db:knowledge-list') return { success: true, entries: options.knowledgeStates ?? [] }
      // P1-1 期 4：能力同样每章都会读（第 1 章也可能一开场就有金手指）。
      if (channel === 'db:abilities-list') return { success: true, abilities: options.abilities ?? [] }
      // P1-2：交接单每章都会问一次（续写轮、压缩轮也问）。缺省 null = 没有上一卷。
      if (channel === 'db:volume-handoffs-before') return { success: true, entry: options.volumeHandoff ?? null }
      // CARD-1205：AI 味扫描日志（旁路）。缺省成功回执，要测失败用 `slopScanLog`。
      if (channel === 'generation:record-slop-scan') {
        if (options.slopScanLog === 'throw') throw new Error('synthetic slop log failure')
        if (options.slopScanLog === 'fail') return { success: false, written: 0, writtenHigh: 0 }
        const request = args[0] as { entries: unknown[]; high: unknown[] }
        return { success: true, written: request.entries.length, writtenHigh: request.high.length }
      }
      // SLOP-SUMMARY：每章一行摘要（旁路）。缺省成功回执，与上面逐条日志同风格。
      if (channel === 'generation:record-slop-summary') return { success: true, written: 1 }
      throw new Error(`unexpected IPC: ${channel}`)
    })
    vi.stubGlobal('window', {
      aiNovelAPI: {
        invoke,
        on: vi.fn(() => () => {}),
        once: vi.fn(),
        send: vi.fn(),
        setZoomLevel: vi.fn(),
        setZoomFactor: vi.fn(),
        getZoomLevel: vi.fn(),
      },
    })
    useProjectStore.setState({
      currentProject: {
        id: 'generation-runtime',
        name: 'generation-runtime',
        path: projectPath,
        sessionLease: 'lease-generation-runtime',
        novelConfig: {
          writingLanguage: options.writingLanguage ?? 'zh-CN',
          totalChapters: 10,
          wordsPerChapter: options.wordsPerChapter ?? 5000,
          globalGuidance: options.globalGuidance,
          writingStyle: options.writingStyle,
          referenceWorks: options.referenceWorks,
          coreOutline: options.coreOutline,
          worldSetting: options.worldSetting,
          goldenFinger: options.goldenFinger,
          protagonistProfile: options.protagonistProfile,
        },
      } as never,
      refreshFileTree: vi.fn().mockResolvedValue(undefined),
    })
    const context: WorkflowContext = {
      runId: 'draft-generation-runtime',
      projectPath,
      projectSession: {
        projectId: 'generation-runtime',
        leaseId: 'lease-generation-runtime',
        projectPath,
      },
      data: {},
      cancelled: false,
      writingLanguage: options.writingLanguage ?? 'zh-CN',
      uiLocale: options.uiLocale ?? 'zh-CN',
    } as WorkflowContext
    const callbacks: StepCallbacks = {
      log: vi.fn(),
      setProgress: vi.fn(),
      appendText: vi.fn(),
      replaceText: vi.fn(),
    }
    const command = new GenerateDraftCommand({
      projectPath,
      chapterNumber: options.chapterNumber ?? 1,
      title: options.chapterTitle ?? (options.chapterNumber === 2 ? 'Chapter Two' : '第一章'),
      role: options.role ?? '开端',
      purpose: '建立冲突',
      keyEvents: normalizeKeyEvents(options.keyEvents ?? '开端', { chapterNumber: options.chapterNumber ?? 1 }),
      suspenseHook: options.suspenseHook,
      characters: options.characters ?? [],
      wordsTarget: options.wordsTarget,
      userGuidance: options.userGuidance,
      knowledgeQueryHint: options.knowledgeQueryHint,
    }, {
      ...(options.mainDefault ? {} : { dependencies: { createRuntime: options.runtime.createRuntime } }),
      resumeHandle: options.resumeHandle,
      batchId: options.batchId,
      selectedCandidateDrafts: options.selectedCandidateDrafts,
    })
    return { invoke, context, callbacks, command }
  }

  function expectNoDraftPersistence(invoke: ReturnType<typeof vi.fn>): void {
    expect(invoke).not.toHaveBeenCalledWith('db:draft-next-version', expect.anything(), expect.anything())
    expect(invoke).not.toHaveBeenCalledWith('db:draft-create', expect.anything(), expect.anything())
  }

  it.each([
    ['renamed', [], ['AUTHOR_PROFILE_SENTINEL'], []],
    ['reused', [{ name: '旧名', characterId: 'stable-b', role: 'supporting', personality: 'WRONG_PROFILE', currentState: {} }], [], ['AUTHOR_PROFILE_SENTINEL', 'WRONG_PROFILE']],
  ] as const)('maps an old blueprint name through aliases and never injects a reused name: %s', async (_case, extraCards, injected, absent) => {
    const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
    const f = setup({ runtime, wordsTarget: 500, characters: ['旧名'],
      characterCards: [{ name: '新名', characterId: 'stable-a', role: 'protagonist', personality: 'AUTHOR_PROFILE_SENTINEL', currentState: {} }, ...extraCards],
      characterAliases: [{ name: '旧名', characterId: 'stable-a' }] })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
    const prompt = runtime.complete.mock.calls[0]![0].messages.map(message => message.content).join('\n')
    for (const sentinel of injected) expect(prompt).toContain(sentinel)
    for (const sentinel of absent) expect(prompt).not.toContain(sentinel)
  })

  it('injects every current character sharing a blueprint name', async () => {
    const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
    const f = setup({ runtime, wordsTarget: 500, characters: ['沈砺'],
      characterCards: [{ name: '沈砺', characterId: 'stable-a', role: 'protagonist', personality: 'NORTH_GUARD', currentState: {} },
        { name: '沈砺', characterId: 'stable-b', role: 'supporting', personality: 'SOUTH_HEALER', currentState: {} }],
      characterAliases: [{ name: '沈砺', characterId: 'stable-a' }, { name: '沈砺', characterId: 'stable-b' }] })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
    const prompt = runtime.complete.mock.calls[0]![0].messages.map(message => message.content).join('\n')
    expect(prompt).toContain('NORTH_GUARD')
    expect(prompt).toContain('SOUTH_HEALER')
  })

  it('warns softly when a blueprint names a character with no roster card', async () => {
    const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
    const f = setup({
      runtime, wordsTarget: 500, characters: ['沈舟', '老猫'],
      characterCards: [
        { name: '沈舟', characterId: 'stable-a', role: 'protagonist', personality: 'AUTHOR_PROFILE', currentState: {} },
      ],
    })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

    // 有卡的角色照常注入。
    const prompt = runtime.complete.mock.calls[0]![0].messages.map(message => message.content).join('\n')
    expect(prompt).toContain('AUTHOR_PROFILE')
    // 无卡的角色给出软提示，且明确指出是哪个角色。
    expect(f.callbacks.log).toHaveBeenCalledWith(expect.stringContaining('老猫'))
    expect(f.callbacks.log).toHaveBeenCalledWith(expect.stringContaining('没有卡片'))
  })

  it('does not warn when every named character has a roster card', async () => {
    const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
    const f = setup({
      runtime, wordsTarget: 500, characters: ['沈舟'],
      characterCards: [
        { name: '沈舟', characterId: 'stable-a', role: 'protagonist', personality: 'AUTHOR_PROFILE', currentState: {} },
      ],
    })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

    const logged = vi.mocked(f.callbacks.log).mock.calls.flat().join('\n')
    expect(logged).not.toContain('没有卡片')
  })

  it('logs requested output, estimated input, and reservation as distinct quantities', async () => {
    const base = outcome('本章正文。'.repeat(125), 'stop')
    // 给收据补上真实的 promptBudget：reservedOutputTokens 远大于本次请求时，
    // 旧文案会把它写成「租约请求上限」，正是用户误以为要生成 6.5 万 token 的来源。
    const withBudget: GenerationOutcome = {
      ...base,
      receipt: {
        ...base.receipt,
        budget: { ...base.receipt.budget, requestedOutputTokens: 1712 },
        promptBudget: {
          totalUtf8Bytes: 20_013,
          limitUtf8Bytes: 200_000,
          contextWindowTokens: null,
          estimatedInputTokens: 51_432,
          reservedOutputTokens: 65_536,
          sections: [],
          modelId: 'frozen-model',
          errorCode: 'OK',
        },
      },
    }
    const runtime = fakeOutcomes(withBudget)
    const f = setup({ runtime, wordsTarget: 500 })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

    const logged = vi.mocked(f.callbacks.log).mock.calls.flat().join('\n')
    // 四个量必须各自独立可见，且数值不得混淆。
    expect(logged).toContain('本次请求输出 1712 Tokens')
    expect(logged).toContain('输入估算上界 51432 Tokens')
    expect(logged).toContain('单次预留上限 65536')
    expect(logged).toContain('本工作流累计请求')
    // 旧的误导性措辞必须消失。
    expect(logged).not.toContain('租约请求上限')
  })

  it('still logs a clarified budget line when the receipt carries no prompt budget', async () => {
    const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
    const f = setup({ runtime, wordsTarget: 500 })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

    const logged = vi.mocked(f.callbacks.log).mock.calls.flat().join('\n')
    expect(logged).toContain('本次请求输出')
    expect(logged).toContain('单次预留上限')
    expect(logged).toContain('本工作流累计请求')
    expect(logged).not.toContain('租约请求上限')
  })

  it.each([{ target: 900, edit: false }, { target: 2000, edit: false }, { target: 3000, edit: false }, { target: 900, edit: true }])('真实默认 facade 字数 $target，作者改稿 $edit，仅main组合与原子保存', async ({ target, edit }) => {
    const legacy = fakeOutcomes()
    const f = setup({ runtime: legacy, wordsTarget: target, mainDefault: true })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = { projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId, rootActionId: '合成根', runId: '合成正文' }
    const raw = `<think>推理不可成为正文</think>${'潮'.repeat(target)}。`
    const text = sanitizeDraftText(raw)
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        if (edit) useProjectStore.setState(state => ({ currentProject: { ...state.currentProject!,
          novelConfig: { ...state.currentProject!.novelConfig, worldSetting: '作者刚补写的世界设定' } } }))
        const result = outcome(raw, 'stop')
        result.receipt.visibleArtifact = { artifactId: '正文片', attemptId: '物理请求', revision: 1, textHash: hash(raw) }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        expect(args.slice(0, 4)).toEqual([handle, ['正文片'], hash(text), DRAFT_VISIBLE_TEXT_VERSION])
        return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds: ['正文片'], text, textHash: hash(text), sources: [] }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 17, version: 2, content: text, contentHash: hash(text) }
      return original(channel, ...args)
    })
    if (edit) {
      await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).rejects.toThrow('GENERATION_DRAFT_AUTHOR_CONFIG_CHANGED')
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:commit-draft')).toBe(false)
      expect(f.callbacks.replaceText).toHaveBeenLastCalledWith(text)
    } else await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).resolves.toBe(text)
    expect(legacy.createRuntime).not.toHaveBeenCalled()
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')).toHaveLength(2)
    // D13 裁定 2=A：mainOwned 失败也留候选。旧断言钉死「不落候选」，按新契约同向收紧为「断言落候选」——
    // 不进草稿库、但候选要落盘且带得住失败码。
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'db:draft-create' || channel === 'db:draft-next-version')).toBe(false)
    const candidates = f.invoke.mock.calls.filter(([channel]) => channel === 'db:recovery-candidate-record')
    if (edit) {
      expect(candidates).toHaveLength(1)
      expect(candidates[0]?.[1]).toEqual(expect.objectContaining({
        visibleText: text,
        failureCode: 'DRAFT_AUTHOR_CONFIG_CHANGED',
      }))
    } else expect(candidates).toHaveLength(0)
  })

  it.each([false, true])('composes the overlength replacement through main and propagates ACK errors: %s', async ackFails => {
    const legacy = fakeOutcomes()
    const f = setup({ runtime: legacy, wordsTarget: 1000, wordsPerChapter: 1000, mainDefault: true })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = { projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId, rootActionId: '压缩根', runId: '压缩正文' }
    const draft = `${'长'.repeat(1400)}。`
    const condensed = `${'缩'.repeat(1350)}。`
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        const condense = (args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-condense'
        const text = condense ? condensed : draft
        const result = outcome(text, 'stop')
        result.receipt.visibleArtifact = { artifactId: condense ? '压缩片' : '原片', attemptId: condense ? '压缩请求' : '原请求', revision: 1, textHash: hash(text) }
        return { outcome: result, run: { ...view, artifacts: [{ ...handle, ...result.receipt.visibleArtifact,
          text, durableRevision: 1, status: 'completed' }] } }
      }
      if (channel === 'generation:compose-visible') {
        const ids = args[1] as string[]
        if (ids.length === 2 && ackFails) throw new Error('GENERATION_COMPOSITION_RECEIPT_MISMATCH')
        const text = ids.length === 1 ? draft : condensed
        expect(args[2]).toBe(hash(text))
        return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds: ids, text, textHash: hash(text), sources: [] }
      }
      if (channel === 'generation:commit-draft') {
        expect((args[0] as { expectedCompositionHash: string }).expectedCompositionHash).toBe(hash(condensed))
        return { success: true, id: 21, version: 1, content: condensed, contentHash: hash(condensed) }
      }
      if (channel === 'generation:pause') throw new Error('unexpected pause')
      return original(channel, ...args)
    })

    const result = f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
    if (ackFails) {
      await expect(result).rejects.toThrow('GENERATION_COMPOSITION_RECEIPT_MISMATCH')
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:commit-draft')).toBe(false)
    } else await expect(result).resolves.toBe(condensed)

    expect(f.callbacks.replaceText).toHaveBeenCalledWith(condensed)
    expect(vi.mocked(f.callbacks.replaceText!).mock.calls.some(([text]) => text.startsWith(draft) && text.includes(condensed))).toBe(false)
    expect(legacy.createRuntime).not.toHaveBeenCalled()
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:compose-visible').map(([, , ids]) => ids))
      .toEqual([['原片'], ['原片', '压缩片']])
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')).toHaveLength(3)
    // D13 裁定 2=A：ACK 失败的 mainOwned 批次也留候选，且失败码要随候选一起保住。
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'db:draft-create')).toBe(false)
    const candidates = f.invoke.mock.calls.filter(([channel]) => channel === 'db:recovery-candidate-record')
    if (ackFails) {
      expect(candidates).toHaveLength(1)
      expect(candidates[0]?.[1]).toEqual(expect.objectContaining({
        failureCode: 'GENERATION_COMPOSITION_RECEIPT_MISMATCH',
        visibleText: vi.mocked(f.callbacks.replaceText!).mock.calls.at(-1)?.[0],
      }))
    } else expect(candidates).toHaveLength(0)
  })

  // D13 §5.2/§5.4：主进程在 compose 里抛的失败码跨 IPC 只剩 message，
  // 命令层必须用 safeProtocolCode 把码捞回来，并带着码把候选落盘。
  it('keeps the compose failure code across IPC and records the candidate', async () => {
    const legacy = fakeOutcomes()
    const f = setup({
      runtime: legacy,
      chapterNumber: 2,
      previousFinalizedContent: '港'.repeat(400),
      wordsTarget: 1000,
      wordsPerChapter: 1000,
      mainDefault: true,
    })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = {
      projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId,
      rootActionId: '无进展根',
      runId: '无进展正文',
    }
    const draft = `${'潮'.repeat(120)}。`
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = {
      handle,
      status: 'running',
      nonReplayable: false,
      artifacts: [],
      budget: {
        maxAttempts: 32,
        maxRequestedOutputTokens: 2000000,
        maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000,
      },
    }
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        const purpose = (args[0] as { task: GenerationTask }).task.purpose
        if (purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：等潮；前驱：船已靠岸；行动与结果：本章等到潮水；结尾：保留原约束。', 'stop'), run: view }
        // 首稿与续写都吐同一份文本：合并不出增长，正文一个字没变。
        const result = outcome(draft, 'stop')
        result.receipt.visibleArtifact = {
          artifactId: purpose === 'chapter-draft' ? '首稿片' : '续写片',
          attemptId: purpose === 'chapter-draft' ? '首稿请求' : '续写请求',
          revision: 1,
          textHash: hash(draft),
        }
        return {
          outcome: result,
          run: { ...view, artifacts: [{ ...handle, ...result.receipt.visibleArtifact, text: draft, durableRevision: 1, status: 'completed' }] },
        }
      }
      if (channel === 'generation:compose-visible') {
        const ids = args[1] as string[]
        if (ids.length === 1)
          return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds: ids, text: draft, textHash: hash(draft), sources: [] }
        // 与 generation-run-repository.ts 里 fail(...) 跨 IPC 的现场同形：只剩 message。
        throw new Error("Error invoking remote method 'generation:compose-visible': Error: GENERATION_COMPOSITION_NO_PROGRESS")
      }
      if (channel === 'generation:commit-draft') throw new Error('unexpected commit')
      return original(channel, ...args)
    })

    const error = await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
      .then(() => null, (reason: unknown) => reason as { code?: string; message?: string })
    expect(error?.message).toContain('GENERATION_COMPOSITION_NO_PROGRESS')
    expect(error?.code).toBe('GENERATION_COMPOSITION_NO_PROGRESS')
    const candidates = f.invoke.mock.calls.filter(([channel]) => channel === 'db:recovery-candidate-record')
    expect(candidates).toHaveLength(1)
    expect(candidates[0]?.[1]).toEqual(expect.objectContaining({
      visibleText: draft,
      failureCode: 'GENERATION_COMPOSITION_NO_PROGRESS',
      chapterNumber: 2,
    }))
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'db:draft-create')).toBe(false)
  })

  it('still rejects previous-chapter replay in an over-limit main-owned draft', async () => {
    const legacy = fakeOutcomes()
    const replayedEnding = '潮'.repeat(500)
    const f = setup({
      runtime: legacy,
      chapterNumber: 2,
      previousFinalizedContent: replayedEnding,
      wordsTarget: 2000,
      wordsPerChapter: 2000,
      mainDefault: true,
    })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = {
      projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId,
      rootActionId: '超长根',
      runId: '超长正文',
    }
    const text = `${replayedEnding}${'灯'.repeat(2101)}`
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = {
      handle,
      status: 'running',
      nonReplayable: false,
      artifacts: [],
      budget: {
        maxAttempts: 32,
        maxRequestedOutputTokens: 2000000,
        maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000,
      },
    }
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        const condense = (args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-condense'
        const result = outcome(text, 'stop')
        result.receipt.visibleArtifact = {
          artifactId: condense ? '压缩正文片' : '超长正文片',
          attemptId: condense ? '压缩物理请求' : '超长物理请求',
          revision: 1,
          textHash: hash(text),
        }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        return {
          algorithm: DRAFT_VISIBLE_TEXT_VERSION,
          artifactIds: args[1],
          text,
          textHash: hash(text),
          sources: [],
        }
      }
      if (channel === 'generation:pause') return { ...view, status: 'paused' }
      if (channel === 'generation:commit-draft') throw new Error('unexpected commit')
      return original(channel, ...args)
    })

    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }))
      .rejects.toThrow('大段重演')

    expect(legacy.createRuntime).not.toHaveBeenCalled()
    const executed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')
    // 新 run 直接生成正文，唯一压缩仍使用同一 run。
    // D12：首稿命中「开头重演」后本卡会带原因整章重写一次，故正文请求出现两次；压缩仍只一次。
    expect(executed.map(([, request]) => (request as { task: GenerationTask }).task.purpose))
      .toEqual(['chapter-draft-short-outline', 'chapter-draft', 'chapter-draft-no-progress-recovery', 'chapter-draft-condense'])
    const rewriteRequest = (executed[2]?.[1] as { task: GenerationTask }).task
    // 主进程只放行首稿之外的三种变体 purpose（main-generation-owner.ts:607），重写必须落在其中一种。
    expect(rewriteRequest.purpose).toBe('chapter-draft-no-progress-recovery')
    expect(rewriteRequest.messages.at(-1)?.content).toContain('【修正说明】')
    expect(rewriteRequest.messages.at(-1)?.content).toContain('不得复述、确认或回放上一章已经发生的事件')
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:compose-visible')).toHaveLength(2)
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:pause')).toBe(false)
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:commit-draft')).toBe(false)
    // D13 裁定 2=A：mainOwned 失败也留候选。旧断言「不落候选」按新契约同向收紧为
    // 「断言落候选」：可见正文与失败码一起落盘，草稿库仍不进。
    const candidates = f.invoke.mock.calls.filter(([channel]) => channel === 'db:recovery-candidate-record')
    expect(candidates).toHaveLength(1)
    expect(candidates[0]?.[1]).toEqual(expect.objectContaining({
      visibleText: text,
      failureCode: 'DRAFT_PREVIOUS_ENDING_REPLAY',
    }))
    expect(f.callbacks.replaceText).toHaveBeenLastCalledWith(text)
  })

  it('rewrites the chapter once with the reason attached when the first draft replays the previous ending', async () => {
    const legacy = fakeOutcomes()
    const replayedEnding = '潮'.repeat(500)
    const f = setup({
      runtime: legacy,
      chapterNumber: 2,
      previousFinalizedContent: replayedEnding,
      wordsTarget: 2000,
      wordsPerChapter: 2000,
      mainDefault: true,
    })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = {
      projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId,
      rootActionId: '重演根',
      runId: '重演正文',
    }
    const replayText = `${replayedEnding}${'灯'.repeat(1500)}`
    const cleanText = '灯'.repeat(2000)
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = {
      handle,
      status: 'running',
      nonReplayable: false,
      artifacts: [],
      budget: {
        maxAttempts: 32,
        maxRequestedOutputTokens: 2000000,
        maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000,
      },
    }
    const draftTexts = [replayText, cleanText]
    let draftAttempts = 0
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        const task = (args[0] as { task: GenerationTask }).task
        if (task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        const chosen = draftTexts[Math.min(draftAttempts, draftTexts.length - 1)]!
        draftAttempts += 1
        const result = outcome(chosen, 'stop')
        result.receipt.visibleArtifact = {
          artifactId: draftAttempts === 1 ? '首稿片' : '重写片',
          attemptId: draftAttempts === 1 ? '首稿物理请求' : '重写物理请求',
          revision: 1,
          textHash: hash(chosen),
        }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        const artifactIds = (args.find((item) => Array.isArray(item)) ?? []) as string[]
        const composed = artifactIds.includes('重写片') ? cleanText : replayText
        return {
          algorithm: DRAFT_VISIBLE_TEXT_VERSION,
          artifactIds,
          text: composed,
          textHash: hash(composed),
          sources: [],
        }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 21, version: 1, content: cleanText, contentHash: hash(cleanText) }
      if (channel === 'generation:pause') return { ...view, status: 'paused' }
      return original(channel, ...args)
    })

    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }))
      .resolves.toBe(cleanText)

    const executed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')
    // 短细纲 → 首稿（重演）→ 带原因重写；重写稿在限内，不再走压缩。
    expect(executed.map(([, request]) => (request as { task: GenerationTask }).task.purpose))
      .toEqual(['chapter-draft-short-outline', 'chapter-draft', 'chapter-draft-no-progress-recovery'])
    const rewriteRequest = (executed[2]?.[1] as { task: GenerationTask }).task
    expect(rewriteRequest.messages.at(-1)?.content).toContain('【修正说明】')
    expect(rewriteRequest.messages.at(-1)?.content).toContain('连续重合 1 处、共 500 字')
    // §4.2.7 子断言一：重写的 user 内容＝首稿 user 内容 ＋ "\n\n" ＋ 修正说明（整段前缀相等，不是「包含」）。
    const firstDraftUser = (executed[1]?.[1] as { task: GenerationTask }).task.messages.at(-1)?.content ?? ''
    const rewriteUser = rewriteRequest.messages.at(-1)?.content ?? ''
    expect(rewriteUser.startsWith(`${firstDraftUser}\n\n【修正说明】`)).toBe(true)
    // §4.2.7 子断言二：重写请求只多出「原因」，不夹带首稿正文——除共享前缀外，追加段里
    // 首稿任意连续 8 码元都不出现。（整段重写请求必然含上一章结尾——那是首稿 prompt 本身
    // 带入的合法上下文，故判的是追加段，不是整段。）
    const appendedToRewrite = rewriteUser.slice(firstDraftUser.length)
    const leakedWindows = Array.from({ length: Math.max(0, [...replayText].length - 7) }, (_, start) =>
      [...replayText].slice(start, start + 8).join(''))
      .filter((window) => appendedToRewrite.includes(window))
    expect(appendedToRewrite.startsWith('\n\n【修正说明】')).toBe(true)
    expect(leakedWindows).toEqual([])
    // 判据：`generation:compose-visible` 恰一次，且只含最终稿的片。
    const composed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:compose-visible')
    expect(composed).toHaveLength(1)
    expect(composed[0]?.some((item) => JSON.stringify(item) === JSON.stringify(['重写片']))).toBe(true)
    const committed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:commit-draft')
    expect(committed).toHaveLength(1)
    expect(committed[0]?.[1]).toEqual(expect.objectContaining({ expectedCompositionHash: hash(cleanText) }))
    expect(f.callbacks.log).toHaveBeenCalledWith(expect.stringContaining('开头重演上一章结尾（1 处 / 500 字）'))
  })

  it('keeps the first draft when the reasoned rewrite request itself fails', async () => {
    const legacy = fakeOutcomes()
    const replayedEnding = '潮'.repeat(500)
    const f = setup({
      runtime: legacy,
      chapterNumber: 2,
      previousFinalizedContent: replayedEnding,
      wordsTarget: 2000,
      wordsPerChapter: 2000,
      mainDefault: true,
    })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = {
      projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId,
      rootActionId: '重写失败根',
      runId: '重写失败正文',
    }
    const replayText = `${replayedEnding}${'灯'.repeat(1500)}`
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = {
      handle,
      status: 'running',
      nonReplayable: false,
      artifacts: [],
      budget: {
        maxAttempts: 32,
        maxRequestedOutputTokens: 2000000,
        maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000,
      },
    }
    let draftAttempts = 0
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        const task = (args[0] as { task: GenerationTask }).task
        if (task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        draftAttempts += 1
        // 第 2 次（带原因重写）请求本身失败：provider 报错。
        if (draftAttempts > 1) throw new Error('provider 断流')
        const result = outcome(replayText, 'stop')
        result.receipt.visibleArtifact = { artifactId: '首稿片', attemptId: '首稿物理请求', revision: 1, textHash: hash(replayText) }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        const artifactIds = (args.find((item) => Array.isArray(item)) ?? []) as string[]
        return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds, text: replayText, textHash: hash(replayText), sources: [] }
      }
      if (channel === 'generation:pause') return { ...view, status: 'paused' }
      return original(channel, ...args)
    })

    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }))
      .rejects.toThrow('已自动重写一次仍未通过')

    expect(f.callbacks.log).toHaveBeenCalledWith(expect.stringContaining('重写请求失败，沿用首稿'))
    // 首稿仍被签收：compose-visible 只有首稿那一次，没有第二次重写片。
    const composed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:compose-visible')
    expect(composed).toHaveLength(1)
    expect(composed[0]?.some((item) => JSON.stringify(item) === JSON.stringify(['首稿片']))).toBe(true)
    const candidates = f.invoke.mock.calls.filter(([channel]) => channel === 'db:recovery-candidate-record')
    expect(candidates).toHaveLength(1)
    expect(candidates[0]?.[1]).toEqual(expect.objectContaining({
      visibleText: replayText,
      failureCode: 'DRAFT_PREVIOUS_ENDING_REPLAY',
    }))
  })

  it('fails with the auto-rewrite note when the reasoned rewrite replays the previous ending again', async () => {
    const legacy = fakeOutcomes()
    const replayedEnding = '潮'.repeat(500)
    const f = setup({
      runtime: legacy,
      chapterNumber: 2,
      previousFinalizedContent: replayedEnding,
      wordsTarget: 2000,
      wordsPerChapter: 2000,
      mainDefault: true,
    })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = {
      projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId,
      rootActionId: '两度重演根',
      runId: '两度重演正文',
    }
    const replayText = `${replayedEnding}${'灯'.repeat(1500)}`
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = {
      handle,
      status: 'running',
      nonReplayable: false,
      artifacts: [],
      budget: {
        maxAttempts: 32,
        maxRequestedOutputTokens: 2000000,
        maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000,
      },
    }
    let draftAttempts = 0
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        const task = (args[0] as { task: GenerationTask }).task
        if (task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        // 首稿与带原因重写都重演上一章结尾。
        draftAttempts += 1
        const result = outcome(replayText, 'stop')
        result.receipt.visibleArtifact = {
          artifactId: draftAttempts === 1 ? '首稿片' : '重写片',
          attemptId: draftAttempts === 1 ? '首稿物理请求' : '重写物理请求',
          revision: 1,
          textHash: hash(replayText),
        }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        const artifactIds = (args.find((item) => Array.isArray(item)) ?? []) as string[]
        return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds, text: replayText, textHash: hash(replayText), sources: [] }
      }
      if (channel === 'generation:pause') return { ...view, status: 'paused' }
      if (channel === 'generation:commit-draft') throw new Error('unexpected commit')
      return original(channel, ...args)
    })

    // 第二次仍命中：不再重跑，走既有失败路径，文案带「已自动重写一次」与统计数字。
    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }))
      .rejects.toThrow('已自动重写一次仍未通过（1 处 / 500 字）')

    const executed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')
    const purposes = executed.map(([, request]) => (request as { task: GenerationTask }).task.purpose)
    // 短细纲 → 首稿 → 带原因重写：正文 purpose 恰两次，重写走主进程放行的变体 purpose。
    expect(purposes.slice(0, 3)).toEqual(['chapter-draft-short-outline', 'chapter-draft', 'chapter-draft-no-progress-recovery'])
    expect(purposes.filter(purpose => purpose === 'chapter-draft')).toHaveLength(1)
    const committed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:commit-draft')
    expect(committed).toHaveLength(0)
    const candidates = f.invoke.mock.calls.filter(([channel]) => channel === 'db:recovery-candidate-record')
    expect(candidates).toHaveLength(1)
    expect(candidates[0]?.[1]).toEqual(expect.objectContaining({ failureCode: 'DRAFT_PREVIOUS_ENDING_REPLAY' }))
  })

  it.each(['stop', 'length', 'saved-ack-lost', 'legacy-length'] as const)('默认恢复沿精确组合与 %s 终态，不重发初始正文', async (state) => {
    const finishReason = state === 'saved-ack-lost' ? 'stop' : state === 'legacy-length' ? 'length' : state
    const algorithm = state === 'legacy-length' ? 'draft-visible-v1' : DRAFT_VISIBLE_TEXT_VERSION
    const handle: MainGenerationRunHandle = { projectId: 'generation-runtime', epoch: state === 'saved-ack-lost' ? '已关闭旧会话' : 'lease-generation-runtime', rootActionId: '原根', runId: '原正文' }
    const f = setup({ runtime: fakeOutcomes(), mainDefault: true, resumeHandle: handle, wordsTarget: 900 })
    f.context.generationModelId = '合成模型'
    const seed = '潮'.repeat(state === 'saved-ack-lost' ? 1350 : finishReason === 'stop' ? 900 : 500)
    const addition = (state === 'legacy-length' ? `二十年后。\n\n${seed}\n\n` : '') + '灯'.repeat(500) + '。'
    const expected = finishReason === 'stop' ? seed : composeDraftVisibleContinuation(seed, addition, algorithm)
    const hash = (text: string) => createHash('sha256').update(text).digest('hex')
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:read') return view
      if (channel === 'generation:read-context') return { draftSave: { kind: 'absent' }, handle, operation: 'chapter-draft', chapterNumber: 1,
        authorInputs: [
          { id: 'draft:chapter-info', text: JSON.stringify({ chapterNumber: 1, title: '第一章', role: '开端', purpose: '建立冲突', characters: [], keyEvents: '开端' }) },
          { id: 'draft:author-config', text: JSON.stringify(useProjectStore.getState().currentProject!.novelConfig) },
          { id: 'draft:target-units', text: '900' },
        ], selectedDraftIds: [], selectedFinalizedDraftIds: [], selectedBlueprintChapterNumbers: [1, 2, 3, 4, 5, 6],
        knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent', query: '第一章 开端', topK: 5, canonicalRevision: null, documentsRevision: null, items: [] },
        composition: { algorithm, text: seed, textHash: hash(seed), artifactIds: ['原片'], sources: [] },
        lastCompositionFinishReason: finishReason, attemptedPurposes: ['chapter-draft'],
        ...(state === 'saved-ack-lost' ? { draftSave: { kind: 'current', receipt: { success: true, id: 18, version: 1, content: expected, contentHash: hash(expected) } } } : {}) }
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        expect((args[0] as { task: GenerationTask }).task.purpose).toBe('chapter-draft-continuation')
        const result = outcome(addition, 'stop')
        result.receipt.visibleArtifact = { artifactId: '续片', attemptId: '续请求', revision: 1, textHash: hash(addition) }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        expect(args[1]).toEqual(['原片', '续片'])
        expect(args[2]).toBe(hash(expected))
        expect(args[3]).toBe(algorithm)
        return { algorithm, artifactIds: ['原片', '续片'], text: expected, textHash: hash(expected), sources: [] }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 18, version: 1, content: expected, contentHash: hash(expected) }
      return original(channel, ...args)
    })
    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).resolves.toBe(expected)
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')).toHaveLength(finishReason === 'stop' ? 0 : 1)
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:begin' || channel === 'db:draft-create')).toBe(false)
    if (state === 'saved-ack-lost') {
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:read' || channel === 'generation:resume')).toBe(false)
      expect(f.invoke.mock.calls.some(([channel]) => ['generation:commit-draft', 'generation:prepare-draft-context', 'kb:search-writing-context', 'db:draft-get-latest'].includes(channel))).toBe(false)
    }
  })

  it.each([1, 2, 3])('第 %s 次恢复读取发现正文已变化时停止，不发布旧稿或生成新稿', async changedAt => {
    const openFile = vi.spyOn(useEditorStore.getState(), 'openFile')
    const handle: MainGenerationRunHandle = { projectId: 'generation-runtime', epoch: 'lease-generation-runtime', rootActionId: '原根', runId: '原正文' }
    const f = setup({ runtime: fakeOutcomes(), mainDefault: true, resumeHandle: handle, wordsTarget: 900 })
    f.context.generationModelId = '合成模型'
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
    let reads = 0
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:read' || channel === 'generation:resume') return view
      if (channel === 'generation:read-context') return { handle, operation: 'chapter-draft', chapterNumber: 1,
        draftSave: { kind: ++reads === changedAt ? 'changed' : 'absent' },
        authorInputs: [
          { id: 'draft:chapter-info', text: JSON.stringify({ chapterNumber: 1, title: '第一章', role: '开端', purpose: '建立冲突', characters: [], keyEvents: '开端' }) },
          { id: 'draft:author-config', text: JSON.stringify(useProjectStore.getState().currentProject!.novelConfig) },
          { id: 'draft:target-units', text: '900' },
        ], selectedDraftIds: [], selectedFinalizedDraftIds: [], selectedBlueprintChapterNumbers: [1, 2, 3, 4, 5, 6],
        knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent', query: '第一章 开端', topK: 5, canonicalRevision: null, documentsRevision: null, items: [] },
        composition: null, lastCompositionFinishReason: null, attemptedPurposes: [] }
      return original(channel, ...args)
    })
    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).rejects.toThrow('GENERATION_DRAFT_RECEIPT_INVALID')
    expect(reads).toBe(changedAt)
    expect(f.callbacks.replaceText).not.toHaveBeenCalled()
    expect(f.context.data.draft).toBeUndefined()
    expect(f.context.data.draftContent).toBeUndefined()
    expect(openFile).not.toHaveBeenCalled()
    if (changedAt < 3) expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:read' || channel === 'generation:resume')).toBe(false)
    expect(f.invoke.mock.calls.some(([channel]) => ['generation:begin', 'generation:execute', 'generation:commit-draft', 'db:draft-create'].includes(channel))).toBe(false)
  })

  it.each(['after-draft', 'reconciled-only', 'after-unreconciled-draft', 'reconcile-failed-or-unknown'] as const)('恢复时沿用记录的定稿对账结果而不重发对账：%s', async (state) => {
    const draftPending = state === 'reconciled-only' || state === 'reconcile-failed-or-unknown'
    const withoutBlock = state === 'after-unreconciled-draft' || state === 'reconcile-failed-or-unknown'
    const handle: MainGenerationRunHandle = { projectId: 'generation-runtime', epoch: 'lease-generation-runtime', rootActionId: '对账根', runId: '对账正文' }
    const f = setup({ runtime: fakeOutcomes(), mainDefault: true, resumeHandle: handle, wordsTarget: 900 })
    f.context.generationModelId = '合成模型'
    const recorded = JSON.stringify({ finalState: ['林澄已撤回核查安排。'], events: [{ event: '核查遇阻', conflict: true, realization: '许可被驳回。' }] })
    const block = renderDraftReconciliationBlock('zh-CN', parseDraftReconciliation(recorded)!)
    const seed = '潮'.repeat(500)
    const addition = '灯'.repeat(500) + '。'
    const initial = `${'潮'.repeat(900)}。`
    const expected = draftPending ? initial : composeDraftVisibleContinuation(seed, addition)
    const hash = (text: string) => createHash('sha256').update(text).digest('hex')
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
    const original = f.invoke.getMockImplementation()!
    const executed: GenerationTask[] = []
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:read') return view
      if (channel === 'generation:read-context') return { draftSave: { kind: 'absent' }, handle, operation: 'chapter-draft', chapterNumber: 1,
        authorInputs: [
          { id: 'draft:chapter-info', text: JSON.stringify({ chapterNumber: 1, title: '第一章', role: '开端', purpose: '建立冲突', characters: [], keyEvents: '开端' }) },
          { id: 'draft:author-config', text: JSON.stringify(useProjectStore.getState().currentProject!.novelConfig) },
          { id: 'draft:target-units', text: '900' },
        ], selectedDraftIds: [], selectedFinalizedDraftIds: [], selectedBlueprintChapterNumbers: [1, 2, 3, 4, 5, 6],
        knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent', query: '第一章 开端', topK: 5, canonicalRevision: null, documentsRevision: null, items: [] },
        composition: !draftPending ? { algorithm: DRAFT_VISIBLE_TEXT_VERSION, text: seed, textHash: hash(seed), artifactIds: ['原片'], sources: [] } : null,
        lastCompositionFinishReason: !draftPending ? 'length' : null,
        attemptedPurposes: !draftPending ? ['chapter-draft-reconcile', 'chapter-draft'] : ['chapter-draft-reconcile'],
        // 首稿发出时未带注入块：主进程不再提供对账结果，续写与首稿保持一致。
        draftReconciliation: { artifactIds: ['对账片'], completedOutput: withoutBlock ? null : recorded } }
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        const task = (args[0] as { task: GenerationTask }).task
        executed.push(task)
        const text = task.purpose === 'chapter-draft' ? initial : addition
        const result = outcome(text, 'stop')
        result.receipt.visibleArtifact = { artifactId: `${task.purpose}片`, attemptId: `${task.purpose}请求`, revision: 1, textHash: hash(text) }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds: args[1], text: expected, textHash: hash(expected), sources: [] }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 18, version: 1, content: expected, contentHash: hash(expected) }
      return original(channel, ...args)
    })
    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).resolves.toBe(expected)
    expect(executed.map(task => task.purpose)).toEqual([draftPending ? 'chapter-draft' : 'chapter-draft-continuation'])
    if (withoutBlock) expect(executed[0]!.messages.at(-1)!.content).not.toContain('【本章与定稿对账')
    // P1 Phase 1：authorItems 兜底不再追加，故对账块之后直接接【本章蓝图/篇幅合同】，不再有「- 必需事件:」重列。
    else expect(executed[0]!.messages.at(-1)!.content).toContain(block)
    expect(executed[0]!.messages.map(message => message.role)).toEqual(['system', 'user'])
    expect(executed[0]!.messages[0]!.content.split('【本章执行合同】')).toHaveLength(2)
    expect(executed[0]!.messages[1]!.content).not.toContain('【本章执行合同】')
    expect(executed[0]!.messages[0]!.content).not.toContain('林澄已撤回核查安排。')
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:bind-material-decision' || channel === 'generation:begin')).toBe(false)
  })

  it.each([
    { attempted: ['chapter-draft'], condenses: true, algorithm: DRAFT_VISIBLE_TEXT_VERSION },
    { attempted: ['chapter-draft'], condenses: true, algorithm: 'draft-visible-v1' as const },
    { attempted: ['chapter-draft', 'chapter-draft-condense'], condenses: false, algorithm: DRAFT_VISIBLE_TEXT_VERSION },
  ])('resumes a paused $algorithm composition through the single condense revision: $condenses', async ({ attempted, condenses, algorithm }) => {
    const handle: MainGenerationRunHandle = { projectId: 'generation-runtime', epoch: 'lease-generation-runtime', rootActionId: '超长根', runId: '超长暂停' }
    const f = setup({ runtime: fakeOutcomes(), mainDefault: true, resumeHandle: handle, wordsTarget: 900 })
    f.context.generationModelId = '合成模型'
    const seed = `${'潮'.repeat(1300)}。`
    const condensed = `${'缩'.repeat(880)}。`
    const hash = (text: string) => createHash('sha256').update(text).digest('hex')
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:read') return view
      if (channel === 'generation:read-context') return { draftSave: { kind: 'absent' }, handle, operation: 'chapter-draft', chapterNumber: 1,
        authorInputs: [
          { id: 'draft:chapter-info', text: JSON.stringify({ chapterNumber: 1, title: '第一章', role: '开端', purpose: '建立冲突', characters: [], keyEvents: '开端' }) },
          { id: 'draft:author-config', text: JSON.stringify(useProjectStore.getState().currentProject!.novelConfig) },
          { id: 'draft:target-units', text: '900' },
        ], selectedDraftIds: [], selectedFinalizedDraftIds: [], selectedBlueprintChapterNumbers: [1, 2, 3, 4, 5, 6],
        knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent', query: '第一章 开端', topK: 5, canonicalRevision: null, documentsRevision: null, items: [] },
        composition: { algorithm, text: seed, textHash: hash(seed), artifactIds: ['原片'], sources: [] },
        lastCompositionFinishReason: 'stop', attemptedPurposes: attempted }
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        expect((args[0] as { task: GenerationTask }).task.purpose).toBe('chapter-draft-condense')
        expect((args[0] as { task: GenerationTask }).task.messages.at(-1)!.content).toContain(`【待压缩正文】\n${seed}`)
        const result = outcome(condensed, 'stop')
        result.receipt.visibleArtifact = { artifactId: '压缩片', attemptId: '压缩请求', revision: 1, textHash: hash(condensed) }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        expect(args[1]).toEqual(['原片', '压缩片'])
        expect(args[3]).toBe(algorithm)
        return { algorithm, artifactIds: ['原片', '压缩片'], text: condensed, textHash: hash(condensed), sources: [] }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 19, version: 1, content: condenses ? condensed : seed, contentHash: hash(condenses ? condensed : seed) }
      if (channel === 'generation:pause') return { ...view, status: 'paused' }
      return original(channel, ...args)
    })
    const result = f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
    if (condenses) await expect(result).resolves.toBe(condensed)
    else await expect(result).resolves.toBe(seed)
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')).toHaveLength(condenses ? 1 : 0)
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:pause')).toBe(false)
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:commit-draft')).toBe(true)
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:begin' || channel === 'db:draft-create')).toBe(false)
  })

  it.each([
    { state: 'failed empty batch', selectedBatch: 'batch-1', recoveryBatch: 'batch-1',
      finishReason: null, failureCode: 'GENERATION_PROVIDER_FAILED', visibleArtifact: false, allowed: true },
    { state: 'successful but uncomposed', selectedBatch: 'batch-1', recoveryBatch: 'batch-1',
      finishReason: 'stop', failureCode: null, visibleArtifact: false, allowed: false },
    { state: 'non-batch', selectedBatch: undefined, recoveryBatch: undefined,
      finishReason: null, failureCode: 'GENERATION_PROVIDER_FAILED', visibleArtifact: false, allowed: false },
    { state: 'wrong batch', selectedBatch: 'batch-2', recoveryBatch: 'batch-1',
      finishReason: null, failureCode: 'GENERATION_PROVIDER_FAILED', visibleArtifact: false, allowed: false },
    { state: 'unknown termination', selectedBatch: 'batch-1', recoveryBatch: 'batch-1',
      finishReason: null, failureCode: null, visibleArtifact: false, allowed: false },
    { state: 'visible failed candidate', selectedBatch: 'batch-1', recoveryBatch: 'batch-1',
      finishReason: null, failureCode: 'GENERATION_PROVIDER_FAILED', visibleArtifact: true, allowed: false },
  ])('retries only a failed empty batch chapter on its durable handle: $state', async scenario => {
    const handle: MainGenerationRunHandle = { projectId: 'generation-runtime', epoch: 'lease-generation-runtime',
      rootActionId: '批次根', runId: '失败的第1章' }
    const f = setup({ runtime: fakeOutcomes(), mainDefault: true, resumeHandle: handle,
      batchId: scenario.selectedBatch, wordsTarget: 100 })
    f.context.generationModelId = '合成模型'
    const text = '潮'.repeat(100)
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false,
      artifacts: scenario.visibleArtifact ? [{ ...handle, artifactId: '失败片', attemptId: '失败尝试', revision: 1,
        durableRevision: 1, text: '保留候选', textHash: hash('保留候选'), status: 'failed', compositionEligible: false }] : [],
      budgetDiagnostics: [{ attemptId: '失败尝试', requestedOutputTokens: 2048, reservedTokens: 2048,
        actualState: 'unknown', actual: null, finishReason: scenario.finishReason,
        failureCode: scenario.failureCode, reasons: [] }],
      ledger: { policy: DRAFT_GENERATION_BUDGET as never, tokenLiability: 2048, physicalRequests: 1,
        activeElapsedMs: 100, blockedCode: null },
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000 } }
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:read-context') return { draftSave: { kind: 'absent' }, handle, modelId: '合成模型', operation: 'chapter-draft', chapterNumber: 1,
        batchId: scenario.recoveryBatch, authorInputs: [
          { id: 'draft:chapter-info', text: JSON.stringify({ chapterNumber: 1, title: '第一章', role: '开端', purpose: '建立冲突', characters: [], keyEvents: '开端' }) },
          { id: 'draft:author-config', text: JSON.stringify(useProjectStore.getState().currentProject!.novelConfig) },
          { id: 'draft:target-units', text: '100' },
        ], selectedDraftIds: [], selectedFinalizedDraftIds: [], selectedBlueprintChapterNumbers: [1, 2, 3, 4, 5, 6],
        knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent', query: '第一章 开端', topK: 5,
          canonicalRevision: null, documentsRevision: null, items: [] },
        composition: null, lastCompositionFinishReason: scenario.finishReason, attemptedPurposes: ['chapter-draft'] }
      if (channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        expect((args[0] as { handle: MainGenerationRunHandle }).handle).toEqual(handle)
        const result = outcome(text, 'stop')
        result.receipt.visibleArtifact = { artifactId: '重试正文片', attemptId: '重试物理请求', revision: 1, textHash: hash(text) }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') return { algorithm: DRAFT_VISIBLE_TEXT_VERSION,
        artifactIds: ['重试正文片'], text, textHash: hash(text), sources: [] }
      if (channel === 'generation:commit-draft') return { success: true, id: 23, version: 1,
        content: text, contentHash: hash(text) }
      return original(channel, ...args)
    })

    const execution = f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
    if (scenario.allowed) await expect(execution).resolves.toBe(text)
    else await expect(execution).rejects.toThrow('GENERATION_DRAFT_RECOVERY_EVIDENCE_REQUIRED')
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute'))
      .toHaveLength(scenario.allowed ? 1 : 0)
    expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:begin' || channel === 'generation:bind-material-decision')).toBe(false)
  })

  it('does not send a reasoned rewrite when the first draft is clean', async () => {
    const f = setup({
      runtime: fakeOutcomes(),
      chapterNumber: 2,
      previousFinalizedContent: '潮'.repeat(300),
      wordsTarget: 2000,
      wordsPerChapter: 2000,
      mainDefault: true,
    })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = {
      projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId,
      rootActionId: '干净根',
      runId: '干净正文',
    }
    const view: MainGenerationRunView = {
      handle,
      status: 'running',
      nonReplayable: false,
      artifacts: [],
      budget: {
        maxAttempts: 32,
        maxRequestedOutputTokens: 2000000,
        maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000,
      },
    }
    const cleanText = '灯'.repeat(2000)
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    let draftAttempts = 0
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        const task = (args[0] as { task: GenerationTask }).task
        if (task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        draftAttempts += 1
        const result = outcome(cleanText, 'stop')
        result.receipt.visibleArtifact = {
          artifactId: '干净片',
          attemptId: '干净请求',
          revision: 1,
          textHash: hash(cleanText),
        }
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        return {
          algorithm: DRAFT_VISIBLE_TEXT_VERSION,
          artifactIds: ['干净片'],
          text: cleanText,
          textHash: hash(cleanText),
          sources: [],
        }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 21, version: 1, content: cleanText, contentHash: hash(cleanText) }
      return original(channel, ...args)
    })

    await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }))
      .resolves.toBe(cleanText)

    const executed = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')
    expect(executed.map(([, request]) => (request as { task: GenerationTask }).task.purpose))
      .toEqual(['chapter-draft-short-outline', 'chapter-draft'])
    expect(draftAttempts).toBe(1)
    const sentAnyReason = executed.some(([, request]) =>
      JSON.stringify((request as { task: GenerationTask }).task.messages).includes('【修正说明】'))
    expect(sentAnyReason).toBe(false)
  })

  it('does not reason-rewrite on a continuation round that only replays after merging', async () => {
    const f = setup({
      runtime: fakeOutcomes(),
      chapterNumber: 2,
      previousFinalizedContent: '潮'.repeat(300),
      wordsTarget: 3000,
      mainDefault: true,
    })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = {
      projectId: f.context.projectSession.projectId,
      epoch: f.context.projectSession.leaseId,
      rootActionId: '续写根',
      runId: '续写正文',
    }
    const view: MainGenerationRunView = {
      handle,
      status: 'running',
      nonReplayable: false,
      artifacts: [],
      budget: {
        maxAttempts: 32,
        maxRequestedOutputTokens: 2000000,
        maxRequestedOutputTokensPerAttempt: 32768,
        deadlineAt: Date.now() + 3600000,
      },
    }
    // 首稿干净且短 → 走续写轮；续写片段才把上一章结尾接回来（合并后重演，不是首稿重演）。
    const fragments = ['灯'.repeat(800), `${'潮'.repeat(300)}${'钟'.repeat(2200)}。`]
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    let attempt = 0
    let composed = ''
    const purposes: string[] = []
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        const task = (args[0] as { task: GenerationTask }).task
        if (task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        purposes.push(task.purpose)
        const raw = fragments[Math.min(attempt, fragments.length - 1)]!
        const result = outcome(raw, attempt === 0 ? 'length' : 'stop')
        result.receipt.visibleArtifact = {
          artifactId: `续片${attempt}`,
          attemptId: `续请求${attempt}`,
          revision: 1,
          textHash: hash(raw),
        }
        attempt += 1
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        const ids = (args[1] as string[]) ?? []
        composed = ids.reduce(
          (text, id) => composeDraftVisibleContinuation(text, fragments[Number(id.slice(2))] ?? ''),
          '',
        )
        return {
          algorithm: DRAFT_VISIBLE_TEXT_VERSION,
          artifactIds: ids,
          text: composed,
          textHash: hash(composed),
          sources: [],
        }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 21, version: 1, content: composed, contentHash: hash(composed) }
      return original(channel, ...args)
    })

    const executed = () => f.invoke.mock.calls.filter(([channel]) => channel === 'generation:execute')
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }).catch(() => undefined)

    // 判据 11：续写/压缩轮不触发带原因重写——全流程没有任何【修正说明】请求。
    const sentAnyReason = executed().some(([, request]) =>
      JSON.stringify((request as { task: GenerationTask }).task.messages).includes('【修正说明】'))
    expect(sentAnyReason).toBe(false)
    expect(purposes.filter((purpose) => purpose === 'chapter-draft')).toHaveLength(1)
  })
  it('main续写低增量片段保持独立，不进入确认组合或正式草稿', async () => {
    const f = setup({ runtime: fakeOutcomes(), mainDefault: true, wordsTarget: 3000 })
    f.context.generationModelId = '合成模型'
    const handle: MainGenerationRunHandle = { projectId: f.context.projectSession.projectId, epoch: f.context.projectSession.leaseId,
      rootActionId: '唯一根', runId: '正文运行' }
    const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
      budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
    const fragments = ['潮'.repeat(1500), '灯'.repeat(100), '钟'.repeat(2000) + '。']
    const hash = (text: string) => createHash('sha256').update(text).digest('hex')
    let attempt = 0, composed = ''
    const purposes: string[] = []
    const original = f.invoke.getMockImplementation()!
    f.invoke.mockImplementation(async (channel, ...args) => {
      if (channel === 'generation:begin' || channel === 'generation:read') return view
      if (channel === 'generation:execute') {
        if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
          return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
        purposes.push((args[0] as { task: GenerationTask }).task.purpose)
        const raw = fragments[attempt]
        const result = outcome(raw, attempt === 2 ? 'stop' : 'length')
        result.receipt.visibleArtifact = { artifactId: `片${attempt}`, attemptId: `请求${attempt}`, revision: 1, textHash: hash(raw) }
        attempt += 1
        return { outcome: result, run: view }
      }
      if (channel === 'generation:compose-visible') {
        const ids = args[1] as string[]
        expect(ids).not.toContain('片1')
        composed = ids.reduce((text, id) => composeDraftVisibleContinuation(text, fragments[Number(id.slice(1))]), '')
        return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, text: composed, textHash: hash(composed), artifactIds: ids, sources: [] }
      }
      if (channel === 'generation:commit-draft') return { success: true, id: 21, version: 1, content: composed, contentHash: hash(composed) }
      return original(channel, ...args)
    })
    const result = await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
    expect(result).not.toContain('灯')
    expect(purposes).toEqual(['chapter-draft', 'chapter-draft-continuation', 'chapter-draft-no-progress-recovery'])
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:compose-visible')).toHaveLength(2)
    expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:begin')).toHaveLength(1)
  })

  it('persists visible prose from an interrupted stream before returning the error', async () => {
    const runtime = fakeRuntime((_attempt, _task, options) => {
      options?.onChunk?.('<think>private reasoning</think>林岚推开驾驶室的门。')
      throw Object.assign(new Error('connection reset'), { code: 'PROVIDER_REQUEST_FAILED' })
    })
    const { invoke, context, callbacks, command } = setup({ runtime, wordsTarget: 500 })

    await expect(command.execute({
      step: { id: 'draft-step' },
      context,
      callbacks,
    })).rejects.toThrow('connection reset')

    expect(invoke).toHaveBeenCalledWith(
      'db:recovery-candidate-record',
      expect.objectContaining({
        runId: context.runId,
        stepId: 'draft-step',
        chapterNumber: 1,
        sourceDraft: null,
        visibleText: '林岚推开驾驶室的门。',
        failureCode: 'PROVIDER_REQUEST_FAILED',
      }),
      projectPath,
      context.projectSession,
    )
    expectNoDraftPersistence(invoke)
  })

  it('freezes the generation-start draft identity in a recovery candidate', async () => {
    const runtime = fakeRuntime((_attempt, _task, options) => {
      options?.onChunk?.('已有草稿之上的候选正文。')
      throw new Error('connection reset')
    })
    const { invoke, context, callbacks, command } = setup({
      runtime,
      sourceDraft: { id: 42, version: 3 },
    })

    await expect(command.execute({ step: { id: 'draft-step' }, context, callbacks }))
      .rejects.toThrow('connection reset')

    expect(invoke).toHaveBeenCalledWith(
      'db:recovery-candidate-record',
      expect.objectContaining({ sourceDraft: { id: 42, version: 3 } }),
      projectPath,
      context.projectSession,
    )
  })

  it('persists received prose when cancellation wins the generation race', async () => {
    const activeContext: { value?: WorkflowContext } = {}
    const runtime = fakeRuntime((_attempt, _task, options) => {
      options?.onChunk?.('取消前已经收到的正文。')
      if (activeContext.value) activeContext.value.cancelled = true
      throw Object.assign(new Error('aborted'), { code: 'CANCELLED' })
    })
    const prepared = setup({ runtime, wordsTarget: 500 })
    activeContext.value = prepared.context

    await expect(prepared.command.execute({
      step: { id: 'draft-step' },
      context: prepared.context,
      callbacks: prepared.callbacks,
    })).rejects.toThrow('工作流已取消')

    expect(prepared.invoke).toHaveBeenCalledWith(
      'db:recovery-candidate-record',
      expect.objectContaining({
        visibleText: '取消前已经收到的正文。',
        failureCode: 'CANCELLED',
      }),
      projectPath,
      prepared.context.projectSession,
    )
  })

  it('persists a quality-short candidate and never promotes it to drafts', async () => {
    const runtime = fakeRuntime(() => outcome('正文太短。', 'stop'))
    const { invoke, context, callbacks, command } = setup({ runtime, wordsTarget: 500 })

    await expect(command.execute({ step: { id: 'draft-step' }, context, callbacks }))
      .rejects.toThrow(/明显未达到章节目标/u)

    expect(invoke).toHaveBeenCalledWith(
      'db:recovery-candidate-record',
      expect.objectContaining({ visibleText: expect.stringContaining('正文太短。') }),
      projectPath,
      context.projectSession,
    )
    expectNoDraftPersistence(invoke)
  })

  it('keeps the in-memory text and reports when candidate persistence fails', async () => {
    const runtime = fakeRuntime(() => outcome('正文太短。', 'stop'))
    const { invoke, context, callbacks, command } = setup({ runtime, wordsTarget: 500 })
    const baseInvoke = invoke.getMockImplementation()!
    invoke.mockImplementation(async (channel: string, ...args: unknown[]) => {
      if (channel === 'db:recovery-candidate-record') {
        return { success: false, error: 'disk full' }
      }
      return baseInvoke(channel, ...args)
    })

    await expect(command.execute({ step: { id: 'draft-step' }, context, callbacks }))
      .rejects.toThrow(/恢复候选保存失败.*disk full/u)
    expect(callbacks.replaceText).toHaveBeenLastCalledWith(expect.stringContaining('正文太短。'))
  })

  it('does not create a recovery candidate for a successful generation', async () => {
    const runtime = fakeOutcomes(outcome('正'.repeat(450), 'stop'))
    const { invoke, context, callbacks, command } = setup({ runtime, wordsTarget: 500 })

    await command.execute({ step: { id: 'draft-step' }, context, callbacks })

    expect(invoke.mock.calls.some(([channel]) => channel === 'db:recovery-candidate-record')).toBe(false)
  })

  it('uses the frozen English UI locale for draft start and save logs', async () => {
    const runtime = fakeRuntime(() => outcome('Draft prose. '.repeat(250), 'stop'))
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'zh-CN',
      uiLocale: 'en-US',
      wordsTarget: 500,
    })

    await command.execute({ step: {}, context, callbacks })

    const visibleLogs = vi.mocked(callbacks.log).mock.calls.flat().join('\n')
    expect(visibleLogs).toContain('Building chapter context')
    expect(visibleLogs).toContain('Calling AI to generate the chapter draft')
    expect(visibleLogs).toContain('Draft saved automatically as version v1')
    expect(visibleLogs).not.toMatch(/拼装章节上下文|调用 AI 生成章节草稿|草稿已自动入库/u)
  })

  it.each([
    { uiLocale: 'zh-CN', writingLanguage: 'zh-CN', expected: '你是一位经验丰富的小说作者', unexpected: 'You are an experienced fiction writer' },
    { uiLocale: 'en-US', writingLanguage: 'zh-CN', expected: '你是一位经验丰富的小说作者', unexpected: 'You are an experienced fiction writer' },
    { uiLocale: 'zh-CN', writingLanguage: 'en-US', expected: 'You are an experienced fiction writer', unexpected: '你是一位经验丰富的小说作者' },
    { uiLocale: 'en-US', writingLanguage: 'en-US', expected: 'You are an experienced fiction writer', unexpected: '你是一位经验丰富的小说作者' },
  ] as const)(
    'sends $writingLanguage built-in instructions through the provider request in a $uiLocale interface',
    async ({ uiLocale, writingLanguage, expected, unexpected }) => {
      useLocaleStore.setState({ locale: uiLocale })
      let observedTask: GenerationTask | undefined
      const runtime = fakeRuntime((_attempt, task) => {
        observedTask = task
        return outcome('English draft prose. '.repeat(166), 'stop')
      })
      const authorGuidance = 'Keep the author\'s café sign “夜航 Café” exactly as written.'
      const { context, callbacks, command } = setup({
        runtime,
        writingLanguage,
        wordsTarget: 500,
        userGuidance: authorGuidance,
      })

      await command.execute({ step: {}, context, callbacks })

      const messages = observedTask?.messages ?? []
      const system = messages.find(message => message.role === 'system')?.content ?? ''
      const user = messages.find(message => message.role === 'user')?.content ?? ''
      expect(system).toContain(expected)
      expect(system).not.toContain(unexpected)
      expect(user).toContain(authorGuidance)
    },
  )

  it.each([
    { target: 900, aimLow: 765, lowerBound: 630, upperBound: 1170 },
    { target: 1400, aimLow: 1190, lowerBound: 979, upperBound: 1820 },
  ])('sends the dynamic $target-unit length contract with a tighter aim and a reference maximum in the final provider request', async ({
    target,
    aimLow,
    lowerBound,
    upperBound,
  }) => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('正'.repeat(target), 'stop')
    })
    const requiredEvent = '作者指定的必需事件必须完整发生'
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'zh-CN',
      wordsTarget: target,
      keyEvents: requiredEvent,
    })

    await command.execute({ step: {}, context, callbacks })

    const user = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(user).toContain('【本章篇幅合同】')
    expect(user).toContain(`【本章篇幅合同】\n目标 ${target} 字（按汉字计，不含标点）；请写到约 ${aimLow}–${target} 字。${upperBound} 字是参考上限，超出时只提示并保留完整正文；少于 ${lowerBound} 字会被退回。`)
    expect(user).toContain('篇幅紧张时，压缩描写与过渡、减少场景数量，而不是删掉必需事件')
    expect(user).not.toContain('可接受范围')
    expect(user).toContain(requiredEvent)
    expect(runtime.complete).toHaveBeenCalledOnce()
  })

  // B1 之后这条断言的比较方向整体反转：上一章那一块不再排在「当前章作者任务」之前，
  // 而是挪到末尾 recency 区（篇幅合同之前）。**不是放宽**——三条先后关系仍逐条断言，
  // 只是历史块从「材料区中段」换到了「作者任务之后」。依据见设计稿第 3 节 B1。
  it('keeps the current author task before the previous-chapter block and the length contract last in the final provider request', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('正'.repeat(900), 'stop')
    })
    const historyMarker = '上一章唯一历史哨兵'
    const authorTask = '当前章唯一作者任务哨兵'
    const futurePlan = '后续章唯一作者计划哨兵'
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 900,
      keyEvents: authorTask,
      blueprints: [{ chapterNumber: 3, title: '第三章', keyEvents: futurePlan }],
      previousFinalizedContent: `${historyMarker}。`.repeat(100),
    })

    await command.execute({ step: {}, context, callbacks })

    const user = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    const historyIndex = user.indexOf(historyMarker)
    const authorTaskIndex = user.indexOf(authorTask)
    const lengthContractIndex = user.indexOf('【本章篇幅合同】')
    expect(historyIndex).toBeGreaterThanOrEqual(0)
    expect(authorTaskIndex).toBeGreaterThanOrEqual(0)
    expect(historyIndex).toBeGreaterThan(authorTaskIndex)
    expect(lengthContractIndex).toBeGreaterThan(historyIndex)
    expect(user).toContain('【后续计划边界（只约束当前章，不是当前章任务）】')
    expect(user).toContain(futurePlan)
    expect(user).toContain('目标 900 字（按汉字计，不含标点）；请写到约 765–900 字。1170 字是参考上限')
    expect(runtime.complete).toHaveBeenCalledOnce()
  })

  // B1：上一章正文全文从材料区中段挪到末尾 recency 区，紧跟【本章篇幅合同】之前。
  // 只比 indexOf 的先后，不写死字符下标或固定字数。
  // 依据见 docs/design/prompt/chapter-prompt-block-ordering-design.md 第 3 节 B1。
  it('moves the previous-chapter block to the recency slot immediately before the length contract', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('正'.repeat(900), 'stop')
    })
    const historyMarker = '上一章唯一历史哨兵'
    const authorTask = '当前章唯一作者任务哨兵'
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 900,
      keyEvents: authorTask,
      previousFinalizedContent: `${historyMarker}。`.repeat(100),
    })

    await command.execute({ step: {}, context, callbacks })

    const user = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    const predecessorIndex = user.indexOf('【定稿原文 · 第1章')
    const historySectionIndex = user.indexOf('【有来源的历史与候选】')
    const authorTaskIndex = user.indexOf(authorTask)
    const lengthContractIndex = user.indexOf('【本章篇幅合同】')

    expect(predecessorIndex).toBeGreaterThanOrEqual(0)
    expect(historySectionIndex).toBeGreaterThanOrEqual(0)
    // 在材料区内容之后，也在正文写作材料之后 …
    expect(predecessorIndex).toBeGreaterThan(historySectionIndex)
    expect(predecessorIndex).toBeGreaterThan(authorTaskIndex)
    // … 但仍在本章篇幅合同之前，且材料区里不再留第二份。
    expect(lengthContractIndex).toBeGreaterThan(predecessorIndex)
    expect(user.split('【定稿原文 · 第1章').length).toBe(2)
    // 紧跟：该块起点之后的下一个块头就是【本章篇幅合同】，中间没有别的块。
    expect(user.indexOf('【', predecessorIndex + 1)).toBe(lengthContractIndex)
    expect(runtime.complete).toHaveBeenCalledOnce()
  })

  it('sends the English length contract with word counting, a tighter aim, and a reference maximum', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('word '.repeat(900), 'stop')
    })
    const { context, callbacks, command } = setup({ runtime, writingLanguage: 'en-US', wordsTarget: 900 })

    await command.execute({ step: {}, context, callbacks })

    const user = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(user).toContain('[Chapter length contract]\nTarget: 900 words (counted as words, excluding punctuation); aim for about 765-900 words. 1170 words is a reference maximum; longer complete drafts are kept with a notice. Drafts under 630 words are rejected.')
    expect(user).toContain('compress description and transitions and use fewer scenes rather than dropping required events')
    expect(user).not.toContain('acceptable range')
  })

  it.each([
    {
      writingLanguage: 'zh-CN' as const,
      heading: '【本章执行合同】',
      semanticChecks: ['按作者原文含义遵循', '正文动作或结果落实', '叙述约束', '不要仅为证明遵守而新增或反复确认', '按原文揭示时点', '作者明确要求的回顾、回忆、动作、揭示或反复仍按原文执行'],
    },
    {
      writingLanguage: 'en-US' as const,
      heading: '[Current-chapter execution contract]',
      semanticChecks: ['Follow the author text according to its meaning', 'manuscript action or outcome', 'narrative constraints', 'do not add or repeatedly confirm', 'reveal timing specified by the author', 'explicitly requested recollections, flashbacks, actions, reveals, or repetition'],
    },
  ].flatMap(language => [1, 2].map(chapterNumber => ({ ...language, chapterNumber }))))('places one $writingLanguage chapter $chapterNumber execution contract before the length contract', async ({
    writingLanguage,
    heading,
    semanticChecks,
    chapterNumber,
  }) => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('正'.repeat(900), 'stop')
    })
    const keyEvents = '顾弦把潮印实际交给陆霁。潮印此后由陆霁保管。'
    const suspenseHook = '本章只听到记录机倒带声；第二章才揭示来源。'
    const userGuidance = '四拍灯码暂时只有陆霁知道；不要让她重复解释；用克制语气叙述。'
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage,
      chapterNumber,
      wordsTarget: 900,
      keyEvents,
      suspenseHook,
      userGuidance,
      previousFinalizedContent: chapterNumber === 2 ? '上一章正文已完成。'.repeat(100) : undefined,
    })

    await command.execute({ step: {}, context, callbacks })

    const messages = observedTask!.messages
    const system = messages[0]!.content
    const user = messages[1]!.content
    // P1 Phase 1：内置模板已渲染 {{chapter_info}}，故不再追加「作者原文重列」卡片；
    // 作者三字段改由【本章信息】/【本章蓝图】的 JSON 唯一承载。
    const blueprintIndex = user.indexOf('"keyEvents"')
    const lengthContractIndex = user.indexOf(
      writingLanguage === 'en-US' ? '[Chapter length contract]' : '【本章篇幅合同】',
    )
    expect(messages.map(message => message.role)).toEqual(['system', 'user'])
    expect(system.includes(heading)).toBe(true)
    expect(system.split(heading)).toHaveLength(2)
    expect(user.includes(heading)).toBe(false)
    expect(blueprintIndex).toBeGreaterThanOrEqual(0)
    expect(lengthContractIndex).toBeGreaterThan(blueprintIndex)
    expect(user.slice(blueprintIndex, lengthContractIndex)).toContain(keyEvents)
    expect(user.slice(blueprintIndex, lengthContractIndex)).toContain(suspenseHook)
    expect(user.slice(blueprintIndex, lengthContractIndex)).toContain(userGuidance)
    // 去重不变量（Phase 1 + Phase 2 后）：
    // - 必需事件 / 章节钩子 只在【本章信息】JSON 出现 1 次（authorItems 重列已消除）；
    // - 作者本章指导 也只出现 1 次：蓝色投影里已移除 userGuidance，改由 ★额外指导★ 块承担（Phase 2 / D6）。
    for (const authorText of [keyEvents, suspenseHook, userGuidance]) {
      expect(user.split(authorText)).toHaveLength(2)
    }
    // ★额外指导★ 块仍在（zh 用 ★、en 用 [...]），且是本请求里 user_guidance 的唯一承载者。
    expect(user).toContain(writingLanguage === 'en-US'
      ? '[Author guidance for this step'
      : '★【作者对本步骤的额外指导')
    for (const authorText of [keyEvents, suspenseHook, userGuidance]) {
      expect(system).not.toContain(authorText)
    }
    for (const instruction of semanticChecks) {
      expect(system).toContain(instruction)
      expect(user).not.toContain(instruction)
    }
    expect(system).toContain(
      writingLanguage === 'en-US'
        ? 'Each later action must continue from the item ownership, character knowledge, and plan-completion state actually established in the prose.'
        : '后一项动作必须承接正文实际形成的物品持有、人物知情和计划完成状态。',
    )
    expect(system).toContain(
      writingLanguage === 'en-US' ? 'New actions and outcomes consistent with established facts are allowed. Ordinary events need no added cost.' : '可以写与既有事实相容的新行动和结果；普通无代价情节无需增加代价。',
    )
    if (chapterNumber === 1) {
      expect(system).not.toContain(writingLanguage === 'en-US' ? 'This chapter follows directly on the previous chapter' : '本章紧接上一章结尾')
    }
    expect(runtime.complete).toHaveBeenCalledOnce()
  })

  it('retains all three author fields in the final task when a custom draft template omits chapter_info', async () => {
    clearProjectCustomPrompts()
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('正'.repeat(900), 'stop')
    })
    const builtin = BUILTIN_PROMPTS.find(template => template.key === 'first_chapter_draft')!
    const keyEvents = '顾弦把潮印交给陆霁。'
    const suspenseHook = '来源留待下一章揭示。'
    const userGuidance = '保持克制，潮印由陆霁保管。'
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 900,
      keyEvents,
      suspenseHook,
      userGuidance,
      customDraftTemplate: {
        ...builtin,
        writingLanguage: 'zh-CN',
        content: '自定义正文任务。',
        systemSuffix: '',
        requiredContextVariables: [],
      },
    })

    await command.execute({ step: {}, context, callbacks })

    const user = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(user).toContain('自定义正文任务。')
    expect(user).toContain(`- 必需事件: ${keyEvents}`)
    expect(user).toContain(`- 章节钩子: ${suspenseHook}`)
    expect(user).toContain(`- 作者本章指导: ${userGuidance}`)
  })

  it('does not duplicate author fields when the builtin template already renders chapter_info', async () => {
    // P1 Phase 1：内置模板含 【本章信息】{{chapter_info}}，其 JSON 已逐字承载作者三字段；
    // 因此「作者原文重列」authorItems 不再追加，同一轮请求内每个字段只出现一次。
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('正'.repeat(900), 'stop')
    })
    const keyEvents = '顾弦把潮印交给陆霁。'
    const suspenseHook = '来源留待下一章揭示。'
    const userGuidance = '保持克制，潮印由陆霁保管。'
    const { context, callbacks, command } = setup({ runtime, wordsTarget: 900, keyEvents, suspenseHook, userGuidance })

    await command.execute({ step: {}, context, callbacks })

    const user = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    // 蓝图 JSON 里各一次。
    expect(user).toContain(`"keyEvents": "${keyEvents}"`)
    // 必需事件 / 章节钩子 不再有独立的「- xxx:」重列行。
    expect(user).not.toContain(`- 必需事件: ${keyEvents}`)
    expect(user).not.toContain(`- 章节钩子: ${suspenseHook}`)
    expect(user.split(keyEvents)).toHaveLength(2)
    expect(user.split(suspenseHook)).toHaveLength(2)
    // Phase 2 / D6：蓝图 JSON 投影里已移除 userGuidance（蓝色投影 dropUserGuidance），
    // 作者本章指导改由 ★额外指导★ 块唯一承载，故同一轮内只出现 1 次。
    expect(user.split(userGuidance)).toHaveLength(2)
    expect(user).toContain('★')
    expect(user).not.toContain('"userGuidance"')
  })

  it('omits the execution card when all three author fields are empty', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('正'.repeat(900), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'zh-CN',
      wordsTarget: 900,
      keyEvents: '',
      suspenseHook: '  ',
      userGuidance: '',
    })

    await command.execute({ step: {}, context, callbacks })

    const user = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(user).not.toContain('【本章执行卡（作者原文重列）】')
    expect(observedTask?.messages[0]!.content.includes('【本章执行合同】')).toBe(true)
    expect(user).not.toContain('【本章执行合同】')
    expect(user).toContain('【本章篇幅合同】')
    expect(runtime.complete).toHaveBeenCalledOnce()
  })

  it('sends English continuation-stage instructions for an English project', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('Continuation prose. '.repeat(250), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'en-US',
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: 'The previous chapter is finalized.',
    })

    await command.execute({ step: {}, context, callbacks })

    const requestText = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(requestText).toContain('You are serializing this novel. What you are writing now is chapter 2')
    expect(requestText).not.toContain('你正在连载写作最新章节')
  })

  it('freezes one lease and one budget across initial and continuation attempts after model/config changes', async () => {
    let selectedModelId: string | null = 'model-a'
    let call = 0
    const receipt = leaseReceipt()
    const completeWithLease = vi.fn<GenerationRuntimeEnvironment['completeWithLease']>(async () => {
      if (completeWithLease.mock.calls.length === 1) return { content: '本章短细纲。', finishReason: 'stop' }
      call += 1
      if (call === 1) {
        selectedModelId = 'model-b'
        receipt.capabilityEvidence.maxOutputTokens = 1
        return { content: '初'.repeat(3500), finishReason: 'length' }
      }
      // 2026-10-17 P8：首稿 3500 / 目标 5000 未到合格线（4250），续写一轮需补足到合格线以上，
      // 否则会再触发一轮续写，把「一次续写」这个用例前提改掉。
      return { content: `${'续'.repeat(900)}。`, finishReason: 'stop' }
    })
    const environment: GenerationRuntimeEnvironment = {
      snapshotDefaultModelId: vi.fn(() => selectedModelId),
      beginModelExecution: vi.fn(async () => receipt),
      completeWithLease,
      closeModelExecution: vi.fn().mockResolvedValue(undefined),
    }
    const createRuntime = vi.fn<GenerateDraftCommandDependencies['createRuntime']>(
      options => createGenerationRuntime(options, environment),
    )
    const runtime = { createRuntime, complete: vi.fn(), execute: vi.fn(), close: vi.fn() }
    const { invoke, context, callbacks, command } = setup({ runtime })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('续')

    expect(environment.snapshotDefaultModelId).toHaveBeenCalledOnce()
    expect(environment.beginModelExecution).toHaveBeenCalledOnce()
    expect(environment.beginModelExecution).toHaveBeenCalledWith('model-a')
    expect(completeWithLease).toHaveBeenCalledTimes(3)
    expect(completeWithLease.mock.calls.map(([request]) => request.leaseId)).toEqual([
      'draft-lease-a',
      'draft-lease-a',
      'draft-lease-a',
    ])
    expect(completeWithLease.mock.calls.map(([request]) => request.plan.maxOutputTokens)).toEqual([
      8192,
      8192,
      8192,
    ])
    expect(createRuntime).toHaveBeenCalledWith({ budget: DRAFT_GENERATION_BUDGET }, expect.objectContaining({
      context, callbacks: expect.objectContaining({ replaceText: expect.any(Function) }), selection: expect.objectContaining({ operation: 'chapter-draft', output: 'visible-text' }),
    }))
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: expect.stringContaining('续') }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('uses the model frozen by the workflow context instead of reselecting the default model', async () => {
    const runtime = fakeOutcomes(outcome('正文。'.repeat(250), 'stop'))
    const { context, callbacks, command } = setup({ runtime, wordsTarget: 500 })
    ;(context as WorkflowContext & { generationModelId?: string }).generationModelId = 'grok-selected-model'

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('正文')

    expect(runtime.createRuntime).toHaveBeenCalledWith({
      budget: DRAFT_GENERATION_BUDGET,
      modelId: 'grok-selected-model',
    }, expect.objectContaining({
      context, callbacks: expect.objectContaining({ replaceText: expect.any(Function) }), selection: expect.objectContaining({ operation: 'chapter-draft', output: 'visible-text' }),
    }))
  })

  it('injects verbatim finalized excerpts without promoting mixed fact indexes to manuscript truth', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const previousFinalizedContent = [
      '林岚拖着受伤的脚踝走进仓库。',
      '林岚把红色钥匙收进口袋。',
      '守门人要求她交出钥匙，她明确拒绝。',
      '上一章定稿结尾哨兵。',
    ].join('\n\n')
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      characters: ['林岚'],
      wordsTarget: 500,
      continuity: [{
        draftId: 41,
        chapterNumber: 1,
        chapterTitle: '作者第一章',
        chapterNotes: 'OLD_DERIVED_SUMMARY_MUST_NOT_REACH_PROVIDER',
        facts: [{
          category: 'character-state',
          entities: ['林岚'],
          statement: '林岚脚踝韧带受损，始终持有红色钥匙。',
          sourceChapter: 1,
          evidence: '林岚把红色钥匙收进口袋。',
        }],
      }],
      previousFinalizedContent,
      knowledgeResults: [
        { text: '林岚把红色钥匙收进口袋。', score: 0.95, fileName: '重复定稿块' },
        { text: '项目知识哨兵', score: 0.9, fileName: '世界观' },
      ],
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).not.toContain('OLD_DERIVED_SUMMARY_MUST_NOT_REACH_PROVIDER')
    expect(prompt).not.toContain('林岚脚踝韧带受损，始终持有红色钥匙。')
    expect(prompt).not.toContain('[character-state]')
    expect(prompt).toContain('【定稿原文 · 第1章 · draft 41】')
    expect(prompt).toContain('林岚把红色钥匙收进口袋。')
    expect(prompt).toContain('索引、摘要和 currentState 都不是作者事实')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('定稿连续性原文（1 条候选）'))
    expect(prompt).toContain('上一章定稿结尾哨兵。')
    expect(prompt).not.toContain('批内候选稿结尾')
    expect(prompt).not.toContain('重复定稿块')
    expect(prompt.split('林岚把红色钥匙收进口袋。')).toHaveLength(2)
    expect(prompt).toContain('项目知识哨兵')
    expect(invoke).toHaveBeenCalledWith(
      'kb:search-writing-context',
      expect.any(String),
      5,
      projectPath,
      expect.anything(),
    )
  })

  it('sends the sanitized material decision of this exact admission into the frozen run', async () => {
    // S10B 步骤 3：写稿路径的材料准入先于运行开启，所以本次准入的脱敏收据随 selection
    // 一起交给主进程去冻进 sourceManifest 并被恢复指纹绑定。
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const previousFinalizedContent = ['作者第一章正文。', '林岚把红色钥匙收进口袋。', '上一章定稿结尾哨兵。'].join('\n\n')
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      characters: ['林岚'],
      wordsTarget: 500,
      continuity: [{
        draftId: 41,
        chapterNumber: 1,
        chapterTitle: '作者第一章',
        chapterNotes: '',
        facts: [{
          category: 'character-state',
          entities: ['林岚'],
          statement: '林岚持有红色钥匙。',
          sourceChapter: 1,
          evidence: '林岚把红色钥匙收进口袋。',
        }],
      }],
      previousFinalizedContent,
    })

    await command.execute({ step: {}, context, callbacks })

    const decision = runtime.createRuntime.mock.calls[0]?.[1]?.selection.materialDecision
    expect(decision).toMatchObject({ version: 1, verdict: 'admitted', coverage: { required: 2, included: 2, complete: true } })
    // 收据记的来源就是提示词里真正出现的那几份材料。
    expect(decision?.included.map(item => item.sourceId)).toContain('author:required')
    expect(decision?.included.map(item => item.sourceId)).toContain('finalized:41')
    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(decision?.promptHash).toBe(createHash('sha256').update(stripDraftShortOutlineBlock(prompt, '目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。')!).digest('hex'))
    expect(prompt).toContain('【定稿原文 · 第1章 · draft 41】')
    expect(prompt).toContain('上一章定稿结尾哨兵。')
    // 脱敏：收据只是编号、原因码与数字，没有任何材料正文。
    const serialized = JSON.stringify(decision)
    expect(serialized).not.toContain('上一章定稿结尾哨兵。')
    expect(serialized).not.toContain('作者第一章正文。')
    expect(serialized).toMatch(/^[\x20-\x7e]+$/)
  })

  it('captures final provider requests without legacy characters_arch, currentState, or chapter summaries', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const authorTask = '本章必须查明伤口原因，但不得交出钥匙。'
    const original = [
      '林岚扶住墙，左腿仍在发抖。',
      '她说伤口不是坠落造成的，而是昨夜被铁钩划开。',
      '周砚索要钥匙，她回答：“我不会交给你。”',
      '门外的脚步声突然停住。',
    ].join('\n\n')
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      characters: ['林岚'],
      keyEvents: authorTask,
      charactersArch: 'LEGACY_CHARACTERS_ARCH_SENTINEL',
      characterCards: [{
        name: '林岚',
        role: 'protagonist',
        personality: 'AUTHOR_PROFILE_SENTINEL',
        relationships: [{ target: '周砚', relation: '父子' }],
        legacyRelationshipNotes: '旧纸档记载两人曾是师徒',
        currentState: {
          location: '作者指定的码头',
          recentEvents: 'OLD_CURRENT_STATE_SENTINEL',
          provenance: {
            location: { kind: 'author', chapterNumber: 1 },
            recentEvents: { kind: 'legacy' },
          },
        },
      }],
      continuity: [{
        draftId: 41,
        chapterNumber: 1,
        chapterTitle: '伤口',
        chapterNotes: 'OLD_CHAPTER_SUMMARY_SENTINEL',
        facts: [{
          category: 'character-state',
          entities: ['林岚'],
          statement: 'DERIVED_STATEMENT_SENTINEL',
          sourceChapter: 1,
          evidence: '伤口不是坠落造成的',
        }],
      }],
      previousFinalizedContent: original,
    })

    await command.execute({ step: {}, context, callbacks })

    const providerPrompts = runtime.complete.mock.calls.map(([task]) => (
      task.messages.find(message => message.role === 'user')?.content ?? ''
    ))
    expect(providerPrompts).toHaveLength(2)
    for (const prompt of providerPrompts) {
      expect(prompt).toContain(authorTask)
      expect(prompt).toContain('AUTHOR_PROFILE_SENTINEL')
      expect(prompt).toContain('location@chapter1: 作者指定的码头')
      expect(prompt).toContain('relationship: 周砚 (父子)')
      expect(prompt).toContain('relationship（legacy 来源未知）: 旧纸档记载两人曾是师徒')
      expect(prompt).toContain('林岚扶住墙')
      expect(prompt).toContain('我不会交给你')
      expect(prompt).not.toContain('LEGACY_CHARACTERS_ARCH_SENTINEL')
      expect(prompt).not.toContain('OLD_CURRENT_STATE_SENTINEL')
      expect(prompt).not.toContain('OLD_CHAPTER_SUMMARY_SENTINEL')
      expect(prompt).not.toContain('DERIVED_STATEMENT_SENTINEL')
    }
  })

  it('rebuilds a stale locator from immutable finalized prose without injecting its statement', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 3,
      characters: ['林岚'],
      wordsTarget: 500,
      previousFinalizedContent: '第二章定稿原文。',
      continuity: [{
        draftId: 51,
        currentFinalizedDraftId: 52,
        chapterNumber: 1,
        chapterTitle: '旧伤',
        chapterNotes: 'STALE_SUMMARY_SENTINEL',
        sourceStatus: 'stale',
        facts: [{
          category: 'character-state',
          entities: ['林岚'],
          statement: 'STALE_STATEMENT_SENTINEL',
          sourceChapter: 1,
          evidence: '铁钩划开了她的左腿',
        }],
      }],
      continuitySourceContents: {
        51: '旧摘要绑定正文，不应读取。',
        52: '新权威正文：林岚扶墙停下。\n\n铁钩划开了她的左腿。\n\n她拒绝把钥匙交给周砚。',
      },
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain('【定稿原文 · 第1章 · draft 52】')
    expect(prompt).not.toContain('定位索引')
    expect(prompt).not.toMatch(/draft 52[^\n]*stale/)
    expect(prompt).toContain('新权威正文：林岚扶墙停下')
    expect(prompt).toContain('林岚扶墙停下')
    expect(prompt).toContain('她拒绝把钥匙交给周砚')
    expect(prompt).not.toContain('STALE_SUMMARY_SENTINEL')
    expect(prompt).not.toContain('STALE_STATEMENT_SENTINEL')
    expect(prompt).not.toContain('旧摘要绑定正文，不应读取')
  })

  it('keeps a distant invalid source optional when the previous legacy source is readable', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 3,
      wordsTarget: 500,
      characters: ['林岚'],
      previousFinalizedContent: '第二章可读的 legacy 定稿原文。',
      invalidContinuitySourceIds: [51],
      continuity: [{
        draftId: 51,
        chapterNumber: 1,
        chapterTitle: '损坏收据',
        chapterNotes: '',
        facts: [{
          category: 'character-state',
          entities: ['林岚'],
          statement: 'UNVERIFIED_STATEMENT_SENTINEL',
          sourceChapter: 1,
          evidence: 'UNVERIFIED_BODY_SENTINEL',
        }],
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).not.toContain('UNVERIFIED_BODY_SENTINEL')
    expect(prompt).not.toContain('UNVERIFIED_STATEMENT_SENTINEL')
    expect(prompt).toContain('第二章可读的 legacy 定稿原文。')
    expect(prompt).toContain('finalized#1:source-invalid')
    expect(invoke).not.toHaveBeenCalledWith('db:draft-get-full', 51, projectPath, expect.anything())
  })

  it.each([
    ['without a continuity projection', false],
    ['with an empty continuity fact index', true],
  ])('stops before the provider when the previous finalized source is invalid %s', async (_label, withProjection) => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const unverifiedBody = 'UNVERIFIED_PREVIOUS_FINALIZED_BODY_SENTINEL'
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      invalidContinuitySourceIds: [77],
      previousFinalizedContent: unverifiedBody,
      continuity: withProjection
        ? [{
            draftId: 77,
            chapterNumber: 1,
            chapterTitle: '损坏收据',
            chapterNotes: '',
            facts: [],
          }]
        : [],
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow(/无法固定第 1 章的必需定稿来源/u)

    expect(observedTask).toBeUndefined()
    expect(runtime.complete).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalledWith('db:draft-create', expect.anything(), expect.anything(), expect.anything())
    expect(invoke).toHaveBeenCalledWith('db:continuity-read-source', 77, projectPath, expect.anything())
    expect(invoke).not.toHaveBeenCalledWith('db:draft-get-full', 77, projectPath, expect.anything())
  })

  it('P0-1: 前章定稿仍在但前提已变时拒绝写下一章（provider 一次都不调）', async () => {
    // 与上一条的区别：那条是**没有**定稿来源，这条是**有但不可信**。
    // 两种都要在调用模型之前拦下，否则等于拿一个已失效的前提继续写。
    const runtime = fakeOutcomes(outcome('不应生成。'.repeat(125), 'stop'))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: '第 1 章定稿正文。',
      staleChapters: [1],
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow(/第 1 章的前提已变/u)

    expect(runtime.complete).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalledWith('db:draft-create', expect.anything(), expect.anything(), expect.anything())
  })

  it('stops before the provider when the required previous finalized source is missing', async () => {
    const runtime = fakeOutcomes(outcome('不应生成。'.repeat(125), 'stop'))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow(/无法固定第 1 章的必需定稿来源/u)

    expect(runtime.complete).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalledWith('db:draft-create', expect.anything(), expect.anything(), expect.anything())
  })

  it('recovers the previous canonical source when a derived projection points at an invalid receipt', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const canonicalBody = '当前第 1 章定稿原文哨兵。'
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      invalidContinuitySourceIds: [51],
      previousFinalizedContent: canonicalBody,
      continuitySourceContents: { 77: canonicalBody },
      continuity: [{
        draftId: 51,
        chapterNumber: 1,
        chapterTitle: '损坏派生定位',
        chapterNotes: '',
        facts: [{
          category: 'plot',
          entities: [],
          statement: '损坏派生事实',
          sourceChapter: 1,
          evidence: '损坏派生引文',
        }],
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain(canonicalBody)
    expect(prompt).not.toContain('损坏派生引文')
    expect(invoke).toHaveBeenCalledWith('db:continuity-read-source', 51, projectPath, expect.anything())
    expect(invoke).toHaveBeenCalledWith('db:continuity-read-source', 77, projectPath, expect.anything())
    expect(invoke).not.toHaveBeenCalledWith('db:draft-get-full', 51, projectPath, expect.anything())
  })

  it('marks an injected batch draft ending as unconfirmed continuity context', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      selectedCandidateDrafts: [{
        chapterNumber: 1,
        draftId: 31,
        version: 3,
        content: '批内上一章候选稿结尾哨兵。',
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain('未定稿候选 · 第1章 · draft 31 · v3')
    expect(prompt).toContain('候选正文尚未确认，不得冒充定稿')
    expect(prompt).toContain('批内上一章候选稿结尾哨兵。')
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({
        sourceDependencies: [{
          draftId: 31,
          contentHash: createHash('sha256').update('批内上一章候选稿结尾哨兵。', 'utf8').digest('hex'),
        }],
      }),
      projectPath,
      expect.anything(),
    )
    expect(invoke).toHaveBeenCalledWith('db:draft-get-finalized', 1, projectPath, expect.anything())
  })

  it('persists only the admitted candidate dependency chain', async () => {
    const runtime = fakeRuntime(() => outcome('新章正文。'.repeat(125), 'stop'))
    const chapterOne = '林岚把钥匙藏进钟楼。'
    const chapterTwo = '周砚抵达码头，林岚仍未交出钥匙。'
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 3,
      wordsTarget: 500,
      selectedCandidateDrafts: [
        { chapterNumber: 2, draftId: 32, version: 4, content: chapterTwo, required: true },
        { chapterNumber: 1, draftId: 31, version: 2, content: chapterOne },
      ],
    })

    await command.execute({ step: {}, context, callbacks })

    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({
        sourceDependencies: [
          {
            draftId: 32,
            contentHash: createHash('sha256').update(chapterTwo, 'utf8').digest('hex'),
          },
        ],
      }),
      projectPath,
      expect.anything(),
    )
  })

  it.each([
    { writingLanguage: 'zh-CN', source: 'finalized' },
    { writingLanguage: 'en-US', source: 'finalized' },
    { writingLanguage: 'zh-CN', source: 'candidate' },
    { writingLanguage: 'en-US', source: 'candidate' },
  ] as const)('sends the full $writingLanguage $source predecessor in drafting and continuation', async ({ writingLanguage, source }) => {
    const previous = [
      'The wooden door opens only from inside. 木门只能从里面打开。',
      'Earlier prose. 先前正文。'.repeat(200),
      'Lin still holds the brass key. 铜钥匙仍由林岚保管。',
      'Later prose. 后续正文。'.repeat(200),
      'She stops at the end of the corridor. 她停在走廊尽头。',
    ].join('\n\n')
    // 2026-10-17 P8：默认 wordsTarget 的合格线高于 2000，首稿 stop 会继续补写一轮。
    // 2026-10-17 P8：默认 wordsTarget=5000 的合格线是 4250，故续写需一轮补到 4250 以上，
    // 才能保持「初始 + 一次续写」这个用例前提。
    const runtime = fakeOutcomes(outcome('初'.repeat(2000), 'stop', 1), outcome(`${'续'.repeat(2500)}。`, 'stop', 2))
    const { invoke, context, callbacks, command } = setup({
      runtime, writingLanguage, chapterNumber: 2,
      ...(source === 'finalized'
        ? { previousFinalizedContent: previous, continuitySourceContents: { 77: previous } }
        : { selectedCandidateDrafts: [{ chapterNumber: 1, draftId: 31, version: 3, content: previous, required: true }] }),
    })

    await command.execute({ step: {}, context, callbacks })

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])
    for (const [task] of runtime.complete.mock.calls) expect(task.messages[1]!.content).toContain(previous)
    expect(runtime.createRuntime.mock.calls[0]?.[1]?.selection.materialDecision?.included).toContainEqual(
      expect.objectContaining({ sourceId: source === 'finalized' ? 'finalized:77' : 'candidate:31', required: true }),
    )
    expect(invoke).toHaveBeenCalledWith('db:draft-create', expect.objectContaining({
      sourceDependencies: expect.arrayContaining([expect.objectContaining({
        draftId: source === 'finalized' ? 77 : 31,
        contentHash: createHash('sha256').update(previous, 'utf8').digest('hex'),
      })]),
    }), projectPath, expect.anything())
  })

  it('binds the final provider request to only the finalized prose that reached that request', async () => {
    const runtime = fakeRuntime(() => outcome('新章正文。'.repeat(125), 'stop'))
    const overBudget = `林岚把钥匙藏进钟楼。${'过长段落'.repeat(2_000)}`
    const included = '周砚守住码头，林岚折返仓库。'
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 3,
      wordsTarget: 500,
      characters: ['林岚'],
      continuity: [
        {
          draftId: 41,
          chapterNumber: 1,
          chapterTitle: '钟楼',
          chapterNotes: '',
          facts: [{
            category: 'plot',
            entities: ['林岚'],
            statement: '钥匙在钟楼。',
            sourceChapter: 1,
            evidence: '林岚把钥匙藏进钟楼。',
          }],
        },
        {
          draftId: 42,
          chapterNumber: 2,
          chapterTitle: '码头',
          chapterNotes: '',
          facts: [{
            category: 'plot',
            entities: ['林岚'],
            statement: '码头被守住。',
            sourceChapter: 2,
            evidence: included,
          }],
        },
      ],
      continuitySourceContents: { 41: overBudget, 42: included },
      selectedCandidateDrafts: [{
        chapterNumber: 2,
        draftId: 42,
        version: 1,
        content: included,
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    const request = runtime.complete.mock.calls[0]?.[0]
    const prompt = request?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain(included)
    expect(prompt).not.toContain(overBudget)
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({
        sourceDependencies: [{
          kind: 'finalized',
          draftId: 42,
          chapterNumber: 2,
          finalizationId: 'finalization-42',
          contentHash: createHash('sha256').update(included, 'utf8').digest('hex'),
        }],
      }),
      projectPath,
      expect.anything(),
    )
  })

  it.each([1, 2])('compresses five long future plans into per-chapter boundary labels and still prefers required material over the optional target for chapter %i', async chapterNumber => {
    const blueprints = Array.from({ length: 5 }, (_, index) => ({
      chapterNumber: chapterNumber + index + 1,
      title: `后续计划${index + 1}`,
      keyEvents: '后续事件说明。'.repeat(260) + `TAIL_TIMING_${index}_只能在第${chapterNumber + index + 1}章交出钥匙。`,
    }))
    const worldSetting = 'GLOBAL_FACT_铜钥匙只有一把。'
    // P1-1 之后后续计划已被压成边界标签，必需材料的体量改由作者资料承担：
    // 本用例要验的仍是「必需材料永远完整下发，超出可选上限时先裁可选来源」。
    const coreOutline = 'AUTHOR_FACT_铜钥匙只有一把。'.repeat(1_500)
    const previousFinalizedContent = '上一章仍在港口。'.repeat(100) + 'PREVIOUS_TAIL_钥匙仍由林舟保管。'
    const runtime = fakeRuntime(() => outcome('港口发生新的行动。'.repeat(60), 'stop'))
    const { context, callbacks, command } = setup({
      runtime, chapterNumber, wordsTarget: 500, blueprints, worldSetting, coreOutline,
      ...(chapterNumber === 2 ? { previousFinalizedContent } : {}),
      knowledgeResults: [{ text: 'OPTIONAL_REFERENCE_港口背景。', score: 0.9, fileName: 'port.txt' }],
    })

    await command.execute({ step: {}, context, callbacks })

    const materialInput = vi.mocked(assembleChapterMaterials).mock.calls.at(-1)?.[0]
    // P1-1：后续计划不再逐字下发 —— 压成「依章分组的事件要点」（首句 + 80 字上限）。
    const futurePlans = materialInput?.futurePlans ?? ''
    expect(new TextEncoder().encode(futurePlans).length).toBeLessThan(2_000)
    expect(futurePlans).not.toContain('TAIL_TIMING_')
    for (const blueprint of blueprints) {
      expect(futurePlans).toContain(`第${blueprint.chapterNumber}章《${blueprint.title}》`)
      expect(futurePlans).toContain('后续事件说明。')
    }
    expect(runtime.complete).toHaveBeenCalledTimes(1)
    const prompt = runtime.complete.mock.calls[0]?.[0].messages.find(message => message.role === 'user')?.content ?? ''
    for (const blueprint of blueprints) expect(prompt).not.toContain(blueprint.keyEvents)
    expect(prompt).toContain(worldSetting)
    expect(prompt).toContain(coreOutline)
    expect(prompt).not.toContain('OPTIONAL_REFERENCE_')
    const decision = runtime.createRuntime.mock.calls[0]?.[1]?.selection.materialDecision
    expect(decision?.included.filter(item => !item.required)).toHaveLength(0)
    expect(decision?.omitted).toContainEqual(expect.objectContaining({ sourceId: 'reference:0', reason: 'budget', required: false }))
    if (chapterNumber === 2) {
      expect(prompt).toContain('PREVIOUS_TAIL_钥匙仍由林舟保管。')
      expect(decision?.included).toContainEqual(expect.objectContaining({ sourceId: 'finalized:77', required: true }))
    }
  })

  it('stops before the provider with a clear message when required material exceeds the receipt safety limit', async () => {
    const runtime = fakeRuntime(() => outcome('不应到达的正文。'.repeat(200), 'stop'))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      coreOutline: 'a'.repeat(MATERIAL_DECISION_MAX_INPUT_UNITS),
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow('必需材料（作者资料、角色档案、后续计划、上一章正文）超出上下文容量')
    expect(runtime.complete).not.toHaveBeenCalled()
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining(
      '必需材料超出上下文容量（capacity-conflict）：author:required:budget',
    ))
    expectNoDraftPersistence(invoke)
  })

  it('admits a normal predecessor after long author facts fill more than the former draft capacity', async () => {
    const runtime = fakeRuntime(() => outcome('新章正文。'.repeat(125), 'stop'))
    const authorFact = '设'.repeat(5_400)
    const predecessor = '前章正文。'.repeat(230)
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      coreOutline: authorFact,
      selectedCandidateDrafts: [{ chapterNumber: 1, draftId: 31, version: 3, content: predecessor, required: true }],
    })

    await command.execute({ step: {}, context, callbacks })

    const decision = runtime.createRuntime.mock.calls[0]?.[1]?.selection.materialDecision
    expect(decision?.capacity.maxInputUnits).toBe(MATERIAL_DECISION_MAX_INPUT_UNITS)
    expect(decision?.capacity.admittedUnits).toBeGreaterThan(18_000)
    expect(decision?.capacity.admittedUnits).toBeLessThan(24_000)
    expect(decision?.coverage).toEqual({ required: 2, included: 2, complete: true })
    expect(decision?.included.map(item => item.sourceId)).toEqual(expect.arrayContaining(['author:required', 'candidate:31']))
    expect(decision?.included.find(item => item.sourceId === 'candidate:31')?.revision).toBe(3)
    expect(runtime.complete).toHaveBeenCalled()
    expect(invoke).toHaveBeenCalledWith('db:draft-create', expect.objectContaining({
      sourceDependencies: [{ draftId: 31, contentHash: createHash('sha256').update(predecessor, 'utf8').digest('hex') }],
    }), projectPath, expect.anything())
  })

  describe('直接前驱的定稿块是必需连续性材料', () => {
    const endingSentinel = '上一章定稿结尾哨兵。'
    const evidenceLine = '林岚把红色钥匙收进口袋。'
    const previousFinalizedContent = [
      '开场交代。',
      `${evidenceLine}${'铺垫。'.repeat(300)}`,
      '中段。'.repeat(300),
      '过场。'.repeat(300),
      '过场二。'.repeat(250),
      `${'收束。'.repeat(200)}${endingSentinel}`,
    ].join('\n\n')
    const predecessorSetup = (authorFactChars: number, runtime: ReturnType<typeof fakeRuntime>) => setup({
      runtime,
      chapterNumber: 2,
      characters: ['林岚'],
      wordsTarget: 500,
      coreOutline: '设'.repeat(authorFactChars),
      continuity: [{
        draftId: 41,
        chapterNumber: 1,
        chapterTitle: '作者第一章',
        chapterNotes: '',
        facts: [{ category: 'plot', entities: ['林岚'], statement: '林岚收起钥匙。', sourceChapter: 1, evidence: evidenceLine }],
      }],
      previousFinalizedContent,
    })

    it('keeps the complete predecessor beside author facts beyond the optional material target', async () => {
      let observedTask: GenerationTask | undefined
      const runtime = fakeRuntime((_attempt, task) => {
        observedTask = task
        return outcome('新章正文。'.repeat(125), 'stop')
      })
      const { context, callbacks, command } = predecessorSetup(5_600, runtime)

      await command.execute({ step: {}, context, callbacks })

      const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
      expect(runtime.complete).toHaveBeenCalled()
      expect(prompt).toContain(previousFinalizedContent)
      const decision = runtime.createRuntime.mock.calls[0]?.[1]?.selection.materialDecision
      const finalizedItem = decision?.included.find(item => item.sourceId === 'finalized:41')
      expect(finalizedItem).toMatchObject({ required: true })
      expect(finalizedItem?.units).toBeGreaterThan(3_500)
      expect(decision?.coverage).toEqual({ required: 2, included: 2, complete: true })
      expect(decision?.omitted).not.toContainEqual(expect.objectContaining({ sourceId: 'finalized:41', reason: 'budget' }))
    })

    it('dispatches the required ending when author material leaves too little optional room', async () => {
      const runtime = fakeRuntime(() => outcome('新章正文。'.repeat(125), 'stop'))
      const { context, callbacks, command } = predecessorSetup(7_100, runtime)

      await command.execute({ step: {}, context, callbacks })

      expect(runtime.complete).toHaveBeenCalledTimes(1)
      const prompt = runtime.complete.mock.calls[0]?.[0].messages.find(message => message.role === 'user')?.content ?? ''
      expect(prompt).toContain(endingSentinel)
      const decision = runtime.createRuntime.mock.calls[0]?.[1]?.selection.materialDecision
      expect(decision?.capacity.admittedUnits).toBeGreaterThan(24_000)
      expect(decision?.included).toContainEqual(expect.objectContaining({ sourceId: 'finalized:41', required: true }))
    })

    it('independently refuses to start when the direct finalized predecessor did not reach the prompt', async () => {
      // 命令层不信任装配层的保证：来源存在不等于模型收到了它。这里让装配「意外」漏掉定稿块。
      const actual = await vi.importActual<typeof import('../../chapter-materials')>('../../chapter-materials')
      vi.mocked(assembleChapterMaterials).mockImplementationOnce(async input => {
        const bundle = await actual.assembleChapterMaterials(input)
        if (bundle.selection.decision !== 'ready') return bundle
        return { ...bundle, selection: { ...bundle.selection,
          included: bundle.selection.included.filter(material => !material.ref.sourceId.startsWith('finalized:')) } }
      })
      const runtime = fakeRuntime(() => outcome('不应到达的正文。'.repeat(125), 'stop'))
      const { invoke, context, callbacks, command } = predecessorSetup(1_000, runtime)

      await expect(command.execute({ step: {}, context, callbacks }))
        .rejects.toThrow('GENERATION_DRAFT_REQUIRED_PREDECESSOR_NOT_ADMITTED')

      expect(runtime.complete).not.toHaveBeenCalled()
      expectNoDraftPersistence(invoke)
    })
  })

  it('distinguishes author hard constraints from finalized state changes in English', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('New chapter prose. '.repeat(200), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'en-US',
      chapterNumber: 2,
      wordsTarget: 500,
      continuity: [{
        draftId: 41,
        chapterNumber: 1,
        chapterTitle: 'Transfer',
        chapterNotes: '',
        facts: [{
          category: 'character-state',
          entities: ['Maya'],
          statement: 'Maya transferred the key.',
          sourceChapter: 1,
          evidence: 'Maya put the key in Eli’s hand.',
        }],
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain('Finalized excerpts establish only their exact text')
    expect(prompt).toContain('summaries, and currentState are not author facts')
  })

  it('puts an explicit knowledge hint before more than eight generated query terms', async () => {
    const runtime = fakeRuntime(() => outcome('新章正文。'.repeat(125), 'stop'))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      keyEvents: '数据 对峙 异常 标签 旧实验室 陆星辰 系统 警报 第七章',
      characters: ['林晓'],
      knowledgeQueryHint: '作者检索哨兵',
      previousFinalizedContent: '第一章定稿原文。',
    })

    await command.execute({ step: {}, context, callbacks })

    const searchCall = invoke.mock.calls.find(([channel]) => channel === 'kb:search-writing-context')
    expect(searchCall?.[1]).toBe(
      '作者检索哨兵 Chapter Two 数据 对峙 异常 标签 旧实验室 陆星辰 系统 警报 第七章 林晓',
    )
  })

  it.each([1, 2])('sends retrieved planning material in the Chapter %s draft request', async (chapterNumber) => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('本章正文持续推进。'.repeat(60), 'stop')
    })
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber,
      wordsTarget: 500,
      previousFinalizedContent: chapterNumber === 1 ? undefined : '第一章定稿原文。',
      knowledgeResults: [{
        text: '规划资料唯一事实：月桂港的潮汐钟每天倒走十三分钟。',
        score: 0.99,
        fileName: 'world-notes.md',
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    expect(invoke.mock.calls.some(([channel]) => channel === 'kb:search-writing-context')).toBe(true)
    expect(observedTask?.messages.map(message => message.content).join('\n'))
      .toContain('规划资料唯一事实：月桂港的潮汐钟每天倒走十三分钟。')
  })

  it.each([
    { writingLanguage: 'zh-CN' as const,
      completedBoundary: '1. 向前推进：【有来源的历史与候选】中的【定稿原文 · 第N章】（以及作者选入的【未定稿候选 · 第N章】）记录的是本章之前已写成的正文，其中最近一章的结尾就是上一章已完成的最终状态；【本章写作方向与核心任务】和【后续计划边界】不因此成为已发生事件。',
      forbiddenReplay: '不得引用、摘要、回放或重演',
      presentHeadings: ['【有来源的历史与候选】', '【定稿原文 · 第1章', '【本章写作方向与核心任务】', '【后续计划边界'],
      prunedSections: ['【剧情记忆库与前置断点上下文】', '[全局剧情进展]', '[角色状态监控]', '[近期三章简要]', '上一章已完成的结尾状态', '【后续章节大纲预告】', '【知识库资料'] },
    { writingLanguage: 'en-US' as const,
      completedBoundary: '1. The [Finalized manuscript · Chapter N] passages (and any author-selected [Unfinalized candidate · Chapter N] passages) under [Sourced history and candidates] are prose written before this chapter; the end of the latest one is the previous chapter\'s completed state. [Chapter brief] and [Future-plan boundary] do not thereby become completed events.',
      forbiddenReplay: 'Do not quote, summarize, replay, or restage',
      presentHeadings: ['[Sourced history and candidates]', '[Finalized manuscript · Chapter 1', '[Chapter brief]', '[Future-plan boundary'],
      prunedSections: ['[Story memory and previous stopping point]', 'Overall progress:', 'Character states:', 'Recent chapters:', 'Completed ending state of the previous chapter', '[Upcoming chapter blueprints', '[Knowledge-base context]'] },
  ])('marks previous prose as completed history and prunes empty context sections in $writingLanguage', async ({
    writingLanguage,
    completedBoundary,
    forbiddenReplay,
    presentHeadings,
    prunedSections,
  }) => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome(writingLanguage === 'zh-CN'
        ? '新事件继续发生。'.repeat(70)
        : 'A new event moves the story forward. '.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage,
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: writingLanguage === 'zh-CN'
        ? '上一章已经结束。'.repeat(100)
        : 'The previous chapter is complete. '.repeat(100),
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain(completedBoundary)
    expect(prompt).toContain(forbiddenReplay)
    // 第 1 条法则引用的标题必须真实存在；运行时留空的上下文段连同标题一起裁掉。
    for (const heading of presentHeadings) expect(prompt).toContain(heading)
    for (const section of prunedSections) expect(prompt).not.toContain(section)
    expect(prompt).not.toMatch(/\n{3,}/u)
  })

  it('keeps workflow metadata out of both initial and continuation writer chapter briefs', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const keyEvents = '必须保留的创作事件'
    const userGuidance = '必须保留的作者指导'
    const knowledgeQueryHint = 'PRIVATE_QUERY_SENTINEL'
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      keyEvents,
      userGuidance,
      knowledgeQueryHint,
      previousFinalizedContent: '第一章定稿原文。',
    })

    await command.execute({ step: {}, context, callbacks })

    const prompts = runtime.complete.mock.calls.map(([task]) => (
      task.messages.find(message => message.role === 'user')?.content ?? ''
    ))
    expect(prompts).toHaveLength(2)
    for (const prompt of prompts) {
      expect(prompt).toContain(keyEvents)
      expect(prompt).toContain(userGuidance)
      expect(prompt).not.toContain(projectPath)
      expect(prompt).not.toContain(knowledgeQueryHint)
      expect(prompt).not.toContain('"wordsTarget"')
    }
  })

  it('injects guidance and style once while retaining the remaining author configuration', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const globalGuidance = 'GLOBAL-GUIDANCE-ONCE'
    const writingStyle = 'WRITING-STYLE-ONCE'
    const coreOutline = 'AUTHOR-CORE-FACT'
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      globalGuidance,
      writingStyle,
      coreOutline,
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(completePrompt.match(new RegExp(globalGuidance, 'g'))).toHaveLength(1)
    expect(completePrompt.match(new RegExp(writingStyle, 'g'))).toHaveLength(1)
    expect(completePrompt).toContain(coreOutline)
  })

  it.each(['## ', ''])('bounds an explicit long chapter outline with heading prefix %j while keeping only setting-level author facts', async (headingPrefix) => {
    const worldbuilding = [
      '世界规则开始：月桂港每天只有一次退潮。',
      // 必需材料现在也受预算（决定 1B），这份世界设定会同时进入架构与作者资料，
      // 所以长度要留在材料容量之内，同时仍然长到足以验证架构侧的精确去重。
      '港务规则必须服从潮汐钟。'.repeat(300),
      '世界观尾部关键事实：顾舟不会游泳。',
    ].join('\n')
    const synopsis = (outsideChapterSize: number) => `# 全书总纲
全局关键事实：潮门真相只能在终章揭晓。

${headingPrefix}第1章：失钟
第一章非当前内容开始。${'旧案延展。'.repeat(outsideChapterSize)}第一章非当前内容结束。

${headingPrefix}第2章：回港
当前章关键事实：顾舟必须在退潮前拿回潮汐钟。

${headingPrefix}第3章：潮门
第三章非当前内容开始。${'后续延展。'.repeat(outsideChapterSize)}第三章非当前内容结束。

## 全局禁则
全局尾部关键事实：任何人不得提前知道潮门来源。`
    const run = async (outline: string) => {
      const runtime = fakeOutcomes(outcome(`${'正文'.repeat(250)}。`, 'stop'))
      const { context, callbacks, command } = setup({
        runtime,
        chapterNumber: 2,
        wordsTarget: 500,
        previousFinalizedContent: '第一章定稿原文。',
        worldbuilding,
        worldSetting: worldbuilding,
        coreOutline: '作者核心事实：顾舟必须查清潮门来源。',
        synopsis: outline,
      })

      await command.execute({ step: {}, context, callbacks })
      return runtime.complete.mock.calls[0]?.[0].messages
        .find(message => message.role === 'user')?.content ?? ''
    }

    const shortPrompt = await run(synopsis(2))
    const longPrompt = await run(synopsis(4_000))

    expect(longPrompt).toContain('全局关键事实：潮门真相只能在终章揭晓')
    // 章级条目（含当前章）不再进正文：那一段与本章蓝图说的是同一件事，
    // 由 chapter_info 承载（见 docs/plans/llm-probe-observation-plan.md）。
    expect(longPrompt).not.toContain('当前章关键事实：顾舟必须在退潮前拿回潮汐钟')
    expect(longPrompt).toContain('全局尾部关键事实：任何人不得提前知道潮门来源')
    expect(longPrompt).toContain('世界观尾部关键事实：顾舟不会游泳')
    expect(longPrompt).toContain('作者核心事实：顾舟必须查清潮门来源')
    expect(longPrompt).not.toContain('第一章非当前内容开始')
    expect(longPrompt).not.toContain('第三章非当前内容开始')
    expect(longPrompt.length).toBe(shortPrompt.length)
    expect(longPrompt.match(/世界观尾部关键事实：顾舟不会游泳/gu)).toHaveLength(1)
  })

  it('deduplicates architecture against author config when only Markdown formatting differs', async () => {
    // 旧项目保留带 `#` 标题的 Markdown 架构，而作者配置（coreOutline/worldSetting）
    // 存的是同一份内容被剥离 Markdown 后的纯文本。历史实现按逐字节相等判重 →
    // 命中 0 段 → 设定同时以【全书设定池】和【作者资料】两份注入（实测约 26% 冗余）。
    // 六个作者字段都在 promptOnlyConfigKeys 里，不进 novel_config，
    // 所以正确的终态是：每段逐字重复内容在最终 prompt 里只出现一次。
    const premiseParagraph = '前提关键事实：顾舟必须在退潮前拿回潮汐钟。'
    const worldParagraph = '世界观关键事实：潮门只在终章揭晓。'
    const architectureOnly = '架构独有事实：顾舟的父亲在潮门事故中失踪。'
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      // 架构侧是带 Markdown 标题的形态（含一段作者配置里没有的独有事实）：
      premise: `# 故事前提\n\n## 核心\n\n${premiseParagraph}\n\n${architectureOnly}`,
      worldbuilding: `# 世界观\n\n${worldParagraph}`,
      // 作者配置侧是同一内容的纯文本形态：
      coreOutline: `${premiseParagraph}\n\n${worldParagraph}`,
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    // 架构独有的段落必须原样保留。
    expect(completePrompt).toContain(architectureOnly)
    // 与作者配置逐字重复的段落（仅 Markdown 形态不同）在最终 prompt 里只出现一次。
    expect(completePrompt.match(/前提关键事实：顾舟必须在退潮前拿回潮汐钟/gu)).toHaveLength(1)
    expect(completePrompt.match(/世界观关键事实：潮门只在终章揭晓/gu)).toHaveLength(1)
  })

  it('keeps architecture paragraphs that are not duplicated in author config', async () => {
    // 去重只处理逐字重复；架构里独有的段落必须原样保留（不得因规范化而误删）。
    const distinctArchitecture = '架构独有事实：顾舟的父亲在潮门事故中失踪。'
    const shared = '架构重复事实：顾舟必须在退潮前拿回潮汐钟。'
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      premise: `# 故事前提\n\n${shared}\n\n${distinctArchitecture}`,
      coreOutline: shared,
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(completePrompt).toContain(distinctArchitecture)
    expect(completePrompt.match(/架构重复事实：顾舟必须在退潮前拿回潮汐钟/gu)).toHaveLength(1)
  })

  it('injects reference works as a dedicated block outside the authoritative novel config', async () => {
    // 参考作品属于「表达层」配置：只借鉴调性与节奏，不是必须兑现的作者事实。
    // 它必须进 dedicated 段落（与文风同级），且从 novel_config JSON 里移出，
    // 避免模型把「参考作品」误读成硬性事实约束。
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const referenceWorks = '《诡秘之主》：克苏鲁式悬疑，长线伏笔，冷调叙述。'
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      writingStyle: '冷峻克制的第三人称限知。',
      referenceWorks,
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    // [1] 参考作品以独立段落注入，原文可见。
    expect(completePrompt).toContain('【参考作品（如有，借鉴其体系/机制/调性，禁止照搬的条款必须遵守；不是必须兑现的作者事实）】')
    expect(completePrompt).toContain(referenceWorks)
    // [2] 参考作品不得出现在【不可偏离的作者事实】的 novel_config JSON 里。
    const configSection = completePrompt.split('小说配置：')[1] ?? ''
    expect(configSection).not.toContain(referenceWorks)
    // [3] 参考作品的语义边界说明必须同时存在于提示词中（防止被当作硬约束）。
    expect(completePrompt).toContain('不是必须兑现的作者事实')
  })

  it('自由文本按步骤分区：正文侧只吃「正文」档与未标注段', async () => {
    // 与架构侧的用例（architecture.command.test.ts）配对：同一段自由文本，两侧看到的内容互补。
    // 作者裁定：架构标签的内容仅供主架构使用，大纲与正文不该重复吃上层材料。
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      globalGuidance: [
        '【适用：架构】',
        '架构侧专用：弧光必须三层嵌套。',
        '【适用：正文】',
        '正文侧专用：一句一段。',
      ].join('\n'),
      referenceWorks: [
        '未标注段：防抄袭禁则，两边都遵守。',
        '【适用：架构】',
        '架构侧专用：借它的体系设计手法。',
        '【适用：正文】',
        '正文侧专用：对话只承载推进信息。',
      ].join('\n'),
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    // 未标注段 + 正文档 → 正文侧必须看得到。
    expect(completePrompt).toContain('防抄袭禁则')
    expect(completePrompt).toContain('正文侧专用：一句一段。')
    expect(completePrompt).toContain('正文侧专用：对话只承载推进信息。')
    // 架构档 → 正文侧必须看不到。
    expect(completePrompt).not.toContain('架构侧专用')
    // 标签行本身永不进 prompt。
    expect(completePrompt).not.toContain('【适用：')
  })

  it('prunes the reference-works block when no reference works are configured', async () => {
    // 未配置参考作品时，【参考作品（如有...）】整段（含标题）必须被清除，
    // 不得给模型留下空标题或半截模板。
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({ runtime, wordsTarget: 500 })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(completePrompt).not.toContain('【参考作品（如有')
    expect(completePrompt).not.toContain('{{reference_works}}')
  })

  it('keeps the reference-works block in the en-US first and next chapter templates', async () => {
    // 中英模板必须对称：en-US 草稿模板也要有参考作品段，否则英文项目会丢失该配置。
    const enFirst = EN_US_BUILTIN_PROMPTS.first_chapter_draft
    const enNext = EN_US_BUILTIN_PROMPTS.next_chapter_draft
    expect(enFirst.content).toContain('{{reference_works}}')
    expect(enFirst.content).toContain('not author facts that must be honored')
    expect(enNext.content).toContain('{{reference_works}}')
    expect(enNext.content).toContain('not author facts that must be honored')
    // 中文内置模板同样必须声明 reference_works 变量，供变量替换解析。
    const zhFirst = BUILTIN_PROMPTS.find(template => template.key === 'first_chapter_draft')
    const zhNext = BUILTIN_PROMPTS.find(template => template.key === 'next_chapter_draft')
    expect(Object.keys(zhFirst?.variables ?? {})).toContain('reference_works')
    expect(Object.keys(zhNext?.variables ?? {})).toContain('reference_works')
  })

  it.each([
    { writingLanguage: 'zh-CN' as const, heading: '【参考作品（如有，借鉴其体系/机制/调性，禁止照搬的条款必须遵守；不是必须兑现的作者事实）】' },
    { writingLanguage: 'en-US' as const, heading: '[Reference works — borrow systems/mechanics/tone; obey stated prohibitions; not author facts that must be honored]' },
  ])('injects reference works in the $writingLanguage draft prompt for chapter 2', async ({ writingLanguage, heading }) => {
    const referenceWorks = writingLanguage === 'zh-CN'
      ? '《长夜余火》：废土旅途，克制白描。'
      : '"The Road": sparse post-apocalyptic prose, restrained tone.'
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      // 参考作品块只在初始请求的模板正文里；续写轮走 draftAuthorMaterialBlock，不携带该段。
      // 2026-10-17 P8 之后首稿可能短于合格线而触发续写，故只锁第一个请求。
      observedTask ??= task
      return outcome(writingLanguage === 'zh-CN' ? '新事件继续发生。'.repeat(70) : 'A new event unfolds in the city. '.repeat(60), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime, wordsTarget: 500, chapterNumber: 2, writingLanguage, referenceWorks,
      previousFinalizedContent: '上一章已完成的结尾状态。',
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(completePrompt).toContain(heading)
    expect(completePrompt).toContain(referenceWorks)
  })

  // ---------------------------------------------------------------------------
  // v7（2026-10-24）平台节奏画像进正文链。锁三件事：
  //   ① 有值时进首稿、且只出现一次、位置在本章任务之前；
  //   ② 空值时接缝逐字节不变（老项目升级后行为不动，`rhythm-profiles.ts` 的「空 = 中性」）；
  //   ③ 第 1 章不受影响（本次范围只到后续章，首章有自己的「黄金第一章」法则）。
  // ---------------------------------------------------------------------------
  it.each([
    { writingLanguage: 'zh-CN' as const, rhythmProfile: 'fanqie', heading: '【节奏推荐（如有，由平台画像注入；只约束节奏与兑现频率，不改变本章任务）】', body: '番茄向（强钩子、快兑现）' },
    { writingLanguage: 'en-US' as const, rhythmProfile: 'qidian', heading: '[Rhythm profile (if any)', body: 'Qidian style (slow build, progression-driven)' },
  ])('injects the platform rhythm profile once into the $writingLanguage draft prompt for chapter 2 ($rhythmProfile)', async ({ writingLanguage, rhythmProfile, heading, body }) => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask ??= task
      return outcome(writingLanguage === 'zh-CN' ? '新事件继续发生。'.repeat(70) : 'A new event unfolds in the city. '.repeat(60), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime, wordsTarget: 500, chapterNumber: 2, writingLanguage, rhythmProfile,
      previousFinalizedContent: '上一章已完成的结尾状态。',
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(completePrompt).toContain(heading)
    expect(completePrompt).toContain(body)
    // 只注入一次：同一轮出现两遍等于模型收到两份措辞
    expect(completePrompt.split(body)).toHaveLength(2)
    // 位置：画像紧跟在自己的标题之后。不比「在本章任务之前」——`[Chapter brief]` 这个串
    // 在材料块的时间连续性规则里也出现，跨块比较没有意义；块内位置由 prompt-language-contract
    // 的字节级等价用例锁（那里直接断言块字面量逐字存在于模板 content）。
    expect(completePrompt.indexOf(heading)).toBeGreaterThanOrEqual(0)
    expect(completePrompt.indexOf(body)).toBeGreaterThan(completePrompt.indexOf(heading))
  })

  it('keeps the chapter-2 draft seam byte-identical when the rhythm profile is empty', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask ??= task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime, wordsTarget: 500, chapterNumber: 2, writingLanguage: 'zh-CN',
      previousFinalizedContent: '上一章已完成的结尾状态。',
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(completePrompt).not.toContain('【节奏推荐')
    expect(completePrompt).not.toContain('{{rhythm_profile}}')
    // 空画像时整块连标题一起裁掉，开场句直接接本章任务。
    // 2026-11-08 补显式任务锚点：开场句改成点名本章（比较仍是逐字相等，只换了被钉的那一句）。
    // 标题不再进模板首句（无标题章会渲染出空书名号），改由末尾 chapterTaskAnchorText 承载。
    expect(completePrompt).toContain('你正在连载写作这部小说，本次要完成的是第 2 章 —— 这是新的一章，不是接着上一章往下写。\n\n【本章写作方向与核心任务】')
  })

  it('names the chapter without empty title brackets when the chapter has no title', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime, chapterNumber: 2, wordsTarget: 500, chapterTitle: '',
      previousFinalizedContent: '上一章已完成的结尾状态。',
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    // 章号在自然语言里明确出现；无标题时模板首句与末尾锚点都不得出现空书名号。
    expect(completePrompt).toContain('本次要完成的是第 2 章')
    expect(completePrompt).not.toContain('《》')
    expect(completePrompt).toContain('【本次任务】\n本次只写第 2 章：')
  })

  it('does not inject the rhythm profile into the opening-chapter prompt', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask ??= task
      return outcome('新事件继续发生。'.repeat(70), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime, wordsTarget: 500, chapterNumber: 1, writingLanguage: 'zh-CN', rhythmProfile: 'fanqie',
    })

    await command.execute({ step: {}, context, callbacks })

    const completePrompt = observedTask?.messages.map(message => message.content).join('\n') ?? ''
    expect(completePrompt).not.toContain('【节奏推荐')
    expect(completePrompt).not.toContain('番茄向')
  })

  // ---------------------------------------------------------------------------
  // P1 · Phase 0 —— 逐字重复的「量化断言」（零业务改动）
  //
  // 目的有两个，且都不是改行为：
  //   1) 作为**证据**：把「同一份作者原文在同一轮请求里被装了几遍」变成可执行事实，
  //      而不是靠肉眼估读。P1 的收益判断以此为准。
  //   2) 作为**护栏**：Phase 1 改构成时，这些断言负责发现「去重去过头」（把不该删的删了）。
  //
  // 口径严格按作者界定：只数**逐字/近乎逐字的重复**，不处理语义重复。
  // 判据 = 某个作者原文串在**单次请求**（system + user 合计）里的出现次数。
  //
  // 重要：这里断言的是「单次请求内」的次数，**不是**「整次生成内」的次数。
  // 多轮之间重复发送是架构决定的（无状态全量请求），I1 不承诺消除它，见 p1-literal-dedup.md §3.2.5。
  // ---------------------------------------------------------------------------
  describe('P1 Phase 0 · literal duplication counts (assertion only, no behavior change)', () => {
    /** 数一段原文在单次请求（把该请求的 system + user 拼起来）里逐字出现的次数。 */
    const occurrencesInRequest = (task: GenerationTask, needle: string): number => {
      const joined = task.messages.map(message => message.content).join('\n')
      if (!needle) throw new Error('occurrencesInRequest 需要一个非空 needle')
      return joined.split(needle).length - 1
    }

    /** 取第 index 个物理请求（0 = 初始请求），供多轮场景逐请求核对。 */
    const requestTasks = (runtime: ReturnType<typeof fakeRuntime>): GenerationTask[] =>
      runtime.complete.mock.calls.map(([task]) => task)

    it('D1: 同一份作者资料在**单次请求内**只出现一次（Phase 1 已收敛为 1/1）', async () => {
      // 构造：一章首轮被 length 截断 → 触发一次自动续写。
      // 作者资料哨兵同时出现在【本章蓝图/执行合同】与 chapterMaterials 里，
      // 若某次请求把这份资料整体再装一遍，它在同一轮里就会出现 2 次。
      const authorFactSentinel = 'AUTHOR_FACT_SENTINEL_林舟必须在退潮前拿回潮汐钟'
      const runtime = fakeOutcomes(
        outcome('初'.repeat(100), 'length', 1),
        outcome(`${'续'.repeat(400)}。`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1,
        keyEvents: authorFactSentinel,
      })

      await command.execute({ step: {}, context, callbacks })

      const tasks = requestTasks(runtime)
      expect(tasks.length).toBeGreaterThanOrEqual(2)
      const initialCount = occurrencesInRequest(tasks[0]!, authorFactSentinel)
      const continuationCount = occurrencesInRequest(tasks[1]!, authorFactSentinel)

      // ── Phase 0 实测 2/2 → Phase 1 修复后 1/1 ──
      // 修复方式：内置模板已渲染 {{chapter_info}}（其 JSON 逐字含作者三字段）时，
      // 不再追加「作者原文重列」authorItems 兜底（见 generate-draft.command.ts 的 templateRendersChapterInfo）。
      // 自定义模板若删掉 {{chapter_info}}，兜底仍会注入（由 retains all three author fields 那条护栏保证）。
      expect({ initialCount, continuationCount }).toEqual({ initialCount: 1, continuationCount: 1 })
    })

    it('D2/D3: 架构/作者配置的逐字重复段落在**初始请求内**只出现一次（护栏）', async () => {
      // 【作者资料】段（来自 chapterMaterials）与【全书设定池】（来自 template.content）
      // 内容重叠，若并排拼接，同一段设定会在同一轮里出现 2 次。
      // 既有去重（readArchitecture 的规范化指纹）已把这条压到 1 —— 这条断言是**护栏**，
      // 防止 Phase 1 顺手把它改回重复，或误删架构独有段落。
      const sharedArchitectureFact = 'DUP_FACT_SENTINEL_潮门只在终章揭晓'
      const architectureOnly = 'ARCH_ONLY_SENTINEL_顾舟的父亲在潮门事故中失踪'
      let observedTask: GenerationTask | undefined
      const runtime = fakeRuntime((_attempt, task) => {
        observedTask = task
        return outcome('新事件继续发生。'.repeat(70), 'stop')
      })
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500,
        premise: `# 故事前提\n\n${sharedArchitectureFact}\n\n${architectureOnly}`,
        coreOutline: sharedArchitectureFact,
      })

      await command.execute({ step: {}, context, callbacks })

      const completePrompt = observedTask!.messages.map(message => message.content).join('\n')
      expect(completePrompt.match(new RegExp(sharedArchitectureFact, 'gu'))).toHaveLength(1)
      expect(completePrompt).toContain(architectureOnly)
    })

    it('D3: 全局写作要求（globalGuidance）在**单次续写请求内**只出现一次（护栏）', async () => {
      const guidanceSentinel = 'GLOBAL_GUIDANCE_SENTINEL_全程克制的白描，避免抒情'
      const runtime = fakeOutcomes(
        outcome('初'.repeat(100), 'length', 1),
        outcome(`${'续'.repeat(400)}。`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1,
        globalGuidance: guidanceSentinel,
      })

      await command.execute({ step: {}, context, callbacks })

      const joined = requestTasks(runtime)[1]!.messages.map(message => message.content).join('\n')
      // 2026-10-10 实测为 1：续写请求的 system 不含 globalGuidance，只在 user 的资料块里有一份。
      expect(joined.match(new RegExp(guidanceSentinel, 'gu'))).toHaveLength(1)
    })

    it('D7: 篇幅合同在**单次续写请求内**只出现一次（护栏）', async () => {
      const runtime = fakeOutcomes(
        outcome('初'.repeat(100), 'length', 1),
        outcome(`${'续'.repeat(400)}。`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1,
      })

      await command.execute({ step: {}, context, callbacks })

      const joined = requestTasks(runtime)[1]!.messages.map(message => message.content).join('\n')
      // 2026-10-10 实测为 1：续写 prompt 内嵌一份，system 的 rules 里没有第二份。
      expect(joined.match(/【本章篇幅合同】/gu) ?? []).toHaveLength(1)
    })

    it('D6: 作者本章指导（user_guidance）在**单次请求内**只出现一次（Phase 2 已收敛）', async () => {
      const guidance = 'USER_GUIDANCE_SENTINEL_四拍灯码只有陆霁知道；用克制语气叙述'
      const runtime = fakeOutcomes(
        outcome('初'.repeat(100), 'length', 1),
        outcome(`${'续'.repeat(400)}。`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1, userGuidance: guidance,
      })

      await command.execute({ step: {}, context, callbacks })

      const tasks = requestTasks(runtime)
      const sys = tasks[0]!.messages.find(m => m.role === 'system')!.content
      const usr = tasks[0]!.messages.find(m => m.role === 'user')!.content
      // Phase 0 实测：初始请求 user 内 2 处（★额外指导★ 块 + 蓝图 JSON 的 "userGuidance"）。
      // Phase 2 修复：初始请求的蓝图渲染投影里移除 userGuidance，只留 ★ 块 → 收敛为 1 处。
      // system 消息里**没有** user_guidance（getSystemRole 只取 systemRole + 通用合同）。
      expect(sys.includes(guidance)).toBe(false)
      expect(usr.split(guidance)).toHaveLength(2)
      // ★ 块仍在（约束链不丢），蓝图 JSON 里不再重复。
      expect(usr).toContain('★')
      expect(usr.includes('"userGuidance"')).toBe(false)

      // 续写请求没有 ★ 块，userGuidance 必须继续由蓝图 JSON 承载 → 整次生成内仍恰好 1 次/请求。
      const continuation = tasks[1]!.messages.find(m => m.role === 'user')!.content
      expect(continuation).not.toContain('★')
      expect(continuation.split(guidance)).toHaveLength(2)
      expect(continuation).toContain('"userGuidance"')
    })

    it('P8 D6: 续写轮携带本步生成规则（taskGuidance 与内置 systemSuffix）', async () => {
      // 回归护栏：续写 prompt 历史上只复刻「材料」不复刻「规则」，
      // 任何写在模板正文 / taskGuidance / systemSuffix 的风格约束都会在续写轮静默失效。
      const guidance = 'USER_GUIDANCE_SENTINEL_D6_必须主动试探规则'
      // wordsTarget 500 → 合格线 425 / 上限 650；首稿 100 触发续写，续写补到 500 正好落在带内（不再触发压缩）。
      const runtime = fakeOutcomes(
        outcome('初'.repeat(100), 'length', 1),
        outcome(`${'续'.repeat(400)}。`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1, userGuidance: guidance,
      })

      await command.execute({ step: {}, context, callbacks })

      const continuation = runtime.complete.mock.calls[1]![0].messages
        .find(m => m.role === 'user')!.content
      expect(continuation).toContain('【本章生成规则（续写与压缩同样适用）】')
      // 规则来自内置 systemSuffix（P2 的具体生成要求 / AI 味反制）
      expect(continuation).toContain('写满合格线之后才允许按本章结束状态收束')
      expect(continuation).toContain('禁止归纳式收束')
      // 作者的额外指导仍只由蓝图 JSON 承载一次，不出现 ★ 块（否则就是同一轮装两遍）
      expect(continuation).not.toContain('★')
      expect(continuation.split(guidance)).toHaveLength(2)
    })
  })

  it.each([
    {
      writingLanguage: 'zh-CN' as const,
      ...FINALIZED_FACT_PRECEDENCE['zh-CN'],
      continuationContext: '【本章已写正文全文】',
    },
    {
      writingLanguage: 'en-US' as const,
      ...FINALIZED_FACT_PRECEDENCE['en-US'],
      continuationContext: '[Full existing manuscript for this chapter]',
    },
  ])('puts the $writingLanguage finalized-fact precedence rule in initial and continuation requests', async ({
    writingLanguage, heading, unresolved, verification, planDecision, supportedDecision, authorBoundary, noRetroactiveExecution,
    newAction, actionConsistency,
    timeRuleStart, timeRuleEnd, lengthContract, continuationContext,
  }) => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const { context, callbacks, command } = setup({
      runtime, wordsTarget: 500, writingLanguage, chapterNumber: 2, keyEvents: '核查遇阻；承担代价',
      previousFinalizedContent: '作者更正：林澄撤回先前核查安排。',
    })

    await command.execute({ step: {}, context, callbacks })

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])
    const [initialTask, continuationTask] = runtime.complete.mock.calls.map(([task]) => task)
    const initial = initialTask!.messages[0]!.content
    const continuation = continuationTask!.messages[0]!.content
    expect(initial.includes(heading)).toBe(true)
    const rule = initial.split(`${heading}\n`)[1]
    expect(rule).toContain(unresolved)
    expect(rule).toContain(verification)
    for (const anchor of [planDecision, supportedDecision, authorBoundary, noRetroactiveExecution, newAction, actionConsistency]) expect(rule).toContain(anchor)
    expect(initial).toContain(timeRuleStart)
    expect(initial).toContain(timeRuleEnd)
    expect(initial.split(heading)).toHaveLength(2)
    expect(continuation).toBe(initial)
    expect(continuation).toContain(timeRuleStart)
    expect(continuation).toContain(timeRuleEnd)
    expect(continuation.split(heading)).toHaveLength(2)
    for (const task of [initialTask!, continuationTask!]) {
      expect(task.messages.map(message => message.role)).toEqual(['system', 'user'])
      const user = task.messages[1]!.content
      expect(user).not.toContain(heading)
      expect(user).toContain(lengthContract)
      // 阶段 1：`keyEvents` 结构化后，`；` 按既有切分规则归一为两条，进 JSON 载荷时
      // 以换行连接（`JSON.stringify` 转义为字面 `\n`）—— 条目集合不变，仅分隔符归一。
      expect(user).toContain('核查遇阻\\n承担代价')
      expect(user).toContain('作者更正：林澄撤回先前核查安排。')
      expect(task.messages[0]!.content).not.toContain('核查遇阻\\n承担代价')
      expect(task.messages[0]!.content).not.toContain('作者更正：林澄撤回先前核查安排。')
    }
    expect(continuationTask!.messages[1]!.content).toContain(continuationContext)
  })

  describe('CH1-K2 · 叙述语域材料块（语域声明 ＋ 成对示例）', () => {
    /** 取第 index 个物理请求（0 = 初始请求）的 system 全文。 */
    const systemTextOf = (runtime: ReturnType<typeof fakeRuntime>, index: number): string =>
      runtime.complete.mock.calls[index]![0].messages.filter(message => message.role === 'system')
        .map(message => message.content).join('\n')

    /** 取第 index 个物理请求（0 = 初始请求）的 user 全文（材料块所在处）。 */
    const userTextOf = (runtime: ReturnType<typeof fakeRuntime>, index: number): string =>
      runtime.complete.mock.calls[index]![0].messages.filter(message => message.role === 'user')
        .map(message => message.content).join('\n')

    const forceContinuation = () => fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )

    /**
     * 改前样本 ↔ 批语件对照（补正 02 要求逐条可追溯）。
     * 件：`review/chapter1-critique-20261202.md`；`clause` = 批语条号，`line` = 件内行号，
     * `text` = 块里实际出现的改前句（件内原文可能不带句号）。四类病灶各至少 1 条。
     * 注：类 1 的 5 条批语在件内只按类列示、未逐条标号，条号按件内列示顺序对应（**不确定**）。
     */
    const SOURCE_SAMPLES = [
      { kind: '后置', clause: 2, line: 20, text: '黄的。' },
      { kind: '后置', clause: 18, line: 24, text: '火苗他没往上递。' },
      { kind: '散句', clause: 4, line: 29, text: '指缝里的锈蹭在袋面上，一道一道。' },
      { kind: '散句', clause: 7, line: 30, text: '指腹上留了一层红' },
      { kind: '省略', clause: 8, line: 35, text: '怕割手。' },
      { kind: '平铺', clause: 12, line: 40, text: '拎秤那只手把秤钩捏得死紧，钩尖在掌心里硌出一道印，硌完了才松开。' },
    ] as const

    it('续写请求里【叙述语域】夹在【全局写作要求】与【文风要求】之间，且整轮只出现一次', async () => {
      const runtime = forceContinuation()
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1,
        globalGuidance: 'REGISTER_GUIDANCE_SENTINEL_先写景再写人',
        writingStyle: 'REGISTER_STYLE_SENTINEL_冷色短句',
      })

      await command.execute({ step: {}, context, callbacks })
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])

      const user = userTextOf(runtime, 1)
      const order = ['【全局写作要求】', '【叙述语域】', '【文风要求】', '【文风适用边界】']
        .map(marker => user.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      // 不重复装载：材料块只 1 份，system 侧没有第二份（对齐 D3 护栏写法）。
      expect(user.match(/【叙述语域】/gu) ?? []).toHaveLength(1)
      expect(systemTextOf(runtime, 1)).not.toContain('【叙述语域】')
      // 哨兵核位：块在作者全局要求之后、文风之前，不是被挪到块尾。
      expect(user.indexOf('REGISTER_GUIDANCE_SENTINEL_先写景再写人')).toBeLessThan(user.indexOf('【叙述语域】'))
      expect(user.indexOf('【叙述语域】')).toBeLessThan(user.indexOf('REGISTER_STYLE_SENTINEL_冷色短句'))
    })

    it('改前样本 ≥3 组、两侧各 ≤40 字，且每条都能对上批语件的条号与行号', async () => {
      const runtime = forceContinuation()
      const { context, callbacks, command } = setup({ runtime, wordsTarget: 500, chapterNumber: 1 })

      await command.execute({ step: {}, context, callbacks })
      const lines = userTextOf(runtime, 1).split('\n').filter(line => line.startsWith('- 原句'))
      expect(lines.length).toBe(SOURCE_SAMPLES.length)
      expect(lines.length).toBeGreaterThanOrEqual(3)
      // 四类真病灶各至少 1 条（补正 02）。
      for (const kind of ['后置', '散句', '省略', '平铺']) {
        expect(lines.some(line => line.includes(`（${kind}）`))).toBe(true)
      }
      for (const sample of SOURCE_SAMPLES) {
        // 逐条可追溯：改前句逐字出现在块里，且与声明的批语条号/行号同条。
        const line = lines.find(candidate => candidate.includes(`「${sample.text}」`))
        expect(line, sample.text).toBeDefined()
        expect(line!).toContain(`→ 改法`)
      }
      for (const line of lines) {
        const [left, right] = line.split('→')
        const quoted = (part: string) => [...part!.matchAll(/「([^」]*)」/gu)].map(match => match[1]!).join('')
        // 改前可能是两个紧邻的碎句（类 2），合并计长；两侧都 ≤40 字。
        expect(quoted(left!).length).toBeGreaterThan(0)
        expect(quoted(right!).length).toBeGreaterThan(0)
        expect(quoted(left!).length).toBeLessThanOrEqual(40)
        expect(quoted(right!).length).toBeLessThanOrEqual(40)
      }
    })

    it('英文稿用同名英文块，位置与中文一致', async () => {
      const runtime = fakeOutcomes(
        outcome('start '.repeat(50), 'length', 1),
        outcome(`${'more '.repeat(200)}end.`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 300, chapterNumber: 1, writingLanguage: 'en-US',
      })

      await command.execute({ step: {}, context, callbacks })
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])

      const user = userTextOf(runtime, 1)
      const order = ['[Project-wide writing guidance]', '[Narrative register]', '[Writing style]', '[Writing-style applicability]']
        .map(marker => user.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(user.match(/\[Narrative register\]/gu) ?? []).toHaveLength(1)
      expect(user).not.toContain('【叙述语域】')
      expect(user.split('\n').filter(line => line.startsWith('- Original')).length).toBe(SOURCE_SAMPLES.length)
    })

    it('首稿请求也吃到同一块【叙述语域】，落在【全局写作要求】之后、【文风要求（如有）】之前', async () => {
      const runtime = forceContinuation()
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1,
        globalGuidance: 'REGISTER_INITIAL_SENTINEL_先写景再写人',
        writingStyle: 'REGISTER_STYLE_SENTINEL_冷色短句',
      })

      await command.execute({ step: {}, context, callbacks })
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])

      // 首稿（第 0 个请求）：文风块头来自模板正文，写作「文风要求（如有）」。
      const initial = userTextOf(runtime, 0)
      expect(initial.match(/【叙述语域】/gu) ?? []).toHaveLength(1)
      expect(systemTextOf(runtime, 0)).not.toContain('【叙述语域】')
      const order = ['【全局写作要求】', '【叙述语域】', '【文风要求（如有）】'].map(marker => initial.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(initial.indexOf('REGISTER_INITIAL_SENTINEL_先写景再写人')).toBeLessThan(initial.indexOf('【叙述语域】'))
      expect(initial.indexOf('【叙述语域】')).toBeLessThan(initial.indexOf('REGISTER_STYLE_SENTINEL_冷色短句'))

      // 同一次生成里，续写请求也带，且各 1 份；两处正文一字不差（同一常量，不另写一份）。
      const continuation = userTextOf(runtime, 1)
      expect(continuation.match(/【叙述语域】/gu) ?? []).toHaveLength(1)
      const blockText = initial.slice(initial.indexOf('【叙述语域】'), initial.indexOf('【文风要求（如有）】')).trimEnd()
      expect(blockText.split('\n').filter(line => line.startsWith('- 原句'))).toHaveLength(SOURCE_SAMPLES.length)
      expect(continuation).toContain(blockText)
    })

    it('压缩请求同样带【叙述语域】，仍在【全局写作要求】之后、【文风要求】之前', async () => {
      const draft = `${'长'.repeat(2700)}。`
      const condensed = `${'缩'.repeat(2000)}。`
      const runtime = fakeOutcomes(outcome(draft, 'stop', 1), outcome(condensed, 'stop', 2))
      const { context, callbacks, command } = setup({ runtime, wordsPerChapter: 2000, wordsTarget: 2000 })

      await command.execute({ step: {}, context, callbacks })
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-condense'])

      const condense = userTextOf(runtime, 1)
      expect(condense.match(/【叙述语域】/gu) ?? []).toHaveLength(1)
      const order = ['【本章蓝图】', '【全局写作要求】', '【叙述语域】', '【文风要求】'].map(marker => condense.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
    })

    it('英文首稿用 [Narrative register]，位置在 [Project-wide writing guidance] 之后、[Writing style] 之前', async () => {
      const runtime = fakeOutcomes(
        outcome('start '.repeat(50), 'length', 1),
        outcome(`${'more '.repeat(200)}end.`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 300, chapterNumber: 1, writingLanguage: 'en-US',
      })

      await command.execute({ step: {}, context, callbacks })
      const initial = userTextOf(runtime, 0)
      expect(initial.match(/\[Narrative register\]/gu) ?? []).toHaveLength(1)
      const order = ['[Project-wide writing guidance]', '[Narrative register]', '[Writing style]'].map(marker => initial.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(initial).not.toContain('【叙述语域】')
      expect(userTextOf(runtime, 1).match(/\[Narrative register\]/gu) ?? []).toHaveLength(1)
    })
  })

  describe('CARD-1205 · AI 味三层闸门（规则块位置 ＋ 扫描日志）', () => {
    const AI_SLOP_HEADING = '【AI 味硬规则】'
    const systemTextOf = (runtime: ReturnType<typeof fakeRuntime>, index: number): string =>
      runtime.complete.mock.calls[index]![0].messages.filter(message => message.role === 'system')
        .map(message => message.content).join('\n')
    const userTextOf = (runtime: ReturnType<typeof fakeRuntime>, index: number): string =>
      runtime.complete.mock.calls[index]![0].messages.filter(message => message.role === 'user')
        .map(message => message.content).join('\n')
    const forceContinuation = () => fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    /**
     * 含 `深吸一口气`（B1-21，high）的合格正文：**每句都不一样**，否则会被
     * `assertNotDegenerateVisibleText` 的复读闸拦在落库之前（本组用例要测的是旁路日志）。
     */
    const slopDraft = () => `他深吸一口气，把手按在桌上。\n\n${
      Array.from({ length: 30 }, (_, index) => `巷口第${index}块砖还在，他抬脚绕过去，没踩。`).join('')}`

    it('T7 · 首稿与续写请求里规则块都夹在【叙述语域】之后、【文风要求】之前，且全轮只出现一次', async () => {
      const runtime = forceContinuation()
      const { context, callbacks, command } = setup({
        runtime, wordsTarget: 500, chapterNumber: 1,
        globalGuidance: 'AI_SLOP_GUIDANCE_SENTINEL_先写景再写人',
        writingStyle: 'AI_SLOP_STYLE_SENTINEL_冷色短句',
      })

      await command.execute({ step: {}, context, callbacks })
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])

      // 首稿：文风块头来自模板正文，写作「文风要求（如有）」。
      const initial = userTextOf(runtime, 0)
      const initialOrder = ['【全局写作要求】', '【叙述语域】', AI_SLOP_HEADING, '【文风要求（如有）】'].map(marker => initial.indexOf(marker))
      expect(initialOrder.every(index => index >= 0)).toBe(true)
      expect(initialOrder).toEqual([...initialOrder].sort((left, right) => left - right))
      expect(initial.match(/【AI 味硬规则】/gu) ?? []).toHaveLength(1)
      expect(systemTextOf(runtime, 0)).not.toContain(AI_SLOP_HEADING)

      // 续写：材料块里五段顺序与 K2 断言同一语序，AI 味块落在语域与文风之间。
      const continuation = userTextOf(runtime, 1)
      const order = ['【全局写作要求】', '【叙述语域】', AI_SLOP_HEADING, '【文风要求】', '【文风适用边界】']
        .map(marker => continuation.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(continuation.match(/【AI 味硬规则】/gu) ?? []).toHaveLength(1)
      expect(systemTextOf(runtime, 1)).not.toContain(AI_SLOP_HEADING)

    })

    it('CARD-1206 · 正文引用块名不夺锚点：作者原文写【文风适用边界】时，块仍插在真块头之前', async () => {
      const builtin = BUILTIN_PROMPTS.find(template => template.key === 'first_chapter_draft')!
      const runtime = fakeOutcomes(outcome('正'.repeat(900), 'stop'))
      // 作者原文里出现块名引用，且**排在真块头之前** —— 旧实现按 `indexOf` 取第一次命中的
      // 位置，会把语域块插进这句话中间，并把 AI 味块再插进语域块里的同一处引用。
      const authorText = '作者原话：本章照【文风适用边界】里那条写，不逐条兑现。'
      const { context, callbacks, command } = setup({
        runtime,
        wordsTarget: 900,
        customDraftTemplate: {
          ...builtin,
          writingLanguage: 'zh-CN',
          systemSuffix: '',
          requiredContextVariables: [],
          content: `自定义正文任务。\n\n${authorText}\n\n【文风要求（如有）】\n见上文。\n`,
        },
      })

      await command.execute({ step: {}, context, callbacks })

      const initial = userTextOf(runtime, 0)
      // ① 作者原文整段连续：没被块劈开。
      expect(initial).toContain(authorText)
      // ② 两个块都落在原文之后、真块头之前，语序仍是 语域 → AI 味 → 文风。
      const order = ['【叙述语域】', AI_SLOP_HEADING, '【文风要求（如有）】']
        .map(marker => headingIndexRaw(initial, marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(initial.indexOf(authorText)).toBeLessThan(order[0]!)
      expect(initial.match(/【叙述语域】/gu) ?? []).toHaveLength(1)
      expect(initial.match(/【AI 味硬规则】/gu) ?? []).toHaveLength(1)
    })

    it('CARD-1206 · 正文提到块名时两块仍被注入（不得因 includes 命中而整块跳过）', async () => {
      const builtin = BUILTIN_PROMPTS.find(template => template.key === 'first_chapter_draft')!
      const runtime = fakeOutcomes(outcome('正'.repeat(900), 'stop'))
      // 作者原文里点名两个块。旧实现用 `prompt.includes(heading)` 判断「模板已带块头」，
      // 正文一提到块名就 return，两块**整块缺失**（句子完整、顺序正常、测试还绿）。
      const authorText = '作者原话：【叙述语域】和【AI 味硬规则】这两块都按默认来。'
      const { context, callbacks, command } = setup({
        runtime,
        wordsTarget: 900,
        customDraftTemplate: {
          ...builtin,
          writingLanguage: 'zh-CN',
          systemSuffix: '',
          requiredContextVariables: [],
          content: `自定义正文任务。\n\n${authorText}\n\n【文风要求（如有）】\n见上文。\n`,
        },
      })

      await command.execute({ step: {}, context, callbacks })

      const initial = userTextOf(runtime, 0)
      expect(initial).toContain(authorText)
      // 作者原文各 1 次 ＋ 注入的块头各 1 次 = 2；旧实现只有 1（＝块没进来）。
      expect(initial.match(/【叙述语域】/gu) ?? []).toHaveLength(2)
      expect(initial.match(/【AI 味硬规则】/gu) ?? []).toHaveLength(2)
      const order = ['【叙述语域】', AI_SLOP_HEADING, '【文风要求（如有）】']
        .map(marker => headingIndexRaw(initial, marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(initial.indexOf(authorText)).toBeLessThan(order[0]!)
    })

    it('T7 · 英文稿用同名英文块，位置与中文一致', async () => {
      const runtime = fakeOutcomes(
        outcome('start '.repeat(50), 'length', 1),
        outcome(`${'more '.repeat(200)}end.`, 'stop', 2),
      )
      const { context, callbacks, command } = setup({ runtime, wordsTarget: 300, chapterNumber: 1, writingLanguage: 'en-US' })

      await command.execute({ step: {}, context, callbacks })
      const initial = userTextOf(runtime, 0)
      const order = ['[Project-wide writing guidance]', '[Narrative register]', '[AI-slop hard rules]', '[Writing style]']
        .map(marker => initial.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(initial).not.toContain(AI_SLOP_HEADING)
      expect(userTextOf(runtime, 1).match(/\[AI-slop hard rules\]/gu) ?? []).toHaveLength(1)
    })

    it('T10 · 压缩请求的材料块同样带规则块，位置在【叙述语域】与【文风要求】之间', async () => {
      const draft = `${'长'.repeat(2700)}。`
      const condensed = `${'缩'.repeat(2000)}。`
      const runtime = fakeOutcomes(outcome(draft, 'stop', 1), outcome(condensed, 'stop', 2))
      const { context, callbacks, command } = setup({ runtime, wordsPerChapter: 2000, wordsTarget: 2000 })

      await command.execute({ step: {}, context, callbacks })
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-condense'])

      const condense = userTextOf(runtime, 1)
      expect(condense.match(/【AI 味硬规则】/gu) ?? []).toHaveLength(1)
      const order = ['【本章蓝图】', '【全局写作要求】', '【叙述语域】', AI_SLOP_HEADING, '【文风要求】']
        .map(marker => condense.indexOf(marker))
      expect(order.every(index => index >= 0)).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
    })

    it('T8 · 日志写失败不阻断生成：仍返回正文、仍落库、日志里有一行失败说明', async () => {
      const draft = slopDraft()
      const runtime = fakeOutcomes(outcome(draft, 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 1, slopScanLog: 'throw' })

      await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).resolves.toBe(draft)
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'db:draft-create')).toBe(true)
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:record-slop-scan')).toBe(true)
      const logged = vi.mocked(f.callbacks.log).mock.calls.flat().join('\n')
      expect(logged).toContain('AI 味扫描日志写入失败')
    })

    it('T8b · 主进程回执写成 success:false 时同样只记一行、不阻断', async () => {
      const draft = slopDraft()
      const runtime = fakeOutcomes(outcome(draft, 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 1, slopScanLog: 'fail' })

      await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).resolves.toBe(draft)
      const logged = vi.mocked(f.callbacks.log).mock.calls.flat().join('\n')
      expect(logged).toContain('AI 味扫描日志写入失败')
    })

    it('T9 · 落库失败时不调用扫描日志通道', async () => {
      const draft = slopDraft()
      const runtime = fakeOutcomes(outcome(draft, 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 1 })
      const original = f.invoke.getMockImplementation()!
      f.invoke.mockImplementation(async (channel, ...args) => {
        if (channel === 'db:draft-create') return { success: false, error: 'synthetic storage failed' }
        return original(channel, ...args)
      })

      await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }))
        .rejects.toThrow('synthetic storage failed')
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:record-slop-scan')).toBe(false)
    })

    it('C2 · 只扫最终落库文本、且只调用一次（被压缩替换掉的中间稿不参与）', async () => {
      const discarded = `他下意识地站起来。${'长'.repeat(2650)}。`
      const finalText = `他深吸一口气，把手按在桌上。\n\n${
        Array.from({ length: 100 }, (_, index) => `巷口第${index}块砖还在，他抬脚绕过去，没踩。`).join('')}`
      const runtime = fakeOutcomes(outcome(discarded, 'stop', 1), outcome(finalText, 'stop', 2))
      const f = setup({ runtime, wordsPerChapter: 2000, wordsTarget: 2000 })

      const returned = await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
      // 前置事实：确实是「中间稿 → 压缩稿」两轮，最终文本已不等于中间稿
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose))
        .toEqual(['chapter-draft', 'chapter-draft-condense'])
      expect(returned).toBe(finalText)
      const scans = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:record-slop-scan')
      expect(scans).toHaveLength(1)
      // 扫的文本 === 落库文本：`db:draft-create` 的 content 就是落库那一版
      const creates = f.invoke.mock.calls.filter(([channel]) => channel === 'db:draft-create')
      expect(creates).toHaveLength(1)
      expect((creates[0]![1] as { content: string }).content).toBe(returned)

      const request = scans[0]![1] as {
        entries: Array<{ offset: number; matched: string }>
        high: Array<{ offset: number; matched: string }>
      }
      const rows = [...request.entries, ...request.high]
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        expect(returned.slice(row.offset, row.offset + row.matched.length)).toBe(row.matched)
      }
      // 中间稿独有的命中不进日志（扫的不是被替换掉的那一版）
      expect(rows.some(row => row.matched.includes('下意识地'))).toBe(false)
      expect(rows.some(row => row.matched.includes('深吸一口气'))).toBe(true)
    })

    it('C2b · 主进程路径：commit-draft 的 expectedCompositionHash 所指文本就是被扫描那份', async () => {
      const hash = (value: string) => createHash('sha256').update(value).digest('hex')
      const legacy = fakeOutcomes()
      const f = setup({ runtime: legacy, wordsTarget: 500, chapterNumber: 1, mainDefault: true })
      f.context.generationModelId = '合成模型'
      const handle: MainGenerationRunHandle = { projectId: f.context.projectSession.projectId,
        epoch: f.context.projectSession.leaseId, rootActionId: '扫描根', runId: '扫描正文' }
      const draft = slopDraft()
      const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
        budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768,
          deadlineAt: Date.now() + 3600000 } }
      const original = f.invoke.getMockImplementation()!
      f.invoke.mockImplementation(async (channel, ...args) => {
        if (channel === 'generation:begin' || channel === 'generation:read') return view
        if (channel === 'generation:execute') {
          if ((args[0] as { task: GenerationTask }).task.purpose === 'chapter-draft-short-outline')
            return { outcome: outcome('目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。', 'stop'), run: view }
          const result = outcome(draft, 'stop')
          result.receipt.visibleArtifact = { artifactId: '正文片', attemptId: '物理请求', revision: 1, textHash: hash(draft) }
          return { outcome: result, run: view }
        }
        if (channel === 'generation:compose-visible')
          return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds: ['正文片'], text: draft, textHash: hash(draft), sources: [] }
        if (channel === 'generation:commit-draft')
          return { success: true, id: 17, version: 2, content: draft, contentHash: hash(draft) }
        return original(channel, ...args)
      })

      const returned = await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
      const commits = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:commit-draft')
      expect(commits).toHaveLength(1)
      expect((commits[0]![1] as { expectedCompositionHash: string }).expectedCompositionHash).toBe(hash(returned))
      const scans = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:record-slop-scan')
      expect(scans).toHaveLength(1)
      const request = scans[0]![1] as {
        entries: Array<{ offset: number; matched: string }>
        high: Array<{ offset: number; matched: string }>
      }
      const rows = [...request.entries, ...request.high]
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        expect(returned.slice(row.offset, row.offset + row.matched.length)).toBe(row.matched)
      }
    })

    it('C3 · 批量口径（batchId）下逐章各扫一次、日志落盘带批次号且在落库之后', async () => {
      const sequence: Array<{ chapter: number; batchId: unknown; afterCreate: boolean }> = []
      const previousCandidate = { chapterNumber: 1, draftId: 101, version: 1, content: `${'稿'.repeat(1350)}。`, required: true }
      for (const chapterNumber of [1, 2]) {
        const f = setup({ runtime: fakeOutcomes(outcome(slopDraft(), 'stop')), wordsTarget: 500, chapterNumber,
          batchId: '合成批次', selectedCandidateDrafts: chapterNumber === 1 ? [] : [previousCandidate] })

        await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
        const channels = f.invoke.mock.calls.map(([channel]) => channel as string)
        const scans = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:record-slop-scan')
        expect(scans).toHaveLength(1)
        const request = scans[0]![1] as { entries: Array<Record<string, unknown>>; high: Array<Record<string, unknown>> }
        const [row] = request.high
        expect(row).toMatchObject({ chapter: chapterNumber, batchId: '合成批次', source: 'write' })
        sequence.push({ chapter: chapterNumber, batchId: row!.batchId,
          afterCreate: channels.indexOf('db:draft-create') >= 0
            && channels.indexOf('db:draft-create') < channels.indexOf('generation:record-slop-scan') })
      }
      expect(sequence.map(item => item.chapter)).toEqual([1, 2])
      expect(sequence.every(item => item.batchId === '合成批次' && item.afterCreate)).toBe(true)
    })

    it('T8c · 写盘请求体带齐 draftId / draftVersion / source / 命中字段', async () => {
      const draft = slopDraft()
      const runtime = fakeOutcomes(outcome(draft, 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 1, rhythmProfile: 'fanqie' })

      await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
      const call = f.invoke.mock.calls.find(([channel]) => channel === 'generation:record-slop-scan')
      expect(call).toBeDefined()
      const request = call![1] as { entries: Array<Record<string, unknown>>; high: Array<Record<string, unknown>> }
      const [hit] = request.high
      expect(request.entries).toEqual([])
      expect(hit).toMatchObject({ chapter: 1, draftId: 1, draftVersion: 1, source: 'write', platform: 'fanqie' })
      expect(draft.slice(Number(hit!.offset), Number(hit!.offset) + String(hit!.matched).length)).toBe(hit!.matched)
    })

    // SLOP-SUMMARY：0 命中也要在磁盘上留一行「本章跑过闸门」的证据。
    const cleanDraft = () => Array.from({ length: 30 },
      (_, index) => `巷口第${index}块砖还在，他抬脚绕过去，没踩。`).join('')

    it('T15 · 0 命中也发摘要 IPC（逐条日志不发），且请求体齐 draftId / draftVersion / hitsTotal=0', async () => {
      const draft = cleanDraft()
      const runtime = fakeOutcomes(outcome(draft, 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 1, rhythmProfile: 'fanqie' })

      await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).resolves.toBe(draft)
      // 前置事实：这一章确实 0 命中，所以逐条日志按原设计不发。
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:record-slop-scan')).toBe(false)

      const summaries = f.invoke.mock.calls.filter(([channel]) => channel === 'generation:record-slop-summary')
      expect(summaries).toHaveLength(1)
      expect(summaries[0]![1]).toMatchObject({
        chapter: 1,
        draftId: 1,
        draftVersion: 1,
        runId: expect.any(String),
        batchId: null,
        hitsTotal: 0,
        hitsHigh: 0,
        hitsMid: 0,
        suppressedMidFamilies: [],
        platform: 'fanqie',
      })
      expect((summaries[0]![1] as { ts: string }).ts).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
      expect((summaries[0]![1] as { wordCount: number }).wordCount).toBeGreaterThan(0)
    })

    it('T16 · 落库失败（draftPersisted=false）时不发摘要 IPC', async () => {
      const draft = slopDraft()
      const runtime = fakeOutcomes(outcome(draft, 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 1 })
      const original = f.invoke.getMockImplementation()!
      f.invoke.mockImplementation(async (channel, ...args) => {
        if (channel === 'db:draft-create') return { success: false, error: 'synthetic storage failed' }
        return original(channel, ...args)
      })

      await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks }))
        .rejects.toThrow('synthetic storage failed')
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:record-slop-summary')).toBe(false)
    })
  })

  describe('chapter role guidance in the execution contract', () => {
    const ROLE_HEADING_ZH = '【本章叙事定位】'
    const ROLE_HEADING_EN = '[Narrative function of this chapter]'

    it('injects the role block into the system message only, between advanceable events and the later-stage boundary', async () => {
      const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 2, keyEvents: '读信', role: '建置',
        previousFinalizedContent: '上一章末尾，信刚送到。' })

      await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

      const task = runtime.complete.mock.calls[0]![0]
      expect(task.messages.map(message => message.role)).toEqual(['system', 'user'])
      const system = task.messages[0]!.content
      const prompt = task.messages[1]!.content
      expect(system.split(ROLE_HEADING_ZH)).toHaveLength(2)
      expect(system).toContain('本章按「建置」定位取舍')
      // 四条成对条款必须都在：只给「承担」会诱导为履行定位硬塞事件（判据 AP）。
      expect(system.split('承担：')).toHaveLength(3)
      expect(system.split('不做：')).toHaveLength(3)
      // 位置：可推进的事件之后、远期设定边界之前。
      expect(system.indexOf(ROLE_HEADING_ZH)).toBeGreaterThan(system.indexOf('【本章可推进的事件】'))
      expect(system.indexOf(ROLE_HEADING_ZH)).toBeLessThan(system.indexOf('【远期设定边界】'))
      // 论文材料侧不得重复：定位块只属于规则区。
      expect(prompt).not.toContain(ROLE_HEADING_ZH)
    })

    it('renders the English role label for an en-US project even though the stored value is Chinese', async () => {
      // 英文按词计：520 词落在 500 目标的可接受区间内，不触发续写或压缩。
      const runtime = fakeOutcomes(outcome(`${'Body '.repeat(520).trim()}.`, 'stop'))
      const f = setup({ runtime, wordsTarget: 500, chapterNumber: 2, keyEvents: 'read the letter', role: '建置',
        writingLanguage: 'en-US', previousFinalizedContent: 'The letter arrived at dawn.' })

      await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

      const system = runtime.complete.mock.calls[0]![0].messages[0]!.content
      expect(system).toContain(ROLE_HEADING_EN)
      expect(system).toContain('positioned as "Setup"')
      expect(system).not.toContain(ROLE_HEADING_ZH)
      expect(system).not.toContain('承担：')
    })

    it.each(['开端', '', '双线交汇'])('leaves the contract byte-identical for an unrecognised role (%j)', async role => {
      const runSystem = async (value: string): Promise<string> => {
        const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
        const f = setup({ runtime, wordsTarget: 500, chapterNumber: 2, keyEvents: '读信', role: value,
          previousFinalizedContent: '上一章末尾，信刚送到。' })
        await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
        return runtime.complete.mock.calls[0]![0].messages[0]!.content
      }

      const system = await runSystem(role)
      expect(system).not.toContain(ROLE_HEADING_ZH)
      // 不留空标题、不留空行。
      expect(system).not.toMatch(/\n\n【远期设定边界】/)
      expect(system).toBe(await runSystem(''))
    })
  })

  describe('automatic short outline', () => {
    it.each([
      ['resume', 'stop'], ['resume', 'length'], ['resume', 'empty'], ['resume', 'cancelled'],
      ['resume', 'not-durable'], ['resume', 'outline-as-prose'], ['resume', 'draft-changed'],
      ['length', 'stop'], ['empty', 'stop'], ['length', 'length'], ['length', 'empty'],
      ['length', 'cancelled'], ['length', 'unavailable'],
    ] as const)(
      'uses one authorized outline retry after %s and checks durable context before drafting: %s', async (start, finish) => {
        const hash = (text: string) => createHash('sha256').update(text).digest('hex')
        const planned = fakeOutcomes(outcome('潮'.repeat(900), 'stop'))
        const initial = setup({ runtime: planned, wordsTarget: 900 })
        await initial.command.execute({ step: {}, context: initial.context, callbacks: initial.callbacks })
        const openFile = vi.spyOn(useEditorStore.getState(), 'openFile')
        const selection = planned.createRuntime.mock.calls[0]![1]!.selection
        const oldHandle: MainGenerationRunHandle = { projectId: 'generation-runtime', epoch: 'old-epoch', rootActionId: 'outline-root', runId: 'outline-run' }
        const handle = { ...oldHandle, epoch: 'lease-generation-runtime' }
        const f = setup({ runtime: fakeOutcomes(), mainDefault: true,
          ...(start === 'resume' ? { resumeHandle: oldHandle } : {}), wordsTarget: 900 })
        f.context.generationModelId = '合成模型'
        const outline = '目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。'
        const expected = '潮'.repeat(900)
        const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
          budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
        let resumed = start !== 'resume', retried = false
        let cancelRetry: (() => void) | undefined
        const original = f.invoke.getMockImplementation()!
        f.invoke.mockImplementation(async (channel, ...args) => {
          if (channel === 'generation:begin') return view
          if (channel === 'generation:read') return resumed ? view : { ...view, handle: oldHandle, status: 'paused', nonReplayable: true }
          if (channel === 'generation:resume') { resumed = true; return view }
          if (channel === 'generation:read-context') return { draftSave: { kind: retried && finish === 'draft-changed' ? 'changed' : 'absent' }, handle: resumed ? handle : oldHandle, operation: 'chapter-draft', chapterNumber: 1,
            authorInputs: selection.authorInputs, selectedDraftIds: [], selectedFinalizedDraftIds: [], selectedBlueprintChapterNumbers: [1, 2, 3, 4, 5, 6],
            knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent', query: '第一章 开端', topK: 5, canonicalRevision: null, documentsRevision: null, items: [] },
            composition: null, lastCompositionFinishReason: null, attemptedPurposes: ['chapter-draft-short-outline'],
            draftShortOutline: { artifactIds: retried && finish !== 'not-durable' ? ['old-outline', 'retry-outline'] : ['old-outline'],
              completedOutput: retried ? outline : null, promptHash: selection.materialDecision!.shortOutlinePromptHash,
              retry: retried || finish === 'unavailable' ? { kind: 'unavailable' } : { kind: 'available', failedAttemptId: 'failed' } } }
          if (channel === 'generation:retry-draft-short-outline') {
            expect(resumed).toBe(true)
            expect(args[0]).toEqual({ handle, failedAttemptId: 'failed' })
            retried = true
            if (finish === 'cancelled') {
              setTimeout(() => { f.context.cancelled = true }, 0)
              await new Promise<void>(resolve => { cancelRetry = resolve })
            }
            const result = outcome(finish === 'empty' ? '' : outline, finish === 'length' || finish === 'cancelled' ? 'length' : 'stop')
            result.receipt.visibleArtifact = { artifactId: 'retry-outline', attemptId: 'retried', revision: 1, textHash: hash(result.content) }
            return { outcome: result, run: view }
          }
          if (channel === 'generation:cancel') { cancelRetry?.(); return { ...view, status: 'cancelled' } }
          if (channel === 'generation:execute') {
            const task = (args[0] as { task: GenerationTask }).task
            if (task.purpose === 'chapter-draft-short-outline') {
              expect(start).not.toBe('resume')
              const result = outcome(start === 'empty' ? '' : '未完成的计划', start === 'empty' ? 'stop' : 'length')
              result.receipt.visibleArtifact = { artifactId: 'old-outline', attemptId: 'failed', revision: 1, textHash: hash(result.content) }
              return { outcome: result, run: view }
            }
            expect(retried).toBe(true)
            expect(task.purpose).toBe('chapter-draft')
            expect(task.messages.at(-1)!.content).toContain(outline)
            expect(task.messages.at(-1)!.content).not.toContain('未完成的计划')
            const result = outcome(expected, 'stop')
            result.receipt.visibleArtifact = { artifactId: finish === 'outline-as-prose' ? 'retry-outline' : 'prose', attemptId: 'prose-attempt', revision: 1, textHash: hash(expected) }
            return { outcome: result, run: view }
          }
          if (channel === 'generation:compose-visible') {
            expect(args[1]).toEqual(['prose'])
            return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds: ['prose'], text: expected, textHash: hash(expected), sources: [] }
          }
          if (channel === 'generation:commit-draft') return { success: true, id: 18, version: 1, content: expected, contentHash: hash(expected) }
          return original(channel, ...args)
        })
        const execution = f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
        if (finish === 'stop') {
          await expect(execution).resolves.toBe(expected)
          const calls = f.invoke.mock.calls.map(([channel]) => channel)
          const retryIndex = calls.indexOf('generation:retry-draft-short-outline')
          expect(calls.slice(retryIndex + 1, calls.indexOf('generation:execute', retryIndex + 1))).toContain('generation:read-context')
          expect(calls.indexOf('generation:compose-visible')).toBeLessThan(calls.indexOf('generation:commit-draft'))
        } else {
          await expect(execution).rejects.toThrow(finish === 'cancelled' ? '工作流已取消' : finish === 'draft-changed' ? 'GENERATION_DRAFT_RECEIPT_INVALID'
            : finish === 'outline-as-prose' ? 'GENERATION_COMPOSITION_SOURCE_INVALID' : 'GENERATION_DRAFT_SHORT_OUTLINE_FAILED')
          expect(f.invoke.mock.calls.some(([channel]) => channel === 'generation:commit-draft')).toBe(false)
          if (finish !== 'outline-as-prose') expect(f.invoke.mock.calls.some(([channel, request]) => channel === 'generation:execute'
            && (request as { task: GenerationTask }).task.purpose === 'chapter-draft')).toBe(false)
        }
        if (finish === 'draft-changed') {
          expect(f.callbacks.replaceText).not.toHaveBeenCalled()
          expect(f.context.data.draft).toBeUndefined()
          expect(f.context.data.draftContent).toBeUndefined()
          expect(openFile).not.toHaveBeenCalled()
        }
        expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:begin')).toHaveLength(start === 'resume' ? 0 : 1)
        expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:retry-draft-short-outline')).toHaveLength(finish === 'unavailable' ? 0 : 1)
        expect(f.invoke.mock.calls.some(([channel]) => channel === 'db:draft-create' || channel === 'db:recovery-candidate-record')).toBe(false)
        if (finish === 'cancelled') expect(f.invoke.mock.calls.filter(([channel]) => channel === 'generation:cancel')).toHaveLength(1)
      },
    )
    it.each(['before-prose', 'after-prose', 'changed-prompt', 'missing-task'] as const)('resumes with the original outline and prompt identity: %s', async state => {
      const hash = (text: string) => createHash('sha256').update(text).digest('hex')
      const planningRuntime = fakeOutcomes(outcome('潮'.repeat(900), 'stop'))
      const initial = setup({ runtime: planningRuntime, wordsTarget: 900 })
      await initial.command.execute({ step: {}, context: initial.context, callbacks: initial.callbacks })
      const initialTask = structuredClone(planningRuntime.complete.mock.calls[0]![0])
      if (state === 'changed-prompt') initialTask.messages[1]!.content += '不同的原始提示'
      const handle: MainGenerationRunHandle = { projectId: 'generation-runtime', epoch: 'lease-generation-runtime', rootActionId: 'outline-root', runId: 'outline-run' }
      const f = setup({ runtime: fakeOutcomes(), mainDefault: true, resumeHandle: handle, wordsTarget: 900 })
      f.context.generationModelId = '合成模型'
      const before = state === 'before-prose'
      const seed = '潮'.repeat(500), addition = '灯'.repeat(400)
      const expected = before ? '潮'.repeat(900) : composeDraftVisibleContinuation(seed, addition)
      const view: MainGenerationRunView = { handle, status: 'running', nonReplayable: false, artifacts: [],
        budget: { maxAttempts: 32, maxRequestedOutputTokens: 2000000, maxRequestedOutputTokensPerAttempt: 32768, deadlineAt: Date.now() + 3600000 } }
      const original = f.invoke.getMockImplementation()!
      const executed: GenerationTask[] = []
      f.invoke.mockImplementation(async (channel, ...args) => {
        if (channel === 'generation:read') return view
        if (channel === 'generation:read-context') return { draftSave: { kind: 'absent' }, handle, operation: 'chapter-draft', chapterNumber: 1,
          authorInputs: planningRuntime.createRuntime.mock.calls[0]![1]!.selection.authorInputs,
          selectedDraftIds: [], selectedFinalizedDraftIds: [], selectedBlueprintChapterNumbers: [1, 2, 3, 4, 5, 6],
          knowledgeSnapshot: { version: 1, state: 'empty', storageState: 'absent', query: '第一章 开端', topK: 5, canonicalRevision: null, documentsRevision: null, items: [] },
          composition: before ? null : { algorithm: DRAFT_VISIBLE_TEXT_VERSION, text: seed, textHash: hash(seed), artifactIds: ['original'], sources: [] },
          lastCompositionFinishReason: before ? null : 'length',
          attemptedPurposes: before ? ['chapter-draft-short-outline'] : ['chapter-draft-short-outline', 'chapter-draft'],
          draftShortOutline: { artifactIds: ['outline'], completedOutput: '目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。',
            promptHash: planningRuntime.createRuntime.mock.calls[0]![1]!.selection.materialDecision!.shortOutlinePromptHash,
            ...(!before && state !== 'missing-task' ? { initialDraftTask: initialTask } : {}) } }
        if (channel === 'generation:execute') {
          const task = (args[0] as { task: GenerationTask }).task
          executed.push(task)
          const text = before ? expected : addition
          const result = outcome(text, 'stop')
          result.receipt.visibleArtifact = { artifactId: 'new', attemptId: 'new-attempt', revision: 1, textHash: hash(text) }
          return { outcome: result, run: view }
        }
        if (channel === 'generation:compose-visible') return { algorithm: DRAFT_VISIBLE_TEXT_VERSION, artifactIds: args[1], text: expected, textHash: hash(expected), sources: [] }
        if (channel === 'generation:commit-draft') return { success: true, id: 18, version: 1, content: expected, contentHash: hash(expected) }
        return original(channel, ...args)
      })
      if (state === 'changed-prompt' || state === 'missing-task') {
        await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).rejects.toThrow('GENERATION_DRAFT_SHORT_OUTLINE_IDENTITY_CHANGED')
        expect(executed).toHaveLength(0)
      } else {
        await expect(f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })).resolves.toBe(expected)
        expect(executed.map(task => task.purpose)).toEqual([before ? 'chapter-draft' : 'chapter-draft-continuation'])
        expect(executed[0]!.messages.at(-1)!.content).toContain('行动与结果：本章读完信')
      }
    })
    it('consumes one outline before drafting and continuing under the same runtime', async () => {
      const runtime = fakeOutcomes(outcome('初'.repeat(100), 'length'), outcome('续'.repeat(400), 'stop'))
      const f = setup({ runtime, wordsTarget: 500 })
      await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
      expect(runtime.outline).toHaveBeenCalledTimes(1)
      expect(runtime.createRuntime).toHaveBeenCalledTimes(1)
      for (const [task] of runtime.complete.mock.calls) expect(task.messages.at(-1)!.content).toContain('行动与结果：本章读完信')
    })
    it('fails the outline explicitly without drafting or saving its text as prose', async () => {
      const runtime = fakeOutcomes(outcome('正文'.repeat(250), 'stop'))
      runtime.outline.mockResolvedValue(outcome('未完成的计划', 'length'))
      const f = setup({ runtime, wordsTarget: 500 })
      // D13：短细纲失败也要带住码，不能只靠 message。
      const error = await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })
        .then(() => null, (reason: unknown) => reason as { code?: string; message?: string })
      expect(error?.message).toContain('GENERATION_DRAFT_SHORT_OUTLINE_FAILED')
      expect(error?.code).toBe('DRAFT_SHORT_OUTLINE_FAILED')
      expect(runtime.complete).not.toHaveBeenCalled()
      expect(f.invoke.mock.calls.some(([channel]) => channel === 'db:draft-create' || channel === 'db:recovery-candidate-record')).toBe(false)
    })
  })

  describe('new runs draft from author and finalized material plus a short outline', () => {
    it.each(['zh-CN', 'en-US'] as const)('starts with the %s draft and preserves required material through continuation', async writingLanguage => {
      const runtime = fakeRuntime(attempt => attempt === 1 ? outcome('初'.repeat(100), 'length', 1) : outcome(`${'续'.repeat(400)}。`, 'stop', 2),
        () => { throw new Error('new runs must not ask for generated planning') })
      const source = '林澄写下核查安排。\n\n作者更正：林澄撤回先前核查安排，等待新的通行许可。'
      // P0-1 载荷断言的三个「正文形态」标记：它们必须只出现在正文请求里。
      const globalGuidance = '【全局基调标记】克制。'
      const writingStyle = '【文风标记】短句为主。'
      const referenceWorks = '【参考作品标记】某参考书。'
      const { context, callbacks, command } = setup({ runtime, wordsTarget: 500, writingLanguage, chapterNumber: 2,
        keyEvents: '核查遇阻；承担代价', worldSetting: '铜钥匙始终由林澄保管。', previousFinalizedContent: source,
        globalGuidance, writingStyle, referenceWorks })

      await command.execute({ step: {}, context, callbacks })

      expect(runtime.reconcile).not.toHaveBeenCalled()
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])
      for (const [task] of runtime.complete.mock.calls) {
        const system = task.messages[0]!.content
        const prompt = task.messages[1]!.content
        for (const text of [source, '铜钥匙始终由林澄保管。', '核查遇阻\\n承担代价']) {
          expect(prompt).toContain(text)
          expect(system).not.toContain(text)
        }
        for (const text of [FINALIZED_FACT_PRECEDENCE[writingLanguage].planDecision, FINALIZED_FACT_PRECEDENCE[writingLanguage].newAction,
          FINALIZED_FACT_PRECEDENCE[writingLanguage].actionConsistency]) expect(system).toContain(text)
        expect(prompt).not.toContain('【本章与定稿对账')
        expect(prompt).not.toContain('[Reconciliation with finalized chapters')
      }
      const initial = runtime.complete.mock.calls[0]![0].messages.at(-1)!.content
      const decision = runtime.createRuntime.mock.calls[0]?.[1]?.selection.materialDecision
      expect(decision?.reconciliationPromptHash).toBeUndefined()
      expect(decision?.promptHash).toBe(createHash('sha256').update(stripDraftShortOutlineBlock(initial, '目标：读信；前驱：信已送到；行动与结果：本章读完信；结尾：保留原约束。')!).digest('hex'))

      // P0-1：短细纲只喂该步材料 —— 本章蓝图 + 前驱（要点 + 结尾片段）+ 本章执行合同。
      const outlinePrompt = runtime.outline.mock.calls[0]![0].messages[0]!.content
      const blueprintLabel = writingLanguage === 'en-US' ? '[Current-chapter blueprint]' : '【本章蓝图】'
      const contractLabel = writingLanguage === 'en-US' ? '[Current-chapter execution contract]' : '【本章执行合同】'
      for (const kept of [blueprintLabel, contractLabel, source, '核查遇阻\\n承担代价']) {
        expect(outlinePrompt).toContain(kept)
      }
      // 全书设定（世界设定）、全局写作要求、文风、参考作品一律不进短细纲；
      // 这几个标记同时必须出现在正文请求里 —— 否则断言只是「夹具里本来就没有这些块」。
      for (const proseOnly of [globalGuidance, writingStyle, referenceWorks, '铜钥匙始终由林澄保管。']) {
        expect(outlinePrompt).not.toContain(proseOnly)
        expect(initial).toContain(proseOnly)
      }
    })

    it.each(['zh-CN', 'en-US'] as const)('feeds the %s short outline the predecessor ending fragment instead of its full text (R6)', async writingLanguage => {
      const runtime = fakeOutcomes(outcome('初'.repeat(100), 'length'), outcome(`${'续'.repeat(400)}。`, 'stop'))
      const previous = `开篇标记${'旧'.repeat(1_500)}定稿结尾。`
      const f = setup({ runtime, wordsTarget: 500, writingLanguage, chapterNumber: 2, keyEvents: '读信',
        previousFinalizedContent: previous })

      await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

      expect(previous.length).toBeGreaterThan(1_000)
      const outlinePrompt = runtime.outline.mock.calls[0]![0].messages[0]!.content
      // R6（作者 2026-11-04）：前驱不再是全文 —— 全文会让这一步把上一章事件重新排成本章分段
      // （D12 成对记录 4/4 全错）。只给结尾 ≤300 字，用来接住语气、未完成的动作与站位。
      expect(outlinePrompt).not.toContain('开篇标记')
      expect(outlinePrompt).toContain('定稿结尾。')
      expect(outlinePrompt).toContain(writingLanguage === 'en-US' ? 'The last ~300 characters' : '上一章最后约 300 字')
    })

    it.each(['zh-CN', 'en-US'] as const)('puts the %s previous-chapter notes in the short outline predecessor only', async writingLanguage => {
      const runtime = fakeOutcomes(outcome('初'.repeat(100), 'length'), outcome(`${'续'.repeat(400)}。`, 'stop'))
      const notes = '上一章要点哨兵：点卯已毕，铜锣挂回钉上。'
      const f = setup({ runtime, wordsTarget: 500, writingLanguage, chapterNumber: 2, keyEvents: '读信',
        previousFinalizedContent: '上一章定稿正文。',
        continuity: [{ draftId: 41, chapterNumber: 1, chapterTitle: '作者第一章', chapterNotes: notes }] })

      await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

      // 短细纲拿要点判断「上一章已经发生了什么」（R6）。
      expect(runtime.outline.mock.calls[0]![0].messages[0]!.content).toContain(notes)
      // 正文那一步仍按既有形态：要点只能经「前文事实」投影进场，原文不得逐字注入（不变量未变）。
      for (const [task] of runtime.complete.mock.calls) expect(task.messages.at(-1)!.content).not.toContain(notes)
    })

    it.each(['zh-CN', 'en-US'] as const)('feeds the %s short outline the whole long previous-chapter notes without truncation', async writingLanguage => {
      const runtime = fakeOutcomes(outcome('初'.repeat(100), 'length'), outcome(`${'续'.repeat(400)}。`, 'stop'))
      // 要点整份带入、不截断（群内 2026-11-21 07:38 裁定；卡面 v3/v4 已撤「封 300」）。
      // 常见档约 394 字、丰富档约 576 字；这里取 600+ 字，末尾埋哨兵，截断就会丢。
      const notes = [
        '# 第1章 港口 要点',
        '## 时间定位',
        '- 故事日：0',
        '## 空间锚点',
        '- 场景：南港·旧码头，岸灯沿栈桥排到尽头',
        '## 剧情节点',
        `- [触发] ${'林岚核对日志上的潮汐刻度，记下北岸退潮时段'.repeat(8)}`,
        '## 角色动态',
        '| 角色 | 本章变化/状态 |',
        '|------|-------------|',
        `| 林岚 | ${'已核完刻度，日志随身，绳结留在旧码头铁环上'.repeat(4)} |`,
        `| 守塔人 | ${'只远远看过一眼，未与林岚交谈，灯照例在亥时熄'.repeat(4)} |`,
        '## 新增设定',
        '- 南港以岸灯与潮汐刻度记录进出船只',
        '## 伏笔与钩子',
        `- [埋] ${'日志末页夹着一角旧航线图，标着北岸暗门'.repeat(4)}`,
        '- [埋] 要点末行哨兵：铜锣挂回钉上。',
      ].join('\n')
      expect(notes.length).toBeGreaterThan(600)
      const f = setup({ runtime, wordsTarget: 500, writingLanguage, chapterNumber: 2, keyEvents: '读信',
        previousFinalizedContent: '上一章定稿正文。',
        continuity: [{ draftId: 42, chapterNumber: 1, chapterTitle: '作者第一章', chapterNotes: notes }] })

      await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

      const outlinePrompt = runtime.outline.mock.calls[0]![0].messages[0]!.content
      expect(outlinePrompt).toContain(notes)
      // 六栏整份都在，尤其末尾的伏笔栏没有被切掉。
      for (const heading of ['## 时间定位', '## 空间锚点', '## 剧情节点', '## 角色动态', '## 新增设定', '## 伏笔与钩子']) {
        expect(outlinePrompt).toContain(heading)
      }
      expect(outlinePrompt).toContain('铜锣挂回钉上。')
      for (const [task] of runtime.complete.mock.calls) expect(task.messages.at(-1)!.content).not.toContain(notes)
    })

    it.each(['zh-CN', 'en-US'] as const)('preserves %s source and requirements in the single condense request without generated planning', async writingLanguage => {
      const draft = writingLanguage === 'zh-CN' ? `${'长'.repeat(2700)}。` : `${'long '.repeat(2700).trim()}.`
      const condensed = writingLanguage === 'zh-CN' ? `${'缩'.repeat(2000)}。` : `${'short '.repeat(2000).trim()}.`
      const runtime = fakeRuntime(attempt => attempt === 1 ? outcome(draft, 'stop', 1) : outcome(condensed, 'stop', 2))
      const source = '作者更正：林澄撤回先前核查安排，等待新的通行许可。'
      const { context, callbacks, command } = setup({ runtime, wordsPerChapter: 2000, wordsTarget: 2000, chapterNumber: 2,
        writingLanguage, keyEvents: '核查遇阻；承担代价', worldSetting: '铜钥匙始终由林澄保管。', previousFinalizedContent: source })

      await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(condensed)

      expect(runtime.reconcile).not.toHaveBeenCalled()
      expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-condense'])
      const [initialTask, condenseTask] = runtime.complete.mock.calls.map(([task]) => task)
      const { heading } = FINALIZED_FACT_PRECEDENCE[writingLanguage]
      expect(initialTask!.messages[0]!.content.includes(heading)).toBe(true)
      expect(initialTask!.messages[0]!.content).toBe(condenseTask!.messages[0]!.content)
      expect(condenseTask!.messages[0]!.content).toContain(writingLanguage === 'en-US'
        ? 'Condensing only cuts existing prose and must not add plot or repair missing events.'
        : '压缩只删减既有正文，不新增情节或修补缺失事件。')
      for (const [task] of runtime.complete.mock.calls) {
        expect(task.messages.map(message => message.role)).toEqual(['system', 'user'])
        const system = task.messages[0]!.content
        const prompt = task.messages[1]!.content
        expect(system.split(heading)).toHaveLength(2)
        expect(prompt).not.toContain(heading)
        for (const text of [source, '铜钥匙始终由林澄保管。', '核查遇阻\\n承担代价']) {
          expect(prompt).toContain(text)
          expect(system).not.toContain(text)
        }
        for (const text of [FINALIZED_FACT_PRECEDENCE[writingLanguage].planDecision, FINALIZED_FACT_PRECEDENCE[writingLanguage].newAction]) expect(system).toContain(text)
        expect(prompt).not.toContain('【本章与定稿对账')
        expect(prompt).not.toContain('[Reconciliation with finalized chapters')
      }
    })

    it.each(['zh-CN', 'en-US'] as const)('does not introduce a cost requirement for a cost-free %s chapter', async writingLanguage => {
      const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
      const { context, callbacks, command } = setup({ runtime, wordsTarget: 500, writingLanguage, chapterNumber: 2,
        keyEvents: '读信', previousFinalizedContent: '上一章末尾，信刚送到。' })
      await command.execute({ step: {}, context, callbacks })
      expect(runtime.reconcile).not.toHaveBeenCalled()
      const prompt = runtime.complete.mock.calls[0]![0].messages.map(message => message.content).join('\n')
      expect(prompt).toContain('读信')
      expect(prompt).toContain(FINALIZED_FACT_PRECEDENCE[writingLanguage].newAction)
      expect(prompt).toContain(writingLanguage === 'en-US'
        ? 'New actions and outcomes consistent with established facts are allowed. Ordinary events need no added cost.'
        : '可以写与既有事实相容的新行动和结果；普通无代价情节无需增加代价。')
      expect(prompt).not.toContain(writingLanguage === 'en-US' ? 'requires a new cost here' : '明确要求本章发生新代价')
      expect(prompt).not.toContain('每条必需事件写出本章新动作、代价和实际后果')
      expect(prompt).not.toContain("describe this chapter's new action, cost, and actual consequence")
    })

    it('does not dispatch any request when cancelled before drafting', async () => {
      const runtime = fakeOutcomes(outcome('新章正文。'.repeat(125), 'stop'))
      const { context, callbacks, command } = setup({ runtime, wordsTarget: 500, chapterNumber: 2, keyEvents: '核查遇阻',
        previousFinalizedContent: '作者更正：林澄撤回先前核查安排。' })
      context.cancelled = true
      await expect(command.execute({ step: {}, context, callbacks })).rejects.toThrow()
      expect(runtime.complete).not.toHaveBeenCalled()
      expect(runtime.reconcile).not.toHaveBeenCalled()
    })
  })

  it.each([
    ['zh-CN', '文风仅用于选择表达方式', '作者明确事实与指导、实际前文、本章关键因果和本章篇幅优先'],
    ['en-US', 'Writing style selects expression only', 'actual prior prose'],
  ] as const)('keeps the complete style profile optional in %s draft and continuation requests', async (
    writingLanguage,
    applicabilityBoundary,
    priorityBoundary,
  ) => {
    const writingStyle = 'STYLE_PROFILE_SENTINEL: sample flaw; two actions per scene; sample length 900.'
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      writingLanguage,
      writingStyle,
    })

    await command.execute({ step: {}, context, callbacks })

    expect(runtime.complete).toHaveBeenCalledTimes(2)
    const prompts = runtime.complete.mock.calls.map(([task]) => (
      task.messages.map(message => message.content).join('\n')
    ))
    for (const prompt of prompts) {
      expect(prompt).toContain(writingStyle)
      expect(prompt.match(/STYLE_PROFILE_SENTINEL/gu)).toHaveLength(1)
      expect(prompt).toContain(applicabilityBoundary)
      expect(prompt).toContain(priorityBoundary)
    }
  })

  it('keeps the head, middle, and tail of authored guidance in every draft request', async () => {
    const authorGuidance = [
      'AUTHOR_RULE_BEGIN。',
      '保持因果推进。'.repeat(80),
      `PARTIAL_RULE_SHOULD_NOT_APPEAR_${'x'.repeat(200)}。`,
      'AUTHOR_RULE_AFTER_LIMIT。',
    ].join('\n')
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(320)}。`, 'length', 2),
      outcome(`${'后'.repeat(50)}。`, 'stop', 3),
    )
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      globalGuidance: authorGuidance,
    })

    await command.execute({ step: {}, context, callbacks })

    const requestPrompts = runtime.complete.mock.calls.map(([task]) => (
      task.messages.find(message => message.role === 'user')?.content ?? ''
    ))
    expect(requestPrompts).toHaveLength(3)
    for (const prompt of requestPrompts) {
      expect(prompt).toContain('AUTHOR_RULE_BEGIN')
      expect(prompt).toContain('PARTIAL_RULE_SHOULD_NOT_APPEAR')
      expect(prompt).toContain('AUTHOR_RULE_AFTER_LIMIT')
    }
    expect(useProjectStore.getState().currentProject?.novelConfig.globalGuidance)
      .toBe(authorGuidance)
  })

  it('keeps every authored configuration fact in initial drafting and every continuation', async () => {
    const longField = (name: string) => [
      `${name}_BEGIN。`,
      '保留稳定的作者事实。'.repeat(75),
      `${name}_PARTIAL_SHOULD_NOT_APPEAR_${'x'.repeat(400)}。`,
      `${name}_AFTER_LIMIT。`,
    ].join('\n')
    const authoredConfig = {
      globalGuidance: longField('GUIDANCE'),
      writingStyle: longField('STYLE'),
      coreOutline: longField('OUTLINE'),
      worldSetting: longField('WORLD'),
      goldenFinger: longField('ADVANTAGE'),
      protagonistProfile: longField('PROTAGONIST'),
    }
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(320)}。`, 'length', 2),
      outcome(`${'后'.repeat(50)}。`, 'stop', 3),
    )
    const { context, callbacks, command } = setup({
      runtime,
      wordsTarget: 500,
      ...authoredConfig,
    })

    await command.execute({ step: {}, context, callbacks })

    const requestPrompts = runtime.complete.mock.calls.map(([task]) => (
      task.messages.find(message => message.role === 'user')?.content ?? ''
    ))
    expect(requestPrompts).toHaveLength(3)
    for (const prompt of requestPrompts) {
      for (const name of ['GUIDANCE', 'STYLE', 'OUTLINE', 'WORLD', 'ADVANTAGE', 'PROTAGONIST']) {
        expect(prompt).toContain(`${name}_BEGIN`)
        expect(prompt).toContain(`${name}_PARTIAL_SHOULD_NOT_APPEAR`)
        expect(prompt).toContain(`${name}_AFTER_LIMIT`)
      }
    }
    expect(useProjectStore.getState().currentProject?.novelConfig).toMatchObject(authoredConfig)
  })

  it('rejects a new chapter that substantially replays the previous ending before persistence', async () => {
    const replayedAction = [
      '他抠住残片边缘发力，一声脆响，残片离体，掌心纹路骤然炽亮。',
      '他跃入通风竖井，砸碎腕表，将灵核残片按进左臂，银灰纹路沿血管攀援。',
      '他割开掌心，残片浮出覆盖时间戳和签名密钥，校准员的脚步声抵达竖井口。',
    ].join('')
    const runtime = fakeRuntime(() => outcome(
      `${replayedAction}\n\n${'新的场景继续向前推进。'.repeat(35)}`,
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: `${'此前事件。'.repeat(150)}${replayedAction}`,
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow('大段重演')

    expectNoDraftPersistence(invoke)
  })

  it('does not hard-reject cumulative reuse spread across short fragments', async () => {
    const previousEnding = [
      '远处，走廊尽头传来急促的脚步声，皮靴踏在金属地面上，一声声，冷硬如铁砧。',
      '残片像一枚倒计时的活体引信，在皮肉下高频搏动。',
      '银灰纹路像一条刚刚苏醒的、暗红色的虫，沿着血管爬行。',
    ].join('\n\n')
    const replayedOpening = [
      '远处走廊尽头，皮靴踏在金属地面上，一声声，冷硬如铁砧。',
      '那枚残片像一枚倒计时的活体引信，在皮肉下高频搏动。',
      '纹路像一条刚苏醒的暗红色虫，重新钻向指尖。',
    ].join('\n\n')
    const runtime = fakeRuntime(() => outcome(
      `${replayedOpening}\n\n${'本章的新事件持续推进。'.repeat(40)}`,
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: `${'此前事件。'.repeat(150)}${previousEnding}`,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('本章的新事件')
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: expect.stringContaining('本章的新事件') }),
      expect.anything(),
      expect.anything(),
    )
  })

  it.each([
    {
      previous: '她把空账簿寄给联邦中央档案管理总局第七特别调查委员会，又通知北方边境异常能量联合观测实验研究中心，当夜离港。',
      next: '三日后，联邦中央档案管理总局第七特别调查委员会撤销通缉；北方边境异常能量联合观测实验研究中心则发现一颗新卫星。',
    },
    {
      previous: '顾舟向泛大陆古代文字数字化保护与联合研究理事会递交拓片，并请环赤道深海热泉生态长期监测联合实验室保管样本。',
      next: '半年后，泛大陆古代文字数字化保护与联合研究理事会公布了新译文；环赤道深海热泉生态长期监测联合实验室则报告了物种迁徙。',
    },
  ])('allows repeated long proper names when the surrounding events are different', async ({ previous, next }) => {
    // 凑字数用**变化句**而非重复句：正文链新增的退化门禁会把「整篇同一长句」判为复读。
    const runtime = fakeRuntime(() => outcome(
      `${next}\n\n${Array.from({ length: 32 }, (_, index) => `第${index + 1}步，他沿着全新的因果继续推进。`).join('')}`,
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: `${'此前事件。'.repeat(150)}${previous}`,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain(next)
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: expect.stringContaining(next) }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('allows a short state echo before the new chapter advances', async () => {
    const sharedState = '远处传来脚步声，顾长庚握紧残片，却没有回头。'
    // 同上：变化句凑字数，避免被退化门禁判成复读。
    const runtime = fakeRuntime(() => outcome(
      `${sharedState}\n\n${Array.from({ length: 27 }, (_, index) => `他进入第${index + 1}个新的区域并处理本章的新冲突。`).join('')}`,
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: `${'此前事件。'.repeat(150)}${sharedState}`,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain(sharedState)

    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: expect.stringContaining('新的区域') }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('allows one short English carry-over sentence before new action', async () => {
    const sharedState = 'Boots rang on the steel floor while Gu held the shard and did not look back.'
    const runtime = fakeRuntime(() => outcome(
      `${sharedState}\n\n${'She crossed the next threshold and confronted a new conflict. '.repeat(45)}`,
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'en-US',
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: `${'Earlier events moved forward. '.repeat(100)}${sharedState}`,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain(sharedState)

    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: expect.stringContaining('next threshold') }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('allows ordinary English phrases shared with the previous chapter', async () => {
    const previousEnding = [
      'No one believed the truce would last.',
      'He waited beneath the yellow canopy.',
      'They stopped counting bodies before dawn.',
      'Smoke circled the fluorescent light above the desk.',
    ].join(' ')
    const newOpening = [
      'The truce held for twenty-seven minutes.',
      'Maya pulled the yellow ribbon from her bag.',
      'She resumed counting floor tiles.',
      'Above her, the fluorescent light flickered once.',
    ].join(' ')
    const runtime = fakeRuntime(() => outcome(
      `${newOpening}\n\n${'Fresh action moved Maya deeper into the archive without revisiting any completed event. '.repeat(34)}`,
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'en-US',
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: previousEnding,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain(newOpening)

    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: expect.stringContaining('The truce held') }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('still rejects an English chapter that copies a continuous passage', async () => {
    const copiedPassage = [
      'Maya measured every cracked tile while Eli copied the dimensions into his notebook,',
      'then they sealed the archive door and hid the only key beneath the broken recorder.',
    ].join(' ')
    const runtime = fakeRuntime(() => outcome(
      `${copiedPassage}\n\n${'New consequences forced them to abandon the room and confront the dean outside. '.repeat(36)}`,
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'en-US',
      uiLocale: 'en-US',
      chapterNumber: 2,
      wordsTarget: 500,
      previousFinalizedContent: `Earlier events led here. ${copiedPassage}`,
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow('substantially replays')

    expectNoDraftPersistence(invoke)
  })

  it('keeps older facts only when they are relevant to the current chapter entities', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 8,
      characters: ['林岚'],
      wordsTarget: 500,
      previousFinalizedContent: '第七章定稿原文。',
      continuity: [{
        draftId: 41,
        chapterNumber: 1,
        chapterTitle: '第一章',
        chapterNotes: '第一章摘要',
        facts: [
          {
            category: 'character-state',
            entities: [],
            statement: '早期事实哨兵：林岚不会游泳。',
            sourceChapter: 1,
            evidence: '她在河边承认自己不会游泳。',
          },
          {
            category: 'plot',
            entities: ['周远'],
            statement: '无关事实哨兵：周远换了一双鞋。',
            sourceChapter: 1,
            evidence: '周远穿上新鞋。',
          },
        ],
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain('她在河边承认自己不会游泳。')
    expect(prompt).not.toContain('早期事实哨兵')
    // Complete adjacent paragraphs are preserved even when only the hit drove retrieval.
    expect(prompt).toContain('周远穿上新鞋。')
    expect(prompt).not.toContain('无关事实哨兵')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('定稿连续性原文（1 条候选）'))
  })

  it('keeps an older relevant fact when newer chapter notes exhaust the context budget', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const continuity = Array.from({ length: 7 }, (_, index) => ({
      draftId: 41 + index,
      chapterNumber: index + 1,
      chapterTitle: `第${index + 1}章`,
      chapterNotes: index === 0 ? '第一章摘要' : `较新的长摘要${index + 1}：${'占用上下文。'.repeat(120)}`,
      facts: index === 0 ? [{
        category: 'character-state' as const,
        entities: ['林岚'],
        statement: '预算事实哨兵：林岚惧怕深水。',
        sourceChapter: 1,
        evidence: '林岚在旧码头拒绝登船。',
      }] : [],
    }))
    const { context, callbacks, command } = setup({
      runtime,
      chapterNumber: 8,
      characters: ['林岚'],
      wordsTarget: 500,
      previousFinalizedContent: '第七章定稿原文。',
      continuity,
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain('林岚在旧码头拒绝登船。')
    expect(prompt).toContain('【定稿原文 · 第1章 · draft 41】')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('定稿连续性原文（1 条候选）'))
  })

  it('injects a bounded set of relevant active narrative threads into the next chapter prompt', async () => {
    let observedTask: GenerationTask | undefined
    const runtime = fakeRuntime((_attempt, task) => {
      observedTask = task
      return outcome('新章正文。'.repeat(125), 'stop')
    })
    const narrativeThreads: NarrativeThreadView[] = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      title: `活跃线索-${index + 1}`,
      type: '伏笔',
      targetStartChapter: 2,
      targetEndChapter: 8,
      authorIntent: `在第八章前兑现线索 ${index + 1}。`,
      status: index === 0 ? 'progressing' : 'planned',
      dormantChapters: index,
      overdue: false,
      events: index === 0 ? [{
        id: 11, planId: 1, draftId: 41, type: 'progressing', evidence: '门框上有三道刻痕',
        reason: '线索得到推进。', chapterNumber: 4, chapterTitle: '旧仓库', createdAt: '',
      }] : [],
      createdAt: '', updatedAt: '',
    }))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 5,
      characters: ['林岚'],
      wordsTarget: 500,
      previousFinalizedContent: '第四章定稿原文。',
      narrativeThreads,
    })

    await command.execute({ step: {}, context, callbacks })

    const prompt = observedTask?.messages.find(message => message.role === 'user')?.content ?? ''
    expect(prompt).toContain('【当前相关活跃叙事线索】')
    expect(prompt).toContain('活跃线索-1')
    expect(prompt).toContain('目标第2–8章')
    expect(prompt).toContain('来源第4章：门框上有三道刻痕')
    expect(prompt).toContain('活跃线索-6')
    expect(prompt).not.toContain('活跃线索-7')
    expect(prompt).not.toContain('活跃线索-8')
    const threadContextStart = prompt.indexOf('【当前相关活跃叙事线索】')
    const threadContextEnd = prompt.indexOf('\n\n', threadContextStart)
    expect(threadContextEnd).toBeGreaterThan(threadContextStart)
    expect(threadContextEnd - threadContextStart).toBeLessThanOrEqual(1200)
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('活跃叙事线索（6 条）'))
    expect(invoke).toHaveBeenCalledWith(
      'db:narrative-thread-list-relevant',
      expect.objectContaining({ chapterNumber: 5, characters: ['林岚'] }),
      projectPath,
      expect.anything(),
    )
  })

  /**
   * P0-2 写前查阅：前文事实（带章号 + 逐字引文）与本书规则（出处只标维度）。
   *
   * 两条断言是这个功能的**核心验收**：
   * 1. 续写轮**同样**带着两节 —— 续写请求不带任何模板变量，只带材料块，这正是此前
   *    「续写第二章起模型看不到世界观」的那个洞；
   * 2. 第 3 维（隐喻与深层危机）的句子**一句都不能出现** —— 注入即剧透（判据 DP）。
   */
  it('P0-2: injects the pre-writing consultation into initial and continuation requests', async () => {
    // wordsTarget 500 → 合格线 425；首稿 100 触发一次续写。
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const worldbuilding = [
      '# 世界观',
      '',
      '### 1.【核心规则与体系漏洞】',
      '',
      '凡以血为引者，必须在三年内偿还同等灵力。',
      '',
      '### 3.【隐喻与深层危机】',
      '',
      '终极谜团：零号档案里记着谁的名字。',
      '',
      '### 5.【时间历法（日序与周期）】',
      '',
      '每旬逢五开市，闭市后禁止一切交易。',
      '',
    ].join('\n')
    const { callbacks, context, command } = setup({
      runtime,
      wordsTarget: 500,
      chapterNumber: 5,
      characters: ['林岚'],
      worldbuilding,
      previousFinalizedContent: '第四章定稿原文。',
      // 事实只在「确实读到已定稿正文」时才算数，所以这里必须走 valid 通道。
      continuitySourceContents: { 41: '林岚在旧码头拒绝登船。' },
      continuity: [{
        draftId: 41,
        chapterNumber: 4,
        chapterTitle: '旧码头',
        chapterNotes: '',
        sourceStatus: 'current',
        facts: [{
          category: 'timeline',
          entities: ['林岚'],
          statement: '林岚在旧码头拒绝登船',
          sourceChapter: 4,
          evidence: '林岚在旧码头拒绝登船。',
        }],
      }],
    })

    await command.execute({ step: {}, context, callbacks })

    const initial = runtime.complete.mock.calls[0]![0].messages
      .find(message => message.role === 'user')!.content
    expect(initial).toContain('【前文事实（')
    expect(initial).toContain('- [timeline] 林岚在旧码头拒绝登船（来源第4章；证据：林岚在旧码头拒绝登船。）')
    expect(initial).toContain('【本书规则（')
    expect(initial).toContain('（世界观·第 1 维【核心规则与体系漏洞】）')
    // 判据 DP：远期反转不得进上下文
    expect(initial).not.toContain('零号档案')
    expect(initial).not.toContain('终极谜团')
    // 单次请求内每节只出现一次（防空节重复拼接）
    expect(initial.split('【前文事实（')).toHaveLength(2)
    expect(initial.split('【本书规则（')).toHaveLength(2)

    const continuation = runtime.complete.mock.calls[1]![0].messages
      .find(message => message.role === 'user')!.content
    expect(continuation).toContain('【前文事实（')
    expect(continuation).toContain('【本书规则（')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('写前查阅'))
  })

  /**
   * P1-1 关键物品：作者登记的「谁拿着什么」进写前查阅。
   *
   * 三条断言是这个功能的验收口径（评审写的「物品归属能答『刀在谁手里』」）：
   * 1. 有章号有引文 ⇒ 带出处；没有 ⇒ 如实写「作者登记」，**不伪造章号**；
   * 2. 本章出场角色手里的物品排前面（相关性只有这一条规则）；
   * 3. 续写轮同样带着 —— 物品和事实一样，续写时不带就等于忘了他手里有什么。
   */
  it('P1-1: injects registered key items with their source into initial and continuation requests', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const item = (over: Partial<KeyItemDefinition> & Pick<KeyItemDefinition, 'itemId' | 'name'>): KeyItemDefinition => ({
      holderCharacter: '',
      holderLabel: '',
      statusNote: '',
      chapterNumber: null,
      evidence: '',
      source: 'author',
      createdAt: '',
      updatedAt: '',
      ...over,
    })
    const { callbacks, context, command } = setup({
      runtime,
      wordsTarget: 500,
      chapterNumber: 5,
      characters: ['林岚'],
      previousFinalizedContent: '第四章定稿原文。',
      keyItems: [
        item({
          itemId: 'item:1', name: '裁纸刀', holderCharacter: '林岚', holderLabel: '林岚',
          statusNote: '刃口崩了一角', chapterNumber: 3, evidence: '刀口崩了一角',
        }),
        item({ itemId: 'item:2', name: '名单备份', holderLabel: '王浩', statusNote: '红笔标注' }),
      ],
    })

    await command.execute({ step: {}, context, callbacks })

    const initial = runtime.complete.mock.calls[0]![0].messages
      .find(message => message.role === 'user')!.content
    expect(initial).toContain('【关键物品（作者登记：谁拿着什么）】')
    expect(initial).toContain('- 裁纸刀 — 林岚持有（刃口崩了一角）；出处：第3章：『刀口崩了一角』')
    // 没有章号与引文就如实说「作者登记」
    expect(initial).toContain('- 名单备份 — 王浩持有（红笔标注）；出处：作者登记')
    // 本章出场角色持有的排前面
    expect(initial.indexOf('裁纸刀')).toBeLessThan(initial.indexOf('名单备份'))

    const continuation = runtime.complete.mock.calls[1]![0].messages
      .find(message => message.role === 'user')!.content
    expect(continuation).toContain('【关键物品（作者登记：谁拿着什么）】')
    expect(continuation).toContain('裁纸刀')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('关键物品'))
  })

  /**
   * P1-1 期 2 制度：作者登记的周期事件进写前查阅。
   *
   * 三条断言是这个功能的验收口径：
   * 1. 首发与续写轮**都**带（续写轮不带模板变量，只带材料块）；
   * 2. 排序 due → unknown → not_due（未到已经确认过，未知才是作者要看一眼的）；
   * 3. 日序轴在「本章日序不可知」时如实写「未知」，绝不折成「未到」。
   */
  it('P1-1 cadence: injects due cadences before not-due ones into initial and continuation requests', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const cadence = (over: Partial<InstitutionCadence> & Pick<InstitutionCadence, 'cadenceId' | 'name' | 'axis' | 'interval'>): InstitutionCadence => ({
      anchorChapter: null,
      anchorStoryDay: null,
      fallbackIntervalChapters: null,
      note: '',
      chapterNumber: null,
      evidence: '',
      source: 'author',
      createdAt: '',
      updatedAt: '',
      ...over,
    })
    const { callbacks, context, command } = setup({
      runtime,
      wordsTarget: 500,
      chapterNumber: 5,
      characters: ['林岚'],
      previousFinalizedContent: '第四章定稿原文。',
      cadences: [
        // 锚 2、每 10 章、本章 5 ⇒ 未到
        cadence({ cadenceId: 'c:monthly', name: '月例', axis: 'chapter', interval: 10, anchorChapter: 2 }),
        // 锚 2、每 2 章、本章 5 ⇒ 到期
        cadence({ cadenceId: 'c:remit', name: '送账日', axis: 'chapter', interval: 2, anchorChapter: 2 }),
        // 日序轴没有按章降级 + 本章日序不可知 ⇒ 未知
        cadence({ cadenceId: 'c:patrol', name: '巡夜', axis: 'story-day', interval: 3, anchorChapter: 2, anchorStoryDay: 9 }),
      ],
    })

    await command.execute({ step: {}, context, callbacks })

    const initial = runtime.complete.mock.calls[0]![0].messages
      .find(message => message.role === 'user')!.content
    expect(initial).toContain('【制度（周期事件：到没到点）】')
    expect(initial).toContain('- 送账日 — 每2章一次；上次：第2章（作者登记）⇒ 本章：到期')
    expect(initial).toContain('- 巡夜 — 每3日一次；上次：第2章（书中第9日，作者登记）⇒ 本章：未知（本章日序不可知）')
    expect(initial).toContain('- 月例 — 每10章一次；上次：第2章（作者登记）⇒ 本章：未到')
    expect(initial.indexOf('送账日')).toBeLessThan(initial.indexOf('巡夜'))
    expect(initial.indexOf('巡夜')).toBeLessThan(initial.indexOf('月例'))

    const continuation = runtime.complete.mock.calls[1]![0].messages
      .find(message => message.role === 'user')!.content
    expect(continuation).toContain('【制度（周期事件：到没到点）】')
    expect(continuation).toContain('送账日')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('制度 3 条'))
  })

  /**
   * P1-1 期 3 信息流：作者登记的知情关系进写前查阅。
   *
   * 四条断言是这个功能的验收口径：
   * 1. 首发与续写轮**都**带（续写轮不带模板变量，只带材料块）；
   * 2. **本章出场角色排前面**（即便别人得知得更晚）；
   * 3. **未来章的行没有进上下文**（`learnedChapter > 本章` = 剧透）；
   * 4. 引用失效（`stale`）的行不注入 —— 它指「这条登记对不上定稿」，不是「这个角色不知道」。
   */
  it('P1-1 knowledge: injects on-stage characters first and never leaks future knowledge', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const knowledge = (over: Partial<KnowledgeStateDefinition> & Pick<KnowledgeStateDefinition, 'knowledgeId' | 'characterName'>): KnowledgeStateDefinition => ({
      characterId: `character:${over.knowledgeId}`,
      factChapter: 3,
      factEvidence: '灵根检测结果被人改过',
      factEvidenceHash: 'a'.repeat(64),
      factKey: 'kf:0123456789abcdef',
      learnedChapter: 4,
      evidence: '',
      source: 'author',
      refState: 'valid',
      createdAt: '',
      updatedAt: '',
      ...over,
    })
    const { callbacks, context, command } = setup({
      runtime,
      wordsTarget: 500,
      chapterNumber: 5,
      characters: ['林岚'],
      previousFinalizedContent: '第四章定稿原文。',
      knowledgeStates: [
        // 本章出场 ⇒ 即便得知得更早（第 4 章）也排前面
        knowledge({ knowledgeId: 'k:linlan', characterName: '林岚', learnedChapter: 4 }),
        // 得知得更晚（第 5 章），但不在本章出场名单里 ⇒ 排后面
        knowledge({ knowledgeId: 'k:wanghao', characterName: '王浩', learnedChapter: 5 }),
        // 未来才知道 ⇒ 剧透，一律不注入
        knowledge({ knowledgeId: 'k:zhaoliu', characterName: '赵六', learnedChapter: 12, factEvidence: '未来才知道的秘密' }),
        // 引用已失效 ⇒ 不注入（它指的是「登记对不上定稿」）
        knowledge({ knowledgeId: 'k:qianqi', characterName: '钱七', refState: 'stale', factEvidence: '已从定稿消失的旧说法' }),
      ],
    })

    await command.execute({ step: {}, context, callbacks })

    const initial = runtime.complete.mock.calls[0]![0].messages
      .find(message => message.role === 'user')!.content
    expect(initial).toContain('【知情（谁知道什么）】')
    expect(initial).toContain('- 林岚：知道（事实出处：第3章「灵根检测结果被人改过」；自第4章得知）')
    expect(initial).toContain('- 王浩：知道（事实出处：第3章「灵根检测结果被人改过」；自第5章得知）')
    expect(initial.indexOf('- 林岚：')).toBeLessThan(initial.indexOf('- 王浩：'))
    // 期界：未来的行一个字都不能进上下文。
    expect(initial).not.toContain('赵六')
    expect(initial).not.toContain('未来才知道的秘密')
    // 失效引用不注入。
    expect(initial).not.toContain('钱七')
    expect(initial).not.toContain('已从定稿消失的旧说法')

    const continuation = runtime.complete.mock.calls[1]![0].messages
      .find(message => message.role === 'user')!.content
    expect(continuation).toContain('【知情（谁知道什么）】')
    expect(continuation).toContain('林岚：知道')
    expect(continuation).not.toContain('赵六')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('知情 2 条'))
  })

  /**
   * P1-1 期 4 能力：作者登记的本书级能力规则进写前查阅。
   *
   * 三条断言是这个功能的验收口径：
   * 1. 首发与续写轮**都**带（续写轮不带模板变量，只带材料块）；
   * 2. `undated` 是主路径（真实数据里没有章号），标「作者登记，未标章号」；
   * 3. **`ahead` 没有进上下文**（`stageChapter > 本章` = 剧透）。
   */
  it('P1-1 ability: injects undated rules into initial and continuation, never future ones', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const ability = (over: Partial<PowerAbilityDefinition> & Pick<PowerAbilityDefinition, 'abilityId' | 'name'>): PowerAbilityDefinition => ({
      form: '规则',
      hardLimit: '必须击杀仇敌后方可掠夺',
      weakness: '蚀毒未清时强注灵力即经脉爆裂',
      costNote: '每次吞噬向天道发送一次坐标',
      stageChapter: null,
      stageNote: '',
      evidence: '',
      evidenceScope: null,
      source: 'author',
      createdAt: '',
      updatedAt: '',
      ...over,
    })
    const { callbacks, context, command } = setup({
      runtime,
      wordsTarget: 500,
      chapterNumber: 5,
      characters: ['林岚'],
      previousFinalizedContent: '第四章定稿原文。',
      abilities: [
        ability({ abilityId: 'a:undated', name: '噬魂推演录' }),
        ability({ abilityId: 'a:active', name: '现在就能用的能力', stageChapter: 3 }),
        // 未来才解锁 ⇒ 不注入（剧透）
        ability({ abilityId: 'a:ahead', name: '未来才解锁的能力', stageChapter: 9 }),
      ],
    })

    await command.execute({ step: {}, context, callbacks })

    const initial = runtime.complete.mock.calls[0]![0].messages
      .find(message => message.role === 'user')!.content
    expect(initial).toContain('【能力（本书的能力规则：能做什么、要付什么、什么情况下会被破）】')
    expect(initial).toContain('- 噬魂推演录（规则；作者登记，未标章号）：硬限制——必须击杀仇敌后方可掠夺')
    expect(initial).toContain('- 现在就能用的能力（规则；自第3章起；作者登记）：')
    expect(initial).not.toContain('未来才解锁的能力')

    const continuation = runtime.complete.mock.calls[1]![0].messages
      .find(message => message.role === 'user')!.content
    expect(continuation).toContain('【能力（本书的能力规则')
    expect(continuation).toContain('噬魂推演录')
    expect(continuation).not.toContain('未来才解锁的能力')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('能力 2 条'))
  })

  /**
   * P1-2 卷末交接：作者登记的上一卷交接单进写前查阅。
   *
   * 三条断言是这个功能的验收口径：
   * 1. 首发与续写轮**都**带（续写轮不带模板变量，只带材料块 —— 这正是它必须进必需块的证据）；
   * 2. 节首写的是**本章章号**与**上一卷的真实区间**（不是「第 1 章」，也不是卷号拍脑袋）；
   * 3. 日志报「上一卷交接 1 份」（整节算一份，不是按行数）。
   */
  it('P1-2 volume handoff: injects the previous volume into initial and continuation', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const { callbacks, context, command } = setup({
      runtime,
      wordsTarget: 500,
      chapterNumber: 5,
      characters: ['林岚'],
      previousFinalizedContent: '第四章定稿原文。',
      volumeHandoff: {
        handoffId: 'handoff:1',
        volumeId: 'volume:1',
        volumeIndex: 1,
        firstChapter: 1,
        lastChapter: 4,
        boundaryBasis: 'actual',
        worldState: '灵潮退去，北境三城封关',
        heroState: '顾长风的左臂仍未复原',
        events: ['玄火令被夺'],
        items: ['玄火令在监天台手中'],
        debts: ['欠沈砚一条命'],
        openThread: '监天台为何要玄火令',
        source: 'author',
        createdAt: '',
        updatedAt: '',
      },
    })

    await command.execute({ step: {}, context, callbacks })

    const initial = runtime.complete.mock.calls[0]![0].messages
      .find(message => message.role === 'user')!.content
    expect(initial).toContain('【上一卷交接（第1卷 · 全书第1–4章）】')
    expect(initial).toContain('本章为第5章')
    expect(initial).toContain('- 卷末世界：灵潮退去，北境三城封关')
    expect(initial).toContain('  - 玄火令被夺')

    const continuation = runtime.complete.mock.calls[1]![0].messages
      .find(message => message.role === 'user')!.content
    expect(continuation).toContain('【上一卷交接（')
    expect(continuation).toContain('监天台为何要玄火令')
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('上一卷交接 1 份'))
  })

  it('P1-2 volume handoff: no previous volume means the section never appears', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const { callbacks, context, command } = setup({
      runtime,
      wordsTarget: 500,
      chapterNumber: 5,
      characters: ['林岚'],
      previousFinalizedContent: '第四章定稿原文。',
      volumeHandoff: null,
    })

    await command.execute({ step: {}, context, callbacks })

    for (const call of runtime.complete.mock.calls) {
      const prompt = call[0].messages.find(message => message.role === 'user')!.content
      expect(prompt).not.toContain('【上一卷交接')
    }
    expect(callbacks.log).not.toHaveBeenCalledWith(expect.stringContaining('上一卷交接'))
  })

  it('previews only authored text before completion and reconciles to the persisted terminal draft', async () => {
    let resolveAttempt: ((value: GenerationOutcome) => void) | undefined
    let streamChunk: ((chunk: string) => void) | undefined
    const runtime = fakeRuntime((_attempt, _task, options) => {
      streamChunk = (options as { onChunk?: (chunk: string) => void } | undefined)?.onChunk
      return new Promise<GenerationOutcome>(resolve => { resolveAttempt = resolve })
    })
    const setupResult = setup({ runtime })
    const replaceText = vi.fn()
    const callbacks = Object.assign(setupResult.callbacks, { replaceText })

    const execution = setupResult.command.execute({
      step: {},
      context: setupResult.context,
      callbacks,
    })
    await vi.waitFor(() => expect(streamChunk).toBeTypeOf('function'))

    streamChunk!('<thi')
    streamChunk!('nk>不得展示的推理')
    streamChunk!('</thi')
    streamChunk!('nk>\n林岚推开门。')

    expect(replaceText).toHaveBeenLastCalledWith('林岚推开门。')
    expect(JSON.stringify(replaceText.mock.calls)).not.toContain('不得展示的推理')

    resolveAttempt!(outcome(`${'终稿正文'.repeat(1250)}。`, 'stop'))
    await execution

    const persisted = setupResult.invoke.mock.calls.find(([channel]) => channel === 'db:draft-create')
    const persistedText = (persisted?.[1] as { content: string }).content
    expect(replaceText).toHaveBeenLastCalledWith(persistedText)
  })

  it('bounds provisional renders for a burst of small chunks and still reconciles the terminal draft', async () => {
    let resolveAttempt: ((value: GenerationOutcome) => void) | undefined
    let streamChunk: ((chunk: string) => void) | undefined
    const runtime = fakeRuntime((_attempt, _task, options) => {
      streamChunk = (options as { onChunk?: (chunk: string) => void } | undefined)?.onChunk
      return new Promise<GenerationOutcome>(resolve => { resolveAttempt = resolve })
    })
    const setupResult = setup({ runtime })
    const replaceText = vi.fn()
    const callbacks = Object.assign(setupResult.callbacks, { replaceText })

    const execution = setupResult.command.execute({
      step: {},
      context: setupResult.context,
      callbacks,
    })
    await vi.waitFor(() => expect(streamChunk).toBeTypeOf('function'))

    for (let index = 0; index < 12_000; index += 1) streamChunk!('文')

    expect(replaceText.mock.calls.length).toBeLessThanOrEqual(2)

    const terminalDraft = `${'终稿正文'.repeat(1250)}。`
    resolveAttempt!(outcome(terminalDraft, 'stop'))
    await execution

    const persisted = setupResult.invoke.mock.calls.find(([channel]) => channel === 'db:draft-create')
    const persistedText = (persisted?.[1] as { content: string }).content
    expect(replaceText).toHaveBeenLastCalledWith(persistedText)
  })

  it('bounds continuation renders for a burst of small chunks and keeps the accepted continuation', async () => {
    let resolveContinuation: ((value: GenerationOutcome) => void) | undefined
    let streamContinuation: ((chunk: string) => void) | undefined
    const initialDraft = '初'.repeat(4000)
    const runtime = fakeRuntime((attempt, _task, options) => {
      if (attempt === 1) return outcome(initialDraft, 'length', 1)
      streamContinuation = (options as { onChunk?: (chunk: string) => void } | undefined)?.onChunk
      return new Promise<GenerationOutcome>(resolve => { resolveContinuation = resolve })
    })
    const setupResult = setup({ runtime })
    const replaceText = vi.fn()
    const callbacks = Object.assign(setupResult.callbacks, { replaceText })

    const execution = setupResult.command.execute({
      step: {},
      context: setupResult.context,
      callbacks,
    })
    await vi.waitFor(() => expect(streamContinuation).toBeTypeOf('function'))
    const callsBeforeContinuation = replaceText.mock.calls.length

    for (let index = 0; index < 12_000; index += 1) streamContinuation!('续')

    expect(replaceText.mock.calls.length - callsBeforeContinuation).toBeLessThanOrEqual(2)

    const terminalContinuation = `${'续'.repeat(1000)}。`
    resolveContinuation!(outcome(terminalContinuation, 'stop', 2))
    await execution

    const persisted = setupResult.invoke.mock.calls.find(([channel]) => channel === 'db:draft-create')
    expect((persisted?.[1] as { content: string }).content).toBe(
      `${initialDraft}\n\n${terminalContinuation}`,
    )
  })

  it('keeps provisional text as a recovery candidate after a failed attempt and ignores late chunks', async () => {
    let lateChunk: ((chunk: string) => void) | undefined
    const runtime = fakeRuntime((_attempt, _task, options) => {
      lateChunk = (options as { onChunk?: (chunk: string) => void } | undefined)?.onChunk
      lateChunk?.('不会落盘的正文')
      throw new Error('provider disconnected')
    })
    const setupResult = setup({ runtime })
    const replaceText = vi.fn()
    const callbacks = Object.assign(setupResult.callbacks, { replaceText })

    await expect(setupResult.command.execute({
      step: {},
      context: setupResult.context,
      callbacks,
    })).rejects.toThrow('provider disconnected')

    expect(replaceText).toHaveBeenLastCalledWith('不会落盘的正文')
    lateChunk?.('晚到的正文')
    expect(replaceText).toHaveBeenLastCalledWith('不会落盘的正文')
    expect(JSON.stringify(replaceText.mock.calls)).not.toContain('晚到的正文')
    expect(setupResult.invoke).toHaveBeenCalledWith(
      'db:recovery-candidate-record',
      expect.objectContaining({ visibleText: '不会落盘的正文' }),
      expect.anything(),
      expect.anything(),
    )
    expectNoDraftPersistence(setupResult.invoke)
  })

  it('preserves the accepted preview after persistence even if a later refresh fails', async () => {
    const terminalDraft = `${'已持久化正文'.repeat(800)}。`
    const runtime = fakeOutcomes(outcome(terminalDraft, 'stop'))
    const setupResult = setup({ runtime })
    const replaceText = vi.fn()
    const callbacks = Object.assign(setupResult.callbacks, { replaceText })
    useProjectStore.setState({ refreshFileTree: vi.fn().mockRejectedValue(new Error('refresh failed')) })

    await expect(setupResult.command.execute({
      step: {},
      context: setupResult.context,
      callbacks,
    })).rejects.toThrow('refresh failed')

    const persisted = setupResult.invoke.mock.calls.find(([channel]) => channel === 'db:draft-create')
    const persistedText = (persisted?.[1] as { content: string }).content
    expect(replaceText).toHaveBeenLastCalledWith(persistedText)
    expect(replaceText).not.toHaveBeenLastCalledWith('')
  })

  it('does not locally reject a 30K prompt when lease context evidence is unknown', async () => {
    const completeWithLease = vi.fn<GenerationRuntimeEnvironment['completeWithLease']>(async request => {
      void request
      return { content: `${'正文'.repeat(2500)}。`, finishReason: 'stop' }
    })
    const environment: GenerationRuntimeEnvironment = {
      snapshotDefaultModelId: () => 'model-a',
      beginModelExecution: async () => leaseReceipt({
        capabilityEvidence: {
          ...leaseReceipt().capabilityEvidence,
          source: {
            contextWindowTokens: 'unknown',
            maxOutputTokens: 'user-operational-cap',
            featureFlags: 'unknown',
          },
          contextWindowTokens: null,
          maxOutputTokens: 8192,
        },
      }),
      completeWithLease,
      closeModelExecution: vi.fn().mockResolvedValue(undefined),
    }
    const createRuntime = vi.fn<GenerateDraftCommandDependencies['createRuntime']>(
      options => createGenerationRuntime(options, environment),
    )
    const runtime = { createRuntime, complete: vi.fn(), execute: vi.fn(), close: vi.fn() }
    const { context, callbacks, command } = setup({
      runtime,
      premise: '设定'.repeat(15_000),
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('正文')

    expect(completeWithLease).toHaveBeenCalledTimes(2)
    // ⚠️ 不能按序号取：`calls[0]` 是短细纲。P0-1 之后它只带该步材料（本章蓝图 + 前驱 +
    // 执行合同），实测 ~660 字，不再是大载荷。「30K 不本地拒发」这条针对的是**正文**请求，
    // 故按 purpose 取；否则本条会因短细纲变小而假红（2026-10-13 P0-1 实测）。
    const physicalRequest = completeWithLease.mock.calls
      .map(([request]) => request)
      .find(request => request.purpose === 'chapter-draft')!
    const promptChars = physicalRequest.messages.reduce((sum, message) => sum + message.content.length, 0)
    expect(promptChars).toBeGreaterThan(30_000)
    expect(physicalRequest.plan.maxOutputTokens).toBe(8192)
  })

  it('requests a continuation when a semantically complete draft stops at the reject floor', async () => {
    // 2026-10-17 P8：语义收束（stop）时的续写触发线从「退回线」(70%) 提到「合格线」(85%)。
    // 1400/2000 = 70% 恰好等于退回线：旧行为直接落库，新行为必须补写。
    const runtime = fakeOutcomes(
      outcome('正'.repeat(1400), 'stop', 1),
      outcome('续'.repeat(300), 'stop', 2),
    )
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsPerChapter: 2000,
      wordsTarget: 2000,
    })

    // 可见正文由 composeDraftVisibleContinuation 用空行拼接，故字符数为 1400 + 2 + 300。
    await expect(command.execute({ step: {}, context, callbacks })).resolves.toHaveLength(1702)

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose))
      .toEqual(['chapter-draft', 'chapter-draft-continuation'])
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: `${'正'.repeat(1400)}\n\n${'续'.repeat(300)}`, wordCount: 1700 }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('accepts a draft already at the qualifying line without requesting a continuation', async () => {
    // 合格线 = round(2000 * 0.85) = 1700：达到即不再续写。
    const runtime = fakeOutcomes(outcome('正'.repeat(1700), 'stop', 1))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsPerChapter: 2000,
      wordsTarget: 2000,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toHaveLength(1700)

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft'])
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: '正'.repeat(1700), wordCount: 1700 }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('continues a 1399-unit result before persisting the completed draft', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(1399), 'stop', 1),
      outcome('续', 'stop', 2),
    )
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsPerChapter: 2000,
      wordsTarget: 2000,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('续')

    expect(runtime.execute).toHaveBeenCalledOnce()
    expect(runtime.complete).toHaveBeenCalledTimes(2)
    expect(runtime.complete.mock.calls[1]?.[0]).toMatchObject({
      purpose: 'chapter-draft-continuation',
      output: 'visible-text',
    })
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: expect.stringContaining('续') }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('persists the same draft-unit count used by generation thresholds', async () => {
    const draft = `${'chapter prose '.repeat(450).trim()}.`
    const runtime = fakeOutcomes(outcome(draft, 'stop'))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'en-US',
      wordsTarget: 900,
    })

    await command.execute({ step: {}, context, callbacks })

    const persisted = invoke.mock.calls.find(([channel]) => channel === 'db:draft-create')
    expect(persisted?.[1]).toMatchObject({
      wordCount: countDraftUnits((persisted?.[1] as { content: string }).content),
    })
    expect(runtime.complete).toHaveBeenCalledOnce()
  })

  it('persists exactly the 2600-unit upper bound without length repair', async () => {
    const draft = '正'.repeat(2600)
    const runtime = fakeOutcomes(outcome(draft, 'stop'))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsPerChapter: 2000,
      wordsTarget: 2000,
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(draft)

    expect(runtime.complete).toHaveBeenCalledOnce()
    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft'])
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: draft, wordCount: 2600 }),
      expect.anything(),
      expect.anything(),
    )
  })

  it('stores a 2601-unit length result as a recovery candidate after one failed condense request', async () => {
    const draft = '正'.repeat(2601)
    const runtime = fakeOutcomes(outcome(draft, 'length'), outcome('', 'unknown', 2))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsPerChapter: 2000,
      wordsTarget: 2000,
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow('尚未完整生成')

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-condense'])
    expect(invoke).toHaveBeenCalledWith(
      'db:recovery-candidate-record',
      expect.objectContaining({
        visibleText: draft,
        failureCode: 'GENERATION_FAILED',
      }),
      expect.anything(),
      expect.anything(),
    )
    expect(callbacks.replaceText).toHaveBeenLastCalledWith(draft)
    expectNoDraftPersistence(invoke)
  })

  it.each([1350, 1400, 1450])('saves all %i units after one condense of a complete 1400-unit draft targeting 1000', async units => {
    const draft = `${'长'.repeat(1400)}。`
    const condensed = `${'缩'.repeat(units)}。`
    const runtime = fakeOutcomes(outcome(draft, 'stop', 1), outcome(condensed, 'stop', 2))
    const { invoke, context, callbacks, command } = setup({ runtime, wordsPerChapter: 1000, wordsTarget: 1000 })
    await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(condensed)
    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-condense'])
    expect(invoke).toHaveBeenCalledWith('db:draft-create', expect.objectContaining({ content: condensed, wordCount: units }), expect.anything(), expect.anything())
    expect(callbacks.log).toHaveBeenLastCalledWith(expect.stringContaining('字数超过约定'))
    expect(callbacks.replaceText).toHaveBeenLastCalledWith(condensed)
    expect(invoke.mock.calls.some(([channel]) => channel === 'generation:pause')).toBe(false)
  })

  it.each(['GENERATION_PROVIDER_FAILED', 'GENERATION_SOURCE_CHANGED', 'CANCELLED'] as const)('handles a thrown %s during the single condense without hiding integrity errors', async code => {
    const draft = `${'长'.repeat(1400)}。`
    const runtime = fakeRuntime(attempt => {
      if (attempt === 1) return outcome(draft, 'stop', 1)
      throw Object.assign(new Error(code), { code })
    })
    const { invoke, context, callbacks, command } = setup({ runtime, wordsPerChapter: 1000, wordsTarget: 1000 })
    const result = command.execute({ step: {}, context, callbacks })
    if (code === 'GENERATION_PROVIDER_FAILED') await expect(result).resolves.toBe(draft)
    else {
      await expect(result).rejects.toThrow(code)
      expectNoDraftPersistence(invoke)
    }
    expect(runtime.complete).toHaveBeenCalledTimes(2)
  })

  it('rescues an overlength LENGTH draft only with a complete shorter STOP replacement', async () => {
    const condensed = `${'缩'.repeat(1350)}。`
    const runtime = fakeOutcomes(outcome('长'.repeat(1400), 'length', 1), outcome(condensed, 'stop', 2))
    const { context, callbacks, command } = setup({ runtime, wordsPerChapter: 1000, wordsTarget: 1000 })
    await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(condensed)
    expect(runtime.complete).toHaveBeenCalledTimes(2)
  })

  it('condenses an over-limit draft once and persists the in-range revision', async () => {
    const draft = `${'长'.repeat(2700)}。`
    const condensed = `${'缩'.repeat(2000)}。`
    const runtime = fakeOutcomes(outcome(draft, 'stop', 1), outcome(`<think>压缩</think>${condensed}`, 'stop', 2))
    const { invoke, context, callbacks, command } = setup({ runtime, wordsPerChapter: 2000, wordsTarget: 2000,
      globalGuidance: '压缩全局要求哨兵', writingStyle: '压缩文风哨兵', keyEvents: '压缩必需事件哨兵' })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(condensed)

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-condense'])
    const condenseTask = runtime.complete.mock.calls[1]![0]
    expect(condenseTask).toMatchObject({ output: 'visible-text', reasoningStage: 'drafting',
      budgetDemand: { kind: 'draft-units', requestedUnits: 2000, segmentable: false } })
    const condensePrompt = condenseTask.messages.at(-1)!.content
    expect(condensePrompt).toContain('1400–2600')
    expect(condensePrompt).toContain('目标 2000 字（按汉字计，不含标点）；请写到约 1700–2000 字。2600 字是参考上限')
    // 与自动续写相同的作者资料块，随后才是篇幅合同、待压缩正文。
    // 篇幅现状块：目标 2000、待压缩 2700 单位 → 约 1780、不超过 2100、删 920（34%）。
    expect(condensePrompt).toContain('【篇幅现状】待压缩正文当前约 2700 字，超出上限。请压缩到约 1780 字（参考上限 2100 字），即删去约 920 字，约占全文 34%。')
    // P1 Phase 1：内置模板渲染了 {{chapter_info}}，故作者原文重列（authorItems）不再注入；
    // 必需事件改由【本章蓝图】JSON 唯一承载（`"keyEvents"` 键）。
    const markers = ['【篇幅现状】', '【硬性要求】', '【本章蓝图】', '【全局写作要求】', '【文风要求】', '【文风适用边界】', '【小说配置事实】', '【作者资料（保留原文', '【本章篇幅合同】', '【待压缩正文】']
    const order = markers.map(marker => condensePrompt.indexOf(marker))
    expect(order.every(index => index >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((left, right) => left - right))
    // 必需事件哨兵落在【本章蓝图】JSON 内（不再是独立的「- 必需事件:」行）。
    expect(condensePrompt.indexOf('压缩必需事件哨兵')).toBeGreaterThan(condensePrompt.indexOf('【本章蓝图】'))
    expect(condensePrompt.indexOf('压缩必需事件哨兵')).toBeLessThan(condensePrompt.indexOf('【本章篇幅合同】'))
    // 去重不变量：必需事件在压缩轮内恰好 1 次。
    expect(condensePrompt.split('压缩必需事件哨兵')).toHaveLength(2)
    // 首章压缩复用合同，但不注入依赖前章的事实与时点规则。
    const zhPrecedence = FINALIZED_FACT_PRECEDENCE['zh-CN']
    const zhRule = condenseTask.messages[0]!.content
    expect(zhRule).toContain('可以写与既有事实相容的新行动和结果；普通无代价情节无需增加代价。')
    expect(zhRule).not.toContain(zhPrecedence.timeRuleStart)
    expect(zhRule.split(zhPrecedence.heading)).toHaveLength(2)
    expect(condensePrompt).not.toContain(zhPrecedence.heading)
    for (const text of ['压缩全局要求哨兵', '压缩文风哨兵', '压缩必需事件哨兵', draft]) expect(zhRule).not.toContain(text)
    expect(condensePrompt.endsWith(`【待压缩正文】\n${draft}`)).toBe(true)
    expect(invoke).toHaveBeenCalledWith(
      'db:draft-create',
      expect.objectContaining({ content: condensed, wordCount: 2000 }),
      expect.anything(),
      expect.anything(),
    )
    expect(invoke.mock.calls.some(([channel]) => channel === 'db:recovery-candidate-record')).toBe(false)
    expect(callbacks.replaceText).toHaveBeenLastCalledWith(condensed)
  })

  it('localizes the condense revision prompt for English manuscripts', async () => {
    const draft = `${'word '.repeat(1200).trim()}.`
    const condensed = `${'short '.repeat(900).trim()}.`
    const runtime = fakeOutcomes(outcome(draft, 'stop', 1), outcome(condensed, 'stop', 2))
    const { context, callbacks, command } = setup({ runtime, writingLanguage: 'en-US', wordsTarget: 900 })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(condensed)

    const condensePrompt = runtime.complete.mock.calls[1]![0].messages.at(-1)!.content
    expect(condensePrompt).toContain('between 630 and 1170 words')
    expect(condensePrompt).toContain('[Chapter length contract]')
    // 篇幅现状块：目标 900、待压缩 1200 词 → 约 801、不超过 945、删 399（33%）。
    expect(condensePrompt).toContain('[Current length] The manuscript to condense is about 1200 words, above the ceiling. Condense it to about 801 words (reference maximum 945 words), which means cutting about 399 words, roughly 33% of the text.')
    const order = ['[Current length]', '[Requirements]', '[Current chapter blueprint]', '[Project-wide writing guidance]', '[Writing style]', '[Novel configuration facts]',
      '[Author material (verbatim', '[Chapter length contract]', '[Manuscript to condense]'].map(marker => condensePrompt.indexOf(marker))
    expect(order.every(index => index >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((left, right) => left - right))
    // 首章压缩复用合同，但不注入依赖前章的事实与时点规则。
    const enPrecedence = FINALIZED_FACT_PRECEDENCE['en-US']
    const enRule = runtime.complete.mock.calls[1]![0].messages[0]!.content
    expect(enRule).toContain('New actions and outcomes consistent with established facts are allowed. Ordinary events need no added cost.')
    expect(enRule).not.toContain(enPrecedence.timeRuleStart)
    expect(enRule.split(enPrecedence.heading)).toHaveLength(2)
    expect(condensePrompt).not.toContain(enPrecedence.heading)
    expect(condensePrompt).not.toContain('【')
  })

  it.each([
    // 目标 900、待压缩 1300：约 801、不超过 945、删 499（38%）。
    { label: 'target 900 with a 1300-unit draft', target: 900, draftUnits: 1300, condensedUnits: 850, aim: 801, ceil: 945, cut: 499, percent: 38 },
    // 最小合法目标 100（上限 130）：ceilUnits=105 未被上限夹住，且严格大于 aimUnits=89；待压缩 140 → 删 51（36%）。
    { label: 'the minimum target 100 with a 140-unit draft', target: 100, draftUnits: 140, condensedUnits: 100, aim: 89, ceil: 105, cut: 51, percent: 36 },
  ])('states the current length, aim, ceiling and cut in the zh condense prompt: $label', async ({ target, draftUnits, condensedUnits, aim, ceil, cut, percent }) => {
    const draft = `${'长'.repeat(draftUnits)}。`
    const condensed = `${'缩'.repeat(condensedUnits)}。`
    const runtime = fakeOutcomes(outcome(draft, 'stop', 1), outcome(condensed, 'stop', 2))
    const { context, callbacks, command } = setup({ runtime, wordsTarget: target })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(condensed)

    const condensePrompt = runtime.complete.mock.calls[1]![0].messages.at(-1)!.content
    const block = `【篇幅现状】待压缩正文当前约 ${draftUnits} 字，超出上限。请压缩到约 ${aim} 字（参考上限 ${ceil} 字），即删去约 ${cut} 字，约占全文 ${percent}%。做法：逐段压缩，每段都删减描写、重复动作和心理，不要只删某一段。`
    expect(condensePrompt).toContain(`${block}\n\n【硬性要求】`)
    expect(condensePrompt.indexOf('【篇幅现状】')).toBeGreaterThan(condensePrompt.indexOf('请把下面的本章正文压缩修订到可接受篇幅内'))
  })

  it.each([
    { label: 'below the minimum', text: `${'缩'.repeat(600)}。`, finishReason: 'stop' as const },
    { label: 'truncated', text: `${'缩'.repeat(1000)}`, finishReason: 'length' as const },
    { label: 'unknown completion', text: '', finishReason: 'unknown' as const },
  ])('retains the complete original when the single condense revision is $label', async ({ text, finishReason }) => {
    const draft = `${'长'.repeat(1400)}。`
    const runtime = fakeOutcomes(outcome(draft, 'stop', 1), outcome(text, finishReason, 2))
    const { invoke, context, callbacks, command } = setup({ runtime, wordsPerChapter: 1000, wordsTarget: 1000 })
    await expect(command.execute({ step: {}, context, callbacks })).resolves.toBe(draft)
    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-condense'])
    expect(invoke).toHaveBeenCalledWith('db:draft-create', expect.objectContaining({ content: draft, wordCount: 1400 }), expect.anything(), expect.anything())
    expect(callbacks.replaceText).toHaveBeenLastCalledWith(draft)
    expect(callbacks.log).toHaveBeenLastCalledWith('第1章字数超过约定')
  })

  it('does not request a condense revision for a short draft that is continued into range', async () => {
    const runtime = fakeOutcomes(outcome('初'.repeat(1000), 'stop', 1), outcome(`${'续'.repeat(900)}。`, 'stop', 2))
    const { context, callbacks, command } = setup({ runtime, wordsPerChapter: 2000, wordsTarget: 2000 })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('续')

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])
  })

  it('continues a length result even after it has crossed 80%', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(5000), 'length', 1),
      outcome(`${'续'.repeat(800)}。`, 'stop', 2),
    )
    const { context, callbacks, command } = setup({ runtime, wordsPerChapter: 6000 })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('续')
    expect(runtime.complete).toHaveBeenCalledTimes(2)
  })

  it('asks a below-target continuation for the remaining units under the reference maximum and repeats the length contract', async () => {
    const runtime = fakeOutcomes(outcome(`${'初'.repeat(1000)}。`, 'stop', 1), outcome(`${'续'.repeat(900)}。`, 'stop', 2))
    const { context, callbacks, command } = setup({ runtime, wordsPerChapter: 2000, wordsTarget: 2000 })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('续')

    const continuation = runtime.complete.mock.calls[1]![0]
    expect(continuation).toMatchObject({ purpose: 'chapter-draft-continuation', budgetDemand: { requestedUnits: 1000 } })
    const prompt = continuation.messages.at(-1)!.content
    // P8：续写指令只给一个目标数（到本章目标还差多少），不再同时给「距合格线差额」和「补足额度」两个数。
    expect(prompt).toContain('- 本章已写约 1000 字，目标 2000 字，还差 1000 字。请把差额写满：推进本章蓝图内尚未落地的事件、动作或对话，不要用总结句、心理旁白或景物堆砌凑数。')
    expect(prompt).toContain('- 新增部分绝不超过 1600 字；接近目标时按本章结束状态收束，停在完整句子和自然段落末尾。')
    // 同一段里不得再出现第二个目标数（合格线 1700 只应出现在篇幅合同里，不进续写指令）
    expect(prompt).not.toContain('距合格线')
    expect(prompt).not.toContain('本次续写补足约')
    expect(prompt).toContain('【本章篇幅合同】\n目标 2000 字（按汉字计，不含标点）；请写到约 1700–2000 字。2600 字是参考上限')
    expect(prompt.indexOf('【本章篇幅合同】')).toBeLessThan(prompt.indexOf('【本章蓝图】'))
    expect(prompt).not.toContain('剩余约')
  })

  it.each([
    { writingLanguage: 'zh-CN' as const, initial: `${'初'.repeat(2100)}`, addition: '收束。', target: 2000,
      instruction: '- 本章已达到目标篇幅：只补完被截断的句子并收束当前场景，新增部分约 150 字以内、绝不超过 500 字，不要展开新事件。',
      contract: '【本章篇幅合同】' },
    { writingLanguage: 'en-US' as const, initial: 'word '.repeat(1000).trim(), addition: 'and the door closed.', target: 900,
      instruction: '- The chapter has reached its target length: only finish the truncated sentence and close the current scene in about 150 words or fewer, never more than 170; do not start new events.',
      contract: '[Chapter length contract]' },
  ])('limits a $writingLanguage length-truncated continuation at the target to closing the truncated sentence', async ({ writingLanguage, initial, addition, target, instruction, contract }) => {
    const runtime = fakeOutcomes(outcome(initial, 'length', 1), outcome(addition, 'stop', 2))
    const { context, callbacks, command } = setup({ runtime, writingLanguage, wordsPerChapter: target, wordsTarget: target })

    await command.execute({ step: {}, context, callbacks })

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual(['chapter-draft', 'chapter-draft-continuation'])
    const continuation = runtime.complete.mock.calls[1]![0]
    expect(continuation.budgetDemand).toMatchObject({ requestedUnits: 150 })
    const prompt = continuation.messages.at(-1)!.content
    expect(prompt).toContain(instruction)
    expect(prompt).toContain(contract)
    expect(prompt).not.toMatch(/剩余约 0|approximately 0 words/u)
  })

  it('saves a complete over-limit continuation after the single condense fails', async () => {
    const initialCandidate = `${'甲'.repeat(3200)}。`
    const continuation = `${'乙'.repeat(701)}。`
    const runtime = fakeOutcomes(
      outcome(initialCandidate, 'length', 1),
      outcome(continuation, 'stop', 2),
      outcome('', 'unknown', 3),
    )
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsPerChapter: 3000,
      wordsTarget: 3000,
    })

    const completedDraft = `${initialCandidate}\n\n${continuation}`
    await expect(command.execute({ step: {}, context, callbacks }))
      .resolves.toBe(completedDraft)

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual([
      'chapter-draft',
      'chapter-draft-continuation',
      'chapter-draft-condense',
    ])
    expect(invoke).toHaveBeenCalledWith('db:draft-create', expect.objectContaining({ content: completedDraft, wordCount: 3901 }), expect.anything(), expect.anything())
  })

  it('keeps an over-target length candidate visible when the shared budget cannot continue it', async () => {
    const initialCandidate = `${'甲'.repeat(3500)}。`
    const runtime = fakeRuntime((attempt) => {
      if (attempt === 1) return outcome(initialCandidate, 'length', 1)
      throw new Error('生成会话已用尽请求次数。')
    })
    const setupResult = setup({ runtime, wordsPerChapter: 3000, wordsTarget: 3000 })
    const replaceText = vi.fn()
    const callbacks = Object.assign(setupResult.callbacks, { replaceText })

    await expect(setupResult.command.execute({
      step: {},
      context: setupResult.context,
      callbacks,
    })).rejects.toThrow('生成会话已用尽请求次数')

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual([
      'chapter-draft',
      'chapter-draft-continuation',
    ])
    expect(replaceText).toHaveBeenLastCalledWith(initialCandidate)
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringContaining('已保存为项目恢复候选'))
    expectNoDraftPersistence(setupResult.invoke)
  })

  it('keeps frozen relevant state, continuity, and selected references in continuations', async () => {
    const characterStateSentinel = 'UNIQUE_ROLE_STATE_MIDDLE_SENTINEL'
    const characterProfileSentinel = 'UNIQUE_AUTHOR_PROFILE_SENTINEL'
    const continuitySentinel = 'UNIQUE_DERIVED_SUMMARY_MUST_NOT_REACH_PROVIDER'
    const finalizedEvidenceSentinel = 'UNIQUE_FINALIZED_ORIGINAL_MIDDLE_SENTINEL'
    const referenceSentinel = 'UNIQUE_SELECTED_REFERENCE_MIDDLE_SENTINEL'
    const characterCards = [
      {
        name: '林岚',
        role: 'protagonist',
        personality: characterProfileSentinel,
        currentState: {
          powerLevel: '普通人',
          location: '旧档案馆',
          physicalState: '轻伤',
          mentalState: characterStateSentinel,
          keyItems: '蓝色钥匙',
          recentEvents: '接到交接任务',
          updatedAtChapter: 1,
        },
      },
      {
        name: '周岚',
        role: 'supporting',
        currentState: { mentalState: 'IRRELEVANT_ROLE_STATE_SENTINEL' },
      },
    ]
    const sharedSetup = {
      chapterNumber: 2,
      characters: ['林岚'],
      characterCards,
      continuity: [{
        draftId: 41,
        chapterNumber: 1,
        chapterTitle: '交接',
        chapterNotes: continuitySentinel,
        facts: [{
          category: 'character-state' as const,
          entities: ['林岚'],
          statement: continuitySentinel,
          sourceChapter: 1,
          evidence: finalizedEvidenceSentinel,
        }],
      }],
      knowledgeResults: [{ fileName: 'author-notes.md', score: 0.99, text: referenceSentinel }],
    }
    const initialRuntime = fakeOutcomes(outcome(`${'首'.repeat(500)}。`, 'stop', 1))
    const initial = setup({
      runtime: initialRuntime,
      chapterNumber: 1,
      wordsTarget: 500,
      characters: sharedSetup.characters,
      characterCards,
    })
    await initial.command.execute({ step: {}, context: initial.context, callbacks: initial.callbacks })
    const initialPrompt = initialRuntime.complete.mock.calls[0]?.[0].messages
      .find(message => message.role === 'user')?.content ?? ''
    const continuationRuntime = fakeOutcomes(
      outcome('初'.repeat(100), 'length', 1),
      outcome(`${'续'.repeat(400)}。`, 'stop', 2),
    )
    const continuation = setup({
      runtime: continuationRuntime,
      wordsTarget: 500,
      ...sharedSetup,
    })
    await continuation.command.execute({ step: {}, context: continuation.context, callbacks: continuation.callbacks })
    const continuationPrompt = continuationRuntime.complete.mock.calls[1]?.[0].messages
      .find(message => message.role === 'user')?.content ?? ''

    const overTargetContinuationRuntime = fakeOutcomes(
      outcome(`${'甲'.repeat(3100)}。`, 'length', 1),
      outcome(`${'乙'.repeat(400)}。`, 'stop', 2),
    )
    const overTargetContinuation = setup({
      runtime: overTargetContinuationRuntime,
      wordsPerChapter: 3000,
      wordsTarget: 3000,
      ...sharedSetup,
    })
    await overTargetContinuation.command.execute({
      step: {},
      context: overTargetContinuation.context,
      callbacks: overTargetContinuation.callbacks,
    })
    const overTargetContinuationPrompt = overTargetContinuationRuntime.complete.mock.calls[1]?.[0].messages
      .find(message => message.role === 'user')?.content ?? ''

    for (const prompt of [initialPrompt, continuationPrompt, overTargetContinuationPrompt]) {
      expect(prompt).toContain(characterProfileSentinel)
      expect(prompt).not.toContain(characterStateSentinel)
      expect(prompt).not.toContain('IRRELEVANT_ROLE_STATE_SENTINEL')
      expect(prompt).not.toContain(continuitySentinel)
    }
    for (const prompt of [continuationPrompt, overTargetContinuationPrompt]) {
      expect(prompt).toContain(finalizedEvidenceSentinel)
      expect(prompt).toContain(referenceSentinel)
    }
    for (const runtime of [initialRuntime, continuationRuntime, overTargetContinuationRuntime]) {
      for (const [task] of runtime.complete.mock.calls) {
        for (const text of [characterProfileSentinel, finalizedEvidenceSentinel, referenceSentinel]) expect(task.messages[0]!.content).not.toContain(text)
      }
    }
  })

  it.each([
    { writingLanguage: 'zh-CN' as const, opening: '木门只能从里面打开。', middle: '铜钥匙仍由林岚保管。', ending: '她停在走廊尽头。', filler: '初', advance: '续', closing: '终' },
    { writingLanguage: 'en-US' as const, opening: 'The wooden door opens only from inside.', middle: 'Lin still holds the brass key.', ending: 'She stops at the end of the corridor.', filler: 'opening ', advance: 'advance ', closing: 'closing ' },
  ])('sends the full accumulated $writingLanguage manuscript through continuation and no-progress recovery', async ({
    writingLanguage, opening, middle, ending, filler, advance, closing,
  }) => {
    const initial = [opening, filler.repeat(1000).trim(), middle, filler.repeat(1000).trim(), ending].join('\n\n')
    const accepted = `${advance.repeat(500).trim()}。`
    // 2026-10-17 P8：最终稿需越过合格线（默认目标 5000 的 85% = 4250），否则会再触发一轮续写。
    const recovered = `${closing.repeat(2800).trim()}。`
    const discarded = 'DISCARDED_LOW_PROGRESS'
    const runtime = fakeOutcomes(
      outcome(`<think>HIDDEN_REASONING</think>\n${initial}\n\n未完待续`, 'stop', 1),
      outcome(accepted, 'length', 2),
      outcome(discarded, 'length', 3),
      outcome(recovered, 'stop', 4),
    )
    const { invoke, context, callbacks, command } = setup({ runtime, writingLanguage })

    await command.execute({ step: {}, context, callbacks })

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual([
      'chapter-draft',
      'chapter-draft-continuation',
      'chapter-draft-continuation',
      'chapter-draft-no-progress-recovery',
    ])
    const prompts = runtime.complete.mock.calls.slice(1).map(([task]) => task.messages[1]!.content)
    const accumulated = `${initial}\n\n${accepted}`
    for (const [index, prompt] of prompts.entries()) {
      expect(prompt).toContain(index === 0 ? initial : accumulated)
      expect(prompt).not.toContain('HIDDEN_REASONING')
      expect(prompt).not.toContain('未完待续')
      expect(prompt).not.toContain(discarded)
    }
    expect(invoke).toHaveBeenCalledWith('db:draft-create', expect.objectContaining({
      content: `${accumulated}\n\n${recovered}`,
    }), projectPath, expect.anything())
  })

  it('recovers once from an output-limited continuation with no visible progress and commits only the recovered draft', async () => {
    const initial = '初'.repeat(4000)
    const discarded = '初'.repeat(200)
    const recovered = `${'续'.repeat(1000)}。`
    const runtime = fakeOutcomes(
      outcome(initial, 'length', 1),
      outcome(discarded, 'length', 2),
      outcome(recovered, 'stop', 3),
    )
    const { invoke, context, callbacks, command } = setup({ runtime })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('续')

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual([
      'chapter-draft',
      'chapter-draft-continuation',
      'chapter-draft-no-progress-recovery',
    ])
    const system = runtime.complete.mock.calls[0]![0].messages[0]!.content
    for (const [task] of runtime.complete.mock.calls) {
      expect(task.messages.map(message => message.role)).toEqual(['system', 'user'])
      expect(task.messages[0]!.content).toBe(system)
      expect(system.split('【本章执行合同】')).toHaveLength(2)
      expect(task.messages[1]!.content).not.toContain('【本章执行合同】')
    }
    expect(runtime.complete.mock.calls.map(([task]) => task.budgetDemand)).toEqual([5000, 1000, 1000].map(requestedUnits => ({
      kind: 'draft-units', writingLanguage: 'zh-CN', requestedUnits, segmentable: false,
    })))
    expect(callbacks.log).toHaveBeenCalledWith(expect.stringMatching(
      /visibleUnitsBefore=4000 candidateVisibleUnits=200 mergedDelta=0 accepted=false/u,
    ))
    const persisted = invoke.mock.calls.find(([channel]) => channel === 'db:draft-create')
    expect((persisted?.[1] as { content: string }).content).toBe(`${initial}\n\n${recovered}`)
    expect(invoke.mock.calls.filter(([channel]) => channel === 'db:draft-create')).toHaveLength(1)
    expect(JSON.stringify(vi.mocked(callbacks.log).mock.calls)).not.toContain(discarded)
  })

  it('keeps empty context wrappers and private no-progress recovery instructions in English', async () => {
    const initial = 'opening '.repeat(4000)
    const discarded = 'opening '.repeat(200)
    const recovered = `${'advance '.repeat(1000)}.`
    const runtime = fakeOutcomes(
      outcome(initial, 'length', 1),
      outcome(discarded, 'length', 2),
      outcome(recovered, 'stop', 3),
    )
    const authorGuidance = 'Keep “夜航 Café” exactly; do not translate café.'
    const { context, callbacks, command } = setup({
      runtime,
      writingLanguage: 'en-US',
      chapterNumber: 2,
      userGuidance: authorGuidance,
      previousFinalizedContent: 'The previous chapter is finalized.',
    })

    await command.execute({ step: {}, context, callbacks })

    const prompts = runtime.complete.mock.calls.map(([task]) => (
      task.messages.find(message => message.role === 'user')?.content ?? ''
    ))
    expect(prompts).toHaveLength(3)
    expect(prompts[0]).toContain(authorGuidance)
    expect(prompts[0]).toContain('(no future chapter blueprints)')
    expect(prompts[0]).toContain('[Sourced history and candidates]')
    expect(prompts[0]).toContain('(no relevant knowledge-base context)')
    expect(prompts[0]).toContain('(no additional author material)')
    expect(prompts[1]).toContain('Continue the current chapter seamlessly')
    expect(prompts[2]).toContain('This is the only no-progress recovery attempt')
    const system = runtime.complete.mock.calls[0]![0].messages[0]!.content
    for (const [task] of runtime.complete.mock.calls) {
      expect(task.messages.map(message => message.role)).toEqual(['system', 'user'])
      expect(task.messages[0]!.content).toBe(system)
      expect(system.split('[Current-chapter execution contract]')).toHaveLength(2)
      expect(system).not.toContain(authorGuidance)
      expect(system).not.toContain('The previous chapter is finalized.')
      expect(task.messages[1]!.content).toContain(authorGuidance)
      expect(task.messages[1]!.content).not.toContain('[Current-chapter execution contract]')
    }
    expect(prompts.join('\n')).not.toMatch(/【(?:硬性要求|本章蓝图|后续章节大纲预告|角色状态档案|第\d+章)/u)
  })

  it('fails closed after the only no-progress recovery also makes no visible progress', async () => {
    const initial = '初'.repeat(4000)
    const runtime = fakeOutcomes(
      outcome(initial, 'length', 1),
      outcome('初'.repeat(200), 'length', 2),
      outcome('初'.repeat(300), 'length', 3),
    )
    const { invoke, context, callbacks, command } = setup({ runtime })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow(/恢复请求仍未增加足够的新正文/u)

    expect(runtime.complete.mock.calls.map(([task]) => task.purpose)).toEqual([
      'chapter-draft',
      'chapter-draft-continuation',
      'chapter-draft-no-progress-recovery',
    ])
    expectNoDraftPersistence(invoke)
  })

  it('injects chapter, future blueprint, and user guidance into the semantic initial task', async () => {
    const runtime = fakeOutcomes(outcome(`${'正文'.repeat(2500)}。`, 'stop'))
    const { context, callbacks, command } = setup({
      runtime,
      blueprints: [{ chapterNumber: 2, title: '蓝门回声', keyEvents: '追查蓝色漆屑与撞击声' }],
      userGuidance: '第一章必须以潮湿灯塔开场',
    })

    const contextWithSkill = {
      ...context,
      writingSkills: Object.freeze({
        drafting: Object.freeze({
          skillId: 'user:scene-craft', name: 'Scene craft', stage: 'drafting' as const,
          source: 'user' as const, writingLanguage: 'zh-CN' as const,
          content: '用具体动作推进因果变化。', utf8Bytes: 36,
        }),
      }),
    }
    await command.execute({ step: {}, context: contextWithSkill, callbacks })

    const task = runtime.complete.mock.calls[0]?.[0] as GenerationTask
    const prompt = task.messages.find(message => message.role === 'user')?.content ?? ''
    expect(task).toMatchObject({ purpose: 'chapter-draft', output: 'visible-text' })
    expect(prompt).toContain('【补充写作 Skill：Scene craft】')
    expect(prompt).toContain('用具体动作推进因果变化。')
    expect(task.messages[0]!.content).not.toContain('用具体动作推进因果变化。')
    expect(prompt).not.toMatch(/\{\{(?:chapter_info|future_blueprints|user_guidance)\}\}/u)
    expect(prompt).toContain('- 第2章《蓝门回声》：追查蓝色漆屑与撞击声')
    expect(prompt).toContain('第一章必须以潮湿灯塔开场')
  })

  it.each(['content_filter', 'error', 'unknown', 'cancelled'] as const)(
    'rejects finishReason=%s and leaves no draft residue',
    async finishReason => {
      const runtime = fakeOutcomes(outcome(`${'正文'.repeat(2500)}。`, finishReason))
      const { invoke, context, callbacks, command } = setup({ runtime })

      await expect(command.execute({ step: {}, context, callbacks })).rejects.toThrow()
      expectNoDraftPersistence(invoke)
    },
  )

  it('surfaces a main-owned safe provider failure code without saving a draft', async () => {
    const failed = outcome('', 'error')
    Object.assign(failed.receipt, { failureCode: 'GENERATION_PROVIDER_FAILED' })
    const runtime = fakeOutcomes(failed)
    const { invoke, context, callbacks, command } = setup({ runtime })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toMatchObject({ code: 'GENERATION_PROVIDER_FAILED' })
    expect(runtime.complete).toHaveBeenCalledOnce()
    expectNoDraftPersistence(invoke)
  })

  it('does not turn untrusted failure text into a displayed code', async () => {
    const failed = outcome('', 'error')
    Object.assign(failed.receipt, { failureCode: 'provider body: synthetic-private-key' })
    const runtime = fakeOutcomes(failed)
    const { context, callbacks, command } = setup({ runtime })

    const error = await command.execute({ step: {}, context, callbacks }).catch(value => value)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toHaveProperty('code')
    expect(error.message).not.toContain('synthetic-private-key')
  })

  it('rejects a no-progress continuation and leaves no draft residue', async () => {
    const runtime = fakeOutcomes(
      outcome('初'.repeat(200), 'stop', 1),
      outcome('无有效增量。', 'stop', 2),
    )
    const { invoke, context, callbacks, command } = setup({ runtime })

    await expect(command.execute({ step: {}, context, callbacks })).rejects.toThrow('明显未达到章节目标')
    expectNoDraftPersistence(invoke)
  })

  it('uses at most seven continuations and leaves a still-truncated chapter uncommitted', async () => {
    const results = [outcome('初'.repeat(1000), 'length', 1)]
    for (let attempt = 2; attempt <= 8; attempt += 1) {
      results.push(outcome(`第${attempt}段${'续'.repeat(1000)}。`, 'length', attempt))
    }
    const runtime = fakeOutcomes(...results)
    const { invoke, context, callbacks, command } = setup({
      runtime,
      wordsPerChapter: 20_000,
      wordsTarget: 20_000,
    })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow('AI 输出达到本次请求长度限制，尚未完整生成')
    expect(runtime.complete).toHaveBeenCalledTimes(8)
    expectNoDraftPersistence(invoke)
  })

  it('uses lease reasoning evidence and refuses to continue hidden reasoning residue', async () => {
    const runtime = fakeOutcomes(outcome('<think>推理耗尽</think>', 'length', 1, true))
    const { invoke, context, callbacks, command } = setup({ runtime })

    await expect(command.execute({ step: {}, context, callbacks }))
      .rejects.toThrow('无法安全续接隐藏推理过程')
    expect(runtime.complete).toHaveBeenCalledOnce()
    expectNoDraftPersistence(invoke)
  })

  it('aborts a cancelled run before any database version query or commit', async () => {
    let resolveAttempt: ((value: GenerationOutcome) => void) | undefined
    const runtime = fakeRuntime(() => new Promise<GenerationOutcome>(resolve => {
      resolveAttempt = resolve
    }))
    const { invoke, context, callbacks, command } = setup({ runtime })

    const execution = command.execute({ step: {}, context, callbacks })
    await vi.waitFor(() => expect(resolveAttempt).toBeTypeOf('function'))
    context.cancelled = true
    resolveAttempt!(outcome(`${'正文'.repeat(2500)}。`, 'stop'))

    await expect(execution).rejects.toThrow('工作流已取消')
    expectNoDraftPersistence(invoke)
  })

  it('leaves no draft residue when opening the generation runtime fails', async () => {
    const createRuntime = vi.fn<GenerateDraftCommandDependencies['createRuntime']>()
      .mockRejectedValue(new Error('lease unavailable'))
    const runtime = { createRuntime, complete: vi.fn(), execute: vi.fn(), close: vi.fn() }
    const { invoke, context, callbacks, command } = setup({ runtime })

    await expect(command.execute({ step: {}, context, callbacks })).rejects.toThrow('lease unavailable')
    expectNoDraftPersistence(invoke)
  })

  /**
   * P1 验收：一张**已经落地**的角色卡（即采用决策已写入名册之后）必须逐字进入 Prompt。
   *
   * 这条测试刻意不碰 `toWriterChapterInfo` / `writerChapterInfo` —— 只断言名册读取 →
   * `readCharacterProfiles` → prompt 文本这条链路，因此不会扰动恢复指纹
   * （`GENERATION_DRAFT_RECOVERY_AUTHOR_INPUT_CHANGED` 依赖 `JSON.stringify(writerChapterInfo)`）。
   */
  it('P1 acceptance: a landed card enters the prompt verbatim, including its outgoing relationship', async () => {
    const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
    const f = setup({
      runtime, wordsTarget: 500, characters: ['沈舟', '沈晚'],
      characterCards: [
        { name: '沈舟', characterId: 'card-shenzhou', role: 'protagonist', currentState: {},
          personality: 'LANDED_CARD_PERSONALITY', background: 'LANDED_CARD_BACKGROUND',
          notes: '来源：第 3 章蓝图',
          relationships: [{ target: '沈晚', relation: '情感锚点' }] },
        { name: '沈晚', characterId: 'card-shenwan', role: 'supporting', currentState: {},
          personality: 'TARGET_CARD_PERSONALITY' },
      ],
    })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

    const prompt = runtime.complete.mock.calls[0]![0].messages.map(message => message.content).join('\n')
    // 卡片本体：姓名 / 定位 / 事实字段全部逐字进 prompt。
    expect(prompt).toContain('沈舟 (protagonist)')
    expect(prompt).toContain('LANDED_CARD_PERSONALITY')
    expect(prompt).toContain('LANDED_CARD_BACKGROUND')
    expect(prompt).toContain('来源：第 3 章蓝图')
    // 出边：作者填的方向与措辞原样出现，且不镜像出反向边。
    expect(prompt).toContain('relationship: 沈晚 (情感锚点)')
    expect(prompt).not.toContain('relationship: 沈舟 (')
    // 对面的卡也照常注入，但只带它自己的入边（本用例没有）。
    expect(prompt).toContain('沈晚 (supporting)')
    expect(prompt).toContain('TARGET_CARD_PERSONALITY')
  })

  it('P1 acceptance: a card the author left unadopted never reaches the prompt', async () => {
    const runtime = fakeOutcomes(outcome('本章正文。'.repeat(125), 'stop'))
    const f = setup({
      runtime, wordsTarget: 500, characters: ['沈舟'],
      characterCards: [
        { name: '沈舟', characterId: 'card-shenzhou', role: 'protagonist', currentState: {},
          personality: 'ADOPTED_CARD_SENTINEL' },
        { name: '陆危楼', characterId: 'card-lu', role: 'antagonist', currentState: {},
          personality: 'UNADOPTED_CANDIDATE_SENTINEL' },
      ],
    })
    await f.command.execute({ step: {}, context: f.context, callbacks: f.callbacks })

    const prompt = runtime.complete.mock.calls[0]![0].messages.map(message => message.content).join('\n')
    expect(prompt).toContain('ADOPTED_CARD_SENTINEL')
    // 未采用候选不是名册成员，本章蓝图也没点名 → 不得出现在任何 prompt 里。
    expect(prompt).not.toContain('UNADOPTED_CANDIDATE_SENTINEL')
    expect(prompt).not.toContain('陆危楼')
  })

  // ===== 退化与照搬门禁（A3 / A4）=====
  const noDraftCreated = (invoke: { mock: { calls: unknown[][] } }) =>
    !invoke.mock.calls.some(call => call[0] === 'db:draft-create')

  it('首稿出现占位拒绝语即拒绝，不落草稿库', async () => {
    const runtime = fakeRuntime(() => outcome('作为 AI，我无法继续写这一段。', 'stop'))
    const { invoke, context, callbacks, command } = setup({ runtime, chapterNumber: 1, wordsTarget: 500 })

    await expect(command.execute({ step: {}, context, callbacks })).rejects.toThrow(/占位或拒绝语/u)
    expect(noDraftCreated(invoke)).toBe(true)
  })

  it('同一长句整篇复读只在最终闸拦下（首稿放行，因为首稿还没写满）', async () => {
    const sentence = '他推开门，看见父亲坐在黑暗里，手里攥着一张纸。'
    const runtime = fakeRuntime(() => outcome(sentence.repeat(20), 'stop'))
    const { invoke, context, callbacks, command } = setup({ runtime, chapterNumber: 1, wordsTarget: 500 })

    await expect(command.execute({ step: {}, context, callbacks })).rejects.toThrow(/复读/u)
    expect(noDraftCreated(invoke)).toBe(true)
  })

  it('正文几乎就是必需事件的原句时拒绝，并提示重新生成而不是改写', async () => {
    const eventA = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳'
    const eventB = '春夏秋冬风花雪月山川湖海日月星辰'
    const eventC = '东西南北上下左右前后内外表里始终'
    const runtime = fakeRuntime(() => outcome(
      [`开头一段完全不一样的话。${eventA}`, `中间又换一种说法继续。${eventB}`, `结尾再说点别的。${eventC}`].join('\n\n'),
      'stop',
    ))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 1,
      wordsTarget: 80,
      keyEvents: [eventA, eventB, eventC].join('\n'),
    })

    await expect(command.execute({ step: {}, context, callbacks })).rejects.toThrow(/照搬细纲/u)
    expect(noDraftCreated(invoke)).toBe(true)
  })

  it('短细纲出现占位语时降级继续，正文仍生成', async () => {
    const variedProse = Array.from({ length: 40 }, (_, index) => `第${index + 1}天，他推开门，屋里没有人。`).join('')
    const runtime = fakeRuntime(() => outcome(variedProse, 'stop'))
    runtime.outline.mockResolvedValue(outcome('作为 AI，我无法继续。', 'stop'))
    const { invoke, context, callbacks, command } = setup({ runtime, chapterNumber: 1, wordsTarget: 500 })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('他推开门')
    expect(invoke.mock.calls.some(call => call[0] === 'db:draft-create')).toBe(true)
  })

  it('续写轮复读被丢弃，一次恢复后正常入库', async () => {
    const repeated = '他推开门，看见父亲坐在黑暗里，手里攥着一张纸。'
    // 每一轮的恢复内容都带轮次编号：同一段复用多次会被判成复读，那是另一条判据。
    const runtime = fakeRuntime(attempt => {
      if (attempt === 1) return outcome('雨停了。'.repeat(20), 'stop')
      if (attempt === 2) return outcome(`${repeated}\n${repeated}\n${repeated}`, 'stop')
      return outcome(
        Array.from({ length: 30 }, (_, index) => `第${attempt}-${index + 1}次，他走进里屋，看见桌上摊着一张旧地图。`).join(''),
        'stop',
      )
    })
    const { invoke, context, callbacks, command } = setup({ runtime, chapterNumber: 1, wordsTarget: 500 })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain('旧地图')
    expect(invoke.mock.calls.some(call => call[0] === 'db:draft-create')).toBe(true)
  })

  it('少量复用必需事件只提示不阻断', async () => {
    const eventA = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳'
    const eventB = '春夏秋冬风花雪月山川湖海日月星辰'
    // 三段填充必须是**不同**的文字，否则同一句重复三次会先被复读判据拦下。
    const buildFiller = (mark: string) => Array.from(
      { length: 20 },
      (_, index) => `${mark}${index + 1}步，风从窗缝里挤进来吹得灯焰摇晃。`,
    ).join('')
    const runtime = fakeRuntime(() => outcome(`${buildFiller('甲')}${eventA}${buildFiller('乙')}${eventB}${buildFiller('丙')}`, 'stop'))
    const { invoke, context, callbacks, command } = setup({
      runtime,
      chapterNumber: 1,
      wordsTarget: 500,
      keyEvents: [eventA, eventB].join('\n'),
    })

    await expect(command.execute({ step: {}, context, callbacks })).resolves.toContain(eventA)
    expect(invoke.mock.calls.some(call => call[0] === 'db:draft-create')).toBe(true)
  })
})
