# keep-one-memory · 记忆索引

> 本文件是新编辑器/新会话认识本项目的入口：打开即可信，过时立即改。
> 初始化日期：2026-11-15

## 一句话定位

跨编辑器/跨会话统一记忆技能（kom）：零依赖 Node 脚本 + Markdown 记忆文件，让任何代码编辑器里的 AI 助手共享同一份记忆，不依赖 MCP / 向量库 / 数据库。

## 技术栈

- 语言 / 运行时：Node.js ≥ 18（ESM，零 npm 依赖，package.json 仅作脚本入口与自测）
- 框架 / 关键依赖：无；全部能力在 `scripts/kom.mjs` 及 `scripts/lib/` 各模块
- 数据 / 基础设施：全局层 `~/.keep-one-memory/`（KOM_HOME 可改），项目层 `<项目根>/.keep-memory/`，随 git 分发

## 模块地图

| 路径 | 职责 |
|---|---|
| `scripts/kom.mjs` + `scripts/lib/` | 命令入口 + 各机制实现（每文件一职责） |
| `scripts/lib/reflect-read.mjs`、`reflect-read-extra.mjs` / `reflect.mjs` | 反思只读面（组 117 守护）/ 命令 facade（互斥路由与兼容导出） |
| `scripts/lib/reflect-project.mjs` / `reflect-eval.mjs` / `reflect-governance.mjs` | 项目扫描与 apply / eval+replay 质量度量 / 判噪学习与全局治理 |
| `scripts/lib/memory.mjs` / `memory-stats.mjs` / `loops.mjs` / `loops-rotate.mjs` | MEMVER·last-read·写者登记 / 体积统计 / 接力棒写侧 / 写入时机械转存 |
| `scripts/lib/pairwise.mjs` / `timeliness.mjs`、`cross.mjs`、`global-tidy.mjs` | 两两相似度内核（bench --pairwise）/ 全局时效·跨项目提名·全局瘦身 |
| `scripts/lib/hits.mjs`、`misses.mjs`、`engine.mjs` | 三本观测账：显式命中 / 漏检自动起账 / 引擎消费（local/ 不入库，判冷并入） |
| `scripts/lib/team.mjs` / `sync.mjs` | 团队最小面（冲突块 / owners / 协作卫生，只读不自动合并）/ 全局层同步体检（只读） |
| `scripts/selftest.mjs`、`scripts/selftest-harness.mjs`、`scripts/selftest-groups.mjs` / `scripts/selftests/` | 自测入口、夹具与注册表 / 分组用例（npm test 多 worker；开发仓专用，不随安装包） |
| `SKILL.md` / `SKILL.en.md` / `CHANGELOG.md` | 技能指令（frontmatter `metadata.version` 唯一版本源，中英同构）/ 逐版本历史 |
| `action.yml`、`templates/`、`references/`、`docs/agents/` | composite action / init 记忆模板 / 按需加载规则文档 / 仓库 issue 与领域约定 |
| `scripts/lib/deliverable.mjs`、`scripts/export-release.mjs`、`docs/release/` | 交付物白名单（`DEV_ONLY_PREFIXES` 排除开发设施，组 195 守护）/ 导出纯 SKILL 发布目录 / 发布流程文档与发布仓 CI 模板 |

## 常用命令

```bash
npm run check      # 语法检查
npm test           # 自测全量（含串行/四进程模式）
npm run doctor     # 部署体检

node scripts/kom.mjs recall                          # 开场读记忆
node scripts/kom.mjs log "<摘要>" --focus "<焦点>"    # 收尾落盘
node scripts/kom.mjs status [--cross]                # 健康度 / 时效 / 冷记忆 / 跨项目候选
node scripts/kom.mjs reflect [--apply|--eval|--global]  # 反思候选与质量度量
node scripts/kom.mjs tidy [--global]                 # 机械瘦身（只搬不删）
```

## 记忆导航

- [glossary.md](glossary.md) — 项目专有名词 / 黑话
- [decisions.md](decisions.md) — 历史决策（为什么这么做）
- [conventions.md](conventions.md) — 本项目必须遵守的约定
- [open-loops.md](open-loops.md) — 在途事项与下一步（**恢复上下文先看它**）
- [log/](log/) — 每日轨迹摘要

### 按问题找决策

