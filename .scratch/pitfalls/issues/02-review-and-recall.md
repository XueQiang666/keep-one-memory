# 02：回顾——开场露出、定期 / 版本复核、检索进入

Status: resolved
Type: task
Blocked by: 01
优先级：P1

**要构建什么：** 让坑在「动工前」与「技术升级时」主动回到视野：`recall` 按改动范围注入命中条目摘要；`kom pitfall brief --for <路径…>` 单独查询；`kom pitfall review` 定期复核报告与 `recheck` 复核/标修复；`search --scope pitfalls` 纳入检索。

对应 spec：`../spec.md` 卡 02。

## 目标

1. `kom pitfall brief [--for <路径或模块>…] [--tech <slug>]`（只读）：按 `范围` 字段匹配给定路径（缺省取 git 未提交 / 近期触及路径）列出有效条目的 ID + 症状标题 + 正解一句；无命中给一行计数；全文仍读文件 / `show`。
2. `kom recall` / `boot` 注入：有命中时加 `PITFALL` 行（ID + 标题，上限走 `recall.pitfallMaxItems` 与 `recall.pitfallDigestKB`，超限给「另有 N 条」与读取路径）；无 pitfalls 或零命中不打扰（最多一行计数，可折叠进观测行）；`--verbose` 展开；只读契约不变。
3. `kom pitfall review [--tech <slug>] [--ver <版本>] [--mark]`：列出超 `pitfall.reviewDays` 未复核、待复核、已修复、四段未补全的条目；报告落 `local/pitfall/<日期>.md`（不入 git / MEMVER）；`--mark` 把到期条目标 `待复核`；`--ver <版本>` 与技术文件头版本不同时把旧版本条目列入复核；只报告不删条目。
4. `kom pitfall recheck <ID> [--ok|--stale|--fixed [版本]]`：更新 `复核` 日期 / `状态`（写锁 + 对账）。
5. `kom search --scope pitfalls` 纳入 `pitfalls/*.md` 条目（按条目切分，复用现有一行一条 / `--index` / `--show`）；`kom search` 默认全类别时也能搜到且不影响既有评分口径。
6. `config.defaults.json` 新增 `pitfall.reviewDays`（默认 30）、`recall.pitfallMaxItems`、`recall.pitfallDigestKB`；文档与自测组同步。

## 约束

- 注入不超过预算，不挤占必读集；未命中不报警；入口保持只读（不写 lastver 之外的状态）。
- 确定性匹配：按 `范围` 路径前缀 / 技术 slug，不做语义打分、不调模型。
- 不升版本；`CHANGELOG.md` `[未发布]` 登记。

## 验收标准

- [x] `brief` / `recall` 命中与不命中行为、预算截断与「另有 N 条」均有用例。
- [x] `review` 能识别超期、版本漂移、`[待补]` 与 `已修复`；`recheck` 更新正确且幂等；`local/pitfall/` 不入 MEMVER。
- [x] `search --scope pitfalls` 命中条目并保持现有 `--scope` 行为与度量口径；新增自测组。

## Answer

2026-12-26 卡 02 完成（新增自测组 285 全过；`npm run check` 224/224；全量 `npm test` 6744 通过 / 0 失败）：

