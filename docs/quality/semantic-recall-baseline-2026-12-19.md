# 语义召回离线对照基线（2026-12-19）

> 对应 `.scratch/kom-optimization/issues/02-semantic-recall-baseline-and-gate.md`；实验台见 `scripts/semantic-bench.mjs`（开发仓专用，不随安装包发布）。本轮只出报告与判据结论，不写运行时代码、不改默认 `search`、不写真实记忆层。

## 复现命令

```bash
# 主读数：paraphrase-28 上 base 与确定性 ngram 候选
node scripts/semantic-bench.mjs --from docs/quality/bench/paraphrase-28.jsonl --json

# 控制跑：正例 q 换成 anchor（证明 expect/anchor 接线无误）
node scripts/semantic-bench.mjs --from docs/quality/bench/paraphrase-28.jsonl --control --json

# 只看词面基线（关闭增强候选）
node scripts/semantic-bench.mjs --from docs/quality/bench/paraphrase-28.jsonl --enhance none --json

# 提供真实外部嵌入命令时才运行 embed 信号（stdin 文本 → stdout JSON 数字数组）
# node scripts/semantic-bench.mjs --from docs/quality/bench/paraphrase-28.jsonl --embed-cmd "<外部命令>" --json
```

评分口径沿用 `kom bench`：R@5 / MRR@5 / negFp；paraphrase-28 共 28 题（正例 20 / 负例 8，负例占比 28.6% ≥ 20%）。全程在 `os.tmpdir()` 沙箱中运行，不读写真实记忆层。

## paraphrase-28 对照

| 信号 | 说明 | R@5 | MRR@5 | negFp |
|---|---|---:|---:|---:|
| `base` | 现有词面引擎（`searchStrict` + `rankOf`，与 `kom bench --from` 同口径） | 0 / 20 = 0.0% | 0.000 | 0.0% |
| `ngram` | 确定性字符 bigram 覆盖候选（阈值 0.5，不调用模型） | 5 / 20 = 25.0% | 0.250 | 12.5% |
| `embed` | 可插拔外部嵌入命令协议 | 未运行（无外部命令） | — | — |

- `ngram` 命中的 5 道正例全为 `m-01..m-05`（查询里含至少一个与原文同字面的词），纯换说法的 `p-*` 与 `m-06` 仍零命中；同时误伤负例 1 道（`n-04`，negFp 12.5%）。它只说明确定性字面增强能捞回部分混合字面题，且当前阈值会带来假阳性，不改变语义缺口判断。
- `embed` 列未给出读数：本机没有提供 `--embed-cmd` 外部嵌入命令（脚本不内置模型或密钥、默认零外部进程与零网络），因此不以假向量或手工同义词表冒充语义嵌入结果。嵌入协议只在实验台 fixture 中由组 252 验证（stdin 查询/文档文本 → stdout JSON 向量、阈值过滤、非法输出报错）。需要真实读数时由使用者显式提供外部命令重跑上面的命令。

## 控制跑（q → anchor）

| 信号 | R@5 | MRR@5 | negFp |
|---|---:|---:|---:|
| `base` | 20 / 20 = 100.0% | 0.975 | 0.0% |
| `ngram` | 20 / 20 = 100.0% | 1.000 | 12.5% |

`base` 控制跑与既有基线一致（m-05 排第 2，MRR@5 0.975），证明 28 题的 expect/anchor 与评分接线无误；控制跑不是质量读数，不替代主读数。`ngram` 控制跑多出的 negFp 12.5% 仍来自 neg 题 `n-04` 的假阳性。

## 真实漏检账本

- 检查本机已登记的 7 个项目（`C:/Users/broke/.keep-one-memory/projects.md`）的 `.keep-memory/local/reflect/misses.jsonl`：当前均不存在该文件，自动起账样本 **0 条**。
- 历史接力棒归档曾记录 1 条待裁决（2026-11-22「番茄 上传 接口 批量」），但不在当前账本中，也不足 20 条，无法作为成批语义漏检样本。
- 未裁决的零命中不入题集（沿用 2026-11-20 决定），本报告不替零命中补期望或猜题。

## 三条重开条件判定

既有重开条件文本（`docs/plan/2026-11-18-recall-quality-design.md` §二）保持不变：

| 条件 | 判定 | 证据 |
|---|---|---|
| 语义型漏检（字面零重叠）≥ 20 例 | **不满足** | 真实漏检账本当前 0 条（7 个项目均无 `misses.jsonl`）；历史记录仅 1 条待裁决，未达 20 例 |
| paraphrase 题集 R@5 < 70% | **满足** | 主读数 `base` R@5 = 0 / 20 = 0.0%（种子集口径内） |
| glossary 扩展补救率 < 30% | **不满足（无数据）** | 没有真实漏检账本样本，无法计算 glossary 扩展在真实语义漏检上的补救率；paraphrase-28 沙箱 glossary 为空，不能替代真实样本判定 |

三条必须同时满足才立项；当前仅满足第 2 条，且 `ngram` 实验也没有证明存在可替代语义层的确定性方案（纯换说法仍全零命中、假阳性上升）。**结论：维持向量冻结，运行时 `search` 零变化。**

## 题集与实验局限

- paraphrase-28 是 28 题种子集（20 正 / 8 负），不是从真实流量抽样，也不是排行榜；0/20 是「字面 AND + 空 glossary」的预期读数，只说明语义缺口在种子集内的量级，**不单独构成向量立项依据**。
- 本实验中的 `ngram` 只是确定性词面增强候选，不代表完整词面方案；`embed` 信号因未提供外部命令没有读数，不能据此判断任何具体嵌入模型的效果。
- 实验台与报告都只进开发仓，不随安装包发布；本轮不新增 npm 依赖、不联网、不内置模型或密钥，不改变 `kom search` 的排序与算法。
- 派生缓存边界维持既有决策：若未来三条同时满足并解冻，也只做派生缓存——只落 `.keep-memory/local/`、不入库、默认关闭，Markdown 仍是唯一事实源。本轮不写实现。
- 后续真实漏检由 `kom search` 零命中自动写入 `local/reflect/misses.jsonl`，裁决后按 paraphrase 题集格式只增不删；等样本 ≥ 20 且补齐真实数据时用同一实验台重跑本报告。

## 关联

- 实验台与协议：`scripts/semantic-bench.mjs`、组 252（`scripts/selftests/groups-bn.mjs`）
- 基线文件：`docs/quality/bench/paraphrase-28.jsonl`、`docs/quality/bench/paraphrase-28.baseline.json`
- 判据来源：`docs/plan/2026-11-18-recall-quality-design.md` §二、`.keep-memory/decisions.md` 2026-11-15 / 2026-12-19 条
