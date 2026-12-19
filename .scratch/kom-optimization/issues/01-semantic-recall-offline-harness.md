# 01：语义召回离线评测实验台

Status: ready-for-agent
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 一个**只进开发仓**的离线评测实验台：复用现有 `bench` 的 JSONL 语料格式、隔离沙箱与评分口径（R@5 / MRR@5 / negFp），在同一语料上对照三类检索信号——现有词面引擎基线、确定性词面增强候选（中文 n-gram / 术语别名 / 同义词表等，不调用模型）、可插拔外部嵌入命令（显式参数提供，stdin 文本 → stdout JSON 向量，默认不存在）。不接入运行时 `search`，不引入 npm 依赖、默认不联网、不写真实记忆层。

对应用户故事：spec 第 1、2、3、4、6、7 条。

落点：新增开发仓脚本/模块（如语义评测台）、`scripts/lib/deliverable.mjs` 的 dev-only 排除清单、既有 `scripts/lib/bench.mjs` 的评分口径复用、新增自测组。

验收标准：

- [ ] 实验台对 fixture JSONL 输出与 `bench` 同口径的 R@5 / MRR@5 / negFp；控制跑（`q` 换成 `anchor`）得到 R@5 1.000 / MRR 0.975；
- [ ] 缺 `q` / 非负例缺 `expect` 报错带行号；负例占比 <20% 直接失败；不写真实记忆层（沙箱临时目录）；
- [ ] 支持 `--embed-cmd` 外部命令协议（stdin → stdout JSON 向量），不提供时零外部进程、零网络；脚本不内置模型或密钥；
- [ ] 确定性词面增强候选（至少中文 n-gram 或别名/同义词一档）可在同一实验台开关对照，且不改变默认 `kom search` 行为；
- [ ] 新脚本登记到 dev-only 交付排除清单；组 195 边界断言扩展并通过（不出现在 `dist/skill` 与发布导出清单）；
- [ ] 新增自测覆盖以上行为；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
