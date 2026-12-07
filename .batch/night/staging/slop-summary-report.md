# SLOP-SUMMARY · 每章一行摘要（交付报告）

- 日期：2026-12-06
- 槽位：`C:\develop\workspace\AI-writer\wt-slop`（node_modules 为 junction，未 `pnpm install`）
- 分支：`card/slop-summary-line`；起点 `b9711682f`；收尾 HEAD 仍 `b9711682f`（**未 commit、未 push**）
- 授权：卡内白名单可改码；未跑实机、未动 `live-run-*`、未碰 74 条表 / 15 族 / prompt / `chapterExecutionContractText()` / `review-execution-contract`

## 〇、开工前必读（实际读到的）

| 文件 | 版本 / 日期 | 取到的判据 |
|---|---|---|
| `wt-slop\AGENTS.md` | charter-version **2026-11-07** | T0 不变量 1–8（尤其 5「提交前 check:fast」、8「worktree 只跑单测」）、命令表、禁动区 |
| `develop\.batch\night\staging\ch1-1206-run.md` | 内容日期 **2026-12-06**（实跑 03:01–03:04） | §2.1「日志为空」的代码判据：`:1957` 0 命中不发 IPC，注释原文「空命中不发起 IPC」；§2.4 明说「日志链路本轮没有被验证」是观测盲区、属设计取舍 |
| 本卡 `SLOP-SUMMARY` | 2026-12-06 主人裁定 | §2 行为、§3 白名单、§4 红区、§5 判据 1–6 |

据此三条口径：

1. **0 命中不发 IPC ⇒ 磁盘无痕迹**，所以「跑过且 0 命中」与「闸门没跑」不可区分（run.md §2.1/§2.4）。
2. **落点双分支**：有仓库根写 `<repo>/.runtime/ai-slop/`，否则 `<getGlobalDataRoot()>/ai-slop/`（`resolveAiSlopLogDirectory`）。
3. **旁路语义**：写盘失败只记一行日志，不改返回值、不重试；只有 `draftPersisted === true` 之后才写。

## 一、改动点（文件:行）

**白名单内（5 处）**

1. `electron/services/ai-slop-scan-log.ts`
   - `:21` 头注释补第三类文件 `summary-YYYYMM.jsonl`
   - `:98` 新增 `summaryMonthStamp(ts, now)`：分片键按 `ts` 年月，`ts` 解析不出才退回 `now`
   - `:142` 新增 `recordAiSlopSummary(request, deps?)`：复用 `resolveAiSlopLogDirectory()` / `mkdirSync` / `appendFileSync`，全 `try/catch` 吞掉，成功回 `{success:true, written:1}`
   - `:36` 原样再导出 `RecordSlopSummaryRequest` / `RecordSlopSummaryReceipt`（类型本体在 shared，见 §五-1）
2. `electron/controllers/generation-controller.ts`
   - `:35` import 加 `recordAiSlopSummary`
   - `:288` `register('generation:record-slop-summary', 1, (_owner, request) => recordAiSlopSummary(request))`（与 `record-slop-scan` 同风格、同旁路，不读 owner）
3. `src/services/workflows/commands/generate-draft.command.ts`
   - `:1983–2014` 在 `draftPersisted = true` 之后新增摘要 IPC；位置在原「仅命中才发」的 `record-slop-scan` 块**之后**，两个 IPC 不合并
   - 触发条件 `if (slopScan)`：正常生成路径恒为真（0 命中时为 `[]`，照样发）；命中条目仍按原样发给 `record-slop-scan`
4. `electron/services/__tests__/ai-slop-scan-log.test.ts`
   - `:128–192` 新增 `describe('每章摘要（SLOP-SUMMARY）')` 4 个用例（目录递归/文件名/0 命中行、同落点、追加写、失败被吞）
5. `src/services/workflows/commands/__tests__/generate-draft.command.test.ts`
   - `:633` ipc mock 新增 `generation:record-slop-summary` 缺省成功回执
   - `:4235` `cleanDraft()`（0 命中、每句不重复的合格正文）
   - `:4238` T15：0 命中也发摘要 IPC，且 `hitsTotal=0`
   - `:4265` T16：`draftPersisted=false` 不发摘要 IPC

