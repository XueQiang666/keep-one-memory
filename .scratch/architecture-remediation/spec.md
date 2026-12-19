# 架构缺陷 A1–A8 收敛排期（2026-12-19）

Status: done（阶段 0/1/2/3/4 已完成）

- 来源：外部独立复核提出的 8 条架构缺陷（A1–A8），经同日代码级复核（结论与修正见 `.scratch/review-defect-remediation/spec.md`）。
- 范围：**只排期与拍板，不改代码**；经拍板后由 `/to-tickets` 逐阶段拆卡实施。
- 基线：v0.1.3（开发仓 `8a9e4a8` / `7a37d3e`）。当前体量：`scripts/lib` 88 个模块 / 21,534 行，自测 71 个分组文件 / 22,620 行。
- 关联：`.scratch/review-defect-remediation/spec.md`（B1–B6 已 resolved，其中 B1/B3/B6 已消掉 A1/A7 的直接诱因）、`docs/plan/2026-12-13-overdesign-remediation-roadmap.md`（已收口；O-03/O-04 已拍板撤销/保留，本轮不重开）、`.scratch/kom-optimization/spec.md`。
- 口径：不新增功能、不引入依赖、不改 Markdown 唯一事实源与零依赖定位；纯重构卡片要求行为零变化（输出 / 落盘 / 退出码不变）；不自行升版或提交。
- 阶段 0 产出：`phase0-baseline.md`（只读基线：A1 副本清单、A2 状态账本盘点、A4 本机耗时与 git 调用计数、A5 catch 初筛、A6 OS/宿主耦合面、A8 base 拆分图）。

## 拍板结论（2026-12-19，按建议逐项）

1. **A1 范围**：只收阶段 0 清单里的高重复项（分区标题、日志标题表、列表/勾选框剥离助手），不做全仓一次性重写。
2. **A7 同步方式**：`export-release` 直接 import `DEV_ONLY_PREFIXES`/`isDevOnlyDeliverable` + 自测守卫强制 `package.json files` 对齐；不自动生成 `files` 字段。
3. **A4 目标**：先记录本机基线，只做低风险合并/缓存并附优化前后读数；不设硬性 CI 耗时门槛。
4. **A3 方式**：先守卫、逐命令试点（选项元数据单点供解析/帮助共用，文档保留手写并用测试守卫一致）。
5. **A2 边界**：只做盘点 + 公共 helper；不迁移既有状态文件格式。
6. **A8 拆分**：先冻结 `base.mjs` 新增导出 + 只拆纯工具叶模块（保留 re-export 过渡）；不做大爆炸迁移，按实际触及分批迁。
7. **A5/A6 支持面**：A5 按 T1 必须可见 / T2 观测可降级 / T3 探测清理 fail-open 三类分级（不机械删 `catch`）；A6 维持 10 宿主矩阵不缩减，测试以 Windows 本机 + Linux CI 为准，OS 语义用例显式标注/条件跳过并写原因。
8. **阶段放行**：逐阶段放行；本轮只放行阶段 0（已完成），阶段 1 及以后待逐段拍板。

## 复核证据摘要（抽查，非全量）

