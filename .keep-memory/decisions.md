# 决策记录（decisions）

> 有取舍的决定。ADR-lite 四段式：背景 / 选项 / 决定 / 原因。
> 被推翻不删除，标题加 [已废弃 → 见日期]，并在新决策里互相引用。

### 2026-12-27 · 暂存备份清扫阈值 10 分钟、清理失败走 stderr 提示（R2）

- 背景：换入成功后旧副本备份删不掉被 `catch {}` 静默吞掉，`dist/` 一周攒了 8 个残留 `.old` 约 12MB；并行构建的在途暂存又不能误删。
- 选项：A 清理失败即判换入失败 / B 换入照常成功、stderr 提示一行 + 下次构建自动清扫过期残留（阈值 10 分钟、只清命名前缀匹配且足够老者、`lstat` 判定不跟随链接、走安全删除原语）。
- 决定：B（2026-12-27 缺陷修复卡 02，按 spec 实现决策）。
- 原因：备份删不掉只占磁盘，不该把已生效的换入判失败；10 分钟远大于一次构建耗时，无 `.old` 配对的在途暂存目录不会被误删。已知缺口：`.old` 备份按自身 mtime 计龄（改名不刷新时间），阈值保护不了并发对端处于换入窗口的备份；已登记不改，重开条件见 `.scratch/archive/review-remediation-2026-12-28/issues/01-review-followups.md` Comments。
- 影响：`scripts/lib/deliverable.mjs`（`sweepStaleStaging` / `STAGING_SWEEP_MIN_AGE_MS` / `opts.removeTree`）。
- 验证：组 167 定向断言（含无配对残留暂存与 `.old` 配对保护）；全量 `npm test` 6937/0。
- 锚点：scripts/lib/deliverable.mjs
- 出处：2026-12-27 缺陷修复卡 02（`.scratch/archive/defect-remediation-2026-12-27/issues/02-r2-staging-backup-sweep.md`）
  别名：暂存备份清扫、staging 清扫阈值、旧副本清理提示、opts.removeTree

### 2026-12-27 · 门闩接管 30 秒、锁文件失效 120 秒：两把尺分开（R4）

- 背景：锁门闩残留后要等 120 秒才自愈，而门闩临界区只有毫秒级（含最长约 3 秒的进程起点探测），期间所有写命令反复报「另一进程正在写」。
- 选项：A 缩短 `LOCK_STALE_MS` / B 门闩单列 `GATE_STALE_MS`（30 秒），锁文件口径不变。
- 决定：B。
- 原因：锁文件的 120 秒是防活进程被过早抢占的底线；门闩只是短临界区的互斥，30 秒已远大于 3 秒探测。
- 影响：`scripts/lib/lock.mjs`（`GATE_STALE_MS` / `GATE_STALE_S` / `takeStaleGate` / `lockBusyText`）。
- 锚点：scripts/lib/lock.mjs
- 出处：2026-12-27 缺陷修复卡 04（`.scratch/archive/defect-remediation-2026-12-27/issues/04-r4-gate-stale-threshold.md`）
  别名：门闩自愈、GATE_STALE_MS、门闩 30 秒、锁门闩接管阈值

### 2026-12-27 · KOM_DEBUG 显式判定：非空且不为 0 才开启（R3）

- 背景：`KOM_DEBUG = Boolean(process.env.KOM_DEBUG)` 让 `KOM_DEBUG=0` 也打开调试堆栈，与「0 = 关」直觉相反。
- 选项：A 严格 `=== '1'` / B 非空且不为 `0`。
- 决定：B。
- 原因：保留 `KOM_DEBUG=true` 等既有用法不破，同时 `0` / 空串 / 未设置关闭；比只读模式的 `=== '1'` 宽，两者同属显式判定、不互相替代。
- 影响：`scripts/lib/runtime.mjs`；`references/command-reference.md`、`docs/error-visibility.md`。
- 锚点：scripts/lib/runtime.mjs
- 出处：2026-12-27 缺陷修复卡 03（`.scratch/archive/defect-remediation-2026-12-27/issues/03-r3-kom-debug-truthy.md`）
  别名：KOM_DEBUG 显式判定、KOM_DEBUG=0、调试开关关闭

### 2026-12-24 · 代批可见行加「已过目」确认：认可后不再重复提醒

- 背景：2026-12-19 加固的「近 7 天对话确认代批」可见行在每场开场 `recall` 与 `status` 都输出、代理须原样转给用户；用户本人已明确批准（`--confirm "确认写入"`）的 4 条偏好仍连续多场被重复提醒，成为噪音（用户反馈「每次结束都提醒，即使我已经批准了」）。
- 选项：A 每条只提示一次（读取时落已展示状态，破例 recall 纯读）/ B 加 `kom pref --ack <编号>` 过目确认，已确认的不再提示 / C 取消常驻提醒（只在 `--approvals` 可查）。
- 决定：B（用户 2026-12-24 三选一拍板「确认过的不再提醒」）。`pref --ack <编号>` 追加过目回执到全局层 `pref-acks.jsonl`（只增不删，随全局层同步）；`recentChatApprovals` 过滤已过目条目；未确认的仍在 7 天内提示；`--revoke` 语义不变；`--approvals` 标「已过目」；指针块 / capture-rules 要求转发可见行后按用户认可由代理执行 ack。
- 原因：保留「代理误把含糊回应当成同意」的兜底，同时让本人已认可过的条目不再每场重复；不选 A 以免破坏 recall 纯读渲染，不选 C 以免取消 2026-12-19 拍板的可见行；ack 不要求交互终端（区别于 revoke），因为它只是消音且可由用户当场认可。
- 影响：`scripts/lib/prefs.mjs`（`PREF_ACKS_FILE` / `ackPref` / `recentChatApprovals` / `listApprovals` / `cmdPref`）、`scripts/lib/args.mjs`（`CMD_SWITCHES` 改按命令并集合并、`mergeCmdSwitches`，`pref` 补 `ack`）、`scripts/lib/usage.mjs`、`scripts/lib/wire.mjs`、`references/command-reference.md`、`references/capture-rules.md`、`README*`、`CHANGELOG.md`；自测组 239 / 242 / 271 补用例。
- 验证：`npm run check` 207/207；定向组 28/232/239/242/271 共 406/0；全量 `npm test` 5901/0（6 worker · 180.6s）。
- 锚点：scripts/lib/prefs.mjs, scripts/lib/recall.mjs, scripts/lib/wire.mjs, scripts/lib/args.mjs
- 出处：2026-12-24 用户反馈「每次结束都提醒，即使我已经批准了」；三选一拍板。
  别名：代批过目确认、pref --ack、pref-acks、已过目不再提示、代批提醒消音

### 2026-12-22 · 缺陷排期拍板：阶段一二开工，A1 选 tidy 移出 action，A2/A5/O-05 不立项

- 背景：2026-12-22 缺陷与架构审查落 `docs/plan/2026-12-22-defect-remediation-roadmap.md`（B1–B11 / A1–A5 / O-01–O-06），六项拍板项待定：阶段一二是否开工、A1 选「补快照集」还是「tidy 移出 action」、A2 双会话水位是否立项、A5 是否拆热点文件、O-01 收尾机制是否收口、O-05 是否全量迁移 cli-spec。
- 选项：A1 A 补快照集 / B tidy 移出 action；A2 立项 / 不立项；A5 拆 / 不拆；O-01 只收口文档回显 / 删机制；O-05 全量迁移 / 增量规则。
- 决定（用户 2026-12-22「按建议来」）：阶段一 B1–B6 与阶段二 B8–B11 批准开工（B7 挂账不动代码）；A1=B「tidy 移出 action」（成功路径先 `tidyOnWrite` 再 `noteVer`）；A2 不立项；A5 本轮不拆；O-01 只收口文档/回显（并入 A4 文档批）；O-05 不全量迁移，定增量规则「新命令/新开关先写 cli-spec，旧表不动」；O-03 不收缩、O-06 不裁测试。
- 原因：B1–B6 是局部正确性修复、无 API/格式变更；A1 选 B 因与非批次写入「主写入落盘、tidy 失败不回滚」语义一致，快照集要覆盖动态归档文件且随 tidy 加轴易漏；A2 lastver 单槽是跨机 host 闸 + 分片放行设计，改格式与对账语义风险大于收益（同机并发写仍被写锁 + CAS 串行化）；A5 热点是功能聚合，拆文件无行为收益还扩大 import 面与 G117 白名单；O-01 四套触发是产品设计，删任一套改行为与自测；O-05 纯内部重构零收益却要同步五处。
- 影响：排期文档状态改为「拍板完成（2026-12-22），阶段一、二已批准待实施」；A1 实施要点写进阶段三（`deferTidy` 开关、先 tidy 再 noteVer、退路补快照集）；本轮无代码改动。
- 复审修订（2026-12-22 同日，两个只读子代理）：**A1 前提不成立、撤销**——四处 action 都经 `focusWatermark` 调 `setFocus({quiet:true})`（`batch.mjs:208`），`setFocus` 只在 `!opts.quiet` 时 `runWriteTidy`（`loops.mjs:269-273`），`appendLog` 不调 tidy；快照集 7 项已够，阶段三改为 A4 → A3（batch 成功路径若也要自动瘦身属新增行为，另立项）。**B2 降为 P2 防御项**并入阶段二（`cmdLog` 已有 `setFocusReady` 预检）。B3 扩为 reflect 互斥矩阵漏收（`--eval` / `--stale-ok` / `--global`）；B4 表达式改 `lg.failed > 0`（数字非数组，且位置在 `cmdTidy`）；A4 废弃正则实为三处、单点改 `markdown.mjs`（`looseFingerprint` 需 `/g` 工厂）；O-05 增量规则细化（`CMD_SWITCHES` 浅覆盖，旧命令加开关须整命令迁入）；其余行号/计数/锚点更正见排期文档「十一、复审补记」。
- 锚点：docs/plan/2026-12-22-defect-remediation-roadmap.md, scripts/lib/prefs.mjs, scripts/lib/loops.mjs, scripts/lib/batch.mjs, scripts/lib/tidy.mjs
- 出处：2026-12-22 对话「拍板项 给建议」→「按建议来，写回文档并更新状态，再排子代理复审一遍」。
  别名：2026-12-22 缺陷排期拍板、A1 tidy 移出 action、A2 不立项、A5 不拆、O-01 收口文档、O-05 增量规则、cli-spec 增量

### 2026-12-20 · 工具流记忆：拆成 工具链/技能偏好/工具流 三概念，v1 走最小零代码落地

- 背景：用户新需求"如何记忆用户常用的工具流（开发中喜欢的 skill 与常用工具）"。现状全局层已有 `toolchain.md`（工具 / 命令 / 环境），但没有"偏好用哪个 skill"和"任务步骤序列"的位置；现有条目是"一行结论"格式，装不下有序步骤；而 `kom pref --sec` 已能任意落节。
- 选项：Q1 建模 A 三者混一处 / B 拆三概念（工具链留 toolchain、技能偏好与工具流新增）；Q2 交付 A 最小零代码（复用 `kom pref --tool --sec`，只改 capture-rules + recall 提示）/ B 新建 `workflows.md` + `kom workflow` 命令全链路；Q3 采集 A 纯显式 / B 半自动建议 + 确认才写 / C 全自动；Q4 条目 A 一行式 `→` 串 + `触发：` 标签 / B 结构化块；Q5 召回 / 作用域 / 阈值 A 任务关键词命中 + 全局 / 项目分层 + ≥3 次 + 一句话提示 / B 写指令通道每场注入 / C 仅 search 命中。
- 决定（用户 2026-12-20 两轮均"按推荐"）：Q1=B 拆三概念，本次核心是"技能偏好 + 工具流"，工具 / 命令仍归 toolchain；Q2=A 最小零代码；Q3=B 半自动建议、确认才写；Q4=A 紧凑一行式；Q5=A 关键词匹配 + 全局 / 项目分层 + ≥3 次阈值 + 一句话提示。
- 原因：三者"形状"不同（工具=用什么、技能偏好=选哪个、工具流=按什么顺序），混一张表会破坏现有"一行结论"的解析与查重；`--sec` 已能落任意节，A 近乎零代码即可验证"记了有没有用"，符合仓库"能机械守住再脚本化"的既有纪律；半自动 + 确认既满足"常用"须靠观察得出，又不违反"不臆造、偏好必须确认"铁律；关键词按需召回避开指令通道每场注入的上下文膨胀。
- 影响：2026-12-20 已实施（v1 最小零代码，未改 scripts）：`references/capture-rules.md`（信号表加"技能偏好 / 工具流"两行 + 归属速查补一条）、`references/recall-protocol.md`（步骤 3 轻扫「工作流」节触发标签判定 + 步骤 5 简报一句话提示）、`references/memory-architecture.md`（toolchain 职责补"技能偏好 + 工具流序列"）、`CHANGELOG.md` `[未发布]→变更` 一条；写入统一走 `kom pref "<结论>" --tool --sec "技能偏好"`（工具流用 `--sec "工作流"`）。注：`kom pref` 会把条目压平为一行，别名需落盘后手工补 2 空格续行。若日后痛点出现再升级到 B（新文件 + 命令）。
- 验证：已按 spec 实施三份参考 + CHANGELOG；`npm run check` 196/196、`kom search 工具流` 命中；未改 scripts/、未升版本、未提交。
- 锚点：.keep-memory/glossary.md, .keep-memory/decisions.md, references/capture-rules.md, references/recall-protocol.md, references/memory-architecture.md
- 出处：2026-12-20 对话「新需求 如何记忆用户常用的工具流？」→ `/grill-with-docs`（pick-matt-pocock 路由）第一、二轮 Q1–Q6 用户均"按推荐"。
  别名：工具流记忆、技能偏好、workflow 记忆、常用 skill 记忆、常用工具记忆、三概念拆分、最小零代码、工具流最小落地

