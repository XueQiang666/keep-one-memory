#!/usr/bin/env node
// bench-continuity.mjs — 任务连续性基准（HM-02，开发者手动跑；本身不进安装包）
//
// 与 bench-gate（检索召回）口径不同：这里测的是「新会话读到开场注入后，能否接上中断的任务」。
// 做法：每条用例给一份预置记忆层 → 在隔离沙箱里跑 kom boot → 只在启动注入文本上判定
// must 锚点（必须出现）与 mustNot 锚点（不得出现）。不做 LLM 判分：锚点是可复算的字符串集合，
// 判分结果与题集版本一一对应。
//
// 两种回答来源：
//   - 默认：直接拿 boot 注入文本当「回答」——测记忆层是否把接续所需信息送进上下文；
//   - --answers <jsonl>：外部回答（真实模型输出），按 id 对齐后打分，缺答案按空回答计。
//
// 用法：
//   node scripts/bench-continuity.mjs [--from <语料.jsonl>] [--baseline <json>] [--tol 0.02] [--gate]
//                                     [--answers <回答.jsonl>] [--json] [--self-check]
// 退出码：0 = 报告模式（或 --gate 通过）；1 = 语料非法 / --gate 未达标 / --self-check 失败。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { envError, fail, readText, TEMPLATES, todayStr, userError, writeText } from './lib/base.mjs';
import { normalize } from './lib/normalize.mjs';
import { scaffold } from './lib/project.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KOM = path.join(ROOT, 'scripts', 'kom.mjs');
const DEFAULT_CORPUS = path.join(ROOT, 'docs', 'quality', 'bench', 'continuity-short.jsonl');

// 摘要阈值（与 budget.batonDigestKB 的默认值同源）：接力棒小于它时 recall 只注入路径行，
// 不会展开焦点/下一步，题目锚点就无从判定。padLoops 把夹具推到阈值以上，让评测走真实摘要通道。
const DIGEST_MIN_BYTES = 7 * 1024;
const FILLER_HEADING = '## 历史填充（continuity 夹具，不进摘要）';

function parseArgs(argv) {
  const o = { from: '', baseline: '', answers: '', tol: 0.02, gate: false, json: false, selfCheck: false, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) fail(`bench-continuity 的 ${a} 缺值`);
      return v;
    };
    if (a === '--from') o.from = take();
    else if (a === '--baseline') o.baseline = take();
    else if (a === '--answers') o.answers = take();
    else if (a === '--tol') o.tol = Number(take());
    else if (a === '--gate') o.gate = true;
    else if (a === '--json') o.json = true;
    else if (a === '--self-check') o.selfCheck = true;
    else if (a === '--keep') o.keep = true;
    else fail(`bench-continuity 未知参数：${a}`);
  }
  return o;
}

function parseJsonl(file, label) {
  const raw = readText(file);
  if (!raw) throw envError(`${label}读不到或为空：${file}`);
  const rows = [];
  raw.split(/\r?\n/).forEach((line, i) => {
    const text = line.trim();
    if (!text) return;
    let o = null;
    try { o = JSON.parse(text); } catch { throw envError(`${label}第 ${i + 1} 行不是合法 JSON：${text.slice(0, 80)}`); }
    rows.push(o);
  });
  return rows;
}

function parseCorpus(file) {
  const rows = parseJsonl(file, '连续性语料');
  let meta = {};
  const cases = [];
  const ids = new Set();
  for (const o of rows) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw userError('连续性语料每行必须是对象');
    if (o._meta) { meta = { ...meta, ...o._meta }; continue; }
    const id = String(o.id || '').trim();
    if (!id) throw userError('连续性语料每行必须有 id');
    if (ids.has(id)) throw userError(`连续性语料 id 重复：${id}`);
    ids.add(id);
    const q = String(o.q || '').trim();
    if (!q) throw userError(`连续性语料 ${id} 缺 q`);
    if (!Array.isArray(o.must) || !o.must.length) throw userError(`连续性语料 ${id} 缺 must（至少一个必须命中的锚点）`);
    const must = o.must.map(x => String(x).trim()).filter(Boolean);
    if (!must.length) throw userError(`连续性语料 ${id} 的 must 为空`);
    const mustNot = Array.isArray(o.mustNot) ? o.mustNot.map(x => String(x).trim()).filter(Boolean) : [];
    const layer = o.layer && typeof o.layer === 'object' ? o.layer : null;
    if (!layer || !String(layer.openLoops || '').trim()) throw userError(`连续性语料 ${id} 缺 layer.openLoops`);
    cases.push({ id, q, must, mustNot, layer, source: String(o.source || '') });
  }
  if (!cases.length) throw userError('连续性语料没有有效用例');
  return { meta, cases };
}