| 编号 | 问题 | 本次可核实证据 | 复核边界 |
|---|---|---|---|
| A1 | Markdown 不是单点：list / fence / checkbox / section / 快照 / 完成态 / 日期解析散落各模块 | `markdown.mjs` 已收口 `fenceStates` / `sectionBounds` / `itemBlocks` / `firstOpenItem` / `doneState` / 快照四件套，多数模块已改用；但**分区标题字面量仍各写各的**：`/^##\s*当前焦点/` 在 `capture`、`drift`、`loops`、`memory-stats`、`memory`、`recall` 各自出现；`logs.mjs` 另有自己的分区表；列表/勾选框少数私有正则仍在。B1（`wrapup`）与 B3（`capture`）是已修的直接后果 | 未逐模块清点全部正则副本，A1 卡片开工前先做一次清单 |
| A2 | 状态与账本过度分散（至少二十种落盘状态各带读改写/prune/锁/去重语义） | 复核列出的 `.kom-lastver.json`、`run/`、`local/pending/`、`metrics/presented/hits/engine/misses/health/scale/bloat/assertions/receipts`、`tuning.jsonl`、`config-txn.json`、`dismissed/learned/...`、`pref-*`、`batches/.current`、`wrapup-dismiss.json` 等形态与代码结构相符；本次未逐本验证 | 本次未逐本清点数量与重叠语义，阶段 0 需先出全量盘点表 |
| A3 | CLI 面四处、参数表四张 | `args.mjs` 确认四张并行表（`VALUE_OPTIONS` / `BOOL_FLAGS` / `CMD_SWITCHES` / `BATCH_SWITCHES`）；`usage.mjs` 235 行、`kom.mjs` 顶部手写命令文档、`SKILL*.md`、`references/command-reference.md`（257 行）同存；新增命令/开关需同步 5–6 处，靠自测钉住 | 未逐一统计每个开关的同步点数 |
| A4 | 开场热路径偏重 | `recall` 走 `gitScene` / `gitWorktrees`，`git.mjs` 每个查询各起一次 `execFileSync('git')`；整层 `memVersion` 哈希、编辑器指令文件探测（`pointerPathProblems` / `inlinePrefProblems`）每会话都跑。复核给的 Linux 沙箱中位：空 node 23ms、`kom memver` 116ms、`kom recall` 413ms | 本次未在 Windows 本机复测耗时，阶段 0 先建基线 |
| A5 | fail-open 文化（尽力而为/静默降级） | `scripts/lib` + `scripts` 中 `catch` 相关行 321（含注释与 `catch(e)`，复核口径约 210 处 `catch {}`）；已有 `health.jsonl` 事后观测，但真实故障仍易沉底 | 未逐处分级；需先定「critical / degradable」判据 |
| A6 | 跨平台 / 多宿主耦合 | `lock.mjs:51` Linux 走 `getconf`、`:55` Windows 走 `powershell.exe`；hook 支持 10 个宿主（JSON / TOML / PowerShell 引号等）；复核提到 Linux 沙箱全量自测末尾 4–6 条失败全是 Windows 语义假设（悬空 junction、dsh PowerShell 引号、`group240` 依赖仓库目录名） | 未逐项复跑 OS 耦合用例；本机为 Windows |
| A7 | 交付双源、三套白名单 | 交付面仍有三份口径：`package.json files`（B6 已改为白名单 + 负向模式，`npm pack` 125 文件 / 0 dev-only）、`deliverable.mjs` 的 `DEV_ONLY_PREFIXES`、`export-release.mjs:219` 的 banned 清单；`dist/skill` 在 `.gitignore` 与仓库整目录并行 | 三者当前内容一致，但靠自测与人工同步，尚未单点 |
| A8 | `base.mjs` 成了耦合枢纽 | 73 个 lib 模块 import `base.mjs`；`base.mjs` 264 行，既含输出（`ok/info/warn`）、错误类型、日期、文本工具、注入助手，又转发 `runtime` / `editors` / `io` 的符号 | 未统计拆分后需改的调用方扩散面（预计 70+） |

## 目标与边界

**目标**：把「反复产生同类缺陷的结构面」收成单点或可守卫的契约，让后续改动不再靠记忆同步多处；先降缺陷源与维护成本，不追求把 88 模块重写成平台。

**明确不做**

- 不重开 O-03/O-04（多机、团队、console/ui 保留决定）；不删功能。
- 不为 A2 直接迁移历史状态文件格式（先盘点、先抽公共 helper，格式迁移另行拍板）。
- 不为 A6 重写宿主协议或缩减已支持宿主矩阵；不把 Windows/Linux 语义差异强行抹平。
- 不在本排期内升版本、提交或推送；改动进 `CHANGELOG.md` 的 `## [未发布]`，由用户点名后发版。

## 排期总表（建议）

| 编号 | 建议优先级 | 建议阶段 | 产出形态 | 需先拍板 |
|---|---|---|---|---|
| A1 结构解析单点 | P0 | 阶段 1 | 分区/条目/勾选框/日期等剩余副本收口到 `markdown.mjs` 或新结构模块；行为零变化 | 是（收口范围） |
| A7 交付白名单单点 | P0 | 阶段 1 | `DEV_ONLY_PREFIXES` 作为唯一源，`package.json files` / `export-release` 从它派生或由守卫强制一致 | 是（白名单同步方式） |
| A4 开场热路径 | P1 | 阶段 1（先度量）→ 阶段 2（优化） | 基线读数 + 低风险合并（减少重复 git 子进程、延迟探测）；设可量化门槛 | 是（是否投入/目标） |
| A3 CLI 与文档单点 | P1 | 阶段 2 | 选项元数据单点或同步守卫；`args` 四表逐步收成声明式；usage/文档由单点派生或守卫 | 是（生成 vs 仅守卫） |
| A2 状态与账本收敛 | P1 | 阶段 3（先盘点） | 全量状态文件盘点表 + 公共读写/prune/去重 helper；不做格式迁移 | 是（是否合并状态） |
| A8 `base.mjs` 拆分 | P2 | 阶段 3 或 4 | 分叶拆分（输出/错误/日期/文本/注入），`base` 保留兼容 re-export 过渡，逐批迁调用方 | 是（是否值得做） |
| A5 fail-open 分级 | P2 | 阶段 4 | 错误分级清单 + critical 类可见化；不盲目删 `catch` | 是（分级政策） |
| A6 跨平台/多宿主耦合 | P2 | 阶段 4 | 平台探测抽层、OS 假设测试标注/隔离、跨平台自测基线 | 是（支持矩阵） |

