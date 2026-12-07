# CARD-1205 实施回执（r2 · 返工后）

- 分支：`card/ai-slop-gate`（基线 `exp/mainline-1119` @ `376a633e5`）
- 本笔提交：`65420ed0e` fix(ai-slop): CARD-1205 返工（R12/R14 + C2/C3 执行级用例 + 文档同步）
- 前序提交：`53f00d470`（规则块 + 74 条表 + 分档日志）、`139aea442`（R9 句界 + R10 文档随卡）、`d6e6604c8`（r1 回执）
- 本轮范围：返工单 8 条 + 提交约束。未 push、未 amend / rebase / reset、未改其它分支。
- 旧回执 `ai-slop-gate-impl-report-1205.md` 保留未动（本文件是新回执）。

## 一、八条逐条（文件:行）

1. **去重键改回 `sentenceStart|group`，合并取最高档（R12）**
   - `src/shared/ai-slop-scan.ts:334` 起「合并口径（裁定 R12）」注释块
   - `src/shared/ai-slop-scan.ts:343` `RISK_ORDER = { low:0, mid:1, high:2 }`
   - `src/shared/ai-slop-scan.ts:345` `selectAiSlopLogEntries`：按 `sentenceStart|group` 分桶；行 `risk` 取桶内最高档，`patternId` 取该档内 id 最小者（`base` 取该 id 的 hit），`patternIds` 按命中出现序去重全收
   - 用例 `src/shared/__tests__/ai-slop-scan.test.ts:292`（describe「R12 · 同句同族合并取最高档」三条）：`他深吸一口气，指节发白。` ⇒ `entries` 0 条 / `high` 1 条 / `risk==='high'` / `patternId==='B1-21'` / `patternIds` 含 B1-12、B1-21（QA 实测的拆两行已消失）；`他下意识地一时间愣住。` ⇒ 1 行、`patternId==='B15-07'`（同档取 id 最小）；`他喉结滚动，指节发白。` ⇒ low+mid 合成 mid 一行，未达 3 次仍被压，`suppressedMidGroups===['B1']`

2. **B3 反例改文案（R14）**
   - `src/shared/ai-slop-rules.ts:35`「有什么东西碎掉了」→「**有种东西碎掉了**」（`B3-01` 正则 `(有|那)种?东西(碎了|堵在|塌了|崩了)` 可命中）
   - `.batch/night/staging/design-ai-slop-gate-20261205.md:145` 新增引用块「B3-01 反例口径（2026-12-05 补）」：原句含「什么」、正则不含、按去口语化改写、非语料原文
   - 扫描表 74 条一条未动（`B1:34 B3:6 B4:8 B5:7 B7:2 B14:3 B15:14`，id 唯一 74）；全仓 `有什么东西碎掉了` 残留 0

3. **C2 补执行级用例（阻断）**
   - `src/services/workflows/commands/__tests__/generate-draft.command.test.ts:4117`「C2 · 只扫最终落库文本、且只调用一次（被压缩替换掉的中间稿不参与）」：两轮（`chapter-draft` ⇒ `chapter-draft-condense`），中间稿独有命中「下意识地」不进日志、最终稿「深吸一口气」进日志；`generation:record-slop-scan` 恰 1 次；落库 `db:draft-create` 的 `content` 与返回值逐字相等；逐条命中 `returned.slice(offset, offset+len) === matched`
   - `...:4150`「C2b · 主进程路径：commit-draft 的 expectedCompositionHash 所指文本就是被扫描那份」：主进程写盘路径下 `generation:commit-draft` 恰 1 次、其 `expectedCompositionHash === sha256(扫描文本)`，且逐条命中可在同一文本上回切

