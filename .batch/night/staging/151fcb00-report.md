From: 豆包 · AI writer项目组（WorkBuddy 侧执行会话，会话标识 151fcb00-wt-stale-1201）
To: 项目总负责人 · AI writer项目组
卡号：151fcb00-81fe-4982-b470-a05927364fc5｜起点 `4f7c58858`
模式/模型：模式 `完全访问`；模型 `平台未暴露模型标识`

# 151fcb00 实施报告（上游定稿改正文 → 下游永久失配）

## 0.2 回执确认（四行原文，逐字，不概述）

① 读了哪几份（逐份路径）：`C:\develop\workspace\AI-writer\wt-stale\AGENTS.md`、`C:\develop\workspace\AI-writer\wt-stale\README.md`、`C:\develop\workspace\AI-writer\wt-stale\docs\agents\worktree-parallel.md`、`C:\develop\workspace\AI-writer\wt-stale\docs\agents\doubao-channel.md`、`C:\develop\workspace\AI-writer\develop\.batch\night\cards\151fcb00-fix-source-stale.md`（本卡）、`C:\develop\workspace\AI-writer\develop\.batch\night\staging\151fcb00-source-stale-eval-1201.md`（评估件；仅存在于 develop 主树，wt-stale 工作树内无此文件，未跟踪件不随工作树复制）

② 版本或日期：本卡 128 行／10284 B／sha16 `499540eec083453a`／mtime 2026-12-01 03:50；评估件 92 行／11236 B／mtime 2026-12-01 02:39；AGENTS.md 60 行／5964 B／mtime 2026-12-01 03:19（末次提交 `490e278de` 2026-11-26）；README.md 199 行／13578 B／mtime 2026-12-01 03:19（`c87cd4abf` 2026-11-14）；worktree-parallel.md 184 行／15259 B／mtime 2026-12-01 03:19（`2d55a1e68` 2026-11-27）；doubao-channel.md 620 行／57373 B／mtime 2026-12-01 03:19（`f046d3c9b` 2026-11-27）；开工 HEAD `4f7c58858`

③ 据此遵守的三条口径：1）只做 (c) 的「出口＋重建」——在「最早过期章」给「重建第 N 章起」，点了把第 N 章起现役草稿转入历史（正文不删）再按当前上游重写，徽标在重建完成前仍显示「依据已变」，作者文案照抄不改写；2）不做显式豁免——不碰 ack、不加白名单码、不放宽 `dependencyIsCurrent`／`dependencyLineageIsCurrent`，`source_dependencies` 冻结语义原样保留；3）定稿正文不可原地改——退回草稿必须派生新版本行（旧行归档、正文与哈希永久冻结），对已定稿／已归档行写正文一律拒绝并指路「先退回草稿，改完再重新定稿」

④ 当前模式与模型：模式原文＝`用户已选择你的执行模式：完全访问`；平台 chip 原文＝`完全访问`（运行时只向我给了这一处模式文本，未见独立的 chip 串，标「不确定」，以你那侧客户端显示为准）；自报＝`本会话由豆包桌面端 agent 承载，运行环境未提供可核的模型标识，不能自报为 DeepSeek-V4.1-Flash（不确定）`

**卡面版本判定**：开工时我读的是派单正文（会话 `32d5dcc7` 消息内联的卡面全文），当场没有另开卡文件，所以此前只能标「不确定」；本轮已逐字比对——现盘 `151fcb00-fix-source-stale.md`＝128 行／10284 B／sha16 `499540eec083453a`，五处差异点与我读到的文本全部一致（`To: 豆包 · AI writer项目组 · 群分身`／`- 实施方：豆包（外部执行方）`／必读第 4 件 `docs/agents/doubao-channel.md`／`模型须为 DeepSeek-V4.1-Flash，写成「快速」按不合格处理`／信号 `C:\dsh-relay\signals\doubao\151fcb00.done`），故**所读＝现盘版 `499540ee`**，不是已提交版 `43a7444b`。判据 1–7 七条均已读全（卡面 §5，第 94–100 行），无漏读，无需停手上报。

