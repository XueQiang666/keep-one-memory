# 运行时可信度修复排期（2026-11-24 本机实际使用分析）

- 来源：2026-11-24 本机使用分析（0.0.75；`doctor` 与 `hook status` 静态通过）
- 范围：只处理真实使用暴露的“状态不可信、证据不可见、度量口径不一致”；不新增检索算法，不引入向量/MCP，不改跨项目阈值
- 状态：**复审通过（2026-11-24），批一至批四已完工（2026-11-25）**。RT-2 已落地（0.0.76）、RT-4 已落地（0.0.77）、RT-1 已落地（0.0.78）、RT-5 / RT-3 已落地（0.0.79）、RT-6 已落地（0.0.80）、既有批六 R1/ARCH-1/ARCH-2 已落地（0.0.81）；引用修订与补强已落本档 §七/§八。当前无待开工卡，下一波等用户令。
- 切片方式：Matt tracer-bullet 纵向切片。每张卡必须独立可演示、可验收，并声明阻塞于哪些卡
- 发布形态（迁移时修订）：本仓库未配置外部 issue tracker；当时按单文档排期卡落地，现统一归档至 `.scratch/archive/`，新工作使用 `.scratch/<feature>/`。

## 一、盘点基线

初始化后真正有使用轨迹的项目只有 5 个：

| 项目 | 日志文件 / 完成条目 | search / recall |
|---|---:|---:|
| keep-one-memory | 8 / 97 | 29 / 43 |
| lens | 7 / 80 | 7 / 22 |
| novel-selector | 4 / 40 | 0 / 10 |
| mingchao-yuetan | 7 / 46 | 0 / 3 |
| LiveThink CN | 1 / 1 | 0 / 0 |

登记册共 14 项，其中 7 项路径已不存在：skills-workbench、mioim-note、novel-composer、salus、game01、worktree-trea-featx、novel-scribax。Jarvis 与 novel-store 只有初始化前轨迹。

本机观测：`recall` 43 次、`search` 29 次、零命中 5 次、显式命中 6 次、引擎消费 1 次；漏检账本 1 条自动待裁决；43 次 recall 中原文件总量超过 20KB 的有 14 次，开场注入写卡时 21.2KB、同场复测 21.9KB。

## 二、切片总览与依赖

| 卡号 | 标题 | 优先级 | 阻塞于 |
|---|---|---|---|
| RT-1 | 注入预算按实际载荷计量 | P1 | 无 |
| RT-2 | 散场证据按会话归属并区分未知 | P0 | 无 |
| RT-3 | 宿主运行回执进入控制台与体检 | P1 | RT-2 |
| RT-4 | 接力棒对权威状态做漂移检查 | P0 | 无 |
| RT-5 | 观测账健康面可见且可消费 | P1 | 无 |
| RT-6 | 项目登记册生命周期核验 | P2 | 无 |

前沿卡：RT-1、RT-2、RT-4、RT-5、RT-6 可并行；RT-3 只能等 RT-2。

```text
RT-1 实际注入计量 ───────────────┐
RT-2 会话级散场证据 ──> RT-3 宿主运行回执
RT-4 接力棒漂移检查 ─────────────┤
RT-5 观测健康面 ────────────────┼─> ARCH-1 守卫补表
RT-6 登记册生命周期 ────────────┘
```

既有第四轮审计的批六（R1 源码守卫、ARCH-1 表驱动守卫、ARCH-2 往返断言）不重复开卡，继续沿用 [2026-11-21 bug/arch 排期](2026-11-21-00-bug-arch-backlog.md)。ARCH-1 须在本排期 RT-2/RT-4/RT-5 合入后补入新的不变量，否则又会“先修点、后漏族”。

## 三、排期卡

### RT-1 · 注入预算按实际载荷计量 ✅ 0.0.78 落地

- 优先级：P1
- 阻塞于：无（可立即开始）
- 交付：`kom boot` / `kom recall` / `kom status` 使用同一口径显示“实际注入载荷”及其分解；预算按实际输出执行，超限先收补充摘要与提醒，焦点和代码围栏不被截断。
- 证据：修复前（0.0.77）预算只累加必读原文件，没算七日摘要、提醒、SCENE；43 次 recall 中 14 次原文件总量已超 20KB，开场注入写卡时 21.2KB、同场复测 21.9KB。旧入口为 `tidy.mjs` 的 `loadSetBytes`（文件清单 + 逐项 `statSync`）与 `recall.mjs` 的超限提示。
- 现行口径（0.0.77 的“不截断”已反转）：旧注释写明“注入上限（不截内容，改道指令）”，超限只提示；0.0.78 起按最终渲染载荷计量并压缩补充摘要与提醒，理由与代价见 §七.4。
- 根因：量的是“源文件字节”，不是“模型实际收到的载荷”；源文件未超不代表注入未超，超了也无法解释超在哪。
- 验收：
  - [x] 同一夹具下，仪表字节数等于实际渲染载荷字节数；JSON 包装层单独列出，不混入预算。
  - [x] 输出给出“必读文件 / 摘要 / 提醒 / 现场”分解，至少点名最大项。
  - [x] 超预算夹具先压补充摘要与提醒，保留焦点、当前日志有效尾部与围栏原文；被省略部分显式报数。
  - [x] 无法压到预算内时显式告警并说明剩余项，不静默截断。
  - [x] `boot --format=json` 的 `additionalContext` 与仪表口径一致。
