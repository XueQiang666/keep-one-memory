# 07：R7 未知开关按命令列合法项（阶段二）

Status: resolved
Type: task
Blocked by: 无（可立即开始；建议先于 08，同改参数解析）
优先级：P2
阶段：二

**要构建什么：** 未知开关的报错只列「用户敲的那个命令」能用的开关（例如 `kom recall --bogus` 只列 `--verbose`；批次命令按子命令列），不再把全部约 90 个开关一股脑列出；没敲命令或命令未登记时仍列全量，便于判断是命令拼错还是开关拼错。

对应：`../spec.md` 与 `docs/plan/2026-12-27-audit-defect-remediation-roadmap.md`「R7」。
落点：参数解析层的未知开关报错；自测；`CHANGELOG.md` `## [未发布]`。
测试缝：A（CLI 子进程缝）。

## 验收标准

- [x] 解析层在首个位置参数是已登记命令（含批次子命令）时，只列该命令的合法开关；无命令或未登记命令时维持全量清单。
- [x] 定向断言（CLI 子进程缝）：`recall --bogus` 的报错只含 `--verbose` 且不含其它命令的开关；`batch list --bogus` 只列 `list` 子命令的开关；`--bogus`（无命令）仍列全量。
- [x] 报错首句与「写保护开关拼错会静默失效，故一律拒绝」的说明不变；退出码仍为 1。
- [x] 帮助与命令参考里若有引用该报错格式的说明，同步。
- [x] 改动写入 `### 变更`；`npm run check` + 定向组 + 全量 `npm test` 全绿；不升版本、不提交。

## Comments

- 2026-12-27：由 `/to-tickets` 从 2026-12-27 排期拆出，状态 ready-for-agent。
- 2026-12-27：卡 07 完成并 resolved。`args.mjs` 新增 `commandSwitchesOf`（已登记命令按 `CMD_SWITCHES` / `batch` 子命令按 `BATCH_SWITCHES` 列合法项，无命令或未登记返回 null 回落全量）与 `upcomingPositional`（未知开关在命令前时向后扫位置参数，值开关吞掉的下一项不算）；报错首句与写保护说明逐字不变、退出码 1；`usage.mjs` 与 `references/command-reference.md` 同步；组 28 增 6 条 CLI 子进程断言（`recall --bogus` / `batch list --bogus` / `--bogus` 全量 / `--bogus recall` / `recall --if-verse` / 文案逐字）；`npm run check` 227/227、组 28 360/0；`CHANGELOG [未发布] ### 变更` 已登记。
- 2026-12-27：两轴复审后补：`batch` 无子命令时列批次子命令并集（不再回落全量），组 28 再增 1 条断言（`kom batch --bogus`）；吞值规则抽成 `takesNextValue` 与 `parseArgs` 主循环共用；值开关后紧跟 `--` 时提示「-- 是结束符」；`command-reference.md` 段落归位为列表项并补 `batch --bogus`。
- 2026-12-28：子代理两轴复审后补：`commandSwitchesOf` 与入口 / `batch.mjs` 的命令、子命令查表一律改 `Object.hasOwn`（`constructor` / `toString` 等原型链键按未登记命令回落全量清单，不再抛 `TypeError`）；`usage.mjs` 的 R7/R8 说明移到帮助尾注（不打断命令表）；组 28 再增 3 条断言（`constructor --bogus`、`batch toString --bogus`、`constructor --verbose`）。
