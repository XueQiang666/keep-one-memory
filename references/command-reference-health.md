# 命令参考：同步体检与团队（sync / doctor / merge / owners）

## 全局层同步体检（sync）

| 命令 | 说明 |
|---|---|
| `sync [--json]` | 全局层（`KOM_HOME`）同步体检，**只读**：不 pull / push / commit / 合并，也不写 `.gitignore`、不调 `noteVer`、不取锁——跑完项目层 MEMVER 与 last-read 指纹不变，`KOM_READ_ONLY=1` 放行。**git 面**：先探 `git --version`（git 不可用与「不是仓库」分开报，方向不同）；全局层落在父仓库里时 git 面不适用，只做文件系统面并说明；未提交改动按「记忆内容 / 个人层与本机状态」分两堆；领先落后取 `rev-list --left-right --count @{u}...HEAD`，**不 fetch**——落后数只反映上次 fetch，无上游如实说明；已入库的 `local/` / `run/` / `.*.tmp-*` 报阻断（历史里会带他机 pid / host 与个人待审内容）；`.gitignore` 覆盖用 `git check-ignore --no-index` 实问，不读文本猜。**云盘面**：扫冲突副本命名（`name (1).md`、`name (副本).md`、`name - 副本.md`、Dropbox `conflicted copy`、Syncthing `.sync-conflict-…`、`name.conflict.md`），**配对原文件存在才升级为阻断**——用户真名文件带括号时不误报；`local/` 下的副本只提示。**退出码**：存在阻断项（已入库的个人层、已配对的冲突副本）退出 1；未提交 / 未推 / 落后 / 缺 ignore 只是建议，退出 0——那是常态在途状态，判失败会让人不敢跑。`--json` 与 `merge` 同构（`home` / `mode` / `git` / `cloud` / `issues` / `summary`），阻断时同样置退出码 1 |

全局层刻意不做 MEMVER / 指纹协议（写频数周级，见 [sync-guide.md](sync-guide.md)），所以这里只报告、不设协议；
冲突副本的合并是语义判断，交给人。


## 体检与团队（doctor / merge / owners）

