# 09：B10 `injection` 未收敛时重算 report（阶段二）

Status: resolved
Type: task
Blocked by: 无
优先级：P2
阶段：二

**要构建什么：** 注入预算收敛循环 8 轮用尽仍未收敛时，`report` 按最终 `line` 重算，使 `report.bytes` 与最终 `text` 字节一致（当前差一拍，报告字节数略偏）；`over` 判定口径不变，正常收敛路径输出不变。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B10」。
落点：`scripts/lib/injection.mjs`（收敛循环与 `report` 组装）；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 循环结束后按最终 `line` 重算 `report`（或未收敛时重算），`over` 判定口径不变。
- [x] 定向断言：构造未收敛场景，断言 `report.bytes` 与最终 `text` 字节一致；正常收敛场景与既有断言零回归。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。
- [x] 复审补充范围确认：为构造未收敛场景，允许新增仅在 `KOM_SELFTEST=1` 生效的 `KOM_SELFTEST_INJECTION_ROUNDS` 轮数测试缝（生产恒为 8），已在 CHANGELOG 与 Answer 记录。

## Answer

- `scripts/lib/injection.mjs`：`finalize` 的收敛循环只负责推进 `line`（`nextParts` / `next` 计算不变），循环结束后按最终 `line` 统一重算 `report`（`bytes` / `budgetBytes` / `parts` / `top` / `omitted` / `over`），未收敛时与最终 `text` 字节数一致，`over` 仍为 `total > budget`；正常收敛输出与既有断言不变。
- 测试缝：新增 `fitRounds()`，仅 `KOM_SELFTEST=1` 且 `KOM_SELFTEST_INJECTION_ROUNDS` 为正整数时压低收敛轮数（生产恒为 8），供自测构造「轮数用尽未收敛」场景。
- 自测：新增组 269（`scripts/selftests/groups-cc.mjs`，注册到 `scripts/selftest-groups.mjs`），子进程 1 轮上限下断言 `report.bytes === Buffer.byteLength(text)` 且 `over` 口径一致（修前 206 vs 209 先红），并覆盖默认 8 轮正常收敛路径；后绿。
- 验证：定向组 269 通过；`npm run check` 204/204；全量 `npm test` 5833/0（321.3s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
