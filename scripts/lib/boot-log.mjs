// boot-log.mjs — 开场命中账本（run/boot.jsonl）：只记「这次 hook 有没有读到项目层」，不记记忆内容。
//
// 为什么需要：hook 有回执只证明进程跑了，不证明注入命中项目层。WorkBuddy AI 实测有回执、
// 项目层却 0 命中（宿主没给 cwd）；doctor 只看回执会把这种「跑了但没读到」判成正常。
// 账本按 entry 分组的最近 N 场给 doctor --hooks 用，不参与 recall 渲染。
//
// 体积护栏：budget.bootLogKB（默认 2MB）+ budget.bootLogKeepDays（默认 90 天）双条件，
// 超限在追加时顺手重写；账本失败一律 fail-open，不阻塞开场。
import fs from 'node:fs';
import path from 'node:path';

import { GLOBAL_HOME } from './base.mjs';
import { cfgInt } from './config.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

export function bootLogPath() {
  return path.join(GLOBAL_HOME, 'run', 'boot.jsonl');
}

export function appendBootRecord(record) {
  const file = bootLogPath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8');
  } catch (e) {
    // 真实写失败留一行 stderr（O-09）；读坏／坏行仍静默。开场本身不因此阻塞。
    console.error(`! 开场账本写入失败（${e?.code || e?.message || 'write'}）：${file}`);
    return;
  }
  pruneBootLog();
}

export function readBootRecords() {
  const file = bootLogPath();
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const rows = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const row = JSON.parse(t);
      if (row && typeof row === 'object') rows.push(row);
    } catch { /* 坏行跳过：账本是旁证，不因一行坏 JSON 让 doctor 整体失败 */ }
  }
  return rows;
}

export function pruneBootLog() {
  const file = bootLogPath();
  let st;
  try { st = fs.statSync(file); } catch { return; }
  const maxBytes = cfgInt(null, 'budget.bootLogKB') * 1024;
  const keepDays = cfgInt(null, 'budget.bootLogKeepDays');
  const cutoff = Date.now() - keepDays * DAY_MS;

  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  const lines = text.split('\n').filter(Boolean);
  if (!lines.length) return;

  let firstTs = 0;
  try { firstTs = Number(JSON.parse(lines[0]).ts) || 0; } catch { /* 坏首行按过期处理 */ }
  const tooBig = st.size > maxBytes;
  const tooOld = !firstTs || firstTs < cutoff;
  if (!tooBig && !tooOld) return;

  const kept = [];
  for (const line of lines) {
    try {
      const row = JSON.parse(line);
      if ((Number(row.ts) || 0) >= cutoff) kept.push(line);
    } catch { /* 坏行丢弃 */ }
  }
  // 体积封顶：从尾部保留到 maxBytes 以内（时间序，新的在后）
  let total = kept.reduce((n, line) => n + Buffer.byteLength(line, 'utf8') + 1, 0);
  let from = 0;
  while (total > maxBytes && from < kept.length) {
    total -= Buffer.byteLength(kept[from], 'utf8') + 1;
    from++;
  }
  try {
    fs.writeFileSync(file, kept.slice(from).map(line => `${line}\n`).join(''), 'utf8');
  } catch (e) { /* 重写失败不影响已追加记录，但留一行 stderr（O-09） */
    console.error(`! 开场账本裁剪写入失败（${e?.code || e?.message || 'write'}）：${file}`);
  }
}
