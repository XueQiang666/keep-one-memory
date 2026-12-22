# 08：B9 `recall` 局部 `info` 遮蔽改名（阶段二）

Status: resolved
Type: task
Blocked by: 无
优先级：P2
阶段：二

**要构建什么：** 消除 `recall.mjs` 中 `siblingDigests` 的局部 `info` 对导入 `info()` 的遮蔽；行为零变化（当前未触发）。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B9」。
落点：`scripts/lib/recall.mjs`（`siblingDigests` 内局部变量）；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 局部变量改名（如 `entry` / `digest`），消除遮蔽；不改变输出、字段与行为（既有组零回归，必要时补定向断言）。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/recall.mjs`：`siblingDigests` 内局部变量 `info` 全部改名 `digest`（字段 `dir` / `branch` / `text` 与输出不变），消除对导入的 `info()` 遮蔽。
- 自测：新增组 268（`scripts/selftests/groups-cb.mjs`，注册到 `scripts/selftest-groups.mjs`）静态断言 `recall.mjs` 保留 `info` 导入且不再声明局部 `const|let|var info`；worktree SIBLING 行为由组 42 覆盖零回归；先红后绿。
- 验证：定向组 268 / 42 通过；`npm run check` 203/203；全量 `npm test` 5826/0（328.3s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
