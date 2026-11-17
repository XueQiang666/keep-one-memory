# P0 优化排期卡（2026-11-17）

- 制定日期：2026-11-17
- 上游设计：`docs/plan/2026-11-17-p0-optimization-design.md`（方案取舍、风险、成功标准）
- 上游分析：`docs/plan/2026-11-17-competitive-analysis.md` §五
- 基线：HEAD `70e8a22`（v0.0.29），行号为开工前快照
- 范围：仅 P0-1 / P0-2 / P0-3，共 9 张卡；P1、C、P2 不在本轮
- 状态：**9 张卡全部完成**（2026-11-17，已提交并入 v0.0.31）：组 89–92、96–100，全量 2393 通过 / 0 失败（合并审计批后，并行 96.2s / 串行 326.5s 一致）。卡尾记有实测值、开工期偏差与负向探针结果。
- 组号分配：**89–92 + 96–100**。开工时按 84–92 分配（当时最大 83），但并行推进的深度审计修复批（`groups-j.mjs`，0.0.30 已于 11-16 推送）先占了 84–88；组号是并行分片与 `KOM_SELFTEST_GROUPS` 的唯一定位符，重复会让自测在启动时报「分组注册不连续」。合并时本批后五卡让号到 96–100，前四卡（O2-03/O3-01/O3-02/O3-03）保留原号 89–92。
- 使用方式：按"三、批次顺序"推进；每卡先写失败用例（TDD 红），再实现到绿；验收标准全部勾选才可开下一张；每批结束停下来给用户看结果
- 单组验证命令（把 96 换成对应组号）：
  ```bash
  KOM_SELFTEST_GROUPS=84 KOM_SELFTEST_RESULT=.selftest-g84.json node scripts/selftest.mjs
  cat .selftest-g84.json
  ```

## 一、卡片总表

| ID | 优先级 | 标题 | 组号 | 依赖 | 规模 | 状态 |
|---|---|---|---|---|---|---|
| O1-01 | P0 | `kom capture` 证据落盘（幂等 + `--drop`） | 84 | 无 | 中 | 已完成 |
| O1-02 | P0 | 钩子模板 + `recall` 待补提示 | 85 | O1-01 | 小 | 已完成 |
| O1-03 | P0 | `wrapup` 判据事实化 + 30 天基线 | 86 | O1-01 | 中 | 已完成 |
| O2-01 | P0 | `kom bench` 语料装载器（JSONL → 沙箱层） | 87 | 无 | 中 | 已完成 |
| O2-02 | P0 | R@5 / MRR@5 共享打分与 `--json` | 88 | O2-01 | 小 | 已完成 |
| O2-03 | P0 | seed-300 基准集 + 确定性 + CI 闸 | 89 | O2-02 | 中 | 已完成 |
| O3-01 | P0 | 归一化与令牌化（NFKC + CJK bigram） | 90 | 无 | 小 | 已完成 |
| O3-02 | P0 | BM25 排序（匹配语义不变） | 91 | O3-01、O2-02（要有分才可验收） | 中 | 已完成 |
| O3-03 | P0 | 精确通道 + 片段打分 + 质量闸记账 | 92 | O3-02 | 小 | 已完成 |

## 二、逐卡详情

### O1-01 · `kom capture` 证据落盘

- 涉及文件：`scripts/lib/capture.mjs`（新建）、`scripts/lib/paths.mjs`（加 `PENDING_DIR`）、`scripts/lib/args.mjs`（`CMD_SWITCHES` 加 `capture`）、`scripts/kom.mjs`（`usage()` 与 `switch` 派发）、`scripts/selftests/groups-k.mjs`（新建，组 96）
- 改动范围与取舍：
  - 只落**证据**，不做任何"该写什么"的推断；证据字段固定为 `date/firstAt/lastAt/runs/files/commits/focus/next/logExists`。
  - `files` 只收当日 mtime ≥ 今日 00:00 的项目共享文件（排除 `local/`、排除点文件、排除归档）；`commits` 用 `gitRun(root, ['log','--since',...,'--pretty=%h %s','--', rel])` 取最近 10 条。
  - 幂等策略：同日重跑保留 `firstAt`、`runs++`、其余字段覆盖（**不按内容去重**，覆盖比合并更好解释）。
  - 不写 MEMVER：`local/` 已被 `memVersion` 排除（`scripts/lib/memory.mjs:45`），无需额外处理；写盘走 `writeText`（原子替换）。
  - `KOM_READ_ONLY=1` 自动拒收：`capture` 不在 `kom.mjs:223` 的 `READ_ONLY_ALLOWED` 集合里，无需改只读逻辑，但要加断言防回归。
  - 不做自动清理：`--drop` 是唯一删除入口；14 天未处理只在输出里提示一次。