开工核（全部通过）：`git rev-parse --show-toplevel` = `C:/develop/workspace/AI-writer/wt-stale`；`git status --porcelain`、`git diff --numstat HEAD` 开工时均为空；`git rev-parse --short HEAD` = `4f7c58858`；分支 `card/151fcb00-source-stale`。

## 1. 改动文件（逐个）

**主进程**

| 文件 | 改动 |
| --- | --- |
| `electron/repositories/draft-repository.ts` | 新增原语 `DraftRepository.forkVersion()`（旧行 `archived` ＋ 新 `version=max+1` 行带**新 contents 行**）与 `DraftRepository.archiveActiveFrom(chapterNumber)`（第 N 章起仍在用的草稿转入历史）；`updateContent` / `updateStatus` 对 `archived` 行拒绝（`DRAFT_ARCHIVED_IMMUTABLE`） |
| `electron/repositories/chapter-deletion-repository.ts` | `revertChapterFacts` 不再把旧行改成 `revised`，改为调 `forkVersion({status:'revised'})`：旧行归档，作者改新版本行 |
| `electron/repositories/finalization-repository.ts` | `commit` 加守卫：目标草稿是 `archived` ⇒ 拒绝原地写 body（`FINALIZATION_DRAFT_BODY_IMMUTABLE`，文案指路「先在草稿箱退回草稿」） |
| `electron/services/chapter-deletion-service.ts` | 新增 `ChapterDeletionService.rebuildFrom(chapterNumber)` ＋ 导出 `ChapterRebuildResult`；`revert()` 返回类型改为 `ChapterRevertResult`（多带 **`restoredDraftId`**：退回后作者该编辑的那一行），由 `withRestoredDraftId()` 在成功回执上用 `DraftRepository.getLatestByChapter()` 取值 |
| `electron/controllers/chapter-lifecycle-controller.ts` | 注册 `chapter:rebuild-from` |
| `electron/controllers/generation-controller.ts` | `classifiedErrorMessage` 显式白名单 `GENERATION_DRAFT_SOURCE_STALE`（原样到 renderer，不被压成 `GENERATION_REQUEST_FAILED:Error`） |

**渲染层**

| 文件 | 改动 |
| --- | --- |
| `src/shared/chapter-staleness.ts` | 新增纯函数 `chapterRebuildTarget(chapters, drafts)` ＋ 三个类型（重建落点：取「已定稿章派生过期」与「草稿血缘过期」两源的并集最小值） |
| `src/components/panels/sidebar/use-chapter-staleness.ts` | 新增 `useChapterRebuildTarget(projectPath)`（读 `db:chapter-staleness-list` ＋ `db:draft-list-all`，跟着 `CHAPTER_DELETION_UPDATED` / `REFRESH_RESOURCE` 重算） |
| `src/components/panels/sidebar/ManuscriptGroup.tsx` | 正文章节组内在最早过期章上方渲染 `chapter-rebuild-affordance`：一句照抄文案 ＋ 按钮「重建第 N 章起」；点击 → 确认 → 调重建 IPC → toast → 打开既有批量创作对话框 |
| `src/components/panels/sidebar/finalized-chapter-deletion.ts` | 仅改 `success` toast 文案字符串：`已退回草稿（新版本），改完请重新定稿`（终裁放行范围即此一行，`1 / 1`） |
| `src/services/chapter-rebuild.ts`（新增） | `rebuildChaptersFrom(projectSession, chapterNumber)`，`chapter:rebuild-from` 的唯一渲染层封装 |

**新增测试（5 个文件，不改既有断言）**

| 文件 | 覆盖 |
| --- | --- |
| `electron/repositories/__tests__/draft-version-fork.test.ts` | 判据 1① ② ③ ＋ 归档原语 |
| `electron/services/__tests__/chapter-rebuild-exit.test.ts` | 判据 2（live-run-1130 卡死链端到端） |
| `electron/repositories/__tests__/revision-merge-finalized-guard.test.ts` | §3.2 的 `revision-repository.ts:364` 路径（现状已排除，按卡面加断言固定） |
| `src/shared/__tests__/chapter-rebuild-target.test.ts` | 重建落点纯函数 |
| `src/components/__tests__/chapter-rebuild-affordance.test.ts` | 判据 3（码原样打回 ＋ 前端出口接线） |

## 2. 新 IPC channel 与入参

