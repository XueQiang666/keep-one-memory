# 14：流程卫生——归档规则与归档

Status: ready-for-agent
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** `docs/agents/issue-tracker.md` 写明归档规则：卡 `resolved` 且所属 spec 收口后，整个目录移入 `.scratch/archive/`（触发条件、谁来移、移到哪）。按规则归档已收口的三个目录：召回与经验沉淀复盘、Hy-Memory 借鉴、R7 审查修复。把过度设计整改排期表内的状态列与正文对齐。

对应用户故事：spec 第 30 条。纯文档与文件移动，不升版。

- [ ] `issue-tracker.md` 含归档规则，措辞与现有约定一致；
- [ ] 三个目录整体移入 `.scratch/archive/`，目录内文件逐字节不变；移动前向用户列清单并取得确认；
- [ ] 仍开着的目录（使用缺口 UG、召回诊断）不动；
- [ ] 排期文档的状态列与小节、回填表一致；
- [ ] INDEX、接力棒以及本 effort 的 spec 与卡里指向被移动目录的引用改指新位置，无死链。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。24 张卡无一归档、其中 19 张已 resolved，见 spec「证据台账 · 跟踪器」。
- 移动目录是不可逆动作，走确认门。
