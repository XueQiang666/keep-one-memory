# 02：换防三态——旧焦点默认进「换防」区

Status: resolved
Type: task
Blocked by: 无
优先级：P0

**要构建什么：** 手工换焦点（`kom focus`、`kom log --focus`）时，被取代的旧焦点默认写进当日日志新增的「换防」区，带时间与「被新焦点取代」标记，不再出现在「下一步」。旧焦点确实没做完时用 `--keep-old` 留在「下一步」，沿用换防快照的形态与到期语义；旧焦点已完成时用 `--done`（或把它勾成完成态）转入当日日志「完成」区。批次内部流转不受影响。连续换焦点十次，「下一步」条数不增长。

不从正文措辞推断完成态，不做同主题语义合并。

对应用户故事：spec 第 1–5、9 条。落地 UG-02，并按 spec 取代其方案要点里「不改成写入时判定」一句。

- [x] 连续十次 `kom log … --focus …` 后「下一步」条数不增长，且十条旧焦点都能在当日日志「换防」区检索到；
- [x] `--keep-old` 时旧焦点以换防快照形态进入「下一步」；`--done` 与完成态勾行进入「完成」区，不进「下一步」；
- [x] 批次 start / done / close 引起的焦点变化，行为与现状逐字节一致；
- [x] 日志骨架与分区顺序含「换防」；开场七日摘要不摘「换防」；
- [x] 两个开关指错命令时被拒收（沿用开关白名单的严格解析）；
- [x] 模板、技能入口（中英）、采集规则、命令参考、瘦身说明同步新默认；
- [x] 既有换防判重、完成态转存、瘦身双轴用例零回归；`npm run check`、`npm test`、`build --check` 全绿；
- [x] 在 Lovebird 真实接力棒的副本上预演：按新默认连写三次，「下一步」无新增快照；
- [x] patch 升版与 CHANGELOG（「变更」）；UG-02 卡的处置意见记入本卡 Comments，不自动关闭它。

## Answer

2026-12-19 实现完成（未提交；按同日仓库版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 变更`，版本仍 `0.1.1`，未升 patch）。

- 写侧三态落在 `scripts/lib/loops.mjs` 的 `setFocus`：非 `quiet` 手工换焦点时，默认把未完成旧焦点写成 `- HH:MM （被新焦点取代）<旧焦点>` 追加到当日 log「换防」区（`appendLog` 遇旧日志缺该分区按 `LOG_HEADINGS` 顺序自愈补回）；`--keep-old` 走原快照路径（`（接自焦点 日期）` + 精确判重 + tidy 到期语义）；`--done` 或旧焦点本身是完成态勾行（`doneState`）进当日 log「完成」。`quiet`（batch start/done/close）仍不归档、不写换防，行为不变。
- 开关：`scripts/lib/args.mjs` 白名单新增布尔开关 `--keep-old`、`--done`，分别登记在 `focus` 与 `log` 的 `CMD_SWITCHES`（其他命令指错拒收）；`checkOldFocusFlags` 拦互斥组合与 `log` 未带 `--focus` 的无效使用。`--done` 对与旧焦点同文的显式替换也照常转存「完成」。
- 日志：`LOG_HEADINGS` / `LOG_SKELETON` 改为 完成 → 换防 → 结论 / 踩坑 → 未竟；`recall` 七日摘要只认「完成」「结论 / 踩坑」分区，不摘「换防」。
- 同步文档：`templates/project/open-loops.md`、`templates/project/log/_template.md`、`SKILL.md` / `SKILL.en.md` 脚本块、`references/capture-rules.md`、`references/command-reference.md`、`references/memory-hygiene.md`、`scripts/lib/usage.mjs`（`--help`）；`markdown.mjs` / `tidy.mjs` 快照注释纠正为 `focus --keep-old` 写入。
- 测试：新增组 225（`scripts/selftests/groups-ax.mjs`）覆盖十条验收（十连换防、`--keep-old`、`--done`/完成态勾行/同文 `--done`、批次不变、骨架顺序与七日摘要排除、开关拒收）；既有用例外更新：组 6 默认换防预期、组 25/28/31/112 用 `--keep-old` 保持快照判重/归档断言、组 63 围栏焦点改断言进 log「换防」、组 40 `LOG_HEADINGS` 计数 3→4。
- Lovebird 预演：复制 `D:\workSpace\Lovebird\.keep-memory` 到临时目录（独立 `KOM_HOME`），按新默认连写三次 `kom log --focus`；「下一步」50 行、`接自焦点` 40 条前后不变，原焦点与两次预演焦点都落在当日 log「换防」区。
- 验证：`npm run check` 157/157；定向 8 组（6/25/28/31/40/63/112/225）513/0；全量 `npm test` 4510/0；`kom build` + `build --check` 通过（117 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。原卡 `.scratch/kom-usage-gaps/issues/02-next-steps-history-degradation.md` 仍 `ready-for-agent`，开工放行待用户。
- 2026-12-19：实现完成并自审（两轴：Standards/Spec）。修正评审发现：`command-reference.md` 表格竖线转义、组 63 缺 `TODAY` 导入、组 25 旧默认断言、同文 `--done` 被去重吞掉、快照注释误称 tidy 写入。
- 2026-12-19：原 UG-02 卡（`.scratch/kom-usage-gaps/issues/02-next-steps-history-degradation.md`）处置意见：核心目标（换焦点默认取代进 log「换防」、`--keep-old`/`--done` 三态、批次例外）已被本卡落地，建议由用户确认后关闭该卡；其方案要点里的「硬上限：写入时把最旧条目移出下一步」与「不改成写入时判定」两项按 spec 由后续写入时转存/摘要排序卡承接，不在本卡范围。未自动改动该卡状态。
