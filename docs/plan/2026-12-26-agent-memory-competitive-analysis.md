# Agent 记忆赛道对比与 keep-one-memory 借鉴方向（2026-12-26）

- 分析基线：keep-one-memory v0.1.11（HEAD `ce3fcb2`）；33 个顶层子命令（`scripts/kom.mjs` 的 `case` 33 处）；`scripts/lib/` 100 个文件 21,248 行；`scripts/selftests/` 93 个文件 23,396 行（本机 2026-12-26 统计）。
- 性质：分析档，只出对比、借鉴点与优先级建议；不改代码、不升版本、不提交，落地另行立项。
- 对标窗口：2026-12 公开资料（GitHub 仓库页 / README / 第三方盘点）。star 数代表热度且时刻变化，仅作量级参考。
- 与 [2026-11-17 竞品分析](./2026-11-17-competitive-analysis.md) 的关系：11-17 的 P0/P1 大多已落地（capture、bench、归一化 + BM25、时间有效性、`kom ui`、规模压测，见 CHANGELOG 0.0.x–0.1.11）。本篇不重做八维评分，只回答三个问题：11-17 之后赛道变了什么、kom 哪些缺口仍在、下一轮值得抄什么与不抄什么。

## 〇、口径先说清

| 类别 | 来源 | 可信度 | 本篇用法 |
|---|---|---|---|
| 本项目事实 | 当前工作区代码与文档现读、本机统计 | 高（可复算） | 直接下结论 |
| 竞品能力事实 | 官方 README / 文档 / 代码导读 / 第三方评测 | 中高（可能滞后） | 只描述机制有无与形状 |
| 竞品效果数字 | 厂商自报 benchmark / 第三方转述 | 低—中（口径不可比） | 只作量级参照，不排名、不横比 |

- **benchmark 不横比**：LoCoMo / LongMemEval 是端到端答题分，BEAM 是 1M/10M 规模分，kom 的 `bench` 是检索 R@5/MRR@5，`bench-continuity` 是注入锚点命中率——四类指标测的不是同一件事；且多数厂商分数来自托管平台而非开源 SDK（mem0 自己声明了这一点）。
- **star 不证明质量**：同日抓取与第三方盘点的数字口径可能不同（如 TencentDB-Agent-Memory 有 22k+ 与 31.2k 两种说法）；本篇只用它标注「热度档位」。
- **「借鉴」的翻译原则**：热门系统的智能大多来自「模型抽取 / 后台 LLM 整理」；kom 的边界是脚本零模型、确定性、可审计。因此所有借点都要翻译成 kom 的语言——**模型在宿主里（agent 负责语义），脚本只做确定性底座（候选、证据、校验、账本）**。

## 一、结论先行

1. **赛道验证了 kom 的事实源选择，也把「派生层」做成了标配。** 2026 下半年「Markdown/纯文件是事实源」的阵营在扩大（memsearch、Tigerless agent-memory、Basic Memory、Letta Code 的 MemFS、Claude Code auto memory），其中 memsearch（Markdown + Milvus 影子索引）与 Tigerless（每记忆一 Markdown 文件 + SQLite 可重建索引）把「可重建的派生层」做成了卖点。kom 是其中治理最重、依赖最轻的一支（无索引也能工作、写入有锁与对账）；但同流派的新项目已把「影子索引、后台整理、记忆→技能」做成卖点，kom 不能只靠「不引入派生层」作为差异化，差异化应落在**写入治理 + 可审计 + 确定性**。
2. **竞争重心已从「存取」移到「巩固（consolidation）与学习」。** Hindsight 把事实聚成带证据计数的 observations 与预计算的 mental models/pages；Mem0 有 Dream 后台归并（superseded 指针）；Letta 有 `/sleeptime` dreaming；memsearch 后台维护 PROJECT.md/USER.md；Tigerless 有 `mem sleep` 提案制巩固；claude-mem 由观察者模型压缩每场会话。kom 的 `reflect`/`improve`/`tidy` 是这条线上唯一「零模型、候选制」的版本，但只停在「检测问题」，缺「把重复证据聚成结论（证据计数）、把结论变成可复查活页」的中间层。
3. **召回差距仍在（paraphrase-28 R@5 0/20），但解法不是「上不上向量」二选一。** 头部普遍是混合检索（语义 + BM25 + 实体/图 + 时间窗，RRF 融合 + 重排）加渐进披露。kom 可以先借三件零模型的事：**索引 → 展开 → 时间线**的检索交互、**条目链接/反向引用**（Markdown 版图扩展）、**写入时别名与证据计数**；向量仍按三条重开条件冻结，但可以预写「可删影子索引」的边界设计（memsearch/Tigerless 已给出同构先例）。
4. **最大结构性缺口仍是写侧，而且具体到代码行：`capture` 的证据只看记忆目录。** `capture.mjs` 的 dirty files / commits 都限定在 `memDir`（`git status -- … -- <memDir>`、`git log … -- <memDir>`）。结果是：**会话只改代码、一条记忆没写 → 证据为 0，断链静默**。11-17 的 P0-1 只兜住了「写了记忆但没写日志」，没兜住「干了活完全没写记忆」。竞品的共同点是「先把原始事件存档，再蒸馏」（evidence-before-belief / zero-LLM capture），kom 最该借的就是这一条，而且可以只存路径/提交/计数、不存正文，保持本地与隐私边界。
5. **信任与安全是新的分水岭。** 头部开始做双时态（Graphiti 的 valid time / transaction time、Tigerless 的 valid_from/invalid_at）、证据计数、拒绝值墓碑（rejected-value tombstone）、信任状态机（candidate/verified/rejected/stale）、写入前密钥扫描（Hindsight Memory Defense，45 模式脱敏/阻断）、注入数据围栏。kom 有零散标记（`[待确认]`/`[待验证]`/`[已验证]`/`[已废弃 → 见 X]`/`@起..止`/`supersedes:`/`[verify: …]`）、铁律 9，以及 recall/boot 已有的 `<kom-memory-data>` JSON 数据区（`injection.mjs:11-19`），但**没有统一状态机、没有写侧密钥扫描**（`harvest` 只在采集候选区脱敏，`handoff check` 只是事后检查）；读侧数据帧也漏了 `DECISION` 标题行（`recall.mjs:569-577` 裸混排）与 `search` 输出，且帧语义未写进 references。共享仓库记忆场景下这是真实风险，改动却很小。
6. **程序性记忆（记忆 → 技能）是 2026 下半年的新增量。** memsearch 的 Skills from Memory、TencentDB-Agent-Memory 的 Skill 资产（版本/触发/步骤/验证 + 审核流）、Letta 的 skill learning、Hindsight 的 Pages，都在把「重复验证过的工作流」沉淀成可复用技能。kom 在 0.1.8 已有「技能偏好 / 工具流」文本条目（`toolchain.md`，条目带 `触发：` 标签，recall 命中给一句提示），但不可验证、不可导出成 `SKILL.md` 工件，闭环只走了一半。
7. **分发与生态差距在扩大，但按既有拍板保持克制。** mem0 同时带四套插件清单（`.claude-plugin` / `.codex-plugin` / `.cursor-plugin` / `.kimi-plugin`）与两类 Agent Skills；memsearch 覆盖 8 个平台；Hindsight 有 60+ 集成、MCP、docs skill；Basic Memory 出多宿主包；Cognee 有 CogX 导入格式。按 2026-12-19「自用优先、npm/MCP/sqlite 冻结」的拍板，这些不升 P0；只把**零阻碍小件**（互操作导出/导入、SKILL 层窄触发拆分、质量白皮书页）留作候选，npm/MCP/云不动。
8. **最值得抄的五个模式**：证据前置（先存档后蒸馏）、渐进披露（索引→展开→时间线）、证据计数与取代链（observations/supersedes）、信任状态机 + 拒绝值墓碑、派生「活页」（mental models/pages 的确定性版）。**最不该抄的五个做法**：LLM 抽取写入、按访问量自动遗忘、向量/图为事实源、全量工具调用捕获 + LLM 压缩、多租户平台化（详见 §6.1）。

