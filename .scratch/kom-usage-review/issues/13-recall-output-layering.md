# 13：开场输出分层

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** recall 默认只输出两类行。数据层：全局偏好路径、导航文件、接力棒或其摘要、近 1 日志、七日摘要、现场、指纹、注入量。行动层：指针死链、内联偏好过期、写保护 / 并行 / 分支提示、未收尾点名、批次半状态、现场纪律。观测与教学类行（反思摘要与提醒、LESSON 分母说明、检索与收尾的教学行、关联层、跨工作区在场、规模画像）默认折叠成一行计数，`--verbose` 全量展开。焦点、当前日志有效尾部与围栏不截断。

对应用户故事：spec 第 14、15 条。

- [x] 默认输出含全部数据层与行动层行；观测与教学类行折叠为一行计数；
- [x] `--verbose` 输出与现状逐字一致；
- [x] 行动层任一条件触发时，默认输出里能看到该行；
- [x] 注入预算压缩顺序与不变量不回归；
- [x] 回忆协议、命令参考、技能入口同步；patch 升版与 CHANGELOG（「变更」）；全量自测与检查全绿。

## Answer

2026-12-19 实现完成；按仓库 `AGENTS.md` 版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 变更`，版本维持 `0.1.1`，未升 patch。

- `scripts/lib/recall.mjs`：观测 / 教学类输出（反思摘要与提醒、LESSON 分母说明、检索与收尾教学行、关联层 RELATED 与越界声明、跨工作区在场）经内部标记后在默认输出中折叠为一行 `# 观测/教学类 N 行已折叠（--verbose 展开）`；`cmdRecall` 按 `--verbose` 展开，展开内容与分层前逐字一致。数据层与行动层行保持默认可见，焦点 / 当前日志有效尾部 / 围栏不截断，注入预算压缩顺序与不变量不变。
- `scripts/lib/args.mjs` 为 `recall` / `boot` 注册 `--verbose`，`scripts/kom.mjs` 将解析参数交给 `cmdRecall`，`scripts/lib/boot.mjs` 透传并支持 `boot --verbose`。
- 同步 `references/recall-protocol.md`、`references/command-reference.md`、`scripts/lib/usage.mjs`、`SKILL.md` / `SKILL.en.md`（8076B / 8189B，均 ≤8KB）、`README.md` / `README.en.md`。
- 既有自测中检查观测 / 教学类行的 `recall` 断言改走 `--verbose`（`RT-1` 超预算保留关联层用例改 `boot --verbose`）；新增组 236（`scripts/selftests/groups-bi.mjs`）覆盖默认折叠与行动层可见、`--verbose` 展开与计数一致、boot 同源、焦点保留、开关适用性与载荷下降。
- 验证：`npm run check` 169/169；定向组 236 32/0；全量 `npm test` 4755/0（168.5 s，6 worker）；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
- 排在最后的原因：本仓实测提醒行只占开场载荷 14%，快照清掉之前做它收益不明显。
- 2026-12-19：实现完成；分层折叠、`--verbose` 兼容与文档同步落地，测试全绿。
