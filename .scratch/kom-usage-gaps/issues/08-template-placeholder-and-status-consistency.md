# UG-08 模板占位与状态口径不一致

Status: resolved
Type: task
Blocked by: 无

- 来源：模板占位被 search 当条目命中、status 计数与 search 口径不一致、接力棒头部超长单行；2026-12-12 增补 doctor 安装状态两条误报与「待确认」计数误报。
- 优先级：P2（不致命，但每次检索都会碰到）
- 预估：0.5 天
- 落点：`scripts/lib/search.mjs`、`scripts/lib/health.mjs`、`scripts/lib/tidy.mjs`、`scripts/lib/base.mjs`，以及增补项的 `scripts/lib/deploy-inspect.mjs`、`scripts/lib/doctor.mjs`、`scripts/lib/deliverable.mjs`、`scripts/lib/io.mjs`、`scripts/lib/recall.mjs`、`scripts/lib/ui.mjs`

## 现状与证据

- 6 个项目 `decisions.md` 仍是 `<YYYY-MM-DD · 决策标题：选了什么>` 模板占位：Jarvis、LiveThink CN、mingchao-yuetan、new-books、novel-store、三界。
- new-books 实测：`kom status` 报“决策 0 条”，`kom search 决策` 却把模板占位块当第 1 条命中，返回 `<面临什么问题、约束是什么>` 等占位文本。
- **status 侧已经做对了**：`isPlaceholderLine`（[scripts/lib/base.mjs:251](file:///D:/workspace/keep-one-memory/scripts/lib/base.mjs#L251)）已在决策计数里过滤占位（`recall.mjs:621-623`）；缺的是 search 侧没有复用同一函数。
- 三界有真实取舍（尺寸口径、超时长决策）却只写在 log，`decisions.md` 仍是模板——说明“有取舍必须落 decisions”没有执行，模板本身也没有提示。
- Jarvis `open-loops.md` 的“最后更新”行是一段几千字的叙事（单行），解析/展示都要特殊处理。
- `projects.md` 末尾有一条 `novel-scribax` 落在 `<!-- keep-one-memory:projects:end -->` 围栏之外；按现有契约“块外是人手写的行，机器不碰”，这是设计而非 bug，但 doctor 没有提示。
- **doctor 把合法链接显示成「无法解析」**：`C:\Users\broke\.codebuddy\skills\keep-one-memory`、`~/.workbuddy/skills/keep-one-memory`、`~/.qoder-cn/skills/keep-one-memory` 都是正常 junction，目标 `~/.config/magpie/library/skills/keep-one-memory` 存在且副本为 0.0.121，doctor 仍输出「链接指向其他目录（无法解析）」。根因：`scripts/lib/deploy-inspect.mjs:85` 的「指向其他目录」状态只写 `detail`（内含真实目标），不带 `real` 字段；`scripts/lib/doctor.mjs:182` 渲染时读 `st.real || '无法解析'`，可解析的目标因此被抹成「无法解析」。
- **拷贝比对对行尾敏感**：`dirManifest` 按原始字节算哈希（`scripts/lib/deliverable.mjs:74-76` 调 `readText`，`scripts/lib/io.mjs:7-9` 是裸 `readFileSync`），Trae CN 的拷贝是 CRLF、仓库是 LF，于是报「普通拷贝且已过期（与仓库差异 115 处）」；`diff -rq --strip-trailing-cr` 实测 0 处差异，内容与 0.0.121 完全一致。
- 上述两条的后果：同一份 0.0.121 在不同宿主上被判成「健康 / 过期 / 无法解析」三种状态，并会给出「跑 `kom install --repair --yes`」的噪声修复建议。
- **「待确认」计数把词条正文当标记**：本仓库 `kom status` 报「待确认 1 条」并警告「下次对话应向用户确认或删除」，实际唯一命中是 `glossary.md:13`「反思」词条正文里描述功能用的字面量 `[待确认]`（在反引号内），没有任何待裁定的标记条目。
- 计数口径本身也分裂：`scripts/lib/recall.mjs:650` 按原始文本 `md.match(/\[待确认\]/g)` 计次数，不跳围栏、不看行形态；`scripts/lib/ui.mjs:48-61` 是逐行计数并跳过围栏（`fenceStates`），但不剥行内代码、也不要求是条目行。两个入口对同一份文件可能给出不同数字。

## 目标

1. `search` 与 `status` 用同一个占位判定，占位不进检索、不进计数。
2. 不改变 init 模板的“模板 ↔ 代码契约”（改模板会碰组 78 的扫描断言），只加可识别标记。
3. 接力棒头部的超长单行可被解析与收敛。
4. 安装状态文案与真实解析结果一致：能解析的链接必须显示真实目标，不再出现「（无法解析）」。
5. 拷贝比对不受行尾差异影响（CRLF / LF 等价视为一致），「过期」只反映真实内容漂移。
6. 「待确认」只数真正的标记（条目行、非行内代码、非围栏），`recall` 与 `ui` 两个入口同一口径。

## 方案要点

- `search` 复用 `isPlaceholderLine`：条目正文命中占位特征 → 标记 `模板占位`，默认不返回，`--all` 才显示。
- `status` 的决策计数保持现状（已过滤占位），只补一句“另有 M 条模板占位未使用”，让口径可见。
- init 模板**不删占位正文**（模板 ↔ 代码契约），改为在占位块首行加 `<!-- template -->` 标记；`isPlaceholderLine` 同时认标记与既有特征串，新旧项目都能识别。
- `tidy` 对 `open-loops.md` 的“最后更新”行：超过 200 字符时，把叙事部分移入当日 log，只留日期 + 一句摘要 + 指针。
- `doctor` 增加“块外登记行”提示：`projects.md` 围栏外存在 `| 项目 |` 形态的行时，报告但不自动移动。
- 「指向其他目录」状态补 `real` 字段（`deploy-inspect.mjs:85`）；`doctor` 渲染统一优先取真实目标，不再用兜底文案掩盖可解析的链接。
- `dirManifest` 在哈希分支先归一化行尾（读入后 `\r\n → \n`），二进制不在交付物白名单内故无需例外；归一化只用于比对，`readText` / `readForRewrite` 保持原样，避免读改写顺手改别人仓库的换行符。
- 「待确认」计数收成单点（`recall.mjs:650` 与 `ui.mjs:48-61` 共用）：先剥围栏块与行内代码 span（反引号内是转述不是标记），再只认条目行（`- ` / `* ` / 有序 / `### `）；`[待确认 <日期>]` 视为有效标记，纯字面量出现在描述性正文或表格单元里一律不计。
- 不做自动删除占位块——只跳过与提示；删除归用户/agent。

## 验收标准

- 新增自测（`search 跨层检索` 组）：
  - new-books 式占位文件：`search 决策` 零命中，`--all` 返回并标“模板占位”；
  - `status` 决策计数 == `search --scope decisions` 的条目数（占位除外）；
  - 带 `<!-- template -->` 的新模板与旧占位特征串都能被识别。
- `kom status` 输出“决策 N 条（另有 M 条模板占位未使用）”。
- Jarvis `open-loops.md` 头部“最后更新”行 ≤200 字符，叙事可在当日 log 检索到。
- 新增自测（部署体检组）：
  - CRLF 副本 + LF 仓库：`doctor` 报「拷贝一致」，不报「拷贝过期」；
  - 外链 junction 指向非本体目录：`doctor` 必须打印真实目标路径，输出不得出现「（无法解析）」。
- 本机 0.0.121 复跑 `kom doctor`：CodeBuddy / WorkBuddy / Qoder CN 三条「无法解析」与 Trae CN「差异 115 处」全部消失。
- 「待确认」计数自测：词条正文含反引号 `[待确认]` → `status` 报 0 条；`###` / `- ` 条目写 `[待确认 2026-12-01]` → 报 1 条；围栏内代码块不计；`recall` 与 `ui` 两处数字一致。
- 本仓库复跑 `kom status`：「待确认 1 条」与「下次对话应向用户确认或删除」警告消失。
- 组 78（模板 ↔ 代码契约扫描）零回归；既有 search/status 用例零回归。

## 风险与边界

- 占位识别靠特征串 + 标记，可能误伤用户手写的 `<...>` 文本；`--all` 可回显，且特征串要窄。
- 不改 init 模板正文——这是本卡与初版方案的关键差异，避免碰契约扫描。
- 不改 `projects.md` 块外行的契约（机器不碰），只报告。
- 行尾归一化只管比对、不改安装点文件；某宿主即使真要 CRLF，也按内容一致处理——比对目的是内容漂移，不是编码风格。
- 补齐 `real` 字段后，「指向其他目录」仍是 warn（所有权归用户），不因能解析就自动改指或覆盖。

## 落地修订（2026-12-11）

- 加 `<!-- template -->` 标记；`isPlaceholderLine` 同时认标记与既有特征串，新旧项目都能识别。
- 头部“最后更新”行收敛阈值：**200 字符**。

## 增补（2026-12-12）

- 并入来源：2026-12-12 版本复核（magpie 副本与全部安装点均为 0.0.121）时实测到两条 `kom doctor` 误报，以及一条 `kom status`「待确认」计数误报，按「状态口径」一并归入本卡，不新开卡。
- 影响面：仅 `doctor` / `improve` / `status` 的输出口径与自测；不改安装行为，不需要 `install --repair`。
- 仍为 P2、无阻塞、可开工；与卡内原有占位/口径项同一批做，验收时一起跑部署体检组与计数口径组。

## 落地（2026-12-12）

- `search`：`search.mjs` 新增 `isTemplateUnit` 与占位过滤——带 `<!-- template -->` 标记、或标题是占位示例且正文无真实日期的 unit 默认不返回，`--all` 才显示并逐条标「模板占位」；输出固定一行「模板占位 N 条未返回」。
  - 只看标题会把「继承占位标题的真条目」一起滤掉（组 177 实测），故加「正文有真实日期则不判占位」的闸。
- `status`：`recall.mjs` 决策计数同时算出 `decPlaceholders`，输出「决策 N 条… · 另有 M 条模板占位未使用」。
- 模板：`templates/project/decisions.md` 占位块首行加 `<!-- template -->`；`isPlaceholderLine`（`base.mjs`）先认标记再走特征串。
- `tidy`：`tidy.mjs` 新增 `convergeHeaderNarrative`（阈值 `HEADER_NARRATIVE_MAX = 200`）——「最后更新」行的叙事超限时整段转存当日 log「结论 / 踩坑」并留「<N> 字符已转存」指针；独立于「有无条目要搬」，幂等。
- `doctor`：`deploy-inspect.mjs` 的「指向其他目录」补 `real` 字段（渲染不再显示「无法解析」）；`doctor.mjs` 增加 `projects.md` 块外登记行计数提示（只报不搬）。
- 交付物比对：`deliverable.mjs` 哈希前把 `\r\n` 归一为 `\n`（只改哈希输入，不改文件；读改写路径保持原样）。
- 「待确认」：`markdown.mjs` 新增 `countPendingMarks`（跳围栏/HTML 注释、剥行内代码、只认条目行），`recall.mjs` 的 status 与 `ui.mjs` 面板共用。
- 自测：新增 `scripts/selftests/groups-ap.mjs` 组 205–208（20 条断言），已注册进 `selftest-groups.mjs`；组 192 的 return 形状守卫同步加上 `decPlaceholders`。
- 验证：`npm run check` 143/143；全量 4221 通过 / 14 失败，失败集合与干净 HEAD 同组对比逐条一致（G28/G50/G54/G82/G92 存量红，非本卡引入）。
- 真机复核：本仓库 `kom status` 待确认 1 → 0、Trae CN 的 115 处误报消失、三处外链显示真实目标。

## Comments

- 2026-12-11：落卡。new-books 是现成复现样本，改动小、可快速收口。
- 2026-12-11：复审修订。改为复用 `isPlaceholderLine`（status 已在用），不删 init 模板正文、只加标记；删除“新项目不再写占位”的初版目标。
- 2026-12-11：拍板落地。加 template 标记；头部行 200 字符。可开工。
- 2026-12-12：并入 `doctor` 安装状态两条误报（外链显示「无法解析」、CRLF 拷贝误判过期），落点扩到 `deploy-inspect` / `doctor` / `deliverable` / `io`；另并入 `status`「待确认」计数误报（glossary 词条正文里的字面量被当成标记，且 recall 与 ui 两处口径分裂），落点再加 `recall` / `ui`；仍 P2、无阻塞。
