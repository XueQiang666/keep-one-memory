// capture.mjs — 收尾兜底的机械层（D-19 的第二层）
// 只落「今天动过什么」的证据，不判断该写什么、不生成日志内容：
//   files   今日未提交的共享记忆变更（git status 限定 memDir，排除 local/ 与点文件）
//   commits 今日触及 memDir 的提交（最多 CAPTURE_COMMITS 条）
//   focus / next  当前焦点与未勾选的下一步（补写时的上下文）
// 证据落 local/pending/<date>.json：local/ 不进 MEMVER、不入 git、可整目录删除。
// 同日重跑幂等：firstAt 保留、runs 递增、其余字段刷新。
import fs from 'node:fs';
import path from 'node:path';

import { exists, fail, info, ok, readText, todayStr, writeText } from './base.mjs';
import { gitRun } from './git.mjs';
import { sectionBounds } from './markdown.mjs';
import { PENDING_DIR } from './paths.mjs';
import { requireProject } from './project.mjs';
import { wrapupDismissed } from './wrapup.mjs';

export const CAPTURE_COMMITS = 10;
export const CAPTURE_NEXT_ITEMS = 12;
export const PENDING_STALE_DAYS = 14;

const relOf = (proj) => path.relative(proj.root, proj.memDir).split(path.sep).join('/');
const pendingPath = (proj, day) => path.join(proj.memDir, PENDING_DIR, `${day}.json`);

// 今日未提交变更：git 能答就用 git（避免把 init 当天创建的模板误当「干过活」），
// 非 git 项目退化为 mtime ≥ 今日 0 点。local/ 与点文件不算共享记忆。
function dirtyFiles(proj, todayStart) {
  const rel = relOf(proj);
  if (!rel) return [];
  // keepRaw：porcelain 行首的状态码带前导空格，trim 会把路径切错位（git.mjs 的既有约定）
  const out = gitRun(proj.root, ['status', '--porcelain', '--', rel], true);
  const rows = [];
  if (out != null) {
    for (const line of out.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const raw = line.slice(3).trim().split(' -> ').pop();
      if (!raw) continue;
      const abs = path.resolve(proj.root, raw);
      const inner = path.relative(proj.memDir, abs).split(path.sep).join('/');
      if (!inner || inner.startsWith('..') || inner === PENDING_DIR || inner.startsWith(`${PENDING_DIR}/`)) continue;
      if (inner.split('/').some(seg => seg.startsWith('.'))) continue;
      try {
        const st = fs.statSync(abs);
        if (!st.isFile()) continue;
        rows.push({ path: inner, mtime: Math.round(st.mtimeMs) });
      } catch { /* 删除态条目没有文件可记，忽略 */ }
    }
    return rows;
  }
  // 非 git：按 mtime 兜底（会把 init 当天创建的模板算进来，属可接受噪声）
  const walk = (dir, relDir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const inner = relDir ? `${relDir}/${e.name}` : e.name;
      if (inner === PENDING_DIR || inner.startsWith(`${PENDING_DIR}/`)) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { walk(abs, inner); continue; }
      if (!e.isFile()) continue;
      const st = fs.statSync(abs);
      if (st.mtimeMs >= todayStart) rows.push({ path: inner, mtime: Math.round(st.mtimeMs) });
    }
  };
  walk(proj.memDir, '');
  return rows;
}

function todayCommits(proj, day) {
  const rel = relOf(proj);
  if (!rel) return [];
  const out = gitRun(proj.root, ['log', '--since', `${day} 00:00:00`, '--pretty=%h %s', '-n', String(CAPTURE_COMMITS), '--', rel]);
  if (!out) return [];
  return out.split(/\r?\n/).filter(Boolean).map(l => {
    const i = l.indexOf(' ');
    return i === -1 ? { h: l, subject: '' } : { h: l.slice(0, i), subject: l.slice(i + 1) };
  });
}

// 分区取行：边界判定单点在 markdown.mjs（各模块只传标题正则）
function sectionLines(md, re) {
  const lines = String(md || '').split(/\r?\n/);
  const sec = sectionBounds(lines, re);
  return sec ? lines.slice(sec.start, sec.end) : [];
}

