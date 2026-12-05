# CH1-K2 实机（live-run-1204）：第 1 章写稿 · 结果与证据

> 交件人：developer（本件当场算交件）｜时间 2026-12-04 02:20–02:36｜授权：项目总负责人（主人 12-03 23:56 准，只写第 1 章）

**结论：工程与前置全部就绪，但第 1 章没有产出——首次请求即被上游流式错误打断，按指令停手未重试。**

## 一、三样前置（实测）

| 项 | 读数 |
|---|---|
| 起点 sha | `develop` HEAD = `4892fedbf`；`origin/exp/mainline-1119` = `4892fedbf`（本地=远端） |
| 模型档 | `magpie-novel` = `group/ai-novel` → `http://127.0.0.1:3425/v1`；网关 `/v1/models` 实测返回 `group/ai-novel`（display_name「AI-novel」）；应用侧 provider 日志亦为 `model: 'group/ai-novel'` |
| 目录 | `C:\develop\workspace\AI-writer\live-run-1204\收破烂后，我靠旧物记忆成了首富（实机-1204）`（新建，未触碰 `live-run-1130`） |

## 二、工程构建方式与「无正文」自证

做法：以 1130 的 `.ai-novel/project.db` 为**壳**（保留设定/大纲/蓝图/角色名册），逐表清空一切由正文派生的数据；写入新 `projectId=89855d34-1ac3-4bd1-bc0d-7ed51e2705a6`，`project_name` 改为「…（实机-1204）」。

- 清空表（36 张）：`contents`／`drafts`／`revisions`／`reviews`／`review_*`／`summary_snapshots`／`generation_*`／`llm_calls`／`post_process_*`／`finalization_outbox`／`continuity_*`／`chapter_deletion_operations`／`chapter_staleness_acknowledgements`／`upstream_revision*`／`text_metric_versions` 等。
- 保留表：`project_core`(1)、`volumes`(3)、`volume_units`(9)、`blueprints`(8)、`characters`(7)、`character_relationships`(21)、`character_roster_meta`(1)、`character_identity_meta`(1)、`character_identity_approvals`(1)、`character_aliases`(7)。
- 角色 `cs_*`（章节推进出的当前状态）回零，`cs_provenance='{}'`；`project_core.character_states`／`plot_tree_snapshot` 置空（两者由正文派生）。
- **正文残留自证**：用 1130 的 `contents` 切 20 字窗口（4,184 个），扫新库全部 TEXT 列 → 仅 4 处命中，全部在 `blueprints.notes`（第 1/3/4 章蓝图的作者素材原文），**`contents`/`drafts`/`summary_snapshots` 均为 0 行**。即：无正文复制，命中的是蓝图自身内容。
- 完整性：`PRAGMA integrity_check = ok`；`PRAGMA foreign_key_check = 0 violations`（首次建库时因删掉 `character_identity_approvals` 产生 21 条 FK 违规并报 `CORRUPT_SCHEMA`，改为保留该行后清零）。

开项目后界面读数：`故事架构 5/5`、`章节蓝图 8/30 章`、`草稿箱：暂无草稿`、`正文章节：暂无定稿章节` —— 与「只保留设定/大纲/蓝图」一致。

## 三、生成结果：失败（原文错误）

点击 `写作此章 → 开始创作`（章节 1、目标字数 2500、模型 magpie-novel）后，界面报：

```
第 1 章 · 写稿
工作流未完成
短细纲生成失败：模型未返回可见内容。正文尚未开始。
(GENERATION_DRAFT_SHORT_OUTLINE_FAILED; status=incomplete; finishReason=error)
错误码：DRAFT_SHORT_OUTLINE_FAILED
本次未保存草稿或正文章节。请调整章节要求后重试。
```

库内证据（`generation_attempts.usage_receipt_json.result`）：

```json
{"usage":null,"finishReason":null,"failureCode":"GENERATION_PROVIDER_FAILED",
 "diagnostics":{"elapsedMs":9458,"firstResponseMs":3385,"lastResponseMs":9457,"lastOutputMs":null,
 "phase":"stream","visibleEvents":0,"reasoningEvents":0,"httpStatus":200,
 "errorCode":"PROVIDER_STREAM_ERROR","errorName":"Error","endReason":"failed"}}
```

