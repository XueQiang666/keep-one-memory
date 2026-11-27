# 代码评审缺陷修复卡（2026-11-18）

- 制定日期：2026-11-18
- 上游评审：2026-11-18 代码与架构评审（原件随 `research/` 按令删除；本档已内联可复跑证据与结论）
- 复审基线：HEAD `8d42f5b`（v0.0.48，master）；**行号为 2026-11-18 18:00 前后快照**，开工前先 `git log` 现读
- 复审方式：A1/A2 沙箱复现（AI 亲手跑）；A3/B1/B2/B4/C2 源码核对；C1 未复现（证据弱化）；审计账目逐条比对 git blame
- 状态：**批一至批六已落地**（0.0.49–0.0.54；组 112–122）；全部卡已收口
- 组号分配：**112–122**（当前最大 111）；小卡可按批合并注册位
- 单组验证命令（把 112 换成对应组号）：
  ```bash
  KOM_SELFTEST_GROUPS=112 KOM_SELFTEST_RESULT=.selftest-g112.json node scripts/selftest.mjs
  cat .selftest-g112.json
  ```

## 一、复审裁定摘要

原评审 9 条：**7 条确认、2 条需收紧、0 条伪证**；另新增 2 条（1 个实缺陷漏检 + 1 个审计账本矛盾）。

| 原条目 | 裁定 | 要点 |
|---|---|---|
| A1 焦点子串去重 | 机制成立，损害描述需收紧 | 已复现：子串情形无归档、无提示；但旧焦点文本仍作为新焦点子串留在文件里——丢的是「下一步」显式存档行，不是「内容凭空消失」 |
| A2 docs/memory 冷误报 | 成立（已复现） | search id=`docs/memory/conventions.md:…`、`hits.jsonl` 已记账，status 仍报 `.keep-memory/conventions.md` 冷 |
| A3 tmp 进 git status | 成立 | `.gitignore` 排除行四项、无 tmp 通配；tmp 不在 `local/` 下，必外露 |
| B1 分层守护不全 | 成立 | `improve.mjs:14-20`、`bench.mjs:19` 从 `reflect.mjs` 导入；组 e 只点名 recall/reflect-read |
| B2 O(n²) 无护栏 | 成立 | `cross.mjs:87`、`global-tidy.mjs:96` 双重循环无上限；量化数字来自原评审，本轮未复跑 |
| B3 usage 第三源 | 方向成立，定性不准 | 14KB/16KB/512KB/12 条在 `budget.*`；20 条/每文件 5 条/800/12000 是 `search.mjs` 导出常量。本项实为 **F-14 残留半项** |
| B4 batch 崩溃恢复 | 成立 | 快照确为 6 文件；无真 kill 注入自测 |
| C1 并行偶发崩溃 | 未复现，证据弱化 | 原档称「沙箱保留」，temp 下已无 `kom-selftest-*`；只能算一次观察 |
| C2 门闩/`openFile` | 成立 | `lock.mjs:57-63` 裸抛；`ui.mjs:354-361` `shell:true` 拼路径 |

规模计数修正：`node --check` **78/78**（已复跑）；selftest **2751/0**（与 0.0.48 交付跑一致）；`scripts/lib/` 实际 **51 个模块**、lib+入口 **11,907 行**（原报告「~60 模块 / 12.6k 行」是含 selftests 的宽口径）。

## 二、卡片总表

| ID | 优先级 | 标题 | 涉及文件（主） | 组号 | 依赖 |
|---|---|---|---|---|---|
| CR-1 | P2 | 换焦点去重改精确匹配 | `loops.mjs` | 112 | 无 |
| CR-2 | P2 | 冷记忆前缀收敛到 relPrefix | `hits.mjs` | 113 | 无 |
| CR-3 | P2 | tmp 忽略行 + doctor 排除清单（F-19） | `wire.mjs`、`doctor.mjs`、`.gitignore` | 114 | 无 |
| CR-4 | P2 | 门闩容错（F-20）+ 审计账本更正 | `lock.mjs`、`.scratch/archive/2026-11-15-00-deep-audit.md` | 115 | 无 |
| CR-5 | P2 | 散场取证按会话归属（新） | `memory.mjs`、`capture.mjs`、`boot.mjs` | 116 | 无 |
| CR-6 | P2 | 只读层守护升级为归属表（B1） | `reflect-read.mjs`、`improve.mjs`、`bench.mjs`、`groups-e.mjs` | 117 | CR-4（同改守护文件） |
| CR-7 | P2 | 跨项目聚类规模护栏（F-26 / B2） | `cross.mjs`、`global-tidy.mjs`、`selftests`、`config.defaults.json` | 118 | 组 78 计数同步 |
| CR-8 | P3 | usage 阈值接回单点（F-14 残留 / B3） | `kom.mjs` | 119 | 无 |
| CR-9 | P3 | `openFile` 去 shell 拼接（C2 后半） | `ui.mjs` | 120 | 无 |
| CR-10 | P3 | 真 kill 注入自测（B4） | `selftests`、（待拍板）测试缝 | 121 | 需拍板 |
| CR-11 | P3 | flaky 隔离与现场采集（C1） | `selftest.mjs` | 122 | 无 |

