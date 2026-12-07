# 句法体检器（syntax-check）十类规则说明

本件说明 `scripts/syntax-check.mjs` 的判定口径：十类 A–J 各抓什么、哪些能出判定（`tier=verdict`）、哪些只作清单（`tier=report`）、为什么不落的类不落、各类已知误报形态。**器件只检不生成**：不调模型、不出改写稿、无新依赖，同一输入两次运行 `--json` 输出逐字节相同。

## 0. 三条底层口径（与仓内既有实现同源，不另造）

1. **单位**：汉字计 1；拉丁字母串按「词」计 1；其余可见码位各计 1；空白与标点不计。口径同 `src/shared/draft-units.ts` 的 `countDraftUnits`。
2. **断句**：`/[^。！？…；;!?]+[。！？…；!?;]*/gu`，与 `src/shared/prose-shape.ts` 的 `SENTENCE_PATTERN` 逐字相同。`.mjs` 不能 import `.ts`，故这是仓内第二份拷贝，两处改一处必须同步另一处。
3. **对白**：句中出现 `「『“"”` 任一即算对白句；A、B1 只对叙述句生效，B2 只对对白句生效。

另有一条实现层的边界：断句会把收尾的闭引号单独切出（`"…”`），零单位残片不算句，直接丢弃——否则 B2 会把同一个对白计两遍。

## 1. 十类定义与去处

层级：**判定**＝可对单章给「命中/未命中」且过了误报闸门的规则；**清单**＝只出候选行供人审；**读数**＝照常报数、不进判定集、不进 prompt；**不落**＝纯规则抓不到，在 `unsupported` 里留占位。

| 类 | 名称 | 规则 | 判什么 | tier | 依据 | 已知误报形态 |
|---|---|---|---|---|---|---|
| A | 断句切碎、句号错位 | A1/A2/A3 | 极短句紧跟长句、句末悬空功能词、单字叙述句 | report（读数，不判罚、不进 prompt） | 逐章密度两臂区间重叠，且「连排短句」方向相反（名家 0.29 vs 生成 0.00 每千字），当判据会系统误报人类稿 | 合法短句「他停住。」、人名单独成句、章末点题句、对白短应答（已排除对白） |
| B | 短句四不像 | B1/B2 | 无状语外壳的裸短叙述句、极短对白 | report（读数，不判罚、不进 prompt） | 逐章不判（名家最密 5.20 > 生成最疏 1.68）；语料级聚合才成立 | 干净动作句「他点头。」、合法简洁对白、拟声单句成段[示例·非语料] |
| C | 清单式描写 | C1 | 章内 2–4 字片段复现 ≥3 次，取最高 4 个 | report | 实测两臂密度 7.05 vs 6.74（比约 1.00），零区分度；「删掉不损失因果」是语义判断 | 人名/地名/称谓高频、同场景道具的必要复现 |
| D | 生造词与残缺比喻 | D1 | 有比喻标记、`units ≤ 14`、无「一样/似的/般/那样」落点 | report | 实测 0.59 vs 0.56（比约 1.00）；「本体喻体量级不匹配」需世界知识 | 合法短比喻「像刀割」、成语内嵌「如」、落点在后一句 |
| E | 逻辑与物理自相矛盾 | — | 不落 | — | 判「相邻句方位/程度/时间互斥」需空间模型与实体状态跟踪；只做互斥词对会把个别语料当规律 | — |
| F | 人物道具凭空出现 | F1 | 称谓首次出现时前 300 字无引入动作词与复现 | verdict | 名家 0 条 / 生成 5 条，分布分散，闸门过线 | 自称「老身」类、章首交代人物（前 200 字不报）、不带姓的通用称谓 |
| G | 系统腔/术语出戏 | G1 | 词表命中，带 `requires: setting-domain` | report | 设定域无法自动判，同一个词在都市/科幻设定里合法；须人判 | 都市/科幻/游戏面板设定下的合法用法 |
| H | AI 高频套路 | H1 | 词表逐条计数，命中条数 ≥1 即章级命中 | verdict | 名家 0 条 / 生成 17 条；绝对值口径（不用密度比，见下） | 人类写手的同类描写、武侠/刑侦常规生理描写 |
| I | 信息密度低 | — | 不落 | — | 「每千字推进事件数」需事件抽取（实体-事件图），纯规则无入口；C1 复现密度只作旁证 | — |
| J | 主语静默切换 | — | 不落 | — | 判相邻分句主语不一致需句法/依存分析，判「状态用动作句式」需词性标注；不新增依赖把这条路封死 | — |

