# 01：S2 命令参考按命令族拆分 + 索引页（含自测锚定同步）

Status: resolved
Type: task
Blocked by: 无（可立即开始）
优先级：P2
阶段：S2 拍板项落地

**要构建什么：** `references/command-reference.md` 从 118KB / 296 行单文件拆成索引页与按命令族划分的多个文件，agent 查某个命令只需加载对应族文件；原内容、表行与章节标题不丢，全部开关词保留；既有文档守卫继续成立。

对应：`../spec.md`；排期 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md` §三 S2。
落点：`references/command-reference.md`（索引页）+ `references/command-reference-*.md`（14 个族文件）；`scripts/selftest-harness.mjs`（`readCommandReference()`）；自测组 28 / 229 / 237 / 251 / 257 / 258 / 259 / 260 / 261 / 272 / 276 / 277 / 278 / 279 / 286 / 70；`scripts/lib/cli-spec.mjs` 注释；`CHANGELOG.md` `## [未发布]`。

## 验收标准

- [x] 索引页 `references/command-reference.md` 保留原前导说明并新增命令族导航表（命令族 / 命令 / 文件）。
- [x] 按命令族拆为 14 个文件：config / init / recall / health / search / reflect / pref / focus-log / capture / tools / pitfalls / tidy / batch / write；各文件自带标题与表头，原表行与章节标题（含 `## 参数（config）`、`## 收尾与瘦身：何时触发`）原样保留。
- [x] 全部开关词保留：`groups-c1` 文档锚定（args 白名单每个开关都在命令参考出现）改读聚合文本后全绿。
- [x] 阈值守卫（组 229）覆盖新文件：`loadDocs()` 自动纳入 `references/*.md`，`SUMMARY_DOC_KEYS` 按族文件映射，`redAnn` 注入改到 tidy 族文件。
- [x] 其余文档锚定组（237 / 251 / 257 / 258 / 259 / 260 / 261 / 272 / 276 / 277 / 278 / 279 / 286 / 70）统一走 `readCommandReference()`，断言仍成立。
- [x] `npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。
- [x] 改动并入 `CHANGELOG.md` `## [未发布]` 的 `### 变更`（S2 条目）。

## Comments

- 2026-12-28：由排期 §十 拍板后立卡并开工；按「先确认 groups-c1 锚定改法」确认：`groups-c1.mjs` 改为读取 `references/command-reference*.md` 聚合文本（经 `selftest-harness.mjs` 新增的 `readCommandReference()`），不再钉死单文件。
- 2026-12-28：实现完成并 resolved。拆分为索引页（2827B）+ 14 个族文件（2488–17942B，单文件均 <18KB）；`groups-bb` 的 `SUMMARY_DOC_KEYS` 改为 `command-reference-recall.md`（recall 预算键）与 `command-reference-capture.md`（handoff 键），`redAnn` 注入改到 `command-reference-tidy.md`；其余锚定组改读聚合文本；`groups-c.mjs` 的 doctor 漂移测试仍写索引页（文件仍在、漂移仍被点名）。定向组（28 / 229 / 237 / 251 / 257–261 / 272 / 276–279 / 286 / 34–41 / 70 / 102 / 104）全绿，`npm run check` 227/227，全量 `npm test` 见当日 log。