主进程 stderr（同一请求）：

```
[provider] stream failed {
  url: 'http://127.0.0.1:3425/v1/chat/completions',
  model: 'group/ai-novel',
  baseUrl: 'http://127.0.0.1:3425/v1',
  cause: 'Error: 供应商返回流式错误',
  httpStatus: 200,
  errorCode: 'PROVIDER_STREAM_ERROR',
  receivedChars: 0,
  lastFinishReason: 'unknown'
}
```

读法：网关**接受了请求**（HTTP 200），`firstResponseMs=3385` 已建流，但 9.5 秒内**一个字节的可见输出都没有**，随后上游抛「供应商返回流式错误」。这不是本仓代码路径的错，也不是提示词/蓝图内容导致的拒答（拒答会有内容或明确 4xx）；是 `group/ai-novel` 这条路由背后的供应商流式调用失败。

生成事实：run `089262b6…` status=failed；attempt `cc2253b0…` status=unknown（未结算）；`drafts=0`、`contents=0`；prompt-trace `debug/prompt-trace/20261204-022819-893-正文-ch1-089262b6.{md,json}` 只记录了「第 1 次 · chapter-draft-short-outline · finishReason=error」，无供应商响应体。

## 四、环境读数

| 项 | 读数 |
|---|---|
| 应用启动 | `AI_NOVEL_UI_DEBUG_PORT=9222 pnpm dev`；CDP `http://127.0.0.1:9222/json/version` → `ai-novel-writer/1.2.0`、Electron 41.10.7 |
| 关闭后残留 | 本项目的 electron 进程 **0**；`electron.exe` 总数 5（全部是 dsh-pet 常驻，启动前同样是 5） |
| 改动 | 未 commit、未 push、未改产品代码、未改宿主配置；新增只有 `live-run-1204` 目录与全局 `recent-projects.json` 一条记录（已备份 `recent-projects.json.bak-1204`） |

## 五、偏差（自报）

1. **一致性提示弹窗**：开项目后点「写作此章」时出现「角色名册投影与表内角色事实不一致（factHash 2b264184…）」。原因是我清空了 `characters.cs_*` 而名册投影哈希仍是 1130 的终态；界面明说「证据提示，不会阻止创作」，我按「仅本次忽略并继续」放行。若要彻底干净，应在壳里重建投影（本卡未做）。
2. **没有第二次尝试**：按任务约定「遇到模型/网关报错先停下报我，不要连着重试烧 token」，首次失败即停手。
3. 旧来源迁移横幅（「旧来源已保留…」）在开项目时出现一次，属壳带来的迁移提示，未做处理。

## 六、待你决定（三选一，我不自行选）

1. **允许重试一次**（同一档、同参数）：若上游是瞬时故障，重试即可继续本卡；代价是再一次真实调用。
2. **先查网关**：`group/ai-novel` 背后供应商在 02:28 前后的失败原因（Magpie 侧日志/路由健康），确认后再决定是否重试。
3. **换档**：若 `group/ai-novel` 当前不可用，是否允许换到等价档（需你点名，不自行换）。

## 七、未覆盖

- 第 1 章正文（未产生）→ 与 1130 的四类差异对照（倒装/散句/惜墨/线性平铺）**无法给出**。
- 语域声明（CH1-K2）在真实链上的效果**本轮未获证**，因为失败点在短细纲的第一次流式调用，尚未走到带语域块的正文请求。
- 词数、耗时（只有失败耗时 9.5s）、续写/压缩是否触发：均无数据。

## 八、第 2 次（2026-12-04 02:59，同档同参，负责人 12-04 裁定后执行）

**参数与第 1 次逐项相同**：模型 `9b8f2980-199a-425c-ae81-7ef3897bab19`（magpie-novel → `group/ai-novel`，baseURL `http://127.0.0.1:3425/v1`）、第 1 章、标题「拆迁贴还湿着」、目标 2500 字、蓝图预填未改、单章链路。工程仍是 `live-run-1204`，开跑前 `drafts=0`、`contents=0`。

