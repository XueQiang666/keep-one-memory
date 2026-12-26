# 05：跨项目借鉴——kom pitfall borrow

Status: resolved
Type: task
Blocked by: 01, 04
优先级：P2

**要构建什么：** 用登记册技术栈标签找到相似项目，把对方项目层 `pitfalls/*.md` 的坑按需列出来，并由用户显式拷贝进当前项目（带来源），不共享文件、不写对方项目。

对应 spec：`../spec.md`「跨项目借鉴」。

## 目标

1. `kom pitfall borrow [--tech <slug>] [--from <项目>]`（只读）：读全局登记册 active 行；计算当前项目与各项目技术栈标签交集；按命中标签筛选对方 `pitfalls/*.md` 中条目（技术文件 slug 在交集内或显式 `--from`）；排除当前项目已收录（标题归一化相同 / 已带同来源）；排除 `已修复` / `已废弃`；输出相似项目行（共同标签）与候选摘要（`<项目>/<ID> · 状态 · 标题 · 正解一句`），无命中给计数；来源路径缺失 / 未初始化只跳过并计数。
2. `kom pitfall borrow <项目>/<ID>`：把该条目拷贝进当前项目对应 `pitfalls/<tech>.md`，分配本项目的下一个 ID，写 `来源：<项目> <ID> @<日期>`，证据保留原出处；写锁 + 写前对账 + 写者登记 + lastver 自续；同一条目已拷贝过则拒写并指向本项目 ID；来源不存在 / 不适合（状态非有效）报错退出 1；对来源项目只读、不抢对方锁、不改对方 MEMVER。
3. 上游修复提示：`kom pitfall review`（02 的入口）检查带 `来源：` 的条目，若来源项目同 ID 已标 `已修复`，列 `待复核（上游已修复：<项目> <ID>）`。
4. 可选一行 recall 提示：当前项目与活跃项目有共同标签且对方有未借鉴的有效坑时，输出 `LIKE <项目>（共同标签）：N 条可借鉴 → kom pitfall borrow`（受注入预算约束；无命中零输出）。
5. 文档：`references/command-reference.md`、`references/memory-architecture.md` 写清「坑在项目层、借鉴是带来源拷贝、来源只读」；`CHANGELOG.md` `[未发布]`。

## 验收标准

- [x] 两个沙箱项目（共同标签 / 不共同标签）下 `borrow` 列表正确：同栈可见、不同栈不出现、缺失路径跳过计数。
- [x] 拷贝后当前项目条目带新 ID 与 `来源`、四段内容完整；重复拷贝拒绝；来源项目字节不变。
- [x] 上游标 `已修复` 后 `review` 能列出提示；新增自测组。

## Answer

2026-12-27 卡 05 完成（新增自测组 287，全过；`npm run check` 226/226；全量 `npm test` 6875 通过 / 0 失败；不升版本、未自动提交）：

