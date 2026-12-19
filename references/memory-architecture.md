# 记忆架构

## 通道分工（为什么这么分）

- **指令通道**：偏好与约定属于"每次会话必须在场"的指令，走编辑器指令文件
  （CLAUDE.md / AGENTS.md）。`kom wire` / `kom init` 在其中维护带标记的指针块，
  每次会话必然注入——不依赖本 skill 被触发，没装 skill 的编辑器也生效。
- **读写闭环**：指针块必须同时写清「开场读」与「收尾写」两件事，缺一不可。只写开场读，
  agent 会读不会写、接力棒与日志永远停在旧水位；`kom wire` 生成的两句成对出现，
  `kom recall` 末尾也会再提示一次收尾命令。
- **数据通道**：进度、术语、决策、轨迹是按需读取的数据，走下面的记忆文件，
  由本 skill 沉淀与召回；文件本身任何 agent 都能直接读。

## 分层总览

```
全局长期层（跨项目，跟着人走）
  ~/.keep-one-memory/                     # KOM_HOME 环境变量可改位置
  ├── profile.md        用户画像：沟通语言、工作方式、通用技术偏好
  ├── coding-style.md   编码风格与习惯（跨项目可复用的那部分）
  ├── toolchain.md      常用工具链、包管理器、命令、环境约定
  └── projects.md       项目登记册：路径、一句话定位、最近活跃（kom log 自动刷新）

项目专有层（跟着仓库走）
  <project-root>/.keep-memory/            # 仓库 AGENTS.md 由 kom init 写入指向本目录的入口指针
  ├── INDEX.md          项目快照与记忆索引（技术栈、结构、命令、读哪些文件）
  ├── glossary.md       专有名词 / 缩写 / 黑话 / 代号
  ├── decisions.md      决策记录（ADR-lite）
  ├── conventions.md    项目约定：代码风格、提交、目录、命名
  ├── open-loops.md     未竟事项：当前状态、下一步、悬而未决的问题
  ├── local/            个人笔记 + harvest 候选区（init 自动 .gitignore，不进 git）
  └── log/
      ├── YYYY-MM-DD.md  当日轨迹摘要（单日 >16KB 时早期「完成」条目转存 log/archive/）
      ├── archive/       单日日志的机械转存（只搬不删，search 仍可命中）
      └── YYYY-MM.md     >90 天或日报总量 >512KB 时按月合并（最近 30 天不合并）
                         排序键取「该月之前」：同月残留日报才是最新轨迹，归档不能被当成最近一篇
                         注入；算龄取月末（该月最后有记录是哪天）。两者口径不同，别把排序键改成月末

其他位置（文档惯例特殊的项目，init 时由用户指定）
  <project-root>/docs/memory/...          # 文件构成相同
```

同一项目根只保留一层：已有 `docs/memory` 时 `kom init` 沿用该位置；`INDEX.md` 丢失时按受支持
位置中的残留层原位恢复；两处都有残留文件则拒绝自动选层，要求先合并或用 `--dir` 指定。再显式用
`--dir` 在同根另一位置建层会被拒绝（发现顺序 `.keep-memory` 优先，后建层会把旧层永久遮蔽）。
项目层的 realpath 必须位于项目根内：项目外链接／junction 与悬空链接一律 fail closed，并提示迁回
`.keep-memory` 或 `docs/memory`；项目内合法链接不误伤。发现、`init` 与写前校验共用这一边界。

所有记忆写入走「同目录临时文件 + rename」原子替换：进程中断不会留下半截文件；写失败按
路径/权限/磁盘给中文原因并退出 1；机械状态点文件失败只降级不阻塞命令。

MEMVER 只计共享工作状态：归档（`open-loops-archive.md` / `decisions-archive.md` / `log/archive/`）、
`local/` 与机械状态点文件都不计入；单进程内按写入纪元复用，避免同一次命令反复整层哈希。

本机并发写由临时目录写锁串行化（按记忆层路径哈希分区）：CAS 的 check-then-act 窗口因此不再
暴露给同机另一进程；跨机器仍由 MEMVER / 同步冲突人工合并兜底。项目层锁覆盖写命令，读命令不抢锁；
全局层（`KOM_HOME`）另有一把锁保护 `pref` / `forget` / `wire` 与登记册写入，`touchActivity` 与
run 登记中心抢不到锁只跳过（尽力而为），不会让主命令失败。

## 各文件职责边界

| 文件 | 记什么 | 不记什么 |
|---|---|---|
| `profile.md` | 稳定的个人特征：沟通语言、偏好的交互方式、技术栈倾向 | 针对某项目才成立的偏好 |
| `coding-style.md` | 跨项目复用的编码习惯：命名倾向、注释观、错误处理偏好、架构口味 | 项目框架强制的风格（去 conventions） |
| `toolchain.md` | 常用包管理器、运行时版本管理、必装工具、惯用命令 | 某个项目专属的构建命令（去 INDEX） |
| `projects.md` | 每个项目一行：路径、定位、记忆目录、最后活跃 | 项目细节（细节在项目层） |
| `INDEX.md` | 项目是什么、技术栈、模块地图、常用命令、记忆文件索引 | 决策理由（去 decisions） |
| `glossary.md` | 名词—定义—出处：业务黑话、内部代号、缩写 | 通用技术名词 |
| `decisions.md` | 有取舍的决定：背景、选项、决定、原因、日期 | 没有取舍的事实（去 INDEX/conventions） |
| `conventions.md` | "在本项目就按这个来"：命名、提交信息、目录、禁用项 | 个人通用风格（去 coding-style） |
| `open-loops.md` | 在途事项、下一步、待确认问题、阻塞点 | 已完成的历史（完成后转入 log） |
| `local/harvest/` | 采集候选区：待提炼的现成知识原文 | 长期记忆（提炼后归档或删除，不入 git） |
| `log/YYYY-MM-DD.md` | 当天完成事项、关键结论、踩坑结论，每条 1-2 行 | 完整对话流水、大段命令输出 |

