// bloat.mjs — P6 候选膨胀压测（方案 A 前置清单 §三 P6 / §四）
// 问题：A（全局放宽 AND，minCov=ceil(n/2)）会推高候选数，触发 BM25_MAX_DOCS=200 尾部降级
//（search.mjs 的性能兜底：超限只给原排序前 200 条打分，其余垫底）。一放宽就撞降级，
// 意味着 A 的排序增益大面积失效——这是「A 直接出局」的判据，必须先量再谈立项。
//
// 测法（先测后改，与 scale.mjs 同纪律）：
//   夹具：N 个文档（一日志一文档），每文档 1 条含高频词「燃料」；其中 every 档另含
//   第二词「账户」、half 档另含第三词「批次」。查询 n=3（燃料 账户 批次）与 n=4（+谐振腔，
//   全语料不出现，模拟真实查询里的生僻限定词）。
//   对照：同一夹具同一查询跑两遍 searchMemory——严格 AND（现状主路径）vs
//   minCovOverride=ceil(n/2)（方案 A 的候选面；评测专用参数，用户侧不暴露）。
//   指标：候选数（hits）、膨胀倍数、BM25 尾部降级（bm25Tail>0）、冷读/热读 p50/p95。
//   判定（写死口径，禁止各写一份）：A 在任一档触发尾部降级 → 「一放宽就撞降级」成立。
//
// 隔离：每档独立 os.tmpdir()/kom-bloat-* 沙箱（模板 + 合成日志），不碰真实记忆层；
// 唯一写真实层的是 local/reflect/bloat.jsonl 账本（派生物，可整目录删）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { DAY_MS, TEMPLATES, nowStamp, readText, todayStr, userError, writeText } from './base.mjs';
import { withBestEffortLock } from './lock.mjs';
import { readJsonlLines, writeJsonlLines } from './jsonl.mjs';
import { requireProject, scaffold } from './project.mjs';
import { BM25_MAX_DOCS, DEGRADE_MIN_GROUPS, searchMemory, searchStrict } from './search.mjs';

export const BLOAT_FILE = 'local/reflect/bloat.jsonl';
export const BLOAT_KEYWORD = '燃料';
// 查询组词表是口径的一部分：第 2/3 词按档分布，第 4 词全语料不出现（生僻限定词）
export const BLOAT_TERMS = ['燃料', '账户', '批次', '谐振腔'];
const BLOAT_LEDGER_RUNS = 50;
const MAX_DOCS = 100000;
const MAX_ROUNDS = 20;
const BLOAT_USAGE = '用法：kom bench --bloat <docs[,docs…]> [--rounds 1..20] [--json]（例如 --bloat 100,200,500,1000；每文档 1 条含高频词的条目）';

export function bloatPath(proj) {
  return path.join(proj.memDir, BLOAT_FILE);
}

export function parseBloatSizes(raw, roundsRaw) {
  const parts = String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) throw userError(BLOAT_USAGE);
  const sizes = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) throw userError(`--bloat 档位必须是正整数（收到：${p}）；${BLOAT_USAGE}`);
    const n = Number(p);
    if (n < 1 || n > MAX_DOCS) throw userError(`--bloat 档位超出范围 1..${MAX_DOCS}（收到：${n}）；${BLOAT_USAGE}`);
    if (!sizes.includes(n)) sizes.push(n);
  }
  sizes.sort((a, b) => a - b);
  const rounds = roundsRaw === undefined || String(roundsRaw).trim() === '' ? 5 : Number(String(roundsRaw).trim());
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > MAX_ROUNDS) {
    throw userError(`--rounds 必须是 1..${MAX_ROUNDS} 的整数（收到：${roundsRaw}）；${BLOAT_USAGE}`);
  }
  return { sizes, rounds };
}

// ---------- 夹具 ----------

// 一日志一文档：N 个文档各 1 条含「燃料」的条目（「一词出现在 N 个文档」的字面形状）。
// every：所有条目都含「账户」（cov≥2 恒成立）；half：前一半另含「批次」（cov=3 的一半）。
// 两档合起来覆盖 A 的两种膨胀形态：全量翻倍（every）与部分捞回（half）。
export function buildBloatFixture(memDir, docs, today = todayStr()) {
  fs.mkdirSync(path.join(memDir, 'log'), { recursive: true });
  const base = Date.parse(`${today}T00:00:00Z`);
  const half = Math.ceil(docs / 2);
  for (let i = 0; i < docs; i++) {
    const day = new Date(base - i * DAY_MS).toISOString().slice(0, 10);
    const extra = i < half ? ` ${BLOAT_TERMS[2]}` : '';
    const body = `- ${BLOAT_KEYWORD} ${BLOAT_TERMS[1]}${extra} 口径${i}：${'填充'.repeat(i % 4)} 记录${i}`;
    writeText(path.join(memDir, 'log', `${day}.md`), `# ${day}\n\n## 完成\n\n${body}\n`);
  }
  return { docs, every: docs, half };
}

