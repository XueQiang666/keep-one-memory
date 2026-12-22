# 工具流记忆：技能偏好与工具流（2026-12-20）

Status: resolved

- 来源：2026-12-20 对话——用户提出「新需求：如何记忆用户常用的工具流？比如开发过程中我喜欢用的 skill 和常用的工具？」。经 `@skill:pick-matt-pocock` 路由到 `/grill-with-docs`，第一、二轮 Q1–Q6 用户全部「按推荐」定稿。
- 关联：`.keep-memory/decisions.md` 2026-12-20「工具流记忆：拆成 工具链/技能偏好/工具流 三概念，v1 走最小零代码落地」（本 spec 的决策源）；`.keep-memory/glossary.md`（新增 工具链 / 工具流 / 技能偏好 三条术语）；`references/memory-architecture.md`（分层与各文件职责）、`references/capture-rules.md`（信号表与归属速查）、`references/recall-protocol.md`（开场简报）。
- 口径：沿用「脚本不调模型、不新增依赖、Markdown 唯一事实源」；本轮**纯文档改动、零代码、零新文件、零新命令**；不升版本、不自动提交，改动进 `CHANGELOG.md` 的 `[未发布]` 段。

## 问题陈述

用户希望记忆系统能记住「我常用的工具流」——开发中偏爱用的 skill 和常用工具。盘点现状：

| 信息 | 现有落点 | 缺口 |
|---|---|---|
| 工具 / 命令 / 环境（用什么） | 全局 `toolchain.md`（包管理器、常用命令、编辑器/AI 工具） | 有家，但当前是空模板、从没被填；无"技能偏好/工具流"节 |
| 偏好用哪个 skill（选哪个） | 无 | **完全没有位置** |
| 某类任务的步骤序列（按什么顺序） | 无 | **完全没有位置**；现有"一行结论"格式也装不下有序步骤 |

结论：本需求真正的新增点 = **技能偏好** + **工具流序列**；"常用工具/命令"其实已有 `toolchain.md`。三者"形状"不同，必须分开建模，否则会破坏现有"一行结论"的解析与查重（见 decisions 2026-12-20）。

## 目标 / 非目标

目标（v1，纯文档）：
- 把 `toolchain.md` 明确定义为三类信息的共同落点：工具/命令/环境、**技能偏好**、**工具流序列**，并在文档里写清三者边界。
- 让 `capture-rules` 教会 agent 识别并写入这两类新信息（走现成 `kom pref --tool --sec`）。
- 让 `recall` 在开场简报里"按任务关键词命中时"一句话提示对应工具流，细节靠 `kom search`。

非目标（明确不做，留待日后痛点出现再升级到 B 方案）：
- 不新建 `workflows.md`、不新增 `kom workflow` 命令、不动 `scripts/`。
- 不做全自动推断写入（必须半自动建议 + 用户确认，守"不臆造"铁律）。
- 不把工具流写进指令通道（AGENTS.md 指针块）每场注入（避免上下文膨胀）。
- 不改 `recall` 只读契约、不改写前对账 / 锁 / MEMVER 语义。

## 已定方案（Q1–Q6）

| # | 决策 | 取值 |
|---|---|---|
| Q1 | 建模 | **拆三概念**：工具链留 `toolchain.md`；技能偏好 + 工具流新增节（仍是 `toolchain.md` 内） |
| Q2 | 交付 | **最小零代码**：复用 `kom pref "<结论>" --tool --sec <节>`，不建文件/命令 |
| Q3 | 采集 | **半自动建议 + 确认才写**（观察到重复序列 ≥3 次才建议） |
| Q4 | 条目格式 | **紧凑一行式**：`→` 串步骤 + `触发：` 标签 + `出处`；可选 2 空格缩进 `别名：` 续行 |
| Q5 | 召回 | 任务关键词命中当前 focus / 用户话术时一句话提示；`触发`/细节靠 `kom search` |
| —— | 作用域 | 跨项目 → 全局 `toolchain.md`；只某项目成立 → 项目 `conventions.md`（沿用现有归属判定） |
| —— | 阈值 | 同类任务序列观察 **≥3 次** 才建议记忆（对齐"重复模式≥3次"纪律） |

## 落地改动清单（v1 只改这 3 个参考文件 + CHANGELOG）

### 1. `references/capture-rules.md`

(a) 「信号清单」表（约 68–84 行区块）在「环境/机器级事实」行后新增两行：

```
| 技能偏好 | "做 X 我习惯用 Y 这个 skill"、"写小说先开 fanqie" | 全局 `toolchain.md`「技能偏好」节（`kom pref "<结论>" --tool --sec 技能偏好`）；仅本项目成立 → 项目 `conventions` | 高 |
| 工具流 | 同一类任务反复走同一条 skill / 命令序列（≥3 次） | 全局 `toolchain.md`「工作流」节（`kom pref "<结论>" --tool --sec 工作流`）；项目专属 → 项目 `conventions` | 中，停顿点确认 |
```

(b) 「归属判定速查」（约 101–107 行）在「机器/环境级…」条目后补一条：

```
- 通用技能偏好 / 工具流（跨项目）→ 全局 `toolchain.md` 对应节；只某项目成立 → 项目 `conventions`。
```

### 2. `references/recall-protocol.md`

