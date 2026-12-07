执行方：QA

# CARD-1205 · AI 味三层闸门 · 三验判词（增量）

> 验收对象：分支 `card/ai-slop-gate` @ HEAD **`0ab1a5fe0`**（r3）；上一验 `ab4d31c19`
> 基线：`exp/mainline-1119` @ `376a633e5`
> 判据：`.batch/night/staging/ai-slop-gate-acceptance-1205.md`（主人 12-06 三条口径改判版，24,775B / 449 行 / md5 `f553eaab6a8c50b0a5254f5456f87f87`）
> 增量范围：只核 H2 / R14 / 键数 + 回归；其余 19 条沿用二验结论（`ab4d31c19` 与 `0ab1a5fe0` 之间只动 3 个文件、无代码逻辑变更）
> 日期：2026-12-06 01:2x｜授权：只读 ＋ 跑命令，未改码、未提交、未 push
> **结论：PASS。阻断级 22 / 22 全过；观察级 7 条全过；无剩余 FAIL。**

## 1. 前置

```
$ git rev-parse --short HEAD → 0ab1a5fe0
$ git log --oneline -2
0ab1a5fe0 docs(card): CARD-1205 回执 r3 入库（29 行白名单对齐 + R14 落回「碎了」+ 键数 17/19）
4bddcfe3a fix(ai-slop): CARD-1205 收尾——B3 反例落回「碎了」（R14 二验）＋ 文档同步
$ git show --stat 4bddcfe3a
 .batch/night/cards/CARD-1205-ai-slop-gate-impl.md    | 2 +-
 .batch/night/staging/design-ai-slop-gate-20261205.md | 2 +-
 src/shared/ai-slop-rules.ts                          | 2 +-
 3 files changed, 3 insertions(+), 3 deletions(-)
```

`4bddcfe3a` 只改文案（B3 反例三处同步），无逻辑变更 ⇒ 二验对 A–H 其余条目的结论继续有效。

## 2. H2 · 删除行白名单 ✅ PASS

**净删除口径（我本人在最终差异上逐行取）**：

```
$ git diff 376a633e5 0ab1a5fe0 --numstat        → 19 files, add=2857, del=8
$ git diff 376a633e5 0ab1a5fe0 -U0 -- src electron | Select-String '^-' | ? { $_.Line -notmatch '^---' } | Measure
→ 8 行
```
8 行分布：`generate-draft.command.ts` 4、`review-chapter.command.ts` 1、`review-revision-command.ts` 1、
`review-revision-runtime.test.ts` 1、`batch-chapter-workflow.test.ts` 1。

**逐行对白名单**（r3 回执 §一 的 29 条 + §一.C 的 3 条，用行首 28 字符做包含匹配）：

```
cover=True : generateDraftOptions: [] as
cover=True : function setup(responses: Re
cover=True : ${PROSE_REGISTER_BLOCK_ZH}【文
cover=True : ${PROSE_REGISTER_BLOCK_EN}[W
cover=True : injectProseRegisterIntoIniti
cover=True : // D18-C3 · 照抄体检（产出层，只报不拦；20
cover=True : return ipc.invokeWithProject      ← 二验漏的 review-chapter 那行，已补（r3 §一 第 5 条）
cover=True : return ipc.invokeWithProject      ← 二验漏的 review-revision 那行，已补（第 6 条）
```

二验漏的 3 行（含 `function setup` 第 7 条）全部补齐。**H2 PASS。**

**一处算术要订正（不影响判定）**：r3 回执写「全卡两笔 29 行」，实为按提交求和 **34 行**
（`53f00d470` 7 ＋ `139aea442` 2 ＋ `65420ed0e` 22 ＋ `4bddcfe3a` 3），29 漏了 `139aea442` 的 2 行
（在 `ai-slop-scan.ts` 内、被后续改写覆盖）。**净删除只有 8 行**，8 行全被白名单覆盖，所以判过；
台账若要记「删除行数」，建议记净 8 行，别记 29/32/34 这类逐笔求和——它们会把同一行算多次。

## 3. R14 · B3 反例 ✅ PASS

```
$ Select-String src/shared/ai-slop-rules.ts -Pattern "B3 万能量词"
B3 万能量词／占位：… 反例：「有种东西碎了」。
```

实测命中（这是二验缺的那一步）：

```
$ node --input-type=module -e "scanAiSlopHits('有种东西碎了。')"
[{"id":"B3-01","matched":"有种东西碎了"}]
$ node … "scanAiSlopHits('有种东西碎掉了。')"
[]
```

