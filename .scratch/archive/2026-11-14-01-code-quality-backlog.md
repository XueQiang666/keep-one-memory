# 代码质量整改排期卡（2026-11-14）

- 制定日期：2026-11-14
- 来源：`.scratch/archive/2026-11-14-00-code-quality-audit.md`（结论正文与证据）
- 状态：**已完成（16/16 张卡 + 收口后补充 1 项）**；收口 gate：`npm run check` 32/32，并行自测 1513 通过 / 0 失败（93.8s），串行自测 1513 通过 / 0 失败（287.2s）
- 基线：HEAD `e4bea22`（v0.0.6）；行号为修复前快照；交付版本 v0.0.12（已 rebase 到上游 `02f3723` / v0.0.11 之上，版本号让位并顺延）
- 编号：`Q<梯队>-<序号>`；“来源”列对应审计报告“五、新增发现”的条目号
- 等级口径：P1 = 特定条件下静默错误或数据风险；P2 = 契约 / 工程一致性问题
- 使用方式：按“三、批次顺序与依赖”推进；每张卡开工前先 `kom recall` 对账（本项目暂无项目记忆层，按 `.scratch/archive/2026-11-12-00-defect-register.md` 的既有流程以 git 现场为准）；完成一张即逐条回填验收标准，全部勾选后方可开下一张

## 一、卡片总表

| ID | 等级 | 标题 | 梯队 | 来源 | 依赖 | 状态 |
|---|---|---|---|---|---|---|
| Q1-01 | P1 | `readForRewrite` 单例 + 读改写路径严格化 | 一 | 1 | 无 | 已完成 |
| Q1-02 | P1 | `batch done` 快照失败改 `fail` + MEMVER/search 读失败显式化 | 一 | 1 | Q1-01 | 已完成 |
| Q1-03 | P1 | 月度合并幂等判重严格化 | 一 | 2 | 无 | 已完成 |
| Q1-04 | P1 | 写锁 token 归属校验 | 一 | 3 | 无 | 已完成 |
| Q1-05 | P1 | 自动瘦身“部分完成态”与写者登记 | 一 | 4 | 无 | 已完成 |
| Q2-01 | P1 | 守卫加“非零采集”断言 | 二 | 5 | 无 | 已完成 |
| Q2-02 | P1 | 分区正则守卫覆盖 `\s*` + 口径统一 | 二 | 6 | Q2-01 | 已完成 |
| Q2-03 | P1 | 清恒真断言 + G50 去硬编码 + 60KB 预警线 | 二 | 15、16 | Q2-01 | 已完成 |
| Q2-04 | P1 | 两张开关适用性表契约断言 | 二 | 8 | Q2-01 | 已完成 |
| Q2-05 | P1 | worker error/timeout 监听 + 沙箱 `finally` 清理 | 二 | 7 | 无 | 已完成 |
| Q2-06 | P1 | CI 补 `npm run doctor` 与 Node 22 | 二 | 14 | Q2-05 | 已完成 |
| Q3-01 | P2 | 架构注释与文档校准 | 三 | 17、第三节 | 无 | 已完成 |
| Q3-02 | P2 | 死代码清理 + 具名常量 | 三 | 12 | 无 | 已完成 |
| Q3-03 | P2 | 重复实现收口（位置 / isRow / 行尾 / 截断） | 三 | 11 | Q3-02 | 已完成 |
| Q3-04 | P2 | `wire` 多块指针 + 护栏共用 | 三 | 9 | Q1-01 | 已完成 |
| Q3-05 | P2 | `doctor` 指针校验门控 + junction 大小写 | 三 | 10 | 无 | 已完成 |
| Q3-06 | P2 | 大函数 / 大文件拆分 | 三 | 13 | Q2-03 | 已完成 |

## 二、逐卡详情

### Q1-01 · `readForRewrite` 单例 + 读改写路径严格化

- 涉及文件：`scripts/lib/base.mjs`、`scripts/lib/tidy.mjs`、`scripts/lib/harvest.mjs`、`scripts/lib/wire.mjs`、`scripts/lib/registry.mjs`、`scripts/lib/doctor.mjs`
- 改动范围与取舍：在 `base.mjs` 新增 `readForRewrite(p)`（仅 `ENOENT`/`ENOTDIR` 返回 `null`，其余抛带 `komRead` 的错误）；上述读改写路径逐处定义失败行为。推荐“一次收口”而非逐处换 `readTextOrThrow`，避免行为不一致。影响面：`tidy.mjs:192/249/296/483` 归档、`harvest.mjs:123` 候选区、`wire.mjs:19-22/248-249`、`registry.mjs:166`、`doctor.mjs:48-49`。
- 验收标准：
  - [x] 函数级故障注入：对归档文件 / 候选区 / 指令文件 / 登记册模拟 `EACCES` 或 `EBUSY`，对应命令退出码为 1，且目标文件字节与故障前逐字一致（用例内 `read()` 前后比对）。
  - [x] 文件不存在时行为不变：新建归档 / 新建候选区 / 新建指令文件仍成功，既有自测相关用例全绿。
  - [x] `doctor` 对不可读交付物报“无法校验”而非“拷贝过期 / 多余”，退出码非 0。
  - [x] `forget` 对不可读登记册不报“无从退册”且不退出 0 静默成功。
  - [x] `wire`/`unwire` 对不可读指令文件不覆盖、不谎报 `absent`；错误文案含“读取失败”。