## 分阶段工作项（草案，待拍板后拆卡）

### 阶段 0：基线（只读，不改代码）

- **A1 清单**：扫描 `scripts/lib/*.mjs` 中仍自写的分区标题、列表/勾选框、条目日期、换防快照正则，产出「副本 → 归属契约 → 是否可收口」表。
- **A2 盘点**：列出全部落盘状态文件/账本（路径、格式、读方、写方、prune/锁/去重语义、是否在 `local/`、是否入 MEMVER），标出重叠与可合并候选。
- **A4 基线**：在本机 Windows 与（如可得）Linux 沙箱记录 `node -e ""`、`kom memver`、`kom recall`、`kom status` 耗时与 git 子进程次数；给出热点归因。
- **A5 分级**：给现有 `catch` 标出「用户可见故障 / 降级可接受 / 观测账本」三类，找出沉底的 critical 路径。
- **A6 基线**：列出测试中的 Windows/OS 假设用例与宿主协议耦合点；确定支持矩阵与跳过/标注规则。
- **A8 拆分图**：按导出符号依赖列出 `base.mjs` 可先拆的叶模块与调用方迁移批次。

阶段 0 产物只写文档/清单，不改生产代码。

### 阶段 1：结构单点与交付口径（A1、A7、A4 度量）

- **A1**：把阶段 0 确认的高重复分区/条目解析统一到 `markdown.mjs`（或 `markdown.*` 子模块）；`capture` / `drift` / `loops` / `memory-stats` / `memory` / `recall` / `logs` 等分标题字面量收成共享常量或 `sectionBounds` 调用；行为与输出逐字节不变。
  - 验收：清单内副本全部收口或标注「保留且写理由」；全量自测通过数不降；`G117` 依赖白名单同步；新增/更新结构契约单测。
- **A7**：以 `deliverable.mjs` 的 `DEV_ONLY_PREFIXES` 为唯一源：
  - 方案 A（推荐）：`export-release.mjs` 直接 import `DEV_ONLY_PREFIXES`/`isDevOnlyDeliverable`，不再手写 banned 清单；`package.json files` 负向模式由自测守卫与 `DEV_ONLY_PREFIXES` 逐项对齐（B6 已加守卫，补到「新增前缀必须同步」）。
  - 验收：三处口径一致由单测证明；`npm pack --dry-run` 仍 0 dev-only；`export-release` 导出文件清单不变。
- **A4**：若基线显示 git 子进程/全层哈希占大头，评估低风险合并（如 `gitScene` 合并 `rev-parse`/`status`/`log`，或读侧缓存已有结果），先在 `recall` 上落地并复测；不达门槛就不改。

**阶段 1 实施结果（2026-12-19，首批四卡已完成）**

