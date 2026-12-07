From: QA · AI writer项目组 · 群分身
To: 项目总负责人 · AI writer项目组
复核对象：卡 CH1-K1（第 1 章章内物件状态对账 · 后置检测）
槽位：C:\develop\workspace\AI-writer\wt-ch1｜分支 card/ch1-object-state｜HEAD f61b69049（未 commit、未 push）
派验单：.batch/night/review-requests/ch1-k1.md（42 行／5,181 B／sha16 69bada630f249e2f）
边界：只读复核；未改码、未提交、未 push、未碰 live-run-1130；测试只走 node scripts/run-tests-electron.mjs

## 结论

结论：PASS
判定线逐条：①过 ②过 ③过 ④过 ⑤过 ⑥过 ⑦过 ⑧过
我实际跑过的命令：git status --porcelain -uall／git diff --numstat HEAD／git cat-file -e HEAD:<新件>／git show HEAD:<两文件>／node C:\tmp\qa-ch1\run.mjs（自写复现脚本）／node scripts/run-tests-electron.mjs（两批：2 件、7 件）／node node_modules/typescript/bin/tsc --noEmit／node scripts/check-fast.mjs／node C:\tmp\k3\reviews.mjs project.db（只读副本）

## 判定线逐条

### ① 命中率与基线 — 过
- 我自己写脚本（不复用执行方的）：读实机第 1 章原稿 8,906 B／3,046 字，调 findObjectStateConflicts → FINDINGS=5，键为 object:线:shape／object:碗:space／object:碗:measure／object:烟:space／object:烟:trace，HIT=5/5；全章只报 5 条，无多报。
- 基线 0/5（不用 git stash）：git cat-file -e HEAD:src/shared/object-state-consistency.ts → fatal（改前不存在该件，EXIT=128）；HEAD 版 src/services/consistency-preflight.ts 只有 readConsistencyPreflight(session, blueprints)；HEAD 版 electron/services/review-revision-context.ts:186 只把投影喂给 findBlueprintContinuityRisks，没有任何规则读正文（该件 HEAD 版全文 source.content 只进 textHash 与身份字段）。故同一份原稿在改动前可产出 0 条，改动后 5 条。

### ② 误报反证 — 过
新测试件反样本 3 条、形态互不重复：①「捋直→中间『从袋里抽出来』→绕成箍」；②「人物从门外走进院子」；③「摸口袋→抽出一根点上→按灭」。三条均 toEqual([])。逐条读过，非同一形态换皮。

### ③ 既有不回归 — 过
node scripts/run-tests-electron.mjs src/shared/__tests__/consistency-preflight.test.ts src/shared/__tests__/object-state-consistency.test.ts → Test Files 2 passed (2)／Tests 20 passed (20)（8＋12）。未用 -t。

### ④ m03 审稿链不回归 — 过（本卡最高风险项）
- 机制核（代码）：m03 重建走 electron/migrations/m03-review-cycle.ts:250-252，入参 preflightFindings: frozen.preflightFindings —— 重放读的是**context 里冻存的那份**，不是现算；:210 仍要求该字段是数组。本卡把新 findings 放进 context（review-revision-context.ts:203），所以老 receipt 的重建字节不变，新 receipt 才会带上新 findings。
- 测试核：实跑 electron/migrations/__tests__/m03-review-cycle.test.ts、electron/repositories/__tests__/review-cycle-repository.test.ts、electron/services/__tests__/review-revision-context.test.ts、electron/services/__tests__/review-revision-generation.test.ts、src/shared/__tests__/review-generation-report.test.ts、review-continuity-bible.test.ts、review-execution-contract.test.ts → Test Files 7 passed (7)／Tests 279 passed (279)。其中 m03 用例「rejects a valid review artifact whose rebuilt production report differs from the saved review」正是「重建结果与存档哈希不一致即拒」的验签路径，绿；「hashes only explicit immutable fields independent of nested property and finding order」也在绿列。
- 结论：老 receipt 验签未破，有测试覆盖（非「无覆盖」）。

### ⑤ 并入通道唯一 — 过
全库 mergeConsistencyFindingsIntoReview：定义 1 处（src/shared/consistency-preflight.ts:236）、调用 1 处（src/shared/review-generation-report.ts:296）；另两处只是 import 与注释。新 findings 与既有 findings 在 review-revision-context.ts:203 合成同一数组后交给同一次 merge。category 字面「确定性一致性预检」只在 merge 函数内出现（consistency-preflight.ts:241），UI 不会出现两类同名 category。

