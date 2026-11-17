# P1-2 只读单页 UI 排期卡（2026-11-17）

- 制定日期：2026-11-17
- 上游分析：`docs/plan/2026-11-17-competitive-analysis.md` §五「P1-2 记忆可视化（只读单页）」
- 基线：HEAD `e1d3a07`（v0.0.29 + P0 九卡 + P1-1 两卡）
- 范围：仅 P1-2，共 1 张卡；C1（MCP）/ C2（语义索引）/ P1-3 不在本轮
- 状态：**1 张卡完成**（2026-11-17，工作树未提交）：组 95，`npm test` 2339 通过 / 0 失败（6 worker，101.2s）；`test:serial` 2339 通过 / 0 失败（315.2s）；`npm run check` 64 / 64。
- 组号分配：95（P0 用到 92、P1-1 用到 94，同放 `scripts/selftests/groups-k.mjs`）
- 版式取向（用户 2026-11-17 拍板）：**自用健康度面板，信息密度优先**；不做对外演示版（那条另出 `--theme demo`，本轮不做）。
- 设计红线：
  1. **单文件、零网络**：内联 CSS，图表用内联 SVG 手绘；禁止 CDN、禁止 `<script src>`、禁止外部字体。
  2. **只读**：不改写任何记忆条目、不写 MEMVER、不抢写锁；产物落 `local/reports/`（`local/` 已在 `.gitignore` 且不入指纹）。
  3. **不新增采集**：只用 `metrics.jsonl` / `presented.jsonl` / `MEMVER` / `open-loops.md` / 条目解析结果。
  4. **每个数字可解释**：页脚列口径与数据源；空数据不编造、显示「无记录」。

## 一、卡片总表

| ID | 优先级 | 标题 | 组号 | 依赖 | 规模 | 状态 |
|---|---|---|---|---|---|---|
| O5-01 | P1 | `kom ui` 只读单页健康面板（单文件 HTML） | 95 | P0-2 展示账 / P0-3 条目解析 | 中 | 已完成 |

## 二、逐卡详情

### O5-01 · `kom ui` 只读单页健康面板

- 涉及文件：`scripts/lib/ui.mjs`（新建：取数 + 渲染 + 命令）、`scripts/lib/args.mjs`（`out` 值开关、`ui` 适用表）、`scripts/kom.mjs`（import / case / usage / 只读白名单）、`scripts/selftests/groups-k.mjs`（组 95）、`README.md`、`references/command-reference.md`、`SKILL.md`
- 命令：`kom ui [--out <路径|->] [--open]`
  - 缺省输出 `<memDir>/local/reports/kom-ui-<YYYY-MM-DD>.html`
  - `--out -` 写 stdout（便于管道与 CI）
  - `--open` 用系统默认程序打开产物（不引依赖：win `start`、darwin `open`、linux `xdg-open`；失败只警告不失败）
- 五个区块（自用版，按信息价值排序）：
  1. **概览条**：条目总数 / 已废弃 / 冷条目（≥90 天未被检索）/ `[待确认]` 数 / 今日收尾状态 / 展示账行数
  2. **文件健康表**：每个共享记忆文件的条目数、废弃数、冷数、无日期数、最近命中日期
  3. **冷条目榜**：按「未命中天数」降序，最多 30 条，给文件:行号与条目摘要（`lifecycle.coldCap` 只影响命令行，不限制 HTML）
  4. **未收口**：当前焦点、下一步前 8 条、断链原因（写者登记 / git 提交）、capture 快照状态（日期 + runs + 文件数）
  5. **活跃度**：近 30 天 `search` / `recall` / `tidy` / `reflect` 的每日次数（内联 SVG 柱状）+ 最近一次 search 规模（文件 / 字节）
- 改动范围与取舍：
  - 取数集中在 `collectUiData(proj)`（纯函数，便于测试与未来 MCP 复用）；渲染 `renderHtml(data)` 不读盘。
  - 冷条目直接复用 `scanEntryLifecycle(proj)`（与 `reflect`/`status` 同源），不另写判定。
  - 文件级「最近命中」由 `presentedEntryMap()` 的 `文件|指纹 → ts` 聚合，取每文件最大值。
  - 断链用 `wrapupGap(proj)`：返回空数组 = 今日已写日志；非空 = 有写但缺日志，附原因。
  - `[待确认]` 只计数不重算老化阈值（阈值属 `reflect`，UI 不复制规则）。
  - 活跃度只读 `metrics.jsonl` 的 `ts + cmd`；无记录时画空态，不画假曲线。
  - **HTML 转义**：所有来自记忆文件的文本走 `esc()`（`& < > " '`），断言覆盖 `<script>` 注入。
  - **只读模式**：`KOM_READ_ONLY=1` 下允许 `ui`，但产物必须显式 `--out` 到 memDir 之外（缺省路径在 memDir 内 → 拒收并提示），避免「只读却写了目录」。
  - 不引前端框架、不做交互、不做搜索框、不做实时刷新。
- 验收（组 95）：
  1. 退出 0 且文件落盘；`--out -` 输出以 `<!doctype html>` 开头。
  2. 产物无外部请求：不含 `http://` / `https://` / `<script src` / `<link rel="stylesheet"`。
  3. 含项目名、MEMVER、条目总数、冷条目、当前焦点。
  4. 转义：条目正文含 `<script>alert(1)</script>` 时，产物不含裸 `<script>alert`（应为 `&lt;script&gt;`）。
  5. 空项目（仅 `init`）不崩，且明说「无记录」。
  6. 只读模式：缺省 `--out` 拒收；显式 `--out` 到沙箱外成功。
  7. 体积：夹具产物 < 200KB；真实仓库产物人工记录。
- 规模：中（1 卡）。
- 实测（2026-11-17）：组 95 = **32 断言全绿**（1.9s）；真实仓库产物 **12.8KB / 15ms**（104 条目 / 冷 0 / 已废弃 2 / 待确认 0），远低于卡里 <200KB / <300ms 的指标。
- 负向探针两条（均确认能让断言变红后恢复）：① 去掉 `esc()` 转义 → 3 条红（无脚本、正文转义、实体可见）；② 去掉只读模式路径检查 → 2 条红（缺省拒收、提示 `--out`）。
- 开工期偏差（四处）：
  1. **usage 模板字符串被反引号打断**：帮助文本里写 `` `-` `` 会提前结束模板字符串，`kom --help` 输出 `NaN`。被「help 有 ui」断言抓到，改为不加反引号的 `-`。这类错误 `node --check` 查不出来（语法合法、语义变成表达式）。
  2. **转义断言首版假绿**：注入文本放在 `conventions.md` 的一个条目里，而该条目不进任何渲染区块——断言「不含 `<script>`」恒真，测的不是转义。把注入移到「下一步」（真实渲染点）后才锁住 `&lt;script&gt;`。
  3. **计数断言把版式当契约**：原本断言 HTML 含「待确认 1」，但渲染是 label / value 分元素。改为概览卡输出 `data-k="pending" data-v="1"`，断言结构化钩子，版式改动不再误报。
  4. **版本升级连带两处**：`CMD_SWITCHES` 命令数 21→22（groups-c 硬锚定）；质量闸末行需 `quality-record --force` 追加 0.0.30 行（脚本默认「分数相同不追加」，但版本变了必须记）。原断言「note 标明 P0-3」绑定批次名，每次升级必误报，已改为「note 说明本版改动」。
- 未做（明确排除）：对外演示版（`--theme demo`）、交互与搜索框、实时刷新、编辑器扩展。
