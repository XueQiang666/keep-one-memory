# 01：换防快照判定单点（预重构）

Status: resolved
Type: task
Blocked by: 无
优先级：P0（为 04、08 铺路）

**要构建什么：** 换防快照（「接自焦点」行）的识别、取换防日期、剥前缀这三件事在全仓只有一处定义；接力棒写侧、机械瘦身、批次水位解析、漂移检查都改为引用它。对使用者零变化：所有命令的输出、落盘文件、退出码逐字节不变。

对应用户故事：spec 第 8、16 条。

- [x] 快照识别 / 取日期 / 剥前缀各只剩一处定义，原有分散的正则副本全部改为引用；
- [x] 行为零变化：全量自测通过数与开工前基线一致，无新增失败；定向跑接力棒写侧、机械瘦身、批次、漂移检查四组用例全绿；
- [x] 架构守卫（依赖白名单）对新引用边登记通过，或证明没有新增依赖边；
- [x] patch 升版，CHANGELOG「变更」记一条。

## Answer

2026-12-19 实现完成（记入 `CHANGELOG.md` 的 `## [未发布]` 段，版本仍 `0.1.1`；未提交）。同日版本规则改为 Keep a Changelog 未发布段，原 `0.1.2` 收回。

- 单点落在 `scripts/lib/markdown.mjs` 结构契约层（与 `doneState` 同层）：`isSnapshot` / `snapshotDate` / `stripSnapshotPrefix` / `snapshotPrefix`。识别只看行首前缀；取日期沿用原非锚定正则（`intentDueOf` 兼容行中段旧写法）；剥前缀沿用 `loops` 旧口径（可叠多层）。
- 消费方全部改引用：`loops.mjs`（`itemBody` 判重 + `setFocus` 写前缀）、`tidy.mjs`（`intentDueOf` / `tidyStub` / 轮转判定 / 预览候选过滤，列表标记判定收成局部 `itemSnapshotDate`）、`batch.mjs`（`firstNextAction` 接棒）、`drift.mjs`（四处快照跳过）。分散正则副本删除；`loops.mjs` 写 log「完成」的 `（接自焦点·已完成）` 是另一种标记、不是快照前缀，未动。
- 依赖白名单：四个消费方原本就依赖 `markdown.mjs`，无新增依赖边，组 117 / 222 通过。
- 兼容口径：`setFocus` 写入的规范快照上输出 / 落盘 / 退出码逐字节不变；非规范手写前缀的接受面原本四处不一，现统一按 `loops` 宽松口径（CHANGELOG 已写明）。
- 验证：`npm run check` 156/156；定向 9 组 322/0；全量 `npm test` 4455/0（与开工前基线 4455/0 一致）；`kom build` + `build --check` 通过（117 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。证据与锚点见 spec「证据台账 · 根因锚点」。
- 2026-12-19：实现完成（未发布段，版本 0.1.1，未提交）；全量 4455/0、定向 322/0、build --check 通过；同日版本流程改 Keep a Changelog，原 0.1.2 收回为未发布。