**串行理由**：CR-1/2/3 实现文件不相交，但都要改 `scripts/selftest.mjs` 导入块与新建组文件——按「共享热点文件即串行化信号」，按批串行；CR-4 与 CR-6 都会动 `groups-*.mjs`，顺序固定为 CR-4 → CR-6。

## 三、逐卡详情

### CR-1 · 换焦点去重改精确匹配

- 问题：`loops.mjs:86-88` 用 `lines.some(l => l.includes(old))` 判重；新焦点包含旧焦点为子串时，新焦点行已写入 `lines`，判重恒真，旧焦点的「接自焦点」存档行被跳过且无提示。
- 复现（2026-11-18，temp 沙箱）：焦点 `修复登录超时问题` → `kom focus "修复登录超时问题并补充单元测试"`，stdout 仅「✓ 已刷新」，`下一步` 无快照；对照 `重构支付模块` 则输出「旧焦点已挪进…」并有 `- （接自焦点 …）修复登录超时问题`。
- 修法：判重只对「下一步」分区内条目做**归一化后整条相等**比较（剥列表前缀/日期后缀，与 `setFocus` 归档剥法同尺），不扫全文件、不用子串；真重复时跳过并 `info` 一行原因，不静默。
- 验收：
  - [x] 子串情形：旧焦点快照进「下一步」，stdout 含「旧焦点已挪进」。
  - [x] 真重复情形（下一步已有同条）：不重复插入、不误删，并给出「已存在，跳过归档」提示。
  - [x] 不相关行含旧焦点子串（如「现场」分区）时，仍正常归档。
- 负向探针：把判重改回 `includes` → 子串断言必须红。

### CR-2 · 冷记忆前缀收敛到 relPrefix

- 问题：`hits.mjs:140` 硬编码 `.keep-memory/${f}`；`docs/memory` 布局下命中账 label 是 `docs/memory/…`，永远对不上；报告与判定用的是「错前缀」。
- 复现：`kom init --dir docs/memory` → 写入 >512B 带日期条目 → `kom search` 取 id `docs/memory/conventions.md:eb5bb9a525` → `kom log "... hit: <id>"` 后 `hits.jsonl` 记 `{"file":"docs/memory/conventions.md"}`；`kom status` 仍报冷且前缀为 `.keep-memory/`。
- 修法：与 `search.mjs:281` 同源——用 `path.relative(proj.root, proj.memDir)` 算 `relPrefix`（单点可提到 `project.mjs` 导出），`coldFiles` 用它拼 label；输出也显示真实前缀。判重集合同时保留裸文件名兼容旧账。
- 验收：
  - [x] `docs/memory` 布局：被 hit 的 conventions.md 不出现在冷记忆名单。
  - [x] `.keep-memory` 布局回归：原有冷记忆行为不变。
  - [x] 冷记忆名单前缀与实际布局一致（`docs/memory/…`）。
- 负向探针：把 `relPrefix` 改回硬编码 → docs/memory 断言必须红。

### CR-3 · tmp 忽略行 + doctor 排除清单（F-19）

- 问题：`base.mjs:102-109` 注释承诺 tmp「不会被 git 当改动」，但 `wire.mjs:296` 的 `ensureLocalIgnored` 只有四项。
- 修法：`entries` 增 tmp 通配（建议 `.*.tmp-*`，gitignore 无斜杠模式在任意层级生效；覆盖 `log/`、`batches/` 等同目录写点）；同步 doctor 的「应被忽略」清单与 manifest；本仓库根 `.gitignore`（自身记忆层）一并补。写入模板/文档中的排除清单同步。
- 验收：
  - [x] 已提交记忆层的沙箱仓库里放一个 `.open-loops.md.tmp-12345-1`，`git status --porcelain` 为空。
  - [x] `kom doctor` 不再把该文件报为未忽略/未跟踪：wire 与 doctor 共用 `localIgnoreEntries()`（清单单点）。
  - [x] `kom init` 新仓库生成的 `.gitignore` 含该通配。
