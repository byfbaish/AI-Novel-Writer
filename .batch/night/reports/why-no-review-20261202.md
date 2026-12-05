# 实机章节为什么没走审稿链（reviews = 0）

- 取证时间：2026-12-02 23:4x（本地 UTC+8）
- 范围：只读。代码在 `C:\develop\workspace\AI-writer\develop`（未改、未提交）；库用副本 `C:\tmp\w8-live\project.db`（源：`live-run-1130\收破烂后，我靠旧物记忆成了首富（实机-1130）\.ai-novel\project.db`，6,574,080 B，mtime 12-02 15:52）。
- 库内时间戳均为 UTC（SQLite `datetime('now')`），本文正文换算为本地 UTC+8，表格给原文。

## 结论（三行）

1. **定稿没有任何审稿前置校验**：全仓找不到「必须先有一条通过的 review 才能定稿」这类判断；定稿只校验项目会话、快照路径与正文非空，然后走原子提交。
2. **那批章节实际路径是「写稿 →（第 4 章修稿一次）→ 直接定稿」**：库内 7 章全部 `finalized`，而 `reviews`／`review_cycles`／`review_findings` 全为 0，`generation_roots` 里也没有一次 `review` 操作；审稿一次都没跑。
3. **两者都有**：单章定稿按钮不设门槛、也不提示（判定为「流程没接上 / 漏校验」）；批量「自动定稿」则在 UI 里明写会跳过审稿（判定为「设计如此」）。

---

## 一、定稿的前置条件到底是什么

### 1.1 定稿命令：只校验会话、快照、正文非空

`src/services/workflows/commands/finalize-chapter.command.ts:883-922`（`FinalizeChapterCommand.execute`）：

```ts
async execute({ context, callbacks }: CommandExecuteParams): Promise<void> {
  const projectSession = requireWorkflowProjectSession(context)
  const project = useProjectStore.getState().currentProject
  if (!project) throw new Error(uiText('未打开项目', 'No project is open.'))
  if (!sameProjectSessionContext(projectSession, projectSessionContextFromProject(project))) {
    throw new Error(uiText('项目已切换，已停止对原项目的定稿操作', ...))
  }
  ...
  const snapshot = this.params.snapshot ?? await this.createBatchSnapshot(context, project.path)
  if (snapshot.projectPath !== project.path) throw new Error(uiText('定稿快照属于已切换的项目会话', ...))
  const refinedDraftText = snapshot.content
  if (!refinedDraftText) throw new Error(uiText('没有定稿内容', 'There is no content to finalize.'))
  this.assertNotCancelled(context)
  const commit = await commitFinalizationSnapshot(snapshot)   // :916
```

**全文没有读取 `reviews` / `review_cycles`，也没有判断草稿状态是不是 `reviewed`。** 唯一的「内容门槛」是正文非空。

### 1.2 主进程提交：只校验草稿存在、章号一致、未定稿

`electron/repositories/finalization-repository.ts:295-309`（`FinalizationRepository.commit`）：

```ts
const draft = db.prepare(`SELECT id, chapter_number, status, content_id FROM drafts WHERE id = ?`)...
if (!draft) throw new Error(`草稿不存在：${input.draftId}`)            // :303
if (draft.chapter_number !== input.chapterNumber) throw new Error('草稿与定稿章节不匹配')  // :304-306
if (draft.status === 'finalized') throw new Error('草稿已定稿但缺少可恢复发布记录')       // :307-309
```

随后 `:334` / `:340` 直接 `SET status = 'finalized'`。**同样没有 review 检查。**

IPC 入口：`electron/controllers/finalization-controller.ts:44` `ipcMain.handle('finalization:commit', ...)`，同样只做错误包装（`:76`），没有额外前置。

### 1.3 定稿工作流是「单步」，不存在「先审稿」的步骤依赖

