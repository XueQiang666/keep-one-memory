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
| `scripts/kom.mjs` | 全部命令入口（init / recall / search / log / focus / batch / doctor …） | 子命令拆在 lib/ |
| `scripts/lib/` | 各命令与机制实现（memory / search / lock / git / batch / wire / install / doctor …） | 每文件一职责 |
| `scripts/lib/reflect-read.mjs`、`reflect-read-extra.mjs` | reflect 只读面（提醒 / 漏检 / 评测） | 不写文件、不取锁（组 117 守护） |
| `scripts/lib/reflect.mjs` | 确定性反思写侧：`--apply` / `--dismiss` / `--eval` / `--global` | 不调用模型 |
| `scripts/lib/pairwise.mjs` | 两两相似度内核（跨项目聚类 / 全局并条候选） | `bench --pairwise` 压测这两处 O(n²) |
| `scripts/lib/timeliness.mjs`、`cross.mjs`、`global-tidy.mjs` | 全局层时效标记 / 跨项目 2-gram 提名 / 全局瘦身 | 只读或只搬不删 |
| `scripts/lib/hits.mjs` | 命中反馈：`hit:` 记账、命中统计、冷记忆 | local/ 不入库 |
| `scripts/lib/team.mjs` | 团队最小面：冲突块解析、owners 声明、协作卫生 | 只读，不自动合并 |
| `scripts/selftest.mjs` 等 | 自测体系（groups-a~u 分组 + harness） | `npm test`，多 worker 并行 |
| `SKILL.md` / `SKILL.en.md` | 技能指令与版本规则（frontmatter version 为唯一版本源） | 中英同版本、同结构 |
| `CHANGELOG.md` | 逐版本变更（最新在上） | 只有它记历史 |
| `action.yml`、`templates/` | composite action（只读命令白名单）/ init 复制到目标的记忆模板 | 模板在 `templates/github/`、`templates/project/` |
| `references/` | 按需加载的规则文档（capture / recall / hygiene / architecture …） | SKILL.md 底部有加载时机表 |

## 常用命令

```bash
npm run check      # 语法检查
npm test           # 自测全量（含串行/四进程模式）
npm run doctor     # 部署体检

node scripts/kom.mjs recall                          # 开场读记忆
node scripts/kom.mjs log "<摘要>" --focus "<焦点>"    # 收尾落盘
node scripts/kom.mjs status [--cross]                # 健康度 / 时效 / 冷记忆 / 跨项目候选
node scripts/kom.mjs reflect [--apply|--eval|--global]  # 反思候选与质量度量
node scripts/kom.mjs tidy [--global]                 # 机械瘦身（只搬不删）
```

## 记忆导航

- [glossary.md](glossary.md) — 项目专有名词 / 黑话
- [decisions.md](decisions.md) — 历史决策（为什么这么做）
- [conventions.md](conventions.md) — 本项目必须遵守的约定
- [open-loops.md](open-loops.md) — 在途事项与下一步（**恢复上下文先看它**）
- [log/](log/) — 每日轨迹摘要

### 按问题找决策

[decisions.md](decisions.md) 13 条，按主题搜比通读快：`kom search 冷记忆 CR-12`（判冷口径）· `kom search MCP 重开条件`（为何不接）· `kom search 指令文件 入口`（各编辑器入口）· `kom search 钩子 TOML`（hook 宿主）。

## 排期与选型文档

历史细节与「已落地到哪一版」看 [CHANGELOG.md](../CHANGELOG.md)；这里只留导航与结论。

- [2026-11-12 检索与任务上下文排期](../docs/plan/2026-11-12-memory-retrieval-roadmap.md) — P0 已完成，P1 未启动
- [2026-11-15 选型复议：MCP/向量/sqlite](../docs/plan/2026-11-15-memory-vision-vs-infra-review.md) — 维持不引入 + 重开条件
- [2026-11-15 全局记忆与自我反思进化](../docs/plan/2026-11-15-global-memory-self-improvement.md) — 9 项缺口与落地
- [2026-11-15 设计层缺陷分析](../docs/plan/2026-11-15-design-gap-analysis.md) — 19 条 + 5 批升级方向
- [2026-11-15 自我反省能力评审](../docs/plan/2026-11-15-self-reflection-capability-review.md) — 判定 L1~L2 之间；六断点 + B1 暴露量门槛；M0–M10 改进（§13 为拍板记录）
- [2026-11-18 召回质量设计](../docs/plan/2026-11-18-recall-quality-design.md) — 写入侧别名纪律 + 检索侧零命中降级；向量重开判据见 §二（卡：`docs/issue/2026-11-18-03-recall-quality-backlog.md`）
- [2026-11-18 会话交接摘要设计](../docs/plan/2026-11-18-session-handoff-design.md) — 设计态，阶段 0 零代码
- [2026-11-20 MCP 外接插件复议](../docs/plan/2026-11-20-mcp-integration-recheck.md) — 维持不接；原 C1 作废改 M1/M2
- [2026-11-20 方案 A 立项前置清单](../docs/plan/2026-11-20-option-a-preconditions.md) — 全局放宽 AND 卡在哪：P0 增量证据为空，暂不立项
- [深度审计（2026-11-15）](../docs/issue/2026-11-15-00-deep-audit.md) — 已收口，遗留 0 项
