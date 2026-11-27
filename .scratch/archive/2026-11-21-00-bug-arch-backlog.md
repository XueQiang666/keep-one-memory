# 代码 bug 与架构缺陷修复排期（2026-11-21 第四轮审计）

- 来源：`research/kom-bug-arch-audit_final.md`（第四轮独立审计，HEAD a6b1c22 / 0.0.65）
- 状态：批一（0.0.66）、批三（0.0.67）、批四（0.0.68）、批五（0.0.69）、批二（0.0.70）与批六（0.0.81）已落地；批六于 2026-11-25 完成
- 卡数：6 批 20 卡（批一 4 + 批二 3 + 批三 4 + 批四 4 + 批五 2 + 批六 3；F2 按模块拆 3 张子卡；批六随本轮审计修复交付）
- 编号沿用审计报告 F/B/E/G/R 前缀；每卡带验收标准与负向探针要求
- 依赖：ARCH-1 ① 须在 F1/F4 合入后启用（先红后绿，批次一已合入）；ARCH-2 以 B45 卡为前置（批次一已落地）
- 修复纪律：按项目约定自动升 patch、五处版本同改同一次提交（package.json / SKILL.md / SKILL.en.md / CHANGELOG 首节 / docs/quality/history.jsonl）；多笔批量修复整批修完统一跑一次全量 gate；每笔针对性验证（目标单测红→绿）
- 批一交付证据（0.0.66，2026-11-21）：`npm test` 3027 通过 / 0 失败（基线 3005，新增 22 条断言，集中在组 32 与组 82）；`npm run check` 89/89；质量闸 `docs/quality/history.jsonl` 记 0.0.66（task 3/3 · canary 1/1 · neg 1/1，检索主路径未动故分数与 0.0.65 一致）
- 批三交付证据（0.0.67，2026-11-21）：定向组 71/117/124/126 共 87 断言全绿（新增 E1/E2 源码守卫与四进程并发夹具、G1 非 git 写者登记、B10 目录占位负向探针、依赖白名单登记 engine→lock / hits→lock）；全量 `npm test` 3043 通过 / 0 失败（基线 3027，新增 16 条）；`npm run check` 89/89；质量闸记 0.0.67（task 3/3 · canary 1/1 · neg 1/1）。G50 体积闸：G1 断言初放 groups-f.mjs 顶出 60KB（61.7KB），已迁为独立组 129（`scripts/selftests/groups-x.mjs`），groups-f.mjs 回落 59.9KB
- 批四交付证据（0.0.68，2026-11-21）：定向组 50/56/80/101/130 共 137 断言全绿（首跑 2 红系断言设计问题——零提案交代清单里也含规则 id，判“是否出提案”改用提案块头正则 `^## 提案 \d+ · IMP-XXX：`）；全量 `npm test` 3063 通过 / 0 失败（基线 3043，新增 20 条）；`npm run check` 89/89；质量闸记 0.0.68（task 3/3 · canary 1/1 · neg 1/1）。F3 手工实证：150000 档 EXIT=0 / 1.2s（hits=150000）、1000000 档 EXIT=0 / 6.7s（判词“MEMVER 写 361ms > 300ms”），故保留 `MAX_SIZE=1000000`、150000 固化为回归档。B79 用例另起组 130（groups-f.mjs 59.9KB 已贴 G50 的 60KB 红线，不再加行）
- 批五交付证据（0.0.69，2026-11-21）：定向组 35/110/131 共 99 断言全绿（新增组 131：B42 交付物判定 + 完整拷贝 doctor 干净 / 抽掉 config.defaults.json 即报差异；B21 underTmp 与护栏只在 base.mjs 定义的源码守卫、三入口引用、hook install 拒写且真实配置零改动、沙箱两边 tmp 不误拦）；全量 `npm test` 3078 通过 / 0 失败（基线 3063，新增 15 条）；`npm run check` 89/89；质量闸记 0.0.69（task 3/3 · canary 1/1 · neg 1/1）
- 批二交付证据（0.0.70，2026-11-21）：定向组 132/133/134 共 26 断言全绿（组 132 F2-a 三类标记与处置口径；组 133 F2-b 坏 config 降级注入落首行、修好即消、未知参数/值非法不降级；组 134 F2-c 入口三路分流守卫 + 13 模块迁移守卫 + 坏 config 下 search 退出 0、用户输入/环境类退出 1 文案不变）；全量 `npm test` 3127 通过 / 0 失败（基线 3078，新增约 49 条）；`npm run check` 89/89；质量闸记 0.0.70（task 3/3 · canary 1/1 · neg 1/1）。`scripts/lib/*.mjs` 剩余 `fail(` 全为入口与用户输入类（args 5 / config 24 / scale 11 / bloat 6 / batch 31 / reflect 29 / bench 11 / loops 5 / prefs 6 / init 6 / harvest 1 / base 3），已登记豁免，未一刀切
- 批六交付证据（0.0.81，2026-11-25）：R1 日志枚举后 stat 失败先红后绿；ARCH-1 四族表驱动守卫与变异探针、ARCH-2 完整 search id 往返及旧解析器红灯均已落组 143–145。首轮审查发现非零采集写死、完整 id 被测试剥前缀，补红后修复；最终全量自测 3355 通过 / 0 失败，`npm run check` 100/100，质量闸 3/3 · 1/1 · 1/1。全量顺带修复无项目沙箱下回执读取把空对象当项目导致的控制台 `/api/state` 500。