`src/services/workflows/chapter-workflow.ts:426-475`（`createFinalizeWorkflow`）：

```ts
return {
  type: 'chapter_creation',
  title: localize(uiLocale, `第 ${n} 章 · 定稿`, ...),
  steps: [
    { name: localize(uiLocale, '定稿', 'Finalize chapter'),
      executor: async (step, context, callbacks) => {
        const { FinalizeChapterCommand } = await import('./commands/finalize-chapter.command')
        const cmd = new FinalizeChapterCommand({ draftPath, draftContent, chapterNumber, chapterInfo, snapshot })
        return cmd.execute({ step, context, callbacks })      // :452-460
      } },
  ],
```

只有一个 step，`review` 不在链路里。

### 1.4 反证：只有一条路能写 `finalized`

`electron/repositories/draft-repository.ts:453-464`（`updateStatus`）：

```ts
if (meta.status === 'finalized' && status !== 'finalized') {
  throw new Error('已定稿正文为不可变事实；如需再编辑，请创建新草稿或处理定稿冲突')   // :459-461
}
if (meta.status !== 'finalized' && status === 'finalized') {
  throw new Error('定稿必须通过原子定稿提交，不能单独更新草稿状态')                  // :462-464
}
```

即：`db:draft-update-status` **不能**把草稿改成 `finalized`。这排除了「状态被单独改成定稿」的旁路，也反证定稿只能走 1.2 的原子提交。

### 1.5 顺带核到的另一个前置（与本题无关，但必须区分）

`src/services/workflow-guards.ts:219-232`（`guardChapterWriting`）确实要求「第 N 章写稿前，第 N-1 章已定稿」：

```ts
if (targetChapterNumber && targetChapterNumber > 1) {
  const prevDraftMeta = await ipc.invokeWithProjectSession(projectSession, 'db:draft-get-finalized', prevChapter, projectPath)
  if (!prevDraftMeta) {
    return { ok: false, message: localize(uiLocale, `上下文缺失：第 ${prevChapter} 章尚未定稿！...`) }   // :226-231
  }
```

这是**写下一章**的门槛，不是**定稿本章**的门槛。所以「流程能往前推」与「本章有没有审稿」是两件事——这正是本批章节能一路写到第 7 章的原因。

---

## 二、那批章节实际走了哪条路径

### 2.1 库内硬事实（只读副本）

| 项 | 值 |
|---|---|
| `drafts` | 7 行，全部 `status='finalized'`，`version=1`，`source='write'` |
| `reviews` | **0 行** |
| `review_cycles` | **0 行** |
| `review_findings` | **0 行** |
| `revisions` | 1 行（`base_draft_id=4`，`revision_type='refine'`，`status='merged'`，`source_draft_status='revised'`，`2026-11-30 17:43:17`→`17:51:53`） |
| `finalization_outbox` | 7 行，`publication_status='published'` |
| `post_process_runs` | 7 行，`trigger_source_type='chapter_finalize'`，`all_critical_passed=1` |

### 2.2 `generation_roots` 按操作分组（全库）

```
generate-core-seed 1 | generate-plot-outline 3 | chapter-blueprint-directory 2
chapter-draft 5 | finalized-chapter-notes 9 | batch-chapters 7 | refine-draft 1
```

**`review` 操作：0 次。** 结论：本库从未启动过审稿工作流。

### 2.3 每章路径与时间线（本地 UTC+8，括号内为库内 UTC 原文）