- 负向探针：删掉通配行 → 沙箱 `git status` 断言必须红。

### CR-4 · 门闩容错（F-20）+ 审计账本更正

- 问题一（代码）：`lock.mjs:57-63` `finally { fs.rmdirSync(gate); }` 裸抛；EPERM/ENOTEMPTY 会穿出成通用「执行失败」，丢失 `lockBusyText` 中文原因。审计档批四声称「F-20 已修（withGate rmdir 容错）」，但 `git blame` 显示该函数自 `8c07201` 起未动、`8c62fbb` 的 lock 改动只追加了 `withBestEffortLock`。
- 问题二（账本）：`.scratch/archive/2026-11-15-00-deep-audit.md` 头行称「已修 20 项（F-01～F-18、F-20…）」，但批四清单不含 F-13；F-13 的冷判定自 `786ba5b` 起未动（同 CR-2）。F-14 只修了 `nextInjectItems`，usage 文本残留（转 CR-8）。
- 修法：`rmdirSync` 包 try/catch——容错码 `ENOENT`（已被清掉，等价成功）/`EPERM`/`EACCES`/`EBUSY`/`ENOTEMPTY`（占用）只向 stderr 打一行「门闩残留，需人工清理」，**残留期间保守拒写、不自愈**；白名单外错误照抛。审计档状态行改为**逐项可核对**：已修清单只列代码可证的项，F-13/F-14b/F-20 按实际状态与版本链到本档 CR-2/CR-8/CR-4。
- 验收：
  - [x] 门闩目录内含残留文件时释放不抛，命令正常收口并给出提示（组 115：action 内塞哨兵制造 ENOTEMPTY）。
  - [x] 审计档「已修」清单不再包含任何代码未动项：头行改逐项口径，F-13/F-20 误记已更正，F-14 拆分 F-14a/F-14b，遗留改为 F-14b/F-26。
- 负向探针：在 gate 目录塞哨兵文件后触发 release → 修复前断言红（抛错穿出），修复后绿。

### CR-5 · 散场取证按会话归属（新）

- 问题：`memory.mjs:186-187` 的 `bootTs` 是单槽，任何入口的开场都覆盖；`capture.mjs:178-189` 写出的 pending 证据无 host/来源/会话字段。多编辑器交错开场时，散场按**别人的起点**判「本场有没有动过记忆」，会静默不落证据，且不可归因。
- 实证（2026-11-18）：17:14 本 Qoder 会话开场覆盖了 16:31 的 WorkBuddy 开场；WorkBuddy 关闭时，当日写入（17:08 日志、17:10 提交）全被判在「开场前」→ 无证据落地；同时 `novel-selector` 的一次散场与一场新会话在 5 秒内交错，无法判定归属。
- 修法（需先拍板形态）：`readHookInput()`（`base.mjs:66-73`）已拿到完整 stdin JSON，`boot`/`capture` 只取了 `cwd`。方案 A（推荐）：`boot` 按 `session_id` 记最近 N 个开场（`boots: {sid: ts}`，上限 8），`capture` 用自己的 sid 取起点；无 sid 时退回现单槽行为。方案 B：仅记 `bootTs`+来源入口，跨入口不采信、退回保守（仍会丢证据）。方案 C：只在 pending 里补 `host`/`entry` 供人工归因，不改判定（治标）。
- 验收（方案 A）：
  - [x] 构造 A 开场 → B 开场 → 关 A：A 的散场用自己的起点，证据照落（组 116：A 写入早于 B 开场，A 关闭仍落 runs=1）。
  - [x] 关 B：用 B 的起点，互不串账；pending 含 `host` / `entry` / `session`（组 116：两场 sessionStart 各自相等，entry 可区分）。
  - [x] 无 `session_id` 的老宿主：行为与现在一致（保守回退 `bootTs`），并输出提示；`boots` 上限 8 条。
- 负向探针：去掉 sid 匹配 → 交叉会话断言必须红。

