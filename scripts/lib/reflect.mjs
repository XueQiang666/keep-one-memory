// reflect.mjs — kom reflect v1：确定性反思（检测 + 机械应用）
// 选型复议（docs/plan/2026-11-15-memory-vision-vs-infra-review.md）R2 卡。
// 定位：脚本只做确定性检测与机械应用，不调用模型、不自动裁定冲突、不删除条目；
// 深度反思的语义判断（该问谁、该补什么定义）由 agent 在候选报告上处置。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, eolOf, fail, info, isPlaceholderLine, nowTime, ok, oneline, readForRewrite, readText, todayStr, warn, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { fenceStates, glossaryTerms, itemBlocks } from './markdown.mjs';
import { assertVersion, freshVerNote, noteVer, readLastVer } from './memory.mjs';
import { requireProject } from './project.mjs';
import { touchActivity } from './registry.mjs';
import { appendLog } from './loops.mjs';

// ---------- 反思候选检测（确定性子集）----------

// 参与条目级扫描的共享文件（glossary 是表格、log 是轨迹，不在此列；归档是历史，不翻旧账）
const REFLECT_SCAN_FILES = ['INDEX.md', 'decisions.md', 'conventions.md', 'open-loops.md'];
// [待确认] 老化阈值：与 memory-hygiene 的「超过 7 天必须问掉」同源，这里取 14 天双周节奏
export const REFLECT_STALE_DAYS = 14;
// 缺词候选阈值：ASCII 词 ≥3 个日报文件出现；「」引用术语 ≥2 个日报文件出现
export const REFLECT_TOKEN_MIN_FILES = 3;
export const REFLECT_QUOTED_MIN_FILES = 2;
export const REFLECT_MISSING_CAP = 15;
// 通用词与工程杂词不进候选（glossary 模板本就要求「通用技术名词不进此表」）
const REFLECT_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'not', 'are', 'was', 'have', 'has', 'had',
  'but', 'all', 'can', 'out', 'get', 'one', 'two', 'new', 'now', 'old', 'see', 'way', 'who', 'its',
  'his', 'her', 'him', 'yes', 'yet', 'did', 'how', 'why', 'per', 'via', 'use', 'used',
  'http', 'https', 'localhost', 'www', 'com', 'cn', 'org', 'md', 'json', 'yaml', 'yml', 'todo',
  'fix', 'feat', 'chore', 'docs', 'test', 'tests', 'echo', 'true', 'false', 'null', 'const',
]);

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

// 重复结论：同文件内归一化后全文一致的条目组（≥2 条）
export function findDuplicateGroups(proj) {
  const groups = [];
  for (const f of REFLECT_SCAN_FILES) {
    const p = path.join(proj.memDir, f);
    if (!readText(p)) continue;
    let byKey;
    try { byKey = scanFileItems(proj.memDir, f); } catch { continue; }
    for (const [key, items] of byKey) {
      if (items.length >= 2) groups.push({ file: f, key, items });
    }
  }
  return groups;
}

