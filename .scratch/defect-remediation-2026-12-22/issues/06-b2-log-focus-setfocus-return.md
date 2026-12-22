# 06：B2 `kom log --focus` 接 `setFocus` 返回值（阶段二）

Status: resolved
Type: task
Blocked by: 无
优先级：P2
阶段：二

**要构建什么：** `kom log --focus` 调用 `setFocus(...)` 后检查返回值：日志已写入但焦点未刷新（写锁内 TOCTOU）时输出明确警告，不再静默退出 0；正常路径不变。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B2」（复审降级 P2 防御项）。
落点：`scripts/lib/loops.mjs`（`cmdLog` 调用 `setFocus` 处）；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] `cmdLog` 接 `setFocus` 返回值；返回 false 时输出明确警告「日志已写入，但焦点未刷新：open-loops.md 缺失或缺少当前焦点分区」（口径参考 `reportWriteTidy` 的「主写入已落盘、未回滚」），不静默成功。
- [x] 定向断言：函数级或桩 `setFocus` 返回 false，断言警告输出且日志已落盘；`setFocusReady` 预检路径与正常写入零回归。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/loops.mjs`：`cmdLog` 的 `hasFocus` 分支检查 `setFocus(...)` 返回值，false 时 `warn('日志已写入，但焦点未刷新：open-loops.md 缺失或缺少当前焦点分区（主写入已落盘、未回滚；修复接力棒后跑 kom focus 补刷）')`，退出码仍为 0 不静默成功；预检 `setFocusReady` 与正常写入路径不变。
- 自测：新增组 266（`scripts/selftests/groups-bz.mjs`，注册到 `scripts/selftest-groups.mjs`），子进程 stub `fs.renameSync`/`fs.readFileSync` 制造「日志落盘后接力棒消失」的写锁内 TOCTOU，断言警告输出、日志落盘、焦点未写入；并覆盖正常 `log --focus` 与 `setFocusReady` 预检拒写两条路径；先红后绿。
- 验证：定向组 266 通过；`npm run check` 201/201；全量 `npm test` 5811/0（309.7s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
