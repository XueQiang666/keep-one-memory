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
// 本地日历日加减（入参/返回 YYYY-MM-DD）：按年月日字段平移，不按 24h 毫秒倍乘——跨 DST 时区不偏一天。
// 取中午 12 点，避开极少数时区夏令时切换落在午夜附近的边界。
export function addLocalDays(day, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? ''));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const base = new Date(y, mo - 1, d, 12);
  // 严格日历校验：2026-02-30 / 2026-13-01 这类形状合法但日期不存在的输入返回 null
  if (base.getFullYear() !== y || base.getMonth() !== mo - 1 || base.getDate() !== d) return null;
  return todayStr(new Date(y, mo - 1, d + Number(n || 0), 12));
}
// 以 base（默认现在）的本地日历日为基准往前 n 天（n<0 则往后）。
export function daysAgoLocal(n, base = new Date()) {
  return todayStr(new Date(base.getFullYear(), base.getMonth(), base.getDate() - Number(n || 0), 12));
}
