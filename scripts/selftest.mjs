#!/usr/bin/env node
// selftest.mjs — keep-one-memory 自测入口（公共夹具见 selftest-harness.mjs，分组见 selftests/）
// 运行：node <skill目录>/scripts/selftest.mjs [--serial] [--workers=N]
// 全程在临时沙箱进行（KOM_HOME / KOM_TOOLS_HOME 均指向沙箱），不触碰真实配置。
// 退出码：0 = 全部通过；1 = 有失败。
// 分组并行协议保持不变：KOM_SELFTEST_GROUPS 指定组号、KOM_SELFTEST_RESULT 写 JSON 结果。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ROOT, assert, elapsedSecs, restore, snapshot, stats, tailText } from './selftest-harness.mjs';
import { groups as groupsA } from './selftests/groups-a.mjs';
import { groups as groupsB } from './selftests/groups-b.mjs';
import { groups as groupsC } from './selftests/groups-c.mjs';
import { groups as groupsD } from './selftests/groups-d.mjs';
import { groups as groupsE } from './selftests/groups-e.mjs';
import { groups as groupsF } from './selftests/groups-f.mjs';
import { groups as groupsG } from './selftests/groups-g.mjs';
import { groups as groupsH } from './selftests/groups-h.mjs';
import { groups as groupsI } from './selftests/groups-i.mjs';
import { groups as groupsJ } from './selftests/groups-j.mjs';
import { groups as groupsK } from './selftests/groups-k.mjs';
import { groups as groupsL } from './selftests/groups-l.mjs';
import { groups as groupsM } from './selftests/groups-m.mjs';
import { groups as groupsN } from './selftests/groups-n.mjs';
import { groups as groupsO } from './selftests/groups-o.mjs';
import { groups as groupsP } from './selftests/groups-p.mjs';
import { groups as groupsQ } from './selftests/groups-q.mjs';
import { groups as groupsR } from './selftests/groups-r.mjs';
import { groups as groupsS } from './selftests/groups-s.mjs';
import { groups as groupsT } from './selftests/groups-t.mjs';
import { groups as groupsU } from './selftests/groups-u.mjs';

// 组号是并行分片与 KOM_SELFTEST_GROUPS 的唯一定位符：按 n 排序后注册。
// 组数不硬编码——只校验组号从 1 连续到 N（缺号、重号都会让分片错位，必须报错）
const GROUPS = [...groupsA, ...groupsB, ...groupsC, ...groupsD, ...groupsE, ...groupsF, ...groupsG, ...groupsH, ...groupsI, ...groupsJ, ...groupsK, ...groupsL, ...groupsM, ...groupsN, ...groupsO, ...groupsP, ...groupsQ, ...groupsR, ...groupsS, ...groupsT, ...groupsU].sort((a, b) => a.n - b.n);
const nums = GROUPS.map(g => g.n);
if (!nums.every((n, i) => n === i + 1)) {
  console.error(`分组注册不连续：${nums.join(',')}（应为 1..${nums.length}，检查 scripts/selftests/*.mjs 的 groups 导出）`);
  process.exit(1);
}
const GROUP_FNS = GROUPS.map(g => g.fn);

// CR-11：失败组重试一次。重试通过 → 首跑计数与失败明细作废，记 flaky（含组号/现场/首跑尾巴），
// 不许静默变绿；重试仍红 → 保留重试的失败明细并照常判红。重试上限固定 1 次。
const FLAKY_ONCE = Number(process.env.KOM_SELFTEST_FLAKY_ONCE || 0);
const FLAKY_ALWAYS = Number(process.env.KOM_SELFTEST_FLAKY_ALWAYS || 0);
const injected = new Set();
// 负向探针开关：关掉重试后，模拟 flake 必须照常红（验证重试不是装饰）
const NO_RETRY = process.env.KOM_SELFTEST_NO_RETRY === '1';