| 命令 | 说明 |
|---|---|
| `doctor` | 部署与健康体检：skill 拷贝新鲜度（注册目录与「发现了但未注册」的目录走同一套判据；junction 悬空按 `realpath` 判并报红——`accessSync` 对悬空返回成功，看不出坏）；从开发仓入口运行时另比对稳定副本版本，稳定副本落后即列为问题并指明两边版本（同版本或更高不报）；原生读通用根的宿主若宿主根链接与通用根指向同一本体，报「冗余技能链接」并给修复命令 `kom install --repair --yes`（默认只预演，不自动删，确认后才移除链接）、指针块版本与脚本路径（与运行时本体 realpath 比对，指向旧副本即报）、旧候选区、gitignore、项目层 Markdown 内联链接死链（外链/纯锚点/围栏内不查，不联网；死链计入体检失败退出码 1）、记忆文件里的未裁决冲突块（`<<<<<<<` 仍在 = fork 没合完，`search` 会跳过冲突段、不计入命中；与 `status` 同一判据同一文案骨架——两处各写一套正则，同一份记忆会给出两种结论）。全局登记册 remote 凭据扫描只列项目名与行号，不回显 token；命中时给脱敏修复与 token 轮换指引。登记册卫生按路径现场派生：路径缺失的行（测试残留 / 已删目录）报「N 行路径缺失（其中 M 条是临时目录残留）」并逐行点名，给 `kom forget --path <该行路径>` 出口；路径全在时报「N 行路径均存在」——只报告不改写，删哪一行是人的决定。读侧通电状态分三态：**从未记账**（`readTs`＝0，确认没跑过开场读）只在「真在用」（`log/` 或 `batches/` 有 `.md`、接力棒有真焦点、或决策有真条目）时提示——刚 init 的空脚手架不念，免得对还没开始记东西的人念安装指南；**记账过期**（`readTs` 超 `HOOK_STALE_DAYS`＝7 天）才报「可能未装或被忽略」；**状态未知**（旧档最后一次事件不是开场读，`readTs`＝`null`）不做指控，只给一条「如未装 hook，可 kom hook install」的出口提示。读侧活跃度只认 `readTs`，且只有 `recall` / `boot` 刷新它——写命令刷新整份 lastver、场中途的 `memver` / `search` 都不会掩盖断电信号。三态都只提示、不进退出码。项目层另展示观测账健康与各已安装宿主的运行回执。全局登记册技术栈体检（只提示、不进退出码）：数据行列数异常（应为 7 列：项目 / 路径 / remote / 记忆目录 / 定位 / 最近活跃 / 技术栈）、7 列行技术栈为空（提示在 INDEX.md「## 技术栈」补 `- 栈标签：`）、INDEX 显式栈标签与登记册技术栈不一致报漂移（重跑 `kom init` 刷新）。健康问题只给修复指引，不改变 `doctor` 退出码 |
| `doctor --fix [--yes]` | 按白名单修复部署：只执行 `repair`（技能安装点收敛）与 `wire`（指针）两项，不做别的写入。**默认只预演不动盘**（与 `install --repair` 同口径），`--yes` 才落盘；`KOM_READ_ONLY=1` 拒收。与 `install --repair` 的差别只有入口：`--fix` 的目标恒为当前运行这份本体，`install --repair` 可用 `--target` 指定另一份安装源 |
| `doctor --fix-credentials` | 脱敏全局 `projects.md` 存量 remote：HTTP(S) / SSH URL 移除 userinfo 与 query，scp 形态移除 userinfo，本地路径保持原样；在全局锁内严格读取并原子写回。只报处理行数，不回显原文；同时提示轮换已暴露 token 或改用 git credential helper。`KOM_READ_ONLY=1` 拒收 |
| `doctor --hooks` | 宿主开场矩阵（只读）：按 `HOOK_TARGETS` 逐个列出「配置 / 回执 / 近 20 场项目层命中 / 结论」。回执只证明 hook 进程跑过，命中看 `run/boot.jsonl` 的 `hit` 字段——WorkBuddy AI 实测有回执、项目层 0 命中（宿主没给 cwd），只看回执会误判成正常。账本按 `budget.bootLogKB`（默认 2MB）+ `budget.bootLogKeepDays`（默认 90 天）双剪；`KOM_READ_ONLY=1` 的宿主按「只读，不写证据」呈现；配置了无 `SessionEnd` 宿主（Trae / Trae CN / DSH 等）时点名「无 SessionEnd 宿主：… —— 散场取证不可用 → 收尾手动 kom capture」，没有此类宿主时零输出 |
| `doctor --team` | 团队协作卫生（只读）：① `local/` 下是否有文件被 git 跟踪（个人层只属于本机，入库会把判噪表 / 指标 / 压测账本带进历史）；② `.kom-writer.json` / `.kom-lastver.json` / `batches/.current` 是否入库（含 pid / 主机 / 分支，换机即误报并行写）；③ 记忆层核心文件是否入库（一层都没入库 = 团队看不到）；④ `local/` 未被 git 忽略时给建议（用 `git check-ignore --no-index` 直接问 git，不猜 `.gitignore` 文本）；⑤ 记忆层是否还有冲突标记（指向 `kom merge`）；⑥ `owners.md` 是否可解析、是否覆盖核心文件。有阻断项退出 1 |
| `merge [--json]` | 记忆层冲突报告（**只读，不自动合并，不写任何文件**）：扫描记忆层根目录全部 `.md`，按 `<<<<<<< / ||||||| / ======= / >>>>>>>` 解析冲突块（支持 diff3，未闭合块也报）。逐块判定：**并列新增**（两侧各自新增 → 可叠加）/ **同键改写**（字面相似度 ≥0.55 → 人工选定）/ **条目重叠**（两侧含相同条目）/ **我方删除 / 对方删除** / **两侧一致**。报告带行号、ours/theirs 摘要与 `owners.md` 归属；有冲突退出 1，`--json` 给机器可读结构 |
| `owners.md`（记忆层文件） | 团队归属声明（可选，不进开场加载）：表格 `\| 路径 glob \| owner \|` 或列表 `- glob → @owner`；glob 相对仓库根，支持 `*` / `**` / `?`。`kom merge` 报告与 `kom doctor --team` 读取；写错（表格行没有 `@`）会被体检点名 |
