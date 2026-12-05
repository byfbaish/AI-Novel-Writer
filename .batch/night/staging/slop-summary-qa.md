From: QA · AI writer项目组 · 群分身
To: 项目总负责人 · AI writer项目组
复核对象：卡 SLOP-SUMMARY（每章一行摘要，0 命中也要写）
槽位：C:\develop\workspace\AI-writer\wt-slop｜分支 card/slop-summary-line｜HEAD b9711682f（未 commit、未 push，改动在工作树）
派验单：本轮派单消息（判据 1–7）；报告 wt-slop\.batch\night\staging\slop-summary-report.md（219 行／13,739 B／sha16 1D12F3DED4E33655，末字节 <!-- DONE -->，只作线索）
边界：只读复核；未改码／未提交／未 push／未碰 live-run-*；测试只走 node scripts/run-tests-electron.mjs

## 结论

结论：PASS
判定线逐条：①过 ②过 ③过 ④过 ⑤过 ⑥过 ⑦过（月份分片风险见 §七，不阻断）
我实际跑过的命令：git status --porcelain -uall／git diff --numstat HEAD／git diff -U3（四个改动件）／node scripts/run-tests-electron.mjs（两件一次跑＋分别跑）／node node_modules/typescript/bin/tsc --noEmit／node scripts/check-fast.mjs／我自己造摘要并读盘：C:\tmp\qa-slop\run.mjs（把该服务对全局数据根的依赖替换为测试替身后直接 import，temp 目录写、读回）

## 判据逐条

### ① 同目录、文件名、追加写 — 过
`electron/services/ai-slop-scan-log.ts`：
- `:148` `const directory = deps.directory ?? resolveAiSlopLogDirectory()` —— 与逐条日志同一个解析；
- `:151` `appendFileSync(file, text, 'utf8')`（默认追加，可注入替身）；
- `:153` 文件名 `summary-${summaryMonthStamp(request.ts, now)}.jsonl`，月份按 `ts` 的 UTC 年月；`ts` 解析失败退回 `now`。
测试 S1 也断言默认目录 `dirname(file) === resolveAiSlopLogDirectory()`（同落点）。

### ② 0 命中也落盘（核心）— 过（我自己造并读盘）
不复用执行方测试：自起脚本直接 import `recordAiSlopSummary`，用 temp 目录写、读回：

```
receipts [{"success":true,"written":1},{"success":true,"written":1}]
files summary-202612.jsonl
lines=2
LINE1={"ts":"2026-12-05T10:00:00.000Z","chapter":1,"draftId":42,"draftVersion":2,"runId":"qa-run","batchId":null,"wordCount":2508,"hitsTotal":0,"hitsHigh":0,"hitsMid":0,"suppressedMidFamilies":[],"modelId":"unknown","platform":null}
parsed_hitsTotal=0
writefail_receipt {"success":false,"written":0}
```

文件路径：`%TEMP%\qa-slop-<随机>\summary-202612.jsonl`（我这一跑的 temp 目录）；该行 `hitsTotal` 为 0，正是「跑过且 0 命中」的痕迹；同月连写两次为两行（追加），写盘异常返回 `success:false` 且不抛。
另跑执行方服务层测试：`ai-slop-scan-log.test.ts` → `Tests 11 passed (11)`，含 S1／追加／失败吞掉。

### ③ 0 命中仍发 IPC — 过
`generate-draft.command.test.ts` 实跑 `Tests 273 passed (273)`：
- T15（`:4238`）：0 命中时 `record-slop-scan` 未被调用，`record-slop-summary` 恰 1 次，请求体 `hitsTotal:0/hitsHigh:0/hitsMid:0/suppressedMidFamilies:[]/ts` 齐全；
- T16（`:4265`）：`db:draft-create` 失败（`draftPersisted=false`）时摘要 IPC 不发——该情形已覆盖。