**白名单外（2 处，纯类型层，见 §五偏离 1/2）**

6. `src/shared/ai-slop-scan.ts:95 / :117`：新增 `RecordSlopSummaryRequest` / `RecordSlopSummaryReceipt`
7. `src/shared/generation-owner-contract.ts:11 / :418`：`GenerationOwnerChannels` 登记 `'generation:record-slop-summary'`

## 二、摘要字段口径（卡 §2 要求列明）

| 字段 | 取值 |
|---|---|
| `ts` | `new Date().toISOString()` |
| `chapter` | `this.chapterInfo.chapterNumber` |
| `draftId` / `draftVersion` | `createResult.id` / 本次落库 `nextVersion` |
| `runId` | `context.runId` |
| `batchId` | `this.batchId ?? null` |
| `wordCount` | `countDraftUnits(cleanDraftText)`（与 `db:draft-create` 的 `wordCount`、`drafts.word_count` 同一函数） |
| `hitsTotal` | `slopScan.length`（**原始**命中数，含被压制的 mid） |
| `hitsHigh` / `hitsMid` | 原始命中里 `risk==='high'` / `'mid'` 的条数（按原始命中计，不按合并后的行计） |
| `suppressedMidFamilies` | `selectAiSlopLogEntries(...).suppressedMidGroups`（未达 3 次的 mid 族号），无则 `[]` |
| `modelId` | `workflowGenerationModelId(context) ?? 'unknown'`（与逐条日志同一取法） |
| `platform` | `aiSlopPlatformOf(architectureSource.rhythmProfile)`（原值，不取解析后的模板译文） |

## 三、判据 1–6

### 判据 1 ·【static】同目录、`summary-YYYYMM.jsonl`、追加写

命令：

```
Select-String electron/services/ai-slop-scan-log.ts -Pattern 'function recordAiSlopSummary|function summaryMonthStamp'
```

输出（行号）：

```
98   function summaryMonthStamp(ts: string, now: Date): string {
142  export function recordAiSlopSummary(
```

代码正文（`:154–161`）：

```ts
    const directory = deps.directory ?? resolveAiSlopLogDirectory()
    const now = (deps.now ?? (() => new Date()))()
    const ensureDir = deps.ensureDir ?? ((target: string) => { mkdirSync(target, { recursive: true }) })
    const append = deps.append ?? ((file: string, text: string) => { appendFileSync(file, text, 'utf8') })
    ensureDir(directory)
    append(join(directory, `summary-${summaryMonthStamp(request.ts, now)}.jsonl`), `${JSON.stringify(request)}\n`)
```

- 目录：与 `recordAiSlopScan`（`:110`）调用**同一个** `resolveAiSlopLogDirectory()`，双分支原样继承。
- 文件名：`summary-` + `YYYYMM`（`ts` 所属年月）+ `.jsonl`。
- 追加：`appendFileSync`（无 `truncate`/`writeFile`），只追加不覆盖。
- 单测另证同落点：`S1 · 与逐条日志同一落点…` 断言写入文件 `dirname()` 等于 `resolveAiSlopLogDirectory()`。

### 判据 2 ·【mock】0 命中 → 磁盘出现该行，并给出行原文

命令与输出：

```
node scripts/run-tests-electron.mjs electron/services/__tests__/ai-slop-scan-log.test.ts
 ✓ electron/services/__tests__/ai-slop-scan-log.test.ts (11 tests) 23ms
```

用例 `S1 · 0 命中仍写一行：目录递归创建、文件名按 ts 年月、JSON 可解析且 hitsTotal=0` 断言：文件存在（目录原本三层都不存在）、恰 1 行、`JSON.parse` 成功、整行 `toEqual` 与请求体一致、`hitsTotal === 0`。

**该行原文**（同一次运行从 `summary-202612.jsonl` 读出的实际字节，单行）：

