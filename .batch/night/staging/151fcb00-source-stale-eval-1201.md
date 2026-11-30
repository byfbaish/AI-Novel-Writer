# 方案评估 · 上游定稿改正文后下游草稿永久失配（卡 `151fcb00`）

- 评估人：项目总负责人（AI writer项目组）· 2026-12-01
- 对象：`GENERATION_DRAFT_SOURCE_STALE` 死循环（实机 `live-run-1130` 第 6 章卡住）
- 状态：**只评估、未改码**；产品行为部分待产品经理过一遍，再报 admin 转主人裁定
- 本轮授权：只读取证 ＋ 写评估件（不改 `src/`、`electron/`，不提交，不碰实机工程）

## 1 问题与可核证据

**一句话**：草稿的依赖哈希在建行时写死一次，上游正文后来被原地改写，下游那一行仍记着旧哈希；此后任何再往下写的章节，commit 时沿链校验必失败，且 UI 现有的所有「确认」都不改哈希，所以是死循环而非一次失败。

| 事实 | 证据（文件:行） |
|---|---|
| 抛错点，在 `DraftRepository.create` 事务内 | `electron/repositories/draft-repository.ts:325` `throw new Error('GENERATION_DRAFT_SOURCE_STALE')` |
| 依赖只在 INSERT 写一次，全仓无 UPDATE | 同文件 `:315-346`（`INSERT INTO drafts … source_dependencies`）；`grep -rn "UPDATE drafts SET source_dependencies"` 0 命中 |
| 校验＝逐条直接依赖 ＋ 沿链向上 walk | `:249-257`（`dependenciesAreCurrent` → `dependencyIsCurrent` `:174-190` ＋ `dependencyLineageIsCurrent` `:192-247`） |
| 冻结的依赖来自 run 绑定时抓的源引用，不是提交时现读 | `electron/services/generation-draft-effects.ts:151-165`（`run.binding.sourceRefs.flatMap(...)`）；绑定重建在 `main-generation-owner.ts:724-744`（不一致即 `GENERATION_SOURCE_CHANGED`） |
| 上游「改后重新定稿」原地改同一条 content | `electron/repositories/finalization-repository.ts:318` `UPDATE contents SET body = ? WHERE id = ?`；随后 `:347` 写 `finalization_outbox`（`content_revision` 递增） |
| 修稿合并也是原地改 | `electron/repositories/revision-repository.ts:364` 同形 UPDATE |
| 「确认无需改动」只写投影记账，与 commit 校验两条路 | `electron/repositories/summary-repository.ts:592-610`（只 INSERT `chapter_staleness_acknowledgements`）；UI 侧 `src/components/panels/sidebar/use-chapter-staleness.ts` |
| 报错原文直抛给作者 | `generation:commit-draft` 注册于 `electron/controllers/generation-controller.ts:278`；`draft-repository.ts:322-323` 注释已记录「中文 message 会被 IPC 网关压成 `GENERATION_REQUEST_FAILED:Error`」 |

**实际失配（实机库读数，取自卡面）**：draft 4 正文已换新，`draft 5` 冻结的仍是旧哈希 `528444…` → 5 的血缘 false → 第 6 章每次重生成都过不了；点「确认继续已选正文」也不落库（`drafts` 仍只有 1–5 章）。正文没丢，留在 `recovery_candidates` 的 pending 候选里。

**既有测试已把这条行为固定为「有意设计」**（不是顺手写的）：`electron/repositories/__tests__/draft-source-dependency.test.ts:277`「keeps a saved downstream draft but marks it stale when finalized prose changes」、`:232`「rejects an in-flight save after the frozen finalized source is replaced」、`:142`「marks transitive dependents stale and rejects extending a stale lineage」。

## 2 三条候选（做法 / 好处 / 代价与风险）

