# 06：被否候选拒绝值墓碑账（B4b）

Status: resolved
Type: task
Blocked by: 无
优先级：P0

**要构建什么：** 让用户/agent 在 `kom reflect` 报告或 `improve` 提案里看到一组不想合并（或不想提升）的具体候选时，能用**原有的** `kom reflect --dismiss <候选键> --reason "..."` 把这一组候选记下来否决，之后 30 天内它既不再出现在候选报告里、也不会被 `kom reflect --apply` 机械合并掉，同时 `improve` 对同一重复组的提案也不再拿它当证据；用 `--undismiss` 或等 30 天过期即可恢复。**绝不**删除或改写被否决候选对应的任何共享记忆原文，账本只落 `local/reflect/`（不进 git、不计 MEMVER）。原有词条判噪与 `cross:`/`dup:` 判噪的**永久抑制**语义保持不变。

对应 spec：`../spec.md`「实现决策 §5 B4」的「拒绝值墓碑账（扩展现有判噪机制而非另起一套平行 CLI）」与「用户故事」29–32；「实现决策 §5」B4 拒绝值部分。

落点：`scripts/lib/candidates.mjs`（`rej:` 前缀路由判定、`rejectedCandidateKey` 稳定内容键生成、30 天 TTL 活跃判定纯函数）、`scripts/lib/reflect-governance.mjs`（`cmdDismiss` 对 `rej:` 键走项目表、`--list-dismissed` 展示剩余抑制天数/过期状态、写账时顺带清理过期 `rej:` 项）、`scripts/lib/reflect-project.mjs`（重复候选 `dups` 过滤 + `--apply` 使用同一过滤后候选集 + 报告候选旁否决命令提示 + suppressed 计数口径）、`scripts/lib/improve.mjs`（`ruleDup` 的 `ev.dups` 过滤与首组安全否决提示）、`config.defaults.json`（拒绝值抑制天数配置，默认 30）、`references/memory-hygiene.md` 与 `references/command-reference.md` 的 reflect/improve 判噪说明、`CHANGELOG.md` `[未发布]`、新增自测组。

## 目标

1. 新增统一命名空间键 `rej:<kind>:<hash>`（`kind` ∈ `merge | promote | candidate`，本期实际接入 `merge` 候选列表，`promote`/`candidate` 在数据结构 `kind` 与键路由上支持但不为不存在的面板伪造候选列表），键由候选稳定内容身份哈希派生，**不含行号**。
2. `kom reflect --dismiss rej:merge:<hash> [--reason "..."]` 把记录写进**项目层** `local/reflect/dismissed.json`（复用 `terms` 字典，`{ date, reason, scope: 'project', kind, fp }` 结构，`fp` 存完整 `rej:...` 键或内容哈希，写清一种固定格式），`KOM_READ_ONLY=1` 按既有写命令拦截拒写。
3. `reflect` 报告的 `dups` 列表与 `reflect --apply` 共用过滤后的重复候选集：未过期（默认 30 天，精确口径定为「本地日历日差 `daysBetween(date, today) <= ttlDays` 仍有效，`> ttlDays` 即失效」，即 30 天前当天仍抑制、31 天前失效）的 `rej:` 键对应的组被抑制。
4. `improve` 的 `ruleDup`（`IMP-DUP`）按组过滤被抑制的重复候选（全部组都被抑制时本轮不出 `IMP-DUP` 提案）；不把 `IMP-DUP` 规则编号本身做成可 dismiss 键（防一刀切屏蔽未来所有重复提案）。
5. `--undismiss <键>` 立即撤销恢复候选；`--list-dismissed` 能列出拒绝值记录、类型、日期、原因与剩余抑制天数（或「已过期（下次写入清理）」）；原词条与 `cross:`/`dup:` 判噪永久有效且不回流逻辑不破坏。

## 方案要点

