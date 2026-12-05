# 待修项 · settler 判据绑回合增长（2026-12-06 记）

- 位置：`scripts/doubao/doubao.mjs:800` 附近，`hasReply = turnCount > minTurns`。
- 现象：纯审核／纯取件类派单投进去后 `turnCount` 停在基线不再涨（执行方只是写了个 md），`hasReply` 恒 false，settler 必然等到超时、信号不落。
- 影响：这类单只能靠人盯或打盘取件；12-06 已发生两次（v4/v5 复核）。
- 处置方向（不今晚修）：settler 的收尾判据改为「产物文件出现（`--report`/`--settle-report`）或回执非空」，回合增长降为旁证。
- 禁止：用轮询脚本绕过（12-06 主人令，`watch-report.mjs` 已撤）。