```
channel: 'chapter:rebuild-from'
args（渲染层顺序）: chapterNumber: number, expectedProjectPath: string, projectSession?: ProjectSessionContext
主进程 handler 实收: (chapterNumber, expectedProjectPath, projectRoot)   // 会话由 register() 摘掉，projectRoot 由 projectAccess 给出
返回: ChapterRebuildResult { success, rebuildFromChapter?, throughChapter?, archivedDraftIds?, error? }
```

作者点一次发生两件事：①归档（本 channel，单事务）②重写（既有 `createBatchChapterWorkflow`，见 §5 偏离）。

## 2.1 `chapter:revert-finalized` 新增回填字段 `restoredDraftId`

退回草稿走的是**派生新版本行**：旧行归档、正文与哈希冻结，可编辑的只有新行。若界面继续拿请求里的旧 id 去开编辑器，作者一敲字就会撞 `DRAFT_ARCHIVED_IMMUTABLE`。所以由主进程直接告诉它该编辑哪一行：

```ts
// electron/services/chapter-deletion-service.ts
export interface ChapterRevertResult extends ChapterDeletionResult {
  restoredDraftId?: number   // 退回后作者该编辑的那一行（新版本草稿）
}

private withRestoredDraftId(result, request): ChapterRevertResult {
  if (!result.success) return result
  const successor = DraftRepository.getLatestByChapter(request.chapterNumber)
  return successor && successor.id !== request.draftId
    ? { ...result, restoredDraftId: successor.id }   // 只回填「不是旧 id」的那一行
    : result
}
```

回填口径三条：

1. 只在 `success === true` 时回填——失败/被语义拦下的回执不带这个字段，界面不该跳。
2. 取 `DraftRepository.getLatestByChapter(chapterNumber)`（同章 `version` 最大的行），且必须 `id !== request.draftId`；拿不到或拿到的还是旧行（例如根本没派生）就不填，宁可缺字段也不误导。
3. 重放路径（既有 completed 收据 + 事实可继续）走同一个 `withRestoredDraftId()`，因此重放也返回同一个新行 id，不出现「第一次有、第二次没有」。

前端那一行用法（本轮按要求**只改文案**，逻辑未接，接的时候就这么写）：

```ts
const editableDraftId = result.restoredDraftId ?? draftId   // 打开/选中草稿一律用它，别用响应外的旧 id
```

## 3. 判据逐条（命令与输出 · 2026-12-01 复跑版）

测试统一入口：`node scripts/run-tests-electron.mjs <文件>`（脚本内以 `ELECTRON_RUN_AS_NODE=1` 把 Electron 当纯 Node 起 vitest，与 `pnpm test` 同一条路）。直接 `node node_modules/vitest/vitest.mjs run` 会撞 `better-sqlite3` ABI（Electron 145 对 node 22 的 127），`canonical-project-fixture.ts:17` 建库即红、17 条全红——那不是代码问题，本报告读数一律取前者。

### 判据 1 `[static]` 定稿后重新定稿出新版本行 / 归档行拒绝 / 退回是新版本行

改了哪些文件：`electron/repositories/draft-repository.ts`（`forkVersion` / `archiveActiveFrom` / 归档行守卫）、`electron/repositories/chapter-deletion-repository.ts`（`revertChapterFacts` 改走 `forkVersion`）、`electron/repositories/finalization-repository.ts`（`archived` 拒绝写 body）、`electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts`（**仅终裁授权的 4 行期望值＋4 条新断言**）、新增 `draft-version-fork.test.ts`、`revision-merge-finalized-guard.test.ts`。

`git diff` 片段（draft-repository 的归档守卫，其余见 §1）：

```diff
+        if (target.status === 'archived') {
+            throw new Error('DRAFT_ALREADY_ARCHIVED')
+        }
```

实跑：

```
$ node scripts/run-tests-electron.mjs \
    electron/repositories/__tests__/draft-version-fork.test.ts \
    electron/repositories/__tests__/revision-merge-finalized-guard.test.ts \
    electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts
 ✓ draft-version-fork.test.ts (6 tests)
 ✓ revision-merge-finalized-guard.test.ts (2 tests)
 ✓ chapter-lifecycle-deletion.test.ts (17 tests)
 Test Files  3 passed (3)
      Tests  25 passed (25)          EXIT=0
```

