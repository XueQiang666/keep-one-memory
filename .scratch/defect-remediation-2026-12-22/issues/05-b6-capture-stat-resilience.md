# 05：B6 `kom capture` 非 git stat 容错与删除口径（阶段一）

Status: resolved
Type: task
Blocked by: 无
优先级：P1
阶段：一

**要构建什么：** 非 git 回退路径（`walk`）中文件在 `readdir` 后被删或不可读时，`kom capture` 不再中断整个采集；能确认删除的按 git 分支口径记 `deleted: true` 证据，否则跳过。另有 5 处 `exists` 后裸 `statSync` 的同类 TOCTOU 一并收口。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B6」。
落点：`scripts/lib/capture.mjs`；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 非 git `walk` 的 `fs.statSync` 复用 `mtimeOf`（含 try）或包 try；一次 stat 失败不中断采集；可确认删除（如 ENOENT）记 `deleted: true`，其它错误跳过且不丢已有采集。
- [x] 开工时重新定位并排查 `:249` / `:319` / `:333` / `:346` / `:360` 五处 `exists` 后的裸 `statSync` TOCTOU，同批收口。
- [x] 定向断言：构造文件在 `readdir` 后被删 / 不可读，断言非 git 路径不中断且与 git 分支 `deleted: true` 证据口径一致；git 分支既有 D/R 留证行为不回退。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/capture.mjs`：新增 `mtimeMsOf()`（stat 失败返回 null）与 `walkEntry()`（文件 stat 失败时 ENOENT 返回 `{ deleted: true }`，其它错误返回 null）；非 git `walk` 改用 `walkEntry`，消失文件按 git 分支口径落 `{ path, deleted: true }`，其它错误跳过不中断；5 处 `exists` 后裸 `statSync` 统一改用 `mtimeMsOf`（`hook` 日志 mtime、`unclosedNote` 新/旧两代、`cleanupFlushedPending` 新/旧两代），瞬失按缺日志 / 跳过处理。
- 自测：新增组 265（`scripts/selftests/groups-by.mjs`，注册到 `scripts/selftest-groups.mjs`），子进程 stub `fs.statSync` 构造非 git 下 readdir 后被删（ENOENT）与 EACCES 两类失败，断言不中断、删除留证、其它错误跳过、其余文件照常采集；另断言日志 stat 瞬失时 `unclosedNote` / `cleanupFlushedPending` 不抛；先红后绿。
- 验证：定向组 265/175 通过；`npm run check` 200/200；全量 `npm test` 5800/0（320.0s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
