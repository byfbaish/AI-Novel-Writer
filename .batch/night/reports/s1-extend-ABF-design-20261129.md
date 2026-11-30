# S1 器件扩三类设计包：A 只出数 · B 清单式描写 · F 跨章桥段重复

> 卡号 `2b48974e`（S1 器件扩三类）· 起点版本 `13e653502` · 设计件（不入库，等终稿）· 2026-11-29
> From: S1-extend-ABF · developer（AI writer项目组） / To: 大肥鱼@主身
> 本轮授权：只读分析 + 只写本设计件；不写生产码、不 commit、不 push、不动 develop。
> 判定面：三类一律「能给位置、不判好坏」；阈值由主人给，本卡不设。

## §0 结论

1. **三类都能落在既有器件里**，不需要新载体、不调模型、不联网、不新增依赖：A 走「读数 + 位置清单」，B 走两条形态规则（B3、B4），F 走一个新的**跨章**模块——这是本卡唯一的结构性新增，因为现器件是逐章独立的（`runRules` 按 input 跑，`buildDocument` 按 input 收集），没有跨章视野（`scripts/lib/syntax/rules.mjs:307`、`scripts/syntax-check.mjs:109`）。
2. **三类一律 `tier:'report'`**，`verdict_covered` 仍只由 H＋F 决定（`scripts/syntax-check.mjs:29` 的 `COVERAGE_RANGE` 不动）；`--stats` 新增 `readings (no verdict)` 段，让「读数」与「判定」在输出上物理分开，满足判据⑥。
3. **A 的「≤3 字分句占比」在两套语料上是 8.9%（human 臂，异源 6 篇）对 9.3%（ai 臂，同故事 6 章）、9.9%（同故事 11 章）**，主人稿是 13.5–15.6%——**两臂几乎无差（1.04 倍），跨语料又差 1.5 倍：只能同稿内出数，不能跨稿当判据**。故卡面「A 只出数」的口径是对的（判据①）。
4. **B 的两条形态在正文 5,000＋分句里实测：B3 顿号并列链 0／0 命中，B4 同构短分句链 0／0 命中**。规则可写、可测、可确定性验证，但「它能不能抓到主人判的 ②B」在现有语料上**无法证明**（§8 第 2 条）。
5. **F 的跨章配对只在「同一故事连章」上有效**：异源 6 篇（盲评 human 臂，22 条动作分句）**0 对**；同故事 6 章（ai 臂，38 条）1 对；同故事 11 章（197 条）7 对，且 7 对**全部是改写级**（公共连续骨架 5–7 字）、0 对复制级（≥8 字）。配对清单给人看可行，做判定不可行。
6. **顺带查到一个既有解析缺陷**：`corpus.mjs:38` 的 `parseInputs` 只置空批语行与分隔行，**不置空 markdown 表格行**，盲评包文尾的「填写表」被当正文读了进来——实测使 A 读数虚高 13 个分句（875→888）、并造出 1 条 B4 伪命中。本卡必须一并修（§2.1 第 4 条），否则三类读数都不可信。

## §1 器件现状与基线读数

### 1.1 文件与关键行

| 文件 | 行数 | 本卡要动的点 |
|---|---|---|
| `scripts/lib/syntax/rules.mjs` | 334 | `SENTENCE_PATTERN` :16、`countUnits` :25、`analyzeSentences` :41、`hit()` 在各规则内、`RULES` :286（A1 :287 · A2 :288 · A3 :289 · B1 :290 · B2 :291 · C1 :292 · D1 :293 · F1 :294 · G1 :295 · H1 :296）、`runRules` :307、`narrativeReadings` :317、`normalizeForMatch` :332 |
| `scripts/syntax-check.mjs` | 324 | `COVERAGE_RANGE` :29、`buildDocument` :109（`readings.push` :127、`hits.push` :136）、`schemaVersion: 1` :157、`printStats` :176 |
| `scripts/lib/syntax/corpus.mjs` | 160 | `parseInputs` :38（`## P\d\d` 切篇、批语行置空保行号）、`extractRejects` :74、`scoreCoverage` :121；**须增「表格行与分隔行置空」**（§2.1） |
| `scripts/lib/syntax/gate.mjs` | 55 | `evaluateGate`（两臂每千字比，不过 1/3 线降 `report` 并 WARN） |
| `scripts/__tests__/syntax-check.test.mjs` | 287 | 6 个 describe、约 20 个 it（含确定性 :252、H disabled :264、路径守卫 :272、退出码 :279） |
| `docs/research/2026-11-27-syntax-check-category-rules.md` | — | 类别说明落点（`check-doc-placement` 现 0 违规） |

