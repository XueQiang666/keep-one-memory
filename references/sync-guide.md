# 跨编辑器 / 跨机器同步指南

核心思路：**记忆是普通 Markdown 文件，同步交给文件系统已有的手段**，skill 本身不做网络同步。

## 项目层：随 git 走（默认，零配置）

`.keep-memory/` 在项目仓库内，`git add` 提交即同步到任何 clone 该仓库的机器与编辑器。

建议：

- 记忆属于团队可共享的项目知识（术语、决策、约定），正常提交。
- 纯个人视角的在途笔记与 harvest 候选区放 `.keep-memory/local/`；`kom init` 已自动把
  `.keep-memory/local/`、`.kom-writer.json`（并行检测写者登记）、`batches/.current`（批次指针）
  与原子写残留通配 `.*.tmp-*` 写进项目 `.gitignore`。open-loops 仍建议提交（接力上下文通常无害）。
  `.current` 不随 git 走的代价：clone / 换机后批次指针天然缺失——在途批次靠文件头
  「状态：进行中」自动认领（多个时 `kom batch adopt` 人工指定），见 batch-mode.md「跨机器接力」。
- 若仓库是公司资产，注意 decisions / log 中不要写敏感商业信息。

### 换机收尾三件事（在机器 A 结束、要去机器 B 接力时）

git 带不走**未提交**的东西，而 WIP 恰恰由未提交部分组成。收尾时按顺序做三件事：

1. **记忆推走**：记忆文件单独小提交并 push（`git add .keep-memory && git commit -m "chore(memory): 水位→W9"`）。
   最鲜的接力棒困死在机器 A 的磁盘上 = 机器 B 拿到的是旧棒。
2. **代码 WIP 落远程或声明**：能推 wip/feature 分支就推（`现场：origin/feat-s12 @ a1b2c3，wip 已推`）；
   推不了就在接力棒「备注 / 现场状态」写明 `现场：未提交改动仅在 <机 A>，本机勿动代码`。
3. **补现场指针**：接力棒备注里的现场描述必须是**机器无关的锚**（分支 + commit + 未提交去向），
   不写"本机工作区"——机器 B 的 SCENE 永远看不见机器 A 的工作区。

对应的另一头（机器 B 开场）：`kom recall` 的 SCENE 若干净但接力棒有现场声明，
**现场干净 ≠ 没有在途工作**，先 fetch / 等同步，勿重做（判读细节见 recall-protocol.md 步骤 4）。

### 分支并发：worktree 一分支一工作区，多机各领一分支

两个场景都支持：本机多分支并发用 `git worktree`（一分支一工作区，各自有自己的 `.keep-memory/`
与机械状态点文件，天然互不踩）；多机并发各自领一个分支（沿用上面「换机收尾三件事」，
声明里带分支+commit 锚）。原则一句话：**状态按分支分轨，知识按仓库合流**。

- **单工作区只串行切分支**：切之前记忆层先小提交——未提交的记忆改动会跟着 checkout 漂进
  新分支，污染那边的棒；已提交的记忆随分支各走各的，切过去看不见是预期行为。
- **真并发走 worktree**：`git worktree add ../repo-featx feat-x`，每个工作区跑一次 `kom init`
  （登记册按名字+路径并列登记，互不覆盖）。recall 以 `SIBLING` 行列出其他工作区的
  **分支 / 焦点 / MEMVER / 最后修改**（只读，两条记忆轨互不写入）；另一工作区 10 分钟内
  写过焦点时另给「跨工作区在场」提示（登记中心在全局层 `run/<repoId>.json`，仓库身份按
  git common dir 归一）。这是可见性不是锁：分工靠 SIBLING 差异对齐 + 人对人确认。
- **合并对账**：`log/*.md` 已由 init 写进 `<记忆目录>/.gitattributes`（`merge=union`，随仓库
  提交后生效）——追加型日志机械保双方行，行序交错由 agent 合并后顺手理平；`open-loops.md`
  （状态）冲突时**择新**：旧焦点已被新工作取代，取更新一方，对侧的完成结论并进当日 log；
  decisions / glossary / conventions（知识）冲突时 AI 起草 union、用户拍板
  （先例：novel-scribax 2026-09-23 跨机器合流）。
- **批次随分支走**：批次卡在各自工作区的 `batches/`，合并后 `kom drift` 对账半空卡；
  `.current` 指针本就不入 git，认领机制见 batch-mode.md「跨机器接力」。
- **全局层共享**：所有工作区/机器写同一个 KOM_HOME——`kom pref` 默认进入本地待审队列，
  本人在交互终端批准后才追加，写频数周级，维持「冲突副本人工合并」纪律，不加指纹协议。
- **登记册口径**：projects.md 按名字+路径并列登记（同一逻辑项目的多个 worktree 是多行，
  以路径列区分；云盘共享 KOM_HOME 时另一台机器的行也并存，识别以「名字+remote」为准）。
  remote 登记与检索展示必须移除 URL userinfo；存量凭据用 `kom doctor --fix-credentials` 脱敏，
  并轮换已暴露 token 或改用 credential helper。退册（`kom forget`）仍按名字整体退——worktree 并列行一并退掉。

## 全局层：三选一

### 方案 A：云盘目录（最简单，推荐单机多编辑器）

