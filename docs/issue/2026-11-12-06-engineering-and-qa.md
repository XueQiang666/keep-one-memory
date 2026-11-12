# 工程化、文档契约与自测覆盖（A-05 及契约清单）

- 发现日期：2026-11-12
- 等级：P2（不直接致错，但放大了前几份文档中缺陷的潜伏时间）
- 状态：已修复
- 涉及范围：仓库根目录、`scripts/selftest*.mjs`、`scripts/selftests/*.mjs`、`SKILL.md`、`references/`
- 返回台账：`2026-11-12-00-defect-register.md`

---

## A-05 · 工程化缺口

### 1. README 仍是 Gitee 仓库模板

| 文件 | 占位内容 |
|---|---|
| `README.md:7` | 「软件架构说明」 |
| `README.md:12-20` | 安装教程 / 使用说明全为 `xxxx` |
| `README.md:30-38` | 「特技」+ Gitee 官方博客、GVP、Gitee 使用手册等模板链接 |
| `README.en.md:7` | 「Software architecture description」 |
| `README.en.md:11-19` | 同样为 `xxxx` |

只有标题与 `README.md:4` 的介绍（照抄 `SKILL.md:3` 的 description）被替换。作为要跨编辑器分发的 skill，仓库首屏没有任何安装路径、Node 版本要求、命令速查或记忆层结构说明，新用户只能去读 `SKILL.md`。

### 2. 没有工程化入口与静态检查

- 无 `package.json`、`npm scripts`、依赖锁文件；31 个 `.mjs` 的校验靠手工 `node --check` 循环。
- 无 ESLint / 类型检查 / 格式化配置；`registry.mjs:169`、`cmdForget` 中存在未使用的参数 `i` 一类问题不会被发现。
- 无 CI 配置；串行与多进程回归只在本地手工触发（`docs/plan/2026-11-12-memory-retrieval-roadmap.md:58-59` 记录的是历史回归值，没有基线绑定）。
- `scripts/selftest.mjs:26` 把组数硬编码为 50，新增组必须同步改这个数字，否则直接报错；缺少自动发现机制。

### 3. 自测覆盖缺口（本批缺陷全部落在这些盲区）

| 位置 | 现象 |
|---|---|
| `scripts/selftests/groups-e.mjs:697-710`、`:739-742`、`:767-768` | 写锁「并发」测试由测试自己复刻 md5 锁路径并 `write(lock, {pid: process.pid…})` 伪造持锁，**没有两个真实进程竞争**；stale 接管靠 `fs.utimesSync` 造旧时间戳 |
| `scripts/selftests/groups-c.mjs:137-159` | 外部「使用手册」不在仓库内，`manual == null` 时**跳过 21 条手册锚定断言**（本轮自测输出确认：「跳过 21 条手册锚定断言」） |
| `scripts/selftests/groups-d.mjs:146` | `assert('（跳过：本机 homedir 在临时目录下，护栏形态不适用）', true)` —— 恒真断言充数，唯一触碰真实 `os.homedir()` 的分支常被跳过 |
| `scripts/selftests/groups-e.mjs:793-796`、`groups-c.mjs:140-150` | 用 `libSource()` / `scriptSource()` 对源码文本做正则断言（如 `from './lock.mjs'`），把实现结构钉死为契约 |
| `release --doc` | `SKILL.md:152`、`references/command-reference.md:58` 均声明该选项，但全部 release 调用（`groups-a.mjs:680`、`groups-c.mjs:274`、`groups-b.mjs:585-586`）都不带 `--doc`，**该分支零覆盖** |
| `scripts/selftest-harness.mjs:81-118` | 夹具全部自造，`KOM_HOME` / `KOM_TOOLS_HOME` 指向沙箱；不覆盖真实 `.git` 目录、真实指令文件、POSIX 权限、真并发、Windows/macOS 差异 |

这解释了为什么 1021 项断言全绿，D-01～D-04 仍能被真实环境触发：自测验证的是「沙箱内我造的数据按我写的逻辑走」，不是「真实部署场景下不会出错」。

**建议**

