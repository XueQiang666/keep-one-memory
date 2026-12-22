# 15：A3 批 3 去掉仅本文件内使用的 export（阶段三）

Status: resolved
Type: task
Blocked by: 11、12
优先级：A（架构收敛）
阶段：三

**要构建什么：** 分批去掉仅本文件内使用的 `export`，不改变任何运行时行为；导出计数按同口径下降且无新增循环依赖。本批为 2026-12-22 扫描口径中剩余 14 个文件（约 66 个符号，开工前按 11、12 完成后的现状重扫核销），完成后对 197 口径给出最终核销结论。

本批文件与快照计数：`receipts.mjs(1)`、`reflect-read-extra.mjs(1)`、`reflect-read.mjs(10)`、`registry.mjs(3)`、`repair.mjs(6)`、`scale.mjs(14)`、`search.mjs(2)`、`state.mjs(1)`、`sync.mjs(3)`、`team.mjs(7)`、`tidy.mjs(10)`、`ui.mjs(1)`、`wire.mjs(6)`、`wrapup.mjs(1)`。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「A3」。
落点：`scripts/lib/*.mjs`（本批文件）；受影响自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 开工前按 11、12 完成后的现状重新扫描口径，逐文件核销本批清单；**先全仓 grep** 保留：自测直接 import、自测源码正则断言（`groups-au` / `groups-ag` / `groups-ae` 等匹配 `export function` / `export const`）、`export *` 门面（`reflect.mjs:17-21`）、入口动态 import；自测引用的 48 个与入口引用的 44 个不动。
- [x] 本批改动后 `npm run check` + 定向组通过，全量 `npm test` 全绿；行为零变化。
- [x] 给出 197 口径三批核销汇总（去删数 / 保留数 / 重扫偏差说明）；不新建大组文件（定向断言优先）。
- [x] `CHANGELOG.md` `## [未发布]` 对应条目；不升版本、不提交。

## Answer

- 现状重扫得本批 55 个仅本文件内使用导出（快照 66），逐文件核销：`receipts(1)`、`registry(3)`、`repair(6)`、`scale(14)`、`search(2)`、`state(1)`、`sync(3)`、`team(7)`、`tidy(10)`、`ui(1)`、`wire(6)`、`wrapup(1)`；`reflect-read.mjs(快照 10)` 与 `reflect-read-extra.mjs(快照 1)` 按 `export *` 门面（`reflect.mjs:17-21`）整体保留，本批未动。
- 三批核销汇总（197 基线口径）：
  - 去删 183 个 `export` 关键字（批 1 64 + 批 2 64 + 批 3 55），全部为 `export function/const/let/var/class` 声明；未改函数体 / 常量值 / `export {}` 语句 / 导出别名。
  - 保留 14（197 − 183）：`export *` 门面保留 11（`reflect-read` 10、`reflect-read-extra` 1）；现状全仓 grep 已在其他 lib 或自测引用而保留 3（`console` 1、`hooks` 1、`recall` 1）。
  - 重扫偏差说明：排除 197 快照后，A4 新增 4 个导出（`date.mjs` 2 + `markdown.mjs` 2），导出声明 794→798（开工重扫）→615（三批完成）；当前同口径仅本文件内使用导出 = 0；无新增依赖或循环依赖，行为零变化。
- 验证：`npm run check` 207/207；全量 `npm test` 5869/0（319.9s，6 worker；未新建大组文件，现有全量组覆盖）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出；阻塞于 11、12。
- 2026-12-22：实现完成，状态 resolved。
