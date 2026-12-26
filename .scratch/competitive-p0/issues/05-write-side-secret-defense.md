# 05：写侧密钥扫描 defense 与 --redact / handoff check 升级（B3b）

Status: resolved
Type: task
Blocked by: 03
优先级：P0

**要构建什么：** 在密钥进入共享记忆 Markdown 或待审偏好队列之前把它拦下来。抽出单一 `defense` 密钥扫描模块（卡 03 已建 `defense.mjs` 并放入 `instructionFlags`，本卡往里加 `scanSecrets` / `redactSecrets` 并让 `harvest` 脱敏规则改为同源引用、行为零变化），在 `kom log`（正文与 `--focus`）、`kom focus`、`kom pref`（偏好正文提交及审批落盘）写盘前扫描用户文本：默认整笔拒写（非零退出、不回显密钥原文、文件原样不动），显式加 `--redact` 时把命中内容替换为 `〔已脱敏 · 模式名〕` 再写入并回显脱敏提示。同时把精确密钥规则并入 `kom handoff check` 并在交接模板与文档写明「填完交接正文必跑 check」。

对应 spec：`../spec.md`「实现决策 §4 B3」的 `defense` 扫描模块、写侧接入点、`--redact` 参数注册、`handoff` 部分，「用户故事」21–25，以及「补充说明」B3 最小威胁模型。

落点：`scripts/lib/defense.mjs`（扩展导出 `scanSecrets` / `redactSecrets` 与共享规则表）、`scripts/lib/harvest.mjs`（删私有 `REDACT_RULES` 副本改为 import 单点，导出 `redactLines` 行为不变）、`scripts/lib/loops.mjs`（`cmdLog`/`cmdFocus` 写侧接入）、`scripts/lib/prefs.mjs`（`cmdPref` 偏好正文首次落盘前与审批写入前兜底）、`scripts/lib/handoff-read.mjs`（`cmdHandoffCheck` 并入精确密钥规则）与 `scripts/lib/handoff.mjs`（`handoffTemplate` 提示行）、`scripts/lib/cli-spec.mjs`（`log`/`focus` 的 `flags` 与 `usage` 行，因这两命令走 `specUsage` 自动帮助）、`scripts/lib/args.mjs`（`pref` 的 `LEGACY_CMD_SWITCHES` 与 `LEGACY_BOOL_FLAGS`）、`scripts/lib/usage.mjs`（若 `pref` 帮助段手写在 usage.mjs）、`references/command-reference.md` / `references/memory-hygiene.md` / `references/capture-rules.md`、`CHANGELOG.md` `[未发布]`、新增自测组与守卫表登记。

## 目标

1. `defense.mjs` 统一导出密钥扫描与脱敏函数；harvest 既有候选区脱敏输出与抽取前逐字节一致（同源复用，不双份维护 14 条规则）。
2. `log`（位置参数正文与 `--focus` 值）、`focus`（位置参数正文）、`pref`（位置参数偏好正文）在首次写入磁盘前扫描：默认命中已知密钥模式即拒写，退出码非 0，目标共享文件（及 `--focus` 将改的 `open-loops.md`、偏好待审文件）字节不变；`--redact` 显式启用时脱敏后再写并回显脱敏处数。
3. `pref` 审批路径（把已存在的待审偏好写入正式全局偏好文件时）也对待写入文本做精确密钥兜底扫描，防止脏待审数据绕过入口落进全局层。
4. `handoff check` 在原宽敏感词检查基础上叠加精确密钥模式扫描，任一命中即 `check` 失败退出 1 并给命中行号/模式名（不打印密钥原文）；`handoff new` 保持只写脚手架（不伪造正文扫描），模板与文档明确提示填写后必须跑 `kom handoff check`。

## 方案要点

