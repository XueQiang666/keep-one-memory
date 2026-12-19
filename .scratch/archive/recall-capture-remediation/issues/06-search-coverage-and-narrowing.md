# RC-06 · 检索覆盖与收窄出口

- Status: resolved（2026-12-12 实施完成，待本批收尾统一记 CHANGELOG / 升版）
- Type: task
- 优先级：P1
- 阻塞于：无
- 预估：0.5 天
- 关闭诊断条目：R-C3、R-C5、R-A6
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §1.1 / §1.2

## 证据

**`owners.md` 不在检索目标内（R-C3）**：`layerTargets`（`search.mjs:141-156`）只枚举 `PROJECT_FILES`（INDEX / glossary / decisions / conventions / open-loops）+ 两个归档 + `log/` + `log/archive/` + `batches/`，输出 35 项，**无 `owners.md`**。

实测 `kom search owners` → 4 条命中，分布：`INDEX.md` 1 条、`decisions.md` 1 条（`行210-218`）、`log/2026-11-18.md` 1 条、`log/2026-11-20.md` 1 条——**全部是提及 owners 的其他文件，`owners.md` 本身 0 命中**。owners 声明只能经 `kom doctor --team` 读到。

**`--scope` 收窄出口不全（R-C5）**：`SCOPES = ['all','decisions','open-loops','logs','batches','archive']`（`search.mjs:57`）；`targetMeta`（`:66-79`）把 `INDEX.md` / `conventions.md` / `glossary.md` 一律归入 `category: 'other'`。

实测 `kom search 经验 --scope decisions` → **0 命中**（经验在 conventions，不在 decisions）。想只看「经验」只能用 `--scope all` 再翻页。连带后果：`search 经验` 的「上限省略 7 条」这类截断提示给出的后续建议（用 `--scope` 收窄）对 conventions / glossary / INDEX **不可执行**。

**冲突块不被识别（R-A6）**：`<<<<<<<` 只在 `scripts/lib/team.mjs:27` 被识别，且仅经 `kom doctor --team` 消费；`markdown.mjs searchUnits` / `search.mjs` / `recall.mjs` 均不识别。冲突标记两侧会被当普通正文，各自成为命中。

本仓当前无冲突块（`git status` 干净），故**实际发生频次待验证**；机制上冲突未裁决时同一主题会以「两侧表述」重复入列，且不带任何冲突标记——这是可确定的机制缺陷，只是缺样本量化影响面。

## 根因

**检索的目标枚举与「收窄维度」各写了一份，且都停在旧文件集上。**

`layerTargets` 枚举了哪些文件、`SCOPES` 支持哪些收窄、`targetMeta` 给什么 category——三处各自硬编码，新文件（`owners.md`、`local/harvest/` 之外的协作面）加入时只改一处就漏。冲突块则是另一种「未纳入解析语义」：fork 产生的标记在解析层是纯文本。

## 修复范围

- `scripts/lib/search.mjs`：`layerTargets`（`:141-156`）、`SCOPES`（`:57`）、`targetMeta`（`:66-79`）、冲突块识别接入 `searchUnits` 调用处。
- `scripts/lib/markdown.mjs`：`searchUnits` 返回 unit 时携带「是否处于未裁决冲突块内」标记（或由 `fenceStates` 同层的最小实现，不新造解析器）。
- 不动：`coldFiles` 的 `NON_KNOWLEDGE` 排除集（`owners.md` 加入检索 ≠ 变成冷记忆候选）。

## 修复要求

**A. 目标枚举单一来源**

- [x] `owners.md` 加入 `layerTargets`；`--scope` 里必须有对应出口，否则「能检索到但收不窄」。
- [x] `layerTargets` 的文件清单与 `SCOPES` / `targetMeta` 的 category 由**同一张表**派生（一个文件 → 一个 category → 一个 scope），不再三处各写。
- [x] 新增文件若被 `NON_KNOWLEDGE` 排除，检索仍可见，冷记忆判定仍排除——两套集合各自保留，但在同一张表里标注。

**B. 收窄出口补齐**

- [x] `SCOPES` 增加 `conventions` / `glossary` / `index` / `owners`；`--scope` 非法值的报错文案自动列出全部取值（现有实现已 `join('|')`，验证即可）。
- [x] `kom search 经验 --scope conventions` → 命中 ≥ 1（当前 0）。
- [x] `kom search owners --scope owners` → 命中 `owners.md` 本身（当前 0）。

**C. 未裁决冲突不静默返回双侧**

- [x] 文件含 `<<<<<<<` 且无匹配 `>>>>>>>`（或三标记不成对）时，冲突区间内的 unit **不入列**。
- [x] 必须有一行点名：「`! 跳过 N 条：<文件> 有未裁决冲突块（第 X–Y 行）`」——按 §八.4 不静默。
- [ ] `kom status` / `doctor` 对存在冲突块的记忆文件给一条提示，指向 `kom doctor --team`。**（status 已做；doctor 留到 RC-09 一并补，避免同批改两次 doctor）**
- [x] 冲突块外的 unit 正常命中，不因文件内有一处冲突就整文件跳过。

## 验收

