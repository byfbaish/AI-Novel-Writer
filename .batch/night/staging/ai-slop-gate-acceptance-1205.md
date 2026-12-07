执行方：QA（只出判据，不验收、不写码）

# AI 味三层闸门 v1 首期实施 · 机检验收判据

> 出稿：2026-12-05｜授权：只读仓库 + 只写本文件
> 判据来源：`.batch/night/staging/design-ai-slop-gate-20261205.md`（20,526B / 233 行 / md5 `8e683d5bec6673792dfaa7d719aba89b`）+ 主人 12-05 五条硬要求（派验单原文）
> 取数基线：分支 `exp/mainline-1119`，HEAD **`376a633e5`**。所有 `git diff` 以该提交为基准；**若实施后 HEAD 不是它的直系子提交，本表整体失效，须重出**。
> 本轮范围（五条）：①15 族规则块进材料块（M1：插在【叙述语域】之后）②74 条正则扫描挂在 GenerateDraft「全文就绪」块 ③修稿链落新版本补一次等价扫描 ④命中日志按字段与分档记 ⑤首期只记日志不阻断。
> 裁定：`.batch/night/staging/ruling-1205-ai-slop-gate.md`（R1–R10）已并入本表；与任务书冲突处以裁定为准。**阻断级 22 条、观察级 7 条。**
> **主人 2026-12-06 三条验收口径（本表已据此改判，见 A4 / E1 / §10）**：①A4 改为「K2 常量哈希不变 ＋ CH1-K2 六条全绿」；②写稿链 17 键、修稿链 19 键都判通过；③`他说：「走吧」然后起身，眼神一冷。` 切两句（引导语归前句）判符合 R9。

## 0. 跑之前先设两个变量（每条判据都用）

```powershell
cd C:\develop\workspace\AI-writer\develop
$marker = @(git grep -l "AI-SLOP" -- "*.test.ts" "*.test.tsx")
$marker.Count   # 期望 ≥3；=0 时下面所有 $marker 判据直接红
```

**机检约定（QA 加的取数钩子，不改语义、不改行为，实施方如有异议请一次说清）**：
1. 本轮新增测试的标题统一含固定串 **`AI-SLOP`**；否则 `-t` 过滤不到，判据无法机检。
2. 扫描入口函数的标识符含 **`slop`**（大小写不敏感）；否则 C1/D1 的定位会落空。
3. 两条约定只服务取数，不约束实现形状；不满足就算「无法开判」，不算退回。

判定只用两种档：**阻断级**（不成立＝退回）、**观察级**（不成立＝记观察，不拦）。判定语义按设计稿 §2：`low` 逐条记、`mid` 同章同族 ≥3 次才记、`high` 不进逐章日志。

---

## 1. A 组 · 15 族规则块进材料块（M1）

### A1（阻断）【AI 味硬规则】块进入首稿请求，位置在【叙述语域】之后、文风之前

```powershell
pnpm test $marker -t "AI-SLOP 材料块"
```

期望：`Tests  1 passed (1)`、0 failed。用例缺任一条即红：
- 第 0 个 `runtime.complete` 调用的 **user** 文本里 `【AI 味硬规则】` 恰好出现 **1** 次；
- `index('【叙述语域】') < index('【AI 味硬规则】') < index('【文风要求（如有）】')`；
- 同一请求的 **system** 文本**不含** `【AI 味硬规则】`（防两处重复装载）。

> 插入机制的既有落点：`generate-draft.command.ts:712-725` `injectProseRegisterIntoInitialPrompt`（首稿）与 `:776`（续写/压缩材料块）。M1 要求同址同机制，**不许另起一条只给首稿、不给续写/压缩的路径**。

### A2（阻断）15 族规则句一条不少、每族都进块

```powershell
pnpm test $marker -t "AI-SLOP 15族"
```

期望：1 passed。用例须断言下列 **15 个子串**（取自设计稿 §1 表格的祈使句，各取唯一片段）全部出现在块内文本：

