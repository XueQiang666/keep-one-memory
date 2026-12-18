# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时把未完成的旧焦点挪到「下一步」。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由显式 `kom tidy` 转存 open-loops-archive.md（--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-12-19

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；换焦点时把未完成的旧焦点挪到「下一步」。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] 版本流程已迁 AGENTS.md、ticket 01 在 [未发布]（版本 0.1.1，未提交，全量 4461/0）→ 下一步等用户放行 UG-02 或点名提交/发版（详见 AGENTS.md「版本与升级规则」/ CHANGELOG.md [未发布]）（2026-12-19）

## 下一步
- （接自焦点 2026-12-19）UG-01 ✅(0.1.2，未提交，全量 4455/0；稳定副本待自举) → 下一步等用户放行 UG-02（换防三态），或先提交 0.1.2（详见 .scratch/kom-usage-review/issues/01-snapshot-detection-single-point.md）
- （接自焦点 2026-12-19）等用户放行开工；下一步 /implement 从 01 开始（换防快照判定单点），一次一张（详见 .scratch/kom-usage-review/issues/）；另待定：稳定副本是否自举回 0.1.1
- （接自焦点 2026-12-19）等用户放行 UG-02 开工；下一步 /to-tickets 把 kom-usage-review spec 拆卡（换防三态、写前对账排最前），并定是否把稳定副本自举回 0.1.1（详见 .scratch/kom-usage-review/spec.md）
- （接自焦点 2026-12-19）观察 CI（main + tag v0.1.1）是否全绿；PI-Desktop 新开会话核对开场记忆注入
- （接自焦点 2026-12-15）提交 0.1.1（PI 适配）；真机验证 PI-Desktop 注入：先启动一次生成 ~/.pi-desktop 再 kom wire，核对开场记忆读到；pi CLI 技能根未验证待真机
- （接自焦点 2026-12-15）重启 DSH 验证注入只剩 .agents + 项目两源；HUAWEI 机器装 v0.0.129 并验证控制台接管 ZCode 旧目录
- （接自焦点 2026-12-14）重启 DSH 验证注入只剩 .agents + 项目两源；可选清理接力棒漂移（open-loops:66）；HUAWEI 机器可验证控制台接管 ZCode 旧目录
- （接自焦点 2026-12-14）确认 0.0.129 CI 全绿（main+tag）；本机跑 npx #v0.0.129 刷新稳定副本并摘除 ~/.dsh/AGENTS.md 重复块；HUAWEI 机器可验证控制台接管 ZCode 旧目录
- （接自焦点 2026-12-14）等用户决定 0.0.128 是否提交/发布；真机 HUAWEI 的 ZCode 旧目录可用控制台接管验证
- （接自焦点 2026-12-14）确认 0.0.127 CI 全绿（main+tag）；HUAWEI 机器用 npx github:XueQiang666/keep-one-memory#v0.0.127 重装验证首装自动开控制台
- （接自焦点 2026-12-14）等用户决定 0.0.127 是否提交/发布（发布仓打 v0.0.127 后新机器可用）；TTY 正路径未真机验证
- （接自焦点 2026-12-14）观察 dsh 钩子稳定性；dsh 再升级时同步升桥接包版本（npm tag next/0.3.x）
- （接自焦点 2026-12-14）阶段五已收口，等用户决定是否提交/推送；CI 矩阵与 Node18/20、POSIX 待推送后验证
- （接自焦点 2026-12-13）阶段五（O-07 源码断言归拢 / O-08 CI 缩档 / O-09 空 catch 分类）；或先提交阶段一~三并升版发布，待用户定。
- （接自焦点 2026-12-13）阶段三（O-02 交付物排除，依赖阶段二已完成）：DEV_ONLY_PREFIXES 加 scripts/lib/bench.mjs + bloat.mjs，入口对 --from/--bloat 缺模块给中文兜底，usage/SKILL.md/SKILL.en.md/command-reference 四处标「仅开发仓」且保留开关词（groups-c1:350-352）；开工前确认。
- （接自焦点 2026-12-13）阶段二（O-01 入口按需加载）：先在 config/search/recall 顶部加 faultPoint 导入守卫并跑红，再改 kom.mjs 顶层与 case 动态 import、usage 必须动态化；开工前先确认是否继续。
- （接自焦点 2026-12-13）按 docs/plan/2026-12-13-overdesign-remediation-roadmap.md 推进阶段一（删 4 个死导出、合并 quantile/sizeText，方向 bloat→scale）；阶段三开工前先改四处文档口径。
- （接自焦点 2026-12-13）按 docs/plan/2026-12-13-overdesign-remediation-roadmap.md 推进：阶段一（删 4 死导出、合并 quantile/sizeText，依赖方向须 bloat→scale）无前置可先做。→ 依据: docs/plan/2026-12-13-overdesign-remediation-roadmap.md
- （接自焦点 2026-12-13）按 docs/plan/2026-12-13-overdesign-remediation-roadmap.md 推进：阶段一（删 4 死导出、合并 quantile/sizeText）无前置可先做。→ 依据: docs/plan/2026-12-13-overdesign-remediation-roadmap.md
- （接自焦点 2026-12-13）按 docs/plan/2026-12-13-overdesign-remediation-roadmap.md 推进：阶段一（删 4 死导出、合并 quantile/sizeText）无前置可先做；O-03 是否撤销待用户确认。→ 依据: docs/plan/2026-12-13-overdesign-remediation-roadmap.md
- （接自焦点 2026-12-13）按 docs/plan/2026-12-13-overdesign-remediation-roadmap.md 推进：阶段一（O-05 删 4 个死导出、O-06 合并 quantile/sizeText）无前置可先做；阶段四 O-03/O-04 需用户拍板（console/ui/team/sync 是否随包、调参账本与漏检账本是否降级）。→ 依据: docs/plan/2026-12-13-overdesign-remediation-roadmap.md
- （接自焦点 2026-12-13）待用户新令
- （接自焦点 2026-12-13）确认 0.0.126 CI 全绿
- （接自焦点 2026-12-13）提交 13 条修复；视需要升版发布
- （接自焦点 2026-12-13）确认 0.0.125 CI 全绿后回写发布结论
- （接自焦点 2026-12-13）DSH 修复、质量闸行与测试改动待提交；之后升版发布下一版
- （接自焦点 2026-12-13）DSH 修复、质量闸行与测试改动待提交；之后升版发布 0.0.125
- （接自焦点 2026-12-13）DSH 修复与质量闸行待提交；之后升版发布 0.0.125
- （接自焦点 2026-12-13）补 0.0.124 质量闸行并修 G97 期望；DSH 修复待升版发布
- （接自焦点 2026-12-13）可选：为发布加摘要/签名或固定 commit SHA；修复 projects.md:14 lens 漂移
- （接自焦点 2026-12-13）可选：为发布加 digest/签名或文档固定 commit SHA，以改善 Snyk 来源评级
- （接自焦点 2026-12-13）SteamTools 恢复后用 GitHub 源重跑 npx skills add 以修正 lock source；可选修复 projects.md:14 lens 漂移
- （接自焦点 2026-12-13）开发仓 0a4ad9b/7c87ecd 是否推 Gitee
- （接自焦点 2026-12-13）如需同步开发仓：推送 Gitee（0a4ad9b/7c87ecd）；后续对两条安装通道做真机验收
- （接自焦点 2026-12-13）确认 0.0.124 CI 全绿后回写发布结论；开发仓 0a4ad9b/7c87ecd 尚未推 Gitee
- （接自焦点 2026-12-13）0.0.124 已升版并重建；下一步 export-release 导出发布仓 + 提交 + 打 tag v0.0.124 + 推 GitHub（CI 全绿后两条安装通道各真机验一次）
- （接自焦点 2026-12-13）0.0.124：npx github 与 npx skills 两条安装通道已对齐（未升版/未导出发布仓）；下一步升版 + CHANGELOG + export-release + 推 GitHub，并真机各验一次两条通道
- （接自焦点 2026-12-13）0.0.124：npx 安装器与 .agents 单写已落地（未升版/未导出发布仓）；下一步升版 + CHANGELOG + export-release + 推 GitHub，并真机验证一次 npx 安装
- （接自焦点 2026-12-13）UG-02 接力棒语义（等用户放行再开工）；0.0.122 已发布，magpie 库副本待用户更新
- （接自焦点 2026-12-12）UG-02 接力棒语义（默认换防 + 当日 log 换防区）→ .scratch/kom-usage-gaps/issues/02-next-steps-history-degradation.md；前置已清：安装点均 0.0.121
- [ ] 提交 P2 审计修复（0.0.117：check-actions 引号盲区 / 意图到期只认显式 due / 经验候选词元判定），补 CHANGELOG 与 kom log
- [ ] 排期文档第六节未覆盖项：Node 18／POSIX CI、断电持久性、真实并发压测、宿主真机验证（源文档已不在仓库，开工前先确认是否仍有效）

