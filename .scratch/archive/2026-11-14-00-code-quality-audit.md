# 代码质量审计报告（2026-11-14）

- 发现日期：2026-11-14
- 审查范围：`scripts/` 全部 32 个 `.mjs`、`SKILL.md`、`README.md`、`README.en.md`、`references/`、`templates/`、`.scratch/archive/2026-11-12-*.md` 既有台账、`.github/workflows/ci.yml`、`package.json`
- 基线：HEAD `e4bea22`（v0.0.6），本地 Node v24.21.0，工作区干净（0 个未提交变更）
- 状态：**只评估、未改动**。报告内行号均为该 HEAD 的修复前快照，复核时以当前实现为准
- 组织方式：本报告为结论正文；排期卡与逐卡验收标准见 `.scratch/archive/2026-11-14-01-code-quality-backlog.md`
- 方法：四路并行只读取证（基础层 / 读写核心 / 批次运维与入口 / 自测守卫有效性），主代理对每条缺陷指控逐条 `grep` / `read` 实证复核；不复读 2026-11-12 四轮台账已列结论，只输出新增结论
- 配套基线：`node --check` 32/32 通过；`node scripts/selftest.mjs` 1113 通过 / 0 失败 / 903 次 kom 子进程 / 119.6s / 6 worker

## 一、结论摘要

项目成熟度明显高于平均水准：四轮自审登记的 24 项缺陷（D-01～D-10、A-01～A-05、B-01～B-08、C-01）经抽查**全部真实落地**，全量自测全绿，注释把大量刻意取舍的理由写在函数头，工程纪律（退出码契约、中文报错、原子写、写锁、CAS）相当完整。

本次不复读台账，只报**新增结论**，共 17 条（无 P0；P1 8 条、P2 9 条），集中在两类：

1. **修复覆盖不全**：B-05 严格读取只接了 2 处、B-07 只修了 `wire`、A-05 只修了一处恒真断言且 G50 仍硬编码组数、D-04 幂等判重仍是子串匹配。台账标“已修复”属实，但根因未消除。
2. **守卫覆盖窄于实际变体**：分区正则守卫差一个字符即静默放行 16 处内联；缺“非零采集”断言使整组架构断言在 0 条边上恒绿；两张开关适用性表零行为断言。

**没有发现**新的注入 / 路径穿越入口、运行时循环依赖、恒真 `assert(..., true)`、P0 级 `catch` 吞异常。

等级口径沿用既有台账：**P1** = 特定条件（写失败、外部改动、崩溃窗口、并发接管）下造成静默错误或数据风险；**P2** = 契约 / 工程一致性问题，暂不直接致错。

## 二、量化基线（实测，非文档宣称）

| 项 | 实测 |
|---|---|
| 源码 | 32 个 `.mjs` / 9035 行（生产 4451、自测 4281、工具 303） |
| 语法检查 | `node --check` 32/32 通过 |
| 全量自测 | 1113 通过 / 0 失败 / 903 次 kom 子进程 / 119.6s / 6 worker |
| 依赖图 | 23 个 lib 模块、86 条 `from './…'` 边；复刻 G46 的 DFS 得 cycles=0；`scripts/lib/recall.mjs` 单文件出边 15 |
| 架构守卫 | 4 条方向锁 + 1 条无环断言，覆盖 86 条边中的 4 条方向 |
| 守卫采集数 | 白名单 21/21、`LOG_HEADINGS` 3/3、依赖边 86/86、组注册 50/50、SKILL 开关 15/15 —— 当前均未失效 |
| 宽松读取 | `readText(` 全 lib 69 处；`readTextOrThrow` 仅 2 处调用 |
| 环境 | `package.json:8` 声明 `node >=18`；`.github/workflows/ci.yml:13` 矩阵仅 18/20；本地 v24.21.0 |
| 遗留标记 | 全库 `TODO/FIXME/HACK` 仅 1 处模拟文本（`scripts/selftests/groups-a.mjs:460`） |

## 三、名实校验（宣称 vs 实测覆盖）

