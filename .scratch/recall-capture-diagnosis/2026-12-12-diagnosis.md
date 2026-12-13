# 召回环节与经验自动沉淀 · 问题诊断（2026-12-12，v2）

- 性质：**只做问题诊断，不含改进方案**。
- 证据来源：本仓 `D:\workSpace\keep-one-memory` 实测（只读命令 + 直接调用纯读检测器函数）+ 仓内既有基线档。
- 标注约定：每条给「缺陷 / 可观察现象 / 涉及场景或模块 / 实际影响」。缺数据支撑的标 **待验证**，并在 §三 集中登记。
- **v2 说明**：经三路独立复审（事实/代码、需求覆盖度、推断强度）后重写。修订清单见 §四，v1 中被证伪或过强的表述已逐条更正，不保留原文。

---

## 零、结论摘要

全文 **43 条**（高 15 / 中 21 / 低 7）：召回 22 条（准确性 6 / 覆盖率 8 / 排序 5 / 效率 3）、沉淀 21 条（提取 5 / 时机 6 / 复用 5 / 质量 5）。此处只列**影响面最大、且最上游**的 12 条，其余见正文。

| # | 问题 | 维度 | 影响面 |
|---|---|---|---|
| 1 | **开场注入通道在当前机器上未启用**：`doctor --hooks` 报 5 个宿主全部「配置 否 / 未安装」，`run/boot.jsonl` 无任何记录 | 召回·覆盖率 | 召回不自动发生，全链退化为「靠 agent 主动跑 recall」 |
| 2 | 经验条目四段被切成 5 个独立检索单元，**两词分属不同段时**查询零命中 | 召回·准确性 | 经验层对最常见的多词查询失效 |
| 3 | 换说法召回 R@5 = 0（官方基线，20 道正例全零命中） | 召回·准确性 | 「记得写过但换了说法」整类失效 |
| 4 | 45% 日志「结论 / 踩坑」为空，近 7 天 4 篇全空 → recall 的 LESSON 通道空转 | 召回·覆盖率 | 开场拿不到「试过什么 / 哪里死了」 |
| 5 | conventions（含已沉淀经验）不在开场注入集 | 召回·覆盖率 | 硬约定每场都要重新发现 |
| 6 | 经验候选检测器在本仓产出恒为 0（72 条结论行仅 5 行可提取） | 沉淀·提取完整性 | HM-03 经验层从未自动产出候选 |
| 7 | 缺词候选 15 条全是命令名/文件名噪声，且恰好顶满 `missingCap` | 沉淀·提取完整性 | 唯一补词通道产出不可用 |
| 8 | 三本复用账（hits / engine / misses）全部不存在 | 沉淀·复用效果 | 「经验有没有被用」无法证明 |
| 9 | 「结论 / 踩坑」为空无任何告警；收尾判据只到「日志文件存在」 | 沉淀·沉淀时机 | 沉淀入口在收尾时刻无机械保底 |
| 10 | 全局偏好层模板写死 `<日期>` 字面量 → 停滞铃不触发 | 沉淀·沉淀时机 | 全局层零沉淀长期不可见 |
| 11 | 别名覆盖 `conventions 8/20` 中 12 条是结构性不可覆盖的经验四段行 | 沉淀·沉淀质量 | 真实 100% 显示 40% |
| 12 | 来源层级与导航/知识不分档，INDEX.md 占满前 5 名（主因 `titleHits`） | 召回·相关性排序 | 导航行压过知识条目 |

---

## 一、召回环节

### 1.1 准确性

#### R-A1【高】经验条目被切成 5 个独立检索单元，跨段查询零命中

- **缺陷**：`searchUnits`（`scripts/lib/markdown.mjs:201-242`）对 `###` 标题只产出 `heading` unit，其下每条 `- 适用 / - 做法 / - 边界 / - 置信度` 因缩进为 0（同级）各自成为独立 `list` unit。整节合并的 `adr` 模式只在 `search.mjs:409` 对 `category === 'decisions'` 生效，`conventions.md` 的经验分区拿不到整节语义。命中判定 `cov = groups.filter(g => hay.includes(k)).length` 作用在**单个** unit 的 `hay` 上，跨 unit 不累计。
- **可观察现象**（实测）：
  - `kom search 导出目录 rmSync` → **0 命中**（`导出目录` 在适用段、`rmSync` 在做法段）
  - `kom search 改工作流 离线校验` → **0 命中**（`改工作流` 在适用段、`离线校验` 在边界段）
  - 对照组 `kom search 经验 rmSync` → **1 命中**（行 27 `- 做法：…rmSync…`）——因为 `hay` 含标题链「… > 经验 / 反模式 > …」，`经验` 与 `rmSync` 落在同一 unit 的 hay 内
  - unit 拆分明细：3 条经验 = 3 个 `heading` + 12 个 `list` = **15 个 unit**
- **涉及场景 / 模块**：经验复用（最高价值场景）；`markdown.mjs searchUnits`、`search.mjs searchMemory` 的 cov 计算、`conventions.md ## 经验 / 反模式`。
- **实际影响**：经验层的四段式结构与 AND 语义在「两个词都只出现在正文、且分属不同段」时冲突——这类查询零命中，并给出「无命中」的确定性措辞。**边界**：若任一查询词出现在标题链里，或两词同段，仍能命中（见上对照组），因此不是「经验层全部失效」，而是「跨段组合查询」这一形态失效。

#### R-A2【高】换说法 / 语义召回为零（官方基线 R@5 = 0）

- **缺陷**：检索只有字面子串 + glossary 双向包含扩展，无语义层。降级轮只在「原词 + 扩展均零命中」后放宽覆盖度，救不了字面零重叠。
- **可观察现象**：`docs/quality/bench/paraphrase-28.baseline.json`（2026-11-20，commit `4c549cc`）记录 **20 道换说法正例 R@5 = 0 / MRR@5 = 0**；控制跑（`q` 换成 `anchor`）R@5 = 1.000 / MRR@5 = 0.975，证明 expect/anchor 接线无误。`docs/quality/README.md:73` 逐字写明「当前 R@5 = 0 是『字面 AND + 空 glossary』的预期读数」。
- **涉及场景 / 模块**：用户「记得写过但换了说法」的全部查询；`search.mjs`、glossary 扩展、零命中降级。
- **实际影响**：这类查询实际 0 召回。连带后果：向量重开判据三条（设计档 `2026-11-18-recall-quality-design.md §二`）中「paraphrase R@5 < 70%」已满足，另两条（语义型漏检 ≥ 20 例、glossary 补救率 < 30%）**因漏检账本为空而无数据**（见 E-R1），判据停在「无样本」。
- **口径边界**：28 题是种子集（正 20 / 负 8），非抽样自真实流量，故「整类失效」只在本集口径内成立。

#### R-A3【中】glossary 扩展只在低命中（< 3）时触发，备选词靠「双向包含」

- **缺陷**：`search.mjs` attempt=1 条件 `if (strict || !expanded || hits.length >= LOW_HIT_MIN) continue`，`LOW_HIT_MIN = 3`（`:31`）；`expandKeywords`（`:215`）仅在 `lt.includes(lower) || lower.includes(lt)` 时生成备选，每词最多 `EXPAND_ALTS_PER_KW = 4` 个、不递归。
- **可观察现象**（实测）：`kom search 接力棒` → **164 处命中 / 16 个文件 / 展示 16 条 / 上限省略 1 条 / 预算省略 147 条**（远超 `LOW_HIT_MIN=3`，扩展轮不触发）；本仓 `glossary.md` 仅 7 条词条（`status` 报 `术语 7 条`）。
- **涉及场景 / 模块**：`search.mjs` 扩展轮、`glossary.md`。
- **实际影响**：对「已有 3 条以上弱命中、但真正想要的那条换了说法」的查询，扩展不会触发——这类查询在主路径和扩展轮都拿不到目标条目。双向包含也不等价于同义（「记忆」与「记忆指纹」互含，但与「召回」无关）。

#### R-A4【中】零命中降级门槛 n ≥ 3，两词查询不降级

