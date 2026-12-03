# 未竟事项（open-loops）

> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。
> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；
> 换焦点时把未完成的旧焦点挪到「下一步」。
> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目
> 由显式 `kom tidy` 转存 open-loops-archive.md（--days 默认 3；只搬不删，仅指本归档文件）。
> 最后更新：2026-12-03

## 当前焦点
> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；换焦点时把未完成的旧焦点挪到「下一步」。
> 推荐带水位的写法——批次 + 最后完成单元 + 版本/commit + 闭环残留 + 下一步 + 权威文档指针：
> `- [ ] S12 P2-A：W9 ✅(0.0.204，排期回写待补) → 下一步 W10 连接生命周期三收口（详见 <排期文档> §17）`
- [ ] HM 四卡全部完成并双推，发布仓 v0.0.116 tag/Release 与 CI 均已落地；无在办事项，待下一批指令（2026-12-03）

## 下一步
- （接自焦点 2026-12-03）HM 四卡已全部完成、已提交并双推（开发仓 gitee 与发布仓 GitHub 0.0.116，CI 全绿）；下一步按需打 v0.0.116 tag/Release 或开新批次
- （接自焦点 2026-12-03）HM-04 已完成待提交（v0.0.116，HM 四卡全部结卡）；下一步按需提交/发布
- （接自焦点 2026-12-03）HM-03 已提交（v0.0.115，5 笔，未推送）→ 下一步 HM-04 决策/日志 commit 锚点（锚点范围待 owner 拍板）
- （接自焦点 2026-12-03）HM-03 已完成待提交（v0.0.115）；下一步 HM-04 决策/日志 commit 锚点（锚点范围待 owner 拍板）
- （接自焦点 2026-12-03）待用户令：提交 v0.0.114；或继续 HM-03 经验条目层
- （接自焦点 2026-12-03）待用户令：提交 v0.0.113（代码/文档/CHANGELOG/quality 记录）；或继续 HM-02 任务连续性基准
- （接自焦点 2026-12-03）待用户令：提交开发仓两处改动（scripts/export-release.mjs、docs/release/README.md）；可选社区健康项（CONTRIBUTING/issue 模板/Dependabot）
- （接自焦点 2026-12-03）开发仓与发布仓均已推送完成（gitee 4586105 / GitHub 7d9ef5b，CI 六 job 全绿）；下一步待用户令：处理排期文档第六节未覆盖项（Node 18/POSIX CI、断电持久性、真实并发压测、宿主真机验证），或新需求
- （接自焦点 2026-12-03）开发仓 4 笔提交（c6e53a5/019c1e1/9138ad2/e7299de）待推 origin(gitee)；发布仓已推到 GitHub 且 CI 全绿；下一步待用户令：推开发仓、或处理排期文档第六节未覆盖项（Node 18/POSIX CI、断电持久性、真实并发压测、宿主真机验证）
- （接自焦点 2026-12-03）发布准备二 ✅(0.0.111，交付物白名单收窄 157→112 + 组 195 + export-release 导出独立发布仓 + docs/release 文档；未提交) → 下一步待用户令：提交推送开发仓，或按其令导出发布仓并推送 GitHub
- （接自焦点 2026-12-03）全部排期工作已交付并推送（远端 50080c3）；下一步待用户令：处理排期文档第六节未覆盖项（Node 18／POSIX CI、断电持久性、真实并发压测、宿主真机验证），或新需求
- （接自焦点 2026-12-03）阶段一至五 + 0.0.108 复审修复 + 0.0.109 CR-019 低风险项均已完成并提交未推送（最新 c50d2ae）；下一步待用户令：推送 origin/master，或继续处理排期文档第六节未覆盖项（Node 18／POSIX CI、断电持久性、真实并发压测、宿主真机验证）
- （接自焦点 2026-12-03）复审修复 ✅(0.0.108，74d5eb2，已提交未推送) → 阶段一至五与复审发现全部收口；待用户令：推送或继续新工作（依据 docs/plan/2026-12-02-code-review.md §5.5）
- （接自焦点 2026-12-02）阶段五 ✅(0.0.107，178e7ba) → 计划一至五阶段全部完成；无阶段六，待 owner 决定发布/新审查（当前未推送）
- （接自焦点 2026-12-02）阶段四 ✅(0.0.106，ab06e46，CR-013/CR-016/CR-017/CR-008/CR-015 已验收且已提交未推送) → 下一步阶段五 CR-010→CR-018（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）（2026-12-02）
- （接自焦点 2026-12-02）阶段三 ✅(0.0.105，5391c39，CR-006/CR-011/CR-012/CR-009/CR-014 已验收且已提交未推送) → 下一步阶段四 CR-013→CR-016→CR-017→CR-008→CR-015（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）阶段三 ✅(0.0.105，已验收待提交) → 下一步阶段四 CR-013→CR-016→CR-017→CR-008→CR-015（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）阶段二 ✅(0.0.104，e3c68da，CR-002/CR-005/CR-003 已验收且已提交未推送) → 下一步阶段三 CR-006→CR-011→CR-012→CR-009→CR-014（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）阶段二 ✅(0.0.104，CR-002/CR-005/CR-003 已验收，待提交) → 下一步阶段三 CR-006→CR-011→CR-012→CR-009→CR-014（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）阶段一 ✅(0.0.103，fb5f212，CR-007/CR-001/CR-004 已验收且已提交未推送) → 下一步阶段二 CR-002→CR-005→CR-003（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）阶段一 ✅(0.0.103，CR-007/CR-001/CR-004 已验收，提交见 git log) → 下一步阶段二 CR-002→CR-005→CR-003（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）阶段一 ✅(0.0.103，CR-007/CR-001/CR-004 已验收，待提交) → 下一步阶段二 CR-002→CR-005→CR-003（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）阶段一 CR-007/CR-001/CR-004 已修复 0.0.103（并行全量 3755/0；串行全量复验中）→ 串行通过后回填提交，再接阶段二 CR-002→CR-005→CR-003（依据 docs/plan/2026-12-02-code-review.md §三/§5.2）
- （接自焦点 2026-12-02）等用户令开工阶段一：CR-007→CR-001→CR-004；三项裁定已入卡（CR-003 fail closed、CR-015 根文件、CR-012 仅 --out -），开工令未下，代码未动
- （接自焦点 2026-12-02）等用户令：按复审建议先修文档瑕疵（CR-005 级别与 unsetParam 覆盖面优先），再按阶段一 CR-007→CR-001→CR-004 开工；接力棒旧顺序（CR-004 在末位）以文档 5.2 为准
- （接自焦点 2026-12-02）等待用户决定是否按审查报告 P1 批次修复（CR-007→CR-001→CR-002→CR-005→CR-003→CR-004）
- （接自焦点 2026-12-02）等用户令是否提交 0.0.102；华为码道拷贝已过期（5 处）待 install --link 重铺；通用 .agents 技能链接仍未建
- （接自焦点 2026-12-02）重启或刷新码道确认技能列表显示 keep-one-memory；之后可修 INDEX.md 死链与接力棒旧条目漂移
- （接自焦点 2026-12-02）0.0.102 已提交推送（a36b1fe）；下一步可选：修 INDEX.md 死链与接力棒旧条目漂移
- （接自焦点 2026-12-02）等用户令是否提交 0.0.101；可选下一步：脚本全表也下沉，入口再瘦身
- （接自焦点 2026-12-02）等用户令：后续是否把仍指向仓库本体的老 junction 统一改挂 dist/skill；或继续日常迭代（既有两条告警：INDEX.md 死链、接力棒旧条目漂移）
- （接自焦点 2026-12-01）等用户确认 0.0.100 是否提交推送；后续可考虑把已指向仓库本体的老 junction 统一改挂 dist/skill
- （接自焦点 2026-12-01）等用户重启华为码道确认技能列表是否出现；若仍不显示，补 skills.local.json 登记（schema 已逆向：skill_id/skill_name/name_zh/name_en/description_zh/description_en/install_source/source/labels/version）。0.0.99 未提交，等提交令。
- （接自焦点 2026-12-01）等用户刷新控制台验收
- （接自焦点 2026-12-01）等用户令提交/推送 0.0.97；控制台修复计划待用户确认应用（华为码道 skill-link）
- （接自焦点 2026-12-01）0.0.96 已推送（4c16b7f..c81a42b，11 提交）；R7 清债计划全部收口无遗留，回到日常迭代
- （接自焦点 2026-11-28）等用户令：推送 0.0.96；R7 无遗留卡，下一焦点回到日常迭代或新一轮审查
- （接自焦点 2026-11-28）等用户令：推送 0.0.95；之后 R7-07 起的 P3 清债（12 张卡）ready-for-agent，可分批开工
- （接自焦点 2026-11-28）等用户令：批二 R7-04 hooks 拆分（妙手/TOML 先出）→ R7-05 reflect 共享解析快照 → R7-06 grep 断言改行为断言（批二内 R7-16 阻塞于 R7-04）；或先推送 0.0.94
- （接自焦点 2026-11-28）等用户令开工：先跑 R7-T01 静机复跑定性，再进批一（R7-01 pending 原子写 / R7-02 lock 释放报账 / R7-03 harvest 正则，搭车 R7-08、R7-14）
- （接自焦点 2026-11-28）等用户令：P2 批次整改（pending 换 writeText、lock release 显式报账、harvest 正则扩展）或先立排期卡
- （接自焦点 2026-11-28）等用户在新会话试用 matt 技能；若还需 .agents/skills 或其他宿主目录镜像，同法补 junction 即可
- （接自焦点 2026-11-28）控制台 UI 静态稿已交付；下一步等用户确认“精密仪器”提案或提出修改意见，确认后再落地产品样式
- （接自焦点 2026-11-27）动态记忆看板 0.0.93 已推送；下一步等用户重启控制台验收或新令
- （接自焦点 2026-11-27）动态记忆看板已交付 0.0.93（未提交未推送）；下一步等用户评审或提交令
- （接自焦点 2026-11-27）部署治理批完成；下一步等用户重启妙手验证回执，或处理 fanqie-pure-novel 登记定位
- （接自焦点 2026-11-27）K-D01–K-D03 已修复 0.0.92；下一步等用户令推送或继续 lens 整改
- （接自焦点 2026-11-27）WorkBuddy 付费技能适配分析完成：暂不上架；下一步等用户令，先向平台确认 Node/本地文件/云端边界，再评估 WorkBuddy 专用窄包与隐私授权方案。
- （接自焦点 2026-11-26）写者登记收敛已推送 0.0.91（e8c6d90，3613/0 并行+串行）：下一步等用户令，继续 Ubuntu CI 或其他实机验证 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §七
- （接自焦点 2026-11-26）写者登记双点收敛已落地 0.0.91（3613/0 并行+串行，无 flaky）：下一步等用户令提交推送，或继续 Ubuntu CI / 其他实机验证 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §七
- （接自焦点 2026-11-26）写者登记评审已出结论：下一步等用户令，删除入口 WRITER_RULES 并把登记下沉到真实写盘点，kind 改必填 → 依据: scripts/kom.mjs:124-147 与 scripts/lib/memory.mjs:316
- （接自焦点 2026-11-26）reflect.mjs 拆分已推送 0.0.90（775666f，1098→92 行）：下一步等用户令评审写者登记入口/模块双点收敛 → 依据: scripts/kom.mjs 与 scripts/lib/loops.mjs / batch.mjs
- （接自焦点 2026-11-26）reflect.mjs 拆分已落地 0.0.90（1098→92 行，3600/0 并行+串行）：下一步等用户令评审写者登记入口/模块双点收敛 → 依据: scripts/kom.mjs 与 scripts/lib/loops.mjs / batch.mjs
- （接自焦点 2026-11-26）R6 排期卡已收尾，reflect.mjs 拆分评审已出结论：下一步等用户令，按 supersede → eval/replay → governance → project core 顺序实施 → 依据: scripts/lib/reflect.mjs 与 .scratch/archive/2026-11-26-00-review-remediation-backlog.md §六
- （接自焦点 2026-11-26）R6 全部代码已推送 0.0.89（d5bc618，3600/0 并行+串行）：下一步确认 R6-T01 Ubuntu CI，再回到 reflect.mjs 拆分与写者登记收敛评审 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §六
- （接自焦点 2026-11-26）R6 全部代码完成 0.0.89（3600/0 并行+串行，无 flaky）：下一步等用户令提交推送，并确认 R6-T01 Ubuntu CI → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §六
- （接自焦点 2026-11-26）批一、批二已推送 0.0.88（2f1a00c）：下一波开工批三 R6-07 焦点围栏引用行与 R6-08 目录链接回滚 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §五 批三
- （接自焦点 2026-11-26）批二代码完成 0.0.88（3595/0 并行+串行，无 flaky）：下一步等用户令，提交推送后开批三 R6-07 焦点围栏与 R6-08 目录链接回滚 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §五 批三
- （接自焦点 2026-11-26）批一代码完成 0.0.87（R6-03 已闭环，R6-T01 待 Ubuntu CI）：下一步等用户令，提交推送后开批二 R6-04 归档 pending 收敛 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §五 批二
- （接自焦点 2026-11-26）R6-02 已落地并推送 0.0.86（0eba790）：下一波开工批一剩余 R6-03 宿主事务只回滚已应用变更与 R6-T01 Ubuntu CI 链接用例 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §五 批一
- （接自焦点 2026-11-26）R6-02 已落地 0.0.86（3582/0 并行+串行，无 flaky）：下一步等用户令按批一修 R6-03 宿主事务只回滚已应用变更 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §三 R6-03
- （接自焦点 2026-11-26）R6-01 已落地并推送 0.0.85（fb312d9，3576/0 并行+串行）：下一步等用户令按批一修 R6-02 关联层真实路径越界 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §三 R6-02
- （接自焦点 2026-11-26）R6-01 已落地 0.0.85（3576/0 并行+串行，无 flaky）：下一步等用户令按批一修 R6-02 关联层真实路径越界 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §三 R6-02
- （接自焦点 2026-11-26）0.0.84 复审修复排期已落档（R6-01–08 + R6-T01–T03）：下一步等用户令，按批一先修 R6-01/02/03/T01 → 依据: .scratch/archive/2026-11-26-00-review-remediation-backlog.md §二/§五
- （接自焦点 2026-11-26）0.0.84 复审已确认 8 个新问题：下一步先修 3 个高严重度项（配置注入边界、关联层真实路径越界、宿主事务回滚），再补归档/观测账/JSONL 回归与 Ubuntu CI → 依据: .scratch/archive/2026-11-25-00-security-injection-backlog.md §八（2026-11-26）
- （接自焦点 2026-11-26）0.0.84 已提交推送：下一步评审并立项 reflect.mjs 巨模块拆分与写者登记双点收敛
- （接自焦点 2026-11-26）S1-A/S1-B 0.0.83 已提交推送（9080ccf / 0d4aef1，master 0/0）：下一步补真实宿主会话、真实终端偏好批准与本机存量凭据扫描 → 依据: .scratch/archive/2026-11-25-00-security-injection-backlog.md §七
- （接自焦点 2026-11-25）妙手接入 ✅(0.0.82，双账号配置与 3409/0 回归通过；功能提交 4e1559b 已推送) → 下一步实机验证 chat.before 注入 recall/log；当前 API 无 cwd，chat.after 不自动 capture（详见 log/2026-11-25.md 14:57）
- [ ] 确认新会话 SessionStart 注入是否生效；Qoder CN 已验证，其余宿主待实机核对。
- （接自焦点 2026-11-24）若接入发布流水线：优先 draft 存草稿再人工/程序分批提交，评估 @x1ah/fanqie-cli 或 fanqie-writer-mcp 的 dry_run+draft 模式（2026-11-22）
- [ ] 待跟进（2026-11-22 快照转存）：2026-11-22 小浣熊桌面端会话加载机制取证：AGENTS.md 自动注入 + 记忆块注入已确认，…（全文 open-loops-archive.md）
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

