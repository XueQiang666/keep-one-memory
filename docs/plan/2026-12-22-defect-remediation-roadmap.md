# 缺陷与架构风险排期修复（2026-12-22）

- 制定日期：2026-12-22
- 状态：**已完成（2026-12-22）**——阶段一（B1、B3–B6）与阶段二（B2、B8–B11）全部修复；阶段三（A4 代码+文档、A3 导出面收敛）完成；B7 保持挂账、阶段四拍板项无代码；逐项核销见「八、验收与回填」。
- 来源：2026-12-22 全仓代码审查——`scripts/lib/` 100 个文件 22,565 行静态审查，按 0.1.8 快照核对源码；补齐 [过度设计整改排期](./2026-12-13-overdesign-remediation-roadmap.md) 明确未做的「86 个 lib 模块逐个逻辑审查」空白。同日复审由两个只读子代理完成（事实核对 + 实施风险）。同日前置安全审计结论 P1 / 90 分（对话内报告，未落文件）。
- 实现基线：0.1.8（`package.json:3` / `SKILL.md` frontmatter）。工作区已有未提交改动（`CHANGELOG.md`、`SKILL.md`、`SKILL.en.md` 属既有未发布变更；`.keep-memory/decisions.md`、`open-loops.md` 等为本次决策与日志记录）；本文件另行新增，不自行提交或推送。
- 验证基线：本轮为静态审查，**未复跑** `npm run check` / `npm test`；开工前先记录基线（本机 Windows / Node 22）。
- 排期方式：按风险与依赖推进，不设工期或日历完成日期。
- 与历史台账的关系：不追改 `.scratch/archive/`、`.scratch/review-defect-remediation/spec.md`（2026-12-19，已 resolved）与 2026-12-13 过度设计排期的结论；本轮只针对 0.1.8 现状新增发现，承前项单独标注。

**拍板结论（2026-12-22，用户「按建议来」；同日复审修订）**

- 阶段一（B1、B3–B6）与阶段二（B2、B8–B11）批准开工；B7 保持挂账，不动代码。B2 经复审由 P1 降为 P2 防御项，并入阶段二。
- A1 原拍板「tidy 移出 action」，**复审后撤销**（前提不成立：batch action 走 `setFocus({quiet:true})`，不触发 `tidyOnWrite`；见「十一」）。阶段三改为 A4 → A3。
- A2 不立项（保持 best-effort 边界）；A5 本轮不拆、不立项；O-05 不全量迁移 `cli-spec`（增量规则见「十」）。
- O-01 只收口文档/回显（并入 A4 文档批，表落 `references/command-reference.md`）；O-03 不收缩、O-06 不裁测试；O-02 / O-04 维持既有拍板。

## 一、目标与边界

先修掉已确认的运行时/边界缺陷（B 清单），再收敛可局部动手的架构一致性问题（A 清单的 A3/A4），其余架构与过度设计已拍板（见「十」）。不新增功能、不引入依赖、不重写。

**不纳入本轮范围**（每条附重开条件，按 `conventions.md` 不悄悄重启）

- 大拆分重构：`recall.mjs`（1,266 行）等热点文件拆分、`base.mjs` 枢纽拆分（76 个 lib 模块 import）、`args.mjs` 四表与 `cli-spec.mjs` 全量合一——均单独立项。重开条件：出现明确性能/冲突证据，或用户点名立项。
- 12 个宿主的 hook 协议与安装/自举通道。重开条件：新增/下线宿主，或宿主协议破坏性变更。
- 删 `console` / `ui` / `team` / `sync` 功能（2026-12-13 O-04 已拍板保留）。重开条件：用户重新拍板。
- 追改 `.scratch/archive/`、`docs/` 历史归档与已发布版本段（只读）。重开条件：不重开。
- 同机双会话/双活 best-effort 边界（见 A2）。重开条件：用户重新拍板立项。
- 升版本、提交、推送。重开条件：用户明确许可。

### 等级口径

- **P0**：确定的运行时错误，改动局部、可独立验收（先做）。
- **P1**：边界条件/一致性缺陷，改动小，建议同批修完。
- **P2**：低概率、观测偏差或卫生项，可延后或只挂账。
- **C**：架构与过度设计，需用户拍板才动（不自行决定）。

## 二、缺陷清单（B）

源码行号为 0.1.8 审查快照（已按复审更正）；实施时重新定位，以函数和实际实现为准。链接相对当前文档目录。

