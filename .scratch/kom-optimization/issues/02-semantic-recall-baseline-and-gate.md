# 02：语义召回基线对照与判据结论

Status: ready-for-agent
Type: task
Blocked by: 01
优先级：P1

**要构建什么：** 用 01 的实验台对 paraphrase-28 与真实漏检账本跑出对照数字（词面基线 / 确定性词面增强 / 嵌入适配器），按既有三条重开条件逐条判定并落一份结论报告。若三条不同时满足，维持向量冻结、默认检索零变化；若满足，只记录后续立项建议（派生缓存形态边界），本卡不写运行时代码。

对应用户故事：spec 第 5、7、26 条。

落点：`docs/quality/`（或既有质量文档）下的实验报告、`.keep-memory/decisions.md` 结论条、必要时 `docs/quality/README.md` 补充说明。

验收标准：

- [ ] 报告给出 paraphrase-28 上三类信号的 R@5 / MRR@5 / negFp 对照，含控制跑结果与题集局限说明；
- [ ] 对既有三条重开条件（语义漏检 ≥20、paraphrase R@5 <70%、glossary 补救 <30%）逐条给出满足/不满足及证据；
- [ ] 结论明确：未达标 → 冻结维持，运行时 `search` 零变化；达标 → 仅给出后续立项建议，并写明派生缓存边界（只落 `.keep-memory/local/`、不入库、默认关闭、Markdown 仍是唯一事实源）；
- [ ] 不写真实记忆层；不改变默认检索排序/算法；不改向量既有重开条件文本；
- [ ] 结论写入 `.keep-memory/decisions.md`；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
