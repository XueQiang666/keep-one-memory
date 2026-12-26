# 踩坑库（pitfalls）：独立技术踩坑记录 + 回顾 + 登记册技术栈借鉴（2026-12-26）

Status: active

- 来源：2026-12-26 对话——用户提出「把踩坑记录做成独立功能」，参考 `D:\workSpace\cloudisle` 用 GPUI 这类新技术时的踩坑沉淀（`docs/gpui-pitfalls.md` 34 条，症状 → 根因 → 正解 → 证据，AGENTS.md 登记「动 crates/app、crates/ui 前先读」）；用户拍板「坑放项目层」，并追加「项目登记册登记主技术栈，让类似项目踩坑时可借鉴」。
- 口径：沿用 kom 既有约束——Markdown 唯一事实源、零 npm 依赖、脚本不调模型、机械解析确定性、写侧走写锁 + 写前对账、不升版本（改动进 `CHANGELOG.md` `[未发布]`）、不自动提交。

## 问题陈述

1. 现有踩坑入口是日志的 `## 结论 / 踩坑` 分区：一行一条、按天滚动、随日志沉的沉，记的是过程结论；像 GPUI 这种「文档滞后、约束靠踩出来」的新技术，坑会反复出现（cloudisle 10 天 34 条），一行日志承载不了「症状 → 根因 → 正解 → 证据」，也不带稳定编号可被设计文档 / 提交引用。
2. cloudisle 的 `docs/gpui-pitfalls.md` 验证了四段式与编号引用有效，但游离在记忆层之外：不进 MEMVER、`kom search` 搜不到、`recall` 开场不露出、没有「待复核 / 已修复」状态、无版本复核与查重。
3. `projects.md` 只登记路径 / 定位 / 活跃，没有主技术栈；纯 Rust + GPUI 或 Java + Vue 这类同类项目踩过的坑无法互相发现和借鉴。

## 设计决定

- **项目层存储**：`<项目>/.keep-memory/pitfalls/<tech>.md`，一技术一文件（技术 slug 规范化为小写字母数字连字符，如 `gpui`、`java-vue`）；条目 ID = `<技术前缀大写>-<序号>`（`GPUI-34`、`JAVAVUE-1`），稳定可引用。
- **条目契约**：`## <ID> <症状标题>` + 字段行 `状态 / 范围 / 首记 / 复核 / 症状 / 根因 / 正解 / 证据 / 来源`（字段可带缩进续行）。必填四段 `症状 / 根因 / 正解 / 证据`，未填用 `[待补]` 占位；`check` 扫出。状态词表：`有效` / `待复核` / `已修复(@版本)` / `已废弃`。
- **与现有落点分工**：日志「结论 / 踩坑」= 当天过程原料；`conventions.md` = 本项目「就按这个来」；`decisions.md` = 有取舍的决定；`pitfalls/` = 某技术 / 版本下的来由与绕法（四段式 + 证据）。
- **命令面**：`kom pitfall add|list|show|check|import`（01）+ `pitfall brief|review|recheck` 与 `recall` 注入（02）+ `reflect` 待沉淀坑候选（03）+ `projects.md` 技术栈列（04）+ `pitfall borrow` 跨项目借鉴（05）。
- **不做**：不引入新顶层命令名 `pitfall` 以外的 storage 形式、不建全局踩坑库（坑在项目层；跨项目只读借鉴 + 显式拷贝带来源）、不自动写共享记忆（候选只报告）、不改日志 / 接力棒既有分区语义。

## 卡片

- 01 踩坑存储与命令面（`pitfalls/<tech>.md`、`add|list|show|check|import`）→ `issues/01-pitfalls-storage-and-cli.md`
- 02 回顾：开场露出、定期 / 版本复核、检索进入（`brief|review|recheck`、`recall` 注入、`search --scope pitfalls`）→ `issues/02-review-and-recall.md`（Blocked by 01）
- 03 沉淀联动：`reflect` 从日志提「待沉淀坑候选」、归档纪律、协议文档同步 → `issues/03-capture-integration.md`（Blocked by 01）
- 04 登记册技术栈：`INDEX.md` 栈标签 + `projects.md` 技术栈列（旧行兼容 / doctor 体检）→ `issues/04-registry-tech-stack.md`
- 05 跨项目借鉴：`kom pitfall borrow`（按共同标签找同类项目、只读列出、显式拷贝带来源、上游修复提示）→ `issues/05-cross-project-borrow.md`（Blocked by 01、04）