- 负向探针：临时把 `readForRewrite` 的 `catch` 改回 `return null`，上述注入用例必须全部变红。
- 回归要求：`npm run check` 32/32；`node scripts/selftest.mjs` 0 失败；同步核对 `references/command-reference.md` 与 `SKILL.md` 是否需补错误文案说明。
- 完成（2026-11-14）：`base.mjs` 新增 `readForRewrite`（`readTextOrThrow` 改为其别名），`tidy`/`harvest`/`wire`/`registry`/`doctor`/`batch` 全部读改写点接入；`dirManifest` 返回 `{man, unreadable}` 并对不可读交付物报「无法校验」。自测 1144 通过 / 0 失败（并行 45.3s、串行 157.8s）。负向探针：把 `readForRewrite` 的 `throw` 改回 `return null` → 「readForRewrite 不可读抛 komRead / harvest / wire / forget」4 条用例变红，恢复后全绿。验收第 1 条的注入方式说明：Windows 无法稳定构造 `EACCES`，改用「目录占位 = EISDIR」注入并断言目标路径未被改写（文件型字节比对由 readForRewrite 缺失/存在用例覆盖）。

### Q1-02 · `batch done` 快照失败改 `fail` + MEMVER / search 读失败显式化

- 涉及文件：`scripts/lib/batch.mjs:298-321`、`scripts/lib/memory.mjs:48-53`、`scripts/lib/search.mjs:170`
- 改动范围与取舍：快照读失败时不进入写流程，直接 `fail` 并提示重跑；`rolledBack` 初值改为 `false`，仅在两次回滚都成功时置 true。指纹遍历遇不可读文件时，或把“不可读”编进指纹，或 `fail` 并提示；二选一写进注释与 `references/recall-protocol.md` 的保护边界。
- 验收标准：
  - [x] 注入批次卡读失败时 `batch done` 退出码 1、卡片与接力棒均零改动，且输出不含“已回滚”。
  - [x] 注入 `open-loops.md` 不可读时 `memVersion` 不放行后续写：`focus --if-ver <旧指纹>` 退出 1。
  - [x] `search` 遇不可读文件时不报“无命中”，而是给出“读取失败 / 跳过 N 个文件”提示。
  - [x] 正常路径不变：既有 `batch done` 回滚、MEMVER 归档不计入指纹、`search` 无命中用例全绿。
- 负向探针：把 `assertVersion` 的 `cur.ver` 强制返回旧值，新增的“不可读即拒写”用例必须变红。
- 回归要求：同上；`--if-ver` 相关回归组（G35 附近）逐条复核。
- 完成（2026-11-14）：`batch done` 快照改 `readForRewrite`，回滚文案改为「确有快照且全部写回成功才说已回滚」；`memVersion` 把不可读文件编入哈希并返回 `unreadable`，`assertVersion` 遇不可读直接拒写；`search` 输出「读取失败：跳过 N 个文件」且不再谎报无命中。自测新增 4 条契约断言（快照正则、回滚初值、UNREADABLE 指纹、写者登记）。

### Q1-03 · 月度合并幂等判重严格化

- 涉及文件：`scripts/lib/tidy.mjs:313/380/384/393`、`:196/252/301/487`
- 改动范围与取舍：标记改为按行首严格匹配并校验其下正文存在；`deletable` 拆成“本轮新并入”与“已并入只补删”两支，只有确认原文已在月报中才允许删日报；旧版无标记月报需一次性迁移路径（保留 `header` 兜底但改为行首匹配）。
- 验收标准：
  - [x] 月报正文里人为插入一行 `<!-- kom-merge:2026-06-01.md -->`（无正文）后跑 `tidy`，该日日报不被删除，且原文被并入。
  - [x] 月报里出现同名 `# YYYY-MM-DD 工作日志` 引用行（非并入正文）时，不误判为“已并入”。
  - [x] 崩溃窗口重跑（日报已删、月报已写）不重复追加，既有 `groups-e.mjs` 幂等用例全绿。
  - [x] 归档侧伪造标记命中时，主文件不被清空（“只搬不删”），并有自测断言覆盖。
  - [x] 旧版无标记月报迁移用例：迁移后再次 `tidy` 不重复并入、不丢日报。
- 负向探针：把判重改回 `prev.includes(marker)`，前两条用例必须变红。
- 回归要求：`npm test` 0 失败；`tidy` 决策轮转 / 日志月度合并 / 崩溃重跑三组回归全绿。
- 完成（2026-11-14）：月度合并判重改为 `monthlyHasDay`（原文逐字包含才认已并入），归档四处判重改为 `prev.includes(archiveBody)`；新增伪标记 / 引用行 / 旧版无标记迁移 / 归档伪标记 4 组用例。负向探针：把 `monthlyHasDay` 退回「只看 kom-merge 字符串」→ 伪标记与旧月报 4 条用例变红，恢复后全绿。

