# 04：tidy 的轴清单与运行器只有一份（C6）

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 把「瘦身有哪些轴、每轴用什么选项、哪些轴同属接力棒族（可被 `skipLoops` 跳过、旋转失败时连带跳过）、失败是收集还是抛出」收成一份轴清单 + 一个运行器；`tidyOnWrite`（写侧）与 `cmdTidy`（显式命令）只选择轴集合与失败策略，不再各自排一遍同一组轴。

对应卡：`./01-deepening-priority.md` C6；来源 2026-12-26 架构评审。前置：卡 02（C1，`1d1504e`）与卡 03（C3，`b981ab9`）已 resolved 并提交。

## 现状（逐条证据）

1. **两个入口各排一遍同一组轴**：
   - `scripts/lib/tidy.mjs:461-499` `tidyOnWrite`：① `rotateLoopsOnWrite`（失败置 `rotateOk=false`，跳过其余接力棒轴）② `tidyLoops(proj, { days: tidyDays(proj), dryRun: false, protect, label: '写入时转存', writer })` ③ `tidyDecisions(proj, {})` ④ `tidyLogs(proj, {})` ⑤ `trimLoopsBudget(proj, { dryRun: false })`；逐轴 `try/catch` 收集 `{ axis, error }`（轴名分别为 `loops` / `decisions` / `logs`），最后对比前后 `open-loops.md` 计算 `touchedLoops`。
   - `scripts/lib/tidy.mjs:573-578` `cmdTidy`：`tidyLoops({ days, dryRun })` → `tidyDecisions({ dryRun })` → `tidyLogs({ dryRun })` → `trimLoopsBudget({ dryRun, label: 'tidy' })` → `refreshDecisionIndex({ dryRun })`；不捕获单轴错误（抛出即中止），不含 `rotateLoopsOnWrite`，多一个决策索引轴。
2. **轴的归属与门控知识散落两处**：`skipLoops` 跳过哪些轴（rotate / loopsExtra / budget）、`rotateLoopsOnWrite` 失败为何连带跳过 `loopsExtra` 与 `budget`（`tidy.mjs:474-496` 注释：同一归档路径多半同样失败）、`protect` / `writer` / `label` 只传给哪几轴、`days` 在写侧取 `tidyDays(proj)` 而 CLI 取 `--days` 解析值——新增一轴或改默认值必须同时改两个函数，并记得把新轴登记进 `skipLoops` / `rotateOk` / `touchedLoops` 的门控。
3. **错误策略与调用面**：写侧只由 `scripts/lib/loops.mjs:77-79` `runWriteTidy` 调用，调用点是 `setFocus`（`loops.mjs:277`）与普通 `log`（`loops.mjs:428`，带 `skipLoops`）；错误由 `reportWriteTidy`（`loops.mjs:82-95`）逐条去重警告、不打断主写入；`summarizeWriteTidy`（`tidy.mjs:502-530`）按结果键读 `loopsRotate` / `loopsExtra` / `decisions` / `logs` / `budget`。`cmdTidy` 由 `scripts/kom.mjs:166` 直接调用。
4. **现有守卫**：组 272（`scripts/selftests/groups-cf.mjs:26-27`）要求源码保留字面 `export function tidyOnWrite`、`loops.mjs` 含 `tidyOnWrite` 与 `runWriteTidy`，且命令参考小表写明「`tidyOnWrite` 五轴自动瘦身」；写侧行为由组 226（`groups-ay`）、243/244（`groups-bk`）、247（`groups-bl`）覆盖（回显一行、归档块头、`tidy.days=0` 保护、桩降级与硬预算）。近 40 提交 `tidy.mjs` 改动 7 次，轴还在长。

## 目标

1. **一份轴清单**：在 `scripts/lib/tidy.mjs` 内定义有序轴表（如 `TIDY_AXES`），每项描述 `key`（结果键）、`errorAxis`（错误上报轴名）、`loops: true|false`（是否接力棒族）与 `run(proj, ctx)`；`rotate` / `loopsExtra` / `decisions` / `logs` / `budget` / `decisionIndex` 的调用参数从 `ctx`（`days` / `dryRun` / `protect` / `writer` / `label`）派生，不再写死在两个入口。
2. **一个运行器**：如 `runTidyAxes(proj, { ctx, select, onError })`：
   - 按轴表顺序执行被选中的轴，返回以 `key` 为键的结果对象（写侧键名保持 `loopsRotate` / `loopsExtra` / `decisions` / `logs` / `budget`，CLI 侧可取 `loopsExtra` / `decisions` / `logs` / `budget` / `decisionIndex`）；
   - 接力棒族门控收进运行器：`skipLoops` 跳过全部 `loops: true` 轴；`rotate` 轴失败时跳过其余 `loops: true` 轴（决策 / 日志轴照常执行）；
   - 失败策略二选一：`onError: 'collect'` 逐轴捕获并记入 `errors`（轴名沿用现口径：`rotate` / `loopsExtra` 记 `loops`，`decisions` 记 `decisions`，`logs` 记 `logs`，`budget` 记 `budget`），`onError: 'throw'` 直接抛出中止（CLI 现行为）。
