# 05：收尾写入触发全量机械瘦身

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** `kom log`（含 `--note` / `--open`，带 `--focus` 时由焦点写入路径统一执行一次）/ `kom focus` 写入成功后，在已持有的写锁与写前对账内自动执行**全部**机械可判、只搬不删的瘦身轴（过期快照、完成态勾行、到期意图、现场条目、桩降级、头部叙事、接力棒硬预算、`[已废弃]` 决策轮转、单日日志 >16KB 分区转存、日报按月合并/归档），复用既有阈值与幂等逻辑；零变化不输出，有变化回显一行转出摘要（条数 + 去向）。`recall` / `boot` 保持只读；`SessionEnd` 钩子保持只做 `capture` 取证；显式 `kom tidy` 既有契约不变（默认落盘，`--dry-run` 只预演不写盘）。此项**取代** `kom-usage-review` 中「其余轴只在显式瘦身触发」的旧口径。

对应用户故事：spec 第 11、12、13、14、17、18 条。

落点：`scripts/lib/loops.mjs` / `scripts/lib/loops-rotate.mjs` / `scripts/lib/tidy.mjs` 的机械轴调度、`scripts/lib/recall.mjs`（如共享统计）、`references/` 相关协议文档、自测组。

验收标准：

- [x] `kom log` / `kom focus` 后，五类机械轴任一命中即自动转存，原文可在归档检索到（只搬不删）；
- [x] 连续两次写入第二次零变化（幂等）；零变化时不输出转出回显；有变化时回显一行（条数 + 去向）；
- [x] 活决策正文、当前焦点、语义归并结果零改动；不删除任何历史记忆；
- [x] `recall` / `boot` 执行前后记忆层逐字节不变；`SessionEnd` 的 `capture` 行为与口径不变（仍只取证，不写共享记忆）；
- [x] 显式 `kom tidy` 既有契约不变（默认落盘；`--dry-run` 只预演不写盘），退出码与输出契约不变；`--days` 行为不变；
- [x] 写前对账、换防三态、写入时既有两类转存零回归（相关既有组全绿）；
- [x] 文档口径同步（记录取代旧限制；capture-rules/recall-protocol/command-reference 按需）；新增自测；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

2026-12-19 实现完成（未升版本、未提交；改动进 `CHANGELOG.md` `[未发布]`「变更」段）。

- 新增 `scripts/lib/log-append.mjs`：把 `appendLog` / `LOG_HEADINGS` / `LOG_SKELETON` 从 `loops.mjs` 迁出（loops 仍 re-export），解开 loops ↔ tidy 循环依赖；`tidy.mjs` 改用新模块追加日志。
- `scripts/lib/tidy.mjs` 新增 `tidyOnWrite(proj, opts)` 与 `summarizeWriteTidy(res)`：先走既有 `rotateLoopsOnWrite`（过期快照 / 完成态，`--keep-old` 刚留的快照受保护、归档标签与既有口径不变），再跑其余机械轴——`tidyLoops`（意图到期、现场条目、桩降级、头部叙事，传 `protect` / `label` / `writer`）、`tidyDecisions`、`tidyLogs`、`trimLoopsBudget`；每轴独立捕获错误，失败不抛断主写入。
- `scripts/lib/loops.mjs`：`setFocus`（非 batch 内部流转）与 `cmdLog`（不带 `--focus` 时）在写锁内调用 `tidyOnWrite`；回显一行汇总（快照/完成态部分沿用原措辞，其余轴拼接在同一条 `写入时转存：…` 内），零变化不输出；失败告警沿用「写入时转存失败…未回滚」文案；`focus` / `log --focus` 的 MEMVER 取瘦身后最终态；普通 `log` 仅当机械瘦身实际改过接力棒时才在 `noteVer` 中续写接力棒分片（未改不续写，保持「不喂平对账分片」）。
- 显式 `kom tidy` 契约未动（缺省落盘、`--dry-run` 预演；`--days` 不变）；`recall` / `boot` 只读；`SessionEnd` 行为未动；`batch` 内部 `setFocus(quiet)` 不触发。
- 文档同步：`SKILL.md` / `SKILL.en.md`（均 ≤8KB）、`references/command-reference.md`、`references/recall-protocol.md`、`references/memory-hygiene.md`；顺带更正 spec 中把显式 `tidy` 写成「默认 dry-run / `--apply`」的口径错误（现行为是缺省落盘 + `--dry-run` 预演）。
- 自测：新增组 247（`scripts/selftests/groups-bl.mjs`），覆盖两入口全轴触发、单行汇总、`--note` / `--open` 入口、二次写入幂等、`recall`/`boot` 只读、显式 tidy 契约、桩降级与棒硬预算轴、普通 `log` 遇外部改棒时跳过棒轴（其余轴照跑、后续 `log --focus` 仍拒写）；注册到 `scripts/selftest-groups.mjs`。
- 复查修补：`loops.mjs` 抽出 `runWriteTidy` / `reportWriteTidy` 去重；普通 `log` 用 `batonSliceChangedSinceRead` 判断棒分片读后是否被外部改过，改过则 `tidyOnWrite({ skipLoops })` 跳过棒轴（含预算）不吞外部改动；`lessonGap` 在瘦身前判定，不被头部叙事转存条目掩盖；`SKILL.md` / `SKILL.en.md` 对账句补口径（仍 ≤8KB）；`recall-protocol` / `command-reference` 同步。
- 验证：`npm run check` 174/174；组 247 79/0；定向既有组（102/104/117/195/200/222/226/228/229/230/237/242/243/244/247）全绿；全量 `npm test` 5087/0（214.3 s，6 worker）；`kom build` + `build --check` 通过（119 交付物 · v0.1.2 · 72d3b721cda0）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。与 UG-04 剩余范围重叠：落地后回写 UG-04 卡。
- 2026-12-19：实现完成并 resolved；全量自测 5067/0；UG-04 剩余范围（统一提示、长条目警告）仍待卡 03/04，落地后一并回写 UG-04。
