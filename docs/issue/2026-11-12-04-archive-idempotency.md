# 归档幂等与数据完整性（D-04 / D-10）

- 发现日期：2026-11-12
- 等级：D-04 P0；D-10 P2
- 状态：D-04 已修复；D-10 已统一
- 涉及模块：`scripts/lib/tidy.mjs`、`scripts/lib/base.mjs`、`SKILL.md`、`references/memory-hygiene.md`、`templates/`
- 返回台账：`2026-11-12-00-defect-register.md`

---

## D-04 · P0 · 单日日志归档在崩溃重跑时重复写入

**位置**

- `scripts/lib/tidy.mjs:267-302` — `trimDailyLog()`：把「完成」分区最早条目搬进 `log/archive/<date>.md`。
- `scripts/lib/tidy.mjs:290-298` — 归档块直接 `writeText(arcFile, block)`，**没有任何幂等标记**。
- `scripts/lib/tidy.mjs:290` 注释：「先归档后改主日志：归档写失败时主日志未动，重跑无重复」——只覆盖了「归档写失败」这一半，没覆盖「归档写成功、主日志写失败 / 进程被杀」。
- 对照：同文件里三处都做了幂等——`tidyLoops` 的 `archiveMarker`（`:193-200`）、`tidyDecisions`（`:250-256`）、`trimLoopsBudget`（`:478-484`），月度合并也有 `mergeMarker`（`:306`、`:370-376`）。

**现象与证据（沙箱复现，函数级）**

构造 37185 字节、400 条「完成」记录的当日日志，跑一次 `tidyLogs`，再手动恢复主日志以模拟「主日志写失败后进行到一半」，跑第二次：

```
=== 第 1 次 tidyLogs ===
{"merged":0,"trimmed":[{"date":"2026-11-12","moved":200}],"failed":0}
=== 第 2 次 tidyLogs ===
{"merged":0,"trimmed":[{"date":"2026-11-12","moved":200}],"failed":0}
=== 归档里首条记录出现次数 ===
归档文件: 2026-11-12.md | 第 0 条出现次数: 2 | kom tidy 转出块数: 2
```

同一批 200 条原文被写进归档两遍。

**影响**

- 归档是「只增不改的历史」，重复块会永久累积；`search` 会对同一条结论给出多处命中，排序与片段预算被噪声占用。
- 崩溃窗口正是 `writeAtomic` 注释声称要防的场景（`base.mjs:62-65`），但原子写只保证单文件不半截，不保证跨文件的「归档 → 主文件」两步幂等。
- 体积触发条件（单日 >16KB）在活跃项目里很容易达到，且 `recall` 每次自动跑瘦身，重复会被持续放大。

**延伸观察**：另外三处 `archiveMarker` 是**按整批原文哈希**判重。若崩溃后主文件里又多了新条目，搬运批次内容变化 → 哈希不同 → 旧条目仍会被追加第二份。同样的窗口在 `tidyLoops` / `tidyDecisions` / `trimLoopsBudget` 上并未完全封死，只是概率更低。

**修复建议**

1. `trimDailyLog` 补齐与 `tidyDecisions` 同款的 `archiveMarker(archiveBody)` 判重，先查 `prev.includes(marker)` 再决定是否追加。
2. 更彻底：按**条目粒度**判重（每个被搬条目自带哈希标记），避免「批次内容变了就重复归档」；归档文件头说明标记格式。
3. 在崩溃恢复路径上补一条自测：归档写成功 → 恢复主日志 → 再跑，断言归档中每条原文只出现一次。

**验收**：上述复现脚本跑两轮后「第 0 条出现次数 = 1」「kom tidy 转出块数 = 1」；主日志内容仍被正确裁剪到 ≤16KB；现有 tidy 自测不回归。

---

## D-10 · P2 · 「只搬不删」契约在文档与实现之间自相矛盾

**代码与文档依据（以下为修复前原文；修复后的统一口径见相应文件）**

| 来源 | 表述 |
|---|---|
| `SKILL.md:76` | 「只搬不删、归档不进开场加载」 |
| `scripts/lib/tidy.mjs:53-58`（`ARCHIVE_BANNER`，仅用于 `open-loops-archive.md`） | 「本文件不进开场加载…**原文永不删**」 |
| `scripts/lib/tidy.mjs:294-295`（日志归档 banner） | 「**只搬不删**：search 仍可命中」 |
| `scripts/lib/tidy.mjs:385` | 月度合并后 `fs.rmSync(path.join(dir, f), { force: true })` **删除日报** |
| `references/memory-hygiene.md:35` | 同一行内先写「log 日报 **永久保留**但只做摘要」，又写「按月合并为 `log/YYYY-MM.md` **并删除日报**」 |
| `references/command-reference.md:51` | `tidy` 同一行先写「只搬不删」，又写「>90 天或日报总量 >512KB 时按月合并 → `log/YYYY-MM.md`」 |
| `SKILL.md:123`（铁律 3） | 「旧条目标 `[已废弃]` **不删**」 |

**现象**：接力棒 / 决策 / 单日日志裁剪确实是「只搬不删」；但日志月度合并是「逐行并入月报后删除日报」。实现是有意为之（月报保留了原文、`search` 能命中 `log/YYYY-MM.md`），但文档把两种语义混用同一个词，甚至同一行内自相矛盾。

**影响**

- 用户对「删了没有」的预期不一致：铁律承诺「原文永不删」，而 `tidy` 会删文件；一旦合并判重（`:372` 用 `prev.includes(header)` 子串匹配）误判「已并入过」，就可能删掉未并入的日报，此时没有「原文永不删」的兜底。
- 用户会把 `ARCHIVE_BANNER` 的「原文永不删」外推到日志路径；它只描述各自的归档文件，本身不假，真正的误导来自 `SKILL.md:76` 把「只搬不删」当成全局契约。
- 排障时用户按「只搬不删」去找日报，实际已不存在。

**修复建议**

1. 统一口径为「**内容不丢、载体可换**」：明确「逐行原文保留在月报，日报文件在合并成功后删除；删除失败只告警、下轮补删」。
2. 主要修改 `SKILL.md:76`、铁律 3 的适用范围说明、`memory-hygiene.md:35` 与 `references/command-reference.md:51`；`ARCHIVE_BANNER`、日志归档 banner 与 `templates/project/open-loops.md:7` 的注释只需补「仅指本归档文件」的范围限定。
3. 顺带收紧 `:372` 的判重：用 `<!-- kom-merge:<文件名> -->` 精确匹配而非日报标题子串，避免正文里出现同名标题时误判为「已并入」而删文件。
4. 若团队更看重「永不删文件」，则改为保留日报不删，只靠 `logSortKey` 让月报承担历史检索——二选一，不要两套语义并存。

**验收**：`SKILL.md`、`references/*`、模板注释与 `tidy` 输出文案口径一致；补一条自测断言「月报缺某日正文时，该日报不得被删除」。
