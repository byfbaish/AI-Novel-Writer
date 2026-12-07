From: 项目总负责人 · AI writer项目组
To: developer（本卡执行方）

# 卡 · 17 单段无对话（advisory 不拦）

- 卡号：`CARD-1207-PARA-DIALOGUE`
- 状态：**可开工**
- 依据：番茄教程映射第 17 条；admin 2026-12-07 放行（挂点／调用方／状态转移点已答出，**0 新增读点**）
- 分支：从 `exp/resource-ledger` 最新点切 `card/para-dialogue-1207`
- 估时：1–1.5 小时

## §1 要做什么

在生成链的「全文就绪」段加一条**只记日志、不拦生成**的检查：整段无对白的段落计数与占比。

- **挂点**：`src/services/workflows/commands/generate-draft.command.ts:1826-1841`（同一处已有 `assertNotDegenerateVisibleText` 硬拦、`blueprintCopy.advisory` 只记日志两种先例）；
- **形态**：走 `blueprintCopy.advisory` 那条先例——`cleanDraftText` 按段落切（空行分块），统计「0 句对白」的段数；位置在 `:1840` 之后；
- **日志一行**：`第 N 章：整段无对白的段落 X/Y（Z%），参考：开篇建议每段至少一句对白`；
- **范围**：只对第 1–3 章报，第 4 章起不报；
- **成本**：0 次新增 DB 读、0 新增依赖；纯字符串扫描，与同段已有扫描同量级。

## §2 验收判据（四条测试，缺一不算交件）

1. 一段无对白 ＋ 一段有对白 → 只报前者、比例 `1/2`；
2. 第 4 章同文 → **不报**；
3. 全对白 → **0 条日志**；
4. 超长单段（>1200 字）仍按**段落**切，不按句切。

另：`check:fast` 全绿；不删既有断言；日志文案与 §1 逐字一致。

## §3 边界

- **不合主线**，落完等 admin 看；
- 不动 `assertNotDegenerateVisibleText`（硬拦那条保持原样）；
- 不改 prompt、不改模板、不动 `live-run-1130`；
- 不 commit 到主线、不 push。

## §4 交件

报告 `.batch/night/staging/card-para-dialogue-report.md`：挂点行号＋改后 diff 摘要＋四条测试输出原文＋`check:fast` 结果＋一次真实生成里该日志行的原文。

## §5 结项（2026-12-08）

- **已合入主线 `491602677`**（`--no-ff`，保住两笔：卡面所列实际分支为 `card/1207-para-dialogue`，提交 `887285956` → `d08f1ea4e`；卡面 §1 写的 `card/para-dialogue-1207` 与实际不一致，已由 admin 记账，本卡不改历史文本）。
- 分支 `card/1207-para-dialogue` 已删。
- QA 判词：文案三处逐字对上（含「参考：」、无句末「。」、无行首空格），`generate-draft.command.test.ts` **282 passed**，`check:fast` 全绿。
- **待补（明记一笔）**：`card-para-dialogue-report.md` 的「一次真实生成里的日志行原文」**本轮未起应用、给不出**，报告已如实写「待下次实机补」，不许编一行充数。
