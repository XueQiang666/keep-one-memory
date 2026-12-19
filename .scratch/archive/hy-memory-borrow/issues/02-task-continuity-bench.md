# HM-02 任务连续性基准（CMB 思路）

Status: resolved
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

## Answer

2026-12-03 实现完成（v0.0.114，未提交）。落地口径：

- 语料：`docs/quality/bench/continuity-short.jsonl`，30 题 = 12 条真实（取自 2026-12 日志/接力棒，脱敏）+ 18 条合成（过期陷阱 / 活环 / 多任务交错 / 第 13 条后陷阱）。
- 评测器：`scripts/bench-continuity.mjs`（dev only，登记 `DEV_ONLY_PREFIXES`）。每题建隔离沙箱 → 写预置记忆层 → `kom boot --format=plain` → **只在启动注入面**判定 must（必须命中）与 mustNot（不得出现）；判分为字符串锚点集合，可复算、零 LLM。
- 夹具：接力棒 < 6KB 时 `padLoops` 自动填充到摘要阈值以上，走真实摘要通道（焦点 / 下一步前 12 / 现场 / 7 天日志摘要）；填充放独立分区，不进摘要。日志支持 `@today` 占位，静态语料不随日期失效。
- 两种回答来源：默认用 boot 注入文本（测记忆层是否把接续信息送进上下文）；`--answers` 接外部模型回答（缺答案按空计）。
- 门控：默认报告模式；`--gate` 需同时给 `--baseline`。CI 先挂报告步骤（不带 `--gate`），观察一周后转门控。
- 基线：`continuity-short.baseline.json`（hit 1 / falseAlarm 0，2026-12-03）。

与卡片的偏差（两处）：

1. “被测回答”首版直接用 boot 注入文本：项目零依赖、CI 不调模型，注入面是唯一可复算的确定性输入；真实模型回答走 `--answers` 离线补测，避免把不可复现的模型输出做成门控。
2. 题目锚点只落在注入面（焦点 / 下一步前 12 / 现场 / 7 天日志摘要），因此 mustNot 陷阱只放过期分区或第 13 条之后——这两处在注入中确定不出现；“下一步”里的勾行会进摘要，不能当陷阱。

验证：

- 首跑：30/30 命中（100%）· 缺锚点 0% · 假告警 0%。
- `--self-check`：标准答案 / 空回答 / mustNot 告警 / 无关回答 四态均可区分。
- 自测组 196：语料缺 must、id 重复、指标计算（hit 0.5 / falseAlarm 0.5）、answers 全命中、gate 无基线拒收。
- `npm run check`：132/132。
- 全量并行：4073 通过 / 0 失败（196.0s）；串行见 Comments。
- `kom build --check`：112 交付物 · v0.0.114 · 指纹 56856f41c56f（bench-continuity 未进包）。

## Comments

- 2026-12-03：落卡，未开工。
- 2026-12-03：实现完成（v0.0.114，未提交）。串行全量 4073/0（779.7s）；质量记录已追加（task 3/3 · canary 1/1 · neg 1/1）；CI 报告步骤已挂，观察一周后转 --gate。
