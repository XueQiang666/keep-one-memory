# P0 优化设计（2026-11-17）

> 上游：`docs/plan/2026-11-17-competitive-analysis.md` §五（P0-1 / P0-2 / P0-3）
> 下游：`.scratch/archive/2026-11-17-00-p0-optimization-backlog.md`（9 张卡）
> 范围：仅 P0 三项。P1（时间有效性 / UI / 规模实测）、C（MCP / 语义索引）、P2（分发 / 团队）不在本轮。
> 阶段：**P0 九卡已全部实现（2026-11-17，工作树未提交）**；设计基线 HEAD `70e8a22`（0.0.29）。
> 落地偏差、实测值与负向探针结果逐卡记在 `.scratch/archive/2026-11-17-00-p0-optimization-backlog.md` 卡尾。

---

## 一、问题陈述

三句话，各带证据：

1. **写侧断链靠自觉**。`wrapup` 只能判"今天有写入但没有今日日志"（`scripts/lib/wrapup.mjs:32-51`），而"有写入"的判据是写者登记里的命令名白名单（同文件 `:14`，`/^(focus|batch|tidy)/`）——`markWriter` 只在 `scripts/lib/loops.mjs:110` 与 `scripts/lib/tidy.mjs:200/262/375/440/539/596` 调用，`reflect --apply`、`release` 等写记忆命令当天不会留下信号（**设计期核对后修正了分析档的说法，见 §七**）。
2. **召回质量没有外部基线**。`reflect --eval` 只算 pass@k（`scripts/lib/reflect.mjs:802-818`），不产出 R@5 / MRR@5；自带生成器上限 `EVAL_SEED_LIMIT = 12`（`:461`），仓库质量闸只有 5 题（`docs/quality/fixture/eval-queries.json`）。没有任何数字能回答"这次改动让召回变好还是变坏"。
3. **召回匹配停在字面**。`searchMemory` 的命中判定是 `hay.includes(k)`（`scripts/lib/search.mjs:271`），排序键里没有任何词频/长度归一（`:299-300`）。全半角、英文词形、缩写直接漏检。

---

## 二、目标用户与真实场景

单一用户：作者本人，跨 8 家编辑器、多台机器、单仓库多 worktree。三个具体失败场景：

- 改完一批代码直接关会话，第二天 `recall` 看到焦点还是三天前的 —— 断链已发生，但没有证据可补。
- 想证明"BM25 让召回变好"，只能凭感觉重跑几条查询 —— 没有基线、没有题量、没有复现口径。
- 明明记得写过"燃料账户口径"，`search 燃料 账户` 命中，`search 燃料账户`（全角/连写）零命中 —— 用户不知道是没写还是没搜到。

---

## 三、设计总览

```
写侧：写命令 → 派发层登记(kind=memory) → wrapup 判据 ─┬→ 有日志：静默
                                                     └→ 无日志：提示 + capture 落证据 → 人补 log
读侧：查询 → normalize → 令牌化(CJK bigram/ASCII 词) → AND 匹配(语义不变) → BM25+精确加分 → 展示
评测：语料(JSONL) → bench 沙箱记忆层 → searchMemory → rankOf → R@5 / MRR@5 → metrics + 质量闸
```

三条链路互不依赖，可分别验收；共同约束是**零依赖、不调模型、Markdown 仍是唯一事实源**。

---

## 四、P0-1：写侧兜底（capture + 判据事实化）

### 4.1 现状取证

