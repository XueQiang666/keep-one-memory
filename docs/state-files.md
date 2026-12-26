# 状态文件清单（A2）

> 2026-12-19 阶段 3 落地。列出 `kom` 的落盘状态、格式与读写约定，作为 helper 迁移与排障的索引。
> 读侧过期、并行写入等对账语义见 `.keep-memory/decisions.md` 与 `CHANGELOG.md`。

## 项目记忆层（`.keep-memory/`）

| 文件 | 格式 | 用途 | 读 / 写约定 | 可删性 |
| --- | --- | --- | --- | --- |
| `.kom-lastver.json` | JSON | 最近一次版本与摘要（读侧指纹/水位） | best-effort 锁；单对象 JSON | 读侧派生，可重建 |
| `.kom-writer.json` | JSON | 最近写入者/主机登记 | 原子写；单对象 JSON | 并行提示依据，勿与当次写者同时删 |
| `local/reflect/wrapup-dismiss.json` | JSON | wrap-up 提示消音时间戳 | `state.readDismissTimestamp` / `state.writeDismissTimestamp` | 可删 |
| `local/reflect/.remind-dismiss.json` | JSON | reflect 提醒消音时间戳 | `state.readDismissTimestamp` / `state.writeDismissTimestamp` | 可删 |
| `local/reflect/dismissed.json` | JSON | 反思判噪表 | `state.readJsonStrict` + `state.plainObject` / `state.writeJsonPretty` | 人工判定，建议保留 |
| `local/reflect/dismiss-export.json` | JSON | 判噪摘要导出（全局回流） | `state.readJsonSafe` + `state.plainObject` / `state.writeJsonPretty` | 可重生成 |
| `local/reflect/learned-stopwords.json` | JSON | 学习到的停用词表 | `state.readJsonSafe` + `state.plainObject` / `state.writeJsonPretty` | 人工确认表，保留 |
| `local/tidy-pending.json` | JSON | tidy 转存事务标记 | 写锁内读改写 | **恢复依据，不可按观测删除** |
| `local/reflect/config-txn.json` | JSON | 配置事务日志 | 读改写；不可读不得静默覆盖 | **恢复依据，崩溃恢复用** |
| `local/reflect/tuning.jsonl` | JSONL | 调参账本（append-only，最多 2000 行） | `config.mjs` 写锁 + 事务；读用 `parseJsonl` | 历史账，保留 |
| `local/reflect/metrics.jsonl` | JSONL | 指标账（追加，聚合摘要） | JSONL；`trimJsonlLinesByCount` 按行裁剪；`observeLedgerWrite` 锁 | 纯观测，可删 |
| `local/reflect/presented.jsonl` | JSONL | 已展示条目账（追加） | JSONL；`presented.mjs` 按天+`trimJsonlLinesByBytes` 裁剪；`observeLedgerWrite` 锁 | 纯观测，可删 |
| `local/reflect/hits.jsonl` | JSONL | 检索/日志命中账（追加） | `appendJsonl`；`observeLedgerWrite` 锁 | 纯观测，可删 |
| `local/reflect/misses.jsonl` | JSONL | 检索零命中账（追加） | JSONL；`observeLedgerWrite` 锁；按天+`trimJsonlLinesByBytes` 裁剪 | 纯观测，可删（漏检证据另见日志） |
| `local/reflect/engine.jsonl` | JSONL | 引擎消费账（glossary 扩展等） | `appendJsonlUnique` 去重追加；`observeLedgerWrite` 锁 | 纯观测，可删 |
| `local/reflect/health.jsonl` | JSONL | 观测账本健康事件 | JSONL；`trimJsonlLinesByBytes` 裁剪；`withBestEffortLock` | 纯观测，可删（清空观测） |
| `local/reflect/scale.jsonl` | JSONL | 规模压测账（按 run 保留最近 50 组） | `trimJsonlLineGroups` 整组裁剪；`withBestEffortLock` | 纯观测，可删 |
| `local/reflect/bloat.jsonl` | JSONL | 候选膨胀压测账（按 run 保留最近 50 组） | `trimJsonlLineGroups` 整组裁剪；`withBestEffortLock` | 纯观测，可删 |
| `local/reflect/eval-queries.json` | JSON | eval 查询集 | JSON；`state.mjs` 风格单对象 | 评测资产，保留 |
| `local/reflect/eval-queries.generated.json` | JSON | 生成版查询集 | JSON | 可重生成 |
| `local/reflect/eval-last.json` | JSON | 最近一次 eval 结果 | 只读展示 | 可删 |
| `local/reflect/pending-experience.md` | Markdown | 待沉淀经验 | 人工/agent 阅读 | 待处理内容，保留 |
| `local/reflect/pending-pitfalls.md` | Markdown | 待沉淀坑候选（只报告不写坑库） | 人工/agent 阅读；每次整文件覆盖 | 待处理内容，保留 |
| `local/pitfall/<date>.md` | Markdown | 踩坑复核报告（review 产物） | 派生产物；`local/` 不入 git / MEMVER | 可删 / 可重生成 |
| `local/reflect/search-stats.json` | JSON | 旧版检索统计（仅回退读） | 兼容读取 | 可删（仅兼容） |
| `local/reflect/<date>.md`、`local/reports/kom-ui-<date>.html` | MD / HTML | 报告产物 | 派生产物 | 可删/可重生成 |
| `local/pending/<date>.json`、`local/pending/sessions/<date>/<slug>.json` | JSON | 散场证据（旧/新，多宿主按会话） | 原子写；读侧按会话归属 | **恢复/取证依据，保留** |
| `local/harvest/**` | Markdown | 候选区 | 人工/agent 阅读 | 候选内容，按需处置 |
| `batches/.current` | 单行文本 | 批次指针 | 项目写锁内更新 | 接力状态，与批次目录一致时不可单独删 |
| `config.json` | JSON | 项目参数覆盖 | 写锁 + 事务 | 用户配置，保留 |