| 宣称 | 实测覆盖 | 判定 |
|---|---|---|
| `scripts/kom.mjs:48`“按职责分层、依赖单向” | 运行时无环属实；但 `scripts/lib/recall.mjs:7-21` 横跨 15 个模块，`scripts/lib/init.mjs:9` 引 `harvest.mjs`、`scripts/lib/recall.mjs:18/20` 引 `search.mjs`/`tidy.mjs` | 无环成立；“单向”无层次定义、无全图守卫 |
| 同上“入口只做解析与分发” | 入口另有 68 行 `usage`（`:88-155`）、只读策略（`:169`）、参数整形（`:190-193`）、错误收口（`:201-204`） | 表述过窄 |
| `scripts/lib/markdown.mjs:7-9`“只有一个改动点，不会各认一种” | head 用传入的 `\s*` + `trim`（`:27`），end 用 `\s+` 且不 trim（`:31`）；markdown.mjs 之外实测 16 处内联 `\s*` | 两套口径，注释与实现相反 |
| A-05“去掉硬编码组数” | `scripts/selftest.mjs:23-28` 已改 1..N 连续校验，但 `scripts/selftests/groups-e.mjs:1040` 仍 `regs.length === 50` | 修复不彻底 |
| A-05“清理恒真断言” | `scripts/selftests/groups-d.mjs:146` 已改，`scripts/selftests/groups-a.mjs:351` 仍恒真 | 修复不彻底 |
| B-05“区分不可读与不存在” | `scripts/lib/base.mjs:55` 已加 `readTextOrThrow`，全库仅 `scripts/lib/prefs.mjs:56`、`scripts/lib/tidy.mjs:365` 两处调用 | 修复覆盖 2/69 |

## 四、正面资产（明确不建议回退）

- `scripts/lib/base.mjs:98-118` 的 `writeAtomic`：同目录临时件 + rename 退避重试 + 保留原 mode + 新文件 0600 + 失败清理临时件 + `komWrite` 标记 + `WRITE_EPOCH` 区分机械写，注释与实现逐条对应。
- `scripts/lib/args.mjs:61-108` 四类静默失效一次拒收（未知开关、布尔带值、值开关空值、下一个参数是开关），加 `CMD_SWITCHES` 16 命令 / `BATCH_SWITCHES` 8 子命令按命令适用性。
- `scripts/lib/memory.mjs:17-68` 用内容哈希而非 mtime、按名排序、排除点文件 / `local/` / 归档并写明理由；`assertVersion`（`:254-272`）空值不放行 + 分支切换分流。
- `KOM_READ_ONLY` 纵深防御：入口白名单（`scripts/kom.mjs:169-176`）+ 库内逐写点 gate（24 处）；`scripts/lib/tidy.mjs:189-204` 四处“先归档后改主文件”、月度“先写后删”“读失败不删”。
- 自测基建：每例独立沙箱 + `KOM_HOME`/`KOM_TOOLS_HOME` 隔离、`scriptSource()` 拼接入口 + 全部 lib 使契约不钉死单文件、组号连续校验、无结果文件 / 异常退出码双兜底、CI 双 OS × 并行 / 串行双跑。
- `scripts/lib/doctor.mjs:30` 显式交付清单（本体 / 拷贝同规则），天然免疫“新增非交付文件制造误报”。
- 并发的 best-effort 边界（双活自续、云盘延迟）已在 `scripts/lib/memory.mjs:80-82` 与 `scripts/kom.mjs:41-42` 显式声明，属**刻意取舍**，不报为疏漏。
- 零依赖 + 中文 `fail()` + 退出码契约（`scripts/kom.mjs:34/178-203`）。

## 五、新增发现

### P1 · 数据完整性与静默错误

**1. B-05 残余：严格读取只覆盖 2/69 处，同类读改写窗口仍在**（四路独立命中，已逐条复核）

证据：`scripts/lib/base.mjs:49-51` 的 `catch { return null; }` 把不可读与不存在混为一谈；`readTextOrThrow` 仅两处调用。危险点：

