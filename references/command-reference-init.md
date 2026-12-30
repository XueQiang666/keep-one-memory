# 命令参考：初始化与指针

## 初始化与指针

| 命令 | 说明 |
|---|---|
| `init --global` | 初始化全局记忆层（profile / coding-style / toolchain / projects）并向已安装编辑器的用户级指令文件写指针；幂等，已有文件不覆盖；不接受 `--dir`（全局位置由 `KOM_HOME` 指定）。结尾打印装 SessionStart 钩子的建议（`--no-hook` 静默） |
| `init` | 项目初始化：自动探测上层记忆层 / git 根，**沿用已有层的具体位置**（`.keep-memory` 或 `docs/memory`）；`INDEX.md` 丢失但目录有残留时在原位置补回，不另建遮蔽层；多处残留列出候选并拒绝自动选择（先合并或用 `--dir` 指定）。已有层每次执行无覆盖补齐缺失模板与 `log/`，自定义文件原样保留；登记全局 projects（登记行末列「技术栈」由 INDEX「## 技术栈」的 `- 栈标签：` 投影，缺失降级语言首词 + 框架反引号标识符、最多 4 个，仍无记 `-`；旧 6 列行就地升级 7 列），写入仓库 `AGENTS.md` 指针。结尾打印装 SessionStart 钩子的建议并点名检测到的宿主（`--no-hook` 静默；无宿主目录时明说“未检测到”而不是不提） |
| `init --dir docs/memory` | 记忆层位置只接受 `.keep-memory` 或 `docs/memory`；非法路径直接失败（放到别处 = init 成功但所有命令都找不到项目层）；同一项目根已有另一层时，目标为无残留新位置则失败并指向原位置，目标本身是候选残留层则按指定恢复并告警另一处残留（同根双层会遮蔽，先合并） |
| `install [--link] [--hook] [--dry-run] [--force]` | 一键接入：Node ≥18 预检 → 全局层（已有文件不覆盖）→ `wire` 写指针 → （`--link`）为**配置目录已存在**的编辑器建技能目录链接 → （`--hook`）给已检测到的宿主装 SessionStart / SessionEnd 钩子 → 打印下一步。**不建项目层**；幂等；`--dry-run` 不写任何文件；已存在路径一律不覆盖（拷贝/旧 junction 只点名，交给 `doctor` 比对漂移）；**目标位置已有更高版本时拒绝覆盖（防降级）并说明双方版本，需显式 `--force` 才继续回退**；同版本但内容不同时照常覆盖，只在覆盖前打印一行差异说明（未发布修复不升版，版本号分不出先后；`--dry-run` 同样显示）。`--force` 用于越过三条护栏：临时 `KOM_HOME` → 真实编辑器配置根、临时技能目录 → 真实配置目录（防死链）、高版本目标 → 低版本来源回退。**技能只落 `~/.agents/skills` 对会扫它的宿主（DSH / Step Code / Kimi）**：宿主自己的 `skills/` 不再铺第二份，旧落点链接自动摘除（真实目录拷贝只报告不动盘） |
| `setup [--dry-run] [--no-hook] [--force]` | 通用安装器（`npx skills add` / 手工拷贝）只复制文件、不执行脚本，装完跑一次本命令补齐：当前副本不在 `~/.agents/skills/keep-one-memory` 时**先自举到该稳定落点**（项目级安装不会把全局钩子指向项目目录），再执行 `install --link --hook`。幂等；`--no-hook` 跳过钩子；`--dry-run` 只预演。**自举发现稳定落点已有更高版本时拒绝覆盖**并说明两边版本，显式 `--force` 才继续回退；目标为低版本或同版本照常覆盖（同版本但内容不同时先打印一行差异说明，`--dry-run` 也显示）。SKILL.md 的「首次加载自检」会让 agent 在缺全局层或指针时自动补这一步 |
| `build [--check]` | 构建标准安装包 `dist/skill`：只铺运行时交付物（`SKILL.md`、`config.defaults.json`、`package.json`、`scripts/**/*.mjs`、`references/**/*.md`、`templates/**`），并写 `dist/skill.manifest.json`（schema / version / builtAt / count / digest / 逐文件哈希）。`dist/` 已由 `.gitignore` 排除，不进版本库。`--check` 只校验不写：未构建或与仓库不一致即退出 1（CI 与安装前自检用）。`install --link`、控制台的链接/拷贝计划、`doctor` 的比对基准都以它为源；安装包缺失或已过期时一律退回仓库整目录，doctor 会把差异点名（不会拿旧包当基准） |
| `install --repair [--target <目录>] [--yes] [--force] [--force-own <路径>] [--force-own-all] [--no-wire]` | 部署修复（UG-05）：把「装了但指向别处 / 拷贝过期 / 根本没装」的技能安装点收敛到同一个目标目录。目标缺省是**当前运行这份本体**（开发仓＝仓库根，打包＝`dist/skill`）；`dist/skill` 只是发布产物，不作本机安装源。**默认只预演不动盘**，`--yes` 才落盘。逐安装点判定：未接入→建链接（copy 型宿主铺真实目录）；悬空链接→重建；自有旧拷贝→先备份到 `<全局层>/local/console-backup/` 再重拷（copy 型宿主重拷成真实目录，不建 junction）；原生读通用根宿主的冗余宿主根链接（与通用根指向同一本体）→ 仅移除链接、本体不动（预演只报告，`--yes` 才移除）；**指向其他目录的所有权不明，默认不碰**，要处理必须显式 `--force-own <路径>`（可重复，逐条确认）或 `--force-own-all`（只覆盖「目标确实是另一份 keep-one-memory 拷贝」的项）；用户自己的目录与被文件占用的路径任何开关都不碰。未登记编辑器目录只报告并给 `kom editors register <目录>`。**安装点版本比来源新时**（目录重拷、链接改指 / 改拷贝都算）预演标「会降级」，`--yes` 落盘时跳过该项，加 `--force` 才回退；差异说明带双方版本，同版本只说内容不同几处。落盘后默认带 `wire`（`--no-wire` 逃生口，避免「修完链接、指针还指旧脚本」）；回执写 `local/console-backup/repair-<时间戳>.json`。连跑两次第二次零动作 |
| `wire [--rewrite]` | （重）写全局指针：装新编辑器、改 `KOM_HOME`、换机器后重跑；指针块含「开场读」与「收尾写」两句（`kom log --focus` / `kom focus`），只写开场读会读而不写；`KOM_HOME` 指向临时目录而编辑器配置根真实时拒写（`--force` 确认）；内联 profile「沟通与协作」节前 5 条。**指针块里的脚本路径指向别的副本时默认报错不改写**（静默改写会让「指针指向哪份代码」不可审计），退出码 1 并给 `kom wire --rewrite`；`init --global` 与 `install --repair` 属显式接入动作，自带改写意图。除各编辑器自有入口外，还写跨工具通用入口 `~/.agents/AGENTS.md`（注册表末项，`skillSub: skills` → 技能链接落 `~/.agents/skills`）：Kimi 桌面版把品牌目录放在 `D:\KimiData\...` 这类产品私有路径、配置每次启动被重写，只有通用入口与 `~/.agents/skills` 读得到。**会读通用入口的宿主不再双写**：Kimi Code 的 `~/.kimi-code/AGENTS.md` 不再创建，旧块在通用块有效时自动摘除。`wired===0` 时的「支持的入口」清单从 `EDITOR_ENTRIES` 派生，不再写死字符串 |
| `editors register <目录> \| list` | 编辑器目录登记：`register` 把「装了技能副本但没登记」的目录写进全局 `editors.json`（指令文件在目录里探测 `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `QWEN.md` / `RULE.mdc`，都没有就用 `AGENTS.md`），登记后 `kom wire` 顺带维护指针、`kom install --repair` 有权收敛它的技能副本；**登记本身不移动任何文件**。`list` 列登记册与未登记目录 |
| `unwire [--project] [--force]` | 卸载指针块（默认全局层；只拆指针不删记忆数据）；与 `wire` 共用全局写锁与临时 KOM_HOME 护栏，护栏误报时 `--force` 越线 |
| `forget [--dir <路径>] [--path <登记路径>] [--dry-run] [--force]` | 从全局登记册退册；默认只在当前项目内执行（非项目目录直接退出 1，避免同名目录误退真实项目），按名退册用 `--dir <项目根或记忆层目录>`；**同名多行按 `--path <登记路径>` 精确退册**（路径是唯一查找键，不做前缀/包含匹配，也不按名字筛——登记行名是登记当时的目录名，与今天的 basename 可能不同；只删路径相同的那一行，另一行保留）；`--dir` 与 `--path` 可同用：名字取 `--dir`、路径筛选取 `--path`（同删名下且路径匹配的那一行，未命中按两者同时说明）；`--dry-run` 同时预览块内/块外匹配行、四态生命周期与确认命令，不写盘，只读模式可用；块外旧格式/手工行需 `--force`；只退册不删数据 |

指针更新与卸载仅接受无标记或唯一、有序、无嵌套的标记对；重复、倒序、单边标记均保留原文件并返回非零，需手工修复后重跑。替换内容按字面写入，更新保留原有 CRLF 行尾。

全局指针中的 Node 脚本路径使用单引号引用：Windows 按 PowerShell、其他平台按 POSIX shell 转义（Windows 不面向 cmd.exe）。项目指针不写本机命令路径，仍引用全局入口。`doctor` 解码引用后继续按 realpath 核对当前本体；旧的含空白未引用路径会提示重跑 `wire`。

**技能目录：`--link` 只覆盖注册表里的相对目录，产品私有路径要手工链。** 链接与拷贝的源是标准安装包 `dist/skill`（`kom build` 产出；未构建时退回仓库整目录），所以改完交付物要重跑 `kom build`，否则宿主还挂着旧包（`kom doctor` 会报 `junction/本体 → 标准安装包 dist/skill 即时生效`，可直接看出挂的是哪一份）。`kom install --link` 遍历 `EDITOR_REGISTRY` 里带 `skillSub` 的条目，目标是 `TOOLS_HOME/<dir>/<skillSub>/keep-one-memory`——这个形状只能表达“配置目录在用户主目录下”的宿主。Kimi 桌面版（Daimon bundle）这类把技能根放在 `D:\KimiData\daimon-share\daimon\skills` 的产品私有路径上的宿主，`--link` 碰不到，需要手工建一次 junction：

```bat
cmd /c mklink /J "%DAIMON_SKILLS_ROOT%\keep-one-memory" "D:\path\to\keep-one-memory"
```

为什么是那条路径：桌面版 `createKernelClient` 传的 `skillDirs` 来自 `resolveSkillsRoot()`（`_internal/c-KWDXGRIO.js`：`skillsRoot` 选项 > `shareDir/daimon/skills` > `KIMI_SKILLS_ROOT` 环境变量 > `~/.kimi/daimon/skills`），本机日志实证解析到 `D:\KimiData\daimon-share\daimon\skills`，且 `extra_skill_dirs` 与它同源。**一旦宿主传了 `skillDirs`，内核 `UserFileSkillSource.load()` 就直接返回空**（`kernel-bundle.mjs:167453`），`~/.agents/skills` 与品牌 `skills/` 都不再扫——所以桌面版**只认这一个技能根**，`kom install --link` 建的 `~/.agents/skills/keep-one-memory` 它读不到。

链接不会被打扫掉：`copyBuiltinSkillsIntoManagedRoot`（`_internal/c-WIKXGUGN.js`）只删「清单 `.daimon-managed-builtin-skills.json` 里记过、且源里已消失」的项，清单外的目录一律不动。但**必须重启或新开会话才生效**：`ExplicitFileSkillSource` 没有文件 watcher，`onDidChange` 不存在，只在两个时机重扫——程序启动建 Program generation 时，以及 `SessionLifecycleService.create` 里的 `reloadSources(["user","explicit","extra","plugin"])`（`kernel-bundle.mjs:173733`）。已有会话不会自己刷新。

**美团妙手是动态账号适配器。** `wire` 固定写 `~/.catpaw/AGENTS.md`；`install --link` 发现
`~/.meituan-catpaw/<scope>/skills` 并为每个账号建链接，不链到 `~/.catpaw/skills`。
`hook install --target=miaoshou` 在每个账号的 `app-extensions/installed` 安装本地 `kom.keep-one-memory`
扩展包，更新 `extensions.json` 与 `state.json` 的启用位。`chat.before` 优先运行 `boot --entry=miaoshou --format=json`，
`chat.after` 优先运行 `capture --entry=miaoshou --hook`；当前妙手事件与 `getCurrentSession` 不提供项目 `cwd`，
因此无 `cwd` 时改为注入项目内 `recall` / `log` 指令，散场不伪造项目证据，只有宿主返回 `cwd` 时才自动执行两条命令。
扩展包使用宿主规定的 SHA-256 tree digest，重复安装幂等；重复 ID、摘要/平台/快照格式/安装修订篡改、登记册损坏、
账号目录缺失或扩展 ID 被非本地来源占用时拒写或报待修复。卸载只移除该本地扩展登记、启用位和自有包，
不碰 Desktop 内部 `catdesk-session-hooks.json`。仅有账号目录、尚未生成 `~/.catpaw` 时，控制台与 `install --link`
仍识别妙手并建立稳定规则入口。

**Step Code（StepFun 桌面版）走普通链接形状。** agent 根是 `~/.stepcode/agent`：全局指令读
`~/.stepcode/agent/AGENTS.md`，技能目标是 `~/.stepcode/agent/skills/keep-one-memory`
（注册表 `skillSub: agent/skills`）。内核枚举技能目录时对符号链接改用 `statSync` 兜底，所以 junction
可直接用，不像码道必须真实目录拷贝；它还自动扫描 `~/.agents/skills` 与 `~/.claude/skills`。当前没有
文件式 hooks 配置，等价的自动化只能由扩展的 `tool_call` / `tool_result` / `input` 事件实现，`hook`
目标清单不含它。

**PI Agent / PI-Desktop（pi CLI 与桌面版共用 agent 根）走普通链接形状。** 全局指令入口是
`~/.pi/agent/AGENTS.md`：pi CLI 的配置根就是 `~/.pi/agent`，桌面版 `agent-runtime` 也只读这一处
（不读 `~/.agents/AGENTS.md`），所以注册表合成一行、`instructionsViaAgents` 不适用。项目层由宿主自己读
`AGENTS.override.md` → `AGENTS.md` → `CLAUDE.md` → `.claude/CLAUDE.md`（各 32KB 截断），项目 `AGENTS.md`
被 `AGENTS.override.md` 抢先时 kom 的项目指针会被跳过。技能只落 `~/.agents/skills`（桌面版
`scanExternalSkills` 扫 `~/.agents/skills` 与 `~/.claude/skills`，`PI_DESKTOP_AGENTS_DIR` 可改通用根）。
检测目录是 `~/.pi` 与 `~/.pi-desktop` 两条（桌面版数据根首启才建，注册表用 `altDirs` 声明），
只认主目录会让只装桌面版的机器永远不写指针。两者没有文件式 hook 配置，但共用 pi 的 extension
事件系统：`kom hook install --target=pi` 写全局扩展 `~/.pi/agent/extensions/keep-one-memory.js`
（`session_start` → boot、`before_agent_start` 首次注入 `kom-boot` 消息、`session_shutdown` → capture；
`/reload` 不重跑），检测目录仍认 `~/.pi` 与 `~/.pi-desktop`。