- 负向探针：把必读文件压到预算内、但补充摘要仍超限，旧口径必绿、新口径必红；修复后必须命中新口径。
- 落地（0.0.78）：
  - 新增 `scripts/lib/injection.mjs`：统一四类分解、指标行字节固定点、摘要/提醒压缩、省略计数与不可压缩告警；`loadBudgetBytes` 归到只读预算模块 `limits.mjs`。
  - `recall.mjs` 捕获最终渲染文本后统一过预算；`status` 用 `renderOnly` 重放同一渲染取报告，不触发瘦身、展示账或指纹写入；stdout 捕获收敛到 `base.mjs`。
  - `boot --format=json` 顶层增加 `injection`：`payloadBytes` / `wrapperBytes` / `budgetBytes` / `parts`；包装开销不混入载荷预算。
  - 回归：新增组 139（15 条断言）。负向探针红态实测注入 4530B、旧仪表只报源文件 1.0KB；转绿后仪表与输出逐字节相等。本机真实 boot 载荷 7225B、仪表 7225B、包装 321B，焦点与日志尾部提示保留；全量自测 3263/0、`npm run check` 96/96、质量闸 3/3·1/1·1/1。
- 回滚：恢复旧计量入口即回到源文件口径，不涉及数据迁移。

### RT-2 · 散场证据按会话归属并区分未知 ✅ 0.0.76 落地

