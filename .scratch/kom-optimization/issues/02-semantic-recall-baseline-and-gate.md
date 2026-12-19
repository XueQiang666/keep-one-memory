# 02：语义召回基线对照与判据结论

Status: resolved
Type: task
Blocked by: 01
优先级：P1

**要构建什么：** 用 01 的实验台对 paraphrase-28 与真实漏检账本跑出对照数字（词面基线 / 确定性词面增强 / 嵌入适配器），按既有三条重开条件逐条判定并落一份结论报告。若三条不同时满足，维持向量冻结、默认检索零变化；若满足，只记录后续立项建议（派生缓存形态边界），本卡不写运行时代码。

对应用户故事：spec 第 5、7、26 条。

落点：`docs/quality/`（或既有质量文档）下的实验报告、`.keep-memory/decisions.md` 结论条、必要时 `docs/quality/README.md` 补充说明。

验收标准：

- [x] 报告给出 paraphrase-28 上三类信号的 R@5 / MRR@5 / negFp 对照，含控制跑结果与题集局限说明；
- [x] 对既有三条重开条件（语义漏检 ≥20、paraphrase R@5 <70%、glossary 补救 <30%）逐条给出满足/不满足及证据；
- [x] 结论明确：未达标 → 冻结维持，运行时 `search` 零变化；达标 → 仅给出后续立项建议，并写明派生缓存边界（只落 `.keep-memory/local/`、不入库、默认关闭、Markdown 仍是唯一事实源）；
- [x] 不写真实记忆层；不改变默认检索排序/算法；不改向量既有重开条件文本；
- [x] 结论写入 `.keep-memory/decisions.md`；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

2026-12-19 实现完成（仅报告与结论，未改运行时代码、未升版本）。

- 报告：`docs/quality/semantic-recall-baseline-2026-12-19.md`。paraphrase-28 主读数（20 正 / 8 负，28.6% ≥ 20%）：`base` R@5 0/20 = 0.0% · MRR@5 0.000 · negFp 0.0%；`ngram` R@5 5/20 = 25.0% · MRR@5 0.250 · negFp 12.5%（命中的 m-01..m-05、误伤 n-04，纯换说法 p-* 与 m-06 仍零命中）；`embed` 未运行（未提供 `--embed-cmd` 外部命令，不内置模型/密钥、默认零外部进程与零网络，协议由组 252 fixture 验证）。控制跑 `base` R@5 20/20 = 100.0% · MRR@5 0.975 · negFp 0.0%，与既有基线一致。
- 真实漏检账本：检查本机登记 7 个项目的 `.keep-memory/local/reflect/misses.jsonl`，当前均不存在，自动起账样本 0 条（历史归档仅 1 条待裁决，不足 20）。
- 三条重开条件逐条判定：语义型漏检 ≥20 例 → 不满足（0 条样本）；paraphrase R@5 <70% → 满足（0/20，种子集口径内）；glossary 扩展补救率 <30% → 不满足（无真实漏检样本，无数据无法判定）。三条须同时满足而当前仅满足第 2 条，且 ngram 实验的 25% / 12.5% negFp 不能替代语义层 → **维持向量冻结、运行时 `search` 零变化**；派生缓存边界（只落 `.keep-memory/local/`、不入库、默认关闭、Markdown 唯一事实源）仅在结论中重申，本轮不写实现。
- `docs/quality/README.md` 补报告链接与摘要；`.keep-memory/decisions.md` 新增 2026-12-19 对照结论条，既有重开条件文本未改；新增组 253（`scripts/selftests/groups-bn.mjs`）守卫报告、结论与 README 链接。
- 验证：`npm run check` 177/177；定向组 252/253 共 49/0；全量 `npm test` 5285/0（236.4 s，6 worker）；`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · `aa08f9221870`，交付物无变化）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