## 批一：数据完整性与判定同源（P1/P2，建议优先）✅ 0.0.66 落地

- [x] F1 trimDailyLog 补围栏守卫
  - 改动：`scripts/lib/tidy.mjs` trimDailyLog（L279-321）引入 fenceStates，围栏内行不参与 itemBlocks 枚举（与 tidyLoops L126 同款）
  - 验收：>16KB 日志含围栏夹具，tidy 后围栏内示例行不被转存、主文件围栏完整；负向探针：同夹具修复前转出 N 条、修复后转出 N-1 条（围栏行不再计入）
  - 回归：自测新增组（日志裁剪围栏感知），既有 tidy 组不红
  - 落地（0.0.66）：`sectionBounds`/`itemBlocks`（`scripts/lib/markdown.mjs:28-49`）增可选 `fenced` 参数——围栏内伪 `##` 不再截短分区、伪条目不再起点；`trimDailyLog` 每轮重算 `fenceStates` 后传入，`blockMovesWhole`（tidy.mjs:275-281）挡住跨块围栏。组 32 夹具改为 7 条 ×3000B 真完成（总 ~21.4KB）+ 围栏示例（含伪 `## 结论`）：修复前“完成”分区只转出 1 条且围栏内 `##` 截短分区后停摆，修复后转出 2 条；断言示例行留棒、``` 成对=2、归档含真完成 1/2 不含示例、瘦身后 ≤16KB、结论分区保留。
- [x] F4 trimLoopsBudget 补围栏守卫
  - 改动：`scripts/lib/tidy.mjs` trimLoopsBudget（L454-546）内每个 itemBlocks 调用点（L490 主循环、L509 scene 分区）都须有 fenceStates（函数级，不是单点补丁）
  - 验收：“下一步”超 8KB 且围栏在转存区夹具，围栏内行不被拆走、归档含完整围栏；负向探针同 F1
  - 回归：既有棒硬预算组不红
  - 落地（0.0.66）：`trimLoopsBudget` 函数级取 `const fenced = fenceStates(lines)`（tidy.mjs:470），传 nextSec/sceneSec、`### 调试现场` 子分区扫描加 `!fenced[i]`、next 与 scene 两处 `itemBlocks` 均传 fenced，移动循环与 scene 过滤都过 `blockMovesWhole`。组 32 夹具：4 条 ×3000B“下一步”条目（甲/乙/丙/丁），围栏示例块夹在乙与丙之间——修复前按块边界转走 3 条并拆散围栏，修复后转 2 条、围栏示例整块留棒、归档含丙丁且无示例、主文件 ``` 成对=2。
