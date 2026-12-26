# 02：status 计算返回结构化结果，渲染与摘要共用（C1）

Status: resolved
Type: task
Blocked by: 无
优先级：P0

**要构建什么：** `kom status` 一次计算产出结构化状态条目（`{ level, text }`），缺省摘要与 `--metrics` 全量输出都消费这一份，删掉「先打印成文本、再把文本按前缀/正则解析回来」的 `statusSummary(capturedText, proj)`；顺手把 status 路径里 import 时冻结的 `CWD` 换成 `process.cwd()`。

对应卡：`./01-deepening-priority.md` C1；来源 2026-12-26 架构评审。前置：卡 01 已选定 C1。

## 目标

1. 新增结构条目模型与收集器：`collectStatus(args)` 跑完四节，返回 `{ proj, entries, exitCode? }`，**不打印、不改 `process.exitCode`**。
2. 新增渲染器 `renderStatusEntries(entries)`，逐字节还原全量输出：`title` / `dir` 走原始 `console.log`（不过 sanitize）；`ok` → `✓ `、`info` → `  `、`warn` → `! `，文本过 `sanitizeTerminalText`（与 `output.mjs` 原语同口径）。
3. `statusSummary(status)` 只接结构化结果（`{ entries, proj }`），不再接收文本；`cmdStatus` 不再 `captureStdout(() => renderStatus())`。
4. `collectStatus` 用 `process.cwd()` 找项目；`recall.mjs` 不再出现 `findProject(CWD)`（`boot.mjs:96` 运行期 `chdir` 后冻结值会指错目录）。
5. 行为零变化：缺省摘要 ≤10 行、告警优先级排序与截断、`--metrics` / `--cross` 全量输出、无项目层退出码、`--wrapup-ok` 消音、`noteVer` 读登记全部不变。

## 方案要点

- 条目 `level`：`title | dir | ok | info | warn`。`title` / `dir` 不入 sanitize（拆分前就是裸 `console.log`），其余入队前 sanitize（等价原 `info/ok/warn`）。
- 四节（`statusGlobal` / `statusProject` / `statusSignals` / `statusQueues`）改为写 `ctx.log`，**返回值不变**（组 192 守卫的 `return { today }` 与 `return { mv, terms, ... }` 保留）。
- 摘要取行改为按条目 `level + 前缀`；跳过集合按 `text` 判定，保持与原字符串 skip 集合等价（重复行同时跳过）；`✓ ` 行按前缀排除 `globalOk` / `projOk`，与原先 `startsWith('✓ ' + ...)` 同义。
- 保留 `runSections([statusGlobal` 字面（组 183 守卫）与 `cmdStatus` < 60 行（组 183 守卫）。

## 验收标准

- [x] `kom status` 缺省输出与 `--metrics` 输出与改造前逐字节一致；G231 既有断言（≤10 行、真待办/快照拆分、仪表行口径、退出码、doctor 不受影响）全绿。
- [x] G231 ⑤ 的合成输入改为结构化条目（不再喂文本）；`statusSummary` 不再接收字符串。
- [x] `recall.mjs` 无 `captureStdout(() => renderStatus`、无 `statusSummary(cap.text`；status 路径无 `findProject(CWD)`。
- [x] 新增自测组 280：结构化条目直接驱动摘要（不经过文本）；render 与 summary 同源（同一 `entries`）；源码守卫钉住 CWD 用 `process.cwd()`；摘要跳过/排序语义（重复告警行同时跳过、优先级排序、截断）。
- [x] `npm run check` 通过；全量 `npm test` 不引入新失败；`CHANGELOG.md` `## [未发布]` 记录（`### 变更`）。

## Answer

2026-12-26 完成（TDD 组 280，受影响组 117/183/192/222/231/254/274/277/279 全过；全量 npm test 6306 通过 / 0 失败；版本仍 0.1.11、未提交）。

- `scripts/lib/recall.mjs`：新增 `createStatusLog`（`title|dir|ok|info|warn` 五级，`title/dir` 原样、其余入队前过 `sanitizeTerminalText`）、`renderStatusEntries`、`collectStatus(args)`（一次跑完四节，返回 `{ proj, entries, exitCode? }`，不打印不设退出码）；`renderStatus` 删除；`statusSummary(status)` 改为消费 `{ entries, proj }`，取行按 `level + 前缀`、跳过集合按文本判定（重复行同跳，与原字符串 skip 同义）；`cmdStatus` 改 `collectStatus` 一次计算、两种消费（`--metrics/--cross` 走 `renderStatusEntries`，缺省走 `statusSummary(res)`）。
- 四节（`statusGlobal`/`statusProject`/`statusSignals`/`statusQueues`）输出改写 `ctx.log`，`return` 结构不变（组 192 守卫保留）；`runSections([statusGlobal` 字面与 `cmdStatus` < 60 行（组 183 守卫）保留。
- CWD：`collectStatus` 用 `findProject(process.cwd())`，`recall.mjs` 不再有 `findProject(CWD)`（`cmdRecall` 的 `opts.cwd || CWD` 不动，本次范围只到 status 路径）。
- 行为零变化：同沙箱下 `status` / `status --metrics` / 无项目层 / 无全局层四组输出逐字节一致，退出码一致（0/0/0/1）。
- 测试：新增 `scripts/selftests/groups-cn.mjs`（组 280，11 条：源码形态、条目驱动摘要与排序/跳过语义、条目内换行不被重解析、字符串输入不再被解析、CLI 摘要与全量同源、import 后 chdir 仍能找到项目），已注册进 `scripts/selftest-groups.mjs`；组 231 ⑤ 改为结构化条目输入。
- `CHANGELOG.md` `## [未发布] ### 变更` 已记。