- `scripts/lib/tidy.mjs:192` → `:200`（另见 `:249`/`:296`/`:483`）：归档不可读时按空重建，覆盖历史归档，击穿“只搬不删”契约的载体。
- `scripts/lib/harvest.mjs:123`：候选区整文件覆盖。
- `scripts/lib/wire.mjs:19-22`：指令文件不可读即当不存在整文件覆盖；`:248-249` `removeBlock` 谎报 `absent`。
- `scripts/lib/doctor.mjs:48-49`：清单读失败 `continue` → 交付物漏计 → D-01 假阳性回归。
- `scripts/lib/registry.mjs:166`：登记册不可读当空 → `forget` 退出 0 且报“无从退册”。
- **`scripts/lib/batch.mjs:298-299` → `:315` → `:321`**（最重）：回滚快照用宽松读取，失败返回 `null` 即跳过回滚，而 `rolledBack` 初值 true 使文案仍可能输出“已回滚”——事务保护静默放弃且误导。
- `scripts/lib/memory.mjs:48-49`/`:53`：指纹遍历读失败 `continue`，文件被从哈希剔除，外部改动后 `assertVersion` 的 `cur.ver` 不变而放行，与 `:21` 自述的指纹语义冲突（`scripts/lib/search.mjs:170` 同源）。

选项与代价：① 抽 `readForRewrite(p)` 统一封装 + `exists()` 区分“不存在 / 不可读”，逐路径定义失败行为（报“无法校验”/ `fail` / 写前拒写），一次收口、需 6～8 处改动 + 全量回归；② 各处直接换 `readTextOrThrow`（改动分散，行为不一致风险高）；③ 仅补 `warn` 并改文案（代价最低，数据风险留存）。**建议 ①**，并把 `batch done` 的快照失败改为 `fail` 而非静默跳过。

**2. 月度合并判重是子串匹配 + 明文标记，误判会删日报却不并入原文**

证据：`scripts/lib/tidy.mjs:313` `mergeMarker` 为明文 `<!-- kom-merge:名字 -->`；`:380` `prev.includes(marker) || prev.includes(header)`（header 为 `# YYYY-MM-DD 工作日志` 明文）；`:384` `deletable.push(f)` 在判重分支之外无条件收集；`:393` `fs.rmSync`。归档侧 `:196`/`:252`/`:301`/`:487` 同样用 `includes(marker)`，命中即跳过写归档但 `:204` 仍清主文件 → “只删不搬”。月报正文里出现同名标题行或注释即可触发，与 D-04 / D-10 的“崩溃重跑不重复、内容不丢”验收口径有缺口。

选项与代价：① 标记按行首严格匹配 + 校验其下正文存在，并把 `deletable` 拆成“本轮新并入”与“已并入只补删”两支（旧版无标记月报需一次性迁移）；② 删前逐日比对正文哈希（每轮多读全月报，I/O 随归档体积线性涨）；③ 保持现状仅补注释（零成本，风险留存）。**建议 ①**。

**3. `lock.release` 不校验归属，stale 接管窗口击穿串行化**

证据：`scripts/lib/lock.mjs:65` 无条件 `fs.rmSync(file, {force:true})`，不比对锁内容 `pid`/`ts`；`:43` `age > LOCK_STALE_MS` 允许接管、`:92` 接管者删旧锁重建；`:51-53` exit 钩子无条件调 `h.release()`。A 挂起超 120s 被 B 接管后，A 恢复退出会删掉 **B 的锁**，C 遂与 B 并发写。

选项与代价：① 锁内写唯一 token、release 前比对再删（兼容无 token 旧锁，每次多一次读）；② 换 OS flock（Node 18 无内置，破零依赖卖点）；③ 禁止 stale 接管（崩溃残留锁需人工清理，可用性降）。**建议 ①**。

**4. 自动瘦身一个 try 包 4 步，降级文案掩盖半状态**

