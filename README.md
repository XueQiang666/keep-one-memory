# Keep One Memory（kom）

[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)](https://nodejs.org/)

跨编辑器 / 跨会话统一记忆的零依赖 Node 技能包。记忆全部是**编辑器无关的 Markdown 文件**：
全局长期记忆放用户目录，项目记忆放仓库里，换编辑器、换机器、开新会话都能接上。
按 Agent Skills 规范组织（`SKILL.md` + `references/` 按需加载），由 SessionStart 钩子或用户级指令指针带进每一次会话。

英文版：[README.en.md](README.en.md)

## 为什么用它

- **一份记忆，所有宿主共享**：Claude Code / Codex / ZCode / Qoder / DSH / 华为码道等共用同一份 Markdown，脱离本技能任何 agent 也能直接读。
- **双通道接入**：指针与钩子写进宿主用户级指令文件，偏好与工作流不依赖技能被触发；动态记忆按需加载。
- **两层记忆 + 轨迹**：全局长期层、项目专有层（随 git 走）与当日日志，可读、可评审、可迁移。
- **零依赖、可控**：Node ≥ 18 直接运行（无需 `npm install`）；只读模式、写前对账、本地控制台预演与备份。

## 快速开始

一条命令（推荐，GitHub 直装；版本用 tag 钉死，最新 tag 见 [Releases](https://github.com/XueQiang666/keep-one-memory/tags)）：

```bash
npx -y github:XueQiang666/keep-one-memory#v0.1.15
```

它先把运行时交付物**自举**到 `~/.agents/skills/keep-one-memory`（稳定落点：`npx` 缓存随时会被清理，
指针与钩子写进缓存路径就会几天后静默失效），再从这份稳定副本执行 `install --link --hook`：初始化全局层、
向 `~/.agents/AGENTS.md` 写指针、给已检测到的宿主接入技能，并装 SessionStart / SessionEnd 钩子。
常用开关：`--dry-run`（只预演）、`--no-hook`（不装钩子）、`--no-console`（首装后不自动打开控制台）；
**首次安装且终端可交互时，装完会自动拉起 `kom console`**（Ctrl+C 停止，不驻留后台）。
`npx -y github:XueQiang666/keep-one-memory#v0.1.15 doctor` 可把任意 kom 子命令转交给稳定副本。
装完多数宿主需重启（启动时快照 hooks 配置）。

环境要求：Node.js ≥ 18（脚本零第三方依赖，不需要 `npm install`）与 git（可选；用于开场现场、批次变更预填与 drift 对账，没有时相关能力降级）。

### 三步启用

```bash
node <skill目录>/scripts/kom.mjs init --global   # 1. 初始化全局层并向已装编辑器写指针（只需一次）
node <skill目录>/scripts/kom.mjs init            # 2. 在项目根初始化项目层并登记
node <skill目录>/scripts/kom.mjs recall          # 3. 每次开场恢复：清单 + git 现场 + MEMVER 指纹
```

`init` 幂等：已有记忆层沿用不覆盖；项目记忆层只接受 `.keep-memory/` 或 `--dir docs/memory`。
项目层通过符号链接／junction 解析到项目根外时一律拒收并给迁移提示；项目内合法链接仍可用。

### 首次走查

第一次用？按 [首次走查（references/quickstart.md）](references/quickstart.md) 从安装、初始化、`recall`、记一条偏好、`log --focus` 收尾到 `search` 验证，一步步走通一轮完整使用。

### 按需文档

- 第一次用：[references/quickstart.md](references/quickstart.md)
- 命令与参数全表：[references/command-reference.md](references/command-reference.md)
- 记忆架构 / 采集规则 / 回忆协议 / 批次 / 卫生 / 同步 / 宿主：[references/](references/)（完整列表见 [文档](#文档)）

## 目录

- [快速开始](#快速开始) · [其他安装方式](#其他安装方式) · [宿主支持与特例](#宿主支持与特例)
- [记忆层结构](#记忆层结构) · [命令速查](#命令速查) · [CI 集成（可复用 Action）](#ci-集成可复用-action)
- [同步与隐私](#同步与隐私) · [开发与自测](#开发与自测) · [发布](#发布) · [文档](#文档)

## 其他安装方式

### Agent Skills 通用安装器（`npx skills`，要求 Node ≥ 22.20）

```bash
npx skills@latest add XueQiang666/keep-one-memory@v0.1.15 -g -a claude-code -a codex -y  # 多 Agent：~/.agents/skills + 各宿主链接
npx skills@latest add XueQiang666/keep-one-memory@v0.1.15 -g -a claude-code -y          # 单个 Agent：直接复制到 ~/.claude/skills
```

它只复制技能文件、**不会执行任何脚本**，所以装完要在技能目录跑一次 `node scripts/kom.mjs setup`：
它会先把本体自举到 `~/.agents/skills/keep-one-memory`（项目级安装也不会把全局钩子指向项目目录），
再执行 `install --link --hook`（幂等；agent 首次加载时也会按 SKILL.md 的自检提示补这一步）。
自举或安装发现目标位置已有更高版本时会拒绝覆盖并点名两边版本（防降级），确需回退到旧版请显式加 `--force`。
更新用 `npx skills@latest update`，然后重跑一次 `setup`（单项安装的自举副本需要刷新）。多 Agent 同时安装时
它自己就用 `~/.agents/skills` 作真实目录、各宿主建链接，与 kom 的 canonical 布局一致。

### 本地克隆 / 手工拷贝

```bash
git clone https://github.com/XueQiang666/keep-one-memory.git   # 也可换成你自己的 fork 地址
```

或直接把本目录放进编辑器或宿主的技能目录，目录名建议 `keep-one-memory`：

```text
# PI Agent / PI-Desktop 也读这一行（桌面版另扫 ~/.claude/skills）
~/.agents/skills/keep-one-memory      # 跨工具通用入口（npx 安装器的规范落点）
~/.claude/skills/keep-one-memory      # Claude Code
~/.zcode/skills/keep-one-memory       # ZCode
~/.codex/skills/keep-one-memory       # Codex CLI
~/.codearts/skills/keep-one-memory    # 华为码道（CodeArts，只认真实目录，需拷贝）
```

Windows 建议用 junction 指向安装目录，而不是手工复制整仓——`kom doctor` 会逐文件比对安装点与基准，
过期时直接点名差异文件。先构建一次标准安装包，链接与拷贝就都从它取：

```bat
node scripts\kom.mjs build
:: 产出 dist/skill/（单一目录，只含运行时交付物）+ dist/skill.manifest.json（版本 / 文件数 / 指纹）

cmd /c mklink /J "%USERPROFILE%\.zcode\skills\keep-one-memory" "D:\path\to\keep-one-memory\dist\skill"
```

仓库里任何交付物一改，`kom build --check` 就报「已过期」，`kom doctor` 也会把基准退回仓库本体并提示重建——
这样「宿主装的是哪一份」只有一处可查。没有构建时一切退回旧行为（链接指向仓库本体、拷贝现场筛交付物），
安装不会被挡住；已指向仓库本体的老链接继续有效（doctor 报 `junction/本体`）。

本地仓库/克隆安装：`install` 会做 Node 版本预检、初始化全局层、写指针，`--link` 再为**已安装**的
编辑器建技能目录链接（Windows 用 junction，不需要管理员），`--hook` 同时装会话钩子，已存在的一律不覆盖：

```bash
node <skill目录>/scripts/kom.mjs install --link --hook   # 幂等；--dry-run 只报告不写；--no-hook 跳过钩子
```

本地部署控制台：统一查看已安装智能体的 keep-one-memory 技能、指令指针和会话钩子；修复或卸载前先出差异计划，
确认后才加锁、备份、写入并复核。服务只监听 `127.0.0.1`，不支持任意第三方 SKILL 管理。

```bash
node <skill目录>/scripts/kom.mjs console --no-open    # 默认端口 4765；--port=0 自动选端口
```

## 宿主支持与特例

| 宿主 | 接入要点 |
|---|---|
| Claude Code / Codex CLI / ZCode / Qoder CN / CodeBuddy / WorkBuddy（AI）/ Trae CN / Gemini / OpenCode / Qwen 等 | `kom wire` 写各自用户级指令文件；`install --link` 建技能链接；`hook install` 依宿主能力装 SessionStart / SessionEnd（Trae / Trae CN 无 SessionEnd：散场取证不可用 → 收尾手动 `kom capture`，`kom doctor --hooks` 会点名） |
| 通用 `.agents` | `~/.agents/AGENTS.md` + `~/.agents/skills`；Kimi / DSH / Step Code 直接复用，不再双写 |
| DSH | 原生 cordis 插件 `~/.dsh/profiles/<profile>/plugins/keep-one-memory/index.mjs`（零宿主包 import，经 profile 的 `cordis.patch.yml` 相对路径挂载，不依赖 `@deepseek-ai/dsh-hooks-claude-code`）：`agent/created` → `kom boot` 注入，`agent/disposed` → `kom capture --hook`；不再只读 |
| 华为码道（CodeArts 桌面版） | 只认真实目录：走目录拷贝安装，不写全局指针 |
| Step Code | 读 `~/.stepcode/agent/AGENTS.md`，复用 `~/.agents/skills`；无文件式 hooks |
| PI Agent / PI-Desktop | pi CLI 与桌面版共用 `~/.pi/agent/AGENTS.md`（桌面版不读 `~/.agents/AGENTS.md`），复用 `~/.agents/skills`；钩子为全局扩展 `~/.pi/agent/extensions/keep-one-memory.js`（`session_start` → boot、`before_agent_start` 首次注入 `kom-boot` 消息、`session_shutdown` → capture） |
| 美团妙手 | `~/.catpaw/AGENTS.md` + 各登录账号技能链接；App Extension 注入 `chat.before` |
| Codex CLI | 用户级 `~/.codex/hooks.json`（`SessionStart` `startup|resume` / `SessionEnd`，`timeout` 秒 + `async: false`，需在 Codex 设置 > Hooks 信任后生效）；`kom wire` 写 `~/.codex/AGENTS.md` |
| MiniMax Code | 数据根默认 `~/.minimax`，可被桌面配置 `localRuntimeDataParentDir` / `MINIMAX_DATA_DIR` 迁走；活跃根下 `skills/`、全局指令 `AGENTS.md`（`kom wire` 写指针）与 `hooks.json`（SessionStart / SessionEnd，顶层 `enabled: true`） |
| Kimi 桌面版 | 技能根在产品私有路径，需手工 junction 且新开会话生效 |

各宿主的配置根、桥接插件前置检查、账号目录规则与手工命令见
[references/host-support.md](references/host-support.md)。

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
| `setup` | Agent Skills 通用安装器之后的补装入口：自举到稳定副本并执行 `install --link --hook`（幂等） |
| `install [--link] [--hook] [--dry-run] [--no-hook] [--no-console]` | 一键接入：预检 + 全局层 + 指针；`--link` 为已装编辑器建技能目录链接（不覆盖已有路径）；`--hook` 装会话钩子；首装且 TTY 时自动拉起控制台（`--no-console` 关闭） |
| `install --repair [--target <目录>] [--yes] [--force-own <路径>] [--force-own-all] [--no-wire]` | 部署修复：把各编辑器的技能安装点收敛到同一目标（缺省＝当前运行这份本体）；**默认只预演不动盘**，`--yes` 才落盘；指向其他目录的链接需 `--force-own <路径>`（可重复）或 `--force-own-all` 显式确认，旧拷贝重拷前自动备份 |
| `editors register <目录>` / `editors list` | 登记装了技能副本但没登记的编辑器目录（只写全局 `editors.json`，不移动任何文件）；`list` 列登记册与未登记目录 |
| `wire [--rewrite]` / `unwire [--project]` | （重）写 / 卸载指针块，不删记忆数据；指针块脚本路径指向别的副本时 `wire` 报错不改写，`--rewrite` 才改 |
| `forget [--dir <路径>] [--dry-run] [--force]` | 从全局登记册退册；`--dry-run` 预览块内/块外行与生命周期状态，不写盘；`--force` 一并移除块外行；只退册不删记忆数据 |
| `boot [--format=plain\|json] [--cwd <目录>] [--entry <宿主入口>] [--verbose]` | hook 专用开场：与 recall 同一份只读清单、只落读侧指纹；`--entry` 供宿主运行回执归属；默认同样折叠观测/教学类行，`--verbose` 全量展开 |
| `hook install\|status\|uninstall [--target=…]` | 写 SessionStart / SessionEnd 钩子（WorkBuddy / Qoder / Trae 两版 / MiniMax Code / Codex CLI 写 json，CodeBuddy 写 plain，Kimi Code 写 config.toml 的 `[[hooks]]` 块，妙手安装 `chat.hooks` App Extension，PI 写全局扩展 `~/.pi/agent/extensions/keep-one-memory.js`，DSH 写原生插件并在 `cordis.patch.yml` 挂载；Trae / Trae CN 无 SessionEnd）；命令/嵌入路径失效在 status 里报红 |
| `recall [--verbose]` | 开场清单、git 现场、MEMVER 指纹、指针自检；默认只输出数据层与行动层（含 `# 治理：` 超线提示与 `# 待反思：`），观测/教学类行折叠为一行计数（`--verbose` 全量展开）；不执行瘦身、不改共享记忆 |
| `status` / `memver` / `doctor [--team\|--fix-credentials\|--hooks\|--fix]` | 两层健康度（含注入量与观测账健康）/ 指纹轻量检查 / 部署、安装一致性与宿主运行回执体检；`status --cross` 另报登记册四态生命周期，跨项目分母只算活跃项目；`doctor --team` 只看团队协作卫生；`doctor --hooks` 点名无 SessionEnd 宿主与手动 `kom capture` 出口；`--fix` 按白名单修复部署（默认只预演）；`--fix-credentials` 脱敏存量 remote 凭据并提示轮换 token（只读模式拒收） |
| `merge [--json]` | 记忆层冲突报告（**只读，不自动合并**）：逐块判定并列新增 / 同键改写 / 条目重叠 / 一方删除，带 owners 归属；有冲突退出 1 |
| `sync [--json]` | 全局层同步体检（**只读，不写任何文件**）：git 未提交 / 领先落后（不 fetch）、个人层与本机状态是否已入库、`.gitignore` 是否覆盖 `local/` 与 `run/`、云盘冲突副本；有阻断项退出 1，未提交 / 未推 / 缺 ignore 只提示 |
| `search <关键词…> [--all] [--scope <类别>] [--since/--until <日期>] [--as-of <日期>]` | 跨全局层、项目层、日志、归档与批次卡检索，可按时间过滤或回到指定日期；条目可写 `@起..止` 有效期（过期仍返回、标注并降权） |
| `reflect [--apply] [--words] [--eval]` | 确定性反思：重复结论 / 待确认老化 / 缺词 / 查询集回归，判噪留痕 |
| `improve` | 只读改进提案：汇总 metrics / 候选 / 判噪 / 漏检 / 部署，出「证据 → 建议 → 验收 → 回滚」，每条必须带证据键 |
| `config [list\|<参数名>]` / `config set\|unset <参数名> <值> --basis "<依据>"` / `config log` | 参数现值与来源（默认 / 项目覆盖 / 跨项目锁定）；只覆盖项目参数并记账，`unset` 回默认值，`config log` 回看调参记录 |
| `focus "一句话"` / `log "摘要" --focus "…"` | 刷新接力棒焦点 / 追加日志并刷新焦点；旧焦点默认进当日 log「换防」，没做完加 `--keep-old` 留在「下一步」 |
| `handoff new` / `handoff check` | 会话交接：建七要素脚手架并写接力棒指针（体积与有效期走 `handoff.maxKB` / `handoff.ttlHours`，不调模型）；校验体积 / 敏感词 / 过期 / 指针死链；`boot`/`recall` 对新鲜交接注入一行指针 |
| `pref "<结论>" [--sec <节名>] [--style\|--tool]` | 全局偏好沉淀（同文查重、停滞提醒）；默认进入待审队列，交互终端 `pref --approve <编号>` 或向用户复述取得确认原话后 `--approve <编号> --confirm "<原话>"` 才写入；代批正文不超过 200 字且不含 URL / 命令片段；`pref --ack <编号>` 过目确认后不再提示这条代批；`pref --revoke <编号>`（仅交互终端）撤销已批准条目 |
| `batch <new\|add\|start\|done\|residue\|list\|close>` | 批次执行：一次一卡在途，done 自动推水位，start 幂等补水位（崩溃窗口自愈） |
| `release <版本号> [--doc <权威文档>]` | 发布批次：changelog / regression / tag / writeback |
| `drift [<文档>]` | 卡片勾选态 vs git 提交对账 |
| `harvest [--days <N>]` | 采集既有指令文件与 git 近史为记忆种子 |
| `pitfall add\|list\|show\|check\|import\|brief\|review\|recheck\|borrow` | 项目层技术踩坑库（`.keep-memory/pitfalls/<tech>.md`）：`add` 起四段式条目（症状 → 根因 → 正解 → 证据 + 稳定 ID），`list` / `show` / `check` / `brief` 只读（`brief` 按现场路径速查有效条目），`import` 转入现成踩坑文档，`review` / `recheck` 做定期与版本复核（报告落 `local/pitfall/`，不入 git），`borrow` 按登记册技术栈标签跨项目只读借鉴（拷贝带 `来源`，来源项目只读） |
| `capture [--drop [日期]]` | 收尾兜底：把今天动过的痕迹落成待补证据（`local/pending/`，不入库、不生成日志），`--drop` 删除 |
| `bench --from <语料.jsonl> [--with <目录>] [--json]` | 召回评测：语料装载到临时沙箱（不碰真实记忆层），算 R@5 / MRR@5 / negFp，一次运行落一行 metrics；负例占比 <20% 直接失败（仅开发仓可用，不随安装包） |
| `bench --bloat <docs…> [--rounds N] [--json]` | 候选膨胀压测：候选数与 BM25 尾部降级（仅开发仓可用） |
| `bench --scale <n[,n…]> [--rounds 1..20] [--json]` | 规模压测：合成 N 条目，测冷读、热读 p50/p95、解析字节与 MEMVER 全量遍历成本；判定只对 @20000 生效 |
| `build [--check]` | 构建标准安装包 `dist/skill`（单一目录 + 清单）；`--check` 只校验与仓库是否一致 |
| `ui [--out <路径\|->] [--open]` | 只读单页健康面板：条目 / 冷条目 / 废弃 / 待确认、文件健康表、未收口与断链、近 30 天活跃度；生成静态单文件 HTML（零外链零脚本），不写记忆层 |
| `console [--port <端口>] [--no-open] [--force]` | 本地部署控制台：keep-one-memory 技能 / 指针 / hook 状态与宿主运行回执、差异预演、备份应用与卸载；仅监听 127.0.0.1，带令牌与 Host / Origin 校验，空闲 30 分钟自动停服 |
| `tidy [--days <N>] [--dry-run]` | 接力棒 / 决策 / 日志的机械瘦身 |

完整参数、边界行为与恢复路径见 [references/command-reference.md](references/command-reference.md)。

写记忆命令缺省开启 last-read 对账：读命令落指纹，写前比对，记忆层被外部改过时拒写并给出
`recall` 重读 / `--if-ver` 强写两条恢复路径（`focus` 与 `log --focus` 只比对接力棒分片，不带 `--focus` 的 `log` 只比对当日日志分片，其余写命令与
显式 `--if-ver` 仍整层）。本机并发由临时目录写锁串行化；跨机器与双活靠
MEMVER + `git log -p` + 人工合并兜底（best-effort，见 [references/recall-protocol.md](references/recall-protocol.md)）。

CI 或只读文件系统上设置 `KOM_READ_ONLY=1`：关闭读命令的指纹写入与 `batch list` 自动认领，
`tidy` 降级为 `--dry-run`，其他写命令直接拒收。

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

## 外部可复现验证（召回质量）

`bench` 是开发仓命令，**不随安装包**；外部使用者可用自有语料验证召回质量，不需要公开 benchmark：

```bash
git clone https://github.com/XueQiang666/keep-one-memory.git && cd keep-one-memory
node scripts/bench-convert.mjs --from my-corpus.jsonl --out /tmp/my-bench.jsonl --set my-corpus --date 2026-12-19
node scripts/kom.mjs bench --from /tmp/my-bench.jsonl   # 读 R@5 / MRR@5 / negFp，--json 机读
```

- `paraphrase-28` 是种子集（20 正 / 8 负），不是公开排行榜；当前 R@5 0/20 只表示语义缺口的大小，**不单独构成向量立项依据**（三条重开条件须同时满足）。
- `seed-300` 是自证语料；自有语料才代表你的场景。完整说明与口径见 [docs/quality/README.md](docs/quality/README.md)。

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

导出目录只含运行时交付物（`SKILL.md`、`config.defaults.json`、`package.json`、`scripts/`、
`references/`、`templates/`）与 README / README.en / SKILL.en / CHANGELOG / LICENSE / action.yml / CI /
`.gitattributes` / `.gitignore`，不含自测、基准、`check`、`quality-record` 与任何仓库文档；导出后脚本自动在
干净环境跑 `build` / `build --check` / `doctor` 自检，文件数以导出日志与 `dist/skill.manifest.json` 为准。
完整流程见 [docs/release/README.md](docs/release/README.md)。

## 文档

- [SKILL.md](SKILL.md) — 技能入口、三条工作流与铁律
- [SKILL.en.md](SKILL.en.md) — 英文技能入口（与 SKILL.md 同版本，组 104 守卫）
- [references/quickstart.md](references/quickstart.md) — 首次走查：安装到 `search` 验证的一轮完整用法
- [CHANGELOG.md](CHANGELOG.md) — 变更日志：未发布改动与逐版本记录（技能版本以 SKILL.md frontmatter 的 `metadata.version` 为准）
- [references/command-reference.md](references/command-reference.md) — 命令与参数全表
- [references/recall-protocol.md](references/recall-protocol.md) — 开场回忆与现场判读
- [references/capture-rules.md](references/capture-rules.md) — 记忆采集、分层与进度保温规则
- [references/memory-architecture.md](references/memory-architecture.md) — 记忆文件职责与目录结构
- [references/batch-mode.md](references/batch-mode.md) — 批次执行纪律
- [references/memory-hygiene.md](references/memory-hygiene.md) — 记忆卫生与归档口径
- [references/sync-guide.md](references/sync-guide.md) — 跨编辑器 / 跨机器同步
- [references/harvest.md](references/harvest.md) — 冷启动采集
- [references/host-support.md](references/host-support.md) — 宿主支持与特例

## 许可证

[MIT](LICENSE) © 2026 XueQiang &lt;brokensnow@163.com&gt;

允许商用、修改、再分发与闭源集成；保留版权声明与许可声明即可。防冒名靠商标，不靠许可证。
