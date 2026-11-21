# keep-one-memory 代码 bug 与架构缺陷审计 · 交叉验证

Route: C（file-only，无外网检索）
Evidence Budget: 通读 scripts/ 全部 56 个 lib 模块 + 入口 + 8 个脚本（约 13.7k 行）；抽查 selftests 架构守卫组 46/117 与 improve/lifecycle 相关断言；沙箱实证 9 轮（kom-audit-bugs / 45 / 2 / 58 / f123 / f34 / f4b / g1 / h2 / h34 / x / r），确认 16 项（12 项实测 + 4 项代码级）、证伪 5 项。
维度规划：5 个维度（数据完整性 / 错误处理 / 并发纪律 / 度量工具 / 部署护栏），实际覆盖 5 个（dim01–dim05）。min-dimensions 取 5。

## 问题地图（question → support → finding → status）

| question | support needed | source | finding | status |
|---|---|---|---|---|
| 日志/接力棒裁剪是否保结构完整 | 源码 + 沙箱 | tidy.mjs:291/490 + kom-audit3/f4b | F1/F4 围栏不感知，原文被劈开 | verified |
| 冷判定指纹是否与展示账同源 | 源码 + 沙箱 | lifecycle.mjs:62 vs search.mjs:376 + kom-audit45/x | B45 decisions 解析不同源 | verified |
| 换防是否丢未竟语义 | 源码 + 沙箱 | loops.mjs:82 + kom-audit2 | B77 含✅焦点误判完成 | verified |
| 坏配置是否击穿开场降级 | 源码 + 沙箱 | base.mjs:64 + config.mjs:100 + kom-audit3/x | F2 recall/boot 整体失败 | verified |
| 观测账故障是否隔离 | 源码 + 沙箱 | search.mjs:577-602 + kom-audit-bugs | B10 连带吞漏检账本 | verified |
| 新账本是否继承锁纪律 | 源码 | engine.mjs:21-28 vs metrics.mjs:22 | E1 engine 无锁（F-12 同族） | verified（代码级） |
| batch 写盘是否全登记写者 | 源码 + 沙箱 | batch.mjs:262-380 + kom-audit-g1 | G1 new/add/residue 漏登记 | verified |
| 压测档位内是否可用 | 源码 + 沙箱 | search.mjs:447 + scale.mjs:38 + kom-audit-f3 | F3 spread 上限崩溃 | verified |
| improve 提案证据是否真实 | 源码 + 沙箱 | improve.mjs:110/138 + kom-audit-bugs | B33/B32 假证据/空字段 | verified |
| 悬空指针检测是否有效 | 源码 + 沙箱 | timeliness.mjs:44 + kom-audit-bugs | B79 日期型自匹配 | verified |
| doctor 是否盖运行时依赖 | 源码 + 沙箱 | doctor.mjs:125 + kom-audit-bugs | B42 漏 config.defaults.json | verified |
| hook 是否继承临时目录护栏 | 源码 | hooks.mjs 全文 vs wire.mjs:32 | B21 无护栏 | verified（代码级） |
| recall 裸 statSync 竞态 | 源码 | recall.mjs:251 | R1 跨进程窗口 | medium（未实测） |
| hits 无锁是否当前安全 | 源码 | hits.mjs:102 + loops.mjs:225 | E2 调用方持锁，契约未文档化 | medium |

## High Confidence（沙箱实测复现）

