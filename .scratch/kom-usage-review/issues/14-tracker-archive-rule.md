# 14：流程卫生——归档规则与归档

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** `docs/agents/issue-tracker.md` 写明归档规则：卡 `resolved` 且所属 spec 收口后，整个目录移入 `.scratch/archive/`（触发条件、谁来移、移到哪）。按规则归档已收口的三个目录：召回与经验沉淀复盘、Hy-Memory 借鉴、R7 审查修复。把过度设计整改排期表内的状态列与正文对齐。

对应用户故事：spec 第 30 条。纯文档与文件移动，不升版。

- [x] `issue-tracker.md` 含归档规则，措辞与现有约定一致；
- [x] 三个目录整体移入 `.scratch/archive/`，目录内文件逐字节不变；移动前向用户列清单并取得确认；
- [x] 仍开着的目录（使用缺口 UG、召回诊断）不动；
- [x] 排期文档的状态列与小节、回填表一致；
- [x] INDEX、接力棒以及本 effort 的 spec 与卡里指向被移动目录的引用改指新位置，无死链。

## Answer

2026-12-19 完成；纯文档与文件移动，按仓库版本规则不升版本（维持 `0.1.1`）。

- `docs/agents/issue-tracker.md` 新增「归档」节：写明触发条件（目录内全部卡 `resolved` 且 spec 收口）、执行者与确认门（移动前列清单并取得用户确认）、落点（`.scratch/archive/<feature-slug>/` 原样移动、文件逐字节不变）及归档后只读与引用改指规则。
- 用户 2026-12-19 确认后，将三个已收口目录整体移入 `.scratch/archive/`：`recall-capture-remediation/`（13 文件）、`hy-memory-borrow/`（5 文件）、`r7-review-remediation/`（1 文件）；移动前后 19 个文件 sha256 逐一一致。仍开着的 `kom-usage-gaps/` 与 `recall-capture-diagnosis/` 未动。
- `docs/plan/2026-12-13-overdesign-remediation-roadmap.md` 的 O-07 / O-08 / O-09 状态列由「待启动」对齐为「已完成（2026-12-13）」（O-08 保留 CI 矩阵实跑待推送后验证的残留说明），与正文及回填表一致。
- 本 effort `.scratch/kom-usage-review/spec.md` 与 `issues/05-write-guard-scope-to-rewritten-file.md` 中指向 `recall-capture-remediation` 的引用改指 `.scratch/archive/...`；INDEX 与接力棒无旧路径引用；全仓活跃文件 grep 无残留死链（历史日志保留原文）。
- 验证：`npm run check` 169/169；移动文件 sha256 校验一致。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。24 张卡无一归档、其中 19 张已 resolved，见 spec「证据台账 · 跟踪器」。
- 移动目录是不可逆动作，走确认门。
- 2026-12-19：用户确认归档三目录后完成移动与引用改指。
