# Dim02 · 错误处理与降级边界

Route: C · 证据：源码行号 + 沙箱实证（kom-audit3 / kom-audit-x）

## Current state

仓库的错误处理哲学是 fail-loud：入口 `kom.mjs:354-395` 用 try/catch 统一收口，写失败给中文原因（komWrite 标记），默认不吐英文堆栈。同时有两类“必须降级”的场景：开场入口（recall/boot，hook 失败不该阻断会话）与观测层（附赠信号，不阻塞主命令）。问题出在降级的实现机制与 fail-loud 的机制冲突。

## Key findings

### F2【P1·实测】库层 process.exit 击穿降级 catch：坏 config.json 让 recall/boot 整体失败

`base.mjs:64-67` 的 `fail()` 直接 `process.exit(1)`。`config.mjs:100` 的 `parseProjectConfig` 对坏 JSON 调 `fail()`；`cfg()` → `readOverrides()` → `parseProjectConfig()` 是 recall/status/tidy 等几乎所有命令的必经路径。[^f2-code]

`boot.mjs:64-72` 明确承诺 fail-open：“hook 失败不该阻断会话……留一行原因”。它用 try/catch 包 `cmdRecall`——但 `process.exit` 不是异常，catch 拦不住。

实证（沙箱 kom-audit3 / kom-audit-x）：项目 `.keep-memory/config.json` 写入 `{bad json` 后：
- `kom recall` 退出码 1，输出**无 PROJECT 清单、无 MEMVER、无 git 现场**——开场恢复通道整体丢失；
- `kom boot --format=json`（喂 stdin 事件）退出码 1，**stdout 长度 0**——宿主拿到空注入，连“boot 失败”的兜底文案都没有。

用户手改坏一个配置文件（或云盘同步落地半截 JSON），代价是整条记忆注入链断裂，且断裂方式静默（宿主不展示 hook stderr）。这与仓库自己的 Q1-05（“跳过必须区分是否已有前序步骤落盘”）、B-05（“不可读不能当空文件”）的谨慎程度不匹配。

同型暴露面：`args.mjs` 的 fail 在入口解析期（合理）；但 `search.mjs:469-480`、`config.mjs`、`scale.mjs` 等库层 fail 都在命令执行期，任何被 try/catch 包住的调用路径（boot、autoTidyAtRecall 的 catch、cmdLog 的反馈 catch）都会被击穿。`autoTidyAtRecall`（tidy.mjs:603-614）特意写了“瘦身写失败只降级为提示”的 catch——若瘦身路径中某个 cfg 读到坏 config，同样直接 exit。

### B10【P2·实测】cmdSearch 观测落盘共用一个 try：metrics 故障连带吞掉漏检账本与展示账

`search.mjs:577-602`：`appendMetric` / `recordPresented` / `recordEngineUse` / `recordMiss` 四个调用在**同一个** try 块里，catch 注释是“观测落盘是附赠信号，不阻塞检索”。[^b10-code]

但 `recordMiss`（P1 自动起账，0.0.63）不是普通附赠信号——它是“真实漏检 ≥20 例”判据的唯一机械来源（decisions.md 2026-11-21：旧零代码约定已被证伪）。`appendMetric` 内部 `readForRewrite` 对不可读文件抛 komRead（metrics.mjs:24），异常直接跳到 catch，后面的 `recordPresented` / `recordMiss` 全部不执行。

实证（沙箱 kom-audit-bugs）：项目 B 的 `metrics.jsonl` 被目录占位（不可读），跑零命中 search 后 `misses.jsonl` **不存在**；对照项目 A 正常落盘。即：一个观测账本的 I/O 故障，静默关掉了另一个决策判据的记账通道，且无任何告警（catch 为空）。

### R1【P3·代码级】recall 的日志注入上限检查用裸 statSync

`recall.mjs:251`：`const sz = fs.statSync(l).size;` 无 try。同文件 `sizeOf`（recall.mjs:203）有 try/catch。`recentLogs` 枚举与 stat 之间若文件被并发进程删除（另一会话的 tidy 月度合并会 `fs.rmSync` 日报，tidy.mjs:435），recall 抛 ENOENT 整体失败。同进程内 autoTidy 先于枚举跑，顺序有保证；跨进程窗口存在但概率低。[^r1-code]

## Stakeholders / affected systems

boot（全部已装 hook 的宿主）、recall、autoTidyAtRecall、cmdSearch 观测链、P1 漏检判据、status。

## History / context

F-23（appendLog 严格读取）、Q1-01/Q1-02（读失败不静默）都是“读侧健壮性”批的修复，方向是把静默失败变显式。F2 揭示的是另一面：显式失败的**实现机制**（process.exit）与降级承诺不兼容。boot.mjs 头注已经意识到 fail-open 的重要性（KOM_READ_ONLY 例外那段），但没意识到 catch 拦不住 exit。

## Tensions / failure modes

- fail-loud 用 process.exit 实现，在 CLI 单命令场景没问题；一旦命令被当作库函数复用（boot 包 recall、improve 包检测器、autoTidy 包 tidy），exit 就成了不可捕获的控制流。
- “附赠信号不阻塞主流程”的 catch 粒度太粗：一个 try 包四个独立账本，故障隔离为零。
- 空 catch（`catch { /* 观测落盘是附赠信号 */ }`）让 B10 这类连带失效完全不可见。

## Confidence

F2/B10 沙箱实测（high）；R1 代码级推断（medium，跨进程窗口未实测）。

[^f2-code]: File: scripts/lib/base.mjs, L64-67（fail→process.exit）；scripts/lib/config.mjs L100（parseProjectConfig 坏 JSON 调 fail）；scripts/lib/boot.mjs L64-72（fail-open catch）。
[^b10-code]: File: scripts/lib/search.mjs, L577-602（cmdSearch 观测落盘单一 try 块）。
[^r1-code]: File: scripts/lib/recall.mjs, L251 `const sz = fs.statSync(l).size;`；对照 L203 sizeOf 的 try/catch。