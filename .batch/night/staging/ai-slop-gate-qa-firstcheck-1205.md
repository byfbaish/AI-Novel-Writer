执行方：QA

# CARD-1205 · AI 味三层闸门 · 首验判词

> 验收对象：分支 `card/ai-slop-gate` @ HEAD **`d6e6604c8`**；基线 `exp/mainline-1119` @ `376a633e5`
> 判据：`.batch/night/staging/ai-slop-gate-acceptance-1205.md`（22 阻断／7 观察／md5 `cea5eb96c28b874645e7253e2d4db4d9`）
> 实施回执：`.batch/night/staging/ai-slop-gate-impl-report-1205.md`（17,198B／242 行，`d6e6604c8` 入库）
> 日期：2026-12-05 23:2x｜授权：只读 + 跑测试/命令，未改码、未提交、未 push
> **结论：不通过**（阻断级 17 PASS / **5 FAIL**；观察级 7 条全 PASS）

## 0. 计数

| 档 | 总数 | PASS | FAIL |
|---|---|---|---|
| 阻断级 | 22 | 17 | **5** |
| 观察级 | 7 | 7 | 0 |

**FAIL 清单**：`A4`（生成路径有 4 行删除，判据要求 0）、`C2`（缺「只扫最终文本且只调用一次」的执行级用例）、`C3`（缺批量自动定稿的执行级用例）、`D3`（设计稿仍留「唯一缺口」字样）、`H2`（全卡 7 行删除，回执无逐行白名单）。

其中 **A4 / H2 是同一批删除行**，且我核过内容：7 行全是**行内改写**（模板拼装行、`return`→`const receipt = await`、测试 `setup` 签名），**没有一行删断言、没有删 K2 文本**；CH1-K2 六条全绿。所以这两条是「判据口径过严 + 回执没走白名单」，不是功能缺陷。

## 1. 前置

```
$ git rev-parse --abbrev-ref HEAD   → card/ai-slop-gate
$ git rev-parse --short HEAD        → d6e6604c8
$ git log --oneline -3
d6e6604c8 docs(card): CARD-1205 实施回执入库（八项读数 + R9 句边界 + 两支提交 sha）
139aea442 fix(ai-slop): R9 句边界（右引号并入边界、对白独立成句）＋ R10 设计稿/裁定/卡文随卡入库
53f00d470 feat(ai-slop): CARD-1205 AI 味三层闸门（规则块 + 74 条扫描表 + 分档命中日志）
```

`git diff --numstat 376a633e5 d6e6604c8` 共 **16 个文件**（12 代码/测试 + 设计稿 + 裁定件 + 卡文 + 回执），**没有第四类文件**。

## 2. 测试与闸门原始读数（整文件跑，未用 `-t`）

```
$ pnpm test src/shared/__tests__/ai-slop-scan.test.ts electron/services/__tests__/ai-slop-scan-log.test.ts \
    src/services/workflows/commands/__tests__/generate-draft.command.test.ts \
    src/services/workflows/commands/__tests__/review-revision-runtime.test.ts
 ✓ src/shared/__tests__/ai-slop-scan.test.ts (18 tests)
 ✓ electron/services/__tests__/ai-slop-scan-log.test.ts (7 tests)
 ✓ src/services/workflows/commands/__tests__/generate-draft.command.test.ts (268 tests)
 ✓ src/services/workflows/commands/__tests__/review-revision-runtime.test.ts (56 tests)
 Test Files  4 passed (4)
      Tests  349 passed (349)
```

```
$ pnpm check:fast
[check:fast] typecheck ✓ 16.9s
doc links: checked 1487, broken 0
doc placement: 扫描 449 份 md，当前违规 0 条，基线内 0 条，新增 0 条
0 项不合规
[check:fast] batch-hygiene ✓ 0.3s
[check:fast] 全部通过。
EXIT=0
```

---

## 3. 22 条阻断级逐条

### A1 PASS

```powershell
$l = Get-Content src/services/workflows/commands/__tests__/generate-draft.command.test.ts; $n=($l|Select-String 'T7 · 首稿与续写请求里规则块'|Select-Object -First 1).LineNumber; $l[($n+12)..($n+24)]
```
实际断言：`initialOrder = ['【全局写作要求】','【叙述语域】','【AI 味硬规则】','【文风要求（如有）】']` 全部 `>=0` 且已排序；`initial.match(/【AI 味硬规则】/gu)` 长度 1；`systemTextOf(runtime,0)` 不含该标题。整文件 268 tests 全绿。
**PASS。**

