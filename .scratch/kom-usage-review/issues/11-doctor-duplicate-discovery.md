# 11：体检重复发现

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 宿主原生读取通用技能根时，安装不再往该宿主自己的技能根建链接。体检把「宿主根链接与通用根指向同一本体」列为冗余并给出修复命令；修复走既有部署修复通道的确认门，不自动删。在同时扫两个根的宿主（如 ZCode）里，技能只出现一次。

对应用户故事：spec 第 25 条。

- [x] 登记为原生读通用根的宿主：安装后其宿主技能根下没有链接；
- [x] 沙箱里构造宿主根链接与通用根同指一个本体：体检报冗余并给修复命令；预演不改盘，确认后才移除链接且本体不动；
- [x] 非原生读通用根的宿主行为不变；
- [ ] ZCode 真机新会话的技能列表只出现一条 keep-one-memory（真机步骤需用户点头后执行）；
- [x] 宿主支持说明与命令参考同步；patch 升版与 CHANGELOG（「新增」）；全量自测与检查全绿。


## Answer

2026-12-19 实现完成；按仓库 `AGENTS.md` 版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 新增`，版本维持 `0.1.1`，未升 patch。

- ZCode 登记 `skillsViaAgents: true`（原生扫 `~/.agents/skills`）：`install --link` 不再往 `~/.zcode/skills` 建链接，技能只落通用根；其他非原生宿主行为不变。
- `scripts/lib/deploy-inspect.mjs` 新增 `redundantHostSkillLinks()`：原生宿主旧技能根链接与通用根解析到同一本体即判冗余；`doctor` 报「冗余技能链接」并给 `kom install --repair --yes`。
- `install --repair` 加入 `prune` 动作：默认预演只报告，`--yes` 才移除链接，通用根本体不动；走既有确认门，不自动删。
- 更新组 203（未接入点改 `.qoder`）并新增组 234（`scripts/selftests/groups-bg.mjs`）覆盖安装无链接、非原生行为不变、doctor 冗余与 repair 预演/确认；同步 `references/host-support.md` 与 `references/command-reference.md`。
- ZCode 真机新会话技能列表「只出现一条」尚未执行（需用户点头后的真机步骤）；沙箱与全量自测已覆盖。
- 验证：`npm run check` 167/167；定向组 203 / 234 共 33/0；全量 `npm test` 4705/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。本机三个宿主技能根下的链接都指向同一份稳定副本；Claude Code 与 Codex 是否也重复未验证。
- 2026-12-19：实现完成；真机 ZCode 技能列表验收待用户点头后执行，沙箱/全量测试已绿。
