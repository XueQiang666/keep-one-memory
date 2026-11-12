# 写前对账与并发一致性（D-03 / A-02 / A-03 / A-04）

- 发现日期：2026-11-12
- 等级：D-03 P0；A-02 P1；A-03、A-04 P2
- 状态：D-03 已修复；A-02 / A-03 已修复；A-04 已统一
- 涉及模块：`scripts/lib/tidy.mjs`、`scripts/lib/loops.mjs`、`scripts/lib/memory.mjs`、`scripts/lib/batch.mjs`、`scripts/lib/registry.mjs`、`scripts/lib/wire.mjs`
- 返回台账：`2026-11-12-00-defect-register.md`

---

## D-03 · P0 · `tidy` 不做写前对账却刷新基线，抹掉外部改动告警

**位置**

- `scripts/lib/tidy.mjs:542-603` — `cmdTidy()` 全程**不调用** `assertVersion`；写锁在 `:553`，并行强信号阻断在 `:557-564`。
- `scripts/lib/tidy.mjs:602` — 瘦身成功后调用 `noteVer(proj, 'write', 'tidy')`，把 last-read 基线续成新指纹。
- `scripts/lib/loops.mjs:112` — `cmdFocus()` 的对照组：`assertVersion(proj, args?.options?.['if-ver'] || readLastVer(proj))`。
- `scripts/lib/memory.mjs:253-272` — `assertVersion` 的拒写与恢复路径。
- `references/command-reference.md:68` — 明确写了「`tidy` 只做机械转存、不做 last-read 对账」；**因此这不是漏实现，而是例外设计没兜住后果**。

**现象（沙箱对照实验，已复现）**

两组沙箱项目都先 `init` + `recall` 落基线，再由「外部会话」直接编辑 `.keep-memory/open-loops.md`，在「下一步」分区插入一行完成态勾行。

```
=== 场景 A：recall → 外部直改 → focus（应拒写）===
✗ MEMVER 已从 fd42fef9 变为 401aee10——记忆层在你读取后被改过
  （并行会话、另一台机器同步落地、或对记忆文件的直接编辑）：先 kom recall 重读…
focus 退出码=1

=== 场景 B：recall → 外部直改 → tidy → focus ===
✓ 接力棒瘦身：转出 1 条（完成态 1 …）→ open-loops-archive.md（MEMVER 85e77e25）
tidy 退出码=0
✓ 已刷新 open-loops 当前焦点 → B 焦点（MEMVER 178c8d14）
focus 退出码=0
```

同样的外部改动，A 组被正确拦截并给出 `git log -p` 回放路径；B 组被 `tidy` 直接消化（把外部写入的条目搬进归档），随后 `noteVer` 把基线刷新成新指纹，此后的 `focus` 认为「记忆层没被改过」而放行。**外部改动的证据与告警同时消失**。

**影响**

- 直接击穿 `SKILL.md:65-67` 的核心安全契约「写记忆前自动比对，记忆层被外部改过即拒写」。
- `tidy` 不只是转存：它会改写 `open-loops.md`、`decisions.md`、单日日志，并删除日报（`tidy.mjs:385`）。一个具备实质破坏力的写命令却豁免对账。
- `recall` 会自动调用同一套瘦身（`autoTidyAtRecall`），用户无需显式跑 `tidy` 就可能走上这条路径。
- 分支切换差异、并行会话、另一台机器同步落地这些原本要靠拒写暴露的场景，都可以在「先 tidy 一下」后被静默吞掉。

**根因**：`noteVer` 的语义是「写成功后自续指纹，让链式写不互相拒」，其前提是**这次写已经通过对账**。给未对账的写命令也调用它，等于替外部改动背书。

**修复建议**（择一，推荐 1；已采用方案 1，2026-11-12）

1. `cmdTidy` 在 `lockForCommand` 之后补 `assertVersion(proj, readLastVer(proj))`，与 `focus` / `log` / `batch` / `release` 对齐；`references/command-reference.md:68` 同步改写。
2. 若确实要保留「机械转存不阻塞」的定位，则**移除 `cmdTidy` 末尾的 `noteVer`**（或不使其覆盖外部变更后的基线），并在输出里显式提示「本次未做写前对账」。
3. 无论选哪种，`autoTidyAtRecall` 路径应单独评估：读命令自动瘦身刷新基线的行为需与 A-01 一并说明。

**验收**：重跑上述 A/B 对照，B 组的 `tidy` 应拒写（退出 1）或明确告警且 `focus` 仍拒写；现有 tidy 自测不得回归。

---

## A-02 · P1 · 多文件写入无事务

**代码依据**

- `scripts/lib/batch.mjs:251-261` — `batch done` 先 `saveBatch(b)` 标记卡片完成，再 `setFocus(...)` 推进焦点水位，最后 `touchActivity` / `noteVer`。
- `scripts/lib/tidy.mjs:188-203` — 「先归档后改棒」是少数显式设计了顺序的地方，但仅靠顺序，没有回滚；崩溃窗口是「归档写成功、主文件写失败 / 进程被杀」，重跑会重复归档（与 D-04 同一根因）。
- `references/command-reference.md:77-79` — 承诺「单文件原子替换」，同时承认机械状态写「只降级、不阻塞命令」。

