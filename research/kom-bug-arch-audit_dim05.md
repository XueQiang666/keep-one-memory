# Dim05 · 部署一致性与安全护栏

Route: C · 证据：源码行号 + 代码级判定（kom-audit-bugs / kom-audit-more）

## Current state

仓库经历过 P0 事故（KOM_HOME 带进临时目录把编辑器指针全写死链），此后建立了两层护栏：wire/install 的 `assertEditorWriteSafe`/`underTmp`（临时目录拒写），doctor 的拷贝新鲜度比对（dirManifest）。本轮检查这两层护栏的覆盖面。

## Key findings

### B42【P2·实测】doctor 交付物清单不含 config.defaults.json：参数单点漂移测不到

`doctor.mjs:124-127`：
```
const DELIVERABLE_DIRS = new Set(['scripts', 'references', 'templates']);
const DELIVERABLE_FILE_RE = /^(?:SKILL\.md|scripts\/.+\.mjs|references\/.+\.md|templates\/.+)$/;
```
[^b42-code]

`config.defaults.json` 在仓库根，既不匹配正则也不在三个目录内。但它是**运行时必需**的参数单点：`config.mjs:21` 的 `CONFIG_DEFAULTS_FILE = path.join(SKILL_DIR, 'config.defaults.json')`，`loadDefaults` 缺它直接 fail（config.mjs:70-71）。

实证（沙箱 kom-audit-bugs）：`isDeliverable('config.defaults.json') === false`，`isDeliverable('scripts/kom.mjs') === true`。

后果：普通拷贝安装（非 junction）的编辑器，若 config.defaults.json 缺失或过期，doctor 的逐文件比对**完全测不到**——拷贝里的 scripts/*.mjs 全一致就报“普通拷贝与仓库一致”。而运行时 `loadDefaults` 会因缺文件 fail，或因旧参数值产生行为漂移（阈值/预算/停用词全在这个文件）。这正是 doctor 注释里说要防的“写了但没生效”类事故（doctor.mjs:164），只是对象换成了参数文件。SKILL.en.md / CHANGELOG.md 不在清单是合理的（非运行时），config.defaults.json 不在清单是遗漏。

### B21【P2·代码级】hook install/uninstall 无临时目录护栏

`wire.mjs:32-45` 有 `assertEditorWriteSafe`：KOM_HOME 在系统临时目录而 TOOLS_HOME 是真实目录时拒写（防测试环境变量写坏真实指针）。`install.mjs:45-48` 对 SKILL_DIR 在临时目录同样拒建链接。[^b21-code]

`hooks.mjs` 全文件**没有**任何等价护栏（grep `assertEditorWriteSafe|underTmp|tmpdir` 零命中）。`installOne` 直接把 `bootCommand(t)`（含 `process.execPath` 与 `SKILL_DIR` 绝对路径）写进真实编辑器的 settings.json / config.toml。

触发场景与 P0 事故同型：自测或压测把 KOM_HOME/KOM_TOOLS_HOME 指向临时沙箱，但若某次调用漏带 KOM_TOOLS_HOME（或只带 KOM_HOME），`presentTargets()` 会命中真实 `~/.workbuddy` 等目录（实证：本机真实 ~/.workbuddy 存在），把指向临时脚本的 hook 命令写进真实配置。临时目录被清理后 hook 静默失效——与 wire 当年防的是同一种死链，只是通道从指针块换成 hook。

`cmdHook` 的 install/uninstall 都经 `installOne`/`uninstallOne` 裸写，无 `--force` 越线机制也无拒写。status 子命令只读不受影响。

## Stakeholders / affected systems

doctor（部署体检可信度）、全部普通拷贝安装点、hook install（全部已支持宿主）、测试/压测环境隔离。

## History / context

P0 事故后护栏只补在 wire/install 两条路径；hook 是 0.0.3x 之后新增的接入面（hooks.mjs 头注实测日期 2026-11-18），晚于护栏建立，没有继承。doctor 的 dirManifest 在反馈#6① 后从“只比 kom.mjs 单文件”升级为整目录比对，但升级时按“交付物目录”枚举，漏了根目录的参数文件。

## Tensions / failure modes

- 护栏按“已出事的通道”补，新通道（hook）默认裸奔——缺少“凡写真实编辑器配置必过护栏”的统一入口。
- doctor 的“交付物”定义与“运行时依赖”定义不同源：一个按目录/正则枚举，一个按 import/require 实际加载，两者脱节即盲区。
- 临时目录护栏的判定逻辑（underTmp）在 wire.mjs 与 install.mjs 各写一份（实现略有差异），本身也是单点缺失。

## Confidence

B42 沙箱实测（high）；B21 代码级判定（high 置信——护栏缺失是 grep 可证的事实；实际触发需特定环境变量组合，未真写真实配置以免破坏本机环境）。

[^b42-code]: File: scripts/lib/doctor.mjs, L124-127（DELIVERABLE_DIRS / DELIVERABLE_FILE_RE）；scripts/lib/config.mjs L21/L70-71（运行时依赖）。
[^b21-code]: File: scripts/lib/wire.mjs, L32-45（assertEditorWriteSafe）；scripts/lib/install.mjs L45-48（underTmp）；scripts/lib/hooks.mjs 全文无等价护栏。