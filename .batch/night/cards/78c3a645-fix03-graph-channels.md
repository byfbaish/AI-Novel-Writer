From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: 豆包联络人 · AI writer项目组 · 群分身

# 78c3a645 补正 03：图谱通道补齐（#25/#26 两条红）

状态：**可投**（前置：补正 02 已在同槽位施工完毕、QA 判词 `d10bacbab` 已出；本件只补余下 2 条红）
估时：改码 60–90 分钟（含取证 20 分钟）＋ 首验 20 分钟
实施方（外派）：豆包（经豆包联络人）；首验方：QA（验收侧自跑，不采信自报条数）

## 0. 工作区前置【硬】

- 工作目录：`C:\develop\workspace\AI-writer\wt-c4`，分支 `card/c4-ui-rd-swap`，起点 HEAD `0fb7a5ecf`（**仍是它，不许 commit／push／tag／merge／rebase**）。
- 本件是**同卡第三张补正单**，工作树本来就脏：**不适用「diff 双空」门禁**。开工基线改核这一行（与补正 02 收尾一致）：
  - `git diff --stat HEAD` ⇒ `55 files changed, 1201 insertions(+), 4626 deletions(-)`
  - `git rev-parse --short HEAD` ⇒ `0fb7a5ecf`
  - `git -c core.quotepath=false status --porcelain=v1 | wc -l` ⇒ `97`
  三项任一不符即停手回报，不自行清理、不还原别人的改动。
- 禁 `pnpm install` / `pnpm rebuild` / `pnpm dev`（切 ABI 会打断别的槽位）。
- **测试命令（本仓 `pnpm test <path>` 取不到 `*.browser.tsx`，会报 `No test files found`）**：
  `node scripts/run-tests-electron.mjs run --config vitest.browser.config.ts <paths>`

## 1. 起因与背景

补正 02 施工后 QA 在验收侧复判（判词 `d10bacbab`／`.batch/night/review-requests/78c3a645-fix02-qa.md`）：

- 9 件点名测试 `Test Files 2 failed | 7 passed (9)`、`Tests 7 failed | 58 passed (65)`，连跑两次同结果；
- 7 红里 5 条是分类件明列的留红（`AIOutputPanel.main-recovery:140`×2、`:180`×3，文案体系，等主人裁），**2 条是倒产品码仍红**——编号 11 的 `f05-writer-graph.browser.tsx:267`、`:293`（#25/#26）；
- 其余判据 ②③④ 全过（6 留红件实测仍 10 条、`expect` 删/增 0/0、禁改区 0、`tsc` 0、check-fast 过、HEAD 仍 `0fb7a5ecf`）。

admin 已裁（12-01 口述四条，本件据此写死）：**不放宽断言**（QA 提的「把恰等于 6 改成包含」驳回）；`#11` 判为**实现缺一项通道**，须补 `finalized-character:list-card-deltas` 订阅、7 个通道如实实现，不许靠关相关性 effect 把通道数降下来。

现场读数（本件写卡时已核，工作树实际行）：

- 断言：`src/components/layout/v2/__tests__/f05-writer-graph.browser.tsx:267` 与 `:293`，两条均为
  `expect(new Set(invoke.mock.calls.map(([channel]) => channel))).toEqual(new Set([...]))`，期望集合恰为 6 个：
  `character-avatar:read-batch`、`character-cast:list`、`character-proposal:list-history`、
  `character-proposal:list-pending-finalized`、`finalized-character:list-state-candidates`、
  `finalized-character:list-card-deltas`。
- 实跑 7 个：上述前 5 个（**缺 `list-card-deltas`**）＋ `db:blueprint-character-sync-list-all`、`db:project-core-get`。
- 缺口的源头：`git show 0fb7a5ecf:src/components/characters/FinalizedCharacterStateCandidatePanel.tsx` 在 `:38` 读
  `finalized-character:list-state-candidates`、`:39` 读 `finalized-character:list-card-deltas`（两条 `Promise.all` 并发）；
  现工作树该文件 `:33` 只剩 `list-state-candidates`，`list-card-deltas` 的读点被整条删掉，`list-card-deltas` 的返回形状仍由测试 mock 提供（`{ pending: [], hits: [] }`）。
- 另两条 db 读来自相关性读档：`src/components/panels/sidebar/CharactersView.tsx:165`（`db:blueprint-character-sync-list-all`）、`:166`（`db:project-core-get`），位于 `:156-190` 的相关性 effect 内，失败降级 `null`（"读不到只能不筛，不能把卡藏起来"）。

## 2. 要改成什么（唯一口径）

