# 04：B5 `kom search` 总上限省略与文件配额省略分家（阶段一）

Status: resolved
Type: task
Blocked by: 无
优先级：P1
阶段：一

**要构建什么：** `kom search` 被截断时把「超 20 条总上限」与「每文件超 5 条」分别计数、分别点名：总上限省略不再标「每文件上限 5 条」，`limitOmittedBy` 为空时不再输出「（无文件级明细）」；用户能按真实原因调参。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B5」。
落点：`scripts/lib/search.mjs`（计数、汇总行与明细行文案）；`scripts/selftests/groups-ar.mjs`、`groups-e.mjs`（逐字锚定）；`references/command-reference.md`（`:128` 与 `:169`）；`CHANGELOG.md`。

## 验收标准

- [x] 总上限省略与文件配额省略分别计数、分别文案；双条件同时命中（`shown >= 20` 且每文件已满 5 条）时计数归属明确、不重复计数。
- [x] 汇总行（`search.mjs:740` 一带）与明细行（`:750-755` 一带）同批改；`limitOmittedBy` 为空时说明是总上限省略。
- [x] 分别构造「总上限省略」「文件配额省略」「双条件同时命中」三种场景断言输出；`groups-ar.mjs:148-149`、`groups-e.mjs:838` 的锚定断言与 `references/command-reference.md:128`、`:169` 同步更新。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/search.mjs`：`limitOmitted` 拆为 `totalLimitOmitted` 与 `fileLimitOmitted`；截断判定先看 `shown >= SEARCH_MAX_SHOWN`（归总上限），否则才归文件配额并记 `limitOmittedBy`（双条件同时命中归总上限，两类之和恒等于省略总数）；汇总行改 `总上限省略 N 条；文件配额省略 N 条；预算省略 N 条`；明细行拆两段——总上限省略单独说明，文件配额省略只在有文件配额省略时按文件点名，删除「（无文件级明细）」占位。
- 自测：新增组 264（`scripts/selftests/groups-bx.mjs`，注册到 `scripts/selftest-groups.mjs`）覆盖总上限省略（21 文件各 1 条，`limitOmittedBy` 为空）、文件配额省略（单文件 8 条）、双条件同时命中（5 文件 × 6 条，两计数合计 10 且各自 >0）；同步组 216（`groups-ar.mjs`）与组 49（`groups-e.mjs`）逐字锚定断言；先红后绿。
- 文档：`references/command-reference.md` `search` 行与匹配/预算节同步为三种省略分别点名与计数归属说明。
- 验证：定向组 264/216/49 共 57/0；`npm run check` 199/199；全量 `npm test` 5793/0（320.8s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