## 二、kom 现状快照

### 2.1 已经稀缺、不要为了抄而丢掉的能力

| 能力 | 现状（证据） | 为什么稀缺 |
|---|---|---|
| Markdown + git 为唯一事实源，无派生索引也能完整工作 | `references/memory-architecture.md`；MEMVER 只计共享工作状态（:52-53），归档/local 不计 | 头部里同为 Markdown 事实源的 Basic Memory / memsearch / Tigerless 都依赖 SQLite/Milvus 索引才能检索；kom 删掉所有缓存仍是完整系统 |
| 写入治理闭环 | 写锁 + last-read/MEMVER 对账 + 按改写范围切片 + 原子替换 + 写者登记（memory-architecture.md:49-58、:94-136） | 竞品普遍「抽出什么写什么」；没有第二家能回答「这条记忆谁在何时改的、为什么改」 |
| 指令通道 / 数据通道分离 + 双通道兜底 | `wire` 指针块 + 内联偏好（最多 5 条，`kom-inline-ver` 对账）；`recall` 预算化注入 | 竞品多把偏好与数据混在一个 store；kom 不依赖模型愿意调工具，只要宿主读指令文件 |
| 确定性上下文预算与机械瘦身 | `config.defaults.json` 的 `budget.*` 单点；batonDigestKB 4KB / logInjectKB 8KB / loopsHardKB 14KB；写入时全轴机械瘦身（只搬不删） | 竞品多是全量注入 + 硬截断，或全自动捕获 + 事后 LLM 压缩，没有可调预算 |
| 候选制反思 + 证据键提案 | `reflect`（重复/老化/缺词/漏报重放/判噪/冷条目/断言冒烟）；`improve` 每条提案必须带证据键 | 竞品的 consolidation 是自动生效（或靠 LLM 判断）；kom 的唯一「自动」是有界机械瘦身，其余留人/agent 确认 |
| 零依赖 / 零网络 / 零常驻 + 可只读 | Node ≥ 18，无第三方依赖；`KOM_READ_ONLY=1`；`harvest` 脱敏；无任何出网代码 | Hindsight/Mem0/Graphiti/Cognee 都需服务与模型；claude-mem 要 Bun + worker + 云观察者试用 |
| 独有的评测资产 | `docs/quality` 质量闸 + seed-300 / norm-12 / paraphrase-28 + `bench-continuity`（锚点式任务连续性，不判 LLM） | 竞品主测检索/答题；把「新会话读到开场注入后能否接上中断任务」单独做成无 LLM 判分基准的少见 |

### 2.2 11-17 建议核销（只列结论）

| 11-17 项 | 现状 |
|---|---|
| P0-1 capture 收尾兜底 | 已落地，但证据面只到记忆目录（见 §2.3 缺口 1） |
| P0-2 召回评测外部化 | 已落地：`bench --from` / `bench-convert` / 各 baseline / `docs/quality/README.md` 外部复现说明 |
| P0-3 归一化 + BM25 | 已落地：`normalize.mjs` / `bm25.mjs` / `tokenize.mjs`；norm-12 基线 0.125 → 1.0 |
| P1-1 时间有效性 | 已落地：`@起..止`、`supersedes:` 声明对账、`search --as-of`、已过期降权 |
| P1-2 记忆可视化 | 已落地：`kom ui`（静态单页）+ `kom console`（回环部署控制台，保留） |
| P1-3 规模实测 | 已落地：1k/5k/20k 热读 p95 ≈ 115–134ms、MEMVER 笔 ≈ 10–11ms @20k，未触发索引 |
| C1/MCP、C2/语义索引、P2-1 分发、P2-2 团队 | 按 11-20 / 12-19 复议冻结或只做零阻碍项：MIT 已加、发布仓已建、npm 暂缓；MCP/sqlite 冻结；向量只开离线实验（`semantic-bench.mjs`） |

### 2.3 当前四个结构缺口

1. **写侧证据面太窄（最高优先）**：`capture.mjs:3-5` 的注释与实现都把证据限定为「共享记忆变更 + 触及 memDir 的提交 + focus/next」；`dirtyFiles` 的 `git status --porcelain -- <memDir>`（:83）与 `todayCommits` 的 `git log … -- <memDir>`（:142）不会看到仓库代码改动。「干完活忘了写记忆」的会话没有任何机械痕迹。
2. **信任与安全覆盖不全**：状态标记分散且不统一进入检索输出（`search.mjs:676-679` 只分 已废弃/已过期/未生效/当前）；读侧 recall/boot 已有 `<kom-memory-data>` JSON 数据区（`injection.mjs:11-19`），但 `DECISION` 标题行仍裸混排（`recall.mjs:569-577`）、`search` 输出未包、帧语义未写进 references，也没有指令样片段标注；写侧 `log`/`focus`/`pref`/`handoff new` 没有密钥扫描（仅 `harvest.mjs:51-87` 脱敏候选区、`handoff check` 事后检查）；合并/提升类候选被否后无账，下一轮可复现。
3. **召回交互停在「一次性片段」**：`args.mjs` 里 `search` 的开关只有 `scope/since/until/as-of` + `--all`；没有按 id 展开全文、没有邻接/时间线、没有紧凑索引模式；条目之间没有链接（只有 INDEX 的「关联层」文件级 related）；低命中只走 glossary 词面扩展（每词 ≤4 备选、<3 条触发、不递归）。
4. **巩固层缺「证据 → 结论 → 活页」的中间形态**：重复结论的 `reflect --apply` 只把旧条目标 `[已废弃]`，保留最新，没有「单条结论 + 佐证计数」；`supersedes:` 与实际 `[已废弃 → 见 X]` 文本没有机器可跟随的指针字段；`INDEX.md` 现状靠手写，`decisions-index` 是唯一派生块；没有面向人/无 hook 宿主的「现状一页纸」。

## 三、2026-12 赛道地图

> star 为 2026-12-26 抓取的 GitHub 页面值，或 2026-11-28 第三方盘点（CSDN）/ 12-08 腾讯云社区文章值，口径不一，只看量级。