| 命令 | 写哪里 | 是否 `markWriter` | wrapup 今天能否看见 |
|---|---|---|---|
| `focus`（含 `log --focus`） | 项目 `open-loops.md` | 是（`loops.mjs:110`，cmd=`focus`） | 能 |
| `batch start/done/close` | 项目 `open-loops.md`、`batches/` | 是（`batch.mjs:201` → `setFocus(quiet)`，cmd=`batch`） | 能 |
| `tidy` / `tidy --global` | 项目归档、全局层 | 是（`tidy.mjs` 6 处） | 能（`tidy-*` 命中 `tidy` 前缀） |
| `release` | 项目 `batches/` | **否**（只 `noteVer`，不登记） | **不能（真实漏报）** |
| `log` | 项目 `log/<date>.md` | 否 | 不需要：日志存在即视为已收尾 |
| `reflect --apply` / `--words` | 项目 `decisions.md`、`glossary.md` | **否** | **不能（真实漏报）** |
| `config set/unset` | 项目 `config.json`（进 MEMVER） | **否** | **不能（配置变更，是否算"干活"存疑）** |
| `harvest` | 仅 `local/harvest/`（不入 MEMVER） | 否 | 不应算（候选区，未入账） |
| `pref` | **全局层** `~/.keep-one-memory/` | 否 | 不应算（不在项目断链口径内） |

结论：把正则从 `focus|batch|tidy` 扩成 `focus|batch|tidy|pref|config|reflect|harvest` **无效**——除 `tidy` 外没有一个会写 `.kom-writer.json`。判据必须改在"登记的调用面"上，而不是改在"匹配的正则"上。

### 4.2 三个方案

**方案 A：只加 `kom capture`，不动 wrapup。**
- 优点：改动面最小（一个新模块 + 一个命令），零回归风险。
- 缺点：capture 没有触发点，仍靠人想起来跑；指标"收尾补齐率"算不出来。
- 复杂度：低。

**方案 B（推荐）：capture 只落证据 + 派发层补登记 + 判据补第三路信号。**
- 优点：断链从"提醒"变"有证据可补"；判据不再依赖命令名白名单，新增写命令不会静默漏报；可测基线。
- 缺点：`kom.mjs` 派发层新增埋点，需按子命令白名单排除读操作（`batch list`、`config list`），否则读命令会污染写者信号。
- 复杂度：中。

**方案 C：capture 直接生成日志草稿（自动写 `log/<date>.md`）。**
- 优点：零人工。
- 缺点：违反"不自动生成日志内容"的既有决策；证据 ≠ 结论，自动写会产噪并污染 `hit:`/`miss:` 账本，后续度量全部失真。
- 复杂度：中。**否决**。

### 4.3 推荐实现

**① `kom capture [--drop [日期]]`（新命令，只读证据不写记忆层）**

- 收集：`local/pending/<YYYY-MM-DD>.json`
  ```json
  { "date":"2026-11-17", "firstAt":1700000000000, "lastAt":1700000000000, "runs":2,
    "files":[{"path":"decisions.md","mtime":1700000000000}],
    "commits":[{"h":"70e8a22","subject":"chore(memory): ..."}],
    "focus":"…", "next":["…","…"], "logExists":false }
  ```
- 幂等：同日重跑保留 `firstAt`、`runs++`，其余字段覆盖；`--drop` 删除当日文件（显式出口，不做自动清理）。
- 不写 MEMVER（`local/` 已被排除）、不入 git（`.gitignore` 已有 `.keep-memory/local/`）、不调模型。
- `KOM_READ_ONLY=1` 拒收（不在 `kom.mjs:223` 的只读白名单里，自动拒收，无需额外代码）。

**② 派发层补登记（`scripts/kom.mjs`）**

在写命令成功返回后调用 `markWriter(proj, cmd)`，用**显式子命令白名单**而不是正则：

- `focus`、`batch`（除 `list`）、`release`、`tidy`、`log`、`reflect`（仅 `--apply`/`--words`/`--dismiss`/`--learn`）、`config set|unset`。
- 同时把 `.kom-writer.json` 增加 `kind: "memory" | "recall-tidy"` 字段；`recall-tidy` 明确标为非工作写入。
- `wrapup` 判据改为：`kind=memory` 且 `dayOf(ts)===today` **或** git 今日提交触及 `memDir`（现有第二路保留）。`log` 因会创建当日日志，在第一路之前就被 `wrapup.mjs:35` 短路，不受影响。