### A2 PASS

```
$ node -e "…15 个规则句子串逐个 includes…"
missingSubs []
```
15 族规则句全部出现在 `src/shared/ai-slop-rules.ts`；另有测试「中文块 ≤ 1,500 字符，15 族齐、编号连续、顺序不乱」（18 tests 之一）绿。
**PASS。**

### A3 PASS

```
$ node -e "rules.includes('拎秤那只手把秤钩捏得死紧')" → false
```
B9 行只留规则句与「开门、进屋、关门、坐下」替换方向，K2 真句未重复装载；测试「与【叙述语域】块不重复装载」绿。
**PASS。**

### A4 **FAIL**

```powershell
$ git diff 376a633e5 d6e6604c8 --numstat -- src/services/workflows/commands/generate-draft.command.ts
72	4	src/services/workflows/commands/generate-draft.command.ts
```
期望删除数 0，实际 **4**。四条删除行：
```
-${PROSE_REGISTER_BLOCK_ZH}【文风要求】
-${PROSE_REGISTER_BLOCK_EN}[Writing style]
-      injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build()), reconciliationBlock, …
-      // D18-C3 · 照抄体检（产出层，只报不拦；2026-11-04 首轮接线）。
```
第三项复跑：`pnpm test …generate-draft.command.test.ts -- -t "CH1-K2"` → `Tests 6 passed | 255 skipped (261)`（PASS）。
**判定 FAIL（判据口径过严）**：4 行都是同位置改写，K2 常量文本零改动、CH1-K2 六条全绿。建议终审对 A4 一次性豁免（或把判据改成「K2 文本常量无 diff」）。

### A5 PASS（观察级）

```
$ git diff 376a633e5 d6e6604c8 -- generate-draft.command.ts | Select-String '^\+(.*禁止使用|.*禁用[^止])'
（无输出）
```
**PASS。**

### A6 PASS（观察级）

规则块 B14 行：`反例：非语料·改写说明——「又…又…又…」式三连修饰（调研件里只有类型标签「三连形容词」，未给真句）`。含标注、行首不是 `「`；测试「B14 的反例是『非语料·改写说明』，不冒充真句」绿。
**PASS。**（小建议：`「又…又…又…」` 这层引号可去掉，避免读者当成原文引用。）

### B1 PASS

```
$ node -e "…比对 impl 与设计稿 §2 的 id 集合…"
{"implCount":74,"designCount":74,"sameSet":true,"onlyImpl":[],"onlyDesign":[]}
```
测试 T1 钉 `74 / 34-6-8-7-2-3-14 / id 唯一 / 逐条可编译`，T2 每条 pattern 都有正样本；18 tests 全绿。
**PASS。**

### B2 PASS

`src/shared/ai-slop-scan.ts` **零 import**（`Select-String "^import|require\("` 无输出）⇒ 无 IO、无 ipc；测试「分档不影响『不改稿』：只读入参、返回新数组」绿。
**PASS。**

### B3 PASS（观察级，已可机检）

```
$ pnpm test src/shared/__tests__/ai-slop-scan.test.ts
 ✓ (18 tests)  — 含「同段两句各命中同族一次 ⇒ 记两条」「同一句内两处命中同族 ⇒ 记一条且 patternIds 两项」
```
自测复核：`他指节发白，目光一凝。` → 1 条，`patternIds:['B1-12','B1-28']` ✓；`他指节发白。他目光一凝。` → 2 条 ✓。
**PASS。**

### C1 PASS

```powershell
@'
…（判据 C1 脚本原文）
'@ | node
```
实际输出：`{"guard":1844,"blockEnd":1876,"commit":1896,"scanCalls":[1875],"inBlock":[1875],"recordChannel":[1971]}`；`argWin = "scanAiSlopHits(cleanDraftText)"`。
关系满足：`measure < 1875 < 1896`、`blockEnd < commit`、入参 `cleanDraftText`。
**PASS。**

### C2 **FAIL**

期望：一条用例构造「初稿 → 续写 → 压缩」多轮，断言扫描**只调用 1 次**且传入文本 === 落库文本。
实际：`generate-draft.command.test.ts` 的 CARD-1205 块共 7 条用例（T7×2、T10、T8、T8b、T9、T8c），**没有任何一条断言 `generation:record-slop-scan` 的调用次数**；T8c 只校验 `offset` 能用最终正文 `draft` 回切（文本一致性有旁证，调用次数无证据）。代码侧单点调用（C1 已证）可读出「一次」，但判据要求执行级证据。
**FAIL。**