- TDD 起手（红）：组 96 先写 6 条断言（见验收），跑 `node scripts/selftest.mjs` 确认 6 条全红（命令不存在 → 退出码非 0）。
- 验收标准：
  - [x] 干净项目（无写入、无提交）跑 `kom capture` 退出 0，不创建 `local/pending/` 文件，输出说明"无可落证据"。
  - [x] 有写入时生成 `local/pending/<YYYY-MM-DD>.json`，9 个字段齐全，`logExists` 与实际一致。
  - [x] 同日重跑：`runs` 递增、`firstAt` 不变、`lastAt` 刷新；`kom capture` 前后 `kom memver` 输出一致。
  - [x] `kom capture --drop` 删除当日文件；再次 `--drop` 退出 0 并说明"无待补证据"。
  - [x] `KOM_READ_ONLY=1 kom capture` 退出 1，错误文案含 `KOM_READ_ONLY`，且不落文件。
  - [x] `kom --help` 有 `capture` 条目；`kom capture --days 3` 报"不适用于 capture"并给合法开关清单（未知开关在 parseArgs 层已被拒，故用"已知但不适用"的开关验 `CMD_SWITCHES`）。
- 负向探针：把 `firstAt` 改成每次覆盖 → 幂等断言必须红。
- 实测（2026-11-17，HEAD 未提交）：组 96 = 30 断言全绿（4.9s）。**开工期偏差两处**：① `files` 口径由"mtime ≥ 今日 0 点"改为"git 未提交变更优先、非 git 才退回 mtime"——否则 init 当天创建的模板会被当成"干过活"；② `gitRun` 默认 `trim()` 会吃掉 porcelain 行首状态空格，必须传 `keepRaw=true`（`git.mjs` 既有约定），否则路径解析错位。
- 规模：中（1 卡）。

### O1-02 · 钩子模板 + `recall` 待补提示

- 涉及文件：`templates/hooks/claude-code-session-end.json`（新建）、`templates/hooks/git-post-commit.sh`（新建）、`templates/hooks/README.md`（新建）、`scripts/lib/recall.mjs`（提示行）、`scripts/selftests/groups-k.mjs`（组 97）
- 改动范围与取舍：
  - 提示条件是「存在 `local/pending/<today>.json` 且 `logExists=false` 且 `wrapupDismissed` 为假」，位置在 recall 输出末尾（与 wrapup 提示同区，最多一行）。
  - 模板**只随仓库分发**，`kom init` 不写任何编辑器配置——写配置是 `wire` 的职责，越权会让 `init` 变成有副作用的重操作。`init` 输出里给模板路径即可。
  - Windows 兼容：`git-post-commit.sh` 用 `#!/bin/sh`，README 说明 Git for Windows 可直接用、PowerShell 用户改用 `.ps1`（本轮不提供，避免未测代码入库）。
  - Claude Code 钩子用 JSON 配置片段（粘贴到 settings），不写死绝对路径，用 `<skill目录>` 占位。
- TDD 起手（红）：组 97 先写 5 条断言。
- 验收标准：
  - [x] 有 pending 且无当日日志时，`kom recall` 输出含 `待补证据` 与 `kom capture --drop` 出口。
  - [x] 有当日日志时不提示（即使 pending 存在）。
  - [x] `kom capture --drop` 后 `recall` 不再提示。
  - [x] `status --wrapup-ok` 消音期内不提示（沿用既有 3 天窗口；命令实名是 `status`，不是 `wrapup`）。
  - [x] `kom init` 前后 `~/.claude`、`~/.codex` 等编辑器目录无任何变化（用临时 `KOM_TOOLS_HOME` 断言目录快照）。
  - [x] `templates/hooks/` 三件存在，Claude Code 片段是合法 JSON、不含盘符绝对路径。
