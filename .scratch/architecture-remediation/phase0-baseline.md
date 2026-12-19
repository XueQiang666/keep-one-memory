# 架构 A1–A8 阶段 0 基线（2026-12-19）

Status: done（阶段 0 只读产出；未改生产代码）

- 基线版本：v0.1.3（开发仓 `7a37d3e`）；环境：Windows 10.0.26300、Node v26.15.0、仓库 `D:\workSpace\keep-one-memory`。
- 口径：代码扫描 + 只读命令实测；耗时取 5 次中位数（`KOM_READ_ONLY=1`，避免写读侧状态）；git 子进程数用临时 `--require` 预加载计数，不改仓库代码。
- 关联：`spec.md`。阶段 1 卡片范围以本文件为依据，实施时仍需逐卡验证。

## A1 结构解析副本清单

**已单点（无需重做）**

- 围栏：`markdown.mjs` 的 `fenceStep` / `fenceStates` 已被 18 个 lib 模块引用（含 `wrapup` / `capture` / `tidy` / `loops` / `logs` / `drift` / `ui` / `search` 等）；`capture` 与 `firstOpenItem` 已接入 -> B1/B3 修复后围栏判定基本单点。
- 分区边界：`sectionBounds` / `sectionTitle` / `SECTION_BOUNDARY_RE` 已在 `markdown.mjs`，28 个模块 import `markdown.mjs`。
- 完成态 / 换防快照 / 有效期 / supersedes：`doneState` / `isSnapshot*` / `unitValidity` / `supersedesTargets` 已在 `markdown.mjs`。
- `NEXT_ITEM_RE` 在 `base.mjs`，`OPEN_CHECKBOX_RE` / `ITEM_LINE_RE` 在 `markdown.mjs`。

**仍分散的副本（收口候选）**

| 解析对象 | 位置（同义字面量/私有正则） | 现状 | 阶段 1 候选 |
|---|---|---|---|
| 「当前焦点」分区标题 | `capture.mjs:148`、`drift.mjs:22/145`、`loops.mjs:36/150`、`memory.mjs:351/455`、`recall.mjs:65/136/193`、`ui.mjs:156` | 9+ 处 `/^##\s*当前焦点/`，改标题需逐处同步 | 在 `markdown.mjs` 提供分区标题常量/读取助手（保留各文件 `sectionBounds` 入参形态） |
| 「下一步」分区标题 | `batch.mjs:217`、`capture.mjs:152`、`drift.mjs:112/126`、`loops.mjs:212`、`memory-stats.mjs:18`、`recall.mjs:144`、`tidy.mjs:366/584`、`ui.mjs:157` | 10+ 处 `/^##\s*下一步/` | 同上 |
| 「备注 / 完成 / 悬而未决」标题 | `recall.mjs:87/163/167/474`、`drift.mjs:47/92`、`tidy.mjs:367`、`reflect-read-extra.mjs:419` | 各自写 `/^##\s*备注/` 等 | 纳入同一标题常量表 |
| 日志分区标题表 | `logs.mjs:13-14`（换防/完成）、`log-append.mjs:12`（`LOG_HEADINGS` 四段）、`recall.mjs:474`、`reflect-read-extra.mjs:419` | 同一组日志分区标题存在 3–4 份写法 | 日志标题单一来源（`log-append.mjs` 或 `markdown.mjs`） |
| 其他结构标题 | `batch.mjs:182` 闭环残留、`reflect-read-extra.mjs:386` 经验、`wire.mjs:136` 沟通与协作、`tidy.mjs:94` 已过期下一步 | 低频；可留各自定义并注明 | 可选：登记到结构契约文档，不强制迁 |
| 列表 / 勾选框剥离 | `capture.mjs:154`（nextItems 私有正则）、`entries.mjs:15`、`ui.mjs:43`、`loops-rotate.mjs:52`、`batch-state.mjs:38-45`（卡片语法） | 与 `OPEN_CHECKBOX_RE` / `ITEM_LINE_RE` 分叉；B3 只修了 `capture.currentFocus` | 抽 `stripListMarker` / `isOpenCheckbox` 一类助手；`batch-state` 卡片格式是专用语法可独立保留 |
| 决策/条目日期标题 | `drift.mjs:207` `DECISION_HEAD_RE`、`doctor.mjs:55`、`recall.mjs:960/965`、`reflect-read-extra.mjs` 等 | `### YYYY-MM-DD ...` 与 `[已废弃]` 计数各处匹配 | 汇总为 `markdown.mjs` 的决策标题判定/提取助手（低优先，先盘点消费者） |

