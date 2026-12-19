# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时旧焦点默认进当日 log「换防」（--keep-old 以换防快照留在「下一步」，--done 或完成态进「完成」）。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由显式 `kom tidy` 转存 open-loops-archive.md（--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-12-19

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；旧焦点默认进当日 log「换防」（--keep-old 留下一步，--done 进完成）。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] 卡 25–32 已全部落地（未提交，基线 b08671d，全量 4982/0）→ 下一步等用户点名提交本批（卡 16–32），另待定：稳定副本 0.1.0 是否 kom setup 自举（详见 .scratch/kom-usage-review/spec.md「复查后追加」）（2026-12-19）

## 下一步
- （接自焦点 2026-12-19）UG-01 ✅(0.1.2，未提交，全量 4455/0；稳定副本待自举) → 下一步等用户放行 UG-02（换防三态），或先提交 0.1.2（详见 .scratch/kom-usage-review/issues/01-snapshot-detection-single-point.md）
- （接自焦点 2026-12-19）等用户放行开工；下一步 /implement 从 01 开始（换防快照判定单点），一次一张（详见 .scratch/kom-usage-review/issues/）；另待定：稳定副本是否自举回 0.1.1
- （接自焦点 2026-12-19）等用户放行 UG-02 开工；下一步 /to-tickets 把 kom-usage-review spec 拆卡（换防三态、写前对账排最前），并定是否把稳定副本自举回 0.1.1（详见 .scratch/kom-usage-review/spec.md）
- （接自焦点 2026-12-19）观察 CI（main + tag v0.1.1）是否全绿；PI-Desktop 新开会话核对开场记忆注入
- [ ] 待跟进（2026-12-13 快照转存）：UG-02 接力棒语义（等用户放行再开工）；0.0.122 已发布，magpie 库副本待用户更新（全文 open-loops-archive.md）
- [ ] 提交 P2 审计修复（0.0.117：check-actions 引号盲区 / 意图到期只认显式 due / 经验候选词元判定），补 CHANGELOG 与 kom log
- [ ] 排期文档第六节未覆盖项：Node 18／POSIX CI、断电持久性、真实并发压测、宿主真机验证（源文档已不在仓库，开工前先确认是否仍有效）

## 悬而未决

- [ ] npm 发布前置（原 P2-1）：MIT 许可证与仓库元数据已于 2026-12-03 落地，仅剩 npm 发布暂缓；启用前需重定 `files` / `bin` 白名单与包名可用性 · 提出于 2026-11-18，改写于 2026-12-19
- [ ] 条件项未触发不开工：M1 只读 MCP / M2 只读 MCP / C2 语义索引三条触发条件见 docs/plan/2026-11-20-mcp-integration-recheck.md §条件项（未满足前不立项）· 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

- 2026-12-19 · 版本：0.1.0（稳定副本真实版本；`~/.agents/skills/keep-one-memory` 实际为 0.1.0，12-17 被通用安装器覆盖；仓库 `package.json` 为 0.1.1 含 `[未发布]` 段，稳定副本待用户决定是否 `kom setup` 自举；发布仓 tag v0.1.1 = c6a263f，本机指针指向稳定副本）
- 2026-12-19 · 宿主 hook 现状：`kom hook status` 发现 6 个宿主 · 开场已装 6 / 未装 0 / 失效 0 · 散场已装 4 / 未装 0（Trae CN / DSH 无 SessionEnd）；`~/.keep-one-memory/run/boot.jsonl` 已生成真实回执（含 Qoder CN hit=true）；本机 Kimi 为桌面版，走 `~/.agents/AGENTS.md` + 技能 junction，不读 `~/.kimi-code`。
- 2026-12-19 · 审计遗留：第三轮 0 项（F-14b / F-26 已修）；第四轮 20 卡已全部落地，批六 R1/ARCH-1/ARCH-2 于 0.0.81 收口；权威清单见 `.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 与 `research/kom-bug-arch-audit_final.md`（深度审计见 `.scratch/archive/2026-11-15-00-deep-audit.md`）。