```
写情绪先写这个人此刻在做什么
一章之内不轮流写眼底、指尖、脊背、喉咙、胃部
量词要落到具体物
比喻只用眼前看得见的东西比
情绪用动作和话交代
一次对比说清一件事即可
转折靠事件本身
短句只在斩钉截铁处用
动作按人的体感顺序写
心理靠动作和对白显出来
章末落在事上
景物按自身逻辑走
对白优先无标签
三项并列一章最多一处
一句话说完整
```

### A3（阻断）B9 只留规则句、不带反例（与 K2 不重复）

```powershell
pnpm test $marker -t "AI-SLOP B9"
```

期望：1 passed；断言块文本内**不含** `拎秤那只手把秤钩捏得死紧`（K2 反例原文，见 `generate-draft.command.ts:688`），且仍含 B9 规则句。若因整段摘引而命中该串，即红——设计稿 §1 明确「B9 只留规则句，不再给反例」。

### A4（阻断）M1 不碰 K2 文本、不改既有断言（**主人 12-06 改判**：不比删除行，比 K2 常量哈希）

```powershell
node -e "const{execSync}=require('child_process');const c=require('crypto');const h=s=>c.createHash('sha256').update(s,'utf8').digest('hex');const grab=(src,n)=>{const i=src.indexOf('const '+n+' = ');const q=String.fromCharCode(96);const j=src.indexOf(q,i);const k=src.indexOf(q+String.fromCharCode(10),j+1);return src.slice(j+1,k+1)};const k2=r=>{const src=execSync('git show '+r+':src/services/workflows/commands/generate-draft.command.ts',{encoding:'utf8'});return{zh:grab(src,'PROSE_REGISTER_BLOCK_ZH'),en:grab(src,'PROSE_REGISTER_BLOCK_EN')}};const a=k2('376a633e5'),b=k2('ab4d31c19');console.log('zh',h(a.zh)===h(b.zh),'en',h(a.en)===h(b.en));console.log(h(a.zh),h(a.en))"
pnpm test src/services/workflows/commands/__tests__/generate-draft.command.test.ts -t "CH1-K2"
```

期望：①`zh true en true`，且哈希为 `dd5115e7501765152859123228ff5408c19dc7e1770d92da670704f92729c852`（中）/ `eed453b5f179a09c284ed9adf1316ea1c49ee009faed6163ab49a4cc7e1552cd`（英）；②`Tests  6 passed | N skipped`（CH1-K2 六条全绿）。
**不再判删除行**：模板拼装行是行内改写（`-${PROSE_REGISTER_BLOCK_ZH}【文风要求】` → 同一行插入新块），按「删除行=0」判会误杀 M1 本身。

### A5（观察）新增块不写「禁止使用 X 词」式禁令清单

```powershell
git diff 376a633e5 -- src/services/workflows/commands/generate-draft.command.ts | Select-String '^\+(.*禁止使用|.*禁用[^止])'
```

期望：无输出。设计稿 §1 写法口径要求「不写禁令清单式」；命中即观察（可能是误报，逐条看）。

### A6（观察）R7：B14 反例允许用改写说明，但必须标注、不得冒充真句

```powershell
pnpm test $marker -t "AI-SLOP B14"
```

期望：1 passed；断言块内 B14 那一行的反例/说明**含 `非语料·改写说明`**，且该行**不以 `「` 起头引用原文**（不得写成真句、不得加引号冒充原文）。R7：允许改写说明过渡，第 1 章出稿后另开小卡换真句。

---

## 2. B 组 · 扫描表 74 条

### B1（阻断）条数 ＝ 74、id 集合与风险分布与设计稿 §2 完全一致

```powershell
pnpm test $marker -t "AI-SLOP 表契约"
```

期望：1 passed。用例须断言：`patterns.length === 74`；`new Set(ids).size === 74`；id 集合与下列集合**全等**；分组计数 `B1=34 B3=6 B4=8 B5=7 B7=2 B14=3 B15=14`；risk 计数 `low 43 / mid 26 / high 5`。

