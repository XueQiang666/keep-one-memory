import fs from 'node:fs';
import path from 'node:path';

import { GLOBAL_HOME, isPlaceholderLine, readText, remoteHasCredentials, sanitizeGitRemote, stripComments } from './base.mjs';
import { markerBlock } from './markdown.mjs';

// 登记、退册与生命周期读取共用同一行判定；分隔行、表头与 HTML 注释不算数据。
export const isRow = (line) => /^\s*\|/.test(line) && !/^\|[\s:|-]+\|\s*$/.test(line) && !line.includes('<!--');

function parseRegistry(md) {
  const lines = String(md || '').split(/\r?\n/);
  const block = markerBlock(lines, 'keep-one-memory:projects:start', 'keep-one-memory:projects:end');
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isRow(lines[i])) continue;
    const cells = lines[i].split('|');
    const name = (cells[1] || '').trim();
    const root = (cells[2] || '').trim();
    if (!name || !root || name === '项目') continue;
    const remoteRaw = (cells[3] || '').trim();
    rows.push({
      name, root,
      remote: sanitizeGitRemote(remoteRaw),
      credentialLeak: remoteHasCredentials(remoteRaw),
      mem: (cells[4] || '').trim() || '.keep-memory',
      pitch: (cells[5] || '').trim(),
      activity: (cells[6] || '').trim(),
      line: i + 1,
      inside: !!block && i > block.start && i < block.end,
    });
  }
  return { lines, block, rows };
}

function statusOf(row) {
  if (row.pitch.includes('[已归档]')) return 'archived';
  try { if (!fs.statSync(row.root).isDirectory()) return 'missing'; }
  catch { return 'missing'; }
  try { if (fs.statSync(path.join(row.root, row.mem, 'INDEX.md')).isFile()) return 'active'; }
  catch { /* 路径存在但登记的记忆层未初始化 */ }
  return 'uninitialized';
}

export function registryRows(md) {
  const source = md ?? readText(path.join(GLOBAL_HOME, 'projects.md'));
  return parseRegistry(source).rows.filter(r => r.inside);
}

export function inspectRegistry(md) {
  const source = md ?? readText(path.join(GLOBAL_HOME, 'projects.md'));
  const parsed = parseRegistry(source);
  const rows = parsed.rows.map(row => ({ ...row, status: statusOf(row) }));
  const count = status => rows.filter(r => r.status === status).length;
  return {
    rows,
    total: rows.length,
    active: count('active'),
    uninitialized: count('uninitialized'),
    missing: count('missing'),
    archived: count('archived'),
    outside: rows.filter(r => !r.inside).length,
    hasBlock: !!parsed.block,
  };
}

export function projectPitch(memDir) {
  const idx = stripComments(readText(path.join(memDir, 'INDEX.md')) || '');
  const sec = idx.match(/##\s*一句话定位([\s\S]*?)(?=\n##\s|$)/);
  if (!sec) return '';
  const firstPitchLine = sec[1].split(/\r?\n/).map(l => l.trim()).filter(l => l && !isPlaceholderLine(l))[0];
  return firstPitchLine ? (firstPitchLine.length > 40 ? `${firstPitchLine.slice(0, 40)}…` : firstPitchLine) : '';
}

export function sanitizeProjectsRegistry(md) {
  const lines = String(md || '').split(/\r?\n/);
  return lines.map((line) => {
    if (!isRow(line)) return line;
    const cells = line.split('|');
    if ((cells[1] || '').trim() === '项目') return line;
    cells[3] = ` ${sanitizeGitRemote((cells[3] || '').trim())} `;
    return cells.join('|');
  }).join('\n');
}