- [x] B77 setFocus 完成态只认 checkbox
  - 改动：`scripts/lib/loops.mjs:82` 与 `scripts/lib/loops.mjs:102` 的完成态判定统一走 doneState(t) 单点：只认 DONE_CHECKBOX_RE（`scripts/lib/markdown.mjs:18` `/^(?:-|\d+\.)\s*\[x\]/`），去掉 `t.includes('✅')`；如要保留 batch 水位行语义，则识别“→ 下一步”结构判未竟，不认正文任意 ✅
  - 验收：焦点 `- [ ] 批次甲：W1 ✅(0.1.0) → 下一步 W2 尚未开工` 换防后“W2 尚未开工”进“下一步”而非 log“完成”；纯完成态勾行（`- [x]`）仍转 log；连续换防两次不产生重复条目
  - 回归：batch done 水位接力组、反馈#9 完成态归档组、换防重复组不红
  - 落地（0.0.66）：新增 `doneState(line)` 单点（loops.mjs:43-48）只认 `- [x]`；setFocus 归档判定与 nextBodies 判重两处同用；`setFocus` 支持 `opts.done` 写 `- [x]`，`batchSubDone` 全完成水位行经 `focusWatermark(proj, text, { done: true })`（batch.mjs:201/349-353）勾成完成态，换防时按模板进当日 log。组 32 反馈#9 断言翻转：`- [ ]` 含 ✅ 的水位行进“下一步”、不写 log“完成”，第二次换防后 `/W9 ✅/g` 计数=1（不重复）；纯 `- [x]` 仍进 log。
- [x] B45 lifecycle/ui 对 decisions 用 ADR 解析
  - 改动：`scripts/lib/lifecycle.mjs:62` 的 `searchUnits(md)` 对 decisions.md 传 `{ adr: true }`（或按 `scripts/lib/search.mjs:376` 双解析：先 ADR 再条目）；`scripts/lib/ui.mjs:83` fileHealth 的条目计数改用同一解析口径，避免一条决策被计成多行
  - 验收：`kom search` 输出的 decisions id 能被 `kom reflect --cold` 读回，不报“未命中”；`kom ui` fileHealth 的 decisions 条目数不虚高（单条决策计 1）；search 与 --cold 两侧 fp 有交集
  - 回归：lifecycle 冷判定组、ui 体检组不红
  - 依赖：ARCH-2 的往返断言以本卡为前置
  - 落地（0.0.66）：`enumerateEntries`（lifecycle.mjs:64）改 `searchUnits(md, { adr: f === 'decisions.md' })`，ui.mjs fileHealth 走同一枚举自动同源。组 82 新增 ②-b：两条 ADR 夹具冷计数=2，`kom search` 取 `decisions.md:<fp>` 后 `kom reflect --cold` 退出 0 且含“不冷：展示账最近”不含“未命中”，`kom ui` 的 decisions 条目数=4（标题+引言+2 节，旧口径按行 7）。

## 批二：错误处理架构（P1，拆 3 张子卡）✅ 0.0.70 落地

- [x] F2-a 错误分级表与库层抛错原语
  - 改动：定义三类错误——用户输入（参数/配置值非法）、环境读失败（文件缺失/坏 JSON/权限）、内部不变量（状态机违约）；`scripts/lib/base.mjs` 复用 komRead/komWrite 标记模式（base.mjs:102-103/158-159），新增“可降级”标记（如 komDegradable）；`fail` 保留但仅限入口与用户输入类；分级表写进 `references/` 或模块头注
  - 验收：单测覆盖三类各一例（用户输入→入口 exit 1 中文；环境读失败→抛带标记错误、调用方可降级；不变量→抛错且不被静默吞）
  - 风险：本卡只立原语与表，不迁移调用点（迁移在 F2-b/F2-c）
  - 回归：错误收口契约组
  - 落地（0.0.70）：`scripts/lib/base.mjs` 新增 `ERR` 分级常量、`errorOf(cls, msg, opts)`、`userError` / `envError` / `invariantError` / `isDegradable` 导出，`fail` 注释改“只给入口与用户输入类用”；分级表写进 base.mjs 模块头注。自测组 132 三类各一例 + 未知命令 `kom nosuchcmd-xyz` 退出 1（入口口径未变）。