### CR-6 · 只读层守护升级为归属表（B1）

- 问题：`improve.mjs:14-20`、`bench.mjs:19` 仍从 `reflect.mjs`（导入 `lockForCommand`/`appendLog`/`touchActivity` 的写侧文件）取纯读函数；`groups-e.mjs:624-633` 只守 recall/reflect-read。
- 修法：分两步——①在 `groups-e` 建立**读侧模块清单 + 依赖白名单**（显式列出 recall/status/search/improve/bench/reflect-read 等，逐模块全量边校验，禁写侧边）；②把 improve/bench 用到的纯读函数搬进 `reflect-read.mjs`（或新建 `reflect-read-extra.mjs` 并登记白名单），`reflect.mjs` 保持 re-export 不破旧调用。不要求本轮拆 `reflect.mjs` 的 1234 行。
- 验收：
  - [x] 白名单外新增一条 import 即红（含「读侧模块 → reflect.mjs」）。
  - [x] 搬迁后 improve/bench 的全部既有断言绿；`npm run check` 绿。
  - [x] 守护报错信息点名「哪个模块、哪条边、属于哪一侧」。
- 负向探针：给 `bench.mjs` 加一条 `import { appendLog } from './loops.mjs'` → 断言必须红。

### CR-7 · 跨项目聚类规模护栏（F-26 / B2）

- 问题：`cross.mjs:87`、`global-tidy.mjs:96` 两两 Jaccard 无条目上限；scale 压测只测单项目，O(n²) 不在测量面，护栏阈值一直「等样本」。
- 修法：新增 **合成多项目登记册压测档**（与 `bench --scale` 同沙箱纪律，n=200/500/1000 三档，量 cross/global-tidy 两处）；加条目数上限（配置参数，超限显式降级并输出计数，不静默截断）。注意：新增 `config.defaults.json` 键会撞组 78「参数数量与已知面一致 = 38」，需同批更新计数与 label/why/scope。
- 验收：
  - [x] 压测档输出三档耗时，能判定 O(n²) 斜率。
  - [x] 超限时输出「已截断 N 条」并降级，退出码与提示可数。
  - [x] 组 78 与全量绿；阈值有「等真实样本再定值」的明确挂账。
- 负向探针：把上限调成 1 后跑夹具 → 必须出现降级提示且计数正确。

### CR-8 · usage 阈值接回单点（F-14 残留 / B3）

- 问题：`kom.mjs` usage 文本内嵌 14KB/16KB/512KB/12 条/20 条/每文件 5 条/800/12000；其中前四类来自 `config.defaults.json`（`budget.*`），后四类是 `search.mjs:23-32` 的导出常量。组 78 只扫 `cfg()` 与旧常量，不扫字符串模板。
- 修法：usage 改为模板插值——能读默认值的读默认值（kom.mjs 启动早期无项目上下文，用全局/默认值并注明「默认值，可被 config 覆盖」）；`search.mjs` 常量直接 import 插值。禁止再手写字面量。
- 验收：
  - [x] 改 `budget.loopsHardKB` 或 `SEARCH_MAX_SHOWN` 后，usage 文本随之变化。
  - [x] 新增断言：usage 中的阈值与来源单点一致（不一致即红）。
- 负向探针：把某处插值改回硬编码旧值 → 断言必须红。

### CR-9 · `openFile` 去 shell 拼接（C2 后半）

- 问题：`ui.mjs:354-361` `spawn(cmd,{ shell:true })` 拼 `start "" "${p}"`；p 为内部生成路径，风险极低，但属可消除的注入面。
- 修法：改参数数组调用——win32 `spawn('cmd', ['/c','start','', p])`、darwin `spawn('open',[p])`、linux `spawn('xdg-open',[p])`，不开 shell。
- 验收：
  - [x] 含空格/中文/引号的路径能正常打开（手工验证；Windows 至少覆盖空格与中文）。
  - [x] 代码中不再有 `shell: true` 拼接外部路径。
- 负向探针：无需自动红，代码扫描断言即可（禁 `shell: true` 出现在 ui.mjs）。

### CR-10 · 真 kill 注入自测（B4）

