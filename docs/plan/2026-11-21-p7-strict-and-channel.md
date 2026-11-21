# P7 严格 AND 度量通道设计（2026-11-21，0.0.65）

> 前置：`docs/plan/2026-11-20-option-a-preconditions.md` §三 P7 / §四——
> 「明确『严格 AND』通道的形态（参数名、默认值、谁用它），保证 A 之后评测仍可复现」。
> 背景变化：A 已被 P6 实测出局（0.0.64），P7 的紧迫性从「A 上线前必须」降为
> 「度量口径的长期防腐」——但通道本身仍值得建：它修的是一个**现在就存在**的口径漏洞。

## 一、问题：degrade:false 只有一道闸，扩展轮仍在漂移度量

现状（0.0.64 之前）度量路径传 `degrade: false`，只关掉第三轮（零命中覆盖度降级）。
**第二轮 glossary 扩展仍然会跑**：`searchMemory` 的 `attempt === 1` 只检查
`!expanded || hits.length >= LOW_HIT_MIN`，不看度量身份。后果：

- glossary 增删一个互含词条，`bench` / `--eval` / `--replay` 的分数就变——
  **跨版本分数不可比**，而「同一套题相邻对比」正是 improve IMP-EVAL-DROP 规则的判据。
- `--replay` 会把「扩展捞回」记成「已修复」，污染漏检账本的修复率——
  与设计档 §4.7 八要防的「放宽后捞到记成引擎修好了」同型，只是换了个轮次。
- 未来若重开 A（主路径 minCov 放宽），`degrade:false` 根本拦不住——闸装错了位置。

P6 压测时已暴露此缝：`--bloat` 的 AND 基线传 `degrade:false` 但夹具 glossary 为空才没漂移；
真实项目 glossary 有 7 词条，`--scale` 的单词查询虽不触发扩展（单词无互含），多词场景必中。

## 二、形态（拍板）

| 项 | 决定 | 理由 |
|---|---|---|
| 参数名 | `searchMemory({ strict: true })`，经 **`searchStrict(opts)` 单点**注入 | 与 `degrade`/`minCovOverride` 同族；单点防散写（组 128 源码守卫） |
| 默认值 | `strict: false`（用户侧 `kom search` 全兜底不变） | 度量是显式身份，不是默认语义 |
| 语义 | ① 主路径 minCov=组数；② **跳过扩展轮**；③ 跳过降级轮；④ `minCovOverride` 强制 null | 三条兜底全关，量到的就是字面严格 AND |
| 谁用 | `bench --from` / `reflect --eval` / `reflect --replay`（两处）/ `bench --scale` / `bench --bloat` AND 基线 | 全部度量入口；`--bloat` 的 A 模式例外（评测专用放宽，语义自带无兜底轮） |
| 排序 | 与用户侧同一套键（tier→cov→titleHits→exactTier→bm25→order→start） | 严格通道量到的排位 = 用户侧主路径命中时的排位，口径可比 |
| 不做什么 | 不加用户侧 `--strict` 开关 | 用户要的是「找到」，兜底是产品语义；度量要的是「量准」，两者不混 |

## 三、与既有契约的关系

- **B10（组 108）不破**：它锁「eval 不吃降级」，strict 是超集（连扩展也不吃），
  原断言「任务类 0/1」在 strict 下仍成立（夹具 glossary 为空，扩展本就不触发）。
- **设计档 §4.7 八升级**：原文「bench / --eval / --replay 三处传 false」改为
  「全部度量入口经 searchStrict 单点」；`degrade:false` 散写被组 128 源码守卫禁止。
- **P6 报告口径补注**：`--bloat` AND 基线自 0.0.65 起走 strict（此前 glossary 为空，
  读数不受影响）；A 模式不变。

## 四、验证（组 128，25 断言）

1. **漂移免疫行为探针**：正文只有短写法、查询加限定词、glossary 有互含词条——
   用户侧扩展捞回（前置成立），eval 仍 0/1、replay 仍漏；**删掉词条再跑 eval 分数逐字不变**。
2. **bench 同口径**：`--with` 带词条 vs 不带，`--json` 输出逐字节一致且 R@5=0。
3. **用户侧不受影响**：扩展、三词降级照旧；`--strict` 开关拒收（不泄漏）。
4. **源码守卫**：四个度量模块全走 searchStrict、无散写 `searchMemory({degrade:false})`；
   bloat A 模式保留 minCovOverride 评测口。
5. **全组命中同口径**：严格通道与用户侧主路径对同一查询结果一致。

## 五、回写

- 前置清单 P7：❌ 未定义 → **✅ 已定义并落地**（本文档 §二）。
- A 重开条件不变（串联两关：候选面截断 + P0 增量证据）；P7 完成后，
  即便未来重开 A，历史基线仍可由 searchStrict 复现——这正是 P7 的目的。