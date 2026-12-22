# 12：O-01 / A4-文档 收尾触发文档收口与回显（阶段三）

Status: resolved
Type: task
Blocked by: 无
优先级：A（架构收敛）
阶段：三

**要构建什么：** 不删四套收尾触发机制，只收口文档与回显：`references/command-reference.md` 增加「何时触发」小表（`log --focus` 换防、`kom focus` 换防、显式 `kom tidy`、写入时 `tidyOnWrite` 五轴自动瘦身）；`SKILL.md` 只加极短指针或压缩现有文案以守 8KB 上限，`SKILL.en.md` 同步；自动瘦身回显如改字（标「自动」），同批更新逐字锚定断言。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「O-01」「A4」③。
落点：`references/command-reference.md`、`SKILL.md` / `SKILL.en.md`（当前 7,985B / 8,023B，上限 8KB，见 `groups-m.mjs:98`、`groups-n.mjs:114`）、`tidy.mjs` 回显（若改字）与 `groups-ay` / `groups-bk` / `groups-bl` / `groups-bm` / `groups-a` 锚定；`CHANGELOG.md`。

## 验收标准

- [x] `references/command-reference.md` 有「何时触发」小表，覆盖四套收尾触发路径且与实现一致。
- [x] `SKILL.md` ≤ 8KB（`groups-m.mjs:98`）、`SKILL.en.md` ≤ 8KB（`groups-n.mjs:114`）且中英同步；`SKILL.md` 不承载历史细节。
- [x] 若改回显字样（标「自动」），同批更新 `groups-ay`（`:50`/`:66`/`:88` 等）/ `groups-bk` / `groups-bl` / `groups-bm` / `groups-a` 的逐字锚定；不改则说明理由。
- [x] `CHANGELOG.md` `## [未发布]` → `### 变更`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不删机制、不改既有行为（除回显字样）；不升版本、不提交。

## Answer

- `references/command-reference.md`：在「瘦身（tidy 的口径）」前新增「## 收尾与瘦身：何时触发」小表，四行分别覆盖 `kom log --focus` 换防、`kom focus` 换防、写入时 `tidyOnWrite` 五轴自动瘦身（① 快照/完成态；② 意图/现场/桩/头部叙事；③ 决策废弃轮转；④ 日志裁剪与月合并；⑤ 棒硬预算；`batch` 内部静默焦点不触发）、显式 `kom tidy`（全量轴含 INDEX 刷新、`--dry-run` 不写盘），并写明只搬不删、失败不回滚主写入与「写入时转存：…」回显。
- `SKILL.md`（8057B）/ `SKILL.en.md`（8099B）：在「写入即瘦身 / Tidy on write」行各加一句指向命令参考小表（中英同步），均 ≤ 8KB，未承载历史细节。
- 回显字样不改及理由：现有「写入时转存：…」已直接点明写入触发时机，并作为归档块分类标签与多处逐字锚定；再标「自动」收益有限且牵动 `groups-ay` / `bk` / `bl` / `bm` / `a` 多处无谓改动，改为在命令参考小表明示「自动」；四套机制与既有行为均未改动。
- 自测：新增组 272（`scripts/selftests/groups-cf.mjs`，注册到 `scripts/selftest-groups.mjs`），断言小表标题、四路径行、写入时转存回显字样、两个 SKILL 体积与指针、以及文档所述 `tidyOnWrite` / `runWriteTidy` 与实现同名。
- 验证：定向组 272 通过；`npm run check` 207/207；全量 `npm test` 5869/0（531.1s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出；O-01 只收口文档/回显，并入 A4 文档批。
- 2026-12-22：实现完成，状态 resolved。
