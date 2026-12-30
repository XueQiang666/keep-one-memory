# 宿主支持与特例

本技能对宿主只做三件事：写用户级指令指针（`kom wire`）、把技能放进宿主技能目录（`kom install --link`）、
写会话钩子（`kom hook install`）。宿主配置目录存在即视为已安装；多数宿主启动时快照 hooks 配置，装完需重启。

## 通用指针与技能根

`kom wire` 把「先读全局记忆」的指针写进各编辑器已有的用户级指令文件：

```text
~/.claude/CLAUDE.md
~/.codex/AGENTS.md
~/.zcode/AGENTS.md
~/.gemini/GEMINI.md
~/.config/opencode/AGENTS.md
~/.qwenworkcn/QWEN.md
~/.codebuddy/rules/RULE.mdc
~/.qoder-cn/AGENTS.md
~/.catpaw/AGENTS.md
~/.dsh/AGENTS.md
~/.stepcode/agent/AGENTS.md
~/.pi/agent/AGENTS.md
~/.agents/AGENTS.md
```

最后一条是跨工具通用入口，也是 npx 安装器的规范落点。

**会读 `.agents` 的宿主不再双写**：Kimi 内核在品牌入口之后并列加载 `~/.agents/AGENTS.md`，所以不再创建
`~/.kimi-code/AGENTS.md`（旧安装的重复块由 `wire` 自动摘除）；DSH、Step Code、Kimi 的技能根也会扫
`~/.agents/skills`，因此技能只落通用根，宿主自己的 `skills/` 目录不再铺第二份（旧落点链接由
`install --link` 摘除，真实目录拷贝只报告、不自动删除）。

## 安装版本防降级

自举（`npx` 引导器 / `kom setup` 写稳定落点）与安装（`install --link` 的拷贝型宿主）在覆盖目标前
比较双方版本（以 `SKILL.md` frontmatter 的 `metadata.version` 为准，回退 `package.json`）：
目标版本高于当前来源时拒绝覆盖、退出码非 0，并点名两边版本；确需回退到旧版时显式加 `--force`。
目标为低版本或同版本照常覆盖。`doctor` 从开发仓入口运行时若发现稳定副本版本落后，会把它列为问题
并指明稳定副本与当前入口各自的版本（通用安装器把稳定副本回退到旧版不再静默）。

## Codex CLI

按本机 Codex CLI 0.179.0-alpha.5.1 探测（`features list` 中 `hooks` 为 stable 且默认开启）：

- **用户级钩子**：默认 `~/.codex/hooks.json`（Codex 支持 `CODEX_HOME/hooks.json`；kom 按注册表写入
  `~/.codex/hooks.json`，自定义 `CODEX_HOME` 时需确认两边路径一致）。顶层结构为
  `{ "hooks": { "SessionStart": [...], "SessionEnd": [...] } }`，不需要 MiniMax 式的顶层 `enabled`。
  `kom hook install --target=codex` 写 `SessionStart`（`matcher: "startup|resume"`、处理器 `timeout: 10`）
  与 `SessionEnd`（`timeout: 3`）；处理器为 `{ "type": "command", "command": "...", "async": false }`，
  Windows 同时写 `commandWindows`。保留用户已有 hooks 与未知字段，重复安装幂等，卸载只删 kom 条目。
  注意配置文件里的超时字段是 `timeout`（秒），不是清单 API 返回的 `timeoutSec`；`SessionEnd` 超时会被宿主夹到 3 秒。
- **信任与刷新**：Codex 要求 hooks 被信任后才执行（`hooks/list` 的 `trustStatus`）；装完在
  Codex 设置 > Hooks 里确认信任，点 Refreshed hooks 或重启 Codex。项目级 `<repo>/.codex/hooks.json`
  只在项目被信任后加载；kom 只写用户级文件，不生成项目级配置。
- **同层冲突**：同一层同时存在 `hooks.json` 与 `config.toml` 的 `[hooks]` 时 Codex 会都加载并告警；
  kom 只维护 `hooks.json`，不把 `config.toml` 当作写入目标。
- **指令与技能**：全局指令入口 `~/.codex/AGENTS.md`（`kom wire` 写指针），技能根 `~/.codex/skills/keep-one-memory`。

## ZCode

ZCode 同时扫描 `~/.zcode/skills` 与 `~/.agents/skills`；两处同指一份本体时技能列表会出现两条同名技能。
它已登记为原生读通用技能根（`skillsViaAgents`）：`install --link` 不再往 `~/.zcode/skills` 建链接，
技能只落 `~/.agents/skills`；宿主自己的 `~/.zcode/AGENTS.md` 全局指令指针保留。
旧安装遗留的宿主根链接若与通用根指向同一本体，`doctor` 会报「冗余技能链接」并给出修复命令
`kom install --repair --yes`——默认只预演，确认后才移除链接，通用根本体不动。