| 章 | 草稿生成（created_at） | 定稿（outbox.created_at） | 中间态 | 生成入口 |
|---|---|---|---|---|
| 1 | 12-01 00:23:55（11-30 16:23:55） | 12-01 02:10:35（18:10:35） | 无 revised / reviewed | `chapter-draft` 单章（root `c7a57705`） |
| 2 | 12-01 00:40:44（16:40:44） | 12-01 00:44:17（16:44:17） | 无 | `chapter-draft` 单章（`d3813bbf`） |
| 3 | 12-01 01:00:45（17:00:45） | 12-01 01:03:23（17:03:23） | 无 | `chapter-draft` 单章（`4d90a458`） |
| 4 | 12-01 01:25:33（17:25:33） | 12-01 01:59:23（17:59:23） | **revised**（01:43:17–01:51:53） | `batch-chapters`（`f24f5851`，mode `draft_review`，range 4–5） |
| 5 | 12-01 01:31:13（17:31:13） | 12-01 01:34:21（17:34:21） | 无 | 同上批 |
| 6 | 12-01 02:49:00（18:49:00） | 12-01 02:57:11（18:57:11） | 无 | `batch-chapters`（`9dc41f2f`，mode `draft_review`，range 6–7） |
| 7 | 12-01 02:51:52（18:51:52） | 12-01 03:09:55（19:09:55） | 无 | 同上批 |

### 2.4 关键推断：批量是「草稿待审」模式，定稿是另外的动作

`generation_runs.binding_json` 里两批的 `batchIntent` 原文：

```json
"batchIntent": {"mode": "draft_review", "range": {"startChapter": 4, "endChapter": 5}, "targetUnits": 2500}
"batchIntent": {"mode": "draft_review", "range": {"startChapter": 6, "endChapter": 7}, "targetUnits": 2500}
```

而 `draft_review` 分支在生成草稿后**直接 return，不定稿**——`src/services/workflows/batch-chapter-workflow.ts:280-299`：

```ts
if (completionMode === 'draft_review') {
  ...
  callbacks.setProgress(100)
  return localeText(uiLocale,
    `第${chapterNumber}章草稿已生成并保存，等待审稿。`,
    `Chapter ${chapterNumber} draft was generated and saved for review.`)   // :294-298
}
```

对照表里 ch4/5/6/7 的草稿生成时间落在批次的运行窗口内，而定稿时间比草稿晚 3 分钟到 18 分钟不等、且不在批次运行窗口内 ⇒ **这四章是批次出草稿之后，被单独执行「定稿」的**（推断，依据：批次模式为 `draft_review` + 定稿时间戳晚于批次 run 时间）。第 4 章中间还有一次 `refine`，与「批完草稿→人修→定稿」一致。

**一处未解的矛盾（标「未验证」）**：第 2 章 `source_dependencies` 指向第 1 章的 `finalizationId: c0064dfc-...`，而该 finalization 在 `finalization_outbox.created_at` 上是 18:10:35（本地 02:10），晚于第 2 章创建时间（16:40:44）。两者不可能同时为真。最可能的解释是第 1 章曾先定稿（让第 2、3 章能过 `guardChapterWriting`），后来被退回/重跑后才留下 18:10 这条记录；但 `finalizationId` 本应随之改变，故该解释**未被证实**。这条不影响主结论（有没有审稿），但影响「第 1 章到底定稿过几次」。

---

## 三、所有能把章状态推到「已定稿」的代码路径

