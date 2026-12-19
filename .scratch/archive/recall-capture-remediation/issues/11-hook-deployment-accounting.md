# RC-11 · hook 部署与口径对账

- Status: resolved（只做拍板 A 的口径对账；「装不装」仍未决，见文末「后续」）
- Type: task
- 优先级：P0
- 阻塞于：无（需用户在场确认）
- 预估：—（环境动作，非编码）
- 关闭诊断条目：R-C0
- 来源：`.scratch/recall-capture-diagnosis/2026-12-12-diagnosis.md` §1.2

## 证据

**自动注入在本机未生效**：

```text
kom doctor --hooks
开场账本：C:\Users\broke\.keep-one-memory\run\boot.jsonl（尚无记录，重开一个会话再看）
```

5 个宿主（WorkBuddy / WorkBuddy AI / CodeBuddy / Qoder CN / Trae CN）**全部「配置 否 / 回执 无 / 未安装」**；DSH 为「配置 否 / 回执 只读」。`~/.keep-one-memory/run/` 有 **5 个写者回执，无 `boot.jsonl`**。

两条内部证据一致：

- `.keep-memory/conventions.md:20`（2026-11-18 条目）自陈：「本客户端（小浣熊桌面端）无 hook、不自动注入 AGENTS.md，靠本约定 + 技能触发兜底开场回忆」。
- 本次诊断中全部 recall 输出均由人工执行 `kom recall` 得到，无一条来自自动注入。

**矛盾（未查明）**：`.keep-memory/open-loops.md` 备注写「hook status 14 个宿主配置已装（含妙手双账号）」「UG-05 真机落盘待用户放行」——与 `doctor --hooks` 的「5 个宿主全部未安装」**直接矛盾**。可能原因（诊断未定论）：不同机器、UG-05 repair 未落盘反而清掉了、`doctor` 读的配置路径与 hook 实际读的不同。

**唯一可确定的事实**：本机此刻 `boot.jsonl` 无记录，**自动注入未生效**。

## 影响

召回在**最上游**就断了。R-C1 / R-C2 / R-C4 描述的都是「注入内容」层面的缺陷，通道未启用时这些缺陷在实机上根本不会显现。整条链路退化为「agent 记得手动跑 recall 才有召回」，而 `search` 近 30 天 0 次（E-R1）说明这个兜底也不稳定。

## 拍板结论（2026-12-12）

按 spec §四 拍板点 1 选 **A：本轮只做口径对账，不动部署**。

理由：hook 安装涉及用户机器上的编辑器配置，且有「旧副本 / repair 未落盘」的历史包袱（UG-05）；真相未清前动部署，可能把「14 个已装」的证据一起改掉。

## 修复范围

**只读 + 一处文案更正**，不改任何编辑器配置、不跑 `kom install`、不跑 repair。

## 要求

- [x] 逐宿主对账，产出一张表：宿主 / `doctor --hooks` 判定 / 实际配置文件路径 / 该文件是否存在 / 是否含 kom 条目 / 回执是否存在与时间。宿主至少覆盖：WorkBuddy、WorkBuddy AI、CodeBuddy、Qoder CN、Trae CN、DSH、Claude Code、Cursor、妙手双账号。（表见下方「对账表」）
- [x] 对 `open-loops.md` 的「14 个宿主配置已装」逐条核对：这 14 个是哪些宿主、在哪个配置文件里、当前是否还在。核对结果分三类：**确认存在** / **已消失** / **无法核对**（配置路径不存在或格式不认识）。（核对结论：「14」不是宿主数，是 `kom hook status` 的**逐事件行数**；14 行逐行核对 → 确认存在 0 / 已消失 0 / 未装 14；「无法核对」0，因为配置路径全部可读、格式全部认识）
- [x] 判定 `boot.jsonl` 缺失的原因：是「配置未装」还是「装了但宿主未触发」。（**未装**：判据要求的「配置存在但无回执」在所有宿主上都不成立——配置文件本身不含 hooks 键）
- [x] 把结论写成一段**不超过 10 行**的更正，落到 `.keep-memory/open-loops.md`（删掉或改写矛盾的「14 个已装」表述），并在 `.keep-memory/log/2026-12-12.md` 用 `kom log --note` 记一条。（记在 `log/2026-12-13.md`——本卡实际执行日；卡面的 12-12 是立卡日）
- [x] **不**执行 `kom install` / `kom doctor --fix` / 任何写编辑器配置的动作；若对账过程中需要读配置文件，用只读方式（`cat` / Read）打开。
- [x] 若对账发现「14 个已装」确为另一台机器的历史状态，在该段注明「口径来自 <机器/日期>，本机不适用」，不删除历史记录（遵循「只搬不删」）。（原「宿主 hook 现状」段整段降级为「历史记录（保留，口径待考）」，并注明两处备份目录本机均不存在——与「装过」不符）

## 对账表（2026-12-13 实测，只读）

