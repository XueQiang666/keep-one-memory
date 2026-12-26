// candidates.mjs — 候选判噪表（跨命令共用）
// 项目层表：缺词候选（键 = 词条本身，兼容旧记录）与拒绝值候选（rej:<kind>:<hash>，有 TTL）；
// 全局层表：跨项目模式与全局并条候选（候选来自多项目，否决按全局视野记，键 = scope + 内容哈希）。
// 只读写 local/，不入 MEMVER、不入 git；读取走严格边界（读不到不能当空表覆盖）。
import path from 'node:path';
import { createHash } from 'node:crypto';

import { GLOBAL_HOME, daysBetween, todayStr } from './base.mjs';
import { plainObject, readJsonStrict, writeJsonPretty } from './state.mjs';

const DISMISS_FILE = 'dismissed.json';
const REJECT_PREFIX = 'rej:';
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function projectDismissPath(proj) {
  return path.join(proj.memDir, 'local', 'reflect', DISMISS_FILE);
}

export function globalDismissPath() {
  return path.join(GLOBAL_HOME, 'local', 'reflect', DISMISS_FILE);
}

// 严格读取：I/O 失败抛出（禁止用空记录覆盖历史）；JSON 内容坏按空表处理。
// 返回无原型对象（CR-017）：`__proto__` 等键只能成为自有属性，不触发原型 setter。
export function readDismissedAt(p) {
  const o = readJsonStrict(p, null);
  return o && typeof o.terms === 'object' && o.terms ? plainObject(o.terms) : Object.create(null);
}

export function writeDismissedAt(p, terms) {
  writeJsonPretty(p, { updated: todayStr(), terms });
}

// 稳定候选键：scope + 内容哈希（行号会随编辑漂移，不能进键）
export function candidateKey(scope, text) {
  return `${scope}:${createHash('md5').update(String(text), 'utf8').digest('hex').slice(0, 10)}`;
}

export function isDismissed(terms, key) {
  return !!terms && Object.prototype.hasOwnProperty.call(terms, key);
}

// 拒绝值候选键（B4b）：rej:<kind>:<hash10>（kind ∈ merge | promote | candidate）。
// identityText 必须是候选的稳定内容身份（不含行号 / 文件名行号）：成员被实质编辑或删减后
// 内容指纹变化 → 生成新键重新评估（预期特性）；上方插空行 / 移动条目不换键。
// 与 candidateKey 同熵级（md5 前 10 位十六进制），纯 ASCII 安全 token。
export function rejectedCandidateKey(kind, identityText) {
  return `${REJECT_PREFIX}${kind}:${createHash('md5').update(String(identityText), 'utf8').digest('hex').slice(0, 10)}`;
}

export function isRejectedKey(key) {
  return String(key || '').startsWith(REJECT_PREFIX);
}

// 严格日历日校验：形状合法但日期不存在（2026-02-30）也算坏日期
export function isRejectedDateValid(date) {
  const s = String(date || '');
  if (!ISO_DAY_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// 拒绝值 TTL 活跃判定：非 rej: 键回落 isDismissed（旧词条与 cross:/dup: 仍是永久抑制）；
// rej: 键要求记录存在、date 是合法 YYYY-MM-DD 且 daysBetween(date, today) <= ttlDays。
// 坏日期（缺失 / 非法字符串 / 不存在的日期）一律视为不抑制（false）——脏数据不能静默永久封死候选；
// 未来日期（daysBetween < 0，时钟回拨或预置）保守视为有效。
// ttlDays 由调用方经 cfgInt(proj, 'reflect.rejectDays') 传入（本模块不写默认字面量）；缺失视为不抑制。
export function isRejectedActive(terms, key, opts = {}) {
  if (!isRejectedKey(key)) return isDismissed(terms, key);
  if (!terms || !Object.prototype.hasOwnProperty.call(terms, key)) return false;
  const v = terms[key];
  if (!v || typeof v !== 'object') return false;
  if (!isRejectedDateValid(v.date)) return false;
  const ttl = Number(opts.ttlDays);
  if (!Number.isFinite(ttl)) return false;
  const today = opts.today || todayStr();
  const days = daysBetween(String(v.date), today);
  if (days < 0) return true;
  return days <= ttl;
}

// 键前缀决定落哪张表：cross/dup → 全局表；其余（缺词 / rej: 拒绝值）→ 项目表
export function isGlobalScopeKey(key) {
  return /^(?:cross|dup):/.test(String(key || ''));
}