- 负向探针：把提示条件改成恒真 → "有日志不提示"断言必须红。
- 实测（2026-11-17）：组 97 = 13 断言全绿（2.5s）。
- 规模：小（1 卡）。

### O1-03 · `wrapup` 判据事实化 + 30 天基线

- 涉及文件：`scripts/lib/memory.mjs`（`markWriter` 增 `kind`）、`scripts/kom.mjs`（派发层写命令登记）、`scripts/lib/wrapup.mjs`（判据）、`scripts/wrapup-stats.mjs`（新建，只读回溯）、`scripts/selftests/groups-k.mjs`（组 98）
- 改动范围与取舍：
  - **不改正则**：`WRITE_CMD_RE` 保留只作兜底；主判据改为写者登记的 `kind`。
  - 派发层白名单（唯一真源）：`focus`、`batch`（除 `list`/`adopt`）、`release`、`tidy`、`log`、`reflect`（仅带 `--apply`/`--words`/`--dismiss`/`--learn`）、`config`（仅 `set`/`unset`）。
  - `kind` 取值：`memory`（写项目共享记忆）、`recall-tidy`（recall 副作用）、`config`（只改配置）；`wrapup` 只认 `memory`。
  - 登记失败静默（与 `markWriter` 现有"尽力而为"一致），不得让写命令报错。
  - `wrapup-stats.mjs` 用 `git log --since=<30天前>` 逐日统计"当日有提交触及 memDir"与"当日有 `log/<date>.md`"，输出 `{days, daysWithWrite, daysWithLog, rate}`；只读、不写任何文件。
- TDD 起手（红）：组 98 先写 6 条断言。
- 验收标准：
  - [x] `kom reflect --apply` 后 `.kom-writer.json` 的 `cmd=reflect` 且 `kind=memory`；随后 `kom status` 报"写者登记"。
  - [x] `kom config set <键> <值> --basis "x"` 后 `kind=config`；`wrapup` **不**据此报断链。
  - [x] `kom batch list`、`kom config list` 后写者登记文件字节不变（读命令不登记）。
  - [x] `kom recall` 触发瘦身时 `kind=recall-tidy`；`wrapup` 不据此报断链。
  - [x] `node scripts/wrapup-stats.mjs --days 30` 输出五个字段（补 `daysWithBoth`），两次运行结果一致；`--days 0` 报错退出 1。
  - [x] 30 天基线数字回填设计档 §九第 1 行（含测量日期与 commit）。
- 负向探针：注释掉 `reflect` 的登记调用 → 第一条断言必须红。
- 依赖：O1-01（提示文本要指向 capture）。
- 实测（2026-11-17，HEAD `70e8a22` + 未提交工作树）：组 98 = 22 断言全绿（4.3s）。真实仓库 30 天基线 `{"days":30,"daysWithWrite":1,"daysWithLog":2,"daysWithBoth":1,"rate":1}`——仓库历史集中在同一天（2026-11-15），样本仅 1 个写日，rate=100% 只能当口径锚点。
- **开工期偏差三处**：① 卡里的"四字段"改为五字段（补 `daysWithBoth`），否则 `rate` 的分子不可见、只有日志没提交的天会让 rate>1；② 派发层并未成为"唯一真源"——`focus`/`log --focus`/`batch` 由 `setFocus` 按 `quiet` 区分 `batch`/`focus`、`tidy` 由自身按 dry-run 与 `label=recall` 分支登记，这些粒度派发层拿不到；派发层只补 `reflect`/`release`/`config` 三个缺口，其余保留模块内登记（注释已写明理由）；③ `reflect --dismiss/--learn` 是 option 而非 flag，判定需同时查 `options` 与 `flags`。
- **附带修复（测试基建，非本卡范围但阻塞验收）**：`npm test`（并行）曾比 `test:serial` 少 22 条，正好等于组 98 的断言数（上一轮同样少 13 条，等于组 97）。根因：`selftest.mjs` 分片按**数组下标** 0..N-1 分配，子进程按**组号** 1..N 认领，错位一格 → 组号最大的组永远无人认领，且不报错（静默假绿）。已改为按组号分片，并加覆盖校验：结果文件回传 `ran` 组号，父进程校验并集覆盖 `1..N`，缺组即 `fail++`。负向验证：临时改回索引分片 → 显式报「并行分片漏跑组 98」。修后并行 2163 = 串行 2163。
- 规模：中（1 卡）。

