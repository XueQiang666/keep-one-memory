# 04：字符串比较统一码点序（A4）

Status: resolved
Type: task
Blocked by: 无
优先级：P3
阶段：未审模块只读审计 A4 修复

**要构建什么：** `runtime.mjs` 新增 `cmpStr(a, b)`（码点序 `a < b ? -1 : a > b ? 1 : 0`），`base.mjs` 再导出；全仓 lib 16 处 `localeCompare`（`reflect-read` 2 / `reflect-read-extra` 6 / `learned` 2 / `console` 1 / `decisions-read` 1 / `hooks-miaoshou` 1 / `misses` 1 / `ui` 1）改为 `cmpStr`，排序不再依赖运行机 ICU locale。

对应：`../spec.md`；来源 [2026-12-28 未审模块只读审计](../../../docs/plan/2026-12-28-unaudited-modules-audit.md) §二 A4 / §三 Q2。
落点：`scripts/lib/runtime.mjs`、`scripts/lib/base.mjs` 与上列 8 个模块；`scripts/selftests/groups-au.mjs`、`scripts/selftests/groups-u.mjs`。

## 验收标准

- [x] `scripts/lib/*.mjs` 不再出现 `.localeCompare(`（组 222 守卫）
- [x] 16 处同分次级排序改用 `cmpStr`；消费方仅展示排序，无数据落盘依赖
- [x] 全量自测中若有钉死 locale 序的断言，按码点序同步并注明；`npm test` 通过

## Answer

2026-12-28 完成：

- `scripts/lib/runtime.mjs`：`export function cmpStr(a, b) { const x = String(a), y = String(b); return x < y ? -1 : x > y ? 1 : 0; }`；`scripts/lib/base.mjs` 再导出。
- 16 处替换：`reflect-read.mjs` 2（miss 账本 top / 重放行）、`reflect-read-extra.mjs` 6（经验候选 / 缺词候选 / 未收录术语 / 经验句式 / 待沉淀坑 / 能力缺口）、`learned.mjs` 2（来源名 / 术语）、`console.mjs` 1（宿主列表）、`decisions-read.mjs` 1（决策日期倒序）、`hooks-miaoshou.mjs` 1（文件键序）、`misses.mjs` 1（查询聚合）、`ui.mjs` 1（冷条目）。
- `decisions-read.mjs` 新引 `./runtime.mjs`（叶子模块），`scripts/selftests/groups-u.mjs` 只读层白名单 `decisions-read` 依赖补 `runtime`（组 117 守卫）。
- `scripts/selftests/groups-au.mjs` 组 222：增 `cmpStr` 只有 `runtime.mjs` 一处定义、lib 不再出现 `.localeCompare(` 两条守卫；`groups-bo.mjs` 组 254 base 导出冻结清单同步补 `cmpStr`（与 `HOUR_MS` 同批）。
- 验证：定向组 222 / 254 通过；`npm run check` 227/227；全量 `npm test` 通过（无断言钉死 locale 序，未改任何既有断言）。

## Comments

- 2026-12-28：日期串（ISO `YYYY-MM-DD`）与 ASCII 文件名在码点序下与 `localeCompare` 同序；中文展示排序改为 Unicode 码点序（跨机 / 跨 ICU 版本稳定）。
