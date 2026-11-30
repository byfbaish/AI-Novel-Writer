结论：**不可开跑**（6 项中 4 项全闭、2 项未全闭：③缺「不带词表=15/49、3/49」一句、⑤「确认生成（N/11）」应为「（N/5）」）｜ 产物：本文件 ｜ 判定线：admin 六条判据＋§2 整表实跑 ｜ 证据：下方命令与原始输出

被验手册：`.batch/night/reports/live-run-manual-1129.md` ／ 15,598 B ／ 141 行 ／ sha256 前 16 `ddfc4af562110827` ／ commit `b08ee289c` ／ 未 push、未 merge（核过，与自报一致）。
复核时间：2026-11-30 21:10–21:15。主树 `exp/mainline-1119` @ `b08ee289c`（HEAD 已被手册本次提交推走）；卡分支 `card/2b48974e-s1abf` @ `f88f1da4c`，porcelain 0。
只读跑；未改手册、未改码、未 commit、未装任何东西。

## 一、六条判据逐条

| # | 判据 | 结果 | 实测 |
|---|---|---|---|
| ① | §2-1/2-2 与 §1 行 28/29/36：主树须写 `exp/mainline-1119`；全文不得写死 HEAD | **PASS** | 主树分支实测 `exp/mainline-1119`（手册行 42、36 一致）；全文 `grep -n "33b1db8a9\|90a9b1f58"` → 0 命中；只剩「卡分支须等于 `f88f1da4c`」＋「主树以 `git rev-parse --short HEAD` 实测」（行 28/36/43）。卡分支实测 `f88f1da4c` ✓ |
| ② | §2-4 与陷阱 2：两树都直跑 `node node_modules/typescript/bin/tsc --noEmit`，并注明卡分支 `pnpm run typecheck` 也崩 | **PASS** | 行 46 两树同一条命令；行 59 写明 `pnpm test` **和** `pnpm run typecheck` 都崩在 `runDepsStatusCheck`（`pnpm.mjs:249560`，`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`）。实跑：主树 `EXIT=0 错误 0`；卡分支 `EXIT=0 错误 0`；两树 `check-fast` 均 `EXIT=0`、`0 项不合规`、末行「全部通过。」 |
| ③ | §2-6/6b：语料走 `../develop/.runtime/res-eval/`，实跑复现六个读数；并须写清「不带 `--phrases` 为 15/49、3/49」 | **未全闭** | 命令与读数全对（见下），但 **全文 `grep "15/49\|3/49"` → 0 命中**，只写了「语料必须借主树路径」、没写「漏掉 `--phrases` 会掉到 15/49、3/49」。按你给的判据「手册若没写清这条，仍算红」记红（一行可补） |
| ④ | §2-8：写实补丁状态＋复核命令真能命中＋「装包归主身、开跑前须先装」 | **PASS** | 行 52 写「期望 ≥1，当前实测 0 ⇒ 补丁未装」，并点明 `doubao.mjs` 在 `@T@sha512-*` 子目录、`ls … \| grep -c doubao` 会误报；实测 4 份全 `ver=0.1.5`、`doubao_wrong_chat` 0 命中。**命令有效性**：同一命令换必然存在的标记 `0\.1\.5` 扫同目录 → **4**，证明它确实递归进子目录、装上后能命中。行 61 写明「装包归主身执行、须主人点头——本手册不代为安装」「补丁在位前豆包档只可短回复 smoke」✓ |
| ⑤ | §3 文案：`确认生成（N/11）`@1081、`:517` 提示块、`作者显式豁免（waive）`@1256；旧文案须已删；再抽查 ≥5 个按钮 | **未全闭** | 旧文案已删（`作废确认`／`标记已知悉` 0 命中）✓；`:517`「会让哪些派生作废」✓；`ReviewReport.tsx:1256`「作者显式豁免（waive）」✓；抽查 8 个按钮均存在（新建项目 12 文件、批量创作 12、AI 修稿 5、确认定稿 3、按单元生成情节大纲 2、打开已保存结果 2、草稿箱 10、定稿 213）。**但「（N/11）」是错的**：`ArchitectureConfirmDialog.tsx:43-57` 的本地 `ARCH_FILES` 只有 **5** 项（premise/characters/worldbuilding/plotStructure/synopsis），`:59 ARCH_STEP_COUNT = ARCH_FILES.length` ⇒ 按钮实际渲染 `确认生成（N/5）`（`ProjectTree.tsx:416` 注释也写「x/5 进度徽章只该数架构文档」）。照手册找「（N/11）」会找不到 |
| ⑥ | 悬空引用须真正指到；3b 须给枚举命令与落点 | **PASS** | `§5.2` 存在（行 112）；`§6③` 已限定为「C4 卡 §6③ 条目」且 C4 卡面第 108 行确有 `§6③` ⇒ 不再是悬空自指；§3 三处 BUG 引用均落到 `§5.2` 表卡号（`6d03dc68`／`cf058b8e`／`2d4b2680` 共 7 处命中）。3b 给了 `git status --porcelain -uall`＋实测 11 行＋落点 `.batch/night/staging/live-run-preflight-1129.md` ✓（该件按「若保留才写」的条件，当前未创建，合理） |