| # | 路径 | 位置 | 是否过审稿 | 备注 |
|---|---|---|---|---|
| 1 | 原子定稿提交 `FinalizationRepository.commit` | `electron/repositories/finalization-repository.ts:280-378`（`SET status='finalized'` 在 `:334`/`:340`） | 否 | 唯一常规定稿通道，IPC `finalization:commit`（`electron/controllers/finalization-controller.ts:44`） |
| 1a | └ 单章「定稿」按钮 | `src/components/editor/DraftEditor.tsx:359-422` → `createFinalizeWorkflow`（`chapter-workflow.ts:426-475`） | 否 | 按钮 `disabled` 条件只有 `isChapterBusy \|\| !!finalizationConflict \|\| finalizationPending`（`:804`），与审稿无关 |
| 1b | └ 批量「自动定稿」 | `src/services/workflows/batch-chapter-workflow.ts:338-346` | 否（明示跳过） | 仅 `auto_finalize` 模式；本批用的是 `draft_review`，未走这条 |
| 1c | └ agent 工具 `start_workflow(finalize)` | `src/services/agent/tools/start-workflow.tool.ts:21,50` → `launchCreativeWorkflow` | 否 | 与 1a 同一条命令 |
| 2 | 作者原稿导入 | `electron/repositories/finalized-draft-import-repository.ts:441`（`VALUES (?, ?, 'finalized', 'write', ?, ?)`）；`src/shared/author-manuscript-import.ts:26` `targetStatus: 'finalized'` | 否 | 导入即定稿；本库无 `finalized_draft_import_operations` 记录，本批**不是**这条路 |
| 3 | 状态单改 | `electron/repositories/draft-repository.ts:453-464` | — | **被显式拒绝**（`:462-464`），不是旁路 |
| 4 | 整库导入/恢复 | `electron/services/legacy-project-copy-import.ts`、`project-restore-service` | — | 项目级搬迁，不是「章节动作」，列出仅供穷举完整 |

**能推出「已定稿」的代码路径实际只有 1（原子提交，含 1a/1b/1c 三个入口）和 2（导入）。** 本批 7 章全部属于 1a（批量只负责出草稿，见 §2.4）。

---

## 四、旁路是设计如此，还是缺陷

**两条并存，性质不同：**

1. **批量的「自动定稿」＝设计如此，且已明示。**
   `src/components/dialogs/BatchChapterCreationDialog.tsx:457`：
   > 「自动定稿会跳过逐章审稿确认，并把章节提交为只读正文；同时发布实体稿并运行角色与连续性后处理。」
   用户在启动前会看到这句并二次确认（`:462`、`:524-525`）。这条不是缺陷。

2. **单章「定稿」按钮没有任何门槛也没有提示＝流程没接上（漏校验）。**
   - `DraftEditor.tsx:359-422` 的 `doFinalize()` 只弹一次「确定要将第 N 章定稿吗？」，不检查 `reviews`、也不检查草稿是否审过；
   - 同一工具栏只有一行**建议**文案 `:761-773`「顺序：修稿 › 审稿 › 定稿」，性质和 placeholder 一样，不拦人；
   - 状态机里定义了 `reviewed`（`src/shared/draft-status.ts:7`），但全仓 `src/` 内**没有任何代码把草稿置为 `reviewed`**（grep 只有类型定义、测试与 `review-revision-command.ts:132` 的白名单校验），说明「审稿完成」这个状态从来没被写入过，链条在状态层面就是断的。
   - 结果就是：`定稿` 与 `审稿` 在代码里是两条平行、互不依赖的动作，先点哪个都行。

**判定：本批 `reviews=0` 的直接原因是「单章定稿无审稿门槛」（第 2 条），不是批量自动定稿。**

---

## 五、审稿链现在有哪些维度（K3 复核）

出处：`src/services/builtin-prompt-templates.ts:1479-1489`（模板 `review_chapter` 的【检查维度】）：

| # | 维度名 | 行号 | 管什么 |
|---|---|---|---|
| 1 | 剧情连贯性 | `:1481` | 与前文/全局摘要矛盾、前后自相矛盾 |
| 2 | 因果与动机 | `:1482` | 行动条件、因果衔接、人物动机断裂 |
| 3 | 角色状态 | `:1483` | 行为、能力、**位置**、情感与角色状态档案一致 |
| 4 | 前后章节串联 | `:1484` | 与前情、伏笔、悬念的衔接矛盾或因果断裂 |
| 5 | 当章明确必需目标 | `:1485` | 按冻结目标与 `goalReviews` 合同核对 |
| 6 | 前情复述 | `:1486` | 完整重述旧事件而无新推进 |
| 7 | 序数与全称断言 | `:1487` | 「第一次/唯一/每次」等主张须独立复核 |
| 8 | 时间与日序 | `:1488` | 日期、相对时间、时段与历法可推导 |
| 9 | 计量口径 | `:1489` | 可计量资源/货币/薪酬/价格的**结算周期与数额**一致 |