// [待确认] 老化：带日期且超过阈值天数的条目（需人工裁定，永不自动改写）
export function findStalePending(proj) {
  const out = [];
  for (const f of REFLECT_SCAN_FILES) {
    const p = path.join(proj.memDir, f);
    if (!readText(p)) continue;
    let byKey;
    try { byKey = scanFileItems(proj.memDir, f); } catch { continue; }
    for (const items of byKey.values()) {
      for (const it of items) {
        if (!it.raw.includes('[待确认')) continue;
        if (!it.date) continue;
        const days = daysBetween(it.date, todayStr());
        if (days > REFLECT_STALE_DAYS) {
          out.push({ file: f, line: it.line, date: it.date, days, text: oneline(it.raw).slice(0, 80) });
        }
      }
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

// ---------- 判噪留痕（--dismiss / --undismiss）----------
// 语义层判定某候选是噪声后落这里，下次不再重复提——没有留痕的反思会越用越吵：
// 同一批噪声每次重提，第三次起人就开始无视整份报告，真候选也被跳过。
// 只写 local/（不入 git、不入 MEMVER），记录原因与日期，可撤销。
const DISMISS_FILE = 'dismissed.json';

export function dismissedPath(proj) {
  return path.join(proj.memDir, 'local', 'reflect', DISMISS_FILE);
}

export function readDismissed(proj) {
  const raw = readText(dismissedPath(proj));
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    return o && typeof o.terms === 'object' && o.terms ? o.terms : {};
  } catch { return {}; }
}

function writeDismissed(proj, terms) {
  writeText(dismissedPath(proj), `${JSON.stringify({ updated: todayStr(), terms }, null, 2)}\n`);
}

// 缺词候选：ASCII 标识符（≥3 个日报文件）与「」引用术语（≥2 个日报文件），
// 且尚未出现在 glossary.md 中。纯候选清单，供 agent 评估补词，不自动落表。
export function findMissingTerms(proj) {
  const logDir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return []; }
  const dismissed = new Set(Object.keys(readDismissed(proj)).map(k => k.toLowerCase()));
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
        if (!REFLECT_STOPWORDS.has(m[0].toLowerCase())) ascii.add(m[0]);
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
  const out = [];
  for (const [t, set] of asciiFiles) {
    if (set.size >= REFLECT_TOKEN_MIN_FILES && !glossary.includes(t.toLowerCase()) && !dismissed.has(t.toLowerCase())) {
      out.push({ term: t, files: set.size, kind: '标识符' });
    }
  }
  for (const [t, set] of quotedFiles) {
    if (set.size >= REFLECT_QUOTED_MIN_FILES && !glossary.includes(t.toLowerCase()) && !dismissed.has(t.toLowerCase())) {
      out.push({ term: t, files: set.size, kind: '引用术语' });
    }
  }
  return out.sort((a, b) => b.files - a.files || a.term.localeCompare(b.term)).slice(0, REFLECT_MISSING_CAP);
}

// ---------- 报告渲染 ----------

function buildReport(dups, stale, missing, dismissedCount = 0) {
  const lines = [`# kom reflect — 确定性反思候选（${todayStr()}）`, ''];
  if (!dups.length && !stale.length && !missing.length) {
    lines.push('无候选：未发现可机械处理的反思项（重复结论 / 待确认老化 / 缺词均为零）。');
    return lines.join('\n');
  }
  lines.push(`重复结论条目：${dups.length} 组（--apply 可机械废弃旧条目：标记 [已废弃] 保留最新，不删除）`);
  dups.slice(0, 10).forEach((g, i) => {
    const at = g.items.map(it => `行 ${it.line}${it.date ? `（${it.date}）` : ''}`).join(' 与 ');
    lines.push(`  ${i + 1}. ${g.file} ${at}：「${g.key.slice(0, 60)}」`);
  });
  if (dups.length > 10) lines.push(`  …另有 ${dups.length - 10} 组未逐条列出`);
  lines.push('');
  lines.push(`[待确认] 超过 ${REFLECT_STALE_DAYS} 天：${stale.length} 条（需人工裁定，不自动改写）`);
  for (const s of stale.slice(0, 10)) lines.push(`  - ${s.file}:${s.line}（${s.date}，${s.days} 天前）${s.text}`);
  if (stale.length > 10) lines.push(`  …另有 ${stale.length - 10} 条未逐条列出`);
  lines.push('');
  lines.push(`glossary 缺词候选（供评估补词，不自动落表）：${missing.length} 个${dismissedCount ? `（另有 ${dismissedCount} 个已判噪，不再列出：--list-dismissed 查看）` : ''}`);
  for (const m of missing) lines.push(`  - ${m.term}（${m.kind}，${m.files} 个日报文件）`);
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
  // 追加位置：最后一条表格数据行之后（表尾），保持表格连续；找不到数据行则退化为文末
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith('|') && !/^\|[\s:|-]+\|\s*$/.test(lines[i].trim())) at = i;
  }
  const insert = rows;
  if (at >= 0) lines.splice(at + 1, 0, ...insert);
  else { lines.push(...insert); }
  let out = lines.join(eol);
  if (!out.endsWith('\n')) out += eol;
  writeText(p, out);
  return { added: rows.length };
}