### 2026-12-20 · 会话交接与过程上下文三卡：handoff 只给指针、最近一篇多给结论、决策可见性 A+B 同做

- 背景：跨会话交接设计（`docs/plan/2026-11-18-session-handoff-design.md`）阶段 1 待落地；`recall` 近 7 天摘要每天只取 1 条「结论 / 踩坑」、单条截 70 字，导致上一场的过程信号大量丢失；`decisions.md` 不在必读集，下一场「知道该搜，但不知道搜什么」，INDEX「按问题找决策」只有 5 条手写入口。三张卡见 `.scratch/session-handoff/`。
- 选项：卡 01 handoff 阶段 1 做/不做；卡 02 最近 1 篇结论注入 A 全量 / B 放宽带上限 / C 维持每天 1 条；卡 03 决策可见性 A 开场注入最近 N 条 / B INDEX 自动派生 / C A+B 都做。
- 决定：卡 01 做最小阶段 1（`kom handoff new|check` + 开场一行 `HANDOFF` 指针，不内联正文、不调模型、不自动询问）；卡 02 选 B（最近 1 篇前 `recall.latestLessonItems` 条、字节上限 `recall.latestLessonKB`，更早每天 1 条，未注入给计数与读取路径）；卡 03 用户拍板 C（A+B 都做：开场最近 `recall.recentDecisionItems` 条 `DECISION` 行 + `kom tidy` 从 decisions 标题 / 别名派生 INDEX「按问题找决策」）。
- 原因：交接只带尚未沉淀的过程性上下文，durable 一律给指针，避免与接力棒双份维护；最近一篇的结论是当前过程信号，全部注入但要有条数 / 字节上限，超限给差量而不是静默丢；决策标题 + 日期足够让下一场知道搜什么，INDEX 派生替代手写入口、新增决策自动出现。
- 影响：新增 `scripts/lib/handoff.mjs`（写侧）、`handoff-read.mjs`（只读面与 check）、`decisions-read.mjs`（只读解析，drift 复用）、`decisions-index.mjs`（tidy 写侧）；`recall` / `boot` 注入 `HANDOFF` / `DECISION` 行，`injection` 归摘要分区并在摘要全省略时收走悬空计数行；新增 6 个配置项 `handoff.ttlHours` / `handoff.maxKB` / `recall.latestLessonItems` / `recall.latestLessonKB` / `recall.recentDecisionItems` / `recall.recentDecisionKB`（总参数 58）；`kom handoff check` 只加载只读面，`KOM_READ_ONLY=1` 放行；文档阈值改引配置键。复审修复：决策解析按节收尾、字节上限含分母 / 计数行、过期也校验指针、`handoff new` 失败回滚、`HANDOFF` 默认相对路径（`--verbose` 才给绝对路径与剩余有效期）、指针死链 / 已读未清归 `check`。
- 验证：新增组 259（40 条）/ 260（22 条）/ 261（30 条）；全量 `npm test` 5693 通过 / 0 失败、`npm run check` 196/196、`kom build --check` 通过；复审后定向组复跑。
- 锚点：scripts/lib/handoff.mjs, scripts/lib/handoff-read.mjs, scripts/lib/decisions-read.mjs, scripts/lib/decisions-index.mjs, scripts/lib/recall.mjs, scripts/lib/injection.mjs, scripts/lib/tidy.mjs, config.defaults.json, .scratch/session-handoff/spec.md
- 出处：2026-12-20 会话交接三卡实现与代码复审（`@skill:pick-matt-pocock` → `/code-review`）。
  别名：会话交接、handoff 阶段 1、recall 结论放宽、最近决策注入、按问题找决策、决策索引派生、过程上下文

### 2026-12-19 · 语义召回离线对照结论：三条重开条件未同时满足，维持向量冻结与检索零变化

- 背景：`kom-optimization` 卡 01 已交付开发仓实验台 `scripts/semantic-bench.mjs`（base / 确定性 ngram / 可插拔 `--embed-cmd`，复用 `bench` 语料格式、隔离沙箱与 R@5 / MRR@5 / negFp 口径）。按卡 02 要求，用实验台对 paraphrase-28 与真实漏检账本跑对照，并逐条核对 2026-11-18 设计档 §二的三条向量重开条件（语义型漏检 ≥ 20 例、paraphrase R@5 < 70%、glossary 扩展补救率 < 30%）。
- 选项：A 维持向量冻结、运行时检索零变化 / B 因 paraphrase-28 单点读数解冻并立项 / C 先接入确定性 ngram 到运行时。
- 决定：A。三条重开条件未同时满足，向量维持冻结，`kom search` 排序/算法零变化；B、C 均否（ngram 仅留作实验台对照）。
- 原因：paraphrase-28 主读数 base R@5 0/20 = 0%（仅满足 R@5 < 70% 一条，控制跑 base R@5 1.000 / MRR@5 0.975 证明接线无误）；真实漏检账本 7 个已登记项目当前均无 `misses.jsonl`（0 条，历史归档仅 1 条待裁决，未达 ≥ 20 例），故语义型漏检 ≥ 20 不满足；glossary 扩展补救率因无真实漏检样本无数据、无法判定满足 <30%。确定性 ngram 在 paraphrase-28 上 5/20（25%）且 negFp 12.5%，纯换说法题仍全零命中，不能替代语义层；embed 信号因未提供外部嵌入命令（不内置模型/密钥、默认零外部进程/零网络）未运行，不以假向量充当语义证据。种子集与无样本下解冻等于用一个不可解释、索引易失鲜的组件替换可解释的词面引擎。
- 影响：实验报告落 `docs/quality/semantic-recall-baseline-2026-12-19.md`；`docs/quality/README.md` 补指向与摘要；不修改既有重开条件文本、不写运行时代码、不写真实记忆层、不升版本。若未来三条同时满足并解冻，派生缓存边界维持 2026-12-19 拍板：只落 `.keep-memory/local/`、不入库、默认关闭、Markdown 仍是唯一事实源；本轮不写实现。
- 验证：`semantic-bench` 主读数 base 0/20、ngram 5/20/negFp 12.5%、embed 未运行；控制跑 base 1.000/0.975；7 个项目 `misses.jsonl` 检查 0 条；`npm run check` 177/177、定向组 252/253 共 49/0、全量 `npm test` 5285/0（236.4 s）、`kom build --check` 通过（120 交付物 · v0.1.2 · aa08f9221870）。
- 锚点：docs/quality/semantic-recall-baseline-2026-12-19.md, docs/quality/README.md, scripts/semantic-bench.mjs, docs/plan/2026-11-18-recall-quality-design.md
- 出处：2026-12-19 `kom-optimization` 卡 01/02 实现后对照（`semantic-bench --from paraphrase-28`、7 项目漏检账本检查）；不改 default search。
  别名：语义召回对照、paraphrase-28 对照、三条重开条件、向量冻结维持、ngram 实验、embed 未运行、检索零变化

### 2026-12-19 · 缺口优化范围拍板：自用优先，A 召回实验 / B 自动整理 / F 上手与度量，其余冻结或观察

- 背景：将 kom 与市面记忆项目（Mem0 / Zep-Graphiti / Letta / basic-memory / 编辑器原生记忆）对比后，识别出 6 个能力缺口（语义召回弱、无自动整理闭环、宿主触发脆弱、多机/团队同步弱、规模与上下文膨胀、随仓库记忆注入防护）与 3 个生态痛点（分发/集成面窄、概念多上手重、质量度量自闭环）。经两轮决策树访谈（Q1–Q9）逐项拍板优化方向与边界，spec 与 9 张工单落 `.scratch/kom-optimization/`。
- 选项：Q1 服务对象 A 自用优先 / B 外部用户发布就绪 / C 双线；Q2 范围 A 语义召回 / B 自动整理 / C 宿主接入 / D 多机团队 / E 规模与安全 / F 上手与度量；Q3 向量/MCP/sqlite/npm A 全部维持冻结 / B 只开向量派生缓存实验口子；Q5 语义实验 A 纯词面增强 / B 可插拔嵌入派生索引 / C 仅离线评测；Q6 自动整理 A 已有生命周期节点做机械动作 / B 常驻定时自动 tidy / C 只改文案；Q7 上手 A 默认路径重排渐进披露 / B 交互式 tutorial 命令 / C 精简命令面；Q8 度量 A 文档化最小复现 / B 公开 benchmark / C 不做；Q9 宿主 A 仅补可见性 / B 替代兜底 / C 降安装摩擦。
- 决定（用户 2026-12-19 全部按推荐）：Q1 自用优先，外部发布只留零阻碍小项；Q2 做 A+B+F 最小闭环，C 只补可见性与文档，D/E 只记观察不立项；Q3 维持 MCP/sqlite 冻结，向量仅开「派生缓存实验」口子（先离线评测，三条既有重开条件同时满足才考虑接入，派生缓存只落 `.keep-memory/local/`、不入库、默认关闭、Markdown 仍是唯一事实源），npm 发布归发布流程不混入；Q5 先 C 后 B、A 同台对照，运行时默认不变；Q6 在已有生命周期节点做机械动作（开场只读治理提示 + 收尾 `log/focus` 写入时只搬不删地执行全部机械瘦身轴；reflect 只提示不自动 apply；不复活 Stop 钩子、不挂 SessionEnd 瘦身）；Q7 SKILL/README 按三时刻默认路径重排 + 渐进披露 + 文档化首次走查（不新增命令）；Q8 低投入文档化 bench 语料格式与最小复现方法，写清 paraphrase-28 局限，不建公开 benchmark；Q9 不立项，仅补 status/doctor 可见性并核对现有兜底提示与宿主文档。
- 原因：大部分缺口已有冻结/暂缓依据与重开条件（向量/MCP/sqlite、云同步多租户、Stop 钩子、npm 暂缓），当前无外部用户样本，铺生态与多机团队投入产出比低；唯一有硬数据的能力缺口是释义类召回（paraphrase-28 R@5 0/20），但该基线不单独构成解冻依据，故只开评测口子；整理与上手是当前实际使用里最直接的「记得做」和「看不懂」成本，且改动不触碰事实源与只读边界。
- 影响：**取代** kom-usage-review spec「写入时机械转存只做过期快照与完成态勾行，其余瘦身轴只在显式 tidy 触发」的限制（收尾写入改为全量机械只搬不删轴）；**收口** UG-04 剩余范围（开场统一体积/治理提示、单条 >2KB 警告、收尾触发机械瘦身、日志归档合并启用路径）；既有向量/MCP/sqlite 重开条件、Stop 钩子否决、S1 偏好审批、npm 暂缓等决策维持不回改。
- 验证：本轮只落 spec 与 9 张工单（01 实验台 / 02 基线对照与判据 / 03 开场治理提示 / 04 长条目警告 / 05 收尾写入触发全量机械瘦身 / 06 无 SessionEnd 宿主可见性 / 07 首次走查 / 08 入口重排 / 09 度量外部可复现说明），未改代码、未升版本、未提交。
- 锚点：.scratch/kom-optimization/spec.md, .scratch/kom-optimization/issues/, scripts/lib/recall.mjs, scripts/lib/loops.mjs, scripts/lib/tidy.mjs, scripts/lib/hooks.mjs, docs/quality/README.md
- 出处：2026-12-19 对话（「本项目对比市面上常见的记忆项目，有哪些薄弱点和痛点？」→「考虑下如何优化」→ `/grill-with-docs` Q1–Q9 拍板 → 「直接落 spec 和 tickets」）。
  别名：缺口优化、kom-optimization、派生缓存实验、自动整理触发、收尾写入触发机械瘦身、上手瘦身、度量外部可复现、Q1-Q9 拍板

### 2026-12-19 · 偏好审批加对话内确认通道并加固：代批可撤销、可见、有门槛

