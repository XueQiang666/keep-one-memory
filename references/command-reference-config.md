# 命令参考：改进提案 / 版本质量闸 / 参数（config）

## 改进提案（improve）

| 命令 | 说明 |
|---|---|
| `improve` | 只读改进提案（0.0.28，M7）：汇总五个证据面——metrics（`improve.windowDays`（默认 90）内的 eval 分数趋势 / replay 残留 / reflect 候选数）、reflect 候选（重复结论 / `[待确认]` 积压 ≥`improve.staleMin`（默认 3）/ 缺词候选）、漏检账本复发词、跨项目判噪回流、部署漂移（doctor 维度的只读子集）——生成「证据 → 建议 → 验收 → 回滚」四段式提案。**每条建议必须引用证据键**（`term= / set= / file: / date=`），证据行能在对应账本里复核；无证据的规则模板拒收（代码级硬检查）。九条规则：IMP-EVAL-DROP（同 set 相邻两行任务类下降 → 先查调参账本）/ IMP-GLOSSARY / IMP-MISS-REPEAT / IMP-REPLAY-STILL / IMP-LEARNED / IMP-DUP（重复结论并条；被 `rej:merge:` 拒绝值抑制且未过期的组不作为证据、不按规则号整体判噪，每组提案的 action/rollback 给该组 `rej:merge:` 否决与撤销命令）/ IMP-STALE / IMP-TUNING-UNMEASURED（调参后无 eval 行）/ IMP-DEPLOY。提案 0 条时逐条交代每条规则的证据量与门槛——零提案 ≠ 零扫描。只读：不改写任何记忆、不动 memver；落 `metrics.jsonl`（`cmd:"improve"`，rules/suggestions/byRule），因此 `KOM_READ_ONLY=1` 拒收（与 `--eval` 同类） |

## 版本质量闸（M8）

`docs/quality/`（git 内，`local/` 被 gitignore 进不了 CI，fixture 放这里正是为此）：

- `fixture/memory/`：最小记忆层（decisions / glossary / open-loops / log/2026-11-01.md）。
- `fixture/eval-queries.json`：冻结查询集（`set: quality-fixture-v1`，schema 2；任务 3 / canary 1 / neg 1）。**改题面必须重新记账**。
- `history.jsonl`：每个已发布版本一行期望分数（`{version,date,set,taskP,taskT,canaryP,canaryT,negP,negT,note?}`）；发版升版本时记，未发布改动不追加。
- `npm run quality:record`：开发者在临时沙箱用 fixture 跑一次 eval 并与末行对比——同分不追加（幂等），漂移则追加新行（带 `--note`）；CI 不跑它。

组 81 在 `npm test` 内完成闸判定：沙箱装载 fixture → 跑 `reflect --eval --eval-file` → 断言分数等于 history 末行（任务类 / canary / neg / set 四项）——引擎或 fixture 改动导致漂移即 CI 红。另含两路变异测试证明闸真的会红：删 fixture glossary 一行、改题面 expect。

## 参数（config）

默认值单点在技能目录的 `config.defaults.json`；`scope=project` 的参数可在 `.keep-memory/config.json` 用扁平 `{ "键": 值 }` 覆盖，`scope=global` 的只能改默认值文件。未知键为向后兼容降级： recall / boot 按默认值继续并明确提示；类型、范围、跨项目 scope 与参数关系非法仍拒收。代码不写同义字面量，组 78 有源码扫描断言。

| 命令 | 说明 |
|---|---|
| `config [list]` | 列出全部参数与现值：项目可覆盖组显示「默认 / 项目」来源，跨项目组标「锁定」；同时报项目覆盖文件与调参账本条数 |
| `config <参数名>` | 单项详情：类型、范围、scope、默认理由、覆盖状态、最近一次调参记录。参数名支持唯一后缀（`staleDays` → `reflect.staleDays`） |
| `config set <参数名> <值> --basis "<依据指标>"` | 覆盖项目参数：严格读取原配置，校验 scope / 类型 / 范围 / 参数间关系后以本地 journal 提交配置与账本；任一提交失败恢复事务前状态，进程中断后下一次 `config set`／`unset` 先恢复再 CAS。`--basis` 必填（少于 4 字拒收）——没有依据的调参只是流水。跨项目参数、未知参数、矛盾组合（硬预算 < 软预算等）一律拒收 |
| `config unset <参数名> --basis "<原因>"` | 删除项目覆盖、回默认值，同样走 journal 提交与恢复。本来就未覆盖时幂等成功且不重复记账 |
| `config log` | 打印调参账本 `local/reflect/tuning.jsonl`：日期 / 参数 / 旧值 → 新值 / 依据（`unset` 标「撤销覆盖」） |

```json
// .keep-memory/config.json —— 覆盖是项目契约的一部分，建议随仓库提交
{ "reflect.staleDays": 7, "budget.nextInjectItems": 8 }
```

账本在本机 `local/`（不入 git、不入 MEMVER）。回滚 = `config unset` 一行，或把值改回旧值；两种都会再记一笔，历史不覆盖。刻意不外置的常量（事件去重窗口、至少留一条「下一步」等）列在 `config.defaults.json` 的 `fixed` 段并附理由。