**阶段 1 建议卡片**：① 分区标题常量 + 读取助手迁移 `recall / drift / loops / tidy / capture / memory / memory-stats / ui / batch`；② 日志分区标题单点；③（可选）列表/勾选框剥离助手迁移 `capture / entries / ui / loops-rotate`。行为零变化，补结构契约单测并同步 `G117`。

## A2 状态与账本盘点

**项目记忆层（共享工作区；点文件 / `local/` 不入 MEMVER、按 `.gitignore` 不入库）**

| 状态 | 位置 | 格式 | 写方 | 读方 | 锁 / 并发 | 备注 |
|---|---|---|---|---|---|---|
| 读侧指纹/水位 | `.kom-lastver.json` | JSON | `memory.mjs:noteVer`（`writeTextQuiet` + `withBestEffortLock`） | recall / capture / write guard | best-effort 锁 | 写失败静默（A5 候选） |
| 写者登记 | `.kom-writer.json` | JSON（单条） | `memory.mjs:markWriter`（原子写，无锁） | `parallelSessionSuspected` / `wrapupGap` / batch 解释 | 原子写 | 本机并行提示与断链判据 |
| 提醒消音 | `.stale-dismiss.json` / `.remind-dismiss.json` / `local/reflect/wrapup-dismiss.json` | JSON | `stale.mjs` / `reflect-read.mjs` / `wrapup.mjs` | 同模块 + recall/status | 直接写 | 三个文件同为「时间戳消音」，schema 可统一 |
| 散场证据（旧） | `local/pending/<date>.json` | JSON | `capture.mjs` | `pending.mjs` / recall | 直接原子写 | 与新版并存，旧数据只读不迁 |
| 散场证据（新） | `local/pending/sessions/<date>/<slug>.json` | JSON / 场 | `capture.mjs`（hook session） | `pending.mjs` / status / doctor | 直接原子写 | 多宿主/并行场次 |
| 转存事务标记 | `local/tidy-pending.json` | JSON | `tidy.mjs` / `loops-rotate.mjs` / `global-tidy.mjs`（全局同路径） | 同模块 | 写锁内 | 归档幂等/崩溃恢复 |
| 候选区 | `local/harvest/**` | Markdown | harvest / agent | recall 计数 | — | 旧 `.keep-memory/harvest/` 兼容提示 |
| 报告产物 | `local/reports/kom-ui-<date>.html`、`local/reflect/<date>.md` | HTML / MD | ui / reflect | 人读 | — | 派生产物，可重生成 |
| 观测账本（JSONL） | `local/reflect/metrics.jsonl`、`presented.jsonl`、`hits.jsonl`、`misses.jsonl`、`engine.jsonl`、`health.jsonl`、`scale.jsonl`、`bloat.jsonl` | JSONL | 各自模块（`metrics/presented/hits/misses/engine/health/scale/bloat`） | status / reflect / improve / hits | `jsonl.mjs` 原子读写；仅 `health` 显式 `withBestEffortLock`；其余靠原子写/单进程 | 均有各自 prune / 去重 / valid 规则；`health` 汇总其余账本健康 |
| 调参账本与事务 | `config.json` + `local/reflect/tuning.jsonl` + `config-txn.json` | JSON + JSONL | `config.mjs`（`lockForCommand`） | config / improve | 项目写锁 + 崩溃事务 | 唯一带完整事务的参数账 |
| 反思/评估状态 | `local/reflect/eval-queries.json`、`eval-queries.generated.json`、`eval-last.json`、`pending-experience.md`、`dismissed.json`、`dismiss-export.json`、`learned-stopwords.json`、`search-stats.json`（旧回退） | JSON / MD | `reflect-*` / `candidates` / `learned` / `search` | 同域 + status | 各自写 | 多个单文件 JSON，各自 `JSON.parse` / 校验 |
| 批次指针 | `batches/.current` | 文本单行 | `batch.mjs`（写锁内） | batch / recall / doctor | 项目写锁 | 批次状态主体在 Markdown 头部 |
| 个人偏好/画像 | `local/` 下其它（由 `ui`/`capture` 等按需） | 混合 | 各写方 | 各读方 | — | 受 `.gitignore` 保护 |