### C3 **FAIL**

期望：`auto_finalize` 批量的执行级用例断言扫描仍被调用。
实际：CARD-1205 测试段内 `auto_finalize` / `batchId` 出现 **0 次**；全仓 `record-slop-scan` 的测试引用只落在 `generate-draft.command.test.ts`(5) 与 `review-revision-runtime.test.ts`(3)。
**FAIL。**

### D1 PASS

```
$ node -e "…review-revision-command.ts 里 slop 引用的行号…"
{"complete":167,"commit":172,"refs":[178,195,201]}
```
178（`await this.recordRevisionSlopScan(receipt, …)`）**大于** commit 行 172 ⇒ 回执后扫；测试 T11 断言调用 1 次、字段 `source:'revise' / revisionId:9 / revisionIndex:2 / platform:null`，正文扫描走 `receipt.content`。
**PASS。**

### D2 PASS

测试 T12：`slopLog='throw'` 时 `execute` 仍 resolve 为正文、`f.writes()===1`、日志通道仍被调 1 次。**PASS。**

### D3 **FAIL**

```
$ git ls-files --error-unmatch .batch/night/staging/design-ai-slop-gate-20261205.md
.batch/night/staging/design-ai-slop-gate-20261205.md        # 已入库 ✓
$ git status --porcelain -- <该文件>                        # 空（不是 ??）✓
$ Select-String -Path <该文件> -Pattern '唯一缺口'
214: **唯一缺口（照实写，2026-12-05 已补）**：修稿链…首期**不扫**…**本轮已补**：…
```
期望 `唯一缺口` 0 命中，实际 **1** 处（§4 的标题行）；`本轮已补` ✓、`alreadySaved` ✓。§3.3 那行已改为「**2026-12-05 已补**」。
**判定 FAIL（措辞级）**：正文语义已纠正，但标题仍写着「唯一缺口」，照判据要红。改法：标题改「原缺口（2026-12-05 已补）」或直接删「唯一缺口」四字，一次改一行。

### D4 PASS

测试 T11b：`review-chapter` 执行后日志通道被调 1 次，记录 `source:'review'`、`draftId:1 / draftVersion:1`。**PASS。**

### E1 PASS（附一处越界）

测试「日志行映射：16 个键齐全」实际断言键集合 = 16 键 **+ `patternIds`**（共 17），符合 E1 现版（必含 16、额外只允许 `patternIds`）；`offset` 可回切 `matched`。
**判定 PASS（写稿链）**。附：修稿链记录另带 `revisionId` / `revisionIndex` 两个设计稿外的键（`toAiSlopLogEntries` 条件展开）⇒ 修稿行 **18 键**，超出 E1「额外只允许 patternIds」；写稿链不受影响，详见 §4-5，需终审一句裁定。

### E2 PASS

测试 T6（emoji / 代理对逐条切片相等）+ E1 用例里的 `text.slice(offset, offset+matched.length)===matched`；18 tests 全绿。**PASS。**

### E3 PASS

测试「有仓库根 → 写 `<repo>/.runtime/ai-slop/`」；`findRepoRoot` 用 `package.json.name === 'ai-novel-writer'` 认根（实测 `develop/package.json` name 匹配）。**PASS。**

### E4 PASS

测试「无仓库根（打包环境）→ 退回全局数据根」；另有「祖先里有 package.json 但不是本仓库时不认」一条更严。**PASS。**

### E5 PASS

```powershell
$ git diff 376a633e5 d6e6604c8 --name-only -- src | Where-Object { $_ -notmatch '__tests__|\.test\.' } | ForEach-Object { Select-String -Path $_ -Pattern 'node:fs' }
（无输出）
```
写盘只在主进程 `electron/services/ai-slop-scan-log.ts`。**PASS。**

### E6 PASS（观察级）

`appendFileSync(file, text, 'utf8')`，无 truncate；T13 用真实文件两次读回均为追加行。**PASS**（无专门的「同日两次」用例，观察级不扣）。

### F1 PASS

测试 T3（entries 只含 low 与达标 mid、high 只进 high）+ T4（2 条不写、3 条全写、换章号重计）；R9 两条句界用例绿。
**PASS。**

### F2 PASS