## 条目通用格式

记忆条目尽量短，统一带日期与出处，便于日后判新旧：

```markdown
- 2026-09-10 · 提交信息用中文，type 用英文前缀（feat/fix）。出处：用户明确要求
- 2026-09-08 · [待确认] 倾向 zod 做校验，仅见一次。出处：mt-card-game 会话
```

决策条目用 ADR-lite 四段式（背景 / 选项 / 决定 / 原因），见 templates。

## 归属判定：全局层还是项目层？

1. 用户说了"所有项目 / 我一直 / 以后都"→ 全局层。
2. 只在当前项目成立、由框架或历史代码决定 → 项目层。
3. 判断不了 → 默认写项目层；同一模式在**第 3 个不同项目**被观察到，
   在 FLUSH 时提议提升（promote）到全局层，用户确认后迁移并在原处留一行指针。

## MEMVER 指纹协议（写前对账的单点成文）

协议细节曾散落代码注释（审计 AF-4），此处为唯一权威口径；实现单点在 `scripts/lib/memory.mjs`。

**指纹算法**：对 memDir 做「相对路径 + 内容哈希」汇总（按文件名排序，创建顺序无关）；
内容哈希先归一化再取摘要——剥 BOM、CRLF/CR 统一为 LF（2026-11-18 起，F-21）：行尾风格与 BOM
不算改动，真实内容变化仍会推进指纹。一次性后果：既有 MEMVER 全部变更一次，lastver 失效一次。不计入：点文件（机械状态）、
`local/`、归档（`open-loops-archive.md` / `decisions-archive.md` / `log/archive/`）。
读取失败的文件编入指纹（`路径|UNREADABLE`）并阻断写前校验——不可读文件不能从指纹里静默消失。

**last-read 点文件** `.kom-lastver.json`（不入 git、不入指纹）：`{ ver, slices, ts, pid, kind, cmd, branch, host, fmt, readTs, readCmd }`。
读命令（recall / status / memver / search）落当前指纹；写命令成功后自续新指纹——链式写不再互相拒。
`slices` 只记会被改写范围对账的目标文件（当前 `open-loops.md`）的单文件内容哈希（与整层指纹同一
归一化与哈希函数，不另起一套），供改写范围对账使用；旧档没有该字段时回退整层。

`readTs` / `readCmd` 是**读侧独立时间**：lastver 是单槽，写命令会把 `kind` 覆盖成 `write`，
若读侧活跃度只从 `kind` 推断，一条 `log` 就能把「读侧从没跑过」洗成没跑过，也会把断电信号刷掉。
`readTs` 只由**开场读**刷新（`recall` / `boot`），写命令原样带过；`memver` / `status` / `search` /
`reflect` 也落 `kind='read'`，但它们发生在会话中途，不顶替开场读——否则断电信号永远不报警。
`readTs` 为 `null` = **状态未知**（旧档最后一次事件不是开场读，读记录早被覆盖），
`0` = 确认没跑过开场读。`fmt: 2` 标记新格式（无此字段的旧档按老规则读）。

**写侧契约**（所有写命令统一）：写锁 → `assertVersionForWrite` → 写 → `noteVer('write')`。
`assertVersionForWrite` 两分支：

- 显式 `--if-ver <指纹>`：纯指纹比对，显式意图优先（不做 host 判断），始终整层语义。
- 缺省（last-read）：先过 **host 闸**——lastver 由另一台机器落盘（`host ≠ 本机 hostname`）直接拒写。
  动机：云盘同步回灌时，他机的「写后自续」会把 lastver 指纹喂平（expected == current），
  单靠指纹比对是 fail-open（审计 F-03）。重读即自愈（recall 落本机 host）。
  host 字段缺失（旧版本点文件）按本机处理，保持向后兼容。
  host 闸之后，若调用方声明了本次改写目标（`focus` 与 `log --focus` 传 `target: 'open-loops.md'`），
  且读侧记录带有覆盖目标的 `slices`，则只比对目标文件分片：读后被改过才拒写（文案给 recall 重读与
  当前整层指纹强写），目标文件不可读或不存在直接拒写；其余情况（未声明目标、旧档无分片）走整层比对。

指纹不符且分支也变了 → 按「git 检出」分流文案（重读即可，不按并行写入排障）；分支没变 → 并行写入路径。

**如实声明的边界**：同机双会话双活时，后写者的缺省校验会被先写者的「自续」喂饱（同 host）——
并行在场另靠写者登记（`.kom-writer.json`，含 host，`pidAlive` 只对同主机登记生效）+ 显式 `--if-ver`。
跨机器没有共享内存：锁与 pid 都只在本机有意义，跨机器兜底 = host 闸 + MEMVER + 同步冲突人工合并。
