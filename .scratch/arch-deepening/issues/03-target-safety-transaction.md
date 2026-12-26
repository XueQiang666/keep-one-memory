# 03：目标安全判定与宿主写事务收成一个 module（C3）

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 把「目标能不能被覆盖 / 还是不是预演时那个东西」的判定，以及「校验 → 备份 → 应用 → 复核 → 回滚」的事务边界，收进一个 module 的 interface：`pathIdentity` 一份实现、可覆盖判定一份策略、事务入口包住复核与回滚，调用方不再自己回滚、不再手抄变更字段。

对应卡：`./01-deepening-priority.md` C3；来源 2026-12-26 架构评审。前置：卡 02（C1）已 resolved 并提交（`1d1504e`）。

## 现状（逐条证据）

1. **`pathIdentity` 两份实现**：`host-write.mjs:18-23`（导出，`lstat` 失败返回 `null`）与 `deliverable.mjs:220-223`（私有，`lstat` 失败直接抛）。`deliverable.mjs:214` 在 `lstat` 成功后调用它，与 `host-write` 语义差异藏在实现里。
2. **「哪种目标可覆盖」两份策略**：
   - `deliverable.mjs:195-218` `assertSkillCopyTarget`：链接指向别处拒、非目录拒、无 `scripts/kom.mjs` 拒（按内容指纹判归属）、`expectedIdentity` 不符拒；抛 `userError`。
   - `host-write.mjs:47-78` `assertHostChangesCurrent` 的 `dir-copy` 分支：枚举三种可覆盖情形（不存在 / 自有链接 / 与预演同一目录身份），链接放行条件是 `real == change.source || SKILL_DIR`；抛 `hostConflict`（409）。
   - 两条路径都在判「这个目标还是不是我们的、能不能盖」，但条件各写各的（一条看内容指纹 + 身份，一条只看身份），错误类型也不同。
3. **事务边界漏在调用方**：
   - `hooks.mjs:622-634` 调 `applyHostChanges` 后自己回读 `inspectHookTarget`，不通过就自己调 `rollbackHostChanges(changes)`（`hooks.mjs:629`）并拼错误文案。
   - `wire.mjs:369-370` 去重旧指针块用裸 `fs.rmSync` / `writeText`，不在 `applyHostChanges` 事务里（无备份、无回滚）。
   - `console.mjs:114-123` `hashChanges` 手工枚举变更字段（`type/target/before/after/source/backup/beforeLink/beforeReal`），字段清单与 `host-write.mjs` 的变更结构分居两处；`console.mjs:171/233/292` 直接调 `pathIdentity` 生成 `beforeStat`。
4. **近期缺陷背书**：0.1.11 修的 Windows junction 删除/覆盖穿透（`e5ae72c`）改的正是 `deliverable.mjs` + `host-write.mjs` + `io.mjs`；`removeLink` / `removeTreeSafe` 的语义（链接只拆链接、不跟随内部链接）是这套事务的地基，本次**不动**。

## 目标

1. **`pathIdentity` 单点**：一份实现（建议放新 module，如 `scripts/lib/target-safety.mjs`），`host-write.mjs` 保留导出兼容（`groups-z.mjs:507` 直接 import 它），`deliverable.mjs` 删除私有副本。缺失时返回 `null`，需要抛的调用方自己判空。
2. **可覆盖判定单点**：抽一个判定函数（如 `classifyOverwriteTarget(target, { source, expectedIdentity, allowIncomplete, mode })`），返回可判定结果（`absent | own-link | same-dir | foreign-link | foreign-dir | file | ...`）；`assertSkillCopyTarget` 与 `assertHostChangesCurrent` 的 `dir-copy` 分支都调它，**各自保留原有错误类型与中文文案**（`userError` vs `hostConflict` 409，现有断言逐字匹配）。
3. **事务入口包住复核与回滚**：`applyHostChanges(changes, { plans, label, verify? })` 支持调用方传入额外复核（hooks 的回读校验），复核失败与内置 `verifyHostChange` 失败走同一条回滚路径并返回同一类错误；`hooks.mjs` 不再自己调 `rollbackHostChanges`。`rollbackHostChanges` 仍导出（回滚失败逐项上报语义不变）。
4. **计划哈希与变更字段同源**：`hashChanges` 移到变更结构的拥有者旁边（`host-write.mjs` 或新 module）并导出，`console.mjs` 只调用；新增变更字段时哈希自动覆盖，不再靠人记得改枚举。
5. **`wire.mjs:369-370` 的去重写入**：能并进事务就并进（`file-delete` / `file-write` 变更），并不了就在代码注释写明豁免理由（现状无备份，删的是仅含指针块的文件）。
6. **行为零变化**：错误文案、错误类型（`httpStatus`）、退出码、备份目录布局（`local/<label>-backup/<stamp>-<rand>/manifest.json`）、回滚顺序（逆序、逐项上报失败）全部不变。

