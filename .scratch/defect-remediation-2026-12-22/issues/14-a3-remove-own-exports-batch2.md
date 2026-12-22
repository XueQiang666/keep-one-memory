# 14：A3 批 2 去掉仅本文件内使用的 export（阶段三）

Status: resolved
Type: task
Blocked by: 11、12
优先级：A（架构收敛）
阶段：三

**要构建什么：** 分批去掉仅本文件内使用的 `export`，不改变任何运行时行为；导出计数按同口径下降且无新增循环依赖。本批为 2026-12-22 扫描口径中字母序第 21–39 个文件（约 66 个符号，开工前按 11、12 完成后的现状重扫核销）。

本批文件与快照计数：`handoff.mjs(1)`、`harvest.mjs(7)`、`health.mjs(2)`、`hits.mjs(2)`、`hooks.mjs(1)`、`host-write.mjs(2)`、`install.mjs(1)`、`learned.mjs(6)`、`lifecycle.mjs(1)`、`lock.mjs(1)`、`markdown.mjs(5)`、`memory.mjs(6)`、`metrics.mjs(2)`、`misses.mjs(2)`、`paths.mjs(1)`、`pending.mjs(5)`、`prefs.mjs(8)`、`presented.mjs(3)`、`recall.mjs(10)`。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「A3」。
落点：`scripts/lib/*.mjs`（本批文件）；受影响自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 开工前按 11、12 完成后的现状重新扫描口径，逐文件核销本批清单；**先全仓 grep** 保留：自测直接 import、自测源码正则断言（`groups-au` / `groups-ag` / `groups-ae` 等匹配 `export function` / `export const`）、`export *` 门面（`reflect.mjs:17-21`）、入口动态 import；自测引用的 48 个与入口引用的 44 个不动。
- [x] 本批改动后 `npm run check` + 定向组通过，全量 `npm test` 全绿；行为零变化。
- [x] 记录本批核销数与剩余口径（197 口径逐批核销）；不新建大组文件（定向断言优先）。
- [x] `CHANGELOG.md` `## [未发布]` 对应条目；不升版本、不提交。

## Answer

- 现状重扫得本批 64 个仅本文件内使用导出（快照 66），逐文件核销：`handoff(1)`、`harvest(7)`、`health(2)`、`hits(2)`、`host-write(2)`、`install(1)`、`learned(6)`、`lifecycle(1)`、`lock(1)`、`markdown(5)`、`memory(6)`、`metrics(2)`、`misses(2)`、`paths(1)`、`pending(5)`、`prefs(8)`、`presented(3)`、`recall(9)`；`hooks.mjs(快照 1 → 现状 0)`、`recall.mjs(快照 10 → 现状 9)` 的差 2 为现状全仓 grep 已在其他 lib/自测引用，按保留口径不动。
- 改动：仅去掉上述 64 个声明前的 `export ` 关键字，函数体/值/其他导出与 `export {}` 语句不变；重扫导出声明 734→670，剩余仅本文件内使用 119→55（累计核销 128/197 基线口径；197 快照与 183 现状重扫的 14 差异见 ticket 13）。
- 定向验证：`npm run check` 207/207；全量 `npm test` 5869/0（294.5s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出；阻塞于 11、12。
- 2026-12-22：实现完成，状态 resolved。
