# 架构深化（arch-deepening）spec

> 2026-12-26 由 `/improve-codebase-architecture` 评审产出，经维护者选型后分批实施。
> 优先级、挂起触发条件与取舍见 `issues/01-deepening-priority.md`；本 spec 只记批次范围与验收闸。

## 目标

把「同一知识多处维护 / 对外契约与判定揉在一起」的候选逐个收成单点，每张卡独立可验收、行为零变化、不升版本。

## 批次范围

| 卡 | 候选 | 状态 | 验收闸 |
| --- | --- | --- | --- |
| `issues/02-status-structured-result.md` | C1 status 计算返回结构化条目，渲染与摘要同源 | resolved（`1d1504e`） | 组 280；输出逐字节不变 |
| `issues/03-target-safety-transaction.md` | C3 目标安全判定与宿主写事务收成一个 module | resolved（`b981ab9`，复审修复待提交） | 组 281；409 / userError 文案不变 |
| `issues/04-tidy-axis-runner.md` | C6 tidy 轴清单与运行器单点 | resolved（复审修复待提交） | 组 282；轴行为与回显不变 |

## 非目标

- 不做挂起候选 C5 / C2 / C4，直到各自触发条件满足（见卡 01）。
- 不改任何对外文案、CLI 外形、归档格式与默认配置；不升 `metadata.version`。
- 不把 status 拆出 `recall.mjs`（C1 的后续，未立项）。

## 完成闸

- 每张卡：新增自测组全绿、既有相关组全绿、`npm run check` 通过、全量 `npm test` 不引入新失败、`CHANGELOG.md` `## [未发布] ### 变更` 已记。
- 批次收口后按 `docs/agents/issue-tracker.md` 归档规则移入 `.scratch/archive/`（移动前需维护者确认）。
