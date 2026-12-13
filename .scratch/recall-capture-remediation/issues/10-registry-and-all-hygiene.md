# RC-10 · 登记册与 `--all` 卫生

- Status: resolved（2026-12-12 实施完成，待本批收尾统一记 CHANGELOG / 升版）
- Type: task
- 优先级：P2
- 阻塞于：无
- 预估：0.5 天
- 关闭诊断条目：R-E3
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §1.4

## 证据

**登记册被 selftest 残留污染（R-E3）**：`registryRows()` = **5 条**，其中 2 条是临时目录：

```text
| proj | C:\Users\broke\AppData\Local\Temp\kom-selftest-3aTQq0\t-wBe7Dn\proj | - | .keep-memory | - | 2026-12-12 |
| proj | C:\Users\broke\AppData\Local\Temp\kom-selftest-ov1RcG\t-kcqBrC\proj | - | .keep-memory | - | 2026-12-12 |
```

两条路径均**已不存在**，且日期是今天——即自测运行期间写进了**真实**的 `~/.keep-one-memory/projects.md`。

**性能影响可忽略**：`kom search 记忆 --all` = **248 ms**（常规 230–245ms，增量约 20ms），扫 53 文件 / 303,920 字节 / 162 命中。

**真实问题在可信度**：`--all` 会尝试读 2 个不存在的项目层，读失败静默跳过；`skippedUnreadable` 计数与「最大来源」统计都被这两条拖累。`kom improve` 的 IMP-DEPLOY 提案同样按登记册行计算。

**矛盾点（本卡需一并查清）**：`scripts/selftest-harness.mjs:3` 声称「全程在临时沙箱进行（KOM_HOME / KOM_TOOLS_HOME 均指向沙箱）」，`kom()`（`:164`）确实注入 `KOM_HOME: opts.home ?? s.home`。但真实登记册里仍出现两行 selftest 路径——**说明至少有一条写路径逃过了沙箱**（可能是某个用 `raw spawnSync` 且未注入 env 的用例，或直调 `registerProject` / `touchActivity` 的用例）。

## 根因

**登记册的写入侧没有「拒绝明显无效行」的判据，且没有定期对账。**

- `registerProject` / `touchActivity`（`registry.mjs:25` / `:112`）按「谁调用就登记谁」，不校验被登记路径是否属于可长期追踪的项目。
- 沙箱逃逸使测试临时目录成为合法输入——**这是测试隔离缺陷，但登记册不该依赖测试自觉**。真正的防线应写在写入侧：以真实 `GLOBAL_HOME` 为目标时，拒绝登记临时目录。
- `--all` 读失败静默跳过，使污染不可见（违反 §八.4「不静默」）。

## 修复范围

- `scripts/lib/registry.mjs`：`registerProject`（`:25`）、`touchActivity`（`:112`）加写入侧判据。
- `scripts/lib/registry-read.mjs`：`registryRows`（`:44`）标记行状态（可读 / 路径缺失 / 临时目录）。
- `scripts/lib/doctor.mjs`：登记册卫生检查（只报告 + 建议命令，不自动改）。
- `scripts/lib/search.mjs`：`--all` 的跳过行点名。
- 追查用：`scripts/selftest-harness.mjs` 与 `scripts/selftests/*.mjs` 中未注入 `KOM_HOME` 的 `spawnSync` 调用点（只修该点，不改测试语义）。

## 修复要求

**A. 写入侧拒脏**

- [x] 当目标登记册是**真实** `GLOBAL_HOME`（`KOM_HOME` 未显式设置）且被登记项目路径位于 `os.tmpdir()` 下时，拒绝写入并给出明确错误：`拒绝登记临时目录：<路径>（自测应使用沙箱 KOM_HOME）`。
- [x] 沙箱 `KOM_HOME`（显式设置或指向临时目录）时**不**拦截——测试仍可自由登记临时项目。
- [x] `kom init` / `kom log` 在该情况下退出码非 0 且**不**产生半写行（登记册文件字节不变）。