- [x] `kom search owners --scope owners` ≥ 1 命中，且命中行来自 `owners.md`。
- [x] `kom search 经验 --scope conventions` ≥ 1 命中。
- [x] `--scope` 非法值（如 `--scope owner`）报错列出 `all|decisions|conventions|glossary|index|owners|open-loops|logs|batches|archive`。
- [x] 本仓全量查询的命中集除新增 `owners.md`（当前该文件不存在 → 0 变化）外**逐条不变**：用 3 条既有查询（`记忆` / `经验` / `接力棒`）对照命中数。
- [x] 夹具：构造一个含未裁决冲突块的文件 → 冲突段不入列、输出点名行数、块外条目仍命中；裁决后（标记删除）同查询命中恢复。

## 回归落点

- `layerTargets` 的既有断言（输出 35 项）会变，需写明「35 → N，因 owners 与 scope 表合并派生」。
- `--scope` 校验断言更新为全集列表。
- 新增先红后绿：`--scope conventions` 修复前 0 / 修复后 ≥ 1；冲突块夹具。

## Comments

- 2026-12-12：从诊断 v2 R-C3 / R-C5 / R-A6 落卡。三者共同点：**检索的「范围」在三个地方各写一份**，所以「有文件搜不到」「搜到了收不窄」「搜到了但内容是冲突态」都表现为范围问题。
- 2026-12-12：R-A6 的频次仍标待验证（本仓无冲突块）。本卡按「机制确定、影响面待样本」处理：修机制，不量化收益。诊断未把 R-A6 计入高频问题，卡内也不承诺收益。
- 2026-12-12：明确**不**把 `local/` 纳入 `--scope`（R-C7 是有意边界，可能含未脱敏原文）。
- 2026-12-12：**已实施**。A：`search.mjs` 新增 `FILE_META` 表（8 个文件 → category → archive/adr/exp），`layerTargets` / `SCOPES` / `targetMeta` 全部从表派生；`SCOPES` 用 `SCOPE_ORDER` 固定展示顺序，表里新增未登记 category 会追加到末尾而不是静默丢掉。B：`--scope` 新增 `conventions` / `glossary` / `index` / `owners`。C：`markdown.mjs` 新增 `conflictRanges()`，`searchUnits` 给每个 unit 打 `conflict` 标记；`search.mjs` 跳过并点名，`status` 也提示。
- 2026-12-12：**卡里一处事实记错，已纠正**：卡写「owners.md 当前该文件不存在 → 0 变化」，实际 `owners.md` 存在且有内容（模板就带「记忆层归属」标题与归属表）。所以 `search 记忆` 从 91 → 93（+2 来自 owners.md 自身），不是 0 变化。这是预期内的第一次命中，不是回归。
- 2026-12-12：**命中集对照（stash 前后逐条比）**：`记忆` 91 → 93（+2，owners.md）、`经验` 17 → 8（-9，RC-04 的整节合并）、`接力棒` 164 → 164（不变）。三条里两条的变化都有明确归因。
- 2026-12-12：`layerTargets` 从 35 项变 36 项（+owners.md）。沙箱（无日志/批次卡）是 8 项，自测断言按沙箱口径写并注明本仓数字。
- 2026-12-12：**冲突判定口径**：`<<<<<<<` 到 `>>>>>>>` 之间全算冲突区，**未闭合的 `<<<<<<<` 一直算到文件尾**——不能因为少了收尾标记就让后半份文件变成「正常正文」。只认行首七字符 + 空白/行尾（`<<<<<<< HEAD` 成立，正文里居中的七个尖括号不算）。完整成对的冲突块也算未裁决：标记还在就说明没人裁过。
- 2026-12-12：`ARCH-1 decisions-adr` 守卫第二次跟进（`groups-y.mjs`）：adr 判定改由表派生后源码形态是 `adr: t.adr === true || t.category === 'decisions'`，pattern 与 mutate 同步。守卫语义未放宽——仍然要求 decisions 的检索带 adr 模式，只是跟着调用形态走。
- 2026-12-12：自测新增 `G212`（`groups-aq.mjs`，10 条）：owners 进目标表 / 沙箱目标数 8 / `--scope owners` 命中正本 / `--scope conventions` 命中经验 / 非法 scope 列全取值（断言在 stderr，不在 stdout）/ 冲突段不入列 / 跳过点名 / 块外仍命中 / status 提示 / 裁决后恢复。
- 2026-12-12：全量 `npm test` **4,269 通过 / 13 失败**，失败集合与基线一致；`npm run check` 145/145；`quality:record` 分数与历史一致（task 3/3 · canary 1/1 · neg 1/1），命中集变化没有让冻结查询集漂移。
- 2026-12-12：**未做**：`doctor` 的冲突提示（卡里写「status / doctor 都要」，目前只做了 `status`）。理由：`doctor` 的文件体检是另一条 code path，加进去要改 `doctor.mjs` 的全局/项目分段，而 `status` 是用户每次开场都会看的位置；这条留在卡里作为未完成项，等 RC-09（reflect 触发点与候选可见性）动 doctor 时一起补，避免同批改两次 doctor。
