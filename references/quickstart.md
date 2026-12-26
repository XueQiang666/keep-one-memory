# 首次走查（quickstart）

从安装到第一次 `search` 验证，走通一轮完整使用。全程只读/可逆，所有命令都可直接照抄；文中的 `<skill目录>` 指安装后的技能根（`npx` 安装为 `~/.agents/skills/keep-one-memory`）。

## 1. 安装

```bash
npx -y github:XueQiang666/keep-one-memory#v0.1.12
```

- 预期输出要点：把运行时交付物自举到 `~/.agents/skills/keep-one-memory`，再执行 `install --link --hook`；首装交互终端会自动拉起本地控制台（Ctrl+C 停止）。
- 已手工安装（本地克隆 / `npx skills add`）则改跑一次 `node <skill目录>/scripts/kom.mjs setup` 补齐全局层、指针与钩子。
- 多数宿主启动时快照钩子，装完重启编辑器。

## 2. 初始化全局层

```bash
node <skill目录>/scripts/kom.mjs init --global
```

- 预期输出要点：全局层位于 `~/.keep-one-memory/`（profile / coding-style / toolchain / projects），并向已安装编辑器的用户级指令文件写入指针块；已有内容不覆盖，重复执行幂等。
- 打开 `kom recall --verbose` 或 `kom status` 可见全局层路径与入口。

## 3. 初始化项目层

```bash
cd <你的项目根>
node <skill目录>/scripts/kom.mjs init
```

- 预期输出要点：创建 `.keep-memory/`（INDEX / glossary / decisions / conventions / open-loops / log 等模板），把项目指针写进仓库 `AGENTS.md` 并登记到全局 `projects.md`；已有记忆层沿用不覆盖。
- 项目里出现 `AGENTS.md` 中的 keep-one-memory 标记块后，其他编辑器的会话也会先读项目记忆。

## 4. 开场恢复

```bash
node <skill目录>/scripts/kom.mjs recall
```

- 预期输出要点：`GLOBAL` / `NAV` / `PROJECT` / `LOG` 清单、`SCENE`（分支 / 未提交 / 最后提交）、`MEMVER <指纹>`、`INJECT  实际载荷`；超线时另有一行 `# 治理：… → kom tidy --dry-run`，有反思到期时默认可见 `# 待反思：…`。
- 按清单读必读集（全局偏好、INDEX、接力棒、当日日志），然后用三句话开场简报：项目是什么 / 上次进展与下一步 / 已加载哪些偏好。`recall` 不改共享记忆。

## 5. 记一条偏好

```bash
node <skill目录>/scripts/kom.mjs pref "提交信息用中文，正文写清为什么" --sec 沟通与协作 --src "首次走查"
```

- 预期输出要点：返回 12 位待审编号，条目进入全局层 `local/pref-pending.jsonl` 待审队列（`recall` / `status` 会提示待审行）。
- 批准二选一：本人在交互终端运行 `node <skill目录>/scripts/kom.mjs pref --approve <编号>`；或代理向用户复述条目并取得明确确认后，带原话运行 `node <skill目录>/scripts/kom.mjs pref --approve <编号> --confirm "<用户确认原话>"`。批准后条目写入 `~/.keep-one-memory/`，`kom wire` 会把它内联进指针块。
- 项目层决策/约定不走这条队列：直接写进 `.keep-memory/decisions.md` 或 `conventions.md`（有取舍的决定写 decisions）。

## 6. 收尾落盘

```bash
node <skill目录>/scripts/kom.mjs log "完成首次走查：确认开场恢复与偏好落盘可用" --focus "下一步：在真实项目记录第一条决策" --note
```

- 预期输出要点：`已记入 .keep-memory/log/<今天>.md → 结论 / 踩坑`、`已刷新 open-loops 当前焦点 → …（MEMVER <指纹>）`；写入后自动执行机械瘦身，有转出时回显一行 `写入时转存：…`，零变化不输出。
- 检查 `.keep-memory/open-loops.md` 的当前焦点与 `.keep-memory/log/<今天>.md` 的新条目；把 `.keep-memory/` 随项目 git 提交，下次换编辑器或换会话也能接上。

## 7. 验证检索

```bash
node <skill目录>/scripts/kom.mjs search "首次走查"
```

- 预期输出要点：命中刚写入的日志或接力棒，结果行带 `id：<文件>:<条目指纹>` 与来源文件；用 `kom search <关键词>` 按需检索历史决策 / 术语 / 进展，不必通读全部文件。
- 可选体检：`kom status`（≤10 行摘要）、`kom doctor`（部署与指针自检）、`kom tidy --dry-run`（预演机械瘦身，不写盘）。

## 一轮走完后的状态

- 全局层：`~/.keep-one-memory/` 有偏好与项目登记；项目层：`.keep-memory/` 有接力棒与今日日志。
- 下一次会话开场跑 `recall`，按三句话简报接上；收尾再跑 `log --focus`，读写闭环就建立起来了。