- 背景：全局偏好的批准原先只认交互终端口令，依据是 2026-11-25 S1「全局偏好批准不由 agent 自证」。终端口令在对话式工作流里走不通（本机 7 天零入队），用户在四项拍板里选了增加对话内确认通道（UG-09：`kom pref --approve <编号> --confirm "<用户确认原话>"`）。那条决策没有回引 S1，S1 也没标废弃。通道本身只有「确认原话 ≥2 字」一道闸：正文无长度上限、不区分内容，而全局偏好进每场开场的必读集；被代批的条目没有命令级的撤回途径，用户也没有机会发现「不是本人同意的」那一条。
- 选项：A 关掉通道，回到终端口令 / B 通道保留，只补记账 / C 通道保留并加固：撤销、可见行、代批门槛、确认口径。
- 决定：C（用户 2026-12-19 拍板「5、四件全做」）。取代 S1 中「全局偏好批准不由 agent 自证」一项；S1-A 注入面（结构化数据边界、卡号双闸）与 S1-B 凭据治理的不变量不变。
- 原因：代批的真实风险不在「代理能按同意」，而在按了之后没人知道、撤不回。把代批变成留痕、开场可见、本人可撤销的操作，比一道走不通的闸更接近 S1 想要的「用户授权」。门槛只卡最坏的那类正文（注入载荷几乎必然带 URL 或命令），不卡日常的命名与格式约定。
- 接受的风险：被注入或误判的代理仍可代批——它可以把一句含糊的回应当成确认，也可以不把可见行转给用户。缓解：① 批准回执带确认原话与条目正文，`kom pref --approvals` 可查；② 近 7 天的对话确认代批在 `recall` / `status` 各输出一行，指针块要求原样转给用户；③ 本人可在终端 `kom pref --revoke <编号>` 撤销（撤销不开对话通道）；④ `--confirm` 通道的正文门槛：不超过 200 字、不含 URL / 管道执行 / 命令片段，超限的只能终端口令；⑤ 指针块与采集规则写明什么算确认（用户明确同意才算，没问过或只回「嗯」不算）。门槛不防「谎报同意」，可见行对已被注入的代理无效。「代批待生效」暂存态按用户决定不做。
- 影响：`scripts/lib/prefs.mjs`（`revokePref` / `assertConfirmAllowed` / `recentChatApprovals`，回执新增 `claim`）、`scripts/lib/args.mjs`、`scripts/lib/recall.mjs`、`scripts/lib/wire.mjs`、`scripts/lib/usage.mjs`；撤销回执写全局层 `pref-revocations.jsonl`，只增不删。旧版本批准的条目没有回执，`--revoke` 报「没有编号 … 的批准回执」且不动盘。
- 验证：`npm run check` 170/170；新增组 242 37/0；全量 `npm test` 4900/0。
- 锚点：scripts/lib/prefs.mjs, scripts/lib/recall.mjs, scripts/lib/wire.mjs, references/capture-rules.md
- 出处：2026-12-19 修复后复查与拍板；`.scratch/kom-usage-review/issues/20-pref-adr-supersede.md`、`21-pref-revoke.md`、`22-pref-chat-approval-visibility.md`、`23-pref-confirm-threshold.md`。
  别名：偏好代批、对话确认通道、pref --confirm、pref --revoke、代批可见行、代批门槛、S1 部分废弃

### 2026-12-19 · 版本流程改为 Keep a Changelog 未发布段：不再逐提交升 patch

- 背景：原规则要求每次技能改动自动 patch +1 并在 CHANGELOG 顶部追加版本段；版本号变成「每批一个」的流水号（0.0.1 → 0.1.1 约 130 个版本），发版语义被稀释，未发布与已发布内容混写在版本段里、无法回改。
- 选项：A 保持每批自动升 patch / B Keep a Changelog：改动先进 `[未发布]` 段，发版经用户许可才升版本并并入版本段，已发布版本只读。
- 决定：B（用户 2026-12-19 指令）。日常改动不升版本，同批把每条改动写进 `CHANGELOG.md` 的 `## [未发布]` 段，按 `### 新增` / `### 变更` / `### 修复` 三类且顺序固定 新增 → 变更 → 修复；发版时才并入版本段并同步三处版本（SKILL.md / SKILL.en.md / package.json）与质量闸；已发布版本只读；后续无用户许可不许升版本。本次 ticket 01 的 `0.1.2` 收回为 `[未发布]`，版本号维持 `0.1.1`。
- 原因：版本号只在发版时变化，才是发布标记；未发布内容可迭代、可合并；已发布段只读保证审计线；分类固定避免格式漂移。
- 影响：版本规则从 `SKILL.md` / `SKILL.en.md` 删除、迁到仓库根 `AGENTS.md`（仓库维护约定不随技能发布）；`CHANGELOG.md` 顶部改为 `[未发布]` 段；自测组 102 增加未发布段与分类顺序守卫并改校 `AGENTS.md`，组 104 不再要求英文入口保留该分区；`docs/quality` 记账改为发版时记（本次移除 0.1.2 行）；`docs/release/README.md` 发版步骤同步。
- 验证：`npm run check`；定向组 81/92/102/104；全量 `npm test`；`kom build --check`。
- 锚点：AGENTS.md, SKILL.md, SKILL.en.md, CHANGELOG.md, scripts/selftests/groups-m.mjs, scripts/selftests/groups-n.mjs, docs/quality/README.md
- 出处：2026-12-19 用户指令「修改版本升级规则……本次 0.1.2 改成未发布」。
  别名：未发布段、Keep a Changelog、发版才升版本、已发布只读、版本流程

### 2026-12-19 · 真实使用复审四项拍板：只出报告、快照写入时转存、写前对账按改写范围、偏好加对话内确认

- 背景：2026-12-19 对 kom 做第二轮使用侧审计（本机 7 个项目）。接力棒「下一步」被换防快照淹没（约 160 条，本仓 36/38，开场摘要前 12 条全是快照）；按收尾清单直接编辑记忆后 `log --focus` 被写前对账拒写；全局偏好层 7 天零入队；稳定副本被回退到 0.1.0。UG-02 自 12-11 定案可开工后仍未实施。排期与证据见 `.scratch/kom-usage-review/spec.md`。
- 选项：本轮范围 A 落地已拍板卡并修新发现 / B 只止血 / C 仅出报告；过期快照 A 写入时自动转存 / B 只出预演由人执行；写前对账 A 收窄到本次改写的文件 / B 保持整层、只改文档顺序 / C 不动；偏好审批 A 闸不动只让队列可见 / B 增加对话内确认通道 / C 暂不处理。
- 决定：范围 C；快照 A；写前对账 A；偏好审批 B（用户 2026-12-19 逐项选择）。
- 原因：先要一份可拆卡的完整台账再开工；「记得跑 tidy」已被 7 个项目的存量证伪；收尾清单本身就要求直接编辑，整层对账把自己的编辑误判成并行写入；终端口令闸在对话式工作流里永远走不通，以留痕换可审计。
- 影响：取代 UG-02 方案要点「不改成写入时判定」与 RC-01 关联诊断 E-T5「人工闸门本身合理，不做改动」；UG-02 等卡的开工放行仍待用户。
- 验证：本轮只落 spec 与本决策，未改代码。实测开场载荷 6914B、状态输出 31 行、稳定副本版本 0.1.0。
- 锚点：.scratch/kom-usage-review/spec.md, scripts/lib/loops.mjs, scripts/lib/memory.mjs, scripts/lib/prefs.mjs
- 出处：2026-12-19 对话（「分析当前 SKILL 项目在实际使用场景中暴露的真实缺陷，并给出优化方案」→ 四项取舍 → 「落spec.md」）。
  别名：使用复审、kom-usage-review、快照写入时转存、写前对账收窄、按改写范围对账、偏好对话内确认、仅出报告

### 2026-12-13 · 外围命令与治理面全部保留；交付物只排除 bench / bloat

- 背景：过度设计扫描把 `console` / `ui` / `team` / `sync`（1,485 行）与治理闭环（调参账本、漏检账本）列为「零使用、建议降级或排除」。复核发现两条反向证据：①`team` 被 `doctor.mjs:15` 硬依赖（`doctor --team` 是 references 契约），`ui` 被 `console.mjs:26` 依赖；②两个账本端到端可用——`kom search` 真零命中写 `local/reflect/misses.jsonl`（同日同查询去重），`kom config set … --basis` 同时写 `config.json` 与 `tuning.jsonl` 并更新 MEMVER，「文件不存在」只是没触发过。
- 选项：外围命令 A 全部排除出交付物 / B 全部保留 / C 只排除 console+ui；治理面 D 降级为实验性或移除 / E 原样保留。
- 决定：B + E（用户 2026-12-13 拍板「kom console 需要用」，随后确认「O-03 也撤」）。`console` / `ui` / `team` / `sync` / `improve` 全部随包保留；调参账本与漏检账本原样保留，不降级、不移除。交付物排除面收窄为 `scripts/lib/bench.mjs` + `scripts/lib/bloat.mjs`（424 行）。
- 原因：console 是用户实际在用的部署控制台（README 两处描述的「拷贝技能目录」「预演和备份应用」入口），排除会砍掉在用能力；`ui` 随 console 走，`team` 排除会砸 `doctor --team`。治理面不是死代码：`misses` 是 `reflect --replay` / `improve` 的证据源，`config set` 是项目参数覆盖的唯一安全写路径（`config.json` 参与 MEMVER、走写锁、带崩溃恢复事务），删掉只会逼人手工改 `config.json` 绕过锁与指纹。
- 验证：本轮只落文档与决策，未改代码。实测：`recordMiss` 首次落盘 `true`、同日重复 `false`；沙箱 `kom config set tidy.days 45 --basis` 退出码 0 并写出两文件（探针误写真实 `.keep-memory`，已删除 `config.json` / `tuning.jsonl` / `misses.jsonl` 并摘除 `presented` / `metrics` / `health` 各一行，`kom memver` 回到 `ce53cef4`）。
- 锚点：docs/plan/2026-12-13-overdesign-remediation-roadmap.md, scripts/lib/deliverable.mjs, scripts/lib/doctor.mjs, scripts/lib/console.mjs, scripts/lib/recall.mjs, scripts/lib/cross.mjs
- 出处：2026-12-13 对话（「分析当前项目是否存在过度设计和技术债」→「落一份排期优化方案文档」→「拍板的 给建议」→「kom console 需要用」→「O-03 也撤」）。
  别名：外围命令保留、console 保留、治理面不降级、bench/bloat 排除、scale/pairwise 不可排除、O-03 撤销、O-04 撤销

### 2026-12-03 · 发布走独立发布仓：交付物白名单收窄 + 导出脚本，开发设施不进安装包

- 背景：对外发布需要一份只含运行时 SKILL 内容的目录。既有 `dist/skill` 虽已是“交付物子集”，但白名单 `DELIVERABLE_FILE_RE` 用 `scripts\/.+\.mjs` 一把收全部脚本，自测（`scripts/selftests/**` 42 文件 981KB）、`bench-gate`、`bench-convert`、`check`、`quality-record`、`wrapup-stats` 都被装进安装包与每个宿主的技能目录——使用者永远跑不到，却要跟着拷贝、比对、占磁盘（157 交付物 / 2.09MB，其中 45 个 dev 文件占 0.97MB）。
- 选项：A 保持现状只在文档说明 / B 收窄白名单并另写导出脚本产出独立发布仓 / C 用分支或 tag 裁剪同一仓库 / D 手工维护一份发布目录。
- 决定：B（用户拍板“新建一个目录，专门来作为发布用的，只放纯SKILL内容”）。①`scripts/lib/deliverable.mjs` 新增 `DEV_ONLY_PREFIXES` 与 `isDevOnlyDeliverable()`，`isDeliverable()` 改为“白名单正则命中 且 不是开发设施”，交付物 157→112（2.09MB→1.12MB）；②新增自测组 195（`scripts/selftests/groups-ah.mjs`，54 条断言）钉死边界；③新增 `scripts/export-release.mjs` 导出发布目录；④新增 `docs/release/ci.yml` 与 `docs/release/README.md`。
- 原因：以白名单为唯一来源而不是“拷贝后删掉”——dev 文件根本不在清单里，结构上不可能漏删，`dist/skill`、`kom install`、`doctor` 比对、发布导出四处口径自动一致；用前缀判定而非逐个列名，将来新增的 `selftest-*.mjs` 自动排除，不靠人记得改清单。选独立发布仓而非分支/tag 裁剪：发布仓不带历史，也就不带旧提交里的假令牌字面量（`ab06e46` 等 4 个提交），绕开 GitHub 推送保护与永久安全告警；分支方案会把开发史一并推上去。
- 验证：版本 0.0.111；check 129/129；并行全量 4049/0（新增组 195 的 54 条）；`build --check` 通过（112 交付物 · 9c4fa5e5b46f）；导出实盘 120 文件（112 交付物 + 7 发布文件 + `.gitignore`），导出目录内相对链接 0 死链、无 `scripts/selftests`、`docs/`、`.scratch/`、`.keep-memory/`、`.mailmap`，`package.json` 的 `scripts` 只剩 `doctor`，导出后自检 build / build --check / doctor 三项全过；隔离环境 doctor 0 问题 exit 0。
- 锚点：scripts/export-release.mjs, scripts/lib/deliverable.mjs
- 出处：2026-12-03 对话（用户问“能不能新建一个目录，专门来作为发布用的，只放纯SKILL内容。不放开发相关的内容？”）。
  别名：发布仓、export-release、交付物白名单、DEV_ONLY_PREFIXES、组 195、纯 SKILL、开发设施不进安装包

