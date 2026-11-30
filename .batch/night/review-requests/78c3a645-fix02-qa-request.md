From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: QA · AI writer项目组 · 群分身

# 复判派单 · C4 补正 02（§8 的 25 条倒产品码）

卡：`78c3a645`（C4 界面层一次性换壳）｜轮次：补正 02
槽位：`C:\develop\workspace\AI-writer\wt-c4`｜分支 `card/c4-ui-rd-swap`｜HEAD 仍 `0fb7a5ecf`（外派不 commit）
派单件（执行方依据）：`.batch/night/cards/78c3a645-fix02-assert-collisions.md`（现行版信号路径已更正为 relay watch 目录＋§9 旁挂 BUG 卡；投出施工版 v1＝157 行／14,285 B／sha256 前 16 `b314185fbdefcdd5`，留档于 `f6f59b80a`）
分类件（判据来源）：`.batch/night/reports/c4-assert-collisions-20261129.md`（倒产品码 25／留红 15／报主人 2）
前置：补正 01 已复判 PASS（判据 5、7），判词 `591472704`。**判据 1–4、6 不重开。**

## 复判范围（只这三块，别扩）

### 一、25 条倒产品码是否真的绿了（[mock]，验收侧自己跑）

点名 9 件，须 `failed = 0`，且这 9 件失败总条数由 25 降到 0：

```
src/components/__tests__/project-writing-language.browser.tsx                 （2）
src/components/editor/__tests__/WorldBuildingEditor.recovery.browser.tsx      （1）
src/components/panels/__tests__/AIOutputPanel.main-recovery.browser.tsx        （6）
src/components/settings/__tests__/prompt-variable-duplication.browser.tsx      （1）
src/components/layout/v2/__tests__/f05-writer-feedback.browser.tsx             （4）
src/components/layout/v2/__tests__/f05-writer-graph.browser.tsx                （2）
src/components/layout/v2/__tests__/f05-writer-immersion.browser.tsx            （1）
src/components/panels/sidebar/__tests__/characters-view-relevance.browser.tsx  （7）
src/components/panels/sidebar/__tests__/HomeSidebarPanel.recent-removal.browser.tsx（1）
```

命令：`pnpm test <上面 9 个路径>`。禁全量、禁 `test:browser`、禁 `node vitest` 绕过。
逐件给「文件 / 通过条数 / 失败 0」，并贴汇总行原文。**不采信自报条数。**

### 二、留红件没被拖红（[mock]）

另 6 件允许继续红（合计 17 条＝15 留红＋2 报主人），但**红条数不得增加**：
`backup-entry`（1）、`v3-settings-backup`（1）、`AIOutputPanel.failed`（2）、`AIOutputPanel.v3-history`（2）、`prompt-effective-body`（2）、`ReviewReport.confirmation`（2）。若某件红条数变化或新增红件，直接判不过。

### 三、纪律与禁改区（[static]）

1. 断言零改动：`git diff -U0 -- 'src/**/__tests__/*' | grep -c '^-.*expect('` ＝ 0、`'^+.*expect('` ＝ 0；`src/**/__tests__/**` 的 porcelain 改动只允许两类（按卡面判据 7）：①549 源点新增测试件（逐件 `git hash-object <file>` 必须等于 `git rev-parse 549522d4:<path>`；本轮实测 21 件，其中 20 件一致、`src/stores/navigation/__tests__/navigation-intents.test.ts` 比 549 多一行 fixture `rightView: 'agent'`，为 11-28 首版既有、fix01 判据 7 已过）；②`src/components/layout/v2/__tests__/v3-shell.browser.tsx` 的 2 行接线例外。**除这两类外任何测试改动即判不过。**
2. 禁改区零改动：`git status --porcelain -- electron src/services/workflows/commands src/i18n/core.ts` 无输出。
3. 改动面在清单内：`git diff --numstat HEAD` 新增文件必须落在派单件 §3 白名单（9 个产品文件＋同目录配套 `.ts`，每个配套须有「为什么必须动」的一行说明）——超出即判不过。
4. `git log -1 --oneline` 仍 `0fb7a5ecf`；`pnpm exec tsc --noEmit` 0 错；`node scripts/check-fast.mjs` 过。

## 已知边界（不判不合格）

- 15 条留红（文案体系）与 2 条报主人（`ReviewReport.confirmation:338/:405` 按钮不可点）不在本轮范围；后者已单开 BUG 卡 `d7760818-70ff-476d-8664-fbee26cde6d9`（tag BUG/C4，todo），**不阻断本卡、不进实机前置**，本卡不动它的实现。
- 31 条颜色白名单是过渡态；全仓字面量 0 归删旧壳卡。
- `tasklist` 里旧 `electron.exe` 实例非本次产物。

## 输出

判词落 `.batch/night/review-requests/78c3a645-fix02-qa.md`，只写「25 条过或不过」＋判据 1/2/3/8 结论＋证据行号；发现某条「绿了但只挂属性没接数据」的点名列出（我看 M2 类问题）。
