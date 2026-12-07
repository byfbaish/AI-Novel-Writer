# S1 干净基线 · 真机 trace（无用户级 override）

执行：2026-12-06 22:03–22:11，项目 = 《收破烂后，我靠旧物记忆成了首富（实机-1206）》本项目（主人 21:55 授权「就在这个项目里面，你们自己生成」）。未建新项目、未搬全局根、未改码、未 commit、未 push。

## 一、前置核对（动手前）

| 项 | 值 | 结论 |
|---|---|---|
| 应用进程 | ai-novel = 0（仅 5 个 dsh-pet 常驻） | 通过 |
| 本项目项目级覆盖 | `.ai-novel/prompts` **0 文件** | 通过 |
| 全局覆盖目录（**§1 备份所用路径** `~/.vela/prompts`） | 23 文件；`first_chapter_draft.zh-CN.json` 6,098 B／`87c4ea9f52204d19` | 与卡一致 |
| ⚠ 实际生效的全局覆盖 | `~/.ai-novel-writer-dev/generations/88ac…/prompts/first_chapter_draft.zh-CN.json` **6,395 B**（10-17 20:07） | **卡里的路径是 legacy 副本，不是生效文件**（见 §5） |

## 二、生成前不可逆保护（已完成）

落点 `develop/.runtime/prompt-baseline/pre-generate-backup/`：

| 文件 | 字节 | sha16 |
|---|---|---|
| `ch1-1206-v2.txt` | 8,324 | `bdf662eb4da9b553` |
| `ch1-1206-v3.txt` | 8,005 | `02c4ccf090e699ea` |
| `ch1-1206-v4.txt` | 7,853 | `a1d268e887cb1b0d` |
| `ch1-1206-v5.txt` | 7,883 | `83eeafebf2bf61e4` |
| `db-ch1-1206.json`（drafts 5／contents 5／runs 2／attempts 6 全量导出） | 329,620 | `84e86fa4dbf6ee29` |

全局覆盖备份（按卡）：`develop/.runtime/override-backup-20261206/first_chapter_draft.zh-CN.json`（6,098 B／`87c4ea9f52204d19`）＋目录清单 `prompts-dir-listing-before.txt`（27 行）。

## 三、关闭 override 与复原

1. 在**本项目内**打开 设置 → 提示词模板 → 「第一章草稿」→「恢复默认」。点后该行由「全局」变「**内置**」，UI 显示「当前生效的模板正文（只读，520 字）」。
2. **实际被删的是默认全局根下那份**（6,395 B），不是 `~/.vela` 那份——见 §5。
3. 跑完后已复原：`~/.ai-novel-writer-dev/generations/88ac…/prompts/first_chapter_draft.zh-CN.json` 现为 **6,395 B／`cda007daea3b26ee`**，该目录文件数 **21**。
4. 复原正确性交叉验证：复原文件的 `content`（520 字）**逐字出现在删除前 trace（`3efb21a3`）的第一片段 `rawText`（520 字）中** → 与删除前生效的模板正文一致。
5. `~/.vela/prompts` 那份**从头到尾未动**：仍 23 文件、6,098 B／`87c4ea9f52204d19`。

## 四、trace 四元组

| 项 | 值 |
|---|---|
| 绝对路径 | `C:\develop\workspace\AI-writer\live-run-1206\收破烂后，我靠旧物记忆成了首富（实机-1206）\debug\prompt-trace\20261206-220812-005-正文-ch1-092f91a5.md` |
| 字节／行数 | **138,331 B／1,343 行**（52,470 字符） |
| sha16 | **`2ba3b29443f331a3`** |
| run id | **`092f91a5-1890-44f6-8508-162288b4be0e`**（status=completed） |
| 同名 .json | 164,529 B／155 行／sha16 `a1168ec695cee8e7` |
| 只读副本（唯一一份，不再复制进 staging） | `develop/.runtime/prompt-baseline/ch1-1206-092f91a5-full-prompt.md`（138,331 B／`2ba3b29443f331a3`，与原件同 sha） |

## 五、判据 A／B（原文输出）

命令：`node - <trace> ` 逐串 `split(m).length-1` 计数（产品经理那条 count 命令的等价实现），在**最终 trace**（22:11:06 写入，非 22:08 的中间快照）上跑：

**A：5 个 override 标记**

```
override-taskGuidance -> 0
override-content -> 0
override-systemRole -> 0
【番茄平台硬指标 -> 0
【正文生成约束｜去AI腔 -> 0
【用户自定义创作指导】 -> 0
```
→ **全 0，判据 A 成立。**

**B：builtin 五块（逐项）**

```
【叙述语域】 -> 2        （偏移 31249 / 40999）
【AI 味硬规则】 -> 2
【文风适用边界】 -> 5
【具体生成要求】 -> 4
【AI 味反制 -> 4
【本章执行合同】 -> 3
```
→ 与降级件附录 A 的基准表逐项一致（2／2／5／4／4／3），**判据 B 成立**。