- **缺陷**：`DEGRADE_MIN_GROUPS = 3`（`search.mjs:36`）。n=2 时 `ceil(n/2)=1` 等于 OR，故不降级（设计档 §4.7 一记录了实测假阳性理由：冻结负例 `离线凭据 灰度闸` 会由 negP=1 掉到 0）。
- **可观察现象**（实测）：
  - `kom search 接力棒 铁律` → 0 命中，输出中**不存在**任何关于降级门槛的说明行
  - `kom search 接力棒 铁律 不存在的词` → 输出 `! 原查询零命中，已放宽为部分匹配（入列阈值 2/3 组）仍无命中`
- **涉及场景 / 模块**：两词查询（最自然的检索形态）；`search.mjs` attempt=2、`DEGRADE_MIN_GROUPS`。
- **实际影响**：两词零命中时，用户无法从输出区分「记忆里一个词都没有」与「有其中一个词但引擎不做两词放宽」，只能自行减词重试。取舍本身有实测依据，缺口在输出不交代门槛。

#### R-A5【低】单字 CJK 查询丢弃 token，退化为子串匹配

- **缺陷**：`tokenize`（`scripts/lib/tokenize.mjs`）丢弃长度 < 2 的 CJK 串；`snippet` 无 token 时退回子串计数（`search.mjs:88-90`）。
- **可观察现象**（实测）：`kom search 坑` → **86 处命中 / 22 个文件 / 展示 20 条 / 上限省略 66 条**，最大来源 `log/2026-11-26.md（20 条）`。
- **涉及场景 / 模块**：单字查询；`tokenize.mjs`、`search.mjs snippet`。
- **实际影响**：单字查询能命中但排序几乎无区分（无 token 则 BM25 无信号），结果由 tier + 文件顺序决定；`坑` 这类高频单字返回 86 条、展示 20 条，实际可用性取决于用户自己翻页。

#### R-A6【中】Markdown 冲突块不被检索识别，未裁决冲突会返回互相矛盾的重复

- **缺陷**：`<<<<<<<` 冲突标记只在 `scripts/lib/team.mjs:27` 被识别，且仅经 `kom doctor --team` 消费；`markdown.mjs searchUnits` / `search.mjs` / `recall.mjs` 均不识别冲突块——冲突标记两侧会被当作普通正文，各自成为命中。
- **可观察现象**：本仓当前无冲突块（`git status` 干净），故**实际发生频次待验证**；机制上冲突未裁决时同一主题会以「两侧表述」重复入列，且不带任何冲突标记。
- **涉及场景 / 模块**：团队协作（`team.mjs`）、多人/多机并发写记忆层。
- **实际影响**：一旦发生未裁决冲突，检索会同时返回两种互斥结论且不标注，agent 无法判断该采信哪一侧。影响面取决于冲突发生频次。

---

### 1.2 覆盖率

#### R-C0【高】开场注入通道在当前机器上未启用

- **缺陷**：召回有两条入口——宿主 hook 自动注入（`kom boot`，SessionStart 触发）与 agent 主动跑 `kom recall`。前者是设计上的主通道（`references/recall-protocol.md §换编辑器场景` 明确「入口是确定性的，不依赖本 skill 是否被触发」）。
- **可观察现象**（实测）：
  - `kom doctor --hooks` → `开场账本：C:\Users\broke\.keep-one-memory\run\boot.jsonl（尚无记录，重开一个会话再看）`；5 个宿主（WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder CN / Trae CN）**全部「配置 否 / 回执 无 / 未安装」**，DSH 为「配置 否 / 回执 只读」
  - `~/.keep-one-memory/run/` 有 5 个写者回执，**无 `boot.jsonl`**
  - `conventions.md:20`（2026-11-18 条目）自陈：「本客户端（小浣熊桌面端）无 hook、不自动注入 AGENTS.md，靠本约定 + 技能触发兜底开场回忆」
  - 本次诊断中全部 recall 输出均由我手动执行 `kom recall` 得到，无一条来自自动注入
- **涉及场景 / 模块**：每场会话开场；`boot.mjs`、`hooks.mjs`、`doctor.mjs:455-489`、`install.mjs`。
- **实际影响**：召回在**最上游**就已经断了——不是「注入内容不全」，而是「注入不发生」。R-C1 / R-C2 / R-C4 描述的都是「注入内容」层面的缺陷，若通道本身未启用，这些缺陷在实机上根本不会显现。整条链路实际退化为「agent 记得手动跑 recall 才有召回」，而 `search` 近 30 天使用 0 次（E-R1）说明这个兜底也不稳定。
- **待验证**：`open-loops.md` 备注写「hook status 14 个宿主配置已装（含妙手双账号）」「UG-05 真机落盘待用户放行」，与 `doctor --hooks` 的「5 个宿主全部未安装」**直接矛盾**。二者口径差异的原因（不同机器？UG-05 repair 未落盘反而清掉了？doctor 读的配置路径与 hook 实际读的不同？）**未查明**，故「14 个已装」与「0 个已装」哪个是当前真相待验证。可确定的是：**本机此刻 boot.jsonl 无记录，自动注入未生效**。

#### R-C1【高】recall 开场的 LESSON 通道空转（近 7 天 0 条）

- **缺陷**：`recall.mjs:338` 从日志 `## 结论` 分区抽 LESSON，条件为 `lessons < 1`（每篇只取 1 条、70 字）。抽取实现正确，输入为空。
- **可观察现象**（实测）：
  - 近 7 天 4 篇日志（12-05 / 12-08 / 12-11 / 12-12）的 `## 结论 / 踩坑` 分区**全部为空** → recall 输出 7 条 `SUMMARY`、**0 条 `LESSON`**
  - 全量 20 篇日志中 **9 篇（45%）结论段为空**
  - 12-01 当天起算共 8 篇、其中 6 篇为空；不含 12-01 的后续 7 篇中 5 篇为空
  - 结论条数与完成条数背离：11-26 为 20 条结论 / 2 条完成（峰值），12-12 为 0 条结论 / 5 条完成
- **涉及场景 / 模块**：开场恢复上下文；`recall.mjs` 近 7 天摘要、`loops.mjs` 日志骨架。
- **实际影响**：开场注入里「试过什么 / 哪条死了 / 为什么改道」这一档长期缺席，下一场只能拿到交付流水（版本号、测试计数）——即 `capture-rules.md` 所称的「只交结果」形态。根因在写入侧（E-T1 / E-A3 与本条**共用同一份证据**，不重复计入独立问题数）。

#### R-C2【高】conventions（含经验分区）不在开场注入集

- **缺陷**：recall 只注入 全局 2 文件（profile / coding-style）+ `INDEX.md`（标 `NAV`）+ `open-loops.md` + 近 1 日志；`conventions.md` / `decisions.md` / `glossary.md` 只给一行 `# 按需：kom search <关键词>…或直接读 glossary.md / conventions.md / decisions.md / toolchain.md`。
- **可观察现象**（实测）：完整 recall 输出中**无任何 conventions.md / decisions.md 的正文注入行**；已沉淀的 3 条经验（发布仓重导出删 .git / action SHA 形似不等于真实 / 同名分区可能不止一个）开场不可见。该行提示里含 `conventions.md` 字样，但只是路径，不是内容。
- **涉及场景 / 模块**：每场会话开场；`recall.mjs renderRecall`、`references/recall-protocol.md` 步骤 3。
- **实际影响**：「在本项目就按这个来」的硬约定与已沉淀经验，每场会话都要靠 agent 主动检索或主动打开文件才能发现。叠加 `search` 近 30 天 0 次（E-R1），实际发现概率很低。**注**：`recall-protocol.md` 明写这三份文件「不全量读，仅在涉及代码风格、架构取舍、环境命令时按需检索」——这是有意的取舍，本条记录的是该取舍的实际后果，不是判定它错。

#### R-C3【中】`owners.md` 不在检索目标内

- **缺陷**：`layerTargets`（`search.mjs:141-156`）只枚举 `PROJECT_FILES`（INDEX / glossary / decisions / conventions / open-loops）+ 两个归档 + `log/` + `log/archive/` + `batches/`，输出 35 项，**无 `owners.md`**。
- **可观察现象**（实测）：`kom search owners` → 4 条命中，分布为 `INDEX.md` 1 条、`decisions.md` 1 条（`行210-218`）、`log/2026-11-18.md` 1 条、`log/2026-11-20.md` 1 条——**全部是提及 owners 的其他文件，`owners.md` 本身 0 命中**。
- **涉及场景 / 模块**：团队协作面（冲突块 / owners 声明 / 协作卫生）；`search.mjs layerTargets`、`team.mjs`。
- **实际影响**：owners 声明只能通过 `kom doctor --team` 读取，检索路径不可达。影响面小（`owners.md` 为可选声明，`coldFiles` 已把它列入 `NON_KNOWLEDGE` 排除集），但输出层不提示该文件不在范围内。

