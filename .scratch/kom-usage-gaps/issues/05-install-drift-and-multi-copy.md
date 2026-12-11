# UG-05 部署漂移与多副本

Status: ready-for-agent
Type: task
Blocked by: 无

- 来源：`kom doctor` / `kom improve` 报 17 处安装漂移；18 个编辑器技能链接指向旧副本。
- 优先级：P1（改了 skill，大部分宿主仍跑旧版）
- 预估：1 天
- 落点：`scripts/lib/install.mjs`、`scripts/lib/doctor.mjs`、`scripts/lib/wire.mjs`、`scripts/lib/deploy-inspect.mjs`

## 现状与证据

- `kom improve` 20 条提案中 17 条 IMP-DEPLOY：15 个“指向其他目录” + 2 个“拷贝过期”。
- 15 个已注册编辑器的 `skills/keep-one-memory` 指向 `C:\Users\14520\.config\magpie\library\skills\keep-one-memory`，不是仓库本体 `D:\workspace\keep-one-memory`；另有 3 个未注册目录（`.joycode` / `.minimax` / `.config/mimocode`）同样指向它，合计 18 个 junction。
- `~/.claude/CLAUDE.md` 指针块脚本路径同样指向旧副本，`kom doctor` 已报“指针块脚本指向旧副本 → 重跑 kom wire”。
- Trae CN、华为码道是普通拷贝且已过期（与仓库差异 2 处）。
- **现有实现明确不自动删“指向其他目录”**：这是所有权问题，不是路径问题。
  - `deploy-inspect.mjs:133-135`（CR-010）：“「指向其他目录」是所有权问题：不能靠 mklink 覆盖，必须人工确认后删除再重装”；
  - `install.mjs:107-115`：只有 `own`（自有链接/自有拷贝）才允许移除，否则标“其他目录/其他链接”；
  - `doctor.mjs:215-217`：现有文案是“保留不动；确认不再需要后手工删除”。
- 目标路径也有两种：新装可能指向 `dist/skill`（打包交付物），开发仓指向仓库本体；统一写死 `SKILL_DIR` 会与打包场景冲突。

## 目标

1. 自有安装点（`own=true`）能一条命令修复，不再逐个人工删。
2. 非自有安装点（所有权不明）默认只报告 + 给命令，绝不自动删。
3. 指针块与技能本体路径可核对：不一致时明确报错，而不是静默改写。

## 方案要点

- 新增 `kom install --repair [--target=<dir>] [--dry-run] [--yes]`：
  - `--target` 缺省取 `skillSourceInfo().dir`（开发仓 = 仓库根，打包 = `dist/skill`），不写死 `SKILL_DIR`；本机口径见落地修订。
  - `own=true` 的链接/拷贝 → 备份后重建或重拷。
  - “指向其他目录” → 默认只列清单与可复制命令；要处理必须显式 `--force-own <路径>`（逐条确认），且只允许删“名字是 keep-one-memory 且目标是已知旧副本”的项。
  - “拷贝过期” → 先备份到 `local/console-backup/`，再按 `--target` 重拷；copy 型宿主不建 junction。
  - 未注册编辑器目录 → 只报告，提供 `kom editors register <dir>`。
- `kom doctor --fix` 复用同一套动作，只执行白名单（repair + wire）；**在 `KOM_READ_ONLY=1` 下必须拒收**（与 `--fix-credentials` 同口径）。
- `kom wire` 自检：指针块脚本路径 ≠ 当前运行入口时，报错并给 `kom wire --rewrite`；不静默改写（静默改写会让“指针指向哪份代码”不可审计）。
- 修复前必须打印将删除/重建的路径清单；`--dry-run` 为默认，`--yes` 才落盘。

## 验收标准

- 新增自测（`CR-010 部署 inspector` 组）：
  - `own=true` 的链接被修复；`own=false` 的外站链接在默认 `--repair` 下零变更；
  - `--force-own` 只删指定路径；
  - copy 宿主走重拷、不建 junction；
  - `KOM_READ_ONLY=1` 下 `doctor --fix` 拒收；
  - 连跑两次第二次零动作。
- 真机跑 `kom install --repair --dry-run`：列出 17 项与动作；对自有项 `--yes` 后 `kom doctor` 对应告警清零。
- `kom wire` 后 `~/.claude/CLAUDE.md` 指针块脚本路径等于当前运行入口；不一致时 `wire` 报错而非改写。
- 不误删：指向其他 skill 的链接、非 keep-one-memory 目录一律不动。

## 风险与边界

- 删除链接是破坏性动作：默认 dry-run、逐条打印、只处理“名字是 keep-one-memory 且目标是已知旧副本”的项。
- Windows junction 与 symlink 行为不同，修复逻辑要按平台分支；POSIX 下用 symlink。
- 不自动删除旧副本目录（`magpie/library/...`），只断开链接；目录清理留给用户。
- 旧副本不再作为安装目标；本机统一指向仓库后，仓库路径成为承重墙——搬仓前先跑 `kom install --repair --target=<新路径>`，否则全部编辑器同时失效。

## 落地修订（2026-12-11）

- 旧副本 `C:\Users\14520\.config\magpie\library\skills\keep-one-memory` **废弃为安装目标**；本机统一指向仓库本体 `D:\workspace\keep-one-memory`。`dist/skill` 只做发布产物，不作为本机安装源。
- 迁移：`kom install --repair --target=D:\workspace\keep-one-memory`；旧目录保留 30 天做回滚，确认无链接指向后手工删除。
- `--repair` **默认包含 `wire`**；给 `--no-wire` 逃生口，避免“修完链接、指针还指旧脚本”。

## Comments

- 2026-12-11：落卡。17 项漂移是当前最确定、最容易验收的一批。
- 2026-12-11：复审修订。原方案“自动删链接重建 junction”被现有 `own` 所有权守卫推翻；改为 `--target` + `--force-own` 显式确认，`wire` 报错不改写。
- 2026-12-11：拍板落地。废弃旧副本、统一指向仓库；`--repair` 默认带 `wire`。可开工。