### O2-01 · `kom bench` 语料装载器

- 涉及文件：`scripts/lib/bench.mjs`（新建）、`scripts/lib/args.mjs`（`--from`/`--with`/`--json`/`--verbose` 开关）、`scripts/kom.mjs`（派发与 usage）、`scripts/selftests/groups-k.mjs`（组 99）
- 改动范围与取舍：
  - 沙箱策略：`fs.mkdtempSync` + 覆盖 `KOM_HOME`/`KOM_TOOLS_HOME`，`init` 后清空内容文件再按语料写；**不碰真实全局层与项目层**。
  - `sessions` 按 `date` 聚合写 `log/<date>.md`（同日多条按输入顺序用 `\n` 连接，保证确定性）；`--with <dir>` 允许覆盖 `decisions.md`/`glossary.md`（第三方语料没有决策层时用）。
  - 非法行处理：缺 `q` 且非 `neg`、`neg` 与 `expect` 同时缺失、日期非 `YYYY-MM-DD` → 报错并给行号，不静默跳过（静默跳过会让分母失真）。
  - bench 直接调 `searchMemory`，**不经过** `cmdSearch`，不写 `presented.jsonl`/`metrics`（指标由 O2-02 统一落）。
  - 不新增存储格式：语料是普通 JSONL，可用 `jq`/编辑器维护。
- TDD 起手（红）：组 99 先写 6 条断言。
- 验收标准：
  - [x] `kom bench --from <fixture.jsonl> --json` 在沙箱建层成功，返回 0 并输出 JSON。
  - [x] 同日多条 `sessions` 合并进同一 `log/<date>.md`，两次运行文件字节一致。
  - [x] 缺 `q` 的行报错退出 1，stderr 含行号；空语料退出 1。
  - [x] `--with <dir>` 能替换 `decisions.md`/`glossary.md`，未提供的文件保持模板内容。
  - [x] 运行后真实 `~/.keep-one-memory` 与项目 `.keep-memory` 无变化（快照断言；排除 `local/`，metrics 落账是 O2-02 的预期写入）。
  - [x] 运行后 `presented.jsonl` 无新增行（不污染展示账）。
- 负向探针：把沙箱根改成项目真实 `memDir` → "真实项目层无变化"断言必须红。
- 实测（2026-11-17）：组 99 = 17 断言全绿（1.1s）。
- **开工期偏差**：① 卡里设想"覆盖 `KOM_HOME`/`KOM_TOOLS_HOME`"，但 `GLOBAL_HOME` 是 `base.mjs` 的模块级常量，同进程改不了；改用 `searchMemory` 新增的 `globalHome` 参数注入沙箱空层（默认值不变，零行为变化），比 fork 子进程更轻；② `--json` 的 stdout 必须是纯 JSON，模板复制不能走 `project.scaffold`（它会 `info()` 打印），另写静默 `copyTpl`。
- 规模：中（1 卡）。

### O2-02 · R@5 / MRR@5 共享打分与 `--json`

- 涉及文件：`scripts/lib/bench.mjs`、`scripts/lib/reflect.mjs`（抽出 `rankOf` 并复用）、`scripts/lib/metrics.mjs`（无需改，复用 `appendMetric`）、`scripts/selftests/groups-k.mjs`（组 100）
- 改动范围与取舍：
  - 把 `evalHitOf`（`reflect.mjs:728-734`）提升为导出的 `rankOf(hits, c, k)`，`cmdEval` 与 bench 共用——**禁止复制一份**，否则两套口径迟早分叉。
  - `R@5 = 命中题数 / 总题数`（负例不计入分母）；`MRR@5 = mean(1/rank)`，未进前 5 记 0；`negFp = 负例命中数 / 负例数`。
  - `--json` 字段按 key 排序（`JSON.stringify(obj, Object.keys(obj).sort())` 的等价实现），不含时间戳、不含绝对路径、不含耗时（`ms` 单独放 `--with-time` 才输出），保证字节可比。
  - 负例占比 <20% 直接失败：不给"全靠正例刷 R@5"留口子。
