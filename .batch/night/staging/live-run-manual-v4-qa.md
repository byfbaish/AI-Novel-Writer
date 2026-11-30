结论：**可开跑**（前提仍是补丁未装这条主人决定项——手册对补丁状态的描述属实、复核命令有效；§2-10 人工项须开跑前实做一次）｜ v4 只核上轮未闭的 ③⑤＋回归防护，未重跑全表 ｜ 签：QA（独立复跑，未采信自报）

被验件：`.batch/night/reports/live-run-manual-1129.md` ／ 15,857 B ／ 141 行 ／ sha16 `953bbe6edc8de928` ／ commit `4f7c58858`（21:16:37，未 push、未 merge、补丁未装——核过）。
对照起点：v3 = `b08ee289c`（sha16 `ddfc4af562110827`）。
跑的树：主树 `exp/mainline-1119` @ `4f7c58858`；卡分支 `card/2b48974e-s1abf` @ `f88f1da4c`（porcelain 0）。只读。

## ① 判据③（上轮未闭）→ PASS

手册第 49 行现已写明：「**`verdict_covered` 必须带 `--phrases ../develop/.runtime/res-eval/phrases.v1.json` 才是 `20/49`；不带词表会掉到 `covered=15/49`、`verdict_covered=3/49`——那是没带表，不是器件坏了**」。表行命令本身未变（仍带 `--phrases`），6b 行未变。

两条命令实跑（卡分支，同一语料 `../develop/.runtime/res-eval/blind-eval-v1.md`）：

```
带 --phrases：EXIT=0  covered=30/49  verdict_covered=20/49  total clauses=875 short=80 (9.1%)
不带 --phrases：EXIT=0  covered=15/49  verdict_covered=3/49   （同处输出 H: disabled (no phrase table)）
```

实测与手册写的四个数逐字一致：带=30/49＋20/49，不带=15/49＋3/49。且不带时 `H: disabled (no phrase table)` 确实打印出来——手册「不是器件坏了」的说法有据。

## ② 判据⑤（上轮未闭）→ PASS

- 手册第 74 行已改 `确认生成（N/5）`，并注依据 `ArchitectureConfirmDialog.tsx:1081`＋「`ARCH_STEP_COUNT` 取本地 `ARCH_FILES` 的 5 项，见 `:43-59`、`ProjectTree.tsx:416` 注释亦写 x/5」。
- 源码核对（我自己读，不用自报）：`:1081` 实际渲染 `确认生成（${selectedSteps.length}/${ARCH_STEP_COUNT}）`；`:43-57` 的本地 `ARCH_FILES` 恰 5 项（premise/characters/worldbuilding/plotStructure/synopsis）；`:59 const ARCH_STEP_COUNT = ARCH_FILES.length` ⇒ 最大 `5/5`，与手册一致。
- 全文 `grep -n "N/11"` → **0 命中**（`N11_HITS=0`）；`N/5` 命中 2 处（第 3 行版本行、第 74 行正文）。

## ③ 回归防护 → 干净

```
git diff --stat b08ee289c 4f7c58858
 .batch/night/reports/live-run-manual-1129.md | 6 +++---
 1 file changed, 3 insertions(+), 3 deletions(-)
```

`git diff -U0` 逐行看，只有 3 个 `@@` 块＝第 3 行（版本行 v3→v4）、第 49 行（§2-6 表行补 `--phrases` 口径）、第 74 行（§3 按钮名）。**没有**改到 §2 其他表行、8 个已抽查按钮名（新建项目/批量创作/AI 修稿/确认定稿/按单元生成情节大纲/打开已保存结果/草稿箱/定稿）、五节结构。

## 总判

**可开跑**（未闭项归零；上轮 6 红全部闭合）。仍挂两处非红项：补丁 `0.1.17-local.1` 未装（主人决定项，手册已写实并给出可命中的复核命令，装上后该命令应 ≥1）；§2-10 豆包客户端发「测试」30 秒回复是人工项，静态复跑证不了，开跑前须实做一次。

<!-- DONE -->
