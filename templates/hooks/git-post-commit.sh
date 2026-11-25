#!/bin/sh
# keep-one-memory · git post-commit 钩子
# 作用：每次提交后把「今天动过什么」落成待补证据（只写 .keep-memory/local/pending/，
#       不入 git、不进 MEMVER、不生成日志内容）。
# 安装（在目标仓库根执行）：
#   cp <skill目录>/templates/hooks/git-post-commit.sh .git/hooks/post-commit
#   chmod +x .git/hooks/post-commit
# 卸载：删除 .git/hooks/post-commit 即可。
# 已有 post-commit 钩子时不要覆盖，把下面一行追加进去。

if ! command -v node >/dev/null 2>&1; then
  echo "keep-one-memory: 未找到 node，跳过 capture" >&2
  exit 0
fi
if ! node "<skill目录>/scripts/kom.mjs" capture >/dev/null; then
  echo "keep-one-memory: capture 失败，请手动运行 kom capture 检查" >&2
fi
exit 0