| 项目（热度档位，许可） | 形态 / 定位 | 记忆单元与事实源 | 写入 / 巩固 | 检索 | 对 kom 最值得借鉴的一点 |
|---|---|---|---|---|---|
| **claude-mem**（≈120k★，Apache-2.0） | 编码 Agent 伴生插件：19 宿主、生命周期钩子 + 本地 worker（:37777）+ Web 查看器 | SQLite（FTS5）+ Chroma；会话 / 观察 / 摘要；原始事件留在本地 | 钩子全自动捕获工具调用，观察者模型压缩为结构化观察与会话摘要 | 三层渐进披露：search（50–100 tok/条索引）→ timeline（前后文）→ get_observations（500–1000 tok 全文）；MCP + skill 双通道 | 渐进披露与观察条目的引用 ID；10 个 sibling skills 的分工式打包 |
| **Hindsight**（76.4k★，MIT；原 vectorize-io） | 记忆平台：server / SDK / MCP / 60+ 集成 / coding-agents 集成 | PostgreSQL（pg0 嵌入式）：world facts / experiences / **observations**（带证据引用与 proof count 的信念）/ **mental models & pages**（预计算活页） | `retain` 抽取 → 后台 observations 归并（加强/削弱而非覆盖）→ pages 后台重写；0.8B 决策模型 / 114M 重排 / 112M 嵌入可本地跑 | 4 路并行：语义 + BM25 + 图 + 时间窗 → RRF → cross-encoder 重排 → token 预算；`reflect` 深度推理；**Memory Defense** 45 模式写入前脱敏/阻断；bank 级隔离 | observations 的证据计数与「活页」形态；写入侧密钥防御；coding agents 按仓库自动建 bank + 架构/约定/在途三张 curated page |
| **Mem0**（71.0k★，Apache-2.0） | 记忆层 SDK / 托管云 / CLI / Agent Skills | 向量库（+ 可选图）+ history DB；user / session / agent / org 多作用域 | 2026-04 新算法：**单次 ADD-only 抽取**、agent 生成事实一等公民、实体链接；Dream 后台归并（第三方评测：按项目每周、superseded 指针、摘要综合；Pro 档） | 语义 + BM25 + 实体匹配并行融合 + 时序推理；top_200 检索预算 | ADD-only + 取代指针 + 多信号融合；Agent Skills 的「常驻参考技能 / 按需流水线技能」两分法 |
| **Graphiti / Zep**（33.2k★，Apache-2.0 / 商业云） | 时序知识图谱引擎 / 托管上下文服务 | 图库（Neo4j / FalkorDB / Neptune）：episode + 实体边 + 社区子图；**双时态**（valid time / transaction time） | LLM 抽取 episode 建图；新事实使旧边失效（打 invalid_at）而不抹除 | 向量 + BM25 + 图距离重排；无需 LLM 摘要的亚秒子图 | 双时态与「失效边保留」：显式支持「当时为真」与「现在为真」两种问法 |
| **Letta / Letta Code**（25.6k★ / 4.1k★，Apache-2.0） | 有状态 Agent 运行时（MemGPT 后继） | **MemFS**：git 跟踪的 Markdown 记忆块、skills、messages；每次编辑可回溯、可同步 GitHub | Agent 自编辑 + `/sleeptime` dreaming + skill learning + 子代理 | 消息搜索 + 记忆块注入 + `/palace` 查看 | 记忆即 git 仓库（可版本化、可迁移）；Agent 把技能与提示词也当记忆来改写 |
| **Basic Memory**（4k+★，AGPL-3.0） | Markdown + SQLite + MCP 双向知识库（有云版与 Teams） | 每文件一个 Entity：`## Observations`（`[category] 内容 #tag`）+ `## Relations`（`rel [[Target]]`）+ frontmatter | 人机双写，sync 双向同步；schema infer/validate/diff；多宿主插件与 skills | 关键词 + 语义混合 + 可选 FastEmbed 重排；`build_context` 沿 `[[链接]]` 遍历图；MCP 工具带行为注解 | 条目级结构化语法（observations/relations）+ 链接图遍历 + MCP 工具注解的渐进发现 |
| **Tigerless agent-memory**（≈4.3k★，MIT） | 本地记忆运行时：3 宿主 hooks + `mem` CLI + 9 工具 MCP + 技能 | 每记忆一 Markdown 文件（`type/group/name.md`，含 abstract / valid_from / invalid_at / superseded_by / weight / provenance）+ SQLite 可重建索引 + 会话 archive | 边界钩子（Stop / SessionEnd / PreCompact）存档原文增量 → 宿主 CLI 蒸馏为 JSON 操作 → core 按 **reconcile sheet** 校验后落盘；`mem sleep` 提案制巩固（usage 权重，删除有上限） | BM25（abstract 加权 ×2）+ 可选向量，`relevance × weight × recency`；`--as-of` 双时态；返回路径与摘要而非全文 | **「模型只出 JSON、确定性代码落盘」** + reconcile 限权（更新/替代只能命中已展示过的记忆）+ 有效性区间 + provenance 指针 |
| **memsearch**（3.1k★，MIT） | 跨 8 平台插件 / CLI / Python API | **Markdown 是事实源 + Milvus 是影子索引**（derived, rebuildable）；`.memsearch/memory/` 日报 + PROJECT.md / USER.md | 完成轮次由宿主模型摘要落 Markdown；可选后台维护 PROJECT.md（在途/决策/风险/下一步）与 USER.md（偏好/风格）；**Skills from Memory** 把重复工作流蒸馏为可安装 SKILL.md（默认关） | 3 层：search → expand → transcript；dense + BM25 + RRF；SHA-256 内容哈希跳过未变，file watcher 实时同步 | 影子索引的工程细节（内容哈希/跳过未变/可重建）+ 记忆→技能的程序性记忆层 |
| **TencentDB-Agent-Memory**（22k+～31k★，MIT，口径不一） | 团队级记忆中枢：Proxy 零代码接入 + 面板 | 四类资产：Chat Memory（L0 对话→L1 原子→L2 场景→L3 画像）、**Skill**（版本/触发/步骤/验证）、LLM-Wiki、CodeGraph | 异步分层蒸馏；Skill 有审核流（private→reviewed→team）与按角色装配；团队 ACL（private/team/restricted） | BM25 + 向量 + RRF，**条目数 / 字符预算 / 超时三重硬约束** | 记忆资产分类与「Skill 资产」治理；预算硬约束；团队权限模型（kom 暂不立项，作观察） |
| **Supermemory**（31.9k★，MIT） | 记忆 + RAG + 用户画像一体化引擎（可本地单二进制） | 记忆 + 文档 RAG + 静态/动态双态画像（~50ms 直出） | 自动抽取事实、时序变更、矛盾消解、临时信息过期 | hybrid（记忆 + 知识库同查） | MemoryBench 开源评测框架；画像分「长期静态 / 近期动态」（kom 的 profile 可借鉴分层） |
| **宿主内置**（Claude Code auto memory、Anthropic memory tool `/memories`、Codex memories） | 宿主自带，零安装 | `MEMORY.md` + 主题文件 / `/memories` 目录 / Codex 主目录 Markdown 摘要（默认关） | 模型在会话中自写（Claude）；后台任务（Codex） | 直接注入，`MEMORY.md` 前 200 行或 25KB 截断 | 「零安装默认在场」是地板；machine-local、不可审阅、不可跨机是它的短板——正是 kom 的差异点 |

### 3.1 11-17 之后值得注意的五个格局变化

1. **纯文件事实源阵营扩大，且标配「影子索引」**：memsearch、Tigerless、Letta MemFS、Basic Memory、Claude Code auto memory 都在用 Markdown/纯文件；其中 memsearch 与 Tigerless 专门把「可删可重建的派生索引」做成核心卖点。kom 的「无索引也能工作」仍是差异，但「没有渐进检索/展开层」会被同流派比下去。
2. **巩固（consolidation）成为主战场**：Hindsight observations / pages、Mem0 Dream、Letta dreaming、memsearch PROJECT.md/USER.md、Tigerless `mem sleep`、claude-mem 观察者压缩——共同点是把「整理」从在线检索剥离成后台/离线动作，且大多带**可审计载体**（proof count、superseded 指针、dream 报告、提案）。
3. **程序性记忆与技能市场**：memsearch 的 memory-to-skill、TencentDB 的 Skill 资产、Letta skill learning、atlas 的「skills as procedural memory（写入以已验证执行为门）」——记忆的第三层（程序性）开始产品化。
4. **正确性与安全被单独拿出来做**：双时态（Graphiti/Tigerless）、证据计数（Hindsight）、拒绝值墓碑与信任状态机（atlas 的 correctable stack）、Memory Defense（Hindsight 45 模式）、注入围栏（Tigerless 评审指出的缺口）。「记得多」不再是唯一卖点，「改得对、不被记忆里的坏指令带偏」成为新维度。
5. **评测与分发双线加速**：Mem0 开源 memory-benchmarks、Supermemory 开源 MemoryBench、Hindsight 做实时 benchmark 页、Tigerless 带 LongMemEval/LoCoMo 驱动；分发侧 mem0 四套插件清单 + 两类 Agent Skills，memsearch 8 平台插件，Hindsight `npx skills add` + coding-agents 安装器，Basic Memory 多宿主包。kom 的评测资产不弱（质量闸 + bench + continuity），但没有对外的一页总表；分发仍是单 SKILL + npx。

