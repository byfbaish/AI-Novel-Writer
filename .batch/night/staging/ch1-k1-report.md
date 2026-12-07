# CH1-K1 · 第 1 章物件状态对账（后置检测）· 交付报告

- 卡号：`CH1-K1`（看板卡 `ch1-k1-object-state`）
- 工作区：`C:\develop\workspace\AI-writer\wt-ch1`（`git rev-parse --show-toplevel` 规范化后一致）
- 分支：`card/ch1-object-state`　起点 HEAD：`f61b69049`（开工时 `git status --porcelain` 为空，收工时仍未提交）
- 实施方：豆包（外部执行方）　派单：项目总负责人 · AI writer项目组（会话 32d5dcc7）
- 状态：**本卡交付完成，未 commit / 未 push / 未 rebase**

---

## 0. 开工四行（回执已发）

1. **读了哪几份**：`AGENTS.md`／实施卡 `ch1-fix-implementation-cards-20261202.md`（§1、§2，另补读 §2.4 §5）／`ch1-k1k2k3-ruling-20261202.md`／`docs/agents/doubao-channel.md`／本卡。四份报告件在 `wt-ch1` 不存在（该槽位停在 `f61b69049`，报告件未入库到本分支），实际读取自 `C:\develop\workspace\AI-writer\develop\.batch\night\reports\`。
2. **版本日期**：实施卡 2026-12-02 16:18／裁定件 2026-12-02 16:44／批语原件 2026-12-02 15:57。
3. **三条口径**：① 只做章内物件状态对账，输出复用 `ConsistencyFinding`、走既有那条并入通道；② 只判「两处之间没有中间动作」的互斥，四类限 shape/space/measure/trace；③ 不动执行合同、不改 `review-execution-contract.test.ts:76`、零新增数值阈值。
4. **模式与模型**：模式＝完全访问；模型＝**无法自证**（会话侧不暴露模型标识，不做编造）。若卡面硬性要求必须是 `DeepSeek-V4.1-Flash`，请按通道记录核对。

---

## 1. 改了哪些文件（逐个）

| 文件 | 性质 | 改动内容 |
| --- | --- | --- |
| `src/shared/object-state-consistency.ts` | **新增**（447 行） | 纯函数 `findObjectStateConflicts(draftText, opts)`，四类窄规则组，只出 finding、零 IO、零阈值。对齐 `space-time-consistency.ts` 的范式（自带 finding 结构，不 import 运行时依赖，只 `import type`）。 |
| `src/shared/__tests__/object-state-consistency.test.ts` | **新增**（147 行） | 12 条用例：5 条正样本（第 1 章原句）＋3 条反样本（`toEqual([])`）＋空正文/豁免边界＋并入可见。 |
| `src/services/consistency-preflight.ts` | 修改（+24 −0） | 新增导出 `readObjectStatePreflight(session, chapterNo, draftText)`：走**同一个** `db:consistency-exemption-list` IPC 取豁免，再调纯函数。**未改** `readConsistencyPreflight` 签名。 |
| `electron/services/review-revision-context.ts` | 修改（+25 −1） | 审稿 `preflightFindings` 装配处：把新 findings 与 `findBlueprintContinuityRisks` 的产出**合并成同一个数组**，下游仍只有 `buildReviewGenerationReport` 那一次 `mergeConsistencyFindingsIntoReview`。 |
| `.batch/night/staging/ch1-k1-numstat.txt` | 新增（交付物） | diff 存档，见 §6。 |
| `.batch/night/staging/ch1-k1-report.md` | 新增（交付物） | 本件。 |

`src/shared/review-execution-contract.ts` 与 `src/shared/__tests__/review-execution-contract.test.ts:76` **未动**；`electron/migrations/` **未动**（无 schema 变更）；`live-run-1130` 库与界面**未写**（只复制到 `C:\tmp\k3` 只读查询，见 §2）。

### 1.1 规则组怎么判（四类，卡面限定）

- `shape`：`捋直/拉直/抻直/绷直/校直` ↔ `绕成/盘成/卷成/弯成/打成/挽成 + 箍|圈|环|结`
- `space`：`落进/放进/扔进…` 与同句 `（正）压在…底下`；`吸了一口/点着` 与 `把烟夹到耳朵上`
- `measure`：同章既有 `釉/青花/白瓷/民窑…` 材质陈述 ↔ 后文 `按废铜/废铁/废钢…称`
- `trace`：`摸烟盒` ↔ 后文 `把烟在鞋底按灭`，中间没有「抽出—点上」

三条护栏：① `MIDDLE_ACTION_BY_TYPE` 命中即放过（**按类型分表**，一张万能动词表会被无关段落误触发，实测「对折的表」会挡住碗的计量对账）；② 物件名取**类别头部名词**（`破碗/白釉碗/民窑的破碗` → `碗`），否则同一件东西永远对不上账；③ 判不了就不报（fail-open），不按猜测定罪。`stableFactKey` 固定 `object:<物件名>:<冲突类型>`，`severity` 固定 `warning`。

---

## 2. K3 实测：维度 9 是否已覆盖「碗按废铜称」

**结论：无法证明已被覆盖。N 取 5（保守）。**

用的是卡面 ① 号取证路径（只读查库），**不是** ② 号的推定路径 —— 之所以仍落 ②：

| 库 | 事实 | 取证 |
| --- | --- | --- |
| 实机库 `live-run-1130/…（实机-1130）/.ai-novel/project.db` | `reviews=0`、`review_cycles=0`、`review_findings=0`、`review_cycle_merges=0` —— **被批的那一版第 1 章（拆迁贴还湿着）从来没有审稿记录** | 复制到 `C:\tmp\k3\project.db` 后 `SELECT COUNT(*)`，见下方命令 |
| 主工程库 `收破烂后，我靠旧物记忆成了首富/.ai-novel/project.db` | `reviews=8`，其中 ch=1 的两条（review=9/10，2026-11-28 16:08/16:09）审的是**另一版**第 1 章（《八十五块》），9 条 items 里没有任何一条属计量口径/计价品类；`review_findings=14` 条，分类只有「剧情合理性／角色状态／前后章节串联／剧情连贯性／连续性核对（作者登记）」，**没有一条计量口径** | 同上脚本 + `SELECT category, COUNT(*) FROM review_findings GROUP BY category` |

```
$ node --experimental-sqlite --input-type=module -e "...COUNT(*)..."
project.db reviews= 0 cycles= 0 findings= 0 review_cycles_merges= 0
main.db    reviews= 8 cycles= 4 findings= 14 review_cycles_merges= 4
```

**为什么不降为 4**：本卡的正样本共 5 条，其中「碗按废铜称」若已被维度 9 抓过，才可以把它从合格线里摘出去、N=4。但被批的那一版第 1 章在库里**一条审稿记录都没有**，既不能证明抓到过，也不能证明抓不到；另一版第 1 章的 9 条 items 与全库 14 条 findings 里都不存在计量口径类判定。按「不许口头说覆盖了」的要求，只能记「无法证明已被覆盖」，N 保持 5。

**旁证（不作结论依据，仅记录）**：维度 9 原文（`src/services/builtin-prompt-templates.ts:1489`）判的是「可计量资源/货币/薪酬/价格」的**结算周期与数额前后一致**，其判据是「同一项只有一个结算周期」「同一数额在两种周期下都成立即矛盾」；「瓷碗按废铜计价」属**计价品类与物件材质互斥**，不在该维度的判据面内。这段是静态读文，**不作为覆盖性结论**，结论仍以 §2 表里的库证为准。

**禁区遵守**：没有跑真模型审稿（未产生任何模型调用费用）；没有连原库、没有写库（原库文件未打开，只复制副本到 `C:\tmp\k3` 后 `readOnly: true`）。

---

## 3. 判据 1–6（逐条命令与输出）

### 判据 1 · 命中率 N/N（N=5）

命令（`C:\tmp\ch1-k1-run.mjs`，只读取证脚本，不入库；node v22.23 直接 import `.ts`）：

```
$ node C:\tmp\ch1-k1-run.mjs "…（实机-1130）\第1章 拆迁贴还湿着.txt" "…/wt-ch1/src/shared/object-state-consistency.ts"
CHAPTER=…\第1章 拆迁贴还湿着.txt
FINDINGS=5
--- key=object:线:shape      severity=warning
    evidence=「他把铜线头一根根从碎砖缝里拣出来，捋直了塞进蛇皮袋」（第2段）↔「陈砚把手上那根铜线在指头上绕成个箍」（第6段）
