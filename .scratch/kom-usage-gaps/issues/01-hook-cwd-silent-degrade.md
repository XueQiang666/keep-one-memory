# UG-01 hook 开场在无 cwd 宿主上静默降级

Status: resolved
Type: task
Blocked by: 无

- 来源：2026-12-11 实测本会话注入首行为 `# project: 未找到项目记忆`，而工作区正是项目根。
- 优先级：P0（主用宿主上“换会话能接上”的核心承诺不成立）
- 预估：0.5 天
- 落点：`scripts/lib/boot.mjs`、`scripts/lib/hooks.mjs`、`scripts/lib/doctor.mjs`、`scripts/lib/receipts.mjs`

## 现状与证据

- `boot` 的 cwd 优先级是 `--cwd > stdin.cwd > 进程目录`（[scripts/lib/boot.mjs:36](file:///D:/workspace/keep-one-memory/scripts/lib/boot.mjs#L36)）；hook 命令只生成 `boot --entry=<id> --format=<fmt>`，不带 cwd（[scripts/lib/hooks.mjs:109](file:///D:/workspace/keep-one-memory/scripts/lib/hooks.mjs#L109)）。
- **已经排除**“kom 没读 stdin”：`echo '{"cwd":"D:/workspace/keep-one-memory"}' | node kom.mjs boot` 能正常命中项目。问题在于宿主到底有没有在 stdin 里给 cwd——现有日志只记了命令，没记 payload。
- WorkBuddy AI 的 SessionStart 在 `C:\Users\14520\.workbuddy-ai\logs\2026-12-11\keep-one-memory__8a5b6921bf58c35cd996138d849bae6c.log:91` 启动，进程目录是应用目录，于是 `boot` 只注入了两个全局文件。
- `kom doctor`：6 个宿主“已配置、未验证”（WorkBuddy / CodeBuddy / Qoder / Trae / Trae CN / Kimi Code）；WorkBuddy AI 与 Qoder CN 有回执；美团妙手未验证；DSH 只读。**有回执只证明 hook 跑了，不证明注入了项目层**。
- 同类问题已有先例：`decisions.md` 2026-11-25 为“妙手事件不提供 cwd”做了降级——无 cwd 时注入项目内 `recall` / `log` 指令。WorkBuddy AI 没有同样的兜底。
- 未命中项目时 `boot` 不写 lastver，所以“项目层命中率”现在无处记账，doctor 只能看到“有回执”。

## 目标

1. 先证实宿主 stdin 里到底有没有 cwd（有就修解析，没有就修降级），不再靠猜。
2. 读不到 cwd 时不得静默只注全局；必须让模型知道“本会话可能在项目里，但没读到项目记忆”。
3. `kom doctor` 能按宿主给出“配置 / 回执 / 项目层命中”三列矩阵，而不是只报“已配置、未验证”。

## 方案要点

- **取证**：`boot` 增加 `KOM_DEBUG_HOOK=1` 时把原始 stdin 前 2KB 落到 `local/hook-input/<entry>-<ts>.json`（脱敏，不入 git），先跑一轮确认字段名。
- **兜底**：支持 `KOM_PROJECT_DIR` 环境变量（宿主能配就配），优先级排在 `--cwd` 之后、`stdin.cwd` 之前；不新增 `--cwd-from=stdin`（现有 `input.cwd` 已覆盖）。
- **降级输出**：`project_root` 未命中且存在项目记忆线索时，输出改为：
  - `# project: 未找到（当前目录 <cwd>）`
  - `# 若本会话在项目内，先跑 kom recall --cwd <项目根>；项目根指含 .keep-memory/ 的目录`
  - 保留全局文件清单，不伪造项目内容。
- **命中记账**：`boot` 无论命中与否都往 `GLOBAL_HOME/run/boot.jsonl` 追加一行（`entry` / `hit` / `cwd` / `ts`），供 doctor 统计；文件按 90 天或 2MB 截断。
- **宿主矩阵**：`kom doctor --hooks` 输出表：宿主 | 已配置 | 有回执 | 最近 N 次开场命中项目层 | 结论（正常 / 有回执但未命中 / 无回执 / 只读）。
- 注入增量控制在 120B 以内（两行纯文本）。

## 验收标准

- 新增自测（`recall` / hook 组）：
  - 无 stdin cwd + 有项目记忆 → 输出含“未找到（当前目录 …）”与 recall 指令；
  - 有 stdin cwd → 与现状逐字一致；
  - `KOM_PROJECT_DIR` 生效，且不覆盖显式 `--cwd`。
- `kom doctor --hooks` 在真机上能区分：WorkBuddy AI“有回执但项目层命中 0”、Qoder CN“有回执且命中”、6 个未验证宿主“无回执”。
- 在 WorkBuddy AI 真机重开会话，注入首行不再是裸的“未找到项目记忆”，而是带可执行指令的降级行。
- `run/boot.jsonl` 能被 doctor 读取，且不因高频开场无限增长。
- 既有 boot/recall 自测零回归。

## 风险与边界

- 宿主可能把 cwd 放在 `workspace` / `projectDir` 等字段；先取证再兼容，不猜路径。
- `KOM_PROJECT_DIR` 是兜底不是主路径：设置错了会指向错误项目，必须校验目录含 `.keep-memory/` 才采用。
- 降级行会增加约 100B 注入；与 0.0.119 的瘦身目标冲突时，优先保“不静默”。

## 落地修订（2026-12-11）

- 降级文案：**指令式**，条件式措辞（“若本会话在项目内，先跑 `kom recall --cwd <项目根>`”），避免在非项目目录空跑。
- `run/boot.jsonl`：**2MB 封顶 + 90 天双条件**，哪个先到都剪；doctor 的“最近 N 场”按 90 天窗口读。

## Answer

2026-12-11 实现完成（0.0.120）。落地口径：

- **cwd 解析**（`scripts/lib/boot.mjs`）：`--cwd > KOM_PROJECT_DIR > stdin.cwd > 进程目录`；`KOM_PROJECT_DIR` 只在目录自身含 `.keep-memory/INDEX.md` 或 `docs/memory/INDEX.md` 时采用，无效值记 `envInvalid` 但不冒充项目。
- **降级输出**（`scripts/lib/recall.mjs`）：boot 未命中项目层时输出「未找到（当前目录 X）」+「若本会话在项目内，先跑 `kom recall --cwd <项目根>`」；手动 recall 文案保持不变。
- **开场账本**（新增 `scripts/lib/boot-log.mjs`）：每场 boot 追加 `run/boot.jsonl`（`ts/entry/hit/cwd/cwdSource/envInvalid/root`），按 `budget.bootLogKB`（2048）+ `budget.bootLogKeepDays`（90）双剪；`KOM_READ_ONLY=1` 不写。
- **宿主矩阵**（`scripts/lib/doctor.mjs`）：`doctor --hooks` 输出「配置 / 回执 / 近 20 场命中 / 结论」，区分「有回执但项目层 0 命中」。
- **取证**（`boot.mjs`）：`KOM_DEBUG_HOOK=1` 落 `local/hook-input/<entry>-<ts>.json`，只记 `cwd/dir/workspace/project/root` 等候选字段与 `keys`，不落全量 payload。
- **配置**：新增 `budget.bootLogKB` / `budget.bootLogKeepDays`（`config.defaults.json`，scope=global）。
- **文档**：`SKILL.md` / `SKILL.en.md` 的 doctor 行补 `--hooks`；`references/command-reference.md` 增条目。

与卡片的偏差：

1. 取证不落「原始 stdin 前 2KB」，改为字段白名单 + keys 清单——`transcript_path` 等与开场无关的路径不该进本地文件；字段名确认后再决定是否兼容。
2. `hit` 以注入文本是否含 `# project_root: ` 为准，而不是 `findProject` 能否找到——项目配置坏了导致降级时，目录仍在但项目层没读到，按 hit=true 会误判成正常。
3. 未改宿主 hook 命令去带 `--cwd`（要用户确认宿主配置）；`KOM_PROJECT_DIR` 是兜底，不是自动修复。

验证：

- `npm run check`：139/139；`check-actions` 通过。
- 组 28 / 78 / 110 / 202 通过；组 202 新增 13 条断言（无 cwd 降级、stdin cwd、`KOM_PROJECT_DIR`、无效 env、账本 hit、只读不写账本、debug 取证、doctor 矩阵）。
- 全量并行：4164 通过 / 11 失败，失败全部落在 G54（F-25）与 G82（M9/B45）；已在干净树 `git stash` 复现，属存量红，与本卡无关。
- 真机：`kom boot` 在项目内命中、在 `C:\Users\14520` 降级并给出 recall 指令；`KOM_PROJECT_DIR` 兜底命中；`doctor --hooks` 能列出 9 个宿主。
- **真机 hook 生效仍依赖 UG-05**：当前 WorkBuddy AI 的 hook 命令指向 `C:\Users\14520\.config\magpie\library\skills\keep-one-memory` 旧副本，重开会话仍跑旧代码；需 UG-05 的 `install --repair` 或手工更新该副本后，才能看到新的降级行。

## Comments

- 2026-12-11：落卡。证据来自本会话注入与宿主日志，可直接复现。
- 2026-12-11：复审修订。删除重复的 `--cwd-from=stdin`；补“先取证 stdin”与宿主矩阵；修正宿主回执状态。
- 2026-12-11：拍板落地。降级用指令式；boot 账本 2MB + 90 天双剪。可开工。
- 2026-12-11：实现完成（0.0.120）；真机 hook 生效待 UG-05 修复旧副本链接。
