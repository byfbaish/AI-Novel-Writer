# 实机执行手册 · 下一次全流程实机（AI writer）

- 版本：v4 · 2026-11-30（v4 只改两行：§2-6/6b 补 `--phrases` 口径、§3 按钮改「确认生成（N/5）」）
- 适用：主人按本手册在**本机**跑一次完整流程（建工程 → 前三章 → 第 4 章起「批量 2 章 → 定稿 → 修稿」）
- 不含：主人亲自判稿、阈值裁定（阈值一律待主人定，本手册不设阈值）
- 权威来源：卡面与收口件；本手册只写「照着能跑、跑错能自证」

---

## 1 实机目标与范围

| 项 | 取值 |
|---|---|
| 工程 | **新建**工程，配置沿用《收破烂后，我靠旧物记忆成了首富》（题材／受众／风格／章数照抄） |
| 起点 | 第 1–3 章（建立上下文与角色状态）；**第 4 章起**进入被验链路 |
| 被验链路 | 第 4 章起：`批量 2 章 → 定稿 → 修稿`，循环 2 轮（覆盖第 4–7 章） |
| 模型档 | 主跑 **豆包档**（magpie-novel / doubao-work）；另跑一次 **本地档 30 分钟 smoke** |
| 判什么 | 流程是否走得通、失败是否有可读提示、产物是否可取证（**不判文笔、不判阈值**） |
| 谁判 | 主人判「能不能用」；QA 判「读数与判据」；文笔层交金牌编辑（另行） |
| 本期不做 | 中断后恢复（C4 卡 §6③ 条目，已裁不做）、C4 换壳合并、任何阈值定标 |

**⚠️ 待主人拍板（一行）**

> **是否把 `f88f1da4` merge 进 `develop`？** 不 merge 就一律在卡分支 `card/2b48974e-s1abf` 上跑；merge 归主人点头，Bot 不自行合并、不 push。

**分支现状（开跑前必须知道的三行）**

- **实机基线 = 卡分支 `card/2b48974e-s1abf`，HEAD 须为 `f88f1da4c`**（worktree `C:\develop\workspace\AI-writer\wt-s1b`，porcelain 0 行）。sha 一律以 `git rev-parse --short HEAD` 实测，本手册不把 sha 当常量。三类读数与判据 8 的 `888→875`、`37 passed` **只在这条分支上存在**。
- **`develop`（主树，分支 `exp/mainline-1119`；HEAD 以 `git rev-parse --short HEAD` 实测为准，不写死——本手册每次提交都会把它推走）没有合入该提交**：`git merge-base --is-ancestor f88f1da4 HEAD` → **NO**；`scripts/lib/syntax/cross-chapter.mjs` 不存在；`scripts/syntax-check.mjs` 仍是 11-27 的 `9b329b741`。因此 **develop 上三类读数不齐、`888→875` 与 37 测试不可复现**（QA 实测：F 那 2 条是 `tier:'verdict'` 且无 `pairs`）。
- C4 换壳在 `card/c4-ui-rd-swap`（`0fb7a5ecf`，97 项未提交）——**未 merge、不进实机**，只承担换壳验证。

---

## 2 前置检查（每条都给期望输出；对不上就别开跑）

**树约定（每条都标了在哪跑）**：`卡分支`＝`C:\develop\workspace\AI-writer\wt-s1b`（`card/2b48974e-s1abf`，HEAD 须为 `f88f1da4c`）；`主树`＝`C:\develop\workspace\AI-writer\develop`（分支 `exp/mainline-1119`，HEAD 每次现场实测）。**实机基线是卡分支**——第 5、6、7 条在 `develop` 上必然对不上（该树没有 `cross-chapter.mjs`、`syntax-check.mjs` 仍是 11-27 的 `9b329b741`），不要在那里跑。

每条记录 exit code 与首行输出。

