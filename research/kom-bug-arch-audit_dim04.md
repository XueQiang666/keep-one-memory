# Dim04 · 度量与提案工具的正确性

Route: C · 证据：源码行号 + 沙箱实证（kom-audit-bugs / kom-audit-f3）

## Current state

仓库把“可度量”当核心资产：bench/eval/replay 共用 `searchStrict` 与 `rankOf` 单点（P7，0.0.65），improve 的每条提案必须带证据键（M7）。度量工具自身的正确性因此格外重要——它们输出的数字是决策依据。

## Key findings

### F3【P1·实测】bench --scale 在文档允许的档位内崩溃（spread 参数上限）

`search.mjs:447`：`hits.splice(0, hits.length, ...ranked, ...tail)`；`search.mjs:501/588`：`Math.max(...hits.map(h => h.cov))`。这三处把整个命中数组当 spread 实参展开。[^f3-code]

`scale.mjs:38` 的 `MAX_SIZE = 1000000`，usage 与参数校验都允许到 100 万条目。但 V8 的函数实参个数上限约 12 万（实测：120000 通过、130000 抛 RangeError）。`measureScale` 的夹具每条都含同一个词（scale.mjs:72-105），命中数 = 条目数，所以 `--scale 150000` 时候选集 15 万 > 上限。

实证（沙箱 kom-audit-f3）：`kom bench --scale 150000 --rounds 1 --json` 退出码 1，stderr `✗ 执行失败：Maximum call stack size exceeded`，stdout 空（--json 契约被破坏）。

讽刺点：scale 压测的目的正是量“大规模下检索是否撑得住”（P1-3 判据：该不该上索引），而检索在压测档位内先被自己的重排实现炸掉。BM25_MAX_DOCS=200 只限制**打分**候选数，不限制 hits 数组本身的 splice 展开——尾部降级路径（tail 非空）恰好是必炸路径。真实记忆层命中 12 万条目前不现实，但这是“工具在自己声称支持的范围内失效”，且失败信息（英文堆栈摘要）不指向真因。

### B33【P2·实测】improve 的 IMP-TUNING-UNMEASURED 不检查调参后是否已有 eval

`improve.mjs:137-148` 的 `ruleTuningUnmeasured`：`if (!last || last.unset) return [];` 之后直接出提案，标题“参数 X 调过但没量化过效果”，证据串声称“其后 metrics 无 eval 行”。[^b33-code]

但规则**没有**检查 `metricsRows` 里是否存在 ts 晚于 `last.date` 的 eval 行。零提案分支的交代文案（improve.mjs:229）反而做了这个检查（`metricsRows.some(r => r.cmd === 'eval')`）——同一规则的两条路径口径不一致。

实证（沙箱 kom-audit-bugs）：`config set reflect.staleDays 21` → `reflect --eval`（落 eval 行）→ `kom improve` 仍输出 IMP-TUNING-UNMEASURED。用户照提案再跑一次 eval 是无用功；更糟的是提案的证据陈述（“其后无 eval 行”）与事实相反，违反 M7“每条建议必须引用证据键、无证据模板拒收”的铁律——证据键在，但证据内容是假的。

### B32【P2·实测】improve 的 IMP-LEARNED 证据引用不存在的字段，来源项目恒为空

`improve.mjs:110`：`evidence: \`…（${r.count} 个项目判噪：${(r.projects || []).join('、')}）\``。[^b32-code]

但 `crossDismissCandidates` 返回的行结构是 `{ term, sources, count }`（learned.mjs:129），`sources` 是 `[{name, date}]`，**没有 projects 字段**。`r.projects || []` 恒为 `[]`。

实证（沙箱 kom-audit-bugs）：两个项目判噪同一词后，improve 输出 `跨项目判噪回流 term=zzz噪声词（2 个项目判噪：）`——冒号后空白。count=2 正确，但“哪两个项目”这一关键证据丢失，用户无法核对判噪来源。`|| []` 兜底把字段名错误静默吞掉（对比：若直接 `r.projects.join` 会抛 TypeError 反而早暴露）。

### B79【P2·实测】timeliness 日期型悬空指针自匹配，永不报告

`timeliness.mjs:39-46` 的 `danglingTarget`：日期型目标判 `!allText.includes(dateM[0])`，而 `allText` 是**全部全局内容文件拼接**（timeliness.mjs:63），包含正在检查的这一行本身。[^b79-code]

`[已过期 → 见 2099-01-01 的替代决策]` 这行里的 `2099-01-01` 必然出现在 allText 里（就是它自己），所以 `includes` 恒真、`danglingTarget` 恒假——日期型悬空指针**永远不会被报告**。文件型目标（查 exists）不受影响。

实证（沙箱 kom-audit-bugs）：全局 profile.md 追加指向不存在日期 2099-01-01 的 [已过期] 条目，`kom status` 无悬空告警。该检测器对日期型目标完全失效（false negative），与 M0-a“漏认等于无声失效”的教训同型。

## Stakeholders / affected systems

bench --scale（索引决策判据）、improve 提案可信度、status 全局时效告警、调参闭环。

## History / context

P7（0.0.65）刚把度量口径收敛到 searchStrict 单点，但单点内部的实现缺陷（spread）不在口径守卫范围内。M7 的证据键铁律有 emit() 硬检查（improve.mjs:165-169），但只查字段非空，不查字段值与事实一致——B33/B32 都是“形式合规、内容失真”。

## Tensions / failure modes

- 度量工具的质保低于功能面：功能面有 3005 断言，度量工具的边界（最大档位、字段名、自匹配）没有对应负向探针。
- `|| []` / `|| ''` 式兜底把契约错误变成静默空值，与仓库 fail-loud 哲学相悖。
- 自匹配类 bug（B79）是“检测器把被检对象当证据”的经典陷阱，需要排除自身行。

## Confidence

F3/B33/B32/B79 均沙箱实测（high）。

[^f3-code]: File: scripts/lib/search.mjs, L447/L501/L588（spread 展开）；scripts/lib/scale.mjs L38 MAX_SIZE=1000000。
[^b33-code]: File: scripts/lib/improve.mjs, L137-148（ruleTuningUnmeasured）；对照 L229 零提案分支的 eval 检查。
[^b32-code]: File: scripts/lib/improve.mjs, L110（r.projects）；scripts/lib/learned.mjs L129（返回 sources 字段）。
[^b79-code]: File: scripts/lib/timeliness.mjs, L39-46（danglingTarget）与 L63（allText 拼接）。