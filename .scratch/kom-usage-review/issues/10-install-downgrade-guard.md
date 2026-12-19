# 10：安装防降级

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 自举与安装发现目标位置已有更高版本时拒绝覆盖并说明原因，需显式强制才继续。体检把「稳定副本版本与当前入口不一致」列为问题并指明两边的版本。通用安装器把稳定副本回退到旧版的情况不再静默。

对应用户故事：spec 第 26 条。

- [x] 沙箱里目标为高版本、来源为低版本：自举与安装都拒写，目标文件逐字节不变，退出码非 0；带显式强制后按预期覆盖；
- [x] 目标为低版本或同版本：照常覆盖，行为与现状一致；
- [x] 从开发仓入口跑体检，稳定副本版本落后时报告一项问题并指明两边版本；
- [x] 部署修复通道的预演与确认门不受影响；
- [x] 宿主支持说明、命令参考、发布说明同步；patch 升版与 CHANGELOG（「新增」）；全量自测与检查全绿。


## Answer

2026-12-19 实现完成；按仓库 `AGENTS.md` 版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 新增`，版本维持 `0.1.1`，未升 patch。

- 版本读取与比较落在 `scripts/lib/deliverable.mjs`（`skillVersionOf` 以 `SKILL.md` frontmatter `metadata.version` 为准、回退 `package.json`；`parseSemver` / `compareSemver`）；`copyDeliverablesAtomically` 在所有权检查后比较目标与来源版本，目标更高时拒绝覆盖并点名两边版本、退出码非 0、目标不动。
- `setup` / `cli.mjs` 自举与 `install --link` 拷贝型宿主共用该守卫；显式 `--force` 透传后按预期覆盖；目标为低版本或同版本照常覆盖；构建、控制台确认应用与 `install --repair`（已有预演与 `--yes` 确认门）调用保持原行为。
- `doctor` 从开发仓入口运行时比对稳定副本与当前入口版本，稳定副本落后列为一项问题（`r.bad`）并显示两边版本；同版本或更高不报。
- 同步 `references/host-support.md`、`references/command-reference.md`、`README.md` / `README.en.md`、`kom --help`；新增组 233（`scripts/selftests/groups-bf.mjs`）覆盖 setup/cli/install 拒写与强制覆盖、低/同版本覆盖、doctor 版本落后与一致情形。
- 验证：`npm run check` 166/166；定向组 220 / 233 共 54/0；全量 `npm test` 4688/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。本机稳定副本实测为 0.1.0，仓库 0.1.1；「被通用安装器覆盖」是推断，见 spec「证据台账 · 安装漂移」。
- 2026-12-19：实现完成；防降级守卫、doctor 稳定副本落后检查与文档同步已落地，测试全绿。
