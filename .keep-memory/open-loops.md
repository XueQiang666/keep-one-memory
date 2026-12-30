# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时旧焦点默认进当日 log「换防」（--keep-old 以换防快照留在「下一步」，--done 或完成态进「完成」）。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由显式 `kom tidy` 转存 open-loops-archive.md（--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-12-30

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；旧焦点默认进当日 log「换防」（--keep-old 留下一步，--done 进完成）。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] 验证 0.1.14 本机生效：pi 里 /reload 或重启后新开会话核对 kom-boot 注入与散场 capture；kom hook status --target=pi 应指向稳定副本 ~/.agents/skills/keep-one-memory/scripts/kom.mjs（2026-12-30）

## 下一步
- [ ] PI-Desktop 新开会话核对开场记忆注入
- [ ] 会话交接与过程上下文（2026-12-20 立卡）：`.scratch/session-handoff/spec.md` — 01 handoff 脚手架 ✅（resolved，自测组 259）→ 02 recall 放宽结论注入 ✅（resolved，自测组 260）→ 03 decisions 可见性 ✅（A+B，resolved，自测组 261）；三卡全部收口，后续按需另立卡

## 悬而未决

- [ ] npm 发布前置（原 P2-1）：MIT 许可证与仓库元数据已于 2026-12-03 落地，仅剩 npm 发布暂缓；启用前需重定 `files` / `bin` 白名单与包名可用性 · 提出于 2026-11-18，改写于 2026-12-19
- [ ] 条件项未触发不开工：M1 只读 MCP / M2 只读 MCP / C2 语义索引三条触发条件见 docs/plan/2026-11-20-mcp-integration-recheck.md §条件项（未满足前不立项）· 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

