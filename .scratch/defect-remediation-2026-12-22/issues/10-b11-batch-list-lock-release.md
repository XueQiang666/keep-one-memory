# 10：B11 `kom batch list` 显式释放锁（阶段二）

Status: resolved
Type: task
Blocked by: 无
优先级：P2
阶段：二

**要构建什么：** `kom batch list` 抢到锁后在所有退出路径显式释放 `listLock`（含早返回与 `loadBatch` 抛错），不再只依赖 `process.on('exit')` 兜底。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「B11」。
落点：`scripts/lib/batch.mjs`（`cmdBatch` 抢锁与后续分发/早返回）；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 用 `try/finally` 包住抢锁后的全部早返回与 `loadBatch` 抛错路径，显式释放锁；抢锁失败退化为只读的既有行为不变。
- [x] 定向断言：同进程 `batch list` → 写命令或抛错路径断言锁已释放；强杀后锁接管语义（`pidAlive` 判死）不被改动。
- [x] 改动写入 `CHANGELOG.md` `## [未发布]` → `### 修复`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/batch.mjs`：`cmdBatch` 抢到 `listLock` 后用 `try { ... } finally { if (listLock) listLock.release(); }` 包住 CAS 校验、各子命令分发、早返回与 `loadBatch` 抛错路径；`finally` 内释放失败被兜住（退出钩子仍兜底）。抢锁失败时 `listLock` 为 null，不改动他人锁、只读退化行为不变。
- 锁语义未动：`lock.mjs` 的 `isStale` / `pidAlive` / `LOCK_STALE_MS` 均未改。
- 自测：新增组 270（`scripts/selftests/groups-cd.mjs`，注册到 `scripts/selftest-groups.mjs`），同进程调 `cmdBatch(['list'])` 断言返回后 `holdsLock` 为 false 且锁文件无残留；覆盖 `loadBatch` 抛出「没有可列的当前批次」路径也释放；覆盖父进程持锁时 `kom batch list` 仍只读成功且不释放他人锁。
- 验证：定向组 270 通过；`npm run check` 205/205；全量 `npm test` 5844/0（330.5s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出，状态 ready-for-agent。
- 2026-12-22：实现完成，状态 resolved。
