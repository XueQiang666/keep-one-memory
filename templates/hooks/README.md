# 收尾钩子模板（可选）

`kom capture` 只做一件事：把「今天动过什么」落成证据，等你想起来补日志时不用回忆。
它**不生成日志内容**、不写共享记忆层、不改 MEMVER；证据在 `.keep-memory/local/pending/<日期>.json`，
`kom capture --drop` 可随时删掉。

这三个文件**不会**被 `kom init` 自动安装——写编辑器配置是 `kom wire` 的职责，钩子属于个人工作流，
由你决定装不装。

| 文件 | 用途 | 安装位置 |
|---|---|---|
| `claude-code-session-end.json` | Claude Code 会话结束时跑 `kom capture --entry=claude-code --hook` | 合并进 `~/.claude/settings.json`（或项目 `.claude/settings.json`） |
| `git-post-commit.sh` | 每次提交后跑 `kom capture` | `<仓库>/.git/hooks/post-commit` |

## 安装步骤

1. 把模板里的 `<skill目录>` 换成 keep-one-memory 技能目录的绝对路径（不含末尾斜杠）。
2. Claude Code：把 JSON 里的 `hooks` 段合并进 settings，已有 `SessionEnd` 时追加，不要整段覆盖。
3. git：`cp git-post-commit.sh .git/hooks/post-commit && chmod +x .git/hooks/post-commit`。
   已有 `post-commit` 时，把 `node ... capture` 那段追加进去即可；找不到 node 或 capture 失败会写 stderr，但不会阻断提交。
4. 验证：随便改一个 `.keep-memory/` 下的文件，跑一次会话结束 / 提交，然后 `ls .keep-memory/local/pending/`。

## Windows 说明

- Git for Windows 自带 `sh`，`.git/hooks/post-commit` 按上面方式直接可用（无需改后缀）。
- 路径含空格时务必保留引号（模板里已带）。
- 不要用 PowerShell 的 `&` 调用方式写进钩子文件——git 用 `sh` 执行，语法不兼容。

## 与 `kom wrapup` 的关系

`kom recall` 在「有待补证据 + 没有今日日志 + 未消音」时会给一行提示，出口是
`kom log "<摘要>" --focus "<下一步>"` 或 `kom capture --drop`。
消音沿用既有的 `kom status --wrapup-ok`（3 天）。
