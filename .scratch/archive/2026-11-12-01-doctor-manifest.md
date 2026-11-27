# 部署体检误报（D-01 / C-01）

- 发现日期：2026-11-12
- 等级：P0（D-01，当前真实环境即可触发）；P2（C-01，部署漂移测不出，不直接致错）
- 状态：D-01 已修复（`doctor.mjs` 改为显式交付物清单；自测 1050 通过）；C-01 已修复（指针脚本路径与运行时 realpath 比对；自测 1113 通过）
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

---

## C-01 · P2 · `doctor` 指针脚本路径只判 `exists`，过期副本仍绿灯

### 位置

- `scripts/lib/doctor.mjs:105-106` — 从指针块抽出 `node <脚本> recall` 后，只做 `exists(pm[1])`。
- 同文件 `64` 行已有运行时 `self = realpath(SKILL_DIR)`，但该值只用于第 66-93 行的**已知安装目录**比对，没有参与指针脚本路径判定。

### 现象

指针块写死旧副本路径（如 `D:\workspace\skills-workbench\keep-one-memory\scripts\kom.mjs`），
旧副本仍在盘上；`doctor` 判定「指针块已是双行版」，全绿退出 0，而运行时实际加载的是旧脚本。

### 证据（临时沙箱复现）

```text
# 指针块指向 old-skill/scripts/kom.mjs（文件存在，内容为旧副本）
> node scripts/kom.mjs doctor
EXIT=0
✓ Claude Code：指针块已是双行版
✓ 全局层 4 文件齐全
✓ 体检通过：未发现问题
```

旧副本路径：`...\old-skill\scripts\kom.mjs`；当前仓库：`D:\workspace\keep-one-memory`。

### 影响

- 「指向过期副本」这一部署漂移形态天生测不出；用户看到全绿，继续用旧脚本运行新记忆协议。
- 与第 1 节的新鲜度检查形成互补缺口：那里只比对 `SKILL_INSTALL_DIRS` 里的已知安装目录，
  指针里写死的任意旧路径不在检查集合内。
- 不影响数据安全，属于诊断可信度问题。

### 根因

把「路径存在」当成「路径指向当前技能本体」。存在性只能证明文件还在，不能证明它就是运行时 `SKILL_DIR`。

### 修复建议（未实施）

1. 对 `pm[1]` 取 `fs.realpathSync`，与 `path.join(self, 'scripts', 'kom.mjs')` 的 realpath 比较；
   相等才绿，不等报「指针指向旧副本」并给重跑 `kom wire` 的指引。
2. 比较时按平台处理大小写：Windows 用 `toLowerCase()` 或 `path.relative` 判空，避免盘符/大小写差异误报。
3. `exists` 只保留为兜底：realpath 失败（文件不存在/不可访问）时再报「路径失效」。
4. 自测补两条：旧副本存在但 `realpath` 不等于本体 → 退出 1；junction/本体一致 → 不报。

### 验收

- 构造旧副本并把指针指向它，`doctor` 退出 1，点名旧路径与「重跑 kom wire」。
- 指针指向当前本体（含 junction），`doctor` 保持全绿。
- 指针路径不存在时仍报「路径已失效」，文案不变。

### 状态

已修复（2026-11-12，版本 `0.0.6`）。

- `doctor.mjs` 对指针脚本路径取 `fs.realpathSync`，与 `path.join(self, 'scripts', 'kom.mjs')` 的 realpath 比较；
  Windows 按小写比较，避免盘符/大小写误报。
- `exists` 只作 realpath 失败时的兜底：路径不存在仍报「已失效」，指向旧副本报「指向旧副本」并给重跑 `kom wire` 指引。
- 回归：新增「旧副本存在但 realpath 不等于本体 → 退出 1」「wire 修复后恢复绿灯」断言；
  原「带空格路径不误报失效」用例改为「完整路径可见且判为旧副本」，覆盖非贪婪正则不截断。
- 全量自测：1113 通过 / 0 失败。
