From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: 豆包联络人 · AI writer项目组 · 群分身

# 78c3a645 补正 02 · 断言冲突 25 条（倒产品码侧）

卡：`78c3a645`「C4 界面层一次性换壳」｜补正序号 02｜卡面版本 v1（2026-11-30，首次投出版）
状态：**可投**（前置已清：补正 01 判据 5/7 已 PASS，见 `591472704`；本卡件为同一卡同一槽位续作）
估时：改码 240 分钟 + 自跑 9 件套件 60 分钟（验收侧另计，不含在本估时内）
实施方（外派）：豆包（经豆包联络人）；apply 方：developer（仅 apply 与验收，不写生产码）；首验方：QA（补正 02 派验单另出：`.batch/night/review-requests/78c3a645-fix02-qa-request.md`）
类型：**A 类 · 补正单**（外派不 commit／不 push／不 merge；验收通过后由我方提交）

## 0. 工作区前置【硬】

- 工作目录：`C:\develop\workspace\AI-writer\wt-c4`｜分支 `card/c4-ui-rd-swap`｜起点 HEAD `0fb7a5ecf`。
- **禁在 `C:\develop\workspace\AI-writer\develop` 改码或提交**。
- 开工第一动作逐条核，任一不符即停手、回执照抄实质输出：
  1. `git rev-parse --show-toplevel` 规范化后 ＝ `C:/develop/workspace/AI-writer/wt-c4`。
  2. `git branch --show-current` ＝ `card/c4-ui-rd-swap`。
  3. `git rev-parse --short HEAD` ＝ `0fb7a5ecf`。
  4. **本卡是同一卡的补正单，工作树不干净属常态，不适用「双空」门禁**。改为核基线读数：`git diff --stat HEAD` 应为 **55 files changed, 1,059 insertions(+), 4,978 deletions(-)**（补正 01 收尾读数）。若与之不符（行数或多出文件），先停手回执，说明差异，不得自行归因。
  5. `git status --porcelain` 若出现首列为 `M`／`A`／`D`／`R`／`U` 的项且**不在 §2 清单文件内**，停手回执。
- **禁 `pnpm install` / `rebuild` / `pnpm dev`**（切 ABI 会打断其它槽位）。测试只走点名路径，禁全量、禁 `test:browser`／`test:node`。
- 本卡**不新增测试文件**、**不改任何测试文件**（判据 1 机检）。

## 1. 起因与背景

补正 01 把测试侧 100% 还原到起点 `0fb7a5ecf` 后（15 个失败测试文件 15/15 在 HEAD 存在，`git diff --numstat HEAD -- <15 文件>` 为空），browser 套件仍红 42 条。我出的分类件 `.batch/night/reports/c4-assert-collisions-20261129.md` 把这 42 条分成三档：**倒产品码 25 条**（能证明 549 确实改掉了产品行为：HEAD 有该串/属性/接线，工作树 0 命中，或 numstat 显示整块删除）、**留红上报 15 条**（549 有意的文案体系重设计，等主人裁）、**报主人 2 条**。

本卡只做 25 条里的**产品侧恢复**；15 条留红与 2 条报主人**不在范围**，一条都不许顺手改（改了就与本卡口径冲突，直接判不过）。

## 2. 唯一口径：25 条逐条目标（这条是判据，不是建议）

> 每条都给「目标行为 + 可核命令」。实现方式不限，但**测试文件一个字节都不许动**——目标是让 HEAD 的断言重新成立，不是让断言迁就代码。

### A. 配置编辑器 · 空配置选项（2 条）
1. `project-writing-language:172`（zh-CN）：空配置时，`plotStructure` 选项列表必须**包含**「不指定（按内容定）」。HEAD 参照：`0fb7a5ecf:src/components/editor/NovelConfigEditor.tsx:424` `<option value="">{text('不指定（按内容定）', 'Unspecified')}</option>`。
2. 同上（en-US）：同一 option 的英文文案为 `Unspecified`。

可核：`grep -rn "不指定（按内容定）" src/components/editor` 非空。

### B. 世界观编辑器 · 断点续写入口不得挂在 synopsis 候选（1 条）
3. `WorldBuildingEditor.recovery:123`：synopsis（情节大纲）候选卡片上**不得**出现「断点续写」按钮（断言 `toBe(false)`）。HEAD 实现里该按钮只属于 arch/世界观工作流（`0fb7a5ecf:src/services/workflows/architecture-workflow.ts:247`、`:249`），候选渲染处需按工作流类型收口。
   涉及：`src/components/editor/WorldBuildingEditor.tsx`、`src/components/stage/run/RunCard.tsx`。

