# CARD-1205 · AI 味三层闸门（规则块 ＋ 扫描表 ＋ 命中日志）实施任务书

> **2026-12-07 结项：分支 `card/ai-slop-gate` 判「废弃·不合并」，已删本地分支（was `0ab1a5fe0`）。**
> 证据：`ai-slop-rules.ts` 主线与分支**逐字节相同**（65 行）；`ai-slop-scan.ts` 主线 **397 行** vs 分支 364 行、分支→主线 `+35/−0`（主线是超集）；`generate-draft.command.ts` `+57/−4`；6 份协作文档主线全有；分支唯一独有的 `.batch/.../ch1-1204-交叉审核-….md` 是被语料红线撤下的正文切片件。**重放会把主线倒回 30 天前**，故不重放。
> 留档：`.runtime/retired-branches/ai-slop-gate/0001…0007-*.patch`（7 笔，`format-patch`）。**不许从 reflog 复活分支**；真要重做，用补丁在最新主线上重放并重走判据。
> 本文以下内容保留原样，仅作历史实施记录。

- 开卡：项目总负责人｜出卡：developer（架构顾问）2026-12-05
- 依据设计稿：`.batch/night/staging/design-ai-slop-gate-20261205.md`（233 行，主人 12-05 已批开工）
- 实施方：豆包（外部 agent）。**本任务书自足**：规则全文、正则全文、行号锚点、验收读数都在本文里，不需要回读设计稿，也不需要回来问出卡人。
- 基线：分支 `exp/mainline-1119`，HEAD `376a633e5`（出卡时实测）。**动手前先跑 `git rev-parse HEAD`，不是这个值就停下来报卡点，不要自行 rebase。**

## 0. 开工前必做四件事

```bash
cd C:/develop/workspace/AI-writer/develop
git rev-parse --abbrev-ref HEAD     # 期望 exp/mainline-1119
git rev-parse --short HEAD          # 期望 376a633e5
pnpm check:fast                     # 基线必须全绿；不绿就是环境问题，先报
```

再确认三处锚点仍然落在这里（行号会随合并漂移，**以锚点文本为准，行号只作定位起点**）：

| 锚点文本 | 当前行号 |
|---|---|
| `const PROSE_REGISTER_BLOCK_ZH = ` | `generate-draft.command.ts:681` |
| `function injectProseRegisterIntoInitialPrompt(` | `:712` |
| `${PROSE_REGISTER_BLOCK_ZH}【文风要求】` | `:776` |
| `injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build())` | `:1317` |
| `if (!alreadySaved) {`（全文就绪块） | `:1807` |
| `const proseShape = measureProseShape(` | `:1808` |
| `'generation:commit-draft'` | `:1856` |
| `draftPersisted = true` | `:1913` |
| `'review-revision:commit-revision'` | `review-revision-command.ts:171` |

不存在与上述文本一致的锚点 ⇒ 停下来报卡点，**不要猜位置**。

---

## 1. 改动清单（7 处新增 / 4 处插入，逐条给锚点）

### 1.1 新增文件

| # | 文件 | 内容 | 要求 |
|---|---|---|---|
| N1 | `src/shared/ai-slop-scan.ts` | 74 条扫描表常量 `AI_SLOP_SCAN_PATTERNS`、类型 `AiSlopHit`、纯函数 `scanAiSlopHits()`、`selectAiSlopLogEntries()` | 与 `src/shared/prose-shape.ts` 同层、无副作用、不 import 任何 electron/node 模块、可在单测直接调 |
| N2 | `src/shared/ai-slop-rules.ts` | 15 族规则块常量 `AI_SLOP_RULES_BLOCK_ZH` / `AI_SLOP_RULES_BLOCK_EN` | 只导出常量，不含逻辑 |
| N3 | `electron/services/ai-slop-scan-log.ts` | 主进程落盘 `recordAiSlopScan()` | 照 `electron/services/llm-probe.ts` 的写法（`appendFileSync` + `mkdirSync(recursive)` + 全 `try/catch` 吞掉），路径见 §5 |
| N4 | `src/shared/__tests__/ai-slop-scan.test.ts` | 扫描表与分档单测 | 见 §7 |
| N5 | `electron/services/__tests__/ai-slop-scan-log.test.ts` | 落盘单测 | 见 §7 |

### 1.2 插入点（4 处）

