# 04：开场摘要先排真待办

Status: resolved
Type: task
Blocked by: 01
优先级：P0

**要构建什么：** 接力棒走摘要注入时，「下一步」的非快照条目优先占用前 N 个位置，换防快照排在其后并照常计入总数。接力棒超过开场上限时，被挤掉的是历史而不是待办。

不新增统计行，不改摘要阈值与注入预算口径。

对应用户故事：spec 第 8 条。

- [x] 「下一步」含 2 条真待办与 30 条以上快照时，摘要的前 N 条里能看到那 2 条真待办；
- [x] 没有快照的接力棒，摘要输出与现状逐字节一致；
- [x] 在本仓真实接力棒的副本上预演：摘要含「提交 P2 审计修复」与「排期文档第六节未覆盖项」两条；
- [x] 注入预算压缩规则不回归；
- [x] patch 升版与 CHANGELOG（「修复」）；全量自测与检查全绿。

## Answer

2026-12-19 实现完成（未提交；按仓库版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 修复`，版本维持 `0.1.1`，未升 patch）。

- `scripts/lib/recall.mjs` 的 `batonDigest`：`nextAll` 稳定分区为非快照条目在前、换防快照在后（两组内部保持文件顺序），再用同一 `budget.nextInjectItems` 截前 N 条；标题、总数（`前 k/总条数`）与「…其余 N 条」口径不变，未新增统计行、未改摘要阈值或注入预算。recall 与 boot 共用 `batonDigest`，两者同时生效。
- `scripts/lib/markdown.mjs` 新增 `isSnapshotLine`（剥列表标记/勾选框后走 `isSnapshot` 单点，`- ` 与 `1. ` 写法都认）；`loops-rotate.mjs` 的 `itemSnapshotDate` 保持原语义未动（评审发现改动面外扩后已回退）。
- 无快照输入时稳定分区结果与 `nextAll` 完全相同，输出与改前逐字节一致。
- 测试：新增组 227（`scripts/selftests/groups-az.mjs`）：2 条真待办 + 30 条快照（含 `1. ` 写法）下 recall / boot 摘要前 12 条都含两条真待办且排在快照前、总数 32 不变；无快照 15 条按文件顺序输出、其余 3 条口径不变。
- 本仓真实接力棒副本预演（独立 `KOM_HOME`）：`open-loops.md` 7.2KB > `budget.batonDigestKB` 4KB 走摘要注入，`下一步（前 7/7 条）：` 前两条即「提交 P2 审计修复（0.0.117…）」与「排期文档第六节未覆盖项（Node 18／POSIX CI…）」，其余快照排后。
- 验证：`npm run check` 160/160；全量 `npm test` 4561/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。本仓实测「下一步（前 12/38 条）」全是快照，是这张卡的直接证据。
- 2026-12-19：实现完成并自审（两轴：Standards / Spec）。修正评审发现：注释口径（`isSnapshot` vs `isSnapshotLine`）、组 227 原文件保留断言表述；撤销 `loops-rotate.mjs` `itemSnapshotDate` 的顺带行为变化以保持本卡范围收敛。
