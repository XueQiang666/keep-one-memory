# 19：防降级护栏补口

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 卡 10 的防降级只比版本串，且有两处绕过：`install --repair` 的拷贝硬编码 `force: true`，整体绕过护栏；版本相同、内容不同时静默覆盖（卡 10 验收项自己允许，但新版本规则下不再逐次升版，同版异内容成为常态）。修复通道不再绕过，同版覆盖把差异摆到明处但不拦。

来源：2026-12-19 复查结论「需要处理」第 4 条；用户拍板「4 安装回执不做」，其余照建议实施。

- [x] `install --repair`：安装点版本高于来源时（目录重拷、链接改指都算）预演标「会降级」并要求 `--force`；不加 `--force` 落盘时跳过该点、其余点照常；加 `--force` 才覆盖；
- [x] `install --repair` 不再硬编码 `force: true`；
- [x] 同版本、内容不同的覆盖（`setup` / `npx` 引导自举 / `install --link` 拷贝型 / `repair` 重拷）在覆盖前打印一行，说明双方版本与差异处数；`--dry-run` 同样显示；
- [x] 版本更低或目标不存在的覆盖行为不变；
- [x] 控制台修复计划的 `dir-copy` 预览显示来源与目标的版本；
- [x] `kom build` 重建 dist 的行为不变（仍强制）；
- [x] CHANGELOG（「变更」）；不升版本。

不在范围：安装回执（用户决定不做）。

## Answer

2026-12-19 完成。

- `scripts/lib/deliverable.mjs`：新增 `compareSkillCopies`（来源与目标的只读比对：是否降级、同版内容差异）、`manifestDiff`、`sameVersionNotice`；护栏、修复预演、同版提示共用这一份口径。
- `scripts/lib/repair.mjs`：`analyzePoint` 对目录型与链接型安装点都判定 `downgrade`，差异说明带双方版本；`planRepair` 记 `downgradeForce`（来自 `--force`）；`applyRepair` 跳过未授权的降级项并说明；两处拷贝改为 `{ force: item.downgrade === true }`。
- 同版提示接入 `cmdSetup`（预演与实做都打印）、`scripts/cli.mjs` 自举、`install --link` 拷贝型（预演附在行上、实做覆盖前打印）。
- 控制台（`scripts/lib/console.mjs`）：`dir-copy` 的预览多一行「版本：来源 vX → 目标 vY」，降级与同版内容不同都标出；应用仍是用户确认过的强制覆盖。
- `scripts/lib/host-write.mjs` 的 `dir-copy` 保持 `force: true`（控制台计划经确认后落盘，预览已显示版本）。
- 新增组 241：同版提示四处、低版本不打同版说明、repair 的目录重拷与链接改指两类降级、控制台预览版本行。
- 已知边界（未做，按用户决定）：没有安装回执，副本自身没有可比的先后信号，同版降级只能靠那一行提示，不会被拒。真出过的 12-17 事故是通用安装器覆盖的，不走 kom 的拷贝函数，只有体检能事后发现（卡 10 已做）。
- 验证：`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。安装回执是我建议的可选项，用户决定不做；提交时间比较（两边都有回执时拒绝更旧的来源）随之不做。