T13：`scan-20261205.jsonl` 2 行、`high-202612.jsonl` 1 行且 `patternId==='B1-21'`；T11 断言 `entries.every(risk!=='high')`。**PASS。**

### G1 PASS

T8（`throw` → 仍返回正文、仍落库、日志有失败行）、T8b（回执 `success:false` 同路径）、T14（写盘失败被吞，返回 `success:false` 不抛）。
**PASS。**

### G2 PASS

T9：`commit-draft` 失败时 `generation:record-slop-scan` 调用数为 **0**。**PASS。**

### H1 PASS

见 §2：`[check:fast] 全部通过。`，`EXIT=0`。**PASS。**

### H2 **FAIL**

```
$ git diff 376a633e5 d6e6604c8 -U0 -- src electron | Select-String '^-' | ? { $_.Line -notmatch '^---' }
-function setup(responses: Response[], …
-${PROSE_REGISTER_BLOCK_ZH}【文风要求】
-${PROSE_REGISTER_BLOCK_EN}[Writing style]
-      injectProseRegisterIntoInitialPrompt(…), reconciliationBlock, …
-      // D18-C3 · 照抄体检（产出层，只报不拦；2026-11-04 首轮接线）。
-    return ipc.invokeWithProjectSession(…, 'review-revision:commit-review', {
-    return ipc.invokeWithProjectSession(…, 'review-revision:commit-revision', {
```
期望：删除数全 0（白名单为空时）。实际 7 行；回执 242 行里**没有**逐行列明这 7 行（`Select-String '删除|删掉|改动行'` 无可对应的白名单）。
内容复核：7 行全是行内改写，**无断言删除**；`*__tests__*` 的 1 行是 `setup` 函数签名扩参。故属「流程未走白名单」，不是改断言迁就实现。
**FAIL（流程）；责任方：实施方在回执补一节「删除行白名单」即可，无需改码。**

### H3 PASS（观察级）

```
$ git diff 376a633e5 d6e6604c8 --name-only -- package.json pnpm-lock.yaml 'docs/plans/novel-quality-*' 'docs/research/novel-quality-modernization' 'docs/adr'
（无输出）
```
**PASS。**

---

## 4. 指定六处读数

### 4-1 `review-chapter.command.ts` 改动的性质

`git diff` 只有 5 行：把 `return ipc.invoke(... commit-review ...)` 改成 `const receipt = await …`，追加一行 `await this.recordRevisionSlopScan(receipt, params, prepared.modelId)`，再 `return receipt`。方法体在基类 `ReviewRevisionCommand`，`GenerateDraftCommand` 与 `ReviewChapterCommand` 共用**同一个** `recordRevisionSlopScan`，**没有第二份扫描实现**。
**读数**：不是越界重复实现，是 R8「两种 operation 都扫」的落点；与修稿链共用函数，无新增逻辑面。

### 4-2 去重键带 `risk` 的实际后果

```
$ node -e "…selectAiSlopLogEntries(scanAiSlopHits('他深吸一口气，指节发白。'))…"
{"entries":["B1-12:low"],"high":["B1-21:high"]}
```
**同一句、同一族（B1），因 `risk` 不同被拆成两行**（一条写 `scan-*`，一条写 `high-*`）。
- mid 计数不受影响：`midCounts` 只数 `risk==='mid'` 的去重条目，同一句两条 mid 会合成 1 条再计数（实测 `他指节发白，目光一凝。` → 1 条、`patternIds` 2 项）。
- 但与 R9「同一句同一族只记一次」**字面上冲突**（跨档场景）。

### 4-3 `platform` 口径

- 写稿链：`aiSlopPlatformOf(architectureSource.rhythmProfile)` → `fanqie→'fanqie'`、空→`null`、其余（含 `qidian`、自定义档文本）→`'custom'`；测试「platform 口径：fanqie / 自定义 / 空」绿。`qidian → custom` **信息有损**（设计稿枚举只有 `fanqie|custom|null`，属词表缺口）。
- 修稿链：恒 `null`（冻结上下文无 `rhythmProfile`），测试 T11 显式断言 `platform: null`。E1 允许 `null`，**不破判据**；但周报按 platform 聚合时，修稿版本会落进「未知平台」桶。

### 4-4 B3 反例与 `B3-01` 正则