- **列表 `kom pitfall borrow [--tech <slug>] [--from <项目>]`**（只读）：`pitfalls-read.mjs` 新增 `borrowCandidates` / `borrowHint` / `parseBorrowOrigin`；读全局登记册 active 行（自动排除当前项目自身），当前项目 INDEX「## 技术栈」`- 栈标签：` 与对方技术栈列（列空时降级读对方 INDEX）求交集作相似项目；候选限技术文件 slug 在交集内，显式 `--from` 可指定不限共同标签的来源（`--tech` 再收窄）；排除 `已修复*` / `已废弃` 与当前项目已收录（标题归一化相同，或 `来源：<项目> <ID>` 同来源）；候选按项目名排序，逐条 `<项目>/<ID> · 状态 · 标题 · 正解：<首句 80 字>`；缺失 / 未初始化项目只跳过并分别计数；未登记技术栈给提示且 `--from` 仍可用；`--from` 不在登记册退出 1。`kom.mjs` `KOM_READ_ONLY=1` 放行不带拷贝参数的列表。
- **拷贝 `kom pitfall borrow <项目>/<ID> [--if-ver <指纹>] [--redact]`**：解析 `<项目>/<ID>`（项目名按登记册精确 / 忽略大小写匹配，ID 大写归一化），来源项目只读（不抢锁、不改文件、不动 MEMVER）；来源路径缺失 / 未初始化 / 已归档 / 自身 / 条目不存在 / 状态非 `有效` 均中文报错退出 1；写侧 `lockForCommand` + `assertVersionForWrite`（支持 `--if-ver`）+ 加锁后重读当前项目做同标题 / 同来源重复校验（拒写并指向本项目 ID）+ `readForRewrite` 同锁内重读目标文件 + 密钥扫描 / `--redact` + `markWriter` / `noteVer` / `touchActivity`；新条目分配本项目下一个 ID，保留来源 `范围` 与四段内容（含多行续行），写 `来源：<项目> <ID> @<日期>` 与今日 `首记`、`状态：有效`。
- **上游修复提示**：`reviewPitfalls` 增 `upstream`——带 `来源：<项目> <ID>` 且来源项目同 ID 状态 `已修复*` 的未废弃本项目条目（排除本项目已 `已修复*` / `已废弃`），终端输出 `上游已修复 N 条 → 待复核` 与 `待复核（上游已修复：<项目> <ID>）· <本项目ID> · 标题`，报告 `local/pitfall/<日期>.md` 增 `## 上游已修复（N）` 分区；只读来源项目，`--tech` 过滤一致。
- **recall 一行提示**：`recall` / `boot` 在 `borrowHint` 有命中时输出 `# <kom-memory-data>{"text":"LIKE <项目>（共同标签：<标签 · …>）：N 条可借鉴 → kom pitfall borrow"}</kom-memory-data>`（只计对方 `有效` 且未借鉴条目，取最多项目；无共同标签 / 无候选零输出；提醒层行进入注入预算，压紧可省略）。
- **文档 / 声明**：`references/command-reference.md` 增 `borrow` 两行、`review` 上游提示、`recall` LIKE 说明与踩坑库跨项目借鉴段；`references/recall-protocol.md` 增 `LIKE` 读取条目；`references/memory-architecture.md` 写明「坑在项目层、借鉴是带来源拷贝、来源只读」；`README.md` / `README.en.md` 命令表补 `borrow`；`cli-spec.mjs` 增 `--from` 选项和用法；`CHANGELOG.md` `[未发布]` 登记；只读层白名单 `pitfalls-read` 依赖补 `registry-read`（组 117）。
- **自测组 287**（`scripts/selftests/groups-cu.mjs`）：列表同栈可见 / 不同栈不出现 / 已修复与已废弃排除 / `--tech` 收窄 / `--from` 与无效来源 / 缺失与未初始化跳过计数 / 未登记技术栈；拷贝新 ID + 来源 + 四段完整 + `check` 通过 + 来源字节与 MEMVER 不变 + 重复拷贝（同标题 / 同来源）拒绝 + 非有效状态 / 参数与来源错误 + `--if-ver` 拒写 + 只读模式列表放行拷贝拒收；上游修复前后 `review` 终端与报告；`recall` LIKE 计数随借用递减直至零输出与不同栈零输出。

## Comments

- 2026-12-27：列表采用「显式 `--from` 不限共同标签、无 `--from` 仅共同标签内技术文件」，`--tech` 只作进一步收窄；全局按归一化标题去重候选，避免同一坑在多个相似项目重复计数；recall `LIKE` 仅统计 `有效` 条目（列表仍展示 `待复核` 状态供人工判断，拷贝时严格只收 `有效`）。测试直改记忆文件后 `kom memver` 刷新 last-read，避免 `--if-ver` 缺省校验误拒。`--from` 选项晚于早期 `args.mjs` 白名单接入，经 `cli-spec.mjs` 统一登记，无需修改 `REPEATABLE_VALUE_OPTIONS`。
- 2026-12-27：复审修复——**撤销跨项目全局标题去重**（上条「全局按归一化标题去重候选」已在复审中移除）：`borrowCandidates` 只排除当前项目已收录的标题与来源，不同相似项目的同名候选各自可见，范围回到卡片口径；登记册按名查找收敛为 `findRegistryRow`（精确优先、忽略大小写回退）与 `registryNameList` / `requireRegistryRow`（`borrow` 列表 `--from` 与拷贝共用同一报错出口）；`review` 增「已废弃」分区（带来源条目已废弃后不再催上游、版本漂移分区排除已废弃）。验证：组 287 定向通过，全量 6894/0、check 227/227。
