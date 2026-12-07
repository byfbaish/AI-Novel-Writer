From: 项目总负责人 · AI writer项目组
To: developer（本卡执行方）

# 卡 · 2+18 开篇出场人物数（第 1 章版本，0 新增读点）

- 卡号：`CARD-1207-OPENING-CAST`
- 状态：**可开工**（只做第 1 章版本；跨章那半后置）
- 依据：番茄教程映射第 2＋18 条合并；admin 2026-12-07 放行「第 1 章先做，不动数据通路」
- 分支：从 `exp/resource-ledger` 最新点切 `card/opening-cast-1207`
- 估时：1.5–2 小时

## §1 要做什么

第 1 章生成时，用**已在内存的**角色名单＋本章正文，统计「开篇同场出场人物数」，超阈值时记一条 advisory 日志（**不拦生成**）。

- **数据来源**：`generate-draft.command.ts:1004` 已在读角色卡（`readCharacterProfiles(…, this.chapterInfo.characters)`，`:1008` 就是蓝图点名角色），返回值里带 `missingNames`；本卡**只用这份已加载结果 ＋ 本章正文**，**0 次新增 DB 读**；
- **形态**：与 17 同一挂点（`assertNotDegenerateVisibleText` 之后、`blueprintCopy.advisory` 同段），advisory 不拦；
- **范围**：**只对第 1 章**生效；第 2–3 章与跨章「前章出场集合」**本卡不做**（后置单独一笔，等第 1 章误报率出来再谈）；
- **阈值**：**不许自造**。先按「同场出场 >3 人」出 advisory，但卡面必须写明「阈值待第 1 章真实样本校准后由 admin 定」，落码时把阈值做成一处常量，便于改。

## §2 验收判据

1. 第 1 章正文里同场出场 4 人 → advisory 触发 1 条，日志含人数与角色名；
2. 同文第 2 章 → **不触发**；
3. 同场 2–3 人 → 不触发；
4. `missingNames` 非空时（名册缺人）→ 走已有告警，不与本条叠加成两条；
5. `check:fast` 全绿；不删既有断言；0 新增 DB 读（给 `git diff --stat` 与调用点行号证明）。

## §3 边界

- 不合主线，落完等 admin 看；
- 不动 `assertNotDegenerateVisibleText`；
- 不改 prompt、不改模板、不动 `live-run-1130`；
- 跨章读点、第 2–3 章支持：**明确写进报告「本卡不做」**。

## §4 交件

报告 `.batch/night/staging/card-opening-cast-report.md`：挂点行号＋diff 摘要＋五条测试输出＋`check:fast` 结果＋一次真实第 1 章生成里的日志行原文＋「阈值当前实现值」一行。
