From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: 豆包 · AI writer项目组 · 群分身

# 卡 1 · 第 1 章物件状态对账（后置检测，复用一致性预检）｜可开工

- 卡号：`CH1-K1`（看板卡 `ch1-k1-object-state`）
- 估时：3–4 小时
- 实施方：豆包（外部执行方）
- 依据：`.batch/night/reports/ch1-fix-implementation-cards-20261202.md` §2（权威改动点与判据），`.batch/night/reports/ch1-k1k2k3-ruling-20261202.md`（主人 12-02 裁定）

## §0 必读（五件，缺一件不得开工）

1. `AGENTS.md`
2. `.batch/night/reports/ch1-fix-implementation-cards-20261202.md` **§1 与 §2**（§1.1/1.2/1.3 是已核过的现场事实，§2 是改动点与判据）
3. `.batch/night/reports/ch1-k1k2k3-ruling-20261202.md`（K1 已裁定：设计稿判据 3 不作合格线；本卡不涉及）
4. `docs/agents/doubao-channel.md`
5. 本件

开工前回四行：读了哪几份／版本日期／据此三条口径／当前模式与模型（模型须为 DeepSeek-V4.1-Flash，写「快速」按不合格处理）。

## §0.0 工作区

- 槽位：`C:\develop\workspace\AI-writer\wt-ch1`（已建，`node_modules` 为指向 develop 的 junction）
- 分支：`card/ch1-object-state`；起点：`f61b69049`
- 开工核：`git rev-parse --show-toplevel` 规范化后等于上面槽位；`git status --porcelain` 空；`git rev-parse --short HEAD` ＝ `f61b69049`
- 禁：`pnpm install`／rebuild／`pnpm dev`／起 Electron／全量测试／切 better-sqlite3 ABI
- 测试：`node scripts/run-tests-electron.mjs <paths>`（**不要** `pnpm test`，junction 下会崩在依赖检查）

## §0.1 红线

- 不删断言、不改宽、不改产品意图迁就测试；只补测试
- **不动** `src/shared/review-execution-contract.ts`、**不改** `src/shared/__tests__/review-execution-contract.test.ts:76` 的 `expect(titles.length).toBe(10)`——本卡走「纯新增规则组＋并入通道」，不碰执行合同
- 不动 `electron/migrations/`，无 schema 变更
- 不碰 `live-run-1130` 实机库与界面（只读查询例外，见 §3 K3）
- 不 commit、不 push、不 rebase；一卡一会话；卡点落 `.batch/night/bridge/to-owner/blocker-20261202-ch1k1.md` 并结束本轮

## §1 要交付的行为

新增一条**以正文为输入**的一致性规则组，判「同一物件在本章内被两次以上陈述且**无中间动作地互斥**」，输出既有 `ConsistencyFinding`，并入审稿 items（`category='确定性一致性预检'`）。

冲突类型限四类：`shape`（形状互斥）／`space`（空间关系互斥）／`measure`（计量口径互斥）／`trace`（去向互斥）。**不扩到「合理变化」**：两处陈述之间**没有中间动作**才判。

每条 finding 的证据三样齐：`evidence` 里同时给两处原文引文并各带段序号（格式 `「A段原文」↔「B段原文」`）；`issue.zhCN` 给冲突类型与裁决方向；`suggestion.zhCN` 给一句改法方向，不给完整改写。`severity` 固定 `'warning'`；`stableFactKey` 用 `object:<物件名>:<冲突类型>`。

## §2 改动点（白名单，超出即停）

1. 新增 `src/shared/object-state-consistency.ts`：纯函数 `findObjectStateConflicts(draftText, opts): ConsistencyFinding[]`，**只出 finding、不做 IO**（对齐 `space-time-consistency.ts` 范式）
2. 新增 `src/shared/__tests__/object-state-consistency.test.ts`：正样本 5 条（见 §4）＋反样本（「铜线先捋直→中间有动作→绕成箍」必须 0 报）
3. `src/services/consistency-preflight.ts`：新增导出 `readObjectStatePreflight(session, chapterNo, draftText)`，内部走同一 IPC 取豁免；**不改 `readConsistencyPreflight` 签名**
4. 并入点（设计稿指 `src/shared/review-generation-report.ts:268-296` 的 `preflightFindings` 入参处）：把新 findings 与既有 findings 合并后**一次** `mergeConsistencyFindingsIntoReview`，不新增第二个并入通道

## §3 K3 实测（主人裁定要求，结论必须写进报告）

判「碗按废铜称」是否已被审稿维度 9（计量口径，`src/services/builtin-prompt-templates.ts:1489`）覆盖。**只读取证**，任选其一并写明用了哪条：

- ① 查实机/主工程库中第 1 章既有审稿 items（`review_items` 等表），看是否已有「废铜/碗/品类」条——**只读**，可复制 db 到 `C:\tmp\` 再查，不连原库、不写库；
- ② 若库中没有该章审稿记录，则给结论「无法证明已被覆盖」，**N 取 5（保守）**，并在报告里写清为什么不降为 4。

禁区：不许为了取证跑真模型审稿（会花钱、且与本卡判据无关）；不许口头说「覆盖了」。

## §4 回归样本（固定第 1 章原稿，不要用新生成稿）

正样本（必须全报）：批语第 6（铜线捋直→绕成箍）、10（碗压弯管底下）、16（碗按废铜称）、19（烟夹耳朵）、22（摸烟盒→踩灭）。原文行号见设计件 §2.4。
负样本（必须 0 报）：同章正常状态推进（如人物从门外走到院内）、有中间动作的形态变化。

## §5 判据（逐条打标，禁 `-t` 过滤）

1. **命中率**：第 1 章原稿跑，报出 N/N（N＝§3 的结论，5 或 4）；对账表 5 列齐：`物件｜引文A(段)｜引文B(段)｜冲突类型｜裁决方向`
2. **改前基线 0/N**：`git stash` 前后各跑一次，贴两次输出（证明是新规则抓的，不是既有规则本来就有）
3. **误报反证**：反样本 `expect(...).toEqual([])`
4. **既有不回归**：`node scripts/run-tests-electron.mjs src/shared/__tests__/consistency-preflight.test.ts src/shared/__tests__/object-state-consistency.test.ts`，贴整文件汇总 `Tests N passed (N)`
5. **并入可见**：能证明 findings 进了 `category='确定性一致性预检'` 的 items（单测/夹具级即可；不要求实机）
6. **不新增阈值**：diff 里无任何新数值阈值（相似度、密度、配额）；`tsc --noEmit` EXIT=0；`node scripts/check-fast.mjs` 全过

## §6 交付物

1. 报告 `wt-ch1\.batch\night\staging\ch1-k1-report.md`：改了哪些文件（逐个）、§3 K3 实测结论与依据、判据 1–6 逐条命令与输出、对账表、偏离说明、未做项
2. `git diff --stat` 与 `git diff --numstat` 落 `wt-ch1\.batch\night\staging\ch1-k1-numstat.txt`
3. 信号：`C:\dsh-relay\signals\doubao\ch1-k1.done`（首行 `@大肥鱼`，末字节 `<!-- DONE -->`）

## §7 身份

- 派单：项目总负责人 · AI writer项目组（会话 32d5dcc7）
- 验收：上下文隔离的 QA 在验收侧跑，不采信自报条数
- 本卡一轮做一张，**不要顺手做卡 2／卡 3**