- **A1-1 分区标题单点**：`markdown.mjs` 新增 `SECTION_CURRENT_FOCUS_RE` / `SECTION_NEXT_RE` / `SECTION_NOTES_RE` / `SECTION_DONE_RE` / `SECTION_PENDING_RE` / `SECTION_EXPIRED_NEXT_RE` / `SECTION_EXPERIENCE_RE` / `SECTION_RESIDUE_RE`（均带 `m` 标志，兼容逐行与整篇匹配）；`capture` / `drift` / `loops` / `tidy` / `ui` / `memory` / `memory-stats` / `batch` / `recall` / `reflect-read-extra` 已全部迁移，行为与输出不变。低频结构标题 `wire.mjs` 沟通与协作、`registry*.mjs` 一句话定位按基线保留各自定义。
- **A1-2 日志分区标题单点**：`markdown.mjs` 新增 `LOG_SECTION_RULES` / `LOG_HEADING_ORDER` / `logSectionOf`；`logs.mjs` 的 `LOG_TRIM_SECTIONS`、`log-append.mjs` 的 `LOG_HEADINGS` / `LOG_SKELETON` / 换防判断、`recall.mjs:474`、`reflect-read-extra.mjs:419` 全部由同一份日志契约派生；组 40 契约测试改为从 `markdown.mjs` 读取四个分区标题校验模板。
- **A7-1 交付白名单单一来源**：`export-release.mjs` 的落地自查改为复用 `deliverable.mjs` 的 `isDevOnlyDeliverable`，banned 只保留仓库侧路径；组 195 新增 `DEV_ONLY_PREFIXES` 逐前缀探针与 `export-release.mjs` 单点复用断言；`npm pack --dry-run` 仍 125 文件 / 0 dev-only。
- **A4-1 热路径试点**：`gitScene` 合并前两条 `rev-parse`（失败/非仓库/unborn 回退独立探测，语义不变）；本机复测见 `phase0-baseline.md`「阶段 1 A4-1 复测」——git 子进程 7 → 6 次，`recall` 中位 233.0 → 189.7ms、`status` 269.2 → 208.7ms（同机 `memver` 62.3 → 56.4ms，含约 10% 环境漂移）。结论：合并收益真实且低风险，保留；阶段 2 继续按同基准评估 `rev-list` / `worktree` 查询的合并或同进程缓存，不设硬性 CI 耗时门槛。
- **验证**：`npm run check` 177/177 通过；全量 `npm test` 5348/0（137.0s，6 worker）；`kom build` + `build --check` 通过（120 交付物 · v0.1.3 · `0cb01ceec882`）；`npm pack --dry-run` 125 文件 / 0 dev-only。

### 阶段 2：CLI 面与开场路径（A3、A4 收尾）

- **A3**：把命令/开关元数据收敛为一个声明源（选项名、是否带值、所属命令、帮助文案），`args.mjs` 四表、`usage.mjs`、`kom.mjs` 顶部文档、`command-reference.md` 中至少解析与帮助部分由单点驱动；文档若暂不自动生成，补「文档与单点一致」自测守卫。先选 1–2 个命令试点，不一次性全量迁移。
  - 验收：新增一个测试开关只需改 1–2 处；现有 unknown-flag / 合法清单文案不变；自测覆盖。
- **A4**：按阶段 1 结论完成优化（如减少 git 调用、延迟编辑器探测）；给出优化前后同一基准读数与回归保护（若做 perf 门槛需防止 CI 抖动误报，可只做软阈值提示）。

**阶段 2 实施结果（2026-12-19，A3 试点 + A4 收尾已完成）**

- **A3 CLI 声明源试点**：新增 `scripts/lib/cli-spec.mjs`，声明 `focus` / `log` 两个命令的选项名、带值性、所属命令、帮助文案与 usage 帮助段；`args.mjs` 的 `VALUE_OPTIONS` / `BOOL_FLAGS` / `CMD_SWITCHES` 由声明派生（非试点命令保留旧表），`usage.mjs` 的 `focus` / `log` 段由声明生成且 `kom --help` 输出逐字节不变；`references/command-reference.md` 保留手写，组 28 校验每个声明开关在白名单/帮助/命令参考/顶部文档一致，组 70 同步读取声明源。新增开关只需改声明源 + 参考文档两处。
- **A4-2 热路径收尾**：`git.mjs` 新增 `hasLinkedWorktrees`（主仓库 `.git` 目录且无 `.git/worktrees` 返回 false，`siblingDigests` 免起 `git worktree list`）；`memory.mjs` 的 `repoId` 对普通仓库 `.git` 目录与 linked worktree 的 `gitdir: .../worktrees/<name>` 走文件系统快路径，环境变量改写 / 子模块 / 父仓库回退 `git rev-parse --git-common-dir`；`recall` 指针与内联偏好自检共用一次 `loadEditorEntries`。本机相邻前后复测见 `phase0-baseline.md`「阶段 2 A4-2 复测」——git 子进程 6 → 4 次，`recall` 261.7 → 208.0ms、`status` 304.3 → 232.3ms（对照 `memver` 71.7 → 68.7ms）。编辑器探测实测约 3ms/次且为每会话必达校验，保持行为不变，仅合并配置读取；不设硬性 CI 耗时门槛。
- **验证**：`npm run check` 178/178 通过；全量 `npm test` 5394/0（182.8s，6 worker）；`kom build` + `build --check` 通过（121 交付物 · v0.1.3 · `786d1f38804c`）；`npm pack --dry-run` 126 文件（新增 `cli-spec.mjs`）/ 0 dev-only。

