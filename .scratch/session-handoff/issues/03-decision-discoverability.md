# 03：decisions 的「为什么」进开场可见面

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 解决「下一场知道该搜，但不知道搜什么」：让 `decisions.md` 的最近条目在开场可见，或让 INDEX 的「按问题找决策」从 decisions 标题 / 别名自动派生，替代手写 5 条。

对应 spec：`../spec.md` 卡 03。

## 现状与证据

- `decisions.md` 不在必读集（`references/recall-protocol.md` 步骤 3），只能靠 `kom search` 命中。
- `.keep-memory/INDEX.md`「按问题找决策」目前是 5 条手写检索入口（`冷记忆 CR-12` / `MCP 重开条件` / `P6 出局` / `searchStrict` / `自动起账`），新增决策不会自动出现。
- 2026-11-20 决策原文：「知道该搜，但不知道搜什么」。

## 选项（待拍板）

- A 开场注入最近 N 条决策标题 + 日期（一行一条，N 默认 3，字节上限走 config；`--verbose` 全量）。推荐：最轻、不改 INDEX 手写内容、机械可判。
- B INDEX「按问题找决策」从 `decisions.md` 的标题 / 别名自动派生（`kom wire` 或 `kom tidy` 时刷新）。
- C A + B 都做。

## 验收标准（按拍板选项细化）

- [x] 开场注入新增 ≤ 0.5KB（或按 config 上限），无 decisions 时零输出。
- [x] 不改 `decisions.md` 正文；不改既有必读集顺序。
- [x] 新增自测组；文档同步；`CHANGELOG.md` `[未发布]`；不升版本、不自动提交。

## Comments

- 2026-12-20：落卡，待维护者拍板 A/B/C。
- 2026-12-20：用户拍板「A + B 都做」（选项 C）。

## Answer

2026-12-20 完成（A+B），自测组 261（30 条断言）；全量 `npm test` 5693 通过 / 0 失败。

A（开场可见）：
- 新增只读解析 `scripts/lib/decisions-read.mjs`：`### YYYY-MM-DD · 标题` 整节（遇到 1–3 级非决策标题即收尾，后面的备注 / 其它小节不并进最后一条）、`[已废弃]` 判 deprecated（标题或正文）、`别名：` 行拆别名；`sortDecisionsRecent` 按日期新→旧（同日保持文件序）；`clipDecisionTitle` 截 36 字加省略号。`drift.mjs` 的锚点检查改为复用同一解析（G117 登记 `decisions-read: ['markdown']`，recall / drift 白名单各加一条边）。
- `recall` / `boot` 在 7 天摘要后输出 `DECISION <日期> · <标题>` 行：最近 `recall.recentDecisionItems` 条（默认 3，0=关闭，min 0 / max 20），总增量受 `recall.recentDecisionKB`（默认 1KB，min 1 / max 16）约束（计数行也计入字节上限）；`--verbose` 全量活决策；默认被条数或字节截断时给一行 `# 决策共 N 条（显示最近 K 条；--verbose 全量或 kom search <关键词>）`；无活决策零输出；不改 `decisions.md` 正文与既有必读集顺序。
- `injection.mjs`：`DECISION` 行与 `# 决策共` 计数行归 `summary` 分区，预算超限压缩时随 SUMMARY / LESSON 一起省略，摘要全省略时收走悬空计数行。

B（INDEX 派生）：
- 新增写侧 `scripts/lib/decisions-index.mjs`：`refreshDecisionIndex(proj, { dryRun })` 只改 INDEX「按问题找决策」分区（`<!-- kom:decisions-index:start/end -->` 标记；首次刷新替换手写段落；无该分区且无活决策时不加空段；新项目挂到「## 记忆导航」末尾）；条目格式 `- <日期> · <标题> — \`kom search <首别名或标题>\`（别名：…）`，排除 `[已废弃]`；幂等（内容不变不写盘）。
- `kom tidy`（含 `--dry-run` 预演）调用并回显 `决策索引刷新…`；写盘计入 tidy 的 `noteVer`。本仓已 dogfood：INDEX 由手写 5 条刷新为 36 条活决策派生块。
- 新增配置项 `recall.recentDecisionItems` / `recall.recentDecisionKB`（组 78 参数计数 56 → 58）；文档：`references/recall-protocol.md`、`references/command-reference.md`（recall / tidy 行）、`scripts/lib/usage.mjs` 帮助、`CHANGELOG.md` `[未发布]`。
- 未升版本、未提交。
