// pending.mjs — 散场证据的单点（RT-2）：记录路径 / 读写 / 判定 / 统计
//
// 为什么需要这一层：旧实现把「今天动过什么」和「这一场会话收没收尾」压在同一个按日单槽里
// （local/pending/<date>.json）。同日第二场散场就把第一场的会话字段整份覆盖，
// 而「本场开场读时间」一旦缺失又回退全局 bootTs——于是「不知道本场起点」被当成「本场已收尾」。
//
// 新落法：一场会话一条记录，落 local/pending/sessions/<date>/<slug>.json。
//   - 同日多场互不覆盖（slug 由会话 id 派生）
//   - 缺本场开场记 sessionStart=null，判 unknown，绝不借别的会话或别的日期
//   - 同日多场并存、日志 mtime 同时落在多条窗口内 → 全部判 ambiguous，谁都不算已收尾
//   - 未收尾率的分母只含 flushed + unflushed（可归属且能判定），unknown / ambiguous 单列
//
// 兼容：旧按日文件只读不迁（手工 `kom capture` 仍写旧形态）；读侧先扫新形态、再回退旧文件。
// local/ 不进 MEMVER、不入 git，可整目录删除。
// 零依赖，Node 18+。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { SKILL_DIR, readText, writeText } from './base.mjs';
import { addLocalDays } from './date.mjs';
import { PENDING_DIR, PENDING_SESSIONS_SUBDIR } from './paths.mjs';

// 记录格式版本：字段增删改时递增，读侧据此决定兼容分支
const PENDING_RECORD_V = 2;
const VERDICTS = ['flushed', 'unflushed', 'unknown', 'ambiguous'];
// 统计窗口：与 status 里其他「近 N 天」口径一致，避免同一屏出现两套时间尺度
export const SESSION_WINDOW_DAYS = 7;

const DAY_FILE_RE = /^\d{4}-\d{2}-\d{2}\.json$/;
const DAY_DIR_RE = /^\d{4}-\d{2}-\d{2}$/;

function pkgVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'package.json'), 'utf8')).version || '';
  } catch { return ''; }
}

// ---------- 路径 ----------

function pendingDir(proj) {
  return path.join(proj.memDir, PENDING_DIR);
}

// 旧形态：local/pending/<date>.json（手工 capture 与历史数据）
export function legacyPath(proj, day) {
  return path.join(pendingDir(proj), `${day}.json`);
}

function sessionsRoot(proj) {
  return path.join(pendingDir(proj), PENDING_SESSIONS_SUBDIR);
}

export function sessionDir(proj, day) {
  return path.join(sessionsRoot(proj), day);
}

// slug = 会话 id 清洗后 + 短 hash：清洗会把不同 id 折叠成同名（/ 与 _ 都变 _），
// 单靠清洗会让两场不同会话写进同一文件，正是本卡要消除的覆盖。
export function slugOf(session) {
  const raw = String(session || '').trim();
  if (!raw) return '';
  const clean = raw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^[._-]+/, '').slice(0, 48) || 'session';
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 8);
  return `${clean}-${hash}`;
}

export function recordPath(proj, day, session) {
  const slug = slugOf(session);
  return slug ? path.join(sessionDir(proj, day), `${slug}.json`) : '';
}

// ---------- 读 ----------

function readJson(file) {
  const raw = readText(file);
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
  } catch { return null; }
}

// 一天的会话记录（按 sessionStart 升序：先开场的先判，读侧输出也稳定）
export function readDayRecords(proj, day) {
  const dir = sessionDir(proj, day);
  let names = [];
  try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort(); } catch { return []; }
  const out = [];
  for (const n of names) {
    const o = readJson(path.join(dir, n));
    if (!o) continue;
    if (!o.date) o.date = day;
    out.push(o);
  }
  return out.sort((a, b) => (Number(a.sessionStart) || 0) - (Number(b.sessionStart) || 0));
}

export function sessionDays(proj) {
  let names = [];
  try { names = fs.readdirSync(sessionsRoot(proj)).filter(f => DAY_DIR_RE.test(f)); } catch { return []; }
  return names.sort();
}

// 旧按日文件（只读，用于展示与兼容提示）
export function legacyDays(proj) {
  let names = [];
  try { names = fs.readdirSync(pendingDir(proj)).filter(f => DAY_FILE_RE.test(f)); } catch { return []; }
  return names.map(n => n.slice(0, 10)).sort();
}

// 最近一场会话记录（ui 的 capture 视图消费；无新形态时回退旧文件由调用方处理）
export function latestRecord(proj) {
  const days = sessionDays(proj);
  for (let i = days.length - 1; i >= 0; i--) {
    const rs = readDayRecords(proj, days[i]);
    if (rs.length) return rs[rs.length - 1];
  }
  return null;
}

// ---------- 判定 ----------

