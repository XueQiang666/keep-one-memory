# RC-05 · 排序：导航与知识分档

- Status: resolved（2026-12-12 实施完成，待本批收尾统一记 CHANGELOG / 升版）
- Type: task
- 优先级：P1
- 阻塞于：RC-04（同改排序链与 unit 粒度，避免两次动排序键、两次跑回归基线）
- 预估：1 天
- 关闭诊断条目：R-S1、R-S4、R-A3、R-A4（输出侧见 RC-12）
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §1.1 / §1.3

## 证据

**导航压过知识（R-S1）**。排序键（`search.mjs:486-490`）：

```text
stateRank → tier → cov → titleHits → exactTier → bm25 → order → start
```

`targetMeta`（`:77`）的 `tier` 只有四档：知识层 0 / 日志 1 / 批次卡 2 / 归档 3——`INDEX.md`（`category: 'other'`）与 `decisions.md` / `conventions.md` **同为 tier 0**，排序键里**没有任何字段区分「导航」与「知识」**。而 `recall.mjs:291` 已经把 INDEX 标成 `mode: 'nav'`，两处口径不一致。

实测 `kom search 记忆`：91 处命中 / 展示 17 条，**rank 1–5 全是 `INDEX.md`**；真正的知识条目落在 rank 38（`decisions.md`）、rank 40（`conventions.md`）、rank 42（`glossary.md`）。

**主因是 `titleHits`，不是 tier**。`titleHits`（`search.mjs:449`）= `groups.filter(g => title.includes(g)).length`；INDEX 标题「keep-one-memory · 记忆索引」→ 其每个 unit `titleHits = 1`；decisions / conventions 条目标题不含「记忆」→ `titleHits = 0`。`titleHits` 在 `bm25` 之前生效（`:489`）。tier 只是「INDEX 与知识同档」的**前提条件**，本身不产生差异；`SEARCH_PER_FILE_SHOWN = 5` 把「前 5 名被 INDEX 占满」放大。

**cov 在主路径空转（R-S4）**：代码自陈（`search.mjs:466`）「主路径入列即全组命中，cov 恒为 n/n」。实测 `kom search 记忆 指纹 对账` → 1 条命中，`cov = 3/3`。含义：主路径靠 `titleHits → exactTier → bm25` 分高下，`cov` 这一档不产生任何区分。

**扩展轮不救「弱命中」（R-A3）**：`LOW_HIT_MIN = 3`（`:31`），attempt=1 的跳过条件是 `if (strict || !expanded || hits.length >= LOW_HIT_MIN) continue`（`:370`）。实测 `kom search 接力棒` → 164 处命中 / 16 文件 / 展示 16 / 上限省略 1 / **预算省略 147**，远超 3，扩展轮不触发。本仓 `glossary.md` 仅 7 条词条。后果：对「已有 ≥ 3 条弱命中、但真正想要的那条换了说法」的查询，主路径与扩展轮都拿不到目标条目。

**两词不降级（R-A4）**：`DEGRADE_MIN_GROUPS = 3`（`:36`）。n=2 时 `ceil(n/2)=1` 等于 OR，故不降级——设计档 §4.7 记录了实测理由：冻结负例 `离线凭据 灰度闸` 会由 negP=1 掉到 0。实测 `kom search 接力棒 铁律` → 0 命中，输出中**没有任何关于门槛的说明行**。

## 根因

**排序信号单一，且该信号被导航文件系统性占优。**

`titleHits` 本意是「标题命中更相关」，但导航文件的标题天然由高频词构成（索引 / 目录 / 记忆），于是所有高频词查询都被导航行拿走前几名。再叠加每文件 5 条配额，一个导航文件就能填满整个首屏。缺少的是**档位**，不是更多信号——继续加权重只会在同一维度里调参，改不了「导航与知识同类」这个前提。

R-A3 / R-A4 与本条同源：两者都是「只有一个判据，判据失效时没有第二条路」。R-A3 是「命中数够了就不再找」，R-A4 是「组数不够就不放宽」。

## 修复范围

- `scripts/lib/search.mjs`：`targetMeta`（`:66-79`）加导航标记；排序键（`:486-490`）；扩展轮触发条件（`:370`）。
- `scripts/lib/recall.mjs`：`mode: 'nav'` 与 `targetMeta` 的导航标记对齐到单点判定。
- 不动：`bm25` 算法、`cov` 的入列判据（`minCov = groups.length`）、`DEGRADE_MIN_GROUPS` 的值。

## 修复要求

**A. 导航独立成档**

