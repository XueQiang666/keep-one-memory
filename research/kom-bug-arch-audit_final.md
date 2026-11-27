# keep-one-memory 代码 bug 与架构缺陷审计（2026-11-21）

- 发现日期：2026-11-21
- 审计对象：HEAD `a6b1c22`（master，版本 0.0.65），`scripts/` 全部 56 个 lib 模块 + 入口 + 8 个脚本（约 13.7k 行）；抽查 selftests 架构守卫与 improve/lifecycle 相关断言
- 审计方法：主会话通读全部源码 + 沙箱实证复现（系统临时目录建独立 KOM_HOME/KOM_TOOLS_HOME/项目层，用真实 CLI 复现，不触碰真实记忆层与编辑器配置）；9 轮实证脚本，确认 16 项（12 项实测复现 + 4 项代码级推证）、证伪 5 项
- 前序审计：`2026-11-15-00-deep-audit.md`（第三轮，F-01～F-28 / AF-1～AF-4，已收口遗留 0 项）。本轮为第四轮独立审查，编号用 F/B/E/G/R/H 前缀避免与历史冲突
- 验证基线：`npm test` 3005 通过 / 0 失败（138.8s，6 worker）；`npm run check` 89/89。**全部确认发现均在该全绿基线下复现**——证明现有断言未覆盖这些路径
- 研究产物：`research/kom-bug-arch-audit_*.md` + `_evidence.json`（15 条证据全 verified；覆盖 12 项实测，F4 以正文+tidyLoops 对照条为据、E2/R1 为代码级无独立证据条）+ `qa/…_research_check.json`（research-synthesis 校验 full delivery）
- 状态：**待排期**（本轮只审不改，修复建议见排期卡 `.scratch/archive/2026-11-21-00-bug-arch-backlog.md`）
- 口径订正（2026-11-21 评审后）：确认项统一为 16（12 实测 + 4 代码级）、证伪 5；P2 补 F3 正文条目；订正依据见 `research/kom-bug-arch-audit_review.md`

## 一、总体结论

无 P0（无数据丢失/安全漏洞/主路径必崩）。整体纪律性依旧高：参数单点、只搬不删、fail-loud 解析、幂等归档、CAS 写前对账、原子写等承诺大多落到实处且有 selftest 守护。本轮 16 项确认发现大部分集中在**四个结构性模式**（B10 观测账本隔离、G1 登记完整性、B42 交付物清单是三个孤立缺陷，不归属四模式）：

1. **守卫按“已发现的洞”逐点补，同族不变量缺表驱动覆盖**——正确原语已存在（fenceStates / withBestEffortLock / assertEditorWriteSafe / searchUnits+adr），但“哪些消费点必须用它”靠每次审计发现一个补一个。F-28 修了 tidyLoops，F1/F4 在另外两个裁剪路径重演；F-12 修了 metrics/presented，E1 在新增的 engine 重演；P0 事故后护栏补在 wire/install，B21 在新增的 hooks 漏掉。
2. **fail-loud 的实现机制（process.exit）与降级承诺结构性冲突**——F2：库层 fail() 直接 exit，击穿 boot/recall 的 catch，坏配置让整条开场注入链静默断裂。
3. **度量/提案工具自身质保低于功能面**——F3 压测在声称支持的档位内崩溃；B33/B32 提案证据形式合规但内容失真；B79 检测器自匹配恒真。
4. **生成口径与判定口径不同源，kom 自己的产物被 kom 自己误判**——B77 batch 水位行被 setFocus 误判完成；B45 search 写的 ADR 指纹 lifecycle 读不懂。

## 二、P1 发现（3 项）

### F1【P1·实测】trimDailyLog 不感知代码围栏，日志原文被劈开
- 位置：`scripts/lib/tidy.mjs:279-321`（trimDailyLog），L291 `itemBlocks(lines, sec.start, sec.end)` 无 fenceStates 守卫
- 对照：同文件 tidyLoops（L126）/ tidyDecisions（L224）都已用 fenceStates——F-28（0.0.34 已修）的同族漏网
- 触发：>16KB 当日日志“完成”分区内嵌代码围栏，围栏内有列表形行（`- …`）。`autoTidyAtRecall` 每次 recall 都调 tidyLogs，且对每个历史日报检查体积——触发面是“每次开场”
- 实证（沙箱 kom-audit3）：围栏内 `- FAKE_INSIDE_FENCE` 被转存进 `log/archive/<date>.md`（归档无围栏标记），主文件留下空围栏（```bash 紧跟 ```），围栏体消失
- 后果：① 日志 Markdown 结构损坏；② 围栏内示例进入 search 命中集与 reflect 缺词候选（污染检索/反思）；③ 违反“只搬不删保语义完整”哲学（行还在，结构丢了）
- 修复方向：trimDailyLog 补 fenceStates 守卫（与 tidyLoops 同款），围栏内行不参与 itemBlocks 枚举；补负向探针断言

