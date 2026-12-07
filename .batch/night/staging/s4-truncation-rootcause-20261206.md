From: developer · AI writer项目组
To: 项目总负责人、大肥鱼@主身
日期：2026-12-06 23:1x
对象：commit `b18ddff5d`（分支 `card/s4-wording-3`，未 push）

# S4 豁免句「被吃」的根因实测（三样齐 ＋ 影响面）

## §0 结论先行

1. **不是截断、不是数据损失**：那句话**完整存在**于组装结果里，只是被 15 条 AI 味规则块**从中间劈开**。
2. 根因在**生产代码**：`injectAiSlopRulesIntoInitialPrompt` 用 `prompt.indexOf('【文风适用边界】')` 找插入点，语域块先插入后，句子里那个**引用**成了第一次命中 ⇒ 规则块插进句中。
3. **用户原文里的 `【旁白】` 不会被吞**：injector 只匹配 3 个固定块名（`【文风要求（如有）】`／`【文风要求】`／`【文风适用边界】`），`【旁白】` 不在表里。级别应按**中**（prompt 语义断裂），不是 P0。
4. 与负责人已开的 `CARD-1206-BRACKET-TRUNC` **同因**，本件是其 §1／§2 的实测证据。

## §1 三样（要求项）

### ① 函数名 ＋ 文件:行

- `injectAiSlopRulesIntoInitialPrompt` — `src/services/workflows/commands/generate-draft.command.ts:745-758`
  - 锚点表：`:749-751`；命中计算：`:752-755`（`styleHeadings.map(h => prompt.indexOf(h)).filter(i => i>=0).sort(...)[0]`）；插入：`:757`
- 同病同构：`injectProseRegisterIntoInitialPrompt` — 同文件 `:716-729`（`:723-726` 同一写法）
- 调用顺序（成因链）：`:738-741` 注释 ＋ 实际调用点 `injectAiSlopRulesIntoInitialPrompt(.., injectProseRegisterIntoInitialPrompt(..))`

### ② 它凭什么在那个位置断开

不是按「【」切分，也不是长度／trim。是**锚点被正文里的块名引用骗了**：

1. 语域块（`PROSE_REGISTER_BLOCK_ZH`，同文件 `:683-694`）先被插入模板；
2. 它末句含 `…本条是硬规则，不受【文风适用边界】「无需逐条强行兑现」的豁免。`（`:692`）；
3. 接着 AI 味块再找锚点时，`prompt.indexOf('【文风适用边界】')` **第一次命中就是这句里的引用**（真块头本来在后、且首稿模板里根本没有 `【文风适用边界】`，只有 `【文风要求（如有）】`）；
4. `:757` 的 `slice` 拼接把 1191 字符的 AI 味块**插在「不受」与「【文风适用边界】」之间**。

所以负责人先前扫「生产代码 `indexOf('【'` 0 命中」扫不到：这里写的是 `prompt.indexOf(styleHeading)`，块名是整串常量，不是单字 `'【'`。

### ③ 同一位置前 300 字 · 组装前后对照

实测（`userTextOf(runtime,0)`，T7 首稿分支，本机 `node scripts/run-tests-electron.mjs … -t "T7 · 首稿与续写请求里规则块"`）：

```
slopStart=1133  refStart=2324  blockLen=1191   （块长 = 1191 字符）
```

**组装后（现状）**
```
…或结果；状态用「着」或「了」写，不用光杆动词顶替；形容词后面带上它修饰的名词。可推知的信息可以省，句子的语法成分不能缺。本条是硬规则，不受【AI 味硬规则】
以下十五条是写正文时的硬规则。每条先看规则句，再看替换方向；带反例的族，反例是本作里已经出现过的写法，出现即视为该条失败。…
```

**去掉这 1191 字符块后（应得）**
```
…或结果；状态用「着」或「了」写，不用光杆动词顶替；形容词后面带上它修饰的名词。可推知的信息可以省，句子的语法成分不能缺。本条是硬规则，不受【文风适用边界】「无需逐条强行兑现」的豁免。\n\n【文风要求（如有）】
AI_SLOP_STYLE_SENTINEL_冷色短句…
```

