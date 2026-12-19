# RC-01 · 全局层模板占位日期致停滞铃失效

- Status: resolved（2026-12-12 实施完成，待本批收尾统一记 CHANGELOG / 升版）
- Type: task
- 优先级：P0
- 阻塞于：无
- 预估：0.5 天
- 关闭诊断条目：E-T4、E-T5
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §2.2

## 证据

缺陷链三环，均已本机实测：

1. `templates/global/profile.md:8` 写的是字面量 `- <日期> · 沟通语言：中文。出处：init`——`<日期>` 不是占位符语法，是会被原样写进目标文件的文本。
2. `scripts/lib/prefs.mjs:279` 的 `globalFreshness()` 用 `/^- (\d{4}-\d{2}-\d{2}) ·/gm` 匹配条目日期；`<日期>` 不匹配 → 返回 `null`。
3. `scripts/lib/recall.mjs` 的停滞铃条件是 `if (fresh && !staleDismissed())`，`fresh === null` 时短路 → 铃不触发。

实测现象：

- `~/.keep-one-memory/profile.md` 只有 1 条 `- <日期> · 沟通语言：中文。出处：init`，其余 4 个分区全是 HTML 注释示例。
- `~/.keep-one-memory/coding-style.md`、`toolchain.md` **零条目**，全是注释示例。
- `kom status` 无「全局偏好层 N 天未进新条目」告警；唯一的 `全局最后更新：2026-12-12` 指的是**登记册 projects.md**，不是偏好层。
- 完整 `kom recall` 输出无停滞铃。
- `.stale-dismiss.json` 不存在，故 `staleDismissed()` 不是共因。

## 根因

模板把「日期」当成给人看的占位提示写进了正文，而读取侧按真实 ISO 日期解析。**写入侧产出的是非数据行，读取侧只认数据行**——两边对「什么算一条偏好」的定义不一致。同一份模板同时是 `kom init --global` 的产物来源，所以每个新装机的全局层都会带着同一处坏行。

E-T5（全局写入需人工 `--approve`）与本条**不是同一缺陷**，但共用后果：全局层至今 0 条真条目。人工闸门本身合理，不做改动。

## 修复范围

- `templates/global/profile.md`、`templates/global/coding-style.md`、`templates/global/toolchain.md`：把 `<日期>` 改成注释示例（`<!-- 示例：- 2026-01-01 · 沟通语言：中文。出处：init -->`），或改成真实日期占位且**不**写成会被解析成条目的形态。
- `scripts/lib/prefs.mjs`：`globalFreshness()` 顺带识别并**跳过**模板占位行（与 `base.mjs isPlaceholderLine` 同一判据，不另造一套）。
- `scripts/lib/init.mjs` 或 `prefs.mjs` 的全局初始化路径：写入时若目标行仍含未替换占位符，报一行 `!` 而不是静默落盘。
- `scripts/lib/doctor.mjs`：全局层 0 条目时给一条可行动告警（点名「3 文件 0 条目」并给出写入方法），不再只依赖 `status` 的 `全局时效：扫描 3 文件 / 0 条目`。

## 修复要求

- [x] 全局模板不再产出以 `- <` 开头的行；新装机 `kom init --global` 后 `profile.md` 无占位数据行。
- [x] `globalFreshness()` 对「只有注释示例 + 零真条目」的文件返回 `null`，且该 `null` 在调用侧被**区分**为「无条目」而不是「无日期」——停滞铃文案要能说清是哪一种。
- [x] 存量坏行（已装的机器）可被识别：不需要用户手动改文件，`doctor --fix` 或 `init --global` 重跑时报告该行并可清理。
- [x] 不改变「偏好多机同步」与 `pref-baseline.json` 的既有语义。
- [x] 不因为本条改动而放宽 `--approve` 人工闸门（E-T5 的闸门保留）。

## 验收

- [x] 新装机夹具：`init --global` 后 `kom status` 给出**可用的日期基线**（1 条真条目），不再是把字面量当日期、也不再靠「N 天未更新」永远不响。
  - 与卡初稿的差异：初稿写的是「新装机应输出 0 条（模板态）」，实施时选择**保留那条种子条目并渲染真实日期**（`{{DATE}}`）而不是删掉它——铃需要基线才能工作，删掉种子会让新装机永远停在「0 条」直到人写第一条。「0 条（模板态）」分支仍然实现并有用例覆盖（无任何条目行的文件，如被清空或旧版模板），只是不再是新装机的默认态。