- **模块分工与守卫**：卡 03 已创建 `scripts/lib/defense.mjs`（内含 `instructionFlags`），本卡在同一文件扩展密钥部分，**不要**新建第二个防御文件，也不要重复改组 117 模块登记（若卡 03 已登记 defense 模块归属则核对覆盖新导出即可）。检查是否有导出名单冻结守卫（如组 254 之类对特定模块 `Object.keys` 的断言——`base.mjs` 等核心模块有导出冻结，确认 `defense`/`harvest` 是否在名单内，若在则同步更新冻结清单并写明原因）。
- **规则表（单点常量，含私钥多行状态）**：
  - 把 `harvest.mjs` 的 `REDACT_RULES` 14 条原样迁到 `defense.mjs`（保留数组顺序与正则不修饰，私钥块 BEGIN→END 跨行状态与「缺 END 到输入末尾」逐行逻辑原样抽成共享核心），`harvest.mjs` 改为 import 并重导出/薄包装 `redactLines`（保持 `harvest.mjs` 原导出签名兼容，避免调用方大面积改动）。
  - 在共享规则表尾部追加 2 条高置信补充规则（注意**追加在尾部**，不动原 14 条顺序，保证既有单元对规则下标的引用不漂移）：
    - `JWT令牌`：`/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/`（三段 base64url 结构，降低普通点分串误报）
    - `SlackWebhook`：`/https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]+/`
  - 不引入纯熵扫描（git SHA、MEMVER 哈希不能误判成密钥）。
  - 导出 API 契约：
    - `scanSecrets(text)` → `{ hits: [{ rule, line }], count }`：`line` 为 1-based 输入文本内行号（`redactLines` 目前只返行替换不返规则命中明细——为此在 `defense` 内部实现一个既做逐行匹配又记录规则名的核心循环，`scanSecrets` 与 `redactLines` 共用同一内层循环，保证 `harvest` 原输出一字不差）。
    - `redactSecrets(text)` → `{ text, count, labels }`：对多行字符串用与 `redactLines` 相同规则脱敏，返回脱敏后字符串、命中次数与去重中文模式名数组。
- **写侧接入位置（保证拒写零半笔副作用）**：
  - 优先对**用户输入文本在进锁/写文件动作之前**扫描（`cmdLog` / `cmdFocus` / `cmdPref` 函数体前段、确认参数合法性之后、调用 `appendLog`/`setFocus`/写待审之前）；`log` 带 `--focus` 时同时扫正文和 `args.options.focus`，任一处命中未 `--redact` 就整体抛 `userError` 返回——这样 `log` 和 `focus` 两处都还没动笔，天然原子无半写。不要把先写日志再扫 `--focus` 导致日志已落盘焦点才报错。
  - 脱敏时机：若 `--redact`，先对正文/焦点文本分别调用 `redactSecrets` 拿到脱敏后的新字符串，再把脱敏后的字符串传给原有 `cmdLog`/`cmdFocus` 流程（成功写完后用 `info` 回显 `已对 N 处敏感内容脱敏后写入（模式：…）`，统计两处合计）。
  - 报错文案（`userError`）：`检测到疑似敏感凭据（参数 --focus / 正文，第 X 行命中「<模式名>」等 N 处），已拒绝写入；请改用环境变量引用或确认无误后加 --redact 脱敏写入。提醒：若密钥已在命令行粘贴，请尽快轮换`——**文案里绝不拼接命中的原文或整行原文**。
  - 扫描范围限定用户自由文本入参：`log` 的 `args.positional.join(' ')` 与 `args.options.focus`（不扫模板固定字串、不扫 `hit:` 指纹本身——`hit:` 是 md5/sha 短指纹，不会命中 16 位以上 `sk-` 或凭据赋值规则，但测试仍验证正常 `kom log "done" --focus "x"` 畅通）。
- **`pref` 细节**：
  - `cmdPref(text, args)` 控制流分支很多（`--fix-dates`、`--stale-ok`、`--revoke`、`--approvals`、`--ack`、`--approve`、`--confirm`、普通提交）。只在**消费 `text`（非空偏好正文）提交的路径**对 `text` 扫描；`--fix-dates`/`--ack` 等不带正文的模式不受影响。若普通提交走「进待审队列」分支，扫描必须在写待审文件之前（`text` 刚进函数、分支判断完属于提交动作时统一做最稳）。若 `--approve` 把待审文本写入全局正式文件，在正式写入前对最终待写入行再调一次 `scanSecrets` 兜底。口径写死：`--approve` 与 `--redact` 同传直接抛 `userError` 报错（提示先 `--revoke` 或人工处理待审文本），审批路径命中密钥一律拒写、不自动脱敏审批。
  - 全局偏好审批存储若是 JSON/文件记录 `text`，拒写断言要同时检查正式偏好文件和待审存储两处都没新增含密钥内容。
