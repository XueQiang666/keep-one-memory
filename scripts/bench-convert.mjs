#!/usr/bin/env node
// bench-convert.mjs — 第三方 / 手工语料 → kom bench 的 JSONL（只做格式转换，不联网、不内置数据集）。
//
// 输入每行一个对象，支持字段别名（第三方集字段名各不相同，转一次就够）：
//   q        ← question / query
//   expect   ← file / target
//   sessions ← ctx（字符串；必须配行内 date 或 --date）
//   anchor / neg / id / scope 原样透传，id 缺省按行序补 c001…
// 输出补一行 _meta（set 取 --set 或输出文件名），可直接喂 `kom bench --from`。
//
// 缺 q、缺 expect（非负例）、ctx 是字符串却无日期 → 报错并给行号：静默丢题会让分母失真。
import fs from 'node:fs';
import path from 'node:path';

import { fail, todayStr } from './lib/base.mjs';

function parseArgs(argv) {
  const out = { from: '', to: '', set: '', date: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      const v = argv[++i];
      if (v === undefined) fail(`bench-convert 的 ${a} 缺值`);
      return v;
    };
    if (a === '--from') out.from = take();
    else if (a === '--out') out.to = take();
    else if (a === '--set') out.set = take();
    else if (a === '--date') out.date = take();
    else fail(`bench-convert 未知参数：${a}（只支持 --from / --out / --set / --date）`);
  }
  if (!out.from) fail('用法：node scripts/bench-convert.mjs --from <输入.jsonl> --out <输出.jsonl> [--set <名>] [--date <YYYY-MM-DD>]');
  if (!out.to) fail('bench-convert 缺 --out：输出文件必须显式给（不覆盖输入）');
  if (path.resolve(out.from) === path.resolve(out.to)) fail('bench-convert 的 --out 不能与 --from 同一文件');
  if (out.date && !/^\d{4}-\d{2}-\d{2}$/.test(out.date)) fail(`bench-convert --date 要 YYYY-MM-DD（收到：${out.date}）`);
  return out;
}

const opt = parseArgs(process.argv.slice(2));
const raw = (() => {
  try { return fs.readFileSync(opt.from, 'utf8'); } catch { return ''; }
})();
if (!raw.trim()) fail(`bench-convert 输入为空或读不到：${opt.from}`);

const rows = [];
raw.split(/\r?\n/).forEach((line, i) => {
  const n = i + 1;
  const text = line.trim();
  if (!text) return;
  let o = null;
  try { o = JSON.parse(text); } catch { fail(`bench-convert 第 ${n} 行不是合法 JSON：${text.slice(0, 60)}`); }
  if (!o || typeof o !== 'object' || Array.isArray(o)) fail(`bench-convert 第 ${n} 行不是对象`);
  if (o._meta) return; // 输入自带 _meta 时丢弃，输出统一重建

  const q = String(o.q ?? o.question ?? o.query ?? '').trim();
  if (!q) fail(`bench-convert 第 ${n} 行缺 q（或 question / query）`);
  const neg = o.neg === true;
  const expect = String(o.expect ?? o.file ?? o.target ?? '').trim();
  if (!neg && !expect) fail(`bench-convert 第 ${n} 行缺 expect（或 file / target；非负例必须给）`);

  let sessions = [];
  if (Array.isArray(o.sessions)) {
    sessions = o.sessions.map((s, k) => {
      const d = String((s && s.date) || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail(`bench-convert 第 ${n} 行 sessions[${k}].date 非法（要 YYYY-MM-DD）`);
      return { date: d, text: String((s && s.text) || '').trim() };
    });
  } else if (o.ctx !== undefined) {
    const d = String(o.date || opt.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail(`bench-convert 第 ${n} 行用 ctx 字符串时必须给 date（行内或 --date）`);
    sessions = [{ date: d, text: String(o.ctx).trim() }];
  }
  sessions.forEach((s, k) => {
    if (!s.text) fail(`bench-convert 第 ${n} 行 sessions[${k}].text 为空`);
  });

  rows.push({
    id: String(o.id || `c${String(rows.length + 1).padStart(3, '0')}`).trim(),
    sessions,
    q,
    ...(expect ? { expect } : {}),
    ...(o.anchor ? { anchor: String(o.anchor) } : {}),
    ...(neg ? { neg: true } : {}),
    ...(o.scope ? { scope: String(o.scope) } : {}),
  });
});

if (!rows.length) fail('bench-convert 没有产出任何题目（输入为空或全是 _meta）');
const set = opt.set || path.basename(opt.to, path.extname(opt.to));
const meta = { _meta: { set, builtAt: todayStr(), convertedFrom: path.basename(opt.from) } };
fs.mkdirSync(path.dirname(path.resolve(opt.to)), { recursive: true });
fs.writeFileSync(opt.to, [meta, ...rows].map(o => JSON.stringify(o)).join('\n') + '\n', 'utf8');
const negN = rows.filter(r => r.neg).length;
console.log(`已转换 ${rows.length} 题（负例 ${negN}，${((negN / rows.length) * 100).toFixed(1)}%）→ ${opt.to}（set=${set}）`);