**全局层（`KOM_HOME`）**

| 状态 | 位置 | 格式 | 写方 / 读方 | 锁 / 说明 |
|---|---|---|---|---|
| 全局记忆文件 | `profile.md`、`coding-style.md`、`toolchain.md` | Markdown | wire / pref / agent | 全局层写锁 |
| 登记册 | `projects.md` | Markdown 表格 + 标记块 | `registry.mjs` | 全局锁 |
| 编辑器表 | `editors.json` | JSON | editors-cmd / wire | 直接读 |
| 偏好队列 / 批准 / 撤销 / 基线 | `local/pref-pending.jsonl`、`pref-approvals.jsonl`、`pref-revocations.jsonl`、`pref-baseline.json`（旧路径 `local/pref-approvals.*`） | JSONL / JSON | `prefs.mjs`（`lockForCommand`） | 全局锁；含旧格式迁移 |
| 运行时登记 | `run/<repoId>.json`、`run/boot.jsonl` | JSON / JSONL | `memory.mjs` / `boot-log.mjs` | 直接写；按时间/主机过滤；`run/` 随同步目录可能跨机（只认同主机） |
| 全局转存事务 | `local/tidy-pending.json` | JSON | `global-tidy.mjs` | 全局锁 |
| 运行回执 | 宿主配置目录 + `run/boot.jsonl` | — | hooks / boot-log | 只读观测 |

**初步判断**：本仓已有 `jsonl.mjs`（读/追加/更新/坏行计数）与 `io.mjs` 原子写，重复主要在**各账本的 prune/去重/valid/单文件 JSON 校验与消音 schema**，而不是缺少基础 IO。阶段 3 建议优先：① 抽观测账本公共的「追加去重 / 保留最近 N / 按日过滤 / 坏行隔离」助手，先迁 `metrics / presented / hits / misses / engine / scale / bloat`；② 三个消音 JSON 合并到同一 helper（不改文件名）；③ 明确哪些纯观测账本可整目录删除、哪些是恢复依据（`tidy-pending` / `config-txn` / `pending` 不能按观测对待）。

## A4 开场热路径基线

**本机实测（Windows，5 次中位，`KOM_READ_ONLY=1`，仓库 v0.1.3）**

| 命令 | 中位耗时 | 5 次明细（ms） | git 子进程数（运行时计数） |
|---|---|---|---|
| 空 node (`node -e ""`) | 35.7 ms | 35, 35, 36, 38, 41 | 0 |
| `kom memver` | 62.3 ms | 62, 62, 62, 63, 63 | 0 |
| `kom recall` | 233.0 ms | 231, 231, 233, 234, 238 | **7** |
| `kom status` | 269.2 ms | 252, 256, 269, 287, 290 | **7** |

`recall` / `status` 的 7 次 git 调用（按实际顺序）：

1. `rev-parse --is-inside-work-tree`
2. `rev-parse --abbrev-ref HEAD`
3. `status --porcelain`
4. `log -1 --pretty=%h %cs %s`
5. `rev-list --count @{u}..HEAD`
6. `worktree list --porcelain`
7. `rev-parse --git-common-dir`

**静态热点**

- `gitScene`（`git.mjs`）固定 5 次子进程；`siblingDigests` -> `gitWorktrees` 1 次；`crossWorktreeActivity` -> `repoId` 1 次。三者前 5 项可考虑合并命令或缓存（如 `status --porcelain --branch` 带分支、避免重复 `rev-parse`）。
- 每次 `recall` 还做整层 `memVersion` 内容哈希（已按 WRITE_EPOCH 进程内缓存）与编辑器探测 `pointerPathProblems` / `inlinePrefProblems`（遍历编辑器表并读指令文件）。
- 本机 `kom recall` 233ms 中约 190ms 为非空 node 启动后的开销；复核给的 Linux 沙箱数字（recall 413ms）偏慢，阶段 2 优化收益需以本机复测为准。

**阶段 2 建议**：先以「减少重复 git 子进程 / 同进程缓存 git 探测结果」为低风险试点，给出优化前后同表读数；不设硬性 CI 耗时门槛（机器差异大，易抖动误报）。

## A5 fail-open 初筛

**机械统计（`scripts/lib/*.mjs`，未含 selftests/顶层脚本）**

