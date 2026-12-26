# 01：统一信任状态 entryTrust 单点与读侧复用（B4a）

Status: resolved
Type: task
Blocked by: 无
优先级：P0

**要构建什么：** 让「这条记忆现在能不能信、处于什么核实状态」在全仓只有一个确定性解析出口 `entryTrust`，并在 `search` 默认输出、`ui` 数据层与活决策读取处复用它。用户/agent 在检索时能直接看到候选（`待确认/待验证/待核实`）、已验证、待复核、已废弃、已过期与未标记当前状态，不再只有「已废弃 / 已过期 / 当前」三档，也不会把未标记的普通条目误标成「已验证」。

对应 spec：`../spec.md`「实现决策 §5 B4」的 `entryTrust` 部分与「用户故事」26–28（B4 的另一半「拒绝值墓碑账」在同目录卡 06，本卡严格只做状态机与读侧复用，不碰 `dismissed.json` / `--dismiss`）。

落点：Markdown 解析模块（`scripts/lib/markdown.mjs`）新增并导出 `entryTrust` 与共享的已验证标签正则；`timeliness.mjs` 的 `VERIFIED_RE` 改为引用该共享定义；`search.mjs` 状态文案生成处、`ui.mjs`（或条目生命周期数据处）复用；`decisions-read.mjs` 的 `liveDecisions` 废弃判定复用 `entryTrust`（或 `DEPRECATED_TAG_RE` 单点）；`references/capture-rules.md`、`references/memory-hygiene.md` 写优先级口径；`CHANGELOG.md` 的 `## [未发布]`；新增自测组并同步受影响的 search 状态锚定断言。

## 目标

1. `entryTrust(input, opts?)` 为纯函数、零模型、默认零磁盘 IO（基准日期可经 `opts.today` 注入，未注入时取本地当日），兼容接收条目文本字符串、`search` unit 对象（内部取其文本行拼接）两种形态。
2. 返回结构：`{ state, since?, by?, notYet?, label }`，`state` 严格取六值之一：`superseded | expired | candidate | stale | verified | active`。
3. `search` 默认文本输出的 `状态：` 段改由 `entryTrust` 驱动，同时保留原有 `已废弃` / `已过期（止于 …）` / `未生效（起于 …）` 字样与尾部 ` · 归档` / ` · 经验` / ` · 模板占位` 拼接；普通未标记条目仍显示 `当前/未标记废弃`。
4. `ui` 数据层复用 `entryTrust`（既有统计卡片的废弃总数口径不变，可在数据层附信任状态分布或在条目标签处复用，不大改 HTML 版式）；活决策过滤（`liveDecisions`）与 `timeliness` 的正则定义单点复用，但**不改变 `liveDecisions` 只排除已废弃的口径**。
5. 文档写清优先级与标签分工；既有降权与排序行为（已废弃/已过期降权、不进 top5）零变化。

## 方案要点

- **六态优先级（高 → 低，命中即停）**：
  1. `superseded`：含 `DEPRECATED_TAG_RE`（`[已废弃…]`）。`by` 尝试从 `→ 见 …` 解析指向（解析不到省略），`since` 取条目前缀 `YYYY-MM-DD`。
  2. `expired`：`@起..止` 的止日早于基准日期（复用或抽出 search 现有的 `expired` 判定纯函数，禁止在 markdown 里再写一份时间区间正则副本）或含 `[已过期…]` 标签；`since` 取止日/日期。
  3. `candidate`：含规范方括号 `[待确认]`、`[待验证]`、`[待核实]`。匹配前先剔除反引号行内代码段，并跳过元说明行（标记词紧跟「标 / 写成」之后，与 `countPendingMarks` 的防误报思路一致）。`[待提升]` 是流程提名标签，不算 `candidate`。
  4. `stale`：显式 `[待复核]` 标签。不做「已验证满 N 天自动转 stale」的隐式时间跳变。
  5. `verified`：含 `[已验证 YYYY-MM-DD]`，`since` 为该日期。`timeliness.mjs` 改为 import 这份共享正则，不在两处各留一份。`timeliness` 原有的 `（首跑待验证）` 等宽松超期识别继续留在 `timeliness` 内部，不并入 `entryTrust`。
  6. `active`：以上均不命中（普通未标记条目）。**严禁把未标记条目判成 `verified`**。
