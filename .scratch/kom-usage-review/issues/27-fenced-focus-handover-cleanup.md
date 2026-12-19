# 27：围栏旧焦点换防不留 `- [ ]` 残标

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 当前焦点是多行条目（含代码围栏）时，换防落盘与回显残留 `- [ ]` 列表标记，围栏被块边界拆散；`loops.mjs` 另有一处恒假的 `old.raw` 分支。改为首行与单行路径同尺剥标记 / 勾选框 / 快照前缀与尾部日期，其余行整体平移到两格挂在首行下随父转存；回显只带首行并注明「另 N 行随附」。

来源：2026-12-19 复查结论「小瑕疵」；卡 25–32 小瑕疵批。

- [x] 围栏旧焦点默认换防：换防条目首行是正文无列表标记，日志无 `- [ ]` 残标，围栏随条目落盘并整体平移两格（相对缩进不变）；
- [x] 回显只带首行并说明随附行数，不含围栏正文与残标；
- [x] 围栏旧焦点 + `--keep-old`：快照首行无残标，围栏作为子行整体随快照被 `tidy` 转走，不留孤儿围栏；
- [x] 完成态 + 围栏：进「完成」区而不是「换防」；
- [x] 删恒假的 `old.raw` 分支；
- [x] 文档同步（命令参考 focus 行）；CHANGELOG（「修复」）；不升版本。

## Answer

2026-12-19 完成。

- `scripts/lib/loops.mjs`：新增 `indentSubLines(rest, want=2)`（开栏行缩进为基准，否则取非空行最小缩进，整体平移不逐行补齐）与 `brief(text)`（首行 + 「（另 N 行随附）」）；`setFocus` 多行旧焦点统一走 `itemBody(first)` + 平移子行，`doneState(first)` 判完成态；快照统一加 `snapshotPrefix`；删除 `old.raw` 真假分支；各回显改 `brief`。
- `references/command-reference.md` focus 行补充说明。
- 验证：组 244（`scripts/selftests/groups-bk.mjs`）；`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。