3. **两个入口只选轴与策略**：
   - `tidyOnWrite(proj, opts)`：调用运行器（全轴、`label: '写入时转存'`、`writer: opts.writer || 'focus'`、`days: tidyDays(proj)`、`dryRun: false`、`protect: opts.protect`、`skipLoops: opts.skipLoops`、`onError: 'collect'`），补 `touchedLoops` 前后对比，返回结构不变 `{ loopsRotate, loopsExtra, decisions, logs, budget, errors, touchedLoops }`。
   - `cmdTidy`：调用同一运行器（含 `decisionIndex` 轴、`label: 'tidy'`、`days` 取 `--days` 或 `tidyDays(proj)`、`dryRun: dry`、`onError: 'throw'`），后续回显、告警、`noteVer` 判据不变。
4. **行为零变化**：轴顺序、每轴收到的选项、返回值形状、写侧 `errors` 的 `axis` 名与去重警告文案、`skipLoops` / 旋转失败门控、CLI 的锁 / 版本对账 / 并行检查 / dry-run / 退出码 / 输出逐字不变；`summarizeWriteTidy`、`reportWriteTidy`、`runWriteTidy` 不改。

## 不做什么

- 不改各轴实现（`tidyLoops` / `tidyDecisions` / `tidyLogs` / `trimLoopsBudget` / `rotateLoopsOnWrite` / `refreshDecisionIndex`）的内部逻辑与归档格式。
- 不合并 `tidyGlobal`（全局层瘦身是独立入口与独立报告，不在本卡范围）。
- 不改 `loops.mjs` 的调用时机、锁与 `skipLoops` 判定（`batonSliceChangedSinceRead`）；不动写侧回显文案与 `summarizeWriteTidy` 的措辞。
- 不新增 CLI 开关或命令；不改命令参考小表与 `SKILL.md`（行为与「五轴自动瘦身」口径不变）。
- 不把轴表拆成新模块：`tidy.mjs` 已是轴实现与入口的共同拥有者，单文件内收口即可（避免新增无谓依赖边）。

## 方案要点

- 轴表项只描述「怎么调这一轴」：`run: (proj, ctx) => tidyLoops(proj, { days: ctx.days, dryRun: ctx.dryRun, protect: ctx.protect, label: ctx.label, writer: ctx.writer })` 等；写侧与 CLI 的差异全部落进 `ctx`（含 `scope` 选轴），轴函数调用点全文件只剩轴表一处（源码守卫可钉）。
- 写侧 `days` 默认取 `tidyDays(proj)`：由 `tidyOnWrite` 在构造 `ctx` 时求值（保持每次调用现算，不缓存）；CLI 的 `days` 已在 `cmdTidy` 解析并校验，直接传入。
- 写侧 `rotateOk` 语义：运行器在 `rotate` 轴抛错时把接力棒族标记为跳过；`skipLoops` 为真时直接不选接力棒族轴（`loopsRotate` / `loopsExtra` / `budget` 结果保持 `null`，与现状一致）。
- 写侧错误轴名映射：`rotate` / `loopsExtra` → `loops`，`budget` → `budget`，`decisions` → `decisions`，`logs` → `logs`（逐轴沿用原 `errors.push({ axis })` 口径）；CLI 不收集错误（`onError: 'throw'`），不产生 `errors` 字段需求。
- 保留组 272 字面：`export function tidyOnWrite`、`loops.mjs` 的 `tidyOnWrite` 与 `runWriteTidy` 引用；`summarizeWriteTidy` 继续按原结果键消费。

## 验收标准