// ---------- 测量 ----------

function quantile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i];
}

function withSandbox(docs, fn) {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-bloat-'));
  const home = path.join(box, 'home');
  const projRoot = path.join(box, 'proj');
  const memDir = path.join(projRoot, '.keep-memory');
  try {
    scaffold(path.join(TEMPLATES, 'global'), home, { DATE: todayStr() }, [], { quiet: true });
    scaffold(path.join(TEMPLATES, 'project'), memDir,
      { PROJECT_NAME: path.basename(projRoot), DATE: todayStr() }, [], { quiet: true });
    buildBloatFixture(memDir, docs);
    return fn({ root: projRoot, memDir }, home);
  } finally {
    if (process.env.KOM_BLOAT_KEEP === '1') console.error(`# bloat 沙箱：${box}（KOM_BLOAT_KEEP=1 保留）`);
    else { try { fs.rmSync(box, { recursive: true, force: true }); } catch { /* 尽力而为 */ } }
  }
}

// 单档单查询：同一沙箱先 AND 后 A（各 rounds 轮）。冷读只取各自第 1 轮——
// AND 先跑会把页缓存焐热，A 的「冷读」是热缓存下界，输出注明口径（与 scale.mjs 同一诚实原则）。
function measureQuery(proj, home, kws, rounds) {
  const modes = [
    // AND 基线走 P7 严格通道（不吃扩展/降级）；A 模式是评测专用放宽，语义自带「无兜底轮」
    { mode: 'and', opts: {}, fn: searchStrict },
    { mode: 'a', opts: { minCovOverride: Math.ceil(kws.length / 2) }, fn: searchMemory },
  ];
  const out = [];
  for (const { mode, opts, fn } of modes) {
    const times = [];
    let hits = 0, tail = 0, files = 0, bytes = 0;
    for (let i = 0; i < rounds; i++) {
      const t0 = performance.now();
      const r = fn({ proj, kws, scope: 'all', all: false, globalHome: home, degrade: false, ...opts });
      times.push(Math.round(performance.now() - t0));
      hits = r.hits.length; tail = r.bm25Tail;
      if (i === 0) { files = r.parsedFiles; bytes = r.parsedBytes; }
    }
    const hot = times.slice(1).length ? times.slice(1) : times.slice();
    const hotSorted = [...hot].sort((a, b) => a - b);
    out.push({
      mode, q: kws.join(' '), groups: kws.length,
      minCov: mode === 'a' ? Math.ceil(kws.length / 2) : kws.length,
      hits, bm25Tail: tail, degraded: tail > 0,
      coldMs: times[0], hotP50Ms: quantile(hotSorted, 0.5), hotP95Ms: quantile(hotSorted, 0.95),
      files, bytes,
    });
  }
  const [and, a] = out;
  return { and, a, inflation: and.hits ? Number((a.hits / and.hits).toFixed(2)) : null };
}

export function measureBloat(docs, rounds = 5) {
  return withSandbox(docs, (proj, home) => {
    const queries = [BLOAT_TERMS.slice(0, 3), BLOAT_TERMS.slice(0, 4)];
    return { n: docs, rounds, queries: queries.map(kws => ({ groups: kws.length, ...measureQuery(proj, home, kws, rounds) })) };
  });
}

// ---------- 判定 ----------

// 判据单点（前置清单 P6）：A 在任一档任一查询触发 BM25 尾部降级 → 「一放宽就撞降级」。
// 同时给出 p95 对照——降级没触发但 p95 显著恶化也要看见（阈值沿用 SCALE 的热读 500ms 是另一回事，
// 这里不设通过线，只报事实；出局判据只有降级触发这一条，避免拍脑袋加阈值）。
export function judgeBloat(rows) {
  const hitsA = [];
  for (const r of rows || []) {
    for (const q of r.queries || []) {
      if (q.a && q.a.degraded) hitsA.push(`@${r.n} n=${q.groups} 候选 ${q.a.hits}（尾部 ${q.a.bm25Tail} 条未打分）`);
    }
  }
  const andDegraded = (rows || []).some(r => (r.queries || []).some(q => q.and && q.and.degraded));
  return {
    bm25MaxDocs: BM25_MAX_DOCS,
    aDegrades: hitsA.length > 0,
    aDegradeAt: hitsA,
    andDegrades: andDegraded,
    verdict: hitsA.length
      ? `一放宽就撞降级：A 在 ${hitsA.length} 处触发 BM25_MAX_DOCS=${BM25_MAX_DOCS} 尾部降级——按前置清单 P6，A 直接出局（除非先解决候选面）`
      : andDegraded
        ? 'A 未触发尾部降级，但严格 AND 基线自身已触发（夹具规模超过兜底上限，先缩档再比）'
        : `A 未触发尾部降级（全部档位候选 ≤ ${BM25_MAX_DOCS} 或未超限）——P6 不构成出局判据，膨胀倍数与 p95 见明细`,
  };
}

