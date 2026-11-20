# 决策记录（decisions）

> 有取舍的决定。ADR-lite 四段式：背景 / 选项 / 决定 / 原因。
> 被推翻不删除，标题加 [已废弃 → 见日期]，并在新决策里互相引用。

### 2026-11-20 · decisions.md 的冷信号用 INDEX 检索入口化解，不改冷判据

- 背景：`kom status` 报 `decisions.md` 冷（13 条 / 18.5KB，近 30 天零 `hit:`、零引擎消费）。它没有引擎消费路径（只被 `kom search` 解析展示、被 status 计数），13 条决策里多数是一次性拍板、不会反复引用，于是长期挂在冷名单上。
- 选项：A 把 `decisions.md` 并进 `NON_KNOWLEDGE` 排除集 / B 放宽冷判据（把 `presented.jsonl` 的「展示过」并进来）/ C 补 INDEX 检索入口、保留冷信号 / D 并条瘦身到 20KB 以内。
- 决定：C，并把 D 记为待办（18.5KB 已接近决策库软上限）。
- 原因：A/B 都是把「没人引用」这个事实藏起来——冷信号的价值就是提示「这条知识写下去没被用上」；C 只解决「找不到」，找得到之后是否被引用仍应如实暴露。D 是体积治理，属另一件事，不该混进冷判据讨论。
- 验证：`INDEX.md` 新增「按问题找决策」四条检索入口并逐条跑通——`kom search 冷记忆 CR-12` → decisions 行 16、`MCP 重开条件` → 行 45、`指令文件 入口` → 行 119、`钩子 TOML` → 行 109；开场注入 20.5KB → 19.9KB（INDEX 压到 5.1KB、当日日志 20:47 条目压到 300B）。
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

### 2026-11-20 · Kimi 桌面版技能目录手工 junction，不进注册表

- 背景：0.0.57 补了通用指令入口后，AGENTS.md 通道已闭环（新会话 `agentsMdPaths` 含 `C:/Users/14520/.agents/AGENTS.md`），但 keep-one-memory 始终不出现在桌面版 `# Skills` 里。查内核发现两处：① 宿主一旦传 `skillDirs`，`UserFileSkillSource.load()` 直接 `return { skills: [] }`（kernel-bundle.mjs:167453），`~/.agents/skills` 与品牌 `skills/` 都不再扫；② 桌面版 `skillDirs` = `resolveSkillsRoot()` = `D:\KimiData\daimon-share\daimon\skills`（`extra_skill_dirs` 与它同源）。
- 选项：A 往 `EDITOR_REGISTRY` 加一条指向 `D:\KimiData\...` 的绝对路径条目，让 `install --link` 覆盖 / B 手工 `mklink /J` 一次，写进文档 / C 设 `KIMI_SKILLS_ROOT` 环境变量指到 `~/.agents/skills`。
- 决定：B。文档落在 `references/command-reference.md` 的「技能目录」段与 `README.md` / `README.en.md` 安装段；代码不动。
- 原因：A 会破坏注册表「`dir` 相对 `TOOLS_HOME`」的约定，`wire` / `doctor` / `install` 三处的相对化逻辑都要加分支，而收益只是一台机器的环境配置；C 会让宿主改读通用根，但 `KIMI_SKILLS_ROOT` 是产品级全局开关，影响同一台机器上所有 Daimon 实例、且与产品自己的技能管理（`skillManagement`）抢所有权，副作用大于收益。B 是一次性动作，且链接不会被打扫掉——`copyBuiltinSkillsIntoManagedRoot` 只删清单 `.daimon-managed-builtin-skills.json` 里记过且源里已消失的项。
- 验证：16:12:03 建链接，16:31 新开会话后 `### User` 组从 16 项变 17 项、`keep-one-memory` 在列。**同一进程新开会话即生效，不必重启**——重扫发生在 `SessionLifecycleService.create` 的 `reloadSources(["user","explicit","extra","plugin"])`（kernel-bundle.mjs:173733），`ExplicitFileSkillSource` 无文件 watcher，已有会话不会自己刷新。
- 出处：2026-11-20 对话；版本 0.0.58（仅文档与 CHANGELOG，无代码改动）。
  别名：Daimon 技能根、mklink 技能目录、桌面版技能不加载、skillDirs 短路