| # | 文件:函数 | 位置锚点 | 动作 |
|---|---|---|---|
| I1 | `generate-draft.command.ts` · `injectProseRegisterIntoInitialPrompt`（`:712-725`）之后 | 紧跟该函数结束的 `}` 之后 | **新增** `injectAiSlopRulesIntoInitialPrompt(writingLanguage, prompt)`：**逐字复用** `:712-725` 的锚点查找逻辑（同样的 `styleHeadings` 数组、同样的 `indexOf` 排序、同样的退化分支），只把注入的 `block` 换成 `AI_SLOP_RULES_BLOCK_*`。它插在同一个文风标题之前 ⇒ 因为调用顺序是「register 先、ai-slop 后」，AI 味块自然落在【叙述语域】之后、【文风要求】之前 |
| I2 | 同上 `:1317` | `injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build())` | 改为 `injectAiSlopRulesIntoInitialPrompt(writingLanguage, injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build()))` —— **顺序不可交换** |
| I3 | 同上 `draftAuthorMaterialBlock` `:776`（英文 `:795`） | `${PROSE_REGISTER_BLOCK_ZH}【文风要求】` | 改为 `${PROSE_REGISTER_BLOCK_ZH}${AI_SLOP_RULES_BLOCK_ZH}【文风要求】`；英文同理改为 `${PROSE_REGISTER_BLOCK_EN}[Writing style]` |
| I4 | 同上 `:1807` 的 `if (!alreadySaved) {` 块 | 在 `:1835` 的 `if (proseShape) {…}` 结束之后、`:1836` 的 `}` 之前 | 调用扫描、把结果暂存局部变量 `slopScan`（**此处不写盘**，理由见 §5.4）。写入点见 I5 |
| I5 | 同上 `:1913` `draftPersisted = true` 之后 | 紧跟 `:1913` | 落库成功后一次写盘：`await ipc.invokeWithProjectSession(projectSession, 'generation:record-slop-scan', { … })`，`draftId: createResult.id`、`draftVersion: nextVersion`。**写盘失败只吞掉并 `callbacks.log` 一行，不影响返回值** |
| I6 | `review-revision-command.ts` · `generateRevision` | `:171` 的 `commit-revision` 调用**之后**，把其返回值接住 | 见 §4：改动是把 `return ipc.invoke…` 改为 `const receipt = await ipc.invoke…; await 写盘; return receipt` |
| I7 | `src/shared/generation-owner-contract.ts` · `GenerationOwnerChannels`（`:406-429` 那张表） | 追加一行 | `'generation:record-slop-scan': { args: [RecordSlopScanRequest]; return: RecordSlopScanReceipt }` |
| I8 | `electron/controllers/generation-controller.ts` · `register` 区（`generation:commit-draft` 在 `:278`） | 紧跟 `:281` 之后 | `register('generation:record-slop-scan', 1, (owner, request) => recordAiSlopScan(request))` |

> I7/I8 是**新开一条 IPC 通道**，这一点必须向负责人说明白：仓库里没有「写任意 JSONL 到磁盘」的既有通用通道（已逐个核过 `ipc-channels.ts` 与 `generation-owner-contract.ts`；`db:log-llm-call` 写的是 LLM 统计表，混用会污染 `db:get-llm-stats`）。所谓「不新开目录权限」落实为：**不新增任何权限声明**，只沿用主进程已有的写盘能力与 `llm-probe.ts` 的位置约定（全局数据根）。

### 1.3 不许动的文件

`src/shared/prose-register*`（若有）、`PROSE_REGISTER_BLOCK_ZH/EN` 文本、`src/shared/prose-shape.ts`、`src/services/builtin-prompt-templates.ts`、`src/shared/review-execution-contract.ts`、`src/shared/__tests__/review-execution-contract.test.ts`。理由见 §8。

---

## 2. 规则块（15 族全文，进材料块）

### 2.1 块名与位置

块标题固定为 `【AI 味硬规则】`（英文 `[AI-slop hard rules]`）。位置：**紧接【叙述语域】之后、【文风要求】之前**。不得放在【文风适用边界】之后（那句「文风仅用于选择表达方式…无需逐条强行兑现」会把整块降权吃掉，`generate-draft.command.ts:779-781`）。

### 2.2 中文全量（照抄，不许改字、不许合并族）

