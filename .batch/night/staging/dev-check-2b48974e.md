# 卡 2b48974e 验收侧准备（判据 4／测试对号／判据 8 基线）

From: dev-check-2b48974e · developer（AI writer项目组）
To: 大肥鱼@主身

> 起点 `0519e0eeee75792f314e9d1bb73ef12054822f90`（= 槽位 `wt-s1b` 的 base）。
> 本轮只读：未改产品码、未改测试、未 commit、未 push；语料只读 `develop/.runtime/res-eval/blind-eval-v1.md`，本件不抄原句、不列词条。
> 复算用的起点器件是从 git blob 抽到 `.runtime/dev-check-2b48974e/base/` 跑的，SHA256 与起点逐字节一致（`rules.mjs` `1d7a5ad61d8f22dd…`、`corpus.mjs` `fdf8b3b1ca5299b1…`、`gate.mjs` `49a40ee9e2b57e90…`）。

## §1 判据 4：验收命令与期望输出

### 1.1 判词命令（卡面原文，不动）

```bash
git grep -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs
```

**起点 `0519e0eee` 的实际输出：无输出（零行）**。退出码：

```
$ git grep -nE "threshold|阈值" 0519e0eee -- scripts/lib/syntax scripts/syntax-check.mjs ; echo "EXIT=$?"
EXIT=1
```

> `EXIT=1` 在 `git grep` 里就是「没有任何命中」，不是错误（错误是 2）。零行＋EXIT=1 才是合格。

第二条（我方设计 §5 补的，防「换个词写阈值」）：

```bash
git grep -nE "verdict.*(A4|B3|B4)|score.*(A4|B3|B4)" -- scripts/lib/syntax scripts/syntax-check.mjs
```

起点同样**无输出 / EXIT=1**（已实测）。

### 1.2 「修后须与起点逐字相同」怎么判

三档，按顺序用；1.2.1 是判词，1.2.2／1.2.3 是防漏。

**1.2.1 首选：空输出＋EXIT=1，且新文件也被覆盖**

坑：`git grep` **默认不搜未跟踪文件**——本卡要新增 `scripts/lib/syntax/cross-chapter.mjs`，不 `add` 就搜不到，会假过。两种解法任选（都在 `wt-s1b` 里跑）：

```bash
# 解法 A：先登记意图（不暂存内容），git grep 就能看到新文件
git add -N scripts/lib/syntax/cross-chapter.mjs
git grep -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs ; echo "EXIT=$?"

# 解法 B：git grep --untracked（本机 git 2.56 实测可用）
git grep --untracked -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs ; echo "EXIT=$?"
```

期望两边都是**零行＋EXIT=1**。若解法 A 命中 `cross-chapter.mjs`，那就是真违规，不是工具问题。

**1.2.2 次选：与基线文件 diff（机器判「逐字相同」）**

基线我已落盘，只用一次：

```bash
# 起点基线（已生成：0 字节，EXIT=1）
git grep -nE "threshold|阈值" 0519e0eee -- scripts/lib/syntax scripts/syntax-check.mjs > .runtime/dev-check-2b48974e/grep-baseline.txt ; echo "EXIT=$?"
wc -c .runtime/dev-check-2b48974e/grep-baseline.txt     # 期望 0

# 修后
cd ../wt-s1b
git grep --untracked -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs > ../develop/.runtime/dev-check-2b48974e/grep-after.txt ; echo "EXIT=$?"
cd ../develop
diff -u .runtime/dev-check-2b48974e/grep-baseline.txt .runtime/dev-check-2b48974e/grep-after.txt && echo IDENTICAL
```

`IDENTICAL` 才算过。两个文件都是 0 字节时 `diff` 也返回 0，故 `wc -c` 两行都为 0 即等价。

**1.2.3 补强：绕过 git 直接搜工作树（覆盖未跟踪＋未登记）**

```bash
grep -rnE "threshold|阈值" ../wt-s1b/scripts/lib/syntax ../wt-s1b/scripts/syntax-check.mjs ; echo "EXIT=$?"
```

期望零行＋EXIT=1。这条不替代 1.2.1，只在 1.2.1 因为 `add -N` 漏登记时兜底。

### 1.3 文档侧不要用全仓 grep 判（会误杀）

判据 4 的命令范围只有 `scripts/`。若有人扩到 `-- docs/`，起点就已经有大量既存命中（阈值一词在架构稿里到处都是），**必然误判不合格**。

本卡实际改的那一份器件文档是 `docs/research/2026-11-27-syntax-check-category-rules.md`，它**起点就带 3 处「阈值」散文**：