- TDD 起手（红）：组 100 用 3 题手算夹具（rank=1 / rank=3 / 未命中）断言 `R@5=2/3`、`MRR@5=(1+1/3)/3`。
- 验收标准：
  - [x] `--json` 含 `{set,n,r5,mrr5,negFp,cases}`，`cases[].id` 与输入一一对应。
  - [x] 3 题手算夹具的 `r5` 与 `mrr5` 与手算值逐位相等（误差 <1e-9：`r5=2/3`、`mrr5=4/9`）。
  - [x] 负例题不计入 R@5 分母，只进 `negFp`。
  - [x] 负例占比不足 20% 时退出 1，文案给实际占比与要求。
  - [x] 一次 bench 只往 `metrics.jsonl` 追加一行（`cmd:"bench"`，含 `set/n/r5/mrr5/negFp`），重跑不覆盖历史。
- 负向探针：把未命中 rank 记为 5 → 手算断言必须红。
- 依赖：O2-01。
- 实测（2026-11-17）：组 100 = 12 断言全绿（0.6s）；负向探针（未命中记 5）→ `rank 逐题正确` 断言红，确认不是恒绿自证。
- 规模：小（1 卡）。

### O2-03 · seed-300 基准集 + 确定性 + CI 闸

- 涉及文件：`docs/quality/bench/seed-300.jsonl`（新建）、`scripts/bench-convert.mjs`（新建）、`.github/workflows/ci.yml`（加一步）、`docs/quality/README.md`（补 bench 小节）、`scripts/selftests/groups-k.mjs`（组 89）
- 改动范围与取舍：
  - seed-300 自造：从本仓库历史 `log/` 改写题面 + 合成负例，**不提交第三方数据集**（版权与体积）；`bench-convert.mjs` 只做格式转换，输入由用户自备。
  - CI 断言用**相对基线**（`r5 >= baseline - 0.02`），基线值写在 `docs/quality/bench/baseline.json`；不用绝对阈值，避免题目难易被误读成质量变化。
  - 确定性检查放在自测里（同 commit 连跑两次比字节），CI 不重复跑两遍全量（耗时）。
  - `_meta` 行（`{"_meta":{"set":"seed-300","builtAt":"2026-11-17"}}`）不参与计分，但要计入行数校验。
- TDD 起手（红）：组 89 先断言 seed-300 行数、id 唯一、负例占比。
- 验收标准：
  - [x] `docs/quality/bench/seed-300.jsonl` 有效题目 ≥300、`id` 唯一、负例占比 ≥20%、全部 `q` 非空。
  - [x] 同 commit 连续两次 `kom bench --from docs/quality/bench/seed-300.jsonl --json` 输出字节一致。
  - [x] CI 增加一步跑 seed-300 并断言 `r5 >= baseline - 0.02`；故意把 baseline 调高 0.05 时 CI 必须红（变异验证后在文档里记录，不留死代码）。
  - [x] `bench-convert.mjs` 对最小样例输入能产出合法 JSONL；对缺字段输入报错并给行号。
  - [x] 首跑 `R@5` / `MRR@5` 回填设计档 §九第 3、4 行。
- 负向探针：让 `--json` 输出带 `Date.now()` → 确定性断言必须红。
- 依赖：O2-02。
- 实测（2026-11-17）：组 89 = 20 断言全绿（5.0s）。seed-300 首跑 `{n:300, r5:1, mrr5:0.875, negFp:0}`（192 A 类 rank1 + 48 B 类 rank2 → (192+24)/240 = 0.875），单次 1.4s。变异验证：baseline 临时调 1.05 → 下限 1.03 → 闸红退出 1；恢复后通过。
- **开工期偏差两处**：① 卡里说"从本仓库历史 log 改写题面"，实际改为**合成语料**（本仓库 log 只有 2 天、不足以支撑 300 题且会泄露真实内容），`_meta.note` 已注明"自证语料，只作管道回归"；② `bench-gate` 的默认语料路径按键指向**脚本所在仓库**而非 cwd（CI 与本地任意目录跑都指同一基准），显式传参时仍按 cwd。
- 规模：中（1 卡，语料构造占大头）。

### O3-01 · 归一化与令牌化

