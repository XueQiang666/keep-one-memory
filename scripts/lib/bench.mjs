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

import { TEMPLATES, exists, fail, readText, todayStr, writeText } from './base.mjs';
import { appendMetric } from './metrics.mjs';
import { requireProject } from './project.mjs';
import { rankOf } from './reflect.mjs';
import { searchMemory } from './search.mjs';

const NEG_MIN_SHARE = 0.2;
const TOP_K = 5;

// 复制模板目录（跳过 _ 前缀文件），替换占位符。与 project.scaffold 同规则，
// 但不打印「创建 …」——bench 的 stdout 在 --json 时必须是纯 JSON。
function copyTpl(srcDir, destDir, vars) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const e of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (e.name.startsWith('_')) continue;
    const src = path.join(srcDir, e.name);
    const dest = path.join(destDir, e.name);
    if (e.isDirectory()) { copyTpl(src, dest, vars); continue; }
    if (!e.name.endsWith('.md') && !e.name.endsWith('.json')) continue;
    let body = fs.readFileSync(src, 'utf8');
    for (const [k, v] of Object.entries(vars)) body = body.replaceAll(`{{${k}}}`, v);
    writeText(dest, body);
  }
}

// 语料校验：非法行一律报错带行号。静默跳过会让分母失真，分数就不可比了。
function parseCorpus(file) {
  const raw = readText(file);
  if (!raw) fail(`bench 语料读不到或为空：${file}`);
  const cases = [];
  const ids = new Set();
  let meta = {};
  raw.split(/\r?\n/).forEach((line, i) => {
    const n = i + 1;
    const text = line.trim();
    if (!text) return;
    let o = null;
    try { o = JSON.parse(text); } catch { fail(`bench 语料第 ${n} 行不是合法 JSON：${text.slice(0, 60)}`); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) fail(`bench 语料第 ${n} 行不是对象`);
    if (o._meta) { meta = { ...meta, ...o._meta }; return; }
    const q = String(o.q || '').trim();
    if (!q) fail(`bench 语料第 ${n} 行缺 q（题面不能为空，负例也要给 q）`);
    const id = String(o.id || `q${cases.length + 1}`).trim();
    if (ids.has(id)) fail(`bench 语料第 ${n} 行 id 重复：${id}`);
    ids.add(id);
    const neg = o.neg === true;
    const expect = String(o.expect || '').trim();
    if (!neg && !expect) fail(`bench 语料第 ${n} 行缺 expect（非负例必须给期望文件）`);
    const sessions = Array.isArray(o.sessions) ? o.sessions : [];
    sessions.forEach((s, k) => {
      const d = String((s && s.date) || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail(`bench 语料第 ${n} 行 sessions[${k}].date 非法（要 YYYY-MM-DD，收到：${d || '(空)'}）`);
      if (!String((s && s.text) || '').trim()) fail(`bench 语料第 ${n} 行 sessions[${k}].text 为空`);
    });
    cases.push({
      id, q, expect, anchor: String(o.anchor || '').trim(), neg,
      scope: o.scope, sessions,
    });
  });
  if (!cases.length) fail('bench 语料没有有效题目（空文件或只有 _meta）');
  return { meta, cases };
}

// 字段按 key 排序：--json 要能跨次比字节，键序不能依赖构造顺序
function sortKeys(o) {
  if (Array.isArray(o)) return o.map(sortKeys);
  if (o && typeof o === 'object') {
    const out = {};
    for (const k of Object.keys(o).sort()) out[k] = sortKeys(o[k]);
    return out;
  }
  return o;
}

export function cmdBench(args) {
  const from = String(args.options.from || '').trim();
  if (!from) fail('用法：kom bench --from <语料.jsonl> [--with <目录>] [--json] [--verbose]');
  const file = path.resolve(from);
  if (!exists(file)) fail(`bench 语料不存在：${file}`);
  const withDir = args.options.with ? path.resolve(String(args.options.with)) : '';
  if (withDir && !exists(withDir)) fail(`bench --with 目录不存在：${withDir}`);
  const json = !!args.flags.json;
  const verbose = !!args.flags.verbose;
  const say = json ? (m => console.error(m)) : (m => console.log(m));
  const realProj = requireProject(); // 落 metrics 用真实项目；沙箱 proj 另建

  const { meta, cases } = parseCorpus(file);
  const negCount = cases.filter(c => c.neg).length;
  const share = negCount / cases.length;
  if (share < NEG_MIN_SHARE) {
    fail(`bench 负例占比 ${(share * 100).toFixed(1)}% 低于 ${NEG_MIN_SHARE * 100 | 0}%（${negCount}/${cases.length}）：`
      + '没有负例就测不出假阳性，R@5 可以靠堆正例刷上去');
  }

  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-bench-'));
  const home = path.join(box, 'home');
  const projRoot = path.join(box, 'proj');
  const memDir = path.join(projRoot, '.keep-memory');
  try {
    copyTpl(path.join(TEMPLATES, 'global'), home, { DATE: todayStr() });
    copyTpl(path.join(TEMPLATES, 'project'), memDir, { PROJECT_NAME: path.basename(projRoot), DATE: todayStr() });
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
    const rows = cases.map(c => {
      const kws = c.q.split(/\s+/).filter(Boolean);
      const { hits } = searchMemory({ proj: benchProj, kws, scope: c.scope || 'all', all: false, globalHome: home });
      if (c.neg) return { id: c.id, q: c.q, rank: 0, ok: hits.length === 0, neg: true, hits: hits.length };
      const rank = rankOf(hits, c, TOP_K);
      return { id: c.id, q: c.q, rank, ok: rank > 0, neg: false };
    });

    const pos = rows.filter(r => !r.neg);
    const neg = rows.filter(r => r.neg);
    const hit = pos.filter(r => r.ok).length;
    const r5 = pos.length ? hit / pos.length : 0;
    const mrr5 = pos.length ? pos.reduce((a, r) => a + (r.ok ? 1 / r.rank : 0), 0) / pos.length : 0;
    const negFp = neg.length ? neg.filter(r => !r.ok).length / neg.length : 0;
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
      console.log(`bench ${set}：${rows.length} 题（正例 ${pos.length} / 负例 ${neg.length}）`);
      console.log(`R@5 ${hit}/${pos.length} = ${(r5 * 100).toFixed(1)}% · MRR@5 ${mrr5.toFixed(3)} · negFp ${(negFp * 100).toFixed(1)}%`);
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
        n: rows.length, posN: pos.length, negN: neg.length, r5, mrr5, negFp,
      });
    } catch { /* 落账失败不改变本次评测结果 */ }
  } finally {
    if (process.env.KOM_BENCH_KEEP === '1') console.error(`# bench 沙箱：${box} （KOM_BENCH_KEEP=1 保留）`);
    else { try { fs.rmSync(box, { recursive: true, force: true }); } catch { /* 尽力而为 */ } }
  }
}
