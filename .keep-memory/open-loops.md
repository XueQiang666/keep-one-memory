# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时把未完成的旧焦点挪到「下一步」。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由 `kom tidy` 自动转存 open-loops-archive.md（recall 加载时自动跑，--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-11-24

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；换焦点时把未完成的旧焦点挪到「下一步」。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] 批二待用户令开工：RT-1 注入载荷口径（含 RT-2 已备好的会话记录可复用）、RT-5 观测账健康面、RT-3 宿主回执（RT-3 依赖 RT-2，已解锁）（2026-11-24）

## 下一步
- （接自焦点 2026-11-24）批一已完工（0.0.76/0.0.77，未提交）；下一批待用户令：批二 RT-1 注入载荷口径 + RT-5 观测账健康面 + RT-3 宿主回执（RT-3 依赖 RT-2，已解锁）
- （接自焦点 2026-11-24）批一待用户令开工：先 RT-2 会话级散场证据、再 RT-4 接力棒漂移检查（每卡先落负向探针按红绿）；排期文档修订已落笔、与代码同样未提交，commit 等用户令（详见 docs/issue/2026-11-24-00-runtime-trust-remediation-backlog.md §二/§四）
- （接自焦点 2026-11-24）批一 RT-2 散场证据 + RT-4 漂移检查（待用户令开工）；排期文档引用修订是否落笔待用户确认
- （接自焦点 2026-11-24）运行时可信度修复排期待评审：RT-1–RT-6 已落档（未提交，0.0.75，HEAD 7f5b2be）→ 批一先 RT-2 散场证据 + RT-4 接力棒漂移检查（详见 docs/issue/2026-11-24-00-runtime-trust-remediation-backlog.md §二/§四）
- [ ] 开工批一：先 RT-2 会话级散场证据，再 RT-4 接力棒漂移检查；每卡先落负向探针，按 Matt/TDD 红绿；RT-3 等 RT-2，RT-1/RT-5 可并行 · 依据: docs/issue/2026-11-24-00-runtime-trust-remediation-backlog.md §二/§四
- [ ] 现场未提交：新增排期文档 + .keep-memory/INDEX.md、log/2026-11-24.md、open-loops.md；换编辑器后不要丢文档或重排，commit 等用户令
- [ ] 确认新会话 SessionStart 注入是否生效；Qoder CN 已验证，其余宿主待实机核对。
- （接自焦点 2026-11-24）若接入发布流水线：优先 draft 存草稿再人工/程序分批提交，评估 @x1ah/fanqie-cli 或 fanqie-writer-mcp 的 dry_run+draft 模式（2026-11-22）
- （接自焦点 2026-11-22）2026-11-22 小浣熊桌面端会话加载机制取证：AGENTS.md 自动注入 + 记忆块注入已确认，无 hook 通道（待拍板是否更正 conventions 11-18 条目）
- （接自焦点 2026-11-22）按评审顺序开工批六（R1/ARCH-1/ARCH-2）：recall 复用 sizeOf 省 stat；ARCH-1 函数级 fenceStates 守卫启用；ARCH-2 前置 B45 已落地
- 第四轮审计修复（2026-11-21，16 项确认）：按排期卡批一 F1/F4/B77/B45（数据完整性与判定同源）开工，或先落 ARCH-1 表驱动守卫防同族再漏；B77 已在本场收尾真实触发（P5 旧焦点 ✅ 被误转 log 完成，未竟部分已捞回本区）· 依据: docs/issue/2026-11-21-00-bug-arch-backlog.md
- 漏检账本裁决（0.0.63 起自动起账）：真实零命中会自动落 `local/reflect/misses.jsonl`（无期望），status/reflect 提示待裁决——攒样本时逐条裁决“该不该找到”，该找到的补 `kom log` miss: 行；P1「≥20 例语义型漏检」靠它累积（口径见 decisions.md 2026-11-21）。当前账本 1 条待裁决（2026-11-22「番茄 上传 接口 批量」，查询早于答案落盘），随真实使用自然累积。
- 宿主级 SessionEnd 触发核对（需用户本人操作，API stop 不算）：Qoder CN 已验证；Qoder / CodeBuddy / WorkBuddy AI 三台待实测——会话需先动过共享记忆再真实退出应用（touched 门），之后看 `local/pending/<日期>.json` 的 runs/lastAt 是否推进。
- paraphrase / 向量前置：题集 28 题（20 正 / 8 负，R@5 0/20 · negFp 0 · 控制跑 1.000）；清单见 `docs/plan/2026-11-20-option-a-preconditions.md`——方案 A 已 P6 出局（0.0.64）、P5/P7 已收口，向量判据仍须三条同时满足（语义漏检≥20 / paraphrase R@5<70% / glossary 补救率<30%），P1 样本靠自动起账累积。
- A 重开条件（冻结中）：先候选面截断方案（放宽后候选≤BM25_MAX_DOCS 或分层打分）→ 再 P0 增量证据 → P5 选项一作为子任务落地（见 docs/plan/2026-11-21-p5-glossary-expansion-coupling.md）。未满足前不立项。