```
0519e0eee:docs/research/2026-11-27-syntax-check-category-rules.md:36:…阈值补不上…
0519e0eee:docs/research/2026-11-27-syntax-check-category-rules.md:38:…任何阈值都会同时切到人类稿…
0519e0eee:docs/research/2026-11-27-syntax-check-category-rules.md:81:…不是靠调阈值…
```

这三处讲的是「阈值救不了语义距离」，不是阈值常量，**不构成违规，也不许在修后顺手删**（删了反而改动了既有结论）。文档侧只看「有没有新增」：

```bash
git diff 0519e0eee -- docs/research/2026-11-27-syntax-check-category-rules.md | grep -E '^\+.*(threshold|阈值)' ; echo "EXIT=$?"
```

期望零行＋EXIT=1。文档里允许出现判据 4 允许的**口径常数**（`READINGS_CONSTANTS`：≤3 单位、B3 的 ≥3 项／每项 ≤4 单位、B4 的 ≥3 链／2–7 单位、F 的 ≥5 单位与 L1 ≥5／≥8），但必须写成「口径，不是阈值」，且不得有「超过 N 即判问题」的比较。

## §2 测试对号表

### 2.1 既有 24 条（`scripts/__tests__/syntax-check.test.mjs`，起点 287 行）：一条都不许改

| 行 | 用例（it 原文前缀） | 保护什么 |
|---|---|---|
| 42 | 中文单位只算汉字，标点与空白不计 | 单位口径（三类读数都靠它） |
| 48 | 断句沿用 SENTENCE_PATTERN，行号与列号可指回原文 | 行号可回指（判据 1/2/3 的位置可信度） |
| 55 | 含引导号即视为对白，其余算叙述 | narrative 判定 |
| 63 | A1 抓极短句紧跟长句 | 既有 A 类 |
| 71 | A2 抓句末悬空功能词，A3 抓单字叙述句 | 既有 A 类 |
| 78 | B1 只对无外壳的裸短叙述句生效，B2 只管对白 | **B1/B2 既有逻辑（本卡不许动）** |
| 84 | C1 只留章内高频复现的 2–4 字片段，最多四个候选 | 既有 C 类 |
| 91 | D1 抓「有比喻标记、极短、无落点」的残缺比喻 | 既有 D 类 |
| 101 | 姓+称谓首次出现且前 300 字无引入时报 | **F1（`rules.mjs:294`）** |
| 107 | 自称与普通名词靠姓表过滤，不报 | **F1 排除表** |
| 114 | 有引入动作词时不报；章首 200 字内不报 | **F1 边界** |
| 121 | H 逐条计数，G 命中带 requires=setting-domain | **H1（`rules.mjs:296`）/G1** |
| 131 | 词表为空时两条规则都零命中（默认骨架是零词表） | **判据 6 的 H disabled 语义** |
| 138 | A 类读数含均长、P50 与 ≤5 字占比 | 既有读数（新增字段只能加，不能改这三项语义） |
| 145 | 两臂密度不过 1/3 线即降 report 并产 WARN | **`gate.mjs` 1/3 线（本卡不许动）** |
| 156 | 过线时保持设计口径 tier；没有臂标签时按设计口径 | tier 判定 |
| 169 | 规则表与不落清单的字段齐全且类目一致 | `RULES`/`UNSUPPORTED` 结构（新增 A4/B3/B4 要过这条） |
| 202 | 按篇切分且行号与文件一致，批语只取被引片段 | **`parseInputs`（判据 8 改的就是它）** |
| 211 | 命中句前后各一句归一化后包含片段即算覆盖 | 召回口径 |
| 252 | 同一输入跑两次 --json 输出逐字节相同 | **判据 5** |
| 264 | 没有 --phrases 时打 H: disabled 并把 H 移出判定集 | 判据 6 |
| 272 | --extract-rejects 拒绝写成 .runtime/ 之外的路径 | 语料纪律 |
| 279 | 未知参数与缺失输入都退出 2 | CLI 契约 |
| 284 | 归一化只去空白与标点，保留汉字与字母 | `normalizeForMatch`（F 配对与召回共用） |

**「一条都不许改」的机器判法**（比看 diff 硬）：只增不改。