证据：`scripts/lib/tidy.mjs:517-548` 顺序执行 `tidyLoops`/`tidyDecisions`/`tidyLogs`/`trimLoopsBudget`，`:548` catch 只打“自动瘦身跳过”，`:545-546` `markWriter` 在 try 尾不执行。前序已写盘、后序抛错时，报“跳过”却已有写入、写者未登记 → 后续命令把自家写入判成外部并行写入，CAS 基线被刷成半状态。

选项与代价：① 每步独立 try/catch + 部分完成态（4 处重复降级代码，结构最诚实）；② catch 内补 `markWriter`、文案改“部分完成”（零结构改动，但须在文档公开承认无命令级事务）。**建议 ② + 文档声明**，成本低且与 best-effort 定位一致。

**5. 守卫缺“非零采集”断言，结构上存在 0 采集全绿风险**

证据：`scripts/selftests/groups-e.mjs:636-654` 若采集正则失配，`deps` 全空，`missing.length===0` 与 `cycles.length===0` 在 0 条边上恒真，整个 G46 全绿且无断言统计边数；`scripts/selftests/groups-c.mjs:147-151` 若 `## 脚本` 下的代码块语言标记从 `bash` 改成 `sh`，`scriptBlock=''` → 循环 0 次，“SKILL 开关 ⊆ 白名单”半边静默通过，而 `:142` 只验 `!!skill`。当前实测采集数全部正常（86/86、21/21、15/15），所以这是**结构性风险**而非现存失效。

选项与代价：各加一条 `edgeCount > 0` / `skillSwitches.length > 0` 断言，代价≈0、无行为影响。**建议直接加**，符合“修好现有守卫优先于新增守卫”。

**6. 分区正则守卫差一个字符，静默放行 16 处内联**

证据：`scripts/selftests/groups-e.mjs:676` 的守卫 `/\^##\\s\+/` 只匹配字面 `^##\s+`；`grep` 实测 markdown.mjs 之外有 16 处 `/^##\s*<标题>/`（`loops.mjs` 3、`memory.mjs` 2、`wire.mjs` 1、`tidy.mjs` 5、`recall.mjs` 5），`\s*` 不被匹配 → 守卫采集 0 条、“各模块不内联分区边界正则”全绿。后果见第三节：`##下一步`（无空格）时 head 认、end 不认，分区边界吞并后续分区，tidy 搬运范围越界。

选项与代价：① 把 `SECTION_BOUNDARY_RE` 放宽为 `/^##\s*/`、head/end 同用并对齐 `scripts/lib/markdown.mjs:90` 的 ≤3 空格口径（1 处改动 + 回归，须同步把无空格标题合法化写进注释）；② 全部内联收敛到 `sectionBounds` / 新增 `sectionByTitle`（改 6 文件调用面 + 全量回归）；③ 只改注释如实写两套口径（零成本，继续误导）。**建议 ①**，同时把守卫正则改成覆盖 `\s*` 变体并加采集量断言（与第 5 条合并交付）。

**7. `selftest` worker 无 error/timeout 监听，spawn 失败可永久挂起**

证据：`scripts/selftest.mjs:71-79` 只监听 `exit`；spawn 本身失败时 `exit` 不触发，`await Promise.all` 永久挂起、无输出、沙箱不清理。另 `:55` 的 `fs.rmSync(ROOT)` 只在 `printSummary` 正常路径，`scripts/selftest-harness.mjs:21-32` 崩溃分支与损坏 JSON 抛顶层异常时 ROOT 残留。

选项与代价：加 `error` 监听并 resolve、worker 级超时、清理改 `try/finally`（可加 `KOM_SELFTEST_KEEP` 保留现场）。代价低、无行为影响。另 `scripts/selftest-harness.mjs:108-118` 的 `kom()` 忽略 `r.error`/`r.signal`，`status=null` 时排查信息为空（但 `scripts/check.mjs:24` 把 null 计 failed，**不误判成功**，已证伪）。

**8. `CMD_SWITCHES` / `BATCH_SWITCHES` 零行为断言**

