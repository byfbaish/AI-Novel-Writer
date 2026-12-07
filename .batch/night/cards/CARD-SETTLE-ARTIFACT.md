From: 项目总负责人 · AI writer项目组
To: 归档（废弃·不合并）

# 卡 · 豆包 settler 改 artifact 驱动（已废弃）

- 卡号：`CARD-SETTLE-ARTIFACT`
- 状态：**废弃·不合并**（2026-12-07 admin 裁定，主人 12-06 口径）
- 分支：`card/settle-by-artifact`，唯一提交 `b5ac047c2`（2 files，`+163/−16`）
- 归属：豆包通道侧执行器行为改动

## §1 为什么废弃

主人 12-06 否的正是「多一层看护」这条路：settler 的 artifact 驱动虽然去掉了轮询，但改的是**外部执行器默认行为**——等于把否掉的东西换个位置装回来。admin 12-07 明示「谁也别合」。

## §2 证据（删除前留档，不靠 git 历史）

- 补丁：`.runtime/retired-branches/0001-feat-doubao-default-signal-settler-to-artifact-drive.patch`（12,323 B），由 `git format-patch -1 b5ac047c2` 生成；
- 分支未合入主线：`git merge-base --is-ancestor b5ac047c2 exp/resource-ledger` → exit **1**（未合）；
- 若将来要复活，用该 patch 在最新主线上 `git am`，不要从 reflog 里捞分支。

## §3 不做

- 不删除 patch 文件（那是唯一留档）；
- 不在主线保留同名分支；
- 不再讨论「artifact 驱动算不算轮询」——主人已裁定，改的是另一条性质不同的东西。
