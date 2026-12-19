# 26：`tidy.days=0` 时 `--keep-old` 刚留的快照不随本次写入转存

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** `tidy.days=0` 时 `kom focus --keep-old` 先把旧焦点挪进「下一步」，同一次写入的转存又因当日快照已过截止日把它当场转走——两条回显（「已挪进下一步」与「写入时转存：转出 1 条」）互相矛盾。本次刚留下的快照不算过期，不转；`tidy.days=0` 时回显一行说明去向，下次换焦点或显式 `kom tidy` 再转。

来源：2026-12-19 复查结论「小瑕疵」；卡 25–32 小瑕疵批。

- [x] `tidy.days=0` 下 `--keep-old`：快照留在「下一步」，不出现「写入时转存：转出」，回显说明 `tidy.days=0` 下的去向；不建归档；
- [x] 下一次换焦点按 `tidy.days=0` 口径转出该快照，回显与归档对得上；
- [x] 默认 `tidy.days` 下行为不变（不弹 `tidy.days=0` 说明，快照照常留下）；
- [x] 文档同步（命令参考 focus 行、回忆协议）；CHANGELOG（「修复」）；不升版本。

## Answer

2026-12-19 完成。

- `scripts/lib/loops-rotate.mjs`：`planLoopsRotation` 增 `opts.protect`（本次刚留下的快照行原样字符串集合），命中则按原行放回、不计入转存；`rotateLoopsOnWrite` 透传。
- `scripts/lib/loops.mjs`：`setFocus` 记 `justKept = moved`，写入时转存传 `{ protect: justKept }`；`tidyDays(proj) === 0` 时回显一行去向说明。
- 验证：组 244（`scripts/selftests/groups-bk.mjs`）；`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。