```
$ node -e "scanAiSlopHits('有什么东西碎掉了。')"           → []
$ node -e "scanAiSlopHits('他把碗放下，有什么东西碎了。')"  → []
$ node -e "scanAiSlopHits('有种东西碎了。')"                → 视 B3-01 命中
```
`B3-01 = (有|那)种?东西(碎了|堵在|塌了|崩了)`：`有` 与 `东西` 之间必须**没有**「什么」。规则块反例「有什么东西碎掉了」**永远打不中**任何一条扫描正则 ⇒ 规则叫你别写、扫描表抓不到，**同一族的规则与检测脱节**。设计稿 §2 的 B3-01 原文即如此，属**设计继承的缺口**，不是实施方改坏。

### 4-5 日志键数

- 写稿链：**17 键** = 设计稿 16 键 + `patternIds`，符合 E1 现版。
- 修稿链：**18 键** = 上述 + `revisionId` + `revisionIndex`（`toAiSlopLogEntries` 条件展开，写稿链不出现）⇒ 超出 E1「额外只允许 `patternIds`」。你把 R8 的 `source` 区分要求落成了额外两个键，属设计稿外扩；要么认这两键（E1 白名单加它们），要么改成写进 `sentence`/`matched` 之外的单值字段。

### 4-6 句界实测

```
$ node -e "scanAiSlopHits('他说：「走吧」然后起身，眼神一冷。')"
[{"id":"B1-29","start":7,"sent":"然后起身，眼神一冷。"}]
```
⇒ 切 **2 句**：`他说：「走吧」`（0–6）与 `然后起身，眼神一冷。`（7–）。
- 与「只有句末标点才算边界」比：实现把**右引号**也当边界（`」` 单独成界），所以 `「走吧」` 之后被切开；
- 与「引号内对白独立成句」比：引导语 `他说：` 被并进了第一句，没有单独切出 `他说：` / `「走吧」` 三段。
- 即：**右引号是边界这一半落实了，引导语不并入这一半没落实**。当前口径下 `sentence` = 「含该引号的完整句」，与 R9 第二条定义自洽，但与第一条「对白独立成句」有歧义。

---

## 5. 阻断级失败 · 责任方该改什么

| 条目 | 命令 | 期望 vs 实际 | 责任方改什么 |
|---|---|---|---|
| A4 | `git diff 376a633e5 d6e6604c8 --numstat -- generate-draft.command.ts` | 删除 0 vs **4** | 无代码缺陷；**判据需豁免**（K2 常量零改动、CH1-K2 六绿）。由终审在判据 A4 上批豁免，或在回执白名单列这 4 行 |
| C2 | `pnpm test …generate-draft.command.test.ts` | 有「只扫一次+最终文本」用例 vs **无** | 实施方补一条用例：两轮（初稿+续写）执行后 `record-slop-scan` 恰好 1 次，且 `entries/high` 的 `offset` 能在最终正文上回切 |
| C3 | 同上 | `auto_finalize` 批量执行级用例 vs **无** | 实施方补一条批量模式用例（或给出 batch 走同一命令的执行级证据）；只靠代码阅读不算 |
| D3 | `Select-String 设计稿 -Pattern '唯一缺口'` | 0 vs **1** | 实施方改 §4 标题一行（「唯一缺口」→「原缺口」），随本卡同提交 |
| H2 | `git diff … -U0 -- src electron \| Select-String '^-'` | 0 vs **7** | 实施方在回执补「删除行白名单」7 行说明；或终审一次性豁免 |

## 6. 附注

1. **测试命名约定没遵守**：判据 §0 约定新增测试标题含 `AI-SLOP`，实际用 `T7/T8/T9/T10/T11/T12` 编号。我改用「整文件跑 + 读用例定位」取证，结论有效；但下轮要么补 marker，要么把约定删掉，否则 `$marker` 那条命令永远取不到文件。
2. **工作树不干净**：`.batch/night/staging/ruling-1205-ai-slop-gate.md`（M，+28 行，含我看到的 R11–R18）、`AGENTS.md`、`scripts/doubao/doubao.mjs` 未提交。**R11–R18 会直接改变本判词的部分结论**：R12 要求去重键回 `sentenceStart|group`（现实现会红）、R14 要求 B3 反例改「有种东西碎掉了」（现实现会红）、R16 认定两句切法正确（我 §4-6 的歧义由它收口）。我**未把 R11–R18 并入本判词**——它们还没提交，且不在你给我的判据 md5 里。
3. `--no-verify` / 删 `.git/index.lock` 两件事属流程裁定，不在 22 条内，未判。

<!-- DONE -->
