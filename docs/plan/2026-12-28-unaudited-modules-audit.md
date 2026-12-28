# 未审模块只读审计（2026-12-28）

- 制定日期：2026-12-28
- 状态：**已立卡修复（2026-12-28）**——发现 A1（P1）/ A2（P2）/ A3（P2）/ A4（P3）/ A5（P3），无 P0；用户对 Q1–Q3 全部选择「立卡修复」，五张卡见 [.scratch/unaudited-audit-remediation-2026-12-28](../.scratch/unaudited-audit-remediation-2026-12-28/spec.md)，修复落地与验证见 §九。
- 来源：承 [2026-12-27 排期](./2026-12-27-audit-defect-remediation-roadmap.md) §一「未审模块的逐行审计」重开条件（用户 2026-12-28 点名「继续处理审计遗留」）。审计方式：机械扫描（空 `catch {}` / `process.exit` / `JSON.parse` / 写盘调用 / 日期与毫秒常量 / `localeCompare` / 顶层同名定义 / 布尔 env）+ 逐行精读 20 个此前未审的 lib 模块（约 9,753 行）：`candidates` / `log-append` / `injection` / `recall` / `search` / `tidy` / `loops` / `markdown` / `capture` / `pitfalls` / `pitfalls-read` / `reflect` / `reflect-governance` / `reflect-read` / `reflect-read-extra` / `reflect-project` / `reflect-eval` / `prefs` / `learned` / `global-tidy`。**未逐行审**：104 个自测组与 `scripts/*.mjs` 开发脚本（仅机械扫描）。
- 实现基线：0.1.12（`package.json` / `SKILL.md` frontmatter）。工作区含未提交改动（R1–R11、复审跟进、S1–S7）；本文件另行新增，不自行提交或推送。
- 验证基线：`npm run check` 227/227、全量 `npm test` 6976/0（2026-12-28 上一批收口时；本轮只读，未改代码、未复跑全量）。本轮两条缺陷在临时沙箱（`kom init` + `kom recall`）实跑复现。
- 等级口径沿用 [2026-12-22 排期](./2026-12-22-defect-remediation-roadmap.md)（P0 确定的运行时错误 / P1 边界与一致性缺陷、改动小 / P2 低概率、卫生项 / P3 低概率边界）。

## 一、目标与边界

补齐 12-27 审计「未逐行审」的覆盖：对 `recall` / `search` / `tidy` / `reflect*` / `prefs` / `capture` / `markdown` / `loops` / `pitfalls` 主体做只读审计，产出可核对的缺陷清单与拍板项。**不修代码、不立卡、不升版本、不提交**——修复与否待用户拍板。

**不纳入本轮范围**（附重开条件）

- 自测与开发脚本的逐行审计（104 个 `groups-XX.mjs` + `scripts/*.mjs`）。重开条件：用户点名，或某自测断言本身成为缺陷证据。
- 大拆分重构（`renderRecall` 377 行、`cmdSearch` 265 行、`searchMemory` 219 行等）：承 12-22 A5，见 12-27 承前-3。
- 升版本、提交、推送。重开条件：用户明确许可。

## 二、发现清单（A）

源码行号为 0.1.12 工作区现状；实施时以函数和实际实现为准。链接相对当前文档目录。