- `catch` 出现行（含注释提及）：278；其中单行 `catch { /* 注释 */ }` 约 88、单行含返回/降级代码约 117、多行 catch 块约 70；行内无注释的 `catch` 约 57 行（`grep` 逐行粗筛，需人工确认）。
- 写/删除/锁相关上下文邻近的 catch 候选约 48 处（脚本按前后 3 行含 `writeText/rmSync/rename/lockForCommand/markWriter` 等关键词匹配）。
- 已有基础：`base.mjs` 的 `ERR` 三类（user/env/invariant）+ `degradable` 标记、`health.jsonl` 观测、`KOM_DEBUG` 调试输出；`io.mjs` 的 `readForRewrite` / `writeText` 已把不可读写升级为抛错。

**建议分级口径（阶段 4 逐条套用）**

1. **T1 必须可见（critical）**：共享记忆层写入、写锁取得/释放、配置事务、不可逆操作（forget / batch close / 归档轮转 / 安装覆盖）失败——不得静默；要么抛错走入口退出码，要么输出明确 warn + 写入 health/日志。候选复核点：`io.mjs:99` `writeTextQuiet` 的调用方（`.kom-lastver` / `.kom-writer` / 机械状态）、`memory.mjs:309`（`noteVer` 外层 catch）、`config.mjs:303/329/331` 事务恢复路径、`lock.mjs:116/202/207/217/243/255`（确认所有调用方检查 `{ok:false}`）、`tidy.mjs:339`、`archive.mjs` 写归档失败。
2. **T2 可降级但留痕（degradable observability）**：`health / metrics / presented / hits / misses / engine / scale / bloat` 等只观测账本、`boot-log` 写入、`run/` 登记、`ui` 报告——保持 fail-open，但应统一经 health/`KOM_DEBUG` 留痕（已有 O-09 方向）。
3. **T3 探测/清理型 fail-open**：`exists` / `realOrNull` / `pidAlive` / junction 清理 / 权限 chmod / 临时文件清理 / 读侧探测（编辑器指针、坏 JSON 当缺失）——保留静默降级，但注释写明返回语义，避免调用方误把「失败」当「空」。

**备注**：当前无逐条人工核准的 210/278 条分类表；阶段 4 先复核上面 T1 候选，再决定是否扩大范围，不机械删 catch。

## A6 跨平台 / 多宿主耦合基线

**宿主矩阵（确认，不缩减）**：`usage.mjs:69` 列出 10 个 hook 目标：`workbuddy / workbuddy-ai / codebuddy / qoder / qoder-cn / trae / trae-cn / kimi-code / miaoshou / dsh`；配置形态含 JSON / TOML / PowerShell / 妙手 App Extension。

**平台分支面（静态）**：

- `process.platform` / win32 分支出现在 16 个 lib 模块：`assertions / console / doctor / hooks-miaoshou / hooks / host-write / install / learned / lock / memory / project / registry-read / repair / sync / ui / wire`。
- 平台探测：`lock.mjs:47-60`（Linux `getconf CLK_TCK`、Windows `powershell.exe` 取进程启动时间）；符号链接类型 `junction` vs `dir`（`install / host-write / repair`）；路径大小写归一（`learned / memory / project / registry-read / repair / sync / console`）；shell 命令（`console / ui` win32/darwin/linux）；hook 引号与只读前缀（`hooks.mjs:100/108/543`、`doctor.mjs:272`、`wire.mjs:195/236`）。

**自测 OS 耦合面（静态 + 外部复核）**：

- 本机 Windows 全量 `npm test` 已通过 5332/0（v0.1.3）。
- 外部复核在 Linux 沙箱报告末尾 4–6 条失败，均为 Windows 语义假设：悬空 junction 的 `accessSync` 行为、dsh PowerShell 引号、`group240` 依赖仓库目录名 `keep-one-memory`（本机仓库名恰为 `keep-one-memory`，未独立复现该条）。
- 静态证据：无条件 `symlinkSync(..., 'junction')` 出现在 `groups-af.mjs:53`、`groups-ag.mjs:97/187`、`groups-ap.mjs:86`、`groups-b.mjs:691`、`groups-l.mjs:212`、`groups-q.mjs:21/46/58`、`groups-r.mjs:247`、`groups-y.mjs:896`；`groups-ac.mjs:75` 断言 dsh 命令含 PowerShell 形态 `KOM_READ_ONLY='1'; &`（Linux 宿主会走 POSIX 前缀）。
- 已有条件分支：`groups-c.mjs:387`（win32 用 powershell、其它用 /bin/sh）、`groups-e.mjs:410/597`、`groups-ao.mjs:30`。