## 不做什么

- 不迁备份 / 回滚 / manifest 的文件格式（A2 拍板：不迁状态文件格式）。
- 不改 `removeLink` / `removeTreeSafe` 语义，不重开 0.1.11 的 junction 修复。
- 不新增 CLI 命令或开关；不改 `console` 的计划 JSON 外形与哈希口径（同一批 changes 哈希值不变）。
- 不合并 `deliverable.mjs` 的暂存换入流程（`copyDeliverablesAtomically` 保持原结构，只换它调用的判定函数）。

## 方案要点

- 新 module 只依赖 `base.mjs` / `platform.mjs` / `project.mjs`（`samePath`）/ `io.mjs`（`realOrNull`），不依赖任何命令层；`host-write` / `deliverable` / `console` / `hooks` / `wire` 都**不在**组 117 只读层白名单里，新增边不需改白名单；组 222 方向锁与组 194（禁 `realpathSync`）/ 组 256（platform helper）守卫照常过。
- 判定函数保持纯只读（`lstat` / `realpath` / `dirManifest`），不写盘；`dirManifest` 的读失败语义（`unreadable` 拒覆盖）保留在 `assertSkillCopyTarget` 一侧或判定结果里显式区分。
- `applyHostChanges` 的 `verify` 回调在 `verifyHostChange` 之后执行；任一步抛错都走现有 catch：`rollbackHostChanges(applied)` → 拼「已尝试回滚 N/M 项 + 备份位置」文案。
- 变更字段枚举（`type/target/before/after/source/backup/beforeLink/beforeReal`）与 `hashChanges` 同文件，改动时一起看见。

## 验收标准

- [x] `pathIdentity` 只有一份实现（源码守卫：`function pathIdentity` 在 lib 下唯一；`deliverable.mjs` 不再私有定义）；`host-write.mjs` 仍导出同名函数且行为不变（缺失返回 `null`）。
- [x] `deliverable.mjs` 与 `host-write.mjs` 的 dir-copy 可覆盖判定走同一函数（源码守卫或单测证明）；既有错误文案与 `userError` / `hostConflict`（`httpStatus === 409`）逐条不变。
- [x] `hooks install` 回读校验失败时由 `applyHostChanges` 的 `verify` 触发回滚：`hooks.mjs` 不再调用 `rollbackHostChanges`，失败文案仍含「已恢复原配置 / 回滚旧配置失败：…」。
- [x] `console` 计划哈希由共享函数产生，同一批 changes 的哈希与改造前一致（用固定夹具断言哈希值不变）。
- [x] `wire.mjs` 去重写入并入事务，或源码注释写明豁免理由并有断言。
- [x] 既有组 166 / 146 / 155 / z / cg / aa / ag / au / bp 全绿；新增组 281 覆盖：判定矩阵（不存在 / 自有链接 / 指向别处链接 / 非目录 / 非 kom 拷贝 / 身份不符）、事务 `verify` 失败回滚、回滚失败逐项上报、计划哈希覆盖新字段。
- [x] `npm run check` 通过；全量 `npm test` 不引入新失败；`CHANGELOG.md` `## [未发布] ### 变更` 记录。

## Answer

2026-12-26 完成（新增组 281 共 34 条断言；受影响组 117/155/166/182/183/194/222/256/273/280 全过；全量 `npm test` 6340 通过 / 0 失败，基线 6306；版本仍 0.1.11、工作区改动未提交）。

