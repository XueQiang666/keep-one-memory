# 第七轮代码审查整改排期 R7（2026-11-28）

- 来源：2026-11-28 全仓代码审查（两轴并行只读子代理逐条回源核实 + 全量自测基线 + 五轮历史审计对账）；审查结论见当日 `.keep-memory/log/2026-11-28.md`。
- 范围：只登记本轮确认的 6 个中危（P2）与 12 个低危（P3）问题、1 个待验测试红灯；不重开 R5/R6/K-D 已收口项。
- 状态：**批一随 0.0.94 收口（R7-T01→1c9ecf1，R7-01→874d318，R7-02→ee86029+44c4839，R7-03→08479a8，R7-08→29b2166，R7-14→920f7eb）；批二随 0.0.95 收口（R7-04→5bdd8f7，R7-16→5faf899，R7-05→5b36764，R7-06→2d30c4e）；批三随 0.0.96 收口（R7-07→b540aa2，R7-09→934ad43，R7-10→b583ec2，R7-11→ff0b973，R7-12→b543e4f，R7-13→de54d2b+f7a137a，R7-15→83ec565，R7-17→837809f，R7-18→a1d40c1）——R7 排期卡 19 张卡全部 resolved，无遗留。**
- 优先级口径（沿用本轮审查报告）：P2 = 下一批必修；P3 = 顺手修 / 随批搭车。本轮整体较前五轮降一级——审查未发现高危（P0）项。
- 编号：生产缺陷 `R7-01`–`R7-18`；测试待验 `R7-T01`。
- 发布形态：本卡位于 `.scratch/r7-review-remediation/spec.md`；开工拆 tickets 时写入同目录 `issues/`，不引入外部 issue tracker。

## 一、结论与基线

前六轮整改后的存量水位：写路径与并发健康度良好（门闩+sentinel 接管+隔离重命名的锁实现闭环、原子写单点收敛、两层事务有快照回滚）；依赖图零循环、分层清晰；远程攻击面（HTTP API、GitHub Action）防护到位。本轮 18 项全部为中危或低危，最高水位集中在“外围半写窗口、长驻进程锁自愈、脱敏正则”三处真实缺口，其余为可维护性债。

| 验证 | 结果 | 说明 |
|---|---|---|
| `npm test`（并行，审查子代理同机负载下） | 3644 / 1 | 唯一红灯 G157 `R5-16 病态标题线性完成`（计时断言 2399ms > 2000ms，重试仍红） |
| `npm run test:serial` | 未复跑 | R7-T01 静机复跑定性后再补 |
| 审查覆盖面 | `kom.mjs` + `lib/` 40 模块深读，console/hooks/lock/host-write/batch 全量通读 | 所有发现均带真实行号；两项独立信源交叉命中 R7-01 |

## 二、切片总览与依赖

| 卡号 | 标题 | 优先级 | 阻塞于 |
|---|---|---|---|
| R7-T01 | `R5-16` 静机复跑定性 | P2 | 无 |
| R7-01 | `pending.writeRecord` 收敛到原子写单点 | P2 | 无 |
| R7-02 | 锁释放静默失败显式报账与 console 自愈 | P2 | 无 |
| R7-03 | `harvest` 脱敏正则扩展 | P2 | 无 |
| R7-04 | `hooks.mjs` 拆分（妙手 / TOML 先出） | P2 | 无 |
| R7-05 | reflect 检测器共享一次解析快照 | P2 | 无 |
| R7-06 | 自测源码 grep 断言改行为断言 | P2 | 无 |
| R7-07 | `tomlDropBlocks` 全文空白重写收敛为局部 | P3 | 无 |
| R7-08 | `readHookInput` 加 stdin 长度上限 | P3 | 无 |
| R7-09 | DSH `configPath` 落点校验对齐妙手口径 | P3 | 无 |
| R7-10 | 宿主备份中断的孤儿目录清理 | P3 | 无 |
| R7-11 | batch 回滚快照纳入全局 run 登记中心 | P3 | 无 |
| R7-12 | `lockForCommand` 锁 handle 生命周期 | P3 | 无 |
| R7-13 | lifecycle 扫描量口径统一 | P3 | 无 |
| R7-14 | console 令牌常量时间比较 | P3 | 无 |
| R7-15 | `editors.json` 自定义 `file` 落点收口 | P3 | 无 |
| R7-16 | 编辑器注册双表合并 | P3 | R7-04 |
| R7-17 | 错误处理口径收敛（`fail()` 出库层） | P3 | 无 |
| R7-18 | 原语收敛：`samePath` / env 读取 / 死代码清除 | P3 | 无 |

