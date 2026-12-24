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

import { ROOT, aggregateWorkerResults, assert, crashedWorker, elapsedSecs, resolveWorkerRetries, restore, safeSelftestRoot, snapshot, stats, tailText } from './selftest-harness.mjs';
import { GROUPS } from './selftest-groups.mjs';
import { removeTreeSafe } from './lib/io.mjs';

// 组号是并行分片与 KOM_SELFTEST_GROUPS 的唯一定位符：注册表在 selftest-groups.mjs（按 n 排序）。
// 组数不硬编码——只校验组号从 1 连续到 N（缺号、重号都会让分片错位，必须报错）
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
// 异常兜底回归注入：模拟组抛未捕获异常，验证同分片后续组照常执行（不是 flaky 断言，是真的抛错）
const THROW_ONCE = Number(process.env.KOM_SELFTEST_THROW_ONCE || 0);
const THROW_ALWAYS = Number(process.env.KOM_SELFTEST_THROW_ALWAYS || 0);
const thrown = new Set();

function runGroup(i, n) {
  try {
    if (THROW_ALWAYS === n || (THROW_ONCE === n && !thrown.has(n))) {
      thrown.add(n);
      throw new Error(`自测注入：模拟组 ${n} 未捕获异常`);
    }
    GROUP_FNS[i]();
  } catch (e) {
    // 单组抛错只记本组失败：不能拖垮整个 worker，同分片后续组必须照常执行
    const stack = String(e && e.stack ? e.stack : e).split('\n').slice(0, 3).join(' | ');
    assert('未捕获异常', false, stack);
  }
}

function runOne(i) {
  const n = GROUPS[i].n;
  const before = snapshot();
  stats.groupN = n;
  if (FLAKY_ALWAYS === n || (FLAKY_ONCE === n && !injected.has(n))) {
    injected.add(n);
    assert(`自测注入：模拟组 ${n} 一次性失败`, false);
  }
  runGroup(i, n);
  if (stats.fail === before.fail || NO_RETRY) { stats.groupN = null; return; }
  const firstTail = tailText();
  restore(before);
  if (FLAKY_ALWAYS === n) assert(`自测注入：组 ${n} 持续失败`, false);
  runGroup(i, n);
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

function printSummary(extra, skippedReasons = []) {
  try {
    console.log('----------------------------------------------------');
    for (const f of stats.failures) console.log(`  ✗ ${f}`);
    for (const f of stats.flaky) {
      console.log(`  ↻ flaky：组 ${f.group}（首跑失败、重试通过${f.worker != null ? `，worker ${f.worker}` : ''}；现场 ${f.sandbox}）`);
    }
    for (const r of skippedReasons) console.log(`  - 跳过 ${r}`);
    const secs = elapsedSecs().toFixed(1);
    const flakyText = stats.flaky.length ? ` · flaky ${stats.flaky.length} 组` : '';
    const skipText = stats.skipped ? ` · 跳过 ${stats.skipped}` : '';
    console.log(`自测完成：通过 ${stats.pass}，失败 ${stats.fail}${skipText}（kom 子进程 ${stats.komCalls} 次 · 耗时 ${secs}s${flakyText}${extra || ''} · 沙箱：${ROOT}）`);
  } finally {
    // flaky 现场必须保留（否则「首跑失败」的证据随沙箱消失）；KOM_SELFTEST_KEEP=1 保留全部
    const keep = process.env.KOM_SELFTEST_KEEP === '1' || stats.flaky.length > 0;
    if (!keep) {
      if (safeSelftestRoot(ROOT)) {
        try { removeTreeSafe(ROOT); } catch { /* 尽力而为 */ }
      } else {
        console.error(`! 拒绝删除非自测沙箱：${ROOT}`);
      }
    } else if (stats.flaky.length) {
      console.log(`flaky 现场保留：${ROOT}（排查完可删）`);
    }
    process.exit(stats.fail ? 1 : 0);
  }
}

if (SERIAL) {
  runGroups(GROUP_FNS.map((_, i) => i));
  printSummary('', stats.skipReasons);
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
  const spawnPlan = (c) => new Promise((resolve) => {
    const res = path.join(ROOT, `result-w${c.w}${c.tag || ''}.json`);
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
      resolve({ w: c.w, groups: c.groups, tag: c.tag || '', code: ch.exitCode, r, reason });
    };
    const timer = setTimeout(() => {
      try { ch.kill('SIGKILL'); } catch { /* 已退出 */ }
      finish(`超时（>${Math.round(WORKER_TIMEOUT_MS / 1000)}s）已终止`);
    }, WORKER_TIMEOUT_MS);
    ch.on('exit', () => finish(''));
    // spawn 本身失败时不会触发 exit：必须监听 error 并结算，否则 Promise.all 永久挂起
    ch.on('error', (e) => finish(`spawn 失败：${e.code || e.message}`));
  });
  const first = await Promise.all(plans.map(spawnPlan));
  // 分片级崩溃（无结果文件或 crashed:true）补跑一次；单组异常已由 runGroup 兜底，不再拖垮分片
  const retried = await Promise.all(first.filter(crashedWorker).map(r => spawnPlan({ w: r.w, groups: r.groups, tag: '-retry' })));
  const results = resolveWorkerRetries(first, retried, r => {
    console.log(`  ↻ worker ${r.w} 崩溃后补跑通过（组 ${r.groups.join(',')}）`);
    // 补跑通过不等于没出事：记 flaky 留现场（保留沙箱），不静默掩盖分片级崩溃
    stats.flaky.push({ group: r.groups.join(','), sandbox: ROOT, tail: `worker ${r.w} 崩溃（${r.reason || 'crashed'}）后补跑通过`, worker: r.w });
  });
  const skippedReasons = aggregateWorkerResults(results, GROUPS.map(g => g.n));
  printSummary(` · ${WORKERS} worker 并行`, skippedReasons);
}