1. 在 OneDrive / iCloud Drive / 坚果云 / Syncthing 同步目录中建 `keep-one-memory/` 文件夹。
2. 设置环境变量指向它：
   - Windows（PowerShell，永久）：
     `[Environment]::SetEnvironmentVariable("KOM_HOME", "D:\OneDrive\keep-one-memory", "User")`
   - macOS / Linux：在 `~/.zshrc` 或 `~/.bashrc` 加
     `export KOM_HOME="$HOME/Library/CloudStorage/keep-one-memory"`
3. 运行 `kom init --global`，脚本会在 `KOM_HOME` 脚手架。
4. 每台机器都指向同一云盘路径即可；不支持链接目录的同步盘直接用真实目录，不要用符号链接。

### 方案 B：私有 git 仓库（推荐多机器、想要版本历史）

```bash
git init ~/.keep-one-memory && cd ~/.keep-one-memory
git remote add origin <你的私有仓库地址>
kom init --global        # 若目录为空先脚手架
printf 'local/\nrun/\n.*.tmp-*\n' > .gitignore   # 必做：全局层不会自动生成 ignore
git add . && git commit -m "init global memory" && git push -u origin main
```

**先建 `.gitignore` 再 `git add .`**：全局层不像项目层那样由 `kom init` / `kom wire` 自动写排除行
（项目层的 `ensureLocalIgnored` 只管仓库根），漏了这一步会把 `local/`（个人待审偏好、hook 与控制台
备份、判噪与压测账本）和 `run/`（跨工作区登记，含他机 pid / host）整片提交进历史。

换机器时 clone 到同一位置（或任意位置后设 `KOM_HOME` 指向它）。
FLUSH 提醒中可提示用户提交推送；可配一个定时任务/poller 自动 commit，本文不强制。
换机前后各跑一次 `kom sync`（只读）：它会报未提交 / 领先落后（不 fetch）、已入库的个人层、
`.gitignore` 是否覆盖，以及云盘冲突副本。

### 方案 C：裸目录 + 手动拷贝（临时 / 高安全环境）

不联网的机器用 U 盘或手动导出：复制整个 `~/.keep-one-memory/` 目录即可，无任何状态依赖。

## 多编辑器协作注意事项

- **格式中立**：只用 Markdown 标题、表格、列表、checkbox；不使用任何编辑器私有的标签、frontmatter 方言或数据库。
- **路径可移植**：projects.md 中记录的项目路径在不同机器可能不同，比对时以"项目名 + 仓库 remote URL"辅助识别，不要只认绝对路径。
- **同时写入冲突**：云盘/多端同时写同一文件可能产生冲突副本。纪律：每个停顿点写完即停手；
  发现冲突副本（如 `profile (副本).md`）时，由 agent 读取两边、人工确认后合并，保留日期新的条目。
  `kom sync` 会机械扫出这些副本（序号 / 中文「副本」/ Dropbox / Syncthing / `.conflict` 五种命名，
  配对原文件存在才判阻断），但**只报不合并**——合并是语义判断。
  注意这层**刻意不做**项目层那样的 MEMVER/CAS 保护——全局层写入口只有 `kom pref`（待审队列 + 交互批准 + 同文查重），
  写入频率低（偏好数周才变一次），冲突副本人工合并的代价可接受，不值得为它维护指纹协议。
  但全局层有**停滞提醒**兜新鲜度：三份内容文件 14 天没进新条目，recall/status 各提醒一次（写入自灭）。
  项目层的 MEMVER 也**不是互斥锁**：写前校验（缺省 last-read 对账，显式 `--if-ver` 优先）
  是乐观校验（检查与写入之间存在毫秒级窗口），它拦的是分钟级的并行会话与中途插入的改动，
  不拦毫秒级的同时写入；presence 并行提示是第二道兜底。
- **编辑器 A 正在用、B 也打开了**：记忆文件是给 AI 读的输入，不要求独占锁；
  以最后写入为准，重要结论当天落盘即可。

## 首次配置检查清单（agent 在 init 后引导）

1. 全局目录位置确认：默认 `~/.keep-one-memory/`，还是云盘路径（设 `KOM_HOME`）？
2. 指针已写进各编辑器指令文件：`kom wire`（init --global 会自动执行）；
   之后每装一个新编辑器、改一次 `KOM_HOME`、换一台机器，都要重跑一次——
   指针里写的是本机绝对路径，各机器各自 wire 即可。
   探测表默认覆盖 Claude Code / Codex / ZCode / Gemini CLI / opencode / QwenWork CN，
   判据是**配置目录存在**（入口指令文件缺失会自动创建）；
   其他编辑器在 `KOM_HOME/editors.json` 自定义：
   `{ "entries": [{ "name": "Cursor", "file": ".cursor/AGENTS.md", "dir": ".cursor" }] }`
   （file/dir 相对路径相对用户主目录解析，与内置入口按路径去重）。
3. 是否多机器使用？是 → 推荐方案 B。
4. 当前项目 `.keep-memory/` 是否随仓库提交？检查 `.gitignore` 没有误伤；
   仓库 `AGENTS.md` 的入口指针由 `kom init` 维护。
5. 在另一台机器/编辑器里打开同一项目，跑 `kom status` 验证两层都能读到。