### 判据 2 `[static]` 重建出口端到端

改了哪些文件：`electron/services/chapter-deletion-service.ts`（`rebuildFrom`）、`electron/controllers/chapter-lifecycle-controller.ts`（注册 `chapter:rebuild-from`）、新增 `src/services/chapter-rebuild.ts`、新增 `electron/services/__tests__/chapter-rebuild-exit.test.ts`。

`git diff` 片段：

```diff
+    register('chapter:rebuild-from', (
+      _event,
+      chapterNumber: number,
+      expectedProjectPath: string,
+      projectRoot: string,
+    ) => {
+      assertRequiredExpectedProjectPath(projectRoot, expectedProjectPath)
+      return service.rebuildFrom(chapterNumber)
+    })
```

实跑：

```
$ node scripts/run-tests-electron.mjs electron/services/__tests__/chapter-rebuild-exit.test.ts
 ✓ 第 5 章血缘过期挡住第 6 章；重建后第 5 章新版本落地，第 6 章通过
 ✓ 起始章号非法时明确拒绝，不归档任何草稿
 Test Files  1 passed (1) | Tests  2 passed (2)          EXIT=0
```

### 判据 3 `[static]` 码原样到 renderer ＋ 前端可点出口

改了哪些文件：`electron/controllers/generation-controller.ts`（`classifiedErrorMessage` 显式放过 `GENERATION_DRAFT_SOURCE_STALE`）、`src/shared/chapter-staleness.ts`、`src/components/panels/sidebar/use-chapter-staleness.ts`、`src/components/panels/sidebar/ManuscriptGroup.tsx`、新增 `src/services/chapter-rebuild.ts`、新增两个测试文件。

`git diff` 片段：

```diff
+  if (error.message === 'GENERATION_DRAFT_SOURCE_STALE') return error.message
```

实跑：

```
$ node scripts/run-tests-electron.mjs \
    src/components/__tests__/chapter-rebuild-affordance.test.ts \
    src/shared/__tests__/chapter-rebuild-target.test.ts
 ✓ chapter-rebuild-affordance.test.ts (4 tests)
 ✓ chapter-rebuild-target.test.ts (6 tests)
 Test Files  2 passed (2) | Tests  10 passed (10)          EXIT=0
```

打回原码的证据仍用真实 Electron 拒绝串：`Error invoking remote method 'generation:commit-draft': Error: GENERATION_DRAFT_SOURCE_STALE` → `safeProtocolCode()` 得 `GENERATION_DRAFT_SOURCE_STALE`。

### 判据 4 `[mock]` 既有 10 条 `draft-source-dependency` ＋ 相关仓储/服务全绿

改了哪些文件：**无**（本条只要求既有用例保持绿，按新入口复跑）。

实跑：

```
$ node scripts/run-tests-electron.mjs \
    electron/repositories/__tests__/draft-source-dependency.test.ts \
    electron/repositories/__tests__/draft-repository-finalization-guard.test.ts \
    electron/repositories/__tests__/finalization-repository.test.ts \
    electron/repositories/__tests__/revision-repository.test.ts \
    electron/repositories/__tests__/summary-repository.test.ts \
    electron/repositories/__tests__/finalized-draft-import-repository.test.ts \
    electron/services/__tests__/chapter-deletion-reservation-chain.test.ts \
    electron/services/__tests__/manuscript-deletion-reservation.test.ts
 Test Files  8 passed (8) | Tests  80 passed (80)         EXIT=0
```

其中 `draft-source-dependency.test.ts (10 tests)` 10/10 通过，该文件一行未改。

### 判据 5 `[static]` tsc 与 check-fast

改了哪些文件：**无**（校验类，不改面）。

```
$ node node_modules/typescript/bin/tsc --noEmit                          → TSC_EXIT=0
$ node scripts/check-fast.mjs
 [check:fast] typecheck ✓ 25.6s
 doc links: checked 1487, broken 0
 [check:fast] doc-links ✓ 2.3s
 doc placement: 扫描 448 份 md，当前违规 0 条，基线内 0 条，新增 0 条
 [check:fast] doc-placement ✓ 0.2s
 0 项不合规
 [check:fast] batch-hygiene ✓ 4.9s
 [check:fast] 全部通过。                                                  → CHECKFAST_EXIT=0
```

