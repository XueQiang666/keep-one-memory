# 全仓审计复审与缺陷排期修复（2026-12-27）

- 制定日期：2026-12-27
- 状态：**已完成（2026-12-27，含复审修复；2026-12-28 拍板项处理完毕）**——R1–R11 全部修复并收口（11 张卡均 `resolved`，见 `.scratch/archive/defect-remediation-2026-12-27/issues/`；`check` 227/227、全量 `npm test` 6937/0，改动未提交）。原立卡记录：阶段一至三（R1–R11）经 `/to-spec` + `/to-tickets` 落 `.scratch/archive/defect-remediation-2026-12-27/`（spec + `issues/01`–`11`，一卡一缺陷，全部 `ready-for-agent`、无硬阻塞边）；用户已确认测试缝与拆卡粒度。2026-12-28 用户拍板「按建议处理」S1–S7：S1 / S2 / S3 / S7 落地（S2 / S7 另立卡并归档 `.scratch/archive/skill-spec-2026-12-28/`），S4 / S6 只登记，S5 维持现状；「承前登记」只登记不排期。
- 来源：2026-12-27 全仓审计（对话内报告）+ 同日复审。审计方式：机械分析脚本（全量 105 个 lib 模块的依赖图、导出引用、同名定义、长函数、配置键）+ 精读约 20 个核心文件（入口层、写安全地基、交付白名单、SKILL.md、安装副本）。**未逐行审**：`recall` / `search` / `tidy` / `reflect*` / `prefs` / `capture` / `markdown` / `loops` / `pitfalls` 主体、全部自测与开发脚本——这些区域只有 grep 级信号，本文不对其下缺陷结论。原计划并行子代理全部因限流失败，复审亦未补齐这块覆盖。
- 实现基线：0.1.12（`package.json` / `SKILL.md` frontmatter；提交 `b23ba23`）。工作区已有未提交改动（`.keep-memory/log/2026-12-27.md`、`open-loops.md` 为审计日志与接力棒）；本文件另行新增，不自行提交或推送。
- 验证基线：`npm run check` 227/227 通过、action SHA 校验通过（2026-12-27，Windows）；`npm test` **未复跑**，开工前先记录基线。官方校验器 `skills-ref validate .` 通过（`Valid skill: .`）。
- 排期方式：按风险与依赖推进，不设工期或日历完成日期。等级口径沿用 [2026-12-22 排期](./2026-12-22-defect-remediation-roadmap.md)（P0 确定的运行时错误 / P1 边界与一致性缺陷、改动小 / P2 低概率、卫生项 / C 架构与过度设计，需拍板）。
- 与历史台账的关系：不追改 `.scratch/archive/` 与已发布版本段；与 12-22、12-13 两份排期重叠的条目一律标「承前」并沿用其拍板（见「四」），本轮只针对 0.1.12 现状的新发现。本轮**无 P0**。

## 一、目标与边界

修掉已实测确认的入口与交付缺陷，再收敛 0.1.12 新代码里的单一来源回潮；SKILL 规范层面的差距属于产品取舍，列拍板项。不新增功能、不引入依赖、不重写。

**不纳入本轮范围**（附重开条件，按 `conventions.md` 不悄悄重启）

- 未审模块的逐行审计（见「来源」）。重开条件：限流恢复后另开一轮只读审计，或用户点名。
- 大拆分重构（`recall.mjs` 等热点、`base.mjs` 枢纽、`cli-spec` 全量迁移、裁测试）：承 12-22 拍板，见「承前-1～4」。重开条件：出现明确性能/冲突证据，或用户点名立项。
- 升版本、提交、推送。重开条件：用户明确许可。

## 二、缺陷清单（R）

源码行号为 0.1.12 / `b23ba23` 快照；实施时以函数和实际实现为准。链接相对当前文档目录。