### (a) 上游变更时对下游做依赖 rebase
- **做法**：在 `finalization-repository.ts:318` 与 `revision-repository.ts:364` 两个原地改正文的出口，事务内把所有 `source_dependencies` 指向该 draft 的下游行，按新哈希重写（并可递归到更深层）。
- **好处**：作者无感，第 6 章立刻能落稿；不动 UI、不加决策点。
- **代价与风险**：
  1. **语义上是「改写出处」**：下游正文其实是用旧上游写的，rebase 等于向系统宣称「它是据新上游写的」。此后 `draftsStale` 徽标、`dependenciesStale` 一律转绿，**作者再也看不到「这一章的依据变了」**。
  2. 与上述三条既有测试直接冲突——它们断言的正是「下游保留、但标记 stale」。要做就得按产品决定改测试意图，属于「改产品意图」，必须主人点头，不能为通过测试而改。
  3. 递归 rebase 的终止与环状依赖已有防护（`:180` 用例），但深链上的批量 UPDATE 需要一个明确上限，否则一次定稿可能扫全工程。
- **影响面**：`finalization-repository.ts`、`revision-repository.ts`、`draft-repository.ts`（可能加一个 `rebaseDependents` 静态方法）＋ 3–5 条既有测试的意图调整。

### (b) 把 `chapter_staleness_acknowledgements` 纳入 commit 判定
- **做法**：`dependencyIsCurrent` 失败时，若该上游章在**当前世代**已有作者确认（`acknowledged_generation >= 最新变更代`），视为放行。
- **好处**：复用作者已经做过的那次明示（「确认无需改动（记理由）」），语义上不是静默改写，而是「作者已知情并接受」；`reason` 有落库、可审计。
- **代价与风险**：
  1. 两条路的粒度不同：ack 是**按章节**记「连续性投影无需更新」，commit 校验是**按正文哈希**判「这段文字是否据当前上游写出」。把前者当后者用，等于把「我知道上游变了」当成「我用新上游写过了」——中间差的正是正文。
  2. ack 随世代失效（`summary-repository.ts:592` 注释：之后任何一章再退回，generation 变，确认自动失效），会让「放行」变成时灵时不灵，作者更难理解。
  3. 需要 UI 明确区分「放行的是提交，不是内容正确性」，否则是新的误解源。
- **影响面**：`draft-repository.ts` 依赖判定、`summary-repository.ts` 读取口、commit 路径的 UI 提示；不涉迁移（表已存在）。

### (c) 报错改白名单码 ＋ 给作者可执行的「重建下游」入口（推荐先做这一步）
- **做法**：①`GENERATION_DRAFT_SOURCE_STALE` 保持白名单码不变（它已是码），在渲染层把它翻成一段可执行指引：哪一章的上游变了、变了哪一章、下一步点哪里；②批次横幅不再说「从第 6 章重新发起本批」（必然再失败），改为「第 4 章在定稿后被改过，第 5 章起的依据已失效」＋两个出口：`重建下游（重新生成第 5 章起）` 或 `保留现有正文（标记为以旧版上游为准）`；③「重建」走真实链路：以当前上游重建绑定 → 重新生成 → 落新 version，旧稿留在历史，不删。
- **好处**：不撒谎、不丢正文、作者有路可走；不需要改既有 stale 语义，三条测试原样保留；可先落地止血，把 (a)/(b) 留作后续产品决策。
- **代价与风险**：重建要花 token 与时间（第 5 章起逐章重生成）；「标记为以旧版上游为准」这项**仍然是产品决定**（它等价于一次显式、可见、可审计的豁免），需要主人点头，否则只给「重建」一个出口。
- **影响面**：`draft-repository.ts`（如加豁免参数）、`generation-controller.ts`（错误透传/映射）、`AIOutputPanel`／批次横幅文案、`use-chapter-staleness.ts`；新增一个「重建下游」动作入口（IPC 或复用现有 batch 起点）。

## 3 互斥性与组合