证据：23 个 lib 模块中 8 个在 selftests 里零点名（`args`、`batch-state`、`doctor`、`harvest`、`init`、`limits`、`logs`、`stale`）；`scripts/lib/args.mjs:20-48` 两张适用性表无任何断言，而 `assertSwitches`（`:50-59`）正是防“开关静默忽略”的核心；`scripts/selftests/groups-c.mjs:143` 只锚定 21 个白名单名。需说明：零点名 ≠ 零行为覆盖，这些模块均经 kom 子进程间接执行，缺的是**表结构本身**的契约断言。

选项与代价：① 采集两表并断言每 key ∈ 白名单 + 表驱动用例（中等改动，覆盖最实）；② 只加“表非空 + key 全在白名单”两条静态断言（代价≈0）。**建议先 ②**，再按排期做 ①。

### P2 · 一致性与可维护性

**9. `wire` 多块指针与护栏缺口**：`scripts/lib/wire.mjs:25` 只比布尔 `includes`，两个完整块时 `true===true` 不判残缺；`:34`/`:256` 正则无 `g`，只改 / 删首块却仍报成功。`:258-262` 注释称“用户自己的内容哪怕只有一行标题也保留”，实现却是 `rest === '# '+basename` 即 `fs.rmSync`。`:99-106` 的 `underTmp` 护栏仅 `wireGlobal` 调用，`cmdUnwire`（`:270-272`）无护栏却可能删真实指令文件。选项：start/end 计数配对 + 正则加 `g`（多块时整文件重写、须先 warn）；护栏抽公共函数供两者共用（unwire 需加 `--force` 并改文档）。

**10. `doctor` 指针校验被 `if (pm)` 整体门控**：`scripts/lib/doctor.mjs:102-103` 只要块内含 `recall` 就 `ok('已是双行版')`；`:105-106` `const pm = ...match(...)` 后 `if (pm)` 无 else，C-01 的 realpath 比对（`:109-123`）只在反引号命令行格式命中时跑。手写 / 旧格式指针 `pm=null` 时整段跳过，`issues=0`、`:204` 报“体检通过”。选项：pm 缺失即 `bad` 提示重跑 wire（历史手写指针会新增告警）；或把 `:102` 判据收紧为 `pm != null`（绑定 wire 输出格式）。另 `:71` `real === self` 大小写敏感，而 `:117-118` 已用 `toLowerCase()`，与 C-01 自述口径不一——`realpathSync` 通常已规范化，属实机风险低的残余，一行可修。

**11. 重复实现**：`scripts/lib/project.mjs:13-14`/`:71` 硬编码记忆层位置，而 `:58` 已有 `MEM_DIR_RELS`，`scripts/lib/recall.mjs:33` 第三套数组、`scripts/lib/init.mjs:62` 用 `rev-parse --show-toplevel` 第四种判根——**新增一个记忆层位置要动 3～4 处**，漏改即“发现”与“孤儿检测”口径分叉。`scripts/lib/registry.mjs:42` 与 `:175` 两份逐字相同的 `isRow` 正则。CRLF：`scripts/lib/wire.mjs:31`/`:255` 已按 B-07 跟随行尾，但 `prefs`/`loops`/`tidy` 的写路径仍 `split(/\r?\n/).join('\n')` 把 CRLF 整文件改 LF——B-07 只修了 wire。截断三套且单位不一（`recall` 用 `.length`、`search` 用码点、`tidy` 用句读裁）；`search.mjs:57/58/72/196`、`memory.mjs:211` 的魔法数无具名，对照 `scripts/lib/tidy.mjs:26-52` 13 个带理由常量。

**12. 死代码与未消费返回值**：`scripts/lib/git.mjs:23` `lastGitFailure()` 全 scripts 零调用（`gitScene:50` 直接读模块内变量）；`scripts/lib/args.mjs:5` 导入 `ok` 未使用；`scripts/lib/base.mjs:128` `writeTextQuiet` 返回 `false` 但 `memory.mjs`、`registry.mjs` 各调用点均不检查；`86400000` 在 `base.mjs:145` 与 `stale.mjs:18` 各写一遍。

