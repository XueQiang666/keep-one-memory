# HM-01 open-loops 意图过期与降级

Status: ready-for-agent
Type: task
Blocked by: 无

- 来源：Hy-Memory Chat L7 `INTENTION`——前瞻意图带过期时间，过期后降级为普通事实（不删除）。
- 优先级：P1（改动最小，直接缓解接力棒堆积）
- 预估：0.5 天
- 落点：`.keep-memory/open-loops.md` 的“下一步”分区；`scripts/lib/loops.mjs`、`scripts/lib/recall.mjs`、`scripts/lib/injection.mjs`

## 现状与证据

- `.keep-memory/open-loops.md` 的 `## 下一步` 分区实测 68 个列表行（boot 摘要显示 67，差 1 条来自注入侧解析口径；本卡以分区行计数为准），纯追加、无过期语义。
- recall 摘要只注入前 `digestNext` 条（[scripts/lib/recall.mjs:132](file:///D:/workspace/keep-one-memory/scripts/lib/recall.mjs#L132)，默认 12，F-14 可调），其余条目永远不被看见，新旧条目公平争夺同一预算。
- “下一步”行解析兼容无序与有序两种写法（[scripts/lib/base.mjs:256](file:///D:/workspace/keep-one-memory/scripts/lib/base.mjs#L256)），新字段不能破坏这两种形态。
- 项目已有“过期”第三态纪律可复用：[scripts/lib/assertions.mjs:9](file:///D:/workspace/keep-one-memory/scripts/lib/assertions.mjs#L9)（`[已过期 → 见 X]` / `[断言失效 YYYY-MM-DD]`，脚本不自动改写）。
- 关批接棒已有“提升下一步首条为焦点”逻辑（[scripts/lib/batch.mjs:211](file:///D:/workspace/keep-one-memory/scripts/lib/batch.mjs#L211)），过期机制不能与之冲突。

## 目标

1. “下一步”条目支持可选的到期标记，缺省给创建日期（写入时自动补）。
2. 过期条目在整理时移入独立历史分区（保留原文 + 过期标记），不删除、不静默丢。
3. recall 注入只统计活跃条目；“前 N/M”的 M 不再包含过期项。

## 方案要点

- 行内标记：`- [ ] 做 X (due:2026-12-10)`；解析时剥离标记再比对正文，兼容有序写法。不建议新增多行字段——条目必须是单行，注入与批次解析都按行工作。
- 写入侧：`setFocus` / `appendLog --focus`（[scripts/lib/loops.mjs:48](file:///D:/workspace/keep-one-memory/scripts/lib/loops.mjs#L48)、[scripts/lib/loops.mjs:200](file:///D:/workspace/keep-one-memory/scripts/lib/loops.mjs#L200)）在条目无 `due:` 时自动补“创建日 + 默认天数”。
- 整理侧：`kom tidy`（或新增 `kom loops age`）扫描过期条目，移入 `## 下一步（已过期）` 分区，行尾加 `[已过期 YYYY-MM-DD]`；移动前 dry-run 报名单与条数。
- 注入侧：[scripts/lib/injection.mjs](file:///D:/workspace/keep-one-memory/scripts/lib/injection.mjs) 与 recall 摘要只计入活跃分区；历史分区默认不进注入。
- 幂等：同一行重复整理不得产生双份（按原行文本 + 分区判重）。

## 验收标准

- 新增自测：过期条目不计入“前 N/M”的 M；移动后历史分区行数 = 移动条数；重复整理零变化。
- 既有自测不回归：[scripts/selftests/groups-d.mjs:851](file:///D:/workspace/keep-one-memory/scripts/selftests/groups-d.mjs#L851)、[scripts/selftests/groups-j.mjs:670](file:///D:/workspace/keep-one-memory/scripts/selftests/groups-j.mjs#L670) 的“前 12/12”“前 5/12”用例保持通过。
- 对真实 `.keep-memory/open-loops.md` 跑 dry-run，报告将移动的条数与名单（不落盘），人工确认后才执行。
- 无过期条目的普通项目行为完全不变（缺省不强制、不报错）。

## 风险与边界

- 历史分区膨胀：按月份归档，复用日志的月度切分思路（[scripts/lib/logs.mjs:22](file:///D:/workspace/keep-one-memory/scripts/lib/logs.mjs#L22) `logMonthEnd`）。
- 不自动判断“做完没做完”——只按日期过期；是否仍有效由 owner/reflect 决定（与 assertions 的第三态纪律一致）。
- “悬而未决”分区本轮不动（见待拍板）。

## 待拍板

- 默认过期天数：推荐 **7 天**（超过一周未推进的“下一步”大概率已失效）。
- 是否把“悬而未决”也纳入过期：推荐**先不动**，它本身是“等裁决”语义，过期会误伤。

## Comments

- 2026-12-03：落卡，未开工。
