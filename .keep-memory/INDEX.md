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

| 路径 | 职责 |
|---|---|
| `scripts/kom.mjs` + `scripts/lib/` | 命令入口 + 各机制实现（每文件一职责） |
| `scripts/lib/reflect-read.mjs`、`reflect-read-extra.mjs` / `reflect.mjs` | 反思只读面（组 117 守护）/ 命令 facade（互斥路由与兼容导出） |
| `scripts/lib/reflect-project.mjs` / `reflect-eval.mjs` / `reflect-governance.mjs` | 项目扫描与 apply / eval+replay 质量度量 / 判噪学习与全局治理 |
| `scripts/lib/memory.mjs` / `memory-stats.mjs` / `loops.mjs` / `loops-rotate.mjs` | MEMVER·last-read·写者登记 / 体积统计 / 接力棒写侧 / 写入时机械转存 |
| `scripts/lib/pairwise.mjs` / `timeliness.mjs`、`cross.mjs`、`global-tidy.mjs` | 两两相似度内核（bench --pairwise）/ 全局时效·跨项目提名·全局瘦身 |
| `scripts/lib/hits.mjs`、`misses.mjs`、`engine.mjs` | 三本观测账：显式命中 / 漏检自动起账 / 引擎消费（local/ 不入库，判冷并入） |
| `scripts/lib/team.mjs` / `sync.mjs` | 团队最小面（冲突块 / owners / 协作卫生，只读不自动合并）/ 全局层同步体检（只读） |
| `scripts/selftest.mjs`、`scripts/selftest-harness.mjs`、`scripts/selftest-groups.mjs` / `scripts/selftests/` | 自测入口、夹具与注册表 / 分组用例（npm test 多 worker；开发仓专用，不随安装包） |
| `SKILL.md` / `SKILL.en.md` / `CHANGELOG.md` | 技能指令（frontmatter `metadata.version` 唯一版本源，中英同构）/ 逐版本历史 |
| `action.yml`、`templates/`、`references/`、`docs/agents/` | composite action / init 记忆模板 / 按需加载规则文档 / 仓库 issue 与领域约定 |
| `scripts/lib/deliverable.mjs`、`scripts/export-release.mjs`、`docs/release/` | 交付物白名单（`DEV_ONLY_PREFIXES` 排除开发设施，组 195 守护）/ 导出纯 SKILL 发布目录 / 发布流程文档与发布仓 CI 模板 |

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

[decisions.md](decisions.md) 27 条，按主题搜比通读快：`kom search 冷记忆 CR-12`（判冷口径）· `kom search MCP 重开条件`（为何不接）· `kom search P6 出局`（A 为何不做）· `kom search searchStrict`（度量口径）· `kom search 自动起账`（漏检账本）。

## 排期与选型文档

历史细节与「已落地到哪一版」看 [CHANGELOG.md](../CHANGELOG.md)；这里只留导航与结论。

- [检索与任务上下文排期](../docs/plan/2026-11-12-memory-retrieval-roadmap.md) — P0 完成，P1 未启动
- [选型复议：MCP/向量/sqlite](../docs/plan/2026-11-15-memory-vision-vs-infra-review.md) — 维持不引入 + 重开条件
- [全局记忆与自我反思进化](../docs/plan/2026-11-15-global-memory-self-improvement.md) / [设计层缺陷分析](../docs/plan/2026-11-15-design-gap-analysis.md) / [自我反省能力评审](../docs/plan/2026-11-15-self-reflection-capability-review.md) — 缺口、升级方向、M0–M10（§13 拍板）
- [召回质量设计](../docs/plan/2026-11-18-recall-quality-design.md) — 别名纪律 + 零命中降级；向量重开判据 §二
- [会话交接摘要设计](../docs/plan/2026-11-18-session-handoff-design.md) — 设计态，阶段 0 零代码
- [MCP 外接插件复议](../docs/plan/2026-11-20-mcp-integration-recheck.md) — 维持不接；C1 作废改 M1/M2
- [方案 A 前置清单](../docs/plan/2026-11-20-option-a-preconditions.md) — A 已 P6 出局；P5/P7 收口、P1 起账已通，重开冻结
- [P6 候选膨胀](../docs/plan/2026-11-21-p6-candidate-bloat-report.md) / [P7 严格通道](../docs/plan/2026-11-21-p7-strict-and-channel.md) / [P5 扩展耦合](../docs/plan/2026-11-21-p5-glossary-expansion-coupling.md) — A 出局证据 + 度量口径 + 耦合方案
- 已收口排期与审计：[深度审计](../.scratch/archive/2026-11-15-00-deep-audit.md) · [运行时可信度修复排期](../.scratch/archive/2026-11-24-00-runtime-trust-remediation-backlog.md) · [0.0.84 复审缺陷修复排期](../.scratch/archive/2026-11-26-00-review-remediation-backlog.md) · [0.0.92 实际使用缺陷修复排期](../.scratch/archive/2026-11-27-00-kom-defect-remediation.md) · [过度设计整改排期](../docs/plan/2026-12-13-overdesign-remediation-roadmap.md) — 均已收口，细节见各归档原文/排期文档；历史见 CHANGELOG
