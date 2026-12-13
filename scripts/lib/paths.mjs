// paths.mjs — 归档文件名/目录常量（读侧 search、写侧 tidy 与 recall 共用，避免按模块反向依赖）
// 零依赖（只用 node 内置），Node 18+。

import path from 'node:path';

// 导航文件（索引/目录）：**可检索、可注入，但不构成知识条目**（RC-05）。
// 它的标题天然由高频词组成（索引、目录、记忆…），titleHits 给它加分等于「越像目录越相关」——
// 实测 `search 记忆` 的前 5 名曾全被 INDEX.md 占满，知识条目落到 rank 38 之后。
// 判据在这里单点导出：检索侧（navRank / titleHits）与注入侧（recall 的 mode:'nav'）同一份定义。
export const NAV_FILES = ['INDEX.md'];
export const isNavFile = (name) => NAV_FILES.includes(path.basename(String(name || '')));

export const ARCHIVE_FILE = 'open-loops-archive.md';
export const DECISIONS_ARCHIVE_FILE = 'decisions-archive.md';
export const LOG_ARCHIVE_DIR = 'archive';
// 团队归属声明（可选文件）：只在报告与体检时按需读，不进开场加载、不进检索面
export const OWNERS_FILE = 'owners.md';
// 收尾证据（capture）：local/ 下的个人层，不进 MEMVER、不入 git
export const PENDING_DIR = 'local/pending';
// 会话级散场记录（RT-2）：按日分目录、按会话一文件，替代同日单槽覆盖
export const PENDING_SESSIONS_SUBDIR = 'sessions';