### 2026-11-15 · 深度反思采用"候选制"双层架构

- 背景：记忆愿景四要素缺深度反思一环；让脚本全自动改记忆会与 MEMVER 写前对账冲突——核心问题是"谁有权改记忆"。
- 选项：A 脚本全自动反思并改写 / B 纯人工定期巡视 / C agent 出语义候选 + 脚本机械应用
- 决定：C。脚本只做确定性检测与机械操作（废弃标记 / 词条登记，幂等、不删除），语义判断（矛盾评估、定义撰写、该问用户的问用户）归 agent 层，产物先候选后应用。
- 原因：A 越权且不可解释；B 不可持续；C 与排期第二阶段"上下文包不调用模型"的验收口径同构，反思质量可用固定查询集回归度量。
- 出处：2026-11-15 选型复议对话，`docs/plan/2026-11-15-memory-vision-vs-infra-review.md`
  别名：反思双层、候选制、reflect 候选、语义候选

### 2026-11-15 · MCP / 向量 / sqlite 维持不引入，重开条件成文

- 背景：用户问"会学习的记忆银行是否必须 MCP + 向量 + sqlite 才行"。
- 选项：立即引入三项基建 / 维持 Markdown 唯一事实源 + 成文重开条件。
- 决定：维持不引入；重开条件落档复议文档——向量 = 漏检账本攒出成批案例且 glossary 扩展救不动；sqlite = 条目过万且检索实测变慢（且只能当派生缓存）；MCP = 目标编辑器既无指令文件注入又不能跑 node。
- 原因：三者都不解决真正难的三件事（召回质量可度量、反思不跑偏、沉淀置信度）；sqlite 当事实源会破坏 git diff / MEMVER / 编辑器中立这套最大资产。
- 出处：2026-11-15 对话，`docs/plan/2026-11-15-memory-vision-vs-infra-review.md`
  别名：三项基建、重开条件、不引入向量、不引入 sqlite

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
- 出处：2026-11-18 对话，`docs/issue/2026-11-18-00-p2-1-distribution-backlog.md`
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

### 2026-11-20 · MCP 外接插件维持不引入，C1 条件项作废改为 M1 / M2

- 背景：用户问“当期项目是否有必要接入 mcp 外接插件”。原重开条件写作“目标编辑器无指令文件注入且不能跑 node”，但 MCP server 自身也跑在 node 上，该条件永不成立。
- 选项：A 维持不接、把条件说穿并换成可观测触发 / B 按原 C1 在 P2-1 启动后做只读适配器 / C 立刻做只读 MCP 适配器。
- 决定：A。原 C1 撤销，替换为 M1（P2-1 真发布且有 ≥2 位外部用户反馈“客户端既不能写指令文件也不便跑 CLI”）与 M2（某宿主配置 MCP 后既读不了指令文件也执行不了 CLI 且用户有真实记忆需求）；任一成立才重开。
- 原因：MCP 只解决“没有指令文件机制 / 不愿读文件”的分发面，而本机 4 个 MCP 配置全是空表、无任何记忆类服务；分发面门槛 P2-1 已拍板暂不发布；成本一侧是常驻进程与分发维护，收益侧 CLI 已给（search 192 ms / recall 451 ms、1793 字符）。写路径经 MCP 外露还会把“谁能改记忆”的所有权边界交给对端。
- 出处：2026-11-20 对话，`docs/plan/2026-11-20-mcp-integration-recheck.md`
  别名：MCP 复议、M1 M2、C1 作废、外接插件

### 2026-11-20 · Kimi Code 接入：hook 走 TOML 块级增删，跨工具 ~/.agents/AGENTS.md 不建 [hook 部分仍有效；“不建 ~/.agents”已废弃 → 见同日“补跨工具通用入口”]