推荐执行顺序：

```text
R7-T01 静机复跑（立即，独立于批次）

批一（P2 快修 + 一行级安全搭车，预计半天内）：
R7-01 pending 原子写 ──┐
R7-02 lock 释放报账 ───┼─> 独立可并行，各自提交
R7-03 harvest 正则 ────┘
搭车：R7-08（stdin 上限）、R7-14（常量时间比较）

批二（P2 架构）：
R7-04 hooks 拆分 ──> R7-16 双表合并（注册表是拆分产物）
R7-05 reflect 共享解析（与 R7-04 无依赖，可并行）
R7-06 grep 断言改行为断言（随 R7-04/R7-05 回归一并落）

批三（P3 清债）：R7-07、R7-09、R7-10、R7-11、R7-12、R7-13、R7-15、R7-17、R7-18
注：R7-07 / R7-09 触碰 hooks.mjs，排在 R7-04 之后随新模块落位，避免同文件二次改。
```

## 三、缺陷修复卡

### R7-T01 · `R5-16` 静机复跑定性

- 优先级：P2；阻塞于：无；`Status: resolved`（1c9ecf1：静机三跑组 157 全绿判环境负载，阈值 5000ms 并注明定标口径）
- 证据：`scripts/selftests/groups-z.mjs:726`，计时断言 `elapsed < 2000 && units.length === 1`；并行负载下实测 2399ms / 2888ms，重试仍红。
- 修复方向：静机（无并行负载）`npm run test:serial` 连续 3 次。全绿 → 判环境负载，给该断言加负载豁免或放宽阈值并注明机器口径；仍红 → 转 R7 新卡（解析性能回归，沿 R5-16 原验收重查）。

### R7-01 · `pending.writeRecord` 收敛到原子写单点

- 优先级：P2；阻塞于：无；`Status: resolved`（874d318：writeRecord 走 writeText，`atomic-mid` 强杀用例证明 rename 前被杀目标保持上一版完整）
- 证据：`scripts/lib/pending.mjs:201` 直接 `fs.writeFileSync`，绕过 base 层“临时文件+rename”原子通道（其余 22 处导入方均走 `writeText` / jsonl 原语）。SessionEnd 场景进程被强杀（恰是该钩子常态）留半截 JSON，`readJson` 按 null 丢弃后整场收尾证据丢失、判定退化为 unknown——与 pending 头部“散场证据单点”设计目标相悖。两路独立审查交叉命中。
- 修复方向：`writeRecord` 改走 base 原子写单点，行为与 EPERM 重试口径随单点自动获得。
- 验收：写入期间并发轮询读取全部可 parse（无半截 JSON 窗口）；强杀模拟复用组 124 半状态夹具口径；现有 pending 用例全绿。

### R7-02 · 锁释放静默失败显式报账与 console 自愈

- 优先级：P2；阻塞于：无；`Status: resolved`（ee86029 + 44c4839：release 报账失败句柄保留，抢锁侧按 releaseFailed 自愈复用；初版认领过宽劫持 R08 再入拒绝契约，已修正并由组 28 四场景守护）
- 证据：`scripts/lib/lock.mjs:138-148` `makeHandle.release()` 门闩连续 100 次 EEXIST（约 200ms）或非 EEXIST 错误时静默 return：不删锁、不上报、不置 released。一次性 CLI 进程死后可自愈（isStale 走 pidAlive），但 kom console 长驻：`applyConsolePlans`（console.mjs:286-308）一次 release 失败后被自己的活 PID 持续挡死，直到重启服务。杀软 / 索引器短暂占住门闩即可触发。
- 修复方向：release 失败路径显式报账（返回失败原因，调用方上屏）；console 的 apply 失败后提供重试口（下一次 apply 先尝试接管/清理自身残留门闩），不要求一次成功。
- 验收：预占门闩目录模拟占用，release 返回显式失败而非静默；console-probe 夹具下 apply 失败后再次 apply 能恢复成功；现有锁组全绿。

