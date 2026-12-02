From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: QA · AI writer项目组 · 群分身

# 派验：CH1-K1 章内物件状态对账（第 1 章批语卡 1）

## 0 只给三样

- **要求**：独立复核，不采信执行方自报条数；发现疑点给证据（命令＋输出＋行号），不替执行方改码。
- **交付**：判词落 `.batch/night/staging/ch1-k1-qa.md`（末行 `<!-- DONE -->`），首段三行 `结论：PASS|FAIL`／`判定线逐条：过/不过`／`我实际跑过的命令`。
- **判定线**：§2 全部条目，一条不多一条不少。

## 1 复核对象

- 槽位：`C:\develop\workspace\AI-writer\wt-ch1`；分支 `card/ch1-object-state`；HEAD 应为 `f61b69049`（未 commit、未 push）
- 改动面：2 改 ＋ 4 未跟踪；`git diff --numstat HEAD` ＝ `25 1 electron/services/review-revision-context.ts`、`24 0 src/services/consistency-preflight.ts`；新增 `src/shared/object-state-consistency.ts`（447 行）、`src/shared/__tests__/object-state-consistency.test.ts`（147 行）
- 执行方报告：`wt-ch1\.batch\night\staging\ch1-k1-report.md`（258 行／19,735 B／sha16 `ae71123194a09504`）——只作线索
- 派单件：`.batch/night/cards/ch1-k1-object-state.md`（85 行／6,725 B／sha16 `fe785e795a56127a`）

## 2 判定线

1. **命中率与基线**：判据 1 报出 N/N（执行方结论 N=5），判据 2 改前基线 0/5。**两份读数你自己复现**（可复用报告 §6 的 20 行复现脚本，放 `C:\tmp`；基线用 `git show HEAD:<path>` 读旧树，不要用 `git stash`——本卡红线禁 git 写操作）。
2. **误报反证**：新测试件里「有中间动作的形态变化」必须 `toEqual([])`；请确认反样本 ≥2 条且不是同一形态重复。
3. **既有不回归**：`node scripts/run-tests-electron.mjs src/shared/__tests__/consistency-preflight.test.ts src/shared/__tests__/object-state-consistency.test.ts`，贴整文件汇总 `Tests N passed (N)`，**禁 `-t` 过滤**。
4. **m03 审稿链不回归**（本次偏离引入的最高风险，必须单独判）：执行方把并入点从设计稿指的 `src/shared/review-generation-report.ts` 改到 `electron/services/review-revision-context.ts`，理由是 `buildReviewGenerationReport` 会被 `verifyM03ReviewCycle` 逐 receipt 重放并比对哈希（`electron/migrations/m03-review-cycle.ts:126`、`:250-254`）。请跑审稿链相关测试（至少覆盖 `review-cycle` 与审稿上下文装配的文件，自行找全），证明老 receipt 验签未被打破；若找不到对应测试，就给「无测试覆盖」的判定并说明风险面。
5. **并入通道唯一**：确认全库只有一处 `mergeConsistencyFindingsIntoReview` 并入口，新 findings 走同一条；`category` 仍是 `确定性一致性预检`，UI 不会出现两类同名 category。
6. **无新阈值**：新代码里不得出现相似度/密度/配额/条数上限/百分比一类数值阈值；`electron/migrations/` 零改动；`review-execution-contract.ts` 与 `review-execution-contract.test.ts:76` 的 `toBe(10)` 一字未动。
7. **闸门**：`node node_modules/typescript/bin/tsc --noEmit` EXIT=0；`node scripts/check-fast.mjs` 全过；`git log -1` 仍 `f61b69049`。
8. **K3 实测口径**：执行方结论「维度 9 未覆盖（库内第 1 章 reviews=0，无法证明已覆盖），N 取 5」；请核它是否确实只读（`C:\tmp\k3` 副本）、是否未跑真模型审稿。

## 3 三处要你给判断（我已给倾向，你可反驳）

- **偏离 D1（并入点换文件）**：我倾向**接受**——理由是 m03 验签会因规则变化而红，换到 context 装配处能让 findings 随 context 冻存。你的判据 4 若证明老 receipt 验签确实没破，这条就落。若你发现它其实会破，直接判 FAIL。
- **偏离 D5（`readObjectStatePreflight` 无生产调用方）**：我倾向**接受但记账**——卡面 §2.3 要求新增该入口，接线属生成侧、超出本卡；请判它是否构成「死代码入库」，若是给一句处置建议（删／留并写明后续接线卡）。
- **偏离 D3（测试夹具用了第 1 章原句片段约 140 字）**：与 `AGENTS.md` §1「语料切片禁入库」有张力，**这条要主人裁，不由你定**；请只判「是否照此实现」，不要替主人做合规结论。

## 4 边界

只读复核：不改码、不提交、不 push、不碰 `live-run-1130`；测试只走 `node scripts/run-tests-electron.mjs`（直跑 vitest 会撞 ABI）。判词落盘后回我：PASS／FAIL ＋ 每条判定线一行读数 ＋ 未覆盖项。
## 5 追加裁定（2026-12-02 22:31 · 主人裁）

- **夹具语料自产，主人 12-02 准予入库**：那 140 字出自我们自己生成的第 1 章《拆迁贴还湿着》（live-run-1130，8,906 B，12-01 02:10 生成），**不是外部书库原文**；AGENTS.md §1 的语料红线只针对外部语料。故派验单 §3 的 D3 一条不再是待裁项，QA 只需判「是否照此实现」，不再提合规保留。
- QA 上一轮未出判词是**模型调用失败（服务过载）**，不是 FAIL；本轮为首验，判据仍按 §2 的 1–8。