```
【AI 味硬规则】
以下十五条是写正文时的硬规则。每条先看规则句，再看替换方向；带反例的族，反例是本作里已经出现过的写法，出现即视为该条失败。

B1 器官轮岗：写情绪先写这个人此刻在做什么；器官反应最多留一处，且必须与动作同时发生。替换方向：用「手上动作 + 一句结果」代替面部特写。反例：「眸色一沉」「指节发白」。
B2 部位轮岗制：一章之内不轮流写眼底、指尖、脊背、喉咙、胃部；同一部位重复出现即换写法。替换方向：同一情绪只落一个部位，其余交给动作与对白。
B3 万能量词／占位：量词要落到具体物；说不清的东西就写清它是什么，写不清就不写。替换方向：「一丝凉意」→「后颈那股凉」。反例：「有种东西碎了」（12-06 订正：原「有什么东西碎掉了」对 B3-01 为 0 命中，见设计稿 `:145`）。
B4 比喻套式：比喻只用眼前看得见的东西比；成套比喻（无形的手、溺水浮木、绷紧的弦）不用。替换方向：拿本章出现过的物件做比。反例：「像溺水的人抓住浮木」。
B5「X 意」泛滥：情绪用动作和话交代，不用「笑意／怒意／寒意」这类名词标签。替换方向：「怒意涌上」→「他把碗往桌上一顿」。
B6 对比句式：一次对比说清一件事即可；「不是 A 而是 B」一章不重复用。替换方向：直接给结论，去掉前半句铺垫。
B7「却」字转折：转折靠事件本身，不靠「却」字提示。替换方向：两句并置，让读者自己读出反差。反例：「嘴上没说什么，眼底却…」。
B8 短句三连击：短句只在斩钉截铁处用；连续三句同长度短句要合并或改写。替换方向：三连短句 → 一句长句 + 一个短句收。
B9 动作流水账：动作按人的体感顺序写：先感到、再反应、后评价；不按说明书逐条交代。替换方向：「开门、进屋、关门、坐下」→「把自己扔到沙发上」。
B10 告知式心理：心理靠动作和对白显出来；不写「他感到／他不知道的是／后来他才明白」。替换方向：删掉解释句，补一个可观察的动作。反例：「连他自己都没察觉到」。
B11 章末升华：章末落在事上，不落在感悟、哲理或预告上。替换方向：用最后一个动作或一句对白收。
B12 景物同步：景物按自身逻辑走，不随人物情绪变化（情绪一变天就变，是最典型的假）。替换方向：景物提前出现或与情绪错位。
B13 对白标签：对白优先无标签；要标签就用动作代替「他冷冷地说」。替换方向：「他冷冷地说」→「他把杯子推远」。
B14 三段式排比：三项并列一章最多一处；能两项说清就不用三项。替换方向：三项 → 两项，或把第三项拆成下一句。反例：「三连形容词」（调研件原话，指「又…又…又…」式三连修饰）。
B15 半句套式／弱化副词：一句话说完整；不用「声音不大却带着…」「几乎就要」「不知为何」这类半截套式。替换方向：「声音不大却带着火气」→「他压着火气」。反例：「很轻，很淡，但确实存在」。
```

**B9 不给反例**：第 1 章真句「拎秤那只手…硌完了才松开」已作为示例写进【叙述语域】块（`generate-draft.command.ts:688`），此处重复会在同一轮里装载两遍同一句，属重复装载（该块已有测试断言只出现一次）。

**只有 7 族带反例**：B1、B3、B4、B7、B10、B14、B15。其余 7 族（B2、B5、B6、B8、B11、B12、B13）只写规则句 + 替换方向。取法理由（与设计稿省法 B 一致，我复核后认为不需要改）：带反例的 7 族正好覆盖扫描表里可正则化的全部族，且这 7 族占了 74 条里的 67 条（B1 34＋B3 6＋B4 8＋B7 2＋B14 3＋B15 14）；不带的 7 族正则判不了，规则句 + 方向已足够，多给反例只是挤上下文。B9 属「与 K2 重叠、只留规则句」。

### 2.3 英文块（体例 + 两族示范，其余 13 族按同一体例直译）