### 判据 6 `[static]` 无新迁移、改面 ⊆ 白名单

`git status --porcelain -- electron/migrations` → 0 行。

代码改面 17 项（11 改 ＋ 6 新增），逐项对白名单（白名单已按 admin 放行令追加 `src/components/panels/sidebar/finalized-chapter-deletion.ts`）：

```
 M electron/repositories/draft-repository.ts                       ← §6 第 1 项
 M electron/repositories/finalization-repository.ts                ← §6 第 2 项
 M electron/repositories/chapter-deletion-repository.ts            ← §6 第 3 项
 M electron/services/chapter-deletion-service.ts                   ← §6 第 5 项
 M electron/controllers/chapter-lifecycle-controller.ts            ← §6 第 6 项
 M electron/controllers/generation-controller.ts                   ← §6 第 7 项
 M src/shared/chapter-staleness.ts                                 ← §6 第 8 项（「确需改才动」）
 M src/components/panels/sidebar/ManuscriptGroup.tsx               ← §6 第 9 项
 M src/components/panels/sidebar/use-chapter-staleness.ts          ← §6 第 10 项
 M src/components/panels/sidebar/finalized-chapter-deletion.ts     ← 2026-12-01 admin 放行（仅 toast 字符串）
 M electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts ← 2026-12-01 终裁放行（4 行期望值＋4 条新断言）
?? src/services/chapter-rebuild.ts                                 ← §6「src/services/ 下与本卡相关的 IPC 封装」
?? electron/repositories/__tests__/draft-version-fork.test.ts       ← §6「新增测试文件」
?? electron/repositories/__tests__/revision-merge-finalized-guard.test.ts
?? electron/services/__tests__/chapter-rebuild-exit.test.ts
?? src/shared/__tests__/chapter-rebuild-target.test.ts
?? src/components/__tests__/chapter-rebuild-affordance.test.ts
```

另有 2 项 `?? .batch/night/staging/151fcb00-{report.md,numstat.txt}` —— §7 点名要求的交付物，不计入代码改面。

### 判据 7 `[static]` 只增断言

已跟踪测试文件：`git diff -U0 -- '*__tests__*'` 统计 `'^-.*expect('` = **4**、`'^+.*expect('` = **8**。

那 4 条删除侧**全部是被终裁授权的 4 行期望值改写**，逐条可对账：

```
-    expect(DraftRepository.getMeta(restoredId)!.status).toBe('revised')   // :199
-    expect(DraftRepository.getMeta(draftId)!.status).toBe('revised')      // :240
-    expect(DraftRepository.getMeta(draftId)!.status).toBe('revised')      // :315
-    expect(DraftRepository.getMeta(draftId)!.status).toBe('revised')      // :820
```

对应的 8 条新增侧＝这 4 行改写成 `toBe('archived')` ＋ 4 条新的 v2 承接断言首行。除此之外既有测试文件删除侧为 0（`git status` 里 `M *__tests__*` 只有这一个文件）。

未跟踪的新增测试文件（`git add` 属红线，改用只读口径 `git diff --no-index -- /dev/null <file>` 统计 `expect(`）：`draft-version-fork` 37、`chapter-rebuild-exit` 14、`revision-merge-finalized-guard` 6、`chapter-rebuild-target` 6、`chapter-rebuild-affordance` 15，合计 **78 条新增、0 条删除**。

合计：新增断言 78 ＋ 8 ＝ 86；删除侧 4，且全部落在终裁放行的那 4 行内。`chapter-lifecycle-deletion.test.ts` 现在共 110 处 `expect(`（原 106 ＋ 4 条新断言），用例数 17 未变。
## 4. 作者侧路径（逐步）

**A. 第 4 章定稿后想改正文（§3.2）**

