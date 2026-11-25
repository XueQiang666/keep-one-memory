#!/usr/bin/env node
// quality-record.mjs — M8 质量闸的记分助手（开发者手动跑，CI 不跑）
// 在临时沙箱里用 docs/quality/fixture 跑一次 kom reflect --eval，
// 把分数与 docs/quality/history.jsonl 最后一行对比：相同则提示不追加（避免刷行），
// 不同则追加一行 {version,date,set,...分数,note}。这就是「每版本 delta 记录」的落点。
// 用法：node scripts/quality-record.mjs [--note "<备注>"] [--force]
// 参数顺序无关：--force 与 --note 可互换；也支持 --note=<备注>。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = path.join(ROOT, 'docs', 'quality');
const HISTORY = path.join(FIXTURE, 'history.jsonl');
const KOM = path.join(ROOT, 'scripts', 'kom.mjs');

const argv = process.argv.slice(2);
let note = '';
let force = false;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--force') force = true;
  else if (a === '--note') {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) {
      console.error('✗ --note 需要一个值');
      process.exit(1);
    }
    note = v;
    i++;
  } else if (a.startsWith('--note=')) {
    note = a.slice('--note='.length);
    if (!note) {
      console.error('✗ --note 需要一个值');
      process.exit(1);
    }
  }
}

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// 1) 临时沙箱：init 后用 fixture 记忆层完全替换内容文件
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-quality-'));
const home = path.join(dir, 'home');
const tools = path.join(dir, 'tools');
const proj = path.join(dir, 'proj');
for (const d of [home, tools, proj]) fs.mkdirSync(d, { recursive: true });

const run = (args) => spawnSync(process.execPath, [KOM, ...args], {
  cwd: proj, encoding: 'utf8',
  env: { ...process.env, KOM_HOME: home, KOM_TOOLS_HOME: tools },
});
if (run(['init']).status !== 0) fail('沙箱 init 失败');

const mem = path.join(proj, '.keep-memory');
for (const f of ['decisions.md', 'glossary.md', 'open-loops.md']) {
  fs.rmSync(path.join(mem, f), { force: true });
}
fs.rmSync(path.join(mem, 'log'), { recursive: true, force: true });
fs.cpSync(path.join(FIXTURE, 'fixture', 'memory'), mem, { recursive: true });

// 2) 跑冻结查询集
const queries = path.join(FIXTURE, 'fixture', 'eval-queries.json');
const localQueries = path.join(mem, 'local', 'reflect', 'eval-queries.json');
fs.mkdirSync(path.dirname(localQueries), { recursive: true });
fs.copyFileSync(queries, localQueries);
const r = run(['reflect', '--eval', '--eval-file', 'local/reflect/eval-queries.json']);
if (r.status !== 0) fail(`fixture eval 失败（exit ${r.status}）\n${r.stdout || ''}${r.stderr || ''}`);

// 3) 从沙箱 metrics 取本次分数（eval 追加式账本，取最后一条 cmd=eval）
const metricsRaw = fs.readFileSync(path.join(mem, 'local', 'reflect', 'metrics.jsonl'), 'utf8');
let lastEval = null;
for (const line of metricsRaw.split(/\r?\n/)) {
  if (!line.trim()) continue;
  try { const o = JSON.parse(line); if (o.cmd === 'eval') lastEval = o; } catch { /* 坏行跳过 */ }
}
if (!lastEval) fail('沙箱 metrics 里没有 eval 行');
if (!lastEval.taskT) fail('fixture 任务类 0 条：查询集坏了（应有 3 条任务类）');

// 4) 与历史最后一行对比：同 set 同分不追加，否则追加
const rows = fs.existsSync(HISTORY)
  ? fs.readFileSync(HISTORY, 'utf8').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
  : [];
const last = rows.length ? rows[rows.length - 1] : null;
const same = last && last.set === lastEval.set
  && last.taskP === lastEval.taskP && last.taskT === lastEval.taskT
  && last.canaryP === lastEval.canaryP && last.canaryT === lastEval.canaryT
  && last.negP === lastEval.negP && last.negT === lastEval.negT;
if (same && !force) {
  console.log(`分数与历史一致（v${last.version}，${last.date}）：task ${lastEval.taskP}/${lastEval.taskT} · canary ${lastEval.canaryP}/${lastEval.canaryT} · neg ${lastEval.negP}/${lastEval.negT} —— 不追加（避免刷行；确要记录加 --force）`);
  cleanup();
  process.exit(0);
}
const today = new Date();
const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const row = {
  version, date, set: lastEval.set,
  taskP: lastEval.taskP, taskT: lastEval.taskT,
  canaryP: lastEval.canaryP, canaryT: lastEval.canaryT,
  negP: lastEval.negP, negT: lastEval.negT,
};
if (note) row.note = note;
fs.appendFileSync(HISTORY, `${JSON.stringify(row)}\n`);
console.log(`已追加：v${version} ${date} task ${lastEval.taskP}/${lastEval.taskT} · canary ${lastEval.canaryP}/${lastEval.canaryT} · neg ${lastEval.negP}/${lastEval.negT}${note ? `（${note}）` : ''}`);
cleanup();

function cleanup() {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 临时目录清不掉无妨 */ }
}
function fail(msg) {
  console.error(`✗ ${msg}`);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(1);
}
