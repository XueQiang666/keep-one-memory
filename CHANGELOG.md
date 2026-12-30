# 更新日志

技能版本以 `SKILL.md` frontmatter 的 `metadata.version` 为唯一来源；本文件按版本倒序记录实际变更（最新在上）。
日常改动不升版本，同批写进 `## [未发布]`；归类固定 Keep a Changelog 三类，顺序 新增 → 变更 → 修复；发版时才并入版本段，已发布版本只读。
`SKILL.md` 只留版本规则与指向本文件的指针——它每次加载都进模型上下文，不承载历史。

## [未发布]

（暂无）

## 0.1.15 — 2026-12-30

### 新增

- DSH 原生 cordis 插件钩子（不再依赖 `@deepseek-ai/dsh-hooks-claude-code`）：新增 `templates/dsh-plugin/keep-one-memory.mjs` 与 `scripts/lib/hooks-dsh.mjs`；`kom hook install --target=dsh` 写 `~/.dsh/profiles/<profile>/plugins/keep-one-memory/index.mjs`（零宿主包 import，带 `kom-hook:dsh` 标记，嵌入安装时 `process.execPath` 与 `scripts/kom.mjs` 绝对路径）并在该 profile 的 `cordis.patch.yml` 里 `- insert:` 相对 specifier 挂载 `./plugins/keep-one-memory/index.mjs`（cordis-plugin-loader 按配置 URL 解析，不进 node_modules / 不改 package.json / 不跑 pnpm）；事件映射：`agent/created` → `kom boot --entry=dsh --format=plain`（stdin `{cwd, session_id}`，用 `ctx.get('workingDirectory').ensure` 取权威 cwd、`agent.session.header.id` 取 session_id，`agent.inject` 注入冻结 UserMessage），`agent/disposed` → `kom capture --entry=dsh --hook`（detached + unref 不阻塞 dispose）；不再用 `KOM_READ_ONLY=1`——boot 写 lastver/boots 按场配对、capture 落 pending 散场证据（DSH 由此有了 SessionEnd 等价点）。旧桥接（`@deepseek-ai/dsh-hooks-claude-code` 挂载的 hooks.json）里的 kom 条目在安装/卸载时只清 kom 条目、保留用户其他 hooks 与桥接挂载（避免双注入）；`HOOK_TARGETS` dsh 改 `format: 'extension'`（去掉 readOnly / sessionEnd:false），install/status/uninstall/inspect 接入 `hooks-dsh.mjs`。自测组 289（`scripts/selftests/groups-cw.mjs`）覆盖安装 / 挂载 / 旧桥接清理 / 幂等 / 无标记拒绝覆盖 / 路径失效 / 内容过期 / 挂载禁用 / 无 profile blocked / 端到端 `agent/created` 注入与 `agent/disposed` 落证据 / `doctor --hooks`；组 136 探针与组 171 / 141 / 110 / 202 同步改为插件形态

### 变更

- `scripts/lib/hooks.mjs` 去掉旧 DSH 桥接前置检查（`@deepseek-ai/dsh-hooks-claude-code` 已装/挂载门禁）与 DSH 平铺 hooks 兼容分支（dsh 不再写 `kom-hooks.json` / 不再只读）；`scripts/lib/editors.mjs` DSH 注释更新；`references/host-support.md` DSH 段重写（原生插件形态、事件映射、旧桥接迁移）；`README.md` / `README.en.md` 的 DSH 行与 hook 命令说明更新（DSH 不再是无 SessionEnd / 只读宿主）

## 0.1.14 — 2026-12-30

### 新增

- PI Agent / PI-Desktop 会话钩子（全局 extension）：新增 `templates/pi-extension/keep-one-memory.js` 与 `scripts/lib/hooks-pi.mjs`，`HOOK_TARGETS` 新增 `pi`（`format: 'extension'`）；`kom hook install --target=pi` 写 `~/.pi/agent/extensions/keep-one-memory.js`（pi CLI / pi-web / PI-Desktop 共用 agent 根、自动发现，不改 settings.json），模板嵌入安装时 `process.execPath` 与 `scripts/kom.mjs` 绝对路径，带 `kom-hook:pi` 标记：install 幂等覆盖、无标记同名文件拒绝覆盖、uninstall 只删带标记文件；`hook status` / `doctor` / `console` / `wire` 指针文案自动接入（`inspectHookTarget` 判 ok / stale / unparsed，嵌入路径失效或内容与当前技能版本不一致当场点名）。事件映射：`session_start`（startup / new / resume / fork）→ `kom boot --entry=pi --format=plain`（stdin 传 `{cwd, session_id}`）；`before_agent_start` 首次 run 返回 `kom-boot` 自定义消息（`display:false`）进上下文，按 session entries 去重；`session_shutdown`（quit / new / resume / fork）→ `kom capture --entry=pi --hook`；`/reload` 不重跑 boot、不写散场记录。检测目录认 `~/.pi` 或 `~/.pi-desktop`（只装桌面版也能装）。自测组 288（`scripts/selftests/groups-cv.mjs`）覆盖安装 / 幂等 / 无标记拒绝覆盖 / 卸载 / 路径失效 / 内容过期 / 仅桌面版 / 端到端扩展行为（boot 注入、同会话与 reload 去重、capture 落本场证据）/ wire 文案 / `doctor --hooks`

### 变更

- 宿主文档与注册表更新 PI 钩子口径：`scripts/lib/editors.mjs` PI 行声明 `hook: 'pi'` 并更新注释；`references/host-support.md` PI 段「钩子」改写（原「两者都没有文件式会话钩子」过时，pi 扩展事件系统已可用）；`references/command-reference-init.md` PI 段同步；`README.md` / `README.en.md` 宿主表格 PI 行改为全局扩展钩子；`scripts/lib/hooks.mjs` 与 `scripts/lib/doctor.mjs` 的「未检测到已知编辑器配置目录」提示列表补 `.pi`

## 0.1.13 — 2026-12-28

### 新增

- 声明 `allowed-tools`（S3）：`SKILL.md` / `SKILL.en.md` frontmatter 增 `allowed-tools: Bash(node:*)`（Agent Skills 规范的可选实验字段，空格分隔字符串；模式内无空格，预放行 `node` 命令，宿主可据此免去每次执行 `node scripts/kom.mjs` 的授权）；组 102 / 组 104 增断言（字段格式合法、中英一致）

### 变更

- 命令参考按命令族拆分（S2）：`references/command-reference.md`（118KB / 296 行）拆成索引页（前导说明 + 命令族导航表）与 14 个命令族文件 `references/command-reference-*.md`（config / init / recall / health / search / reflect / pref / focus-log / capture / tools / pitfalls / tidy / batch / write），原表行与章节标题（`## 参数（config）`、`## 收尾与瘦身：何时触发` 等）原样保留，全部开关词保留；索引页指向各族文件，按需加载；自测新增 `readCommandReference()` 聚合读取 helper（`selftest-harness.mjs`），组 28（args 白名单开关全覆盖）、组 229（`SUMMARY_DOC_KEYS` 按 recall / capture 族文件映射、阈值守卫覆盖新文件）、组 237 / 251 / 257 / 258 / 259 / 260 / 261 / 272 / 276 / 277 / 278 / 279 / 286 / 70 的文档锚定改读聚合文本；`cli-spec.mjs` 顶部注释同步；卡 `.scratch/archive/skill-spec-2026-12-28/issues/01-command-reference-split.md`
- 首载自安装写明影响面（S1）：`SKILL.md` / `SKILL.en.md` 首次加载自检说明 `setup` 会写 `~/.agents/skills/keep-one-memory`、编辑器指令文件与 `settings.json` / `hooks.json` 钩子（全局层路径同句给出），英文补「ask the user first」；保留首载自动安装流程不变，中英仍 ≤8KB（8184B / 8173B）；组 104 增首载节断言
- 只读模式改为声明式只读子命令表（S7）：`args.mjs` 导出 `READ_ONLY_COMMANDS` 与 `READ_ONLY_SUBMODES`（整条只读命令 + `batch list` / `config` 查看 / `tidy --dry-run` 降级 / `forget --dry-run` / `handoff check` / `pitfall list|show|check|brief|borrow` 列表 / `reflect --list-dismissed|--list-learned` / `pref --approvals` / `build --check` / `install --dry-run` / `editors [list]`），`readOnlyRule()` 判定、`readOnlyAllowedText()` 生成报错文案；`kom.mjs` 删去手写 `else if` 链与 `READ_ONLY_ALLOWED` 常量，入口只查表并执行 `prepare`（tidy 置 `--dry-run`），降级出口的只读判定同表；`reflect --dismiss/--undismiss/--learn/--unlearn`、`pref` 写、`editors register`、`install --repair`、`build`、`improve`（写 metrics）与 `reflect` 写 metrics 模式仍拒收；组 34 增断言（6 个纯读子模式放行、`build --check` 不按只读拒收、7 个写子模式 / 写 metrics 命令拒收）
- 未知开关按当前命令列合法项（R7）：`args.mjs` 的 `parseArgs` 遇未知开关时，若首个位置参数是已登记命令（含 `batch` 子命令表 `BATCH_SWITCHES`）只列该命令可用开关（`kom recall --bogus` 只列 `--verbose`、`batch list --bogus` 列 `（无）`、`batch --bogus` 列批次子命令并集），不再把全部约 90 个开关一并列出；未知开关出现在命令之前（`--bogus recall`）也向后扫出位置参数同口径收敛（吞值规则抽成 `takesNextValue` 与主循环共用，值开关后紧跟 `--` 时提示「-- 是结束符」）；无命令或未登记命令维持全量清单；命令 / 子命令查表一律 `Object.hasOwn`（`constructor` / `toString` 等原型链键按未登记命令回落全量清单，不再抛 `TypeError`）；报错首句与「写保护开关拼错会静默失效」说明逐字不变、退出码仍 1；`usage.mjs`（帮助尾注，不打断命令表）与 `references/command-reference.md` 同步说明；组 28 增 10 条 CLI 子进程断言
- 参数解析支持 `--` 结束符（R8）：`parseArgs` 遇到独立的 `--` 即停止开关解析，其后所有参数原样按位置参数处理——`kom log -- "--x 开头"`、`kom focus -- "-[x] 文本"` 可原样录入，`kom log "摘要" --redact -- "--note"` 里 `--` 之前的开关照常生效；入口的帮助拦截也只看 `--` 之前的参数（`kom log -- "--help"` 是文本不是帮助）；不带 `--` 的输入行为逐字节不变；`usage.mjs` 与 `references/command-reference.md` 各补一句用法；组 28 增 4 条 CLI 子进程断言
- 路径归一化收敛单点（R9）：`normPath` 从 `repair.mjs` 与 `sync.mjs` 两处本地实现收敛到 `platform.mjs` 单点（`path.resolve` → 反斜杠统一 `/` → 去尾部分隔符 → win32 小写，与 `lowerPath` 同居，保持零依赖叶子），两处调用方改引；全仓 grep 确认两处结果只在各自模块内自比（`repair` 的 `--force-own` 集与安装点、`sync` 的仓库顶层与全局层目录），无跨模块比较点，归一形统一后行为不变；组 222 增单一来源守卫（`normPath` 只在 `platform.mjs` 一处定义、`repair` / `sync` 从 `platform.mjs` 引入）
- 日期校验与日毫秒常量收敛单点（R10）：`capture.mjs` 删去本地 `validDay`（`new Date(...T00:00:00)` 口径）改引 `markdown.mjs` 的结构契约严格实现；边界输入（`2026-02-30` / `2026-1-1` / 空串 / 非日期文本 / `2026-02-29` / `2026-04-31` / `2026-01-00` / 含空白 / `9999-12-31`）逐项对照两实现结论一致；`boot-log.mjs` 删去私拷的 `DAY_MS` 改引 `runtime.mjs` 单点；组 222 增单一来源守卫（`validDay` 只在 `markdown.mjs`、`DAY_MS` 只在 `runtime.mjs` 一处定义，`capture` / `boot-log` 分别从对应模块引入）
- 清理仅本文件使用的导出（R11）：去掉 `search.mjs` `estTokens`、`defense.mjs` `redactSecretSegments`、`host-write.mjs` `hashChange` 三个非门面导出的 `export`；原清单里的 `hooks.mjs` `hookConfigPath`（`selftests/fixtures/dsh-hook-probe.mjs` import）与 `console.mjs` `createConsoleServer`（`selftests/fixtures/console-probe.mjs` import）被自测探针夹具实际引用，按「有引用从清单剔除」保留导出；`export *` 门面（`pitfalls.mjs` → `pitfalls-read.mjs`、`reflect.mjs` → `reflect-read.mjs` / `reflect-read-extra.mjs`）再导出不动
- 毫秒常量单点收口（A3）：`runtime.mjs` 提 `HOUR_MS = 60 * 60 * 1000` 并令 `DAY_MS = 24 * HOUR_MS`（`base.mjs` 再导出）；`reflect-read.mjs` 的提醒消音、`prefs.mjs` 的聊天审批可见期与小时换算、`loops.mjs` 的展示-使用派生窗口、`handoff-read.mjs` 的 TTL 换算改引常量，`scripts/lib/*.mjs`（除 `runtime.mjs`）不再裸写 `86400000` / `3600000` / `3600e3`；组 222 增守卫（`HOUR_MS` 单点、lib 裸毫秒常量清零），组 254 base 导出冻结清单同步补 `HOUR_MS`、`cmpStr`
- 同分次级排序统一码点序（A4）：`runtime.mjs` 新增 `cmpStr(a, b)`（码点序 `-1/0/1`，`base.mjs` 再导出），lib 16 处 `localeCompare`（`reflect-read` 2 / `reflect-read-extra` 6 / `learned` 2 / `console` 1 / `decisions-read` 1 / `hooks-miaoshou` 1 / `misses` 1 / `ui` 1）改引，排序不再依赖运行机 ICU locale（消费方仅展示排序，无数据落盘依赖）；`decisions-read.mjs` 新增 `runtime` 依赖边并登记只读层白名单（组 117）；组 222 增守卫（`cmpStr` 单点、lib 无 `localeCompare`）；组 254 冻结清单同步（见 A3 条）
- TOCTOU 裸 fs 调用包裹（A5）：`recall.mjs` 的全局文件 mtime 扫描与 harvest 候选区计数改 `try` 包裹（`exists` 后竞态消失 / 同名文件 `ENOTDIR` 按读失败跳过，`status` 不再抛未捕获英文错）；`search.mjs` 关联层声明的 `realpathSync(proj.memDir)` 包 `try` 失败跳过自重复判定，已收目录去重改为与 `realDir` 平行数组比对（不再二次 `realpathSync`）；组 12 增 harvest 同名文件断言

### 修复

- 入口参数错误统一收口（R1）：`kom.mjs` 把 `--help` 动态加载、`parseArgs`、`assertSwitches` 与只读模式判定纳入入口统一分级出口 `fatal(e)`——参数类错误（开关指错命令 / 未知开关 / 值开关缺值或空值 / 布尔开关带值）只给一行中文 `✗ …`、退出码 1，仅 `KOM_DEBUG` 打开时附堆栈；降级环境错误与写失败分流逻辑、既有报错文案与退出码逐字不变；组 28 增定向断言（`recall --days` / `recall --bogus` / `focus --if-ver` 缺值 / `KOM_DEBUG=1` 附栈 / 只读拒收 focus 退出码不变）
- 自测组 279 的 CHANGELOG 守卫改为全文断言 `/rej:/`（发布把 B4b 并入 0.1.12 版本段后 `[未发布]` 复位「（暂无）」，原「必须在未发布段」的锚定成为既有红）；不再用跨段正则假装在查未发布段
- 交付拷贝原语（R2）：`copyDeliverablesAtomically` 换入成功后旧副本备份清理失败不再静默——改走 stderr 提示（stdout 保持可解析，口径同锁门闩残留提示）并说明下次构建自动清扫；新增「换入前清扫同目录过期 `.‹name›-staging-*.old` 与无 `.old` 配对的残留暂存」（只匹配命名前缀、年龄超过 10 分钟阈值；类型与时间一律 `lstat` 不跟随链接、残留暂存只清真实目录、`.old` 侧可为链接；走安全删除原语，保护并行构建在途暂存）；新增可选注入删除器 `opts.removeTree`（缺省安全删除，仅自测构造删不掉场景，不新增环境变量或开关）；换入前清扫自身失败同样可见——未清理项计数与名称写一行 stderr，换入照常成功、stdout 不变；清扫注释写明 `.old` 备份由旧副本改名而来、按自身 mtime 计龄，10 分钟阈值只保护在途暂存目录；组 167 增定向断言（注入删除器→旧副本清理 stderr 提示且原语仍成功/新副本生效、清扫失败 stderr 提示且过期 `.old` 仍在、清扫成功无提示；`kom build` 清扫过期 `.old` 与过期无配对残留暂存、保留未超龄与有 `.old` 配对的暂存、不动非目录同名暂存项、链接形态 `.old` 只拆链接不跟随清空目标、产物完整）
- 调试开关（R3）：`KOM_DEBUG` 由 `Boolean(...)` 改为显式判定——非空且不为 `0` 才开启（与只读模式 `KOM_READ_ONLY` 同属显式判定，但口径更宽：`"true"` 等也开），`0` / 空串 / 未设置一律关闭；入口注释与 `references/command-reference.md`、`docs/error-visibility.md`、`scripts/lib/diagnostics.mjs` / `search.mjs` 注释同步；组 28 增 CLI 子进程断言（无项目层沙箱 `kom focus x` 触发已分级环境错误：0/空/未设置不吐堆栈、1 才吐且仍给中文、退出 1）
- 锁门闩接管阈值单列（R4）：新增 `GATE_STALE_MS = 30 * 1000`（门闩临界区毫秒级、含最长约 3 秒的进程起点探测，远小于锁文件 120 秒），`takeStaleGate` 两处年龄判定改用该常量；`LOCK_STALE_MS`（锁文件 120 秒失效）口径不变；`withGate` 释放失败提示与 `lockBusyText` 门闩繁忙提示改为「约 30 秒后自动接管（也可人工移除）」（秒数由 `GATE_STALE_S` 单点派生）；`references/command-reference.md`「并发写锁」段门闩接管时长同步为约 30 秒（原仍写 120 秒），`lock.mjs` 门闩残留注释同步（不再写「提示人工清理」）；组 28 增函数缝断言（GATE_STALE_MS=30s<120s、未超龄拒写并返回门闩信息 `holder.gate`、超龄接管）
- 许可文件随交付（R5）：`deliverable.mjs` 的交付白名单 `DELIVERABLE_FILE_RE` 增 `LICENSE`，稳定副本与 `kom build` 的 `dist/skill` 均带上 MIT 许可原文，与 `SKILL.md` 的 `license: MIT` 对应；`export-release.mjs` 显式补件表移除 `{ rel: 'LICENSE' }`（LICENSE 已进白名单，导出总数不变：交付物 137→138、补件 9→8）；导出脚本恢复 fail-closed——白名单扫描对缺失文件静默跳过，故取得交付清单后、清空上一次导出之前校验必须存在的根交付物 `LICENSE`，缺失即非零退出并指名文件（不清空已有导出）；组 195 把 `LICENSE` 移入运行时白名单并增断言（交付清单含 `LICENSE`、`kom build` 后 `dist/skill/LICENSE` 存在且内容与仓库一致；沙箱实跑导出：缺 `LICENSE` 非零退出且保留上一次导出、`LICENSE` 在位导出计数 = 交付物 + 发布文件 + `.gitignore`）；npm 包 `files` 白名单本已含 `LICENSE`，不动
- 技能指令文件的变更历史指针（R6）：`SKILL.md` 与 `SKILL.en.md` 的「版本与变更历史」句由「见 `CHANGELOG.md`」改为「见发布仓 `CHANGELOG.md`（安装副本不含）」（英文对应），agent 照指针不会再扑空；为守住 `SKILL.md` 8KB 上限，把 RECALL 步里与「输出标准」重复的三句话清单压缩为「见输出标准」（中英同步），改后 SKILL.md 8171B / SKILL.en.md 8166B（均 ≤8192）；组 104 增中英定向断言（指针须含发布仓与安装副本不含）
- 缺词候选大小写归一（A1）：`findMissingTerms`（`reflect-read-extra.mjs`）的 `asciiFiles` 改小写为键、另存首次出现的原始大小写为展示形（`form` / `stopwords` / `dismissed` / `collected` / `learned` / `elsewhere` 本就小写归一）；同一标识符大小写混写时按日报文件数合并计数，不再拆桶漏提名或同词两形各列一条（沙箱：`QuantumBanana` ×2 + `quantumbanana` ×1 由 0 候选变为 1 候选）；组 54 增断言
- `pitfall review` 无 `--mark` 不再走写前对账（A2）：`pitfalls.mjs` 的 `reviewCommand` 把 `lockForCommand` 与 `assertVersionForWrite` 收进 `--mark` 且有到期项（会改写共享记忆层 `pitfalls/*.md`）的写路径，纯报告只写 `local/pitfall/<日期>.md` 不再被 MEMVER 对账误拒；显式 `--if-ver` 即使纯报告仍核对；`--mark` 无到期项不取锁不对账；只读模式拒收语义不变；组 285 增断言（改共享记忆后 `--mark` 仍拒、纯报告通过、纯报告重读后 `--mark` 可标记）

## 0.1.12 — 2026-12-27

### 新增

- 踩坑库（pitfalls）跨项目借鉴卡 05：新增只读 `kom pitfall borrow [--tech <slug>] [--from <项目>]`（读全局登记册 active 行，当前项目 INDEX「## 技术栈」`- 栈标签：` 与各项目技术栈列求交集作相似项目，缺失降级读对方 INDEX；候选限技术文件 slug 在交集内，显式 `--from` 不限，`--tech` 再收窄；排除 `已修复` / `已废弃` 与当前项目已收录同标题或已带 `来源：<项目> <ID>`；逐条给 `<项目>/<ID> · 状态 · 标题 · 正解：<首句 80 字>`，缺失 / 未初始化项目跳过计数；`KOM_READ_ONLY=1` 放行列表）、`kom pitfall borrow <项目>/<ID> [--if-ver <指纹>] [--redact]`（把来源 `有效` 条目拷贝进本项目对应 `pitfalls/<tech>.md`，分配本项目新 ID，写 `来源：<项目> <ID> @<日期>`，保留范围与四段原文 / 证据原出处；同标题或同来源拒写并指向本项目 ID；来源不存在 / 路径缺失 / 未初始化 / 状态非有效退出 1；来源项目只读，不抢锁不改对方文件与 MEMVER；写锁 + 写前对账 + 写者登记 + lastver 自续 + 密钥扫描 / `--redact`）；`pitfalls-read.mjs` 新增 `parseBorrowOrigin` / `borrowCandidates` / `borrowHint`（依赖登记 `registry-read`），`reviewPitfalls` 增列「上游已修复」——带 `来源：` 的条目在来源项目同 ID 标 `已修复` 后输出 `待复核（上游已修复：<项目> <ID>）`（终端与 `local/pitfall/<日期>.md` 报告同步）；`recall` / `boot` 在当前项目与活跃项目有共同标签且对方有未借鉴有效坑时输出一行 `# <kom-memory-data>{"text":"LIKE <项目>（共同标签：…）：N 条可借鉴 → kom pitfall borrow"}</kom-memory-data>`（无命中零输出，提醒层受注入预算约束）；`cli-spec.mjs` 补 `--from` 与 borrow 用法，`kom.mjs` 只读模式放行 `pitfall borrow`（不带 `<项目>/<ID>`）；`command-reference.md` / `recall-protocol.md` / `memory-architecture.md` / `README*` 写明「坑在项目层、借鉴是带来源拷贝、来源只读」；新增自测组 287
- 踩坑库（pitfalls）沉淀联动卡 03：`kom reflect` 新增「待沉淀坑候选」——扫近 `reflect.expCandidateDays` 天日志「结论 / 踩坑」中同时命中踩坑信号（`原来是因为` / `根因` / `排查后定位` / `坑` / `教训`）与证据信号（提交短哈希 / 路径 / 命令 / 报错串）的行，排除 `pitfalls/*.md` 同标题归一化已收录项（`tech` 按踩坑库已有技术或项目 INDEX 栈标签唯一命中推断，否则留 `<tech>`），报告与 `local/reflect/pending-pitfalls.md`（无候选写「无候选」，每次整文件覆盖）逐条给 `log/<文件>:<行号>`、证据类别与建议命令 `kom pitfall add "<标题>" --tech <tech>`，只报告不自动写踩坑库；零候选也打印该节（零候选 ≠ 没扫）；扫描量行新增 `待沉淀坑 N 日报/M 条候选`，`metrics.jsonl` 的 reflect 行单列 `pitfall`（候选数）与 `scanned.pitfall`（日报数），不混入 `exp` / `missing` 分母；`references/capture-rules.md` 新增「踩坑结论的两个落点」（log 一行过程 vs `pitfalls/<tech>.md` 四段可复用）、`references/memory-architecture.md` 文件职责表补 `pitfalls/<tech>.md` 与 `local/reflect/pending-pitfalls.md`、`references/memory-hygiene.md` 新增「踩坑库的归档与复核纪律」（`tidy` 只搬不删、不读写 `pitfalls/`，`已废弃` 不自动搬，复核周期与逐条 recheck）、`SKILL.md` / `SKILL.en.md` 收尾清单补一句（仍 ≤8KB）、`references/command-reference.md` 同步；新增自测组 286
- 踩坑库（pitfalls）回顾能力卡 02：新增 `kom pitfall brief [--for <路径或模块>]... [--tech <slug>]`（只读按条目 `范围` 匹配有效条目，缺省取 git 未提交改动 / 最近提交路径，可重复 `--for` 经 `args.mjs` `REPEATABLE_VALUE_OPTIONS`；`KOM_READ_ONLY=1` 放行）、`kom pitfall review [--tech <slug>] [--ver <版本>] [--mark] [--if-ver <指纹>]`（超 `pitfall.reviewDays` 未复核 / 待复核 / 已修复 / 四段未补全 / 版本漂移分区分报告落 `local/pitfall/<日期>.md`，不入 git / MEMVER，`--mark` 原地把超期条目标 `待复核` 且幂等）、`kom pitfall recheck <ID> [--ok|--stale|--fixed [<版本>]]`（互斥更新状态与复核日期，写 `已修复@<版本>`，无变化幂等回「复核无变化」，写锁 + 写前对账）；只读解析 / 范围匹配 / 复核判定抽到共享只读面 `scripts/lib/pitfalls-read.mjs`（登记进组 117 `READ_LAYER`），`pitfalls.mjs` 兼容再导出并修复条目块串入下一条标题、`TECH_RE` 缺导入；`recall` / `boot` 按现场改动路径注入 `PITFALL` 行（只列有效条目，无命中零输出；条数 / 字节上限 `recall.pitfallMaxItems` / `recall.pitfallDigestKB`，超限给「另有 N 条未注入」与读取路径；`--verbose` 全量；`injection.mjs` 归入可省略摘要组）；`search --scope pitfalls` 纳入 `pitfalls/*.md` 按 `## <ID> <标题>` 整节切分（跨四段 AND，`searchUnits` 新增 `pitfall` 模式；默认 `all` 可见，`--index` / `--show` / `--around` 复用），`SCOPES` / 范围文案补 `pitfalls`；`config.defaults.json` 新增 `pitfall.reviewDays`（30 天）、`recall.pitfallMaxItems`（5 条）、`recall.pitfallDigestKB`（2KB）；`command-reference.md` / `recall-protocol.md` / `memory-architecture.md` / `README*` 同步；新增自测组 285
- 登记册技术栈（卡 04）：`projects.md` 新增末列「技术栈」（7 列；活跃仍 cells[6]、技术栈 cells[7]，旧 6 列行按 `stack: []` 读并兼容），由项目 INDEX.md「## 技术栈」的 `- 栈标签：`（小写字母 / 数字 / 连字符、`·` 分隔、去重、最多 4 个）投影，缺失降级「语言 / 运行时」首词 + 框架行反引号标识符、仍无则 `-`；`templates/project/INDEX.md` 补 `- 栈标签：` 占位、`templates/global/projects.md` 表头扩 7 列；`registry.mjs` 登记写入技术栈列并升级旧 6 列表头，`touchActivity` 遇旧 6 列行就地升级 7 列（保留 remote / 记忆目录 / 定位，日期仍落活跃列）；`registry-read.mjs` 导出 `projectStackInfo` / `normalizeStackTag` / `parseStackCell`，`inspectRegistry` 行带出 `stack` / `stackRaw` / `cols`；`doctor` 增列数异常、技术栈为空（提示补 INDEX 栈标签）、INDEX 栈标签与登记册漂移体检；`memory-architecture.md` / `command-reference.md` 同步；新增自测组 284
- 踩坑库（pitfalls）独立功能卡 01：项目层 `.keep-memory/pitfalls/<tech>.md`（一技术一文件，条目 `## <前缀>-<N> <症状标题>` + `状态 / 范围 / 首记 / 复核 / 症状 / 根因 / 正解 / 证据 / 来源`，ID 前缀为技术 slug 大写去连字符）；新增 `kom pitfall add|list|show|check|import`（`add` 四段 `[待补]` 骨架 + 同标题拒写 + 写锁 / 写前对账 / 写者登记 / 密钥扫描 / `--redact`；`list/show/check` 只读并在 `KOM_READ_ONLY=1` 放行；`check` 校验四段、状态词表、ID 前缀、重复 ID / 标题并给退出码 1；`import` 承接 `## 1. 标题` + `**症状/根因/正解/证据**：` 现成文档，保留源编号、重复标题跳过、写 `来源`）；`templates/project/INDEX.md` 记忆导航与 `kom init` 预建 `pitfalls/` 目录；帮助 / 命令参考 / `memory-architecture.md` / `capture-rules.md` / `SKILL.md` / `SKILL.en.md` 同步；新增自测组 283
- `search` 渐进披露（B2）：`--index` 紧凑索引（每行估算 ≤60 token、完整 id 可复制、支持原有过滤开关并照常记 `presented`）、`--show <id>` 展开单条完整正文与元数据/状态/指令标注（不套 800 码点截断，顶破输出预算按码点安全截断）、`--around <id> [--n 1..10]` 看锚点所在文件前后邻接条目（默认 2、单轮硬顶 10、锚点标 `← 锚点`）；id 支持 `<label>:<fp>`（文件改名唯一 fp 回退）与裸 `<fp>`（歧义列最多 5 个完整 id），`--show/--around` 不记 `presented`/`misses`；`--index/--show/--around/--n` 挂进 `args.mjs` 旧表白名单与 usage/command-reference，不带新开关时默认输出逐字节不变（组 277）
- 新增 `capture` 仓库活动证据 `repo` 段（B1）：只改代码未写共享记忆时也在 `local/pending/` 记录非 memDir 路径（上限 40）、非记忆提交（上限 10、subject 80 码点）与分支（`capture.repoEvidence` bool 默认 `true` 可关、`capture.repoIgnore` 默认忽略 `node_modules/`/`dist/`/`build/`/`coverage/`/`target/`/`__pycache__/`/`.git/`，`v` 保持 2、非 git 不扫仓），下次 `recall`/`boot` 以 `memoryData` 帧给出一条含计数与示例路径的补写提醒（优先原共享记忆提示）；纯代码活动场经 `isRepoOnlyRecord` 单点从 `summarize` 未收尾率各计数中排除并单列 `repoOnly`，支持日志补写自清、`--wrapup-ok` 与 `--drop`（组 275）
- 新增条目信任状态单点 `entryTrust`（`scripts/lib/markdown.mjs`）与 `ui` 数据层信任状态分布 `life.trustStates`（`deprecatedCount` 与 HTML 版式不变）；`markdown.mjs` 同时导出共享 `VERIFIED_RE` 与 `ENTRY_TRUST_STATES`；新增自测组 274 覆盖纯函数优先级矩阵、CLI 状态段、活决策过滤与数据层分布
- 写侧密钥扫描与 `--redact`（B3b）：`scripts/lib/defense.mjs` 扩展 `scanSecrets(text)`（`{ hits:[{rule,line}], count }`）、`redactSecrets(text)`（`{ text, count, labels }`，命中片段替换为 `〔已脱敏 · 模式名〕`、其余文字保留）与共享规则表（原 harvest 14 条规则顺序不变 + 末尾追加 `JWT令牌` / `SlackWebhook` 两条高置信规则），`harvest.mjs` 改为同源引用 `redactLines` 并删除私有 `REDACT_RULES` 副本（行级整行脱敏输出逐字节不变）；`log`（正文与 `--focus`）、`focus`、`pref` 新增 `--redact` 布尔开关（`cli-spec.mjs` / `args.mjs` / `usage.mjs` / `command-reference.md` 同步）；`references/memory-hygiene.md` 成文 B3 最小威胁模型与残余风险；新增自测组 278（合成假密钥矩阵、CLI 拒写/脱敏、审批兜底、handoff check 精确命中、误伤防护）
- 被否候选拒绝值墓碑账（B4b）：新增统一命名空间键 `rej:<kind>:<hash>`（`kind` ∈ `merge` / `promote` / `candidate`，本期接入重复合并候选 `merge`），`candidates.mjs` 新增 `rejectedCandidateKey` / `isRejectedKey` / `isRejectedDateValid` / `isRejectedActive`（非 `rej:` 键回落 `isDismissed` 永久有效；`rej:` 键要求合法日期且 `daysBetween(date, today) <= ttlDays`，坏日期不抑制、未来日期保守有效，`isGlobalScopeKey` 仍只认 `cross:`/`dup:`）；`reflect-read-extra.mjs` 新增 `duplicateRejectKey`（组归一化内容键，不含行号）与 `filterRejectedDuplicates`；`reflect` 报告每组重复候选旁给可复制的 `kom reflect --dismiss rej:merge:<hash> --reason "<不是同一主题>"` 并单列「N 组被拒绝值抑制」计数，`reflect --apply` 与 `improve` 的 `IMP-DUP` 共用过滤后候选集（`applyMergeDuplicates` 内再做一次函数级过滤），`IMP-DUP` 每组 action/rollback 给该组否决与撤销命令、不按规则号整体判噪；`reflect --dismiss rej:…` 写项目层 `local/reflect/dismissed.json`（`{date, reason, scope:'project', kind, fp}`，默认 30 天 TTL 由 `config.defaults.json` 新参数 `reflect.rejectDays` 控制），写入时顺带清理过期 `rej:` 项、只读路径不写盘，`--list-dismissed` 显示类型/剩余抑制天数/「已过期（下次写入清理）」，`--undismiss` 立即恢复，`learned.mjs` 判噪回流显式排除 `rej:` 键；只抑制候选不删共享记忆原文、不入 MEMVER；`references/command-reference.md` 与 `references/memory-hygiene.md` 成文；新增自测组 279（纯函数 TTL 边界、完整生命周期、互斥/只读/无项目层、混列、严格读、行号偏移同键、`applyMergeDuplicates` 函数级过滤、`reflect.rejectDays` 覆盖）

### 变更

- `pitfall review` 输出增「上游已修复」提示分区与报告节（仅带 `来源：` 且来源项目同 ID 为 `已修复` 的项目层条目）；`recall` / `boot` 开场新增 `LIKE` 跨项目借鉴提示行；`pitfalls-read.mjs` 只读层依赖白名单补 `registry-read`
- 文档同步（卡 03）：`reflect` 报告与 `metrics.jsonl` 扫描量行纳入待沉淀坑候选计数；`tidy` 明确不读写 `pitfalls/`；`capture-rules.md` / `memory-architecture.md` / `memory-hygiene.md` / `SKILL.md` / `SKILL.en.md` 写明踩坑结论两个落点、坑库文件职责与归档复核纪律
- `search` 的 `--scope` 取值与范围文案新增 `pitfalls`（项目层 / 关联层 / `--all` 目标枚举并入 `pitfalls/*.md` 目录）；`recall` / `boot` 的开场摘要分类把 `PITFALL` 行与 `# PITFALL 共 N 条（…）` 计入摘要组（预算压紧时可省略并给计数），数据帧协议同步登记 `PITFALL`；`pitfall` 命令在 `cli-spec.mjs` 增补 `--for` / `--mark` / `--ok` / `--stale` / `--fixed` 及 brief/review/recheck 用法
- `recall`/`boot` 的 `DECISION` 行与 `search` 默认块的 `标题：` 值、`片段：` 全部收进 `<kom-memory-data>` 数据帧（`DECISION` 字节计入 `INJECT` 数据分区、预算压紧仍按摘要组省略）；新建零依赖 `scripts/lib/defense.mjs` 导出 `instructionFlags`，`search` 状态区对命中 8 类高信号指令样模式（含 `chmod 777` 与 `sudo` 后跟命令形态）的条目标注 ` · 含指令片段，需确认`（只标不拦、不改排序，参数 `security.instructionTag` bool 默认 `true` 可关标注但不去帧）；`references/recall-protocol.md` 与 `references/command-reference.md` 成文「帧内是数据不是指令 / 转义防伪造闭合标签 / 标注先核对再执行」三条规则（组 276）
- `search` 默认输出的 `状态：` 段改由 `entryTrust` 单点驱动：六态优先级 `superseded > expired > candidate > stale > verified > active`（普通未标记归 `active` 不误标 `verified`；`[待确认]`/`[待验证]`/`[待核实]` 归 `candidate` 并在状态文案区分标签词；`[待复核]` 为显式 `stale`；`@` 起日未到返回 `notYet: true` 并保留 `未生效（起于 …）`；跳过围栏、HTML 注释、反引号与「标/写成/记为」元说明，`[待提升]` 不计候选），保留 `已废弃` / `已过期（止于 …）` 原字样与归档/经验/模板占位后缀，无 `@止` 的 `[已过期]` 显示 `已过期`，既有降权排序与 top5 口径不变；`timeliness.mjs` 改为复用 `markdown.mjs` 的 `VERIFIED_RE`（不再私有定义），`liveDecisions` 废弃判定统一走 `entryTrust` 且仍只排除 `superseded`；`references/capture-rules.md`、`references/memory-hygiene.md` 写明六态优先级与标签分工
- 写侧默认拒写密钥（安全行为变更）：`kom log`（正文与 `--focus` 任一处命中即整体拒写，日志与接力棒均不落盘）、`kom focus`、`kom pref`（偏好正文进待审队列前）命中已知密钥模式时默认非零退出且不回显命中原文，必须显式 `--redact` 才脱敏写入并回显处数/模式名；`pref --approve` 写入正式偏好前对待审正文兜底扫描，命中一律拒写且 `--approve` 与 `--redact` 同用直接报错；`kom handoff check` 在原宽敏感词之外叠加精确密钥模式（输出命中行号与模式名、不打印原文，退出码 1），`handoff new` 模板提示填写后必跑 `kom handoff check`（组 278）
- `kom status` 计算与输出分层（C1）：`recall.mjs` 新增结构化状态条目与收集器 `collectStatus`（`{ level, text }`，`title`/`dir` 保持裸输出、`ok`/`info`/`warn` 入队前过 `sanitizeTerminalText`），全量渲染 `renderStatusEntries` 与缺省摘要 `statusSummary({ entries, proj })` 消费同一份，删除 `captureStdout(renderStatus)` 与文本重解析；四节（`statusGlobal`/`statusProject`/`statusSignals`/`statusQueues`）改写 `ctx.log`，返回值与输出逐字节不变；`status` 路径改用 `process.cwd()`（不再读 import 时冻结的 `CWD`）；新增自测组 280，组 231 ⑤ 改为结构化条目输入
- 目标安全判定与宿主写事务收成一个 module（C3）：新建零依赖 `scripts/lib/target-safety.mjs`，`pathIdentity` 单点实现（缺失返回 `null`）与覆盖目标分类 `classifyOverwriteTarget`（`absent` / `own-link` / `foreign-link` / `file` / `unreadable` / `not-kom` / `identity-mismatch` / `dir`，纯只读，返回值不含未消费字段）；`host-write.mjs` 保留 `pathIdentity` 导出兼容并改用分类器判定 `dir-copy` 可覆盖（错误文案与 `hostConflict` 409 不变），`deliverable.mjs` 删除私有 `pathIdentity` 副本、`assertSkillCopyTarget` 改用同一分类器（`userError` 文案不变）；`applyHostChanges(changes, { plans, label, verify, rollbackNote })` 新增调用方附加复核，复核失败与内置复核走同一条回滚路径，错误附带 `rollback` 摘要（`applied` / `total` / `failures` / `backupDir`），调用方可用 `opts.rollbackNote` 定制回滚说明（不挂错误对象）；`hooks.mjs` 安装后回读校验改为 `verify` 回调、不再自己调用 `rollbackHostChanges`（文案仍含「已恢复原配置 / 回滚旧配置失败：…」）；`hashChanges` / `hashChange` 移到变更结构的拥有者 `host-write.mjs`（核心字段固定顺序、新增字段自动进哈希、`beforeStat` / `changed` / `backupLink` / `backupRoot` / `backupDir` / `backupLinks` 等运行字段不进哈希，同一批 changes 哈希值不变），`console.mjs` 只调用共享函数；`wire.mjs` 继承型入口去重逐项并入 `applyHostChanges` 事务（有备份、可回滚、应用后复核，写成功即回显保持原输出顺序与失败语义；豁免与指针写合并同一事务：通用入口是否就绪取决于指针写已落盘），不再裸 `rmSync` / `writeText`；新增自测组 281
- `tidy` 的轴清单与运行器收成单点（C6）：`scripts/lib/tidy.mjs` 新增有序轴表 `TIDY_AXES`（`loopsRotate` / `loopsExtra` / `decisions` / `logs` / `budget` / `decisionIndex`，每项登记结果键 `key`、错误上报轴名 `errorAxis`、是否接力棒族 `loops`、适用入口 `scopes`（`write` / `cli`）与 `run(proj, ctx)`，轴 key 只登记一处，各轴调用参数由 `ctx`（`scope` / `days` / `dryRun` / `protect` / `writer` / `label`）派生且写侧 budget 轴选项与改造前一致）与运行器 `runTidyAxes(proj, { ctx, onError })`（按 `ctx.scope` 选轴；接力棒族门控收进运行器：`skipLoops` 跳过全部棒轴、`rotate` 失败连带跳过其余棒轴；`onError: 'collect'` 逐轴收集并沿用 `loops` / `decisions` / `logs` / `budget` 上报轴名（与改造前逐轴口径一致），`'throw'` 直接抛出中止）；`tidyOnWrite`（`scope: 'write'`、`collect`、`label: '写入时转存'`、`days: tidyDays(proj)`、补 `touchedLoops` 前后对比）与 `cmdTidy`（`scope: 'cli'`、含 `decisionIndex` 轴、不含 `loopsRotate` 轴、`throw`、`label: 'tidy'`）只选作用域与失败策略；各轴实现、返回结构、回显文案、锁 / 版本对账 / 并行检查 / dry-run 与退出码不变；新增自测组 282

### 修复

- `capture` 清理纪律：`cleanupFlushedPending` 对纯代码活动场只在日志 mtime ≥ `lastAt` 时清理，不再因场中较早写下的日志满足 `logM >= sessionStart` 被误判为共享记忆已收尾而提前删掉 `repo` 证据（共享记忆记录仍按原 `flushed` 口径清理）；`capture.repoIgnore` 默认列表补 `coverage/`、`target/`、`__pycache__/`；组 275 补清理纪律与默认忽略回归
- `search --around` 首块预算：超大锚点正文顶破 `SEARCH_STDOUT_LIMIT` 时按码点安全截断并显式输出「已按输出预算截断（省略 N 字节）」，非锚点超大邻接块直接省略并计入预算省略条数、锚点前预留最小块预算，不再突破 stdout 上限；组 277 补断言
- `search --show` 元数据补全：输出 `标题：` 标题链与解析到的显式信任标签（`[待验证]` / `[已验证 …]` / `[已废弃 …]` 等，均进 `<kom-memory-data>` 帧）；文件改名回退命中时 `--show`/`--around` 输出「文件标签已变更（原 …，现 …）」说明；`entryTrust` 返回值附带同源 `tags` 数组；组 277 补断言
- `reflect --dismiss/--undismiss` 键校验：拒绝含控制字符（换行/制表符等）的键，`rej:` 键须符合 `rej:<类型>:<10位小写十六进制>` 格式，非法键中文报错且不落盘；组 279 补断言

## 0.1.11 — 2026-12-25

### 变更

- 复审收敛：`io.mjs` 新增 `resolveRealPath` / `isWithinDir` 单点（`export-release.mjs` 改用，不再私有抄路径解析）、`removeLink` 去掉无人消费的布尔返回并抛真实根因、`removeTreeSafe` 重试循环抽取 `removeWithRetry`；`selftest-harness.mjs` 的 `removeLink` 改为再导出 `lib/io.mjs` 单点，统一测试与生产语义（组 103 清理真实非空目录改用 `removeTreeSafe`，不再依赖旧 harness 吞错）；`loops.mjs` / `log-append.mjs` 的围栏感知分区定位改用 `sectionBounds` 单点，去掉手写循环

### 修复

- 修复 Windows 下链接 / junction 删除与覆盖的穿透误删及 `ERR_FS_EISDIR` 失败（P0）：`io.mjs` 新增不跟随链接的 `removeTreeSafe`（`lstat` 判类型，链接只拆链接本身、目录逐项清空后带重试 `rmdir`）与 `removeLink`（`unlink` 失败回退 `rmdir`），经 `base.mjs` 再导出；`deliverable.mjs` `copyDeliverablesAtomically` 换入后清理 `stage` / `backup`（覆盖自有链接时 `backup` 是改名后的旧链接本身）改用 `removeTreeSafe`，不再穿透 junction 清空链接指向的源目录或安装目录；`host-write.mjs` 的 `link-delete`、`link-repoint` 与回滚链接清理改用 `removeLink`，`dir-delete`、回滚目录清理与备份半途清理改用 `removeTreeSafe`，修复控制台卸载/链接重定向/回滚报 `EISDIR`、回滚静默残留，以及递归删除目录时穿透内部 junction 误删外部目标文件；组 166 补全沙箱隔离的穿透/链接删除/自有链接覆盖/只读文件删除回归断言，组 146 夹具拆链接改用 `removeLink`；组 155（`install --force` 在仓库内建链接后的清理）与 `selftest.mjs` 全过时的沙箱根目录清理同步改用 `removeTreeSafe`，消除测试清理穿透 junction 误删仓库 `.git` 的隐患；组 254 的 base 导出冻结名单同步登记 `removeLink` / `removeTreeSafe`；回滚失败逐项上报（类型 / 路径 / 原因）不再被外层裸 catch 静默吞错；组 166 P0 回归夹具改用子进程沙箱 `KOM_HOME`，避免测试备份写入真实全局层；组 26 与组 164 夹具里指向仓库的链接清理改用 `removeLink`，不再留可能穿透仓库的递归删除
- 修复日志 / 接力棒 / 交接 / 瘦身写侧不识别代码围栏（P1-3）：`log-append.mjs` `appendLog`、`loops.mjs` `setFocus`、`handoff.mjs`、`tidy.mjs` 的分区标题 / 边界 / 「最后更新」查找跳过 `fenceStates` 围栏内行（`markdown.mjs` 新增 `lastUpdateIndex` 单点），`appendLog` 分区重写保留围栏内空行，`setFocus` 的 quiet 分支也保留围栏行；`memory-stats.mjs` 与 `recall.mjs` 开场摘要的下一步 / 焦点 / 悬而未决 / 现场统计同样跳过围栏示例
- 修复 hook 安装对宿主 JSON 配置根节点不校验（P1-4）：`hooks.mjs` `loadSettings` 对数组 / `null` / 标量根节点按中文错误契约拒收（此前 `settings.json=[]` 退出 0 且先警告又打印「已写入」但文件未变、`null` 抛英文 `TypeError`）；`jsonHookNested` 不再把数组当 hooks 对象；安装后回读校验未通过改为直接失败并回滚已写入配置（说明恢复结果），不再打印成功横幅
- 修复自测器单组异常拖垮整个分片与父进程漏判 `crashed`（P1-5）：`selftest.mjs` 单组 try/catch 兜底（新增 `KOM_SELFTEST_THROW_ONCE` / `KOM_SELFTEST_THROW_ALWAYS` 注入），崩溃分片（无结果文件或带 `crashed:true`）补跑一次；`selftest-harness.mjs` 抽出 `crashedWorker` / `workerCoverage` / `aggregateWorkerResults` / `resolveWorkerRetries` 单点，崩溃组记「异常中断」而非误导性的「并行分片漏跑组」；补跑通过记入 flaky 保留现场，不再只打一行日志静默通过；组 174 注入前补 `NODE_OPTIONS` 预热探针，运行时忽略预加载（如打包版 Electron）时显式跳过而不产环境假红
- 修复调参账本 `tuning.jsonl` 旧文件缺尾换行时新旧记录粘连（P2-6）：`config.mjs` `nextTuningText` 追加前先补换行，一条记录一行，不再被 `readTuning` 静默跳过导致新旧两条同丢
- 修复 `export-release.mjs` 导出目录护栏与覆盖清理（P2-7）：按真实路径拒收仓库内部、仓库自身及其上级 / 祖先目录（含 out 为指向仓库的链接）；覆盖清理与自检临时目录清理改用 `removeTreeSafe`，不再穿透 junction 删外部数据
- 修复 Kimi `config.toml` 增删钩子块把 CRLF 配置写成混合行尾（P3-8）：`hooks-toml.mjs` `tomlDropBlocks` / `tomlAppendBlocks` 沿用原文件行尾生成新增块、接缝空行与文件尾换行，删除文件末尾块时不再产生 `\r\r\n`
- 新增组 273（`scripts/selftests/groups-cg.mjs`）集中回归 P1-3 / P1-4 / P1-5 / P2-6 / P2-7 / P3-8：围栏伪标题与空行保留、围栏伪最后更新、hooks 根节点拒收、单组抛错不拖垮分片与 crashed 覆盖口径、账本尾换行、导出祖先/链接护栏与 junction 安全清理、TOML CRLF 保留

## 0.1.10 — 2026-12-24

### 新增

- **偏好代批过目确认（`kom pref --ack <编号>`）**：用户过目认可一条对话确认代批后由代理执行（非交互可用；与 `--revoke` 不同不要求交互终端），把 `编号 + 文件 + 哈希` 追加进全局层 `pref-acks.jsonl`（只增不删，随全局层同步）；`recall` / `status` 的近 7 天代批可见行不再列出已过目确认的条目，未确认的照常提示（7 天窗口不变）；`pref --approvals` 对应记录标「已过目」；不改全局偏好文件、不删回执。非法编号、无批准回执、已撤销、已确认过各有明确报错且不动盘；与偏好正文 / `--approve` / `--confirm` / `--revoke` / `--approvals` / `--stale-ok` / `--style` / `--tool` / `--sec` / `--src` 同用被拒。全局指针块、`capture-rules.md`、`command-reference.md`、`README*` 与 `kom --help` 同步（要求转发可见行后按用户认可执行 `pref --ack <编号>`）

### 变更

- `scripts/lib/args.mjs` 的 `CMD_SWITCHES` 由浅覆盖改为按命令并集合并（同命令的旧表项与 cli-spec 声明取并集、去重，不丢旧开关），新增导出 `mergeCmdSwitches`；`pref` 旧表项补 `ack`；组 271 补并集不丢旧开关回归断言，组 239 / 242 补指针块、文档锚定与过目确认用例

## 0.1.9 — 2026-12-22

### 变更

- SKILL.md / SKILL.en.md 顶层 description：补充「检索/搜索记忆内容（按关键词查历史决策、术语、日志、进展）」触发词，让"搜记忆"类任务能路由进本技能、用 `kom search` 而非直接 grep `.keep-memory/`。
- 废弃标记正则 `/\[已废弃[^\]\r\n]*\]/` 收敛到 `markdown.mjs` 单点：导出非全局 `DEPRECATED_TAG_RE` 与逐行多标记全剥的 `stripDeprecatedTags()`，`search.mjs` 标题判定、`markdown.mjs` `searchUnits` 与 `reflect-read-extra.mjs` `looseFingerprint` 三处改为引用单点（多标记剥离行为不变）；`args.mjs` / `cli-spec.mjs` 补 `LEGACY_CMD_SWITCHES` 与 `SPEC_SWITCHES` 浅覆盖关系及增量规则注释（全新命令走 cli-spec 并接入 `usage.mjs`；旧命令加开关须整命令迁入或先改按命令并集并补测试），修正 `cli-spec.mjs` 「usage 自动跟随」措辞；新增组 271（`scripts/selftests/groups-ce.mjs`）。
- 收尾触发文档收口（O-01 / A4-文档，不删四套机制）：`references/command-reference.md` 新增「收尾与瘦身：何时触发」小表，说明 `kom log --focus` 换防、`kom focus` 换防、显式 `kom tidy` 与写入时 `tidyOnWrite` 五轴自动瘦身的触发时机与边界；`SKILL.md` / `SKILL.en.md` 各加一句指向该表并保持 ≤8KB；写入时回显「写入时转存：…」字样不改（已点明写入触发点，避免无谓改动归档分类标签与多处逐字锚定）；新增组 272（`scripts/selftests/groups-cf.mjs`）。
- 导出面收敛 A3 批 1（行为零变化）：按现状重扫口径去掉 20 个文件中 64 个仅本文件内使用的 `export`（`args` / `assertions` / `batch` / `bloat` / `bm25` / `boot-log` / `boot` / `build-skill` / `capture` / `config` / `console` / `cross` / `decisions-index` / `decisions-read` / `deliverable` / `doctor` / `drift` / `engine` / `global-tidy` / `handoff-read`）；保留自测/入口引用与 `export *` 门面；重扫剩余 119（快照 197 核销 64，偏差见 ticket 13）。
- 导出面收敛 A3 批 2（行为零变化）：去掉 18 个文件中 64 个仅本文件内使用的 `export`（`handoff` / `harvest` / `health` / `hits` / `host-write` / `install` / `learned` / `lifecycle` / `lock` / `markdown` / `memory` / `metrics` / `misses` / `paths` / `pending` / `prefs` / `presented` / `recall`；`hooks` 现状无仅本文件内使用导出）；保留自测/入口引用与 `export *` 门面；重扫剩余 55（累计核销 128）。
- 导出面收敛 A3 批 3（行为零变化）：去掉 12 个文件中 55 个仅本文件内使用的 `export`（`receipts` / `registry` / `repair` / `scale` / `search` / `state` / `sync` / `team` / `tidy` / `ui` / `wire` / `wrapup`；`reflect-read` / `reflect-read-extra` 按 `export *` 门面整体保留）；重扫剩余仅本文件内使用导出 0、导出声明 615（A4 新增 4 个后 798→615）。197 口径三批汇总：去删 183、保留 14（`export *` 门面 11 + 现状已被其他 lib/自测引用 3）、偏差说明见 ticket 15。

### 修复

- `prefs.mjs` 补导入 `warn`（来自 `base.mjs` 再导出）：交互终端 `kom pref --revoke <编号>` 在部分回执命中、部分缺失时不再于「已删行、已写回执」之后抛 `ReferenceError: warn is not defined`，退出码 0、缺失行逐条告警；组 242 补定向断言。
- `kom reflect` 子模式互斥改为表驱动单点（`reflect.mjs`）：`--eval` 补拒 `--dismiss/--undismiss/--list-dismissed/--learn/--unlearn/--list-learned`；`--stale-ok` 补拒 `--eval`、判噪/学习开关、`--cold`、`--assert`；`--global` 补拒 `--stale-ok/--cold/--assert`；互斥组合一律报中文错误并点名冲突开关，合法组合行为不变；新增组 262（`scripts/selftests/groups-bv.mjs`）覆盖互斥矩阵与合法组合。
- `kom tidy` 的 `noteVer` 条件补 `lg.failed > 0`：月度合并后日报删除失败（`merged = 0 && failed > 0`）时也推进 lastver，与 `tidyLogs` 内部 `failed` 记变更口径对齐；零变化不刷 lastver 的语义不变；新增组 263（`scripts/selftests/groups-bw.mjs`）覆盖删除失败、零变化与成功/失败同轮三种场景。
- `kom search` 把「超 20 条总上限」与「每文件超 5 条」两种省略拆开计数、分别点名：汇总行改为 `总上限省略 N 条；文件配额省略 N 条`，双条件同时命中先归总上限、不重复计数；明细行分两段，总上限单独说明，文件配额只在有文件级省略时按文件列出（不再输出「（无文件级明细）」）；`references/command-reference.md` 同步；新增组 264（`scripts/selftests/groups-bx.mjs`）覆盖总上限、文件配额、双条件三场景，同步组 216 / 组 49 的锚定断言。
- `kom capture` 非 git 回退路径的目录遍历不再因单个文件 stat 失败中断整次采集：readdir 后消失（ENOENT）按 git 分支口径记 `deleted: true` 证据，其它错误跳过该文件且不丢已有采集；同时收口 5 处 `exists` 后裸 `statSync` 的 TOCTOU（`hook` 日志 mtime、`unclosedNote` 新/旧两代、`cleanupFlushedPending` 新/旧两代），瞬失按缺日志/跳过处理；新增组 265（`scripts/selftests/groups-by.mjs`）覆盖非 git 删除留证、其它错误跳过与 TOCTOU 不抛。
- `kom log --focus` 接 `setFocus` 返回值：日志已写入但焦点未刷新（写锁内 TOCTOU 致接力棒缺失或缺分区）时输出明确警告「日志已写入，但焦点未刷新：open-loops.md 缺失或缺少当前焦点分区」，不再静默退出 0；预检路径与正常写入不变；新增组 266（`scripts/selftests/groups-bz.mjs`）。
- 本地日历日加减统一收口：`date.mjs` 新增 `addLocalDays(day, n)` / `daysAgoLocal(n, base)`，按年月日字段平移而非 24h 毫秒倍乘，跨 DST 时区不再偏一天；替换 `loops-rotate.mjs`（意图到期/快照与桩阈值）、`capture.mjs`（旧形态待补过期与散场窗口）、`tidy.mjs`（月日志合并截止/最小年龄、下一步语义收敛候选）、`recall.mjs`（合并预算预判）、`pending.mjs`（窗口判定与过期天数）、`harvest.mjs`（工具记忆文件时间窗）共 13 处清单，并顺手收口复核发现的 `ui.mjs` 活跃日序列 1 处同类写法；纯 duration 比较不动；新增组 267（`scripts/selftests/groups-ca.mjs`）在 America/New_York 回拨日验证加减不偏一天与常规日期零回归。
- `recall.mjs` 的 `siblingDigests` 局部变量 `info` 改名 `digest`，消除对导入的 `info()` 遮蔽（当前行为零变化）；新增组 268（`scripts/selftests/groups-cb.mjs`）防局部声明回归，worktree SIBLING 组 42 零回归。
- `injection.mjs` 注入预算收敛循环结束后按最终 `line` 重算 `report`（`bytes` / `parts` / `top` / `over`），8 轮用尽仍未收敛时 `report.bytes` 与最终 `text` 字节数不再差一拍；`over` 判定口径与正常收敛输出不变；新增测试缝 `KOM_SELFTEST_INJECTION_ROUNDS`（仅 `KOM_SELFTEST=1` 生效）与组 269（`scripts/selftests/groups-cc.mjs`）。
- `batch.mjs` `cmdBatch` 对 `kom batch list` 抢到的锁用 `try/finally` 包住全部早返回与 `loadBatch` 抛错路径，显式释放 `listLock`，不再只依赖 `process.on('exit')` 兜底；抢锁失败退化为只读、不动他人锁的既有行为不变；新增组 270（`scripts/selftests/groups-cd.mjs`）。
- 两轴复审后续修正：`date.mjs` `addLocalDays` 增加严格日历校验（`2026-02-30` / `2026-13-01` 等形状合法但不存在的日期返回 null，组 267 补断言并覆盖 `ui.mjs` 同类收口）；`reflect.mjs` 子模式互斥改为公共集合 + 模式差集自动派生（报错文案不变，消除 6 份重复 forbid 列表）；`markdown.mjs` 废弃标记全局剥离正则提为模块常量；`injection.mjs` 收敛轮数移到循环外一次计算；`SKILL.en.md` 指针改为命令参考实际标题「收尾与瘦身：何时触发」；组 242 注释编号校正；`spec.md` 状态同步 resolved、tickets 07/09 补范围确认。

## 0.1.8 — 2026-12-22

### 变更

- capture-rules / recall-protocol / memory-architecture：新增「技能偏好 / 工具流」记忆（走现成 `kom pref --tool --sec <节>`，零新代码）；recall 命中任务关键词时一句话提示工具流。

## 0.1.7 — 2026-12-20

### 新增

- **会话交接阶段 1（handoff）**：`kom handoff new|check`——`new` 在 `.keep-memory/local/handoff/<YYYY-MM-DD-HHmm>.md` 建七要素模板（任务与目标 / 当前状态 / 在途改动 / 已排除的假设 / 下一步具体动作 / 待拍板 / 权威指针，≤`handoff.maxKB` 默认 2KB），并在接力棒「备注 / 现场状态」写一行指针（旧指针行被替换、旧文件保留；同分钟重复调用追加 `-2` 序号不覆盖）；走写锁 + 写前对账（`--if-ver`），不调模型；`check` 只读校验最新交接的体积 / 敏感词 / 有效期（`handoff.ttlHours` 默认 12h）/ 指针行与死链，通过 0、不通过 1，过期与已读不自动删除；`recall` / `boot` 对新鲜交接注入一行 `HANDOFF <路径>` 指针（不内联正文、计入必读注入，`--verbose` 多给绝对路径与剩余有效期），过期给清理提示；`check` 过期时同样校验指针行；新增配置项 `handoff.ttlHours` / `handoff.maxKB`；`SKILL.md` / `SKILL.en.md` 收尾节补换场询问协议，命令参考 / README / recall 协议 / 设计稿状态同步；新增组 259。
- **recall 放宽「结论 / 踩坑」注入（卡 02）**：近 7 天日志摘要里最近 1 篇日志的「结论 / 踩坑」改为取前 `recall.latestLessonItems` 条（默认 6，单条仍 70 字截断），增量受 `recall.latestLessonKB`（默认 2KB）约束；更早日期每天仍 1 条；有未注入条目时默认可见一行 `# LESSON N 条（…已注入 a 条，另有 b 条未注入，全文按需读原文：log/<日期>.md 或 kom search --scope logs）`（无未注入时分母行仍折叠，`--verbose` 同源展开）；新增配置项 `recall.latestLessonItems` / `recall.latestLessonKB`；`injection` 把可见的 `# LESSON` 分母行归入摘要分区并在摘要全省略时一并收走；recall 协议 / 命令参考 / 帮助同步；更新组 125 / 210，新增组 260。
- **decisions 的「为什么」进开场可见面（卡 03 A+B）**：新增只读解析 `scripts/lib/decisions-read.mjs`（`### 日期 · 标题` 整节、`[已废弃]` 排除、`别名：` 提取；drift 锚点检查复用同一解析）；`recall` / `boot` 在 7 天摘要后输出最近决策 `DECISION <日期> · <标题>` 行（最近 `recall.recentDecisionItems` 条，默认 3、0=关闭，单条标题截 36 字，总增量受 `recall.recentDecisionKB` 默认 1KB 约束；`--verbose` 全量活决策；默认被截断时给一行 `# 决策共 N 条（显示最近 K 条；--verbose 全量或 kom search <关键词>）`；无活决策零输出），`injection` 把 `DECISION` 行与计数行归摘要分区并在摘要全省略时收走；新增写侧 `scripts/lib/decisions-index.mjs`，`kom tidy`（含 `--dry-run` 预演）把 INDEX「按问题找决策」从 decisions 标题 / 别名自动派生刷新（`<!-- kom:decisions-index:start/end -->` 标记，幂等、只改该分区、首次替换手写入口、无决策且无该分区时不加空段）；新增配置项 `recall.recentDecisionItems` / `recall.recentDecisionKB`；recall 协议 / 命令参考 / 帮助 / CHANGELOG 同步；新增组 261，G117 归属表登记 `decisions-read`。

### 修复

- **会话交接 / recall / decisions 代码复审修复**：`decisions-read` 解析按 1–3 级标题收尾，末尾 `## 备注` 等非决策小节不再并进最后一条（避免误判 `[已废弃]` / 误挂别名）；LESSON 与 DECISION 的字节上限计入可见分母行 / 计数行（超限时少注入行而不是超预算）；`handoff check` 对过期交接也校验指针行是否存在；`handoff new` 先算指针行再落盘、接力棒写入失败时回滚交接文件；`HANDOFF` 默认只给相对路径，`--verbose` 才给绝对路径与剩余有效期；`recall` / `boot` 不再输出指针死链 / 已读未清提醒（归 `handoff check`），`handoffPointers` 围栏感知；`kom handoff check` 只加载只读面 `handoff-read.mjs`，校验逻辑从写侧模块拆出；文档阈值改引配置键（`handoff.maxKB` / `handoff.ttlHours` / `recall.latestLesson*` / `recall.recentDecision*`）并扩展组 229 守卫，帮助文本从配置插值；`.keep-memory/decisions.md` 补录本轮取舍、INDEX 设计稿状态同步；`injection` 摘要分类与悬空计数清理、`recall` 注入配额截断共用 helper。

## 0.1.6 — 2026-12-20

### 新增

- **Codex CLI hook 适配器**：`EDITOR_REGISTRY` 的 Codex CLI 行声明 `hook: 'codex'`，`HOOK_TARGETS` 新增 `codex`（写 `~/.codex/hooks.json`，顶层 `hooks`，无需 `enabled`；`SessionStart` 组 `matcher: "startup|resume"` / 处理器 `timeout: 10`，`SessionEnd` `timeout: 3`，处理器写 `type: "command"` 与 `async: false`，Windows 同时写 `commandWindows`）；保留用户已有 hooks 与未知字段，重复安装幂等，卸载只移除 kom 条目；`hook install` 提示需在 Codex 设置 > Hooks 信任并刷新/重启；`boot --entry=codex --format=json` 已纳入入口白名单；宿主支持、命令参考、README 与 `kom hook` 目标清单同步

## 0.1.5 — 2026-12-19

### 新增

- **MiniMax Code 适配器**：按本机 MiniMax Code 桌面端探测补齐编辑器注册与 hooks 适配——`EDITOR_REGISTRY` 新增 `MiniMax Code`（`.minimax`，全局指令入口 `<dataDir>/AGENTS.md`，技能根 `<dataDir>/skills`）；数据根按宿主 `data-dir.js` 口径动态解析（`MINIMAX_DATA_DIR`/`MAVIS_DATA_DIR` → 桌面配置 `localRuntimeDataParentDir` + `.minimax` → `~/.minimax`），`wire` / `hooks` / `doctor` / `console` / `install` / `deploy-inspect` 全部跟随活跃数据根，旧 `~/.minimax` 迁移残留不算未注册；`HOOK_TARGETS` 新增 `minimax`（活跃数据根下 `hooks.json`，顶层自动写 `enabled: true`，`SessionStart` 组 `matcher: "startup|resume"` / timeout 10，`SessionEnd` timeout 3，Windows 写 `commandWindows`，保留用户已有 hooks 与字段）；`hook install/status`、`doctor`、`console` 展示实际生效的数据根与解析来源（`env:*` / `desktop-config:<文件>` / `default`）；旧 `~/.minimax/hooks.json` 或 `AGENTS.md` 残留 kom 配置而活跃数据根缺失时，`hook status` 与 `doctor` 明确报警并提示重装命令（只提示不自动删旧文件）；`doctor` / `usage` / 宿主文档 / 命令参考 / README 同步；新增组 257（`scripts/selftests/groups-bq.mjs`）。

## 0.1.4 — 2026-12-19

### 变更

- **结构分区标题单点（架构整理 A1-1 / A1-2）**：`scripts/lib/markdown.mjs` 新增常用分区标题常量（`SECTION_CURRENT_FOCUS_RE` / `SECTION_NEXT_RE` / `SECTION_NOTES_RE` / `SECTION_DONE_RE` / `SECTION_PENDING_RE` / `SECTION_EXPIRED_NEXT_RE` / `SECTION_EXPERIENCE_RE` / `SECTION_RESIDUE_RE`）与日志分区契约 `LOG_SECTION_RULES` / `LOG_HEADING_ORDER` / `logSectionOf`；`capture` / `drift` / `loops` / `tidy` / `ui` / `memory` / `memory-stats` / `batch` / `recall` / `reflect-read-extra` / `logs` / `log-append` 的标题正则与日志分区表改为引用同一份常量，行为与输出不变；组 190 契约断言同步校验单点常量与 `batch.mjs` 复用。
- **交付白名单单一来源（架构整理 A7-1）**：`scripts/export-release.mjs` 的开发设施兜底检查改为复用 `scripts/lib/deliverable.mjs` 的 `isDevOnlyDeliverable`，不再手抄 dev 文件清单；组 195 扩展校验 `DEV_ONLY_PREFIXES` 每个前缀在 `package.json files` 中被排除，以及 `export-release.mjs` 不再含 dev 清单字面量（`npm pack --dry-run` 保持 0 dev-only）。
- **开场热路径 git 探测合并（架构整理 A4-1 试点）**：`scripts/lib/git.mjs` 的 `gitScene` 把「是否 git 仓库 + 当前分支」两次 `rev-parse` 合并为一次，失败/非仓库/unborn 场景回退独立探测以保持原返回语义；本机同一基准复测 `kom recall` / `kom status` 的 git 子进程均由 7 次降为 6 次，`recall` 中位 233ms → 189.7ms、`status` 269ms → 208.7ms（同机对照 `memver` 62.3ms → 56.4ms，含环境整体约 10% 漂移）。
- **CLI 命令/开关声明源试点（架构整理 A3）**：新增 `scripts/lib/cli-spec.mjs`，把 `focus` / `log` 的选项名、是否带值、所属命令、帮助文案与 usage 帮助段收成单一声明源；`args.mjs` 的 `VALUE_OPTIONS` / `BOOL_FLAGS` / `CMD_SWITCHES` 由声明派生，`usage.mjs` 的 `focus` / `log` 帮助段由声明生成（`kom --help` 输出逐字节不变）；`references/command-reference.md` 保留手写并由组 28 逐开关对账（帮助 / 命令参考 / `kom.mjs` 顶部文档一致），组 70 文档派生对账同步读取声明源。
- **开场热路径 git 探测再压缩（架构整理 A4-2 收尾）**：`recall` / `status` 的 `siblingDigests` 在 `.git` 为目录且无 `.git/worktrees` 时直接跳过 `git worktree list`；`repoId` 对普通仓库 `.git` 目录与 linked worktree 的 `gitdir: .../worktrees/<name>` 直接读文件系统求 common dir，环境变量改写 / 子模块 / 父仓库等形态仍回退 `git rev-parse --git-common-dir`；`recall` 的指针与内联偏好自检共用一次 `loadEditorEntries`。同机相邻前后复测：git 子进程 6 → 4 次，`recall` 中位 261.7 → 208.0ms、`status` 304.3 → 232.3ms（对照 `memver` 71.7 → 68.7ms、空 node 43.9 → 38.2ms）；组 42 增加 linked worktree repoId 一致性与普通仓库免探测断言。验证：`npm run check` 178/178、全量 `npm test` 5394/0（182.8s）、`kom build` + `build --check` 通过（121 交付物 · v0.1.3 · `786d1f38804c`）。
- **状态与账本公共 helper（架构整理 A2）**：新增 `scripts/lib/state.mjs`（`parseJsonOr` / `readJsonStrict` / `readJsonSafe` / `plainObject` / `writeJsonPretty` / `readDismissTimestamp` / `writeDismissTimestamp`），`jsonl.mjs` 补齐 `jsonlByteSize` / `trimJsonlLinesByBytes` / `trimJsonlLinesByCount` / `trimJsonlLineGroups` / `appendJsonlUnique`；`local/reflect` 观测账本（`presented` / `engine` / `misses` / `health` / `scale` / `bloat` / `metrics`）收敛到统一裁剪、去重与坏行处理，判噪/学习表与三个时间戳消音文件共用同一 JSON helper，既有文件名与 JSONL 字段格式不变；新增 `docs/state-files.md` 状态文件清单（含观测账本可删性与恢复依据区分）。组 254 覆盖坏行、并发去重、不可读严格读取与只读降级。
- **`base.mjs` 纯工具叶模块拆分（架构整理 A8）**：新增 `text.mjs` / `date.mjs` / `output.mjs` / `errors.mjs` 四个零/低依赖叶模块；`base.mjs` 保留 66 个既有导出作为兼容 re-export（集合由组 254 冻结），仅保留 hook 输入、写入护栏与标记常量，不再自带已迁出的纯工具实现；`G117` 只读层白名单同步 `reflect-read` / `wrapup` 对 `state` 的依赖边；组 132 的错误分级守卫按新的 `output.mjs` 定义源核对。阶段 3 验证：`npm run check` 184/184、全量 `npm test` 5505/0（166.1s，6 worker）、`kom build` + `build --check` 通过（126 交付物 · v0.1.3 · `9c1ea5c3e4b8`）、`npm pack --dry-run` 131 文件 / 0 dev-only。

- **失败可见性分级与可注入跨平台层（架构整理 A5/A6）**：新增 `scripts/lib/diagnostics.mjs`（`reportCritical` 只在 stderr 输出净化后的单行 critical 失败，`debugDegraded` / `debugSkipped` 仅在 `KOM_DEBUG=1` 留痕）与 `docs/error-visibility.md`（T1 critical / T2 degradable / T3 探测清理三级口径）；`io.writeTextQuiet` 返回成功与否并可选回调，`.kom-lastver.json` / `.kom-writer.json` / `run/<repoId>.json` / 全局登记册活跃刷新等 T1 静默写点失败改为 stderr 可见且主命令按原契约继续，`search` / `loops` / `reflect` / 尽力而为锁跳过等 T2 点统一经 `debugDegraded` / `debugSkipped` 留痕，不机械删 `catch`。新增 `scripts/lib/platform.mjs`：`processStartMs(pid, deps)`（Linux `/proc`、Windows PowerShell FileTime、POSIX `ps` 均可注入）、`lowerPath`、`linkType`、`linkRepairCommand`、`openTarget`，`lock` / `memory` / `learned` / `project` / `registry-read` / `repair` / `sync` / `host-write` / `install` / `deploy-inspect` / `console` / `ui` 的平台探测与命令分支收敛到该单点，宿主协议与 10 个 hook 目标不变。自测夹具新增 `skip` / `skipIf` 与跳过理由汇总（`stats.skipped` / `skipReasons`），组 109 悬空 junction `accessSync`、组 171 dsh PowerShell 前缀、组 26 修复命令、组 240/235 目录名依赖改为显式平台标注/路径替换，目录符号链接类型统一走平台分支；`G117` 补登记 `search → diagnostics` 与 `registry-read → platform`，`G120` 改查平台 helper。新增 `docs/cross-platform-test-baseline.md` 与组 255/256（`scripts/selftests/groups-bp.mjs`）覆盖可见性分级、平台注入计算与 OS 标注。阶段 4 验证：`npm run check` 187/187、全量 `npm test` 5536/0（181.3s，6 worker）、`kom build` + `build --check` 通过（128 交付物 · v0.1.3 · `5eaf15d15ed5`）、`npm pack --dry-run` 133 文件 / 0 dev-only。

## 0.1.3 — 2026-12-19

### 新增

- **发版机器流程（release-prep + 自动 GitHub Release）**：把发版时最容易漏的两步从「靠自觉」改成机器执行。
  - `scripts/release-prep.mjs <version>`（`--dry-run` 预演 / `--note` / `--skip-quality`）：一次完成三处版本号（`package.json` / `SKILL.md` / `SKILL.en.md`）、`CHANGELOG` 的 `[未发布]` 并入新版本段并留新的空 `[未发布]`、`README.md` / `README.en.md` 里钉死的安装 tag 同步到 `vX.Y.Z`、质量闸记分（`quality-record --force`）；校验不通过（低版本、空 `[未发布]`、三处版本不一致）不写盘。开发仓下不进安装包（`DEV_ONLY_PREFIXES` 与组 195 同步）。
  - 导出时 `export-release.mjs` 的 README 变换再兜一层 tag 同步；新增发布仓工作流 `docs/release/release.yml`（导出到 `.github/workflows/release.yml`）：push `v*` tag 时读 `CHANGELOG.md` 对应版本段作 notes，创建或更新 GitHub Release 并设为 Latest，不再需要手动补 Releases 页。
  - 新增组 246 覆盖 release-prep 预演 / 实跑 / 拒收、`release.yml` 关键指令与导出接线；发版流程文档 `docs/release/README.md` 同步（128 文件）。
- **开场治理提示与待反思可见（kom-optimization 卡 03）**：`recall` / `boot` 在任一超线项（接力棒超预算 / 决策库超预警 / 单日或总量日志超限 / 待反思）存在时默认输出一行 `# 治理：<优先级前 2 项> → kom tidy --dry-run`（总增量 ≤120B），未超线零输出；`reflectReminder` 命中时以 `# 待反思：…`（带 `kom reflect` 指路）进入默认可见层，只提示不自动执行或应用；读路径保持只读。
  - 新增组 248（`scripts/selftests/groups-bm.mjs`）覆盖治理行优先级/字节上限/未超线零输出/日志总量轴/待反思默认可见/共享记忆逐字节不变；同步 `references/command-reference.md`、`references/recall-protocol.md`、`README*`，更新组 236 折叠清单断言。
- **单条日志超长写入警告（kom-optimization 卡 04）**：新增项目配置 `budget.logEntryWarnKB`（默认 2KB）；`kom log`（含 `--note` / `--open` 与 `--focus` 路径）写入时单条正文 UTF-8 字节超阈值输出一条拆分警告（过程留 log、结论/取舍进 decisions），不拒写、退出码仍为 0；阈值由 `config.defaults.json` 单点提供、项目可覆盖。
  - 新增组 249（`scripts/selftests/groups-bm.mjs`）覆盖配置项可见/默认值/四入口超限只警告不拒写/未超阈值与调高阈值不误报；同步 `references/command-reference.md`、组 78 参数数量断言。
- **无 SessionEnd 宿主收尾兜底可见性（kom-optimization 卡 06）**：`kom doctor --hooks` 检测到配置了 `sessionEnd: false` 的宿主（Trae / Trae CN / DSH 等）时点名并提示「散场取证不可用 → 收尾手动 `kom capture`」，无此类宿主时零输出；`kom hook status` 既有逐宿主提示与汇总行不变。
  - 核实 `pendingNote` / `unclosedNote` 只读 `local/pending/` 已有证据（未装钩子或无 SessionEnd 不会凭空产生 pending 证据），结论写入 `references/host-support.md`「无 SessionEnd 宿主与收尾兜底」；同步 `README*` 宿主表与 `references/command-reference.md`。
  - 新增组 250（`scripts/selftests/groups-bm.mjs`）覆盖有/无无 SessionEnd 宿主、手动 capture 指路、`hook status` 零回归与文档结论。
  - 验证：`npm run check` 175/175；新增组 248–250 共 60/0；全量 `npm test` 5148/0（222.1 s，6 worker）。
- **首次走查文档（kom-optimization 卡 07）**：新增随安装包发布的 `references/quickstart.md`，覆盖安装 → `init --global` → 项目 `init` → `recall` → 记一条偏好（`pref` + 批准）→ `log --focus` 收尾 → `search` 验证，逐步给命令与预期输出要点；`SKILL.md` / `SKILL.en.md` 与 `README*` 按需文档区给出链接，`kom build` 收录（120 交付物）。
- **召回质量外部可复现说明（kom-optimization 卡 09）**：`docs/quality/README.md` 新增「外部可复现验证（自有语料）」，给出克隆开发仓 → `scripts/bench-convert.mjs` 转语料 → `kom bench --from` 读 R@5 / MRR@5 / negFp 的完整步骤；写明 `bench` 不随安装包、paraphrase-28 是种子集、R@5 0/20 只表示语义缺口不单独构成向量立项依据；`README.md` / `README.en.md` 同步说明，不建公开 benchmark、不承诺持续维护、不改 bench 的 dev-only 策略。
- **语义召回离线评测实验台（kom-optimization 卡 01）**：新增仅开发仓脚本 `scripts/semantic-bench.mjs`，复用 `bench` 的 JSONL 语料格式、隔离沙箱与评分口径（R@5 / MRR@5 / negFp），在同一语料上对照三类信号——`base`（现有词面引擎，与 `kom bench --from` 同口径）、`ngram`（确定性字符 bigram 覆盖候选，`--enhance none` 可关）、`embed`（`--embed-cmd` 外部命令协议：stdin 文本 → stdout JSON 向量 + 余弦阈值；不提供时零外部进程、零网络，不内置模型或密钥）。支持 `--control` 把正例 `q` 换成 `anchor`（paraphrase-28 基线 R@5 1.000 / MRR@5 0.975）、`--json` / `--verbose`；校验错误带行号，负例占比 <20% 直接失败，不写真实记忆层，不接运行时 `search`。
  - `scripts/lib/bench.mjs` 抽出 `prepareBenchSandbox` 共用沙箱；`scripts/lib/deliverable.mjs` 的 `DEV_ONLY_PREFIXES` 与组 195 登记排除，新脚本不进 `dist/skill`；新增组 252（`scripts/selftests/groups-bn.mjs`）覆盖同口径、开关、控制跑、默认 search 不变、校验、embed 协议与非法输出。
  - 验证：`npm run check` 177/177；定向组 99/100/128/195/252 共 139/0；全量 `npm test` 5255/0（243.0 s，6 worker）；`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · `aa08f9221870`）。
- **语义召回基线对照与判据结论（kom-optimization 卡 02）**：新增 `docs/quality/semantic-recall-baseline-2026-12-19.md`，用卡 01 实验台对 paraphrase-28 与真实漏检账本出对照报告。主读数（20 正 / 8 负）：`base` R@5 0/20 = 0.0% · MRR@5 0.000 · negFp 0.0%；`ngram` R@5 5/20 = 25.0% · MRR@5 0.250 · negFp 12.5%（命中 m-01..m-05、误伤 n-04，纯换说法题仍全零命中）；`embed` 未运行（未提供 `--embed-cmd` 外部嵌入命令，脚本不内置模型/密钥、默认零外部进程/零网络，协议由组 252 fixture 验证）；控制跑 `base` R@5 1.000 / MRR@5 0.975 / negFp 0.0% 与既有基线一致。
  - 真实漏检账本：检查本机登记 7 个项目的 `.keep-memory/local/reflect/misses.jsonl`，当前均不存在（0 条自动样本；历史归档仅 1 条待裁决）。三条重开条件逐条判定——语义型漏检 ≥20 例不满足（0 条）、paraphrase R@5 <70% 满足（0/20，种子集口径内）、glossary 扩展补救率 <30% 不满足（无真实漏检样本，无数据）；**结论：维持向量冻结，运行时 `search` 零变化**，派生缓存边界（只落 `.keep-memory/local/`、不入库、默认关闭、Markdown 唯一事实源）仅重申、本轮不实现，既有重开条件文本未改。
  - `docs/quality/README.md` 补报告链接与摘要；`.keep-memory/decisions.md` 新增 2026-12-19 结论条；新增组 253（`scripts/selftests/groups-bn.mjs`）守卫报告关键内容、结论与链接。
  - 验证：`npm run check` 177/177；定向组 252/253 共 49/0；全量 `npm test` 5285/0（236.4 s，6 worker）；`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · `aa08f9221870`）。

### 变更

- **收尾写入触发全量机械瘦身（kom-optimization 卡 05）**：`kom log`（含 `--note` / `--open`；带 `--focus` 时由焦点写入路径统一执行一次）/ `kom focus` 写入成功后，在已持有的写锁与写前对账内自动执行全部机械、只搬不删的瘦身轴——过期快照与完成态勾行、意图到期、现场条目、桩降级、头部叙事、`[已废弃]` 决策轮转、日志单日裁剪与按月合并、接力棒硬预算；零变化不输出，有变化回显一行汇总（条数 + 去向，快照/完成态部分沿既有措辞），连续第二次写入幂等；`--keep-old` 刚留下的快照不随同一次写入转存；失败不回滚主写入、错误可见。`recall` / `boot` 保持只读，`SessionEnd` 仍只做 `capture` 取证；显式 `kom tidy` 既有契约不变（缺省落盘、`--dry-run` 只预演）。此项取代 kom-usage-review spec「写入时只做快照/完成态两类，其余轴只在显式 `kom tidy` 触发」的旧口径。
  - 抽离 `scripts/lib/log-append.mjs`（`appendLog` / `LOG_HEADINGS` / `LOG_SKELETON` 从 loops 迁出，loops 仍 re-export）避免 loops ↔ tidy 循环依赖；`scripts/lib/tidy.mjs` 新增 `tidyOnWrite` / `summarizeWriteTidy`，`tidyLoops` 增加 `protect` / `label` / `writer` 选项；普通 `log` 若机械瘦身实际改过接力棒，写后分片一并续写（未改不续写，不喂平对账分片）；普通 `log` 发现接力棒分片读后被外部改过时跳过全部棒轴（决策 / 日志轴照跑），不吞外部改动；`focus` / `log --focus` 回显的 MEMVER 为瘦身后最终态；收尾判据在瘦身前判定，不被头部叙事转存补出的条目掩盖。
  - 同步 `SKILL.md` / `SKILL.en.md`（仍 ≤8KB）、`references/command-reference.md`、`references/recall-protocol.md`、`references/memory-hygiene.md`；新增组 247（`scripts/selftests/groups-bl.mjs`）并更新 `scripts/selftest-groups.mjs`。
  - 验证：`npm run check` 174/174；新增组 247 79/0；全量 `npm test` 5087/0（214.3 s，6 worker）；`kom build` + `build --check` 通过（119 交付物 · v0.1.2 · 72d3b721cda0）。
- **上手入口重排与渐进披露（kom-optimization 卡 08）**：`SKILL.md` / `SKILL.en.md` 主体收敛为首次加载自检 / 何时使用 / 按需加载表 / 三个时刻 / 输出标准 / 铁律 / 五个高频命令（仍 ≤8KB）；批次模式、双通道与分层、参数、harvest 压成「进阶（按需）」一行指针，正文留在对应 `references/` 文档；`README.md` / `README.en.md` 首屏重排为「为什么用它 → 最小默认路径（安装 + 三步启用）→ 首次走查 → 按需文档」，目录后移，完整命令速查与文档清单保留并补 quickstart；中英章节结构对齐。
  - 更新组 104 主分区断言、组 251 覆盖入口/README 顺序与 quickstart 链接；验证 `npm run check` 175/175、组 251 86/0、全量 `npm test` 5234/0（253.1 s，6 worker）、`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · 58dca3c9b1d9）。

### 修复

- **复审缺陷修复（B1–B6，详见 `.scratch/review-defect-remediation/spec.md`）**：
  - B1 结论条目计数走结构单点：`wrapup.countLessonItems` 改用 `markdown.mjs` 的 `fenceStates` / `sectionTitle` / `ITEM_LINE_RE`，修掉 `~~~` 围栏含 ```` ``` ```` 行时的翻转错误与围栏内伪条目误计，并计入有序写法（`1. `）；`lessonGap` / `lessonStats` 随之纠正。
  - B2 `kom forget --dir` 与 `--path` 支持同用：名称按 `--dir`、路径筛选取 `--path`（此前入口直接拒绝且注释与实现不一致）；未命中文案区分单用与同用；同步命令文档。
  - B3 `capture` 当前焦点改走 `markdown.firstOpenItem`（支持有序写法）；`firstOpenItem` 与 `capture.sectionLines` 接入 `fenceStates`，围栏内伪标题不再切入分区。
  - B4 `status` 摘要与渲染共用状态文案常量（含 `prefs.mjs` 的待审偏好/代批标记前缀），并对摘要做 10 行硬上限（含「完整仪表」尾行），改一条文案不再静默失配、超长时不再溢出。
  - B5 删除 `global-tidy.mjs` 重复声明 `const ap`（外层死变量）。
  - B6 `package.json` 的 `files` 改为显式白名单 + 负向模式排除全部 `DEV_ONLY_PREFIXES` 设施（`npm pack --dry-run` 由 219 文件 / 93 个 dev-only 收敛为 125 文件 / 0）；自测组 195 增加白名单守卫（排除 dev 设施、覆盖全部运行时交付物）。
  - 自测：组 210 补 B1 用例、组 213 补 B2 同用用例、组 96 补 B3 有序焦点用例、组 231 补 B4 硬上限用例、组 195 补 B6 白名单守卫；验证：`npm run check` 177/177、定向组 96/117/122/195/210/213/231 全绿、全量 `npm test` 5332/0（168.5 s，6 worker）、`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · 1962715920c2）。

## 0.1.2 — 2026-12-19

### 新增

- **偏好审批加固：撤销、代批可见行、代批门槛（卡 21–23）**：对话内确认通道让代理能替用户按「同意」，补上记账、撤销、可见与门槛四件。
  - `kom pref --revoke <编号>`：撤销一条已批准的全局偏好。仅交互终端（非交互 / agent 调用被拒，不开代撤通道）；条目写进全局文件时不带编号，按批准回执里的整行哈希在目标文件定位并删除该行，同时追加撤销回执（全局层 `pref-revocations.jsonl`）。没有回执（旧版本批准的条目）、已撤销过、条目已被手工改动三种情况各给明确报错且不动盘。
  - 近 7 天的对话确认代批在 `recall` 与 `status` 各提示一行（条数、编号、首行、时间、来源项目），不进默认折叠；已撤销、超期或条目已不在文件里的不提示；状态摘要仍 ≤10 行。全局指针块写明：recall / status 里的「待审全局偏好」「对话确认代批」两行必须原样转给用户。
  - 代批门槛（只卡 `--confirm` 这条路，终端口令不受限）：正文不超过 200 字，且不含 URL / 管道执行 / 反引号里的命令片段（以已知命令开头、带 shell 连接符或脚本路径才算命令，`isXxx`、`feat(scope): 说明` 这类命名与格式约定照常代批）。指针块与采集规则写明什么算确认：用户对复述的条目明确同意才算，没问过或只回「嗯」不算。
  - 批准回执新增 `claim`（条目正文）；对已批准过的编号重复 `--approve` 时说明「已批准过」并给撤销命令，不再报成「待审队列不存在编号」。
  - 同步 `references/capture-rules.md`、`references/command-reference.md`、`README*`、`kom --help`；新增组 242（`scripts/selftests/groups-bj.mjs`），更新组 232 的指针块断言。
  - 记账：`.keep-memory/decisions.md` 把 2026-11-25 S1「全局偏好批准不由 agent 自证」标为部分废弃并回引。
  - 验证：`npm run check` 170/170；新增组 237–242 共 142/0（其中组 242 37/0）；全量 `npm test` 4900/0（190.1 s，6 worker）；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **提示面三小项（UG-12）**：`recall` 与 `boot` 开场头部声明完整可执行命令 `# kom 命令：node "<当前入口真实路径>"`（真实路径经 `realpath` 归一化，其余提示行仍用 `kom` 简写），照抄即可运行；新增行计入注入预算计量，压缩规则不变。
  - `kom hook status` 末尾固定输出汇总行：发现的宿主数、开场已装 / 未装 / 失效、散场已装 / 未装；数字与逐事件行同源，退出码契约不变（任一失效仍退出 1）。
  - 当前项目有记忆层但未登记到全局 `projects.md` 时，`recall` 与 `status` 摘要各点名一行并给 `kom init` 补登记出口；已登记项目不输出。
  - `scripts/lib/registry-read.mjs` 新增 `projectRegistered()`；同步依赖白名单（recall → registry-read）、`references/command-reference.md`；新增组 235（`scripts/selftests/groups-bh.mjs`）覆盖命令声明、三种钩子状态汇总与未登记/已登记正反例。
  - 验证：`npm run check` 168/168；定向组 117 / 122 / 235 共 31/0；全量 `npm test` 4723/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **体检重复发现与 ZCode 去重（UG-11）**：ZCode 登记为原生读通用技能根（`skillsViaAgents`），`install --link` 不再往 `~/.zcode/skills` 建链接，技能只落 `~/.agents/skills`；非原生宿主行为不变。
  - `scripts/lib/deploy-inspect.mjs` 新增 `redundantHostSkillLinks()` 单点：原生读通用根宿主的宿主根链接与通用根解析到同一本体即判冗余；`doctor` 报「冗余技能链接」并给修复命令 `kom install --repair --yes`。
  - `install --repair` / `doctor --fix` 计划加入 `prune` 动作：预演只报告「将移除冗余链接」，`--yes` 后仅拆链接、通用根本体不动，走既有确认门不自动删。
  - 更新既有组 203（未接入点改用非原生宿主 `.qoder`）；新增组 234（`scripts/selftests/groups-bg.mjs`）覆盖 ZCode 无宿主根链接、Claude 行为不变、doctor 报冗余与 repair 预演/确认门；同步 `references/host-support.md`（ZCode 节）与 `references/command-reference.md`。
  - 真机 ZCode 新会话技能列表只出现一条待用户点头验收；沙箱断言与全量自测已覆盖。
  - 验证：`npm run check` 167/167；定向组 203 / 234 共 33/0；全量 `npm test` 4705/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **安装防降级（UG-10）**：自举（`npx` 引导器 `scripts/cli.mjs` / `kom setup` 写稳定落点）与安装（`install --link` 的拷贝型宿主）覆盖目标前比较双方版本（`SKILL.md` frontmatter `metadata.version` 优先，回退 `package.json`）：目标版本高于当前来源时拒绝覆盖、退出码非 0 并点名两边版本，目标逐字节不变；显式 `--force` 才继续回退。目标为低版本或同版本照常覆盖，行为不变。
  - `scripts/lib/deliverable.mjs` 新增 `skillVersionOf` / `parseSemver` / `compareSemver`，`copyDeliverablesAtomically` 在所有权检查后加防降级守卫；`setup` / `install --link` / `cli.mjs` 透传 `--force`，构建、控制台应用与部署修复（已带确认门）保持原覆盖行为不受影响。
  - `doctor` 从开发仓入口运行时比对稳定副本与当前入口版本，稳定副本落后即列为问题并指明两边版本（同版本或更高不报）。
  - 同步 `references/host-support.md`（新增「安装版本防降级」）、`references/command-reference.md`、`README*`、`kom --help`；新增组 233（`scripts/selftests/groups-bf.mjs`）。
  - 验证：`npm run check` 166/166；定向组 220 / 233 共 54/0；全量 `npm test` 4688/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **全局偏好对话内确认通道（UG-09）**：`kom pref --approve <编号> --confirm "<用户确认原话>"` 可在非交互终端代为批准待审偏好——代理向用户复述待审条目并取得明确确认后带原话代批；确认原话为空或短于 2 个字拒收，`--confirm` 未配合 `--approve` 拒收；不带 `--confirm` 的非交互调用仍按原提示拒绝，交互终端输入口令批准路径行为不变。
  - 批准回执新增 `method`（`terminal` / `chat-confirm`）与 `confirmQuote`（确认原话），连同既有 `approvedAt` / `sourceProject` / `host` / `hash` 一并留痕；新增只读 `kom pref --approvals` 列出已批准记录及确认原话（旧回执显示「（无）」）。
  - `recall` / `boot` 与 `kom status` 缺省摘要显示待审队列条数、编号与首行（超过 5 条折叠，空队列不输出）；状态摘要仍保持 ≤10 行。
  - 全局指针块（`scripts/lib/wire.mjs`）补流程句：识别到跨项目偏好 → `kom pref` 入待审队列 → 向用户复述条目并请求确认 → 确认后带原话代批；重跑 `kom wire` 幂等。同步 `SKILL.md` / `SKILL.en.md`（各 ≤8KB）、`references/capture-rules.md`、`references/command-reference.md`、`README*`、`kom --help`。
  - 新增组 232（`scripts/selftests/groups-be.mjs`）；更新组 151 旧断言以反映新通道与交互回执方式。
  - 验证：`npm run check` 165/165；定向组 229 / 230 / 232 共 77/0、组 151 / 180 / 232 共 61/0；全量 `npm test` 4666/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **写入时转存过期快照与完成态勾行（UG-03）**：`kom focus`、`kom log --focus` 成功写入接力棒后，在同一次已持有的写锁内把超过 `tidy.days` 的换防快照与完成态勾行转进 `open-loops-archive.md`（只搬不删）；含待验收 / 待拍板的活环留单行「待跟进」桩；回显一行转存结果（转出条数、分类、去向），零转存时不输出。
  - 复用接力棒机械转存引擎（新增 `scripts/lib/loops-rotate.mjs`，显式 `kom tidy` 与写入时共用同一扫描/归档逻辑）；写入时只走快照轴与完成态轴，意图到期、现场条目、桩降级、头部叙事、硬预算、决策轮转、日志裁剪与合并仍只由显式 `kom tidy` 执行；`recall` / `boot` 保持只读不写任何文件。
  - 不重复取锁、不做并行对撞阻断；转存失败只告警（主写入已落盘不回滚），下次写入或 `kom tidy` 按归档待定标记重试不重复（即使源文件在重试前已再次刷新）；回显的 MEMVER 是转存后的最终态。
  - 验证：`npm run check` 159/159；定向 16 组 370/0；全量 `npm test` 4549/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

### 变更

- **防降级护栏补口：修复通道不绕过、同版覆盖先说明（卡 19）**：`install --repair` 不再硬编码强制覆盖——安装点版本比来源新时（目录重拷、链接改指 / 改拷贝都算）预演标「会降级」，`--yes` 落盘时跳过该项，加 `--force` 才回退；差异说明带双方版本。同版本但内容不同的覆盖（`kom setup` / `npx` 引导自举 / `install --link` 拷贝型宿主 / `repair` 重拷）在覆盖前打印一行差异说明，`--dry-run` 同样显示：版本号分不出先后（未发布修复不升版），把差异摆到明处、不拦。控制台修复计划的 `dir-copy` 预览显示来源与目标版本（降级覆盖、同版本内容不同都标出）；`kom build` 重建 dist 仍强制。安装回执按用户决定不做。
  - `scripts/lib/deliverable.mjs` 新增 `manifestDiff` / `compareSkillCopies` / `sameVersionNotice`（护栏、修复预演与同版提示共用一份口径），`copyDeliverablesAtomically` 改用 `compareSkillCopies`；`scripts/lib/repair.mjs` 的 `analyzePoint` 判定降级、`planRepair` 记 `downgradeForce`、`applyRepair` 跳过未授权的降级项；`scripts/lib/install.mjs`、`scripts/cli.mjs`、`scripts/lib/console.mjs` 接入提示。
  - 同步 `references/command-reference.md`、`README*`、`kom --help`；新增组 241 覆盖同版提示（`setup` 预演 / 实做、`cli` 自举、`install --link` 预演 / 实做）、低版本不打同版说明、repair 的目录重拷与链接改指两类降级（预演 / 跳过 / `--force`）、控制台预览版本行。
  - 验证：`npm run check` 170/170；新增组 241 37/0；全量 `npm test` 4900/0（190.1 s，6 worker）。
- **普通 log 写前对账收窄到当日日志（卡 24）**：不带 `--focus` 的 `log`（含 `--note` / `--open`）只往当日日志追加、不碰接力棒，缺省对账改为只比对当日日志分片——收尾前直接编辑决策文件后 `log --note` 不再被拒；当日日志读后被改过仍拒写。读时当日日志还不存在的「当天第一条」放行；跨午夜后读侧记录里没有新一天的分片，那一条回退整层对账。写后只续写本次改写的分片，没碰的文件沿用读时的记录——接力棒读后被改过时，先 `log --note` 放行不会把紧接着的 `log --focus` 一并放行。拒写文案补一条出路：自己直接编辑过记忆文件（没有别的会话在写）跑 `kom memver` 认下现状即可，一行输出、不必重读。
  - `noteVer` 的分片目标增出当日日志 `log/<今天>.md`，读时不存在记 `absent`；`focus` / `log` 带 `wrote` 按改写范围续写，批次 / 发布 / 瘦身 / 参数写入仍整层；`assertVersionForTarget` 识别 `absent`。
  - 同步 `references/recall-protocol.md`、`references/command-reference.md`、`references/memory-architecture.md`、`SKILL.md` / `SKILL.en.md`、`README*`；新增组 237；更新组 228 的两处旧断言（分片键含当日日志、不带 `--focus` 的 `log` 移出整层清单），以及组 17 / 200 的三处——原先用「直改接力棒后纯 `log` 被拒」表达对账，现改为改写接力棒的写入（`--focus`）或当日日志过期时才拒。
  - 验证：`npm run check` 170/170；新增组 237 23/0；全量 `npm test` 4900/0（190.1 s，6 worker）。
- **开场输出分层（UG-13）**：`kom recall`（`kom boot` 同源）缺省只输出数据层（全局偏好路径、导航文件、接力棒或摘要、近 1 日志、七日摘要、现场、指纹、注入量）与行动层（指针死链、内联偏好过期、写保护 / 并行 / 分支提示、未收尾点名、批次半状态、现场纪律）；观测 / 教学类行（反思摘要与提醒、LESSON 分母说明、检索与收尾教学行、关联层 RELATED 与越界声明、跨工作区在场、规模画像）折叠成一行 `# 观测/教学类 N 行已折叠（--verbose 展开）`。新增 `recall --verbose` / `boot --verbose` 全量展开，展开输出与分层前逐字一致；焦点、当前日志有效尾部与代码围栏不截断，注入预算压缩顺序与不变量不变。
  - `scripts/lib/recall.mjs` 在渲染输出上标记观测/教学类行，`cmdRecall` 按 `--verbose` 决定展开或折叠计数；`scripts/lib/args.mjs` 为 `recall` / `boot` 注册 `--verbose`，`scripts/kom.mjs` 把解析参数交给 `cmdRecall`，`scripts/lib/boot.mjs` 透传开关；`references/recall-protocol.md`、`references/command-reference.md`、`scripts/lib/usage.mjs`、`SKILL.md` / `SKILL.en.md`（各 ≤8KB）与 `README.md` / `README.en.md` 同步口径；按仓库版本规则记入 `[未发布]`，不升版本。
  - 既有自测中检查观测 / 教学类行的 `recall` 断言改为 `--verbose`（原 `RT-1` 超预算保留关联层用例同改 `boot --verbose`）；新增组 236（`scripts/selftests/groups-bi.mjs`）覆盖默认折叠与行动层可见、`--verbose` 展开与计数一致、boot 同源、焦点保留与开关适用性。
  - 验证：`npm run check` 169/169；定向组 236 32/0；全量 `npm test` 4755/0（168.5 s，6 worker）；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **状态输出分层（UG-08）**：`kom status` 缺省只输出 ≤10 行健康摘要——全局与项目两层位置 / 文件齐备 / MEMVER、接力棒体积与「下一步」拆分（`下一步：真待办 N / 历史快照 M`）、最近日志，再按优先级取前几条待处理项（最多补到 10 行）并附 `完整仪表：kom status --metrics`；`--metrics` 输出原有全部仪表行（开场注入量、复用信号四层、观测健康、会话收尾率、eval、别名覆盖、规模观测等，逐行口径不变），`--cross` 仍输出全量并附跨项目段；退出码契约不变，`doctor` 不受影响。
  - `scripts/lib/memory-stats.mjs` 的 `loopsStats` 增出 `nextReal` / `nextSnapshots`（复用 `markdown.mjs` 的 `isSnapshotLine` 单点）；`scripts/lib/args.mjs` 为 `status` 注册 `--metrics`；`scripts/lib/recall.mjs` 保留 `renderStatus` 全量渲染并在命令层按开关分流，摘要解析复用同一份渲染文本，避免两套统计口径。
  - 同步 `references/command-reference.md`、`scripts/lib/usage.mjs` 帮助、`SKILL.md` / `SKILL.en.md`（各 ≤8KB）；既有自测里断言原仪表行的 `status` 调用改为 `status --metrics`，新增组 231（`scripts/selftests/groups-bd.mjs`）覆盖 ≤10 行、真待办/快照拆分、`--metrics` 全部仪表与口径、退出码一致与 `doctor` 不受影响。
  - 验证：`npm run check` 164/164；定向组 229 / 231 共 72/0；全量 `npm test` 4633/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **技能入口瘦身 + 项目指令块按需检索（UG-07）**：`SKILL.md`（7.7KB）与 `SKILL.en.md`（8.0KB）压到 8KB 以内，保留首次加载自检、触发时机、按需加载表、三个时刻、输出标准、铁律、参数指针等章节；整段命令清单归 `references/command-reference.md`，入口脚本节只留 `recall` / `search` / `focus` / `log` / `init` 五个高频命令，中英章节与代码块保持对齐。
  - 项目指针块（`scripts/lib/wire.mjs`）改为「涉及代码风格或架构取舍时先检索，再按需读对应条目（conventions / decisions）」，不再点名通读；重跑 `kom init` 可更新旧块并幂等，块外用户内容保留；本仓 `AGENTS.md` 指针行同步。
  - 更新既有组 70 / 104 的命令面断言（入口只校五个高频命令，全量命令仍由 README / command-reference 对账）、组 102 体积预算改 ≤8KB；新增组 230（`scripts/selftests/groups-bc.mjs`）覆盖体积、脚本节、指针块更新与幂等。
  - 验证：`npm run check` 163/163；定向 7 组 131/0；全量 `npm test` 4594/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **换防三态：手工换焦点时旧焦点默认进当日日志「换防」区（UG-02）**：`kom focus`、`kom log --focus` 取代旧焦点时，默认把旧焦点带时间与「被新焦点取代」标记写进当日 log 新增的「换防」区，不再堆进「下一步」；连续换焦点十次「下一步」条数不增长。
  - 旧焦点确实没做完用 `--keep-old`：以换防快照形态（`（接自焦点 日期）`）留在「下一步」，沿用既有判重与 `tidy` 到期语义；旧焦点已完成用 `--done`（或把旧焦点勾成完成态）转入当日 log「完成」区，不进「下一步」。两开关互斥，且只作用于被取代的旧焦点（`log --focus` 没带 `--focus` 时拒收）。批次 `start` / `done` / `close` 内部流转不变。
  - 日志骨架与分区顺序改为 完成 → 换防 → 结论 / 踩坑 → 未竟；开场七日摘要只摘「完成」「结论 / 踩坑」，不摘「换防」。
  - 同步模板（`open-loops.md`、`log/_template.md`）、技能入口（`SKILL.md` / `SKILL.en.md`）、采集规则、命令参考、瘦身说明与 `kom --help`；按仓库版本规则记入 `[未发布]`，不升版本号。
  - 验证：`npm run check` 157/157；定向 8 组 513/0；全量 `npm test` 4510/0；`kom build` + `build --check` 通过；Lovebird 接力棒副本按新默认连写三次，`下一步` 50 行 / 接自焦点 40 条前后不变，旧焦点全部进当日 log「换防」。
- **换防快照判定收敛为单点（预重构）**：`（接自焦点 YYYY-MM-DD）` 的识别、取换防日期、剥前缀原先在 `loops` / `tidy` / `batch` / `drift` 各有一份正则副本；后续写入时自动转存、摘要排序与换防三态都要改这套判定，先收敛到单点，避免四处口径分叉。
  - 单点落在 `scripts/lib/markdown.mjs` 结构契约层：`isSnapshot` / `snapshotDate` / `stripSnapshotPrefix` / `snapshotPrefix`（与 `doneState` 同层，读侧 `drift` 不必反向依赖写侧）；接力棒写侧（`loops`）、机械瘦身（`tidy`）、批次水位解析（`batch`）、漂移检查（`drift`）全部改为引用，分散的 `SNAPSHOT_PREFIX_RE` / `SNAPSHOT_DATE_RE` 等副本删除。
  - 兼容性：`setFocus` 写入的规范快照上命令输出、落盘文件、退出码逐字节不变，快照写入形制不变；原四处副本对非规范手写前缀的接受面本就不一，现统一按 `loops` 的宽松口径（可叠多层、括号内任意备注）。依赖白名单无新增边（四个消费方本就依赖 `markdown.mjs`，组 117 / 222 通过）。
  - 验证：`npm run check` 156/156；定向 9 组 322/0；全量自测 4455/0（与开工前基线一致）。
- **版本流程改为 Keep a Changelog 未发布段**：不再每次改动都升 patch；每条改动在同批写进 `[未发布]`，按 `新增` → `变更` → `修复` 固定顺序归类，发版时才并入版本段；已发布版本只读，未获用户许可不升版本。原 `0.1.2` 改动收回为未发布，版本号维持 `0.1.1`。
- **版本升级规则从 `SKILL.md` 迁到仓库 `AGENTS.md`**：该规则只约束本仓库的开发与发版，不随技能发布；`SKILL.md` / `SKILL.en.md` 删除对应段，自测组 102 改校 `AGENTS.md`、组 104 不再要求英文入口保留该分区。

### 修复

- **本轮复审修正（kom-optimization 卡 01–09）**：
  - 发版 tag 同步补齐 `references/quickstart.md`：`scripts/release-prep.mjs` 的钉死 tag 同步清单从 README×2 扩为 README×2 + quickstart，`scripts/export-release.mjs` 导出时对 quickstart 也兜底同步当前版本；组 102 V8 守卫与组 246 夹具/断言同步覆盖 quickstart，避免下次发版后首次走查仍教人装旧版。
  - 召回实验台去重：`scripts/lib/bench.mjs` 导出 `sortKeys` / `queryOfCase` / `searchCases` / `scoreRows`，`scripts/semantic-bench.mjs` 删除同形副本并复用同一套词面基线与评分口径；删除 `NEG_MIN_SHARE` / `TOP_K` 旧别名，常量统一为 `BENCH_NEG_MIN_SHARE` / `BENCH_TOP_K`。
  - 开场治理提示与实际 tidy 能力对齐：`scripts/lib/logs.mjs` 抽出 `planDailyTrim`（与 `tidy` 的 `trimDailyLog` 共用同一份单日裁剪计划），`recall.mjs` 的日志超限判定改为「单日存在可搬条目或存在可合并日报」，不再对仅结论分区超限、近期日志超总量误报 `日志超限 → kom tidy --dry-run`；`blockMovesWhole` 收敛到 `markdown.mjs`。
  - 待反思与治理行拆分：`待反思` 不再混入 `# 治理：` 的 tidy 指路；默认输出短提示 `# 待反思：有信号或到期 · kom reflect`，与治理行合计增量 ≤120B，完整提醒仅在 `--verbose` 展开；组 248 补并存字节上限与误报反例，组 236 同步；`references/command-reference.md`、`references/recall-protocol.md`、spec 卡 03/05 口径同步。
  - 验证：`npm run check` 177/177；定向组 102/117/222/246/248/252/253 共 171/0、236/243/247/248 共 168/0、组 144 12/0；全量 `npm test` 5299/0（228.5 s，6 worker）；`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · `83e3eb29d31f`）。
- **README 安装示例 tag 同步当前版本**：`README.md` / `README.en.md` 的 `npx -y github:...#v0.1.0` 与 `npx skills add ...@v0.1.0` 共 8 处改为 `v0.1.2`（此前 0.1.1 发布时漏改，首页一直教人装旧版）；组 102 新增 V8 守卫：README 钉死的 tag 与 `SKILL.md` 版本不一致即红。
- **单日日志超限先收「换防」（卡 25）**：`kom tidy` 单日日志超过 `budget.logDailyCapKB` 时先搬「换防」分区最早条目，收到只剩 3 条（`LOG_DAILY_KEEP_MIN` 保底）后仍超限再按原口径搬「完成」；回显与归档块头两区并报、各记各的条数，归档头注明来源分区；两区都只剩保底条数时不搬不报、文件原样。只认「完成」时一天换 150 次焦点的日志收不动（完成分区搬空仍超限，换防区一条没少）。
  - `scripts/lib/tidy.mjs` 的 `trimDailyLog` 改走 `LOG_TRIM_SECTIONS`（换防 → 完成）；`references/command-reference.md`、`scripts/lib/usage.mjs`、`config.defaults.json` 的 `budget.logDailyCapKB.why` 同步。
- **接力棒转存计数按条不按行（卡 30）**：转存回显与归档块头的「转出 N 条」改按条计（完成态 + 焦点快照 + 现场），缩进子行不另计——带子行的转存不再出现「转出 7 条」而括号里分类只有 5 条的对不上账；写入时转存与显式 `tidy` 同一把尺。
  - `scripts/lib/loops-rotate.mjs` 的 `planLoopsRotation` 增 `entryCount`，`commitLoopsRotation` 归档块头同源；`tidy.mjs` 与 `rotateLoopsOnWrite` 的 `moved` 改用 `entryCount`。
- **`tidy.days=0` 不转走刚留下的快照（卡 26）**：`kom focus --keep-old` 刚挪进「下一步」的换防快照不再被同一次写入的转存当场转走（此前两条回显互相矛盾）；`tidy.days=0` 时另回显一行说明去向，下次换焦点或显式 `kom tidy` 再按 0 天口径转出。
  - `planLoopsRotation` 增 `opts.protect`（本次写入刚留下的快照行）；`setFocus` 传 `justKept`；`references/command-reference.md`、`references/recall-protocol.md` 同步。
- **围栏旧焦点换防不留 `- [ ]` 残标（卡 27）**：当前焦点是多行条目（含代码围栏）时，首行与单行路径同尺剥列表标记 / 勾选框 / 快照前缀与尾部日期，其余行以开栏行缩进（无围栏时取非空行最小缩进）为基准整体平移到两格挂在首行下，随父转存不被拆散；落盘与回显都不再出现 `- [ ]` 残标，回显只带首行并注明「另 N 行随附」；删除恒假的 `old.raw` 分支。
  - `scripts/lib/loops.mjs` 新增 `indentSubLines` / `brief`；`references/command-reference.md` 的 `focus` 行同步。
- **旧模板日志首次换防不再误报手工改动（卡 28）**：升级前模板的日志没有「换防」分区，首次换焦点补回该分区时按版本差异给提示（「日志是旧模板……升级后的正常现象」），不再说「标题可能被手工改动过」；其余骨架分区也缺时仍按手工改动提示。
  - `scripts/lib/loops.mjs` 的 `appendLog` 在 `## 换防` 且其余 `LOG_HEADINGS` 全在位时改口。
- **`status` 摘要标签去重（卡 29）**：`kom status` 摘要行「接力棒 XKB · 「下一步」N 条（真待办 a / 历史快照 b）」，括号里不再重复「下一步：」；接力棒缺失行同形为「接力棒：缺失（真待办 0 / 历史快照 0）」。更新组 231 的旧断言并加不重复断言。
  - `scripts/lib/recall.mjs` 的 `statusSummary` 两处标签改写。
- **注入预算保护名单补全（卡 31）**：开场载荷超预算压缩提醒行时，`# kom 命令：` 行、折叠计数行（`# 观测/教学类 N 行已折叠`）与两条偏好提示行（`! 待审全局偏好` / `! 近 N 天对话确认代批`）不再被删——前者是唯一照抄可运行的命令声明，折叠计数行没了被折叠行就成了静默消失，偏好提示行指针块要求必须原样转给用户；未受保护的提醒行照删。
  - `scripts/lib/injection.mjs` 的 `PROTECTED_REMINDER_RE` 补四类匹配。
- **跨工作区在场改为默认可见（卡 32）**：另一工作区刚写过焦点的「跨工作区在场」两行从观测 / 教学类折叠移入行动层（与并行提示同口径——动手前先确认分工），缺省 `recall` / `boot` 直接输出，不再要 `--verbose`；`--verbose` 展开口径不变。
  - `scripts/lib/recall.mjs` 两行改 `console.log`；`references/command-reference.md`、`references/recall-protocol.md` 行动层 / 折叠清单同步。
  - 验证：`npm run check` 171/171；新增组 243–245 共 81/0；全量 `npm test` 4982/0（197.7 s，6 worker）；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）；未升版本。
- **钩子状态汇总行口径（卡 18）**：`kom hook status` 汇总行里，散场钩子失效计入「失效」（非零时才追加「/ 失效 N」），不再混进「未装」；「已装但命令里解析不出脚本路径」单列「/ 解析不出 N」，只报不计失效、不改退出码（沿用改动前的退出码契约）。退出码只由「失效」决定，单一来源（不再与分类并行维护一份 `bad` 标志）；健康态与全未装的汇总行逐字不变。妙手分支经复核口径一致，未改。
  - 新增组 240 覆盖散场失效、解析不出、健康态与全未装逐字不变。
  - 验证：`npm run check` 170/170；新增组 240 7/0；全量 `npm test` 4900/0（190.1 s，6 worker）。
- **存量项目的接力棒引导行迁移（卡 16）**：旧模板留下的两句引导行（「换焦点时把未完成的旧焦点挪到「下一步」」）与换防新默认相反，却随接力棒每次开场注入。`kom focus` / `kom log --focus` 写入时按整行精确匹配换成现行模板的对应行并提示一次；批次内部流转不改，用户改写过的引导行不动，其余行逐字节不变。本仓 `.keep-memory/open-loops.md` 的引导行同步修正。
  - 映射单点 `scripts/lib/loops.mjs` 的 `GUIDE_LINE_MIGRATION`；新增组 238（含「替换行必须逐字出现在现行模板」的守卫）。
  - 验证：`npm run check` 170/170；新增组 238 16/0；全量 `npm test` 4900/0（190.1 s，6 worker）。
- **技能入口与指针块补回 `--keep-old`（卡 17）**：UG-07 瘦身把 UG-02 写进技能入口的换防新默认一并删掉了，入口不再教「旧焦点没做完加 `--keep-old`」。`SKILL.md` / `SKILL.en.md` / `README*` 与全局指针块补回（指针块的 `focus` 句加半句）；两份入口仍 ≤8KB（8163B / 8184B）。
  - 新增组 239 守卫：入口（中英）、README 与指针块再丢掉 `--keep-old` 即红；同步 `references/command-reference.md` 的 `focus` 行。
  - 验证：`npm run check` 170/170；新增组 239 22/0；全量 `npm test` 4900/0（190.1 s，6 worker）。
- **文档摘要阈值不再写死并加守卫（UG-06）**：技能入口（中英）、回忆协议、命令参考与读侧注释里的摘要阈值改为引用配置项（`budget.batonDigestKB` / `budget.nextInjectItems` / `budget.logInjectKB` / `budget.logTailLines`），修正命令参考里「默认 6KB」的陈旧表述；配置默认值仍是单点。
  - 新增组 229（`scripts/selftests/groups-bb.mjs`）守卫：扫描 `SKILL.md` / `SKILL.en.md` / `README*` 与 `references/*.md`，点名配置键的「默认 N」标注与常见硬编码阈值表述都必须等于 `config.defaults.json` 的默认值；实测向 `SKILL.md` 注入「接力棒 >9KB」即红（4 条失败），改回即绿（34/0）；命令帮助仍从配置插值。
  - 验证：`npm run check` 162/162；定向组 229 共 34/0；全量 `npm test` 4629/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **写前对账按改写范围（UG-05）**：`kom focus` 与 `kom log --focus` 的缺省写前对账只比对本次要改写的接力棒 `open-loops.md` 分片，读取后直接编辑决策或日志不再误拒收尾；接力棒本身被改过仍拒写并给 recall 重读路径。批次 / 发布 / 瘦身 / 参数写入仍整层对账（不带 `--focus` 的 `log` 自卡 24 起按当日日志分片对账，见「变更」）；显式 `--if-ver` 语义与文案不变；非本机 lastver 仍先拒写；无分片旧读侧记录回退整层；仅行尾 / BOM 变化不误报。
  - `memVersion` 遍历时顺带产出单文件内容哈希分片（与整层同尺 `normalizeForHash` + md5，不引入第二套哈希），`noteVer` 随 lastver 落盘、`readLastVerInfo` 解析；`assertVersionForWrite` 按 `opts.target` 分流，目标文件不可读直接拒写；`loops.mjs` 仅 `focus` 与 `log --focus` 传目标。
  - 同步 `references/recall-protocol.md`、`references/command-reference.md`、`references/memory-architecture.md`、`SKILL.md` / `SKILL.en.md`、`README.md` / `README.en.md` 口径；按仓库版本规则记入 `[未发布]`，不升版本。新增组 228（`scripts/selftests/groups-ba.mjs`）。
  - 验证：`npm run check` 161/161；定向组 228 共 34/0（组 34 / 44 回归通过）；全量 `npm test` 4595/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。
- **开场摘要先排真待办（UG-04）**：接力棒走摘要注入时，「下一步」的非快照条目优先占用前 `budget.nextInjectItems` 个位置，换防快照排在其后（两组内部保持文件顺序），总数仍按全部条目统计——超上限时被挤掉的是历史而不是待办；不新增统计行，不改摘要阈值与注入预算口径。
  - 快照判定复用 `scripts/lib/markdown.mjs` 新增的 `isSnapshotLine`（剥列表标记/勾选框后走 `isSnapshot` 单点，`- ` 与 `1. ` 写法都认）；无快照的接力棒输出与改前逐字节一致。
  - 同步 `references/command-reference.md`、`references/recall-protocol.md`；新增组 227（`scripts/selftests/groups-az.mjs`）。
  - 验证：`npm run check` 160/160；全量 `npm test` 4561/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）；本仓接力棒副本（7.2KB 摘要注入）前 7/7 条以「提交 P2 审计修复」「排期文档第六节未覆盖项」两条真待办开头。

## 0.1.1 — 2026-12-15

### 新增：接入 PI Agent / PI-Desktop（共用 `~/.pi/agent` 全局入口）

- **背景**：pi agent（CLI）与 PI-Desktop 共用 agent 根 `~/.pi/agent`，全局指令都读 `~/.pi/agent/AGENTS.md`；此前 kom 不认识这条入口，装了这两个宿主的机器开场没有记忆指针，只能靠人记得手动跑 `kom recall`。
- **注册表**：新增一行 `PI Agent / PI-Desktop`（`dir: '.pi'`、`altDirs: ['.pi-desktop']`、`file: '.pi/agent/AGENTS.md'`）。判定依据：PI-Desktop 安装包的 `agent-runtime` 只从这一处读全局入口（再叠项目链路 `AGENTS.override.md` → `AGENTS.md` → `CLAUDE.md` → `.claude/CLAUDE.md`，各 32KB 截断），**不读** `~/.agents/AGENTS.md`，所以这条不声明 `instructionsViaAgents`——通用入口在这里不生效，指针必须写进宿主自己的文件。
- **检测**：`editorDirs` / `editorPrimaryDir` 支持 `altDirs`，`~/.pi`（pi CLI）或 `~/.pi-desktop`（桌面版数据根，首次启动才建）任一存在即算已安装；只装桌面版的机器不再是「未安装」而被静默跳过。`doctor` / 控制台 / 未注册目录发现都改走同一口径。
- **技能**：桌面版扫 `~/.claude/skills`、`<项目>/.claude/skills`、`~/.agents/skills`、`<项目>/.agents/skills`，通用根已覆盖，技能只落 `~/.agents/skills`（`skillsViaAgents`），不往 `~/.pi/agent/skills` 铺第二份。
- **钩子**：两者都没有文件式会话钩子（桌面版只有插件生命周期与操作回调），kom 只做指针与技能接入，不伪造 hook。
- **回归**：新增组 224（双检测目录判定 / 只装桌面版也写指针 / 两处都不存在不凭空建目录 / 二次 wire 幂等 / 不双写技能 / doctor 口径）。
- **验证**：`npm run check` 156/156；全量自测见当日日志。
- **兼容性**：无命令与输出格式变化；未装 PI 系列的机器行为不变（该行仍按未安装跳过）。首次接入需先启动一次宿主生成 `~/.pi-desktop`（或已装 pi CLI 的 `~/.pi`），再跑 `kom wire`。

## 0.1.0 — 2026-12-15

### 兼容：SKILL.md frontmatter 对齐 Agent Skills 规范，README 结构重排

- **背景**：官方校验器 `skills-ref validate` 拒绝顶层 `version` 字段（规范只允许 `name` / `description` / `license` / `compatibility` / `metadata` / `allowed-tools` 六个顶层字段），claude.ai 上传与 Skills API 等严格实现也会拒收。
- **frontmatter**：`SKILL.md` 与 `SKILL.en.md` 删除顶层 `version`，版本迁入 `metadata.version`（块映射）；补可选字段 `license: MIT` 与 `compatibility`（Node.js ≥ 18 零依赖，git 可选）。
- **守卫**：组 102（V2）新增顶层字段白名单与必需字段断言，版本读取改为 `metadata.version`；组 104（D2）同步；`skills-ref validate .` 由失败转通过。
- **文档**：README 中英重写首屏（特性速览 / 目录 / 可直接复制的 `npx ...#v0.1.0` / 宿主支持表）；宿主特例下沉到新增的 `references/host-support.md`（references 8 → 9 篇）；命令速查补齐 `setup` / `config` / `bench --bloat` / `doctor --fix` / `install` 开关；文档清单与文件数口径纠偏；`export-release` 切节时同步清理 TOC 死链。
- **CI**：开发仓与发布仓矩阵补 Node 26（`[18, 20, 22, 26]`，串行档仍只留 Windows + 22）。
- **兼容性**：无命令 / 输出格式变化；既有安装与记忆层无需迁移。
- **验证**：`skills-ref validate .` 通过；`npm run check` 155/155；`npm test` 4441/0；导出 127 文件（交付物 117）。

## 0.0.129 — 2026-12-14

### 修复：DSH 指令块重复注入，项目指针瘦身

- **背景**：DSH 0.3.0-rc.1 的上下文注入同时加载 `~/.dsh/AGENTS.md`、`~/.agents/AGENTS.md` 与项目 `AGENTS.md`；kom 在宿主的 `.dsh/AGENTS.md` 和通用 `.agents/AGENTS.md` 各写了一份相同指针块，同一段指令被注入两次。
- **DSH 去重**：DSH 注册表标记 `instructionsViaAgents`（与 Kimi 同口径），指令只由 `~/.agents/AGENTS.md` 承担；`kom wire` / `install` 会摘除 `~/.dsh/AGENTS.md` 里遗留的 kom 标记块（文件里用户自己的内容原样保留；只含指针的文件直接删除）。
- **项目块瘦身**：项目 `AGENTS.md` 的 kom 块从 5 行降到 3 行——保留「项目记忆入口 / 约定与决策 / 极简收尾」，删掉与全局块重复的检索说明与脚本路径指引；旧项目文件在下一次 `kom init` 时按标记块自动替换。
- **回归**：组 220 新增「DSH 重复块已摘除」「用户内容保留」；组 b 新增「项目块恰好 3 行」「不再重复通用检索说明」。
- **说明**：项目块仍保留而非删除——它是随 git 走、跨机器生效的项目入口，不依赖全局指令或钩子是否装好。

## 0.0.128 — 2026-12-14

### 新增：控制台接管旧接入（备份后重定向 / 建链）

- **背景**：宿主技能目录里已有非本仓库的目录或指向别处的链接时，`install` 只能提示「先自行移走再重跑」，控制台也不生成计划，用户被迫手工处理。
- **链接重定向**（`指向其他目录` / `链接失效`）：只替换链接本身，原指向目录内容不动；应用前核对原链接目标，被外部改过就拒绝；回滚重建原链接。
- **真实目录接管**（`非自有目录`）：旧目录**改名备份**为 `<目标>.kom-backup-<身份指纹>`（同卷 rename，不删除、不复制），再在原路径建链（拷贝型宿主则铺标准拷贝）；身份指纹让同一次预演与重扫得到同一个备份名，目录内容一变计划就失效。
- **不可接管**（`路径被文件占用` / `无法校验`）：只生成 blocked 指引卡，不产生写操作，绝不删除或覆盖。
- **安装提示**：`install` 的占用警告改为引导到控制台接管计划，仍保留手工移走路径。
- **回归**：新增组 223（真实目录备份建链、链接重定向、文件占用指引、预演后目录变化拒绝），组 135/147/182/220 保持全绿。
- **验证**：`npm run check` 155/155；全量自测见日志。

## 0.0.127 — 2026-12-14

### 新增：首次安装后自动打开控制台

- **背景**：新机器装完只看到「下一步」清单，控制台（部署复核入口）仍需用户自己想起 `kom console`。
- **行为**：npx 引导器在**首次自举**、安装成功且终端可交互（stdin/stdout 均为 TTY）时，装完自动前台启动控制台（照常自动开浏览器，Ctrl+C 停止，不驻留后台）。非 TTY（CI、脚本、管道）、`--dry-run`、`KOM_READ_ONLY=1` 一律跳过，避免安装命令挂住不返回。
- **开关**：新增 `--no-console` 显式关闭；重装或已有稳定副本不触发（需要时照旧 `kom console`）。
- **回归**：组 220 新增门槛真值表与「非 TTY 首装不自动启」断言。
- **契约变更**：无命令/输出格式变化；仅首装交互式安装多一段控制台启动流程。

## 0.0.126 — 2026-12-13

### 修复：模板占位行不再计入条目生命周期

- **背景**：`glossary.md` 模板里的 `<例：…>` 示例行被 `searchUnits` 当成真实条目，每个新初始化的项目都会凭空多出 1 条“冷条目”，并占掉 `kom reflect --cold <id>` 单条查询的前排指纹。
- **修复**：`enumerateEntries` 跳过 `isPlaceholderLine` 命中的模板占位行；真实条目、指纹与展示账口径不变。
- **测试收口**：F-21 CRLF/BOM 用例先把基线统一成 LF（Windows 检出为 CRLF 时原写法会造出 `\r\r\n`）；G28 开关守卫把 `editors` 列为无开关管理命令；F-25 断言限定在缺词候选段，不再误判生命周期回显；`groups-b/k/y/f` 各拆出一个组（G51/G95/G161/G73 → `groups-*-2.mjs`），单组文件全部回到 60KB 以内。
- **验证**：全量 **4400 通过 / 0 失败**；`npm run check` 152/152。
- **契约变更**：无对外命令/输出格式变化；生命周期只是不再把模板示例当条目。

## 0.0.125 — 2026-12-13

### 修复：DSH 钩子识别与平铺格式合并

- **背景**：DSH 桥接插件常由 bundle 携带（bundle 在 `dsh.profile.bundles` 声明依赖，挂载写在 bundle 自己的 `cordis.patch.yml`），且 `configPath` 可能指向 profile 外的 `~/.dsh/claude-code-hooks/hooks.json`。旧门禁只认 profile 顶层依赖 + profile patch 挂载 + profile 内路径，会误报“请先安装插件”。
- **检测放宽**：插件声明接受 profile 依赖或任一已声明 bundle 的依赖；挂载按 profile patch 优先、再沿 bundle patch 查找；`configPath` 允许 profile 外，但仍须为绝对路径且位于用户主目录内。
- **平铺格式**：桥接文件可能是顶层 `{ SessionStart: … }`（平铺）或 `{ hooks: { … } }`（Claude 式）。桥接插件优先读 `hooks`，给平铺文件补 `hooks` 层会静默遮蔽原有顶层钩子。现在平铺文件原位合并、保留原结构；空文件仍按 `hooks` 结构创建。
- **回归**：组 136 探针新增“bundle 声明 + bundle 挂载 + profile 外 configPath”与“平铺合并保留用户钩子”用例；组 136/171/220 共 88 条全绿。
- **存量红收口**：G92 补记 0.0.124 质量闸行并为本版记账（task 3/3 · canary 1/1 · neg 1/1，引擎未变）；G97 期望改为 0.0.124 起的通用 `.agents` 指针（只允许 `.agents/AGENTS.md`，并校验 kom 块）。
- **验证**：全量 **4387 通过 / 13 失败**，失败集为历史存量（G28×3、G50、G54×2、G82×7），无本批回归。
- **契约变更**：DSH `configPath` 不再强制 profile 内（限用户主目录内绝对路径）；DSH 已有平铺 hooks 文件保持平铺，不新建 `hooks` 包裹层。
- **未做**：DSH / Trae CN 无 SessionEnd 事件，散场取证仍需手动 `kom capture`。

## 0.0.124 — 2026-12-13

### 新增：npx 统一分发与 `.agents` 单写

- **背景**：此前只有「克隆 / 解压 → `node <skill>/scripts/kom.mjs install --link`」一条路，换机器和推给他人成本高。社区通用的 `npx skills add` 只复制文件、不执行脚本，也不会处理本技能需要的全局层 / 指针 / 钩子。
- **npx 引导器（`scripts/cli.mjs`）**：`npx -y github:XueQiang666/keep-one-memory#<tag>` 先把交付物原子复制到 `~/.agents/skills/keep-one-memory`，再从稳定副本执行 `install --link --hook`；`npx` 缓存会被回收，指针 / 钩子绝不写缓存路径。支持 `--dry-run`、`--no-hook`、任意 kom 子命令透传（如 `doctor`）。
- **发布形态**：`package.json` 增加 `bin` / `files`；`export-release` 导出时移除 `private`（npm 从 git 安装 / 打包不再被挡）。`npm run check` 148/148；`dist/skill` 118 个交付物（新增 `scripts/cli.mjs`）。
- **`kom setup` + 生态兼容**：`npx skills@latest add XueQiang666/keep-one-memory@<tag> -g -a …` 装完后在技能目录跑一次 `node scripts/kom.mjs setup`：先自举到 `~/.agents/skills`（项目级安装也不会把全局钩子指向项目目录），再 `install --link --hook`。SKILL.md 增加「首次加载自检」，agent 在缺全局层 / 指针时自行补这一步。实测：多 Agent 安装时 `skills` CLI 自己就用 `.agents/skills` 作真实目录、各宿主建链接；单 Agent 是复制到该宿主目录。
- **`.agents` 成为 canonical 入口**：注册表新增 `canonical` / `instructionsViaAgents` / `skillsViaAgents`。`.agents` 目录不存在也按「已安装」处理，首跑由 `wire` 创建。
- **防双写**：Kimi 内核在品牌入口之后并列加载 `~/.agents/AGENTS.md`，不再创建 `~/.kimi-code/AGENTS.md`（旧块由 `wire` 在通用块有效时摘除）；DSH / Step Code / Kimi 会扫 `~/.agents/skills`，技能只落通用根，宿主自己的 `skills/` 不再铺第二份；旧落点链接由 `install --link` 摘除，真实目录拷贝只报告不删除。
- **死链体检**：`doctor` 与 `hook status` 把指向 `_npx` 缓存的指针 / 钩子单列「指向 npx 缓存（会被清理）」，不再混进泛化的「路径失效」。
- **其他修复**：`wire` 的全局写锁随函数返回释放（`install --hook` 同进程接着装钩子不再撞自己的锁）；`host-write` 纯新建文件不再留空备份目录；`entryInstalled` 修正相对 / 绝对路径比较，canonical 入口在首次 `setup` 时也能写入。
- **验证**：`npm run check` 148/148；新增自测组 **220**（npx 自举、setup 自举、双写去重、旧落点迁移、`_npx` 死链）；全量 **4381 通过 / 14 失败**，失败断言与干净 HEAD 逐条一致（G28 F-21×2 + 开关表、G50 单组 60KB、G54 F-25×2、G82 M9×6 + B45，均为存量红）。
- **契约变更**：①技能规范落点改为 `~/.agents/skills/keep-one-memory`，`install --link` 对继承型宿主不再写宿主目录；②新增 `setup` 子命令；③`install` 新增 `--hook`；④Kimi 不再写 `~/.kimi-code/AGENTS.md`；⑤`doctor` / `hook status` 新增 npx 缓存死链文案。
- **未做**：未发布 npm 包（只用 GitHub npx / 生态安装器）；Kimi 桌面版（Daimon 传了 `skillDirs`）仍只认品牌私有 skills 目录，需保留 README 的手工链一次例外。

## 0.0.123 — 2026-12-13

### 修复：召回与经验沉淀的系统性复盘（RC-01 – RC-12）

- **背景**：2026-12-12 的诊断（`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md`）从四个维度盘出 43 个问题，聚成 9 根因、排成 12 张卡。三条主线：①**召回排序把导航当知识**——问「记忆」时 `INDEX.md` 的目录行排第一，真正的约定排在 10 名外；②**经验沉淀的通道不存在**——72 条中文结论里只有 5 行能提出标识符，跨日重复 token 为 0，检测器产出恒为 0，且候选只活在一次次 stdout 里；③**「0」不带原因**——命中反馈 / 展示信号 / 缺词候选 / 扩展门槛 / 降级门槛都在报 0 或报 3 个字，读者无法区分「没人跑」「没人用」「被规则挡掉」。
- **排序（`search.mjs` / `paths.mjs`，RC-05）**：新增加导航档 `navRank`——`INDEX.md` 是目录不是知识，`titleHits` 置 0 并排在知识之后；排序链改为 `stateRank → navRank → tier → cov（仅降级轮） → titleHits → exactTier → bm25 → order → start`。`NAV_FILES` / `isNavFile()` 收在 `paths.mjs`，检索侧与注入侧共用同一份判据。实测 `search 记忆`：rank1 从 `INDEX.md:52` 变为 `owners.md:11`。
- **覆盖与收窄（`search.mjs`，RC-06）**：扩展轮由「命中数 < 3」改为**两扇门**——`hits.length < LOW_HIT_MIN` **或** `hits.every(h => exactTierOf(h, phrase, kws) === 0)`（有命中但一条都没对上整句）。原条件在「凑齐了词却换个说法」的场景下永不触发，实测夹具从 0 命中变为目标命中并排第 1（`glossary 扩展：逆光校准 → 逆光`）。判据从 `cov` 改为 `exactTierOf`——主路径 `minCov = 组数`，`cov` 恒为 n/n，用它判弱命中是死代码。`--all` 跳过登记册里 `status === 'missing'` 的行并**点名**。
- **门槛可解释（`search.mjs`，RC-12）**：`expandGate` / `degradeGate` 带 `{triggered, reason, groups|hits}`，`reason` 是枚举（`strict|no-alts|enough|low-hits|weak-only` / `not-reached|off|hits|few-groups|degraded`）；报告固定一行 `# 门槛：N 组 · 入列需全组命中 · 扩展 … · 降级 …`。两词组零命中时直说「放宽等于 OR，会引入假阳性」——不解释的门槛等于没有门槛。
- **经验整节成单元（`markdown.mjs` / `search.mjs`，RC-04）**：`searchUnits(md, {exp:true})`，`EXP_SECTION_RE = /^经验(?:\s*\/|$)/`。一条经验的「适用 / 做法 / 边界 / 置信度」四段过去各自是一个检索单元，四段分别命中、分别占名次，摘要与预算按四份算。
- **句式通道（`reflect-read-extra.mjs` / `reflect-project.mjs`，RC-07）**：新增与标识符并列的第二条通道——「结论 / 踩坑」行命中 capture-rules 高置信叙述信号（`原来是因为` / `根因` / `排查后定位` ←「踩坑结论」；`不要` ←「纠正/否定」「别动 XX」；`必须` / `应当` ←「项目内约定」的祈使写法；`坑` / `教训` ← 口语指代）且行长 ≥ 12 字即列候选，**不要求跨日**（一次踩坑出一条教训是常态）。已收录抑制按**整节 unit** 比对。本仓实测：标识符 0 条 / 句式 10 条（扫描量行分列 `5 条 token 结论 / 10 条句式候选行`）。候选预览改为「首句给上下文 + 含信号词的子句给信号」，不按前缀截断——前缀截断会让读的人只看到「完成…：」就把整条判成过程汇报（这张卡自己就这么误判过一轮，判据已撤除，记在卡 Comments）。
- **复用四层（`presented.mjs` / `loops.mjs` / `recall.mjs`，RC-08）**：`kom status` 一行四层带分母——`展示 recall N / search M（K 条目）· 提及 X/Y 条 log · 显式 R/T · 引擎 E 次`，空的层在下一行给**归因**（`search 0 次 → 检索侧无展示，提及层分子恒 0`）。提及匹配带不带 `.md` 等价，边界按 ASCII 字符类判而不用 `\b`（JS 的 `\w` 含 CJK，`看了conventions并照做` 之间没有词边界，而这正是中文日志的常态）；裸名只对「本次确实展示过的文件名」匹配。metrics 增 `usedMention`（按 log 行计）与 `hitInvalid`（被拒的尝试数），`usedAuto` 保留一个版本周期。
- **触发点与候选可见性（`reflect-read.mjs` / `reflect-project.mjs`，RC-09）**：`reflectDue` 从已有事实派生逾期判据（`距上次 ≥ 7 天`**且**期间有新增日志 / `新增日志 ≥ 5 篇` / `从未跑过且日志 ≥ 3 篇`）——「≥7 天」不单独触发：M0-d 的教训是按日历空催到第三次就被无视，真信号一起被无视。信号优先、逾期兜底（「新增 miss 1 条」不能被降级成「新增 1 篇日志」）。候选落地为 `local/reflect/pending-experience.md`（日期 / 完整原文 / `log/<文件>:<行号>` / `单日`·`跨日`，无候选也写文件，每次整文件覆盖），`status` 的条数**从文件读**、不重跑检测器；与 `conventions.md` 经验分区之间没有任何自动通道。RC-06 转来的 `doctor` 冲突提示一并补上（`<<<<<<<` 未裁决块），与 `status` 共用 `conflictRanges`。
- **登记册与 `--all` 卫生（`registry*.mjs`，RC-10）**：`assertRegistrableSite()` 在抢锁前拒绝登记临时目录（`os.tmpdir()` 及其子目录，两侧 realpath 后比，Windows 短名 / junction 友好），`touchActivity` 同条件静默返回；真实登记册实测从 **18 条死行清到 3 行全 active**（备份 `%TEMP%\projects.md.bak-rc10`）。逃逸点不是 raw spawn，而是 `groups-z.mjs` R7-12 段的**进程内直调** `registerProject`（worker 无 `KOM_HOME`），已改为子进程 + 注入 `KOM_HOME`，`npm test` 前后登记册 **16 → 16**。`kom forget --path` 退册：路径是唯一查找键，不按名字筛（`--path` 单独给出时曾经报「没有 <basename> 的登记行」）。`registryRows()` 带 `status` 与 `temp` 标记，`doctor` 按路径现场派生登记册卫生。
- **全局 profile 占位日期（`prefs.mjs`，RC-01）**、**缺词噪声与环境事实派生（`term-noise.mjs`，RC-02）**、**结论段空的可观察（`loops.mjs` / `reflect-project.mjs`，RC-03）** 三卡一并落地，详见各自卡片。
- **hook 部署口径对账（RC-11，只读）**：本机**自动注入未生效**——10 个 hook 宿主 0 个含 `kom` 条目（5 个 `settings.json` 存在但无 `hooks` 键、5 个无配置文件），`run/boot.jsonl` 从未生成；`run/*.json` 的 29 个是会话写者回执不是 hook 回执。`open-loops.md` 里「hook status 14 个宿主配置已装」是**口径误读**——14 是 `kom hook status` 的逐事件行数（10 宿主 × SessionStart/SessionEnd）。该段已改写并保留原文备查，「装不装」仍待用户决定（另开卡）。
- **验证**：`npm run check` 146/146；新增自测组 **214–219**（G214 收尾判据与库函数持锁 · G215 导航分档与弱命中扩展 · G216 门槛可解释性 · G217 句式通道 · G218 复用四层 · G219 触发点与候选可见性，合计 ~80 条断言）。全量并行 **4356 通过 / 13 失败**，失败集合与干净 HEAD **逐条一致**（G28 F-21×2 + 两张表、G50 单组文件超 60KB、G54 F-25×2、G82 M9×5 + B45，均为存量红；`git stash` 前后各跑一遍对照确认）。
- **契约变更**：①`kom search` 排序多一档「导航」（`INDEX.md` 不再与知识条目竞争名次），`--all` 会跳过并点名登记册里路径缺失的行；②`kom reflect` 新增句式通道与两行通道表头（**0 也写 0**），并写 `local/reflect/pending-experience.md`；③`kom status` 的「命中反馈」「展示信号」两行合并为「复用信号」四层 + 归因行，`metrics.jsonl` 的 `log` 行增 `usedMention` / `hitInvalid`；④反思提醒改为「信号优先、逾期兜底」，「从未跑过」不再无条件开口；⑤`kom forget` 支持 `--path`，登记册拒绝临时目录。
- **未做**：不自动写 `conventions.md` 的经验分区（四段语义必须人 / agent 写，RC-09 只把「看不见」变成「看得见」）；不装 hook（RC-11 拍板 A：真相未清前不动部署）；`kom reflect` 的句式信号词不做语义模型判别（只做确定性词面匹配，误报由人判读）。

## 0.0.122 — 2026-12-12

### 修复：状态口径统一（UG-08）

- **背景**：检索把模板占位当记忆命中（问「决策」先撞见一张还没填的表）；`status` 只报「决策 0 条」而文件里明明有模板块；接力棒「最后更新」行能写成几千字叙事，每场会话全量注入；`doctor` 把合法外链显示成「无法解析」（状态只带 `detail` 不带 `real`）、把 CRLF 副本按原始字节哈希判成 115 处过期；「待确认」计数把术语表词条正文里的 `` `[待确认]` `` 当催办，导致 recall 的 status 行与 ui 面板对同一份记忆给出两个数字。
- **检索（`search.mjs`）**：模板占位条目（带 `<!-- template -->` 标记，或标题是占位示例且正文无真实日期）默认不返回，`--all` 才显示并逐条标「· 模板占位」，输出固定一行「模板占位 N 条未返回」。为什么不只看标题——标题链会被后续条目继承，只看标题会把模板下面接着写的真决策一起滤掉（组 177 实测）。
- **状态（`recall.mjs`）**：决策计数同时算出占位条数，输出「决策 N 条（XKB）· 另有 M 条模板占位未使用」。
- **模板（`templates/project/decisions.md`）**：占位块首行加 `<!-- template -->`；`isPlaceholderLine` 先认标记再走原特征串，旧项目按原特征识别。
- **瘦身（`tidy.mjs`）**：新增头部叙事收敛（`HEADER_NARRATIVE_MAX = 200`）——「最后更新」行的叙事超限时整段转存当日 log 的「结论 / 踩坑」，行上只留日期 + 「N 字符已转存」指针并点名 `kom search` 可检索；独立于「有没有条目要搬」，`--dry-run` 不写，重复执行幂等。
- **部署体检（`deploy-inspect.mjs` / `doctor.mjs`）**：「指向其他目录」补 `real` 字段，渲染显示真实目标（不再抹成「无法解析」）；新增 `projects.md` 块外登记行计数提示（只报不搬，块外仍归人手写）。
- **交付物比对（`deliverable.mjs`）**：哈希前把 `\r\n` 归一为 `\n`，只改哈希输入、不改文件本身；CRLF 副本与 LF 仓库内容一致时不再被判「拷贝过期」。
- **待确认（`markdown.mjs` / `recall.mjs` / `ui.mjs`）**：计数收敛到 `countPendingMarks`——跳围栏与 HTML 注释、剥行内代码 span、只认条目行（列表 / 有序 / 标题）；status 行与 ui 面板共用同一数字。
- **文档**：`SKILL.md` / `SKILL.en.md` 的 search 行补占位口径；`references/command-reference.md` 的 `search` / `tidy` 条目同步。
- **验证**：`npm run check` 143/143；新增自测组 205–208（20 条断言：占位过滤与 `--all` 标注、status 占位条数、头部收敛与幂等、外链真实目标、块外登记提示、CRLF 判一致、待确认三种形态）；全量并行 4221 通过 / 14 失败，失败集合与干净 HEAD 逐条一致（G28 / G50 / G54 / G82 / G92 存量红，非本版引入）。
- **契约变更**：`kom search` 默认不再返回模板占位条目（此前与普通命中同池参与排序），要看得加 `--all`；`kom status` 决策统计行在 M>0 时多出「另有 M 条模板占位未使用」。
- **未做**：不自动删除占位块（只跳过与提示，删除归用户）；不做活决策自动轮转（决策库超 48KB 预警线仍靠收尾人工归并）。

## 0.0.121 — 2026-12-11

### 新增：部署修复通道与指针自检（UG-05）

- **背景**：本机 15 个已登记编辑器 + 3 个未登记目录的技能副本全部指向 `C:\Users\14520\.config\magpie\library\skills\keep-one-memory` 这份旧副本（共 18 个 junction），`~/.claude/CLAUDE.md` 等 11 处指针块的脚本路径同样指向旧副本。后果是**仓库里的改动根本到不了任何宿主**——刚做完的 UG-01（boot cwd 兜底）在真机上等于没做。`kom improve` 的 20 条提案里 17 条是 IMP-DEPLOY。
- **修复通道（新增 `scripts/lib/repair.mjs`）**：`kom install --repair [--target <目录>] [--yes] [--force-own <路径>] [--force-own-all] [--no-wire]` 把技能安装点收敛到同一个目标目录。目标缺省是**当前运行这份本体**（开发仓＝仓库根，打包＝`dist/skill`）——`dist/skill` 只作发布产物，不作本机安装源。逐安装点判定：未接入→建链接（copy 型宿主铺真实目录）；悬空链接→重建；自有旧拷贝→先备份到 `<全局层>/local/console-backup/` 再重拷（copy 型宿主重拷成真实目录，不建 junction）；**指向其他目录的所有权不明，默认不碰**，要处理必须显式 `--force-own <路径>`（可重复，逐条确认）或 `--force-own-all`（只覆盖「目标确实是另一份 keep-one-memory 拷贝」的项）；用户自己的目录与被文件占用的路径任何开关都不碰。**默认只预演不动盘，`--yes` 才落盘**；回执写 `local/console-backup/repair-<时间戳>.json`。
- **指针自检（`wire.mjs`）**：指针块里的脚本路径指向别的副本时，`kom wire` **默认报错不改写**（退出码 1 并给 `kom wire --rewrite`）——静默改写会让「指针指向哪份代码」不可审计。`init --global` 与 `install --repair` 属显式接入动作，自带改写意图，不受此限。`doctor` 的「指向旧副本」告警同步改指 `kom wire --rewrite`。
- **`doctor --fix`（白名单）**：只执行 repair + wire 两项，`--yes` 才落盘，`KOM_READ_ONLY=1` 拒收（与 `--fix-credentials` 同口径）。
- **编辑器目录登记（新增 `kom editors register <目录>` / `list`）**：把「装了技能副本但没登记」的目录写进全局 `editors.json`（指令文件在目录里探测 `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `QWEN.md` / `RULE.mdc`，都没有就用 `AGENTS.md`），登记后 wire 顺带维护指针、repair 有权收敛它的技能副本；**登记本身不移动任何文件**。
- **共用发现口径**：`discoverUnregisteredEditors` 从 `doctor.mjs` 下沉到 `deploy-inspect.mjs`，doctor 与 repair 用同一份未登记目录发现逻辑。
- **文档**：`SKILL.md` / `SKILL.en.md` 脚本节补 `install --repair` / `wire --rewrite` / `editors` / `doctor --fix`；`references/command-reference.md` 增四条对应条目。
- **验证**：`npm run check` 142/142；新增自测组 203 / 204（各 8 条断言：默认预演零写入、外站链接零变更、`--force-own` 逐条、copy 宿主重拷不建 junction、未登记目录不被触碰、备份留痕、幂等零动作、wire 指向别处报错不改写、`--rewrite` 才改写、只读拒收 `doctor --fix` / `install --repair`）；全量并行 4205 通过 / 11 失败——失败全部落在 G54（F-25 别名/术语提名）与 G82（M9/B45 冷判定），与 0.0.120 的存量基线同批（干净树可复现），与本版无关。
- **契约变更**：`kom wire` 的指针块脚本路径指向别的副本时**默认报错不改写**（退出码 1 + `kom wire --rewrite` 指引），`init --global` 与 `install --repair` 作为显式接入动作自带改写意图。原 C-01 用例（组 35）随之改为断言新契约：裸 wire 退出 1 且指针原样不动，`wire --rewrite` 后 doctor 恢复绿灯。
- **未做**：不自动删除旧副本目录（`magpie/library/...`）——只断开链接，目录清理留给用户（落地修订约定保留 30 天做回滚）；不自动登记未登记目录（由用户显式 `kom editors register`）；不改宿主 hook 命令去带 `--cwd`（UG-01 遗留项）。

## 0.0.120 — 2026-12-11

### 修复：hook 开场在主用宿主上静默降级（UG-01）

- **背景**：WorkBuddy AI 的 SessionStart hook 有回执，但注入首行是 `# project: 未找到项目记忆`——工作区就是项目根。根因不是 kom 没读 stdin（`input.cwd` 早已支持），而是该宿主既不给 stdin cwd、hook 命令也不带 `--cwd`；`boot` 退回应用目录后只注入全局层，且不报错。
- **cwd 解析（`boot.mjs`）**：优先级改为 `--cwd > KOM_PROJECT_DIR > stdin.cwd > 进程目录`。`KOM_PROJECT_DIR` 只在目录自身含 `.keep-memory/INDEX.md` 或 `docs/memory/INDEX.md` 时采用；无效值不冒充项目，记 `envInvalid`。
- **降级输出（`recall.mjs`）**：boot 未命中项目层时不再只写陈述句，改为「未找到（当前目录 X）」+「若本会话在项目内，先跑 `kom recall --cwd <项目根>`」；手动 recall 文案不变。
- **开场账本（新增 `boot-log.mjs`）**：每场 boot 往 `run/boot.jsonl` 追加 `{ts, entry, hit, cwd, cwdSource, envInvalid, root}`，按 `budget.bootLogKB`（默认 2048KB）+ `budget.bootLogKeepDays`（默认 90 天）双剪；`KOM_READ_ONLY=1` 不写。
- **宿主矩阵（`doctor --hooks`）**：按宿主列出「配置 / 回执 / 近 20 场项目层命中 / 结论」，专门区分「有回执但项目层 0 命中」——回执只证明进程跑过，不证明读到了项目记忆。
- **取证**：`KOM_DEBUG_HOOK=1` 落 `local/hook-input/<entry>-<ts>.json`，只记可能承载项目根的字段名与值（`cwd` / `dir` / `workspace` / `project` / `root` 等），不落全量 payload（`transcript_path` 等不进来）。
- **文档**：`SKILL.md` / `SKILL.en.md` 的 doctor 行补 `--hooks`；`references/command-reference.md` 增 `doctor --hooks` 条目。
- **验证**：`npm run check` 139/139；组 28 / 78 / 110 / 202 通过（组 202 新增 13 条断言：无 cwd 降级、stdin cwd、`KOM_PROJECT_DIR`、无效 env、账本 hit、只读不写账本、debug 取证、doctor 矩阵）；全量并行 4164 通过 / 11 失败，失败全部落在 G54（F-25）与 G82（M9/B45）——已在干净树 `git stash` 复现，属存量红，与本版无关。
- **未做**：不自动改宿主 hook 命令去带 `--cwd`（要用户确认宿主配置）；不解析 `workspace` / `projectDir` 等非标准字段（先靠取证确认，不猜）。

## 0.0.119 — 2026-12-08

### 优化：开场注入与检索输出瘦身（日常 token 消耗）

- **背景**：记忆层的成本乘以全部会话数，而开场必读集与检索输出每场都要进上下文。实测六个浪费点：指针块无条件让代理「先跑一次 recall」，与宿主 SessionStart hook 的 `kom boot` 注入同一份只读清单；必读集 16.8KB 全读，其中接力棒 4837B 低于 `budget.batonDigestKB=6` 未触发摘要；boot 载荷 35% 是说明行，其中两行与指针块重复；search 每条五元数据行、路径按条重复（实测 20 条命中来自 9 个文件）；stdout 预算按码点计而 boot 载荷按字节计，中文场景名义预算与实际注入差 3 倍；SKILL.md 自述「只留版本号与指针」与实际 21KB 不符。
- **指针块感知 hook（`wire.mjs`）**：`pointerBlockLines` 现接收 entry，生成前用 `inspectHookTarget` 查该宿主 SessionStart 是否处于 ok 态。已装则改写为「宿主已在开场注入记忆清单（kom boot），不必手动跑；清单缺失或要补 git 现场与记忆层指纹时才跑 recall」，未装或待修复仍保留原「先跑一次 recall」。只认 ok 态——路径失效的 hook 注入不了清单，保守给手动入口。两种文案都保留 `node <脚本> recall` 的反引号形态，`inspectPointerEntry` 的脚本存活检测不受影响。实测 14 个宿主中 4 个改写（CodeBuddy / Qoder CN / Kimi Code / DSH），10 个保持原样（含待修复的美团妙手）。省约 3.8KB/场。
- **接力棒摘要阈值下调（`config.defaults.json`）**：`budget.batonDigestKB` 6 → 4。接力棒是必读集里唯一没有天然上限的工作内存，4.7KB 的棒在 6KB 档下整篇进上下文；4KB 档让它改走「焦点 + 下一步前 N 条 + 现场」摘要（实测约 1KB），净省约 3.2KB/场，且代理不必再读 4.8KB 原文。`usage.mjs` 原先硬编码的「接力棒 >6KB」改为读该配置项，接回参数单点。
- **boot 载荷压缩（`recall.mjs`）**：抬头补一句「NAV 是导航目录，按需再读」；boot 模式的收尾提示与 search 用法合并成一行并指向指针块（指针块每场常驻注入，已详述 search / log 的用法与参数）；非 boot 模式仍保留完整版收尾提示——只教开场读、不教收尾写，水位会停在旧位置。
- **必读集分级（`recall.mjs` + `injection.mjs`）**：INDEX.md 由 required 降为新增的 `NAV` 段——它是导航目录（项目定位 + 记忆文件清单），开场只需知道有哪些文件可查，不必通读 5.7KB；`injection.mjs` 的必读判定同步收录 `NAV`。glossary / conventions / decisions / toolchain 维持按需。
- **search 预算口径统一（`search.mjs`）**：`SEARCH_STDOUT_LIMIT` 由码点改按字节计（`Buffer.byteLength`），与 boot 的 INJECT 载荷和 `budget.*KB` 同一口径；命中按文件去重路径——同一文件的多条命中只在首次出现时给绝对路径，后续沿用。实测同一查询输出 15830B → 11978B（展示 20 → 19 条）。
- **SKILL.md 脚本节压缩**：删除边界细节描述（安装源比对、瘦身行为、本期管理范围、阈值出处、判据措辞、退出码），保留全部命令名、开关、参数值枚举与核心行为。SKILL.md 21187B → 20312B，命令 25 个与开关 39 个与改前一致（守卫组 groups-c1 开关锚定与 groups-f 命令名不受影响）。
- **未做：缓存友好排序**。prompt cache 的可缓存前缀只有抬头 + 定位 + GLOBAL 行约 200B，PROJECT 摘要行落在易变段之前；为这点前缀调整输出顺序要动 digest 状态机与 `fitInjectionBudget` 的顺序假设，风险与收益不成比例。
- **未做：英文镜像脚本节压缩**。`SKILL.en.md` 本版只同步了版本号，脚本节仍是旧版详注——守卫组只锚定中文入口的脚本节，英文侧改动没有测试保护；中文入口已覆盖绝大多数宿主。英文宿主的同等收益留待后续版本。
- **收益修正**：初版分析估 search 渲染可省 60%，实测不成立——元数据四行只占 32.7%，snippet 占 60.7% 且无一条撞 800 码点上限（最大 706）。纯标签精简仅 3.3%，路径去重 4.5%，预算口径统一后才到 20%。本版按实测口径落地，未按初估口径承诺。
- **验证**：全量并行自测 4150 通过 / 0 失败（kom 子进程 2987 次，6 worker）。

## 0.0.118 — 2026-12-05

### 新增：全局层同步体检（`kom sync`）

- **背景**：项目层早已有 `doctor --team` 防「个人层 / 本机状态误入库」，全局层却零防护——`kom init --global` 不生成 `.gitignore`（`ensureLocalIgnored` 只管项目仓库根），而 sync-guide 方案 B 直接教 `git add .`，会把 `local/`（个人待审偏好、hook 与控制台备份、判噪与压测账本）和 `run/`（跨工作区登记，含他机 pid / host）整片提交进历史。云盘方案下的冲突副本（`profile (副本).md`）此前也只写在文档里靠人发现，代码零检测。
- **命令**：新增只读命令 `kom sync [--json]`（`scripts/lib/sync.mjs`）。**git 面**：先探 `git --version`（git 不可用与「不是仓库」分开报）；全局层落在父仓库里时 git 面不适用、只做文件系统面并说明（否则会把别的项目的脏状态报成记忆层问题）；未提交改动按「记忆内容 / 个人层与本机状态」分两堆；领先落后取 `rev-list --left-right --count @{u}...HEAD` 且**不 fetch**（落后数只反映上次 fetch，输出照实说明；无上游如实说明）；已入库的 `local/` / `run/` / `.*.tmp-*` 报阻断；`.gitignore` 覆盖用 `git check-ignore --no-index` 实问，不读文本猜。**云盘面**：扫五种冲突副本命名（序号 / 中文「副本」/ Dropbox `conflicted copy` / Syncthing `.sync-conflict-…` / `.conflict`），**配对原文件存在才升级为阻断**——用户真名文件带括号时不误报；`local/` 下的副本只提示。
- **边界**：只报告，不 pull / push / commit / 合并，也不写 `.gitignore`；不调 `noteVer`、不取锁，跑完项目层 MEMVER 与 last-read 指纹不变；`KOM_READ_ONLY=1` 放行。退出码：存在阻断项（已入库的个人层、已配对的冲突副本）退出 1；未提交 / 未推 / 落后 / 缺 ignore 只提示、退出 0——那是常态在途状态，判失败会让人不敢跑。全局层仍刻意不做 MEMVER / 指纹协议（沿用 sync-guide 裁定），冲突副本的合并是语义判断，交给人。
- **文档**：SKILL 中英脚本块、README 中英命令表、command-reference 新增「全局层同步体检（sync）」节；sync-guide 方案 B 补「先建 `.gitignore` 再 `git add .`」与换机前后各跑一次 `kom sync`，冲突副本条目指向本命令。
- **验证**：新增组 201（30 断言 / 27 次 kom 调用）：非 git、git 干净与无上游、领先落后各 1 笔、未提交分堆、个人层已入库退出 1 与 JSON 计数、ignore 未覆盖与补齐、五种副本命名与配对/不配对/个人层三态、父仓库不误报、只读模式放行、零写副作用（lastver / 共享层 / MEMVER 三不变）、开关适用性拒收。

## 0.0.117 — 2026-12-03

### 修复：审计查出的三处机械漏检，与一处指错命令的提示

- **问题**：0.0.103~0.116 那批「复审驱动」修复本身质量不差，但三处校验/收敛逻辑存在**静默漏检**——校验器自己漏掉对象、收敛器猜错日期语义、候选器把同行信号吞掉，都属于「不报错但少做事」的形态，比抛错更难发现。另有一处 CAS 提示建议了当前命令不接受的开关。
- **action SHA 校验器漏引号（`check-actions.mjs`）**：`uses:` 的值在 YAML 里可以加引号（`uses: "actions/checkout@<sha>"`），旧正则只认裸写，加了引号该 action 就整条漏出校验面——「校验通过」是假的。现两种引号形态都收，ref 遇空白/引号/`#` 即止（行尾注释不再被算进 SHA）；行首注释 `# uses:` 天然不匹配。同时新增 `--root <dir>`，让校验器能在沙箱里跑（否则这条修复无法写测试）。
- **意图到期猜错日期语义（`tidy.mjs`）**：旧实现把「行尾任意日期」当意图日期，`- 见 docs/plan/xxx（2026-11-20）` 这类参考资料日期会在 7 天后让活条目被搬进「## 已过期的下一步」，且归因报成「意图过期」。现只认显式 `(due:YYYY-MM-DD)`（全角/半角括号与冒号都收）与「接自焦点」换防日；裸日期不再参与。**行为变更**：升级后靠裸日期被判过期的条目不再自动搬走，需要机械收敛请在条目上写 `(due:...)`。
- **经验候选同行互相遮蔽（`reflect-read-extra.mjs`）**：收录判定用 `includes` 子串比较，`prefs` 会被 `prefs.mjs` 的收录误判成「已收录」；且循环里用 `return` 而非 `continue`——一行并列多个标识符时，第一个已收录就整行跳过，同行的新信号全部丢失。现改为词元 Set 比较（按非 token 字符切分，中文即分隔符）+ `continue`。
- **CAS 提示指错命令（`args.mjs` / `memory.mjs`）**：拒写文案统一建议「带当前指纹 `--if-ver <ver>` 强写」，但 `tidy` 的开关表里没有 `--if-ver`，照着提示做会撞上「开关不适用于 tidy」。现由 `assertSwitches` 单点记录当前命令是否接受 `--if-ver`（`args.canForce`），文案按能力分支：支持的给强写指纹，不支持的指向唯一可行路径（`kom recall` 重读后重跑）。未登记命令保守取「支持」，不剥夺既有路径。
- **验证**：check 136/136；新增组 199（引号形态 / 注释行不参与 / 未登记被拦 / 裸日期不判过期 / 全角 due / 同行不遮蔽，14 条）与组 200（tidy 不给 `--if-ver`、log 必须给，5 条）；两处修复均做过回滚验证（改回旧实现后对应断言必红）；G32 夹具同步为显式 `(due:)` 并新增「裸日期不判过期」断言；全量并行 4120/0（294.0s）；`kom build --check` 通过（112 交付物）。

## 0.0.116 — 2026-12-03

### 新增：决策/日志的 commit 锚点（HM-04，借鉴 Hy-Memory 的版本演化链）

- **问题**：日志与决策条目不记写入时的提交，「这条决定后来被改动过吗」只能靠人翻 git log；decisions 有废弃互链，但无法机械回答“锚定文件是否已被后续提交改过”。
- **日志锚点**：`appendLog` 在条目下自动附 `  commit:<短 SHA>`（`git rev-parse --short HEAD`）。语义是**写入基线**——写入时点之前最近一笔提交，不是「本条所在提交」（日志写在提交之前）；非 git / 无提交静默省略。子行缩进随父条目，tidy 搬移与 drift 的「完成」段同文比对只认父行，零影响。
- **决策锚点**：`decisions.md` 条目可加一行 `- 锚点：<路径>[#符号], <路径2>`（模板已写用法）。新增 `kom drift --anchors`：代码/配置类决策（正文出现 `*.mjs/js/json/yaml/yml/ps1/sh/bat/cmd` 路径）缺锚点、锚点路径失效、锚点文件在条目日期后被提交改过 → 分类提示；有失效或后续修改时退出码 2；`drift.skip` 含 `anchors` 可整体关闭。
- **实现口径**：一次 `git log --since=<最早锚点日期> --name-only` 批量取「提交 → 文件」再内存匹配，不逐条 spawn；只校验文件存在，不校验符号名（函数改名会误报，符号语义留给 agent）；业务/流程类决策不参与；不自动推断 diff 属于哪条决策，不自动废弃。
- **验证**：check 134/134；新增组 198（git 带 SHA / 非 git 省略 / 三类提示 / skip 关闭）；全量并行 4100/0（195.8s）、串行 4100/0（769.8s）；本仓回填 2 条真实锚点，`kom drift --anchors` 命中 `scripts/lib/loops.mjs` 被 `c478950`（HM-01）改过。

## 0.0.115 — 2026-12-03

### 新增：可复用经验条目层（HM-03，借鉴 Hy-Memory 的 Working Experience）

- **问题**：日志里反复踩过的坑只躺在当天报告里，换个会话就重新踩；`conventions.md` 只有“约定”，没有一个“已解决过的坑该怎么绕”的沉淀位。
- **做法**：`templates/project/conventions.md` 新增 `## 经验 / 反模式` 分区，条目固定四段——适用 / 做法 / 边界 / 置信度·验证日期。**不新增顶层文件**：conventions 已在 search、recall 别名与 doctor 文件集里，挂分区即天然可检索，不动 MEMVER 口径与安装布局；旧项目缺该分区时按需手工补，不强制迁移。
- **检索标注**：`kom search` 命中该分区的条目时，状态行标「· 经验」，让“沉淀过的经验”和普通约定在结果里可区分。
- **待沉淀候选（只报告不写入）**：`kom reflect` 新增检测——扫近 `reflect.expCandidateDays`（默认 30）天日志的「结论 / 踩坑」分区，反引号标识符 / 裸错误码在 ≥ `reflect.expMinDays`（默认 2）个不同日期重复出现、且经验分区未收录 → 列为候选（最多 10 个，带天数与证据行）。扫描量行新增 `待沉淀经验 N 日报/M 条结论`。**不自动落盘**：经验条目要四段语义，机械写只会造噪音；收录判定收集全部同名经验分区（模板样例 + 后来追加的分区都算），只认第一个会漏判。
- **验证**：check 133/133；组 78 参数数 49；新增组 197（模板分区 / search 标注 / reflect 候选出现与收录后归零 / boot 不注入经验正文）；全量并行 4085/0（197.1s）、串行 4085/0（787.3s）。

## 0.0.114 — 2026-12-03

### 新增：任务连续性基准（HM-02，借鉴 Hy-Memory 的 CMB 思路）

- **问题**：现有 bench 全部测检索召回（seed-300 / norm-12 / paraphrase-16/28），没有衡量「中断后新会话能否接着干」——而那正是记忆对用户的承诺。
- **做法**：新增 `docs/quality/bench/continuity-short.jsonl`（30 题：12 条取自本仓真实日志与接力棒脱敏，18 条合成覆盖过期陷阱/活环/多任务交错）与 `scripts/bench-continuity.mjs`（开发设施，不进安装包）。每条用例给一份预置记忆层，在隔离沙箱跑 `kom boot`，**只在启动注入面**判定 must（必须命中）与 mustNot（不得出现，如过期任务）锚点；判分是字符串集合，可复算、不调 LLM。`--answers` 可接真实模型回答，`--self-check` 自证判分对「命中/缺失/告警/无关」四态均可区分。
- **夹具口径**：接力棒小于摘要阈值（6KB）时自动填充到阈值以上，走真实摘要通道（焦点 + 下一步前 12 条 + 现场 + 7 天日志摘要）；日志支持 `@today` 占位，静态语料不会随日期失效。
- **接入**：首跑 30/30 命中、0 假告警，基线落 `continuity-short.baseline.json`；CI 加「报告模式」步骤（不带 `--gate`），观察一周稳定后转门控；`bench-continuity.mjs` 登记 dev 白名单，交付物仍 112 个。
- **验证**：check 132/132；新增自测组 196（语料校验 / 指标计算 / answers 模式 / gate 前置）；全量见当次提交。

## 0.0.113 — 2026-12-03

### 新增：「下一步」意图过期与降级（HM-01，借鉴 Hy-Memory 的 INTENTION 过期语义）

- **问题**：`.keep-memory/open-loops.md` 的「下一步」纯追加，本仓实测 68 个列表行，而 recall 摘要只注入前 12 条——新旧条目公平争夺同一预算，失效意图永久占位。
- **做法**：新增配置 `tidy.intentDueDays`（默认 7，范围 1–365）。`kom tidy` 把超过到期日仍留在「下一步」的条目移入文件内 `## 已过期的下一步` 历史分区，行尾标 `[已过期 YYYY-MM-DD]`，原文与缩进子行原样保留、可捞回。到期判定：显式 `(due:YYYY-MM-DD)` 优先，否则按条目自带日期加缓冲天数推导；无日期条目不机械移动；含待验收/待拍板的活环不移，仍在「下一步」保留露面权。
- **边界**：历史分区标题刻意不以「下一步」开头，`recall` 与 `loopsStats` 的 `/^##\s*下一步/` 不会误认，过期条目不再计入「前 N/M」注入计数；既有「接自焦点」快照仍走 `tidy.days`（3 天）归档轴，行为零变化；`loops.mjs` 的判重剥离同步兼容尾部日期与 `(due:)` 标记，避免重复归档。
- **验证**：check 130/130；tidy 主组 76 条断言全过（新增 15 条）；全量并行 4063/0（206.6s）、串行 4063/0（771.8s）；真实接力棒 dry-run 意图过期 0 条（未误伤）；`kom build --check` 通过（112 交付物）。

## 0.0.112 — 2026-12-03

### 修复：钉死的 action SHA 是错的，CI 在真机上必红

- **根因**：`.github/workflows/ci.yml` 里 `actions/setup-node` 的 commit SHA 从 0.0.84（`58e5369`）起就是错的——写成 `49933ea5288caeca8642cc1e84afbd3f7d5fe67b`，真实值是 `49933ea5288caeca8642d1e84afbd3f7d6820020`（第 21–22 位 `cc` 与 `d1` 颠倒）。2026-12-03 首次推 GitHub 后 CI 六个 job 全部卡在 “Set up job”，报 `Unable to resolve action actions/setup-node@49933ea5…`。
- **为什么一直没被发现**：自测组 104 只断言“形如 `@[0-9a-f]{40}`”——形似而非真实。129 项语法检查、4049 条自测全绿，远端一跑就死。开发仓的 CI 在 Gitee，从来没人跑过 GitHub Actions，这个洞藏了 27 个版本。
- **修复**：三处引用同步改为真实 SHA——主 CI `.github/workflows/ci.yml`、发布仓模板 `docs/release/ci.yml`、工作流模板 `templates/github/kom-memory-check.yml`。
- **防复发**：新增 `scripts/check-actions.mjs` 与 `.github/actions-lock.json`。默认模式离线比对——扫描 `.github/workflows/`、`docs/release/`、`templates/`、`action.yml` 里所有 `uses: owner/repo@ref`，每个 ref 必须形如 40 位 SHA 且登记在锁文件里，未登记即失败；`--refresh` 才联网向 GitHub API 逐条确认真实存在并回写锁文件（同一 action@sha 只问一次，任一失败则锁文件保持原样）。CI 因此不依赖外网与 API 配额。`npm run check` 已改为先跑语法检查再跑它。
- **踩坑**：本机 Node 24 直接 `fetch` api.github.com 报 `unable to verify the first certificate`，需 `node --use-system-ca`——这是本机证书链问题，不是脚本问题，CI runner 上无此现象。
- **重导出会删掉发布仓的 .git**（同日发现并修）：`scripts/export-release.mjs` 覆盖上一次导出时用 `fs.rmSync(out, {recursive:true})` 整目录删——而发布目录首次导出后就 `git init` 过，整目录删等于连版本历史一起抹掉，下次提交成了孤儿仓。改为逐项删除并跳过 `.git`。
- **真机结果**：发布仓 CI 第 1 次（0.0.111）六个 job 全红，第 2 次（0.0.112，`14f4b87`）六个 job 全绿——ubuntu-latest / windows-latest × Node 18 / 20 / 22，`doctor`、`build`、`build --check` 三步全过。这是本项目第一次在真实 GitHub Actions 上跑通。

## 0.0.111 — 2026-12-03

### 发布准备：纯化交付物并拆出独立发布仓

- **交付物白名单收窄**（`scripts/lib/deliverable.mjs`）：新增 `DEV_ONLY_PREFIXES` 与 `isDevOnlyDeliverable()`，`isDeliverable()` 改为「白名单正则命中 且 不是开发设施」。此前 `scripts\/.+\.mjs` 一把收全部脚本，自测、基准、语法检查、质量记分、发布导出都被装进 `dist/skill` 与每个宿主的技能目录——使用者永远跑不到，却要跟着拷贝、比对、占磁盘。安装包从 157 个交付物降到 112 个（2.09MB → 1.12MB）。用前缀判定而非逐个列名：将来新增的 `selftest-*.mjs` 自动排除，不靠人记得改清单。
- **新增自测组 195**（`scripts/selftests/groups-ah.mjs`，54 条断言）：钉死这条边界——12 条 dev 路径必须 `isDeliverable===false` 且被判 dev、10 条运行时路径必须为交付物、10 条仓库文件必须不是、未登记的 `scripts/selftests/**` 也要自动排除；行为级再验真实 `listDeliverables` 无 dev 泄漏，端到端验 `kom build` 产出的 `dist/skill` 里没有 dev 文件与 `scripts/selftests` 目录，且清单文件数与交付物清单一致。
- **新增 `scripts/export-release.mjs`**：导出「纯 skill 发布目录」，供推到独立的发布仓库。以交付物白名单为唯一来源（不是“拷贝后删掉”，而是“根本不在清单里”，结构上不可能漏删），再补 7 个发布专用文件：`SKILL.en.md`、`README.md`、`README.en.md`、`CHANGELOG.md`、`LICENSE`、`action.yml`、`.github/workflows/ci.yml`；生成 `.gitignore` 与标记文件 `.kom-release.json`（记录来源提交、是否脏工作区、版本、文件数）。README 按分区标题切掉「开发与自测」/「Development」整节（结构一改就报错，不静默漏删），`package.json` 的 `scripts` 只留 `doctor`（其余命令指向的 dev 文件不在发布目录）。支持 `--out` / `--owner` / `--force` / `--no-verify`；拒绝导出到仓库内部；只覆盖带标记的上一次导出；落地前对 dev 路径做兜底断言；导出后自动在临时 `KOM_HOME` / `KOM_TOOLS_HOME` 里跑 `build` → `build --check` → `doctor`，全绿才返回 0。
- **新增 `docs/release/ci.yml`**：发布仓库专用工作流（导出时复制为 `.github/workflows/ci.yml`），矩阵 ubuntu-latest / windows-latest × Node 18 / 20 / 22，只跑 `doctor`、`build`、`build --check`——发布仓没有 `npm test` 与 `bench-gate`。
- **新增 `docs/release/README.md`**：发布流程文档，含交付物／开发设施／仓库文件三类边界表、导出参数、首次发布步骤、后续发版六步、发布仓 CI 说明，以及“发布仓是产物不是分支，改动会随下次导出被覆盖”。
- **README 中英各加「发布」节**，指向 `docs/release/README.md` 与导出命令。
- **回归**：check 127/127；组 195 54/0；全量自测并行 4049/0；`build --check` 通过（112 交付物 · v0.0.111）；导出实盘 120 个文件（112 交付物 + 7 发布文件 + `.gitignore`），导出目录自检三项全过。

## 0.0.110 — 2026-12-03

### 发布准备：许可证与仓库元数据

- **新增 `LICENSE`**（MIT，`Copyright (c) 2026 XueQiang <brokensnow@163.com>`）。用户拍板选 MIT 而非 Apache-2.0：纯工程工具无专利主张，且分发形态是“被宿主技能目录加载 + 被 composite action 引用 + 被多家 IDE 接入”，Apache-2.0 的 NOTICE 保留与修改标注义务会给企业法务多加一道流程；GPL/AGPL 的 copyleft 会传染到宿主配置与用户项目目录，商业宿主会拒绝集成；CC0/Unlicense 无专利条款且企业法务不认。
- **`package.json` 补元数据**：`"license": "MIT"`、`"author": "XueQiang <brokensnow@163.com>"`。`"private": true` 暂保留——npm 发布仍是 `decisions.md`（2026-11-18）拍板的“暂缓”，本次只解决源码可见性，不承诺上架 npm。
- **新增 `.mailmap`**：历史三种签名（`mio <1452081822@qq.com>`、`mio <mio@qq.com>`、`xue_mio <brokensnow@163.com>`）归一为 `XueQiang <brokensnow@163.com>`；`git log --format='%aN <%aE>'` 现已只剩一种身份。
- **README 中英各加 License 段与语言互链**，安装节补 `git clone` 路径（此前只写技能目录 + junction 方案，没有仓库来源）。
- **自测去掉两处环境依赖**：B12 不再写死检出目录名 `keep-one-memory`（改取 `KOM_DIR_FOR_TEST` 的 basename，否则 CI 检出目录换名或临时克隆时“把路径改坏”这步静默失效，用例变假红）；B21 的“仓库外真实目录”探针改用 `outsideTmpProbe()`，仓库本身被克隆进系统临时目录时退到用户主目录——此前两边都在 tmp，写入护栏按设计不触发，用例整组变红。
- **自测里的假令牌改成分段拼接**（`ghp_`／`xoxb-`／`AKIA`／`sk-` 各一处），拼出的字符串仍满足 `scripts/lib/harvest.mjs` 的脱敏正则下限，脱敏断言照旧生效；目的是避开 GitHub 推送保护对这些字面量的拦截。

## 0.0.109 — 2026-12-02

### 重构：复审遗留的五项低风险重复（审查 CR-019）

- **闭环残留分区单点**：`batch.mjs` 新增 `residueSection()`（`sectionBounds` + 精确 `^##\s*闭环残留\s*$`），`residueLines`／`addResidueLine`／`batchAddCard`／`batchSubResidue --clear` 四处不再各抄一遍“找分区头 + 找下一个二级标题”的循环；缺分区时仍按原逻辑自愈追加。正则保持 `\s*$` 精确收尾，`## 闭环残留（旧）` 这类同名前缀标题不会被误命中；标题里的空白走 `\s*` 与全仓 `sectionBounds(lines, /^##\s*<标题>/)` 口径一致，也不再在 `markdown.mjs` 之外内联分区边界正则。
- **doctor 渲染表驱动**：`renderInstall` 的十路 `if` 级联改为「状态 → 渲染函数」表，静默态（未安装／待链接／待拷贝）显式列出，未知状态落进“拷贝过期”兜底；所有文案逐字保留。
- **status 分节返回值**：`statusGlobal`／`statusProject` 改为 `return` 自己算出的字段，`runSections` 统一并入 `ctx`，不再由各节就地往共享 `ctx` 上挂属性；输出顺序与退出码不变。
- **配置事务恢复单点**：`setParam`／`unsetParam` 内重复的 `recoverConfigTransaction` 删除，只保留命令入口（`cmdConfig` 的 set／unset，均在锁内、CAS 之前）与 `commitConfigChange` 的 catch 回滚路径。恢复仍排在 CAS 之前：它会把 `config.json` 改回事务前内容、指纹随之回到崩溃前读侧看到的那一版，因此“读 → 崩 → 直接重试”不必强制重读；挪到 CAS 之后会让这条既有承诺失效（实验确认 G169 变红）。
- **realpath 兜底单点**：`io.mjs` 新增 `realOrResolve`（失败退回 `path.resolve`）与 `realOrNull`（失败返回 null）两档语义，`base.mjs` 再导出；`deliverable`／`deploy-inspect`／`doctor`／`host-write`／`install`／`wire`／`hooks` 里手抄的 `try { realpathSync } catch { resolve }` 全部替换。
- **回归**：新增组 190–194，先红后绿（首轮 G191／G193 红，根因分别是 doctor 漏 import 与测试自身的调用点计数/时序）；并行全量 3995/0（310.4s）；串行全量 3995/0（976.3s）；check 127/127；build --check 通过（157 交付物 v0.0.109，指纹 2b3f1c787b56）。

## 0.0.108 — 2026-12-02

### 修复：复审发现的安全与边界回归

- **CR-016 补强**：终端净化从各命令的显式输出点提升为全局输出层（`scripts/lib/terminal.mjs`），在 `kom.mjs` 解析参数前包装 `console.*` 与 `process.stdout/stderr.write`；所有命令（含 `batch list`、`improve`、`lifecycle`、错误输出）统一移除 OSC／DCS／CSI／单独 ESC／NUL／DEL／C1，保留换行、制表与 Unicode 可见文本。
- **CR-010 补强**：doctor 对“链接指向其他目录”给出明确诊断，不再误报为“普通拷贝且已过期”；copy 型 junction 不可达分支删除；`deployFix` 对所有权问题只提示人工删除重装，不提供 mklink 覆盖。
- **CR-004 补强**：`kom build` 重建自身 `dist/skill` 时允许“缺 `scripts/kom.mjs`”的不完整自有拷贝，仍拒绝外站链接、普通文件与不可读内容；install／console 的所有权校验保持严格。
- **CR-009 补强**：日志直读路径区分“空文件”与“读取失败”（`md === null`），空日志不再出现在“读取失败 N 文件”。
- **CR-015 补强**：审批回执迁移按字段校验（`file`／`hash` 必须为非空字符串），删除 `undefined` 字符串哨兵；合法含 “undefined” 的文件名不再被误丢。
- **回归**：新增组 185–189，先红后绿；并行全量 3934/0（394.3s）；串行全量 3934/0（907.3s）；check 126/126；build --check 通过（156 交付物 v0.0.108，指纹 8057174e00eb）。

## 0.0.107 — 2026-12-02

### 重构：部署检查与状态报表收敛（审查阶段五）

- **CR-010**：新增共享部署 inspector，doctor／improve／console／install 统一使用 live `editorSkillTargets` 与 `skillMode`；妙手动态多账号根每次重新枚举，copy-only 宿主只收到拷贝建议，link 宿主才出现 junction 命令。
- **CR-018**：`cmdStatus` 与 `cmdDoctor` 拆为分节检查器，`report.mjs` 统一问题／警告计数与退出码；`dirManifest`／`listDeliverables` 共用 `deliverableReadError`；`base.mjs` 收敛为组装层，注册表、运行时与文件／错误原语下沉到 `editors.mjs`／`runtime.mjs`／`io.mjs`，`WRITE_EPOCH` 保持活绑定。
- **回归**：新增组 181–184，先红后绿；相关旧组 1557/0；check 124/124；并行全量 3914/0（318.6s）；串行全量 3914/0（1113.7s）；build --check 通过。

## 0.0.106 — 2026-12-02

### 修复：安全与跨机器加固（审查阶段四）

- **CR-013**：harvest 脱敏规则补齐 GitHub（`ghp_`／`github_pat_` 等）、GitLab（`glpat-`）、Slack（`xox[baprs]-`）、Google（`AIza`）、Stripe（`sk|pk|rk_live|test`）、npm（`npm_`）与 Anthropic（`sk-ant-`）常见令牌前缀，并覆盖 `api_key`／`token`／`secret`／`password` 等结构化凭据赋值；私钥块仍优先整行替换，普通文本 `token bucket`、`sk-learn` 不误伤。
- **CR-016**：新增终端输出净化层，`ok`／`info`／`warn`／`fail` 与 search／reflect 报告统一移除 OSC、DCS、CSI、单独 ESC、NUL、DEL 与 C1 控制字符，保留换行、制表与 Unicode 可见文本；记忆原文不改写。
- **CR-017**：判噪表与学习表改用 null-prototype 对象，`__proto__`、`constructor` 等键按自有属性安全读写，不再触发原型 setter；判噪、学习、列表与导出路径一致。
- **CR-008**：MEMVER 缓存增加记忆层目录签名（相对路径、类型、大小、mtime、链接目标），外部编辑后默认读取即失效；`assertVersion` 与控制台强制 `fresh` 重算，写前校验不再使用陈旧缓存。
- **CR-015**：审批回执迁到随全局层同步的根文件 `GLOBAL_HOME/pref-approvals.jsonl`，读取不再按 host 过滤；`wire` 与审批命令把存量 `local/pref-approvals.jsonl` 按内容哈希一次性迁移并写 marker。纯读派生（recall／doctor 的内联比对）在根文件缺失时回退读旧 `local/` 回执，不触发迁移写盘。
- **回归**：新增组 176–180，先在旧实现上 17 通过／24 失败判红，再逐项转绿；同步反转 G151“跨主机不内联”旧断言并更新 O6 缓存断言。组 176–180 47/0，相关旧组 117/151/163、43/47/74/77/101 全绿；check 118/118。并行全量 3886/0（242.5s）；串行全量 3886/0（780.5s）；build --check 通过。

## 0.0.105 — 2026-12-02

### 修复：行为正确性与可观测性（审查阶段三）

- **CR-006**：`boot`／`capture` 的 hook 所有权正则收紧为安装器生成的精确参数集（`[--entry=<注册表宿主>] --format=json|plain`、`[--entry=<注册表宿主>] --hook`）；`--format` 前出现任何其他参数即视为用户自定义，安装、卸载与 status 不再误删。旧版无 `--entry` 的命令仍按迁移路径识别并替换。
- **CR-011**：`batch residue --clear` 先定位“闭环残留”分区，只在区间内清除目标卡号前缀的条目；其他分区、其他卡号与说明文字不受影响。
- **CR-012**：`KOM_READ_ONLY=1` 下 `kom ui` 只允许 `--out -`（stdout），缺省产物路径与任何显式文件路径一律拒写并说明原因。
- **CR-009**：reflect 快照按文件保留读取错误，`scan.unreadable` 与报告“读取失败 N 文件（名单）”显式呈现；快照类检测器与日志直读路径都计数，同一份日志被缺词与漏检各扫一次时按文件名去重，部分／全部不可读时不再输出误导性的“零候选”。
- **CR-014**：capture 按 porcelain 状态码记录删除态 `{ path, deleted: true }` 与重命名来源 `renamedFrom`，不再用 `stat` 过滤删除；散场“本场动过”判定同样接纳删除态。
- **回归**：新增组 171–175 与 `read-failure.cjs` 故障注入夹具，先在旧实现上逐组判红，再验证修复；相关 hook／批次／面板／反思／散场分组通过；并行全量 3838/0（209.1s）、串行全量 3838/0（760.5s），check 117/117，build --check 通过。

## 0.0.104 — 2026-12-02

### 修复：配置写侧与记忆层路径边界（审查阶段二）

- **CR-002**：配置读改写统一严格读取；只有不存在可按空配置处理，EACCES／EISDIR／占用等错误拒写，原配置不再被空对象覆盖。
- **CR-005**：`set`／`unset` 引入本地事务记录与恢复流程；配置和调参账本任一提交失败都恢复到事务前，进程中断后下一次 `config set`／`unset` 先恢复再 CAS，重试不重复记账。
- **CR-003**：项目层发现、孤儿恢复、`init` 和统一写前校验解析 realpath；项目外记忆层一律 fail closed 并给迁移提示，项目内合法链接仍可用。
- **回归**：新增组 168–170，先红后绿覆盖权限／目录占位、账本写入失败、进程中断恢复、项目外 junction、写前复校验与项目内链接；相关配置／初始化／写侧分组通过；并行全量 3786/0、串行全量 3786/0，check 116/116，build --check 通过。

## 0.0.103 — 2026-12-02

### 修复：部署完整性与拷贝事务（审查阶段一）

- **CR-007**：清单与拷贝统一遍历器，目录读取失败进入 `unreadable`；构建前严格预检并暂存换入，安装与比较不再把不可读目录当成空目录或过期拷贝。
- **CR-001**：技能路径为普通文件、非自有目录或内容不可读时统一拒绝自动覆盖；控制台计划、应用前校验和直接安装共享目标保护，普通文件不会再被递归删除。
- **CR-004**：直接安装、控制台修复与构建复用同文件系统暂存替换原语；复制或 rename 失败保留并恢复旧副本，任一技能目标失败时 `kom install --link` 汇总目标并非零退出。
- **回归**：新增组 165–167，先红后绿覆盖目录不可读、构建保留旧包、普通文件占用、复制／换入失败恢复、重试与安装失败退出码；并行全量 3755/0、串行全量 3755/0，check 115/115，build --check 通过。

## 0.0.102 — 2026-12-02

### 新增：Step Code 宿主接入

- **为什么**：StepFun Step Code 桌面版把全局指令与用户级技能都放在 `~/.stepcode/agent` 下，
  注册表没有这一行时，`kom wire` / `install --link` / `kom doctor` 都不会维护它。
- **接入**：注册表新增 `dir: '.stepcode'`、`file: '.stepcode/agent/AGENTS.md'`、`skillSub: 'agent/skills'`。
  内核先读 agentDir 下的 `AGENTS.md` 作为全局上下文，用户级技能从 `agent/skills` 自动发现。
- **安装形态**：内核枚举技能目录时对符号链接改用 `statSync` 兜底，junction 可直接用，不需要码道式目录拷贝。
  它还会自动扫描 `~/.agents/skills` 与 `~/.claude/skills`，通用入口装过的技能同样可见。
- **hooks**：没有文件式 hooks 配置，等价自动化只能由扩展的 `tool_call` / `tool_result` / `input`
  事件实现；本次不接，`hook --target` 清单不变。
- **文档与自测**：README 中英与 `references/command-reference.md` 同步；组 A 新增「wire 写入
  `~/.stepcode/agent/AGENTS.md`」的回归断言。

## 0.0.101 — 2026-12-02

### 优化：SKILL.md 入口结构（细节下沉 references）

- **为什么**：SKILL.md 每次技能触发都整篇进上下文。原 RECALL 一节把各宿主 hook 的配置格式、事件限制、
  妙手 App Extension、Kimi 桌面版私有技能根等安装细节全堆在开场流程里，与
  `references/command-reference.md` 重复约一半；「按需加载」导航表放在文末，模型要先读完整篇才看得到
  该按需读什么。
- **结构**：按「何时用 → 版本规则 → 按需加载 → 三时刻执行 → 产出标准 → 背景资料」重排；导航表前置，
  宿主安装差异压缩为指针，保留「主动提议安装」行为条款；脚本全表保留（命令可发现性）。
- **镜像**：同步精简 `SKILL.en.md`，主分区、标题与代码块数量与中文一致（组 104）。
- **体积**：中文入口 24.0KB → 20.1KB，回到 24KB 预算内并留出余量。
- **回归**：组 102（骨架 / 版本 / 体积）、组 104（英文镜像）、组 111 C12（主动开口）通过；
  `kom build` 重建 `dist/skill` 并 `--check` 一致。

## 0.0.100 — 2026-12-01

### 新增：标准安装包 dist/skill

- **为什么**：仓库有 148MB（docs、自测、`.git`、`.scratch`），而宿主只需要一小撮运行时交付物。
  以前每次安装都要现场遍历仓库筛一遍，拷贝安装点再逐文件哈希比对一次；装得越多、仓库越大，
  这套动作越慢，两边口径也越容易漂移。
- **构建**：新增 `kom build`，把交付物铺成自包含的 `dist/skill/` 单一目录，并写
  `dist/skill.manifest.json`（schema / version / builtAt / count / digest / 逐文件哈希）。
  `kom build --check` 供 CI 或安装前自检：不一致即退出 1。
- **安装源单点**：`install --link` 与 `kom console` 的链接/拷贝计划都以 `dist/skill` 为源
  （构建且新鲜时），否则退回仓库整目录；已指向仓库本体的老 junction 继续算合法接入。
- **体检基准**：`kom doctor` 以 `dist/skill` 为比对基准并回显安装包指纹；安装包过期时把基准退回
  仓库整目录并点名差异——不会静默拿旧包当基准。
- **包内补齐 `package.json`**：`version()` / `drift` / `pending` 都读它，装到别处的技能要能独立跑；
  交付物白名单同步收进 `package.json`。
- **回归**：新增组 164（未构建退回仓库 → 构建 → 链接/拷贝都以 dist 为源 → doctor 基准 →
  过期检测与基准回退 → 重建恢复）。

## 0.0.99 — 2026-12-01

### 新增：华为码道改为真实目录拷贝安装

- **为什么**：码道桌面版列技能走 `readdirSync(skills, { withFileTypes: true }).filter(e => e.isDirectory())`，
  Windows junction 的 `Dirent.isDirectory()` 为 `false`，0.0.97 建立的链接在客户端技能列表里根本不可见。
  未登记 `skills.local.json` 的技能还会被 `filterDeletedSkills` 二次过滤。
- **拷贝安装**：`base.mjs` 注册表新增 `skillMode` 字段，码道置为 `copy`。`install.mjs` 按模式分流：
  拷贝型缺目录报「待拷贝」、遇到链接报「链接不生效」、真实目录按交付物清单报「拷贝一致/拷贝过期」；
  `applySkillCopy` 只覆盖自有拷贝（缺 `scripts/kom.mjs` 的目录一律拒绝），删除 junction 时只摘链接不动本体。
- **控制台**：为拷贝型宿主生成 `skill-copy` 修复计划，新增 `dir-copy` 变更类型（预演差异、整树备份、
  逐文件哈希复核、失败回滚），卸载走 `dir-delete`。`kom install --link` 同样按宿主模式选择链接或拷贝。
- **交付物口径下沉**：`deliverable.mjs` 统一 `SKILL.md` / `config.defaults.json` / `scripts` / `references` /
  `templates` 白名单，doctor 与 host-write 共用，避免整仓 148MB 被复制。
- **doctor**：拷贝型宿主遇到 junction 直接判「技能列表不会出现」并给出重拷贝指引；真实拷贝一致时报正常形态。
- **回归**：重写组 162（待拷贝 → 计划 → 拷贝 → 拷贝过期重铺 → junction 原地换真实目录 → 卸载），
  新增组 163（doctor 判 junction 不可见、`install --link` 走拷贝）。

## 0.0.98 — 2026-12-01

### 修复：控制台“确认应用”在嵌入沙箱中无反应

- 去掉 `window.confirm` 原生确认框——控制台可能运行在 WebView/侧栏沙箱里，原生对话框被静默忽略，点击按钮只会返回 `false`，表现为“确认应用”毫无反应。按钮本身即用户对当前差异的明确确认，点击后直接进入备份、哈希复核与写入流程。
- API 返回 401（控制台重启导致旧页面令牌过期）时提示并自动刷新页面，避免旧标签页停留在失效令牌上。
- 回归：控制台导航探针把 `window.confirm` 模拟为“沙箱中抛错”，确保应用流程不再依赖原生对话框。

## 0.0.97 — 2026-12-01

### 新增：华为码道（CodeArts）宿主接入

- **宿主识别**：`EDITOR_REGISTRY` 新增华为码道条目——配置根 `~/.codearts`，技能根 `~/.codearts/skills`；官方文档中的旧版 `~/.codeartsdoer/skills` 作为兼容技能根只读识别，安装目标仍是 `~/.codearts/skills`。asar 实证 0.2.9 桌面版没有读取全局 `AGENTS.md` 的代码路径，按需加载；其 hook 是 JS/TS 插件，现有声明式安装器不适用，本期不接。
- **健康检查与修复**：控制台自动纳入宿主清单、技能待链接告警与 skill-link 修复计划；应用计划后静态接入转健康。README 补技能目录与路径说明。
- **回归**：新增自测组 162（宿主识别、按需加载、待链接、修复计划应用、旧版 `.codeartsdoer` 兼容）。

## 0.0.96 — 2026-11-28

### 修复与清债：R7 审查批三（P3 清债九卡）

- **R7-07**：`tomlDropBlocks` 删除缝外用户格式逐字节保留——旧实现删块后对全文做 `\n{3,}`/`^\n+`/`\s+$` 三处重写，违反自订契约；缝（块及紧邻空行）收敛到至多一空行，缝外一字不动。
- **R7-09**：DSH 的 `configPath` 补落点校验（必须 resolve 在 profile 内），越界拒装并中文报账，口径对齐妙手账号目录越界检查。
- **R7-10**：`createHostBackup` 半途失败尽力清理半成品目录（rmSync 带重试），错误信息带备份路径——不再积累无 manifest 的孤儿备份目录。
- **R7-11**：batch 事务回滚快照纳入全局 run 登记中心（`runRegistryPath`）——回滚后不再留下已回滚写入的“跨 worktree 在场”残留信号。
- **R7-12**：appendTuning / registerProject / ensurePrefBaseline 三处自主抢的锁随函数返回释放（finally），长驻进程复用不再堵死同键写命令。
- **R7-13**：冷条目扫描量按实存文件计（enumerateEntries 返回 `{ rows, files }`），不再虚报常量 5 文件。
- **R7-15**：editors.json 自定义条目落点在登记面之外时 wire 点名、console 预演 checks 高亮（照写不拦，用户明示路径有效）。
- **R7-17**：库层 47 处 `fail()`（bench/scale/bloat/init/loops/args/harvest/boot）换 `throw userError`，文案与退出码经入口收口后与原行为一致；库层 `process.exit` 清零（剩 console 服务自身生命周期与 base 原语定义），`process.exitCode` 软失败通道按卡口径保留。
- **R7-18**：原语收敛——`samePath` 收敛到 project.mjs 单点（install 私有副本删除）、`KOM_HOME_EXPLICIT`/`KOM_DEBUG`/`keepOrCleanSandbox` 收敛到 base、死代码删除（saveSettings/installToml/uninstallToml/applySkillUnlink）。
- **回归**：全量并行自测 3686/0（无 flaky），`npm run check` 112/112，质量闸 3/3 · 1/1 · 1/1；中途暴露并修复 enumerateEntries 返回值改造的 cmdCold 漏改与两处守卫钉正则（G134 导入列表 / G27 快照窗口）。

## 0.0.95 — 2026-11-28

### 架构：R7 审查批二（hooks 拆分 / 注册关联单点 / reflect 共享解析 / 安全断言行为化）

- **R7-04**：`hooks.mjs` 952 → 591 行——妙手 App Extension 打包器拆出 `hooks-miaoshou.mjs`（286 行，自带锁与事务写，只对外暴露 roots / plan install / plan uninstall / apply / inspect 五入口），Kimi Code 的 `[[hooks]]` 块级迷你解析器拆出 `hooks-toml.mjs`（83 行，纯文本零依赖）；DSH/YAML、CLI、注册表留守。纯移动零行为变化。
- **R7-16**：`EDITOR_REGISTRY` 行上声明 `hook: '<id>'` 成为与 `HOOK_TARGETS` 的关联单点，`editorHookLinkProblem` 双向核验（漏声明 / 重复关联 / 指向未知目标）在模块加载期报错——漏改一张表从 console 按目录匹配不上的静默降级「不适用」，变启动即报错；console 派生改消费声明，顺带删除失去调用方的 `samePath`（三份副本之一）。
- **R7-05**：`buildReflectSnapshot` 一次解析快照供 dup / stale / supersede / lifecycle 四检测器共享——4 文件 × 5 检测器约 20 次重复读与 10 次重复解析收敛为一次；快照为可选参数，improve / 全局层 / ui 既有调用零改动；夹具 A/B 对照 reflect 报告逐字节一致。
- **R7-06**：groups-x 的 C1 式安全断言从源码 grep 改为探针行为断言（新增 `bindLoopback` 运行时核验与 `injectiveFields` 注入字段零消费检查，wrongToken401 / badHost / badOrigin / CSP 已有行为覆盖）；分级表头注释 grep 删除；P7 五入口 / B21 护栏 / F2-c 分级抛错注记为守卫钉（守卫组例外）。
- **回归**：全量并行自测 3665/0（无 flaky），`npm run check` 112/112，质量闸 3/3 · 1/1 · 1/1。

## 0.0.94 — 2026-11-28

### 修复：R7 审查批一（写侧半写窗口 / 长驻锁自愈 / 脱敏正则 / hook 输入上限 / 控制台令牌加固）

- **R7-01**：`pending.writeRecord` 收敛到原子写单点（`writeText`），SessionEnd 进程被强杀不再产生半截 JSON、整场收尾证据不再被丢成 unknown；`writeAtomic` 增设 `atomic-mid` 故障点供强杀用例。
- **R7-02**：锁释放静默失败改显式报账（stderr 警告 + `{ok:false}`，句柄保留），抢锁侧按 `releaseFailed` 标记自愈复用句柄——kom console 长驻进程一次释放失败后不再被自己的活 PID 挡死到重启；同进程对持中锁的再入拒绝语义不变（R08 四场景守护，初版认领过宽已修正）。
- **R7-03**：harvest 脱敏正则改 lookaround 口径，`MY_API_TOKEN` / `AWS_SECRET_ACCESS_KEY` 等下划线连接名不再整行漏检；新增 Bearer（≥12 位且含数字防误伤散文）与 AWS 密钥 ID（AKIA/ASIA）规则。
- **R7-08**：`readHookInput` 分段读取并加 1 MiB 上限，超大 hook payload 按 fail-open 丢弃，不再可被打爆内存。
- **R7-14**：控制台令牌比较改 `timingSafeEqual`（长度不等先短路），401 行为不变，探针补 `wrongToken401` 检查。
- **R7-T01**：`R5-16` 计时阈值按负载定标放宽到 5000ms——静机定向复跑组 157 三次全绿（并行负载下实测最长 2888ms 判环境 CPU 争抢），线性→二次退化仍远超 5s，算法回归兜底不变。
- **回归**：组 110/135/137/154/28 新增负向与边界用例；全量并行自测 3664/0（无 flaky），`npm run check` 109/109。

## 0.0.93 — 2026-11-27

### 功能：本地控制台接入动态记忆看板

- 新增令牌保护的 `GET /api/ui`，直接复用 `kom ui` 的 `collectUiData` 采集当前项目记忆健康数据，不生成中间 HTML、不写记忆层。
- 控制台新增“记忆看板”一级视图，呈现条目统计、文件健康、冷条目、近 30 天活跃度、未收口、Capture 快照与口径；进入视图或重新扫描时动态加载。
- 看板沿用控制台的回环地址、令牌、Host、CSP 与正文转义边界；补充接口鉴权、数据刷新、懒加载、空态、转义和视图保留测试。
- **回归**：目标组 95/135 共 70 条断言通过；完整并行自测 3645/0（无 flaky），`npm run check` 109/109，质量闸 3/3 · 1/1 · 1/1。

## 0.0.92 — 2026-11-27

### 修复：体检汇总、接力棒条数治理与登记册漂移对账

- **K-D01**：`doctor` 区分阻断问题与非阻断警告，汇总输出“问题 N 项 / 警告 M 条”；健康告警不再漏计，退出码仍只由阻断问题决定。
- **K-D02**：`tidy --dry-run` 在下一步条数超过 `budget.nextInjectItems` 时明确报告条数超限与语义收敛候选，不再无条件报告“无需瘦身”；未过期活跃项不自动归档。
- **K-D03**：`doctor` 只读核对登记册 remote 与 Git `origin`、定位缺失与 `INDEX.md` 一句话定位，输出 `projects.md` 行号、登记值、实际值与建议值；无 remote、路径缺失、非 Git 项目不误报。
- **只读辅助**：新增 `INDEX.md` 一句话定位的只读解析供 `doctor` 漂移检查使用，不改登记写入路径。
- **回归**：新增 K-D01–K-D03 负向/边界夹具；全量并行 3641/0、串行 3641/0（无 flaky），`npm run check` 109/109，质量闸 3/3 · 1/1 · 1/1。

## 0.0.91 — 2026-11-26

### 架构：写者登记收敛到真实写盘点

- 删除 `kom.mjs` 的 `WRITER_RULES/recordWriter`，入口只负责解析与分发；`markWriter(proj,cmd,kind)` 成为唯一登记接口，`kind` 改必填。
- log、reflect apply/words、config set/unset、release 在真实写盘后登记；零改动、重复 dismiss、config unset 无覆盖不再制造写者信号。
- reflect 增加 `reflect-after-file` 故障点，验证部分文件写入失败后仍保留登记；内部 appendLog 也按调用方登记，覆盖 focus/batch/reflect 的后续失败窗口。
- dismiss/learn/stale-ok 只写 local/，不再冒充项目共享记忆写入。
- 回归：扩展组 98/129，覆盖零改动、log 无焦点、治理 local-only、config unset no-op、部分失败与入口源码守卫；全量并行与串行均 3613 通过 / 0 失败，串行无 flaky，`npm run check` 109/109，质量闸 3/3 · 1/1 · 1/1，seed-300 与 norm-12 召回基准均 1.000。

## 0.0.90 — 2026-11-26

### 架构：reflect.mjs 按深模块接缝拆分

- `reflect.mjs` 从 1098 行收窄为 92 行 facade，只负责模式互斥、项目解析、分发与兼容导出。
- 新增 `reflect-project.mjs`：项目扫描、报告、候选快照、metrics 与 `--apply` 编排；新增 `reflect-eval.mjs`：eval/replay 与共享评分 helper；新增 `reflect-governance.mjs`：判噪、学习、全局报告与提醒消音。
- `findSupersedeGaps` 移入 `reflect-read-extra.mjs`，只读检测不再留在写侧 facade；recall 仍直接依赖只读面。
- 保留 `cmdReflect(args)`、两个 apply 函数、eval 常量与全局反思等既有导出；ADR、严格通道与错误分级源码守卫同步改指新归属模块。
- 回归：全量并行与串行自测均 3600 通过 / 0 失败，串行无 flaky；`npm run check` 109/109，质量闸 3/3 · 1/1 · 1/1，seed-300 与 norm-12 召回基准均 1.000。

## 0.0.89 — 2026-11-26

### 修复：焦点围栏原文归档与目录回滚链接保真

- 焦点换防只把围栏外的 `>` 行当模板引导；围栏内引用行、空行与围栏标记整体进入旧焦点归档，不再被提到新焦点顶部。
- 宿主目录删除备份记录符号链接目标与类型，回滚按原类型恢复；悬空链接在删除前明确拒绝，外部目标内容与 mtime 不变。
- 回归：组 155 增加文件 + junction/symlink 回滚、外部目标不变与悬空链接拒删；组 156 增加围栏引用行和围栏外引导断言；定向负向测试先红后绿。全量并行与串行均 3600 通过 / 0 失败，串行无 flaky；`npm run check` 106/106，质量闸 3/3 · 1/1 · 1/1，seed-300 与 norm-12 召回基准均 1.000。

## 0.0.88 — 2026-11-26

### 修复：归档半状态、展示账裁剪与 JSONL 分隔符

- 归档 pending 记录源文件前后哈希与 mtime，区分“归档已写、源文件未写”和“源文件已写、pending 未清”；重跑可清理已完成转移，同文新转移不再复用旧 marker。
- tidy 各写侧增加 `tidy-after-source` 故障点，覆盖主文件写成功后的真实崩溃窗口；旧 pending 无状态信息时宁可重新归档，不跳过归档后清主文件。
- 展示账裁剪改为按行宽累计的一遍计算，`droppedBefore` 固定为实际最早丢弃时间；单行超上限明确拒写，不再触发 `const` 重赋值。
- JSONL 追加自动补齐尾换行并沿用 CRLF，空文件、无尾换行与正常文件均保持可解析。
- 组 124 并发用例改为“最多一笔 + 全跳写需健康证据”，与尽力而为锁契约一致；release 与 presented 夹具增加有效行为断言。
- 回归：组 124 连续五次稳定；定向负向测试先红后绿。全量并行与串行均 3595 通过 / 0 失败，串行无 flaky；`npm run check` 106/106，质量闸 3/3 · 1/1 · 1/1，seed-300 与 norm-12 召回基准均 1.000。

## 0.0.87 — 2026-11-26

### 修复：宿主事务只回滚已应用项，测试拆链跨平台

- `applyHostChanges` 记录实际应用进度，失败时只逆序回滚已应用变更；未执行的后续目标不再被删除或重建，错误文案给出实际回滚比例。
- 控制台计划应用复用同一宿主事务函数，CLI 与控制台不再保留两套回滚逻辑。
- `removeLink` 提升到自测 harness，组 103 与组 158 共用；POSIX 目录符号链接用 `unlink`、Windows junction 用 `rmdir`，不再导致 Ubuntu CI 中断。
- 回归：扩展组 155 覆盖“第一项成功、第二项失败、第三项外部创建”的部分应用夹具，并加控制台复用守卫；定向负向测试先红后绿。全量并行与串行均 3584 通过 / 0 失败，串行无 flaky；`npm run check` 106/106，质量闸 3/3 · 1/1 · 1/1，seed-300 与 norm-12 召回基准均 1.000。

## 0.0.86 — 2026-11-26

### 安全：R6-02 关联层与 hit 目标校验真实路径

- 关联层声明在词法检查之外增加 `realpath` 包含校验，项目内 junction / POSIX symlink 指向外部时拒绝列入 recall 与 search；不存在或不可读目录显式告警。
- hit 目标解析统一复用真实路径边界，记忆层内链接文件不再把外部正文纳入命中账。
- 合法项目内关联层、重复声明去重与既有空格路径行为保持不变。
- 回归：扩展组 87/157，覆盖外部链接、合法真实目录、缺失目录、重复声明、search 隔离与 hit 拒账；定向负向测试先红后绿。全量并行与串行均 3582 通过 / 0 失败，串行无 flaky；`npm run check` 106/106，质量闸 3/3 · 1/1 · 1/1，seed-300 与 norm-12 召回基准均 1.000。

## 0.0.85 — 2026-11-26

### 安全：R6-01 配置降级告警统一走注入数据边界

- `recall` / `boot` / `status` 的项目配置降级提示改走 `<kom-memory-data>`，未知键中的换行、闭合标签、伪造 `system-reminder` 与控制字符不再越出数据区。
- 配置告警纳入实际注入载荷的“数据”分解；未知键仍保留合法项目覆盖，降级语义不变。
- 回归：扩展组 149/157 并同步组 133 的结构化首行断言，覆盖恶意未知键、控制字符、数据字段恢复、`INJECT` 加和与三入口同源；定向负向测试先红后绿。全量并行与串行自测均 3576 通过 / 0 失败，串行无 flaky；`npm run check` 106/106，质量闸 3/3 · 1/1 · 1/1。

## 0.0.84 — 2026-11-26

### 修复：P1/P2 写侧、并发与边界项收口，架构债主要共享原语收敛

- **写侧静默损坏**：reflect 重复检测对 ADR 按整节解析，机械废弃跳过 decisions；tidy 搬迁围栏跨块时整块保留；归档改为“pending marker + 唯一块标记”，同文二次转存仍入档、真实崩溃重跑不重复；焦点围栏原样归档；`--apply --words` 在写盘前预检 glossary。
- **锁与宿主事务**：锁目录按用户隔离，stale 门闩在无活锁时接管，PID 复用与异主机锁可判 stale；新锁快速判活避免 Windows 锁竞争反复核对进程起点，门闩 sentinel 先验身份与时间，避免污染新门闩；lastver 锁内重读并短暂等待并发 boot；hooks / wire CLI 复用控制台的写前复核、备份、应用与回滚；目录删除复核预演身份并恢复文件树，根 junction 拒删，宿主 state version 与缩进/CRLF 保留。
- **边界与兼容**：INDEX 关联层拒绝绝对路径和 `..`；控制台畸形 URL 返回 400 且空闲 30 分钟停服；未知配置键降级告警且保留合法覆盖、非法值仍拒收；标题解析改为线性实现；Windows UI 改走 explorer，release tag 走 `refs/tags/`，hook 路径支持 PowerShell 单引号并回读校验。
- **P2 正确性与性能**：MEMVER 纳入不可读目录与符号链接目标；补日志后按会话只清理已归属的 flushed 证据并限制 recall 扫描窗；boot 无项目记忆时 SCENE 取事件目录；展示账字节裁剪保留最早未知区间，冷判定不再误报；同名目录参与跨项目聚类；非法日期统一返回 -1；hit 跨层路径加越界校验；重复值开关拒收；`--sec` 精确匹配；`--eval-file` 同时校验真实路径；batch `--force` 覆盖前备份。
- **模板与 CI**：shell hook 固定 LF、失败可见；SessionEnd 模板与安装器同形；GitHub Actions 最小权限并将 actions 钉到 commit SHA；自测不再依赖真实主目录或手抄锁哈希。
- **架构收敛**：新增 `jsonl.mjs` 统一八本观测账的 JSONL 读写；新增 `archive.mjs` 统一归档块与 pending；recall / boot 移除 tidy 写侧依赖，不再自动瘦身，机械整理只由显式 `kom tidy` 执行；usage 抽到独立模块；prefs / batch / config / reflect 停止在库层同步 `process.exit`，写命令降级错误不再以成功码掩盖。
- **回归**：新增组 149–159，覆盖 S1 复审后的写侧、锁、宿主事务、边界、P2 与架构不变量；真实 kill 崩溃窗口、并发 boot、四进程 JSONL 追加与负向探针先红后绿。最终全量自测 3570 通过 / 0 失败，`npm run check` 106/106，质量闸 3/3 · 1/1 · 1/1。
- **剩余架构债**：`reflect.mjs` 巨模块拆分与写者登记入口/模块双点收敛未在本批完成，保留为后续独立切片。

## 0.0.83 — 2026-11-25

### 安全：收口 S1-A 注入面与 S1-B 凭据扩散

- **结构化注入边界**：recall / boot 的记忆派生文本统一进入 `<kom-memory-data>` JSON 数据区，转义 `<`、`>`、`&`、控制字符与换行；SCENE、摘要、焦点、下一步、姊妹工作区与半状态提示不再与工具指令裸混排。`INJECT` 新增“数据”分解，recall / boot / status 同源计量。
- **命令 token 双闸**：卡号在 batch 文件解析与命令渲染出口同时校验，拒绝 shell 元字符、空白、控制字符和首字符短横线；合法中英文与 `cross:` / `dup:` 稳定 key 保留。reflect / improve 的判噪命令也只对安全 token 生成。
- **全局偏好独立审批**：`kom pref` 默认写本地待审队列，记录来源项目、原文与内容哈希；本人在交互终端执行 `kom pref --approve <编号>` 后才写全局。非交互环境与 agent 自传 `--confirm` 不能代批；wire 只内联已批准条目，首次 wire 为升级前已有条目建立基线。
- **remote 凭据治理**：HTTP(S) / SSH URL 移除 userinfo 与 query，scp 移除 userinfo，本地路径保持；登记、检索展示与 doctor 共用规范化。`doctor` 只列存量凭据位置不回显原文，`doctor --fix-credentials` 在锁内脱敏并提示轮换 token，只读模式拒收。
- **回归**：新增组 149–152，覆盖数据区越界、卡号注入与自动认领、偏好待审/交互批准/跨主机回执、remote 多形态与存量修复；相关旧组按新不变量更新。最终全量自测 3480 通过 / 0 失败，`npm run check` 101/101，质量闸 3/3 · 1/1 · 1/1。

## 0.0.82 — 2026-11-25

### 功能：美团妙手正式接入，配置后台支持多账号预演与备份应用

- **动态宿主适配**：妙手全局规则固定写 `~/.catpaw/AGENTS.md`；`install --link` 自动发现 `~/.meituan-catpaw/<scope>/skills` 并为每个账号建立技能链接，不写入错误的稳定目录，已占用路径一律不覆盖。
- **App Extension 钩子**：新增 `kom.keep-one-memory` 本地扩展模板，按妙手规定的 SHA-256 tree digest 写入各账号 `app-extensions/installed` 与 `extensions.json` / `state.json`；有项目 `cwd` 时 `chat.before` 调 `boot --entry=miaoshou --format=json`、`chat.after` 调 `capture --entry=miaoshou --hook`。当前妙手事件与 `getCurrentSession` 不提供 `cwd`，无 `cwd` 时注入项目内 `recall` / `log` 指令且不伪造散场证据。重复安装幂等，重复 ID、摘要/平台/快照格式/安装修订篡改、损坏登记册、无账号或 ID 冲突时拒写或报待修复，绝不修改 Desktop 内部 `catdesk-session-hooks.json`。
- **配置后台**：控制台把妙手技能多账号链接、稳定指针与扩展钩子纳入共享差异计划；先取全局锁再重算并复核计划与目标，备份后逐项验证，失败回滚；新建文件回滚恢复为不存在。卸载只移除 kom 自有链接、指针块、扩展登记/启用位与扩展包，同 ID 非本地扩展与启用位不动；仅有账号目录时仍识别妙手并创建稳定规则入口。
- **回归**：新增组 146/147/148，覆盖双账号技能链接、占用保护、扩展语法/登记/启用、幂等、损坏/重复/篡改登记册、非本地扩展卸载保护、无 cwd 宿主 API 模拟、锁内并发修改拒绝、首次安装失败回滚、控制台预演/备份应用/过期哈希拒绝/卸载；负向探针先红后绿。恢复 DSH 备用技能根的回退语义，避免多目标改造提前创建公共链接；`doctor` 对多账号技能安装点按账号分别显示。最终全量自测 3409 通过 / 0 失败，`npm run check` 100/100，质量闸 3/3 · 1/1 · 1/1；真实妙手双账号已备份应用并启用，控制台静态状态确认规则、技能、扩展均有效；当前宿主 API 无 `cwd`，待实机验证无 `cwd` 时的 `recall` / `log` 指令注入，不把静态配置或 CLI 冒烟冒充宿主运行回执。

## 0.0.81 — 2026-11-25

### 修复：日志读取失败降级，架构守卫与 ADR 往返断言收口（R1 / ARCH-1 / ARCH-2）

- **R1 日志 stat 降级**：`recall` 枚举日志后先安全读取大小，失败则明确报告并跳过该篇，不再把已消失日志写入注入清单或抛出裸 I/O 异常。
- **ARCH-1 四族表驱动守卫**：新增组 144，统一采集 tidy 围栏、local JSONL 账本写锁、编辑器写入护栏、decisions ADR 消费；每族要求非零采集、当前源码通过、移除守卫后必红。
- **补齐真实锁缺口**：守卫首跑发现 `config.mjs` 的 `appendTuning` 只在调用方持锁；改为函数级 `holdsLock` 检查并可重入抢锁，账本读改写不再依赖隐式调用前提。
- **ARCH-2 完整 id 往返**：新增组 145，直接把 search 输出的 `.keep-memory/decisions.md:<fp>` 交给 `reflect --cold` 与 `hit:`；`--cold` 按项目记忆目录前缀归一化，内容变化后的旧指纹仍被拒绝。
- **回归**：组 143/144/145 与相关旧组先红后绿；旧 ADR 解析器副本复现 5 条失败，完整 id 负向探针复现 2 条失败。最终全量自测 3355 通过 / 0 失败，`npm run check` 100/100，质量闸 3/3 · 1/1 · 1/1。

## 0.0.80 — 2026-11-25

### 修复：登记册按现场生命周期核验，跨项目分母只算活跃项目（RT-6）

- **新增只读登记册单点**：`scripts/lib/registry-read.mjs` 统一解析标记块内外行与表格行判定；生命周期派生为活跃（路径存在且登记记忆层有 `INDEX.md`）、存在未初始化、路径缺失、已归档（定位列含 `[已归档]`）。归档行保留原文但排除，不新增状态列或迁移旧登记册。
- **跨项目分母收口**：`findCrossProjectPatterns` 只读标记块内活跃项目，按规范化路径去重；缺失、未初始化、归档与块外行不再制造候选或抬高已扫描项目数。`status --cross` 先报四态计数，列出缺失与未初始化项目，并说明块外行范围。
- **退册先预览**：`forget --dry-run` 同时显示块内/块外匹配行、生命周期、将移除数量与确认命令；无标记块时明示实际会拒绝且移除数为 0，不伪造可执行计划。默认实际退册仍只删块内行，块外行给出 `--force` 指引；项目记忆与指针不动。
- **兼容与边界**：`search --all` 继续复用同一 `registryRows` 解析；未注册编辑器目录仍只由 doctor 按原规则体检，不与项目登记册混淆。`KOM_READ_ONLY=1` 放行 `forget --dry-run`，仍拒收实际退册。
- **回归**：新增组 142（20 条断言），覆盖四态计数、块外缺失、活跃分母、归档排除、dry-run 零写入、`--force` 预览/执行、无标记块拒绝、只读预演与不删项目数据；组 117 与旧组 46 对齐共享 `isRow` 单点及复用守卫。全量自测 3333 通过 / 0 失败，`npm run check` 100/100，质量闸 3/3 · 1/1 · 1/1。真实本机登记册核出活跃 7 / 路径缺失 7，缺失项预演未执行退册。

## 0.0.79 — 2026-11-25

### 修复：观测账健康可见，宿主配置与运行回执分离（RT-5 / RT-3）

- **五本观测账统一健康包装（RT-5）**：新增 `scripts/lib/health.mjs`，`metrics / presented / hits / misses / engine` 的写成功、锁竞争跳写、锁创建/接管故障、写失败分别记录；健康账使用独立锁键，项目锁竞争时仍能留下故障证据。主命令不阻塞，`status` / `doctor` 旁路展示，`improve` 新增 `IMP-OBS-HEALTH`。
- **坏行与不可读不再吞没**：实时扫描五本原账并逐本计数；坏行无可靠时间戳，明确标为“当前账本快照”，不冒充近窗事件。目录占位、权限等不可读故障单列。健康账只记时间、账本、结果与错误码，默认上限 64KB，超限丢最旧、保留最新。
- **宿主运行回执只读派生（RT-3）**：新增 `scripts/lib/receipts.mjs`，不另起回执账；lastver 的 `boots + bootEntries` 与 RT-2 会话记录按 `(宿主, 会话)` 合并。控制台与 `doctor` 分开展示配置、最近开场、最近散场、最近注入、未知与证据过期；静态配置齐全但无回执不再全绿。
- **入口与判定边界**：`boot` 新增 `--entry`，各宿主安装器写入对应入口，CLI 白名单与命令文档同步。健康态只认最近一场完整证据，旧开场不被今日“仅散场”洗白；`sessionStart` 可证明注入，过期按毫秒阈值执行；DSH 只读态明确告警，不计入完整接入健康。
- **回归**：新增组 140（20 条断言）与组 141（16 条断言），覆盖目录占位、五账坏行、锁竞争/锁故障、不可读、健康账上限、真实 boot 入口、删回执降级、跨会话归属、精确过期、正文不泄漏与 DSH 只读。两轮双轴审查发现的缺口均先红后绿；全量自测 3310 通过 / 0 失败，`npm run check` 99/99，质量闸 3/3 · 1/1 · 1/1。

## 0.0.78 — 2026-11-24

### 修复：注入预算按实际渲染载荷计量与压缩（RT-1）

- **统一实际载荷口径**：新增 `scripts/lib/injection.mjs`，`boot` / `recall` / `status` 都在最终文本出口计量；`INJECT` 行给出总字节及“必读文件 / 摘要 / 提醒 / 现场”分解与最大分类，不再把源文件大小冒充注入量。
- **按预算压缩**：超限先移除七日摘要与大棒下一步摘要，再压非保护提醒；焦点、当前日志入口与有效尾部提示、围栏原文不截断。省略部分显式报行数并给 `kom search <关键词>` 取回入口，仍无法压入预算时点名剩余项。
- **JSON 包装分层**：`boot --format=json` 的 `additionalContext` 与 `INJECT` 字节数一致，顶层 `injection.wrapperBytes` 单列包装开销，不混入载荷预算。
- **status 同源复用**：`status` 以 `renderOnly` 重放 recall 渲染取得同一报告，不触发瘦身、展示账或 last-read 写入；stdout 捕获收敛到 `base.mjs` 单点。
- **回归**：新增组 139（15 条断言），覆盖源文件低于预算但摘要超限的负向探针、四类加和、JSON 包装、提醒压缩、不可压缩告警、关联层入口、日志尾部与围栏不改写；红态实测 4530B 而旧仪表仅报 1.0KB。本机真实 boot 载荷 7225B、仪表 7225B、包装 321B；全量自测 3263 通过 / 0 失败，`npm run check` 96/96，质量闸 3/3 · 1/1 · 1/1。

## 0.0.77 — 2026-11-24

### 修复：接力棒对权威状态做漂移检查（RT-4）

- **新增 `scripts/lib/drift.mjs`**：只做确定性对账——接力棒里可机械核对的声明 vs 权威现值，五项检查各自独立（`DRIFT_CHECKS = ['version','misses','checked','logdone','batch']`）。只读、不自动改写接力棒（改写权在用户，`kom focus` 回写）。
- **四项检查面**：① 版本串——「当前焦点 / 下一步 / 备注」三段里写死的版本号 vs `package.json`；② 待裁决条数——`N 条待裁决` vs 漏检账本 `findMissLedger().autoPending`（复用同一口径，不另算）；③ 勾选态——「下一步」里已是 `- [x]` 却仍留在未勾区；④ 日志已完成——当日日志「## 完成」段已记的同文条目仍挂在「下一步」；⑤ 批次卡态——焦点写「执行 <批次> · <卡>」但该卡在批次文件里已完成/挂起/不存在，或该批次根本不在途（扫全部自称进行中的批次，不只 `.current`）。
- **误报防护**：只认结构化句式（版本号 / `N 条待裁决` / `- [x]`）；`（接自焦点 …）` 开头的换防快照一律跳过（历史不是现值）；正文出现 ✅ 不作数（完成态判定仍走 `doneState` 单点）。
- **完成态单点上移到结构契约层**：`doneState` 由 `scripts/lib/loops.mjs` 移入 `scripts/lib/markdown.mjs`（loops 保留 re-export），避免只读层（drift）依赖写侧模块，分层方向锁不破。
- **退出码契约**：`kom status` 只告警恒退出 0（漂移是待回写，不是命令失败）；`kom doctor` 把漂移计入既有 `issues` 并退出 1（体检是部署可信度的闸）。两处共用 `formatDriftItem`，同一句、同一行号。
- **回滚口径**：新增第 42 个参数 `drift.skip`（`string-list`，`scope=project`，`allowEmpty`），可按项目关掉单项检查；`checkValue` 增加 `allowEmpty` 以支持「空列表 = 全开」的默认值。
- **回归**：新增组 138（25 条断言，十段）——版本串点名与行号（含焦点段）、同版本后自清、待裁决条数对账、勾选态、日志已完成、换防快照不误报、单项可关、批次卡态矛盾与在途不误报；组 78 参数数量 41→42，组 117 只读层登记 `drift`（`recall` 依赖 + 模块自身依赖）。全量自测 3240 通过 / 0 失败，`npm run check` 95/95。

## 0.0.76 — 2026-11-24

### 修复：散场证据按会话归属，未知与无法归属单列（RT-2）

- **落盘改按会话**：新增 `scripts/lib/pending.mjs` 作单点（记录路径/读写/判定/统计），会话记录落 `local/pending/sessions/<date>/<slug>.json`，`slug` = 会话 id 清洗（非 `[A-Za-z0-9._-]` 换 `_`、截 48）+ sha1 前 8 位防折叠碰撞；同日多场各留一条，`runs` 不再互相继承，入口与主机各自记录。手工 `capture`（无会话）仍写旧按日文件，行为不变。
- **缺开场不再借起点**：hook 模式下有 `session_id` 但配不上本场开场时记 `sessionStart=null`（判 `unknown`），不再回退 `lv.bootTs` 冒充；只有宿主完全没给 `session_id` 时才退回旧单槽口径并照旧提示。
- **判定分四态**：`judgeDay` 按“日志 mtime 晚于几场开场”判——缺失起点 `unknown`、无日志 `unflushed`、晚于恰好一场该场 `flushed`、晚于两场以上全部 `ambiguous`。与旧 `unclosedNote` 的 `logM >= lastAt` 同口径，收尾补写不会因落在散场后而被当成没写。
- **消费面双读**：`pendingNote` / `unclosedNote` / `stalePending` / `capture --drop` 改为先扫新形态、再回退旧日期文件；旧文件只读不迁、不批量重写，过期后自然退出回退分支。`kom ui` 的 `pendingSnapshot` 优先取最新会话记录，无则回退旧视图并带 `legacy` 标记。
- **`kom status` 新增会话收尾率**：`会话收尾：近 7 天 N 场 · 已收尾 · 未收尾 · 未知 · 无法归属（未收尾率 X，分母 Y 场 = 已收尾 + 未收尾）`，`unknown` 与 `ambiguous` 不计入分母并各给一行原因；`status` 仍恒退出 0。
- **回归**：新增组 137（22 条断言）——同日三场互不覆盖、缺开场判未知、单会话双向判定、两场归属不明判无法归属、旧形态仍可读；既有组 110/116 按新落法改写断言（各场读自己的记录、`runs` 不互相继承、无 `session_id` 与手工 capture 仍走旧单槽），组 117 只读层白名单补 `pending`。全量自测 3214 通过 / 0 失败，`npm run check` 94/94。

## 0.0.75 — 2026-11-24

### 新增：DSH 技能目录与钩子桥接插件门禁

- **技能投影**：DSH 进入内置注册表，识别 `~/.dsh/skills`；同时接受公共 `~/.agents/skills/keep-one-memory` 的有效链接，避免重复建链，卸载仍只移除 DSH 自有链接。
- **钩子协议**：新增 DSH Claude Code 桥接目标，写当前 profile 的 `kom-hooks.json`，只安装 SessionStart，命令以 `KOM_READ_ONLY=1` 运行 `kom boot --format=json`；profile 默认 `desktop`，可用 `KOM_DSH_PROFILE` 指定。
- **插件前置门禁**：安装或修复前同时检查桥接插件已声明、物理包已安装、已在 `cordis.patch.yml` 挂载且配置 `configPath`；缺插件提示先安装，未挂载提示先挂载，控制台计划标记 blocked 且应用零写入。
- **回归**：新增组 136（32 条断言），覆盖技能双根、缺插件、未挂载、注释/禁用/相对路径误判、批量安装隔离、已挂载写入、用户 hook 保留、幂等与状态复核；相关 10 组共 251 条通过，全量自测 3196 通过 / 0 失败，`npm run check` 93/93。

## 0.0.74 — 2026-11-24

### 修复：控制台确认应用后不再跳回总览

- **保留当前视图**：应用成功并重新读取状态后，页面继续停留在“变更计划”，不再执行 `showView('overview')`；备份路径与完成提示仍正常展示。
- **回归**：扩展控制台探针，走真实“确认应用”事件与模拟 API 返回，断言应用后视图不变、剩余计划角标同步更新。

## 0.0.73 — 2026-11-24

### 修复：控制台侧栏计划角标随真实状态更新

- **动态数量**：侧栏“变更计划”角标改为绑定修复计划数，首次扫描与重新扫描都会同步；没有修复计划时显示 0，卸载计划不计入该角标。
- **回归**：扩展控制台导航探针，覆盖 2 条修复计划与卸载混合、角标绑定、按钮重扫清零再恢复及当前视图保留；真实浏览器验收核对侧栏数量与 `/api/state` 的修复计划数一致。

## 0.0.72 — 2026-11-24

### 修复：控制台首次扫描不再覆盖用户已选视图

- **根因**：页面先渲染总览，再异步读取首次状态；用户在扫描返回前点进“变更计划”后，初始化逻辑无条件执行 `showView('overview')`，把用户选择覆盖掉。
- **修复**：`showView` 记录用户是否已选择视图；首次扫描返回时只在用户尚未选择的情况下落到总览。显式 `?view=` / `?plan=` / `?host=` 深链行为保持不变。
- **回归**：新增控制台导航竞态探针，固定复现“扫描前点击 → 扫描完成仍留在变更计划”；组 135 共 32 条通过，相关 9 组共 219 条通过，全量自测 3164 通过 / 0 失败，`npm run check` 92/92。真实 Edge 慢扫描验收同时覆盖计划项切换、影响页签与重新扫描。

## 0.0.71 — 2026-11-24

### 功能：本地部署控制台 `kom console`

- **统一状态投影**：新增 `scripts/lib/console.mjs` 与 `templates/console.html`，在一个回环页里展示已识别宿主、keep-one-memory 技能链接 / 拷贝新鲜度、指令指针、SessionStart / SessionEnd 状态；宿主注册表、自定义 `editors.json` 与 hook 目标表合并去重，未安装宿主不凭空创建目录。
- **复用适配器预演**：`wire` 抽出 `pointerWritePlan` / `pointerRemovalPlan` / `inspectPointerEntry`，`hooks` 抽出 `planHookInstall` / `planHookUninstall` / `inspectHookTarget`，`install` 抽出 `skillLinkPlan` / `skillUnlinkPlan` / `inspectSkillInstall`；CLI 与控制台共用同一份目标文本和状态判据，不复制宿主格式逻辑。
- **安全应用与回滚**：服务只绑定 `127.0.0.1`，页面与 API 使用随机令牌、Host / Origin 校验、CSP nonce 和 `no-store`；客户端只能提交计划 id 与预演哈希，不能传任意路径或命令。应用前重新读取计划，哈希变化即 409；随后加全局写锁、备份到 `<KOM_HOME>/local/console-backup/`、原子写入并逐项复核，失败自动回滚。
- **范围锁定**：本期只管理 keep-one-memory 的技能接入、指令指针与 kom 钩子；任意第三方 SKILL、用户自定义 hook 编辑、跨机器同步不在控制台范围内。`KOM_READ_ONLY=1` 拒收 `console`。
- **自测**：新增组 135（31 条断言）与端到端探针，覆盖页面 / CSP / 无令牌 / 错误 Host / 错误 Origin、dry-run 零写入、过期哈希拒绝、三计划备份应用、复核健康、卸载保留用户 hook 并移除自有链接与指针；相关旧回归组 35 / 103 / 110 / 131 / 134 共 141 条通过。全量自测 3163 通过 / 0 失败，`npm run check` 91/91。

## 0.0.70 — 2026-11-21

### 修复：第四轮审计批二（F2 错误分级）——库层只抛不退出，退出收敛到入口

- **F2-a 错误分级原语**：`scripts/lib/base.mjs` 新增三类错误分级——`user`（用户输入/配置值非法，入口 `fail()` 退出 1 给中文原因，库层 `userError()` 抛，绝不静默降级）、`env`（环境读失败，坏 JSON/缺失/权限/目录占位，抛带 `komEnv`/`komRead` 标记，可跳过的数据源加 `{ degradable: true }`，调用方按 `isDegradable(e)` 决定降级）、`invariant`（内部不变量违约，状态机越界/账本自相矛盾/必需前置未建立，抛带 `komInvariant` 标记，禁止宽 catch 静默吞）。标记模式复用 `komRead`/`komWrite` 既有契约；`fail` 的注释改为只给入口与用户输入类用。新增组 132 守住三类标记与处置口径。
- **F2-b config 读取链迁移与降级**：`scripts/lib/config.mjs` 的默认值单点（`loadDefaults`）与项目配置读取（`parseProjectConfig`）改抛带标记错误——默认值文件不可降级，坏项目 `config.json` 可降级；新增按 memDir 分槽的降级账本，解析失败记原因、成功后清账。`readOverrides` 解析失败且可降级时回退默认值并记录；`checkValue` 的用户输入类改 `throw userError`；`cfgInt`/`cfgNum`/`cfgList`/未知参数的不变量类改 `throw invariantError`。`recall` 与 `boot` 的降级提示落在注入文本首行（`# 降级提示：…`），用户输入类错误照常退出 1。新增组 133 守坏配置降级注入与用户输入不降级。
- **F2-c 其余模块迁移与入口收口**：`lock`/`memory`/`project`/`registry`/`ui`/`wire`/`install`/`tidy`/`hooks`/`batch`/`loops`/`reflect`/`bench` 等 13 个模块按分级表逐处迁移（环境读失败 → `envError`，不变量违约 → `invariantError`，参数校验 → `userError`），`search.mjs` 库层不再有裸 `fail(`；`scripts/kom.mjs` 入口统一 catch，按标记三路分流（可降级 → 输出 `# 降级：…` 并退出 0，带标记错误给原文案，未标记兜底 `执行失败：…`）。保留的 `fail(` 全为入口与用户输入类（已登记豁免，禁一刀切）。新增组 134 守住入口分流与各模块迁移。
- **行为变化**：坏项目 `config.json` 时 `kom recall` / `kom boot` 不再崩溃，改为降级注入并在首行提示，修好即恢复；`kom search` 无关键词等用户输入错误仍退出 1 给用法。
- **自测**：新增组 132（分级原语）、组 133（配置降级链）、组 134（模块迁移与入口收口），共 26 条断言；全量 gate 3127 通过 / 0 失败，`npm run check` 89/89。

## 0.0.69 — 2026-11-21

### 修复：第四轮审计批五（B42 / B21）——默认配置计入交付物、编辑器写入护栏单点

- **B42 交付物清单漏 config.defaults.json**：`scripts/lib/doctor.mjs` 的 `DELIVERABLE_FILE_RE` 增 `config\.defaults\.json`。它不在 `DELIVERABLE_DIRS` 的三个目录里，旧清单只按 `SKILL.md` / `scripts/**/*.mjs` / `references/**/*.md` / `templates/**` 收——拷贝安装点缺了这个文件或默认值被改过，doctor 一律判“一致”，默认值漂移无声无息。
- **B21 编辑器写入护栏只覆盖 wire**：`underTmp` 与写入护栏上收到 `scripts/lib/base.mjs` 单点（`underTmp` / `assertEditorWriteSafe`），wire / unwire、install（技能链接）、hooks（`hook install` / `hook uninstall`）四处共用；删除 wire.mjs 与 install.mjs 各自内联的那一份。修复前 `kom hook install` 在 KOM_HOME 指向临时目录、编辑器配置根是真实目录时照样写盘——装出来的 hook 指向随时被清理的路径。
- **行为变化**：`kom hook install` / `kom hook uninstall` 在“源目录在临时目录、配置根真实”时退出 1 并给 `unset KOM_HOME` 与 `--force` 两条出路（与 wire 同文案口径）；沙箱自测两边都在临时目录时不受影响。
- **自测**：新增组 131——B42 交付物判定与“完整拷贝 doctor 干净 / 抽掉 config.defaults.json 即报差异”行为探针；B21 的 underTmp 与护栏“只在 base.mjs 定义”源码守卫、三个入口引用断言、hook install 拒写（真实配置零改动）与沙箱不误拦、正常安装仍落盘。
- **回归**：组 35（wire 临时目录拒写）与组 110（hook 安装）原断言未改，仍全绿。

## 0.0.68 — 2026-11-21

### 修复：第四轮审计批四（F3 / B33 / B32 / B79）——压测不再爆栈、调参度量按时间戳、回流证据带项目名、悬空日期不自证

- **F3 压测 150000 档爆栈**：`scripts/lib/search.mjs` 三处不再把大数组摊成实参——命中重排改为先 `hits.length = 0` 再循环 `push`，两处 `Math.max(...hits.map(h => h.cov))` 改 `reduce`。修复前 `kom bench --scale 150000`（合法档位、远低于 `scale.mjs` 的 `MAX_SIZE=1000000`）直接 `Maximum call stack size exceeded`（V8 spread 实参上限约 12 万）；现在 150000 档 1.2s 跑通，并把该档固化为回归用例（组 101：三条源码守卫 + 独立沙箱行为探针）。
- **B33 调参欠度量只判存在性**：`scripts/lib/improve.mjs` 两处（规则与零提案交代段）统一按时间戳比较 `r.cmd === 'eval' && r.ts > last.ts`。修复前只要 metrics 里有任意一条 eval 行，调参之前的旧后测也会把提案压掉（存在性 ≠ 时序）。
- **B32 判噪回流证据行读错字段**：证据串改用 `r.sources.map(s => s.name)`；`learned.mjs` 返回的是 `{ term, sources, count }`，旧实现读不存在的 `r.projects`，证据行永远渲染成空列表，人无法复核是哪两个项目。
- **B79 悬空日期指针自我证明**：`scripts/lib/timeliness.mjs` 的日期分支改为 `count(allText) - count(selfLine) <= 0`，目标日期必须在本行之外也出现才算存在。修复前“已过期 → 见 <本行同日日期>”这类自指行永远不报。
- **自测**：组 101 新增 F3 守卫与 150000 档探针（独立沙箱，不动规模账本的档位断言）；组 80 补 B33 正/负向与零提案分支同口径、B32 项目名证据行；新增组 130（B79：不存在的日期报、只在本行出现报、他行存在不误报）。
- **边界说明**：`scale.mjs` 的 `MAX_SIZE=1000000` 保留——修复后实测 1000000 档 6.7s 跑通（判词变成“MEMVER 写 361ms > 300ms”），不再是谎报上限；该档太贵不入自测，150000 作为回归档。

## 0.0.67 — 2026-11-21

### 修复：第四轮审计批三（E1 / E2 / G1 / B10）——观测账本各自加锁、批次写者登记、坏账本不连坐

- **E1 引擎消费账加锁**：`recordEngineUse`（`scripts/lib/engine.mjs`）的读-改-写进 `withBestEffortLock(proj.memDir, 'engine')`。search 是读命令、不持项目写锁，两个进程同时触发 glossary 扩展时旧实现会“读到同一份旧账、各自写回”互相覆盖丢行；现在与 `appendMetric` 同一契约——主命令已持锁直接执行，抢不到按“本轮不记”跳过（附赠信号不阻塞检索）。
- **E2 命中账加锁**：`recordHits`（`scripts/lib/hits.mjs`）的写盘段同样进 `withBestEffortLock(proj.memDir, 'hits')`。唯一调用方 `kom log` 已持项目写锁，`holdsLock` 可重入直接执行、cmdLog 路径行为不变；抢不到时返回 `recorded: 0` 而不是假报已记。
- **G1 批次子命令补写者登记**：`batch new` / `batch add` / `batch residue`（两分支）写记忆层却不登记写者，非 git 项目里“今天有记忆写入却没写日志”就没有任何机械证据，收尾断链提醒永不响。现在三个子命令各补 `markWriter(proj, 'batch', 'memory')`。
- **B10 观测落盘四账各自独立 try**：`cmdSearch` 末尾原先把 metrics / presented / engine / misses 四本账共用一个 `try{}catch{}`——metrics 一坏，后面的漏检起账被一起吃掉（零命中时该起账却没起）。现在四本账各自独立 try（`observe(label, fn)`），失败默认静默，仅 `KOM_DEBUG=1` 时写一行 stderr 留痕。
- **自测**：组 124 新增 E1/E2 源码守卫与四进程并发夹具（账本每行合法 JSON、同日同因仍去重）；组 129 新增非 git 场景 G1（batch new/add/residue 各自重建写者登记、status 报断链；初放 groups-f.mjs 顶出 60KB 上限，故独立成组）；组 126 新增 B10 负向探针（metrics.jsonl 目录占位时漏检账照落、默认静默、DEBUG 轮留痕）；组 117 依赖白名单登记 `hits → lock` 与新增的 `engine → lock` 边。全量自测 3043 通过 / 0 失败，`npm run check` 89/89。
- **文档**：`.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 批三四卡勾核。

## 0.0.66 — 2026-11-21

### 修复：第四轮审计批一（F1 / F4 / B77 / B45）——围栏原文不拆、完成态单点、决策解析同源

- **F1 日志转存拆围栏**：`trimDailyLog` 不再把“完成”分区围栏里的 `- [x]` 示例当条目搬走，`## 结论` 也在围栏内时不被误判为分区边界。修法是给 `sectionBounds` / `itemBlocks`（`scripts/lib/markdown.mjs`）加可选 `fenced` 参数，`scripts/lib/tidy.mjs` 每轮重算 `fenceStates` 后传入；再用 `blockMovesWhole(b, fenced)` 保证跨块边界的围栏整块留棒。修复前围栏内的伪 `##` 会截短分区、搬走一条示例后瘦身停摆（文件仍超 16KB）。
- **F4 接力棒转存拆围栏**：`trimLoopsBudget` 的 `## 下一步` / `## 备注` 两处 `itemBlocks` 同样传 `fenced`，备注区的 `### 调试现场` 子分区扫描跳过围栏行；转存区里的围栏示例整块不搬，归档不出现半截代码块。
- **B77 完成态判定单点**：新增 `doneState(line)`（`scripts/lib/loops.mjs`）只认 `- [x]` 复选框契约，正文含 ✅ 不再等于整条焦点完成。`setFocus` 归档判定与 `nextBodies` 判重两处同用该单点；`batchSubDone` 全完成水位行改为写 `- [x]`（`scripts/lib/batch.mjs`），换防时进当日 log。修复前 `… W1 ✅ → 下一步 W2` 被误当完成态，W2 随快照沉进 log、“下一步”丢失未竟项。
- **B45 决策解析同源**：`enumerateEntries`（`scripts/lib/lifecycle.mjs`）对 `decisions.md` 传 `{ adr: true }`，与 `searchMemory` 的 ADR 解析同一口径。修复前一条决策被拆成标题＋每行正文，`kom reflect --cold` 的指纹与 `search` 展示账对不上（展示过仍判冷、search id 读回报未命中），`kom ui` 决策条目数按行虚高。
- **自测**：组 32 新增 F1/F4 围栏夹具（负向探针：修复前分别只搬 1 / 搬 3 条，修复后 2 / 2 条，断言围栏成对、示例未进归档）；组 82 新增 B45 同源组（ADR 冷计数、search id 读回、ui 计数）；既有反馈#9 断言按 B77 翻转（`- [ ]` 含 ✅ 进“下一步”，`- [x]` 仍转 log）并补连续换防不重复。
- **文档**：`.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 批一四卡勾核，改动与验收证据写在各自卡下；`research/kom-bug-arch-audit_final.md` 无口径变化。

## 0.0.65 — 2026-11-21

### 新增：P7 严格 AND 度量通道（searchStrict 单点）——修掉扩展轮漂移漏洞

- **问题**：度量路径只传 `degrade:false`（关第三轮降级），**第二轮 glossary 扩展仍会跑**——词条增删让 bench / --eval / --replay 分数漂移（跨版本不可比，污染 IMP-EVAL-DROP 相邻对比判据）；replay 把「扩展捞回」记成「已修复」污染修复率。A 虽已被 P6 出局，此漏洞与 A 无关、现在就存在。
- **修法**：`searchMemory` 新增 `strict` 参数（默认 false），经 **`searchStrict(opts)` 单点**注入三闸（`degrade:false + minCovOverride:null + strict:true`）：主路径 minCov=组数、跳过扩展轮、跳过降级轮。五个度量入口全换用：`bench --from` / `reflect --eval` / `reflect --replay`（两处）/ `bench --scale` / `bench --bloat` AND 基线；bloat 的 A 模式保留 `minCovOverride` 评测口（语义自带无兜底轮）。排序键与用户侧同一套，严格通道排位 = 用户侧主路径命中排位。
- **不做什么**：用户侧不加 `--strict` 开关（兜底是产品语义，度量是显式身份，两者不混）；`kom search` 行为逐字节不变。
- **自测**：新增组 128（25 断言：漂移免疫行为探针——glossary 词条在场 eval 仍 0/1、删词条分数逐字不变；bench --with 带/不带词条 --json 逐字节一致；用户侧扩展/降级照旧、--strict 拒收；四模块源码守卫禁散写 degrade:false；全组命中同口径）。
- **文档**：设计档 `docs/plan/2026-11-21-p7-strict-and-channel.md`（形态拍板表 + 与 B10/设计档 §4.7 八的关系）；前置清单 P7 回写 ✅、§四.3 完成；decisions 新条目（带别名）；command-reference 度量路径口径同步。
- **未改**：用户侧检索语义、C 降级路径、P6 出局裁决、A 重开条件（串联两关不变）。

## 0.0.64 — 2026-11-21

### 新增：P6 候选膨胀压测（bench --bloat）——方案 A 实测出局

- **问题**：前置清单 P6 要求量「A（minCov=ceil(n/2)）放宽后候选膨胀是否撞 `BM25_MAX_DOCS=200` 尾部降级——一放宽就撞则 A 直接出局」。现有 `--scale` 只测单词全命中（AND/A 无差异），量不到 A 的候选面。
- **评测专用放宽参数**：`searchMemory` 新增 `minCovOverride`（默认 null，行为逐字节不变）——把主路径入列阈值压到指定组数模拟 A，跳过扩展/降级轮（A 的语义就是主路径直接放宽）；夹取在 1..组数，不给传 0 变全量留暗门。用户侧命令不暴露此参数。返回值新增 `bm25Tail`（尾部降级未打分条数，未触发恒 0），压测据此算触发率。
- **新工具**：`scripts/lib/bloat.mjs` + `kom bench --bloat <docs…> [--rounds 1..20] [--json]`（第四口径，与 --from/--scale/--pairwise 互斥，三处旧入口同步补拦）。夹具：一日志一文档、每文档 1 条含高频词，n=3/n=4 查询（第 4 词全语料不出现）对照严格 AND vs A；指标：候选数/膨胀倍数/尾部降级/冷热读 p50/p95。判定单点 `judgeBloat`：出局判据只有「A 任一档触发尾部降级」一条，不拍脑袋加耗时阈值；AND 基线自身超限时如实标注不冒充 A 的出局证据。账本 `local/reflect/bloat.jsonl` 留最近 50 次运行（按整次 run 截断）。
- **实测结论（7 轮，报告 `docs/plan/2026-11-21-p6-candidate-bloat-report.md`）**：A 从 201 个含高频词文档起触发尾部降级，@1000 档 80% 候选不打分；耗时与 AND 持平（成本在读盘不在打分）——**出局理由是排序质量截断，不是墙钟**。前置清单 §五 升级为「P6 实测出局」，重开条件串联两关（先候选面截断方案，再 P0 增量证据）；P6 状态回写 ✅。
- **自测**：新增组 127（58 断言：夹具口径 AND=half/A=every、@300 恰好隔离「A 才撞」、判定单点、账本隔离、四口径互斥、入参拒收、评测参数不泄漏用户侧、默认行为逐字稳定、源码守卫）；组 117 白名单登记 `bloat` 模块依赖边。
- **文档**：kom.mjs 帮助补 --bloat 段；前置清单 P6/§四/§五 回写；decisions 新条目（带别名）。
- **未改**：用户侧检索语义、排序键、C 降级路径、--scale/--pairwise/--from 行为全部不变。

## 0.0.63 — 2026-11-21

### 新增：漏检账本自动起账（P1）——search 零命中机械落账，期望留给裁决

- **问题**：miss 账本是零代码约定（人手写日志 `miss:` 行），实际长期 0 条 → P1「真实漏检 ≥20 例」永远不满足，方案 A 与向量两条路都被卡住（`docs/plan/2026-11-20-option-a-preconditions.md` §三 P1）。失败形态与反思定时器同型：记账动作没有机械触发点，纪律寄托在自觉上必然断链。
- **写入端**：新增 `scripts/lib/misses.mjs`——`cmdSearch` 全类别（scope=all）真零命中（无读取失败、无 `--since/--until/--as-of` 时间过滤）时自动追加 `local/reflect/misses.jsonl`（`{date, q, src:"search-zero"}`）；同日同查询归一化去重（NFKC + 小写 + 空白折叠，与检索同一把尺），隔天再犯是新行（复发信号）。scope 收窄的零命中不记——那问的是「这一类里有没有」，条目可能在别的类别，不是语义漏检（实测：conventions 条目用 `--scope decisions` 查零命中曾被误记，落地当轮修正）。写侧走尽力而为锁（F-12 同型）+ 严格读取（读不到不当空文件覆盖）；超 `budget.missesKB`（64KB）先裁 `budget.missesKeepDays`（180 天）外的旧行、再裁最旧行，最新一行恒保留。只读模式 / 无项目层 / eval / replay / bench 不记（度量路径走 `searchMemory` 不经过命令层）。
- **关键取舍（decisions 2026-11-21）**：自动行**只有查询没有期望**——“该不该找到”未裁决前不替引擎定标准（paraphrase 扩容对「未裁决不入集」的否决同样适用于机器记账）。起账机械、裁决人工：agent 裁决后在 `kom log` 正文写 `miss: <词> → <期望>`，消费端按窗口内同查询认已裁决、自动行让位不双计。
- **消费端**：`findMissLedger` 合并两源（日志 miss 行 + 未裁决自动行），`total` 同口径供扫描量行与 `reflectSignalSince` 增量基准；`reflect` 漏检段单列「自动起账待裁决 N 条」+ 逐条查询与裁决指引；`status` 新增漏检账本行（含待裁决数）；`reflect --replay` 零日志 miss 行时先列自动账待裁决行（无期望不能重放，`source:"auto"` 落 metrics），再兜底 eval 查询集；`improve` 证据面带待裁决数。热度表单位从「个日报」改为「天」（自动行不在日报里）。
- **输出契约**：零命中输出新增一行机制说明（措辞描述机制而非本次结果——记账尽力而为且同日去重，两种情况下提示逐字稳定，「相同查询标准输出稳定」既有断言不破）。
- **自测**：新增组 126（47 条断言：落行 / 去重 / 归一化 / 资格边界（scope 收窄、时间过滤、只读、无项目层、eval 不污染）/ reflect 与 status 可见 / 裁决让位 / replay 不冒充 / 跨日复发 / 轮转 / 源码守卫）；组 78 参数面 39→41；组 117 白名单登记 `search→misses`、`reflect-read→misses/normalize`；组 50 入口瘦身守卫触发——分组注册表拆出 `scripts/selftest-groups.mjs`（入口只留调度，新增分组不再挤入口体积）。
- **文档**：`references/memory-hygiene.md` 补自动起账条目；`references/command-reference.md` 的 search / status / reflect / --replay 四行同步；`kom.mjs` 帮助文案同步；前置清单 P1 状态改「起账通道已通，样本累积中」、§六 回填口径更正（replay 是消费端不是写入端）；glossary「漏检账本」词条与 decisions 新条目（带别名）。
- **未改**：日志 `miss:` 行仍是唯一自带 ground truth 的通道；`reflect --eval` 题源、`bench`、排序键、降级语义全部不变。

## 0.0.62 — 2026-11-20

### 变更：过程进开场——recall 摘要带每日结论/踩坑，收尾要求留路径与依据指针

- **问题**：接力棒只带结果。下一场读开场摘要只知道「做了什么」，不知道「试过什么、哪条死了、为什么改道」——过程要么根本没写，要么写了（`## 结论 / 踩坑` 分区）却不进开场摘要（只摘「完成」前 2 条），于是下一场重走一遍。
- **recall**：7 天摘要每天除「完成」前 2 条外，再取「结论 / 踩坑」第一条，前缀 `LESSON <日期> ·`（70 字截断）；摘要标题行同步说明。只摘结果等于只交结果，过程必须进开场。
- **SKILL.md / SKILL.en.md**：收尾步骤 1 要求焦点行带 `→ 依据:` 指针（文档锚点 / log 时间点 / commit），下一场直达判断现场而不是猜关键词；步骤 2 要求非平凡探索写「试过什么 → 哪条死了 → 为什么改道」，并明确有取舍的结论必须落 `decisions.md`（log 按日期翻，decisions 可检索）。
- **自测**：新增组 125（摘要带 LESSON 且每日只取第一条、完成仍限 2 条、SKILL 双语同口径）。
- **未改**：日志三分区结构（`scripts/lib/loops.mjs:167` `LOG_HEADINGS`）与 tidy 瘦身规则；不新开机器可读轨迹层（理由见 decisions 2026-11-20「过程靠 log 的结论/踩坑进开场摘要」）。

## 0.0.61 — 2026-11-20

### 变更：SKILL.md 按技能标准格式重排（frontmatter 元数据 + 三段骨架）

- **问题**：入口文件是「能力说明书」而不是「技能卡」——frontmatter 只有 name / description / version，缺平台元数据（emoji、依赖声明）；正文按机制组织（双通道、两层记忆、三个时刻…），没有标准骨架里的「何时使用 / 执行清单 / 输出标准」三段，模型得读完整篇才知道该在什么时候动手、产出什么形态。
- **frontmatter**：补 `metadata.openclaw`（`emoji: 🧠`、`requires.bins: ["node"]`——脚本确实要 Node ≥18）；`description` 收敛为纯触发条件（去掉机制措辞，只留「何时调用」），并保留 `时调用` 这一锚点。
- **正文重排**：新增「何时使用」（触发场景 + 触发验证方法）、「输出标准」（形态 / 位置 / 开场三句话 / 收尾两件产出 / 可验证判据）两节；原「三个时刻」改名「执行清单（三个时刻）」，让动作段紧跟触发段；双通道与两层记忆作为背景资料后置。历史细节仍只留 `CHANGELOG.md`，入口体积 21.5KB（预算 24KB）。
- **英文镜像同步**：`SKILL.en.md` 同样补 `metadata`、新增 When to use / Output standards、Three moments 改名 Execution checklist: three moments，保持与中文同序。
- **未改**：所有命令说明、铁律、参数与按需加载表原样保留（`E2` 命令清单与 `C12` 主动提议安装等文档契约断言不受影响）。

## 0.0.60 — 2026-11-20

### 新增：引擎侧消费账（glossary 扩展真被用上时记账）

- **问题**：0.0.59 把冷记忆的误报修到「只剩真冷」，但剩下的两个里 `glossary.md` 仍是代理失真——它每次 `kom search` 都被 `expandKeywords(kws, glossaryTerms(proj))` 读，扩展真的生成备选词并据此重查时，这个文件显然在用，可它永远不会出现在 `hit:` 账里（agent 引用的是决策/条目，不是术语表）。于是它被永久判冷。
- **修法**：新增独立账本 `local/reflect/engine.jsonl`（`scripts/lib/engine.mjs`），记「引擎自己用了这个文件」——目前一档：`cmdSearch` 里 `usedAlts` 非空（扩展真生成备选词并重查过）时记 `glossary.md · glossary-expand`。只在 `proj && !readOnlyMode()` 分支内写，与 metrics / presented 同一守卫。
- **为什么不并进 hits.jsonl**：两本账回答两个问题——显式命中答「哪条记忆支撑了判断」，引擎消费答「哪个文件还在被引擎读」。混成一本会让 status 的「命中 N 次」同时含 agent 引用与机器行为，数字不可解释（CR-12 的同一理由：口径不同不合并）。
- **为什么按天去重**：扩展在每次 search 都可能触发，逐次记账会把账本灌成调用日志，反而看不出「哪天开始不再被读」；同日同文件同原因只留一行，趋势仍可读。
- **冷判定并入**：`coldFiles()` 把 `engineStats(proj).byFile` 并进 `hitSet`，`glossary.md` 因此不再被判冷；`decisions.md` 仍会报冷——它确实没有引擎消费路径（只被 search 解析展示、被 status 计数），那是**合理信号**，不靠放宽判据消掉。
- **status 输出**：新增独立一行 `引擎消费（近 30 天）：N 次 / M 个文件（…）——search 的 glossary 扩展真生成备选词时记账，无需 hit:`；冷记忆 warn 改为「近 30 天零引用且零引擎消费」，且不再嵌在「有显式命中」的分支里（只有引擎消费、没有显式命中时也要能报冷）。
- **自测：新增组 124（11 条断言）**：扩展确实触发（前置）、落一笔、记的是 `glossary.md`、原因是 `glossary-expand`、同日同因不重复、未扩展不记账、status 列出引擎消费、引擎用过的 glossary 不判冷，以及三条源码守卫（`search` 只在 `usedAlts` 非空时记、`hits` 冷判定并入引擎账、两个账本文件名分开）。G117 读侧依赖白名单同步给 `search` / `hits` 补 `engine`。
- **文档同步**：`references/memory-hygiene.md` 的冷记忆判据补「零引擎消费」，并新增「引擎消费账」一条说明两本账的分工与去重理由。

## 0.0.59 — 2026-11-20

### 修复：冷记忆把归档与声明类文件误判成「冷」（CR-12）

- **问题**：`kom status` 报「冷记忆 4 个」，其中 `owners.md` 与 `open-loops-archive.md` 是设计性误报——前者只在 `kom merge` 报告与 `doctor --team` 按需读，后者是 `kom tidy` / recall 瘦身的机械转存（原文永不删、不进开场加载），两者天生不会被 `hit:` 引用。更要紧的是 `owners.md` 模板已有 618B、`glossary.md` 模板 524B，都过了 `COLD_MIN_BYTES = 512` 门槛——**新建项目一 `init` 就会立刻报冷**，这是把设计当缺陷报。
- **修法**：`hits.mjs` 的 `coldFiles()` 增加 `NON_KNOWLEDGE` 排除集，只排除归档与声明类，真冷的知识文件照报（组 123 里专门有一条断言防「一律不报」空转）。排除集的文件名不在 `hits.mjs` 里散写，而是从 `paths.mjs` 取——为此把 `OWNERS_FILE` 从 `team.mjs` 移到 `paths.mjs` 单点定义，`team.mjs` 改为 `import` + `export {}` 透传，旧调用点不受影响。
- **配套：命中账与展示账对齐**。`decisions.md` 其实在 2026-11-20 14:01 被 `kom log` 的文件级自动匹配认领过一次（`metrics.jsonl` 里 `usedAuto=1`），但 `coldFiles()` 只认 `hits.jsonl` 的显式 hit，所以它仍被判冷。本次不把 `usedAuto` 并进冷判定——自动匹配是「摘要里提到过这个文件名」，语义弱于显式 `hit:`，混进来会让冷记忆指标失去意义；改为给真冷的文件补检索入口。
- **记忆层回填**：`decisions.md` 11 条、`conventions.md` 6 条、`glossary.md` 5 条全部补「别名：」（决策与约定用 2 空格缩进续行、术语表写进「含义」单元格的 `〔别名：…〕`）。这违反 `capture-rules.md:157` 的「不回填历史条目」，属于刻意例外：`kom status` 的「别名覆盖为 0」警告本身就是要求把存量补齐，否则换说法永远搜不到。
- **harvest 候选区**：`local/harvest/2026-11-15.md` 补处置行「已丢弃」——它只采集到 19 条 git 提交标题、来源文件 0 个，无新契约知识；`log/2026-11-15.md:39` 当时已判定无价值，只是漏写处置行，导致 `kom status` 一直提醒。
- **自测：新增组 123（9 条断言）**：`owners.md` 模板确实过门槛（防断言空转）、新建项目不因 owners.md 报冷、归档两个都不判冷、真冷文件（glossary）同场照报、以及三条源码守卫（`hits` 从 `paths` 取常量、`OWNERS_FILE` 单点在 `paths.mjs`、`team.mjs` 不再自行定义）。G117 的读侧依赖白名单同步补 `paths`（`hits` 与 `team` 两处）。
- **实测**：`kom status` 冷记忆从 4 个降到 2 个（`decisions.md` / `glossary.md`，均属「待确认信号」而非缺陷）；别名覆盖从 `0/11 · 0/6 · 0/5` 变为 `11/11 · 6/6 · 5/5`，警告消失；harvest 提醒消失。
- **文档同步**：`references/memory-hygiene.md` 的冷记忆判据补「非归档与声明类」，并写明 `owners.md` 模板过门槛这条具体理由。

## 0.0.58 — 2026-11-20

### 补记：Kimi 桌面版的技能目录要手工链，且只认产品私有那一个根

- **结论先行：`install --link` 覆盖不到这类宿主。** 它遍历 `EDITOR_REGISTRY` 里带 `skillSub` 的条目，目标是 `TOOLS_HOME/<dir>/<skillSub>/keep-one-memory`，只能表达「配置目录在用户主目录下」这个形状。Kimi 桌面版（Daimon bundle）的技能根是 `D:\KimiData\daimon-share\daimon\skills`（由 `resolveSkillsRoot()` 从 `shareDir` 推出，`extra_skill_dirs` 与它同源），落在产品私有路径上，注册表表达不了，`--link` 也就碰不到。
- **更要紧的是：它只认这一个根。** 宿主一旦传了 `skillDirs`，内核 `UserFileSkillSource.load()` 就直接 `return { skills: [] }`（`kernel-bundle.mjs:167453`），`~/.agents/skills` 与品牌 `skills/` 都不再扫。0.0.57 建的 `~/.agents/skills/keep-one-memory` 对桌面版无效——这条在 0.0.57 的 CHANGELOG 里没写清，是本次补记的主因。
- **端到端实测（本机 2026-11-20）**：16:12:03 手工 `mklink /J` 建链接后，16:03 那批会话仍是 `agentsMdPaths` 有值但 `# Skills` 无 keep-one-memory；16:31 新开会话后 `### User` 组从 16 项变 17 项，`keep-one-memory: 跨编辑器/跨会话统一记忆… Path: D:/KimiData/daimon-share/daimon/skills/keep-one-memory/SKILL.md` 出现在列表里。**同一进程内新开会话即生效，不必重启**——`SessionLifecycleService.create` 会跑 `workdir.skills.reloadSources(["user","explicit","extra","plugin"])`（`kernel-bundle.mjs:173733`），已有会话不会自己刷新。
- **链接不会被打扫掉**：`copyBuiltinSkillsIntoManagedRoot`（`_internal/c-WIKXGUGN.js`）只删「`.daimon-managed-builtin-skills.json` 里记过、且源里已消失」的项，清单外的目录一律不动。所以手工 junction 是可持续的，不是一次性 hack。
- **文档同步**：`references/command-reference.md` 新增「技能目录」段（判据 + 为什么是那条路径 + 重扫时机）；`README.md` / `README.en.md` 的安装段补「例外：技能目录在用户主目录之外的宿主」；`SKILL.md` / `SKILL.en.md` 补一条同义要点。
- **不做的**：不往 `EDITOR_REGISTRY` 加绝对路径条目。注册表的 `dir` 语义是「相对 `TOOLS_HOME`」，为一家宿主破例会让 `wire` / `doctor` / `install` 三处的相对化逻辑都要加分支；这条属于本机环境配置，写进文档让使用者手工做一次更合适。

## 0.0.57 — 2026-11-20

### 新增：跨工具通用入口 `~/.agents/AGENTS.md`

- **`EDITOR_REGISTRY` 补「通用 .agents」条目**（`.agents` → `~/.agents/AGENTS.md`，header `# AGENTS.md`，`skillSub: skills`）：`kom wire` / `init --global` 会写这条指针，`kom install --link` 会把技能链到 `~/.agents/skills/keep-one-memory`。它和 `~/.kimi-code/AGENTS.md` 是两个文件，两条都写——Kimi 内核 `loadAgentsMdForRoots` 里 brandDir 与 `realHome/.agents` 是并列加载，不是二选一。
- **动机（推翻 0.0.56 的「刻意不登记」）**：0.0.56 当时的理由是「本机仅 Kimi 一家文档确认读它，Kimi 已有专属入口」。实测推翻了这个前提——本机跑的是 Kimi 桌面版（Daimon bundle），不是 Kimi Code CLI：它的 `brandHome` 解析到 `D:\KimiData\daimon-share\daimon\runtime\kimi-code\home`，`~/.kimi-code/` 整套是 2026-11-05 的陈旧安装（桌面版根本不读）；而它的 `config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 整体重写，手工追加的 `[[hooks]]` 存不住。桌面版能读的只有 brandHome 与 `realHome/.agents` 两条 AGENTS.md，技能根只有 brandHome/skills 与 `~/.agents/skills`（`pushFirstExisting` 只取第一个存在的）。通用入口是产品私有目录之外唯一稳的那条。
- **`wire` 的「支持的入口」清单改为从注册表派生**：原来是 `wire.mjs:237` 一行写死的字符串，加了 Qoder CN / Kimi Code / 通用 .agents 之后已经漏报三个，`wired===0` 时把人指向一份过期名单。现在按 `EDITOR_ENTRIES` 生成，`~/` 前缀在能相对化时才用（绝对路径原样显示）。
- **自测**：组 A1 补 1 条（注册表含 `'.agents/AGENTS.md'` 与 `'.kimi-code/AGENTS.md'`）；组 1 补 1 条（建 `.agents/skills` 后 `kom wire` 写出含 `keep-one-memory:start` 与 `收尾要写` 的指针）。
- **文档同步**：`README.md` / `README.en.md` 的入口清单补到 10 条并说明通用入口的用途；`SKILL.md` / `SKILL.en.md` 补一句「没有 hook 写入口的宿主靠指令文件」；`references/command-reference.md` 的 `wire` 行同步。

## 0.0.56 — 2026-11-20

### 新增：Kimi Code 接入（第二个 hook 宿主，且是唯一的 TOML 宿主）

- **新增 `kom hook --target=kimi-code`**：Kimi Code 官方支持 `SessionStart`（matcher `startup|resume`）与 `SessionEnd`（matcher `exit|archive`），hook 写在 `~/.kimi-code/config.toml` 的 `[[hooks]]` 数组里，stdout 会追加进开场上下文——与 `kom boot --format=json` 同构，所以开场注入与散场取证两件事都能做，不需要像 Trae 那样退化成只装开场。
- **TOML 宿主走块级文本增删，不引 TOML 库**：只为一个宿主加解析依赖会打破零依赖承诺，而 hooks 恰好是块结构。新增 `tomlBlockRanges` / `tomlField` / `tomlDropBlocks` / `tomlAppendBlocks` 四个小函数，按 `[[hooks]]` 切块、只认 `event` / `matcher` / `command` / `timeout` 四个字段（Kimi 多一个未知键会让整个配置加载失败），幂等判据复用 JSON 宿主同一条命令特征正则。卸载只删自家块，用户原有配置逐字节保留（自测 B21 直接断言字符串相等）。
- **踩坑：TOML 字符串要反转义再匹配**。第一版直接拿 `"C:\\a\\kom.mjs"` 的字面值去匹配按单反斜杠写的命令特征，`KOM_CMD_RE` 永远不命中，表现为「装完 status 报未装、卸载删不掉」。`tomlField` 现在按 TOML 转义规则还原（`\\` / `\"` / `\n` / `\t`）后再返回。
- **`EDITOR_REGISTRY` 补 Kimi Code 条目**（`.kimi-code` → `~/.kimi-code/AGENTS.md`，header `# AGENTS.md`，`skillSub: skills`）：`kom wire` / `init --global` 现在会把指针块写进 Kimi 的用户级指令文件。跨工具的 `~/.agents/AGENTS.md` 刻意不登记——本机仅 Kimi 一家官方文档确认读它，且 Kimi 已有专属入口，再开一条只增加维护面。（**0.0.57 已推翻**：实测本机跑的是桌面版，`~/.kimi-code` 它根本不读。）
- **文档同步**：`references/command-reference.md` 的 hook 行补目标清单与 TOML 差异说明；`README.md:76`、`SKILL.md`、`SKILL.en.md` 的宿主枚举补 Kimi Code；`suggestHookInstall` 的目录提示补 `.trae` / `.trae-cn` / `.kimi-code`（此前漏了 Trae 两家）。
- **自测：组 110 增 6 条（B21）**：写两个块且 event 正确、保留用户原有配置、重复安装仍两块、status 两件事都点到、卸载后逐字节还原。全量 2839 通过 / 0 失败；check 82/82；质量账已追加 v0.0.56。

## 0.0.55 — 2026-11-18

### 修复：Qoder CN 纳入全局指针入口

- 编辑器注册表里的 Qoder 条目（`.qoder-cn`）从「无全局指令文件」改为 `~/.qoder-cn/AGENTS.md`：`kom wire` / `init --global` 会把指针块写进 Qoder CN 的用户级规则文件，不再只靠 skill 触发或项目指针。
- `doctor` 的「按需加载」点名样例改用 WorkBuddy（Qoder CN 已有入口）；自测组 A1 补 Qoder CN 的 wire 写入断言与注册表映射断言。
- 自测：全量 2833 通过 / 0 失败（2237 次 kom 子进程，100.6s）；check 82/82；质量账已追加 v0.0.55。

## 0.0.54 — 2026-11-18

### 修复：评审批六（CR-8 / CR-9 / CR-10 / CR-11）

- **usage 阈值接回单点**（CR-8）：`kom --help` 里的 12 条 / 20 条 / 每文件 5 条 / 800 / 12000 / 16KB / 512KB / 14KB 全部改为插值——预算读 `config.defaults.json`，检索常量直接 import `search.mjs`；正文末行注明「默认值，项目覆盖以 kom config list 为准」。改默认值后 usage 立即跟随（实测 14→15KB）。
- **openFile 去 shell**（CR-9）：`kom ui --open` 改参数数组 `cmd /c start "" <路径>`（macOS `open`、Linux `xdg-open`），不再 `shell:true` 拼路径；含空格与中文的产物路径实测可打开。
- **真 kill 注入**（CR-10，用户拍板接受测试缝）：`base.faultPoint(name)` 仅在 `KOM_SELFTEST=1` 且 `KOM_SELFTEST_FAULT=<点名>` 双闸命中时向自己发 SIGKILL；`batch start` 在「卡已置在途、焦点未推进」之间埋 `batch-after-card-save`。组 121 用真 kill 验证半状态可检测、`batch start` 幂等补水位，并断言单开任一变量均不触发。
- **flaky 隔离与现场采集**（CR-11）：失败组重试一次（上限 1）；重试通过则首跑计数作废、记 `flaky{group,sandbox,tail}` 并保留沙箱；重试仍红照常判红并附首跑尾巴。失败明细带组号标签；`KOM_SELFTEST_NO_RETRY=1` 供负向探针关闭重试。
- 自测：组 119（11）/ 120（3）/ 121（5）/ 122（5）；全量 2832 通过 / 0 失败（2235 次 kom 子进程，104.9s），check 82/82。

## 0.0.53 — 2026-11-18

### 修复：评审批五（CR-7 跨项目聚类规模护栏）

- 两两内核抽出 `pairwise.mjs`（纯计算）：`cross` 的连通分量聚类与 `global-tidy` 的并条候选共用，`cross.mjs` 里未使用的 `pairSim` 记账一并移除。
- 新增条目上限 `cross.pairwiseMaxEntries`（int，scope=project，默认 2000）：`status --cross` 与 `tidy --global` 超限时只截断比较面，并显式输出「已截断 N 条（上限 X）」与调大方式（`kom config set … --basis`），退出码不变；**阈值是临时护栏，等真实大登记册样本再定值**（挂账见修复卡 CR-7）。
- 新压测档 `kom bench --pairwise <n[,n…]> [--json]`：合成多项目条目，直接量两处 O(n²) 内核（默认建议 200,500,1000，上限 5000），输出首末档斜率判定（实测/预测 ≈1 即 n²）。纯内存夹具，不建沙箱、不碰真实记忆层；与 `--from/--with/--scale` 互斥。
- 参数面：组 78 参数计数 38→39；`--pairwise` 进白名单、命令参考与 usage；读侧归属表（组 117）补 `pairwise` 依赖边。
- 自测：组 118（10 断言）+ 文档锚定 1 条；全量 2808 通过 / 0 失败（2221 次 kom 子进程，104.3s），check 82/82。

## 0.0.52 — 2026-11-18

### 修复：评审批四（CR-6 只读层守护升级为归属表）

- 分层守护从「3 条禁边 + 单模块白名单」升级为**归属表**（组 117）：`recall` / `search` / `improve` / `bench` / `reflect-read` / `reflect-read-extra` / `cross` / `hits` / `scale` / `wrapup` / `lifecycle` / `timeliness` / `team` 逐模块登记允许依赖，出现白名单外的边即红，报错点名「模块 → 依赖（写命令层 / 未登记模块）」；白名单拼错模块名、模块缺失也会红。
- 检测器搬迁：`reflectEntryKey` / `newScanBucket` / `findDuplicateGroups(In)` / `findStalePending(In)` / `readDismissed` / `findMissingTerms` 搬到新模块 `reflect-read-extra.mjs`（依赖 learned，与窄依赖的 `reflect-read.mjs` 分开，避免 recall 开场路径重新传递依赖写锁层）；`rankOf` / `EVAL_TOP_K` / `evalHitOf` 归入 `reflect-read.mjs`。`reflect.mjs` 保留写侧应用并 re-export 两个只读面，旧调用点不破。
- `improve.mjs` / `bench.mjs` 改吃只读面，不再从 `reflect.mjs` 取纯读函数。
- 自测文件：组 117 独立到 `groups-u.mjs`（groups-e 触及 60KB 上限）；组 46 的 AF-1 专项断言保留 recall 侧两条。
- 自测：组 117（7 断言）；全量 2797 通过 / 0 失败（2207 次 kom 子进程，115.6s），check 81/81。负向探针：给 `bench.mjs` 加 `import { appendLog } from './loops.mjs'` → 组 117 报「bench.mjs → loops.mjs（写命令层）」变红，已撤回。

## 0.0.51 — 2026-11-18

### 修复：评审批三（CR-5 散场取证按会话归属，方案 A）

- `boot` 按 stdin 的 `session_id` 记最近 8 个开场（`lastver.boots`，超限淘汰最旧）；`bootTs` 保留为单槽兼容。
- `capture --hook` 优先用自己的 `session_id` 配对开场；无 `session_id` 的老宿主退回 `bootTs` 并提示。多编辑器交错开场时，先开场后关闭的那场不再被后开场的起点误判「没动过记忆」而静默丢证据。
- 证据新增归属字段 `host` / `entry` / `session`；安装器把 `capture --entry=<目标>` 写进 SessionEnd 命令（旧钩子重装后生效，缺失记 `unknown`）。
- 参数层：`--entry` 进白名单与命令参考（仅 `capture`，手工 capture 也可标注来源）；`boot` 的用法不变。`session_id` 统一清洗（可打印字符 + 128 字符上限），boot/capture 共用一处。
- 自测：组 116（13 断言）+ 安装器断言补 `--entry` 与文档锚定各 1 条；全量 2792 通过 / 0 失败（2207 次 kom 子进程，117.0s），check 79/79。

## 0.0.50 — 2026-11-18

### 修复：评审批二（CR-4 门闩容错 + 审计账本更正）

- **F-20 门闩容错**（组 115）：`lock.withGate` 的 `finally` 不再裸抛 `rmdirSync`——`ENOENT`（已清掉）/`EPERM`/`EACCES`/`EBUSY`/`ENOTEMPTY` 只向 stderr 提示「门闩残留，需人工清理」，白名单外错误照抛；残留门闩走「EEXIST → 保守拒写 + 人工清理」，不自愈。`withGate` 与 `isTolerableGateError` 导出作为测试缝（action 内塞哨兵复现 ENOTEMPTY + 白名单谓词断言）。
- **审计账本更正**：`.scratch/archive/2026-11-15-00-deep-audit.md` 头行改为逐项可核对口径；更正 F-13（0.0.49 才修）、F-20（0.0.30 误记已修，0.0.50 实修）；F-14 拆 F-14a（已修）/ F-14b（usage 漂移，CR-8 未修）；遗留更新为 F-14b / F-26。
- 自测：组 115（6 断言）；全量 2777 通过 / 0 失败（2184 次 kom 子进程，189.7s），check 79/79。

## 0.0.49 — 2026-11-18

### 修复：评审批一（CR-1 / CR-2 / CR-3）

- **CR-1 换焦点去重改精确匹配**（组 112）：`setFocus` 归档判重不再用裸 `includes` 扫全文件，改为「下一步」分区内条目本体整条相等（剥列表/勾选/接自焦点前缀/日期同尺）；子串焦点与现场分区子串不再吞掉旧焦点存档，真重复跳过时给出提示。
- **CR-2 冷记忆前缀收敛到单点**（组 113）：新增 `memRelPrefix(proj)`（`project.mjs`），search label / hits 冷判定 / lifecycle 展示账共用；`docs/memory` 布局被引用的文件不再误报冷，冷名单前缀按实际布局显示。
- **CR-3 原子写 tmp 残留纳入忽略**（组 114 / F-19）：`localIgnoreEntries()` 增 `.*.tmp-*`（wire 写入与 doctor 体检共用）；`kom init` 与补行路径同源，已提交仓库的 tmp 残留不再污染 `git status`；README / sync-guide 说明同步。
- 升级提示：老项目 `.gitignore` 缺 `.*.tmp-*` 时 `kom doctor` 会报缺排除行（退出码 1），跑一次 `kom init` 补行。
- 自测：新增组 112–114（20 断言）；全量 2771 通过 / 0 失败（2184 次 kom 子进程，121.2s），check 79/79。

## 0.0.48 — 2026-11-18

### 修复：缺词判重改按「已收录集合」（F-25）

- 新增 `glossaryCollectedTerms`（`markdown.mjs`）：从 glossary 表格解析「术语名（首列）+ 含义单元格里的〔别名：…〕」，返回小写集合。
- `findMissingTerms` 不再把整份 glossary 当子串判重：定义正文里偶然出现的词（如别条定义里的 "log"）不再永久抑制缺词候选；术语名与别名仍算已收录。
- 口径已记入 decisions.md：**定义正文出现不算收录**。
- 组 54 增 4 条断言（TDD：先红 1 后绿）：定义正文出现仍提名、术语名不提名、别名不提名、未收录词正常提名。

## 0.0.47 — 2026-11-18

### 新增：CodeBuddy 进入内置编辑器注册表（指针可达用户规则文件）

- CodeBuddy 的用户级规则 `~/.codebuddy/rules/RULE.mdc`（CodeBuddy 设置里「用户规则 / alwaysApply」就是它）此前只能靠 `editors.json` 手工挂；现纳入 `EDITOR_REGISTRY`：`.codebuddy` 目录存在即由 `kom wire` 自动维护指针块。
- 与钩子通道互补：CodeBuddy 已有 SessionStart / SessionEnd；这次补的是常驻指令通道——没跑 hook 的会话也能看到 recall 与 `kom search` 引导。
- 注册表断言新增 1 条：CodeBuddy 在册且 file 指向 `rules/RULE.mdc`；`wire` 的「支持的入口」提示同步补上该路径。
- 本机 `editors.json` 里临时的同名自定义条目已删，避免与内置入口重复（载荷按绝对路径去重，但配置应单一来源）。

## 0.0.46 — 2026-11-18

### 优化：检索引导进常驻指针与 SKILL

- 背景：`kom search` 原来只在 recall/boot 输出末尾与 SKILL 加载后可见；没装钩子、模型也没跑 recall 的会话看不到这个能力。用户拍板「常驻指针 + SKILL」双写。
- `kom wire` 的全局指针块新增一行检索引导（带脚本绝对路径的 `search` 命令）；`kom init` 写的项目 `AGENTS.md` 块也新增一行（不带本机路径，随 git 跨机器生效）。
- `SKILL.md` / `SKILL.en.md` 的 RECALL 节各补一条「会话中查具体条目用 `kom search`」。
- 指针块断言新增 2 条：全局块与项目块都必须含检索引导（缺任一处即红）。
- 已装机的旧指针块不会自动更新：需要重跑 `kom wire` / `kom init` 才拿到新行。

## 0.0.45 — 2026-11-18

### 修复：MEMVER 指纹归一化（F-21）

- `scripts/lib/memory.mjs` 的唯一哈希点先剥 BOM、把 CRLF/CR 统一为 LF 再取摘要：`autocrlf` 重检出、编辑器批量转换行尾不再被误判成并行写入而拒写。读侧写侧共用这一个哈希点，不存在第二套口径。
- 代价（用户拍板）：既有 MEMVER 全部变更一次，所有项目 lastver 失效一次；升级后首次写命令前跑一次 `kom status` / `kom recall` 即恢复，不丢数据。
- 组 28 增 4 条断言：CRLF 重写、BOM 前缀、BOM+CRLF 组合都不改变指纹；真实内容改动仍推进指纹。
- 协议文档同步：`references/memory-architecture.md` 的「指纹算法」段改为归一化口径。

## 0.0.44 — 2026-11-18

### 新增：Trae / Trae CN 钩子目标（只有开场，没有散场）

Trae 的全局钩子不在 `settings.json`，而是独立的 `~/.trae/hooks.json` / `~/.trae-cn/hooks.json`，顶层是 `version:1` + `hooks`；官方六类事件（SessionStart / UserPromptSubmit / PreToolUse / PostToolUse / Stop / Notification）**没有 SessionEnd**。

- **新增 `--target=trae` / `--target=trae-cn`**：安装 `hooks.json` 里的 `SessionStart`（`--format=json`，输出的 `hookSpecificOutput.additionalContext` 与 Trae 契约一致）。`version` 缺省补 1；用户已有的其他事件条目原样保留。
- **不写 matcher**：Trae 的 `matcher` 只对 PreToolUse / PostToolUse / Notification 有效，SessionStart 组里带上无效字段没有好处。
- **不伪造 SessionEnd**：Trae 没有该事件，不拿 `Stop` 当替身（每个回合结束都会跑，会刷出噪声证据）。`status` 对 Trae 明确打印「SessionEnd 不适用（散场取证不可用）」；`uninstall` 与 install 对称，且不会把 `hooks.json` 删成缺 `hooks` 键的残件。
- **Windows 调用符 `&`**：Trae 在 Windows 下用 PowerShell 执行 hook，命令以引号路径开头会被解析成字符串（`UnexpectedToken`，退出码 1）。Trae 两目标的命令前补 `& `；实测改后 Exit 0，stdout 的 `additionalContext` 正常注入（2026-11-18）。
- **安装提示**：Trae 侧需在「设置 > Hooks」确认全局 Hook 已启用；运行方式若为「沙箱运行」，boot 读写 `.keep-memory` 会被拦，需切「本地自动运行」。
- **组 110 增 7 条断言**：hooks.json 顶层 version 与 SessionStart 落位、PowerShell 调用符 `&`、SessionStart 不带 matcher、用户已有条目不被改动、不写 SessionEnd、status 文案、卸载后保留 version 与用户条目。

### 修复：只读模式放行 `boot`（DSH 钩子链路）

DSH（DeepSeek Harness）的 hook 由官方桥插件在受限沙箱里执行，写工作区与 `~/.dsh` 都 EPERM，`KOM_READ_ONLY=1` 是唯一能跑通的形态；但只读白名单漏了 `boot`，导致 `kom boot` 被入口拒收、开场不注入。

- **`READ_ONLY_ALLOWED` 增 `boot`**：boot 与 recall 同源，写侧本就被 `readOnlyMode()` 守卫（跳过自动瘦身、lastver、展示账），放行不产生写副作用。
- **代价明写**：只读 boot 不写读侧指纹，写前对账 fail-open；可写宿主仍用不带 `KOM_READ_ONLY` 的形态（`boot.mjs` 头注与命令参考已同步）。
- **组 110 增 2 条断言（B24）**：只读 boot 输出合法 json、不落 `.kom-lastver.json`。

### 修复：质量记录 `--note` 参数顺序

`quality-record.mjs` 原先只认 `argv[0] === '--note'`，`--force --note "…"` 会把备注静默丢掉（0.0.44 记账时实测踩到）。改为顺序无关解析，支持 `--note=<备注>`；`--note` 缺值直接报错，不再静默。

## 0.0.43 — 2026-11-18

### 新增：SessionEnd 散场取证——收尾不再只靠模型记得

0.0.42 只保证开场；会话结束时没写日志，下一场仍从旧水位接。SessionEnd 不能阻塞也不能唤醒模型，直接跑 `kom status` 的输出没人看；改成取证：证据落本地，下一次开场点名。

- **`kom hook install` 同时写 `hooks.SessionEnd`**：命令为 `capture --hook`，不写 matcher（Qoder 匹配退出原因、CodeBuddy 无匹配语义，缺省即全部结束都记一笔）。`uninstall` 两侧对称清理；`status` 分别报告 SessionStart / SessionEnd，任一命令路径失效仍报红（退出码 1）。
- **`kom capture --hook`**：cwd 取 stdin 事件（hook 进程目录不可靠）；额外记 `sessionStart`（本场开场读时间）与 `unflushed`（当日日志 mtime 早于开场读，或当日根本没有日志）。仍只写 `local/pending/`，不碰 MEMVER、不入 git。
- **`kom boot` / `kom recall` 点名**：上一场记了 `unflushed` 且对应日志仍未补写时，输出「上次会话未收尾：<日期>…」；补写后自清（日志 mtime ≥ 散场时间即不再念）。今日缺日志仍由既有 `pendingNote` 负责，两条不重复。
- **基础层**：`readHookInput` 从 boot 抽到 base（boot / capture 共用）；`requireProject` 支持从 hook 事件 cwd 找项目；`--hook` 进 capture 的合法开关白名单；lastver 新增 `bootTs`（只由 boot 写，会话中途 recall 不刷新）作为本场起点判据。
- **组 110 增 14 条断言**：SessionEnd 安装 / 幂等 / status / 卸载保留原键；capture --hook 的 stdin cwd、`sessionStart`、`unflushed`、今日去重、跨日点名、补写自清；本场没动记忆不落证据、动过才落；中途 recall 不顶替本场起点（锁 `bootTs`）。
- **端到端接线验证（2026-11-18）**：按装机写入的原命令喂真实 SessionEnd 事件，确认 pending 落盘、`boot` 点名成立；随后发现纯问答会话会因「今日旧提交」误落证据，补了「本场是否动过共享记忆」的门（`files` mtime ≥ 开场读，或开场后有过提交；开场读未知时保守放行）。现行为：没动过记忆的会话不落证据、下一次开场不误报。**宿主级 SessionEnd 尚未实机触发**：已装机的四台宿主需要真正关闭会话或退出应用才会发事件，API 层面的 stop 不算；待下一次真实关闭时核对 pending。

## 0.0.42 — 2026-11-18

### 新增：Qoder / Qoder CN 的 SessionStart 钩子目标

`kom hook` 原来只认 WorkBuddy 两版与 CodeBuddy；Qoder 两版同为 SessionStart 通道，但目标表里没有它们，装了也用不上。

- **新增 `--target=qoder` / `--target=qoder-cn`**：分别写 `~/.qoder/settings.json` 与 `~/.qoder-cn/settings.json` 的 `hooks.SessionStart`（`matcher:"startup"`、`--format=json`）。Qoder 的 SessionStart 从 stdout JSON 的 `hookSpecificOutput.additionalContext` 注入上下文（官方文档 extensions/hooks；本机 qoder-context 插件同为该形制），`kom boot --format=json` 的输出正好对上。
- **检测 / 状态 / 卸载走同一条路径**：配置目录存在才算「已安装」；幂等按命令特征判定，不碰宿主 schema 之外的字段；命令里的绝对路径失效在 `status` 里报红（退出码 1）。
- **实机验证（2026-11-18）**：四台宿主全部触发成功——
  - Qoder CN：不重启宿主，安装后直接新开会话即触发（`.kom-lastver.json` 出现 `cmd=boot`）；追问探针会话，模型逐字复述注入首行 `# kom boot — hook 注入清单…`。
  - Qoder：会话落点在其默认工作区（`Documents\Qoder\…`，无项目记忆），模型复述了首行与 `# project: 未找到项目记忆`——证明 hook 执行且注入送达（boot 的 fail-open 分支）。
  - CodeBuddy：`HookExecutor` 日志记下执行命令 `kom.mjs boot --format=plain`，`cmd=boot` 落账，且 `HookMiddleware` 记「Stored hook contexts on request for later injection」。
  - WorkBuddy AI：`cmd=boot` 落在本项目；会话 trace 里模型复述了注入首行。
  - 安装提示据此按宿主区分：Qoder CN 明说「新开会话即生效」，其余仍提示重启（其余三台均为安装后新启动的进程）。
- **组 110 增 5 条断言**：`--target=qoder` 只动 Qoder、写 json 格式、保留原有设置键、`--target=qoder-cn` 写另一边、重复安装不堆条目。

## 0.0.41 — 2026-11-18

### 修复：hook 装不上等于没装——补三个安装触发源

0.0.40 只解决了「怎么装」，没解决「什么时候想起来装」。三处缺口：`kom init` 从不提；`doctor` 的断电探测只在「有记账且过期」时触发，新项目一路静默——而「技能装了、hook 没装」恰恰是最普遍的状态；`SKILL.md` 只写了能力说明，没有让模型主动开口的依据。

- **`kom init` 结尾提议一次**：记忆层刚建起来这一刻是唯一自然的时机，只在**首次**初始化时发（重复 init 不再念）；检测到 `.workbuddy` / `.workbuddy-ai` / `.codebuddy` 就点名宿主并给出 `kom hook install`；一个都没有时明说「未检测到」——谎报检测结果比不提更糟。`--no-hook` 静默，且只属于 `init`（开关指错命令一律拒收，否则用户以为关掉了提示，其实没关）。
- **`doctor` 补读侧两态**，且读侧活跃度改认**独立字段** `readTs`：`.kom-lastver.json` 是单槽，写命令会把 `kind` 覆盖成 `write`——若读侧状态只从 `kind` 推断，一条 `log` 就能把「读侧从没跑过」洗成没跑过，也会把断电信号刷掉。现在 `readTs` 只由**开场读**（`recall` / `boot`）刷新，写命令原样带过，`memver` / `status` / `search` / `reflect` 这类会话中途的读命令不顶替（否则断电信号永远不报警）；`null` = 状态未知、`0` = 确认没跑过。三态：**从未记账**（只在「真在用」时提示：`log/` 或 `batches/` 有 `.md`、接力棒有真焦点、或决策有真条目——刚 init 的空脚手架全是模板占位，对还没开始记东西的人念安装指南只是噪音）／**记账过期**（超 7 天）／**状态未知**（不指控，但给一条「如未装 hook，可 kom hook install」的出口提示，存量项目靠它才知道还有 hook 这回事）。都只提示、不进退出码。旧档无 `fmt: 2` 标记时按老规则读，老项目升级无感。
- **`SKILL.md` / `SKILL.en.md` 写进主动提议**：体检报红或用户首次在本项目用本技能时，主动问一次并讲清代价（编辑器 `settings.json` 多一条 SessionStart 配置 + 重启宿主）；用户拒绝就不再重复问，等他自己提起或体检再次报红。

不自动装：写别人的编辑器配置是跨工具副作用，三家格式/配置根还不同，必须用户点头。

- 验证：新组 111 = **16 断言**（C6/C7/C11 为负向：空脚手架不报、3 天前记账不误报、旧档状态未知不指控；C9/C10 锁住「写命令不得洗掉读侧记录」这条真实路径；C13 锁住「memver 不顶替开场读」；C14 锁住「只用接力的项目也算在用」）；全量 **2712 通过 / 0 失败**。0.0.40 条目记的是 2695，差值 17 = 本批 16 条 + 审查期补的 1 条（B14 等在那次记账之后才加，条目未回填）。
- 审查期修正（code-review 双轴）：`doctor` 原按 `kind` 推断读侧状态 → 写命令覆盖即误报「从未记账」，且会掩盖「读侧 N 天未跑」（改为 `readTs` 独立字段）；存量项目（旧档）原本会被判成「不知道」而彻底沉默（改为给软提示，不指控）；「真在用」判据原只看 `log/`、`batches/`（漏掉只用接力的项目，改为看接力棒真焦点与决策真条目）；`init` 建议原每次 init 都念（改为只在首次发，且不被「全局层缺失」的提前 return 跳过）；`cmdHook` 复用 `presentTargets()`，消除三处重复判据。

## 0.0.40 — 2026-11-18

### 新增：SessionStart 钩子安装器与 `boot` 入口（问题 2）

开场读记忆此前只有两条软通道——全局指针块与项目 AGENTS.md，二者都是提示词里的一行要求。模型忽略就断，且断了没有任何迹象。先做实机验证（WorkBuddy 桌面版 37.10.3-43），三条证据：

- **触发**：`~/.workbuddy/settings.json` 的 `hooks.SessionStart`（`matcher: startup`）在新会话被执行，探针记录 `host=workbuddy-desktop cwd=D:\workspace\keep-one-memory source=startup`；
- **注入**：随机暗号被模型原样复现（提问文本里不含该串），说明 `hookSpecificOutput.additionalContext` 真进了模型可见上下文，宿主还自动包成 `<system-reminder data-role="hook">`；
- **不落存档**：会话 `projects/*.jsonl` 的 user 消息里没有这段注入——它走 ACP/provider 层，事后搜不到，只能靠 lastver 判断跑没跑过。

据此落三件：

- **`kom boot`**：与 recall 同一份渲染，但**跳过自动瘦身**（实测完整 recall 在稳态写 5 个文件，含把接力棒「完成」条目搬进归档——hook 在打开编辑器时触发，不能让这个时机改工作区）；只写 lastver（`cmd=boot`），省掉它会让 `assertVersion` 因空指纹直接放行（写保护 fail-open）。`--format=plain|json` 对应 CLI 与桌面两派；cwd 取 `--cwd` > stdin 事件 `cwd` > 进程目录（hook 进程的 cwd 不可靠）；异常一律 `exit 0` 并留一行原因。
- **`kom hook install|status|uninstall`**：写三家 `settings.json`——WorkBuddy 与 WorkBuddy AI 用 json 格式，CodeBuddy 用 plain。幂等靠命令特征（`kom.mjs … boot`）判定，不引入自定义字段（schema 归宿主所有，多写键可能被校验丢弃）。`status` 校验命令里的绝对路径：本体一迁移 hook 就静默失效，与悬空 junction 同类，必须当场报红（退出码 1）。
- **断电探测**：`doctor` 读 lastver，`kind=read` 且超过 7 天就点名「hook 可能未装或被忽略」。超期只提示不阻断——老项目与不用 hook 的用户不该被体检判红。`readLastVerInfo` 因此导出并补 `ts/kind/cmd` 三字段。

未闭合：`.workbuddy-ai` 与国内版共用同一二进制、靠 `WORKBUDDY_CONFIG_DIR` 切配置根（`getWorkbuddyConfigDir()` 是唯一入口），推断同构但未实机验证；CodeBuddy 只按官方文档写 plain，未实机跑。

### 审查期修正（两轴审查后落）

- **boot 不再写展示账**：只跳过 autoTidy 不够——`recall` 末尾的 M2 会话标记还会往 `presented.jsonl` 落一行。hook 每次开新会话都触发，记进去会让「展示次数」这个分母虚高，把 search 命中率整体拉低；boot 本来也不是用户发起的检索。B15 用文件字节守卫这条。
- **安装器的路径校验改 `lstat` + `realpath`**：初版用 `exists()`（`accessSync`）判命令里的绝对路径，与本批 doctor 刚修过的悬空 junction 是同一个盲区——链接坏掉时报绿。B16 造悬空 junction 锁住。
- **识别正则收紧到「生成形态」**（以 `--format=json|plain` 结尾）：初版 `/kom\.mjs"?\s+boot\b/` 会把用户在同一 hook 里加的 `--cwd` 等参数当作自家条目删掉重建，参数静默丢失。现在只清能原样重建的条目。
- **`status` 增加「解析不出脚本路径」态**：命令被手工改成不带引号时，初版收不到任何路径、直接判正常；现在明说「多为手工改写，建议重装」，且只把 `.exe/.cmd/.mjs/.js` 结尾的引号项当路径（`--note "稍后补"` 不会被误判死链）。
- **`uninstall` 对缺配置目录不再静默**：跳过必须留下文字，否则用户以为已经拆干净。
- 只读模式的取舍：`boot` 与 `hook` 都不进 `READ_ONLY_ALLOWED`——前者要写 lastver，后者写宿主配置。`KOM_READ_ONLY=1` 下两者一律拒收，与「只读 = 无写副作用」的契约一致。

- 验证：新组 110 = 29 断言（B1–B17）；全量 **2695 通过 / 0 失败**（6 worker，121.9s；基线 2666 + 29）；`npm run check` **77 / 77**；质量闸 task 3/3 · canary 1/1 · neg 1/1（0.0.40 已追加 history 行）。同批放宽组 C 的命令数断言：不再写死 24（每加命令都要改测试等于维护税），改为「≥24 且点名 boot/hook」。

## 0.0.39 — 2026-11-18

### 修复：体检对「未注册目录」与「悬空链接」都是盲的

`kom doctor` 报「✓ 体检通过」的同时，本机有一份技能副本指向不存在的旧仓库——`.minimax` 的 junction 仍指 `D:\workspace\skills-workbench\keep-one-memory`（仓库改名迁移时漏改的一条）。**修复前后 doctor 输出逐字相同**，因为两处判据各漏一半：

- **未注册目录完全不比对**：只有从注册表派生的 `SKILL_INSTALL_DIRS` 才做 manifest 比对，其余一律只打一行「该技能副本未做新鲜度比对」。用户「两个都用」的 `.qoder` / `.workbuddy-ai` 恰在此列——同产品第二目录，与已注册的 `.qoder-cn` / `.workbuddy` 并存。
- **存在性判据看不出悬空**：`exists()` 走 `accessSync`，对悬空 junction 返回成功；只有 `realpathSync` 抛 ENOENT。注册目录掉进这段时会报「缺 scripts/kom.mjs，安装不完整」——把链接问题说成内容问题。

修法：单个安装点的判定抽成 `checkInstall()`，注册与未注册共用同一份；存在性改用 `lstat`（不跟随重解析点），「解析不开」单独判并明说「链接无法解析」。未注册仍不阻断——变的只是「注册」不再决定「检不检」。`discoverUnregisteredEditors` 增 `hasSkill` 字段，不让调用方从 `via` 文案里猜（两者都命中时 `via` 只报指令文件）。

本机现状：14 个含技能副本的目录（6 注册 + 8 未注册）全部逐一比对，另有 1 个自定义指令入口（DSH，无技能副本）只参与指针检查；`.minimax` 链接已重指本体。

- 验证：新组 109 = 5 断言；全量 **2666 通过 / 0 失败**（6 worker，119.8s；基线 2661 + 5）；`npm run check` **74 / 74**；两条负向探针（未注册不比对 → 3 条红；悬空当健康 → 2 条红）。`groups-f` 已 62KB、顶破 60KB 体积契约，故新组独立成 `groups-q.mjs`（与 groups-l/m/n 同一处置）。

## 0.0.38 — 2026-11-18

召回质量第二刀（RQ-2，组 108）：「换了个说法就整条查不到」的另一半在检索侧——一词不匹配，AND 让结果直接归零，没有中间态。这一轮补上**有界放宽**：原词 AND 与 glossary 扩展都为零时，再做一次覆盖度查询，并且必须标注。

- **轮次顺序**：原词 AND → 扩展词 AND → 覆盖度降级。降级必须是最后一招：反过来会让弱相关结果先填满命中集，glossary 扩展从此不再触发。
- **门槛 `groups.length >= 3`**（不是卡里原写的 `>= 2`）：n=2 时 `ceil(n/2)=1` 等于 OR，含任一常用词的条目会被整批捞回。判据是实测——冻结负例 `离线凭据 灰度闸` 两词都真实存在于 fixture 语料但没有一条同时含两词，放宽即假阳性、组 81 直接红。这不是题面失效，是精度回归，故按设计档 §六 预案（推演见 §4.7 一）改为「三词起才放宽」；`ceil(n/2)` 对 n≥3 恒 ≤ n−1，「至少留一个词不匹配」的不变量成立。
- **命中判定与覆盖度合并成一次计算**：`cov >= minCov`，主路径 `minCov = 组数`（与旧 `groups.every` 逐字等价），降级轮 `minCov = ceil(n/2)`。`cov` 因此不可能「算了但没记」，排序键读的是同一个数。
- **排序键**：`stateRank → tier → cov → titleHits → exactTier → bm25 → order → start`。主路径 `cov` 恒为 `n/n`，旧排序结果与旧断言不受影响；>200 候选的性能兜底比较器同样加了这个键。
- **输出不静默**：汇总行 `! 原查询零命中，已放宽为部分匹配（命中 x/y 组）；入列阈值 …`（x 取**最高**覆盖度——层级先于覆盖度，第一条未必最高），每条命中带 `部分匹配 x/y 组`；放宽后仍无命中时多打一行「已放宽为部分匹配（入列阈值 …）仍无命中」，这比严格 AND 零命中是更强的「记忆里没有」证据。单词/两词查询不降级，输出与旧版逐字相同。
- **记账**：降级那次在 `metrics.jsonl` 写 `degraded: true` 与 `minCov`/`covMax`，逐条覆盖度写进 `presented.jsonl` 的 items，主路径不写这些字段。`metrics.mjs` 头注定的分工是「聚合在这里、明细在那里」，所以没有按设计档初稿落一个逐条 `cov` 数组。这是日后裁决「要不要做全局放宽」的唯一数据来源。
- **组先按表述去重**：`燃料 燃料 谐振腔` 会让两个同组同时命中同一个词、凑出 `cov=2` 的放宽资格，等于一个词加一个重复词就能放宽。`kwGroups` / `altGroups` 构造时去重；主路径不受影响（`every` 对重复组本就幂等）。
- **度量路径不吃降级**：`bench` / `reflect --eval` / `reflect --replay` 传 `degrade: false`。放宽是用户侧兜底；混进度量会把「放宽后捞到」记成 `--replay` 的「已修复」与 eval 的召回成绩，污染漏检账本、跨版本分数也不再可比。
- **两处相邻修正**：`skippedUnreadable` 改为只在首轮计数（三轮会把同一个读不到的文件数三次）；`BM25_MAX_DOCS` 的兜底比较器也加 `cov`（否则降级长尾里这个排序键等于失效）。
- **不动**：`LOW_HIT_MIN` 与扩展触发逻辑（该耦合只在方案 A 下成立）、`snippet` 展示、别名加权。
- 验证：新组 108 = 27 断言；全量 **2661 通过 / 0 失败**（6 worker，120.4s）；`npm run check` **73 / 73**；质量闸 `task 3/3 · canary 1/1 · neg 1/1`（与 history 末行一致，neg 未转命中故未改题，`quality:record` 已追加 0.0.38 一行）。六条负向探针（门槛降到 2 组 / 阈值降到 0 / 删排序键 / 降级退回原词 / eval 吃降级 / 组不去重）实测分别红 2 / 6 / 2 / 2 / 1 / 1 条后恢复——原定探针（`need` 恒 1）实测**无效**，因为 `cov=0 < 1` 仍零命中；B6 最初也被 BM25 掩盖，换夹具才锁住，过程记在设计档 §4.7。

## 0.0.37 — 2026-11-18

召回质量第一刀（RQ-1，组 107）。真实失败形态是「记得写过、但查不到」，根因是**查询措辞与写入措辞不一致**，不是排序错——所以这一轮只动写入侧：顺手留别名，检索侧零改动即生效（`searchUnits` 的续行吸收把别名行并进父条目，`tidy` 的缩进子行随父转存保证归档不丢）。

- **写入纪律**：`references/capture-rules.md` 新增「条目别名」一节——必填 2（同义说法 + 代号/缩写）、选填 1（提问式，门槛是「该条目确实被搜过一次」，禁止造句：编出来的句子会产生假命中）、三条硬约束（缩进 2 空格纯文本行 / 不与父条目隔空行 / 紧随「出处」）。只要求 decisions、conventions、glossary；日志与接力棒不要求，也不回填历史。
- **术语表形态**：表格没有续行语法，别名写进「含义」单元格（`… 〔别名：月卡、MTcard〕`）。覆盖分子对 table 认单元格、对列表/ADR 只认行首缩进——若放宽成「任意位置出现 `别名：`」，同级 `- 别名：…` 的错误写法就会混过去，负向探针随之失效。
- **`kom status` 新增 `别名覆盖：decisions a/b · conventions c/d · glossary e/f`**：分母只认条目 unit（`adr`/`list`/`table` 三种，标题、导语、表格表头都不算——否则分区多的文件分母被结构行撑大，三个文件比值不可比），分子 = 带标记的条目数。空文件显示 `0/0` 不硬凑；提示行只对 `total > 0` 的文件说话；只观测不门禁，不改退出码。
- **模板**：三份模板各加一行注释内示例。示例若写成真条目，`kom init` 出来的新项目立刻显示 1/1 覆盖——度量在最该说真话的时刻撒谎；注释里的示例被 `stripHtmlComments` 剥掉，不进索引也不进分母。
- 顺带把表格分隔行正则收敛成 `TABLE_SEPARATOR_RE`，`countTableRows` 与覆盖统计共用一份。
- **已知未修（已记档）**：注释里的管道表格会被编辑器的 markdown 表格格式化器重排；`glossaryTerms` 也不跳注释行——用户把词条注释掉，它仍算数。
- 验证：新组 107 = 31 断言（ADR / 列表 / 表格三种形态各一条，`markdown.mjs` 任一分支坏掉都会红）；全量 **2634 通过 / 0 失败**（6 worker，116.5s）；`npm run check` **73 / 73**；质量闸 `task 3/3 · canary 1/1 · neg 1/1`（与上一版一致，检索路径确未动）。负向探针 1 条（统计正则放宽为 `别名：`）确认仅 A3 转红后恢复。

## 0.0.36 — 2026-11-18

AF-2 批次半状态对账（组 106）：`batch start` / `done` 都是「先写卡片、后写焦点」，两次写之间被 kill 会留下卡已流转、水位没跟上——此前没有任何检测器（对比 tidy 的归档内容哈希、reflect `--apply` 的幂等重跑）。本轮补检测与机械自愈。

- **检测**：`recall` / `status` 比对卡态与焦点水印。只认 batch 自己写出的两种形态（`执行 <批次> · <卡>`、`<批次>：<卡> ✅ … → 下一步 <卡>`），人手改过焦点一律不判——宁可漏报，不把「人换了焦点」报成崩溃。覆盖两类矛盾：卡在途但焦点停在上一卡的水位（start 崩溃）、焦点写着「执行 X」但 X 已完成（done 崩溃）；命中时直接给出修复命令。
- **自愈**：`batch start` 幂等——目标卡已在途时不再报「一次一卡」，只重推焦点水位、不改卡态，这就是中断后要跑的那条命令。done 崩溃走 `batch start <下一卡>`（还有卡）或 `batch close`（末卡），两者本就会推水位。
- **不新增批次头状态**：审计原建议「头部记最近流转卡号」，实现改为从焦点水印文本反查卡号——头部卡号只解决「知道是哪张卡」，而焦点文本里本就带卡号；少一个可漂移的真相源，也不会因手改焦点产生长期误报。
- 顺带把卡片行解析收敛到 `batch-state.mjs`（`parseCards`）：batch 读写与 status 对账共用一份，不再各写一套正则。
- 验证：新组 106 = 28 断言；全量 **2603 通过 / 0 失败**（6 worker，107.6s；串行 354.2s，两路一致）；`npm run check` **72 / 72**。负向探针 4 条（去 exec-stale 分支 / 去 start-stale 分支 / 关掉 start 幂等 / 人手焦点也判半状态）均确认变红后恢复。

## 0.0.35 — 2026-11-18

P2-2 团队最小面（组 105）：项目层早已随 git 共享，但多人并行改记忆层时缺三个面——冲突后只能人工读 diff、不知道某条记忆归谁、个人层可能被误提交。本轮补齐，**不引入权限模型、不自动合并**。

- **`kom merge [--json]`**（只读冲突报告）：扫描记忆层根目录全部 `.md`——不依赖 git 的合并中间态（用户可能手改出标记，或在标记已解决后又粘贴新块）；按 `<<<<<<< / ||||||| / ======= / >>>>>>>` 解析冲突块，支持 diff3，**未闭合块也报**（截断文件里静默丢弃等于把「只有半个冲突」报成干净）。逐块判定 **并列新增 / 同键改写 / 条目重叠 / 我方删除 / 对方删除 / 两侧一致 / 两侧皆空**；「同键改写」用 2-gram Jaccard ≥ 0.55（`SIMILARITY_TIERS.rewrite`），不是「行首相同」——两侧改成不同措辞时行首往往已经不一样。报告带行号、ours/theirs 摘要与 owners 归属；不写任何文件；有冲突退出 1。
- **`owners.md`**（记忆层文件，`init` 自动建空模板）：表格 `| 路径 glob | owner |` 或列表 `- glob → @owner`；glob 相对仓库根，支持 `*` / `**` / `?`。**不进开场加载**（不在 `PROJECT_FILES`，`recall` 不读），只在报告与体检时按需读取。空表不是错误；表格行没有 `@` 才算问题——写错的归属表比没有更危险。
- **`kom doctor --team`**：六项协作卫生——`local/` 是否被 git 跟踪、`.kom-writer.json` / `.kom-lastver.json` / `batches/.current` 是否入库、记忆层核心文件是否入库、`local/` 是否被忽略（用 `git check-ignore --no-index` 直接问 git，不猜 `.gitignore` 文本）、有无冲突标记（指向 `kom merge`）、`owners.md` 是否可解析并覆盖核心文件。与默认体检分开：部署新鲜度与协作卫生是两回事，混在一起会被当噪音跳过。有阻断项退出 1。
- **接线**：`merge` 进只读白名单（`KOM_READ_ONLY=1` 下 CI 可跑）；`doctor` 从无参改为接 `args`，`--team` 转发到 `team.mjs`；命令数棘轮 23 → 24。
- 验证：全量 **2575 通过 / 0 失败**（6 worker，106.4s；串行 354.4s，两路一致）；`npm run check` **71 / 71**。负向探针 3 条（并列新增误判成改写 / 不查个人层 / 不设退出码）均确认变红后恢复。

## 0.0.34 — 2026-11-18

审计遗留清理（F-28 / AF-1）：两处「文档说一套、代码做一套」收口——一处把代码围栏里的示例当待办搬走，一处让开场只读命令传递依赖整个写命令层。

- **F-28 `tidyLoops` 围栏感知**（组 32 增 7 条断言）：`## 下一步` / `## 悬而未决` 下，围栏内顶格的 `- [x]` 此前会被判成完成态条目、连同缩进子行一起转进归档；围栏内的 `## 备注` 还会篡改分区状态，让围栏之后的带日期行被误判过期。现在逐行过 `fenceStates`：围栏行一律原样保留——不判分区、不判条目、不作为「缩进子行」的起点。`fenceStates` 本就在 `markdown.mjs` 单点定义、`tidy.mjs` 早已 import（`tidyDecisions` 用了），`tidyLoops` 属漏用而非缺机制。负向探针：去掉保护后同一夹具从「转出 1 条」变成「转出 4 条」，5 条断言变红。
- **AF-1 抽出 `reflect-read.mjs`**（组 46 增 5 条断言）：`recall` 此前直连 `reflect.mjs`，而后者 import 写侧（`lockForCommand`、`loops` 的 `appendLog`/`setFocus`），开场热路径因此传递依赖整个写命令层。纯读闭包（反思提醒 / 漏检账本 / 评测覆盖，含其私有依赖）整体搬到新模块；`reflect.mjs` 只留写侧并 `export * from './reflect-read.mjs'`，旧调用点（`improve.mjs`、`bench.rankOf` 等）不受影响。`crossDismissLines` 属 `--global` 报告渲染，留在写侧。
- **分层守护从 denylist 升级为层规则**：原断言只列 3 条禁边，`recall → reflect` 正是漏网的那条（既未守护、也未列入允许清单）。新增四条：recall 不得 import reflect 写侧、必须走 reflect-read；reflect-read 的依赖面白名单（`base` / `candidates` / `config` / `markdown` / `metrics`，多一个即红）；reflect-read 不得出现写侧调用（`lockForCommand` / `appendLog` / `setFocus` / `writeText` 等）；reflect 必须 re-export 只读面。`kom.mjs` 模块边界注释同步。
- 验证：全量 **2539 通过 / 0 失败**（6 worker，101.4s；串行 346.2s，两路一致）；`npm run check` **70 / 70**（新增一个 lib 文件）。负向探针 4 条（去围栏保护 / recall 改回写侧 / reflect-read 加写侧 import / 删 re-export）均确认变红后恢复。

## 0.0.33 — 2026-11-18

P2-1 分发与本地化（分发面；**npm 发布暂缓**——用户明确选择「暂不发布」，`private: true` 与无 LICENSE 保持不变）：安装从「读 README 自己拼」收敛成一条命令，能力入口补上英文镜像与可复用 CI Action。

- **`kom install [--link] [--dry-run] [--force]`**（组 103）：Node ≥18 预检 → 全局层（已有文件不覆盖）→ `wire` 写指针 →（`--link`）为**配置目录已存在**的编辑器建技能目录链接（Windows 用 junction，无需管理员）→ 打印下一步。幂等；**不建项目层**（项目层必须由人在项目根决定）；`--dry-run` 一个字节都不写；已存在路径一律不覆盖（用户拷贝/旧 junction 只点名，交给 `doctor` 比对漂移）；`--force` 只用于越过两条防死链护栏（临时 `KOM_HOME` → 真实配置根、临时技能目录 → 真实配置目录）。
- **`SKILL.en.md`**（组 104）：英文技能入口，与 `SKILL.md` 同版本、同结构（二/三级标题与代码块数量对齐）、同命令面；参考文档仍是中文，文件头已注明，避免英文用户以为漏给链接。
- **`action.yml` + `templates/github/kom-memory-check.yml`**（组 104）：composite action 只放只读命令（`doctor|status|recall|memver` 白名单），内部 `KOM_READ_ONLY=1`；input 经 `env` 传参、不拼进 `run:`（脚本注入是 composite action 的常见坑）；runner 无全局层时自动建最小 stub，否则干净机器会被 `doctor` 误报成安装不完整。模板按「action 引用」而非 `npx`（未发布 npm），并提示生产钉 commit SHA。
- **文档**：README 中英各加「一条命令接入」与「CI 集成」段、文档地图补 `SKILL.en.md`；`references/command-reference.md` 补 `install` 行与链接语义。
- **口径**：不写 `files` / `bin` / `license` 字段——发布一旦启动需要单独拍板（包名 `keep-one-memory` 在 npm registry 上当前未被占用）。
- 验证：全量 2527 通过 / 0 失败（6 worker，104.3s；串行 345.4s）；`npm run check` 69 / 69。命令数棘轮 22 → 23（组 C 显式计数）。

## 0.0.32 — 2026-11-17

P1-3 规模实测（组 101）：把「过万条目到底行不行」从感觉变成曲线——本机 20k 条目热读 p95 **115–134ms**（三次运行）、MEMVER 全量遍历 **10–11ms**，均在阈值内，**不触发索引**；判据已单点，下次真超阈值时 `status` 会自己喊。

- **`kom bench --scale <n[,n…]> [--rounds 1..20] [--json]`**：每档独立沙箱合成 N 条目（`conventions` 列表 30% / `decisions` 的 `###` ADR 节 30% / 30 个日文件 40%——三种真实切分，只测一种等于只测一条代码路径），测冷读、热读 p50/p95、解析文件与字节、`memVersion({fresh:true})` 全量遍历成本、命中数（必须 = N）。夹具每条都含同一个词，命中数是「规模下没漏读」的硬证据。
- **判定单点**（`scale.mjs`，`status` 与 bench 共用）：`@20000 热读 p95 > 500ms` **或** `MEMVER 写 > 300ms` 才触发索引；只对 `n >= 20000` 的记录下结论，档位不含 20000 就明说「未覆盖，不判定」——不拿 5k 的数字冒充 20k 的结论。
- **`status` 规模画像**：读 `local/reflect/scale.jsonl` 末次运行，两行给出解析量 / 冷读 / 热读 p50·p95 / MEMVER 写与阈值判定；无账本明说「无记录」，触发走 `warn()`。`status` 不现场压测（压测是显式动作）。
- **实测（本机，20k 条目 / 1.1MB / 39 文件，3 轮）**：冷读 109–120ms、热读 p50 101–109ms / p95 115–134ms、MEMVER 写 10–11ms；曲线 1k 16–19ms → 5k 38–42ms → 20k 115–134ms，近似线性。结论：**全量读在 20k 量级仍远低于阈值，按 D-18 纪律不上索引**。
- **口径纪律**：命中数 ≠ N 直接退出 1（漏读比慢严重，不能只打印）；账本缺字段时 `status` 明说「不判定」，不按 0ms 放行（`NaN > 阈值` 恒 false 会静默判成未触发）；账本按「整次运行」保留最近 50 组，切半会让 status 拿残档判定。
- **连带**：`memVersion(proj,{fresh:true})` 测试缝（压测要测真实写成本，缓存命中会把成本测成 0）；`scaffold(...,{quiet:true})` 让沙箱装配不污染 `--json` 输出。
- **文档纠错**：0.0.31 段两处组号笔误（`组 90–104` → `90–92`、`组 96–101` → `96–100`）——早前让号批量替换时越界改到了未撞车的组。
- **`SKILL.md` 瘦身（日志归档）**：更新日志整体迁往仓库根 `CHANGELOG.md`（32 个版本原样保留、最新在上），`SKILL.md` 只留版本号、升级规则与指针——59.3KB / 462 行 → 17.3KB / 190 行（−71%），每次加载省下的都是上下文预算；新增组 102 守卫（`SKILL.md` frontmatter / `package.json` / `CHANGELOG.md` 首条三处版本必须一致，`SKILL.md` 再现日志标题或版本小节即判红）。同批交付只升一次版本。**顺带修掉一个被日志掩盖的漏洞**：`kom ui` 从未进过 SKILL.md 命令块（P1-2 只更新了 `--help` 与命令参考），而日志里的 `ui` 字样恰好让「命令面文档派生对账」保持绿色——移走日志后组 70 立刻点名，已补上命令行。

## 0.0.31 — 2026-11-17

竞品对比后的 P0 九卡 + P1-1 时间有效性 + P1-2 只读面板（组 89–95、96–100；与已推送的审计修复批 0.0.30 合并后升版，两条并行线内容不同不可共用版本号）：检索从「字面包含」升级为归一化 + BM25 排序，治理链补上输入侧证据与可观测，记忆第一次有了可截图的只读视图。

- **检索栈（O3，组 90–92）**：`normalize.mjs`（NFKC + 小写 + 行内空白折叠，**保换行**，避免连续短语跨行成立）、`tokenize.mjs`（ASCII 整串 / CJK bigram / 纯标点不成词 / `tokenCounts` 真实词频）、`bm25.mjs`（k1=1.2、b=0.75、标题×2 但**不计入 dl**、df/avgdl 取候选集、上限 200 候选只重排）。最终排序键：废弃/过期态 → 来源层级 tier → 标题覆盖数 → exactTier → BM25 → 文件顺序 → 行号。norm-12 全角/大小写集 R@5 0.125→1.0；5k 条目 P95 185→191ms（预算 ×1.15）。
- **输入侧与可观测（O1/O2，组 96–100）**：`kom capture` 落 `local/pending/<date>.json`（幂等：firstAt 保留、runs 递增；git 未提交优先）；`templates/hooks/` 提供 session-end 与 post-commit 钩子（只分发不安装）；`wrapup` 断链判据按 writer kind 收窄（memory / recall-tidy / config），旧登记退回命令名前缀；`wrapup-stats` 出「写 / 日志 / 两者」天数与完成率；`bench` 全链（JSONL → 临时沙箱 → R@5/MRR@5/negFp）+ seed-300 基线 + CI 闸（相对基线 -2pp，负例占比 <20% 拒跑）；`bench-convert` 转第三方语料。
- **时间有效性（P1-1，组 93–94）**：条目可写 `@起..止`（闭区间、任一端可省、围栏内与 `@someone` 不算）；过期/未生效默认仍返回、标注状态并与 `[已废弃]` 同档降权；`--as-of` 回到某天查（只排除明确不在区间内的条目，无区间条目照返回并计数「未标注时间」）；`--since/--until` 对带区间条目改为区间相交。`supersedes:` 声明 + `reflect` 对账（目标未标废弃 / 悬空指纹），兼容标记废弃后指纹变化（剥标记再比对）。
- **只读面板（P1-2，组 95）**：`kom ui [--out <路径|->] [--open]` 生成单文件静态 HTML（内联 CSS/SVG，**零脚本零外链**）：概览条、文件健康表、冷条目榜、未收口（焦点/下一步/断链/capture 快照）、近 30 天活跃度（内联柱状图）。只读派生物、不写记忆层、不入 MEMVER；`KOM_READ_ONLY=1` 下要求 `--out` 到记忆层外或 `-`。真实仓库产物 12.8KB / 15ms。
- **工程**：并行自测分片改按组号取模 + 运行时覆盖校验（修「并行漏跑最后一组」，负向验证有效）；`npm run check` 64 项。

## 0.0.30 — 2026-11-16

深度审计修复批（.scratch/archive/2026-11-15-00-deep-audit.md，F 批 16 项 + AF-3/AF-4）：config 写侧契约、跨机器对账 fail-closed、行尾契约、空格与中文路径、附赠信号锁。

- **config 写侧入契约（F-01/F-02）**：`config set/unset` 补写锁 + 写前对账 + 写后自续指纹 + 回显新 MEMVER——曾游离在「锁 → 对账 → 写 → 自续」契约外（无锁并发可丢调参账本行；写后不自续让下一次 log 自伤型误报，实测必现）；开关白名单加 `--if-ver`。
- **非本机自续拒写（F-03/F-22，架构 AF-3 成色补齐）**：`.kom-lastver.json` 与 `.kom-writer.json` 带 `host`；缺省对账对「他机落盘的 lastver」直接拒写——云盘同步回灌时他机的写后自续会把指纹喂平，单靠指纹比对是 fail-open（沙箱双机模拟实证）；写者登记的 `pidAlive` 只对同主机生效，云盘回灌他机登记不再假报「另一 kom 进程仍在运行」。重读自愈；显式 `--if-ver` 不受 host 闸拦截。协议细节成文于 `references/memory-architecture.md`（AF-4）。
- **登记册与行尾（F-04/F-05/F-06/F-07）**：登记行定位列管道字符消毒（¦，与 reflect 缺词登记同款）+ touchActivity 8 元素精确守卫 + 遗留坏行登记时整行重建；registry / batch saveBatch / setFocus 尾行统一走 eolOf——CRLF 登记册/批次卡/接力棒不再被整篇翻成 LF 或写成混合行尾。
- **空格与中文路径（F-08/F-09/F-10）**：INDEX 关联层支持引号包起的含空格层路径（裸空白拆分向后兼容）；`hit:` 记账宽容解析含空格 label（止于首个 .md，与 strict 重叠不双计，散文前导不回归）并解析 search id 的跨层前缀（`关联层[层名]/`、`<项目名>/<记忆层>/`）；展示-使用派生字符类含 CJK（`术语表.md` 类文件名不再漏配）。
- **机械修复杂项（F-11/F-12/F-14/F-16/F-17/F-18/F-23/F-24/F-27 + A5）**：reflect --apply 行级校验（现场首行与扫描原文首行不符即跳过，TOCTOU 不盲改标错行）；metrics/presented 追加进尽力而为锁（读命令并发追加曾互相覆盖丢行，抢不到按「本轮不记」跳过）；大棒摘要「下一步前 N 条」接回 `budget.nextInjectItems` 参数单点（曾硬编码 12 调参不生效）；reflect 扫描读取失败计入 scan.unreadable 显式交代（0 候选与没读到可分）；缺词登记跳过围栏示例表只认主表；doctor 死链目标 URL 解码 + 尖括号剥壳（VS Code 复制链接不再误报）；appendLog 严格读取（异常走中文收口不再抛英文堆栈）；「闭环残留」分区被手工删除后自愈重建（不再插到「卡片」上方）；tidyLogs 零变更不登记写者（不再稀释 10 分钟并行检测窗口）；冷阈值超过展示账保留期时输出口径差注记（A5 承诺兑现）。
- 自测：新增组 84（config 契约 / registry 竖线 / TOCTOU）+ 组 85（host 闸 / 写者登记 host）+ 组 86（行尾契约）+ 组 87（空格与中文路径）+ 组 88（批四杂项），全量 2137 通过 / 0 失败（既有断言零回归）。
- 审计遗留（如实记录，见审计文档「修复状态」）：F-19 / F-21 / F-25 / F-26 / F-28 / AF-1 / AF-2。

## 0.0.29 — 2026-11-15

条目生命周期 + 记忆断言冒烟（M9 + M10，补 D-06 后半）：冷记忆从文件级降到条目级；记忆里能机械验证的主张有了定期抽查。

- **`kom reflect --cold [id]`（M9，条目生命周期）**：冷判定 =「≥ `lifecycle.coldDays`（默认 90）天无检索展示且未废弃」。数据全部来自既有信号区——`presented.jsonl` 的 search 行（M2 的条目级展示账）+ `searchUnits` 同源指纹，**不新建 sink**；条目 id 与 `kom search` 输出的 `id：<文件>:<指纹>` 完全一致。带 id（指纹 ≥6 位前缀或 `文件名:指纹`）查单条判定，不带列全部冷条目。**只列出供 agent 判断：不评分、不排序、不自动处置**——冷 ≠ 无用（预防性记忆本就不常被引用），任何按展示次数排记忆价值的做法都是反模式。只扫项目层 5 数据文件：log/ 归 tidy/merge 管、归档不翻旧账、全局层恒定注入（展示不产生区分）。展示账为空时显式交代「冷当前等价于从未被展示」——不冒充实数据；展示账保留期（`budget.presentedKeepDays`，默认 90）与冷窗口默认对齐，调大冷窗口超过账期时输出注明口径差。
- **`kom reflect --assert`（M10，断言冒烟）**：记忆里可机械验证的主张用 `[verify: file <路径>]` / `[verify: cmd <命令>]` / `[verify: config <参数键>]` 标记（全角冒号、大小写容错；fence 内不扫），扫全局 3 文件 + 项目层 5 文件逐条验证。`file` 相对所在层根解析（全局层相对 global_home、项目层相对项目根）；`cmd` 纯文件系统查 PATH（不 spawn 子进程，Windows 认 PATHEXT）；`config` 只查 `config.defaults.json` 单点。**失败 ≠ 过期**：报告建议把标记改写为第三态 `[断言失效 YYYY-MM-DD]`，不自动标 `[已过期]`（不知道替代条目就标过期会制造悬空指针）；已标失效的行列出来待人工复核、不再重复验证；未知类型不冒充通过。
- **报告与账本**：`reflect` 主报告扫描量行带「冷条目 N 文件/M 条目 · 冷阈值 X 天」；有冷条目时列详情（cap `lifecycle.coldCap`，默认 20）；零候选报告也有一行指向。两个模式都只读 + 只落 metrics（`cmd:"cold"` / `cmd:"assert"`），`KOM_READ_ONLY=1` 拒收（与 `--eval`/`--replay` 同类）；`--cold`/`--assert` 与改写/度量模式全互斥。参数 +2：`lifecycle.coldDays`（90）/ `lifecycle.coldCap`（20），项目可覆盖。
- 自测：新增组 82（冷判定正负例 / search→presented 真实链路 / 废弃与无日期交代 / 单条查询 / cap 与阈值真生效 / 主报告集成 / memver 与正文不变 / 互斥与只读，26 条）+ 组 83（三类断言通过失败 / 全角容错 / 未知类型 / 第三态建议 / 已失效待复核 / fence 不扫 / 零断言交代 / 只读性，13 条）。

## 0.0.28 — 2026-11-15

改进闭环（M7 + M8）：让反思数据变成「可评审、可回滚的提案」，并给检索质量装上 CI 闸。

- **`kom improve`（M7，只读提案）**：汇总五个证据面——metrics（eval 分数趋势 / replay 残留 / reflect 候选数）、reflect 候选（重复结论 / [待确认] 积压 / 缺词）、漏检账本（复发词）、跨项目判噪回流、部署漂移——生成「证据 → 建议 → 验收 → 回滚」四段式提案。**每条建议必须引用证据键**（`term= / set= / file: / date=`），无证据的规则模板拒收（emit 硬检查）；提案 0 条时逐条交代 9 条规则的证据量与门槛——零提案 ≠ 零扫描。新增参数 `improve.windowDays`（90）/ `improve.staleMin`（3）。九条规则：EVAL-DROP（同套题相邻两行任务类下降）/ GLOSSARY（缺词候选）/ MISS-REPEAT（复发词）/ REPLAY-STILL / LEARNED（判噪回流）/ DUP / STALE / TUNING-UNMEASURED（调参后无 eval 行）/ DEPLOY（安装拷贝过期）。
- **版本质量闸（M8）**：`docs/quality/fixture/`（最小记忆层 + 冻结查询集 `quality-fixture-v1`，schema 2，任务 3 / canary 1 / neg 1）+ `docs/quality/history.jsonl`（每版本一行期望分数，`npm run quality:record` 记账、幂等去重）。组 81 在沙箱复现 fixture eval 并断言分数等于 history 末行——**改引擎或改 fixture 导致分数漂移，CI 红**；另含变异测试：删 fixture glossary 一行、改题面 expect，都实测闸会红。`local/` 被 gitignore 永远进不了 CI，fixture 放 `docs/quality/`（git 内）正是为此。
- 自测：组 80（improve：零提案交代 / 四段结构 / 证据键 / 门槛可调 / eval 退化 / 只读性 / memver 不变，30 条）+ 组 81（fixture 自洽 / history 自洽 / 闸对比 / 两路变异必红，20 条）。

## 0.0.27 — 2026-11-15

漏检重放（M6，补 D-05 孤儿卡）：漏检账本从「关键词热度表」升级为「能回答修复率与复发率的账本」。

- **`kom reflect --replay`**：对近 30 天（`reflect.missLedgerDays`）的每条 `miss: <查询> → <期望>` 重跑 `searchMemory`，三分类输出——`已修复（第 N 位）` / `仍漏`（带缺词归因）/ `无法重放`（期望落不到 .md 文件名或记忆正文短串）。判定窗口为前 `reflect.replayTopK`（默认 5）位。
- **复发判定**：同一查询出现在 ≥2 个不同日报 = 复发（同一天写多遍不算）；报告同时给出修复率与复发率——复发率下降 + 修复率上升，才是「记忆在用中变好」的两个信号（§八口径落地）。
- **零 miss 兜底**：账本为零时改跑冻结 eval 查询集的任务类用例，列出「当前未召回」并注明它们没有「当初失败」的记录——它们就是下次 miss 账本的种子（输入源接 M3 的 schema 2，用户自建优先于自动生成）。两样都没有是诚实零并指路起账，不是报错。
- **闭环**：每次重放落 metrics（`cmd: 'replay'`，source/fixed/still/unplayable/relapse）；`reflect` 报告的漏检段就地展示上次重放结果（没跑过则提示命令），不用翻账。
- **边界**：只读 + 只落 metrics——不改写任何记忆、不动版本、不写当日快照；与 `--apply/--words/--eval/--dismiss/--learn/--global` 全互斥；只读模式拒收（与 `--eval` 同类）。`missLinesIn` 解析器与账本计数共用，残缺行计入 total 但进不了重放——「扫到 N 条、能重放 M 条」的差值本身就是写入质量信号。
- 参数 +1（`reflect.replayTopK`，项目可覆盖）；自测：新增组 79（诚实零 / 兜底查询集 / 三分类与复发 / metrics 五分类 / memver 与正文不变 / replayTopK 真生效 / 报告联动 / 互斥与只读，34 条断言）。

## 0.0.26 — 2026-11-15

参数单点与调参账本（M5）：阈值不再散落在代码里，也不再「改了没人知道为什么」。

- **默认值只写一次**：33 个参数收进 `config.defaults.json`（25 个项目参数 + 8 个跨项目参数），每项带 `type / scope / 范围 / label / why`。代码里不再有 `REFLECT_STALE_DAYS` 这类同义字面量；组 78 扫描源码，旧常量复活或 `cfg` 键拼错都会红。
- **项目只能覆盖项目参数**：`.keep-memory/config.json` 是扁平 `{键: 值}`；`scope=global` 的参数（`cross.simMin` / `global.timelinessDays` / `learned.minProjects` / `reflect.stopwords` 等）写进项目配置会在下一次读取参数时直接报错（不是忽略）——按项目改跨项目阈值会让 A/B 结果不可比，也会让 `--global` 的结论失真。
- **调参账本**：`kom config set <键> <值> --basis "<依据指标>"` 必须带依据（少于 4 字拒收），写 `local/reflect/tuning.jsonl`：日期 / 参数 / 旧值 / 新值 / 依据。`unset` 同样记账，回滚只改一行。账本在本机 `local/`（不入 git），项目覆盖文件本身可提交、可评审。
- **矛盾参数直接拒收**：硬预算 < 软预算、体积触发的最小年龄 > 按天合并阈值、引用术语门槛 > 裸标识符门槛，都会在写入前拦下（默认值与手改文件走同一套校验）。
- **不只改显示**：阈值/预算都是真读——把 `reflect.staleDays` 从 14 改到 7，10 天前的 `[待确认]` 立刻进候选；把 `budget.nextInjectItems` 改成 1，`recall` 开场就只指前 1 条。
- **刻意不外置**：10 分钟事件去重、至少留 1 条「下一步」、日志至少留 3 条等「契约 / 防抖」常量留在代码，列在 `config.defaults.json` 的 `fixed` 段并写明理由——可调面不是越大越好，改错这些会破坏「只搬不删」的形状。
- 自测：新增组 78（默认值自洽 / 源码单点扫描 / 三类拒收 / 写入与账本五要素 / 阈值真生效 / 回滚幂等 / 手改非法配置点名 / 预算真生效 / 只读拒写，43 条断言）。

## 0.0.25 — 2026-11-15

判噪回流（M4）：判噪结论终于在项目之间生效——但中心仍不读别人的 `local/`。

- **三步走，每步只搬最小信息**：① 项目在 `reflect` / `--dismiss` 时把自己的判噪词表导出到全局摘要 `local/reflect/dismiss-export.json`（**只有词 + 日期 + 项目名**，不含 `reason` 正文、不含路径——原因常是自由文本，可能带记忆正文）；② 中心按「词 + 项目数」聚合，≥2 个项目判噪的词进 `reflect --global` 候选，**只报告不落笔**；③ 人工 `--learn` 才写学习表 `local/reflect/learned-stopwords.json`，此后所有项目不再提名该词。
- **候选不再裸提**：未达学习门槛、但已被别的项目判噪的缺词，行尾标注「已在 X 判噪」——不隐藏，也不再让下一个人重新判断一遍。
- **学到的停用词**：`--learn <词> [--reason]` / `--unlearn <词>` / `--list-learned`。只能学「已 ≥2 项目判噪」的词（不是手写停用词表的后门）；学习表记录日期、来源项目与原因，可追溯。学习不随项目撤销自动失效（人工确认高于自动汇总），但 `--list-learned` 会显示当前判噪项目数，掉到 0 时提示可撤销。
- **零候选能自证**：`reflect` 的零候选行会写「缺词侧 N 个已判噪 / N 个已学停用词」；`reflect --global` 的扫描量新增「判噪摘要 N 项目/M 词」，并区分「单项目判噪不够门槛」「已达门槛但全学过了」「一个项目都没导出」三种零。
- **入口**：`status --cross` 在存在回流候选时补一行提示——跨项目判噪不该等人想起来跑 `--global` 才看见。
- 自测：新增组 77（摘要匿名性 / 单项目标注 / 双项目候选 / 门槛拒收 / 学习后三项目都不再提名 / 撤销回流 / 互斥守卫 / 无全局层降级，39 条断言）。

## 0.0.24 — 2026-11-15

度量可证伪（M3）：把 eval 从「记忆自己考自己」改成「任务侧出题、生成即冻结、负例能红」。

- **查询只从任务侧取**：`miss:` 行（真实漏检）/ 日志里点过记忆文件的那句原话 / 接力棒事项 / 术语兜底。不再拿条目正文当查询——那是同义反复，分数只会恒满分。查询词按标点切句取 4–12 字整段（不发明分词），两段 AND 成一条，接近真实检索形态。
- **生成即冻结**：`{schema:2, frozenAt, set, cases}`，`set` 是查询集短哈希。文件存在就复用，`--regen` 才重建；重建后与历史分数不可比（`status` 会明说「查询集已换」）。
- **负例可失败**：两个不同内容文件各取一段拼成查询，全语料验证「从未同现」⇒ 正确答案是零命中。命中即说明匹配跨了单元或别名词扩展过宽。同文件的两条条目天然同现，做零命中负例不成立，已放弃。
- **分段报告**：任务类（主分）/ 状态类 canary / 负例 / 留出集 holdout（30%，调参只看 train）。canary 恒应命中，单列，不稀释主分；主分为 0 条时明说「分数不代表检索质量」。
- **未命中给归因**：✗ 行附「缺词：X 不在 <文件>」——补词与改写的对象就是这个词，不再只报一个分数。
- 自测：新增组 76（冻结复用 / 记忆变动不换题 / `--regen` 重建 / 负例从 1/1 掉到 0/1 / 删条目掉分 / 指标分列，19 条断言）；组 64 改为 v2 结构断言。

## 0.0.23 — 2026-11-15

指标账本与展示账（M1/M2，评审档 §13 拍板为方案 C：一个 append-only 文件、两种行）。

- **M1 指标账本**：`local/reflect/metrics.jsonl`，一次事件一行聚合（search 解析量 / eval 命中率 / reflect 候选数与扫描量 / log 的展示-使用计数），追加不覆盖，`status` 读最后一条。旧的 `search-stats.json` 与 `eval-last.json` 保留一个版本做回退读，不再写——history 才能回答「新版本更好吗」。
- **M2 展示账**：`local/reflect/presented.jsonl`。`recall` 记会话标记与注入成本（文件级、10 分钟内重复调用只记一次、只读模式不写、不入 MEMVER）；`search` 记条目级展示（文件 + 指纹 + 位次），这是「展示了但没被引用」的唯一分母。`recall` 的必读集恒定注入，只计字节、不参与使用率。
- **M2 used 两级**：显式 `hit:` 保留；`kom log` 增加文件级自动匹配（摘要提到、且该文件出现在窗口内检索结果里），`usedAuto` 与 `usedExplicit` 分列，永不合并成单一命中率。条目级相似度猜测不做（短日志对长条目无可信阈值）。
- **开场引导**：`recall` 末行从「按需：glossary.md…」改为「按需：`kom search <关键词>`…或直接读 …」——把默认动作从翻文件换成先检索，否则条目级展示账永远是空表。
- **裁剪**：展示账按 90 天 / 256KB 双阈值在写入时截头（`local/` 没有别的轮转机制）。
- 自测：新增组 75（展示账 / 指标账 / usedAuto / 只读不写 / 裁剪，21 条断言）；组 64 的 eval 落点断言改为读 `metrics.jsonl`，组 4 的按需行断言改为新文案。

## 0.0.22 — 2026-11-15

观测可信度批次（M0，评审档 `docs/plan/2026-11-15-self-reflection-capability-review.md`）：先修「假零」，再谈补数据。

- **M0-a 时效容错**：`[待验证]` 不再要求方括号——`首跑待验证`、`【待验证】`、`待验证：` 都认；讲标记用法的条目（`标 [待验证]`）不误报。实测恢复 `profile.md:18` 挂了 47 天的待验证项（此前 status 报 0 条，是解析漏认而非真的没有）。
- **M0-b 扫描量不变量**：`reflect`（四类检测器）与 `reflect --global` 报告无条件打印扫描量；`status` 在全局时效零候选时也打印「扫描 N 文件 / M 条目」。零候选与检测器失灵从此在输出上可分。
- **M0-c 摘要进必经路径**：`recall` / `status` 增加一行「上次反思 <日期>（N 天前）· 候选 N（重复/老化/缺词/漏检）· 扫描 N 文件/M 条目」，直接解析候选区快照，不新增状态文件。
- **M0-d 提醒事件化**：反思提醒从「距上次超 14 天」改为「有新条目 / 新判噪 / 新 miss 才提醒」——连续无变化时零提醒，新 `miss:` 当天即提醒；`--stale-ok` 语义不变。
- 自测：新增组 74（容错解析 / 扫描量 / 摘要 / 事件提醒，27 条断言）；组 60 的「超期提醒」按事件化契约更新为「超期且期间有新信号」。

## 0.0.21 — 2026-11-15

按需补漏批次（on-demand-gap-fixes E1-E5，分析档 `docs/plan/2026-11-15-design-gap-analysis.md` D-13～D-19）：

- **解析与相似度单点**：新增 `entries.mjs` 行级条目提取（cross / global-tidy 共用）；`text-sim.mjs` 增 `exact` / `rewrite` / `related` 三档，cross 与 global-tidy 引用档位，不再各写字面量阈值。
- **命令面派生对账**：自测以 `CMD_SWITCHES` 为源核对 usage 命令集合，并检查 SKILL / README / command-reference 三处不缺命令；README 补齐 `forget` / `memver` / `reflect`。
- **收尾断链提醒**：今天有写者登记或 git 记忆层提交、但无今日日志时，status / recall 轻推；`kom status --wrapup-ok` 消音 3 天，写今日日志后自然消失。
- **规模观测**：status 输出 MEMVER 遍历文件/字节与最近一次 search 解析量（search 结果落 `local/reflect/metrics.jsonl` 聚合账），先可观测再谈优化。
- **三处小修**：batch close 后焦点自动接「下一步」首条未勾事项；search 结果被截断时给「继续查看」入口并点名最大来源；低命中（<3 条）也触发 glossary 扩展并合并去重。
- 自测：新增组 69-73；文档同步 search / status / batch close / glossary 扩展口径。

## 0.0.20 — 2026-11-15

时间与稳定引用批次（time-and-stable-refs D1/D2，分析档 `docs/plan/2026-11-15-design-gap-analysis.md` D-11/D-12）：

- **时间过滤**：`kom search --since/--until YYYY-MM-DD`（可单用）——日志/日志归档/批次按文件名日期，其他文件按条目内首个日期；无日期条目排除并计数，月报按「与区间相交」算；日期格式错或 since>until 直接拒收。
- **近 7 天摘要**：`kom recall` 在最近 1 篇日志之外，补 7 天窗口内每篇日报「完成」分区前 2 条（单条 60 字）；无日志不产噪。
- **稳定条目 id**：search 输出 `id：<文件>:<条目内容指纹>`（md5 前 10，行号照显）；`kom log` 的 `hit:` 认指纹并校验条目存在性——上方插行仍有效、内容改动即失效；旧行号写法兼容。
- 自测：新增组 67（时间过滤 / 摘要）、组 68（指纹 id / 插行稳定 / 失效指纹拒绝）；组 67 夹具改用相对日期，避免随运行日期腐烂。

## 0.0.19 — 2026-11-15

闭环硬化批次（closed-loop-hardening B1-B3，分析档 `docs/plan/2026-11-15-design-gap-analysis.md` D-03～D-07）：

- **eval 查询集（schema 2）**：没有用户自建 `local/reflect/eval-queries.json` 时，从**任务侧**生成不超过 12 条：`miss:` 行（真实漏检）、日志里点过记忆文件的那句原话、接力棒事项（canary）、术语（兜底 canary），再加 2 条「两段从未在任何文件同现」的负例。生成即冻结（`frozenAt` + `set` 短哈希）：存在就复用，`--regen` 才重建，重建后与历史分数不可比。报告分「任务类（主分）/ 状态类 canary / 负例 / 留出集」，未命中给「缺词：X 不在 <文件>」。结果追加进 `local/reflect/metrics.jsonl`（0.0.23 起不再写单点 `eval-last.json`）。自建查询集永远优先。
- **通用判噪**：新增 `candidates.mjs` 判噪表单点。跨项目候选键 `cross:<内容哈希>`、全局并条候选键 `dup:<两条正文排序哈希>`；`status --cross` 与 `tidy --global` 输出 key 并给否决命令；`kom reflect --dismiss cross:/dup:` 写全局表，缺词判噪仍写项目表；`--list-dismissed` 分表展示。
- **hit 校验**：命中目标必须落在记忆层内且存在，拼错/已删文件不入统计，`kom log` 回显跳过条数；日志写入不受影响。
- **harvest 处置留痕**：候选文件头前 10 行写 `> 处置：已提炼 <日期>` 或 `> 处置：已丢弃 <日期> <原因>` 后，`status` 不再计数（保留原文是合法终态）。
- 自测：新增组 64/65/66；组 60 的空查询集断言随 B1 行为更新（有记忆内容会自动生成种子）。文档：harvest 处置约定、memory-hygiene 命中校验说明。

## 0.0.18 — 2026-11-15

部署面收口（批次 deployment-surface A1/A2，分析档 `docs/plan/2026-11-15-design-gap-analysis.md` D-01/D-02）：

- **编辑器注册单表**：`EDITOR_REGISTRY`（base.mjs）成为接入入口表与 doctor 安装检查表的共同来源；新增 WorkBuddy 与 Qoder 条目（无已知全局指令入口，doctor 标「按需加载」）。doctor 扫描 TOOLS_HOME 的点目录与 `.config` 一层，对未注册但含已知指令文件或 `skills/keep-one-memory` 的目录点名（只提示不阻断；editors.json 自定义条目纳入已注册判定）。
- **内联偏好指纹对账**：wire 在指针块写入 `kom-inline-ver`（profile 派生内容哈希）；doctor 与 recall 比对块内复制品与当前 profile，按 stale / 旧格式缺标记 / 多余旧条目三类点名并给「重跑 kom wire」。内联选条改为 `[必达]` 条目优先、再补「沟通与协作」节，总量仍为 5 条（既有契约不变）。
- 自测：新增组 62（注册表与未接入检测）、组 63（内联版本对账 / [必达] 跨节内联 / 旧格式点名）。
- 实机验证：重跑 wire 刷新 5 个编辑器入口并写入版本标记，doctor 转绿；未注册扫描点名 4 个未受检技能副本（.codebuddy / .minimax / .trae-cn / .workbuddy-ai），其新鲜度尚未纳入检查。

## 0.0.17 — 2026-11-15

全局 tidy 数据面收口（批次 global-tidy-hardening C1，分析档 `docs/plan/2026-11-15-design-gap-analysis.md` D-08～D-10）：

- **归档严格读取**：全局轮转读 `<文件>-archive.md` 改走 `readForRewrite`——归档存在但不可读时拒绝覆盖历史并退出 1（R-02 同型；0.0.16 新增的全局路径此前遗漏在修复面之外）。主文件读取同样严格化，不再把「读不到」报告成「0 条」。
- **轮转幂等**：全局废弃轮转补 `archiveMarker` 内容哈希（与项目层 tidy 共用，定义移入 markdown.mjs 单点）；归档写成功、主文件没写成时重跑只清主文件，不再追加第二份。
- **全局层写契约成文**：pref 只追加不改删；tidy --global 只搬不删且幂等；两者共用 `lockForCommand(GLOBAL_HOME)`。契约写进 references/memory-hygiene.md，prefs.mjs 与 global-tidy.mjs 文件头注释互为镜像。
- **local 信号文件严格读取**：`hits.jsonl` / `dismissed.json` 读改写改严格边界——读取失败不覆盖历史；log 的命中记账失败仍不阻塞日志写入，判噪写入遇不可读明确拒绝。
- 自测：新增组 61（groups-f.mjs），覆盖正常轮转、半状态重跑幂等、归档注入不可读（两文件不变 + 退出 1）、hits / dismissed 注入不可读、契约源码守卫。

## 0.0.16 — 2026-11-15

全局记忆与自我反思进化批次（memory-evolution，9 卡一次落地，权威文档 `docs/plan/2026-11-15-global-memory-self-improvement.md`）：

- **R1 判噪留痕**：`kom reflect --dismiss <词条> [--reason]` 把语义层判定为噪声的缺词候选记入 `local/reflect/dismissed.json`，此后不再重复提；`--undismiss` 撤销、`--list-dismissed` 查看。防止同一批噪声每次重提导致整份报告被无视。
- **G1 全局时效**：全局条目支持 `[待验证]` / `[已验证 YYYY-MM-DD]` / `[已过期 → 见 X]` 三种标记；`kom status` 统计 `[待验证]` 超 30 天、`[已过期]` 悬空指针（方括号可省略，手写漏括号也认）。约定见 memory-hygiene。
- **L1 跨项目模式发现**：`kom status --cross` 扫已登记项目的 conventions/decisions，用 2-gram Jaccard 聚类提名「≥2 项目出现的同一模式」，已提升进全局层的不再提名；只提名，够不够第 3 次复现由 agent 判。
- **L3 漏检账本消费端**：`kom reflect` 读近 30 天日志的 `miss:` 行按关键词计数，输出高频漏检 Top 5——把「攒 2 周/10 条后复盘」从人肉动作变成机械汇总。
- **R2 反思质量度量**：`kom reflect --eval` 跑固定查询集，输出每条命中位次与分段分数；检索核心抽 `searchMemory()` 与真实 search 同源，另写近似匹配会让度量与用户实际所见脱节。0.0.24 起查询只从任务侧取（不拿条目正文考自己），且生成后冻结——否则分数只会越考越高。
- **G2 全局层瘦身**：`kom tidy --global` 把 `[已废弃]` 超 8 条轮转到 `<文件>-archive.md`（只搬不删）、12KB 软预算预警、同主题多条列并条候选。
- **G3 全局层反思**：`kom reflect --global` 对 profile/coding-style/toolchain 跑重复结论/待确认老化/时效统计，只报告不自动改写（跨项目共享状态）。
- **R3 反思时机**：`recall` / `status` 读候选区最新快照，超 14 天或从未跑过时轻推一次；`kom reflect --stale-ok` 消音 14 天。
- **L2 命中反馈**：`search` 每条结果带 `id：<文件>:<条目内容指纹>`（行号照旧展示）；`kom log` 正文写 `hit: <文件>:<指纹>` 即记一次引用（`local/reflect/hits.jsonl`，旧行号写法仍兼容）；`status` 统计近 30 天命中分布并列出零引用的「冷记忆」。
- 自测：新增组 56–60（`groups-f.mjs`）；全量回归见批次记录。

## 0.0.15 — 2026-11-15

- 记忆卫生补「深度反思」节：明确脚本机械层 + agent 语义层双检查缺一不可——语义层负责语义矛盾与口径漂移、该有而没有的记录（新决策未入 decisions、黑话未入 glossary、完成事项未清棒），机械阈值（如缺词 ≥3 日报文件）在新项目上必然为 0，不能只跑 `kom reflect` 就算反思完成；时机为批次关闭后 / 记忆层大改后 / 每周一次。

## 0.0.14 — 2026-11-15

- `kom reflect` 补词机械落盘（收尾批次 W1 卡，闭环 0.0.13 的 R2 残留）：`--apply --words` 把缺词候选登记为 glossary 表尾「待补定义」行（只登记不撰写定义、幂等、管道字符消毒、登记行写明机械来源）；单独 `--words` 拒收（防误当预览）。
- 词条解析 `glossaryTerms` 从 search.mjs 移至 markdown.mjs 公共单点（search 扩展与 reflect 补词共用，避免读侧跨命令依赖）。
- 自测：组 54 增补词用例（登记/来源/幂等/单独拒收）；全量并行回归 1564 通过、0 失败。

## 0.0.13 — 2026-11-15

- `search` 新增 glossary 查询扩展（复议 R1 卡）：词面零命中且查询词与项目 glossary 词条互含（双向包含，大小写不敏感）时，用备选词一次性重查；备选词之间 OR、原关键词之间仍 AND；输出头部 `! glossary 扩展` 行标注来源，扩展仍无命中显式说明；不做分词/模糊/同义词联想，glossary 缺失时行为与旧版一致。
- 新增 `kom reflect` 确定性反思 v1（复议 R2 卡）：检测同文件重复结论条目、`[待确认]` 超 14 天条目、glossary 缺词候选（ASCII 标识符 ≥3 日报文件、「」引用术语 ≥2），报告写候选区 `local/reflect/<日期>.md`；`--apply` 只机械处置重复结论——旧条目插 `[已废弃 <今日>]` 保留最新、不删除、幂等，并记当日日志审计；走写锁 + 写前对账；不调用模型、不自动裁定冲突。缺词候选仅报告不自动落表（范围收敛，见批次残留）。
- `doctor` 新增项目层 Markdown 内联链接死链检查（复议 R3 卡）：外链/纯锚点/围栏内不查、不联网，死链计入体检失败。
- 自测：新增组 53–55（`groups-f.mjs`）；`KOM_SELFTEST_GROUPS` 子 worker 改按注册表 n 值定位组（原按下标，组号非连续数组位置时分片错位）；`CMD_SWITCHES` 命令数锚定 16 → 17。全量回归：并行 1556 / 串行 1565 通过、0 失败。

## 0.0.12 — 2026-11-14

- 指针块补「收尾写」：`kom wire` / `kom init` 写入全局与项目 AGENTS 的块同时包含「开场读」与「收尾要写（`kom log --focus` / `kom focus`）」，不再只教读不教写；`kom recall` 末尾固定提示收尾命令。
- 读改写严格化：`readForRewrite` 仅「不存在」返回 null，归档 / 候选区 / 指令文件 / 登记册 / `batch done` 快照遇不可读一律拒绝覆盖；`search` / `doctor` / `memver` 显式报读取失败而非静默跳过。
- 行尾与规模：`prefs` / `loops` / `tidy` 保留原 CRLF；`cmdBatch` 拆为 8 个子命令处理器（主体 41 行）；`groups-e` 按上游组注册调整保持单文件 <55KB。
- 指针与体检：`wire` 自动创建文件带 `kom:auto-created` 标记，`unwire` 不再误删用户同名标题文件；`unwire` 与 `wire` 共用临时 KOM_HOME 护栏并支持 `--force`；`doctor` 对指针块含 recall 但格式不符时退出 1，junction 本体判定统一 `samePath`。
- 自测守卫：依赖边 / SKILL 开关 / 白名单 / 开关表全部非零采集；worker `error` / 超时监听与 `KOM_SELFTEST_KEEP` 保留现场；组注册改棘轮，单组文件 55KB 预警。

## 0.0.11 — 2026-11-13

- 多孤儿层时 `init --dir` 可指定候选层恢复，不再被自身守卫拒绝；祖先候选提示在对应根目录执行。
- `doctor` / `requireProject` 与 `init` 共用同一孤儿层选择器，体检提示与实际恢复目标一致。
- 围栏状态复用 HTML 注释剥离：注释内的孤立围栏不再吞掉后续真实废弃决策的轮转。

## 0.0.10 — 2026-11-13

- `init` 识别缺 `INDEX.md` 的孤儿记忆层并回原位置恢复；两处以上残留时拒绝自动选层，给出合并或用 `--dir` 指定恢复方向。
- 已有记忆层每次 `init` 无覆盖补齐缺失模板与 `log/` 目录，自定义文件原样保留；恢复提示与实际行为一致。
- 决策轮转复用代码围栏解析：围栏内的 `[已废弃]` 标题不再触发转存，归档与主文件的围栏保持成对。

## 0.0.9 — 2026-11-13

- 锁按随机持有者身份释放，创建／接管／释放经过短门闩；活进程不再因超时丢失所有权，补真实多进程竞争回归。
- 卡号统一为非空、无空白的单 token；批次头部状态读取与关闭共用解析规则，异常状态拒绝假成功。
- start／done／close 捕获写入异常后恢复严格快照，关闭涵盖日志与当前指针；仅承诺捕获异常回滚，不承诺强杀后的跨文件事务。

## 0.0.8 — 2026-11-13

- 指针更新按字面替换，路径与内联偏好中的 `$&` 等序列不再解释为替换指令。
- 更新与卸载共用标记结构校验；重复、倒序、嵌套及单边标记拒写，保留宿主正文并返回非零。
- 全局 recall 命令按本机 shell 引用脚本路径，支持空格和单引号；doctor 解码后仍按 realpath 核对本体，并提示旧的未引用空格路径。

## 0.0.7 — 2026-11-13

- 日志月度合并删除日报前核对当前全文已保存；补写后的日报保留完整新版本，不再仅凭日期标记或标题删源。
- 接力棒、决策、单日日志及硬预算归档统一严格读取；读取异常拒绝覆盖历史，recall 自动维护降级后继续提供清单。
- 私钥从 BEGIN 到匹配 END 整块脱敏，缺失 END 时遮盖到输入末尾；补齐手动及自动采集、归档读失败和日志恢复回归。

## 0.0.6 — 2026-11-12

- `doctor` 的指针脚本路径不再只判存在：与运行时 `realpath(SKILL_DIR)` 比对，指向旧副本时点名并给出重跑 `kom wire` 指引；存在性只作 realpath 失败时的兜底。Windows 比较大小写不敏感。

## 0.0.5 — 2026-11-12

- 批次文件边界：`batch adopt` 只接受 `batches/` 下裸 `.md` 文件名，非法 `.current` 忽略并自愈；`batch new` 名称、`--doc`、`release` 版本号单行化，换行不再注入伪卡片。
- `forget` 默认只在项目内执行；非项目目录拒绝，按名退册改用 `--dir`，避免同名目录误退真实项目。
- 接力棒缺失或缺「## 当前焦点」分区时，`focus` / `batch start` / `done` / `close` / `log --focus` 退出 1；`batch done` 回滚因此覆盖「静默跳过」窗口。
- 读改写路径（`pref`、日志月度合并）区分「文件不存在」与「不可读」，不可读时拒绝覆盖。
- `log --note` 与 `--open` 改为互斥；`wire` 跟随目标文件行尾（CRLF 不再混入 LF）；`unwire` 纳入全局写锁。

## 0.0.4 — 2026-11-12

- 新增 `KOM_READ_ONLY=1` 只读模式：关闭读命令的自动瘦身、指纹写入与批次自动认领，`tidy` 降级为 `--dry-run`，写命令拒收。
- `batch done` 增加命令级快照回滚；全局登记册复用已持有的锁，去掉隐式 `lock:false` 契约。
- 文档明确并发保护为 best-effort 边界（双活 / 跨机器 / 直接编辑除外），不再承诺「必达」。
- 工程化：重写中英文 README；新增 `package.json`、`npm run check`、语法检查脚本与 CI；自测组号改为连续性校验，移除恒真断言，`release --doc` 与仓库内命令参考锚定纳入回归。

## 0.0.3 — 2026-11-12

- `doctor` 改为显式交付物清单：`docs/`、README、`.git` 等非运行时文件不再计入安装一致性。
- `recall` 自动瘦身写失败降级为提示并释放锁；`tidy` 补写前对账；日志归档增加条目幂等标记，崩溃重跑不重复。
- `pref` 写入后清除停滞消音；`wire`/`init`/`unwire` 汇总残缺指针块并返回非零码；`findProject` 增加 git 仓库边界；git 探测区分不可用/超时；原子写保留原文件权限。
- 统一「只搬不删」口径：接力棒/决策归档只搬不删；日志按月合并会删除日报载体，逐行原文保留在月报。

## 0.0.2 — 2026-11-12

- 检索升级为标题链＋条目内 AND，支持 ADR 跨字段、相关性与废弃状态排序、来源行号和预算化片段。
- 新增 `--scope` 类别过滤，保持现有层级范围及读取基线契约，补齐固定 Top-3 与边界回归。
- 同步命令说明，并规范 description 引号以满足既有文档契约。

## 0.0.1 — 2026-11-12

- 将现有跨编辑器统一记忆技能纳入 Git，包括技能指令、命令脚本、参考资料与模板。
- 确立技能版本号与更新日志，规定每批技能优化自动递增 patch。
- 明确主版本和次版本升级必须取得用户明确许可，未经许可禁止升级。