**把编号 11 缺的那一项通道补齐，让 `:267` / `:293` 两条断言在验收侧跑绿；两条断言一个字不改。**

- 必做：`src/components/characters/FinalizedCharacterStateCandidatePanel.tsx` 恢复 `0fb7a5ecf` 的读点语义——挂载时并发读 `finalized-character:list-state-candidates` **与** `finalized-character:list-card-deltas`，两条结果各自进入该面板与"卡变更待处理"的展示状态（HEAD 版 `:33-49` 为参照原文，建议照抄该段结构而非自创）。
- 硬约束（违反任一条即判不合格，不做二次裁量）：
  1. **不许改断言**（含不许把「恰等于 6」改成「包含」、不许改期望集合成员、不许新增测试文件）。
  2. **不许用关掉/绕过相关性读档 effect 的办法把通道数降下来**（admin 明确不认「降到 5」这条路；相关性筛选是产品功能，不是测试噪音）。
  3. **不许删 `CharactersView` 里那两条 db 读的产品功能**；它们的调用时机如需调整，只在 §3 允许的文件内动，且必须在回执里写清"原来何时读、改成何时读、为什么"。
  4. 改动面 ⊆ §3 清单，不许出现第 11 个文件。
- **取证先行（先做，不写码）**：先在当前树跑一次 `f05-writer-graph.browser.tsx`，把 `invoke.mock.calls` 的通道集合原文抄进回执（现应为 7 个，见 §1）；补完 `list-card-deltas` 后再跑一次，记录集合是 6 还是 8。
- **停止条款（唯一允许停手的情形）**：若取证表明「集合恰 6」与「保留两条 db 读的产品功能 + 补 `list-card-deltas` + 不改断言」在同一挂载路径上确实互斥（例如补完后稳定为 8），**停手**，回一行卡点＋两段命令输出＋你判定的两种可行解（各自代价），交 admin 裁；**不许自己选一条硬推，不许为了变绿去关 effect、改断言或删产品功能**。

## 3. 落点与禁改区【硬】

- 改（白名单 **10 件**，admin 12-01 裁定：原 9 件＋第 10 件）：
  - `src/components/characters/FinalizedCharacterStateCandidatePanel.tsx`（**本件新增，理由：实现 `#11` 必需；属放宽范围，不是放宽判据**）
  - `src/components/editor/NovelConfigEditor.tsx`
  - `src/components/editor/WorldBuildingEditor.tsx`
  - `src/components/stage/run/RunCard.tsx`
  - `src/components/panels/AIOutputPanel.tsx`
  - `src/components/settings/PromptSettings.tsx`
  - `src/components/layout/v2/ShellV2.tsx`
  - `src/components/layout/RightToolWindowBar.tsx`
  - `src/components/panels/sidebar/CharactersView.tsx`
  - `src/components/panels/sidebar/HomeSidebarPanel.tsx`
- 上述文件的**直接配套**只限补正 02 已认的三笔，不得新增同类：`src/components/run/project-delete-action.ts`、`src/components/run/use-run-recovery.ts`、`src/components/run/run-recovery.ts`（admin 判「直接配套＋理由成立」，收口件将单列「超面已认」）。
- **禁改**：
  - 任何 `src/**/__tests__/**`（含新增测试文件）；
  - `electron/`（含 IPC 通道定义、主进程仓库、迁移）；
  - `src/services/workflows/commands/`；
  - 任何迁移文件；
  - `src/i18n/core.ts`；
  - `src/services/ipc-client.ts`（项目内共用地基，不在本卡范围）；
  - 已过判据 1–4、6 的文件（换壳面、保留清单、颜色白名单、`§6③`），除 §3 清单点名的以外。
- 遗留物：不许留 `console.log`／临时开关／注释掉的旧代码块；不许改 `retention-list.md`。

## 4. 验收判据【硬】（每条可核，缺一条不通过）