- [x] F2-b config 读取链迁移与 boot/recall 降级
  - 改动：`scripts/lib/config.mjs:70-78/94-114`（config.defaults.json 与项目 config.json）坏 JSON/缺失改抛带标记错误，不再直接 fail；`scripts/lib/boot.mjs:64-72` 与 `autoTidyAtRecall` 接住并降级；降级提示写入注入文本的 `#` 注释行（recall）与 additionalContext 首行（boot），不依赖 stderr（stderr 是否可见不可控）
  - 验收：坏 config.json 下 `kom recall` 退出 0，输出 PROJECT 清单 + MEMVER + 一行降级提示；`kom boot --format=json` stdout 含 additionalContext 且首行为提示；`kom config set` 坏配置仍退出 1 给中文原因
  - 回归：错误收口契约组、boot 组
  - 依赖：F2-a
  - 落地（0.0.70）：`config.mjs` 缺默认值/坏 JSON/缺 params 改 `throw envError`（不可降级，降级即静默用魔法值）；项目 config.json 坏 JSON/非对象改 `throw envError(..., { degradable: true })`，未知参数/跨项目参数改 `throw userError`；`cfgInt/cfgNum/cfgList` 及未声明参数改 `throw invariantError`；新增降级账本 `degradeLedger`（按 memDir 分槽、修好即清账）。`recall.mjs` 头部注释前先探降级并打 `# 降级提示` 首行；`boot.mjs` catch 按 `isDegradable` 分流降级/失败文案。自测组 133 覆盖降级注入、修好消失、未知参数/值非法不降级。
- [x] F2-c 其余模块迁移与入口收口
  - 改动：`search`/`args`/`scale` 等按分级表逐模块迁移（全 lib/ 199 处 `fail(` 中除入口与用户输入类外改抛）；`scripts/kom.mjs` 入口统一 catch：komRead/komWrite→现有中文文案，可降级→降级，未知→exit 1
  - 验收：`kom search` 在坏 config 下仍可用；写命令坏配置退出 1；全量自测
  - 风险：逐模块核对调用方是否依赖 exit 语义；允许清单登记豁免，禁一刀切
  - 回归：全量自测（错误收口契约组重点）
  - 落地（0.0.70）：库层非用户输入类 `fail(` 全部改抛——env 类（读失败/缺前置）迁移 memory/project/registry/ui/wire/lock/loops/reflect/bench/batch 读盘等，invariant 类（状态机/指纹对账）迁移 memory/batch/tidy/install，用户输入类（参数/用法）迁移 search/capture/hooks 并改 `throw userError`；`scripts/kom.mjs` 入口 catch 按 `isDegradable`→`# 降级：` 退出 0、带标记→原中文文案退出 1、未标记→`执行失败：` 兜底。保留的 `fail(` 全为入口与用户输入类（args/config/batch/reflect/scale/bloat/bench 参数与用法），登记豁免，未一刀切。自测组 134 含入口分流守卫 + 库层迁移守卫 + 坏 config 下 search 退出 0、用户输入/环境类退出 1 文案不变。

## 批三：并发与登记纪律（P2）✅ 0.0.67 落地

- [x] E1 recordEngineUse 套 withBestEffortLock
  - 改动：`scripts/lib/engine.mjs` recordEngineUse 的读-改-写整体进 `withBestEffortLock(proj.memDir, 'engine')`（与 metrics.mjs:22 同款）；抢不到返回 false（本轮不记，不覆盖丢行）
  - 验收：组 124 源码守卫断言锁包住 readForRewrite→writeText；四进程并发 search 夹具断言账本每行合法 JSON、同日同因仍去重 1 行
  - 落地（0.0.67）：锁 + 返回值改 `=== true`（抢锁失败 → false，与“没写”同一语义）