不可动：`scripts/lib/syntax/rules.mjs:294`（F1 判定逻辑）、`:296`（H1 判定逻辑）、`gate.mjs` 的 1/3 口径、`COVERAGE_RANGE`。

### 1.2 基线读数（本轮实测，原文照抄）

无词表：

```
covered=15/49 (readings only, range=A/B/H/F)
verdict_covered=3/49
denominator: T=49 (51 quoted fragments - 2 summary-only, non-countable)
H: disabled (no phrase table)
category  human/1k  ai/1k  gate  tier
  A        0.59      3.09   pass  report
  B        1.76      9.27   pass  report
  F        0      1.4   pass  verdict
  H        0      0   pass  verdict
```

带 `--phrases .runtime/res-eval/phrases.v1.json`：`covered=30/49`、**`verdict_covered=20/49`**（与卡面写的「当前 20/49」一致）。

### 1.3 判据④的基线：现在就干净

```
$ git grep -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs
EXIT=1（无输出）
```

即本卡不需要「先清理再新增」，只需保证新增代码不引入这两个词（§5）。

### 1.4 本轮探针（全部只在 `.runtime/res-eval/`，gitignored）

`probe-syntax-v9.mjs`（三类在盲评 12 篇）、`probe-syntax-v10.mjs`（F 在同故事 11 章）、`probe-syntax-v11.mjs`（F 判据收敛版）、`probe-syntax-v12.mjs`（B4 定义对比）；输出 `probe-v9.out`／`v10.out`／`v11.out`／`v12.out`。全部复用器件自己的 `analyzeSentences`／`countUnits`／`normalizeForMatch`，与 `syntax-check.mjs` 同口径。

## §2 ②A：只出数

### 2.1 口径三条（写死在代码注释里，避免下次再争）

- **分句**：以 `，。！？…；：、` 与半角对应符切分；单位 = 汉字数（复用 `countUnits` :25，标点与空白不计）。
- **分母**：全部分句；**另单列叙述分母**（分句内不含 `「『“"”` 即叙述）——两个占比都出，因为卡面只说「≤3 字分句占比」，而主人批语的语境是叙述句碎。
- **分子**：单位数 ≤3 的分句。
- **先净行**（本卡必修）：`parseInputs` 增 `TABLE_LINE = /^\s*\|/u`、`TABLE_RULE = /^\s*\|?\s*:?-{2,}/u` 两类置空——表格竖线会被当成 3 单位分句，实测造成 13 个幻影分句与 1 条 B4 伪命中（§9 偏差 1）。

### 2.2 落点

| 层 | 改法 |
|---|---|
| `rules.mjs` | 新增 `CLAUSE_PATTERN`、`splitClauses(sentenceText)`、`clauseReadings(sentences)`（返回 `clauseCount`／`narrativeClauseCount`／`shortClauseCount`／`shortClauseRatio`／`narrativeShortClauseRatio`）；`narrativeReadings` :317 不动，二者并列 |
| `rules.mjs` | 新增规则 `a4`，`tier:'report'`，插在 `RULES` 的 A3（:289）之后、B1 之前；每条命中一个 ≤3 单位**叙述**分句，`hint` 形如 `A4 units=2 clause=3` |
| `syntax-check.mjs` | `buildDocument` :109：`readings` 增上述五个字段 + `readingsOnly: true`；`hits.push` :136 增 `sentence_no`（章内句序号，1-based）与 `clause_no`（句内分句序号） |
| `syntax-check.mjs` | `printStats` :176：新增段 `readings (no verdict)`，逐章一行 `第N章 clauses=231 short=21 (9.1%) narr=144 shortNarr=6 (4.2%)`，末尾一行汇总；该段不参与 `covered=`／`verdict_covered=` 计算 |

输出格式对判据①「章号｜句序号｜行号｜字数」：JSON 命中项即 `input_id`（章号）／`sentence_no`／`line_no`／`units`，`--stats` 打印时同列顺序。