```bash
cd ../wt-s1b
git show 0519e0eee:scripts/__tests__/syntax-check.test.mjs | grep -oE "it\('[^']+'" | sort > ../develop/.runtime/dev-check-2b48974e/it-before.txt
grep -oE "it\('[^']+'" scripts/__tests__/syntax-check.test.mjs | sort > ../develop/.runtime/dev-check-2b48974e/it-after.txt
cd ../develop
comm -23 .runtime/dev-check-2b48974e/it-before.txt .runtime/dev-check-2b48974e/it-after.txt   # 必须为空：没有删/改既有用例
wc -l .runtime/dev-check-2b48974e/it-before.txt .runtime/dev-check-2b48974e/it-after.txt      # 必须 24 / 37
```

`comm -23` 出任何一行 ⇒ 有既有用例被删或改名 ⇒ 判据 6 不过（既有用例是「不破口径」的证据，改名等于换判据）。
行号位移不算违规（新增 it 会顶行号），**用例文本集合与断言内容才算**。

### 2.2 新增 13 条 → 卡判据号（落码后回执必须回填「文件:行」）

行号现在不存在（测试还没写）。下表 `行` 列留空，由豆包回执填，QA 用 §2.1 的 `it(` 提取命令对一遍。

| # | 判据 | 用例 | 断言要点（缺一条就算没写） | 行 |
|---|---|---|---|---|
| 1 | 1 | 分句切分与单位计数（含句末标点、省略号、引号） | 分句数、每句 units、行号/列号可回指 | 待填 |
| 2 | 1 | 读数五项在两臂固定小样本上的数值 | 断言**具体数字**（不是「大于 0」） | 待填 |
| 3 | 1、6 | A4 命中项含 `sentence_no`/`line_no`/`units`，`tier='report'` | 该命中**不进** `verdict_covered` | 待填 |
| 4 | **8** | 表格行与分隔行不产生分句 | 含一张表的最小语料 → 分句数等于正文句数；表行贡献 0 | 待填 |
| 5 | 2 | B3 三正例（3 项/4 项/每项 ≤4 单位）＋两反例（2 项/含「于是」） | 正例命中、反例零命中 | 待填 |
| 6 | 2 | B4 三正例（3 链/5 链/含代词主语）＋两反例（链内插连接词/单链 8 单位） | 正例命中、反例零命中 | 待填 |
| 7 | 3 | F 强配对（L1 ≥8）一对 | `level='strong'`＋排序键（章号→行号） | 待填 |
| 8 | 3 | F 弱配对（L1=6 改写级）＋同章不成对＋人名骨架排除 | 三种情形各一条断言 | 待填 |
| 9 | 3 | F 单输入时跳过 | 打 `cross-chapter: skipped (single input)`，`pairs=[]` | 待填 |
| 10 | 4 | 静态读源码断言不含 `threshold`/`阈值` | 测试内读文件，**不 shell 出去**（跨平台） | 待填 |
| 11 | 5 | 同一输入两次 `--json` 逐字节相同（样本扩到多 input） | 两次字符串全等 | 待填 |
| 12 | 6 | `--stats` 出现 `readings (no verdict)` 段 | 且 `verdict_covered` 与改动前**同值**（带词表时 20） | 待填 |
| 13 | 6 | `--no-cross-chapter` 只去 `pairs` | `hits` 逐字节不变 | 待填 |

### 2.3 不得改动的产品行（改了就是越界，不是判据问题）

| 位置 | 内容 | 本卡允许的相邻动作 |
|---|---|---|
| `scripts/lib/syntax/rules.mjs:294` | F1 判定入口（tier `verdict`） | 不许改；只可在别处读它的结果 |
| `scripts/lib/syntax/rules.mjs:296` | H1 判定入口（tier `verdict`） | 同上 |
| `scripts/lib/syntax/rules.mjs:269` | `h1` 实现 | 不许改 |
| `scripts/lib/syntax/rules.mjs:256` | `g1` 实现 | 不许改 |
| `scripts/lib/syntax/rules.mjs:286-299` | `RULES`／`UNSUPPORTED` 表结构 | 只许**追加** A4/B3/B4 三行，不许重排、不许改既有 id/tier |
| `scripts/lib/syntax/gate.mjs` | 1/3 线（`humanPer1k <= aiPer1k/3`） | 不许动 |
| `scripts/syntax-check.mjs:29` | `COVERAGE_RANGE = ['A','B','H','F']` | 不许动（判据 6 的 `verdict_covered` 就靠它） |

### 2.4 覆盖矩阵（哪条判据靠测试、哪条靠命令）