### 2026-12-03 · 发 GitHub 前选 MIT 并补齐仓库元数据，npm 发布仍暂缓

- 背景：仓库准备迁移/公开到 GitHub，但 2026-11-18 拍板的 B（暂不发布、无 LICENSE）使源码无授权声明；历史三种提交签名混用；README 写 `@v1` 而仓库只有 `v0.0.99`/`v0.0.100` 两个 tag；CI 的 `npm run doctor` 在干净 runner 上因两条仓库自身问题红。
- 选项：许可证 A MIT / B Apache-2.0 / C GPL-AGPL / D CC0-Unlicense；发布 E 同时上 npm / F 只公开源码不上 npm。
- 决定：A + F（用户拍板，署名 `XueQiang <brokensnow@163.com>`）。新增 `LICENSE`（MIT）、`package.json` 补 `license`／`author`（保留 `private: true`）、新增 `.mailmap` 归一三种历史签名、README 中英加 License 段与互链并补 `git clone` 路径、`.gitignore` 补本地产物。
- 原因：MIT 无专利条款负担——纯工程工具无专利主张，而分发形态是“被宿主技能目录加载 + 被 composite action 引用 + 被多家 IDE 接入”，Apache-2.0 的 NOTICE 保留与修改标注义务会给企业法务多加一道流程；GPL/AGPL 的 copyleft 会传染到宿主配置与用户项目目录，商业宿主会拒绝集成；CC0/Unlicense 无专利条款且企业法务不认。npm 仍暂缓：上架是另一组不可逆动作（`files`／`bin`／包名可用性），与“源码可见”解耦。
- 验证：版本 0.0.110；check 127/127；并行全量 3995/0；`build --check` 通过（157 交付物）；模拟干净 runner 的 doctor 由 2 问题 exit 1 转为 0 问题 exit 0（修掉 `INDEX.md` 死链与 `open-loops.md` 接力棒漂移）；假令牌字面量改分段拼接后组 28／176 仍绿。
- 出处：2026-12-03 对话（用户问“发 github 需要做哪些准备工作”→“许可证 给建议”→ 回署名）。
  别名：MIT、LICENSE、.mailmap、署名归一、发 GitHub、push protection、@v1 改 @sha

### 2026-12-02 · 配置双文件提交用本地 journal 恢复，项目外记忆层 fail closed

- 背景：0.0.103 的 `config set`／`unset` 仍先写配置再写调参账本，第二步失败会留下账实不一致；项目层发现只检查 `INDEX.md`，junction 可把记忆写入重定向到项目外。
- 选项：A 配置失败后口头提示人工核对 / B 本地 journal 记录事务前两文件，失败或崩溃后下一次 `config set`／`unset` 先恢复再提交 / C 引入外部事务库；路径边界分别选择允许项目外层或一律拒收。
- 决定：配置选 B，A、C 均否；路径按 owner 裁定 fail closed，不支持项目外记忆层。项目内合法链接仍可用，悬空链接无法证明边界时拒收。
- 原因：A 把恢复责任留给用户且重试会重复记账；C 违背零依赖。B 只增加一个本地事务文件，覆盖配置已提交、账本未提交的崩溃窗口；恢复本身可重复执行，失败时保留 journal 供人工处理。路径拒收避免不可信仓库借链接改写项目外文件。
- 验证：组 168–170 先红后绿，覆盖 EACCES／EISDIR、账本 rename 失败、进程猝死恢复、项目外 junction、写前复校验与项目内链接；并行全量 3786/0（229.9s）、串行全量 3786/0（825.6s），check 116/116，build --check 通过。
- 出处：`docs/plan/2026-12-02-code-review.md` 阶段二；版本 0.0.104。
  别名：配置 journal、调参事务、CR-002、CR-005、CR-003、项目外记忆层、fail closed、realpath 边界

### 2026-12-02 · 技能拷贝用暂存换入保留旧副本，不用先删后铺

- 背景：0.0.102 的拷贝安装与控制台修复都先删除目标再复制，EIO／rename 占用会丢旧副本；安装命令还把失败只记进输出行，退出码仍为 0。
- 选项：A 先删后铺并加强提示 / B 同文件系统暂存、校验后把旧目标移到备份再换入，失败恢复旧副本 / C 引入外部事务或打包框架。
- 决定：B；A、C 均否。构建、直接安装与控制台复用同一原语；普通文件、非自有目录、外站链接和不可读内容一律拒覆；任一技能目标失败时 install 非零退出。
- 原因：A 无法满足旧副本保留；C 违背零依赖定位。B 不承诺断电级事务，但覆盖复制、校验和 rename 失败窗口；备份清理失败时新副本已生效，旧备份保留作为恢复材料。
- 验证：组 165–167 先红后绿，覆盖目录不可读、普通文件占用、复制／换入失败恢复、重试与安装退出码；并行全量 3755/0（204.8s）、串行全量 3755/0（755.5s），check 115/115，build --check 通过。
- 出处：`docs/plan/2026-12-02-code-review.md` 阶段一；版本 0.0.103。
  别名：暂存换入、拷贝事务、旧副本保留、CR-001、CR-004、CR-007、assertSkillCopyTarget

### 2026-11-26 · P1/P2 修复先收敛共享写侧原语，reflect 巨模块拆分另立

- 背景：第五轮剩余项覆盖归档、锁、宿主配置、边界、P2 与架构观察；若继续逐点补丁，JSONL、归档块、只读统计和错误出口会继续分叉。
- 选项：A 逐条修点 / B 先统一 JSONL、归档 pending、只读统计与宿主事务，再逐项修复并保留巨模块拆分 / C 先做 reflect 全面拆分再修问题。
- 决定：B；A、C 均否。P1/P2 全部落地；架构 2/3/4/6/7 的主要不变量与 usage 抽取完成，reflect 巨模块与写者登记双点收敛作为后续独立切片。
- 原因：A 会扩大同族缺陷；C 与本批安全修复耦合，回归面过大。B 先建立可验证共享原语，再让各缺陷修在同一把尺上。recall / boot 不执行瘦身、不改共享记忆，机械整理只由显式 tidy 执行；库层用户输入停止同步退出，写命令降级不再掩盖半写。
- 验证：新增组 153–159，覆盖真实 kill 崩溃窗口、并发 boot、四进程 JSONL 追加、stale gate/PID 复用、宿主事务回滚与边界负向探针；全量 3570/0、check 106/106、质量闸 3/3·1/1·1/1。
- 锚点：scripts/lib/loops.mjs, scripts/lib/metrics.mjs
- 出处：2026-11-26 P1/P2 与架构债修复；`.scratch/archive/2026-11-25-00-security-injection-backlog.md` §八；版本 0.0.84。
  别名：P1/P2 修复、JSONL 单点、归档 pending、recall 纯读渲染、宿主事务、reflect 拆分另立、写者登记收敛

### 2026-11-25 · 架构守卫按族表驱动，完整 search id 直接往返

