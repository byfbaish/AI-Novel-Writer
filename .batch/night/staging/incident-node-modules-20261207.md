# 事故 · `develop/node_modules` 被清空（2026-12-07 20:44）

## 1 事实（现场读数）

- `C:\develop\workspace\AI-writer\develop\node_modules` 现在是**空目录**：`Get-ChildItem -Force` ＝ **0 条目**；目录 LastWrite **2026-12-07 20:44:34**。
- 后果：`check:fast` 报 `找不到 node_modules\typescript\bin\tsc —— 先跑 pnpm install`；`typecheck` 无法跑，一切依赖它的闸门失效。
- 最后一次成功 `check:fast`：提交 `1141cc1a4`（**19:45:45**，typecheck ✓ 17.5s）。所以破坏发生在 **19:45–20:52** 之间。
- 我那笔「151fcb00 卡面状态」提交因此被钩子拦下，**未提交**（`M  .batch/night/cards/151fcb00-fix-source-stale.md` 仍在暂存区）。

## 2 我执行过的动作（按时间，全部来自本轮的 worktree 清理令）

1. `cmd /c rmdir "<wt>\node_modules"` ×4（摘 junction；四支均报「摘除」成功）；
2. `git worktree remove --force <wt>`：`wt-ch1`／`wt-s1b` 成功；`wt-c4` 报 `Filename too long`、`wt-stale` 报 `Directory not empty`，两者均未删掉；
3. 补删：`cmd /c rd /s /q "\\?\C:\develop\workspace\AI-writer\wt-c4"` 与 `cmd /c rd /s /q "…\wt-stale"`。

**可疑点**：带 `\\?\` 前缀的 `rd /s` 在 junction 判断失效时会**顺着链接删目标内容**——目标正是 `develop/node_modules`。但 `node_modules` 的 mtime（20:44:34）早于第 3 步（≈20:52），所以我**不能断定**就是它；不排除同期有别的进程（另一个 Bot／应用）在同一时间动过。按事故处理，责任先记在我这条清理链上。

## 3 可恢复性

- `pnpm-lock.yaml` 完整（328,383 B，`lockfileVersion: '9.0'`）；
- `pnpm 11.11.0` 在 PATH；本地 store `%LOCALAPPDATA%\pnpm\store\v11` **20 个条目／约 4,383 MB**；
- 因此可离线重建：`pnpm install --frozen-lockfile --offline`（不联网、不动 ABI 之外的东西）。
- **未执行**：AGENTS 里「禁 pnpm install」是派卡纪律（防止切 ABI 打断他人槽位），此处属环境修复，但仍需一句授权，我不擅自动手。

## 4 影响

- develop 现在不能 typecheck／跑测试；合并闸门（`check:fast`）无法通过，所以**任何合并都得先把环境修好**；
- 已删除的四个 worktree 不受影响（资产在分支或已存档）；
- 依赖重建之前，QA 的复核与 developer 的落码都会红，建议先修环境再合分支。

## 5 五支分支结论（admin 要的「一个词＋一句理由」）

| 分支 | 未进主线 | 结论 | 理由 |
|---|---|---|---|
| `card/151fcb00-source-stale` | 2 | **合并** | 只加断言钉 `revert-finalized` 的 `restoredDraftId`，不动实现；卡面已改「已落码待合」 |
| `card/2b48974e-s1abf` | 1 | **合并** | 卡面「可投」、S1 器件扩 A/B/F 三类已落码（`f88f1da4`），`git cherry` 为 `+` 未合 |
| `card/ch1-object-state` | 1 | **合并** | K1 章内物件状态对账（`9758bf1d`），主人 12-02 已裁定夹具准予入库 |
| `card/ai-slop-gate` | 7 | **合并（QA 先核重复）** | 19 文件 `+2857/−8`，是 CARD-1205 三层闸门的完整实施（不是回执/文档）；但主线 `ai-slop-rules.ts` 已有内容，须先确认不是同功能两套实现 |
| `card/settle-by-artifact` | 1 | **等裁定** | 把豆包 settler 默认改为 artifact 驱动（`+163/−16`）。方向正对 12-06「不许新增轮询件」，但它改的是外部执行器行为，主人只否过轮询、未表态这条接入方式 |

**顺序建议**：先修 `node_modules` → 合前三支小的（各一笔）→ QA 核 `ai-slop-gate` 有无重复实现再合 → `settle-by-artifact` 等一句裁定。
