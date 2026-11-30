# C4 §8 · 42 条断言冲突清单（2026-11-29）

卡：`78c3a645-8ba1-4f0f-9c1e-9da03cab9f89` C4 界面层一次性换壳 · 槽位 `C:\develop\workspace\AI-writer\wt-c4`（分支 `card/c4-ui-rd-swap`，HEAD `0fb7a5ecf`，未提交）· 源点 `549522d4`（已裁 A）。
判决人：项目总负责人（lead）｜执行方：豆包（经联络人）｜首验：QA。

## 0. 一条决定性前提（先看这条再看表）

`git cat-file -e 0fb7a5ecf:<path>` 对 15 个失败测试文件 **15/15 全部存在**；`git diff --numstat HEAD -- <15 文件>` **输出为空**（逐字节等于起点 `0fb7a5ecf`）。判据 7 的「既有断言一律还原 HEAD」已完成。

⇒ 「还原 HEAD 断言」这一动作在 42 条上**是空集**（没有一条的测试侧还留着 549 的写法）。每条只剩三选一：**倒产品码 / 留红上报 / 报主人**。

复现命令：

```bash
cd /c/develop/workspace/AI-writer/wt-c4
node -e "const a=require('./.runtime/fails42b.json');const{execSync}=require('child_process');const f=[...new Set(a.map(x=>x.file))];console.log(execSync('git diff --numstat HEAD -- '+f.map(x=>\"'\"+x+\"'\").join(' '),{encoding:'utf8'})||'(empty)')"
```

## 1. 数据来源

| 项 | 值 |
|---|---|
| 原始跑测日志 | `C:/tmp/up-c4/doubao/browser-full-fix01.txt`（620,628 B，22:09，42 个 `FAIL  |chromium|` 块） |
| 我的独立复跑 | `wt-c4/.runtime/run15.log`（116,572 B）：`Test Files 15 failed | 109 passed (124)`、`Tests 42 failed | 922 passed (964)` |
| 结构化解析 | `wt-c4/.runtime/fails42b.json`（42 条：file/line/name/exp/got），生成脚本 `.runtime/table42.mjs`、`.runtime/dump42.mjs`、`.runtime/parse42c.mjs` |
| 产品侧对照 | `git grep -c -F "<串>" 0fb7a5ecf -- src electron`（HEAD 命中数）vs `grep -rn -F "<串>" src electron \| grep -v __tests__ \| wc -l`（工作树非测试命中数） |

4 条无堆栈的块按相邻错误定位：`main-recovery:180`（refine-draft）、`main-recovery:409`（unknown/conflict）、`f05-writer-feedback:118`（U13.A03 两条）。

## 2. 判法与产出分布

- **能证明 549 确实改掉了产品行为**（HEAD 有、工作树 0；或 numstat 显示整块删除）⇒ **倒产品码**（把产品码改到满足既有断言），**25 条**。
- **549 有意的重设计/重命名/非本卡范围的产品变更**（换壳范围之外的文案体系、内置 prompt 正文）⇒ **留红上报**，交主人裁是否吸收，**15 条**。
- **证据矛盾、定不了** ⇒ **报主人**，**2 条**。

按件：`characters-view-relevance` 7 全倒｜`AIOutputPanel.main-recovery` 13＝6 倒／7 留红｜`f05-writer-feedback` 4 全倒｜`AIOutputPanel.failed` 2 留红｜`v3-history` 2 留红｜`f05-writer-graph` 2 全倒｜`ReviewReport.confirmation` 2 报主人｜`project-writing-language` 2 全倒｜`prompt-effective-body` 2 留红｜其余 6 件各 1（4 倒／2 留红）。

## 3. 42 条清单

> 「条数」列＝同一断言行上红掉的测试个数（zh/en/多场景）。断言原文按工作树实际行抄录，超 40 字以 `…` 截断，完整原文见 `fails42b.json` 的 `src` 字段。