- **正交 `notYet`**：`@起..止` 的起日尚未到来时 `notYet: true`，`label` 与 `search` 后缀保留 `未生效（起于 …）`，不被上面优先级吞掉。
- **label / search 文案映射**：`superseded` → 保留 `已废弃`（若现有输出带原后缀则保持）；`expired` → `已过期（止于 <to>）`（`[已过期]` 无 `@止` 时给 `已过期` 且不伪造日期）；`candidate` → 按实际命中标签给 `待确认` / `待验证` / `待核实`（或统一格式 `候选（<标签词>）`，选定一种写死并在测试与文档一致）；`stale` → `待复核`；`verified` → `已验证（YYYY-MM-DD）`；`active` → `当前/未标记废弃`。`label` 与 `search` 状态段不要造两套字符串拼接逻辑。
- **代码复用与模块边界**：
  - `liveDecisions` 判定改为「`entryTrust(条目文本).state === 'superseded'` 的不算活决策」（或等价调 `DEPRECATED_TAG_RE`），确保只把废弃排除，**不要顺手把 `expired` / `candidate` 也排掉**（否则 INDEX 按问题找决策派生与 recall 活决策集都会意外缩水）。
  - 若 `decisions-read.mjs`（被 INDEX 派生与 recall 共用的只读模块）新 import `markdown.mjs` 或共享常量，先查自测组 117 的模块归属 / 依赖边允许表并同步登记；注意 `decisions-read.mjs` 原 `DECISION_DEPRECATED_RE = /\[已废弃/` 与 `DEPRECATED_TAG_RE` 的差异（后者容许 `[已废弃 → 见 X]` 等同属此类），统一到 `DEPRECATED_TAG_RE` 后跑 decisions-index / 组 261 相关测试确认无意外。
  - 排序、BM25、glossary 扩展、降权、`searchMemory` 打分一律不碰；`search` 不新增 `--json` 开关。

## 验收标准

- [x] 纯函数表驱动测试全过：`[已废弃]`+`[已验证]` → `superseded`；`[已废弃]`+过期 → `superseded`；`@` 过期+`[待验证]` → `expired`；`[待确认]`/`[待验证]`/`[待核实]`（各自单独）→ `candidate` 且 `label` 区分对应标签词；`[待确认]`+`[已验证]` → `candidate`；`[待复核]`+`[已验证]` → `stale`；仅 `[已验证 2026-12-01]` → `verified` 且 `since === '2026-12-01'`；完全无标记 → `active`（断言 `state !== 'verified'`）；反引号内 `` `[待验证]` `` 与「写成 [待验证]」→ `active`；`[待提升]` → 非 `candidate`。
- [x] `@起..止` 未到期条目带 `notYet` 标识且输出保留 `未生效（起于 …）`；`@` 过期显示 `已过期（止于 …）` 原字样。
- [x] CLI 沙箱验证 `search`：分别命中上述夹具时 `状态：` 段与上表一致；`已废弃` 与 `已过期` 的排序降权及「top5 不含已废弃/已过期」既有测试继续全绿；未传新参数时除状态段新增标签外原行布局结构不变（同步受影响的精确字符串锚定断言，只改预期变化的那几行）。
- [x] `liveDecisions` / INDEX 派生只排除 `superseded`（带 `[已废弃]` 或 `[已废弃 → 见 X]` 的条目），含 `candidate` / `expired` 的普通标题条目行为与既有测试一致；组 117 归属/import 边（如涉及）已登记通过；组 102 版本对齐守卫证明三处版本号仍为 0.1.11 未动。
- [x] `ui` 消费处复用同一 `entryTrust` 来源（源码守卫或行为测试证明没有另起一套正则副本，`timeliness.mjs` 不再私有定义 `VERIFIED_RE` 字面正则）。
- [x] `references/capture-rules.md` 与 `references/memory-hygiene.md` 写明：六态定义与优先级表、`[待确认]`/`[待验证]` 同属 `candidate` 但治理提醒分属 reflect 老化与 timeliness 超期两条线、`[待提升]` 不计 candidate、`timeliness` 宽松匹配与 `entryTrust` 规范方括号口径的区别。
- [x] `CHANGELOG.md` 的 `## [未发布]` 删除 `（暂无）` 占位，按 `### 新增`（在 `### 变更` 之前）记录新增条目信任状态展示；不升版本、不自动提交。
- [x] 新增自测组按 `selftest-groups.mjs` 规则注册（现读最大组号顺延，组号连续无缺号重号），`npm run check` 与全量 `npm test` 通过。

