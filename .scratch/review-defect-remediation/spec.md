# 复审缺陷排期修复（2026-12-19）

Status: resolved

- 来源：外部独立复核清单（代码 Bug 7 条 + 架构 A1–A8），经本次逐条代码级复核后收敛为本排期；**本文件只落排期，不改代码**，实施时由 `/to-tickets` 拆卡。
- 关联：`.scratch/kom-usage-review/spec.md`、`docs/plan/2026-12-13-overdesign-remediation-roadmap.md`、`.scratch/kom-optimization/spec.md`。
- 口径：每条带复核结论、定位、修复方向与验收；复核判为误报或描述有偏差的在正文显式标注，不计入修复。

## 拍板结论（2026-12-19）

- **B2**：选 **B**——实现 `--dir` 与 `--path` 同用（名称取 `--dir`、路径筛选取 `--path`）。
- **B6**：走**显式白名单**——`package.json` 的 `files` 用白名单 + 负向模式收窄，自测守卫对齐 `DEV_ONLY_PREFIXES`；不采用 `.npmignore`。
- **架构 A1–A8**：另开排期，本文件不展开。
- **B7b**：只记录备查，不安排加固。

## 实施结果（2026-12-19）

- P0 全部完成：B5（删重复 `const ap`）、B1（`countLessonItems` 走 `fenceStates` / `sectionTitle` / `ITEM_LINE_RE`）、B3（`capture.currentFocus` 走 `firstOpenItem`，`firstOpenItem` / `capture.sectionLines` 接入围栏）、B2（同用实现，`byPath` 用 `rootOf(rawPath)`、`byName` 用 `--dir` 名；未命中文案分同用）。
- P1 完成：B4（`STATUS_TEXT` 文案单点 + `prefs.mjs` 前缀常量 + 摘要 10 行硬上限）、B6（`package.json files` 白名单 + 负向模式；`npm pack --dry-run` 125 文件 / 0 dev-only；组 195 增白名单守卫）。
- P2：B7b 仅记录，未改代码；架构项未动。
- 同步文档：`references/command-reference.md`、`scripts/lib/usage.mjs`、`scripts/kom.mjs` 顶部注释的 forget 同用说明。
- 验证：`npm run check` 177/177；定向组 96/117/122/195/210/213/231 全绿；全量 `npm test` 5332/0；`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · `1962715920c2`）。版本未升，变更记入 `CHANGELOG.md` `## [未发布]` 的 `### 修复`。

## 复核结论总表

| 编号 | 缺陷 | 定位 | 复核结论 | 处理 |
|---|---|---|---|---|
| B1 | `countLessonItems` 围栏识别错误且只认无序列表 | `scripts/lib/wrapup.mjs:79-91` | **确认，已复现** | P0 |
| B2 | `forget --dir/--path` 注释与实际行为自相矛盾 | `scripts/lib/registry.mjs:188-205` | **确认矛盾；"死分支"说法不成立** | P0（先拍板） |
| B3 | `capture` 列表/勾选框解析与结构单点分叉 | `scripts/lib/capture.mjs:140-157` | **部分确认：仅 `currentFocus` 漏有序** | P0 |
| B4 | `statusSummary` 反向解析自身渲染文本 | `scripts/lib/recall.mjs:706-770` | **主体确认；11 行边界当前不可达** | P1 |
| B5 | `global-tidy` 重复声明 `const ap` | `scripts/lib/global-tidy.mjs:76-80` | **确认** | P0 |
| B6 | `package.json files: ["scripts/"]` 打进开发设施 | `package.json:12-23` | **确认，已实测 `npm pack`** | P1（先拍板） |
| B7a | `search.snippet` UTF-16 偏移与码点混算 | `scripts/lib/search.mjs:140-157` | **未复现，疑误报** | 划掉，不修 |
| B7b | `memSignature` size + round(mtimeMs) 可能漏检 | `scripts/lib/memory.mjs:57-59` | **确认，低概率** | P2 记录备查 |

## 修复排期

### P0 本批（正确性 / 小改动）

