#!/usr/bin/env node
// semantic-bench.mjs — 语义召回离线评测实验台（仅开发仓，不随安装包、不接运行时 search）。
// 在同一 JSONL 语料与隔离沙箱上对照三类检索信号：
//   base   现有词面引擎（与 kom bench 同一 searchStrict + rankOf 口径）
//   ngram  确定性词面增强候选（字符 bigram 覆盖，不调用模型）
//   embed  可插拔外部嵌入命令（--embed-cmd，stdin 文本 → stdout JSON 向量；默认不存在）
// 不引入 npm 依赖、默认不联网、不写真实记忆层（只写 os.tmpdir() 沙箱，结束后清理）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { BENCH_NEG_MIN_SHARE, BENCH_TOP_K, parseCorpus, prepareBenchSandbox } from './lib/bench.mjs';
import { searchUnits } from './lib/markdown.mjs';
import { normalize } from './lib/normalize.mjs';
import { rankOf } from './lib/reflect-read.mjs';
import { searchStrict } from './lib/search.mjs';

const NGRAM_MIN_COVERAGE = 0.5;

function parseArgs(argv) {
  const o = { from: '', with: '', embedCmd: '', enhance: 'ngram', embedThreshold: 0.2, control: false, json: false, verbose: false };
  const take = (a, i) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`${a} 缺值`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--from') { o.from = take(a, i); i++; }
    else if (a === '--with') { o.with = take(a, i); i++; }
    else if (a === '--embed-cmd') { o.embedCmd = take(a, i); i++; }
    else if (a === '--enhance') { o.enhance = take(a, i); i++; }
    else if (a === '--embed-threshold') { o.embedThreshold = Number(take(a, i)); i++; }
    else if (a === '--control') o.control = true;
    else if (a === '--json') o.json = true;
    else if (a === '--verbose') o.verbose = true;
    else throw new Error(`未知参数：${a}（支持 --from / --with / --enhance <ngram|none> / --embed-cmd <cmd> / --embed-threshold <n> / --control / --json / --verbose）`);
  }
  if (!o.from) throw new Error('用法：node scripts/semantic-bench.mjs --from <语料.jsonl> [--with <目录>] [--enhance ngram|none] [--embed-cmd <cmd>] [--embed-threshold 0.2] [--control] [--json]');
  if (!['ngram', 'none'].includes(o.enhance)) throw new Error(`--enhance 只支持 ngram | none（收到：${o.enhance}）`);
  if (!Number.isFinite(o.embedThreshold)) throw new Error('--embed-threshold 需要数字');
  return o;
}

function readDocDocs(home, memDir) {
  const docs = [];
  const add = (abs, label) => {
    let md = '';
    try { md = fs.readFileSync(abs, 'utf8'); } catch { return; }
    const base = path.basename(abs);
    const units = searchUnits(md, { adr: base === 'decisions.md', exp: base === 'conventions.md' });
    for (const unit of units) {
      if (unit.conflict) continue;
      const heading = (unit.headings || []).map(h => h.title).join(' > ');
      const rawText = `${heading}\n${String(unit.text || '')}`;
      docs.push({ label, heading, unit, rawText, norm: normalize(rawText), order: docs.length });
    }
  };
  for (const f of ['profile.md', 'coding-style.md', 'toolchain.md', 'projects.md']) add(path.join(home, f), f);
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name === 'local' || e.name.startsWith('.')) continue;
      const abs = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(abs, r);
      else if (e.isFile() && e.name.endsWith('.md')) add(abs, r);
    }
  };
  walk(memDir, '');
  return docs;
}

function featuresOf(text) {
  const norm = normalize(text);
  const toks = norm.split(/\s+/).filter(Boolean);
  const feats = new Set();
  for (const t of toks) {
    if (/^[a-z0-9_.-]+$/i.test(t)) { feats.add(t); continue; }
    const chars = Array.from(t.replace(/[^\p{L}\p{N}]+/gu, ''));
    if (!chars.length) continue;
    if (chars.length === 1) { feats.add(chars[0]); continue; }
    for (let i = 0; i < chars.length - 1; i++) feats.add(chars[i] + chars[i + 1]);
  }
  if (!feats.size && norm) feats.add(norm);
  return feats;
}