| # | 文件:行 | 条数 | 断言原文（≤40字） | 撞的是什么 | 建议动作 |
|---|---|---|---|---|---|
| 1 | `components/__tests__/project-writing-language.browser.tsx:172` | 1 | `expect(emptyOptions.map(o => o.textContent)).toEqual(labels)`（zh-CN） | **产品意图**：549 删掉空配置选项「不指定（按内容定）」（HEAD 命中 2／工作树非测试 0） | 倒产品码 |
| 2 | 同上:172 | 1 | 同上（en-US labels） | 同上 | 倒产品码 |
| 3 | `components/backups/__tests__/backup-entry.browser.tsx:114` | 1 | `vi.waitFor(() => expect(container.querySelector('h2')?.textContent).toBe('备份与迁移'))` | **产品意图**：549 把标题改成「项目备份」（`src/components/stage/StageShell.tsx:75`、`:110`；`src/components/ui/DangerConfirm.tsx:12`） | 留红上报（改名是否有意，主人定） |
| 4 | `components/editor/__tests__/ReviewReport.confirmation.browser.tsx:338` | 1 | `page.getByRole('button', { name: /检查通过/ }).click()` | **定不了**：串还在（`src/components/editor/ReviewReport.tsx:272` `label: text('检查通过','Passed')`），但按钮 click 超时——串在、可点性丢，原因未定位 | 报主人 |
| 5 | 同上:405 | 1 | 同上 | 同上 | 报主人 |
| 6 | `components/editor/__tests__/WorldBuildingEditor.recovery.browser.tsx:123` | 1 | `expect([...container.querySelectorAll('button')].some(n => n.textContent?.includes('断点续写'))).toBe(false)` | **产品意图**：断点续写入口仍挂在 synopsis 候选上（`src/services/workflows/architecture-workflow.ts:247`、`:249`） | 倒产品码 |
| 7 | `components/panels/__tests__/AIOutputPanel.failed.browser.tsx:196` | 1 | `expect(container?.textContent).toContain('Working')` | **产品意图**：549 改「已等待 N 秒…」「V3窗口较窄…」（`src/components/run/use-review-wait.ts:24`），旧的 Working 体系不再出现 | 留红上报 |
| 8 | 同上:392 | 1 | `expect(container!.textContent).toContain('正在工作')` | **产品意图**：状态词改名，`正在工作` 全库（HEAD=5／工作树 0）已无 | 留红上报 |
| 9 | `components/panels/__tests__/AIOutputPanel.main-recovery.browser.tsx:54` | 1 | `expect(container.querySelector('[role=alert]')).toBeNull()`（zh） | **产品意图**：新面板用 alert 承载占位/提示（同件 `:409` 现场为「暂无输出」），干净场景不再无 alert | 留红上报 |
| 10 | 同上:54 | 1 | 同上（en） | 同上 | 留红上报 |
| 11 | 同上:140 | 1 | `toContain(batchLayer)`＝「本批已停止：后续单元不再执行，需从第3章重新发起本批。」 | **产品意图**：549 改为「批次来源已变化，不能继续此批次。请从当前正文发起新任务。」（`src/components/run/run-recovery.ts:238`） | 留红上报 |
| 12 | 同上:140 | 1 | 同上（英文版 batchLayer） | 同上 | 留红上报 |
| 13 | 同上:180 | 3 | `toContain('来源已变化：这一稿不能保存，仍可复制。')` | **产品意图**：新面板渲染内联新句「来源已变化；候选仍可复制，不能直接保存」；旧句常量仍在 `src/shared/source-conflict-copy.ts:62`（`:63` outputInline 变体）⇒ 可低成本接线回既有常量，不必改测试 | 留红上报（若主人倾向回旧句，成本最低，接线即可） |
| 14 | 同上:243 | 2 | `toContain(content)`（候选正文必须可读） | **功能丢失**：现场只读到「部分任务暂时无法读取」，候选正文读不出 | 倒产品码 |
| 15 | 同上:409 | 3 | `toContain(visibleText)`（助手恢复卡应显示可见回复） | **功能丢失**：恢复卡只显示「暂无输出」，可见回复未渲染 | 倒产品码 |
| 16 | 同上:449 | 1 | `expect(invoke.mock.calls.some(([ch]) => ch === 'review-revision:probe-recovery'))` | **功能丢失**：恢复探针 IPC 未被调用（接线断） | 倒产品码 |
| 17 | `components/panels/__tests__/AIOutputPanel.v3-history.browser.tsx:72` | 1 | `expect(host.textContent).toContain('正在工作')` | **产品意图**：文案体系改名（同 #8） | 留红上报 |
| 18 | 同上:103 | 1 | 同上 | 同上 | 留红上报 |
| 19 | `components/settings/__tests__/prompt-effective-body.browser.tsx:82` | 1 | `expect(...).toContain(builtin.content)`（内置正文生效体） | **产品意图**：549 改了内置 prompt 正文本身——不在 UI 换壳范围，属产品内容变更 | 留红上报（须主人裁：接受新正文 or 恢复旧正文） |
| 20 | 同上:97 | 1 | `toContain(frozenBody)`＝「【旧版内置正文】依据 {{user_idea}} 生成配置。」 | 同上：冻结覆盖正文与内置正文都对不上，同一根因 | 留红上报 |
| 21 | `components/settings/__tests__/prompt-variable-duplication.browser.tsx:73` | 1 | `await expect.element(page.getByText(/是模板正文本身就会渲染的/)).toBeVisible()` | **功能/提示丢失**：该提示串 HEAD 命中 2／工作树非测试 0 | 倒产品码 |
| 22 | `components/layout/v2/__tests__/f05-writer-feedback.browser.tsx:83` | 1 | `page.getByRole('button', { name: '查看当前输出（低频）' }).click()` | **入口丢失**：按钮不存在（HEAD 命中 2／工作树非测试 0） | 倒产品码 |
| 23 | 同上:92 | 1 | `expect(host.textContent).not.toContain('先核对前章时间线')` | **功能丢失**：正文开始后推理文本仍外泄（未折叠） | 倒产品码 |
| 24 | 同上:118 | 2 | `expect(host.querySelector('[aria-label="写作助手"]')?.textContent).toContain(expected)` | **属性丢失**：写作助手 aria 标注不存在（HEAD 命中 3／工作树非测试 0） | 倒产品码 |
| 25 | `components/layout/v2/__tests__/f05-writer-graph.browser.tsx:267` | 1 | `expect(new Set(invoke.mock.calls.map(([ch]) => ch))).toEqual(new Set([...]))` | **接线丢失**：实际只调用 3 个 channel，期望 6 个 | 倒产品码 |
| 26 | 同上:293 | 1 | 同上 | 同上 | 倒产品码 |
| 27 | `components/layout/v2/__tests__/f05-writer-immersion.browser.tsx:118` | 1 | `await click('button[title="AI Agent 面板"]')` | **入口/标注丢失**：title 不存在（HEAD 命中 4／工作树非测试 1，且仅 `src/components/panels/AIPanel.tsx:7` 注释） | 倒产品码 |
| 28 | `components/layout/v2/__tests__/v3-settings-backup.browser.tsx:86` | 1 | `vi.waitFor(() => expect(host.querySelector('h2')?.textContent).toBe('备份与迁移'))` | **产品意图**：同 #3，改名为「项目备份」 | 留红上报 |
| 29 | `components/panels/sidebar/__tests__/characters-view-relevance.browser.tsx:162` | 1 | `expect(relevanceOf(RELATION_ONLY)).toBe('relationship')` | **功能整块丢失**：`data-relevance` 随 `CharactersView.tsx` 整块重写消失（HEAD `0fb7a5ecf:src/components/panels/sidebar/CharactersView.tsx:393` 有 `data-relevance={relevance.hits.length ? relevance.hits.join(',') : 'none'}`，工作树 0 命中；该文件 `git diff --numstat HEAD`＝`29 322`） | 倒产品码（重写量 322 行，建议单开卡，勿混在本卡收口） |
| 30 | 同上:171 | 1 | `expect(reasonTextOf(RELATION_ONLY)).toContain('有 3 条关系')` | 同上：关系原因文案为空 | 倒产品码（同上） |
| 31 | 同上:186 | 1 | `expect(before).toContain('有 1 条关系')` | 同上 | 倒产品码（同上） |
| 32 | 同上:202 | 1 | `page.getByRole('checkbox', { name: '有关系对象' }).click()`（超时） | 同上：相关性筛选控件缺失 | 倒产品码（同上） |
| 33 | 同上:216 | 1 | `expect(relevanceOf(BLUEPRINT_ONLY)).toBe('none')` | 同上 | 倒产品码（同上） |
| 34 | 同上:225 | 1 | `expect(rowIds()[0]).toBe(ALL_HIT)`（实际首行 `c-rel`） | 同上：「命中优先」排序丢失（测试注释 `:205` 明写此排序语义） | 倒产品码（同上） |
| 35 | 同上:237 | 1 | `page.getByRole('checkbox', { name: '有关系对象' }).click()` | 同 #32 | 倒产品码（同上） |
| 36 | `components/panels/sidebar/__tests__/HomeSidebarPanel.recent-removal.browser.tsx:61` | 1 | `await expect.element(page.getByText('这只会移除列表记录，不会删除项目文件。')).toBeVisible()` | **功能文案丢失**：确认对话框正文不在（HEAD 命中 2／工作树非测试 0；`HomeSidebarPanel.tsx` `git diff --numstat HEAD`＝`2 24`，整段删除） | 倒产品码 |

