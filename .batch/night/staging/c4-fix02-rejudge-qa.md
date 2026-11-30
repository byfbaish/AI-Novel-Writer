# C4 补正 02 · QA 复判（修订收口线：23 条倒产品码全绿 ＋ 留红件不增）

结论：PASS ｜ 产物：本文件 ｜ 判定线：admin 13:45 派单四条 ＋ 补正 02 卡 §4 判据 5／7 ＋ §8 42 条账目 ｜ 证据：下方命令原文

- 复判对象：`C:\develop\workspace\AI-writer\wt-c4`，分支 `card/c4-ui-rd-swap`，`HEAD=0fb7a5ecf18fd44101785c64d832e91e10d61b67`（未提交，判工作树）。
- 旧判词 `review-requests/78c3a645-fix02-qa.md`（「判据① 25→0 未达成 ⇒ FAIL」）按 admin 13:45 裁定**作废**，本文件重出。作废不是放宽判据：变更的是 #25／#26 的**归因**（既有红，移出倒产品码范围），判据 5／7 未动，断言零改动照旧机检。
- 执行方回执：`.batch/night/staging/78c3a645-fix02-report.md`（原件在 `wt-c4`，本判不采信其自报条数，全部在验收侧重跑）。
- 判定线以卡面 §3／§4 原文为准：`78c3a645-fix02-assert-collisions.md` §4（8 条判据）＋ 分类件 `reports/c4-assert-collisions-20261129.md`（42 条＝25 倒／15 留红／2 报主人）。

## 一、判定线 1：23 条倒产品码逐条全绿（判据 4）

命令（`wt-c4` 内，含 verbose 以便逐条对号；命令与卡面 §3 同一 runner／同一 config）：

```
$ node scripts/run-tests-electron.mjs run --config vitest.browser.config.ts \
  src/components/__tests__/project-writing-language.browser.tsx \
  src/components/editor/__tests__/WorldBuildingEditor.recovery.browser.tsx \
  src/components/panels/__tests__/AIOutputPanel.main-recovery.browser.tsx \
  src/components/settings/__tests__/prompt-variable-duplication.browser.tsx \
  src/components/layout/v2/__tests__/f05-writer-feedback.browser.tsx \
  src/components/layout/v2/__tests__/f05-writer-graph.browser.tsx \
  src/components/layout/v2/__tests__/f05-writer-immersion.browser.tsx \
  src/components/panels/sidebar/__tests__/characters-view-relevance.browser.tsx \
  src/components/panels/sidebar/__tests__/HomeSidebarPanel.recent-removal.browser.tsx

 Test Files  2 failed | 7 passed (9)
      Tests  7 failed | 58 passed (65)
   Start at  13:47:41
   Duration  20.87s
```

7 条红**全部**落在两个卡外集合（下节逐条证明），无第三条来源。23 条逐条结果：

| 分类件 # | 断言位 | 用例名（vitest 原样） | 结果 |
|---|---|---|---|
| #1 | `project-writing-language.browser.tsx:172` zh | shows empty configuration placeholders in a 'zh-CN' interface | ✓ |
| #2 | 同上 en | shows empty configuration placeholders in a 'en-US' interface | ✓ |
| #6 | `WorldBuildingEditor.recovery.browser.tsx:123` | 卷/单元模式下 synopsis 候选不给「断点续写」入口 | ✓ |
| #14（2 条） | `AIOutputPanel.main-recovery.browser.tsx:243` | 合法改稿后的生成记录与审稿同时可读，旧正文只可复制：zh-CN / en-US | ✓✓ |
| #15（3 条） | 同上 `:409` | 助手恢复卡只显示可见回复并保留 unknown / conflict / cancelled 边界 | ✓✓✓ |
| #16 | 同上 `:449` | 批量探测判定「回执已失效」的候选时静默跳过，不向面板抛错 | ✓ |
| #21 | `prompt-variable-duplication.browser.tsx:73` | warns when the guidance re-inserts a variable the template body already renders | ✓ |
| #22 | `f05-writer-feedback.browser.tsx:83` | U13.A01 Writer 输出区随工作流增量呈现正文 | ✓ |
| #23 | 同上 `:92` | U13.A02 仅收到提供商推理时显示可折叠推理区，正文开始后仍可展开 | ✓ |
| #24（2 条） | 同上 `:118` | U13.A02（同上用例内 zh/en 两处 aria-label=写作助手） | ✓✓ |
| #27 | `f05-writer-immersion.browser.tsx:118` | U07.A07/A08 沉浸进入退出，打开助手退出且未发送输入仍在 | ✓ |
| #29–#35（7 条） | `characters-view-relevance.browser.tsx:162/171/186/202/216/225/237` | J2① 三档全开…／J2③④⑤⑥ 每行只出自己那一档…／J2⑦ 三档全中…／J2② 关掉「有关系对象」…／档② 未就绪…／J2⑧ 排序两档…／J2⑧ 只标不勾… | ✓×7 |
| #36 | `HomeSidebarPanel.recent-removal.browser.tsx:61` | removes a stale recent-project record without deleting project data | ✓ |

