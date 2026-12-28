# 01：缺词候选大小写归一（A1）

Status: resolved
Type: task
Blocked by: 无
优先级：P1
阶段：未审模块只读审计 A1 修复

**要构建什么：** `findMissingTerms`（`scripts/lib/reflect-read-extra.mjs`）的 `asciiFiles` 改小写为键、另存首次出现的原始大小写作展示形，让同一标识符大小写混写时按「日报文件数」合并计数，不再拆桶漏提名或同词两形各列一条。

对应：`../spec.md`；来源 [2026-12-28 未审模块只读审计](../../../docs/plan/2026-12-28-unaudited-modules-audit.md) §二 A1 / §三 Q1。
落点：`scripts/lib/reflect-read-extra.mjs` `findMissingTerms`（`ascii` / `asciiFiles` / `form` / `push` / 排序）；`scripts/selftests/groups-f.mjs` 组 54。

## 验收标准

- [x] 三篇日报 `QuantumBanana` ×2 + `quantumbanana` ×1 → 缺词候选 1 个（`files: 3`，展示形取首次出现的大小写），不再 0 候选
- [x] 三篇全同大小写 `QuantumBanana` → 候选 1 个，展示形不变（既有 `groups-z` / `groups-f` 断言不回归）
- [x] `form` 形态记账（`.xxx` 扩展名形态判噪）与 `stopwords` / `dismissed` / `collected` / `learned` / `elsewhere` 仍按小写归一，`filtered` 行展示形与候选一致
- [x] 新增自测断言覆盖大小写混写场景；定向组 54 通过

## Answer

2026-12-28 完成：

- `scripts/lib/reflect-read-extra.mjs` `findMissingTerms`：行内扫描改 `ascii.add(lower)`（原 `m[0]`），新增 `asciiForm`（`lower -> 首次出现的原始大小写`，文件按日期升序、行序稳定故展示形确定）；`push(t, set, kind, shown = t)` 用展示形做判噪与输出（`classifyNoise` 内部本就小写化），`asciiFiles` 按 `set.size >= tokenMin` 合并计数；`scan.entries` 随之为去重（小写）后的术语数。
- `scripts/selftests/groups-f.mjs` 组 54 新增 A1 块：`QuantumBanana` ×2 + `quantumbanana` ×1 → 缺词候选段含 `QuantumBanana（标识符，3 个日报文件`，且不再出现 `quantumbanana（` 第二条。
- 验证：定向组 54 通过；`npm run check` 227/227。

## Comments

- 2026-12-28：`quotedFiles`（「」引用术语）保持原始键不动——引用术语按原文精确匹配，不在 A1 范围；`elsewhere` / `learned` / `dismissed` / `collected` 本以小写为键，未改动。
