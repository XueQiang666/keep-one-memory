# 32：跨工作区在场改为默认可见

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 「跨工作区在场」提示（另一工作区刚写过焦点）在 UG-13 分层里被归为观测 / 教学类、默认折叠，与「并行提示」的行动语义相反——动手前先确认分工的提示不该藏在 `--verbose` 后面。两行改为默认可见（行动层），`--verbose` 展开口径不变。

来源：2026-12-19 复查结论「小瑕疵」；卡 25–32 小瑕疵批。

- [x] 默认 `recall` 可见「跨工作区在场」行、对方焦点与分工提醒，不用 `--verbose`；
- [x] 不与观测 / 教学类折叠计数冲突（更新组 236 的折叠清单）；
- [x] 文档同步（命令参考 recall 行、回忆协议行动层 / 折叠清单）；CHANGELOG（「修复」）；不升版本。

## Answer

2026-12-19 完成。

- `scripts/lib/recall.mjs`：「跨工作区在场」两行由 `foldLog` 改 `console.log`，注释说明属行动层。
- `references/command-reference.md`、`references/recall-protocol.md` 行动层清单补「跨工作区在场」、折叠清单删除。
- 更新 `scripts/selftests/groups-bi.mjs`（组 236）折叠清单。
- 验证：组 245（`scripts/selftests/groups-bk.mjs`）；`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。