`unsupported` 占位带缺什么：E `needs-spatial-model`、I `needs-event-graph`、J `needs-syntax`。占位保留是为了下游 schema 不断档，不是「检过了」。

**去处一览**：判定项只有 H、F（`tier: verdict`）；C 维持出卡；D、G 出卡；A、B、C、D、G 一律不进判定集；E、I、J 不落。A、B 只报读数，与 C、D、G 的「清单」不是一个口径，也与「不落」不同——它们照常算数、照常打印，只是不参与判罚。

## 2. C / D / G 为什么出卡（判为清单，不给判定）

三类的共同点：**规则能出候选，但候选与「真问题」之间的距离是语义距离，阈值补不上**。

- **C 零区分度**：两臂每千字密度几乎相等（7.05 vs 6.74），密度比落在 1.00 附近。任何阈值都会同时切到人类稿。加上没有分词器，n-gram 会把人物名、地名一并抓进来，进一步污染。
- **D 比约 1.00**：只抓得住「比喻短且无落点」这一形态，而两臂各 2 条。真正的「生造搭配」要词义判断，本器件给不出。
- **G 需设定域输入**：系统提示式的说法（面板、数值、规则播报一类语汇）在玄幻里出戏，在都市/科幻里是白话。判定设定域等于让模型读全文，与「只检不生成、纯规则」直接冲突，所以输出强制带 `requires: setting-domain`，由人裁定。具体命中词条只在 `.runtime` 的实测词表里，本件不列。

C 在上一轮评审里已被判「零区分度、出卡」，因此分母口径（49 条）与门槛计算里不含 C/D/G 的判定贡献。

## 3. E / I / J 为什么不落

- **E**：矛盾的判定对象是「两个陈述在同一世界模型下不能同时为真」。纯规则只能枚举词对（很远 × 传不远），换场景立刻失效，写进规则就是把个别语料当规律。
- **I**：信息密度需要「事件」这个中间层——谁做了什么、推进了什么。没有事件抽取，规则只能数长度和复现，而长度与密度不等价。
- **J**：主语切换、词性错乱都以分词与依存句法为前提。本卡禁用新依赖（无分词器），所以只在设计上留了 0.20 置信的形态候选，本实现未启用，也不计入召回。

## 4. 词表与版本口子（判据 7）

- 仓内只提交零命中骨架 `scripts/lib/syntax/phrases.skeleton.json`（`version: v2`、`H: []`、`G: []`），保证默认运行不产生任何词表命中；骨架的 `version` 与实测词表对齐，避免两处版本号打架。
- 实测词表落 `.runtime/res-eval/phrases.v1.json`（不入库），`version: v2`；H 分三组共 12 条（生理反应 6、残缺比喻 3、表情与气场 3），G 共 4 条（系统腔术语）。逐条词条只在该 `.runtime` 文件里，仓内不出现。
- 扩词或扩规则必须同步改 `version` 并重跑 `--stats`，把覆盖读数一并更新。`--json` 会把 `tool.phrasesVersion` 写进输出，用来对账「这次读数是哪版词表跑的」。
- 词表正文不入库，是本器件的硬纪律：入库即等于把语料片段带进仓（`.runtime/` 之外一律视为泄漏）。

## 5. 本轮实测读数（`.runtime/res-eval/blind-eval-v1.md`，49 条可计片段）

**验收口径＝带 `--phrases` 跑**：判据 3 的数只有带实测词表时才成立，命令见 §6 第一条。下面第一组（带词表）是验收读数；第二组（无词表，默认骨架）只作对照——无词表时 H 被 disabled、判定集缩小，得 `covered=15/49`、`verdict_covered=3/49`，这两行**不是回归**，不能拿来对判据 3 的门槛。**判罚只看 `verdict_covered`（判定集＝H+F，`rules.mjs` 里唯二 `tier: verdict`）；`covered` 含 A/B，只是读数，不判罚、不进 prompt。**

