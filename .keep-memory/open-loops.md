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
- [ ] 0.0.61 已提交未推送（连同 fd96d92 / 0183777 / 8925f8a / b3d1ff1 / 857ac4c 共六笔）；下一步可处理 decisions.md 这个真冷信号（并条或补 INDEX 检索入口），或看 kom reflect 的 15 条缺词候选（2026-11-20）

## 下一步
- （接自焦点 2026-11-20）0.0.60 已提交未推送（连同 8925f8a / b3d1ff1 / 857ac4c 四笔）；下一步可处理 decisions.md 这个真冷信号（并条或补 INDEX 检索入口），或看 kom reflect 的 15 条缺词候选
- （接自焦点 2026-11-20）冷记忆判据补「引擎消费」口径：glossary 被 search 同义扩展消费却无 hit 记账（decisions/glossary 两条冷是代理失真，非过期）；下一步可加 search 侧 usage 记账或显式 ack
- （接自焦点 2026-11-20）决策库体积与冷记忆：`decisions.md` 16.3KB / 12 条已接近 20KB 软预算，`glossary.md` 与它被 status 判冷——决定是并条、轮转还是改判据
- 宿主级 SessionEnd 触发核对：Qoder CN 已验证；Qoder / CodeBuddy / WorkBuddy AI 三台已装待实测——该场会话需先动过共享记忆（写过 log/focus 等）再真实退出应用，否则 `capture --hook` 不落证据（touched 门）；退出后看 `.keep-memory/local/pending/<日期>.json` 的 runs/lastAt 是否推进；API stop 不算会话结束
- paraphrase 题集扩容：真实漏检账本攒到样本后按题只增不删并重跑基线——方案 A 立项前置，仍需用真实样本复核

## 悬而未决

- [ ] P2-1 发布前置：许可证（MIT / Apache-2.0）与 `files` / `bin` 白名单——已拍板暂不发布，启用前需重定 · 提出于 2026-11-18
- [ ] Stop 钩子取舍观察：约 2026-12-02 前统计未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次），≥3 场且 ≥20% 重开评估窄形态（决策见 decisions.md 2026-11-18）· 提出于 2026-11-18
- [ ] B1 暴露量证伪复盘（自我反省评审档 §4 B1：14 天 / 20 篇门槛）——数据积累型，非编码任务，约 2026-11-29 后回看 · 提出于 2026-11-20
- [ ] 条件项未触发不开工：M1 只读 MCP 适配器（触发：P2-1 真发布 且 ≥2 位外部用户反馈“客户端既不能写指令文件也不便跑 CLI”）、M2 只读 MCP 适配器（触发：某宿主配置 MCP 后既读不了指令文件也执行不了 CLI 且用户有真实记忆需求）、C2 语义索引（触发：R@5 <70% 且 P0-3 增益 <10pp 且 miss ≥20 例，三者同时）· 口径见 `docs/plan/2026-11-20-mcp-integration-recheck.md` · 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

- 版本 0.0.59；自测并行 2850 通过 / 0 失败（142.5s，6 worker），`npm run check` 82 / 82；质量闸 task 3/3 · canary 1/1 · neg 1/1（与 history 末行 v0.0.59 一致）
- 两笔已提交未推送：`b3d1ff1`（CR-12 冷记忆排除归档/声明类，0.0.59）、`857ac4c`（深度审计档账本收口）——等用户明确说「推送」
- 宿主 hook 现状：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；Trae / Trae CN 只有 SessionStart（宿主无 SessionEnd 事件）；原配置备份在 `.keep-memory/local/hook-backup/`（gitignored）
- 本机 Kimi 是桌面版（Daimon bundle）不是 Kimi Code CLI：不读 `~/.kimi-code`、其 `config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写，所以 `--target=kimi-code` 的 hook 本机无法验证，功能保留给装了 CLI 的机器；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），两条均已实测生效
审计遗留 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53），权威清单与逐条证据见 `docs/issue/2026-11-15-00-deep-audit.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