#### R-C4【中】摘要注入按 120 字符硬截断，关键尾部信息丢失

- **缺陷**：`BATON_DIGEST_CLIP = 120`（`recall.mjs:99`），`clipLine` 直接 `slice(0, n) + '…'`，不按语义边界。
- **可观察现象**（实测 recall 输出）：
  - 「下一步」第 1 条被截在 `…；前…`，丢掉了 `前置已清：安装点均 0.0.121`
  - 「现场」行被截在 `~/.agents/AGE…`
  - 本仓「下一步」共 7 条，逐条看：第 1 条被截断，其余 6 条完整
- **涉及场景 / 模块**：接力棒 > `budget.batonDigestKB`（默认 4KB）时的摘要注入；`recall.mjs batonDigest`。本仓接力棒 5.8KB 已处于摘要模式。
- **实际影响**：`capture-rules.md` 要求焦点行写「水位 + 下一步单元 + 闭环残留」三样，本仓第 1 条恰好在 120 字符后带「前置已清」这一闭环残留，被截掉。7 条里 1 条受影响，属长尾而非普遍。

#### R-C5【低】`--scope` 没有 conventions / glossary / INDEX 的收窄出口

- **缺陷**：`SCOPES = ['all','decisions','open-loops','logs','batches','archive']`（`search.mjs:57`）。`targetMeta`（`:66-79`）把 `INDEX.md` / `conventions.md` / `glossary.md` 一律归入 `category: 'other'`。
- **可观察现象**（实测）：`kom search 经验 --scope decisions` → 0 命中（经验在 conventions，不在 decisions）；想只看「经验」必须用 `--scope all` 再翻页，或直接打开文件。
- **涉及场景 / 模块**：检索收窄；`search.mjs SCOPES`、`targetMeta`。
- **实际影响**：R-S2 的「用 `--scope` 收窄」这一条继续查看建议，对 conventions / glossary / INDEX 三类文件**不可用**；命中被截断时（如 `search 经验` 省略 7 条）缺少可执行的收窄手段。

#### R-C6【中】结论按「1 条 / 天」截断，且不报剩余条数

- **缺陷**：`recall.mjs:338` 的 `lessons < 1` 限制每篇日志只注入 1 条 LESSON；7 天摘要段在截断时不输出「其余 N 条」计数（「下一步」段有 `前 7/7 条` 这类计数，LESSON 段没有）。
- **可观察现象**（实测）：`log/2026-11-18.md` 的 `## 结论 / 踩坑` 有 **11 条**结论，recall 只注入其中 1 条，且输出中无任何「另有 10 条」提示。
- **涉及场景 / 模块**：开场注入；`recall.mjs` 近 7 天摘要渲染。
- **实际影响**：结论丰富的日子（11-18 的 11 条、11-26 的 20 条）在开场被压成 1 条，且用户看不出被压掉了多少——`budget.logTailLines` / `budget.nextInjectItems` 都有上限提示，LESSON 没有。

#### R-C7【低】search 不覆盖 `local/` 与仓库代码

- **缺陷**：`layerTargets` 不枚举 `local/`；输出文案明示「检索只覆盖共享记忆层，local/ 个人层与仓库代码不在范围内」。
- **可观察现象**：`kom search` 对 `local/` 下任何内容（含 `local/harvest/` 候选区）均 0 命中。
- **涉及场景 / 模块**：harvest 候选区、本地待补证据。
- **实际影响**：属**有意边界**（local/ 可能含未脱敏原文），不计为缺陷。记录在此是因为连带后果：`local/harvest/` 里的待提炼知识不可检索（本仓该目录不存在，harvest 从未跑过，见 E-T6）。

---

### 1.3 相关性排序

#### R-S1【高】导航与知识不分档，INDEX.md 占满前 5 名（主因 `titleHits`，非 tier）

- **缺陷**：排序键 `stateRank → tier → cov → titleHits → exactTier → bm25 → order → start`（`search.mjs:486-490`）。`targetMeta`（`:77`）的 `tier` 只分四档：知识层 0 / 日志 1 / 批次卡 2 / 归档 3——`INDEX.md`（`category: 'other'`）与 `decisions.md` / `conventions.md` **同为 tier 0**，排序键中**无任何字段区分「导航」与「知识」**。而 `recall.mjs:291` 把 INDEX 标成 `mode: 'nav'`。
- **可观察现象**（实测 `kom search 记忆`）：91 处命中 / 展示 17 条，**rank 1–5 全是 `INDEX.md`**；真正的知识条目落在 rank 38（`decisions.md`）、rank 40（`conventions.md`）、rank 42（`glossary.md`）。
- **机制归属**：**主因是 `titleHits`**（`search.mjs:449`），不是 tier。INDEX 标题为「keep-one-memory · 记忆索引」→ 其每个 unit 的 `titleHits = 1`；decisions / conventions 的条目标题不含「记忆」→ `titleHits = 0`。`titleHits` 在 `bm25` 之前生效（`:489`）。tier 只是「INDEX 与知识同档」的**前提条件**，本身不产生排序差异；`SEARCH_PER_FILE_SHOWN = 5` 是把「前 5 名被 INDEX 占满」放大的因素。
- **涉及场景 / 模块**：任何高频词查询；`search.mjs targetMeta` / 排序键 / `titleHits` 计算、`recall.mjs` 的 `mode: 'nav'` 标记。
- **实际影响**：导航目录的结构行压过知识条目，且每文件 5 条上限让 INDEX 独占前 5 个名额，用户需要翻到 38 名才能看到第一条决策。

#### R-S2【高】每文件 5 条上限 + 经验按行切分 = 同一条经验自我挤占

- **缺陷**：`SEARCH_PER_FILE_SHOWN = 5`、`SEARCH_MAX_SHOWN = 20`（`search.mjs:28-29`）；超限只 `continue` 计数，不记录被省略的条目。
- **可观察现象**（实测）：
  - `kom search 经验` → conventions.md **12 条命中**（3 条经验 × 4 段）**只展示 5 条**，`上限省略 7 条`，最大来源点名 `conventions.md（12 条）`
  - `kom search 反模式` → **13 处命中 / 展示 6 条 / 上限省略 7 条**
  - `kom search 接力棒` → 164 处命中 / 展示 16 条 / **预算省略 147 条**（stdout 12000 字节预算先于 20 条上限生效）
- **涉及场景 / 模块**：经验分区检索、长日志检索；`search.mjs cmdSearch` 的 per-file 配额与 stdout 预算。
- **实际影响**：一条经验的四段占掉 4 个名额，3 条经验即吃光单文件配额，同文件其他命中全部消失。省略统计只给「最大来源 + 条数」，不点名被省略的条目，用户无法判断丢的是不是自己要的那条。与 R-A1 同一根因（经验按行切分）。

#### R-S3【中】BM25 尾部降级：候选 > 200 时尾部条目分数恒 0

- **缺陷**：`BM25_MAX_DOCS = 200`（`search.mjs:49`），超出部分直接 `h.exactTier = 0; h.bm25 = 0`（`:485`），按 `legacy` 顺序垫底。
- **可观察现象**：本仓当前**未触发**——常规查询最大 164 命中（`search 接力棒`），`--all` 162 命中，`bm25Tail` 均为 0。规模曲线已有实测：`bench --scale` 1k / 5k / 20k 条目热读 p95 = 19 / 42 / 134 ms（`.keep-memory/log/2026-11-17.md:11`、`docs/quality/history.jsonl:5`，0.0.32 记录）。`search.mjs:473` 注释记「实测 5k 命中全量打分把 P95 从 185ms 拉到 298ms（> ×1.15 预算）」。
- **涉及场景 / 模块**：命中数 > 200 的查询；`search.mjs`、`bm25.mjs`。
- **实际影响**：本仓规模下不触发，但分支存在：一旦某查询命中 > 200，尾部条目失去相关性信号，排序退化为文件顺序。**本仓达到该规模的场景待验证**（现有最大查询 164 命中，`--all` 162，均未过线）。

