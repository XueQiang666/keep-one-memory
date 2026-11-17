// reflect.mjs — kom reflect v1：确定性反思（检测 + 机械应用）
// 选型复议（docs/plan/2026-11-15-memory-vision-vs-infra-review.md）R2 卡。
// 定位：脚本只做确定性检测与机械应用，不调用模型、不自动裁定冲突、不删除条目；
// 深度反思的语义判断（该问谁、该补什么定义）由 agent 在候选报告上处置。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, daysBetween, eolOf, exists, fail, info, isPlaceholderLine, nowTime, ok, oneline, readForRewrite, readText, todayStr, warn, writeText } from './base.mjs';
import { GLOBAL_HOME } from './base.mjs';
import { globalDismissPath, isGlobalScopeKey, projectDismissPath, readDismissedAt, writeDismissedAt } from './candidates.mjs';
import { aggregateDismissedTerms, crossDismissCandidates, globalMemoryReady, learnedMinProjects, learnedSet, otherProjectDismissals, syncDismissExport, writeLearnedTable, readLearned } from './learned.mjs';
import { lockForCommand } from './lock.mjs';
import { fenceStates, glossaryTerms, itemBlocks, searchUnits, supersedesTargets, unitFingerprint } from './markdown.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { scanGlobalTimeliness, timelinessDays } from './timeliness.mjs';
import { assertVersionForWrite, freshVerNote, noteVer } from './memory.mjs';
import { findProject, requireProject } from './project.mjs';
import { searchMemory } from './search.mjs';
import { touchActivity } from './registry.mjs';
import { appendLog } from './loops.mjs';
import { appendMetric, readMetrics } from './metrics.mjs';
import { cfgInt, cfgList } from './config.mjs';
import { scanEntryLifecycle, formatLifecycleSection, cmdCold } from './lifecycle.mjs';
import { scanAssertions, formatAssertReport, cmdAssert } from './assertions.mjs';

// ---------- 反思候选检测（确定性子集）----------

// 参与条目级扫描的共享文件（glossary 是表格、log 是轨迹，不在此列；归档是历史，不翻旧账）
const REFLECT_SCAN_FILES = ['INDEX.md', 'decisions.md', 'conventions.md', 'open-loops.md'];
// 阈值与停用词的单点在 config.defaults.json（M5）：本文件不得再写同义字面量。
// 缺词阈值与 [待确认] 老化都是项目参数；停用词是跨项目单点（项目专属噪声用 --dismiss，不在这里加）。

// 条目归一化键：剥列表标记 / 勾选框 / 日期前缀，压空白转小写。
// [已废弃] / [待确认] 标记不剥——废弃态与在效态不是重复，是替代关系。
export function reflectEntryKey(text) {
  let t = String(text).trim();
  t = t.replace(/^(?:[-+*]|\d+[.)])\s*/, '');
  t = t.replace(/^\[(?: |x|X|~)\]\s*/, '');
  t = t.replace(/^\d{4}-\d{2}-\d{2}\s*·?\s*/, '');
  return oneline(t).toLowerCase().replace(/[。\s]+$/, '');
}

function entryDate(text) {
  const m = String(text).match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

// 单文件条目盘点：fence 内、占位行、过短键（<6 码点）不算条目
function scanFileItems(memDir, f) {
  const md = readForRewrite(path.join(memDir, f));
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  const byKey = new Map();
  for (const b of itemBlocks(lines, 0, lines.length)) {
    if (fence[b.idx[0]]) continue;
    if (isPlaceholderLine(b.text)) continue;
    const key = reflectEntryKey(b.text);
    if (key.length < 6) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ file: f, idx: b.idx, line: b.idx[0] + 1, raw: b.text, date: entryDate(b.text) });
  }
  return byKey;
}

// ---------- 扫描量（M0-b）----------
// 每个检测器都要能回答「扫了多少」，否则零候选与检测器失灵在输出上完全一样。
// 统一形状 { files, entries }；由调用方建桶、检测器累加，报告无条件打印。
export function newScanBucket() {
  return { files: 0, entries: 0 };
}

// 重复结论：同文件内归一化后全文一致的条目组（≥2 条）
export function findDuplicateGroups(proj, scan = null) {
  return findDuplicateGroupsIn(proj.memDir, REFLECT_SCAN_FILES, scan);
}

// 文件列表可变版本：项目层用 REFLECT_SCAN_FILES，全局层用 GLOBAL_CONTENT_FILES
export function findDuplicateGroupsIn(memDir, files, scan = null) {
  const groups = [];
  for (const f of files) {
    const p = path.join(memDir, f);
    if (!readText(p)) continue;
    let byKey;
    // 读失败不静默消失（Q1-02 / F-16）：计入 scan.unreadable，「0 候选」与「文件读不到」可分
    try { byKey = scanFileItems(memDir, f); } catch { if (scan) scan.unreadable = (scan.unreadable || 0) + 1; continue; }
    if (scan) {
      scan.files++;
      for (const items of byKey.values()) scan.entries += items.length;
    }
    for (const [key, items] of byKey) {
      if (items.length >= 2) groups.push({ file: f, key, items });
    }
  }
  return groups;
}

// [待确认] 老化：带日期且超过阈值天数的条目（需人工裁定，永不自动改写）
export function findStalePending(proj, scan = null) {
  return findStalePendingIn(proj.memDir, REFLECT_SCAN_FILES, scan, cfgInt(proj, 'reflect.staleDays'));
}

