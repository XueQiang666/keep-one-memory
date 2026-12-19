# 07：首次走查文档

Status: ready-for-agent
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 新增一篇随安装包发布的首次走查文档（`references/` 下，如 `quickstart.md`）：从安装、`init --global`、项目 `init`、`recall`、记一条偏好、收尾 `log --focus` 到 `search` 验证，一步步给命令与预期输出要点，让新用户不用读完全部参考就能走通一轮完整使用。不新增命令、不改脚本语义。

对应用户故事：spec 第 21、24、25 条（走查体验部分）。

落点：新增 `references/quickstart.md`、`references/command-reference.md` 交叉引用（如有必要）、自测组（文档存在性/命令可跑/导出包含）。

验收标准：

- [ ] 走查覆盖：安装 → `init --global` → 项目 `init` → `recall` → 沉淀一条偏好 → `log --focus` 收尾 → `search` 验证，每步有命令与预期输出要点；
- [ ] 走查中的命令在沙箱临时项目按序可实际跑通（自测覆盖关键步骤）；
- [ ] 文档随安装包发布（被 `kom build` 收录，导出后无死链）；
- [ ] 不新增命令、不改既有脚本语义与退出码契约；
- [ ] 新增自测；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