#### B1 — 结论条目计数走结构单点
- **位置**：`scripts/lib/wrapup.mjs:79-91`（`countLessonItems`），消费方 `lessonGap`、`lessonStats`。
- **复现**：`~~~` 围栏内含 ```` ``` ```` 行与 `- 假结论` → 返回 2；`1. 结论一 / 2. 结论二` → 返回 0；普通 `- 结论一` → 1。
- **根因**：`fence = !fence` 逐行翻转，不区分围栏字符/长度/缩进/嵌套；条目只认 `^-\s+\S`。`scripts/lib/markdown.mjs:131-181` 已有 `fenceStep` / `fenceStates` / `SECTION_TITLE_RE` / `ITEM_LINE_RE`（`^(?:-|\d+\.)\s+`）。
- **修复方向**：围栏判定改调 `fenceStates`；标题与条目匹配改用 `markdown.mjs` 单点（建议新增一个可复用的「分区内条目行」助手，避免其它模块再手写）。`## 结论` 前缀匹配保持现行语义（`## 结论 / 踩坑` 与 `## 结论` 都算）。
- **验收**：上述三个复现输入断言正确；`~~~` 内 ```` ``` ```` 不翻转围栏；有序条目计入；`wrapupNote` / `lessonStats` 回归；新增或扩展自测组。

#### B3 — 当前焦点解析走 `OPEN_CHECKBOX_RE`
- **位置**：`scripts/lib/capture.mjs:140-157`。
- **复核修正**：`nextItems`（:152-157）正则实际已接受有序 `1.` 与 `[~]` 行（`\d+\.\s*` 与 `\S` 兜底）；只有 `currentFocus`（:146-150）只认 `- [ ]`，把分区改成 `1. [ ]` 会漏取；且 `sectionLines` 调 `sectionBounds` 未传 `fenced`，围栏内伪标题可能被切入。
- **修复方向**：`currentFocus` 改用 `markdown.mjs` 的 `OPEN_CHECKBOX_RE`（或 `firstOpenItem`）；同时让 `sectionBounds` 在 capture 路径带 `fenceStates`（若在 `firstOpenItem` 内部统一处理围栏更佳，可一并消掉其它调用方的同类隐患）。
- **验收**：`1. [ ] 做A` 能取到焦点；`- [ ] 做A` 行为不变；围栏内 `## 当前焦点` 不被切入；定向自测覆盖。

#### B5 — 删除重复 `const ap`
- **位置**：`scripts/lib/global-tidy.mjs:77`（外层，其后未使用）与 `:80`（内层 shadow）。
- **修复方向**：删外层或内层任一，保留一个声明。
- **验收**：`global-tidy` 相关自测组不变，行为零变化。

#### B2 — `forget` 双开关二选一收口（先拍板）
- **位置**：`scripts/lib/registry.mjs:188-205`；关联 `:207-208`、`:218-222`、`:228-229`、`:272`。
- **复核事实**：
  - `:203-205` 在入口直接拒绝 `--dir` + `--path` 同用，但报错文案（`:204`）在解释同用语义，`:189-191` 注释承诺「与 --dir 同用时名字取 --dir、筛选取 --path」。
  - `rawPath && !raw` 分支（`:222`、`:229`、`:272`）是**只给 `--path`** 的正常路径，并非死分支。
  - 即使删掉 throw，同用也不能按注释工作：`root = rootOf(raw || rawPath)` 同用时取的是 `--dir` 的 root，`byPath` 用它比较，`--path` 被忽略。
- **拍板选项**：
  - **选项 A（推荐）**：保留拒绝，删掉 `:189-191` 的同用承诺，把 `:204` 文案改为明确的互斥说明（按名退册用 `--dir`，按路径退册用 `--path`）。
  - **选项 B**：真正实现同用（`byPath` 用 `rootOf(rawPath)`，名字取 `--dir`），并补齐同用自测。
- **验收**：注释、报错文案、分支语义三者一致；`kom forget --dir . --path .` 输出与选定方案一致；`--dir` / `--path` 单用回归。

### P1（拍板后实施）

#### B4 — `statusSummary` 与渲染文本的脆弱耦合
- **位置**：`scripts/lib/recall.mjs:706-770`；渲染源在同文件 `:781` 起。
- **复核事实**：靠 `✓ ` / `! ` 前缀和 `全局记忆就位`、`项目文件齐全`、`MEMVER `、`最近日志：`、`接力棒`、`天对话确认代批` 等固定措辞反解析；任一句 warn 文案微调即静默失配。
- **行数边界修正**：`room = Math.max(0, 10 - out.length - 1)` 只约束 warn 区，不约束 `out`；但按当前渲染源，进入 warn 前 `out` 最多 9 行（含 `:918` 的 `✓ 收尾提醒已消音`），最终最多 10 行——"顶成 11 行"当前不可达，柔性上限风险仍在。
- **修复方向（最小）**：在返回前对 `out` 做硬截断，保证总行数 ≤ 10（含「完整仪表」行）；把被反解析的固定措辞提为同文件常量（或让 `renderStatus` 返回结构化数据，`statusSummary` 直接消费——属 A 类重构，可拆第二阶段）。
- **验收**：构造 8/9/10 行的场景最终总行 ≤ 10；改一条 warn 文案不会静默丢行（或有定向测试钉住措辞常量）；`status` 默认输出与 `--metrics` 全量输出回归。

