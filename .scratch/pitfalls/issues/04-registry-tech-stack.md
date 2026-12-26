# 04：登记册技术栈——INDEX 栈标签与 projects.md 技术栈列

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 让 `~/.keep-one-memory/projects.md` 每行带主技术栈标签（如 `rust · gpui`、`java · vue`），作为跨项目同栈识别的事实投影；事实源仍是项目 `INDEX.md` 的 `## 技术栈`。

对应 spec：`../spec.md`「登记册技术栈」。

## 目标

1. `templates/project/INDEX.md` 的 `## 技术栈` 顶部新增 `- 栈标签：<2–4 个标签>` 占位；标签规范：小写字母数字连字符，`·` 分隔，例 `rust · gpui · sqlite`。
2. `templates/global/projects.md` 表尾追加「技术栈」列（`| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 | 技术栈 |`），保持既有列索引不变（活跃仍在 `cells[6]`，技术栈为末列 `cells[7]`）。
3. `registry.mjs` `registerProjectLocked` 生成行时从 `INDEX.md` 读取栈标签（缺失退回解析「语言 / 运行时」首词 + 框架行反引号标识符，最多 4 个；仍无则 `-`）写入末列，超长截断；`touchActivity` 同步列数判定（兼容旧 6 列行，遇旧行就地升级重建）。
4. `registry-read.mjs` 解析：旧 6 列行按 `stack: []` 读；新 7 列行解析 `stack` 数组 / 原串；`inspectRegistry` 带出。`doctor` 增体检：列数异常、技术栈为空（提示补 INDEX 栈标签）、INDEX 栈标签与登记册不一致（漂移）。
5. 文档：`references/memory-architecture.md` 更新 `projects.md` 职责与列说明；`references/command-reference.md` 的 `init` / `doctor` 说明补一句。

## 验收标准

- [x] 新 `kom init` 后登记册行含技术栈（带栈标签的 INDEX 精确投影；无栈标签时降级解析或 `-`，不阻断）。
- [x] 旧 6 列 `projects.md` 可正常读取与活跃刷新，刷新后升级为 7 列且不丢信息、不把日期写进定位列。
- [x] `kom doctor` 能报列数异常 / 技术栈缺失 / 漂移；新增自测组。
- [x] 不改 `platform` / 路径引用语义；`COMPAT` 既有 `projects.md` 相关自测全绿。

## Answer

2026-12-26 卡 04 完成（自测组 284：59 断言通过；全量 `npm test` 6655 通过 / 0 失败；`npm run check` 222/222 通过）：

- **模板 / 投影**：`templates/project/INDEX.md`「## 技术栈」顶部增 `- 栈标签：<…>`；`templates/global/projects.md` 表头扩为 7 列（末列「技术栈」）。`registry.mjs` `registerProjectLocked` 由 `projectStackInfo(memDir)` 取标签（显式 `- 栈标签：` 优先，小写化 / 去重 / 最多 4 个；缺失降级「语言 / 运行时」首词 + 框架行反引号标识符；仍无 `-`）写入末列，表头旧 6 列同步升级。
- **旧行兼容**：`registry-read.mjs` `parseRegistry` 记录 `cols`、`stackRaw`、`stack`（旧 6 列无末列 → `stack: []`），`inspectRegistry` 行直接带出；`touchActivity` 对 7 列行只刷新 `cells[6]` 并保留末列（空则补技术栈），遇旧 6 列行就地升级：保留 remote / 记忆目录 / 定位、刷新活跃列并补技术栈列，同时升级旧 6 列表头（不把日期写进定位列）；列数异常行仍落到 `registerProject` 整行重建。
- **doctor**：`registryDrift` 增 `kind:'stack'`（INDEX 显式栈标签与登记册技术栈不一致报漂移，提示重跑 `kom init`）；globalSection 增列数异常（块内活跃 / 待初始化行 `cols !== 7`，caution）与技术栈为空（7 列行 stack 为空，info 级提示补 `- 栈标签：`，不污染新 init 项目体检告警计数）。
- **文档 / 自测**：`references/memory-architecture.md` 与 `references/command-reference.md` 的 `init` / `doctor` 说明同步；`CHANGELOG.md` `[未发布]` 登记。新增自测组 284（显式投影 / 归一化去重限 4、降级解析、旧 6 列 doctor 列数异常与 focus 就地升级、技术栈为空 / 漂移与 init 收敛、`inspectRegistry` 解析）；既有组 40 / F-04 的列数断言随 7 列更新。

## Comments

- 2026-12-26：技术栈为空最初用 `caution` 导致既有 doctor 告警计数类用例（组 110 / 140 / 160）变红——新 init 模板 INDEX 本就是空标签，最终改 info 级提示（不进 `!` 与警告计数），仍保留文案与行号；列数异常 / 技术栈为空的信息行不列项目名（只给 `projects.md:行号`），避免 K-D03「嵌套项目不出现在输出」的既有断言被新提示误伤。
- 2026-12-27：复审修复——`touchActivity` 的 7 列判别从「`cells.length === 9`」收严为 `isSevenColRow(cells)`（`cells[6]` 必须 `YYYY-MM-DD`、`cells[7]` 为空 / `-` 或全部合法 `normalizeStackTag` token），防旧 6 列内嵌 `|` 劈出的 9 元素坏行被当成 7 列把日期写进定位文本；不匹配者落 `registerProject` 整行重建。技术栈标签解析拆出独立只读模块 `scripts/lib/stack.mjs`（依赖仅 `base`），`registry-read.mjs` 再导出兼容既有导入；组 117 白名单登记 `stack: ['base']` 与 `registry-read → stack`、`defense → base`；组 284 增 9 元素劈列坏行回归（重建后单行 / 7 列 / 日期与技术栈不串列）。