**13. 规模与逼近阈值**：最大生产文件 `scripts/lib/tidy.mjs` 625 行、`scripts/lib/batch.mjs` 518 行、`scripts/lib/recall.mjs` 431 行；最长生产函数 `cmdBatch` 202 行（`scripts/lib/batch.mjs:199`）、`cmdDoctor` 150 行（`scripts/lib/doctor.mjs:58`）——复核为长而扁平、无深嵌套，属可维护性而非正确性风险。测试侧 `scripts/selftests/groups-e.mjs` 已 58,107 字节，距 `:1044` 的 60KB 守卫阈值仅剩 3.3KB；`G40`/`G11` 两个用例函数各 222/219 行。

**14. CI 覆盖**：`.github/workflows/ci.yml:20-22` 只跑 `check`/`test`/`test:serial`，而 `package.json:14` 已定义 `npm run doctor` 却未跑（自测里的 doctor 全在沙箱内，非真实部署体检）；矩阵仅 Node 18/20，本地 v24 全绿但无 CI 保障。选项：加 doctor 步（需 CI `KOM_HOME` fixture，否则会误报）；矩阵加 22（+2 组合时长）。

**15. G50 硬编码与阈值**：见第三节，`scripts/selftests/groups-e.mjs:1040` 钉死 50 组，新增第 51 组时入口能调度而 G50 立刻红。选项：改为与入口同一连续性校验并给 60KB 配预警线 / 拆分计划；或保留硬编码作为棘轮但写进注释（零成本，与 A-05 目标冲突仍在）。

**16. 恒真断言残留**：`scripts/selftests/groups-a.mjs:351` 因 `:337` 只写一次“第一条”，`indexOf < lastIndexOf` 恒 false 被 `|| includes` 兜成恒真，“按序”零校验。选项：写 2 条完成项并断言次数与顺序（1 个用例）。

**17. 架构注释校准**：`scripts/kom.mjs:48` 的“依赖单向”“入口只做解析与分发”建议改注为“职责索引、非依赖顺序；入口含解析 + 只读策略 + 用法与错误收口 + 分发”，零代码、零回归。这是**刻意取舍**而非疏漏：项目核心卖点是零依赖 + Markdown 事实源，引入 ESLint / JSDoc 类型检查会破坏“不需要 npm install”，因此结构性问题应走“自带静态契约脚本 + 注释校准”，不宜为大重构付 903 次调用的全量回归代价。

## 六、既有审计复核（不复读，只给结论）

- **确认已修复（抽查符号全部落地）**：`assertBatchFilename`（`scripts/lib/batch.mjs:45`）、`setFocusReady`（`scripts/lib/loops.mjs:23`）、`readTextOrThrow`（`scripts/lib/base.mjs:55`）、`dirManifest`/`isDeliverable`（`scripts/lib/doctor.mjs:30-34`）、realpath 比对（`scripts/lib/doctor.mjs:64/70/111/113`）、`ARCHIVE_BANNER`（`scripts/lib/tidy.mjs:54`）、`wire` 加锁（`scripts/lib/wire.mjs:272`）。自测 1113/0 与台账一致。
- **修复不彻底（本次新增结论的主要来源）**：B-05（2/69）、B-07（仅 `wire`）、A-05（G50 硬编码 + `groups-a:351`）、D-04 / D-10（子串判重）。
- **经复核为误报 / 证伪**：`CMD_SWITCHES['batch'] === undefined` 看似漏校验，实际 `scripts/lib/batch.mjs:203` 用 `BATCH_SWITCHES[sub]` 补齐；`scripts/check.mjs:24` 把 `status=null` 计 failed，不误判成功；`scripts/selftests/groups-a.mjs:246` 第一项冗余但非恒真；`scriptSource()` 的 `\.mjs` 采集 86/86 正常；“`readText` 完全没修”证伪（已新增严格读取函数，只是覆盖不全）；“D-01 清单可被新文件绕过制造误报”证伪（白名单天然免疫，方向安全）。

