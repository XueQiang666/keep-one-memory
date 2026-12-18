# 03：写入时转存过期快照

Status: resolved
Type: task
Blocked by: 无
优先级：P0

**要构建什么：** `kom log` / `kom focus` 成功写入接力棒后，在同一次命令里把超过 `tidy.days` 的换防快照与完成态勾行转进归档，只搬不删；含待验收 / 待拍板的活环留「待跟进」桩。回显一行转存结果，零转存时不输出。意图到期轴、硬预算、决策轮转、日志裁剪与合并不在此触发，仍由显式瘦身负责；recall / boot 仍不写任何文件。升级后第一次写入就清掉存量过期快照。

对应用户故事：spec 第 6、7 条。

- [x] 沙箱里预置一批超过与未超过 `tidy.days` 的快照，跑一次 `log --focus`：过期的进归档且原文可在归档检索到，未过期的原地不动；
- [x] 活环快照过期后留单行桩；完成态勾行进归档；
- [x] 连续两次写入，第二次零转存、零文件变化；
- [x] recall / boot 之后接力棒与归档逐字节不变；
- [x] 转存在已持有的写锁内完成，不重复取锁，不触发并行对撞阻断；转存失败时已落盘的主写入不被回滚，且错误可见；
- [x] 显式 `kom tidy` 的四步行为与现状一致；
- [x] 命令参考、瘦身说明、技能入口同步；patch 升版与 CHANGELOG（「新增」）；
- [x] 全量自测与检查全绿。

## Answer

2026-12-19 实现完成（未提交；按同日仓库版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 新增`，版本维持 `0.1.1`，未升 patch）。

- 抽出共享转存引擎 `scripts/lib/loops-rotate.mjs`：`planLoopsRotation`（扫描）与 `commitLoopsRotation`（归档/写盘/pending 清理）同时服务显式 `kom tidy` 与写入时转存；`tidy.mjs` 的 `tidyLoops` 改为委托引擎，四步瘦身与返回字段保持原样（`intentDueOf` 等既有导出经 `tidy.mjs` 再导出不变）。
- 写入时转存 `rotateLoopsOnWrite` 只走快照轴（超 `tidy.days` 的「接自焦点」快照，活环匹配 `TIDY_PENDING_RE` 留单行「待跟进」桩）与完成态轴（`- [x]` 勾行，仍只认复选框契约）；不碰意图到期、现场条目、桩降级、头部叙事与硬预算。`setFocus` 在写盘后、回显 MEMVER 前调用它（同一次命令已持有的写锁内，不取锁、不做并行阻断），失败只告警不回滚主写入。
- `scripts/lib/archive.mjs` 的归档 pending 重试：源文件在重试前已被再次改写时，若同一归档块（同一 id/标记）仍在归档中则复用标记只刷新元数据，不重复追加。
- 回显一行：`写入时转存：转出 N 条（完成态 X · 焦点快照 Y[，其中 Z 条留「待跟进」桩]）→ open-loops-archive.md`；零转存不输出；回显的 MEMVER 为转存后的最终指纹。
- 同步：`references/command-reference.md`、`references/memory-hygiene.md`、`references/recall-protocol.md`、`templates/project/open-loops.md`、`SKILL.md` / `SKILL.en.md`、`scripts/lib/usage.mjs`。
- 测试：新增组 226（`scripts/selftests/groups-ay.mjs`）：过期/未过期快照 + 完成态勾行/非勾选行 + 活环留桩 + 归档原文可检索；连续第二次写入零转存/归档字节不变；`focus` 路径同锁不重复取锁 + MEMVER 最终态；归档成功后主文件未写再重试不重复归档；`recall` / `boot` 只读；归档写失败主写入不回滚且错误可见。
- 验证：`npm run check` 159/159；定向 16 组 370/0；全量 `npm test` 4549/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。与 `.scratch/kom-usage-gaps/issues/04-memory-bloat-and-tidy-cadence.md` 的分工：本卡只做快照轴与完成态轴的写入时触发，体积提示、长日志警告、`tidy --apply` 仍归原卡。
- 2026-12-19：实现完成并自审（两轴：Standards / Spec）。修正评审发现：CHANGELOG 悬空验证指针、`recall-protocol.md` / 模板旧口径、MEMVER 回显早于转存、归档重试在源文件已变更时重复追加、banner/注释口径；未自动改动 `.keep-memory` 之外无关卡片状态。
