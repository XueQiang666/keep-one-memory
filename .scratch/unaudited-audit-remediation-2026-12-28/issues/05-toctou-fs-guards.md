# 05：TOCTOU 裸 fs 调用包裹（A5）

Status: resolved
Type: task
Blocked by: 无
优先级：P3
阶段：未审模块只读审计 A5 修复

**要构建什么：** `recall.mjs:937`（`fs.statSync(p).mtime`）与 `:1080`（`fs.readdirSync(abs)`）包 `try` 按既有「读失败跳过」口径处理；`search.mjs:223` 的 `fs.realpathSync(proj.memDir)` 包 `try` 失败则跳过自重复判定，`:225` 的 `fs.realpathSync(x)` 改为与已算出的 `realDir` 平行数组比对（不再二次 realpath）。

对应：`../spec.md`；来源 [2026-12-28 未审模块只读审计](../../../docs/plan/2026-12-28-unaudited-modules-audit.md) §二 A5 / §三 Q3。
落点：`scripts/lib/recall.mjs` `statusProject`；`scripts/lib/search.mjs` `relatedLayerDeclarations`；相关自测组。

## 验收标准

- [x] `exists()` 后文件消失/不可读时 `status` 不再抛未捕获英文错（`ENOENT` 等），按跳过处理
- [x] `local/harvest` 为同名文件（`ENOTDIR`）时 `kom status` 退出 0、不抛英文错、按无候选处理
- [x] `search` 关联层声明在 `memDir` 不可读 / 关联层目录竞态消失时按既有「坏路径跳过 / 计入 problems」口径处理，不抛英文错
- [x] 新增断言覆盖 `harvest` 同名文件场景；定向组与全量自测通过

## Answer

2026-12-28 完成：

- `scripts/lib/recall.mjs` `statusProject`：全局文件 mtime 循环 `try { mtime = fs.statSync(p).mtime; } catch { continue; }`；harvest 计数 `try { names = fs.readdirSync(abs); } catch { continue; }`（竞态消失 / 同名文件 `ENOTDIR` 按无候选跳过）。
- `scripts/lib/search.mjs` `relatedLayerDeclarations`：`realMem = fs.realpathSync(proj.memDir)` 包 `try`（失败为 `null`，跳过自重复判定）；新增与 `valid` 平行的 `validReal`（入表时同步 push `realDir`），去重改 `!validReal.some(x => samePath(x, realDir))`，不再对已收目录二次 `realpathSync`。
- `scripts/selftests/groups-a.mjs` 组 12 新增 A5 块：把 `local/harvest` 与 `harvest` 换为同名文件后 `kom status` 退出 0 且输出无 `ENOTDIR` / `EISDIR` / `Error:`；关联层去重由 `groups-z` 既有断言（`关联层 1 个`，同一 `legal-memory` 声明两次）覆盖。
- 验证：定向组 12 通过；`npm run check` 227/227；全量 `npm test` 通过。

## Comments

- 2026-12-28：`exists()` 之后的竞态窗口无法在自测里稳定触发 `ENOENT`，改用同口径的确定性触发（目录位置被同名文件占位 → `ENOTDIR`）覆盖 `readdirSync` 分支；`statSync` 分支为同型 `try` 包裹，由组 12 的全局段与组 222 守卫间接覆盖。