### ④ 未落库不写／写盘失败被吞 — 过
- 触发点在 `generate-draft.command.ts:1953 draftPersisted = true` 之后（摘要块 `:1989 if (slopScan)`，`:1992` 发 IPC）；落库失败在 `:1949-1951` 已 throw，走不到摘要。
- 写盘失败：service 吞异常返回 `success:false`，命令侧 catch 只 `callbacks.log(...)`；不改返回值、不重试。T16 与我的 `writefail_receipt` 双证。
- 续跑已有草稿（`alreadySaved`，`slopScan` 未定义）不发摘要，注释写明「上一轮已写过」；语义与卡一致（风险见 §八-1）。

### ⑤ hitsTotal 口径 — 过
`:2000 hitsTotal: slopScan.length`（原始命中全量，含被压制的 mid）；`:2001-2002` 的 `hitsHigh/hitsMid` 用 `slopScan.filter(risk===...)` 原始计数；`:2003 suppressedMidFamilies: summarySelection.suppressedMidGroups`，该字段由 `src/shared/ai-slop-scan.ts:380` 的 `selectAiSlopLogEntries` 返回（文档 `:363` 写明「未达标整族压掉，族名进 suppressedMidGroups」）。实现与报告口径一致，压制不会把数字吞掉。

### ⑥ 闸门 — 过
`tsc --noEmit` EXIT=0；`check-fast` → doc-placement 448 份/新增 0、batch-hygiene 0 项、「全部通过。」EXIT=0；两文件整文件汇总：`Test Files 2 passed (2)`／`Tests 284 passed (284)`（273＋11），未用 -t；`git log -1` → b9711682f。

### ⑦ 月份分片 — 判断：不构成问题，建议只补一句口径说明
分片键用 `ts` 的 UTC 年月；本地 01-01 凌晨（=UTC 12-31）的章会落进上月文件。影响面：这是分片键不是数据字段，每行自带 `ts`，检索与聚合都不丢行；只有当周报按「本地月」统计时，月初几小时会算到上月。建议：在日志目录说明或周报脚本注明「按 UTC 月分片」；若要按本地月聚合，就在写盘处改用本地年月（一处、低风险）。本卡不必改。

## 记账与风险

1. 未覆盖（低）：落库成功 → 摘要写盘前进程中断时，该章永久没有摘要；续跑走 `alreadySaved` 分支不会补写。属观测日志缺行，不影响生成与正文；若要补，可在续跑分支按 draftId 查一次是否已有摘要再补写（成本中，非本卡范围）。
2. 未覆盖（低）：没有「有命中且有被压制 mid 族」时 `hitsTotal > 已写逐条条数` 的对照测试；实现口径已核一致（§五），但无回归钉。
3. 白名单：卡面列 4 文件，实际多 2 个 shared 文件；我核过 `src/shared/ai-slop-scan.ts` 只加接口（35/0）、`generation-owner-contract.ts` 只加类型导入与通道类型声明（8/1，删的 1 行是旧 import 改写），无运行逻辑。负责人已认账为白名单漏列，与派验口径一致。
4. 数字：派单写「改动面 8 项（numstat）」，实际 numstat 是 7 个文件；第 8 项是未跟踪的报告本身（porcelain 共 8 行）。不影响判据，记一笔。

## 未覆盖项

1. 未跑实机、未跑真模型；本轮只核代码、测试与落盘行为。
2. 落库成功但摘要前中断的补写路径无实现、无测试（见风险 1）。
3. 月份分片按 UTC，未与周报脚本口径对齐核验（周报脚本本卡不写）。

## 附：关键输出

```
HEAD=b9711682f ; porcelain=8（7 M + 1 ?? 报告）
numstat: 3/1 generation-controller.ts ; 39/0 ai-slop-scan-log.ts ; 75/3 其测试 ; 32/0 generate-draft.command.ts ; 48/0 其测试 ; 35/0 src/shared/ai-slop-scan.ts ; 8/1 generation-owner-contract.ts
ai-slop-scan-log.test.ts → Tests 11 passed (11)
generate-draft.command.test.ts → Tests 273 passed (273)
两件合跑 → Test Files 2 passed (2) / Tests 284 passed (284)
我自造 0 命中摘要 → summary-202612.jsonl 一行，LINE1 含 "hitsTotal":0
tsc --noEmit → EXIT=0 ; check-fast → 全部通过 / EXIT=0
```

<!-- DONE -->