### F4【P1·实测】trimLoopsBudget 同样不感知围栏
- 位置：`scripts/lib/tidy.mjs:454-546`（trimLoopsBudget），L490 `itemBlocks(lines, nextSec.start, nextSec.end)` 无围栏守卫
- 触发：“下一步”分区超 8KB 硬预算，围栏落入转存区（分区尾部）
- 实证（沙箱 kom-audit-f4b）：围栏内 `- BUDGET_FAKE_INSIDE_FENCE` 被搬进 open-loops-archive.md，归档无围栏标记，主文件围栏标记与内容分离。第一次夹具（围栏在保留前缀内）未触发——隐蔽性高
- 修复方向：同 F1，itemBlocks 消费点统一查 fenceStates

### F2【P1·实测】库层 process.exit 击穿降级 catch：坏 config.json 让 recall/boot 整体失败
- 位置：`scripts/lib/base.mjs:64-67`（fail→process.exit）；`scripts/lib/config.mjs:100`（parseProjectConfig 坏 JSON 调 fail）；`scripts/lib/boot.mjs:64-72`（fail-open catch 拦不住 exit）
- 触发：项目 `.keep-memory/config.json` 被手改坏或云盘同步落地半截 JSON
- 实证（沙箱 kom-audit3 / kom-audit-x）：写入 `{bad json` 后，`kom recall` 退出 1 且**无 PROJECT 清单/无 MEMVER/无 git 现场**；`kom boot --format=json` 退出 1 且 **stdout 长度 0**（宿主拿到空注入，连兜底文案都没有）
- 后果：一个配置文件损坏 = 整条记忆注入链静默断裂，与 boot.mjs 头注的 fail-open 承诺直接矛盾
- 修复方向：库层（lib/）改抛带标记错误（已有 komWrite/komRead 先例），process.exit 收口到入口 kom.mjs 一处；boot/autoTidy 的 catch 才能真正降级。这是架构级修正

## 三、P2 发现（11 项）

### B45【P2·实测】lifecycle / ui / cmdCold 对 decisions.md 不用 ADR 解析，指纹链断裂
- 位置：`scripts/lib/lifecycle.mjs:62` `searchUnits(md)` 不传 adr；对照 `search.mjs:376` 传 `adr: t.category === 'decisions'`
- 违约：lifecycle.mjs:54-55 注释明言“与 searchMemory 同源…否则指纹对不上展示账”，实现违反自我契约
- 实证（沙箱 kom-audit45 / x）：search 展示决策条目 fp=cf49d03bbd（ADR 整节），reflect --cold 仍判冷、列出 fp=15e12ea99f（heading 碎片），两侧无交集；`reflect --cold <search id>` 报“未命中”退出 1
- 连带：ui.mjs:83 fileHealth 用 enumerateEntries，decisions 条目数虚高（实证 51 vs 实际 1 条决策）、冷数失真；hits.mjs:77 双解析所以 hit: 记账不受影响
- 修复方向：`searchUnits` 对 decisions.md 传 `adr:true`（或 hits 式双解析），`enumerateEntries` 调用点同源；补“search 输出的 id 必须能被 --cold 读回”的往返一致性断言

