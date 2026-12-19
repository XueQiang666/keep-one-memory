# 07：首次走查文档

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 新增一篇随安装包发布的首次走查文档（`references/` 下，如 `quickstart.md`）：从安装、`init --global`、项目 `init`、`recall`、记一条偏好、收尾 `log --focus` 到 `search` 验证，一步步给命令与预期输出要点，让新用户不用读完全部参考就能走通一轮完整使用。不新增命令、不改脚本语义。

对应用户故事：spec 第 21、24、25 条（走查体验部分）。

落点：新增 `references/quickstart.md`、`references/command-reference.md` 交叉引用（如有必要）、自测组（文档存在性/命令可跑/导出包含）。

验收标准：

- [x] 走查覆盖：安装 → `init --global` → 项目 `init` → `recall` → 沉淀一条偏好 → `log --focus` 收尾 → `search` 验证，每步有命令与预期输出要点；
- [x] 走查中的命令在沙箱临时项目按序可实际跑通（自测覆盖关键步骤）；
- [x] 文档随安装包发布（被 `kom build` 收录，导出后无死链）；
- [x] 不新增命令、不改既有脚本语义与退出码契约；
- [x] 新增自测；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

2026-12-19 实现完成（未升版本）。

- 新增 `references/quickstart.md`：安装（`npx` / 本地 `setup`）→ `init --global` → 项目 `init` → `recall` → `pref` 入队与批准 → `log --focus` 收尾 → `search` 验证，逐步列出命令与预期输出要点；`SKILL.md` / `SKILL.en.md` 按需加载表与 `README*` 首次走查段均给出链接。
- 不新增命令、不改既有脚本语义；`references/*.md` 被 `deliverable.mjs` 白名单自动收录，`kom build` 产物 120 交付物含 `references/quickstart.md`，`build --check` 通过。
- 自测：组 251（`scripts/selftests/groups-bm.mjs`）在沙箱按序跑通走查关键命令（init/recall/pref/log --focus/search）并校验相对链接无死链；验证 `npm run check` 175/175、全量 `npm test` 通过。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
