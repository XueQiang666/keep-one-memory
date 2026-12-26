# 01：架构深化候选优先级与触发条件（C1 → C3 → C6）

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**这张卡是什么：** 2026-12-26 架构评审（`/improve-codebase-architecture`）产出的 6 个深化候选，按「缺陷风险 × 改动成本 × 谁解锁谁」排定优先级，并写死挂起项的开工触发条件。**本卡不改代码**：待维护者选定先做哪一项后，把选中项拆成独立的实现卡（建议编号 02 起），本卡只作选型与后续拆卡的依据。

来源报告：`D:\Temp\architecture-review-20261226-170157.html`（临时目录文件，会随系统清理；要点已全部落到本卡，不依赖原报告）。

## 优先级表

| 顺序 | 候选 | 强度 | 成本 | 证据落点 | 状态 |
|---|---|---|---|---|---|
| **P0** | **C1** status 摘要不再解析自己的输出 | Strong | 小 | `recall.mjs:753-867` · `groups-bd.mjs:73-87` · `groups-ae.mjs:110` · `groups-ag.mjs:114-115` | 首选，可直接拆卡 |
| **P1** | **C3** 目标安全判定收成一个 module | Strong | 中 | `host-write.mjs:18-23/33-124` · `deliverable.mjs:195-223` · `console.mjs:114-122` · `hooks.mjs:617-634` · `wire.mjs:368-370` | 次选，有近期缺陷背书 |
| **P2** | **C6** tidy 的轴清单与运行器只有一份 | Worth exploring | 小 | `tidy.mjs:461-499/532-650` · `loops.mjs:77-95/272-278` | 插空卡 |
| **P3** | **C5** 写命令共用一个写会话 interface | Strong | 大 | `loops.mjs:320-328/370-456` · `batch.mjs:283-400` · `handoff.mjs:78-79/113-115` · `config.mjs:492-520` | 立卡不先开工，挂触发条件 |
| **P4** | **C2** 偏好审批：一个读模型替代四本账 | Strong | 中偏大 | `prefs.mjs:38-44/55-72/234-247/266-306/313-340/359-379/470-494/515-535` | 挂触发条件 |
| **P5** | **C4** 宿主差异变成 adapter，不是特性标志 | Worth exploring | 大 | `hooks.mjs:29-53` 及 54 处 `.dsh/.toml/.miaoshou/.ps` 分支 · `hooks-miaoshou.mjs` · `console.mjs` | 挂触发条件 |

排序理由一句话：C1 调用面只有 `cmdStatus` 自己且解锁后续 recall/status 拆分；C3 是唯一有 0.1.11 真实缺陷（Windows junction 删除/覆盖穿透，`e5ae72c` 改的正是 `deliverable.mjs` + `host-write.mjs` + `io.mjs`）背书的；C6 最便宜且轴还在长（近 40 提交 `tidy.mjs` 改了 7 次）；C5 正确性价值最高但跨四个命令面、回归面最大；C2 是 locality 不是止血（21 个测试文件引用 pref）；C4 是纯预付成本（10 宿主，暂无第 11 个宿主需求）。

## 候选要点

