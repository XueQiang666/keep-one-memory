# 03：开场体积/治理与待反思提示

Status: ready-for-agent
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** `kom recall` / `boot` 在记忆层任一超线项存在时，默认输出一行简洁的「体积/治理」只读提示（按优先级取前 2 项，末尾给 `kom tidy --dry-run` 指路，总注入增量 ≤120B）；未超线时零变化。`reflectReminder` 命中时以「待反思」提示进入默认可见层（不再只藏在观测/教学折叠计数里）。整个读路径不写任何文件。

对应用户故事：spec 第 8、9、10、17、18 条。

落点：`scripts/lib/recall.mjs`（开场渲染与折叠清单）、`scripts/lib/reflect-read.mjs`（提醒文案复用）、`references/command-reference.md` 与 `references/recall-protocol.md`（行动层/折叠清单口径）、自测组（含既有组 236 折叠清单与组 139 注入预算）。

验收标准：

- [ ] 任一超线项（接力棒超预算 / 决策库超预警 / 日志超限等）存在时，默认 `recall` / `boot` 出现一行治理提示，内容为优先级前 2 项并含 `kom tidy --dry-run`；未超线时输出零变化；
- [ ] 治理行总注入增量 ≤120B（按 UTF-8 字节实测）；
- [ ] `reflectReminder` 命中时默认可见「待反思」提示（带 `kom reflect` 指路）；不自动执行或应用 reflect；
- [ ] `recall` / `boot` 执行前后记忆层逐字节不变（只读契约）；注入预算压缩规则不回归；
- [ ] 观测/教学折叠清单、既有组 236 与注入预算相关断言同步更新并通过；
- [ ] 文档口径同步；新增自测；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