- 优先级：P0
- 阻塞于：无（可立即开始）
- 交付：每一场会话独立记录开场、散场、入口、主机、版本、是否动过共享记忆、是否观察到日志写入；同日多场不互相覆盖；缺本场开场时标“未知”，不再回退到别的会话或别的日期。
- 证据：
  - 2026-11-24 的 pending 记录在复核时（16:21 快照）写着 `sessionStart=1795155226529` = **2026-11-20 14:13:46**（跨日 4 天，明显是回退到了别的会话的开场）；11 分钟后（16:32:37）同一份文件被另一场会话的散场写入整份覆盖，`sessionStart` 变成 `1795505234760` = 2026-11-24 15:27:14、`runs` 由 4 变 5。同一按日单槽在十几分钟内被两场不同会话先后改写，正是本卡要修的问题；也说明这类现场证据不即时留档就会消失，负向探针必须用固定夹具，不能依赖现场文件。当时值见本机 `.keep-memory/local/pending/2026-11-24.json:46`（`:47` `unflushed`、`:50` `session`）；该 local 取证文件已不在当前工作区，仅保留文字证据。
  - LiveThink CN 出现 `sessionStart=null` 但 `unflushed=false`，见 [2026-11-18.json:19-20](file:///D:/workspace/LiveThink%20CN/.keep-memory/local/pending/2026-11-18.json#L19-L20)。
  - lens 单日至少六场开场：真实证据在 [.kom-lastver.json](file:///D:/workspace/lens/.keep-memory/.kom-lastver.json) 的 `boots` 映射（共 8 条，其中 11-23 有 6 条：11:20:31 / 14:34:24 / 15:00:48 / 15:20:48 / 15:43:35 / 15:54:48，11-24 有 2 条），不在 pending 文件里——同日 pending 只有一条 `runs: 2`，证明不了六场。同日 pending 只保留最后一次写入的会话字段，且该字段是当天**最早**一场（11:20:31）而非最后一场，见 [2026-11-23.json:37](file:///D:/workspace/lens/.keep-memory/local/pending/2026-11-23.json#L37)、[:41](file:///D:/workspace/lens/.keep-memory/local/pending/2026-11-23.json#L41)。
  - 现有实现同日单文件覆盖会话字段，且缺本场开场时回退全局 `bootTs`，见 [capture.mjs:169-171](../../scripts/lib/capture.mjs#L169-L171)（回退分支）、[capture.mjs:188-189](../../scripts/lib/capture.mjs#L188-L189)（写字段与 `unflushed` 判定）。
- 根因：按日期存证据、按会话判收尾；把“不知道本场起点”当成“本场已收尾”；按日单槽没有容量上限之外的第二条归属通道。
- 受影响消费者（改落法会静默失效，必须一并处理）：四处全部按日期单文件写死——[capture.mjs:237](../../scripts/lib/capture.mjs#L237) `unclosedNote` 用 `/^\d{4}-\d{2}-\d{2}\.json$/` 过滤、[capture.mjs:224](../../scripts/lib/capture.mjs#L224) `pendingNote` 取 `pendingPath(proj, today)`、[capture.mjs:115](../../scripts/lib/capture.mjs#L115) `stalePending` 按日期迭代（调用在 `:214`）、`capture --drop <日期>` 按日期删文件。改成按会话命名后这四处不是报错，而是永远匹配不到；兼容策略见 §七.1。
- 验收：
  - [x] 同日 3 场以上会话先后散场，各场记录均保留，入口与会话互不覆盖。
  - [x] 缺本场开场记录时结果为 `unknown`，不得使用其他会话或跨日旧起点，不得计入“已收尾”。
  - [x] 同日多会话并存且无法证明哪一场写了日志时，日志归属标 `ambiguous`，不把任一场直接判为已收尾。
  - [x] 单会话场景仍能判 `flushed` / `unflushed`，现有 Qoder CN 证据不被破坏。
  - [x] 旧版 pending 文件仍可读取与展示，不要求一次性迁移；新写入不再产生新的单槽覆盖。
  - [x] 未收尾率的分母只含“可归属且能判定”的场次，`unknown` 与 `ambiguous` 单列。
- 负向探针：构造“旧起点仍在、本场开场丢失”夹具；旧实现报 `unflushed=false`，新实现必须报 `unknown` 并拒绝计入未收尾率。
- 回滚：新记录与旧 pending 并存；停写新模式即回到旧口径，历史证据不删除。
- 落地（0.0.76）：
  - 新增 `scripts/lib/pending.mjs` 作单点：`legacyPath` / `sessionDir` / `recordPath` / `slugOf`（清洗 + sha1 前 8 位防折叠）/ `readDayRecords` / `sessionDays` / `legacyDays` / `latestRecord` / `judgeDay` / `readVerdicts` / `summarize` / `writeRecord` / `dropDayRecords` / `hasDayRecords` / `staleDayCount`；记录落 `local/pending/sessions/<date>/<slug>.json`，含 `v/date/session/ver` + 原九字段 + `host/entry/session/sessionStart`。
  - `capture.mjs`：`sessionStart = paired ? own : (session ? null : bootTs)`——有 `session_id` 但配不上本场开场记 `null`（`unknown`），仅宿主完全不给 `session_id` 时才退回单槽 `bootTs`；有会话走 `writeRecord`，无会话（手工 `capture`）仍写旧按日文件。`pendingNote` / `unclosedNote` / `stalePending` / `--drop` 全部双读，`--drop` 双删并列出两处路径。
  - `recall.mjs` `cmdStatus` 在 `wrapupNote` 后新增会话收尾率行（已收尾 / 未收尾 / 未知 / 无法归属 / 未收尾率 / 分母），`unknown` 与 `ambiguous` 各附一行原因，**不设 `exitCode`**。
  - `ui.mjs` `pendingSnapshot` 优先 `latestRecord`，无则回退 `legacyDays` 最新一份（带 `legacy: true`）。
  - 判据取舍：`judgeDay` 用“日志 mtime 晚于几场开场”，不用“落在 [开场, 散场] 内”——收尾补写常发生在散场之后，按窗口判会把补写当没写，与旧 `unclosedNote` 的 `logM >= lastAt` 同口径。
  - 回归：新增组 137（22 条断言），组 110/116 按新落法改写（各场读自己的记录、`runs` 不互相继承、无 `session_id` 与手工 capture 仍走旧单槽），组 117 只读层白名单补 `pending`；全量 3214 通过 / 0 失败，`npm run check` 94/94。

### RT-3 · 宿主运行回执进入控制台与体检 ✅ 0.0.79 落地

- 优先级：P1
- 阻塞于：RT-2（会话事件是回执的数据源）
- 交付：控制台与体检把“已配置 / 最近开场 / 最近散场 / 最近注入 / 未知 / 证据过期”分开显示；静态配置存在不再等同运行成功。
- 证据：`hook status` 只能证明配置条目存在（[hooks.mjs:443](../../scripts/lib/hooks.mjs#L443) `inspectHookTarget` 只读配置），读侧只有项目级单槽（[doctor.mjs:314-321](../../scripts/lib/doctor.mjs#L314-L321) 断电探测只认 `readTs`），DSH 只读模式不写 lastver（[boot.mjs:7-10](../../scripts/lib/boot.mjs#L7-L10) 注释、[groups-r.mjs:424](../../scripts/selftests/groups-r.mjs#L424) 断言）。
- 根因：部署检查与运行验收共用“配置存在”这一条判据；没有按宿主、项目、会话归属的运行回执。
- 回执来源与写入点（须先定，否则无法验收）：回执**从 RT-2 的会话级记录派生**，不另起一本账——RT-2 每场记录已含开场/散场/入口/主机/版本，控制台只需按宿主聚合最近时间与证据年龄。DSH 等只读宿主走“只读，运行证据不可写”状态，不伪造时间戳。
- 验收：
  - [x] 控制台每个宿主显示配置状态、最近开场时间、最近散场时间、最近注入时间、证据年龄。
  - [x] 无运行回执时显示“已配置、未验证”，不得显示全绿。
  - [x] 回执过期阈值可配置；过期显示“证据过期”，并给重开一个会话或重装钩子的出口。
  - [x] DSH 等只读宿主显示“只读，运行证据不可写”的明确状态，不伪造成功。
  - [x] 回执不含记忆正文、路径外的用户数据或命令输出全文。
- 负向探针：保留配置、删除运行回执后，控制台必须从“健康”转为“未验证/过期”，旧逻辑必须红。
- 落地（0.0.79）：
  - 新增 `scripts/lib/receipts.mjs` 只读派生：lastver 的 `boots + bootEntries` 与 RT-2 会话记录按 `(entry, session)` 合并；展示层按宿主聚合最近时间，健康态只认最近一场证据完整，旧开场不被今日“仅散场”洗成健康。
  - `sessionStart` 同时证明最近开场与注入；boot 映射被裁剪后仍可由本场会话起点恢复注入证据。只有散场、缺开场或注入时显示“未知”，不借用其他会话起点。
  - `boot` 新增 `--entry`，安装器为每个宿主写入对应入口；CLI 白名单、help、README 与 command-reference 同步。过期比较按毫秒阈值执行，显示年龄仍取整天。
  - 控制台矩阵与详情新增运行回执；`healthy` 同时要求静态配置与运行回执健康。DSH 只读态使用告警色，不计入完整接入健康；`doctor` 展示同一派生状态。
  - 回归：新增组 141（16 条断言），覆盖真实 `kom boot --entry` 写映射、删回执降级、boot 映射裁剪后回退、仅散场未知、跨会话不洗白、1.5 天在 1 天阈值下过期、正文不泄漏与 DSH 只读。两轮代码审查发现的边界均有先红后绿记录；全量自测 3310/0、`npm run check` 99/99。
- 回滚：停用回执展示即回到静态配置视图，不影响钩子安装。

### RT-4 · 接力棒对权威状态做漂移检查 ✅ 0.0.77 落地

- 优先级：P0
- 阻塞于：无（可立即开始）
- 交付：`status` / `doctor` 对可机械核对的声明做一致性检查，点名“接力棒原话”和“权威现值”；只报告不自动改写。
- 证据：
  - 写卡时本项目接力棒仍写 0.0.67、漏检 0 条，实际为 0.0.75、待裁决 1 条；当日换编辑器收尾已把接力棒刷新到真实水位，漂移判据须按“写卡时快照”复核。
  - novel-selector 当前焦点写“已发布”（[open-loops.md:8](file:///D:/workspace/novel-selector/.keep-memory/open-loops.md#L8)），下一步仍写“待提交”（[open-loops.md:11](file:///D:/workspace/novel-selector/.keep-memory/open-loops.md#L11)）。
  - 大明已到 301 章完结态（[open-loops.md:14](file:///D:/workspace/mingchao-yuetan/.keep-memory/open-loops.md#L14)），下一步仍保留 r85（L26）、r100（L25）等旧水位。
- 根因：焦点是自由文本快照，只做机械替换，不与版本、提交、批次卡、漏检账等权威来源对账；tidy 只按年龄收，不识别语义上的已完成。
- 检查面（先做确定性项，不做自然语言大推断）：
  - 焦点/下一步中的版本串与 `package.json` 或项目声明版本不一致；
  - 明确的“N 条待裁决/0 条待裁决”与漏检账本计数不一致；
  - 批次卡态与焦点水位矛盾（扩展现有半状态检查到全部在途卡）；
  - 同一条“下一步”已被勾选或已进入当日日志“完成”，仍留在未勾区——**必须复用 B77 的 `doneState(line)` 单点**（[loops.mjs:43-48](../../scripts/lib/loops.mjs#L43-L48)，只认 `- [x]`），不得另写一套完成态判定，否则正是本排期要防的“判定不同源”。
- 退出码契约：`status` 只告警、恒退出 0；`doctor` 的漂移项计入既有 `issues` 计数（[doctor.mjs:401-406](../../scripts/lib/doctor.mjs#L401-L406) `issues > 0` → `exitCode = 1`），沿用现有 0/1 语义，不新增退出码。误报防护：只认结构化句式（版本号、`N 条`、`- [x]` 勾选），自由散文里的模糊提及不报。
- 验收：
  - [x] 当前项目被点名“0.0.67 vs 0.0.75”和“0 条 vs 1 条”，并给文件行号。
  - [x] 修复或更新接力棒后告警自动消失。
  - [x] `status` 用告警，`doctor` 对确认矛盾退出非零；模糊提及或非权威句式不误报。
  - [x] 不自动改写任何接力棒文本；处置仍由 agent 或用户完成。
- 负向探针：保留旧版本串并改代码版本，断言必须红；把旧串改成同版本后必须绿。
- 回滚：单项检查可按配置关闭；关闭后行为回到当前 `status`。
- 落地（0.0.77）：
  - 新增 `scripts/lib/drift.mjs`：`DRIFT_CHECKS = ['version','misses','checked','logdone','batch']`；`collectDrift(proj)` 返回 `{file, items:[{check,line,claim,actual}], skipped}`；`formatDriftItem` 输出 `接力棒漂移：接力棒原话「…」（open-loops.md:N）≠ 权威现值「…」`，`formatDriftHead` 给汇总头。只读，不改写接力棒。
  - 五项检查：版本串扫「当前焦点 / 下一步 / 备注」三段对 `package.json`（`（接自焦点 …）` 快照剥壳后剔除）；待裁决条数复用 `findMissLedger().autoPending`（不另算口径）；勾选态扫「下一步」内 `doneState(t)` 为真的行；日志已完成做当日「## 完成」段同文包含比对（本体 ≥6 字，宁可漏报不误报）；批次卡态解析焦点里的「执行 <批次> · <卡>」，扫全部自称进行中的批次文件（不只 `.current`），卡已完成/挂起/不存在或批次不在途都点名，在途卡不报。
  - `doneState` 上移到 `scripts/lib/markdown.mjs`（结构契约层），`loops.mjs` 改为 `export { doneState } from './markdown.mjs';`——只读层 drift 不再依赖写侧 loops，分层方向锁不破，判定仍单点。
  - 接入：`recall.mjs` 在提升队列之后、`--cross` 之前插漂移告警（`warn` 头 + 逐项 `info`，不设 `exitCode`）；`doctor.mjs` 在批次接力体检之后 `bad(formatDriftItem(...))` 逐项计入 `issues`（走既有 `:401-406` 退出 1）。
  - 回滚开关：`config.defaults.json` 新增第 42 个参数 `drift.skip`（`string-list` / `scope=project` / `allowEmpty: true`，空列表 = 全开）；`checkValue` 增 `allowEmpty` 支持空默认值，CLI 侧 `config set` 仍要求非空。
  - 回归：新增组 138（25 条断言十段：版本串点名+行号（含焦点段）/ 同版本自清 / 待裁决条数 / 勾选态且正文 ✅ 不作数 / 日志已完成 / 换防快照不误报 / 单项可关 / 批次卡态矛盾 / 在途不误报）；组 78 参数数 41→42；组 117 只读层登记 `drift` 及其依赖。全量 3240 通过 / 0 失败，`check` 95/95。

### RT-5 · 观测账健康面可见且可消费 ✅ 0.0.79 落地

- 优先级：P1
- 阻塞于：无（可立即开始）
- 交付：search/recall 的观测写入失败、锁竞争跳写、坏 JSONL 行按项目计数；`status` / `doctor` 展示，`improve` 至少一条规则消费运行健康面。
- 证据：四本观测账各自 catch 后默认静默，坏行解析直接跳过；当前 `improve` 只输出 glossary 缺词提案，未发现任何运行健康问题。见 [search.mjs:595-622](../../scripts/lib/search.mjs#L595-L622)（`observe` 包住 metrics/presented/engine/misses 四本账，失败只走 `debugObsFail`）、[metrics.mjs:57](../../scripts/lib/metrics.mjs#L57)（坏行 `catch { continue; }`）、[improve.mjs:76-83](../../scripts/lib/improve.mjs#L76-L83)（`ruleGlossary` 是当时唯一命中的规则；[improve.mjs:163-166](../../scripts/lib/improve.mjs#L163-L166) 是规则注册表，不是规则本体）。
- 根因：附赠信号“失败不阻塞”被实现成“失败不可见”；零事件与写失败没有区分；改进工具未消费运行健康证据。
- 验收：
  - [x] metrics / presented / hits / misses / engine 的跳过、写失败、坏行分别计数。
  - [x] 锁竞争导致的跳写计入“跳写”，不再与“本轮没有事件”同形。
  - [x] `status` 显示近窗健康计数；`doctor` 对坏账本或连续失败给修复指引。
  - [x] `improve` 在观测失败超阈值时出提案，证据键包含账本、计数、时间窗。
  - [x] 主命令仍退出 0；健康信息只旁路报告。
  - [x] 健康账自带上限，不无限增长。
- 负向探针：用目录占位 metrics 账本并触发一次零命中 search；search 仍成功，漏检账照写，健康面必须报 metrics 写入失败。
- 落地（0.0.79）：
  - 新增 `scripts/lib/health.mjs`：五本观测账统一经 `observeLedgerWrite` 包装，项目锁跳写与锁创建/接管故障分流；写成功、跳写、写失败分别落独立健康账 `local/reflect/health.jsonl`，健康账使用独立锁键，避免项目锁竞争时连故障也记不上。
  - 健康账只记时间、账本、结果与错误码，不带正文；`budget.healthLedgerKB` 默认 64KB，超限丢最旧事件、保留最新。`health.windowDays` 默认 7 天，`health.failureThreshold` 默认 1。
  - 坏 JSONL 行实时扫描五本原账并逐本计数；坏行没有可靠时间戳，明确作为“当前账本快照”，不冒充近窗事件。目录占位/权限等不可读故障单列，不再被读取失败吞成零问题。
  - `status` / `doctor` / `improve` 共用 `readHealth`；`IMP-OBS-HEALTH` 证据含 `ledger/count/windowDays/kind`，当前坏行另标 `scope=current`。主命令与 `doctor` 健康旁路仍退出 0。
  - 回归：新增组 140（20 条断言），覆盖目录占位、五账坏行、锁竞争、损坏锁文件、不可读、独立健康账上限与三入口消费；组 117 恢复锁内 `readForRewrite → writeText` 守卫。全量自测 3310/0、`npm run check` 99/99。
- 回滚：删除本地健康账即清空跳写/写失败事件，不触碰共享记忆；坏行与不可读随原账本修复消失。

### RT-6 · 项目登记册生命周期核验 ✅ 0.0.80 落地

- 优先级：P2
- 阻塞于：无（可立即开始）
- 交付：登记册区分“活跃 / 存在未初始化 / 路径缺失 / 已归档”，跨项目扫描只把存在且活跃的项目计入分母；清理需显式预览与确认。
- 证据：14 项中 7 项路径不存在；`touchActivity` 只刷新活跃时间，不校验存在性。见 [projects.md:10-22](file:///C:/Users/14520/.keep-one-memory/projects.md#L10-L22)（标记块内 13 行）、[registry.mjs:105](../../scripts/lib/registry.mjs#L105)。
- 根因：登记只追加、退册靠人 memorize；跨项目聚类不报告当前分母的实际构成。
- 块外行（清理会漏，须先定口径）：登记册里 [novel-scribax](file:///C:/Users/14520/.keep-one-memory/projects.md#L24) 位于 `projects:end` 标记块**外面**（第 24 行），恰是 7 个缺失路径之一；`forget` 默认只动块内行，块外需 `--force`。dry-run 同时报块内与块外，默认预览直接给 `--force` 指引。
- 验收：
  - [x] `status --cross` 报“活跃 N / 缺失 N / 未初始化 N”，并列出缺失项。
  - [x] 跨项目扫描分母只含活跃项目；缺失项目不参与相似度与“无候选”结论。
  - [x] 提供 dry-run 预览；确认后才退册，退册只动登记册不动项目数据。
  - [x] 未注册但实际存在的编辑器目录仍按当前 doctor 逻辑提示，不与项目登记混淆。
- 负向探针：删除一个登记项目目录后，扫描结果必须从分母移除并报缺失；旧实现必须仍把它计入。
- 落地（0.0.80）：
  - 新增 `scripts/lib/registry-read.mjs` 作为只读解析与生命周期单点：标记块内外行共用 `isRow`；活跃 = 路径存在且登记记忆层有 `INDEX.md`，否则分存在未初始化/路径缺失；定位列含 `[已归档]` 显式排除且保留原文。不新增状态列、不迁移旧表。
  - `cross.mjs` 只取标记块内活跃行并按规范化路径去重；`status --cross` 报四态计数、缺失/未初始化名单与块外行数。`search.mjs` 改为重导出同一 `registryRows`，检索口径不变。
  - `forget --dry-run` 预览匹配行、块内/块外数量、四态、移除数与确认命令；无标记块时明示实际拒绝且移除数为 0。实际退册仍须显式命令，默认只删块内，`--force` 才含块外；只读模式放行 dry-run。
  - 回归：新增组 142（20 条断言），覆盖四态、块外缺失、活跃分母、归档排除、dry-run 零写入、force 预览/执行、无标记块、只读预演与不删数据；组 117 与旧组 46 对齐 `isRow` 单点及复用守卫。全量自测 3333/0、`npm run check` 100/100、质量闸 3/3·1/1·1/1。真实本机登记册核出活跃 7 / 路径缺失 7，缺失项预演未执行退册。
- 回滚：退册不删记忆，重新 `kom init` 可恢复登记；去掉 `[已归档]` 标记即恢复参与生命周期与跨项目扫描。

## 四、推荐批次

| 批次 | 卡片 | 目标 |
|---|---|---|
| 批一 | RT-2 ✅ 0.0.76、RT-4 ✅ 0.0.77 | 先让“未收尾”和“当前进度”不说谎 |
| 批二 | RT-1 ✅ 0.0.78、RT-5 ✅ 0.0.79、RT-3 ✅ 0.0.79 | 再把注入量、观测故障、宿主运行证据变得可解释 |
| 批三 | RT-6 ✅ 0.0.80 | 清理登记册分母，恢复跨项目判断的可信度 |
| 批四 | 既有批六 R1/ARCH-1/ARCH-2 ✅ 0.0.81 | 补表驱动守卫与往返断言，防止同族复发 |

批一与批二的 RT-1/RT-5 可并行；RT-3 必须在 RT-2 之后。ARCH-1 的新增守卫最后统一收口，不在每张卡里各写一套。

## 五、每卡共同验收门槛

- [x] 定向组先红后绿；负向探针实际跑过并记录红绿变化。负向探针一律落 `scripts/selftests/groups-*.mjs` 既有分组，必须能被全量 `npm test` 跑到，不散在临时脚本。
- [x] 全量 `npm test` 与 `npm run check` 通过；版本、CHANGELOG、质量闸按项目既有纪律同一批更新。
- [x] 真实沙箱证据：每张卡至少一条“旧实现会误判/漏报，新实现能演示”的记录。
- [x] 不自动改写用户接力棒、日志或编辑器配置；只报告并给处置入口。
- [x] 所有 local 观测不入 git、不进 MEMVER、不含正文与凭据。

## 六、明确不做

- 不恢复方案 A、不引入向量、不接 MCP：当前有效漏检样本不足，唯一自动样本“番茄 上传 接口 批量”发生在答案写入前一分钟，更像“查询时尚未知道”，不是检索缺陷。
- 不调低跨项目相似度阈值制造候选。
- 不加 Stop 每轮钩子；未收尾率先修好计量再观察。
- 不做接力棒语义自动改写；只做确定性漂移检测。
- 不重做第四轮已修项：围栏感知、完成态判定、坏配置降级、观测账锁、doctor 交付物清单等已由 0.0.66–0.70 覆盖。

## 七、落地取舍（评审已定，不再单独发问）

以下六处按推荐执行。前三条是原推荐，后三条为 2026-11-24 复审补定：

1. **会话证据落法**：推荐“一场会话一条本地记录 + 列表消费”，不建议把多场塞进同日单文件；理由是并发写、覆盖和容量上限同时被解决。**兼容策略**：新记录按会话命名后，四处按日期写死的消费者（`unclosedNote` / `pendingNote` / `stalePending` / `capture --drop`）改为“先扫新形态、再回退旧日期文件”的双读，旧 pending 文件只读不迁、不批量重写；等旧文件自然过期（`PENDING_STALE_DAYS`）后再移除回退分支。
2. **漂移检查强度**：推荐 `status` 告警、`doctor` 对确认矛盾退出非零；不建议 `doctor` 自动改文件。理由是误报成本高于手工处置成本。退出码沿用既有 `issues > 0 → 1`，不新增码位。
3. **登记册清理入口**：推荐在既有 `forget` 上扩展 `--dry-run` 预览/确认，不新增第二套项目管理命令；理由是减少命令面和训练成本。预览须同时报块内与块外行及四态生命周期；块外行（如 `novel-scribax`）默认仍不碰，但预览必须点名并给出 `--force` 指引。无标记块时预演明确“移除 0 行、实际拒绝”，不伪造可执行计划。
4. **RT-1 从“不截断”反转为“按预算截断”**：现行 `recall.mjs:255-256` 刻意只提示不改道，理由是“上限拦的是无意识全量注入，不是信息本身”。改为按预算截断后，提示不再被忽略，代价是可能截掉下一场真正需要的旧条目。取舍：只压“补充摘要 + 提醒”，焦点、当前日志有效尾部、代码围栏永不截断，被省略部分显式报数并给 `kom search` 取回入口。
5. **RT-3 回执不另起账本**：从 RT-2 的会话级记录派生，按宿主聚合最近开场/散场/注入时间与证据年龄。理由是两本账会漂移，且 RT-2 已经记录了所需全部字段。展示可跨会话取最近值，但健康态必须按 `(宿主, 会话)` 对齐最近一场：只有散场的证据不能借旧开场洗成健康；`sessionStart` 可证明本场注入，过期比较按毫秒阈值执行。
6. **负向探针落现有分组**：一律进 `scripts/selftests/groups-*.mjs` 既有分组，不散在临时脚本；RT-1“旧口径必绿、新口径必红”这类断言必须能被全量 `npm test` 跑到。

## 八、复审记录（2026-11-24）

本轮复审核对基线：0.0.75 / HEAD 7f5b2be；未提交 = 本排期文档 + `.keep-memory/` 三项；漏检账本 1 条（`番茄 上传 接口 批量`，2026-11-22，`src=search-zero`）；登记册 14 行数据（块内 13 + 块外 1 `novel-scribax`），其中 7 项路径不存在。

已修订的证据引用：

| 卡 | 原引用 | 实际位置 |
|---|---|---|
| RT-1 | `tidy.mjs:91` / `recall.mjs:266` | `tidy.mjs:91-106`（`loadSetBytes` 清单 + 逐项 stat）/ `recall.mjs:261-263`（超限提示）/ `recall.mjs:255-256`（现行“不截断”注释） |
| RT-2 | `2026-11-24.json:30` | 同一文件的 `sessionStart` 在 `:46`（`:47` `unflushed`、`:50` `session`）；`:30` 是 `focus` 字段 |
| RT-2 | `2026-11-18.json:18` | `:19-20`（`sessionStart` 与 `unflushed`） |
| RT-2 | `lens 2026-11-23.json:36` | 改引 `.kom-lastver.json` 的 `boots` 映射（11-23 六条）；pending 字段在 `:37` / `:41` |
| RT-2 | `capture.mjs:163` / `:199` | `:169-171`（回退分支）/ `:188-189`（写字段与 `unflushed`） |
| RT-2 | `capture.mjs:214`（`stalePending`） | 定义在 `:115`，调用在 `:214` |
| RT-4 | `novel-selector open-loops.md:8` | 已发布 L8 ✓，待提交在 L11 |
| RT-4 | `mingchao-yuetan open-loops.md:14` | 焦点 L14 ✓，旧水位在 L25-26 |
| RT-5 | `search.mjs:592` / `metrics.mjs:54` / `improve.mjs:163` | `search.mjs:595-622` / `metrics.mjs:57` / `improve.mjs:76-83`（规则本体）、`:163-166`（注册表） |

已补强：RT-2 受影响消费者与兼容策略（§三 + §七.1）、RT-3 回执来源与写入点、RT-4 退出码契约与 `doneState` 复用、RT-5 引用精度、RT-6 块外行口径、RT-1 口径反转显式记录（§七.4）、负向探针落位（§七.6）。

### 落地复审（2026-11-25，0.0.79）

- 双轴代码审查首轮发现：RT-3 只有散场证据仍判健康、`sessionStart` 未证明注入；RT-5 锁创建故障混同跳写、不可读账本被吞成零问题、坏行时间窗口口径不清、锁内读写守卫被弱化。均补负向探针后修复。
- 第二轮发现：旧开场会被今日“仅散场”洗成健康、1.5 天回执在 1 天阈值下未过期、DSH 只读态可能计入全绿。改为按会话对齐最近证据、毫秒阈值与只读告警；定向组复绿。
- 最终门禁：组 140/141 与相关旧组通过；全量 `npm test` 3310/0，`npm run check` 99/99。版本、CHANGELOG 与质量闸同批落 0.0.79；未提交、未推送。

### RT-6 落地复审（2026-11-25，0.0.80）

- 负向探针先红：旧实现把缺失/未初始化/归档项目计入跨项目分母，`forget --dry-run` 被参数白名单拒收，块外保留无提示。
- 双轴审查发现：`isRow` 在 registry 与 registry-read 重复；无标记块时 dry-run 仍伪造移除数；默认预览没直接给块外 `--force` 指引。均补探针后修复，组 117 增加行判定单点守卫。
- 真实本机只读核验：登记册 14 行，活跃 7 / 路径缺失 7；`skills-workbench` dry-run 正确报块内 1 行、将移除 1 行，未执行退册。
- 最终门禁：全量回归首跑发现旧组 46 仍要求 `registry.mjs` 本地定义 `isRow`，与单点化后的真实结构冲突；将旧守卫升级为“全库仅一处定义且 registry 复用”后，定向 60/0、全量 `npm test` 3333/0、`npm run check` 100/100，质量闸 3/3·1/1·1/1。版本、CHANGELOG 与质量闸同批落 0.0.80；未提交、未推送。

## 出处

2026-11-24 本机实际使用分析；证据文件与行号见各卡。相关既有排期：[第四轮 bug/arch](2026-11-21-00-bug-arch-backlog.md)。