4. **C3 补 `auto_finalize` 批量执行级用例（阻断）**
   - `...:4195`「C3 · 批量口径（batchId）下逐章各扫一次、日志落盘带批次号且在落库之后」：真实 `GenerateDraftCommand` 按批量口径构造（`{ batchId:'合成批次', selectedCandidateDrafts }`，第 2 章带必需前驱候选），跑第 1、2 章 ⇒ 每章 `generation:record-slop-scan` 恰 1 次、请求行 `chapter`/`batchId:'合成批次'`/`source:'write'` 正确、且该次调用在 `db:draft-create` 之后
   - `src/services/workflows/__tests__/batch-chapter-workflow.test.ts:511`「C3 · 自动定稿快路径逐章都以同批次号调用写稿命令」：走 `useWorkflowStore.startWorkflow` 的 `auto_finalize` 两章，断言逐章各建一次写稿命令且 `batchId` 逐章传下去、定稿执行 2 次 ⇒ 快路径不绕过命令（扫描随之逐章执行）
   - 覆盖边界：未把 `batch-chapter-workflow` 整链替换成真实 `GenerateDraftCommand`（需为该命令补约 25 个 IPC 频道的整套假件，并改动该文件既有 mock 结构，14 条既有用例受影响）。上一行两条合起来覆盖「逐章调用 + 扫描 + 落盘」；若要求整链真实，请裁

5. **D3 设计稿 §4 标题**
   - `.batch/night/staging/design-ai-slop-gate-20261205.md:218` 标题改为「**修稿链缺口（照实写；2026-12-05 已补齐）**」；`grep 唯一缺口` 在本仓命中 0

6. **H2 回执补「删除行白名单」** → 见本文件 §二

7. **修稿链 18 键**
   - `src/shared/ai-slop-scan.ts:104`「键数（裁定 R12/R13 口径）：写稿链 **17 键**（含 `patternIds`）；修稿链在此基础上多 `revisionId` / `revisionIndex`」
   - `src/shared/ai-slop-scan.ts:126`「修稿链多传 `revisionId` / `revisionIndex` 时出 19 个键（写稿链 17 键，差异只有这两个）」
   - `.batch/night/staging/design-ai-slop-gate-20261205.md:179` 键数 bullet 同口径
   - 用例 `src/shared/__tests__/ai-slop-scan.test.ts:200`（写稿链 17 键，`toHaveLength(17)`）、`:215`（修稿链 19 键，`Object.keys` 差集断言恰为 `['revisionId','revisionIndex']`）
   - 算术说明见 §四-1

8. **句界文档补一句**
   - `.batch/night/staging/design-ai-slop-gate-20261205.md:180`：R9 口径 + 「对白在右引号处独立成句，其后叙述归下一句；引导语不单独切出」+ 例句 `他说：「走吧」然后起身，眼神一冷。` 切两句为正确口径
   - `.batch/night/cards/CARD-1205-ai-slop-gate-impl.md:158`：同口径写进卡文（并注明只影响 `sentence` 与 `sentenceStart`，不改命中判定）
   - 用例 `src/shared/__tests__/ai-slop-scan.test.ts:271`：该例句命中行的 `sentence==='然后起身，眼神一冷。'`，`text.slice(0, sentenceStart)==='他说：「走吧」'`

## 二、删除行白名单（逐条）

本笔 `65420ed0e` 共删 22 行，全部为**行内改写**（同位置同语义替换或注释重写），**无一条删除断言、无一条删除用例体**。

`src/shared/ai-slop-scan.ts`（18 行）

1. `/** 一条日志的公共字段：写稿链与修稿链各自填，命中细节由 \`toAiSlopLogEntries\` 补齐。 */export interface AiSlopLogContext {` → 拆回「独立注释块 + `export interface`」两行（早前重复写入的格式粘连修正）
2. ` * 免得两处手抄 16 个键 —— 抄错一个键不会有任何编译错误，只会让周报少一列。` → 改「17 个键」
3. ` * ### 两处与任务书正文的收紧（都写进回执，不是偷偷改）`
4. ` * 1. 去重键在 \`sentenceStart|group\` 之外多带了 \`risk\`：同一句里 B1-21（high）与`
5. ` *    B1-05（low）会撞同一族，若只按族去重，表序在前的 low 会把 high 吞掉 ——`
6. ` *    而 high 的存在意义就是进周报。按档分开去重后两种档各留一条，T5 的`
7. ` *    「B1-05 ＋ B1-28 同句只出 1 行」不受影响（两条都是 low）。`
8. ` * 2. \`high\` 不参与 mid 的族计数（与任务书一致，这里写明是因为它同样落在本函数内）。`
   （3–8 整段被「合并口径（裁定 R12）」新注释块替换，R12 已否定「多带 risk」的做法）