| # | 树 | 命令 | 期望输出 |
|---|---|---|---|
| 1 | 两树 | `git rev-parse --abbrev-ref HEAD` | 卡分支 `card/2b48974e-s1abf`；主树 `exp/mainline-1119`（实测值）。不是就别跑；主树分支只作记录，不作开跑判据 |
| 2 | 两树 | `git rev-parse --short HEAD` | **判据只有一条**：卡分支须等于 `f88f1da4c`。主树只记实测值、不设期望（会随任何提交前移，写死必然对不上） |
| 3 | 卡分支 | `git status --porcelain -uall \| wc -l` | `0`；非 0 先停 |
| 3b | 主树 | `git status --porcelain -uall` | **判据：行数 0**。当前实测 11 行（`M AGENTS.md`＋10 个 `??` 的报告/暂存件），开跑前须归零。若选择保留，必须把 11 行逐行抄进 `.batch/night/staging/live-run-preflight-1129.md`（每行：状态码｜路径｜来历｜为何不影响实机），否则不许起实机 |
| 4 | 两树 | `node node_modules/typescript/bin/tsc --noEmit` | exit 0、错误 0 条（实测 19s）。**两树都直跑这条**；`pnpm run typecheck` 只在主树可用，卡分支会崩（见下方陷阱 2） |
| 4b | 两树 | `node scripts/check-fast.mjs` | 末行 `[check:fast] 全部通过。`、`0 项不合规`、exit 0 |
| 5 | **卡分支** | `node node_modules/vitest/vitest.mjs run scripts/__tests__/syntax-check.test.mjs` | `Tests 37 passed (37)`、`Test Files 1 passed (1)`（**develop 无此测试件，不可复现**） |
| 6 | **卡分支** | `node scripts/syntax-check.mjs ../develop/.runtime/res-eval/blind-eval-v1.md --stats --phrases ../develop/.runtime/res-eval/phrases.v1.json` | `covered=30/49`、`verdict_covered=20/49`、`total clauses=875 short=80 (9.1%)`。**`verdict_covered` 必须带 `--phrases ../develop/.runtime/res-eval/phrases.v1.json` 才是 `20/49`；不带词表会掉到 `covered=15/49`、`verdict_covered=3/49`——那是没带表，不是器件坏了。语料必须借主树路径**：卡分支没有 `.runtime/res-eval/`，用本树相对路径会报 `phrase table not found`／`input not found`、exit 2（QA 实测） |
| 6b | **卡分支** | `node scripts/syntax-check.mjs ../develop/.runtime/res-eval/blind-eval-v1.md --json --phrases ../develop/.runtime/res-eval/phrases.v1.json` | 三档读数齐且 A/B 全 `tier:'report'`：`A4=80` 条、`B3=0`、`B4=0`、`pairs=1`（`pairs_truncated=false`）、`schemaVersion=1`（`develop` 上 F 是 `tier:'verdict'` 且**无 `pairs` 字段**） |
| 7 | **卡分支** | `git grep --untracked -nE "threshold\|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs` | **0 行、exit 1**（有输出＝有人在源码里塞了阈值，停） |
| 8 | 两树 | `grep -rl "doubao_wrong_chat" ~/.cache/magpie/bun/install-cache --include=doubao.mjs \| wc -l` | **期望 ≥1，当前实测 0 ⇒ 补丁未装**。注意 `doubao.mjs` 在 `@T@sha512-*` 子目录里、不在缓存根，`ls … \| grep -c doubao` 会误报 0；实测 4 份 `doubao.mjs` 全 `ver=0.1.5`、`doubao_wrong_chat` 0 命中（全 `.cache/magpie` 扫 40 文件亦 0） |
| 9 | 两树 | `ls %USERPROFILE%\.ai-novel-writer-dev\generations` | 看到目标工程目录；新建工程前可为空 |
| 10 | 两树 | 豆包客户端新建工作任务可发送 | 能发一条「测试」，30 秒内有回复 |

**命令陷阱（两条，都会让主人当场跑不通）**

- **陷阱 1**：`npx tsc` 在本机报 `Cannot find module C:\develop\workspace\AI-writer\typescript\bin\tsc` ⇒ 不要用 `npx tsc`，两树一律直跑 `node node_modules/typescript/bin/tsc --noEmit`。
- **陷阱 2**：卡分支 `node_modules` 是 junction，`pnpm test` **和 `pnpm run typecheck`** 都会在 `runDepsStatusCheck`（`pnpm.mjs:249560`）崩掉、报 `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`（与代码无关）⇒ 测试直接用上面的 `node node_modules/vitest/vitest.mjs run …`；若 `pnpm dev` 也因 junction 起不来，用主树 `develop` 起应用、卡分支只跑读数命令（读数不依赖应用进程）。

**第 8 条不满足＝豆包档开跑的硬阻断**（不是命令写法问题）：`0.1.17-local.1` 补丁未装入，长回复会被 3 分钟判停、丢掉整条结果。装包归主身执行、须主人点头——**本手册不代为安装**；补丁在位前，豆包档只可做短回复 smoke，正式主跑先用本地档或等补丁。装前备份 `C:\tmp\doubao.mjs.bak-20261128-0415`。

**第 7 条为什么带 `--untracked`**：`scripts/lib/syntax/cross-chapter.mjs` 是未跟踪件，不带该开关会漏扫、显示「零行」＝假绿灯。补强不是放宽，结论不变。