function currentFocus(md) {
  const line = sectionLines(md, /^##\s*当前焦点/).map(l => l.trim()).find(l => /^-\s*\[\s?\]/.test(l));
  if (!line) return '';
  return line.replace(/^-\s*\[\s?\]\s*/, '').trim();
}

function nextItems(md) {
  return sectionLines(md, /^##\s*下一步/)
    .map(l => l.trim())
    .filter(l => /^(?:-\s*(?:\[[ xX]\]\s*)?|\d+\.\s*)\S/.test(l))
    .slice(0, CAPTURE_NEXT_ITEMS);
}

function validDay(day) {
  const d = new Date(`${day}T00:00:00`);
  return !Number.isNaN(d.getTime()) && todayStr(d) === day;
}

function stalePending(proj, today) {
  const dir = path.join(proj.memDir, PENDING_DIR);
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); } catch { return 0; }
  const cutoff = new Date(`${today}T00:00:00`).getTime() - PENDING_STALE_DAYS * 86400000;
  return files.filter(f => new Date(`${f.slice(0, 10)}T00:00:00`).getTime() < cutoff).length;
}

export function cmdCapture(args) {
  const proj = requireProject();
  const dayArg = (args.positional[0] || '').trim();
  if (dayArg && !validDay(dayArg)) fail(`capture 需要 YYYY-MM-DD 日期（收到：${dayArg}）`);
  if (dayArg && !args.flags.drop) fail('capture 只采集今天；指定日期只用于 --drop <日期>');
  const day = dayArg || todayStr();
  const target = pendingPath(proj, day);
  const relTarget = path.join(relOf(proj), PENDING_DIR, `${day}.json`).split(path.sep).join('/');

  if (args.flags.drop) {
    if (!exists(target)) {
      info(`无待补证据：${relTarget} 不存在`);
      return;
    }
    fs.rmSync(target, { force: true });
    ok(`已清理待补证据：${relTarget}`);
    return;
  }

  const now = Date.now();
  const todayStart = new Date(`${day}T00:00:00`).getTime();
  const files = dirtyFiles(proj, todayStart);
  const commits = todayCommits(proj, day);
  if (!files.length && !commits.length) {
    info('无可落证据：今天没有共享记忆写入，也没有今日提交');
    return;
  }

  const md = readText(path.join(proj.memDir, 'open-loops.md')) || '';
  const prev = (() => { try { return JSON.parse(readText(target) || 'null'); } catch { return null; } })();
  const logExists = exists(path.join(proj.memDir, 'log', `${day}.md`));
  const payload = {
    date: day,
    firstAt: prev && typeof prev.firstAt === 'number' ? prev.firstAt : now,
    lastAt: now,
    runs: (prev && Number.isFinite(prev.runs) ? prev.runs : 0) + 1,
    files,
    commits,
    focus: currentFocus(md),
    next: nextItems(md),
    logExists,
  };
  writeText(target, `${JSON.stringify(payload, null, 2)}\n`);
  ok(`已落证据 ${files.length + commits.length} 项 → ${relTarget}`);
  if (!logExists) info('补写：kom log "<摘要>" --focus "<下一步>"；不补则 kom capture --drop');
  const stale = stalePending(proj, todayStr());
  if (stale) info(`另有 ${stale} 份超过 ${PENDING_STALE_DAYS} 天的待补证据未处理（不自动删除）`);
}

// recall 用的一行提示：有今日待补证据、没有今日日志、且不在消音期才出现。
// 只提示，不代写——补什么由写者判断，capture 只负责「别忘了」。
export function pendingNote(proj) {
  if (!proj) return null;
  if (wrapupDismissed(proj)) return null;
  const day = todayStr();
  if (!exists(pendingPath(proj, day))) return null;
  if (exists(path.join(proj.memDir, 'log', `${day}.md`))) return null;
  return `待补证据：${PENDING_DIR}/${day}.json 记着今天动过的痕迹，但还没有今日日志——kom log "<摘要>" --focus "<下一步>"；不补则 kom capture --drop`;
}