- **只读解析面**：新建 `scripts/lib/pitfalls-read.mjs`（依赖仅 `base` / `markdown` / `git`，登记进组 117 `READ_LAYER` 与 recall 白名单）：条目解析（跳过围栏、缩进续行、块不串入下一条标题）、`范围` 拆分与路径前缀 / 模块匹配、`changedPaths`（`git status --porcelain -uall` 排除记忆层；干净时退回最近提交路径）、`briefPitfalls`（只列 `有效`，统计该技术 / 全库有效总数）、`reviewPitfalls`（超期 / 待复核 / 已修复 / 四段未补全 / 版本漂移，排除已废弃）、报告路径 `local/pitfall/<日期>.md`；`pitfalls.mjs` 改为复用并 `export *` 兼容旧导出。
- **`kom pitfall brief`**：`--for` 可重复（`args.mjs` `REPEATABLE_VALUE_OPTIONS` 增 `for`，兼收位置参数；缺省取 git 现场改动 / 最近提交）、`--tech` 收窄；命中输出 `ID · 标题 · 正解：<首句 80 字>`，无命中一行计数退出 0；纯读零写入，`kom.mjs` 只读模式放行 `brief`。
- **`recall` / `boot` 注入**：`recall.mjs` 在最近决策后按现场改动路径匹配有效条目，命中才输出 `PITFALL <kom-memory-data>{"text":"<ID> · <标题>"}</kom-memory-data>`；条数 `recall.pitfallMaxItems`（默认 5，0=关闭，`--verbose` 全量）与字节 `recall.pitfallDigestKB`（默认 2KB）双向截断并给 `# PITFALL 共 N 条（已注入 k 条，另有 N-k 条未注入；…）`；`injection.mjs` 将 `PITFALL` 行与计数行归入摘要组（可省略、预算计入），数据帧协议登记 `PITFALL`；无踩坑库 / 零命中零输出。
- **`kom pitfall review`**：`--tech` / `--ver` / `--mark`；识别超 `pitfall.reviewDays`（默认 30 天）未复核、待复核、已修复、四段未补全与文件头版本漂移（非已废弃）；报告写 `local/pitfall/<日期>.md`（不入 git / MEMVER，只报告不删条目）；`--mark` 加锁把超期条目原地改 `待复核`（幂等，写后对账 / 写者登记）。
- **`kom pitfall recheck <ID>`**：`--ok|--stale|--fixed [<版本>]` 互斥且必选，更新 `状态`（`有效` / `待复核` / `已修复(@版本)`）与 `复核` 日期；无变化幂等回「复核无变化」；写锁 + 写前对账，错误路径零写入。
- **`kom search --scope pitfalls`**：`markdown.searchUnits` 新增 `pitfall` 整节模式（`## <ID> <标题>` 连同四段同属一个检索单元，跨四段 AND）；`search.mjs` 目标枚举纳入 `pitfalls/*.md`、`SCOPES` 与范围文案补 `pitfalls`，复用既有逐条 / `--index` / `--show` / `--around` 与排序度量口径。
- **配置**：`config.defaults.json` 增 `pitfall.reviewDays`（30）、`recall.pitfallMaxItems`（5）、`recall.pitfallDigestKB`（2KB），组 78 参数数量 62 → 65；文档与 `CHANGELOG.md` `[未发布]` 同步；自测组 285 覆盖全部验收点。

## Comments

- 2026-12-26：实现期修复——`parsePitfallEntries` 原先在识别新标题前先把行压进上一条 block，导致上一条 `show` 原文串入下一条标题；改为先判标题再压块。`changedPaths` 用 `-uall` 展开未跟踪目录，避免新建文件被收成目录名而匹配不到 `范围`；`pitfalls.mjs` 重构后补回头部 `fs` / `path` import 与 `TECH_RE`，组 283 恢复全绿。`briefPitfalls` 的 `totalValid` 与命中过滤解耦（无命中时仍报该范围有效总数而非 0）。`review --mark` 依赖 MEMVER 对账，测试经 `kom config set` 覆盖 `pitfall.reviewDays` 而不是裸写 `config.json`。组 144 `ADR_GUARDS` 的 search 规则同步识别新增 `pitfall` 切分选项并在变异时两处 `adr` 一起移除。
- 2026-12-27：复审修复——`briefPitfalls` 目标集为空（非 git 且无可退回最近提交 / `--for` 全空）时 0 命中，不再把空目标当通配列全库；`recentChangedPaths` 更名并明确「含干净时退回最近提交」语义；`reviewPitfalls` 增 `deprecated` 分区（报告 `## 已废弃（N）` 与终端摘要计数，铭死「已废弃留原文件不自动搬、review 可见」）；`review` 版本漂移分区排除已废弃；`injection.mjs` 分区修正：`PITFALL` 行归摘要组（可随摘要省略并清理悬空 `# PITFALL 共` 行）、`LIKE` 行归提醒组（不计入数据组），组 285 增注入分区回归。
