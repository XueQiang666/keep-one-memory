# RC-02 · 缺词/判噪通道降噪与 glossary 防污染

- Status: resolved（2026-12-12 实施完成，待本批收尾统一记 CHANGELOG / 升版）
- Type: task
- 优先级：P0
- 阻塞于：无
- 预估：1 天
- 关闭诊断条目：E-A4、E-Q4、E-Q5
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §2.1 / §2.4

## 证据

**缺词候选输出（直调 `findMissingTerms`，本仓实测）**，15 条全噪声：

```text
check(17) kom(14) mjs(14) doctor(12) hook(12) status(12) master(11)
origin(11) search(11) commit(10) config(10) keep-one-memory(10)
decisions(9) git(9) INDEX(9)
```

- 全部是**命令名 / 文件扩展名 / 分支名 / 项目名**，无一条是真术语。
- `reflect.missingCap = 15` 恰好被顶满；按同一计数规则复算，**未截断前的达标候选约 115 个**。即 cap 把 115 压到 15，留下的 15 个按文件数排序恰好全是高频噪声——真术语若排在第 15 名之后会被直接丢弃。
- `reflect.stopwords` 只有英文通用词 + 少量技术词（`the/and/md/json/test/echo/const`…），**不含**命令名、扩展名、分支名、项目名四类。
- `learnedSkipped = 0`。

**污染路径（E-Q4）**：`applyAppendMissingTerms`（`reflect-project.mjs:197-237`）把 `missing.terms` 直接追加成 glossary 表格行，不做语义过滤。按当前 15 条，`kom reflect --apply --words` 会**确定性地追加 15 行** `| <词> | （待补定义：标识符，N 个日报文件出现；<日期> 反思登记） | …`。而 glossary 正是 `expandKeywords`（`search.mjs:215`）的**唯一**扩展词源——`check`/`kom`/`mjs` 这类高频词一旦进表，双向包含扩展会大量误捞。

本仓 `glossary.md` 现存 7 条全为真术语、**无「待补定义」行** → 该命令从未执行（与「reflect 从未跑过」一致）。所以污染**尚未发生**，本卡是防它发生。

**判噪回流（E-Q5）**：`learned.mjs` 三步——① 项目导出匿名判噪摘要 → ② 中心按「词 + 项目数」聚合（≥ `learned.minProjects`(2) 进候选）→ ③ 人工 `--learn` 确认。

- `~/.keep-one-memory/local/reflect/dismiss-export.json` 存在，含 **Lovebird 1 个项目**的 10 个词：`GitHub / commit / model / open-loops / over / tauri / ticket / token / trigram / usage`。
- `learned-stopwords.json` **不存在**。
- 本项目缺词候选中 `commit` 带 `elsewhere` 标注，其余 14 条无标注；`learned` 头注明写「不隐藏，只是不再裸提」。
- 单项目导出永远够不到 2 项目门槛（本机仅 Lovebird 有导出）→ `commit` 同时出现在 Lovebird 判噪表与本项目缺词候选中，未被降噪。

## 根因

三层叠加：

1. **判据用「出现频次」，不是「术语形态」**。文件名、命令名在日报里出现得最多，按文件数排序必然置顶。
2. **停用词表是手工枚举的封闭集**，而噪声源（命令名 / 扩展名 / 分支名 / 项目名）是随项目变化、可机械派生的**开放集**。用封闭集挡开放集，永远追不上。
3. **cap 在过滤前生效**，且截断不报。115 → 15 的丢弃不可见，噪声置顶则把真术语挤出榜外。

## 修复范围

- `scripts/lib/reflect-read-extra.mjs`：`findMissingTerms`（`:225-295`）的候选生成与排序。
- `scripts/lib/reflect-project.mjs`：`applyAppendMissingTerms`（`:197-237`）的写入前过滤；`buildReport` 的候选展示。
- `scripts/lib/learned.mjs`：单项目判噪的可见性与「未达门槛」说明。
- 配置默认值：`reflect.stopwords` 的补充方式（见下），不新增配置项。

## 修复要求

**A. 噪声过滤改为「从环境事实派生」，不靠加长停用词表**

- [x] 从**事实**派生四类排除集，而不是手工枚举：
  - 命令名：CLI 自身命令表 + `package.json` scripts 的键；
  - 扩展名：记忆层与仓库中实际出现的文件后缀（`mjs`/`md`/`json`/`yml`…）；
  - 分支名：`git branch --format='%(refname:short)'` 的输出（取不到时跳过，不报错）；
  - 项目名：当前项目目录名 + `projects.md` 登记名 + remote 末段。
- [x] 词若**只**以 `.<词>` 形态出现（如 `.mjs`）视为扩展名，不单独成候选。
- [x] 过滤必须在 **cap 之前**执行；过滤后不足 cap 时**不补齐**（宁可少报，不凑数）。
- [x] 过滤条数必须点名：「`过滤 N 条（命令名 a / 扩展名 b / 分支名 c / 项目名 d）`」——按 §八.4 不静默。

**B. `--apply --words` 写入前设闸**

- [x] 只追加通过 A 的候选；被过滤的词逐条打印「`跳过 <词>：<规则>`」。
- [x] 候选为 0 时输出「无可写入词条」，退出码 0，不写文件、不留空行。
- [x] 追加行保持既有幂等（同名词条跳过）与确定性位置（主表最后一条数据行之后）。

**C. 判噪回流的门槛可见**

- [x] 单项目判噪词在**本项目**候选中直接不再提名（词在本项目判噪表里出现过即静默），跨项目聚合逻辑（≥ 2 项目）保持不变。
- [x] 未达门槛的判噪词要能被看到：`kom reflect` 报告加一行「`跨项目判噪：N 个词仅 1 个项目判噪（未达 2 项目门槛），列出`」。
- [x] 不引入新的持久化文件；`dismiss-export.json` 与 `learned-stopwords.json` 语义不变。