### 2.3 「不判好坏」的三道闸

1. `tier:'report'`，且 `COVERAGE_RANGE` 不含新规则 → 不可能进 `verdict_covered`。
2. 源码里**没有任何比较阈值判断**：只输出计数与占比（判据④的 grep 会证明）。
3. 打印段名带 `(no verdict)`，JSON 里 `readingsOnly: true`——下游取数时无法把读数误当判定。

### 2.4 实测（这就是「为什么只出数」的证据）

| 语料 | 分句 | ≤3 字分句 | 占比 | 叙述分句 | 叙述 ≤3 字 | 占比 | 章级区间 |
|---|---|---|---|---|---|---|---|
| 盲评 12 篇（human 6 篇异源 + ai 6 章同故事） | 875 | 80 | 9.1% | 719 | 54 | 7.5% | 1.8%–15.2% |
| 其中 human 臂（6 篇异源） | 381 | 34 | 8.9% | — | — | — | 1.8%–15.2% |
| 其中 ai 臂（同故事 6 章） | 494 | 46 | 9.3% | — | — | — | 4.9%–14.6% |
| 同故事 11 章 | 2,194 | 217 | 9.9% | 1,639 | 104 | 6.3% | 6.8%–12.9% |
| 主人稿 1–3 章（金牌编辑读数，非本器件） | — | — | 13.5%–15.6% | — | — | — | — |

两臂方向**几乎持平**（ai 9.3% 对 human 8.9%，1.04 倍），章级区间完全重叠（human 1.8–15.2、ai 4.9–14.6），且与主人稿差 1.5 倍量级 → 只能同稿内出数、供人看趋势。这一条同时解释了卡面为什么只要求「出数」。

### 2.5 边界与误报形态

- 对白里的短分句（`「好。」`）不计入位置清单（默认），只计入分母；如需全量，给 `--include-dialogue`（未决 1）。
- 省略号、破折号构成的停顿易造成假分句：`CLAUSE_PATTERN` 以标点切、不吞标点，`units=0` 的分句直接丢弃。
- 批语行与表格行必须先在 `parseInputs` :38 被置空（现状已如此），否则表格竖线会被当分句——本轮 v12 首轮读数就踩了这个坑（§9 偏差 1）。

## §3 ②B：清单式描写

### 3.1 两条可检形态

卡面形态是「连续 ≥3 个同构短分句且无主次／无目的连接」。拆成两条规则，都 `tier:'report'`：

| 规则 | 形态（可核） | 执行 | 输出 |
|---|---|---|---|
| `B3` 顿号并列链 | 一句内 ≥3 个顿号并列项，每项 ≤4 单位，且整句不含 `因为/所以/于是/然后/接着/但/却/只是/原来/只/才/便/倒` | 句级匹配，按 `、` 切项 | 命中位置：`input_id`／`sentence_no`／`line_no`／项数 |
| `B4` 同构短分句链 | 连续 ≥3 个分句，每个 2–7 单位、首字相同，链内无上述连接词 | 分句级滑窗，命中后跳过整条链避免重复报 | 命中位置：首分句 `sentence_no`／`line_no`／链长 |

插入位置：`RULES` 的 B2（:291）之后；不改 B1/B2 既有实现与文案。

### 3.2 实测与精度风险

| 语料 | 分句 | B3 | B4 |
|---|---|---|---|
| 盲评 12 篇（表格行置空后） | 875 | 0 | 0 |
| 同故事 11 章 | 2,194 | 1（第 6 章） | 0 |

正文 5,000＋分句里 B3 只有 1 处、B4 一处也没有 → 两条规则**在本卡可得的语料上近乎惰性**。这是形态本身少见，不是实现问题（放宽到「同首两字 + 长度差 ≤3」仍是 0）。早先两轮读到的「10 条」「1 条」B4 全是表格行伪命中（§9 偏差 1），排除后为 0。含义写进 §8 第 2 条：**规则可以落，但「抓没抓到主人判的 ②B」无法用现有语料证明**。

### 3.3 为什么不做「有没有主次」的判定

判「这一段是不是把该有主次的信息摊成清单」需要语义层（谁重要、目的是什么），与 `UNSUPPORTED` 里 J（`needs-syntax`）同因（`rules.mjs:300`）。本卡只给形态位置。

