From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: 豆包 · AI writer项目组 · 群分身

# 2b48974e · S1 器件扩三类（A 只出数／B 清单式描写／F 跨章桥段重复）外派落码

状态：**可投**（卡面 §5 前两步 developer 设计包已交、判据 1–8 已定稿；C4 已收口，同一通道并行限制解除）
估时：改码 120 分钟 + 自测 30 分钟（首验由 QA 在验收侧跑，不计入你）
实施方（外派）：豆包（经豆包联络人）；apply 方：developer（仅落盘 apply 与验收，不写生产码）；首验方：QA
类型：**A 类（改码）**——但本卡**不由你提交**：你只落工作树，提交由 apply 方在 QA 通过后一次性做。禁 commit／push／tag。

## 0 必读与确认（先回四行，再开工）

开工前必读：①仓内 `AGENTS.md`；②`README.md`；③`docs/agents/worktree-parallel.md`；④本卡相关通道件 `docs/agents/doubao-channel.md`；⑤派单正文点名的卡面与设计包——设计包 `.batch/night/reports/s1-extend-ABF-design-20261129.md`（280 行／22,140 B／sha256 前 16 `e052ed91dc05ff88`，**在 develop 树**，槽位内没有，读绝对路径：`C:\develop\workspace\AI-writer\develop\.batch\night\reports\s1-extend-ABF-design-20261129.md`）。

回四行再动手：

1. 读了哪几份（路径）
2. 各自当前版本或日期
3. 据此要遵守的三条口径
4. **当前模式与模型**：是否「工作模式」（不是「对话模式」）、当前模型名与档位（本卡要求 `DeepSeek v4.1 Flash`，写成「快速」或其它低档一律算不合格）

缺这四行，我不认这件已开工。模式或模型不对，**先停手回报，不许交付**。

### 0.0 工作区三项（早于任何写盘，任一不符即停手）

- 工作目录：`C:\develop\workspace\AI-writer\wt-s1b`（**绝对路径**）
- 分支：`card/2b48974e-s1abf`
- 起点 HEAD：`0519e0eee`（全 sha `0519e0eeee75792f314e9d1bb73ef12054822f90`）
- 开工核（四条原文贴回）：`git rev-parse --show-toplevel`／`git branch --show-current`／`git rev-parse --short HEAD`／`git diff --numstat HEAD`＋`git diff --ignore-cr-at-eol --stat HEAD` 双空
- `git -c core.quotepath=false status --porcelain=v1` 须为空（本卡**无未跟踪白名单**；`node_modules` 为 junction，已被忽略）
- 目标文件须在：`scripts/lib/syntax/corpus.mjs`、`scripts/lib/syntax/rules.mjs`、`scripts/lib/syntax/gate.mjs`、`scripts/syntax-check.mjs`、`scripts/__tests__/syntax-check.test.mjs`、`docs/research/2026-11-27-syntax-check-category-rules.md`
- 环境：`node_modules` 已就位（junction 指向 develop，**勿动、勿 `pnpm install`／`rebuild`**）。语料**不在槽位**，只读引用 develop 的 `.runtime/res-eval/blind-eval-v1.md`（33,996 B）——**只准读、不准拷进本槽位、不准把原句写进仓内任何文件**。

## 0.1 跨 agent 红线（机器注入，直接确认，不要为此去读文档）

- 不碰宿主设置（音量／亮度／电源／网络／时区／输入法／通知），不装卸软件，不改注册表与服务启动项，不弹窗、不抢焦点。
- 不 `pnpm install`，不切 node ABI，不起 Electron 实机，不跑全量测试，不跑 `test:browser`／`test:node`；自测只准文件级：`node node_modules/vitest/vitest.mjs run <单文件>`，或派单点名的 `node scripts/syntax-check.mjs`。
- 只改本卡白名单文件，不新增文件（唯一例外见 §3 的 `cross-chapter.mjs`），不动 `.batch/*` 任何件；不 push 到 mainline，不 tag，不 `git add -f`，不 `--no-verify`。
- 改删除语义，不扩白名单，不串别的卡；**一卡一会话**，做完即停，不在同一会话里接下一张。
- **模式闸**：开局必须是「工作模式」＋派单指定模型。落在「对话模式」或被降成「快速」等低档模型，立即停手、回报实际模式与模型，不许用该会话的产出交付。
- 不把「待验」写成「已证实」；无证据不下结论；报告里不许出现「已修好」这类措辞。

## 0.2 回执头（缺则判可疑）

回执固定四行追加在报告头之后，缺任一行按可疑件退回：

```
From: 2b48974e-豆包
To: 大肥鱼@主身
卡号：2b48974e｜会话标识：<新会话首次时间或会话 id>｜起点：0519e0eee
模式：<工作模式|对话模式>｜模型：<模型名与档位>
```

