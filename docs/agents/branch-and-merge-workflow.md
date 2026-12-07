# 分支与合并工作流（正本）

> 本文件是「分支怎么切、卡怎么验收、怎么合、怎么收口」的唯一正本。别处只写指针。
> 相关：worktree 槽位与隔离见 [`worktree-parallel.md`](worktree-parallel.md)；文档纪律见 [`documentation-charter.md`](documentation-charter.md)。

## 0. 一句话

从主线切卡分支 → 卡分支上验收 → 预演合并 → `--no-ff` 合入 → push → 删分支删 worktree。**四件缺一不算完。**

## 1. 分支名与主线（不许写死）

| 项 | 值 |
|---|---|
| 主线 | `exp/resource-ledger` |
| 上游同步线 | `master`（只同步上游，**不接业务提交**） |
| 已废基线 | `exp/mainline-1119`（2026-11-19 旧基线，不要再从它切） |

- 分支名的**单点来源**是 git 配置：`git config awn.mainBranch`。
- **任何脚本不许写死分支名**（钩子、CI、发布脚本、定时任务都算）。要拿主线名，一律读配置：

```bash
git config awn.mainBranch
```

- 读不到就报错停手，不许回退到硬编码默认值。

## 2. 切分支

从主线**最新**点切，先 fetch：

```bash
git fetch origin
git switch -c card/<卡号> origin/exp/resource-ledger
```

- 卡号即看板卡 id，分支名固定 `card/<卡号>`。
- 不许从别的卡分支、`master`、或本地旧主线切。
- 已有同名分支时先确认是不是同一张卡，不许强删重开。

## 3. 验收

- **验收在卡分支上做**，不在主线做。
- 合并前先**预演**：把主线最新合进卡分支，解决冲突，再跑闸门。

```bash
git fetch origin
git merge origin/exp/resource-ledger      # 预演：把主线最新合进卡分支
pnpm check:fast                            # 必须绿
```

- 闸门不过就不许进下一步；修在卡分支上，不许 `--no-verify` 绕过（例外见 §7）。

## 4. 合并

合回主线，**保住分支头 sha**——QA 判词钉的就是这个 sha：

```bash
git switch exp/resource-ledger
git pull --ff-only origin exp/resource-ledger
git merge --no-ff card/<卡号>
git push origin exp/resource-ledger
```

- 必须 `--no-ff`：保留合并提交，分支头 sha 才在历史里可追。
- 合并后**立刻 push**，不留「本地合了没推」的中间态。
- 禁止 squash / rebase 改写卡分支历史（会改掉判词钉的 sha）。

## 5. 卡收口四件事

缺一件都不算完成：

1. **合并**（`--no-ff` 进主线）
2. **push**（主线推到远端）
3. **删卡分支**（本地＋远端）
4. **删 worktree**

```bash
git branch -d card/<卡号>
git push origin --delete card/<卡号>
git worktree remove <worktree 路径>
```

- 卡面状态：四件没齐，**不许写「完成」**，最多写「已落码待合」。
- 「已落码待合」= 代码在卡分支上、验收过了、还没合并。

## 6. worktree：工作台，不是仓库

- **一卡一槽**：一张卡一个 worktree，收口即销；在飞卡上限 **3**。
- **没提交的东西不许留在里面过夜**：当天收工前要么提交、要么明确丢弃并记录。
- 删 worktree 只准用：

```bash
git worktree remove <路径>
```

- **禁止**用 `rmdir` / `Remove-Item` / 资源管理器删除 worktree 目录——会顺着 junction 把共享的 `node_modules` 一起删掉（2026-12-07 出过一次）。
- 删之前先 `git worktree list` 确认路径与归属。

## 7. `--no-verify` 的唯一例外

- 只许用于「**钩子本身坏了**」（钩子脚本报错、钩子依赖缺失），不许用于「钩子拦了我但我觉得它不对」。
- 用了必须在提交信息里写理由，例如：

```
docs(agents): 分支与合并工作流正本

--no-verify: pre-commit 的 doc-links 钩子自身报 ENOENT（node 路径失效），与本笔无关
```

## 8. 自检清单（每次收口前逐条打勾）

- [ ] 分支名来自 `git config awn.mainBranch`
- [ ] 卡分支从主线最新点切出
- [ ] 验收在卡分支上做，`check:fast` 绿
- [ ] 合并前已把主线最新合进卡分支（预演）
- [ ] `git merge --no-ff`，分支头 sha 在历史里
- [ ] 合并后已 push
- [ ] 卡分支已删（本地＋远端）
- [ ] worktree 已用 `git worktree remove` 删除
- [ ] 卡面状态与实际一致（未四件齐不写「完成」）
