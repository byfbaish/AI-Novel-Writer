# 操作卡 · 临时关掉 `first_chapter_draft` 全局覆盖（只写不执行）

> 用途：S1 需要一份「零 override」的真机 trace。本卡只动**一份**模板覆盖，不动目录结构、不换 userData、不改码、不删其余 19 份覆盖与 3 份 `.bak`。
> **本卡不执行**：等主人点头后，由主人自己照着点，或明示授权我们执行。执行前请先读完 §0 与 §2 的影响说明。
> 报告：写进 `.batch\night\staging\prompt-trace-clean-20261206.md`；本卡自身不产出基线结论。

## §0 前提（三条全成立才开工）

| 项 | 校验命令（PowerShell） | 期望输出 |
|---|---|---|
| 应用未运行 | `(Get-Process electron -ErrorAction SilentlyContinue \| Measure-Object).Count` | `0` |
| 目标文件在 | `Test-Path "$env:USERPROFILE\.vela\prompts\first_chapter_draft.zh-CN.json"` | `True` |
| 目录内 23 份 | `(Get-ChildItem "$env:USERPROFILE\.vela\prompts" -File \| Measure-Object).Count` | `23` |

目标文件现值（已实测）：**6,098 B／mtime 2026-10-09 04:22:56／sha16 `87c4ea9f52204d19`**。

## §1 备份（写：复制一份到工作区外）

1) 建备份目录并复制：

```powershell
$dst = "C:\develop\workspace\AI-writer\develop\.runtime\override-backup-20261206"
New-Item -ItemType Directory -Force -Path $dst | Out-Null
Copy-Item "$env:USERPROFILE\.vela\prompts\first_chapter_draft.zh-CN.json" "$dst\first_chapter_draft.zh-CN.json"
```

2) 校验备份与原文件一致（**两个 sha16 必须相同**）：

```powershell
(Get-FileHash "$dst\first_chapter_draft.zh-CN.json" -Algorithm SHA256).Hash.Substring(0,16).ToLower()
(Get-FileHash "$env:USERPROFILE\.vela\prompts\first_chapter_draft.zh-CN.json" -Algorithm SHA256).Hash.Substring(0,16).ToLower()
```

期望：两行都是 `87c4ea9f52204d19`。

3) 落全目录清单＋mtime（只读，给回滚对账用）：

```powershell
Get-ChildItem "$env:USERPROFILE\.vela\prompts" -File | Select-Object Name,Length,LastWriteTime |
  Sort-Object Name | Format-Table -AutoSize |
  Out-File -Encoding utf8 "C:\develop\workspace\AI-writer\develop\.batch\night\staging\override-dir-snapshot-20261206.txt"
(Get-Content "C:\develop\workspace\AI-writer\develop\.batch\night\staging\override-dir-snapshot-20261206.txt").Count
```

期望：文件行数 > 23（含表头与空行）；清单里能看到 `first_chapter_draft.zh-CN.json 6098 2026/10/9 4:22:56`。

## §2 点哪里（界面操作）

**路径**：设置 →「提示词模板」页签（`src/components/settings/SettingsModal.tsx:68`，渲染在 `:174`）→ 列表里的 `first_chapter_draft` 行（中文名「第一章草稿／首章正文生成」类）→ 点该行的**「恢复默认」**按钮（`src/components/settings/PromptSettings.tsx:416-438`）。

**这一步会删掉两份覆盖**（代码 `:424` 删项目级、`:432` 删全局级）——这是**唯一需要提前确认的影响**：
- 如果当前打开的项目对该模板有**项目级**覆盖，也会一起被删，且项目级覆盖没有文件备份可恢复（它不在 `~/.vela/prompts/`）。
- **规避**：先在**新建的默认配置项目**里点这个按钮（该项目本就没有项目级覆盖），或先确认当前项目没有对该模板的项目级自定义。

点完校验（文件应消失，目录应变成 22 份）：

```powershell
Test-Path "$env:USERPROFILE\.vela\prompts\first_chapter_draft.zh-CN.json"      # 期望 False
(Get-ChildItem "$env:USERPROFILE\.vela\prompts" -File | Measure-Object).Count   # 期望 22
```

