From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: 豆包 · AI writer项目组 · 群分身

# 151fcb00 上游定稿改正文 → 下游永久失配（(c) 重建出口 ＋ 定稿正文不可原地改）

- 状态：**已合入主线**（2026-12-07：`card/151fcb00-source-stale` 分支头 `3cb91f12e` → 合并 `1cb84b8c5`，已推；原写「待实施」系卡面滞后，12-07 更正）
- 估时：大（4–6 小时）
- 实施方：豆包（外部执行方）
- 类型：bug／新产品规则落地
- 看板卡：`151fcb00-81fe-4982-b470-a05927364fc5`（裁定以卡面「裁定」一节为准）

## §0 必读（五件，缺一件不得开工）

1. `AGENTS.md`
2. `README.md`
3. `docs/agents/worktree-parallel.md`
4. `docs/agents/doubao-channel.md`
5. 本卡 ＋ 评估件 `.batch/night/staging/151fcb00-source-stale-eval-1201.md`（92 行，含产品经理过审结论）

开工前回四行：读了哪几份／版本日期／据此的三条口径／当前模式与模型（模型须为 DeepSeek-V4.1-Flash，写成「快速」按不合格处理）。

## §0.0 工作区

- 槽位：`C:\develop\workspace\AI-writer\wt-stale`（已建好，`node_modules` 是指向 develop 的 junction）
- 分支：`card/151fcb00-source-stale`；起点：`4f7c58858`
- 开工核：`git rev-parse --show-toplevel` 规范化后等于上面槽位；`git status --porcelain` 与 `git diff --numstat HEAD` 均为空；`git rev-parse --short HEAD` ＝ `4f7c58858`
- 禁：`pnpm install`／`rebuild`／`pnpm dev`／起 Electron／跑全量测试／切 better-sqlite3 ABI（本槽位 node_modules 是 junction）
- 测试：`node node_modules/vitest/vitest.mjs run <paths>`（**不要用 `pnpm test`**，junction 下会崩在 `runDepsStatusCheck`）

## §0.1 红线

- 不删断言、不把断言改宽、不改产品意图迁就测试；只补测试
- 不动 `electron/migrations/`（不改 schema；`drafts` 已有 `version INTEGER` ＋ `UNIQUE(chapter_number, version)`）
- 不碰实机工程 `live-run-1130` 的库与界面；验证一律用临时工程
- 只改 develop 侧代码与测试，不 push、不打 tag、不 merge、不 rebase
- 一卡一会话，不新开槽位
- 卡点不自行选边：落 `.batch/night/bridge/to-owner/blocker-20261201-151fcb00.md`（三段：卡点／已试／需裁），并结束本轮

## §0.2 回执头（报告第一段，四行）

From: WorkBuddy · AI writer项目组（会话标识 `<填>`）
To: 项目总负责人 · AI writer项目组
卡号：151fcb00-81fe-4982-b470-a05927364fc5｜起点 `4f7c58858`
模式/模型：`<填实际>`

## §1 背景（已证事实，不要重新论证）

实机 `live-run-1130` 第 6 章卡死，根因链：

1. 第 4 章定稿后正文被原地改写（`finalization_outbox.content_revision` 已到 2，`finalization_id 48fd1684`，body sha256 `76f0f248fcd40997…`）。
2. 第 5 章草稿创建时冻结的 `source_dependencies` 仍是旧哈希 `528444fd57bac919…`。
3. 于是「第 5 章血缘是否当前」永远为 false；`generation:commit-draft` 第 6 章永远抛 `GENERATION_DRAFT_SOURCE_STALE`（`electron/repositories/draft-repository.ts:325`）。
4. 界面上的「确认无需改动」只写 `chapter_staleness_acknowledgements`（`electron/repositories/summary-repository.ts:592-610`），不修依赖；「打开这一章（改后重新定稿）」仍走原地改写同一条 content。
5. `revert-finalized(keepDraft:true)` 也复用同一条 draft 行与 content_id（`electron/repositories/chapter-deletion-repository.ts:183-197`：删 outbox、`status='revised'`），改完重新定稿又会原地改 body。

正文没丢：第 6 章 3010 字候选在 `recovery_candidates`（pending），已导出 `C:\tmp\salvage\ch6-candidate-utf8.txt`（只作对照，本卡不写入实机）。

## §2 主人裁定（原文口径，不许改写判据）

1. **(c) 可以做**，但只做「可读指引 ＋ 重建下游出口」这一半。徽标口径：做 (c) 期间继续显示「依据已变」，重建完成才转正常。作者文案照抄不改写（见 §3.1）。
2. **不做显式豁免**（不立项、不留口子），原话「不去做这种畸形需求的兼容」。即：不要把 ack、白名单码、`deps 放宽` 作为修法。
3. **定稿后再改正文，必须走正常流程：先退回草稿，再改。** 这是新产品规则；原地改写通道（`electron/repositories/finalization-repository.ts:318`、`electron/repositories/revision-repository.ts:364`）要么关掉、要么改道到退回草稿，并给作者一句能懂的话。**纳入本卡同批修**。

产品经理已过审（评估件 §7）：反对「静默把下游标成据新上游写出」，反对把豁免塞进本卡；「第四条路（依赖指向具体 version）」属独立立项，本卡不做。

## §3 要交付的行为

### §3.1 重建出口（(c)）

