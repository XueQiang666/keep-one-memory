# 第四轮审计两份文档评审（2026-11-21）

- 评审对象：`research/kom-bug-arch-audit_final.md`（151 行）与 `.scratch/archive/2026-11-21-00-bug-arch-backlog.md`（92 行），提交 549b9b7，审计基线 a6b1c22 / 0.0.65
- 评审方法：逐条回源码核对行号、字段名、守卫现状与调用链（未复跑 3005 条全量自测，按报告口径引用基线）；横向核对 final、backlog、`research/kom-bug-arch-audit_cross_verification.md`、`research/kom-bug-arch-audit_evidence.json`、`research/qa/…_research_check.json` 五份产物的口径一致性
- 一句话结论：技术结论基本扎实（15 条正文发现逐条可复核，仅 3 处行号/根因偏差），但**两份文档账实不符且互补而非同源**——F3 在报告里没有正文、B45 在排期里没有卡，单读任一份都无法完整执行；另有 4 处修复卡按现状落地会踩坑

## 一、账实核对：口径三处不符

| 文档声称 | 实际 | 依据 |
|---|---|---|
| 确认 12 项、证伪 4 项（final L5、cross_verification 头、commit message） | 确认 16 项（12 项实测复现 + 4 项代码级推证）、证伪 5 项 | final 正文 15 条 + 缺失的 F3 = 16；cross_verification 的 High Confidence 恰 12 条、Medium 4 条（E1/E2/R1/B21）；证伪区列 B58/H2/H3/H4/R2 共 5 条 |
| P2 发现（7 项）（final L43） | 正文 ### 标题 10 条（B45/B77/B10/E1/G1/B33/B32/B79/B42/B21），加 F3 应为 11 条 | `Select-String '^### '` 计数 |
| 6 批 16 卡（backlog 交接口径） | 17 卡（3+1+4+4+2+3） | `^\s*- \[ \]` 计数 |

“12+4”不是 final 的孤立笔误：同一口径在 cross_verification 与 commit message 一路沿用，说明是统计口径本身错了。最可能的成因是把 4 项代码级推证误记成“4 项证伪”，而真实证伪是 5 项；于是 12（High）与 4（Medium）被合并成“12 项确认、4 项证伪”。无论成因如何，两份文档与提交信息都必须统一为“16 项确认（12 实测 + 4 代码级）、5 项证伪”。

## 二、硬缺陷（阻断执行，建议先改文档再开工）

### R-1 F3 在最终报告里没有正文条目
- 现状：F3 只出现在 final 的两处概括（L17 总体结论、L143 架构建议）；位置、触发、实证、后果、修复方向全缺。证据实际在 `research/kom-bug-arch-audit_cross_verification.md`（kom-audit-f3：`Maximum call stack size exceeded`）与 `_evidence.json` 第 9、10 条（`scripts/lib/scale.mjs:38` `MAX_SIZE = 1000000`；`scripts/lib/search.mjs:447` `hits.splice(0, hits.length, ...ranked, ...tail)`）。
- 后果：只读 final 的人无法知道 F3 崩在哪、为什么 150000 会崩、验收怎么跑；排期卡批四的 F3 卡（backlog L50-53）反而是全文最可执行的一段，形成“报告缺、卡完整”的倒挂。
- 建议：把 cross_verification 的 F3 段提升为 final 的 `### F3【P2·实测】…` 独立条目，并注明证据编号；同时把 `Math.max(...hits.map)` 两处（`search.mjs:501`、`search.mjs:588`）与 V8 spread 实参上限的关系写清。

### R-2 B45 在排期卡里没有修复卡，ARCH-2 悬空
- 现状：backlog 只有 ARCH-2 的验收句“B45 修复后该断言绿”（L86），没有任何卡修 B45 本身。
- 后果：ARCH-2 是“先红后绿”的守卫卡，它依赖的绿灯永远不会出现；批六整卡不可关闭。
- 建议：批三或批一补一张 `B45 lifecycle/ui/cmdCold 对 decisions 用 ADR 解析` 卡，验收写“`kom search` 输出的 decisions id 能被 `kom reflect --cold` 读回、`ui fileHealth` 决策条目数不虚高”。

