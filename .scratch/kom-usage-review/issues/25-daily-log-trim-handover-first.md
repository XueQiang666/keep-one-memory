# 25：单日日志超限先收「换防」

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** `kom tidy` 单日日志超 `budget.logDailyCapKB` 时只搬「完成」分区，换防区没有体积上限也不进搬移范围——一天换 150 次焦点（换防 22.8KB）时把完成分区搬空文件仍超限。改为先收「换防」、再收「完成」最早条目，每区剩 3 条保底；回显与归档块头两区并报各记条数，归档头注明来源分区。

来源：2026-12-19 复查结论「小瑕疵」；卡 25–32 小瑕疵批。

- [x] 换防单独撑大日志时只收换防，完成分区一条不动；瘦身回到单日上限内，结论分区不动；
- [x] 最早换防条目进归档、最近条目留主日志，归档头说明来源分区（换防 / 完成）；
- [x] 换防收到保底（3 条）仍超限时再按原口径收完成分区，两区并报；
- [x] 两区都只剩保底条数时：不搬、不报、文件原样；
- [x] `--dry-run` 回显换防条数、不改盘；
- [x] 文档同步（命令参考 tidy 行、`kom tidy` 帮助、`budget.logDailyCapKB.why`、回忆协议）；CHANGELOG（「修复」）；不升版本。

## Answer

2026-12-19 完成。

- `scripts/lib/tidy.mjs`：`trimDailyLog` 改走 `LOG_TRIM_SECTIONS`（`换防` → `完成`），每轮按分区顺序找第一块可搬且剩余 > `LOG_DAILY_KEEP_MIN` 的分区；返回 `{ moved, handover, done }`，归档块头按区记 `（N 条：「换防」a · 「完成」b）`，回显只收完成时沿用旧措辞。
- `references/command-reference.md` tidy 行、`scripts/lib/usage.mjs` 帮助、`config.defaults.json` 的 `budget.logDailyCapKB.why`、`references/recall-protocol.md` 同步。
- 验证：新增组 243（`scripts/selftests/groups-bk.mjs`）；`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。
