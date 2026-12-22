# 13：A3 批 1 去掉仅本文件内使用的 export（阶段三）

Status: resolved
Type: task
Blocked by: 11、12
优先级：A（架构收敛）
阶段：三

**要构建什么：** 分批去掉仅本文件内使用的 `export`，不改变任何运行时行为；导出计数按同口径下降且无新增循环依赖。本批为 2026-12-22 扫描口径中字母序前 20 个文件（约 65 个符号，开工前按 11、12 完成后的现状重扫核销）。

本批文件与快照计数：`args.mjs(1)`、`assertions.mjs(5)`、`batch.mjs(10)`、`bloat.mjs(7)`、`bm25.mjs(2)`、`boot-log.mjs(1)`、`boot.mjs(1)`、`build-skill.mjs(3)`、`capture.mjs(3)`、`config.mjs(8)`、`console.mjs(3)`、`cross.mjs(1)`、`decisions-index.mjs(4)`、`decisions-read.mjs(2)`、`deliverable.mjs(3)`、`doctor.mjs(1)`、`drift.mjs(1)`、`engine.mjs(1)`、`global-tidy.mjs(3)`、`handoff-read.mjs(5)`。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「A3」。
落点：`scripts/lib/*.mjs`（本批文件）；受影响自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 开工前按 11、12 完成后的现状重新扫描口径，逐文件核销本批清单；**先全仓 grep** 保留：自测直接 import、自测源码正则断言（`groups-au` / `groups-ag` / `groups-ae` 等匹配 `export function` / `export const`）、`export *` 门面（`reflect.mjs:17-21`）、入口动态 import；自测引用的 48 个与入口引用的 44 个不动。
- [x] 本批改动后 `npm run check` + 定向组通过，全量 `npm test` 全绿；行为零变化。
- [x] 记录本批核销数与剩余口径（197 口径逐批核销）；不新建大组文件（定向断言优先）。
- [x] `CHANGELOG.md` `## [未发布]` 对应条目；不升版本、不提交。

## Answer

- 开工前按 11、12 完成后的现状重扫（口径：`scripts/lib/*.mjs` 中 `export function/const/let/var/class` 声明，按标识符全仓 grep `scripts/**/*.{mjs,js}`，排除本文件；`export *` 目标文件整体保留：`reflect-read.mjs`、`reflect-read-extra.mjs`）。重扫得本批 64 个仅本文件内使用导出（快照 65，差异见下），逐文件核销：`args(1)`、`assertions(5)`、`batch(10)`、`bloat(7)`、`bm25(2)`、`boot-log(1)`、`boot(1)`、`build-skill(3)`、`capture(3)`、`config(8)`、`console(2)`、`cross(1)`、`decisions-index(4)`、`decisions-read(2)`、`deliverable(3)`、`doctor(1)`、`drift(1)`、`engine(1)`、`global-tidy(3)`、`handoff-read(5)`。
- 重扫偏差解释：本批快照 65 中 `console.mjs` 快照 3，现状 2（`getHostUninstallPlan` 在自测 `groups-y` 的模板字符串中被引用，按「自测直接 import 保留」口径保留）。整轮 197 快照 vs 现状 183（去删前）：差 14 = `export *` 门面整体保留 11（`reflect-read` 10、`reflect-read-extra` 1）+ 自测/当前状态引用 3（`console` 1、`hooks` 1、`recall` 1）。
- 改动：仅去掉上述 64 个声明前的 `export ` 关键字，未改函数体、常量值、导入导出其他符号或 `export {}` 语句；无新增依赖/循环；重扫导出声明 798→734，剩余仅本文件内使用 183→119。
- 定向验证：`npm run check` 207/207；全量 `npm test` 5869/0（503.5s，6 worker；覆盖所有引用这些符号的现有组；未新建大组文件）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出；阻塞于 11、12（A4 全部完成后再动，按已定 A4 → A3 顺序；A4 会改导出面，需重扫 197 口径）。
- 2026-12-22：实现完成，状态 resolved。
