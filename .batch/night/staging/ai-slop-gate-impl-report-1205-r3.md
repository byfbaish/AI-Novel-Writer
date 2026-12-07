# CARD-1205 实施回执（r3 · 收尾）

- 分支：`card/ai-slop-gate`（基线 `exp/mainline-1119` @ `376a633e5`）
- 全卡提交链：
  - `53f00d470` 首笔（规则块 + 74 条表 + 分档日志）——删 7 行
  - `65420ed0e` 返工笔（R12/R14 + C2/C3 用例 + 文档同步）——删 22 行
  - `ab4d31c19` r2 回执入库
  - **`4bddcfe3a` 本笔（r3 收尾）**：B3 反例落回「碎了」＋设计稿/卡文同步——删 3 行
- r1（`ai-slop-gate-impl-report-1205.md`）、r2（`…-r2.md`）两份回执保留未动；数字口径以本文件为准。
- 未 push、未 amend / rebase / reset、未改其它分支。

## 一、第 1 条：H2 删除行白名单（29 行逐条对齐）

全卡两笔（`53f00d470` + `65420ed0e`）共删 **29 行**，与 `git show --numstat` 求和一致（7 ＋ 22 ＝ 29）。全部为**行内改写**（同位置同语义替换或注释重写），**无一条删除断言、无一条删除用例体、无一条删除既有测试的期望值**。

### A. 首笔 `53f00d470`（7 行）

**A-1 ~ A-4 `src/services/workflows/commands/generate-draft.command.ts`（4 行）**

1. `-${PROSE_REGISTER_BLOCK_ZH}【文风要求】` → 改为 `${PROSE_REGISTER_BLOCK_ZH}${AI_SLOP_RULES_BLOCK_ZH}【文风要求】`（只在语域块后插 AI 味块，文风标题不动）
2. `-${PROSE_REGISTER_BLOCK_EN}[Writing style]` → 改为 `${PROSE_REGISTER_BLOCK_EN}${AI_SLOP_RULES_BLOCK_EN}[Writing style]`（英文材料块同址）
3. `-      injectProseRegisterIntoInitialPrompt(writingLanguage, promptBuilder.build()), reconciliationBlock, authorItemsFallback, chapterMaterials.predecessorBlock,` → 外层再套 `injectAiSlopRulesIntoInitialPrompt`，实参拆成两行（语序保证「语域 → AI 味 → 文风」）
4. `-      // D18-C3 · 照抄体检（产出层，只报不拦；2026-11-04 首轮接线）。` → 换成 CARD-1205 的三行注释（扫描时点/写盘时点说明）

**A-5 `src/services/workflows/commands/review-chapter.command.ts:274`（1 行）**

5. `-    return ipc.invokeWithProjectSession(requireWorkflowProjectSession(params.context), 'review-revision:commit-review', {` → 改为 `const receipt = await ipc.invokeWithProjectSession(… 'review-revision:commit-review', {`，其后 `await this.recordRevisionSlopScan(receipt, params, prepared.modelId)` 再 `return receipt`。**同一次调用、同一份参数**，只是把回执接住用于补扫（`source='review'`）；无断言删除。

**A-6 `src/services/workflows/commands/review-revision-command.ts:172`（1 行）**

6. `-    return ipc.invokeWithProjectSession(requireWorkflowProjectSession(params.context), 'review-revision:commit-revision', {` → 改为 `const receipt = await ipc.invokeWithProjectSession(… 'review-revision:commit-revision', {`，回执后 `await this.recordRevisionSlopScan(receipt, params, prepared.modelId)` 再返回。同上，仅接住回执；无断言删除。

**A-7 `src/services/workflows/commands/__tests__/review-revision-runtime.test.ts:59`（1 行）**

7. `-function setup(responses: Response[], projections: FinalizedContinuityProjection[] = [], activeSource = source, canon: CanonFixture = {}) {` → 形参表末位追加 `slopLog: 'ok' | 'throw' = 'ok'`（带一行注释，控制 `generation:record-slop-scan` 假件行为）。**只加带默认值的新形参**，既有 56 条用例的调用签名一个字未改；无断言删除、无用例删除。

### B. 返工笔 `65420ed0e`（22 行）

**B-1 ~ B-18 `src/shared/ai-slop-scan.ts`（18 行）**

