// 批四修复卡（2026-11-18-04）：CR-6 只读层归属表。
// 从 groups-e 拆出：组 46 的架构块接近 60KB 上限，守卫本体留在调用侧，表与断言独立成组。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, group, read } from '../selftest-harness.mjs';

// ---------- 组 117：只读层归属表（CR-6）----------
// AF-1 的「禁边」只拦已知走法；这里改成表：读侧模块的全量依赖边逐条登记，多一条就红。
// 表外不等于错，等于「没人裁定过」——新依赖先登记再合入。
function G117() {
  group('架构：只读层归属表（依赖白名单）');

  const libDir = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
  const libSource = (f) => read(path.join(libDir, f)) || '';
  const all = fs.readdirSync(libDir).filter(f => f.endsWith('.mjs'));
  const edgesOf = (mod) => [...new Set([...libSource(`${mod}.mjs`).matchAll(/from\s+['"]\.\/([a-z-]+)\.mjs['"]/g)].map(m => m[1]))];

  // 读侧模块 → 允许的依赖（不含自身）。内容必须与本模块实际 import 边全等，拼错也红。
  const READ_LAYER = {
    recall: ['args', 'base', 'batch-state', 'capture', 'config', 'cross', 'git', 'hits', 'learned', 'limits', 'logs',
      'markdown', 'memory', 'metrics', 'paths', 'prefs', 'presented', 'project', 'reflect-read', 'scale', 'search',
      'stale', 'tidy', 'timeliness', 'wire', 'wrapup'],
    search: ['args', 'base', 'markdown', 'memory', 'metrics', 'normalize', 'paths', 'presented', 'project', 'tokenize'],
    improve: ['base', 'config', 'doctor', 'learned', 'metrics', 'project', 'reflect-read', 'reflect-read-extra'],
    bench: ['base', 'metrics', 'project', 'reflect-read', 'search'],
    'reflect-read': ['base', 'candidates', 'config', 'markdown', 'metrics'],
    'reflect-read-extra': ['base', 'candidates', 'config', 'learned', 'markdown', 'reflect-read'],
    cross: ['base', 'candidates', 'config', 'entries', 'markdown', 'prefs', 'search', 'text-sim'],
    hits: ['base', 'markdown', 'project', 'search'],
    scale: ['base', 'lock', 'memory', 'project', 'search'],
    wrapup: ['base', 'git', 'memory'],
    lifecycle: ['base', 'config', 'markdown', 'metrics', 'presented', 'project'],
    timeliness: ['base', 'config', 'markdown', 'prefs'],
    team: ['base', 'git', 'project', 'text-sim'],
  };
  // 只用于报错时点名「这条边通向哪一侧」；放行判定只看白名单
  const WRITE_LAYER = new Set(['memory', 'lock', 'loops', 'registry', 'wire', 'batch', 'batch-state', 'config',
    'tidy', 'global-tidy', 'reflect', 'capture', 'init', 'install', 'hooks', 'harvest', 'ui', 'boot']);

  const missingMods = Object.keys(READ_LAYER).filter(m => !all.includes(`${m}.mjs`));
  assert('只读层模块均存在', missingMods.length === 0, missingMods.join(','));
  const dead = [];
  for (const [m, allow] of Object.entries(READ_LAYER)) {
    for (const d of allow) if (!all.includes(`${d}.mjs`)) dead.push(`${m} → ${d}`);
  }
  assert('只读层白名单模块名均存在（防守卫拼错空转）', dead.length === 0, dead.join('；'));
  assert('只读层白名单采集非空', Object.values(READ_LAYER).reduce((n, a) => n + a.length, 0) > 0);

  const problems = [];
  for (const [m, allow] of Object.entries(READ_LAYER)) {
    for (const d of edgesOf(m)) {
      if (allow.includes(d)) continue;
      problems.push(`${m}.mjs → ${d}.mjs（${WRITE_LAYER.has(d) ? '写命令层' : '未登记模块'}）`);
    }
  }
  assert('读侧模块无白名单外依赖边', problems.length === 0, problems.join('；'));

  // 白名单也不许虚胖：登记了却已不存在的边只提示不判红（可为下一版预留）
  const staleEdges = [];
  for (const [m, allow] of Object.entries(READ_LAYER)) {
    const deps = edgesOf(m);
    for (const d of allow) if (!deps.includes(d)) staleEdges.push(`${m} → ${d}`);
  }
  if (staleEdges.length) console.log(`  ! 只读层白名单有 ${staleEdges.length} 条暂未使用的边：${staleEdges.slice(0, 6).join('、')}`);

  // import 白名单拦不到「经 base 写出」：只读面模块里不得出现写侧调用
  const WRITE_CALL_RE = /\b(lockForCommand|withBestEffortLock|appendLog|setFocus|writeText|writeDismissedAt|markWriter)\s*\(/;
  for (const m of ['reflect-read', 'reflect-read-extra']) {
    assert(`${m} 不含写侧调用`, !WRITE_CALL_RE.test(libSource(`${m}.mjs`)));
  }
  assert('improve/bench 走只读面而非 reflect 写侧',
    !/from\s+['"]\.\/reflect\.mjs['"]/.test(libSource('improve.mjs'))
    && !/from\s+['"]\.\/reflect\.mjs['"]/.test(libSource('bench.mjs')));
}

export const groups = [
  { n: 117, fn: G117 },
];