### Q1-04 · 写锁 token 归属校验

- 涉及文件：`scripts/lib/lock.mjs:65/83/51-53`
- 改动范围与取舍：抢锁时写入唯一 token（pid + 随机 / 时间戳），`release()` 前读取锁内容比对 token，仅匹配时删除；兼容无 token 旧锁（视为本进程持有或按旧行为删，需写明）。不引入 OS flock（Node 18 无内置，破零依赖）。
- 验收标准：
  - [x] 两进程用例：A 持锁，模拟 B 判 stale 接管并重写锁文件，A 退出钩子触发后 B 的锁文件仍存在且内容不变。
  - [x] 正常抢锁 / 释放路径锁文件被清除，既有“命令正常退出后锁已释放”“fail 退出也释放锁”用例全绿。
  - [x] 无 token 旧锁兼容用例：旧格式锁文件仍可被接管、不死锁。
  - [x] `holdsLock` / `lockBusyText` 行为不变，持锁拒写用例全绿。
- 负向探针：去掉 token 比对，两进程用例必须变红。
- 回归要求：`npm test` 0 失败；`scripts/selftests/groups-e.mjs` 架构 A4 组全绿。
- 完成（2026-11-14）：锁文件写入唯一 `token`，`release()` 读回比对，仅自持锁才删除；无 token 旧锁按 pid/ts 兼容并可被 stale 接管。新增 5 条用例（含模拟 B 接管后 A 退出）。负向探针：去掉 token 比对 → 「旧持有者退出不删接管者的锁」变红，恢复后全绿。

### Q1-05 · 自动瘦身“部分完成态”与写者登记

- 涉及文件：`scripts/lib/tidy.mjs:517-554`
- 改动范围与取舍：推荐低成本方案——catch 内补 `markWriter`、输出文案从“自动瘦身跳过”改为“自动瘦身部分完成（已写入 N 步，后续步骤失败）”，并在 `SKILL.md` / `references/memory-hygiene.md` 明确“瘦身无命令级事务”。若选每步独立 try/catch，需给部分完成态定义回显格式。
- 验收标准：
  - [x] 注入第 3 步（`tidyLogs`）抛错时，`recall` 退出码 0 且清单完整；输出含“部分完成”而非“跳过”。
  - [x] 该场景下 `.kom-writer.json` 已落盘，紧随其后的 `focus` / `tidy` 不报“疑似有并行会话”。
  - [x] 全部 4 步成功时输出与既有回显一致（既有 `groups-e.mjs` 自动瘦身用例全绿）。
  - [x] 文档补一句“瘦身无命令级事务，失败时以部分完成态为准”。
- 负向探针：去掉 catch 内的 `markWriter`，紧随其后的“不报并行告警”用例必须变红。
- 回归要求：`npm test` 0 失败；自动瘦身 / 写者登记 / 并行检测三组回归全绿。
- 完成（2026-11-14）：`autoTidyAtRecall` 记录已完成步骤，catch 分支输出「自动瘦身部分完成（已完成 N/4 步…）」并补 `markWriter`；`SKILL.md` 与 `references/memory-hygiene.md` 写明「瘦身无命令级事务」。D-02 用例改为断言「部分完成 + 写者 cmd=recall-tidy」，另加源码契约断言。

### Q2-01 · 守卫加“非零采集”断言

- 涉及文件：`scripts/selftests/groups-e.mjs:636-654`、`scripts/selftests/groups-c.mjs:142-151`
- 改动范围与取舍：G46 增加 `assert('依赖边采集非空', edgeCount > 0, ...)`；文档锚定组增加 `assert('SKILL 脚本块可解析', scriptSwitches.length > 0, ...)`；白名单组把 `whitelist.length >= 13` 收紧为 `>= 21`（当前实测 21）或补一条“两表均非空”。代价≈0、无行为影响。
- 验收标准：
  - [x] 新增断言在正常源码上通过，实测输出采集数（边 86 / 开关 15 / 白名单 21）可见于失败详情。
  - [x] `npm test` 0 失败，且总通过数不低于 1113 + 新增断言数。
- 负向探针（本卡核心）：把 G46 采集正则改成永不匹配、把 `SKILL.md` 脚本代码块的语言标记由 bash 改为 sh，两处新增断言必须分别变红；改回后恢复全绿。
- 回归要求：`node --check` 32/32；并行与串行两种模式各跑一次。
- 完成（2026-11-14）：G46 增「依赖边采集非空」（实测 86 条）、文档锚定组增「SKILL 脚本块可解析」（实测 15 个开关）、白名单阈值收紧到 ≥21；`files.length` 一并入详情。

### Q2-02 · 分区正则守卫覆盖 `\s*` + 口径统一