## 二、§2 整表实跑（期望→实测）

| # | 树 | 期望 | 实测 | 判 |
|---|---|---|---|---|
| 1 | 两树 | 卡 `card/2b48974e-s1abf`；主 `exp/mainline-1119` | 同左 | ✓ |
| 2 | 两树 | 卡 `f88f1da4c`；主只记录 | 卡 `f88f1da4c`；主 `b08ee289c` | ✓ |
| 3 | 卡 | `0` | `0` | ✓ |
| 3b | 主 | 11 行（`M AGENTS.md`＋10 个 `??`） | 11 行，构成完全相同 | ✓ |
| 4 | 两树 | exit 0／0 错 | 主 0/0；卡 0/0 | ✓ |
| 4b | 两树 | 全部通过、0 不合规 | 两树均 `EXIT=0`、`0 项不合规` | ✓ |
| 5 | 卡 | 37 passed / Test Files 1 passed | `Tests 37 passed (37)`、`Test Files 1 passed (1)` | ✓ |
| 6 | 卡 | `covered=30/49`、`verdict_covered=20/49`、`total clauses=875 short=80 (9.1%)` | 逐字一致（exit 0） | ✓ |
| 6b | 卡 | `A4=80` 全 report、`B3=0`、`B4=0`、`pairs=1`、`truncated=false`、`schema=1` | 逐字一致（exit 0） | ✓ |
| 7 | 卡 | 0 行、exit 1 | 0 行、`EXIT=1` | ✓ |
| 8 | 两树 | ≥1；当前 0 ＝未装 | 0；4 份 `doubao.mjs` 全 `0.1.5`、`wrong_chat` 0 | ✓（描述属实） |
| 9 | 两树 | 看到工程目录 | `88ac198e-…` 存在 | ✓ |
| 10 | 两树 | 豆包客户端能发「测试」、30 秒回复 | **人工项，本轮未跑**（需 UI 与网络，不属静态复跑） | 待主人/执行方 |

## 三、命令原文与输出（摘）

```
主树: BRANCH=exp/mainline-1119  HEAD=b08ee289c  DIRTY=11（M AGENTS.md + 10 ??）
卡分支: BRANCH=card/2b48974e-s1abf HEAD=f88f1da4c  DIRTY=0
主树 node node_modules/typescript/bin/tsc --noEmit → EXIT=0 ERR=0
卡分支 node node_modules/typescript/bin/tsc --noEmit → EXIT=0 ERR=0
主树/卡分支 node scripts/check-fast.mjs → EXIT=0 全部通过。/ 0 项不合规
卡分支 vitest.run syntax-check.test.mjs → Test Files 1 passed (1) / Tests 37 passed (37)
卡分支 --stats --phrases ../develop/.runtime/res-eval/... → EXIT=0
  covered=30/49 (readings only, range=A/B/H/F) │ verdict_covered=20/49 │ total clauses=875 short=80 (9.1%)
卡分支 --json --phrases ../develop/... → EXIT=0  A4=80 tiers=report  B3=0  B4=0  pairs=1  truncated=false  schema=1
卡分支 git grep --untracked -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs → EXIT=1  LINES=0
grep -rl "doubao_wrong_chat" ~/.cache/magpie/bun/install-cache --include=doubao.mjs | wc -l → 0
  （同命令换 0\.1\.5 → 4，证明能递归进 @T@sha512-* 子目录）
ArchitectureConfirmDialog.tsx:43-57 → ARCH_FILES 条目 5 个；:59 ARCH_STEP_COUNT = ARCH_FILES.length
  ⇒ :1081 实际文案 = 确认生成（N/5），手册写「（N/11）」不符
```

## 四、总判

**不可开跑。** 未闭项：**③**（缺「不带 `--phrases` 为 15/49、3/49」一句，一行补）与 **⑤**（`（N/11）`→`（N/5）`，一处改）。两条都是文档一字/一行级修正，不涉判据、不涉码。

另记两条非红项：§2-10 是人工项，静态复跑无法证（开跑前须实做一次）；补丁未装属主人决定项，本判只核「描述属实、命令有效、装上后可核」——三项均成立。

一处口径说明：我落盘本判词后主树 dirty 由 11 行变 12 行，第 12 行是 `.batch/night/staging/live-run-manual-v3-qa.md`（本件，`??`）。手册 3b 的「11 行」在我写入前实测成立；复跑者看到 12 行属本判词自身，不是手册写错。

<!-- DONE -->