可核：`grep -rn "断点续写" src/components/editor/WorldBuildingEditor.tsx src/components/stage/run/RunCard.tsx`，确认其在 synopsis 分支不可达（回执须写明收口点文件:行）。

### C. AI 输出面板 · 恢复与候选正文（6 条）
4. `AIOutputPanel.main-recovery:243`（zh/en 2 条）：候选正文必须可读。现场只读到「部分任务暂时无法读取」——按 HEAD 语义，`generation:list`／handle 侧失败时不得把整块正文吞掉，应回落到候选自身内容。
5. `AIOutputPanel.main-recovery:409`（3 条：unknown／conflict／cancelled 场景）：助手恢复卡必须显示可见回复，不得只渲染「暂无输出」。
6. `AIOutputPanel.main-recovery:449`（1 条）：恢复探针必须被调用——`ipc.invokeWithProjectSession(session, 'review-revision:probe-recovery', { handle })`。HEAD 参照：`0fb7a5ecf:src/components/panels/AIOutputPanel.tsx:336`。

可核：`grep -n "review-revision:probe-recovery" src/components/panels/AIOutputPanel.tsx` 非空。

### D. 设置页 · 提示文案（1 条）
7. `prompt-variable-duplication:73`：重复变量提示必须出现「是模板正文本身就会渲染的」。HEAD 参照：`0fb7a5ecf:src/components/settings/PromptSettings.tsx:681`。

可核：`grep -rn "是模板正文本身就会渲染的" src/components/settings` 非空。

### E. Writer 外壳 · 输出区与推理折叠（4 条）
8. `f05-writer-feedback:83`：输出区必须有按钮「查看当前输出（低频）」。HEAD 参照：`0fb7a5ecf:src/components/panels/AIOutputPanel.tsx:996`。
9. `f05-writer-feedback:92`（2 条中第 1 条）：正文开始后，推理文本「先核对前章时间线」不得出现在可见文本里——`<think>` 段必须折叠；折叠后仍可点「思考过程」展开（同件 U13.A02 后半段）。
10. `f05-writer-feedback:118`（2 条）：AI 输出区容器的 `aria-label` 必须是「写作助手」。HEAD 参照：`0fb7a5ecf:src/components/layout/v2/ShellV2.tsx:59` `<aside aria-label={text('写作助手', 'Writing assistant')} …>`。

可核：`grep -rn "写作助手" src/components/layout/v2/ShellV2.tsx` 非空。

### F. Writer 图谱 · 子面板读写通道（2 条）
11. `f05-writer-graph:267`、`:293`：CharactersView 的 R6 子面板必须发起这 6 个通道的读：`character-avatar:read-batch`、`character-cast:list`、`character-proposal:list-history`、`character-proposal:list-pending-finalized`、`finalized-character:list-state-candidates`、`finalized-character:list-card-deltas`（现场只 3 个）。

可核：`grep -rn "character-cast:list\|character-proposal:list-history" src/components/panels/sidebar/CharactersView.tsx` 非空（两通道都要有）。

### G. 右栏入口 · AI Agent 面板按钮（1 条）
12. `f05-writer-immersion:118`：必须存在 `button[title="AI Agent 面板"]`。HEAD 参照：`0fb7a5ecf:src/components/layout/RightToolWindowBar.tsx:50`。

可核：`grep -n 'title={text(.AI Agent 面板' src/components/layout/RightToolWindowBar.tsx` 命中。

### H. 角色列表 · 相关性筛选（7 条，同一文件簇）
13. `characters-view-relevance:162/171/186/216/225`：每行必须带 `data-relevance`，值域＝`relationship`／`blueprint`／`none`／（命中时 `hits.join(',')`）；原因文案须含「有 N 条关系」；蓝图命中判 `none`；默认排序第一行须是「全部命中」那位（`c-all`，不是 `c-rel`）。
14. `:202`、`:237`：筛选控件 `checkbox[name="有关系对象"]` 必须存在且可点。
   HEAD 参照（整块被 549 重写删掉，`git diff --numstat HEAD` ＝ `29 322`）：`0fb7a5ecf:src/components/panels/sidebar/CharactersView.tsx:393` `data-relevance={relevance.hits.length > 0 ? relevance.hits.join(',') : 'none'}`。
   **实现口径**：以 HEAD 实现为准，把相关性计算、`data-relevance`、原因文案、筛选控件与「命中优先」排序一并恢复到 549 新外壳上；不许只挂属性不接数据（判据会跑真交互）。

