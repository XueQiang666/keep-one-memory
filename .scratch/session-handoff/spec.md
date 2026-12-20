# 会话交接与过程上下文（2026-12-20）

Status: resolved

- 来源：2026-12-20 对话——用户提出「跨会话、编辑器交接时，容易丢失细节，不知道为什么做这个决定，踩过什么坑」。盘点四类信息在交接时的去向，按成本排出三步。
- 关联：`docs/plan/2026-11-18-session-handoff-design.md`（handoff 协议与阶段 1 候选，设计态）；`.keep-memory/decisions.md` 2026-11-20（过程靠 log「结论 / 踩坑」进摘要 + 焦点行依据指针，不新开轨迹层）；`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md`（结论段空转等实测）。
- 口径：沿用「只修有证据、影响日常使用的问题；脚本不调模型；Markdown 唯一事实源；不引入依赖」；不升版本、不自动提交（改动进 `CHANGELOG.md` 的 `[未发布]` 段）。

## 问题陈述

交接时四类信息的去向（2026-12-20 盘点）：

| 信息 | 落盘通道 | 下一场开场能否看到 |
|---|---|---|
| 进度与下一步 | 接力棒 `open-loops.md`（焦点 + 依据指针 + 现场） | 能：必读集，开场注入 |
| 结论与踩坑 | 日志 `## 结论 / 踩坑`（`kom log --note`） | 只看到 1 条：每天取第 1 条、截 70 字；其余只在「另有 N 条未注入」里计数 |
| 为什么这么定 | `decisions.md`（背景 / 选项 / 原因） | 默认看不到：不在必读集，只能靠 `kom search`；INDEX 只有 5 条手写检索入口 |
| 否掉的假设 / 半成品 / 待拍板 | 无专门通道（只能挤进结论段） | 多数随会话丢失；handoff 设计仍是设计态 |

四个漏点与证据：

1. **写不写靠自觉**：2026-12-12 诊断实测 45% 的日志「结论 / 踩坑」为空、近 7 天 4 篇全空；`kom log` 只在收尾时提示一句，不阻断。
2. **写了也只剩一句**：`recall` 近 7 天摘要每天只取第 1 条结论、截 70 字（`scripts/lib/recall.mjs`），其余条目只计数不展示。
3. **「为什么」不在必读集**：2026-11-20 决策原文自认「知道该搜，但不知道搜什么」；`decisions.md` 与 `conventions.md` 都只按需检索。
4. **过程现场没有落点**：被否掉的假设、改到一半的状态、下一步具体命令、待拍板的取舍只活在当前会话；2026-11-18 的 handoff 设计（七要素、≤2KB、`local/handoff/`、12h 有效）未实现。

## 解决顺序

按成本从低到高，前一步不依赖后一步：

- **第 0 步（零代码，立即生效）**：换场前 `kom log "<结论>" --note` 写清「试过 → 哪条死了 → 为什么改道」，`kom focus` 带依据指针；复杂在途任务按 handoff 七要素手写一份到 `.keep-memory/local/handoff/`，接力棒「备注 / 现场状态」留一行指针。本步是协议，不立卡；卡 01 落地后把协议写进 `SKILL.md` 收尾节。
- **卡 01：handoff 脚手架与开场注入（阶段 1）**——`kom handoff new|check` 只做模板、体积 / 过期 / 敏感词校验，不调模型；`boot` / `recall` 对新鲜交接注入一行指针。见 `issues/01-handoff-scaffold.md`。→ **已完成（2026-12-20，resolved；自测组 259）**
- **卡 02：recall 放宽「结论 / 踩坑」注入**——最近 1 篇取全部结论（有上限），更早每天仍 1 条；「另有 N 条未注入」给可读路径。见 `issues/02-recall-lesson-expansion.md`。→ **已完成（2026-12-20，resolved；自测组 260）**
- **卡 03：decisions 的「为什么」进开场可见面**——开场注入最近 N 条标题，或 INDEX 检索入口从 decisions 自动派生。见 `issues/03-decision-discoverability.md`。→ **已完成（2026-12-20，resolved；用户拍板 A+B，自测组 261）**

## 约束与不做

- 守铁律：脚本不调模型、不新增依赖、不导出 transcript、不新开轨迹层（2026-11-20 已否 A 方案）；Markdown 仍是唯一事实源。
- handoff 只写尚未沉淀的过程性内容，durable 部分一律给指针；落 `local/` 不入 git。
- 不自动询问（不打扰）：`handoff new` 由用户 / agent 显式调用。
- 不改 `recall` / `boot` 的只读契约（只注入一行指针，不写记忆层）；不改现有写前对账 / 锁语义。
- 不升版本、不自动提交；改动进 `CHANGELOG.md` `[未发布]`，补自测组与文档。

## 证据台账（2026-12-20）

- 四类信息去向：`scripts/lib/recall.mjs`（LESSON 每天 1 条 / 70 字截断）、`scripts/lib/loops.mjs`（`--note` 写「结论 / 踩坑」）、`scripts/lib/injection.mjs`。
- 45% 结论段为空、近 7 天 4 篇全空：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §零 #4、#9。
- decisions 不在必读集、INDEX 5 条手写入口：`.keep-memory/INDEX.md`「按问题找决策」；`.keep-memory/decisions.md` 2026-11-20 条。
- handoff 七要素 / 落点 / 过期 / 阶段 1 候选：`docs/plan/2026-11-18-session-handoff-design.md` §五、§六、§九。
- 当前 `local/handoff/` 与 `kom handoff` 均不存在（`grep -rn "handoff" scripts/` 无实现命中）。

## Comments

- 2026-12-20：由 2026-12-20 对话盘点后落档；未改代码。
- 2026-12-20：卡 01 完成（`kom handoff new|check` + `recall` 注入一行 `HANDOFF`）；卡 02 完成（最近 1 篇结论前 6 条 + 未注入给路径）；卡 03 完成（用户拍板 A+B：开场最近决策 `DECISION` 行 + `kom tidy` 派生 INDEX「按问题找决策」）。三张卡全部 resolved。