### R7-03 · `harvest` 脱敏正则扩展

- 优先级：P2；阻塞于：无；`Status: resolved`（08479a8：lookaround 口径 + Bearer/AKIA 规则，组 28 单元表与全链路采集正负样本）
- 证据：`scripts/lib/harvest.mjs:52-57` 凭据正则因 `_` 是词字符、`\b` 断言失效，`MY_API_TOKEN`、`AWS_SECRET` 等下划线连接名整行漏检；不覆盖 `Bearer`、`AKIA` 前缀与通用高熵串。未脱敏行明文落盘 `local/harvest/` 采集区（该区正是供 agent 提炼的素材）。缓解已有：local/ 不入 git、文件头不可信警告、私钥块与 git 提交过同一 `redactLines`。
- 修复方向：正则改为下划线感知的键名匹配（`(?<![A-Za-z0-9])(?:api[_-]?key|apikey|token|passwd|password|secret)(?![A-Za-z0-9])` 口径自定，允许键名前后缀），补 `Bearer`/`AKIA` 模式；高熵串检测谨慎添加（先红线样本表驱动评估误报率，误报高则只上键名与前缀两类）。
- 验收：表驱动红线样本（下划线名、Bearer、AKIA、`aws_secret_access_key` 等）全部命中脱敏；既有合法样本（普通赋值、URL 无凭据）不误报；私钥块与 git 提交路径回归不变。

### R7-04 · `hooks.mjs` 拆分（妙手 / TOML 先出）

- 优先级：P2；阻塞于：无；`Status: resolved`（5bdd8f7：952→591 行，妙手打包器 hooks-miaoshou.mjs + TOML 解析器 hooks-toml.mjs 纯移动零行为变化，hook 全宿主组 296/0）
- 证据：`scripts/lib/hooks.mjs` 952 行五种职责同文件：HOOK_TARGETS 注册表（:27-45）、JSON 宿主协议、内嵌 TOML 迷你解析器（:495-577）、DSH YAML 迷你解析器（:128-195）、妙手扩展打包器（:197-467 约 270 行自成一体）与 CLI。任何宿主协议变更都在同一文件制造 Divergent Change。
- 修复方向：第一步只拆两块边界最清晰的：妙手打包器、TOML 迷你解析器，各自成模块；HOOK_TARGETS 与 DSH 的进一步拆分留给 R7-16 与后续，不一次拆到位。
- 验收：纯重构零行为变化——现有 hooks 相关全量组回归绿（Kimi / DSH / 妙手 / CLI 安装卸载各宿主路径）；`npm run check` 全绿；`kom doctor` 宿主清单输出不变。

### R7-05 · reflect 检测器共享一次解析快照

- 优先级：P2；阻塞于：无；`Status: resolved`（5b36764：buildReflectSnapshot 四检测器共享，夹具 A/B 逐字节一致，reflect/lifecycle/ui 组 214/0）
- 证据：reflect-project 调度的 6 个检测器各自 `readText` 同一批文件，单次 reflect 同文件重复解析 5-7 遍；“读文件→split→fenceStates→itemBlocks”样板在每个检测器重复一份（Duplicated Code），scan 桶只累计数不共享解析结果。
- 修复方向：解析一次构建共享快照（文件文本 → fenceStates / itemBlocks / 行号索引），各检测器消费快照；读侧“只读无锁”边界不变（仍走 reflect-read 口径）。
- 验收：同输入下 reflect 报告输出与拆分前逐字节一致（夹具对比）；现有 groups-e 守护与 reflect 组全绿；扫描量计数与 R7-13 口径合并核验。