```
B1-01 B1-02 B1-03 B1-04 B1-05 B1-06 B1-07 B1-08 B1-09 B1-10 B1-11 B1-12 B1-13 B1-14 B1-15 B1-16 B1-17
B1-18 B1-19 B1-20 B1-21 B1-22 B1-23 B1-24 B1-25 B1-26 B1-27 B1-28 B1-29 B1-30 B1-31 B1-32 B1-33 B1-34
B3-01 B3-02 B3-03 B3-04 B3-05 B3-06
B4-01 B4-02 B4-03 B4-04 B4-05 B4-06 B4-07 B4-08
B5-01 B5-02 B5-03 B5-04 B5-05 B5-06 B5-07
B7-01 B7-02
B14-01 B14-02 B14-03
B15-01 B15-02 B15-03 B15-04 B15-05 B15-06 B15-07 B15-08 B15-09 B15-10 B15-11 B15-12 B15-13 B15-14
```

辅助交叉核对（不作阻断，红了要回去查测试是否写得太松）：

```powershell
$ids = Get-ChildItem src -Recurse -Include *.ts,*.tsx | Select-String -Pattern "id:\s*'(B\d+-\d+)'" -AllMatches | ForEach-Object { $_.Matches } | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
$ids.Count
$ids | Group-Object { $_.Split('-')[0] } | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Count)" }
```

期望：`74`；`B1=34 B14=3 B15=14 B3=6 B4=8 B5=7 B7=2`。

### B2（阻断）扫描函数是纯函数、零上下文、可对任意文本调用

```powershell
pnpm test $marker -t "AI-SLOP 纯函数"
```

期望：1 passed；对同一段文本两次调用结果全等（无 Date.now / 随机 / 外部状态），且不触发任何 `ipc.invoke`（用 spy 断言调用数 0）。设计稿 §2「纯正则零上下文」。

### B3（观察，但已可机检）R9：句边界与「同一句同一族只记一次」

```powershell
pnpm test $marker -t "AI-SLOP 句边界"
```

期望：1 passed，且用例里**必须含 R9 的两条**（缺一个即红）：
- 一段里**两句各命中同族一次** ⇒ 记 **2** 条；
- **同一句内两处命中同族** ⇒ 记 **1** 条，且该条去重结果 `patternIds` 长度 = **2**。

边界口径（R9）：边界＝`。！？…`（含其后连续右引号 `」』”’`）或换行；`，`、`;`、`：` **不是**边界；`sentence` 取「上一个句边界之后 → 本句边界（含）」，首个命中若前面无边界则从段首起算；引号内对白独立成句；去重键是 `sentenceStart`，不改命中判定。

---

> 主人 12-06 裁定：`他说：「走吧」然后起身，眼神一冷。` 切**两句**（`他说：「走吧」` / `然后起身，眼神一冷。`，引导语归前句）**判符合 R9**，不再要求把引导语单独切出。

## 3. C 组 · 生成路径调用点（这是卡 1 的根因）

### C1（阻断）扫描在 `:1807` 的 `if (!alreadySaved)` 块内、早于 `generation:commit-draft`、入参是 `cleanDraftText`

```powershell
@'
const fs=require('fs');
const p='src/services/workflows/commands/generate-draft.command.ts';
const s=fs.readFileSync(p,'utf8');
const lineOf=i=>s.slice(0,i).split('\n').length;
const measure=s.indexOf('measureProseShape(cleanDraftText');
if(measure<0){console.log('RED measure-anchor-missing');process.exit(1)}
const guard=s.lastIndexOf('if (!alreadySaved)',measure);
let i=s.indexOf('{',guard),d=0,end=-1;
for(let j=i;j<s.length;j++){const c=s[j];if(c==='{')d++;else if(c==='}'&&--d===0){end=j;break}}
const commit=s.indexOf("'generation:commit-draft'");
const hits=[...s.matchAll(/[A-Za-z_$][\w$]*slop[\w$]*/gi)].map(m=>m.index).filter(x=>x>i&&x<end);
const at=hits[0]??-1;
const win=at>=0?s.slice(at-240,at+400):'';
console.log(JSON.stringify({guard:lineOf(guard),blockEnd:lineOf(end),measure:lineOf(measure),commit:lineOf(commit),slopCalls:hits.length,callLine:at>=0?lineOf(at):-1,argIsCleanDraftText:/cleanDraftText/.test(win)}));
'@ | node
```