另有 `review_focus`（`:1455`、`:1492-1493`）可由作者追加重点维度，但那是运行时入参，不是固定维度。

**有没有「物件状态 / 逻辑自洽」这一维？**
- **没有独立的「物件状态」维度。** 第 3 维只列了「行为、能力、位置、情感」，不含道具/物件的持有、损坏、位置与材质状态。
- 「逻辑自洽」被拆散在第 1、2、4 维里（矛盾、因果断裂），但都不是以「物件状态连续性」为检查对象。
- 所以「碗的材质/计价品类」这类硬伤，只能靠第 1 维的宽口径「前后文是否自相矛盾」兜，属于**碰运气命中**，不是定向覆盖。

### K3 复核：判「维度 9 未覆盖」对不对

**对，但要分两层说清：**

1. **库证层（K3 的原始依据）成立**：第 1 章 `reviews=0`，全库 `review_findings` 为 0 ⇒ 没有任何一条审稿记录能证明「碗按废铜称」被抓过。K3 写的是「无法证明已被覆盖」，这个措辞是准确的（不是「已证明覆盖不了」）。
2. **静态层（旁证）也成立**：第 9 维原文（`:1489`）判的是「同一项只有一个结算周期」「同一数额在两种周期下是否都成立」——是**周期×数额**的内部一致性；「瓷碗按废铜计价」是**计价品类与物件材质互斥**，不在该维度的判据面内。K3 在 `ch1-k1-report.md:63` 已把这段标为「旁证，不作结论依据」，口径正确。

结论：K3 的判断（N 取 5、维度 9 未覆盖）**复核通过**，无需改判。

---

## 六、建议（不扩面，只指方向）

1. **要堵的是单章定稿，不是批量。** 最小改动是在 `FinalizeChapterCommand` 或 `finalization:commit` 前加一条可配置的前置：本章无 `reviews` 记录时，要么拦，要么弹一次「本章未审稿，仍要定稿？」并把选择记进 `finalization_outbox`（谁批的、什么时候）。批量 `auto_finalize` 已有明示文案，可继续放行。
2. **把 `reviewed` 用起来，或者删掉。** 现在 `draft-status.ts:7` 有 `reviewed` 但无人写入，是最容易误导后来者的死状态；要么在审稿成功后置位并让定稿读它，要么从类型里删掉，别留半截。
3. **物件状态维度单列。** 若要覆盖本次那 5 条物件硬伤，第 3 维应扩成「角色状态 + 关键物件状态（持有/位置/损坏/材质）」，或新增第 10 维；靠第 1 维宽口径兜不住。
4. **第 1 章 finalization 时间线要先查清再谈复盘。** §2.4 那处矛盾（outbox 时间晚于依赖它的第 2 章）说明第 1 章可能被退回重定过；不查清就无法判断「那批稿到底定稿过几版、人审的是哪一版」。

---

## 卡点

- 第 1 章 `finalization_outbox.created_at`（18:10:35）与第 2 章 `source_dependencies` 指向同一 `finalizationId`（该章创建于 16:40:44）互斥，**未查明**。已排除：不是导入路径（无 import 记录）、不是 `draft-update-status`（被 `draft-repository.ts:462-464` 拒绝）。未取得：退回草稿/重新定稿的操作日志（`chapter_deletion_operations` 为空、无审计表）。
- 未跑真模型审稿取证（与 K3 口径一致：不花钱取证），维度覆盖结论仅来自静态读文 + 库内零记录。
- `generation_roots.action_json` 不含 `completionMode`，批次模式是从 `generation_runs.binding_json.batchIntent.mode` 读到的；两者是否始终同源**未验证**。
