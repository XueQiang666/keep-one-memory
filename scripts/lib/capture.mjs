// capture.mjs — 收尾兜底的机械层（D-19 的第二层）
// 只落「今天动过什么」的证据，不判断该写什么、不生成日志内容：
//   files   今日未提交的共享记忆变更（git status 限定 memDir，排除 local/ 与点文件）
//   commits 今日触及 memDir 的提交（最多 CAPTURE_COMMITS 条）
//   focus / next  当前焦点与未勾选的下一步（补写时的上下文）
// 证据落 local/pending/<date>.json：local/ 不进 MEMVER、不入 git、可整目录删除。
// 同日重跑幂等：firstAt 保留、runs 递增、其余字段刷新。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { exists, hookSessionId, info, ok, readHookInput, readText, todayStr, userError, writeText } from './base.mjs';
import { addLocalDays, daysAgoLocal } from './date.mjs';
import { gitRun } from './git.mjs';
import { SECTION_CURRENT_FOCUS_RE, SECTION_NEXT_RE, firstOpenItem, fenceStates, sectionBounds } from './markdown.mjs';
import { readLastVerInfo } from './memory.mjs';
import { PENDING_DIR, PENDING_SESSIONS_SUBDIR } from './paths.mjs';
import {
  dropDayRecords,
  hasDayRecords,
  judgeDay,
  legacyDays,
  legacyPath,
  readDayRecords,
  readRecord,
  recordPath,
  sessionDays,
  sessionDir,
  slugOf,
  SESSION_WINDOW_DAYS,
  staleDayCount,
  writeRecord,
} from './pending.mjs';
import { requireProject } from './project.mjs';
import { wrapupDismissed } from './wrapup.mjs';

const CAPTURE_COMMITS = 10;
const CAPTURE_NEXT_ITEMS = 12;
const PENDING_STALE_DAYS = 14;

const relOf = (proj) => path.relative(proj.root, proj.memDir).split(path.sep).join('/');

// 今日未提交变更：git 能答就用 git（避免把 init 当天创建的模板误当「干过活」），
// 非 git 项目退化为 mtime ≥ 今日 0 点。local/ 与点文件不算共享记忆。
// 只接受共享记忆层内的相对路径；local/、点目录（含 .keep-memory 自身之外的点段）不算。
function memoryRel(proj, raw) {
  if (!raw) return null;
  const abs = path.resolve(proj.root, raw);
  const inner = path.relative(proj.memDir, abs).split(path.sep).join('/');
  if (!inner || inner.startsWith('..')) return null;
  if (inner === PENDING_DIR || inner.startsWith(`${PENDING_DIR}/`)) return null;
  if (inner.split('/').some(seg => seg.startsWith('.'))) return null;
  return inner;
}

function mtimeOf(abs) {
  try {
    const st = fs.statSync(abs);
    return st.isFile() ? Math.round(st.mtimeMs) : null;
  } catch { return null; }
}

// stat 失败返回 null（供 exists 后取 mtime 的调用收口 TOCTOU，不因文件瞬失而抛）
function mtimeMsOf(abs) {
  try { return fs.statSync(abs).mtimeMs; } catch { return null; }
}

// 非 git walk 的单文件 stat 容错：ENOENT 表示 readdir 后被删，按 git 分支口径留 deleted 证据；
// 其它错误（权限等）跳过该文件，不中断整次采集。
function walkEntry(abs) {
  try {
    const st = fs.statSync(abs);
    return st.isFile() ? { mtime: Math.round(st.mtimeMs) } : null;
  } catch (err) {
    return err?.code === 'ENOENT' ? { deleted: true } : null;
  }
}

