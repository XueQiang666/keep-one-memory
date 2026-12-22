# 02：B3 `kom reflect` 子模式互斥矩阵补齐（阶段一）

Status: resolved
Type: task
Blocked by: 无
优先级：P1
阶段：一

**要构建什么：** `kom reflect` 的互斥开关组合不再被静默忽略：`--eval`、`--stale-ok`、`--global` 与冲突开关同用时一律报中文错误退出 1 并点名冲突；既有合法组合行为不变。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B3」。
落点：`scripts/lib/reflect.mjs`（建议表驱动单点拒收）；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 按互斥矩阵逐项断言报错：`--eval` 拒收 `--dismiss/--undismiss/--list-dismissed/--learn/--unlearn/--list-learned`（与 `--replay` 对齐）；`--stale-ok` 拒收 eval、dismiss/undismiss/list-dismissed、learn/unlearn/list-learned、cold、assert（`--global --stale-ok` 由 `--global` 分支补拒 stale-ok 覆盖）；`--global` 拒收 stale-ok/cold/assert。
- [x] 合法性断言与既有模式输出/退出码不变；`--replay`、`--cold`、`--assert` 既有拒收行为不回退。
- [x] 建议表驱动单点，避免逐分支手写漏项；每条断言覆盖「开关被拒」而非静默忽略。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/reflect.mjs`：新增 `REFLECT_SWITCHES` / `REFLECT_MUTEX_GROUPS` / `REFLECT_MUTEX` 三张表与 `assertReflectMutex(mode, args)` 单点校验；`global`/`staleOk`/`cold`/`assert`/`replay`/`eval` 六个子模式分支改调该函数，命中开关组时把实际命中的开关名（如 `--dismiss / --learn`）拼进中文错误；`--eval` 补拒判噪/学习两组开关，`--stale-ok` 补拒 eval/判噪/学习/cold/assert/global，`--global` 补拒 stale-ok/cold/assert，`--cold`/`--assert`/`--replay` 补 stale-ok 等对侧漏项；既有合法分支与后续默认流程不变。
- 自测：新增组 262（`scripts/selftests/groups-bv.mjs`，注册到 `scripts/selftest-groups.mjs`），27 条互斥断言（含 9 条既有拒收回归）+ 10 条合法组合断言，共 37 通过；先红后绿（红跑复现 `--global --cold` 等组合退出 0 静默忽略）。
- 验证：定向组 262 37/0；reflect 相关定向组 54/74–79/82/83 共 335/0；`npm run check` 197/197；全量 `npm test` 5763/0（355.2s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved；因组 54 所在文件触发 60KB 拆分预警，独立为组 262。