- [x] 轴清单与运行器单点：源码守卫（新组 282）证明 `tidyLoops(` / `tidyDecisions(` / `tidyLogs(` / `trimLoopsBudget(` / `rotateLoopsOnWrite(` / `refreshDecisionIndex(` 在 `tidy.mjs` 中的调用点只出现在轴表/运行器内，`tidyOnWrite` 与 `cmdTidy` 都经由同一运行器；轴名只在一处登记。
- [x] 写侧行为不变：`skipLoops` 跳过接力棒族但照跑决策 / 日志；`rotate` 失败记一条 `axis: 'loops'` 并跳过 `loopsExtra` / `budget`，决策 / 日志照跑；`touchedLoops` 仍按前后 `open-loops.md` 变化计算；`errors` 形状与去重警告文案不变。
- [x] CLI 行为不变：`onError: 'throw'` 遇错中止；`decisionIndex` 只在 CLI 轴集合里；`--dry-run` 不写盘且各轴收到 `dryRun: true`；锁 / 版本对账 / 并行检查 / 回显 / `noteVer` 判据原样。
- [x] 既有组 226 / 243 / 244 / 247 / 272 及 tidy 相关组全绿；新增组 282 覆盖：轴表单点源码守卫、写侧收集错误与门控矩阵（含旋转失败与 `skipLoops`）、CLI 抛错中止、CLI 与写侧轴集合差异（`decisionIndex` / `rotate`）。
- [x] `npm run check` 通过；全量 `npm test` 不引入新失败（当前基线 6340 通过 / 0 失败）；`CHANGELOG.md` `## [未发布] ### 变更` 记录。

## Answer

2026-12-26 完成（新增组 282 共 54 条断言；受影响组 222 / 226 / 243 / 244 / 247 / 263 / 272 / 280 全过；复审修复后全量 `npm test` 6395 通过 / 0 失败，基线 6340；`npm run check` 219 / 219 通过；版本仍 0.1.11、工作区改动未提交）。

- `scripts/lib/tidy.mjs`：新增有序轴表 `TIDY_AXES`（`loopsRotate` → `loopsExtra` → `decisions` → `logs` → `budget` → `decisionIndex`，每项含 `key` / `errorAxis` / `loops` / 适用入口 `scopes`（`write` / `cli`）/ 可选 `rotate` / `run(proj, ctx)`；轴 key 只登记一处）与运行器 `runTidyAxes(proj, { ctx, onError })`（按 `ctx.scope` 选轴；接力棒族门控收进运行器：`ctx.skipLoops` 跳过全部 `loops: true` 轴；`rotate` 轴失败置 `loopsBlocked` 跳过其余棒轴；失败策略 `collect` 按 `errorAxis` 记入 `errors`（`loops` / `budget` / `decisions` / `logs`）与 `throw` 直接抛出二选一）；轴函数调用点全文件只在轴表一处。
- `tidyOnWrite`：构造 `ctx`（`scope: 'write'`、`days: tidyDays(proj)`、`dryRun: false`、`protect`、`label: '写入时转存'`、`writer: opts.writer || 'focus'`、`skipLoops`），调 `runTidyAxes`（`collect`），补 `errors` / `touchedLoops`，返回键顺序与形状不变。
- `cmdTidy`：调同一运行器（`scope: 'cli'`，含 `decisionIndex` 轴、不含 `loopsRotate` 轴，`label: 'tidy'`、`days` 取 `--days` 或 `tidyDays(proj)`、`dryRun: dry`、`throw`），后续回显 / 告警 / `noteVer` 判据与锁 / 版本对账 / 并行检查逐字未动。
- 测试：新增 `scripts/selftests/groups-cp.mjs`（组 282：轴表单点源码守卫、写侧键顺序与不跑 `decisionIndex`、`skipLoops` 门控、`rotate` 失败连带跳过、`decisions` 失败轴名、CLI `--dry-run` 不写盘 / 含决策索引轴 / 遇错中止 / 超限候选回显），注册进 `scripts/selftest-groups.mjs`；`CHANGELOG.md` `## [未发布] ### 变更` 已记。

### 复审修复（2026-12-26）

- 轴表每项增加 `scopes: ['write'|'cli']`，运行器按 `ctx.scope` 选轴；删除独立的 `TIDY_WRITE_AXES` / `TIDY_CLI_AXES` key 清单，轴 key 只在 `TIDY_AXES` 登记一处（组 282 守卫改为检查 key 计数与 scopes 分布）。
- budget 轴只读 `dryRun`：原 CLI 多传的 `label: 'tidy'` 从未被该轴读取，两侧统一传 `{ dryRun }`（写侧保持原样、CLI 行为不变），轴 `run` 不再按入口分支。
- `cmdTidy` 中 `r/d/lg/tb/ix` 短名改为 `loopsExtra/decisions/logs/budget/decisionIndex`；CLI ctx 不再显式写 `protect: undefined, writer: undefined`。
- 第二轮复审：修复重命名误伤的三处 `/\r?\n/` 正则（补超限候选 `需语义收敛候选：` 回显回归断言）；hooks 回读改为返回字符串避免 `userError` 二次包裹；wire 去重事务调用收成单个 `applyHostChanges([change])`。
- 第三轮复审：budget 轴 `errorAxis` 改回原口径 `budget`（原实现 `capture(..., 'budget')`，卡面此前的 `loops` 写法有误），组 282 补 budget 失败轴名断言。