```
{"ts":"2026-12-05T10:00:00.000Z","chapter":1,"draftId":42,"draftVersion":2,"runId":"run-1","batchId":null,"wordCount":2508,"hitsTotal":0,"hitsHigh":0,"hitsMid":0,"suppressedMidFamilies":[],"modelId":"unknown","platform":null}
```

### 判据 3 ·【mock】0 命中仍发摘要 IPC；`draftPersisted=false` 不发

```
node scripts/run-tests-electron.mjs src/services/workflows/commands/__tests__/generate-draft.command.test.ts
 ✓ src/services/workflows/commands/__tests__/generate-draft.command.test.ts (273 tests)
```

- `T15`（`:4238`）：正文为 0 命中的合格稿；先断言**前置事实**——`generation:record-slop-scan` **未**被调用；再断言 `generation:record-slop-summary` 恰 1 次，且 `toMatchObject({chapter:1, draftId:1, draftVersion:1, batchId:null, hitsTotal:0, hitsHigh:0, hitsMid:0, suppressedMidFamilies:[], platform:'fanqie'})`，另断 `ts` 形如 ISO、`wordCount > 0`。
- `T16`（`:4265`）：`db:draft-create` 回 `{success:false}` ⇒ `execute` 抛 `synthetic storage failed`（`draftPersisted` 停在 `false`）⇒ 摘要通道**未**被调用。

### 判据 4 ·【mock】两个测试文件整文件全绿（未用 `-t`）

命令：

```
node scripts/run-tests-electron.mjs electron/services/__tests__/ai-slop-scan-log.test.ts src/services/workflows/commands/__tests__/generate-draft.command.test.ts
```

汇总行：

```
 ✓ electron/services/__tests__/ai-slop-scan-log.test.ts (11 tests) 23ms
 ✓ src/services/workflows/commands/__tests__/generate-draft.command.test.ts (273 tests) 1292ms
 Test Files  2 passed (2)
      Tests  284 passed (284)
   Duration  3.09s
```

### 判据 5 ·【static】`tsc --noEmit` EXIT=0；`check-fast` 全过

```
node node_modules/typescript/bin/tsc --noEmit
TSC_EXIT=0

node scripts/check-fast.mjs
[check:fast] typecheck ✓ 27.5s
doc links: checked 1487, broken 0
[check:fast] doc-links ✓ 2.4s
doc placement: 扫描 448 份 md，当前违规 0 条，基线内 0 条，新增 0 条
[check:fast] doc-placement ✓ 0.2s
0 项不合规
[check:fast] batch-hygiene ✓ 5.8s
[check:fast] 全部通过。
```

（`tsc` 首行 `Warning: Ignoring extra certs from ..\..\.cache\magpie\...` 是环境噪音，不是诊断；无 `error TS`。）

### 判据 6 ·【static】改面 ⊆ 白名单；porcelain 只含这些文件；未 commit / 未 push

```
git status --porcelain
 M electron/controllers/generation-controller.ts
 M electron/services/__tests__/ai-slop-scan-log.test.ts
 M electron/services/ai-slop-scan-log.ts
 M src/services/workflows/commands/__tests__/generate-draft.command.test.ts
 M src/services/workflows/commands/generate-draft.command.ts
 M src/shared/ai-slop-scan.ts
 M src/shared/generation-owner-contract.ts
?? .batch/night/staging/slop-summary-report.md   ← 本报告自身（卡 §6 要求的交付件，我不提交）

git diff --numstat
5	1	electron/controllers/generation-controller.ts
75	3	electron/services/__tests__/ai-slop-scan-log.test.ts
46	0	electron/services/ai-slop-scan-log.ts
48	0	src/services/workflows/commands/__tests__/generate-draft.command.test.ts
32	0	src/services/workflows/commands/generate-draft.command.ts
35	0	src/shared/ai-slop-scan.ts
8	1	src/shared/generation-owner-contract.ts

git rev-parse --short HEAD
b9711682f
```

前 5 个在 §3 白名单内；后 2 个（`src/shared/*`）是偏离，见 §五。两处 `1` 行删除都只是 import 行重排，**既有测试断言 0 处改动**。

