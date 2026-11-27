# keep-one-memory 代码 bug 与架构缺陷审计 · 文件分析

Route: C（仅基于仓库文件与本地沙箱实证，不做外网检索）
Time Check: 2026-11-21（会话日期；git HEAD a6b1c22，master，工作区审计前干净）
Constraints: file-only；全部结论绑定仓库源码行号或沙箱复现输出；不修改任何项目代码

## 审计对象与版本

- 仓库：`D:\workspace\keep-one-memory`，版本 0.0.65（SKILL.md frontmatter / package.json / CHANGELOG 首条三处对齐）。
- 代码规模：`scripts/kom.mjs`（395 行）+ `scripts/lib/` 56 个模块 + 入口/自测脚本，合计约 13.7k 行；`scripts/selftests/` 24 个分组文件约 12.0k 行。
- 运行环境：Node v24.15.0（engines 要求 ≥18）；Windows 10 x64。
- 前序审计：`.scratch/archive/2026-11-15-00-deep-audit.md`（第三轮深审，F-01～F-28 / AF-1～AF-4，已收口遗留 0 项）。本轮为第四轮独立审查，重点找“已修纪律的同族漏网”与新增面（0.0.59–0.0.65 的观测账本 / P6/P7 / lifecycle）。

## File Inventory（关键文件）

| File | Type | Size(行) | Summary |
|---|---|---|---|
| scripts/kom.mjs | 入口 | 395 | 命令分发 + 严格开关解析 + 只读闸 + WRITER_RULES 补登记 + 错误收口 |
| scripts/lib/base.mjs | 基础 | 239 | 路径常量 / fail(process.exit) / 原子写 writeAtomic / eolOf / oneline |
| scripts/lib/args.mjs | 参数 | 120 | 白名单严格解析，空值/吞开关拒收 |
| scripts/lib/lock.mjs | 并发 | 175 | 跨进程写锁（门闩 + pid + token），withBestEffortLock |
| scripts/lib/memory.mjs | 状态 | 423 | MEMVER 内容指纹（归一化）/ lastver / 写者登记 / 并行检测 / CAS |
| scripts/lib/markdown.mjs | 解析 | 339 | 结构契约单点 / searchUnits(adr 可选) / fenceStates / unitFingerprint |
| scripts/lib/search.mjs | 检索 | 605 | searchMemory 三轮（AND→扩展→降级）+ BM25 重排 + searchStrict + cmdSearch 观测落盘 |
| scripts/lib/tokenize.mjs / bm25.mjs / normalize.mjs | 检索内核 | 35/60/14 | 2-gram + ASCII 标识符；BM25 候选内 idf；NFKC 归一化 |
| scripts/lib/recall.mjs | 读侧 | 746 | recall 清单 / 自动瘦身入口 / status 健康度 / 摘要注入 |
| scripts/lib/tidy.mjs | 写侧 | 700 | tidyLoops(围栏感知) / tidyDecisions(围栏感知) / trimDailyLog / trimLoopsBudget / autoTidyAtRecall |
| scripts/lib/loops.mjs | 写侧 | 281 | setFocus（旧焦点归档）/ appendLog / cmdLog（hit 记账 + 展示派生） |
| scripts/lib/config.mjs | 参数 | 471 | 默认值单点 loadDefaults / 项目覆盖 parseProjectConfig / 调参账本 |
| scripts/lib/reflect.mjs | 反思 | 1070 | 检测 + --apply 机械废弃 + --eval/--replay + 判噪/学习 |
| scripts/lib/reflect-read.mjs / reflect-read-extra.mjs | 只读面 | 282/195 | 漏检账本消费 / 反思提醒 / 检测器（AF-1 分层） |
| scripts/lib/lifecycle.mjs | 生命周期 | 216 | enumerateEntries / scanEntryLifecycle / cmdCold（冷条目） |
| scripts/lib/hits.mjs / engine.mjs / misses.mjs / metrics.mjs / presented.mjs | 观测账 | 159/51/96/63/117 | 五本账：显式命中 / 引擎消费 / 漏检 / 聚合指标 / 展示明细 |
| scripts/lib/improve.mjs | 提案 | 255 | 五证据面 → 九规则 → 四段式提案（每条带证据键） |
| scripts/lib/timeliness.mjs | 时效 | 88 | 全局 [待验证]/[已过期] 扫描与悬空指针判定 |
| scripts/lib/hooks.mjs | 接入 | 433 | SessionStart/End 钩子安装（JSON + TOML 块级增删） |
| scripts/lib/wire.mjs | 接入 | 410 | 编辑器指针块 + assertEditorWriteSafe 临时目录护栏 + 内联偏好 |
| scripts/lib/doctor.mjs | 体检 | 405 | 拷贝新鲜度 dirManifest / 指针版本 / 死链 / 读侧断电 |
| scripts/lib/batch.mjs / batch-state.mjs | 批次 | 585/73 | 一次一卡流转 + batchTransition 快照回滚 + 半状态对账 |
| scripts/lib/scale.mjs / bloat.mjs / bench.mjs | 度量 | 415/247/179 | 规模压测 / 候选膨胀压测 / 语料评测（沙箱隔离） |
| scripts/lib/ui.mjs | 面板 | 395 | 只读单文件 HTML（esc 转义齐全） |
| scripts/lib/team.mjs | 团队 | 331 | 冲突块分类 / owners / 协作卫生 |
| config.defaults.json | 参数单点 | 386 | 全部阈值默认值 + scope + why |
| scripts/selftest*.mjs + selftests/ | 自测 | ~12k | 128 组 3005 断言，6 worker 并行 + flaky 重试 + 架构守卫 |
| .github/workflows/ci.yml | CI | 40 | ubuntu/windows × node 18/20/22 + check/test/serial/doctor/bench-gate |