时间线（本地时钟）：

| 时刻 | 事件 |
|---|---|
| 02:57:5x | `AI_NOVEL_UI_DEBUG_PORT=9222 pnpm dev` 起 app，CDP `localhost:5180` 就绪 |
| 02:58:5x | 进入 1204 → 章节蓝图 → 写作此章 → 参数核对 → 开始创作 |
| 02:59:33 | 一致性提示（名册投影不一致，同第 1 次）→ 按「仅本次忽略并继续」放行 |
| 02:59:42 | 界面任务日志：`拼装章节上下文` → `检索知识库` → `调用 AI 生成章节草稿` → `生成短细纲...` |
| 02:59:51 | 失败（elapsed 7.39s） |
| 03:00:33 | Magpie：`sign-in alert: lapsed 豆包工作` |

**失败读数（第 2 次）**

- 界面原文：`工作流未完成／短细纲生成失败：模型未返回可见内容。正文尚未开始。（GENERATION_DRAFT_SHORT_OUTLINE_FAILED; status=incomplete; finishReason=error）`；`错误码：DRAFT_SHORT_OUTLINE_FAILED`；`本次未保存草稿或正文章节`。
- 库内 `generation_attempts`（attempt `b1d68ea0-c78a-4c10-a2ac-69daf082797c`／run `04093935-eff1-4c2f-a66d-3a40ec6d0cf0`）：`startedAt=1796324384169`、`elapsedMs=7390`、`firstResponseMs=3460`、`lastResponseMs=7389`、`lastOutputMs=null`、`phase=stream`、`visibleEvents=0`、`reasoningEvents=0`、`httpStatus=200`、`errorCode=PROVIDER_STREAM_ERROR`、`endReason=failed`。
- 主进程 stderr：`[provider] stream failed { … cause: 'Error: 供应商返回流式错误', errorCode: 'PROVIDER_STREAM_ERROR', receivedChars: 0, lastFinishReason: 'unknown' }`、`[generation] provider reported failure 供应商返回流式错误 (no visible content)`。
- prompt-trace：`debug/prompt-trace/20261204-025944-096-正文-ch1-04093935.json`（ioCalls 1 条 `chapter-draft-short-outline`，messages 1 条、2,407 字，`finishReason=error`）。

**网关侧取证（Magpie `%LOCALAPPDATA%\magpie\logs\app.log`）**——两次失败是同一句错误：

```
2026/12/04 02:28:29 gateway: node's call to group/ai-novel on doubao-work failed: 502 after 9.452s: 豆包工作: 豆包设置推理强度失败：推理强度 stayed
2026/12/04 02:28:53 sign-in alert: lapsed 豆包工作 豆包工作 · 男人至死都是少年
2026/12/04 02:59:51 gateway: node's call to group/ai-novel on doubao-work failed: 502 after 7.383s: 豆包工作: 豆包设置推理强度失败：推理强度 stayed
2026/12/04 03:00:33 sign-in alert: lapsed 豆包工作 豆包工作 · 男人至死都是少年
```

注意两点：①`group/ai-novel` 落在 **doubao-work 插件**（网页自动化通道），不是直连 API；②错误串截在 `stayed ` 后为空，对应插件 `doubao.mjs:512` 那段 UI 校验 `now() === name` 读回空值（`return now() === name ? "" : "推理强度 stayed " + now()`）。

**直连对照（不花模型钱的旁证，共 5 次，全部成功）**

| 序 | 请求形状 | 结果 |
|---|---|---|
| 1 | 负责人探针：`/v1/models` + 非流式 `max_tokens=16` | 200，`收到` |
| 2 | 负责人探针：流式 `max_tokens=16` | 200，`keepalive` → `收到` → `stop` → `[DONE]` |
| 3 | 我：流式 `max_tokens=16`，不带 reasoning | 200，6.56s，`收到` |
| 4 | 我：流式 `max_tokens=16`，`reasoning_effort=high` | 200，4.22s，`收到` |
| 5 | 我：**复刻 app 原始 body**（trace `20261204-025944-096-…04093935.json` 的 messages、`max_tokens=32768`、`temperature=0.7`、`stream_options.include_usage=true`） | **200，5.67s**，输出 8 段分段执行表，`finish_reason: stop`，usage `prompt 18691 / completion 276` |