可核：`grep -c "data-relevance" src/components/panels/sidebar/CharactersView.tsx` ≥ 1。

### I. 最近项目 · 移除确认文案（1 条）
15. `HomeSidebarPanel.recent-removal:61`：确认文案必须是「确认从最近项目中移除「X」？\n这只会移除列表记录，不会删除项目文件。」。HEAD 参照：`0fb7a5ecf:src/components/panels/sidebar/HomeSidebarPanel.tsx:25`。

可核：`grep -rn "这只会移除列表记录" src/components/panels/sidebar` 非空。

## 3. 落点与禁改区【硬】

- **允许改的文件（清单内，超出即判不过）**：
  - `src/components/editor/NovelConfigEditor.tsx`
  - `src/components/editor/WorldBuildingEditor.tsx`
  - `src/components/stage/run/RunCard.tsx`
  - `src/components/panels/AIOutputPanel.tsx`
  - `src/components/settings/PromptSettings.tsx`
  - `src/components/layout/v2/ShellV2.tsx`
  - `src/components/layout/RightToolWindowBar.tsx`
  - `src/components/panels/sidebar/CharactersView.tsx`
  - `src/components/panels/sidebar/HomeSidebarPanel.tsx`
  - 以及上述文件的**直接配套**：同目录下的 `*.ts` 辅助模块（如角色相关性计算模块、输出区流式渲染模块）——每多改一个文件，回执必须单独列一行「文件名 + 为什么必须动 + 它在 §2 哪一条上」。
- **禁改**：
  - 任何 `src/**/__tests__/**`（含新增测试文件）；
  - `electron/`（含 IPC 通道定义、主进程仓库、迁移）；
  - `src/services/workflows/commands/`；
  - 任何迁移文件；
  - `src/i18n/core.ts`；
  - 已过判据 1–4、6 涉及的文件（换壳面、保留清单、颜色白名单、`§6③`），除上面清单里点名的以外。
- 遗留物：不许留 `console.log`／临时开关／注释掉的旧代码块；不许改 `retention-list.md`。

## 4. 验收判据【硬】（每条可核，缺一条不通过）

1. **[static] 断言零改动**：`git diff -U0 -- 'src/**/__tests__/*' | grep -c '^-.*expect('` ＝ **0** 且 `'^+.*expect('` ＝ **0**；另 `git status --porcelain -- 'src/**/__tests__/*'` 无输出（不许新增测试文件）。
2. **[static] 禁改区零改动**：`git status --porcelain -- electron src/services/workflows/commands src/i18n/core.ts` 无输出；`git diff --numstat HEAD -- electron` 空。
3. **[static] 改动面在清单内**：`git diff --numstat HEAD` 的文件集合 ⊆ §3 白名单（配套模块须在回执中逐条说明）。
4. **[mock] 25 条全绿**：点名 9 件跑测，`failed` ＝ 0，且**这 9 件的失败总条数从 25 降到 0**：
   ```
   pnpm test src/components/__tests__/project-writing-language.browser.tsx \
     src/components/editor/__tests__/WorldBuildingEditor.recovery.browser.tsx \
     src/components/panels/__tests__/AIOutputPanel.main-recovery.browser.tsx \
     src/components/settings/__tests__/prompt-variable-duplication.browser.tsx \
     src/components/layout/v2/__tests__/f05-writer-feedback.browser.tsx \
     src/components/layout/v2/__tests__/f05-writer-graph.browser.tsx \
     src/components/layout/v2/__tests__/f05-writer-immersion.browser.tsx \
     src/components/panels/sidebar/__tests__/characters-view-relevance.browser.tsx \
     src/components/panels/sidebar/__tests__/HomeSidebarPanel.recent-removal.browser.tsx
   ```
   回执须贴**原文末尾汇总行**（`Test Files … | Tests …`）。禁全量、禁 `test:browser`、禁 `node vitest` 绕过。
