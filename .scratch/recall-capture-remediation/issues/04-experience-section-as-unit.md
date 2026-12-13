# RC-04 · 经验分区整节成检索单元

- Status: resolved（2026-12-12 实施完成，待本批收尾统一记 CHANGELOG / 升版）
- Type: task
- 优先级：P0
- 阻塞于：RC-03（共用 recall 分区解析与渲染取值）
- 预估：1.5 天
- 关闭诊断条目：R-A1、R-S2、E-Q1、E-R4
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §1.1 / §1.3 / §2.4

## 证据

**切分事实（R-A1）**：`searchUnits`（`scripts/lib/markdown.mjs:201-242`）对 `###` 标题只产出 `heading` unit；其下 `- 适用 / - 做法 / - 边界 / - 置信度` 四条缩进为 0（同级），各自成为独立 `list` unit。整节合并的 `adr` 模式只在 `search.mjs:409` 对 `category === 'decisions'` 生效，`conventions.md` 的经验分区拿不到。

实测 unit 拆分：3 条经验 = 3 个 `heading` + 12 个 `list` = **15 个 unit**。

命中判定 `cov = groups.filter(g => hay.includes(k)).length` 作用在**单个** unit 的 `hay` 上，**跨 unit 不累计**。

实测查询：

| 查询 | 词的位置 | 结果 |
|---|---|---|
| `kom search 导出目录 rmSync` | `导出目录` ∈ 适用段，`rmSync` ∈ 做法段 | **0 命中** |
| `kom search 改工作流 离线校验` | `改工作流` ∈ 适用段，`离线校验` ∈ 边界段 | **0 命中** |
| `kom search 经验 rmSync`（对照） | `经验` ∈ 标题链，`rmSync` ∈ 做法段 | **1 命中**（`hay` 含标题链「… > 经验 / 反模式 > …」，两词同 unit） |

口径边界：**不是「经验层全部失效」**。只要任一查询词出现在标题链里，或两词同段，仍能命中。失效形态是「两词分属不同段且均不在标题链」。

**自我挤占（R-S2）**：`SEARCH_PER_FILE_SHOWN = 5`（`search.mjs:28`）。`kom search 经验` → conventions.md **12 条命中只展示 5 条**，`上限省略 7 条`。一条经验的四段占 4 个名额，3 条经验即吃光单文件配额。

**别名分母被撑大（E-Q1）**：`aliasCoverage`（`recall.mjs:500`）分母 = `adr`/`list`/`table` 三类 unit。逐 unit 统计 `conventions.md`：

- 条目 unit 总数 **20**，带别名 **8**
- 其中经验分区 unit **12**，带别名 **0**（四段行结构上不可能带别名）
- 非经验条目 **8**，带别名 **8**（**100%**）
- `kom status` 显示 `别名覆盖：conventions 8/20` → 真实 100%，显示 40%

**无别名也无加权（E-R4）**：经验分区 12 个 unit **0 个别名**；`exp` 标记只影响展示（`search.mjs:457-458` 状态行标 `· 经验`），不参与排序。

## 根因

**经验条目的语义单位是「一条经验（四段）」，检索单位是「一行」。** 结构设计与切分规则错位：

- 四段式的存在意义是「同一经验的四个面互相约束」（适用 + 做法 + 边界 + 置信度），拆分后每个面都丧失语境；
- AND 语义要求「所有词命中同一文本」，拆分后跨段组合永远不可能满足；
- 每文件配额按 unit 计数，拆分使一条经验消耗 4 个名额；
- 别名覆盖率按 unit 计数，拆分把不可覆盖的行计入分母。

四条问题是同一个切分决定的四个后果，**必须一次修**，否则改配额/改分母都只是在错误粒度上打补丁。

## 修复范围

- `scripts/lib/markdown.mjs`：`searchUnits`（`:201-242`）增加「经验整节」模式。
- `scripts/lib/search.mjs`：`searchMemory` 里 `adr` 开关的传入处（`:409`）扩展为按分区判定；`targetMeta` 保持不变。
- `scripts/lib/recall.mjs`：`aliasCoverage`（`:500`）的分母口径（随 unit 变化自动修正，需验证而非改逻辑）。

不动：`decisions.md` 的 `adr` 模式、日志与批次卡的切分、`bm25` 与 `cov` 算法、排序键（排序留给 RC-05）。

## 修复要求

- [x] 在 `## 经验 / 反模式` 分区内，`###` 标题与其后连续的、同为 0 缩进的 `-` 行合并为**一个** unit；unit 的 `hay` 含标题链 + 全部四段。
- [x] 合并只在该分区生效：判定依据是**分区标题**（复用既有标题识别，不新造分区枚举），不影响其他 `###` 节。
- [x] 一条经验即一个 unit，因此 `search 经验` 在 conventions.md 的命中数从 12 降为 3，单文件配额不再被吃光。
- [x] 别名覆盖率分母随之从 20 降为 8，显示 `conventions 8/8`；`aliasCoverage` 逻辑不为此专门改写（若需改动，必须说明为何不能靠 unit 收敛自动达成）。
- [x] `exp` 标记继续在 unit 级生效（状态行 `· 经验` 保留），不在本卡引入排序权重（属 RC-05）。
- [x] 占位行过滤（`placeholder`）对合并后的 unit 仍生效，不能因为合并而把模板占位当命中。

## 验收

