From: QA · AI writer项目组 · 群分身
To: 项目总负责人 · AI writer项目组
复核对象：卡 CH1-K2（语域声明＋成对示例）· 补正 01 后的 round-2 交付
槽位：C:\develop\workspace\AI-writer\wt-ch2｜分支 card/ch1-k2-register｜HEAD c2f555668（未 commit、未 push）
派验单：本轮派单消息（判据 1–7）；执行方报告 wt-ch2\.batch\night\staging\ch1-k2-report.md（144 行／12,140 B／sha16 F4F7CAA546F4365D，末字节 <!-- DONE -->，只作线索）
边界：只读复核；未改码／未提交／未 push／未碰 live-run-1130；测试只走 node scripts/run-tests-electron.mjs

## 结论

结论：PASS
判定线逐条：①过 ②过 ③过 ④过（英文组长度待裁，见 §5） ⑤过 ⑥过 ⑦过
我实际跑过的命令：git status --porcelain -uall／git diff --numstat HEAD／git diff -U2（两文件）／node scripts/run-tests-electron.mjs src/services/workflows/commands/__tests__/generate-draft.command.test.ts／node scripts/run-tests-electron.mjs src/shared/__tests__/review-execution-contract.test.ts／node node_modules/typescript/bin/tsc --noEmit／node scripts/check-fast.mjs／我自己从源码抽出注入函数转译后在合成 prompt 上执行（C:\tmp\qa-ch2\extract.mjs + run.mjs）

## 判据逐条

### ① 首稿真吃到 — 过
- 代码位：`generate-draft.command.ts:704` 定义 `injectProseRegisterIntoInitialPrompt()`；`:1309` 在 `composeInitialPrompt` 里把 `promptBuilder.build()` 的结果包进它；`draftAuthorMaterialBlock`（:720）里既有两处插入保持原样。
- 我不采信断言，自己把该函数（连同两个常量）从源码抽出、用 typescript.transpileModule 转成 JS，在含真实模板块头的合成 prompt 上执行：
  count=1；order G<块<文风:true；黄金第一章法则在块之前:true；幂等 twice===once、二次 count=1；插入片段为「【全局写作要求】…【黄金第一章法则】…【叙述语域】<四组示例>【文风要求（如有）】…」。
- 集成侧：实跑整文件 261 passed，其中「首稿请求也吃到同一块【叙述语域】…」用例检查的是 `runtime.complete.mock.calls[0]` 的真实 messages（user 侧 1 份、system 侧 0 份、索引序 G<块<文风、正文哨兵在块前后），非自证。
- 限制：完整 prompt 全文未从命令里导出（导出需改码注入，超出只读边界）；以「抽函数执行 + 真实调用参数断言」两证代替，见 §6 未覆盖项。

### ② 三路径覆盖 — 过
断言覆盖三条：首稿＋续写同轮（zh，`:3830`/`:3891`）、压缩轮（`:3920`）、英文首稿＋续写（`:3940` 附近）。实跑 261 passed；三路径各自断言 `【叙述语域】`／`[Narrative register]` 恰好 1 份且顺序正确。

### ③ 幂等 — 过
代码：`if (prompt.includes(heading)) return prompt`（:706）。我实测：对已注入过的 prompt 再调一次，返回同一字符串、二次 count 仍 1（非仅阅读代码）。

### ④ 文案未改／成对示例 — 过（英文组长度待裁）
- 中文 4 组，逐条量长度：13／17／21／18 字，全 ≤40；均为「旧式「…」→ 本作「…」」自造句；语气是正面口径（「以当代口语为基准…旧式腔不作参照」），无禁令清单。
- 与 round-1 对照：round-1 未单独提交，无逐字快照可比；可核的是 round-1 交件时引用的第一组与现常量逐字一致（「他心下暗道，此事恐有蹊跷。」→「他心里琢磨，这事有点不对。」），其余三组内容与卡面口径一致。
- **英文 4 组单句为 54／60／73／67 字符**——若「每组 ≤40 字」按字面同样约束英文，则超限；中文侧无此问题。请裁定口径（40 字是否只约束中文）。未自行判红。

### ⑤ 红区 — 过
`chapterExecutionContractText()`（:619 起 10 条）未出现在 diff 中；`git status --porcelain -- electron/migrations src/shared/review-execution-contract.ts src/shared/__tests__/review-execution-contract.test.ts` 空；`review-execution-contract.test.ts:76` 仍 `expect(titles.length).toBe(10)`；实跑该件 7 passed。改面仅 2 个文件（另 2 行 ?? 是报告与 numstat）。

### ⑥ 闸门 — 过
`tsc --noEmit` EXIT=0；`check-fast` → doc-placement 448 份/新增 0、batch-hygiene 0 项、「全部通过。」EXIT=0；整文件 261 passed（未用 -t）；`git log -1` → c2f555668。

### ⑦ 测试只增不改 — 过
`git diff -U0 -- '*__tests__*'`：`^-.*expect(` ＝ **0**，`^+.*expect(` ＝ **36**；无删改宽。

## 记账与风险

1. **数字更正**：负责人派单写「generate-draft.command.ts 累计 +64/−4」，实测与报告均为 **+60/−4**（测试件 +142/−0 一致）。以实测为准，建议在卡面/回执更正。
2. **不相邻风险（已裁接受，记账）**：首稿里语域块与【全局写作要求】之间隔着模板原有【黄金第一章法则】，索引序满足「全局要求之后、文风之前」，但不相邻。若模型按邻近性理解语序，可能把语域当第一章局部要求；建议后续实机抽样时留意首稿是否把它当全局约束。
3. **模板缺块头时的降级**：若作者自定义模板既无【文风要求（如有）】也无【文风适用边界】，注入函数退化为「接在模板段末尾」，此时语域块会落到文风之后，不满足「文风之前」的语序。本卡未覆盖该情形（测试只走内置模板），建议记为已知边界。

## 未覆盖项

1. 未导出完整首稿 prompt 全文（只读边界内无法注入打印），以抽函数执行＋真实调用参数断言两证代替。
2. 英文组「≤40 字」口径待裁（见 ④）。
3. 自定义模板缺块头的降级路径无测试（见风险 3）。
4. 未跑实机、未跑真模型（与卡面边界一致）。

## 附：关键输出

```
HEAD=c2f555668 ; porcelain=4（2 M + 2 ??）
numstat: 142 0 __tests__/generate-draft.command.test.ts ; 60 4 generate-draft.command.ts
generate-draft.command.test.ts → Test Files 1 passed (1) / Tests 261 passed (261)
review-execution-contract.test.ts → Test Files 1 passed (1) / Tests 7 passed (7)
del_expect=0 add_expect=36
tsc --noEmit → EXIT=0 ; check-fast → 全部通过 / EXIT=0
注入函数实测：count=1；G<块<文风=true；黄金法则在块前=true；幂等=true
```

<!-- DONE -->
