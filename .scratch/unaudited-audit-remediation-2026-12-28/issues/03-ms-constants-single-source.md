# 03：毫秒常量单点收口（A3）

Status: resolved
Type: task
Blocked by: 无
优先级：P2
阶段：未审模块只读审计 A3 修复

**要构建什么：** `runtime.mjs` 提 `HOUR_MS = 60 * 60 * 1000` 并令 `DAY_MS = 24 * HOUR_MS`；`reflect-read.mjs:293` / `prefs.mjs:361` / `loops.mjs:401` 的裸日毫秒常量改引 `DAY_MS`，`prefs.mjs:389` 与 `handoff-read.mjs` 的小时换算改引 `HOUR_MS`；`base.mjs` 再导出；组 222 守卫扩到 `HOUR_MS` 与「lib 不再裸写毫秒常量」。

对应：`../spec.md`；来源 [2026-12-28 未审模块只读审计](../../../docs/plan/2026-12-28-unaudited-modules-audit.md) §二 A3 / §三 Q1。
落点：`scripts/lib/runtime.mjs`、`scripts/lib/base.mjs`、`scripts/lib/reflect-read.mjs`、`scripts/lib/prefs.mjs`、`scripts/lib/loops.mjs`、`scripts/lib/handoff-read.mjs`；`scripts/selftests/groups-au.mjs`。

## 验收标准

- [x] `DAY_MS` 与 `HOUR_MS` 只在 `runtime.mjs` 定义；`base.mjs` 再导出
- [x] `scripts/lib/*.mjs`（除 `runtime.mjs`）不再出现裸 `86400000` / `3600000` / `3600e3`
- [x] 行为不变（小时/天换算结果逐位一致）；组 222 守卫增 `HOUR_MS` 单点与裸常量清零断言

## Answer

2026-12-28 完成：

- `scripts/lib/runtime.mjs`：`export const HOUR_MS = 60 * 60 * 1000; export const DAY_MS = 24 * HOUR_MS;`；`scripts/lib/base.mjs` 再导出 `HOUR_MS`。
- 改引：`reflect-read.mjs`（提醒消音 `(Date.now() - ts) / DAY_MS`）、`prefs.mjs`（`CHAT_APPROVAL_VISIBLE_DAYS * DAY_MS` 与小时换算 `/ HOUR_MS`）、`loops.mjs`（`Date.now() - DAY_MS`）、`handoff-read.mjs`（`ttlHours * HOUR_MS` 与两处 `remainMs / HOUR_MS`）。
- `scripts/selftests/groups-au.mjs` 组 222：增 `HOUR_MS` 只有 `runtime.mjs` 一处定义、lib 除 `runtime.mjs` 外不得出现 `\b(?:86400000|3600000|3600e3)\b` 两条守卫；`scripts/selftests/groups-bo.mjs` 组 254 base 导出冻结清单同步补 `HOUR_MS`、`cmpStr`（全量自测首跑唯一红）。
- 验证：定向组 222 / 254 通过；`npm run check` 227/227。

## Comments

- 2026-12-28：小时换算按审计建议同批提 `HOUR_MS`（`prefs.mjs` + `handoff-read.mjs` 共 4 处），`platform.mjs` 的 FILETIME 纪元差 `11644473600000` 不是时/天换算，不动。