**③ 钩子模板（不自动安装）**

`templates/hooks/` 三件：`claude-code-session-end.json`（SessionEnd 触发 `kom capture`）、`git-post-commit.sh`、`README.md`（含 Windows 说明与"复制到哪"）。`kom init` 只在输出里给路径，不写任何编辑器配置——写配置属于 `wire` 的既有职责，不能越权。

**④ 基线测量（只读脚本）**

`scripts/wrapup-stats.mjs --days 30`：用 `git log --since` 回溯"当日有提交触及 memDir 但当日无 `log/<date>.md`"的天数占比。这是**唯一能在改造前拿到基线**的口径（写者登记是覆盖写、无历史）。

### 4.4 边界与失败模式

- capture 只落证据，**不判断该写什么**；证据里不含推断性文案。
- 派发层埋点失败必须静默（与 `markWriter` 现有"尽力而为"一致），不能因为登记失败让写命令报错。
- 断链提示每次会话最多一行，沿用 `wrapupDismissed` 的 3 天消音。
- 若 `local/pending/` 积累超过 14 天未处理，capture 自身只提示一次，不自动删除（与"不做无痕删除"一致）。

---

## 五、P0-2：召回评测外部化（bench）

### 5.1 现状

- `reflect --eval`：pass@k 一档（`reflect.mjs:802`），输出任务类/canary/负例三个比例（`:811-818`），落 `metrics.jsonl`（`cmd:"eval"`，`:823-828`）。
- 题源三条：miss 账本、日志原话、接力棒事项，上限 12 条（`EVAL_SEED_LIMIT`），且**题面来自同一批记忆文件**——同义反复风险已由 11-15 复议指出。
- 质量闸：`docs/quality/fixture` 5 题（任务 3 / canary 1 / 负例 1），分数锁在 `history.jsonl` 末行。

### 5.2 三个方案

**方案 A：继续扩 `reflect --eval`。**
- 优点：零新入口，`metrics` 与质量闸直接复用。
- 缺点：题源仍是本项目 log（自证），`EVAL_SEED_LIMIT` 与 `buildEvalSet` 的采样逻辑要改；题量上不去，且会把"外部语料"硬塞进"反思质量"这个语义。
- 复杂度：低。

**方案 B（推荐）：独立 `kom bench` + 共享打分函数。**
- 优点：外部语料与内部反思解耦；一套语料可跨版本、跨 commit 比较；`rankOf` 与 `evalHitOf` 合并，杜绝两套口径。
- 缺点：新增一个命令与一个模块；需要语料转换脚本。
- 复杂度：中。

**方案 C：接第三方 eval 框架（如 ragas / promptfoo）。**
- 优点：生态成熟、报表好看。
- 缺点：引入 Node 依赖（违反零依赖）、需要 LLM 判分（违反"脚本不调模型"）、结果不可复现。
- 复杂度：高。**否决**（记入"明确不做"）。

### 5.3 推荐实现

**① 语料格式（JSONL，每行一题）**

```json
{"id":"q001","sessions":[{"date":"2026-10-01","text":"…"}],"q":"燃料 账户 口径","expect":"decisions.md","anchor":"燃料账户","neg":false}
```

- `sessions` 会被装载成沙箱记忆层的 `log/<date>.md`（同一天多条合并），`expect`/`anchor` 复用现有 `evalHitOf` 语义（`reflect.mjs:728-734`）。
- 负例题 `neg:true` 要求零命中；负例占比强制 ≥20%（不足时 bench 直接失败，不给"刷分"留口子）。

**② 装载与执行（`scripts/lib/bench.mjs`）**