**B. 存量脏行可清、可见**

- [x] `kom doctor` 增加一条登记册卫生检查：路径不存在的行 → 「`N 条登记行路径缺失（含 M 条临时目录残留），可用 kom forget <名> 清理`」，只报告不改写。
- [x] `kom forget` 对同名多行（上例两行都叫 `proj`）能用路径区分，避免只删第一条。
- [x] `--all` 的跳过必须点名：`! 跳过 2 个登记项（路径不存在）：proj @ %TEMP%\kom-selftest-…`，不再静默计入 `skippedUnreadable` 而不报。

**C. 找到逃逸点（一次性，不扩大范围）**

- [x] 用 `grep -n "spawnSync" scripts/selftests scripts/*.mjs` 逐个核对 env 注入，定位未注入 `KOM_HOME` 的调用点并补上。
- [x] 该修复必须配一条回归：故意用真实 env 跑一次 `kom init` 于临时目录 → 被 A 的判据拒绝（证明防线不依赖测试自觉）。

## 验收

- [x] 真实 `~/.keep-one-memory/projects.md` 清干净后 `registryRows()` = **3**；`kom doctor` 再无路径缺失告警。
- [x] 夹具：真实 home + 临时项目 `kom init` → 退出码非 0，错误文案含「拒绝登记临时目录」，登记册字节不变。
- [x] 夹具：沙箱 home + 临时项目 `kom init` → 成功（测试路径不受影响）。
- [x] `kom search 记忆 --all` 在有 1 条死路径时输出跳过点名行；无死路径时无该行。
- [x] `kom forget proj --path <具体路径>` 删掉指定行，同名另一行保留。

## 回归落点

- 大量自测用沙箱 `kom init`：A 的拦截条件必须严格限定「真实 GLOBAL_HOME + 临时路径」，否则会大面积转红。这是本卡最大的回归风险，先跑一次全量 `npm test` 再动手。
- `registryRows` 返回值增加状态字段：既有消费方（`search --all` / `improve`）需同步，逐处说明。
- 新增先红后绿：真实 home + 临时路径登记（修复前成功）→ 修复后被拒。

## Comments

