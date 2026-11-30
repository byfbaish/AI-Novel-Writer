# 卡 0dd663f2-a115-485f-a84a-51434b03e273 执行报告

From: 0dd663f2 · 豆包
To: 项目总负责人
卡号 0dd663f2-a115-485f-a84a-51434b03e273｜会话：2026-12-01 夜批 / wt-stale｜起点 afc167aa9

## §0 开工前三行校验（全部通过后才动手）

1. `git rev-parse --short HEAD` → `afc167aa9`（符合要求）
2. `git status --porcelain` → 0 行（符合要求）
3. `git log -1 --format=%s` → `fix(chapter): CARD-151fcb00 上游定稿改正文致下游永久失配（主人 12-01 三条裁定：只做重建下游出口／不做显式豁免／定稿后再改须先退回草稿）`（符合要求）

## §0.1 红线遵守情况

- 未执行 git add / commit / push / reset / checkout / stash。HEAD 仍为 `afc167aa9`。
- 只改 1 个文件：`electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts`。
- 未改 `electron/services/**` 实现，未改 schema／迁移，未动其他测试文件。
- 实现字段名与语义已核对，与任务书一致，无需停手：
  - `electron/services/chapter-deletion-service.ts:43`：`restoredDraftId?: number`（在 `ChapterRevertResult` 中声明）
  - `electron/services/chapter-deletion-service.ts:185`：`? { ...result, restoredDraftId: successor.id }`
  - 出口透传：`electron/controllers/chapter-lifecycle-controller.ts:71` 直接 `return service.revert(projectRoot, request)`，收据原样到达 IPC 层。

## §1 本次改动

文件：`electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts`（+34 / -0）

新增 1 个 `it` 用例（放在「退回草稿保留正文与草稿行，只作废定稿收据与派生（2026-10-23）」之后，未改动任何既有用例与其断言）：

`退回草稿的收据带上承接行 id，正文与版本可追溯到旧行（卡 0dd663f2）`

断言清单：

1. `result.success === true`、`result.committed === true`。
2. `typeof result.restoredDraftId === 'number'`，且 `result.restoredDraftId !== draftId`（不是请求里那一行）。
3. 用该 id 查库：`DraftRepository.getFull(restoredDraftId)` 非空；`chapterNumber === 1`；`status === 'revised'`；`version === 旧行 version + 1`；`content === 旧行全文`。
4. 旧行断言保持现状：`DraftRepository.getMeta(draftId)!.status === 'archived'`（未删、未放宽）。

说明：旧版本号与旧全文在 revert 之前取自 `DraftRepository.getFull(draftId)`，因此「version + 1」「content 一致」都是与真实旧行比对，不是硬编码 2 或常量字符串。

## §2 命令与原始输出

### 2.1 `node scripts/run-tests-electron.mjs electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts`

```
 ✓ electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts (18 tests) 10713ms
     ✓ removes a finalized chapter and only its frozen derived projections  1044ms
     ✓ 库被恢复后，旧的 completed 收据不得冒充「已完成」（2026-10-23 实机）  600ms
     ✓ 退回不限链尾，但会显式标记后续章的前提已变（ADR-0023）  548ms
     ✓ 删除正文仍只允许链尾（不可逆，后续章没有东西可复核）  515ms
     ✓ 退回草稿保留正文与草稿行，只作废定稿收据与派生（2026-10-23）  563ms
     ✓ 退回草稿的收据带上承接行 id，正文与版本可追溯到旧行（卡 0dd663f2）  594ms
     ✓ 确认无需改动：理由必填、只对定稿章开放、写入绑定当前世代（P0-1 期 3）  524ms
     ✓ hides frozen deletion history and does not offer legacy authorization on a refused retry  519ms
     ✓ persists a failed projection cleanup and completes it after restart retry  699ms
     ✓ persists a failed manuscript cleanup and removes the file on retry  623ms
     ✓ rejects stale leases and mismatched chapter identities without deleting anything  511ms
     ✓ replays the completed deletion receipt for duplicate requests  525ms
     ✓ rejects a duplicate request when its chapter identity differs from the receipt  568ms
     ✓ records an authorization-required receipt without touching an identical reference document  642ms
     ✓ continues a legacy deletion only after explicit knowledge-absence confirmation  613ms
     ✓ keeps the chapter fact when legacy knowledge identity is ambiguous  564ms
     ✓ 先删后退：第二次必须显式报错，不得冒充「已退回」（M23）  555ms
     ✓ 中断的「退回草稿」收据不得被删除请求复用（M23）  502ms

 Test Files  1 passed (1)
      Tests  18 passed (18)
   Start at  07:32:57
   Duration  13.72s (transform 982ms, setup 115ms, import 2.57s, tests 10.71s, environment 0ms)
```

Test Files 1 passed / Tests 18 passed。补前 17，补后 18（新增 it），既有 17 条全部仍绿。

### 2.2 `node node_modules/typescript/bin/tsc --noEmit`

```
EXIT=0
```

（无任何诊断输出）

### 2.3 `node scripts/check-fast.mjs`

```
[check:fast] typecheck ✓ 28.1s
doc links: checked 1487, broken 0
[check:fast] doc-links ✓ 0.3s
doc placement: 扫描 448 份 md，当前违规 0 条，基线内 0 条，新增 0 条
[check:fast] doc-placement ✓ 0.2s
0 项不合规
[check:fast] batch-hygiene ✓ 0.7s
[check:fast] 全部通过。
EXIT=0
```

### 2.4 `git status --porcelain` 与 diff 统计

代码改动落盘后、写这份报告之前：

```
porcelain_lines=1
 M electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts
---
34	0	electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts
```

porcelain 1 行，且只有任务书点名的那个文件；numstat +34/-0。

写完本报告（及信号文件）后复检：

```
 M electron/controllers/__tests__/chapter-lifecycle-deletion.test.ts
?? .batch/night/staging/0dd663f2-report.md
HEAD=afc167aa9
```

即 porcelain 变为 2 行：1 行是被改的目标测试文件，1 行是本次要求产出的报告文件（未跟踪）。除这两项外无其它改动；HEAD 未变。

## §3 备注（不确定项，标「不确定」）

- 工作副本中该测试文件为 CRLF，git 提示「CRLF will be replaced by LF the next time Git touches it」。这是仓库既有的换行策略表现，本次未做换行改写；是否影响后续提交为不确定，交提交方裁定。
- 测试入口严格使用 `node scripts/run-tests-electron.mjs`，未直跑 vitest（避免 better-sqlite3 ABI 干扰）。
- 信号文件 `C:\dsh-relay\signals\doubao\0dd663f2.done` 已按格式写入（首行 `@大肥鱼`，末字节为 DONE 标记），随后被 relay 取走：目录内既无 0dd663f2.done 也无 0dd663f2.done.rejected.md，符合「已投递」表现。

<!-- DONE -->
