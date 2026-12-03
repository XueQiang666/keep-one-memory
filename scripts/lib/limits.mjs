// limits.mjs — 读侧开场注入上限（prefs 是写侧模块，读侧预算不该寄居在那里）
// 数值单点在 config.defaults.json（M5）：这里只做 KB → 字节换算，不存默认值。
// 零依赖，Node 18+。

import { cfgInt } from './config.mjs';

// 近 1 日志注入上限：结论多在文末分区，头部是过程流水
export function loadBudgetBytes(proj) {
  return cfgInt(proj, 'budget.loadKB') * 1024;
}
export function logInjectCapBytes(proj) {
  return cfgInt(proj, 'budget.logInjectKB') * 1024;
}
// 「下一步」开场上限：新条目在顶部，底部旧账按需 search/tidy 收口
export function nextInjectCap(proj) {
  return cfgInt(proj, 'budget.nextInjectItems');
}