8. `/** 一条日志的公共字段：写稿链与修稿链各自填，命中细节由 \`toAiSlopLogEntries\` 补齐。 */export interface AiSlopLogContext {` → 拆回「独立注释块 ＋ `export interface`」两行（修正早前重复写入造成的格式粘连）
9. ` * 免得两处手抄 16 个键 —— 抄错一个键不会有任何编译错误，只会让周报少一列。` → 改「17 个键」
10. ` * ### 两处与任务书正文的收紧（都写进回执，不是偷偷改）`
11. ` * 1. 去重键在 \`sentenceStart|group\` 之外多带了 \`risk\`：同一句里 B1-21（high）与`
12. ` *    B1-05（low）会撞同一族，若只按族去重，表序在前的 low 会把 high 吞掉 ——`
13. ` *    而 high 的存在意义就是进周报。按档分开去重后两种档各留一条，T5 的`
14. ` *    「B1-05 ＋ B1-28 同句只出 1 行」不受影响（两条都是 low）。`
15. ` * 2. \`high\` 不参与 mid 的族计数（与任务书一致，这里写明是因为它同样落在本函数内）。`

    （10–15 整段被「合并口径（裁定 R12）」新注释块替换：R12 已否定「键里多带 risk」）

16. `  const deduped = new Map<string, { hit: AiSlopHit; patternIds: string[] }>()`
17. `    const key = \`${hit.sentenceStart}|${hit.group}|${hit.risk}\``
18. `    const existing = deduped.get(key)`
19. `    if (existing) {`
20. `      if (!existing.patternIds.includes(hit.patternId)) existing.patternIds.push(hit.patternId)`
21. `      continue`
22. `    }`
23. `    deduped.set(key, { hit, patternIds: [hit.patternId] })`
24. `  const selected: AiSlopSelectedHit[] = [...deduped.values()]`
25. `    .map(item => ({ ...item.hit, patternIds: [...item.patternIds] }))`

    （16–25 是同一函数体的键构造与合并实现：改成按 `sentenceStart|group` 合并、取最高档定 `risk`/`patternId`、`patternIds` 全收）

**B-19 `src/shared/ai-slop-rules.ts`（1 行）**

26. `B3 万能量词／占位：… 反例：「有什么东西碎掉了」。` → 同位置改写反例（R14；本笔再订正为「有种东西碎了」）

**B-20 `src/shared/__tests__/ai-slop-scan.test.ts`（1 行）**

27. `  it('日志行映射：16 个键齐全，偏移可回切原文', () => {` → 标题改「写稿链 17 个键（16 字段 ＋ patternIds）」并新增 `toHaveLength(17)` 断言；**用例体与既有断言一条未删**

**B-21 `src/services/workflows/__tests__/batch-chapter-workflow.test.ts`（1 行）**

28. `  generateDraftOptions: [] as Array<{ selectedCandidateDrafts?: Array<Record<string, unknown>> }>,` → 类型加 `batchId?: string`（C3 用例读该字段）；既有 28 条用例断言未动

**B-22 `.batch/night/staging/design-ai-slop-gate-20261205.md`（1 行）**

29. `-**唯一缺口（照实写，2026-12-05 已补）**：修稿链（…）首期**不扫**。…` → 标题与措辞改为「**修稿链缺口（照实写；2026-12-05 已补齐）**」，正文事实（已补两条、`alreadySaved` 仍不扫）不变（D3/R4）

### C. 本笔 `4bddcfe3a`（3 行，新增，单列以免与 29 混算）

30. `src/shared/ai-slop-rules.ts:35` 反例「有种东西碎掉了」→「有种东西碎了」
31. `.batch/night/staging/design-ai-slop-gate-20261205.md:145` 同一处注释同步（并写明「碎掉了」为何 0 命中）
32. `.batch/night/cards/CARD-1205-ai-slop-gate-impl.md:82` 卡文内规则副本同步反例文案

三笔合计删除 32 行：**29（二验口径）＋ 3（本笔 R14 订正）**。

## 二、第 2 条：R14 残留（反例落回「碎了」）

- `src/shared/ai-slop-rules.ts:35`：反例现为「有种东西**碎了**」
- `.batch/night/staging/design-ai-slop-gate-20261205.md:145`：注释同步，写明「反例必须落在正则的『碎了』上——写成『碎掉了』对 B3-01 是 0 命中」
- `.batch/night/cards/CARD-1205-ai-slop-gate-impl.md:82`：卡文内规则副本同步（属 R4 文档同步，若负责人不希望动卡文此句，请裁，我改回）
- 实测（`node -e` 直接跑 B3-01 正则原文）：

```
有种东西碎了 = true
有种东西碎掉了 = false
```