带词表（`--phrases .runtime/res-eval/phrases.v1.json`）：

```
covered=30/49 (readings only, range=A/B/H/F)
verdict_covered=20/49
denominator: T=49 (51 quoted fragments - 2 summary-only, non-countable)
```

无词表（默认骨架，H 移出判定集）：

```
covered=15/49 (readings only, range=A/B/H/F)
verdict_covered=3/49
H: disabled (no phrase table)
```

逐类闸门（带词表，human/1k vs ai/1k；**表格行置空后重测**，修前读数见 §8.4）：A 0.59 / 3.13 pass-report；B 1.76 / 5.97 pass-report；C 7.05 / 6.83 FAIL-report；D 0.59 / 0.57 FAIL-report；F 0 / 1.42 pass-verdict；G 0 / 1.42 pass-report；H 0 / 4.84 pass-verdict。A/B 的 ai 侧回落在 §8.4 有解释：修前把盲评包文尾的填写表当正文读了进来。

两点必须写明：

1. **达标靠扩表，不是靠调阈值**。v1（8 条）时 `verdict_covered` 只有 9，不到 0.28 线；扩到 12 条才到 20。增益主要来自一条「动作套话」类词条（去表即回落，读数回到 12 附近，词条原文只在 `.runtime` 词表里）。这是词表覆盖面问题，与阈值无关——门槛、分母口径、C/D/G 的归类一个都没动。
2. **`--stats` 读数与「零命中默认」是两件事**。判据要求的两组读数分别取自带词表与不带词表的两次运行，不能互相顶替。

## 6. 复算命令

```
node scripts/syntax-check.mjs .runtime/res-eval/blind-eval-v1.md --stats --phrases .runtime/res-eval/phrases.v1.json
node scripts/syntax-check.mjs .runtime/res-eval/blind-eval-v1.md --stats
node scripts/syntax-check.mjs .runtime/res-eval/blind-eval-v1.md --json --phrases .runtime/res-eval/phrases.v1.json
node scripts/syntax-check.mjs .runtime/res-eval/blind-eval-v1.md --extract-rejects .runtime/res-eval/syntax-rejects-v1.json
```

`--extract-rejects` 的目标路径解析后不在 `.runtime/` 之内即退出码 2、不写文件（语料纪律）。

## 7. 与设计件的一致性说明

十类定义取自 `.batch/night/reports/s1-syntax-check-design-20261127.md` 的逐类条目与收口表；C 出卡、J「连候选一起砍」、无词表必须打 `H: disabled (no phrase table)` 三条按 `s1-criteria-revision-20261127.md` 的裁定执行。派单引用的 `blind-eval-v1-synthesis-20261127.md` 在本工作树内未找到，故以设计件与裁定件为准。

判据③的原始要求按裁定拆成 ③a（`verdict_covered`，唯一判罚项，门槛 ≥0.28）与 ③b（`covered`，A/B 读数，只作观察）；主人 2026-11-27 12:21 裁：判定集只有 H+F，A/B 降为读数、不进 prompt，本件读数同时给出两行。

## 8. 扩三类读数：A 只出数 / B 清单形态 / F 跨章（2026-11-30）

在既有十类之外加了三件**只给位置、不判好坏**的件。三类一律 `tier: report`，**不进 `verdict_covered`、不进误报闸门**；`verdict_covered` 仍只由 H＋F 决定（带词表 20/49 不变）。它们落在 `scripts/lib/syntax/rules.mjs` 的 `READING_RULES` 表里，与 `RULES` 分表存放（`RULES` 的长度被既有测试钉在 10，本卡不动既有断言）；跨章一件是独立模块 `scripts/lib/syntax/cross-chapter.mjs`。

### 8.1 三件的计数口径（只写口径，不抄原句、不列词条）

