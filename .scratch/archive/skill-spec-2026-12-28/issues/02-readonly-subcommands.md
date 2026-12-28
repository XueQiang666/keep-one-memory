# 02：S7 只读模式改为声明式只读子命令表

Status: resolved
Type: task
Blocked by: 无（可立即开始）
优先级：P2
阶段：S7 拍板项落地

**要构建什么：** `KOM_READ_ONLY=1` 下不再按「命令」一刀切，而是按 `args.mjs` 的声明式放行表判定：整条只读命令直接放行，其余命令只放行纯读子模式；写子模式与写 metrics 的命令仍拒收，报错文案由放行表生成。

对应：`../spec.md`；排期 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md` §三 S7。
落点：`scripts/lib/args.mjs`（`READ_ONLY_COMMANDS` / `READ_ONLY_SUBMODES` / `readOnlyRule()` / `readOnlyAllowedText()`）；`scripts/kom.mjs`（只读判定块与降级出口的 readLike）；自测组 34（只读模式既有块）；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] `args.mjs` 导出声明式放行表：`READ_ONLY_COMMANDS`（recall / boot / status / memver / search / drift / doctor / ui / merge / sync）与 `READ_ONLY_SUBMODES`（batch list、config 查看、tidy --dry-run 降级、forget --dry-run、handoff check、pitfall list|show|check|brief|borrow 列表、reflect --list-dismissed|--list-learned、pref --approvals、build --check、install --dry-run、editors [list]）。
- [x] `kom.mjs` 删去手写 `else if` 链与 `READ_ONLY_ALLOWED` 常量，只读判定只查表；tidy 的 `--dry-run` 降级由表的 `prepare` 执行；doctor `--fix` / `--fix-credentials` 仍单独拒收。
- [x] 纯读子模式放行：`reflect --list-dismissed`、`reflect --list-learned`、`pref --approvals`、`editors [list]`、`install --dry-run`、`build --check` 在只读模式下不被按只读拒收。
- [x] 写子模式与写 metrics 的命令仍拒收：`reflect --dismiss/--undismiss/--learn/--unlearn`（含与 list 开关混用）、`pref` 写、`editors register`、`install --repair`、`build`、`improve`（写 metrics）、`reflect` 写 metrics 模式（eval / replay / cold / assert）。
- [x] 报错文案由放行表生成，保留「KOM_READ_ONLY=1」「只读模式」「写命令已被拒收」既有片段；降级出口 readLike 判定同表。
- [x] 组 34 增定向断言（放行与拒收各覆盖）；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。
- [x] 改动并入 `CHANGELOG.md` `## [未发布]` 的 `### 变更`（S7 条目）。

## Comments

- 2026-12-28：由排期 §十 拍板后立卡并开工；因涉及只读白名单语义变更，单独成卡。
- 2026-12-28：实现完成并 resolved。`args.mjs` 新增 `READ_ONLY_COMMANDS` / `READ_ONLY_SUBMODES` / `readOnlyRule()` / `readOnlyAllowedText()`；`kom.mjs` 只读块改为查表（`prepare` 承载 tidy 降级），`fatal` 降级出口的 readLike 改走 `readOnlyRule`；`improve` 因写 metrics 保持拒收，`reflect` 只放行 list 两开关且排除与写开关混用；组 34 增断言（6 个纯读子模式放行、`build --check` 不按只读拒收、7 个写子模式 / 写 metrics 命令拒收）。定向组 34–41 全绿，`npm run check` 227/227，全量 `npm test` 见当日 log。