合计 **23/23 绿**（2+1+2+3+1+1+1+1+2+1+7+1＝23）。9 件剩余的 5 条红＝留红 #11/#12（:140 zh/en，2 条）＋ #13（:180 refine-draft／refine-from-review／review-chapter，3 条），属卡面明列「留红待主人裁」，不属本轮倒产品码集合。

## 二、判定线 2：#25／#26 独立证成「既有红」

对象：`f05-writer-graph.browser.tsx:267`、`:293`，断言为**集合相等**（不是包含）：

```
expect(new Set(invoke.mock.calls.map(([channel]) => channel))).toEqual(new Set([
  'character-avatar:read-batch', 'character-cast:list', 'character-proposal:list-history',
  'character-proposal:list-pending-finalized', 'finalized-character:list-state-candidates',
  'finalized-character:list-card-deltas',
]))
```

A1 断言引入点（`-S` 追串，非自述）：

```
$ git log -1 -S "finalized-character:list-card-deltas" --format='%h %ad %s' --date=short -- src/components/layout/v2/__tests__/f05-writer-graph.browser.tsx
985c9e867 2026-11-10 fix(characters) 定稿候选面板契约硬化 + 夹具按契约补返回
```

A2 `db:` 两读引入点：

```
$ git log -1 -S "db:blueprint-character-sync-list-all" --format='%h %ad %s' --date=short -- src/components/panels/sidebar/CharactersView.tsx
34aa00008 2026-11-24 C1-a: 角色列表三档相关性筛选 + 命中原因标签 + 两档排序（卡 744f13a8）
```

A3 祖先关系：

```
$ git merge-base --is-ancestor 34aa00008 985c9e867   → exit 1（NO）
```

A4 断言/测试件在两棵树逐字相同（blob 相等，且工作树未改）：

```
$ git rev-parse 0fb7a5ecf:<f05-writer-graph> HEAD:<f05-writer-graph>
846a26cc84c29be4cc1fd2595888ae8114d61be3  846a26cc84c29be4cc1fd2595888ae8114d61be3
$ git rev-parse 0fb7a5ecf:<characters-view-relevance> HEAD:<characters-view-relevance>
e8d913e63f40efc501d8f73ac0280b7c56538d70  e8d913e63f40efc501d8f73ac0280b7c56538d70
$ git diff --stat 0fb7a5ecf -- <两件> → 空；git status --porcelain -- <两件> → 空
```

A5 起点树 `0fb7a5ecf` 的集合就是 8（6 期望 + 2 db），故断言自 11-24 起必红：

```
$ git show 0fb7a5ecf:src/components/panels/sidebar/CharactersView.tsx | sed -n '183,185p'
      const [operations, core] = await Promise.all([
        ipc.invokeWithProjectSession(projectSession, 'db:blueprint-character-sync-list-all', ...),
        ipc.invokeWithProjectSession(projectSession, 'db:project-core-get', ...),
$ git show 0fb7a5ecf:src/components/characters/FinalizedCharacterStateCandidatePanel.tsx | sed -n '37,40p'
      const [pending, deltas] = await Promise.all([
        ipc.invokeWithProjectSession(session, 'finalized-character:list-state-candidates'),
        ipc.invokeWithProjectSession(session, 'finalized-character:list-card-deltas'),
```

