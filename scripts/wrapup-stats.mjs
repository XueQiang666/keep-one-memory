#!/usr/bin/env node
// wrapup-stats.mjs — 收尾补齐率的只读回溯（O1-03）。
// 口径（三个集合都限定在「含今天在内的最近 N 个自然日」，按本地日期）：
//   daysWithWrite = 有提交触及记忆层的天数
//   daysWithLog   = 存在 log/<date>.md 的天数
//   daysWithBoth  = 两者皆有的天数
//   rate          = daysWithBoth / daysWithWrite（无写入日记 0）
// 用 daysWithBoth 而不是 daysWithLog 做分子：只有日志没提交的天（手工补记、迁移来的旧日志）
// 不该算进「写了就收尾」，否则 rate 可能 >1。
// 只读：不写 metrics、不动写者登记，同一仓库同一时刻反复跑结果一致。
import fs from 'node:fs';
import path from 'node:path';

import { DAY_MS, fail, todayStr } from './lib/base.mjs';
import { gitRun } from './lib/git.mjs';
import { requireProject } from './lib/project.mjs';

function parseDays(argv) {
  let raw = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--days') {
      raw = argv[i + 1];
      if (raw === undefined) fail('wrapup-stats 的 --days 缺值（示例：--days 30）');
      i++;
    } else if (a.startsWith('--days=')) {
      raw = a.slice('--days='.length);
    } else {
      fail(`wrapup-stats 未知参数：${a}（只支持 --days <正整数>）`);
    }
  }
  if (raw === null) return 30;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) fail(`wrapup-stats 需要正整数天数（收到：${raw || '(空)'}）`);
  return n;
}

const days = parseDays(process.argv.slice(2));
const proj = requireProject();
const today = todayStr();
const start = todayStr(new Date(Date.now() - (days - 1) * DAY_MS));

// 写日：git 提交（committer date）触及记忆层目录
const rel = path.relative(proj.root, proj.memDir).split(path.sep).join('/');
const rawLog = rel
  ? gitRun(proj.root, ['log', `--since=${start} 00:00:00`, '--pretty=%cd', '--date=short', '--', rel], true)
  : '';
const writeDays = new Set(String(rawLog || '')
  .split(/\r?\n/)
  .map(s => s.trim())
  .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= start && d <= today));

// 记日：log/<YYYY-MM-DD>.md 的文件名日期（月报 YYYY-MM.md 不计，它不是某一天）
const logDays = new Set();
try {
  for (const f of fs.readdirSync(path.join(proj.memDir, 'log'))) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
    if (m && m[1] >= start && m[1] <= today) logDays.add(m[1]);
  }
} catch { /* 还没有 log 目录 = 0 天 */ }

let both = 0;
for (const d of writeDays) if (logDays.has(d)) both++;

console.log(JSON.stringify({
  days,
  daysWithWrite: writeDays.size,
  daysWithLog: logDays.size,
  daysWithBoth: both,
  rate: writeDays.size ? Math.round((both / writeDays.size) * 1000) / 1000 : 0,
}, null, 2));
