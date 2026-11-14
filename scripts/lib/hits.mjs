// hits.mjs — 记忆命中反馈（L2）
// 现状：search / recall 返回结果后没有任何「这条记忆被用上了」的信号，无法区分
// 「活记忆」（反复支撑判断）与「死记忆」（写进去再没人看）。这里做最轻的闭环：
//   约定：kom log 正文写 `hit: <文件>[:行]` 即记一次命中（文件相对记忆层根）
//   落盘：local/reflect/hits.jsonl（append-only，不入 git、不入 MEMVER）
//   消费：status 统计近 30 天命中分布 + 冷记忆（知识文件近 30 天零命中且非必读集）
// 边界：只做机械计数，不评分、不自动降级——价值判断归 agent。
import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, readText, todayStr, writeText } from './base.mjs';

const HITS_FILE = 'local/reflect/hits.jsonl';
const HIT_RE = /hit\s*[:：]\s*([^\s，。；、）)]+?\.md)(?::(\d+))?/gi;
// 冷记忆门槛：太小的文件（模板残留）不参与，避免「空文件也算冷」的噪声
export const COLD_MIN_BYTES = 512;
// 必读集不参与冷记忆：它们每会话都读，没有「被引用」的需求
const HOT_ALWAYS = new Set(['INDEX.md', 'open-loops.md']);

export function hitsPath(proj) {
  return path.join(proj.memDir, HITS_FILE);
}

// 从 log 正文解析 hit: 引用并追加记录；返回记录条数
export function recordHits(proj, text) {
  const out = [];
  for (const m of String(text).matchAll(HIT_RE)) {
    out.push({ date: todayStr(), file: m[1].replace(/\\/g, '/').replace(/^\.\//, ''), line: m[2] ? Number(m[2]) : null });
  }
  if (!out.length) return 0;
  const p = hitsPath(proj);
  const prev = readText(p) || '';
  writeText(p, `${prev}${out.map(o => JSON.stringify(o)).join('\n')}\n`);
  return out.length;
}

// 近 N 天命中统计：{ total, byFile: [{file,count,last}] }
export function hitStats(proj, days = 30) {
  const raw = readText(hitsPath(proj));
  if (!raw) return { total: 0, byFile: [] };
  const map = new Map();
  let total = 0;
  const today = todayStr();
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || !o.file) continue;
    if (o.date && daysBetween(o.date, today) > days) continue;
    total++;
    if (!map.has(o.file)) map.set(o.file, { file: o.file, count: 0, last: o.date });
    const e = map.get(o.file);
    e.count++;
    if (o.date > e.last) e.last = o.date;
  }
  return { total, byFile: [...map.values()].sort((a, b) => b.count - a.count) };
}

// 冷记忆：记忆层顶层知识文件里，近 N 天零命中、非必读集、体积过门槛
export function coldFiles(proj) {
  const stats = hitStats(proj);
  const hitSet = new Set(stats.byFile.map(x => x.file));
  let files = [];
  try { files = fs.readdirSync(proj.memDir).filter(f => f.endsWith('.md')).sort(); } catch { return { stats, cold: [] }; }
  const cold = [];
  for (const f of files) {
    if (HOT_ALWAYS.has(f)) continue;
    const p = path.join(proj.memDir, f);
    let sz = 0;
    try { sz = fs.statSync(p).size; } catch { continue; }
    if (sz < COLD_MIN_BYTES) continue;
    const rel = `.keep-memory/${f}`;
    if (hitSet.has(rel) || hitSet.has(f)) continue;
    cold.push({ file: rel, kb: (sz / 1024).toFixed(1) });
  }
  return { stats, cold };
}