- 临时沙箱：`init` → 清空内容文件 → 按 `sessions` 写 `log/<date>.md` → 可选 `--with <dir>` 覆盖 `decisions.md`/`glossary.md`。
- 直接调 `searchMemory`（不经过 `cmdSearch`，与 `eval` 同源、不污染展示账）。
- `--json` 输出：`{set, n, r5, mrr5, negFp, ms, cases:[{id,rank,ok}]}`，字段按 key 排序、不含时间戳与绝对路径 —— 保证同 commit 两次运行**字节一致**。
- `--verbose` 逐题打印 `id / rank / 是否命中 / 缺词`，便于单题复现。

**③ 指标**

- `R@5 = 命中题数 / 总题数`（`rank ∈ [1,5]` 算命中；负例题不计入 R@5，单独算 `negFp`）。
- `MRR@5 = mean(1/rank)`，未进前 5 记 0。
- `negFp` = 负例题中命中数 / 负例题数，目标 0。
- 均落 `metrics.jsonl`（`cmd:"bench"`，含 `set`）。

**④ 基准集与 CI**

- 仓库内提交 `docs/quality/bench/seed-300.jsonl`（自造 300 题，来自本仓库历史 log 改写 + 合成负例），保证干净 runner 可跑。
- 第三方集（LongMemEval / LoCoMo）**不入库**：提供 `scripts/bench-convert.mjs`，用户自备原始文件后本地跑，结果同样落 `metrics`。
- CI 只跑 seed-300 的 `--json` 并断言 `r5 >= 基线 - 0.02`（容忍回归 2pp），不追绝对值——避免把"题目难易"当"质量变化"。

### 5.4 边界

- bench 不写任何记忆文件、不动 MEMVER、不改 `history.jsonl`（那是质量闸的账）。
- `reflect --eval` 保持原语义（内部反思质量），只把打分函数抽出去共用；不改它的题源与上限。
- 不引入任何第三方依赖，不调用模型。

---

## 六、P0-3：确定性召回增强（归一化 + BM25）

### 6.1 现状

命中判定：`groups.every(group => group.some(k => hay.includes(k)))`（`search.mjs:271`），`hay` 只做了 `toLowerCase()`（`:270`）。
排序：`deprecated → titleHits → phrase → archive → order → start`（`:299-300`），全是布尔/计数，没有词频与长度归一。
片段选取同样用 `includes` 计数（`:56`）。

### 6.2 三个方案

**方案 A：只做归一化（NFKC + casefold + 空白折叠）。**
- 优点：改动最小，可解释性零损失，几乎不可能回归。
- 缺点：解决不了"同样命中但排序差"的问题——用户仍要翻 20 条。
- 复杂度：低。

**方案 B（推荐）：归一化 + BM25 排序 + 精确通道加分，匹配语义不变。**
- 优点：不改变"命中了哪些条目"，只改"先看哪条"；可解释（分数可打印）；中文用 bigram，英文用词，零词典。
- 缺点：需要一次全量 df 统计（增量 O(units)，与现有全量读同阶）；分数变动会让质量闸红，必须同 commit 记账。
- 复杂度：中。

**方案 C：加语义/向量召回。**
- 缺点：违反零依赖与"不调模型"；已废弃条目会被相似度捞回（违反验收标准 4）。**不在本轮**，由 C2 条件项承接。

### 6.3 推荐实现

**① 归一化（新模块 `scripts/lib/normalize.mjs`，纯函数）**

```text
normalize(s) = s.normalize('NFKC')      // 全角→半角、康熙部首等兼容字符
                .toLowerCase()
                .replace(/\s+/g, ' ')
```

- 首版**不做繁简转换**：需要字典表，收益/维护成本比不划算；进入漏检账本观察后再议。
- 归一化只用于"匹配与打分"，**输出仍用原文**（行号、片段、路径不受影响）。

**② 令牌化（`scripts/lib/tokenize.mjs`）**