补一笔反向对照：11-10 断言落地时点，`CharactersView` 里这两条 db 读**为 0**（`git show 985c9e867:…/CharactersView.tsx | grep -c` → 0），当时集合恰 6、断言成立；11-24 增读后未同步断言，才转红。⇒ **#25／#26 属既有红，移出 C4 倒产品码范围成立**，不按放宽判据处理。

（另：549 删掉 `FinalizedCharacterStateCandidatePanel.tsx:39` 的 `list-card-deltas` 读点是真实换壳缺陷，工作树该件现只剩 `setSummaries(pending)`；这笔已按 admin 口径记入新卡 `6521ce42`，不在本轮判罚项。）

## 三、判定线 3：留红件 10 条，逐条列名（判据 5）

命令：同一 runner，6 件。

```
 Test Files  6 failed (6)
      Tests  10 failed | 21 passed (31)
```

逐条（件名＋断言位＋vitest 用例名）：

| 分类件 # | 断言位 | 红掉的用例 | 断言内容 |
|---|---|---|---|
| #3 | `backup-entry.browser.tsx:114` | backup production entries | `h2` 文案＝「备份与迁移」 |
| #28 | `v3-settings-backup.browser.tsx:86` | V3 rail and masthead open the sibling settings sheet… | `h2` 文案＝「备份与迁移」 |
| #7 | `AIOutputPanel.failed.browser.tsx:196` | AIOutputPanel failed chapter draft | 文本含 `Working` |
| #8 | 同上 `:392` | shows review waiting and output age without a percentage… | 文本含 `正在工作` |
| #17 | `AIOutputPanel.v3-history.browser.tsx:72` | V3 可在当前生成中选择旧历史正文及终态，再返回取消入口 | 文本含 `正在工作` |
| #18 | 同上 `:103` | V3 切换到 B 项目后不展示 A 项目历史或已选正文 | 文本含 `正在工作` |
| #19 | `prompt-effective-body.browser.tsx:82` | prompt effective body visibility | 内置正文生效体 `builtin.content` |
| #20 | 同上 `:97` | 同上（it.each 第 2 例） | 冻结覆盖正文 `frozenBody` |
| #4 | `ReviewReport.confirmation.browser.tsx:338` | ReviewReport human-confirmed revision flow | 「检查通过」按钮 click（报主人） |
| #5 | 同上 `:405` | 同上（同件第 2 例） | 同上（报主人） |

逐件红数 **2／1／1／2／2／2＝10**，与上一轮判词那一版**逐件相同、总数相同**；无新增红件，无把别的红挪进这 6 件。判据 5：**通过**。

## 四、判定线 4：回退未伤补正 02（基线）

```
$ git log -1 --oneline
0fb7a5ecf docs(ledger): §32 补两笔对账（收敛笔 cae021f19、QA §12 随 b4cf86fe6 入库）
$ git status --porcelain=v1 | wc -l            → 97
$ git diff --stat HEAD | tail -1               → 55 files changed, 1201 insertions(+), 4626 deletions(-)
$ git diff --numstat HEAD | wc -l              → 55
$ git diff --numstat HEAD -- src/components/characters/FinalizedCharacterStateCandidatePanel.tsx
4       94      src/components/characters/FinalizedCharacterStateCandidatePanel.tsx
```

四条全对：`wt-c4` @ `0fb7a5ecf`、`97`、`55 files +1,201 −4,626`、面板 `4 94`。补正 03 半成品未留痕，补正 02 盘面完整。

## 五、判据 1／2／3／6／7／8 复核

**判据 1（断言零改动）**：

```
$ git diff -U0 -- 'src/**/__tests__/*' | grep -c '^-.*expect('   → 0
$ git diff -U0 -- 'src/**/__tests__/*' | grep -c '^+.*expect('   → 0
```