- 版本 0.0.112（修复 CI 里 actions/setup-node 的 commit SHA 拼错——从 0.0.84 起就错，GitHub Actions 六个 job 全卡在 Set up job；新增 scripts/check-actions.mjs + .github/actions-lock.json 离线校验，npm run check 已串联。上一版本 0.0.111 为交付物白名单收窄 157→112、守卫组 195、export-release 导出独立发布仓）。hook status 14 个宿主配置已装（含妙手双账号；Trae / DSH 无 SessionEnd）
- RT-3 实机现状：Qoder CN 回执运行正常；妙手双账号 App Extension 已启用但尚无会话回执，当前公开 API 无项目 cwd，实机仅能验证 chat.before 注入 recall/log 指令，chat.after 不自动 capture；其余有 SessionStart 的宿主仍显示“已配置、未验证”，DSH 保持只读不可写。
- 实机证据：Qoder CN SessionStart 注入已确认；Qoder / CodeBuddy / WorkBuddy AI 的 SessionEnd 待真实退出应用核对；未收尾率自 0.0.76 起按会话判定，可作为判据（`unknown` / `ambiguous` 不计入分母）
- 宿主 hook 现状：WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder / Qoder CN / Kimi Code 装 SessionStart + SessionEnd；妙手双账号装 App Extension `chat.before` / `chat.after`；Trae / Trae CN / DSH 只有 SessionStart（前三者宿主无 SessionEnd，DSH 只读注入）。妙手备份在全局层 `local/console-backup/`，原 hook 备份在 `.keep-memory/local/hook-backup/`（均 gitignored）
- 本机 Kimi 是桌面版（Daimon bundle）不是 CLI：不读 `~/.kimi-code`、`config.toml` 每次启动被 `syncDaimonKimiCodePrivateConfig` 重写（`--target=kimi-code` 本机无法验证）；本机注入走 `~/.agents/AGENTS.md` + 技能 junction（`D:\KimiData\daimon-share\daimon\skills\keep-one-memory`），已实测生效
审计遗留：第三轮 0 项（F-14b / F-26 已修，0.0.54 / 0.0.53，见 `.scratch/archive/2026-11-15-00-deep-audit.md`）；第四轮 20 卡已全部落地，批六 R1/ARCH-1/ARCH-2 于 0.0.81 收口；权威清单见 `.scratch/archive/2026-11-21-00-bug-arch-backlog.md` 与 `research/kom-bug-arch-audit_final.md`——此行不写日期，避免被 tidy 当过期现场条目转走。