- **C1** `cmdStatus` 先 `captureStdout(renderStatus)` 再把打印文本喂给 `statusSummary` 按前缀/正则重解析（`recall.mjs:792-857`）；改措辞就静默失配，测试只能喂合成文本。**变化**：状态计算返回结构化结果，`render` 与 `summarize` 消费同一份，删掉文本重解析。**调用面**：生产调用 `statusSummary` 只有 `cmdStatus`（`recall.mjs:866`），1 个测试文件引用。**顺手带上**：`runtime.mjs` import 时冻结 `CWD`、`boot.mjs:96` 运行期 `chdir`、`recall.mjs:762` 的 `findProject(CWD)` 读冻结值（15 个模块用 `CWD`），在重写 `cmdStatus` 时一并改掉。
- **C3** 「哪种目标可覆盖」有两份实现（`assertSkillCopyTarget` / `assertHostChangesCurrent`），`pathIdentity` 有两个副本（`deliverable.mjs:220` 私有 vs `host-write.mjs:18` 导出），事务边界漏在三个调用方（wire 裸 `writeText`、hooks 自己回滚、console 手算计划哈希）。**变化**：目标身份与可覆盖策略归一个 module，事务入口包住校验、回读、回滚。**边界**：只合策略与事务边界，不改备份/回滚文件格式（A2 拍板不迁格式）。
- **C6** `tidyOnWrite`（`tidy.mjs:461-499`，逐轴吞错）与 `cmdTidy`（`tidy.mjs:573-578`，抛出 + 额外 `refreshDecisionIndex`）各排一遍同一组轴。**变化**：一份轴清单 + 运行器，两个入口只选轴与失败策略。**调用面**：`tidyOnWrite` 只有 `loops.mjs` 一个调用方，1 个测试文件引用。
- **C5** 每个写命令手工排 `lockForCommand → assertVersionForWrite → 写 → touchActivity / markWriter / noteVer`，`loops.mjs:345-352` 注释记录过顺序错导致的半写；`batch.mjs` 有六组重复。**变化**：一个写会话边界持有锁、对账、写者登记、收尾，命令只给内容与分片。**注意**：跨切面，按命令逐批迁，不做大爆炸。
- **C2** 「一条批准是否仍有效」在回执、旧位置回执、撤销、过目、基线之间手工拼，六个调用点各写一遍；`readRecords`/`writeRecords` 是 `jsonl.mjs` 的平行实现。**变化**：审批状态收成一个读模型 module，命令与 recall 提示消费同一视图；账本格式不动。
- **C4** `HOOK_TARGETS` 只有元数据，行为靠 `t.toml`/`t.dsh`/`t.miaoshou`/`t.ps` 在 plan/inspect/install/status 反复分支（54 处）。**变化**：每种格式一个 adapter，共享同一目标契约。三种真实格式（JSON/TOML/扩展）构成真 seam。

## 触发条件（挂起项开工条件）

- **C5**：再出一次「顺序错 / 漏登记」类缺陷，或要加第 5 个写命令。
- **C2**：要改审批的撤销 / 过目 / 过期判定，或出现两处判定不一致的真缺陷。
- **C4**：接入新宿主，或宿主分支再出一次缺陷。

## 共同约束

- 纯重构行为零变化（输出 / 落盘 / 退出码不变）；涉及输出的改动必须有定向用例并写进 `CHANGELOG.md` 的 `## [未发布]`。
- 新增依赖边同步组 117 只读层白名单（`scripts/selftests/groups-u.mjs`）与组 222 方向锁（`groups-au.mjs`）；源码形态守卫（`groups-ae` / `groups-ag` 等）随重构同步改。
- 不升版本、不自动提交；不新增顶层子命令、不引依赖、不改 Markdown 唯一事实源。
- 验收门：`npm run check` 通过，全量 `npm test` 不引入新失败（当前基线 6290 通过 / 0 失败）。

## 验收（本卡）

- [x] 维护者选定第一项（默认 C1）→ 在 `issues/` 下拆出对应实现卡（02 起），本卡改 `Status: resolved` 并在 Answer 记一句「拆到哪张卡」。
- [ ] 若维护者改选其他候选或整体搁置：在本卡 Comments 记一句原因，并把对应项状态改掉。

## Comments

- 2026-12-26：由 2026-12-26 架构评审（`/improve-codebase-architecture`）产出，6 个候选均逐条核对过 `file:line` 证据。上一轮「把 status 从 `recall.mjs` 拆出去」的提案在此被降级为 C1 的后续：拆文件只改行数不改 depth，C1 把 status 变成结构化结果之后，拆 status 才有独立可测的 interface 可谈。

## Answer

2026-12-26 维护者选定 C1 → 已拆为卡 02（`./02-status-structured-result.md`，已收口 resolved）。其余候选（C3 / C6 / C5 / C2 / C4）保持挂起，触发条件见本卡「触发条件」节，开工时再按各自另立卡。
- 2026-12-26：C1（卡 02）已 resolved 并提交（`1d1504e`）；维护者选定 C3 → 已拆为卡 03（`./03-target-safety-transaction.md`，Status: ready-for-agent）。
- 2026-12-26：C3（卡 03）已 resolved 并提交（`b981ab9`，自测组 281，全量 6340 通过 / 0 失败）；维护者选定 C6 → 已拆为卡 04（`./04-tidy-axis-runner.md`，Status: ready-for-agent）。
- 2026-12-26：C6（卡 04）已 resolved（工作区改动未提交，自测组 282）。
- 2026-12-26：两轴复审（Standards / Spec）后修一轮：C3 补 `backupLinks` 哈希排除、wire 去重恢复逐项回显、`rollbackNote` 改走 opts、target-safety 去掉未用 `identity`；C6 轴 key 收成轴表一处（`scopes` 取代 select 清单）、写侧 budget 选项复原、cmdTidy 局部改名；文档补 decisions / glossary / state-files / spec.md。