- 背景：Kimi Code 是本机已装编辑器里唯一没进 `HOOK_TARGETS` 的一家，且它的 hook 位置和格式都与既有 JSON 宿主不同——写在 `~/.kimi-code/config.toml` 的 `[[hooks]]` 数组里。用户下令“加上钩子和新增 AGENTS.md 并加指针”。
- 选项：A 给 hook 加 kimi-code 目标（TOML 块级增删）＋ 在 `~/.kimi-code/AGENTS.md` 写指针 / B 只建跨工具的 `~/.agents/AGENTS.md`（Kimi 文档也认它）/ C 两者都做。
- 决定：A（按“理论取舍自行拍板”约定落档，未回头确认）。`EDITOR_REGISTRY` 登记 `.kimi-code` → `~/.kimi-code/AGENTS.md`；`~/.agents/AGENTS.md` 刻意不建。
- 原因：① Kimi 官方文档把 `$KIMI_CODE_HOME/AGENTS.md` 定为自己必然读的专属入口，`~/.agents/AGENTS.md` 只是“也可以放”的通用位置；② 本机实测 14 家里只有 Kimi 一家文档提到 `~/.agents`，其余只把它当 skills 目录的路径前缀，建了等于只为一家复制一份内容；③ hook 侧 Kimi 同时支持 SessionStart 与 SessionEnd，两件事都能装，比 Trae 那类“只有开场”的宿主完整，值得做成正式目标而不是靠指针兜底。
- 原因（技术侧）：不引入 TOML 解析依赖——只为一个宿主的 hooks 数组破坏零依赖承诺不划算；`[[hooks]]` 是块结构，按块做文本增删即可，且卸载能逐字节还原用户原有配置（自测 B21 直接断言字符串相等）。
- 出处：2026-11-20 对话；实现 `scripts/lib/hooks.mjs`（toml 分支）与 `base.mjs` 注册表条目；自测组 110 B21。
  别名：kimi-code hook、TOML 块级增删、config.toml hooks

### 2026-11-20 · 补跨工具通用入口 `~/.agents/AGENTS.md`（推翻同日“不建”的取舍）

- 背景：上一节按“本机只有 Kimi 一家文档认 `~/.agents`”判定不建。但用户重启 Kimi 客户端后 hook 没有触发，实测发现本机跑的根本不是 Kimi Code CLI，而是 Kimi 桌面版（Daimon bundle）：数据根在 `D:\KimiData\daimon-share\daimon\runtime\kimi-code\`，`~/.kimi-code` 是 2026-11-05 的陈旧安装、桌面版完全不读。
- 事实：① 桌面版启动时 `syncDaimonKimiCodePrivateConfig` 用 `buildDaimonKimiCodePrivateConfigToml` 重建 config.toml（只含 default_model / extra_skill_dirs / thinking / loop_control / mcp / providers / models / services 八段），手工追加的 `[[hooks]]` 下次启动即被抹掉，日志 `sync=updated` 实证；② 内核 `loadAgentsMdForRoots`（kernel-bundle.mjs:112169）在 `brandDir/AGENTS.md` 之后**并列**回退到 `realHome/.agents/AGENTS.md` 或 `.agents/agents.md`（只取第一个命中）；③ `userRoots` 的用户级通用技能根是 `~/.agents/skills`，品牌根是 `brandHome/skills`。
- 选项：A 写品牌私有路径 `D:\KimiData\daimon-share\daimon\runtime\kimi-code\home\AGENTS.md` / B 写 `~/.agents/AGENTS.md`（通用回退，且技能也在同根）/ C 两处都写。
- 决定：B。`EDITOR_REGISTRY` 补第 11 项 `{ name: '通用 .agents', dir: '.agents', file: '.agents/AGENTS.md', skillSub: 'skills' }`；不新增指向 `D:\KimiData\...` 的注册项。
- 原因：品牌路径属产品私有运行时目录，升级与每次启动都可能被重建，写进去等于赌它不清理；`~/.agents` 是内核明写的跨工具通用位置，跨版本稳，且技能根与指令文件同根，一处覆盖两件事。不新增 Daimon 注册项是因为 `EDITOR_REGISTRY` 的 `dir` 语义是“相对 TOOLS_HOME”，塞绝对路径会破坏这条约定；真要接 Daimon 走 `editors.json` 自定义条目即可（已支持绝对路径）。
- 顺带修正：`wire` 的 `wired===0` 入口清单原先写死，漏了 Qoder CN / Kimi Code / 通用 .agents 三家，改为从 `EDITOR_ENTRIES` 派生。
- 出处：2026-11-20 对话；实现 `scripts/lib/base.mjs`、`scripts/lib/wire.mjs:237`；自测组 1 新增 `~/.agents/AGENTS.md` 指针断言；版本 0.0.57。

---
  别名：~/.agents、通用入口、跨工具指令、agents 回退