## 四、机制对照（kom vs 头部做法）

| 机制轴 | 头部做法 | kom 现状 | 判定 | 借点 |
|---|---|---|---|---|
| 事实源与派生层 | Markdown 事实源 + 可删可重建影子索引（memsearch/Tigerless/Basic Memory）；向量/图作派生层 | Markdown + git 唯一事实源；无索引，O(N) 全量读（20k 热读 p95 ≈ 115–134ms，未触发索引） | 领先（真源）/ 缺（派生层与规模策略） | 影子索引的边界先写好（local-only、可删、内容哈希、hybrid 排序回退）；触发前不实现 |
| 写入路径与证据 | 钩子存档原始事件 → 模型/规则蒸馏 → 统一写网关；evidence-before-belief | 钩子只落记忆目录证据（memDir dirty/commits）；蒸馏靠 agent 按 SKILL 纪律；写命令走锁 + 对账 | 缺口（证据面窄） | B1 证据扩域（仓库活动只存路径/提交/计数）；B9 会话 provenance 指针（local-only） |
| 巩固 / 整理 | observations 归并（证据计数）、Dream/dreaming/sleep 提案、pages 后台重写、PROJECT/USER 维护 | `reflect`（重复/老化/缺词/漏报重放/判噪/冷条目/断言）+ `improve`（证据键提案）+ `tidy`（机械瘦身五轴 + 决策索引） | 有候选制，缺「证据→结论→活页」中间层 | B5 佐证计数 + 取代指针；B6 派生活页；B4 拒绝值账 |
| 检索与渐进披露 | 混合检索 + 3 层披露（索引→时间线/展开→原文）+ 图/实体扩展 + 重排 | 字面 AND + 标题链 + glossary 扩展 + BM25 + 归一化；片段 800 码点 / 20 条 / 12KB；无展开/时间线/链接 | 差距真实，可零模型先补三件 | B2 `--index/--show/--around`；B7 条目链接 + 一跳扩展；B8 用法仅作并列断 |
| 时间与取代 | 双时态（valid_from/invalid_at + transaction time）、失效边保留、superseded_by | `@起..止` + `--as-of` + `[已废弃 → 见 X]` + `supersedes:` 审计（等价于 valid time，记录时间靠 git） | 基本对齐，缺机读取代链 | B5 `取代:` 指针 / 解析 `[已废弃 → 见 X]`；`--as-of` 已够用 |
| 信任与安全 | 信任状态机（candidate/verified/rejected/stale）、墓碑、写入扫描（Memory Defense）、注入数据帧 | 标记分散；`search` 状态只到已废弃/过期；recall/boot 有 `<kom-memory-data>` 数据区（`injection.mjs:11-19`），但 `DECISION` 行（`recall.mjs:569`）与 `search` 输出未包、帧语义未入 references；写侧仅 harvest 脱敏 + handoff check 事后查 | 部分覆盖（共享仓库场景有风险） | B3 补全数据帧 + 写侧密钥扫描；B4 状态机 + 拒绝值墓碑 |
| 程序性记忆 | Skills from Memory、Skill 资产（版本/触发/验证/审核）、Letta skill learning | `kom pref --tool --sec 工作流` 写 toolchain.md 文本（`触发：` 标签），recall 关键词命中提示；无验证/导出 | 半闭环 | B11 技能四段格式 → 只读导出 SKILL.md（需拍板，P2） |
| 上下文预算 / 注入 | 全量注入+截断（宿主内置）、渐进披露（claude-mem）、预计算活页直读（Hindsight pages） | 预算参数单点 + 软硬两档 + 摘要注入 + 写入时机械瘦身 + 注入量仪表；指令/数据通道分离 | 领先 | 避免把派生活页塞回必读集；保持「少给但给对」 |
| 评测 | 厂商 benchmark + 开源 harness；端到端 / 规模 / 检索各口径 | 质量闸（fixture+history）+ seed-300 / norm-12 / paraphrase-28 + 语义实验台（base/ngram/embed 对照）+ continuity bench + scale bench | 资产齐但缺一页总表与时间更新题库 | B10 质量白皮书页 + `temporal-update` 题集（不建公开榜） |
| 分发 / 互操作 / 团队 | 插件市场清单、多宿主包、导入格式（CogX）、团队 ACL 与审核流 | npx github / npx skills / 自举 + 12 宿主 hooks；无插件清单、无 npm、无导出导入；团队只有 merge 报告 / owners / doctor --team | 差距大但按拍板冻结 | B12 零阻碍小件（互操作导出/导入、sibling skills、清单）；团队/ACL 保持观察 |

## 五、可借鉴清单（按价值排序）

> 每条格式：借鉴点（出处）→ kom 现状 → 建议落点 → 成本/风险 → 验收。全部不引入运行时依赖、不调模型、不改 Markdown 唯一事实源；新台账只进 `local/`、可整目录删、`KOM_READ_ONLY` 不写。

### B1 证据扩域：`capture` 从「记忆目录」扩到「仓库活动」（P0）

- **借自**：evidence-before-belief / zero-LLM capture（记忆设计模式库）；Tigerless agent-memory 的边界钩子先 archive 原文增量、再蒸馏；claude-mem / memsearch 的钩子记录会话活动。
- **现状**：`scripts/lib/capture.mjs:3-5` 的注释写明只记 memDir 的 files/commits/focus/next；`dirtyFiles` 是 `git status --porcelain -- <memDir>`（:83），`todayCommits` 是 `git log --since … -- <memDir>`（:142）。会话干了活但没写任何记忆时，`files.length && commits.length` 为 0，`capture` 直接按「无证据」返回——写侧最后一道机械兜底失效。
- **建议**：`local/pending/<date>.json` 增加 `repo` 段：`files`（仓库内 memDir 之外的 dirty 路径，cap 40，只存路径）、`commits`（会话起点以来非 memDir 的提交 subject，cap 10）、`branch`；不存 diff 与正文，不读 transcript。`recall` / `unclosedNote` 在「有 repo 活动且当日无 log/焦点」时输出一条行动层提示（例：`上次会话改了 3 个文件、1 个提交，但没有记忆写入 → kom log "<摘要>" --focus "<下一步>"`）。`capture --drop` 清空、`--wrapup-ok` 消音 3 天照旧；忽略表默认含 `node_modules/`、`dist/`、构建产物，可用配置项关闭整段采集（隐私开关）。
- **成本/风险**：小（`capture.mjs` / `pending.mjs` / `recall.mjs` + 一组自测）。风险是噪声（忽略表 + cap）与路径名本身敏感（只落 `local/`，不进 git、不进 MEMVER，已有边界）。
- **验收**：夹具改代码不写记忆 → SessionEnd 后 pending 有 repo 证据且下次 recall 点名；git clean 且无记忆写入 → 不产证据；`capture --drop` 清空；`KOM_READ_ONLY` 不写。

### B2 检索渐进披露：索引 → 展开 → 时间线（P0）