#### R-S4【中】主路径 `cov` 恒为 n/n，该排序档位在主路径不产生区分

- **缺陷**：代码自陈（`search.mjs:466`）「覆盖度（RQ-2）只在降级轮有区分度：主路径入列即全组命中，cov 恒为 n/n，故旧排序结果不变」。主路径实际靠 `titleHits → exactTier → bm25` 分高下。
- **可观察现象**：`kom search 记忆 指纹 对账` → 仅 1 条命中（glossary 的 MEMVER 行），`cov = 3/3`；无法通过 `cov` 区分该条与其他未命中条目。
- **涉及场景 / 模块**：主路径排序；`search.mjs` 排序键。
- **实际影响**：`cov` 这一档位在主路径是空转的排序键；意味着「三个词中命中两个」的条目在主路径**根本不会入列**（`minCov = groups.length`），不存在「高覆盖但未全中」的中间态可供排序——排序压力全部落在 `titleHits` 一个信号上（与 R-S1 同源）。

#### R-S5【低】别名行可能在 snippet 中先于结论行展示

- **缺陷**：`snippet`（`search.mjs:82-127`）按命中 token 数挑展示行，别名行与结论行同权；设计档 §3.7 明记「本轮不改」。
- **可观察现象**：本仓 `decisions.md` 31/31 全部带别名，但未观察到「只显示别名行」的案例（本次诊断抽查的 20+ 条命中中，展示行均为结论行或正文行）。
- **涉及场景 / 模块**：`decisions.md` / `conventions.md` 带别名条目的片段渲染。
- **实际影响**：**未观察到实际发生**。风险存在于机制层（无降权规则），影响面取决于片段预算是否足以同时容纳结论行。

---

### 1.4 响应效率

#### R-E1【中】每次 search 全量读盘解析，无索引无缓存

- **缺陷**：`searchMemory` 三轮循环对每个 target `readText` + `searchUnits` 全量解析；`bm25.mjs` 的 `DOCS` WeakMap 只在单次检索内复用，不落盘、不跨进程。
- **可观察现象**（实测，本仓 34 文件 / 182KB；含 Node 冷启动）：
  - 单次 `kom search 记忆`：**230–245 ms**（两次独立测量：209–227 / 230–245；v1 记录的 294–306ms 为首次测量，偏高约 20%，已更正）
  - `kom recall`：**369–399 ms**（v1 记 408–431ms，同样偏高）
  - 零命中（触发三轮）：**187–218 ms**
  - 一次 `search 记忆` 解析 **38 文件 / 217,801 字节**
  - 一次 `search --all`：**248 ms**
- **涉及场景 / 模块**：所有检索；`search.mjs`、`recall.mjs`、`bm25.mjs`。
- **实际影响**：延迟中 Node 冷启动占固定开销（零命中 187–218ms vs 有命中 230–245ms，差值约 30ms 即渲染与观测落盘）。读盘量随记忆层体积线性上升；真实项目层（含归档 / 日志 / 批次卡）的规模曲线**未测**——`bench --scale` 的 1k/5k/20k 是沙箱口径（19/42/134ms），与本仓「34 文件 182KB → 230ms」不可直接换算。

#### R-E2【中】零命中查询读盘轮次 2 → 3

- **缺陷**：三轮（主路径 / 扩展 / 降级）各自全量扫一遍。设计档 §4.6 自陈「最坏情况（某查询每次都零命中）读盘轮次由 2 增至 3，同阶」。
- **可观察现象**（实测）：零命中查询耗时 187–218ms，与有命中查询 230–245ms 同阶（差值为渲染开销）。
- **涉及场景 / 模块**：零命中查询；`search.mjs` attempt 循环。
- **实际影响**：单次成本同阶，但零命中查询（漏检账本的唯一来源）每次付 3 遍读盘；在记忆层长期增长后，这一档的相对成本会先于其他查询显现。

#### R-E3【低】`--all` 扫登记册全部项目层，且登记册含 2 条 selftest 死路径

- **缺陷**：`searchMemory` 在 `all` 时遍历 `registryRows()` 全部项目。
- **可观察现象**（实测）：`registryRows()` = **5 条**，其中 2 条是 `%TEMP%\kom-selftest-*\proj` 临时目录（已不存在）；`search 记忆 --all` = **248 ms**（vs 常规 230–245ms，增量约 20ms），扫 53 文件 / 303,920 字节 / 162 命中。
- **涉及场景 / 模块**：`--all` 跨项目检索；`registry-read.mjs`、`registry.mjs`。
- **实际影响**：性能影响可忽略（+20ms）；真实问题是登记册本身被 selftest 残留污染——`--all` 会尝试读 2 个不存在的项目层（读失败静默跳过，但 `skippedUnreadable` 计数与输出可信度受影响）。`kom improve` 的 IMP-DEPLOY 提案与 `--all` 的「最大来源」统计都会被这两条拖累。

---

## 二、经验自动沉淀

### 2.1 经验提取完整性

#### E-A1【高】经验候选检测器在本仓产出恒为 0

- **缺陷**：`findExperienceCandidates`（`reflect-read-extra.mjs:305-382`）只扫 `## 结论` 分区（`:350`），只认两类 token——反引号内标识符（须过 `expTokenWorthy`：`/^[A-Za-z][A-Za-z0-9_.-]{2,}$/` 且含 `.`/`_`/`-`，或首字母后有大写，或匹配 `^E[A-Z]+$`）+ 裸错误码 `\bE[A-Z]{2,}\b`（`:356/360`）；要求跨 ≥ `reflect.expMinDays`（默认 2）个**不同日期**重复，且经验分区未收录。
- **可观察现象**（实测，直接调用检测器）：`经验候选 total: 0`。逐行统计 20 篇日志：
  - 「结论 / 踩坑」条目行 **72 条**
  - 含反引号的行 **6 条**
  - 能提出 worthy token 的行 **5 条**（`scan.entries = 5`）
  - 跨 ≥ 2 天重复的 token **0 个**
- **涉及场景 / 模块**：`kom reflect` 经验候选、`reflect-read-extra.mjs`、`conventions.md ## 经验 / 反模式`。
- **实际影响**：HM-03 经验条目层（0.0.115 落地）在本项目**对现有语料无输出**。`conventions.md` 现有 3 条经验是 0.0.115 手工回填的（`log/2026-12-03.md` 记「本仓回填 3 条真实经验」），不是检测器发现的。**口径边界**：本项目 `kom status` 报「还没跑过 kom reflect」，自动路径从未被真正执行；「产出为 0」是直调检测器（纯读函数，与调用路径无关）的结果。

#### E-A2【高】提取规则要求代码标识符形态，纯中文经验提不出 token

- **缺陷**：`expTokenWorthy` 要求 token 具备代码标识符形态（含 `.`/`_`/`-`、驼峰、或 `E大写`）。纯中文结论（如「改『恢复 vs CAS』顺序必须先看有没有既有组在守那条承诺」）无法产生任何 token。
- **可观察现象**（实测）：`log/2026-12-03.md` 结论段整段是中文教训（① 改「恢复 vs CAS」顺序… ② 自测组构造崩溃现场要按真实序列… ③ 升版必须四处同步… ④ 分区标题正则用 `\s*` 而非 `\s+`），`findExperienceCandidates` 对其产出 **0**。这四条恰是最该沉淀成经验的内容。
- **涉及场景 / 模块**：中文项目的经验沉淀；`reflect-read-extra.mjs expTokenWorthy`。
- **实际影响**：中文教训是 72 条结论行的主体（仅 6 行含反引号），检测器对主体部分无输出。`references/capture-rules.md` 的信号清单把「踩坑结论：原来是因为…、排查后定位的根因」列为**高置信**信号，该清单未要求经验带代码标识符——两条规则的适用范围不一致，结果是「按 capture-rules 写的中文结论」落在 `expTokenWorthy` 的盲区里。
- **口径边界**：本条只主张「纯中文结论在该检测器的定义下 100% 不产生候选」，不主张「这些结论都应被自动沉淀」。

#### E-A3【中】上游输入枯竭：45% 日志结论段为空

