import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { GLOBAL_HOME, isPlaceholderLine, readText, remoteHasCredentials, sanitizeGitRemote, stripComments } from './base.mjs';
import { markerBlock } from './markdown.mjs';
import { lowerPath } from './platform.mjs';
import { parseStackCell } from './stack.mjs';

export { STACK_MAX_TAGS, STACK_TAG_RE, normalizeStackTag, parseStackCell, projectStackInfo, projectStackCell } from './stack.mjs';

// 登记、退册与生命周期读取共用同一行判定；分隔行、表头与 HTML 注释不算数据。
export const isRow = (line) => /^\s*\|/.test(line) && !/^\|[\s:|-]+\|\s*$/.test(line) && !line.includes('<!--');

// 临时目录判据（RC-10）：自测沙箱与系统临时目录都是「只应该活在本次进程里」的路径，
// 不该进长期登记册。两侧都取 realpath 再比——Windows 上 %TEMP% 常带 8.3 短名与 junction，
// 字面前缀比较在真机上会漏判（沙箱路径就是 realpath 之后的形态）。
// 判据放在读侧单点导出：写侧（registry.mjs）与体检（doctor）用的是同一份，不各写一套。
export function isTempPath(p) {
  if (!p) return false;
  const norm = (x) => {
    let real = x;
    try { real = fs.realpathSync(x); } catch { real = path.resolve(x); }
    return real.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  };
  const tmp = norm(os.tmpdir());
  const target = norm(p);
  return target === tmp || target.startsWith(`${tmp}/`);
}

// ---------- 技术栈标签解析已拆到 stack.mjs（与行解析职责分离），这里保留再导出以兼容既有导入 ----------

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
    const cols = Math.max(0, cells.length - 1 - ((cells[cells.length - 1] || '').trim() === '' ? 1 : 0));
    const stackRaw = (cells[7] || '').trim();
    rows.push({
      name, root,
      remote: sanitizeGitRemote(remoteRaw),
      credentialLeak: remoteHasCredentials(remoteRaw),
      mem: (cells[4] || '').trim() || '.keep-memory',
      pitch: (cells[5] || '').trim(),
      activity: (cells[6] || '').trim(),
      stackRaw,
      stack: parseStackCell(stackRaw),
      cols,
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

// 检索面用的登记行：只要块内的行，但每行都带上现场派生的状态。
// status 让 `--all` 能在读失败前就点名「这条路径不存在」，而不是把失败丢给 readText 静默跳过；
// temp 让 doctor / 写侧判据不必各自重算临时目录（RC-10）。
// 既有消费方（search --all / improve / cross）只用 name/root/mem，新增字段是附加，不改语义。
export function registryRows(md) {
  const source = md ?? readText(path.join(GLOBAL_HOME, 'projects.md'));
  return parseRegistry(source).rows.filter(r => r.inside)
    .map(r => ({ ...r, status: statusOf(r), temp: isTempPath(r.root) }));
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

// 当前项目是否已在全局 projects.md 登记（按路径真实值比对，兼容 junction / 大小写差异）。
export function projectRegistered(root, md) {
  if (!root) return false;
  const norm = (p) => {
    let r = String(p || '');
    try { r = fs.realpathSync(r); } catch { r = path.resolve(r); }
    r = r.replace(/\\/g, '/');
    return lowerPath(r);
  };
  const target = norm(root);
  const source = md ?? readText(path.join(GLOBAL_HOME, 'projects.md'));
  return parseRegistry(source).rows.some(r => norm(r.root) === target);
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