- 问题：`batchTransition` 是进程内异常回滚；真进程 kill 在两次写之间的半状态只靠 AF-2 检测+自愈，无注入自测；跨机器/云盘路径无端到端覆盖。
- 修法（需拍板）：是否接受一个**仅测试模式生效**的故障缝（如 `KOM_SELFTEST_FAULT=after-write:2`，生产环境不认）；接受则在 selftest 里注入 SIGKILL，验证下次 `batch start` 自愈；不接受则降级为文档化挂账。
- 验收（接受测试缝时）：
  - [x] 注入 kill 后留下可检测半状态；下一次 `batch start` 幂等补水位并给出提示。
  - [x] 故障缝在非测试环境无效果（断言）。
- 备注：本卡先拍板再开工；不给生产路径加隐形开关。

### CR-11 · flaky 隔离与现场采集（C1）

- 问题：并行首跑曾 553/3 后中断，复跑全绿；根因未定位，沙箱已不在，「全绿」信号可信度受损。
- 修法：失败组保留沙箱并把路径/组号/stdout 尾巴写入结果 JSON；对失败组自动重试一次，**重试通过必须标 `flaky:true` 并汇总编号**（不许静默绿）。
- 验收：
  - [x] 模拟一次性失败：整体退出码 0，但结果含 `flaky` 记录与现场路径。
  - [x] 连续失败不重试成绿（重试上限 1 次，仍失败即红）。
- 负向探针：重试逻辑被关掉 → 模拟 flake 必须红。

## 四、批次顺序

| 批次 | 卡片 | 说明 |
|---|---|---|
| 批一 | CR-1 / CR-2 / CR-3 | 三张同族「路径/文本隐式假设」，各几行；补三组回归夹具（子串焦点 / docs/memory / 已提交仓库 tmp） |
| 批二 | CR-4 | 锁容错 + 审计账本更正；与 CR-6 共享守护文件，先做 |
| 批三 | CR-5 | 取证归属；已有实测触发，建议紧随批二 |
| 批四 | CR-6 | 分层守护升级；先建白名单再搬函数，两步分开验收 |
| 批五 | CR-7 | 先补压测档，再定上限值 |
| 批六 | CR-8 / CR-9 / CR-11 / CR-10 | 杂项；CR-10 需先拍板测试缝 |

每批完成跑：`npm run check` + `npm test`（全量）+ 对应单组；升版本时 `npm run quality:record -- --force`（同分不追加，组 92 末行锁）。

## 五、审计账目更正（F-13 / F-14 / F-20）

| 条目 | 审计档声称 | 代码事实（git blame） | 处置 |
|---|---|---|---|
| F-13 冷记忆硬编码前缀 | 头行「已修 20 项（F-01～F-18…）」；批清单无 F-13 | `hits.mjs` 冷判定自 `786ba5b` 起未动 | CR-2 修码；审计档改「未修」 |
| F-14 大棒摘要条数 | 已修（`nextInjectItems` 单点） | 该项确已修；usage 文本阈值仍手写 | CR-8 补完另一半 |
| F-20 门闩 rmdir | 批四声称已修（容错） | `lock.mjs` `withGate` 自 `8c07201` 起未动 | CR-4 修码；审计档改「未修」 |

原则：审计档的「已修」只列**代码可证**的项；状态行与批次清单必须能逐项对上，禁止区间式概括（「F-01～F-18」）掩盖漏项。

## 六、不在本轮范围与重开条件

- 不拆 `reflect.mjs`（1234 行）；CR-6 只做归属表与函数搬迁。
- 不引入向量/索引；v0.0.48 维持字面检索（重开判据见 `docs/plan/2026-11-18-recall-quality-design.md` §二）。
- 跨机器/云盘端到端实测、真 kill 的 CI 常驻化：依赖 CR-10 拍板与设备条件，未触发不排。
- C1 根因定位：只在 CR-11 采集到现场后单开诊断卡。
- 原评审提到的「并行首跑 553/3」不复跑冒充结论；以 CR-11 的 flaky 记录为后续依据。

## 七、复审证据（可复跑）

1. 状态与计数：
   ```bash
   git rev-parse --short HEAD        # 8d42f5b
   node -e "console.log(require('./package.json').version)"  # 0.0.48
   npm run check                     # node --check：78 / 78 通过
   ```