**阶段 4 建议**：① 把平台探测（进程启动时间、shell、链接类型、路径归一）抽到可注入模块，便于测试；② 给 OS 相关用例加显式平台条件/跳过理由，并保留一组在 Windows + Linux 都运行的基线；③ 不改宿主协议与支持矩阵。

## A8 `base.mjs` 拆分图

**现状**：`base.mjs` 264 行；73 个 lib 模块 import `base.mjs`；已再导出 `runtime.mjs`（路径/环境常量）与 `editors.mjs`（编辑器表）与 `io.mjs`（读改写/原子写）。本模块自留：文本/输出/错误/日期/hook 输入/写保护/标记常量与 `NEXT_ITEM_RE`。

**导出符号按引用文件数粗计（含注释/再导出；不含 `base.mjs` 自身）**

| 分组 | 符号（引用文件数） | 依赖 |
|---|---|---|
| 输出/终端 | `ok`(48) `info`(35) `warn`(29) `fail`(20) `sanitizeTerminalText`(3) `captureStdout`(2) | 无（`fail` 依赖 sanitize + exit） |
| 日期 | `todayStr`(42) `DAY_MS`(15，来自 runtime) `daysBetween`(13) `nowStamp`(9) `nowTime`(6) `pad2`(2) | `todayStr/nowTime/nowStamp` 互依赖；`daysBetween` 依赖 `DAY_MS` |
| 文本/校验 | `isPlaceholderLine`(13) `eolOf`(11) `oneline`(11) `safeCommandToken`(6) `stripComments`(5) `escapeRe`(3) `sanitizeGitRemote`(3) `remoteHasCredentials`(1) | `isPlaceholderLine` 无；其余纯文本 |
| 错误分级 | `userError`(30) `envError`(17) `invariantError`(6) `isDegradable`(3) `ERR`(0) `errorOf`(0) | 无 |
| 路径/IO 再导出 | `exists`(37) `writeText`(35) `readForRewrite`(18) `readText`(17) `realOrNull`(10) `realOrResolve`(8) `writeTextQuiet`(3) `faultPoint`(9) `pidAlive`(3) `WRITE_EPOCH`(2) `readTextOrThrow`(2) `writeErrMsg`(1) | 已在 `io.mjs` |
| 运行时常量再导出 | `GLOBAL_HOME`(29) `SKILL_DIR`(17) `CWD`(14) `TOOLS_HOME`(12) `PROJECT_FILES`(6) `TEMPLATES`(6) `GLOBAL_FILES`(4) `KOM_HOME_EXPLICIT`(4) `keepOrCleanSandbox`(4) `KOM_DEBUG`(3) | 已在 `runtime.mjs` |
| 编辑器再导出 | `EDITOR_REGISTRY`(8) `editorInstalled`(7) `miaoshouProfiles`(3) `editorSkillTargets`(3) `legacySkillTargets`(3) `agentsSkillTarget`(5) `editorDirs`(2) `editorPrimaryDir`(2) `agentsInstructionFile`(2) `EDITOR_ENTRIES`(2) | 已在 `editors.mjs` |
| hook 输入 | `hookSessionId`(2) `readHookInputRaw`(1) `readHookInput`(1) `HOOK_INPUT_MAX`(0，内部用) | `fs`（读 stdin） |
| 写保护/护栏 | `assertEditorWriteSafe`(3) `editorWriteSafeProblem`(2) `underTmp`(1) | `runtime` / `os` / `path` |
| 标记/结构常量 | `KOM_START`(2) `KOM_END`(2) `NEXT_ITEM_RE`(2，markdown 再导出) | 无 |

**拆分批次建议（每批保留 `base.mjs` re-export，70+ 调用方不动）**

1. **批次 1（纯函数，最低风险）**：文本/校验 + 日期 -> 新叶模块（如 `text.mjs` / `date.mjs`）；`base` 继续 re-export。优先迁移新代码与高引用点（`todayStr` / `isPlaceholderLine` / `oneline` / `eolOf`）。
2. **批次 2**：输出（`ok/info/warn/fail/captureStdout`）与错误分级（`ERR/errorOf/userError/envError/invariantError/isDegradable`）-> `output.mjs` / `errors.mjs`。
3. **批次 3**：hook 输入（`hook*.mjs`）、写护栏（`guards.mjs`）、标记常量（随 `markdown`/`text`）；`NEXT_ITEM_RE` 归 `markdown.mjs` 结构契约。
4. **长期**：`base.mjs` 只做再导出壳；加自测守卫禁止 `base.mjs` 新增导出（阶段 3/4 拍板）。每批同步 `G117` 依赖白名单并跑全量自测。

