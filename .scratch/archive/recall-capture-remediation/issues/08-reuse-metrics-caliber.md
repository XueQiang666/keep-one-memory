# RC-08 · 复用观测口径

- Status: resolved
- Type: task
- 优先级：P1
- 阻塞于：RC-03（结论段指标与「近 7 天」窗口同源，避免两处各算一套分母）
- 预估：1 天
- 关闭诊断条目：E-R1、E-R2、E-R3
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §2.3

## 证据

**三本账全部不存在（E-R1）**：`.keep-memory/local/reflect/` 只有 `health.jsonl`（8 行）/ `metrics.jsonl`（5 行）/ `presented.jsonl`（3 行）；**`hits.jsonl`、`engine.jsonl`、`misses.jsonl` 均不存在**。

`kom status` 输出：

```text
命中反馈：近 30 天无记录
展示信号（近 30 天）：recall 3 次 · search 0 次 / 展示 0 条 · 自动文件级命中 0 次
eval 查询集：无
```

漏检账本一行**未出现**（total = 0）。

**`usedAuto` 结构性恒零（E-R2）**：`usedFilesFromText`（`presented.mjs:124-130`）用 `MD_NAME_RE = /([\w\u4e00-\u9fff.-]+\.md)/gi`（`:122`）从 **log 摘要**抓 `.md` 文件名，与 `searchPresented` 的文件集合求交；而 `searchPresented`（`:103`）**只认 `cmd === 'search'` 的行**。

实测 `metrics.jsonl` 的 5 条 log 记录全部 `presented: 0, presentedFiles: 0, usedAuto: 0, usedFiles: []`——因为 `presented.jsonl` 只有 3 条 recall 行、**0 条 search 行**，没跑过 search 时 `usedAuto` 必然为 0。

含义：即便经验被真正复用（agent 读了 conventions 并照做），只要日志摘要里没写 `.md` 文件名就不计数；反之只要写了文件名就算「用了」。**既漏报也误报，且在 search 使用率为 0 时结构性恒零。**

**显式 `hit:` 依赖自觉且指纹易失效（E-R3）**：`recordHits` 校验 `fingerprintExists`——内容一改指纹即变，id 失效不入账。本仓 0 条 hit 记录。`.scratch/kom-usage-gaps/spec.md:100` 记录 15 个项目里仅自身 7 次 / lens 4 次有记录。

**根因归属（诊断已定）**：三账不存在 **≠** 机制失效。机制代码完整，缺的是**触发**——`search` 近 30 天 0 次意味着 metrics / presented 的 search 行也不会产生，`misses` 自然为空；`engine` 只在 glossary 扩展生成备选词时落账。**根因归 R-C0（命令不跑）与 E-T3（reflect 无触发点）**，不是账本实现有缺陷。本卡只修**口径**，不修触发（触发见 RC-09 / RC-11）。

## 根因

**「复用」被定义成一个三重前提的交集，任一不成立即报 0，且不区分「没数据」与「没复用」。**

三重前提：(1) 跑过 `search`；(2) 日志摘要恰好写了 `.md` 文件名；(3) 指纹未失效。三者交集语义上等价于「用文件名点名引用」，但「读完照做」这种最常见的复用形态不含文件名，结构上无法被计数。

同时输出侧把「无数据」压成一行 `0`，不给归因——读者看到 `usedAuto: 0` 无法判断是「没人用」还是「没人跑」。

## 修复范围

- `scripts/lib/presented.mjs`：`searchPresented`（`:103`）、`usedFilesFromText`（`:124-130`）、`MD_NAME_RE`（`:122`）。
- `scripts/lib/hits.mjs`：`recordHits` 的指纹失效统计（只加计数与展示，不改校验规则）。
- `scripts/lib/metrics.mjs` / `kom status` 渲染：复用指标的分层与归因。
- 不动：三本账的文件格式与 append-only 语义；不动 `coldFiles` 的阈值。

## 修复要求

**A. 复用分四层，各报各的分母**

- [x] 输出四个可独立判断的层，不再合成一个 `usedAuto`：
  - `展示`：presented 条数与来源命令（recall / search 分列）；
  - `提及`：日志摘要里出现被展示文件的文件名（**允许无扩展名**匹配 basename，如 `conventions` / `decisions`，与带 `.md` 等价）；
  - `显式`：`hit:` 记账条数；
  - `引擎`：`engine.jsonl` 的 glossary 扩展消费条数。
- [x] 每层给 `分子/分母`（如 `提及 2/5 条 log`），不只给 0。→ `展示` 与 `引擎` 是纯计数（展示层本身就是分母来源，引擎层没有「尝试」概念），`提及` / `显式` 给 `分子/分母`；这条区分写进了 `reuseSignalLines` 的注释，不假装四层都有分母。
- [x] 保留 `usedAuto` 字段名一个版本周期（值改为「提及」层的别名），避免既有 metrics 读取方直接崩；新字段与旧字段在同一行内可对照。→ 同行新增 `usedMention`（按 log 行计 0/1），`usedAuto`（按文件计）原样保留；历史行只有 `usedAuto`，分子退回 `usedAuto > 0`。

**B. 「0」必须带归因**

- [x] `kom status` 把「命中反馈：近 30 天无记录」「展示 0 条」「eval 无」这三行合成一段，并给出**原因指向**：`search 近 30 天 0 次 → misses / hits 无触发`；`presented 仅 N 条 recall 行 → 提及层的分母为 0`。
- [x] 归因文案必须来自**实际计数**（`search` 调用次数、presented 行数），不是固定字符串。
- [x] 有数据时不给归因行，避免噪声。

