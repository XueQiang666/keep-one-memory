# 第二轮脚本审计：批次边界、静默成功与跨平台写入（2026-11-12）

- 审查范围：`scripts/` 全部 `.mjs` 当前实现（版本 `0.0.4`），重点覆盖 A 批新增的只读模式、`batch done` 回滚与锁模块
- 方法：静态通读 + 临时 `KOM_HOME` / `KOM_TOOLS_HOME` 沙箱动态复现；未触碰真实配置
- 验证基线：`npm run check` 通过；`node scripts/selftest.mjs` 1109 通过 / 0 失败（B 批修复后）
- 状态：B-01～B-08 已修复

## 一、总览

| ID | 等级 | 标题 | 复现 |
|---|---|---|---|
| B-01 | P1 | `batch adopt` 与 `.current` 不限制在 `batches/` 内，可认领并改写记忆层外的文件 | 已复现 |
| B-02 | P1 | `batch new` 名称 / `--doc` / `release` 版本未单行化，换行可向批次文件注入伪卡片 | 已复现 |
| B-03 | P1 | `forget` 在非项目目录按目录名退册，误删同名真实项目的登记行 | 已复现 |
| B-04 | P1 | 接力棒缺失时 `batch done` / `close` 静默跳过水位推进并退出 0 | 已复现 |
| B-05 | P1 | `readText` 把「不可读」当成「不存在」，`pref` / `tidy` 的读改写可能覆盖不可读文件 | 推断，未稳定复现 |
| B-06 | P2 | `log --note --open` 静默只记 `--note`，却仍打印 `--open` 的同步提示 | 已复现 |
| B-07 | P2 | `wire` 向 CRLF 指令文件插入 LF 指针块，产生混合行尾 | 已复现 |
| B-08 | P2 | `unwire` 不持写锁，且锁 key 不覆盖被写的编辑器文件 | 代码审查 |

复现均在 `%TEMP%\kom-audit-*` 沙箱内完成，`KOM_HOME` 与 `KOM_TOOLS_HOME` 均指向沙箱。

## 二、逐项

### B-01 `batch adopt` / `.current` 路径穿越

**证据**

```text
> batch adopt '..\..\VICTIM.md'
EXIT=0
✓ 已认领当前批次：..\..\VICTIM.md
```

`VICTIM.md` 位于项目根、在 `batches/` 之外，只要前十行有 `> ... 状态：进行中` 就会被当作批次文件。
后续 `batch done` / `close` 会改写它的状态行与勾选框。

**根因**：`scripts/lib/batch.mjs:205` 直接 `path.join(batchesDir(proj), name)`，未校验 `name` 是否为裸文件名；
`loadBatch` 同样信任 `.current` 的内容（`scripts/lib/batch.mjs:74-75`），`..` 可逃出 `batches/`。

**影响**：误传路径或恶意仓库里的 `.current` / 提示词可让 `kom` 改写记忆层外的 Markdown 文件；
破坏「批次状态只存在于 `.keep-memory/batches/`」的边界。

**建议**：`adopt` 只接受 `path.basename(name) === name` 且以 `.md` 结尾；读取 `.current` 后校验解析结果仍在
`batchesDir` 内（`path.relative` 不以 `..` 开头）。不合法时退出 1 并说明原因。

**验收**：`batch adopt ..\..\x.md`、`batch adopt C:\x.md` 均退出 1；伪造 `.current` 指向外部文件时
`list` / `done` / `close` 拒绝并以无在途批次处理，外部文件零改动。

### B-02 批次创建参数未单行化

**证据**

```text
> kom batch new "X`n- [x] INJECTED"
EXIT=0
# 批次：X
- [x] INJECTED
```

`--doc` 与 `release` 版本号同样未单行化；`batchSkeleton` 把值直接拼进 Markdown（`scripts/lib/batch.mjs:22-34`）。

**根因**：`batch new` 的 `name`、`--doc`，以及 `release` 的 `ver` 没有走 `oneline()`；批次文件是
进度真相，逐行解析卡片与状态，换行会改变结构。

**影响**：多行标题 / 文档名 / 版本号可注入伪卡片、伪状态行或额外的 `##` 分区；`batch close` 的
「全部完成」判断、`drift` 的卡片基线与 `recall` 的在途提示都会被误导。

**建议**：`name`、`doc`、`ver` 统一 `oneline()`；`doc` 为空则不写权威文档行；`ver` 为空直接报用法错误。

**验收**：带换行的 `batch new` / `--doc` / `release` 不产生额外行，批次文件结构与模板逐行一致。

### B-03 `forget` 在非项目目录按目录名退册

**证据**

```text
# 已在 work\projA 初始化并登记，随后进入无关的 other\projA
> kom forget
EXIT=0
# 全局 projects.md 中 projA 的登记行消失
```