- **键与路由单点（`candidates.mjs`）**：
  - `candidateKey(scope, text)` 已有 md5 前 10 位哈希工具，直接复用或在其上封装 `rejectedCandidateKey(kind, identityText)` → `rej:${kind}:${hash10}`（返回长度/字符集纯 ASCII 安全 token，能通过 `safeCommandToken`）。
  - 重复合并组的 `identityText`：取该组归一化后的内容指纹集合（若组对象提供成员 unit 文本或指纹，用排序后的文本/指纹 join 计算；**不要**拼行号或文件名行号组合，否则成员上下移动就换键——成员被实质编辑/删减后指纹变化导致新键重评是预期特性，注释写明）。同一 `findDuplicateGroupsIn` 产出的组对象顺序在报告与 `--apply` 之间若不稳定，必须基于组内内容**排序后**再哈希，保证同组同键！
  - `isGlobalScopeKey(key)` 保持只把 `cross:`/`dup:` 路由到全局表（`rej:` 显式不属于全局键，加单元测试断言 `isGlobalScopeKey('rej:merge:...') === false`）。在 `cmdDismiss` 里 `globalScope` 计算处确认 `rej:` 落 `requireProject()` + `projectDismissPath(proj)`（现读 `reflect-governance.mjs` 用的是 `dismissedPath(proj)` 从 `reflect-read-extra` import 还是 `projectDismissPath`——现读确认两者指向同一 `local/reflect/dismissed.json`，复用 `cmdDismiss` 当前使用的同一个路径函数，不要引第二个文件名）。
- **值结构与向后兼容**：
  - `readDismissedAt` 目前只取 `o.terms` 对象并 `isDismissed` 检查自有属性存在；写入 `rej:` 项时 value 为 `{ date, reason, scope: 'project', kind: 'merge', fp: '<完整 rej: 键>' }`（缺省 `scope` 仍写 `'project'`，兼容现有 `--list-dismissed` 对 `t.date`/`t.reason` 字段的读取——现读 `reflect-governance.mjs` 的 list 渲染代码确认它读的字段名，不破坏旧字段名）。
  - `isDismissed(terms, key)` 原语义保留给旧词条用；新增 `isRejectedActive(terms, key, opts = { today, ttlDays })`（或 `isDismissedActive(terms, key, today, ttlDays)`）供候选过滤调用：非 `rej:` 前缀直接回落 `isDismissed`（永久有效）；`rej:` 前缀要求 `terms[key]` 存在、`date` 是合法 `YYYY-MM-DD` 且 `daysBetween(date, today) <= ttlDays`（且 `daysBetween >= 0` 或未来日期保守有效，写死一种并测）。**坏日期（解析不出的非法字符串）一律视为不抑制**（返回 false，避免脏数据静默永久封死候选），测试覆盖坏日期与边界第 30/31 天。
  - **清理纪律**：过期 `rej:` 项只在**写路径**（`--dismiss` 写入新记录时顺带过滤掉已过期的 `rej:` 键再落盘）做物理清理；`reflect` / `improve` 只读报告与 `--list-dismissed` **绝不写文件清理**（`KOM_READ_ONLY=1` 下也零写入）。
  - `syncDismissExport`（词条判噪回流全局停用词摘要）：只对词条类判噪导出，`rej:` 键**不得**被当成停用词导出到全局 `learned`（现读 `learned.mjs` / `syncDismissExport` 过滤条件——若它按 `terms` 全量 key 导出，必须为 `rej:` 前缀加排除！这是防污染的硬点，写测试验证）。
