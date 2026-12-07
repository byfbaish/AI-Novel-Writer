# GitHub 第六批：总结性资料库 ＋ 技术方案可行性（只读）

- 取数：2026-12-05 21:4x–21:5x｜只读：未 clone、未安装、未运行任何仓库代码。
- 读数来源：GitHub REST API（元数据）、仓库 HTML 页（README 正文，API 限流后的替代）、`commits.atom`（最后提交时间）、B站播放器接口实测。
- 卡点：GitHub API 未认证配额 60 次/小时，本轮中途触发 `403 rate limit exceeded`；后半程改用 HTML 页与 atom feed，**未取到 README 的仓库已在表中标注**。

## 一、资料库清单

| 仓库 | Star | 最后 push | 语言 | README 实际列了什么（摘录） | 可直接引用 |
|---|---|---|---|---|---|
| [blader/humanizer](https://github.com/blader/humanizer) | **77,232** | 2026-11-19 | 英 | 26 条 pattern：`Not X but Y`、`Forced triads`、`Dashes as the universal connector`、`One-line closers`、`Staged run-up ("Let's dive in")`、`Sayings that sound deep`、`Arguing with no one`；词表点名 `"delve... testament... landscape... showcasing"` | 是（规则名＋例句齐全） |
| [pencil20388-eng/stop-slop-zh](https://github.com/pencil20388-eng/stop-slop-zh) | 54 | 2026-06-02 | 中 | 「禁用标点（全文命中数必须为 0）：**冒号**、**破折号**、**双引号**」；「禁用词：废话连接词 说白了/本质上/换句话说；总结套话 综上所述；编号过渡 首先…其次…最后；AI 信号词 值得注意的是/不难发现；时代套话 在当今…的时代；空洞归纳 意味着什么」；「禁用结构：判断一/判断二/判断三、第一/第二/第三、大段 bullet、加粗超 10 处」 | 是（SKILL.md 全文可读） |
| [epoko77-ai/im-not-ai](https://github.com/epoko77-ai/im-not-ai) | 6,923 | 2026-12-05 | 英 | README 未取（API 限流），仅元数据 | 未验证 |
| [lynote-ai/humanize-text](https://github.com/lynote-ai/humanize-text) | 3,472 | 2026-11-30 | 英 | 同上 | 未验证 |
| [OUBIGFA/De-AI-Prompt-Enhancer-Writer-Booster-SKILL](https://github.com/OUBIGFA/De-AI-Prompt-Enhancer-Writer-Booster-SKILL) | 1,032 | 2026-09-17 | 中 | 同上 | 未验证 |
| [Moonlit-Pages/AIGC-Detector-Rewriter-Skill](https://github.com/Moonlit-Pages/AIGC-Detector-Rewriter-Skill) | 508 | 2026-06-19 | — | 同上 | 未验证 |
| [seyedehsanhadi/sloptrim](https://github.com/seyedehsanhadi/sloptrim) | 442 | 2026-12-02 | Python | 同上 | 未验证 |
| [FeedHive/ai-slop-detector](https://github.com/FeedHive/ai-slop-detector) | 118 | 2026-10-12 | JS | 同上 | 未验证 |
| [walidboulanouar/anti-ai-slop](https://github.com/walidboulanouar/anti-ai-slop) | 25 | 2026-05-22 | Python | 同上 | 未验证 |

> 结论：**能直接引用的只有前两个**；其余 7 个只拿到元数据，README 因限流未读，不能拿它们的名字当证据。

## 二、与已有五批比对：新增 vs 重合

### 2.1 本批新增（已有五批未见）——6 条

| 条目 | 来源 | 为什么算新增 |
|---|---|---|
| **禁用冒号（：）** | stop-slop-zh | 前五批只提破折号，没有一条把冒号列为 AI 标点 |
| **禁用双引号（""）** | stop-slop-zh | 同上，全新 |
| **编号式结构**（判断一/判断二、第一/第二/第三） | stop-slop-zh | 前五批有「首先其次最后」，但没有「编号式小标题」这一形态 |
| **空泛工具名**（必须替换为具体名称） | stop-slop-zh | 新维度：不是词，是「用『某工具』代替具体产品」 |
| **Staged run-up**（Let's dive in / The hard part is…） | humanizer | 中文侧没有对应条目 |
| **Arguing with no one**（先树一个没人提的反方再反驳） | humanizer | 新形态 |

### 2.2 与已有重合（8 条）

`Not X but Y`＝「不是…而是…」（B1）；`Forced triads`＝三连排比/三段式；`Dashes`＝破折号（B2）；`delve/testament/landscape`＝英文词表（S2/S5）；「值得注意的是」「综上所述」「首先其次最后」＝中文套语（多批）；「在当今…的时代」＝宏大开头；「意味着什么」＝空洞归纳；「说白了/本质上」＝口语化黑名单（S1）。

### 2.3 英文侧有没有中文侧没覆盖的形态

有，且集中在 **humanizer 的 26 patterns**：`One-line closers`（每段收尾金句）、`Sayings that sound deep`（伪深刻格言）、`Staged run-up`、`Arguing with no one`、`Repeated sentence openings`（同一主语连开句）。这五条是**结构层**，中文五批里只有「金句收尾」勉强对应，其余四条没有。

## 三、视频文案方案可行性（只读 README/文档层级）

| 方案 | 仓库 | Star | 最后提交 | 需登录态 | 需 GPU | 反爬风险 | 一句话判断 |
|---|---|---|---|---|---|---|---|
| B站下载/字幕 | [nilaoda/BBDown](https://github.com/nilaoda/BBDown) | 13,818 | 2026-05-14 | 是（字幕/大会员内容需 SESSDATA） | 否 | 中 | 下载强，字幕依赖 cookie |
| B站 API 库 | [Nemo2011/bilibili-api](https://github.com/Nemo2011/bilibili-api) | 4,144 | 2026-07-06 | 是（AI 字幕要登录） | 否 | 中 | 最灵活，字幕接口可编程 |
| B站下载器 | [yutto-dev/yutto](https://github.com/yutto-dev/yutto) | 2,195 | 2026-12-02 | 是（同上） | 否 | 中 | 维护最勤，支持字幕参数 |
| 本地 ASR | [openai/whisper](https://github.com/openai/whisper) | 114,221 | 2026-08-31 | 否 | 建议（CPU 极慢） | 无 | 兜底方案，抖音/B站通吃 |
| 本地 ASR（快） | [SYSTRAN/faster-whisper](https://github.com/SYSTRAN/faster-whisper) | 27,245 | 2026-11-12 | 否 | 建议 | 无 | 比 whisper 快数倍，首选本地 ASR |

**实测证据（B站字幕是否要 cookie）**：不带 cookie 调 `x/player/v2?aid=…&cid=…`，返回 `code=0` 但 `subtitle.subtitles` 数量为 **0**；同一视频在登录态页面能看到字幕入口。→ **AI 字幕必须登录态**，无 cookie 拿不到。

**抖音**：没有可用的官方字幕 API；公开路子只有两条——① 本地 ASR（faster-whisper，需 GPU 才实用）；② 第三方付费 API（稳定性与合规都不保证）。不建议为抖音单独引框架。

## 四、图片多页方案（小红书轮播）

- 现状：截图 → `read_image` 已可用（今天读 3 篇图片帖即此路）。
- 真正卡点：轮播一次只挂当前页，`document.images` 混入信息流推荐图，取不到第 2–6 张。
- 可选方案：
  1. **脚本点击「下一张」+ 逐页截图**（Playwright/bsk 均可，约 30–50 行）；
  2. **读 swiper 的原图列表**：滑动触发懒加载后，取 `.swiper-slide img` 的 `src`（同样几十行）；
  3. 引 OCR 框架（PaddleOCR 等）——**不解决多页问题**，只是把 read_image 换掉，没必要。
- 判断：**不值得引框架，脚本层几十行可解**；优先级低于当前调研本身。

## 五、结论

1. **值得引的只有两个资料库**：`blader/humanizer`（英文 26 patterns，结构层最全）与 `stop-slop-zh`（中文标点/结构禁令，补了冒号与双引号两个盲点）。其余高 star 仓库要么是「改写工具」不是「规则集」，要么 README 没取到，不能作证据。
2. **不值得引的技术**：视频文案不需要引 B站下载器框架——我们只要字幕文本，`bilibili-api` 一个库足够；抖音直接走 faster-whisper 兜底。
3. **图片多页不值得引框架**，脚本几十行解决。

**明确建议**：GitHub 这条线**值得常态化，但只做「资料库仓清单」而非每次全量搜**——维护一份 10 个以内的规则仓清单（humanizer、stop-slop-zh 为核心，其余观察），每季度看一次 push；技术方案类按需查，不建长期跟踪。
