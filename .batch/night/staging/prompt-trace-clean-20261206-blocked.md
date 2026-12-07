# S1 干净基线 · 受阻记录（未产出 trace）

结论：**干净基线未建成**。搬家全局数据根后，应用停在启动闸门「启动尚未完成／外观偏好尚未安全加载」，`prepareGlobalRuntime()` 走 `runGlobalDataMigration → state !== 'ready'` 分支（`electron/main.ts:340-351`），因此工作台不加载、无法生成、无法取 trace。

## 已做的准备（都在新建目录，未动主人任何既有文件）

| 件 | 路径 | 状态 |
|---|---|---|
| 干净项目壳 | `C:\develop\workspace\AI-writer\live-run-clean-1206\默认配置-基线-1206` | 已建；`project.db` 清空全部正文派生表，保留 `blueprints=8`／`volumes=3`／`characters=7`；`drafts=0`、`contents=0`、`generation_runs=0`；`foreign_key_check` 空、`integrity_check=ok`；`projectId=62885cc7-9e40-4956-8833-899ab4838db4` |
| 干净全局根 A | `C:\develop\workspace\AI-writer\clean-root-1206` | 整根复制 + 删除全部 `prompts*` 目录（=无用户级覆盖），`recent-projects.json` 只留干净项目 |
| 干净全局根 B | `C:\develop\workspace\AI-writer\clean-root-b` | 完全空目录 |
| 空 legacy 源 | `C:\develop\workspace\AI-writer\clean-legacy-1206` | 空目录（放在目标根之外，避免 `GLOBAL_ROOT_INTERSECTION`） |

## 试过的五种组合（每次 50–60 秒，症状一致）

1. 新根 + 复制 `config.json`／`models.json`（不复制 `prompts/`）→ 启动闸门。
2. 同上 + 补回**空** `prompts/` 目录 → 同上。
3. 整根复制（含 `.migration`／`skins`），删掉 `prompts*` → 同上。
4. 删 `.migration` 让它重新迁移 → 同上（且新根始终没有生成 `.migration`）。
5. **完全空的新根**（无任何文件）→ 同上。

legacy 源最初误放在目标根内部（会命中 `GLOBAL_ROOT_INTERSECTION`），已改到同级目录后重试，症状不变。

## 判据状态

- A（`override-taskGuidance` 归因 0 处＋两块 grep 无命中）：**未取到 trace，无法判定**
- B（`【叙述语域】`／`【AI 味硬规则】` 各 2 处）：**同上**
- C（路径／字节／行数／sha16／run id）：**同上**

## 需要裁定（三选一，我不自行执行）

- **A｜授权临时改名用户级全局 `prompts` 目录**（备份成 `prompts.bak-cleanrun-<ts>` → 跑一次 → 原样改回）。这是不动启动链路、又能一次拿到干净 trace 的唯一办法；但它是动主人的全局配置，需要明确授权。
- **B｜查/修启动迁移**：需要看 `runGlobalDataMigration` 在搬根时返回的具体失败码（我只能只读，改码不在我职权）。
- **C｜换 userData**：改 `app.getPath('userData')` 指向新 profile 再试；风险是同一套校验、且要重建模型配置。

## 二、只读诊断（2026-12-06 21:4x，未起应用、未改任何文件）

### 2.1 返回的 state 与设置点

`runGlobalDataMigration()` 的失败返回值固定在 `electron/services/global-data-migration.ts:260`：

```ts
return { state: 'blocked', code: /^GLOBAL_[A-Z_]+$/.test(message) ? message : 'GLOBAL_MIGRATION_IO_FAILED' }
```

`electron/main.ts:344-351` 收到 `state !== 'ready'` 后：

```ts
const migrated = runGlobalDataMigration({ ...resolveGlobalDataRoots(app.getPath('userData'), () => app.getPath('appData')), exclusiveAccess: ownsInstanceLock })
if (migrated.state !== 'ready') {
  startupBlockedCode = migrated.code === 'GLOBAL_MODEL_CREDENTIALS_DIFFER' ? migrated.code : 'GLOBAL_DATA_BLOCKED'
  return false
}
```

所以界面上那句「启动尚未完成」对应的是 `StartupBlockedCode = 'GLOBAL_DATA_BLOCKED'`（`src/shared/startup-contract.ts:23`），**具体 code 被折叠掉、不显示**——这就是五种组合"症状一样"的原因：UI 只有一句话，底下是不同 code。

### 2.2 `ready` 的必要条件（逐条对新根）