- **缺陷**：无代码缺陷归属（写入侧未按 `capture-rules` 落「踩坑结论」），本条记录的是输入分布。
- **可观察现象**（实测，逐篇统计 20 篇日志的 结论条数 / 完成条数）：

  | 日期 | 结论 | 完成 | | 日期 | 结论 | 完成 |
  |---|---|---|---|---|---|---|
  | 11-15 | 6 | 33 | | 11-27 | 7 | 3 |
  | 11-16 | **0** | 2 | | 11-28 | **0** | 6 |
  | 11-17 | **0** | 9 | | 12-01 | **0** | 5 |
  | 11-18 | 11 | 15 | | 12-02 | 4 | 15 |
  | 11-20 | 3 | 14 | | 12-03 | 1 | 12 |
  | 11-21 | 9 | 15 | | 12-04 | **0** | 1 |
  | 11-22 | 1 | 1 | | 12-05 | **0** | 1 |
  | 11-24 | 2 | 14 | | 12-08 | **0** | 2 |
  | 11-25 | 8 | 10 | | 12-11 | **0** | 4 |
  | 11-26 | 20 | 2 | | 12-12 | **0** | 5 |

  加总校验：结论列 = 6+0+0+11+3+9+1+2+8+20+7+0+0+4+1+0+0+0+0+0 = **72** ✓；空段 9 篇 ✓
- **涉及场景 / 模块**：经验提取、recall LESSON 注入、漏检裁决三条链路的共同上游。
- **实际影响**：12-01 起 8 篇中 6 篇结论段为 0。**是否构成「退化趋势」待验证**——表格是横截面，11 月（11-26 的 20 条为峰值）与 12 月的差异也可能只是工作类型差异（12 月以发版与部署为主）；缺少「每篇日志对应工作类型」的标注，无法把条数下降归因为沉淀纪律松弛。

#### E-A4【中】缺词候选 15 条全是噪声，且恰好顶满 `missingCap`

- **缺陷**：`findMissingTerms`（`reflect-read-extra.mjs:225-295`）按「ASCII 标识符 ≥ `reflect.tokenMinFiles`(3) 个日报 / 「」引用术语 ≥ `reflect.quotedMinFiles`(2) 个日报」计数；停用词表 `reflect.stopwords` 是英文通用词 + 少量技术词（`the/and/md/json/test/echo/const`…），不含命令名 / 文件扩展名 / 分支名 / 项目名。
- **可观察现象**（实测，直接调用检测器）：输出 15 条
  `check(17) kom(14) mjs(14) doctor(12) hook(12) status(12) master(11) origin(11) search(11) commit(10) config(10) keep-one-memory(10) decisions(9) git(9) INDEX(9)`
  ——**全部是命令名 / 文件扩展名 / 分支名 / 项目名，无一条是真术语**。`reflect.missingCap = 15` 恰好被顶满。**未截断前的达标候选约 115 个**（按同一计数规则复算），即 cap 把 115 压到 15，而留下的 15 个按文件数排序恰好全是高频噪声——真术语（若存在）若排在第 15 名之后会被直接丢弃。`learnedSkipped = 0`。
- **涉及场景 / 模块**：`kom reflect` 缺词候选、`kom reflect --apply --words`、`glossary.md`。
- **实际影响**：缺词通道的产出无法直接使用；`applyAppendMissingTerms` 会把这些词登记成 glossary「待补定义」行——噪声进术语表，而 glossary 正是 `expandKeywords` 的唯一扩展源（与 R-A3 叠加影响检索准确性）。本仓 glossary 现存 7 条全部是真术语、**无「待补定义」行**，说明 `--apply --words` 未跑过（与「reflect 从未跑过」一致）。

#### E-A5【中】经验 / 缺词检测器只扫 `log/` 日报，不扫归档与批次卡

- **缺陷**：`findExperienceCandidates` 与 `findMissingTerms` 都只 `readdirSync(logDir).filter(/^\d{4}-\d{2}-\d{2}\.md$/)`（`reflect-read-extra.mjs:311` / `:228`）；归档目录 `log/archive/`（月度合并）与 `batches/`（8 张批次卡）不在扫描范围。
- **可观察现象**：机制可确定（代码只 readdir `log/`，不递归子目录）；`log/archive/` 目录当前**不存在**（日志未达 `budget.logMergeDays = 90` 天或 512KB 总量）；`batches/` 有 8 张卡，均不在扫描范围。
- **涉及场景 / 模块**：`kom reflect` 缺词与经验候选、`tidy` 的月度合并。
- **实际影响**：归档一旦发生（90 天后），其中的结论将永久退出经验提取与缺词统计；批次卡的结论从未进入统计。**影响量待验证**（本仓尚无归档日志，无法测损失比例）。

---

### 2.2 沉淀时机

#### E-T1【高】「结论 / 踩坑」为空无任何告警，收尾判据只到「日志文件存在」

- **缺陷**：`wrapupGap`（`wrapup.mjs:42`）的判据是 `if (exists(path.join(proj.memDir, 'log', `${today}.md`))) return []`——日志文件存在即视为已收尾，不看分区内容。`kom log` 默认写 `## 完成`，只有 `--note` 才写 `## 结论 / 踩坑`（`loops.mjs:274`）；带 `--note` 时**不催焦点**（`loops.mjs:308-311`：「知识类（--note）与焦点无关，不催——避免狼来了」），不带 `--note` 时只警告「未刷新焦点」。
- **可观察现象**（实测）：9 篇结论段为空的日志**未触发过任何提示**；`kom status` 输出中**无「结论段空」指标**；`kom log` 的提示文案只涉及「有没有今日日志」与「有没有刷新焦点」。
- **涉及场景 / 模块**：收尾写日志；`wrapup.mjs`、`loops.mjs cmdLog`、`recall.mjs wrapupNote`。
- **实际影响**：经验沉淀的入口（结论段）在收尾时刻无内容级保底——机械层只保证「有日志文件」，不保证「有结论」。`capture-rules.md` 把「踩坑结论」列为高置信信号并要求落 log，但写入路径上不存在「本场还没写结论」的提示。
- **澄清**：并非「没有任何机械保底」——`wrapupNote` 会按文件存在性推一次；缺口在**内容维度**（分区是否为空）。

#### E-T2【高】经验候选「只报告不写入」，落盘动作完全由 agent 承担

- **缺陷**：`reflect-project.mjs:261` 注释逐字：「待沉淀经验（HM-03）：只报告，不自动写入——经验条目要四段语义，机械写只会造噪音」；报告行（`:109`）逐字写「只报告不写入」。
- **可观察现象**：`kom reflect` 报告列出候选后，需 agent 手写四段式（适用 / 做法 / 边界 / 置信度）并落 `conventions.md`；`--apply` 只处理「重复结论」与「缺词登记」，不含经验候选。
- **涉及场景 / 模块**：`kom reflect`、`reflect-project.mjs buildReport` / `runProjectReflect`。
- **实际影响**：候选到条目的最后一步无机械保障。**口径边界**：本项目尚无任何经验候选产出（E-A1），故「无人推进」目前只是链路属性，不是已发生的损失；`conventions.md` 3 条经验由 0.0.115 手工回填，说明人工路径可行，但没有频次数据。

#### E-T3【中】reflect 没有触发点，只靠开场轻推

- **缺陷**：`recall.mjs:370-375` 注释「反思时机（R3）：没有天然触发点，靠开场这个必经点轻推一次」。
- **可观察现象**（实测）：`kom status` 输出 `! 本项目还没跑过 kom reflect（深度反思）：批次关闭后或每周跑一次，候选只报告、处置归 agent`；`.scratch/kom-usage-gaps/spec.md:101` 记录「reflect：自身 17 天未跑、lens 14 天未跑、Lovebird 从未跑」。
- **涉及场景 / 模块**：全部自动沉淀检测器（重复结论 / 老化 / 缺词 / 漏检 / 经验候选 / 冷条目 / supersedes 对账）的运行频次。
- **实际影响**：整条自动沉淀链路的启动取决于 agent 是否响应开场提示。本项目实测为「从未跑过」，故 E-A1 / E-A4 / E-Q1 等检测器的结论都建立在「直调函数」而非「真跑命令」上。