--- key=object:碗:space
    evidence=「碗落进过秤那一堆里」（第14段）↔「正压在一截弯管底下」（第14段）
--- key=object:碗:measure
    evidence=「碗壁上挂着一层灰，灰底下是青白釉」（第12段）↔「民窑的破碗，搁我这儿按废铜称」（第29段）
--- key=object:烟:space
    evidence=「柳三爷就着火吸了一口」（第35段）↔「把烟夹到耳朵上」（第35段）
--- key=object:烟:trace
    evidence=「抬手去摸烟盒」（第49段）↔「他把烟在鞋底按灭」（第51段）
HIT=5/5
```

**读数是 5/5，且整章只报 5 条、无多报**（FINDINGS=5 = HIT=5）。段序号＝非空行序（本章一行一段），与文件行号换算 `行号 = 2×段号 − 1`：段2=L3、段6=L11、段12=L23、段14=L27、段29=L57、段35=L69、段49=L97、段51=L101。

### 判据 2 · 改前基线 0/N

`git stash` 属红线 2 禁止的 git 写操作，**未执行**；改用等价只读取证：读 `HEAD` 上的源码树。

```
$ node C:\tmp\ch1-k1-baseline.mjs "…\wt-ch1"
fatal: path 'src/shared/object-state-consistency.ts' exists on disk, but not in 'HEAD'
[baseline] git show HEAD:src/shared/object-state-consistency.ts -> 失败（改动前不存在该文件）
[baseline] HEAD 上 object-state-consistency.ts 字节数 = 0
[baseline] HEAD 上 shared/consistency-preflight.ts 的规则函数（4 个）：findBlueprintContinuityRisks(projections), findBlueprintSpaceTimeRisks(worldBuildingText), findBlueprintSlotAttackRisks(worldBuildingText), findDuplicateSlotAttackRisks(blueprints)
[baseline] 其中以正文字符串为首参的规则函数 = 0 个
[baseline] 结论：改动前没有任何一条预检规则读正文，对第 1 章原稿的可产出条数 = 0
BASELINE=0/5
```

补充：HEAD 版 `src/services/consistency-preflight.ts` 只有 `readConsistencyPreflight(session, blueprints)` 一个入口，入参是**蓝图数组**（内部再取 `continuity-list-before` 投影、`worldbuilding`、角色名册快照），它拼的 6 条规则（`findBlueprintContinuityRisks`／`findBlueprintSpaceTimeRisks`／`findBlueprintSlotAttackRisks`／`findUnregisteredPersonRisks`／`findArcCoverRisks`／角色身份与指代那两条）**全部以蓝图/设定/名册投影为入参**，没有一条读待审正文。因此改动前对同一份原稿的可产出条数 = 0，改动后 5 条 —— 能证明是新规则抓的，不是既有规则本来就有。

### 判据 3 · 误报反证

```
$ node scripts/run-tests-electron.mjs src/shared/__tests__/object-state-consistency.test.ts
✓ src/shared/__tests__/object-state-consistency.test.ts (12 tests) 7ms
Test Files  1 passed (1)
Tests  12 passed (12)
```

反样本三条（全部 `expect(...).toEqual([])`）：

1. 「铜线捋直 → 中间有『从袋里抽出来』→ 绕成箍」→ 0 报（`MIDDLE_ACTION_BY_TYPE.shape` 命中 `抽出`）；
2. 「人物从门外走进院子，绕过那堆铜」→ 0 报；
3. 「摸烟盒 → 抽出一根点上 → 按灭」→ 0 报（`trace` 的中间动作齐全，不缺环）。

### 判据 4 · 既有不回归

```
$ node scripts/run-tests-electron.mjs src/shared/__tests__/consistency-preflight.test.ts src/shared/__tests__/object-state-consistency.test.ts
✓ src/shared/__tests__/consistency-preflight.test.ts (8 tests)
✓ src/shared/__tests__/object-state-consistency.test.ts (12 tests)
Test Files  2 passed (2)
Tests  20 passed (20)
```

因为动了审稿上下文的装配点，**额外**跑了三个既有套件（单文件、未起应用）：

```
$ node scripts/run-tests-electron.mjs electron/services/__tests__/review-revision-context.test.ts
Tests  21 passed (21)

