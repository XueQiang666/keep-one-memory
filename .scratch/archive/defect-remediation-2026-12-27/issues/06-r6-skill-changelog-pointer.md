# 06：R6 技能指令文件的变更历史指针（阶段二）

Status: resolved
Type: task
Blocked by: 无（可立即开始）
优先级：P2
阶段：二

**要构建什么：** 技能指令文件不再把「版本与变更历史」指向一个安装副本里不存在的文件：措辞改为指向发布仓（或仓库）并注明安装副本不含。中英两份同步，agent 照着指针读不会再扑空。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R6」。
落点：`SKILL.md`、`SKILL.en.md` 的指针句；文档锚定；`CHANGELOG.md` `## [未发布]`。
测试缝：C（既有文档锚定：体积上限与中英同构守卫）。

## 验收标准

- [x] `SKILL.md` 与 `SKILL.en.md` 的变更历史指针不再声称安装副本里有 `CHANGELOG.md`；两份措辞对应（发布仓 + 安装副本不含）。
- [x] 技能指令文件仍 ≤8KB（SKILL.md 8171B / SKILL.en.md 8166B），中英同构守卫（组 104）全绿；`skills-ref` 本机未安装，未改 frontmatter 无回归。
- [x] 既有逐字锚定（组 104 / 组 m 的「指向 CHANGELOG.md」）不受影响；组 104 新增断言：指针须明确注明发布仓与安装副本不含（中英）。
- [x] 改动写入 `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：实现完成。中英指针改为「见发布仓 `CHANGELOG.md`（安装副本不含）」/「`CHANGELOG.md` (release repo; not in installed copy)」，两份对应；为守 `SKILL.md` 8KB 上限，把 RECALL 步与「输出标准」重复的三句话清单压缩为「见输出标准」（中英同步），改后 SKILL.md 8171B / SKILL.en.md 8166B（均 ≤8192）；组 104 增 2 条中英定向断言。`npm run check` 227/227、组 104 31/0、全量 6924/0。`skills-ref` 本机未安装（npx 被 PS 执行策略拦），未改 frontmatter、无回归。
- 2026-12-28：子代理两轴复审补记：为守 8KB 上限压缩 RECALL 简报句（中英同步）与组 279 CHANGELOG 守卫放宽为全文 `/rej:/`（单列 `### 修复` 条目）属本批附带改动，经判断保留，已在 spec.md Comments 与本条登记。