| ID | 等级 | 问题与影响 | 证据 | 主要位置 | 阶段 | 状态 |
|---|---|---|---|---|---|---|
| B1 | P0 | `revokePref` 调用 `warn()` 但文件顶部未 import → 命中即 `ReferenceError: warn is not defined`，且崩溃发生在「已删行、已写回执」之后，留下非零退出码的已完成写入。触发面窄：交互终端 `kom pref --revoke`，且 `kept` 非空、`removed` 非空（部分回执对应行已被手工改动/移除，且至少一条仍被删成功；`removed` 为空会在 :295-298 先抛 userError，到不了 `warn`） | import 列表（[prefs.mjs:10](../../scripts/lib/prefs.mjs#L10)）只有 `base.mjs` 的 `info`/`ok` 等、**无 `warn`**；全文件唯一调用在 [prefs.mjs:304](../../scripts/lib/prefs.mjs#L304)，此前 :299-302 已写回执、:303 已逐行 `ok`；`removed` 为空时 [prefs.mjs:295-298](../../scripts/lib/prefs.mjs#L295-L298) 先抛 `userError` | [prefs.mjs](../../scripts/lib/prefs.mjs#L10) | 一 | **已完成（2026-12-22）**：补 `warn` import；组 242 定向断言；`check` 196/196、全量 `npm test` 5726/0 |
| B2 | P2 | **复审降级（原 P1）**：`kom log --focus` 调 `setFocus(...)` 未检查返回值。`cmdLog` 在写日志前已用 `setFocusReady` 预检（缺文件/缺分区直接报错退出），`setFocus` 返回 false 的两种条件已被预检覆盖，正常不可达；仅写锁内 TOCTOU（预检后文件被外部直接改坏）时静默：日志已落盘、焦点未刷新且退出 0 | [loops.mjs:402](../../scripts/lib/loops.mjs#L402) 未接返回值；预检 [loops.mjs:332-335](../../scripts/lib/loops.mjs#L332-L335)；`setFocus` 两个 false 出口 [loops.mjs:140-143](../../scripts/lib/loops.mjs#L140-L143)、[loops.mjs:151-154](../../scripts/lib/loops.mjs#L151-L154)；对照 [loops.mjs:305-307](../../scripts/lib/loops.mjs#L305-L307) 与 [batch.mjs:208](../../scripts/lib/batch.mjs#L208) | [loops.mjs](../../scripts/lib/loops.mjs#L402) | 二 | **已完成（2026-12-22）**：`cmdLog` 接返回值、false 时明确警告；新增组 266；`check` 201/201、全量 `npm test` 5811/0 |
| B3 | P1 | `kom reflect` 子模式互斥矩阵漏收：`--eval` 只拒收 `--apply/--words/--replay`，未拒收 `--dismiss/--undismiss/--list-dismissed/--learn/--unlearn/--list-learned`；同类还有 `--stale-ok` 只拒 apply/words/replay、`--global` 未拒 `--stale-ok`/`--cold`/`--assert`。互斥开关被静默忽略，用户以为已处置噪声/已学结论 | `--replay` 拒收在 [reflect.mjs:64-67](../../scripts/lib/reflect.mjs#L64-L67)；`--eval` 分支 [reflect.mjs:71-76](../../scripts/lib/reflect.mjs#L71-L76) 唯一拒收在 :73；`--stale-ok` 分支 [reflect.mjs:34-38](../../scripts/lib/reflect.mjs#L34-L38)；`--global` 分支 [reflect.mjs:26-31](../../scripts/lib/reflect.mjs#L26-L31) | [reflect.mjs](../../scripts/lib/reflect.mjs#L26-L76) | 一 | **已完成（2026-12-22）**：表驱动互斥矩阵补 `--eval`/`--stale-ok`/`--global` 漏收项；新增组 262；`check` 197/197、全量 `npm test` 5763/0 |
| B4 | P1 | `kom tidy`（`cmdTidy`）收尾 `noteVer` 条件漏 `lg.failed`：`tidyLogs` 返回 `{merged, trimmed, failed}`，`failed` 是**数字**，只在月度合并后删日报失败时自增；内部已把 `failed>0` 当变更（`markWriter`），但 `cmdTidy` 只在 `trimmed`/`merged` 为真时推进 lastver。漏刷仅发生在 `lg.failed > 0 && !lg.merged`（全部删除失败，如单条日报删失败：月报已写、日报未删；同轮若既有成功又有失败，`merged` 已为真仍会刷新） | [tidy.mjs:648](../../scripts/lib/tidy.mjs#L648) 条件无 `lg.failed`；对照 [tidy.mjs:341](../../scripts/lib/tidy.mjs#L341) `failed++` 与 [tidy.mjs:348-349](../../scripts/lib/tidy.mjs#L348-L349) `if (merged \|\| trimmed \|\| failed) markWriter(...)` 与返回 `{ merged, trimmed, failed }` | [tidy.mjs](../../scripts/lib/tidy.mjs#L648) | 一 | **已完成（2026-12-22）**：`noteVer` 条件补 `lg.failed > 0`；新增组 263；`check` 198/198、全量 `npm test` 5775/0 |
| B5 | P1 | `search` 的 `limitOmitted` 把「超 20 条总上限」与「每文件超 5 条」混成一个计数，文案固定「（每文件上限 5 条）」；`limitOmittedBy` 为空时输出「（无文件级明细）」。用户按错误原因调参，违背 RC-12「两种省略分别点名」的既有契约 | 计数在 [search.mjs:665-670](../../scripts/lib/search.mjs#L665-L670)（两种分支同增 `limitOmitted`，仅文件配额分支填 `limitOmittedBy`）；文案在汇总行 [search.mjs:740](../../scripts/lib/search.mjs#L740) 与明细行 [search.mjs:750-755](../../scripts/lib/search.mjs#L750-L755)；锚定断言 [groups-ar.mjs:148-149](../../scripts/selftests/groups-ar.mjs#L148-L149)、[groups-e.mjs:838](../../scripts/selftests/groups-e.mjs#L838) | [search.mjs](../../scripts/lib/search.mjs#L665-L670) | 一 | **已完成（2026-12-22）**：总上限/文件配额省略拆分计数与文案，双条件归总上限；新增组 264，同步组 216/49 与命令参考；`check` 199/199、全量 `npm test` 5793/0 |
| B6 | P1 | 非 git 回退 `walk` 中 `fs.statSync(abs)` 无 try；git 分支走 `mtimeOf`（含 try）且对 D/R 消失文件记 `deleted: true` 证据，非 git 路径一次 stat 失败即中断整个 capture，且直接跳过会与 git 分支的「删过」证据口径不同。另有 5 处 `exists` 后裸 `statSync` 同类 TOCTOU | 裸 `statSync` [capture.mjs:112](../../scripts/lib/capture.mjs#L112)；git 分支 `mtimeOf` [capture.mjs:55-60](../../scripts/lib/capture.mjs#L55-L60)、D/R 留证 [capture.mjs:82-90](../../scripts/lib/capture.mjs#L82-L90)；其它裸 `statSync` 在 :249/:319/:333/:346/:360 | [capture.mjs](../../scripts/lib/capture.mjs#L112) | 一 | **已完成（2026-12-22）**：`walkEntry` ENOENT 留 deleted:true、其它错误跳过；`mtimeMsOf` 收口 5 处 TOCTOU；新增组 265；`check` 200/200、全量 `npm test` 5800/0 |
| B7 | P2 | **承前挂账**（2026-12-19 B7b）：`memSignature` 只含 `size` + `Math.round(mtimeMs)`，`memVersion` 进程内缓存按 `epoch + sig` 命中；外部同毫秒同长度改动可命中旧缓存。仅影响进程内缓存，`WRITE_EPOCH` 已覆盖本进程写入 | 签名 [memory.mjs:61](../../scripts/lib/memory.mjs#L61)；缓存命中 [memory.mjs:83](../../scripts/lib/memory.mjs#L83) | [memory.mjs](../../scripts/lib/memory.mjs#L61) | 二 | 挂账（不新增代码） |
| B8 | P2 | 本地零点加减用 `Date.parse(\`${d}T00:00:00\`) + days * DAY_MS` 与 `todayStr(new Date(Date.now() - days * DAY_MS))`：跨 DST 时区按 24h 倍乘会与日历日差 1 小时，日期截断可能偏一天；中国时区无 DST 不受影响。同类共 13 处 | [loops-rotate.mjs:35](../../scripts/lib/loops-rotate.mjs#L35)、[:83](../../scripts/lib/loops-rotate.mjs#L83)、[:84](../../scripts/lib/loops-rotate.mjs#L84)；[capture.mjs:169](../../scripts/lib/capture.mjs#L169)、[:315](../../scripts/lib/capture.mjs#L315)；[tidy.mjs:264](../../scripts/lib/tidy.mjs#L264)、[:265](../../scripts/lib/tidy.mjs#L265)、[:588](../../scripts/lib/tidy.mjs#L588)；[recall.mjs:269](../../scripts/lib/recall.mjs#L269)、[:270](../../scripts/lib/recall.mjs#L270)；[pending.mjs:161](../../scripts/lib/pending.mjs#L161)、[:225](../../scripts/lib/pending.mjs#L225)；[harvest.mjs:45-47](../../scripts/lib/harvest.mjs#L45-L47) | [loops-rotate.mjs](../../scripts/lib/loops-rotate.mjs#L35) | 二 | **已完成（2026-12-22）**：`date.mjs` 新增 `addLocalDays`/`daysAgoLocal` 替换 13 处（复核顺手补 `ui.mjs:124` 同类 1 处）；新增组 267；`check` 202/202、全量 `npm test` 5824/0 |
| B9 | P2 | `siblingDigests` 里 `const info = { dir, branch, text }` 遮蔽导入的 `info()`；当前未触发，同作用域后续若调用 `info(...)` 会 TypeError | 遮蔽 [recall.mjs:55](../../scripts/lib/recall.mjs#L55)；导入 [recall.mjs:7](../../scripts/lib/recall.mjs#L7) | [recall.mjs](../../scripts/lib/recall.mjs#L53-L56) | 二 | **已完成（2026-12-22）**：局部 `info` 改名 `digest`；新增组 268；`check` 203/203、全量 `npm test` 5826/0 |
| B10 | P2 | 注入预算收敛循环 `for (let i = 0; i < 8; i++)` 里 `report` 记的是上一轮算出的 `next`；8 轮用尽未收敛时 `report.bytes` 与最终 `text` 差一拍（仅极端超预算时报告字节数略偏） | [injection.mjs:76-91](../../scripts/lib/injection.mjs#L76-L91) | [injection.mjs](../../scripts/lib/injection.mjs#L76-L91) | 二 | **已完成（2026-12-22）**：循环后按最终 `line` 重算 `report`，新增测试缝与组 269；`check` 204/204、全量 `npm test` 5833/0 |
| B11 | P2 | `kom batch list` 的锁由 `tryAcquireLock` 取得后没有显式释放路径（`listLock` 仅赋值），靠 `process.on('exit')` 兜底；异常早退或同进程长驻路径会持有到进程退出。强杀后锁文件由 `isStale`→`pidAlive` 判死、下次抢锁即可接管；`LOCK_STALE_MS=120s` 只约束残留 `.lock.gate` 门闩目录的接管年龄 | 获取 [batch.mjs:463-467](../../scripts/lib/batch.mjs#L463-L467)（全文件无 `listLock` 释放）；退出钩子 [lock.mjs:72](../../scripts/lib/lock.mjs#L72)；判死 [lock.mjs:59](../../scripts/lib/lock.mjs#L59)、[io.mjs:117-119](../../scripts/lib/io.mjs#L117-L119)；门闩年龄 [lock.mjs:15](../../scripts/lib/lock.mjs#L15)、[:153](../../scripts/lib/lock.mjs#L153)、[:167](../../scripts/lib/lock.mjs#L167) | [batch.mjs](../../scripts/lib/batch.mjs#L463-L467) | 二 | **已完成（2026-12-22）**：`cmdBatch` 用 `try/finally` 显式释放 `listLock`；新增组 270；`check` 205/205、全量 `npm test` 5844/0 |

## 三、架构风险清单（A）

| ID | 等级 | 问题与影响 | 证据 | 主要位置 | 阶段 | 状态 |
|---|---|---|---|---|---|---|
| A1 | — | **复审撤销（前提不成立）**：原判「`batchTransition` 快照集不含 `tidyOnWrite` 写入面」。实核：四处 action 都经 `focusWatermark` 调 `setFocus({quiet:true})`，`setFocus` 只在 `!opts.quiet` 时 `runWriteTidy`；`appendLog` 从不调 tidy。action 内不触发 `tidyOnWrite`，快照集 7 项已够；`tidyOnWrite` 也不写 `INDEX.md`（`refreshDecisionIndex` 只在 `cmdTidy`）。若将来希望 batch 成功路径也自动瘦身，属新增行为，另立项 | [batch.mjs:207-211](../../scripts/lib/batch.mjs#L207-L211)；[loops.mjs:269-273](../../scripts/lib/loops.mjs#L269-L273)；[log-append.mjs:26-79](../../scripts/lib/log-append.mjs#L26-L79)；[tidy.mjs:576-577](../../scripts/lib/tidy.mjs#L576-L577)；快照集 [batch.mjs:237-244](../../scripts/lib/batch.mjs#L237-L244) | 见左 | — | **已撤销（2026-12-22 复审）** |
| A2 | C | 同机双会话盲区：`.kom-lastver.json` 是单槽，`ver`/`slices`/`readTs`/`bootTs` 只保留最后一次事件；同机同项目两个会话并发时，后写者覆盖前者的读取水位与开场时间——分片放行可能把「另一会话读后写」当成「本会话已读」，capture 用 `readTs` 判「本场是否写过日志」也会串场 | 单槽字段 [memory.mjs:189-209](../../scripts/lib/memory.mjs#L189-L209)；落盘 `noteVer` [memory.mjs:249-317](../../scripts/lib/memory.mjs#L249-L317)（写盘 :310，`boots`/`bootEntries` :291-309）；`boot.mjs:63` 仅注释说明 CR-5 与单槽 `bootTs` 回退 | [memory.mjs](../../scripts/lib/memory.mjs#L189-L209) | 四 | 已拍板：不立项 |
| A3 | A | 导出面过宽：扫描 `scripts/lib/*.mjs` 共 892 个导出符号（`export` 声明 794 + `export {}` 再导出），其中 603 个被其它 lib 引用、**197 个仅本文件内使用**、48 个仅被自测引用、44 个被入口脚本引用（其中 8 个亦被自测引用）、0 个完全未用。模块边界模糊，死代码清理与重构判断成本高 | 2026-12-22 扫描（口径：按标识符在其它 lib / `scripts/*.mjs` 入口 / `scripts/selftests/` 的引用计数） | `scripts/lib/*.mjs` | 三 | **已完成（2026-12-22）**：三批去删 183 个仅本文件内使用 `export`（64+64+55）；保留 14（`export *` 门面 11 + 现状引用 3）；重扫剩余 0、导出声明 615；`check` 207/207、全量 `npm test` 5869/0（三批均全绿） |
| A4 | A | 单一来源小回潮：① 废弃标记正则 `/\[已废弃[^\]\r\n]*\]/` 共 **3 处**硬编码（`search.mjs:516`、`markdown.mjs:300`、`reflect-read-extra.mjs:497` 的 `DEPRECATED_TAG_RE`）；② `args.mjs:42-73` 的 `LEGACY_CMD_SWITCHES` 与 `cli-spec.mjs`（仅 focus/log 试点）并存，`CMD_SWITCHES` 由两者浅覆盖合并（`args.mjs:74`） | 三处正则 [search.mjs:516](../../scripts/lib/search.mjs#L516) ↔ [markdown.mjs:300](../../scripts/lib/markdown.mjs#L300) ↔ [reflect-read-extra.mjs:497](../../scripts/lib/reflect-read-extra.mjs#L497)；表 [args.mjs:42-74](../../scripts/lib/args.mjs#L42-L74) ↔ [cli-spec.mjs:1-5](../../scripts/lib/cli-spec.mjs#L1-L5)；`search` 与 `reflect-read-extra` 的 G117 白名单均已含 `markdown`（[groups-u.mjs:38](../../scripts/selftests/groups-u.mjs#L38) 一带） | [search.mjs](../../scripts/lib/search.mjs#L516)、[args.mjs](../../scripts/lib/args.mjs#L12-L85) | 三 | **已完成（2026-12-22）**：① 正则收敛 `markdown.mjs` 导出 `DEPRECATED_TAG_RE` + `stripDeprecatedTags()`，三处引用单点；② `args/cli-spec` 补浅覆盖关系与增量规则注释、修正 usage 措辞；新增组 271；`check` 206/206、全量 `npm test` 5857/0 |
| A5 | B | 热点集中：lib 前 13 大文件 `recall` 1,266、`hooks` 821、`search` 797、`tidy` 649、`batch` 629、`wire` 615、`memory` 614、`prefs` 605、`console` 602、`doctor` 592、`config` 578、`reflect-read-extra` 534、`markdown` 508 行；扇入最高 `base.mjs` 76、`project.mjs` 33、`markdown.mjs` 32、`config.mjs` 29、`lock.mjs` 19、`memory.mjs` 16。单文件改动面大、并行改动冲突概率高 | `wc -l scripts/lib/*.mjs` 与 import 扫描（2026-12-22） | 见左 | 四 | 已拍板：本轮不拆、不立项 |

## 四、过度设计候选（O，2026-12-22 已拍板）

| ID | 等级 | 候选与影响 | 证据 | 主要位置 | 阶段 | 状态 |
|---|---|---|---|---|---|---|
| O-01 | C | 收尾机制四套：同一份接力棒/归档有 4 条触发路径——`log --focus` 换防、`kom focus` 换防、显式 `kom tidy`、写入时 `tidyOnWrite` 五轴自动瘦身。自动瘦身让「什么时候会被搬走」不可预测，文档/回显要同时解释四套 | 五轴 [tidy.mjs:474-496](../../scripts/lib/tidy.mjs#L474-L496)；换防 [loops.mjs:305](../../scripts/lib/loops.mjs#L305)、[loops.mjs:402](../../scripts/lib/loops.mjs#L402)；回显锚定 [groups-ay.mjs:50](../../scripts/selftests/groups-ay.mjs#L50)、[:66](../../scripts/selftests/groups-ay.mjs#L66)、[:88](../../scripts/selftests/groups-ay.mjs#L88) | 见左 | 三（并入 A4 文档批） | **已完成（2026-12-22，只收口文档）**：命令参考新增「收尾与瘦身：何时触发」小表；SKILL 中英加指针且 ≤8KB；回显「写入时转存」不改（理由见 ticket 12）；新增组 272 |
| O-02 | C | 发版/质量工具随包（**承前，已拍板，不重复排期**）：2026-12-13 O-02 已排掉 `bench.mjs` / `bloat.mjs`，2026-12-19 B6 已把 `package.json` `files` 改白名单 + 负向模式；`scale.mjs` / `pairwise.mjs` 仍在交付物（有生产依赖） | 生产依赖 [recall.mjs:21](../../scripts/lib/recall.mjs#L21)、[cross.mjs:13](../../scripts/lib/cross.mjs#L13)、[global-tidy.mjs:15](../../scripts/lib/global-tidy.mjs#L15)、[scale.mjs:27](../../scripts/lib/scale.mjs#L27)；`files` 见 `package.json:12-38`；[deliverable.mjs:27-44](../../scripts/lib/deliverable.mjs#L27-L44) | [deliverable.mjs](../../scripts/lib/deliverable.mjs#L27-L44) | — | 已拍板（保留现状） |
| O-03 | C | 部署适配面：12 个宿主 hook + 安装/自举通道是最大成本块——`HOOK_TARGETS` 12 项；`hooks` 821、`wire` 615、`doctor` 592、`console` 602、`ui` 403、`prefs` 605、`install` 372 行。宿主覆盖面是产品价值，建议不收缩 | 12 宿主 [hooks.mjs:29-53](../../scripts/lib/hooks.mjs#L29-L53)；行数 `wc -l scripts/lib/*.mjs`（2026-12-22） | [hooks.mjs](../../scripts/lib/hooks.mjs)、[wire.mjs](../../scripts/lib/wire.mjs) | 四 | 已拍板：不收缩（只登记） |
| O-04 | C | 双 UI：`console` 602 行（HTTP 服务 + token）与 `ui` 403 行，`console.mjs:28` 单向依赖 `ui`。**2026-12-13 O-04 已拍板保留，本轮不重复判** | [console.mjs:28](../../scripts/lib/console.mjs#L28) | [console.mjs](../../scripts/lib/console.mjs)、[ui.mjs](../../scripts/lib/ui.mjs) | — | 已拍板（保留） |
| O-05 | C | 参数治理：`args.mjs` 4 张并行表（`VALUE_OPTIONS` 37 项、`BOOL_FLAGS` 45 项、`CMD_SWITCHES` 32 条命令、`BATCH_SWITCHES` 8 子命令）+ `cli-spec.mjs` 试点；`kom.mjs` 分发 `case` 33 处；usage / `kom.mjs` 顶部文档 / `SKILL.md` / `references/command-reference.md` 四处文档面。新增或改一个命令要同步多处 | 表定义 [args.mjs:12-85](../../scripts/lib/args.mjs#L12-L85)；合并 `args.mjs:74`；`specUsage` 仅 focus/log（[usage.mjs:165-166](../../scripts/lib/usage.mjs#L165-L166)）；试点 [cli-spec.mjs](../../scripts/lib/cli-spec.mjs#L1-L5) | [args.mjs](../../scripts/lib/args.mjs#L12-L85) | 四 | 已拍板：不全量迁移（增量规则） |
| O-06 | C | 测试膨胀：`scripts/selftests/` 78 文件 24,163 行，超过 `scripts/lib/` 的 22,565 行（1.07×），`group(` 253 处。自测是唯一回归护栏，建议不裁；本轮每条缺陷按「定向断言优先、必要时扩既有组」补，不新建大组文件 | `wc -l scripts/selftests/*.mjs`（2026-12-22） | `scripts/selftests/` | 四 | 已拍板：不裁测试 |

## 五、基线数据（2026-12-22 扫描）

- lib：100 文件 / 22,565 行；最大 `recall.mjs` 1,266 行。
- selftests：78 文件 / 24,163 行（`group(` 253 处）。
- 依赖：0 循环；扇入最高 `base.mjs` 76（含 3 处双引号 import）、`project.mjs` 33、`markdown.mjs` 32、`config.mjs` 29、`lock.mjs` 19、`memory.mjs` 16。
- 导出：892 个导出符号（`export` 声明 794 + 再导出），其中 603 个被其它 lib 引用、197 个仅本文件内使用、48 个仅被自测引用、44 个被入口脚本引用（36 个仅入口 + 8 个入口与自测同引）、0 个完全未用。
- CLI：`kom.mjs` 分发 `case` 33 处；`VALUE_OPTIONS` 37、`BOOL_FLAGS` 45、`CMD_SWITCHES` 32、`BATCH_SWITCHES` 8。

## 六、阶段排期

### 阶段一：正确性修复（B1、B3–B6；已完成）

- [x] B1：`prefs.mjs:10` 的 import 列表补 `warn`（`base.mjs` 已再导出 `warn`）。改前确认。
- [x] B3：按互斥矩阵补齐 `reflect.mjs` 各子模式拒收：`--eval` 补 dismiss/undismiss/list-dismissed/learn/unlearn/list-learned 两条拒收（与 `--replay` 对齐）；`--stale-ok` 补拒 eval、dismiss/undismiss/list-dismissed、learn/unlearn/list-learned、cold、assert（`--global --stale-ok` 由 `--global` 分支补拒 stale-ok 覆盖）；`--global` 补拒 stale-ok/cold/assert。建议表驱动单点，避免逐分支手写漏项。
- [x] B4：`tidy.mjs:648` 条件补 `lg.failed > 0`（**不是** `(lg.failed || []).length`，`failed` 是数字）；`merged` 是成功删除数，漏刷仅发生于 `failed>0 && !merged`，表达式照补即可。
- [x] B5：拆开「总上限省略」与「文件配额省略」两个计数与两段文案；`limitOmittedBy` 为空时说明是总上限省略；明确双条件同时命中时的计数归属（避免重复计数）。汇总行 `search.mjs:740` 与明细行 `:750-755` 同批改，并同步 `groups-e.mjs:838`、`groups-ar.mjs:148-149`、`references/command-reference.md:128` 与 `:169`。
- [x] B6：`capture.mjs:112` 的 `statSync` 复用 `mtimeOf`（或包 try），失败按 git 分支口径处理（能确认删除则记 `deleted: true` 证据，否则跳过，不中断采集）；同批排查 `:249/:319/:333/:346/:360` 的裸 `statSync`。

**验收**：每条补定向断言——B1 用子进程 stub `process.stdin.isTTY`/`process.stdout.isTTY`（既有写法见 `groups-ad` / `groups-bj` / `groups-z`）经 `kom pref --revoke` 构造 `kept` 非空场景；B3 按互斥矩阵逐项断言报错；B4 构造 `failed>0` 场景（可注入的删除失败缝或函数级桩）断言 lastver 刷新；B5 分别构造「总上限省略」与「文件配额省略」及双条件同时命中的输出；B6 构造文件在 `readdir` 后被删/不可读，断言非 git 路径不中断且与 git 分支证据口径一致。`npm run check` 全绿；定向组全绿；全量 `npm test` 全绿；改动写入 `CHANGELOG.md` `## [未发布]` 的 `### 修复`。

### 阶段二：卫生项（B2、B8–B11；B7 挂账；已完成）

- [x] B2（P2 防御项）：`loops.mjs:402` 接 `setFocus` 返回值；false 时输出明确警告「日志已写入，但焦点未刷新：open-loops.md 缺失或缺少当前焦点分区」（口径参考 `reportWriteTidy` 的「主写入已落盘、未回滚」），不要静默成功。
- [x] B7：已拍板挂账，不新增代码（仅保留 2026-12-19 B7b 记录；如顺手可在 `memSignature` 注释补「同毫秒同长度碰撞」边界，行为不变）。
- [x] B8：抽本地日历日加减辅助（如 `addLocalDays(date, n)` / `daysAgoLocal(n)`），统一替换 13 处「按日期截断/比较」：`loops-rotate.mjs:35/83/84`、`capture.mjs:169/315`、`tidy.mjs:264/265/588`、`recall.mjs:269/270`、`pending.mjs:161/225`、`harvest.mjs:45-47`；纯 duration 比较不动。
- [x] B9：`recall.mjs:55` 的局部 `info` 改名（如 `entry` / `digest`），消除遮蔽。
- [x] B10：`injection.mjs` 循环结束后按最终 `line` 重算 `report`（或未收敛时重算），`over` 判定口径不变。
- [x] B11：`batch list` 的 `listLock` 显式释放：`try/finally` 包住抢锁后的全部早返回与 `loadBatch` 抛错路径，不依赖 exit 钩子。

**验收**：定向断言——B2 函数级或桩 `setFocus` 返回 false 断言警告；B8 用固定日期 + `TZ` 子进程（或可注入日期）断言跨 DST 不偏一天；B9 行为零变化；B10 断言未收敛时 `report.bytes` 与最终 `text` 字节一致；B11 断言同进程 `batch list`→写命令或抛错路径锁已释放。`npm run check` 全绿；全量 `npm test` 全绿；改动写入 `CHANGELOG.md` `## [未发布]`。

### 阶段三：架构收敛（A4 → A3；已完成；A1 已撤销）

- [x] A4：① 废弃标记正则收敛到 `markdown.mjs` 单点（`search.mjs` 与 `reflect-read-extra.mjs` 的 G117 白名单都已含 `markdown`，不要从 `reflect-read-extra` 导出，否则 `search` 白名单要改）；导出非全局常量 + 工厂或 `stripDeprecatedTags()` 辅助（`reflect-read-extra` 的 `looseFingerprint` 用 `/g` 做 `replace`，非全局正则会只剥第一个标记）；三处引用改为单点。② `args.mjs` 的 `LEGACY_CMD_SWITCHES` 与 `cli-spec.mjs` 关系补注释，不做全量迁移；增量规则写成注释：**全新命令**走 cli-spec（并接入 `usage.mjs` 展示，目前 `specUsage` 只接了 focus/log）；**给旧命令加开关**必须整命令迁入 cli-spec，或先把 `CMD_SWITCHES` 合并改成按命令并集并补「不丢旧开关」测试；同步修正 `cli-spec.mjs:4` 的「usage 自动跟随」措辞。③ 并入 O-01 文档收口：**「何时触发」小表放 `references/command-reference.md`**；`SKILL.md` 只加极短指针或压缩现有文案以守 8KB 上限（当前 7,985B；`SKILL.en.md` 8,023B，两处上限见 `groups-m.mjs:98`、`groups-n.mjs:114`，需同步）；自动瘦身回显若改字（标「自动」），同批更新 `groups-ay` / `groups-bk` / `groups-bl` / `groups-bm` / `groups-a` 的逐字锚定。
- [x] A3：分批去掉仅本文件内使用的 `export`（按文件/目录分批），每批 `npm run check` + 定向组；**先全仓 grep**，保留清单包括自测直接 import、自测源码正则断言（`groups-au` / `groups-ag` / `groups-ae` 等匹配 `export function`/`export const`）、`export *` 门面（如 `reflect.mjs:17-21`）、入口动态 import；自测引用的 48 个与入口引用的 44 个不动。验收口径按「197 个仅本文件内使用」逐批核销。

**验收**：A4 功能与存储行为不变（仅文档/文案变化，受影响定向组已同步更新）；A3 无行为改动、导出计数按同口径下降且无新增循环依赖；全量 `npm test` 全绿；A4/A3 改动按 `### 变更` / `### 修复` 写入 `CHANGELOG.md` `## [未发布]`（顺序 新增 → 变更 → 修复）。

### 阶段四：拍板项结论（2026-12-22 已拍板，无代码）

- [x] 阶段一（B1、B3–B6）与阶段二（B2、B8–B11）批准开工；B7 保持挂账，不动代码。
- [x] A1 原选「tidy 移出 action」，**复审撤销**（前提不成立，见「十一」）；阶段三改为 A4 → A3。
- [x] A2 不立项，保持已声明的 best-effort 边界。
- [x] A5 本轮不拆、不立项（将来立项顺序 recall → tidy → hooks，hooks 可不拆）。
- [x] O-01 只收口文档/回显，并入 A4 文档批；O-05 不全量迁移 `cli-spec`（增量规则见阶段三 A4②）。
- [x] O-03 不收缩、O-06 不裁测试；O-02 / O-04 维持既有拍板。
- 本阶段不产生代码改动。

## 七、横向约束与回归策略

- 零第三方依赖、Node 18+、Markdown 事实源不变。
- 开工前记录基线：`npm run check`、`npm test`（本机 Windows / Node 22；跨平台差异单列，不作为回归判定依据）。
- 每条修复先写断言（能先红更好）；自测在 `KOM_HOME` / `KOM_TOOLS_HOME` 隔离沙箱内跑，不碰真实记忆层与编辑器配置。
- 版本：不升版本；改动按 `### 修复` / `### 变更` 写入 `CHANGELOG.md` `## [未发布]`（顺序固定 新增 → 变更 → 修复）；提交与推送等用户点名。
- 不追改已发布版本段与历史归档。

## 八、验收与回填（开工后填）

| 阶段 | 覆盖项 | 状态 | 实际变更摘要 | 验证结果 | 版本／提交 | 残留 |
|---|---|---|---|---|---|---|
| 一 | B1、B3–B6 | 已完成 | B1：`prefs.mjs` 补 `warn` import；组 242 加部分回执命中用例。B3：`reflect.mjs` 表驱动互斥矩阵补漏（`--eval`/`--stale-ok`/`--global` 等）；新增组 262。B4：`tidy.mjs` 的 `noteVer` 条件补 `lg.failed > 0`；新增组 263。B5：`search.mjs` 总上限/文件配额省略拆分计数与文案，同步组 216/49 锚定与命令参考；新增组 264。B6：`capture.mjs` 新增 `walkEntry` / `mtimeMsOf`，非 git walk ENOENT 留 deleted:true、其它错误跳过，收口 5 处 TOCTOU；新增组 265。CHANGELOG `[未发布]` `### 修复` | B1 定向组 242 通过；B3 定向组 262 37/0、reflect 相关组 335/0；B4 定向组 263 12/0、tidy 相关组 350/0；B5 定向组 264/216/49 共 57/0；B6 定向组 265/175 通过；`npm run check` 200/200；全量 `npm test` 5800/0（320.0s） | 未升版本 · 未提交 | 无 |
| 二 | B2、B8–B11（B7 挂账） | 已完成 | B2：`loops.mjs` `cmdLog` 接 `setFocus` 返回值、false 时明确警告；新增组 266。B8：`date.mjs` 新增 `addLocalDays`/`daysAgoLocal` 替换 13 处（+`ui.mjs` 同类 1 处），同步 `groups-u` G117 白名单；新增组 267。B9：`recall.mjs` `siblingDigests` 局部 `info` 改名 `digest`；新增组 268。B10：`injection.mjs` 循环后按最终 `line` 重算 `report`，新增测试缝与组 269。B11：`batch.mjs` `cmdBatch` 用 `try/finally` 显式释放 `listLock`；新增组 270。CHANGELOG `[未发布]` `### 修复` | B2 组 266 通过；B8 组 267/117 通过；B9 组 268/42 通过；B10 组 269 通过；B11 组 270 通过；`npm run check` 205/205；全量 `npm test` 5844/0（330.5s） | 未升版本 · 未提交 | 无（B7 保持挂账） |
| 三 | A3、A4（含 O-01 文档收口；A1 撤销） | 已完成 | A4-代码：`markdown.mjs` 导出 `DEPRECATED_TAG_RE` + `stripDeprecatedTags()` 三处单点；`args.mjs`/`cli-spec.mjs` 补浅覆盖与增量规则注释并修正 usage 措辞；新增组 271。A4-文档/O-01：`command-reference.md` 新增「收尾与瘦身：何时触发」小表；`SKILL.md`/`SKILL.en.md` 加指针且 ≤8KB（8057B / 8099B）；回显不改；新增组 272。A3 批 1–3：去删 183 个仅本文件内使用 `export`（64+64+55），保留 14（门面 11 + 现状引用 3），重扫剩余 0；CHANGELOG `[未发布]` `### 变更` | 定向组 271/117/14、272 通过；`npm run check` 207/207；全量 `npm test` 批 1 5869/0（503.5s）、批 2 5869/0（294.5s）、批 3 5869/0（319.9s） | 未升版本 · 未提交 | 无（阶段三完成） |
| 四 | A2、A5、O-01～O-06 | 已拍板（2026-12-22） | 无代码；结论见「十、拍板项与结论」 | — | — | — |

## 九、风险

- **B1 触发面在交互终端**：`revokePref` 未导出且要求 `stdin`/`stdout` 都是 TTY；用子进程 stub `isTTY`（既有写法见 `groups-ad` / `groups-bj` / `groups-z`）经 `kom pref --revoke` 构造 `kept` 非空且 `removed` 非空（回执存在但对应行已被手工删/改，另留一条仍可命中的回执行；`removed` 为空会在 `:295-298` 先抛错），否则容易「修了没测」。
- **B3 互斥矩阵比单点更宽**：除 `--eval` 外，`--stale-ok` / `--global` 也有同类漏收；只补 `--eval` 会留下同病，建议表驱动并逐对断言。
- **B4 改条件会改变 lastver 刷新频率**：`tidyLogs` 内部已把 `failed>0` 当变更（`tidy.mjs:348`），补进 `cmdTidy` 的 `noteVer` 条件是对齐（`merged` 是成功删除数，漏刷实际上只在 `failed>0 && !merged` 轮次出现）；但需确认不破坏「零变化不刷 lastver」的既有语义。
- **B5 文案被两组断言与命令参考锚定**：`groups-ar.mjs:148-149`、`groups-e.mjs:838` 逐字断言省略文案，汇总行 `search.mjs:740` 与明细行 `:750-755` 都要同步；`references/command-reference.md:128` 描述「上限省略按文件列」、`:169` 描述「条数上限省略与输出预算省略」，拆分后均需同步；双条件同时命中（`shown>=20` 且每文件已满 5 条）需定义计数归属，避免重复计数。
- **B6 与 git 分支口径要对齐**：git 分支对 D/R 消失文件记 `deleted: true` 证据（`capture.mjs:82-90`），非 git walk 不能静默丢证据，也不能把「刚被删的」当错误中断；`capture.mjs` 另有 5 处裸 `statSync` 同类 TOCTOU。
- **B8 不止三处**：同类日期加减共 13 处（见清单，含 `harvest.mjs:45-47` 的窗口判断）；只修 `loops-rotate` 与 `capture` 三处会留下同病，建议抽公共辅助统一替换，验收用固定 `TZ` 断言。
- **B11 锁语义别写反**：强杀后锁文件由 `pidAlive` 判死、下次抢锁立即接管；`LOCK_STALE_MS=120s` 只约束残留 `.lock.gate` 门闩目录。释放用 `try/finally` 包住全部早返回与 `loadBatch` 抛错路径。
- **A3 去 export 风险被低估**：除自测直接 import 外，自测里还有按源码文本匹配 `export function/const` 的架构守卫（`groups-au` / `groups-ag` / `groups-ae`）、`export *` 门面（`reflect.mjs:17-21`）、入口动态 import；删前必须全仓 grep，按 197 个口径逐批核销并跑全量 `npm test`。
- **A4 正则 `/g` 状态与单点位置**：`reflect-read-extra` 的 `looseFingerprint` 用 `/g` 做 `replace`，若只导出非全局正则会改变行为（每行只剥第一个标记）；单点放 `markdown.mjs`（两边白名单都已含 `markdown`），导出工厂或 `stripDeprecatedTags()` 并加多标记回归断言。
- **O-01 文档收口撞 8KB 上限与回显锚定**：`SKILL.md` 7,985B、`SKILL.en.md` 8,023B，上限 8KB；「何时触发」表只能放 `references/command-reference.md`；改回显字样会撞 `groups-ay` 等逐字断言。
- **A2 属已声明的 best-effort 边界**：改它会动 `.kom-lastver.json` 格式与既有对账语义，不建议顺手改；**已拍板不立项**，将来重开须单独立项。
- **本排期基于静态审查**：未做运行时复现（B1 可由源码直接判定 `ReferenceError`）；开工时逐条重新定位行号（0.1.8 快照，改动后行号会漂）。

## 十、拍板项与结论（2026-12-22 已拍板）

2026-12-22 用户拍板「按建议来」：六项全部按下列建议通过；同日复审后修订项已标注。

| # | 拍板项 | 结论（2026-12-22） | 理由与要点 |
|---|---|---|---|
| 1 | 阶段一、二是否直接开工 | **通过：直接开工**：阶段一 B1、B3–B6 一次做完；阶段二 B2、B8–B11 同批顺手做，B7 保持挂账不动代码 | B1 是确定的 `ReferenceError`（补一行 import）；B3–B5 是行为一致性、改动 1–5 行级；B6 是 try/口径统一；均无 API/文件格式变更。B2 经复审降为 P2 防御项（预检已覆盖，仅 TOCTOU）；B8–B11 同样低风险（B8 注意自测时区、B11 改 `try/finally`） |
| 2 | A1 选「补快照集」还是「tidy 移出 action」 | **原通过「tidy 移出 action」，复审撤销**：前提不成立，A1 不实施 | 复审实核：四处 action 都经 `focusWatermark` 调 `setFocus({quiet:true})`（`batch.mjs:208`），`setFocus` 仅在 `!opts.quiet` 时 `runWriteTidy`（`loops.mjs:269-273`）；`appendLog` 从不调 tidy（`log-append.mjs:26-79`）——action 内不触发 `tidyOnWrite`，快照集 7 项已够；`tidyOnWrite` 也不写 `INDEX.md`（`refreshDecisionIndex` 只在 `cmdTidy`，`tidy.mjs:576-577`）。若将来想让 batch 成功路径也自动瘦身，属新增行为，另立项 |
| 3 | A2 双会话水位是否立项 | **通过：不立项**，保持已声明的 best-effort 边界 | lastver 单槽是跨机回灌 host 闸 + 分片放行的既定设计；按会话分会话水位要改 `.kom-lastver.json` 格式、清理与对账语义（`assertVersionForWrite` / capture / doctor 都读它），风险远大于收益。同机并发写同一接力棒仍被写锁 + CAS 串行化，双会话实际受损的只是 `readTs`/`bootTs` 的「本场」归属提示。等真实出现双开并发写再立项（重开条件已写） |
| 4 | A5 是否拆 `recall` / `hooks` / `tidy` | **通过：本轮不拆、不立项**；若将来立项，顺序 recall → tidy → hooks，hooks 可不拆 | 拆分无行为收益：热点是功能聚合（recall 的读取/渲染/状态、hooks 的 12 宿主适配），拆文件不降低改动总量，反而扩大 import 面与 G117 只读分层白名单维护。若立项：recall 先拆只读子函数（如 `siblingDigests` / `statusSummary` / 渲染），必须保持「只读面只依赖 reflect-read」守卫；tidy 等 A1 收口后再评估；hooks 拆了只是搬文件，不建议 |
| 5 | O-01 收尾机制是否收口文档/回显 | **通过：只收口文档/回显，不删机制** | 四套触发是产品设计（自动瘦身 vs 显式整理），删任何一套都会改既有行为与自测。成本最低：`references/command-reference.md` 加「何时触发」小表，`SKILL.md` 只加极短指针/压缩（当前 7,985B，8KB 上限），自动瘦身回显标「自动」并同批更新 `groups-ay` 等锚定断言；并入 A4 文档批 |
| 6 | O-05 是否全量迁移 `cli-spec` | **通过：不全量迁移**；增量规则：全新命令走 cli-spec 并接入 usage 展示；旧命令加开关须整命令迁入或先改并集合并 | 纯内部重构、零行为收益，却要同步 `args.mjs` 四表 + usage + `kom.mjs` 顶部文档 + SKILL + command-reference 五处，回归面大；现有 focus/log 试点已足够验证模式。注意 `CMD_SWITCHES` 是浅覆盖（`args.mjs:74`），给旧命令在 cli-spec 加开关会整体替换旧表；`specUsage` 仅接了 focus/log（`usage.mjs:165-166`）。关系注释随 A4 补 |

补充：O-03 不收缩、O-06 不裁测试已随拍板确认；O-02 / O-04 维持既有拍板，不重复排。

**执行顺序（已定）**：阶段一（B1、B3–B6）→ 阶段二（B2、B8–B11）→ A4（含 O-01 文档收口）→ A3；A1 撤销；A2、A5、O-05 不立项。

## 十一、复审补记（2026-12-22）

两个只读子代理各跑一轮：事实核对（逐条对行号 / 计数 / 依赖 / 链接）与实施风险复审（决策一致性 + 可执行性 + 自测影响）。结论已并入上文，本节只记改了什么。

**撤销 1 条**

- **A1**：原「`batchTransition` 快照集不含 `tidyOnWrite` 写入面」前提不成立——四处 action 都经 `focusWatermark` 调 `setFocus({quiet:true})`（`batch.mjs:208`），而 `setFocus` 只在 `!opts.quiet` 时 `runWriteTidy`（`loops.mjs:269-273`）；`appendLog` 从不调 tidy（`log-append.mjs:26-79`）。action 内不触发 `tidyOnWrite`，快照集 7 项足够；`tidyOnWrite` 也不写 `INDEX.md`（`refreshDecisionIndex` 只在 `cmdTidy`，`tidy.mjs:576-577`）。A1 撤销；若将来希望 batch 成功路径也自动瘦身，属新增行为，另立项。

**降级 1 条**

- **B2**：`cmdLog` 在写日志前已 `setFocusReady` 预检（`loops.mjs:332-335`），`setFocus` 返回 false 的两种条件（`:140-143`、`:151-154`）已被预检覆盖；正常不可达，仅写锁内 TOCTOU 时静默。由 P1 降为 P2 防御项，并入阶段二。

**事实更正（已回写正文）**

- B1：回执行号改为 `:299-302` 写回执、`:303` 逐行 `ok`。
- B3：`--replay` 拒收在 `reflect.mjs:64-67`，`--eval` 在 `:71-76`（唯一拒收 `:73`）；补 `--stale-ok`（`:34-38`）与 `--global`（`:26-31`）的同类漏收。
- B4：`lg.failed` 是数字，表达式应为 `lg.failed > 0`；位置在 `cmdTidy`（`tidy.mjs:648`）不在 `tidyOnWrite`；`failed` 只在日志合并后删日报失败时自增（`:341`）。
- B5：锚定断言在 `groups-ar.mjs:148-149` 与 `groups-e.mjs:838`（非 `groups-c1`）；汇总行 `search.mjs:740` 与 `references/command-reference.md:128`、`:169` 也需同步；双条件同时命中需定义计数归属。
- B6：git 分支走 `mtimeOf`（`:55-60` 含 try）且对 D/R 消失文件记 `deleted: true`（`:82-90`）；另有 5 处裸 `statSync`（`:249/:319/:333/:346/:360`）。
- B8：同类日期加减共 13 处（第二轮补入 `harvest.mjs:45-47`），补 `loops-rotate.mjs:84`、`capture.mjs:169`、`tidy.mjs:264/265/588`、`recall.mjs:269/270`、`pending.mjs:161/225`。
- B11：锁文件由 `isStale`→`pidAlive` 判死，强杀后下次抢锁即可接管（`lock.mjs:59`、`io.mjs:117-119`）；`LOCK_STALE_MS=120s` 只约束残留 `.lock.gate` 门闩目录（`lock.mjs:153/167`）。
- A2：单槽字段在 `memory.mjs:189-209`，落盘在 `noteVer`（`:249-317`，写盘 `:310`，`boots`/`bootEntries` `:291-309`）；`boot.mjs:63` 仅注释。
- A3：导出 892 个（声明 794 + 再导出），其中 197 个仅本文件内、48 个仅自测、44 个被入口引用（含 8 个亦被自测引用）；原「约 245」未扣自测引用。
- A4：废弃标记正则共三处（`search.mjs:516`、`markdown.mjs:300`、`reflect-read-extra.mjs:497`）；单点放 `markdown.mjs`（两边 G117 白名单都已含 `markdown`）；`looseFingerprint` 用 `/g` replace（`:499`），须用工厂/`stripDeprecatedTags` 保持多标记剥离。
- O-01/A4 文档：`SKILL.md` 7,985B、`SKILL.en.md` 8,023B，上限 8KB（`groups-m.mjs:98`、`groups-n.mjs:114`）；「何时触发」表落 `references/command-reference.md`，`SKILL.md` 只留极短指针/压缩；回显改字会撞 `groups-ay:50/66/88` 等逐字锚定。
- O-02：`package.json` `files` 在 `:12-38`；`deliverable.mjs` `DEV_ONLY_PREFIXES` 在 `:27-44`。
- O-04：`ui.mjs` 403 行（原 404 为 12-13 旧快照）。
- O-05：`args.mjs` 四表范围 `:12-85`（含 `BATCH_SWITCHES` `:76-85`）；`CMD_SWITCHES` 是浅覆盖（`:74`）；`specUsage` 仅 focus/log（`usage.mjs:165-166`）。
- 范围段 `base.mjs` 扇入改为 76 个 lib 文件（原 73 漏了双引号 import 3 处）。
- 删除 O-03 与基线中的「分桶百分比」（36%/30%/18%/17% 口径未定义、无法复核）；O-03 改用可核对数字（12 宿主、各文件行数）。
- 安全审计 P1 / 90 分为对话内报告、未落文件，已在头部标注。

**未复核 / 保留**

- 全量 `npm test` 与 `npm run check` 未跑（静态审查）；O-03 成本判断、安全审计分数属对话记录。
- 阶段三在 A1 撤销后只剩 A4 → A3，无阻塞项残留。

**第二轮事实复核（2026-12-22，逐条复核后回写）**

- B8：计数由「10 处」更正为 **13 处**（原清单实列 12 处 + 补 `harvest.mjs:45-47` 的 `memFileInWindow` 本地零点窗口判断）；同步更新清单、阶段二与风险段。
- B4：行号更正 `tidy.mjs:349-350` → `348-349`（风险段 `349` → `348`）；触发条件收窄为 `lg.failed > 0 && !lg.merged`（`merged` 为成功删除数，同轮有成功删除时 `merged` 为真仍会刷新）。
- B1：触发条件补「且 `removed` 非空」（`removed` 为空在 `:295-298` 先抛 `userError`，到不了 `warn`），并同步验收注记。
- A3：`44` 的口径更正为「被入口脚本引用（36 个仅入口 + 8 个入口与自测同引）」，正文、基线、补记三处一致。
- A4：`cli-spec.mjs:5` → `cli-spec.mjs:4`（「usage 自动跟随」措辞所在行）。
- B3：`--stale-ok` 的补拒清单展开为 eval、dismiss/undismiss/list-dismissed、learn/unlearn/list-learned、cold、assert（`--global --stale-ok` 由 `--global` 分支补拒 stale-ok 覆盖）。
- B5：改动面补记汇总行 `search.mjs:740` 与 `references/command-reference.md:169`（原已记 `:750-755`、groups 断言与 `:128`）。
- 复核通过项：B1/B2/B3/B5/B6/B7/B9/B10/B11/A2/A4 行号、A1 撤销前提、导出 892/603/197/48/44/0、基线 100 文件/22,565 行与 78/24,163、`group(` 253、扇入与表计数、SKILL 体积、锚定组均与源码一致；仍未复跑 `npm run check` / `npm test`。