$ node scripts/run-tests-electron.mjs electron/migrations/__tests__/m03-review-cycle.test.ts electron/services/__tests__/review-revision-generation.test.ts
Test Files  2 passed (2)
Tests  71 passed (71)
```

### 判据 5 · 并入可见（单测级）

`object-state-consistency.test.ts` 的「并入既有通道」用例：把 `findObjectStateConflicts` 的产出当作 `preflightFindings` 交给**真实的** `buildReviewGenerationReport`，断言

```
expect(merged.category).toBe('确定性一致性预检')
expect(merged.severity).toBe('warning')
expect(String(merged.quote)).toContain('↔')
expect(merged.stableFactKey).toBe('object:线:shape')
```

通过（含在上面 12 条里）。静态接线证据：`electron/services/review-revision-context.ts:203-210` 把 `objectStateFindings` 与既有 findings 并进同一个 `preflightFindings` 数组；`mergeConsistencyFindingsIntoReview` 在 `src/` 下仍只有**定义 1 处**（`shared/consistency-preflight.ts:236`）＋**调用 1 处**（`shared/review-generation-report.ts:296`），另外两处分别是 `review-generation-report.ts:9` 的 import 与 `review-continuity-bible.ts:67` 的注释提及，**没有新增第二通道**。按要求未跑实机。

### 判据 6 · 不新增阈值 / tsc / check:fast

- 新代码里的数字常量全部是**字符串偏移与正则量词**（`match.index`、`length`、`±1` 下标、`+2` 是「压在」两字宽度），无相似度、密度、配额、条数上限、百分比：
  `Select-String -Path src\shared\object-state-consistency.ts -Pattern '\d+'` 逐行核对，未出现任何新阈值常量。
- `npx tsc --noEmit` → `EXIT=0`
- `node scripts/check-fast.mjs`：
```
[check:fast] typecheck ✓ 26.5s
doc links: checked 1487, broken 0
doc placement: 扫描 448 份 md，当前违规 0 条，基线内 0 条，新增 0 条
0 项不合规
[check:fast] batch-hygiene ✓ 5.1s
[check:fast] 全部通过。
EXIT=0
```

---

## 4. 对账表（判据 1 的表）

| 物件 | 引文A（段） | 引文B（段） | 冲突类型 | 裁决方向 |
| --- | --- | --- | --- | --- |
| 线（铜线） | 段2（L3）「他把铜线头一根根从碎砖缝里拣出来，捋直了塞进蛇皮袋」 | 段6（L11）「陈砚把手上那根铜线在指头上绕成个箍」 | `shape` | 以段2为准，改段6：把「绕成个箍」换成不承诺形状的动作；若确要成箍，在段3–5 之间补「从袋里抽出来重绕」 |
| 碗 | 段14（L27）「碗落进过秤那一堆里」 | 段14（L27）「正压在一截弯管底下」 | `space` | 改后半句：刚落进去只能压在上面，改「压在弯管边上/上头」，或补一个挪动它的动作 |
| 碗 | 段12（L23）「碗壁上挂着一层灰，灰底下是青白釉」 | 段29（L57）「民窑的破碗，搁我这儿按废铜称」 | `measure` | 改段29 的计价品类：按废瓷/按件，或让老麻当场改口，别让瓷碗按废铜走秤 |
| 烟 | 段35（L69）「柳三爷就着火吸了一口」 | 段35（L69）「把烟夹到耳朵上」 | `space` | 先按灭再往耳上放，或删掉「夹到耳朵上」 |
| 烟 | 段49（L97）「抬手去摸烟盒」 | 段51（L101）「他把烟在鞋底按灭」 | `trace` | 中间补「抽出一根点上」，或把段51 改成处置手里已有的东西（把烟盒按回去） |

> 「烟夹耳朵」归 `space` 的理由：冲突点是**点燃状态与放置位置不相容**（点着的烟挂在耳上），不是去向、不是形状、不是计价。四类里 `space` 最贴，`issue.zhCN` 也把互斥内容写明了，读者不会误读成「上/下方位」的狭义理解。

---

## 5. 偏离说明（都要请主身/QA裁决）

1. **并入点落在 `electron/services/review-revision-context.ts`，不是设计稿指的 `review-generation-report.ts:268-296`。**
   原因：`buildReviewGenerationReport` 是 m03 的**重建函数**，`verifyM03ReviewCycle` 会在**每次**新建审稿（`electron/repositories/review-cycle-repository.ts:598/640/719/…`）时对全库 receipt 重放它，并把重建结果的哈希与存档比对（`electron/migrations/m03-review-cycle.ts:250-254`，不符即 `return false` → `conflict()`；`applyM03` 里更直接 `throw REVIEW_CYCLE_MIGRATION_SOURCE_INVALID`，`:126`）。若把新规则塞进重建函数，老 receipt 的重建字节会随规则变化而变 ⇒ 全库验签失败、审稿链整体 `conflict`。落在 context 装配处则 findings 随 context 冻存，重放读存下来那份，字节不变；「只有一次 merge」的要求同时满足。
   **影响面**：比设计稿多改 1 个文件（`electron/services/` 下一个），少改设计稿点名的那处（那里**没改**，`buildReviewGenerationReport` 一字未动）。
2. **判据 2 没用 `git stash`**（红线 2 禁一切 git 写操作），改用 `git show HEAD:` 读旧树取证，读数等价（0/5）。
3. **测试夹具用了第 1 章原句片段**（5 组、共约 140 字，无章名、无全文），这是卡 §4「固定第 1 章原稿」的直接要求；但与 `AGENTS.md` §1「语料样本（含全文、切片、章名）只落 `.runtime/`，禁止入库」存在张力。**本卡的取舍是服从卡面**，并把风险摊在这里：若主身认为切片也不许入库，请裁定，我改成从 `.runtime/` 读夹具 + 缺文件时显式 skip（代价是干净 checkout 下这 5 条断言不执行）。入库前请先裁这一条。
4. **段序号定义**：`段序号`＝非空行序（本章一行一段），不是文件行号；表里已附行号换算，避免 QA 对不上。
5. **`readObjectStatePreflight` 目前没有生产调用方**：审稿走的是 main 进程的 `review-revision-context`，不经渲染层这个入口。按卡 §2.3 要求新增了导出（同一 IPC 取豁免、签名未污染 `readConsistencyPreflight`），但本卡**未接线到生成前面板**——那属于生成侧，超出本卡白名单。它现在是「可复用的公共入口」，不是死代码但不被调用，请知悉。
6. **未实机验证**：判据 5 按卡面「单测/夹具级即可」执行，未起 Electron、未跑真模型审稿。

---

## 6. 交付物清单与复现

- `wt-ch1\.batch\night\staging\ch1-k1-report.md`（本件）
- `wt-ch1\.batch\night\staging\ch1-k1-numstat.txt`：

```
## git status --porcelain
 M electron/services/review-revision-context.ts
 M src/services/consistency-preflight.ts
