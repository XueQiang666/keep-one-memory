# UG-02 “下一步”退化为倒序历史

Status: ready-for-agent
Type: task
Blocked by: 无

- 来源：Lovebird 3 天产生 45 条“下一步”，其中 43 条是“接自焦点”，内容几乎全是“刚完成的票”。
- 优先级：P0（直接决定开场注入有没有用）
- 预估：1 天
- 落点：`scripts/lib/loops.mjs`、`scripts/lib/recall.mjs`、`scripts/lib/tidy.mjs`

## 现状与证据

- `setFocus` 把旧焦点原样追加到“下一步”：`- （接自焦点 <日期>）<旧焦点>`，只做“条目本体精确相等”判重（[scripts/lib/loops.mjs:142](file:///D:/workspace/keep-one-memory/scripts/lib/loops.mjs#L142)）。
- **现有机制已能处理显式完成态**：`doneState` 只认复选框契约（[scripts/lib/markdown.mjs:27](file:///D:/workspace/keep-one-memory/scripts/lib/markdown.mjs#L27)），`setFocus` 对 `- [x]` 旧焦点走 `doneArc` 转当日 log、不进“下一步”（[scripts/lib/loops.mjs:106-111](file:///D:/workspace/keep-one-memory/scripts/lib/loops.mjs#L106)）。所以本卡不是“补完成态判定”，而是“默认换防语义错了”。
- 实测条数：Lovebird 45（43 条接自焦点）、novel-selector 33、lens 22、novel-store 17；Jarvis 全文 93 条 `^- `，“下一步”区 28 条。
- Lovebird 的 45 条全部产生于 2026-12-09～12-11，典型内容：“ticket 29 已交付，等用户口令推进下一张票（30）”——这是刚完成的事，不是待办。
- `kom tidy --dry-run` 原话：“「下一步」条数超限：45 条 > 开场上限 12 条；条数超限本身不自动转存，需语义收敛”。
- `tidy` 对活环（含“等用户令 / 待验收 / 待拍板”）不移动（[scripts/lib/tidy.mjs:57](file:///D:/workspace/keep-one-memory/scripts/lib/tidy.mjs#L57)），而这类条目恰恰是堆积主体。
- 注入侧只取前 `budget.nextInjectItems` 条（默认 12，[scripts/lib/recall.mjs:131](file:///D:/workspace/keep-one-memory/scripts/lib/recall.mjs#L131)），第 13 条起永远看不见。

## 目标

1. 换焦点时，旧焦点默认视为“被取代”，进当日 log 的“换防”区，不再自动进“下一步”。
2. 只有显式要求保留（`--keep-old`）或显式标完成（`--done` / `[x]`）才走对应路径；**不从正文措辞推断完成态**（B77：正文 ✅ 不作数）。
3. 连续换焦点 10 次后，“下一步”条数不增长，且前 12 条全部是活跃待办。

## 方案要点

- `setFocus` 三态，全部由显式信号驱动：
  - `--done` 或旧焦点是 `[x]` → 现有 `doneArc` 路径，写当日 log“完成”区（不变）。
  - 默认（无 flag）→ 写当日 log 新增的 `## 换防` 区：`- <time> （被新焦点取代）<旧焦点>`；不写“下一步”。
  - `--keep-old` → 才追加 `- （接自焦点 <日期>）<旧焦点>` 到“下一步”，并带到期语义。
- `kom log --focus` 同样接受 `--done` / `--keep-old`，默认与 `focus` 一致（取代）。
- 硬上限：写入后若“下一步”超过 `budget.nextInjectItems`（12），把最旧的条目按日期移到当日 log 的“换防”区，保留一行指针 `- （更早 N 条见 log/归档）`；**不做同主题合并**（语义判断，违反本排期“只做机械判据”）。
- 注入侧不动：现有“前 12/45 条”统计已经够用（[scripts/lib/recall.mjs:132](file:///D:/workspace/keep-one-memory/scripts/lib/recall.mjs#L132)），不新增统计行。
- `tidy` 的“接自焦点 3 天转存”保留，作为兜底；不改成写入时判定（避免架空现有双轴）。

## 验收标准

- 新增自测（`focus` 组）：
  - 连续 10 次 `focus` 后“下一步”≤12，且旧焦点可在当日 log 的“换防”区检索到；
  - `--keep-old` 时旧焦点进“下一步”；
  - `--done` / `[x]` 时进 log“完成”区，不进“下一步”（扩展现有 doneArc 用例）。
- 对 Lovebird 真实文件跑 `kom tidy --dry-run`：报告“可转存 N 条”，人工确认后执行，执行后 ≤12 条。
- `boot` 注入的前 12 条全部是活跃待办，不含“已交付”类快照。
- 既有“接自焦点”判重、`doneArc`、`tidy --days` / 意图过期用例零回归。

## 风险与边界

- 默认“取代”会改变现有习惯：旧焦点如果确实是未完成待办，必须显式 `--keep-old`，否则会被移进 log（可检索，不丢）。
- 不引入完成态词表——`待提交`、`已交付但待验收` 这类边界靠词表必然误判，交给显式 flag。
- “换防”区是新分区，需同步更新模板与 `tidy` 的分区识别；不能让 `## 换防` 被 `/^##\s*下一步/` 误认。
- 不动“悬而未决”分区——它本身就是“等裁决”语义。

## 落地修订（2026-12-11）

- 默认语义：**A 取代**——旧焦点进当日 log 的 `## 换防` 区；只有 `--keep-old` 才进“下一步”。
- `## 换防` 放**当日 log**，不放 archive：换防属于当天事实；archive 只做 tidy 的机械转储。
- 批次模式例外：`kom batch start/done` 的焦点由 batch 维护，不走这条默认，避免中途换焦点把在途批次移走。

## Comments

- 2026-12-11：落卡。Lovebird 是现成回归样本，可直接拿来验收。
- 2026-12-11：复审修订。删除“完成态词表”“同主题合并”“注入统计行”；改为显式三态，承认 doneState/B77 现状。
- 2026-12-11：拍板落地。默认取代、换防进当日 log、批次模式例外。可开工。
