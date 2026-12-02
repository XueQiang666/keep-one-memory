// candidates.mjs — 候选判噪表（跨命令共用）
// 项目层表：缺词候选（本项目 glossary 相关，键 = 词条本身，兼容旧记录）；
// 全局层表：跨项目模式与全局并条候选（候选来自多项目，否决按全局视野记，键 = scope + 内容哈希）。
// 只读写 local/，不入 MEMVER、不入 git；读取走严格边界（读不到不能当空表覆盖）。
import path from 'node:path';
import { createHash } from 'node:crypto';

import { GLOBAL_HOME, readForRewrite, todayStr, writeText } from './base.mjs';

const DISMISS_FILE = 'dismissed.json';

export function projectDismissPath(proj) {
  return path.join(proj.memDir, 'local', 'reflect', DISMISS_FILE);
}

export function globalDismissPath() {
  return path.join(GLOBAL_HOME, 'local', 'reflect', DISMISS_FILE);
}

// 严格读取：I/O 失败抛出（禁止用空记录覆盖历史）；JSON 内容坏按空表处理。
// 返回无原型对象（CR-017）：`__proto__` 等键只能成为自有属性，不触发原型 setter。
function safeTable(v) {
  const out = Object.create(null);
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of Object.keys(v)) out[k] = v[k];
  }
  return out;
}

export function readDismissedAt(p) {
  const raw = readForRewrite(p);
  if (!raw) return Object.create(null);
  try {
    const o = JSON.parse(raw);
    return o && typeof o.terms === 'object' && o.terms ? safeTable(o.terms) : Object.create(null);
  } catch { return Object.create(null); }
}

export function writeDismissedAt(p, terms) {
  writeText(p, `${JSON.stringify({ updated: todayStr(), terms }, null, 2)}\n`);
}

// 稳定候选键：scope + 内容哈希（行号会随编辑漂移，不能进键）
export function candidateKey(scope, text) {
  return `${scope}:${createHash('md5').update(String(text), 'utf8').digest('hex').slice(0, 10)}`;
}

export function isDismissed(terms, key) {
  return !!terms && Object.prototype.hasOwnProperty.call(terms, key);
}

// 键前缀决定落哪张表：cross/dup → 全局表；其余（缺词）→ 项目表
export function isGlobalScopeKey(key) {
  return /^(?:cross|dup):/.test(String(key || ''));
}