function runOne(i) {
  const n = GROUPS[i].n;
  const before = snapshot();
  stats.groupN = n;
  if (FLAKY_ALWAYS === n || (FLAKY_ONCE === n && !injected.has(n))) {
    injected.add(n);
    assert(`自测注入：模拟组 ${n} 一次性失败`, false);
  }
  GROUP_FNS[i]();
  if (stats.fail === before.fail || NO_RETRY) { stats.groupN = null; return; }
  const firstTail = tailText();
  restore(before);
  if (FLAKY_ALWAYS === n) assert(`自测注入：组 ${n} 持续失败`, false);
  GROUP_FNS[i]();
  if (stats.fail > before.fail) {
    // 重试仍红：把首跑尾巴附在失败明细后面，省得只剩一句结论
    stats.failures.push(`G${n} [重试仍红] 首跑现场尾巴：${firstTail.split('\n').slice(-3).join(' / ')}`);
  } else {
    stats.flaky.push({ group: n, sandbox: ROOT, tail: firstTail });
    console.log(`  ↻ 组 ${n} 首跑失败、重试通过（flaky）；现场：${ROOT}`);
  }
  stats.groupN = null;
}

function runGroups(indices) {
  for (const i of indices) runOne(i);
}

if (process.env.KOM_SELFTEST_GROUPS) {
  // 子 worker：只跑分到的组，结果写 JSON 供父进程聚合。
  // 组号按注册表 n 值定位（不按数组下标）：分片协议按 n 分配，两者必须同一口径。
  const wanted = new Set(process.env.KOM_SELFTEST_GROUPS.split('||').map(Number));
  const picked = GROUPS.map((g, i) => ({ i, n: g.n })).filter(g => wanted.has(g.n));
  runGroups(picked.map(g => g.i));
  try {
    // ran 回传「实际执行的组号」：父进程据此校验覆盖，漏跑不能静默
    fs.writeFileSync(process.env.KOM_SELFTEST_RESULT,
      JSON.stringify({ ...stats, ran: picked.map(g => g.n), secs: elapsedSecs() }));
  } catch { /* 尽力而为：写不出结果文件时父进程按崩溃计 */ }
  process.exit(stats.fail ? 1 : 0);
}

const argvSelf = process.argv.slice(2);
const SERIAL = argvSelf.includes('--serial');
const wOpt = argvSelf.find(a => a.startsWith('--workers='));
const WORKERS = Math.max(1, Math.min(8, Number(wOpt && wOpt.slice(10)) || Math.min(os.cpus().length, 6)));

function printSummary(extra) {
  try {
    console.log('----------------------------------------------------');
    for (const f of stats.failures) console.log(`  ✗ ${f}`);
    for (const f of stats.flaky) {
      console.log(`  ↻ flaky：组 ${f.group}（首跑失败、重试通过${f.worker != null ? `，worker ${f.worker}` : ''}；现场 ${f.sandbox}）`);
    }
    const secs = elapsedSecs().toFixed(1);
    const flakyText = stats.flaky.length ? ` · flaky ${stats.flaky.length} 组` : '';
    console.log(`自测完成：通过 ${stats.pass}，失败 ${stats.fail}（kom 子进程 ${stats.komCalls} 次 · 耗时 ${secs}s${flakyText}${extra || ''} · 沙箱：${ROOT}）`);
  } finally {
    // flaky 现场必须保留（否则「首跑失败」的证据随沙箱消失）；KOM_SELFTEST_KEEP=1 保留全部
    const keep = process.env.KOM_SELFTEST_KEEP === '1' || stats.flaky.length > 0;
    if (!keep) {
      try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
    } else if (stats.flaky.length) {
      console.log(`flaky 现场保留：${ROOT}（排查完可删）`);
    }
    process.exit(stats.fail ? 1 : 0);
  }
}

