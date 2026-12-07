# CARD-1205 · AI 味三层闸门 实施回执／报告

- 实施方：豆包（外部 agent）｜实施日：2026-12-05
- 仓库：`C:\develop\workspace\AI-writer\develop`（包名 `ai-novel-writer` v1.2.0）
- 基线：`exp/mainline-1119` @ `376a633e5`（开工实测，与卡文一致）
- 工作分支：**`card/ai-slop-gate`**（一卡一分支，起点即基线 SHA）
- 本卡两个提交（**只提交，未 push**）：
  - **`53f00d470`** `feat(ai-slop): CARD-1205 AI 味三层闸门（规则块 + 74 条扫描表 + 分档命中日志）` —— 12 个代码/测试文件
  - **`139aea442`** `fix(ai-slop): R9 句边界（右引号并入边界、对白独立成句）＋ R10 设计稿/裁定/卡文随卡入库` —— 5 个文件（扫描表与单测增量 ＋ 设计稿 ＋ 裁定件 ＋ 卡文）
- 权威口径：卡文全文 + 裁定 R1–R10（冲突以裁定为准）+ 投卡说明三条覆盖
- 本报告落点由负责人 2026-12-05 补充指令指定：`.batch/night/staging/ai-slop-gate-impl-report-1205.md`

---

## 一、`pnpm check:fast`（末行与 EXIT）

```
[check:fast] typecheck ✓ 28.9s
[check:fast] doc-links ✓ 0.2s
[check:fast] doc-placement ✓ 0.2s
[check:fast] batch-hygiene ✓ 0.5s
[check:fast] 全部通过。
CHECKFAST_EXIT=0
```

## 二、三份指定测试文件的整文件汇总行（未用 `-t` 过滤，R9 之后重跑）

```
=== src/shared/__tests__/ai-slop-scan.test.ts
 Test Files  1 passed (1)
      Tests  18 passed (18)
EXIT=0

=== electron/services/__tests__/ai-slop-scan-log.test.ts
 Test Files  1 passed (1)
      Tests  7 passed (7)
EXIT=0

=== src/services/workflows/commands/__tests__/generate-draft.command.test.ts
 Test Files  1 passed (1)
      Tests  268 passed (268)
EXIT=0

=== 卡文 §9 三文件同跑
 Test Files  3 passed (3)
      Tests  293 passed (293)
EXIT=0
```

相邻件复查：`review-revision-runtime.test.ts` 56 passed、`refine-draft.command.test.ts` 49 passed、`mutation-failure-boundary.test.ts` 79 passed，均 EXIT=0。

口径说明：卡文 §9 指定 `pnpm test <三文件>`，与跨 agent 红线 1「禁一切要起应用进程的测试」字面冲突。按投卡说明「卡文与裁定为准」执行了该命令（仅这三份卡内文件，未跑全量 `pnpm test`、未跑 `*.browser.tsx`、未跑打包/验收脚本），并用 `node node_modules/vitest/vitest.mjs run <单文件>` 逐份复核。

## 三、`git status --porcelain`（`139aea442` 之后）

```
 M AGENTS.md
 M scripts/doubao/doubao.mjs
?? .batch/night/staging/ai-slop-b-platform-1205.md
?? .batch/night/staging/ai-slop-crossplatform-1205.md
?? .batch/night/staging/ai-slop-final-candidates-1205.md
?? .batch/night/staging/ai-slop-gate-acceptance-1205.md
?? .batch/night/staging/ai-slop-gate-impl-report-1205.md
?? .batch/night/staging/ai-slop-github-1205.md
?? .batch/night/staging/ai-slop-novel-1205.md
?? .batch/night/staging/ai-slop-words-research-1205.md
?? .batch/night/staging/ch1-1204-v2-brief-v2-dsv41-doubao.md
?? .batch/night/staging/ch1-1204-v2-brief-v2-dsv41-wb.md
?? ".batch/night/staging/ch1-1204-v2-交叉审核-v2-dsv41-doubao.md"
?? ".batch/night/staging/ch1-1204-v2-交叉审核-v2-dsv41-wb.md"
?? .batch/night/staging/design-note-author-persona-20261205.md
?? .batch/night/staging/names-brief-pname-doubao-ds.md
?? .batch/night/staging/names-brief-pname-doubao-lite.md
?? .batch/night/staging/names-brief-pname-wb-ds.md
?? .batch/night/staging/names-brief-pname-wb-hy4.md
?? .batch/night/staging/names-pname-doubao-ds.md
?? .batch/night/staging/names-pname-wb-ds.md
?? .batch/night/staging/ruling-20261205-badwords-research.md
?? .batch/night/staging/selfreport-brief-aislop-doubao-ds.md
?? .batch/night/staging/selfreport-brief-aislop-wb-ds.md
?? .batch/night/staging/xixi/
```

