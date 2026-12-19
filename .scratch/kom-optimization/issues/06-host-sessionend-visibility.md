# 06：无 SessionEnd 宿主收尾兜底可见性

Status: ready-for-agent
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 当已安装/已配置的宿主中存在无 SessionEnd 事件的宿主（如 Trae / Trae CN / DSH）时，`kom status` 或 `kom doctor --hooks` 输出一行可见性提示：点名这些宿主「散场取证不可用 → 收尾手动 `kom capture`」。同时核对 `pendingNote` / `unclosedNote` 对未装钩子用户的实际覆盖（预期不产生 pending 证据），把结论写进宿主支持文档，不伪造证据、不改 recall 兜底触发条件、不改宿主安装逻辑。

对应用户故事：spec 第 28、29、30 条。

落点：`scripts/lib/hooks.mjs`（`inspectHookTarget` / 宿主表如已导出）、`scripts/lib/doctor.mjs`、`scripts/lib/recall.mjs`（status 摘要层）、`references/host-support.md`、`README.md` / `README.en.md` 宿主表、自测组。

验收标准：

- [ ] 配置含 `sessionEnd: false` 的宿主时，`status` 或 `doctor --hooks` 出现点名行（宿主名 + 手动 `kom capture` 指路）；无此类宿主时零输出；
- [ ] `kom hook status` 既有逐宿主提示与汇总行输出零回归；
- [ ] `pendingNote` / `unclosedNote` 覆盖结论核实并写入文档（未装钩子不会产生 pending 证据，不制造「已覆盖」假象）；
- [ ] `references/host-support.md` 与 README 中英宿主表口径与实现一致；
- [ ] 不新造替代钩子、不改宿主安装/接入逻辑；
- [ ] 新增自测；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