## Per-File Extraction（要点）

- **base.mjs**：`fail()` 直接 `process.exit(1)`（base.mjs:64-67）；`writeAtomic` 同目录临时件 + rename 重试 + 保留 mode；`readForRewrite` 只对 ENOENT/ENOTDIR 返回 null，其余抛 komRead。
- **markdown.mjs**：`searchUnits(md, { adr })` 的 adr 是**调用方可选参数**（markdown.mjs:122）；`fenceStates` 提供逐行围栏归属（markdown.mjs:105）。
- **search.mjs**：`searchMemory` 对 decisions 类目标传 `adr: t.category === 'decisions'`（search.mjs:376）；尾部降级重排用 `hits.splice(0, hits.length, ...ranked, ...tail)`（search.mjs:447）；cmdSearch 观测落盘共用一个 try（search.mjs:578-602）。
- **lifecycle.mjs**：`enumerateEntries` 调 `searchUnits(md)` **不传 adr**（lifecycle.mjs:62）；注释声称“与 searchMemory 同源…否则指纹对不上展示账”（lifecycle.mjs:54-55）。
- **tidy.mjs**：tidyLoops/tidyDecisions 用 fenceStates（tidy.mjs:126/224）；`trimDailyLog` 与 `trimLoopsBudget` 用 `itemBlocks` **不查围栏**（tidy.mjs:291/490）。
- **loops.mjs**：setFocus 旧焦点归档把 `t.includes('✅')` 一律判完成态（loops.mjs:82）。
- **config.mjs**：parseProjectConfig 坏 JSON 调 `fail()`（config.mjs:100）→ 库层 process.exit。
- **engine.mjs**：recordEngineUse 直接 readForRewrite+writeText，**无锁**（engine.mjs:21-28）；对比 metrics/presented/misses 均走 withBestEffortLock。
- **improve.mjs**：ruleTuningUnmeasured 只判 `!last || last.unset`（improve.mjs:138-139）；ruleLearned 证据串用 `r.projects`（improve.mjs:110），而 crossDismissCandidates 返回字段是 `sources`（learned.mjs:129）。
- **timeliness.mjs**：日期型悬空判定 `!allText.includes(dateM[0])`（timeliness.mjs:44），allText 含本行 → 自匹配。
- **hooks.mjs**：全文件无临时目录护栏；wire.mjs 有 assertEditorWriteSafe（wire.mjs:32-45），install.mjs 有 underTmp(SKILL_DIR)（install.mjs:45）。
- **doctor.mjs**：`DELIVERABLE_FILE_RE = /^(?:SKILL\.md|scripts\/.+\.mjs|references\/.+\.md|templates\/.+)$/`（doctor.mjs:125）不含 config.defaults.json。
- **batch.mjs**：batchSubNew/Add/Residue 只 touchActivity+noteVer，不 markWriter；start/done/close 经 setFocus 间接登记。
- **scale.mjs**：MAX_SIZE=1000000（scale.mjs:38）；measureScale 调 searchStrict → 继承 searchMemory 的 spread 重排。

## Cross-File Mapping

- **指纹链**：search(ADR) → presented.jsonl(fp) → lifecycle(普通解析 fp) / ui.fileHealth / cmdCold —— decisions.md 在 lifecycle 侧断链（B45）。hits.mjs 用 `[false,true].some(adr=>…)` 双解析（hits.mjs:77）所以 hit: 记账不受影响。
- **围栏链**：fenceStates 单点存在；tidyLoops/tidyDecisions/glossaryTerms/searchUnits/reflect 检测器都用了；trimDailyLog/trimLoopsBudget 没用（F1/F4）。
- **锁链**：withBestEffortLock 覆盖 metrics/presented/misses/scale/bloat；engine/hits 未覆盖（engine 暴露于无锁的 cmdSearch 调用路径）。
- **护栏链**：wire/install 有临时目录护栏；hooks 没有（B21）。doctor 比对清单与 loadDefaults 运行时依赖脱节（B42）。
- **错误处理链**：kom.mjs 入口 try/catch + fail；但 lib 层（config/search/args 等）也直接 fail()→process.exit，调用层 catch 无法降级（F2）。
- **写者登记链**：WRITER_RULES（kom.mjs:125-133）+ 模块内 markWriter；batch new/add/residue 两处都没登记（G1）。

## Gaps

- 未逐行审 selftests 24 个分组的全部断言（约 12k 行），只抽查架构守卫组 46/117 与 improve/lifecycle 相关组；自测覆盖盲区由“实证复现 vs 自测全绿”的差集间接证明。
- 未在真实多机/云盘环境复现并发类问题（engine 无锁为代码级推断，沿用 F-12 已实证的同型机制）。
- TOML 手写配置兼容面（多行字符串/注释内表头）只做代码审读，未实测。

## Consolidated Themes

1. 纪律单点化 + 自测守卫是本仓库的核心资产，但守卫按“已发现的洞”逐点补，同族不变量缺少表驱动覆盖 → 同族漏洞反复残留（B45/F1/F4/engine）。
2. 库层 process.exit 与“开场/观测层降级”承诺结构性冲突（F2）。
3. 观测层（附赠信号）与决策判据（P1 漏检账本）耦合无隔离（B10）。
4. 质量工具自身（压测/体检/护栏）缺少与功能面同等的质保（F3/B42/B21）。