function dirtyFiles(proj, todayStart) {
  const rel = relOf(proj);
  if (!rel) return [];
  // keepRaw：porcelain 行首的状态码带前导空格，trim 会把路径切错位（git.mjs 的既有约定）
  const out = gitRun(proj.root, ['status', '--porcelain', '--', rel], true);
  const rows = [];
  if (out != null) {
    for (const line of out.split(/\r?\n/)) {
      if (!line.trim()) continue;
      // 状态码占前两列（X=暂存区，Y=工作区）；删除、重命名、新增不能都靠 stat 猜（CR-014）。
      const code = line.slice(0, 2);
      const rest = line.slice(3).trim();
      if (!rest) continue;
      const renamed = code.includes('R') || code.includes('C');
      const [oldRaw, newRaw] = renamed && rest.includes(' -> ')
        ? rest.split(' -> ')
        : ['', rest];
      const inner = memoryRel(proj, newRaw);
      if (!inner) continue;
      // D：文件已不在工作树，保留「删过」这条证据，不 stat、不因异常丢掉。
      if (code.includes('D')) { rows.push({ path: inner, deleted: true }); continue; }
      const mtime = mtimeOf(path.resolve(proj.root, newRaw));
      if (mtime == null) {
        // 重命名目标在识别时已消失：同样按删除态留证；普通状态仍按旧口径忽略。
        if (renamed) {
          const oldInner = memoryRel(proj, oldRaw);
          rows.push({ path: inner, deleted: true, ...(oldInner ? { renamedFrom: oldInner } : {}) });
        }
        continue;
      }
      const row = { path: inner, mtime };
      if (renamed) {
        const oldInner = memoryRel(proj, oldRaw);
        if (oldInner) row.renamedFrom = oldInner;
      }
      rows.push(row);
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
      const entry = walkEntry(abs);
      if (!entry) continue;
      if (entry.deleted) { rows.push({ path: inner, deleted: true }); continue; }
      if (entry.mtime >= todayStart) rows.push({ path: inner, mtime: entry.mtime });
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

// 本场会话开始后是否产生过共享记忆提交（不问条数明细，只判有无）
function commitsSince(proj, iso) {
  const rel = relOf(proj);
  if (!rel) return 0;
  const out = gitRun(proj.root, ['log', '--since', iso, '--pretty=%h', '-n', '50', '--', rel]);
  return out ? out.split(/\r?\n/).filter(Boolean).length : 0;
}

// 分区取行：边界与围栏判定单点在 markdown.mjs（各模块只传标题正则）
function sectionLines(md, re) {
  const lines = String(md || '').split(/\r?\n/);
  const fenced = fenceStates(lines);
  const sec = sectionBounds(lines, re, fenced);
  return sec ? lines.slice(sec.start, sec.end).filter((_, i) => !fenced[sec.start + i]) : [];
}

function currentFocus(md) {
  return firstOpenItem(String(md || '').split(/\r?\n/), SECTION_CURRENT_FOCUS_RE) || '';
}

function nextItems(md) {
  return sectionLines(md, SECTION_NEXT_RE)
    .map(l => l.trim())
    .filter(l => /^(?:-\s*(?:\[[ xX]\]\s*)?|\d+\.\s*)\S/.test(l))
    .slice(0, CAPTURE_NEXT_ITEMS);
}

function validDay(day) {
  const d = new Date(`${day}T00:00:00`);
  return !Number.isNaN(d.getTime()) && todayStr(d) === day;
}

function stalePending(proj, today) {
  // 新形态按「天目录」算，旧形态按文件算——两代数据都可能在场
  return staleDayCount(proj, today, PENDING_STALE_DAYS) + legacyStaleCount(proj, today);
}

function legacyStaleCount(proj, today) {
  const cutoff = addLocalDays(today, -PENDING_STALE_DAYS);
  return legacyDays(proj).filter(day => day < cutoff).length;
}

export function cmdCapture(args) {
  // --hook：由宿主 SessionEnd 钩子调起。事件 JSON 里的 cwd 才是项目根，
  // 且要算「这一场会话有没有写过日志」——判据是本场开场读时间（lastver.readTs）
  // 与当日日志 mtime 的先后。手工跑 capture 不写这两个字段，避免误报。
  const hookMode = !!args.flags?.hook;
  const hookInput = hookMode ? readHookInput() : null;
  const hookCwd = String(hookInput?.cwd || '');
  const proj = requireProject(hookCwd || undefined);
  const dayArg = (args.positional[0] || '').trim();
  if (dayArg && !validDay(dayArg)) throw userError(`capture 需要 YYYY-MM-DD 日期（收到：${dayArg}）`);
  if (dayArg && !args.flags.drop) throw userError('capture 只采集今天；指定日期只用于 --drop <日期>');
  const day = dayArg || todayStr();
  const target = legacyPath(proj, day);
  const relTarget = path.join(relOf(proj), PENDING_DIR, `${day}.json`).split(path.sep).join('/');

  if (args.flags.drop) {
    // 双读双删：新形态的当日目录 + 旧形态的按日文件，任一存在都算「有待补证据」
    const hadRecords = hasDayRecords(proj, day);
    const hadLegacy = exists(target);
    if (!hadRecords && !hadLegacy) {
      info(`无待补证据：${relTarget} 不存在`);
      return;
    }
    if (hadRecords) dropDayRecords(proj, day);
    if (hadLegacy) fs.rmSync(target, { force: true });
    const where = [hadRecords ? `${PENDING_DIR}/${PENDING_SESSIONS_SUBDIR}/${day}/` : '', hadLegacy ? relTarget : '']
      .filter(Boolean).join(' 与 ');
    ok(`已清理待补证据：${where}`);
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
  const logPath = path.join(proj.memDir, 'log', `${day}.md`);
  const logExists = exists(logPath);
  const hookFields = {};
  // 落盘形态：有 session_id 的散场按会话落一条记录（同日多场互不覆盖）；
  // 无 session_id 的老宿主与手工 capture 仍写旧按日单槽（旧形态只读不迁，见 pending.mjs）。
  let sessionKey = '';
  if (hookMode) {
    // 本场起点：优先按 session_id 配对的开场（多编辑器交错时 bootTs 单槽会被后开场者覆盖）。
    // 配不上就记 null（判 unknown），绝不借 bootTs 冒充本场起点——那是旧实现「不知道却说知道」的根源。
    const lv = readLastVerInfo(proj);
    const session = hookSessionId(hookInput);
    const own = session && lv?.boots ? lv.boots[session] : undefined;
    const bootTs = lv?.bootTs;
    const paired = typeof own === 'number' && own > 0;
    // 有 session_id 但配不上本场开场 → null（判 unknown），绝不借 bootTs 冒充本场起点：
    // 那正是旧实现「不知道却说知道」的根源。无 session_id 的老宿主才退回单槽 bootTs。
    const sessionStart = paired
      ? own
      : (session ? null : (typeof bootTs === 'number' && bootTs > 0 ? bootTs : null));
    if (!session) {
      info('宿主未提供 session_id：按最近一次开场判断（并行会话可能串账；重装钩子后按场配对）');
    } else if (!paired) {
      info(`本场入场记录缺失（${session.slice(0, 8)}…）：本场起点记为未知，不借用其他会话的开场时间`);
    }
    // 本场是否真动过共享记忆：只有动过才值得说「没写日志」。
    // 否则纯问答会话也会因「今日有旧提交」落证据，下一次开场变成常态误报。
    const touched = sessionStart == null
      ? true // 开场读时间未知（老记录/未装 boot）：退回「今日有证据就算」，保守但不会漏
      // git 提交时间只到秒：与开场同秒的旧提交会被 --since 收进来，故起点后移 1 秒
      : files.some(f => (typeof f.mtime === 'number' ? f.mtime >= sessionStart : true))
        || commitsSince(proj, new Date(sessionStart + 1000).toISOString()) > 0;
    if (!touched) {
      info('本场没有共享记忆写入：不落散场证据');
      return;
    }
    const logM = mtimeMsOf(logPath) ?? 0;
    hookFields.sessionStart = sessionStart;
    hookFields.unflushed = !logM || (sessionStart != null && logM < sessionStart);
    // 归属字段：多入口并存时，下一次开场点名与排障都要能回答「谁、哪一场」。
    hookFields.host = os.hostname();
    hookFields.entry = String(args.options?.entry || hookInput?.entry || hookInput?.editor || '').trim() || 'unknown';
    hookFields.session = session || null;
    sessionKey = session;
  } else if (String(args.options?.entry || '').trim()) {
    // 手工 capture 也可标注来源；手动跑不是「一场会话的散场」，不写 session/unflushed。
    hookFields.host = os.hostname();
    hookFields.entry = String(args.options.entry).trim();
  }
  // 同日同场的重跑要保留 firstAt、递增 runs；换场则各自从 0 起算（旧实现让后一场继承前一场的 runs）
  const prev = sessionKey
    ? readRecord(proj, day, sessionKey)
    : (() => { try { return JSON.parse(readText(target) || 'null'); } catch { return null; } })();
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
    ...hookFields,
  };
  if (sessionKey) {
    writeRecord(proj, day, sessionKey, payload);
    const relRecord = path.join(relOf(proj), PENDING_DIR, PENDING_SESSIONS_SUBDIR, day, `${slugOf(sessionKey)}.json`)
      .split(path.sep).join('/');
    ok(`已落证据 ${files.length + commits.length} 项 → ${relRecord}`);
  } else {
    writeText(target, `${JSON.stringify(payload, null, 2)}\n`);
    ok(`已落证据 ${files.length + commits.length} 项 → ${relTarget}`);
  }
  if (!logExists) info('补写：kom log "<摘要>" --focus "<下一步>"；不补则 kom capture --drop');
  const stale = stalePending(proj, todayStr());
  if (stale) info(`另有 ${stale} 份超过 ${PENDING_STALE_DAYS} 天的待补证据未处理（不自动删除）`);
}

// recall 用的一行提示：有今日待补证据、没有今日日志、且不在消音期才出现。
// 只提示，不代写——补什么由写者判断，capture 只负责「别忘了」。
// 双读：先看新形态的会话记录，再回退旧按日文件（旧数据只读不迁）。
export function pendingNote(proj) {
  if (!proj) return null;
  if (wrapupDismissed(proj)) return null;
  const day = todayStr();
  const hasNew = hasDayRecords(proj, day);
  const hasLegacy = exists(legacyPath(proj, day));
  if (!hasNew && !hasLegacy) return null;
  if (exists(path.join(proj.memDir, 'log', `${day}.md`))) return null;
  const where = hasNew ? `${PENDING_DIR}/${PENDING_SESSIONS_SUBDIR}/${day}/` : `${PENDING_DIR}/${day}.json`;
  return `待补证据：${where} 记着今天动过的痕迹，但还没有今日日志——kom log "<摘要>" --focus "<下一步>"；不补则 kom capture --drop`;
}

// SessionEnd 散场取证的消费端：哪一场会话结束时记了「这一场没写日志」，
// 就把话说在下一次开场（boot 与 recall 共用这份渲染）。
// 新形态按「天目录」逐场判（judgeDay），旧形态沿用原判据；两代数据都读，先新后旧。
// 自清条件不变：对应日期的日志 mtime 晚于该场散场时间（lastAt）——补写过就不再念。
// 今日缺日志的场合交给 pendingNote，避免同一件事说两遍。
export function unclosedNote(proj) {
  if (!proj || wrapupDismissed(proj)) return null;
  const today = todayStr();
  const cutoff = daysAgoLocal(SESSION_WINDOW_DAYS);
  const days = [...sessionDays(proj)].filter(day => day >= cutoff).sort().reverse();
  for (const day of days) {
    const logPath = path.join(proj.memDir, 'log', `${day}.md`);
    const logM = mtimeMsOf(logPath) ?? 0;
    // 逐场判：只有判成 unflushed 的场次才值得点名（unknown/ambiguous/flushed 都不念）
    const open = judgeDay(readDayRecords(proj, day), logM).filter(v => v.verdict === 'unflushed');
    if (!open.length) continue;
    if (day === today && !logM) continue;
    const n = open.length;
    const who = n > 1 ? `${n} 场会话` : `一场会话（${String(open[0].record.entry || 'unknown')}）`;
    return `上次会话未收尾：${day} 的${who}散场取证之后没有当日日志——kom log "<摘要>" --focus "<下一步>"；不补则 kom capture --drop ${day}`;
  }
  // 旧形态回退：与改版前完全一致，只读不迁
  for (const day of legacyDays(proj).filter(day => day >= cutoff).sort().reverse()) {
    const p = (() => { try { return JSON.parse(readText(legacyPath(proj, day)) || 'null'); } catch { return null; } })();
    if (!p || p.unflushed !== true) continue;
    const logPath = path.join(proj.memDir, 'log', `${day}.md`);
    const logM = mtimeMsOf(logPath) ?? 0;
    if (logM >= (Number(p.lastAt) || 0)) continue;
    if (day === today && !logM) continue;
    return `上次会话未收尾：${day} 的散场取证之后没有当日日志——kom log "<摘要>" --focus "<下一步>"；不补则 kom capture --drop ${day}`;
  }
  return null;
}

// 日志已补写的散场证据不再有提醒价值；只在写日志时清理，recall 保持只读。
export function cleanupFlushedPending(proj) {
  for (const day of sessionDays(proj)) {
    const logPath = path.join(proj.memDir, 'log', `${day}.md`);
    const logM = mtimeMsOf(logPath);
    if (logM == null) continue;
    const records = readDayRecords(proj, day);
    const verdicts = judgeDay(records, logM);
    for (const verdict of verdicts) {
      if (verdict.verdict !== 'flushed') continue;
      const file = recordPath(proj, day, verdict.record.session);
      if (file) { try { fs.rmSync(file, { force: true }); } catch { /* 保留证据，下一次再清理 */ } }
    }
    if (records.length && !readDayRecords(proj, day).length) dropDayRecords(proj, day);
  }
  for (const day of legacyDays(proj)) {
    const logPath = path.join(proj.memDir, 'log', `${day}.md`);
    const logM = mtimeMsOf(logPath);
    if (logM == null) continue;
    const p = (() => { try { return JSON.parse(readText(legacyPath(proj, day)) || 'null'); } catch { return null; } })();
    if (p && p.unflushed === false && logM >= (Number(p.lastAt) || 0)) {
      try { fs.rmSync(legacyPath(proj, day), { force: true }); } catch { /* 清理失败不阻塞日志 */ }
    }
  }
}
