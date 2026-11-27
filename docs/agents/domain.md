# 领域文档

工程技能在探索代码库时如何消费本仓库的领域文档。

## 探索前先阅读这些

- **`.keep-memory/INDEX.md`**：项目定位、技术栈、模块地图与导航。
- **`.keep-memory/glossary.md`**：当前项目术语与别名的权威来源。
- **`.keep-memory/decisions.md`**：当前项目历史决策与取舍依据。
- **`CONTEXT.md`** 位于仓库根目录时，阅读它作为领域模型补充。
- **`CONTEXT-MAP.md`** 位于仓库根目录时，阅读与当前主题相关的每一个上下文。
- **`docs/adr/`**：阅读与即将工作的领域相关的 ADR；多上下文仓库还要检查 `src/<context>/docs/adr/`。

`CONTEXT.md`、`CONTEXT-MAP.md` 与 `docs/adr/` 当前不存在时**静默继续**。不要标记缺失，不要建议预先创建；`/domain-modeling` 技能（通过 `/grill-with-docs` 和 `/improve-codebase-architecture` 到达）会在术语或决策真正被解决时惰性创建它们。

## 布局

本仓库当前采用**单上下文**布局：

```text
/
├── AGENTS.md
├── .keep-memory/          # 现有术语、决策、约定与进度
├── .scratch/
│   ├── <feature>/        # 新 issue、spec 与 tickets
│   └── archive/          # 历史排期与缺陷台账（只读归档）
├── docs/
│   ├── agents/           # Matt Pocock 工程技能配置
│   └── adr/              # 按需创建
├── CONTEXT.md            # 按需创建
└── scripts/
```

如果未来出现真实 monorepo 边界，再升级为根 `CONTEXT-MAP.md` 指向各上下文 `CONTEXT.md` 的多上下文布局；当前不为假设的未来扩展预先建目录。

## 使用术语表的词汇

当你的输出命名一个领域概念（在 issue 标题、重构提案、假设、测试名称中），优先使用 `.keep-memory/glossary.md` 或 `CONTEXT.md` 中定义的术语。不要漂移到术语表明确避免的同义词。

如果你需要的概念还不在术语表中，这是一个信号：要么你在发明项目不使用的语言（重新考虑），要么存在真正的空白（记录下来留给 `/domain-modeling`）。

## 标记 ADR 冲突

如果你的输出与现有 ADR 或 `.keep-memory/decisions.md` 中的有效决策矛盾，明确 surfaced 出来而不是静默覆盖：

> _与现有决策矛盾，但值得重新打开因为……_

历史决策与当前实现冲突时，以当前代码、测试和用户最新明确表述为准，并登记需要修订的决策。
