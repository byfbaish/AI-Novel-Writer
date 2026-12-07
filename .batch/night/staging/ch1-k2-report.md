# CH1-K2 · 语域声明 ＋ 成对示例 · 实施报告（第 2 轮 · 补正 01）

- 卡号：`CH1-K2`｜补正标识：**round-2 / 补正 01（首稿路径补接）**
- 槽位：`C:\develop\workspace\AI-writer\wt-ch2`｜分支 `card/ch1-k2-register`｜基线 `c2f555668`（本轮仍无提交）
- 实施方：豆包（外部执行方）｜2026-12-03
- 红线：**已确认红线 1-4**（只跑单文件单测、无 git 写操作、只改白名单路径、没读到的不下全局结论）
- 状态：**未 commit、未 push**

## 0. 开工回执（四行）

1. **读了哪几份**：`AGENTS.md`（charter-version 2026-11-07）｜`ch1-fix-implementation-cards-20261202.md` §1.3／§3／§5｜`ch1-k1k2k3-ruling-20261202.md`｜本卡任务书＋本轮补正 01；代码侧读了 `generate-draft.command.ts` 的材料块、首稿装配段（`composeInitialPrompt`）、续写/压缩两处调用点，以及三种内置模板块头（`first_chapter_draft`／`next_chapter_draft` 的 zh 与 en 版）。
2. **版本日期**：AGENTS.md `2026-11-07`；两份报告与本卡均 `2026-12-02`；补正 01 为 `2026-12-03` 本轮。
3. **据此三条口径**：① 只改默认值、正面声明、不做禁令清单；② 位置＝【全局写作要求】之后、【文风要求】之前（K2＝P-a，不走执行合同）；③ 执行合同／`review-execution-contract*`／`toBe(10)`／schema／实机库一律不碰。
4. **当前模式与模型**：执行模式＝**完全访问**；**模型与版本不披露**（硬约束，不给模型名/版本号，也不用「快速」代称）。

## 1. 本轮改了什么

| 文件 | 改动 | 行数 |
|---|---|---|
| `generate-draft.command.ts` | ① 新增 `injectProseRegisterIntoInitialPrompt()`：在**模板渲染结果**上按同一语序插入同一份块；② `composeInitialPrompt` 的 `promptBuilder.build()` 改成 `injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build())`；③ 上一轮的两个常量与材料块插入保持原样（**文案一字未改**） | +60 / −4 |
| `__tests__/generate-draft.command.test.ts` | 在 `CH1-K2` 分组新增 3 条用例：首稿＋续写同轮、压缩轮、英文首稿；既有断言仍未动 | +142 / −0 |

首稿侧为什么必须换一种接法：首稿 prompt ＝ `chapterMaterials.textWithoutPredecessor` ＋ `promptBuilder.build()`（模板正文）＋ 对账块 ＋ 上一章末尾 ＋ 篇幅合同 ＋ 任务锚点，**不含** `draftAuthorMaterialBlock`；文风段在模板正文里，且块头写作 `【文风要求（如有）】`（英文 `[Writing style]`）。所以按「同语序」在渲染结果上插，锚点顺序＝`【文风要求（如有）】` → `【文风要求】` → `【文风适用边界】`（英：`[Writing style]` → `[Writing-style applicability]`），取最先出现者；模板被作者改写、三个块头都没有时退化为接在模板段末尾（块不丢、只降序）。模板哪天自己带上 `【叙述语域】`，函数直接原样返回，不会重复装载。

## 2. 首稿 prompt 的实际片段（拼接出来的文本，不是代码）

取证方式：临时挂一条 dump 用例，跑一次同一份入口测试截取首稿 user 消息，**取证后已删除**（最终测试文件不含该用例，见 §5 说明）。夹具：`wordsTarget 500`、`chapterNumber 1`、`globalGuidance=「（作者全局写作要求示例）」`、`writingStyle=「（作者文风要求示例）」`。

