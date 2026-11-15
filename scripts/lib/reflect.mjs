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
import { lockForCommand } from './lock.mjs';
import { fenceStates, glossaryTerms, itemBlocks } from './markdown.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { GLOBAL_TIMELINESS_DAYS, scanGlobalTimeliness } from './timeliness.mjs';
import { assertVersion, freshVerNote, noteVer, readLastVer } from './memory.mjs';
import { findProject, requireProject } from './project.mjs';
import { searchMemory } from './search.mjs';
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
  return findDuplicateGroupsIn(proj.memDir, REFLECT_SCAN_FILES);
}

// 文件列表可变版本：项目层用 REFLECT_SCAN_FILES，全局层用 GLOBAL_CONTENT_FILES
export function findDuplicateGroupsIn(memDir, files) {
  const groups = [];
  for (const f of files) {
    const p = path.join(memDir, f);
    if (!readText(p)) continue;
    let byKey;
    try { byKey = scanFileItems(memDir, f); } catch { continue; }
    for (const [key, items] of byKey) {
      if (items.length >= 2) groups.push({ file: f, key, items });
    }
  }
  return groups;
}

// [待确认] 老化：带日期且超过阈值天数的条目（需人工裁定，永不自动改写）
export function findStalePending(proj) {
  return findStalePendingIn(proj.memDir, REFLECT_SCAN_FILES);
}