## §4 ②F：跨章桥段重复

### 4.1 为什么必须新模块

`runRules` 逐章跑（:307），`buildDocument` 按 input 收集（:109），两者都没有跨章视野；而在 `runRules` 里塞跨章状态会污染「同输入两次逐字节相同」的确定性（判据⑤）。故新增 `scripts/lib/syntax/cross-chapter.mjs`，由 `buildDocument` 在多 input 时调用一次。

### 4.2 判定键（可核、确定性、不用模型）

1. **候选**：叙述分句，≥5 汉字，且含动作动词表内字（35 个，收「带物件位移／加工」的动词：拿端拎提推拉拽拔搬抬扛翻倒盛递捧抱背架插扯撕按拍敲挖剁磨扫擦洗晾捆缠系解；**不收**走看说站坐之类通用词，否则满篇都是）。
2. **骨架**：两句归一化（`normalizeForMatch` :332）后求**最长公共连续子串** L1。
3. **命中**：`L1 ≥ 5` 且 L1 含 ≥1 个动作动词字 且 L1 内非停用汉字 ≥2（停用集：的了着过他她它去来在把被就都也还又很和与同我你）且两句**章号不同**。
4. **分级**：`L1 ≥ 8` 复制级（strong）；`5 ≤ L1 ≤ 7` 改写级（weak）。两级的差别只影响人看时的排序，不产生判定。
5. **排除**：L1 只由人名／称谓构成（无动作动词）→ 丢；同章 → 不配；同句 → 不配。

这套键全部是字符串运算，无随机、无模型、无外部数据 → 判据⑤可验。

### 4.3 输出

`document.pairs: [{ a: { input_id, line_no, sentence_no }, b: {…}, l1, level: 'strong'|'weak', skeleton_len }]`；排序键 `(a.input_id, a.line_no, b.input_id, b.line_no)`；`--stats` 打一行 `cross-chapter pairs=N (strong=x weak=y)`，超过 50 对截断并打 `pairs_truncated=true`（未决 2）。

### 4.4 实测

| 语料 | 动作分句 | 配对 | 强／弱 |
|---|---|---|---|
| 盲评 human 臂（6 篇异源） | 22 | 0 | 0／0 |
| 盲评 ai 臂（同一故事 6 章） | 38 | 1 | 0／1 |
| 同故事 11 章 | 197 | 7 | 0／7 |

同一故事里 7 对的骨架长度分布：5 字 3 对（同一习惯动作在三章复现）、6 字 2 对、7 字 2 对（同一动作分句两章近逐字复现）。**异源章之间 0 对**——跨故事语料上这一项基本不产出，这是「必须用同故事连章稿验收」的直接理由。

### 4.5 精度与误报形态

- **合理复现 vs 真重复**：人物习惯动作（同一个人跨章重复同一小动作）是作者有意为之，规则分不开 → 只给位置，人判。
- 通用动作（推门、抬手）会被反复命中 → 靠「非停用汉字 ≥2」压掉一部分，压不掉的仍会出现，故清单只做参考。
- 骨架里人名占比高时（同一主角）→ 靠第 3 条「含动作动词」过滤。
- **异源语料 0 命中**（§4.4）→ 这一项必须用同一故事 ≥3 章的稿子验收，不能用盲评的异源篇（§8 第 3 条）。

### 4.6 规模

11 章 197 条动作分句 → 19,306 对，字符串运算毫秒级；先按「含同一动作动词」分组可再降一个量级（实现时用 Map 索引，不必全对）。

## §5 阈值空位（判据④）

- **口径常数**（允许存在，集中在一处）：≤3 单位、B3 的 ≥3 项与每项 ≤4 单位、B4 的 ≥3 链与 2–7 单位、F 的 ≥5 单位与 L1 ≥5／≥8。集中放 `rules.mjs` 顶部 `export const READINGS_CONSTANTS = {…}` 与 `cross-chapter.mjs` 顶部同名常量，注释写明「口径，不是阈值；阈值由主人给，本卡不设」。
- **不得出现**：`threshold`／`阈值` 字样，以及任何「命中数超过 N 判定为问题」的比较。验收命令（两条，都要求 0 命中）：

```
git grep -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs
git grep -nE "verdict.*(A4|B3|B4)|score.*(A4|B3|B4)" -- scripts/lib/syntax scripts/syntax-check.mjs
```