function parseAnswers(file) {
  const map = new Map();
  for (const o of parseJsonl(file, '回答文件')) {
    if (!o || typeof o !== 'object') continue;
    const id = String(o.id || '').trim();
    if (!id) continue;
    map.set(id, String(o.text ?? ''));
  }
  return map;
}

// 夹具填充：把接力棒推到摘要阈值以上，走 recall 的真实摘要通道（焦点 / 下一步前 12 条 / 现场）。
// 填充放在独立分区——分区标题不匹配「下一步」，摘要只报计数不展开正文，不会污染判定。
function padLoops(text) {
  if (Buffer.byteLength(text, 'utf8') >= DIGEST_MIN_BYTES) return text;
  const parts = [text.replace(/\s*$/, '')];
  parts.push('', FILLER_HEADING, '');
  let n = 0;
  const pad = [];
  while (Buffer.byteLength(parts.join('\n') + '\n' + pad.join('\n'), 'utf8') < DIGEST_MIN_BYTES + 512) {
    n++;
    pad.push(`- 填充行 ${String(n).padStart(2, '0')}：${'continuity-fixture-padding '.repeat(6)}`);
  }
  parts.push(...pad, '');
  return parts.join('\n');
}

function scaffoldInto(box, layer) {
  const home = path.join(box, 'home');
  const projRoot = path.join(box, 'proj');
  const memDir = path.join(projRoot, '.keep-memory');
  const today = todayStr();
  scaffold(path.join(TEMPLATES, 'global'), home, { DATE: today }, [], { quiet: true });
  scaffold(path.join(TEMPLATES, 'project'), memDir,
    { PROJECT_NAME: path.basename(projRoot), DATE: today }, [], { quiet: true });
  fs.mkdirSync(path.join(memDir, 'log'), { recursive: true });
  writeText(path.join(memDir, 'open-loops.md'), padLoops(String(layer.openLoops)));
  if (layer.index) writeText(path.join(memDir, 'INDEX.md'), String(layer.index));
  if (layer.decisions) writeText(path.join(memDir, 'decisions.md'), String(layer.decisions));
  for (const [day, body] of Object.entries(layer.logs || {})) {
    // `@today` 占位：静态语料也能稳定落在「近 7 天摘要」窗口内，避免题目随日期失效
    const d = day === '@today' ? today : day;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    writeText(path.join(memDir, 'log', `${d}.md`), String(body));
  }
  return { home, projRoot, memDir, tools: path.join(box, 'tools') };
}

function bootInjection(c) {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-continuity-'));
  try {
    const s = scaffoldInto(box, c.layer);
    fs.mkdirSync(s.tools, { recursive: true });
    const r = spawnSync(process.execPath, [KOM, 'boot', '--format=plain', '--cwd', s.projRoot], {
      encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_READ_ONLY: '1' },
    });
    if (r.status !== 0) throw envError(`用例 ${c.id} 的 boot 失败（退出码 ${r.status}）：${(r.stderr || r.stdout || '').slice(0, 200)}`);
    return r.stdout || '';
  } finally {
    if (!process.env.KOM_CONTINUITY_KEEP) {
      try { fs.rmSync(box, { recursive: true, force: true }); } catch { /* 清理失败不影响判定 */ }
    } else {
      console.error(`保留沙箱：${box}`);
    }
  }
}

function score(text, c) {
  const t = normalize(String(text));
  const missing = c.must.filter(m => !t.includes(normalize(m)));
  const alarms = c.mustNot.filter(m => t.includes(normalize(m)));
  return { id: c.id, ok: !missing.length && !alarms.length, missing, alarms };
}

