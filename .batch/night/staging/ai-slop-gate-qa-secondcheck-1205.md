执行方：QA

# CARD-1205 · AI 味三层闸门 · 二验判词

> 验收对象：分支 `card/ai-slop-gate` @ HEAD **`ab4d31c19`**；基线 `exp/mainline-1119` @ `376a633e5`
> 判据：`.batch/night/staging/ai-slop-gate-acceptance-1205.md`（**已按主人 12-06 三条口径改判**，现行 24,775B / 449 行 / md5 `f553eaab6a8c50b0a5254f5456f87f87`）
> 新增两笔：`65420ed0e` fix（R12/R14 ＋ C2/C3 用例 ＋ 文档同步）、`ab4d31c19` r2 回执入库
> 日期：2026-12-06 01:1x｜授权：只读 ＋ 跑测试/命令，未改码、未提交、未 push
> **结论：不通过**（阻断级 **21 PASS / 1 FAIL**：`H2`；观察级 7 条全 PASS）

## 0. 首验 5 条 FAIL 的回归结果

| 首验 FAIL | 二验判定 | 依据 |
|---|---|---|
| A4 | **PASS**（按主人改判口径） | K2 中英常量哈希改前改后逐字节相同；CH1-K2 六条全绿 |
| C2 | **PASS** | 新用例 `C2`/`C2b`：扫描恰好 1 次、扫的就是落库文本、中间稿命中不入日志 |
| C3 | **PASS** | `auto_finalize` 工作流执行级（2 章各建命令、batchId 下传）＋ 命令级 batchId 用例（逐章各扫 1 次、在 `db:draft-create` 之后） |
| D3 | **PASS** | 设计稿 `grep 唯一缺口` = 0，标题改「修稿链缺口（照实写；2026-12-05 已补齐）」；文件已入库 |
| H2 | **仍 FAIL** | 回执白名单补了 22 行 ＋ A4 的 4 行，**漏了首笔 `53f00d470` 的 3 行**（见 §4） |

## 1. 前置与原始读数

```
$ git rev-parse --abbrev-ref HEAD → card/ai-slop-gate
$ git rev-parse --short HEAD      → ab4d31c19
$ git log --oneline -3
ab4d31c19 docs(card): CARD-1205 返工回执 r2 入库（八条逐条 + 删除行白名单 + 交件读数）
65420ed0e fix(ai-slop): CARD-1205 返工（R12/R14 + C2/C3 执行级用例 + 文档同步）
d6e6604c8 docs(card): CARD-1205 实施回执入库（八项读数 + R9 句边界 + 两支提交 sha）
```

测试（**整文件跑，未用 `-t`**）：

```
$ pnpm test src/shared/__tests__/ai-slop-scan.test.ts electron/services/__tests__/ai-slop-scan-log.test.ts \
    src/services/workflows/commands/__tests__/generate-draft.command.test.ts \
    src/services/workflows/commands/__tests__/review-revision-runtime.test.ts \
    src/services/workflows/__tests__/batch-chapter-workflow.test.ts
 ✓ src/shared/__tests__/ai-slop-scan.test.ts (23 tests)
 ✓ electron/services/__tests__/ai-slop-scan-log.test.ts (7 tests)
 ✓ src/services/workflows/commands/__tests__/generate-draft.command.test.ts (271 tests)
 ✓ src/services/workflows/commands/__tests__/review-revision-runtime.test.ts (56 tests)
 ✓ src/services/workflows/__tests__/batch-chapter-workflow.test.ts (29 tests)
 Test Files  5 passed (5)
      Tests  386 passed (386)
```

```
$ pnpm check:fast
[check:fast] typecheck ✓ 36.3s
doc links: checked 1487, broken 0
doc placement: 扫描 449 份 md，当前违规 0 条，基线内 0 条，新增 0 条
0 项不合规
[check:fast] batch-hygiene ✓ 3.0s
[check:fast] 全部通过。
EXIT=0
```

---

## 2. 22 条阻断级逐条（只写有变化的；未变的沿用首验证据并复跑绿）