#### E-T4【高】全局偏好层模板写死 `<日期>` 字面量 → 停滞铃不触发

- **缺陷链**：
  1. `templates/global/profile.md:8` 写出 `- <日期> · 沟通语言：中文。出处：init`——日期是**字面量占位符**
  2. `globalFreshness()`（`prefs.mjs:279`）用 `/^- (\d{4}-\d{2}-\d{2}) ·/gm` 匹配 → `<日期>` 不匹配 → **返回 null**
  3. `recall.mjs` 的 `if (fresh && !staleDismissed())` 条件不成立 → 停滞铃不触发
- **可观察现象**（实测）：
  - `~/.keep-one-memory/profile.md` 只有 1 条 `- <日期> · 沟通语言：中文。出处：init`，其余 4 个分区全是 HTML 注释示例
  - `coding-style.md` / `toolchain.md` **零条目**，全部是注释示例
  - `kom status` 输出无「全局偏好层 N 天未进新条目」warn；`全局最后更新：2026-12-12（projects.md）` 指的是登记册，不是偏好层
  - 完整 recall 输出中同样无停滞铃
- **涉及场景 / 模块**：`kom init --global`、`kom recall` / `kom status` 的偏好层停滞铃、`prefs.mjs globalFreshness`。
- **实际影响**：全局偏好层自 init 以来零真条目，唯一的机械保底因日期格式不匹配而不触发。**澄清**：(a) 不是「永久」——一旦有人写入一条真日期条目，铃即恢复；(b) `kom status` 已打印 `全局时效：扫描 3 文件 / 0 条目`，客观上暴露了「0 条目」，可辨识度低而非完全不可见；(c) 其他可致静默的路径（`staleDismissed()` 为真、`gap ≤ 14` 天）在本机均不成立（`.stale-dismiss.json` 不存在）。

#### E-T5【中】全局偏好写入需人工 `--approve`，agent 不能代批

- **缺陷**：`references/capture-rules.md`：「`pref` 默认只写本地待审队列，本人在交互终端执行 `kom pref --approve <编号>` 后才写入全局；agent 自传 `--confirm` 或非交互环境不能代批」。
- **可观察现象**（实测）：`~/.keep-one-memory/` 下 `profile.md` / `coding-style.md` / `toolchain.md` 均零真条目；`pref-baseline.json` 存在（188B），无待审队列文件。
- **涉及场景 / 模块**：跨项目经验提升（promote）链路的最后一步；`prefs.mjs`。
- **实际影响**：人工闸门本身是合理设计（全局层跨项目生效）。实际后果可确定：全局层至今 **0 条**。**吞吐是否「为 0」待验证**——无待审队列历史账本，无法区分「从未提交」与「提交后未批准」。

#### E-T6【中】harvest 候选区只提示不推进

- **缺陷**：`runHarvest` 产物落 `local/harvest/`，需 agent 按 `capture-rules` 提炼后手工归档 / 删除；`status` 只 `warn` 候选文件数。
- **可观察现象**（实测）：本仓 `local/harvest/` 目录**不存在**（harvest 从未跑过）。
- **涉及场景 / 模块**：现成知识采集（AGENTS.md / CLAUDE.md / .cursorrules / `.workbuddy/memory` / git 近史）；`harvest.mjs`。
- **实际影响**：本仓 AGENTS.md 里确有可采集内容（`## 代理技能` 三节、`keep-one-memory:start` 块外的项目约定），但从未采集。**是否属缺陷待验证**——`references/harvest.md` 有专门章节，但开场注入与收尾提醒均不涉及它，无法判断它是否属设计内的常规流程。

---

### 2.3 复用效果

#### E-R1【高】三本复用账全部不存在，近 30 天零复用信号

- **缺陷**：复用信号依赖三本 append-only 账本——`hits.jsonl`（agent 显式引用）、`engine.jsonl`（引擎侧消费）、`misses.jsonl`（零命中起账）。三本都由「命令执行时顺手落盘」驱动，无独立采集点。
- **可观察现象**（实测）：`.keep-memory/local/reflect/` 只有 `health.jsonl`（8 行）/ `metrics.jsonl`（5 行）/ `presented.jsonl`（3 行）；**`hits.jsonl`、`engine.jsonl`、`misses.jsonl` 均不存在**。
- `kom status` 输出：
  - `命中反馈：近 30 天无记录`
  - `展示信号（近 30 天）：recall 3 次 · search 0 次 / 展示 0 条 · 自动文件级命中 0 次`
  - `eval 查询集：无`
  - 漏检账本一行**未出现**（total = 0）
- **涉及场景 / 模块**：冷记忆判定、命中反馈、漏检账本、引擎消费、反思质量度量五条链路；`hits.mjs` / `engine.mjs` / `misses.mjs` / `reflect-eval.mjs`。
- **实际影响**：无法回答「经验有没有被复用」。连带后果可确定：(a) 向量重开判据第一条（语义型漏检 ≥ 20 例）无法凑齐（见 R-A2）；(b) `coldFiles` 无分母，冷记忆判定无法产出；(c) `scanEntryLifecycle` 的冷条目退化为「从未被展示」口径（代码已显式交代该退化，`lifecycle.mjs` 头注 ④）。
- **口径边界**：三账不存在 ≠ 机制失效。机制代码完整，缺的是**触发**——`search` 30 天 0 次意味着 `metrics`/`presented` 的 search 行也不会产生，`misses` 自然为空；`engine` 只在 glossary 扩展生成备选词时落账，而扩展只在低命中时触发。**根因归到 R-C0 与 E-T3**（命令不跑），不是账本实现有缺陷。

#### E-R2【高】`usedAuto` 结构性恒零：要求日志正文恰好出现 `.md` 文件名

- **缺陷**：`usedFilesFromText`（`presented.mjs:124-130`）用 `MD_NAME_RE = /([\w\u4e00-\u9fff.-]+\.md)/gi`（`:122`）从 log 摘要抓 `.md` 文件名，与 `searchPresented` 的文件集合求交；而 `searchPresented`（`:107`）**只认 `cmd === 'search'` 的行**。
- **可观察现象**（实测）：`metrics.jsonl` 5 条 log 记录全部 `presented: 0, presentedFiles: 0, usedAuto: 0, usedFiles: []`——因为 `presented.jsonl` 里只有 3 条 recall 行、**0 条 search 行**，`usedAuto` 在没跑过 search 时必然为 0。
- **涉及场景 / 模块**：`kom log` 的展示-使用派生；`presented.mjs`、`loops.mjs cmdLog`。
- **实际影响**：即便经验被真正复用（agent 读了 conventions 并照做），只要日志摘要里没写 `.md` 文件名就不计数；反之只要写了文件名就算「用了」。该指标既漏报也误报，且在 search 使用率为 0 时结构性恒零——它无法回答「经验有没有被用」。这是**度量口径**问题，与 E-R1 的「无数据」是两个层次。

#### E-R3【中】显式 `hit:` 记账依赖 agent 自觉，且指纹因编辑失效

- **缺陷**：`recordHits`（`hits.mjs`）校验 `fingerprintExists`——内容一改指纹即变，id 失效不入账；`kom log` 只在 `hit.invalid.length` 时 warn。
- **可观察现象**：本仓 0 条 hit 记录；`.scratch/kom-usage-gaps/spec.md:100` 记录「命中反馈：自身 7 次 / 2 文件，lens 4 次 / 4 文件，其余项目无记录」（对照 15 个项目）。
- **涉及场景 / 模块**：`kom log` 正文、`hits.mjs`、`coldFiles`。
- **实际影响**：活记忆 / 冷记忆判定没有分母。约定写在 `conventions.md`（`hit: <文件>:<行>`），但该约定属于「需要记住才能执行」的类型，没有机械触发点。

#### E-R4【中】经验分区无别名，检索侧也无专门加权

- **缺陷**：`capture-rules.md` 的别名纪律覆盖 `decisions.md` / `conventions.md` / `glossary.md` 的**条目**，未点名经验分区；`exp` 标记只影响展示（状态行标 `· 经验`，`search.mjs:457-458`），不参与排序。
- **可观察现象**（实测）：`conventions.md` 经验分区 12 个 unit **0 个带别名**；`kom search 经验` 的命中状态行为 `状态：当前/未标记废弃 · 经验`，但排序位置由 `titleHits` 与 `bm25` 决定，`exp` 不参与。
- **涉及场景 / 模块**：经验条目召回；`search.mjs` 排序键、`recall.mjs aliasCoverage`。
- **实际影响**：经验条目既不能靠别名被换说法命中，也不因「是经验」而在排序上优先。二者叠加，使经验在检索结果里既不占优也难以被同义命中。