**根因**：`scripts/lib/registry.mjs:153` 使用 `findProject(CWD)?.root ?? CWD`；当当前目录没有记忆层时，
退化成「按当前目录名退册」，而 `forget` 的匹配键只有项目名。

**影响**：在任意同名目录（如另一个仓库的同名 worktree、临时解压目录）误执行 `forget`，会静默删掉
真实项目的登记行；后续 `recall` 的项目清单与活跃度不再包含该项目，直到再次 `init` 或写记忆才补回。

**建议**：`findProject(CWD)` 为空时直接退出 1，提示「当前目录不是项目；按名退册请用 `--dir <路径>`」；
`--dir` 仍保留现有的「记忆层目录自动回退到项目根」行为。

**验收**：非项目目录执行 `forget` 退出 1 且登记册零改动；`forget --dir` 与项目内执行行为不变。

### B-04 接力棒缺失时的静默成功

**证据**

```text
# open-loops.md 在 batch start 前就被删除
> kom batch done K1
EXIT=0
! open-loops.md 不存在，跳过焦点刷新
  批次卡片已全部完成，可 kom batch close
# 批次卡已是 [x]，当前焦点没有推进
```

`kom focus "…"` 同样退出 0（`scripts/selftests/groups-a.mjs:403` 现有断言把这一行为固定为「不崩」）。

**根因**：`setFocus` 在 `open-loops.md` 缺失或 `## 当前焦点` 分区缺失时只 `warn` 后 `return`
（`scripts/lib/loops.mjs:29-41`），调用方无法区分「刷新成功」与「跳过」。A-02 的回滚只覆盖抛错，
覆盖不到「跳过」。`cmdFocus`（`scripts/lib/loops.mjs:107-116`）与 `batch done/close` 都按成功退出。

**影响**：与 A-02 要防的半状态完全一致——卡片已完成、焦点水位没有推进，且调用方按退出码判断为成功。
`focus` 则是零写入报成功，与「判断成败请用退出码」的契约冲突。

**建议**：`setFocus` 返回结果（`ok` / `missing-file` / `missing-section`）；`focus` 对两种跳过退出 1；
`batch done` / `close` 在跳过时退出 1 并让 A-02 的回滚生效（或至少明确告警为失败）。
若保留 `focus` 的容错定位，则文档必须改成「退出码 0 不代表已写入」，并同步现有测试。

**验收**：删除 `open-loops.md` 后 `focus` 退出 1；`batch done` 退出 1 且批次卡回滚为在途；
`open-loops.md` 存在时行为不变。

### B-05 `readText` 混淆「不可读」与「不存在」

**根因**：`scripts/lib/base.mjs:49-51` 捕获所有读取异常并返回 `null`。读改写路径把 `null` 当成空文件：

- `scripts/lib/prefs.mjs:55`：`(readText(p) || '')` 后整文件重写 `profile.md`；
- `scripts/lib/tidy.mjs:364`：月度合并把不可读的 `log/YYYY-MM.md` 当成不存在，重写为仅含本次内容。

**影响**：云盘占位文件、ACL 异常、Windows 共享冲突等「读失败但写成功」的窗口下，可能用新内容覆盖
原文件其余条目。该窗口未在 Windows 上稳定复现，按潜在数据风险登记。

**建议**：区分 `ENOENT`（不存在）与其他错误：仅 `ENOENT` 返回 `null`，其余抛出或返回错误标记；
`pref` / 月度合并遇到不可读直接失败并提示先恢复文件，不做读改写。

**验收**：函数级用例模拟 `EACCES` / `EBUSY`，`pref` 与月度合并退出 1，目标文件内容不变。

### B-06 `log --note --open` 的静默优先级

**证据**

```text
> kom log "冲突开关测试" --note --open
EXIT=0
# 条目落在「## 结论 / 踩坑」，同时打印「记得同步更新 open-loops.md」
```

**根因**：`scripts/lib/loops.mjs:185-187` 用三元表达式先判 `--note`，`--open` 被忽略；但
`scripts/lib/loops.mjs:191` 仍无条件按 `--open` 打印提示。`pref` 对 `--style --tool` 有互斥校验，
`log` 没有。

**建议**：`--note` 与 `--open` 同时出现时退出 1；或明确后者优先并在文档写明。推荐互斥报错。

**验收**：`log "x" --note --open` 退出 1，日志零改动；单独使用两个开关行为不变。

### B-07 `wire` 在 CRLF 文件中插入 LF 块

**证据**

```text
# 预置 CRLF 的 ~/.claude/CLAUDE.md，跑 kom init --global
CRLF=4  LF-only=6
```