| 判据 | 靠测试 | 靠命令/读数（回执里贴） |
|---|---|---|
| 1 A 只出数 | #1 #2 #3 | `--stats` 的 `readings (no verdict)` 段 + `hits` 里 A4 的 `tier` |
| 2 B 给位置 | #5 #6 | 盲评语料上 B3/B4 命中数（可 0，但要能出位置） |
| 3 F 给位置 | #7 #8 #9 | 同故事 ≥3 章跑一次，`pairs` 非空且 `level` 分布 |
| 4 阈值空位 | #10 | §1 的两条 grep |
| 5 确定性 | #11 | 两次 `--json` 的 sha256 |
| 6 不破口径 | #12 #13 ＋ 既有 24 条 | `verdict_covered=` 与起点同值（带词表 20/49） |
| 7 依赖/闸门/语料 | — | `package.json` 未动（`git diff --stat`）、`pnpm check:fast`、语料只在 `.runtime/` |
| 8 表格行缺陷 | **#4** | §3 的 888→875 对照 |

## §3 判据 8：修前基线复算与修后检查点

### 3.1 复算方法与口径（口径写错就复现不出 888/92）

起点器件从 `0519e0eee` 抽到 `.runtime/dev-check-2b48974e/base/`，直接 import `parseInputs` 与 `countUnits`，**分句口径＝句末标点＋逗号／顿号／冒号**（`[^。！？…；!?;，,、：:]+[。！？…；!?;，,、：:]*`）：

```bash
node .runtime/dev-check-2b48974e/probe-criterion8.mjs
```

**口径唯一性的实证**（同一批语料，只换切分式跑）：

| 切分式 | 修前 all/short | 修后 all/short |
|---|---|---|
| 句级（既有 `SENTENCE_PATTERN`） | 362 / 29 | 349 / 17 |
| 句级＋逗号顿号 | 871 / 82 | 858 / 70 |
| 句级＋逗号（不含顿号） | 868 / 80 | 855 / 68 |
| **逗号级＋顿号＋冒号** | **888 / 92** | **875 / 80** |

只有最后一档能复现负责人报的 `888/92`，故 A 读数就是这一档。**若回执给的修前不是 888/92，先怀疑口径（少了顿号或冒号），不要改数字去凑。**

### 3.2 修前读数（起点原样，表格行被当正文）

```
== 修前 raw（表格行入正文）
all=888 short=92 (10.4%)
narrative=732 narrative_short=66 (9.0%)
P12=116 | per_input: P01=67 P02=57 P03=78 P04=78 P05=69 P06=81 P07=66 P08=82 P09=55 P10=67 P11=72 P12=116
b4=1
  B4 P12:361 len=12 first="|"
table_lines=32 (行号 5,6,7,8,9,13,43,66,95,131,162,203,222,261,273,288,310,355,359,360,361,362,363,364,365,366,367,368,369,370,371,372)
```

读法：
- `all=888` 含 **13 个幻影分句**，全部落在 P12（116 vs 修后 103）；
- `short=92` 里有 12 个是表行被切出来的「3 单位分句」；
- B4 那 1 条链 `len=12`、首字 `"|"`、起点行 `P12:361`——**表行伪装成同构短分句链**，这就是判据 8 要消掉的那条伪命中；
- 表格行共 32 行，其中 `359–372` 是文尾「填写表」的数据行与分隔行，`310`／`355` 是表头前的分隔。

### 3.3 修后应达（表格行／分隔行置空）

```
== 修后 clean（表格行置空）
all=875 short=80 (9.1%)
narrative=719 narrative_short=54 (7.5%)
P12=103 | per_input: P01=67 P02=57 P03=78 P04=78 P05=69 P06=81 P07=66 P08=82 P09=55 P10=67 P11=72 P12=103
b4=0
```

三个检查点，全过才算判据 8 过：

**检查点 1：总数 888→875、短句 92→80**

```bash
cd ../wt-s1b
node scripts/syntax-check.mjs --json --stats C:/develop/workspace/AI-writer/develop/.runtime/res-eval/blind-eval-v1.md > out.json 2> stats.txt
node -e "const d=require('./out.json');const s=(k)=>d.readings.reduce((a,r)=>a+(r[k]??0),0);console.log('all='+s('clause_count'),'short='+s('short_clause_count'),'P12='+d.readings.find(r=>r.id==='P12').clause_count,'b4='+d.hits.filter(h=>h.category==='B4').length);"
```

期望一行：`all=875 short=80 P12=103 b4=0`。

> `out.json` 留到检查点 2 用完再删（下面的 `rm -f` 只出现在 2.2 末尾）。`readings[].id` 与 `hits[].category` 是起点 schema 1 就有的字段（`scripts/syntax-check.mjs:127`、`:136`），改为 schema 2 后名字不许变。

