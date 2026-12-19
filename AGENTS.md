# AGENTS.md

<!-- kom:auto-created -->

<!-- keep-one-memory:start -->
<!-- 由 kom wire / kom init 自动维护，请勿在此块内手写内容 -->
- 项目记忆（开工先读）：`.keep-memory/INDEX.md`（定位 / 常用命令 / 术语）与 `.keep-memory/open-loops.md`（进度接力棒，接着上次干）。
- 涉及代码风格或架构取舍时先检索，再按需读对应条目（`.keep-memory/conventions.md` / `.keep-memory/decisions.md`）。
- 收尾要写（任务完成 / 会话将结束）：`kom log "<摘要>" --focus "<下一步>"`（或 `kom focus "<焦点>"`）更新 `.keep-memory/open-loops.md` 与当日 `.keep-memory/log/`；检索用 `kom search`，脚本路径见本机全局指令块。
<!-- keep-one-memory:end -->

## 版本与升级规则

> 2026-12-19 起从 `SKILL.md` 迁到本文件：这是本仓库的开发与发版约定，不随技能发布。

- 以 `SKILL.md` frontmatter 的 `metadata.version` 为唯一版本来源（= 最近一次已发布版本），格式 `MAJOR.MINOR.PATCH`；**未经用户明确许可，不许升版本**（包括 patch）。
- 改动本技能的指令、脚本、参考或模板时**不升版本**：同批把每条改动写进仓库根 `CHANGELOG.md` 的 `## [未发布]` 段，按 Keep a Changelog 分 `### 新增` / `### 变更` / `### 修复` 三类，顺序固定 新增 → 变更 → 修复。日常读写记忆不进 CHANGELOG。
- 发版（经用户许可）时才把 `[未发布]` 并入新的版本段 `## x.y.z — YYYY-MM-DD`（倒序在上），同步改 `package.json` 与 `SKILL.en.md` 的版本号，并追加质量闸记分。
- 已发布版本段只读，不再回改；要更正写进 `[未发布]` 的新条目。
- `SKILL.md` 每次加载都进模型上下文，只留版本号与指针；历史与交付细节只进 `CHANGELOG.md`。
- 版本号、`CHANGELOG.md` 与技能变更放在同一次 Git 提交中；用户要求提交时才提交，不自行提交或推送。

## 代理技能

### 问题跟踪器

新 issue/spec 使用 `.scratch/<feature>/` 本地 Markdown；历史排期统一归档在 `.scratch/archive/`，全仓只保留这一套 issue 规范。详见 `docs/agents/issue-tracker.md`。

### 分诊标签

使用五个默认角色：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。详见 `docs/agents/triage-labels.md`。

### 领域文档

采用单上下文布局；现有术语与决策先读 `.keep-memory/glossary.md`、`.keep-memory/decisions.md`，`CONTEXT.md` 与 `docs/adr/` 按需惰性创建。详见 `docs/agents/domain.md`。