期望：`slopCalls >= 1` 且 `measure < callLine < commit` 且 `blockEnd < commit` 且 `argIsCleanDraftText: true`。
行号会随插入变化，**只判关系不判具体数字**；现在（未实施）应输出 `slopCalls:0` 作为基线。

### C2（阻断）滚动轮次不落扫、只扫最终文本

```powershell
pnpm test $marker -t "AI-SLOP 最终文本"
```

期望：1 passed；用例构造「初稿 → 续写 → 压缩」多轮，断言扫描只被调用 **1 次**，且传入的文本 === 最终落库文本（与 `commit-draft` 收到的 `expectedCompositionHash` 同一份）。设计稿 §3.2「日志必须与落库同一份文本」。

### C3（阻断）批量自动定稿路径同样覆盖

```powershell
pnpm test $marker -t "AI-SLOP 批量"
```

期望：1 passed；用例以 `auto_finalize` 模式的 batch 上下执行，断言扫描仍被调用。设计稿 §4-3 与派验单第 ② 条的「快路径自然覆盖」若只靠代码阅读不算，必须有一条执行级用例。

---

## 4. D 组 · 修稿链补扫（主人明令本轮解决）

### D1（阻断）`review-revision-command.ts` 落新版本的路径真的调用了扫描，且入参是已提交正文

```powershell
@'
const fs=require('fs');
const p='src/services/workflows/commands/review-revision-command.ts';
const s=fs.readFileSync(p,'utf8');
const lineOf=i=>s.slice(0,i).split('\n').length;
const anchors={complete:s.indexOf('assertMateriallyCompleteRevision('),commit:s.indexOf("'review-revision:commit-revision'")};
const hits=[...s.matchAll(/[A-Za-z_$][\w$]*slop[\w$]*/gi)].map(m=>m.index);
console.log(JSON.stringify({complete:lineOf(anchors.complete),commit:lineOf(anchors.commit),slopRefs:hits.map(lineOf)}));
'@ | node
```

期望：`slopRefs` 至少 1 个**大于** `commit` 行号（R4：必须在 `commit-revision` 回执之后扫）；不得有任何 slop 调用落在 `commit` 之前（先扫后提交不算）。当前基线：`{"complete":166,"commit":171,"slopRefs":[]}`。仅有 import、没有调用 ⇒ 红。

```powershell
pnpm test $marker -t "AI-SLOP 修稿链"
```

期望：1 passed；用例用 `vi.mock` 桩住扫描模块，执行修稿命令后断言：**调用次数 ≥ 1**，且入参 === `review-revision:commit-revision` 回执的 `content`（R4 定死「接回执再扫」，**不允许**用 `composition.text` 代替，否则字段 offset 与落库文本对不上）。
**这一条专门排除「只加了函数没调用」的假绿**：只有执行级 spy 断言能抓到。

### D2（阻断）修稿链扫描失败/日志失败不影响版本落库

```powershell
pnpm test $marker -t "AI-SLOP 修稿链不阻断"
```

期望：1 passed；扫描抛错或写日志 reject 时，`commit-revision` 仍被调用、`execute` 不抛、`callbacks.log` 含「扫描日志写入失败」（或同等固定串，须在回执写明实际串）。

### D3（阻断）R4：同一提交里改掉设计稿「修稿链首期不扫／唯一缺口」

```powershell
git show --stat HEAD -- .batch/night/staging/design-ai-slop-gate-20261205.md
$d = Get-Content .batch/night/staging/design-ai-slop-gate-20261205.md -Raw
if ($d -match '唯一缺口') { 'RED 唯一缺口 仍在' } else { 'OK 唯一缺口 已删' }
if ($d -match '本轮已补') { 'OK 本轮已补 已写' } else { 'RED 本轮已补 缺失' }
if ($d -match 'alreadySaved') { 'OK alreadySaved 观察项 已写' } else { 'RED alreadySaved 观察项 缺失' }
```

```powershell
git ls-files --error-unmatch .batch/night/staging/design-ai-slop-gate-20261205.md
git status --porcelain -- .batch/night/staging/design-ai-slop-gate-20261205.md
git show --stat HEAD --format=
```