测试目录改动 22 项：20 件 `git hash-object` = `git rev-parse 549522d4:<path>`（EQ549）；两件例外——
- `v3-shell.browser.tsx` 对 HEAD 仅 2 行，`-import TitleBar` / `+import { GuardedTitleBar }` 与 `titleBar={<TitleBar />}` → `{<GuardedTitleBar />}`（无 expect 行）；
- `navigation-intents.test.ts` 对 549 仅多 1 行 fixture `rightView: 'agent',`（11-28 首版既有、fix01 已过）。
除这两类无其他测试改动 ⇒ **通过**。

**判据 2（禁改区）**：`git status --porcelain -- electron src/services/workflows/commands src/i18n/core.ts` 无输出；`git diff --numstat HEAD -- electron` 空 ⇒ **通过**。

**判据 3（改动面）**：`git diff --numstat HEAD` 仍 55 件、文件集合与上一版逐件相同；未跟踪配套仍为 `src/components/run/use-run-recovery.ts`、`run/run-recovery.ts`，外加 `src/components/project-delete-action.ts`（编号 15 文案实体）。**维持上一版「通过」**，但白名单字面外这 3 笔仍需负责人收口时明示认领——口径问题，不影响本次 PASS。

**判据 6（类型与闸门）**：

```
$ node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json   → exit 0（无输出）
$ node scripts/check-fast.mjs
[check:fast] typecheck ✓ 23.3s
[check:fast] doc-links ✓（1487 checked / 0 broken）
[check:fast] doc-placement ✓（448 份 / 新增 0）
[check:fast] batch-hygiene ✓（0 项不合规）
[check:fast] 全部通过。
```

遗留物扫描 `git diff HEAD -- src | grep '^+.*console\.log'` 无命中。⇒ **通过**。

**判据 7（颜色字面量）**：`node scripts/check-color-literals.mjs` → `check-color-literals: 通过`；允许清单 `COLOR_LITERAL_ALLOWLIST` 计数 **31**（26 条上游旧壳 + 5 条我方未换壳，条目与 C4 追加注释逐条在），与补正 01 收尾一致，未新增字面量 ⇒ **通过**。

**判据 8（提交纪律）**：`HEAD` 仍 `0fb7a5ecf`、分支 `card/c4-ui-rd-swap`；`git stash list` 仍 2 条且均为旧件（11-22 11:36、11-10 03:21），无新增；无 commit／push／tag／merge／rebase ⇒ **通过**。

实例纪律：跑测前后 `tasklist | grep -ci electron.exe` ＝ 0；本轮两次跑测均单实例串跑，无残留 Electron。

## 六、§8 42 条账目（与 23 条一起判）

| 档 | 条数 | 现状 |
|---|---|---|
| 倒产品码 | 25 | 23 绿（§一逐条）；#25／#26 经 §二证成既有红，按 admin 方案 1 移出 C4，记入新卡 `6521ce42` |
| 留红上报 | 15 | 13 红（6 件 8 条 + `main-recovery` #11/#12/#13 5 条）＋ 2 条已转绿（#9/#10 `main-recovery:54`），**只减不增** |
| 报主人 | 2 | `ReviewReport.confirmation:338/:405` 仍红，已在 BUG 卡 `d7760818-70ff-476d-8664-fbee26cde6d9`，不阻断本卡 |
| 合计 | 42 | 25+15+2，无遗漏、无第 43 条 |

## 七、边界（不判不合格）

- 15 条留红（文案体系）与 2 条报主人不在本轮范围；`#25/#26` 归因纠正不是放宽判据，断言零改动已机检。
- 31 条颜色白名单是过渡态；全仓字面量 0 归删旧壳卡。
- 判据 3 的 3 笔配套（`project-delete-action.ts`、`run/*.ts`）属口径待认领，不影响本次 PASS 结论。

## 八、结论

- 判定线 1：**23/23 绿**（§一）。
- 判定线 2：**既有红证成**（§二 A1–A5）。
- 判定线 3：**10 条、未增**（§三）。
- 判定线 4：**基线四项全对**（§四）。
- 判据 1/2/3/5/6/7/8：**全通过**（§五）。
- §8 42 条：**账目对平**（§六）。

**结论：PASS** —— C4 补正 02 按修订后收口线（23 条倒产品码全绿 ＋ 留红件不增）通过，可进 C4 收口。

<!-- DONE -->
