# 读侧健壮性与项目层发现（D-02 / D-07 / A-01）

- 发现日期：2026-11-12
- 等级：D-02 P0；D-07、A-01 P1
- 状态：D-02 / D-07 已修复；A-01 已修复
- 涉及模块：`scripts/lib/recall.mjs`、`scripts/lib/tidy.mjs`、`scripts/lib/project.mjs`、`scripts/lib/memory.mjs`、`scripts/lib/search.mjs`、`scripts/lib/batch.mjs`
- 返回台账：`2026-11-12-00-defect-register.md`

---

## D-02 · P0 · `recall` 因自动瘦身写失败整体退出 1

**位置**

- `scripts/lib/recall.mjs:145` — `cmdRecall()` 在输出开场清单前无条件调用 `autoTidyAtRecall(proj, par)`。
- `scripts/lib/tidy.mjs:497-540` — `autoTidyAtRecall` 依次跑 `tidyLoops` / `tidyDecisions` / `tidyLogs` / `trimLoopsBudget`，其中任一 `writeText` 抛错都会向上冒泡。
- `scripts/lib/tidy.mjs:199` — 归档写入点（`writeText(archivePath, block)`）。
- `scripts/kom.mjs:189-192` — 顶层 `catch` 把写失败转成 `fail()` → `process.exit(1)`。
- `scripts/lib/tidy.mjs:501-507` — 注释承诺「recall 是读命令：抢不到写锁只跳过瘦身，不能让整个 recall 失败」，但**只处理了抢不到锁**，没处理写失败。

**现象与证据（沙箱端到端复现）**

在沙箱项目里把归档路径改成同名目录，并插入一条会触发瘦身的完成态勾行：

```
=== 正常 recall 输出行数 ===
11
=== 自动瘦身写失败后的 recall ===
# kom recall — 开场应读文件清单（按序读取，缺失即跳过）
# global_home: ...\home
✗ 写入失败（权限不足或文件被占用）：...\.keep-memory\open-loops-archive.md
  EPERM: operation not permitted, rename '....open-loops-archive.md.tmp-...' -> '...open-loops-archive.md'
recall 退出码=1
```

开场清单从 11 行塌到 2 行，**git 现场、必读文件清单、MEMVER 全部丢失**。

**影响**

- `recall` 是每次会话的开场入口，也是 `wire` 写进编辑器指令文件的唯一自动命令；瘦身失败 = 整套记忆恢复流程断链。
- 触发条件并不罕见：归档文件被占用、云盘同步锁、只读挂载、磁盘满、权限变更。
- 与「读命令」语义冲突：只读环境（CI、只读检出、代码审查会话）跑 `recall` 也会失败。

**根因**：把「尽力而为的机械瘦身」放在开场关键路径上，且没有异常边界；单个文件的原子写被误当成整个瘦身流程的事务边界。

**修复建议**：在 `autoTidyAtRecall` 外层整体 `try/catch`，捕获后打印 `# 自动瘦身跳过：<中文原因>` 并**继续执行后续 recall 输出**；抢不到锁、归档写失败、决策/日志瘦身失败走同一降级路径。释放锁必须放在 `finally`——现有 `got.handle.release()` 只在成功路径末尾，捕获后继续会让锁一直持有到进程结束。`cmdTidy` 仍保持写命令的严格报错语义。

**验收**：构造归档路径冲突场景，`recall` 退出码为 0、必读集与 SCENE/MEMVER 齐全、含一行「自动瘦身跳过」提示；降级后锁文件已释放，紧随其后的 `focus` 能正常抢锁；`kom tidy` 在同样场景仍退出 1。

---

## D-07 · P1 · `findProject` 向上遍历无项目边界

**位置**

- `scripts/lib/project.mjs:10-21` — 从 `CWD` 一路向上找 `.keep-memory/INDEX.md` 或 `docs/memory/INDEX.md`，直到文件系统根，**没有 git 根 / 工作区边界**。
- `scripts/lib/init.mjs:62-67` — 只有 `cmdInit` 会查 `git rev-parse --show-toplevel`；凡需要项目层的命令（focus / log / batch / tidy / recall / status / memver / search / doctor 等）都直接走 `findProject` / `requireProject`，没有第二套根判定。

**现象**：`SKILL.md:58` 承诺「探测项目根」，实际实现是「向上找最近的 INDEX.md」。在 monorepo、嵌套仓库、或父目录恰好有 kom 记忆层时，子项目的 `focus` / `log` / `batch` 会静默写到父层。

**影响**：跨项目串写记忆、MEMVER 指纹混算、接力棒焦点互相覆盖；且用户从输出里只能看到 `# project_root`，不易察觉选错层。同一缺陷还会让 `unwire --project` 误删父层 `AGENTS.md` 指针、`forget` 退册父项目、`doctor` 体检父层——这三个命令同样只走 `findProject`。

**修复建议**：`findProject` 增加边界——优先以 `git rev-parse --show-toplevel` 为上限（非 git 目录维持现状），命中更高层记忆时打印显式提示；`cmdInit` 与 `findProject` 共用同一「项目根判定」函数，消除两套口径。

**验收**：在父目录有记忆层、子目录是独立 git 仓库的夹具下，`focus` 不得写入父层；非 git 目录的现有行为不回退。

---

## A-01 · P1 · 读命令普遍带写副作用

**代码依据**

| 命令 | 写副作用 | 位置 |
|---|---|---|
| `recall` | 自动瘦身改写 `open-loops.md` / `decisions.md` / 日志，删日报，写归档 | `recall.mjs:145`、`tidy.mjs:385` |
| `recall` / `status` / `memver` / `search` | 落 `.kom-lastver.json`，刷新写前对账基线 | `recall.mjs:253`、`:325`、`memory.mjs:280`、`search.mjs:213` |
| `batch list` | `.current` 缺失时自动认领并写点文件 | `batch.mjs:176-179`、`:214` |
| `recall` | `markWriter` 写 `.kom-writer.json` 与全局 `run/<id>.json` | `tidy.mjs:537` |

**影响**

1. 只读文件系统上「读」命令会失败（与 D-02 叠加）。
2. 读命令刷新基线意味着：外部改动后只要跑过任意一条读命令，缺省的写前对账就不再报警——安全能力依赖「用户没读过记忆」这一隐含前提。
3. 调用方难以按「只读 / 可写」做权限规划，脚本也无法安全地在 CI 中复用心智模型。

**建议**：明确区分 `readOnly` 模式（环境变量或 `--read-only`），或把 last-read 基线改为「仅在用户显式确认读取时刷新」；至少在 `references/command-reference.md` 中逐命令标注写副作用，不要只在源码注释里说明。

**验收**：文档列出每个命令的写副作用；提供一条不写任何文件的只读调用路径并有自测断言。

**修复（2026-11-12）**

- 新增 `KOM_READ_ONLY=1`：入口统一拦截，仅允许 `recall` / `status` / `memver` / `search` / `drift` / `doctor` / `batch list` / `tidy --dry-run`，其余写命令退出 1。
- 只读模式下 `recall` 跳过自动瘦身与 `.kom-lastver.json` 写入，`status` / `memver` / `search` 不落指纹，`batch list` 不抢锁、不自动认领 `.current`，`tidy` 自动降级为 `--dry-run`。
- `references/command-reference.md` 新增逐命令写副作用与只读模式说明；`scripts/selftests/groups-d.mjs` 增加只读模式回归（接力棒不变、指纹不写、`batch list` 成功、`focus` 拒收）。
