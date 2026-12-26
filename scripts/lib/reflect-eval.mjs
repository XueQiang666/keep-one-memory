// reflect-eval.mjs — 反思质量度量与漏检重放
// 查询集生成、冻结、评分、重放与指标落账共享同一实现，避免评分口径分叉。

import fs from "node:fs";
import path from "node:path";

import { envError, exists, info, isPlaceholderLine, readText, todayStr, userError, writeText } from "./base.mjs";
import { fenceStates, glossaryTerms, itemBlocks } from "./markdown.mjs";
import { EVAL_DEFAULT_FILE, EVAL_GENERATED_FILE, EVAL_TOP_K, REFLECT_SCAN_FILES, evalHitOf, findMissLedger, findMissRows, rankOf } from "./reflect-read.mjs";
import { findPendingPitfallCandidates } from "./reflect-read-extra.mjs";
import { searchStrict } from "./search.mjs";
import { appendMetric } from "./metrics.mjs";
import { cfgInt } from "./config.mjs";

// ---------- 反思质量度量（--eval，R2；0.0.24 起 schema 2）----------
// 0.0.23 及以前的三个病灶：
//   ① 种子直接取条目正文当查询，检索又是字面子串匹配——等于记忆自己考自己，分数恒满分；
//   ② 每次运行重新生成、覆盖写，分数不具跨版本可比性；
//   ③ 没有负例，成绩只会越考越高。
// v2 三条硬规矩：
//   ① 查询只从**任务侧**取（miss 行 / 日志里点过记忆文件的那句原话 / 接力棒事项），不取目标条目正文；
//   ② 生成即冻结：文件存在就复用，只有 --regen 才重建；
//   ③ 负例由「从未在任何文件里同现」的两段拼成，正确答案是零命中——能抓 OR 化与别名词过宽。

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
  try { o = JSON.parse(raw); } catch (e) { throw envError(`查询集不是合法 JSON：${p}（${e.message}）`); }
  const cases = Array.isArray(o) ? o : (o && Array.isArray(o.cases) ? o.cases : null);
  if (!cases || !cases.length) throw envError(`查询集需为非空数组：${p}`);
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
// 命中判定（rankOf / evalHitOf）单点在 reflect-read.mjs（bench 与 --eval 共用）。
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
  if (explicit && regen) throw userError('--eval-file 指向的查询集不会被重建：--regen 只作用于自动生成的查询集');
  let rel = explicit ? String(explicit).replace(/\\/g, '/') : '';
  let source = 'explicit';
  if (explicit) {
    const target = path.resolve(proj.memDir, rel);
    const inside = path.relative(proj.memDir, target);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) {
      throw userError('--eval-file 只能指向当前项目记忆层内的查询集');
    }
    let realMem;
    let realTarget;
    try {
      realMem = fs.realpathSync(proj.memDir);
      realTarget = fs.realpathSync(target);
    } catch {
      throw userError('--eval-file 必须指向已存在的查询集文件');
    }
    const realInside = path.relative(realMem, realTarget);
    if (!realInside || realInside.startsWith('..') || path.isAbsolute(realInside)) {
      throw userError('--eval-file 的真实路径越出当前项目记忆层');
    }
    rel = inside.split(path.sep).join('/');
  }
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
    const { hits } = searchStrict({ proj, kws: q.split(/\s+/).filter(Boolean), scope: c.scope || 'all', all: !!c.all });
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
  // 待沉淀坑候选（卡 03 目标 2）：--eval 同样输出扫描量里的候选计数并单独落账，
  // 不混入经验 / 缺词 / 评分分母（只报告不写入踩坑库）
  const pitScan = {};
  const pitCandidates = findPendingPitfallCandidates(proj, pitScan);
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
  lines.push(`扫描量 · 待沉淀坑 ${pitCandidates.total} 条候选（扫描 ${pitScan.files || 0} 篇日报；只报告不写入，明细见 kom reflect）`);
  if (source === 'generated') lines.push('查询集生成后冻结：改动记忆不会让题面漂移；重建用 --regen（重建后与历史分数不可比）');
  console.log(lines.join('\n'));
  // 落账（M1）：追加而非覆盖。set 是「同一套题」的标识，跨版本比较先比 set。
  try {
    appendMetric(proj, {
      cmd: 'eval', date: todayStr(), source: rel, set: set.meta.set || evalSetId(cases),
      total: cases.length, taskP: agg.task.p, taskT: agg.task.t,
      canaryP: agg.canary.p, canaryT: agg.canary.t, negP: agg.neg.p, negT: agg.neg.t,
      holdP: bySplit.holdout.p, holdT: bySplit.holdout.t,
      pitfall: pitCandidates.total, scanned: { pitfall: pitScan.files || 0 },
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
      const { hits } = searchStrict({ proj, kws: g.q.split(/\s+/).filter(Boolean), scope: 'all' });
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
    // 自动起账（P1）：日志 miss 行为零时看自动账——待裁决行单列（无期望不能重放），不冒充 ground truth
    const autoOnly = findMissLedger(proj, days);
    if (autoOnly.autoPending) {
      lines.push('', `输入源：自动漏检账（近 ${days} 天待裁决 ${autoOnly.autoPending} 条，来自 search 零命中，无期望不能重放）`);
      for (const r of autoOnly.autoRows.slice(0, 5)) {
        lines.push(`  - 「${r.q}」（${r.pending} 次，${r.dates.join('、')}）——裁决“该不该找到”：该找到就在 kom log 正文写 miss: ${r.q} → <期望>，下次重放才有 ground truth`);
      }
      source = 'auto';
      queries = autoOnly.autoRows.length;
      console.log(lines.join('\n'));
      try {
        appendMetric(proj, { cmd: 'replay', source, window: days, queries, total: autoOnly.autoPending, fixed: 0, still: 0, unplayable: 0, relapse: 0 });
      } catch { /* 指标落盘失败不阻塞重放 */ }
      return;
    }
    source = 'eval';
    const hasUser = !!readText(path.resolve(proj.memDir, EVAL_DEFAULT_FILE));
    const hasGen = !!readText(path.resolve(proj.memDir, EVAL_GENERATED_FILE));
    if (!hasUser && !hasGen) {
      lines.push('', `输入源：无 —— 近 ${days} 天零 miss 行，也没有冻结查询集（诚实零，不是报错）`);
      lines.push('两条路起账：① kom search 零命中会自动记入 local/reflect/misses.jsonl（无需人工动作，期望待裁决）；② kom log 正文写 miss: <词> → <期望文件>（真实失败样本，唯一自带 ground truth）；另可 kom reflect --eval 生成查询集');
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
      const { hits } = searchStrict({ proj, kws: q.split(/\s+/).filter(Boolean), scope: c.scope || 'all', all: !!c.all });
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