- [x] E2 recordHits 套 withBestEffortLock 或补契约
  - 改动：`scripts/lib/hits.mjs` 写盘段进 `withBestEffortLock(proj.memDir, 'hits')`（holdsLock 可重入，cmdLog 已持锁直接执行）；跳写时返回 `recorded: 0` 而非假报
  - 验收：组 124 源码守卫；cmdLog 路径行为不变（既有命中记账组全绿）
  - 落地（0.0.67）：解析仍无锁（纯计算），只有读-改-写进锁
- [x] G1 batch new/add/residue 补 markWriter
  - 改动：`scripts/lib/batch.mjs` batchSubNew / batchSubAdd / batchSubResidue（--clear 与记残留两分支）各补 `markWriter(proj, 'batch', 'memory')`
  - 验收：非 git 项目 batch new 后 status 出收尾提醒；写者登记 kind=memory
  - 落地（0.0.67）：组 71 新增非 git 夹具——new 后 `.kom-writer.json` kind=memory/cmd=batch、status 报断链；删掉登记再跑 add / residue 必须各自重建
  - 回归：batch 流转组、wrapup 组不红（全量自测）
- [x] B10 cmdSearch 观测落盘拆分 try
  - 改动：`scripts/lib/search.mjs` cmdSearch 末尾改 `observe(label, fn)` 四本账各自独立 try（metrics / presented / engine / misses）；catch 内仅 `KOM_DEBUG=1` 写一行 stderr（`debugObsFail`），默认静默（保持“附赠信号不阻塞检索”哲学）
  - 验收：metrics.jsonl 不可读时零命中 search 仍落 misses.jsonl；负向探针：目录占位 metrics 夹具
  - 落地（0.0.67）：组 126 ①-b 负向探针——`local/reflect/metrics.jsonl` 目录占位时零命中仍起账、默认 stderr 静默、KOM_DEBUG=1 才留痕（旧实现被同一个 try 吃掉，不起账）
  - 回归：P1 起账组（组 126）不红

## 批四：度量与提案工具（P2）✅ 0.0.68 落地

- [x] F3 重排实现去 spread + 压测档位跑通
  - 改动：`scripts/lib/search.mjs:447` hits.splice 改循环 push（或 `hits.length = 0` 后 push）；`search.mjs:501/588` `Math.max(...hits.map)` 改 reduce；`scripts/lib/scale.mjs:38` MAX_SIZE 与实测栈上限对齐，或保留 1000000 但把 150000 固化为回归档
  - 验收：`kom bench --scale 150000 --rounds 1 --json` 退出 0 输出合法 JSON；命中数=条目数。档位语义：150000 是实证爆栈档（越过 V8 spread 实参上限），不要求跑满 MAX_SIZE=1000000
  - 证据：`research/kom-bug-arch-audit_evidence.json` 第 9/10 条
  - 落地（0.0.68）：重排改 `hits.length = 0` + 两轮 `for…push`，两处 `Math.max(...hits.map)` 改 `reduce`；实测 150000 档 EXIT=0 / 1.2s（hits=150000）、1000000 档 EXIT=0 / 6.7s（判词“MEMVER 写 361ms > 300ms”），故保留 `MAX_SIZE=1000000`，150000 固化为回归档（组 101 三条源码守卫 + 独立沙箱探针）
  - 回归：检索排序组（组 14/43/79）不红（重排结果逐字一致）
