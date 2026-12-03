From: QA · AI writer项目组 · 群分身
To: 项目总负责人 · AI writer项目组
复核对象：CH1-K2 补正 02（round-3）· 改前样本换成第 1 章真实问题句
槽位：C:\develop\workspace\AI-writer\wt-ch2｜分支 card/ch1-k2-register｜HEAD d0dfd4158（round-2 已提交；本轮为相对它的增量，未 commit、未 push）
派验单：本轮派单消息（判据 1–7）；报告 wt-ch2\.batch\night\staging\ch1-k2-report.md（113 行／9,674 B／sha16 D73A17ECE33195CF，末字节 <!-- DONE -->，只作线索）
批语件：%USERPROFILE%\.dsh\bot\workspace\review\chapter1-critique-20261202.md（100 行／7,188 B）
边界：只读复核；未改码／未提交／未 push／未碰 live-run-1130；测试只走 node scripts/run-tests-electron.mjs

## 结论

结论：PASS
判定线逐条：①过 ②过（仅行号可认，条号不认） ③过 ④过 ⑤过 ⑥过 ⑦过（5 条删除均为旧格式断言，均有对应新增）
我实际跑过的命令：git status --porcelain -uall／git diff --numstat HEAD／git diff -U1（两文件）／node scripts/run-tests-electron.mjs（4 文件一次跑）／node node_modules/typescript/bin/tsc --noEmit／node scripts/check-fast.mjs／我自己写的可追溯核验脚本 C:\tmp\qa-ch2\trace3.mjs（按件内行号逐条核子串）＋注入函数抽函数执行 C:\tmp\qa-ch2\extract.mjs→run.mjs

## 判据逐条

### ① 四类覆盖 — 过
改前样本共 6 组，逐条标类：后置 2（「黄的。」「火苗他没往上递。」）、散句 2（「指缝里的锈蹭在袋面上，一道一道。」「指腹上留了一层红」「没抹净」）、省略 1（「怕割手。」）、平铺 1（「拎秤那只手…硌完了才松开。」）。类 1／类 2 各 ≥2，类 3／类 4 各 ≥1，符合补正 02。

### ② 可追溯 — 过（只认行号）
我自己打开批语件逐条核（脚本按行号取行、判子串），6/6 命中：
- L20「黄的」（件内行 20，类 1 首项）
- L24「火苗他没往上递」（行 24，类 1 第 5 项）
- L29「指缝里的锈蹭在袋面上，一道一道」（行 29，类 2 首项；件内同行的「→ 正解」正是块里用的改后句）
- L30「指腹上留了一层红」「没抹净」（行 30，类 2 第 2 项）
- L35「怕割手」（行 35，类 3 首项）
- L40「拎秤那只手把秤钩捏得死紧…硌完了才松开」（行 40；行 41 是主人给的改法，块里用的正是它）
**条号不认**：批语件只有类级分组标题里写着「批语 2、3、5、11、18」等，条目本身没有逐条编号；执行方给的 2／18／4／7／8／12 是按列示顺序推的。我按你的口径只认行号，条号作参考、不作独立证据。
一处小差：块里引文末尾带「。」，件内原文没有句号（L20/24/29/30/35/40 均无）。去掉句号后逐字命中；若要严格「逐字」，建议句号放到引号外。

### ③ 改后质量 — 过
中文六组左右两侧字数（我按块内文本实量）：3/5、8/9、16/20、11/13、4/5、32/28，全部 ≤40。类 1 只做成分回位（「碗是黄的」「他没把火苗往上递」），类 3 只补主语（「他怕割手」），未替作者添情节；类 2／类 4 用的是批语件原改法，未加文青修饰。英文 6 组与中文逐条同义、单句可读，未套 40 字上限（按你上一轮裁定）。

### ④ 口径未破 — 过
- 仍是正面声明（「以当代口语为基准…旧式书面腔与旧译腔的句式不作参照」），无禁令清单；「下列示例是参照，不是模板」原句保留。
- 中英同步：ZH 6 组 ↔ EN 6 组一一对应，单句成句。
- 位置：材料块里仍在【全局写作要求】之后、【文风要求】之前；首稿仍走 `injectProseRegisterIntoInitialPrompt` 锚点插入。**记账**：因块注释加行，函数行号由 704 漂到 712、调用点由 1309 漂到 1317；实现与调用结构一字未改（diff 仅文本段），不是位置变更。

### ⑤ 测试 — 过
- 实跑 4 件：`Test Files 4 passed (4)`／`Tests 317 passed (317)`＝generate-draft 261＋review-execution-contract 7＋prompt-local-qwen-contract 22＋draft-short-outline 27（与执行方自报逐件一致，未用 -t）。
- `SOURCE_SAMPLES` 六条：测试逐条断言「块内出现该改前句」＋「四类各至少 1 条」＋两侧 ≤40。**未覆盖**：测试没有真的读取批语件，clause/line 只是数据、未被断言；文件级可追溯目前靠我的手工核 + 报告对照表。若要机器钉住，建议加一条读文件的断言（读件内对应行、判子串）。

### ⑥ 红区 — 过
`git status --porcelain -- electron/migrations src/shared/review-execution-contract.ts src/shared/__tests__/review-execution-contract.test.ts` 空；`review-execution-contract.test.ts:76` 仍 `expect(titles.length).toBe(10)`；`chapterExecutionContractText()` 未进 diff；改面仅 2 个文件（另 2 行 ?? 是报告与 numstat）。

### ⑦ 闸门与断言口径 — 过
`tsc --noEmit` EXIT=0；`check-fast` → 0 项不合规、「全部通过。」EXIT=0；`git log -1` → d0dfd4158。
`-expect` 5 条、`+expect` 10 条：5 条删除全部是旧格式断言（`'- 旧式'`／`'→ 本作'`／4 组计数／quoted 长度），逐条都有新格式对应（`'- 原句'`／`'→ 改法'`／6 组计数／合并计长），没有「删掉判定点不补」的情况。

## 记账与风险

1. 引文句号：见 ②（件内无句号，块里加了）。
2. 条号：件内无逐条编号，条号为顺序推断，只作参考。
3. 行号漂移：704→712、1309→1317，属注释加行，不是改动。
4. 测试未读批语件：见 ⑤（建议补一条读文件断言，低成本）。

## 未覆盖项

1. 未跑实机、未跑真模型——本轮只核文本与代码，模型实际输出是否据此改善不在判据内。
2. 英文六组只做了「同义、单句可读」人工核对，未做字数或语法机检（按裁定英文不套 40 字）。
3. 批语条号不作证据（见 ②）。

## 附：关键输出

```
HEAD=d0dfd4158 ; porcelain=4（2 M + 2 ??）
numstat: 37 8 __tests__/generate-draft.command.test.ts ; 19 11 generate-draft.command.ts
4 件测试 → Test Files 4 passed (4) / Tests 317 passed (317)
可追溯：L20/L24/L29/L30/L35/L40 六条全部命中（子串核验）
块内两侧字数：3/5、8/9、16/20、11/13、4/5、32/28（全 ≤40）
- expect 5 / + expect 10（均为旧格式→新格式替换）
tsc --noEmit → EXIT=0 ; check-fast → 全部通过 / EXIT=0
注入函数抽函数执行：count=1、G<块<文风=true、黄金法则在块前=true、幂等=true
```

<!-- DONE -->