#### E-R5【低】冷记忆与冷条目两套口径并列，可能造成误读

- **缺陷**：`coldFiles`（文件级 / 30 天 / 需 hit 或 engine 消费）与 `scanEntryLifecycle`（条目级 / 90 天 / 需 presented 展示）两套口径并存；代码注释明写「不评分不排序」「冷 ≠ 无用」。
- **可观察现象**：两套账均无数据（`hits.jsonl` / `engine.jsonl` 不存在，`presented.jsonl` 无 search 行），故两者当前都不产出冷清单。
- **涉及场景 / 模块**：`hits.mjs coldFiles`、`lifecycle.mjs`、`kom status` / `kom reflect --cold`。
- **实际影响**：当前无输出，无法观察误读风险。**待验证**：有数据后两套口径并列是否会让人把「文件级 30 天无引用」误当「条目级 90 天无展示」。

---

### 2.4 沉淀质量

#### E-Q1【高】别名覆盖分母被经验四段行撑大，60%「未覆盖」是结构性假信号

- **缺陷**：`aliasCoverage`（`recall.mjs:500` 附近）分母 = `adr` / `list` / `table` 三类 unit。经验分区的 `- 适用 / - 做法 / - 边界 / - 置信度` 四行各算一个 `list` unit，而别名行的写法（缩进 2 空格续行）在这些行上**结构上不可能存在**——四段行本身不是「条目」，不被期望带别名。
- **可观察现象**（实测，逐 unit 统计 `conventions.md`）：
  - 条目 unit 总数 **20**，带别名 **8**
  - 其中经验分区 unit **12**，带别名 **0**
  - 非经验条目 **8**，带别名 **8**（**100% 覆盖**）
  - `kom status` 显示 `别名覆盖：decisions 31/31 · conventions 8/20 · glossary 7/7`
- **涉及场景 / 模块**：写入侧别名纪律的唯一观测指标；`recall.mjs aliasCoverage`、`conventions.md ## 经验 / 反模式`。
- **实际影响**：真实覆盖率 100%、显示 40%。该指标每版都报同一个 60% 缺口，读者无法从中分辨「真缺口」与「结构性不可覆盖」。**口径边界**：这是当期快照（每次 status 重算），不存在历史序列，故不是「长期报假警」的时间趋势，而是「每次都报同一个假数」。
- 与 R-A1 / R-S2 同一根因（经验条目被按行切分）。

#### E-Q2【中】经验条目无「依据」指针与别名行

- **缺陷**：无代码缺陷；记录的是经验条目与 `conventions.md` 自身约定之间的形态差异。
- **可观察现象**：`conventions.md` 约定「收尾必须留路径与依据：焦点行带 → 依据: 指针……有取舍的结论必须同时进 decisions.md（带别名）」；3 条经验的实际形态是「置信度：高 · 验证于 2026-12-03（0.0.112 CHANGELOG）」，**无 `→ 依据:` 指针、无别名行**。
- **涉及场景 / 模块**：经验条目的可核查性与可召回性。
- **实际影响**：经验溯源依赖人工回溯 CHANGELOG。**是否属缺陷待验证**——经验四段式模板（适用 / 做法 / 边界 / 置信度）本身未要求别名与依据指针，`capture-rules.md` 的别名纪律也未点名经验分区；若模板即规范，则这是「模板未覆盖」而非「条目违规」。（v1 曾把它直接判为「不一致」，与同条的「待验证」自相矛盾，已改为纯事实对照。）

#### E-Q3【低】重复结论检测只做同文件内全文归一化相等，同义重复检测不到

- **缺陷**：`findDuplicateGroups`（`reflect-read-extra.mjs:136-166`）用 `reflectEntryKey`（剥列表标记 / 勾选框 / 日期前缀，压空白转小写）做**全文相等**比对，≥ 2 条才算一组；`applyMergeDuplicates` 对 `decisions.md` 直接 skip（`reflect-project.mjs:157`：「必须按整节语义判断」）。跨项目聚类另用 `grams`/`jaccard` ≥ `cross.simMin`(0.4)，两套算法不互通。
- **可观察现象**（实测）：
  - `重复结论组: 0`
  - `decisions.md` **31 条** ADR 条目，**465 对**两两组合，用 `grams`+`jaccard`（与跨项目聚类同一套）计算：**≥ 0.4 的对数 = 0**，最大相似度 **0.190**
- **涉及场景 / 模块**：`kom reflect --apply`；`reflect-read-extra.mjs`、`reflect-project.mjs`、`cross.mjs`。
- **实际影响**：**本仓同义重复存量为 0**（在 0.4 门槛下），故该检测器的漏检在本仓无实际损失。机制缺口仍在（0.19–0.4 区间以及改写型重复无法识别），但本仓无案例支撑「损失多大」。

#### E-Q4【中】缺词登记会把噪声写进 glossary，污染检索扩展源

- **缺陷**：`applyAppendMissingTerms`（`reflect-project.mjs:197-237`）把 `missing.terms` 直接追加为 glossary 表格行，不做语义过滤；追加位置为主表最后一条数据行之后，确定性、幂等（同名词条跳过）。
- **可观察现象**：结合 E-A4 的 15 条噪声，`kom reflect --apply --words` 的执行结果是**确定性的：会追加 15 行** `| <词> | （待补定义：标识符，N 个日报文件出现；<日期> 反思登记） | <日期> / kom reflect --words |`。本仓 `glossary.md` 当前只有 7 条真术语、**无「待补定义」行**，说明该命令从未执行。
- **涉及场景 / 模块**：`kom reflect --apply --words` → `glossary.md` → `expandKeywords`（`search.mjs:215`）。
- **实际影响**：glossary 是检索扩展的唯一词源，噪声词条会经双向包含生成备选词。影响当前未发生（命令未跑），但一旦执行即产生 15 条噪声词条，且这些词（`check`/`kom`/`mjs`…）本身高频，扩展时会大量误捞。

#### E-Q5【中】判噪回流停在第 ① 步，跨项目判噪不生效

- **缺陷**：`learned.mjs` 三步——① 项目导出匿名判噪摘要 → ② 中心按「词 + 项目数」聚合（≥ `learned.minProjects`(2) 进候选）→ ③ 人工 `--learn` 确认成停用词。
- **可观察现象**（实测）：
  - `~/.keep-one-memory/local/reflect/dismiss-export.json` 存在，含 **Lovebird 1 个项目**的 10 个判噪词：`GitHub / commit / model / open-loops / over / tauri / ticket / token / trigram / usage`
  - `learned-stopwords.json` **不存在**
  - 本项目缺词候选中 `commit` 带 `elsewhere` 标注（已在 Lovebird 判噪），其余 14 条无标注；`learnedSkipped = 0`
- **涉及场景 / 模块**：跨项目降噪；`learned.mjs`、`reflect-read-extra.mjs findMissingTerms`。
- **实际影响**：跨项目判噪「可见但不生效」——候选仍被提名，只是加了个标注（`learned.mjs` 头注明写「不隐藏，只是不再裸提」）。单项目判噪永远够不到 2 项目门槛（本机仅 Lovebird 有导出）。可观察后果：`commit` 同时出现在 Lovebird 的判噪表与本项目的缺词候选里，没有被降噪。

---

## 三、待验证清单

v1 的 12 项经复核后**删去 4 项**（仓内已有数据可定论）、**修实 2 项**（原标注不准确）、**新增 2 项**。