<!-- kom:decisions-index:start -->
[decisions.md](decisions.md) 48 条活决策（自动派生；改 decisions 后 `kom tidy` 刷新，按主题搜比通读快）：

- 2026-12-28 · SKILL 规范拍板项 S1–S7：首载写明影响、命令参考按族拆、声明 allowed-tools、只读子命令表 — `kom search SKILL 规范拍板`（别名：SKILL 规范拍板、S1–S7、command-reference 拆分、allowed-tools、只读子命令表、READ_ONLY_SUBMODES、首载自安装影响面）
- 2026-12-27 · 暂存备份清扫阈值 10 分钟、清理失败走 stderr 提示（R2） — `kom search 暂存备份清扫`（别名：暂存备份清扫、staging 清扫阈值、旧副本清理提示、opts.removeTree）
- 2026-12-27 · 门闩接管 30 秒、锁文件失效 120 秒：两把尺分开（R4） — `kom search 门闩自愈`（别名：门闩自愈、GATE_STALE_MS、门闩 30 秒、锁门闩接管阈值）
- 2026-12-27 · KOM_DEBUG 显式判定：非空且不为 0 才开启（R3） — `kom search KOM_DEBUG 显式判定`（别名：KOM_DEBUG 显式判定、KOM_DEBUG=0、调试开关关闭）
- 2026-12-27 · 踩坑库独立功能五卡：坑放项目层，借鉴带来源拷贝，不建全局库 — `kom search 踩坑库`（别名：踩坑库、pitfalls、技术踩坑库、踩坑记录独立功能、跨项目借鉴、pitfall add、pitfall brief、pitfall review、pitfall recheck、pitfall borrow、pitfall import、坑在项目层、不建全局坑库、技术栈列、栈标签、待沉淀坑候选、PITFALL 注入、LIKE 提示、项目踩坑库、五卡）
- 2026-12-26 · 架构深化只做有触发条件的候选，先 C1 → C3 → C6 — `kom search 架构深化`（别名：架构深化、深化候选、C1/C3/C6、挂起触发条件、arch-deepening）
- 2026-12-26 · 目标安全判定单点放 target-safety，错误口径留调用方 — `kom search 目标安全判定`（别名：目标安全判定、覆盖目标分类、target-safety、classifyOverwriteTarget、路径身份）
- 2026-12-26 · tidy 轴表与运行器留在 tidy.mjs 内收口，不拆新模块 — `kom search 瘦身轴`（别名：瘦身轴、tidy 轴表、TIDY_AXES、runTidyAxes、tidy 轴运行器）
- 2026-12-24 · 代批可见行加「已过目」确认：认可后不再重复提醒 — `kom search 代批过目确认`（别名：代批过目确认、pref --ack、pref-acks、已过目不再提示、代批提醒消音）
- 2026-12-22 · 缺陷排期拍板：阶段一二开工，A1 选 tidy 移出 action，A2/A5/O-05 不立项 — `kom search 2026-12-22 缺陷排期拍板`（别名：2026-12-22 缺陷排期拍板、A1 tidy 移出 action、A2 不立项、A5 不拆、O-01 收口文档、O-05 增量规则、cli-spec 增量）
- 2026-12-20 · 工具流记忆：拆成 工具链/技能偏好/工具流 三概念，v1 走最小零代码落地 — `kom search 工具流记忆`（别名：工具流记忆、技能偏好、workflow 记忆、常用 skill 记忆、常用工具记忆、三概念拆分、最小零代码、工具流最小落地）
- 2026-12-20 · 会话交接与过程上下文三卡：handoff 只给指针、最近一篇多给结论、决策可见性 A+B 同做 — `kom search 会话交接`（别名：会话交接、handoff 阶段 1、recall 结论放宽、最近决策注入、按问题找决策、决策索引派生、过程上下文）
- 2026-12-19 · 语义召回离线对照结论：三条重开条件未同时满足，维持向量冻结与检索零变化 — `kom search 语义召回对照`（别名：语义召回对照、paraphrase-28 对照、三条重开条件、向量冻结维持、ngram 实验、embed 未运行、检索零变化）
- 2026-12-19 · 缺口优化范围拍板：自用优先，A 召回实验 / B 自动整理 / F 上手与度量，其余冻结或观察 — `kom search 缺口优化`（别名：缺口优化、kom-optimization、派生缓存实验、自动整理触发、收尾写入触发机械瘦身、上手瘦身、度量外部可复现、Q1-Q9 拍板）
- 2026-12-19 · 偏好审批加对话内确认通道并加固：代批可撤销、可见、有门槛 — `kom search 偏好代批`（别名：偏好代批、对话确认通道、pref --confirm、pref --revoke、代批可见行、代批门槛、S1 部分废弃）
- 2026-12-19 · 版本流程改为 Keep a Changelog 未发布段：不再逐提交升 patch — `kom search 未发布段`（别名：未发布段、Keep a Changelog、发版才升版本、已发布只读、版本流程）
- 2026-12-19 · 真实使用复审四项拍板：只出报告、快照写入时转存、写前对账按改写范围、偏好加对话内确认 — `kom search 使用复审`（别名：使用复审、kom-usage-review、快照写入时转存、写前对账收窄、按改写范围对账、偏好对话内确认、仅出报告）
- 2026-12-13 · 外围命令与治理面全部保留；交付物只排除 bench / bloat — `kom search 外围命令保留`（别名：外围命令保留、console 保留、治理面不降级、bench/bloat 排除、scale/pairwise 不可排除、O-03 撤销、O-04 撤销）
- 2026-12-03 · 发布走独立发布仓：交付物白名单收窄 + 导出脚本，开发设施不进安装包 — `kom search 发布仓`（别名：发布仓、export-release、交付物白名单、DEV_ONLY_PREFIXES、组 195、纯 SKILL、开发设施不进安装包）
- 2026-12-03 · 发 GitHub 前选 MIT 并补齐仓库元数据，npm 发布仍暂缓 — `kom search MIT`（别名：MIT、LICENSE、.mailmap、署名归一、发 GitHub、push protection、@v1 改 @sha）
- 2026-12-02 · 配置双文件提交用本地 journal 恢复，项目外记忆层 fail closed — `kom search 配置 journal`（别名：配置 journal、调参事务、CR-002、CR-005、CR-003、项目外记忆层、fail closed、realpath 边界）
- 2026-12-02 · 技能拷贝用暂存换入保留旧副本，不用先删后铺 — `kom search 暂存换入`（别名：暂存换入、拷贝事务、旧副本保留、CR-001、CR-004、CR-007、assertSkillCopyTarget）
- 2026-11-26 · P1/P2 修复先收敛共享写侧原语，reflect 巨模块拆分另立 — `kom search P1/P2 修复`（别名：P1/P2 修复、JSONL 单点、归档 pending、recall 纯读渲染、宿主事务、reflect 拆分另立、写者登记收敛）
- 2026-11-25 · 架构守卫按族表驱动，完整 search id 直接往返 — `kom search R1`（别名：R1、ARCH-1、ARCH-2、表驱动源码守卫、非零采集、完整 search id、ADR 往返、appendTuning 函数级锁）
- 2026-11-25 · 登记册生命周期按现场派生，跨项目分母只收标记块内活跃行 — `kom search RT-6`（别名：RT-6、登记册生命周期、活跃分母、路径缺失、存在未初始化、已归档标记、forget dry-run、块外行）
- 2026-11-25 · 观测故障独立记健康账，坏行按当前快照、不可读单列 — `kom search RT-5`（别名：RT-5、观测健康、health.jsonl、跳写与写失败分流、当前坏行快照、不可读单列）
- 2026-11-25 · 宿主运行回执从会话证据派生，健康态按最近一场对齐 — `kom search RT-3`（别名：RT-3、宿主运行回执、不另起回执账、按会话对齐、未知回执、DSH 只读、boot entry）
- 2026-11-25 · 妙手采用稳定规则入口＋账号级技能＋App Extension 会话钩子 — `kom search 妙手接入`（别名：妙手接入、美团妙手、miaoshou、chat.before、chat.after、kom.keep-one-memory、账号级技能、App Extension 钩子）
- 2026-11-24 · 注入预算按最终渲染载荷执行，超限只压摘要与提醒 — `kom search RT-1`（别名：RT-1、实际注入载荷、最终渲染计量、只压摘要与提醒、JSON 包装单列）
- 2026-11-24 · 本地部署控制台采用回环服务 + 适配器投影，不设第二配置事实源 — `kom search kom console`（别名：kom console、回环控制台、不设第二事实源、适配器投影、计划哈希、console-backup）
- 2026-11-24 · DSH 钩子采用安装＋挂载＋绝对路径门禁，技能根接受公共 Agent 回退 — `kom search DSH 钩子门禁`（别名：DSH 钩子门禁、DSH 插件挂载、KOM_DSH_PROFILE、kom-hooks.json、DSH 技能双根、公共 Agent 技能回退）
- 2026-11-21 · P5 扩展耦合方案成文不实现：建议选项一，共同代价是扩展命中压过 A 部分命中 — `kom search P5 方案`（别名：P5 方案、扩展耦合、LOW_HIT_MIN、strictHits、扩展压过部分命中）
- 2026-11-21 · P7 严格 AND 度量通道：searchStrict 单点三闸全关，修掉扩展轮漂移漏洞 — `kom search P7 通道`（别名：P7 通道、searchStrict、严格 AND 度量、扩展轮漂移、度量口径单点）
- 2026-11-21 · P6 实测出局方案 A：候选面撞 BM25 尾部降级，代价是排序截断不是耗时 — `kom search P6 出局`（别名：P6 出局、候选膨胀、bench --bloat、尾部降级、minCovOverride、一放宽就撞降级）
- 2026-11-21 · 漏检账本自动起账：search 零命中机械落账，期望留给裁决，不双计不冒充 — `kom search 自动起账`（别名：自动起账、misses.jsonl、漏检自动记账、待裁决、P1 起账、零命中落账）
- 2026-11-20 · 过程靠 log 的「结论/踩坑」进开场摘要 + 焦点行依据指针，不新开轨迹层 — `kom search 过程进开场`（别名：过程进开场、LESSON 摘要、依据指针、不新开轨迹层、只交结果不算收尾）
- 2026-11-20 · paraphrase 题集扩容到 28：新文件名 + 旧集冻结，未裁决的零命中不入集 — `kom search paraphrase 扩容`（别名：paraphrase 扩容、题集 28、旧集冻结、未裁决不入集、负例口径）
- 2026-11-20 · decisions.md 的冷信号用 INDEX 检索入口化解，不改冷判据 — `kom search decisions 冷`（别名：decisions 冷、INDEX 检索入口、冷信号不改判据、并条、NON_KNOWLEDGE）
- 2026-11-20 · 引擎侧消费单独立账（engine.jsonl），与显式命中分列 — `kom search 引擎消费`（别名：引擎消费、engine.jsonl、glossary-expand、usedAlts、冷记忆代理失真）
- 2026-11-20 · 冷记忆排除归档/声明类，别名存量回填（例外于「不回填历史条目」） — `kom search 冷记忆误报`（别名：冷记忆误报、NON_KNOWLEDGE、别名回填、usedAuto 不进冷判定、CR-12）
- 2026-11-20 · Kimi 接入三步：hook 走 TOML 块级增删 → 补跨工具通用入口 → 技能目录手工 junction — `kom search kimi-code hook`（别名：kimi-code hook、TOML 块级增删、config.toml hooks、~/.agents、通用入口、跨工具指令、agents 回退、Daimon 技能根、mklink 技能目录、skillDirs 短路）
- 2026-11-18 · P2-1 先做「不依赖发布」的部分，npm 发布暂缓 — `kom search npm publish`（别名：npm publish、暂不发布、分发门槛、P2-1 发布）
- 2026-11-18 · 不装每请求（Stop）钩子，先观察未收尾率再决定窄形态 — `kom search 每请求钩子`（别名：每请求钩子、Stop hook、未收尾率、窄形态提醒）
- 2026-11-18 · F-21 启用指纹归一化，接受一次性 lastver 失效 — `kom search CRLF 指纹`（别名：CRLF 指纹、归一化哈希、lastver 失效、autocrlf）
- 2026-11-18 · F-25 已收录口径＝术语名＋别名，定义正文不算 — `kom search 术语判重`（别名：术语判重、别名判重、缺词误抑制、glossary 子串）
- 2026-11-15 · 深度反思采用"候选制"双层架构 — `kom search 反思双层`（别名：反思双层、候选制、reflect 候选、语义候选）
- 2026-11-15 · MCP / 向量 / sqlite 维持不引入（2026-11-20 复议后重开条件改为 M1 / M2） — `kom search 三项基建`（别名：三项基建、重开条件、不引入向量、不引入 sqlite、MCP 复议、M1 M2、C1 作废、外接插件）
- 2026-11-15 · reflect 补词只登记不撰写 — `kom search 待补定义`（别名：待补定义、补词登记、reflect --words）
<!-- kom:decisions-index:end -->

