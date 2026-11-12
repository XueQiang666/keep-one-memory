#!/usr/bin/env node
// check.mjs — 语法校验入口：对 scripts/ 下全部 .mjs 跑 `node --check`（零依赖，不执行代码）
// 运行：node scripts/check.mjs 或 npm run check；退出码 0 = 全部通过，1 = 有语法错误。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(SCRIPTS);
const targets = [];
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p);
    else if (ent.isFile() && ent.name.endsWith('.mjs')) targets.push(p);
  }
})(SCRIPTS);

let failed = 0;
for (const file of targets.sort()) {
  const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (r.status === 0) continue;
  failed++;
  console.error(`✗ ${path.relative(ROOT, file)}`);
  console.error((r.stderr || r.error?.message || '').trim());
}

console.log(`node --check：${targets.length - failed} / ${targets.length} 通过`);
process.exit(failed ? 1 : 0);