#### B6 — npm 打包面与交付白名单分叉（先拍板）
- **位置**：`package.json:12-23`（`files: ["scripts/"]`）、`scripts/lib/deliverable.mjs:27-44`（`DEV_ONLY_PREFIXES`）、`scripts/export-release.mjs:219`（第三份 banned 清单）。
- **实测**：`npm pack --dry-run` 打包 219 个文件，其中 **93 个是 DEV_ONLY 设施**（`scripts/selftests/**`、bench-*、check* 等）。`private: true` 只挡 `npm publish`，不挡 `npm pack` / `file:` 安装。
- **修复方向（待拍板）**：统一为一套口径；例如在 `package.json` 显式列出运行时脚本白名单，或增加 `.npmignore` 排除 `DEV_ONLY_PREFIXES`，并加自测守卫：断言 `npm pack --dry-run` 结果不包含任何 `isDevOnlyDeliverable` 路径。若发布/自举流程依赖 npm 包内容，先确认 `scripts/cli.mjs` 自举所需文件不被误排。
- **验收**：`npm pack --dry-run` 不再包含 DEV_ONLY 路径；`deliverable` 清单与打包清单一致（或差异有显式说明）；自测守卫上线。

### P2 记录备查（不安排实现）

#### B7b — `memSignature` 缓存签名碰撞
- **位置**：`scripts/lib/memory.mjs:29-68`（`memSignature`）、`:77-81`（进程内缓存）。
- **事实**：签名只含 `size` + `Math.round(mtimeMs)`；外部同毫秒同长度改动可命中旧缓存。仅影响进程内缓存（`WRITE_EPOCH` 已覆盖本进程写入）。
- **处理**：记录备查；如后续排查出错写再考虑加 `ctimeMs`/`ino` 或命中可疑时强制内容哈希。

## 复核修正与误报（不计入修复）

1. **B7a `search.snippet` 偏移**：`scripts/lib/search.mjs:145-156` 虽用 `lower.indexOf(k)` 取 UTF-16 偏移，但 `:149-154` 的 while 循环按 `chars[at].toLowerCase().length` 累加 UTF-16 宽度，已把偏移换算为码点下标 `at`，后续 `chars.slice` 全部使用码点下标；50 个 `😀` + needle 模拟得到 `first=100 → at=50`（正确）。判为误报，从修复清单移除。
2. **B3 的 `nextItems`**：实测 `1. 做A`、`- [~] 停着`、`- [x] 做完` 均被收录；"下一步会漏取有序写法"不成立，仅 `currentFocus` 需修。
3. **B2 的"死分支"**：`rawPath && !raw` 分支承担只给 `--path` 的正常语义，不是为同用准备的死代码；真正问题是注释/报错文案承诺了未实现的同用。
4. **B4 的 11 行**：当前渲染源下不可达，但公式为柔性上限，仍建议改硬截断。

## 架构项（不混入本批，转后续拍板）

本次复核只抽查了可验证点；架构问题按 `docs/plan/2026-12-13-overdesign-remediation-roadmap.md` 与 `.scratch/kom-optimization/spec.md` 的既有结论继续推进，不在本排期内展开：

- **A1 结构解析单点缺失**：B1 / B3 是直接后果；完成 B1/B3 后，剩余分散解析（loops-rotate、drift、logs 等）按架构卡再收敛。
- **A2 状态分散**、**A5 fail-open**：结构性判断，未逐本清点，维持既有方向。
- **A3 CLI 面四处**：已确认 `args.mjs` 四张并行表（`VALUE_OPTIONS` / `BOOL_FLAGS` / `CMD_SWITCHES` / `BATCH_SWITCHES`），usage / kom 顶部文档 / SKILL / command-reference 同存。
- **A4 开场热路径**：确认 recall 经 `gitScene` / `gitWorktrees` 触发多次 `execFileSync`；耗时数字未现场复测。
- **A6 跨平台耦合**：确认 `scripts/lib/lock.mjs:51` `getconf`、`:55` `powershell.exe`；测试 OS 耦合按补充说明记录备查。
- **A7 交付双源 / 三套白名单**：与 B6 同源，B6 收口后可缓解。
- **A8 base.mjs 耦合枢纽**：确认 73 个 lib 模块 import base；拆分属大幅重构，需单独排期。

## 测试与发版门槛

- 开工前记录基线：`npm run check`；`npm test`（本机为 Windows，环境/OS 相关失败单列，不作为回归判定依据；复核提到 Linux 沙箱全量 245 组末尾 4–6 条失败为 Windows 语义假设，记录备查）。
- 本批**不升版本号**（`AGENTS.md`：未经用户明确许可不升版）；改动逐条写入 `CHANGELOG.md` 的 `## [未发布]` 段，按 `### 修复` / `### 变更` 归类。
- 每个修复项补定向自测；不新增依赖；提交与推送等用户点名。

## 拍板项

1. **B2**：选 A（保留拒绝 + 改文案/删承诺，推荐）还是 B（实现同用）。
2. **B6**：打包口径选 `.npmignore` 还是显式白名单，是否纳入本轮 P1。
3. **架构 A1–A8**：是否另开排期；本批只做 B1/B3 触到的单点小收口。
4. **B7b**：只记录备查，还是安排加固。

## 建议执行顺序

B5 → B1 → B3 → B2（拍板后）→ B4 → B6（拍板后）；每条一卡，先 P0 后 P1。