**本仓不发 reasoning**（排除「我们的参数害了插件」）：`src/shared/reasoning-policy.ts` 对无 `reasoningMapping` 的档直接 `return { requested, effective: null, status: 'unsupported' }`，而 `electron/llm/openai-provider.ts:68-91` 四个分支都要求 `opts.reasoning?.adapter` 命中；本模型 `models.json` 里 `reasoningOverride: "auto"`、无 mapping → 实际 body 不含 `reasoning_effort`/`thinking`/`enable_thinking`。插件那次「设置推理强度」用的是它自己的模型默认档，不是我们传上去的值。

## 九、结论（只写证据能支撑的）

1. **不是路由整体坏、不是档不可用、不是提示词/蓝图内容问题**：第 5 号直连与原请求逐字节同形（同 messages、同 max_tokens、同 temperature、同 stream_options），结果 200 且有内容。
2. **两次失败同一形态、同一句网关错误**，都停在 doubao-work 插件的「设置推理强度」UI 步；两次失败后 24s／42s 各出现一次 `lapsed 豆包工作`。
3. **差别只在调用方**：app 发出 2 次 2 次失败，直连 5 次 5 次成功。这一层我只有现象、没有根因，不猜。
4. 按裁定**未做第三次**，未改任何产品代码、未换档、未改宿主配置。

## 十、建议的下一步（等裁定，我不自行执行）

- **A｜把这条路由的失败原因交 Magpie/插件侧**：证据是上面两行网关日志＋`doubao.mjs:512` 的校验分支；本仓无法修（宿主侧插件）。
- **B｜绕开 UI 推理强度步**：若插件支持不设推理强度（空 level 时跳过 `EFFORT` 步），由 Magpie 配置侧确认，属宿主侧改动，不归本仓。
- **C｜换档**：需你点名档位，我不自行换。
- 本卡（CH1-K2 语域实机）**仍无正文**：四类病灶对照、语域块效果、字数/耗时/续写压缩均未获证。

## 十一、环境收尾（第 2 次后）

- 关闭后台 `pnpm dev` 后：本项目 electron 残留 **0**；`electron.exe` 总数 **5**（全部 dsh-pet 常驻，开跑前同为 5）；9222、5180 均已释放（`Get-NetTCPConnection -State Listen` 无记录）。
- `drafts=0`、`contents=0`；未 commit、未 push、未改产品代码、未改宿主配置；未触碰 `live-run-1130`。

## 十二、登录态只读核查（2026-12-04 03:1x，不重跑 app、不发模型请求、不点击登录）

### 1）doubao-work 会话当前停在哪一页：**页面已关（插件自己的窗口没在跑）**

证据（全部只读）：

- 插件数据目录 `%LOCALAPPDATA%\magpie-doubao-work`：`port` 文件内容 `49955`（mtime `02:59:45`）、`models.json` mtime `03:06:38`。
- `GET http://127.0.0.1:49955/json/list` → `ERR: 由于目标计算机积极拒绝，无法连接`（端口已释放）。
- `Get-CimInstance Win32_Process`：**没有任何** `Doubao.exe` 带 `--remote-debugging-port=49955` 或 `--user-data-dir=…\magpie-doubao-work\profile`。
- 同期另有独立实例在跑，但**不是**插件这个 profile：`Doubao.exe` pid 39636，`--remote-debugging-port=9331`、`--user-data-dir=C:\Users\…\AppData\Local\DoubaoAgent\profile`；`GET /json/list` 得到 4 个 target，可见页为 `title=豆包`、`url=doubao://doubao-chat/chat`，另有 `doubao://doubao-background` 与两个 iframe/support 页。