- [x] `kom search 导出目录 rmSync` → **≥ 1 命中**，命中的是「发布仓重导出删 .git」那条经验。
- [x] `kom search 改工作流 离线校验` → **≥ 1 命中**。
- [x] 对照组不退：`kom search 经验 rmSync` 仍命中同一条。
- [x] `kom search 经验` 的 conventions.md 命中数 = 经验条数（当前 3），不再出现「12 条命中 / 展示 5 条」。
- [x] `kom status` 输出 `别名覆盖：conventions 8/8`。
- [x] `decisions.md` 的 `adr` 行为逐字节不变（用既有 ADR 查询做对照，命中数与排位一致）。
- [x] 日志切分不变：`kom search <日志里的词>` 的命中数与本卡前一致（选 2 条既有查询做 spot check）。

## 回归落点

- 这是**会改命中集**的卡，必须过一次质量闸：
  - `npm test` 全绿；
  - `docs/quality/` 全套基线重跑，`npm run quality:record -- --note` 记账，note 必须写明「引擎变更：经验整节合并」；
  - 组 14 / 43 / 79 等有排位断言的组，若因 unit 收敛而失效，逐条写明「旧断言锁的是按行切分」。
- 新增先红后绿夹具：`导出目录 rmSync` 修复前 0 命中、修复后 ≥ 1；经验分区 unit 计数 = 经验条数。
- **MEMVER 影响**：`conventions.md` 的 unit 指纹会整体变化一次。需验证 `--if-ver` 守卫在升级后给出「指纹已变，请重读」而不是静默写入，并在 CHANGELOG 记一行。

## Comments

- 2026-12-12：从诊断 v2 R-A1 / R-S2 / E-Q1 / E-R4 落卡。这是本批**唯一直接改变命中集**的 P0，必须再过一次质量闸；也因此排在 RC-05 之前——RC-05 动排序键，两者同批做只需测一遍回归基线，反过来要测两遍（spec §三）。
- 2026-12-12：E-R4 的「经验不加权」部分留给 RC-05；本卡只解决「经验能被跨段查到」。若 RC-05 决定给 `exp` 加权，需在本卡验收之后再动，否则无法判断命中变化来自切分还是权重。
- 2026-12-12：**已实施**。`markdown.mjs` 的 `searchUnits` 增加 `exp` 模式（导出 `EXP_SECTION_RE = /^经验(?:\s*\/|$)/`），`###` 在经验分区内整节合并为一个 `exp` unit；`search.mjs` 的 `targetMeta` 加 `expUnit: name === 'conventions.md'` 并传入；`recall.mjs` 的 `aliasCoverage` 接受 `{ adr, exp }`，`ALIAS_FILES` 改为「文件 + 模式对象」三元组。
- 2026-12-12：**本仓实测（`KOM_READ_ONLY=1`，不写观测账）**：`search 导出目录 rmSync` 从 0 命中 → 1 命中，展示整节 25-29 行四段；`search 改工作流 离线校验` 同样命中；对照组 `search 经验` 的 conventions 命中从 12 条降到 **3 条**，总输出 8 条 / 0 条上限省略；`status` 显示 `别名覆盖：decisions 31/31 · conventions 8/8 · glossary 7/7`（原 8/20）。
- 2026-12-12：**unit 收敛数字**：本仓 `conventions.md` 按行切分 20 个 list unit → 整节模式 3 个 `exp` + 8 个 list = 11 个 unit。`ENTRY_UNIT_TYPES` **没有**加入 `exp` —— 经验单元结构上不可能带「别名：」续行，计进分母只会把 100% 显示成 40%。这符合卡里「分母收敛应由 unit 变化自动达成，不专门改写 `aliasCoverage`」的要求：代码只加了一个模式参数，分母口径没动。
- 2026-12-12：**质量闸**：`npm run quality:record` 首跑报「分数与历史一致（task 3/3 · canary 1/1 · neg 1/1）」——切分变更没有让冻结查询集漂移；按卡要求在 `docs/quality/history.jsonl` 追加一行 note「引擎变更：经验整节合并（RC-04）——同 set 分数未漂移」，让这次变更在历史里可追溯（否则「分数没变」和「没跑过」分不开）。
- 2026-12-12：**`ARCH-1 decisions-adr` 守卫按新源码更新**（`groups-y.mjs` 的 `ADR_GUARDS`）：`search.mjs` 的 pattern 加 `exp: !!t.expUnit`，`recall.mjs` 的 pattern 从 `['decisions.md', true]` 改为 `['decisions.md', { adr: true }]` + `aliasCoverage(..., mode)`。守卫本身的语义没放宽——仍然是「decisions 消费必须传 adr」，只跟着调用形态走。
- 2026-12-12：**`--if-ver` 与 MEMVER 影响澄清（与卡内预期不同）**：文件内容没变，所以 `MEMVER` 不变、`--if-ver` 守卫不会触发「指纹已变」。真正变的是**条目 id**（`unitFingerprint` 随切分变化）：旧 `conventions.md:<旧指纹>` 全部失效。本仓 `local/reflect/hits.jsonl` 不存在，没有既存 `hit:` 指向经验条目，所以本次升级零破坏；对已用过 `hit:` 的机器，记录会在下次 `kom log` 时报「指纹未命中」并被跳过——这是既有契约（内容/结构变了 id 就变）的自然结果，不是新增风险。CHANGELOG 里要记这一条（「经验条目 id 会变一次，旧 hit: 记录失效」）。
- 2026-12-12：自测新增 `G211`（`groups-aq.mjs`，6 条断言）：整节收成一个 unit / 合并 unit 含跨段全文 / 不开模式仍按行切分（对照组，防止「合并」被误实现成全局行为）/ 跨段查询命中 / 一条经验只占一个命中位 / 别名分母按整节算。全量 `npm test` **4,259 通过 / 13 失败**，失败集合与基线逐条一致；`npm run check` 145/145。
