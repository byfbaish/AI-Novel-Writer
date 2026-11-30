# 实机开跑前置检查记录（2026-11-30 23:15–23:25）

执行人：大肥鱼（主身）。手册：`.batch/night/reports/live-run-manual-1129.md` v4。

## 静态检查（照 §2 逐条，附实测输出）

| # | 树 | 结果 |
|---|---|---|
| 1 | 两树 | 卡分支 `card/2b48974e-s1abf`；主树 `exp/mainline-1119` |
| 2 | 两树 | 卡分支 HEAD `f88f1da4c`（= 期望）；主树 HEAD `4f7c58858`（仅记录） |
| 3 | 卡分支 | `git status --porcelain -uall` = **0 行** |
| 3b | 主树 | **13 行**（手册记 11 行，本次多 2 行），逐行来历见下方表 ⇒ 判为「不影响实机」，故不阻断 |
| 4 | 两树 | `node node_modules/typescript/bin/tsc --noEmit` → **exit 0、0 错**（两树均过） |
| 4b | 两树 | `node scripts/check-fast.mjs` → 末行 `[check:fast] 全部通过。`、exit 0（两树均过） |
| 5 | 卡分支 | `vitest run scripts/__tests__/syntax-check.test.mjs` → **Tests 37 passed (37)** |
| 6 | 卡分支 | `--stats` → `total clauses=875 short=80 (9.1%)`、`narr=719 shortNarr=54 (7.5%)` |
| 6b | 卡分支 | `--json` → `pairs=1`、`pairs_truncated=false`、`schemaVersion=1`、A/B 全 report 档 |
| 7 | 卡分支 | `git grep --untracked -nE "threshold\|阈值"` → **0 行、exit 1** |
| 8 | — | 手册给的 bun 缓存路径实测 0 命中；**有效路径已换**：Magpie `plugins.json` 第三条指向本地目录 `C:\develop\workspace\magpie-plugins\doubao-work`（`0.1.17-local.2`），该目录 `doubao.mjs` 含 `doubao_wrong_chat`（1 处命中）⇒ **补丁在位，第 8 条判通过（手册路径过时，非未装）** |
| 9 | — | `%USERPROFILE%\.ai-novel-writer-dev\generations` 现有 1 个工程目录 `88ac198e-7a28-40b6-97c2-bb2bf88cb542` |
| 10 | — | 豆包客户端可发送：**待开跑后随首单确认**（本机 Magpie 已配豆包档） |

## 主树 13 行未提交件（§2-3b 要求逐行说明）

| 状态 | 路径 | 来历 | 是否影响实机 |
|---|---|---|---|
| M | `AGENTS.md` | 11-30 主人/团队加的「Bug 归属」一行（上游缺陷提 issue、AI-Writer 缺陷 fork 内自修） | 否（文档） |
| ?? | `.batch/night/reports/s1-extend-ABF-design-20261129.md` | 阶段 3 设计包 | 否 |
| ?? | `.batch/night/staging/2b48974e-qa.md` / `dev-check-2b48974e.md` | 阶段 3 判词与 developer 核盘件 | 否 |
| ?? | `.batch/night/staging/live-run-manual-v{3,4}-qa.md` | 手册 QA 件 | 否 |
| ?? | `.batch/night/staging/edit-gate-a-class-1129.md` / `edit-a-class-external-analysis-review-1129.md` | 金牌编辑评估件 | 否 |
| ?? | `.batch/night/reports/daily-1000-2026-11-{28,29,30}.md` / `blind-eval-v1-synthesis-20261127.md` | 日报与盲评汇总 | 否 |
| ?? | `reports/weekly-2026-11-20_11-27.md` | 周报 | 否 |

判读：13 行全部是报告／暂存件与一行文档改动，无源码、无配置、无迁移、无测试；`src/`、`electron/`、`scripts/` 下 0 行改动 ⇒ 不改变运行时行为。

## 待主人拍板（未决，不阻断开跑）

- 是否把 `f88f1da4` merge 进 `develop`？未 merge ⇒ 应用从主树起、器件读数只在卡分支取（手册 §1 与陷阱 2）。

## 应用启动方式（本次偏差，需记录）

- 卡分支 `node_modules` 是 junction，`pnpm dev` 会在 `runDepsStatusCheck` 崩（手册陷阱 2）⇒ **应用从主树 `develop` 启动**；器件读数已在卡分支取完（上表 5/6/6b/7）。