### 阶段 3：账本与基础模块（A2、A8）

- **A2**：基于阶段 0 盘点表，先抽公共 helper（JSON/JSONL 原子读改写、损坏行处理、prune、去重/锁约定），把重复实现（尤其是 `local/reflect/*.jsonl` 一族）收敛到 helper；**不迁移既有文件格式**，需要合并的状态文件单独拍板。
  - 验收：helper 有单测（坏行/并发/只读）；调用方行为不变；状态文件清单在文档里可查。
- **A8**：按阶段 0 拆分图分叶迁移：先拆纯工具（文本/日期/输出），`base.mjs` 保留 re-export 兼容；每批迁移后更新 `G117` 依赖白名单并跑全量自测。若拍板为「不做大拆」，只做「base 不再新增导出 + 新代码走叶模块」的守卫。

**阶段 3 实施结果（2026-12-19，A2 + A8 已完成，仅做盘点落地与公共 helper，不迁格式）**

- **A2 状态公共 helper**：新增 `scripts/lib/state.mjs`（`parseJsonOr` / `readJsonStrict` / `readJsonSafe` / `plainObject` / `writeJsonPretty` / `readDismissTimestamp` / `writeDismissTimestamp`）；`jsonl.mjs` 增补 `jsonlByteSize` / `trimJsonlLinesByBytes` / `trimJsonlLinesByCount` / `trimJsonlLineGroups` / `appendJsonlUnique`。观测账本一族收敛：`presented`（按天 + 字节裁剪）、`engine`（同文件同原因去重追加）、`misses`（字节/天数裁剪）、`health`（字节裁剪）、`scale` / `bloat`（按 run 整组保留）、`metrics`（按行数保留）共用裁剪/去重 helper；`hits` 继续走 `appendJsonl`。判噪/学习表（`candidates` / `learned`）走 `state` JSON helper 与无原型对象；`stale` / `wrapup` / `prefs` / `reflect-read` / `reflect-governance` 的消音时间戳共用一套 schema helper，文件名与落盘格式不变。`local/reflect/*.jsonl` 既有格式、恢复关键文件（`tidy-pending` / `config-txn` / `local/pending`）与 `local/reflect/*.jsonl` 合并均未迁移。状态文件清单见 [`docs/state-files.md`](../../docs/state-files.md)（含可删观测账本 vs 恢复依据区分）。
- **A8 base 叶模块拆分**：新增 `text.mjs`（8 个文本/校验工具）、`date.mjs`（5 个日期工具）、`output.mjs`（6 个输出工具）、`errors.mjs`（6 个错误分级原语）；`base.mjs` 保留 66 个既有导出作为兼容 re-export（含 io/runtime/editors 再导出），仅保留 hook 输入、写保护护栏与标记常量，不再自带已迁出实现。`G117` 只读层白名单同步 `reflect-read` / `wrapup` 的 `state` 边；组 132 的 `fail` 源码守卫改查 `output.mjs`。
- **测试与验证**：新增组 254（`scripts/selftests/groups-bo.mjs`）：JSON helper 缺失/坏内容/不可读严格抛错与安全降级、无原型保护、时间戳 helper；JSONL 字节/行数/整组裁剪、坏行保留、`appendJsonlUnique` 去重、3 进程锁内并发去重；`base` 导出集合冻结、叶模块符号同一实现、叶模块不反向依赖 `base`、`base` 不再自带迁出实现、状态清单文档关键条目。`npm run check` 184/184；全量 `npm test` 5505/0（166.1s，6 worker）；`kom build` + `build --check` 通过（126 交付物 · v0.1.3 · `9c1ea5c3e4b8`）；`npm pack --dry-run` 131 文件 / 0 dev-only。

### 阶段 4：弹性与跨平台（A5、A6）

- **A5**：按阶段 0 分级，把 critical 类 catch 改为可观测（统一走 `health`/错误输出/退出码），degradable 类保留并注明原因；不机械删 `catch`。
- **A6**：把 `lock.mjs` 等平台探测抽成可注入模块（便于测试）；为 OS 相关自测建立明确的 skip/条件标注，补一份跨平台测试基线；不改变已支持宿主的协议契约。

**阶段 4 实施结果（2026-12-19，A5 + A6 已完成；宿主协议未改）**