// 日志 mtime 与各场开场的先后关系：
//   无开场        → unknown（不知道本场起点，就不许说「已收尾」，也不许说「未收尾」）
//   无当日日志    → unflushed
//   日志晚于恰好一场开场 → 该场 flushed
//   晚于两场以上  → 全部 ambiguous（日志存在，但证明不了是谁写的）
//   早于所有开场  → 全部 unflushed（日志是上一场或更早写的）
// 用「晚于开场」而不是「落在 [开场, 散场] 内」：收尾补写常常发生在散场之后，
// 按窗口判会把补写当成没写（旧 unclosedNote 的 `logM >= lastAt` 就是这条口径）。
export function judgeDay(records, logMtime) {
  const out = [];
  const known = [];
  for (const r of records) {
    const start = r.sessionStart;
    if (start == null || !Number.isFinite(Number(start)) || Number(start) <= 0) {
      out.push({ record: r, verdict: 'unknown' });
    } else {
      known.push(r);
    }
  }
  const m = Number(logMtime) || 0;
  if (!m) {
    for (const r of known) out.push({ record: r, verdict: 'unflushed' });
    return out;
  }
  const hit = known.filter(r => m >= Number(r.sessionStart));
  if (hit.length === 1) out.push({ record: hit[0], verdict: 'flushed' });
  else if (hit.length > 1) for (const r of hit) out.push({ record: r, verdict: 'ambiguous' });
  for (const r of known) if (!hit.includes(r)) out.push({ record: r, verdict: 'unflushed' });
  return out;
}

function logMtime(proj, day) {
  try { return fs.statSync(path.join(proj.memDir, 'log', `${day}.md`)).mtimeMs; } catch { return 0; }
}

// 窗口内的全部判定结果（逐日读日志 mtime）
function readVerdicts(proj, { days = SESSION_WINDOW_DAYS, today } = {}) {
  const cutoff = today ? addLocalDays(today, -days) : null;
  const out = [];
  for (const day of sessionDays(proj)) {
    if (cutoff && day < cutoff) continue;
    out.push(...judgeDay(readDayRecords(proj, day), logMtime(proj, day)));
  }
  return out;
}

// 「纯代码活动场」派生单点：无共享记忆 files/commits 但 repo 段有非记忆文件或提交。
// 这类记录只作代码活动证据，不进记忆未收尾率的分子/分母，也不进 unknown/ambiguous 计数。
export function isRepoOnlyRecord(r) {
  if (!r || typeof r !== 'object') return false;
  const hasShared = (Array.isArray(r.files) && r.files.length > 0) || (Array.isArray(r.commits) && r.commits.length > 0);
  if (hasShared) return false;
  const rp = r.repo;
  if (!rp || typeof rp !== 'object') return false;
  return (Number(rp.fileCount) || 0) > 0 || (Number(rp.commitCount) || 0) > 0
    || (Array.isArray(rp.files) && rp.files.length > 0) || (Array.isArray(rp.commits) && rp.commits.length > 0);
}

// 统计：分母只含可判定场次（flushed + unflushed），unknown / ambiguous 单列；纯代码场单列 repoOnly
export function summarize(proj, opts = {}) {
  const verdicts = readVerdicts(proj, opts);
  const count = Object.fromEntries(VERDICTS.map(v => [v, 0]));
  let repoOnly = 0;
  for (const v of verdicts) {
    if (isRepoOnlyRecord(v.record)) { repoOnly++; continue; }
    count[v.verdict]++;
  }
  const judged = count.flushed + count.unflushed;
  const total = VERDICTS.reduce((n, k) => n + count[k], 0);
  return {
    total,
    ...count,
    judged,
    rate: judged ? Math.round((count.unflushed / judged) * 100) : null,
    repoOnly,
    legacy: legacyDays(proj).length,
  };
}

// ---------- 写 ----------

export function writeRecord(proj, day, session, payload) {
  const file = recordPath(proj, day, session);
  if (!file) return null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = {
    v: PENDING_RECORD_V,
    date: day,
    session: String(session),
    ver: pkgVersion(),
    ...payload,
  };
  // R7-01：散场证据是审计链的一环，必须走原子写单点——强杀/崩溃时目标文件保持上一版完整，
  // 失败抛 komWrite 由入口统一报中文原因（不再有半截 JSON 被 readJson 丢成 unknown）。
  writeText(file, `${JSON.stringify(body, null, 2)}\n`);
  return file;
}

// 读一份已存在的记录（同日同场重跑要保留 firstAt / 递增 runs）
export function readRecord(proj, day, session) {
  const file = recordPath(proj, day, session);
  return file ? readJson(file) : null;
}

// --drop <date>：删掉当日的会话记录目录（旧按日文件由调用方一并删）
export function dropDayRecords(proj, day) {
  const dir = sessionDir(proj, day);
  try { fs.rmSync(dir, { recursive: true, force: true }); return true; } catch { return false; }
}

export function hasDayRecords(proj, day) {
  return readDayRecords(proj, day).length > 0;
}

// 超过 staleDays 的会话记录天数（不自动删除，与旧 stalePending 同口径）
export function staleDayCount(proj, today, staleDays) {
  const cutoff = addLocalDays(today, -staleDays);
  return sessionDays(proj).filter(day => day < cutoff).length;
}