| 编号 | 待验证项 | 缺什么数据 | v1 状态 |
|---|---|---|---|
| R-C0 | 「14 个宿主已装 hook」（open-loops）与「5 个宿主全未安装」（doctor --hooks）哪个是当前真相 | 两者口径矛盾，未查明原因（不同机器 / repair 未落盘 / 配置路径不同） | 新增 |
| R-A6 | 未裁决冲突块的实际发生频次 | 本仓无冲突块；缺多项目样本 | 新增 |
| E-R5 | 冷记忆（文件级 30 天）与冷条目（条目级 90 天）并列是否误读 | 两套账均无数据 | 调整表述 |
| E-T5 | `kom pref` 待审队列是否曾被提交但未批准 | 无待审队列历史账本 | 修实（原写「吞吐为 0」） |
| E-A3 | 12 月结论段减少是「纪律松弛」还是「工作类型差异」 | 缺每篇日志的任务类型标注 | 修实（原写「趋势明显退化」） |
| E-A5 | 归档后结论退出统计的实际损失比例 | 本仓 `log/archive/` 尚不存在 | 保留 |
| E-T6 | harvest 未使用是否属缺陷 | 取决于 harvest 是否属设计内常规流程 | 保留 |
| R-E1 | **真实**项目层（含归档/日志/批次卡）的规模-延迟曲线 | `bench --scale` 是沙箱口径（19/42/134ms @1k/5k/20k），与本仓 34 文件/230ms 不可换算 | 保留（已补实测数据） |
| R-S3 | 本仓是否可能达到 > 200 命中的查询 | 现有最大 164 命中、`--all` 162，未过线 | 保留（已补规模数据） |
| R-S5 | 别名行是否曾先于结论行展示 | 未观察到案例 | 保留 |
| E-Q2 | 经验条目缺依据/别名是「缺陷」还是「模板未覆盖」 | 模板与 capture-rules 均未明确要求 | 保留 |

**从待验证清单移除的 4 项（仓内已有数据）**：
- ~~R-A5 单字 CJK 查询行为~~ → 实测 `kom search 坑` = 86 命中 / 展示 20，已写入正文。
- ~~R-E3 `--all` 开销~~ → 实测 248ms、`registryRows()` = 5（含 2 条死路径），已写入正文。
- ~~E-Q3 决策同义重复存量~~ → 实测 31 条 / 465 对 / ≥0.4 为 0 对 / 最大 0.190，已写入正文。
- ~~E-Q4 `--apply --words` 会写入什么~~ → 由 `applyAppendMissingTerms` 的确定性行为可推出「必追加 15 行」，已写入正文。

---

## 四、v1 → v2 复审修订记录

三路独立复审（事实/代码、需求覆盖度、推断强度）共提出 30 余项意见，逐条核实后修订如下。**未经核实的意见未采纳**（见 §4.3）。

### 4.1 事实性更正（4 处硬错）

| 位置 | v1 错误 | v2 更正 | 复核来源 |
|---|---|---|---|
| R-A3 | 「`kom search 接力棒` 命中 **7 条**」 | 实为 **164 处 / 16 文件 / 展示 16 / 上限省略 1 / 预算省略 147**（v1 把展示条数当命中数） | 两路复审独立指出 |
| R-C3 | 「`kom search owners` 4 条命中**全在日志里**」 | 实为 INDEX 1 + decisions 1 + log 2 | 两路复审独立指出 |
| R-C1 | 「12-01 之后 **6 篇**里 5 篇为 0」 | 不含 12-01 的后续为 **7 篇**（5 篇为 0）；含 12-01 为 8 篇（6 篇为 0） | 两路复审独立指出 |
| R-S3 | 引「`docs/plan` 记录 185→298ms」 | 该句只在 `search.mjs:473` 注释；`docs/plan` 仅有 p95 185ms | 事实复审 |

另：R-E1 的耗时数字整体偏高约 20%（v1 记 search 294–306ms / recall 408–431ms），已改为两次独立测量的区间 230–245ms / 369–399ms。

### 4.2 过强表述收回（6 处）

| 位置 | v1 表述 | 问题 | v2 改为 |
|---|---|---|---|
| R-A1 / 摘要 | 「跨段 AND 查询**必然**零命中」「经验层对多词查询**整体**失效」 | 反例：`kom search 经验 rmSync` = 1 命中（标题链进 hay） | 限定为「两词分属不同段且均不在标题链时零命中」，并在正文给出对照组 |
| R-S1 标题 | 「**tier** 不区分知识 vs 导航」→ 隐含 tier 为主因 | 主因是 `titleHits`（`search.mjs:449`，先于 bm25）；tier 只是「同档」的前提 | 标题改为「主因 `titleHits`，非 tier」，正文分开陈述前提与主因 |
| R-C2 | 「形成不注入→不用检索→更不会注入的**闭环**」 | 两个零值并列当因果，无时序证据 | 改为「叠加 search 0 次，实际发现概率很低」，删去闭环断言 |
| E-T4 | 「停滞铃**永久**静默」「唯一机械保底」 | 依赖「永不写 pref」；且 status 已打印「全局时效：0 条目」 | 改为「不触发」，并列出三条澄清（非永久、status 有间接暴露、其他静默路径本机不成立） |
| E-A1 | 「**从未**自动产出过候选」 | reflect 从未跑过，自动路径从未执行 | 补口径边界：「直调检测器（纯读函数）的输出为空」 |
| E-T2 / E-T5 | 「沉淀完成率**也无机械保障**」「实际吞吐**为 0**」 | 机制事实 → 效果断言；无吞吐账本 | 改为「最后一步无机械保障（链路属性，尚无已发生损失）」/「全局层 0 条可确定，吞吐为 0 待验证」 |

### 4.3 未采纳的复审意见（附理由）

| 复审意见 | 未采纳理由 |
|---|---|
| 「`docs/quality/history.jsonl` 无 20k p95 数据，实为 log/2026-11-17」 | **不成立**。`docs/quality/history.jsonl:5` 的 `note` 字段逐字含「20k 条目热读 p95 115–134ms（两次运行）」。v2 保留原引用并**增补** `log/2026-11-17.md:11` 作为第二来源。 |
| 「E-Q1 属『长期报假警』，无历史序列」 | **成立**，已改为「每次都报同一个假数」并加口径边界。 |
| 「`SCOPES` 无 conventions 出口 / 结论按 1 条/天截断 / 冲突块不识别」 | **成立，已采纳为新增条目** R-C5 / R-C6 / R-A6。 |
| 「`R-C1` 与 `E-A3` 重复计数」 | **成立但保留两条**——分属召回覆盖率与沉淀提取完整性两个维度，用户要求分别评估；已在 R-C1 显式标注「与 E-A3 共用同一份证据，不重复计入独立问题数」。 |

### 4.4 补正：v1 的副作用声明不完整

v1 §四称「已按时间戳精确移除，恢复为诊断前的 5 行 / 3 行」——**只清理了 `metrics.jsonl` 与 `presented.jsonl`，漏清理 `health.jsonl`**（残留 11 条 `18:38:2x`）。本次复审时已补清理，三本账恢复为 **8 / 5 / 3** 行，与诊断开始时一致。

---

## 五、方法与副作用

- **只读命令**：`KOM_READ_ONLY=1 kom status / recall / search / doctor --hooks`（不写 lastver / 观测账）。
- **检测器直调**：`node --input-type=module` 直接 import `findExperienceCandidates` / `findMissingTerms` / `findDuplicateGroups` / `findStalePending` / `findMissLedger` / `searchUnits` / `layerTargets` / `globalFreshness` / `registryRows` / `grams` / `jaccard`，不经 `cmdReflect`（后者会写 `local/reflect/<date>.md` 与 metrics）。
- **耗时测量**：多次 `kom search` / `kom recall` / 零命中 / `--all`。**其中 6 次未加 `KOM_READ_ONLY`**，向三本账写入 `2026-12-12T18:38:2x` 记录共 22 行（metrics 5 / presented 6 / health 11）；已全部按时间戳移除，恢复为 8 / 5 / 3 行。
- **共享记忆层零改动**：`git status --porcelain` 中仅有 2 个本任务新增的未跟踪目录（`.scratch/recall-capture-diagnosis/`、`.workbuddy/`），`.keep-memory/` 无任何变更。
- **引用到的既有基线档**：`docs/quality/bench/paraphrase-28.baseline.json`、`docs/quality/README.md:73`、`docs/quality/history.jsonl:5`、`.keep-memory/log/2026-11-17.md:11`、`docs/plan/2026-11-18-recall-quality-design.md`、`.scratch/kom-usage-gaps/spec.md:100-101` 与 `issues/03-read-path-and-feedback-loop.md`。