```
<<<FRAGMENT_START>>>
【全局写作要求】
（作者全局写作要求示例）

【网文"黄金第一章"创作法则】
1. 开场即高能（黄金三秒）：绝不要用长篇大论介绍世界观。起笔第一句必须直接切入一个动作、一次高压审问、一场追杀或一个极具落差感的嘲讽现场。
2. 仅当【本章信息】明确要求时才展现主角的金手指；不得为满足通用套路擅自新增事件。
3. 视角内推进：通过动作、感官、内心活动和符合当前视角的对话推动剧情；不得仅为展示信息而让角色公开说出只由其私下感知、尚未转述的内容。
4. 落实全局写作要求，避开其中列出的写作问题。

【叙述语域】
本作叙述层以当代口语为基准：写眼前正在发生的事，用听一遍就懂的说法，把事讲清即算达标，讲好故事优先于句式与词汇。旧式书面腔与旧译腔的句式不作参照。下列示例是参照，不是模板，同一句意思左右两写：
- 旧式「他心下暗道，此事恐有蹊跷。」→ 本作「他心里琢磨，这事有点不对。」
- 旧式「那汉子将碗重重顿于案上，怒目而视。」→ 本作「那人把碗往桌上一墩，瞪着他。」
- 旧式「夜风拂过，送来阵阵凉意，他不禁打了个寒噤。」→ 本作「夜风一吹，他冷得缩了缩脖子。」
- 旧式「她眸中含着一层薄薄的水光，欲言又止。」→ 本作「她眼睛湿了，张了张嘴，没出声。」

【文风要求（如有）】
<<<FRAGMENT_END>>>
```

读法：块所在位置在【全局写作要求】之后（中间隔着【网文"黄金第一章"创作法则】这一段，是模板原有顺序，本轮不动它），在【文风要求（如有）】之前——与材料块里的「全局要求 → 语域 → 文风」同语序。块正文与材料块那份**逐字相同**，不是另写一份。

## 3. 三条路径的断言（整文件汇总，未用 `-t`）

新增 3 条用例（都在 `CH1-K2` 分组内，文件名：`generate-draft.command.test.ts`）：

1. `首稿请求也吃到同一块【叙述语域】，落在【全局写作要求】之后、【文风要求（如有）】之前`
   - 首稿 user 侧 `【叙述语域】` 恰好 1 份、system 侧 0 份；
   - `index(【全局写作要求】) < index(【叙述语域】) < index(【文风要求（如有）】)`；
   - 两个哨兵夹住新块（作者全局要求在前、作者文风在后）；
   - 同一轮的续写请求也带 1 份，且首稿那段块正文（`trimEnd`）逐字出现在续写请求里 —— 证明两条路径共用同一常量。
2. `压缩请求同样带【叙述语域】，仍在【全局写作要求】之后、【文风要求】之前`
   - 超长稿（2700→2000）触发一次压缩；压缩请求 `【叙述语域】` 1 份，顺序 `【本章蓝图】 → 【全局写作要求】 → 【叙述语域】 → 【文风要求】`。
3. `英文首稿用 [Narrative register]，位置在 [Project-wide writing guidance] 之后、[Writing style] 之前`
   - 英文首稿 1 份、顺序正确、不含中文块头；英文续写同轮也 1 份。

整文件汇总：

```
node node_modules/vitest/vitest.mjs run src/services/workflows/commands/__tests__/generate-draft.command.test.ts
 ✓ src/services/workflows/commands/__tests__/generate-draft.command.test.ts (261 tests) 1484ms
 Test Files  1 passed (1)
      Tests  261 passed (261)
   Duration  3.44s
```

（上一轮 258 条 ＋ 本轮 3 条 ＝ 261，既有 258 条一条没红。）

路径覆盖对账：首稿＝用例 1／3 的第 0 个请求；续写＝用例 1 的第 1 个请求；压缩＝用例 2 的第 1 个请求。

相邻测试（逐个单文件跑，均未受本改动影响）：`review-execution-contract.test.ts` 7/7、`prompt-local-qwen-contract.test.ts` 22/22、`draft-short-outline.test.ts` 27/27。

## 4. `tsc` 与 `check-fast`

```
node node_modules/typescript/bin/tsc --noEmit
TSC_EXIT=0
```
```
node scripts/check-fast.mjs
[check:fast] typecheck ✓ 22.7s
doc links: checked 1487, broken 0
[check:fast] doc-links ✓ 0.2s
doc placement: 扫描 448 份 md，当前违规 0 条，基线内 0 条，新增 0 条
[check:fast] doc-placement ✓ 0.2s
0 项不合规
[check:fast] batch-hygiene ✓ 0.4s
[check:fast] 全部通过。
FAST_EXIT=0
```

## 5. 上一轮判据 1–6 复跑（数字已按本轮更新）

