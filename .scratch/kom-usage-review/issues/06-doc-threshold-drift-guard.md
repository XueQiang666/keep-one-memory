# 06：文档阈值修正与守卫

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 契约文档里「接力棒 >6KB 摘要注入」这类硬编码阈值改为引用配置项，与配置默认值一致；并加一道守卫，今后文档里再出现与配置不一致的硬编码阈值时测试变红。

对应用户故事：spec 第 20 条。

- [x] 技能入口（中英）、回忆协议、命令参考与读侧注释里的摘要阈值不再写死数字；
- [x] 守卫断言先红后绿留证：向契约文档写入一个与配置不一致的阈值即测试红，改回即绿；
- [x] 命令帮助里的阈值继续从配置插值，不受影响；
- [x] patch 升版与 CHANGELOG（「修复」）；全量自测与检查全绿。

## Answer

2026-12-19 实现完成（未提交；按仓库 `AGENTS.md` 版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 修复`，版本维持 `0.1.1`，未升 patch）。

- 五处摘要阈值表述改为引用配置项（不再写死数字）：
  - `SKILL.md`、`SKILL.en.md`：接力棒摘要 / 「下一步」条数 / 日志注入 / 日志尾部行数改引 `budget.batonDigestKB` / `budget.nextInjectItems` / `budget.logInjectKB` / `budget.logTailLines`；英文入口压到 24KB 预算内（24,536B）。
  - `references/recall-protocol.md` 开场成本指令同样改为配置项引用。
  - `references/command-reference.md` `recall` 行去掉陈旧的「默认 6KB」「默认 12」；UI 文档行的「下一步前 8 条」改为「下一步取前 8 条」以免与摘要阈值混淆。
  - `scripts/lib/recall.mjs` 读侧注释去掉 `>6KB` / `前 12 条` 硬编码，改引配置键。
- 守卫：新增组 229（`scripts/selftests/groups-bb.mjs`）扫描 `SKILL.md` / `SKILL.en.md` / `README*` / `references/*.md` 与读侧摘要注释；两类检查——点名配置键的「默认 N」标注（支持 KB/MB 换算）与常见硬编码阈值表述（含「超过」「over」「棒 >NKB 时摘要注入」「下一步前 N 条」等变体），数值必须等于 `config.defaults.json` 默认值。
- 先红后绿留证：临时把 `SKILL.md` 的「接力棒超 `budget.batonDigestKB`」改成「接力棒 >9KB」跑组 229 → 退出 1、4 条失败（含 `接力棒摘要阈值「接力棒 >9KB」应为 budget.batonDigestKB=4，实为 9`）；恢复后重跑 → 退出 0、34/0。
- 命令帮助阈值仍由 `scripts/lib/usage.mjs` 从配置插值，组 229 额外断言 `>4KB 时摘要注入` 与 `下一步前 12 条` 来自默认配置。
- 评审（两轴）后收敛：补常见阈值变体探针、读侧摘要注释走同一守卫、测试夹具值从配置派生、去掉未使用的导出、英文入口留出预算余量。
- 验证：`npm run check` 162/162；定向组 229 共 34/0；全量 `npm test` 4629/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。五处位置见 spec「证据台账 · 文档阈值漂移」。
- 2026-12-19：实现完成；两轴评审通过（变体覆盖、注释守卫、夹具去硬编码、英文入口余量已补）。