9. `  const deduped = new Map<string, { hit: AiSlopHit; patternIds: string[] }>()`
10. `    const key = \`${hit.sentenceStart}|${hit.group}|${hit.risk}\``
11. `    const existing = deduped.get(key)`
12. `    if (existing) {`
13. `      if (!existing.patternIds.includes(hit.patternId)) existing.patternIds.push(hit.patternId)`
14. `      continue`
15. `    }`
16. `    deduped.set(key, { hit, patternIds: [hit.patternId] })`
17. `  const selected: AiSlopSelectedHit[] = [...deduped.values()]`
18. `    .map(item => ({ ...item.hit, patternIds: [...item.patternIds] }))`
    （9–18 是同一函数体的键构造与合并实现，改成按 `sentenceStart|group` 合并、取最高档、`patternIds` 全收）

`src/shared/ai-slop-rules.ts`（1 行）

19. `B3 万能量词／占位：… 反例：「有什么东西碎掉了」。` → 同位置改写为「有种东西碎掉了」（R14）

`src/shared/__tests__/ai-slop-scan.test.ts`（1 行）

20. `  it('日志行映射：16 个键齐全，偏移可回切原文', () => {` → 标题改「写稿链 17 个键（16 字段 ＋ patternIds）」并加 `toHaveLength(17)`；用例体与断言保留

`src/services/workflows/__tests__/batch-chapter-workflow.test.ts`（1 行）

21. `  generateDraftOptions: [] as Array<{ selectedCandidateDrafts?: Array<Record<string, unknown>> }>,` → 类型加 `batchId?: string`（C3 用例读该字段；既有断言不动）

`.batch/night/staging/design-ai-slop-gate-20261205.md`（1 行）

22. `-**唯一缺口（照实写，2026-12-05 已补）**：修稿链（…）首期**不扫**。…` → 标题与措辞改写为「**修稿链缺口（照实写；2026-12-05 已补齐）**」，正文事实不变（D3/R4）

**A4 的 4 行**（首笔 `53f00d470`，`src/services/workflows/commands/generate-draft.command.ts`，已批豁免：K2 常量零改动、CH1-K2 六条全绿）

1. `-${PROSE_REGISTER_BLOCK_ZH}【文风要求】` → 改为 `${PROSE_REGISTER_BLOCK_ZH}${AI_SLOP_RULES_BLOCK_ZH}【文风要求】`
2. `-${PROSE_REGISTER_BLOCK_EN}[Writing style]` → 改为 `${PROSE_REGISTER_BLOCK_EN}${AI_SLOP_RULES_BLOCK_EN}[Writing style]`
3. `-      injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build()), reconciliationBlock, authorItemsFallback, chapterMaterials.predecessorBlock,` → 外层再套 `injectAiSlopRulesIntoInitialPrompt`，实参拆两行
4. `-      // D18-C3 · 照抄体检（产出层，只报不拦；2026-11-04 首轮接线）。` → 换成 CARD-1205 的三行注释

四条都是同一位置的插入式改写，`generate-draft.command.ts` 该笔无断言、无用例体删除（该笔 numstat 为 `72 + / 4 -`）。

## 三、交件读数（八项）

1. `pnpm check:fast` 末行与 EXIT

```
[check:fast] 全部通过。
EXIT=0
```

（此前一次因 `batch-chapter-workflow.test.ts` 的 `generateDraftOptions` 类型缺 `batchId` 报 TS2339，已补类型后复跑通过）

2. 测试整文件汇总行（均为整文件跑，无 `-t` 过滤；逐个文件单独执行）