| 宿主 | `doctor --hooks` 判定 | 配置文件（相对 `~`） | 文件存在 | 含 kom 条目 | 回执 |
|---|---|---|---|---|---|
| WorkBuddy | 配置 否 · 未安装 | `.workbuddy/settings.json` | 是 | **否**（无 `hooks` 键，键为 autoLaunch/sandbox/claw/skillOverrides…） | `boot.jsonl` 无 |
| WorkBuddy AI | 配置 否 · 未安装 | `.workbuddy-ai/settings.json` | 是 | **否** | 无 |
| CodeBuddy | 配置 否 · 未安装 | `.codebuddy/settings.json` | 是 | **否** | 无 |
| Qoder CN | 配置 否 · 未安装 | `.qoder-cn/settings.json` | 是 | **否** | 无 |
| Qoder | 不在 doctor 的 5 项内；`hook status`＝未安装（无配置目录） | `.qoder/settings.json` | 否 | — | 无 |
| Trae | `hook status`＝未安装（无配置目录） | `.trae/hooks.json` | 否 | — | 无 |
| Trae CN | `hook status`＝未安装（无 `hooks.json`） | `.trae-cn/hooks.json` | 否（目录在） | — | 无 |
| Kimi Code | `hook status`＝未安装（无配置目录） | `.kimi-code/config.toml` | 否 | — | 无 |
| 美团妙手（双账号） | `hook status`＝未安装（无配置目录） | `.catpaw/settings.json` | 否 | — | 无 |
| DSH | 配置 否 · 回执只读 | `.dsh/kom-hooks.json` | 否 | — | 只读，不写证据 |
| Claude Code | 不在 `HOOK_TARGETS`（本工具不装该宿主 hook） | `~/.claude` 不存在 | 否 | — | — |
| Cursor | 不在 `HOOK_TARGETS`（宿主无 hook 机制） | `~/.cursor` 不存在 | 否 | — | — |

`~/.keep-one-memory/run/` 的 29 个 `*.json` 是**会话写者回执**（`kom log` / `kom focus` 记「这一场在哪个宿主干了什么」），不是 hook 配置回执；`boot.jsonl` 不存在。

## 验收

- [x] 对账表齐全，14 个宿主逐条有三类判定之一，无「未核对」项。
- [x] `open-loops.md` 不再出现与 `doctor --hooks` 直接矛盾的表述。
- [x] `kom doctor --hooks` 输出在本卡执行前后**逐字节不变**（`diff` 为空，证明未动部署）。
- [x] `git status` 中编辑器配置文件零变更；共享记忆层仅有 `open-loops.md` 与当日 log 两处改动。（实测：`M .keep-memory/open-loops.md` + `?? .keep-memory/log/2026-12-13.md`；**注**：整仓 `git status` 另有本批 RC-01…RC-09 的源码改动，卡面写「零变更」时假定了本卡单独执行——编辑器配置文件本身零变更这一条成立）
- [x] 结论段落里明确写下「本机自动注入：已生效 / 未生效 / 部分生效」，不含「待验证」。（**未生效**）

## 后续（不在本卡）

若对账结论为「本机确实未装且用户希望装」，另开一张卡执行安装，并在装完后以 `boot.jsonl` 出现记录作为**唯一**验收证据——不靠配置文件的静态存在性判断。

## Comments

- 2026-12-12：从诊断 v2 R-C0 落卡。这是唯一一张 `ready-for-human` 的卡：涉及用户机器上的多套编辑器配置，且真相未清。agent 可代做只读对账，但「装不装」必须用户决定。
- 2026-12-12：本卡不计入 10 天预估（spec §二 已注明「那一卡是环境动作不是编码」）。
- 2026-12-12：诊断把 R-C0 列为影响面最大的第一条——不是因为它难修，而是因为它是**所有注入类缺陷的前提**。通道不通时，RC-03 的 LESSON 段、R-C2 的 conventions 注入都不产生实际效果。
- 2026-12-13：**执行拍板 A（只对账、不动部署），对账完成**。结论：**本机自动注入未生效**，10 个 hook 宿主里 0 个含 kom 条目；`boot.jsonl` 从未生成。
- 2026-12-13：**矛盾解开了，是口径误读不是机器差异**。「hook status 14 个宿主配置已装」的「14」是 `kom hook status` 的**输出行数**——10 个宿主里支持 SessionEnd 的展开成 SessionStart/SessionEnd 两行（WorkBuddy、WorkBuddy AI、CodeBuddy、Qoder CN、Kimi Code 各 2 行 = 10），其余 Qoder / Trae / Trae CN / 妙手 / DSH 各 1 行，合计 14 行。这 14 行今日实测 13 行是「未装 / 未安装」。把行数读成宿主数，就把「支持面清单」读成了「安装成果」。
- 2026-12-13：第二处矛盾（「WorkBuddy…Kimi Code 装 SessionStart + SessionEnd、妙手装 App Extension」）也没能证成：`.workbuddy/settings.json` 的顶层键里根本没有 `hooks`；卡面提到的两处备份目录 `~/.keep-one-memory/local/console-backup/` 与 `.keep-memory/local/hook-backup/` **本机均不存在**——按「装了会先备份」的既有行为，这是「从未落盘」而非「装了被清掉」。故整段降级为「历史记录（保留，口径待考）」，不删原文。
- 2026-12-13：执行顺序上先取 `doctor --hooks` 基线文件、做完所有只读核对与文案更正、再取一次并 `diff`——两次逐字节相同。这样「未动部署」是可验证的，而不是靠「我没跑 install」自述。
- 2026-12-13：写 `open-loops.md` 时撞上了写前对账闸（MEMVER 已变）——因为我用编辑工具直接改了共享记忆层，`kom` 的 lastver 还是旧的。按提示先 `kom recall` 重读再写，没有用 `--if-ver` 硬写。这是闸门按设计工作的样子，记在这里免得下次当成故障。