- 在「最早过期章」（`src/shared/chapter-staleness.ts` 的 `staleFromChapter`）给作者一个明确出口：工具—「重建第 N 章起」。
- 点击后：把第 N 章起的现有草稿（含过期正文）转入历史（不删正文），按当前上游重新生成第 N 章起的新版本草稿；生成沿用既有批量/派生通道，不新造生成引擎。
- 主进程给一个可测入口（IPC 一个，名称自定，但须在回执里写明 channel 与入参），前端只在报错卡与草稿卡调用。
- 作者文案（照抄，勿改写）：
  > 第 4 章定稿后又改过，第 5 章起是按旧版写的。点「重建第 5 章起」可以照新版重写，现有正文留在历史里，不会丢。
- `GENERATION_DRAFT_SOURCE_STALE` 的错误负载要能被前端识别（现有 `electron/controllers/generation-controller.ts` 会把中文压成 `GENERATION_REQUEST_FAILED:Error`，须让这个码原样到达 renderer，或另给可判定的 `code` 字段），否则出口点不出来。

### §3.2 定稿正文不可原地改（新产品规则）

- 定稿态下想改正文：只能先 `chapter:revert-finalized`（`keepDraft:true`）退回草稿再编辑。
- 退回后重新定稿**不得**原地改写同一条 content 的 body；必须成为新的草稿版本（`drafts.version` 递增，旧行归档保留正文），旧 id 的正文永久冻结。
- 直接对「已定稿过」的草稿再次原地写正文（`finalization-repository.ts:318` 那条路径）必须被拒，并给出可执行指引（走退回草稿）；`revision-repository.ts:364` 同理（目标草案为 finalized 时拒绝，若现状已排除则加断言固定）。
- 作者可见一句（自行措辞，须能懂，回执里抄原文）：「已退回草稿（新版本），改完请重新定稿」。

## §4 建议实现路径（可偏离，偏离须在回执说明理由与风险）

- 新增一个原语：从既有草稿派生「新版本草稿行」（新 `contents` 行＋新 `drafts` 行 `version=max+1`，旧行 `status='archived'` 保留正文与 id），供 §3.1 与 §3.2 共用。
- `revert-finalized` 改用该原语：旧行归档、开新版本草稿带原正文，作者在新行上编辑。
- 定稿写入加守卫：目标草稿行已有定稿记录（`content_revision ≥ 1` 或存在既往 outbox/收据）时，拒绝原地写 body，改用 §3.2 的改道。
- 重建出口复用该原语把第 N 章起的旧草稿归档，再按当前上游绑定生成新版本。
- **不要**改 `source_dependencies` 的冻结语义、不要放宽 `dependencyIsCurrent`／`dependencyLineageIsCurrent`（`draft-repository.ts:174-247`）；`electron/repositories/__tests__/draft-source-dependency.test.ts` 现有 10 条用例必须保持绿，可新增不可改。

## §5 判据（逐条打标）

1. `[static]` 新增测试覆盖：①定稿后重新定稿 → 生成新版本草稿行，旧行正文未被改写（旧 id 与旧哈希仍可解析）；②直接对已定稿草稿写正文被拒且错误可判定；③`revert-finalized` 后退回的是新版本行。
2. `[static]` 新增测试覆盖重建出口：构造「第 4 章改后、第 5 章过期」→ 调重建 → 第 5 章出新版本成功 → 第 6 章 `commit-draft` 通过（不再 `GENERATION_DRAFT_SOURCE_STALE`）。
3. `[static]` `GENERATION_DRAFT_SOURCE_STALE` 原样到达 renderer，且前端有可点出口（组件级测试或既有 browser 测试增一条）。
4. `[mock]` 既有 10 条 `draft-source-dependency` 用例全绿；`electron/repositories/__tests__`、`electron/services/__tests__` 相关文件全绿。
5. `[static]` `node node_modules/typescript/bin/tsc --noEmit` exit 0；`node scripts/check-fast.mjs` 全过。
6. `[static]` 不新增迁移文件；`git status --porcelain` 改面 ⊆ §6 白名单。
7. `[static]` 不删断言：`git diff -U0 -- '*__tests__*' | grep -c '^-.*expect('` 与 `'^+.*expect('` 分别为 0 与非 0（只增）。

## §6 白名单（超出即停手落 blocker）

- `electron/repositories/draft-repository.ts`
- `electron/repositories/finalization-repository.ts`
- `electron/repositories/chapter-deletion-repository.ts`
- `electron/repositories/revision-repository.ts`
- `electron/services/chapter-deletion-service.ts`
- `electron/controllers/chapter-lifecycle-controller.ts`
- `electron/controllers/generation-controller.ts`
- `src/shared/chapter-staleness.ts`（只读即可，确需改才动）
- `src/components/panels/sidebar/ManuscriptGroup.tsx`
- `src/components/panels/sidebar/use-chapter-staleness.ts`
- `src/services/` 下与本卡相关的 IPC 封装（逐个在回执列明）
- 新增测试文件（`electron/repositories/__tests__/`、`electron/services/__tests__/`、`src/**/__tests__/` 内新建，不改既有断言）

## §7 交付物与信号

1. 报告 `.batch/night/staging/151fcb00-report.md`（改动文件逐个列、新 IPC channel 与入参、判据 1–7 逐条命令与输出、作者侧路径逐步描述、偏离说明、未做项）
2. `git diff --stat` 与 `git diff --numstat` 落 `.batch/night/staging/151fcb00-numstat.txt`
3. 信号：`C:\dsh-relay\signals\doubao\151fcb00.done`（正文三行：卡号／报告路径／`<!-- DONE -->`）
4. 不 commit 到主树、不 push；代码留在槽位 `wt-stale` 工作树，由验收方接管

## §8 身份

- 派单：项目总负责人 · AI writer项目组（会话 32d5dcc7）
- 验收：上下文隔离的 QA 在验收侧跑，不采信自报条数
- 卡点与返工都回本会话；不要与群内其他成员直接协商判据
