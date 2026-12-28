# 11：R11 清理仅本文件使用的导出（阶段三）

Status: resolved
Type: task
Blocked by: 无（可立即开始）
优先级：P2
阶段：三

**要构建什么：** 检索模块的 token 估算、写侧密钥扫描的脱敏片段、钩子配置路径、宿主写事务的单条变更归一、控制台服务工厂这些「只在本文件使用」的符号不再导出（实施复核：原列 5 个里 `hookConfigPath` / `createConsoleServer` 被自测探针夹具 import，保留导出，实际去 3 个）。导出面可信，模块边界清楚；门面再导出（踩坑库只读面、反思只读面）不动。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R11」（符号清单见该表）。
落点：5 个模块的 `export` 修饰；自测；`CHANGELOG.md` `## [未发布]`。
测试缝：C（既有导出扫描 + 全量回归）。

## 验收标准

- [x] 先全仓 grep（含自测与入口）：确认这 5 个符号没有被其它模块、自测或入口以属性访问方式引用；有引用的从清单剔除并写进 Answer。
- [x] 去掉其中未被引用的 3 个非门面导出的 `export`（另 2 个被探针夹具 import 保留）；经 `export *` 门面再导出的符号不动。
- [x] 按 12-22 A3 同口径重扫：非门面且仅本文件使用的导出为 0，导出声明计数按同口径下降。
- [x] 无行为改动：`npm run check` + 全量 `npm test` 全绿；依赖图 0 循环。
- [x] 改动写入 `### 变更`；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：卡 11 完成并 resolved。全仓 grep（含 `scripts/*.mjs` 顶层脚本、入口、自测与 `selftests/fixtures`、`templates/console.html`）后：去掉 `search.mjs` `estTokens`、`defense.mjs` `redactSecretSegments`、`host-write.mjs` `hashChange` 的 `export`（3 个）；原清单里 `hooks.mjs` `hookConfigPath` 被 `selftests/fixtures/dsh-hook-probe.mjs` import、`console.mjs` `createConsoleServer` 被 `selftests/fixtures/console-probe.mjs` import（均为自测探针夹具，组 x 实际调用），按「有引用从清单剔除」保留导出。同口径重扫：剩余仅 `export *` 门面再导出的（`pitfalls-read.mjs` 16、`reflect-read.mjs` 10、`reflect-read-extra.mjs` 1，按门面保留不动）与 `pitfalls.mjs` 本文件 6 个（门面模块自身，按 A3 门面保留口径不动，另记）。`npm run check` 227/227、全量 `npm test` 6934/0；`CHANGELOG [未发布] ### 变更` 已登记。
- 2026-12-27：两轴复审后补：卡面「5 个符号」改为「原列 5 个、实际去 3 个（2 个被探针夹具 import 保留）」，spec.md:68 与 roadmap §二/§六 同步。