## 排期与选型文档

历史细节与「已落地到哪一版」看 [CHANGELOG.md](../CHANGELOG.md)；这里只留导航与结论。

- [检索与任务上下文排期](../docs/plan/2026-11-12-memory-retrieval-roadmap.md) — P0 完成，P1 未启动
- [选型复议：MCP/向量/sqlite](../docs/plan/2026-11-15-memory-vision-vs-infra-review.md) — 维持不引入 + 重开条件
- [全局记忆与自我反思进化](../docs/plan/2026-11-15-global-memory-self-improvement.md) / [设计层缺陷分析](../docs/plan/2026-11-15-design-gap-analysis.md) / [自我反省能力评审](../docs/plan/2026-11-15-self-reflection-capability-review.md) — 缺口、升级方向、M0–M10（§13 拍板）
- [召回质量设计](../docs/plan/2026-11-18-recall-quality-design.md) — 别名纪律 + 零命中降级；向量重开判据 §二
- [会话交接摘要设计](../docs/plan/2026-11-18-session-handoff-design.md) — 阶段 1 已实现（`kom handoff new|check` + 开场指针）；阶段 2 未立项
- [MCP 外接插件复议](../docs/plan/2026-11-20-mcp-integration-recheck.md) — 维持不接；C1 作废改 M1/M2
- [方案 A 前置清单](../docs/plan/2026-11-20-option-a-preconditions.md) — A 已 P6 出局；P5/P7 收口、P1 起账已通，重开冻结
- [P6 候选膨胀](../docs/plan/2026-11-21-p6-candidate-bloat-report.md) / [P7 严格通道](../docs/plan/2026-11-21-p7-strict-and-channel.md) / [P5 扩展耦合](../docs/plan/2026-11-21-p5-glossary-expansion-coupling.md) — A 出局证据 + 度量口径 + 耦合方案
- [全仓审计复审与缺陷排期](../docs/plan/2026-12-27-audit-defect-remediation-roadmap.md) — `.scratch/archive/defect-remediation-2026-12-27` 11 卡全部 resolved 并归档（R1–R11 含复审修复）；复审跟进 `.scratch/archive/review-remediation-2026-12-28` 卡 01 ✅ resolved（导出 fail-closed / 清扫失败可见 / 门闩 30 秒口径；未提交待验收）；SKILL 规范拍板项 S1–S7 已处理（S1 首载写明影响 / S2 命令参考按族拆 / S3 `allowed-tools` / S7 只读子命令表 落地并归档 `.scratch/archive/skill-spec-2026-12-28`，S4 / S6 只登记，S5 维持现状；未提交待验收）；`recall`/`search`/`tidy`/`reflect*`/`prefs`/`capture`/`markdown`/`loops`/`pitfalls` 主体已于 2026-12-28 补做只读审计，见 [未审模块只读审计](../docs/plan/2026-12-28-unaudited-modules-audit.md)（A1 缺词大小写分桶 / A2 review 过度对账 / A3 DAY_MS 回潮 / A4 localeCompare / A5 TOCTOU）；Q1–Q3 全部选择「立卡修复」，五卡已 resolved，见 [审计修复卡片](../.scratch/unaudited-audit-remediation-2026-12-28/spec.md)（未提交待验收）
- 已收口排期与审计：[深度审计](../.scratch/archive/2026-11-15-00-deep-audit.md) · [运行时可信度修复排期](../.scratch/archive/2026-11-24-00-runtime-trust-remediation-backlog.md) · [0.0.84 复审缺陷修复排期](../.scratch/archive/2026-11-26-00-review-remediation-backlog.md) · [0.0.92 实际使用缺陷修复排期](../.scratch/archive/2026-11-27-00-kom-defect-remediation.md) · [过度设计整改排期](../docs/plan/2026-12-13-overdesign-remediation-roadmap.md) — 均已收口，细节见各归档原文/排期文档；历史见 CHANGELOG
