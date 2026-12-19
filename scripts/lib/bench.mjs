// bench.mjs — 召回评测（P0-2）：外部 JSONL 语料 → 隔离沙箱记忆层 → searchMemory → R@5 / MRR@5。
//
// 隔离策略：沙箱在 os.tmpdir()/kom-bench-*；全局层用 templates/global 的空模板（经 searchMemory
// 的 globalHome 参数注入，不读真实 KOM_HOME），项目层用 templates/project 复制。全程不读写真实
// 记忆层——唯一写真实层的是 metrics 落账（cmd:"bench"），那是刻意的账本，不是记忆内容。
//
// 打分口径（与 reflect --eval 共用 rankOf，禁止两套）：
//   R@5   = 命中正例数 / 正例数（rank ∈ [1,5] 算命中；负例不计入分母）
//   MRR@5 = mean(1/rank)，未命中记 0
//   negFp = 负例中「有命中」的比例，目标 0
// 负例占比 <20% 直接失败：否则可以靠堆正例把 R@5 刷上去。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { envError, exists, keepOrCleanSandbox, readText, TEMPLATES, todayStr, userError, writeText } from './base.mjs';
import { appendMetric } from './metrics.mjs';
import { requireProject, scaffold } from './project.mjs';
import { rankOf } from './reflect-read.mjs';
import { searchStrict } from './search.mjs';

export const BENCH_NEG_MIN_SHARE = 0.2;
export const BENCH_TOP_K = 5;