| ID | 等级 | 问题与影响 | 证据 | 主要位置 | 阶段 | 状态 |
|---|---|---|---|---|---|---|
| R1 | P1 | `parseArgs` / `assertSwitches` / 只读模式判定在入口 `try` 之外：参数错误抛出的 `userError` 无人收口，终端输出 Node 英文堆栈。实测 `kom recall --days 1` 输出 `at errorOf (file:///…/errors.mjs:20:15)` 与 `node:internal/modules/run_main`，退出码 1；`--bogus`、`--if-ver` 缺值同。违反 [kom.mjs:48](../../scripts/kom.mjs#L48)「按中文原因报错，默认不吐英文堆栈」与 [errors.mjs:2](../../scripts/lib/errors.mjs#L2)「退出收敛到入口」 | 解析 [kom.mjs:118-120](../../scripts/kom.mjs#L118-L120)、只读判定 [:127-140](../../scripts/kom.mjs#L127-L140)、`try` 起于 [:144](../../scripts/kom.mjs#L144)；`--help` 的动态 import [:115](../../scripts/kom.mjs#L115) 同在 try 外 | [kom.mjs](../../scripts/kom.mjs#L118-L120) | 一 | 已完成 |
| R2 | P1 | 暂存换入成功后旧副本备份清理失败被 `catch {}` 静默吞掉，且后续构建从不回收：开发仓 `dist/` 实测残留 8 个 `.skill-staging-*.old`（2026-12-20～12-27，约 12MB），各目录 85–132 个文件不等（完整包 137 个）——即删到一半中止。`removeTreeSafe` 重试总等待仅约 225ms，Windows 杀软/索引器占用更久即抛错；无任何告警与清扫 | 清理 [deliverable.mjs:256-258](../../scripts/lib/deliverable.mjs#L256-L258)；暂存与备份命名 [:228-229](../../scripts/lib/deliverable.mjs#L228-L229)；重试 [io.mjs:139-151](../../scripts/lib/io.mjs#L139-L151)（5 次 × 15ms 递增） | [deliverable.mjs](../../scripts/lib/deliverable.mjs#L256-L258) | 一 | 已完成 |
| R3 | P2 | `KOM_DEBUG = Boolean(process.env.KOM_DEBUG)`：`KOM_DEBUG=0` 也开启调试堆栈，与 `readOnlyMode()` 的 `=== '1'` 口径不一致 | [runtime.mjs:17](../../scripts/lib/runtime.mjs#L17)；对照 [args.mjs:30-32](../../scripts/lib/args.mjs#L30-L32) | [runtime.mjs](../../scripts/lib/runtime.mjs#L17) | 一 | 已完成 |
| R4 | P2 | 锁门闩残留后自愈要等 120 秒：门闩临界区只有毫秒级（持锁判定 + 建锁文件，最长含一次 3 秒超时的进程起点探测），却与锁文件共用 `LOCK_STALE_MS`。`withGate` 的 `finally` 里 `rmdirSync` 失败被容忍后，两分钟内每次抢锁都得到 EEXIST 并按「另一 kom 进程正在写」拒写，只能人工移除 | 常量 [lock.mjs:15](../../scripts/lib/lock.mjs#L15)；残留提示 [:91-99](../../scripts/lib/lock.mjs#L91-L99)；接管年龄判定 [:153](../../scripts/lib/lock.mjs#L153)、[:167](../../scripts/lib/lock.mjs#L167)；临界区内容 [:211-232](../../scripts/lib/lock.mjs#L211-L232) 与 [platform.mjs:46-49](../../scripts/lib/platform.mjs#L46-L49) | [lock.mjs](../../scripts/lib/lock.mjs#L15) | 一 | 已完成 |
| R5 | P1 | npx 稳定副本与 `kom build` 产物不含 `LICENSE`，而 `SKILL.md` frontmatter 声明 `license: MIT`。交付正则只收 `SKILL.md` / `config.defaults.json` / `package.json` 与三个目录；发布仓导出另有显式补 `LICENSE`（[export-release.mjs:32-38](../../scripts/export-release.mjs#L32-L38) 注释「发布目录少一个 LICENSE 是事故」），唯独 agent 宿主实际加载的 `~/.agents/skills/keep-one-memory` 没有。实测 `dist/skill` 根目录无 `LICENSE` | [deliverable.mjs:20](../../scripts/lib/deliverable.mjs#L20)；`copyDeliverablesAtomically` 只铺 `listDeliverables` [:265-273](../../scripts/lib/deliverable.mjs#L265-L273) | [deliverable.mjs](../../scripts/lib/deliverable.mjs#L20) | 二 | 已完成 |
| R6 | P2 | `SKILL.md` 写「版本与变更历史见 `CHANGELOG.md`」，但稳定副本与 `dist/skill` 均不含该文件（320KB，也不该带）：安装副本里这根指针悬空，agent 照着读会扑空 | [SKILL.md:16](../../SKILL.md#L16)；实测 `dist/skill` 无 `CHANGELOG.md` | [SKILL.md](../../SKILL.md#L16) | 二 | 已完成 |
| R7 | P2 | 未知开关的报错把全部约 90 个开关列为「合法开关」（实测 `kom recall --bogus` 输出一整行全量清单），用户和 agent 都无法从中找到该命令的可用项；`assertSwitches` 已能按命令列清单，`parseArgs` 却不能 | [args.mjs:137-139](../../scripts/lib/args.mjs#L137-L139)；对照按命令清单 [:107-112](../../scripts/lib/args.mjs#L107-L112) | [args.mjs](../../scripts/lib/args.mjs#L137-L139) | 二 | 已完成 |
| R8 | P2 | 不支持 `--` 结束符：`parseArgs` 把任何以 `--` 开头的参数当开关，`kom log "--xxx"` / `kom focus "- -"` 之类以双连字符开头的文本无法录入，只能改写措辞 | [args.mjs:131-140](../../scripts/lib/args.mjs#L131-L140) | [args.mjs](../../scripts/lib/args.mjs#L131-L140) | 二 | 已完成 |
| R9 | P2 | **单一来源回潮（承 12-22 A4 口径）**：`normPath` 在 `repair.mjs` 与 `sync.mjs` 各一份且实现不同——前者 `path.resolve` 后去尾部分隔符，后者先把反斜杠换成 `/` 再去尾。同一输入得到 `d:\a\b` 与 `d:/a/b` 两种归一形，两处结果若互相比较即误判 | [repair.mjs:54-56](../../scripts/lib/repair.mjs#L54-L56) ↔ [sync.mjs:43-45](../../scripts/lib/sync.mjs#L43-L45) | 见左 | 三 | 已完成 |
| R10 | P2 | 同类回潮：`validDay` 两套实现（`capture.mjs` 用 `new Date(…T00:00:00)`，`markdown.mjs` 用正则 + 字段解析）；`DAY_MS` 在 `boot-log.mjs` 私拷一份，而 [runtime.mjs:29-30](../../scripts/lib/runtime.mjs#L29-L30) 注释称其为单点 | [capture.mjs:273-275](../../scripts/lib/capture.mjs#L273-L275) ↔ [markdown.mjs:385-387](../../scripts/lib/markdown.mjs#L385-L387)；[boot-log.mjs:15](../../scripts/lib/boot-log.mjs#L15) ↔ [runtime.mjs:30](../../scripts/lib/runtime.mjs#L30) | 见左 | 三 | 已完成 |
| R11 | P2 | 同类回潮（承 12-22 A3 口径）：非门面模块里仅本文件使用的导出 5 个——`search.mjs` `estTokens`、`defense.mjs` `redactSecretSegments`、`hooks.mjs` `hookConfigPath`、`host-write.mjs` `hashChange`、`console.mjs` `createConsoleServer`。另 `pitfalls-read.mjs` 有 16 个、`reflect-read.mjs` 有 9 个同类导出，但两者经 `export *` 门面再导出，按 A3「门面保留」口径不动的只登记（实施复核：`hookConfigPath` / `createConsoleServer` 被 `selftests/fixtures/` 探针夹具 import，保留导出，实际去 3 个） | 2026-12-27 扫描（标识符在其它 lib / 入口 / 自测 / `templates/console.html` 的引用计数） | `scripts/lib/*.mjs` | 三 | 已完成 |

## 三、SKILL 规范符合性（S，拍板项）

官方 `skills-ref validate .` 通过；`name`（15 字符、与目录同名）、`description`（91 字符，含「何时调用」）、`license`、`compatibility`（96/500）、`metadata.version`、正文行数（97 行、4.8KB）均合规。以下是规范字面之外的差距，全部需要用户拍板；2026-12-28 用户「按建议处理」后的结论见「十」。

| ID | 差距 | 证据 | 建议 |
|---|---|---|---|
| S1 | 首次加载即自安装：`SKILL.md` 要求首载时跑 `setup`（自举 + `install --link --hook`，改编辑器配置与钩子）。技能生态通常期望显式安装，这是最不像标准 SKILL 的一处 | [SKILL.md:18-21](../../SKILL.md#L18-L21) | 待拍板：保留但把「会改哪些文件」写明，或改成提示用户执行 |
| S2 | `references/command-reference.md` 117,731 字节（292 行），agent 查一个开关就要读约 4 万 token，违背「reference 文件保持聚焦」 | `wc -c references/*.md`（2026-12-27）；`SKILL.md` 把「全部命令与参数」指到它 | 待拍板：按命令族拆成多个文件并留索引页。约束：`groups-c1.mjs:350-352` 要求 args 白名单每个开关都在 command-reference 出现（据 12-13 排期），拆分后锚定要同步 |
| S3 | 未声明 `allowed-tools`（规范可选、实验性）：脚本密集型技能不声明，宿主里每次 `node scripts/kom.mjs` 都要授权 | `SKILL.md` frontmatter | 待拍板：是否加（如仅放行 `node …/scripts/kom.mjs`） |
| S4 | `metadata.openclaw` 是嵌套对象，规范原文写「string 到 string 的映射」；官方校验器放行，严格客户端可能拒收 | `SKILL.md:8-11`；[CHANGELOG.md:1093](../../CHANGELOG.md#L1093) 记载为有意加入 | 建议：保持，登记为已知风险 |
| S5 | `SKILL.en.md` 不是规范文件名，任何宿主都不加载；它只在开发仓与发布仓导出里，npm 包不含。双份手工同步由组 104 守卫 | [export-release.mjs:34](../../scripts/export-release.mjs#L34)；`package.json` `files` 无此文件 | 待拍板：维持现状（定位为发布仓文档），或补进 npm `files` |
| S6 | `config.defaults.json` 有 447 个 `params` 叶子键 | `node -e` 统计（2026-12-27） | 建议：只登记，另立「参数治理」时再判 |
| S7 | 只读模式按「命令」而非「读写」放行，屏蔽了纯读子模式：`reflect --list-dismissed`、`pref --approvals`、`improve`、`build --check`、`install --dry-run`、`editors` 在 `KOM_READ_ONLY=1` 下全部被拒 | [kom.mjs:126-139](../../scripts/kom.mjs#L126-L139) | 待拍板：改成声明式「只读子命令表」放行纯读子模式 |

## 四、承前登记（已拍板，本轮不排期）

| 编号 | 现状证据 | 承前拍板 |
|---|---|---|
| 承前-1 | `base.mjs` 桶模块双口径：78 个文件仍从 `base.mjs` 引，19 个文件直接引拆出的小模块 | 12-22「不纳入本轮」：枢纽拆分单独立项 |
| 承前-2 | `cli-spec.mjs` 只迁了 `focus` / `log` / `pitfall`，其余命令仍在 `args.mjs` 旧表 | 12-22 O-05：不全量迁移，走增量规则 |
| 承前-3 | 超长函数：`renderRecall` 约 377 行、`cmdSearch` 约 265、`usage` 约 226、`searchMemory` 约 219、`setFocus` 约 163 | 12-22 A5：本轮不拆 |
| 承前-4 | 自测 104 个 `groups-XX.mjs`、约 2.9 万行（12-22 为 78 文件 24,163 行） | 12-22 O-06：不裁测试 |
| 承前-5 | 四处手写 CLI 文档面（`kom.mjs` 顶部注释 / `usage.mjs` / `SKILL.md` / `command-reference.md`） | 12-13 已登记 |
| 承前-6 | `package.json` `files` 与交付白名单两份清单；新证据：npm 包不含 `SKILL.en.md` | 12-22 O-02：保留现状（见 S5） |
| 承前-7 | `hooks` 遇带注释的 `settings.json`（JSONC）拒装而非覆盖：`JSON.parse` 失败即报「先修好再装」（[hooks.mjs:375-380](../../scripts/lib/hooks.mjs#L375-L380)） | 设计限制，fail-closed；只登记 |
| 承前-8 | 原子写不 fsync；崩溃残留的 `.*.tmp-*` 不清扫（已排除出 MEMVER 与 git，只占磁盘）[io.mjs:84-105](../../scripts/lib/io.mjs#L84-L105) | 挂账观察 |

## 五、基线数据（2026-12-27 扫描）

- lib：105 文件 / 25,634 行；最大 `recall.mjs` 1,321 行。依赖 0 循环。
- 依赖口径：`base.mjs` 扇入 78（直接引小模块的文件 19 个）；fan-in ≤ 2 的模块 54 个（其中 `bloat.mjs` 静态扇入 0，实为入口经 `devOnly()` 动态加载，不是死模块）。
- 导出：809 个导出符号；按标识符引用扫描，非门面且仅本文件使用 5 个（R11）。其余分类受入口 `(await import()).cmdX` 属性访问的扫描口径影响，实施 R11 时按同口径重扫。
- 同名定义：10 组，其中核实为真重复 3 组（R9、R10）；`hostId`、`ALIAS_LINE_RE` 为同名异义；`bloat` / `scale` 的 `withSandbox`、`MAX_ROUNDS` 未核实。
- 配置：`config.defaults.json` 的 `params` 节 447 个叶子键、65 个参数组。
- 交付：`dist/skill` 137 文件 / 2.0MB（scripts 105、templates 19、references 10）；最大文件 `command-reference.md` 115KB。

## 六、阶段排期

### 阶段一：正确性与一致性（R1–R4）

- [x] R1：把 [kom.mjs:112-140](../../scripts/kom.mjs#L112-L140) 的 `--help` 动态 import、`parseArgs`、`assertSwitches` 与只读模式判定纳入统一收口（包进 `try`，或抽一个「解析失败 → `fail(e.message)`」的小包一层）。只改出口形态，报错文案与退出码不变。
- [x] R2：`copyDeliverablesAtomically` 的备份清理失败时走 stderr 提示（stdout 须保持可解析，口径同 [lock.mjs:97-98](../../scripts/lib/lock.mjs#L97-L98)）；新增「换入前清扫同目录过期 `.‹name›-staging-*.old` 与残留暂存目录」，年龄阈值须大于一次构建时长（防误删并行构建的在途暂存），一律走 `removeTreeSafe`。可选：`doctor` 报残留计数。
- [x] R3：`KOM_DEBUG` 改为显式判定（非空且不为 `0`），或文档写明「任意非空即开」。
- [x] R4：门闩接管阈值单列常量（建议 30 秒：覆盖进程起点探测 3 秒超时的余量），`LOCK_STALE_MS` 仍只管锁文件。

**验收**：R1 子进程断言 `recall --days 1` / `--bogus` / `focus --if-ver` 的 stderr 不含 `at ` 与 `node:internal`、退出码仍为 1；R2 在沙箱里让备份目录不可删（或注入失败缝），断言有提示、`copyDeliverablesAtomically` 仍返回成功，再放一个超过阈值的 `.old` 断言被清扫、未超龄的不动；R3 断言 `KOM_DEBUG=0` 不吐堆栈、`KOM_DEBUG=1` 吐；R4 断言门闩残留在新阈值后被接管、锁文件 stale 口径不变（既有组 270 等锁相关组全绿）。`npm run check` 全绿、全量 `npm test` 全绿；改动写入 `CHANGELOG.md` `## [未发布]` 的 `### 修复`。

### 阶段二：交付与文档一致性（R5–R8）

- [x] R5：交付正则补 `LICENSE`；同步 `export-release.mjs` 显式补件表（避免重复登记）与交付计数类守卫（组 195、`groups-ah` 泄漏检查）；`kom build` 后断言 `dist/skill/LICENSE` 存在。
- [x] R6：改写 `SKILL.md:16` 指针（如「版本与变更历史见发布仓 `CHANGELOG.md`，安装副本不含」），`SKILL.en.md` 同步（组 104）；注意 `SKILL.md` 8KB 上限（据 12-22 排期 A4 记载，`groups-m.mjs:98` / `groups-n.mjs:114`）。
- [x] R7：`parseArgs` 遇未知开关时，若首个位置参数是已登记命令，只列该命令的合法开关（复用 `CMD_SWITCHES` / `BATCH_SWITCHES`；`batch` 无子命令列子命令并集）。
- [x] R8：`parseArgs` 支持 `--`：其后参数一律按位置参数处理；同步 `usage.mjs` 与 `command-reference.md` 一句说明。

**验收**：R5 安装副本与 `dist/skill` 含 `LICENSE`，`export-release` 导出清单不变或按预期 +0；R6 中英 `SKILL.md` 字节上限守卫全绿；R7 断言 `recall --bogus` 只列 `--verbose`、无命令时仍列全量；R8 断言 `kom log -- "--x"` 原样录入，且既有「未知开关」类断言不受影响。`npm run check` 全绿、全量 `npm test` 全绿；R5/R6 写入 `### 修复`，R7/R8 写入 `### 变更`。

### 阶段三：单一来源回潮（R9–R11）

- [x] R9：`normPath` 收敛到一处（建议 `platform.mjs`，与 `lowerPath` 同居），统一归一形；`repair.mjs` / `sync.mjs` 改引。先全仓 grep 确认两处结果没有互相比较的调用点。
- [x] R10：`capture.mjs` 改引 `markdown.mjs` 的 `validDay`；`boot-log.mjs` 改引 `runtime.mjs` 的 `DAY_MS`。行为以严格校验口径为准。
- [x] R11：去掉 R11 所列非门面导出中未被自测引用的 3 个（`hookConfigPath` / `createConsoleServer` 被探针夹具 import，保留）；门面再导出的只登记。

**验收**：无行为改动；依赖 0 循环；导出计数按同口径下降 3（原列 5 个里 `hookConfigPath` / `createConsoleServer` 被自测探针夹具 import 而保留）；全量 `npm test` 全绿；写入 `### 变更`。

### 阶段四：拍板项（S1–S7）

- [x] 用户逐条拍板后回填「十」（2026-12-28「按建议处理」）。S2 另立卡 `.scratch/archive/skill-spec-2026-12-28/issues/01-command-reference-split.md`（`groups-c1` 锚定改聚合读取后全绿）；S7 另立卡 `.scratch/archive/skill-spec-2026-12-28/issues/02-readonly-subcommands.md`（只读白名单语义变更）；S1 / S3 直接落地并补组 104 / 组 102 断言；S4 / S6 只登记；S5 维持现状。

## 七、横向约束与回归策略

- 不升版本、不提交、不推送；版本号与 `CHANGELOG.md` 同批的规则见仓库 `AGENTS.md`。
- 定向断言优先，必要时扩既有组，不新建大组文件（承 12-22 O-06）。
- 每条缺陷一个改动单元（暂不提交，待用户验收后按卡分批提交）；R2 的清扫逻辑与 R5 的白名单变更各自独立，便于回退。
- R1 只改错误出口形态：所有既有「退出码 1」断言必须不变。

## 八、验收与回填（开工后填）

| ID | 定向组 | `check` | `npm test` | CHANGELOG | 完成日期 |
|---|---|---|---|---|---|
| R1 | 组 28（D1 扩充） | ✅ 227/227 | ✅ 6906/0 | `### 修复` | 2026-12-27 |
| R2 | 组 167（CR-004 扩充） | ✅ 227/227 | ✅ 6912/0 | `### 修复` | 2026-12-27 |
| R3 | 组 28（R3 断言） | ✅ 227/227 | ✅ 6916/0 | `### 修复` | 2026-12-27 |
| R4 | 组 28（R4 断言） | ✅ 227/227 | ✅ 6919/0 | `### 修复` | 2026-12-27 |
| R5 | 组 195（+LICENSE 断言） | ✅ 227/227 | ✅ 6922/0 | `### 修复` | 2026-12-27 |
| R6 | 组 104（+指针断言） | ✅ 227/227 | ✅ 6924/0 | `### 修复` | 2026-12-27 |
| R7 | 组 28（R7 断言 ×7） | ✅ 227/227 | ✅ 6931/0 | `### 变更` | 2026-12-27 |
| R8 | 组 28（R8 断言 ×4） | ✅ 227/227 | ✅ 6935/0 | `### 变更` | 2026-12-27 |
| R9 | 组 222（单一来源守卫）+ 全量回归 | ✅ 227/227 | ✅ 6935/0 | `### 变更` | 2026-12-27 |
| R10 | 组 222（单一来源守卫）+ 全量回归 | ✅ 227/227 | ✅ 6935/0 | `### 变更` | 2026-12-27 |
| R11 | 导出重扫 + 全量回归 | ✅ 227/227 | ✅ 6935/0 | `### 变更` | 2026-12-27 |

> 2026-12-27 复审修复（两轴复审后）：组 28 再 +1（R7 `batch --bogus` 并集）、组 167 再 +2（R2 残留暂存清扫与 `.old` 配对保护），最终全量 `npm test` **6937/0**；同批修正 R2 清扫 `lstat` 判定、R7 `batch` 无子命令回落全量、`takesNextValue` 共用、文档与回填口径。
>
> 计数口径：表中为含复审修复的累计值（R6 6924 → R7 ×7 +7 → 6931 → R8 ×4 +4 → 6935；组 167 的 +2 在复审修复批末尾，故 R9–R11 行仍记 6935，最终 6937）。各卡 Comments 里的 `6934/0` 是复审修复前（R7 ×6）的当批计数，不是笔误。
>
> 2026-12-28 子代理两轴复审后补：R7 查表改 `Object.hasOwn`（组 28 再 +3：`constructor --bogus` / `batch toString --bogus` 回落全量、`constructor --verbose` 不崩）、R9 / R10 增组 222 单一来源守卫（+6），最终全量 `npm test` **6946/0**。
>
> 2026-12-28 S1–S7 拍板处理（按建议）：S1 首载写明影响面、S3 `allowed-tools: Bash(node:*)`（组 102 / 104 断言）、S2 命令参考拆为索引页 + 14 族文件（自测 `readCommandReference()` 聚合读取，锚定组全绿）、S7 声明式只读子命令表（组 34 断言，纯读子模式放行、`improve` 与 reflect 写 metrics 模式仍拒收）；S4 / S6 只登记、S5 维持现状；卡 `.scratch/archive/skill-spec-2026-12-28/`（01 / 02 均 resolved）。`npm run check` 227/227、全量 `npm test` **6976/0**（348.3s）。

## 九、风险

- **R2 清扫误删在途暂存**：并行构建的暂存目录很新，年龄阈值取小了会被当成残留。对策：阈值 ≥ 10 分钟，且只清 `.old` 与「无 `.old` 配对」的残留暂存目录（`lstat` 判定类型与时间、不跟随链接；残留暂存只清真实目录）。
- **R4 阈值过短**：门闩在进程起点探测期间可被持有约 3 秒，阈值必须明显大于它；30 秒是建议值，实施时以实测为准。
- **R5 交付计数守卫**：组 195 / `groups-ah` 可能钉死交付物数量，需同步而非绕过。
- **R8 解析语义变化**：`--` 从「未知开关」变为结束符，依赖旧行为的断言要逐个确认。
- **R11 去导出**：自测若直接 import 这些符号会红，先 grep 再动。

## 十、拍板项与结论（待用户）

- [x] 阶段一（R1–R4）、阶段二（R5–R8）、阶段三（R9–R11）：2026-12-27 立卡时确认，11 张卡全部 `ready-for-agent`（`.scratch/archive/defect-remediation-2026-12-27/issues/`）。
- [x] S1 首载自安装：保留并写明会改哪些文件（2026-12-28 按建议落地；`SKILL.md` / `SKILL.en.md` 首载自检写明 `setup` 写 `~/.agents/skills/keep-one-memory`、编辑器指令文件与 `settings.json` / `hooks.json` 钩子，中英 8184B / 8173B ≤8KB，组 104 守卫）。
- [x] S2 `command-reference.md` 是否拆分：批准并实施（2026-12-28；索引页 + 14 个命令族文件 `command-reference-*.md`，自测统一 `readCommandReference()` 聚合读取；卡 `.scratch/archive/skill-spec-2026-12-28/issues/01-command-reference-split.md`）。
- [x] S3 是否声明 `allowed-tools`：批准并实施（2026-12-28；`SKILL.md` / `SKILL.en.md` 增 `allowed-tools: Bash(node:*)`，空格分隔规范下模式内无空格，仅预放行 node 命令；组 102 / 104 守卫）。
- [x] S4 `metadata.openclaw`：按建议只登记（保持现状，记为已知风险；官方校验器放行，严格客户端可能拒收）。
- [x] S5 `SKILL.en.md` 定位：维持现状（2026-12-28；定位为发布仓文档，不补进 npm `files`，承前-6 / 12-22 O-02）。
- [x] S6 447 个参数键：按建议只登记（另立「参数治理」时再判）。
- [x] S7 只读模式是否改成按子命令放行：批准并实施（2026-12-28；`args.mjs` 声明式 `READ_ONLY_COMMANDS` + `READ_ONLY_SUBMODES` 表，`kom.mjs` 只查表；`improve` 写 metrics 与 reflect 写 metrics 模式仍拒收；卡 `.scratch/archive/skill-spec-2026-12-28/issues/02-readonly-subcommands.md`）。

## 十一、复审补记（2026-12-27）

- **确认**：R1–R11 全部按源码行号复核；R1 沙箱复现，R2 以 `dist/` 实测残留为证。
- **更正**：首轮口头报告称「npm 包带 `SKILL.en.md`」不成立——`package.json` `files` 不含它，该文件只在开发仓与发布仓导出；据此新增 S5。
- **改判为承前**：首轮把 `base.mjs` 双口径、`cli-spec` 半迁移、超长函数、测试命名列为「冗余设计」，实为 12-22 已拍板不立项项，本轮改列「四」。
- **二轮抽查无新发现**：`wire.mjs` 6 处动态正则均经 `escapeRe`；`markdown.mjs:462` 的裸 `split('\n')` 在 CRLF 下无害；`hooks.mjs` 对 JSONC 为拒装（承前-7）；控制台回环服务只绑 `127.0.0.1`、Host 白名单、随机令牌常量时间比较、POST 校验 Origin、CSP nonce，未发现问题；`ui --out` 只读守卫与 `pitfall --tech` slug 校验正确。
- **未覆盖**：见「来源」所列模块；建议另开一轮只读审计，重开条件见「一」。
- **2026-12-28 落地后复审（对话内报告，只读未改代码）**：实跑 `npm run check` 227/227、全量 `npm test` 6937/0，与本文件回填一致。发现 P2×3——R5 的 `LICENSE` 移出显式补件表后导出脚本不再对缺失报错（白名单扫描静默跳过）、R2 的换入前清扫自身失败仍静默空 `catch`、R4 漏改 `references/command-reference.md` 的门闩 120 秒口径——以及若干注释 / 断言口径项与三条无断言的新分支；另立 `.scratch/archive/review-remediation-2026-12-28/`（卡 01，`ready-for-agent`，未开工；当日已实现并 resolved，目录随后归档）。`.old` 配对规则（并发对端在途备份的保护缺口）等四项只登记不改，见该卡 Comments。
- **2026-12-28 子代理两轴复审**：固定点 `b23ba23`（改动全在工作区未提交），Standards / Spec 两轴并行。新发现并已修：R7 查表未防原型链键（`constructor --bogus` 抛 `TypeError`）、`CHANGELOG` R6 条目反斜杠转义残留、`INDEX.md` 排期行过期、`decisions.md` 出处与「用户拍板」措辞、`diagnostics` / `search` 的 `KOM_DEBUG=1` 注释、`usage.mjs` 说明行打断命令表、§八 计数口径矛盾、R9 / R10 无定向断言。已登记的延后项（P2×3 等）仍归 `.scratch/archive/review-remediation-2026-12-28/` 卡 01，不在此轮。