- ASCII 标识符：`/[a-z0-9_$.:/#@-]+/g`（保留 `.` `:` `-` `/`，让 `kom.mjs`、`v0.0.29`、`src/lib` 整串成词）。
- CJK：连续汉字切 2-gram，并把整串也作为一个 token（保证"燃料账户"整体命中优先于 bigram 命中）。
- 单字 CJK 不作 token（噪声过大），但保留在 `hay` 里供 `includes` 兜底。

**③ BM25（`scripts/lib/bm25.mjs`）**

- `k1 = 1.2`，`b = 0.75`；`df` 按 unit 级统计（一次遍历 `unique` 的 units），`avgdl` 同批算出。
- 字段加权：标题命中 ×2，正文 ×1（实现上把标题 token 复制进词频表，权重 2）。
- 排序键：`deprecated → exactTier → bm25 → archive → order → start`
  - `exactTier`：2 = 完整查询串（归一化后）出现在标题或正文；1 = 所有查询词都进了标题；0 = 其他。
- 保留既有稳定兜底（`order` / `start`），确保同输入同输出。

**④ 片段选取**

`snippet()` 里的 `score` 从 `includes` 计数改为"命中 token 数"，避免长行靠重复子串刷分；截断口径不变（`SEARCH_SNIPPET_LIMIT` 码点）。

**⑤ 性能预算与观测**

- 复用 `metrics.jsonl` 的 `files/bytes` 与 `Date.now()` 差值；本轮只在 5k 条目夹具上要求 **P95 ≤ 现状 ×1.15**，绝对值门（<200ms）留给 P1-3。
- 若 df 统计让 `search` 内存峰值增长 >20%，退回"只对 top-N 候选算 BM25"（N=200），保排序质量、控成本。

**⑥ 兼容与质量闸**

- `search` 输出格式、字段、`id` 指纹、scope、时间过滤全部不变；变的只有排序。
- 质量闸分数会变：必须同 commit 跑 `npm run quality:record -- --note "P0-3 BM25"` 更新 `history.jsonl`，否则 CI 红——这是**有意变更**，不是回归。

---

## 七、设计期发现的文档偏差（已回改分析档）

| # | 分析档原说法 | 事实 | 处理 |
|---|---|---|---|
| 1 | "`pref`/`config set`/`reflect --apply` 当天的写入不会触发提醒" | `pref` 写**全局层**（`prefs.mjs` 用 `GLOBAL_HOME`），不在项目断链口径内；`config set` 写项目 `config.json`（配置，非记忆）；真正漏报的是 `reflect --apply`（写 `decisions.md`）与 `release` | 分析档 §4.2 与 §5 P0-1 改为"`reflect --apply`/`release` 等写记忆命令未登记；`pref`/`harvest` 不在口径内" |
| 2 | 指标"写入判据三选一：… / MEMVER 当日变化" | `MEMVER` 无历史快照（`.kom-lastver.json` 只存最后一次读），"当日变化"算不出来 | 改为两路：写者登记（`kind=memory`）+ git 当日提交触及 `memDir`；基线用 `wrapup-stats.mjs` 回溯 git |

---

## 八、关键风险

| 风险 | 触发信号 | 缓解 | 回滚 |
|---|---|---|---|
| 派发层埋点误伤读命令 | `batch list`/`config list` 后出现写者登记 | 显式子命令白名单 + 组 98 断言"读子命令不登记" | 删除埋点，退回原生 `markWriter` 调用 |
| capture 产噪 | `local/pending/` 超过 14 天堆积 | 只落证据、`--drop` 显式出口、14 天只提示一次 | 停用钩子模板，pending 目录可整删 |
| BM25 改变排序 → 质量闸红 | `npm test` 组 81 失败 | 同 commit 更新 `history.jsonl` 并写 note | 排序键加 `--no-bm25` 开关（临时），下版本移除 |
| 归一化伤中文标点 | `search` 中文查询命中数下降 | 只做 NFKC + casefold + 空白折叠；不做繁简 | 归一化函数加 `SEARCH_NORMALIZE=0` 逃生开关 |
| bench 题面与语料同源（自证） | R@5 高但 miss 账本不降 | 负例 ≥20% + holdout 30% + 第三方集转换脚本 | 以第三方集结果为准，seed-300 只做回归 |
| 性能回退 | `metrics.bytes` 不变但耗时 ×1.15+ | 只对 top-200 候选算 BM25 | 关闭 BM25，仅保留归一化 |