2. A1 复现（temp 沙箱，KOM_HOME 注入）：焦点 `修复登录超时问题` → `kom focus "修复登录超时问题并补充单元测试"`，stdout 无「已挪进」、`下一步` 无 `接自焦点` 行；对照 `重构支付模块` 两者都有。
3. A2 复现（temp 沙箱）：`kom init --dir docs/memory` → 写入 >512B 带日期条目 → `kom search` 返回 `id：docs/memory/conventions.md:<fp>` → `kom log` 后 `docs/memory/local/reflect/hits.jsonl` 含 `{"file":"docs/memory/conventions.md"}` → `kom status` 仍报 `.keep-memory/conventions.md` 冷。
4. 账本比对：`git log -S ".keep-memory/\${f}" -- scripts/lib/hits.mjs`；`git blame -L 57,63 scripts/lib/lock.mjs`；`git show 8c62fbb -- scripts/lib/lock.mjs`。
5. 工作区注意：评审当时干净；当前 `.gitignore` 有两处未提交改动——`research/`（用户侧，本档合并后目录已删，忽略行保留与否待定）与 `.*.tmp-*`（本批 CR-3）。

## 八、批一落地补记（2026-11-18，0.0.49）

- 组号：112（CR-1）/ 113（CR-2）/ 114（CR-3）落在 `scripts/selftests/groups-t.mjs`，注册于 `scripts/selftest.mjs`。
- CR-1：`loops.lineBody()` 统一「剥列表/勾选/接自焦点前缀/日期」判重尺；判重只扫「下一步」分区。测试夹具发现一条前置纪律：手工改接力棒后必须重读指纹（`kom status`）再写，否则按并行写拒绝——已在夹具注释写明。
- CR-2：`memRelPrefix(proj)` 成为前缀单点（`project.mjs`），search / hits / lifecycle 三处改用；`hits.coldFiles` 输出前缀随布局变化。
- CR-3：`localIgnoreEntries(rel)` 为 wire 写入与 doctor 体检共用；根 `.gitignore`、README（中/英）、sync-guide 同步补了 `.*.tmp-*`。F-19 销账。
- 验证：组 112–114 共 20 断言全绿；`npm run check` 79/79；全量 2771 通过 / 0 失败（2184 次子进程，121.2s）。质量账已追加 v0.0.49（含本版改动说明）。
- 两轴评审收口（2026-11-18）：①「旧焦点已挪进」提示改为只列实际归档项，跳过项单独提示，不再冒充已归档；②「下一步」里完成态（`- [x]`/✅）不参与判重——完成条不能替代待归档的未竟焦点；③组 113 补「冷名单非空 + `docs/memory/` 正向前缀」断言，避免空转。
- manifest 说明：`dirManifest` 动态计算 `scripts/`、`references/`、`templates/`，CR-3 不涉及静态清单，卡面「连同 manifest」按实际不适用（不另造清单）。
- 升级提示：老项目 `.gitignore` 缺 `.*.tmp-*` 时 `kom doctor` 会报「缺 kom 排除行」并退出 1——跑一次 `kom init` 补行（重复 init 不覆盖已有文件）。

## 九、批二落地补记（2026-11-18，0.0.50）

- CR-4 代码：`lock.withGate` 的 `finally` 改为容错白名单（`ENOENT`/`EPERM`/`EACCES`/`EBUSY`/`ENOTEMPTY` 只向 **stderr** 打一行，其余错误照抛；stderr 是为避免污染 `--json` 命令的 stdout）；门闩残留时后续抢锁仍走「EEXIST → 保守拒写 + 提示人工清理」，**不自愈**。
- 测试缝：`withGate` 改为导出，供组 115 在 action 内写入哨兵制造「删不掉的门闩」；测试结束清理哨兵与锁文件。子进程注入 `KOM_HOME`/`KOM_TOOLS_HOME`，不触碰真实环境。
- 账本更正（与 §五 对应）：原审计头行「已修 20 项（F-01～F-18、F-20…）」改为逐项口径；F-13/F-20 为「标了已修、代码未动」的误记（blame 证据：`786ba5b` / `8c07201`）；F-14 拆成 F-14a（已修）与 F-14b（usage 文本，未修）；遗留清单更新为 F-14b / F-26。
- 验证：组 115 共 6 断言全绿；全量 2777 通过 / 0 失败（2184 次子进程，189.7s），check 79/79。质量账已追加 v0.0.50（含本版说明）。

## 十、批三落地补记（2026-11-18，0.0.51，方案 A）

