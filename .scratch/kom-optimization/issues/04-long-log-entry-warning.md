# 04：单条日志超长写入警告

Status: ready-for-agent
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 新增配置项 `budget.logEntryWarnKB`（默认 2，项目可覆盖）；`kom log`（含 `--note` / `--open`）写入时若单条条目正文的 UTF-8 字节超过阈值，输出一条不拒写的警告，提示拆分（过程留 log、结论进 decisions），退出码仍为 0、写入照常完成；未超阈值无警告。

对应用户故事：spec 第 15、16 条。

落点：`config.defaults.json`、`scripts/lib/loops.mjs`（`cmdLog` / `appendLog`）、`references/command-reference.md`、自测组。

验收标准：

- [ ] `budget.logEntryWarnKB` 进入 `config.defaults.json`（scope=project、int、默认 2），`kom config list` 可见；代码内不写死阈值字面量（组 78 扫描通过）；
- [ ] 单条写入正文 UTF-8 字节 > 阈值时有警告（含拆分建议与配置项指引），退出码 0，日志条目正常落盘；
- [ ] 未超阈值、`--note` / `--open` / 带 `--focus` 路径均行为正确，不误报；
- [ ] 只警告不拒写、不改变既有退出码与写前对账语义；
- [ ] 文档同步（阈值写配置项不写死数字，文档阈值守卫组 229 通过）；新增自测；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
