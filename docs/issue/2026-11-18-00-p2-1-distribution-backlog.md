# P2-1 分发与本地化排期卡（2026-11-18）

- 制定日期：2026-11-18
- 上游分析：`docs/plan/2026-11-17-competitive-analysis.md` §五「P2-1 分发与本地化」
- 基线：HEAD `2b9c6ca`（v0.0.32：P1-3 规模实测 + 日志归档）
- 口径变更（**用户拍板**）：2026-11-18 选择「**暂不发布**」→ npm publish / marketplace 上架 / `files` / `bin` / `license` 字段全部**移出本轮**，`private: true` 与「无 LICENSE」保持不变。本轮只做「不依赖发布也能兑现」的三件事：一键安装、英文入口、可复用 CI Action。
- 范围：2 张卡（D1 安装、D2 本地化与复用），组号 103–104。
- 状态：2 张卡完成（2026-11-18，工作树未提交）：组 103 = 24 断言、组 104 = 24 断言；全量 **2527** 通过 / 0 失败（并行 104.3s / 串行 345.4s）；`npm run check` **69 / 69**。

## 零、为什么「暂不发布」也能算 P2-1 的推进

P2-1 要解决的是「陌生人装不上、看不懂、用不起来」。其中真正被发布卡住的只有「`npm i` 一行装好」这一条；
其余三条——安装步骤多、SKILL 无英文、CI 无法复用——**今天就能修，且修完发布只是换个渠道**。反过来先发布再补这些，
等于把一个装得上但读不懂的包推出去。本轮按「先让内容可被外人用，再谈渠道」排。

被发布卡住的部分如实留口：包名 `keep-one-memory` 在 npm registry 上当前未被占用（2026-11-18 查询返回 `Not found`），
真要发布时需要一次单独拍板（许可证、仓库地址、`files` 白名单、`bin` 映射）。

## 一、卡片总表

| ID | 优先级 | 标题 | 组号 | 依赖 | 规模 | 状态 |
|---|---|---|---|---|---|---|
| D1 | P2 | `kom install` 一键接入（预检 + 全局层 + 指针 + `--link`） | 103 | 无 | 中 | 已完成 |
| D2 | P2 | 英文入口 `SKILL.en.md` + 可复用 Action / 工作流模板 | 104 | 无 | 中 | 已完成 |

## 二、逐卡详情

### D1 · `kom install` 一键接入

- 涉及文件：`scripts/lib/install.mjs`（新建：预检 / 链接 / 编排）、`scripts/kom.mjs`（import / case / usage）、`scripts/lib/args.mjs`（`install` 开关 + `link` 进布尔白名单）、`scripts/selftests/groups-n.mjs`（新建，组 103–104）、`README.md`、`README.en.md`、`SKILL.md`、`references/command-reference.md`
- 命令：`kom install [--link] [--dry-run] [--force]`
  - 顺序：Node ≥18 预检 → 技能本体完整性 → 全局层（`init --global` 单点复用，已有文件不覆盖）→ `wire` 写指针 →（`--link`）技能目录链接 → 打印下一步
  - **不建项目层**：项目根由人在哪开会话决定，装一次就在任意目录撒 `.keep-memory/` 是污染
  - `--link` 只对「配置目录已存在」的编辑器建链接（`EDITOR_REGISTRY` 单点），Windows 用 `fs.symlinkSync(..., 'junction')`（不需要管理员）
  - 已存在路径一律不覆盖：指向本体的链接 → 「已存在」；用户拷贝/旧版本 junction → 点名「未覆盖」，交给 `doctor` 比对漂移
  - `--dry-run` 一个字节都不写（用例用目录快照前后比对证明）
  - `--force` 只用于越过两条防死链护栏：临时 `KOM_HOME` → 真实配置根（复用 `wire` 的护栏语义）、临时技能目录 → 真实配置目录
