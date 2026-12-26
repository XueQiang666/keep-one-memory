# 术语表（glossary）

> 项目专有名词、缩写、内部代号、业务黑话。通用技术名词不进此表。
> 格式：术语 — 定义 · 出处/首次出现日期。被废弃的名词移到末尾并标注。

| 术语 | 含义 | 出处 / 日期 |
|---|---|---|
| 接力棒 | open-loops.md 的别称：当前焦点 + 下一步 + 现场状态，跨会话进度载体；收尾必写，不写等于下次从旧水位开始 〔别名：焦点文件、进度接力棒、loops、open-loops〕 | memory-architecture.md / 2026-11-15 |
| MEMVER | 记忆层共享工作状态的快速哈希指纹（归档 / local/ / 机械点文件不计入），写前对账依据；指纹变了 = 读取与写入之间有人动过记忆层 〔别名：记忆指纹、写前对账、memver 漂移〕 | scripts/lib/memory.mjs / 2026-11-15 |
| 漏检账本 | search 漏检 / 误检案例的持续落账，决定是否引入向量的证据源。两个来源：日志 `miss: <关键词> → 期望` 行（自带期望，唯一 ground truth）+ 0.0.63 起 search 零命中自动记 `local/reflect/misses.jsonl`（无期望，待 agent 裁决后补 miss: 行，同查询让位不双计）〔别名：miss 账、漏检案例、检索失败账、自动起账、misses.jsonl、待裁决〕 | 2026-11-15 选型复议 / 0.0.63 P1 |
| 残留（residue） | 批次卡的跨源未闭环状态——状态在别处、这里只有指针的东西（如"排期回写待补"）；`batch done --residue` 记录，解决后删行 〔别名：residue、跨源欠账、待补指针〕 | batch-mode.md / 2026-11-15 |
| 水位 | 焦点行里"最后完成单元 + 版本 + 残留"标记（如 `W9 ✅(0.0.204)`），会话死掉后靠一行水位接上进度 〔别名：进度水位、watermark、完成标记〕 | batch-mode.md / 2026-11-15 |
| 反思 | 确定性反思周期（不调模型）：出重复结论 / `[待确认]` 老化 / glossary 缺词候选 / 漏检账本四类报告；`--dismiss` 判噪、`--learn` 跨项目学习停用词、`--replay` 漏检重放、`--eval` 反思质量度量 〔别名：reflect、反思周期、判噪、缺词候选、漏检重放〕 | references/memory-hygiene.md / 2026-11-20 |
| 审计编号 | 审计档条目编号：F-xx 缺陷 / AF-xx 架构面 / CR-xx 变更请求 / Q-xx 质量问题 / D-xx 设计缺口 / O-xx 观察项；权威清单与逐条证据在 `.scratch/archive/2026-11-15-00-deep-audit.md`，检索用 `kom search F-26` 〔别名：缺陷编号、审计条目、F-编号、AF-编号〕 | .scratch/archive/2026-11-15-00-deep-audit.md / 2026-11-20 |
| 工具链（toolchain） | 跨项目的工具 / 命令 / 环境选择偏好（包管理器、运行时、常用命令、编辑器与 AI 工具），回答"用什么工具"；与工具流（按什么顺序）、技能偏好（选哪个 skill）是三件不同的事 〔别名：工具偏好、常用工具、工具链偏好〕 | decisions.md / 2026-12-20 |
| 工具流（tool-flow） | 针对某类任务的标准步骤序列（有序，用 `→` 串起要用的 skill / 工具 / 命令），回答"这类任务按什么顺序做"（如"新功能开发：grill-with-docs → to-spec → implement → code-review"）；区别于工具链（选什么工具）与技能偏好（选哪个 skill，无顺序） 〔别名：任务流、workflow、工作流、开发流程、步骤流〕 | decisions.md / 2026-12-20 |
| 技能偏好（skill-preference） | 做某类任务时偏爱用哪个 skill 的一句话选择倾向（如"写小说→fanqie-pure-novel、做 UI→ui-styling"），没有先后顺序；与工具流（有顺序）分开记 〔别名：skill 偏好、常用 skill、偏爱技能〕 | decisions.md / 2026-12-20 |
| 状态条目（status entry） | `kom status` 的结构化计算单元 `{ level, text }`：`title` / `dir` 裸输出，`ok` / `info` / `warn` 入队前过 `sanitizeTerminalText`；全量渲染与缺省摘要消费同一份条目 〔别名：status 条目、collectStatus、statusSummary〕 | scripts/lib/recall.mjs / 2026-12-26 |
| 覆盖目标分类（overwrite target class） | 判定目标能否被安装/接管覆盖的只读分类：`absent` / `own-link` / `foreign-link` / `file` / `unreadable` / `not-kom` / `identity-mismatch` / `dir`；错误类型与文案由调用方拼装 〔别名：目标安全判定、classifyOverwriteTarget、target-safety〕 | scripts/lib/target-safety.mjs / 2026-12-26 |
| 瘦身轴（tidy axis） | 机械瘦身的一步：`loopsRotate` / `loopsExtra` / `decisions` / `logs` / `budget` / `decisionIndex`；轴表 `TIDY_AXES` 登记顺序、适用入口 `scopes`、接力棒族归属与错误上报轴名，运行器 `runTidyAxes` 统一门控 〔别名：tidy 轴、TIDY_AXES、runTidyAxes、写入时转存轴〕 | scripts/lib/tidy.mjs / 2026-12-26 |