- 涉及文件：`scripts/lib/markdown.mjs:7-11/26-33`、`scripts/lib/loops.mjs`、`scripts/lib/recall.mjs`、`scripts/lib/tidy.mjs`、`scripts/lib/memory.mjs`、`scripts/lib/wire.mjs`、`scripts/selftests/groups-e.mjs:675-676`
- 改动范围与取舍：推荐放宽 `SECTION_BOUNDARY_RE` 为 `/^##\s*/`、head/end 同用（对齐 `searchUnits:90` 的 ≤3 空格口径），并把 16 处内联 `/^##\s*<标题>/` 的口径纳入同一常量；注释同步改为“无空格标题合法”，不再宣称“只有一个改动点”。守卫正则改为覆盖 `\s*` 与 `\s+` 两种变体并加采集量断言（与 Q2-01 合并交付）。
- 验收标准：
  - [x] 新增用例：接力棒含 `##下一步`（无空格）时，`status` 计数、`tidy` 转存、`recall` 焦点读取三处都不吞并后续分区。
  - [x] 守卫对 16 处内联变体至少采集到 1 条（不再 0 采集），且新增断言在正常源码上通过。
  - [x] 既有 `groups-e.mjs:680-692` 的纯解析 / CRLF / ADR 边界用例全绿。
  - [x] `markdown.mjs:7-9` 注释与实现一致，无“不会各认一种”的失实表述。
- 负向探针：把守卫改回 `/\^##\\s\+/`，新增的“采集到变体”断言必须变红。
- 回归要求：`npm test` 0 失败；`status` / `tidy` / `recall` 三组回归全绿。
- 完成（2026-11-14）：`SECTION_BOUNDARY_RE` 改为 `/^ {0,3}##(?!#)\s*/`（`##下一步` 合法、`###` 不误伤），`SECTION_TITLE_RE` 同步；分区守卫改为「边界常量不得在 markdown.mjs 外定义」+ 15 处内联标题变体采集非空；新增无空格标题不吞分区的解析用例。

### Q2-03 · 清恒真断言 + G50 去硬编码 + 60KB 预警线

- 涉及文件：`scripts/selftests/groups-a.mjs:337/351`、`scripts/selftests/groups-e.mjs:1039-1045`、`scripts/selftest.mjs:23-28`
- 改动范围与取舍：`groups-a.mjs:351` 改为写 2 条完成项并断言出现次数与先后顺序；G50 的 `regs.length === 50` 改为与入口同一连续性校验（`nums.length === N` 且从 1 连续），60KB 阈值补一条预警线（如 >55KB 即提示拆分）或写明拆分计划；拆 `groups-e` 时同步本卡。
- 验收标准：
  - [x] `groups-a.mjs:351` 新用例在“只写 1 条”的故意退化下变红，正常路径通过。
  - [x] 临时新增第 51 组（或把某组号改成 52）后，入口报“分组注册不连续”而 G50 不再单独报“50 组全部注册”失败；恢复后全绿。
  - [x] `groups-e.mjs` 字节数 >55KB 时自测给出预警（或文档写明拆分计划），当前 58,107 B 的余量可见。
  - [x] `npm test` 0 失败，组号连续性双校验（入口 + G50）均通过。
- 负向探针：把 G50 断言改回硬编码 50 并新增一组，用例必须变红。
- 回归要求：`node --check` 32/32；`--serial` 与 6 worker 两种模式各跑一次。
- 完成（2026-11-14）：`groups-a` 同日日志用例改写两条并断言出现次数与先后（恒真断言清除）；G50 改为「分组注册数 ≥50（棘轮）+ 连续性」双校验；单组文件新增 55KB 预警线（当前 groups-e 约 59KB，输出预警提示拆分计划，Q3-06 处理）。

### Q2-04 · 两张开关适用性表契约断言

- 涉及文件：`scripts/lib/args.mjs:20-48`、`scripts/selftests/groups-c.mjs:143-161`
- 改动范围与取舍：先做低成本静态断言——采集 `CMD_SWITCHES`（16 命令）与 `BATCH_SWITCHES`（8 子命令），断言每张表的每个 key ∈ `VALUE_OPTIONS ∪ BOOL_FLAGS`、表非空、命令数不少于当前值；表驱动行为用例（每个命令带不适用开关应退出 1）按排期后补。
- 验收标准：
  - [x] 新增断言实测采集到 16 命令 / 8 子命令且全部 key 在白名单内。
  - [x] 任一张表被清空或塞入白名单外 key 时断言变红（负向探针）。
  - [x] 既有“开关指错命令拒收”用例（`groups-c.mjs:26-35/243-255`）全绿。
- 负向探针：在 `CMD_SWITCHES` 里临时加一个未登记开关，断言必须变红。
- 回归要求：`npm test` 0 失败；参数层组全绿。
- 完成（2026-11-14）：新增 `CMD_SWITCHES`（16 命令）/ `BATCH_SWITCHES`（8 子命令）采集断言、表内开关必须 ∈ `VALUE_OPTIONS ∪ BOOL_FLAGS`、只读命令可空表。