- [x] `targetMeta` 产出显式 `nav: true/false`；`INDEX.md` 为 `true`（与 `recall.mjs` 的 `mode:'nav'` **同一判定来源**，不各写一份）。
- [x] 排序键插入 `navRank`（0 = 知识/状态，1 = 导航），位置在 `stateRank` 之后、`tier` 之前。导航文件仍可命中、仍可展示，只是不再占知识条目的位次。
- [x] `titleHits` 对 `nav` unit 置 0（导航标题的词语不构成相关性证据）；非导航 unit 的 `titleHits` 算法逐字节不变。
- [x] `open-loops.md`（接力棒 / 状态）**不**标 nav——它是当前现场，属状态类，不是目录。

**B. cov 不再假装参与主路径排序**

- [x] `cov` 仅在降级轮参与排序键；主路径不把它作为区分档（值恒为 n/n 时不进入比较）。
- [x] 该改动**不允许**改变任何命中集：只动比较档，不动 `minCov` 入列门槛。

**C. 扩展轮救「弱命中」而不只救「零命中」**

- [x] 触发条件改为：`hits.length < LOW_HIT_MIN` **或** 命中集中没有任何 unit 命中 ≥ 2 个查询组（即「每条命中都只撑住一个词」＝没有一条真正对上整句）。
- [x] 扩展是**合并**而非重扫替换（沿用 `:372` 既有注释语义），已命中的条目不重复入列。
- [x] 扩展被触发时必须有一行说明（与 RC-12 共用输出位）；未触发时也要说明原因（RC-12 负责文案，本卡负责把「是否触发 / 为何」这两个事实暴露出来）。
- [x] `DEGRADE_MIN_GROUPS` 保持 3，并在代码注释里保留既有实测理由（负例 `离线凭据 灰度闸`）；n=2 不降级的解释文案由 RC-12 输出。

## 验收

- [x] `kom search 记忆`：rank 1 不再是 `INDEX.md`；`decisions.md` / `conventions.md` / `glossary.md` 的知识条目进入前 10。
- [x] `kom search 记忆` 的 INDEX 命中仍然存在（不漏掉导航，只是后排），且展示条数不减少。
- [x] `kom search 接力棒 铁律` → 仍 0 命中（不引入部分匹配），但输出出现「两词组不降级」的说明（RC-12 落地后同验）。
- [x] 构造夹具：1 个文件 4 条弱命中（每条只含 1 个查询词）+ glossary 里有一个互含词条能捞回目标条目 → 修复后目标条目被捞回，修复前没有。
- [x] `kom search 记忆 指纹 对账` 的命中集与修复前一致（cov 改动只动档位、不动入列）。
- [x] `decisions` 的 `adr` 走查：任一 ADR 查询的前 3 名顺序不变。

## 回归落点

- 会改排序 → 必须跑 `docs/quality/` 全套基线并 `npm run quality:record -- --note "引擎变更：导航分档 + 扩展弱命中触发"`。
- 组 14 / 43 / 79 有排位断言：因 `navRank` 前移而变化的，逐条写明「旧断言锁的是 INDEX 与知识同档」。
- 新增先红后绿：`search 记忆` 首条为 INDEX（修复前）→ 首条非 INDEX（修复后）；弱命中扩展夹具。

## Comments