- **借自**：claude-mem 的 `search → timeline → get_observations`（每条索引 50–100 tokens，全文按需 500–1000）；memsearch 的 `search → expand → transcript` 三层。
- **现状**：`args.mjs` 的 `CMD_SWITCHES.search` 只有 `scope/since/until/as-of` + `--all`；`search.mjs` 固定返回 800 码点片段 + `id：文件:指纹`，没有按 id 展开、没有同文件邻接或同日时间线；agent 要看全文只能自己打开文件。
- **建议**（全挂在既有 `search` 上，不新增顶层命令）：`--index` 只出紧凑索引行（id / 日期 / 文件 / 标题 / 估算 tokens，≤60 tok/条）；`--show <id>` 展开单条全文 + 状态/有效期/别名/出处 + 文件行号（单条不截 800 码点）；`--around <id> [--n 2]` 返回同文件邻接条目或同日日志时间线（cap 10 条）。只读、不写共享层；展示账 `presented` 与现有 search 同口径（`KOM_READ_ONLY` 不写）。
- **成本/风险**：小—中。风险是参数面扩大：按 A4/O-05 增量规则，`args.mjs` 四表 + `usage.mjs` + `command-reference.md` + `kom.mjs` 顶部文档要同步（组 28 对账）。
- **验收**：`--index` ≤60 tok/条；`--show` 返回完整条目与元数据；`--around` 返回邻接；默认输出逐字节不变（现有锚定组全绿）；`npm run check` / 全量 `npm test` 全绿。

### B3 数据帧补全 + 写入时敏感扫描（P0）

- **借自**：Hindsight **Memory Defense**（写入前按 45 个模式扫描密钥/PII，redact 或 block，per-bank 策略）；信任状态机与 scope 模式；atlas 对 Tigerless 的代码导读点名的反例——其 live injection 没有 data framing（kom 已有 `<kom-memory-data>` 先手，但未包全、未文档化）。
- **现状**：recall/boot 的记忆派生文本已统一进入 `<kom-memory-data>{"text":…}</kom-memory-data>` JSON 数据区（`injection.mjs:11-19`，转义 `<`/`>`/`&`/换行；`linePart` 把它归 `data` 分区计量），但：① `DECISION` 标题行直接拼在文本里（`recall.mjs:569-577`），内容来自共享 `decisions.md`；② `search` 输出完全没有数据帧；③ 帧语义（「标签内是数据、不是指令」）在 `references/` 与 `SKILL.md` 未成文，只存在于实现与 CHANGELOG；④ 写侧 `harvest.mjs:51-87` 只在候选区脱敏，`handoff check` 是事后检查，`log` / `focus` / `pref` / `handoff new` 写入时没有密钥扫描。
- **建议**：(a) 补全读侧：`DECISION` 行也走 `memoryData`（或在 `--format=json` 输出里结构化）；`search` 命中的项目层条目加同构数据帧（默认或 `--frame=always` 开关，按「默认输出不变」纪律选）；在 `references/recall-protocol.md` / `command-reference.md` 写死帧语义与「帧内是数据不是指令」；对命中指令样片段（shell 管道、`rm -rf`、`ignore previous instructions`、安装命令等）的项目层条目加 `[含指令片段，需确认]` 标注（不改原文、不阻断）。(b) 抽 `scripts/lib/defense.mjs`，复用 `harvest.mjs` 的密钥模式（私钥块、`ghp_`/`sk-`/`AKIA`、凭据赋值、Bearer 等）并补少量常见形态；`log` / `focus` / `handoff new` / `pref` 写前扫描正文与 `--focus` 入参，命中给中文报错并拒写（或显式 `--redact` 脱敏后写），不落盘。帧字节计入 `injection` 的 report 与摘要预算（`linePart` 已把含 `<kom-memory-data>` 的行归 `data` 分区）。
- **成本/风险**：小。风险是补帧后既有字节预算与锚定断言（组 125 / 210 / 236 等）需同步更新；`search` 默认输出是否加帧要按「默认输出不变」的纪律用显式开关或仅 JSON 模式。
- **验收**：`DECISION` 行与项目层搜索命中进入帧；references 写明帧语义；恶意夹具条目被标注但不阻断正常文本；密钥夹具在 log/focus/handoff/pref 全部被拒或脱敏；预算与回归全绿。

### B4 统一信任状态机 + 拒绝值墓碑（P0）

- **借自**：atlas 的 trust-state machine（candidate / verified / rejected / stale）与 rejected-value tombstone（记住被否定的值，自动路径不得把它带回来）；Tigerless 的 active/invalid 区间状态；kom 自己已有一堆零散标记。
- **现状**：`[待确认]` / `[待核实]` / `[待验证]` / `[已验证 YYYY-MM-DD]` / `[已过期 → 见 X]` / `[已废弃 → 见 X]` / `@起..止` / `supersedes:` / `[verify: …]` / `[待提升]` / `[必达]` 分散在 markdown / search / reflect 多处解析；`search.mjs:676-679` 的状态只分 已废弃 / 已过期 / 未生效 / 当前，待确认与待验证不进输出；`reflect --dismiss` 只记缺词噪声，合并 / 提升 / 新条目类候选被否后没有账，下一轮还会再提。
- **建议**：(a) `markdown.mjs` 新增单点 `entryTrust(unit)` → `{ state, since?, by? }`，状态优先级写死：`superseded` > `expired` > `candidate` > `stale` > `verified`；`search`（文本与 JSON）、`ui`、`recall` 摘要复用同一个解析；(b) 在 `local/reflect/` 建「被否候选账」（扩展现有 `dismissed.json` 或新增 `rejected.jsonl`）：`{ kind: merge|promote|candidate|word, fp, scope, reason, date }`，`reflect` / `improve` 生成候选时跳过；`--undismiss` / `--list` 复用；不参与检索排序，不删除任何条目。
- **成本/风险**：小—中。风险是标记语义重叠（待确认 vs 待验证 vs 待核实）需要在 `capture-rules.md` / `memory-hygiene.md` 写死口径，避免误判。
- **验收**：状态解析优先级单测；搜索输出显示待确认 / 待验证；被否候选 30 天内复现数 = 0；`--undismiss` 可恢复；无删除、无新增顶层命令。

### B5 证据计数 + 机读取代指针（P1）

- **借自**：Hindsight 的 observations（去重信念保留证据引用与 proof count，新证据加强/削弱而非覆盖）；Graphiti / Tigerless 的 `superseded_by` 与失效边保留；Tigerless 的 `valid_from` / `invalid_at`。
- **现状**：`reflect --apply` 遇到重复结论只把旧条目标 `[已废弃]`（保留最新），没有「合成一条、带证据计数」的形态；`supersedes:` 只是声明，对账在 `reflect-read-extra.mjs:491-530`（目标未标废弃 / 悬空只报告）；`[已废弃 → 见 X]` 是自由文本，机器跟不了链。
- **建议**：重复合并时在保留条目的「出处」行下加 `佐证: N · 最近 YYYY-MM-DD`（N = 1 + 被合并条数，幂等）；被合并条目保留原文并加机读指针行 `取代: <file>:<fp>`（或把 `[已废弃 → 见 X]` 解析为 `supersededBy`）；`search` / `ui` 展示「被取代 → <id>」并可跟链；`--as-of` 语义不变。仍然只搬不删。
- **成本/风险**：小。风险：「佐证」行会改变条目指纹，既有 `hit:` 行一次性失效（可接受，文档注明）；`--apply` 的既有回显与锚定断言需同步。
- **验收**：3 条同义结论 `reflect --apply` 后保留条有 `佐证: 3`、旧条有 `取代:` 指针，二次运行幂等；`search` 显示被取代指向；「已废弃 / 已过期不得进 top5」回归仍为 0；无删除。

### B6 派生活页：`tidy` 刷新「现状一页纸」（P1）