1. 重写两份 README：安装（skill 目录 / junction）、Node ≥18、`init --global` → `init` → `recall` 三步、记忆层目录结构、命令速查、同步与隐私说明。
2. 补 `package.json`（`check` / `selftest` / `doctor` 脚本）与最小 lint 规则；CI 至少跑 `node --check` + 串行自测 + 多进程自测。
3. 自测补四类用例：真实双进程抢锁、写失败降级、崩溃窗口重跑、`release --doc`；清理恒真断言，把被跳过的手册锚定改为仓库内可解析的契约源。
4. 把本批 P0 缺陷各固化成一条回归断言，避免「修完又漂回去」。

**修复（2026-11-12）**

- 重写 `README.md` / `README.en.md`：安装（skill 目录 / junction）、Node ≥18、三步启用、记忆层结构、命令速查、只读模式、同步与隐私、开发与自测。
- 新增 `package.json`（零依赖）与 `scripts/check.mjs`：`npm run check` 对 `scripts/**/*.mjs` 跑 `node --check`；`npm test` / `npm run test:serial` / `npm run doctor` 统一入口；新增 `.github/workflows/ci.yml`（Ubuntu + Windows，Node 18/20，check + 并行 + 串行自测）。
- `scripts/selftest.mjs` 去掉硬编码组数，改为组号 1..N 连续性校验；`groups-d.mjs` 的恒真断言改为真实「同侧临时目录不误拦」断言；`groups-a.mjs` 的 release 用例带 `--doc` 并断言权威文档行；`groups-c.mjs` 的手册锚定改为仓库内 `references/command-reference.md`，不再依赖仓库外文件、不再输出跳过提示。
- 补全 `references/command-reference.md` 与 `SKILL.md` 的开关清单（`--ver` / `--residue` / `--clear` / `--note` / `--open`），使白名单开关在契约文档中一一可查。

---

## 文档契约矛盾清单（需统一口径，不单独编号）

| 位置 | 矛盾 |
|---|---|
| `SKILL.md:76` / `references/memory-hygiene.md:35` / `references/command-reference.md:51` | 「只搬不删 / 日报永久保留」与「月度合并并删除日报」（详见 `2026-11-12-04-archive-idempotency.md` 的 D-10）；`ARCHIVE_BANNER` 与模板注释仅指各自归档文件，不在此列 |
| `SKILL.md:65-67` / `references/command-reference.md:68` | 「写记忆即拒写」的强表述与「`tidy` 不做 last-read 对账」的例外（详见 D-03） |
| `SKILL.md:150` | 脚本速查里 `log` 只列 `--focus` / `--if-ver`；实现与 `scripts/kom.mjs:134-137` 的 usage 都已支持 `--note` / `--open`，只有 `SKILL.md` 漏列（已补） |
| `references/recall-protocol.md` / `SKILL.md:77-80` | 并行写者检测在文档里是「只有确证才跳过」，实现是 10 分钟窗口 + pid + mtime 的启发式（详见 `2026-11-12-03-cas-and-concurrency.md` 的 A-04） |

以下两项是表述校准，不构成文档间矛盾：

- `SKILL.md:14` 的「初始版本为 0.0.1」是历史陈述，与 frontmatter `version: 0.0.3` 不冲突；可在措辞上改为「初版为 0.0.1」，避免初次阅读误读。
- `docs/plan/2026-11-12-memory-retrieval-roadmap.md:4` 声明「P1 及后续阶段未启动」；这是排期边界，不是与现状的冲突。描述任务上下文包、会话版本隔离、JSON 输出、纯预览、确定性有效性检查时，仍应标注为规划。

**建议**：以 `references/command-reference.md` 为命令契约的唯一事实源，`SKILL.md` 只做摘要与链接；每次修复同步跑一次「文档 ↔ 实现」核对，并把该核对做成自测里的可解析清单，而不是依赖仓库外的「使用手册」。

**验收**：README 无 `xxxx` 占位；`npm run check` 与 `npm test` 可执行；自测输出不再出现「跳过 21 条」与恒真断言；每个命令的开关在文档与 `CMD_SWITCHES` / `BATCH_SWITCHES` 中一一对应。