- 74 条扫描表一条未动（`B1:34 B3:6 B4:8 B5:7 B7:2 B14:3 B15:14`，id 唯一 74）——本笔只改规则块的「反例」文案，不改任何 `pattern`/`id`/`risk`
- 设计稿 `:22` 表格里的「有什么东西碎掉了（专栏）」是语料原文列，按原样保留（不是规则反例）

## 三、第 3 条：键数订正（写稿链 17 / 修稿链 19）

口径统一为：写稿链 **17 键**（16 字段 ＋ `patternIds`）；修稿链 **19 键**（再加 `revisionId`、`revisionIndex`），**差异只在后两个键**。

- `src/shared/ai-slop-scan.ts:104`（键数注释）、`:126`（「修稿链多传 … 出 19 个键（写稿链 17 键，差异只有这两个）」）
- `.batch/night/staging/design-ai-slop-gate-20261205.md:179`（§3.2 键数 bullet，17/19）
- `src/shared/__tests__/ai-slop-scan.test.ts:200`（写稿链 `toHaveLength(17)`）、`:215`（修稿链 19，`Object.keys` 差集恰为 `['revisionId','revisionIndex']`）
- r2 回执 §一-7 的标题仍写「修稿链 18 键」，**r2 按规矩保留不动**，以本文件 17/19 为准；r2 §四-1 当时的待裁项至此结案（实际就是 19）

## 四、交回读数

1. 新 HEAD sha（本笔）：**`4bddcfe3a`**（其父 `ab4d31c19`；分支 `card/ai-slop-gate`）

2. `pnpm check:fast`（本笔提交后复跑）：

```
[check:fast] batch-hygiene ✓ 0.5s
[check:fast] 全部通过。
EXIT=0
```

3. `git show --numstat` 删除行统计（两笔合计对上 29）：

```
53f00d470 删除 7（下列为 增/删 两列）
  62 1  src/services/workflows/commands/__tests__/review-revision-runtime.test.ts
  72 4  src/services/workflows/commands/generate-draft.command.ts
   4 1  src/services/workflows/commands/review-chapter.command.ts
  52 1  src/services/workflows/commands/review-revision-command.ts
65420ed0e 删除 22
   5 1  .batch/night/staging/design-ai-slop-gate-20261205.md
  22 1  src/services/workflows/__tests__/batch-chapter-workflow.test.ts
  53 1  src/shared/__tests__/ai-slop-scan.test.ts
   1 1  src/shared/ai-slop-rules.ts
  35 18 src/shared/ai-slop-scan.ts
合计 29
```

（本笔 `4bddcfe3a` 另删 3 行：`1/1` × 3，文件见 §一-C）

4. 第 1–3 条的「文件:行」：见 §一（A-5 `review-chapter.command.ts:274`、A-6 `review-revision-command.ts:172`、A-7 `review-revision-runtime.test.ts:59`；B 组逐条已标文件与行）、§二（`ai-slop-rules.ts:35`、设计稿 `:145`、卡文 `:82`）、§三（`ai-slop-scan.ts:104`/`:126`、设计稿 `:179`、测试 `:200`/`:215`）

5. 改动后的相关测试（整文件跑，无 `-t`）：

```
src/shared/__tests__/ai-slop-scan.test.ts                 Tests  23 passed (23)   EXIT=0
electron/services/__tests__/ai-slop-scan-log.test.ts      Tests   7 passed (7)    EXIT=0
.../__tests__/generate-draft.command.test.ts              Tests 271 passed (271)  EXIT=0
```

（本笔只改文案与注释，未跑其余两份；`batch-chapter-workflow.test.ts` / `review-revision-runtime.test.ts` 未触及其断言，如需我再补跑一次可发一句。）

6. 提交方式：`git add` 只加 3 个本卡路径；提交前 `git diff --cached` 为空（无他人暂存）；`git commit --no-verify`（本笔含 `.batch/` 文档，按负责人书面授权，理由已写进提交信息）；未 push、未打 tag。

## 五、待裁（照实写）

1. 卡文 `:82` 的规则副本我一并同步成「有种东西碎了」——若卡文只允许补句界口径那种追加、不允许改规则副本，请裁，我改回原句并在设计稿 `:145` 加注两者关系。
2. `4bddcfe3a` 的 3 行删除是否也要计入后续「删除行白名单」累计口径（当前：两笔 29 行 ＋ 本笔 3 行 ＝ 32）。

<!-- DONE -->