- **过滤落点**：
  - `reflect-project.mjs`：`runProjectReflect` 拿 `dups` 后（在构建报告与传给 `--apply` 之前）按当前项目 `readDismissedAt(projectDismissPath/dismissedPath)` 过滤掉 `!isRejectedActive(...)` 的组；`applyMergeDuplicates(proj, dups, today)` 由调用方传入过滤后的 `dups`（或在其内部同闸过滤，推荐入口过滤一次让报告与 apply 共享同一数组，并用测试证明 `--apply` 后未抑制组被正常标 `[已废弃]` 而否决组零改动）。注意 `reflect.mjs` facade 也 re-export `applyMergeDuplicates`——确认外部直接调该函数的路径是否也需要内层过滤（若要稳妥，`applyMergeDuplicates` 函数内部也做一遍同函数过滤作为纵深防御，纯读 local 文件不写账，不会破坏「报告看不到就不会被 apply」契约）。
  - 报告展示：每组未判噪重复候选下方给一行提示 `否决本组（30 天内不再列出）：kom reflect --dismiss <rej键> --reason "<不是同一主题>"`（`<rej键>` 经 `safeCommandToken` 检查，不通过则不生成命令行，只显示键供核对——与现有 `recall.mjs:1233` 的 `safeCommandToken` 模式一致）。提示行数/长度受既有报告上限控制，`buildReport` 的 suppressed 汇总把「因拒绝值抑制而隐藏的合并组数」单列或并入 `N 个已判噪`（选定一种固定文案并同步相关报告文本锚定测试）。
  - `improve.mjs`：`ruleDup` 收到的 `ev.dups` 在组装 RULES 输入前过滤掉被 `rej:` 抑制的组（或 `ruleDup` 内部过滤，传 `terms/today/ttlDays` 进规则上下文，别在 `ruleDup` 里裸读全局进程路径——优先走 `improve` 已有的 evidence/context 组装处统一注入，保持规则函数纯数据驱动便于测试）；`IMP-DUP` 的 `action`/`rollback` 文案里给首组的 `rej:merge:` 否决命令指针（注意 `action`/`rollback` 是给人/模型看的文本提示，不要破坏 `emit` 对 `id/evidence/action/accept/rollback` 非空五要素模板拒收检查）。
- **互斥与配置**：
  - `reflect.mjs` 的 `REFLECT_SWITCHES` 与 `REFLECT_MUTEX` 已经覆盖 `dismiss`/`undismiss`/`listDismissed`（互斥、`--reason` 同用、`--apply` 拒收）——无需新增任何开关，`args.mjs` 也不用加新 flag。验证 `rej:` 键传入 `--dismiss` 时不走 `isGlobalScopeKey` 的全局表分支（不需要项目层也能用的全局逻辑不要套到项目级 `rej:` 上）。
  - `config.defaults.json` 新增 `reflect.rejectDays`（或 `reject.ttlDays`，选定名字与 spec 对齐为 `reflect.rejectDays` 保持一致，`type: 'int'`, `scope: 'project'`, 默认 `30`, `min: 1`, `max: 365`）；代码经 `cfgInt(proj, 'reflect.rejectDays')` 读取，不写同义字面量。组 78 参数计数按**现读参数总数加本卡新增数**同步更新（不写死跨卡绝对值）。
  - MEMVER 与写者登记：写 `local/reflect/dismissed.json` 不应改共享记忆指纹（沿用现有 `cmdDismiss` 写 local 后的行为，不要额外调 `markWriter(proj, ..., 'memory')` 去刷共享 MEMVER）。

## 验收标准

- [x] 完整生命周期（沙箱项目造一组确定会被 `findDuplicateGroupsIn` 识别的重复结论）：
  1. 跑 `kom reflect` 报告含该组且给出可复制的 `rej:merge:<hash>` 否决键；
  2. `kom reflect --dismiss <键> --reason "暂不合"` 退出码 0，项目层 `local/reflect/dismissed.json` 出现该键与 `kind/reason/date`，全局 `dismissed.json` 不出现该键，MEMVER 前后不变；
  3. 再跑 `kom reflect` 不再列出该组（出现对应抑制计数说明），跑 `kom reflect --apply` 退出码 0 后该组各条目**零 `[已废弃]` 新增、原文逐字节未变**；
  4. `kom improve` 若此前会因这组出 `IMP-DUP`，现在该组不再作为其证据出现；
  5. 直接改沙箱 `dismissed.json` 中该记录 `date` 为 31 天前（TTL=30 默认）再跑 `kom reflect`，该组**重新出现**（且这一步只读报告不把过期键从磁盘删掉；再跑一次 `--dismiss` 别的记录时过期 `rej:` 被顺带清理）；
  6. 重新 dismiss 后跑 `kom reflect --undismiss <键>` 退出码 0，下一次 `kom reflect` 立即重新列出该组。
