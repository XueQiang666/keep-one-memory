import fs from 'node:fs';

import { readForRewrite, readText, writeText } from './base.mjs';

export function readJsonlLines(file) {
  const raw = readForRewrite(file);
  return raw ? raw.split(/\r?\n/).filter(line => line.trim()) : [];
}

// 写失败打标：旁证账本层据此把「真实写失败」与「读坏／跳过」分开——
// 只有前者留 stderr（O-09），后者保持静默（如 B10 的账本路径被目录占位）。
function markLedgerWrite(e) {
  if (e && typeof e === 'object') e.komLedgerWrite = true;
  return e;
}

export function writeJsonlLines(file, lines) {
  try {
    writeText(file, lines.length ? `${lines.join('\n')}\n` : '');
  } catch (e) {
    throw markLedgerWrite(e);
  }
}

export function updateJsonl(file, update) {
  const prev = readForRewrite(file) || '';
  const next = update(prev);
  try {
    writeText(file, next);
  } catch (e) {
    throw markLedgerWrite(e);
  }
  return next;
}

export function appendJsonl(file, rows) {
  const values = Array.isArray(rows) ? rows : [rows];
  return updateJsonl(file, prev => {
    if (!values.length) return prev;
    const eol = prev.includes('\r\n') ? '\r\n' : '\n';
    const base = prev && !prev.endsWith('\n') ? `${prev}${eol}` : prev;
    return `${base}${values.map(row => JSON.stringify(row)).join(eol)}${eol}`;
  });
}

// JSONL 统一以 LF 分隔、末尾带换行；字节预算与裁剪用同一份口径。
export function jsonlByteSize(lines) {
  return Buffer.byteLength(lines.length ? `${lines.join('\n')}\n` : '', 'utf8');
}

// 超字节预算时从最旧行起丢弃，至少保留 keep 行（默认 1 行：最新记录永不被静默删光）。
export function trimJsonlLinesByBytes(lines, maxBytes, { keep = 1 } = {}) {
  const out = [...lines];
  while (out.length > keep && jsonlByteSize(out) > maxBytes) out.shift();
  return out;
}

// 保留最近 maxCount 行；maxCount <= 0 返回空数组。
export function trimJsonlLinesByCount(lines, maxCount) {
  const n = Math.max(0, Math.floor(Number(maxCount) || 0));
  return n > 0 ? lines.slice(-n) : [];
}

// 按分组键保留最近 keep 组（整组不切开）：坏行/非对象行丢弃，组内行序不变。
export function trimJsonlLineGroups(lines, groupOf, keep) {
  const order = [];
  const groups = new Map();
  for (const line of lines) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (!row || typeof row !== 'object') continue;
    const id = groupOf(row);
    if (!groups.has(id)) { groups.set(id, []); order.push(id); }
    groups.get(id).push(line);
  }
  const n = Math.max(0, Math.floor(Number(keep) || 0));
  return n > 0 ? order.slice(-n).flatMap(id => groups.get(id)) : [];
}

// 去重追加：命中 sameLine 时不写盘（返回 false），否则追加一行并返回 true。
// 调用方负责持锁（observeLedgerWrite / withBestEffortLock），与 appendJsonl 同一约定。
export function appendJsonlUnique(file, row, sameLine = (line, nextLine) => line.trim() === nextLine.trim()) {
  const nextLine = JSON.stringify(row);
  if (readJsonlLines(file).some(line => sameLine(line, nextLine))) return false;
  appendJsonl(file, row);
  return true;
}

export function parseJsonl(raw, valid = () => true) {
  const rows = [];
  let badLines = 0;
  for (const line of String(raw || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (valid(row)) rows.push(row);
      else badLines++;
    } catch { badLines++; }
  }
  return { rows, badLines };
}

export function readJsonl(file, { valid = () => true } = {}) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) {
    if (e?.code === 'ENOENT') return { rows: [], badLines: 0, readFailures: 0 };
    return { rows: [], badLines: 0, readFailures: 1 };
  }
  return { ...parseJsonl(raw, valid), readFailures: 0 };
}
