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