### R-3 F2 卡按现状不可执行
- 现状：卡面要求“lib/ 各模块（config/search/args/scale 等）的 fail 调用改抛”，但全 `scripts/lib/` 共 199 处 `fail(`（`config.mjs` 单文件 36 处）。卡面只写“改动面广，建议拆子卡”，没有给出“哪些 fail 必须保持 exit、哪些改抛”的分类矩阵。
- 风险：199 处一把梭会把用户输入错误（未知参数、`--basis` 太短）也变成异常，入口 catch 后若统一降级，用户会看到“命令成功但没生效”；反过来漏改环境读失败，F2 的降级承诺仍然落空。
- 建议：F2 拆成三张子卡——①定义三类错误（用户输入 / 环境读失败 / 内部不变量）与“fail → throw 标记错误”的判定表；②新增 `lib/` 抛错原语并迁移 config 读取链（`config.mjs:70-78/94-114` 两段）；③入口 `kom.mjs` 收口 catch 与 boot/autoTidy 降级回归。先做②的 config 段即可让 F2 的实证场景转绿。

## 三、技术核对：15 条正文发现逐项结果

| 编号 | 核对结果 | 偏差/备注 |
|---|---|---|
| F1 | 成立。`tidy.mjs:291` 在 trimDailyLog 内无 fenceStates；同文件 `tidy.mjs:126/224` 已有 | 无 |
| F4 | 成立。`tidy.mjs:490` 在 trimLoopsBudget 内无 fenceStates | 同函数还有 `tidy.mjs:509`（scene 分区）也调 itemBlocks，卡面只写 490；ARCH-1 若做成“每个 itemBlocks 调用所在函数含 fenceStates”，会连带 509 |
| F2 | 成立。`base.mjs:64-67` exit；`boot.mjs:64-72` catch 不可捕获 exit | 规模被低估：199 处 fail，见 R-3 |
| B45 | 成立。`lifecycle.mjs:62` `searchUnits(md)` 无 adr；`search.mjs:376` 传 `adr: t.category === 'decisions'` | 无 |
| B77 | 成立。`loops.mjs:82` `DONE_CHECKBOX_RE.test(t) \|\| t.includes('✅')` | 修复面漏 `loops.mjs:102` 同款判断（见 R-4） |
| B10 | 成立。`search.mjs:578-602` 单 try + 空 catch，`recordMiss` 在 601 最后 | 空 catch 是刻意设计（“附赠信号”），加 stderr 与哲学冲突，见四-3 |
| E1 | 成立。`engine.mjs:21-28` 无 withBestEffortLock/holdsLock | 无 |
| G1 | 成立。`batch.mjs:270-271/299/369-379` 只 touchActivity+noteVer | 已核实间接链路：start/done/close 走 `batch.mjs:201-202` focusWatermark → `setFocus(…,{quiet:true})` → `loops.mjs:138` markWriter('batch')，`memory.mjs:280-285` writerKind 默认 memory，卡面“kind=memory”成立 |
| B33 | 成立，但根因描述不完整。`improve.mjs:137-148` 只判 `!last \|\| last.unset` | 报告称“零提案分支 L229 反而做了检查”，实际 `improve.mjs:229` 只判 `some(r => r.cmd === 'eval')`，无 ts 比较——存在性≠时序，旧 eval 也会被说成“其后已有”。修复需同时覆盖 137 与 229 |
| B32 | 成立。`improve.mjs:110` `(r.projects \|\| [])`；`learned.mjs:129` 返回字段是 `sources` | 无 |
| B79 | 成立。`timeliness.mjs:44` 用全局 `allText`（L63 拼接，含本行）做 `includes` | 无 |
| B42 | 成立。`doctor.mjs:125` 正则不含 `config.defaults.json` | 无 |
| B21 | 成立。`hooks.mjs` 全文无 assertEditorWriteSafe/underTmp；`wire.mjs:32-45` 与 `install.mjs:31-48` 各有一份内联 underTmp | 护栏还在两处重复实现，“收敛 base 单点”是真债，但 ARCH-1 ③ 只断言“含 assertEditorWriteSafe”，覆盖不到去重 |
| E2 | 成立，且“零成本”成立。`hits.mjs:83` recordHits 写盘段在 102-108；`lock.mjs:171` holdsLock→直接执行 | 报告写“hits.mjs:102-108 recordHits”，函数签名其实在 83，行号指到的是写盘段，定位不受影响 |
| R1 | 成立。`recall.mjs:251` 裸 statSync；上行 250 已用 sizeOf 算过同值 | 修复可直接复用 250 的 sizeOf 结果，连 stat 都省 |

