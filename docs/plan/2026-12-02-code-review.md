# 代码与架构缺陷修复排期（2026-12-02）

- 制定日期：2026-12-02
- 状态：审查完成并经 owner 复审（2026-12-02）；三项待确认已裁（CR-003 fail closed、CR-015 根文件、CR-012 仅 stdout）；阶段一至五已修复并通过并行／串行全量验收；2026-12-02 复审修复（0.0.108）已补终端净化、部署诊断、dist 重建与回执字段校验；复审遗留低风险项（CR-019）于 0.0.109 收敛。
- 来源：当前仓库生产代码系统审查，以及 17 项隔离沙箱定向探针。
- 实现基线：0.0.102；Git 提交 `a36b1fef3cf90e19c4947594b89c0d62f970b792`（`master`）。
- 验证基线：`npm run check` 114/114 通过；`npm test` 3734 通过、0 失败、2824 次 kom 子进程调用。
- 排期方式：按风险、依赖和验收结果推进，不设工期或日历完成日期。
- 与历史台账的关系：本批为新的边界条件与覆盖遗漏，不追改历史修复记录；未派子代理，未提交 Git。
- 复审修订（2026-12-02）：修正 CR-005 等级与修复范围、CR-007／CR-009／CR-013 表述、两处行号锚点；三项 owner 裁定已写入对应修复卡与阶段清单。

---

## 一、目标与边界

优先消除用户文件删除、配置覆盖、项目外写入和不完整安装包等数据完整性风险；再修复 hook、批次、只读契约、可观测性和跨机器一致性问题；最后收敛重复实现与超大函数。

保持零第三方依赖、Node 18+、CLI 与 Markdown 事实源，不引入数据库、MCP、向量检索或整体重写。未把已声明的跨机器／双活 best-effort 边界列为本批待修缺陷。

### 1.1 审查范围

- 已覆盖：`scripts/kom.mjs`、`scripts/lib/*.mjs`（75 个模块，与入口合计 16,888 行）、`action.yml`、`config.defaults.json`。
- 未覆盖：`dist/` 构建产物、`scripts/selftests/`、测试夹具、文档、`.keep-memory/` 记忆数据、`.scratch/` 历史排期。
- 运行时未覆盖：Node.js 18、Linux/macOS、CodeArts／DSH／妙手等第三方宿主真实环境。
- 仓库现有未提交改动（3 个记忆层文件、未跟踪的 `SKILL.reactive.json`）与本次审查无关，未修改、未纳入问题证据。

### 1.2 关键假设

- “当前仓库生产代码”指上述生产源码与配置，不包含生成物和测试。
- 动态探针使用临时沙箱；权限错误通过受控 monkeypatch 注入，未触碰真实凭据或真实编辑器配置。
- `KOM_HOME` 跨机同步事实不阻塞本批：owner 已裁 CR-015 改“审批证明放随全局层同步的根文件”方案，不依赖同步工具是否排除全局层 `local/`；云盘配置只影响存量回执的迁移说明。

### 1.3 等级口径

- P0：高严重、已确认、默认关键路径，应立即修复。
- P1：高严重但疑似，或中严重、已确认、关键路径，应尽快验证／修复。
- P2：其余中低问题，按依赖排期处理。
- 阶段编号仅表示执行顺序，不与缺陷等级混用。

## 二、缺陷清单

下列源码行号为 0.0.102 审查快照；实施时重新定位，以函数和实际实现为准。链接相对当前文档目录。

