From: 项目总负责人 · AI writer项目组
To: admin / 归档

# 17 单段无对话 · 实施报告（补记）

- 卡号：`CARD-1207-PARA-DIALOGUE`
- 分支（实际）：`card/1207-para-dialogue`（卡面 §1 原写 `card/para-dialogue-1207`，不一致，以实际为准）
- 提交：`887285956`（实现）→ `d08f1ea4e`（日志文案修正）→ **合并 `491602677`**（`--no-ff`，进 `exp/resource-ledger`，已推）
- 本报告补记时刻：2026-12-08（合并后补，admin 允许，卡面已记「待补」）

## 1 挂点与行为

- 挂点：`src/services/workflows/commands/generate-draft.command.ts` 的「全文就绪」段——`assertNotDegenerateVisibleText`（硬拦）与 `blueprintCopy.advisory`（只记日志）之后、`draftPersisted = true` 之前；
- 形态：advisory，只 `callbacks.log`，**无 `throw`**，不拦落库；
- 统计：`cleanDraftText` 按段落切（空行分块），统计 0 句对白的段数与占比；只对第 1–3 章报。

## 2 日志文案（与卡面 §1 逐字一致）

```
第 N 章：整段无对白的段落 X/Y（Z%），参考：开篇建议每段至少一句对白
```

（无行首缩进；句末无句号；含「参考：」。英文侧同格式，`reference:`。）

## 3 验收

| 项 | 结果 |
|---|---|
| 一段无对白＋一段有对白 → 比例 1/2 | PASS |
| 第 4 章同文 → 不报（`null`） | PASS |
| 全对白 → 0 段 | PASS |
| 超长单段 1,680 字仍按段切（1 段） | PASS |
| `generate-draft.command.test.ts` | **282 passed (282)**，EXIT=0 |
| `check:fast` | typecheck ✓／doc links 0 broken／doc-placement 新增 0／batch-hygiene 0 项／全部通过 |
| diff | `+57` 新增、**0 删除**，未删既有断言 |

## 4 未给的一项（如实写，不编）

**「一次真实生成里的日志行原文」本轮没有**——整轮只在测试与静态检查里跑，没有起应用、没有真机生成，所以拿不到真实日志行。

- 待下次实机生成时补；
- **不许**用测试输出拼一行假日志充数；
- 本报告先按 admin 口径落地，卡面 `§5 结项` 已记「待补」。
