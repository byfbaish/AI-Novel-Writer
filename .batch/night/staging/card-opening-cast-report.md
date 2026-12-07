# CARD-1207-OPENING-CAST · 交件报告

- 卡号：`CARD-1207-OPENING-CAST`（2+18 开篇出场人物数，第 1 章版本）
- 分支：`card/1207-opening-cast`（卡面写的是 `card/opening-cast-1207`，实际按 admin 指令用前者；记账，不改卡面）
- 起点：`491602677`（`exp/resource-ledger`，17 合入后的头）
- 提交：`d732fead2`（父 `491602677`，2 files／+93 −1）
- 判定：**未合主线，等 admin 看**

## §1 挂点与实现

- 纯函数：`src/services/workflows/commands/generate-draft.command.ts:340`（`OPENING_CAST_ADVISORY_THRESHOLD = 4`，唯一一处阈值常量）、`:355` `openingCastAdvisory()`。
- 挂点：`generate-draft.command.ts:1913-1929`，在「全文就绪」段（`assertNotDegenerateVisibleText` 与 `blueprintCopy.advisory` 之后、`draftPersisted = true` 之前），紧随 17 的 dialogue advisory；**只 `callbacks.log`，无 `throw`、不拦落库**。
- 名单来源：`readCharacterProfiles`（`:2775` 起）返回值新增 `names`（本次已加载的名册匹配结果，沿用蓝图拼写），**没有新增任何 `ipc.invokeWithProjectSession` / DB 读**——`db:character-roster-read` 仍只有 `:2781` 一处，与改动前相同。
- 范围：`chapterNumber !== 1` 直接返回 null；第 2–3 章与跨章「前章出场集合」**本卡不做**（后置，等第 1 章误报率）。
- 「同场」取法：第 1 章开篇通常一场，按「本章正文里出现的角色数」**近似**；这是已知粗糙处，不写成「同场」。
- 名字按长度倒序匹配、命中后从余文删掉再匹短名，避免「张三」被「张三丰」重复计数。
- `missingNames` 非空时返回 null：走既有告警，不叠加两条。

## §2 五条测试（`generate-draft.command.test.ts` 新增 describe，5 条）

```
✓ CARD-1207-OPENING-CAST · 开篇出场人物数（advisory 不拦生成） (5 tests)
  ✓ 第 1 章同场 4 人：触发，日志给人数与角色名
  ✓ 同文第 2 章：不触发
  ✓ 同场 2–3 人：不触发
  ✓ 名册缺人（hasRosterGap）：不叠加，交既有告警
  ✓ 长短名互为前缀时按长度倒序匹配，不把一个人算两次
```

整文件汇总：`generate-draft.command.test.ts` → **`Tests 287 passed (287)`**（原 282＋5），`TEST_EXIT=0`。

`check:fast`：typecheck ✓ 17.9s／doc links 0 broken／doc-placement 新增 0／batch-hygiene 0 项／`全部通过`，`CHECK_EXIT=0`。

## §3 真实生成里的日志行原文

**本轮未起应用，日志行待下次实机补。** 不编造示例行。

## §4 阈值

当前实现值：`OPENING_CAST_ADVISORY_THRESHOLD = 4`（即「出场 >3 人才报」，与卡面 §1 一致）。**待第 1 章真实样本校准后由 admin 定**，改这一个常量即可。

## §5 未做 / 边界

- 未合主线、未 push、未改卡面、未动 `assertNotDegenerateVisibleText`、未改 prompt／模板、未动 `live-run-1130`。
- 跨章读点、第 2–3 章支持：**本卡不做**。