`AGENTS.md`、`scripts/doubao/doubao.mjs` 为开工前既有的他人改动，未动。本报告此时仍是未跟踪件（下一提交入库）。设计稿、裁定件、卡文本体已随 `139aea442` 入库，故不再出现在未跟踪列表里。

## 四、`git diff --stat`

工作区剩余（不含本卡改动，已全部入库）：

```
 AGENTS.md                 | 4 ++--
 scripts/doubao/doubao.mjs | 9 ++++++++-
 2 files changed, 10 insertions(+), 3 deletions(-)
```

`53f00d470`（主体）：

```
 electron/controllers/generation-controller.ts        |   4 +
 electron/services/__tests__/ai-slop-scan-log.test.ts | 121 +++++++
 electron/services/ai-slop-scan-log.ts                | 119 +++++++
 .../__tests__/generate-draft.command.test.ts         | 148 +++++++++
 .../__tests__/review-revision-runtime.test.ts        |  63 +++-
 .../workflows/commands/generate-draft.command.ts     |  76 ++++-
 .../workflows/commands/review-chapter.command.ts     |   5 +-
 .../workflows/commands/review-revision-command.ts    |  53 ++-
 src/shared/__tests__/ai-slop-scan.test.ts            | 248 ++++++++++++++
 src/shared/ai-slop-rules.ts                          |  68 ++++
 src/shared/ai-slop-scan.ts                           | 354 +++++++++++++++++++++
 src/shared/generation-owner-contract.ts              |   3 +
 12 files changed, 1255 insertions(+), 7 deletions(-)
```

`139aea442`（R9 + R10）：

```
 .batch/night/cards/CARD-1205-ai-slop-gate-impl.md   | 445 +++++++++++++++++++++
 .batch/night/staging/design-ai-slop-gate-20261205.md | 233 +++++++++++
 .batch/night/staging/ruling-1205-ai-slop-gate.md     |  50 +++
 src/shared/__tests__/ai-slop-scan.test.ts            |  44 ++
 src/shared/ai-slop-scan.ts                           |  17 +-
 5 files changed, 787 insertions(+), 2 deletions(-)
```

## 五、七个改动点（`139aea442` 之后实测 `文件:行`）