## 验收（整体）

- [x] 5 张卡全部 `Status: resolved`，各自验收项勾完
- [x] 既有 `npm run check` / `npm test` 全绿；新增自测组覆盖各卡
- [x] `references/command-reference.md`、`references/memory-architecture.md`、`references/capture-rules.md`、`SKILL.md` / `SKILL.en.md` 同步；`CHANGELOG.md` `[未发布]` 逐条登记
- [x] 不升版本、不自动提交

## 证据台账

- 参考样本：`D:\workSpace\cloudisle\docs\gpui-pitfalls.md`（34 条，四段式）、`D:\workSpace\cloudisle\AGENTS.md`「GPUI 踩坑记录」入口、`.keep-memory/log/2026-12-17.md` 等日志中的引用方式
- 现有落点：`templates/project/log/_template.md`（`## 结论 / 踩坑`）、`scripts/lib/markdown.mjs` `LOG_SECTION_RULES.lesson`、`scripts/lib/loops.mjs` `--note`
- 登记册投影单点：`scripts/lib/registry.mjs` `registerProjectLocked` / `touchActivity`；解析 `scripts/lib/registry-read.mjs`；模板 `templates/global/projects.md`、`templates/project/INDEX.md`

## Comments

- 2026-12-26：立 spec 与 01–05 卡；用户拍板「坑放项目层」。
- 2026-12-26：卡 01（存储与命令面）resolved，自测组 283；等 04 / 02 / 03 / 05。
- 2026-12-26：卡 04（登记册技术栈）resolved，自测组 284，全量 6655 通过；剩 02 / 03 / 05。
- 2026-12-26：卡 02（回顾）resolved，自测组 285；全量 6744 通过；`brief` / `recall` `PITFALL` 注入 / `review` / `recheck` / `search --scope pitfalls` 与三新参数落地，剩 03 / 05。
- 2026-12-26：卡 03（沉淀联动）resolved，自测组 286；全量 6788 通过；`reflect` 待沉淀坑候选 / `pending-pitfalls.md` / metrics 候选计数 / 归档纪律与四份文档同步（剩 05 跨项目借鉴）。
- 2026-12-27：卡 05（跨项目借鉴）resolved，自测组 287；全量 6875 通过；`borrow` 列表 / 拷贝（带来源，来源只读）/ `review` 上游修复提示 / `recall` LIKE 提示与文档同步；5 张卡全部 resolved。
- 2026-12-27：两轴复审修复（`@skill:pick-matt-pocock` → `/code-review`：Standards 4 条硬违规 + 7 条异味、Spec 两条缺项与实现漏洞）——补踩坑库取舍进 `.keep-memory/decisions.md`、`docs/state-files.md` 与组 254 登记 `pending-pitfalls.md` / `local/pitfall/`、待沉淀坑写盘失败走 `debugDegraded`、`SKILL.md` 恢复与 `SKILL.en.md` 同构；统一写侧密钥入口 `defense.screenSecretSegments`、状态谓词与正则单点、`commitPitfallFile` / `appendPitfallBlocks` / `screenFields` / `findRegistryRow` 去重、技术栈解析拆出 `stack.mjs`；实现漏洞补 `isSevenColRow` 守护 `touchActivity`（组 284 增劈列坏行回归）、`briefPitfalls` 空目标 0 命中（不列全库）、`injection` PITFALL 归摘要 / LIKE 归提醒（组 285 增分区回归）、`review` 增已废弃分区与计数、项目外 `import` 来源写规范化绝对路径、`reflect --eval` 输出待沉淀坑扫描量行并落账、`borrowCandidates` 取消跨项目标题全局去重；`references/command-reference.md` / `memory-hygiene.md` / `memory-architecture.md` 同步。验证：`npm run check` 227/227、定向组 9 组 581/0、全量 `npm test` 6894/0（258.5s）、`kom build --check` 通过（137 交付物 · v0.1.11）；不升版本、不提交。
