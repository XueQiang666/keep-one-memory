# HM-03 可复用经验条目层

Status: resolved
Type: task
Blocked by: 无

- 来源：Hy-Memory Working 双层记忆——每会话固定 1 条 `WorkingFact`（做了什么），外加 0–N 条 `Experience`（必须过价值阈值），字段为 `task / search_keys / solution / boundary_envs / confidence`，事实与经验双向链接。
- 优先级：P2
- 预估：1 天
- 落点：项目记忆层的“经验”分区 + `scripts/lib/search.mjs` 索引 + `reflect` 候选提示

## 现状与证据

- 踩坑与方法散落在日志叙事里（如“锁门闩 sentinel 刷新目录 mtime”），只能靠人读或关键词碰运气。
- `kom search` 实现于 [scripts/lib/search.mjs:493](file:///D:/workspace/keep-one-memory/scripts/lib/search.mjs#L493)，命令行派发 [scripts/kom.mjs:170](file:///D:/workspace/keep-one-memory/scripts/kom.mjs#L170)。
- reflect 已有候选归纳能力（boot 摘要：候选 13，含“缺词 12”），但输出的是“记忆条目该不该改”，不是“经验该不该沉淀”。
- 项目层文件清单固定为 INDEX / glossary / decisions / conventions / open-loops / log（`.keep-memory/README` 与 doctor 口径），新增顶层文件成本高；`conventions.md` 目前只有标题、无分区，是成本最低的挂载点。

## 目标

让“下次遇到同类任务”能被精确检索到，而不是让 AI 重读整本日志。

1. 经验条目有固定、可机器计数的最小结构。
2. `kom search` 能命中经验条目并标注来源类型。
3. `kom reflect` 能把重复出现的日志模式列为“待沉淀经验”候选（只提示，不自动写）。

## 方案要点

- 格式（在 `conventions.md` 新增 `## 经验 / 反模式` 分区；若开工时确认 search 解析不支持分区，再改独立 `experiences.md` 并同步 INDEX/doctor 口径）：

```markdown
### 锁门闩写入会刷新目录 mtime
- 适用：修改 lock.mjs 后自测 ENOENT/ENOTEMPTY 偶发
- 做法：新鲜门闩不钉 sentinel；接管前先核持有者
- 边界：仅 Windows NTFS；POSIX 不复现
- 置信度：高 · 验证于 2026-11-26
```

- 四字段保持最小集：适用（search_keys）/ 做法（solution）/ 边界（boundary_envs）/ 置信度 + 验证日期。不引入 confidence 数值，用“高 / 中 / 低 + 日期”可读可数。
- search：索引该分区；结果里把来源标为“经验”而非普通条目。
- reflect：对同一文件/同一错误码在近 N 条日志中重复出现且尚无经验条目时，输出候选（计数 + 证据行），不自动写入。
- 注入：经验分区默认不进 boot（避免占用预算），只在 search 时命中。

## 验收标准

- `kom search <关键词>` 能命中经验条目，且结果中可区分“经验”与普通条目。
- reflect 输出的“待沉淀”候选带可复算计数（候选数 = 证据行去重后的模式数），并附证据行。
- 至少 3 条经验从本仓真实历史回填（logging 里可追溯到出处），人工确认。
- boot 注入体积不因经验分区增加（对比改造前后注入载荷字节数）。
- 新增分区不影响 doctor 对记忆层文件的检查与 MEMVER 指纹。

## 风险与边界

- 格式过度设计：先四字段，别加标签体系。
- 经验腐烂：置信度必须带验证日期；跨季度未复核的条目在 reflect 中提示降级或复核，不自动删。
- 不作为“知识库”扩张：只收“可复用的做法/反模式”，术语仍归 glossary，决定仍归 decisions。

## Comments

- 2026-12-03：落卡，未开工。
- 2026-12-03：开工并完成，v0.0.115。见 Answer。

## Answer

2026-12-03 实现完成（v0.0.115，未提交）。落地口径：

- 挂载点：`conventions.md` 新增 `## 经验 / 反模式` 分区（模板同步加四段式样例）。开工时确认 search 解析支持分区（`searchUnits` 按标题链切分），不需要独立 `experiences.md`，doctor 文件集与 MEMVER 口径零改动。
- 条目格式：`### 标题` + 适用 / 做法 / 边界 / 置信度·验证日期四段；置信度用高/中/低 + 日期，不引数值。
- search：命中经验分区条目时状态行标「· 经验」（`search.mjs` 按 `conventions.md` + 标题含「经验」判定）。
- reflect：新增「待沉淀经验候选」——扫近 `reflect.expCandidateDays`（30）天日志「结论 / 踩坑」，反引号标识符 / 裸错误码在 ≥ `reflect.expMinDays`（2）个不同日期重复、经验分区未收录 → 候选（cap 10，带天数与证据行）；扫描量行新增 `待沉淀经验 N 日报/M 条结论`。只报告，不自动写。
- 收录判定：收集**全部**同名经验分区合并后再做包含判定——实现首轮只取第一个分区，遇到「模板样例分区 + 手工追加分区」并存时漏判（组 197 首轮红），已改为遍历全部匹配段。
- boot：经验分区不进注入面（模板与用法都不在必读集读取路径），组 197 断言 boot 输出不含经验正文。

回填：本仓 `.keep-memory/conventions.md` 已回填 3 条真实经验（发布仓重导出删 .git / action SHA 形似不等于真实 / 同名分区只取首个会漏判），均带出处与验证日期，owner 可复核。

验证：

- check 133/133；组 78 参数数 49；新增组 197 全部通过。
- 全量并行 4085/0（197.1s）。
- 真实项目 `kom search "action SHA" --scope all` 命中并显示「· 经验」。