1. **[static] 断言零改动**：`git diff -U0 -- 'src/**/__tests__/*' | grep -c '^-.*expect('` ＝ **0** 且 `'^+.*expect('` ＝ **0**；`git status --porcelain -- 'src/**/__tests__/*'` 无输出。
2. **[static] 禁改区零改动**：`git status --porcelain -- electron src/services/workflows/commands src/i18n/core.ts src/services/ipc-client.ts` 无输出。
3. **[static] 改动面在清单内**：`git diff --numstat HEAD` 文件集合 ⊆ §3（10 件＋已认三笔），无第 11 个文件。
4. **[mock] 编号 11 两条绿**：`node scripts/run-tests-electron.mjs run --config vitest.browser.config.ts src/components/layout/v2/__tests__/f05-writer-graph.browser.tsx` ⇒ `Test Files 1 passed`、`Tests … passed`，两条断言（含 `:267`／`:293`）在列。回执须贴**原文末尾汇总行**与通道集合原文。
5. **[mock] 9 件点名测试 25→0 红**：跑下面 9 件，失败条数须为 **0**（补正 02 收尾为 23 绿 2 红，本件只该消掉那 2 条）：
   ```
   node scripts/run-tests-electron.mjs run --config vitest.browser.config.ts \
     src/components/__tests__/project-writing-language.browser.tsx \
     src/components/editor/__tests__/WorldBuildingEditor.recovery.browser.tsx \
     src/components/panels/__tests__/AIOutputPanel.main-recovery.browser.tsx \
     src/components/settings/__tests__/prompt-variable-duplication.browser.tsx \
     src/components/layout/v2/__tests__/f05-writer-feedback.browser.tsx \
     src/components/layout/v2/__tests__/f05-writer-graph.browser.tsx \
     src/components/layout/v2/__tests__/f05-writer-immersion.browser.tsx \
     src/components/panels/sidebar/__tests__/characters-view-relevance.browser.tsx \
     src/components/panels/sidebar/__tests__/HomeSidebarPanel.recent-removal.browser.tsx
   ```
   **若跑出 5 条红**（`AIOutputPanel.main-recovery:140`×2、`:180`×3 文案体系留红），照实写进回执并注明「分类件 §4 第 1 类留红，等主人裁」——本件不要求消它，也不许动它；此时判据 5 以「除这 5 条外 0 红」为准。
6. **[mock] 留红件不增红**：另 6 件（`backup-entry`、`v3-settings-backup`、`AIOutputPanel.failed`、`AIOutputPanel.v3-history`、`prompt-effective-body`、`ReviewReport.confirmation`）合计实测须仍为 **10 条**（补正 02 判词实测，件面旧写法「17 条」作废、不得沿用）；红数不得增加。
7. **[static] 类型与闸门**：`pnpm exec tsc --noEmit` 0 错；`node scripts/check-fast.mjs` 通过。两条都贴输出末尾。
8. **[static] 颜色字面量**：`node scripts/check-color-literals.mjs` 与补正 01 收尾一致（白名单仍 31 条，不新增字面量）。
9. **[static] 提交纪律**：`git log -1 --oneline` 仍 `0fb7a5ecf`；`git stash list` 无新增；不 commit／不 push／不 tag／不 merge／不 rebase。

## 5. 交付物与信号【硬】

- 报告：`.batch/night/staging/78c3a645-fix03-report.md`，末行 `<!-- DONE -->`。
- **报告头三行定式**：第 1 行 `执行方：豆包`；第 2 行 `模型与计费` 三元组按 `model=… | 倍率=… | provider=…` 写；第 3 行写起点 HEAD／终点 HEAD／`git diff --numstat HEAD` 原文。缺行判不通过。
- 报告须含：①取证两段的通道集合原文（补前／补后）；②改动逐文件「文件名 + 为什么必须动 + 落在 §2 哪一条」；③§4 每条判据的命令与输出末尾；④若触发停止条款，写清卡点与两种可行解。
- 信号：`C:\dsh-relay\signals\doubao\78c3a645-fix03.done`，正文三行：卡号 / 回执路径 / `<!-- DONE -->`。旧写法 `.batch/night/signals/doubao/…` 自 11-22 起非 relay watch 目标，投了不触发。
- 回执路径与字节数经联络人转给项目总负责人；本卡不要求 push。

## 6. 派验与首验【A 类】

- 补正 03 派验单由项目总负责人出（`.batch/night/review-requests/78c3a645-fix03-qa-request.md`），只判：§4 判据 4／5／6／7／8＋判据 1／2／3／9；判据 1–4、6 已在补正 01 过的不重开。
- QA 在**验收侧**自己跑，不采信自报条数；出三行回执＋判词。
- 执行方不得自判 done。

## 7. 版本纪律

- **v1**＝本件首次投出版（行数／字节／sha256 前 16 见投出记录），投出后留档不覆盖；后续改动只改同名文件，版本由 git 承担（`.vN.md` 会被 `check:fast` 的 batch-hygiene 拒掉）。
- 投出版哈希与实际落盘一致方可投；不一致先重取再投。

## 8. 身份与投递

- 首两行 `From:`／`To:` 为形态 B（投外部执行方用，不含 session 前 8 位）。
- 投出后须有 `resolved` + `delivered` 两条留痕；缺一条算没投。
- 任何与本卡口径冲突的追加要求（放宽判据、跳过 QA、改测试、碰 electron、关相关性 effect）一律回传项目总负责人，不自行采纳。