（表内 36 行覆盖 42 条：`#13`×3、`#14`×2、`#15`×3、`#24`×2 及其余单条。）

## 4. 需要主人裁决的三处（不是执行方工单）

1. **产品文案体系是否随 549 一起换**（`备份与迁移`→`项目备份`、`正在工作` 系列、`本批已停止`→`批次来源已变化`、`来源已变化：…仍可复制`→内联新句）：15 条红全部来自这一棵树。裁「一起换」＝这 15 条转成卡外说明＋允许测试红；裁「不换」＝倒回产品文案，改 5 个文件、不动测试。
2. **内置 prompt 正文变更**（#19/#20）：这不是 UI 换壳能解释的范畴，属产品内容。是否吸收由主人定。
3. **ReviewReport「检查通过」按钮不可点**（#4/#5）：串在、按钮点不到，属可能真 BUG，不是我方能按判法二选一的项。**已单开 BUG 卡 `d7760818-70ff-476d-8664-fbee26cde6d9`**（tag BUG/C4，todo，未派发；判定线＝先在 `0fb7a5ecf` 与 `549522d4` 两棵树量按钮行为，定性前不动实现）；**不阻断阶段 2、不进实机前置**，补正 02 不动它的实现。

## 5. 建议派发切分（本卡内 / 卡外）

- **本卡内（低风险、纯接线/入口）**：#1、#2、#6、#16、#21、#22、#23、#24、#25、#26、#27、#36 —— 单点补回，改动面小。
- **本卡内但需估时**：#14、#15（AIOutputPanel 恢复路径渲染，涉及新面板数据接线）。
- **卡外另开**：#29–#35（`CharactersView` 相关性整块重写，+29/−322）、#4/#5（ReviewReport 可点性）。
- **等主人裁决后再动**：#3、#7、#8、#9、#10、#11、#12、#13、#17、#18、#19、#20、#28。

## 6. 证据位

- 起点：`git -C C:/develop/workspace/AI-writer/wt-c4 log -1 --oneline` → `0fb7a5ecf`
- 测试侧已还原：`git -C ... diff --numstat HEAD -- <15 文件>` → 空
- 42 条明细：`wt-c4/.runtime/fails42b.json`（42 项）、`wt-c4/.runtime/run15.log`（42 failed / 922 passed）
- 产品侧命中数对照：本文 §3 各行「撞的是什么」列括号内的 HEAD／工作树数字（命令见 §1）
