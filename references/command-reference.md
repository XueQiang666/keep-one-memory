# 命令参考（kom.mjs 全表）

> 开场只读 SKILL.md 的核心命令块；本文件是命令族索引，各命令族的参数、边界行为与恢复路径见对应 `command-reference-*.md`，按需加载。
> 所有命令都从 `<skill目录>/scripts/kom.mjs` 执行；`<skill目录>` 的解析见 SKILL.md「脚本」。
> npx 入口：`npx -y github:XueQiang666/keep-one-memory#<tag> [--dry-run|--no-hook|<kom 子命令>]`——
> 先把交付物自举到 `~/.agents/skills/keep-one-memory`，再从稳定副本执行 `install --link --hook`
> （给子命令时原样转交）。`npx` 缓存会被回收，指针/钩子绝不写缓存路径。
> 也可走 Agent Skills 生态安装器：`npx skills@latest add XueQiang666/keep-one-memory@<tag> -g -a <agent> -y`。
> 它只复制文件、不执行脚本，装完在技能目录跑一次 `kom setup`（会先自举到稳定落点）。
> 文中阈值 / 预算数字都是**默认值**：`kom config` 看现值与来源，项目参数可在 `.keep-memory/config.json` 覆盖。

## 命令族索引

按命令族拆分，按需加载对应文件。

| 命令族 | 命令 | 文件 |
|---|---|---|
| 改进提案 / 版本质量闸 / 参数 | `improve`、`config` | [command-reference-config.md](command-reference-config.md) |
| 初始化与指针 | `init`、`install`、`setup`、`build`、`wire`、`editors`、`unwire`、`forget` | [command-reference-init.md](command-reference-init.md) |
| 开场与健康度 | `recall`、`status`、`boot`、`hook`、`memver` | [command-reference-recall.md](command-reference-recall.md) |
| 同步体检与团队 | `sync`、`doctor`、`merge`、`owners.md` | [command-reference-health.md](command-reference-health.md) |
| 检索（search） | `search` 及匹配、范围、预算、glossary 扩展、零命中降级 | [command-reference-search.md](command-reference-search.md) |
| 反思（reflect） | `reflect` | [command-reference-reflect.md](command-reference-reflect.md) |
| 偏好（pref） | `pref` | [command-reference-pref.md](command-reference-pref.md) |
| 焦点与日志 | `focus`、`log` | [command-reference-focus-log.md](command-reference-focus-log.md) |
| 采集、交接与收尾 | `harvest`、`handoff`、`capture` | [command-reference-capture.md](command-reference-capture.md) |
| 开发与面板 | `bench`、`ui`、`console` | [command-reference-tools.md](command-reference-tools.md) |
| 踩坑库（pitfalls） | `pitfall` | [command-reference-pitfalls.md](command-reference-pitfalls.md) |
| 收尾与瘦身 | `tidy`、收尾与瘦身：何时触发 | [command-reference-tidy.md](command-reference-tidy.md) |
| 批次与发布 | `batch`、`release`、`drift` | [command-reference-batch.md](command-reference-batch.md) |
| 写前对账与通用约定 | 写前对账、参数 / 写入纪律、只读模式、并发写锁 | [command-reference-write.md](command-reference-write.md) |