- 背景：第四轮审计的 F1/F4/E1/B21/B45 都是“已发现一处补一处”，同族新消费点仍会漏；ARCH-2 若在测试里先剥掉 search id 的 `.keep-memory/` 前缀，会掩盖 `reflect --cold` 的真实不兼容。
- 选项：A 继续逐点正则守卫 / B 四族统一表驱动，实际采集数必须非零，并用内存变异证明移除即红 / C 只补行为测试不做源码守卫。
- 决定：B；A、C 均否。账本族认可 RT-5 的 `observeLedgerWrite` 包装，但 wrapper 自身必须含 `withBestEffortLock`；发现 `appendTuning` 缺函数级锁时补 `holdsLock` 检查与可重入抢锁。ARCH-2 直接回传完整 id，由 `cmdCold` 归一化项目记忆目录前缀。
- 原因：A 无法证明覆盖到新同类，C 只能保护已有夹具；B 把“哪些消费点必须守”变成可枚举规则，并用非零采集防空转。完整 id 往返保证用户从 search 复制的结果无需手工改写。
- 验证：组 143 R1 日志读取失败先红后绿；组 144 四族当前源码通过且移除守卫必红；组 145 旧 ADR 解析器副本 5 条失败、完整 id 负向探针 2 条失败，修复后 7 条全绿，过期指纹不污染命中账。最终全量自测 3355 通过 / 0 失败，`npm run check` 100/100，质量闸 3/3·1/1·1/1；全量顺带修复无项目沙箱下回执读取把空对象当项目导致的 `/api/state` 500。
- 出处：2026-11-25 批四开工与双轴复审；`.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 批六；版本 0.0.81。
  别名：R1、ARCH-1、ARCH-2、表驱动源码守卫、非零采集、完整 search id、ADR 往返、appendTuning 函数级锁

### 2026-11-25 · 登记册生命周期按现场派生，跨项目分母只收标记块内活跃行

- 背景：全局登记册只追加不清理，14 行中 7 行路径已缺失；跨项目聚类仍按登记行计入分母，块外 `novel-scribax` 又不在机器维护范围内，清理预览与真实行为不一致。
- 选项：A 给登记册新增状态列并迁移旧表 / B 按路径与 `INDEX.md` 现场派生四态，定位列 `[已归档]` 显式排除 / C 只在 forget 时清理，不改跨项目扫描。
- 决定：B；A、C 均否。
- 原因：A 会破坏现有六列表格与大量读写契约；C 仍会让缺失项目抬高“无候选”结论的分母。B 不迁移旧表，活跃 = 路径存在且登记记忆层有 `INDEX.md`，缺失/未初始化/归档分别计数；跨项目只吃标记块内活跃行，块外行保留并单独报告。forget 增加 `--dry-run`，无标记块时明确零移除，块外行必须 `--force`，只退册不删数据。
- 验证：组 142 覆盖四态、块外缺失、活跃分母、归档排除、dry-run 零写入、force 预览/执行、无标记块与只读预演；组 117 与旧组 46 锁 `isRow` 单点及 registry 复用。全量 3333/0、check 100/100、质量闸 3/3·1/1·1/1。真实本机登记册核出活跃 7 / 路径缺失 7，缺失项预演未执行。
- 出处：2026-11-25 RT-6 开工与双轴复审；`.scratch/archive/2026-11-24-00-runtime-trust-remediation-backlog.md` §三 RT-6 / §七.3；版本 0.0.80。
  别名：RT-6、登记册生命周期、活跃分母、路径缺失、存在未初始化、已归档标记、forget dry-run、块外行

### 2026-11-25 · 观测故障独立记健康账，坏行按当前快照、不可读单列

- 背景：五本观测账各自 catch 后默认静默，锁竞争跳写与写失败都退化成“本轮没有事件”；坏 JSONL 行被解析器直接跳过，不可读文件也被读取失败吞成零问题。
- 选项：A 只在各账本 catch 里打印 / B 把健康事件混入 metrics / C 新增独立本地健康账，统一包装五本账并实时扫描原账 / D 把坏行按文件 mtime 算近窗。
- 决定：C；A、B、D 均否。
- 原因：A 仍分散且主命令退出码易被污染；B 会在 metrics 自身故障时连健康证据一起丢；D 对坏行不可靠。C 用独立锁键记录成功/跳写/写失败，健康账有字节上限且不含正文；坏行没有时间戳，只能作为当前账本快照，目录占位/权限等不可读另算，不能冒充近窗事件。
- 验证：组 140 覆盖目录占位、五账坏行、锁竞争、损坏锁文件、不可读与 4KB 健康账上限；`status` / `doctor` / `improve` 同源消费，主命令与 doctor 健康旁路仍退出 0；全量 3310/0、check 99/99、质量闸 3/3·1/1·1/1。
- 出处：2026-11-25 RT-5 开工与两轮复审；`.scratch/archive/2026-11-24-00-runtime-trust-remediation-backlog.md` §三 RT-5；版本 0.0.79。
  别名：RT-5、观测健康、health.jsonl、跳写与写失败分流、当前坏行快照、不可读单列

### 2026-11-25 · 宿主运行回执从会话证据派生，健康态按最近一场对齐

- 背景：控制台与 doctor 只能证明 hook 配置存在；RT-2 已按会话记录开场/散场/入口，但跨会话各取最大时间会让“旧开场 + 今日仅散场”误判运行正常。
- 选项：A 新建回执账 / B 直接复用 RT-2 记录与 lastver boot 映射，按宿主展示、按会话判健康 / C 只看配置目录存在。
- 决定：B；A、C 均否。
- 原因：A 会与 RT-2 双份维护并漂移；C 正是本卡要修的假绿。B 不新增账本，`boot --entry` 给 lastver 映射宿主归属；展示可聚合最近时间，健康态只认 `(entry, session)` 最近一场证据完整。`sessionStart` 同时证明开场与注入，只有散场显示未知；过期按毫秒阈值执行；DSH 只读态告警且不伪造时间。
- 验证：组 141 覆盖真实 `kom boot --entry`、删回执降级、boot 映射裁剪后回退、仅散场未知、旧开场不洗白、1.5 天在 1 天阈值下过期、回执不含正文与 DSH 只读；全量 3310/0、check 99/99、质量闸 3/3·1/1·1/1。
- 出处：2026-11-25 RT-3 开工与两轮复审；`.scratch/archive/2026-11-24-00-runtime-trust-remediation-backlog.md` §三 RT-3 / §七.5；版本 0.0.79。
  别名：RT-3、宿主运行回执、不另起回执账、按会话对齐、未知回执、DSH 只读、boot entry

### 2026-11-24 · 注入预算按最终渲染载荷执行，超限只压摘要与提醒

- 背景：0.0.77 的 `loadSetBytes` 只累加必读源文件，漏算七日摘要、提醒与 SCENE；真实开场注入已超 20KB，仪表却看不到超在哪。RT-1 明确要求反转“超限只提示、不截断”的旧口径。
- 选项：A 继续量源文件并加强告警 / B 按最终渲染文本计量，超限先压补充摘要与提醒，焦点、当前日志有效尾部与围栏不截断 / C 按源文件大小直接截断文件。
- 决定：B；A、C 均否。
- 原因：A 仍会把“模型实际收到的载荷”与“磁盘文件大小”混为一谈；C 会破坏焦点、日志尾部与代码原文，且源文件变小不等于渲染输出变小。B 在最终出口统一计量，省略显式报数并给 `kom search` 取回入口；不可压缩时如实告警，不伪造预算内。
- 验证：组 139 负向探针红态为实际 4530B、旧仪表 1.0KB；转绿后四类加和与 `additionalContext` 实际字节一致，JSON 包装单列。本机真实 boot 载荷与仪表均为 7225B，包装 321B。
- 出处：2026-11-24 RT-1 开工会话；`.scratch/archive/2026-11-24-00-runtime-trust-remediation-backlog.md` §三 RT-1 / §七.4；版本 0.0.78。
  别名：RT-1、实际注入载荷、最终渲染计量、只压摘要与提醒、JSON 包装单列

### 2026-11-24 · 本地部署控制台采用回环服务 + 适配器投影，不设第二配置事实源

- 背景：用户批准“统一配置本地智能体 SKILL 与钩子”的视觉稿。现有 `kom ui` 是无脚本只读页，无法安全执行写操作；`wire` / `hooks` / `install` 已有多宿主格式适配与写入护栏。
- 选项：A 静态页只生成命令让用户手工执行 / B 新建独立桌面应用或常驻框架 / C `kom console` 启动仅回环监听的零依赖 Node 服务，页面通过令牌 API 调用共享适配器。
- 决定：C；A、B 均否。本期只管理 keep-one-memory 的技能接入、指令指针与 SessionStart / SessionEnd 钩子，不扩到任意第三方 SKILL 或用户自定义 hook 编辑。
- 原因：A 不是真正可用的控制台；B 引入额外运行时、分发与维护面，违背项目零依赖定位。C 复用现有目标文本与状态判据，宿主文件仍是唯一事实源，控制台只做状态投影、差异预演、加锁备份、原子写入与复核。回环令牌、Host / Origin 校验、CSP nonce、计划哈希复验和本地备份把浏览器写入限制在可审阅、可回滚的边界内。
- 验证：组 135 端到端覆盖无令牌 / 错误 Host / 错误 Origin、dry-run 零写入、过期哈希 409、三计划备份应用、复核健康、卸载保留用户 hook；全量自测 3163 通过 / 0 失败，`npm run check` 91/91。真实本机只读验收识别 16 个宿主，Qoder CN 技能链接有效、指针与钩子缺失被准确标红；未点击应用。
- 出处：2026-11-24 控制台实现会话；`scripts/lib/console.mjs`、`templates/console.html`、`scripts/selftests/fixtures/console-probe.mjs`；版本 0.0.71。
  别名：kom console、回环控制台、不设第二事实源、适配器投影、计划哈希、console-backup

### 2026-11-21 · P5 扩展耦合方案成文不实现：建议选项一，共同代价是扩展命中压过 A 部分命中

- 背景：前置清单 P5 要求写清 glossary 扩展耦合的两选项代价。代码事实：现状主路径 cov 恒 n/n，「总命中数」与「严格 AND 命中数」相等，耦合不存在——只有 A（minCov=ceil(n/2)）让部分命中入列撑大 hits.length ≥ LOW_HIT_MIN=3，才静默顶掉扩展轮。设计档 §4.5 早已裁定耦合只对 A 成立。
- 选项：一 改触发口径（attempt 0 统计全组命中数 strictHits，attempt 1 按它判触发）/ 二 扩展无条件跑（删 hits.length 门槛）。
- 决定：成文不实现（A 已 P6 出局，P5 随 A 冻结）；A 重开时选选项一。
- 原因：选项一零现状回归（strictHits===hits.length 恒成立）、~5 行、契约只动 A 内部；选项二现状即红（组 58/108 锁「命中够多不扩展」）、每次多读一次盘、把 A 的耦合修复扩散成对 C 的改动，违反「不必要的改动同样是风险」。两选项共同结构性代价：扩展轮命中 cov=n/n，在 cov 排序键下压过 A 的部分命中——A 想放宽捞回更多，扩展却把精确命中重新顶前，A 净增量被进一步压缩，P0 增量证据更难成立（与 P6 出局同向）。
- 出处：2026-11-21 接力会话（open-loops 下一步 P5）；设计档 docs/plan/2026-11-21-p5-glossary-expansion-coupling.md；纯设计无版本位。
  别名：P5 方案、扩展耦合、LOW_HIT_MIN、strictHits、扩展压过部分命中

### 2026-11-21 · P7 严格 AND 度量通道：searchStrict 单点三闸全关，修掉扩展轮漂移漏洞

- 背景：前置清单 P7 要求「A 之后评测仍可复现字面基线」。A 已被 P6 出局（0.0.64），但排查发现**现在就存在**的口径漏洞：度量路径只传 `degrade:false`（关第三轮降级），第二轮 glossary 扩展仍会跑——词条增删让 bench/eval/replay 分数漂移，跨版本不可比；replay 还会把「扩展捞回」记成「已修复」污染修复率。
- 选项：A 新增 `strict` 参数经 `searchStrict(opts)` 单点注入（三闸全关：无扩展/无降级/无 minCov 放宽），全部度量入口换用 / B 只在各调用点补 `expanded=null` 之类的局部拦截 / C 维持现状（A 已出局，P7 不做）。
- 决定：选 A（searchStrict 单点三闸）；B（局部拦截）、C（维持现状）均否。
- 原因：B 是散写——五个度量入口各拦各的，下一个新度量命令还会漏（与 P6 四口径互斥要各入口补拦同一教训）；C 把「A 出局」误读成「漏洞不存在」——扩展轮漂移与 A 无关，现在就污染 IMP-EVAL-DROP 的相邻对比判据。A 的单点 + 组 128 源码守卫（禁散写 `searchMemory({degrade:false})`）让未来新度量命令默认走对通道。用户侧不加 `--strict` 开关：用户要「找到」（兜底是产品语义），度量要「量准」，两者不混。
- 验证：组 128（25 断言）——漂移免疫行为探针（glossary 词条在场 eval 仍 0/1、删词条分数逐字不变）、bench --with 带/不带词条输出逐字节一致、用户侧扩展/降级照旧、四模块源码守卫、全组命中同口径。设计档 docs/plan/2026-11-21-p7-strict-and-channel.md。
- 出处：2026-11-21 接力会话（open-loops 下一步 ③）；版本 0.0.65。
  别名：P7 通道、searchStrict、严格 AND 度量、扩展轮漂移、度量口径单点

### 2026-11-21 · P6 实测出局方案 A：候选面撞 BM25 尾部降级，代价是排序截断不是耗时

- 背景：前置清单 P6 要求量「A（minCov=ceil(n/2)）放宽后候选膨胀是否撞 BM25_MAX_DOCS=200 尾部降级——一放宽就撞则 A 直接出局」。现有 `bench --scale` 只测单词全命中（AND/A 无差异），量不到 A；需要高频词多文档夹具 + 双模式对照。
- 选项：A 给 searchMemory 加评测专用 `minCovOverride` 参数（默认 null 行为不变），新增 `bench --bloat` 第四口径 / B 在压测脚本里复制一份检索实现模拟 A / C 直接改主路径 minCov 再跑现有 bench。
- 决定：选 A（minCovOverride 评测参数 + bench --bloat）；B（复制检索实现）、C（直接改主路径）均否。
- 原因：B 违反「eval 必须与真实检索同源」的既有纪律（两套实现迟早分叉，量到的不是用户拿到的）；C 把未立项的判定口径改动直接落进主路径，违反「先测后改」。A 的侵入面最小：一个默认 null 的参数 + 返回值加 bm25Tail 字段，用户侧不暴露（组 127 ⑤ 锁输出逐字稳定与开关拒收）。
- 实测（7 轮，报告 docs/plan/2026-11-21-p6-candidate-bloat-report.md）：A 从 201 个含高频词文档起触发尾部降级，@1000 档 80% 候选不打分；**耗时与 AND 持平**（成本大头在读盘解析，BM25 被 200 上限兜住）——出局理由是排序质量截断，不是墙钟。「性能兜底够用」不能替 A 辩护：兜底恰恰截掉 A 的增量收益。n=4 生僻词形态最危险：AND 零命中走 C 有显式标注，A 主路径捞回全量且无部分匹配语义。
- 裁决：前置清单 §五 从「现在不做」升级为「P6 实测出局」；重开条件串联两关——先有候选面截断方案，再回 P0 补增量证据。P6 出局不豁免 P0。
- 出处：2026-11-21 接力会话（open-loops 下一步 ②）；版本 0.0.64；自测组 127（58 断言）。
  别名：P6 出局、候选膨胀、bench --bloat、尾部降级、minCovOverride、一放宽就撞降级

### 2026-11-21 · 漏检账本自动起账：search 零命中机械落账，期望留给裁决，不双计不冒充

- 背景：miss 账本是零代码约定（人手写日志 `miss:` 行），实际长期 0 条 → P1「真实漏检 ≥20 例」永远不满足，方案 A 与向量两条路都被卡住（`docs/plan/2026-11-20-option-a-preconditions.md` §三 P1）。失败形态不是「没人想记」而是「记账动作没有机械触发点」——与反思提醒定时器失败同型。
- 选项：A search 零命中自动写 `local/reflect/misses.jsonl`（只记查询不记期望）/ B 维持零代码约定、靠 recall 提示催写 / C 自动行直接带猜测期望进重放与 eval / D 把零命中写进当日日志 miss: 行。
- 决定：A；B、C、D 均否。
- 原因：B 已被证伪（约定存在数月、账本 0 条）。C 违反「未裁决不入集」的既有裁决（decisions 2026-11-20 paraphrase 扩容对 D 的否决同样适用于机器记账）——期望是 ground truth，机器猜的期望会污染重放修复率与 eval 主分。D 污染开场注入（接力棒口径明写「别写日报」），且日志行自带期望语义，零命中没有期望可写。A 的关键取舍：**起账机械、裁决人工**——自动行只有查询；agent 裁决后写日志 `miss:` 行补期望，消费端按「窗口内同查询（归一化）」认已裁决、自动行让位不双计；`--replay` 对待裁决行只列不重放（`source:"auto"`）。去重按同日同查询（归一化 NFKC + 小写 + 空白折叠，与检索同一把尺），隔天再犯是新行——复发信号靠它。资格三排除：scope 收窄 / 时间过滤 / as-of / 读取失败下的零命中不记——那问的是「这一类 / 某时段 / 某可读范围内有没有」，不是语义漏检（scope 排除是落地当轮实测补的：conventions 条目用 `--scope decisions` 查零命中被误记，条目其实在别的类别）。
- 验证：自测组 126（47 条断言）：落行 / 去重 / 归一化 / 资格边界（时间过滤、只读、无项目层、eval 不污染）/ reflect 与 status 待裁决可见 / 裁决让位不双计 / replay 不冒充 ground truth / 跨日复发合并 / 超预算裁旧留新 / 源码守卫（资格判定、锁、local/ 落点）。
- 出处：2026-11-21 接力会话（open-loops 下一步 ①）；版本 0.0.63。
  别名：自动起账、misses.jsonl、漏检自动记账、待裁决、P1 起账、零命中落账

### 2026-11-20 · 过程靠 log 的「结论/踩坑」进开场摘要 + 焦点行依据指针，不新开轨迹层

- 背景：接力棒只带结果（焦点 + 下一步 + 现场），下一场知道做了什么、不知道试过什么、哪条死了、为什么改道。日志其实有「结论 / 踩坑」分区（`loops.mjs:167` `LOG_HEADINGS`），但 `recall` 的 7 天摘要只摘「完成」前 2 条——过程写了也不进开场，等于白写。`decisions.md` 有取舍记录，却不在必读集，只能靠关键词搜到。
- 选项：A 新开机器可读轨迹层（`local/trail/*.jsonl`，收尾写 goal / tried / deadends / decided / evidence）/ B 摘要补「结论 / 踩坑」1 条 + 焦点行带依据指针 + 有取舍的结论强制落 decisions / C 让接力棒承载完整过程 / D 不改，靠 agent 主动 `kom search`。
- 决定：B。
- 原因：A 是第三份要维护的真相源——log 已有「结论 / 踩坑」槽位，再开 JSONL 会让"同一件事写两遍、两遍不同步"重演（与 decisions 并条同源的问题），且要新写解析 / 注入 / 瘦身三条路径，收益只是省掉"写进已有槽位"这一步。C 会让接力棒无限膨胀，recall 的摘要注入上限会先把它截断。D 把纪律寄托在自觉——2026-11-20 这场会话本身就是反例：知道该搜，但不知道搜什么。B 只加两处：一个已有分区进摘要、一个指针进焦点行，零新增文件、零新增状态。
- 验证：`recall` 输出 `LESSON <日期> · …` 行（每日第一条，70 字截断）；SKILL.md / SKILL.en.md 收尾步骤 1、2 与 `conventions.md` 同步；自测组 125 断言摘要含 LESSON 且只取每日第一条。
- 出处：2026-11-20 对话；版本 0.0.62。
  别名：过程进开场、LESSON 摘要、依据指针、不新开轨迹层、只交结果不算收尾

### 2026-11-20 · paraphrase 题集扩容到 28：新文件名 + 旧集冻结，未裁决的零命中不入集

- 背景：`paraphrase-16` 是 2026-11-18 建的种子集（首跑 R@5 0/12），README 写明「后续真实 miss 按题只增不删」。但真实漏检账本 `misses.jsonl` 至今为空，拿不到真实 miss 样本；手上能用的真实材料是 `presented.jsonl` 里的两条真实零命中查询（2026-11-18「复审 final_review 文档复审」、2026-11-20「孤儿层」）与一批真实用户原话（「并条」「推送」「筛缺词候选」）。
- 选项：A 原地扩 `paraphrase-16`（改名/加行） / B 新建 `paraphrase-28` 继承 16 题、旧集冻结 / C 等真实 miss 攒够再扩 / D 把两条真实零命中当负例直接入集。
- 决定：B；C 与 D 均否。
- 原因：A 会让旧 baseline 与新集同名不同题，让「换套题不能直接比分数」这条纪律静默失效；B 让「只增不删」可 diff 验证（脚本断言原 16 行逐字节保留），旧集留作历史对照。D 的障碍不是技术而是裁决——「孤儿层」「final_review」该不该被找到还没定，把未裁决的期望写进评测等于替引擎定错标准，日后要么被迫改题、要么让引擎背假指标。C 会让题集永远停在 16 题：扩容的价值是让读数更稳（20 道正例比 12 道更抗单题噪声），不是等账本。
- 验证：`bench paraphrase-28` → R@5 0/20 · MRR 0 · negFp 0；控制跑 `paraphrase-28-control` → R@5 1.000 / MRR@5 0.975（m-05 rank 2）；负例 8/28 = 28.6% ≥ 20% 下限；生成脚本打印 `原 16 题逐字节保留: true`。
- 顺带：n-03/n-04 实测零命中，但原因只是「查询词没在同一 unit 内共现」，不等于近似负例口径已解——方案 A 立项时仍须重做定义。
- 出处：2026-11-20 对话；评测集改动，无版本位。
  别名：paraphrase 扩容、题集 28、旧集冻结、未裁决不入集、负例口径

### 2026-11-20 · decisions.md 的冷信号用 INDEX 检索入口化解，不改冷判据

- 背景：`kom status` 报 `decisions.md` 冷（13 条 / 18.5KB，近 30 天零 `hit:`、零引擎消费）。它没有引擎消费路径（只被 `kom search` 解析展示、被 status 计数），13 条决策里多数是一次性拍板、不会反复引用，于是长期挂在冷名单上。
- 选项：A 把 `decisions.md` 并进 `NON_KNOWLEDGE` 排除集 / B 放宽冷判据（把 `presented.jsonl` 的「展示过」并进来）/ C 补 INDEX 检索入口、保留冷信号 / D 并条瘦身（可读性与检索精度）。
- 决定：C；D 同日接着执行（14 → 11 条、19.9KB → 16.6KB）。**D 不是为了预算**——`budget.decisionsWarnKB` 是 48KB（只告警不轮转），20KB 是开场必读集的 `budget.loadKB`，而 `decisions.md` 不在必读集里；此前的「接近软上限」说法是误读参数。
- 原因：A/B 都是把「没人引用」这个事实藏起来——冷信号的价值就是提示「这条知识写下去没被用上」；C 只解决「找不到」，找得到之后是否被引用仍应如实暴露。D 是体积治理，属另一件事，不该混进冷判据讨论。
- 验证：`INDEX.md` 新增「按问题找决策」四条检索入口并逐条跑通（行号为并条后）——`kom search 冷记忆 CR-12` → decisions 行 26、`MCP 重开条件` → 行 56、`指令文件 入口` → 行 6、`钩子 TOML` → 行 36；开场注入 20.5KB → 19.9KB（INDEX 压到 5.1KB、当日日志 20:47 条目压到 300B）。
- 出处：2026-11-20 对话；记忆层改动，无版本位。
  别名：decisions 冷、INDEX 检索入口、冷信号不改判据、并条、NON_KNOWLEDGE

### 2026-11-20 · 引擎侧消费单独立账（engine.jsonl），与显式命中分列

- 背景：0.0.59 把冷记忆的误报清到只剩两个真冷后，`glossary.md` 仍是代理失真——它每次 `kom search` 都被 `expandKeywords(kws, glossaryTerms(proj))` 读，扩展真生成备选词并据此重查时这个文件显然在用；但它永远不会出现在 `hit:` 账里（agent 引用的是决策与条目，不是术语表），于是被永久判冷。`decisions.md` 没有这类引擎消费路径，它的冷是合理信号。
- 选项：A 把「展示过」（`presented.jsonl`）并进冷判定 / B 给 `glossary.md` 单独开白名单 / C 新增独立账本记「引擎自己用了这个文件」。
- 决定：C。新增 `local/reflect/engine.jsonl`（`scripts/lib/engine.mjs`），当前一档 `glossary-expand`：`cmdSearch` 里 `usedAlts` 非空（扩展真生成备选词并重查过）时记一行，同日同文件同原因去重；`coldFiles()` 把引擎消费并入 `hitSet`；status 单列「引擎消费」一行。
- 原因：A 与 CR-12 的决定直接冲突——「端上来过」不等于「用过」，把它并进冷判定会让冷记忆彻底失去信号；B 是按文件名开洞，下一个被引擎读的文件又要改一次代码；C 把「哪条记忆支撑了判断」（hits）与「哪个文件还在被引擎读」（engine）分成两本账，各自的数字都可解释，且判冷时两者都算「用过」。按天去重是因为扩展几乎每次 search 都可能触发，逐次记会把账本灌成调用日志，反而看不出「哪天开始不再被读」。
- 验证：真实仓库跑一次触发扩展的 search 后，`kom status` 报「引擎消费（近 30 天）：1 次 / 1 个文件（.keep-memory/glossary.md·glossary-expand）」，冷记忆 2 → 1（只剩 `decisions.md`）；自测新增组 124（11 条断言，含「未扩展不记账」「同日不重复」「引擎用过的 glossary 不判冷」），全量 2861 通过 / 0 失败，check 83/83。
- 出处：2026-11-20 对话；版本 0.0.60。
  别名：引擎消费、engine.jsonl、glossary-expand、usedAlts、冷记忆代理失真

### 2026-11-20 · 冷记忆排除归档/声明类，别名存量回填（例外于「不回填历史条目」）

- 背景：`kom status` 报「冷记忆 4 个」，其中 `owners.md`（可选声明，只在 `kom merge` 报告与 `doctor --team` 按需读）与 `open-loops-archive.md`（`kom tidy` 机械转存，原文永不删、不进开场加载）天生不会被 `hit:` 引用，判冷属设计性误报；更硬的证据是 `owners.md` 模板已 618B、`glossary.md` 模板 524B，都过了 `COLD_MIN_BYTES = 512`——新建项目一 `init` 就立刻报冷。另两个 `decisions.md` / `glossary.md` 是真冷，但根因是零别名、缺检索入口（`kom status` 同时报「别名覆盖为 0」）。
- 选项：A 把 `usedAuto`（`kom log` 的文件级自动匹配）也计入冷判定 / B 只改 `coldFiles()` 的排除集，真冷文件靠补别名解决 / C 直接删掉被判冷的归档与 owners.md。
- 决定：B。`coldFiles()` 加 `NON_KNOWLEDGE` 排除集（`ARCHIVE_FILE` / `DECISIONS_ARCHIVE_FILE` / `OWNERS_FILE`，全部从 `paths.mjs` 取，`OWNERS_FILE` 因此从 `team.mjs` 移到 `paths.mjs` 单点定义）；同时给 `decisions.md` 11 条、`conventions.md` 6 条、`glossary.md` 5 条补「别名：」。
- 原因：A 会让指标失真——自动匹配只说明「摘要里提到过这个文件名」，语义强度远低于显式 `hit:`，混进来后冷记忆就不再代表「没被真正用过」；C 是删记忆，违反「原文永不删」；B 把「设计性误报」和「真冷」两类问题分开治，前者改判据、后者补入口。别名回填刻意违反 `capture-rules.md:157` 的「不回填历史条目」：那条规则的本意是不让每次写入都变成存量返工，而 `kom status` 的「别名覆盖为 0」警告本身就是在要求补存量，两者不冲突——一次性补齐后，后续新条目仍按新写入规则走。
- 验证：`kom status` 冷记忆 4 → 2（只剩 `decisions.md` / `glossary.md`，属「待确认信号」）；别名覆盖 `0/11 · 0/6 · 0/5` → `11/11 · 6/6 · 5/5`，警告消失；harvest 提醒消失。自测新增组 123（9 条断言，含「真冷文件同场照报」防一律不报空转），全量 2850 通过 / 0 失败，check 82/82。
- 出处：2026-11-20 对话；版本 0.0.59。
  别名：冷记忆误报、NON_KNOWLEDGE、别名回填、usedAuto 不进冷判定、CR-12

### 2026-11-20 · Kimi 接入三步：hook 走 TOML 块级增删 → 补跨工具通用入口 → 技能目录手工 junction

- 背景：用户下令“加上钩子和新增 AGENTS.md 并加指针”。Kimi Code 是本机唯一没进 `HOOK_TARGETS` 的编辑器，hook 写在 `~/.kimi-code/config.toml` 的 `[[hooks]]` 数组；先按“理论取舍自行拍板”判定“不建 `~/.agents/AGENTS.md`”。
- 事实（推翻该判断）：本机跑的不是 Kimi Code CLI 而是 Kimi 桌面版（Daimon bundle），数据根 `D:\KimiData\daimon-share\daimon\runtime\kimi-code\`，`~/.kimi-code` 是 2026-11-05 的陈旧安装、完全不读。桌面版启动时 `syncDaimonKimiCodePrivateConfig` 用 `buildDaimonKimiCodePrivateConfigToml` 重建 config.toml（只含 default_model / extra_skill_dirs / thinking / loop_control / mcp / providers / models / services 八段），手工追加的 `[[hooks]]` 下次启动即被抹掉（日志 `sync=updated` 实证）；内核 `loadAgentsMdForRoots`（kernel-bundle.mjs:112169）在 `brandDir/AGENTS.md` 之后**并列**回退到 `realHome/.agents/AGENTS.md`；`userRoots` 的用户级通用技能根是 `~/.agents/skills`；宿主一旦传 `skillDirs`，`UserFileSkillSource.load()` 直接 `return { skills: [] }`（:167453），而桌面版的 `skillDirs` = `resolveSkillsRoot()` = `D:\KimiData\daimon-share\daimon\skills`。
- 决定：三步都落地——① `HOOK_TARGETS` 加 `kimi-code`，TOML 按块做文本增删、不引 TOML 依赖，卸载能逐字节还原用户原有配置；② `EDITOR_REGISTRY` 补第 11 项通用 `.agents`（指令 `~/.agents/AGENTS.md` 与技能 `~/.agents/skills` 同根），`.kimi-code/AGENTS.md` 保留给真 CLI；③ 技能根用手工 `mklink /J` 链到 `D:\KimiData\daimon-share\daimon\skills`，不进注册表。
- 原因：品牌私有路径（`D:\KimiData\...`）升级与每次启动都可能被重建，写进去等于赌它不清理；`~/.agents` 是内核明写的跨工具通用位置，跨版本稳且指令与技能同根。不把 Daimon 塞进 `EDITOR_REGISTRY` 是因为 `dir` 语义是“相对 `TOOLS_HOME`”，塞绝对路径会破坏这条约定（`wire` / `doctor` / `install` 三处都要加分支），真要接走 `editors.json` 自定义条目（已支持绝对路径）。也不设 `KIMI_SKILLS_ROOT`——那是产品级全局开关，影响同机所有 Daimon 实例，且与产品自己的 `skillManagement` 抢所有权。
- 验证：hook 装完用 `python tomllib` 校验合法、块数 2；新会话 `agentsMdPaths` 含 `C:/Users/14520/.agents/AGENTS.md`；16:12:03 建 junction，16:31 新开会话 `### User` 组 16 → 17 项（同一进程新开会话即生效，重扫在 `SessionLifecycleService.create` 的 `reloadSources`，kernel-bundle.mjs:173733，无文件 watcher）；链接不会被打扫掉——`copyBuiltinSkillsIntoManagedRoot` 只删清单内且源里已消失的项。
- 顺带修正：`wire` 的 `wired===0` 入口清单原先写死、漏了 Qoder CN / Kimi Code / 通用 .agents 三家，改为从 `EDITOR_ENTRIES` 派生。
- 出处：2026-11-20 对话；`scripts/lib/hooks.mjs`（toml 分支）、`scripts/lib/base.mjs`、`scripts/lib/wire.mjs:237`；自测组 110 B21 与组 1 指针断言；版本 0.0.56 / 0.0.57 / 0.0.58
  别名：kimi-code hook、TOML 块级增删、config.toml hooks、~/.agents、通用入口、跨工具指令、agents 回退、Daimon 技能根、mklink 技能目录、skillDirs 短路

### 2026-11-15 · 深度反思采用"候选制"双层架构

- 背景：记忆愿景四要素缺深度反思一环；让脚本全自动改记忆会与 MEMVER 写前对账冲突——核心问题是"谁有权改记忆"。
- 选项：A 脚本全自动反思并改写 / B 纯人工定期巡视 / C agent 出语义候选 + 脚本机械应用
- 决定：C。脚本只做确定性检测与机械操作（废弃标记 / 词条登记，幂等、不删除），语义判断（矛盾评估、定义撰写、该问用户的问用户）归 agent 层，产物先候选后应用。
- 原因：A 越权且不可解释；B 不可持续；C 与排期第二阶段"上下文包不调用模型"的验收口径同构，反思质量可用固定查询集回归度量。
- 出处：2026-11-15 选型复议对话，`docs/plan/2026-11-15-memory-vision-vs-infra-review.md`
  别名：反思双层、候选制、reflect 候选、语义候选

### 2026-11-15 · MCP / 向量 / sqlite 维持不引入（2026-11-20 复议后重开条件改为 M1 / M2）

- 背景：2026-11-15 用户问“会学习的记忆银行是否必须 MCP + 向量 + sqlite 才行”；2026-11-20 又问“当期项目是否有必要接入 mcp 外接插件”。
- 选项：立即引入三项基建 / 维持 Markdown 唯一事实源 + 成文重开条件。
- 决定：维持不引入。向量 = 漏检账本攒出成批案例且 glossary 扩展救不动；sqlite = 条目过万且检索实测变慢（且只能当派生缓存）；MCP 的原条件“目标编辑器既无指令文件注入又不能跑 node”作废——MCP server 自身也跑 node，该条件永不成立，改为 M1（P2-1 真发布且有 ≥2 位外部用户反馈“客户端既不能写指令文件也不便跑 CLI”）与 M2（某宿主配置 MCP 后既读不了指令文件也执行不了 CLI 且用户有真实记忆需求），任一成立才重开；原 C1 只读适配器撤销。
- 原因：三者都不解决真正难的三件事（召回质量可度量、反思不跑偏、沉淀置信度）；sqlite 当事实源会破坏 git diff / MEMVER / 编辑器中立这套最大资产；MCP 只解决分发面，而本机 4 个 MCP 配置全是空表、无记忆类服务，分发门槛 P2-1 已拍板暂不发布，成本是常驻进程与分发维护，收益侧 CLI 已给（search 192 ms / recall 451 ms、1793 字符），写路径外露还会把“谁能改记忆”的所有权边界交给对端。
- 出处：2026-11-15 对话 `docs/plan/2026-11-15-memory-vision-vs-infra-review.md`；2026-11-20 复议 `docs/plan/2026-11-20-mcp-integration-recheck.md`
  别名：三项基建、重开条件、不引入向量、不引入 sqlite、MCP 复议、M1 M2、C1 作废、外接插件

### 2026-11-15 · reflect 补词只登记不撰写

- 背景：缺词候选的定义撰写需要语义判断，脚本自动写定义会产噪且可能写错。
- 选项：A 脚本自动落表并生成定义 / B 仅报告不落盘 / C `--apply --words` 登记"待补定义"行。
- 决定：C（0.0.13 先 B 收敛范围，0.0.14 闭环为 C）。
- 原因：登记行可追溯（出处列写明机械来源与出现文件数），撰写权留给 agent，幂等防重复登记。
- 出处：收尾批次 reflect-words W1 卡
  别名：待补定义、补词登记、reflect --words

### 2026-11-18 · P2-1 先做「不依赖发布」的部分，npm 发布暂缓

- 背景：P2-1 原计划含 npm publish + marketplace 上架；发布前必须定许可证与包元数据（`files` / `bin` / repository），属不可逆的对外动作。
- 选项：A 立即发布（MIT 或 Apache-2.0）/ B 暂不发布，只做安装、英文入口与 CI 复用 / C 整卡不做。
- 决定：B（用户拍板）。`private: true` 与「无 LICENSE」保持不变；`kom install`、`SKILL.en.md`、composite action 已落地；发布改成条件项，启用前先定许可证与包字段。
- 原因：P2-1 四条里三条不被发布卡住；先发布再补，等于让陌生人「装得上却读不懂」。包名 `keep-one-memory` 已查（2026-11-18 registry 返回 Not found）但不作承诺。
- 出处：2026-11-18 对话，`.scratch/archive/2026-11-18-00-p2-1-distribution-backlog.md`
  别名：npm publish、暂不发布、分发门槛、P2-1 发布

### 2026-11-18 · 不装每请求（Stop）钩子，先观察未收尾率再决定窄形态

- 背景：SessionEnd 已在 Qoder CN 实测通过（2026-11-18 14:55 退应用，pending `runs` 4→5、`sessionStart`=本场开场）；用户问是否再加一个请求结束（Stop）钩子，防止模型忘记更新进度。
- 选项：A 每轮 Stop 回写进度或落证据 / B 不加，维持「写前不写后 + 散场取证 + 下场点名」/ C 窄形态：Stop 只本地记账，连续 N 轮无记忆写入才注入一次轻提醒。
- 决定：B；C 列为达阈值后的候选，不先建。
- 原因：A 会把 `runs` 从「场次」稀释成「轮次」，刚用它实锤 SessionEnd 的判据失效；高频提醒会催生填空式假日志；Stop 语义各宿主不一致（Trae 有、Qoder/CodeBuddy 是否暴露第三方配置未验证），六台宿主维护面翻倍。现有三层（五时机保温 / 散场证据 / 下场点名）已保证欠账可见可补。
- 观察触发：约 2026-12-02 前统计 pending 的未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次）；出现 ≥3 场未收尾且占比 ≥20% 时重开评估 C。
- 出处：2026-11-18 对话；实测记录 `.keep-memory/local/pending/2026-11-18.json`
  别名：每请求钩子、Stop hook、未收尾率、窄形态提醒

### 2026-11-18 · F-21 启用指纹归一化，接受一次性 lastver 失效

- 背景：MEMVER 对原始字节取哈希，同一文件仅因 autocrlf 重检出或编辑器转换行尾（CRLF/BOM）就被判成并行写入而拒写；审计列为语义决策，需拍板。
- 选项：A 归一化后哈希（读侧写侧同尺，一次性作废 lastver）/ B 双指纹兼容（不作废但留兼容路径）/ C 维持现状。
- 决定：A（用户拍板）。
- 原因：根因是读侧写侧用的不是同一把尺；B 是兼容垫片，会让两套指纹长期并存；当前登记项目少，一次性重置成本最低。升级后首次写前跑一次 `kom status` / `kom recall` 即恢复。
- 出处：2026-11-18 对话；实现见 `scripts/lib/memory.mjs`（`normalizeForHash`）与组 28 断言。
  别名：CRLF 指纹、归一化哈希、lastver 失效、autocrlf

### 2026-11-18 · F-25 已收录口径＝术语名＋别名，定义正文不算

- 背景：`findMissingTerms` 用整份 glossary 做子串判重，定义正文里偶然出现的词（如某条定义提到 "log"）会永久抑制该词的缺词候选。
- 选项：A 改判「术语名 + 〔别名：…〕」集合 / B 只认术语名（别名不救）/ C 维持整文子串。
- 决定：A（按全局「理论取舍自行拍板并写进文档」约定落档，未回头问）。
- 原因：B 会让只出现在别名里的旧叫法重复提名；C 是误抑制的根因。定义正文不是「已收录词条」，不应参与判重。
- 出处：2026-11-18 对话；实现 `markdown.mjs:glossaryCollectedTerms` + 组 54 四条断言。
  别名：术语判重、别名判重、缺词误抑制、glossary 子串

### 2026-11-24 · DSH 钩子采用安装＋挂载＋绝对路径门禁，技能根接受公共 Agent 回退

- 背景：DSH 同时扫描 `~/.dsh/skills` 与 `~/.agents/skills`；Claude Code 桥接插件“已安装”不等于“已挂载”，配置只在启动时读取一次，且不支持 SessionEnd。
- 选项：A 只看 node_modules 就写配置 / B 安装、物理包、启用挂载项与绝对 `configPath` 全部通过才写 / C 完全不让控制台管理 DSH。
- 决定：B。profile 默认 `desktop`，仅允许 `KOM_DSH_PROFILE` 显式覆盖，不按修改时间或唯一目录猜；缺插件/未挂载/禁用/歧义/相对路径均阻断。批量安装跳过 DSH 并继续其他宿主，显式 `--target=dsh` 才失败。DSH 技能状态接受公共 `.agents` 有效链接，卸载只移除 DSH 自有链接。
- 原因：A 会写出桥接不会读取的配置并制造“已装”假象；C 不符合用户要求的统一控制台。B 把宿主文件继续作为唯一事实源，同时让插件前置条件可见、可测、零写入。
- 出处：2026-11-24 用户“dsh 有SKILL目录和钩子，安装钩子需要先检查是否安装插件”；本机桥接包 `src/config.ts` 与 `cordis.patch.yml` 只读核对；实现 `hooks.mjs`、`install.mjs`、组 136。
  别名：DSH 钩子门禁、DSH 插件挂载、KOM_DSH_PROFILE、kom-hooks.json、DSH 技能双根、公共 Agent 技能回退

### 2026-11-25 · 妙手采用稳定规则入口＋账号级技能＋App Extension 会话钩子

- 背景：妙手同时存在项目/用户规则、Desktop 内部 shell hook 配置与 App Extension；`catdesk-session-hooks.json` 只负责本地 CLI 传输，当前 `catdesk.appserver-loop` 实际消费的是 `chat.hooks`。技能根与扩展根位于 `~/.meituan-catpaw/<scope>`，规则入口固定为 `~/.catpaw/AGENTS.md`。
- 选项：A 改写 Desktop 内部 shell hook / B 仅写规则与技能链接，不接散场取证 / C 固定规则入口，按账号动态管理技能，并安装启用本地 `kom.keep-one-memory` App Extension。
- 决定：C。扩展只声明 `chat.hooks` 与 `chat.currentSession.read`，有项目 `cwd` 时 `chat.before` 运行 `boot --entry=miaoshou --format=json`、`chat.after` 运行 `capture --entry=miaoshou --hook`；当前妙手事件与 `getCurrentSession` 不提供 `cwd`，因此无 `cwd` 时 `chat.before` 注入项目内 `recall` / `log` 指令，`chat.after` 不伪造项目证据。绝不修改 `catdesk-session-hooks.json`。控制台统一预演、锁内复核、加锁、备份、应用与卸载。
- 原因：A 改的是宿主内部传输配置，会与 Desktop 冲突且不是当前注入链；B 无法覆盖会话开场与散场取证；C 与宿主现行扩展协议一致，并支持多账号而不猜账号目录。安装登记使用宿主 SHA-256 tree digest，损坏登记册、无账号或扩展 ID 被非本地来源占用时拒写。
- 出处：2026-11-25 用户“妙手接入本项目，并且支持通过配置后台管理”；只读核查见 `log/2026-11-25.md` 13:01，交付与复审修复见同日 14:02、14:57；功能提交 4e1559b；实现 `base.mjs`、`install.mjs`、`hooks.mjs`、`console.mjs` 与组 146/147/148。
  别名：妙手接入、美团妙手、miaoshou、chat.before、chat.after、kom.keep-one-memory、账号级技能、App Extension 钩子

### 2026-12-26 · 架构深化只做有触发条件的候选，先 C1 → C3 → C6

- 背景：2026-12-26 架构评审（/improve-codebase-architecture）产出 6 个深化候选（C1–C6），全做超出单批容量，且 C5/C2/C4 依赖尚未出现的重复编辑 / 审批摩擦。
- 选项：A 六项全拆卡一次性开工 / B 只做当前收益最高且风险最低的三项，其余写死开工触发条件挂起 / C 只记录不实施。
- 决定：B。先 C1（status 结构化结果）→ C3（目标安全判定与宿主写事务单点）→ C6（tidy 轴清单与运行器单点）；C5（写会话）/ C2（偏好审批读模型）/ C4（宿主适配器）挂起，触发条件与优先级落在 `.scratch/arch-deepening/issues/01-deepening-priority.md`。
- 原因：C1/C3/C6 都是「同一知识多处维护」的低风险收口，可各自用源码守卫与行为组独立验收；C5/C2/C4 收益依赖尚未出现的规模，提前抽象会变成投机性一般化。
- 出处：2026-12-26 架构评审与用户确认；实现提交 1d1504e（C1）、b981ab9（C3）与 C6 工作区改动；卡 01–04。
  别名：架构深化、深化候选、C1/C3/C6、挂起触发条件、arch-deepening

### 2026-12-26 · 目标安全判定单点放 target-safety，错误口径留调用方

- 背景：目录身份 `pathIdentity` 在 host-write 与 deliverable 各有一份，覆盖目标能否覆盖的判定也各写一遍；但两边错误类型与中文文案不同（hostConflict 409 vs userError）。
- 选项：A 把判定与错误拼装一起合并到新模块 / B 只收判定为纯只读分类器，错误类型与文案仍由调用方按原口径拼装 / C 保持两份实现只加测试。
- 决定：B。`scripts/lib/target-safety.mjs` 只依赖 base / io / project（不依赖 deliverable 以免成环），导出 `pathIdentity` 与 `classifyOverwriteTarget`（返回 kind + stat/real）；`host-write.mjs` 保留 `pathIdentity` 导出兼容，`deliverable.mjs` 删除私有副本；计划哈希归变更结构拥有者 `host-write.mjs`，运行字段不进哈希。
- 原因：错误类型与文案属于调用方契约，合并会把两套对外口径揉进判定器；纯只读分类器可单测且不引入环。
- 出处：2026-12-26 架构深化卡 03 / 复审修复；实现 `target-safety.mjs`、`host-write.mjs`、`deliverable.mjs`；组 281。
  别名：目标安全判定、覆盖目标分类、target-safety、classifyOverwriteTarget、路径身份

### 2026-12-26 · tidy 轴表与运行器留在 tidy.mjs 内收口，不拆新模块

- 背景：tidyOnWrite 与 cmdTidy 各排一遍瘦身轴，轴归属与门控知识散落两处；但轴实现与两个入口都在 tidy.mjs。
- 选项：A 新建独立模块放轴表与运行器 / B 在 tidy.mjs 内新增有序轴表 `TIDY_AXES`（含 `scopes` 登记适用入口）与 `runTidyAxes`，两个入口只选作用域与失败策略 / C 维持两处调用只补测试。
- 决定：B。轴 key 只在轴表登记一处（不再维护独立 select 清单），接力棒族门控与错误收集/抛出策略收进运行器；不改各轴实现、归档格式、CLI 外形与回显文案。
- 原因：tidy.mjs 已是轴实现与入口的共同拥有者，拆新模块只会新增依赖边；单文件内收口即可让新增一轴只改轴表一处。
- 出处：2026-12-26 架构深化卡 04 / 复审修复；实现 `tidy.mjs`；组 282。
  别名：瘦身轴、tidy 轴表、TIDY_AXES、runTidyAxes、tidy 轴运行器

### 2026-12-27 · 踩坑库独立功能五卡：坑放项目层，借鉴带来源拷贝，不建全局库

- 背景：用户提出把「踩坑记录」做成独立功能，参考 `D:\workSpace\cloudisle\docs\gpui-pitfalls.md`（34 条，症状 → 根因 → 正解 → 证据）沉淀新技术的坑并提供回顾；并让项目登记册记录主技术栈（如纯 Rust + GPUI、Java + Vue），使相似项目踩坑时可借鉴。现有入口只是日志「结论 / 踩坑」分区（一行一条、随日志沉淀），装不下四段式与证据、无法按技术/版本复核；`projects.md` 只有路径 / 定位 / 活跃，无技术栈，相似项目不可发现。Spec 与 01–05 五卡落 `.scratch/pitfalls/spec.md`。
- 选项：存储 A 全局坑库 / B 项目层 `.keep-memory/pitfalls/<tech>.md`（一技术一文件）并按登记册技术栈做跨项目只读列出 + 显式拷贝；登记册 A 不改 / B `projects.md` 扩第 7 列「技术栈」（由项目 INDEX「## 技术栈」`- 栈标签：` 投影，旧 6 列兼容）；沉淀 A `reflect` 自动写库 / B 只报告候选 `local/reflect/pending-pitfalls.md`，确认后 `pitfall add`；借鉴 A 共享文件 / B 拷贝带 `来源：<项目> <ID> @<日期>` 进当前项目、来源项目只读。
- 决定（用户 2026-12-26 拍板「坑放项目层」「项目登记册能登记主技术栈」「并进 spec 拆 01–05 卡并从卡 01 开工」，五卡依次 resolved）：存储 B；登记册 B；沉淀 B；借鉴 B。`kom pitfall add|list|show|check|import|brief|review|recheck|borrow` 九个子命令；项目 INDEX 的 `- 栈标签：` 投影到 `projects.md` 末列（`·` 分隔、去重、限 4 个）；`borrow` 只读列出共同标签内未收录有效坑，拷贝分配本项目新 ID 并保留四段原文与证据出处；`review` 按 30 天阈值复核并列「已废弃」与「上游已修复」；`recall` / `boot` 注入 `PITFALL` 与 `LIKE` 行；`search --scope pitfalls` 按整节条目检索；`reflect` 只报告待沉淀坑候选。
- 原因：坑依附于具体技术栈 / 版本 / 项目现场，全局库会丢失范围且跨项目所有权不清（与「没有取舍的事实不进 decisions」「坑在项目层」一致）；项目层随项目 git 走、证据可追溯，借鉴靠拷贝不共享文件，避免跨项目隐式耦合与抢对方锁；反射只报告候选沿用 2026-11-15 候选制纪律（语义判断归 agent / 用户，脚本只做确定性检测与机械动作），自动写四段式只会造噪。
- 影响：新增 `scripts/lib/pitfalls.mjs`（写侧与命令）、`scripts/lib/pitfalls-read.mjs`（只读解析 / 范围 / 复核 / 借鉴）、`scripts/lib/stack.mjs`（从 `registry-read.mjs` 拆出的技术栈标签解析）；`registry.mjs` 登记 7 列与 `isSevenColRow` 守护 `touchActivity`（旧 6 列劈列坏行不误写日期，落 `registerProject` 整行重建）；`reflect` 待沉淀坑候选与 metrics `pitfall` / `scanned.pitfall`（eval 同步输出扫描量行）；`recall` / `boot` 注入 `PITFALL` / `LIKE` 行（`PITFALL` 归摘要组、`LIKE` 归提醒组）；`search --scope pitfalls`；新增参数 `pitfall.reviewDays` 及 `recall.pitfall*` / `recall.borrow*` 等；`templates/*`、`docs/state-files.md`、`references/*`、`SKILL*`、`README*` 同步；自测新增组 283–287。复审修复（2026-12-27）：写侧密钥统一入口 `defense.screenSecretSegments`（`loops.mjs` / `pitfalls.mjs` 共用拒写与 `--redact`）、状态谓词与 `PITFALL_STATUS_RE` 单点、`commitPitfallFile` / `appendPitfallBlocks` / `screenFields` / `findRegistryRow` 收敛重复、`briefPitfalls` 空目标 0 命中（不列全库）、`injection.mjs` 分区修正、`reflect` 待沉淀坑写盘失败 `debugDegraded`、项目外 `import` 来源写规范化绝对路径、`review` 增「已废弃」分区、`borrowCandidates` 取消跨项目标题全局去重（只排除当前项目已收录）。
- 验证：`npm run check` 227/227；定向组 117 / 125 / 230 / 254 / 283 / 284 / 285 / 286 / 287 共 581 通过 / 0 失败（组 284 增劈列坏行回归、组 285 增注入分区回归）；全量 `npm test` 6894 通过 / 0 失败（258.5s，6 worker 并行，沙箱 `D:\Temp\kom-selftest-*`）；`kom build --check` 通过（137 交付物 · v0.1.11）。
- 锚点：.scratch/pitfalls/spec.md, scripts/lib/pitfalls.mjs, scripts/lib/pitfalls-read.mjs, scripts/lib/stack.mjs, scripts/lib/registry.mjs, scripts/lib/reflect-read-extra.mjs, scripts/lib/reflect-eval.mjs, scripts/lib/recall.mjs, scripts/lib/injection.mjs, scripts/selftests/groups-cr.mjs, scripts/selftests/groups-cs.mjs, scripts/selftests/groups-ct.mjs, scripts/selftests/groups-cu.mjs
- 出处：2026-12-26 对话「把踩坑记录做成独立功能…」「坑放项目层，项目登记册登记主技术栈…借借鉴」「并进 spec 并拆 01–05 卡…」→ 五卡实施；2026-12-27 复审修复（`@skill:pick-matt-pocock` → `/code-review` 两轴发现修复）。
  别名：踩坑库、pitfalls、技术踩坑库、踩坑记录独立功能、跨项目借鉴、pitfall add、pitfall brief、pitfall review、pitfall recheck、pitfall borrow、pitfall import、坑在项目层、不建全局坑库、技术栈列、栈标签、待沉淀坑候选、PITFALL 注入、LIKE 提示、项目踩坑库、五卡

### 2026-12-28 · SKILL 规范拍板项 S1–S7：首载写明影响、命令参考按族拆、声明 allowed-tools、只读子命令表

- 背景：2026-12-27 全仓审计列出 SKILL 规范符合性拍板项 S1–S7（首载自安装影响面 / `command-reference.md` 118KB / `allowed-tools` / `metadata.openclaw` / `SKILL.en.md` 定位 / 447 个参数键 / 只读模式按命令拒收纯读子模式）；用户 2026-12-28 拍板「按建议处理」。
- 选项：S1 保留并写明影响 vs 改提示执行；S2 按命令族拆 vs 维持单文件；S3 加 `allowed-tools` vs 不加；S5 维持发布仓文档 vs 补进 npm `files`；S7 声明式只读子命令表 vs 维持按命令；S4 / S6 保持只登记。
- 决定：S1 保留首载自安装并在 `SKILL.md` / `SKILL.en.md` 写明会写哪些文件（`~/.agents/skills/keep-one-memory`、编辑器指令文件、`settings.json` / `hooks.json` 钩子）；S2 拆为索引页 + 14 个 `references/command-reference-*.md` 族文件，自测统一 `readCommandReference()` 聚合读取；S3 增 `allowed-tools: Bash(node:*)`（规范为空格分隔字符串，模式内不能带空格）；S5 维持现状（发布仓文档，不补 npm `files`）；S7 `args.mjs` 声明 `READ_ONLY_COMMANDS` + `READ_ONLY_SUBMODES` 表，`kom.mjs` 只查表，放行 `reflect --list-dismissed|--list-learned`、`pref --approvals`、`build --check`、`install --dry-run`、`editors [list]` 等纯读子模式，`improve` 与 reflect 写 metrics 模式仍拒收；S4 `metadata.openclaw` 与 S6 参数键按建议只登记。
- 原因：S1 保留一键体验但让用户与 agent 能预判写入面；S2 让按命令查参数只加载对应族文件（原单文件 118KB 约 4 万 token）；S3 按规范取唯一能无空格表达的前缀模式放行 node 命令；S7 纯读子模式不该被只读模式误伤，而写 metrics 的命令不属于纯读。
- 出处：2026-12-28 用户「按建议处理」；排期 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md` §三 / §十；卡 `.scratch/archive/skill-spec-2026-12-28/issues/01-command-reference-split.md`、`02-readonly-subcommands.md`；实现 `SKILL.md`、`SKILL.en.md`、`references/command-reference*.md`、`scripts/lib/args.mjs`、`scripts/kom.mjs`、`scripts/selftest-harness.mjs`；组 28 / 34 / 102 / 104 / 229 等。
  别名：SKILL 规范拍板、S1–S7、command-reference 拆分、allowed-tools、只读子命令表、READ_ONLY_SUBMODES、首载自安装影响面
