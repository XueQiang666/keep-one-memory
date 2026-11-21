# keep-one-memory 代码 bug 与架构缺陷审计 · 跨维度洞察

## Insight: 守卫按“已发现的洞”逐点补，同族不变量缺表驱动覆盖

Derived From: Dim01, Dim03, Dim05
Evidence Cluster: F1/F4（fenceStates 在 tidyLoops/tidyDecisions 用了、trimDailyLog/trimLoopsBudget 没用）；E1（withBestEffortLock 在 metrics/presented/misses 用了、engine 没用）；B21（assertEditorWriteSafe 在 wire/install 用了、hooks 没用）；B45（adr 解析在 search/hits 用了、lifecycle 没用）。
Rationale: 四个维度的头号发现是同一个结构：仓库已经建立了正确的单点原语（fenceStates / withBestEffortLock / assertEditorWriteSafe / searchUnits+adr），但“哪些消费点必须用它”靠每次审计发现一个补一个，没有一份“消费点 × 必须套用的原语”的表驱动守卫。自测组 46 守“解析函数只在 markdown.mjs 定义”（单点存在性），组 126 守 misses 的锁（单点消费），但都不守“所有 itemBlocks 消费点必须查围栏”“所有 local/ 账本追加必须进锁”这类全称命题。于是 F-28 修了 tidyLoops，F1/F4 在另外两个消费点重演；F-12 修了 metrics/presented，E1 在新增的 engine 重演。
Implications: 修复不应止于补这四个点，而应把不变量升级为源码扫描断言（如：tidy.mjs 内每个 itemBlocks 调用所在函数必须出现 fenceStates；lib/ 内每个 writeText 追加 local/ 账本的函数必须出现 withBestEffortLock 或 holdsLock 守卫）。否则下一个新账本/新裁剪路径还会漏。
Confidence: high

## Insight: fail-loud 的实现机制（process.exit）与降级承诺结构性冲突

Derived From: Dim02
Evidence Cluster: F2（base.mjs fail→process.exit 击穿 boot.mjs 的 catch）；B10（cmdSearch 一个 try 包四个账本，空 catch 吞连带失效）。
Rationale: 仓库同时承诺两件相反的事：对数据损坏 fail-loud（绝不静默），对开场/观测 fail-open（绝不阻断）。前者用 process.exit 实现，后者用 try/catch 实现——但 exit 不可捕获，两个承诺在“命令被当库函数复用”时必然打架。boot 包 recall、autoTidy 包 tidy、improve 包检测器都是复用场景。B10 则是另一面：降级 catch 粒度太粗 + 空 catch，把“附赠信号不阻塞”做成了“一个信号故障静默关掉其他信号”。
Implications: 库层（lib/）应改抛带标记的错误（已有 komWrite/komRead 先例），把 process.exit 收口到入口 kom.mjs 一处；降级 catch 按账本拆分并至少留一行 stderr 提示。这是架构级修正，不是单点补丁。
Confidence: high

## Insight: 度量/提案工具自身质保低于功能面，证据键形式合规但内容可失真

Derived From: Dim04
Evidence Cluster: F3（压测在声称支持的档位内崩溃）；B33（提案证据陈述与事实相反）；B32（`|| []` 吞掉字段名错误）；B79（检测器把被检对象当证据，自匹配恒真）。
Rationale: 功能面有 3005 断言 + 架构守卫 + CI 双 OS 三 Node 矩阵；度量工具只有“口径单点”守卫（searchStrict/rankOf），没有边界负向探针（最大档位、字段名存在性、自匹配排除）。M7 的 emit() 硬检查只查证据字段非空，不查值与事实一致——B33/B32 因此形式合规地输出假证据。度量工具的输出是决策依据（该不该上索引、该不该补词、该不该学停用词），其失真比功能 bug 更隐蔽、危害更 downstream。
Implications: 给度量工具补三类负向探针：① 最大允许档位跑通（或把 MAX_SIZE 降到 spread 安全值并改重排实现）；② 提案证据字段与数据源字段名一致性断言；③ 悬空检测排除自身行。improve 的证据检查应从“非空”升级为“可复核”。
Confidence: high

## Insight: “生成口径”与“判定口径”不同源，kom 自己的产物被 kom 自己误判

Derived From: Dim01, Dim04
Evidence Cluster: B77（batch done 生成 `X ✅ → 下一步 Y` 水位行，setFocus 用 includes('✅') 判完成态，把未竟的 Y 一起归档）；B45（search 用 ADR 指纹写展示账，lifecycle 用普通指纹读展示账）。
Rationale: 两处都是“写入方与读取方对同一份数据的结构假设不一致”。batch 写水位行时 ✅ 表示“上一卡完成”，setFocus 读时 ✅ 表示“整条完成”；search 写 fp 时按 ADR 整节，lifecycle 读 fp 时按 heading 碎片。单点原语存在（unitFingerprint / searchUnits）但参数（adr）与语义（✅ 的含义）没有跨模块契约。
Implications: 完成态判定应只认 checkbox（DONE_CHECKBOX_RE），不认正文 emoji；指纹消费方必须与生产方同参数（lifecycle 对 decisions 传 adr:true，或 hits 式双解析）。这类 bug 的共性是“自己写的自己读不懂”，需要往返一致性断言（写出的 id 必须能被读回）。
Confidence: high