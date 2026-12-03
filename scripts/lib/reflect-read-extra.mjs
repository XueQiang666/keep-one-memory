// reflect-read-extra.mjs — reflect 的检测器只读面（CR-6）
// 为什么不并进 reflect-read.mjs：缺词检测要读判噪表与跨项目学习表（learned.mjs），
// 而 learned 自身依赖 lock——并进去会让 recall 的开场面重新传递依赖写锁层。
// 本文件承接「只读但依赖面更宽」的检测器（重复 / 老化 / 缺词），供 improve 与 reflect 共用；
// 依赖面在 groups-e 组 117 的只读层表里逐条登记。
// 不写文件、不取锁：写侧应用（--apply / 判噪落盘）仍在 reflect.mjs。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, isPlaceholderLine, oneline, readForRewrite, readText, todayStr } from './base.mjs';
import { projectDismissPath, readDismissedAt } from './candidates.mjs';
import { cfgInt, cfgList } from './config.mjs';
import { learnedSet, otherProjectDismissals } from './learned.mjs';
import { normalize } from './normalize.mjs';
import { fenceStates, glossaryCollectedTerms, itemBlocks, searchUnits, sectionBounds, supersedesTargets, unitFingerprint } from './markdown.mjs';
import { REFLECT_SCAN_FILES } from './reflect-read.mjs';

// ---------- 反思候选检测（确定性子集）----------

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