| ID | 等级 | 问题与影响 | 证据 | 主要位置 | 建议 |
|---|---|---|---|---|---|
| A1 | P1 | **缺词候选按原始大小写分桶**：`asciiFiles` 以 `m[0]` 原始大小写为键，而同函数里 `form` / `stopwords` / `dismissed` / `collected` / `learned` / `elsewhere` 全部小写归一。同一标识符在不同日志里大小写写法不一致时，按「日报文件数」的计数被拆开——假阴性漏提名，或同词大小写两形各列一条。沙箱实测：三篇日报 `QuantumBanana` ×2 + `quantumbanana` ×1 → 扫描量「缺词 3 日报/2 术语」但候选 **0 个**；三篇全同大小写 → 候选 **1 个** | [reflect-read-extra.mjs:286-294](../../scripts/lib/reflect-read-extra.mjs#L286-L294)（`ascii.add(m[0])`，`form` 却用 `lower`）、[:300-303](../../scripts/lib/reflect-read-extra.mjs#L300-L303)（`asciiFiles` 以原串为键）、[:328-330](../../scripts/lib/reflect-read-extra.mjs#L328-L330)（按 `set.size >= tokenMin` 判） | [reflect-read-extra.mjs](../../scripts/lib/reflect-read-extra.mjs#L286-L303) | 小写为键、另存首次（或最高频）出现的展示形；`form` 同步。自测 `groups-z` 用同形 `QuantumBanana`，修后不受影响，另补大小写混写断言 |
| A2 | P2 | **`kom pitfall review` 不带 `--mark` 也走写前对账**：`lockForCommand` + `assertVersionForWrite` 无条件执行。该命令不带 `--mark` 只写 `local/pitfall/<日期>.md`（local 层，不入 MEMVER）与 metrics，不改共享记忆层；但手工改过记忆文件（或他机同步落地）后，纯报告也会被拒为「MEMVER 已从 … 变为 …——先 kom recall 重读再重写」。沙箱实测：改 `decisions.md` 后 `kom pitfall review` 退出 1，同场景 `kom reflect` 退出 0 | [pitfalls.mjs:582-583](../../scripts/lib/pitfalls.mjs#L582-L583)（锁与对账在 `if (mark)` 之外）；写共享记忆只在 `:586-613`（`--mark` 分支）；`:618` 已对无标记路径调 `noteVer(proj, 'read', …)` | [pitfalls.mjs](../../scripts/lib/pitfalls.mjs#L582-L583) | 把锁与 `assertVersionForWrite` 收进 `if (mark)`（`--mark` 且无到期项时可再收窄到 `r.overdue.length`）；非 `--mark` 按只读报告处理。只读模式拒收语义（组 285「只读模式拒收 review」）不变 |
| A3 | P2 | **`DAY_MS` 单点回潮（承 R10 同口径）**：`runtime.mjs` 注释明写「避免 86400000 散落各模块」，但 `reflect-read.mjs`、`prefs.mjs`、`loops.mjs` 仍裸写 `86400000` / `24 * 3600e3`（`prefs.mjs:389` 的 `3600000` 是小时换算） | [runtime.mjs:32](../../scripts/lib/runtime.mjs#L32) 注释；[reflect-read.mjs:293](../../scripts/lib/reflect-read.mjs#L293)、[prefs.mjs:361](../../scripts/lib/prefs.mjs#L361)、[loops.mjs:401](../../scripts/lib/loops.mjs#L401)、[prefs.mjs:389](../../scripts/lib/prefs.mjs#L389) | 见左 | 改引 `DAY_MS`（`base.mjs` 已再导出；`date.mjs` / `stale.mjs` / `wrapup.mjs` 已是此口径）。小时常量可留，或同批提 `HOUR_MS` |
| A4 | P3 | **`localeCompare` 未固定 locale 的排序**：9 处用 `a.x.localeCompare(b.x)` 作同分次级键，依赖运行机 ICU locale；跨机器/跨 ICU 版本同输入可能不同序。消费方只有报告与列表展示（无数据落盘依赖），但违背本仓「同分时同输入同输出」的可复现口径 | [reflect-read.mjs:99](../../scripts/lib/reflect-read.mjs#L99)、[:122](../../scripts/lib/reflect-read.mjs#L122)；[reflect-read-extra.mjs:208](../../scripts/lib/reflect-read-extra.mjs#L208)、[:334](../../scripts/lib/reflect-read-extra.mjs#L334)、[:488](../../scripts/lib/reflect-read-extra.mjs#L488)、[:495](../../scripts/lib/reflect-read-extra.mjs#L495)、[:618](../../scripts/lib/reflect-read-extra.mjs#L618)、[:673](../../scripts/lib/reflect-read-extra.mjs#L673)；[learned.mjs:125-126](../../scripts/lib/learned.mjs#L125-L126) | 见左 | 要么统一改码点比较（`a < b ? -1 : a > b ? 1 : 0`，需确认自测未钉死 locale 序），要么登记为「展示层可接受」不修 |
| A5 | P3 | **`exists()` 之后的裸 `fs.statSync` / `readdirSync` / `realpathSync`（TOCTOU）**：命中竞态窗口时抛未捕获的 Node 英文错（入口兜底成「执行失败：ENOENT…」），与 F-16 / CR-009「读失败要可计数、不抛英文堆栈」的加固方向不一致 | [recall.mjs:937](../../scripts/lib/recall.mjs#L937)（`fs.statSync(p).mtime`）、[recall.mjs:1080](../../scripts/lib/recall.mjs#L1080)（`fs.readdirSync(abs)`，`harvest` 同名文件还会 `ENOTDIR`）；[search.mjs:223](../../scripts/lib/search.mjs#L223)、[:225](../../scripts/lib/search.mjs#L225)（`fs.realpathSync`） | 见左 | 包 `try` 按既有「读失败跳过 / 计入 unreadable」口径处理；低概率，可与下一次触碰同文件时顺手修 |

## 三、拍板项（Q，待用户）

| ID | 问题 | 建议 |
|---|---|---|
| Q1 | A1 / A2 / A3 是否现在修？ | 建议**修**：A1 是已复现的检测假阴性（P1），A2 是纯报告命令被写前对账误拒（P2，改 4 行内），A3 是 R10 同类的单点回潮（P2，无行为变化）。按惯例走 TDD + `CHANGELOG.md` `## [未发布]`（A1 / A2 进 `### 修复`，A3 进 `### 变更`）+ 定向组 + 全量 `npm test`，不升版本不提交 |
| Q2 | A4 `localeCompare` 是否统一为码点比较？ | 建议**只登记不改**：只影响展示同分排序，改动可能牵动断言顺序；若要求跨机可复现再单独立项 |
| Q3 | A5 TOCTOU 是否随 Q1 一起修？ | 建议**随 A3 顺手修或只登记**：概率极低；若要修，只改 4 处 `try` 包裹并补一条读失败断言 |

## 四、承前登记（已拍板，本轮不排期）

| 编号 | 现状证据 | 承前拍板 |
|---|---|---|
| 承前-1 | `renderRecall` 约 377 行、`cmdSearch` 约 265、`searchMemory` 约 219、`setFocus` 约 163 | 12-22 A5 / 12-27 承前-3：本轮不拆 |
| 承前-2 | 四处手写 CLI 文档面（`kom.mjs` 顶部注释 / `usage.mjs` / `SKILL.md` / `command-reference*.md`） | 12-13 已登记（12-27 承前-5） |
| 承前-3 | 自测 104 个组、约 2.9 万行；本轮只机械扫描未逐行审 | 12-22 O-06：不裁测试；逐行审重开条件见「一」 |

## 五、已核验无问题（本轮覆盖内，供复核）

- **读侧纯度**：`reflect-read.mjs` / `reflect-read-extra.mjs` / `pitfalls-read.mjs` / `candidates.mjs` / `injection.mjs` / `markdown.mjs` 均无锁、无写盘；`prefs.mjs` 的 `approvedPrefHashes` / `listApprovals` 纯读，迁移 `ensurePrefApprovalsMigrated` 只在 `wireGlobalLocked` 与 `approve` / `revoke` 写路径调用；`recall` / `search` / `status` 的 `noteVer` / `recordPresented` / `metrics` 写入均受 `readOnlyMode()` 守卫，失败不阻塞主输出。
- **写侧契约**：`focus` / `log` / `tidy` / `pitfall add|import|borrow|recheck` / `reflect --apply` 都是「先锁 → 写前对账 → 预检 → 逐文件原子写 → `noteVer` 自续」；`tidy` 的 dry-run 不加锁不对账；`log --focus` 空焦点 / 接力棒缺失在落盘前拒收（B-04 契约保持）；`pitfall import` 重复条目标题跳过、ID 冲突按 `usedNums` 递补。
- **路径与越界**：`search` 关联层（绝对路径 / 越根 / 真实路径越根 / 自身重复）、`reflect --eval --eval-file`（相对 + realpath 双检）、`pitfall borrow`（登记册行状态校验 + 来源自检）、`capture` 的 `memoryRel` / `normCodePath`（排除 `local/pending`、点段、`..`）边界均正确。
- **错误与观测**：未审模块无直接 `process.exit()`（仅 `recall.mjs:918` / `pitfalls.mjs:303` 设 `process.exitCode`）；`JSON.parse` 均有 `try` 或走严格读；约 25 处空 `catch {}` 全部带注释且为「附赠信号 / 尽力而为」语义；`search` 四本观测账各自独立 `try`（B10）；`reflect` 快照区分「文件不存在」与「读取失败」（CR-009）。
- **同名定义复核**：跨模块同名 4 组——`ALIAS_LINE_RE`（`decisions-read` 匹配行 vs `recall` 续行别名，用途不同）、`SCOPES`（`config.mjs` Set vs `search.mjs` 数组）、`hostId`（`console.mjs` 按 entry 派生 vs `prefs.mjs` `hostname:user`，`prefs.mjs:46` 已注明）、`statusOf`（`pitfalls-read` 条目状态 vs `registry-read` 登记行状态）——均异义，非重复。
- **已核实的「疑似项」改判非缺陷**：`search --show/--around` 不记 `presented` / `misses` 有组 277 断言，属设计；`candidates.mjs` 用 `T00:00:00Z` 校验日历日与本地口径无冲突（只做形状校验）；`capture.mjs` 的 `sessionStart + 1000` ISO（UTC，供 git `--since`）与 `new Date(day + 'T00:00:00')`（本地，供 mtime 比较）各司其职；`cmdTidy --dry-run` 不取锁不对账、`cmdSearch` 直接模式不落观测账均符合既有契约。

## 六、观察与登记（O，不排期）

- O1：`reflect-read-extra.mjs` 的 `findExperienceCandidates`（[:431-432](../../scripts/lib/reflect-read-extra.mjs#L431-L432)）与 `findPendingPitfallCandidates`（[:581-582](../../scripts/lib/reflect-read-extra.mjs#L581-L582)）读坏日志直接 `continue`，不计入 `scan.unreadable`；项目层 `runProjectReflect` 的 unreadable 汇总由缺词 / 漏检两条路径对同一批日志取并集，故不丢报；但 `cmdEval` 单独调用 `findPendingPitfallCandidates(proj, pitScan)` 时「扫描 N 篇日报」会把读坏的日志计作已扫。低影响，登记。
- O2：`reflect-read.mjs:293` 的提醒消音用浮点天差 `(Date.now() - ts) / DAY_MS <= 14`，与 `daysBetween` 的日历日口径不同（跨日边界差不足一天）；只影响消音到期时刻的半天级偏差，随 A3 改 `DAY_MS` 即可，不另列缺陷。
- O3：自测与开发脚本（约 232 文件）本轮仍只机械扫描；机械扫描未发现 `process.exit` 滥用、未加 `try` 的 `JSON.parse` 或写盘无锁信号，但不作为逐行审结论。

## 七、基线数据（2026-12-28 本轮）

- 未审 20 个 lib 模块：约 9,753 行；最大 `recall.mjs` 1,321 行、`search.mjs` 1,058 行、`pitfalls.mjs` 829 行、`tidy.mjs` 686 行、`prefs.mjs` 684 行。
- lib 总行数：25,768 行（`wc -l scripts/lib/*.mjs`）。
- 机械扫描：空 `catch {}` 约 25 处（全部带注释）；`process.exit()` 0 处；`JSON.parse` 全部有 `try` 或走严格读；裸毫秒常量 5 处（A3 列 4 处 + `handoff-read.mjs` 的小时换算）；`localeCompare` 未固定 locale 共 16 处（未审模块占 9 处，A4 列出）。
- 沙箱复现：A1（缺词候选大小写分桶，0 候选 vs 1 候选）、A2（`pitfall review` 被写前对账拒收，退出 1 vs `reflect` 退出 0）。

## 八、结论

本轮只读审计未发现 P0；20 个此前未审模块的主体逻辑（读写分层、锁与对账、路径边界、观测账、错误收口）与 12-27 审计确立的契约一致。真实缺陷集中在两处：缺词候选的大小写归一分桶（A1，已复现的假阴性）与 `pitfall review` 无 `--mark` 时的过度写前对账（A2，已复现的误拒）；另有一处单点回潮（A3）与两处低概率卫生项（A4 / A5）。修复与否见「三、拍板项 Q1–Q3」；用户 2026-12-28 已全部选择立卡修复，落地见 §九。

## 九、修复落地（2026-12-28，Q1–Q3 全部「立卡修复」）

- 卡片：`.scratch/unaudited-audit-remediation-2026-12-28/`（spec + 01–05 五卡，全部 resolved）。
- A1 缺词候选大小写归一：`reflect-read-extra.mjs` `findMissingTerms` 的 `asciiFiles` 改小写为键 + `asciiForm` 展示形（首次出现的原始大小写）；组 54 增大小写混写断言（`QuantumBanana` ×2 + `quantumbanana` ×1 → 1 候选、`3 个日报文件`）。
- A2 `pitfall review` 写前对账收窄：`pitfalls.mjs` `reviewCommand` 的锁与 `assertVersionForWrite` 移入 `--mark` 且有到期项分支；显式 `--if-ver` 仍核对；组 285 增断言（改共享记忆后 `--mark` 仍拒、纯报告通过、纯报告重读后 `--mark` 可标记）。
- A3 毫秒常量单点：`runtime.mjs` 提 `HOUR_MS`、`DAY_MS = 24 * HOUR_MS`，`reflect-read` / `prefs` / `loops` / `handoff-read` 改引；组 222 增守卫（`HOUR_MS` 单点、lib 裸毫秒常量清零）。
- A4 码点序比较：`runtime.mjs` 新增 `cmpStr`，lib 16 处 `localeCompare` 全部改引；组 222 增守卫（`cmpStr` 单点、lib 无 `localeCompare`）；`decisions-read.mjs` 只读层白名单补 `runtime` 边（组 117）。
- A5 TOCTOU 包裹：`recall.mjs` 两处、`search.mjs` 两处（`validReal` 平行数组去重，不再二次 `realpathSync`）；组 12 增 harvest 同名文件断言。
- 验证：`npm run check` 227/227 + action SHA 通过；定向组 12 / 54 / 222 / 254 / 285 通过；全量 `npm test` 6989/0（基线 6976/0 + 新增断言；首跑唯一红为组 254 base 导出冻结清单，补 `HOUR_MS` / `cmpStr` 后全绿）。`CHANGELOG.md` `## [未发布]`：A1 / A2 入 `### 修复`，A3 / A4 / A5 入 `### 变更`。
- 未升版本（0.1.12）、未提交推送；卡片归档待用户确认。