- (a) 与 (b) 互斥：一个改写哈希、一个绕过哈希，同时做会让「stale 到底还存不存在」无法回答。
- (c) 与 (a)/(b) 不互斥：(c) 是止血与出口，先落地不影响之后选 (a) 或 (b)。
- **推荐顺序**：先 (c) 止血（不含「豁免」那一半，只给「重建下游」），把 (a)/(b) 作为主人要裁的产品方向；若主人选「作者明示可放行」，再按 (b) 的最小形态做（只放行、不静默、UI 显示「以旧版上游为准」）。

## 4 影响面汇总

| 面 | 内容 | 量级 |
|---|---|---|
| 代码 | 仓储 2–3 个文件；控制器 1 个；渲染层 2–3 个组件/文案 | 小（c）／中（a、b） |
| 数据 | 无迁移（表与列都在）；(a) 需批量 UPDATE，须设上限与事务 | 无迁移 |
| 测试 | (c)：新增 1 条回归（上游变→下游能提交或被告知重建），既有 10 条不动；(a)：3–5 条意图调整 | (c) 最小 |
| 作者可见行为 | 报错文案、批次横幅、陈腐徽标口径 | 产品决定 |
| 实机 | 修复后需在**临时工程**复现一次，`live-run-1130` 库与界面一律不碰 | 待派 |

## 5 待主人裁定（产品行为，不是技术选型）

1. **依赖哈希的语义**：它是「这段正文是据这份上游写的」（⇒ 只能重建或显式豁免），还是「只防同一次生成中途上游被改」（⇒ 历史行可 rebase）？这一条决定 (a) 能不能做。
2. **作者明示能否放行提交**：作者点过「确认无需改动（记理由）」后，是否允许下游落稿？若允许，是否要在正文页长期显示「以旧版上游为准」。
3. **重建下游的花费是否可接受**：重建 = 第 5 章起逐章重生成（token 与时间）；是否限定「只重建直接受影响章节」还是「整条下游」。

## 6 交付与派工（待裁定后执行）

- 改码不派 developer（取证者兼自核会让独立验收失效）；人选只在「我本人落码」或「18:00 后转 WorkBuddy」中定，排队期调度由我下、报 admin 一行备案。
- 不删断言、不改产品意图迁就测试；回归测试按第 1 节场景构造（上游定稿 → 原地改正文 → 下游能提交或被明确引导重建）。
- 边界：只改 `C:\develop\workspace\AI-writer\develop` 的代码与测试，本地提交不 push；`live-run-1130` 的库与界面不碰，验证用临时工程。

---

## 7 产品经理过审（2026-12-01，已回）

- **本卡只做 (c)，且只做「重建下游」那一半**；「标记为以旧版上游为准」不做——它是一次显式豁免，应由主人裁定，不塞进 bug 卡顺手定。
- **(a) 反对**：静默把下游标成「据新上游写出」＝系统对作者谎报出处；徽标从此不再报问题，作者永远没机会知道依据变了。与 11-28 定的「删定稿必须等同退回草稿」同一原则：默认路径不许悄悄做不可逆的事。
- **(b) 仅作候选**：只在主人要「显式豁免」时作为最小形态，不进本卡。
- **第四条路（根治，独立立项）**：定稿正文再改应出新 version，依赖指向具体 version，而非同 `draft_id` 原地改；要动编辑通道与历史数据，不能塞进 bug 卡。
- **徽标口径**：选 (c) 时徽标继续显示「依据已变」，直到重建完成才转正常；若将来保留「保留现有正文」出口，徽标须长期提示并写明「以旧版第 4 章为准」。
- **作者可见文案（PM 给定，勿改写）**：「第 4 章定稿后又改过，第 5 章起是按旧版写的。点『重建第 5 章起』可以照新版重写，现有正文留在历史里，不会丢。」

**据此修订推荐**：本卡 =(c) 的重建出口（不含豁免）；(a)(b) 与「定稿改正文出新 version」一并交主人裁方向。待裁定点第 1、2 条仍由主人定，第 3 条（重建花费）不变。
