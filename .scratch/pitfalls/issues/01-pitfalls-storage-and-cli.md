# 01：踩坑存储与命令面

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 项目层踩坑库 `.keep-memory/pitfalls/<tech>.md` 与 `kom pitfall add|list|show|check|import`；四段式条目 + 稳定 ID；`add` 建骨架并防重复标题，`check` 机械校验，`import` 承接 cloudisle 这类现成文档（`## 1. 标题` + `**症状**：` 等）。

对应 spec：`../spec.md`「设计决定」与卡 01。

## 目标

1. `kom pitfall add "<症状标题>" --tech <slug> [--scope "<路径或模块>"] [--ver "<版本>"] [--if-ver <指纹>] [--redact]`：在 `pitfalls/<slug>.md` 追加 `## <PREFIX>-<N> <标题>` 条目，四段写 `[待补]` 占位；同标题已存在则拒写并指向已有 ID；新文件写文件头（技术 / 版本 / 范围 / 最后更新）；写锁 + 写前对账 + 写者登记 + lastver 自续 + 活跃刷新；密钥扫描默认拒写、`--redact` 脱敏后写。
2. `kom pitfall list [--tech <slug>]`：列文件与条目摘要（ID · 状态 · 标题，未补全标 `[待补]`）；空库给起步提示，退出 0。
3. `kom pitfall show <ID>`：打印条目原文与文件位置；不存在退出 1 并列已有 ID。
4. `kom pitfall check [--tech <slug>]`：只读校验四段非空/非 `[待补]`、状态词表、ID 前缀与文件技术一致、ID / 标题不重复；有问题退出 1，零条目退出 0。
5. `kom pitfall import <文件> --tech <slug> [--ver <版本>]`：解析 `## N. 标题` + `**症状/根因/正解/证据**：`（可多行）为条目，保留源编号（冲突或已用时顺延）；已存在同标题跳过；写 `来源：<源路径>`；`--ver` 写入文件头。
6. `templates/project/INDEX.md` 记忆导航补 `pitfalls/`；`kom init` 预建空 `pitfalls/` 目录；帮助与命令参考登记。

## 约束

- 条目解析跳过代码围栏内的伪标题；字段行接受全角/半角冒号，缩进续行归并到上一字段。
- 不新增 npm 依赖、不调模型；新模块只被入口 import，不改 recall/search 语义（留给 02）。
- `KOM_READ_ONLY=1` 只放行 `list|show|check`，`add|import` 拒收。
- 不升版本；改动进 `CHANGELOG.md` `[未发布]` 新增 / 变更段。

## 验收标准

- [x] `add` 生成 `pitfalls/gpui.md`：文件头 + `GPUI-1`，含 `状态：有效`、`范围`、`首记`、`复核：-`、四段 `[待补]`；同标题重复退出 1 且文件不变；非法 tech / 空标题退出 1。
- [x] 连续两次 `add` 均成功（lastver 自续）；读后被外部改动再 `add` 会拒写并给 `kom recall` 出路。
- [x] `list` / `show` / `check` 行为与退出码符合目标；`check` 覆盖缺字段、`[待补]`、非法状态、ID 前缀不符、重复 ID / 标题。
- [x] `import` 可把 cloudisle 格式转为四段式条目（编号保持 1..N，重复执行跳过同标题、幂等）；缺源文件/无条目退出 1。
- [x] `templates/project/INDEX.md`、`init.mjs`、`cli-spec.mjs`、`usage.mjs`、`command-reference.md` 同步；新增自测组 283 覆盖以上行为。

## Answer

2026-12-26 卡 01 完成（自测组 283：174 断言通过；`npm run check` 通过；全量自测修完文档派生 / 体积断言后通过）：

- 新模块 `scripts/lib/pitfalls.mjs`：`add`（四段 `[待补]` 骨架、稳定 ID `<PREFIX>-<N>`、同标题归一化拒写、写锁 + 写前对账 + 写者登记 + lastver 自续 + `touchActivity`、密钥默认拒写 / `--redact`）、`list`（文件 / 条目摘要，空库给起步提示）、`show <ID>`（原文 + 位置，不存在列已有 ID 退出 1）、`check`（四段 / 状态词表 / ID 前缀 / 重复 ID 与标题 / 非法文件名，问题退出 1）、`import`（cloudisle 四段格式、多行与围栏、保留源编号冲突顺延、重复标题跳过幂等、`来源` 字段、`--ver` 写头、密钥扫描 / `--redact`）。
- 入口与文档：`cli-spec.mjs` 登记 `pitfall` 与开关（`--tech/--scope/--ver/--if-ver/--redact`）；`kom.mjs` 只读模式放行 `pitfall list|show|check`、拒收 `add|import`；`usage.mjs`、`templates/project/INDEX.md` 导航、`init.mjs` 预建 `pitfalls/`、`command-reference.md`、`memory-architecture.md`、`capture-rules.md`、`SKILL.md` / `SKILL.en.md`（压缩至 8KB 预算内）、README 命令表同步；`CHANGELOG.md` `[未发布]` 新增条目。
- 自测：新增 `scripts/selftests/groups-cq.mjs`（组 283）并注册到 `selftest-groups.mjs`；覆盖 add / list / show / check / import、写前对账与 `--if-ver`、密钥拒写与脱敏、围栏内伪标题忽略、只读放行 / 拒收。

## Comments

- 2026-12-26：实现期补两处：`import` 的 `--redact` 原先只声明未扫描，补上逐条字段片段扫描与脱敏回写；`add` 对已有文件回显「已追加」而非「已创建」。另压缩 SKILL 中英新增条目以守住 ≤8KB 守卫，并在 README 中英命令表补 `pitfall` 行。
- 2026-12-27：复审修复——写侧密钥拒写 / 脱敏统一经 `defense.screenSecretSegments`（`pitfalls.mjs` 经 `screenFields` 薄包装，不再自写扫描段）；状态校验与各状态判断改由 `pitfalls-read.mjs` 的 `isValidStatus` / `isActiveStatus` / `isStaleStatus` / `isFixedStatus` / `isDeprecatedStatus` 与 `PITFALL_STATUS_RE` 单点派生；写锁契约收敛为 `commitPitfallFile` + `appendPitfallBlocks`（add / import / borrow / recheck 共用）；`provenanceOf` 去冗余参数，项目外 `import` 来源写规范化绝对路径（`/` 分隔），项目内保持相对路径；未用导入清理。