const queryOf = (c, control) => {
  if (!control) return c.q;
  if (c.neg) return c.q;
  if (!c.anchor) throw new Error(`--control 需要正例 ${c.id} 提供 anchor（q 换成 anchor 才可控制跑）`);
  return c.anchor;
};

function scoreRows(rows) {
  const pos = rows.filter(r => !r.neg);
  const neg = rows.filter(r => r.neg);
  const hit = pos.filter(r => r.ok).length;
  const r5 = pos.length ? hit / pos.length : 0;
  const mrr5 = pos.length ? pos.reduce((a, r) => a + (r.ok ? 1 / r.rank : 0), 0) / pos.length : 0;
  const negFp = neg.length ? neg.filter(r => !r.ok).length / neg.length : 0;
  return { posN: pos.length, negN: neg.length, hit, r5, mrr5, negFp };
}

function runBase(cases, sb, control) {
  return cases.map(c => {
    const q = queryOf(c, control);
    const kws = q.split(/\s+/).filter(Boolean);
    const { hits } = searchStrict({ proj: sb.benchProj, kws, scope: c.scope || 'all', all: false, globalHome: sb.home });
    if (c.neg) return { id: c.id, q, rank: 0, ok: hits.length === 0, neg: true, hits: hits.length };
    const rank = rankOf(hits, c, BENCH_TOP_K);
    return { id: c.id, q, rank, ok: rank > 0, neg: false };
  });
}

function runNgram(cases, docs, control) {
  const docFeats = docs.map(d => ({ ...d, feats: featuresOf(d.norm) }));
  return cases.map(c => {
    const q = queryOf(c, control);
    const qf = featuresOf(q);
    const matched = [];
    for (const d of docFeats) {
      let hit = 0;
      for (const f of qf) if (d.feats.has(f)) hit++;
      const cov = qf.size ? hit / qf.size : 0;
      if (hit > 0 && cov >= NGRAM_MIN_COVERAGE) matched.push({ d, cov });
    }
    matched.sort((a, b) => b.cov - a.cov || a.d.order - b.d.order);
    const hits = matched.map(x => ({ t: { label: x.d.label }, heading: x.d.heading, unit: x.d.unit, cov: x.cov }));
    if (c.neg) return { id: c.id, q, rank: 0, ok: hits.length === 0, neg: true, hits: hits.length };
    const rank = rankOf(hits, c, BENCH_TOP_K);
    return { id: c.id, q, rank, ok: rank > 0, neg: false };
  });
}