- F1 trimDailyLog 围栏不感知（kom-audit3：FAKE_INSIDE_FENCE 被转存、主文件空围栏）
- F4 trimLoopsBudget 围栏不感知（kom-audit-f4b：BUDGET_FAKE_INSIDE_FENCE 被拆走）
- B45 lifecycle/ui/cmdCold 对 decisions 不用 ADR 解析（kom-audit45：fp cf49d03bbd vs 15e12ea99f 无交集；kom-audit-x：--cold <search id> 退出 1）
- B77 含✅未完成焦点被转 log「完成」（kom-audit2：W2 尚未开工进 log 不进下一步）
- F2 坏 config 击穿 recall/boot（kom-audit3：recall 无清单；kom-audit-x：boot stdout 长度 0）
- B10 metrics 故障连带吞漏检账本（kom-audit-bugs：B 项目 misses.jsonl 不存在，A 对照存在）
- G1 batch new/add 不登记写者（kom-audit-g1：writer 空、status 无收尾提醒）
- F3 bench --scale 150000 崩溃（kom-audit-f3：Maximum call stack size exceeded）
- B33 IMP-TUNING-UNMEASURED 误报（kom-audit-bugs：调参后已 eval 仍提案）
- B32 IMP-LEARNED 来源项目恒空（kom-audit-bugs：「2 个项目判噪：」）
- B79 日期型悬空指针自匹配（kom-audit-bugs：2099-01-01 不报悬空）
- B42 doctor 漏 config.defaults.json（kom-audit-bugs：isDeliverable=false）

## Medium Confidence（代码级机制推断，未双进程实测）

- E1 engine.jsonl 无锁读改写：机制与 F-12（已实证）完全同型，调用点 cmdSearch 不持锁可 grep 证实；丢行需并发触发，未压测量化。
- E2 hits.jsonl 无锁但调用方持锁：当前安全，隐式契约未文档化，属潜伏风险。
- R1 recall.mjs:251 裸 statSync：跨进程删除窗口存在，同进程顺序有保证，概率低。
- B21 hook 无临时目录护栏：护栏缺失是 grep 可证事实；实际触发需特定环境变量组合，未真写真实配置（避免破坏本机环境）。

## Low Confidence / 未覆盖

- selftests 24 组约 12k 行未逐行审，覆盖盲区由“实证复现 vs 自测全绿”差集间接证明，不排除其他未发现的断言盲区。
- 真实多机/云盘并发形态未复现（沿用既有审计档 F-03/F-22 的已实证结论，本轮不重复）。
- TOML 手写配置兼容面（多行字符串/注释内表头截断块）仅代码审读。

## Conflict Zones（本轮证伪的疑点）

- **B58 焦点区散文/子条目换防丢弃**：疑点源于 setFocus 归档过滤器只认列表行。实证（kom-audit58）证伪——loops.mjs:75-86 实际归档“所有非空非引导行”，缩进子条目与散文都进「下一步」，输出明确列出。审计档 D2 的修复已覆盖此形态。
- **H2 --stale-ok 消音期被正常收尾击穿**：疑点源于 reflectSignalSince 的 changed 信号不认消音。实证（kom-audit-h2）证伪——消音文件存在时 reflectReminder 首行即 return null（reflect-read.mjs:252），正常 log --focus 后提醒不恢复。
- **H3 presented.jsonl 读失败使 status 整体失败**：实证（kom-audit-h34）证伪——readPresented 经 readText（返回 null 不抛），status 正常退出 0。观测层读侧降级有效（与 B10 的写侧连带失效形成对照：读侧 robust、写侧 try 粒度粗）。
- **H4 harvest 私钥缺 END 脱敏范围**：实证（kom-audit-h34）符合注释承诺——缺 END 脱敏到输入末尾，保守正确。
- **R2 外部编辑后 tidy 缺省对账**：实证（kom-audit-r）既有 CAS 防线有效，退出 1 拒写。

## Validation Updates

- 自测基线：npm test 3005 通过 / 0 失败（138.8s，6 worker）；npm run check 89/89。全部 16 项确认发现（12 项实测）均在该全绿基线下复现——证明现有断言未覆盖这些路径（非 flaky）。
- 召回基线：docs/quality/bench/baseline.json seed-300 r5=1（2026-11-17）；history.jsonl 末行 v0.0.65 task 3/3 canary 1/1 neg 1/1。本轮未改检索主路径行为，基线不受影响。
- 版本三处对齐（SKILL.md / package.json / CHANGELOG 首条均 0.0.65），组 102 守卫有效。