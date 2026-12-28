# SKILL 规范拍板项落地（S1–S7，2026-12-28）

Status: resolved

- 来源：`docs/plan/2026-12-27-audit-defect-remediation-roadmap.md` §三 S1–S7 与 §十拍板项；用户 2026-12-28 拍板「按建议处理」。
- 结论：S4、S6 按建议只登记；S5 维持现状（`SKILL.en.md` 定位为发布仓文档，不补进 npm `files`，承前-6）；S1、S2、S3、S7 落地。
- 卡片：`issues/01`（S2 命令参考拆分）、`issues/02`（S7 只读子命令表）；S1 / S3 是 `SKILL.md` / `SKILL.en.md` 的文案与 frontmatter 小改，直接随本批完成并记在排期 §十与 `CHANGELOG.md`。
- 口径：沿用原批次——不升版本、不自行提交或推送；改动并入 `CHANGELOG.md` `## [未发布]`（新增 → 变更 → 修复）；自测在 `KOM_HOME` / `KOM_TOOLS_HOME` 隔离沙箱内跑；`npm run check` + 定向组 + 全量 `npm test` 全绿。

## 问题陈述

1. `SKILL.md` 首载自安装（`setup`）没写会改哪些文件，agent 与用户无法预判影响面（S1）。
2. `references/command-reference.md` 118KB / 296 行，查一个开关要读约 4 万 token，违背「reference 文件保持聚焦」（S2）。
3. 脚本密集型技能未声明 `allowed-tools`，宿主里每次 `node scripts/kom.mjs` 都要授权（S3）。
4. 只读模式按「命令」而非「读写」放行，纯读子模式（`reflect --list-dismissed`、`pref --approvals`、`build --check`、`install --dry-run`、`editors` 等）在 `KOM_READ_ONLY=1` 下被一并拒收（S7）。

## 解决方案

- S1：保留首载自安装流程，在首次加载自检写明会写哪些文件；中英同步并守 8KB。
- S2：按命令族拆成索引页 + 多个族文件；自测锚定改为聚合读取，开关全覆盖守卫继续成立。
- S3：frontmatter 增 `allowed-tools`，中英同步并加断言。
- S7：`args.mjs` 声明式只读放行表（整条只读命令 + 纯读子模式），`kom.mjs` 只查表；写子模式与写 metrics 的命令仍拒收。
- S4 / S5 / S6：只登记或维持现状，不改代码。

## 实现决策

- **S1 文案受 8KB 约束**：不新增章节，改写现有首载自检条目（去重全局层路径、压缩措辞），中英分别 8184B / 8173B；英文补「ask the user first」，中文依赖铁律 9「安装类约定须用户确认」。
- **S2 拆分粒度**：按命令族拆 14 个 `references/command-reference-*.md` 文件（config / init / recall / health / search / reflect / pref / focus-log / capture / tools / pitfalls / tidy / batch / write）+ 索引页 `command-reference.md`；原表行与章节标题原样保留；自测统一用 `selftest-harness.mjs` 的 `readCommandReference()` 读聚合文本（含索引页），组 229 的 `SUMMARY_DOC_KEYS` 改为按 recall / capture 族文件映射。
- **S3 模式取值**：规范要求空格分隔字符串，模式内含空格会被拆成两个 token，故取 `Bash(node:*)`（预放行 node 命令），不写 `node …/scripts/kom.mjs` 带空格模式。
- **S7 纯读口径**：`improve` 写 metrics、`reflect --eval/--replay/--cold/--assert` 写 metrics / 状态，均不属于纯读子模式，保持拒收；放行表加 `prepare` 钩子承载 tidy 降级 `--dry-run`；报错文案由放行表生成，保留「写命令已被拒收」。
- **S4 / S6 只登记**：`metadata.openclaw` 嵌套保持（官方校验器放行，记为已知风险）；447 个参数键待另立「参数治理」再判。
- **S5 维持现状**：`SKILL.en.md` 只在开发仓与发布仓导出，不补进 npm `files`（承前-6 / 12-22 O-02）。

## 测试决策

- 沿用既有组与 CLI 子进程缝，不新建大组文件：S1 / S3 断言落在组 102（frontmatter）与组 104（中英一致 + 首载节）；S2 锚定更新落在既有文档守卫组（组 28 / 229 / 251 / 257 / 258 / 259 / 260 / 261 / 272 / 276 / 277 / 278 / 279 / 286 / 70）；S7 断言落在组 34（只读模式既有块）。

## 超出范围

- 命令参考的表格内容重写、参数治理（447 键）、`SKILL.en.md` 补进 npm 包、`metadata.openclaw` 改写：均不在本批。
- 升版本、提交、推送：等用户明确许可。

## 验证

- `npm run check` 227/227；定向组（28 / 34–41 / 70 / 102 / 104 / 229 / 237 / 251 / 257–261 / 272 / 276–279 / 286）全绿；全量 `npm test` **6976 通过 / 0 失败**（348.3s，6 worker 并行）；未升版本、未提交。