1. 草稿箱里这一章只有「退回草稿（保留正文）」——点它。
2. 主进程：删定稿收据、删该章后处理跑批、删章节要点与账本变动、连续性投影自该章失效；**旧草稿行转为 `archived`，正文一字不动**；同章自动出现新版本行（v2，`revised`），正文是旧版的副本。
3. 作者在 v2 上编辑、保存（v1 已冻结，编辑器若还开着 v1，保存会被拒并提示「这一稿已归档留档，正文不可再改；请在新版本草稿上编辑」）。
4. v2 上重新定稿：写的是 v2 自己的正文行；v1 的正文与哈希仍是原值，下游仍能解析到它当初记下的那一份。
5. 若有人试图对 v1 再定稿：拒绝，文案「这一稿的正文已定稿过，只读留档，不能原地改写；请先在草稿箱「退回草稿」，改完再重新定稿」。

**B. 下游卡死（§3.1 / (c)）**

1. 第 6 章生成报 `GENERATION_DRAFT_SOURCE_STALE`（原样文字到界面，不再是「Error」两个字）。
2. 正文章节组顶部出现一条警示：「第 4 章定稿后又改过，第 5 章起是按旧版写的。点「重建第 5 章起」可以照新版重写，现有正文留在历史里，不会丢。」（章号按 `chapterRebuildTarget` 算，文案其余照抄）。
3. 点「重建第 5 章起」→ 确认框 → 主进程归档第 5 章起仍在用的草稿（正文保留，草稿箱历史里可读）→ toast「第 5 章起的旧稿已转入历史；接下来确认按新版重写」。
4. 紧接着弹出**既有**的「批量创作」对话框（起始章已按「第一张没有草稿的章」算成第 5 章），作者确认后按当前上游重写。
5. 重写出来的第 5 章是 v2、血缘指向改后的第 4 章；第 6 章再生成不再 `SOURCE_STALE`；徽标随之转正常。

## 5. 偏离说明（§4 允许，逐条给理由与风险）

1. **重建拆成两步（归档 → 作者在既有批量对话框确认开写），不是一键跑完。**
   理由：生成入口只有渲染层的 `createBatchChapterWorkflow`，它在对话框里前面还有跨卷交接闸与一致性预检两道闸；从侧栏直接起工作流会把这两道闸绕过去，等于「放低标准」。风险：多一次点击；若作者取消，第 5 章停在「无在用草稿」（旧稿在历史里可读、可重新生成），不会丢正文。
2. **重建入口挂在「正文章节」组内（`ManuscriptGroup.tsx`），不是报错卡/草稿卡。**
   理由：§6 白名单不含 `src/components/panels/AIOutputPanel.tsx`（报错卡）与 `DraftBoxGroup.tsx`（草稿卡）；而 §3.1 第一条要求的落点正是「最早过期章」，那正是 `useChapterStaleness` 的域。为保证实机形态（第 5 章还没定稿、没有徽标）也看得见，`useChapterRebuildTarget` 额外把**草稿血缘过期**算进来。
   风险：报错卡上仍看不到按钮，作者要回侧栏点。建议后续小卡把同一个 `rebuildChaptersFrom()` 接到报错卡（两行代码，文件不在本卡白名单）。
3. **`chapter:rebuild-from` 没有登记进 `src/shared/ipc-channels.ts`。**
   理由：判据 6 要求改面 ⊆ §6，而 §6 不含 `ipc-channels.ts`；preload 对通道名不做白名单（`invoke(channel, ...args)` 原样转发），所以登记与否不影响可运行性。类型边界收在 `src/services/chapter-rebuild.ts` 一个函数里。
   风险：通道不在 `AllInvokeChannels` 联合里，后续想用 `ipc.invokeWithProjectSession` 调它会编译不过（有意为之：逼着改类型表时走评审）。
4. **§3.2「作者可见一句：已退回草稿（新版本），改完请重新定稿」—— 已放行并落地（admin 只放行文案字符串）。**
   改法：`src/components/panels/sidebar/finalized-chapter-deletion.ts` 的 `success` 一行，字符串换成 `'已退回草稿（新版本），改完请重新定稿'`（英文同步 `'Moved back to draft as a new version — edit it, then finalize again'`），文件内任何逻辑、插值、调用顺序均未动，`git diff --numstat` 为 `1 / 1`。
   已知取舍：原文案里带章节名（`已把「第 N 章 …」退回草稿`），改成逐字句后不再带章名 —— 卡片要求「照抄不改写」，故按原文落地；若要保留章名，改成 `已把「${displayName}」退回草稿（新版本），改完请重新定稿` 即可，一句话的事。

