# 30：接力棒转存计数按条不按行

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 转存回显与归档块头的「转出 N 条」用行数（含缩进子行），括号里的分类却按条数——带子行的转存出现「转出 7 条（完成态 2 · 焦点快照 2 · 现场 1）」，加起来对不上账。改为统一按条计，缩进子行不另计，写入时转存与显式 `tidy` 同一把尺。

来源：2026-12-19 复查结论「小瑕疵」；卡 25–32 小瑕疵批。

- [x] 显式 `tidy` 回显与归档块头按条计（缩进子行不另计），条数等于括号分类之和，子行原文仍随父进归档；
- [x] 写入时转存回显与归档块头同一把尺；
- [x] 更新组 32 四处旧断言（7 条 → 5 条，10 条 → 8 条）；
- [x] CHANGELOG（「修复」）；不升版本。

## Answer

2026-12-19 完成。

- `scripts/lib/loops-rotate.mjs`：`planLoopsRotation` 返回增 `entryCount = doneCount + snapshotCount + sceneCount`；`commitLoopsRotation` 归档块头用 `meta` 三类求和；`rotateLoopsOnWrite` 的 `moved` 改用 `entryCount`。
- `scripts/lib/tidy.mjs`：`tidyLoops` 的 `moved`（含 `--dry-run` 返回）改用 `entryCount`。
- 更新 `scripts/selftests/groups-c.mjs`（组 32）四处旧断言。
- 验证：组 243 / 244（`scripts/selftests/groups-bk.mjs`）；`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。
