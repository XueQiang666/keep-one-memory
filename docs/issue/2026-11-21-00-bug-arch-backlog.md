# 代码 bug 与架构缺陷修复排期（2026-11-21 第四轮审计）

- 来源：`research/kom-bug-arch-audit_final.md`（第四轮独立审计，HEAD a6b1c22 / 0.0.65）
- 状态：待排期（本轮只审不改）
- 编号沿用审计报告 F/B/E/G/R 前缀；每卡带验收标准与负向探针要求
- 修复纪律：按项目约定自动升 patch、三处版本同改同一次提交；多笔批量修复整批修完统一跑一次全量 gate；每笔针对性验证（目标单测红→绿）

## 批一：数据完整性（P1，建议优先）

- [ ] F1 trimDailyLog 补围栏守卫
  - 改动：`scripts/lib/tidy.mjs` trimDailyLog（L279-321）引入 fenceStates，围栏内行不参与 itemBlocks 枚举（与 tidyLoops L126 同款）
  - 验收：>16KB 日志含围栏夹具，tidy 后围栏内示例行不被转存、主文件围栏完整；负向探针：同夹具修复前转出 N 条、修复后转出 N-1 条（围栏行不再计入）
  - 回归：自测新增组（日志裁剪围栏感知），既有 tidy 组不红
- [ ] F4 trimLoopsBudget 补围栏守卫
  - 改动：`scripts/lib/tidy.mjs` trimLoopsBudget（L454-546）itemBlocks 消费点查 fenceStates
  - 验收：「下一步」超 8KB 且围栏在转存区夹具，围栏内行不被拆走、归档含完整围栏；负向探针同 F1
  - 回归：既有棒硬预算组不红
- [ ] B77 setFocus 完成态只认 checkbox
  - 改动：`scripts/lib/loops.mjs:82` 去掉 `|| t.includes('✅')`，或识别 batch 水位行“→ 下一步”结构判未竟
  - 验收：焦点 `- [ ] 批次甲：W1 ✅(0.1.0) → 下一步 W2 尚未开工` 换防后“W2 尚未开工”进「下一步」而非 log「完成」；纯完成态勾行（- [x]）仍转 log
  - 回归：batch done 水位接力组、反馈#9 完成态归档组不红

## 批二：错误处理架构（P1）

- [ ] F2 库层错误改抛异常，process.exit 收口入口
  - 改动：`scripts/lib/base.mjs` fail 保留但仅供入口；lib/ 各模块（config/search/args/scale 等）的 fail 调用改抛带 komWrite/komRead 标记的错误；`scripts/kom.mjs` 入口 catch 统一 fail→exit；boot.mjs / autoTidyAtRecall 的 catch 真正降级
  - 验收：坏 config.json 下 `kom recall` 仍输出 PROJECT 清单 + MEMVER（降级提示一行）；`kom boot --format=json` stdout 含 additionalContext（兜底文案）；写命令坏配置仍退出 1 给中文原因
  - 风险：改动面广（lib/ 多处 fail），需逐模块核对调用方是否依赖 exit 语义；建议拆子卡按模块推进
  - 回归：全量自测（错误收口契约组重点核对）

## 批三：并发与登记纪律（P2）

- [ ] E1 recordEngineUse 套 withBestEffortLock
  - 改动：`scripts/lib/engine.mjs:21-28` 套 withBestEffortLock（与 metrics.mjs:22 同款）
  - 验收：源码守卫断言 recordEngineUse 含 withBestEffortLock；并发 search 触发扩展不丢行（双进程夹具）
- [ ] E2 recordHits 套 withBestEffortLock 或补契约
  - 改动：`scripts/lib/hits.mjs:102-108` 套 withBestEffortLock（holdsLock 可重入，cmdLog 已持锁时直接执行）
  - 验收：源码守卫；cmdLog 路径行为不变
- [ ] G1 batch new/add/residue 补 markWriter
  - 改动：`scripts/lib/batch.mjs` batchSubNew/Add/Residue 补 markWriter(proj, 'batch', 'memory')
  - 验收：非 git 项目 batch new 后 status 出收尾提醒；写者登记 kind=memory
  - 回归：batch 流转组、wrapup 组不红