另有 2 处行号偏差不影响定位：`hits.mjs` 报告写 102-108，函数签名在 83（102-108 是写盘段，定位仍准）；`doctor.mjs` 报告写 124-127，实际从 125 起。

## 四、修复卡按现状落地会踩的坑

### R-4 B77 只改 L82 会引入重复存档
`loops.mjs:102` 在构建“下一步”判重集合时同样用 `DONE_CHECKBOX_RE \|\| includes('✅')` 跳过条目。若只改 L82，换防时“W1 ✅ → 下一步 W2 尚未开工”会被正确判未竟并进入 openArc；但判重阶段 L102 仍把它当完成态跳过，`nextBodies` 里没有它，于是同一行被再次追加进“下一步”——从“语义丢失”变成“重复条目”。
建议：抽 `doneState(t)` 单点（只认 `DONE_CHECKBOX_RE`，可选识别 batch 水位行“→ 下一步”结构），L82 与 L102 共用；回归覆盖“换防两次不产生重复行”。

### R-5 B33 卡只改 L137，零提案分支仍会说假话
卡面验收只测“config set → eval → improve 不出提案”，不覆盖 `improve.mjs:229` 的措辞。修完 137 后，若只有旧 eval 行，零提案分支仍显示“其后已有 eval 行”，与提案分支口径再次分叉。
建议：两处统一用 `metricsRows.some(r => r.cmd === 'eval' && r.ts > last.ts)`（tuning 行有 ts，见 `config.mjs:336`；metrics 行也有 ts，见 `metrics.mjs:25`；`base.mjs:200-202` 的 nowStamp 为字典序可比的 `YYYY-MM-DDTHH:MM:SS`）。

### R-6 F2 的降级提示没有落点契约
排期卡验收要求“坏 config 下 recall 仍输出 PROJECT + MEMVER（降级提示一行）”“boot stdout 含 additionalContext（兜底文案）”，但没定义提示写到哪：stderr、stdout 注入文本、还是 boot 的 additionalContext 内。三种落点对宿主行为不同，验收无法机械判定。
建议：卡面明确“提示进注入文本的 `#` 注释行（recall）与 additionalContext 首行（boot），stderr 不依赖（hook 场景不可见）”。

### R-7 F3 验收的档位语义
卡面写 `--scale 150000`，与 `scale.mjs:38` 的 `MAX_SIZE = 1000000` 不冲突，但没说“为什么是 150000”。读者会以为要跑满允许上限。150000 是实证爆栈档，应写“回归用 150000（实证档，越过 V8 spread 实参上限），不要求跑满 MAX_SIZE”。

### R-8 批次顺序存在红绿倒挂
ARCH-1 ① 若按卡面“每个 itemBlocks 调用所在函数含 fenceStates”落地，当前 `tidy.mjs:291/490/509` 三处全红；它排在批六，F1/F4 在批一，顺序本身没问题，但卡面没写“ARCH-1 必须在 F1/F4 合入后启用”。若有人先做批六，gate 会红且看起来像守卫写错。
建议：ARCH-1 ① 标注依赖 F1/F4；或把该子项挪进批一，与修复同批红转绿。

## 五、覆盖缺口

1. 四个结构性模式没有覆盖全部 16 项。模式 1-4 解释的是 F1/F4/E1/B21/B45/F2/F3/B33/B32/B79/B77，B10（观测账本隔离）、G1（登记完整性）、B42（交付物清单）是孤立缺陷，ARCH-1 的四条守卫也覆盖不到它们。若目标是“防同族再漏”，可补三条守卫：观测账本每个 append 独立 try（B10 族）、每个写盘函数必须 markWriter 或显式豁免（G1 族）、doctor 清单从运行时 import 枚举而非手写正则（B42 族）。这三条可留作后续，不必塞进本轮批六。
2. `_evidence.json` 的 15 条与 16 项发现不是一一映射：F4 无独立证据条（靠正文 + 第 2 条 tidyLoops 对照）、E2/R1 无证据条（Medium/代码级）、F3 用第 9/10 两条。复核时按 claim 定位，别按编号猜。
3. 残余风险最大的一项是“selftests 24 组约 12k 行未逐行复审”，排期卡正确地把它排除在本轮外；但 ARCH-1/2 只补 4 类断言，不能替代全量复审。建议在 backlog“不纳入”段落补一句“ARCH-1 上线后，未覆盖的断言族以源码守卫缺口表另立卡跟踪”，避免这条风险随文档归档消失。
4. 排期卡“修复纪律”写“按项目约定自动升 patch、三处版本同改同一次提交”，与 F2 这种跨 199 处的改动匹配；但批一/批三/批四/批五各卡之间没有写“可并行/需串行”。实际只有 ARCH-1/2 与对应修复卡强依赖，其余可并行——建议补一行依赖说明，避免后续会话按批号机械串行。

