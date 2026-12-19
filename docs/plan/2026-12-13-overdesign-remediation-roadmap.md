# 过度设计与技术债收敛排期（2026-12-13）

- 制定日期：2026-12-13
- 状态：阶段一、二、三、五已完成（2026-12-13，未提交）；阶段四已收口（O-03／O-04 均撤销，无代码改动）。
- 来源：2026-12-13 全仓结构扫描（引用 / 规模 / 重复 / 启动成本 / 交付物清单），同日经两个只读子代理复审（事实核对 + 实施风险）与一轮人工逐条复核（对源码核行号 / 数字 / 依赖，结论见「七、复审补记」）。**未做** 86 个 lib 模块的逐个逻辑审查，也未实机验证 12 个宿主的 hook 行为。
- 实现基线：0.0.126；Git 提交 1ed8ed3。本文件与 `.keep-memory/decisions.md`、`log/2026-12-13.md`、`open-loops.md` 为未提交改动。
- 验证基线（文档创建时）：`npm run check` 152/152（二轮复核已复跑确认）；`npm test` 4400 通过 / 0 失败（271.4 s，6 worker，3165 次 kom 子进程）。阶段推进后的新基线见「五、推进与验收回填」。
- 排期方式：按依赖与收益推进，不设工期或日历完成日期。
- 与历史台账的关系：不追改 `.scratch/archive/` 历史排期；本轮只针对本轮扫描证据。

## 一、目标与边界

把「已付成本但未兑现收益」的分层与治理设施，收敛到与实际使用相符。不新增功能、不重写、不引入依赖。

**不纳入本轮范围**

- 不审 86 个 lib 模块的内部逻辑正确性（本轮只看了引用、规模、重复、启动成本、交付物）。
- 不动 12 个宿主的 hook 协议与安装通道。
- 不删 `console` / `ui` / `team` / `sync` 的功能本身——阶段四已拍板全部随包保留（O-04 撤销），本轮不再判「是否随包发布」；删功能需单独立项。
- 不动 `.scratch/archive/`、`research/`、`docs/` 历史归档（体量 832K / 156K / 548K，均已入库；`.scratch/archive` 按 AGENTS.md 是规定保留的）。
- 不升级 major／minor；不自行提交或推送。

### 等级口径

- **A**：收益确定、改动局部、可独立验收（先做）。
- **B**：有前置依赖或影响交付面（接续）。
- **C**：需用户拍板才动（不自行决定）。

## 二、清单

