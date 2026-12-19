# Issue tracker：本地 Markdown（`.scratch/`）

本仓库的新 issue、spec 和实现 tickets 以 `.scratch/` 中的 Markdown 文件形式存放。

`.scratch/archive/` 统一存放历史排期、缺陷台账与已收口的 effort 目录（2026-11-27 由原 issue 目录迁入），仅供追溯；新工作不再写入该目录。

## 约定

- 每个功能一个目录：`.scratch/<feature-slug>/`
- spec 是 `.scratch/<feature-slug>/spec.md`
- 实现 issues 是每个 ticket 一个文件，位于 `.scratch/<feature-slug>/issues/<NN>-<slug>.md`，从 `01` 开始编号，永远不是单个合并的 tickets 文件
- Triage 状态记录为每个 issue 文件顶部附近的 `Status:` 行，角色字符串见 `triage-labels.md`
- 评论和对话历史追加到文件底部的 `## Comments` 标题下
- `.scratch/archive/` 为只读历史归档，不新增 ticket；需要追溯时直接读取原文件

## 归档

- **触发条件**：一个 `.scratch/<feature-slug>/` 内的全部卡均为 `Status: resolved`（或 spec 明确宣布收口）且所属 spec 已收口（无未决事项与阻塞后续工作）；仍开着的目录（含未 resolved 卡、spec 未收口或诊断/排期进行中）不动。
- **谁来移**：维护者或代理在确认收口后执行；移动前必须列出目录清单并向用户取得确认（移动目录是不可逆动作，走确认门）。
- **移到哪**：整个 `.scratch/<feature-slug>/` 原样移入 `.scratch/archive/<feature-slug>/`，保留 `spec.md` 与 `issues/` 结构；同仓库内移动，目录内文件逐字节不变，原位置不保留副本。
- **归档后**：目录只读，不再新增或修改 ticket；INDEX、接力棒以及仍活跃的 spec / 卡里指向该目录的引用改指 `.scratch/archive/<feature-slug>/...`，避免死链。

## 当技能说“发布到 issue tracker”

在 `.scratch/<feature-slug>/` 下创建新文件（如需要则创建目录）。

## 当技能说“获取相关 ticket”

阅读引用路径处的文件。用户通常会直接传递路径或 issue 编号。

## Wayfinding 操作

由 `/wayfinder` 使用。**地图**是一个文件，每个 ticket 一个**子**文件。

- **地图**：`.scratch/<effort>/map.md`（Notes / Decisions-so-far / Fog body）。
- **子 ticket**：`.scratch/<effort>/issues/NN-<slug>.md`，从 `01` 开始编号，body 中包含问题。`Type:` 行记录 ticket 类型（`research`/`prototype`/`grilling`/`task`）；`Status:` 行记录 `claimed`/`resolved`。
- **阻塞**：顶部附近的 `Blocked by: NN, NN` 行。当它列出的每个文件都是 `resolved` 时，ticket 解除阻塞。
- **前沿**：扫描 `.scratch/<effort>/issues/` 寻找开放、未阻塞、未认领的文件；按编号第一个的获胜。
- **认领**：在任何工作之前设置 `Status: claimed` 并保存。
- **解决**：在 `## Answer` 标题下追加答案，设置 `Status: resolved`，然后将上下文指针（gist + 链接）追加到 `map.md` 中地图的 Decisions-so-far。
