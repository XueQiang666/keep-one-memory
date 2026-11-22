# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时把未完成的旧焦点挪到「下一步」。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由 `kom tidy` 自动转存 open-loops-archive.md（recall 加载时自动跑，--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-11-22

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；换焦点时把未完成的旧焦点挪到「下一步」。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] 若接入发布流水线：优先 draft 存草稿再人工/程序分批提交，评估 @x1ah/fanqie-cli 或 fanqie-writer-mcp 的 dry_run+draft 模式（2026-11-22）

## 下一步
- （接自焦点 2026-11-22）2026-11-22 小浣熊桌面端会话加载机制取证：AGENTS.md 自动注入 + 记忆块注入已确认，无 hook 通道（待拍板是否更正 conventions 11-18 条目）
- （接自焦点 2026-11-22）按评审顺序开工批六（R1/ARCH-1/ARCH-2）：recall 复用 sizeOf 省 stat；ARCH-1 函数级 fenceStates 守卫启用；ARCH-2 前置 B45 已落地
- （接自焦点 2026-11-21）按评审顺序开工批六（R1/ARCH-1/ARCH-2）：recall.mjs 复用 sizeOf 省一次 stat；ARCH-1 ① 函数级 fenceStates 守卫（F1/F4 已合入，先红后绿条件满足，覆盖 trimDailyLog:291 与 trimLoopsBudget:490/509，③ underTmp 单点复查）；ARCH-2 依赖 B45（批一已落地，往返断言可启用）
- （接自焦点 2026-11-21）按评审顺序开工批二 F2 三张子卡：F2-a 错误分级表与库层抛错原语 → F2-b config 链迁移与 boot/recall 降级落点 → F2-c 其余模块迁移与入口收口
- （接自焦点 2026-11-21）按评审顺序开工批五（B42/B21）：doctor 交付物清单增 config.defaults.json → hooks/wire/install 共用 underTmp 单点并让 hooks 过 assertEditorWriteSafe
- （接自焦点 2026-11-21）按评审顺序开工批四（F3/B33/B32/B79）：度量与提案工具四修
- （接自焦点 2026-11-21）批二 F2 三张子卡（错误分级原语 → config 链迁移与 boot/recall 降级 → 其余模块与入口收口）：排在批四、批五之后（评审建议顺序，最侵入故靠后）
- （接自焦点 2026-11-21）按排期卡批一开工（F1/F4/B77/B45）✅ 已落地 0.0.66；F1/F4 已合入，ARCH-1 ① 的函数级 fenceStates 守卫可启用
- （接自焦点 2026-11-21）第四轮审计已交付并口径修订（16 项确认/5 项证伪，报告+排期卡 6 批 20 卡）→ 下一步 按排期卡批一（F1/F4/B77/B45 数据完整性与判定同源）开工修复，或先落 ARCH-1 表驱动守卫防同族再漏 → 依据: docs/issue/2026-11-21-00-bug-arch-backlog.md、research/kom-bug-arch-audit_final.md（2026-11-21）
- 第四轮审计修复（2026-11-21，16 项确认）：按排期卡批一 F1/F4/B77/B45（数据完整性与判定同源）开工，或先落 ARCH-1 表驱动守卫防同族再漏；B77 已在本场收尾真实触发（P5 旧焦点 ✅ 被误转 log 完成，未竟部分已捞回本区）· 依据: docs/issue/2026-11-21-00-bug-arch-backlog.md
- 漏检账本裁决（0.0.63 起自动起账）：真实零命中会自动落 `local/reflect/misses.jsonl`（无期望），status/reflect 提示待裁决——攒样本时逐条裁决“该不该找到”，该找到的补 `kom log` miss: 行；P1「≥20 例语义型漏检」靠它累积（口径见 decisions.md 2026-11-21）。当前账本 0 条待裁决，随真实使用自然累积。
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

- 版本 0.0.67；自测并行 3043 通过 / 0 失败（156.0s，6 worker），`npm run check` 89 / 89；质量闸 task 3/3 · canary 1/1 · neg 1/1（history 末行 v0.0.67）
- 现场：0.0.63–0.0.67 全部已提交并推送（远端 master = 2b2d6cf）；批一 d650d60 + 18f65d1，批三 2b2d6cf；push 前用 `git ls-remote origin refs/heads/master` 核对远端 HEAD，别只信本地 ahead 计数
- 宿主 hook 现状：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；Trae / Trae CN 只有 SessionStart（宿主无 SessionEnd 事件）；原配置备份在 `.keep-memory/local/hook-backup/`（gitignored）
- 本机 Kimi 是桌面版（Daimon bundle）不是 CLI：不读 `~/.kimi-code`、`config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写（`--target=kimi-code` 本机无法验证）；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），已实测生效
审计遗留：第三轮 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53，见 `docs/issue/2026-11-15-00-deep-audit.md`）；第四轮（2026-11-21）16 项确认待修（P1×3 / P2×11 / P3×2；排期 6 批 20 卡），权威清单与逐条证据见 `docs/issue/2026-11-21-00-bug-arch-backlog.md` 与 `research/kom-bug-arch-audit_final.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