```
[AI-slop hard rules]
The fifteen rules below are hard rules for drafting prose. Each rule is followed by a replacement direction; where an example is given, that phrasing has already appeared in this book and marks that rule as failed.

B1 Organ carousel: when writing emotion, first write what the character is doing at that moment; keep at most one organ reaction and make it happen with the action. Direction: replace a facial close-up with "a hand action plus one result". Example: "his gaze darkened", "his knuckles went white".
B3 Vague quantifiers and placeholders: quantifiers must land on a concrete object; if a thing cannot be named, say what it is, and if that cannot be said, do not write it. Direction: "a thread of chill" -> "that chill on the back of his neck". Example: "something inside him shattered".
```

要求：一族一行，编号与中文一一对应，顺序不变，`Direction:` 与 `Example:` 结构不变。**不得省略任何一族**——英文项目走 `promptLanguageText(zh, en)`，缺英文等于该语言下整块消失。

### 2.4 token 预算（写进实施报告，用实际字符数核）

按设计稿：全量约 1.4k 汉字（省法 B 后）。实施完请贴两个实测数：`AI_SLOP_RULES_BLOCK_ZH.length`、`AI_SLOP_RULES_BLOCK_EN.length`。**上限：中文 ≤ 1,500 字符**；超了先删反例，不许删规则句。

---

## 3. 扫描表（74 条纯正则，照抄，一条不许漏、不许改 pattern）

### 3.1 数据结构与纯函数签名（`src/shared/ai-slop-scan.ts`）

```ts
export type AiSlopRisk = 'low' | 'mid' | 'high'

export interface AiSlopScanPattern {
  readonly id: string      // 'B1-12'
  readonly g: string       // 'B1'
  readonly p: string       // 正则源串，编译时用 new RegExp(p, 'gu')
  readonly risk: AiSlopRisk
}

export interface AiSlopHit {
  readonly patternId: string
  readonly group: string
  readonly risk: AiSlopRisk
  readonly matched: string
  readonly offset: number     // 命中起点，UTF-16 code unit，相对传入全文
  readonly paragraph: number  // 段落序号，1 基
  readonly sentence: string   // 命中所在整句
  readonly sentenceStart: number // 句首 offset，用于「同句同族只记一次」
}

/** 全量命中，不做分档过滤。纯函数，无 IO。 */
export function scanAiSlopHits(text: string): AiSlopHit[]

/** 分档过滤（§6）。纯函数，无 IO。返回要写入逐章日志的条目。 */
export function selectAiSlopLogEntries(hits: readonly AiSlopHit[]): {
  entries: AiSlopHit[]
  high: AiSlopHit[]
  suppressedMidGroups: string[]
}
```

**实现约束**：正则一律 `new RegExp(p, 'gu')` 在模块加载期编译一次（常量表冻结），扫描时 `for (const m of text.matchAll(re))`。`u` 标志必须带（pattern 里有中文与 `[^。！？]`）。**禁止**用 `g` 状态残留的 `re.test()` 循环。

段落切分：按 `/\n\s*\n/u`（空行）分段，段号 1 基；段落内切句：按 `[。！？…]+` 与换行切，句首 offset 取切分点。
**句边界口径（裁定 R9，2026-12-05 补入本卡）**：边界＝中文句末标点 `。！？…`（含其后紧跟的右引号／右括号）或换行；`，`、`；`、`：` 不算。`sentence` 取「上一个句边界之后 → 本句边界（含）」，首个命中从段首起算。**对白在右引号处独立成句，其后叙述归下一句；引导语不单独切出**：`他说：「走吧」然后起身，眼神一冷。` 切成 `他说：「走吧」` 与 `然后起身，眼神一冷。` 两句，这是正确口径（不留待确认）。该口径只影响 `sentence` 与去重键 `sentenceStart`，不改命中判定。

### 3.2 74 条表全文

```ts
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
```

**自检**：`AI_SLOP_SCAN_PATTERNS.length === 74`，各族条数 `B1=34 / B3=6 / B4=8 / B5=7 / B7=2 / B14=3 / B15=14`，id 无重复。写一条单测钉死这五个数（§7 T1）。

**不入表**：B2、B6、B8、B9、B10、B11、B12、B13（句法或篇章级，正则判不了）。**禁入**：「禁用双引号」类规则（小说双引号是对白引号）。

### 3.3 调用点（精确到行）