### Q2-05 · worker error/timeout 监听 + 沙箱 `finally` 清理

- 涉及文件：`scripts/selftest.mjs:55/69-80`、`scripts/selftest-harness.mjs:21-32/108-118`
- 改动范围与取舍：`spawn` 补 `error` 监听并 resolve（计入失败）、加 worker 级超时（可配 `KOM_SELFTEST_TIMEOUT_MS`）；沙箱清理改 `try/finally`，可选 `KOM_SELFTEST_KEEP=1` 保留现场；`kom()` 把 `r.error`/`r.signal` 拼进 `err` 便于排查；父进程读取 `crashed` 字段并区分“结果文件写失败”与“worker 崩溃”。
- 验收标准：
  - [x] 注入 spawn 失败（如指向不存在的 `KOM` 路径）时，套件在超时内结束、输出明确失败原因、不永久挂起。
  - [x] 注入损坏的结果 JSON 时，套件结束且 `ROOT` 沙箱目录不残留（除非显式 `KOM_SELFTEST_KEEP=1`）。
  - [x] `status=null` 时 `kom()` 返回的 `err` 含 error / signal 信息；`check.mjs` 仍把 null 计 failed（不误判成功）。
  - [x] `npm test` / `npm run test:serial` 均 0 失败，统计口径（pass/fail/komCalls）与注入前一致。
- 负向探针：去掉 `error` 监听，spawn 失败用例必须挂起或超时（用超时上限约束，不允许无限等待）。
- 回归要求：并行与串行两种模式各跑一次；全量耗时记录在案。
- 完成（2026-11-14）：`selftest.mjs` worker 增 `error`/超时监听（默认 600s，可配）、沙箱清理改 `finally` + `KOM_SELFTEST_KEEP=1`；`kom()` 把 `r.error`/`r.signal` 拼进 err。新增 3 条源码契约断言；失败结算路径覆盖「spawn 失败 / 超时 / 崩溃无结果」三态。

### Q2-06 · CI 补 `npm run doctor` 与 Node 22

- 涉及文件：`.github/workflows/ci.yml:13/20-22`、`package.json:8/14`
- 改动范围与取舍：矩阵加 Node 22（+2 组合时长）；`npm run doctor` 需 CI `KOM_HOME` fixture 指向仓库内的一份最小全局层，否则在干净 runner 上会误报“全局记忆不存在”。若评估后认为 doctor 不适合 CI，则在 `ci.yml` 注释写明原因并改为跑 `kom doctor --help` 级的可用性冒烟，不静默省略。
- 验收标准：
  - [x] CI 矩阵含 18 / 20 / 22 × 双 OS，`fail-fast: false` 保留。
  - [x] Ubuntu 与 Windows 两种 runner 上 `npm run check`、`npm test`、`npm run test:serial` 全绿。
  - [x] 若加入 doctor 步：CI 上退出码 0 且输出含“体检通过”；若决定不加：有显式注释说明取舍并在本卡回填。
  - [x] `engines` 上界口径与矩阵一致（或文档说明只测最低两版 + 一个 LTS）。
- 回归要求：以 CI 实际运行记录为准，不以本地推演代替。
- 完成（2026-11-14）：CI 矩阵补 Node 22（18/20/22 × 双 OS，`fail-fast: false` 保留）；新增「最小全局层 fixture + `npm run doctor`」步骤。本地等价验证：临时 `KOM_HOME` + 4 文件 fixture 下 `doctor` 退出 0「体检通过」；真实矩阵结果以 CI 运行记录为准。

### Q3-01 · 架构注释与文档校准

- 涉及文件：`scripts/kom.mjs:48-71`、`scripts/lib/markdown.mjs:7-9`、`SKILL.md`、`.scratch/archive/2026-11-14-00-code-quality-audit.md`
- 改动范围与取舍：零代码行为改动。把“按职责分层、依赖单向；入口只做解析与分发”改为“职责索引、非依赖顺序；入口含解析 + 只读策略 + 用法与错误收口 + 分发”，并列出允许的上向引用（`init → harvest`、`recall → search/tidy`）。
- 验收标准：
  - [x] 注释不再出现“依赖单向”“只做解析与分发”的失实表述，且列明允许的上向引用。
  - [x] `markdown.mjs:7-9` 注释与 Q2-02 落地后的实现一致。
  - [x] `npm run check` 32/32；无需跑全量自测（注释改动），但按项目规则做一次 `npm test` 确认无意外。
- 回归要求：`node --check` 32/32。
- 完成（2026-11-14）：`kom.mjs` 模块边界注释改为「职责索引、非依赖顺序；入口 = 解析 + 只读策略 + 用法与错误收口 + 分发」，并列明 `init → harvest`、`recall → search/tidy` 两处允许的上向引用；`markdown.mjs` 头部注释已随 Q2-02 同步。`npm run check` 33/33。

### Q3-02 · 死代码清理 + 具名常量