| 件 | 形态 | 输出 | 落点 |
|---|---|---|---|
| A 读数（含 A4） | 分句级：以 `，。！？…；：、` 与半角对应符切分，单位＝汉字数；分子＝单位数 ≤3 的分句 | `--stats` 每章一行给两组数：全部分句 `clauses/short`、叙述分句 `narr/shortNarr`，各自标 `denominator=all`／`denominator=narrative`，末尾给汇总行；A4 逐条给「章号｜句序号｜行号｜字数」，默认**含对白** | `rules.mjs`：`READINGS_CONSTANTS`／`CLAUSE_PATTERN`／`splitClauses`／`clauseReadings`／`a4` |
| B3 顿号并列链 | 一句内 ≥3 个顿号并列项、每项 ≤4 单位，且全句不含主次连接词 | 句序号／行号／项数 | `rules.mjs`：`b3` |
| B4 同构短分句链 | 连续 ≥3 个分句、每句 2–7 单位、首字相同、链内无连接词 | 首分句句序号／行号／链长；命中后跳过整条链，避免同一链重复报 | `rules.mjs`：`b4` |
| F 跨章桥段重复 | 叙述动作分句（≥5 汉字且含动作动词字）两两求最长公共连续子串 L1；L1 ≥5、含动作动词字、非停用汉字 ≥2、章号不同即配对；L1 ≥8 记复制级，5–7 记改写级 | `章A:行 ↔ 章B:行` ＋ `l1`／`level`；按相似度降序，最多列 20 对，超出打 `pairs_truncated` 并打「共 N 对，已列前 20」 | `scripts/lib/syntax/cross-chapter.mjs` |

`READINGS_CONSTANTS` 只固定「怎么数」（多少单位算短分句、几项算并列链、骨架取多长），**不含任何「多少算多」的比较**；判定面由主人另行给定，本卡不设。源码里检索 `threshold`／中文同名说法均为零命中。

### 8.2 读数与判定在输出上物理分开

- `--stats` 新增独立段 `readings (no verdict)`，逐章与汇总都在该段内；`covered=`／`verdict_covered=` 两行口径与位置不变。
- `--json` 的 `readings[]` 每条带 `readingsOnly: true`，并增 `clause_count`／`narrative_clause_count`／`short_clause_count`／`narrative_short_clause_count`／`short_clause_ratio`／`narrative_short_clause_ratio`。
- `hits[]` 增 `sentence_no`（章内句序号，1-based）与可选的 `clause_no`／`ruleId`／`narrative`／`readingOnly`；读数的命中 `tier` 恒为 `report`。
- `document` 增 `pairs[]` 与 `pairs_truncated`；`--no-cross-chapter` 只清空 `pairs`，不动 `hits`。
- `--narrative-only` 只切读数视角（只打 `denominator=narrative`），不改命中集合。

### 8.3 本卡做不到的三点（别当已验证）

1. **A 的占比不能跨稿当判据**：两套语料 8.9%／9.3%（同故事 11 章 9.9%）几乎持平，主人稿 13.5–15.6% 差 1.5 倍量级，章级区间两臂重叠。器件只能说「每章多少、在哪」，答不了「多少算多」。
2. **B 的召回未证**：B3／B4 在盲评包 875 分句、同故事 11 章 2,194 分句上本轮实测均为 **0 命中**（设计包 §3.2 记 11 章样本 B3 曾 1 处，本卡未能复现，原因未定位，**标不确定**）。规则可写、可测、确定性可验，但「能不能抓到主人判的 ②B」要等主人稿复测。
3. **F 只能给位置**：异源章之间不产出；同一故事 11 章 7 对**全部是改写级**（5–7 字骨架）、0 对复制级，且「人物习惯动作跨章复现」与「桥段复制」规则分不开。验收必须用同一故事 ≥3 章。

### 8.4 顺带修的既有解析缺陷（判据 8）

`scripts/lib/syntax/corpus.mjs` 的 `parseInputs` 原来只置空批语行与分隔行，**不置空 markdown 表格行**；盲评包文尾的填写表因此被当正文，竖线被切成 3 单位分句。修法：增 `TABLE_LINE`／`TABLE_RULE` 两条形态，与批语行一样置空、保行号。

| 读数 | 修前（派单方实测基线，本卡未复测） | 修后（本卡实测） |
|---|---|---|
| 盲评包 A：`all` 分句 | 888 | **875** |
| 盲评包 A：`short`（≤3 单位） | 92 | **80** |
| 盲评包 B4 命中 | 1（伪） | **0** |

同故事 11 章：`clauses=2194 short=217 (9.9%) | narr=1639 shortNarr=104 (6.3%)`；跨章 `pairs=7 (strong=0 weak=7)`。