**红线（必须先读）**：**必须在「默认配置-基线-1206」项目里点，或者干脆不打开任何项目时点。** 「恢复默认」只删**当前会话所属项目**的项目级覆盖（`PromptSettings.tsx:419-431`）；四个实机项目（1130／1204／1206／干净基线）的项目级目录均为 0 文件，删无可删。**绝不要**在 `师父派我来除魔…`、`如果我的能力是每天第一句谎言都会成真`、`每天第一句谎话都会成真` 这三个项目里点——它们各有 `first_chapter_draft` 的项目级覆盖（共 4 个文件，含一个 `_bak` 副本目录），删了不可撤销；误删只能用 `.runtime/override-backup-20261206/project-level/` 下对应 json 回滚（4 份，含 `projectPath`／`projectId`／`bytes`／`sha256`／`content`），写回后 sha16 必须与导出值一致。

## §3 跑一次第 1 章

| 项 | 要求 | 校验命令 | 期望 |
|---|---|---|---|
| 模型档 | `group/ai-novel`（`http://127.0.0.1:3425/v1`），**禁 `group/deepseek`** | 界面模型下拉 | 显示 `group/ai-novel` |
| 单实例 | 只开一个应用实例 | `(Get-Process electron -ErrorAction SilentlyContinue \| Measure-Object).Count` | 跑之前 `>0` 且只有一套；跑完 `0` |
| 生成 | 只生成第 1 章，不许脚本改正文 | —— | 草稿箱出现新草稿 v1 |
| 收尾 | 退出应用 | `(Get-Process electron -ErrorAction SilentlyContinue \| Measure-Object).Count` | `0` |

## §4 验什么（trace 到手后跑）

设 `$t` 为 trace 绝对路径（`…\debug\prompt-trace\<时间戳>-正文-ch1-<run>.md`）。

**(a) 5 个 override 标记必须全 0**：

```powershell
python -c "s=open(r'$t',encoding='utf-8').read();
marks=['【番茄平台硬指标','【正文生成约束｜去AI腔','【用户自定义创作指导】','override-taskGuidance','override-content','override-systemRole'];
[print(m, s.count(m)) for m in marks]"
```

期望：六行**全部 `0`**。

**(b) builtin 五块仍齐**（不能因为「没注入」而变空）：

```powershell
python -c "s=open(r'$t',encoding='utf-8').read();
[print(m, s.count(m)) for m in ['【叙述语域】','【AI 味硬规则】','【文风适用边界】','【具体生成要求】','【AI 味反制']]"
```

期望：`【叙述语域】` ≥1（正常 2）／`【AI 味硬规则】` ≥1（正常 2）／`【文风适用边界】` ≥1／`【具体生成要求】` ≥1／`【AI 味反制` ≥1。

**(c) trace 四元组**：绝对路径／字节／行数／sha16，加 run id：

```powershell
$i=Get-Item $t; "$($i.Length)B"; (Get-Content $t).Count
(Get-FileHash $t -Algorithm SHA256).Hash.Substring(0,16).ToLower()
Select-String -Path $t -Pattern 'run|runId' | Select-Object -First 3
```

## §5 回滚（无论成败都做）

```powershell
Copy-Item "C:\develop\workspace\AI-writer\develop\.runtime\override-backup-20261206\first_chapter_draft.zh-CN.json" "$env:USERPROFILE\.vela\prompts\first_chapter_draft.zh-CN.json" -Force
(Get-FileHash "$env:USERPROFILE\.vela\prompts\first_chapter_draft.zh-CN.json" -Algorithm SHA256).Hash.Substring(0,16).ToLower()
(Get-ChildItem "$env:USERPROFILE\.vela\prompts" -File | Measure-Object).Count
```

期望：sha16 回到 **`87c4ea9f52204d19`**；文件数回到 **23**。

**若误点导致项目级覆盖被删**：用 `.runtime/override-backup-20261206/project-level/` 下对应 json 写回 `<projectPath>/.ai-novel/prompts/first_chapter_draft.<lang>.json`，写完核 sha16 与导出值一致（四份导出值：`96e3069b0b9b8a75`／`ec4d61041f550706`／`79e98085f04bd7b3`，`_bak` 副本与 `3445472d…` 同值）。

回滚核不过 ⇒ 当场判 S1 失败并报 admin，不继续下一轮。

## §6 边界

- 只动 `first_chapter_draft.zh-CN.json` 这一份；其余 19 份覆盖与 3 份 `.bak` 一律不碰。
- 不改目录名、不换 `userData`、不改 `config.json`／`models.json`、不改码、不 commit、不 push。
- 生成只能是「点界面 → 看新稿」；禁止脚本改正文。
- **本卡不执行**：等主人点头（他自己点，或明示授权我们做）。