---

## 3 逐步点按顺序（照序做，每步做完记一行日志）

1. **建工程**：`新建项目` → 填书名／题材／受众／风格／章数（照抄《收破烂后…》配置）→ 确认。
   - 记：工程目录名、`config.json` 里 `synopsisUnitMode`、`plotStructure`。
2. **配置检查**（不点生成）：`设置 → 编辑器 → 按单元生成情节大纲` 必须与「故事结构」所选一致。
   - 若选「卷 / 单元结构」而开关是关：先打开开关，再进下一步（否则大纲界面仍是 From/To 章号，极易被判成 bug）。
3. **生成故事架构 → 情节大纲**：勾选步骤 → `确认生成`。
   - **点一次就等**，不要连点。弹窗底部按钮是 `确认生成（N/5）`（`src/components/dialogs/ArchitectureConfirmDialog.tsx:1081`；`ARCH_STEP_COUNT` 取本地 `ARCH_FILES` 的 5 项，见同文件 `:43-59`、`ProjectTree.tsx:416` 注释亦写 x/5）；若它上方出现「会让哪些派生作废」提示块（同文件 `:517`），先读完再决定，不要重复点（重复起的后果见 §5.2 表 `6d03dc68` 行）。
4. **角色／世界观**：按界面顺序走完；角色卡生成后**不要**回头重生成（会触发 CHARACTER 冲突）。
5. **写第 1–3 章**：单章写，逐章「定稿」。每章定稿后看顶部是否有黄条（见 §5.2 表 `cf058b8e` 出口说明）。
6. **第 4 章起进被验链路**：`批量创作`，起始章＝4、章数＝2 → 生成 → 逐章定稿。
   - 第 2 章若点「定稿 → 确认定稿」后无任何反馈：等 30 秒，再看草稿箱该章状态；仍为 draft ⇒ 按 §5.2 表 `cf058b8e` 出口说明处置。
7. **修稿**：选第 4 章 → `AI 修稿` → 等返回（正常 100–140 秒）。
   - 若历史项点开空白或字数明显偏小 ⇒ 按 §5.2 表 `2d4b2680` 行处置（不点「打开已保存结果」，直接重试一次）。
8. **重复第 6–7 步一次**（覆盖第 5–7 章），观察是否有累积性卡死。
9. **本地档 smoke（30 分钟）**：切本地档，单章写 1 章 → 定稿 → 修稿，确认无档位相关崩溃。
10. **收尾**：关闭应用，确认无残留 Electron 进程（任务管理器里 electron 数量归 0）。

---

## 4 取证落点（出事时只找这几处）