| ID | 等级 | 问题与影响 | 证据 | 主要位置 | 阶段 | 状态 |
|---|---|---|---|---|---|---|
| O-01 | B | 入口顶层静态 import 全部 32 个模块（含 4 个基础设施 `base` / `args` / `usage` / `terminal`），读侧分层（`reflect-read` / `reflect-read-extra`「recall 只应依赖只读模块」）在进程级被抹平；hook 每次开编辑器都付全量加载成本。**最大的隐藏成本是 `usage`**：[usage.mjs:1-2](../../scripts/lib/usage.mjs#L1-L2) 静态 import `config.mjs` 与 `search.mjs`（连带 lock／memory／project），只要 `usage` 留在顶层，按需加载的收益就被吃掉大半 | 实测（首扫时点；二轮复测空 node≈42ms、`kom memver`≈232ms；阶段二后同会话 98/266/261ms，见回填）：空 node 122 ms、`kom memver` 439 ms、`kom boot` 589 ms、`kom recall` 654 ms；排除 `scripts/selftests/` 目录后，`await import(` 全仓只剩 [selftest-harness.mjs:194](../../scripts/selftest-harness.mjs#L194) 一处 | [kom.mjs](../../scripts/kom.mjs#L97-L128) | 二 | 已完成（2026-12-13） |
| O-02 | B | 压测设施随包发布，且 `--help`／SKILL／command-reference 仍按正式命令记载（排除须同步改文档口径）：`scripts/lib/` 下 `bench` / `scale` / `bloat` / `pairwise` 共 877 行进 dist（另有 400 行 `scripts/bench-*.mjs` 已被正确排除）。**但只有 `bench`（178）+ `bloat`（246）= 424 行可排除**：`scale` / `pairwise` 有生产依赖 | `dist/skill.manifest.json`（118 交付物，path→hash 对象）恰好含 bench／scale／bloat／pairwise 四模块；bench 四口径在 [usage.mjs:163-182](../../scripts/lib/usage.mjs#L163-L182)（`kom --help`，字面含 `kom bench --from`）、[SKILL.md:213-214](../../SKILL.md#L213-L214)、[SKILL.en.md:166-167](../../SKILL.en.md#L166-L167)、[references/command-reference.md:134-138](../../references/command-reference.md#L134-L138)（:174 另引 `--scale/--bloat`）与 [docs/quality/README.md:62-66](../../docs/quality/README.md#L62-L66) 均有记载——原扫描只按字面「kom bench」查 3 个文件，漏了 `kom.mjs bench` 形态与 usage.mjs，「契约文档零提及」不成立；`DEV_ONLY_PREFIXES`（[deliverable.mjs:27-42](../../scripts/lib/deliverable.mjs#L27-L42)，扫描时 10 项、全是 `scripts/` 顶层文件名，`scripts/lib/` 一条都没有；阶段三已补入 `scripts/lib/bench.mjs` / `bloat.mjs`，见回填）。生产依赖：[recall.mjs:21](../../scripts/lib/recall.mjs#L21) `scaleStatusBlock`（`kom status` 用）、[cross.mjs:13](../../scripts/lib/cross.mjs#L13)、[global-tidy.mjs:15](../../scripts/lib/global-tidy.mjs#L15)、[scale.mjs:27](../../scripts/lib/scale.mjs#L27) 三处 import `pairwise.mjs` | [deliverable.mjs](../../scripts/lib/deliverable.mjs#L27-L42)、[usage.mjs](../../scripts/lib/usage.mjs#L163-L182) | 三（依赖 O-01） | 已完成（2026-12-13） |
| O-03 | C | 治理闭环本机零使用痕迹：调参账本与漏检账本文件不存在；`owners.md` 归属表只有表头；`kom improve` / `merge` / `sync` 在项目日志里各 1 次。**已拍板撤销（不降级、不删）** | 零使用只代表没触发过：实测 `kom search` 真零命中会写 `local/reflect/misses.jsonl`（`{"date","q","src":"search-zero"}`，同日同查询去重），`kom config set … --basis` 退出码 0 并同时写 `config.json` 与 `tuning.jsonl`（含 `from`/`to`/`basis`）。`misses` 是 `reflect --replay` / `improve` 的证据源；`config set` 是项目参数覆盖的唯一安全写路径（`config.json` 参与 MEMVER、走写锁、带崩溃恢复事务 [config.mjs:317](../../scripts/lib/config.mjs#L317)） | [config.mjs](../../scripts/lib/config.mjs)、[misses.mjs](../../scripts/lib/misses.mjs)、[improve.mjs](../../scripts/lib/improve.mjs)、[team.mjs](../../scripts/lib/team.mjs) | 四 | **已拍板撤销（用户 2026-12-13）** |
| O-04 | C | 单人自用项目里的多人／可视化面共 1,485 行（`console` 501，含 HTTP 服务与 token；`ui` 404；`team` 331；`sync` 249）。**已拍板保留，条目撤销** | 用户 2026-12-13 拍板「kom console 需要用」→ `console` 保留，`ui` 因 [console.mjs:26](../../scripts/lib/console.mjs#L26) 依赖随之保留；`team` 另有 [doctor.mjs:15](../../scripts/lib/doctor.mjs#L15) 硬依赖（`doctor --team` 是文档契约）；`sync` / `improve` 各有 references 契约 | [console.mjs](../../scripts/lib/console.mjs)、[ui.mjs](../../scripts/lib/ui.mjs)、[team.mjs](../../scripts/lib/team.mjs)、[sync.mjs](../../scripts/lib/sync.mjs) | 四 | **已拍板保留，撤销** |
| O-05 | A | 死导出 4 个（全仓仅定义处出现） | `collapseBlank`（[base.mjs:237](../../scripts/lib/base.mjs#L237)，已被 `markdown.mjs` 的 `collapseBlankOutsideFences` 取代）、`lastBloatRun`（[bloat.mjs:199](../../scripts/lib/bloat.mjs#L199)）、`PAIRWISE_SIZES`（[scale.mjs:171](../../scripts/lib/scale.mjs#L171)）、`hasMarkerLine`（[tidy.mjs:412](../../scripts/lib/tidy.mjs#L412)） | 见左 | 一 | 已完成（2026-12-13） |
| O-06 | A | 重复实现 6 组 | 逐字相同 2 组：`quantile`（[scale.mjs:111](../../scripts/lib/scale.mjs#L111) ↔ [bloat.mjs:79](../../scripts/lib/bloat.mjs#L79)）、`sizeText`（[scale.mjs:313](../../scripts/lib/scale.mjs#L313) ↔ [bloat.mjs:209](../../scripts/lib/bloat.mjs#L209)）；骨架相同但 4 处不同 1 组：`withSandbox`（[scale.mjs:119](../../scripts/lib/scale.mjs#L119) ↔ [bloat.mjs:85](../../scripts/lib/bloat.mjs#L85)，形参名／临时目录前缀／fixture 构造函数／`keepOrCleanSandbox` 标签都不同）；同名不同义 3 组：`normPath`（[repair.mjs:52](../../scripts/lib/repair.mjs#L52) ↔ [sync.mjs:41](../../scripts/lib/sync.mjs#L41)）、`hostId`（[console.mjs:41](../../scripts/lib/console.mjs#L41) ↔ [prefs.mjs:44](../../scripts/lib/prefs.mjs#L44)）、`preview`（[sync.mjs:52](../../scripts/lib/sync.mjs#L52) ↔ [team.mjs:198](../../scripts/lib/team.mjs#L198)） | 见左 | 一 | 已完成（2026-12-13） |
| O-07 | B | 53 处断言测源码字符串而非行为（`libSource(` / `libSrc(`）：重构即红，且抓不到行为回归 | 分布在 `groups-e` / `groups-h` / `groups-u` / `groups-x`；典型 [groups-e.mjs:624-657](../../scripts/selftests/groups-e.mjs#L624-L657)（正则匹配 `export function` / `from './x.mjs'`） | [groups-e.mjs](../../scripts/selftests/groups-e.mjs) 等 4 个文件 | 五 | 已完成（2026-12-13） |
| O-08 | B | CI 6 组合 ×（`npm test` + `npm run test:serial`）= 12 轮全量自测 | [ci.yml:24-25](../../.github/workflows/ci.yml#L24-L25)；本机一轮并行 271.4 s | [ci.yml](../../.github/workflows/ci.yml) | 五 | 已完成（2026-12-13；CI 矩阵实跑待推送后验证） |
| O-09 | B | 空 catch 89 处（`catch { /* 尽力而为 */ }`），旁证账本写失败无痕迹 | `scripts/lib/*.mjs` 计数 89；典型 [boot-log.mjs:27](../../scripts/lib/boot-log.mjs#L27)、[:41](../../scripts/lib/boot-log.mjs#L41)、[:60](../../scripts/lib/boot-log.mjs#L60) | `scripts/lib/*.mjs` | 五 | 已完成（2026-12-13） |

### 复核后撤销（不进本轮）

- **版本号三处同步**：已有自测机械对齐，不是手工同步。组 102（[groups-m.mjs:26](../../scripts/selftests/groups-m.mjs#L26)、[:30](../../scripts/selftests/groups-m.mjs#L30)）校 SKILL.md ↔ package.json ↔ CHANGELOG 首条；组 104（[groups-n.mjs:117](../../scripts/selftests/groups-n.mjs#L117)）校 SKILL.en.md ↔ SKILL.md。不列债。
- **本地 `dist/skill.manifest.json` 停在 0.0.124**：`dist/` 在 `.gitignore` 内，属未重建，不是入库债。

## 三、阶段排期

### 阶段一：纯删除与合并（O-05、O-06；无前置）

- [x] O-05：删 4 个死导出（`collapseBlank` / `lastBloatRun` / `PAIRWISE_SIZES` / `hasMarkerLine`）；删前已确认同文件内无内部引用。实施时连带删除因 `lastBloatRun` 移除而失去唯一调用者的 `readBloatRecords`（同为导出，避免制造新死代码）。
- [x] O-06：`quantile` / `sizeText` 单点在 `scale.mjs`，`bloat.mjs` 改为 `import { quantile, sizeText } from './scale.mjs'`；`withSandbox` 四处差异（形参名／临时目录前缀／fixture 构造函数／`keepOrCleanSandbox` 标签），参数化后不比现状短，**保持两处**并已在各自文件头注明。
- [x] O-06：依赖方向为 `bloat → scale`，未反向——`scale.mjs` 有生产依赖（`recall.mjs:21`）；G117 只读层白名单已补登记该边（新依赖先登记再合入）。
- [x] O-06：`normPath` / `hostId` / `preview` 三组语义不同（repair 保留反斜杠、sync 转 `/`；console 的 hostId 是注册表 id、prefs 的是 `hostname:user`；preview 一个返回字符串、一个返回数组且截断口径不同），**未合并**，已在各自文件头注明同名不同义。

**验收**：`npm run check` 152/152；`npm test` 4400/0（232.1 s，6 worker）；diff 只含删除、一条 `bloat → scale` import、计划要求的注释与 G117 白名单登记，无行为改动（`quantile` / `sizeText` 逻辑逐字未改）。首跑曾因 G117 未登记 `bloat → scale` 红 3 条（G122 为嵌套连带），补登后全绿。

### 阶段二：入口按需加载（O-01）

- [x] `scripts/kom.mjs` 顶层只保留 `base` / `args` / `terminal`；`usage` 已动态化（[usage.mjs:1-2](../../scripts/lib/usage.mjs#L1-L2) 静态 import `config.mjs` 与 `search.mjs`），在 `--help` 分支与 `default` 分支内各自 `await import('./lib/usage.mjs')`。
- [x] 各 `case` 内改为 `await import('./lib/x.mjs')`；`case 'bench'` 按子开关四条分支各自 import（`--scale` / `--pairwise` 用 `scale.mjs`，`--bloat` 用 `bloat.mjs`，缺省用 `bench.mjs`），未在该 case 顶部一次拉取。
- [x] 顶层顺序未变动：`installTerminalGuard()` → argv 读取 → `--help` 拦截（分支内动态 import usage）→ `parseArgs` → `assertSwitches` → 只读守卫 `READ_ONLY_ALLOWED` → `try`/`switch`；所有 `await import` 都在这些之后（`--help` 分支内除外，它本就先于严格解析退出）。
- [x] **先写守卫、先跑红再改入口**：`config.mjs` / `search.mjs` / `recall.mjs` 顶部各加 `faultPoint('import:config' | 'import:search' | 'import:recall')`（[io.mjs:107-111](../../scripts/lib/io.mjs#L107-L111) 双闸，生产惰性）。新增组 221（[groups-at.mjs](../../scripts/selftests/groups-at.mjs)）：
  - **正向**：`kom memver` 在三个故障点下均退出 0——证明启动不加载 config／search／recall；
  - **负向对照**：`kom config list` / `kom search 词` / `kom recall` 在各自故障点下退出 ≠ 0——证明故障点真实存在；
  - 旧入口上实测红（3 正向失败、3 负向通过），改完转绿（6/6）。新增 `config/search/recall → io` 三条依赖边，G117 白名单已同步补 `io`。
  - 成本：3 处故障点 + 6 条断言 + 1 个分组文件。

**验收**：同会话实测（3 次中位数）`kom memver` 175→98 ms、`kom boot` 323→266 ms、`kom recall` 345→261 ms（文档原基线 439/589/654 为更早时点值）；`npm run check` 153/153；`npm test` 4406/0（144.2 s）；`kom --help` 输出正常（`usage.mjs` 未改，文案逐字不变）且只读拒收逻辑未动；导入守卫组在旧入口上先红后绿。

### 阶段三：交付物排除开发设施（O-02；依赖阶段二）

- [x] `DEV_ONLY_PREFIXES` 增加了 `scripts/lib/bench.mjs` 与 `scripts/lib/bloat.mjs`（共 424 行）；`bench.mjs` 仅被 `kom.mjs` 的 bench 缺省分支 import，`bloat.mjs` 另被 [groups-w.mjs:9](../../scripts/selftests/groups-w.mjs#L9) 引用（自测随 `scripts/selftests/` 一并排除）。
- [x] **未**排除 `scripts/lib/scale.mjs` 与 `scripts/lib/pairwise.mjs`：`recall.mjs:21`（`kom status` 的规模画像）与 `cross.mjs:13` / `global-tidy.mjs:15` / `scale.mjs:27` 是生产依赖；解耦留待单独立项，**本轮不做**。
- [x] 入口兜底：`case 'bench'` 内 `devOnly()` 只包 `--from`（`bench.mjs`）与 `--bloat`（`bloat.mjs`）两条 import，捕获 `ERR_MODULE_NOT_FOUND` 后输出中文「仅在开发仓可用：安装包不含对应压测设施」并退出 1；`--scale` / `--pairwise` 用保留的 `scale.mjs`，不经过兜底。
- [x] 正向守卫：[groups-ah.mjs:15-30](../../scripts/selftests/groups-ah.mjs#L15-L30) 的 `DEV_PATHS` 已加 `scripts/lib/bench.mjs` / `bloat.mjs`（① 非交付物判定 + ④ dist 检查自动覆盖），:98-100 的 `leaked` 名单同步。
- [x] 契约文档四处已同步（**方案 a：维持排除**）：[usage.mjs:163/182](../../scripts/lib/usage.mjs#L163-L182)（`kom --help`）、[SKILL.md:213-214](../../SKILL.md#L213-L214) 与 [SKILL.en.md:166-167](../../SKILL.en.md#L166-L167)（zh/en 同改）、[references/command-reference.md:134/138/174](../../references/command-reference.md#L134-L138)、[docs/quality/README.md:62-66](../../docs/quality/README.md#L62-L66)（不随包）均标「仅开发仓」。
- [x] command-reference 的开关词全部保留（`--from` / `--with` / `--bloat` / `--rounds` / `--verbose` / `--scale` / `--pairwise`），[groups-c1.mjs:350-352](../../scripts/selftests/groups-c1.mjs#L350-L352) 文档锚定组仍绿。

**验收**：`kom build` 构建 116 个交付物（v0.0.126），`dist/skill.manifest.json` 不含 `bench.mjs` / `bloat.mjs`、仍含 `scale.mjs` / `pairwise.mjs`；`kom build --check` 通过；`export-release --out <tmp>` 产物同样不含 bench／bloat（仅含 scale / pairwise）；`npm run check` 153/153；`npm test` 4410/0（171.0 s）；定向组 28/102/104/195 全绿（375/0）；安装副本上 `bench --from` / `--bloat` 输出中文兜底（退出 1）、`bench --scale` 正常（退出 0），`recall` / `status` / `status --cross` / `doctor` 均退出 0；四处文档面口径一致且 `groups-c1` 文档锚定组仍绿。

### 阶段四：治理面与外围命令拍板（O-03、O-04）——已收口，无代码改动

- [x] O-04：用户 2026-12-13 拍板「kom console 需要用」→ `console` / `ui` 保留；`team`（`doctor --team` 硬依赖）、`sync`、`improve` 本就各有契约，**全部保留，条目撤销**。
- [x] O-03：用户 2026-12-13 拍板「O-03 也撤」→ 调参账本与漏检账本**原样保留，不降级、不移除**；`owners.md` 模板保留（`doctor --team` 读取），不因归属表为空而删。
- 本阶段不产生任何代码改动；阶段编号保留以免打乱后续引用。

**验收**：两条决定已落 `.keep-memory/decisions.md`（带依据指针）。

### 阶段五：测试与 CI 卫生（O-07、O-08、O-09）

- [x] O-07：已落地。新增 [groups-au.mjs](../../scripts/selftests/groups-au.mjs) 组 222（31 条断言，含原 `groups-e.mjs` 全部 30 处 `libSource` 调用），组标题明示「源码改动即可能红」；组 46-49 只留行为断言。组号仍 1..222 连续，未重排既有组；`groups-u.mjs` 硬编码的 `KOM_SELFTEST_GROUPS: '117'` 不受影响。源码文本耦合面比 30 处更大（[selftest-harness.mjs:127-136](../../scripts/selftest-harness.mjs#L127-L136) 的 `scriptSource()` 拼全量源码供 `groups-b/c1/d/h/u/x` 正则扫描），本轮不追求清零。
- [x] O-08：已落地。硬时间断言改为**串行档设卡、并行档只记录**（[groups-k.mjs](../../scripts/selftests/groups-k.mjs) 5k 条目、[groups-z.mjs](../../scripts/selftests/groups-z.mjs) 病态标题；并行档以 `KOM_SELFTEST_GROUPS` 判定）；[ci.yml](../../.github/workflows/ci.yml) 的 `test:serial` 只保留 `windows-latest` + Node 22 一格（锁／junction／CRLF 语义）。判定口径按复审结论看 `↻ flaky` 而非红：本地并行档无 flaky。
- [x] O-09：已落地。当前 86 处「空／仅注释」catch 分类见下表；`boot-log` 追加与裁剪写失败直接留一行 stderr；`metrics` / `presented` 经 [health.mjs](../../scripts/lib/health.mjs) 的 `observeLedgerWrite`，只对 [jsonl.mjs](../../scripts/lib/jsonl.mjs) 打标的**真实写失败**留 stderr；`assertions` 由账本层留痕；账本读坏／锁跳过保持静默（B10 与 [groups-a.mjs:343](../../scripts/selftests/groups-a.mjs#L343) 的 stderr 契约不变）。

空 catch 分类（2026-12-13 实测 86 处；阶段一删 1 处、O-09 改写 2 处后从原 89 降为 86）：

| 类别 | 处数 | 处理 |
|---|---|---|
| 旁证／观测账本写失败（含 health 自身递归保护） | 16 | 指定四账在账本层留 stderr；其余观测账保留 fail-open |
| 坏行／坏 JSON／坏编码／坏回执（读侧） | 14 | 静默，坏数据按缺省处理 |
| 文件／目录缺失或不可读 → 缺省或跳过 | 25 | 静默，属正常缺省 |
| 清理／释放／删除临时件（rm／kill／socket） | 20 | 静默，尽力而为 |
| 宿主配置探测／原子写降级 | 4 | 静默，失败即降级 |
| 保守拒绝／其他附赠信号写失败 | 7 | 静默，观测层尽力而为 |

**验收**：`npm test` 全绿；serial 缩档后 CI 仍全绿，且并行档 `↻ flaky` 为空。（本机已验证：并行 4411/0 无 flaky，串行 4413/0；CI 矩阵待推送后实跑。）

## 四、横向约束与回归策略

- 零第三方依赖、Node 18+、Markdown 事实源不变。
- 每阶段先跑 `npm run check`（基线 153/153，阶段五新增 `groups-au` 后 154/154），阶段完成跑全量 `npm test`（并行 4411/0、`test:serial` 4413/0）。
- 所有验证在自测沙箱内（KOM_HOME / KOM_TOOLS_HOME 隔离），不触碰真实记忆层与编辑器配置。
- 交付与版本：按批次自动升 patch，三处版本同一次提交；不自行提交或推送。

## 五、推进与验收回填

| 阶段 | 覆盖项 | 状态 | 实际变更摘要 | 验证结果／证据 | 版本／提交 | 残留 |
|---|---|---|---|---|---|---|
| 一：删除与合并 | O-05、O-06 | 已完成（2026-12-13） | 删 4 个死导出 + 连带删 `readBloatRecords`；`quantile`/`sizeText` 单点移到 `scale.mjs`（bloat 引用）；三组同名不同义与 `withSandbox` 加注释；G117 白名单补 `bloat → scale` | `npm run check` 152/152；`npm test` 4400/0（232.1 s；首跑 4397/3 为 G117 未登记、G122 连带） | 未提交（基线 0.0.126） | 无；O-05 证据列行号为改前位置 |
| 二：按需加载 | O-01 | 已完成（2026-12-13） | `kom.mjs` 顶层只留 base/args/terminal；各 case 动态 import，`usage` 两分支动态化，bench 四分支各自加载；新增 3 个导入故障点 + 组 221；G117 补 `io` 边 | `npm run check` 153/153；`npm test` 4406/0（144.2 s）；同会话耗时 memver 175→98、boot 323→266、recall 345→261 ms；组 221 先红（3/6）后绿（6/6） | 未提交（基线 0.0.126） | 新增 [groups-at.mjs](../../scripts/selftests/groups-at.mjs)；G117 白名单补 search/recall → io |
| 三：交付物排除 | O-02 | 已完成（2026-12-13） | `DEV_ONLY_PREFIXES` 加 bench/bloat；入口 `devOnly` 兜底；groups-ah `DEV_PATHS` + `leaked`；usage/SKILL.md/SKILL.en.md/command-reference/docs-quality 标「仅开发仓」，开关词全保留 | `kom build` 116 项（bench/bloat 不在、scale/pairwise 在）；`build --check` 通过；export-release 同样排除；`npm test` 4410/0（171.0 s）；安装副本 bench 兜底与 scale/recall/status/status --cross/doctor 均符合预期；定向组 28/102/104/195 全绿 | 未提交（基线 0.0.126） | 仓库 `dist/` 已重建为 0.0.126（gitignore）；发布产物验证用临时目录 |
| 四：拍板项 | O-03、O-04 | 已收口：两条均撤销 | 无代码改动 | 决定已落 `.keep-memory/decisions.md` | — | 无 |
| 五：测试与 CI | O-07、O-08、O-09 | 已完成（2026-12-13） | 新增组 222（[groups-au.mjs](../../scripts/selftests/groups-au.mjs)）承接 groups-e 30 处源码形态断言（31 条）；组 46-49 只留行为断言；时间卡改串行档、CI `test:serial` 只留 Windows+22；空 catch 分类 86 处，boot-log 与账本层真实写失败留 stderr | `npm run check` 154/154；`npm test` 并行 4411/0（134.2 s，无 flaky）；`npm run test:serial` 4413/0（548.4 s，无 flaky）；定向组 4/117-126/140-148/160/162/202/222 全绿 | 未提交（基线 0.0.126） | CI 矩阵与 Node 18/20、POSIX 未在本机实跑；待推送后验证 |

### 最终交付检查

- [x] O-01、O-02、O-05～O-09 逐项验收（O-03／O-04 已撤销）；阶段五三项已落地，验收证据见回填表，未完成项（CI 矩阵实跑）已写明。
- [x] 阶段二后复测三命令耗时并回填实测数字（同会话 98/266/261 ms，不拿本文件基线当结果）。
- [x] `dist` 清单与 `DEV_ONLY_PREFIXES` 口径一致（116 项），`kom build --check` 通过；`export-release` 产物同步一致（临时目录实测只含 scale/pairwise）；`package.json:15` 的 `files` 仍整收 `scripts/`，若将来去掉 `private: true` 会与白名单分叉——本轮只记录、不改。
- [x] 阶段三后四处文档面（`kom --help` / SKILL.md / SKILL.en.md / command-reference.md）已统一标「仅开发仓」，且 `groups-c1` 文档锚定组与 `groups-ah` 新守卫全绿。
- [x] 已验证平台：Windows（本机 Node 22.23.2）。未验证平台：Node 18/20、POSIX——本机不跑 CI，矩阵结果待推送后由 CI 给出。

## 六、风险

- **阶段三依赖阶段二**：顺序反了，`kom bench` 会因缺模块崩。
- **阶段三的排除面曾被写错（已更正）**：`scale.mjs` / `pairwise.mjs` 有生产依赖（`recall.mjs:21`、`cross.mjs:13`、`global-tidy.mjs:15`、`scale.mjs:27`），排掉会崩 `kom recall` / `status` / `status --cross` / 全局 tidy。本轮只排 `bench.mjs` + `bloat.mjs`。
- **阶段三的文档面曾漏（二轮复核更正）**：O-02 原证据「契约文档零提及」是字面检索失真——`kom --help`（`usage.mjs:163-182`，字面含 `kom bench --from`）、`SKILL.md:213-214`、`SKILL.en.md:166-167`、`command-reference.md:134-138` 都写了 bench 四口径。排除后四处必须同步标「仅开发仓」，否则安装副本的文档仍承诺 `--from` / `--bloat`。
- **command-reference 的开关词不能删（二轮复核新增）**：`groups-c1.mjs:350-352` 要求 args 白名单每个开关都在 command-reference 出现，删 bench 表项会让自测红；只能改标注、留开关词。改 `SKILL.md` 脚本块还需同步 `SKILL.en.md`（组 104 只校代码块/标题数量，不拦行内容漂移）。
- **`usage` 留静态会吃掉阶段二大半收益**（复审新增）：`usage.mjs:1-2` 连带 `config.mjs` + `search.mjs`，`kom memver` 仍要加载十余个模块，439 ms 很难降下来。
- **`case 'bench'` 子分派连坐**（复审新增）：`kom.mjs:192-198` 一个 case 管四条分支，顶部统一 import `bench` + `bloat` 会让 `kom bench --scale` 在阶段三之后崩。
- **缺模块错误会漏英文**（复审新增）：`kom.mjs:218` 的通用 catch 对未标记错误输出 `执行失败：${e.message}`，`MODULE_NOT_FOUND` 的 message 是英文路径，兜底必须在入口显式做。
- **阶段二漏掉顶层副作用**（已补全）：顶层不只 `installTerminalGuard()`（`kom.mjs:132`），还有 argv 读取（`:134`）与 `--help` / `default` 两处 `process.exit`（`:136-139`、`:205`）；该文件已是顶层 await 模块（`:183` `await cmdPref`），加 `await import` 语法安全，但顺序不得动。
- **阶段五 O-08 的判定会漏判**（复审新增，阶段五已处理）：并行档自动重试一次，flaky 不影响退出码（`selftest.mjs:43-54`、`:103`），「只在 serial 绿」表现为 `↻ flaky` 而不是红；缩档前还要先处理硬时间断言——已改为时间卡只在串行档、并行档只记录。
- **O-07 归拢不得重排组号**（复审新增，阶段五已遵守）：`selftest.mjs:20` 强制连续、`groups-u.mjs:265` 硬编码组 117，重排会直接 exit 1 或跑错组；新组按 N+1 追加为 222。
- **交付物有第二条口径**（复审新增）：`package.json:15` 的 `files` 仍整收 `scripts/`，与 `DEV_ONLY_PREFIXES` 分叉（`private: true` 暂时挡住）；`export-release.mjs:161` 同样吃 `listDeliverables`，阶段三会连带改发布产物。
- **阶段二唯一的回归护栏是新写的导入守卫**（复审新增）：现有自测没有一条钉 `kom.mjs` 的 import 布局，守卫必须**先写、先跑红**再改入口，否则「改坏了」与「改对了」在测试上无法区分。
- **本排期的证据边界**：结构扫描不等于逻辑审查；O-03／O-04 的「零使用」只代表本机本仓与全局层的痕迹，不等于其他机器没用过。

## 七、复审补记（2026-12-13）

两个只读子代理各跑一轮：事实核对（O-01～O-09 逐条对行号、数字、依赖）与实施风险评估（阶段一/二/三/五照做会红什么）。结论已并入上文，本节只记改了什么。

**事实更正 3 处**

- `bloat.mjs` 不止 `kom.mjs:103` 一个引用者，另有 `groups-w.mjs:9`（自测引用，不影响「可排除」结论）。
- `withSandbox` 不是逐字相同：4 处差异（形参名／临时目录前缀／fixture 构造函数／`keepOrCleanSandbox` 标签），原表述与阶段一自相矛盾。
- 文档头「工作区无未提交改动」在落盘后已不成立。

**补全 2 处遗漏**：`pairwise.mjs` 的第三个生产引用者 `scale.mjs:27`；`DEV_ONLY_PREFIXES` 实际 10 项（原写 3 项）。

**首轮新增风险 8 条**：见「六、风险」里标「复审新增」的条目；二轮复核另新增 2 条（标「二轮复核」）。

**复审后一致性修订（5 处）**：头部「来源」补记复审来源；「不纳入本轮范围」里「本轮只判是否随包发布」已随 O-04 撤销改为「已拍板全部保留」；阶段一验收原写「diff 只含删除与移动」不准确（合并会新增一条 `bloat → scale` import）；最终交付检查补 `export-release` 旁路与 `package.json:15` 第二口径；回填表阶段一残留列补依赖方向约束。

**二轮复核（同日，逐条对源码 + 基线复跑）**

- **核对通过**：O-01 的 32 条顶层 import 与 `usage.mjs:1-2`；O-02 的 877/424/400 行、118 交付物、10 项 `DEV_ONLY_PREFIXES`、四条生产依赖；O-05 四符号仅定义行；O-06 逐字相同 2 组／四处差异 1 组／同名不同义 3 组；O-07 恰 53 处（e30/h2/u5/x16）；O-08 6 组合 × 2 轮；O-09 恰 89 处注释型空 catch；O-04 行数 1,485；`npm run check` 复跑 152/152。
- **事实更正 1 处**：O-02「契约文档零提及」不成立——bench 四口径在 `kom --help`、SKILL.md、SKILL.en.md、command-reference.md 均有记载（原扫描只按字面「kom bench」查了 3 个文件，漏 `kom.mjs bench` 形态与 usage.mjs）。用户 2026-12-13 拍板方案 a：维持排除，阶段三补四处文档面。
- **口径修订 3 处**：阶段三兜底只覆盖 `--from`（bench.mjs）与 `--bloat`（bloat.mjs），`--scale` / `--pairwise` 不在其列；O-05 注记补「除本文件外」；新守卫优先加进 `groups-ah.mjs` 的 `DEV_PATHS`（①/④ 自动覆盖）。
- **新增约束 1 条**：`groups-c1.mjs:350-352` 要求 args 白名单每个开关都在 command-reference 出现，阶段三只能标注「仅开发仓」、不得删开关词。
- **时间基线复测**：空 node ≈42ms、`kom memver` ≈232ms（原记 122/439ms），属机器/负载时点差异；阶段二仍须同会话重测回填，不拿原基线当结果。
- **未复核**：全量 `npm test`（271s / 4400 / 3165 子进程）与 `kom boot` / `kom recall` 耗时未重跑；O-03 日志计数等已撤销项未复查。

**复审提到但本轮不排期的结构层观察**（仅记录，不进 O 清单）：

- `kom.mjs:1-96` 手写 CLI 文档，与 `usage.mjs` 正文、`SKILL.md`、`references/command-reference.md` 四处并行；`groups-c1.mjs:340-352` 还机械锚定 SKILL 脚本块 ↔ 开关白名单 ↔ command-reference 开关词。
- `args.mjs` 维护 4 张并行表（`VALUE_OPTIONS:11`、`BOOL_FLAGS:12`、`CMD_SWITCHES:26-58`、`BATCH_SWITCHES:60-69`），加 `kom.mjs:164-206` 的分发 switch，新增或改一个命令要同步 5 处。
- `selftest-harness.mjs:127-136` 的 `scriptSource()` 拼全量源码再正则，被 `groups-b/c1/d/h/u/x` 复用——比 `groups-e` 30 处更大的一类源码文本耦合。
- `groups-u.mjs` G122 在自测套件内部再 spawn 一整套 selftest（硬编码组 117），既是运行时开销也是重入风险。