**根因**：`scripts/lib/wire.mjs:16-36` 的指针块固定用 `\n` 拼接后追加/替换，未沿用目标文件的行尾；
原内容保留 CRLF，新块是 LF。

**影响**：Windows 下指令文件出现混合行尾，diff 噪音、部分工具按行尾判定的行为异常；不影响指针功能。

**建议**：检测目标文件首个换行，统一用该行尾拼接指针块；新文件默认 LF。

**验收**：CRLF 文件 wire 后全文件行尾一致；LF 文件行为不变；重复 wire 幂等。

### B-08 `unwire` 无锁与锁 key 不覆盖目标文件

**根因**：`wireGlobal` 抢 `GLOBAL_HOME` 的锁（`scripts/lib/wire.mjs:108`），`cmdUnwire`
（`scripts/lib/wire.mjs:265-294`）完全不抢锁；两者实际写的是 `TOOLS_HOME` 下的编辑器文件，
锁 key 与被写文件不是同一对象。

**影响**：本机并发 `wire` / `unwire`（或两个 `unwire`）可交错读改写同一指令文件，后写者覆盖先写者；
与 A 批宣称的「本机并发由写锁串行化」不一致。

**建议**：`unwire` 至少使用与 `wire` 相同的全局锁；若要把锁做准，应按被写文件或 `TOOLS_HOME`
取锁。锁用例不要只靠手写锁文件，补一条真实双进程竞争。

## 三、与既有台账的关系

- B-01 / B-02 属于批次文件的**输入边界**，D/A 两批未覆盖；A-02 只处理了写入失败，没有处理路径与内容注入。
- B-04 是 A-02 的**残余窗口**：回滚覆盖抛错，不覆盖 `setFocus` 的静默跳过。
- B-05 与 D-09（权限保留）同属文件读写健壮性，但方向相反：D-09 防降权，B-05 防误覆盖。
- B-06 / B-07 / B-08 属契约与跨平台一致性，不改变数据模型。

## 四、建议修复顺序

1. **B-01**：先收紧批次文件路径，避免后续所有批次命令继续扩大影响面。
2. **B-02**：统一批次创建参数的单行化，配合 B-01 补回归。
3. **B-03**：`forget` 非项目目录拒收，改动小、风险低。
4. **B-04**：让 `setFocus` 返回结果并贯通 `focus` / `batch done` / `close` 与 A-02 回滚。
5. **B-05**：区分 `ENOENT` 与其他读错误；补函数级故障注入。
6. **B-06 / B-07 / B-08**：互斥校验、行尾保持、`unwire` 加锁与真实双进程用例。

## 五、修复记录（2026-11-12，版本 0.0.5）

| ID | 修复 |
|---|---|
| B-01 | `batch.mjs` 增加 `assertBatchFilename`：`adopt` 只接受 `batches/` 下裸 `.md` 文件名；`loadBatch` 校验 `.current` 内容，非法值在写模式清除、只读模式忽略；`setCurrentBatch` 统一收口 |
| B-02 | `batchSkeleton` 对名称与 `--doc` 调 `oneline()`；`batchCreate` 文件名基于单行化名称；`cmdRelease` 版本号单行化 |
| B-03 | `cmdForget` 无 `--dir` 时要求 `findProject(CWD)` 命中，非项目目录退出 1 并提示改用 `--dir` |
| B-04 | `loops.mjs` 新增 `setFocusReady`，`setFocus` 返回成功/跳过；`focus` 跳过时退出 1；`batch start` / `done` / `close` 与 `log --focus` 在写前检查接力棒，缺失即退出 1（`done` 因此不会留下卡片完成但水位未推进） |
| B-05 | `base.mjs` 新增 `readTextOrThrow`（仅 ENOENT/ENOTDIR 返回 null）；`pref` 与日志月度合并改用它，不可读时拒绝覆盖；入口识别 `komRead` 错误 |
| B-06 | `cmdLog` 拒绝 `--note` 与 `--open` 同时出现，日志零改动 |
| B-07 | `upsertBlock` / `removeBlock` 检测目标文件行尾，CRLF 文件写入 CRLF 指针块 |
| B-08 | `cmdUnwire` 进入时抢 `GLOBAL_HOME` 全局锁，与 `wire` 串行化 |

回归：`npm run check` 32/32；全量自测 1109 通过 / 0 失败 / 898 次 kom 调用 / 162.6s / 6 worker。
新增断言覆盖：adopt 路径穿越、非法 `.current` 自愈、批次参数换行注入、非项目目录退册、接力棒缺失时
`focus`/`batch done`/`batch close`、pref 不可读拒写、`log --note --open` 互斥、CRLF wire、持全局锁时 `unwire` 拒写、严格读取函数。
