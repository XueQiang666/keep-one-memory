# 01：语义召回离线评测实验台

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 一个**只进开发仓**的离线评测实验台：复用现有 `bench` 的 JSONL 语料格式、隔离沙箱与评分口径（R@5 / MRR@5 / negFp），在同一语料上对照三类检索信号——现有词面引擎基线、确定性词面增强候选（中文 n-gram / 术语别名 / 同义词表等，不调用模型）、可插拔外部嵌入命令（显式参数提供，stdin 文本 → stdout JSON 向量，默认不存在）。不接入运行时 `search`，不引入 npm 依赖、默认不联网、不写真实记忆层。

对应用户故事：spec 第 1、2、3、4、6、7 条。

落点：新增开发仓脚本/模块（如语义评测台）、`scripts/lib/deliverable.mjs` 的 dev-only 排除清单、既有 `scripts/lib/bench.mjs` 的评分口径复用、新增自测组。

验收标准：

- [x] 实验台对 fixture JSONL 输出与 `bench` 同口径的 R@5 / MRR@5 / negFp；控制跑（`q` 换成 `anchor`）得到 R@5 1.000 / MRR 0.975；
- [x] 缺 `q` / 非负例缺 `expect` 报错带行号；负例占比 <20% 直接失败；不写真实记忆层（沙箱临时目录）；
- [x] 支持 `--embed-cmd` 外部命令协议（stdin → stdout JSON 向量），不提供时零外部进程、零网络；脚本不内置模型或密钥；
- [x] 确定性词面增强候选（至少中文 n-gram 或别名/同义词一档）可在同一实验台开关对照，且不改变默认 `kom search` 行为；
- [x] 新脚本登记到 dev-only 交付排除清单；组 195 边界断言扩展并通过（不出现在 `dist/skill` 与发布导出清单）；
- [x] 新增自测覆盖以上行为；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

2026-12-19 实现完成（未升版本）。

- 新增开发仓脚本 `scripts/semantic-bench.mjs`：复用 `scripts/lib/bench.mjs` 导出的 `parseCorpus` / `prepareBenchSandbox` / `BENCH_TOP_K` / `BENCH_NEG_MIN_SHARE` 与 `searchStrict` / `rankOf`，同一语料与沙箱上输出 `base`（与 `kom bench --from` 同口径）、`ngram`（字符 bigram 覆盖候选，`--enhance none` 可关）、`embed`（`--embed-cmd` stdin 文本 → stdout JSON 向量 + 余弦阈值，不提供时零外部进程/零网络/无模型密钥）；支持 `--control`（正例 `q` 换 `anchor`）、`--json`、`--verbose`；校验错误带行号、负例占比 <20% 失败、结束清理沙箱且不写真实记忆层，不接运行时 `search`。
- `scripts/lib/bench.mjs` 抽出 `prepareBenchSandbox` 供 bench 与实验台共用（稳定同沙箱布局与清理口径）；`scripts/lib/deliverable.mjs` 的 `DEV_ONLY_PREFIXES` 登记 `scripts/semantic-bench.mjs`，组 195 的 `DEV_PATHS` 与泄漏清单同步扩展（构建产物 120 交付物不含该脚本）。
- 自测：新增组 252（`scripts/selftests/groups-bn.mjs`）覆盖 base 与 bench 同口径、ngram 开关、--enhance none、控制跑 paraphrase-28（base R@5 1.000 / MRR@5 0.975）、默认 `kom search` 不受影响、不写真实记忆层、缺 q / 缺 expect 带行号、负例占比失败、`--embed-cmd` 协议调用与非法输出报错。
- 验证：`npm run check` 177/177；定向组 99/100/128/195/252 共 139/0；全量 `npm test` 5255/0（243.0 s，6 worker）；`kom build` + `build --check` 通过（120 交付物 · v0.1.2 · `aa08f9221870`）。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