## 六、建议动作

1. 先做文档修订（不改代码，约半小时）：统一“16 项确认（12 实测 + 4 代码级）/ 5 项证伪”；P2 标题改 10 项（F3 补入后 11 项）；补 F3 正文条目；补 B45 修复卡；B77/B33 卡补 L102/L229；ARCH-1 ① 改“函数级 fenceStates”并标注依赖 F1/F4；F3 验收注明 150000 的档位语义；F2 拆三张子卡。
2. 再按“批一 → 批三/四/五 → F2 子卡 → 批六”开工。理由：F1/F4/B77 改动小、当前每次 recall 的自动 tidy 都可能触发，收益最高且能先把 gate 打绿；F2 改动面最大，拆卡后独立推进，不阻塞其他批。
3. 本轮评审只做书面结论，未改任何代码与两份原件；修订动作待确认后执行（后续已按指令完成，见第七节）。

## 附：核对依据

- 行号与代码现状：`scripts/lib/tidy.mjs:126/224/291/490/509`、`scripts/lib/loops.mjs:82/102/138`、`scripts/lib/search.mjs:376/447/501/578-602/588`、`scripts/lib/engine.mjs:21-28`、`scripts/lib/hits.mjs:83/102-108`、`scripts/lib/lock.mjs:171`、`scripts/lib/improve.mjs:110/137-148/229`、`scripts/lib/learned.mjs:129`、`scripts/lib/timeliness.mjs:44`、`scripts/lib/doctor.mjs:125`、`scripts/lib/hooks.mjs`（全文无护栏）、`scripts/lib/wire.mjs:32-45`、`scripts/lib/install.mjs:31-48`、`scripts/lib/recall.mjs:250-251`、`scripts/lib/base.mjs:64-67/200-202`、`scripts/lib/config.mjs:70-114/336`、`scripts/lib/metrics.mjs:25`、`scripts/lib/batch.mjs:201-202/270-271/299/369-379`、`scripts/lib/memory.mjs:280-285`
- 文档计数（评审时）：`research/kom-bug-arch-audit_final.md` 的 `^### ` 共 15 条；`.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 的 `^- [ ]` 共 17 条。修订后为 16 条发现（P1 3 + P2 11 + P3 2）/ 20 卡
- 证据与校验：`research/kom-bug-arch-audit_evidence.json` 15 条全 verified（qa `ok=true / quality_ok=true / delivery_allowed=true / handoff_status=full`）
- 未复跑：`npm test`（报告口径 3005 通过 / 0 失败，138.8s）与 `npm run check` 89/89，按审计基线引用

## 七、修订落地（2026-11-21，按用户“原件口径修订”指令）

- `research/kom-bug-arch-audit_final.md`：头行改“确认 16 项（12 实测 + 4 代码级）、证伪 5 项”，并补口径订正行；研究产物行注明证据与发现的非一一映射；总述改 16 项并声明 B10/G1/B42 为孤立缺陷；P2 标题 7→11；补 F3 正文条目；B45/B77/B10/B33 修复方向按本评审 R-4/R-5 与判定同源补齐；第六节建议 1/3/4 补函数级守卫、150000 回归档与两处单点化。
- `.scratch/archive/2026-11-21-00-bug-arch-backlog.md`：头部补“6 批 20 卡”与依赖说明；批一增 B45 卡并改名“数据完整性与判定同源”；F2 拆 F2-a/b/c；B77 补 loops.mjs:102 与换防重复验收；B10 catch 改默认静默；F3 补档位语义与证据；B33 补 improve.mjs:229 与 ts 比较；B21 补 underTmp 单点验收；R1 改复用 sizeOf；ARCH-1 改函数级并标注依赖 F1/F4；ARCH-2 标注依赖 B45；“不纳入”补第四条。
- 口径核对：P2 区 `^### ` 11 条、总结 16 项；backlog `^- [ ]` 20 条；全文无直角引号。
- 未改任何代码，未跑测试；文档改动已提交 `cbd548f`。