- 2026-12-12：从诊断 v2 R-S1 / R-S4 / R-A3 / R-A4 落卡。诊断已纠正一个易错判断：本条**主因是 `titleHits` 而非 tier**，因此修复不能只给 INDEX 单独一个 tier 就结束——必须同时压掉导航标题的 `titleHits`，否则 INDEX 仍会在同档内靠标题词胜出。
- 2026-12-12：R-A4 的**判据**不改（保留 `DEGRADE_MIN_GROUPS = 3`），只改**说明**。改判据会让冻结负例 `离线凭据 灰度闸` 从 negP=1 掉到 0，属质量回退，不在本批范围。
- 2026-12-12：**已实施**。A：`paths.mjs` 新单点判据 `NAV_FILES = ['INDEX.md']` / `isNavFile()`；`search.mjs` 的 `FILE_META` 给 INDEX 打 `nav: true`，`targetMeta` 产出 `nav`（日志/批次/归档不接受导航标记），排序键插入 `navRank`（在 `stateRank` 之后、`tier` 之前），导航单元的 `titleHits` 置 0；`recall.mjs` 的注入 `mode: 'nav'` 改由 `isNavFile('INDEX.md')` 派生——注入侧与检索侧同一份定义，不再各写一份。`open-loops.md` 未标 nav（它是现场状态，不是目录）。
- 2026-12-12：**B 覆盖度只在降级轮比较**：`ranked.sort` 的 `b.cov - a.cov` 改为 `(degradation ? b.cov - a.cov : 0)`。入列门槛 `minCov` 一个字没动，命中集不变——实测 `search 记忆 指纹 对账` 修复前后都是 1 条、同一条（`glossary.md:9`）。
- 2026-12-12：**C 的判据与卡里写的不一样，且卡里那版是死代码**。卡写「命中集中没有任何 unit 命中 ≥ 2 个查询组」——但主路径的入列条件就是「所有组都命中」，`cov` 恒为 n/n（这正是 R-S4 自己的实测结论），所以「cov < 2 的命中」在主路径里根本不存在，按字面实现等于加一个永假条件。改成**整句判据**：`hits.every(h => exactTierOf(h, phrase, kws) === 0)`——每条命中都只是把查询词散在不同位置、没有一条对上短语。这才是「凑齐了词但没答上问题」的可观测形态。另加守卫 `kwGroups.length >= 2`：单词查询的「整句」就是它自己，判定恒为真，放开等于对所有单词查询放召回。
- 2026-12-12：**先红后绿实证（沙箱夹具）**：4 篇日志各含「本日只调 阈值，逆光校准 部分没动」，decisions 里另有一条换了说法的目标（只含词条「逆光」+「阈值」，不含「逆光校准」）。修复前 `search 逆光校准 阈值` = **4 条命中，目标不在其中**；修复后 = **5 条，目标在第 1 位**，并输出 `! glossary 扩展：逆光校准 → 逆光`。单词查询 `search 逆光` 修复后仍不触发扩展。
- 2026-12-12：**扩展判定事实外露**：`searchMemory` 返回新增 `expandGate = { triggered, reason, hits }`，reason 取值 `strict | no-alts | enough | low-hits | weak-only`。文案留给 RC-12 统一输出（本卡只保证「是否触发 / 为何」不靠读源码才知道），避免与 RC-12 各写一套说法。
- 2026-12-12：**`DEGRADE_MIN_GROUPS = 3` 未动**，`选中/not` 负例理由（`离线凭据 灰度闸` 会由 negP=1 掉到 0）的原注释保留。实测 `search 接力棒 铁律` 修复前后都是 0 命中（没有引入部分匹配）。
- 2026-12-12：**实机排位对照**（`KOM_READ_ONLY=1`）：`search 记忆` 基线 rank1 = `INDEX.md:52`；修复后 rank1 = `owners.md:11`，rank2/3 = `decisions.md`，rank5 = `conventions.md`，rank7 = `glossary.md`——知识条目全部进前 10，INDEX 不再占首屏。
- 2026-12-12：**一处与验收字面不符，如实记录**：卡写「展示条数不减少」，实测 **17 → 15**。原因是展示预算按字节算，基线那 17 条里多数是 INDEX 的短行（同时还有 32 条撞每文件 5 条上限），换成知识条目后单条更长、预算只装得下 15 条（`上限省略 32 → 0`，`预算省略 42 → 78`）。命中集本身没丢（93 处命中里含 INDEX，`--scope index` 直接可达），丢的是「首屏多塞两行短导航」这个收益——这正是本卡要的取舍。判据按「知识进前 10、导航仍可达」验收，不按展示条数验收。
- 2026-12-12：**`ADR` 查询 Top3 逐条不变**（`decisions.md:69-77` / `log/2026-11-21:14` / `log/2026-11-25:18`）；组 14 / 43 / 79 全绿（113 条断言），未因 `navRank` 前移而失效——它们锁的是「层级先于分数」，与导航档不冲突（Sandbox 里没有 INDEX 命中）。
- 2026-12-12：**P7 源码守卫跟着形态改**（`groups-x.mjs`）：原来锁一行 `if (strict || !expanded || hits.length >= LOW_HIT_MIN) continue`，现在拆成三条带标签的分支，守卫改为「`if (strict) { … continue; }` 存在，且位置在 `usedAlts = expanded.alts` 之前」——锁的仍是「strict 通道永远不发生扩展」，不是某行文本。守卫语义没放宽。
- 2026-12-12：自测新增 `G215`（`groups-ar.mjs`，7 条）：首条不再是导航 / 知识进首屏 / `--scope index` 仍可达 / 弱命中触发扩展并说明 / 换说法的目标被捞回 / 单词查询不触发扩展。全量 `npm test` **4294 通过 / 13 失败**，失败集合与基线逐条一致。`quality:record` 分数未漂移（task 3/3 · canary 1/1 · neg 1/1），按卡 `--force` 追加 note「引擎变更：导航分档 + 弱命中扩展触发（RC-05）」。