| ID | 等级 | 分类 | 缺陷与影响 | 证据状态 | 主要位置 | 修复批次 | 状态 |
|---|---|---|---|---|---|---|---|
| CR-001 | P1 | 逻辑错误／数据覆盖 | 控制台把占用技能路径的普通文件判为过期拷贝并删除 | 沙箱已复现 | [inspectSkillPath](../../scripts/lib/install.mjs#L50-L81)、[buildRepairPlans](../../scripts/lib/console.mjs#L151-L162)、[applyHostChange](../../scripts/lib/host-write.mjs#L153-L170) | 一 | 已修复 0.0.103 |
| CR-002 | P1 | 配置／数据覆盖 | 不可读 `config.json` 被当空配置覆盖，既有参数丢失 | 注入 EACCES 已复现 | [parseProjectConfig](../../scripts/lib/config.mjs#L111-L149)、[setParam](../../scripts/lib/config.mjs#L307-L328) | 二 | 已修复 0.0.104 |
| CR-003 | P1 | 安全／路径边界 | 符号链接记忆层可把记忆写入重定向到项目外 | junction 沙箱已复现 | [findProject](../../scripts/lib/project.mjs#L22-L35)、[cmdFocus](../../scripts/lib/loops.mjs#L171-L181) | 二 | 已修复 0.0.104 |
| CR-004 | P1 | 健壮性／安装 | 拷贝安装先删旧副本，复制失败后仍退出 0 | 注入 EIO 已复现 | [applySkillCopy](../../scripts/lib/install.mjs#L175-L198)、[cmdInstall](../../scripts/lib/install.mjs#L291-L345) | 一 | 已修复 0.0.103 |
| CR-007 | P1 | 部署完整性 | 不可读交付物目录被静默漏计，不完整包可被判新鲜 | 沙箱已复现 | [dirManifest](../../scripts/lib/deliverable.mjs#L28-L61)、[listDeliverables](../../scripts/lib/deliverable.mjs#L64-L80) | 一 | 已修复 0.0.103 |
| CR-005 | P2 | 状态一致性 | 配置已写入但调参账本失败时不会回滚 | 目录占位已复现 | [setParam](../../scripts/lib/config.mjs#L307-L328)、[unsetParam](../../scripts/lib/config.mjs#L331-L352)、[appendTuning](../../scripts/lib/config.mjs#L374-L390) | 二 | 已修复 0.0.104 |
| CR-006 | P2 | 用户配置 | 带自定义参数的 kom hook 被安装／卸载逻辑误判为自有条目 | 沙箱已复现 | [KOM_CMD_RE](../../scripts/lib/hooks.mjs#L83-L94)、[planHookUninstall](../../scripts/lib/hooks.mjs#L374-L397) | 三 | 已修复 0.0.105 |
| CR-008 | P2 | 状态／并发缓存 | 长驻进程的 MEMVER 缓存看不到外部修改 | 沙箱已复现 | [memVersion](../../scripts/lib/memory.mjs#L33-L36)、[控制台 API](../../scripts/lib/console.mjs#L429-L435) | 四 | 已修复 0.0.106 |
| CR-009 | P2 | 可观测性 | reflect 快照吞掉读取失败，零候选与没读到无法区分 | 沙箱已复现 | [buildReflectSnapshot](../../scripts/lib/reflect-read-extra.mjs#L78-L102)、[runProjectReflect](../../scripts/lib/reflect-project.mjs#L259-L277) | 三 | 已修复 0.0.105 |
| CR-010 | P2 | 架构耦合 | improve 重复实现部署路径逻辑，并向 copy-only 宿主建议 junction | 沙箱已复现 | [inspectDeploymentRows](../../scripts/lib/deploy-inspect.mjs#L114-L132)、[ruleDeploy](../../scripts/lib/improve.mjs#L159-L166) | 五 | 已修复 0.0.107 |
| CR-011 | P2 | 数据丢失 | `batch residue --clear` 会删除其他分区的同前缀行 | 沙箱已复现 | [batchSubResidue](../../scripts/lib/batch.mjs#L379-L401) | 三 | 已修复 0.0.105 |
| CR-012 | P2 | 只读契约 | `KOM_READ_ONLY=1` 下 `ui --out` 仍可写项目外文件 | 沙箱已复现 | [cmdUi](../../scripts/lib/ui.mjs#L380-L395)、[只读白名单](../../scripts/kom.mjs#L139-L148) | 三 | 已修复 0.0.105 |
| CR-013 | P2 | 安全／敏感信息 | harvest 脱敏遗漏 GitHub、GitLab、Slack 等常见令牌 | 虚拟令牌已复现 | [REDACT_RULES](../../scripts/lib/harvest.mjs#L50-L82) | 四 | 已修复 0.0.106 |
| CR-014 | P2 | 审计证据 | capture 忽略删除态文件，删除类变化可能无证据 | git 沙箱已复现 | [dirtyFiles](../../scripts/lib/capture.mjs#L62-L98) | 三 | 已修复 0.0.105 |
| CR-015 | P2 | 跨机器一致性 | 异机批准的偏好因 host 过滤无法内联到本机指针块 | 模拟异机回执已复现 | [approvedPrefHashes](../../scripts/lib/prefs.mjs#L196-L209)、[profileInlinePrefs](../../scripts/lib/wire.mjs#L112-L141) | 四 | 已修复 0.0.106 |
| CR-016 | P2 | 安全／终端注入 | search 片段原样输出 ANSI／OSC 控制序列 | OSC 52 探针已复现 | [snippet](../../scripts/lib/search.mjs#L79-L123)、[cmdSearch](../../scripts/lib/search.mjs#L493-L600) | 四 | 已修复 0.0.106 |
| CR-017 | P2 | 边界条件 | `__proto__` 等特殊键可静默丢失并改动对象原型 | 沙箱已复现 | [readDismissedAt](../../scripts/lib/candidates.mjs#L20-L31)、[cmdDismiss](../../scripts/lib/reflect-governance.mjs#L52-L68) | 四 | 已修复 0.0.106 |
| CR-018 | P2 | 架构／代码膨胀 | `cmdStatus`、`cmdDoctor` 超大函数与重复遍历／部署逻辑增加回归成本 | 静态确认 | [cmdStatus](../../scripts/lib/recall.mjs#L499-L530)、[cmdDoctor](../../scripts/lib/doctor.mjs#L465-L493)、[deliverableReadError](../../scripts/lib/deliverable.mjs#L7-L13) | 五 | 已修复 0.0.107 |
| CR-019 | P3 | 架构／重复实现 | 复审 Standards 轴遗留的五处重复实现：残留分区循环、doctor 渲染级联、status 共享 `ctx` 隐式顺序、配置事务恢复双份、`realpathSync` 兜底手抄 | 静态确认 | [batch.mjs](../../scripts/lib/batch.mjs)、[doctor.mjs](../../scripts/lib/doctor.mjs)、[recall.mjs](../../scripts/lib/recall.mjs)、[config.mjs](../../scripts/lib/config.mjs)、[io.mjs](../../scripts/lib/io.mjs) | 复审修复 | 已修复 0.0.109 |

证据边界：故障注入用于验证异常路径，不表示本机实际出现权限或磁盘故障；未报告真实用户数据已损坏。临时沙箱不是长期验收依赖，实施时必须将场景转成仓库内回归测试。

### 2.1 缺陷证据明细

#### CR-001：控制台删除占用技能路径的普通文件

- 状态：已确认，置信度高；严重度高，P1。
- 触发条件：拷贝型宿主的技能路径被普通文件占用，用户在控制台应用拷贝修复。
- 证据：普通文件不是符号链接时，`inspectSkillPath` 调用 `dirManifest(target)`；文件读取失败返回空清单，状态被判为“拷贝过期”。控制台生成 `dir-copy` 计划，应用前只核对 `pathIdentity`，不要求目标是目录；`applyHostChange` 随后对普通文件执行递归删除。探针确认原文件被删除并替换为目录。
- 影响：用户数据直接丢失；与直接 `applySkillCopy` 的“同名文件拒绝覆盖”语义不一致。
- 修复方向：状态判定、计划生成和应用前校验三层都拒绝非目录目标。
- 待验证：普通文件、目录、自有链接、外站链接四类目标回归。

#### CR-002：不可读配置被空配置覆盖

- 状态：已确认，置信度高；严重度高，P1。
- 触发条件：`config.json` 存在但读取抛出 `EACCES`、`EISDIR` 或短暂占用错误，用户执行 `kom config set`。
- 证据：`parseProjectConfig` 使用吞掉全部异常的 `readText`；`rawProjectDoc` 只用 `exists` 前置判断，文件不可读时仍得到 `{}`。随后只写新参数并覆盖原文件。探针模拟 EACCES 后，原 `reflect.staleDays: 30` 丢失，只剩 `reflect.missingCap: 7`。
- 影响：既有阈值和调参结果静默丢失。
- 修复方向：读改写统一使用 `readForRewrite`；只有 `ENOENT/ENOTDIR` 可按空配置处理。
- 待验证：权限、占用、目录占位和正常配置回归。

#### CR-003：符号链接记忆层越界写入

- 状态：已确认，置信度高；严重度中，P1。
- 触发条件：仓库中的 `.keep-memory` 是指向项目外目录的符号链接／junction，且目标含 `INDEX.md`。
- 证据：`findProject` 只检查 `INDEX.md` 存在，不校验 `memDir` 真实路径是否位于项目根内。写命令直接拼接 `proj.memDir`。探针用 junction 指向项目外目录，`kom focus` 成功改写外部 `open-loops.md`。
- 影响：不可信仓库可把记忆写入重定向到用户有权访问的项目外目录。
- 修复方向：发现项目层时解析 realpath 并拒绝越界；写命令前再次校验。owner 已裁（2026-12-02）：不支持项目外记忆层，越界一律 fail closed 并给出迁移提示。
- 待验证：符号链接、junction、盘符大小写；合法项目内记忆层不被误伤。

#### CR-004：拷贝安装非原子且失败退出 0

- 状态：已确认，置信度高；严重度中，P1。
- 触发条件：拷贝型宿主已有旧拷贝，重新安装时复制失败。
- 证据：`applySkillCopy` 先删除旧目录，再逐文件复制，没有暂存、备份或回滚；`linkSkillDirs` 捕获错误后只写进 `rows`，`cmdInstall` 不设置非零退出码。探针注入 EIO 后旧拷贝丢失，命令仍退出 0。
- 影响：宿主技能处于缺失／半安装状态，自动化无法识别失败。
- 修复方向：同文件系统暂存后原子替换，失败保留旧拷贝；任一目标失败退出 1。
- 待验证：复制中失败、目标占用、Windows rename 占用和重试幂等。

#### CR-007：不可读交付物目录被漏计

- 状态：已确认，置信度高；严重度中，P1。
- 触发条件：交付物子目录不可读（`readdir` 失败）；单文件读取失败已按 `unreadable` 上报（`deliverable.mjs:44`），不在本条范围。
- 证据：`dirManifest` 与 `listDeliverables` 的 `readdirSync` 异常被直接吞掉，未加入 `unreadable`；`manifestsEqual` 只检查已报告的 `unreadable`。探针模拟 `scripts/lib` 不可读，得到 `unreadable: []`，且与缺 lib 的目录比较相等。
- 影响：不完整安装包可被判新鲜，宿主运行时才暴露缺模块。
- 修复方向：统一遍历器，目录级读取失败必须进入 `unreadable`（文件级已上报，保持）；构建、比较、安装前发现即失败。
- 待验证：子目录不可读、单文件不可读（现有上报路径回归）、构建中断和安装点不完整。

#### CR-005：配置与调参账本写入不原子

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：`config.json` 可写，但 `tuning.jsonl` 不可读、是目录或磁盘已满。
- 证据：`setParam` 与同模式的 `unsetParam` 都是先写配置、再写账本；第二步失败不回滚第一步。探针将账本路径建成目录，命令报错，但配置已改变。
- 影响：配置已生效但审计账本缺失，重试和人工回滚成本高。
- 修复方向：两文件写入事务化，或先写账本再提交配置并提供恢复流程；`setParam`／`unsetParam` 同一窗口一并覆盖。
- 待验证：第二步写失败、进程中断和重试后的账实一致。

#### CR-006：自定义 kom hook 被误删

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：用户给 kom hook 增加 `--cwd` 或其他参数，随后执行安装或卸载。
- 证据：`KOM_CMD_RE` 允许 `--format` 前出现任意参数，与“用户加 --cwd 视为自定义、不碰”的注释相反。探针中带 `--cwd /custom` 的 hook 被 `planHookUninstall` 删除。
- 影响：用户自定义 hook 被静默替换或卸载。
- 修复方向：只识别安装器当前生成的精确命令形态，或引入 kom 自有元数据标记。
- 待验证：JSON、TOML、PowerShell 三种形态及旧版本迁移。

#### CR-008：长驻进程 MEMVER 缓存失效不足

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：控制台首次计算 MEMVER 后，外部进程修改记忆文件，再请求状态或 UI。
- 证据：缓存键只有 `memDir`，失效条件只有本进程 `WRITE_EPOCH`；外部写入不推进纪元。探针首次得到 `09c59d67`，外部改写后缓存仍不变，`fresh: true` 才得到 `9f744d15`。
- 影响：控制台展示过期指纹和健康状态；长驻复用写前 CAS 也可能读到旧值。
- 修复方向：缓存加入目录／文件 mtime 与 size 摘要；控制台请求强制 fresh；写前校验始终重算。
- 待验证：外部编辑、另一进程写入、本进程写入和缓存成本。

#### CR-009：reflect 快照吞掉读取失败

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：扫描文件存在但不可读，执行 `kom reflect`。
- 证据：`buildReflectSnapshot` 把 `readForRewrite` 异常转成 `md = null`；用快照的检测器（dup／stale／supersede／lifecycle）直接跳过且不增加 `scan.unreadable`（missing／miss 走直读路径仍会计数）。探针确认不可读文件得到 `scan.files = 0`、`duplicates = 0`。
- 影响：权限／占用问题被伪装成零候选。
- 修复方向：快照保留读取错误并按文件计数，报告区分“干净”和“没读到”。
- 待验证：快照类与直读类文件集分别不可读、部分可读和全部不可读。

#### CR-010：improve 部署建议与宿主模式漂移

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：copy-only 宿主存在过期拷贝，或妙手多账号技能目录漂移，执行 `kom improve`。
- 证据：`deployDrift` 自行拼接路径，未复用 `editorSkillTargets`／`skillMode`，无法覆盖妙手动态账号根；`ruleDeploy` 对所有宿主统一建议 `mklink /J`。探针确认华为码道得到 junction 建议。
- 影响：漏报动态宿主漂移，并引导用户执行无效修复。
- 修复方向：复用共享部署 inspector，按 `skillMode` 生成 copy 或 link 建议。
- 待验证：copy、link、dynamic、多 root 和目标不存在场景。

#### CR-011：残留清除误删其他分区

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：批次文件其他分区存在 `- <卡号>：` 同前缀行，执行 `batch residue --clear`。
- 证据：清除逻辑对整份 `b.lines` 过滤，没有限制在“闭环残留”分区。探针确认分区外 `KEEP OUTSIDE` 被删除。
- 影响：批次说明、变更记录或其他同名条目被误删。
- 修复方向：先定位分区边界，只删除区间内匹配行。
- 待验证：多分区同前缀、有序列表、缩进行和重复残留。

#### CR-012：只读模式仍可写项目外文件

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：`KOM_READ_ONLY=1` 下执行 `kom ui --out <项目外路径>`。
- 证据：入口把 `ui` 放入只读白名单；`cmdUi` 只拒绝记忆层内目标，项目外目标仍执行 `mkdirSync` 和 `writeText`。探针确认文件写入且退出码 0。现文案“只读模式请用 --out 指到项目外”属旧契约，随本修复废弃。
- 影响：只读环境可能产生意外文件写入。
- 修复方向：只读模式只允许 `--out -`，其余目标一律拒写；`ui` 保留在只读白名单（owner 已裁，2026-12-02）。
- 待验证：stdout、项目内、项目外和只读文件系统。

#### CR-013：harvest 脱敏遗漏常见令牌

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：规则文件或提交说明含 GitHub、GitLab、Slack 等常见令牌，执行 harvest 或首次 init。
- 证据：规则只覆盖 `sk-*`、通用赋值、Bearer、AWS Access Key、URL 凭据和私钥块，不覆盖 `ghp_*`、`glpat-*`、`xoxb-*`。三类虚拟令牌均原样输出；带键名的赋值形态（如 `GITHUB_TOKEN=ghp_…`）已被“通用赋值”规则覆盖，漏检集中在裸令牌与非常见键名。
- 影响：凭据可能进入候选文件、agent 上下文或人工分享材料。
- 修复方向：补充常见令牌前缀和结构化规则；对高熵串做保守提示；增加安全样本。
- 待验证：必须使用虚拟凭据，覆盖裸令牌、带键名赋值、完整、残缺和误伤场景。

#### CR-014：capture 忽略删除态变化

- 状态：已确认，置信度高；严重度低，P2。
- 触发条件：当天唯一共享记忆变化是删除已跟踪文件，且没有当日提交。
- 证据：删除行的 `statSync` 抛错后被忽略；文件和提交都为空时返回“无可落证据”。探针删除 `decisions.md` 后没有 pending 证据。
- 影响：删除类变更不出现在收尾审计和提醒中。
- 修复方向：删除态记录 `{ path, deleted: true }`，不要用 `stat` 过滤 `D` 状态。
- 待验证：删除、重命名、纯新增和混合状态。

#### CR-015：异机批准偏好无法内联

- 状态：已确认，置信度高；严重度中，P2。
- 触发条件：全局层跨机器同步；机器 A 批准新偏好，机器 B 拉到 `profile.md`，但没有同 host 审批回执。
- 证据：审批回执位于 `GLOBAL_HOME/local/pref-approvals.jsonl`，读取要求 `row.host === hostId()`；`pref-baseline.json` 不随批准更新。模拟异机回执后 `profileInlinePrefs()` 返回 0 条。
- 影响：新偏好未内联到机器 B 指针块，指针失效时的必达回退能力下降。
- 修复方向：审批证明迁入随全局层同步的根文件，读取不再依赖 `local/`；存量 `local/pref-approvals.jsonl` 提供一次性迁移（按内容哈希重建）（owner 已裁，2026-12-02）。
- 待验证：覆盖 A 批准、B 同步根文件、B 重写指针；存量 `local/` 回执只做一次性迁移。

#### CR-016：search 输出终端控制序列

- 状态：已确认，置信度高；严重度低，P2。
- 触发条件：记忆正文含 ANSI／OSC 序列，且查询命中该行。
- 证据：`snippet` 直接使用 `line.text`，`cmdSearch` 原样 `console.log`。OSC 52 探针在 stdout 中保留原始控制序列。
- 影响：终端显示可被篡改，部分终端可被改写剪贴板；agent 消费也可能受干扰。
- 修复方向：终端输出层统一去除或转义控制字符，保留可见文本和换行。
- 待验证：C0／C1、ANSI、OSC、Unicode 行分隔符和正常中文。

#### CR-017：特殊对象键静默丢失

- 状态：已确认，置信度高；严重度低，P2。
- 触发条件：执行 `kom reflect --dismiss __proto__`，或学习表／判噪表出现特殊键。
- 证据：判噪表使用普通对象，`terms[term] = ...` 对 `__proto__` 触发原型 setter。探针命令回报已判噪，但文件持久化为 `terms: {}`。
- 影响：特殊键丢失，进程内对象原型被改动。
- 修复方向：使用 `Object.create(null)` 或 `Map`，写入前校验键并始终用 `Object.hasOwn`。
- 待验证：`__proto__`、`constructor`、`prototype`、大小写和 Unicode 键。

#### CR-018：超大函数与重复实现

- 状态：已确认，置信度高；严重度低，P2。
- 触发条件：新增宿主、健康检查或部署状态时，需要同时修改多个超大函数和重复逻辑。
- 证据：`cmdStatus` 约 326 行，`cmdDoctor` 约 327 行，`recall.mjs` 共 824 行；`dirManifest`／`listDeliverables` 重复遍历但失败语义不同；`improve.deployDrift` 重复部署路径逻辑，已导致 CR-010。
- 影响：修改面扩大、回归成本高、语义继续漂移。
- 修复方向：拆分状态投影、健康检查和部署检查；统一交付物遍历器与部署 inspector。
- 待验证：行为修复后再重构，避免把语义修正和大规模移动混在一批。

## 三、阶段排期

### 阶段一：部署与拷贝完整性

**覆盖：CR-007、CR-001、CR-004。无前置条件，优先启动。**

- [x] CR-007：统一交付物遍历器，目录／文件读取失败必须进入 `unreadable`。
- [x] CR-007：构建、manifest 比较、doctor、控制台和安装前发现不可读交付物即失败。
- [x] CR-001：技能路径为普通文件时一律视为占用，不得生成或应用 `dir-copy`。
- [x] CR-001：控制台与直接安装复用同一目标类型判定，避免安全语义分叉。
- [x] CR-004：拷贝安装改为同文件系统暂存后原子替换，失败保留旧副本。
- [x] CR-004：任一技能目标失败时 `kom install` 退出非零，并汇总失败目标。

**验收**

1. 普通文件、目录、自有链接、外站链接四类目标行为明确；普通文件不会被删除。
2. 不可读子目录／文件不能被判为完整清单，构建和安装失败并保留旧状态。
3. 复制中注入 EIO／ENOSPC，旧拷贝仍可用；重试成功且不残留半包。
4. 直接安装与控制台修复对同一目标给出一致结论。

**出阶段条件：** 部署包完整性、目标类型安全和安装失败恢复全部通过。

**实施记录（0.0.103）**：`deliverable.mjs` 统一严格遍历并新增目标保护与暂存替换原语；`install.mjs`、`host-write.mjs`、`build-skill.mjs` 复用同一原语；`improve.mjs` 将不可读计入漂移。新增组 165–167 与安装失败注入夹具。暂存替换不承诺断电级事务；rename 恢复失败时旧副本保留在目标旁的 `.old` 备份并写入错误。

### 阶段二：配置写侧与路径边界

**覆盖：CR-002、CR-005、CR-003。默认接续阶段一。**

- [x] CR-002：配置读改写统一严格读取；不可读配置拒写，不得按空对象覆盖。
- [x] CR-005：配置与调参账本写入具备回滚或可恢复提交点；`setParam`／`unsetParam` 同一窗口一并覆盖。
- [x] CR-003：项目记忆层发现和写前校验加入 realpath 边界检查。
- [x] CR-003：项目外记忆层不支持（已裁）：越界一律 fail closed 并给出迁移提示。

**验收**

1. 注入 EACCES／EISDIR／占用时，原配置逐字保留且命令退出非零。
2. 调参账本写失败后，配置与账本可恢复一致，重试不产生重复或半状态。
3. 符号链接／junction 越界时拒绝写入；合法项目内记忆层不受影响。
4. 写命令在发现后到写入前再次校验边界，避免检查后替换。

**出阶段条件：** 配置不因读取失败丢失，记忆写入不能越出项目根。

**实施记录（0.0.104）**：`config.mjs` 写路径改用严格读取，并以 `local/reflect/config-txn.json` 记录事务前配置与账本；提交失败自动恢复，进程中断后下一次 `config set`／`unset` 先恢复再 CAS。`project.mjs` 统一 realpath 边界校验，`findProject`、孤儿恢复、`init` 与 `assertVersionForWrite` 均复用；项目内合法链接保留，项目外与悬空链接拒收。新增组 168–170 及三个故障注入夹具。事务恢复不承诺断电级原子性，但覆盖单文件原子写之间的可恢复窗口。

### 阶段三：行为正确性与可观测性

**覆盖：CR-006、CR-011、CR-012、CR-009、CR-014。默认接续阶段二。**

- [x] CR-006：hook 所有权判定改为精确命令形态或自有元数据，自定义参数必须保留。
- [x] CR-011：残留清除只作用于“闭环残留”分区。
- [x] CR-012：只读模式 `ui` 仅允许 `--out -`，其余目标一律拒写。
- [x] CR-009：reflect 快照保留读取错误并纳入扫描报告。
- [x] CR-014：capture 记录删除态和重命名态，不因 `stat` 失败漏报。

**验收**

1. 带 `--cwd`、环境变量或其他参数的 kom hook 不被误删。
2. 批次其他分区同前缀行保持不变，目标残留被清除。
3. `KOM_READ_ONLY=1` 下 `ui --out` 非 stdout 路径全部拒写。
4. reflect 对部分／全部不可读文件给出明确计数，不输出误导性零候选。
5. 删除、重命名、新增和混合 porcelain 状态都有正确证据。

**出阶段条件：** 用户配置、批次内容、只读契约和审计证据均可机械验证。

**实施记录（0.0.105）**：`hooks.mjs` 把 boot／capture 的所有权正则收紧为安装器生成的精确形态（可选 `--entry=<注册表宿主>` 供旧版迁移），`--format` 前出现任何其他参数即视为用户自定义，安装、卸载、status 都不碰；`batch.mjs` 先定位“闭环残留”分区，只在区间内按卡号前缀清除；`ui` 只读模式一律拒绝非 `--out -` 目标；`reflect` 快照按文件记录读取错误，`scan.unreadable` 与报告“读取失败 N 文件（名单）”显式呈现，快照类与日志直读类路径都计数（日志按文件名去重），部分／全部不可读仍打印扫描量；`capture` 按 porcelain 状态码记录删除态 `{ path, deleted: true }` 与重命名来源，不再用 `stat` 过滤删除。新增组 171–175 与 `read-failure.cjs` 故障注入夹具，覆盖 JSON／TOML／PowerShell 三形态、boot／capture 自定义参数、旧版迁移、多分区、只读 stdout、部分／全部不可读与日志去重、删除／重命名／新增／混合状态。

### 阶段四：安全与跨机器加固

**覆盖：CR-013、CR-016、CR-017、CR-008、CR-015。默认接续阶段三。**

- [x] CR-013：扩展 harvest 脱敏规则，覆盖常见令牌前缀和结构化凭据。
- [x] CR-016：终端输出层净化 C0／C1／ANSI／OSC 控制字符。
- [x] CR-017：判噪表和学习表改用安全对象模型，特殊键不得触发原型 setter。
- [x] CR-008：MEMVER 缓存加入外部变化失效机制；写前 CAS 强制重算。
- [x] CR-015：审批证明迁到随全局层同步的根文件；存量 `local/` 回执一次性迁移。

**验收**

1. 虚拟 GitHub／GitLab／Slack／AWS／Bearer／私钥样本均不进入候选文件，普通文本不过度脱敏。
2. 控制序列探针不进入终端原始输出，Unicode 可见文本保持完整。
3. `__proto__` 等键要么明确拒收，要么安全保存为自有属性，不改对象原型。
4. 控制台在外部编辑后展示新 MEMVER；写前校验不使用陈旧缓存。
5. A 机批准、B 机同步并重写指针后，偏好仍按审批边界内联。

**出阶段条件：** 凭据、终端、对象键、缓存和跨机审批边界均有回归保护。

**实施记录（0.0.106）**：`harvest.mjs` 脱敏规则新增 GitHub／GitLab／Slack／Google／Stripe／npm／Anthropic 令牌与结构化凭据，私钥块保持优先；`base.mjs` 新增终端净化并在 `ok`／`info`／`warn`／`fail` 与 search／reflect 输出统一应用，保留换行、制表与 Unicode 可见文本；`candidates.mjs`／`learned.mjs` 的判噪表与学习表改用 null-prototype 对象，`__proto__` 等键成为自有属性；`memory.mjs` 的 MEMVER 缓存改为目录签名校验，外部编辑自动失效，`assertVersion` 与控制台强制 fresh；`prefs.mjs` 审批回执迁到 `GLOBAL_HOME/pref-approvals.jsonl`，读取不再按 host 过滤，`local/` 存量按内容哈希一次性迁移并保留 marker；纯读派生在根文件缺失时回退旧回执且不写盘。新增组 176–180；同步反转 G151 旧“跨主机不内联”断言并更新 O6 缓存断言。

### 阶段五：架构收敛

**覆盖：CR-010、CR-018。必须在行为修复完成后执行。**

- [x] CR-010：提取共享部署 inspector，复用 `editorSkillTargets` 与 `skillMode`。
- [x] CR-018：拆分 `cmdStatus`、`cmdDoctor`，收敛重复遍历和部署逻辑。
- [x] CR-018：统一 `dirManifest`／`listDeliverables` 遍历器，失败语义单点定义。
- [x] CR-018：收窄 `base.mjs` 公共层职责，至少拆分编辑器注册表与文件／错误原语。

**验收**

1. `improve`、`doctor`、`console`、`install` 对同一宿主给出一致状态和修复建议。
2. copy-only 宿主不再收到 junction 建议，动态多账号根不再漏检。
3. 状态与体检输出逐项保持，拆分不改变退出码和只读行为。
4. 重复实现收敛后，CR-007、CR-001、CR-010 的回归继续通过。

**出阶段条件：** 宿主接入、部署检查和状态报表不再依赖多套平行实现。

**实施记录（0.0.107）**：新增 `deploy-inspect.mjs`，把 `skillMode`／`skillTargets`／`inspectSkillPath`／`inspectSkillInstall` 收敛为唯一判据；`inspectDeploymentRows()` 每次实时枚举 `editorSkillTargets`，妙手多账号根不再冻结；doctor 用共享行渲染原文案，improve 用同一行生成 `IMP-DEPLOY` 并经 `deployFix` 区分 copy／link，console 与 install 复用同一状态。`base.mjs` 拆出 `runtime.mjs`／`editors.mjs`／`io.mjs` 并以活绑定再导出 `WRITE_EPOCH`；`recall.mjs` 的 `cmdStatus` 拆为 global／project／signals／queues 四段，`doctor.mjs` 的 `cmdDoctor` 拆为 deployment／pointer／global／project 四节，统一由 `report.mjs` 的 `createReport`／`runSections` 驱动；`deliverableReadError` 统一 `dirManifest`／`listDeliverables` 的不可读文案。新增组 181–184。

## 四、专项核查与横向约束

### 4.1 安全类问题

| ID | 等级 | 安全面 | 结论 | 复核要求 |
|---|---|---|---|---|
| CR-003 | P1 | 路径边界／符号链接 | 不可信仓库可把记忆写入重定向到项目外 | 需人工复核／需安全测试验证 |
| CR-013 | P2 | 敏感信息／凭据脱敏 | 常见令牌形态可进入 harvest 候选文件 | 需安全测试验证 |
| CR-016 | P2 | 终端控制序列注入 | 搜索输出可携带 ANSI／OSC 序列 | 需安全测试验证 |
| CR-017 | P2 | 特殊对象键／原型行为 | `__proto__` 等键可静默丢失并改动对象原型 | 建议安全编码复核 |

本批没有 P0 安全问题。CR-003 是唯一进入 P1 的安全问题；owner 已裁（2026-12-02）不支持项目外记忆层：代码按 fail closed 修复，用户文档同步声明，本批不定义允许根。

### 4.2 代码膨胀与重复实现

| 对象 | 类型 | 证据 | 建议 | 影响范围 |
|---|---|---|---|---|
| `dirManifest`／`listDeliverables` | 重复实现 | 两套目录遍历，失败语义不一致 | 合并为带 `unreadable` 报告的遍历器 | 构建、doctor、控制台、安装 |
| `improve.deployDrift` | 重复实现／架构漂移 | 自行拼路径，未复用共享目标与模式 | 提取 deployment inspector | improve、doctor、console、install |
| `applySkillCopy`／`applyHostChange(dir-copy)` | 重复实现／安全语义不一致 | 都能删目录后复制，但普通文件保护不同 | 统一拷贝事务原语 | 直接安装与控制台修复 |
| `cmdStatus` | 超大函数 | 约 326 行 | 拆为全局／项目／观测／注入／漂移投影器 | status 与复用数据 |
| `cmdDoctor` | 超大函数 | 约 327 行 | 拆为部署、指针、全局层、项目层检查器 | doctor、improve、console |
| `base.mjs` | 公共层职责过宽 | 439 行，混合环境、注册表、错误、原子写、hook 和日期 | 拆分 editor registry 与文件／错误原语 | 多数模块公共依赖 |
| `recall.mjs` | 文件过大 | 824 行，读侧渲染与状态报表同文件 | 分离 recall 渲染与 status 报表 | 开场热路径与健康报表 |

未发现明确死代码；上述对象建议合并、拆分或收敛语义，不建议直接删除。

### 4.3 横向约束

1. **严格读取边界：** 读改写不得调用吞掉全部异常的宽松读取；展示类读取可按既有契约降级。
2. **内容保存证据：** 删除来源前先证明当前原文已保存；幂等标记不能替代内容完整性。
3. **多文件后置条件：** 单文件原子替换不等于命令事务，必须明确提交点、失败状态与重试路径。
4. **解析契约单点：** 状态识别、围栏边界、部署目标和只读规则尽量共享已有结构工具。
5. **安全默认值：** 不可信仓库、外部路径和特殊对象键默认拒收；确需支持时由 owner 明确边界。
6. **不扩大范围：** 本批不引入数据库、向量、MCP 或整体重写，不为单点缺陷新增重型框架。

### 4.4 测试要求

- 先将缺陷写成能在旧实现失败的回归，再修改实现；断言覆盖文件内容、退出码和状态关系，而非只检查提示文字。
- 所有复现、错误注入和安装副本使用系统临时目录；`KOM_HOME`、`KOM_TOOLS_HOME` 必须同时隔离。
- 权限、类型、占用和复制失败注入必须可复现、可清理，不得通过放宽预期掩盖失败。
- 每阶段运行相关分组及 `npm run check`，阶段完成后运行全量 `npm test`；最终补串行全量回归。
- Windows 为当前可验证平台；Node 18 及 POSIX 权限／shell 场景按实际环境补验，未运行必须标为未验证。
- 安全测试只使用虚拟凭据和控制序列样本，不接触真实令牌或真实编辑器配置。

## 五、推进与验收回填

### 5.1 优先级摘要

| 优先级 | 问题 | 改进方向 | 预期收益 | 主要风险 | 依赖 |
|---|---|---|---|---|---|
| P0 | 无 | — | — | — | — |
| P1 | CR-007、CR-001、CR-004 | 部署包完整性、目标类型安全、原子安装 | 阻止用户文件删除和缺模块安装 | 需调整 doctor／控制台状态分类 | CR-007 → CR-001 → CR-004 |
| P1 | CR-002、CR-003 | 严格配置读取、realpath 边界 | 防止配置丢失和项目外写入 | fail closed 口径已裁 | CR-002 独立；CR-003 独立 |
| P2（阶段二前置） | CR-005 | 多文件写入恢复 | 防止账实不一致 | 需定义恢复路径与重试语义 | CR-002 → CR-005 |
| P2 | CR-006、CR-011、CR-012、CR-009、CR-014 | hook 所有权、分区清除、只读契约、扫描计数、删除证据 | 提升行为正确性与可观测性 | 需兼容旧 hook 和旧证据形态 | 阶段三 |
| P2 | CR-013、CR-016、CR-017、CR-008、CR-015 | 脱敏、终端净化、特殊键、缓存失效、跨机审批 | 降低安全与一致性风险 | 脱敏误伤、缓存成本、存量回执迁移 | 阶段四 |
| P2 | CR-010、CR-018 | 共享部署检查、拆分 god function、合并重复实现 | 降低回归成本和语义漂移 | 重构面较大 | 行为修复后执行 |

### 5.2 建议修复顺序

1. 先修数据丢失与边界问题（阶段一、二）：CR-007 → CR-001 → CR-004 → CR-002 → CR-005 → CR-003；其中 CR-005 为 P2，随阶段二接续。
2. 再修 P2 行为正确性：CR-006、CR-011、CR-012、CR-009、CR-014。
3. 安全与跨机器加固：CR-013、CR-016、CR-017、CR-008、CR-015。
4. 最后做架构收敛：CR-010、CR-018。

### 5.3 验收回填

| 阶段 | 覆盖项 | 状态 | 实际变更摘要 | 验证结果／证据 | 版本／提交 | 残留 |
|---|---|---|---|---|---|---|
| 一：部署与拷贝完整性 | CR-007、CR-001、CR-004 | 已完成 | 统一严格遍历与目标保护；构建／安装／控制台复用暂存替换原语；安装失败非零退出 | 组 165–167 先红后绿；并行全量 3755/0（204.8s）；串行全量 3755/0（755.5s）；check 115/115；build --check 通过 | 0.0.103 | Node 18／POSIX 未验证；断电级事务不在承诺范围 |
| 二：配置与路径边界 | CR-002、CR-005、CR-003 | 已完成 | 配置严格读取；调参 journal 提交／恢复；项目层 realpath 边界与写前复校验 | 组 168–170 先红后绿；并行全量 3786/0（229.9s）；串行全量 3786/0（825.6s）；check 116/116；build --check 通过 | 0.0.104 | Node 18／POSIX 未验证；断电级原子性不在承诺范围 |
| 三：行为与可观测性 | CR-006、CR-011、CR-012、CR-009、CR-014 | 已完成 | hook 所有权收紧为精确参数集（含旧版迁移）；批次残留只清目标分区；只读 ui 仅 stdout；reflect 读取失败计数与日志去重；capture 记录删除／重命名证据 | 组 171–175 先红后绿；并行全量 3838/0（209.1s）；串行全量 3838/0（760.5s）；check 117/117；build --check 通过 | 0.0.105 | Node 18／POSIX 未验证；断电级原子性不在承诺范围 |
| 四：安全与跨机器 | CR-013、CR-016、CR-017、CR-008、CR-015 | 已完成 | harvest 补常见令牌与结构化凭据；终端输出统一净化控制序列；判噪／学习表改 null-prototype；MEMVER 缓存加目录签名并写前重算；审批回执迁全局根文件并一次性迁移 local 存量 | 组 176–180 先红后绿；并行全量 3886/0（242.5s）；串行全量 3886/0（780.5s）；check 118/118；build --check 通过 | 0.0.106 | Node 18／POSIX 未验证；断电级原子性不在承诺范围；终端净化只覆盖 kom 自身输出 |
| 五：架构收敛 | CR-010、CR-018 | 已完成 | 共享部署 inspector（live 目标枚举、copy／link 修复分流）；status／doctor 分节与统一报表计数；交付物不可读文案单点；base 拆出运行时／注册表／IO 原语并保持活绑定 | 组 181–184 先红后绿（27 断言）；相关旧组 1557/0；并行全量 3914/0（318.6s）；串行全量 3914/0（1113.7s）；check 124/124；build --check 通过 | 0.0.107 | Node 18／POSIX 未验证；阶段五只收敛实现，不承诺性能提升 |

### 5.5 复审修复（0.0.108）

- **来源**：2026-12-02 对阶段一至五今日 12 笔提交的两轴复审（固定点 `1efa451`，Standards／Spec 并行）。无 P0／P1 安全回归；本批修 5 项可复现问题。
- **CR-016 补强**：终端净化提升到全局输出层（`scripts/lib/terminal.mjs`，`kom.mjs` 解析参数前安装），覆盖所有 `console.*`、`process.stdout/stderr.write` 与错误输出；不再依赖各命令逐点调用。
- **CR-010 补强**：doctor 对“链接指向其他目录”明确诊断，不再误报“普通拷贝且已过期”；删除 copy 型 junction 不可达分支；`deployFix` 对所有权问题不给 mklink 覆盖。
- **CR-004 补强**：`kom build` 重建自身损坏的 `dist/skill` 时允许缺 `scripts/kom.mjs` 的不完整自有拷贝，仍拒绝外站链接、普通文件与不可读内容；install／console 校验保持严格。
- **CR-009 补强**：日志直读路径用 `md === null` 区分“空文件”与“读取失败”；空日志不再计入读取失败。
- **CR-015 补强**：回执迁移按字段校验（非空 `file`／`hash`），删除 `undefined` 字符串哨兵；待审队列仍用通用行读取。
- **回归证据**：组 185–189 先红（旧实现 G185 3／4、G186 2、G187 2、G188 1、G189 2 失败），修后 20/0；相关旧组 14／81／151 与复审组共 103/0；并行全量 3934/0（394.3s）；串行全量 3934/0（907.3s）；check 126/126；build --check 通过（156 交付物 v0.0.108，指纹 8057174e00eb）。

### 5.6 复审遗留低风险项（CR-019，0.0.109）

- **来源**：0.0.108 两轴复审的 Standards 轴遗留项——无行为缺陷，全部是“同一语义抄了两三遍”的实现重复，任一处漏改就会让读写落在不同区间。
- **闭环残留分区单点**：`batch.mjs` 新增 `residueSection()`（`sectionBounds` + `RESIDUE_HEAD_RE = /^##\s*闭环残留\s*$/`），`residueLines`／`addResidueLine`／`batchAddCard`／`batchSubResidue --clear` 四处复用；缺分区时仍自愈追加。标题正则走 `\s*` 与全仓 `sectionBounds(lines, /^##\s*<标题>/)` 口径一致，`## 闭环残留（旧）` 不命中，且不再在 `markdown.mjs` 之外内联分区边界正则（G46 守卫）。
- **doctor 渲染表驱动**：`renderInstall` 的十路 `if` 级联改为 `SILENT_LABELS` + `RENDERERS` 表，未知状态落进“拷贝过期”兜底；所有用户可见文案逐字不变（G191 与旧组 y／aa／ae／af 共同守）。
- **status 分节返回值**：`statusGlobal`／`statusProject` 改为 `return` 自己算出的字段，`runSections` 统一 `Object.assign(context, produced)`；不再由各节就地往共享 `ctx` 挂属性，输出顺序与退出码不变。
- **配置事务恢复单点**：删除 `setParam`／`unsetParam` 内重复的 `recoverConfigTransaction`，只留命令入口（`cmdConfig` set／unset，锁内、CAS 之前）与 `commitConfigChange` catch 回滚。曾试把入口恢复挪到 CAS 之后以解 G193 的指纹冲突，但会让“崩溃后不重读直接重试”失效（G169 变红），已回退——测试侧改为按真实崩溃序列（先读、后崩）构造现场。
- **realpath 兜底单点**：`io.mjs` 新增 `realOrResolve`（失败退回 `path.resolve`）与 `realOrNull`（失败返回 null）两档语义，`base.mjs` 再导出；`deliverable`／`deploy-inspect`／`doctor`／`host-write`／`install`／`wire`／`hooks` 里的 `try { realpathSync } catch` 全部替换（G194 守卫八个文件不再含 `realpathSync(`）。
- **回归证据**：新增组 190–194，首轮 G191（doctor 漏 import `realOrNull`／`realOrResolve`）、G193（源码计数把定义行算进去；行为级现场构造顺序不对）红，修后 61/0；并行全量 3995/0（310.4s）；串行全量 3995/0（976.3s）；check 127/127；build --check 通过（157 交付物 v0.0.109，指纹 2b3f1c787b56）。

### 5.4 最终交付检查

- [x] CR-001～CR-019 逐项验收完成；未完成项有明确阻塞与残留，不标作已修复。
- [x] 相关故障注入、特殊文件类型、重复执行、异常输入和恢复路径测试进入现有自测。
- [x] 语法、并行全量、串行全量与 `git diff --check` 通过，并回填实际结果。
- [x] 已验证平台与未验证平台分别列明。
- [x] 帮助、参考资料、版本号与实际行为一致。
- [x] 无真实记忆、编辑器配置或安装副本的非预期改动。

## 六、未覆盖范围与待确认清单

| 待确认项 | 原因 | 建议验证 |
|---|---|---|
| Node.js 18 兼容性 | 本机验证使用 Node.js 24.21.0 | 在 Node 18 上跑 `npm run check`、`npm test` 和安装／控制台探针 |
| Linux/macOS 权限与锁行为 | 本机为 Windows | Ubuntu CI matrix；真实 EACCES／EPERM、只读文件系统和锁目录权限测试 |
| 断电／强杀后的持久性 | 未做 power-loss 测试 | 评估 `writeAtomic` 的 fsync 语义；现有强杀测试只覆盖 rename 前窗口 |
| 真实并发竞争 | 未做长时间多进程压力测试 | focus／log／config／tidy／console apply 混合压测，检查丢更新与死锁 |
| 全局 `local/` 是否跨机器同步 | 已裁（2026-12-02）：CR-015 改根文件方案 | 不依赖同步排除规则；云盘配置仅影响存量回执迁移 |
| 不可信仓库策略 | 已裁（2026-12-02） | 不支持项目外记忆层：CR-003 按 fail closed 修复并在用户文档声明；本批不定义允许根 |
| 宿主真实 schema | CodeArts、DSH、妙手未连接真实运行时 | 各宿主当前版本做安装→重启→列表可见→hook 回执端到端验证 |
| UI 视觉与浏览器行为 | 本次未修改 UI，仅审查输出与只读契约 | 如有 UI 改动，用浏览器验证计划页、CSP、XSS 与只读模式 |
| 生成物 `dist/` | 按范围排除 | 修复后重新 `kom build --check`，确认 dist 与源码一致 |
| 测试覆盖缺口 | 测试文件在排除范围 | 为 18 条问题补回归，尤其普通文件占用、不可读配置、不可读目录、自定义 hook 和删除态 capture |

### 总结

本批确认 18 条问题：高严重 2 条，中严重 12 条，低严重 4 条；P0 0 条，P1 5 条，P2 13 条。现有全量自测全绿，说明问题主要集中在权限失败、特殊文件类型、长驻进程、跨机器同步和宿主差异等现有测试未覆盖的边界。
