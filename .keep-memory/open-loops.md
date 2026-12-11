# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时把未完成的旧焦点挪到「下一步」。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由显式 `kom tidy` 转存 open-loops-archive.md（--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-12-11

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；换焦点时把未完成的旧焦点挪到「下一步」。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] 下一步：owner 在 magpie 内更新技能到 0.0.121，随后跑 node scripts/kom.mjs doctor 复核 18 个安装点与 11 处指针；之后回到 UG-02（接力棒语义）（2026-12-11）

## 下一步
- （接自焦点 2026-12-11）下一步：把发布仓 0fb3082 + v0.0.121 推到 GitHub（git -C D:/workspace/keep-one-memory-release push origin main --follow-tags），然后在 magpie 内更新技能到 0.0.121；之后回到 UG-02（接力棒语义）
- （接自焦点 2026-12-11）UG-05 真机落盘待用户放行（node scripts/kom.mjs install --repair --yes --force-own-all）；下一步 UG-02（接力棒语义：默认换防 + 当日 log 换防区）
- （接自焦点 2026-12-11）UG-01 已提交（0.0.120，832718b）；下一步 UG-02（接力棒语义）或 UG-05（真机 hook 仍指向 magpie 旧副本，需 repair 才生效）
- （接自焦点 2026-12-11）0.0.119 发版收口完成（开发仓 + 发布仓 + tag + Release + CI 全绿）；下一步待用户新令
- （接自焦点 2026-12-08）0.0.119 token 瘦身已提交并推送（ff8002a）；未打 tag，下一步待用户令是否发版
- （接自焦点 2026-12-08）0.0.119 token 瘦身已全绿但未提交，待用户令提交或推送
- （接自焦点 2026-12-08）0.0.118 kom sync 已提交（4f85e68），未推送；下一步待用户令推送
- （接自焦点 2026-12-05）0.0.118 kom sync 已实现并全绿，改动未提交；下一步待用户令提交或推送
- （接自焦点 2026-12-05）无在办事项：0.0.117 已双推（gitee dae754e / GitHub d56d486 + tag），CI 全绿，待下一批指令
- [ ] 提交 P2 审计修复（0.0.117：check-actions 引号盲区 / 意图到期只认显式 due / 经验候选词元判定），补 CHANGELOG 与 kom log
- [ ] 排期文档第六节未覆盖项：Node 18／POSIX CI、断电持久性、真实并发压测、宿主真机验证（源文档已不在仓库，开工前先确认是否仍有效）

## 悬而未决

- [ ] P2-1 发布前置：许可证（MIT / Apache-2.0）与 `files` / `bin` 白名单——已拍板暂不发布，启用前需重定 · 提出于 2026-11-18
- [ ] Stop 钩子取舍观察：约 2026-12-02 前统计未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次），≥3 场且 ≥20% 重开评估窄形态（决策见 decisions.md 2026-11-18）· 提出于 2026-11-18
- [ ] B1 暴露量证伪复盘（自我反省评审档 §4 B1：14 天 / 20 篇门槛）——数据积累型，非编码任务，约 2026-11-29 后回看 · 提出于 2026-11-20
- [ ] 条件项未触发不开工：M1 只读 MCP / M2 只读 MCP / C2 语义索引三条触发条件见 docs/plan/2026-11-20-mcp-integration-recheck.md §条件项（未满足前不立项）· 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

- 版本 0.0.112（修复 CI 里 actions/setup-node 的 commit SHA 拼错——从 0.0.84 起就错，GitHub Actions 六个 job 全卡在 Set up job；新增 scripts/check-actions.mjs + .github/actions-lock.json 离线校验，npm run check 已串联。上一版本 0.0.111 为交付物白名单收窄 157→112、守卫组 195、export-release 导出独立发布仓）。hook status 14 个宿主配置已装（含妙手双账号；Trae / DSH 无 SessionEnd）
- RT-3 实机现状：Qoder CN 回执运行正常；妙手双账号 App Extension 已启用但尚无会话回执，当前公开 API 无项目 cwd，实机仅能验证 chat.before 注入 recall/log 指令，chat.after 不自动 capture；其余有 SessionStart 的宿主仍显示“已配置、未验证”，DSH 保持只读不可写。
- 实机证据：Qoder CN SessionStart 注入已确认；Qoder / CodeBuddy / WorkBuddy AI 的 SessionEnd 待真实退出应用核对；未收尾率自 0.0.76 起按会话判定，可作为判据（`unknown` / `ambiguous` 不计入分母）
- 宿主 hook 现状：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；妙手双账号装 App Extension `chat.before` / `chat.after`；Trae / Trae CN / DSH 只有 SessionStart（前三者宿主无 SessionEnd，DSH 只读注入）。妙手备份在全局层 `local/console-backup/`，原 hook 备份在 `.keep-memory/local/hook-backup/`（均 gitignored）
- 本机 Kimi 是桌面版（Daimon bundle）不是 CLI：不读 `~/.kimi-code`、`config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写（`--target=kimi-code` 本机无法验证）；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），已实测生效
审计遗留：第三轮 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53，见 `.scratch/archive/2026-11-15-00-deep-audit.md`）；第四轮 20 卡已全部落地，批六 R1/ARCH-1/ARCH-2 于 0.0.81 收口；权威清单见 `.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 与 `research/kom-bug-arch-audit_final.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