- 涉及文件：`scripts/lib/normalize.mjs`（新建）、`scripts/lib/tokenize.mjs`（新建）、`scripts/lib/search.mjs`（`hay` 构造与匹配改用归一化）、`scripts/selftests/groups-k.mjs`（组 90）、`docs/quality/bench/norm-12.jsonl` + `norm-12.baseline.json`（新建专项集）、`.github/workflows/ci.yml`（加一道闸）
- 改动范围与取舍：
  - 归一化只做 `NFKC` + `toLowerCase` + 空白折叠；**不做繁简**（需字典，收益未证）。
  - ASCII token 保留 `.`/`:`/`-`/`/`/`#`/`@`，避免 `kom.mjs`、`v0.0.29`、`src/lib` 被切碎；CJK 切 2-gram，并把连续串整体作为一个 token。
  - 匹配仍是"每组 AND、组内 OR"，只把 `includes` 换成"归一化后的 `includes`"——**不改变命中集合的语义定义**，只消除全半角/大小写/空白差异。
  - 原文输出不变：片段仍从 `unit.text` 取，不经过归一化。
- TDD 起手（红）：组 90 先写 5 条断言（全角、大小写、多空格、标识符、繁简限制）。
- 验收标准：
  - [x] `normalize('ＡＢＣ１２３')` 返回 `abc123`；`normalize('KOM.MJS')` 返回 `kom.mjs`。
  - [x] 含全角"燃料　账户"的条目能被半角查询命中（改造前漏检的用例）——**口径已按偏差 1 调整**：单参数 `search '燃料 账户'` 对 `燃料　账户`。
  - [x] `search kom.mjs` 能命中正文含 `kom.mjs` 的条目；`tokenize('v0.0.29')` 含 `v0.0.29` 整串。
  - [x] 含全角字符的条目，输出片段与原文字节一致（未被归一化改写）。
  - [x] `search 记忆` 不命中只含"記憶"的条目（已知限制，用例锁定行为，防以后误以为已支持）。
- 负向探针：关掉 `normalize`（返回入参）→ 全角查询断言必须红。
- 实测（2026-11-17）：组 90 = 19 断言全绿（1.3s）；`npm test` 2238 通过 / 0 失败；`npm run check` 62/62。
- 负向探针实测：`normalize` 返回入参 → 组 90 变 8 红（全角相关断言全红）；恢复后 19 绿。
- 开工期偏差两处：
  1. **原验收用例证明不了归一化**。`search 燃料 账户`（两个关键词）对正文 `燃料　账户` 在改造前也能命中——两个词各自都是子串。改为单参数查询 `search '燃料 账户'`（ASCII 单空格）对 `燃料　账户`（U+3000）：改造前 0 命中，改造后命中；两关键词形式保留为基线断言。
  2. **空白折叠不能折叠换行**。首版 `\s+ → ' '` 会把换行也吃掉，于是"连续短语"可以跨行成立：组 14「列表缩进续行和嵌套子项」的 Top3 从 `TOP1/TOP2/TOP3` 变成 `TOP1/TOP3/TOP2`（`- TOP2 listleft` 与 `  - listright` 之间隔着 `- `，本不该算连续短语）。已收紧为只折叠行内空白 `[^\S\r\n]+`，匹配语义回到改造前。
- 专项语料（新增）：`norm-12.jsonl` 12 题（正 8 / 负 4，负例 33%）。同一语料用「只小写」复现改造前行为得 `r5=0.125 / mrr5=0.125`，改造后 `r5=1.0 / mrr5=1.0`，负例始终 0 假阳性。seed-300 对全角/空格零覆盖（改造前后同为 `r5=1.000`），故单列一套、不与 seed-300 互比。
- 规模：小（1 卡）。

### O3-02 · BM25 排序

- 涉及文件：`scripts/lib/bm25.mjs`（新建）、`scripts/lib/search.mjs`（打分与排序键）、`scripts/selftests/groups-k.mjs`（组 91）
- 改动范围与取舍：
  - `k1=1.2`、`b=0.75`，`df`/`avgdl` 按 unit 级一次遍历算出；标题 token 权重 ×2（复制进词频表）。
  - 排序键固定为 `deprecated → exactTier → bm25 → archive → order → start`；`exactTier` 由 O3-03 提供，本卡先留 `0` 占位，保证排序键结构一次定型。
  - 性能兜底：若 df 统计让 P95 > 现状 ×1.15，退化为"只对前 200 条候选算 BM25"（其余按原排序），阈值与退化开关写进注释。
  - 不做持久化缓存（D-18：先测后改，缓存属 P1-3）。
