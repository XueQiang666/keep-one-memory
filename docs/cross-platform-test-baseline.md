# 跨平台测试基线（A6）

> 2026-12-19 阶段 4 落地。目标：平台探测可注入、OS 专属自测显式标注/跳过、保留 Windows 与 Linux 共用基线；**不改变已支持宿主协议与宿主矩阵**（阶段 4 时 10 个 hook 目标保持原样；后续新增 MiniMax Code 为第 11 个）。

## 平台探测单点（`scripts/lib/platform.mjs`）

| 能力 | 函数 | 可注入入口 | 调用方 |
| --- | --- | --- | --- |
| 进程启动时间 | `processStartMs(pid, deps)` | `deps.platform` / `deps.readFile` / `deps.execFile` | `lock.mjs`（PID 复用判 stale） |
| 路径大小写归一 | `lowerPath(p, platform)` | `platform` | `lock` / `memory` / `learned` / `project` / `registry-read` / `repair` / `sync` / `console` / `host-write` |
| 目录链接类型 | `linkType(platform)` | `platform` | `install` / `repair` / `host-write`（建链与备份回滚） |
| 链接修复命令 | `linkRepairCommand(target, source, platform)` | `platform` | `deploy-inspect.deployFix`（Windows `mklink /J`，POSIX `ln -s`） |
| 打开浏览器/文件 | `openTarget(kind, target, platform)` | `platform` | `console.openBrowser`（url）/ `ui.openFile`（file） |

自测组 256 用注入的假 `/proc/<pid>/stat`、`getconf`、PowerShell/PowerShell FileTime、`ps` 输出覆盖 Linux / win32 / darwin / 失败分支，不依赖真实跨平台环境。

## OS 相关自测条件标注

| 用例 | 标注方式 | 原因 |
| --- | --- | --- |
| 组 109 悬空 junction 的 `accessSync` 前置断言 | `skipIf(process.platform !== 'win32', …, 原因)` | Windows 语义：悬空 junction 对 `accessSync` 返回成功；POSIX 悬空符号链接返回 ENOENT |
| 组 171 dsh 只读命令断言 | `win32` 断言 PowerShell `KOM_READ_ONLY='1'; &`；其它平台断言 `KOM_READ_ONLY=1` | 宿主协议按平台生成，不改变协议契约 |
| 组 240 / 组 235 破坏 hook 命令 | 用当前仓库真实路径前缀替换，不再写死目录名 `keep-one-memory` | 检出目录、临时克隆、换名副本目录名各不相同 |
| 组 26 doctor 过期修复命令 | `win32` 断言 `mklink /J`；其它平台断言 `ln -s` | 修复命令按平台生成 |
| 各测试里的 `fs.symlinkSync` 目录链接 | 统一使用 `process.platform === 'win32' ? 'junction' : 'dir'` | 不依赖 Node 在 POSIX 忽略 `junction` 类型的实现细节 |

`selftest-harness.mjs` 新增 `skip(name, reason)` / `skipIf(condition, name, reason)`：跳过的断言计入 `stats.skipped` 与 `skipReasons`，汇总行只在实际有跳过时追加 `· 跳过 N` 并逐条列出原因，不把平台差异伪装成通过。

## 平台矩阵基线

| 平台 | 运行方式 | 基线 / 说明 |
| --- | --- | --- |
| Windows 10.0.26300 · Node v26.15.0 | 本机全量 `npm test` | 5536/0（181.3s，6 worker），0 跳过；组 255/256 通过，全部 Windows 语义用例照常执行 |
| Linux（external 沙箱复核口径） | 同一 `npm test` | 已把外部复核报告的 4–6 条 Windows 假设失败收敛为显式跳过或平台分支：悬空 junction `accessSync`、dsh PowerShell 前缀、组 240/235 目录名依赖；其余平台分支由组 256 注入测试覆盖。本机 Windows 未实际执行 Linux 跳过路径，待 external/CI 复核 |
| macOS | 未在本机/CI 实跑 | `darwin` 打开命令与 `ps` 启动时间分支由组 256 注入测试覆盖；不声明已验证全量自测 |

## 阶段 4 验证

- 见 `.scratch/architecture-remediation/spec.md` 阶段 4 实施结果与 `CHANGELOG.md` `## [未发布]`。
- 验证：`npm run check` 187/187；全量 `npm test` 5536/0（181.3s，6 worker）；`kom build` + `build --check` 通过（128 交付物 · v0.1.3 · `5eaf15d15ed5`）；`npm pack --dry-run` 133 文件 / 0 dev-only。
- 不改变宿主协议：`hooks.mjs` 的阶段 4 既有 10 宿主目标、配置格式、命令形态与 `references/host-support.md` 均未改；MiniMax Code 为后续单独适配。