### R7-06 · 自测源码 grep 断言改行为断言

- 优先级：P2；阻塞于：无；`Status: resolved`（2d30c4e：C1 四条安全 grep 删除改探针行为断言 bindLoopback/injectiveFields；F2-a 注释 grep 删除；P7/B21/F2-c 注记守卫钉——groups-x 保留的源码断言全部属于守卫组例外；u/w/b 的同型 grep 不在本卡验收范围，随 P3 批次清理）
- 证据：源码正则断言蔓延约 30 处（groups-x 17 处，u/w/b 各 4-6 处），如 groups-x.mjs:459 用 `/listen\(port, '127\.0\.0\.1'/`、`/randomBytes\(24\)/` 断言 console.mjs 源码文本——摆设式通过（换写法即漏检）且重构即误报，安全性质靠 grep 而非行为验证。守卫组（B21 / groups-e 只读层表）是有意架构钉，不在清理范围。
- 修复方向：逐条判定：可行为化的改真行为断言（console 安全三条改 console-probe 真起 server 验 401 / Host 拒绝 / 绑定地址；randomBytes 改长度与唯一性断言），确属“防回归钉”的迁入守卫组并注明，两不属的删除。
- 验收：groups-x 源码 grep 断言清零（守卫组例外）；console 安全行为由真实 server 夹具覆盖；全量组绿。

### R7-07 · `tomlDropBlocks` 全文空白重写收敛为局部

- 优先级：P3；阻塞于：无（随 R7-04 之后落位，改动落新 TOML 模块）；待转 ready
- 证据：`scripts/lib/hooks.mjs:568` 对全文做 `\n{3,}→\n\n`、`^\n+`、`\s+$` 三处全局重写，违反同函数“绝不过滤/重排用户原有格式”自订契约。Kimi Code 用户 config.toml 与 kom 无关的空行排版在每次 hook install/uninstall 时被顺手改掉（仅空白级，不丢语义）。
- 修复方向：空白压缩只作用于本次删除块周边；块外原文逐字保留。
- 验收：含非常规空行排版的夹具 uninstall 后，块外字节不变、块内删除正常；现有 Kimi 组回归绿。

### R7-08 · `readHookInput` 加 stdin 长度上限

- 优先级：P3；阻塞于：无；`Status: resolved`（29b2166：分段读取 1 MiB 上限 fail-open，组 110 超大 payload 用例）
- 证据：`scripts/lib/base.mjs:236` 对 stdin 无长度上限 `readFileSync(0)`，boot/capture 以宿主钩子身份常驻；畸形/超大 payload 可打爆钩子进程内存（boot 侧 fail-open，不影响宿主主进程）。
- 修复方向：设合理上限（对齐现网 hook payload 量级并留余量），超限读截断并按现有 fail-open 口径报账。
- 验收：超大 stdin 用例下钩子进程正常退出不 OOM；正常 payload 用例回归绿。

### R7-09 · DSH `configPath` 落点校验对齐妙手口径

- 优先级：P3；阻塞于：无（随 R7-04 之后落位）；待转 ready
- 证据：`scripts/lib/hooks.mjs:191-194` DSH 的 cordis.patch.yml `configPath` 只校验绝对路径，不校验落在 DSH profile 内，kom-hooks.json 可被配置指到任意路径；妙手分支（:412-419）已有越界检查，同类场景两处口径不一致。配置文件归用户所有，属信任边界收口而非漏洞。
- 修复方向：DSH 侧补与妙手同口径的落点校验，越界拒绝并中文报账。
- 验收：configPath 指向 profile 外时拒收；profile 内正常路径回归绿；与妙手口径行为一致。

### R7-10 · 宿主备份中断的孤儿目录清理

- 优先级：P3；阻塞于：无；待转 ready
- 证据：`scripts/lib/host-write.mjs:48-95` `createHostBackup` 中途抛错（悬空符号链接 :64、备份盘写失败）时已建目录不清理、manifest（:94）未落盘，且该阶段在 applyHostChanges 的 try（:155）之外，错误信息不带备份路径。孤儿备份目录累积、回滚审计链断裂。
- 修复方向：备份创建纳入事务 try；中断时清理半成品目录或落最小 manifest 标记半成品；错误信息带备份路径。
- 验收：注入备份中途失败（模拟符号链接/写失败）后 `local/` 无无 manifest 孤儿目录；错误信息含备份路径；现有宿主事务组回归绿。