- 2026-12-12：从诊断 v2 R-E3 落卡。诊断把本条定为「低」是因为性能影响可忽略（+20ms），但**可信度问题**独立于性能：`--all` 的「最大来源」和 `improve` 的部署提案都按登记册行算，脏行会污染这两个结论。
- 2026-12-12：本卡新增了诊断里没有的一条推断——`selftest-harness.mjs:3` 声称沙箱化，而真实登记册被写脏，说明存在逃逸点。诊断只记录了「有 2 条死路径」，未追因；卡内把「找到逃逸点」列为要求，但**防线以写入侧判据为主**，不依赖找到那一处。
- 2026-12-12：**逃逸点已定位，且不在卡里猜的那两类**。插桩（临时改 `runtime.mjs` + `registry.mjs`，跑完即还原）后全量自测只捕获到 4 个「无 KOM_HOME 且 cwd 在沙箱」的进程，它们都只是 `jsonl-runner`（不写登记册）。真正的写入点是**进程内直调**：`groups-z.mjs` 的 R7-12 段直接 `import { registerProject }` 并在 worker 进程里调用——worker 只继承 `npm test` 的环境（没有 KOM_HOME），于是 `GLOBAL_HOME` 解析成真实 `~/.keep-one-memory`。这解释了「`kom()` 明明注入了 env 却还是被写脏」：写入根本不经过 `kom()`。
- 2026-12-12：**A 写入侧判据**：`registry.mjs` 新增 `assertRegistrableSite(root)`，在抢锁**之前**判「未显式给 KOM_HOME（即目标是真实 home）+ root 在 `os.tmpdir()` 下」→ 抛 `userError('拒绝登记临时目录：…')`。`touchActivity` 同样条件下**静默跳过**（它只是刷新已有行；为一条本不该存在的行抛错会把已经成功的 `log`/`focus` 带崩）。`isTempPath()` 放在 `registry-read.mjs` 单点导出，写侧与体检共用，两侧都先 `realpath` 再比（Windows 上 `%TEMP%` 的短名/junction 会让字面前缀比漏判）。
- 2026-12-12：**B 存量可见 + 可清**：`registryRows()` 每行加 `status` / `temp`（既有消费方只用 `name/root/mem`，附加字段不改语义）；`doctor` 新增「N 行路径缺失（其中 M 条是临时目录残留）」逐行点名 + `kom forget --path` 出口，路径全在时报「N 行路径均存在」；`search --all` 在 `readText` 之前就把死行摘出来点名（`状态==='missing'` 直接跳过，不再靠读取失败后计数）；新增 `kom forget --path <登记路径>`。
- 2026-12-12：**`--path` 的语义比卡里写的更收紧一层**：只给 `--path` 时**路径是唯一查找键**，不按名字筛。原因实测出来的——登记行名是「登记当时的目录名」，沙箱里两行都叫 `proj` 而路径的 basename 是 `twinA`，按名筛会报「没有 twinA 的登记行」，把人引向错误结论。`--path` 与 `--dir` 同用直接拒收（一个键决定名字、一个决定行，两个都猜等于让人猜）。路径匹配用 `samePath` 精确比，不做前缀/包含。
- 2026-12-12：**实机结果**：真实登记册当时已被本轮多次 `npm test` 污染到 **18 条死行**（诊断时是 2 条，我跑验证时又添了 16 条——这本身就是最有说服力的证据）。用新的 `forget --path` 逐条清完，`registryRows()` = **3**（Lovebird / lens / keep-one-memory，全 active），`doctor` 转「✓ 全局登记册 3 行路径均存在」，`--all` 不再有跳过行。清理前已备份到 `%TEMP%\projects.md.bak-rc10`。
- 2026-12-12：**C 逃逸点修复**：R7-12 段整块搬进 `groups-ar.mjs` 的 G214，改成在**子进程**里跑（注入沙箱 `KOM_HOME`/`KOM_TOOLS_HOME`），断言语义不变，另加一条反向断言「登记只落沙箱登记册，不在真实 home」。
- 2026-12-12：**顺手消掉一个我自己造的红**：`assertRegistrableSite` 与 G213 让 `groups-f`/`groups-z` 顶过 G50 的 60KB 线（f 60975→61648、z 60692→62474）。把两块自成闭环的用例（RC-03 收尾判据 3 条、R7-12 4 条）搬进 `groups-ar.mjs`（G214，7 条断言），f→59681、z→59027。G50 的红名单回到基线 `{groups-b, groups-k, groups-y}`——这三个是存量超线，不是本卡引入。
- 2026-12-12：**自测新增 `G213`（groups-aq，16 条）**：`isTempPath` 正反例 / 真实 home 拒登记（退出码非 0、文案含「拒绝登记临时目录」、登记册字节不变、无沙箱名残留）/ 沙箱 home 放行 / doctor 报缺失并给命令 / `--all` 点名条数与项目 / 无死行时不留噪声 / `forget --path` 只删指定路径且保留项目行 / 未命中按路径说明。真实 home 段只摘 `KOM_HOME`、保留 `KOM_TOOLS_HOME`——否则 `init` 的编辑器接线会落到真实 `~/.claude`。
- 2026-12-12：全量 `npm test` **4287 通过 / 13 失败**，失败集合与基线逐条一致；跑前跑后真实登记册行数 **16 → 16**（不再被污染）。`npm run check` 145/145；`quality:record` 分数与历史一致。文档：`command-reference` 的 `forget` / `search --all` / `doctor` 三行与 `kom.mjs` 帮助注释同步。
