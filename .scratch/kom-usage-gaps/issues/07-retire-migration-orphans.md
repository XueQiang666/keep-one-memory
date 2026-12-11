# UG-07 退役记录缺失导致无接管层

Status: ready-for-agent
Type: task
Blocked by: 06

- 来源：5 个项目写了 README-RETIRED 指向 lens 记忆中心，而该中心两天后被整体删除；现在既无 kom 指针，也无接管方记录。
- 优先级：P1（记忆资产处于无人维护状态，且退役说明在说谎）
- 预估：1 天
- 落点：`scripts/lib/doctor.mjs`、`scripts/lib/init.mjs`、`scripts/lib/wire.mjs`、`scripts/lib/registry.mjs`

## 现状与证据

- 2026-11-22：Jarvis、LiveThink CN、novel-selector、novel-store、mingchao-yuetan 写入 `.keep-memory/README-RETIRED.md`：“kom 已退役，跨会话记忆统一由 lens 记忆中心接管”，同时移除根 `AGENTS.md` 的 kom 指针块。
- 2026-11-24：lens 决策“记忆中心按 C 档整体移除”，删除 `src/memory` 16 模块、归档 537 条、删除 `~/.lens/memory.db`。
- 结果：5 个项目的退役说明指向一个已不存在的系统；kom 也不再更新它们（Jarvis 最后日志 2026-10-14，novel-store 2026-11-09）。
- 这 5 个项目既不在 kom 也不在 lens，记忆层无人维护；而 lens 自己反而继续用 kom 写记忆（2026-12-11 仍有日志）。
- 当前没有任何命令能发现这种“退役后接管方消失”的状态。
- **命名冲突**：`kom doctor` 现有 `orphan` 专指“记忆目录存在但缺 INDEX.md”（`doctor.mjs:464`），`kom batch adopt` 已占用 `adopt`。本卡一律用“无接管层 / `reattach`”，不复用这两个词。

## 目标

1. 退役有记录：接管方、日期、检查命令，可被后续体检读取。
2. `doctor` 能列出“无接管层”：有记忆、无指针、无 `RETIRED.json` 或接管方检查失败。
3. 能恢复接入：重新写指针 + 补登记；**只恢复 kom 的接入，不承诺恢复接管方已删除的数据**（lens 的 537 条已随库删除）。

## 方案要点

- **只认结构化记录**：新增 `.keep-memory/RETIRED.json`（`retiredAt` / `to` / `check` / `by`）。不解析 `README-RETIRED.md` 的散文——无法断言，也无法稳定判断“接管方是否还存在”。
- **本批不实现 `kom retire`**（拍板见落地修订）：`RETIRED.json` 的 schema 是契约，现有 5 个项目由 agent 一次性补写，以后手写即可；不删记忆、不删指针（指针由 `unwire` 单独负责）。
- `kom doctor --retired`：扫描已登记项目（复用 UG-06 的 `registry scan`），命中以下组合即列为“无接管层”：
  - 存在 `.keep-memory/`；
  - 根 `AGENTS.md` 无 kom 指针块；
  - 无 `RETIRED.json`，或 `RETIRED.json.check` 执行失败/不可用。
  - 输出“项目 + 最近日志 + 接管方（有则写）+ 建议动作（reattach / 继续冻结）”。
- 新增 `kom reattach [--dir <项目>] [--dry-run] [--yes]`：恢复 `AGENTS.md` 指针块、补登记、把 `RETIRED.json` 标 `[已恢复]`（不删文件），不动历史记忆。
- `kom doctor` 默认输出增加一行汇总：`无接管层 5 个（kom doctor --retired 查看）`。
- 对现有 5 个项目：先补一份 `RETIRED.json`（`to: lens-memory`，`check: <用户提供的命令或 false>`），让状态可被机器读取；这一步是数据修复，不是代码。

## 验收标准

- 对现有 5 个项目跑 `kom doctor --retired`：5 个全部列出；有 `RETIRED.json` 的显示接管方与检查结果，无记录的显示“无接管记录”。
- 对其中一个跑 `kom reattach --dry-run`：列出将恢复的指针块与登记行，文件零变更；`--yes` 后 `kom recall` 能读到该项目记忆。
- 手写的 `RETIRED.json` 可被 `doctor --retired` 读取；缺字段/坏 JSON 给可操作报错，不静默跳过。
- 不自动修改任何历史记忆文件；不删除 `README-RETIRED.md`。
- 既有 `doctor` 的 `orphan`（缺 INDEX）语义不被本卡改变。

## 风险与边界

- “接管方是否可用”只能靠 `RETIRED.json.check` 判断，kom 不猜其他系统的状态。
- `reattach` 会重新登记项目，可能把“有意冻结”的项目拉回活跃列表；必须 `--dry-run` + 明确确认。
- 不恢复 lens 已删除的 537 条数据——只能恢复 kom 的指针与登记，历史记忆仍以各项目 `.keep-memory/` 现有文件为准。
- `RETIRED.json` 是新增文件，需加入 `.gitignore` 例外或随项目提交，按“退役记录应随仓库走”处理。

## 落地修订（2026-12-11）

- **本批不实现 `kom retire`**：退役是低频事件（至今 5 次），`RETIRED.json` 的 schema 才是契约；现有 5 个项目由 agent 一次性补写（`to: lens-memory`，`check` 填真实命令或 `false`），以后手写即可。将来退役变高频，再加薄封装，不影响本设计。
- 无接管层判定：只要“有 `.keep-memory/` + 根 `AGENTS.md` 无 kom 指针块”就列为候选；`--stale <天>` 只做排序/过滤，不作为默认硬门槛。

## Comments

- 2026-12-11：落卡。5 个项目是现成验收样本；本卡依赖 UG-06 的 `registry scan`。
- 2026-12-11：复审修订。`孤儿`→“无接管层”、`adopt`→`reattach`（避撞词）；改为只认 `RETIRED.json`；依赖从 UG-05 改为 UG-06；明确不承诺恢复 lens 537 条。
- 2026-12-11：拍板落地。不加 `kom retire`；只做报告 + `reattach`，5 个项目补写 JSON。可开工（依赖 UG-06）。