- [x] B33 ruleTuningUnmeasured 增 eval 时序检查
  - 改动：`scripts/lib/improve.mjs:137-148` 与 `improve.mjs:229` 两处统一 `metricsRows.some(r => r.cmd==='eval' && r.ts > last.ts)`（tuning 行与 metrics 行均带 ts，`base.mjs:200-202` nowStamp 字典序可比）；证据串改可复核
  - 验收：config set → eval → improve 不再出 IMP-TUNING-UNMEASURED；仅有早于调参的 eval 行时仍出提案；零提案分支措辞与主路径一致
  - 落地（0.0.68）：规则改 `if (last.ts && ev.metricsRows.some(r => r.cmd === 'eval' && r.ts > last.ts)) return [];`，证据/验收串带 `ts >`；零提案段同口径输出“其后已有/无 eval 行”。组 80 补正向（仅有调参前 eval 行仍出提案）、负向（补调参后 eval 行后不再出块）、零提案分支措辞三断言
- [x] B32 ruleLearned 改用 sources 字段
  - 改动：`scripts/lib/improve.mjs:110` `(r.projects||[])` 改 `r.sources.map(s=>s.name)`
  - 验收：两项目判噪后 improve 证据行含两个项目名；字段名一致性断言
  - 落地（0.0.68）：证据串改 `${(r.sources || []).map(s => s.name).join('、')}`；组 80 ⑦ 写 `local/reflect/dismiss-export.json` 双项目同词夹具，断言证据行同含 proj-alpha/proj-beta 且无 undefined
- [x] B79 danglingTarget 排除自身行
  - 改动：`scripts/lib/timeliness.mjs:39-46` 日期型判定排除当前行（或查“除本行外是否还有该日期”）
  - 验收：指向不存在日期的 `[已过期]` 条目被报悬空；指向真实存在日期的不报
  - 回归：全局时效组不红
  - 落地（0.0.68）：`danglingTarget(target, allText, selfLine = '')`，日期分支 `count(allText) - count(selfLine) <= 0`；新增组 130（不存在日期报、只在本行出现报、他行真实存在不误报、悬空计数 3 条），组 56 原夹具不动

## 批五：部署护栏（P2）✅ 0.0.69 落地

- [x] B42 doctor 清单增 config.defaults.json
  - 改动：`scripts/lib/doctor.mjs:125` DELIVERABLE_FILE_RE 增 `config\.defaults\.json`
  - 验收：拷贝安装点缺/改 config.defaults.json 时 doctor 报差异；isDeliverable('config.defaults.json')===true
  - 回归：doctor manifest 组不红
  - 落地（0.0.69）：`DELIVERABLE_FILE_RE = /^(?:SKILL\.md|config\.defaults\.json|scripts\/.+\.mjs|references\/.+\.md|templates\/.+)$/`，注释记明“运行时默认配置，拷贝点缺/改必须报差异”。组 131：`isDeliverable('config.defaults.json')===true` 且 docs/README/CHANGELOG 仍 false；沙箱 `fs.cpSync(KOM_DIR_FOR_TEST, copyDir)` 后 doctor 退出 0，抽掉拷贝里的 config.defaults.json → doctor 退出 1 且点名该文件。既有组 545-577（完整拷贝干净、删 docs/README 仍 0）不受影响。
- [x] B21 hooks 加临时目录护栏
  - 改动：`scripts/lib/hooks.mjs` cmdHook install/uninstall 入口加 assertEditorWriteSafe；underTmp 抽到 `scripts/lib/base.mjs` 单点，wire/install/hooks 共用（消除 wire.mjs:32-45 与 install.mjs:31-48 两份内联）
  - 验收：KOM_HOME 在 tmpdir 而 TOOLS_HOME 真实时 hook install 拒写（--force 越线）；沙箱自测两边都 tmpdir 不受影响；`grep underTmp` 只在 base.mjs 定义、其余为引用
  - 回归：hook 安装组（组 110 等）不红
  - 落地（0.0.69）：`scripts/lib/base.mjs` 新增单点 `underTmp(p)`（realpath 归一再 `path.relative(os.tmpdir(), p)`，边界目录算不在 tmp）与 `assertEditorWriteSafe(args, cmd, opts = {})`（opts 支持 subject/head/why/out/verb，默认 KOM_HOME 口径；`--force` 越线；fail 文案给 `unset KOM_HOME` 与 `kom <cmd> --force` 两条出路）。wire.mjs 删本地护栏、install.mjs 删本地 underTmp 并改传 `{ subject: SKILL_DIR, head: '技能本体在临时目录', why: '临时目录被清理后链接会变成死链', out: '确认要建：kom install --link --force', verb: '拒建链接' }`、hooks.mjs install/uninstall 分支首句各加一次。组 131 守卫三条（两函数定义只 base.mjs、wire/install/hooks 均引用）+ 行为两条（真实 homedir 时 `kom hook install --target=workbuddy` 退出 1、含拒写/unset KOM_HOME/--force、`~/.workbuddy/settings.json` 零改动；沙箱两边 tmp 时不误拦且配置内落 `kom.mjs`）。