```
src/shared/__tests__/ai-slop-scan.test.ts
 Test Files  1 passed (1)
      Tests  23 passed (23)
EXIT=0

electron/services/__tests__/ai-slop-scan-log.test.ts
 Test Files  1 passed (1)
      Tests  7 passed (7)
EXIT=0

src/services/workflows/commands/__tests__/review-revision-runtime.test.ts
 Test Files  1 passed (1)
      Tests  56 passed (56)
EXIT=0

src/services/workflows/commands/__tests__/generate-draft.command.test.ts
 Test Files  1 passed (1)
      Tests  271 passed (271)
EXIT=0

src/services/workflows/__tests__/batch-chapter-workflow.test.ts
 Test Files  1 passed (1)
      Tests  29 passed (29)
EXIT=0
```

说明：返工单写「四份测试文件」，本轮实际改到 5 份（新增 `batch-chapter-workflow.test.ts` 的 C3 用例），故五份全列。

3. `git status --porcelain`（提交后，限本卡路径）

```
（无输出）
```

全仓仍有他人改动，未纳入本笔、未改动：` M AGENTS.md`、` M scripts/doubao/doubao.mjs`、若干未跟踪 `.batch/night/staging/*`、`bridge/`、`scripts/doubao/settle-by-artifact.mjs`、`.batch/night/staging/xixi/`。

4. `git diff --stat`（提交后，限本卡路径）

```
（无输出；本卡路径工作区与 HEAD 一致）
```

本笔提交自身的统计（`git show --stat 65420ed0e`）：

```
 .batch/night/cards/CARD-1205-ai-slop-gate-impl.md  |   1 +
 .../night/staging/design-ai-slop-gate-20261205.md  |   6 +-
 .batch/night/staging/ruling-1205-ai-slop-gate.md   |  28 ++++++
 .../__tests__/batch-chapter-workflow.test.ts       |  23 ++++-
 .../__tests__/generate-draft.command.test.ts       | 100 +++++++++++++++++++++
 src/shared/__tests__/ai-slop-scan.test.ts          |  54 ++++++++++-
 src/shared/ai-slop-rules.ts                        |   2 +-
 src/shared/ai-slop-scan.ts                         |  53 +++++++----
 8 files changed, 245 insertions(+), 22 deletions(-)
```

5. 新 HEAD sha：`65420ed0e`（分支 `card/ai-slop-gate`；前一笔 `d6e6604c8`）

6. 第 1–8 条的「文件:行」：见 §一（每条下已列）

7. 提交方式：`git add` 只加 8 个本卡路径；`git commit --no-verify`（本笔含 `.batch/` 协作文档，按裁定 R10 与负责人书面授权，例外仅限本笔，理由已写进提交信息）；提交前 `git status --porcelain` 暂存区为他人改动以外的空集

8. 未 push、未打 tag、未动其它分支、未 amend

## 四、偏差与待裁（照实写）

1. **键数算术**：裁定写「写稿链 17 键、修稿链 18 键」，同句又说「两处差异只多了这两个键」。17＋2＝19，故 18 与「只多两个键」不自洽。实现与文档按**写稿链 17 键 / 修稿链 19 键**写（与「只多 `revisionId`、`revisionIndex` 两个键」自洽），测试以 `Object.keys` 差集钉死这两个键。若裁定本意是 18 键，请指出第三处被合并的键，我再改。

2. **C3 覆盖边界**：见 §一-4。当前覆盖到「真实写稿命令在批量口径下逐章扫描并落盘」＋「`auto_finalize` 快路径逐章仍建命令」，未做「整条批量工作流 + 真实命令」的合体用例（成本：为真实命令补约 25 个 IPC 频道假件，且要改该文件既有 mock 结构，14 条既有用例须保持绿）。需要合体版请裁，我按 (a) 或 (b) 路线补。

3. **`--no-verify`**：仅本笔与随后这笔回执入库使用，其余提交照常过钩子；提交信息已写明理由。

4. **测试框架报错与本卡无关**：`electron/services/__tests__/main-generation-owner.test.ts` 裸跑 186 failed 是 `better-sqlite3` NODE_MODULE_VERSION 145 vs 127（需 `pnpm prepare:native-node`），未纳入本卡读数。

<!-- DONE -->
