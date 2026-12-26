# 04：search 检索渐进披露（--index / --show / --around）

Status: resolved
Type: task
Blocked by: 01, 03
优先级：P0

**要构建什么：** 让使用 `kom search` 的 agent 不必再「看到 800 码点片段 → 手动打开文件找行号」：同一条 `search` 命令新增三个挂在既有开关体系里的渐进披露模式——`--index` 看紧凑索引（每条估算 ≤60 token）、`--show <id>` 展开完整单条与元数据、`--around <id>` 看同文件前后邻接条目（`--n` 控制宽度，总量硬顶 ≤10）。三种新模式原生复用卡 01 的 `entryTrust` 状态与卡 03 的数据帧/指令标注；不带这三个开关时，`search` 默认输出保持与基线逐字节一致。

对应 spec：`../spec.md`「实现决策 §3 B2」「用户故事」10–16（P0-3 B2 检索渐进披露）。

落点：`scripts/lib/search.mjs`（`cmdSearch` 参数校验与三个模式渲染分支、id 定位函数、估算 token 与截断收口、观测账分支控制）、`scripts/lib/args.mjs`（`LEGACY_CMD_SWITCHES.search` 与值/布尔白名单）、`scripts/lib/usage.mjs`（手写 search 帮助段）、`references/command-reference.md`（search 小节）、`scripts/kom.mjs` 顶部命令说明注释（如有 search 参数说明）、`CHANGELOG.md` `[未发布]`、新增自测组。不改 `searchMemory` 引擎与排序。

## 目标

1. `search` 支持新开关 `--index`（布尔 flag）、`--show`（带值 `<id>`）、`--around`（带值 `<id>`）、`--n`（带值正整数，默认 2，仅供 `--around`）。
2. `--index`：要求至少一个关键词，支持原有过滤开关（`--scope/--since/--until/--as-of/--all`），每行输出一条紧凑索引（含可复制的完整 id、日期或 `-`、文件标签、裁剪标题），每行估算 token ≤60，结尾给汇总与展开用法提示。
3. `--show <id>`：按完整 `<label>:<fp>` 或裸 `<fp>` 定位条目，输出完整未套 800 码点摘要截断的正文（进 `memoryData` 帧）、元数据、`entryTrust` 状态与指令标注；id 失效/找不到/歧义时非零退出并给明确中文指引。
4. `--around <id>`：返回锚点所在文件 `searchUnits` 序列中前后各 `n` 个相邻条目（含锚点共 `2n+1` 上限，硬顶 ≤10 条），锚点显式标记，保持文档原顺序。
5. 不改动现有默认 search 输出文本、排序、漏检/展示账口径；新模式的观测账严格按规格区分。

## 方案要点

- **参数层纪律（O-05 / `cli-spec.mjs` 增量规则 3）**：`search` 是非试点旧表命令，**不要**把整条 `search` 迁进 `cli-spec.mjs`。在 `args.mjs` 的 `LEGACY_CMD_SWITCHES.search` 里加 `options: [..., 'show', 'around', 'n']`、`flags: [..., 'index']`；并把 `'show'`、`'around'`、`'n'` 加入 `LEGACY_VALUE_OPTIONS`，`'index'` 加入 `LEGACY_BOOL_FLAGS`（或等效让 `VALUE_OPTIONS`/`BOOL_FLAGS` 并集包含它们的位置），保持 `mergeCmdSwitches` 并集与「不丢旧开关」回归测试通过。其他命令传 `--show` 等会被 `assertSwitches` 按命令拒收——加一条负向测试锁死。手写 `usage.mjs` 的 search 段、`command-reference.md`、必要时 README 开关列表同步，过组 28 等对账守卫。
- **互斥与位置参数规则（全部用 `userError` 抛中文错、退出码非 0）**：
  - `--show` 与 `--around` 互斥；`--index` 与 `--show`/`--around` 互斥；`--n` 未配 `--around` 时报错。
  - 存在 `--show` 或 `--around` 时：关键词位置参数必须为空（给了就报错提示「--show/--around 按 id 直取，不需要关键词」）；同时传了 `--since`/`--until`/`--as-of` 也报错提示不适用（`--scope` 可用于缩小定位范围，默认 all，文档写明）。
  - `--n` 解析必须是十进制正整数（`1..10`，默认 2；0、负数、小数、`abc` 一律报错）。
- **id 定位（复用 `unitFingerprint` 与 search 已解析条目集合，不另造索引）**：
  - 定位范围：`findProject(CWD)` + 全局层（与默认 search 同层；`--scope` 限定类别，`--all` 含登记册全部项目层）。
  - 若参数是 `<label>:<fp>`（用最后一个 `:` 切分，避免 label 含冒号）：先精确匹配 label+fp；精确无匹配时，若同 fp 在别的 label 命中唯一则允许命中并在详情里展示实际 label（文件被改名场景）；仍无则报「未找到该 id（条目可能已修改或删除），请重新运行 kom search 获取最新 id」并抛 `userError`。
  - 若参数是裸 `<fp>`（无冒号且非空）：匹配 fp 集合，`0` 条报未找到；`>1` 条不同 unit 时报歧义并列出最多 5 个完整 id（`<label>:<fp>`）供挑选，退出码非 0；`1` 条正常返回。