## 华为码道（CodeArts 0.2.9 桌面版）

配置根是 `~/.codearts`，技能配置在 `~/.codearts/skills-config.json` 的 `extraPaths` 指向
`~/.codearts/skills`。桌面版只在 `~/.codearts/skills` 下按真实目录枚举技能（`readdirSync` 的
`Dirent.isDirectory()` 对 junction 为 false），junction 装进去不会出现在技能列表里，因此码道走
**目录拷贝安装**：`kom install --link` 或 `kom console` 的「拷贝 keep-one-memory 技能目录」都会从
`dist/skill`（未构建时从仓库）只铺交付物，不复制仓库文档与测试噪音；控制台为它生成 `skill-copy`
修复计划（不是 junction）。

未在 `skills.local.json` 登记的技能还可能被客户端的已安装列表过滤掉，拷贝后若仍不显示，用客户端
「技能与规则 → 导入」走一次官方登记。官方文档中的 `~/.codeartsdoer/skills` 属于 IDE/CLI 变体，
桌面版不读取。当前未发现读取全局 `AGENTS.md` 的代码路径，因此只做技能接入与修复，不写全局指针。

## Step Code（StepFun 桌面版）

agent 根是 `~/.stepcode/agent`：全局指令读 `~/.stepcode/agent/AGENTS.md`，用户级技能目录是
`~/.stepcode/agent/skills`。junction 可直接使用——内核枚举目录时会对符号链接目录改用 `stat` 兜底，
不像码道只认真实目录。它还会自动扫描 `~/.agents/skills` 与 `~/.claude/skills`，所以技能只装通用入口，
不再往 `~/.stepcode/agent/skills` 铺第二份（否则同一技能会被数三遍）。当前没有文件式 hooks 配置，
等价的自动化只能由扩展的 `tool_call` / `tool_result` / `input` 事件实现，因此 kom 只做指针与技能接入，
不伪造 hook。

## PI Agent / PI-Desktop（pi CLI 与桌面版共用 agent 根）

两个宿主共用一份全局指令：pi CLI 的配置根是 `~/.pi/agent`，PI-Desktop 也从
`~/.pi/agent/AGENTS.md` 读全局指令（安装包 `agent-runtime` 里只读这一处，**不读**
`~/.agents/AGENTS.md`），所以注册表合成一行、只写这一个文件——写两份就是同一段指令注入两次。

项目层由宿主自己读：从工作区根向上取第一个命中的 `AGENTS.override.md` → `AGENTS.md` →
`CLAUDE.md` → `.claude/CLAUDE.md`（全局与项目各 32KB 截断）。因此项目里若放了
`AGENTS.override.md`，kom 写在项目 `AGENTS.md` 的指针会被跳过——要么把项目入口放进 override，
要么删掉 override，否则开场读记忆不生效。

宿主还认 `~/.pi/agent/SYSTEM.md`（整段替换系统提示）与 `APPEND_SYSTEM.md`（追加）；kom 只写
`AGENTS.md`，不碰这两个：替换系统提示的风险远大于收益。

技能：桌面版扫描 `~/.claude/skills`、`<项目>/.claude/skills`、`~/.agents/skills`、
`<项目>/.agents/skills`（安装包 `scanExternalSkills`；`PI_DESKTOP_AGENTS_DIR` 可改通用根），
通用根已覆盖，所以技能只落 `~/.agents/skills`，不往宿主目录铺第二份。pi CLI 本机未装，
只核对了全局指令入口这一条，技能根未做真机验证——读不到通用根时靠指针块里的 recall / search /
log 命令行即可工作。

检测：`~/.pi`（pi CLI）或 `~/.pi-desktop`（桌面版数据根，首次启动才建）任一存在都视为已安装；
只认 `~/.pi` 会让只装桌面版的机器永远不写指针。首次接入时先启动一次宿主，再跑 `kom wire`。