## 全局层（`KOM_HOME`，默认 `~/.keep-one-memory/`）

| 文件 | 格式 | 用途 | 读 / 写约定 | 可删性 |
| --- | --- | --- | --- | --- |
| `profile.md` / `coding-style.md` / `toolchain.md` | Markdown | 全局记忆正文 | 全局层写锁 | 记忆本体，保留 |
| `projects.md` | Markdown | 跨项目登记册 | 全局锁 | 登记状态，保留 |
| `editors.json` | JSON | 编辑器表 | 直接读 | 可重建 |
| `local/pref-pending.jsonl` | JSONL | 待审全局偏好队列 | JSONL；`lockForCommand` 写锁 | 待审内容，保留 |
| `pref-approvals.jsonl`（旧 `local/pref-approvals.*`） | JSONL | 偏好批准回执 | 全局锁；含旧路径回退读 | 审批证明，跨机同步保留 |
| `pref-revocations.jsonl` | JSONL | 偏好撤销记录 | 全局锁 | 审计记录，保留 |
| `pref-baseline.json` | JSON | 全局偏好基线哈希 | 全局锁 | 可重建（重跑 wire 基线） |
| `.kom-lastver.json` / `.kom-writer.json` | JSON | 全局版本/写者指纹 | 单对象 JSON | 读侧派生，可重建 |
| `local/<label>-backup/<时间戳>-<随机>/` | 目录 | 宿主写事务备份（`manifest.json` + 旧文件/目录树；label 如 `wire` / `hook` / `hook-miaoshou` / `console`） | `applyHostChanges` 写前备份；回滚失败时保留 | 回滚依据，确认无需回滚后可删 |
| `.stale-dismiss.json` | JSON | 全局 stale 消音（`pref --stale-ok`） | `state.readDismissTimestamp` / `state.writeDismissTimestamp` | 可删 |
| `local/tidy-pending.json` | JSON | 全局转存事务标记 | 全局锁内读改写 | **恢复依据，不可按观测删除** |
| `run/<repoId>.json` | JSON | 运行时登记（按时间/主机过滤） | 直接写 | 可删（运行时状态） |
| `run/boot.jsonl` | JSONL | 开场命中账本（按 entry 分组最近 N 场） | `boot-log.mjs` 追加 + 体积/天数裁剪；fail-open | 纯观测，可删 |
| `local/reflect/dismissed.json` / `local/reflect/learned-stopwords.json` | JSON | 全局判噪/停用词表 | `state.readJsonStrict` 或 `readJsonSafe` / `state.writeJsonPretty` | 人工/学习表，保留 |

## local/reflect 账本格式说明

- 既有文件格式与合并状态**不迁移**；A2 只收敛公共 helper 与锁约定，不改字段名和 JSONL 结构。
- `health.jsonl` 只记录 `metrics/presented/hits/misses/engine` 的 `ok/skip/write-fail` 事件，不参与其数据格式。
- `local/reflect/*.jsonl` 的 bad line 处理：观测账本读写允许跳过坏行；写侧裁剪按 helper 保留坏行或整组过滤，绝不把不可读文件当空覆盖。

## 读写约定

- 状态对象读改写：
  - 恢复关键或缺/坏不可覆盖：`state.readJsonStrict`（底层 `io.readForRewrite`，不可读抛错）；
  - 只读观测/可降级：`state.readJsonSafe`（缺/坏/不可读返回 fallback）；
  - 写入统一 `state.writeJsonPretty`（2 空格 + 尾换行）。
- JSONL：
  - 坏行按原样保留，不丢弃也不误判为重复；观测账本读取 `parseJsonl` 统计 `badLines`；
  - 预算裁剪用 `jsonl.trimJsonlLinesByBytes`（丢最旧、至少保留 1 行）；
  - 行数裁剪用 `jsonl.trimJsonlLinesByCount`（保留最近 N 行）；
  - 按 run/批次整组裁剪用 `jsonl.trimJsonlLineGroups`（整组不拆、坏行丢弃）；
  - 去重追加用 `jsonl.appendJsonlUnique`，跨进程写入需外层 `withBestEffortLock` / `lockForCommand` 串行化（`observeLedgerWrite` 已统一包裹账本写入）。
- 三个时间戳消音文件（`.stale-dismiss.json`、`wrapup-dismiss.json`、`.remind-dismiss.json`）共用同一 schema 与 helper，但文件名与位置不变。
- 状态文件清单由自测组 254 守卫，新增状态文件需同步本表。