- **渲染细节**：
  - 估算 token 函数（纯函数便于测试）：`estTokens(s) = CJK码点数 + Math.ceil(非CJK码点数 / 4)`（CJK 区间统一用常用汉字与 CJK 标点主区间常量，函数注释写死口径）。对 `--index` **整行最终字符串**（含 id 段与 `<kom-memory-data>` 包装）断言 `≤60`：超限时先压标题（标题下限 16 码点），再压 label 显示长度，确保极端长路径/长标题也不超 60；实在极端超长 id 时明确记录裁剪或该行仍尽量满足（自测夹具按正常长标题/路径设计，同时对 40 字长中文标题 + 常规文件名做硬断言）。
  - `--index` 单行建议结构：`INDEX id=<label>:<fp> <memoryData>{"text":"<日期或-> · <label> · <标题>"}</kom-memory-data>`（`<memoryData>` 即实际 `memoryData(...)` 返回值；`id=` 在外层方便 `--show` 直接复制，动态标题在帧内；首行给一行固定 `# kom search --index …` 说明与末尾汇总「共 N 处命中，展示 M 条；展开：kom search --show <id>」）。
  - `--index` 条数上限沿用 `SEARCH_MAX_SHOWN`（20）与每文件配额（5），超限时复用原有总上限/文件配额省略计数思路给一行提示。
  - `--show` 块字段：完整 `id：<label>:<fp>`、`路径：...` 与 `行 <start>-<end>`、`状态：<entryTrust 对应状态文案，附加 归档/经验/模板占位 后缀>`、有效期（若有）、指令标注（命中时）、正文（完整 unit 文本不套 `snippet` 的 800 码点截断，整体经 `memoryData` 包裹成一行）。正文进帧前保留原文（`memoryData` 内 JSON 转义保留换行语义，JSON.parse 后完整还原）。结尾给一行 `hit:` 记录提示（复用现有 hit 提示语义）。
  - `--around`：找到 anchor 在该文件 `searchUnits` 中的下标 `idx`（anchor 对象直接用定位到的 unit 引用，找不到同引用时按 fp 找首个同 fp unit），取 `[max(0, idx-n), min(len-1, idx+n)]`；若条数 >10（例如 `--n 10` 配两侧充足邻条），从 anchor 向左右交替取直到满 10 条（保证 anchor 必在内），最后按文档原顺序输出；每块带 id、行号、`状态：`（`entryTrust`）、指令标注、`memoryData` 完整正文，并在 anchor 块首行标 `← 锚点`；若因 10 条硬顶截断了请求宽度，尾部注明 `已按单轮上限 10 条裁剪`。
  - 预算硬顶：三个模式共享 `SEARCH_STDOUT_LIMIT` 输出字节预算保护（`--show` 只有单条时不套 800 码点截断，但若单条本身大到顶破总预算，按 UTF-8 安全边界截断文本并显式输出 `已按输出预算截断（省略 X 字节）`；`--around` 超预算时省略后序块并给省略条数计数提示，沿用默认 search 的「预算省略」表达方式）。所有输出经 `sanitizeTerminalText`。
- **观测账精确区分**：
  - `--index`：与现有 search 同口径走 `recordPresented`（`shownItems` 用实际展示的 `f/fp/r`）与 `appendMetric`（复用现有字段，`q` 仍是关键词，`cmd` 仍 `'search'`，不要往 metrics schema 塞未注册的新必填字段）；零命中且满足原 `missEligible` 条件时照常 `recordMiss`。
  - `--show` / `--around`：不调用 `recordPresented`、不调用 `recordMiss`（按已知 id 取读不算检索展示/漏检）。所有 `KOM_READ_ONLY` 守卫沿用现有 `if (proj && !readOnlyMode())` 结构，只读模式零文件写入（注意默认 search 末尾还有 `noteVer(proj, 'read', 'search')` 也在这守卫内，新模式放在同一守卫块内即可）。

## 验收标准