### B77【P2·实测】setFocus 把含 ✅ 的未完成焦点整条转入 log“完成”
- 位置：`scripts/lib/loops.mjs:82` `const done = DONE_CHECKBOX_RE.test(t) || t.includes('✅');`
- 触发：batch done 写出的水位行 `${id} ✅(${detail}) → 下一步 ${next.id} …`（batch.mjs:350-352），语义是“上一卡完成、下一卡未竟”
- 实证（沙箱 kom-audit2）：焦点 `- [ ] 批次甲：W1 ✅(0.1.0) → 下一步 W2 尚未开工`，跑 `kom focus 全新事项` 后整条（含“W2 尚未开工”）转入当日 log“完成”，不进“下一步”
- 后果：kom 自己生成的在途焦点被 kom 自己的换防逻辑误判完成，未竟语义丢失
- 修复方向：完成态只认 checkbox（DONE_CHECKBOX_RE），不认正文 emoji；同款判定在 loops.mjs:102（nextBodies 判重）也要同改，两处收敛到 doneState(t) 单点；或识别 batch 水位行的“→ 下一步”结构判未竟

### B10【P2·实测】cmdSearch 观测落盘共用一个 try：metrics 故障连带吞掉漏检账本
- 位置：`scripts/lib/search.mjs:577-602`，appendMetric/recordPresented/recordEngineUse/recordMiss 四个调用同一个 try，空 catch
- 触发：metrics.jsonl 不可读（readForRewrite 抛 komRead），异常跳 catch，后面 recordMiss 不执行
- 实证（沙箱 kom-audit-bugs）：B 项目 metrics.jsonl 被目录占位，零命中 search 后 misses.jsonl 不存在；A 对照正常落盘
- 后果：recordMiss 是 P1“真实漏检 ≥20 例”判据的唯一机械来源（0.0.63），一个观测账本 I/O 故障静默关掉决策判据记账通道，无告警
- 修复方向：四个账本各自独立 try/catch（或 recordMiss 提到 appendMetric 之前）；catch 内仅 `KOM_DEBUG=1` 时写一行 stderr，默认静默（保持“附赠信号不阻塞检索”哲学）

### E1【P2·代码级】engine.jsonl 追加无锁：F-12 同族漏网
- 位置：`scripts/lib/engine.mjs:21-28` recordEngineUse 直接 readForRewrite+writeText，无 withBestEffortLock
- 调用点：cmdSearch（search.mjs:599），search 是读命令不持项目写锁——正是 F-12 修复时的场景
- 对照：同一次 cmdSearch 里 recordPresented/recordMiss 都进 withBestEffortLock，唯独 recordEngineUse 没有；engine 是 0.0.60 新增（晚于 F-12 修复 0.0.30），没继承锁纪律
- 后果：并发 search 触发 glossary 扩展时 engine.jsonl 读改写互相覆盖丢行，冷判定的引擎消费信号失真（glossary 代理失真重演）
- 修复方向：recordEngineUse 套 withBestEffortLock（与 metrics 同款）；补源码守卫断言

### G1【P2·实测】batch new/add/residue 不登记写者：收尾断链提醒漏报
- 位置：`scripts/lib/batch.mjs:262-272/293-300/360-380`，batchSubNew/Add/Residue 只调 touchActivity+noteVer，不调 markWriter
- 违约：kom.mjs:123-124 注释“batch 由各自模块按写盘实况登记”，但模块只覆盖动焦点的子命令（start/done/close 经 setFocus 间接登记）
- 实证（沙箱 kom-audit-g1）：清空 .kom-writer.json 后 batch new/add，写者登记空；status 无收尾提醒
- 后果：非 git 项目（或当日未提交）里新建批次/加卡这类真实记忆写入不触发 wrapup 断链提醒
- 修复方向：batchSubNew/Add/Residue 补 markWriter(proj, 'batch', 'memory')；或 WRITER_RULES 增 batch 兜底

### F3【P2·实测】bench 在允许档位内栈溢出：spread 重排未守上限
- 位置：`scripts/lib/search.mjs:447` `hits.splice(0, hits.length, ...ranked, ...tail)`；同型 `search.mjs:501/588` 的 `Math.max(...hits.map(...))`；档位入口 `scripts/lib/scale.mjs:38` `MAX_SIZE = 1000000`，`scale.mjs:55-57` 只校验 1..MAX_SIZE
- 触发：`kom bench --scale 150000`（远低于 MAX_SIZE，属工具自己声称支持的档位）
- 实证（沙箱 kom-audit-f3）：`Maximum call stack size exceeded`，命令非零退出
- 后果：压测工具在合法档位崩溃；同型 spread 在超大 hits 集下会让 search 排序崩而不是降级，与“参数在范围内即安全”的承诺相悖
- 修复方向：spread 改循环 push（或 `hits.length = 0` 后 push）；`Math.max(...arr)` 改 `reduce`；`scale.mjs` 的 MAX_SIZE 与实测栈上限对齐，并把 150000 固化为回归档
- 证据：`_evidence.json` 第 9/10 条

