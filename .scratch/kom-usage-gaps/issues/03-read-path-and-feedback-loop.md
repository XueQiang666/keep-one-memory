# UG-03 读路径可观测性与检索截断

Status: ready-for-agent
Type: task
Blocked by: 无

- 来源：记忆写入量正常，但 search 使用率、命中反馈偏低；命中长日志时结果被截断，读路径最后一步仍要开文件。
- 优先级：P1（决定“记忆有没有用”能不能被证明；可与 UG-04 并行）
- 预估：0.5 天
- 落点：`scripts/lib/health.mjs`、`scripts/lib/search.mjs`、`scripts/lib/recall.mjs`

## 现状与证据

- recall / search（近 30 天）：自身 101 / 59，lens 119 / 20，Lovebird 5 / 2（截至 2026-12-11）。recall 是 hook 带起来的，search 才是“条目级检索比盲读快”的卖点。
- 命中反馈：自身 7 次 / 2 文件，lens 4 次 / 4 文件，其余项目无记录；`usedAuto` 判定几乎没有数据。
- **已有能力，不重复造**：
  - `boot` 已注入 reflect 提醒（按新信号触发、可 `--stale-ok` 消音，[scripts/lib/recall.mjs:369](file:///D:/workspace/keep-one-memory/scripts/lib/recall.mjs#L369)）；
  - `kom reflect --apply --words` 已能把缺词候选登记为 glossary 词条（[scripts/lib/reflect-project.mjs:195](file:///D:/workspace/keep-one-memory/scripts/lib/reflect-project.mjs#L195)）；
  - `kom status` 已有“展示信号”行。
- 真正缺的两件：
  - `kom status` 没有把“读路径”合成一句结论，指标分散在展示信号、命中反馈、reflect 三处；
  - `kom search` 命中长日志时用 `…[行内省略]` 截断（[scripts/lib/search.mjs:121](file:///D:/workspace/keep-one-memory/scripts/lib/search.mjs#L121)），且没有“本次命中几条、几条被截断”的收尾统计。

## 目标

1. `kom status` 用一段话说清“这个项目的记忆最近被读过吗、读得有效吗”，而不是让用户自己拼指标。
2. `kom search` 的结果自带可核对统计与截断说明，读路径闭环不靠开文件。
3. 不新增第二条开场提示——治理提示统一由 UG-04 的“体积/治理一行”输出，本卡只提供数据。

## 方案要点

- `kom status` 增加“读路径”一栏（3–4 行），复用现有指标：search/recall 比、命中反馈条数、最近 reflect 天数、缺词候选数，末尾给一句结论（如“近 30 天 search 20 次、命中反馈 4 次，读路径偏冷”）。
- `kom search` 输出末尾增加一行统计：`# 命中 N 条（活跃 M / 冷 K）；截断 T 条，--full 看全文`。
- `kom search --full`：对命中条目输出完整正文（受 `SEARCH_SNIPPET_LIMIT` 之外的显式上限约束），默认仍截断；截断处保留“路径 + 行号”，确保能直接打开。
- 治理提示（缺词候选 / reflect 超期）只提供数据给 UG-04 的统一出口，不在本卡新增 boot 行。
- 不做自动改写 decisions / open-loops——语义处置仍归 agent。

## 验收标准

- 新增自测（`search 跨层检索` 组）：
  - `search` 默认截断时输出统计行，`--full` 输出完整正文；
  - 截断条目的路径 + 行号可定位到原文；
  - 统计行的 N/M/K/T 与实际条目数一致。
- `kom status` 的“读路径”栏在 3 个真实项目上输出与原始指标一致，且不改变既有指标行。
- 注入体积零增长（本卡不新增 boot 行）。
- 既有 search 用例零回归。

## 风险与边界

- `--full` 可能把长日志整段打出来，必须受显式上限约束；超限时提示“用路径打开”。
- 不把“search 用得少”当成错误——有些项目就是靠开场摘要够用；只报告，不强制。
- 缺词候选的处置仍走 `kom reflect --apply --words`，本卡不改其语义。

## 落地修订（2026-12-11）

- 结论措辞：**只给数字 + 条件式结论**——search/recall < 10% 且样本 ≥20 次才写“读路径偏冷”，否则只给数字，避免小样本误判。
- `--full` 单条上限：**16KB**（与 `budget.logDailyCapKB` 对齐），超限提示用路径打开。

## Comments

- 2026-12-11：落卡。`kom improve` 已经把证据算好了，本卡主要是把“报告”变成“一句结论 + 可核对统计”。
- 2026-12-11：复审修订。删除与现有 boot reflect 提醒、`--apply --words` 重复的方案；补检索截断问题；治理提示统一出口交给 UG-04。
- 2026-12-11：拍板落地。小样本不下结论；`--full` 上限 16KB。可开工。