- [ ] B10 cmdSearch 观测落盘拆分 try
  - 改动：`scripts/lib/search.mjs:577-602` 四账本各自独立 try/catch（或 recordMiss 提前）；catch 留一行 stderr
  - 验收：metrics.jsonl 不可读时零命中 search 仍落 misses.jsonl；负向探针：目录占位 metrics 夹具
  - 回归：P1 起账组（组 126）不红

## 批四：度量与提案工具（P2）

- [ ] F3 重排实现去 spread + 压测档位跑通
  - 改动：`scripts/lib/search.mjs:447` hits.splice 改循环 push（或 hits.length=0 后 push）；L501/588 Math.max(...hits.map) 改 reduce；可选降 scale.mjs MAX_SIZE 到 spread 安全值
  - 验收：`kom bench --scale 150000 --rounds 1 --json` 退出 0 输出合法 JSON；命中数=条目数
  - 回归：检索排序组（组 14/43/79）不红（重排结果逐字一致）
- [ ] B33 ruleTuningUnmeasured 增 eval 检查
  - 改动：`scripts/lib/improve.mjs:137-148` 增 metricsRows 是否有 ts>last.ts 的 eval 行检查；证据串改可复核
  - 验收：config set → eval → improve 不再出 IMP-TUNING-UNMEASURED；未 eval 时仍出
- [ ] B32 ruleLearned 改用 sources 字段
  - 改动：`scripts/lib/improve.mjs:110` `(r.projects||[])` 改 `r.sources.map(s=>s.name)`
  - 验收：两项目判噪后 improve 证据行含两个项目名；字段名一致性断言
- [ ] B79 danglingTarget 排除自身行
  - 改动：`scripts/lib/timeliness.mjs:39-46` 日期型判定排除当前行（或查“除本行外是否还有该日期”）
  - 验收：指向不存在日期的 [已过期] 条目被报悬空；指向真实存在日期的不报
  - 回归：全局时效组不红

## 批五：部署护栏（P2）

- [ ] B42 doctor 清单增 config.defaults.json
  - 改动：`scripts/lib/doctor.mjs:125` DELIVERABLE_FILE_RE 增 `config\.defaults\.json`
  - 验收：拷贝安装点缺/改 config.defaults.json 时 doctor 报差异；isDeliverable('config.defaults.json')===true
  - 回归：doctor manifest 组不红
- [ ] B21 hooks 加临时目录护栏
  - 改动：`scripts/lib/hooks.mjs` cmdHook install/uninstall 入口加 assertEditorWriteSafe；underTmp 逻辑收敛 base.mjs 单点（wire/install/hooks 共用）
  - 验收：KOM_HOME 在 tmpdir 而 TOOLS_HOME 真实时 hook install 拒写（--force 越线）；沙箱自测两边都 tmpdir 不受影响
  - 回归：hook 安装组（组 110 等）不红

## 批六：P3 与架构守卫（建议随批落地）

- [ ] R1 recall 裸 statSync 改 sizeOf
  - 改动：`scripts/lib/recall.mjs:251` 改 sizeOf(l) 或包 try
  - 验收：日志文件枚举后被删时 recall 不崩（降级跳过该篇）
- [ ] ARCH-1 表驱动源码守卫（跨发现归纳，防同族再漏）
  - 改动：selftests 架构组增全称断言：① tidy.mjs 每个 itemBlocks 调用所在函数含 fenceStates；② lib/ 每个追加 local/ 账本的 writeText 函数含 withBestEffortLock/holdsLock；③ 写真实编辑器配置入口含 assertEditorWriteSafe；④ decisions.md 的 searchUnits 消费点传 adr 或双解析
  - 验收：守卫自身非零采集（防守卫 0 采集，Q2-03 同款）；故意去掉一处守卫即红
- [ ] ARCH-2 往返一致性断言
  - 改动：selftests 增“search 输出的 id 必须能被 reflect --cold 与 hit: 读回”断言（decisions ADR 条目）
  - 验收：B45 修复后该断言绿；修复前红

## 不纳入本轮范围

- 真实多机/云盘并发形态的进一步加固（沿用既有 F-03/F-22 已修结论，本轮未复现新问题）
- TOML 手写配置兼容面（多行字符串/注释内表头）——当前生成器只写单行字符串，风险仅限手写配置，待真实样本再议
- selftests 24 组逐行复审（约 12k 行）——本轮抽查 + 实证差集已定位盲区，全量复审另起卡