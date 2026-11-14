# keep-one-memory · 记忆索引

> 本文件是新编辑器/新会话认识本项目的入口：打开即可信，过时立即改。
> 初始化日期：2026-11-15

## 一句话定位

跨编辑器/跨会话统一记忆技能（kom）：零依赖 Node 脚本 + Markdown 记忆文件，让任何代码编辑器里的 AI 助手共享同一份记忆，不依赖 MCP / 向量库 / 数据库。

## 技术栈

- 语言 / 运行时：Node.js ≥ 18（ESM，零 npm 依赖，package.json 仅作脚本入口与自测）
- 框架 / 关键依赖：无；全部能力在 `scripts/kom.mjs` 及 `scripts/lib/` 各模块
- 数据 / 基础设施：全局层 `~/.keep-one-memory/`（KOM_HOME 可改），项目层 `<项目根>/.keep-memory/`，随 git 分发

## 模块地图

| 路径 | 职责 | 备注 |
|---|---|---|
| `scripts/kom.mjs` | 全部命令入口（init / recall / search / pref / log / focus / batch / release / drift / harvest / doctor …） | 子命令拆在 lib/ |
| `scripts/lib/` | 各命令与机制实现（memory / search / lock / git / batch / harvest / doctor …） | 每文件一职责 |
| `scripts/selftest.mjs` 等 | 自测体系（groups-a~e 分组 + harness） | `npm test`，含四进程并发回归 |
| `SKILL.md` | 技能指令与版本更新日志（frontmatter version 为唯一版本源） | 改技能必升 patch |
| `references/` | 按需加载的规则文档（capture / recall / hygiene / architecture …） | SKILL.md 底部有加载时机表 |
| `templates/` | init 时复制到目标位置的记忆模板 | 在副本上写，不改模板 |
| `docs/plan/` | 排期与选型复议文档 | 见下方导航 |

## 常用命令

```bash
# 语法检查
npm run check
# 自测全量（含串行/四进程模式）
npm test
npm run test:serial
# 部署体检
npm run doctor
# 日常记忆读写（见 SKILL.md 脚本节与 command-reference）
node scripts/kom.mjs recall
node scripts/kom.mjs log "<摘要>" --focus "<焦点>"
```

## 记忆导航

- [glossary.md](glossary.md) — 项目专有名词 / 黑话
- [decisions.md](decisions.md) — 历史决策（为什么这么做）
- [conventions.md](conventions.md) — 本项目必须遵守的约定
- [open-loops.md](open-loops.md) — 在途事项与下一步（**恢复上下文先看它**）
- [log/](log/) — 每日轨迹摘要

## 排期与选型文档

- [docs/plan/2026-11-12-memory-retrieval-roadmap.md](../docs/plan/2026-11-12-memory-retrieval-roadmap.md) — 检索与任务上下文排期（P0 已完成，P1 未启动）
- [docs/plan/2026-11-15-memory-vision-vs-infra-review.md](../docs/plan/2026-11-15-memory-vision-vs-infra-review.md) — MCP/向量/sqlite 选型复议：维持不引入 + 重开条件 + 前置轻量项（漏检账本 → glossary 查询扩展 → kom reflect）