## 阶段 1 建议首批卡片（供拆卡）

1. **A1-1 分区标题单点**：`markdown.mjs` 提供标题常量/读取助手，迁移「当前焦点 / 下一步 / 备注 / 完成 / 悬而未决」的高频消费方（recall / drift / loops / tidy / capture / memory / memory-stats / ui / batch），行为零变化。
2. **A1-2 日志分区标题单点**：`logs.mjs` / `log-append.mjs` / `recall.mjs:474` / `reflect-read-extra.mjs:419` 收成同一标题表。
3. **A7-1 交付白名单单一来源**：`export-release.mjs` 直接 import `deliverable.mjs` 的 `DEV_ONLY_PREFIXES`/`isDevOnlyDeliverable`；自测守卫强制 `package.json files` 负向模式与 `DEV_ONLY_PREFIXES` 对齐（含新增前缀检查）。
4. **A4-1 热路径优化评估卡**：以本文件 7 次 git 调用与中位读数为基线，试点合并/缓存 git 探测，复测并决定是否继续。

以上 1–3 为低风险结构收口；4 需先给出优化方案与预期收益再动代码。

## 阶段 1 A4-1 复测（2026-12-19）

环境：同一台 Windows 10.0.26300、Node v26.15.0、仓库工作区（阶段 1 改动后）、`KOM_READ_ONLY=1`；口径与阶段 0 相同（5 次中位，临时 `--require` 预加载计数 git 调用）。

| 命令 | 阶段 0 中位 | 阶段 1 中位 | 阶段 1 5 次明细（ms） | git 子进程数 |
|---|---|---|---|---|
| 空 node (`node -e ""`) | 35.7 ms | 32.8 ms | 33.7, 33.7, 31.9, 32.2, 32.8 | 0 |
| `kom memver` | 62.3 ms | 56.4 ms | 55.3, 56.4, 54.7, 57.9, 56.5 | 0 |
| `kom recall` | 233.0 ms | 189.7 ms | 189.7, 190.9, 188.2, 189.6, 192.2 | **6**（原 7） |
| `kom status` | 269.2 ms | 208.7 ms | 208.6, 208.2, 208.9, 208.7, 213.7 | **6**（原 7） |

`recall` / `status` 的 6 次 git 调用（按实际顺序）：

1. `rev-parse --is-inside-work-tree --abbrev-ref HEAD`（原 1+2 合并）
2. `status --porcelain`
3. `log -1 --pretty=%h %cs %s`
4. `rev-list --count @{u}..HEAD`
5. `worktree list --porcelain`
6. `rev-parse --git-common-dir`

**判定**：git 子进程 7 → 6 次；同机空 node / `memver` 也整体快约 8–10%，扣除环境漂移后 `recall` / `status` 仍有约 15–20% 的净下降。非仓库、unborn、正常仓库三种 `gitScene` 返回语义与改动前一致（非仓库 `null`、unborn 分支 `'-'`、正常仓库分支名与现场字段完整）。试点保留，阶段 2 可继续评估其余 git 调用合并或同进程缓存。

## 阶段 2 A4-2 复测（2026-12-19）

环境：同一台 Windows 10.0.26300、Node v26.15.0、仓库工作区（阶段 2 改动前后相邻测量）、`KOM_READ_ONLY=1`；口径与阶段 0/1 相同（5 次中位，临时 `--require` 预加载计数 git 调用）。

| 命令 | 阶段 2 前中位 | 阶段 2 后中位 | 阶段 2 后 5 次明细（ms） | git 子进程数（前 → 后） |
|---|---|---|---|---|
| 空 node (`node -e ""`) | 43.9 ms | 38.2 ms | 37.0, 36.1, 38.2, 39.3, 40.3 | 0 |
| `kom memver` | 71.7 ms | 68.7 ms | 73.4, 69.2, 68.7, 64.6, 62.9 | 0 |
| `kom recall` | 261.7 ms | 208.0 ms | 208.0, 224.2, 200.9, 208.4, 203.2 | **6 → 4** |
| `kom status` | 304.3 ms | 232.3 ms | 210.5, 232.3, 246.4, 242.6, 218.9 | **6 → 4** |

