# UG-08 模板占位与状态口径不一致

Status: ready-for-agent
Type: task
Blocked by: 无

- 来源：模板占位被 search 当条目命中、status 计数与 search 口径不一致、接力棒头部超长单行。
- 优先级：P2（不致命，但每次检索都会碰到）
- 预估：0.5 天
- 落点：`scripts/lib/search.mjs`、`scripts/lib/health.mjs`、`scripts/lib/tidy.mjs`、`scripts/lib/base.mjs`

## 现状与证据

- 6 个项目 `decisions.md` 仍是 `<YYYY-MM-DD · 决策标题：选了什么>` 模板占位：Jarvis、LiveThink CN、mingchao-yuetan、new-books、novel-store、三界。
- new-books 实测：`kom status` 报“决策 0 条”，`kom search 决策` 却把模板占位块当第 1 条命中，返回 `<面临什么问题、约束是什么>` 等占位文本。
- **status 侧已经做对了**：`isPlaceholderLine`（[scripts/lib/base.mjs:251](file:///D:/workspace/keep-one-memory/scripts/lib/base.mjs#L251)）已在决策计数里过滤占位（`recall.mjs:621-623`）；缺的是 search 侧没有复用同一函数。
- 三界有真实取舍（尺寸口径、超时长决策）却只写在 log，`decisions.md` 仍是模板——说明“有取舍必须落 decisions”没有执行，模板本身也没有提示。
- Jarvis `open-loops.md` 的“最后更新”行是一段几千字的叙事（单行），解析/展示都要特殊处理。
- `projects.md` 末尾有一条 `novel-scribax` 落在 `<!-- keep-one-memory:projects:end -->` 围栏之外；按现有契约“块外是人手写的行，机器不碰”，这是设计而非 bug，但 doctor 没有提示。

## 目标

1. `search` 与 `status` 用同一个占位判定，占位不进检索、不进计数。
2. 不改变 init 模板的“模板 ↔ 代码契约”（改模板会碰组 78 的扫描断言），只加可识别标记。
3. 接力棒头部的超长单行可被解析与收敛。

## 方案要点

- `search` 复用 `isPlaceholderLine`：条目正文命中占位特征 → 标记 `模板占位`，默认不返回，`--all` 才显示。
- `status` 的决策计数保持现状（已过滤占位），只补一句“另有 M 条模板占位未使用”，让口径可见。
- init 模板**不删占位正文**（模板 ↔ 代码契约），改为在占位块首行加 `<!-- template -->` 标记；`isPlaceholderLine` 同时认标记与既有特征串，新旧项目都能识别。
- `tidy` 对 `open-loops.md` 的“最后更新”行：超过 200 字符时，把叙事部分移入当日 log，只留日期 + 一句摘要 + 指针。
- `doctor` 增加“块外登记行”提示：`projects.md` 围栏外存在 `| 项目 |` 形态的行时，报告但不自动移动。
- 不做自动删除占位块——只跳过与提示；删除归用户/agent。

## 验收标准

- 新增自测（`search 跨层检索` 组）：
  - new-books 式占位文件：`search 决策` 零命中，`--all` 返回并标“模板占位”；
  - `status` 决策计数 == `search --scope decisions` 的条目数（占位除外）；
  - 带 `<!-- template -->` 的新模板与旧占位特征串都能被识别。
- `kom status` 输出“决策 N 条（另有 M 条模板占位未使用）”。
- Jarvis `open-loops.md` 头部“最后更新”行 ≤200 字符，叙事可在当日 log 检索到。
- 组 78（模板 ↔ 代码契约扫描）零回归；既有 search/status 用例零回归。

## 风险与边界

- 占位识别靠特征串 + 标记，可能误伤用户手写的 `<...>` 文本；`--all` 可回显，且特征串要窄。
- 不改 init 模板正文——这是本卡与初版方案的关键差异，避免碰契约扫描。
- 不改 `projects.md` 块外行的契约（机器不碰），只报告。

## 落地修订（2026-12-11）

- 加 `<!-- template -->` 标记；`isPlaceholderLine` 同时认标记与既有特征串，新旧项目都能识别。
- 头部“最后更新”行收敛阈值：**200 字符**。

## Comments

- 2026-12-11：落卡。new-books 是现成复现样本，改动小、可快速收口。
- 2026-12-11：复审修订。改为复用 `isPlaceholderLine`（status 已在用），不删 init 模板正文、只加标记；删除“新项目不再写占位”的初版目标。
- 2026-12-11：拍板落地。加 template 标记；头部行 200 字符。可开工。