- [x] 手工写入 `- 2026-12-12 · 沟通语言：中文。出处：init` 后，停滞铃按 `gap > 14` 正常触发；`gap ≤ 14` 时不触发。（实测 2026-11-27 → 「15 天未进新条目」；2026-11-28 → 无铃）
- [x] 存量占位行夹具：含 `- <日期> ·` 的文件，`doctor` 报 1 条可行动告警且给出清理方式。
- [x] `npm test` 与本批前**失败集合逐条一致**（13 条存量红，见下），无新增红。
  - 说明：全量自测在本批开始前已是红的（stash 掉本次改动后复跑，同 13 条）。与本卡相关的两条已转绿：`G16 模板态无日期条目不误报停滞`、`G28 文档锚定：command-reference 收录 --fix-dates`。

## 回归落点

- `scripts/selftest/` 中 prefs / recall 停滞铃相关组：补「模板态（注释 + 0 条目）」「占位行」「真条目 + gap 15 天」三个夹具。
- 先红后绿：模板态夹具在修复前应报「0 天未更新」或静默，修复后报「0 条」。
- 本卡新增 8 条断言（`groups-b.mjs` G16）：模板态 0 条陈述、占位行三处点名（status / doctor / recall）、`--fix-dates` 补日期并保留正文、`--fix-dates` 幂等。

## 实施记录（2026-12-12）

改动面（6 文件）：

| 文件 | 改动 |
|---|---|
| `templates/global/profile.md` | `- <日期> ·` → `- {{DATE}} ·`（`scaffold()` 本来就把 `DATE` 传进来了，只是模板没写对变量） |
| `scripts/lib/prefs.mjs` | 新增 `UNFILLED_DATE_RE` / `scanGlobalEntries()` / `repairUnfilledDates()`；`globalFreshness()` 改为扫真条目、跳过占位 |
| `scripts/lib/prefs.mjs` | `cmdPref` 新增 `--fix-dates`（只补日期、保留正文、幂等、带写锁） |
| `scripts/lib/recall.mjs` | 开场：占位行点名；`status`：0 条真条目 / 模板态分开说，「全局时效」行加限定语 |
| `scripts/lib/doctor.mjs` | `globalSection` 新增内容体检：占位行（caution + 逐行点名）/ 0 条（caution）/ 正常（ok N 条跨 M 文件） |
| `scripts/lib/args.mjs`、`scripts/kom.mjs` | `--fix-dates` 进白名单与帮助 |
| `references/command-reference.md` | 新增 `pref --fix-dates` 条目（文档锚定断言要求白名单每个开关都在参考里出现） |
| `scripts/selftests/groups-b.mjs` | 断言的「铃响」锚点从名词改为告警短语，并补 8 条 RC-01 断言 |

**断言变更理由（必写）**：`groups-b.mjs` 原用 `out.includes('全局偏好层')` 当「停滞铃响了」的代理。这条代理在 0.0.122 成立，因为那时只有告警行会用到这个词；本卡让模板态也多一行「全局偏好层 0 条（模板态）」，同一个名词既出现在状态陈述又出现在告警里，代理失效（状态行会被误判成告警，`14 天整不提醒` 这类**否定**断言会假绿）。故改判 `未进新条目`——它是告警专有短语。这是**收紧**而不是放宽：改动前 `status 停滞提醒看内容日期不看 mtime` 在任何含状态行的模板态下都会假绿。

**没做**：CHANGELOG 与版本号。本仓自测 `V3` 要求 CHANGELOG 首条版本严格等于 `SKILL.md` 的 `version`，逐卡升版会反复 bump 且每次都要同步 `package.json`；统一到本批收尾一次记。

## Comments

- 2026-12-12：从诊断 v2 E-T4 / E-T5 落卡。诊断原文已澄清本条**不是**「永久静默」：写入一条真日期条目后铃即恢复；`status` 也打印了 `全局时效：扫描 3 文件 / 0 条目`，属「可辨识度低」而非「完全不可见」。卡内验收按此口径写，不夸大。
- 2026-12-12：已实施（v0.0.123 待记 CHANGELOG）。实机复检：`kom doctor` 报出 `profile.md:8` 占位行；`kom pref --fix-dates` 补成 `- 2026-12-12 · 沟通语言：中文。出处：init`，复检转 `✓ 全局偏好层 1 条（跨 1 文件，最新 2026-12-12）`。**这是对用户真实全局层的唯一写入**，只换日期字段、正文与出处原样，想改回原日期手改一行即可。
- 2026-12-12：`groups-b.mjs` 增加约 1.2KB。该文件在本卡之前就已超 `G50` 的 60KB 线（存量红，`groups-b/k/y` 三个），本卡让数字更难看一点；拆分该组属 G50 的既有债务，不在本卡范围，已登记在案，避免下次误判为本卡引入。
- 2026-12-12：`globalFreshness()` 保留为兼容导出（`scanGlobalEntries().newest` 的薄封装），当前仓内已无调用方（recall 改用 `scanGlobalEntries`）。保留是因为它是 `prefs` 的对外语义层；若后续无外部使用，可在下个清理批一并删除。
