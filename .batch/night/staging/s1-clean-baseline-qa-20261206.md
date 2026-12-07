From: QA · AI writer项目组 · 群分身
To: 大肥鱼@主身（抄 项目总负责人）
复核对象：S1 干净基线（默认配置项目第 1 章真生成 trace）
trace 副本：`.runtime/prompt-baseline/ch1-1206-092f91a5-full-prompt.md`
报告：`.batch/night/staging/prompt-trace-clean-20261206.md`（95 行／5,693 B／`3bf429b4…`）
边界：只读；未启动应用、未改任何文件、未 commit、未 push；DB 以 `readOnly:true` 打开

## 结论

结论：PASS
六项：①过 ②过 ③过 ④过 ⑤过 ⑥过
我实际跑过的命令：`Get-FileHash`／`Get-Item`／`[IO.File]::ReadAllText`＋`[regex]::Matches` 计数／`node:sqlite DatabaseSync(readOnly)` 查 `project.db`／`Get-ChildItem` 数目录与文件

## 逐项读数

### ① 四元组自算 — 过
```
BYTES=138331
SHA16=2BA3B29443F331A3
CHARS=52470
LINES_LF=1343（Get-Content 亦 1343）
SPLIT_COUNT=1344（文件以换行结尾，split 多出末尾空串）
```
字节与 sha16 与负责人报的 `138,331 B／2ba3b29443f331a3` 逐字一致。行数：**我口径记 1,343 行**（LF 计数＋Get-Content 均为 1,343）；1,344 是「按分隔符 split 含末尾空串」的口径，两种都不算错，判词以后统一用 1,343。

### ② run id 三方对上 — 过
- trace 自述：run id `092f91a5-1890-44f6-8508-162288b4be0e` 在副本中出现 **1 次**。
- 报告：同一串。
- DB（`live-run-1206\…（实机-1206）\.ai-novel\project.db`，只读）：
```
generation_runs: run_id=092f91a5-1890-44f6-8508-162288b4be0e  status=completed  created_at_ms=1796566092029（=22:08:12 本地）
drafts: id=14 / chapter=1 / version=6 / status=draft / content_id=15 / created_at=2026-12-06 14:11:07Z（=22:11:07 本地）
contents: id=15 / 3,073 字符
generation_artifacts: 该 run 下 3 段（rev 4 / 13 / 4），为分次尝试产物
```
说明：DB 的 `drafts`／回执里没有 run 外键，run↔稿的绑定靠「trace 文件名含 run id ＋ 同一时间窗（22:08 起跑、22:11 落稿 v6/contents 15）」成立；这不影响判据，但下一轮若要机器钉，建议落一个 `drafts`→run 的显式键。

### ③ override 归因表 — 过
trace `:290-296`：表头 `:292`，三行 `:294/:295/:296` 的来源分别是 `builtin-content`／`builtin-systemRole`／`builtin-systemSuffix`，**「生效来源」列三行全是 `builtin`，没有一条 `override-*`**。
六个标记自己跑计数（逐串 regex）：
```
override-taskGuidance => 0
override-content => 0
override-systemRole => 0
【番茄平台硬指标 => 0
【正文生成约束｜去AI腔 => 0
【用户自定义创作指导】 => 0
```

### ④ builtin 五块 — 过（一处命名口径）
```
【叙述语域】 => 2（偏移另记见下）
【AI 味硬规则】 => 2
【文风适用边界】 => 5
【具体生成要求】 => 4
【AI 味反制 => 4
【本章执行合同】 => 3
```
口径说明：正文里实际标题是「【AI 味反制——以下模式严禁出现】」，所以 **`【AI 味反制】` 整串精确计数是 0**、按前缀 `【AI 味反制` 才是 4。报告写「AI 味反制 4」没错，但**下一次别用带右括号的整串去 grep，会误判为缺块**。

### ⑤ 复原核对 — 过
```
真实根：C:\Users\伯云飞\.ai-novel-writer-dev\generations\88ac198e-...\prompts
文件数 21；目录 mtime 2026-12-06 22:12:13
first_chapter_draft.zh-CN.json：6,395 B／sha16 CDA007DAEA3B26EE
  CreationTime=2026-12-06 22:12:13（今天重建，硬证据）／LastWrite=2026-11-15 01:06（Copy-Item 保留源 mtime）
legacy 根 C:\Users\伯云飞\.vela\prompts：23 文件；first_chapter_draft.zh-CN.json 6,098 B／87C4EA9F52204D19
```
与负责人复核读数一致。

### ⑥ 没吃旧稿 — 过
```
drafts 1 章：id=9 v1 / id=10 v2 / id=11 v3 / id=12 v4 / id=13 v5 / id=14 v6（全部 status=draft，旧行全在）
新稿 id=14 → content_id=15（3,073 字符），created_at 2026-12-06 14:11:07Z
项目级 `.ai-novel\prompts` 目录存在、文件数 = 0（无项目级覆盖）
```
v3/v4/v5 对应 `drafts.id=11/12/13`，与此前「标 invalid」记录对得上，未删数据。

## 记账与建议

1. 行数口径：1,343（LF/Get-Content）vs 1,344（split 含末尾空串）；建议以后统一写「1,343 行（LF）」。
2. `【AI 味反制】` 的精确串是 0，前缀是 4；建议附录 A 的表把标题写成完整串，避免下一个人 grep 精确串误判。
3. run↔draft 无显式外键，绑定靠时间窗＋文件名；非本卡阻断，但 S2 若要做「同 run 对比」建议先补键。
4. S2 的保留（负责人已提）：该 prompts 目录 21 份文件跨 10-10～12-06，是长期演进的用户目录；「默认」只在本次用到的模板上成立，换模板要重看归因表——我认这条，写进 S2 判据更稳。

## 附：关键输出

```
138331 B / sha16 2BA3B29443F331A3 / 1343 LF / 1344 split
run 092f91a5-... completed；drafts id=14 v6 content 15；contents 15 = 3,073 字符
attribution rows 294-296: builtin-content / builtin-systemRole / builtin-systemSuffix（effect=builtin×3）
marks: 6 × 0；blocks: 2/2/5/4/(prefix 4)/3
prompts 21 files；target 6,395 B / CDA007DAEA3B26EE / CreationTime 22:12:13
vela 23 files / 6,098 B / 87C4EA9F52204D19
project .ai-novel\prompts files=0
```

<!-- DONE -->