报告头三行另按定式（见 §7）：第 1 行 `执行方：豆包`、第 2 行取数件三元组、第 3 行 `model=… | 倍率=… | provider=…`。

## 0.3 不许把决策抛回来

- **禁交互式提问**：不许用选项卡、选择题、反问把决策抛回派单方——会把会话顶到「请先回应挂起的请求」，槽位空占。
- 推不动就落件：`.batch/night/bridge/to-owner/blocker-<YYYYMMDD>-2b48974e.md`，三段：①卡点（哪两条判据互斥、冲突文件与行）②已试过什么（命令与读数）③需要我方裁什么（2–3 个选项＋推荐）。写完继续做其余可做部分，不停工等。
- **卡面假设不成立时**：把选项摆出来报裁定，**不得自行扩白名单、不得改判据、不得自设阈值**（那是改卡面）。这类提问本身不算越界。

## 1 起因

金牌编辑对照：现有文学闸门 **0 条能拦 A 类**（八条章末钩子、三检查项、门禁都不判句法）＝口径缺口，不靠放低阈值解决。同一缺口三面：②A 惜墨式三字截断／省宾语、②B 清单式描写、②F 跨章桥段重复（拉货→拉碗）。admin 裁定：A 类**先只出数、不判好坏**，阈值待主人定；A/B/F 合一张卡；判定面统一「**能给位置、不判好坏**」。

顺带一个必须一起修的既有解析缺陷：`scripts/lib/syntax/corpus.mjs:38` 的 `parseInputs` 只置空批语行与分隔行，**不置空 markdown 表格行** ⇒ 盲评包文尾「填写表」被当正文，A 读数虚高。

## 2 唯一口径（原文引用卡面 §3 判据 1–8，一个字不改）

1. **②A 只出数**：每章打印「≤3 字分句占比」＋命中位置（章号｜句序号｜行号｜字数），**不输出 verdict／分数／阈值判定**。
2. **②B 给位置**：可核形态（顿号并列链、同构短分句链）给命中位置，不判好坏。
3. **②F 给位置**：跨章配对输出「章A:行 ↔ 章B:行」，判定键必须确定性、不用模型。
4. **阈值空位**：源码与文档不出现这三类的阈值常量（既有 H/F 判定项除外）；验收命令 `git grep -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs` 输出须与起点相同。
5. **确定性**：同输入两次 `--json` 逐字节相同（给两次 sha256）。
6. **不破既有口径**：`verdict_covered` 仍只算 H＋F（当前 20/49）；新增三类一律 `tier: 'report'`；`--stats` 须一眼看出哪些是读数。
7. **不新增依赖、`pnpm check:fast` 过、语料只落 `.runtime/`**；`docs/` 只写类别与计数，不抄原句、不列词条。
8. **必修既有解析缺陷**：`scripts/lib/syntax/corpus.mjs:38` `parseInputs` 不置空 markdown 表格行 ⇒ 盲评包文尾填写表被当正文，A 读数虚高（888→875 分句）、造 1 条 B4 伪命中。修后须给「修前／修后」A 读数对照＋一条回归测试（表格行不入 body）。

## 3 落点与禁改区

- **改／补（白名单，8 项，多一件即停手）**：
  - `scripts/lib/syntax/corpus.mjs`（判据 8：表格行置空）
  - `scripts/lib/syntax/rules.mjs`（新增 A/B 三类读数规则；口径常量集中到顶部 `export const READINGS_CONSTANTS = {…}`，注释写明「口径，不是阈值；阈值由主人给，本卡不设」）
  - `scripts/lib/syntax/gate.mjs`（`tier: 'report'` 与 `verdict_covered` 汇总口径）
  - **`scripts/lib/syntax/cross-chapter.mjs`（唯一允许新增文件，F 跨章模块；顶部同名 `READINGS_CONSTANTS`）**
  - `scripts/syntax-check.mjs`（`--narrative-only`／`--stats` 读数段／`pairs_truncated`／`--json` schema 增量）
  - `scripts/__tests__/syntax-check.test.mjs`（13 个测试对号判据①–⑦＋判据 8 的回归测试）
  - `docs/research/2026-11-27-syntax-check-category-rules.md`（只写类别与计数口径，不抄原句、不列词条）
- **禁改**：
  - `scripts/lib/syntax/rules.mjs:294` F1、`:296` H1 的既有判定逻辑与阈值语义
  - `src/**` 任何文件、`electron/**`、`.batch/**`（含本件）、`AGENTS.md`、任何 `docs/adr/**`
  - 不新增依赖（`package.json`／lock 不动）
  - 不采纳外部材料里「改写成解释动机」的改法（撞 RES-S1 已定「不解释、不补因果」P1 判据）
  - 阈值常量：不得出现 `threshold`／`阈值` 字样，也不得出现「命中数超过 N 判定为问题」的比较

