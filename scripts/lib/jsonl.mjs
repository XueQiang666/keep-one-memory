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
