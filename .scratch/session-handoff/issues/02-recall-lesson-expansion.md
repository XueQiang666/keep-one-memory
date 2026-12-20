# 02：recall 放宽「结论 / 踩坑」注入

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 把 `recall` 近 7 天摘要里的 LESSON 从「每天 1 条、截 70 字」放宽：最近 1 篇日志取全部「结论 / 踩坑」条目（带上限），更早的日期每天仍取 1 条；「另有 N 条未注入」给出可读路径（当日日志文件路径或 `kom search --scope logs`）。

对应 spec：`../spec.md` 卡 02。

落点：`scripts/lib/recall.mjs`（LESSON 提取与注入）、`config.defaults.json`（新增条数 / 字节上限）、`references/recall-protocol.md`、`CHANGELOG.md` `[未发布]`、自测组（更新既有组 125）。

## 目标

1. 最近 1 篇日志的「结论 / 踩坑」全部进摘要（单条仍 70 字截断），总条数上限默认 6（`config` 可调），超出部分给「另有 N 条未注入」计数与读取路径。
2. 更早的 7 天窗口仍每天 1 条，保持现有行为。
3. 总注入字节受既有预算约束；超预算按既有折叠口径处理，不挤占必读集。

## 验收标准

- [x] 当日日志有 5 条结论时，recall 输出 5 条 LESSON；8 条时输出 6 条 + 「另有 2 条未注入」计数与读取路径。
- [x] 更早日期仍每天 1 条；0 条 / 结论段空时既有分母提示不变。
- [x] 注入增量 ≤ 配置上限（默认 6 条 × 70 字）；不破坏既有预算 / 折叠口径。
- [x] 既有组 125 断言按新口径更新；全量自测零回归。
- [x] 文档同步（`references/recall-protocol.md`、`CHANGELOG.md` `[未发布]`）；不升版本、不自动提交。

## Comments

- 2026-12-20：落卡。依据：`recall.mjs` 近 7 天摘要每天只取 1 条、截 70 字；2026-12-12 诊断 §零 #4（45% 结论段为空）。

## Answer

2026-12-20 完成，自测组 260（新增）+ 组 125 / 210 按新口径更新；全量 `npm test` 5665 通过 / 0 失败。

落点与最终形状：
- `scripts/lib/recall.mjs`：近 7 天摘要先收集窗口内日报（升序），`latestDay` 取最大日期；最近 1 篇「结论 / 踩坑」按 `recall.latestLessonItems`（默认 6，单条仍 70 字截断）注入，增量受 `recall.latestLessonKB`（默认 2KB）字节上限约束（首条至少给一条；超限后该日不再注入）；更早日期仍每天 1 条。
- 分母行：`# LESSON N 条（…已注入 a 条，另有 b 条未注入，全文按需读原文：log/<日期>.md 或 kom search --scope logs）`；`b > 0` 时默认可见，`b = 0` 时仍折叠（`--verbose` 同源展开，组 236 不受影响）；最近 1 篇的行 + 可见分母行合计受 `recall.latestLessonKB` 约束。
- `scripts/lib/injection.mjs`：`# LESSON ` 分母行归入摘要分区（`summary`），摘要行被预算全省略时一并收走悬空的分母行。
- 配置新增 `recall.latestLessonItems`（6，min 1 / max 20）与 `recall.latestLessonKB`（2，min 1 / max 16），均为 project / int；组 78 参数计数 54 → 56。
- 文档：`references/recall-protocol.md`、`references/command-reference.md`、`scripts/lib/usage.mjs` 帮助、`CHANGELOG.md` `[未发布]`。
- 未升版本、未提交；下一张卡 03（decisions 可见性）待拍板 A/B/C。