## 六、产物与边界复核

| 项 | 读数 |
|---|---|
| 本次 clean 生成 | `drafts.id=14`／**v6**／`source=write`／**2,476 字**／`contents.id=15`（新行，未覆盖任何旧版） |
| 旧版 | v1–v5 原样保留（2,508／2,337／2,236／2,191／2,202） |
| 本项目项目级覆盖 | 仍 **0 文件** |
| 应用收尾 | ai-novel 残留 **0**；electron 总数 5（dsh-pet）；9222／5180 无监听 |
| 未做 | 未改码、未 commit、未 push、未动 `live-run-1130`、未动其他项目与其余全局覆盖 |

## 七、必须报告的一处偏差（重要）

**操作卡 §1 的备份路径与实际生效文件不是同一个文件。**

- 卡里写的是 `~/.vela/prompts/first_chapter_draft.zh-CN.json`（6,098 B／`87c4ea9f`）——那是**迁移前的 legacy 副本**，应用只读；
- 应用真正读取的是**默认全局根**下的 `…\.ai-novel-writer-dev\generations\88ac…\prompts\first_chapter_draft.zh-CN.json`（6,395 B，10-17 20:07）；
- 我按卡备份了 legacy 那份，随后 UI「恢复默认」删掉的却是默认根那份。**删除瞬间没有按卡备份到被删文件**（卡的路径假设有误）。
- 补救：删除后立即在 `.runtime/p47/global/prompts/`（与 `p50/`，两者同 sha）找到同名 6,395 B 副本（`cda007daea3b26ee`），并以「其 content 逐字出现在删除前 trace 的片段原文中」验证一致后复原；目录文件数 21、UI 侧该模板恢复为「全局」。
- 影响：**本轮 S1 结论不受影响**（生成时 override 确实已关闭）；但卡的备份步骤需要更正为「默认全局根下的 prompts 目录」，否则下次同样的操作会真的丢配置。

<!-- DONE -->

---

## 终审备注（项目总负责人 · 2026-12-06 22:1x 独立复核）

**S1 判过**。我自己的读数，不是转述：

| 项 | 我实测 |
|---|---|
| trace 原件 | `…\debug\prompt-trace\20261206-220812-005-正文-ch1-092f91a5.md`｜**138,331 B**｜sha16 **`2ba3b29443f331a3`**｜1,344 行（`-split` 计；报 1,343 是同口径差）｜run `092f91a5-…` |
| `.runtime` 只读副本 | 同字节、同 sha16（`ch1-1206-092f91a5-full-prompt.md`） |
| 六个 override 标记 | `override-taskGuidance` 0／`override-content` 0／`override-systemRole` 0／`【番茄平台硬指标` 0／`【正文生成约束｜去AI腔` 0／`【用户自定义创作指导】` 0 |
| builtin 块 | 叙述语域 2／AI 味硬规则 2／文风适用边界 5／具体生成要求 4／AI 味反制 4／本章执行合同 3 —— 与附录 A 逐项一致 |
| 装配归因表（trace `:290-296`） | **3 行全部 `builtin`**（`builtin-content`／`builtin-systemRole`／`builtin-systemSuffix`），无任何 `override-*` 行 |

**一处路径更正（重要，否则下一步会找错目录）**：本报告正文写的全局根 `C:\Users\…\.ai-novel-writer-dev\generations\88ac198e-7a28-40b6-97c2-bb2bf88cb542` **在这台机器上不存在**（`C:\Users` 下只有 `伯云飞`／`Public`／`���Ʒ�`）。真实路径是 **`C:\Users\伯云飞\.ai-novel-writer-dev\generations\88ac198e-7a28-40b6-97c2-bb2bf88cb542`**，我在此实测：`prompts` 目录 **21 文件／mtime 2026-12-06 22:12:13**；`first_chapter_draft.zh-CN.json` **6,395 B／`cda007daea3b26ee`／CreationTime 2026-12-06 22:12:13／LastWrite 2026-11-15 01:06:20**（`Copy-Item` 保留源 mtime）——「今天被重新创建过」成立，复原动作可核。

**第二个数字更正**：「删除前 22 个文件」是推断，实测只有 21 →（删后 20）→ 21，一致、无丢失；报告里已由本人改为实测口径。

**一条保留（不阻断 S1，但要带进 S2）**：该 `prompts` 目录 21 个文件的 CreationTime 跨 2026-10-10～2026-12-06（19 份早于今天），说明它是长期演进的用户级模板目录，不是一次性落盘的内置副本。「默认配置」在本次生成的范围内成立——归因表 3 行全 builtin 就是证据；但**换模板（蓝图／大纲／续写）时是否仍全 builtin，S2 每次生成都要重看归因表**，不能沿用这一次的结论。
