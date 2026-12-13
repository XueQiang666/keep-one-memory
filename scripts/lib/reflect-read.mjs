// reflect-read.mjs — reflect 的只读面：反思提醒 / 漏检账本 / 评测覆盖
// 分层动机（AF-1）：recall 是开场热路径，只应依赖只读模块。此前 recall 直连 reflect.mjs，
// 而 reflect.mjs 反过来 import 写侧（lockForCommand、loops 的 appendLog/setFocus），
// 开场命令因此传递依赖整个写命令层——读侧代码里挂着写锁与日志写入。
// 本文件只做确定性读取：不写文件、不取锁、不登记写者。写侧（cmdReflect / --apply / 判噪写）
// 仍在 reflect.mjs，并由它 re-export 这里的导出，既有调用点不受影响。
// 守护：groups-e 断言 recall 不 import reflect.mjs，且本文件不 import 写侧模块。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, readText, todayStr } from './base.mjs';
import { projectDismissPath } from './candidates.mjs';
import { cfgInt } from './config.mjs';
import { fenceStates } from './markdown.mjs';
import { readMetrics } from './metrics.mjs';
import { missStats } from './misses.mjs';
import { normalize } from './normalize.mjs';

// 参与条目级扫描的共享文件（glossary 是表格、log 是轨迹，不在此列；归档是历史，不翻旧账）
export const REFLECT_SCAN_FILES = ['INDEX.md', 'decisions.md', 'conventions.md', 'open-loops.md'];

// ---------- 漏检账本消费端（L3 + P1 自动起账）----------
// 两个来源，一个口径：
//   ① 日志 miss: 行（`kom log --note "miss: <关键词> → 期望命中 <…>"`）——自带期望，唯一 ground truth；
//   ② misses.jsonl 自动行（0.0.63 起 search 零命中机械落账）——只有查询没有期望，待 agent 裁决。
// 同一查询两边都有时日志行优先（已裁决），自动行让位不双计。这里做机械汇总：
// 按关键词计数取 Top K，复盘时直接看表；自动行的待裁决数单列（status / reflect 提示补期望）。

// miss 行的机械解析（写入端零约定，消费端只认这一种形状）：
//   miss: <查询> → <期望>    箭头 → 或 ->，两边可带引号/反引号
// 返回窗口内全部 miss 行 {date, text}。total 含残缺行——「扫到 N 条、能重放 M 条」
// 的差值本身就是写入质量信号，静默丢掉会让账本虚高。
function missLinesIn(proj, days, scan = null) {
  const logDir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return { files: 0, lines: [] }; }
  const today = todayStr();
  const scanned = files.filter(f => daysBetween(f.slice(0, 10), today) <= days);
  const out = [];
  for (const f of scanned) {
    const md = readText(path.join(logDir, f));
    // 与快照类同口径（CR-009）：目录里列出的文件读不到也要计数，不能当成零条 miss。
    // readText 返回 null 只表示读失败；空文件是合法的零条日志，不算不可读。
    if (md === null) {
      if (scan) {
        scan.unreadable = (scan.unreadable || 0) + 1;
        (scan.unreadableFiles ||= []).push(f);
      }
      continue;
    }
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    lines.forEach((line, i) => {
      if (fence[i]) return;
      const m = line.match(/miss\s*[:：]\s*(.+)$/i);
      if (m) out.push({ date: f.slice(0, 10), text: m[1] });
    });
  }
  if (scan) { scan.files = scanned.length; scan.entries = out.length; }
  return { files: scanned.length, lines: out };
}