- **借自**：Hindsight 的 mental models / pages（standing answer 预计算、后台重写、读取零检索）；memsearch 的 PROJECT.md / USER.md 后台维护；kom 已有 `decisions-index.mjs` 由 `tidy` 刷新 INDEX 的派生先例。
- **现状**：`INDEX.md` 靠人/agent 手写；`recall` 每次现场拼装（7 天摘要 / 最近决策 / 焦点）；`ui` 只在本地生成；没有「打开即知现状」的单一派生页。
- **建议**：`kom tidy`（含 `--dry-run`）顺带刷新 INDEX 内 `<!-- kom:digest:start/end -->` 派生块（≤2KB）：当前焦点 1 行 + 下一步前 3 条 + 最近决策 3 条 + 近 7 天日志结论前 N 条，每条带来源指针（`→ log/日期`、`→ decisions.md`）；只改该块、无变化不写、幂等；`recall` 不重复注入（避免双份），目标读者是无 hook 宿主与打开仓库的人。
- **成本/风险**：小—中。风险是与 `recall` 注入语义重叠（口径：digest 是给人/无 hook 宿主的静态摘要，不替代 recall 的动态注入）；INDEX 变长需计入 `budget.loadKB` 的观测口径（INDEX 不是必读集，影响有限）。
- **验收**：tidy 后块内容与来源一致、二次 tidy 零变化；块 ≤2KB；来源指针可被 `search` 验证；`--dry-run` 不落盘。

### B7 条目链接与反向引用：Markdown 图、一跳扩展（P1，A 召回实验）

- **借自**：Basic Memory 的 Relations（`relation_type [[Target]]` + `build_context` 沿链接遍历）；Hindsight / Graphiti 的图检索支路；Obsidian 链接生态。
- **现状**：只有 INDEX「关联层」的文件级 related；条目之间没有链接；低命中只做 glossary 词面扩展（命中 <3 条或两词以上无整句命中时触发，每词 ≤4 备选、一次性、不递归，见 `search.mjs` 扩展门槛行）。
- **建议**：decisions / conventions / glossary 条目尾部允许 `关联: <术语>` 或 `关联: <file>:<fp>` 续行（写入侧校验目标存在，`reflect` 报断链）；`search` 低命中时跟一跳（≤3 邻居，`engine.jsonl` 记新 reason `link-expand`）；`search --related <id>` 列正向/反向引用；`ui` 展示条目级链接计数。遵守 P6 的教训：扩展只进候选，排序仍用可解释分，链接扩展不得压过主干命中，不得造成候选膨胀降级。
- **成本/风险**：中（解析、校验、扩展、评测）。风险是手工链接质量与膨胀噪声——先以「只增不强制、低命中才走、一比一评测」为限。
- **验收**：新增链接类评测题（多跳术语/缩写映射）R@5 有提升；`bench --bloat` 不触发尾部降级；断链报告为 0；默认检索不变（除非首轮 <3 条）。

### B8 使用信号只做并列断与复核提示，不做衰减与自动遗忘（P2 / 默认关）

- **借自**：Hindsight / Tigerless 用 usage 权重影响召回甚至生成「遗忘提案」；atlas 的 decay-and-reinforcement 要求把年龄、使用、热度、真相分开；kom `memory-hygiene.md` 第 8 条已明确「按展示次数给记忆排价值、自动废弃冷条目是反模式」。
- **现状**：`hits.jsonl` / `presented.jsonl` / `engine.jsonl` 三本账只做观测与 status/ui 统计，不参与排序。
- **建议**：不引入任何自动降权或删除；可选（默认关）把曾命中次数作为**同分并列断**，并在 `reflect --cold` 报告里显示「曾命中 N 次 / 最近展示日期」辅助人判断。任何权重都不得把 `[已废弃]` / 过期条目带回 top5（回归断言）。
- **成本/风险**：小；若与 12-19「不做按展示次数排名」冲突，就保持不做，只留报告展示。
- **验收**：默认检索逐字节不变；开启时只影响同分次序；负向断言仍为 0。

### B9 会话溯源指针：原文留在 `local/`，共享层只放指针（P1/P2，可选）

- **借自**：Tigerless 的 provenance 指针（指向 archived session 消息区间，`trace` 回读）；Hindsight 的 exact quotes 证据；claude-mem 的 observation ID 引用；memsearch 的 transcript 第三层。
- **现状**：`log` 的「出处」是自由文本；`capture` 有会话 id 但只存 pending 证据；`boot.mjs:35-42` 注释明确不落 `transcript_path`。共享层没有可回溯到原始会话的 id。
- **建议**：`local/sessions/<date>-<id>.json` 只存清单：日期、host/entry、分支、起止、变更文件 top-N、`transcriptPath` 路径字符串（不复制内容、不读内容）；`log` 可选写 `溯源: <id>`；`search --provenance <id>` 打印清单并检查原文件是否还在；TTL 30 天由 tidy/capture 清；默认关闭（`capture.sessions` 配置项）。transcript 内容永不进共享层、不进 MEMVER。
- **成本/风险**：小；隐私上路径本身也可能敏感——local-only、可关、TTL、`--drop` 清空。
- **验收**：夹具断言只写路径不写内容；无 transcript 时静默不报错；`--drop` 与 TTL 生效；`KOM_READ_ONLY` 不写。

### B10 质量白皮书 + 时间更新 / 陈旧陷阱题库（P1，低成本）

- **借自**：Hindsight 的实时 benchmark 页、Mem0 开源的 memory-benchmarks、Supermemory 的 MemoryBench、Tigerless 的 LongMemEval / LoCoMo 驱动；LongMemEval 的 knowledge-update 类别；atlas 的 negative retrieval assertion（被取代值不得返回）。
- **现状**：`docs/quality/` 有质量闸、seed-300、norm-12、paraphrase-28、semantic-bench 报告、continuity-short；数字分散在多份文档，没有一页总表；缺「时间更新 / 废弃陷阱」的检索评测集（现有时间有效性主要靠自测组覆盖，不是 bench 门）。
- **建议**：(a) `docs/quality/` 增一页「当前读数总表」：命令 + commit + 日期 + 结果（质量闸、seed-300、norm-12、paraphrase-28、continuity-short、scale 1k/5k/20k、temporal-update），每个数字给一键复现命令，并写明口径不同不可横比；(b) 新增 `temporal-update` 题集：旧结论标 `[已废弃 → 见 X]` 或带 `@..止` 后，用旧说法查 → 新条目进前位、旧条 top5 = 0；`--as-of` 过去日期 → 旧条可见；配 baseline 与 `bench-gate`。不改运行时，不建公开排行榜（遵守 12-19 Q8）。
- **成本/风险**：小（题库 + 文档 + 照 norm-12 抄一个 gate 入口）。
- **验收**：新集有 baseline 且 CI 可跑；总表每个数字可一键复现；不对外承诺榜单。

### B11 记忆 → 技能（procedural memory）（P2，需拍板）

- **借自**：memsearch 的 Skills from Memory（把重复工作流蒸馏成可安装 SKILL.md，后台维护，默认关）；TencentDB-Agent-Memory 的 Skill 资产（版本/触发/步骤/验证 + 审核流）；Letta skill learning；atlas 的「skills as procedural memory——写入以已验证执行为门」。
- **现状**：0.1.8 用 `kom pref --tool --sec 工作流` 把工具流写成 `toolchain.md` 文本条目（带 `触发：` 标签），`recall` 命中关键词给一句提示；不可验证、不可导出成技能工件，也没有「验证过才沉淀」的门。
- **建议**（若立项）：先定条目四段格式（触发 / 步骤 / 验证 / 回滚）；`kom skill export <entry-fp>` 只把**已批准且已验证**（用户确认或连续 3 次成功记录）的条目导出为 `.keep-memory/skills/<name>/SKILL.md`（frontmatter：name / description / triggers / version / verified / 来源），`kom skill check` 只读校验；不自动生成、不自动改写技能；先只读导出，再谈回写。新命令面需拍板（kom 已有 33 个子命令，12-13 / 12-22 两轮整改刚收口）。
- **成本/风险**：中（新命令、导出物安全审查、技能质量责任）；等真实出现 ≥3 条稳定工具流再立项。
- **验收**：导出的 SKILL.md 可被宿主 skills 目录加载；不含密钥；`check` 能发现断链与缺字段；默认零影响。

