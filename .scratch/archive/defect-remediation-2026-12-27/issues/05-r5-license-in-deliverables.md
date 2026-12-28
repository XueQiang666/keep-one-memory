# 05：R5 稳定副本与构建产物补 `LICENSE`（阶段二）

Status: resolved
Type: task
Blocked by: 无（可立即开始；建议在 02 之后，同改交付拷贝模块）
优先级：P1
阶段：二

**要构建什么：** 通过 npx 自举到 `~/.agents/skills/keep-one-memory` 的稳定副本与 `kom build` 的产物都带上 `LICENSE`，与技能指令文件声明的 `license: MIT` 对得上；发布仓导出的内容不因此多出重复项，npm 包白名单不动。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R5」。
落点：交付物白名单；发布仓导出的显式补件表；交付计数类守卫；自测；`CHANGELOG.md` `## [未发布]`。
测试缝：A（CLI 子进程缝，`kom build`）+ C（既有交付物守卫）。

## 验收标准

- [x] 许可文件进入交付物清单；`kom build` 后 `dist/skill/LICENSE` 存在且内容与仓库一致（MD5 相同，交付物 138）。
- [x] 定向断言：交付清单含许可文件（`195 清单含 LICENSE`）；构建产物根目录有许可文件（`195 安装包含 LICENSE` + 内容一致）。
- [x] 发布仓导出的显式补件表同步去重，导出结果与改前逐文件一致（交付物 +1、补件 -1，总数不变）。
- [x] 交付计数类守卫（组 195、泄漏检查 `groups-ah`）同步更新而不是绕过；npm 包的 `files` 白名单不动。
- [x] 技能指令文件的 `license` 声明不变（`license: MIT` 保留）；`skills-ref` 本机未安装，未改 SKILL.md frontmatter，校验无回归。
- [x] 改动写入 `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：实现完成。`DELIVERABLE_FILE_RE` 增 `LICENSE`；`export-release.mjs` 补件表移除 LICENSE（交付物 137→138、补件 9→8，导出文件集与总数不变）；组 195 把 LICENSE 移入运行时白名单并加 3 条断言（清单含 LICENSE、`dist/skill/LICENSE` 存在且内容与仓库一致）。`npm run check` 227/227、组 195 104/0、全量 6922/0。npm `files` 本已含 LICENSE 未动；`skills-ref` 本机未安装（npx 被 PowerShell 执行策略拦），未改 SKILL.md frontmatter，校验无回归。
- 2026-12-27：两轴复审后补：`export-release.mjs` 顶部注释同步（LICENSE 已进交付白名单、不再列补件）；CHANGELOG 改为「导出总数不变（交付物 137→138、补件 9→8）」。