function makeEmbedder(cmd) {
  const cache = new Map();
  return (text) => {
    if (cache.has(text)) return cache.get(text);
    const r = spawnSync(cmd, { shell: true, input: text, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (r.error) throw new Error(`--embed-cmd 启动失败：${r.error.message}`);
    if (r.status !== 0) throw new Error(`--embed-cmd 退出码 ${r.status}：${String(r.stderr || '').trim().slice(0, 200)}`);
    let vec = null;
    try { vec = JSON.parse(String(r.stdout || '').trim()); } catch { /* 下面统一报 */ }
    if (!Array.isArray(vec) || !vec.length || !vec.every(v => typeof v === 'number' && Number.isFinite(v))) {
      throw new Error(`--embed-cmd 输出不是非空 JSON 数字数组：${String(r.stdout || '').trim().slice(0, 120)}`);
    }
    cache.set(text, vec);
    return vec;
  };
}

const cosine = (a, b) => {
  if (a.length !== b.length) throw new Error(`--embed-cmd 向量维度不一致：${a.length} vs ${b.length}`);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
};

function runEmbed(cases, docs, control, embedCmd, threshold) {
  const embed = makeEmbedder(embedCmd);
  const docVecs = docs.map(d => ({ ...d, vec: embed(d.rawText) }));
  return cases.map(c => {
    const q = queryOf(c, control);
    const qv = embed(q);
    const scored = [];
    for (const d of docVecs) {
      const sim = cosine(qv, d.vec);
      if (sim >= threshold) scored.push({ d, sim });
    }
    scored.sort((a, b) => b.sim - a.sim || a.d.order - b.d.order);
    const hits = scored.map(x => ({ t: { label: x.d.label }, heading: x.d.heading, unit: x.d.unit, sim: x.sim }));
    if (c.neg) return { id: c.id, q, rank: 0, ok: hits.length === 0, neg: true, hits: hits.length };
    const rank = rankOf(hits, c, BENCH_TOP_K);
    return { id: c.id, q, rank, ok: rank > 0, neg: false };
  });
}

function sortKeys(o) {
  if (Array.isArray(o)) return o.map(sortKeys);
  if (o && typeof o === 'object') {
    const out = {};
    for (const k of Object.keys(o).sort()) out[k] = sortKeys(o[k]);
    return out;
  }
  return o;
}

function main() {
  const opt = parseArgs(process.argv.slice(2));
  const file = path.resolve(opt.from);
  if (!fs.existsSync(file)) throw new Error(`语料不存在：${file}`);
  const withDir = opt.with ? path.resolve(opt.with) : '';
  if (withDir && !fs.existsSync(withDir)) throw new Error(`--with 目录不存在：${withDir}`);
  const { meta, cases } = parseCorpus(file);
  const negCount = cases.filter(c => c.neg).length;
  const share = negCount / cases.length;
  if (share < BENCH_NEG_MIN_SHARE) {
    throw new Error(`负例占比 ${(share * 100).toFixed(1)}% 低于 ${(BENCH_NEG_MIN_SHARE * 100) | 0}%（${negCount}/${cases.length}）：没有负例就测不出假阳性`);
  }
  const sb = prepareBenchSandbox(cases, withDir);
  try {
    const docs = readDocDocs(sb.home, sb.memDir);
    const signals = {};
    signals.base = runBase(cases, sb, opt.control);
    if (opt.enhance !== 'none') signals[opt.enhance] = runNgram(cases, docs, opt.control);
    if (opt.embedCmd) signals.embed = runEmbed(cases, docs, opt.control, opt.embedCmd, opt.embedThreshold);
    const set = String(meta.set || path.basename(file, path.extname(file)));
    const summary = {};
    for (const [name, rows] of Object.entries(signals)) summary[name] = { ...scoreRows(rows), rows };
    if (opt.json) {
      const payload = {
        set, n: cases.length, control: opt.control, enhance: opt.enhance,
        signals: Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, {
          posN: v.posN, negN: v.negN, hit: v.hit, r5: v.r5, mrr5: v.mrr5, negFp: v.negFp,
          cases: v.rows.map(r => ({ id: r.id, rank: r.rank, ok: r.ok })),
        }])),
      };
      console.log(JSON.stringify(sortKeys(payload), null, 2));
    } else {
      console.log(`semantic-bench ${set}：${cases.length} 题（正例 ${summary.base.posN} / 负例 ${summary.base.negN}）${opt.control ? ' · control(q=anchor)' : ''} · enhance=${opt.enhance}`);
      for (const [name, v] of Object.entries(summary)) {
        console.log(`  ${name.padEnd(7)} R@5 ${v.hit}/${v.posN} = ${(v.r5 * 100).toFixed(1)}% · MRR@5 ${v.mrr5.toFixed(3)} · negFp ${(v.negFp * 100).toFixed(1)}%`);
      }
    }
    if (opt.verbose) {
      for (const [name, v] of Object.entries(summary)) {
        console.error(`[${name}]`);
        for (const r of v.rows) console.error(`  ${r.ok ? '✓' : '✗'} ${r.id} rank=${r.rank}${r.neg ? '（负例）' : ''} 「${r.q}」`);
      }
    }
  } finally {
    sb.cleanup();
  }
}

try { main(); }
catch (e) {
  console.error(`semantic-bench：${e && e.message ? e.message : e}`);
  process.exitCode = 1;
}
