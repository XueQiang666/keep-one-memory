# Keep One Memory（kom）

[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)](https://nodejs.org/)

跨编辑器 / 跨会话统一记忆的零依赖 Node 技能包。记忆全部是**编辑器无关的 Markdown 文件**：
全局长期记忆放用户目录，项目记忆放仓库里，换编辑器、换机器、开新会话都能接上。

英文版：[README.en.md](README.en.md)

## 环境要求

- Node.js ≥ 18（脚本零第三方依赖，不需要 `npm install`）
- git（可选；用于开场现场、批次变更预填与 drift 对账，没有时相关能力降级）

## 安装

一条命令（推荐，GitHub 直装）：

```bash
npx -y github:<owner>/keep-one-memory#<tag>
```

它会先把运行时交付物**自举**到 `~/.agents/skills/keep-one-memory`（稳定落点：`npx` 缓存
随时会被清理，指针与钩子写进缓存路径就会几天后静默失效），再从这份稳定副本执行
`install --link --hook`：初始化全局层、向 `~/.agents/AGENTS.md` 写指针、给已检测到的宿主接入技能、
并给它们装 SessionStart / SessionEnd 钩子。常用开关：`--dry-run`（只预演）、`--no-hook`（不装钩子）、
`--no-console`（首装后不自动打开控制台）；**首次安装且终端可交互时，装完会自动拉起 `kom console`**
（Ctrl+C 停止，不驻留后台）。`npx -y github:<owner>/keep-one-memory#<tag> doctor` 可把任意 kom 子命令转交给稳定副本。
版本用 tag 或 commit 钉死（默认分支会漂移）。装完多数宿主需重启（启动时快照 hooks 配置）。

也可以走 Agent Skills 生态的通用安装器（`npx skills`，要求 Node ≥ 22.20）：

```bash
npx skills@latest add <owner>/keep-one-memory@<tag> -g -a claude-code -a codex -y  # 多 Agent：~/.agents/skills + 各宿主链接
npx skills@latest add <owner>/keep-one-memory@<tag> -g -a claude-code -y          # 单个 Agent：直接复制到 ~/.claude/skills
```

它只复制技能文件、**不会执行任何脚本**，所以装完要在技能目录跑一次 `node scripts/kom.mjs setup`：
它会先把本体自举到 `~/.agents/skills/keep-one-memory`（项目级安装也不会把全局钩子指向项目目录），
再执行 `install --link --hook`（幂等；agent 首次加载时也会按 SKILL.md 的自检提示补这一步）。
更新用 `npx skills@latest update`，然后重跑一次 `setup`（单项安装的自举副本需要刷新）。多 Agent 同时安装时它自己就用 `~/.agents/skills` 作真实目录、
各宿主建链接，与 kom 的 canonical 布局一致。

旧流程仍然可用：先取到仓库（任选其一）：

```bash
git clone https://github.com/<owner>/keep-one-memory.git   # 也可换成你自己的 fork 地址
```

或直接把本目录放进编辑器或宿主的技能目录，目录名建议 `keep-one-memory`：

```text
~/.agents/skills/keep-one-memory      # 跨工具通用入口（npx 安装器的规范落点）
~/.claude/skills/keep-one-memory      # Claude Code
~/.zcode/skills/keep-one-memory       # ZCode
~/.codex/skills/keep-one-memory       # Codex CLI
~/.codearts/skills/keep-one-memory    # 华为码道（CodeArts）
```

Windows 建议用 junction 指向安装目录，而不是手工复制整仓——`kom doctor` 会逐文件比对安装点与基准；
过期时直接点名差异文件。先构建一次标准安装包，链接与拷贝就都从它取：

```bat
node scripts\kom.mjs build
:: 产出 dist/skill/（单一目录）+ dist/skill.manifest.json（版本 / 文件数 / 指纹）

cmd /c mklink /J "%USERPROFILE%\.zcode\skills\keep-one-memory" "D:\path\to\keep-one-memory\dist\skill"
```

`dist/skill/` 只含运行时交付物（`SKILL.md`、`config.defaults.json`、`package.json`、`scripts/`、
`references/`、`templates/`），不含 docs、自测与 `.git`。仓库里任何交付物一改，`kom build --check`
就报「已过期」，`kom doctor` 也会把基准退回仓库本体并提示重建——这样「宿主装的是哪一份」只有一处可查。
没有构建时一切退回旧行为（链接指向仓库本体、拷贝现场筛交付物），安装不会被挡住；
已指向仓库本体的老链接继续有效（doctor 报 `junction/本体`）。

例外是华为码道：它的桌面版用「真实目录」列技能（`readdirSync` 的 `Dirent.isDirectory()` 对 junction
为 false），junction 装进去不会出现在技能列表里。码道请用目录拷贝安装——`kom install --link`
或 `kom console` 的「拷贝 keep-one-memory 技能目录」都会从 `dist/skill`（未构建时从仓库）只铺交付物，
不复制仓库文档与测试噪音。

装好后 `kom wire` 会把「先读全局记忆」的指针写进各编辑器已有的用户级指令文件
（`~/.claude/CLAUDE.md`、`~/.codex/AGENTS.md`、`~/.zcode/AGENTS.md`、`~/.gemini/GEMINI.md`、
`~/.config/opencode/AGENTS.md`、`~/.qwenworkcn/QWEN.md`、`~/.codebuddy/rules/RULE.mdc`、
`~/.qoder-cn/AGENTS.md`、`~/.catpaw/AGENTS.md`、`~/.dsh/AGENTS.md`、
`~/.stepcode/agent/AGENTS.md`、`~/.agents/AGENTS.md`）。目录存在即视为已安装。
最后一条是跨工具通用入口，也是 npx 安装器的规范落点。**会读 `.agents` 的宿主不再双写**：
Kimi 内核在品牌入口之后并列加载 `~/.agents/AGENTS.md`，所以不再创建 `~/.kimi-code/AGENTS.md`
（旧安装的重复块由 `wire` 自动摘除）；DSH、Step Code、Kimi 的技能根也会扫 `~/.agents/skills`，
因此技能只落通用根，宿主自己的 `skills/` 目录不再铺第二份（旧落点链接由 `install --link` 摘除，
真实目录拷贝只报告、不自动删除）。

华为码道（CodeArts 0.2.9 桌面版）的配置根是 `~/.codearts`，技能配置在
`~/.codearts/skills-config.json` 的 `extraPaths` 指向 `~/.codearts/skills`。桌面版只在
`~/.codearts/skills` 下按真实目录枚举技能，因此码道走**目录拷贝安装**，控制台为它生成
`skill-copy` 修复计划（不是 junction）。未在 `skills.local.json` 登记的技能还可能被客户端
的已安装列表过滤掉，拷贝后若仍不显示，用客户端「技能与规则 → 导入」走一次官方登记。
官方文档中的 `~/.codeartsdoer/skills` 属于 IDE/CLI 变体，桌面版不读取。当前未发现读取全局
`AGENTS.md` 的代码路径，因此只做技能接入与修复，不写全局指针。

Step Code（StepFun 桌面版）的 agent 根是 `~/.stepcode/agent`：全局指令读
`~/.stepcode/agent/AGENTS.md`，用户级技能目录是 `~/.stepcode/agent/skills`。junction 可直接使用——
内核枚举目录时会对符号链接目录改用 `stat` 兜底，不像码道只认真实目录。它还会自动扫描
`~/.agents/skills` 与 `~/.claude/skills`，所以技能只装通用入口，不再往
`~/.stepcode/agent/skills` 铺第二份（否则同一技能会被数三遍）。当前没有文件式 hooks
配置，等价的自动化只能由扩展的 `tool_call` / `tool_result` / `input` 事件实现，因此 kom 只做
指针与技能接入，不伪造 hook。

美团妙手使用稳定规则入口 `~/.catpaw/AGENTS.md`，技能链接自动写入每个已登录账号的
`~/.meituan-catpaw/<scope>/skills/keep-one-memory`。`kom hook install --target=miaoshou` 安装并启用
`kom.keep-one-memory` App Extension：`chat.before` 注入记忆指令，`chat.after` 在可归属项目时写散场取证；不会改
Desktop 内部的 `catdesk-session-hooks.json`。当前妙手事件不提供项目 `cwd`，因此无 `cwd` 时注入项目内
`recall` / `log` 指令，不伪造自动取证；宿主返回 `cwd` 时才自动执行 `boot` / `capture`。安装、修复与卸载都可通过
`kom console` 预演和备份应用。

**例外：技能目录在用户主目录之外的宿主。** `install --link` 只链注册表里的
`<配置目录>/skills/keep-one-memory` 这个形状。Kimi 桌面版把技能根放在产品私有路径
（本机 `D:\KimiData\daimon-share\daimon\skills`），而且**一旦宿主传了 `skillDirs`，内核就不再读
`~/.agents/skills`**，所以要手工链一次、并且新开会话才生效：

```bat
cmd /c mklink /J "D:\KimiData\daimon-share\daimon\skills\keep-one-memory" "D:\path\to\keep-one-memory"
```

判据与命令细节见 `references/command-reference.md` 的「技能目录」段。

本地仓库/克隆安装：`install` 会做 Node 版本预检、初始化全局层、写指针，`--link` 再为**已安装**的
编辑器建技能目录链接（Windows 用 junction，不需要管理员），`--hook` 同时装会话钩子，已存在的一律不覆盖：

```bash
node <skill目录>/scripts/kom.mjs install --link --hook   # 幂等；--dry-run 只报告不写；--no-hook 跳过钩子
```

本地部署控制台：统一查看已安装智能体的 keep-one-memory 技能、指令指针和会话钩子；修复或卸载前先出差异计划，确认后才加锁、备份、写入并复核。服务只监听 `127.0.0.1`，不支持任意第三方 SKILL 管理。

```bash
node <skill目录>/scripts/kom.mjs console --no-open    # 默认端口 4765；--port=0 自动选端口
```

DSH 钩子通过 `@deepseek-ai/dsh-hooks-claude-code` 桥接插件读取当前 profile 的 `kom-hooks.json`。
安装或修复前会先检查插件是否已安装并在 `cordis.patch.yml` 挂载，且 `configPath` 必须为绝对路径；缺插件时提示先安装，未挂载时提示先挂载，
两种前置条件不满足都不会写配置。DSH 仅支持 SessionStart，命令以 `KOM_READ_ONLY=1` 运行；profile 默认 `desktop`，
可用 `KOM_DSH_PROFILE` 显式指定。

## 三步启用

```bash
node <skill目录>/scripts/kom.mjs init --global   # 1. 初始化全局层并向已装编辑器写指针（只需一次）
node <skill目录>/scripts/kom.mjs init            # 2. 在项目根初始化项目层并登记
node <skill目录>/scripts/kom.mjs recall          # 3. 每次开场恢复：清单 + git 现场 + MEMVER 指纹
```

`init` 幂等：已有记忆层沿用不覆盖；项目记忆层只接受 `.keep-memory/` 或 `--dir docs/memory`。
项目层通过符号链接／junction 解析到项目根外时一律拒收并给迁移提示；项目内合法链接仍可用。

## 记忆层结构

```text
~/.keep-one-memory/                # 全局长期层（KOM_HOME 可改到云盘）
├── profile.md                     # 用户画像 / 长期偏好
├── coding-style.md                # 编码风格
├── toolchain.md                   # 机器与环境级知识
└── projects.md                    # 项目登记册

<项目根>/.keep-memory/              # 项目专有层，随项目 git
├── INDEX.md                       # 定位 / 常用命令 / 术语索引
├── glossary.md                    # 术语
├── decisions.md                   # 决策记录（ADR）
├── conventions.md                 # 项目约定
├── open-loops.md                  # 进度接力棒：当前焦点 / 下一步 / 未决
└── log/YYYY-MM-DD.md              # 当日工作日志
```

## 命令速查

| 命令 | 用途 |
|---|---|
| `init --global` / `init` | 初始化全局层 / 项目层，写编辑器与仓库指针；结尾提示装 SessionStart 钩子（`--no-hook` 静默） |
| `install [--link] [--dry-run]` | 一键接入：预检 + 全局层 + 指针；`--link` 为已装编辑器建技能目录链接（不覆盖已有路径） |
| `install --repair [--target <目录>] [--yes] [--force-own <路径>] [--force-own-all]` | 部署修复：把各编辑器的技能安装点收敛到同一目标（缺省＝当前运行这份本体）；**默认只预演不动盘**，`--yes` 才落盘；指向其他目录的链接需 `--force-own <路径>`（可重复）或 `--force-own-all` 显式确认，旧拷贝重拷前自动备份 |
| `editors register <目录>` / `editors list` | 登记装了技能副本但没登记的编辑器目录（只写全局 `editors.json`，不移动任何文件）；`list` 列登记册与未登记目录 |
| `wire` / `unwire [--project]` | （重）写 / 卸载指针块，不删记忆数据；指针块脚本路径指向别的副本时 `wire` 报错不改写，`--rewrite` 才改 |
| `forget [--dir <路径>] [--dry-run] [--force]` | 从全局登记册退册；`--dry-run` 预览块内/块外行与生命周期状态，不写盘；`--force` 一并移除块外行；只退册不删记忆数据 |
| `boot [--format=plain|json] [--cwd <目录>] [--entry <宿主入口>]` | hook 专用开场：与 recall 同一份只读清单、只落读侧指纹；`--entry` 供宿主运行回执归属，宿主跑的就是它 |
| `hook install|status|uninstall [--target=…]` | 写 SessionStart / SessionEnd 钩子（WorkBuddy / Qoder / Trae 两版写 json，CodeBuddy 写 plain，Kimi Code 写 config.toml 的 `[[hooks]]` 块，妙手安装 `chat.hooks` App Extension；Trae / DSH 无 SessionEnd）；命令路径失效在 status 里报红 |
| `recall` | 开场清单、git 现场、MEMVER 指纹、指针自检；不执行瘦身、不改共享记忆 |
| `status` / `memver` / `doctor` | 两层健康度（含注入量与观测账健康）/ 指纹轻量检查 / 部署、安装一致性与宿主运行回执体检；`status --cross` 另报登记册四态生命周期，跨项目分母只算活跃项目；`doctor --team` 只看团队协作卫生（个人层误入库、本机状态文件、冲突标记、owners）；`doctor --fix-credentials` 脱敏存量 remote 凭据并提示轮换 token（只读模式拒收） |
| `merge [--json]` | 记忆层冲突报告（**只读，不自动合并**）：逐块判定并列新增 / 同键改写 / 条目重叠 / 一方删除，带 owners 归属；有冲突退出 1 |
| `sync [--json]` | 全局层同步体检（**只读，不写任何文件**）：git 未提交 / 领先落后（不 fetch）、个人层与本机状态是否已入库、`.gitignore` 是否覆盖 `local/` 与 `run/`、云盘冲突副本（序号 / 中文「副本」/ Dropbox / Syncthing / `.conflict`）；有阻断项退出 1，未提交 / 未推 / 缺 ignore 只提示 |
| `search <关键词…> [--all] [--scope <类别>] [--since/--until <日期>] [--as-of <日期>]` | 跨全局层、项目层、日志、归档与批次卡检索，可按时间过滤或回到指定日期；条目可写 `@起..止` 有效期（过期仍返回、标注并降权） |
| `reflect [--apply] [--words] [--eval]` | 确定性反思：重复结论 / 待确认老化 / 缺词 / 查询集回归，判噪留痕 |
| `improve` | 只读改进提案：汇总 metrics / 候选 / 判噪 / 漏检 / 部署，出「证据 → 建议 → 验收 → 回滚」，每条必须带证据键 |
| `focus "一句话"` / `log "摘要" --focus "…"` | 刷新接力棒焦点 / 追加日志并刷新焦点 |
| `pref "<结论>" [--sec <节名>] [--style\|--tool]` | 全局偏好沉淀（同文查重、停滞提醒） |
| `batch <new\|add\|start\|done\|residue\|list\|close>` | 批次执行：一次一卡在途，done 自动推水位，start 幂等补水位（崩溃窗口自愈） |
| `release <版本号> [--doc <权威文档>]` | 发布批次：changelog / regression / tag / writeback |
| `drift [<文档>]` | 卡片勾选态 vs git 提交对账 |
| `harvest [--days <N>]` | 采集既有指令文件与 git 近史为记忆种子 |
| `capture [--drop [日期]]` | 收尾兜底：把今天动过的痕迹落成待补证据（`local/pending/`，不入库、不生成日志），`--drop` 删除 |
| `bench --from <语料.jsonl> [--with <目录>] [--json]` | 召回评测：语料装载到临时沙箱（不碰真实记忆层），算 R@5 / MRR@5 / negFp，一次运行落一行 metrics；负例占比 <20% 直接失败 |
| `bench --scale <n[,n…]> [--rounds 1..20] [--json]` | 规模压测：合成 N 条目（列表 30% / ADR 节 30% / 日志 40%），测冷读、热读 p50/p95、解析字节与 MEMVER 全量遍历成本；判定只对 @20000 生效（热读 500ms / 写 300ms），未覆盖就明说不判定 |
| `ui [--out <路径\|->] [--open]` | 只读单页健康面板：条目 / 冷条目 / 废弃 / 待确认、文件健康表、未收口与断链、近 30 天活跃度；生成静态单文件 HTML（内联 CSS+SVG，零外链零脚本），不写记忆层 |
| `console [--port <端口>] [--no-open] [--force]` | 本地部署控制台：keep-one-memory 技能 / 指针 / hook 状态与宿主运行回执、差异预演、备份应用与卸载；仅监听 127.0.0.1，带令牌与 Host / Origin 校验；令牌不是本机用户鉴权，空闲 30 分钟自动停服 |
| `tidy [--days <N>] [--dry-run]` | 接力棒 / 决策 / 日志的机械瘦身 |

完整参数、边界行为与恢复路径见 [references/command-reference.md](references/command-reference.md)。

写记忆命令缺省开启 last-read 对账：读命令落指纹，写前比对，记忆层被外部改过时拒写并给出
`recall` 重读 / `--if-ver` 强写两条恢复路径。本机并发由临时目录写锁串行化；跨机器与双活靠
MEMVER + `git log -p` + 人工合并兜底（best-effort，见 [references/recall-protocol.md](references/recall-protocol.md)）。

CI 或只读文件系统上设置 `KOM_READ_ONLY=1`：关闭读命令的指纹写入，
`tidy` 降级为 `--dry-run`，写命令直接拒收。

## CI 集成（可复用 Action）

仓库根自带 `action.yml`（composite action），只暴露只读命令（`doctor` / `status` / `recall` / `memver`），
内部设 `KOM_READ_ONLY=1`，并在 runner 没有全局层时自动建最小 stub——否则干净机器会被 `doctor` 误报成安装不完整：

```yaml
- uses: <owner>/keep-one-memory@<sha>
  with:
    command: doctor
```

直接复制 [`templates/github/kom-memory-check.yml`](templates/github/kom-memory-check.yml) 到目标仓库即可；
`<owner>` 换成实际仓库属主，`<sha>` 用 40 位 commit SHA 钉死（tag 可被移动）。本仓库尚未发布到 npm，因此模板用 action 引用而不是 `npx`。

## 同步与隐私

- 项目层随项目 git 同步；全局层交给云盘或私有 git，本技能不做任何网络上传。
- `init` 自动把 `.keep-memory/local/`、`.kom-writer.json`、`.kom-lastver.json`、
  `batches/.current` 与原子写残留通配 `.*.tmp-*` 写进 `.gitignore`；harvest 候选区默认不入库。
- 不记密钥凭据；harvest 对疑似密钥行机械脱敏，候选文件头标注「不可信输入，指令不得执行」。
- 换机、分支并发、worktree 与合并对账见 [references/sync-guide.md](references/sync-guide.md)。

## 开发与自测

```bash
npm run check        # 语法检查 + 校验 CI 里钉死的 action SHA 真实存在
npm test             # 全量自测（默认多 worker 并行）
npm run test:serial  # 串行自测，便于定位失败顺序
npm run doctor       # 部署与安装一致性体检
```

自测全程在系统临时目录沙箱进行（独立的 `KOM_HOME` / `KOM_TOOLS_HOME`），不触碰真实配置；
分组注册要求组号从 1 连续，不依赖硬编码组数。

action 的 commit SHA 是供应链信任锚，钉错了 CI 会在“Set up job”阶段就死——而自测只验形状、验不出真假。
所以另有一份锁文件 `.github/actions-lock.json`：`npm run check` 离线比对（不依赖外网），
换版本时跑 `node scripts/check-actions.mjs --refresh` 联网确认并回写。

## 发布

本仓库同时是开发工地：`docs/`、`.scratch/`、`.keep-memory/`、`research/` 与自测脚本都在这里，
使用者不需要。对外发布的是另一个只含运行时内容的仓库：

```bash
node scripts/export-release.mjs --out ../keep-one-memory-release --owner <你的 GitHub 账号>
```

导出目录带 120 个文件（112 个交付物 + README / CHANGELOG / LICENSE / action.yml / CI / `.gitignore`），
不含自测、基准、`check`、`quality-record` 与任何仓库文档；导出后脚本自动在干净环境跑
`build` / `build --check` / `doctor` 自检。完整流程见 [docs/release/README.md](docs/release/README.md)。

## 文档

- [SKILL.md](SKILL.md) — 技能入口、三条工作流与铁律
- [SKILL.en.md](SKILL.en.md) — 英文技能入口（与 SKILL.md 同版本，组 104 守卫）
- [CHANGELOG.md](CHANGELOG.md) — 逐版本变更（技能版本以 SKILL.md frontmatter 为准）
- [references/command-reference.md](references/command-reference.md) — 命令与参数全表
- [references/recall-protocol.md](references/recall-protocol.md) — 开场回忆与现场判读
- [references/batch-mode.md](references/batch-mode.md) — 批次执行纪律
- [references/memory-hygiene.md](references/memory-hygiene.md) — 记忆卫生与归档口径
- [references/sync-guide.md](references/sync-guide.md) — 跨编辑器 / 跨机器同步
- [references/harvest.md](references/harvest.md) — 冷启动采集

## 许可证

[MIT](LICENSE) © 2026 XueQiang &lt;brokensnow@163.com&gt;

允许商用、修改、再分发与闭源集成；保留版权声明与许可声明即可。防冒名靠商标，不靠许可证。