(a) 步骤 3「按序读取」末尾（约 49 行「conventions / decisions / toolchain 不全量读…」）补：`toolchain` 的「技能偏好 / 工作流」节仅在**当前任务命中某工具流 `触发：` 关键词**时按需读一节，不全文读。

(b) 步骤 5「简报三句话」后补一句可选提示（仅命中时出现，未命中不输出）：

```
> （仅当当前项目/任务命中某工具流的 触发： 关键词）你这类任务惯用 <流名>：<一句话概述>（细节 `kom search 工具流`）。
```

### 3. `references/memory-architecture.md`

(a) 分层总览（约 21 行）`toolchain.md` 描述由「常用工具链、包管理器、命令、环境约定」改为「常用工具链、包管理器、命令、环境约定；**技能偏好 + 工具流序列**」。

(b) 「各文件职责边界」表（约 66 行）`toolchain.md` 行职责补「……惯用命令；**做某类任务偏爱用的 skill（技能偏好）与标准步骤序列（工具流）**」，并在"不记什么"旁注明三者区别。

### 4. `CHANGELOG.md`

`[未发布] → 变更` 追加一条：

```
- capture-rules / recall-protocol / memory-architecture：新增「技能偏好 / 工具流」记忆（走现成 `kom pref --tool --sec`，零新代码）；recall 命中任务关键词时一句话提示工具流。
```

## 条目格式与示例

写入统一走 `kom pref`（进待审队列，批准后落盘）。工具流用 `--sec 工作流`，技能偏好用 `--sec 技能偏好`：

```
- 2026-12-20 · 新功能开发流：grill-with-docs → to-spec → implement → code-review · 触发：新功能/feature · 出处：用户明示
- 2026-12-20 · 写小说类任务先调 fanqie-pure-novel · 触发：小说/开书/章节 · 出处：重复观察≥3次
```

- `触发：` 是召回匹配键（任务类型关键词 / skill 名），务必写。
- 检索：`toolchain.md` 不参与 `kom` 的别名续行解析（别名机制仅作用于 `decisions/conventions/glossary`），故工具流靠「节标题（工作流）+ `触发：` 关键词」被 `kom search` 命中；不要指望写 `别名：` 续行（且 `kom pref` 会把条目压平为一行）。

## 验收标准

1. 三个参考文件按上表改到位；`grep -n "技能偏好" references/*.md` 能命中 capture-rules / recall-protocol / memory-architecture。
2. `kom search 工具流` 命中决定与术语；新写入条目（沙箱或真实）落在 `toolchain.md` 对应节。
3. `CHANGELOG.md` `[未发布]` 有对应「变更」条。
4. 未改 `scripts/`、未升版本、未自动提交；`npm run check` 通过（若该检查覆盖 references 引用一致性）。

## 证据台账（2026-12-20）

- 现有分层与 toolchain 职责：`references/memory-architecture.md` 21、60–74 行（`toolchain.md` 记工具/命令/环境，项目专属命令去 INDEX）。
- `pref` 分节写入：`references/command-reference.md` `pref --sec` 行（`--style`→coding-style、`--tool`→toolchain、缺省 profile；`--sec` 无匹配自动建节）；`references/capture-rules.md` 92–96 行。
- 信号表与归属速查：`references/capture-rules.md` 68–84、101–107 行。
- 开场简报格式：`references/recall-protocol.md` 116–124 行（三句话简报）。
- 决策与术语：`.keep-memory/decisions.md` 2026-12-20；`.keep-memory/glossary.md` 工具链 / 工具流 / 技能偏好。

## 约束与不做

- 守铁律：不臆造（观察 ≥3 次或用户明示）、偏好必须经 `kom pref` 待审确认、Markdown 唯一事实源、编辑器中立。
- 不新建文件 / 命令 / 脚本；不碰 `recall` 只读边界与写前对账 / 锁语义。
- 不自动提交、不升版本；改动只进 `CHANGELOG.md` `[未发布]`。

## Comments

- 2026-12-20：由 2026-12-20 对话（`@skill:pick-matt-pocock` → `/grill-with-docs`，Q1–Q6 均「按推荐」）落档；本轮只写 spec，未改代码、未升版本、未提交。
- 2026-12-20：已按本 spec 实施——`references/capture-rules.md`（信号表 +2 行、归属速查 +1 行）、`references/recall-protocol.md`（步骤 3 按需读 + 步骤 5 简报可选提示）、`references/memory-architecture.md`（分层 + 职责表 toolchain 两处）、`CHANGELOG.md` `[未发布]→变更` 一条。验收通过：`grep 技能偏好` 命中三文件、`kom search 工具流` 命中、`npm run check` 196/196；未改 `scripts/`、未升版本、未提交。
- 2026-12-20（复审后）：按 `/code-review` 两轴修正——decisions 影响/验证改为「已实施」状态（原写"未改代码"与实测矛盾，硬违规）；recall-protocol 步骤 3 触发判定改为「开场轻扫工作流节 `触发：` 标签」（原"未命中不读"致 Q5 空壳）、步骤 5 恢复「当前 focus / 话术」触发并改引导 `kom search 工作流`；glossary 三行出处统一为 `decisions.md / 2026-12-20` 且工具流补「工作流」别名；条目格式的"别名续行"说明改为「toolchain 不参与别名解析、pref 压平」。未改 scripts/、未升版本。