### R7-11 · batch 回滚快照纳入全局 run 登记中心

- 优先级：P3；阻塞于：无；待转 ready
- 证据：`scripts/lib/batch.mjs:232-251` `batchTransition` 回滚快照含 `.kom-writer.json`，但 action 内 `setFocus`（loops.mjs:159）触发的 `writeRunEntry`（memory.mjs:273-288）全局 run 登记不在快照范围。事务回滚后“跨 worktree 在场”信号残留最长 10 分钟，`parallelSessionSuspected` 可能据已回滚数据误报并行（仅提示级）。
- 修复方向：run 登记写入纳入 batchTransition 快照与回滚；或回滚时按 run 登记做反向补偿（取实现最小者）。
- 验收：构造回滚用例，回滚后 parallelSessionSuspected 不再报已回滚写入；现有 batch 事务组回归绿。

### R7-12 · `lockForCommand` 锁 handle 生命周期

- 优先级：P3；阻塞于：无；待转 ready
- 证据：`scripts/lib/config.mjs:375`（同类 registry.mjs:27、prefs.mjs:181）锁 handle 被丢弃，只靠进程退出钩子释放。当前一次性 CLI 无害；但均为导出库函数——被 console/ui 长驻进程复用时锁持有至进程退出，同键写命令全部误报 busy。
- 修复方向：导出库函数口径统一：handle 返回给调用方并由入口统一释放，或函数内显式 try/finally 释放（取与现有调用点改动最小者）。
- 验收：三个调用点在一次性 CLI 行为不变；新增库层用例证明同一进程内两次串行调用不再误报 busy。

### R7-13 · lifecycle 扫描量口径统一

- 优先级：P3；阻塞于：无；待转 ready
- 证据：`scripts/lib/lifecycle.mjs:110` 返回 `files: LIFECYCLE_SCAN_FILES.length`（常量 5），与 `enumerateEntries` 实扫计数（只计存在文件，:63）两口径并存；reflect 报告与 cmdCold 扫描量行（:123/152/201）用常量，记忆层文件缺失时虚报（展示失真不误判）。
- 修复方向：统一为实扫计数单点，R7-05 快照顺路承载。
- 验收：删任一记忆层文件后 reflect / cmdCold 报告的扫描量与实际读取数一致；既有报告格式用例回归绿。

### R7-14 · console 令牌常量时间比较

- 优先级：P3；阻塞于：无；`Status: resolved`（920f7eb：timingSafeEqual 长度先短路，探针 wrongToken401 经组 135 泛化断言）
- 证据：`scripts/lib/console.mjs:380` `req.headers['x-kom-token'] !== token` 非常量时间比较。已有 127.0.0.1 绑定（:439）、Host 白名单（:312-315）、CSP nonce、单用户本地模型四层兜底，实际可利用性极低；属一行级加固。
- 修复方向：换 `timingSafeEqual`（长度不等先短路），保持 401 行为不变。
- 验收：对/错令牌响应时间差在噪声内（行为断言放宽为功能等价：对令牌 200、错令牌 401）；console 组回归绿。

### R7-15 · `editors.json` 自定义 `file` 落点收口

- 优先级：P3；阻塞于：无；待转 ready
- 证据：`scripts/lib/wire.mjs:90-101` 自定义编辑器条目 `file` 接受任意绝对路径，wire/console 会向该路径写指针块或生成变更计划。需攻击者已能写 KOM_HOME（即已是本机用户）才可触发，属信任边界未收口；写入仍走 applyHostChanges 备份。妙手已有落点检查先例（R7-09 同口径）。
- 修复方向：自定义条目落点加显式确认或范围校验（允许用户明示的任意路径，但计划页/变更预演必须高亮“目标在 KOM_HOME 与已登记编辑器目录之外”），取实现最小者。
- 验收：越界目标的变更预演带越界高亮标记；登记内编辑器回归不变。