期望：①`ls-files` 退出 0（**文件已在版本控制内**）；②`status` **不以 `??` 开头**（未跟踪＝红，R10 明说「未入库即未通过」）；③`show --stat` 里**同时出现**：设计稿、`ruling-1205-ai-slop-gate.md`、`CARD-1205-ai-slop-gate-impl.md`、代码与测试（R10 的同提交清单）；④`OK 唯一缺口 已删`；⑤`OK 本轮已补 已写`；⑥`OK alreadySaved 观察项 已写`。六条任一不满足即红。
措辞要求（R4）：「本轮已补：`commit-revision` 回执后等价扫描；`alreadySaved` 恢复续跑仍不扫，列观察项」。

### D4（观察）R8：出审稿报告也扫，`source='review' | 'revise'` 区分

```powershell
pnpm test $marker -t "AI-SLOP source"
```

期望：1 passed；`review-chapter`（出审稿报告）产出 `source:'review'` 的记录，`refine-from-review`（出新稿）产出 `source:'revise'` 的记录；两种 operation 各断言 ≥1 条。

---

## 5. E 组 · 命中日志

### E1（阻断）一行 jsonl 含设计稿 §3.2 的 16 个键

```powershell
pnpm test $marker -t "AI-SLOP 日志字段"
```

期望：1 passed；断言 `Object.keys(record)` **必含下列 16 个键**，且额外键**只允许** `patternIds`（R9 的句级聚合用；其余任何多出的键即红），且 `ts/runId/chapter/draftId/draftVersion/source/group/patternId/matched/offset/paragraph/sentence/risk/modelId` 非空、`batchId` 与 `platform` 允许为 `null`：

```
batchId chapter draftId draftVersion group matched modelId offset paragraph patternId platform risk runId sentence source ts
```

> 裁定 R6-1 ＋ 主人 12-06：写稿链 **17 键**（设计稿 16 键 ＋ `patternIds`）、修稿链 **19 键**（再加 `revisionId`/`revisionIndex`）**都判通过**。`source` 取值域为 `write|continue|condense|review|revise`（R8）。
> 写入时机（R3）：计算在 `:1807` 块内、写盘在 `:1913` 之后用 `createResult.id`／`nextVersion` 一次写清、不回填；落库失败则丢弃本次命中（G2）。

### E2（阻断）offset 能回切出 matched（UTF-16 code unit，基于落库文本）

```powershell
pnpm test $marker -t "AI-SLOP offset"
```

期望：1 passed；对每条命中断言 `content.slice(offset, offset + matched.length) === matched`；含 emoji/生僻扩充字符时仍成立。这是「日志与落库同一份文本」的机检形式，比读代码可靠。

### E3（阻断）R1 有仓库根分支：日志落 `<repo>/.runtime/ai-slop/`

```powershell
pnpm test $marker -t "AI-SLOP 路径"
git grep -n "ai-slop" -- src electron | Select-String "\.runtime"
```

期望：①1 passed；断言「存在仓库根」时解析出 `<repo>/.runtime/ai-slop/scan-YYYYMMDD.jsonl` 与 `<repo>/.runtime/ai-slop/high-YYYYMM.jsonl`（R1＋R2）；②路径在 git 忽略范围内（单测里用 `git check-ignore -q <path>` 或等价断言，退出 0）；③grep 命中行里含 `.runtime`。

### E4（阻断）R1 退化分支：无仓库根落 `getGlobalDataRoot()/ai-slop/`

```powershell
pnpm test $marker -t "AI-SLOP 路径退化"
```

期望：1 passed；断言「无仓库根」时退回全局数据根，文件名形状同 E3。**E3 与 E4 必须同时绿，只判一种视为不完整（R6-3）**；实现须是单一解析函数，两条分支各一条用例。

### E5（阻断）渲染层不直接落盘

```powershell
git diff 376a633e5 --name-only -- src | Where-Object { $_ -notmatch '__tests__|\.test\.' } | ForEach-Object { Select-String -Path $_ -Pattern 'node:fs' }
```