读法：插件最后一次**成功**读模型表是 `03:06:38`（`models.json` 内 `at: 1796324798730`，v=2，各模型 `efforts:["自动","低","中","高"]`、`effort:"自动"`），说明 03:06 那一刻页面在**工作页且已登录**；此后插件窗口退出，端口释放，现在无会话可看。9331 那个实例是另一 profile，不能拿它当插件登录态的证据。

### 2）`lapsed` 之后会不会自动重登：**不会自动**

- 插件代码里没有任何登录动作，只有判据与抛错：`doubao.mjs:1273` `if (!s.signedIn) throw new DoubaoError("豆包没有登录。请在 magpie 里重新登录豆包工作。", "doubao_signed_out", { signIn: "expired" })`；`doubao.mjs:1159/1171` 是「还没有登录过豆包工作窗口」。
- 网关日志 `lapsed` 行之后，**没有任何** `re-login`／登录／重连动作行（全文搜 `login|sign-in|re-login` 只有 copilot 与这 4 条 `lapsed`）。
- 结论：登录态失效只能由主人本人在 Magpie 里重新登录；本条不代为执行、不扫码。

### 3）判断：**不能断定是登录态过期**，且有反证

1. 两次 `lapsed` 分别出现在失败**之后** 24s／42s；而两次告警之后我发出的直连请求 **5/5 成功**（含 app 原始 body 复刻），说明当时账号可用。
2. 插件最后一次成功读模型菜单在 `03:06:38`，读菜单要求已登录页面。
3. 真登出会走 `doubao_signed_out`（文案「豆包没有登录…」），本次 502 报的是 `推理强度 stayed`；而该步能走到「找到模型按钮 → 展开菜单 → 找到『推理强度』行 → 找到目标档并点击」才失败，`EFFORT` 只有在 `$("[data-testid=chat_input_action_model]")` 找不到时才报 `no model button`。

**失败机制更精确的读法**（`doubao.mjs:492-515`）：`models.json` 里每个模型 `effort` 默认是「自动」且 `efforts` 含「自动」，所以每次请求都会执行 `EFFORT("自动")`；`now()` 取的是模型按钮 `innerText` 分行后**第二个非空行**，取不到就返回 `""`。于是 `推理强度 stayed ` 后面为空 = 「点了推理强度项，但 1 秒内按钮第二行没回读出目标值」，与登录过期不是同一症状。

**因此**：这次失败**不能**归因于登录态过期（不能断定）；登录态正常与否只能由主人确认，我不自行登录、不扫码、不改插件配置。

## 十三、第 3／4 次：修复后成功出稿（2026-12-04 03:20–03:25）

### 13.1 修复核查（只读）

`C:\develop\workspace\magpie-plugins\doubao-work\doubao.mjs`（mtime `03:11:47`）`:497` 起新增：

```
if (!name || name === "自动" || name === "auto") return "";
```

即「自动」不再作为可设置档去校验读回。网关重启后 `/v1/models` 与一次非流式请求均 200。

### 13.2 两次运行（第 3 次被打断，第 4 次成功）

| 次 | 起止 | 结果 | 原因（日志原文） |
|---|---|---|---|
| 第 3 次 | 03:20:06–03:20:33 | **短细纲这次成功了**（首次拿到 8 段分段执行表），随后 `NETWORK_ERROR`「响应连接中断」 | Magpie 主进程 `03:20:32 magpie 0.1.5549 started (app, pid 43660)`；同时记 `03:20:32 magpie … (pid 17988, started 03:13:09) ended without quitting: … ended from outside … or crashed`；应用侧 `[provider] stream failed { cause: 'TypeError: terminated' }`。即**链路外部重启**切断流，与本仓无关 |
| 第 4 次 | 03:22:44–03:24:59 | **整个工作流已全部完成** | 三段请求全部 `finishReason=stop` |

### 13.3 生成读数（第 4 次）

