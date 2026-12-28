# 命令参考：批次与发布

## 批次与发布

| 命令 | 说明 |
|---|---|
| `batch <new\|add\|start\|done\|residue\|adopt\|list\|close> …` | 批次执行：一次一卡在途，done 自动推水位；close 后焦点自动接「下一步」首条未勾事项（跳过占位/引导行，无条目才用占位句）并回显来源；clone 后在途批次自动认领 / adopt；卡号只能是非空、无空白的单个 token（CLI 与内部写入同规则）；start / done / close 在接力棒缺失或缺「## 当前焦点」分区时退出 1，避免批次状态推进而水位不变；机制与收尾纪律见 [batch-mode.md](batch-mode.md) |
| `batch new <名称> [--doc <权威文档>] [--force] [--if-ver <指纹>]` | 新建批次；名称与 `--doc` 单行化（换行不会注入额外行）；`--doc` 记权威文档（drift 可省略参数）；同名归档批次 `--force` 覆盖重建 |
| `batch adopt <文件名.md>` | 只接受 `batches/` 下的裸文件名（拒绝 `../`、绝对路径与非 `.md`）；手改的非法 `.current` 会被忽略并在写模式下清除 |
| `batch start <卡号> [--if-ver <指纹>]` | 开始一张卡并写入焦点执行态；该卡已在途（上次 start 中断在写卡与写焦点之间）时不再报「一次一卡」，只重推焦点水位、不改卡态——崩溃恢复直接重跑原命令（AF-2） |
| `batch done <卡号> [--ver <版本>] [--residue "<残留>"] [--if-ver <指纹>]` | 完成在途卡并推进焦点水位；`--ver` 记版本、`--residue` 记闭环残留；写入失败严格回滚批次卡、接力棒与相关机械状态，原命令可直接重试 |
| `batch residue <卡号> "<说明>" [--clear] [--if-ver <指纹>]` | 记 / 清闭环残留；`--clear` 清除该卡残留行 |
| `release <版本号> [--doc <权威文档>]` | 发布批次：changelog / regression / tag / writeback 四张标准卡，自上一 tag 预填变更区；版本号单行化 |
| `drift [<文档>] [--anchors]` | 卡片勾选态 vs git 提交对账，揪「已落地未回写」半空卡。`--anchors` 改为检查 `decisions.md` 的决策锚点：代码/配置类决策（正文出现 `*.mjs/js/json/yaml/yml/ps1/sh/bat/cmd` 路径）缺锚点、锚点路径失效、锚点文件在条目日期后被提交改过（一次 `git log` 批量取历史，不逐条 spawn）；只提示、不改写，热文件频繁报警由人判断；有失效或后续修改时退出码 2；`drift.skip` 含 `anchors` 可整体关闭 |