**C. 指纹失效可见**

- [x] `recordHits` 对失效 fingerprint 的拒绝，除既有 warn 外，在 metrics 落一条 `hitInvalid` 计数。
- [x] `kom status` 的显式层展示为 `显式 N/M（M 条中 K 条因指纹失效被拒）`。→ 实际文案 `显式 R/T（K 条因指纹失效被拒）`（T = 尝试数）。
- [x] 不改变「指纹失效即不入账」的判据（防止把错行记到改过的条目上）。

## 验收

- [x] 当前仓状态（三账为空）：`kom status` 输出四层指标 + 一条归因「`search` 近 30 天 0 次」，不再是三行互不相关的 `无记录 / 0 / 无`。→ 实测：`复用信号（近 30 天）：展示 recall 3 次 / search 0 次（0 条目）· 提及 0/5 条 log · 显式 0/0 · 引擎 0 次` + 归因行。
- [x] 夹具：presented 有 1 条 search 行、日志摘要写 `看了 conventions`（无 `.md`）→ 提及层计 1；写成 `conventions.md` 同样计 1（G218 两种写法各验一次）。
- [x] 夹具：presented 只有 recall 行 → 提及层分子为 0，输出说明「检索侧无展示」，不得把 recall 展示算成复用（G218：`提及 0/1 条 log` + `检索侧无展示，提及层分子恒 0`）。
- [x] 夹具：`hit:` 指向已改动的条目 → 显式层显示「拒 1 条（指纹失效）」，且命中未被计入（G218：`显式 0/1（1 条因指纹失效被拒）`，`hits.jsonl` 无该行）。
- [x] 连跑同一查询两次，四层计数增量与预期一致（不重复计数同一条目）→ `search 2 次`、提及仍 `1/1 条 log`（提及按 log 行计，不被第二次检索放大）。

## 回归落点

- [x] `metrics` / `presented` 相关自测组的字段断言会变，需写明「旧断言锁的是合成的 `usedAuto`」。→ 改了三处文案断言：G192（`展示信号` → `复用信号`，锁的是「段还在、today 取到了」不是措辞）、G-M2 基线（`近 30 天无记录` → 四层全零 + 归因）、G-M2 汇总（`展示信号（近 30 天）：recall` → `复用信号（近 30 天）：展示 recall`）、L2（`命中反馈…1 次` → `显式 1/1`，语义等价且更严：分母也验了）。
- [x] 新增先红后绿：无 search 行时误报复用（修复前）→ 归因为分母 0（修复后）。
- [x] 观测账副作用：本卡验收全部在沙箱里跑（G218 五个沙箱），真仓只读 `status`；真仓 `metrics.jsonl` 的行是几次真实 `reflect` 留下的使用记录（12 行），不是验收污染，未清理——清理真实使用记录比留着更失真。

## Comments

- 2026-12-12：从诊断 v2 E-R1 / E-R2 / E-R3 落卡。诊断已明确：三账为空是**触发问题**（R-C0 / E-T3），不是账本缺陷。故本卡不承诺「复用率会上升」，只承诺「有数据时能读出复用，没数据时能读出为什么没有」。
- 2026-12-12：`usedAuto` 保留一个版本周期是刻意的兼容取舍——它是 metrics.jsonl 的既有字段，直接改名会让历史行与新行无法并列比较。
- 2026-12-13：**A/B/C 全落**。核心实现是 `recall.mjs` 的 `reuseSignalLines`（四层一行 + 归因一行），`presented.mjs` 的 `bareNameHit`（无扩展名等价），`loops.mjs` 的 `usedMention` / `hitInvalid` 两个新指标字段。
- 2026-12-13：裸名匹配**不能用 `\b`**——JS 的 `\w` 含 CJK，`看了conventions并照做` 里 c 与「看」之间没有词边界，而这正是中文日志的常态。改用 ASCII 字符类 `(?<![A-Za-z0-9_.-])…(?![A-Za-z0-9_.-])` 做前后断言，中文自然算分隔符。代价是更松（`index` / `owners` 这类词可能在英文叙述里误撞），所以裸名**只对本次确实展示过的文件名**匹配：「提到且端上来过」才算，分母仍是展示集合，不会凭空放大。
- 2026-12-13：把 `提及` 的分子改成**按 log 行计**（`usedMention` 0/1）而非按文件数（`usedAuto`）——一份日志提到三个文件仍只是「这一次复用了」，按文件计会让长日志重复加权，把分母撑成假象。旧字段仍保留在同一条 metrics 行里，可对照。
- 2026-12-13：`命中反馈` 与 `展示信号` 两行**合并**为一段是有意的：分开时「展示 0 条」与「自动命中 0 次」看起来是两个互不相关的 0，读者无法把分母和分子对上。合并后同一行内 `展示 … · 提及 X/Y · 显式 R/T · 引擎 E`，归因另起一行且只给空的层。
- 2026-12-13：本仓实测归因：`search 0 次 → 检索侧无展示，提及层分子恒 0（5 条 log 里就算写了文件名也无从对照，不是「没复用」）；显式 0/0 → 没人写 hit:`。这正是诊断 E-R2 想要的那句话——之前的输出只会说「0」。
