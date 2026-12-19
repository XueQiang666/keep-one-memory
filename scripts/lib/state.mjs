// state.mjs — 落盘状态公共原语（A2）：JSON 对象读写、时间戳消音
// 边界：解析失败按调用方给的 fallback 降级（缓存/消音类状态不该阻塞主流程）；
// 需要读改写的状态用 readJsonStrict——I/O 失败抛出，不把不可读文件当空表覆盖。
import { readForRewrite, readText, writeText } from './io.mjs';

export function parseJsonOr(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

export function readJsonStrict(file, fallback = null) {
  return parseJsonOr(readForRewrite(file), fallback);
}

export function readJsonSafe(file, fallback = null) {
  return parseJsonOr(readText(file), fallback);
}

// 无原型浅拷贝（CR-017）：表键可能是 __proto__，不能借赋值触发原型 setter。
export function plainObject(v) {
  const out = Object.create(null);
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of Object.keys(v)) out[k] = v[k];
  }
  return out;
}

export function writeJsonPretty(file, value) {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function readDismissTimestamp(file) {
  const w = readJsonSafe(file, null);
  return w && typeof w === 'object' && typeof w.ts === 'number' ? w.ts : null;
}

export function writeDismissTimestamp(file, cmd) {
  writeText(file, JSON.stringify({ ts: Date.now(), ...(cmd ? { cmd } : {}) }));
}
