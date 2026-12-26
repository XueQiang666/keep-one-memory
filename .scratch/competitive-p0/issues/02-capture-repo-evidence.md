# 02：capture 证据扩域（repo 段）与未收尾率隔离（B1）

Status: resolved
Type: task
Blocked by: 无
优先级：P0

**要构建什么：** 当上一场会话只改了代码、没写任何共享记忆时，kom 的散场机械层也能留下仓库活动证据（改了哪些路径、几笔提交、哪个分支），并在下一次 `recall`/`boot` 点名提醒「上次改了 N 个代码文件、M 个提交，但没有写共享记忆」。同时保证这份代码证据**不污染**既有的「记忆未收尾率」分母与 `flushed/unflushed` 判定，不存 diff/正文，只落 `local/pending/`，可用配置关闭或用 `--drop` / `--wrapup-ok` 清理消音。

对应 spec：`../spec.md`「实现决策 §2 B1」「用户故事」1–9（P0-1 B1 证据扩域）。

落点：`scripts/lib/capture.mjs`（repo 活动采集、hook `touched` 门槛、payload 组装、`pendingNote` / `unclosedNote` 提示与自清判定）、`scripts/lib/pending.mjs`（`summarize` 排除纯代码活动场并单列 `repoOnly`；必要时补读侧小工具）、`config.defaults.json`（开关与忽略清单默认值）、`references/command-reference.md` / `references/capture-rules.md`（或记忆卫生对应 capture 小节）、`CHANGELOG.md` `[未发布]`、新增自测组。

## 目标

1. hook 散场 `capture` 与手工 `kom capture` 在原有 `files` / `commits`（共享记忆内）之外，生成可选 `repo` 段记录非共享记忆目录的代码文件变更与非记忆提交。
2. 纯代码活动会话（`files`/`commits` 为空、`repo` 非空）也会落 pending 记录；下次开场在没有对应补写日志且未消音时，给出带具体文件数、提交数与少量示例文件名的补写提醒。
3. `summarize` 的 `flushed/unflushed/unknown/ambiguous/judged/rate` 口径不受纯代码活动场影响（从原计数中排除），另在返回对象新增 `repoOnly` 数量字段；旧字段名和计算逻辑对原有记录保持不变。
4. 原有 `--drop <日期>`、`--wrapup-ok` 消音、14 天超期统计、按 `session_id` 分场互不覆盖、缺 `sessionStart` 判 `unknown` 等契约全部保持。

## 方案要点

- **`repo` 数据结构（加进 pending payload 的可选字段，记录格式版本 `v` 保持 2，因为旧读侧忽略未知字段）**：
  - 形如 `{ files: [{ path, deleted? }], commits: [{ h, subject }], branch, fileCount, commitCount, truncated }`。
  - `path`：相对仓库根的正斜杠路径。排除 `memDir` 内已计入 `files` 的路径、排除记忆层 `local/` 与点目录/点文件，再按配置忽略前缀过滤。文件列表上限 40 条（截断前总数写 `fileCount`），`commits` 上限 10 条（截断前总数写 `commitCount`），`truncated` 表示任一列表触顶。
  - `commits`：非 memDir 路径的 git log 提交（复用 `gitRun`，注意 `keepRaw` 与 porcelain 列偏移，重命名路径要解析 `->` 后的新路径并避免把 `local/` 算进去）；hook 模式若有本场 `sessionStart`，用 `sessionStart + 1000ms` 起算（与既有 `commitsSince` 同秒偏移规避一致），否则退化为当日 `00:00:00`；`subject` 截断到 80 码点。`branch` 取当前分支名（取不到给 `''`）。
  - 采集默认忽略前缀：`node_modules/`、`dist/`、`build/`、`.git/`（其余构建产物目录可放默认列表里，全部从 `config.defaults.json` 的 `string-list` 参数读，代码里不写同义默认字面量，守组 78）。
  - 非 git 仓库（`gitRun` 返回 null）：`repo` 为空集合（`files: [], commits: [], branch: '', fileCount: 0, commitCount: 0, truncated: false`）或省略，读侧统一按 0 处理；**不要**对整个仓库根做递归 mtime walk（性能与误报不可控），原有 memDir mtime 兜底保持不变。