## 验收

- [x] 本仓夹具：`findMissingTerms` 输出**不再包含** `check / kom / mjs / doctor / hook / status / master / origin / search / commit / config / keep-one-memory / decisions / git / INDEX` 中任一 ASCII 噪声词（`hook`/`status` 若确为命令名则按规则过滤）。
- [x] 过滤后若仍 > cap，截断必须点名被丢弃条数与排序依据；若 < cap，不补齐。
- [x] `--apply --words` 在过滤后候选为 0 时：`glossary.md` 字节不变，`git status` 干净。
- [x] `--apply --words` 有候选时：追加行数与打印的「写入 N 条」一致，且每条可追溯到「来自哪几个日报文件」。
- [x] `kom reflect` 报告出现「跨项目判噪：1 个项目判噪的词 N 个」，`commit` 在其中。
- [x] 过滤规则对**真术语**不误杀：手工注入一个真术语（如 `衰减窗`）在 ≥ 3 个日报中出现，过滤后仍在候选里。

## 回归落点

- 扩展 `findMissingTerms` 相关自测组：现有「15 条」类断言需改写为「过滤后集合」，并写明旧断言为何失效（旧断言锁的是含噪输出）。
- 新增两条先红后绿夹具：噪声全过滤、真术语不误杀。
- `--apply --words` 幂等性沿用既有断言，不新增共享记忆层文件。

## Comments

- 2026-12-12：从诊断 v2 E-A4 / E-Q4 / E-Q5 落卡。三者为同一根因的三个面：**产出噪 → 写入噪 → 噪不回流**。只修 A 不修 B，噪声仍会在下一次 `--apply` 落盘；只修 B 不修 A，用户看到的是「跳过 15 条」而拿不到任何真术语。故三面必须同批。
- 2026-12-12：诊断已确认「污染尚未发生」（glossary 现存 7 条真术语、无待补定义行），本卡的价值是**在有人跑 `--apply --words` 之前**把闸装上。这也是它被排在 P0 而非 P1 的原因：成本 1 天，挡住的是一次不可逆的术语表污染。
- 2026-12-12：**已实施**。新增 `scripts/lib/term-noise.mjs`（只读层，无写侧调用）：`buildNoiseRules()` 一次建好排除集、`classifyNoise()` 逐词查表；`findMissingTerms` 在 `push` 里过滤（在 cap 之前），返回值新增 `filtered`（含逐条明细）与 `truncated`，调用方必须展示——过滤与截断都不静默。
- 2026-12-12：**类目从卡里的四类扩到五类，并把 git 子命令并入「命令名」**。理由：`origin` 是 remote 名不是分支名、`INDEX`/`decisions` 是记忆层文件名、`git`/`commit`/`config`/`status` 是 git 子命令——四类盖不住本仓那 15 条。做法仍是从事实派生：`git --list-cmds=main,others,alias` 拿 185 个子命令、`git branch -a` + `git remote` 拿引用名，没有退化成新的手工枚举表。`check` 来自 npm scripts 键（按 `: _ -` 切段），`kom` 从 CLI 入口文件名反推（不依赖 `process.argv`，自测里那是 selftest）。
- 2026-12-12：**本仓实测**：候选 15 个、过滤 42 条（命令名 31 / 扩展名 4 / 分支远程 2 / 项目名 1 / 记忆层文件名 4）、截断丢弃 58 条（过滤后 73 → cap 15）。15 个噪声词 100% 消失，无残留。
- 2026-12-12：**过滤后仍有近噪声**：`run / npm / SKILL / AGENTS / HEAD / hooks / junction / local / plan / scripts / memory`。前几个是「工具链词汇」的边界（`npm run` 的动词、技能文件名），后几个是记忆层目录名与通用词。按「宁可少报不误杀」没有继续收紧——`memory`/`plan` 这类可能就是真术语。已登记为观察项，留待下一轮看真实漏报率再定。
- 2026-12-12：**零候选文案改口径**。原来把规则过滤塞进「（均已确认过）」同一句，等于说误杀也是人确认过的。现在人工确认与规则派生分列，后者标「规则派生，非人工确认」。
- 2026-12-12：**新增的报告行会误伤既有断言**。`跨项目判噪：N 个词仅 1 个项目判噪` 最初把本项目判噪的词也列进去，`G54` 的「判噪后不再列为候选」立刻变红（`燃料池` 出现在报告里）。改为排除本项目判噪表后再列——本项目判过的已在「N 个已判噪」交代过。
- 2026-12-12：自测单独成组 `groups-aq.mjs`（n=209，12 条断言），**没有塞进 `groups-f.mjs`**：那个文件 60,975 字节已贴着 `G50` 的 60KB 线（61,440），加 2.8KB 会把「单组文件超 60KB」判红。这是拆组，不是放宽守卫。`groups-u.mjs` 只读层白名单加 `term-noise → [args, base, git, registry-read]`，仍按表校验实际 import 边与白名单全等。
- 2026-12-12：全量 `npm test` **4,241 通过 / 13 失败**，失败集合与 stash 基线逐条一致（F-21 ×2、F-25 ×2、两张表、单组 60KB 的 b/k/y、M9 ×6、B45 ×1）。本卡未新增红。
- 2026-12-12：**未做**：CHANGELOG / 版本号（与 RC-01 同，留批次收尾）；`reflect` 的 metrics 仍只记过滤后的 `missing` 数、没单列 `filtered`——会改账本 schema，等收尾时与同类需求一起做。
