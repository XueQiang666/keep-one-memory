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
- [ ] 处理 kom status 剩余两条非阻塞警告：开场注入 20.5KB 超软预算（最大 INDEX.md 7.0KB，先收 INDEX）、profile.md:18 的 [待验证] 已挂 52 天（多批次并发 git worktree 一条）；另 7f519d3 与 0.0.59 两笔待推送（2026-11-20）

## 下一步
- （接自焦点 2026-11-20）Kimi Code 的 hook 本机无法验证：这台机器跑的是 Daimon 桌面版（不读 ~/.kimi-code、config.toml 每次启动被重写），CLI 未安装；功能保留给装了 CLI 的机器，本机以「桌面版靠 AGENTS.md + 技能 junction」为准
- （接自焦点 2026-11-20）0.0.55 已提交推送；下个 Qoder CN 新会话验证指针块注入；MCP 已复审判定不接（2026-11-20，见 docs/plan/2026-11-20-mcp-integration-recheck.md）
- （接自焦点 2026-11-20）0.0.55 已提交推送；下个 Qoder CN 新会话验证指针块注入；国际版 .qoder 暂不登记（2026-11-18 拍板）
- （接自焦点 2026-11-18）F-25 已修（0.0.48，2751/0）；下一步：commit 本批（需令）或三台 SessionEnd 实测
- 宿主级 SessionEnd 触发核对：Qoder CN 已验证（2026-11-18 14:55）；Qoder / CodeBuddy / WorkBuddy AI 三台已装待实测——该场会话需先动过共享记忆（写过 log/focus 等）再真实退出应用，否则 `capture --hook` 不落证据（touched 门）；退出后看 `.keep-memory/local/pending/<日期>.json` 的 runs/lastAt 是否推进；API stop 不算会话结束
- paraphrase 题集扩容：真实漏检账本攒到样本后按题只增不删并重跑基线——方案 A 立项前置，仍需用真实样本复核

- 审计遗留 **0 项**（2026-11-20 核对收口）：F-14b / F-26 均已修（0.0.54 / 0.0.53），F-28 / AF-1 / AF-2 / F-21 / F-25 / F-13 / F-19 / F-20 此前已修；权威清单见 `docs/issue/2026-11-15-00-deep-audit.md` 状态行（已改「已收口」）
  - 唯一残留：`cross.pairwiseMaxEntries` 默认 2000 是**临时护栏**，等真实大登记册样本再定值（不阻塞）
- P2-1 剩余（条件项，用户 2026-11-18 拍板 **暂不发布**）：npm publish / marketplace 上架；启用前先定许可证与 `files` / `bin` 白名单（包名 `keep-one-memory` 目前未被占用）
- B1 暴露量证伪复盘（自我反省评审档 §4 B1：14 天 / 20 篇门槛）——数据积累型，非编码任务，约 2026-11-29 后回看
- 条件项未触发不开工：M1 只读 MCP 适配器（触发：P2-1 真发布 且 ≥2 位外部用户反馈“客户端既不能写指令文件也不便跑 CLI”）、M2 只读 MCP 适配器（触发：某宿主配置 MCP 后既读不了指令文件也执行不了 CLI 且用户有真实记忆需求）、C2 语义索引（触发：R@5 <70% 且 P0-3 增益 <10pp 且 miss ≥20 例，三者同时）。2026-11-20 复审判定：MCP 维持不接，原 C1 作废，口径见 `docs/plan/2026-11-20-mcp-integration-recheck.md`

## 悬而未决

- [ ] P2-1 发布前置：许可证（MIT / Apache-2.0）与 `files` / `bin` 白名单——已拍板暂不发布，启用前需重定 · 提出于 2026-11-18
- [ ] Stop 钩子取舍观察：约 2026-12-02 前统计未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次），≥3 场且 ≥20% 重开评估窄形态（决策见 decisions.md 2026-11-18）· 提出于 2026-11-18

## 备注 / 现场状态

- 版本 0.0.48；自测并行 2751 通过 / 0 失败（101.3s），`npm run check` 78 / 78；质量闸 task 3/3 · canary 1/1 · neg 1/1（与 history 末行一致）
- 四台宿主已装 SessionStart + SessionEnd（2026-11-18）：Qoder CN（免重启即触发）/ Qoder / CodeBuddy / WorkBuddy AI；后者三台的 SessionEnd 宿主级触发待真实关会话核对；原 settings.json 备份在 `.keep-memory/local/hook-backup/`（gitignored）

### 调试现场（排查进行中才保留，解决后转入当日 log）

- 正在排查：<现象与复现方式>
- 已排除：<假设A → 不成立的证据；假设B → 不成立的证据>
- 当前假设：<最可能的原因，下一步怎么验证>