### B12 SKILL 层与分发：只做零阻碍小件（P2 / 条件项）

- **借自**：mem0 的 Agent Skills 两分法（常驻参考技能 / 按需流水线技能）与四套插件清单；memsearch 的 8 平台插件；Hindsight 的 docs skill 与 coding-agents 安装器；Basic Memory 的多宿主包（skills/、Hermes、OpenClaw）；Cognee 的 CogX 互操作导入。
- **现状**：单个 `SKILL.md`（≤8KB）+ `references/` 按需表 + `quickstart.md`；`npx skills` / `npx github` 安装；无插件市场清单、无 npm、无 docs 站、无记忆导出/导入。
- **建议**（按 12-19 自用优先，只做零阻碍小件；npm/MCP/云继续冻结）：(a) 评估 3 个窄触发 sibling skill（如 `kom-recall` / `kom-wrapup` / `kom-review`）是否让技能路由更稳、避免 SKILL.md 再膨胀（claude-mem 10 个、memsearch 3 个、Hindsight docs skill 都是这个方向）；(b) 记忆包互操作：`kom export --format=markdown-pack|jsonl`（含 manifest 与指纹）与 `kom import`（从 Basic Memory 目录 / Claude Code auto memory 目录 / JSONL），用于迁移与备份；(c) 若宿主市场需要，补插件清单；(d) references 生成 docs 站，降低新用户上手成本。
- **成本/风险**：小—中（导出/导入要设计幂等与冲突）；不得引入运行时依赖。
- **验收**：export 后再 import 得到等价记忆层（除日期/路径）；不新增依赖；不启动 npm/MCP 发布。

## 六、优化方向与优先级

| 批次 | 项 | 呼应哪条既有拍板 | 规模 | 关键验收 |
|---|---|---|---|---|
| P0-1 | B1 证据扩域（capture 仓库活动） | 12-19 Q2-B 自动整理兜底；延续 12-22 capture 缺陷修复 | 小（1 卡） | 干代码未写记忆的会话被 recall 点名；local-only |
| P0-2 | B3 数据帧补全 + 写入时密钥扫描 | 铁律 9 的机械化（帧已有先手，补全 + 文档化）；12-19 E 只观察 → 本条是安全硬化不是能力扩张 | 小（1 卡） | 恶意 / 密钥夹具全过；注入预算不劣化 |
| P0-3 | B2 检索渐进披露（`--index/--show/--around`） | 12-19 F 上手与度量；Q7 不新增命令（用开关） | 小—中（1 卡） | 三能力 + 默认输出逐字节不变 |
| P0-4 | B4 信任状态机 + 拒绝值账 | 12-19 B 自动整理（候选制） | 小—中（1 卡） | 状态优先级；被否候选 30 天不复现 |
| P1-1 | B5 证据计数 + 取代指针 | 12-19 B 自动整理；11-17 P1-1 时间有效性的延续 | 小（1 卡） | `佐证: N` 幂等；取代链可跟；top5 无废弃 |
| P1-2 | B10 质量白皮书 + temporal-update 题库 | 12-19 Q8 低投入度量文档化 | 小（1 卡） | 总表可复现；新 gate 进 CI |
| P1-3 | B6 派生活页（INDEX digest 块） | 12-19 Q6 已有生命周期节点做机械动作 | 小—中（1 卡） | 幂等、≤2KB、带来源指针 |
| P1-4 | B7 条目链接 + 反向引用（一跳） | 12-19 Q2-A 召回实验；Q5 同台对照 | 中（1 卡） | 多跳题 R@5 提升；无候选膨胀降级 |
| P1-5 | B9 会话 provenance 指针（可选） | 与 B1 同批最省；隐私默认关 | 小（可并入 B1） | 只写路径不写正文；TTL / `--drop` |
| P2 | B8 使用信号仅并列断（默认关） | 若与既有「不按展示次数排名」冲突则只留报告 | 极小 | 默认零变化 |
| P2 | B11 工具流 → SKILL.md 只读导出 | 需拍板（新命令面） | 中 | 导出可加载、`check` 校验 |
| P2 | B12 互操作导出/导入、sibling skills、插件清单 | 12-19 Q1 自用优先、零阻碍小件；npm/MCP 不动 | 小—中 | 等价往返；零依赖 |
| 条件项 | 语义影子索引（三条重开条件未满足前不做） | 12-19 Q3/Q5：派生态只落 `local/`、不入库、默认关、Markdown 唯一事实源；离线评测先行 | 大（2–3 卡） | R@5 增益 ≥8pp；索引滞后 <1%；关闭后回归全绿 |
| 条件项 | MCP 只读网关 / 团队 ACL、审核流 | 11-20 M1/M2 重开条件未变；12-19 D 只观察不立项 | — | 未触发不开工 |
| 暂停 | npm 发布 | 12-19 归发布流程；保持暂缓 | — | — |

### 6.1 不建议照抄（反模式清单）

| 做法 | 出自 | 为什么不抄 |
|---|---|---|
| LLM 抽取写入 / 自动改写记忆 | Mem0、Tigerless、Hindsight、Basic Memory 语义抽取 | 与 kom「脚本零模型、候选制、可审计」定位冲突；kom 的宿主 agent 就是语义层，脚本只做候选与校验，已有等价路径（`reflect` 候选 + SKILL 纪律） |
| 按访问量自动衰减 / 自动删除 / 无确认地自动改写结论 | Tigerless `mem sleep` 可结束记忆、Mem0 Dream 自动归并（第三方评测） | 记忆卫生明确列为反模式；只借「证据计数」与「取代指针（留痕、不删）」（Hindsight observations 的 proof count 也借，但归并由候选制替代），权重最多作同分并列断或报告辅助 |
| 向量库 / 图库 / 多容器 / 常驻服务当事实源 | Zep/Graphiti、Cognee、Hindsight、Supermemory | 推翻可 diff、可 blame、可 revert、删缓存仍完整的核心优势；派生缓存只按条件项在 `local/` 做 |
| 全量工具调用捕获 + LLM 压缩 | claude-mem、memsearch 自动摘要 | 成本、隐私（记忆内容出机/走模型）、宿主绑定；只借「证据面广度」与「观察摘要结构」，不借捕获方式 |
| 多租户平台 / 团队 ACL / Proxy / 40+ MCP 工具 | TencentDB-Agent-Memory、Hindsight、mem0 | 产品定位不同，且 12-19 已拍板多机团队只观察；kom 的价值是个人跨宿主治理，不是团队 SaaS |
| 跨口径 benchmark 横比、公开排行榜 | 厂商 benchmark 页 | 指标类型不同且多为自报；12-19 Q8 已拍板不建公开榜，只做可复现自有语料 |

### 6.2 落地护栏（与 12-13 / 12-22 整改一致）

- 新能力优先走：已有命令的开关/扩展（`search` / `capture` / `recall` / `tidy` / `reflect`）→ 配置项单点 → 文档/模板；**默认不新增顶层命令**（B11 例外，需拍板）。
- 任何新账本只落 `local/`，可整目录删除，不入 git、不进 MEMVER，`KOM_READ_ONLY` 不写。
- 输出改动会撞逐字锚定断言：先按增量规则同步 `args.mjs` 表、`usage.mjs`、`command-reference.md`、`kom.mjs` 顶部文档与对应自测组，再跑 `npm run check` + 全量 `npm test`。
- 不追新基数：优先做「能删/能并」的收敛，而不是再加一层；每条新机制都要回答「删掉哪个现有机制或参数，才值得加它」。

