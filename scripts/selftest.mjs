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

import { ROOT, elapsedSecs, stats } from './selftest-harness.mjs';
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

// 组号是并行分片与 KOM_SELFTEST_GROUPS 的唯一定位符：按 n 排序后注册。
// 组数不硬编码——只校验组号从 1 连续到 N（缺号、重号都会让分片错位，必须报错）
const GROUPS = [...groupsA, ...groupsB, ...groupsC, ...groupsD, ...groupsE, ...groupsF, ...groupsG, ...groupsH, ...groupsI, ...groupsJ].sort((a, b) => a.n - b.n);
const nums = GROUPS.map(g => g.n);
if (!nums.every((n, i) => n === i + 1)) {
  console.error(`分组注册不连续：${nums.join(',')}（应为 1..${nums.length}，检查 scripts/selftests/*.mjs 的 groups 导出）`);
  process.exit(1);
}
const GROUP_FNS = GROUPS.map(g => g.fn);

function runGroups(indices) {
  for (const i of indices) GROUP_FNS[i]();
}

if (process.env.KOM_SELFTEST_GROUPS) {
  // 子 worker：只跑分到的组，结果写 JSON 供父进程聚合。
  // 组号按注册表 n 值定位（不按数组下标）：分片协议按 n 分配，两者必须同一口径。
  const wanted = new Set(process.env.KOM_SELFTEST_GROUPS.split('||').map(Number));
  runGroups(GROUPS.map((g, i) => ({ i, n: g.n })).filter(g => wanted.has(g.n)).map(g => g.i));
  try {
    fs.writeFileSync(process.env.KOM_SELFTEST_RESULT,
      JSON.stringify({ ...stats, secs: elapsedSecs() }));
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
    const secs = elapsedSecs().toFixed(1);
    console.log(`自测完成：通过 ${stats.pass}，失败 ${stats.fail}（kom 子进程 ${stats.komCalls} 次 · 耗时 ${secs}s${extra || ''} · 沙箱：${ROOT}）`);
  } finally {
    // 无论汇总本身是否抛错都清理沙箱；KOM_SELFTEST_KEEP=1 保留现场供排查
    if (process.env.KOM_SELFTEST_KEEP !== '1') {
      try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
    }
    process.exit(stats.fail ? 1 : 0);
  }
}

if (SERIAL) {
  runGroups(GROUP_FNS.map((_, i) => i));
  printSummary('');
} else {
  const childPath = fileURLToPath(import.meta.url);
  const plans = [];
  for (let w = 0; w < WORKERS; w++) {
    const groups = GROUP_FNS.map((_, i) => i).filter(i => i % WORKERS === w);
    if (groups.length) plans.push({ w, groups });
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
      stats.failures.push(`worker ${r.w}（组 ${r.groups.map(i => i + 1).join(',')}）${r.reason || `崩溃：无结果文件（退出码 ${r.code}）`}`);
      continue;
    }
    stats.pass += r.r.pass;
    stats.fail += r.r.fail;
    stats.komCalls += r.r.komCalls || 0;
    for (const f of r.r.failures) stats.failures.push(`[w${r.w}] ${f}`);
    if (r.reason) {
      stats.fail++;
      stats.failures.push(`worker ${r.w} ${r.reason}（自报通过 ${r.r.pass} / 失败 ${r.r.fail}）`);
    } else if (r.code !== 0 && !r.r.fail) {
      stats.fail++;
      stats.failures.push(`worker ${r.w} 退出码 ${r.code} 但自报失败 0——异常中断`);
    }
  }
  printSummary(` · ${WORKERS} worker 并行`);
}