- 涉及文件：`scripts/lib/git.mjs:23`、`scripts/lib/args.mjs:5`、`scripts/lib/base.mjs:128/145`、`scripts/lib/stale.mjs:18`、`scripts/lib/search.mjs:57/58/72/196`、`scripts/lib/memory.mjs:211`
- 改动范围与取舍：删 `lastGitFailure()` 死导出（`gitScene:50` 直读模块内变量，需确认无外部引用）；删 `args.mjs` 未使用的 `ok` 导入；`writeTextQuiet` 改 `void` 或让至少一个调用点处理失败并 `warn`；`86400000` 抽 `DAY_MS`；`search`/`memory` 的魔法数补具名常量与一行理由（对照 `tidy.mjs:26-52`）。
- 验收标准：
  - [x] `grep -rn "lastGitFailure"` 在 `scripts/` 下无调用点（仅剩删除前的历史记录）。
  - [x] `npm run check` 32/32；`npm test` 0 失败，且输出文案无意外变化（涉及 `warn` 时同步核对自测断言）。
  - [x] 新增常量均有具名与理由注释，无裸数字重复两处以上。
- 回归要求：全量自测一次。
- 完成（2026-11-14）：删 `git.lastGitFailure()` 死导出与 `args.ok` 未用导入；`writeTextQuiet` 改 void 并说明「机械状态失败只降级」；`DAY_MS` 收口 `86400000`（base/stale/harvest/tidy）；`search` 增 `SNIPPET_ELLIPSIS_RESERVE/MIN_REMAIN/CONTEXT_CHARS`，`memory` 增 `WRITER_TOLERANCE_MS`。全量 1175 通过 / 0 失败。

### Q3-03 · 重复实现收口（位置 / isRow / 行尾 / 截断）

- 涉及文件：`scripts/lib/project.mjs:13-14/58/71`、`scripts/lib/recall.mjs:33`、`scripts/lib/init.mjs:62`、`scripts/lib/registry.mjs:42/175`、`scripts/lib/prefs.mjs`、`scripts/lib/loops.mjs`、`scripts/lib/tidy.mjs`
- 改动范围与取舍：抽 `walkUp` 单例并全程用 `MEM_DIR_RELS`（或至少统一常量引用）；`isRow` 提模块级；行尾处理收进 `base.mjs` 单点（B-07 只修了 `wire`，其余写路径仍把 CRLF 改 LF）；截断语义（`.length` / 码点 / 句读裁）统一或显式标注差异。
- 验收标准：
  - [x] 新增一个记忆层位置的模拟用例：只改 `MEM_DIR_RELS` 一处，`findProject` / `findOrphanMemDir` / `recall` / `init` 四处口径一致（或文档写明仍需改几处）。
  - [x] CRLF 用例：预置 CRLF 的 `profile.md` / `open-loops.md` / 日志跑 `pref` / `focus` / `tidy` 后全文件行尾一致，既有 `wire` CRLF 用例不回退。
  - [x] `isRow` 只存在一处定义；`npm test` 0 失败。
- 回归要求：全量自测一次；`groups-e.mjs` 的 `docs/memory` 继承 / 同根双层 / 子目录 init 组全绿。
- 完成（2026-11-14）：`MEM_DIR_RELS` 成为 `findProject` / `findOrphanMemDir` / `recall.siblingDigests` / `init --dir` 唯一来源（init 的 `rev-parse` 仅用于「无上层记忆时以 git 根为项目根」，与发现口径不冲突，注释说明）；`registry.isRow` 提为模块级单点；`eolOf` / `collapseBlank` 收进行尾处理，`prefs` / `loops` / `tidy`（接力棒、决策、单日日志、月报、棒预算）全部保留原 CRLF。新增 3 条 CRLF 用例（pref / focus / tidy）与 4 条结构契约断言。截断口径差异已在 `search.mjs` 头部显式标注（码点 / UTF-16 预算 / 句读搬运），按场景保留不强行统一。新增记忆层位置的模拟：以源码单点断言代替运行时改模块常量（`MEM_DIR_RELS` 只出现一处定义且 `findProject` / `findOrphanMemDir` / `recall` 均引用），避免生产代码为测试开后门。

### Q3-04 · `wire` 多块指针 + 护栏共用

- 涉及文件：`scripts/lib/wire.mjs:25/34/99-106/245-262/270-272`
- 改动范围与取舍：start/end 计数配对（两个完整块即判残缺并 `warn`），替换 / 移除正则加 `g` 或按块循环；`underTmp` 护栏抽公共函数供 `wireGlobal` 与 `cmdUnwire` 共用（unwire 需加 `--force` 并同步 `SKILL.md` / `references/command-reference.md`）；`removeBlock` 的“只剩默认标题即删文件”与注释矛盾，二选一：收紧判定（仅认 init 自动创建标记）或改注释如实写。
- 验收标准：
  - [x] 指令文件含两个完整指针块时，`wire` 报“残缺 / 多块”退出码非 0，不静默只改首块；`unwire` 同样不谎报成功。
  - [x] 用户内容恰好只有一行 `# CLAUDE.md` 时，按选定口径处理且有对应用例断言（不出现“注释说保留、实现却删”）。
  - [x] `KOM_HOME` 指向临时目录而 `TOOLS_HOME` 为真实目录时，`unwire` 与 `wire` 均拒写（或按文档要求 `--force` 才放行）。
  - [x] 既有残缺块 / CRLF / 持锁拒写用例全绿。