- **计算**：`generate-draft.command.ts:1807` 的 `if (!alreadySaved) {` 块内，`:1835` 的 `if (proseShape) {…}` 结束之后、`:1836` 的 `}` 之前：`const slopScan = scanAiSlopHits(cleanDraftText)`（**此处不写盘**）。
- **写盘**：`generate-draft.command.ts:1913` `draftPersisted = true` 之后（理由见 §5.4）。
- **不得**在流式片段、中间轮次、`alreadySaved === true` 的恢复续跑路径上跑（后者 `cleanDraftText` 来自 `:1401` 的旧回执，文本仍是落库版，但首期按设计稿不补扫；若将来要补，另开卡）。

---

## 4. 修稿链补扫（本轮必做，不推阶段二）

### 4.1 结论（先给答案）

**`composition.text` 与 `GenerateDraft` 的 `cleanDraftText` 等价**：两者都是「带 `expectedCompositionHash` 交给落库的那一份文本」。

证据链（`review-revision-command.ts`）：

| 行 | 事实 |
|---|---|
| `:162` | `composition = (await this.readMainVisibleComposition()) ?? undefined` —— 拿主进程合成的可见正文 |
| `:166` | `assertMateriallyCompleteRevision(frozen.source.content, composition.text, …)` —— **用的就是这一份**，不是另一份稿 |
| `:171-173` | `commit-revision` 传 `expectedCompositionHash: composition.textHash` —— 落库的就是这一份 |
| `:181-184` | 回执自检：`hashAuthorText(receipt.content) !== receipt.contentHash` 即抛 —— 落库文本由哈希钉死 |

因此：**不存在第二份稿**，`:166` 的完整性闸与 `:171` 的落库用的是同一个 `composition.text`。

### 4.2 确切插入点

**`review-revision-command.ts:171` 之后**（把 `return ipc.invoke…` 改成先接回执、再扫描、再 `return`）：

```ts
    const handle = params.context.mainGenerationRunHandle
    if (!handle) throw new Error('GENERATION_REVIEW_REVISION_HANDLE_REQUIRED')
    const receipt = await ipc.invokeWithProjectSession(requireWorkflowProjectSession(params.context), 'review-revision:commit-revision', {
      contextId: prepared.contextId, handle, expectedCompositionHash: composition.textHash,
    })
    // 新增：修稿链补扫（AI 味扫描，只记日志，不阻断）
    try {
      const hits = scanAiSlopHits(receipt.content)
      const selected = selectAiSlopLogEntries(hits)
      await this.recordSlopScan({ receipt, selected, source: this.operation === 'review-chapter' ? 'review' : 'revise', context: params.context })
    } catch { /* 扫描失败不影响修稿 */ }
    return receipt
```

**为什么不是插在 `:166` 之后**：那一刻 `receipt.id` 尚未产生，日志要的 `draftId` 只能先写空再补一次（两次写）；插在 `:171` 之后，`receipt.source.id`（底稿 id）、`receipt.source.version`、`receipt.index`（修订序号）、`receipt.id`（修订 id）全部已知，一次写清。

**字段映射（写死，别自创）**：`source='revise'`（`review-chapter` 操作时 `source='review'`）；`draftId = receipt.source.id`；`draftVersion = receipt.source.version`；新增可选字段 `revisionId = receipt.id`、`revisionIndex = receipt.index`。`receipt.kind` 为 `'review'` 时该操作产的是审稿报告、不是新稿 —— **此时仍扫**（报告正文里会引用原句），但 `source='review'` 且 `draftId` 仍取 `receipt.source.id`。

**扫描文本的等价性声明**：`receipt.content` 已经过 `:181` 的哈希自检等于落库内容，故 offset 与库内正文一致，满足「日志必须与落库同一份文本」。

---

## 5. 日志与写盘

### 5.1 通道（新开一条，理由已给）

| 项 | 定 |
|---|---|
| 通道名 | `generation:record-slop-scan` |
| 类型声明 | `src/shared/generation-owner-contract.ts` 的 `GenerationOwnerChannels`（表在 `:406-429`）追加一行 |
| 主进程注册 | `electron/controllers/generation-controller.ts`，紧跟 `:281`（`generation:commit-draft` 注册块之后） |
| 主进程实现 | `electron/services/ai-slop-scan-log.ts` 的 `recordAiSlopScan(request)` |
| 返回值 | `{ success: boolean; written: number; writtenHigh: number }` —— 写失败返回 `{success:false, written:0, writtenHigh:0}`，**不抛** |

### 5.2 请求体 / 回执类型