| 要看什么 | 位置 |
|---|---|
| 每次请求的原始输入输出 | 工程目录 `debug/prompt-trace/*.json` → `ioCalls[].output`（判定「审核拒答」只能看这里） |
| run / attempt / artifact 账本 | 工程库 `.ai-novel/project.db`：`generation_runs`、`generation_attempts`、`generation_artifacts` |
| 定稿后处理 | 同库 `post_process_runs`、`post_process_steps`、`finalization_outbox` |
| 主进程日志 | 应用 dev 窗口 stderr（`GENERATION_SOURCE_CHANGED`／`ARTIFACT_INTEGRITY_FAILED` 等码都在这里） |
| 豆包侧 | Magpie 拉起的工作任务窗口；`<dataDir>/abandoned/<chatId>.md`（补丁超时后的归档正文） |
| 派单与回执 | `.batch/night/staging/`、`.batch/night/bridge/to-owner/`；信号 `C:\dsh-relay\signals\doubao\` |
| 语料与读数 | `.runtime/res-eval/`（**只读**，原句不入任何提交件） |

记录格式（每条一行，便于事后对账）：
`时间 | 步骤号 | 操作 | 结果（成功／失败＋错误码） | 证据路径`

---

## 5 失败回落（已知风险与规避）

### 5.1 已知风险：豆包档排队（**真实瓶颈是队列，不是内容**）

- 实测：豆包免费档排队数在 **842 → 1000+** 之间波动；队列短时空隙会让「已投出」看起来像「已开工」。
- **可核判据（写死）：投出后 30 分钟读不到 `turnCount` 上涨，即视为未开工**，按时间闸换执行方（本次实例：14:24 投出、14:25 才涨 1，随后又回队；16:00 未开工即转 developer）。
- 出现排队时：不追发、不重投，只记「投出时间 + turnCount + 排队数」三读数。

### 5.2 三张 open BUG 卡的现场结论（都是「未修 · 不阻断」，靠操作规避）

| 卡 | 结论 | 理由 | 证据（代码行） | 实机规避 |
|---|---|---|---|---|
| `6d03dc68` 重复起 run | **未修 · 不阻断** | 多余的 run 只白烧一次预留 token 并自行以 `GENERATION_SOURCE_CHANGED` 失败，不写正文、不污染账本 | `ArchitectureConfirmDialog.tsx:1079` 按钮 `disabled` 含 `isConfirming`，但两处闸门 `onProceed` 直接 `void handleConfirm()`（`:1044`、`:1057`），且函数入口只早退 `noneSelected`（`:458`）⇒ 闸门叠加／连点可重复起 | 点一次 `确认生成` 后不再碰弹窗，等界面离开；出现多余 run 不处理，只看最终章是否落库 |
| `434aeabf` 风控误记 | **未修 · 不阻断** | 拒答文案被判「输出无效」会计入 attempts，但重试能撞过，不损坏产物 | 全仓无 `CONTENT_BLOCKED`／`内容审核` 识别（`git grep` 0 命中）；`plot-outline-contract.ts:265` 把「finishReason=stop 但正文不合格」直接归 `attempts-exhausted` | 见 `attempts-exhausted` 先读 `prompt-trace` 的 `ioCalls[].output`；是审核拒答就换表达／换档重试，别当模型故障 |
| `2d4b2680` 修稿 partial 静默 | **未修 · 不阻断** | partial 结果不写正文，最坏是白跑一次修稿；重试即成功 | 面板内只有 `AIOutputPanel.tsx:398`「生成未完整完成，保留的文字仅供参考」；历史项无 partial 标注，「打开已保存结果」仍可点（`:452-456`） | 修稿返回后若历史项无正文／字数明显偏小：**不点「打开已保存结果」**，直接再点一次 AI 修稿 |

另两张不阻断但要知道出口的：`cf058b8e`（定稿成功仍挂黄条；非关键步骤失败会让第 2 章定稿回滚）⇒ 见黄条先看 `post_process_steps` 里是否 `SOURCE_CONFLICT`，是则用 `src/components/editor/ReviewReport.tsx:1256` 的「作者显式豁免（waive）」放行后重定稿；`bd678589`（删除定稿＝连草稿一起删）⇒ **先 revert 才轮到 delete**，正文章节行不点垃圾桶。

### 5.3 器件读数口径（别误读成「已验证能拦」）

- **B3「未复现」**：设计包记「11 章第 6 章命中 1」，实测两套语料 B3=0；11 章每行顿号数全为 0，而 B3 要 ≥3 顿号项 ⇒ **结构上不可能命中**，属语料形态、非实现缺陷；差异原因未定位。
- **B 类召回「未证」**：B3／B4 在 875 与 2,194 分句上 0 命中；规则可落、可测、确定性可验，但「能否抓到主人判的 ②B」要等主人稿复测。**手册与任何汇报都不得写成「能拦 B 类」。**
- 器件只做「给位置、不判好坏」：A 类只出数（≤3 字分句占比），阈值待主人定。

### 5.4 器件/C4 未 merge 时的处置

- 想在实机里带器件或新壳：先报 admin 批 merge → 合到 `develop` → 重跑 §2 第 4／5／6／6b 条 + 判据命令 → 再跑本手册。
- **不许**在实机进行中切分支或临时 apply 补丁：切 ABI／换工作树会让所有槽位失效（见 `AGENTS.md` §2 第 8 条）。

### 5.5 其它已知失败码（先认码，再动手）

| 码／现象 | 含义 | 处置 |
|---|---|---|
| `ARTIFACT_INTEGRITY_FAILED` | 旧 attempt 的 artifact 指纹与 run 当前 binding 不符，封住 `generation:list`/`execute` | 先备份工程库（`C:\tmp\project-backup-*.db`），再按 `05a0aa9c` 卡定位那条不符的 artifact 行；**手工改库前必须备份** |
| `FINALIZED_CHARACTER_STATE_FIELD_CONFLICT` | 建议绑定的是旧 revision（守卫正确） | 该建议只能「移除」，不要反复点采纳 |
| `GENERATION_SOURCE_CHANGED` | 批次来源变了 | 从当前正文重起新任务，不要续旧批 |
| 豆包 504「回复停了三分钟」 | 旧适配器判停把已生成内容整条丢弃（补丁后 idle 8 分钟） | 查 §2 第 8 条；补丁在位时若仍 504，去 `<dataDir>/abandoned/` 找归档正文 |
| 界面「工作流未完成」无细节 | 错误被吞 | 去 dev stderr 与 `prompt-trace` 对码，按上表处置 |
