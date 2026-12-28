# 08：R8 参数解析支持 `--` 结束符（阶段二）

Status: resolved
Type: task
Blocked by: 无（可立即开始；建议在 07 之后，同改参数解析）
优先级：P2
阶段：二

**要构建什么：** `kom log -- "--x 开头的文本"` 与 `kom focus -- "-[x] …"` 能把 `--` 之后的参数原样当作文本录入；`--` 之前的开关照常解析。使用者不必为了工具限制改写措辞。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R8」。
落点：参数解析层；帮助与命令参考各一句；自测；`CHANGELOG.md` `## [未发布]`。
测试缝：A（CLI 子进程缝）。

## 验收标准

- [x] 解析层遇到独立的 `--` 即停止开关解析，其后所有参数按位置参数原样处理。
- [x] 定向断言（CLI 子进程缝）：`kom log -- "--x 开头"` 后当日日志原样含该文本；`kom focus -- "-[x] 文本"` 的焦点行原样；`kom log "摘要" --redact -- "--note"` 中 `--redact` 仍生效、`--note` 作为文本录入。
- [x] 既有「未知开关」类断言不受影响（不带 `--` 的输入行为逐字节不变）。
- [x] 帮助与命令参考各补一句 `--` 的用法；开关对账守卫全绿。
- [x] 改动写入 `### 变更`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：卡 08 完成并 resolved。`args.mjs` 的 `parseArgs` 遇独立 `--` 即把其后参数原样推入 positional 并结束开关解析；入口帮助拦截只认 `--` 之前的 `--help` / `-h` / `help`（`kom log -- "--help"` 是文本）；`usage.mjs` 与 `references/command-reference.md` 已各补一句；组 28 增 4 条 CLI 子进程断言（`log -- "--x 开头"` / `focus -- "-[x] 文本"` / `log "摘要" --redact -- "--note"` 里 `--redact` 生效且 `--note` 入正文 / `-- --help` 不触发帮助）；不带 `--` 的输入行为不变（组 28 364/0）；`CHANGELOG [未发布] ### 变更` 已登记。