## 批六：P3 与架构守卫（建议随批落地）✅ 0.0.81 落地

- [x] R1 recall 裸 statSync 改 sizeOf
  - 改动：`scripts/lib/recall.mjs:251` 复用 L250 已算出的 sizeOf 结果（连 stat 都省），或最小改法包 try
  - 验收：日志文件枚举后被删时 recall 不崩（降级跳过该篇）
  - 落地（0.0.81）：日志枚举后先安全 `statSync`，失败输出“日志读取失败”并 `continue`，不进入 `LOG` 清单；同一大小同时用于展示账与上限判断，去掉重复 stat。组 143 子进程注入枚举后删文件，旧实现退出 1，新实现退出 0 且明确跳过。
- [x] ARCH-1 表驱动源码守卫（跨发现归纳，防同族再漏）
  - 改动：selftests 架构组增全称断言：① tidy.mjs 每个 itemBlocks 调用所在函数含 fenceStates（函数级，覆盖 trimDailyLog:291 与 trimLoopsBudget:490/509）；② lib/ 每个追加 local/ 账本的 writeText 函数含 withBestEffortLock/holdsLock；③ 写真实编辑器配置入口含 assertEditorWriteSafe，且 underTmp 只在 base.mjs 定义；④ decisions.md 的 searchUnits 消费点传 adr 或双解析
  - 验收：守卫自身非零采集（防守卫 0 采集，Q2-03 同款）；故意去掉一处守卫即红
  - 依赖：① 须在 F1/F4 合入后启用（先红后绿，否则红绿倒挂）
  - 落地（0.0.81）：新增组 144，四族统一走“实际采集数 > 0 / 当前源码无问题 / 内存变异后必红”。账本族首跑真实发现 `appendTuning` 无函数级锁，已补 `holdsLock` 检查与可重入抢锁；RT-5 的 `observeLedgerWrite` 作为统一包装被认可，但 wrapper 自身必须含 `withBestEffortLock`。函数采集覆盖顶层声明与顶层箭头函数。
- [x] ARCH-2 往返一致性断言
  - 改动：selftests 增“search 输出的 id 必须能被 reflect --cold 与 hit: 读回”断言（decisions ADR 条目）
  - 验收：B45 修复后该断言绿；修复前红
  - 依赖：B45 卡
  - 落地（0.0.81）：新增组 145，直接回传 search 完整 id（含 `.keep-memory/` 前缀）给 `reflect --cold` 与 `hit:`；`cmdCold` 按项目记忆目录前缀归一化文件列。旧 ADR 解析器副本复现 5 条失败；完整 id 探针复现 cold 2 条失败，修复后 7 条全绿；ADR 内容变化后的旧指纹仍被 hit 拒绝且不污染账本。

## 不纳入本轮范围

- 真实多机/云盘并发形态的进一步加固（沿用既有 F-03/F-22 已修结论，本轮未复现新问题）
- TOML 手写配置兼容面（多行字符串/注释内表头）——当前生成器只写单行字符串，风险仅限手写配置，待真实样本再议
- selftests 24 组逐行复审（约 12k 行）——本轮抽查 + 实证差集已定位盲区，全量复审另起卡
- ARCH-1 上线后仍未覆盖的断言族（如 tidy 其他裁剪路径）以“源码守卫缺口表”另立卡跟踪，不在本轮扩表
