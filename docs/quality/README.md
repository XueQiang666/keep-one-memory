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

## 记账纪律（发版时记录版本 delta）

发版升版本时（`CHANGELOG.md` 的 `[未发布]` 并入新版本段之后）：

```bash
npm run quality:record -- --note "0.0.x 改了 XX，同套题分数不变/变化原因"
```

- 分数与 history 末行一致 → **不追加**（幂等，避免刷行；确要记录加 `--force`）
- 分数漂移 → 追加新行，`note` 写清为什么变（改了排序算法 / 改了题面 / 修了 bug）
- 未发布阶段不追加 history 行（末行对应 `package.json` 的已发布版本）；未发布改动若改变检索分数，组 81 会先红，发版时再记新版本行并在 `[未发布]` 里写清原因
- 连续版本的行累积起来就是「检索质量随版本演化」的 delta 记录

## 外部可复现验证（自有语料）

`bench` 是开发仓脚本，**不随安装包发布**。外部使用者可以用自有语料复现验证召回质量，不需要等维护者发布公开 benchmark：

```bash
# 1. 克隆开发仓
git clone https://github.com/XueQiang666/keep-one-memory.git
cd keep-one-memory

# 2. 把自有语料转成 bench JSONL（每行一个对象：q / expect / sessions[{date,text}]；或用 ctx + date；负例给 neg:true）
node scripts/bench-convert.mjs --from my-corpus.jsonl --out /tmp/my-bench.jsonl --set my-corpus --date 2026-12-19

# 3. 跑评分（临时沙箱，不写真实记忆层；--json 机读）
node scripts/kom.mjs bench --from /tmp/my-bench.jsonl
```

读 `R@5` / `MRR@5` / `negFp` 三项；负例占比不足 20% 会直接失败。已符合 `bench` JSONL 格式的语料可跳过转换，直接 `--from`。

口径与限制：

- `bench --from` 只在开发仓提供（安装副本只保留 `--scale` / `--pairwise`），不随安装包；本仓库不承诺维护公开 benchmark。
- **paraphrase-28 是种子集**（28 题：20 正 / 8 负），不是自证集也不是排行榜；当前 R@5 0/20 是「字面 AND + 空 glossary」的预期读数，只表示语义缺口有多大，**不单独构成向量立项依据**（三条重开条件须同时满足，见 `.keep-memory/decisions.md`）。
- seed-300 是自证语料（题面与装载内容同源），只保证检索管道没断；自有语料的结果才代表你的场景。控制跑（正例 `q` 换成 `anchor`）应得 R@5 1.000 / MRR@5 0.975，用于证明接线无误。
- 一次运行只在当前项目 `local/reflect/metrics.jsonl` 追加一行 `cmd:"bench"`；`KOM_BENCH_KEEP=1` 可保留沙箱排查。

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
| `bench/paraphrase-28.jsonl` | 当前 paraphrase 集 28 题（正 20 / 负 8 = 28.6%）：paraphrase-16 的 16 题原样继承（逐字节未改）+ 新增 p-07..p-14（题面取自真实用户原话与真实机制）、n-05..n-08（干净负例：查询词在整份语料里不出现） |
| `bench/paraphrase-28.baseline.json` | 扩容后首跑：R@5 0 · MRR 0 · negFp 0；控制跑（q=anchor）R@5 1.000 / MRR 0.975——证明 28 题接线无误 |
| `bench/paraphrase-16.jsonl` / `paraphrase-16.baseline.json` | 已并入 paraphrase-28 的历史集（16 题原样躺在 28 里），保留作对照；两套题不互比分数 |

跑法：

```bash
node scripts/kom.mjs bench --from docs/quality/bench/seed-300.jsonl --json
node scripts/bench-gate.mjs        # CI 跑的就是这个：断言 r5 >= baseline - 0.02
node scripts/bench-gate.mjs --from docs/quality/bench/norm-12.jsonl --baseline docs/quality/bench/norm-12.baseline.json
node scripts/kom.mjs bench --from docs/quality/bench/paraphrase-28.jsonl   # 当前 paraphrase 集：只读数，无门
node scripts/kom.mjs bench --bloat 100,200,300,500,1000 --rounds 7 --json  # P6 候选膨胀：A 撞 BM25 尾部降级即出局（0.0.64 实测已出局）
```

> `bench --from` / `bench --bloat` 是开发仓命令：`scripts/lib/bench.mjs` / `bloat.mjs` 不随安装包发布；安装副本只保留 `bench --scale` / `--pairwise`。

- **只在相对基线上判定**：题目难易变化不该被读成质量变化；要调阈值先改 `baseline.json` 并在 PR 里说明原因。
- **负例占比 <20% 直接失败**：没有负例就测不出假阳性，R@5 可以靠堆正例刷上去。
- **seed-300 是自证语料**：题面与装载内容同源，只保证「检索管道没断、排序没退」。换说法/跨域召回以第三方集为准——用 `scripts/bench-convert.mjs` 把自备语料转成同一格式后本地跑，结果同样落 `metrics.jsonl`。
- `bench` 不写真实记忆层，只往项目 `local/reflect/metrics.jsonl` 追加一行 `cmd:"bench"`；`KOM_BENCH_KEEP=1` 可保留沙箱排查。
- **语义召回离线对照（2026-12-19）**：用开发仓实验台 `scripts/semantic-bench.mjs` 在同一语料/沙箱上对照词面基线、确定性 ngram 与可插拔嵌入命令，报告见 [`semantic-recall-baseline-2026-12-19.md`](./semantic-recall-baseline-2026-12-19.md)。当前 paraphrase-28 主读数：base R@5 0/20、ngram 5/20（negFp 12.5%）、embed 未提供外部命令未运行；真实漏检账本 0 条。三条重开条件未同时满足，维持向量冻结、运行时 `search` 零变化；报告写明题集局限与派生缓存边界。
- **paraphrase-28 是种子集，不是自证集**：漏检账本自 0.0.63 起由 search 真零命中自动起账（`misses.jsonl`，无期望待裁决），但已裁决样本仍不足以从真实 miss 长出题集；本集是从 16 题扩到 28 题做量杯（2026-11-20 扩容：+8 正 +4 负，只增不删）；后续真实 miss 按题只增不删。当前 R@5 = 0 是「字面 AND + 空 glossary」的预期读数，表示语义缺口有多大，**不单独构成向量立项依据**（设计档三条判据须同时满足）。控制跑（正例 `q` 换成 `anchor`，set=`paraphrase-28-control`）应得 R@5 = 1.000 / MRR@5 0.975，用来证明接线没错；不跟 seed-300、也不跟 paraphrase-16 互比。
- **两条真实零命中查询没入集**：2026-11-18「复审 final_review 文档复审」与 2026-11-20「孤儿层」是真实发生的零命中，但「该不该找到」尚未裁决——把未裁决的期望写进评测，等于替引擎定错标准。裁决后按同样格式补题。
- **n-03/n-04 是近似负例，口径待重做**：它们的查询词在语料里能找到，但没在同一 unit 内共现，所以当前字面引擎仍零命中；这只说明没被误伤，不说明定义正确。方案 A 已于 0.0.64 被 P6 实测出局（`docs/plan/2026-11-21-p6-candidate-bloat-report.md`）；若未来候选面问题解决后重开 A，仍须先重做负例定义——放宽后这类题会开始假阳性，正是精度探针要测的东西。