- [x] **默认逐字节不变**：同一沙箱语料下，`kom search <词>`（不带任何新开关）标准输出与改动前基线逐字节相等（写测试时直接锁死关键多行字面量快照，不依赖卡 03 之后的临时放宽；若与卡 03 锚定更新重叠，以卡 03 合入后的默认格式快照作为本卡不得改动的基线，并在 PR/收尾说明写清基线来源）。
- [x] 参数守卫：别的命令（如 `kom status --show x`、`kom log --index`）传新开关被非零拒收；`search` 旧开关（`--scope/--since/--until/--as-of/--all`）一个不少；互斥矩阵（`--index --show`、`--show --around`、`--index --around`、单独 `--n`、`--n 0`/`--n -1`/`--n abc`、`--show` 带关键词、`--around` 带 `--as-of`）全部非零退出且报错可读；`usage.mjs`、`command-reference.md` 与参数表对账守卫（组 28 等）通过。
- [x] `--index`：多组中英混排与 40 字长标题夹具下，每一条 `INDEX` 结果行按 `CJK + ceil(非CJK/4)` 计算 `≤60`；每行含完整可提取 id；把第一行提取的 `<label>:<fp>` 直接传给 `kom search --show <id>` 能打开同一正文（锁死完整 id 往返）；支持 `--scope decisions` 过滤生效。
- [x] `--show`：构造正文长度 >1500 码点（远超 800 码点）的条目，`--show` 输出经 `JSON.parse` 帧内容后能拿到结尾特征句（证明未套 800 码点截断），包含 `entryTrust` 状态、行号、路径与指令标签（若适用）；改写该条目后拿旧 id 跑 `--show` 非零退出且提示重跑 search；另造两条同内容不同 label 的条目用裸 fp 查时报歧义并列出最多 5 个完整 id。
- [x] `--around`：文件内 8 条有序条目锚点在第 4 条，默认输出 5 条（第 2–6 条）且仅 1 条带 `← 锚点` 标记、顺序与文档一致；同日日志夹具返回时间相邻的日志条目；`--n 10` 时输出总条数恰好 ≤10 且含锚点、带裁剪说明；`--n 1` 输出 3 条。
- [x] 观测账：沙箱中记录运行前 `local/reflect/` 下 `presented` / `misses` 行数，跑 `--show` 与 `--around`（含一个查不到的失败 `--show`）后两者行数均不增；跑 `--index`（有命中）后 `presented` 正常增长；`KOM_READ_ONLY=1` 下三种模式执行成功且 `local/` 与 `.lastver` 相关状态零写入。
- [x] `CHANGELOG.md` `[未发布]` 的 `### 新增`（保持 新增 → 变更 顺序，不留 `（暂无）`）记录三个 search 渐进披露开关；命令参考与帮助文案完整；新自测组注册连续，`npm run check` 与全量 `npm test` 通过；不升版本、不自动提交。

## 风险与边界

- **不碰度量通道**：`searchStrict` / `searchMemory` 签名与引擎行为完全不改，bench / `reflect --eval` 分数不受任何影响。
- **预算与锚定**：`--index` 的 60 token 是估算口径而非精确 tokenizer（零依赖原则），测试只断言规格写死的确定性公式，不引入第三方分词包。
- **与卡 05 独立**：本卡不改写侧 `loops/prefs/harvest/handoff`，与卡 05 可先后任意顺序落地（都已完成卡 03 后解锁）。

## Comments

- 2026-12-26：由 `../spec.md` 经 `/to-tickets` 拆出；测试接缝已由用户确认。阻塞于卡 01（`entryTrust` 状态复用）与卡 03（数据帧输出契约、指令标注函数与默认块基线），避免本卡先写裸排正文再被卡 03 返工重包帧。


## Answer

- `scripts/lib/search.mjs` 新增 `estTokens`（CJK 码点 + ceil(非CJK/4)）、`collectSearchTargets`（从 `searchMemory` 抽出的同源目标枚举）、`idCandidateRows`/`locateById`（`<label>:<fp>` 精确或唯一 fp 改名回退、裸 fp 歧义列最多 5 个完整 id）、`indexRowLine`（标题下限 16 码点再压帧内 label，外层 `INDEX id=<完整 id>` 始终可复制，整行 ≤60 token）、`renderShowOutput`（完整正文进帧不套 800 码点，顶破 12000B 按码点安全截断并报省略字节数）、`renderAroundOutput`（默认 n=2、硬顶 10 条、锚点标 `← 锚点`、请求宽度 >10 时注明裁剪）。
- `cmdSearch` 前置互斥/位置参数/`--n 1..10` 校验；`--index` 复用默认搜索与 `presented`/`metrics`/`misses` 观测账；`--show`/`--around` 不记 `presented`/`misses`/`metrics`，仅在非只读且有项目时 `noteVer`；默认输出路径原样保留（组 277 以卡 03 格式多行字面量快照锁死逐字节相等）。
- `args.mjs` 旧表 `search` 增 `show/around/n` 与 `index`，全局白名单同步；`usage.mjs`、`kom.mjs` 头注、`references/command-reference.md`、`CHANGELOG.md` 已更新；新增自测组 277。
- 验证：组 277 先红后绿，`277||28||78||117` 退出码 0。整批最终统一跑全量 `npm test`。
- 2026-12-26 双轴 review 收尾：`--show` 补输出 `标题：` 标题链与解析到的显式信任标签（进帧，`entryTrust` 返回值附带同源 `tags`）；文件改名回退命中时 `--show`/`--around` 输出「文件标签已变更（原 …，现 …）」说明；`--around` 首块超预算时按码点安全截断并显式报省略字节数（非锚点超大块省略并计数、锚点前预留最小块预算），不再突破 `SEARCH_STDOUT_LIMIT`；默认块状态串与渐进模式共用 `progressiveState`；组 277 补断言，文档与 CHANGELOG 已同步。