| 项 | 读数 |
|---|---|
| 结果 | `「第 1 章 · 写稿」已完成`；草稿箱 `1 章 / 第1章 拆迁贴还湿着 / 1 稿 / 草稿_v1`；正文章节仍「暂无定稿章节」 |
| draft | `id=8`、`chapter_number=1`、`version=1`、`status=draft`、`source=write`、`word_count=2465`、`content_id=9` |
| 正文 | `contents.id=9`，body **3,045 字符**（含空行）；落盘副本 `develop/.runtime/ch1-1204-draft.txt`（未入库） |
| run | `da143196-9ad9-4316-91a8-51bbcd699c11`，`status=completed` |
| 模型 | `modelId=9b8f2980-199a-425c-ae81-7ef3897bab19`、`modelName=group/ai-novel`（与第 1／2 次同档同参） |
| 三段耗时 | 短细纲 8.35s（18,232 tok）／正文 81.19s（43,351 tok）／续写 41.21s（31,311 tok） |
| 续写 | **触发 1 次**：`初始生成可见单位：visibleUnits=1848` → `自动续写第 1 段：当前约 1848/2500 字` |
| 压缩 | **未触发**（任务日志无压缩记录） |
| 总耗时 | 约 2 分 15 秒（03:22:44 → 03:24:59） |

### 13.4 四类病灶对照（1130 第 1 章 vs 1204 第 1 章）

对照件：1130 `contents.id=1`（3,034 字符／2,471 字，finalized）与 1204 上述稿。下列引句均为**我方产出**，仅作对照，非受采语料。

| 类 | 判定 | 旧（1130） | 新（1204） |
|---|---|---|---|
| 1 倒装后置 | **基本未复现** | 「路灯只剩半盏，**黄的**，落在积水上一片一片地散」；「**火苗他没往上递**，先在自己鼻子底下绕了一圈」 | 「路灯只剩半盏，另一半去年让风刮坏了，一直没人来换」；「打火机打了两下才着，火苗凑到人家鼻子底下，柳三爷才低头点上」——两处都回到正常语序，后置定语消失 |
| 2 散句残缺 | **明显减少，残留 2 处** | 「指腹上留了一层红…**没抹净**」；「**怕割手**，用袖口垫着碗沿」；「松开手，布面弹回去，留下五个浅坑」 | 残留：「手里那根没点着的烟让他夹在耳朵上，**忘了**。」（无主语残句）；「他伸手抹了一把，**抹不掉**，指腹上沾了点纸毛。」（主语承前省略，尚可读） |
| 3 惜墨省略 | **未复现（性质变了）** | 单字形容词／三字截断：「黄的」「**慢。**」「一个样」 | 短句仍在，但是**动作节拍**不是形容词截断：「接着撸」「手一松」「没停」「憋着」；未出现单字形容词独立成句 |
| 4 线性平铺 | **仍复现，但密度下降** | 拣铜→老麻喊→揭红纸→发现碗→柳三爷→划日期→送客→算账→称碗→看手机→站门板前，单线推进；内心盘点 2 处 | 主线仍是单线时间顺序（03:15→六点→柳三爷→走后→邻居→收碗）；但内心盘点/推断增到 4 处（「七十二万二千四，减三十万，剩四十二万二千四…第三遍拿手指头在门板上点着算」；「三天不是白给的…他比谁都想早点拿到那个签字」） |

机读旁证（三字及以下分句占比）——口径为我自写的「句号级＋逗号／顿号／冒号」切分，**非**器件 `corpus.mjs` 口径，只能两稿互比、不可跨稿当判据：

- 1130：349 分句 / 26 条 ≤3 字 = **7.4%**（叙述行口径 205 / 12 = 5.9%）
- 1204：336 分句 / 25 条 ≤3 字 = **7.4%**（叙述行口径 242 / 22 = 9.1%）

读法：**总量没降**，但抽样看构成变了——1130 的短分句多是「黄的／慢。」这类形容词或判断截断，1204 的多是「接着撸／没停」这类动作收尾，与上表类 3 判定一致。

### 13.5 新发现（本轮引入，需记）

**自动续写接缝处出现重复**，至少 3 处：

