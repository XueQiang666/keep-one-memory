# 部署体检误报（D-01）

- 发现日期：2026-11-12
- 等级：P0（当前真实环境即可触发，且会诱导用户执行破坏性操作）
- 状态：已修复（`doctor.mjs` 改为显式交付物清单；自测 1050 通过）
- 涉及模块：`scripts/lib/doctor.mjs`、`scripts/lib/base.mjs`
- 返回台账：`2026-11-12-00-defect-register.md`

---

## D-01 · P0 · `doctor` 把 `.git/` 算进 skill 清单，误报所有拷贝过期

### 位置

- `scripts/lib/doctor.mjs:27-45` — `dirManifest(root)` 递归遍历目录，`walk` 只按文件名排序，**不排除任何目录**。
- `scripts/lib/doctor.mjs:55-83` — 用本体 manifest 与安装拷贝 manifest 逐文件比对，差异一律计入 `diffs`。
- `scripts/lib/base.mjs:9` — `SKILL_DIR = path.resolve(..., '..', '..')`，在本仓库布局下就是 Git 仓库根，因此本体天然含 `.git/`。
- `scripts/lib/doctor.mjs:61` — junction 场景用 `real === self` 提前 `continue`，不受影响；**只有普通拷贝中招**。

### 现象

`kom doctor` 把 `.git/HEAD`、`.git/config`、`.git/hooks/*.sample` 等仓库内部文件当作 skill 交付物。安装拷贝不会携带 `.git/`，于是每一份普通拷贝都被判为「已过期」，并被告知：

```
修复：删除该目录后重建 junction → cmd /c mklink /J "<安装目录>" "<SKILL_DIR>"
```

### 证据（本机实测）

```
$ find .git -type f | wc -l
28
```

直接调用 `dirManifest`：

```
文件数: 83   耗时ms: 24
.git 开头条目: 28 ['.git/HEAD', '.git/config', '.git/description', '.git/hooks/applypatch-msg.sample', ...]
```

运行 `node scripts/kom.mjs doctor`（0.419s），四个已安装位置全部误报：

```
! ZCode：...\.zcode\skills\keep-one-memory 是普通拷贝且已过期（与仓库差异 41 处：.git/HEAD、.git/config、...）
! Claude Code：... 差异 41 处 ...
! QwenWork CN：... 差异 41 处 ...
! WorkBuddy：... 差异 41 处 ...
! 发现 4 项问题，见上方 ! 行
```

排除 `.git/` 后重新比对，差异为 **13 处**（`.gitignore`、`README*.md`、`SKILL.md`、`scripts/kom.mjs` 等）——**但医生给出的病因仍是错的**：41 处里 28 处不是交付物；这 13 处里也混有 `docs/`、README 等非交付物，不能直接当成交付物过期数。复跑（2026-11-12，新增 7 份 issue 文档后）差异涨到 48 处；排除 `.git/` 后剩 20 处，其中 8 份 `docs`、2 份 README 均为噪声，真正需要升级的 skill 文件只有 9 个。

### 影响

1. 用户被反复要求删除 4 个 skill 安装目录并重建 junction，属于误诊驱动的破坏性操作。
2. `.git/HEAD`、`.git/config`、`packed-refs` 随每次切换分支 / 提交 / gc 变化，**普通拷贝永远不可能与本体 manifest 一致**，该告警无法收敛。
3. 差异列表前 4 项被 `.git/*` 占满，真正过期的文件（如 `scripts/kom.mjs`）被挤到省略号里，体检失去诊断价值。
4. 大仓库下 `walk` 会遍历全部 git 对象，体检耗时随仓库历史线性增长。

### 根因

把「Git 工作区目录」直接当成「skill 交付物清单」。目录级哈希缺少交付边界定义，任何非交付文件（`.git/`、编辑器备份、临时文件、`node_modules/`）都会被计入。

### 修复建议

1. 推荐：改为**显式交付清单**——只比 `SKILL.md`、`scripts/**/*.mjs`、`references/*.md`、`templates/**`，本体与拷贝用同一套规则，避免未来新增的辅助文件再次污染比对。
2. 若暂用目录遍历：至少同时排除 `.git`、`node_modules`、以 `.` 开头的文件/目录，以及 `docs/`、`README*.md` 等非交付物；只排除 `.git` 仍会把 `docs/` 和 README 算成过期。
3. 输出里把「多余文件」与「内容不同」分开计数，防止一类噪声淹没另一类。

### 验收

- 构造一份与本体交付内容完全一致的普通拷贝（不含 `.git/`、`docs/`、README 等非交付物），`doctor` 应报「普通拷贝与仓库一致」，不得出现 `.git/` 条目。
- 人为改动拷贝中 `scripts/kom.mjs` 一个字节，`doctor` 应点名该文件且差异数为 1。
- 自测补一条「内容一致的拷贝不报差异」断言（当前自测只覆盖「有差异能报出」的正向路径）。
