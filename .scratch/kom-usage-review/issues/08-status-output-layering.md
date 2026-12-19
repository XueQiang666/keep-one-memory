# 08：状态输出分层

Status: resolved
Type: task
Blocked by: 01
优先级：P1

**要构建什么：** `kom status` 默认只输出十行以内的健康摘要：两层文件齐备、接力棒体积与「下一步」条数（拆成真待办与历史快照）、最近日志、需处理项按优先级取前几条。现有全部仪表（复用信号四层、观测健康、会话收尾率、评测覆盖、别名覆盖、规模观测）移到 `--metrics`，功能与口径不变。退出码不变。

对应用户故事：spec 第 16、17 条。

- [x] 本仓默认输出不超过十行，含「下一步：真待办 N / 历史快照 M」；
- [x] `--metrics` 含现有全部仪表行，逐行口径与现状一致；
- [x] 退出码恒 0 的契约不变；`doctor` 输出不受影响；
- [x] 命令参考与技能入口同步；patch 升版与 CHANGELOG（「变更」）；全量自测与检查全绿。


## Answer

2026-12-19 实现完成；按仓库 `AGENTS.md` 版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 变更`，版本维持 `0.1.1`，未升 patch。

- `kom status` 缺省输出 ≤10 行健康摘要：两层位置 / 文件齐备 / MEMVER、接力棒体积与 `下一步：真待办 N / 历史快照 M`（`loopsStats` 新增 `nextReal` / `nextSnapshots`，复用 `isSnapshotLine` 单点）、最近日志，再按优先级补前几条告警并指路 `完整仪表：kom status --metrics`。
- `--metrics` 保留原有全部仪表行与口径（`renderStatus` 全量渲染不重写统计，命令层按开关分流）；`--cross` 仍输全量并附跨项目段。
- 退出码契约不变（无项目层时缺省与 `--metrics` 同码）；`doctor` 输出不受影响。
- 同步 `references/command-reference.md`、`scripts/lib/usage.mjs`、`SKILL.md`（7,928B）/ `SKILL.en.md`（8,063B）；既有自测里断言仪表行的 `status` 调用改为 `status --metrics`；新增组 231（`scripts/selftests/groups-bd.mjs`）。
- 验证：`npm run check` 164/164；定向组 229 / 231 共 72/0；全量 `npm test` 4633/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。本仓实测 31 行，其中约 15 行是仪表且多数读数为空。
- 2026-12-19：实现完成；缺省摘要与 `--metrics` 分流落地，既有仪表自测全部切到 `--metrics`。