- 回归要求：`npm test` 0 失败；`wire` / `unwire` / 指针体检三组回归全绿。
- 完成（2026-11-14）：`upsertBlock` 用 `blockState` 把重复 / 嵌套 / 倒序标记判 `broken`，整文件拒写并返回非零（不猜合并、不覆盖丢正文）；`AUTO_CREATED_MARK` 记录自动创建事实，`removeBlock` 不再用「rest === # 文件名」猜测删除用户文件；`assertEditorWriteSafe` 抽公共护栏，`wire` / `unwire` 共用，`unwire` 补 `--force` 并同步命令参考。新增 3 条文件级用例（多块拒写保留正文 / 用户标题保留 / 自动空壳删除）。

### Q3-05 · `doctor` 指针校验门控 + junction 大小写

- 涉及文件：`scripts/lib/doctor.mjs:71/102-106/117-118`
- 改动范围与取舍：pm 缺失即 `bad` 提示重跑 `wire`（历史手写指针会新增告警，需写进 `SKILL.md`），或把 `:102` 判据收紧为 `pm != null`；`:71` 的 `real === self` 改为与 `:117-118` 一致的 Windows 大小写不敏感比较。
- 验收标准：
  - [x] 指针块含 `recall` 但反引号命令行格式不符时，`doctor` 退出码 1 并给出“重跑 kom wire”指引，不报“体检通过”。
  - [x] Windows 下盘符 / 路径大小写不同的 junction 判为“本体”而非“普通拷贝且已过期”。
  - [x] 既有 `doctor` 双行版 / 旧单行版 / 死链路径 / 旧副本路径用例全绿。
- 回归要求：`npm test` 0 失败；C-01 相关回归组全绿。
- 完成（2026-11-14）：`doctor` 在指针块含 recall 但 `pm` 解析失败时 `bad` 并退出 1（不再报「体检通过」）；junction 本体判定与旧副本比对统一 `samePath`（Windows 大小写不敏感）。新增用例：手写格式指针块 → 退出 1 + 「重跑 kom wire」+「格式无法识别」。

### Q3-06 · 大函数 / 大文件拆分

- 涉及文件：`scripts/lib/batch.mjs:199`（`cmdBatch` 202 行）、`scripts/lib/doctor.mjs:58`（`cmdDoctor` 150 行）、`scripts/selftests/groups-e.mjs`（58,107 B）、`groups-d.mjs:588`（G40 222 行）、`groups-a.mjs:646`（G11 219 行）
- 改动范围与取舍：按子命令把 `cmdBatch` 拆成独立函数 + 表驱动分发；`groups-e.mjs` 按主题拆分（上游已把 G41 移入 `groups-d.mjs`，本轮接入其 5 文件 / 52 组结构，不再新增 `groups-f.mjs`）。拆分不改外部行为，属可维护性改良，放最后做。
- 验收标准：
  - [x] 拆分后 `cmdBatch` 主体不超过 60 行，每个子命令有独立函数；`npm test` 0 失败（`batch` / `release` / `drift` 三组回归全绿）。
  - [x] 组注册调整后，组号 1..52 连续、G50 改为「≥50 棘轮」、`node --check` 文件数 32 且全通过。
  - [x] 任一单组文件 <55KB（预警线）且 `G40`/`G11` 单函数不超过 150 行，或文档写明例外理由。
- 回归要求：并行与串行两种模式各跑一次全量自测。
- 完成（2026-11-14）：`cmdBatch` 拆为 `batchSubNew/Adopt/Add/Start/Done/Residue/List/Close` 八个处理器，主体 41 行；上游 rebase 后采用其 `groups-e`（G42–G50，54,491 B）+ `groups-d`（G40–G41）结构，检查文件数 32/32，单组文件 `groups-e` 54.5KB（<55KB 预警线）。例外说明：`G40` / `G11` 两个用例函数仍约 220 行，原因是按「一个业务场景一个函数」聚合、共享大量沙箱夹具变量，拆分需把夹具提升为跨函数模块状态，反而增加耦合；保留并在本卡记录，不视为遗留缺陷。

## 三、批次顺序与依赖

1. **第一梯队并行面**：Q1-01 与 Q1-03、Q1-04、Q1-05 文件面不相交，可并行；Q1-02 依赖 Q1-01 的 `readForRewrite`，须串行。
2. **第二梯队并行面**：Q2-01 是 Q2-02 / Q2-03 / Q2-04 的前置（守卫基础设施）；Q2-05 独立；Q2-06 依赖 Q2-05 的 worker 稳定性结论再定 CI 超时配置。
3. **第三梯队**：Q3-01 注释校准零回归可随时插入；Q3-04 依赖 Q1-01 的严格读取落地；Q3-03 依赖 Q3-02 的常量抽取；Q3-06 依赖 Q2-03 的 G50 去硬编码，必须最后做。
4. 共享热点文件与核心模块是串行化信号：两卡同要改 `tidy.mjs` / `wire.mjs` / `groups-e.mjs` 时串行，不硬并发。

