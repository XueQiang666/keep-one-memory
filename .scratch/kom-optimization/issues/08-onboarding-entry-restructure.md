# 08：上手入口重排与渐进披露

Status: resolved
Type: task
Blocked by: 07
优先级：P1

**要构建什么：** 重排默认阅读路径：`SKILL.md` / `SKILL.en.md` 保持 ≤8KB，主体只留元数据/触发时机/首次加载自检/按需加载表/三个时刻/输出标准/铁律/五个高频命令，把批次模式、双通道、参数、harvest 等进阶段压成一行指针并落到对应 `references/` 文档；`README.md` / `README.en.md` 首屏按「为什么用它 → 最小默认路径（安装 + 三步启用）→ 首次走查链接 → 按需文档」重排，完整命令速查保留可查（后移或指向 `references/command-reference.md`）。中英同步，不新增命令。

对应用户故事：spec 第 19、20、22、23、24 条。

落点：`SKILL.md`、`SKILL.en.md`、`README.md`、`README.en.md`、对应 `references/` 文档（承接从 SKILL 移出的正文）、自测组（组 229 / 230 / 102 / 104 及 build/export 校验）。

验收标准：

- [x] `SKILL.md` / `SKILL.en.md` 仍 ≤8KB（组 230 通过），脚本节仍只含 recall/search/focus/log/init 五个高频命令；
- [x] 三个时刻、按需加载表、铁律完整保留；从 SKILL 移出的进阶机制（批次模式 / 双通道 / 参数 / harvest）在对应 `references/` 有正文可查，且从 SKILL 一行可跳转；
- [x] 中英章节结构对齐；
- [x] `README.md` / `README.en.md` 首屏含最小默认路径与首次走查链接；完整命令速查仍可查（后移或链接到 `references/command-reference.md`，不丢内容）；
- [x] 文档阈值守卫（组 229）、入口体积/五命令守卫（组 230）、版本对齐守卫（组 102 / 104）全绿；`kom build` 与导出检查无死链；
- [x] 不新增命令、不改脚本语义；新增/更新自测；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

2026-12-19 实现完成（未升版本）。

- `SKILL.md`（7.6KB）/ `SKILL.en.md`（7.6KB）：主体只保留首次加载自检、何时使用、按需加载表（新增 quickstart / memory-architecture 行）、三个时刻、输出标准、铁律、五个高频命令；批次模式 / 双通道与分层 / 参数 / harvest 压成「进阶（按需）」四条一行指针，正文留在 `references/batch-mode.md`、`memory-architecture.md`、`command-reference.md`「参数（config）」、`harvest.md`。
- `README.md` / `README.en.md`：首屏顺序改为「为什么用它 → 快速开始（安装 + 三步启用）→ 首次走查 → 按需文档」，目录后移，完整命令速查与文档清单保留并补 `references/quickstart.md`，中英章节结构对齐。
- 自测：更新组 104 主分区断言为新骨架；组 251 覆盖入口体积/指针正文存在/中英对齐/README 首屏顺序与链接；组 230 / 102 / 104 / 229 全绿；`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · 58dca3c9b1d9）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