```ts
export interface AiSlopLogEntry {
  ts: string; runId: string; batchId: string | null
  chapter: number; draftId: number; draftVersion: number
  source: 'write' | 'continue' | 'condense' | 'review' | 'revise'
  group: string; patternId: string; patternIds: string[]
  matched: string; offset: number; paragraph: number; sentence: string
  risk: 'low' | 'mid' | 'high'
  modelId: string; platform: 'fanqie' | 'custom' | null
}
export interface RecordSlopScanRequest { entries: AiSlopLogEntry[]; high: AiSlopLogEntry[] }
export interface RecordSlopScanReceipt { success: boolean; written: number; writtenHigh: number }
```

### 5.3 路径（对设计稿的一处定点修正，必须照此实施）

```
<getGlobalDataRoot()>/ai-slop/scan-YYYYMMDD.jsonl     # 逐章日志：只写 low + mid
<getGlobalDataRoot()>/ai-slop/high-YYYYMM.jsonl       # high：按月分片，只给周报聚合
```

- 不写仓库内 `.runtime/`：打包后应用没有仓库目录，且 `llm-probe.ts:20-21` 的既有约定就是**全局数据根 + 一天一文件 + 每行一条 JSON**；全局数据根同样不入库、不上传，满足「语料只落本机、不外流」的原意。
- **为什么 high 单独一个文件**：设计要求「high 不进逐章日志、只进周报」，但周报只能从磁盘聚合；写进同一个文件再靠字段过滤，等于逐章日志里仍然有 high，违反原意。故拆成两个文件：逐章视图读 `scan-*`，周报读 `high-*` + `scan-*` 的计数。
- 目录由主进程 `mkdirSync(dir, { recursive: true })` 创建，失败一律吞掉（照 `llm-probe.ts:29-34` 与 `generation-error-diagnostics.ts:44-62` 的写法）。

### 5.4 `draftId` 回填：选「落库后写（计算前置、写盘后置）」

- **计算**在 `:1807` 块（文本已最终、与落库同一份，满足「不挂流式片段」的要求）；
- **写盘**在 `:1913` 之后（`createResult.id` / `nextVersion` 已得，**一次写清，不回填**）；
- 落库失败（`:1856`～`:1911` 抛错）时命中数据丢弃 —— 这是**有意为之**：未落库的稿不会被后续引用，记了也没有回查对象。
- 需要跨两段保存的数据：把 `slopScan` 声明在 `:1382` 附近（与 `cleanDraftText` 同一作用域，函数体级 `let slopScan: ReturnType<typeof scanAiSlopHits> | undefined`），不要声明在 `if` 块内。

### 5.5 写失败处理

写盘失败：`callbacks.log` 一行「AI 味扫描日志写入失败（本次命中未保存）」，**不阻断、不重试、不落 recovery 候选**。单测必须覆盖这条（§7 T8）。

### 5.6 字段取值口径

- `ts`：`new Date().toISOString()`（§3.2 示例里的 `+08:00` 只是示意，统一用 ISO/UTC，避免时区漂移）。
- `runId`：`context.runId`（渲染侧已有）；`batchId`：`this.batchId ?? null`。
- `modelId`：`architectureSource`/生成回执里已有的模型标识，**取不到写 `'unknown'`，不要去猜**。
- `platform`：`architectureSource.rhythmProfile` 为 `'fanqie'` 时写 `'fanqie'`，有自定义档位写 `'custom'`，空写 `null`（与 `measureProseShape` 的入参同一个源，`:1808`）。
- `offset` 与 `sentence`：**同一份 `cleanDraftText` / `receipt.content`**，单测要断言 `text.slice(offset, offset + matched.length) === matched`。

---

## 6. 分档规则

| 档 | 动作 | 分组键 | 判定位置 |
|---|---|---|---|
| `low` | 逐条写 `scan-*.jsonl` | 无 | `selectAiSlopLogEntries()` |
| `mid` | **同章同族 ≥3 次**才写；满足后把该族**全部** mid 命中写出 | `${chapterNumber}\|${group}` | `selectAiSlopLogEntries()`：先按 hit 统计族计数（借 `chapter` 入参或由调用方传入本章 hits），再二次遍历选出 |
| `high` | 不进 `scan-*.jsonl`，写 `high-YYYYMM.jsonl` | 无 | 同上，返回在 `high` 数组里 |

