# UG-06 登记册与回执账被临时目录污染

Status: ready-for-agent
Type: task
Blocked by: 无

- 来源：全局 `projects.md` 115 行里 89 行是 selftest 临时目录；`run/` 103 份回执约 90 份来自临时 worktree。
- 优先级：P1（跨项目提升、相似项目识别、多项目统计全部失真）
- 预估：0.5 天
- 落点：`scripts/lib/registry.mjs`、`scripts/lib/runtime.mjs`、`scripts/selftest-harness.mjs`、`scripts/lib/receipts.mjs`

## 现状与证据

- `~/.keep-one-memory/projects.md`：115 行登记，89 行是 `C:\Users\14520\AppData\Local\Temp\kom-selftest-*\proj`；102 行“定位”为 `-`（未填）。
- `~/.keep-one-memory/run/`：103 份回执，约 90 份来自 `kom-selftest-*` 临时 worktree；文件名为临时 repoId 哈希，无 TTL 清理。
- 三个验证项目 `kom-final-check` / `kom-gh-check` / `kom-renamed-check` 各留 50KB decisions、15 篇日志，并作为真实项目登记。
- 已有 `kom forget --dir` 可单条退册，但 89 条需要逐条调用；没有批量清理入口。
- `registerProject` 对登记路径没有“临时目录/不存在路径”校验（[scripts/lib/registry.mjs:25](file:///D:/workspace/keep-one-memory/scripts/lib/registry.mjs#L25)）。
- **“npm test 污染”这个前提不成立**：`selftest-harness` 已把 `KOM_HOME` / `KOM_TOOLS_HOME` 指向沙箱（[scripts/selftest-harness.mjs:172-175](file:///D:/workspace/keep-one-memory/scripts/selftest-harness.mjs#L172)）。89 行日期跨 2026-11-28～12-08，说明另有泄漏源（疑为 `bench-gate` / `bench` 系列或开发期手工 `init`），本卡第一步是定位，不是直接断言。

## 目标

1. 先定位真实泄漏源，再修；不在未证实的前提下改测试。
2. 真实登记册只含真实项目：临时目录、不存在路径默认不登记。
3. 提供批量清理（登记册 + 回执账），一条命令清掉 89 行 + 约 90 份回执。
4. 清理逻辑可被 UG-07 复用（同一套“扫描已登记项目”的能力）。

## 方案要点

- **定位**：给 `registerProject` 加 `KOM_DEBUG_REGISTRY=1` 时输出“谁在登记”（调用栈 + 项目根），跑一轮全量测试与 bench，找出泄漏 runner。
- **守卫**：`registerProject` 增加校验：路径位于 `os.tmpdir()` 下、或路径不存在、或匹配 `kom-selftest-*` → 默认跳过，除非 `--force-register`。
- **批量清理**：新增 `kom registry prune [--dry-run] [--temp] [--missing] [--stale <天>] [--run]`：
  - 默认只清“临时目录 + 路径不存在”；
  - `--run` 同时清理 `run/` 下对应临时 worktree 的回执；
  - 复用 `forget` 的退册逻辑，只退册不删数据。
- **可复用扫描**：抽出 `registry scan`（返回 `{root, memDir, exists, isTemp, lastActive}`），UG-07 的无接管层扫描直接调用。
- **回归断言**：`selftest-harness` 跑完后断言真实 `projects.md` 哈希不变；如变化，失败并点名污染行。这条断言在定位阶段先加，用来抓泄漏 runner。
- `kom init` 输出“已登记”时回读一行确认，失败给可操作提示（而不是静默成功）。

## 验收标准

- 定位阶段产出：一条可复现命令 + 泄漏 runner 名称（写入 Comments）。
- 新增自测（`projects.md 标记块` 组）：
  - 在临时目录跑 `init` 不写真实登记册；`--force-register` 才写；
  - `prune --dry-run` 列出 89 行；`prune --yes` 后 115 → 约 26；
  - `prune --run` 清理约 90 份临时回执，保留真实项目回执；
  - 连续两次 prune，第二次零动作。
- `npm test` 全量跑完后，真实 `projects.md` 哈希不变（若仍变，说明泄漏源未修完，卡不能关）。
- `registry scan` 输出可被 UG-07 直接消费（字段与 UG-07 的扫描需求一致）。

## 风险与边界

- 真实项目也可能在临时目录（如用户有意在 `%TEMP%` 下建项目），守卫必须可被 `--force-register` 覆盖。
- `prune` 只退册不删数据，与 `forget` 契约一致；不删除任何 `.keep-memory` 目录。
- 不自动清理 `kom-*-check` 三个验证项目——它们是用户手动建的，交给 `prune --stale` 或人工决定。
- `run/` 回执可能被 doctor 用于“运行回执”判断；清理时必须保留最近 N 天与真实项目的回执，避免把“已配置、未验证”误报成“从未运行”。

## 落地修订（2026-12-11）

- `prune` 默认只清“临时目录 + 路径不存在”；`--stale` 需显式开启，不默认清“无 remote + 无定位”的项目。
- `run/` 回执保留 **90 天**（与 UG-01 的 boot.jsonl 窗口对齐），真实项目回执不受影响。

## Comments

- 2026-12-11：落卡。`forget` 已具备单条退册能力，本卡主要是定位泄漏源 + 加守卫 + 批量入口。
- 2026-12-11：复审修订。删除“npm test 污染”的未证实前提，改为先定位泄漏 runner；补 `--run` 回执清理与 `registry scan` 复用。
- 2026-12-11：拍板落地。prune 只清临时+缺失；回执保留 90 天。可开工。
