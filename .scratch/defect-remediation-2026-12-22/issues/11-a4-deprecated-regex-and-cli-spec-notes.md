# 11：A4-代码 废弃标记正则单点 + args/cli-spec 注释与增量规则（阶段三）

Status: resolved
Type: task
Blocked by: 无
优先级：A（架构收敛）
阶段：三

**要构建什么：** ① 废弃标记正则 `/\[已废弃[^\]\r\n]*\]/` 收敛到 `markdown.mjs` 单点（导出非全局常量 + 工厂或 `stripDeprecatedTags()` 辅助，保持 `reflect-read-extra` 的 `/g` 多标记剥离行为），三处引用（`search.mjs`、`markdown.mjs`、`reflect-read-extra.mjs`）改为单点。② `args.mjs` 的 `LEGACY_CMD_SWITCHES` 与 `cli-spec.mjs` 浅覆盖关系补注释；增量规则写成注释（**全新命令**走 cli-spec 并接入 `usage.mjs` 展示；**给旧命令加开关**必须整命令迁入 cli-spec，或先把 `CMD_SWITCHES` 合并改成按命令并集并补「不丢旧开关」测试）；同步修正 `cli-spec.mjs:4` 的「usage 自动跟随」措辞。

对应：`../spec.md` 与 `docs/plan/2026-12-22-defect-remediation-roadmap.md`「A4」①、②。
落点：`scripts/lib/markdown.mjs`、`scripts/lib/search.mjs`、`scripts/lib/reflect-read-extra.mjs`、`scripts/lib/args.mjs`、`scripts/lib/cli-spec.mjs`；自测；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 正则单点放 `markdown.mjs`（`search` 与 `reflect-read-extra` 的 G117 白名单均已含 `markdown`），不从 `reflect-read-extra` 导出；导出非全局常量 + 工厂/`stripDeprecatedTags()`，`looseFingerprint` 用 `/g` 做 `replace` 的行为不变（多标记逐行全剥）。
- [x] 三处引用改为单点；补多标记剥离回归断言（防只剥第一个）；功能与存储行为不变。
- [x] `args.mjs` / `cli-spec.mjs` 关系与增量规则注释落地；`cli-spec.mjs:4` 措辞修正；不做全量迁移（O-05 已拍板）。
- [x] 受影响定向组同步（`groups-u` 等）；`CHANGELOG.md` `## [未发布]`（`### 变更` / `### 修复`）；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Answer

- `scripts/lib/markdown.mjs`：导出非全局 `DEPRECATED_TAG_RE = /\[已废弃[^\]\r\n]*\]/` 与 `stripDeprecatedTags(text)`（逐行 `split(/\r?\n/)` → 用 `new RegExp(source,'g')` 全剥多标记 → `trim` → `join('\n')`），`searchUnits` 内部改用 `DEPRECATED_TAG_RE.test`。
- 三处单点：`search.mjs` 从 `markdown.mjs` 导入 `DEPRECATED_TAG_RE` 替换标题判定内联正则；`reflect-read-extra.mjs` 删除本地 `DEPRECATED_TAG_RE`，导入 `stripDeprecatedTags`，`looseFingerprint` 改为 `unitFingerprint({ text: stripDeprecatedTags(text) })`（行为与 `/g` 逐行剥离一致）；`markdown.mjs` 自身复用常量。`reflect-read-extra` 不导出该符号。
- 注释：`cli-spec.mjs` 顶部改写为「usage 帮助段只对已接入 `specUsage` 的命令自动生成」并写明增量规则（全新命令走 cli-spec + `usage.mjs`；旧命令加开关须整命令迁入，或先把 `CMD_SWITCHES` 合并改成按命令并集并补「不丢旧开关」测试；非试点仍走旧表）；`args.mjs` 在 `LEGACY_CMD_SWITCHES` 前补浅覆盖合并关系与指向 `cli-spec.mjs` 增量规则的注释；不做全量迁移。
- 自测：新增组 271（`scripts/selftests/groups-ce.mjs`，注册到 `scripts/selftest-groups.mjs`），断言非全局常量、多标记全剥、逐行 trim、`searchUnits` 废弃判定、`search`/`reflect-read-extra` 不再自写正则，以及 `cli-spec`/`args` 注释落地；先红后绿。
- 验证：定向组 271 / 117 / 14 通过；`npm run check` 206/206；全量 `npm test` 5857/0（325.5s，6 worker）。未升版本、未提交。

## Comments

- 2026-12-22：由 `/to-tickets` 从缺陷排期拆出；O-01 文档批另见 12。
- 2026-12-22：实现完成，状态 resolved。