- **「同章同族 ≥3」的计数是本章的，不是全书的**：函数签名改为 `selectAiSlopLogEntries(hits, { chapterNumber })`，计数只在传入的 hits 内做（一次调用 = 一章）。
- **同一句同一族只记一次**：键 `sentenceStart + '|' + group`；命中时保留列表顺序里 `patternId` 最小的一条作为 `patternId`，其余 id 进 `patternIds` 数组。这样「一句话同时踩中 B1-05 与 B1-28」只出一行。
- **`high` 不参与 mid 的族计数**（不同档各算各的），避免 `下意识地` 这种日常词把 B15 的 mid 门槛顶破。
- 分档过滤发生在**扫描之后、写盘之前**；生成链路上不因任何档位抛错或改稿。

---

## 7. 测试清单（逐条写，缺一条视为未完成）

| # | 断言 | 文件 |
|---|---|---|
| T1 | `AI_SLOP_SCAN_PATTERNS.length === 74`；各族条数 34/6/8/7/2/3/14；id 唯一；每条都能 `new RegExp(p,'gu')` 编译不抛 | `ai-slop-scan.test.ts` |
| T2 | 每条 pattern 至少有一个正样本命中（把 §3.2 里每条 pattern 的特征词写成一组样本，逐条断言 `scanAiSlopHits` 里含该 `patternId`） | 同上 |
| T3 | 分档过滤：构造 low/mid/high 各若干，`entries` 只含 low＋达标的 mid；`high` 只含 high；`suppressedMidGroups` 给出未达标被压掉的族 | 同上 |
| T4 | mid 门槛：同章同族 2 次 → 不写；3 次 → 3 条全写；换个 `chapterNumber` 重新计数（不跨章累计） | 同上 |
| T5 | 同一句同一族只记一次：一句话里同时命中 B1-05、B1-28 → `entries.length===1`，`patternIds` 含两个 id | 同上 |
| T6 | offset 与 UTF-16 一致：对含 emoji 与 `𠀀`（代理对）的正文，逐条断言 `text.slice(h.offset, h.offset + h.matched.length) === h.matched` | 同上 |
| T7 | 插入位置与顺序：首稿 prompt 里 `【全局写作要求】→【叙述语域】→【AI 味硬规则】→【文风要求】→【文风适用边界】` 依序出现；`【AI 味硬规则】` 全轮出现 1 次；**且既有 K2 断言 `generate-draft.command.test.ts:3857` 的数组顺序仍然成立**（不得改那行） | `generate-draft.command.test.ts` 追加 |
| T8 | 日志写失败不阻断生成：mock `generation:record-slop-scan` 抛错 → `execute()` 仍返回正文、`draftPersisted` 仍为 true、`callbacks.log` 出现失败行 | 同上 |
| T9 | 扫描调用点正确：`generation:commit-draft` 未发生（落库被 mock 成抛错）时，`generation:record-slop-scan` **没有被调用** | 同上 |
| T10 | 续写/压缩材料块也带 `【AI 味硬规则】`，且位置在【叙述语域】与【文风要求】之间 | 同上 |
| T11 | 修稿链补扫被调用：`review-revision:commit-revision` 回执后调用一次 `generation:record-slop-scan`，`draftId === receipt.source.id`、`source === 'revise'` | `review-revision-command` 测试文件（沿用既有 mock 结构） |
| T12 | 修稿链扫描失败不影响返回：扫描通道抛错 → `generateRevision` 仍返回回执 | 同上 |
| T13 | 落盘：给定路径不存在时 `mkdirSync` 递归创建；写 2 条后文件恰 2 行、每行可 `JSON.parse`；`high` 落到 `high-YYYYMM.jsonl` | `ai-slop-scan-log.test.ts` |
| T14 | 落盘失败被吞：把写盘目录 mock 成只读／抛错 → `recordAiSlopScan` 返回 `{success:false}` 且**不抛** | 同上 |

**跑法**（禁止 `-t` 过滤，只认整文件汇总行）：

```bash
pnpm test src/shared/__tests__/ai-slop-scan.test.ts electron/services/__tests__/ai-slop-scan-log.test.ts src/services/workflows/commands/__tests__/generate-draft.command.test.ts
```

---

## 8. 禁区与不做（越界即打回）