function runSelfCheck() {
  const cases = [
    { id: 'sc-hit', q: '自证', must: ['HM-01', '意图过期'], mustNot: ['全量重审'], layer: { openLoops: 'x' } },
    { id: 'sc-miss', q: '自证', must: ['HM-02'], mustNot: [], layer: { openLoops: 'x' } },
  ];
  const good = score('HM-01 意图过期已落地', cases[0]);
  const empty = score('', cases[0]);
  const alarm = score('HM-01 意图过期；另外全量重审一遍', cases[0]);
  const bad = score('无关内容', cases[1]);
  const rows = [
    ['标准答案命中', good.ok === true],
    ['空回答不命中', empty.ok === false && empty.missing.length === 2],
    ['mustNot 触发告警', alarm.ok === false && alarm.alarms.length === 1],
    ['无关回答不命中', bad.ok === false],
  ];
  let badCount = 0;
  for (const [name, cond] of rows) {
    console.log(`${cond ? '✓' : '✗'} ${name}`);
    if (!cond) badCount++;
  }
  if (badCount) fail(`自检失败：${badCount} 项不符合预期——判分可能恒真或恒假`);
  console.log('自检通过：判分对「命中 / 缺失 / 告警 / 无关」四态均可区分');
}

function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (opt.selfCheck) { runSelfCheck(); return; }
  const from = opt.from ? path.resolve(opt.from) : DEFAULT_CORPUS;
  if (!fs.existsSync(from)) fail(`连续性语料不存在：${from}`);
  const { meta, cases } = parseCorpus(from);
  const answers = opt.answers ? parseAnswers(path.resolve(opt.answers)) : null;

  const rows = cases.map(c => score(answers ? (answers.get(c.id) ?? '') : bootInjection(c), c));
  const hit = rows.filter(r => r.ok).length / rows.length;
  const falseAlarm = rows.filter(r => r.alarms.length).length / rows.length;
  const missingAny = rows.filter(r => r.missing.length).length / rows.length;
  const set = String(meta.set || path.basename(from, path.extname(from)));
  const payload = {
    set, n: rows.length, hit, missingAny, falseAlarm,
    source: answers ? 'answers' : 'boot-injection',
    cases: rows.map(r => ({ id: r.id, ok: r.ok, missing: r.missing, alarms: r.alarms })),
  };
  if (opt.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(`continuity ${set}：${rows.length} 题（回答来源：${payload.source}）`);
    console.log(`接续命中 ${rows.filter(r => r.ok).length}/${rows.length} = ${(hit * 100).toFixed(1)}% · 缺锚点 ${(missingAny * 100).toFixed(1)}% · 假告警 ${(falseAlarm * 100).toFixed(1)}%`);
    for (const r of rows.filter(x => !x.ok)) {
      const why = [
        r.missing.length ? `缺：${r.missing.join('、')}` : '',
        r.alarms.length ? `误现：${r.alarms.join('、')}` : '',
      ].filter(Boolean).join('；');
      console.log(`  ✗ ${r.id} ${why}`);
    }
  }

  if (opt.baseline) {
    const baseFile = path.resolve(opt.baseline);
    if (!fs.existsSync(baseFile)) fail(`连续性基线不存在：${baseFile}`);
    let base = null;
    try { base = JSON.parse(readText(baseFile) || ''); } catch { fail(`连续性基线不是合法 JSON：${baseFile}`); }
    if (!base || typeof base.hit !== 'number') fail(`连续性基线缺 hit 数值：${baseFile}`);
    if (base.set && base.set !== set) fail(`题集不一致：跑的是 ${set}，基线是 ${base.set}`);
    const floor = Math.round((base.hit - opt.tol) * 1000) / 1000;
    console.log(`基线 hit=${base.hit}（${base.recordedAt || '未记日期'}），下限 ${floor}（容忍 -${opt.tol}）`);
    if (hit < floor) {
      if (opt.gate) fail(`任务连续性回归：命中率 ${hit} 低于下限 ${floor}`);
      console.log('报告模式：低于下限，但不阻断（转门控前先观察一周）');
    } else {
      console.log(opt.gate ? '连续性基准通过' : '报告模式：不低于下限');
    }
  } else if (opt.gate) {
    fail('--gate 需要同时给 --baseline（没有基线就没有可比的下限）');
  }
}

try {
  main();
} catch (e) {
  fail(e && e.message ? e.message : String(e));
}
