# 01：handoff 脚手架与开场注入（阶段 1）

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 把 2026-11-18 设计稿的「阶段 1 候选」落成最小实现：`kom handoff new|check`（只做模板脚手架、体积 / 过期 / 敏感词校验，不调模型、不联网、不加依赖）+ `boot` / `recall` 对新鲜交接注入一行指针。不改 `recall` / `boot` 只读契约，不自动询问、不自动触发。

对应 spec：`../spec.md`「解决顺序」卡 01；设计依据：`docs/plan/2026-11-18-session-handoff-design.md` §五–§九。

落点：新增 `scripts/lib/handoff.mjs`；`scripts/kom.mjs` 命令分发；`scripts/lib/recall.mjs`（开场注入）；`scripts/lib/cli-spec.mjs` / `scripts/lib/usage.mjs`（帮助）；`config.defaults.json`（有效期与体积阈值）；`references/command-reference.md`、`SKILL.md` / `SKILL.en.md` 收尾节、`docs/plan/2026-11-18-session-handoff-design.md`（状态回写）；自测组。

## 目标

1. `kom handoff new`：在 `.keep-memory/local/handoff/<YYYY-MM-DD-HHmm>.md` 生成七要素模板（任务与目标 / 当前状态 / 在途改动 / 已排除的假设 / 下一步具体动作 / 待拍板 / 权威指针），并在接力棒「备注 / 现场状态」写一行指针 `交接：local/handoff/xxx.md（12h 内有效；读完改名 .used 或删除）`。
2. `kom handoff check`：校验最新交接——≤2KB、无密钥 / 凭据 / token 字样、是否超过有效期（默认 12h）、指针行是否存在且不指向不存在的文件；给出可读结果与退出码（通过 0，不通过 1）。
3. `boot` / `recall`：存在 ≤12h 的新鲜交接时，在注入里输出一行指针（不内联正文，计入既有注入预算）；过期交接不注入并提示清理。
4. 过期 / 已读交接不自动删除文件；`check` 报告，`.used` 改名或删除由使用者 / agent 做。

## 方案要点

- 路径与生命周期沿用设计稿 §六：`local/handoff/`（`local/` 已 gitignore，不入 git）；指针行放接力棒「备注 / 现场状态」；有效期走 `config.defaults.json` 新参数（建议 `handoff.ttlHours: 12`、`handoff.maxKB: 2`），不在代码写字面量。
- `new` 只建脚手架：不调模型、不读会话、不复制 durable 内容（正文留给当前模型填）；同分钟重复调用不覆盖已有文件（拒绝或追加序号），不静默丢内容。
- `check` 的敏感词规则是机械 grep（password / token / secret / 密钥 / 凭据 等），只做提示，不解析语义；`check` 不写记忆层。
- `boot` / `recall` 注入一行，不展开交接正文；`--verbose` 可多给路径与剩余有效期；`recall` / `boot` 保持只读。
- 不改 `kom log` / `kom focus` 的既有语义；不新增自动触发（询问协议写进 `SKILL.md` 收尾节，由 agent 在显式换场 / 有在途改动时问一次）。
- 中文 / 英文文档同步；新增自测组覆盖下述验收项。

## 验收标准

- [x] `kom handoff new` 在沙箱项目生成 ≤2KB 七要素模板 + 接力棒指针行；不调模型、不联网、零新依赖。
- [x] `kom handoff check` 对体积超限 / 超 12h / 命中敏感词 / 指针死链分别返回非 0 并给出原因；合格时返回 0。
- [x] `boot` / `recall` 对 ≤12h 新鲜交接输出一行指针（不内联正文，注入增量 ≤ 一行字节上限）；过期交接不输出指针并提示清理。
- [x] 交接文件落在 `local/handoff/`，不进 git；不自动删除任何交接文件。
- [x] 既有 `recall` / `boot` / `log` / `focus` 用例零回归；写前对账 / 锁语义不变。
- [x] 文档：`references/command-reference.md`、`SKILL.md` / `SKILL.en.md` 收尾节、设计稿状态回写、`CHANGELOG.md` `[未发布]`；自测组登记。
- [x] 不升版本、不自动提交。

## 风险与边界

- 每次收尾都问会变成打扰：触发门控沿用设计稿 §四（仅显式换场或本场有在途改动时问一次），本卡不新增自动询问。
- 旧交接污染新会话：12h 有效期 + 指针行显式标注；`check` 提示过期；不自动删除。
- 敏感内容进库：落 `local/` + `check` 机械提示 + 禁写清单（设计稿 §五）。
- 与接力棒双份维护：交接只写过程性内容，durable 一律给指针（设计稿 §二）。
- `boot` / `recall` 注入增量：只加一行指针，超预算时按既有折叠口径处理，不挤占必读集。

## Comments

- 2026-12-20：由 2026-12-20 对话盘点后落卡；依据 `docs/plan/2026-11-18-session-handoff-design.md` §九 阶段 1 候选。

## Answer

2026-12-20 完成，自测组 259（40 条断言）+ 全量 `npm test` 5644 通过 / 0 失败。

落点与最终形状：
- 只读面 `scripts/lib/handoff-read.mjs`（`handoffDir` / `listHandoffs` / `latestHandoff` / `handoffState` / `handoffPointers` / `pointerLine` / `handoffNotices`）；写侧 `scripts/lib/handoff.mjs`（`new` 建七要素模板 + 指针行，走写锁、`--if-ver` 对账、`markWriter` / `noteVer` / `touchActivity`；`check` 只读校验，问题退出 1）。
- 落点 `local/handoff/<YYYY-MM-DD-HHmm>.md`，同分钟冲突追加 `-2`…`-99`；文件名时间戳解析把 `-N` 序号算进排序（同分钟 `-2` 排在原文件之后），否则 `latestHandoff` 会取到旧文件。
- 指针行写在接力棒「备注 / 现场状态」分区首条（替换旧指针行，保留原行尾与「最后更新」日期）。
- `recall` 在 `PROJECT` 行后输出 `HANDOFF` 一行（`handoffNotices`，不内联正文，默认相对路径、`--verbose` 多给绝对路径与剩余有效期；过期给 `! 交接已过期…` 清理提示；指针死链 / 已读未清由 `kom handoff check` 报告）；`injection.mjs` 的 `linePart` 把 `HANDOFF` 归 `required`。
- 配置 `handoff.ttlHours: 12` / `handoff.maxKB: 2`（project, int）；`args.mjs` 登记 `handoff` 的 `--if-ver`；`KOM_READ_ONLY=1` 放行 `handoff check`、拒收 `handoff new`。
- 文档：`command-reference.md`、`README.md` / `README.en.md`、`SKILL.md` / `SKILL.en.md`（收尾第 3 条换场协议，仍 ≤8KB）、`references/recall-protocol.md`、设计稿状态、`CHANGELOG.md` `[未发布]`；自测注册表加组 259；组 117 归属表登记 `handoff-read` 与 `recall → handoff-read`；组 78 参数计数 52 → 54。
- 未升版本、未提交；后续卡 02（recall 结论注入放宽）与 03（decisions 可见性，待拍板）在 `../spec.md`。
