// date.mjs — 日期与本地时间戳工具（A8 叶模块）
// base.mjs 再导出保持既有 import 路径不变；DAY_MS 单点在 runtime.mjs。

import { DAY_MS } from './runtime.mjs';

export function pad2(n) { return String(n).padStart(2, '0'); }
export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function nowTime(d = new Date()) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
// 本地时间戳（秒级、无时区后缀、可按字典序排序）：信号账本用。
// 有意不用 toISOString()——它按 UTC 截日，东八区凌晨会把「今天」记成昨天。
export function nowStamp(d = new Date()) {
  return `${todayStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
export function daysBetween(a, b) {
  const days = Math.round((new Date(b) - new Date(a)) / DAY_MS);
  return Number.isFinite(days) ? days : -1;
}