- **落证门槛与「纯代码场」派生**：
  - 手工 capture 原 `if (!files.length && !commits.length) return` 改为三项（含 `repo` 命中）全空才返回。
  - hook 模式原「本场无共享记忆写入（`!touched`）直接 return」分支改为：`touched` 为 false 但 `repo` 非空时继续落记录（不带共享记忆 `unflushed` 结论，只记 repo 活动证据）；`touched` 为 false 且 `repo` 也为空时仍 return（纯问答/无代码活动场不产噪声）。
  - 「纯代码活动场」在读侧单点派生：如 `hasShared = files.length > 0 || commits.length > 0`，`hasRepo = repo.fileCount > 0 || repo.commitCount > 0`（兼容读旧记录无 `repo` 字段时 `hasRepo=false`）；`!hasShared && hasRepo` 即纯代码场。不要在 payload 里维护一份容易和数组长度不一致的冗余布尔值。
- **判定与提醒**：
  - `judgeDay(records, logMtime)` 函数本身不改；`summarize` 聚合前先用上述派生把纯代码场从 `flushed/unflushed/unknown/ambiguous` 与 `judged/rate` 中剔除（注意它们的 verdict 值仍可由 `judgeDay` 给出，但计数跳过它们），累加进 `repoOnly` 返回。
  - `pendingNote`（今日无日志）与 `unclosedNote`（跨日窗口）双读新会话记录与旧 legacy 文件时，识别纯代码场（legacy 手工记录若带非空 `repo` 且无当日日志也纳入当日提示，口径写清）：输出一行专用提示，包含真实 `fileCount`、`commitCount`、最多 2 个示例文件名（长路径裁剪）以及 `kom log "<摘要>" --focus "<下一步>"` 与不补则 `kom capture --drop <day>` 指引。
  - **安全进帧**：这条提示行因为含磁盘文件名（攻击者可用文件名写 `</kom-memory-data>` 或指令话术），整条动态内容必须用 `memoryData` 包裹（固定中文模板放进 `text` 字段里），这样 `injection.mjs` 的 `linePart` 会自动把它归入 `data` 分区计预算；固定前缀 `# ` 或普通行形态选定一种（不要伪装成不可省略的必读行）。一场/一天最多出一条 pending 提示：若同时存在「共享记忆未收尾」与「纯代码活动」，优先报原有共享记忆未收尾（或在同一帧文本里合并两行说明），绝不连发两条刷屏。
  - **自清**：对应日期日志 `mtime >= record.lastAt`（或当日已写日志满足原判定条件）时，纯代码活动提醒不再出现；物理清理仍交给既有 `cleanupFlushedPending`（只清判为 `flushed` 的原记录，**不要**为了清纯代码场改坏 `flushed` 判定逻辑，或若要清理须写独立的精确条件并经测试）与 `capture --drop`。
  - `wrapupDismissed(proj)` 消音对两类提示同样生效；`KOM_READ_ONLY=1` 时 capture 不写盘、recall 只读。
- **文档与守卫**：`config.defaults.json` 新增参数（建议 `capture.repoEvidence` bool 默认 `true`、`capture.repoIgnore` string-list 给默认忽略目录）会撞组 78 参数计数断言，同步更新该计数；命令参考写清 `repo` 段只存元数据、只在 `local/`、可关可清；`kom.mjs` 顶部 capture 注释如有相关描述一并核对。

## 验收标准

- [x] 沙箱 git 项目完整链路：`boot`/`recall` 落开场时间 → 修改 2 个代码文件并提交 1 笔非 memDir commit（不碰 `.keep-memory` 共享文件）→ 模拟宿主 hook JSON（带 `cwd`、`session_id`）跑 `kom capture --hook` → 对应会话 pending JSON 含 `repo`，其中 `files` 不含 memDir 路径、`fileCount`/`commitCount` 准确 → 跑 `kom recall` 与 `kom boot` 均输出一条含 `2` 个文件、`1` 笔提交计数且带 `<kom-memory-data>` 包裹的提醒行。
- [x] `INJECT` 计量断言：提醒行的字节计入 `data` 分区（`linePart` 归类验证），总注入仍在预算策略内；帧内 JSON 的 `text` 解析后能看到提示全文，恶意文件名含 `</kom-memory-data>` 时被转义为 `\u003c` 无法闭合标签。
- [x] 纯代码场存在时 `status` 未收尾率（或 `summarize` 直接断言）的 `judged`、`unflushed`、`rate` 与没有该记录时完全相同，`repoOnly` 计数为对应场次数；混合场（同场既改共享记忆又改代码）仍按原口径判 `unflushed`/`flushed`，且开场只出原有共享记忆提示、不重复出代码提醒。
- [x] 默认忽略生效：只改 `node_modules/x.js`、`dist/a.js` 时不产 `repo` 证据且不落纯代码场记录；把 45 个非忽略代码文件弄脏时 `files.length === 40`、`fileCount === 45`、`truncated === true`；非 git 仓库手动 `capture` 不报错且原有 memDir 证据行为不变。
- [x] 自清与出口：写当日日志后下一场 `recall` 不再出现纯代码提醒；`kom capture --drop <今天>` 删掉含 repo 段的当日目录；`kom status --wrapup-ok` 消音期间不提示；`KOM_READ_ONLY=1` 下相关只读路径零文件写入。
- [x] `sessionStart` 配不上的会话仍记 `sessionStart: null`、不借用其他会话 `bootTs`（若落 repo 记录，`judgeDay` 原判定仍为 `unknown` 且被 `summarize` 排除到 `repoOnly`）；组 78 参数计数与新参数校验通过。
- [x] `CHANGELOG.md` `[未发布]`（替换 `（暂无）` 占位）在 `### 新增` 记录 capture 仓库活动证据能力；文档同步；新自测组注册（从现读最大组号顺延），`npm run check` 与全量 `npm test` 全绿；不升版本、不自动提交。

