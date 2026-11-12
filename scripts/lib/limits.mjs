// limits.mjs — 读侧开场注入上限（prefs 是写侧模块，读侧预算不该寄居在那里）
// 零依赖，Node 18+。

// 近 1 日志注入上限：结论多在文末分区，头部是过程流水
export const LOG_INJECT_CAP_BYTES = 8 * 1024;
// 「下一步」开场上限：新条目在顶部，底部旧账按需 search/tidy 收口
export const NEXT_INJECT_CAP = 12;
