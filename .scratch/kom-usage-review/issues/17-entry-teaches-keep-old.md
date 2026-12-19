# 17：技能入口与指针块补回 --keep-old

Status: resolved
Type: task
Blocked by: 无
优先级：P1

**要构建什么：** 卡 02 的验收项「技能入口（中英）同步新默认」被卡 07 的入口瘦身抵消：`SKILL.md` / `SKILL.en.md` / `README*` 和全局指针块都不再提 `--keep-old`。新默认下，半途换焦点而旧任务没做完，旧任务会离开接力棒且事后无法补开关。把这句话补回 always-on 的几个面，并加守卫防止再次被删。

来源：2026-12-19 复查结论「需要处理」第 2 条；用户拍板「加上之前的 1、2、3」。

- [x] `SKILL.md` / `SKILL.en.md` / `README.md` / `README.en.md` 与全局指针块都提到 `--keep-old`（旧焦点没做完时留在「下一步」）；
- [x] 两份技能入口仍 ≤8KB；
- [x] 自测守卫：入口（中英）、README 与指针块再丢掉 `--keep-old` 即红；
- [x] `kom wire` 重跑后指针块含新句，幂等；
- [x] CHANGELOG（「修复」）；不升版本。

## Answer

2026-12-19 完成。

- `SKILL.md`：进度句补「旧焦点没做完加 `--keep-old` 留在「下一步」」，写前对账句同步卡 24 的范围；`SKILL.en.md` 同步，并在两处无损压缩腾出空间（去掉一个副词、压缩脚本节引语）。入口体积 8163B / 8184B（上限 8192B）。
- `README.md` / `README.en.md`：命令表的 `focus` 行与写前对账段同步。
- 全局指针块（`scripts/lib/wire.mjs`）：`focus` 句补「旧焦点没做完加 `--keep-old` 留在「下一步」」。指针块改了生成器，宿主指令文件要在 `kom setup` / `kom wire --rewrite` 后才更新。
- 新增组 239：四个文件 + 指针块含 `--keep-old`，入口体积，`wire` 幂等。
- 验证：`npm run check` 与全量 `npm test` 结果见 CHANGELOG「[未发布]」同名条目。

## Comments

- 2026-12-19：由复查结论追加。这是批次内互相抵消：后一张卡的瘦身删掉了前一张卡写进入口的句子，各卡单独验收都通过了。
- 入口体积余量只剩 8 字节（英文版），下次再往入口加句子必须先在别处省字。