## 风险与边界

- **git 提交归属精度**：`--since` 秒级精度与并行多会话交错是已知近似（与既有 `commitsSince` 口径一致），宁可在边界多算一笔同秒提交，也不要把 `sessionStart` 缺失时借别的会话时间当精确值。
- **提示刷屏**：多个历史未收尾纯代码场同时存在时，提示要聚合或只点名最近一场 + 总数（与现有 `unclosedNote` 一次只念最相关一场的风格一致），不能在 recall 里滚屏列 7 天所有未写日志的代码改动。
- **本卡不含 B9**：不存 `transcriptPath`、不读宿主会话 JSONL、不存 diff 内容。

## Comments

- 2026-12-26：由 `../spec.md` 经 `/to-tickets` 拆出；测试接缝已由用户确认。本卡不依赖 `entryTrust` 或 `defense`，可与卡 01 并行先后落地；若与卡 03（数据帧）同时改 recall 输出，按「含 `memoryData` 行归 `data` 分区」既有机制自然兼容。

## Answer

2026-12-26 完成（TDD 组 275，相关回归组 28/78/110/137 全过；整批收尾再统一跑全量 npm test）。

- `capture.mjs`：新增 `collectRepoEvidence`（`repo` 段 `v:2` 可选字段：非 memDir、非点路径、按 `capture.repoIgnore` 前缀过滤，`--untracked-files=all` 取工作区脏文件 ∪ 本场/今日非记忆提交触及文件，上限 40 + fileCount/truncated，提交上限 10 + commitCount + subject 80 码点，branch；hook 脏文件按 `mtime >= sessionStart` 过滤，提交 `--since` 用 `sessionStart+1s`；非 git 返回空 repo 不扫仓）。落证门槛：hook 未 touched 但 repo 非空仍落记录（payload `files:[]`/`commits:[]`、`unflushed:false`、只记 repo 证据）。`pendingNote`/`unclosedNote` 优先原共享记忆提示，纯代码场给一条带 fileCount/commitCount 与最多 2 个示例路径的 `代码活动未收尾` 文案（由 `recall`/`boot` 外层 `memoryData` 包帧进 data 分区并转义尖括号；日志 mtime ≥ lastAt 自清、`wrapup-ok` 消音、`--drop` 可清）。
- `pending.mjs`：导出 `isRepoOnlyRecord` 派生单点，`summarize` 将纯代码场从各 verdict 计数/total/judged/rate 排除并单列 `repoOnly`。
- `config.defaults.json` 新增 `capture.repoEvidence`（首个 `bool` 类型参数，config.mjs 原生支持）与 `capture.repoIgnore`（string-list），组 78 参数计数 58 → 60。
- 文档：`command-reference.md` capture 行、`capture-rules.md` 新增 repo 小节；`CHANGELOG.md [未发布] ### 新增` 已记。未升版本、未提交。
- 2026-12-26 双轴 review 收尾：`cleanupFlushedPending` 对纯代码活动场只在日志 mtime ≥ `lastAt` 时清理（场中较早日志不再被误判为共享记忆已收尾而提前删证据，共享记忆记录照旧按 `flushed` 清理）；`capture.repoIgnore` 默认列表补 `coverage/`、`target/`、`__pycache__/`；组 275 补清理纪律与默认忽略回归，文档与 CHANGELOG 已同步。