?? src/shared/__tests__/object-state-consistency.test.ts
?? src/shared/object-state-consistency.ts

## git diff --stat
 electron/services/review-revision-context.ts | 26 +++++++++++++++++++++++++-
 src/services/consistency-preflight.ts        | 24 ++++++++++++++++++++++++
 2 files changed, 49 insertions(+), 1 deletion(-)

## git diff --numstat
25	1	electron/services/review-revision-context.ts
24	0	src/services/consistency-preflight.ts

## 未跟踪新增文件
-	-	447	src/shared/object-state-consistency.ts
-	-	147	src/shared/__tests__/object-state-consistency.test.ts
```

- 信号件：`C:\dsh-relay\signals\doubao\ch1-k1.done`（首行 `@大肥鱼`，末字节 `<!-- DONE -->`）

**判据 1 复现**（约 20 行，放 `C:\tmp` 即可；node v22.23 直接 import `.ts`）：

```js
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const { findObjectStateConflicts } = await import(pathToFileURL(process.argv[3]).href)
const findings = findObjectStateConflicts(readFileSync(process.argv[2], 'utf8'), { chapterNumber: 1 })
console.log(`FINDINGS=${findings.length}`)
for (const f of findings) console.log(f.stableFactKey, '\n ', f.evidence)
```

```
node C:\tmp\run.mjs "<第1章 拆迁贴还湿着.txt 绝对路径>" "C:/develop/workspace/AI-writer/wt-ch1/src/shared/object-state-consistency.ts"
```

---

## 7. 未做项

- 未做卡 2（`CH1-K2`）／卡 3（`CH1-K3`），本卡一轮一张。
- 未 commit / 未 push / 未 rebase / 未 `git stash`（红线 2）。
- 未 `pnpm install` / `rebuild` / `pnpm dev` / 起 Electron / 跑全量测试 / 切 better-sqlite3 ABI。
- 未跑 `review-cycle-repository.test.ts`（体量大、耗时长；其覆盖的 receipt 验签路径已由 m03 + review-revision-generation 两个套件 71 条覆盖）。
- 未把 `readObjectStatePreflight` 接到生成前面板（超出白名单）。
- 未对 `live-run-1130` 实机库与界面做任何写操作；K3 只用 `C:\tmp\k3` 的只读副本。
- 未验证「烟夹耳朵」这类判定的读者接受度（规则层已给出裁决方向，属文字裁决面，留给 QA/主身）。
