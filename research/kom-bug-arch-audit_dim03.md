# Dim03 · 并发与共享状态写入纪律

Route: C · 证据：源码行号 + 既有审计档 F-12 的同型机制（本轮未做双进程压测）

## Current state

仓库对共享文件读-改-写的纪律非常明确：`registry.mjs:108-110` 注释“绝不在无锁下做读-改-写”；F-12（0.0.30 已修）把 metrics/presented 追加收进 `withBestEffortLock`；misses（0.0.63）、scale/bloat 账本也都走同一原语。写命令一律 `lockForCommand` + CAS。本轮检查这条纪律的覆盖面。

## Key findings

### E1【P2·代码级】engine.jsonl 追加无锁：F-12 同族漏网

`engine.mjs:21-28` 的 `recordEngineUse` 直接 `readForRewrite(p)` + `writeText(p, prev + line)`，**没有任何锁**。[^e1-code]

调用点是 `cmdSearch`（search.mjs:599）——search 是读命令，**不持项目写锁**（search.mjs 全文无 lockForCommand/tryAcquireLock）。这正是 F-12 修复时的场景描述：“读命令（search 等）不持项目写锁，追加必须进尽力而为锁”（metrics.mjs:20-21）。同一次 cmdSearch 里，`recordPresented` / `recordMiss` 都进了 withBestEffortLock，唯独 `recordEngineUse` 没有。

后果：两个并发 search 同时触发 glossary 扩展（usedAlts 非空）时，engine.jsonl 的读-改-写互相覆盖，先写者的行丢失。影响面限于观测账（冷判定的引擎消费信号），不丢记忆数据——与 F-12 同档。但 engine 账是“glossary 是否还活着”的唯一信号（decisions.md 2026-11-20：glossary 代理失真），丢行会让冷判定重新误报。

### E2【P3·代码级】hits.jsonl 追加依赖调用方持锁，契约未文档化

`hits.mjs:102-108` 的 `recordHits` 同样无锁，但唯一调用点 `cmdLog`（loops.mjs:250）已持 `lockForCommand(proj.memDir, 'log')`（loops.mjs:225），所以当前安全。与 E1 的区别是调用方是否持锁。风险在于：hits.mjs 头注没有声明“调用方必须持锁”这一隐式契约，未来若被读命令复用（例如 search 自动记 hit），会重演 F-12。`withBestEffortLock` 的 `holdsLock` 可重入设计（lock.mjs:171）本就支持这种场景，补上是零成本。

### G1【P2·实测】batch new/add/residue 不登记写者：收尾断链提醒漏报

写者登记有两条路径：模块内 markWriter（focus/log/tidy/batch start-done-close）+ 入口 WRITER_RULES 补记（reflect/release/config）。`kom.mjs:123-124` 注释明言“focus / log / batch / tidy 由各自模块按写盘实况登记……不在这里重复”。[^g1-code]

但 `batchSubNew`（batch.mjs:262-272）、`batchSubAdd`（batch.mjs:293-300）、`batchSubResidue`（batch.mjs:360-380）只调 `touchActivity` + `noteVer`，**不调 markWriter**；start/done/close 经 `setFocus`（loops.mjs:138）间接登记。即 batch 的写盘登记只覆盖“动焦点”的子命令，不覆盖“只写批次文件”的子命令。

实证（沙箱 kom-audit-g1）：清空 `.kom-writer.json` 后跑 `batch new` / `batch add`，写者登记均为空；随后 `kom status` **无收尾提醒**。`wrapup.mjs:44-51` 的判据只认写者登记（kind=memory）与 git 提交——非 git 项目（或当日尚未提交）里，新建批次、加卡这类真实记忆写入不触发断链提醒。release 经 WRITER_RULES 补记（kind=memory）所以正常。

这与 WRITER_RULES 注释的承诺（“batch 由模块按写盘实况登记”）不符：模块只登记了一半。

## Stakeholders / affected systems

engine.jsonl / hits.jsonl（观测账）、status 冷判定、wrapup 断链提醒、非 git 项目的收尾闭环。

## History / context

F-12 修复批（0.0.30）明确列了 metrics/presented/hits 三个文件，但 hits 当时靠调用方持锁规避、engine 是 0.0.60 新增（晚于 F-12 修复）——新账本没有继承既有锁纪律。G1 与 O1-03（wrapup 判据事实化，0.0.36 批）相关：当时把 markWriter 增 kind=memory/config，但没核对 batch 全部子命令的登记覆盖。

## Tensions / failure modes

- 锁纪律靠“每个新写点自觉套用”，没有表驱动守卫（自测组 126 有 misses 的源码守卫，engine 没有对应断言）。
- 写者登记的“模块自记 + 入口补记”双轨制，边界靠注释而非代码强制，batch 恰好落在两轨之间的缝里。

## Confidence

E1/E2 代码级（high 置信的机制推断，沿用 F-12 已实证同型）；G1 沙箱实测（high）。未做双进程并发压测，丢行概率与窗口大小未量化。

[^e1-code]: File: scripts/lib/engine.mjs, L21-28（recordEngineUse 无锁）；对照 scripts/lib/metrics.mjs L22 withBestEffortLock。
[^g1-code]: File: scripts/lib/batch.mjs, L262-272/L293-300/L360-380（new/add/residue 无 markWriter）；scripts/kom.mjs L123-133 WRITER_RULES 注释。