## 七、改进路线（按梯队，含验收口径）

| 梯队 | 范围 | 建议顺序 | 全局验收口径 |
|---|---|---|---|
| 一 · 数据完整性 | 第 1～4 条 | 先收口 `readForRewrite`（含 `batch done` 快照失败改 `fail`）→ 幂等判重严格化 → 锁 token → 瘦身部分完成态 | 每条补一个故障注入用例：模拟 `EACCES`/`EBUSY` 时目标文件零改动且退出码 1；判重改行首严格匹配后旧月报迁移用例通过；两进程 stale 接管后旧持有者退出不删新锁 |
| 二 · 守卫可信度 | 第 5～8、14、15、16 条 | 先加“非零采集”断言（代价≈0）→ 修 `\s*` 正则覆盖 → 清恒真断言、G50 去硬编码 → worker error/timeout + `finally` 清理 → CI 补 doctor / Node 22 | 每条守卫补**负向探针**：故意把采集正则改错 / 把 `bash` 改 `sh`，守卫必须红；`npm test` 1113+ 且 0 失败；`node --check` 32/32 |
| 三 · 可维护性 | 第 9～13、17 条 | 注释 / 文档校准（零回归）→ 删死代码、补具名常量 → 抽 `walkUp`/`isRow`/行尾单点 → 最后按子命令拆 `cmdBatch` | 每批改动后跑针对性验证 + 一次全量回归；拆 `groups-e` 时同步 G50 断言 |

**架构张力**（不宜用“加规则”一刀切）：零依赖与 Markdown 事实源是这个技能能被任意编辑器直接读取的前提，任何引入 ESLint / 类型检查 / 事务库的建议都会抬高使用门槛；因此第 17 条走注释校准、第 5/6 条修现有守卫，比新增守卫优先级更高——**失效的守卫比明确的“不设守卫”更危险**。另 best-effort 并发边界已显式声明，第 3 / 4 条是在该边界内收紧，不是把定位改成强一致。

逐卡拆解、依赖顺序与可执行验收标准见 `.scratch/archive/2026-11-14-01-code-quality-backlog.md`。

## 八、复核方法与边界说明

- 四路子代理按“文件面不相交”并行取证：基础层（11 文件）、读写核心（8 文件）、批次运维与入口（5 文件）、自测守卫（10 文件 + CI）。每路提示词均要求“只读不改、每条结论附文件:行号、未找到明确说未找到、禁止编造”。
- 主代理对每条“缺陷”指控亲自 `grep` / `read` 复核；用 Node 脚本复刻 G46 的采集正则与 DFS，实测 23 文件 / 86 边 / cycles=0 / 组注册 50 / 白名单 21，与子代理报告一致。
- 本次**审计阶段没有改动任何项目文件**：未写代码、未提交；`npm test`、`node --check`、两个统计脚本均为只读验证（自测沙箱在系统临时目录，临时脚本跑完即删）。后续整改由 `.scratch/archive/2026-11-14-01-code-quality-backlog.md` 排期执行。
- 本报告落档为 `docs/` 文档，不触发 `SKILL.md:15-18` 的版本递增（历史 docs 归档提交同样不升版本）；后续卡片实施涉及 `scripts/` 时须按该规则递增 patch 并同步更新日志。
- 提交按项目规则：`.scratch/archive/2026-11-12-00-defect-register.md:86`“用户要求提交时才创建 Git 提交”。

## 九、补记（2026-11-14 晚，用户复核）

用户指出一个审计未覆盖的链路缺口：`kom` 生成的 AGENTS.md 指针块只有「开工先读」，没有「收尾要写」；`kom log` / `kom focus` 只出现在 `kom --help`，不在任何 AGENTS.md。结论：读侧有明确指令、写侧没有，记忆会只读不写、水位停在旧位置。已在 v0.0.10 修复：全局与项目指针块各补「收尾要写」一句，`kom recall` 末尾固定提示，文档明确「读写闭环，缺一不可」；G27 增 4 条断言。详见排期卡「七、收口后补充」。