### B33【P2·实测】improve 的 IMP-TUNING-UNMEASURED 不检查调参后是否已有 eval
- 位置：`scripts/lib/improve.mjs:137-148`，`if (!last || last.unset) return [];` 后直接出提案，证据串声称“其后 metrics 无 eval 行”
- 违约：规则没检查 metricsRows 是否有 ts 晚于 last.date 的 eval 行；零提案分支（`improve.mjs:229`）也只判 `r.cmd === 'eval'` 存在性，不比较 ts——同规则两路径都不看时序，且口径不一
- 实证（沙箱 kom-audit-bugs）：config set → reflect --eval（落 eval 行）→ improve 仍输出 IMP-TUNING-UNMEASURED
- 后果：提案证据陈述与事实相反，违反 M7“无证据模板拒收”铁律（证据键在但内容假）；用户照提案再跑 eval 是无用功
- 修复方向：规则增 `metricsRows.some(r => r.cmd==='eval' && r.ts > last.ts)` 检查（两处同改）；证据串改为可复核

### B32【P2·实测】improve 的 IMP-LEARNED 证据引用不存在字段，来源项目恒空
- 位置：`scripts/lib/improve.mjs:110` `(r.projects || []).join('、')`；crossDismissCandidates 返回字段是 `sources`（learned.mjs:129），无 projects
- 实证（沙箱 kom-audit-bugs）：两项目判噪同词后 improve 输出“2 个项目判噪：”冒号后空白
- 后果：count 正确但“哪两个项目”关键证据丢失，用户无法核对判噪来源；`|| []` 兜底把字段名错误静默吞掉
- 修复方向：改用 `r.sources.map(s => s.name).join('、')`；补字段名一致性断言

### B79【P2·实测】timeliness 日期型悬空指针自匹配，永不报告
- 位置：`scripts/lib/timeliness.mjs:44` `if (dateM) return !allText.includes(dateM[0]);`，allText 是全局内容文件拼接（L63）含本行自身
- 实证（沙箱 kom-audit-bugs）：profile.md 追加 `[已过期 → 见 2099-01-01 的替代决策]`，status 无悬空告警
- 后果：日期型悬空指针检测完全失效（false negative），与 M0-a“漏认等于无声失效”同型；文件型目标不受影响
- 修复方向：判定前从 allText 排除当前行，或改为“除本行外是否还有该日期”

### B42【P2·实测】doctor 交付物清单不含 config.defaults.json
- 位置：`scripts/lib/doctor.mjs:124-127` DELIVERABLE_FILE_RE 只匹配 SKILL.md/scripts/references/templates
- 违约：config.defaults.json 是运行时必需参数单点（config.mjs:21/70-71 缺它直接 fail），但不在比对清单
- 实证（沙箱 kom-audit-bugs）：isDeliverable('config.defaults.json')===false
- 后果：普通拷贝安装点若 config.defaults.json 缺失/过期，doctor 逐文件比对测不到，报“拷贝一致”而运行时行为漂移
- 修复方向：DELIVERABLE_FILE_RE 增 `config\.defaults\.json`（根目录运行时依赖）；或改为按运行时 import 实际加载枚举

### B21【P2·代码级】hook install/uninstall 无临时目录护栏
- 位置：`scripts/lib/hooks.mjs` 全文无 assertEditorWriteSafe/underTmp；对照 wire.mjs:32-45 / install.mjs:45-48 都有
- 触发：测试/压测把 KOM_HOME 指向临时沙箱但漏带 KOM_TOOLS_HOME，presentTargets() 命中真实 ~/.workbuddy 等，把指向临时脚本的 hook 写进真实配置
- 实证：代码级 grep 零命中护栏；本机真实 ~/.workbuddy 存在（未真写以免破坏环境）
- 后果：与 P0 事故同型死链，通道从指针块换成 hook；临时目录清理后 hook 静默失效
- 修复方向：cmdHook install/uninstall 入口加 assertEditorWriteSafe（与 wire 共用单点）；underTmp 逻辑收敛到 base.mjs 一处