- lastver：`boot` 带 `session_id` 时写 `boots: {sid: ts}`（上限 8，淘汰最旧）；`bootTs` 保留为单槽兼容，无 sid 时 capture 退回它。
- capture：按 stdin 的 `session_id` 配对开场；配对不到或宿主不给 sid 时回退并 `info` 提示。证据新增 `host` / `entry` / `session` 三字段。
- 入口名：安装器把 `capture --entry=<target>` 写进 SessionEnd 命令（放在 `--hook` 前，保持「以 --hook 结尾」的幂等特征）；**已装的旧钩子需重跑 `kom hook install` 才会带 entry**，未重装时记 `unknown`。session 配对不依赖重装，只要宿主在 stdin 里给 `session_id` 就生效。
- 参数层：`entry` 进 `VALUE_OPTIONS` 与 `capture` 适用表（`boot` 不接——它不落入口字段）；命令参考补 `--entry` 与归属字段说明。
- 测试：组 116 覆盖 A/B 交错、归属字段、无 sid 回退与提示、`unknown` 入口、手工 capture、boots 上限 8 条；夹具要点：记忆层与当日日志先入库，否则 capture 的「今日证据」判据会先短路。
- 评审收口：同一 session 再次 boot（/clear、resume）按「重新开场」覆盖起点（语义如此，文档写明）；`session_id` 统一清洗并限长 128；手工 `capture --entry` 会落 `host`/`entry`（不再静默吞掉）；安装器断言补 `--entry`。
- **已知边界（不在本轮）**：`local/pending/<date>.json` 仍是同日单文件——同一天多场会话先后散场时，后关闭者覆盖先关闭者的 `sessionStart`/`unflushed` 等字段（`runs` 累加保留）。多会话并存当日只保留最后一次；按会话分文件登记为后续候选，不改本轮行为。
- 验证：组 116 共 13 断言全绿；全量 2792 通过 / 0 失败（2207 次 kom 子进程，117.0s），check 79/79。质量账已追加 v0.0.51。

## 十一、批四落地补记（2026-11-18，0.0.52）

- 守护：组 117 建**读侧归属表**（13 个模块 × 逐条依赖白名单 + 写命令层标签）；白名单外的边即红，报错形如「bench.mjs → loops.mjs（写命令层）」。另加两条防空转断言（模块缺失、白名单拼错模块名）+ 两条只读面禁写调用断言。
- 搬迁：`reflectEntryKey` / `newScanBucket` / `findDuplicateGroups(In)` / `findStalePending(In)` / `dismissedPath` / `readDismissed` / `findMissingTerms` → `reflect-read-extra.mjs`（依赖 learned，与窄依赖的 `reflect-read.mjs` 分开——并进去会让 recall 开场路径重新传递依赖写锁层）；`rankOf` / `EVAL_TOP_K` / `evalHitOf` → `reflect-read.mjs`（bench 与 `--eval` 共用口径）。`reflect.mjs` 双 re-export，旧调用点不破。
- 调用方：`improve.mjs` 拆成两行 import（`findMissLedger` 走 reflect-read，其余走 extra）；`bench.mjs` 的 `rankOf` 改走 reflect-read。
- 文件拆分：组 117 独立到 `scripts/selftests/groups-u.mjs`（groups-e 加到 60.4KB 触发组 46 上限，拆出后为 56.1KB）；组 46 保留 AF-1 的 recall 两条专项断言。
- 文档：`kom.mjs` 模块边界注释与 `INDEX.md` 模块地图补 `reflect-read-extra`，`reflect.mjs` 行改述为写侧应用。
- 负向探针：bench 加 `import { appendLog } from './loops.mjs'` → 组 117 红（点名写命令层），已撤回。
- 验证：组 117 共 7 断言全绿；全量 2797 通过 / 0 失败（2207 次 kom 子进程，115.6s），check 81/81。质量账已追加 v0.0.52。

## 十二、批五落地补记（2026-11-18，0.0.53）