## 悬而未决

- [ ] P2-1 发布前置：许可证（MIT / Apache-2.0）与 `files` / `bin` 白名单——已拍板暂不发布，启用前需重定 · 提出于 2026-11-18
- [ ] Stop 钩子取舍观察：约 2026-12-02 前统计未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次），≥3 场且 ≥20% 重开评估窄形态（决策见 decisions.md 2026-11-18）· 提出于 2026-11-18
- [ ] B1 暴露量证伪复盘（自我反省评审档 §4 B1：14 天 / 20 篇门槛）——数据积累型，非编码任务，约 2026-11-29 后回看 · 提出于 2026-11-20
- [ ] 条件项未触发不开工：M1 只读 MCP / M2 只读 MCP / C2 语义索引三条触发条件见 docs/plan/2026-11-20-mcp-integration-recheck.md §条件项（未满足前不立项）· 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

- 版本 0.1.1（本机，2026-12-15：接入 PI Agent / PI-Desktop 共用 `~/.pi/agent/AGENTS.md` 全局入口，`~/.pi` 与 `~/.pi-desktop` 双检测目录都算已安装，技能只落 `~/.agents/skills` 通用根、无 hook，组 224）；发布仓 tag v0.1.1 = c6a263f 已推 GitHub，本机稳定副本（~/.agents/skills/keep-one-memory）自举到 0.1.1。同日 0.1.0：SKILL.md frontmatter 迁 `metadata.version`（skills-ref validate 通过）+ README 重构 + references/host-support.md。本机指针已定向稳定副本（以该副本为本体跑 `kom wire --rewrite` 写入 7 个入口，本行版本漂移已消）。历史：0.0.129 控制台接管旧接入、DSH 指令去重、项目指针块瘦身（发布仓 556f166 + tag v0.0.129）；0.0.124 npx 引导安装与 .agents 单写；0.0.112 修 CI 里 actions/setup-node 的 commit SHA 拼错（新增 scripts/check-actions.mjs + .github/actions-lock.json 离线校验）；0.0.111 为交付物白名单收窄 157→112、守卫组 195、export-release 导出独立发布仓
- RT-3 实机现状：Qoder CN 回执运行正常；妙手双账号 App Extension 已启用但尚无会话回执，当前公开 API 无项目 cwd，实机仅能验证 chat.before 注入 recall/log 指令，chat.after 不自动 capture；其余有 SessionStart 的宿主仍显示“已配置、未验证”，DSH 保持只读不可写。
- 实机证据：Qoder CN SessionStart 注入已确认；Qoder / CodeBuddy / WorkBuddy AI 的 SessionEnd 待真实退出应用核对；未收尾率自 0.0.76 起按会话判定，可作为判据（`unknown` / `ambiguous` 不计入分母）
- 宿主 hook 现状（2026-12-13 只读对账，RC-11）：**本机自动注入未生效**。10 个 hook 宿主里 0 个含 kom 条目，`~/.keep-one-memory/run/boot.jsonl` 从未生成。上一条「hook status 14 个宿主配置已装」是**口径误读**：`kom hook status` 的 14 行是「10 个宿主 × SessionStart / SessionEnd」逐事件清单，不是 14 个已装宿主；今日实测这 14 行里 13 行为未装 / 未安装（Qoder / Trae / Kimi Code / 妙手连配置目录都没有）。下面「WorkBuddy…Kimi Code 装 SessionStart + SessionEnd、妙手装 App Extension」一段同样只对「曾几何时在别的机器 / 别的 HOME 上装过」成立，本机不适用——保留原文备查，以本次对账为准。真机证据：Qoder CN 的「注入已确认」也无 `boot.jsonl` 落账，只有人工跑 `kom recall` 的输出。下一步若装，验收只认 `boot.jsonl` 出现记录，不认配置文件的静态存在。
- 历史记录（保留，口径待考）：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；妙手双账号装 App Extension `chat.before` / `chat.after`；Trae / Trae CN / DSH 只有 SessionStart（前三者宿主无 SessionEnd，DSH 只读注入）。妙手备份在全局层 `local/console-backup/`，原 hook 备份在 `.keep-memory/local/hook-backup/`（均 gitignored）——本次实测两处备份目录**均不存在**，与「装过」不符。
- 本机 Kimi 是桌面版（Daimon bundle）不是 CLI：不读 `~/.kimi-code`、`config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写（`--target=kimi-code` 本机无法验证）；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），已实测生效
审计遗留：第三轮 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53，见 `.scratch/archive/2026-11-15-00-deep-audit.md`）；第四轮 20 卡已全部落地，批六 R1/ARCH-1/ARCH-2 于 0.0.81 收口；权威清单见 `.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 与 `research/kom-bug-arch-audit_final.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