const missClean = (s) => String(s || '').replace(/[`「」『』"“”']/g, '').trim().replace(/[。；;，,]$/, '');
const missSplit = (text) => String(text || '').split(/→|->/);

export const MISS_LEDGER_TOP = 5;

export function findMissLedger(proj, days = cfgInt(proj, 'reflect.missLedgerDays'), scan = null) {
  const { lines } = missLinesIn(proj, days, scan);
  const counts = new Map();
  const logQueries = new Set();
  for (const { date, text } of lines) {
    const kw = missSplit(text)[0].replace(/[`「」『』"“”']/g, '').trim();
    if (!kw) continue;
    // 归一化键与检索同一把尺（NFKC + 小写 + 空白折叠）：全角/半角、多空格写法算同一查询
    const key = normalize(kw);
    logQueries.add(key);
    if (!counts.has(key)) counts.set(key, { term: kw, count: 0, files: new Set() });
    const e = counts.get(key);
    e.count++;
    e.files.add(date);
  }
  // 自动起账（P1）：未裁决的自动行并入热度表；已裁决（窗口内有同查询日志 miss 行）让位不双计。
  // total = 日志行 + 未裁决自动行——scanLine 的 entries 与 reflectSignalSince 的增量基准都用它，两处必须同口径。
  const auto = missStats(proj, days, logQueries);
  for (const r of auto.rows) {
    if (!r.pending) continue;
    const key = normalize(r.q);
    if (!counts.has(key)) counts.set(key, { term: r.q, count: 0, files: new Set() });
    const e = counts.get(key);
    e.count += r.pending;
    for (const d of r.dates) e.files.add(d);
  }
  const top = [...counts.values()]
    .map(x => ({ term: x.term, count: x.count, files: x.files.size }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, MISS_LEDGER_TOP);
  const total = lines.length + auto.pending;
  if (scan) { scan.entries = total; scan.autoPending = auto.pending; }
  return { total, top, autoTotal: auto.total, autoPending: auto.pending, autoRows: auto.rows.filter(r => r.pending) };
}

// 重放用例（M6）：按「查询 + 期望」聚合窗口内的 miss 行，保留日期。
// 复发判定用不同日期数：同一天写两遍不算复发，隔天再犯才是（§八 复发率口径）。
export function findMissRows(proj, days = cfgInt(proj, 'reflect.missLedgerDays'), scan = null) {
  const { files, lines } = missLinesIn(proj, days, scan);
  const groups = new Map();
  for (const { date, text } of lines) {
    const parts = missSplit(text);
    const q = missClean(parts[0]);
    const expect = missClean(parts[1]);
    if (!q || !expect) continue; // 残缺行进不了重放，但已计入 total
    const key = `${q.toLowerCase()}|${expect.toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { q, expect, dates: [], count: 0 });
    const g = groups.get(key);
    g.count++;
    if (!g.dates.includes(date)) g.dates.push(date);
  }
  const rows = [...groups.values()].sort((a, b) => b.dates.length - a.dates.length || a.q.localeCompare(b.q));
  return { files, total: lines.length, rows };
}

export const EVAL_DEFAULT_FILE = 'local/reflect/eval-queries.json';
export const EVAL_GENERATED_FILE = 'local/reflect/eval-queries.generated.json';
// 度量旧落点：0.0.23 起改写 metrics.jsonl，这里只保留回退读
export const EVAL_LAST_FILE = 'local/reflect/eval-last.json';

export function evalCoverage(proj) {
  const count = (rel) => {
    try {
      const o = JSON.parse(readText(path.resolve(proj.memDir, rel)) || 'null');
      if (Array.isArray(o)) return o.length;
      if (o && Array.isArray(o.cases)) return o.cases.length;
      return 0;
    } catch { return 0; }
  };
  const user = count(EVAL_DEFAULT_FILE);
  const generated = count(EVAL_GENERATED_FILE);
  const runs = readMetrics(proj, 0).filter(o => o && o.cmd === 'eval');
  let last = runs.length ? runs[runs.length - 1] : null;
  const prev = runs.length > 1 ? runs[runs.length - 2] : null;
  if (!last) {
    // 旧账回退：0.0.23 之前只写 eval-last.json
    try { last = JSON.parse(readText(path.resolve(proj.memDir, EVAL_LAST_FILE)) || 'null'); } catch { /* 无结果 */ }
  }
  if (!user && !generated && !last) return null;
  return { user, generated, last, prev };
}

// ---------- 反思时机提醒（R3）----------
// 反思没有天然的触发点（不像批次有 close），全靠人记得跑 = 实际不会跑。
// recall/status 这两个必经点读候选区最新快照日期，超 N 天轻推一次；可消音，防狼来了。
export const REFLECT_REMIND_DAYS = 14;
export const REFLECT_DISMISS_FILE = '.remind-dismiss.json';

// 最近一次 reflect 的日期（候选区快照文件名即日期）；从未跑过返回 null
export function reflectLastRun(proj) {
  const dir = path.join(proj.memDir, 'local', 'reflect');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return null; }
  return files.length ? files[files.length - 1].slice(0, 10) : null;
}

// 逾期判据（RC-09 A）：全部从已有事实派生，不新增状态文件。
// 上次时间 = local/reflect/ 下 `<YYYY-MM-DD>.md` 的最大日期；新增日志 = log/ 里日期晚于该日的篇数。
// 三条线：距上次 ≥ 7 天**且**期间有新增日志 / 新增日志 ≥ 5 篇 / 从未跑过且日志 ≥ 3 篇。
// 为什么「≥7 天」不能单独触发：M0-d 的教训还在——按日历空催到第三次就被无视，真信号一起被无视。
// 所以时间线与「期间确实有工作」合取：没有新日志就没有可反思的素材，催了也只会看到同样的候选。
export const REFLECT_DUE_DAYS = 7;
export const REFLECT_DUE_LOGS = 5;
export const REFLECT_FIRST_LOGS = 3;

export function reflectDue(proj) {
  const last = reflectLastRun(proj);
  let logs = [];
  try {
    logs = fs.readdirSync(path.join(proj.memDir, 'log')).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort();
  } catch { /* 没有 log 目录 = 没有日志 */ }
  const total = logs.length;
  const fresh = last ? logs.filter(f => f.slice(0, 10) > last).length : total;
  const gap = last ? daysBetween(last, todayStr()) : null;
  let reason = null;
  if (!last) {
    if (total >= REFLECT_FIRST_LOGS) reason = `还没跑过 kom reflect（已有 ${total} 篇日志，${REFLECT_FIRST_LOGS} 篇起就该跑一次）`;
  } else if (fresh >= REFLECT_DUE_LOGS) {
    reason = `距上次 kom reflect ${gap} 天，之后新增 ${fresh} 篇日志（≥ ${REFLECT_DUE_LOGS} 篇），候选该重新产出一遍`;
  } else if (gap >= REFLECT_DUE_DAYS && fresh > 0) {
    reason = `距上次 kom reflect ${gap} 天，之后新增 ${fresh} 篇日志`;
  }
  return { due: !!reason, reason, last, gap, fresh, total };
}

// 候选落地文件（RC-09 B）：local 层，不进共享记忆层、不进 git 追踪范围。
// 存在的意义只有一个：候选过去只活在一次 stdout 里，会话一结束就没了——下一个 agent 既不知道
// 有候选，也无处可读。这里是「看得见」，不是「自动写入」：与 conventions 的经验分区之间没有通道。
export const PENDING_EXPERIENCE_FILE = 'local/reflect/pending-experience.md';

// 从落地文件读条数（status 用，不重跑检测器——重算会让两处数字各说一套）。
// 文件不存在返回 null（「没跑过」≠「0 条」）；解析不到合计行也返回 null，让调用方显示未知而不是假装 0。
export function pendingExperienceCount(proj) {
  const md = readText(path.join(proj.memDir, PENDING_EXPERIENCE_FILE));
  if (md === null) return null;
  const m = String(md).match(/合计\s*(\d+)\s*条/);
  return m ? Number(m[1]) : null;
}

// 上次反思摘要（M0-c）：直接解析候选区快照正文，不新建状态文件。
// 快照就是那次运行的完整产物；再开一个 json 只会多一份会漂移的副本（M1 之后统一进账本）。
// 快照格式随报告演进，解析不到就给 null，让调用方显示「未知」而不是假装 0。
export function reflectLastSummary(proj) {
  const last = reflectLastRun(proj);
  if (!last) return null;
  const md = readText(path.join(proj.memDir, 'local', 'reflect', `${last}.md`)) || '';
  const num = (re) => { const m = md.match(re); return m ? Number(m[1]) : null; };
  const zero = /无候选：/.test(md);
  const part = (re) => {
    const v = num(re);
    return v === null && zero ? 0 : v;
  };
  const parts = {
    dup: part(/重复结论条目：(\d+) 组/),
    stale: part(/\[待确认\] 超过 \d+ 天：(\d+) 条/),
    missing: part(/glossary 缺词候选[^：]*：(\d+) 个/),
    // 漏检分区只在非零时打印：缺这一段就是 0 条，不是「解析失败」
    miss: num(/漏检账本（近 \d+ 天）：(\d+) 条/) ?? 0,
  };
  const candidates = Object.values(parts).every(v => typeof v === 'number')
    ? Object.values(parts).reduce((a, b) => a + b, 0)
    : null;
  const scan = md.match(/扫描量：重复结论 (\d+) 文件\/(\d+) 条目/);
  return {
    date: last,
    gap: daysBetween(last, todayStr()),
    candidates,
    parts,
    scanned: scan ? { files: Number(scan[1]), entries: Number(scan[2]) } : null,
  };
}

// 一行摘要（M0-c）：让「上次反思什么时候、扫了多少、出没出东西」在开场必经点可见。
// 只有候选数没有扫描量时，0 既可能是干净也可能是没跑；两数并列才可判读。
export function formatReflectSummary(rs) {
  if (!rs) return null;
  const p = rs.parts || {};
  const known = ['dup', 'stale', 'missing', 'miss'].every(k => typeof p[k] === 'number');
  const detail = known ? `（重复 ${p.dup} / 老化 ${p.stale} / 缺词 ${p.missing} / 漏检 ${p.miss}）` : '';
  const cand = rs.candidates === null ? '未知' : `${rs.candidates}${detail}`;
  const scan = rs.scanned ? `${rs.scanned.files} 文件/${rs.scanned.entries} 条目` : '未记录（旧版快照）';
  return `上次反思 ${rs.date}（${rs.gap} 天前）· 候选 ${cand} · 扫描 ${scan}`;
}

// 新信号盘点（M0-d）：反思的价值在处置新候选，不在按日历打卡。
// 三类信号都来自既有文件（mtime + 新日志里的 miss 行），不新增状态。
export function reflectSignalSince(proj) {
  const last = reflectLastRun(proj);
  if (!last) return null;
  const snap = path.join(proj.memDir, 'local', 'reflect', `${last}.md`);
  let snapMtime = 0;
  try { snapMtime = fs.statSync(snap).mtimeMs; } catch { return { changed: 0, dismiss: 0, miss: 0, total: 1, strong: true }; }
  let changed = 0;
  for (const f of [...REFLECT_SCAN_FILES, 'glossary.md']) {
    try { if (fs.statSync(path.join(proj.memDir, f)).mtimeMs > snapMtime) changed++; } catch { /* 缺文件不算改动 */ }
  }
  let dismiss = 0;
  try { if (fs.statSync(projectDismissPath(proj)).mtimeMs > snapMtime) dismiss = 1; } catch { /* 没有判噪表 */ }
  // 新 miss：与快照记录的「漏检近 30 天 M 条」比增量，而不是按日志日期重数——
  // 当天日志里反思前就有的 miss 行若按日期重数，会在同一天反复触发提醒。
  let miss = 0;
  const md = readText(snap) || '';
  const baseM = md.match(/漏检近 \d+ 天 \d+ 日报\/(\d+) 条 miss/);
  const current = findMissLedger(proj).total;
  if (baseM) {
    miss = Math.max(0, current - Number(baseM[1]));
  } else {
    // 旧版快照没有扫描量：保守起见只数「快照日期之后」的日志，宁可漏报也不当天反复催
    const logDir = path.join(proj.memDir, 'log');
    let logs = [];
    try { logs = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)); } catch { /* 无日志 */ }
    for (const f of logs) {
      if (f.slice(0, 10) <= last) continue;
      const text = readText(path.join(logDir, f)) || '';
      miss += text.split(/\r?\n/).filter(l => /miss\s*[:：]/i.test(l)).length;
    }
  }
  return { changed, dismiss, miss, total: changed + dismiss + miss, strong: dismiss + miss > 0 };
}

export function reflectRemindDismissed(proj) {
  const raw = readText(path.join(proj.memDir, 'local', 'reflect', REFLECT_DISMISS_FILE));
  if (!raw) return false;
  try {
    const w = JSON.parse(raw);
    return typeof w.ts === 'number' && (Date.now() - w.ts) / 86400000 <= REFLECT_REMIND_DAYS;
  } catch { return false; }
}

// 给 recall/status 的提示文本：无需提示时返回 null。
// 两条触发线，**信号优先、逾期兜底**（RC-09 A 补第二条）：
//   ① 新信号（M0-d）：条目改动 / 新增判噪 / 新增 miss——具体到「期间改了什么」，信息量最大；
//   ② 逾期判据（reflectDue）：时间/日志篇数够了但还没有可指认的具体信号。此时不带数字就只是催，
//      所以文案必须写「距上次 N 天、新增 M 篇」。从未跑过过去是一句常驻话术（不随时间变化 = 背景噪声），
//      现在要攒够 3 篇日志才开口。
// 顺序不能反：逾期先命中的话，「新增 miss 1 条」会被降级成「新增 1 篇日志」，读者丢掉的是最该动手的理由。
// 两条线都过消音闸；文案带候选条数（若有），因为「有候选没处置」才是真正该动手的状态。
export function reflectReminder(proj) {
  if (!proj || reflectRemindDismissed(proj)) return null;
  const due = reflectDue(proj);
  const pending = pendingExperienceCount(proj);
  const cand = pending ? `；待沉淀经验候选 ${pending} 条待处置（local/reflect/pending-experience.md）` : '';
  const sig = due.last ? reflectSignalSince(proj) : null;
  if (sig && sig.total) {
    if (due.gap === 0 && !sig.strong) return null; // 当天已跑且只是条目微动：不一天催两次
    const parts = [];
    if (sig.changed) parts.push(`记忆条目改动 ${sig.changed} 个文件`);
    if (sig.dismiss) parts.push('新增判噪');
    if (sig.miss) parts.push(`新增 miss ${sig.miss} 条`);
    return `距上次 kom reflect ${due.gap} 天（${due.last}），期间${parts.join('、')}：有新信号才值得再跑一次（kom reflect；--stale-ok 消音 ${REFLECT_REMIND_DAYS} 天）${cand}`;
  }
  if (due.due) {
    return `${due.reason}：${due.last ? '有新素材才值得再跑一次' : '跑一次把候选产出来'}（kom reflect；--stale-ok 消音 ${REFLECT_REMIND_DAYS} 天）${cand}`;
  }
  return null;
}

// ---------- 评测口径（bench / reflect --eval 共用）----------
// 命中判定：expect 匹配文件名/标题，anchor 匹配标题或条目正文。
// 返回 1-based 名次，未进前 k 名返回 0。两处各写一份迟早分叉，单点在这里。
export const EVAL_TOP_K = 5;

export function rankOf(hits, c, k = EVAL_TOP_K) {
  const idx = (hits || []).slice(0, k).findIndex(h => evalHitOf(h, c));
  return idx < 0 ? 0 : idx + 1;
}

export function evalHitOf(h, c) {
  const expect = String(c.expect || '');
  if (expect && !(h.t.label.includes(expect) || h.heading.includes(expect))) return false;
  const anchor = String(c.anchor || '');
  if (!anchor) return true;
  return h.heading.includes(anchor) || String(h.unit.text || '').includes(anchor);
}
