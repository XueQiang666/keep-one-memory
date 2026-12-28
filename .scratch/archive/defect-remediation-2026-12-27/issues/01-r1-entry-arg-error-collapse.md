# 01：R1 入口参数错误统一收口（阶段一）

Status: resolved
Type: task
Blocked by: 无（可立即开始）
优先级：P1
阶段：一

**要构建什么：** 用户或 agent 敲错开关（开关指错命令、未知开关、值开关缺值或空值、布尔开关带值）以及只读模式拒收写命令时，终端只出一行中文原因（`✗ …`），退出码仍为 1；不再出现 `at errorOf (file:///…)` 与 `node:internal/…` 这类 Node 英文堆栈。`KOM_DEBUG` 打开时才附堆栈。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R1」（0.1.12 快照行号，开工前以实际实现重新定位）。
落点：入口脚本的解析、只读判定与帮助加载收口；自测；`CHANGELOG.md` `## [未发布]`。
测试缝：A（CLI 子进程缝）。

## 验收标准

- [x] 参数解析、开关适用性校验、只读模式判定与帮助加载的失败都经入口统一收口：只给一行中文，退出码 1。
- [x] 定向断言（CLI 子进程缝）：`recall --days 1`、`recall --bogus`、`focus --if-ver`（缺值）三种输入的 stderr 均不含 `    at ` 行与 `node:internal`，退出码均为 1；只读模式下拒收 `focus` 的既有输出与退出码不变。
- [x] `--help` / `-h` / `help` 路径行为不变（退出码 0）。
- [x] `KOM_DEBUG=1` 时同一输入仍先附英文堆栈再给中文原因。
- [x] 报错文案逐字不变，既有「未知开关 / 不适用于 / 需要一个值」类断言不受影响。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：卡 01 完成并 resolved。入口 `fatal(e)` 统一收口（`--help` 载入 / `parseArgs` / `assertSwitches` / 只读判定纳入 try），参数类错误一行中文 + 退出 1、`KOM_DEBUG` 才附栈；组 28 增 R1 定向断言；`npm run check` 227/227、组 28 347/0、全量 `npm test` 6906/0；`CHANGELOG.md [未发布] ### 修复` 已登记。另经用户同意修自测组 279 陈旧 CHANGELOG 守卫（0.1.12 发布后既有红，改与兄弟组同口径宽松锚定）。