**影响**：`writeText` 保证单文件原子，不保证命令原子。中途失败会留下「卡已完成但焦点没推进」「已归档但主文件未清理」「日志已记但登记册没更新」等半状态；这类状态不会自愈，且 MEMVER 已变化。

**建议**：为多文件命令引入轻量写前快照 / 逆操作清单，或至少把「关键状态文件」与「派生状态文件」的写入顺序固定并在失败时打印可执行的恢复提示；在文档中把「单文件原子」与「命令级事务」的边界讲清楚。

**修复（2026-11-12）**

- `batch done` 在写入前快照批次卡与 `open-loops.md`；任一步失败即回滚两者，回滚不完整时明确要求人工核对。
- `tidy` 的日志归档已带幂等标记（D-04），崩溃重跑只补未完成部分；文档新增「命令级写入」边界说明，明确单文件原子不等于命令级事务。
- 未做通用事务框架：其余多文件命令维持顺序写 + 幂等/自愈，避免为低频失败引入过度设计。

---

## A-03 · P2 · 全局层锁粒度单一，且靠调用方自觉传 `lock:false`

**代码依据**

| 用途 | 锁 key | 位置 |
|---|---|---|
| `wire` 写各编辑器指令文件 | `GLOBAL_HOME` | `wire.mjs:108` |
| `touchActivity` 写 `projects.md` | `GLOBAL_HOME` | `registry.mjs:102` |
| `writeRunEntry` 写 `run/<repoId>.json` | `GLOBAL_HOME` | `memory.mjs:151` |
| `registerProject` / `forget` / `pref` | `GLOBAL_HOME` | `registry.mjs:22`、`:158`、`prefs.mjs:41`、`:51` |

`registry.mjs:124` 的 `registerProject(..., { lock: false })` 是为避免同进程二次抢锁的隐式约定：一旦新调用方忘记传，就会自己锁死自己；反之若误传 `lock:false` 则变成无锁读改写。

**影响**：互不相关的全局元数据操作被串行到同一把锁，吞吐量与失败域耦合；锁 key 与实际写入目标（编辑器指令文件在 `TOOLS_HOME` 下）也不一致，语义靠注释维系。

**建议**：按实际写入目标细分锁 key（`projects.md` / `run/<id>.json` / 指令文件），并把「调用方已持锁」改成由锁模块自身可重入判断，去掉布尔参数。

**修复（2026-11-12）**

- `lock.mjs` 新增 `holdsLock(keyPath)`，锁模块自行判断当前进程是否已持有该锁；`registerProject` 移除 `lock: false` 参数，改为已持锁则复用、未持锁才抢锁，`touchActivity` 调用同步调整。
- 锁 key 细分未做：全局层写操作频率低，单一 key 的吞吐损失可忽略；保持「可重入判断」这一最小修复，避免同时改动锁协议与调用面。

---

## A-04 · P2 · 并发模型是启发式，文档却用「拒写 / 必达」强表述

**代码依据**

- `scripts/lib/memory.mjs:79-81` — 源码自己写明「双会话双活时后写者会被先写者的自续喂饱（缺省对账拦不住）」。
- `scripts/lib/memory.mjs:114-117`、`:214-248` — 并行判定依赖 10 分钟窗口、pid 存活、接力棒 mtime 与焦点是否以「执行 」开头。
- `scripts/lib/lock.mjs:1-4` — 锁只覆盖本机进程。
- `references/sync-guide.md` 与 `references/command-reference.md:88-89` — 承认跨机器靠人工合并。

**冲突**：`SKILL.md:65-67` 的「即拒写」与 `SKILL.md:36` 的「必达」等确定性措辞，而实际保证是 best-effort：本机锁 + 内容指纹 + 启发式在场提示 + 跨机器人工合并。用户据此可能高估保护强度（D-03 正是这种高估被利用的例子）。

**建议**：在 `SKILL.md` 与 `references/recall-protocol.md` 增加一段显式的「保护边界」——列出能拦住 / 拦不住的场景（人工直改、编辑器直接编辑、云盘落地、双会话双活、跨机器），并把强表述改成条件式；代码注释里的自述应同步进用户可见文档。

**修复（2026-11-12）**

- `SKILL.md` 新增「保护边界（best-effort）」：能拦本机两进程同时写、读后被直接改、`tidy` 崩溃重跑；拦不住双活自续、云盘延迟、编辑器直改、跨机器并发。
- 「必达」改为「默认保证；双活 / 跨机器冲突除外」，「即拒写」改为「在本机可检测范围内拒写」。
- `references/recall-protocol.md` 同步加入保护边界段，避免只在技能入口说明。