## 四、P3 发现（2 项）

### E2【P3·代码级】hits.jsonl 追加无锁但调用方持锁，隐式契约未文档化
- 位置：`scripts/lib/hits.mjs:102-108` recordHits 无锁；唯一调用点 cmdLog（loops.mjs:250）已持 lockForCommand
- 当前安全，但头注未声明“调用方必须持锁”；未来若被读命令复用会重演 F-12
- 修复方向：套 withBestEffortLock（holdsLock 可重入，零成本）或头注补契约

### R1【P3·代码级】recall 日志注入上限检查用裸 statSync
- 位置：`scripts/lib/recall.mjs:251` `const sz = fs.statSync(l).size;` 无 try；同文件 sizeOf（L203）有 try
- 触发：recentLogs 枚举与 stat 之间文件被并发进程删除（另一会话 tidy 月度合并 rmSync 日报）
- 同进程内 autoTidy 先于枚举跑顺序有保证；跨进程窗口存在但概率低
- 修复方向：改用 sizeOf(l) 或包 try/catch

## 五、本轮证伪的疑点（行为正确，不需修）

- **B58 焦点区散文/子条目换防丢弃**：实证证伪——setFocus 归档“所有非空非引导行”，缩进子条目与散文都进“下一步”（审计档 D2 修复已覆盖）
- **H2 --stale-ok 消音期被正常收尾击穿**：实证证伪——消音文件存在时 reflectReminder 首行 return null，正常 log --focus 后提醒不恢复
- **H3 presented.jsonl 读失败使 status 整体失败**：实证证伪——readPresented 经 readText 返回 null 不抛，status 退出 0（读侧降级有效，与 B10 写侧连带失效形成对照）
- **H4 harvest 私钥缺 END 脱敏范围**：实证符合注释承诺——缺 END 脱敏到输入末尾，保守正确
- **R2 外部编辑后 tidy 缺省对账**：实证既有 CAS 防线有效，退出 1 拒写

## 六、架构级建议（跨发现归纳）

1. **把同族不变量升级为表驱动源码守卫**（对应 F1/F4/E1/B21/B45）：
   - tidy.mjs 内每个 itemBlocks 调用所在函数必须出现 fenceStates（函数级，覆盖 trimDailyLog:291 与 trimLoopsBudget:490/509）；
   - lib/ 内每个追加 local/ 账本的 writeText 函数必须出现 withBestEffortLock 或 holdsLock；
   - 凡写真实编辑器配置的入口（wire/install/hooks）必须过 assertEditorWriteSafe，且 underTmp 收敛 base.mjs 单点（现状 wire 与 install 各一份内联）；
   - searchUnits 的 adr 参数：decisions.md 消费点必须传 adr:true 或双解析（lifecycle/ui 两处）。
   否则下一个新账本/新裁剪路径/新接入面还会漏。
2. **库层错误改抛异常，process.exit 收口入口**（对应 F2）：lib/ 统一抛带 komWrite/komRead 标记的错误，kom.mjs 入口一处 catch→fail→exit。boot/autoTidy/improve 的降级 catch 才能真正生效。
3. **度量工具补负向探针**（对应 F3/B33/B32/B79）：最大允许档位跑通（或降 MAX_SIZE 并把 hits.splice 改循环 push、Math.max 改 reduce），150000 固化为回归档；提案证据字段与数据源字段名一致性断言；悬空检测排除自身行；improve 证据检查从“非空”升级为“可复核”。
4. **生成口径与判定口径同源 + 往返一致性断言**（对应 B77/B45）：完成态只认 checkbox，两处判定（loops.mjs:82/102）单点化；improve 两端（137/229）同口径；search 输出的 id 必须能被 --cold/hit 读回。

## 七、审计过程披露

- 全部实证在系统临时目录沙箱（kom-audit-*）进行，KOM_HOME/KOM_TOOLS_HOME 均指向沙箱，未触碰真实记忆层与编辑器配置。
- B21 仅做代码级判定，未真写真实 ~/.workbuddy（避免破坏本机 hook）。
- 实证脚本保留在 `.box-agent-scratch/verify-*.mjs`（会话临时区），沙箱目录保留在系统临时目录供复核。
- 本轮未改任何项目代码；修复排期见 `.scratch/archive/2026-11-21-00-bug-arch-backlog.md`。