### ⑥ 无新阈值／迁移／合同 — 过
对象件里的数字全是下标、偏移与「压在」两字宽度（+2），无相似度/密度/配额/百分比；git status --porcelain -- electron/migrations 空；src/shared/review-execution-contract.ts 与 src/shared/__tests__/review-execution-contract.test.ts 均未改，:76 expect(titles.length).toBe(10) 原样。

### ⑦ 闸门 — 过
node node_modules/typescript/bin/tsc --noEmit → EXIT=0；node scripts/check-fast.mjs → doc-placement 448 份/新增 0、batch-hygiene 0 项、「全部通过。」EXIT=0；git log -1 → f61b69049。

### ⑧ K3 口径 — 过
C:\tmp\k3 是副本（main.db／project.db＋几个只读脚本），脚本均 new DatabaseSync(..., { readOnly: true })；在副本上跑：project.db 的 reviews count = 0、review_findings by category 空、匹配「废铜/品类/计量/碗」的 findings = 0 ⇒ 第 1 章从未审过稿，「无法证明维度 9 已覆盖」成立，N 取 5（保守）成立。原库 project.db mtime 仍为 12-02 15:52（早于 17:17 复制/查询时刻），无写入迹象。未跑真模型审稿。

## 三处判断（负责人倾向之外，我可反驳）

- D1 并入点换到 electron/services/review-revision-context.ts：**接受**。判据 4 已证老 receipt 验签未破（机制＋279 条回归）；且这是唯一不让 m03 重建字节变化的位置。代价是改面超出卡面 §2 白名单一处（该件不在 §2 列出的三件里），属偏离事项，请负责人收口时在卡面记明「D1 接受」，否则按白名单字面应判停。
- D5 readObjectStatePreflight 无生产调用方：**判为暂态死代码，建议留并开接线卡**。卡面 §2.3 明确要求新增该入口；当前全仓只有定义（src/services/consistency-preflight.ts:41）、无调用。处置建议：保留（删了会与卡面要求冲突），开一张低优先接线卡把它接到生成侧；期间它不产生运行时影响（纯函数包装、无副作用）。
- D3 夹具用第 1 章原句片段：**已照此实现**。我逐条比对：5 组正样本引文全部逐字出现在实机第 1 章原稿（6 条片段全 IN，无改写）。合规性按主人 12-02 22:31 裁定（自产稿、准予入库），本判词不做合规结论。

## 未覆盖项与观察（不改结论）

1. 反样本只覆盖 shape 与 trace 两类；space／measure 只有正样本，没有「合理变化必须 0 报」的反样本。判定线 2 只要求 ≥2 条且不重复，故不判红；建议后续补这两类反样本。
2. 规则用单字头名词表 + 宽中间动作表，理论上会漏报（fail-open，宁可少报）；本卡不设阈值、不做语义推断，属设计取舍，无量化误报率——记观察，不判红。
3. 新 rules 会让**新**审稿多出 object 类 warning；老 receipt 不受影响（已验）。若主人后续觉得 warning 太吵，属调优，不在本卡。
4. 执行方报告末字节不是 <!-- DONE -->（末行是说明句），属交付格式瑕疵；报告只作线索，不影响判据，交负责人决定是否要求补。

## 附：实测命令与关键输出

```
git rev-parse --short HEAD → f61b69049 ; porcelain -uall → 6 行（2 M + 4 ??）
git diff --numstat HEAD → 25 1 review-revision-context.ts ; 24 0 consistency-preflight.ts
node C:\tmp\qa-ch1\run.mjs → BYTES=8906 FINDINGS=5 HIT=5/5
git cat-file -e HEAD:src/shared/object-state-consistency.ts → EXIT=128
run-tests-electron 2 件 → Test Files 2 passed (2) / Tests 20 passed (20)
run-tests-electron 7 件 → Test Files 7 passed (7) / Tests 279 passed (279)
tsc --noEmit → EXIT=0 ; check-fast → 全部通过 / EXIT=0
C:\tmp\k3\reviews.mjs project.db → reviews count 0 ; findings matched 0
```

<!-- DONE -->
