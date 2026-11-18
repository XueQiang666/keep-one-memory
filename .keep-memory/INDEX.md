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
| `scripts/lib/` | 各命令与机制实现（memory / search / lock / git / batch / wire / install / doctor / team …） | 每文件一职责 |
| `scripts/lib/team.mjs` | 团队最小面：冲突块解析与分类（merge）、owners 声明、协作卫生（doctor --team） | 只读，不自动合并 |
| `owners.md` | 团队归属声明（可选，不进开场加载）：glob → @owner | 模板随 init 创建 |
| `scripts/lib/reflect-read.mjs` | reflect 的只读面：反思提醒 / 漏检账本 / 评测口径（rankOf）；**不写文件、不取锁**（recall 只许依赖它） | 组 117 只读层归属表守护 |
| `scripts/lib/reflect-read-extra.mjs` | reflect 的检测器只读面：重复结论 / 待确认老化 / 缺词（依赖 learned）；improve 与 reflect 共用 | 不写文件、不取锁；组 117 登记依赖面 |
| `scripts/lib/reflect.mjs` | 确定性反思写侧：`--apply` 机械处置、`--dismiss` 判噪、`--eval` 质量度量、`--global` 全局反思 | 不调用模型；纯读导出在 reflect-read / reflect-read-extra |
| `scripts/lib/pairwise.mjs` | 两两相似度内核：跨项目聚类（`pairwiseClusters`）/ 全局并条候选（`pairwisePairs`） | 纯计算；`bench --pairwise` 直接压测这两处 O(n²) |
| `scripts/lib/timeliness.mjs` | 全局条目标记统计：`[待验证]` 超期 / `[已过期]` 悬空 / `[已验证]` | 只读 |
| `scripts/lib/cross.mjs` | 跨项目模式发现：2-gram 聚类，≥2 项目提名 | 只提名不提升 |
| `scripts/lib/global-tidy.mjs` | 全局层瘦身：废弃轮转 / 12KB 软预算 / 并条候选 | 只搬不删 |
| `scripts/lib/hits.mjs` | 记忆命中反馈：log 的 `hit:` 记账、命中统计、冷记忆 | local/ 不入库 |
| `scripts/lib/text-sim.mjs` | 字面相似度：2-gram + Jaccard | cross / global-tidy 共用 |
| `scripts/selftest.mjs` 等 | 自测体系（groups-a~n 分组 + harness） | `npm test`，含多 worker 并行回归 |
| `SKILL.md` | 技能指令与版本规则（frontmatter version 为唯一版本源） | 改技能必升 patch |
| `SKILL.en.md` | 英文技能入口（与 SKILL.md 同版本、同结构） | 组 104 守卫 |
| `CHANGELOG.md` | 逐版本变更（最新在上，组 102 守卫三处版本一致） | 只有它记历史 |
| `action.yml` | 可复用 composite action（只读命令白名单） | 模板在 `templates/github/` |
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
# 记忆健康与进化
node scripts/kom.mjs status            # 含全局时效 / 命中反馈 / 冷记忆
node scripts/kom.mjs status --cross    # 跨项目模式候选
node scripts/kom.mjs reflect           # 反思候选；--apply 机械处置
node scripts/kom.mjs reflect --global  # 全局层反思（只报告）
node scripts/kom.mjs tidy --global     # 全局层瘦身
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
- [docs/plan/2026-11-15-global-memory-self-improvement.md](../docs/plan/2026-11-15-global-memory-self-improvement.md) — 全局记忆与自我反思进化：9 项缺口（判噪留痕 / 时效 / 跨项目 / 漏检消费 / 质量度量 / 全局 tidy / 全局反思 / 时机 / 命中反馈）与落地记录
- [docs/plan/2026-11-15-design-gap-analysis.md](../docs/plan/2026-11-15-design-gap-analysis.md) — 0.0.16 后设计层缺陷分析：19 条（8 主题）+ 5 批升级方向（A 部署面 / B 闭环硬化 / C 数据面 / D 时间与引用 / E 按需）
- [docs/plan/2026-11-15-self-reflection-capability-review.md](../docs/plan/2026-11-15-self-reflection-capability-review.md) — 自我反省能力评审（0.0.21，二轮复审修订）：判定 L1 与 L2 之间（L2 仅判噪单点）；六断点 + B1 暴露量证伪门槛；改进 M0–M10（先修语法零/扫描量，再补数据与归因）。**M0 已落地 0.0.22**（容错解析 / 扫描量不变量 / 开场摘要 / 事件化提醒）；**M1+M2 已落地 0.0.23**（metrics 指标账 + presented 展示账 + 文件级 used 分档，方案 C）；**M3 已落地 0.0.24**（任务侧出题 / 生成即冻结 / 负例可失败 / 主分与 canary 分列）；§13 为设计取证与拍板记录
- [docs/plan/2026-11-18-recall-quality-design.md](../docs/plan/2026-11-18-recall-quality-design.md) — 召回质量：写入侧别名纪律（缩进续行，检索侧零代码生效）+ 检索侧零命中降级（方案 C，主路径不变）；向量维持不引入并补量化重开门槛。排期卡 `docs/issue/2026-11-18-03-recall-quality-backlog.md`（RQ-1 / RQ-2 已落地：0.0.37 组 107 / 0.0.38 组 108，全量 2661 通过）；向量重开判据见该档 §二
- [docs/plan/2026-11-18-session-handoff-design.md](../docs/plan/2026-11-18-session-handoff-design.md) — 换编辑器/会话时的交接摘要（设计态）：触发门控（显式换场或在途收尾）、七要素 ≤2KB、落 `local/handoff` 12h 有效；压缩由当前模型完成，阶段 0 零代码
