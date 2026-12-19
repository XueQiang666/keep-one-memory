# HM-04 决策/日志的 commit 锚点

Status: resolved
Type: task
Blocked by: 无

- 来源：Hy-Memory Coding 版本演化链——事实只记坐标（文件/函数/分支），不贴代码；diff 交给 git；链只负责把“同一处被改过几版”挂到事实下面（设计注释：**a decorator, not a retriever**）。
- 优先级：P2
- 预估：0.5 天
- 落点：`scripts/lib/loops.mjs`（appendLog）、`scripts/lib/git.mjs`、`scripts/lib/drift.mjs`、`decisions.md` 条目惯例

## 现状与证据

- recall 会报 git 现场（分支 / 未提交变更 / 最后提交），但日志与决策条目本身不记录写入时的提交。
- decisions.md 已有废弃惯例：标题加 `[已废弃 → 见日期]` 并互相引用（见文件头说明），但“被哪一笔提交推翻”不可查。
- [scripts/lib/git.mjs](file:///D:/workspace/keep-one-memory/scripts/lib/git.mjs) 现有 branch / ahead / status 能力，**没有短 SHA 获取**（只有 `rev-parse --abbrev-ref`），需新增。
- drift 对账已有实现（`scripts/lib/drift.mjs`），可扩展锚点检查，不另起新命令体系。

## 目标

1. 新写入的日志条目自动带写入时的 HEAD 短 SHA；非 git 环境安全省略。
2. 决策条目支持“锚点”行（文件/符号），用于回答“这条决定后来被改动过吗”。
3. 提供只读检查：列出锚点文件在条目写入后被修改过的条目，附提交号；只提示、不改写。

## 方案要点

- git.mjs 新增 `headShort(cwd)`：`git rev-parse --short HEAD`，失败返回 null（detached / 非仓库 / 无提交）。
- `appendLog`（[scripts/lib/loops.mjs:200](file:///D:/workspace/keep-one-memory/scripts/lib/loops.mjs#L200)）在条目落盘时追加 `commit:<sha>`；已有日志条目一律不动。
- decisions.md 条目可选追加一行：`- 锚点：scripts/lib/loops.mjs#appendLog, scripts/lib/recall.mjs`（只对代码/配置类决策要求）。
- `kom drift --anchors`（扩展现有 drift）：对每条带锚点的决策，用 `git log --since=<条目日期> -- <path>` 查后续修改，命中的列为“可能被覆盖”并给提交号与日期。
- 不存 diff、不新增依赖、不改变检索层——锚点只在显示与 drift 时使用。

## 验收标准

- 新日志条目 100% 带 `commit:<short sha>`（git 仓库内）；非 git 环境不报错、不写该字段。
- 旧日志与旧决策条目零改动（diff 为空）。
- `kom drift --anchors` 对至少 1 条真实决策给出“后续被修改”提示，并附真实提交号（人工核对）。
- 无锚点的决策条目不参与检查、不产生噪音。
- 自测覆盖：git 环境带 SHA / 非 git 省略 / 锚点路径不存在时仅提示。

## 风险与边界

- 噪音：一条决策锚到热点文件会频繁报警——只提示不判、报告里给计数，是否废弃由人决定。
- 不做“自动推断 diff 属于哪条决策”——那需要语义判断，本卡刻意不碰。
- 与 HM-03 无依赖；若 HM-03 先落地，经验条目同样可选带验证时的 commit。

## 待拍板

- 锚点强制范围：推荐**只对代码/配置类决策**要求锚点；业务/流程类决策不强制。

## Comments

- 2026-12-03：落卡，未开工。
- 2026-12-03：开工并完成，v0.0.116。见 Answer。

## Answer

2026-12-03 实现完成（v0.0.116，未提交）。落地口径按开工前建议：

- **日志锚点**：`git.mjs` 新增 `headShort`；`appendLog` 在条目下追加缩进子行 `  commit:<短 SHA>`。语义定为**写入基线**（写入时点之前最近一笔提交），不是「本条所在提交」——日志写在提交之前。非 git / 无提交省略；子行随父条目被 tidy 搬移，drift 的「完成」段同文比对只认父行，零影响。
- **决策锚点**：模板 `decisions.md` 头部写用法；`kom drift --anchors` 检查：代码/配置类决策（反引号或裸文本出现 `*.mjs/js/json/yaml/yml/ps1/sh/bat/cmd` 路径）缺锚点、锚点路径失效、锚点文件在条目日期后被提交改过。业务/流程类不参与；只校验文件存在，不校验符号名。
- **成本与噪音**：一次 `git log --since=<最早锚点日期> --name-only --no-merges` 批量取历史，内存匹配；缺锚点/失效各最多列 5、后续修改最多列 10；有失效或后续修改退出码 2；`drift.skip` 含 `anchors` 可整体关闭；不自动废弃、不推断 diff 归属。

与卡片的偏差：

1. 卡里 `- 锚点：...` 的检查命令写 `kom drift --anchors`，现有 `kom drift` 是批次卡对账且需要文档参数——按建议做成同一命令的独立分支，`--anchors` 时不要求文档参数。
2. 同日提交不判「后续修改」（日期比较用 `>` 而非 `>=`），宁漏报不误报：决策写入当天的其它提交不算“后来被改”。

验证：

- check 134/134；新增组 198（git 带 SHA / 非 git 省略 / 缺锚点 / 路径失效 / 后续修改 / drift.skip 关闭）全过。
- 全量并行 4100/0（195.8s）、串行 4100/0（769.8s）。
- 本仓回填 2 条真实锚点（发布仓决策、2026-11-26 P1/P2 决策），`kom drift --anchors` 命中 `scripts/lib/loops.mjs` 被 `c478950`（2026-12-03 HM-01）改过，退出码 2；其余 9 条代码类列为缺锚点提示。