- [x] 边界与旧契约回归：
  - `reflect --dismiss <rej键> --apply` 互斥拒收；`--dismiss` 与 `--undismiss` 同传拒收；无项目目录跑 `--dismiss rej:merge:...` 非零中文报错（提示需要项目层，不像全局 `cross:` 键放行）。
  - 普通词条 dismiss 与 `cross:`/`dup:` dismiss 把 `date` 改成 31 天前**仍然被抑制**（永久语义不变）；`--learn` 停用词导出摘要里**不含任何 `rej:` 键**。
  - `KOM_READ_ONLY=1` 下 `--dismiss`/`--undismiss` 被拒写，且只读 `kom reflect` 面对含过期 `rej:` 的账本不产生任何文件写入。
  - `--list-dismissed` 同时列出普通词条（显示原有信息）与 `rej:` 项（多显示 `merge` 类型/剩余抑制天数或已过期标注），字段解析不报错；`dismissed.json` 被置为不可读（目录占位）时读侧按既有严格读错误抛出，**绝不**当空表覆盖磁盘账本。
- [x] `applyMergeDuplicates` 直接函数级调用也过滤被抑制组（纵深防御测试）；同组不同行号偏移（上方插入空行/无关条目后行号变了）生成同一个 `rej:merge:` 键（证明键不含行号且组内排序稳定）。
- [x] `config.defaults.json` 新参数 `reflect.rejectDays`（默认 30）生效（改为 10 天后 15 天前的否决失效、5 天前的仍抑制）；组 78 参数计数按现读值 +1 同步通过；代码内无同义默认字面量。
- [x] 文档：`references/memory-hygiene.md` 与 `references/command-reference.md` 写明 `rej:` 拒绝值账 30 天 TTL、`--dismiss`/`--undismiss`/`--list-dismissed` 用法、`IMP-DUP` 不按规则号整体判噪、只抑制候选不删记忆原文；`CHANGELOG.md` `[未发布]` 在 `### 新增` 记录拒绝值墓碑抑制（保持 新增 → 变更 → 修复 顺序，不留 `（暂无）`）；新自测组注册连续，`npm run check` 与全量 `npm test` 全绿；不升版本、不自动提交。

## 风险与边界

- **`promote` 落点诚实性**：spec 预留了 `promote`/`candidate` 的 `kind` 与键路由支持，但当前代码若只有词条/跨项目与重复合并两类可直接 `--dismiss` 的列表，本卡只对实际存在且已核实的 `merge` 重复候选接入过滤，并在文档写明 `promote` 仅做格式预留，不伪造一个不存在的「待提升列表过滤」验收项。
- **键碰撞与误判**：10 位 md5 十六进制与现有 `candidateKey` 同熵级，组内拼接排序保证确定性；被抑制只影响机械候选，不做任何共享文件改写。
- **与其他卡的文档交叉**：可能和卡 01/05 同改 `memory-hygiene.md`（不同小节，顺序执行自然合并）；参数计数（组 78）与卡 02/03 都新增参数，务必按执行时现读总数修改，别照抄别的卡写的绝对数字。

## Comments

- 2026-12-26：由 `../spec.md` 经 `/to-tickets` 拆出（对应用户故事 29–32，P0 B4 的「拒绝值账」半边；卡 01 对应「信任状态机」半边）。测试接缝已由用户确认。与卡 01–05 无代码实现门槛依赖（`Blocked by: 无`），可独立开工。

## Answer

