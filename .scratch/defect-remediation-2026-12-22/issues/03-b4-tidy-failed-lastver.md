# 03：B4 `kom tidy` 删除失败也刷新 lastver（阶段一）

Status: resolved
Type: task
Blocked by: 无
优先级：P1
阶段：一

**要构建什么：** `kom tidy` 在月度合并后删除日报失败（`lg.failed > 0 && !lg.merged`）时也推进 lastver（`noteVer`）；零变化不刷 lastver 的既有语义不变。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B4」。
落点：`scripts/lib/tidy.mjs`（`cmdTidy` 的 `noteVer` 条件）；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] `cmdTidy` 的 `noteVer` 条件纳入 `lg.failed > 0`（`failed` 是数字，**不是** `(lg.failed || []).length`）。
- [x] 定向断言：构造 `failed > 0 && merged = 0` 场景（可注入的删除失败缝或函数级桩）断言 lastver 刷新；构造零变化场景断言不刷新。
- [x] 同轮既有成功删除又有失败（`merged > 0`）时行为符合现状（仍刷新），不破坏「零变化不刷 lastver」。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/tidy.mjs`：`cmdTidy` 末尾 `noteVer` 条件补 `|| lg.failed > 0`（数字判断），与 `tidyLogs` 内部 `if (merged || trimmed || failed) markWriter(...)` 对齐；其余条件与输出不变。
- 自测：新增组 263（`scripts/selftests/groups-bw.mjs`，注册到 `scripts/selftest-groups.mjs`），子进程 stub `fs.rmSync` 对指定日报抛 `EPERM`，覆盖 ①单日报删除失败（`failed=1 && merged=0`）→ 退出 0、月报已写、日报留盘、lastver 记录 `cmd=tidy`；②零变化 `kom tidy` → lastver 逐字节不变；③两条日报一成一败（`merged=1 && failed=1`）→ 成功者删除、失败者留盘、lastver 刷新。先红后绿（红跑仅 ① 的 lastver 断言失败）。
- 验证：定向组 263 12/0；tidy 相关定向组 42–50/247/248/263 共 350/0；`npm run check` 198/198；全量 `npm test` 5775/0（358.4s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
