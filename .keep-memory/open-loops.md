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
- [ ] 过程进开场已落地（0.0.62：LESSON 摘要 + 依据指针 + 决策必落盘）→ 依据: decisions.md 2026-11-20「过程靠 log 的结论/踩坑进开场摘要」；未推送三笔等用户说「推送」；下一步可选：宿主级 SessionEnd 触发核对 / 方案 A 的 P5·P6·P7 预研（2026-11-20）

## 下一步
- （接自焦点 2026-11-20）方案 A 前置清单已整理（P0 增量证据为空，建议不做）；未推送一笔等用户说「推送」；下一步可选：宿主级 SessionEnd 触发核对 / 按 P5·P6·P7 做不依赖样本的预研
- 宿主级 SessionEnd 触发核对：Qoder CN 已验证；Qoder / CodeBuddy / WorkBuddy AI 三台已装待实测——该场会话需先动过共享记忆（写过 log/focus 等）再真实退出应用，否则 `capture --hook` 不落证据（touched 门）；退出后看 `.keep-memory/local/pending/<日期>.json` 的 runs/lastAt 是否推进；API stop 不算会话结束
- paraphrase / 方案 A 前置：题集已扩到 28 题（20 正 / 8 负，种子集，R@5 0/20 · negFp 0 · 控制跑 1.000）；A 的前置清单见 `docs/plan/2026-11-20-option-a-preconditions.md`——P0（A 相对 C 的增量证据）为空，暂不立项；不依赖真实样本可先做 P5 扩展耦合方案 / P6 候选膨胀压测 / P7 严格 AND 通道设计

## 悬而未决

- [ ] P2-1 发布前置：许可证（MIT / Apache-2.0）与 `files` / `bin` 白名单——已拍板暂不发布，启用前需重定 · 提出于 2026-11-18
- [ ] Stop 钩子取舍观察：约 2026-12-02 前统计未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次），≥3 场且 ≥20% 重开评估窄形态（决策见 decisions.md 2026-11-18）· 提出于 2026-11-18
- [ ] B1 暴露量证伪复盘（自我反省评审档 §4 B1：14 天 / 20 篇门槛）——数据积累型，非编码任务，约 2026-11-29 后回看 · 提出于 2026-11-20
- [ ] 条件项未触发不开工：M1 只读 MCP 适配器（触发：P2-1 真发布 且 ≥2 位外部用户反馈“客户端既不能写指令文件也不便跑 CLI”）、M2 只读 MCP 适配器（触发：某宿主配置 MCP 后既读不了指令文件也执行不了 CLI 且用户有真实记忆需求）、C2 语义索引（触发：R@5 <70% 且 P0-3 增益 <10pp 且 miss ≥20 例，三者同时）· 口径见 `docs/plan/2026-11-20-mcp-integration-recheck.md` · 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

- 版本 0.0.62；自测并行 2872 通过 / 0 失败（164.0s，6 worker），`npm run check` 83 / 83；质量闸 task 3/3 · canary 1/1 · neg 1/1（与 history 末行 v0.0.62 一致）
- 未推送三笔（`d98aa84` paraphrase 28、`91767b0` 方案 A 前置清单、`264f7ea` 0.0.62），等用户明确说「推送」；push 前用 `git ls-remote origin refs/heads/master` 核对远端 HEAD，别只信本地 ahead 计数
- 宿主 hook 现状：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；Trae / Trae CN 只有 SessionStart（宿主无 SessionEnd 事件）；原配置备份在 `.keep-memory/local/hook-backup/`（gitignored）
- 本机 Kimi 是桌面版（Daimon bundle）不是 CLI：不读 `~/.kimi-code`、`config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写（`--target=kimi-code` 本机无法验证）；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），已实测生效
审计遗留 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53），权威清单与逐条证据见 `docs/issue/2026-11-15-00-deep-audit.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