| 判据 | 结论 | 证据 |
|---|---|---|
| 1 材料块顺序正确、中英同步 | 通过 | 材料块：`【全局写作要求】 → 【叙述语域】 → 【文风要求】`（`generate-draft.command.ts` 内 `PROSE_REGISTER_BLOCK_ZH/EN` 各插一处）；首稿：见 §2 实际片段 |
| 2 声明正面口径、无禁令清单；示例 ≥3 组、各 ≤40 字、自造 | 通过 | 声明 96 字；4 组示例，逐句字数 13/13、17/14、21/14、18/15，全部自造、无外部原文/作者名/流派名 |
| 3 执行合同与 `review-execution-contract` 零改动 | 通过 | `git diff --stat` 只有两个白名单文件；`review-execution-contract.test.ts` 7/7 仍绿（`toBe(10)` 未动） |
| 4 既有入口测试全绿 ＋ 新块位置断言 | 通过 | `Tests 261 passed (261)`，未用 `-t` |
| 5 `tsc --noEmit` EXIT=0、`check-fast` 全过 | 通过 | §4 |
| 6 porcelain ⊆ 白名单、未 commit／未 push | 通过 | 代码改面仅两文件；另两行 `??` 是任务书指定交付物（本报告与 numstat）；`HEAD` 仍 `c2f555668` |

## 6. 语域对照（同一句意思的两种写法）

| # | 改前（旧式书面腔／旧译腔） | 改后（本作应有） | 差别 |
|---|---|---|---|
| 1 | 他心下暗道，此事恐有蹊跷。 | 他心里琢磨，这事有点不对。 | 「心下暗道」是要读者自己翻译的旧式转述套语；改后直接给口语动作，「恐有蹊跷」的定性也降成没想透的直觉 |
| 2 | 那汉子将碗重重顿于案上，怒目而视。 | 那人把碗往桌上一墩，瞪着他。 | 文言骨架的四字一顿换成「把」字句＋一个动词「墩」，火气长在动作里，不必另加「怒目」 |
| 3 | 夜风拂过，送来阵阵凉意，他不禁打了个寒噤。 | 夜风一吹，他冷得缩了缩脖子。 | 「景—景—反应」三段并列、因果讲满，改成先风后人，人的反应是身体动作，冷由读者推 |
| 4 | 她眸中含着一层薄薄的水光，欲言又止。 | 她眼睛湿了，张了张嘴，没出声。 | 隔着距离的描写＋成语一笔交掉，改成三个可见动作：湿、张嘴、没出声 |

代码里当示例用的就是这四条——**主人读到的对照与模型看到的对照是同一份**。

## 7. 偏离说明

1. **没建 `src/shared/prose-register.ts`，常量内联**（实施卡 §3.2 第 3 条要求建新文件）。本卡 §2 白名单只列两个文件、判据 6 卡改面，两条冲突时按白名单取严。**负责人已认这个取严做法、不要求建新文件**——此句按要求保留在此。
2. **首稿路径的插入方式是「在渲染结果上按块头锚点插入」**，不是新增一段模板变量。原因：模板正文在 `builtin-prompt-templates.ts`／`prompt-language.ts`，不在白名单内。副作用：若作者用覆盖版模板把三个文风块头全删了，本块会退到模板段末尾（仍在请求里，语序降级），这是有意选择的失败方向——**不确定**是否符合卡面对「等价位置」的严格解释，请裁。
3. **首稿里块与【全局写作要求】之间隔着【网文"黄金第一章"创作法则】。** 这是模板原有顺序（`first_chapter_draft` 正文），本轮不动；块相对「文风要求」的位置是等价的，但相对「全局写作要求」不是紧邻。若要求紧邻，需要在模板里加变量或改模板顺序，溢出白名单。
4. **示例取 4 组**（要求 ≥3）：多一组覆盖「成语一笔交掉」这一型，与批语主诉同型。

## 8. 未做项

- 未跑真模型生成稿（本卡 §6 排除）；效果仍由主人读一章判。
- 未做卡 3（体感顺序），一轮只做一张。
- 未动 `builtin-prompt-templates.ts`／`prompt-language.ts`、未动执行合同、未动 schema／迁移、未碰 `live-run-1130`。
- 未 commit、未 push、未 stash，未 `pnpm install`／`rebuild`／`dev`，未起 Electron，未跑全量测试。
- 取证用的 dump 用例已删除，最终提交面不含它（`git diff` 里只有 3 条正式用例）。

## 9. 留档

- diff 统计：`.batch\night\staging\ch1-k2-numstat.txt`
- 信号：`C:\dsh-relay\signals\doubao\ch1-k2.done`（round-2 内容）

<!-- DONE -->