1. 碗的第一次出现（正文前段）与续写段重复描写同一动作：前段「两根手指捏着碗沿，把碗翻了个个儿…他舍不得花在这上头」，续写段又「把碗拣出来。他捏着圈足提起来…他没再往下刮」。
2. 表塞回铜堆说了两遍：「他把折好的表塞进脚边那堆散铜底下」／「他弯腰把表塞进散铜底下，那半块铜排压上去」。
3. 计数句重复：「今天三次还一次没动」／「今天三次，一次没动」。

判断：这是**续写拼接**（初始 1848 字 → 续写补到 2465 字）造成的段落重叠，不是语域声明的问题；修法是续写 prompt 里带「已写末尾原样」，或续写后做去重检测——属另一张卡，未在本轮动手。

### 13.6 语域声明（CH1-K2）在真链上的效果

本轮是**首次走到**带语域块的正文请求（前两次都死在短细纲）。可说的只有：正文请求正常完成（81.19s，finishReason=stop），未触发拒答、未报错。**效果好不好本轮不能判**——判据是主人读稿，不是我看；我也不做文学判断。

### 13.7 环境收尾

- 关闭后台 `pnpm dev` 后：本项目 electron 残留 **0**；`electron.exe` 总数 **5**（dsh-pet 常驻）；9222／5180 均为 0 监听。
- 未 commit、未 push、未改产品代码、未改宿主配置；未触碰 `live-run-1130`。
- 本轮新增只有：1204 库内 `drafts` 1 行、`contents` 1 行、`generation_runs/attempts` 若干行；工作区 `develop/.runtime/` 下的对照副本与驱动脚本（gitignored）。

## 十四、第 5 次：同配置重跑第 1 章 → draft v2（2026-12-05 19:59–20:01）

按 12-05 指令「再跑一次第 1 章、同配置同档」，**新开 run、不覆盖 v1**（v1 留作对照基线），仍只写第 1 章、不加批量。

| 项 | 读数 |
|---|---|
| 时刻 | 19:59:07 开始创作 → 19:59:24 短细纲 → 20:01:19 初稿（1,849 字）→ 20:01:53 完成 |
| run | `7da17b4f-401c-4653-a8a1-0ae5b5ca3c64`，`status=completed` |
| draft | `id=9`／`chapter_number=1`／**`version=2`**／`status=draft`／`source=write`／`word_count=2413`／`content_id=10` |
| 正文 | `contents.id=10`，**3,076 字符**（汉字 2,405）；落盘副本 `develop/.runtime/ch1-1204-v2.txt`（8,842 B／sha16 `bd5f38de2fa4cb98`） |
| v1 | **保留未动**：`drafts.id=8`／`v1`／2,465 字／`contents.id=9` |
| 模型 | `9b8f2980-199a-425c-ae81-7ef3897bab19`／`group/ai-novel` |
| 三段耗时 | 短细纲 22.997s／正文 91.560s／续写 27.117s |
| 续写 | 触发 1 次（1,849 → 2,413 字） |
| 压缩 | 未触发 |
| 插件版本 | `doubao.mjs` sha256 `d35b2c946b11d6fae2f7dd0dba42cd5c6a0a9e61b096d3f511a3f5135974f2a6`，mtime `2026-12-04 23:49:44`，`:497` 规则已改为 `const target = (!name || name === "自动" || name === "auto") ? "高" : name`（不再跳过，改为按默认档「高」落）；Magpie `0.1.5549`（pid 34200，started `2026-12-05 00:28:26`）；仓库起点仍 `4892fedbf` |

**接缝重复是否复现（只读自查，供双通道机检对账）**：接缝偏移 = 2,325（初稿 2,325 字 + `\n\n` + 续写 749 字 = 3,076）；跨接缝段落级最长逐字重合 **0 处 ≥10 字**（v1 为 17 字一处）。即**本次未复现 v1 的 17 字原句重复**，仍需机检判语义层。

环境：本项目 electron 残留 **0**（总数 5＝dsh-pet）、9222／5180 无监听；未 commit、未 push、未改产品代码、未动 `live-run-1130`。

<!-- DONE -->