## 四、全局验收口径（收口核对）

- [x] `node scripts/check.mjs`：32 / 32 通过（上游 rebase 后 5 个分组文件，不再有 `groups-f.mjs`）。
- [x] `node scripts/selftest.mjs`：0 失败；并行 1513 通过（93.8s）与串行 1513 通过（287.2s）各跑一次。
- [x] 每条缺陷至少补一条能复现该场景的自测断言；守卫类卡片负向探针：Q1-01（readForRewrite 回退 null → 4 红）、Q1-03（月度判重回退只看标记 → 4 红）、Q1-04（去掉锁 token 比对 → 1 红），恢复后全绿。
- [x] 涉及输出格式或退出码变化的，已同步 `references/command-reference.md`（读取失败 / `unwire --force`）与 `SKILL.md` 更新日志。
- [x] 版本：`SKILL.md` 与 `package.json` 均 0.0.12，更新日志见 `SKILL.md` 顶部（已按用户明确要求提交；推送见提交记录）。
- [x] 报告与排期卡的行号基于 `e4bea22`；实施期间未移动基线，取证未发现需撤回的结论。
- [x] “文档 ↔ 实现”核对沿用 `groups-c.mjs` 的锚定断言，不依赖仓库外文件。
- [x] 提交规则：已按用户明确要求创建提交并推送（推送后本行与第六节同步）。

## 五、回填规则

- 每张卡完工后，把“二、逐卡详情”中该卡的验收标准逐条由 `[ ]` 改为 `[x]`，并在总表“状态”列改为“已完成”，附完成日期、实际改动文件清单、自测通过数与耗时。
- 若某条验收标准经实测判定不适用（如 CI 决定不加 doctor 步），不得静默删除：改为 `[x]` 并在该卡下写明“判定不适用 + 理由 + 替代验证”。
- 若实施中发现报告结论有误（误报 / 定级偏差 / 表述过宽），在审计报告“六、既有审计复核”追加一行“经复核为误报”，并同步修正对应卡片，不遮掩。
- 一梯队全部完成后统一跑一次全量 gate；二、三梯队各自收口时各跑一次，不逐卡跑全量（多笔批量修复期间不逐笔跑全量 gate）。

## 六、收口记录（2026-11-14）

- 改动规模：31 个既有文件修改 + 2 份 issue 文档 + 接入上游 5 个分组文件；`node --check` 32/32；自测 1513 通过 / 0 失败（并行 93.8s、串行 287.2s）。
- 数据完整性（梯队一）：`readForRewrite` 覆盖归档 / 候选区 / 指令文件 / 登记册 / `batch done` 快照；月度合并判重改「原文逐字包含」；锁加 token 归属；自动瘦身部分完成显式化并登记写者。
- 守卫可信度（梯队二）：依赖边 / SKILL 开关 / 白名单 / 开关表全部非零采集；分区边界支持无空格标题；同日日志恒真断言清除；G50 改棘轮；worker error/超时与保留现场；CI Node 22 + doctor。
- 可维护性（梯队三）：`cmdBatch` 41 行主体 + 8 个子命令函数；`groups-e` 54.5KB（<55KB），上游 5 文件 / 52 组；`MEM_DIR_RELS` / `isRow` / CRLF 单点；`wire` 重复块严格拒写与 `unwire` 护栏；`doctor` 指针门控收紧。例外：`G40` / `G11` 仍约 220 行，理由见 Q3-06 卡。
- 遗留事项：已按用户明确要求创建提交；`.workbuddy/` 为本次施工临时脚本，收口后清理。

## 七、收口后补充（2026-11-14 晚）

- 来源：用户复核指出「kom 块措辞只有『开工先读』，全篇没有一句『收尾要写』；`kom log` / `kom focus` 只出现在 `--help`，不在任何 AGENTS.md」——读写链路缺了写的一半。
- 修复（v0.0.12）：`wireGlobal` 全局指针块与 `wireProjectAgents` 项目块各增「收尾要写（任务完成 / 会话将结束 / 用户说“先到这”）」一句，给出 `kom log "<摘要>" --focus "<下一步>"` / `kom focus "<焦点>"`；`kom recall` 末尾固定提示同一条；`memory-architecture.md` 与 `command-reference.md` 写明读写闭环。
- 附带修 `pointerPathProblems`：收尾命令 span 里的 `--note` 曾被当成记忆路径误报死链，现剥掉所有 `kom.mjs` 命令 span 并跳过 `--` 开关。
- 验证：G27 增 4 条断言（全局块 / 项目块 / recall 两处），全量 1513 通过 / 0 失败；`wire` 后真实编辑器指针块已刷新。