| # | 卡文对应 | 位置 | 实现要点 |
|---|---|---|---|
| 1 | N2 | `src/shared/ai-slop-rules.ts:30`（ZH）/ `:50`（EN） | 15 族块，纯常量无逻辑；B14 反例按 R7 标「非语料·改写说明」 |
| 2 | N1 | `src/shared/ai-slop-scan.ts:154` | `AI_SLOP_SCAN_PATTERNS` 74 条逐字照抄；`SENTENCE_BOUNDARY_RE:268`（R9）、`scanAiSlopHits:287`、`selectAiSlopLogEntries:335`、`AI_SLOP_MID_TIER_MIN_PER_CHAPTER:232`、`aiSlopPlatformOf:95`、`toAiSlopLogEntries:121`；模块加载期 `new RegExp(p,'gu')` 编译一次 |
| 3 | N3 | `electron/services/ai-slop-scan-log.ts:100` | `recordAiSlopScan`；落点 `resolveAiSlopLogDirectory:51`（R1 双分支）、`findRepoRoot:58`；`mkdirSync(recursive)` + `appendFileSync`，全 try/catch 吞 |
| 4 | I1 / I2 / I3 | `generate-draft.command.ts:743` / `:1349` / `:807`（ZH）·`:826`（EN） | `injectAiSlopRulesIntoInitialPrompt` 与 register 版逐字同构；`composeInitialPrompt` 为 `injectAiSlop(…, injectProseRegister(…, promptBuilder.build()))`，顺序不可交换；材料块 `${PROSE_REGISTER_BLOCK_ZH}${AI_SLOP_RULES_BLOCK_ZH}【文风要求】` |
| 5 | I4 / I5 | `generate-draft.command.ts:1419` / `:1875` / `:1971` | `let slopScan` 与 `cleanDraftText` 同作用域；全文就绪块末尾计算不写盘；`draftPersisted = true` 之后一次写盘，失败只 `callbacks.log('AI 味扫描日志写入失败（本次命中未保存）')`（`:1978`） |
| 6 | I6（+ R8 延伸） | `review-revision-command.ts:172` / `:178` / `:195`（`:201` 扫 `receipt.content`）；`review-chapter.command.ts:274` / `:279` | 接住回执再扫再返回；`draftId/version` 取 `receipt.source.*`，`revisionId/revisionIndex` 取 `receipt.id/index`，`source = 'review' \| 'revise'` |
| 7 | I7 / I8 | `generation-owner-contract.ts:411`（import `:7`）；`generation-controller.ts:286`（import `:35`） | `'generation:record-slop-scan': { args: [RecordSlopScanRequest]; return: RecordSlopScanReceipt }`；`register('generation:record-slop-scan', 1, (_owner, request) => recordAiSlopScan(request))`；未新增任何权限声明 |

## 六、两个规则块字符数（`.length` 实测）

```
AI_SLOP_RULES_BLOCK_ZH length= 1158   （上限 1,500，余 342）
AI_SLOP_RULES_BLOCK_EN length= 3788
```

## 七、74 条长度断言输出

```
AI_SLOP_SCAN_PATTERNS.length = 74
groups = B1:34 B3:6 B4:8 B5:7 B7:2 B14:3 B15:14
unique ids = 74
all compile gu = true
```

## 八、语序 trace（T7 运行时实际打印取得，打印已移除、断言保留）

```
[TRACE] 续写 material 语序索引 :: 语域=630 规则=998 文风=2156
[TRACE] 语域→规则 交界 :: ...一道印，硌完了才松开。」→ 改法「拎秤的手攥紧秤钩，钩尖硌着掌心，许久才松开，留下一道印。」⏎⏎【AI 味硬规则】⏎以下十五条是写正文时的硬规则。...
[TRACE] 规则→文风 交界 :: ...反例：「很轻，很淡，但确实存在」。⏎【文风要求】⏎AI_SLOP...
```

首稿路径另有断言：`【全局写作要求】→【叙述语域】→【AI 味硬规则】→【文风要求（如有）】` 四段索引单调递增，`【AI 味硬规则】` 全轮出现 1 次，且不出现在 system 消息里。既有 K2 断言的数组顺序未改、仍绿。

## 九、R9 句边界（本轮新增，`139aea442`）

**规则（照裁定 R9 实现）**：边界＝中文句末标点 `。！？…`（可连续）**连同其后紧跟的右引号／右括号**，或换行；`，`、`；`、`：` 不是边界；引号内对白独立成句（右引号本身即边界，即使引号内没有句末标点）；`sentence` 取「上一个边界之后 → 本句边界（含）」，首个命中从段首起算；只影响 `sentence` 字段与去重键 `sentenceStart`，不改命中判定。

实现即一条正则（`ai-slop-scan.ts:268`）：

```
/[。！？…]+[」』”’"'）)】》〉\]}]*|[」』”’]+|\n/gu
```

- 第一支：句末标点 ＋ 任意个右引号／右括号（`。」`、`。”`、`。）` 整体成界）。
- 第二支：单独的右引号也算界 —— 这一支让「对白独立成句」落地。**只收中文右引号**（`」』”’`），不收 ASCII 撇号，避免英文 `don't` 被误切。
- 第三支：换行。

新增 5 条单测（`src/shared/__tests__/ai-slop-scan.test.ts:223` 起）：

