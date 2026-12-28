# 未审模块只读审计发现（A1–A5）立卡修复（2026-12-28）

Status: active

- 来源：[2026-12-28 未审模块只读审计](../../docs/plan/2026-12-28-unaudited-modules-audit.md) §二发现清单 A1–A5 与 §三拍板项 Q1–Q3；用户 2026-12-28 对 Q1–Q3 全部选择「立卡修复」（含建议只登记不改的 A4 / A5）。
- 口径：沿用 kom 既有约束——不升版本（0.1.12）、不自行提交或推送、改动进 `CHANGELOG.md` `## [未发布]`（新增 → 变更 → 修复）、TDD（先补断言或同批补断言）+ 定向组 + `npm run check` + 全量 `npm test`、全部卡 `resolved` 后经用户确认再移入 `.scratch/archive/`。
- 验证基线：`npm run check` 227/227、全量 `npm test` 6976/0。

## 问题陈述

2026-12-28 只读审计 20 个此前未逐行审的 lib 模块（约 9,753 行）产出 5 条发现，无 P0：

1. **A1（P1）**：`findMissingTerms` 的 `asciiFiles` 以原始大小写为键，同一标识符大小写混写时被拆桶——按日报文件数判定的候选阈值被拆开（假阴性漏提名），或同词两形各列一条。
2. **A2（P2）**：`kom pitfall review` 不带 `--mark` 也执行 `lockForCommand` + `assertVersionForWrite`；纯报告（只写 `local/pitfall/<日期>.md`）被写前对账误拒。
3. **A3（P2）**：`DAY_MS` 单点回潮——`reflect-read.mjs` / `prefs.mjs` / `loops.mjs` 仍裸写 `86400000` / `24 * 3600e3`；`prefs.mjs` / `handoff-read.mjs` 另有裸小时换算。
4. **A4（P3）**：16 处 `localeCompare` 未固定 locale，同分次级排序依赖运行机 ICU locale。
5. **A5（P3）**：`exists()` 之后的裸 `statSync` / `readdirSync` / `realpathSync` 在竞态窗口抛未捕获英文错。

## 解决方案

- A1：`asciiFiles` 改小写为键，另存首次出现的原始大小写作展示形（`asciiForm` Map），`form` 已按小写记账不动；`push` 用展示形输出。
- A2：`reviewCommand` 的锁与 `assertVersionForWrite` 收进 `if (mark)` 且 `r.overdue.length > 0` 的写路径；显式 `--if-ver` 仍核对；只读模式拒收语义不变。
- A3：`runtime.mjs` 提 `HOUR_MS = 60 * 60 * 1000` 并令 `DAY_MS = 24 * HOUR_MS`；三处日常量与 `prefs` / `handoff-read` 的小时换算改引；`base.mjs` 再导出；组 222 守卫扩到 `HOUR_MS` 与「lib 不再裸写毫秒常量」。
- A4：`runtime.mjs` 新增 `cmpStr(a, b)`（码点序 `-1/0/1`），`base.mjs` 再导出；16 处 `localeCompare` 全部改 `cmpStr`；组 222 守卫「lib 无 `localeCompare`」。
- A5：`recall.mjs:937` / `:1080` 包 `try` 按「读失败跳过」口径；`search.mjs:223` 的 `realpathSync(proj.memDir)` 包 `try` 失败则跳过自重复判定，`:225` 改为与已算出的 `realDir` 平行数组比对（不再二次 `realpathSync`）。

## 卡片

- 01 缺词候选大小写归一（A1，P1 修复）→ `issues/01-missing-terms-case-fold.md`
- 02 `pitfall review` 无 `--mark` 不对账（A2，P2 修复）→ `issues/02-pitfall-review-version-gate.md`
- 03 毫秒常量单点收口（A3，P2 变更）→ `issues/03-ms-constants-single-source.md`
- 04 字符串比较统一码点序（A4，P3 变更）→ `issues/04-codepoint-sort.md`
- 05 TOCTOU 裸 fs 调用包裹（A5，P3 变更）→ `issues/05-toctou-fs-guards.md`

五张卡互不依赖，可并行实施。

## 超出范围

- 自测与开发脚本的逐行审计（承 12-28 报告 §一）。
- 大拆分重构（`renderRecall` / `cmdSearch` / `searchMemory` / `setFocus`，承前登记）。
- 升版本、提交、推送（待用户许可）。
- 未在 A1–A5 内的观察项（O1–O3）不处理。

## 验证

- 定向组：`groups-z`（A1）、`groups-cs`（A2）、`groups-au`（A3 / A4 守卫）、`groups-f` / `groups-ck`（缺词候选回归）、A5 所在组。
- `npm run check`（227/227 + action SHA）与全量 `npm test`。
- 审计报告 §二 / §三 / §八状态回填；`INDEX.md` 排期导航更新；`CHANGELOG.md` `## [未发布]` 记 A1/A2 入 `### 修复`、A3/A4/A5 入 `### 变更`。
