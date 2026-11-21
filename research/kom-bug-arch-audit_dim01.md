# Dim01 · 数据完整性与解析一致性

Route: C · 证据：仓库源码行号 + 沙箱实证（kom-audit3 / kom-audit-f4b / kom-audit45 / kom-audit2）

## Current state

仓库把 Markdown 结构解析收敛到 `markdown.mjs` 单点（`searchUnits` / `itemBlocks` / `fenceStates` / `unitFingerprint`），并以自测组 46 守“公共解析单点”。但单点存在不等于消费点一致：四个发现都属于“解析契约的某个维度在部分消费点丢失”。

## Key findings

### F1【P1·实测】trimDailyLog 不感知代码围栏，日志原文被劈开

`tidy.mjs:279-321` 的 `trimDailyLog` 用 `itemBlocks(lines, sec.start, sec.end)`（tidy.mjs:291）枚举「完成」分区条目，全程不查 `fenceStates`。同文件 `tidyLoops`（tidy.mjs:126）与 `tidyDecisions`（tidy.mjs:224）都已用 `fenceStates` 守卫——这是 F-28（0.0.34 已修）的同族漏洞在日志裁剪路径的残留。[^f1-code]

实证（沙箱 kom-audit3）：构造 >16KB 当日日志，「完成」分区内嵌 ```bash 围栏，围栏内有 `- FAKE_INSIDE_FENCE 围栏内的示例列表`。跑 `kom tidy` 后：
- 归档 `log/archive/<date>.md` 含 `FAKE_INSIDE_FENCE` 行，但**不含任何围栏标记**——示例代码被当成真实记忆条目转存；
- 主文件留下 ```` ```bash ```` 紧跟 ```` ``` ```` 的空围栏，围栏体消失，后续真实条目裸露。

触发面比手工 tidy 更大：`autoTidyAtRecall` 每次 recall 都调 `tidyLogs`（tidy.mjs:581），且 `trimDailyLog` 对**每个**历史日报检查体积（tidy.mjs:355-358）。任何 >16KB 的日报在每次开场都会被裁剪。后果：① 日志结构损坏；② 围栏内示例进入 search 命中集与 reflect 缺词候选（污染检索与反思）；③ 违反“只搬不删保语义完整”的 tidy 哲学（行还在，但围栏语义丢了）。

### F4【P1·实测】trimLoopsBudget 同样不感知围栏

`tidy.mjs:454-546` 的 `trimLoopsBudget` 用 `itemBlocks(lines, nextSec.start, nextSec.end)`（tidy.mjs:490）按字节转存「下一步」底部条目，同样不查 `fenceStates`。[^f4-code]

实证（沙箱 kom-audit-f4b）：「下一步」分区 >8KB，围栏置于分区尾部（超出保留预算的位置）。`kom tidy` 后围栏内 `- BUDGET_FAKE_INSIDE_FENCE` 被搬进 `open-loops-archive.md`，归档无围栏标记，主文件围栏标记与内容分离。第一次夹具（围栏在分区头部、落在保留前缀内）未触发——说明漏洞只在围栏落入转存区时暴露，隐蔽性高。

### B45【P2·实测】lifecycle / ui / cmdCold 对 decisions.md 不用 ADR 解析，指纹链断裂

`search.mjs:376` 对 decisions 类目标传 `adr: t.category === 'decisions'`，整节 ADR 为一个 unit、一个指纹。`lifecycle.mjs:62` 的 `enumerateEntries` 调 `searchUnits(md)` **不传 adr**，decisions.md 被切成 heading + 多个 list 碎片。[^b45-code]

`lifecycle.mjs:54-55` 注释明言“与 searchMemory 同源（searchUnits + unitFingerprint），否则指纹对不上展示账”——实现恰好违反了这条自我契约。`hits.mjs:77` 用 `[false, true].some(adr => …)` 双解析，所以 `hit:` 记账不受影响；断链只在 lifecycle 侧。

实证（沙箱 kom-audit45 / kom-audit-x）：
- search 展示决策条目，presented.jsonl 记 `fp=cf49d03bbd`（ADR 整节）；
- `reflect --cold` 仍把该条判冷，列出的是 `fp=15e12ea99f`（heading 碎片）——两侧指纹无交集；
- `reflect --cold <search 输出的 id>` 报“未命中任何条目”，退出码 1。

连带影响：`ui.mjs:83` 的 fileHealth 用 `enumerateEntries`，decisions.md 条目数虚高（实证 51 条目 vs 实际 1 条决策）、冷数失真；`cmdCold` 单条查询与 search id 不互通。

### B77【P2·实测】setFocus 把含 ✅ 的未完成焦点整条转入 log「完成」

`loops.mjs:82`：`const done = DONE_CHECKBOX_RE.test(t) || t.includes('✅');`——用子串 `includes('✅')` 判完成态。[^b77-code]

但 batch done 自己写出的水位行正是 `${id} ✅(${detail}) → 下一步 ${next.id} …`（batch.mjs:350-352），语义是“上一卡完成、下一卡未竟”。实证（沙箱 kom-audit2）：焦点 `- [ ] 批次甲：W1 ✅(0.1.0) → 下一步 W2 尚未开工`，跑 `kom focus 全新事项` 后，整条（含“W2 尚未开工”）被转入当日 log「完成」分区，**不进「下一步」**。kom 自己生成的在途焦点被 kom 自己的换防逻辑误判为已完成，未竟语义丢失。

## Stakeholders / affected systems

recall（每次开场自动裁剪）、tidy、search 命中集、reflect 缺词候选、reflect --cold、ui 面板、status 冷判定、batch 水位接力。

## History / context

F-28（tidyLoops 围栏）0.0.34 已修，审计档明言“tidyDecisions 早用过的 fenceStates 在 tidyLoops 漏用，补一个循环守卫 + 7 条断言即收口”。F1/F4 是同一教训在另外两个 itemBlocks 消费点的重演。B45 与 F-13（冷记忆前缀单点，0.0.49 已修）同属“冷判定口径漂移”家族，但这次漂移的是解析模式而非路径前缀。

## Tensions / failure modes

- “只搬不删”保证原文行不丢，但**结构**损坏不被该哲学覆盖——围栏被劈开后，归档里的示例代码与主文件的空围栏都不再是合法 Markdown 语义。
- 文本启发式（`includes('✅')`）与生成格式（batch 水位行）互相打架：判定口径与生成口径不同源。
- 解析单点 + 可选参数（`adr`）把一致性责任推给每个调用方，调用方漏传即静默失真，无编译期/测试期强制。

## Confidence

F1/F4/B45/B77 均为沙箱实测复现（high）。触发条件明确，修复方向清晰（补 fenceStates 守卫 / 统一 adr 解析 / 完成态只认 checkbox）。

[^f1-code]: File: scripts/lib/tidy.mjs, L279-321（trimDailyLog）与 L490（trimLoopsBudget 的 itemBlocks 调用）；对照 L126/L224 的 fenceStates 守卫。
[^f4-code]: File: scripts/lib/tidy.mjs, L454-546（trimLoopsBudget），L490 `const blocks = itemBlocks(lines, nextSec.start, nextSec.end);`。
[^b45-code]: File: scripts/lib/lifecycle.mjs, L62 `for (const u of searchUnits(md)) {`；对照 scripts/lib/search.mjs L376 `searchUnits(md, { adr: t.category === 'decisions' })`。
[^b77-code]: File: scripts/lib/loops.mjs, L82 `const done = DONE_CHECKBOX_RE.test(t) || t.includes('✅');`；对照 scripts/lib/batch.mjs L350-352 水位行生成。