- 文档侧只写类别与计数口径，不抄原句、不列词条（语料纪律）。

## §6 兼容与 schema

`schemaVersion: 1` → `2`（纯增量，不改既有字段语义）：

| 位置 | 变化 |
|---|---|
| `hits[]` | 增 `sentence_no`、`clause_no`（可选） |
| `readings[]` | 增 `clause_count`／`narrative_clause_count`／`short_clause_count`／`short_clause_ratio`／`narrative_short_clause_ratio`／`readingsOnly` |
| `document` | 增 `pairs[]`、`pairs_truncated` |
| `--stats` | 增 `readings (no verdict)` 段与 `cross-chapter pairs=` 行；`covered=`／`verdict_covered=` 口径不变 |

下游消费者：本仓测试（`syntax-check.test.mjs`）、QA 复算脚本、`--json` 人工取数。退出码不变（0 正常／2 参数·输入·词表错误）；新增开关 `--no-cross-chapter`（默认开，单输入时自动跳过并打 `cross-chapter: skipped (single input)`）。

## §7 代价、顺序、测试对号

### 7.1 改动面

| 文件 | 增减 | 代价 |
|---|---|---|
| `rules.mjs` | +约 90 行（分句切分、读数、A4、B3、B4、常量） | S |
| `cross-chapter.mjs` | 新增约 150 行 | M |
| `syntax-check.mjs` | +约 60 行（pairs、sentence_no、stats 段、schema 2） | S |
| `corpus.mjs` | +约 10 行（表格行／分隔行置空，修既有缺陷） | S |
| `syntax-check.test.mjs` | +约 130 行（13 个 it） | S |
| `docs/research/2026-11-27-syntax-check-category-rules.md` | +约 25 行（三类形态与计数口径） | S |

合计约 335 行代码 + 130 行测试：**一卡可落，M**。

### 7.2 顺序

A 读数与 A4 → B3 → B4 → F 跨章 → docs。F 最后，因为它引入唯一的新文件与新 schema 字段。

### 7.3 测试对号（13 个 it）

| # | 覆盖判据 | 用例 |
|---|---|---|
| 1 | ① | 分句切分与单位计数（含标点、省略号、引号） |
| 2 | ① | 读数五项在两臂上的数值（固定小样本，断言具体数字） |
| 3 | ①⑥ | A4 命中项含 `sentence_no`／`line_no`／`units`，且 `tier=report`、不入 `verdict_covered` |
| 4 | ① | 表格行与分隔行不产生分句（修缺陷的回归用例：含一张表的最小语料） |
| 5 | ② | B3 三正例（3 项、4 项、每项 ≤4 单位）+ 两反例（2 项、含「于是」） |
| 6 | ② | B4 三正例（3 链、5 链、含代词主语）+ 两反例（链内插连接词、长度 8 单位） |
| 7 | ③ | F 强配对（L1 ≥8）一对，断言 `level='strong'` 与排序键 |
| 8 | ③ | F 弱配对（L1=6，改写级）+ 同章不成对 + 人名骨架被排除 |
| 9 | ③ | F 单输入时跳过并打 `skipped (single input)` |
| 10 | ④ | 静态读源码断言不含 `threshold|阈值`（在测试内读文件，不 shell 出去） |
| 11 | ⑤ | 同一输入两次 `--json` 逐字节相同（沿用 :252 的写法，样本扩到多 input） |
| 12 | ⑥ | `--stats` 出现 `readings (no verdict)` 段，且 `verdict_covered` 与改动前同值 |
| 13 | ⑦ | `--no-cross-chapter` 不改变 `hits`，只去掉 `pairs` |

判据⑦的 `check:fast` 与「`package.json` 不动」由落码时的闸门与 `git diff --stat` 自证。

## §8 本卡做不到的三点

1. **②A 的占比不能跨语料比，故它只能是读数不是判据。** 两套语料 8.9%／9.3%（两臂几乎持平）与 9.9%，主人稿 13.5–15.6%，差 1.5 倍；章级区间两臂完全重叠。器件能给出「每章多少、在哪」，不能回答「多少算多」。
2. **②B 的两条形态在现有语料上一次也没出现**，所以「抓没抓到主人判的 ②B」无法用本轮语料证明——落码后必须拿主人稿 1–3 章（或下一批同稿）复测，才有召回可言。这是本卡最大的不确定项。
3. **②F 只能给位置，不能给结论**：同一动作合理复现与桥段重复规则分不开；且异源语料 0 命中，验收必须用同一故事 ≥3 章。7 对全部是改写级，说明「近逐字复制」在现稿里没有，能被抓到的都是改写级重复。