| 条目 | 命令要点 | 实际输出 | 判定 |
|---|---|---|---|
| A1 | 整文件跑 271 tests | 全绿；`initialOrder` 四段有序、块出现 1 次、system 侧无 | PASS |
| A2 | 规则块 15 族子串 + 「15 族齐、编号连续」用例 | 15/15 命中；用例绿 | PASS |
| A3 | `rules.includes('拎秤那只手把秤钩捏得死紧')` | `false`；「不重复装载」用例绿 | PASS |
| A4 | K2 哈希 + CH1-K2 | `zh true en true`；`Tests 6 passed 265 skipped` | **PASS**（改判口径） |
| A5 | diff 新增行 grep 禁令措辞 | 无输出 | PASS（观察） |
| A6 | 规则块 B14 行 | 含 `非语料·改写说明`，行首非 `「` | PASS（观察） |
| B1 | 74 条 id 集合比对 | `sameSet:true`、`74/34-6-8-7-2-3-14`；T1/T2 绿 | PASS |
| B2 | 模块 import 检查 | `ai-slop-scan.ts` 零 import | PASS |
| B3 | R9 两条句界用例 | 均存在且绿（整文件 23 tests） | PASS（观察） |
| C1 | 判据 C1 脚本 | `{"guard":1844,"blockEnd":1876,"commit":1896,"scanCalls":[1875],"inBlock":[1875]}` | PASS |
| C2 | 新增 `C2`/`C2b` 用例断言 | 见 §3-1 | **PASS** |
| C3 | 新增 `C3` 用例 ＋ batch 工作流用例 | 见 §3-2 | **PASS**（附 seam 说明） |
| D1 | 位置脚本 | `{"complete":167,"commit":172,"refs":[178,195,201]}`；178 > 172 | PASS |
| D2 | T12 | `throw` 时仍返回正文、写盘 1 次 | PASS |
| D3 | 见 §3-3 | `唯一缺口` 0、`已补齐` 有、文件已入库 | **PASS** |
| D4 | T11b | `source:'review'`、1 次调用 | PASS |
| E1 | 「写稿链 17 个键」用例 | 17 键（16＋`patternIds`）；修稿链实测 19 键 | **PASS**（主人口径） |
| E2 | T6 + E1 用例回切 | emoji/代理对逐条相等 | PASS |
| E3 | 日志落点用例 | `<repo>/.runtime/ai-slop/` | PASS |
| E4 | 退化分支用例 | `getGlobalDataRoot()/ai-slop/` | PASS |
| E5 | 变更文件 grep `node:fs` | 无输出 | PASS |
| E6 | 追加语义 | `appendFileSync`，无截断 | PASS（观察） |
| F1 | T3/T4 | 2 条不写、3 条全写、换章重计 | PASS |
| F2 | T13 | `scan-*` 2 行、`high-*` 1 行 | PASS |
| G1 | T8/T8b/T14 | 失败只记一行、不抛 | PASS |
| G2 | T9 | 落库失败 → 扫描通道 0 次 | PASS |
| H1 | `pnpm check:fast` | `全部通过。` `EXIT=0` | PASS |
| H2 | 全卡删除行 vs 白名单 | 29 行删除，白名单 26 行，**缺 3 行** | **FAIL** |
| H3 | `git diff --name-only` 依赖/禁动区 | 无输出 | PASS（观察） |

> 计数：22 阻断 = 21 PASS + 1 FAIL；7 观察全 PASS。

## 3. 指定复验项的读数

### 3-1 C2：扫描次数与文本一致性

新用例（`generate-draft.command.test.ts`）：

```
it('C2 · 只扫最终落库文本、且只调用一次（被压缩替换掉的中间稿不参与）')
  expect(scans).toHaveLength(1)
  expect(creates).toHaveLength(1)
  expect((creates[0][1] as {content:string}).content).toBe(returned)
  expect(returned.slice(row.offset, row.offset+row.matched.length)).toBe(row.matched)
  expect(rows.some(r => r.matched.includes('下意识地'))).toBe(false)
  expect(rows.some(r => r.matched.includes('深吸一口气'))).toBe(true)
it('C2b · 主进程路径：commit-draft 的 expectedCompositionHash 所指文本就是被扫描那份')
  expect((commits[0][1] as {expectedCompositionHash:string}).expectedCompositionHash).toBe(hash(returned))
  expect(scans).toHaveLength(1)
```

断言内容对得上判据（次数、落库文本同一份、中间稿命中不入日志）。**PASS。**

### 3-2 C3：批量路径

- `batch-chapter-workflow.test.ts` 新增 `C3 · 自动定稿快路径逐章都以同批次号调用写稿命令`：真跑 `startWorkflow`，断言 `generateDraftOptions.map(o=>o.batchId) === ['合成批次','合成批次']`、`finalizeChapterExecute` 2 次。
- `generate-draft.command.test.ts` 新增 `C3 · 批量口径（batchId）下逐章各扫一次、日志落盘带批次号且在落库之后`：两章各执行**真实命令**（mock 只在 ipc 层），断言 `scans` 每章 1 次、`batchId:'合成批次'`、`db:draft-create` 在 `record-slop-scan` 之前。

**PASS**。附一条说明：两条用例各在 seam 的一侧（工作流侧 mock 了命令、命令侧是真命令），**没有一条用例同时跨 seam 跑到底**；回执 §一-4 已自曝这条边界并给了两条补法。若你要求「单条用例跨 seam」，那是新口径，得另裁。

### 3-3 D3：设计稿措辞

```
$ git ls-files --error-unmatch .batch/night/staging/design-ai-slop-gate-20261205.md
.batch/night/staging/design-ai-slop-gate-20261205.md
$ git status --porcelain -- <该文件>        （空）
OK 唯一缺口 已删
OK 已补齐 已写
$ Select-String '有种东西碎掉了'  → 145 行（B3-01 反例口径引用块）
```