## 4 卡面 §4 四条裁定（原文引用，回应设计包 §9）

1. **A4 对白：默认含**（不是默认关）。理由：主人批语第 1 条命中的正是引号内「凉。」——排除对白会漏掉他被判的那句。主读数分母＝全部分句；另给 `--narrative-only` 子集读数，两套口径必须在输出里各自标明 `denominator=all|narrative`，不许混报同一个数字。
2. **F 配对上限＝20**（设计包提 50，我改小）：按相似度降序取前 20，并打印「共 N 对，已列前 20」＋`pairs_truncated`。
3. **B3/B4 接受「先落码、召回等主人稿复测再判」**：卡面须写「本卡只保证确定性命中与位置，召回未证」；主人稿复测由我在收口后组织，执行方不得自行宣称「能拦 B 类」。
4. **器件文档不迁 `docs/design/`**：保持 `docs/research/2026-11-27-syntax-check-category-rules.md`（`check-doc-placement` 0 违规，迁移无收益且台账/S1 判据已引用该路径）。

## 5 做不到三点（设计包 §8，已确认成立；写进报告，别试图绕过）

1. A 的占比两臂 8.9%／9.3% 几乎持平、与主人稿 13.5–15.6% 差 1.5 倍 ⇒ **只能同稿出数、不能跨稿当判据**。
2. B 两形态在 5,000＋分句里 **0 命中** ⇒ **召回本轮无法证明**（只保证确定性命中与位置）。
3. F 异源 0 对、同故事 11 章 7 对且全为改写级 ⇒ 验收须**同一故事 ≥3 章**。

## 6 卡面 §6 边界（原文）

- 不改 S1 既有 H/F 判定逻辑（`scripts/lib/syntax/rules.mjs:294` F1、`:296` H1）。
- 不采纳外部材料里「改写成解释动机」的改法（撞 RES-S1 已定「不解释、不补因果」P1 判据）。

## 7 交付物与信号

- 报告：`.batch/night/staging/2b48974e-report.md`（在槽位内写，落盘后不入库），末行 `<!-- DONE -->`；写明起点 HEAD、终点 HEAD、`git diff --numstat` 全文、全部命令与 stdout 原文。
- 报告头三行定式：第 1 行 `执行方：豆包`；第 2 行取数件三元组（你核对的输入件：卡面本件 `/ 字节数 / MD5`）；第 3 行 `model=DeepSeek v4.1 Flash | 倍率=… | provider=…`。
- 信号：`C:\dsh-relay\signals\doubao\2b48974e-s1abf.done`，正文三行（卡号 / 回执路径 / `<!-- DONE -->`），`DONE` 必须是整份交付最后字节，投出后不得原地改写。

## 8 自测命令与期望输出（判据证据，逐条贴原文）

```bash
# 判据 1/2：A 与 B 读数（同一份盲评包；语料只读 develop 路径）
node scripts/syntax-check.mjs C:/develop/workspace/AI-writer/develop/.runtime/res-eval/blind-eval-v1.md --stats

# 判据 3：F 跨章（须同一故事 ≥3 章；用 develop 的 .runtime 语料或既有 11 章样本）
node scripts/syntax-check.mjs <同一故事 ≥3 章的路径...> --json

# 判据 4：阈值空位（两条都要求 0 命中，且与起点逐字相同）
git grep -nE "threshold|阈值" -- scripts/lib/syntax scripts/syntax-check.mjs
git grep -nE "verdict.*(A4|B3|B4)|score.*(A4|B3|B4)" -- scripts/lib/syntax scripts/syntax-check.mjs

# 判据 5：确定性（两次 --json 的 sha256 必须相同）
node scripts/syntax-check.mjs <路径> --json > .runtime/s1b-run1.json; node scripts/syntax-check.mjs <路径> --json > .runtime/s1b-run2.json
sha256sum .runtime/s1b-run1.json .runtime/s1b-run2.json

# 判据 8：A 读数修前/修后对照（修前基线由我实测给出：all=888 short=92；修后须 all=875 short=80）
# 修后口径：parseInputs 自己置空表格行后，直接统计 —— 命令原文见设计包附录 A

# 判据 6/7：套件与闸门
node node_modules/vitest/vitest.mjs run scripts/__tests__/syntax-check.test.mjs
node scripts/check-doc-placement.mjs
node scripts/check-fast.mjs
```

判据 8 的判定线（我实测的修前基线，用于核你的对照表）：`all=888 short=92`；修后 `all=875 short=80`，且 1 条 B4 伪命中消失。

## 9 版本纪律与身份

- 本件为投出版，投出后不改；要改另起 `2b48974e-s1abf-impl.v2.md` 并说明差异段。
- 回执照抄本件前两行 From/To。卡点走 §0.3 的 blocker 路径，不在会话里提问。