| 用例 | 断言 |
|---|---|
| `:224` | `，；：` 都不是边界：`他笑了，眸色一沉；风停了：指节发白。` 内两处命中同句、同 `sentenceStart=0` |
| `:234` | 对白自带句末标点：`「眸色一沉。」他目光一沉。` ⇒ 两句，`sentence` 分别为 `「眸色一沉。」` / `他目光一沉。`，`sentenceStart` 0 / 7 |
| `:245` | 引号内无句末标点也独立成句：`他低声说：「眸色一沉」然后走开。` ⇒ 命中句为 `他低声说：「眸色一沉」` |
| `:253` | 裁定要求条：一段里两句各命中同族一次 ⇒ **记两条**（`sentenceStart` 0 / 5） |
| `:260` | 裁定要求条：同一句内两处命中同族 ⇒ **记一条且 `patternIds` 两项**（B1-05 ＋ B1-28） |

一处需要你确认的口径（**不确定，标出来**）：`他说：「走吧」然后起身。` 我按第二支切成两句（`他说：「走吧」` / `然后起身。`）。若你的意思是「只有引号内自带句末标点才对白独立成句」，那第二支应删掉、只留第一支 —— 改一行正则、删一条单测即可。

## 十、T1–T14 覆盖映射（行号为 `139aea442` 之后）

| 用例 | 位置 | 结果 |
|---|---|---|
| T1 74 条 / 各族 34·6·8·7·2·3·14 / id 唯一 / 逐条可编译（另含 B2·B6·B8–B13 不得入表） | `ai-slop-scan.test.ts:111` | ✓ |
| T2 每条 pattern 至少一个正样本命中（样本表键集合与表相等） | `:125` | ✓ |
| T3 分档：entries 只含 low＋达标 mid，high 只含 high，`suppressedMidGroups` 给出被压族 | `:137` | ✓ |
| T4 mid 门槛：2 条不写、3 条全写、换 `chapterNumber` 重新计数 | `:151` | ✓ |
| T5 同句同族只记一次，`patternIds` 收齐 | `:170` | ✓ |
| T6 offset 为 UTF-16 code unit（emoji `😀` + 代理对 `𠀀`），逐条 `slice` 相等、段号正确 | `:178` | ✓ |
| R9 句边界 5 条（见 §九） | `:223`–`:263` | ✓ |
| 日志行映射：键齐全、offset 可回切原文 | `:200` | ✓ |
| platform 口径：fanqie / 自定义 / 空 | `:214` | ✓ |
| 规则块：中文 ≤1,500、15 族连续；英文 15 族体例不变；B14 非语料；语域真句不重复装载 | `:268`–`:288` | ✓ |
| T13 递归建目录、scan 只写 low+mid、high 单独文件、每行可 `JSON.parse` | `ai-slop-scan-log.test.ts:83` | ✓ |
| T14 写盘失败 / 建目录失败均被吞，返回 `success:false` 不抛 | `:110`、`:116` | ✓ |
| R1 双分支落点：有仓库根 → `<repo>/.runtime/ai-slop/`；无仓库根 → 全局数据根；祖先含同名 `package.json` 但非本仓库时不认 | `:42`、`:62`、`:72` | ✓ |
| T7 首稿＋续写五段语序、只出现一次、system 无块 | `generate-draft.command.test.ts:4016` | ✓ |
| T7 英文稿同位同块 | `:4046` | ✓ |
| T10 压缩请求材料块同位置 | `:4063` | ✓ |
| T8 日志通道 throw 不阻断；T8b 回执 `success:false` 只记一行；T9 落库失败不调用扫描；T8c 请求体字段齐全 | `:4080`–`:4117` | ✓ |
| T11 revise 补扫一次、`draftId===receipt.source.id`、`source='revise'`、带修订 id/序号；T11b review 补扫 `source='review'`；T12 扫描抛错仍返回 | `review-revision-runtime.test.ts:1027`、`:1047`、`:1065` | ✓ |

## 十一、与卡文／裁定的偏差清单（须你复核）