// ---------- 账本 ----------

export function appendBloatRecords(proj, run, ts, rows) {
  withBestEffortLock(proj.memDir, 'bloat', () => {
    const p = bloatPath(proj);
    const prev = readJsonlLines(p);
    const all = [...prev, ...rows.map(r => JSON.stringify({ cmd: 'bench-bloat', ts, run, ...r }))];
    const order = [];
    const byRun = new Map();
    for (const line of all) {
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      const id = o.run || `no-run@${o.ts || ''}`;
      if (!byRun.has(id)) { byRun.set(id, []); order.push(id); }
      byRun.get(id).push(line);
    }
    const kept = order.slice(-BLOAT_LEDGER_RUNS).flatMap(id => byRun.get(id));
    writeJsonlLines(p, kept);
  });
}

export function readBloatRecords(proj) {
  const raw = readText(bloatPath(proj));
  if (!raw) return [];
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* 坏行跳过：观测层不阻塞 status */ }
  }
  return out;
}

export function lastBloatRun(proj) {
  const rows = readBloatRecords(proj);
  if (!rows.length) return [];
  const run = rows[rows.length - 1].run || '';
  if (!run) return [rows[rows.length - 1]];
  return rows.filter(r => (r.run || '') === run);
}

// ---------- 命令 ----------

function sizeText(b) {
  const n = Number(b) || 0;
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${(n / 1024).toFixed(1)}KB`;
}

export function cmdBenchBloat(args) {
  const raw = String(args.options?.bloat || '').trim();
  if (args.options?.from || args.options?.with || String(args.options?.scale || '').trim() || String(args.options?.pairwise || '').trim()) {
    throw userError('--bloat 不能与 --from/--with/--scale/--pairwise 同用：四种口径互斥（语料质量 / 单项目规模 / 两两内核 / 候选膨胀）');
  }
  if (args.flags?.verbose) throw userError('--verbose 只用于 --from 语料模式：--bloat 的输出已逐档给全字段');
  const { sizes, rounds } = parseBloatSizes(raw, args.options?.rounds);
  const json = !!args.flags?.json;
  const proj = requireProject();

  const rows = sizes.map(n => measureBloat(n, rounds));
  const judge = judgeBloat(rows);
  const run = new Date().toISOString();
  const ts = nowStamp();
  try { appendBloatRecords(proj, run, ts, rows); } catch { /* 账本写不进不改变本次测量结果 */ }

  if (json) {
    console.log(JSON.stringify({ kind: 'bloat', run, sizes: rows, judge }, null, 2));
    return;
  }
  const lines = [`候选膨胀压测（P6）：${rows.length} 档 × ${rounds} 轮 · 查询 n=3/n=4 · 对照 严格AND vs A(minCov=ceil(n/2)) · BM25_MAX_DOCS=${BM25_MAX_DOCS}`,
    '  口径：一日志一文档、每文档 1 条含高频词；n=4 的第 4 词全语料不出现；A 的冷读是 AND 先跑后的热缓存下界'];
  for (const r of rows) {
    lines.push(`@${r.n} 文档（解析 ${sizeText(r.queries[0].and.bytes)} / ${r.queries[0].and.files} 文件）`);
    for (const q of r.queries) {
      const fmt = (m) => `候选 ${m.hits}${m.degraded ? `（尾部降级 ${m.bm25Tail} 条未打分）` : ''} · 冷 ${m.coldMs}ms · 热p50 ${m.hotP50Ms} / p95 ${m.hotP95Ms}ms`;
      lines.push(`  n=${q.groups}「${q.and.q}」 AND: ${fmt(q.and)}`);
      lines.push(`        A: ${fmt(q.a)} · 膨胀 ×${q.inflation ?? '—（AND 零命中）'}`);
    }
  }
  lines.push(`判定：${judge.verdict}`);
  if (judge.aDegrades) for (const at of judge.aDegradeAt) lines.push(`  ${at}`);
  console.log(lines.join('\n'));
}