export function findStalePendingIn(memDir, files, scan = null, days = null) {
  const staleDays = days ?? cfgInt(null, 'reflect.staleDays');
  const out = [];
  for (const f of files) {
    const p = path.join(memDir, f);
    if (!readText(p)) continue;
    let byKey;
    // 读失败不静默消失（Q1-02 / F-16）：计入 scan.unreadable
    try { byKey = scanFileItems(memDir, f); } catch { if (scan) scan.unreadable = (scan.unreadable || 0) + 1; continue; }
    if (scan) {
      scan.files++;
      for (const items of byKey.values()) scan.entries += items.length;
    }
    for (const items of byKey.values()) {
      for (const it of items) {
        if (!it.raw.includes('[待确认')) continue;
        if (!it.date) continue;
        const days = daysBetween(it.date, todayStr());
        if (days > staleDays) {
          out.push({ file: f, line: it.line, date: it.date, days, text: oneline(it.raw).slice(0, 80) });
        }
      }
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

// ---------- supersedes 声明对账（P1-1）----------
// 声明了「我替代谁」，但目标条目没标 [已废弃]（或指纹不存在）→ 只报告。
// 指纹按 searchUnits 计算，与 kom search 的 id 同源；decisions 用 ADR 模式（整节为单元），
// 否则同一份文件会解析出两种指纹，粘贴的 id 对不上。
// 目标一旦被标 [已废弃]，原指纹会变，所以再按「剥掉废弃标记后」的文本比一次——
// 否则按建议标记反而把声明变成悬空。
const DEPRECATED_TAG_RE = /\[已废弃[^\]\r\n]*\]/g;
function looseFingerprint(text) {
  const norm = String(text).split(/\r?\n/).map(l => l.replace(DEPRECATED_TAG_RE, '').trim()).join('\n');
  return unitFingerprint({ text: norm });
}

export function findSupersedeGaps(proj, scan = null) {
  const byFile = new Map();
  for (const f of REFLECT_SCAN_FILES) {
    const md = readText(path.join(proj.memDir, f));
    if (!md) continue;
    const units = searchUnits(md, { adr: f === 'decisions.md' }).map(u => ({
      file: f, fp: unitFingerprint(u), loose: looseFingerprint(u.text), line: u.start, raw: u.text, unit: u,
    }));
    byFile.set(f, units);
    if (scan) { scan.files++; scan.entries += units.length; }
  }
  const gaps = [];
  for (const [f, units] of byFile) {
    for (const u of units) {
      for (const target of supersedesTargets(u.unit)) {
        const file = target.file ? path.basename(target.file) : '';
        // 裸指纹 = 同项目层内唯一：在全部扫描文件里找（写全文件名则只查那份）
        const pool = file ? (byFile.get(file) || []) : [...byFile.values()].flat();
        const hit = pool.find(x => x.fp === target.fp || x.loose === target.fp);
        if (!hit) {
          gaps.push({ kind: 'dangling', file: f, line: u.line, target: `${file || '（未指定文件）'}:${target.fp}`, text: oneline(u.raw).slice(0, 80) });
        } else if (!hit.raw.includes('[已废弃')) {
          gaps.push({ kind: 'undeclared', file: f, line: u.line, target: `${hit.file}:${target.fp}`, targetLine: hit.line, text: oneline(u.raw).slice(0, 80) });
        }
      }
    }
  }
  return gaps.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

// ---------- 判噪留痕（--dismiss / --undismiss）----------
// 语义层判定某候选是噪声后落这里，下次不再重复提——没有留痕的反思会越用越吵：
// 同一批噪声每次重提，第三次起人就开始无视整份报告，真候选也被跳过。
// 只写 local/（不入 git、不入 MEMVER），记录原因与日期，可撤销。
// 判噪表读写单点在 candidates.mjs（项目层缺词 / 全局层跨项目与并条）。
// 这里保留项目层别名，供缺词检测与既有调用点使用。
export function dismissedPath(proj) {
  return projectDismissPath(proj);
}

export function readDismissed(proj) {
  return readDismissedAt(projectDismissPath(proj));
}

function writeDismissed(proj, terms) {
  writeDismissedAt(projectDismissPath(proj), terms);
}

// 缺词候选：ASCII 标识符（≥3 个日报文件）与「」引用术语（≥2 个日报文件），
// 且尚未出现在 glossary.md 中。纯候选清单，供 agent 评估补词，不自动落表。
//
// M4 判噪回流在这里落两点（都只读全局摘要，不读别的项目 local/）：
//   ① 已学停用词直接不提名（跨项目确认过的噪声，本项目不必再踩一次）；
//   ② 未达学习门槛但已被别的项目判噪的，候选行标注「已在 X 判噪」——不隐藏，只是不再裸提。
// 返回 { terms, learnedSkipped }：skipped 是本次扫描里被学习表拦下的候选数（截断前），供报告与指标记账。
export function findMissingTerms(proj, scan = null) {
  const logDir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return { terms: [], learnedSkipped: 0 }; }
  if (scan) scan.files = files.length;
  const dismissed = new Set(Object.keys(readDismissed(proj)).map(k => k.toLowerCase()));
  const stopwords = new Set(cfgList(proj, 'reflect.stopwords').map(x => String(x).toLowerCase()));
  const tokenMin = cfgInt(proj, 'reflect.tokenMinFiles');
  const quotedMin = cfgInt(proj, 'reflect.quotedMinFiles');
  const cap = cfgInt(proj, 'reflect.missingCap');
  const learned = learnedSet();
  const elsewhere = otherProjectDismissals(proj);
  const asciiFiles = new Map(); // token -> Set(日报文件)
  const quotedFiles = new Map();
  for (const f of files) {
    const md = readText(path.join(logDir, f));
    if (!md) continue;
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    const ascii = new Set();
    const quoted = new Set();
    lines.forEach((line, i) => {
      if (fence[i]) return;
      for (const m of line.matchAll(/[A-Za-z][A-Za-z0-9_-]{2,}/g)) {
        if (!stopwords.has(m[0].toLowerCase())) ascii.add(m[0]);
      }
      for (const m of line.matchAll(/[「『]([^」』\n]{2,12})[」』]/g)) {
        const t = m[1].trim();
        if (t && !isPlaceholderLine(t)) quoted.add(t);
      }
    });
    for (const t of ascii) {
      if (!asciiFiles.has(t)) asciiFiles.set(t, new Set());
      asciiFiles.get(t).add(f);
    }
    for (const t of quoted) {
      if (!quotedFiles.has(t)) quotedFiles.set(t, new Set());
      quotedFiles.get(t).add(f);
    }
  }
  const glossary = (readText(path.join(proj.memDir, 'glossary.md')) || '').toLowerCase();
  if (scan) scan.entries = asciiFiles.size + quotedFiles.size;
  const out = [];
  let learnedSkipped = 0;
  const push = (t, set, kind) => {
    const lower = t.toLowerCase();
    if (glossary.includes(lower) || dismissed.has(lower)) return;
    if (learned.has(lower)) { learnedSkipped++; return; }
    out.push({ term: t, files: set.size, kind, elsewhere: elsewhere.get(lower) || [] });
  };
  for (const [t, set] of asciiFiles) {
    if (set.size >= tokenMin) push(t, set, '标识符');
  }
  for (const [t, set] of quotedFiles) {
    if (set.size >= quotedMin) push(t, set, '引用术语');
  }
  return {
    terms: out.sort((a, b) => b.files - a.files || a.term.localeCompare(b.term)).slice(0, cap),
    learnedSkipped,
  };
}

// ---------- 漏检账本消费端（L3）----------
// 账本本身只是 `kom log --note "miss: <关键词> → 期望命中 <…>"` 的文本行（零代码约定），
// 原先只有写入端没有消费端——「攒 2 周/10 条后复盘」全靠人记着。这里做机械汇总：
// 读近 N 天日志里的 miss 行，按关键词计数取 Top K，复盘时直接看表。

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
    if (!md) continue;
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
  for (const { date, text } of lines) {
    const kw = missSplit(text)[0].replace(/[`「」『』"“”']/g, '').trim();
    if (!kw) continue;
    const key = kw.toLowerCase();
    if (!counts.has(key)) counts.set(key, { term: kw, count: 0, files: new Set() });
    const e = counts.get(key);
    e.count++;
    e.files.add(date);
  }
  const top = [...counts.values()]
    .map(x => ({ term: x.term, count: x.count, files: x.files.size }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, MISS_LEDGER_TOP);
  return { total: lines.length, top };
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

// ---------- 报告渲染 ----------

// 扫描量单行（M0-b）：零候选时它证明「扫过但没发现」，非零时它是分母。
// 缺任何一项检测器的统计，这一行就少一段——自测按段断言，删统计必红。
function scanLine(scan, missDays, life = null) {
  if (!scan) return null;
  const z = { files: 0, entries: 0 };
  const b = { dup: z, stale: z, missing: z, miss: z, cold: z, ...scan };
  return `扫描量：重复结论 ${b.dup.files} 文件/${b.dup.entries} 条目 · 老化 ${b.stale.files} 文件/${b.stale.entries} 条目`
    + ` · 缺词 ${b.missing.files} 日报/${b.missing.entries} 术语 · 漏检近 ${missDays} 天 ${b.miss.files} 日报/${b.miss.entries} 条 miss`
    + (b.cold && (b.cold.files || b.cold.entries) ? ` · 冷条目 ${b.cold.files} 文件/${b.cold.entries} 条目` : '')
    + (b.supersede ? ` · supersedes ${b.supersede.files} 文件/${b.supersede.entries} 单元` : '')
    + (b.global ? ` · 全局时效 ${b.global.files} 文件/${b.global.entries} 条目` : '')
    + (life ? ` · 冷阈值 ${life.coldDays} 天` : '');
}

function buildReport(dups, stale, missing, dismissedCount = 0, missLedger = { total: 0, top: [] }, scan = null, limits = {}) {
  const staleDays = limits.staleDays ?? cfgInt(null, 'reflect.staleDays');
  const missDays = limits.missDays ?? cfgInt(null, 'reflect.missLedgerDays');
  const missingTerms = (missing && missing.terms) || [];
  const learnedSkipped = (missing && missing.learnedSkipped) || 0;
  const gaps = limits.supersede || [];
  const lines = [`# kom reflect — 确定性反思候选（${todayStr()}）`, ''];
  const sl = scanLine(scan, missDays, limits.lifecycle);
  if (sl) lines.push(sl, '');
  if (!dups.length && !stale.length && !missingTerms.length && !missLedger.total && !gaps.length) {
    // 被判噪 / 停用词拦下的词不是「没发现」：零候选里必须能看出「过滤掉了多少」
    const suppressed = [];
    if (dismissedCount) suppressed.push(`${dismissedCount} 个已判噪`);
    if (learnedSkipped) suppressed.push(`${learnedSkipped} 个已学停用词`);
    lines.push(suppressed.length
      ? `无候选：重复结论 / 待确认老化 / 漏检账本 / supersedes 对账均为零；缺词侧 ${suppressed.join('、')}（均已确认过，不再列出：--list-dismissed / --list-learned 查看）。`
      : '无候选：未发现可机械处理的反思项（重复结论 / 待确认老化 / 缺词 / 漏检账本 / supersedes 对账均为零）。');
    lines.push('零候选 ≠ 零扫描：上面一行是本次实际扫描量；扫描量为零才是检测器没跑。');
    // 冷条目不是行动候选（不进「无候选」的判定），但信号要在必经路径可见：一行指向详情
    const life0 = limits.lifecycle;
    if (life0 && life0.cold.length) {
      lines.push(`另有冷条目 ${life0.cold.length} 条（≥${life0.coldDays} 天无检索展示且未废弃，供判断不处置）：kom reflect --cold 查看`);
    }
    return lines.join('\n');
  }
  lines.push(`重复结论条目：${dups.length} 组（--apply 可机械废弃旧条目：标记 [已废弃] 保留最新，不删除）`);
  dups.slice(0, 10).forEach((g, i) => {
    const at = g.items.map(it => `行 ${it.line}${it.date ? `（${it.date}）` : ''}`).join(' 与 ');
    lines.push(`  ${i + 1}. ${g.file} ${at}：「${g.key.slice(0, 60)}」`);
  });
  if (dups.length > 10) lines.push(`  …另有 ${dups.length - 10} 组未逐条列出`);
  lines.push('');
  lines.push(`supersedes 声明对账：${gaps.length} 条（只报告，--apply 不处理）`);
  for (const g of gaps.slice(0, 10)) {
    lines.push(g.kind === 'dangling'
      ? `  - ${g.file}:${g.line} → ${g.target} 悬空（指纹找不到对应条目）：${g.text}`
      : `  - ${g.file}:${g.line} → ${g.target}（目标行 ${g.targetLine}）未标 [已废弃]：${g.text}`);
  }
  if (gaps.length > 10) lines.push(`  …另有 ${gaps.length - 10} 条未逐条列出`);
  lines.push('');
  lines.push(`[待确认] 超过 ${staleDays} 天：${stale.length} 条（需人工裁定，不自动改写）`);
  for (const s of stale.slice(0, 10)) lines.push(`  - ${s.file}:${s.line}（${s.date}，${s.days} 天前）${s.text}`);
  if (stale.length > 10) lines.push(`  …另有 ${stale.length - 10} 条未逐条列出`);
  lines.push('');
  const skipNotes = [];
  if (dismissedCount) skipNotes.push(`${dismissedCount} 个已判噪`);
  if (learnedSkipped) skipNotes.push(`${learnedSkipped} 个已学停用词`);
  lines.push(`glossary 缺词候选（供评估补词，不自动落表）：${missingTerms.length} 个${skipNotes.length ? `（另有 ${skipNotes.join('、')}，不再列出${dismissedCount ? '：--list-dismissed 查看' : ''}）` : ''}`);
  for (const m of missingTerms) {
    const other = m.elsewhere || [];
    // 别的项目判过噪还没到学习门槛：不隐藏，但也不再裸提——判噪结论至少跨项目可见
    const note = other.length
      ? `；已在 ${other.slice(0, 2).map(x => x.name).join('、')}${other.length > 2 ? ' 等' : ''} 判噪`
      : '';
    lines.push(`  - ${m.term}（${m.kind}，${m.files} 个日报文件${note}）`);
  }
  if (missLedger.total) {
    lines.push('');
    lines.push(`漏检账本（近 ${missDays} 天）：${missLedger.total} 条${missLedger.top.length ? `；高频 Top ${missLedger.top.length}：` : ''}`);
    for (const t of missLedger.top) lines.push(`  - ${t.term}（${t.count} 次，${t.files} 个日报）`);
    // 重放闭环（M6）：账本是热度表，重放才回答「现在能否召回」。上次结果就地展示，不用翻账。
    const lr = limits.lastReplay;
    lines.push(lr
      ? `  ↳ 上次重放（${lr.date || String(lr.ts || '').slice(0, 10)}）：已修复 ${lr.fixed} / 仍漏 ${lr.still} / 无法重放 ${lr.unplayable} · 复发 ${lr.relapse} 个查询 —— kom reflect --replay 再验一轮`
      : '  ↳ 这些目前只是热度表：kom reflect --replay 可逐条重放，回答「现在能否召回」（补 D-05）');
    lines.push('  复盘：同一关键词反复漏 = glossary 扩展救不动，才考虑向量（重开条件见选型复议文档）');
  }
  // 条目生命周期（M9）：冷条目不是行动候选（没有可机械应用的处置），不进候选总数与零候选分支，
  // 作为信息段单独列出——判断权在 agent（冷 ≠ 无用，不评分不排序）。
  if (limits.lifecycle) lines.push(...formatLifecycleSection(limits.lifecycle), '');
  lines.push('');
  lines.push('本命令不调用模型；--apply 只做重复结论的 [已废弃] 标记，其余候选需 agent/用户处置。');
  return lines.join('\n');
}

// ---------- 机械应用（--apply）----------

// 旧重复条目标记 [已废弃 <today>]，保留最新一条不动；只标记不删除，幂等（已标记的组跳过）。
function deprecateLine(raw, today) {
  const m = raw.match(/^(\s*(?:[-+*]|\d+[.)])\s+)/);
  if (!m) return null;
  return `${m[1]}[已废弃 ${today}] ${raw.slice(m[1].length)}`;
}

export function applyMergeDuplicates(proj, dups, today) {
  let marked = 0;
  const touched = [];
  for (const f of [...new Set(dups.map(g => g.file))]) {
    const groups = dups.filter(g => g.file === f);
    const md = readForRewrite(path.join(proj.memDir, f));
    const lines = md.split(/\r?\n/);
    const eol = eolOf(md);
    let fileChanged = false;
    for (const g of groups) {
      if (g.items.some(it => it.raw.includes('[已废弃'))) continue; // 已处置过：幂等跳过
      const sorted = [...g.items].sort((a, b) => {
        const ad = a.date || '', bd = b.date || '';
        return ad < bd ? -1 : ad > bd ? 1 : 0;
      });
      const losers = sorted.slice(0, -1); // 无日期视为最旧；最新一条（日期最大）保留
      let groupMarked = false;
      for (const loser of losers) {
        // TOCTOU 护栏：扫描与应用之间文件可能被手工编辑，行号已漂移——现场首行与扫描时
        // 原文首行不符（或行号越界）就跳过该条，绝不盲改；标错行是静默数据损坏（F-11）。
        // raw 是条目块全文（首行 + 缩进子行 join('\n')），首行比对才对齐。
        if (lines[loser.idx[0]] !== loser.raw.split('\n')[0]) continue;
        const markedLine = deprecateLine(lines[loser.idx[0]], today);
        if (markedLine == null) continue;
        lines[loser.idx[0]] = markedLine;
        groupMarked = true;
      }
      if (groupMarked) { marked++; fileChanged = true; }
    }
    if (!fileChanged) continue;
    let out = lines.join(eol);
    if (!out.endsWith('\n')) out += eol;
    writeText(path.join(proj.memDir, f), out);
    touched.push(f);
  }
  return { marked, touched };
}

// ---------- 命令入口 ----------

// 缺词候选登记为 glossary「待补定义」词条（--words）：只登记不撰写定义——定义必须 agent 补。
// 追加到表格末尾，管道字符消毒（| 会劈列），幂等（已有同名词条跳过），登记行写明机械来源。
export function applyAppendMissingTerms(proj, missing, today) {
  if (!missing.length) return { added: 0 };
  const p = path.join(proj.memDir, 'glossary.md');
  const md = readForRewrite(p);
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const existing = new Set(glossaryTerms(proj).map(t => t.toLowerCase()));
  const rows = [];
  for (const m of missing) {
    const term = m.term.replace(/\|/g, '¦').replace(/\r?\n/g, ' ').trim();
    if (!term || existing.has(term.toLowerCase())) continue;
    rows.push(`| ${term} | （待补定义：${m.kind}，${m.files} 个日报文件出现；${today} 反思登记） | ${today} / kom reflect --words |`);
  }
  if (!rows.length) return { added: 0 };
  // 追加位置：glossary 主表（第一张表）的最后一条数据行之后，保持表格连续；找不到则退化为文末。
  // 围栏内行不是真表（示例代码块），跳过——曾把「待补定义」行插进围栏示例里（F-17）；
  // 只认第一张表而非全文件最后一个 | 行，避免插进文件后部的其他表。
  const fence = fenceStates(lines);
  let sepIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (fence[i]) continue;
    if (/^\|[\s:|-]+\|\s*$/.test(lines[i].trim()) && i > 0 && /^\s*\|/.test(lines[i - 1])) { sepIdx = i; break; }
  }
  let at = -1;
  if (sepIdx !== -1) {
    at = sepIdx;
    for (let i = sepIdx + 1; i < lines.length; i++) {
      if (fence[i]) break;
      if (lines[i].trim().startsWith('|')) at = i; else break;
    }
  }
  const insert = rows;
  if (at >= 0) lines.splice(at + 1, 0, ...insert);
  else { lines.push(...insert); }
  let out = lines.join(eol);
  if (!out.endsWith('\n')) out += eol;
  writeText(p, out);
  return { added: rows.length };
}

// ---------- 反思质量度量（--eval，R2；0.0.24 起 schema 2）----------
// 0.0.23 及以前的三个病灶：
//   ① 种子直接取条目正文当查询，检索又是字面子串匹配——等于记忆自己考自己，分数恒满分；
//   ② 每次运行重新生成、覆盖写，分数不具跨版本可比性；
//   ③ 没有负例，成绩只会越考越高。
// v2 三条硬规矩：
//   ① 查询只从**任务侧**取（miss 行 / 日志里点过记忆文件的那句原话 / 接力棒事项），不取目标条目正文；
//   ② 生成即冻结：文件存在就复用，只有 --regen 才重建；
//   ③ 负例由「从未在任何文件里同现」的两段拼成，正确答案是零命中——能抓 OR 化与别名词过宽。
export const EVAL_DEFAULT_FILE = 'local/reflect/eval-queries.json';
export const EVAL_GENERATED_FILE = 'local/reflect/eval-queries.generated.json';
// 度量旧落点：0.0.23 起改写 metrics.jsonl，这里只保留回退读
export const EVAL_LAST_FILE = 'local/reflect/eval-last.json';
export const EVAL_TOP_K = 5;
export const EVAL_SEED_LIMIT = 12;
export const EVAL_SCHEMA = 2;
// 留出集比例：调参/补词只看 train，holdout 只做验收（否则等于拿考卷当练习册）
export const EVAL_HOLDOUT_PCT = 30;
// 查询片段：4–12 字。不发明分词——2-gram 硬切会切出「并两包」这种半词，
// 标点才是天然词边界，所以按标点切句后整段取用，只在段尾截断。
const EVAL_CHUNK_MIN = 4;
const EVAL_CHUNK_MAX = 12;
// 片段出现在 >3 个内容文件里就是通用词（结论/完成/项目），当查询没有区分力
const EVAL_CHUNK_MAX_DF = 3;

// 片段在多少个内容文件里出现过（用小语料算 DF，替代词典）
function evalChunkDf(chunk, corpus) {
  let n = 0;
  for (const t of corpus) if (t.includes(chunk)) n++;
  return n;
}

function evalChunks(text) {
  return String(text)
    .split(/[\s，。；：、,.;:!?！？()（）\[\]{}「」『』“”"'’‘\/|—–·`*#>~＝=]+/u)
    .map(s => s.trim())
    .filter(s => s.length >= EVAL_CHUNK_MIN && s.length <= EVAL_CHUNK_MAX)
    .filter(s => !/^[A-Za-z0-9_.\-/]+$/.test(s)); // 纯 ASCII/路径不是关键词
}

// 从一段任务语言里挑查询词：够长（更具体）+ 出现文件少（更专有）。
// 返回空串表示这段里没有可用词——宁缺毋滥，不拿半词凑数。
function evalPickQueries(text, corpus, n = 2) {
  const scored = [];
  for (const c of evalChunks(text)) {
    const df = evalChunkDf(c, corpus);
    if (df === 0 || df > EVAL_CHUNK_MAX_DF) continue;
    if (scored.some(x => x.c.includes(c) || c.includes(x.c))) continue;
    scored.push({ c, score: c.length * 10 - df });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, n).map(x => x.c);
}

// expect 必须是能验证的落点：既有的 .md 文件名，或确实出现在记忆正文里的短串。
// 否则「miss: 燃料池 → 期望命中 glossary 词条」这种自由文本会被当成期望值，永远判错。
function evalExpectOk(proj, expect, corpus) {
  const e = String(expect || '').trim();
  if (!e) return false;
  const base = path.basename(e);
  if (/\.md$/i.test(base) && exists(path.join(proj.memDir, base))) return true;
  if (e.length > 24) return false;
  const low = e.toLowerCase();
  return corpus.some(t => t.includes(low));
}

// 来源一：真实漏检（miss: <词> → <期望>）——唯一自带 ground truth 的失败样本
function evalCasesFromMiss(proj, limit = 3) {
  const out = [];
  const logDir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse(); } catch { return out; }
  for (const f of files) {
    const md = readText(path.join(logDir, f)) || '';
    for (const line of md.split(/\r?\n/)) {
      const m = line.match(/miss\s*[:：]\s*(.+)$/i);
      if (!m) continue;
      const parts = m[1].split(/→|->/);
      const clean = (s) => String(s || '').replace(/[`「」『』"“”']/g, '').trim().replace(/[。；;，,]$/, '');
      const q = clean(parts[0]);
      const expect = clean(parts[1]);
      if (!q || !expect) continue;
      out.push({ q, expect, src: 'miss' });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// 来源二：日志里点过名的记忆文件——那一句是任务现场语言，期望文件是 agent 自己标注的答案。
// 两者之间没有字面保证，所以分数才可能下降，也才值得下降。
function evalCasesFromLogs(proj, corpus, limit = 4) {
  const out = [];
  const logDir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse(); } catch { return out; }
  const known = new Set([...REFLECT_SCAN_FILES, 'glossary.md']);
  for (const f of files) {
    const md = readText(path.join(logDir, f)) || '';
    for (const line of md.split(/\r?\n/)) {
      const hit = (line.match(/[A-Za-z0-9_\-\u4e00-\u9fa5]+\.md/g) || [])
        .map(x => path.basename(x)).find(x => known.has(x));
      if (!hit) continue;
      if (!evalUsable(line)) continue;
      const q = evalPickQueries(line.replace(/[A-Za-z0-9_\-\u4e00-\u9fa5]+\.md/g, ' '), corpus, 2);
      if (q.length < 2) continue;
      out.push({ q: q.join(' '), expect: hit, src: 'log' });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// 来源三：接力棒事项（canary）——事项原文就在 open-loops.md 里，必命中；
// 它只证明「检索通道可用」，证明不了记忆质量，所以不计入主分。
function evalCasesFromLoops(proj, corpus, limit = 2) {
  const out = [];
  const md = readText(path.join(proj.memDir, 'open-loops.md'));
  if (!md) return out;
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  for (const b of itemBlocks(lines, 0, lines.length)) {
    if (fence[b.idx[0]]) continue;
    if (!/^-\s*\[\s\]/.test(lines[b.idx[0]] || '')) continue;
    if (!evalUsable(b.text)) continue;
    const q = evalPickQueries(b.text.replace(/^-\s*\[\s\]\s*/, ''), corpus, 2);
    if (q.length < 2) continue;
    out.push({ q: q.join(' '), expect: 'open-loops.md', src: 'loops', canary: true });
    if (out.length >= limit) break;
  }
  return out;
}

// 模板占位块不是条目内容：拿它的句子当查询只会产出「一句话说清完成形态」这种套话
function evalUsable(t) {
  const first = String(t).split(/\r?\n/)[0] || '';
  return !isPlaceholderLine(first) && !/YYYY-MM-DD|<[^>\n]{2,}>/.test(t);
}

// 一个文件里的条目块：decisions 按 ### 切，其余按列表项切
function evalEntryBlocks(md, file) {
  const usable = evalUsable;
  if (file === 'decisions.md') {
    return String(md).split(/\r?\n(?=###\s)/).map(s => s.trim())
      .filter(s => s.includes('\n') || s.startsWith('###')).filter(usable);
  }
  const lines = String(md).split(/\r?\n/);
  const fence = fenceStates(lines);
  return itemBlocks(lines, 0, lines.length).filter(b => !fence[b.idx[0]]).map(b => b.text).filter(usable);
}

// 负例（近邻）：两个**不同**内容文件各取一段拼成查询。
// 为什么不是同文件的两条：同一文件里两条条目天然同现，零命中前提根本立不住。
// 不同文件之间才可能「从未同现」；取的是同一主题族的两个落点（决策↔约定、索引↔接力棒），
// 所以仍是近邻而不是无关词。命中即说明匹配跨了单元、或别名词扩展过宽——那是真缺陷。
function evalNegCases(proj, corpus, limit = 2) {
  const out = [];
  const noCo = (a, b) => !corpus.some(t => t.includes(a) && t.includes(b));
  const picksOf = (f) => {
    const md = readText(path.join(proj.memDir, f));
    if (!md) return [];
    // 文件头是模板与用法说明，不是条目内容；那里的句子当查询只会产出「并在新决策里互相引用」这类套话
    const header = md.split(/\r?\n/).slice(0, 20).join('\n').toLowerCase();
    const seen = new Set();
    const picks = [];
    for (const text of evalEntryBlocks(md, f).slice(0, 12)) {
      const c = evalPickQueries(text, corpus, 1)[0];
      if (!c || seen.has(c) || header.includes(c)) continue;
      seen.add(c);
      picks.push(c);
    }
    return picks;
  };
  for (const [fa, fb] of [['decisions.md', 'conventions.md'], ['INDEX.md', 'open-loops.md'], ['decisions.md', 'INDEX.md']]) {
    const A = picksOf(fa);
    const B = picksOf(fb);
    for (const a of A) {
      for (const b of B) {
        if (out.length >= limit) return out;
        if (a.includes(b) || b.includes(a)) continue;
        if (!noCo(a, b)) continue;
        out.push({ q: `${a} ${b}`, neg: true, src: 'neighbor' });
      }
    }
  }
  return out;
}

// 冻结标识：查询集内容的短哈希。跨版本比较先确认「比的是同一套题」。
function evalSetId(cases) {
  const s = JSON.stringify(cases.map(c => [c.q, c.expect || '', c.neg ? 1 : 0]));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// train/holdout 按查询串稳定切分：同一套题在两次运行、两个版本里划分一致
function evalSplitOf(q) {
  let h = 0;
  const s = String(q);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 100 < 100 - EVAL_HOLDOUT_PCT ? 'train' : 'holdout';
}

// 兼容两种格式：旧的手写裸数组，以及 v2 的 {schema, frozenAt, set, cases}
function readEvalSet(p) {
  const raw = readText(p);
  if (!raw) return null;
  let o;
  try { o = JSON.parse(raw); } catch (e) { fail(`查询集不是合法 JSON：${p}（${e.message}）`); }
  const cases = Array.isArray(o) ? o : (o && Array.isArray(o.cases) ? o.cases : null);
  if (!cases || !cases.length) fail(`查询集需为非空数组：${p}`);
  return {
    cases,
    meta: Array.isArray(o) ? { schema: 1, frozenAt: '', set: evalSetId(cases) } : {
      schema: Number(o.schema) || 0,
      frozenAt: String(o.frozenAt || ''),
      set: String(o.set || evalSetId(cases)),
    },
  };
}

function writeEvalSet(p, cases) {
  const meta = { schema: EVAL_SCHEMA, frozenAt: todayStr(), set: evalSetId(cases), note: '生成后冻结：存在即复用，重建用 kom reflect --eval --regen' };
  writeText(p, `${JSON.stringify({ ...meta, cases }, null, 2)}\n`);
  return meta;
}

// 内容文件正文（小写）：既是 DF 语料，也是「从未同现」的判定语料
function evalCorpus(proj) {
  const out = [];
  for (const f of [...REFLECT_SCAN_FILES, 'glossary.md']) {
    const md = readText(path.join(proj.memDir, f));
    if (md) out.push(md.toLowerCase());
  }
  return out;
}

function buildEvalSet(proj) {
  const corpus = evalCorpus(proj);
  const cases = [];
  const seen = new Set();
  const add = (c) => {
    const k = String(c.q || '').toLowerCase().trim();
    if (!k || seen.has(k)) return;
    seen.add(k);
    cases.push(c);
  };
  evalCasesFromMiss(proj, 3).filter(c => evalExpectOk(proj, c.expect, corpus)).forEach(add);
  evalCasesFromLogs(proj, corpus, 4).forEach(add);
  evalCasesFromLoops(proj, corpus, 2).forEach(add);
  // 兜底 canary：任务类样本不足时用术语补位，保证查询集非空（报告会标注主分为 0 条）
  if (cases.length < 4) {
    for (const t of glossaryTerms(proj).slice(0, 4)) add({ q: t, expect: 'glossary.md', src: 'glossary', canary: true });
  }
  evalNegCases(proj, corpus, 2).forEach(add);
  return cases.slice(0, EVAL_SEED_LIMIT);
}

// status 用的覆盖信息：自建/自动生成条数 + 最近两次度量（第二次用来算 delta）。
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

// 命中判定（bench 与 --eval 共用）：expect 匹配文件名/标题，anchor 匹配标题或条目正文。
// 返回 1-based 名次，未进前 k 名返回 0。两处各写一份迟早分叉，单点在这里。
export function rankOf(hits, c, k = EVAL_TOP_K) {
  const idx = (hits || []).slice(0, k).findIndex(h => evalHitOf(h, c));
  return idx < 0 ? 0 : idx + 1;
}

function evalHitOf(h, c) {
  const expect = String(c.expect || '');
  if (expect && !(h.t.label.includes(expect) || h.heading.includes(expect))) return false;
  const anchor = String(c.anchor || '');
  if (!anchor) return true;
  return h.heading.includes(anchor) || String(h.unit.text || '').includes(anchor);
}

// 未命中归因：查询词里哪个在目标文件中根本不存在（补词/改词的对象就是这个）
function evalMissingToken(proj, c, q) {
  const expect = String(c.expect || '').trim();
  if (!/\.md$/i.test(expect)) return '';
  const md = readText(path.join(proj.memDir, path.basename(expect)));
  if (!md) return '';
  const low = md.toLowerCase();
  const missing = q.split(/\s+/).filter(Boolean).filter(k => !low.includes(k.toLowerCase()));
  return missing.length ? missing.join('、') : '';
}

export function cmdEval(proj, args) {
  const explicit = args.options['eval-file'];
  const regen = !!args.flags.regen;
  if (explicit && regen) fail('--eval-file 指向的查询集不会被重建：--regen 只作用于自动生成的查询集');
  let rel = explicit ? String(explicit).replace(/\\/g, '/') : '';
  let source = 'explicit';
  if (!rel) {
    if (readText(path.resolve(proj.memDir, EVAL_DEFAULT_FILE))) { rel = EVAL_DEFAULT_FILE; source = 'user'; }
    else {
      rel = EVAL_GENERATED_FILE;
      source = 'generated';
      const genPath = path.resolve(proj.memDir, rel);
      if (regen || !readText(genPath)) {
        const built = buildEvalSet(proj);
        if (!built.length) {
          info('没有可用查询集：任务侧还没有信号（miss: 行 / 日志里点过记忆文件的原话 / 接力棒事项），也没有可补位的术语');
          console.log('  自建 local/reflect/eval-queries.json（schema 2）：');
          console.log('  {"schema":2,"cases":[{"q":"燃料 账户 口径","expect":"decisions.md"},{"q":"燃料 批次","neg":true}]}');
          console.log(`  expect 匹配命中条目的文件名或标题文本；可选 "anchor"（命中条目必须含该串）、"top"（默认 ${EVAL_TOP_K}）；neg:true 表示应零命中`);
          return;
        }
        writeEvalSet(genPath, built);
      }
    }
  }
  const set = readEvalSet(path.resolve(proj.memDir, rel));
  const cases = set.cases;
  const label = source === 'generated' ? '，自动生成' : source === 'user' ? '，用户自建' : '';
  const frozen = set.meta.frozenAt ? `，冻结于 ${set.meta.frozenAt}` : '';
  const lines = [`# kom reflect --eval — 反思质量度量（${todayStr()}）`, '', `查询集：${rel}（${cases.length} 条${label}${frozen}）`];
  const zero = () => ({ p: 0, t: 0 });
  const agg = { task: zero(), canary: zero(), neg: zero() };
  const bySrc = new Map();
  const bySplit = { train: zero(), holdout: zero() };
  const bump = (b, ok) => { b.t++; if (ok) b.p++; };
  cases.forEach((c, i) => {
    const q = String(c && c.q || '').trim();
    if (!q) { lines.push(`  ${i + 1}. ✗ 用例缺 q：${JSON.stringify(c)}`); return; }
    const split = evalSplitOf(q);
    const k = Number.isFinite(c.top) && c.top > 0 ? c.top : EVAL_TOP_K;
    const { hits } = searchMemory({ proj, kws: q.split(/\s+/).filter(Boolean), scope: c.scope || 'all', all: !!c.all });
    const isCanary = !c.neg && (c.canary || String(c.src) === 'loops' || String(c.src) === 'glossary');
    const bucket = c.neg ? agg.neg : (isCanary ? agg.canary : agg.task);
    const srcKey = String(c.src || (c.neg ? 'neg' : 'manual'));
    if (!bySrc.has(srcKey)) bySrc.set(srcKey, zero());
    if (c.neg) {
      const ok = hits.length === 0;
      bump(bucket, ok); bump(bySrc.get(srcKey), ok); bump(bySplit[split], ok);
      lines.push(ok
        ? `  ${i + 1}. ✓ 「${q}」→ 零命中（应零命中）`
        : `  ${i + 1}. ✗ 「${q}」→ 命中 ${hits.length} 处（应零命中；首个：${hits[0].t.label}｜${hits[0].heading.slice(0, 40)}）`);
      return;
    }
    const expect = String(c.expect || '').trim();
    if (!expect) { lines.push(`  ${i + 1}. ✗ 用例缺 expect：${JSON.stringify(c)}`); return; }
    const rank = rankOf(hits, c, k);
    const ok = rank > 0;
    bump(bucket, ok); bump(bySrc.get(srcKey), ok); bump(bySplit[split], ok);
    if (ok) { lines.push(`  ${i + 1}. ✓ 「${q}」→ ${expect}（第 ${rank} 位）`); return; }
    const lack = evalMissingToken(proj, c, q);
    lines.push(`  ${i + 1}. ✗ 「${q}」→ ${expect}（top ${k} 未命中，共 ${hits.length} 处命中${lack ? `；缺词：${lack} 不在 ${path.basename(expect)}` : ''}）`);
  });
  const rate = (b) => (b.t ? ((b.p / b.t) * 100).toFixed(1) : '—');
  lines.push('');
  if (agg.task.t) lines.push(`任务类（主分）：${agg.task.p}/${agg.task.t}（${rate(agg.task)}%）`);
  else lines.push('任务类（主分）：0 条 —— 本查询集没有任务类用例，分数不代表检索质量（先在 kom log 正文写 miss: <词> → <期望>，或点名记忆文件）');
  if (agg.canary.t) lines.push(`状态类 canary（恒应命中）：${agg.canary.p}/${agg.canary.t}（${rate(agg.canary)}%）`);
  if (agg.neg.t) lines.push(`负例（应零命中）：${agg.neg.p}/${agg.neg.t}（${rate(agg.neg)}%）`);
  else lines.push('负例：0 条 —— 没构造出「从未同现」的片段对，假阳性维度未覆盖');
  const srcParts = [...bySrc.entries()].map(([k, v]) => `${k} ${v.p}/${v.t}`).join(' · ');
  if (srcParts) lines.push(`按来源：${srcParts}`);
  lines.push(`留出集 holdout（${EVAL_HOLDOUT_PCT}%）：${bySplit.holdout.p}/${bySplit.holdout.t} —— 调参只看 train ${bySplit.train.p}/${bySplit.train.t}`);
  if (source === 'generated') lines.push('查询集生成后冻结：改动记忆不会让题面漂移；重建用 --regen（重建后与历史分数不可比）');
  console.log(lines.join('\n'));
  // 落账（M1）：追加而非覆盖。set 是「同一套题」的标识，跨版本比较先比 set。
  try {
    appendMetric(proj, {
      cmd: 'eval', date: todayStr(), source: rel, set: set.meta.set || evalSetId(cases),
      total: cases.length, taskP: agg.task.p, taskT: agg.task.t,
      canaryP: agg.canary.p, canaryT: agg.canary.t, negP: agg.neg.p, negT: agg.neg.t,
      holdP: bySplit.holdout.p, holdT: bySplit.holdout.t,
    });
  } catch { /* 指标落盘失败不阻塞度量输出 */ }
}

// ---------- 漏检重放（--replay，M6 / 补 D-05）----------
// 账本只是关键词热度表的话，复盘仍要人肉逐条试查。重放对每条 miss 重跑 searchMemory：
// 已修复（期望落进前 K 位）/ 仍漏 / 无法重放（期望落不到文件或正文短串）。
// 零 miss 时兜底跑冻结 eval 查询集的任务类用例——列出「当前未召回」，它们是账本的冷启动
// 种子：没有「当初失败」的记录，所以不叫已修复/仍漏。
// 只读 + 只落 metrics：不改写任何记忆、不动版本、不写当日快照。
export function cmdReplay(proj, args) {
  const days = cfgInt(proj, 'reflect.missLedgerDays');
  const topK = cfgInt(proj, 'reflect.replayTopK');
  const scan = {};
  const { total, rows } = findMissRows(proj, days, scan);
  const corpus = evalCorpus(proj);
  const agg = { fixed: 0, still: 0, unplayable: 0, relapse: 0 };
  const lines = [`# kom reflect --replay — 漏检重放（${todayStr()}）`];
  let source = 'miss';
  let queries = rows.length;

  if (rows.length) {
    lines.push('', `输入源：miss 账本（近 ${days} 天 ${total} 条 miss / ${rows.length} 个查询，来自 ${scan.files || 0} 个日报文件）`);
    lines.push(`判定窗口：期望命中排进前 ${topK} 位算已修复（reflect.replayTopK）`);
    for (const g of rows) {
      const relapse = g.dates.length >= 2;
      if (relapse) agg.relapse++;
      const when = `记录于 ${g.dates.join('、')}${relapse ? ` · 复发 ${g.dates.length} 天` : ''}`;
      if (!evalExpectOk(proj, g.expect, corpus)) {
        agg.unplayable++;
        lines.push(`  - 「${g.q}」→ ${g.expect}：无法重放（期望要落 .md 文件名或记忆正文短串）· ${when}`);
        continue;
      }
      const { hits } = searchMemory({ proj, kws: g.q.split(/\s+/).filter(Boolean), scope: 'all' });
      const rank = hits.slice(0, topK).findIndex(h => evalHitOf(h, { expect: g.expect }));
      if (rank >= 0) {
        agg.fixed++;
        lines.push(`  - ✓ 已修复「${g.q}」→ ${g.expect}（第 ${rank + 1} 位）· ${when}`);
      } else {
        agg.still++;
        const lack = evalMissingToken(proj, { expect: g.expect }, g.q);
        lines.push(`  - ✗ 仍漏「${g.q}」→ ${g.expect}（前 ${topK} 未命中，共 ${hits.length} 处${lack ? `；缺词：${lack}` : ''}）· ${when}`);
      }
    }
    const replayable = agg.fixed + agg.still;
    lines.push('', `重放 ${rows.length} 个查询：已修复 ${agg.fixed} / 仍漏 ${agg.still} / 无法重放 ${agg.unplayable}`
      + (replayable ? ` —— 修复率 ${(agg.fixed / replayable * 100).toFixed(0)}%（${agg.fixed}/${replayable}）` : ''));
    lines.push(`复发：${agg.relapse} 个查询隔天再犯（复发率 ${((agg.relapse / rows.length) * 100).toFixed(0)}%）`
      + ' —— 复发率下降 + 修复率上升，才是「记忆在用中变好」的两个信号（§八）');
    if (agg.still) lines.push('仍漏的查询不用重抄：补上词条/别名后，下次重放验证是否修复');
  } else {
    source = 'eval';
    const hasUser = !!readText(path.resolve(proj.memDir, EVAL_DEFAULT_FILE));
    const hasGen = !!readText(path.resolve(proj.memDir, EVAL_GENERATED_FILE));
    if (!hasUser && !hasGen) {
      lines.push('', `输入源：无 —— 近 ${days} 天零 miss 行，也没有冻结查询集（诚实零，不是报错）`);
      lines.push('两条路起账：① kom log 正文写 miss: <词> → <期望文件>（真实失败样本，唯一自带 ground truth）；② kom reflect --eval 生成查询集');
      console.log(lines.join('\n'));
      return;
    }
    const rel = hasUser ? EVAL_DEFAULT_FILE : EVAL_GENERATED_FILE;
    const set = readEvalSet(path.resolve(proj.memDir, rel));
    const task = set.cases.filter(c => c && !c.neg && String(c.q || '').trim() && String(c.expect || '').trim()
      && !(c.canary || String(c.src) === 'loops' || String(c.src) === 'glossary'));
    queries = task.length;
    lines.push('', `输入源：eval 查询集 ${rel}（任务类 ${task.length} 条；miss 账本为零，重放改跑当前状态）`);
    lines.push('这些用例没有「当初失败」的记录，只报当前未召回——它们就是下次 miss 账本的种子');
    let missNow = 0;
    task.forEach((c) => {
      const q = String(c.q).trim();
      const k = Number.isFinite(c.top) && c.top > 0 ? c.top : topK;
      const { hits } = searchMemory({ proj, kws: q.split(/\s+/).filter(Boolean), scope: c.scope || 'all', all: !!c.all });
      const rank = hits.slice(0, k).findIndex(h => evalHitOf(h, c));
      if (rank >= 0) return;
      missNow++; agg.still++;
      const lack = evalMissingToken(proj, c, q);
      lines.push(`  - ✗ 当前未召回「${q}」→ ${c.expect}（top ${k} 未命中${lack ? `；缺词：${lack}` : ''}）`);
    });
    lines.push('', `任务类 ${task.length} 条，当前未召回 ${missNow} 条${task.length ? `（当前可召回 ${task.length - missNow}/${task.length}）` : ''}`);
    lines.push('要把它们变成「当初」：在 kom log 正文写 miss: <词> → <期望>，下次重放才能回答修复率');
  }
  console.log(lines.join('\n'));
  try {
    appendMetric(proj, {
      cmd: 'replay', source, window: days, queries, total,
      fixed: agg.fixed, still: agg.still, unplayable: agg.unplayable, relapse: agg.relapse,
    });
  } catch { /* 指标落盘失败不阻塞重放 */ }
}

// 判噪记录维护：独立于检测/应用，只写 local/（不是记忆层内容变更，不需要 --if-ver 对账）。
// 缺词键（无前缀）落项目表；cross:/dup: 前缀的跨项目与并条候选键落全局表——
// 候选来源是全局视野，否决也应按全局记。列表同时展示两表。
function cmdDismiss(args, proj, opts = {}) {
  const dismiss = (args.options.dismiss || '').trim();
  const undismiss = (args.options.undismiss || '').trim();
  if (args.flags['list-dismissed']) {
    if (dismiss || undismiss) fail('--list-dismissed 不与 --dismiss/--undismiss 同用');
    const projectTerms = proj ? readDismissed(proj) : {};
    const globalTerms = readDismissedAt(globalDismissPath());
    const pKeys = Object.keys(projectTerms).sort();
    const gKeys = Object.keys(globalTerms).sort();
    if (!pKeys.length && !gKeys.length) { info('判噪记录为空：还没有候选被判定为噪声'); return; }
    ok(`已判噪 ${pKeys.length + gKeys.length} 条（这些候选不会再被提名）：`);
    for (const k of pKeys) {
      const v = projectTerms[k] || {};
      console.log(`  - [项目] ${k}（${v.date || '无日期'}${v.reason ? `，${v.reason}` : ''}）`);
    }
    for (const k of gKeys) {
      const v = globalTerms[k] || {};
      console.log(`  - [全局] ${k}（${v.date || '无日期'}${v.reason ? `，${v.reason}` : ''}）`);
    }
    return;
  }
  if (dismiss && undismiss) fail('--dismiss 与 --undismiss 互斥：一次只处理一条');
  const term = dismiss || undismiss;
  if (!term) fail('用法：kom reflect --dismiss <词条或候选键> [--reason <原因>] | --undismiss <…> | --list-dismissed');
  if (dismiss && (args.flags.apply || args.flags.words)) fail('--dismiss 是判噪登记，不与 --apply/--words 同用');
  const globalScope = opts.globalScope || isGlobalScopeKey(term);
  if (globalScope) {
    if (!exists(GLOBAL_HOME)) fail(`全局记忆未初始化（${GLOBAL_HOME}）：先跑 kom init --global 再记录全局候选判噪`);
    lockForCommand(GLOBAL_HOME, 'reflect --dismiss');
  } else {
    if (!proj) fail('缺词判噪需要项目记忆：请在项目内执行；全局候选（cross:/dup: 开头）可在任意目录判噪');
    lockForCommand(proj.memDir, 'reflect --dismiss');
  }
  const tablePath = globalScope ? globalDismissPath() : dismissedPath(proj);
  const terms = readDismissedAt(tablePath);
  const existing = Object.keys(terms).find(k => k.toLowerCase() === term.toLowerCase());
  if (dismiss) {
    if (existing) {
      info(`「${existing}」已在判噪记录中（${terms[existing].date || '无日期'}），未重复写入；要改原因先 --undismiss`);
      return;
    }
    const reason = oneline(args.options.reason || '').trim();
    terms[term] = { date: todayStr(), reason, scope: globalScope ? String(term).split(':')[0] : 'term' };
    writeDismissedAt(tablePath, terms);
    ok(`已判噪：「${term}」${reason ? `（${reason}）` : ''}；下次对应候选不再列出（--undismiss 可撤销）`);
  } else {
    if (!existing) fail(`判噪记录里没有「${term}」；--list-dismissed 查看`);
    delete terms[existing];
    writeDismissedAt(tablePath, terms);
    ok(`已撤销判噪：「${existing}」，下次会重新列为候选`);
  }
  // 缺词判噪立刻回流到全局摘要（M4）：下一次任何项目跑 reflect 就能看到「已在 X 判噪」
  if (!globalScope && proj) {
    try { syncDismissExport(proj); } catch { /* 回流失败不影响判噪本身 */ }
  }
  if (proj) touchActivity(proj);
}

// ---------- 学到的停用词维护（M4：--learn / --unlearn / --list-learned）----------
// 学习表是全局共享状态，写操作必须在全局锁内。三条硬规矩：
//   ① 只能学「已在 ≥N 个项目被判噪」的词——学习不是手写停用词表的后门；
//   ② 学习表不随项目撤销自动失效（人工确认高于自动汇总），但 --list-learned 会显示当前判噪项目数，
//      掉到 0 时明说「可撤销」——不替人做决定，也不让人忘了它为什么还在；
//   ③ 只存词 + 日期 + 来源项目 + 原因（原因由人写，不搬记忆正文）。
function cmdLearned(args) {
  const learn = (args.options.learn || '').trim();
  const unlearn = (args.options.unlearn || '').trim();
  if (!globalMemoryReady()) fail(`全局记忆未初始化（${GLOBAL_HOME} 缺 profile.md）：先跑 kom init --global`);
  if (args.flags['list-learned']) {
    if (learn || unlearn) fail('--list-learned 不与 --learn/--unlearn 同用');
    const doc = readLearned();
    const keys = Object.keys(doc.terms).sort();
    if (!keys.length) {
      info('学到的停用词为空：缺词候选在 ≥2 个项目被判噪后，kom reflect --global 会列出可确认项');
      return;
    }
    const current = new Map(aggregateDismissedTerms().rows.map(r => [r.term.toLowerCase(), r]));
    ok(`已学停用词 ${keys.length} 个（所有项目都不再提名这些缺词候选）：`);
    for (const k of keys) {
      const v = doc.terms[k] || {};
      const cur = current.get(k.toLowerCase());
      const now = cur ? `${cur.count} 个项目` : '0 个项目（判噪已撤销，可 --unlearn）';
      console.log(`  - ${k}（学于 ${v.date || '无日期'}；来源 ${(v.projects || []).join('、') || '-'}；当前判噪 ${now}）`);
    }
    return;
  }
  if (learn && unlearn) fail('--learn 与 --unlearn 互斥：一次只处理一条');
  const term = learn || unlearn;
  if (!term) fail('用法：kom reflect --learn <词> [--reason <原因>] | --unlearn <词> | --list-learned');
  lockForCommand(GLOBAL_HOME, 'reflect --learn');
  const doc = readLearned();
  const existing = Object.keys(doc.terms).find(k => k.toLowerCase() === term.toLowerCase());
  if (learn) {
    const hit = aggregateDismissedTerms().rows.find(r => r.term.toLowerCase() === term.toLowerCase());
    if (!hit) fail(`「${term}」不在判噪摘要里：只有被项目判噪过的词才能学成停用词（先在项目里 kom reflect --dismiss <词>）`);
    if (hit.count < learnedMinProjects()) {
      fail(`「${hit.term}」只有 ${hit.count} 个项目判噪（需 ≥${learnedMinProjects()}）：单项目噪声留在项目表即可，不跨项目生效`);
    }
    if (existing) {
      info(`「${existing}」已在学习表中（${doc.terms[existing].date || '无日期'}），未重复写入；要改原因先 --unlearn`);
      return;
    }
    const reason = oneline(args.options.reason || '').trim();
    const projects = hit.sources.map(s => s.name);
    doc.terms[hit.term] = { date: todayStr(), projects, count: hit.count, reason };
    writeLearnedTable(doc.terms);
    ok(`已学停用词：「${hit.term}」（${hit.count} 个项目判噪：${projects.join('、')}）`);
    info('此后所有项目的 reflect 不再提名该缺词候选；撤销：kom reflect --unlearn <词>');
    return;
  }
  if (!existing) fail(`学习表里没有「${term}」；kom reflect --list-learned 查看`);
  delete doc.terms[existing];
  writeLearnedTable(doc.terms);
  ok(`已撤销学习停用词：「${existing}」，缺词候选会重新提名（若仍有项目判噪）`);
}

// ---------- 反思时机提醒（R3）----------
// 反思没有天然的触发点（不像批次有 close），全靠人记得跑 = 实际不会跑。
// recall/status 这两个必经点读候选区最新快照日期，超 N 天轻推一次；可消音，防狼来了。
export const REFLECT_REMIND_DAYS = 14;
const REFLECT_DISMISS_FILE = '.remind-dismiss.json';

// 最近一次 reflect 的日期（候选区快照文件名即日期）；从未跑过返回 null
export function reflectLastRun(proj) {
  const dir = path.join(proj.memDir, 'local', 'reflect');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return null; }
  return files.length ? files[files.length - 1].slice(0, 10) : null;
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
  try { if (fs.statSync(dismissedPath(proj)).mtimeMs > snapMtime) dismiss = 1; } catch { /* 没有判噪表 */ }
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

export function dismissReflectRemind(proj) {
  writeText(path.join(proj.memDir, 'local', 'reflect', REFLECT_DISMISS_FILE), JSON.stringify({ ts: Date.now(), cmd: 'reflect --stale-ok' }));
}

// 给 recall/status 的提示文本：无需提示时返回 null。
// M0-d：14 天定时器改为事件驱动——没有新条目 / 新判噪 / 新 miss 就零提醒。
// 定时器的失败模式是「连续两周没变化也照催」，催到第三次就被无视，真信号一起被无视。
export function reflectReminder(proj) {
  if (!proj || reflectRemindDismissed(proj)) return null;
  const last = reflectLastRun(proj);
  if (!last) return '本项目还没跑过 kom reflect（深度反思）：批次关闭后或每周跑一次，候选只报告、处置归 agent';
  const gap = daysBetween(last, todayStr());
  const sig = reflectSignalSince(proj);
  if (!sig || !sig.total) return null; // 无新信号：不按天数催
  if (gap === 0 && !sig.strong) return null; // 当天已跑且只是条目微动：不一天催两次
  const parts = [];
  if (sig.changed) parts.push(`记忆条目改动 ${sig.changed} 个文件`);
  if (sig.dismiss) parts.push('新增判噪');
  if (sig.miss) parts.push(`新增 miss ${sig.miss} 条`);
  return `距上次 kom reflect ${gap} 天（${last}），期间${parts.join('、')}：有新信号才值得再跑一次（kom reflect；--stale-ok 消音 ${REFLECT_REMIND_DAYS} 天）`;
}

// 全局层反思（--global，G3）：把项目层三检测器作用于 profile / coding-style / toolchain。
// 只报告不自动改写——全局层是跨项目共享状态、写频数周级，自动改比漏改危险；
// 语义层口径也不同：只认跨项目稳定的知识，项目专属内容应降级回项目层。
// 跨项目判噪回流段（M4）：扫了多少必须写出来——「没有要回流的词」与「一个项目都没导出」是两件事
function crossDismissLines(cross) {
  const { rows, reached = 0, scanned, learnedCount } = cross;
  const out = [
    `跨项目判噪回流：${rows.length} 个词在 ≥${learnedMinProjects()} 个项目被判噪`
    + `（已导出 ${scanned.projects} 个项目摘要 / ${scanned.entries} 条判噪记录；确认后进学习停用词，所有项目不再提名）`,
  ];
  if (!rows.length) {
    if (reached) out.push(`  （无待确认项：${reached} 个词已达门槛，已全部学过——--list-learned 查看）`);
    else if (scanned.projects) out.push(`  （无：单项目判噪留在项目表，够 ${learnedMinProjects()} 个项目才回流）`);
    else out.push('  （无：还没有项目导出判噪摘要——先在各项目跑一次 kom reflect）');
  }
  for (const r of rows.slice(0, 10)) {
    const src = r.sources.map(s => `${s.name}${s.date ? ` ${s.date}` : ''}`).join('、');
    out.push(`  - ${r.term}（${r.count} 个项目：${src}）`);
    const arg = /\s/.test(r.term) ? `"${r.term}"` : r.term;
    out.push(`    确认噪声：kom reflect --learn ${arg} --reason "<为什么是噪声>"`);
  }
  if (rows.length > 10) out.push(`  …另有 ${rows.length - 10} 个未逐条列出`);
  if (learnedCount) out.push(`已学停用词 ${learnedCount} 个（kom reflect --list-learned 查看；--unlearn <词> 撤销）`);
  return out.join('\n');
}

export function cmdReflectGlobal() {
  if (!exists(GLOBAL_HOME)) fail(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
  const files = GLOBAL_CONTENT_FILES;
  const scan = { dup: newScanBucket(), stale: newScanBucket(), global: newScanBucket() };
  const dups = findDuplicateGroupsIn(GLOBAL_HOME, files, scan.dup);
  const stale = findStalePendingIn(GLOBAL_HOME, files, scan.stale, cfgInt(null, 'reflect.staleDays'));
  const tl = scanGlobalTimeliness(scan.global);
  const cross = crossDismissCandidates();
  const scanText = `扫描量：重复结论 ${scan.dup.files} 文件/${scan.dup.entries} 条目 · 待确认老化 ${scan.stale.files}/${scan.stale.entries}`
    + ` · 全局时效 ${scan.global.files} 文件/${scan.global.entries} 条目`
    + ` · 判噪摘要 ${cross.scanned.projects} 项目/${cross.scanned.entries} 词`;
  const lines = [`# kom reflect --global — 全局层反思候选（${todayStr()}）`, '', `全局目录：${GLOBAL_HOME}`, scanText];
  if (!dups.length && !stale.length && !tl.pending.length && !tl.expired.length && !cross.rows.length) {
    // 零候选时也要交代回流账（导出过多少 / 学了多少）——否则「全都学过了」与「没跑」长得一样
    if (cross.learnedCount || cross.scanned.projects) {
      lines.push('');
      lines.push(crossDismissLines(cross));
    }
    lines.push('');
    lines.push('无候选：全局层未发现重复结论 / 待确认老化 / 时效问题 / 跨项目判噪回流（零候选 ≠ 零扫描，见上行扫描量）。');
    console.log(lines.join('\n'));
    return;
  }
  lines.push('');
  lines.push(`重复结论条目：${dups.length} 组（人工并条：同文多条保留最新一条，旧条目标 [已废弃]）`);
  for (const g of dups.slice(0, 10)) {
    lines.push(`  - ${g.file} ${g.items.map(it => `行 ${it.line}${it.date ? `（${it.date}）` : ''}`).join(' 与 ')}：「${g.key.slice(0, 60)}」`);
  }
  lines.push(`[待确认] 超 ${cfgInt(null, 'reflect.staleDays')} 天：${stale.length} 条`);
  for (const s of stale.slice(0, 10)) lines.push(`  - ${s.file}:${s.line}（${s.date}，${s.days} 天前）${s.text}`);
  lines.push(`时效：[待验证] 超 ${timelinessDays()} 天 ${tl.pending.length} 条；[已过期] 悬空 ${tl.expired.length} 条；[已验证] ${tl.verified} 条`);
  for (const p of tl.pending.slice(0, 5)) lines.push(`  - 待验证 ${p.file}:${p.line}（${p.date}，${p.days} 天前）`);
  for (const e of tl.expired.slice(0, 5)) lines.push(`  - 悬空 ${e.file}:${e.line} → 见 ${e.target || '（空）'}`);
  lines.push('');
  lines.push(crossDismissLines(cross));
  lines.push('');
  lines.push('全局层只报告不自动改写（跨项目共享状态）：重复条目人工并条；过期条目按 memory-hygiene 补 [已过期 → 见 X]；项目专属内容降级回项目层');
  console.log(lines.join('\n'));
}

export function cmdReflect(args) {
  const apply = !!args.flags.apply;
  const words = !!args.flags.words;
  if (args.flags.global) {
    if (apply || words || args.options.dismiss || args.options.undismiss || args.options.learn || args.options.unlearn
      || args.flags['list-dismissed'] || args.flags['list-learned'] || args.flags.eval || args.flags.replay) {
      fail('--global 只出报告：不与 --apply / --words / --dismiss / --learn / --eval / --replay 同用（全局层不自动改写）');
    }
    cmdReflectGlobal();
    return;
  }
  if (args.flags['stale-ok']) {
    const proj = requireProject();
    if (apply || words || args.flags.replay) fail('--stale-ok 只消音提醒，不跑检测或重放；要检测请去掉 --stale-ok');
    lockForCommand(proj.memDir, 'reflect --stale-ok');
    dismissReflectRemind(proj);
    ok(`反思提醒已消音 ${REFLECT_REMIND_DAYS} 天（写入新快照自然恢复提醒周期）`);
    return;
  }
  if (args.flags.cold) {
    // 条目生命周期（M9）：只读查询 + 只落指标；与其他改写/度量模式互斥（同 --replay 的待遇）
    const proj = requireProject();
    if (apply || words || args.flags.eval || args.flags.replay || args.flags.assert || args.flags.global) {
      fail('--cold 是条目生命周期查询，不与 --apply/--words/--eval/--replay/--assert/--global 同用');
    }
    if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) fail('--cold 不与 --dismiss/--undismiss/--list-dismissed 同用');
    if (args.options.learn || args.options.unlearn || args.flags['list-learned']) fail('--cold 不与 --learn/--unlearn/--list-learned 同用');
    cmdCold(proj, args);
    return;
  }
  if (args.flags.assert) {
    // 断言冒烟（M10）：只读验证 + 只落指标；失败断言只提案不落笔
    const proj = requireProject();
    if (apply || words || args.flags.eval || args.flags.replay || args.flags.cold || args.flags.global) {
      fail('--assert 是断言冒烟，不与 --apply/--words/--eval/--replay/--cold/--global 同用');
    }
    if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) fail('--assert 不与 --dismiss/--undismiss/--list-dismissed 同用');
    if (args.options.learn || args.options.unlearn || args.flags['list-learned']) fail('--assert 不与 --learn/--unlearn/--list-learned 同用');
    cmdAssert(proj);
    return;
  }
  if (words && !apply) fail('--words 需与 --apply 同用（kom reflect --apply --words）；单独 --words 容易误以为只是预览');
  if (args.flags.replay) {
    const proj = requireProject();
    if (apply || words) fail('--replay 是漏检重放（只读），不与 --apply/--words 同用');
    if (args.flags.eval) fail('--replay 与 --eval 二选一：前者重放漏检账本，后者跑全套质量度量');
    if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) fail('--replay 不与 --dismiss/--undismiss/--list-dismissed 同用');
    if (args.options.learn || args.options.unlearn || args.flags['list-learned']) fail('--replay 不与 --learn/--unlearn/--list-learned 同用');
    cmdReplay(proj, args);
    return;
  }
  if (args.flags.eval) {
    const proj = requireProject();
    if (apply || words || args.flags.replay) fail('--eval 是度量，不与 --apply/--words/--replay 同用');
    cmdEval(proj, args);
    return;
  }
  const rawDismiss = (args.options.dismiss || args.options.undismiss || '').trim();
  const dismissGlobal = isGlobalScopeKey(rawDismiss);
  if (args.options.learn || args.options.unlearn || args.flags['list-learned']) {
    if (apply || words) fail('--learn/--unlearn 是学习停用词维护，不与 --apply/--words 同用');
    if (args.options.dismiss || args.options.undismiss) fail('--learn/--unlearn 不与 --dismiss/--undismiss 同用：先判噪，够项目数再学');
    cmdLearned(args);
    return;
  }
  if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) {
    // 全局候选键（cross:/dup:）不要求项目层；列表在任意目录都能看两表
    const proj = (dismissGlobal || args.flags['list-dismissed']) ? findProject(CWD) : requireProject();
    cmdDismiss(args, proj, { globalScope: dismissGlobal });
    return;
  }
  const proj = requireProject();
  if (apply) {
    // 写路径：与 focus/log 同一写锁 + 写前对账契约（非本机 lastver 先过 host 闸，F-03）
    lockForCommand(proj.memDir, 'reflect');
    assertVersionForWrite(proj, args.options['if-ver']);
  }
  const scan = {
    dup: newScanBucket(), stale: newScanBucket(), missing: newScanBucket(), miss: newScanBucket(),
    cold: newScanBucket(), supersede: newScanBucket(),
  };
  const dups = findDuplicateGroups(proj, scan.dup);
  const stale = findStalePending(proj, scan.stale);
  const missing = findMissingTerms(proj, scan.missing);
  const missed = findMissLedger(proj, undefined, scan.miss);
  const supersede = findSupersedeGaps(proj, scan.supersede);
  // 条目生命周期（M9）：冷条目是信息段不是行动候选，不进零候选分支与候选总数
  const life = scanEntryLifecycle(proj, scan.cold);
  const dismissedCount = Object.keys(readDismissed(proj)).length;
  // 重放闭环（M6）：报告漏检段带上次重放结果（无则提示命令）
  const lastReplay = readMetrics(proj, 0).filter(o => o && o.cmd === 'replay').pop() || null;
  // 判噪回流（M4）：把本项目判噪词表刷新进全局摘要（中心聚合只读这份摘要，不读别人的 local/）。
  // 尽力而为：全局未初始化或抢不到锁都只是本轮不回流，判噪本身已落项目表。
  try { syncDismissExport(proj); } catch { /* 回流失败不影响反思 */ }
  const report = buildReport(dups, stale, missing, dismissedCount, missed, scan, {
    staleDays: cfgInt(proj, 'reflect.staleDays'),
    missDays: cfgInt(proj, 'reflect.missLedgerDays'),
    lastReplay,
    lifecycle: life,
    supersede,
  });
  console.log(report);
  // 读取失败不静默消失（F-16）：有跳过的文件时显式交代，「0 候选」与「没读到」可分
  const unreadableScanned = (scan.dup.unreadable || 0) + (scan.stale.unreadable || 0) + (scan.missing.unreadable || 0);
  if (unreadableScanned) warn(`反思扫描跳过 ${unreadableScanned} 个读取失败的文件——「0 候选」不含这些文件，先修复权限/占用再跑`);
  // 指标账本（M1）：候选数与扫描量都要留史——只留当日快照答不了「这一版比上一版好吗」
  try {
    appendMetric(proj, {
      cmd: 'reflect',
      dup: dups.length, stale: stale.length, missing: missing.terms.length, miss: missed.total,
      cold: life.cold.length, supersede: supersede.length,
      learnedSkipped: missing.learnedSkipped,
      scanned: {
        dup: scan.dup.files || 0, stale: scan.stale.files || 0,
        missing: scan.missing.files || 0, miss: scan.miss.files || 0,
        supersede: scan.supersede.files || 0,
      },
    });
  } catch { /* 指标落盘失败不阻塞反思 */ }

  // 候选区快照（local/ 不入 git、不入 MEMVER；当日重跑覆盖刷新）
  const reflectDir = path.join(proj.memDir, 'local', 'reflect');
  writeText(path.join(reflectDir, `${todayStr()}.md`), `${report}\n`);

  if (!apply) {
    noteVer(proj, 'read', 'reflect');
    return;
  }
  if (!dups.length && !words) {
    ok('无重复结论条目可合并（--apply 未做任何改动）');
    return;
  }
  // 无跨文件事务（与 tidy 同边界）：逐文件原子写，中途失败已落盘的标记不回滚，重跑幂等
  const { marked, touched } = applyMergeDuplicates(proj, dups, todayStr());
  const wordsNote = words ? applyAppendMissingTerms(proj, missing.terms, todayStr()) : { added: 0 };
  if (marked > 0) {
    appendLog(proj, '## 完成', `- ${nowTime()} kom reflect --apply 废弃重复结论 ${marked} 组（${touched.join('、')}，保留各组最新一条）`);
  }
  ok(`已废弃 ${marked} 组重复结论的旧条目：${touched.join('、')}${freshVerNote(proj)}`);
  if (words) {
    if (wordsNote.added > 0) ok(`glossary 已登记 ${wordsNote.added} 个「待补定义」词条（定义需 agent 撰写补全）`);
    else info('缺词候选均已在 glossary 中或无可登记词条，未追加');
  } else if (missing.terms.length) {
    info(`另有 ${missing.terms.length} 个缺词候选，需补词时跑 kom reflect --apply --words`);
  }
  if (stale.length) info(`另有 ${stale.length} 条 [待确认] 超 ${cfgInt(proj, 'reflect.staleDays')} 天，需人工裁定（未自动改写）`);
  touchActivity(proj);
  noteVer(proj, 'write', 'reflect');
}
