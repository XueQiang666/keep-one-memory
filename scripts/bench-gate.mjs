#!/usr/bin/env node
// bench-gate.mjs — CI 的召回回归闸：跑 seed-300，断言 R@5 不低于基线 2pp。
// 用相对基线而不是绝对阈值：题目难易变化不该被读成质量变化；要改阈值先改 baseline.json 并记账。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fail } from './lib/base.mjs';

function parseArgs(argv) {
  const out = { from: '', baseline: '', tol: 0.02 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      const v = argv[++i];
      if (v === undefined) fail(`bench-gate 的 ${a} 缺值`);
      return v;
    };
    if (a === '--from') out.from = take();
    else if (a === '--baseline') out.baseline = take();
    else if (a === '--tol') out.tol = Number(take());
    else fail(`bench-gate 未知参数：${a}（只支持 --from / --baseline / --tol）`);
  }
  return out;
}

const opt = parseArgs(process.argv.slice(2));
// 默认语料/基线相对「脚本所在仓库」，不相对 cwd：换目录跑（CI 子目录、本地任意 cwd）都指同一个基准。
// 显式传 --from / --baseline 时按 cwd 解析，符合命令行直觉。
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = opt.from ? path.resolve(opt.from) : path.join(repoRoot, 'docs', 'quality', 'bench', 'seed-300.jsonl');
const baseFile = opt.baseline ? path.resolve(opt.baseline) : path.join(repoRoot, 'docs', 'quality', 'bench', 'baseline.json');
if (!fs.existsSync(from)) fail(`bench-gate 语料不存在：${from}`);
if (!fs.existsSync(baseFile)) fail(`bench-gate 基线不存在：${baseFile}`);

let base = null;
try { base = JSON.parse(fs.readFileSync(baseFile, 'utf8')); } catch { fail(`bench-gate 基线不是合法 JSON：${baseFile}`); }
if (!base || typeof base.r5 !== 'number') fail(`bench-gate 基线缺 r5 数值：${baseFile}`);

const kom = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kom.mjs');
const r = spawnSync(process.execPath, [kom, 'bench', '--from', from, '--json'], { encoding: 'utf8' });
if (r.status !== 0) fail(`bench 执行失败（退出码 ${r.status}）：${(r.stderr || '').slice(0, 300)}`);

let got = null;
try { got = JSON.parse(r.stdout); } catch { fail(`bench 输出不是合法 JSON：${(r.stdout || '').slice(0, 200)}`); }

const floor = Math.round((base.r5 - opt.tol) * 1000) / 1000;
console.log(`set=${got.set} n=${got.n} r5=${got.r5} mrr5=${got.mrr5} negFp=${got.negFp}`);
console.log(`基线 ${base.r5}（${base.recordedAt || '未记日期'}），下限 ${floor}（容忍 -${opt.tol}）`);
if (!(got.r5 >= floor)) fail(`召回回归：R@5 ${got.r5} 低于下限 ${floor}——先看是不是检索退化，再决定改代码还是改基线`);
if (got.set !== base.set) fail(`题集不一致：跑的是 ${got.set}，基线是 ${base.set}（换套题不能直接比分数）`);
console.log('召回基准通过');