- 规则句反例与 `B3-01` 正则 `(有|那)种?东西(碎了|…)` **对齐**，规则不再抓不到自己的反例。
- 设计稿 `:145` 已同步：「B3-01 反例口径（2026-12-05 补，**12-06 订正**）…反例写作「有种东西**碎了**」」。
- 卡文 `:82` 同步并注明「原『有什么东西碎掉了』对 B3-01 为 0 命中」。
- 74 条扫描表未动（B1 用例 `sameSet:true` 仍绿）。

**PASS。**

## 4. 键数 17 / 19 ✅ PASS

| 位置 | 行/读数 |
|---|---|
| `src/shared/ai-slop-scan.ts:104-105` | 「写稿链 **17 键**…修稿链…**19 键**」 |
| `src/shared/ai-slop-scan.ts:126` | 「修稿链多传 revisionId/revisionIndex 时出 19 个键」 |
| `src/shared/__tests__/ai-slop-scan.test.ts:215` | 用例标题「修稿链在 17 键上多 revisionId / revisionIndex ⇒ 19 键」 |
| `design-ai-slop-gate-20261205.md:179` | 「写稿链 **17 键**…修稿链…」 |
| `ai-slop-gate-impl-report-1205-r3.md:106` | 「写稿链 17／修稿链 19」 |

`ai-slop-gate-impl-report-1205.md`（r2）里仍写「修稿链 18 键」，但 r3 已加指针（r2 按规矩保留历史、以 r3 为准），且 r2 是历史回执不是活文档 —— 不算未统一。卡文未写键数，无冲突可统一。
**PASS。**

## 5. 回归读数

```
$ pnpm test src/shared/__tests__/ai-slop-scan.test.ts electron/services/__tests__/ai-slop-scan-log.test.ts \
    src/services/workflows/commands/__tests__/generate-draft.command.test.ts \
    src/services/workflows/commands/__tests__/review-revision-runtime.test.ts \
    src/services/workflows/__tests__/batch-chapter-workflow.test.ts
 ✓ ai-slop-scan.test.ts (23 tests)
 ✓ ai-slop-scan-log.test.ts (7 tests)
 ✓ generate-draft.command.test.ts (271 tests)
 ✓ review-revision-runtime.test.ts (56 tests)
 ✓ batch-chapter-workflow.test.ts (29 tests)
 Test Files  5 passed (5)
      Tests  386 passed (386)
```

```
$ pnpm check:fast
[check:fast] typecheck ✓ 16.8s
doc links: checked 1487, broken 0
doc placement: 扫描 449 份 md，当前违规 0 条，基线内 0 条，新增 0 条
0 项不合规
[check:fast] 全部通过。
EXIT=0
```

```
$ git status --porcelain
 M AGENTS.md
 M scripts/doubao/doubao.mjs
?? .batch/night/staging/…（多份历史 staging 件，含本判词与判据）
?? bridge/
?? scripts/doubao/settle-by-artifact.mjs
?? scripts/doubao/verify-signal-delivery.mjs
?? .batch/night/staging/design-note-author-persona-20261205.md
```

- 两个 `M` 是别人原有的，未动；
- 新增未跟踪里 `bridge/`、两个 `scripts/doubao/*.mjs`、`design-note-author-persona-20261205.md`、`xixi/` **不属本卡**（本卡 r3 只碰 3 个文件），是按你说的「未跟踪 staging 件」之外的既有杂物；**本卡没有新增任何被跟踪文件之外的改动**。

## 6. 阻断级最终计数

| 档 | 条数 | 结果 |
|---|---|---|
| 阻断级 | 22 | **22 PASS / 0 FAIL** |
| 观察级 | 7 | 7 PASS |

- 二验唯一 FAIL（H2）已补齐；
- B3 反例（二验观察项）已修到能命中；
- 键数口径（二验观察项）已在代码/测试/设计稿/回执四处统一 17/19。

**可以合并。** 合并时注意二验判词里提过的一条：本卡有 `--no-verify` 提交（裁定 R17），按 R17 须 **squash 进主线**，别把原提交带进 `exp/mainline-1119` 历史。

## 7. 仍挂着的非阻断项（不拦）

1. 回执/r3 的删除行算术 29/32 与净 8 行不一致（§2 末），建议台账记净 8。
2. `A6` 观察项：规则块 B14 行里 `「又…又…又…」` 的引号可去掉，避免被当成原文引用（首验已提，未改，不影响判定）。
3. 测试标题仍用 `T7/T8/C2/C3` 而非判据 §0 的 `AI-SLOP` 前缀 —— 本轮靠整文件跑规避；下张卡要么补 marker 要么删约定。

<!-- DONE -->
