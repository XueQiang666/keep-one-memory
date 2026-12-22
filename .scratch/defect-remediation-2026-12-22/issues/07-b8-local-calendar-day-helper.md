# 07：B8 本地日历日加减统一收口（阶段二）

Status: resolved
Type: task
Blocked by: 无
优先级：P2
阶段：二

**要构建什么：** 以本地日历日而非 24h 倍乘做日期加减，消除跨 DST 时区日期截断偏一天的问题；统一替换同类 13 处，纯 duration 比较不动。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B8」。
落点：公共模块新增本地日历日辅助（如 `base.mjs` 或就近模块）；替换 `loops-rotate.mjs:35/83/84`、`capture.mjs:169/315`、`tidy.mjs:264/265/588`、`recall.mjs:269/270`、`pending.mjs:161/225`、`harvest.mjs:45-47`（开工时重新定位）；自测；`CHANGELOG.md`。

## 验收标准

- [x] 抽本地日历日加减辅助（如 `addLocalDays(date, n)` / `daysAgoLocal(n)`），统一替换 13 处「按日期截断/比较」；纯 duration 比较不动。
- [x] 定向断言：固定日期 + `TZ` 子进程（或可注入日期）断言跨 DST 不偏一天，覆盖加法与减法两种形态；无 DST 环境现有行为不变。
- [x] 逐处核对清单无遗漏；不改变无关的日期格式化/展示逻辑。
- [x] 复审补充范围确认：`ui.mjs` `activeSeries` 为同一类 `Date.now() - i * 86400000` 截日写法，1 处用 `daysAgoLocal(i)` 同口径收口（常规时区行为不变，组 267 断言覆盖）。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/date.mjs`：新增 `addLocalDays(day, n)`（YYYY-MM-DD 入参/返回，按年月日字段平移，取本地 12 点避开午夜切换边界，非法日期返回 null）与 `daysAgoLocal(n, base = new Date())`。
- 替换 13 处清单：`loops-rotate.mjs`（`intentDueOf`、`planLoopsRotation` 的 cutoff 与 stubCutoff）、`capture.mjs`（`legacyStaleCount`、`unclosedNote` 窗口）、`tidy.mjs`（月合并 cutoff/minAge、下一步语义收敛候选 cutoff）、`recall.mjs`（日志合并预算预判 cutoff/minAge）、`pending.mjs`（`readVerdicts` 改为本地日期串比较、`staleDayCount`）、`harvest.mjs`（`memFileInWindow` 改为本地日历日窗口）；纯 duration 比较（prefs 代批可见期、boot-log 裁剪、wrapup/stale/reflect 保留期、daysBetween、doctor 天数差）未动。复核顺手把 `ui.mjs` `activeSeries` 的同类写法（`Date.now() - i * 86400000` 截日）改为 `daysAgoLocal(i)`，与 13 处同口径、常规时区行为不变。
- 自测：新增组 267（`scripts/selftests/groups-ca.mjs`，注册到 `scripts/selftest-groups.mjs`），子进程内设 `process.env.TZ='America/New_York'` 后导入 `date.mjs`，断言回拨日（2026-11-01）加法/减法与 `daysAgoLocal` 正负天数均不偏一天，常规时区跨年/跨月/闰年/非法日期零回归；同步 `groups-u.mjs` G117 只读层白名单登记 `recall → date`；先红后绿。
- 验证：定向组 267 / 117 通过；`npm run check` 202/202；全量 `npm test` 5824/0（299.4s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出；13 处清单见 `docs/plan/2026-12-22-defect-remediation-roadmap.md` B8 与阶段二。
- 2026-12-22：实现完成，状态 resolved。
