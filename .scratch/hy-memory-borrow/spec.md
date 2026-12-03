# Hy-Memory 借鉴排期 HM（2026-12-03）

- 来源：GitHub `Tencent-Hunyuan/Hy-Memory`（Apache-2.0，Python，2060★ / 168 fork；截至 2026-12-03 已 push 604 commits）。阅读范围：README 与 System Architecture 节，未逐文件读源码。
- 定位差异：Hy-Memory 是“记忆引擎 + 30B 写入模型 + 向量/图数据库”的重量级方案（`hy-memory` SDK + MemHub 本地优先产品）；本项目是“Markdown 文件 + 零依赖 Node CLI”的轻量协议层。**只借记忆生命周期与评测方法，不借基础设施。**
- 本排期不引入任何运行时依赖，不改变“记忆是可读、可 diff、可 git 的纯文本”这一核心差异。
- 状态：HM-01 已 resolved（v0.0.113，意图过期与降级落地）；HM-02 已 resolved（v0.0.114，任务连续性基准落地）；HM-03 已 resolved（v0.0.115，经验条目层落地）；HM-04 已 resolved（v0.0.116，决策/日志 commit 锚点落地）。

## 一、借鉴点与取舍

| # | Hy-Memory 机制 | 本项目现状 | 借鉴方式 | 落卡 |
| --- | --- | --- | --- | --- |
| 1 | Chat L7 `INTENTION` 带过期时间，过期自动降级为普通事实 | `open-loops.md`“下一步”纯追加，现测 68 条；recall 只注入前 `digestNext` 条 | 意图加到期字段 + 过期移入历史分区 | HM-01 |
| 2 | CMB 编码记忆基准：测长程、交错任务下的记忆有效性 | bench 只测检索召回（seed-300 / norm-12 / paraphrase-16/28） | 新增“任务连续性”评测：中断后能否正确接续 | HM-02 |
| 3 | Working 双层：每会话 1 条事实 + 0–N 条可复用经验（`search_keys` / `boundary_envs` / `confidence`） | 踩坑与方法散在日志叙事，`kom search` 靠关键词碰运气 | 新增经验条目语法与检索索引 | HM-03 |
| 4 | Coding 版本演化链：只存坐标不存 diff，“decorator, not a retriever” | log / decisions 与 commit 无关联，决定被哪笔推翻不可查 | 日志与决策条目挂 commit 锚点，drift 只提示不判 | HM-04 |

## 二、切片总览与依赖

| 卡号 | 标题 | 优先级 | 预估 | 阻塞于 |
| --- | --- | --- | --- | --- |
| HM-01 | open-loops 意图过期与降级 | P1 | 0.5 天 | 无 |
| HM-02 | 任务连续性基准（CMB 思路） | P1 | 1–2 天 | 无 |
| HM-03 | 可复用经验条目层 | P2 | 1 天 | 无 |
| HM-04 | 决策/日志的 commit 锚点 | P2 | 0.5 天 | 无 |

推荐顺序：

```text
HM-01（改动最小，直接缓解接力棒堆积）
  ──> HM-02（可与 HM-01 并行设计，HM-01 完成后补“过期不得当作当前任务”的负例）
  ──> HM-03（经验层，依赖 search 面）
  ──> HM-04（锚点，独立可搭车）
```

## 三、明确不做

- 不引入向量库 / 图库 / LLM 抽取（ChromaDB、Qdrant、Kuzu、Neo4j）——破坏零依赖与可 diff 优势。
- 不做 L0–L7 全套层级（其中 L4 `IDENTITY`、L5 `KNOWLEDGE` 在 Hy 中也是 Reserved）——两层事实/经验 + 项目层已够用。
- 不做 30B 写入模型与 nightly evolve——写入质量靠触发词、收尾纪律与 reflect 覆盖。
- 不做多用户治理（`user_id` / `workspace_id`）——本项目面向单人多机，项目层即隔离。

## 四、关键证据

Hy-Memory 侧（README）：

- L7 `INTENTION`：prospective intentions with an expiry; demoted to ordinary facts once expired。
- Working 层：`WorkingFact` 每会话恰好 1 条；`Experience` 0–N 条、必须过价值阈值，字段含 `search_keys` / `boundary_envs` / `confidence`；两层互相链接。
- Coding 链：`hy_memory/coding/chain_store.py`，本地 Git diff 或确定性 replace 动作作为变更源，按 `user_id + workspace_id` 隔离。
- 模式分级：`lite`（只做向量写入/检索，零 LLM 调用）/ `pro`（+ LLM 抽取与对账）/ `ultra`（+ System 2 schema 归纳，`evolve()` 触发）。

本项目侧：

- 注入限量：[scripts/lib/recall.mjs:132](file:///D:/workspace/keep-one-memory/scripts/lib/recall.mjs#L132)（`digestNext` 可调，F-14），自测校准在 [scripts/selftests/groups-d.mjs:851](file:///D:/workspace/keep-one-memory/scripts/selftests/groups-d.mjs#L851)。
- open-loops 落盘与焦点：[scripts/lib/loops.mjs:48](file:///D:/workspace/keep-one-memory/scripts/lib/loops.mjs#L48)（`setFocus`）、[scripts/lib/loops.mjs:200](file:///D:/workspace/keep-one-memory/scripts/lib/loops.mjs#L200)（`appendLog`）。
- 过期标记已有先例：[scripts/lib/assertions.mjs:9](file:///D:/workspace/keep-one-memory/scripts/lib/assertions.mjs#L9)（`[已过期 → 见 X]` 第三态纪律，不自动改写）。
- bench 资产：`docs/quality/bench/`（seed-300、norm-12、paraphrase-16/28），CI 门在 [.github/workflows/ci.yml:36-43](file:///D:/workspace/keep-one-memory/.github/workflows/ci.yml#L36)。
- 现状水位：`.keep-memory/open-loops.md` 的“下一步”分区实测 68 个列表行（boot 摘要显示 67，差 1 条来自注入侧解析口径；本排期以分区行计数为准）。

## Comments

- 2026-12-03：按用户令落卡，未开工。四张卡均为可执行粒度；HM-01 / HM-04 各含一个待拍板项（默认过期天数、锚点强制范围），开工前需 owner 确认。