- 内核单点：新建 `pairwise.mjs`（纯计算）——`pairwiseClusters`（跨项目连通分量，同项目对跳过）与 `pairwisePairs`（同来源并条候选）。`cross.mjs` 的并查集循环与 `global-tidy.mjs` 的双重循环改调这里；顺带删掉 cross 里从未被读的 `pairSim` 记账。
- 上限：`cross.pairwiseMaxEntries`（int，scope=project，默认 2000，min 1 / max 100000）。两处都只截断「比较面」，scanned/报告里保留总数与 `truncated` 计数；`status --cross` 与 `tidy --global` 输出「已截断 N 条（上限 X）」并给出 `kom config set cross.pairwiseMaxEntries <n> --basis "…"`，退出码保持 0（降级不是失败）。**挂账**：2000 是临时护栏，等真实大登记册样本再定值。
- `tidy --global` 原本在 `requireProject` 之前分流，上限是项目参数：改为 `tidyGlobal({ proj: findProject(process.cwd()) })`，认不出项目就用默认值。
- 压测档：`kom bench --pairwise <n[,n…]> [--json]`（默认建议 200,500,1000，上限 5000）。合成 10 个项目的条目（`统一口径 i%37` 制造部分跨项目重合），分别量两个内核，输出首末档「实测/预测」比值（≈1 即 n²）。夹具纯内存、不建沙箱；与 `--from/--with/--scale` 互斥。
- 实测（2026-11-18 本机，200/500/1000）：跨项目聚类 4/23/98ms、并条候选 3/23/94ms；斜率比值 0.98 / 1.25 → 两处都 ≈n²，证实 F-26 的成本形状。
- 守护联动：组 78 参数计数 38→39；组 117 读侧表补 `cross → pairwise`、`scale → pairwise / text-sim`。
- 负向探针：cap=1 的跨项目夹具（6 条）必须出现「已截断 5 条」、全局夹具（4 条）必须出现「已截断 3 条」；默认上限下两处都不得出现该提示（组 118 双向断言）。
- 验证：组 118 共 10 断言全绿；全量 2808 通过 / 0 失败（2221 次 kom 子进程，104.3s），check 82/82；质量账已追加 v0.0.53。

## 十三、批六落地补记（2026-11-18，0.0.54）

- CR-8：`kom.mjs` 新增 `usageNumbers()`（读 `loadDefaults().params`）并直接 import `search.mjs` 的四个常量，八处阈值全部插值；末行注明「默认值，项目覆盖以 kom config list 为准」。反向验证：把 `budget.loopsHardKB` 改 15 后 `kom --help` 输出「棒超 15KB」，恢复后回 14KB。断言分两层——输出与单点一致（8 条）+ 源码不再出现旧字面量（2 条，防「值恰好相同」时假绿）。
- CR-9：`ui.openFile` 改 `spawn(cmd, argv)` 参数数组（win32 `cmd /c start "" <p>` / darwin `open` / linux `xdg-open`），`shell:true` 移除。手测：产物路径含空格与中文（`报告 目录/健康 面板.html`）生成并 `--open` 返回 0；断言 `shell:true` 不再出现、参数数组形态存在。
- CR-10（用户拍板：接受双闸测试缝）：`base.faultPoint(name)` 只在 `KOM_SELFTEST=1` 且 `KOM_SELFTEST_FAULT=<点名>` 时触发 self-SIGKILL；`batchSubStart` 在 `saveBatch` 后、`focusWatermark` 前埋 `batch-after-card-save`。组 121：两卡夹具（先正常收掉 F0 留下水位）→ 注入 kill 后卡 `[~]` 已落盘、焦未推进 → `status` 报「批次半状态」→ `batch start` 幂等补水位；单开 `KOM_SELFTEST` 或 `KOM_SELFTEST_FAULT` 均不触发。
- 备注（Windows）：`process.kill(pid,'SIGKILL')` 的退出码是 1（不报 signal），故断言以「卡已置 ~」为硬证据，不用信号名。
- CR-11：失败组重试一次（上限 1）。`stats` 增 `flaky[]`；组级 `snapshot/restore` 让首跑计数作废；重试通过时记录 `{group, sandbox, tail}` 并保留沙箱（首跑输出尾巴来自 `console.log` 环形缓冲），重试仍红照常判红并附首跑尾巴。失败明细统一带 `G<n>` 组号；父进程聚合 worker 的 flaky 并在汇总行显示，沙箱清理条件改为「无 flaky 且未 KEEP」。
- 负向探针：CR-8 硬编码回旧字面量 → 源码断言红；CR-11 `KOM_SELFTEST_NO_RETRY=1` + 一次性注入 flake → 必须红（重试不是装饰）。
- 验证：组 119（11）/ 120（3）/ 121（5）/ 122（5）；全量 2832 通过 / 0 失败（2235 次 kom 子进程，104.9s），check 82/82；质量账已追加 v0.0.54。