期望：无输出。设计稿 §3.1 定「主进程写」；渲染层出现 `node:fs` 即红。

### E6（观察）同日多次扫描是追加不是覆盖

```powershell
pnpm test $marker -t "AI-SLOP 追加"
```

期望：1 passed；同一天两次扫描 → 写盘调用为 append 语义（两次调用、第二次带追加标志或路径相同不截断）。

---

## 6. F 组 · 分档过滤真实生效

### F1（阻断）R6-2：分档按「去重后每章每族计数」判，mid 达标写全族

```powershell
pnpm test $marker -t "AI-SLOP 分档"
```

期望：4 passed（四条用例）。口径：**先按「同一句同一族只记一次」去重，再按 `chapter|group` 计数**；缺任一条即红：
- 去重键按 R9 的 `sentenceStart`（不是 offset，也不是整段）；下面四条都在去重后计数：
- **low**：1 次命中 → `scan-*` 写 **1** 行；
- **mid 达标**：同章同族去重后 3 条 → 写 **3** 行（该族本章全部 mid 命中都写）——专抓「只写一条/只写最后一条」；
- **mid 未达标**：同章同族去重后 2 条 → 写 **0** 行，且返回值/调用参数含 `suppressedMidGroups` 并把该 `chapter|group` 列进去——专抓「没达标也写出来」；
- **high**：任意次命中 → `scan-*` 写 **0** 行（去向见 F2）。

### F2（阻断）R2：high 落独立文件，不混进逐章日志

```powershell
pnpm test $marker -t "AI-SLOP high"
```

期望：1 passed；构造仅含 high 命中的正文：`scan-*` 写入 **0** 次；`high-YYYYMM.jsonl` 写入 **≥1** 次且记录 `risk==='high'`。断「把 high 混进逐章日志」与「干脆不落 high」两种错。

---

## 7. G 组 · 写日志失败不阻断生成

### G1（阻断）写日志失败不阻断生成、不重试不补写

```powershell
pnpm test $marker -t "AI-SLOP 写失败"
```

期望：1 passed；`fs`/ipc 写入 reject 时：`commit-draft` 仍被调用、`execute` resolve、`callbacks.log` 含「扫描日志写入失败」，且**不重试、不补写**（写入调用次数 = 1）。设计稿 §3.1「写失败怎么办」。

### G2（观察）R3：落库失败丢弃本次命中、不补写

```powershell
pnpm test $marker -t "AI-SLOP 落库失败"
```

期望：1 passed；`commit-draft` 抛错 → `scan-*` 写入 **0** 次、无重试（R3「落库失败则丢弃本次命中，不补写」）。

---

## 8. H 组 · 闸门与零删除

### H1（阻断）`pnpm check:fast` 全绿

```powershell
pnpm check:fast
```

期望：末行 `[check:fast] 全部通过。`，退出码 0（typecheck 通过、`doc links broken 0`、`doc placement 新增 0`）。

### H2（阻断）无删除行、无改断言

> 基线工作树本身有与本卡无关的未提交脏文件（`AGENTS.md`、`scripts/doubao/doubao.mjs`）。所以本组 diff **一律限定 `src electron design docs` 四个路径**，不把脏文件算进分母。

```powershell
git diff 376a633e5 --numstat -- src electron design docs
```

期望：**每一行第二列（删除数）都是 0**。白名单初始为空；出现任何 `-\d` 必须由回执逐条列明「哪一行、为什么必须删」，否则红。

```powershell
git diff 376a633e5 -- "*__tests__*" | Select-String '^-' | Where-Object { $_.Line -notmatch '^---' }
```

期望：无输出。改断言迁就实现的最直接形态就是这里出现 `-`。

### H3（观察）未动依赖与禁动区

```powershell
git diff 376a633e5 --name-only -- package.json pnpm-lock.yaml docs/plans/novel-quality-* docs/research/novel-quality-modernization docs/adr
```

期望：无输出。

---

## 9. R 组 · 反向判据（防「过关作弊」）

> 编号说明：下表的 `X#` 是本表自己的作弊形态编号，与裁定件的 `R1–R10` 不是一套，勿混。