## 悬而未决

- [ ] P2-1 发布前置：许可证（MIT / Apache-2.0）与 `files` / `bin` 白名单——已拍板暂不发布，启用前需重定 · 提出于 2026-11-18
- [ ] Stop 钩子取舍观察：约 2026-12-02 前统计未收尾率（`unflushed=true` 场次 ÷ 有散场取证场次），≥3 场且 ≥20% 重开评估窄形态（决策见 decisions.md 2026-11-18）· 提出于 2026-11-18
- [ ] B1 暴露量证伪复盘（自我反省评审档 §4 B1：14 天 / 20 篇门槛）——数据积累型，非编码任务，约 2026-11-29 后回看 · 提出于 2026-11-20
- [ ] 条件项未触发不开工：M1 只读 MCP / M2 只读 MCP / C2 语义索引三条触发条件见 docs/plan/2026-11-20-mcp-integration-recheck.md §条件项（未满足前不立项）· 提出于 2026-11-20
- [ ] `cross.pairwiseMaxEntries` 默认 2000 是临时护栏，等真实大登记册样本再定值（不阻塞，挂账见 CR-7）· 提出于 2026-11-20

## 备注 / 现场状态

- 版本 0.0.77；HEAD 7f5b2be、远端已同步（ahead 0）；工作树未提交：批一代码（RT-2/RT-4）+ 排期文档 + 3 个记忆文件（INDEX / log / open-loops）；doctor 现报 1 项（接力棒漂移，本行修正后自清），hook status 11 个宿主配置已装（Trae / DSH 无 SessionEnd）
- 实机证据：Qoder CN SessionStart 注入已确认；Qoder / CodeBuddy / WorkBuddy AI 的 SessionEnd 待真实退出应用核对；未收尾率自 0.0.76 起按会话判定，可作为判据（`unknown` / `ambiguous` 不计入分母）
- 宿主 hook 现状：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；Trae / Trae CN / DSH 只有 SessionStart（前三者宿主无 SessionEnd，DSH 只读注入）；原配置备份在 `.keep-memory/local/hook-backup/`（gitignored）
- 本机 Kimi 是桌面版（Daimon bundle）不是 CLI：不读 `~/.kimi-code`、`config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写（`--target=kimi-code` 本机无法验证）；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），已实测生效
审计遗留：第三轮 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53，见 `docs/issue/2026-11-15-00-deep-audit.md`）；第四轮 20 卡中批一至批五已落地（0.0.66–0.70），仅批六 R1/ARCH-1/ARCH-2 待排；ARCH-1 须在本轮 RT-2/RT-4/RT-5 合入后补新增不变量，权威清单见 `docs/issue/2026-11-21-00-bug-arch-backlog.md` 与 `research/kom-bug-arch-audit_final.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