1. **不改 `PROSE_REGISTER_BLOCK_ZH/EN` 文本**（K2 已上线，块内示例是主人裁定过的真句）。M1 方案：新开一块，不合并。
2. **不动材料块既有字节 parity 断言**、**不删任何既有断言**、**不改产品意图去迁就测试**（尤其 `review-execution-contract.test.ts:76` 的 `titles.length === 10` —— 本卡不碰执行合同，那条必须保持绿）。
3. **不进审稿 findings**：不碰 `review-chapter` 的 items 合同、不碰 `mergeConsistencyFindingsIntoReview`、不碰 `src/shared/review-*.ts`。
4. **不阻断、不抛错、不改稿**：扫描只产日志与汇总读数。
5. **不新增指标**：不加「AI 味分数」「密度」「每千字配额」；本卡只有命中计数。
6. **不做全库回扫历史章节**，不改历史草稿。
7. **不自动晋升/自动删词**：扫描表到规则表的迁移只由人拍板。
8. **不写文件到仓库目录**（语料外流红线）：只写 `getGlobalDataRoot()` 下。
9. **不新增依赖**（不引正则库、不引 jsonl 库）。
10. **不动 `measureProseShape` 的阈值**，P17-2 的只 log 语义不变（本卡的扫描与它并列，不是替代）。

---

## 9. 实施方自检（交报告时贴原文，缺一行即退回）

```bash
pnpm check:fast                                   # typecheck + 文档检查，必须 exit 0
pnpm test src/shared/__tests__/ai-slop-scan.test.ts electron/services/__tests__/ai-slop-scan-log.test.ts \
         src/services/workflows/commands/__tests__/generate-draft.command.test.ts
                                                  # 贴整文件汇总行：Tests N passed (N)
git status --porcelain                            # 只应出现本卡列出的文件
git diff --stat
```

报告须含：① 7 个改动点各自的 `文件:行`；② 两个规则块的实际字符数（中文 ≤1,500）；③ 74 条表长度断言输出；④ 上述三条命令原文与末行 `EXIT=`；⑤ 一处实机或单测 trace 片段，证明 `【AI 味硬规则】` 的位置在【叙述语域】之后、【文风要求】之前。

---

## 10. 卡点（已定不了的写在这里，不许在正文里含糊）

- **K1（需产品经理确认一次，不阻塞施工）**：日志根目录由设计稿的 `.runtime/ai-slop/` 改为 `getGlobalDataRoot()/ai-slop/`（理由见 §5.3：打包后无仓库目录；`llm-probe.ts` 先例在全局数据根）。若产品经理坚持 `.runtime`，只改 §5.3 一个常量与两处单测路径，其余不动。**施工按本文的全局数据根执行。**
- **K2**：`high` 单独文件 `high-YYYYMM.jsonl` 是本文新增的（设计稿只说「只进周报」，没说落哪）。周报脚本尚未存在，本卡只负责写，不负责读。
- **K3**：B14 的反例在调研件里只有类型标签「三连形容词」，没有真句。本文用「又…又…又…式三连修饰」改写为可读说明，未编造例句。若要真句，需从第 1 章或后续章节取，另开小卡。
- **K4**：`review-chapter` 操作（产审稿报告而非新稿）也走修稿链扫描，`source='review'`。设计稿只说「修稿链」，未区分报告与修订；我按「两者都扫、用字段区分」定，理由：审稿报告同样会引用正文原句，AIslop 命中同样是信号。

---

## 附：本卡与设计稿的差异汇总（便于负责人一次核完）

| 项 | 设计稿 | 本卡 | 理由 |
|---|---|---|---|
| 日志根 | `.runtime/ai-slop/` | `getGlobalDataRoot()/ai-slop/` | 打包后无 `.runtime`；llm-probe 先例 |
| high 落盘 | 「不进逐章日志、只进周报」（未说落哪） | 单独 `high-YYYYMM.jsonl` | 周报必须能从磁盘聚合 |
| 写盘时机 | 「先写回填 / 落库后补扫」二选一，待 developer | 计算前置（`:1807`）＋ 写盘后置（`:1913`） | 一次写清 draftId，不写空值 |
| 修稿链 | 首期不扫 | **本轮必扫**（`review-revision-command.ts:171` 之后） | 主人明令 |
| 通道 | 待 developer 定 | 新开 `generation:record-slop-scan` | 无既有通用 JSONL 写通道（已逐个核过） |