### R7-16 · 编辑器注册双表合并

- 优先级：P3；阻塞于：R7-04（已解除）；`Status: resolved`（5faf899：EDITOR_REGISTRY 行上声明 hook 关联单点，editorHookLinkProblem 双向核验加载期报错，console 派生消费声明，samePath 删一份）
- 证据：EDITOR_REGISTRY（base.mjs:63-94）与 HOOK_TARGETS（hooks.mjs:27-45）两张平行表靠 dir 字符串与 name 对齐，console.mjs:42-47 又按路径三次匹配。新增可装钩子的宿主必须同时改两表，漏改不报错（Shotgun Surgery 面）。
- 修复方向：以 R7-04 拆分后的注册表为单一事实源合并两表，派生方（base / console 匹配）改为消费注册表；漏改场景从“静默错配”变“启动即报错”。
- 验收：注册表单点增删一个宿主，两处派生行为同步变化；双表错配注入用例启动即报错；全量组回归绿。

### R7-17 · 错误处理口径收敛（`fail()` 出库层）

- 优先级：P3；阻塞于：无；待转 ready
- 证据：base.mjs:141-146 自订“库层一律抛分级错误、退出收敛到入口”，kom.mjs:221-235 收口实现良好；但 bench（11 处）/scale（11）/bloat（6）/init（6）/loops（5）/args（6）/boot/harvest 仍有约 40 处 `fail()`（process.exit）残留在库层，doctor/wire/hooks 另用 process.exitCode 通道——三种风格并存。
- 修复方向：库层 `fail()` 逐处换分级错误（沿用 `userError` 口径），入口统一收口；`process.exitCode` 通道仅保留在确有“软失败仍要继续”语义的 doctor/wire 路径并注明。
- 验收：库层 grep `process.exit` 清零（入口与明示软失败路径除外）；错误信息与退出码用例回归绿。

### R7-18 · 原语收敛：`samePath` / env 读取 / 死代码清除

- 优先级：P3；阻塞于：无；待转 ready
- 证据：`samePath`（盘符大小写归一）三份副本（project.mjs:64、console.mjs:35、install.mjs:22）；env 读取散布 8 个模块（KOM_HOME 三处、KOM_DEBUG 两处、KOM_BENCH/BLOAT/SCALE_KEEP 同型三胞胎）；死代码 4 处全仓无调用（grep 验证）：hooks.mjs:598-600 installToml/uninstallToml、:647-662 saveSettings、install.mjs:141-146 applySkillUnlink。
- 修复方向：`samePath` 收敛到 base 单点；env 读取收敛到 config 层单点原语；死代码删除（Speculative Generality）。
- 验收：三份 `samePath` 归一后全量组绿；死代码删除后 `npm run check` 与全量组绿；env 单点后 grep 读取点收敛。

## 四、超出范围

- 不重开 R5/R6/K-D 已收口项；不处理 `.scratch/ui-redesign/` 控制台视觉稿（等用户确认后另立卡）。
- HOOK_TARGETS 与 DSH 解析器从 hooks.mjs 的进一步拆分、命令注册表单点化（新命令 4 处改动）、CSP `style-src 'unsafe-inline'` 收紧：本轮登记为观察项，不在 18 卡内。
- 高熵串脱敏若样本评估误报率过高，本卡只落键名与前缀两类，高熵检测另行立项。

## 五、补充说明

- 测试缝（自主拍板，沿用户“取舍自行落文档”口径）：全部沿用现有 selftest harness 缝（spawn 子进程 + 沙箱工程夹具 + console-probe），不新增缝；R7-04/R7-05 为纯重构，守护 = 全量组回归 + 输出字节级对照。
- 提交纪律：批一各卡独立提交；R7-04 拆分单独提交先行，R7-16 随后；每卡提交信息带卡号。
- 审查报告全文（含每项成因与影响叙述、排查无问题清单）见会话记录；本卡只保留修复必需的最小证据集。