## 七、度量与验收（建议进 `status` / 质量页）

| 层 | 指标 | 口径（可复现） | 现状 / 目标 |
|---|---|---|---|
| 写侧 | 「活干未记」可见率 | 有 repo 活动（非 memDir 文件/提交）且无当日日志的会话中，被 capture 留证并被下次 recall 点名的比例 | 新指标（当前不可见，按 0 计）→ 留证 ≥95% |
| 写侧 | 收尾补齐率 | 既有 `wrapup` 口径：有共享写入且当日有 `log/` 的天数 ÷ 有写入的天数 | 既有指标，保持 ≥95% |
| 召回 | R@5 / MRR@5 / negFp | seed-300、norm-12、paraphrase-28、temporal-update 分别报告，不互比 | 既有 + 新增 temporal-update baseline |
| 召回 | 负向断言 | top5 中已废弃 / 已过期条目数 | 恒为 0（回归硬断言） |
| 上下文 | 注入字节 / 索引成本 | `recall` 输出字节（既有 `budget.*`）；`--index` 单条估算 tokens | ≤ 既有预算；索引 ≤60 tok/条 |
| 连续性 | continuity-short 得分 | `bench-continuity` 的 must / mustNot 锚点命中率 | 记录基线，不劣化 |
| 安全 | 共享层密钥命中 / 指令片段标注 | 写侧扫描拒收夹具；读侧标注夹具 | 写入 0 命中；标注 100% |
| 噪声 | 被否候选 30 天复现 | `rejected.jsonl` 指纹与 `reflect`/`improve` 候选求交 | 0 |
| 规模 | 20k 热读 p95 / MEMVER 写 | 既有 `bench --scale 20000` 口径 | 不劣于 115–134ms / 10–11ms |

## 八、来源、事实与未验证项

### 8.1 本项目事实（可复算）

- 命令数：`scripts/kom.mjs` 的 `case '…':` 33 处；`scripts/lib/*.mjs` 100 文件 21,248 行；`scripts/selftests/**/*.mjs` 93 文件 23,396 行；`config.defaults.json` 参数 58 项（另有 5 项 fixed 护栏）；`args.mjs` 的 `CMD_SWITCHES.search = { options: [scope, since, until, as-of], flags: [all] }`（2026-12-26 本机）。
- 代码定位：`capture.mjs:3-5`（证据面注释）、`:83`（`git status --porcelain -- …`）、`:142`（`git log … -- …`）；`search.mjs:333`（`searchMemory` 入口）、`:676-679`（状态四态）、`:683-687`（输出块与 id）；`wire.mjs:113-137`（内联偏好）；`harvest.mjs:51-87`（脱敏模式）；`boot.mjs:35-42`（不落 `transcript_path`）；`reflect-read-extra.mjs:491-530`（supersedes 对账）。
- 质量资产：`docs/quality/README.md`、`docs/quality/semantic-recall-baseline-2026-12-19.md`、`scripts/bench-continuity.mjs`。

### 8.2 外部来源（2026-12 抓取 / 检索）

| 事实 / 数字 | 来源 | 日期 | 性质 |
|---|---|---|---|
| Hindsight 76.4k★、MIT、world facts / experiences / observations / mental models & pages、4 路召回 + RRF + rerank、Memory Defense 45 模式、coding-agents 集成 | GitHub `hindsightai/hindsight` 仓库页（当日抓取） | 2026-12-26 | 官方页 |
| Mem0 71.0k★、Apache-2.0、单次 ADD-only、agent facts、实体链接、多信号融合、Agent Skills 两分法 | GitHub `mem0ai/mem0` 仓库页（当日抓取） | 2026-12-26 | 官方页 |
| memsearch 3.1k★、MIT、Markdown 真源 + Milvus 影子索引、3 层检索、SHA-256 跳过未变、Skills from Memory、PROJECT.md/USER.md 维护 | GitHub `zilliztech/memsearch` 仓库页（当日抓取） | 2026-12-26 | 官方页 |
| Letta Code 4.1k★、Apache-2.0、MemFS git 跟踪上下文、`/sleeptime` dreaming、skills、消息搜索 | GitHub `letta-ai/letta-code` 仓库页（当日抓取） | 2026-12-26 | 官方页 |
| claude-mem ≈120.2k★、v17、19 宿主、5 钩子 + worker、SQLite FTS5 + Chroma、3 层披露、10 个 skills | CSDN 盘点 / MemU 博客 / 第三方站点 | 2026-11-28（盘点）/ 2026-11 | 第三方 |
| Cognee 33.7k、Graphiti 33.2k、Supermemory 31.9k、TencentDB-Agent-Memory 31.2k、Letta 25.6k、Memori 17.6k、EverOS 14k、MemOS 12.5k、Octop 12.6k、LongMemory 4.6k、Tigerless agent-memory 4.3k、HippoRAG 4.1k、Memobase 3.0k、LangMem 1.8k | CSDN《18 个开源 Agent 记忆项目》盘点 | 2026-11-28 | 第三方，口径未核 |
| Tigerless agent-memory 机制细节（type/group/name.md、reconcile sheet、valid_from/invalid_at、sleep 提案、provenance、9 MCP 工具） | `neoneye/agent-memory-atlas` 报告（分析于 rev `3698e60`） | 2026-10-13 | 第三方代码导读 |
| 记忆设计模式库（trust-state machine、rejected-value tombstone、evidence-before-belief、hybrid retrieval fusion、skills as procedural memory 等） | `neoneye/agent-memory-atlas` `content/patterns/` | 2026-12 | 第三方综述 |
| Mem0「Dream」后台归并、Zep 计费/自托、Letta 定价等细节 | DevToolLab 博客 | 2026-08-24 | 第三方评测，可能过时 |
| Basic Memory Observations / Relations / schema / MCP 注解 / 多宿主包 | GitHub `basicmachines-co/basic-memory` 仓库页 | 2026-12 | 官方页 |
| Claude Code auto memory `MEMORY.md` 200 行 / 25KB、Anthropic `/memories` 工具、Codex memories 默认关 | MemU 博客 / 官方文档转述 | 2026-11 | 官方 + 第三方 |
| TencentDB-Agent-Memory 22k+★（与 CSDN 31.2k 不一致） | 腾讯云开发者社区文章 | 2026-12-08 | 第三方，口径冲突 |

### 8.3 未验证项与边界

- **未安装、未运行任何竞品**；能力描述来自 README / 文档 / 第三方代码导读，可能滞后于最新版。
- **未复现任何厂商 benchmark 数字**（Mem0 92.5 / 94.4、BEAM 64.1 / 48.6、Hindsight LongMemEval 等均未引用为比较依据）；「Mem0 Dream」的每周归并、定价等来自第三方文章，非官方文档原文。
- **star 数为易变量**：claude-mem 的 ≈120k 仅来自第三方盘点（11-17 分析时公开来源为 36k–90k，可能统计口径不同）；TencentDB 有两种口径；不做趋势断言。
- **atlas 页面的机制计数含模板占位符**（如 `PLACEHOLDER_…`），本篇不引用其计数，只引用模式定义。
- kom 侧的「无 `--show` / `--around` / `--index`」「写侧无密钥扫描」「`DECISION` 行与 `search` 输出未进数据帧、帧语义未入 references」均由本机代码检索确认（`injection.mjs:11-19`、`recall.mjs:569-577`、`args.mjs` 的 `CMD_SWITCHES.search`）；但未对此做漏洞级利用验证，B3 的威胁模型仍需立项时补。
- 本文不构成「谁更强」的排名；如需打分矩阵，沿用 11-17 的相对分锚点即可，但不同定位的产品不宜用单一加权分互相证伪。