**检查点 2：B4 伪命中消失，且不是靠关规则**

```bash
node -e "const d=require('./out.json');console.log(d.hits.filter(h=>h.category==='B4').length)"
rm -f out.json stats.txt          # 两处读数取完再删，别留 porcelain
```

期望 `0`。同时要证明规则还活着（不是把 B4 删了）：用一条人造链（3 个 2–7 单位、首字相同、无连接词的叙述句）跑一次，`hits` 必须出 1 条 B4——这条由测试 #6 的正例断言覆盖，QA 只要确认 #6 存在且是**正例断言**即可。

**检查点 3：单张表不产生分句（最小用例，判据 8 的直接证明）**

```bash
printf '## P01\n| A | B |\n|---|---|\n| 1 | 2 |\n正文一句。\n' > table-min.md
node scripts/syntax-check.mjs --json table-min.md | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const d=JSON.parse(s);console.log('clauses='+d.readings[0].clause_count)})"
rm -f table-min.md
```

期望 `clauses=1`（只有「正文一句。」）。起点器件上这条用例实跑是 `raw: clauses=3 (2u,2u,4u)` → `blanked: clauses=1 (4u)`，所以读数会说话：
- 得 `1` ＝两条都置空（过）；
- 得 `2` ＝只置空了分隔行（`TABLE_RULE` 有、`TABLE_LINE` 缺或漏了前导空格）；
- 得 `3` ＝一行都没置空；
- 得 `4` ＝连表头也被切多了一段，`TABLE_LINE` 写得太宽。

### 3.4 偏差与落码时的三个常见错

1. **只置空分隔行**：`all` 会落在 876–880 之间，`P12` 会 >103。`TABLE_RULE` 与 `TABLE_LINE` 两条都要，且都要 `^\s*` 前缀（表格可能带前导空格）。
2. **把置空写在 `analyzeSentences` 里**：不行。置空必须在 `parseInputs` 的 `body` 拼装处（`corpus.mjs:38` 那个函数），否则 `--extract-rejects` 与召回会跟着变，判据 6 破。
3. **修后 `verdict_covered` 变了**：判据 8 只许动分句口径，不许动判定集。带 `--phrases` 时修后仍须 **20/49**（起点同值）；若变 21 或 19，说明 A4/B3/B4 串进了 `COVERAGE_RANGE`。

## §4 自查

| 项 | 命令 | 读数 |
|---|---|---|
| 起点存在性 | `git cat-file -t 0519e0eeee75792f…` | `commit` |
| 起点 vs HEAD 在 `scripts/` 的差 | `git diff --quiet 0519e0eee HEAD -- scripts/ ; echo $?` | `0`（我方 `scripts/` 未被后续提交动过，起点件即现役件） |
| 抽取器件与 blob 一致 | `sha256sum .runtime/dev-check-2b48974e/base/scripts/lib/syntax/*.mjs` | `1d7a5ad6…` / `fdf8b3b1…` / `49a40ee9…`（内容与起点一致；git blob 名不同属正常，blob 是 `sha1(blob header+内容)`） |
| 判据 4 两条命令起点输出 | §1.1 | 零行 / `EXIT=1` ×2 |
| 基线复算 | `node .runtime/dev-check-2b48974e/probe-criterion8.mjs` | 修前 `888/92`、修后 `875/80`、b4 `1→0` |
| grep 基线文件 | `wc -c …/grep-baseline.txt` | `0`（EXIT=1） |
| 最小用例 | `node .runtime/dev-check-2b48974e/probe-table-min.mjs` | `raw: clauses=3 (2u,2u,4u)` → `blanked: clauses=1 (4u)` |
| 既有测试条数 | `git show 0519e0eee:…/syntax-check.test.mjs \| grep -cE "^\s*it\("` | `24` |
| 起点测试文件行数 | 同上 `wc -l` | `287` |
| 本轮 git 状态 | `git status --porcelain` | 仅他人既有件；我未新增被跟踪文件（复算脚本全在 `.runtime/`，gitignored） |

未决两条：
1. 判据 8 的「修前 888/92」是我按逗号级口径复算的**同一批语料读数**，与负责人实测一致；若豆包回执报出别的修前数字，按 §3.1 先核口径，不要直接采信它的数字作为对照。
2. §1.3 的文档侧判法（只判新增、不判既存）属我对卡面的解释，若 QA 认为判据 4 应覆盖 `docs/`，请 admin 裁定后再进验收——本件只陈述事实与风险，不代替裁定。
