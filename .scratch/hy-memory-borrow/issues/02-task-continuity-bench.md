# HM-02 任务连续性基准（CMB 思路）

Status: ready-for-agent
Type: task
Blocked by: 无

- 来源：Hy-Memory 的 CMB（Coding Memory Benchmark，ICLR 2027 投稿）——测长程、交错任务下 agent 的记忆有效性，而不是单纯检索命中。
- 优先级：P1（补当前测试体系最大盲区）
- 预估：1–2 天
- 落点：`docs/quality/bench/continuity-*.jsonl` + `scripts/bench-continuity.mjs`（开发设施，不进交付物）

## 现状与证据

- 现有 bench 全部是检索口径：`seed-300`（跨域召回）、`norm-12`（归一化）、`paraphrase-16/28`（改写鲁棒性），见 `docs/quality/bench/`。
- CI 门在 [.github/workflows/ci.yml:36-43](file:///D:/workspace/keep-one-memory/.github/workflows/ci.yml#L36)，基线容差 `-2pp`，换题或改检索需同步改 baseline 并留 note。
- 没有任何用例衡量“新会话读了 boot 注入内容后，能否正确说出下一步”——而这正是本项目对用户的承诺。
- recall 摘要的结构已稳定（[scripts/lib/recall.mjs:132](file:///D:/workspace/keep-one-memory/scripts/lib/recall.mjs#L132)：焦点 + 下一步前 N 条），为黑盒评测提供了固定输入。

## 目标

新增一套离线评测：给定一份预置记忆层（模拟中断现场），只喂 boot/recall 的注入内容，检验“任务续接”的正确性。

1. 单会话恢复（short）：中断后 1 次会话内恢复，问题覆盖“下一步是什么 / 上次定过的决定 / 不该再做什么”。
2. 跨日交错（long）：多天、多任务交错，检验焦点是否被旧条目淹没。

## 方案要点

- 用例格式（JSONL，一行一题）：

```json
{"id":"cont-001","layer":{"openLoops":"...","log":"..."},"inject":"boot","question":"接下来该做什么？","must":["HM-01","open-loops"],"mustNot":["重做全仓审查"],"source":"2026-12-03 真实历史脱敏"}
```

- `must` 为必须命中的锚点（卡号 / 文件路径 / 决定 ID / 日期），`mustNot` 为幻觉或过期任务。判分不调用 LLM：按锚点集合做字符串包含判定，结果可复算。
- 脚本 `scripts/bench-continuity.mjs`：对每题构造临时记忆层 → 生成注入文本 → 由“被测回答”输入评分。首版被测回答先用**人工标注的标准答案**跑通评测器本身（自证），再接真实模型回答。
- 报告输出：总题数、命中率、幻觉率（必须不出现项被提及的比例）、与 baseline 的差值。
- 新增脚本必须登记进 `DEV_ONLY_PREFIXES`（[scripts/lib/deliverable.mjs](file:///D:/workspace/keep-one-memory/scripts/lib/deliverable.mjs)），否则组 195 自测会红、且会被误导出到发布仓。

## 验收标准

- `node scripts/bench-continuity.mjs` 可独立运行，输出上述四项指标并可与 baseline 比较。
- 首版 30–50 题；其中至少 10 题取自本仓真实历史（日志 / 接力棒），脱敏且答案经人工核对。
- 评测器自证：用标准答案跑分应接近 100%，用一组刻意错误的答案应显著下降（防止判分恒真）。
- 先以“只报告不阻断”挂 CI 一周，指标稳定后转门控（沿用 -2pp 容差口径）。
- 新增 bench 资产与脚本不出现在发布仓导出清单中。

## 风险与边界

- 题目作文成本是主要成本：首版宁少勿滥，先 30 题跑通闭环。
- 答案主观性：用锚点集合（必须包含的卡号/路径）替代自由文本评分，是本题设计的关键。
- 与 HM-01 的关系：可并行设计；HM-01 完成后补一类负例——过期条目不得被当作当前任务。

## 待拍板

- 首版是否只做 short 层（推荐：是，long 层待 short 稳定后加）。

## Comments

- 2026-12-03：落卡，未开工。