## §9 偏差与未决

**偏差（自报）**
1. 表格行伪命中，踩了两轮：v12 首轮读出 10 条 B4 链、用 `parseInputs` 复算后剩 1 条，追下去发现**根因是 `corpus.mjs:38` 不置空 markdown 表格行**——盲评包文尾的填写表 `| P03 | … |` 被当正文，产出 12 个 3 单位伪分句（同首字 `|`）与 13 个幻影分句。置空后两套语料的 B4 均为 0。**这不是本卡的附带发现，而是必须一并修的缺陷**（已写进 §2.1 第 4 条与测试 #4），否则 A 读数与 B4 都不可信。
2. v8 的「≤3 字占比」曾只以叙述分句为分母（4.7%／3.7%），本卡改为「全部分句为分母 + 叙述子集单列」，两套口径已于 §2.4 并列给出，避免下次再争。
3. 初版 §4.4 把盲评 12 篇当作「不同故事」，实际是 human 6 篇异源 + ai 同故事 6 章；该包里唯一的 F 配对正落在 ai 臂的同故事章之间。已改正，异源 0 对是更正后的读数。

**未决（请裁定，不自行定）**
1. A4 位置清单是否含对白短分句（现定不含，备开关 `--include-dialogue` 默认关）。
2. F 的配对上限：>50 对是否截断（现定截断 + `pairs_truncated`）。
3. B3/B4 是否接受「现在落码、召回等主人稿复测再判」——若要求先证明召回，本卡需等新语料。
4. `docs/research/2026-11-27-syntax-check-category-rules.md` 是否迁到 `docs/design/`（现路径 `check-doc-placement` 0 违规，默认不动）。

## 附录 A 复算命令（只读，可原样跑）

```bash
cd C:/develop/workspace/AI-writer/develop
# 基线（无词表 / 带词表）
node scripts/syntax-check.mjs .runtime/res-eval/blind-eval-v1.md --stats
node scripts/syntax-check.mjs .runtime/res-eval/blind-eval-v1.md --stats --phrases .runtime/res-eval/phrases.v1.json
# 三类实测
node .runtime/res-eval/probe-syntax-v9.mjs .runtime/res-eval/blind-eval-v1.md
node .runtime/res-eval/probe-syntax-v11.mjs .runtime/res-eval/d17-verify/project
node .runtime/res-eval/probe-syntax-v12.mjs
# A 读数（表格行置空后的真值：all=875 short=80 9.1%）
node --input-type=module -e 'import{readFileSync}from"node:fs";import{analyzeSentences,countUnits}from"./scripts/lib/syntax/rules.mjs";import{parseInputs}from"./scripts/lib/syntax/corpus.mjs";const p=".runtime/res-eval/blind-eval-v1.md";let a=0,s=0;for(const c of parseInputs(p,readFileSync(p,"utf8"))){const t=c.text.split("\n").map(l=>/^\s*\|/u.test(l)?"":l).join("\n");for(const x of analyzeSentences(t).sentences)for(const m of x.text.matchAll(/[^，。！？…；：、,;:!?]+[，。！？…；：、,;:!?]*/gu)){const u=countUnits(m[0]);if(!u)continue;a++;if(u<=3)s++}}console.log(`all=${a} short=${s} (${(s/a*100).toFixed(1)}%)`)'
# 判据④基线
git grep -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs ; echo "EXIT=$?"
# 文档放置
node scripts/check-doc-placement.mjs
```

## 附录 B 语料纪律（本卡执行记录）

- 正文与批语原句只落 `.runtime/res-eval/`、`.runtime/d17-verify/`；本件不抄原句、不列词条、不给章名以外的正文片段。
- 探针脚本全部在 `.runtime/res-eval/`（gitignored）；仓内只提零命中骨架与外部 `--phrases` 加载（既有机制，不改）。
- 设计与落码件里出现的数字都是计数与占比，不含可复原的原文。