**尾部实测**（证明后半句没丢，被劈到规则块之后）：
```
…反例：「很轻，很淡，但确实存在」。\n【文风适用边界】「无需逐条强行兑现」的豁免。\n\n【文风要求（如有）】…
```
计数：`【文风适用边界】` 全文 2 次（1 次句内引用 ＋ 1 次被劈出的后半句），`【文风要求（如有）】` 在 2348。

## §2 影响面（负责人 §2 三问，逐条作答）

| 问 | 答 | 依据 |
|---|---|---|
| 作者素材含 `【旁白】` 等是否被吞 | **不会**。injector 只按 3 个固定块名找锚点，`【旁白】` 不在表里，且无任何删除路径 | `:722`／`:751` 白名单；注入只有 `slice` 拼接（`:728`／`:757`），无 `replace` |
| 正文引用别的块名是否同样中招 | **会**（同类）。本书正文／作者指导里若出现 `【文风要求】`／`【文风适用边界】` 字样且排在真块头之前，注入点会被带进那段文字中间 | 同上，`indexOf` 取第一次命中 |
| 已落库正文含 `【】` 读回再送是否被截断 | **不会被截断**；只有恰好命中上述 3 个块名时，注入点可能被带偏。属**顺序／成句损坏**，非数据损失 | 无删除路径 |

⇒ 级别建议 **中**（prompt 质量缺陷，S4 这一条实际只生效前半句），不建议 P0。卡面 §0「级别：高（部分是数据损失）」与 §3.1 自相矛盾，按本条统一为「中」。

## §3 实施包（改哪里、不改哪里）

**改动点（1 文件 2 处）**：`src/services/workflows/commands/generate-draft.command.ts`

1. 新增模块级 helper（建议紧挨 `injectProseRegisterIntoInitialPrompt` 之前，约 `:707`）：

```ts
/** 块头只在行首（可带前导空白）时才算锚点；正文里的同名引用不算。 */
function headingOffsetInPrompt(prompt: string, heading: string): number {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|\\n)[ \\t]*${escaped}`, 'u').exec(prompt)
  if (!match) return -1
  // 匹配串可以以行尾换行开头；插入点要落在块名首字符上，不能落在换行前。
  return match[0].startsWith('\n') ? match.index + 1 : match.index
}
```
禁止用 `indexOf`/`lastIndexOf` 兜底——本次根因就是「第一次出现」。也不要在 helper 里退化成 `lastIndexOf`：那是测试侧口径，注入侧退回「最后一次出现」同样可能在正文引用上落错。

2. `:723-726` 与 `:752-755` 的 `.map(styleHeading => prompt.indexOf(styleHeading))` → `.map(styleHeading => headingOffsetInPrompt(prompt, styleHeading))`，其余（`filter>=0`、升序、退化分支）一律不动。

**不要动的部分**：
- 两句措辞（`:692` 与 `:749-751` 的白名单）——主人已批，一个字不改；
- 插入顺序（语域先、AI 味后）与退化分支（`:727`／`:756`）；
- 续写／压缩路径（`:809` 直接常量拼接，本就无此问题）；
- 测试侧 `headingIndexRaw` 的 `lastIndexOf` 兜底（它是测试口径，方向正确）。

**边界条件**：
- 模板被作者改写、三个块头一个都不在行首（例如写在 `### 文风要求` 后同一行）⇒ helper 返回 -1 ⇒ 走既有「接在段末」退化，块仍在，只降序不丢块；
- 首稿模板里 `【文风要求（如有）】` 是行首（`builtin-prompt-templates.ts` 内 `:1242`／`:1333` 一带）⇒ 正常命中；
- EN 侧同一 helper（`[Writing style]` 等含 `[` `]`，靠 `escapeRegExp` 处理）。