- 验收（组 103，24 断言）：
  1. 裸沙箱 `install` 退出 0，建全局层、写指针、打印下一步，且**不建项目层**
  2. 幂等：重跑退出 0，指针块只有一份、内容逐字不变
  3. `--dry-run --link` 前后目录快照一致，且不产生链接
  4. `--link` 建立的链接 `realpath` 等于技能本体；已占用的真实目录不被改动（用户文件原样保留）
  5. `KOM_READ_ONLY=1` 拒收 `install`（它是写命令）
  6. `nodeMajor()` 与 `package.json engines` 同口径（≥18）
  7. `kom --help` 含 `kom install`
- 负向探针两条（均确认变红后恢复）：关掉 `--link` 分支 → 3 条红（说明未执行 / 链接已建立 / 链接指向本体）；让 `--dry-run` 走真实初始化 → 「dry-run 不写盘」红。

### D2 · 英文入口与可复用 Action

- 涉及文件：`SKILL.en.md`（新建）、`action.yml`（新建）、`templates/github/kom-memory-check.yml`（新建）、`scripts/selftests/groups-n.mjs`、`README.md`、`README.en.md`
- `SKILL.en.md`：`SKILL.md` 的英文镜像，同版本、同结构（二/三级标题与代码块数量一致）、同命令面；文件头注明 `references/` 仍为中文，避免英文用户以为链接缺失。
- `action.yml`（composite）：
  - 只暴露只读命令白名单 `doctor | status | recall | memver`，内部 `KOM_READ_ONLY=1`
  - input 经 `env` 传参、**不拼进 `run:`**——脚本注入是 composite action 的常见坑，用例专门守这一条
  - runner 没有全局层时建最小 stub（否则干净机器会被 `doctor` 误报成安装不完整，与仓库 CI 的既有做法一致）
- `templates/github/kom-memory-check.yml`：复制即用的工作流模板；按 **action 引用**而不是 `npx`（未发布 npm），并提示生产环境钉 commit SHA（tag 可移动）。
- 验收（组 104，24 断言）：英文入口存在；三处版本一致、`name` 保持；二/三级标题与代码块数量对齐；十个主分区逐个点名；`CMD_SWITCHES` 全命令覆盖；action 是 composite、脚本路径走 `GITHUB_ACTION_PATH`、白名单四项、默认 `doctor`、`run:` 行不含 `${{ inputs.* }}`、设 `KOM_READ_ONLY=1`；工作流模板引用 action 并给 `command`、含钉 SHA 提示；中英 README 都链接英文入口、中文 README 提到模板路径。
- 负向探针三条（均确认变红后恢复）：改英文入口版本 → 「同版本」红；把 `## Iron rules` 改名 → 「保留全部主分区」红（数量断言抓不到改名，所以分区名单独守）；把 input 拼进 `run:` → 注入断言红。

## 三、明确不做（写清以免下轮误开工）

1. **npm 发布 / `files` / `bin` / `license`**：用户 2026-11-18 明确「暂不发布」，本轮不动 `private: true`。包名可用性只记录不承诺。
2. **marketplace 上架**：需要账号与提交流程，属发布动作，同上。
3. **英文 `references/` 与 templates 全译**：范围是「英文入口能读通」，不是「双语全量维护」；两份全文翻译会立刻漂移。已译入口 + 文件头说明。
4. **`kom install` 建项目层 / 覆盖已有安装**：前者会污染任意目录，后者是不可逆覆盖；都只提示不执行。
5. **Windows 以外的链接形态差异**：POSIX 用 `dir` symlink，不做硬链接/拷贝降级——降级会让「拷贝过期」这个老问题回来。

## 四、验证与现状

- 组 103 = 24 断言全绿；组 104 = 24 断言全绿；负向探针 5 条（D1 两条 + D2 三条）均确认变红后恢复。
- 全量：**2527 通过 / 0 失败**（并行 104.3s / 串行 345.4s）；`npm run check` 69 / 69。
- 连带：`CMD_SWITCHES` 数量棘轮 22 → 23（组 C 的显式计数守卫，加命令必须同步改，防止命令面悄悄漂移）。
- 版本：`SKILL.md` / `SKILL.en.md` / `package.json` / `CHANGELOG.md` 首条统一 0.0.33（组 102 守卫）。
- 质量闸：fixture 分数不变（本轮不碰检索与治理写路径），`history.jsonl` 0.0.33 行附备注。