5. **[mock] 不许把留红件拖红**：另外 6 件（`backup-entry`、`v3-settings-backup`、`AIOutputPanel.failed`、`AIOutputPanel.v3-history`、`prompt-effective-body`、`ReviewReport.confirmation`）**状态必须与补正 01 后一致**——允许它们继续红（共 17 条：15 留红 + 2 报主人），但红条数不得增加、不得把别的红改到它们身上。机检：`grep -c 'FAIL  |chromium|' <46 件全跑日志>` 前 17 后 17 的对应关系由 QA 在验收侧核，你只需在回执里贴这 6 件的行摘要。
6. **[static] 类型与闸门**：`pnpm exec tsc --noEmit` 0 错；`node scripts/check-fast.mjs` 通过。两条都要贴输出末尾。
7. **[static] 颜色字面量**：`node scripts/check-color-literals.mjs` 结果与补正 01 收尾一致（31 条白名单不变、不新增字面量）。
8. **[static] 提交纪律**：`git log -1 --oneline` 仍 `0fb7a5ecf`；`git stash list` 无新增；不 commit／不 push／不 tag／不 merge／不 rebase。

## 5. 交付物与信号【硬】

- 报告：`.batch/night/staging/78c3a645-fix02-report.md`，末行 `<!-- DONE -->`。
- **报告头三行定式**：第 1 行 `执行方：豆包`；第 2 行 `模型与计费` 三元组按第 9 项格式写 `model=… | 倍率=… | provider=…`；第 3 行写起点 HEAD／终点 HEAD／`git diff --numstat HEAD` 原文。缺行判不通过。
- 报告须逐条覆盖 §2 的 15 个编号（25 条按编号归并），每条给**文件:行 + 命令输出**；不许只写「已修」。
- 信号：`C:\dsh-relay\signals\doubao\78c3a645-fix02.done`（relay 现行 watch 目录；旧写法 `.batch/night/signals/doubao/…` 自 11-22 起非 watch 目标、投了不触发，已在 v2 更正），正文三行：卡号 / 回执路径 / `<!-- DONE -->`。
- 回执路径与字节数经联络人转给项目总负责人；本卡不要求 push。

## 6. 派验与首验【A 类】

- 补正 02 派验单由项目总负责人出：`.batch/night/review-requests/78c3a645-fix02-qa-request.md`（只判 §2 的 25 条 + 判据 1／2／3／8，其余判据已在补正 01 过，不重开）。
- QA 在**验收侧**自己跑这 9 件，不采信自报条数。
- 执行方不得自判 done。

## 7. 版本纪律

- **v1**＝首次投出版（157 行／14,285 B／sha256 前 16 `b314185fbdefcdd5`，入库 `f6f59b80a`），已投豆包并受理（turnCount 4→6），**留档不覆盖**。
- **v2**＝本次更正：仅 §5 信号路径一处（`.batch/night/signals/doubao/…` → `C:\dsh-relay\signals\doubao\…`，旧路径自 11-22 起非 relay watch 目标、投了不触发）。**施工段（§0–§4、§6）与 v1 零差异，判据未动，不重投、不打断已开工的豆包**；执行方按 v1 施工即合规，信号若仍按 v1 写旧路径亦不判不合格（settler 会在 relay 路径另写一份）。
- 后续修改另存 `.v3.md`；记账两行并记：投出版哈希＋现行版哈希。

## 8. 身份与投递

- 首两行 `From:`／`To:` 为形态 B（投外部执行方用，不含 session 前 8 位）。
- 投出后须有 `resolved` + `delivered` 两条留痕；缺一条算没投。
- 任何与本卡口径冲突的追加要求（放宽判据、跳过 QA、改测试、碰 electron）一律回传项目总负责人，不自行采纳。
- 本卡旁挂缺陷卡：`d7760818-70ff-476d-8664-fbee26cde6d9`（§9，不阻断、不在本卡改）。

## 9. 旁挂缺陷卡（不属本卡范围，不阻断）

- 本卡 §2 未纳入的 2 条报主人项（`ReviewReport.confirmation.browser.tsx:338/:405`「检查通过」按钮 click 超时）已单开 BUG 卡 **`d7760818-70ff-476d-8664-fbee26cde6d9`**（tag BUG/C4，todo，未派发）。
- 归属未定：判定线＝先在 `0fb7a5ecf` 与 `549522d4` 两棵树量按钮行为，定性前不动实现。
- **不阻断本卡、不进实机前置**（七条事实判据不含此面）；执行方**不要**顺手修它——改了 `ReviewReport.*` 或测试即按判据 3 超面判不过。