钩子：两者都没有文件式 hook 配置，但共用 pi 的 extension 事件系统（`pi.on(...)`）。kom 写全局扩展
`~/.pi/agent/extensions/keep-one-memory.js`（pi 自动发现路径，CLI / pi-web / 桌面版共用 agent 根）：
`session_start`（startup/new/resume/fork）跑 `kom boot --entry=pi --format=plain`，stdin 传
`{cwd, session_id}`；`before_agent_start` 首次 run 返回 `kom-boot` 自定义消息（display:false）进上下文；
`session_shutdown`（quit/new/resume/fork）跑 `kom capture --entry=pi --hook`。`/reload` 不是会话起止，
不重跑 boot（避免把本场开场时间推后）、不写散场记录；同一会话按 session entries 里的 `kom-boot` 去重，
reload / resume / fork 不重复注入。扩展文件带 kom 标记、嵌入安装时的 node 与 kom.mjs 绝对路径；
install 幂等覆盖、无标记同名文件拒绝覆盖、uninstall 只删带标记文件；路径失效或内容过期由
`kom hook status --target=pi` / `kom doctor` 点名。生效条件：装完 `/reload` 或重启 pi。

## MiniMax Code（桌面端 Mavis）

本机按 MiniMax Code 3.1.24 的内置文档、应用安装包与真实配置目录探测：

- **数据根（动态）**：宿主 `data-dir.js` 的解析顺序是环境变量 `MINIMAX_DATA_DIR` / `MAVIS_DATA_DIR`
  （绝对路径优先）→ 桌面配置 `config.localRuntimeDataParentDir` 下的 `.minimax` → 回落 `~/.minimax`
  （profile 形态为 `~/.minimax-<profile>`）。桌面配置在 Windows 读
  `%APPDATA%\MiniMax\minimax-agent-cn-config.json`（英文版 `minimax-agent-config.json`），
  沙箱测试相对 `TOOLS_HOME` 推导、不读真实 APPDATA。**数据根会被用户迁移**：本机实测
  `localRuntimeDataParentDir` 指到 `D:\Data\minimax` 后，活跃目录是 `D:\Data\minimax\.minimax`，
  旧的 `~/.minimax` 不再被宿主读取；`kom` 的指针、技能与钩子全部按活跃数据根解析，而不是写死 `~/.minimax`。
- **配置与技能根**：活跃数据根下 `<dataDir>/skills/` 是用户技能根，项目技能根是
  `<repo>/.minimax/skills/`，Agent 私有技能根是 `<dataDir>/agents/<agent>/skills/`；
  `kom install --link` 走 `<dataDir>/skills/keep-one-memory`。
- **用户级全局指令入口**：`<dataDir>/AGENTS.md`（`static-prompt-reader` 读取，上限 32KB；与工作区
  `AGENTS.md` 并列加载）。`kom wire` 把指针块写进活跃数据根的 `AGENTS.md`，保留文件里原有内容；
  未配置迁移时即 `~/.minimax/AGENTS.md`。
- **用户级会话钩子**：`<dataDir>/hooks.json`，用户文件必须顶层 `"enabled": true`，否则整份不运行；结构为
  `{ "enabled": true, "hooks": { "SessionStart": [{ "matcher": "startup|resume", "hooks": [{ "type": "command", "command": "...", "timeout": 10 }] }] } }`。
  处理器支持 `commandWindows`（Windows 下优先于 `command`）与整数 `timeout`（1–10 秒）；
  `SessionStart` 支持 `hookSpecificOutput.additionalContext`（与 `kom boot --format=json` 同构），
  `SessionEnd` 支持但同一事件所有 hooks 共享 3 秒预算。`kom hook install --target=minimax` 写入
  SessionStart（`matcher: "startup|resume"`，timeout 10）与 SessionEnd（timeout 3），Windows 同时写 `commandWindows`，
  保留用户已有 hooks 与未知字段；改动从下一回合生效，不自动生成项目级 `.minimax/hooks.json`。
  设置页「钩子 → 全局」看的是活跃数据根；若把 hook 写到已停用的 `~/.minimax/hooks.json`，页面会显示「暂未配置」。
- **排查与残留告警**：`kom hook install/status`、`kom doctor`、`kom console` 会显示实际生效的数据根与解析来源（`env:*` / `desktop-config:<配置文件>` / `default`）；若旧 `~/.minimax/hooks.json` 或 `AGENTS.md` 还留着 kom 配置而活跃数据根没有，`hook status` 与 `doctor` 会明确提示并给出重装命令（`kom hook install --target=minimax` / `kom wire`），不会自动删旧文件。

## 美团妙手

