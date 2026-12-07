# 项目级 prompt 覆盖只读扫描（first_chapter_draft）

只读：未启动应用、未改任何配置、未删文件。目的：确认「恢复默认」会不会连带删掉主人的项目级覆盖。

## 一、扫描范围与方法

- 覆盖存储位置（代码判据）：项目级 = `<projectPath>/.ai-novel/prompts/<key>.<lang>.json`（`src/services/prompt-catalog.ts:384`／`:499`）；全局级 = `<VELA_HOME>/prompts/*.json`（`electron/services/user-prompt-store.ts:14/46`）。
- 扫描根：`C:\develop\workspace\AI-writer`（深度 3，跳过 `node_modules/.git/.runtime`）＋ `recent-projects.json` 的全部条目；命中 `.ai-novel` 即视为项目，共 **10 个项目**。
- 判定文件：`first_chapter_draft.zh-CN.json`（本轮唯一相关模板）。

## 二、结果

**项目级提示词覆盖文件总数：32 个，分布在 6 个项目**；其中 `first_chapter_draft` 的项目级覆盖命中 **4 个项目**：

| 项目名 | projectId | 字节 | sha16 |
|---|---|---|---|
| 师父派我来除魔，幕后真凶竟是小师妹 | `3445472d-5fb6-4d1a-9963-0369a9e12775` | 6,298 | `96e3069b0b9b8a75` |
| 师父派我来除魔，幕后真凶竟是小师妹_bak | `3445472d-5fb6-4d1a-9963-0369a9e12775`（与上同 id，是副本目录） | 6,298 | `96e3069b0b9b8a75` |
| 如果我的能力是每天第一句谎言都会成真（归档） | `bd66f91e-945d-49e6-93b3-5827ea19aae3` | 6,389 | `ec4d61041f550706` |
| 每天第一句谎话都会成真（归档） | `88521b7d-2c2b-4a41-a76e-e471f7054513` | 3,635 | `79e98085f04bd7b3` |

**四个实机项目（1130／1204／1206／干净基线）的 `.ai-novel/prompts` 目录存在但文件数均为 0**：

```
收破烂…（实机-1130）: exists=True files=0
收破烂…（实机-1204）: exists=True files=0
收破烂…（实机-1206）: exists=True files=0
默认配置-基线-1206: exists=True files=0
```

## 三、只读导出（回滚依据）

落点：`C:\develop\workspace\AI-writer\develop\.runtime\override-backup-20261206\project-level\`，共 4 个文件，每条内含 `projectPath`／`projectId`／`projectName`／`bytes`／`sha256`／`content`：

```
师父派我来除魔，幕后真凶竟是小师妹__3445472d__first_chapter_draft.zh-CN.json
师父派我来除魔，幕后真凶竟是小师妹_bak__3445472d__first_chapter_draft.zh-CN.json
如果我的能力是每天第一句谎言都会成真__bd66f91e__first_chapter_draft.zh-CN.json
每天第一句谎话都会成真__88521b7d__first_chapter_draft.zh-CN.json
```

## 四、结论：会不会连带删掉项目级覆盖？

**取决于「恢复默认」时打开的是哪个项目**——代码只删**当前会话所属项目**的项目级覆盖：

`src/components/settings/PromptSettings.tsx:419-431`（`handleReset`）
```ts
const operationSession = projectSession
if (operationSession) {
  if (!isProjectSessionCurrent(operationSession)) return
  const projectDeleted = await deleteProjectCustomPrompt(operationSession, builtinTemplate.key, writingLanguage)
  ...
}
const globalDeleted = await deleteCustomPrompt(builtinTemplate.key, writingLanguage)
```

因此：

- **在干净基线项目（或不开项目）里点「恢复默认」→ 不会删任何项目级覆盖**：那四个实机项目的 `prompts` 目录都是 0 文件，删无可删；4 个老/归档项目的覆盖不受影响（不是当前会话）。
- **若在「师父派我来除魔…」「如果我的能力…」「每天第一句谎话…」这些项目打开时点** → 会删掉该项目的项目级 `first_chapter_draft` 覆盖（且这一步**不可撤销**，除非用本件第三段的导出恢复）。

建议操作面：先把干净基线项目打开再点，或干脆不打开任何项目再点。已导出的 4 份是这 4 个项目的唯一回滚依据。

## 五、边界

只读：未启动应用、未改码、未 commit、未改任何项目文件。导出件在 `.runtime`（gitignored）。
