# 03：沉淀联动——reflect 候选与协议文档

Status: resolved
Type: task
Blocked by: 01
优先级：P2

**要构建什么：** 把「日志里的踩坑结论」与「独立踩坑库」接上：`kom reflect` 新增「待沉淀坑候选」（只报告不自动写）；收尾协议与文档写明何时写 log、何时进 pitfalls；归档纪律与 `tidy` 边界。

对应 spec：`../spec.md` 卡 02/设计决定。

## 目标

1. `kom reflect` 报告新增一节「待沉淀坑候选」：扫近 `reflect.expCandidateDays`（沿用）日志「结论 / 踩坑」中含「原来是因为 / 根因 / 排查后定位 / 坑 / 教训」且带证据信号（commit 短哈希 / 路径 / 命令 / 报错串）的行；排除已收录（同标题归一化进 `pitfalls/*.md`）；输出 `文件:行号` 与建议命令 `kom pitfall add "…" --tech <tech>`（tech 无法确定就留 `<tech>`）；同时写 `local/reflect/pending-pitfalls.md`（无候选写「无候选」，与「没跑过」可分）。
2. `kom reflect --eval` / `metrics.jsonl` 扫描量行增加候选计数（不混入既有经验 / 缺词分母）。
3. 协议文档：`references/capture-rules.md` 新增「踩坑结论」两段落点（一行过程进 log；可复用四段式进 pitfalls）、`references/memory-architecture.md` 文件职责表补 `pitfalls/<tech>.md`、`SKILL.md` / `SKILL.en.md` 收尾清单补一句、`references/memory-hygiene.md` 写明归档与复核纪律。
4. `tidy` 只搬不删：`pitfalls/` 不参与日志裁剪；`已废弃` 条目的归档策略落为文档约定（或由 `review` 列出，不自动搬）。

## 验收标准

- [x] `reflect` 报告在零候选时也打印本节（区分扫过且干净 / 没跑）；候选带来源行号与建议命令。
- [x] 已收录（同标题）不重复提名；候选文件不写共享记忆层、不入 MEMVER；只读模式行为与既有 `reflect` 一致。
- [x] 四份文档与 `CHANGELOG.md` `[未发布]` 同步；新增自测组。

## Answer

2026-12-26 卡 03 完成（新增自测组 286；`npm run check` 225/225；全量 `npm test` 6788 通过 / 0 失败；不升版本、未自动提交）：

- **检测器**：`scripts/lib/reflect-read-extra.mjs` 新增 `findPendingPitfallCandidates(proj, scan)`——扫近 `reflect.expCandidateDays` 天日志「结论 / 踩坑」的 `- ` 行，须同时命中踩坑信号（`原来是因为` / `根因` / `排查后定位` / `坑` / `教训`）与证据信号（提交短哈希 / 路径 / 命令 / 报错串），才列为「待沉淀坑候选」；同一归一化标题跨日合并计数、最多留 3 处来源行号；排除 `pitfalls/*.md` 条目标题归一化已收录项（含全文归一化兜底）；`tech` 先按已有坑库文件 slug 唯一命中推断，再按项目 INDEX 栈标签唯一命中推断，否则留 `<tech>`；建议命令标题做 shell 双引号转义。只读面新增依赖 `pitfalls-read.mjs` 与 `registry-read.mjs`，已在组 117 `READ_LAYER` 登记。
- **报告与落盘**：`kom reflect` 报告无条件打印「待沉淀坑候选」节（零候选也打，写明 `扫描 N 篇日报未发现（零候选 ≠ 没扫）`），逐条给 `log/<文件>:<行号>`、证据类别与建议命令 `kom pitfall add "<标题>" --tech <tech>`；候选非零时报告不进「无候选」分支；同时写 `local/reflect/pending-pitfalls.md`（无候选写「无候选」，每次整文件覆盖，只报告不自动写踩坑库，不入 git / MEMVER）。扫描量行新增 `待沉淀坑 N 日报/M 条候选`；`metrics.jsonl` 的 reflect 行单列 `pitfall`（候选数）与 `scanned.pitfall`（日报数），与 `exp` / `missing` 分列不混入分母。
- **归档与 `tidy` 边界**：`tidy` 不读写 `pitfalls/`（新增回归断言：大日志触发裁剪后坑库文件逐字节不变）；`已废弃` 条目不自动搬、`review`/`recheck` 复核纪律成文。
- **文档**：`references/capture-rules.md` 新增「踩坑结论的两个落点」（log 一行过程 vs `pitfalls/<tech>.md` 四段可复用 + 待沉淀候选衔接）；`references/memory-architecture.md` 文件职责表补 `local/reflect/pending-pitfalls.md`（`pitfalls/<tech>.md` 行在卡 02 已补）；`references/memory-hygiene.md` 新增「踩坑库的归档与复核纪律」；`references/command-reference.md` 同步 reflect/tidy/pitfalls 段；`SKILL.md` / `SKILL.en.md` 收尾清单补「带证据的技术坑用 `kom pitfall add` 进 `pitfalls/<tech>.md`」并在 8KB 预算内压缩排版；`CHANGELOG.md` `[未发布]` 登记。
- **自测组 286**（`scripts/selftests/groups-ct.mjs`）：零候选也打印与「无候选」文件、信号 + 证据双条件、已收录 / 无证据 / 非结论区 / 窗口外排除、来源行号与跨日计数、tech 推断与 `<tech>` 占位、建议命令、pending 文件不入 MEMVER 且不自动写坑库、metrics 分列、已收录后重跑不再提名、只读拒收零写入、tidy 不碰坑库、文档 / CHANGELOG 同步守卫。

## Comments

- 2026-12-26：实现时按卡片口径落成「信号词 + 证据信号必须同时命中」；`kom reflect --eval` 本身没有扫描量行，候选计数落在 `kom reflect` 报告扫描量行与 `metrics.jsonl` reflect 行（`pitfall` / `scanned.pitfall`），`--eval` 度量口径未改。`SKILL.en.md` 接近 8KB 线，新增收尾句后同时压缩了既有冗词并保留组 125 的 `keep the path` / `evidence pointer` 口径。
- 2026-12-27：复审修复——`kom reflect --eval` 补齐待沉淀坑扫描量：`cmdEval` 调 `findPendingPitfallCandidates` 输出 `扫描量 · 待沉淀坑 N 条候选（扫描 M 篇日报；只报告不写入，明细见 kom reflect）`，metrics 行记 `pitfall` 与 `scanned.pitfall`（不进评分分母）；`reflect-project.mjs` 写 `pending-experience.md` / `pending-pitfalls.md` 失败由静默 catch 改为 `debugDegraded`（T2 fail-open 留痕）；`docs/state-files.md` 与组 254 补 `local/reflect/pending-pitfalls.md`、`local/pitfall/<date>.md` 登记；`review` 复核报告同步补「已废弃」分区说明。