- **A5 失败可见性分级**：新增 `scripts/lib/diagnostics.mjs`（`reportCritical` / `debugDegraded` / `debugSkipped`）与 [`docs/error-visibility.md`](../../docs/error-visibility.md)，按 T1 critical / T2 degradable / T3 探测清理三类复核；`writeTextQuiet` 返回布尔并支持 `onError`；lastver / writer / run / 全局登记册刷新等 T1 静默写点失败经 `reportCritical` 写 stderr 而不破坏 stdout 载荷，`search` / `loops` / `reflect` / 尽力而为锁跳过等 T2 点统一 `KOM_DEBUG` 留痕出口；既有已可见的 catch（配置事务、锁释放、账本写失败等）保持原状，不机械删除 `catch`。
- **A6 可注入平台层与跨平台基线**：新增 `scripts/lib/platform.mjs`，集中 `processStartMs`（Linux `/proc` / Windows PowerShell FileTime / POSIX `ps` 注入分支）、`lowerPath`、`linkType`、`linkRepairCommand`、`openTarget`；`lock` / `memory` / `learned` / `project` / `registry-read` / `repair` / `sync` / `host-write` / `install` / `deploy-inspect` / `console` / `ui` 改用平台单点，10 个 hook 宿主目标与配置格式不变。夹具新增 `skip` / `skipIf` 与跳过理由汇总；组 109/171/26/240/235 等 OS 假设改为显式标注或路径替换，目录链接类型统一平台分支。跨平台测试基线见 [`docs/cross-platform-test-baseline.md`](../../docs/cross-platform-test-baseline.md)。
- **测试与验证**：新增组 255/256（`scripts/selftests/groups-bp.mjs`）覆盖 `writeTextQuiet` 返回值/回调、stderr 净化、默认静默与 `KOM_DEBUG=1` 留痕、lastver/writer 失败时主命令成功且 stderr 可见；平台函数分平台输出与注入计算、`lock.mjs` 源码守卫、跨平台文档。`npm run check` 187/187；全量 `npm test` 5536/0（181.3s，6 worker，Windows 本机 0 跳过）；`kom build` + `build --check` 通过（128 交付物 · v0.1.3 · `5eaf15d15ed5`）；`npm pack --dry-run` 133 文件 / 0 dev-only。

## 验收与门禁（每张卡）

- `npm run check` 通过；全量 `npm test` 不引入新失败（开工前记录本机基线；OS/环境相关失败单列并记录原因，不混入回归判定）。
- 纯重构卡：行为零变化（输出/落盘/退出码）；涉及输出的改动必须有对应的定向用例与 `CHANGELOG.md` `## [未发布]` 记录。
- 新增依赖边同步登记 `G117` 只读层白名单（[groups-u.mjs](../../scripts/selftests/groups-u.mjs)）。
- 不升版本、不自动提交/推送；发版按 `AGENTS.md` 与 `docs/release/README.md` 另行点名。

## 需拍板项

1. **A1 收口范围**：只收阶段 0 清单里的高重复项（推荐），还是要求全仓结构解析一次性归到 `markdown.mjs`？
2. **A7 白名单同步方式**：`export-release` 直接 import `DEV_ONLY_PREFIXES` + 测试守卫强制 `package.json files` 对齐（推荐），还是改为生成 `files` 字段？
3. **A4 是否立性能目标**：只做低风险优化并附读数（推荐），还是设硬性耗时门槛？
4. **A3 生成还是守卫**：文档/usage 由单点生成，还是保留手写 + 一致性自测守卫（推荐先守卫、逐命令试点）？
5. **A2 边界**：只做盘点 + 公共 helper（推荐），还是允许合并/迁移状态文件格式？
6. **A8 是否做拆分**：分叶拆分并保留 re-export 过渡（推荐放阶段 3），还是只冻结新增导出？
7. **A5/A6 支持面**：错误分级政策与宿主/OS 支持矩阵由谁定（建议纳入阶段 0 产出后逐项确认）。
8. **阶段放行**：本排期是否按「阶段 1 → 2 → 3 → 4」逐段放行，每段完成并回填日志后再拍板下一段（推荐，与既有分阶段排期习惯一致）。

## 建议执行顺序

阶段 0（只读基线）→ 阶段 1（A1、A7、A4 度量）→ 阶段 2（A3、A4 收尾）→ 阶段 3（A2、A8）→ 阶段 4（A5、A6）。每条卡片先给证据与验收，再动代码。