// 单文件条目盘点：fence 内、占位行、过短键（<6 码点）不算条目。
// R7-05：解析核心收成 scanFileItemsParsed（吃已解析的 md/lines/fence），快照与直读两路共用。
function scanFileItemsParsed(f, md, lines, fence, { adr = false } = {}) {
  const byKey = new Map();
  if (adr && f === 'decisions.md') {
    for (const unit of searchUnits(md, { adr: true })) {
      if (unit.type !== 'adr') continue;
      const key = reflectEntryKey(unit.text);
      if (key.length < 6) continue;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push({ file: f, idx: [unit.start - 1], line: unit.start, raw: unit.text,
        date: entryDate(unit.text), type: 'adr' });
    }
    return byKey;
  }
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

function scanFileItems(memDir, f, { adr = false } = {}) {
  const md = readForRewrite(path.join(memDir, f));
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  return scanFileItemsParsed(f, md, lines, fence, { adr });
}

// ---------- R7-05：单次 reflect 的共享解析快照 ----------
// 此前同一份扫描文件被 dup / stale / supersede / lifecycle 各读一遍：4 文件 × 5 检测器
// ≈ 20 次 read + 20 次 split + 10 次 fence/块解析。快照由调用方（runProjectReflect）构建
// 一次，检测器可选传入；不传时走原直读路径（improve / 全局层 / ui 的既有调用零改动）。
// 快照契约（鸭子类型，lifecycle 不 import 本模块）：text(f) / fence(f) / items(f, adr) /
// units(f) / unreadable(f) / failed()。读取失败（权限、占用等）必须与「文件不存在」分开：
// 前者记 error 并让调用方的 scan.unreadable 可计数，后者 readForRewrite 返回 null 正常跳过。
// 旧实现把异常一并吞成 md=null，快照类检测器读到「不存在」就 continue，报告于是输出误导性的
// 「零候选」——文件根本没读到（CR-009）。
export function buildReflectSnapshot(memDir, files = REFLECT_SCAN_FILES) {
  const cache = new Map();
  const fileOf = (f) => {
    let s = cache.get(f);
    if (s === undefined) {
      let md = null;
      let error = null;
      try { md = readForRewrite(path.join(memDir, f)); } catch (e) { md = null; error = e; }
      s = {
        md,
        error,
        lines: md === null ? null : md.split(/\r?\n/), fence: null, items: null, itemsAdr: null, units: null,
      };
      cache.set(f, s);
    }
    return s;
  };
  const snap = {
    text(f) { return fileOf(f).md; },
    // 只有读取失败才算 unreadable；文件不存在（ENOENT）由 readForRewrite 返回 null，不计数。
    unreadable(f) { return !!fileOf(f).error; },
    failed() {
      return [...cache.entries()]
        .filter(([, s]) => !!s.error)
        .map(([file, s]) => ({ file, message: String(s.error && s.error.message || s.error) }));
    },
    fence(f) {
      const s = fileOf(f);
      if (s.md === null) return null;
      if (!s.fence) s.fence = fenceStates(s.lines);
      return s.fence;
    },
    items(f, adr = false) {
      const s = fileOf(f);
      if (s.md === null) return null;
      const key = adr ? 'itemsAdr' : 'items';
      if (!s[key]) s[key] = scanFileItemsParsed(f, s.md, s.lines, snap.fence(f), { adr });
      return s[key];
    },
    units(f) {
      const s = fileOf(f);
      if (s.md === null) return null;
      if (!s.units) s.units = searchUnits(s.md, { adr: f === 'decisions.md' });
      return s.units;
    },
  };
  return snap;
}

// ---------- 扫描量（M0-b）----------
// 每个检测器都要能回答「扫了多少」，否则零候选与检测器失灵在输出上完全一样。
// 统一形状 { files, entries }；由调用方建桶、检测器累加，报告无条件打印。
export function newScanBucket() {
  return { files: 0, entries: 0 };
}

// 重复结论：同文件内归一化后全文一致的条目组（≥2 条）
export function findDuplicateGroups(proj, scan = null, snapshot = null) {
  return findDuplicateGroupsIn(proj.memDir, REFLECT_SCAN_FILES, scan, snapshot);
}

// 文件列表可变版本：项目层用 REFLECT_SCAN_FILES，全局层用 GLOBAL_CONTENT_FILES
export function findDuplicateGroupsIn(memDir, files, scan = null, snapshot = null) {
  const groups = [];
  for (const f of files) {
    let byKey;
    // 读失败不静默消失（Q1-02 / F-16）：计入 scan.unreadable，「0 候选」与「文件读不到」可分；
    // 快照路径的读失败已在构建时按 readText 口径归 null（见 buildReflectSnapshot），此处走 continue
    if (snapshot) {
      byKey = snapshot.items(f, true);
      if (byKey === null) {
        if (scan && snapshot.unreadable(f)) scan.unreadable = (scan.unreadable || 0) + 1;
        continue;
      }
    } else {
      if (!readText(path.join(memDir, f))) continue;
      try { byKey = scanFileItems(memDir, f, { adr: true }); } catch { if (scan) scan.unreadable = (scan.unreadable || 0) + 1; continue; }
    }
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
export function findStalePending(proj, scan = null, snapshot = null) {
  return findStalePendingIn(proj.memDir, REFLECT_SCAN_FILES, scan, cfgInt(proj, 'reflect.staleDays'), snapshot);
}

export function findStalePendingIn(memDir, files, scan = null, days = null, snapshot = null) {
  const staleDays = days ?? cfgInt(null, 'reflect.staleDays');
  const out = [];
  for (const f of files) {
    let byKey;
    // 读失败不静默消失（Q1-02 / F-16）：计入 scan.unreadable；快照路径要区分
    // 「文件不存在」与「读取失败」，后者由 snapshot.unreadable(f) 判定（CR-009）。
    if (snapshot) {
      byKey = snapshot.items(f);
      if (byKey === null) {
        if (scan && snapshot.unreadable(f)) scan.unreadable = (scan.unreadable || 0) + 1;
        continue;
      }
    } else {
      if (!readText(path.join(memDir, f))) continue;
      try { byKey = scanFileItems(memDir, f); } catch { if (scan) scan.unreadable = (scan.unreadable || 0) + 1; continue; }
    }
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

// ---------- 判噪表读侧（--dismiss / --undismiss 的消费端）----------
// 判噪表读写单点在 candidates.mjs；这里只保留读与路径别名，写侧别名留在 reflect.mjs。
export function dismissedPath(proj) {
  return projectDismissPath(proj);
}

export function readDismissed(proj) {
  return readDismissedAt(projectDismissPath(proj));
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
    // 目录里列出的文件读不到（权限/占用）不是「不存在」：计入 unreadable（CR-009 直读类路径）。
    // 同时留下文件名：日志会被缺词与漏检两条路径各读一次，汇总时必须去重，不能算成两份。
    // readText 返回 null 才表示读失败；空文件是合法的零条日志，不算不可读。
    if (md === null) {
      if (scan) {
        scan.unreadable = (scan.unreadable || 0) + 1;
        (scan.unreadableFiles ||= []).push(f);
      }
      continue;
    }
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
  // F-25：已收录 = 术语名 + 别名；定义正文里偶然出现的词不算收录（否则短词会被永久抑制）。
  const collected = glossaryCollectedTerms(proj);
  if (scan) scan.entries = asciiFiles.size + quotedFiles.size;
  const out = [];
  let learnedSkipped = 0;
  const push = (t, set, kind) => {
    const lower = t.toLowerCase();
    if (collected.has(lower) || dismissed.has(lower)) return;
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

// ---------- 待沉淀经验候选（HM-03）----------
// 同一标识符在 ≥ expMinDays 个不同日期的「结论 / 踩坑」里重复出现，且 conventions 的
// 「经验 / 反模式」分区尚未收录 → 列候选。只报告不写入：经验条目需要「适用/做法/边界/置信度」
// 四段语义，机械写只会造噪音（与 assertions 第三态同一纪律：不知道内容就不落盘）。
// 标识符只认反引号里的文件名/字段/模块与裸错误码：普通英文词不进城（否则全是「test」「build」）。
const EXP_TOKEN_RE = /^[A-Za-z][A-Za-z0-9_.-]{2,}$/;
const expTokenWorthy = (v) => EXP_TOKEN_RE.test(v) && (/[._-]/.test(v) || /[A-Z]/.test(v.slice(1)) || /^E[A-Z]+$/.test(v));

export function findExperienceCandidates(proj, scan = null) {
  const logDir = path.join(proj.memDir, 'log');
  const days = cfgInt(proj, 'reflect.expCandidateDays');
  const minDays = cfgInt(proj, 'reflect.expMinDays');
  const cap = 10;
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return { total: 0, items: [] }; }
  const today = todayStr();
  const recent = files.filter(f => daysBetween(f.slice(0, 10), today) <= days);
  if (scan) scan.files = recent.length;

  // 已收录判定与提取同尺：经验分区正文做归一化后包含该 token 即算收录。
  // 同名分区可能不止一个（模板样例 + 后来追加），逐段收集，只认第一个会漏判。
  const conv = readText(path.join(proj.memDir, 'conventions.md'));
  const expText = (() => {
    if (!conv) return '';
    const lines = conv.split(/\r?\n/);
    const parts = [];
    for (let i = 0; i < lines.length; i++) {
      if (!/^##\s*经验/.test(lines[i])) continue;
      const sec = sectionBounds(lines.slice(i), /^##\s*经验/);
      if (!sec) continue;
      parts.push(lines.slice(i + sec.start, i + sec.end).join('\n'));
      i += Math.max(sec.end - 1, 0);
    }
    return parts.join('\n');
  })();
  // 收录判定按「词元」而非子串：`includes` 会让 `prefs` 命中 `prefs.mjs` 的收录，
  // 把同名短标识符永久判成「已收录」。经验正文里 token 两侧多是中文（无空格），
  // 所以用「非 token 字符」切分（中文即分隔符），而不是按空白切。
  const collected = new Set(
    normalize(expText).split(/[^a-z0-9_.-]+/).filter(Boolean),
  );

  const map = new Map(); // token(lower) -> { token, dates:Set, evidence:[{day,text}] }
  let scanned = 0;
  for (const f of recent) {
    const md = readText(path.join(logDir, f));
    if (md === null) continue;
    const day = f.slice(0, 10);
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    let sec = '';
    lines.forEach((line, i) => {
      if (fence[i]) return;
      if (/^##\s/.test(line)) { sec = /^##\s*结论/.test(line) ? 'lesson' : ''; return; }
      if (sec !== 'lesson') return;
      const m = line.match(/^-\s+(.*\S)/);
      if (!m) return;
      const text = m[1];
      const tokens = new Set();
      for (const t of text.matchAll(/`([^`\n]{2,60})`/g)) {
        const v = t[1].trim();
        if (expTokenWorthy(v)) tokens.add(v);
      }
      for (const t of text.matchAll(/\bE[A-Z]{2,}\b/g)) tokens.add(t[0]);
      if (!tokens.size) return;
      scanned++;
      for (const t of tokens) {
        // 已收录只跳过这一个 token，不能 return：同一行里常并列多个标识符，
        // 提前退出会把「已收录一个」放大成「整行的新信号全丢」。
        if (collected.has(normalize(t))) continue;
        const key = t.toLowerCase();
        if (!map.has(key)) map.set(key, { token: t, dates: new Set(), evidence: [] });
        const e = map.get(key);
        e.dates.add(day);
        if (e.evidence.length < 2 && !e.evidence.some(x => x.text === text)) e.evidence.push({ day, text });
      }
    });
  }
  if (scan) scan.entries = scanned;
  const items = [...map.values()]
    .filter(x => x.dates.size >= minDays)
    .sort((a, b) => b.dates.size - a.dates.size || a.token.localeCompare(b.token))
    .slice(0, cap)
    .map(x => ({ token: x.token, days: [...x.dates].sort(), evidence: x.evidence }));
  return { total: items.length, items };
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

export function findSupersedeGaps(proj, scan = null, snapshot = null) {
  const byFile = new Map();
  for (const f of REFLECT_SCAN_FILES) {
    const md = snapshot ? snapshot.text(f) : readText(path.join(proj.memDir, f));
    if (!md) {
      if (scan && snapshot && snapshot.unreadable(f)) scan.unreadable = (scan.unreadable || 0) + 1;
      continue;
    }
    const units = (snapshot ? snapshot.units(f) : searchUnits(md, { adr: f === 'decisions.md' })).map(u => ({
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
