# 失败可见性与 catch 分级（A5）

> 2026-12-19 阶段 4 落地。按阶段 0 初筛的三类口径逐项复核，不机械删除 `catch`：
> critical 失败必须可见，degradable 失败保持 fail-open 但给出 KOM_DEBUG 留痕出口，探测/清理类
> 保留静默但写明返回语义。

## 分级口径

| 级别 | 含义 | 处置 | 代表位置 |
| --- | --- | --- | --- |
| **T1 critical** | 共享记忆层写入、写锁取得/释放、配置事务、不可逆操作、会削弱写保护的机械状态失败 | 要么抛错走入口退出码，要么输出明确 stderr/warn；不静默 | 写命令主路径抛 `writeText`/`envError`/`userError`；`lockForCommand` 抢锁失败抛 `envError`；`lock.release`/门闩失败写 stderr；配置事务坏记录/恢复失败抛 `envError` 并保留事务；归档/瘦身写失败走入口失败或 `warn`；`writeTextQuiet` 的 lastver / writer / run 登记 / 全局登记册刷新失败经 `reportCritical` 写 stderr |
| **T2 degradable observability** | 只观测账本、附赠信号、候选缓存、展示派生等失败不损失主路径能力 | 保持 fail-open；`KOM_DEBUG` 非空且不为 `0` 时留一行 stderr（`debugDegraded` / `debugSkipped`） | `metrics/presented/hits/misses/engine/health/scale/bloat` 账本失败（既有 health/O-09）；`search` 观测落盘跳过（`观测落盘跳过（label）`）；`loops` 命中记账 / 展示-使用派生 / 证据清理；判噪摘要回流；lastver 写锁被占的跳过；run/active 登记锁被占的跳过 |
| **T3 探测/清理 fail-open** | 读侧探测、清理、权限 chmod、坏 JSON 当缺失等 | 保留静默降级；函数注释写明返回语义 | `readText` / `realOrNull` / `realOrResolve` / `exists` / `pidAlive`；临时文件与旧证据清理；坏配置/坏缓存按缺失读 |

## 本轮落地

- 新增 `scripts/lib/diagnostics.mjs`：
  - `reportCritical(scope, error, hint)`：写一行净化后的 stderr（`! <scope>失败：<原因>（<hint>）`），不写 stdout，避免破坏 hook 的 JSON 载荷；
  - `debugDegraded(scope, error)`：仅 `KOM_DEBUG` 开启（非空且不为 `0`）时写 `# 降级跳过（scope）：…`；
  - `debugSkipped(scope, error)`：搜索观测账本保留既有 `# 观测落盘跳过（scope）：…` 文案。
- `io.writeTextQuiet(p, content, onError)` 改为返回 `true/false`，失败时调用可选 `onError` 且自身仍不抛；旧调用点忽略返回值行为不变。
- T1 静默写点改为可见：`.kom-lastver.json`（读侧指纹记录，失败会让缺省写前对账退化）、`.kom-writer.json`（写者登记）、`run/<repoId>.json`（跨工作区在场登记）、全局 `projects.md` 活跃刷新——失败经 `reportCritical` 写 stderr，主命令仍按原契约继续。
- T2 现有出口统一：`search` 改用 `diagnostics.debugSkipped`；`loops` 给命中记账 / 展示-使用派生 / 证据清理补 `debugDegraded`；`reflect` 判噪摘要回流失败补 `debugDegraded`；`withBestEffortLock` 被占的 lastver / run 登记跳过补 `debugDegraded`。
- 复核保留原状（不机械删 catch）：`config.mjs` 事务恢复失败已 `envError` + 消息追加；`lock.mjs` release/门闩失败已写 stderr；`archive.mjs`/`tidy.mjs` 写失败已抛错或 `warn`；`health.mjs` 账本写失败已 stderr（`旁证账本写入失败`）；`boot-log.mjs` 写/裁剪失败已 stderr。
- 自测：组 255（`scripts/selftests/groups-bp.mjs`）覆盖 `writeTextQuiet` 返回值/回调隔离、`reportCritical` stderr 净化、`debugDegraded` 默认静默与 `KOM_DEBUG` 开启时留痕、lastver / writer 写失败主命令仍成功且 stderr 可见。