- **键与纯函数（`scripts/lib/candidates.mjs`）**：新增 `rejectedCandidateKey(kind, identityText)`（`rej:<kind>:<md5 前 10 位>`）、`isRejectedKey`、`isRejectedDateValid`、`isRejectedActive(terms, key, { today, ttlDays })`：非 `rej:` 键回落 `isDismissed`（旧词条 / `cross:` / `dup:` 永久有效）；`rej:` 键要求记录存在、`date` 是合法日历日且 `daysBetween(date, today) <= ttlDays`（第 30 天仍抑制、第 31 天失效）；坏日期（缺失 / 乱码 / `2026-02-30`）一律返回 `false` 不抑制；未来日期保守视为有效；`ttlDays` 缺失视为不抑制（不在本模块写默认字面量）。`isGlobalScopeKey` 保持只认 `cross:` / `dup:`（`rej:` → false）。
- **候选键与过滤（`scripts/lib/reflect-read-extra.mjs`）**：`duplicateRejectKey(group)` 以组的归一化内容键 `group.key` 作 identity（同组成员必然同文、不含行号 / 文件名行号，行号偏移不换键；成员被实质编辑后内容变化生成新键重评）；`filterRejectedDuplicates(proj, dups, today, ttlDays)` 只读 `local/reflect/dismissed.json`（严格读，目录占位照旧抛错），`ttlDays` 缺省经 `cfgInt(proj, 'reflect.rejectDays')`。
- **判噪账（`scripts/lib/reflect-governance.mjs`）**：`--dismiss rej:…` 落项目层表（`{ date, reason, scope: 'project', kind, fp: 完整键 }`），写入时顺带物理清理过期 `rej:` 项（过期项同键可重新 dismiss）；`--undismiss` 立即撤销；`--list-dismissed` 对 `rej:` 项显示 `类型 <kind>`、`剩余抑制 N 天` 或 `已过期（下次写入清理）` / `日期无效（不抑制）`，普通词条与全局项渲染不变；无项目层跑 `rej:` 键由 `requireProject()` 中文报错拒收。
- **报告与 `--apply`（`scripts/lib/reflect-project.mjs`）**：`runProjectReflect` 用过滤后 `dups` 同时驱动报告与 `--apply`；报告每组候选旁给 `否决本组（30 天内不再列出）：kom reflect --dismiss rej:merge:<hash> --reason "<不是同一主题>"`（`safeCommandToken` 校验，不通过不生成命令）；报告头尾单列「另有 N 组被拒绝值抑制」/ 零候选时「重复结论：N 组被拒绝值抑制（30 天内不再列出，不参与 --apply…）」，`dismissedCount` 只数非 `rej:` 键；`applyMergeDuplicates` 内部再做一次 `filterRejectedDuplicates` 纵深防御（兼容只传 `{ memDir }` 的直接调用）。
- **improve（`scripts/lib/improve.mjs`）**：`ruleDup` 输入 `ev.dups` 先过滤被抑制组（全部被抑制则不出 `IMP-DUP` 提案），`IMP-DUP` 每组 action 给该组 `rej:merge:` 否决命令、rollback 给 `--undismiss` 撤销命令；证据面行与零提案交代行在存在抑制时补计数；不把 `IMP-DUP` 规则号本身做成可 dismiss 键。
- **配置与回流**：`config.defaults.json` 新增 `reflect.rejectDays`（int / project / 默认 30 / 1–365，带 label/why），组 78 参数计数 61 → 62；`learned.mjs` `syncDismissExport` 显式跳过 `rej:` 键（`--learn` 摘要不含 `rej:`）。
- **文档**：`references/command-reference.md`（`improve` 行、`reflect` 行、`reflect --dismiss` 行）与 `references/memory-hygiene.md` 新增「拒绝值墓碑账（rej:，B4b）」写明 30 天 TTL、`--dismiss`/`--undismiss`/`--list-dismissed`、`IMP-DUP` 不按规则号整体判噪、只抑制候选不删记忆原文、`promote`/`candidate` 仅格式预留；`CHANGELOG.md` `[未发布]` `### 新增` 记录。
- **测试**：新增组 279（`scripts/selftests/groups-cm.mjs`）：纯函数 TTL 边界 / 坏日期 / 永久语义 / 路由；完整生命周期（报告出键 → dismiss 写项目表且全局表与 MEMVER 不变、回流不含 `rej:` → 报告/`--apply`/`improve` 抑制且原文逐字节不变 → 31 天前复出且只读不清理磁盘 → 再 dismiss 顺带清理过期键 → 重新 dismiss + `--undismiss` 立即恢复）；互斥、无项目层、`KOM_READ_ONLY` 拒写、`--list-dismissed` 混列、全局键旧日期仍永久；`dismissed.json` 目录占位严格读报错且不覆盖；行号偏移同键；`applyMergeDuplicates` 函数级过滤；`reflect.rejectDays=10` 覆盖生效；文档 / CHANGELOG / 注册表锚定。受影响组 28/46/50/65/78/80/117/259/274–279 与全量测试、`npm run check` 全绿。
- 2026-12-26 双轴 review 收尾：`cmdDismiss` 拒绝含控制字符（换行/制表符等）的键并校验 `rej:` 键格式（`rej:<类型>:<10位小写十六进制>`），非法键中文报错且不落盘；组 279 补断言，文档与 CHANGELOG 已同步。