- 新建 `scripts/lib/target-safety.mjs`：`pathIdentity` 单点（缺失返回 `null`）与纯只读分类 `classifyOverwriteTarget(target, { source, expectedIdentity, requireIdentity, allowIncomplete, fingerprint, allowedLinkTargets, lstatErrorsAsAbsent })`，返回 `absent | own-link | foreign-link | file | unreadable | not-kom | identity-mismatch | dir`（含 `stat` / `real`，不含未消费字段）；只依赖 base / io / project，不依赖 deliverable 与命令层（组 222 无环）。
- `scripts/lib/host-write.mjs`：删除本地 `pathIdentity`，改为从 target-safety 导入并 `export { pathIdentity }` 保持导出兼容；`assertHostChangesCurrent` 的 dir-copy 分支改调分类器（`requireIdentity: true`、`lstatErrorsAsAbsent: true`、`allowedLinkTargets: [change.source || SKILL_DIR]`），错误文案与 `hostConflict`（`httpStatus === 409`）逐条不变；`hashChange` / `hashChanges` 落在变更结构拥有者本文件并导出（核心字段固定顺序 + 可选字段 + 其余自有字段自动并入，`beforeStat` / `changed` / `backupLink` / `backupRoot` / `backupDir` / `backupLinks` 等备份运行字段跳过；固定夹具哈希 `0478215b…` 与改造前一致）；`applyHostChanges(changes, { plans, label, verify, rollbackNote })` 新增 `verify` 回调（在 `verifyHostChange` 之后执行，抛错与内置复核走同一 catch → `rollbackHostChanges(applied)`），错误附 `rollback` 摘要，调用方可用 `opts.rollbackNote({ applied, total, failed, backupDir })` 定制回滚说明（不挂错误对象）。
- `scripts/lib/deliverable.mjs`：删除私有 `pathIdentity`，`assertSkillCopyTarget` 改调 `classifyOverwriteTarget`（指纹探针传 `unreadable` / `hasEntry`），`userError` 文案逐条不变；`copyDeliverablesAtomically` 暂存换入流程未动。
- `scripts/lib/hooks.mjs`：`installOne` 回读校验改为 `applyHostChanges(..., { verify, rollbackNote })` 的附加复核（`readbackFailure` 返回失败文案、`parseHint` 复用后缀），删除 `rollbackHostChanges` 导入与自回滚；失败文案仍为「…配置未按预期生效；已恢复原配置，请检查宿主命令解析：…」/「…配置未按预期生效；回滚旧配置失败：…，请检查宿主命令解析：…」。
- `scripts/lib/console.mjs`：删除本地 `hashChanges`，从 `host-write.mjs` 引入共享函数；`pathIdentity` 继续经 `host-write.mjs` 导出消费。
- `scripts/lib/wire.mjs`：继承型入口去重逐项构造 `file-delete` / `file-write` 单个 `change` 后走 `applyHostChanges([change], { plans: ['wire-dedup'], label: 'wire' })`，写成功即回显（保持原输出顺序与失败语义；未与指针写合并同一事务：通用入口是否就绪取决于指针写已落盘），不再裸 `fs.rmSync` / `writeText`。
- 测试：新增 `scripts/selftests/groups-co.mjs`（组 281，34 条：源码形态、判定矩阵、host-write 409 文案矩阵、deliverable userError 文案、verify 回滚 / rollbackNote / 回滚失败逐项上报、固定夹具哈希与新增字段自动覆盖），注册进 `scripts/selftest-groups.mjs`；`CHANGELOG.md` `## [未发布] ### 变更` 已记。

### 复审修复（2026-12-26）

- 计划哈希运行字段排除表补 `backupLinks`（`PLAN_HASH_SKIP`），备份期写入的所有运行字段都不进哈希；组 281 增加 `backupLinks` 不进哈希断言。
- `wire.mjs` 继承型入口去重改为逐项 `applyHostChanges` 事务并在写成功后立即回显，恢复原输出顺序与失败语义；与指针写合并同一事务的豁免写在代码注释与本 Answer（通用入口是否就绪取决于指针写已落盘，合并需重排「指针写 → 通用块确认 → 去重」）。
- `rollbackNote` 从错误对象改由 `applyHostChanges(changes, { rollbackNote })` 选项传入，hooks 不再往 error 上挂协议字段；错误仅保留 `rollback` 摘要供诊断。
- `target-safety.mjs` 返回值移除未消费的 `identity` 字段；hooks 回读函数改为返回失败文案的 `readbackFailure` 并抽出 `parseHint` 复用后缀文案。
- 组 281 现 35 条断言；复审修复后全量 `npm test` 6395 通过 / 0 失败（含 C6 组 282）。