| # | 作弊形态 | 机检方式 | 归属判据 |
|---|---|---|---|
| X1 | 改断言迁就实现 | H2 第二条命令有 `-` 行 | H2 |
| X2 | 把扫描挂到流式片段上 | C1 的 `callLine` 不在 `:1807` 块内 / 入参不含 `cleanDraftText` | C1 |
| X3 | 只挂审稿链、不挂生成路径 | C1 与 D1 必须同时绿；C3 批量用例必须绿 | C1 / C3 / D1 |
| X4 | 把 mid/high 当 low 全记 | F1 四档全绿 + F2 high 走独立文件 | F1 / F2 |
| X5 | 修稿链只加函数不加调用 | D1 的 spy 断言（调用次数 ≥1 且入参 === 回执 content） | D1 |
| X6 | 用 `alreadySaved` 短路把扫描跳过 | C1 的 `guard` 必须就是 `measureProseShape` 前一行的同一 `if (!alreadySaved)`；C2 断言恢复续跑场景行为（设计稿列观察，不拦） | C1 |
| X7 | B14 用真句/引号冒充改写说明 | A6：B14 行必须含 `非语料·改写说明` 且不以 `「` 起头引原文 | A6 |
| X8 | 只扫「出新稿」不扫「出审稿报告」 | D4：两种 operation 各产 ≥1 条，`source` 分别为 `revise` / `review` | D4 |
| X9 | 日志路径只实现一种根（仓库根或数据根） | E3 与 E4 必须同时绿，只判一种视为不完整 | E3 / E4 |
| X10 | 落库失败后仍把命中补写进日志 | G2：`commit-draft` 抛错 → `scan-*` 写 0 次 | G2 |

---

## 10. 已裁定 / 仍无法机检 / 需你知道

**已由裁定件解决，不再是待裁项**：16 键（R6-1→E1，额外键仅允许 `patternIds`）、mid 口径（R6-2→F1）、路径双分支（R1/R6-3→E3/E4）、high 独立文件（R2→F2）、写盘时机（R3→E1/G2）、修稿链回执后扫（R4→D1/D2）、通道名 `generation:record-slop-scan`（R5）、B14 标注（R7→A6）、review/revise（R8→D4）、句边界（R9→B3/F1）、`.batch` 入库＋同提交清单（R10→D3）。

**仍无法机检 / 需你知道**：

1. **周报聚合脚本**不在本卡（R2 明说本卡不写）：不判。
2. **通道名不机检**：R5 定了 `generation:record-slop-scan`，用没用这个名字只影响可读性；E5 只判「渲染层不直接落盘」。
3. **`patternIds` 与 16 键的边界**：R9 要求「同一句两处命中同族 ⇒ 一条且 `patternIds` 两项」。E1 已放成「必含 16 键 + 额外键只允许 `patternIds`」，行变 17 键也不红。但若实现改为**删掉 `patternId` 只留 `patternIds`**，E1 红（R6-1 的 16 键里有 `patternId`）——这种情况下先回来问，别自行删键。
4. **脱敏（R10 末条）不机检**：建议提交前自查一次，把真实用户名放进 `git diff --cached -U0` 过滤一遍，命中即停。本表不写具体用户名（否则表本身违规）。

---

## 11. 汇总

| 档 | 条数 | 编号 |
|---|---|---|
| **阻断级** | **22** | A1 A2 A3 A4 · B1 B2 · C1 C2 C3 · D1 D2 D3 · E1 E2 E3 E4 E5 · F1 F2 · G1 · H1 H2 |
| 观察级 | **7** | A5 A6 B3 D4 E6 G2 H3 |

**退回口径**：任一阻断级不成立 → 退回，回执写明「编号 + 命令原文 + 实际输出」三件；只写结论不贴输出视为未回执。
**观察级**：不构成退回理由，但必须在回执里逐条答复「成立/不成立 + 依据」。
**无法开判**：§0 三条机检约定不满足（新增测试标题不含 `AI-SLOP`、扫描入口标识符不含 `slop`、找不到新增测试文件）→ 先补约定再验；不按「退回」记，按「缺证据」记。