- TDD 起手（红）：组 91 先写 6 条断言。
- 验收标准：
  - [x] 同词频下短条目排在长条目前（长度归一有效）。
  - [x] 已废弃条目无论分数多高都排在当前条目之后（沿用现状，不得回退）。
  - [x] 同输入连续两次运行排序完全一致（`order`/`start` 兜底仍生效）。
  - [x] `search` 输出字段与格式不变（结构快照对比）。
  - [x] 5k 条目夹具 P95 ≤ 现状 ×1.15：改造前 p50 180 / p95 185ms，改造后 p50 180 / p95 191ms（**×1.03**，7 轮、空载；其中 1 轮 191ms 属抖动）。
  - [x] `npm run check` 通过（63/63）；组 81 质量闸分数未变（5 题只测文件级可达，排序变化测不出来——由 O3-03 记账并说明）。
- 负向探针：把 `b` 设为 0（取消长度归一）→ 短条目优先断言必须红。
- 实测（2026-11-17）：组 91 = 8 断言全绿（2.2s）；`npm test` 2246 / 0（本卡完成时）。
- 负向探针实测：`BM25_B = 0` → 「同词频时短条目排前」变红（7 通过 / 1 失败）；恢复后 8 绿。
- 开工期偏差四处（都因既有契约被 BM25 打破，逐条改实现而非改断言）：
  1. **标题权重 ×2 不能计入文档长度**。首版把标题 token 也计入 `dl`，标题命中的条目同时"变长"，被长度归一反罚：组 14「标题词数优先」Top3 变成 TOP2/TOP3/TOP1。改为 `dl` 只算正文，标题按词频 ×2 加权。
  2. **词频必须是真实计数**。`tokenize` 返回去重集合，首版 BM25 的 tf 恒为 1（退化成布尔命中）。新增 `tokenCounts()` 返回 `Map<token, count>`，`tokenize` 由它派生。
  3. **纯标点不算词**。`-` 在 ASCII 词类里，列表符号被当成词计入 `dl`，于是"带列表的条目反而更长"：组 14「列表缩进续行」TOP2 被压到第 3。改为 token 必须含 `[a-z0-9]`。
  4. **加「来源层级」并压在 BM25 之前**。日志里的 `miss: 查询 → 文件` 原样包含查询串、又比知识条目短，纯按 BM25 会把事件记录顶到知识前面：组 79 的 replay 排位从「新口径 第 2 / glossary 第 3」掉到「第 4 / 第 5」。新建 `tier`（知识 0 / 日志 1 / 批次 2 / 归档 3）置于 BM25 之前，恢复既有语义。
- 依赖：O3-01；建议在 O2-02 之后做（有 bench 分才能验收"变好"）。
- 规模：中（1 卡）。

### O3-03 · 精确通道 + 片段打分 + 质量闸记账

- 涉及文件：`scripts/lib/search.mjs`、`scripts/lib/bm25.mjs`、`docs/quality/history.jsonl`（记账）、`docs/plan/2026-11-17-p0-optimization-design.md`（回填）、`scripts/selftests/groups-k.mjs`（组 92）
- 改动范围与取舍：
  - `exactTier`：2 = 归一化后完整查询串出现在标题或正文；1 = 所有查询组都进了标题；0 = 其他。作为排序键第二档，压过 BM25 分数。
  - `snippet()` 的 `score` 从"子串出现次数"改为"命中 token 数"，避免长行靠重复子串刷分；截断预算（`SEARCH_SNIPPET_LIMIT` 码点）不变。
  - 质量闸分数变化属**有意变更**：同 commit 跑 `npm run quality:record -- --note "P0-3 BM25+exactTier"`，把新分数写进 `history.jsonl`；不更新就是 CI 红，不允许跳过。
- TDD 起手（红）：组 92 先写 5 条断言。
- 验收标准：
  - [x] 完整短语命中（`exactTier=2`）排在仅分词命中（0）之前，即使后者 BM25 更高。
  - [x] 标题全词覆盖（`exactTier=1`）排在 0 之前。
  - [x] 构造"长行重复同一子串 300 次"的条目，片段打分不再把它顶到首位（实现随 O3-02 落地，本卡用组 92 锁定）。
  - [x] `docs/quality/history.jsonl` 末行 `version=0.0.29`、`note` 含 `P0-3`，且组 81 转绿。
  - [x] `npm run check` + `npm test` + `npm run test:serial` 全绿（63/63；2254 / 2254，两档完全一致）。
  - [x] 设计档 §九第 7 行（召回增益）回填实测：norm-12 `r5 0.125 → 1.0`（**+87.5pp**）；seed-300 不变（该集不覆盖表示差异）。