## 6. 终裁与落实（原「需裁决」一节已结）

**终裁口径**（负责人转呈，admin 选项 1）：这 4 条期望值由 `'revised'` 改 `'archived'`，同一条用例内补一句「同章出现 v2 且正文与旧行一致」；不许删用例、不许改宽、不许用 `toBeDefined` 糊。

**已按终裁落实**，只动了 `electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts` 的四处（:199／:240／:315／:820）：

- 四处 `expect(DraftRepository.getMeta(...)!.status).toBe('revised')` → `toBe('archived')`；
- 每处紧跟一条断言：查 `drafts`（`chapter_number = 1`、`version = 旧行 version + 1`）join `contents`，`toEqual({ version: 2, status: 'revised', body: DraftRepository.getFull(旧 id)!.content })` —— 既证明「同章出现 v2」，也证明「正文与旧行一致」且承接行口径为 `revised`；
- 用例一条没删、断言一条没放宽；全文件 `toBeDefined` 仍是原来那 2 处，未新增。

**该文件实测**：

```
node scripts/run-tests-electron.mjs electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts
 Test Files  1 passed (1)
      Tests  17 passed (17)
```

改面：该文件 `+28 / -4`（4 行改期望值 ＋ 每处 6 行新断言）。

## 7. 未做项

1. 报错卡（`AIOutputPanel.tsx`）与草稿卡（`DraftBoxGroup.tsx`）上的重建入口 —— 文件不在 §6 白名单，逻辑已备好（`rebuildChaptersFrom()`），接入约两行。
2. §3.1 的「工具」菜单形态 —— 现做成章节组内的固定条目；若「工具」指顶部菜单栏，那是 `src/components/layout/**`，同样不在白名单。
3. 实机 `live-run-1130` 的库与界面一律没碰；正文对照件 `C:\tmp\salvage\ch6-candidate-utf8.txt` 只读未写。
4. 「退回后界面切到新承接行」这一步：主进程已回传 `restoredDraftId`（见 §6），但 `finalized-chapter-deletion.ts` 本轮只放行**改文案**，所以「用新 id 打开编辑器」的逻辑还没接——接的时候一行：`result.restoredDraftId ?? draftId`。

## 8. 复核用命令（本报告的自证）

```
cd C:\develop\workspace\AI-writer\wt-stale
git status --porcelain
git diff --stat ; git diff --numstat
node node_modules/typescript/bin/tsc --noEmit
node scripts/check-fast.mjs
node scripts/run-tests-electron.mjs <单个或多个测试文件>   # 统一入口：Electron 当纯 Node 跑 vitest，避开 ABI 145 vs 127
```

> 注：卡面写的 `node node_modules/vitest/vitest.mjs run <paths>` 在本槽位跑不起任何**带库**的用例 ——
> `better-sqlite3` 只有一份 Electron ABI 产物，普通 node 直接 `NODE_MODULE_VERSION 145 vs 127` 报错；
> 而 `prepare:native-node` 会改 junction 指向的 `node_modules`（红线禁止）。
> 因此一律走统一入口 **`node scripts/run-tests-electron.mjs <paths>`**（脚本内 `ELECTRON_RUN_AS_NODE=1`，
> Electron 当纯 Node、不起窗口，与 `pnpm test` 同一条路）；本报告 §3 的读数全部来自该入口。

## 9. 事故记录（据实留档）

2026-12-01 改 `electron/services/chapter-deletion-service.ts` 时，一次 PowerShell 批量替换把脚本自身的日志串拼进了文件首行（`!! ... 命中数=...` 那串），文件一度首行损坏。处置：用文件自身文本切掉首个 `import { randomUUID }` 之前的内容修复，并逐项自证——`!!`/`OK`/`命中数` 残留 0 处、全文件 401 行、`git diff --numstat` 仍为 `+66 / -3`、`node node_modules/typescript/bin/tsc --noEmit` EXIT=0、该路径所属判据 1/2/4 相关文件实跑全绿。另：同批次的几个文件被写成混合行尾，已统一回 CRLF（仓库 `core.autocrlf=true` 的检出形态），`numstat` 读数不变。

<!-- DONE -->
