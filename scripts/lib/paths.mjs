// paths.mjs — 归档文件名/目录常量（读侧 search、写侧 tidy 与 recall 共用，避免按模块反向依赖）
// 零依赖，Node 18+。

export const ARCHIVE_FILE = 'open-loops-archive.md';
export const DECISIONS_ARCHIVE_FILE = 'decisions-archive.md';
export const LOG_ARCHIVE_DIR = 'archive';
// 团队归属声明（可选文件）：只在报告与体检时按需读，不进开场加载、不进检索面
export const OWNERS_FILE = 'owners.md';
// 收尾证据（capture）：local/ 下的个人层，不进 MEMVER、不入 git
export const PENDING_DIR = 'local/pending';
// 会话级散场记录（RT-2）：按日分目录、按会话一文件，替代同日单槽覆盖
export const PENDING_SESSIONS_SUBDIR = 'sessions';