// 语料校验：非法行一律报错带行号。静默跳过会让分母失真，分数就不可比了。
export function parseCorpus(file) {
  const raw = readText(file);
  if (!raw) throw envError(`bench 语料读不到或为空：${file}`);
  const cases = [];
  const ids = new Set();
  let meta = {};
  raw.split(/\r?\n/).forEach((line, i) => {
    const n = i + 1;
    const text = line.trim();
    if (!text) return;
    let o = null;
    try { o = JSON.parse(text); } catch { throw envError(`bench 语料第 ${n} 行不是合法 JSON：${text.slice(0, 60)}`); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw userError(`bench 语料第 ${n} 行不是对象`);
    if (o._meta) { meta = { ...meta, ...o._meta }; return; }
    const q = String(o.q || '').trim();
    if (!q) throw userError(`bench 语料第 ${n} 行缺 q（题面不能为空，负例也要给 q）`);
    const id = String(o.id || `q${cases.length + 1}`).trim();
    if (ids.has(id)) throw userError(`bench 语料第 ${n} 行 id 重复：${id}`);
    ids.add(id);
    const neg = o.neg === true;
    const expect = String(o.expect || '').trim();
    if (!neg && !expect) throw userError(`bench 语料第 ${n} 行缺 expect（非负例必须给期望文件）`);
    const sessions = Array.isArray(o.sessions) ? o.sessions : [];
    sessions.forEach((s, k) => {
      const d = String((s && s.date) || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw userError(`bench 语料第 ${n} 行 sessions[${k}].date 非法（要 YYYY-MM-DD，收到：${d || '(空)'}）`);
      if (!String((s && s.text) || '').trim()) throw userError(`bench 语料第 ${n} 行 sessions[${k}].text 为空`);
    });
    cases.push({
      id, q, expect, anchor: String(o.anchor || '').trim(), neg,
      scope: o.scope, sessions,
    });
  });
  if (!cases.length) throw userError('bench 语料没有有效题目（空文件或只有 _meta）');
  return { meta, cases };
}

// 字段按 key 排序：--json 要能跨次比字节，键序不能依赖构造顺序
export function sortKeys(o) {
  if (Array.isArray(o)) return o.map(sortKeys);
  if (o && typeof o === 'object') {
    const out = {};
    for (const k of Object.keys(o).sort()) out[k] = sortKeys(o[k]);
    return out;
  }
  return o;
}

// 控制跑（q 换成 anchor）的题面解析：正例必须提供 anchor，负例保持原 q。
export function queryOfCase(c, control = false) {
  if (!control || c.neg) return c.q;
  const anchor = String(c.anchor || '').trim();
  if (!anchor) throw new Error(`--control 需要正例 ${c.id} 提供 anchor（q 换成 anchor 才可控制跑）`);
  return anchor;
}

// 词面基线逐题打分：bench 与语义实验台共用同一套 searchStrict + rankOf 口径。
export function searchCases(cases, sb, { control = false } = {}) {
  return cases.map(c => {
    const q = queryOfCase(c, control);
    const kws = q.split(/\s+/).filter(Boolean);
    const { hits } = searchStrict({ proj: sb.benchProj, kws, scope: c.scope || 'all', all: false, globalHome: sb.home });
    if (c.neg) return { id: c.id, q, rank: 0, ok: hits.length === 0, neg: true, hits: hits.length };
    const rank = rankOf(hits, c, BENCH_TOP_K);
    return { id: c.id, q, rank, ok: rank > 0, neg: false };
  });
}

// R@5 / MRR@5 / negFp 口径单点：bench 与语义实验台共用。
export function scoreRows(rows) {
  const pos = rows.filter(r => !r.neg);
  const neg = rows.filter(r => r.neg);
  const hit = pos.filter(r => r.ok).length;
  const r5 = pos.length ? hit / pos.length : 0;
  const mrr5 = pos.length ? pos.reduce((a, r) => a + (r.ok ? 1 / r.rank : 0), 0) / pos.length : 0;
  const negFp = neg.length ? neg.filter(r => !r.ok).length / neg.length : 0;
  return { posN: pos.length, negN: neg.length, hit, r5, mrr5, negFp };
}

// 隔离沙箱：与 init 同一套模板脚手架（quiet：--json 的 stdout 必须是纯 JSON），
// 只写 os.tmpdir()/kom-bench-*、不碰真实记忆层；语义实验台复用同一布局与清理口径。
export function prepareBenchSandbox(cases, withDir = '') {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-bench-'));
  const home = path.join(box, 'home');
  const projRoot = path.join(box, 'proj');
  const memDir = path.join(projRoot, '.keep-memory');
  scaffold(path.join(TEMPLATES, 'global'), home, { DATE: todayStr() }, [], { quiet: true });
  scaffold(path.join(TEMPLATES, 'project'), memDir,
    { PROJECT_NAME: path.basename(projRoot), DATE: todayStr() }, [], { quiet: true });
  fs.mkdirSync(path.join(memDir, 'log'), { recursive: true });
  if (withDir) {
    for (const f of ['decisions.md', 'glossary.md']) {
      const src = path.join(withDir, f);
      if (exists(src)) writeText(path.join(memDir, f), readText(src));
    }
  }
  // sessions → log/<date>.md：同日多条按输入顺序合并（Map 迭代顺序 = 首次出现顺序，确定）
  const byDay = new Map();
  for (const c of cases) {
    for (const s of c.sessions) {
      const day = String(s.date).trim();
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(String(s.text).trim());
    }
  }
  for (const [day, texts] of byDay) {
    writeText(path.join(memDir, 'log', `${day}.md`), `# ${day}\n\n## 完成\n\n${texts.map(t => `- ${t}`).join('\n')}\n`);
  }
  const benchProj = { root: projRoot, memDir };
  return { box, home, projRoot, memDir, benchProj, cleanup: () => keepOrCleanSandbox('BENCH', box) };
}

export function cmdBench(args) {
  // 开关适用性：--rounds 只属规模/膨胀压测，静默接受再忽略等于无声失效（与 args.mjs 的原则一致）
  if (String(args.options?.rounds || '').trim()) throw userError('--rounds 只用于 --scale/--bloat 压测：语料模式按题数跑，没有轮次概念');
  // 四口径互斥的兜底（分发顺序保证 scale/pairwise/bloat 先被认领；这里防未来分发顺序改动漏拦）
  if (String(args.options?.bloat || '').trim()) throw userError('--from 不能与 --bloat 同用：语料质量与候选膨胀两种口径不能混');
  const from = String(args.options.from || '').trim();
  if (!from) throw userError('用法：kom bench --from <语料.jsonl> [--with <目录>] [--json] [--verbose]');
  const file = path.resolve(from);
  if (!exists(file)) throw envError(`bench 语料不存在：${file}`);
  const withDir = args.options.with ? path.resolve(String(args.options.with)) : '';
  if (withDir && !exists(withDir)) throw envError(`bench --with 目录不存在：${withDir}`);
  const json = !!args.flags.json;
  const verbose = !!args.flags.verbose;
  const say = json ? (m => console.error(m)) : (m => console.log(m));
  const realProj = requireProject(); // 落 metrics 用真实项目；沙箱 proj 另建

  const { meta, cases } = parseCorpus(file);
  const negCount = cases.filter(c => c.neg).length;
  const share = negCount / cases.length;
  if (share < BENCH_NEG_MIN_SHARE) {
    throw userError(`bench 负例占比 ${(share * 100).toFixed(1)}% 低于 ${BENCH_NEG_MIN_SHARE * 100 | 0}%（${negCount}/${cases.length}）：`
      + '没有负例就测不出假阳性，R@5 可以靠堆正例刷上去');
  }

  const sb = prepareBenchSandbox(cases, withDir);
  try {
    const rows = searchCases(cases, sb);
    const { posN, negN, hit, r5, mrr5, negFp } = scoreRows(rows);
    const set = String(meta.set || path.basename(file, path.extname(file)));

    const payload = {
      set,
      n: rows.length,
      r5,
      mrr5,
      negFp,
      cases: rows.map(r => ({ id: r.id, rank: r.rank, ok: r.ok })),
    };
    if (json) {
      console.log(JSON.stringify(sortKeys(payload), null, 2));
    } else {
      console.log(`bench ${set}：${rows.length} 题（正例 ${posN} / 负例 ${negN}）`);
      console.log(`R@5 ${hit}/${posN} = ${(r5 * 100).toFixed(1)}% · MRR@5 ${mrr5.toFixed(3)} · negFp ${(negFp * 100).toFixed(1)}%`);
      const bad = rows.filter(r => !r.ok);
      if (bad.length) {
        console.log('未通过：');
        for (const r of bad) {
          console.log(`  ✗ ${r.id}「${r.q}」→ ${r.neg ? `负例命中 ${r.hits} 处` : `rank ${r.rank}（期望 ${cases.find(c => c.id === r.id).expect}）`}`);
        }
      }
    }
    if (verbose) {
      for (const r of rows) say(`  ${r.ok ? '✓' : '✗'} ${r.id} rank=${r.rank}${r.neg ? '（负例）' : ''} 「${r.q}」`);
    }

    try {
      appendMetric(realProj, {
        cmd: 'bench', date: todayStr(), source: path.basename(file), set,
        n: rows.length, posN, negN, r5, mrr5, negFp,
      });
    } catch { /* 落账失败不改变本次评测结果 */ }
  } finally {
    sb.cleanup();
  }
}