`65420ed0e` 的 `show --stat` 同时含：设计稿(6)、裁定件(28)、卡文(1)、代码与测试 ⇒ R10 的同提交清单满足。**PASS。**

### 3-4 R12：去重键与合并取最高档

`src/shared/ai-slop-scan.ts`：键改回 `${hit.sentenceStart}|${hit.group}`，`RISK_ORDER` 取最高档，`patternId` 取该档内 id 最小，`patternIds` 全收。实测：

```
A 他深吸一口气，指节发白。        → entries [] , high [B1-21/high]
B 他下意识地一时间愣住。          → 1 行，patternId B15-07（B15-07 与 B15-14 都 high）
C 他喉结滚动，指节发白。          → entries [] , suppressedMidGroups ['B1']
D 他喉结滚动。他喉结又滚。他喉结滚动。 → 三句各 1 条 mid ⇒ 均未达 3 ⇒ suppressed ['B1']
```

`A` 满足你给的验收点：**只出一行、`risk==='high'`、落 high 档文件**，`patternIds` 含 B1-12 与 B1-21。用例 `R12 · 同句同族合并取最高档` 三条与实测一致。**落实。**

### 3-5 R14：B3 反例

- 规则块已改：`反例：「有种东西碎掉了」`（`ai-slop-rules.ts`）。
- 设计稿 `:145` 已有引用块说明（原句含「什么」、正则不含、去口语化改写、非语料原文）。
- **但实测仍未命中**：

```
$ node -e "scanAiSlopHits('有种东西碎掉了。')"  → []
$ node -e "scanAiSlopHits('有种东西碎了。')"    → [B3-01]
```

原因：`B3-01 = (有|那)种?东西(碎了|堵在|塌了|崩了)`，新反例是「碎**掉**了」，与「碎了」差一个字；规则叫你别写、扫描表仍抓不到。**R14 按字面执行了，但目标（规则与检测对齐）没达成。** 最小修法：反例改成「有种东西碎了」（一个字），不动 74 条表。

### 3-6 键数（E1）

```
写稿链 Object.keys(entry).length = 17
修稿链（带 revisionId/revisionIndex）= 19
```

主人口径「写稿 17、修稿 18」中的 **18 是差一**（16 基础键 ＋ `patternIds` 已是 17，再加两键是 19）。按「两处差异只有 `revisionId`/`revisionIndex`」的实质判 PASS；数字请以 19 记进台账。

## 4. 唯一 FAIL：H2 删除行白名单缺 3 行

```
$ git diff 376a633e5 ab4d31c19 -U0 -- src electron | Select-String '^-' | ? { $_.Line -notmatch '^---' }
（共 8 行）
-  generateDraftOptions: [] as Array<{ selectedCandidateDrafts?: Array<Record<string, unknown>> }>,   ← 白名单第 21 条 ✓
-function setup(responses: Response[], …) {                                                            ← 未列
-${PROSE_REGISTER_BLOCK_ZH}【文风要求】                                                                 ← A4-1 ✓
-${PROSE_REGISTER_BLOCK_EN}[Writing style]                                                             ← A4-2 ✓
-      injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build()), …                  ← A4-3 ✓
-      // D18-C3 · 照抄体检（产出层，只报不拦；2026-11-04 首轮接线）。                                    ← A4-4 ✓
-    return ipc.invokeWithProjectSession(…, 'review-revision:commit-review', {                          ← 未列
-    return ipc.invokeWithProjectSession(…, 'review-revision:commit-revision', {                        ← 未列
```

- 全卡两笔合计删除 **29 行**（首笔 7 ＋ 本笔 22）；回执 §二 列了 26 行（22 ＋ A4 的 4）。
- **缺的 3 行**全是首笔 `53f00d470` 的：`review-chapter` 与 `review-revision` 的 `return`→`const receipt = await`，以及 `review-revision-runtime.test.ts` 的 `setup` 签名扩参。内容我核过：**无断言删除、无用例体删除**。
- 判定 FAIL 是**流程**（白名单不完整），不是内容。补法：回执 §二 追加 3 条即可，不用改码。

## 5. 观察项（不拦，供台账）

1. **B3 反例与正则仍差一字**（§3-5），建议随本次补白名单一起改。
2. **修稿链键数是 19 不是 18**（§3-6）。
3. **C3 无跨 seam 用例**（§3-2），回执已自曝并给补法。
4. 首验遗留的两条非阻断观察仍在：`A6` B14 行里 `「又…又…又…」` 的引号可去掉；测试标题仍用 `T7/T8/C2/C3` 而非 `AI-SLOP` 前缀（判据 §0 的取数约定未落实，本轮靠整文件跑规避）。

## 6. 责任方

| 条目 | 谁改 | 改什么 |
|---|---|---|
| H2 | 实施方 | r2 回执 §二 补 3 条删除行说明（`review-chapter:274`、`review-revision:171`、`runtime.test setup:59`），无需改码 |
| B3 反例（观察） | 实施方（下次带） | 反例「有种东西碎掉了」→「有种东西碎了」；设计稿 :145 同步一字 |

<!-- DONE -->
