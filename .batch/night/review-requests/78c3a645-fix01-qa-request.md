# 复判派单 · C4 补正 01（只复判据 5、7）

卡：`78c3a645`（C4 界面层一次性换壳）
槽位：`C:\develop\workspace\AI-writer\wt-c4`｜分支 `card/c4-ui-rd-swap`｜HEAD 仍 `0fb7a5ecf`（未提交，符合「外派不 commit」）
首验判词：`.batch/night/review-requests/78c3a645-qa.md`（`d50fa7fcb`）FAIL 判据 5、7
执行方回执：`C:\tmp\up-c4\doubao\receipt-to-owner-fix01.md`（15,201 B，mtime 22:11:47）
我的三条裁定（补正依据）：A 我方 HEAD 已有测试一律 `git checkout HEAD --` 还原、断言一字不动；B `LeftToolWindowBar.tsx` 补回「世界状态」「派生健康（同步）」两项；C M3 文字更正、M4 收口由我做

## 复判范围（只这两条，别扩）

### 判据 5 [mock] —— `*.browser.tsx` 在验收侧跑
首验红 5 件，须全部修绿且断言未改：
- `src/components/layout/v2/__tests__/v3-shell.browser.tsx`（首验 2 红/10）
- `src/components/dialogs/__tests__/workflow-launch-dialogs.browser.tsx`（首验 6 红/25）
- `src/components/panels/__tests__/character-proposal-confirmation.browser.tsx`（首验 7 红/13）
- `src/components/pages/v2/__tests__/writer-project-overview.browser.tsx`（首验 1 红/8）
- `src/components/startup/__tests__/RendererStartup.browser.tsx`（首验 16 红/25）
基线口径：主区 `2cae56f3a` 上 `RendererStartup` 有 1 条既有红（不计入），其余四件基线全绿。执行方自报「5 件 64 条全绿」。
注意验收侧不受执行方「禁起进程」红线约束，请在验收侧自己跑，不要采信自报条数。

### 判据 7 [static] —— 既有断言不许改
判法：我方 HEAD 已有的 `src/**/__tests__/**` 一律还原成 HEAD blob、断言一字不动；549 独有测试可新增。
执行方自报：56 件按 `git hash-object` 逐件还原，`-expect/+expect` 计数 0/0；唯一例外 `v3-shell.browser.tsx` 取回 HEAD 后重加 2 行接线（`import { GuardedTitleBar }` 在第 6 行、`titleBar={<GuardedTitleBar />}` 在第 88 行）。

## 我这边的盘面读数（22:2x 实测，供你比对，不作结论）
- `HEAD 0fb7a5ecf`（未动）
- `git status --porcelain` 95 行 / `-uall` 153 行 / `git diff --stat` **55 files changed, 1,059 insertions(+), 4,978 deletions(-)**
- `git diff -U0 -- 'src/**/__tests__/*' | grep -c '^-.*expect('` = **0**，`'^+.*expect('` = **0**
- `grep -n GuardedTitleBar src/components/layout/v2/__tests__/v3-shell.browser.tsx` = 2 行（`:6` 导入、`:88` 传参）

## 请重点验四点
1. 五个红件在**验收侧**实跑是否全绿；逐件给「文件 / 通过条数 / 失败 0」。
2. `v3-shell.browser.tsx` 的两行接线之外，其余是否与 HEAD 逐字节相同（`git hash-object` 对 HEAD blob）；左栏 9 项、序号 04 是否回来（这是城市状态/派生健康入口的产品回归）。
3. 判据 7 用「逐文件 hash 对 HEAD」判，不只数 `expect`；若发现某件被删断言而非还原，直接判不过。
4. 有没有顺手改了不该改的（`electron/`、commands、迁移、`i18n/core.ts`）。

## 已知边界（不判不合格）
- 15 件 / 42 条「与 549 产品意图冲突」的项留补正 02 再验，本轮不看。
- 31 条颜色白名单是旧壳过渡态；全仓字面量 0 留在删旧壳卡。
- `tasklist` 里的旧 `electron.exe` 实例非本次产物。

## 输出
判词落 `.batch/night/review-requests/78c3a645-fix01-qa.md`，结论只写「判据 5/7 过或不过」＋证据行号；不要重开首验已 PASS 的判据 1–4、6。