- **参数注册（精确对应 cli-spec 与 legacy 双表）**：
  - `log`、`focus` 已在 `cli-spec.mjs` 试点：在 `COMMAND_SPECS.log.flags` 与 `COMMAND_SPECS.focus.flags` 各加 `'redact': { help: '...' }`，并更新各自 `usage` 数组行（`specUsage` 从该处自动生成帮助，`usage.mjs` 对这两命令不手写开关，别只改错地方）。`args.mjs` 的 `LEGACY_BOOL_FLAGS` 加 `'redact'`（使 `BOOL_FLAGS` 包含它；`CMD_SWITCHES` 按并集合并 `SPEC_SWITCHES` 已能让 `log`/`focus` 通过 `assertSwitches`——写测试验证 `log`/`focus` 收、`recall`/`status` 拒）。
  - `pref` 在旧表：在 `LEGACY_CMD_SWITCHES.pref.flags` 加 `'redact'`，`LEGACY_BOOL_FLAGS` 已含 `'redact'` 后白名单通过；手写帮助处（`usage.mjs` 或 `pref` 用法报错文案）与 `command-reference.md` 同步加 `--redact` 说明，过组 28 对账。
- **`handoff check` 与模板**：
  - `handoff-read.mjs` 第 14 行的 `SENSITIVE_RE`（password/token/密钥 等词）保留原逻辑（不要收窄导致原有敏感词测试变红），在逐行循环里同时调 `defense` 的精确密钥匹配（或对该行跑 `scanSecrets` 汇总行号），把精确命中并入 problems 与输出（形如 `命中疑似密钥格式 N 处（第 X 行：JWT令牌…）`，不打印原串）。注意原 `check` 只读不写账，保持退出码语义（无问题 0，有问题 1）。
  - `handoff.mjs` 的 `handoffTemplate` 顶部提示行补一句：`填写完成后必须运行 kom handoff check 校验无密钥再结束交接（命中精确密钥格式同样不通过）`。检查组 259 等 handoff 模板逐字/特征断言并按需同步。
  - `handoff new` 不接自由正文参数，**不要**给它新造 `--body` 或在它身上跑空字符串扫描假装做了防护（spec 明确此边界）。

## 验收标准

- [x] 规则抽取零回归：harvest 既有脱敏测试（含 R7-03 下划线前缀凭据赋值、复数 tokens/keys、Bearer 须含数字且 ≥12 位、私钥块缺 END 脱敏到末尾）原样全绿，且 `harvest.mjs` 不再保留私有 `REDACT_RULES` 正则副本（源码守卫或断言证明）。
- [x] 合成假密钥矩阵（私钥块多行、缺 END 私钥、`ghp_`+20位、`github_pat_`+足够字符、`sk-`+16位、`sk-ant-`+12位、`AKIA`+16位大写数字、`xoxb-`、`AIza`+20位、Stripe `sk_live_`+10位、`npm_`+16位、`glpat-`+12位、含数字的 12 位以上 `Bearer` token、`https://user:pass@host` URL、`API_TOKEN=abcdef123456` 赋值、`JWT` 三段 base64url、`hooks.slack.com/services/T.../B.../...`）在 `defense` 纯函数层全部命中对应中文模式名。
- [x] CLI 默认拒写（每条断言退出码非 0、stderr/stdout 均**不包含**该测试密钥原文子串、目标共享文件写入前后 sha/文本完全不变）：
  - `kom log "<含密钥正文>"`、`kom log "正常摘要" --focus "<含密钥焦点>"`（重点验证正文还没被写进当日 log 文件！）
  - `kom focus "<含密钥焦点>"`
  - `kom pref "<含密钥偏好正文>"`（同时断言正式全局偏好文件与待审偏好存储均未出现该密钥）
