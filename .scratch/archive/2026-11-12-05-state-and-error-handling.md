# 状态管理与错误处理（D-05 / D-06 / D-08 / D-09）

- 发现日期：2026-11-12
- 等级：D-05 / D-06 / D-08 / D-09 均为 P1
- 状态：D-05 / D-06 / D-08 / D-09 已修复（D-09 的 Windows ACL 仍待验证）
- 涉及模块：`scripts/lib/prefs.mjs`、`scripts/lib/stale.mjs`、`scripts/lib/wire.mjs`、`scripts/lib/init.mjs`、`scripts/lib/git.mjs`、`scripts/lib/base.mjs`
- 返回台账：`2026-11-12-00-defect-register.md`

---

## D-05 · `pref --stale-ok` 后写入新偏好不自灭消音

**位置**

- `scripts/lib/prefs.mjs:34-95` — `cmdPref()` 正常写入路径**从不删除** `.stale-dismiss.json`；只有 `:37-45` 的 `--stale-ok` 分支会创建它。
- `scripts/lib/stale.mjs:13-20` — `staleDismissed()` 只看该文件的 `ts` 是否在 30 天内，不看之后有没有新条目。
- `scripts/lib/recall.mjs:162-167`、`:300-306` — 提醒前先判断 `staleDismissed()`。
- 承诺出处：`SKILL.md:98`「（写入自灭）」、`scripts/kom.mjs:118` usage「写入自灭」、以及 `prefs.mjs:43` 的命令回显「写入新 pref 自然恢复提醒周期」。

**现象与证据（沙箱复现）**

```
$ kom pref --stale-ok
✓ 全局偏好层停滞提醒已消音 30 天（写入新 pref 自然恢复提醒周期）
$ ls -a $KOM_HOME | grep stale
.stale-dismiss.json
$ kom pref "测试偏好：用中文回答"
$ ls -a $KOM_HOME | grep stale
.stale-dismiss.json          # 仍在
$ node -e 'staleDismissed()'
staleDismissed() = true      # 仍判定为「已消音」
```

**影响**：写入新 pref 后，`globalFreshness()` 的 gap 从 0 重新累积，14 天后本该提醒，但消音文件仍在有效期内 → 提醒被静默吞掉。最多可吞 16 天（新 pref 写于消音当天时）；写入越晚，可吞窗口越短。回显文案「自然恢复提醒周期」与实现不符。

**修复建议**：`cmdPref` 成功写入后 `fs.rmSync(STALE_DISMISS_FILE, { force: true })`；或让 `staleDismissed()` 比较消音 `ts` 与 `globalFreshness()` 最新条目日期，新条目晚于消音即视为失效（更稳健，能覆盖用户手工编辑 profile 的情况）。

**验收**：`--stale-ok` → 写新 pref → `staleDismissed()` 为 `false`；补一条自测断言。

---

## D-06 · 残缺指针块在 `wire` / `init` / `unwire` 三处静默或误导

**位置**

- `scripts/lib/wire.mjs:25-28` — `upsertBlock` 发现只有 `start` 没有 `end`（或反之）时 `warn` 并返回 `'broken'`。
- `scripts/lib/wire.mjs:129-147` — `wireGlobal` 循环里 `if (st === 'broken') continue;`，`wired` 不增加；`:148-151` 在 `wired === 0` 时汇总成「**未发现任何已安装编辑器的指令文件，本次没有写入**」（若其他入口写入成功，残缺入口只有逐文件 `!` 告警，没有汇总）。
- `scripts/lib/wire.mjs:176-189` — `wireProjectAgents` 只处理 `created` / `updated` / `appended`，**`broken` 无分支、无返回、无告警升级**；调用方 `cmdInit`（`init.mjs:97`）继续往下走并打印「✓ 项目记忆已初始化」。
- `scripts/lib/wire.mjs:232-249` — `removeBlock` 同样返回 `'broken'`；`cmdUnwire`（`:254-276`）只处理 `deleted` / `removed` / `none` / `absent`，`broken` 被静默忽略，最后输出「各编辑器指令文件中没有 keep-one-memory 指针块」。

**现象与证据（沙箱复现）**

构造 `AGENTS.md` 只含 `# AGENTS.md` + `<!-- keep-one-memory:start -->` + 一行用户内容：

```
upsertBlock 残缺标记 st = broken
--- wireProjectAgents 输出（下方若无 ✓ 行 = 静默失败）---
! ...\AGENTS.md 存在残缺的 keep-one-memory 标记块，请手工处理后重试
--- 文件内容 --- "# AGENTS.md\n\n<!-- keep-one-memory:start -->\n- 用户自己写的指针残留\n"
removeBlock st = broken
```

