# 09：R9 `normPath` 收敛单点（阶段三）

Status: resolved
Type: task
Blocked by: 无（可立即开始）
优先级：P2
阶段：三

**要构建什么：** 路径归一化只剩一个定义：部署修复预演与同步体检改引同一个函数，归一形统一（分隔符与大小写口径沿用平台模块的既有规则）。读代码的人不会再遇到「同一输入、两种归一形」。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R9」。
落点：平台模块（归一化单点）；部署修复与同步体检的引用；自测；`CHANGELOG.md` `## [未发布]`。
测试缝：C（既有全量回归 + 依赖守卫）。

## 验收标准

- [x] 先全仓 grep 确认两处归一化结果没有互相比较的调用点；若有，行为变化须补定向断言并写进 Answer。
- [x] 归一化只剩一个定义，两处调用方改引它；归一形以平台模块口径为准。
- [x] 无行为改动：全量 `npm test` 全绿；依赖图 0 循环（平台模块保持零依赖叶子）。
- [x] 源码守卫若锚定了旧定义名或位置，同步更新。
- [x] 改动写入 `### 变更`；`npm run check` 全绿；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：卡 09 完成并 resolved。`normPath` 收敛到 `platform.mjs` 单点（`lowerPath(path.resolve(String(p ?? '')).replace(/\\/g, '/')).replace(/\/+$/, '')`，与 `lowerPath` 同居、仍为零依赖叶子）；`repair.mjs` / `sync.mjs` 删去本地实现改引（`repair` 的 `lowerPath` import 随之换成 `normPath`，`sync` 同）；全仓 grep 确认两处结果只在各自模块内自比（`repair`：`forceSet` 与 `normPath(point)` 同源；`sync`：`realOrResolve(top)` 与 `realOrResolve(home)` 同源），无跨模块比较点，归一形统一（统一 `/` + 去尾 + win32 小写）后行为不变；`npm run check` 227/227、全量 `npm test` 6934/0；`CHANGELOG [未发布] ### 变更` 已登记。
- 2026-12-28：子代理两轴复审后补：组 222 增单一来源守卫（`normPath` 只在 `platform.mjs` 一处定义、`repair` / `sync` 从 `platform.mjs` 引入）。
