# AGENTS.md

<!-- kom:auto-created -->

<!-- keep-one-memory:start -->
<!-- 由 kom wire / kom init 自动维护，请勿在此块内手写内容 -->
- 项目记忆（开工先读）：`.keep-memory/INDEX.md`（定位 / 常用命令 / 术语）与 `.keep-memory/open-loops.md`（进度接力棒，接着上次干）。
- 本项目约定见 `.keep-memory/conventions.md`；历史决策见 `.keep-memory/decisions.md`。
- 收尾要写（任务完成 / 会话将结束）：`kom log "<摘要>" --focus "<下一步>"`（或 `kom focus "<焦点>"`）更新 `.keep-memory/open-loops.md` 与当日 `.keep-memory/log/`；检索用 `kom search`，脚本路径见本机全局指令块。
<!-- keep-one-memory:end -->

## 代理技能

### 问题跟踪器

新 issue/spec 使用 `.scratch/<feature>/` 本地 Markdown；历史排期统一归档在 `.scratch/archive/`，全仓只保留这一套 issue 规范。详见 `docs/agents/issue-tracker.md`。

### 分诊标签

使用五个默认角色：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。详见 `docs/agents/triage-labels.md`。

### 领域文档

采用单上下文布局；现有术语与决策先读 `.keep-memory/glossary.md`、`.keep-memory/decisions.md`，`CONTEXT.md` 与 `docs/adr/` 按需惰性创建。详见 `docs/agents/domain.md`。
