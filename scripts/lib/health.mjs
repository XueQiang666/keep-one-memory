import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, nowStamp, readForRewrite, todayStr, writeText } from './base.mjs';
import { cfgInt } from './config.mjs';
import { withBestEffortLock } from './lock.mjs';

export const HEALTH_FILE = 'local/reflect/health.jsonl';
const LEDGER_FILES = {
  metrics: 'local/reflect/metrics.jsonl',
  presented: 'local/reflect/presented.jsonl',
  hits: 'local/reflect/hits.jsonl',
  misses: 'local/reflect/misses.jsonl',
  engine: 'local/reflect/engine.jsonl',
};
const VALID = {
  metrics: o => o && typeof o === 'object' && !!o.ts,
  presented: o => o && typeof o === 'object' && !!o.cmd && !!o.ts,
  hits: o => o && typeof o === 'object' && typeof o.file === 'string' && !!o.file,
  misses: o => o && typeof o === 'object' && !!o.q && !!o.date,
  engine: o => o && typeof o === 'object' && typeof o.file === 'string' && !!o.file,
};

export function healthPath(proj) {
  return path.join(proj.memDir, HEALTH_FILE);
}

function recordHealth(proj, ledger, kind, code = '') {
  try {
    withBestEffortLock(healthPath(proj), 'health', () => {
      const p = healthPath(proj);
      const prev = readForRewrite(p) || '';
      const row = { ts: nowStamp(), ledger, kind, ...(code ? { code } : {}) };
      let lines = `${prev}${JSON.stringify(row)}\n`.split('\n').filter(Boolean);
      const maxBytes = cfgInt(proj, 'budget.healthLedgerKB') * 1024;
      while (lines.length > 1 && Buffer.byteLength(`${lines.join('\n')}\n`, 'utf8') > maxBytes) lines = lines.slice(1);
      writeText(p, `${lines.join('\n')}\n`);
    });
  } catch { /* 健康账失败不递归上报 */ }
}

export function observeLedgerWrite(proj, ledger, fn) {
  let completed = false;
  try {
    const value = withBestEffortLock(proj.memDir, ledger, () => {
      completed = true;
      return fn();
    }, {
      onSkip: () => recordHealth(proj, ledger, 'skip'),
      onError: e => recordHealth(proj, ledger, 'write-fail', String(e?.code || 'lock')),
    });
    if (completed) recordHealth(proj, ledger, 'ok');
    return value;
  } catch (e) {
    recordHealth(proj, ledger, 'write-fail', String(e?.code || 'write'));
    throw e;
  }
}

function parseLines(raw, valid) {
  const rows = [];
  let badLines = 0;
  for (const line of String(raw || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (!valid(o)) badLines++;
      else rows.push(o);
    } catch { badLines++; }
  }
  return { rows, badLines };
}

function readLedger(file, valid) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) {
    if (e?.code === 'ENOENT') return { rows: [], badLines: 0, readFailures: 0 };
    return { rows: [], badLines: 0, readFailures: 1 };
  }
  return { ...parseLines(raw, valid), readFailures: 0 };
}

export function readHealth(proj, opts = {}) {
  const days = opts.days ?? cfgInt(proj, 'health.windowDays');
  const today = todayStr();
  const ledgers = Object.fromEntries(Object.keys(LEDGER_FILES).map(name => [name, {
    skipped: 0, writeFailures: 0, badLines: 0, readFailures: 0, streak: 0,
  }]));
  const events = readLedger(healthPath(proj), o => o && typeof o === 'object'
    && Object.hasOwn(LEDGER_FILES, o.ledger) && ['ok', 'skip', 'write-fail'].includes(o.kind) && !!o.ts);
  let maxStreak = 0;
  for (const e of events.rows) {
    if (days > 0 && daysBetween(String(e.ts).slice(0, 10), today) > days) continue;
    const row = ledgers[e.ledger];
    if (e.kind === 'skip') row.skipped++;
    else if (e.kind === 'write-fail') {
      row.writeFailures++;
      row.streak++;
      maxStreak = Math.max(maxStreak, row.streak);
    } else row.streak = 0;
  }
  for (const [name, rel] of Object.entries(LEDGER_FILES)) {
    // 坏行无时间戳，只能作为当前账本快照计数，不能冒充近窗事件。
    const scan = readLedger(path.join(proj.memDir, rel), VALID[name]);
    ledgers[name].badLines = scan.badLines;
    ledgers[name].readFailures = scan.readFailures;
  }
  const totals = Object.keys(ledgers).reduce((out, name) => {
    for (const k of ['skipped', 'writeFailures', 'badLines', 'readFailures']) out[k] += ledgers[name][k];
    return out;
  }, { skipped: 0, writeFailures: 0, badLines: 0, readFailures: 0 });
  const issues = [];
  for (const [ledger, row] of Object.entries(ledgers)) {
    for (const [kind, key] of [['跳写', 'skipped'], ['写失败', 'writeFailures'], ['坏行', 'badLines'], ['不可读', 'readFailures']]) {
      if (row[key]) issues.push({ ledger, kind, count: row[key] });
    }
  }
  if (events.badLines) issues.push({ ledger: 'health', kind: '坏行', count: events.badLines });
  if (events.readFailures) issues.push({ ledger: 'health', kind: '不可读', count: events.readFailures });
  return { days, ledgers, totals, maxStreak, healthBadLines: events.badLines, healthReadFailures: events.readFailures, issues };
}

export function formatHealthIssues(health) {
  return health.issues.map(i => `${i.ledger} ${i.kind} ${i.count}`).join(' · ');
}