使用稳定规则入口 `~/.catpaw/AGENTS.md`，技能链接自动写入每个已登录账号的
`~/.meituan-catpaw/<scope>/skills/keep-one-memory`。`kom hook install --target=miaoshou` 安装并启用
`kom.keep-one-memory` App Extension：`chat.before` 注入记忆指令，`chat.after` 在可归属项目时写散场取证；
不会改 Desktop 内部的 `catdesk-session-hooks.json`。当前妙手事件不提供项目 `cwd`，因此无 `cwd` 时
注入项目内 `recall` / `log` 指令，不伪造自动取证；宿主返回 `cwd` 时才自动执行 `boot` / `capture`。
安装、修复与卸载都可通过 `kom console` 预演和备份应用。

## Kimi 桌面版（技能根在用户主目录外）

`install --link` 只链注册表里的 `<配置目录>/skills/keep-one-memory` 这个形状。Kimi 桌面版把技能根放在
产品私有路径（本机 `D:\KimiData\daimon-share\daimon\skills`），而且**一旦宿主传了 `skillDirs`，内核就不再读
`~/.agents/skills`**，所以要手工链一次、并且新开会话才生效：

```bat
cmd /c mklink /J "D:\KimiData\daimon-share\daimon\skills\keep-one-memory" "D:\path\to\keep-one-memory"
```

判据与命令细节见 [command-reference.md](command-reference.md) 的「技能目录」段。

## 无 SessionEnd 宿主与收尾兜底

Trae / Trae CN / DSH 等宿主没有 `SessionEnd` 事件（`sessionEnd: false`）：散场取证不可用，
收尾需手动执行 `kom capture`。发现这类宿主时，`kom doctor --hooks` 会点名
「无 SessionEnd 宿主：… —— 散场取证不可用 → 收尾手动 kom capture」；没有此类宿主时零输出，
`kom hook status` 的逐宿主与汇总口径不变。

`pendingNote` / `unclosedNote` 只读已有证据：`local/pending/` 里的待补证据只由 SessionEnd 钩子
或手动 `kom capture` 写入；未装钩子或宿主无 SessionEnd 时**不会凭空产生证据**，因此也不会出现
「待补证据 / 上次会话未收尾」提示——这是如实反映「没有自动取证」，不是已覆盖兜底。需要下一场
开场提醒未收尾时，收尾手动跑 `kom capture`（或直接写 `kom log ... --focus ...`）。

## DSH

DSH 是 cordis 插件树：kom 写自己的原生插件（不依赖 `@deepseek-ai/dsh-hooks-claude-code`）——
`~/.dsh/profiles/<profile>/plugins/keep-one-memory/index.mjs`（零宿主包 import、带 `kom-hook:dsh` 标记、
嵌入安装时的 node 与 kom.mjs 绝对路径），并在该 profile 的 `cordis.patch.yml` 里 `- insert:` 一条
相对 specifier 挂载 `./plugins/keep-one-memory/index.mjs`（cordis-plugin-loader 按配置 URL 解析，不进
node_modules、不改 package.json、不跑 pnpm）。profile 默认 `desktop`，可用 `KOM_DSH_PROFILE` 显式指定。

事件映射：`agent/created`（`{agent, source, signal}`）用 `ctx.get('workingDirectory')` 的 `ensure(agent, signal)`
取权威 cwd、`agent.session.header.id` 取 session_id，等 `kom boot --entry=dsh --format=plain`（stdin
`{cwd, session_id}`，超时 10s，fail-open），把文本用 `agent.inject(message)` 注入（消息形状与
`dsh-llm` 的 `createUserMessage` 同形：`{ id, role:'user', content:[{type:'text',text}], source:{kind:'plugin:keep-one-memory'} }`）；
`agent/disposed`（`{agent}`）用 created 时缓存的 cwd + session_id 跑 `kom capture --entry=dsh --hook`
（detached + unref，不阻塞 dispose）。原生插件在宿主进程里 spawn node 子进程，有完整读写权限，不再用
`KOM_READ_ONLY=1`：boot 写 lastver / `boots[session_id]` 按场配对，capture 落 pending 散场证据
（DSH 由此有了 SessionEnd 等价点）。

迁移：`kom hook install --target=dsh` 若发现旧桥接（`@deepseek-ai/dsh-hooks-claude-code` 挂载的
configPath，如 `~/.dsh/claude-code-hooks/hooks.json`）里还有 kom 条目，只删 kom 条目、保留用户其他
hooks 与桥接挂载（避免双注入）；卸载同样只删 kom 插件/挂载与旧 kom 条目。无 profile 目录时 block 并
提示先启动 DSH；无 `kom-hook:dsh` 标记的同名插件文件拒绝覆盖；嵌入路径失效或内容过期由
`kom hook status --target=dsh` / `kom doctor` 点名。生效条件：重启 DSH 或新开会话。