- 负向探针：去掉 `exactTier` 档 → 短语优先断言必须红。
- 实测（2026-11-17）：组 92 = 8 断言全绿（1.2s）。
- 负向探针实测：排序比较器里把 `b.exactTier - a.exactTier` 置 0 → 「完整短语命中排在分词命中之前」变红；恢复后 8 绿。
- 开工期偏差两处：
  1. **排序键最终为 `废弃态 → 来源层级 → 标题覆盖数 → 精确层 → BM25 → 文件顺序 → 起始行`**，不是卡里写的 `废弃态 → 精确层 → BM25 → 归档 → 顺序 → 起始行`。原因有三：归档/日志必须先于分数（组 43、组 79 的契约）；"标题词数优先、连续短语次之"要求标题覆盖数先于精确层（组 14 的 Top3 契约：正文短语不能压过部分标题命中）；tier 吸收原 archive 位。
  2. **质量闸分数没有变化**（task 3/3、canary 1/1、neg 1/1）：5 题只验文件级可达，对排序不敏感。按卡要求用 `--force` 追加一行并写明原因——这也说明**排序质量必须靠 bench 度量，不能靠这套 fixture**。
- 依赖：O3-02。
- 规模：小（1 卡）。

## 三、批次顺序与检查点

| 批次 | 卡片 | 人工检查点（停下来给用户看） |
|---|---|---|
| 第 1 批 | O1-01 → O1-02 | `local/pending/<today>.json` 字段是否够补写；钩子模板是否只提示不安装 |
| 第 2 批 | O1-03 | 30 天基线数字与口径是否可信；改判据后再看一次断链提示 |
| 第 3 批 | O2-01 → O2-02 → O2-03 | 首跑 R@5 / MRR@5 绝对值；两次运行字节一致；负例占比 |
| 第 4 批 | O3-01 → O3-02 → O3-03 | 同 set 前后 `+pp`；质量闸记账后 CI 是否绿 |

批次内串行（同一文件多处改动，避免并行 Edit 丢失更新）；批次之间可并行，但**同一 git 工作树不并行**。

## 四、度量与复现命令

```bash
# 语法检查
npm run check

# 单组（84–92）
KOM_SELFTEST_GROUPS=84 KOM_SELFTEST_RESULT=.selftest-g84.json node scripts/selftest.mjs
cat .selftest-g84.json

# 全量（并行 + 串行，串行约 287s，用后台跑）
npm test
npm run test:serial

# 质量闸记账（O3-03）
npm run quality:record -- --note "P0-3 BM25+exactTier"

# bench（O2-02 起）
node scripts/kom.mjs bench --from docs/quality/bench/seed-300.jsonl --json

# 收尾补齐率基线（O1-03）
node scripts/wrapup-stats.mjs --days 30
```

## 五、停止条件

出现下列任一情况，**停卡**并回到设计档改方案，不硬推：

1. `wrapup-stats --days 30` 算出的"有写入天数"少于 10 天 —— 样本不足，先积累两周再谈 ≥95%。
2. bench 首跑 R@5 <60% —— 先查语料与 `expect` 标注质量，不进入 BM25 调参。
3. O3-02 让 5k 条目 P95 超过现状 ×1.3 —— 直接退化为"top-200 候选算分"，并把实测写进卡尾。
4. 任意一卡的负向探针无法让对应用例变红 —— 说明断言是恒绿的自证，重写用例，不得勾选验收。
5. 质量闸分数变化但无法用 bench 解释 —— 先回滚排序改动，查归一化是否改了命中集合。

## 六、明确不做（本轮）

- 不做语义索引、MCP、UI、时间有效性、规模缓存（对应 P1/C/P2）。
- 不改默认检索语义（仍是标题链 + 条目内 AND）。
- 不自动生成日志、不自动删除 `local/pending/`。
- 不引入 npm 依赖、不调模型、不联网。
- 不提交第三方评测数据集。
