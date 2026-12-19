# 29：`status` 摘要标签去重

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** `kom status` 摘要行写成「「下一步」N 条（下一步：真待办 a / 历史快照 b）」，同一个标签在行内重复两次；接力棒缺失行同形重复。括号内去掉重复标签，缺失行改为「接力棒：缺失（真待办 0 / 历史快照 0）」。

来源：2026-12-19 复查结论「小瑕疵」；卡 25–32 小瑕疵批。

- [x] 缺省摘要行形如「接力棒 XKB · 「下一步」N 条（真待办 a / 历史快照 b）」，不再出现「（下一步：」；
- [x] 接力棒缺失行形如「接力棒：缺失（真待办 0 / 历史快照 0）」，不带重复标签；
- [x] 更新组 231 旧断言并补不重复断言；
- [x] CHANGELOG（「修复」）；不升版本。

## Answer

2026-12-19 完成。

- `scripts/lib/recall.mjs` 的 `statusSummary` 两处标签改写；`references/command-reference.md` 的 status 行口径一致（无需改）。
- 更新 `scripts/selftests/groups-bd.mjs`（组 231）断言。
- 验证：组 245（`scripts/selftests/groups-bk.mjs`）；`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。