// 判噪记录维护：独立于检测/应用，只写 local/（不是记忆层内容变更，不需要 --if-ver 对账）
function cmdDismiss(args, proj) {
  const dismiss = (args.options.dismiss || '').trim();
  const undismiss = (args.options.undismiss || '').trim();
  if (args.flags['list-dismissed']) {
    if (dismiss || undismiss) fail('--list-dismissed 不与 --dismiss/--undismiss 同用');
    const terms = readDismissed(proj);
    const keys = Object.keys(terms).sort();
    if (!keys.length) { info('判噪记录为空：还没有候选被判定为噪声'); return; }
    ok(`已判噪 ${keys.length} 条（这些词不会再出现在缺词候选里）：`);
    for (const k of keys) {
      const v = terms[k] || {};
      console.log(`  - ${k}（${v.date || '无日期'}${v.reason ? `，${v.reason}` : ''}）`);
    }
    return;
  }
  if (dismiss && undismiss) fail('--dismiss 与 --undismiss 互斥：一次只处理一条');
  const term = dismiss || undismiss;
  if (!term) fail('用法：kom reflect --dismiss <词条> [--reason <原因>] | --undismiss <词条> | --list-dismissed');
  if (dismiss && (args.flags.apply || args.flags.words)) fail('--dismiss 是判噪登记，不与 --apply/--words 同用');
  lockForCommand(proj.memDir, 'reflect --dismiss');
  const terms = readDismissed(proj);
  const existing = Object.keys(terms).find(k => k.toLowerCase() === term.toLowerCase());
  if (dismiss) {
    if (existing) {
      info(`「${existing}」已在判噪记录中（${terms[existing].date || '无日期'}），未重复写入；要改原因先 --undismiss`);
      return;
    }
    const reason = oneline(args.options.reason || '').trim();
    terms[term] = { date: todayStr(), reason };
    writeDismissed(proj, terms);
    ok(`已判噪：「${term}」${reason ? `（${reason}）` : ''}；下次 reflect 不再列为缺词候选（--undismiss 可撤销）`);
  } else {
    if (!existing) fail(`判噪记录里没有「${term}」；当前 ${Object.keys(terms).length} 条，--list-dismissed 查看`);
    delete terms[existing];
    writeDismissed(proj, terms);
    ok(`已撤销判噪：「${existing}」，下次 reflect 会重新列为候选`);
  }
  touchActivity(proj);
}

export function cmdReflect(args) {
  const apply = !!args.flags.apply;
  const words = !!args.flags.words;
  if (words && !apply) fail('--words 需与 --apply 同用（kom reflect --apply --words）；单独 --words 容易误以为只是预览');
  const proj = requireProject();
  if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) {
    cmdDismiss(args, proj);
    return;
  }
  if (apply) {
    // 写路径：与 focus/log 同一写锁 + 写前对账契约
    lockForCommand(proj.memDir, 'reflect');
    assertVersion(proj, args.options['if-ver'] || readLastVer(proj));
  }
  const dups = findDuplicateGroups(proj);
  const stale = findStalePending(proj);
  const missing = findMissingTerms(proj);
  const dismissedCount = Object.keys(readDismissed(proj)).length;
  const report = buildReport(dups, stale, missing, dismissedCount);
  console.log(report);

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
  const wordsNote = words ? applyAppendMissingTerms(proj, missing, todayStr()) : { added: 0 };
  if (marked > 0) {
    appendLog(proj, '## 完成', `- ${nowTime()} kom reflect --apply 废弃重复结论 ${marked} 组（${touched.join('、')}，保留各组最新一条）`);
  }
  ok(`已废弃 ${marked} 组重复结论的旧条目：${touched.join('、')}${freshVerNote(proj)}`);
  if (words) {
    if (wordsNote.added > 0) ok(`glossary 已登记 ${wordsNote.added} 个「待补定义」词条（定义需 agent 撰写补全）`);
    else info('缺词候选均已在 glossary 中或无可登记词条，未追加');
  } else if (missing.length) {
    info(`另有 ${missing.length} 个缺词候选，需补词时跑 kom reflect --apply --words`);
  }
  if (stale.length) info(`另有 ${stale.length} 条 [待确认] 超 ${REFLECT_STALE_DAYS} 天，需人工裁定（未自动改写）`);
  touchActivity(proj);
  noteVer(proj, 'write', 'reflect');
}