`wireProjectAgents` 没有任何成功/失败结论，`init` 仍会报告初始化成功。

**影响**

- 指针没写进去（必达通道断链），但 `init` / `wire` 的成功回显让用户以为接入完成；`unwire` 则反过来谎称「没有指针块」。
- 与项目自己反复强调的「无声失效最危险」（`args.mjs:12-13`、`:59-60`）原则相悖。
- 残缺块通常由手工编辑、合并冲突或半途中断产生，不是罕见场景。

**修复建议**：把 `broken` 视为明确失败——`wireGlobal` / `cmdUnwire` 汇总时单独计数并给出「N 个入口因标记残缺未处理 + 修复方法」；`wireProjectAgents` 返回状态，`cmdInit` 至少打印 `! 项目指针未写入（标记残缺）：<文件>`，必要时退出码置 1。三处共用同一个错误上报函数，避免各写一套。

**验收**：构造残缺块夹具，`init` / `wire` / `unwire` 均明确点名该文件与失败原因，不得出现「成功」「没有指针块」等误导性结论；补三条自测断言。

---

## D-08 · `gitRun` 吞掉全部异常，输出超限被当成「现场干净」

**位置**

- `scripts/lib/git.mjs:22-27` — `gitRun()` 的 `catch { return null; }` 无差别吞掉所有错误：`ENOENT`（git 未安装）、`EACCES`、`ETIMEDOUT`、`ENOBUFS`（输出超 `execFileSync` 默认 `maxBuffer`）、非 git 目录。
- `scripts/lib/git.mjs:32-57` — `gitScene()` 把 `null` 一律当「没有数据」：`statusOut` 为 null → `uncommitted = 0`，`last = '-'`，`aheadRaw` 为 null → `unpushed = null`。
- `scripts/lib/recall.mjs:197-213` — 依据 `uncommitted` 打印「接力棒可能过期」纪律或直接进入跨机器声明分支。

**影响**：大仓库 `git status --porcelain` 输出超过 1 MiB、或 git 临时不可用时，`recall` 不会说「现场不可用」，而是输出一条看起来正常的 `SCENE` 行且 `未提交变更 0 个文件`——**把探测失败伪装成工作区干净**，恰好绕开 `SKILL.md:63-64` 的现场校验。git 未安装 / `EACCES` 时 `gitScene` 返回 `null`，`recall` 还会打印「现场：非 git 目录」，把工具缺失误报成目录属性。同时 `gitRun` 未设置 `timeout`，git 挂起会拖死整个 CLI。

**修复建议**：区分「非 git 目录」与「执行失败」——用一次 `rev-parse` 判定环境，其余失败返回带原因的错误对象；`gitScene` 在失败时返回 `{ unavailable: true, reason }`，`recall` 打印「现场不可用（原因）」而**不输出 SCENE 干净结论**；为 `execFileSync` 显式设置 `timeout` 与可调 `maxBuffer`。

**验收**：模拟 git 命令失败（ PATH 中移除 git / 造超量输出）时，`recall` 明确提示现场不可用且不给「未提交变更 0」结论；正常仓库行为不回退。

---

## D-09 · `writeAtomic` 不保留原文件权限

**位置**：`scripts/lib/base.mjs:86-99` — 每次写入都新建 `.tmp-<pid>-<seq>` 文件后 `renameSync` 覆盖目标；临时文件权限由进程 umask 决定，代码从不读取或恢复原文件的 `mode`。

**影响**：POSIX 下用户显式设为 `0600` 的 `~/.keep-one-memory/profile.md`、`coding-style.md`，经一次 `kom pref` 后退回到 `0644`；同样，`wire` 重写 `~/.claude/CLAUDE.md` 等编辑器入口文件时也会丢失原权限。全局层放的是个人偏好、工具链约定，且常被同步到云盘/私有仓库，权限放宽属隐私回归。Windows 上文件 ACL 是否随 rename 丢失尚需单独验证，且 `chmodSync` 在 Windows 只影响只读位，不能作为 ACL 修复方案。

**修复建议**：覆盖已存在文件前 `statSync(p).mode`，写完临时文件后 `chmodSync(tmp, mode)` 再 rename；新建记忆文件时用显式安全默认值（如 `0o600`），并给 `KOM_HOME` 目录创建加 `0o700`。

**验收**：POSIX 夹具下把 `profile.md` 设为 `0600`，跑 `kom pref` 后权限仍为 `0600`；新建文件权限符合显式默认值。该断言在 POSIX 环境运行；Windows 不得用恒真跳过计入通过，ACL 行为单列待验证项。