---

## 九、成功标准

| # | 指标 | 基线 | 目标 | 测量方式 |
|---|---|---|---|---|
| 1 | 收尾补齐率 | 2026-11-17 @ `70e8a22` + 未提交工作树：`daysWithWrite=1` / `daysWithLog=2` / `daysWithBoth=1` → **rate=100%**（样本仅 1 个写日，只作口径锚点，不作结论） | ≥95% | `node scripts/wrapup-stats.mjs --days 30`：`daysWithBoth ÷ daysWithWrite` |
| 2 | 断链提醒频次 | 改造前 4 周计数 | 下降 ≥50% | `wrapup` 触发计数（新增 metrics 行） |
| 3 | bench R@5 | 2026-11-17 @ `70e8a22` + 未提交工作树：**1.000**（seed-300，240 正例全中；自证语料，只作回归锚点） | ≥80% | `kom bench --from docs/quality/bench/seed-300.jsonl --json` |
| 4 | bench MRR@5 | 同上：**0.875**（60 条 B 类题应排第 2，实际全为第 2） | ≥0.65 | 同上 |
| 5 | bench 确定性 | — | 同 commit 两次 `--json` 字节一致 | `diff <(run1) <(run2)` |
| 6 | 题量与负例占比 | seed-300：300 题 / 负例 60（20.0%） | ≥300 题 / ≥20% 负例 | bench 自检，不足即失败 |
| 7 | 召回增益 | norm-12 专项集改造前 `r5=0.125`（seed-300 为 `1.000`，但该集不覆盖全角/空格） | +10pp | 同集前后对比：`bench --from docs/quality/bench/norm-12.jsonl` |
| 8 | 检索性能 | 5k 条目（5000 命中，空载 7 轮）：改造前 p50 180 / p95 185ms | ≤×1.15 → 实测 p50 180 / p95 191ms（**×1.03**） | 临时夹具逐轮计时（`BM25_MAX_DOCS=200` 兜底生效） |
| 9 | 回归 | — | `npm run check` 全过、`npm test` 0 失败、质量闸分数变动有记账 | CI |

---

## 十、本轮明确不做

- 不做语义/向量索引（C2 条件项，触发值未满足）。
- 不做 MCP、不做 UI、不做时间有效性（`--as-of`）、不做规模索引缓存（P1-3）。
- 不改变默认检索语义：仍是"标题链 + 条目内 AND"，BM25 只影响排序。
- 不自动生成日志内容，不自动删除 `local/pending/`。
- 不引入任何 npm 依赖，不调用模型，不联网。
- 不把第三方评测数据集提交进仓库。

---

## 十一、交付顺序与人工检查点

| 批次 | 卡片 | 检查点 |
|---|---|---|
| 第 1 批 | O1-01 capture 骨架 → O1-02 钩子与提示 | 跑 `kom capture` 看 JSON 字段是否够补写；钩子模板是否只提示不安装 |
| 第 2 批 | O1-03 判据事实化 + 基线 | 看 30 天基线数字，确认口径合理后再改判据 |
| 第 3 批 | O2-01 bench 装载 → O2-02 指标 → O2-03 300 题与确定性 | 首跑 R@5/MRR@5 记进分析档；确认两次运行字节一致 |
| 第 4 批 | O3-01 归一化 → O3-02 BM25 → O3-03 精确通道与记账 | 同 set 前后对比 +10pp 才收；质量闸记账后再提交 |

每批结束**停下来给用户看结果**，不连续推进；任何一张卡验收标准未全勾，不得开下一张。