## 风险与边界

- **状态语义误判**：手写方括号变体（全角【待验证】）在 `entryTrust` 中不认，与 `timeliness` 宽松超期提醒并存是刻意设计，文档必须写清，避免维护者日后「好心合并」引发误报。
- **锚定断言扩散**：`search` 状态行可能被多组字符串锚定锁住；只更新因新增状态而变化的断言，不借更新之名把断言整体删松。
- **本卡不含拒绝值墓碑账**：`--dismiss` / `dismissed.json` / `reflect` 候选过滤由独立工单负责，本卡不要顺手改判噪写侧。

## Comments

- 2026-12-26：由 `../spec.md` 经 `/to-tickets` 拆出；测试接缝（`selftest-harness` CLI 子进程沙箱为主，纯函数表驱动为辅）已由用户确认。用户故事 26–28 全部归属本卡。

## Answer

2026-12-26 完成（TDD 红→绿三切片 + 双轴 code-review 修复），自测组 274（`scripts/selftests/groups-ch.mjs`）；全量 `npm test` 6013 通过 / 0 失败，`npm run check` 通过。

- `scripts/lib/markdown.mjs`：导出 `entryTrust(input, opts)`、`VERIFIED_RE`、`ENTRY_TRUST_STATES`。六态优先级 `superseded > expired > candidate > stale > verified > active`，普通未标记归 `active`；`superseded` 解析 `by`（`→ 见 X`）与前缀 `since`；`expired` 支持 `@止` 或 `[已过期]` 标签（无 `@止` 不伪造日期）；`candidate` 三词区分并跳过围栏/HTML 注释/反引号/「标、写成、记为」元说明与 `[待提升]`（同行多标记逐处判定）；`stale` 显式 `[待复核]` 带前缀 `since`；`notYet` 统一返回 `notYet: true` 并在 candidate/stale/verified/active 标签保留 `未生效（起于 …）`（superseded/expired 短标签优先）。
- `timeliness.mjs` 复用共享 `VERIFIED_RE`（宽松超期扫描口径不变）；`search.mjs` 默认 `状态：` 段调 `entryTrust(hit.unit, { today, heading }).label`（保留归档/经验/占位后缀与既有降权/top5）；`decisions-read.mjs` 废弃判定改走 `entryTrust` `superseded`（只排废弃，candidate/expired 仍活，白名单仍仅依赖 `markdown` 无需改组 117）；`lifecycle.mjs` 枚举条目附 `trust` 并统计 `trustStates`，`ui.mjs` `life.trustStates` 透出分布（`deprecatedCount` 与 HTML 版式不变）。
- 文档：`references/capture-rules.md` 新增「条目信任状态」节，`references/memory-hygiene.md` 补 `entryTrust` 与 `timeliness` 口径边界；`CHANGELOG.md` `[未发布]` 按 `### 新增` → `### 变更` 记录。
- code-review 双轴复核后修复：`stale.since` 补齐、`superseded.since` 只取前缀日期不误取 `→ 见` 日期、同行第二处候选标记、字符串入参 HTML 注释剥离、`trustStates` 键名改由 `ENTRY_TRUST_STATES` 单点生成、CHANGELOG 拆出 `### 变更`。未升版本（三处 0.1.11）、未改参数表、未 git 提交；拒绝值墓碑账不在本卡（归卡 06）。