1. **新增第二个落盘点（卡文未写）**：`review-chapter` 走的是 `review-revision:commit-review`，不经 `commit-revision`。R8 要求审稿报告也扫，故在 `review-chapter.command.ts:274-279` 同样接回执后调 `recordRevisionSlopScan`，`source='review'`，`draftId` 仍取 `receipt.source.id`。若只挂 I6 一处，报告路径永远不扫。
2. **去重键多带 `risk`**：`selectAiSlopLogEntries` 的「同句同族只记一次」键为 `sentenceStart|group|risk`，而非 §6 写的 `sentenceStart|group`。理由：按表序取「patternId 最小」会把同句的 high 吞进 low 行，导致 high 不进 high 档文件。T5 与 R9 两条仍绿。
3. **`entries`/`high` 元素类型为 `AiSlopSelectedHit`**（`AiSlopHit` + `patternIds`），是 §3.1 声明返回签名的超集。
4. **`platform` 在修稿链恒为 `null`**：冻结上下文里的 `NovelConfig` 不含 `rhythmProfile`，取不到就按 §5.6「取不到不猜」写 `null`。
5. **`qidian` 档落成 `'custom'`**：§5.6 词表只有 `fanqie|custom|null`，无起点槽位。属词表缺口，未自行扩词表。

## 十二、发现的卡文／数据问题（只记不修）

1. §2.2 的 B3 反例「有什么东西碎掉了」**命中不了** B3-01（pattern 为 `(有|那)种?东西(碎了|堵在|塌了|崩了)`，不含「什么」）。规则块照抄、扫描表照抄，两边对不上。
2. 裁定 R6 说日志 16 键，实际 §5.2 接口含 `patternIds`，落盘行为 17 键。实施按 17 键落，`patternIds` 只用于同句同族合并留痕。
3. `alreadySaved === true` 的恢复续跑路径确实不扫（设计稿列为观察项），本轮未补；R4 要求在文档里写明，已写。

## 十三、R10 入库范围与钩子处置

按 R10，`139aea442` 一次提交内含：**设计稿措辞改动**（`.batch/night/staging/design-ai-slop-gate-20261205.md:186` §3.3 表格、`:214` §4 唯一缺口、`:223` §5 待核 3）、**裁定件**（`ruling-1205-ai-slop-gate.md`，5,003 B，含 R9/R10）、**卡文本体**（`cards/CARD-1205-ai-slop-gate-impl.md`，445 行）、**代码与测试**。

仓库自带 pre-commit 钩子规定「`.batch/` 协作文档一律提交到主线」，与本卡分支冲突。处置：按 R10 的口径走**钩子自己给出的例外通道** `--no-verify`，并在提交信息里写明理由（原文见 `git log -1 139aea442`）。未 `add -A`、未 push、未 tag/amend/rebase/reset。

另有一处仓库状态需你知道：`.git/index.lock` 在 22:56:59 留下一个与 `.git/index` 等长同头的残留锁（无任何 `git` 进程、7 分钟无写入），我把这个残留锁删掉后才完成 `139aea442` 的暂存。删前已核对 `.git/index` 完好（HEAD 与 `git status` 均正常）。

**脱敏自查（R10 第 3 条）**：对随本卡入库的 5 份文档、2 份代码逐个 grep `伯云飞` / `C:\Users\…` / `\Users\` 形态，命中数均为 0；正文无私人信息，路径只有仓库内的相对路径与仓库根。

## 十四、不做清单（照 §8 执行）

未改 `PROSE_REGISTER_BLOCK_ZH/EN` 文本、未动材料块既有字节 parity 断言、未删任何既有断言（含 `review-execution-contract.test.ts:76` 的 `titles.length === 10`，仍绿）；未进审稿 findings；未阻断/抛错/改稿；未新增任何指标；未全库回扫；未自动晋升/删词；未写仓库内语料（仅 `.runtime/ai-slop/` 运行时落盘，双分支实现）；未新增依赖；未动 `measureProseShape` 阈值。

## 十五、环境备注（与本卡无关）

`electron/services/__tests__/main-generation-owner.test.ts` 用裸 node 跑报 186 failed，原因 `better-sqlite3` NODE_MODULE_VERSION 145 vs 127（需 `pnpm prepare:native-node`），属本机原生模块 ABI；`pnpm test`（Electron 运行时）下不受影响，与本次改动无关。