**验证命令**（实施方跑，逐条判据）：
```powershell
# 1. 句完整：组装结果里这句只出现一次且连续
#    在 T7 首稿分支断言 userTextOf(runtime,0) 含
#    本条是硬规则，不受【文风适用边界】「无需逐条强行兑现」的豁免。
# 2. 块不劈：AI 味块起点 > 句末位置
node scripts/run-tests-electron.mjs src/services/workflows/commands/__tests__/generate-draft.command.test.ts
#    只认整文件汇总行 Tests N passed (N)
node scripts/check-fast.mjs
# 3. 真机（S5）：trace 里 grep 计数
#    Select-String -Path <trace> -Pattern '不受【文风适用边界】「无需逐条强行兑现」的豁免' -AllMatches
#    ⇒ 期望 2（语域块出现两处：首稿请求 + 续写材料块）
```

## §4 取证过程与现场状态

- 诊断方法：临时在 T7 首稿分支插入 `console.log`（打印 5 个 index ＋ 前后 300 字），跑单测取值；**取证后已 `git restore`**，工作树该文件 0 改动（`Select-String DBG2` 计数 = 0）。
- 当时未跑全量单测（诊断不等于验收），正式判据按 §3 由实施方跑整文件。
- 未 push、未 commit、未改生产代码；本轮我只做定位与实施包。
- 工作树其它未跟踪件、`AGENTS.md` 的 M、`prompt-gap-audit-20261206-pm.md` 的 D 均非本线，未触碰。

## §5 一句话给 S5

S5 不开的判据不变：**真机 trace 里这句必须完整连续出现**。修好后 S4 这条才算真落码；当前 `b18ddff5d` 只落了前半句。

---

## §6 实施结果（2026-12-06 23:16）

- 分支 `card/s4-wording-3`，追加 commit **`4aa1d08d7`**（父 `b18ddff5d`），2 files／+63 −3，**未 push**。
- `generate-draft.command.ts`：新增 `headingOffsetInPrompt`（`:718` 起，行首锚定，`\r?\n`＋前导空白，返回 −1 时走既有「接段末」退化，无 `indexOf`／`lastIndexOf` 兜底）；两处注入器 `:743`、`:772` 改用它。
- 测试：T7 首稿分支加「豁免句完整成句 ＋ 语域<句<AI 味」三条断言；新增 `CARD-1206 · 正文引用块名不夺锚点`（作者原文含 `【文风适用边界】` 时原文整段连续、两块的语序仍 语域→AI 味→文风）。
- 闸门：`generate-draft.command.test.ts` **277 passed (277)**；`ai-slop-scan.test.ts` **23 passed (23)**；`check:fast` 全通（typecheck ✓／doc links 1487 broken 0／doc-placement 新增 0／batch-hygiene ✓）。
- 真机 trace 的 `grep -c '不受【文风适用边界】「无需逐条强行兑现」的豁免' = 2` 仍待 S5 生成后取；这是 S5 入口判据，未取到前 S5 不开。
## §7 补正（负责人第 4 条：`includes` 同口径）

- 追加 commit **`a3290fc7c`**（父 `4aa1d08d7`），2 files／+36 −2，**未 push**。
- 两处「模板已带块头就跳过」的判定从 `prompt.includes(heading)` 改为 `headingOffsetInPrompt(prompt, heading) >= 0`（`:738`、`:768`）——正文提到块名不再导致整块不注入。
- 全文件四处同口径写法已清零：`includes(heading)` 0 处、`indexOf(styleHeading)` 0 处；`headingOffsetInPrompt` 出现在 `:718 / :738 / :744 / :768 / :774`。
- 新断言「正文提到块名时两块仍被注入」新旧对照（同一测试文件、只换生产代码）：
  - 旧代码：`expected [ '【叙述语域】' ] to have a length of 2 but got 1`（块整块没进）；
  - 新代码：`【叙述语域】` 2 次、`【AI 味硬规则】` 2 次（作者原文 1 ＋ 块头 1）。
- 闸门复跑：`generate-draft.command.test.ts` **278 passed (278)**、`check:fast` 全通。