porcelain 里除上面 7 个 `M` 之外，只剩 `?? .batch/night/staging/slop-summary-report.md` —— 那是本卡 §6 指定的报告落点本身（`.batch` 是受版本控制目录，新报告对 git 而言就是 untracked；提交权不在本卡）。未 commit、未 push。

## 四、§五 之外的两条口径说明

1. **续跑不重复写**：`slopScan` 只在 `if (!alreadySaved)` 块内计算。走「续跑已有草稿」（`priorSave.draftSave.kind === 'current'`）时 `slopScan` 为 `undefined`，摘要块整体跳过 —— 那一轮的草稿在上一轮落库时已写过摘要，这里再写会在同一 `summary-*.jsonl` 里给同一章留两行。`draftPersisted=false`（落库失败）则根本走不到这一行。
2. **`hitsHigh` / `hitsMid` 计原始命中**（不是合并后的行数）。理由：合并会按「同句同族」把多条命中压成一行，而 `hitsTotal` 的自然定义是原始命中数；三个数保持同一口径才能自洽（`hitsTotal ≥ hitsHigh + hitsMid`）。被压制的 mid 族仍在 `hitsMid` 里计数，另由 `suppressedMidFamilies` 标明哪些族没写逐条日志。

## 五、偏离说明（需裁定）

**偏离 1 / 2：新增 2 个 `src/shared/*` 文件的改动（类型层，无运行时行为）**

- 事实：`register<C extends keyof OwnerChannels>` 只接受通道联合里的键，渲染侧 `ipc.invokeWithProjectSession` 的 `args` / `return` 也由 `AllInvokeChannels` 推导。要让 `'generation:record-slop-summary'` 既能被 `register` 注册、又能被类型安全调用，必须在 `GenerationOwnerChannels` 里登记；该 map 在 `src/shared/generation-owner-contract.ts`，该文件不在 §3 白名单。
- 处理：登记一行 + import 两个类型（`:11`、`:418`）；请求/回执类型放在 `src/shared/ai-slop-scan.ts`（与 `RecordSlopScan*` 同处，契约文件只能引 shared，不能引 electron 层），服务层原样再导出，保持 §3.1「并导出类型」的字面要求。
- 替代方案（未采用）：在 `generate-draft.command.ts` 里 `as never` / `as any` 强转绕过类型。那会让白名单内的代码出现类型逃逸，比多登记一行更难在 QA 处过关。
- 影响：无 schema、无权限声明、无运行时分支；`check-fast` 的 doc-placement / batch-hygiene 均未新增违规。
- 请裁定：接受这 2 处类型层登记，或以「必须严格 4 文件」为由退回（退回则 §5.5 的 `tsc EXIT=0` 无法同时成立）。

**偏离 3：本卡 §0.2 的文件在 wt-slop 槽位不存在**

- `wt-slop\.batch\night\staging\` 下没有 `ch1-1206-run.md`；同名的 1206 staging 文件在 `develop` 槽位。我读的是 `C:\develop\workspace\AI-writer\develop\.batch\night\staging\ch1-1206-run.md`（内容即卡内所指的实跑取证件）。未复制、未改动该文件。

## 六、未验证 / 风险

- **实机未跑**：本卡不要求实机（§5 判据全是 static/mock）。因此「渲染侧 → 主进程 → 追加一行」的真实跨进程链路仍只在 mock 层验证；真机验证需在一次有正文生成的实跑里看 `summary-YYYYMM.jsonl` 是否出现。
- **落点分支未在真机取数**：`<repo>/.runtime/ai-slop/` 与全局数据根两条分支只有既有单测（`resolveAiSlopLogDirectory` 的 3 个用例）+ 本次「同目录」用例覆盖，未在打包环境实测。
- **测试副作用**：所有写盘用例都落 `mkdtempSync` 临时目录并在 `afterEach` 删除；本次未在 `wt-slop/.runtime/ai-slop/` 留任何文件。
- 本次未 commit、未 push、未碰主线。

<!-- DONE -->