if (SERIAL) {
  runGroups(GROUP_FNS.map((_, i) => i));
  printSummary('');
} else {
  const childPath = fileURLToPath(import.meta.url);
  // 分片必须按组号 n 分配（不是数组下标）：子进程按 n 认领。用下标会让
  // 「组号最大的那一组」永远无人认领，且不报错——静默假绿（组 86 曾因此漏跑 22 条断言）。
  const plans = [];
  for (let w = 0; w < WORKERS; w++) {
    const ns = GROUPS.map(g => g.n).filter(n => n % WORKERS === w);
    if (ns.length) plans.push({ w, groups: ns });
  }
  const WORKER_TIMEOUT_MS = Math.max(10000, Number(process.env.KOM_SELFTEST_WORKER_TIMEOUT_MS) || 600000);
  const results = await Promise.all(plans.map(c => new Promise((resolve) => {
    const res = path.join(ROOT, `result-w${c.w}.json`);
    const ch = spawn(process.execPath, [childPath], {
      stdio: 'inherit',
      env: { ...process.env, KOM_SELFTEST_GROUPS: c.groups.join('||'), KOM_SELFTEST_ROOT: ROOT, KOM_SELFTEST_RESULT: res },
    });
    let settled = false;
    let reason = '';
    const finish = (why) => {
      if (settled) return;
      settled = true;
      if (why && !reason) reason = why;
      clearTimeout(timer);
      let r = null;
      try { r = JSON.parse(fs.readFileSync(res, 'utf8')); } catch { /* 崩溃无结果文件 */ }
      resolve({ w: c.w, groups: c.groups, code: ch.exitCode, r, reason });
    };
    const timer = setTimeout(() => {
      try { ch.kill('SIGKILL'); } catch { /* 已退出 */ }
      finish(`超时（>${Math.round(WORKER_TIMEOUT_MS / 1000)}s）已终止`);
    }, WORKER_TIMEOUT_MS);
    ch.on('exit', () => finish(''));
    // spawn 本身失败时不会触发 exit：必须监听 error 并结算，否则 Promise.all 永久挂起
    ch.on('error', (e) => finish(`spawn 失败：${e.code || e.message}`));
  })));
  for (const r of results) {
    if (!r.r) {
      stats.fail++;
      stats.failures.push(`worker ${r.w}（组 ${r.groups.join(',')}）${r.reason || `崩溃：无结果文件（退出码 ${r.code}）`}`);
      continue;
    }
    stats.pass += r.r.pass;
    stats.fail += r.r.fail;
    stats.komCalls += r.r.komCalls || 0;
    for (const f of r.r.failures) stats.failures.push(`[w${r.w}] ${f}`);
    if (Array.isArray(r.r.flaky)) stats.flaky.push(...r.r.flaky.map(f => ({ ...f, worker: r.w })));
    if (r.reason) {
      stats.fail++;
      stats.failures.push(`worker ${r.w} ${r.reason}（自报通过 ${r.r.pass} / 失败 ${r.r.fail}）`);
    } else if (r.code !== 0 && !r.r.fail) {
      stats.fail++;
      stats.failures.push(`worker ${r.w} 退出码 ${r.code} 但自报失败 0——异常中断`);
    }
  }
  // 覆盖校验：每个组都必须被某个 worker 实际执行。分片口径与认领口径一旦不一致，
  // 漏掉的组既不报错也不计数（只表现为总数偏小）——这里把它变成显式失败。
  // 已崩溃的 worker 不参与判定（崩溃已单独记一条，避免同一原因报两次）。
  const crashed = new Set(results.filter(r => !r.r).flatMap(r => r.groups));
  const ran = new Set(results.flatMap(r => (r.r && Array.isArray(r.r.ran) ? r.r.ran : [])));
  const missing = GROUPS.map(g => g.n).filter(n => !ran.has(n) && !crashed.has(n));
  if (missing.length) {
    stats.fail++;
    stats.failures.push(`并行分片漏跑组 ${missing.join(',')}（注册 ${GROUPS.length} 组，实际执行 ${ran.size} 组）——检查 selftest.mjs 的分片与认领口径是否一致`);
  }
  printSummary(` · ${WORKERS} worker 并行`);
}
