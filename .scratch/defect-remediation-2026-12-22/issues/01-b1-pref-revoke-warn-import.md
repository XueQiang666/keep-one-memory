# 01：B1 `kom pref --revoke` 补 `warn` import（阶段一）

Status: resolved
Type: task
Blocked by: 无
优先级：P0
阶段：一

**要构建什么：** 交互终端执行 `kom pref --revoke <编号>` 且回执部分命中、部分缺失（`removed` 非空且 `kept` 非空）时，不再在「已删行、已写回执」之后抛 `ReferenceError: warn is not defined`；撤销照常完成，退出码 0，缺失回执逐条告警。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B1」（0.1.8 快照行号，开工前以实际实现重新定位）。
落点：`scripts/lib/prefs.mjs`（import 列表补 `warn`）；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] `prefs.mjs` 导入 `warn`（`base.mjs` 已再导出），`revokePref` 命中告警分支不再抛 `ReferenceError`；只补 import，不改既有写入顺序与文案。
- [x] 定向断言：子进程 stub `process.stdin.isTTY` / `process.stdout.isTTY`（既有写法见 `groups-ad` / `groups-bj` / `groups-z`）经 `kom pref --revoke` 构造 `removed` 非空且 `kept` 非空，断言退出码 0、回执落盘、逐条 `ok` 与缺失行警告都输出。
- [x] `removed` 为空时仍先抛既有 `userError`（到不了 `warn` 分支）。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/prefs.mjs:10` import 列表补 `warn`；`revokePref` 既有写入顺序与文案未改。
- `scripts/selftests/groups-bj.mjs` 组 242 新增 ⑨：同一编号两条回执（一条仍可定位、一条对应行已移除），经 TTY stub 子进程执行 `pref --revoke`，断言退出码 0 且无 `ReferenceError`、可定位行已删、`ok` 行与缺失行 `!` 警告都输出、撤销回执只记实际删除的一条；⑦ 补断言 `removed` 为空时不进入缺失行告警。先红后绿。
- 验证：定向组 242 通过；`npm run check` 196/196；全量 `npm test` 5726/0（293.5s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
