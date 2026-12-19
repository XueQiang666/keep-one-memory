# 09：召回质量外部可复现说明

Status: resolved
Type: task
Blocked by: 无
优先级：P2

**要构建什么：** 在既有质量文档与 README（中英）补一段「外部可复现验证」说明：如何克隆开发仓、用 `bench-convert` 把自有语料转成 JSONL、跑 `bench --from` 读 R@5 / MRR@5 / negFp；写清 `bench` 不随安装包、paraphrase-28 是种子集、R@5 0/20 只表示语义缺口不单独构成向量立项依据。不建公开 benchmark、不承诺持续维护、不改变 bench 的 dev-only 策略。

对应用户故事：spec 第 25、26、27 条。

落点：`docs/quality/README.md`、`README.md`、`README.en.md`（必要时 `references/command-reference.md` 指向说明）、自测组（文档关键字/链接守卫，如适用）。

验收标准：

- [x] 文档给出完整可照做的复现步骤：克隆开发仓 → `scripts/bench-convert.mjs` 转自有语料 → `kom bench --from ...` 读分数；
- [x] 写明 `bench` 不随安装包、paraphrase-28 是种子集、paraphrase-28 R@5 0/20 的解读与「不单独解冻」口径；
- [x] 中英 README 同步；不承诺维护公开 benchmark、不改 bench 随包策略、不新增命令；
- [x] 文档阈值/链接守卫不回归；`CHANGELOG.md` `[未发布]` 记账；不升版本。

## Answer

2026-12-19 实现完成（未升版本）。

- `docs/quality/README.md` 新增「外部可复现验证（自有语料）」：克隆开发仓 → `bench-convert.mjs` 转 JSONL → `kom bench --from` 读 R@5 / MRR@5 / negFp 的可照做步骤，并写清 `bench` 不随安装包、paraphrase-28 是种子集（20 正 / 8 负）、R@5 0/20 只表示语义缺口不单独构成向量立项依据、seed-300 自证语料与控制跑口径、不承诺公开 benchmark。
- `README.md` / `README.en.md` 同步「外部可复现验证 / External reproducibility」短节并链接 `docs/quality/README.md`；未改 bench 随包策略、未新增命令。
- 自测：组 251 校验 docs/quality 与中英 README 关键字与链接；验证 `npm run check` 175/175、全量 `npm test` 通过。

## Comments

- 2026-12-19：由 `/to-tickets` 从 `../spec.md` 拆出。
