# 12：提示面三小项

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** recall 与 boot 的输出里声明 `kom` 对应的完整可执行命令，照抄即可运行。`kom hook status` 末尾加一行汇总：发现的宿主数、开场已装 / 未装 / 失效、散场已装 / 未装。当前项目有记忆层但不在登记册时，recall 与 status 各点名一次。

对应用户故事：spec 第 27–29 条。

- [x] recall 与 boot 输出含完整命令声明行，路径是当前入口的真实路径；
- [x] `hook status` 末尾有汇总行，数字与逐事件行一致；全未装、全已装、部分失效三种沙箱各验一次；退出码契约不变；
- [x] 有记忆层但未登记的项目：recall 与 status 各输出一行点名；已登记项目不输出；
- [x] 注入预算计量包含新增行，压缩规则不回归；
- [x] 命令参考同步；patch 升版与 CHANGELOG（「新增」）；全量自测与检查全绿。


## Answer

2026-12-19 实现完成；按仓库 `AGENTS.md` 版本规则记入 `CHANGELOG.md` 的 `## [未发布]` → `### 新增`，版本维持 `0.1.1`，未升 patch。

- `recall` / `boot` 同源头部新增 `# kom 命令：node "<当前入口真实路径>"`（`realpathSync` 归一化并转正斜杠），照抄可运行；新行由 `fitInjectionBudget` 自动计入 `INJECT` 载荷。
- `kom hook status` 末尾固定输出 `钩子状态汇总：发现 N 个宿主 · 开场已装 X / 未装 Y / 失效 Z · 散场已装 A / 未装 B`；`statusOne` 返回分类供汇总，数字与逐事件行同源，退出码契约不变；沙箱已验全未装 / 全已装 / 部分失效。
- 新增 `registry-read.mjs` 的 `projectRegistered()`（真实路径比对，兼容 junction / 大小写）；未登记项目的 `recall` 与 `status` 摘要各点名一行并给 `kom init` 补登记出口，已登记不输出。
- 同步依赖白名单（recall → registry-read）与 `references/command-reference.md`；新增组 235（`scripts/selftests/groups-bh.mjs`）覆盖命令声明、三种钩子汇总场景、未登记/已登记正反例与注入预算行。
- 验证：`npm run check` 168/168；定向组 117 / 122 / 235 共 31/0；全量 `npm test` 4723/0；`kom build` + `build --check` 通过（118 交付物 · v0.1.1）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。裸 `kom` 不在 PATH 属设计缺口，未见实际报错记录；钩子状态被误读过一次的记录见 spec「证据台账 · 提示面」。
- 2026-12-19：实现完成；命令声明、钩子汇总、未登记点名与文档同步落地，测试全绿。
