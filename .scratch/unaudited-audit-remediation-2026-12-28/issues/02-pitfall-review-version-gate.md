# 02：`pitfall review` 无 `--mark` 不再走写前对账（A2）

Status: resolved
Type: task
Blocked by: 无
优先级：P2
阶段：未审模块只读审计 A2 修复

**要构建什么：** `reviewCommand`（`scripts/lib/pitfalls.mjs`）只在 `--mark` 且存在到期项（会改写共享记忆层 `pitfalls/*.md`）时取锁并执行 `assertVersionForWrite`；不带 `--mark` 的纯报告不再被写前对账误拒；显式 `--if-ver` 仍核对版本前提。

对应：`../spec.md`；来源 [2026-12-28 未审模块只读审计](../../../docs/plan/2026-12-28-unaudited-modules-audit.md) §二 A2 / §三 Q1。
落点：`scripts/lib/pitfalls.mjs` `reviewCommand`；`scripts/selftests/groups-cs.mjs` 组 285。

## 验收标准

- [x] 手工改动共享记忆文件（如 `decisions.md`）后 `kom pitfall review` 退出 0、报告照常落 `local/pitfall/<日期>.md`
- [x] 同场景 `kom pitfall review --mark`（有到期项）仍被写前对账拒写（退出非 0，`pitfalls/*.md` 不变）
- [x] `--mark` 且无到期项（0 条需标记）不取锁不对账、退出 0，输出「已到期条目无需标记（0 条）」不变
- [x] 显式 `--if-ver` 无论是否 `--mark` 仍核对；`KOM_READ_ONLY=1` 仍拒收 review 且文件不变（组 285 既有断言）
- [x] 新增自测断言覆盖「改共享记忆后纯报告不拒」与「`--mark` 仍拒」；定向组 285 通过

## Answer

2026-12-28 完成：

- `scripts/lib/pitfalls.mjs` `reviewCommand`：`lockForCommand` 与 `assertVersionForWrite` 从无条件前置移入 `if (mark)` 内的 `if (r.overdue.length)` 分支（只有该分支改写 `pitfalls/*.md`）；`--mark` 无到期项时不取锁不对账，`marked` 仍为 `[]`（报告「本次标记（0）」与终端文案不变）；新增 `writeChecked` 标记，未走写路径且显式给了 `--if-ver` 时仍执行 `assertVersionForWrite`；`reviewPitfalls` 扫描前移到取锁之前（纯读）。
- `scripts/selftests/groups-cs.mjs` 组 285 新增 ③b 块：刷新 last-read 后手工改 `decisions.md` → `--mark` 仍被拒且 `pitfalls/rust.md` 不变；纯报告退出 0 且落报告、不改 `pitfalls`；显式 `--if-ver deadbeef` 仍拒；纯报告重读（`noteVer('read')` 刷新指纹）后 `--mark` 可正常标记。
- 验证：定向组 285 通过；`npm run check` 227/227。

## Comments

- 2026-12-28：纯报告末尾的 `noteVer(proj, 'read', 'pitfall review')` 保留——它把本次读到的现状记为 last-read，所以「外部改动 → 纯报告看一眼 → 再 `--mark`」可正常写入（见 ③b 末条断言）。
