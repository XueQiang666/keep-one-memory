# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时把未完成的旧焦点挪到「下一步」。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由 `kom tidy` 自动转存 open-loops-archive.md（recall 加载时自动跑，--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-11-20

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；换焦点时把未完成的旧焦点挪到「下一步」。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] 接力到下一会话：0.0.62 已上线、远端同步到 `19647b3`、工作树干净（本笔接力提交待推）；下一步按 ① 漏检账本自动记账 → ② P6 候选膨胀压测 → ③ P7 严格 AND 通道 推进 → 依据: `docs/plan/2026-11-20-option-a-preconditions.md` §三 §四、decisions.md 2026-11-20「paraphrase 题集扩容到 28」（2026-11-20 换编辑器时落）

## 下一步
- ① 漏检账本自动记账（首选）：miss 账本至今 0 条（零代码约定，靠人手写），P1「真实漏检 ≥20 例」永远不满足 → A 与向量都被卡住。做法：`kom search` 零命中时写 `local/reflect/misses.jsonl`（同查询同日去重），`status`/`reflect` 提示待补期望；**别写日报**（污染注入）。验收：JSONL 落行、重复不重记、reflect 显示条数、新增自测组。
- ② P6 候选膨胀压测：造「一词出现在 200+ 文档」的数据集，量 A 的 p95 与 `BM25_MAX_DOCS=200` 尾部降级触发率——一放宽就撞降级则 A 直接出局。
- ③ P7 严格 AND 通道：给 bench 留一条不吃 A 的度量路径，否则 A 上线后历史基线全部作废。
- 宿主级 SessionEnd 触发核对（需用户本人操作，API stop 不算）：Qoder CN 已验证；Qoder / CodeBuddy / WorkBuddy AI 三台待实测——会话需先动过共享记忆再真实退出应用（touched 门），之后看 `local/pending/<日期>.json` 的 runs/lastAt 是否推进。
- paraphrase / 方案 A 前置：题集 28 题（20 正 / 8 负，R@5 0/20 · negFp 0 · 控制跑 1.000）；清单见 `docs/plan/2026-11-20-option-a-preconditions.md`——P0（A 相对 C 的增量证据）为空，暂不立项。

## 悬而未决

- [ ] P2-1 发布前置：许可证（MIT / Apache-2.0）与 `files` / `bin` 白名单——已拍板暂不发布，启用前需重定 · 提出于 2026-11-18
- [ ] Stop 钩子取舍观察：约 2026-12-02 前统计未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次），≥3 场且 ≥20% 重开评估窄形态（决策见 decisions.md 2026-11-18）· 提出于 2026-11-18
- [ ] B1 暴露量证伪复盘（自我反省评审档 §4 B1：14 天 / 20 篇门槛）——数据积累型，非编码任务，约 2026-11-29 后回看 · 提出于 2026-11-20
- [ ] 条件项未触发不开工：M1 只读 MCP / M2 只读 MCP / C2 语义索引三条触发条件见 docs/plan/2026-11-20-mcp-integration-recheck.md §条件项（未满足前不立项）· 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

- 版本 0.0.62；自测并行 2872 通过 / 0 失败（164.0s，6 worker），`npm run check` 83 / 83；质量闸 task 3/3 · canary 1/1 · neg 1/1（与 history 末行 v0.0.62 一致）
- 已全部推送：2026-11-20 22:43 起本地与 origin/master 同步（`4c549cc..19647b3`）；此后仅接力棒落盘一笔待推；push 前用 `git ls-remote origin refs/heads/master` 核对远端 HEAD，别只信本地 ahead 计数
- 宿主 hook 现状：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；Trae / Trae CN 只有 SessionStart（宿主无 SessionEnd 事件）；原配置备份在 `.keep-memory/local/hook-backup/`（gitignored）
- 本机 Kimi 是桌面版（Daimon bundle）不是 CLI：不读 `~/.kimi-code`、`config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写（`--target=kimi-code` 本机无法验证）；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），已实测生效
审计遗留 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53），权威清单与逐条证据见 `docs/issue/2026-11-15-00-deep-audit.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
