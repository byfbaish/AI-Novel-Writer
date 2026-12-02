From: 项目总负责人 · AI writer项目组 | 32d5dcc7
To: 豆包 · AI writer项目组 · 群分身

# 卡 2 · 语域声明 ＋ 成对示例（材料块）｜可开工

- 卡号：`CH1-K2`
- 估时：2–3 小时
- 实施方：豆包（外部执行方）
- 依据：`.batch/night/reports/ch1-fix-implementation-cards-20261202.md` §3（卡 2 原文）＋ `.batch/night/reports/ch1-k1k2k3-ruling-20261202.md`（K2 裁定：**P-a 材料块**）

## §0 必读（四件）

1. `AGENTS.md`
2. `.batch/night/reports/ch1-fix-implementation-cards-20261202.md` §1.3 与 §3
3. `.batch/night/reports/ch1-k1k2k3-ruling-20261202.md`
4. 本件

开工前回四行：读了哪几份／版本日期／据此三条口径／当前模式与模型（须 DeepSeek-V4.1-Flash，写「快速」按不合格处理）。

## §0.0 工作区

- 槽位：`C:\develop\workspace\AI-writer\wt-ch2`（已建，`node_modules` 为 junction）
- 分支：`card/ch1-k2-register`；起点：`c2f555668`
- 开局核：`git status --porcelain` 空、`git rev-parse --short HEAD` ＝ `c2f555668`
- 禁：`pnpm install`／rebuild／`pnpm dev`／起 Electron／全量测试／切 ABI
- 测试：`node scripts/run-tests-electron.mjs <paths>`

## §0.1 生产路径闸（主人新闸，已由负责人作答，**你不必再证**）

- 谁调用：`GenerateDraftCommand.execute()`（`src/services/workflows/commands/generate-draft.command.ts:790`），由 `chapter-workflow.ts`／`batch-chapter-workflow.ts`／`draft-recovery-workflow.ts` 调起（单章生成／批量／恢复）；材料块函数 `draftAuthorMaterialBlock`（`:666`）被调用点 `:1029`（初始请求）、`:2043`／`:2122`（续写）、`:2308`／`:2329`（压缩）。
- 状态转移点：章节蓝图就绪、该章无草稿（或草稿待续写／压缩）→ 组装 prompt（材料块在此）→ 模型出稿 → `generation:commit-draft` 落 `drafts` 行。即「蓝图就绪 → 正文落库」这一跳，**是作者实际走的那条链**（实机第 1–7 章就是这条链产出的）。

## §1 要交付的行为

在材料块里加**语域声明 ＋ 成对示例**，把模型学会的档位从「三四十年前港台小说那一档」降到**能稳定做到的档**，目标是更像人话、更稳，**不是提升文笔**；第一要务是讲好故事，语法词汇排后面。

- 落点：`generate-draft.command.ts` 的 `draftAuthorMaterialBlock`（`:666`，中文块 `:706-746`、英文同名块同步），插在【全局写作要求】（`:711-712`）**之后**、【文风要求】（`:714-715`）**之前**；**不要**放进【文风适用边界】（`:717-719`）之后（会被降权）。
- 内容两块：
  1. **语域声明**：一句话说清「本作档位＝当代口语叙述、以把事讲清为准」，并明确「不要模仿旧式书面腔／旧译腔」——**用正面声明，不做禁令清单**（禁令写年代文必误伤，还会把已达标对话一起改坏）。
  2. **成对示例 ≥3 组**：「同一句意思的旧式腔写法 ↔ 本作应有的写法」，每组 ≤40 字，用**自造句**，不得引用任何外部书库原文（`AGENTS.md` §1）。
- 表达必须对作者可复查：文案落成代码里的常量/模板字符串，不新增配置项、不加开关。

## §2 白名单（超出即停）

- `src/services/workflows/commands/generate-draft.command.ts`（只动材料块及其必要的常量）
- 其入口测试：`src/services/workflows/commands/__tests__/generate-draft.command.test.ts`（只增断言，不改既有期望值）

## §3 红区

- **不动** `chapterExecutionContractText()`（`:619` 起的 10 条执行合同）
- **不动** `src/shared/review-execution-contract.ts` 及其测试里 `expect(titles.length).toBe(10)`
- 不动 schema／迁移；不碰 `live-run-1130`；不 commit、不 push

## §4 判据

1. **[static]** 材料块顺序正确：中文块里 `【全局写作要求】` → 新块 → `【文风要求】`；英文块同步；给出 `git diff` 片段证明插入位置。
2. **[static]** 语域声明是正面口径、无禁令清单；成对示例 ≥3 组，每组 ≤40 字，自造句。
3. **[static]** 执行合同与 `review-execution-contract` 零改动：`git diff --stat` 不含这两个文件。
4. **[mock]** 既有 `generate-draft.command.test.ts` 全绿（贴整文件汇总，禁 `-t`）；新增断言证明新块出现在 prompt 里且位置正确。
5. **[static]** `node node_modules/typescript/bin/tsc --noEmit` EXIT=0；`node scripts/check-fast.mjs` 全过。
6. **[static]** porcelain 改面 ⊆ §2 白名单；不 commit／不 push。

## §5 交付

1. 报告 `wt-ch2\.batch\night\staging\ch1-k2-report.md`：改了哪些文件、判据 1–6 逐条命令与输出、**3 组以上「改前／改后」语域对照**（这是给主人亲读的，必须是同一句意思的两种写法，不许只贴新块）、偏离说明、未做项
2. `git diff --stat`／`--numstat` 落 `wt-ch2\.batch\night\staging\ch1-k2-numstat.txt`
3. 信号：`C:\dsh-relay\signals\doubao\ch1-k2.done`（首行 `@大肥鱼`，末字节 `<!-- DONE -->`）

## §6 本卡不做什么

- 不跑真模型生成稿（成本与节奏都不在本卡；语域效果由主人亲读一章定）
- 不做卡 3（体感顺序），一轮只做一张
