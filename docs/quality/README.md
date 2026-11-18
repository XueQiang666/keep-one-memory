# 质量闸（M8）——检索质量的版本回归防线

这个目录是 keep-one-memory 的**可入 CI 的质量闸**。`local/` 被 gitignore，永远进不了 CI；
把冻结查询集与最小记忆层放进 git 内的 `docs/quality/`，让 `npm test`（CI 的 ubuntu/windows × Node 18/20/22 矩阵全跑）能在干净 runner 上复现同一套检索分数。

## 组成

| 文件 | 作用 |
|---|---|
| `fixture/memory/` | 最小记忆层：decisions.md / glossary.md / open-loops.md / log/2026-11-01.md。内容刻意小而稳定——每个词都是题面的一部分 |
| `fixture/eval-queries.json` | 冻结查询集（`set: quality-fixture-v1`，schema 2）：任务类 3 / canary 1 / neg 1。题面改动 = 换了一套题，必须重新记账 |
| `history.jsonl` | 期望分数账：每版本一行 `{version,date,set,taskP,taskT,canaryP,canaryT,negP,negT,note?}`。末行 = 当前应得分 |

## 闸怎么工作

组 81（`npm test` 内自动跑）：

1. 临时沙箱 `kom init` → 用 fixture 记忆层替换内容文件 → `kom reflect --eval --eval-file <fixture>`
2. 从沙箱 metrics 取本次分数，断言**任务类 / canary / neg / set 四项都等于 history 末行**
3. 任何一项不等 = 测试失败 = CI 红

两路变异测试证明闸真的会红（不是恒绿的自证）：

- **删 fixture glossary 一行**（模拟「改引擎/改内容导致召回下降」）→ 分数漂移 → 断言闸红；
- **改题面 expect**（模拟「有人偷改题」）→ 分数漂移 → 断言闸红。

## 记账纪律（每版本 delta 记录）

版本升档或有意变更检索行为后：

```bash
npm run quality:record -- --note "0.0.x 改了 XX，同套题分数不变/变化原因"
```

- 分数与 history 末行一致 → **不追加**（幂等，避免刷行；确要记录加 `--force`）
- 分数漂移 → 追加新行，`note` 写清为什么变（改了排序算法 / 改了题面 / 修了 bug）
- 连续版本的行累积起来就是「检索质量随版本演化」的 delta 记录

## 什么时候改 fixture

- 想覆盖新的检索能力（新增匹配维度）→ 加用例 + `quality:record` 记账 + note 说明
- 检索引擎有意变更导致分数变化 → 不改题，`quality:record` 追加新分数行 + note
- **不要为了让 CI 变绿而改题**——改题必须有 note 背书，history 就是审计线

## 召回基准（bench，P0-2）

上面那套是「反思质量」闸（5 题、锁死分数）。这里另有一套**召回基准**：外部 JSONL 语料装载到临时沙箱，逐题算 R@5 / MRR@5，用来跨版本、跨 commit 比较检索本身。

| 文件 | 作用 |
|---|---|
| `bench/seed-300.jsonl` | 合成语料 300 题（正例 240 / 负例 60 = 20%）。每题带 `sessions`（装成沙箱 `log/<date>.md`）、`q`、`expect`、`anchor` |
| `bench/baseline.json` | 相对基线：`r5 / mrr5 / negFp` + 测量日期与 commit |
| `bench/norm-12.jsonl` | 归一化专项 12 题（正 8 / 负 4）：全角数字字母、全角句点/斜杠、大小写，只做等价形改写 |
| `bench/norm-12.baseline.json` | 专项基线：改造前 `r5=0.125`，改造后 `1.0`——分数不能与 seed-300 互比 |
| `bench/paraphrase-16.jsonl` | paraphrase 种子集 16 题（正 12 / 负 4 = 25%）：p-* 纯换说法 6 / m-* 两字面一词换说法 6 / n-* 负例 4；n-03/n-04 兼作方案 A 的精度探针 |
| `bench/paraphrase-16.baseline.json` | 种子集首跑读数：R@5 0 · MRR 0 · negFp 0（语义缺口）；只作对照，不入 CI 门 |

跑法：

```bash
node scripts/kom.mjs bench --from docs/quality/bench/seed-300.jsonl --json
node scripts/bench-gate.mjs        # CI 跑的就是这个：断言 r5 >= baseline - 0.02
node scripts/bench-gate.mjs --from docs/quality/bench/norm-12.jsonl --baseline docs/quality/bench/norm-12.baseline.json
node scripts/kom.mjs bench --from docs/quality/bench/paraphrase-16.jsonl   # 种子集：只读数，无门
```

- **只在相对基线上判定**：题目难易变化不该被读成质量变化；要调阈值先改 `baseline.json` 并在 PR 里说明原因。
- **负例占比 <20% 直接失败**：没有负例就测不出假阳性，R@5 可以靠堆正例刷上去。
- **seed-300 是自证语料**：题面与装载内容同源，只保证「检索管道没断、排序没退」。换说法/跨域召回以第三方集为准——用 `scripts/bench-convert.mjs` 把自备语料转成同一格式后本地跑，结果同样落 `metrics.jsonl`。
- `bench` 不写真实记忆层，只往项目 `local/reflect/metrics.jsonl` 追加一行 `cmd:"bench"`；`KOM_BENCH_KEEP=1` 可保留沙箱排查。
- **paraphrase-16 是种子集，不是自证集**：真实漏检账本（`misses.jsonl`）仍为空，先建 16 题做量杯；后续真实 miss 按题只增不删。当前 R@5 = 0 是「字面 AND + 空 glossary」的预期读数，表示语义缺口有多大，**不单独构成向量立项依据**（设计档三条判据须同时满足）。控制跑（正例 `q` 换成 `anchor`，set=`paraphrase-16-control`）应得 R@5 = 1.0，用来证明接线没错；不跟 seed-300 互比。
