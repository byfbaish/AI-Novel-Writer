From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: 豆包 · AI writer项目组 · 群分身

# 卡 · AI 味扫描：每章一行摘要（0 命中也要写）

- 卡号：`SLOP-SUMMARY`
- 估时：1.5–2 小时
- 依据：主人 2026-12-06 裁定（见 `.batch/night/staging/task-ch1-gate-run-1206.md` 实跑暴露的缺口）

## §0 必读

1. `AGENTS.md`
2. `.batch/night/staging/ch1-1206-run.md` §扫描日志（本轮为何「日志为空」的原因）
3. 本件

开工前回四行：读了哪几份／版本日期／据此三条口径／模式与模型（须 DeepSeek-V4.1-Flash）。

## §0.0 工作区

- 槽位：`C:\develop\workspace\AI-writer\wt-slop`（已建，node_modules 为 junction）
- 分支：`card/slop-summary-line`；起点：`b9711682f`
- 开局核：`git status --porcelain` 空、`git rev-parse --short HEAD` ＝ `b9711682f`
- 测试：`node scripts/run-tests-electron.mjs <paths>`；禁 `pnpm install`／rebuild／dev／全量

## §1 问题

现行实现在 `src/services/workflows/commands/generate-draft.command.ts:1957`：

```ts
if (slopScan && slopScan.length > 0) { … ipc.invokeWithProjectSession(… 'generation:record-slop-scan' …) }
```

**0 命中时不发 IPC**，于是磁盘上没有「这一章跑过闸门」的任何痕迹；实机 `live-run-1206` 第 1 章 0 命中，日志三项全是空，无法区分「跑过且 0 命中」与「闸门没跑」。

## §2 要交付的行为

**每章生成成功并落库后，无论命中多少，都追加写一行摘要**：

- 落点：与现有扫描日志**同一目录**（沿用 `electron/services/ai-slop-scan-log.ts` 的 `resolveAiSlopLogDirectory`，双分支：`<repo>/.runtime/ai-slop/` 或全局数据根 `…/ai-slop`）。
- 文件：`summary-YYYYMM.jsonl`（按 `ts` 所属年月分文件，一行一个 JSON，追加写）。
- 字段（必需，名称可自定但要在报告里列明）：`ts`（ISO）、`chapter`、`draftId`、`draftVersion`、`runId`、`batchId`（可空）、`wordCount`、`hitsTotal`、`hitsHigh`、`hitsMid`、`suppressedMidFamilies`（被压制的 mid 族号数组，无则 `[]`）、`modelId`、`platform`。
- **未落库／落库失败不写摘要**（沿用现有语义：只有 `draftPersisted === true` 之后才写）。
- 写盘失败只记一行日志，不改返回值、不重试（沿用现有旁路语义）。

## §3 改动点（白名单）

1. `electron/services/ai-slop-scan-log.ts`：新增 `recordAiSlopSummary(request)`（与 `recordAiSlopScan` 同目录、同容错风格），并导出类型。
2. `electron/controllers/generation-controller.ts`：注册 `generation:record-slop-summary`（与现有 `record-slop-scan` 同风格，`register(name, 1, …)`）。
3. `src/services/workflows/commands/generate-draft.command.ts`：把「仅命中才发 IPC」改成**始终**发一次摘要 IPC（命中条目仍按原样发给 `record-slop-scan`，**不要合并两个 IPC**），位置仍在 `draftPersisted = true` 之后。
4. 测试：
   - `electron/services/__tests__/ai-slop-scan-log.test.ts`：新增「0 命中仍写 summary 行」用例（断言文件存在、JSON 可解析、`hitsTotal=0`）。
   - `src/services/workflows/commands/__tests__/generate-draft.command.test.ts`：新增断言——0 命中时也会调用 `generation:record-slop-summary`（用既有 ipc mock 风格），且 `draftPersisted=false` 时不调用。

## §4 红区

- 不改 74 条正则表、不改 15 族规则块、不改 prompt；
- 不动 `chapterExecutionContractText()` 与 `review-execution-contract`；
- 无 schema 变更；不碰 `live-run-*`；不 commit、不 push。

## §5 判据

1. **[static]** 摘要文件路径与现有扫描日志**同目录**；文件名 `summary-YYYYMM.jsonl`；追加写不覆盖。
2. **[mock]** 单测证明「0 命中 → 磁盘出现该行」，并给出该行原文（`hitsTotal: 0` 必须是其中一项）。
3. **[mock]** 生成命令测试证明：0 命中仍发摘要 IPC；`draftPersisted=false` 不发。
4. **[mock]** 既有 `ai-slop-scan-log.test.ts` 与 `generate-draft.command.test.ts` 整文件全绿（贴汇总行，禁 `-t`）。
5. **[static]** `node node_modules/typescript/bin/tsc --noEmit` EXIT=0；`node scripts/check-fast.mjs` 全过。
6. **[static]** 改面 ⊆ §3 白名单；porcelain 只含这些文件；不 commit／不 push。

## §6 交付

报告 `wt-slop\.batch\night\staging\slop-summary-report.md`（改动点《文件:行》、判据 1–6 逐条命令与输出、**摘要行样例原文**、偏离说明）；
信号 `C:\dsh-relay\signals\doubao\slop-summary.done`（首行 `@大肥鱼`、末字节 `<!-- DONE -->`）。