`recall` / `status` 剩余 4 次 git 调用（按实际顺序）：

1. `rev-parse --is-inside-work-tree --abbrev-ref HEAD`（阶段 1 合并）
2. `status --porcelain`
3. `log -1 --pretty=%h %cs %s`
4. `rev-list --count @{u}..HEAD`

**省掉的两次**：`git worktree list --porcelain`（主仓库 `.git` 目录无 `.git/worktrees` 时确定没有姊妹工作区，`hasLinkedWorktrees` 短路；linked worktree 场景仍走 git，组 42 覆盖）；`git rev-parse --git-common-dir`（`repoId` 对 `.git` 目录 / linked worktree 的 `gitdir: .../worktrees/<name>` 走文件系统快路径；环境变量改写、submodule、父仓库回退 git，组 42 断言主仓库与 linked worktree 的 repoId 一致）。

**热点归因补充**：同机测量单次 `repoId` 约 19.0ms（git 子进程），`pointerPathProblems` 约 1.57ms、`inlinePrefProblems` 约 1.54ms；编辑器探测每会话必达且成本远小于 git 子进程，保持逐项校验语义，仅让 recall 共用一次 `loadEditorEntries`。**判定**：git 子进程 6 → 4 次，相邻前后 `recall` -20.5% / `status` -23.7%（同期 `memver`/空 node 也有机器噪声，扣除后仍有明显净降）；不设硬性 CI 耗时门槛，保留快路径与组 42 回归断言。

## 阶段 3 A2/A8 实施结果（2026-12-19）

- **A2 状态 helper**：新增 `scripts/lib/state.mjs` 与 `jsonl.mjs` 的字节/行数/整组裁剪和去重追加 helper；`local/reflect` 观测账本（`presented/engine/misses/health/scale/bloat/metrics`）及消音时间戳、判噪/学习表迁移到统一 helper；文件格式与恢复关键状态未迁。状态文件全量清单与「纯观测可删 vs 恢复依据」区分见 [`docs/state-files.md`](../../docs/state-files.md)；阶段 0 盘点表中的 `local/reflect/*.jsonl`、`config-txn`、`tidy-pending`、`local/pending`、`pref-*`、`run/` 等均已收录。
- **A8 base 叶模块**：`text.mjs` / `date.mjs` / `output.mjs` / `errors.mjs` 已落地，`base.mjs` 保留 66 个导出 re-export 兼容；阶段 0 拆分图中的批次 1/2 已完成，批次 3（hook/guards/标记常量）按拍板不做大拆，仅冻结导出集合。
- **验收**：组 254 覆盖 helper 坏行/并发/只读与 base 导出冻结；`npm run check` 184/184；全量 `npm test` 5505/0（166.1s，6 worker）；`kom build` + `build --check` 通过（126 交付物 · v0.1.3 · `9c1ea5c3e4b8`）；`npm pack --dry-run` 131 文件 / 0 dev-only。

## 阶段 4 A5/A6 实施结果（2026-12-19）

- **A5**：`docs/error-visibility.md` 记录三级口径；`diagnostics.mjs` 提供 critical stderr / `KOM_DEBUG` degradable 留痕；T1 静默写点（lastver / writer / run / 登记册活跃刷新）改为 stderr 可见且不阻塞主命令；T2（search 观测、loops 记账、reflect 回流、尽力锁跳过）统一留痕出口；不机械删 catch。
- **A6**：`platform.mjs` 单点承载进程启动时间、路径大小写归一、目录链接类型、链接修复命令与浏览器/文件打开；平台探测不再散落于 `lock` / `host-write` / `install` / `repair` / `console` / `ui` 等模块；OS 假设用例显式 `skipIf` / 平台分支 / 真实路径替换，跨平台测试基线见 [`docs/cross-platform-test-baseline.md`](../../docs/cross-platform-test-baseline.md)。
- **验收**：组 255/256 通过；`npm run check` 187/187；全量 `npm test` 5536/0（181.3s，6 worker）；`kom build` + `build --check` 通过（128 交付物 · v0.1.3 · `5eaf15d15ed5`）；`npm pack --dry-run` 133 文件 / 0 dev-only。宿主协议与 10 个 hook 目标未改。