- [x] CLI `--redact` 脱敏写入：`kom log "<含密钥>" --redact`、`kom log "摘要" --focus "<含密钥>" --redact`、`kom focus "<含密钥>" --redact`、`kom pref "<含密钥>" --redact` 退出码 0，落盘文本不含原密钥、包含 `〔已脱敏 ·` 标记且其余正常文字保留，stdout 有脱敏处数/模式回显。
- [x] 误伤防护与负向参数：`kom log "完成批次，commit 7f3a9c1b2d4e，指纹 abcdef123456" --focus "修复登录超时"` 正常写入不触发误拒；`kom status --redact`、`kom recall --redact` 非零拒收；`kom log --help` / `usage` 输出与 `command-reference.md` 含 `--redact` 并过对账守卫；`log`/`focus` 的 `cli-spec.mjs` `specUsage` 自动生成帮助正常显示（无重复或漏行）。
- [x] 审批兜底：构造一条已存在于待审存储但含密钥文本的记录，走 `--approve` 写入正式层时精确密钥扫描兜底拒写（正式层文件不变、报错不含密钥原文）；`--approve` 与 `--redact` 同传非零报错拒收。
- [x] `handoff check`：`kom handoff new` 生成脚手架后填入含 JWT 或 `ghp_` 测试密钥的正文跑 `kom handoff check` 退出码 1 且输出含命中行号/模式名、不含密钥原串；原有宽敏感词（如正文只写 `password` 单词）命中行为照旧；干净合规交接 `check` 返回 0；模板文本含「运行 kom handoff check」提示。
- [x] 文档与收尾：B3 最小威胁模型的残余风险口径写入 `references/memory-hygiene.md`（已知模式拒写非全量高熵检测、CLI 扫描不防手动编辑绕过、命令行历史泄露须轮换密钥、数据帧是提示边界非硬隔离中的写侧段）；`CHANGELOG.md` `[未发布]` 在 `### 新增`（`defense` 写侧扫描能力 / `--redact`）与 `### 变更`（密钥默认拒写安全行为、`handoff check` 更严格）按固定顺序归类记录，保持版本 0.1.11 不变、不留 `（暂无）`；新自测组注册连续，`npm run check` 与全量 `npm test` 全绿；不自动提交。

## 风险与边界

- **合法测试夹具自证**：所有用于拒写测试的假密钥必须在测试里先用 `scanSecrets` 断言确实能命中，避免正则调整导致夹具不再触发而测试假绿。
- **报错通道一致性**：确认入口 `kom.mjs` 对 `userError` 是把消息写到 stderr 还是 stdout（实现时现读确认），测试断言「无论哪一路都不能出现密钥原文」。
- **命令行历史提醒**：因为用户把密钥贴在命令行参数里本身就可能落 shell 历史，报错文案里固定带一句轮换提醒即可，不阻断主提示可读性。
- **本卡不改 `handoff new` 入参、不做 `--redact` 自动开启**：默认永远是拒写（fail closed），脱敏必须显式声明。

## Comments

- 2026-12-26：由 `../spec.md` 经 `/to-tickets` 拆出；测试接缝与 B3 范围扩展已由用户确认。阻塞于卡 03 是为了复用其创建的 `defense.mjs` 单文件与组 117 归属登记，避免两卡各自创建同名模块文件冲突。与卡 04 独立；卡 06 为 B4 拒绝值墓碑账工单。

## Answer

- 2026-12-26：已落地写侧密钥防线：`defense.mjs` 扩展 `scanSecrets` / `redactSecrets` / `redactLines` / 片段扫描与拒写/脱敏文案（规则表 14 条原序 + JWT令牌 + SlackWebhook），`harvest.mjs` 改为同源引用并删除私有 `REDACT_RULES` 副本；`log`（正文与 `--focus` 任一命中整体拒写、两处分别脱敏）、`focus`、`pref`（提交前扫描 + `--approve` 对待审文本兜底拒写、`--approve`+`--redact` 拒收）接入写侧扫描；`handoff check` 叠加精确密钥模式（行号/模式名、不打印原文），模板与文档提示必跑 check；`--redact` 注册进 cli-spec（log/focus）与旧表（pref）并同步 usage/command-reference/kom.mjs 头部；`references/memory-hygiene.md` 写明 B3 最小威胁模型与残余风险；`CHANGELOG.md` `[未发布]` 已记；新增组 278 全绿，受影响组 28/78/117/259/276/277 回归全绿。
- 2026-12-26 双轴 review 收尾：`defense.mjs` 私钥块规则与跨行状态机提为 `PRIVATE_KEY_RULE` / `privateKeyEndOf` 单点（去掉 `SECRET_RULES[0]` 魔数下标，脱敏/扫描行为与 harvest 输出逐字节不变），组 278 回归。