| # | 条件 | 代码位置 | 我那次的新根 |
|---|---|---|---|
| 1 | `exclusiveAccess` 为真（单实例锁） | `:161` `GLOBAL_EXCLUSIVE_ACCESS_REQUIRED` | **不确定**：有两轮里我看到残留实例与端口未释放，很可能命中的是这条 |
| 2 | `.migration/receipt.json` 存在且合法（version=1、completed=true、generation 为 uuid、requiredObjects ⊆ 七类对象） | `:175-180` `GLOBAL_RECEIPT_INVALID` | 整根复制那份有；空根/删过 `.migration` 的没有 |
| 3 | `generations/<generation>/` 目录存在 | `:172` `GLOBAL_COMMITTED_GENERATION_MISSING` | 有（复制）／无（空根） |
| 4 | receipt 里 `requiredObjects` 每一项都在 dataRoot 下存在 | `:173` `GLOBAL_COMMITTED_OBJECT_MISSING` | **缺**：我删了 `prompts*`，而 receipt 的 requiredObjects 含 `prompts` |
| 5 | `validate(dataRoot)`：config 为对象、models 为数组、model.id 唯一、`defaultModelId` 必须命中某个 model.id、`recent-projects.json` 是数组 | `:89-110`（`GLOBAL_CONFIG_SCHEMA_INVALID` / `GLOBAL_MODEL_ID_INVALID` / `GLOBAL_DEFAULT_MODEL_MISSING` 等） | 复制那份满足；空根也满足（缺省为空） |

### 2.3 五种组合各自到底撞了哪条（推断＋依据）

| 组合 | 最可能的 code | 依据 |
|---|---|---|
| ① 新根（config+models）+ legacy 指到根内 `empty-legacy` | `GLOBAL_ROOT_INTERSECTION` | `assertRoots` 在 `:58` 判两两包含，legacy 在 target 里必中 |
| ② 同上 + 空 `prompts` 目录 | 同上（目录修不了路径包含） | 同上 |
| ③ 整根复制、删 `prompts*`、保留 receipt | `GLOBAL_COMMITTED_OBJECT_MISSING` | `:173` 逐项查 requiredObjects，`prompts` 不在 |
| ④ 删 `.migration`、保留 `generations` | `GLOBAL_PARTIAL_TARGET_UNKNOWN` | `:206`：无 journal/receipt 但 `generations` 或 `.migration` 存在即 fail |
| ⑤ 完全空根 + 同级空 legacy | `GLOBAL_EXCLUSIVE_ACCESS_REQUIRED`（最可能） | `:161`；那轮我确实看到残留实例与 9222 占用。空 source 本身能走完 staging→receipt（requiredObjects=[]） |

**这四条是"推断"，不是实测**：`code` 被主进程折叠成 `GLOBAL_DATA_BLOCKED`、不落盘，所以我没有直接读数；要实测必须让 `runGlobalDataMigration` 的返回值可见（改码或加日志），不在本次只读范围。

### 2.4 闸门与 prompts 有没有关系（是非题）

**没有关系（内容层面）**，有关系（存在性层面）：

- prompts 的**内容**（有没有 override 文本）从不参与迁移判定——`validate()` 只查 config/models/recent-projects 的 schema，`prompts` 只是七类被迁移对象之一；
- prompts 的**目录是否存在**会在两种情况下参与判定：①receipt 的 `requiredObjects` 含 `prompts` 而目录不在 → `GLOBAL_COMMITTED_OBJECT_MISSING`（`:173`）；②`journal.source === 'empty'` 却有文件 → `GLOBAL_SOURCE_CHANGED`（`:214`）。
- 所以"新根里有没有 prompts"**不能**解释全部五种失败；真正卡住的是迁移账本（receipt/journal）与路径交集、实例锁。

### 2.5 三个方案（按要求按副作用从小到大，均未执行）

**α｜项目侧让 override 不生效** —— **不存在这条开关**。
- 提示词是**三级覆盖**：project > global > builtin（`src/services/prompt-catalog.ts:9/19`；取源见 `src/services/prompt-templates.ts:78-86`）；
- 项目级只能**再加一层覆盖**，不能"关掉全局"；而且 trace 的归因是按 `resolvedFrom === 'builtin'` 判的（`src/services/prompts/prompt-trace.ts:189/203/218`），项目级覆盖会记成 `override-content`，S1 的"5 个 override 标记 = 0"直接不成立。
- 结论：α 不可行，除非改码（不在授权内）。

**β｜同一全局根、临时改名用户级 `prompts` 目录** —— 推荐，但需主人授权。
- 关键细节：**不能只改名**，还要**原位置留一个空 `prompts/` 目录**，否则 receipt 的 requiredObjects 查不到 → `GLOBAL_COMMITTED_OBJECT_MISSING`；
- 操作：`Rename-Item <gen>\prompts prompts.bak-<ts>` → `New-Item <gen>\prompts`（空）→ 跑一章 → 删空目录、改回原名；回滚＝两条反向命令；
- 副作用：**运行期间**全局提示词回到出厂（对该机器上所有项目生效，但只有我们这一次实机会跑）；文件不复制、不删除，改名可秒级回滚；
- 耗时：操作 ~1 分钟 + 生成 ~2.5 分钟。

**γ｜换 userData 新 profile** —— 不解决问题。
- `userData` 只参与 `assertRoots` 的交集校验与 Electron profile 存放（`main.ts:344`），**canonicalTarget 不变**，迁移账本校验照旧；还要重建偏好与登录态。
- 耗时最长、收益最低。

## 环境

已收尾：本项目 electron 残留 **0**（总数 5＝dsh-pet 常驻），9222／5180 无监听；dev watcher 已停。未改主人任何既有项目与全局配置、未改码、未 commit、未 push；本轮为纯只读。