export function findStalePendingIn(memDir, files) {
  const out = [];
  for (const f of files) {
    const p = path.join(memDir, f);
    if (!readText(p)) continue;
    let byKey;
    try { byKey = scanFileItems(memDir, f); } catch { continue; }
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

// ---------- 漏检账本消费端（L3）----------
// 账本本身只是 `kom log --note "miss: <关键词> → 期望命中 <…>"` 的文本行（零代码约定），
// 原先只有写入端没有消费端——「攒 2 周/10 条后复盘」全靠人记着。这里做机械汇总：
// 读近 N 天日志里的 miss 行，按关键词计数取 Top K，复盘时直接看表。
export const MISS_LEDGER_DAYS = 30;
export const MISS_LEDGER_TOP = 5;

export function findMissLedger(proj, days = MISS_LEDGER_DAYS) {
  const logDir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return { total: 0, top: [] }; }
  const today = todayStr();
  const counts = new Map();
  let total = 0;
  for (const f of files) {
    const d = f.slice(0, 10);
    if (daysBetween(d, today) > days) continue;
    const md = readText(path.join(logDir, f));
    if (!md) continue;
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    lines.forEach((line, i) => {
      if (fence[i]) return;
      const m = line.match(/miss\s*[:：]\s*(.+)$/i);
      if (!m) return;
      total++;
      // 关键词 = 冒号后到箭头前的那一段（没有箭头就整段），去引号与反引号
      const kw = m[1].split(/→|->/)[0].replace(/[`「」『』"“”']/g, '').trim();
      if (!kw) return;
      const key = kw.toLowerCase();
      if (!counts.has(key)) counts.set(key, { term: kw, count: 0, files: new Set() });
      const e = counts.get(key);
      e.count++;
      e.files.add(f);
    });
  }
  const top = [...counts.values()]
    .map(x => ({ term: x.term, count: x.count, files: x.files.size }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, MISS_LEDGER_TOP);
  return { total, top };
}

// ---------- 报告渲染 ----------

function buildReport(dups, stale, missing, dismissedCount = 0, missLedger = { total: 0, top: [] }) {
  const lines = [`# kom reflect — 确定性反思候选（${todayStr()}）`, ''];
  if (!dups.length && !stale.length && !missing.length && !missLedger.total) {
    lines.push('无候选：未发现可机械处理的反思项（重复结论 / 待确认老化 / 缺词 / 漏检账本均为零）。');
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
  if (missLedger.total) {
    lines.push('');
    lines.push(`漏检账本（近 ${MISS_LEDGER_DAYS} 天）：${missLedger.total} 条${missLedger.top.length ? `；高频 Top ${missLedger.top.length}：` : ''}`);
    for (const t of missLedger.top) lines.push(`  - ${t.term}（${t.count} 次，${t.files} 个日报）`);
    lines.push('  复盘：同一关键词反复漏 = glossary 扩展救不动，才考虑向量（重开条件见选型复议文档）');
  }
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

// ---------- 反思质量度量（--eval，R2）----------
// 固定查询集是唯一能回答「这次反思让记忆变好还是变坏」的机制：同一组真实检索场景，
// 反思/补词前后各跑一次，命中率与首位命中可对比。查询集由使用方提供（local/，不入库）。
export const EVAL_DEFAULT_FILE = 'local/reflect/eval-queries.json';
export const EVAL_GENERATED_FILE = 'local/reflect/eval-queries.generated.json';
export const EVAL_LAST_FILE = 'local/reflect/eval-last.json';
export const EVAL_TOP_K = 5;
export const EVAL_SEED_LIMIT = 10;

// 从项目记忆自动生成固定查询集种子（决策标题 / 约定条目 / glossary 术语）。
// 查询直接取条目本体：search 对中文整句就是字面子串，标题/条目原文必能命中——
// 基线要在「反思把检索改坏」时才有对照意义，种子不能是随机词。
export function generateEvalSeeds(proj, limit = EVAL_SEED_LIMIT) {
  const seeds = [];
  const seen = new Set();
  const push = (q, expect) => {
    const clean = oneline(q).trim();
    if (!clean || clean.length < 2 || seeds.length >= limit) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    seeds.push({ q: clean, expect });
  };
  const takeEntries = (file, expect, limitPer) => {
    const md = readText(path.join(proj.memDir, file));
    if (!md) return;
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    let n = 0;
    for (let i = 0; i < lines.length && n < limitPer; i++) {
      if (fence[i]) continue;
      const t = lines[i].trim();
      if (!t || isPlaceholderLine(t) || t.includes('[已废弃')) continue;
      let body = '';
      if (file === 'decisions.md') {
        const m = t.match(/^###\s+(.+)$/);
        if (!m) continue;
        body = m[1].replace(/^\d{4}-\d{2}-\d{2}\s*·?\s*/, '').replace(/\[已废弃[^\]]*\]/g, '').trim();
      } else {
        if (!/^(?:[-+*]|\d+[.)])\s+/.test(t)) continue;
        body = t.replace(/^(?:[-+*]|\d+[.)])\s+/, '').replace(/^\d{4}-\d{2}-\d{2}\s*·?\s*/, '')
          .replace(/\s*·\s*出处：.*$/, '').trim();
      }
      if (!body || body.length < 2) continue;
      const before = seeds.length;
      push(body, expect);
      if (seeds.length > before) n++;
    }
  };
  takeEntries('decisions.md', 'decisions.md', 4);
  takeEntries('conventions.md', 'conventions.md', 3);
  for (const term of glossaryTerms(proj)) {
    if (seeds.length >= limit) break;
    push(term, 'glossary.md');
  }
  return seeds;
}

// status 用的覆盖信息：自建/自动生成条数 + 最近一次度量（没有运行时返回 null）。
export function evalCoverage(proj) {
  const count = (rel) => {
    try {
      const a = JSON.parse(readText(path.resolve(proj.memDir, rel)) || 'null');
      return Array.isArray(a) ? a.length : 0;
    } catch { return 0; }
  };
  const user = count(EVAL_DEFAULT_FILE);
  const generated = count(EVAL_GENERATED_FILE);
  let last = null;
  try { last = JSON.parse(readText(path.resolve(proj.memDir, EVAL_LAST_FILE)) || 'null'); } catch { /* 无结果 */ }
  if (!user && !generated && !last) return null;
  return { user, generated, last };
}

function evalHitOf(h, expect) {
  return h.t.label.includes(expect) || h.heading.includes(expect);
}

export function cmdEval(proj, args) {
  const explicit = args.options['eval-file'];
  let rel = explicit ? String(explicit).replace(/\\/g, '/') : '';
  let source = 'explicit';
  if (!rel) {
    const userRel = EVAL_DEFAULT_FILE;
    if (readText(path.resolve(proj.memDir, userRel))) { rel = userRel; source = 'user'; }
    else {
      const seeds = generateEvalSeeds(proj);
      if (!seeds.length) {
        info('没有可用查询集：项目记忆里没有可自动生成种子的条目（decisions 标题 / conventions 条目 / glossary 术语）');
        console.log('  可以先补上述文件，或自建 local/reflect/eval-queries.json（格式如下）');
        console.log('  [{"q":"燃料账","expect":"decisions.md"},{"q":"批次水位","expect":"open-loops.md"}]');
        console.log(`  expect 匹配命中条目的文件名或标题文本；可选 "scope"/"all"/"top"（默认 top ${EVAL_TOP_K}）`);
        return;
      }
      rel = EVAL_GENERATED_FILE;
      writeText(path.resolve(proj.memDir, rel), `${JSON.stringify(seeds, null, 2)}\n`);
      source = 'generated';
    }
  }
  const p = path.resolve(proj.memDir, rel);
  const raw = readText(p);
  if (!raw) {
    info(`没有查询集：${rel}`);
    console.log('  [{"q":"燃料账","expect":"decisions.md"},{"q":"批次水位","expect":"open-loops.md"}]');
    console.log(`  expect 匹配命中条目的文件名或标题文本；可选 "scope"/"all"/"top"（默认 top ${EVAL_TOP_K}）`);
    return;
  }
  let cases;
  try { cases = JSON.parse(raw); } catch (e) { fail(`查询集不是合法 JSON：${rel}（${e.message}）`); }
  if (!Array.isArray(cases) || !cases.length) fail(`查询集需为非空数组：${rel}`);
  let pass = 0;
  const label = source === 'generated' ? '，自动生成' : source === 'user' ? '，用户自建' : '';
  const lines = [`# kom reflect --eval — 反思质量度量（${todayStr()}）`, '', `查询集：${rel}（${cases.length} 条${label}）`];
  cases.forEach((c, i) => {
    const q = String(c && c.q || '').trim();
    const expect = String(c && c.expect || '').trim();
    if (!q || !expect) { lines.push(`  ${i + 1}. ✗ 用例缺 q/expect：${JSON.stringify(c)}`); return; }
    const k = Number.isFinite(c.top) && c.top > 0 ? c.top : EVAL_TOP_K;
    const { hits } = searchMemory({ proj, kws: q.split(/\s+/).filter(Boolean), scope: c.scope || 'all', all: !!c.all });
    const rank = hits.slice(0, k).findIndex(h => evalHitOf(h, expect));
    if (rank >= 0) { pass++; lines.push(`  ${i + 1}. ✓ 「${q}」→ ${expect}（第 ${rank + 1} 位）`); }
    else lines.push(`  ${i + 1}. ✗ 「${q}」→ ${expect}（top ${k} 未命中，共 ${hits.length} 处命中）`);
  });
  const rate = ((pass / cases.length) * 100).toFixed(1);
  lines.push('', `命中率：${pass}/${cases.length}（${rate}%）`);
  if (pass < cases.length) lines.push('未命中项要么补 glossary 词条，要么确认查询集期望本身是否合理；反思/补词后重跑对比');
  if (source === 'generated') lines.push('种子查询由当前记忆自动生成（local/reflect/eval-queries.generated.json）；要固定基线请复制为 eval-queries.json 后按需增删');
  console.log(lines.join('\n'));
  // 最近一次度量落盘：status 用它显示覆盖与命中率，让「机制是否在跑」可见
  try {
    writeText(path.join(proj.memDir, EVAL_LAST_FILE),
      `${JSON.stringify({ date: todayStr(), source: rel, total: cases.length, pass, rate: Number(rate) })}\n`);
  } catch { /* 指标落盘失败不阻塞度量输出 */ }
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
  if (proj) touchActivity(proj);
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

// 给 recall/status 的提示文本：无需提示时返回 null
export function reflectReminder(proj) {
  if (!proj || reflectRemindDismissed(proj)) return null;
  const last = reflectLastRun(proj);
  if (!last) return '本项目还没跑过 kom reflect（深度反思）：批次关闭后或每周跑一次，候选只报告、处置归 agent';
  const gap = daysBetween(last, todayStr());
  if (gap <= REFLECT_REMIND_DAYS) return null;
  return `距上次 kom reflect ${gap} 天（${last}）：建议跑一次深度反思（kom reflect；--stale-ok 消音 ${REFLECT_REMIND_DAYS} 天）`;
}

// 全局层反思（--global，G3）：把项目层三检测器作用于 profile / coding-style / toolchain。
// 只报告不自动改写——全局层是跨项目共享状态、写频数周级，自动改比漏改危险；
// 语义层口径也不同：只认跨项目稳定的知识，项目专属内容应降级回项目层。
export function cmdReflectGlobal() {
  if (!exists(GLOBAL_HOME)) fail(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
  const files = GLOBAL_CONTENT_FILES;
  const dups = findDuplicateGroupsIn(GLOBAL_HOME, files);
  const stale = findStalePendingIn(GLOBAL_HOME, files);
  const tl = scanGlobalTimeliness();
  const lines = [`# kom reflect --global — 全局层反思候选（${todayStr()}）`, '', `全局目录：${GLOBAL_HOME}`];
  if (!dups.length && !stale.length && !tl.pending.length && !tl.expired.length) {
    lines.push('');
    lines.push('无候选：全局层未发现重复结论 / 待确认老化 / 时效问题。');
    console.log(lines.join('\n'));
    return;
  }
  lines.push('');
  lines.push(`重复结论条目：${dups.length} 组（人工并条：同文多条保留最新一条，旧条目标 [已废弃]）`);
  for (const g of dups.slice(0, 10)) {
    lines.push(`  - ${g.file} ${g.items.map(it => `行 ${it.line}${it.date ? `（${it.date}）` : ''}`).join(' 与 ')}：「${g.key.slice(0, 60)}」`);
  }
  lines.push(`[待确认] 超 ${REFLECT_STALE_DAYS} 天：${stale.length} 条`);
  for (const s of stale.slice(0, 10)) lines.push(`  - ${s.file}:${s.line}（${s.date}，${s.days} 天前）${s.text}`);
  lines.push(`时效：[待验证] 超 ${GLOBAL_TIMELINESS_DAYS} 天 ${tl.pending.length} 条；[已过期] 悬空 ${tl.expired.length} 条；[已验证] ${tl.verified} 条`);
  for (const p of tl.pending.slice(0, 5)) lines.push(`  - 待验证 ${p.file}:${p.line}（${p.date}，${p.days} 天前）`);
  for (const e of tl.expired.slice(0, 5)) lines.push(`  - 悬空 ${e.file}:${e.line} → 见 ${e.target || '（空）'}`);
  lines.push('');
  lines.push('全局层只报告不自动改写（跨项目共享状态）：重复条目人工并条；过期条目按 memory-hygiene 补 [已过期 → 见 X]；项目专属内容降级回项目层');
  console.log(lines.join('\n'));
}

export function cmdReflect(args) {
  const apply = !!args.flags.apply;
  const words = !!args.flags.words;
  if (args.flags.global) {
    if (apply || words || args.options.dismiss || args.options.undismiss || args.flags['list-dismissed'] || args.flags.eval) {
      fail('--global 只出报告：不与 --apply / --words / --dismiss / --eval 同用（全局层不自动改写）');
    }
    cmdReflectGlobal();
    return;
  }
  if (args.flags['stale-ok']) {
    const proj = requireProject();
    if (apply || words) fail('--stale-ok 只消音提醒，不跑检测；要检测请去掉 --stale-ok');
    lockForCommand(proj.memDir, 'reflect --stale-ok');
    dismissReflectRemind(proj);
    ok(`反思提醒已消音 ${REFLECT_REMIND_DAYS} 天（写入新快照自然恢复提醒周期）`);
    return;
  }
  if (words && !apply) fail('--words 需与 --apply 同用（kom reflect --apply --words）；单独 --words 容易误以为只是预览');
  if (args.flags.eval) {
    const proj = requireProject();
    if (apply || words) fail('--eval 是度量，不与 --apply/--words 同用');
    cmdEval(proj, args);
    return;
  }
  const rawDismiss = (args.options.dismiss || args.options.undismiss || '').trim();
  const dismissGlobal = isGlobalScopeKey(rawDismiss);
  if (args.options.dismiss || args.options.undismiss || args.flags['list-dismissed']) {
    // 全局候选键（cross:/dup:）不要求项目层；列表在任意目录都能看两表
    const proj = (dismissGlobal || args.flags['list-dismissed']) ? findProject(CWD) : requireProject();
    cmdDismiss(args, proj, { globalScope: dismissGlobal });
    return;
  }
  const proj = requireProject();
  if (apply) {
    // 写路径：与 focus/log 同一写锁 + 写前对账契约
    lockForCommand(proj.memDir, 'reflect');
    assertVersion(proj, args.options['if-ver'] || readLastVer(proj));
  }
  const dups = findDuplicateGroups(proj);
  const stale = findStalePending(proj);
  const missing = findMissingTerms(proj);
  const missed = findMissLedger(proj);
  const dismissedCount = Object.keys(readDismissed(proj)).length;
  const report = buildReport(dups, stale, missing, dismissedCount, missed);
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
