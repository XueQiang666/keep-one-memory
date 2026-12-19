# 05：写前对账按改写范围

Status: resolved
Type: task
Blocked by: 无
优先级：P0

**要构建什么：** `kom focus` 与 `kom log --focus` 的缺省写前对账只比对本次要改写的接力棒文件。按收尾清单直接编辑过决策文件或日志之后，收尾写入一次成功，不再被当成并行写入拒收。接力棒本身在读取后被改过时仍然拒写。

批次、发布、瘦身、参数写入仍做整层对账；显式 `--if-ver` 仍是整层语义；非本机落盘的读侧指纹仍直接拒写；旧读侧记录没有分片信息时回退整层。指纹归一化口径与整层指纹同尺，不引入第二套哈希。

对应用户故事：spec 第 10–13 条。

- [x] recall 之后直接编辑决策文件，再跑 `log --focus`：退出码 0，日志与接力棒两处写入都落盘；
- [x] recall 之后直接编辑接力棒，再跑 `log --focus`：仍拒写，文案给重读路径；
- [x] 批次、发布、瘦身、参数写入在记忆层任意文件被改过后仍拒写；
- [x] 显式 `--if-ver` 的行为与现状逐字节一致；
- [x] 非本机落盘的读侧指纹仍拒写；升级前落盘的旧读侧记录（无分片）回退整层对账；
- [x] 仅行尾或 BOM 变化不触发拒写；
- [x] 回忆协议、命令参考、技能入口同步；patch 升版与 CHANGELOG（「修复」）；
- [x] 既有读侧指纹拒写用例零回归；全量自测与检查全绿。

## Answer

2026-12-19 实现完成（未提交；按仓库 `AGENTS.md` 版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 修复`，版本维持 `0.1.1`，未升 patch）。

- `scripts/lib/memory.mjs`：
  - `memVersion` 在既有遍历中顺带产出单文件内容哈希 `slices`（复用 `normalizeForHash` + md5 前 12 位，与整层指纹同尺，不引入第二套哈希）。
  - `noteVer` 把范围对账目标 `open-loops.md` 的分片随 `.kom-lastver.json` 落盘（只记目标文件，不随文件数膨胀）；`readLastVerInfo` 解析 `slices`，旧档无该字段返回 `null`。
  - `assertVersionForWrite`：显式 `--if-ver` 路径原样走整层 `assertVersion`；缺省路径先过非本机 `host` 闸，再按 `opts.target` 走 `assertVersionForTarget`——目标分片不一致拒写（分支切换按 git 检出分流文案，否则并行写入文案；均给 `kom recall` 重读与 `--if-ver` 当前整层指纹强写），目标文件不可读或不存在直接拒写；读侧记录无分片或分片未覆盖目标时回退整层。抽出 `changeForceHint` / `branchSwitchOf` 共用，显式整层文案逐字节不变。
- `scripts/lib/loops.mjs`：`cmdFocus` 与 `cmdLog` 仅在带 `--focus` 时传 `target: 'open-loops.md'`；不带 `--focus` 的 `log` 与 batch / release / tidy / config 仍走整层。
- 测试：新增组 228（`scripts/selftests/groups-ba.mjs`，34 条断言）覆盖改决策与日志后 `log --focus` / `focus` 放行、改接力棒拒写且不落盘（含分支检出分流与 `log --focus`）、batch / release / tidy / config / 无 `--focus` 日志仍整层拒写、显式 `--if-ver` 仍整层且文案不变、非本机 lastver 拒写、无分片与空分片旧档回退整层、接力棒仅 BOM/CRLF 变化放行、目标文件被删除直接拒写。更新既有组 34（用无分片旧档验证分支检出文案）与组 44（`--if-ver=` 缺省兜底改为改接力棒触发）。
- 文档同步：`references/recall-protocol.md`、`references/command-reference.md`、`references/memory-architecture.md`、`SKILL.md` / `SKILL.en.md`（维持 24KB 内）、`README.md` / `README.en.md` 写前对账口径。
- 评审（两轴）后收敛：`opts.target` 单目标替代数组、lastver 只持久化目标分片、目标缺失给出明确拒写路径、补充边界与无 `--focus` 日志测试、同步 README。
- 验证：`npm run check` 161/161；定向组 228 共 34/0（组 34 / 44 回归通过）；全量 `npm test` 4595/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。一手记录见 `.scratch/archive/recall-capture-remediation/issues/11-hook-deployment-accounting.md` 的 Comments（12-13）。
- 2026-12-19：实现完成；两轴评审通过（设定项：README 口径、共享文案 helper、单目标、只持久化目标分片、边界测试已补）。
