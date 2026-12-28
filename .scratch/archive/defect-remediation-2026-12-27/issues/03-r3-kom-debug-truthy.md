# 03：R3 `KOM_DEBUG` 显式判定（阶段一）

Status: resolved
Type: task
Blocked by: 无（可立即开始）
优先级：P2
阶段：一

**要构建什么：** `KOM_DEBUG=0`（或空）不再打开调试堆栈；只有 `KOM_DEBUG` 非空且不为 `0` 时，入口收口才附英文堆栈。与只读模式 `KOM_READ_ONLY` 的判定口径一致。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R3」。
落点：运行时常量模块的调试开关判定；自测；`CHANGELOG.md` `## [未发布]`。
测试缝：A（CLI 子进程缝）。

## 验收标准

- [x] `KOM_DEBUG` 改为显式判定（非空且不为 `0`），判定位置仍是运行时常量的单点。
- [x] 定向断言（CLI 子进程缝，不依赖卡 01）：在没有项目层的沙箱里触发一个已分级的环境错误（`kom focus "x"`），`KOM_DEBUG=0` / 空 / 未设置时 stderr 不含 `    at ` 行；`KOM_DEBUG=1` 时 stderr 含堆栈且仍给中文原因、退出码 1。
- [x] `KOM_DEBUG=1` 的既有排障行为不变；`KOM_DEBUG` 的文档说明（入口注释 / 命令参考）与实现一致。
- [x] 改动写入 `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：卡 03 完成并 resolved。`KOM_DEBUG` 改显式判定（非空且≠`0`，单点 `runtime.mjs`），`0`/空/未设置关闭、其它开启；同步 `kom.mjs` 注释与 `references/command-reference.md`；组 28 增 4 条 CLI 子进程断言（无项目层沙箱 `kom focus x` 触发已分级环境错误，0/空/未设置无堆栈、1 附栈+中文+退出1）；`npm run check` 227/227、组 28 351/0、全量 `npm test` 6916/0；`CHANGELOG [未发布] ### 修复` 已登记。
- 2026-12-27：两轴复审后补：`runtime.mjs` 注释改准（与 `KOM_READ_ONLY` 同属显式判定但口径更宽，`=== '1'` 不互相替代）；`docs/error-visibility.md` 三处 `KOM_DEBUG=1` 改为「非空且不为 `0`」。
- 2026-12-28：子代理两轴复审后补：`scripts/lib/diagnostics.mjs` 与 `scripts/lib/search.mjs` 三处注释的 `KOM_DEBUG=1` 改为「`KOM_DEBUG` 开启（非空且不为 0）」，与 R3 口径同步。
