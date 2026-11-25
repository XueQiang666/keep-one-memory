import { DAY_MS } from './base.mjs';
import { cfgInt } from './config.mjs';
import { readLastVerInfo } from './memory.mjs';
import { readDayRecords, sessionDays } from './pending.mjs';

function positive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function iso(value) {
  return value ? new Date(value).toISOString() : '—';
}

export function collectRuntimeReceipts(proj) {
  const sessions = new Map();
  if (!proj) return new Map();
  const sessionFor = (entry, session) => {
    const bySession = sessions.get(entry) || new Map();
    sessions.set(entry, bySession);
    const row = bySession.get(session) || { lastStartAt: null, lastEndAt: null };
    bySession.set(session, row);
    return row;
  };
  const lv = readLastVerInfo(proj);
  for (const [session, at] of Object.entries(lv?.boots || {})) {
    const entry = lv?.bootEntries?.[session];
    if (!entry || entry === 'unknown') continue;
    const row = sessionFor(entry, session);
    row.lastStartAt = Math.max(row.lastStartAt || 0, positive(at) || 0) || null;
  }
  for (const day of sessionDays(proj)) {
    for (const record of readDayRecords(proj, day)) {
      const entry = String(record.entry || '').trim();
      if (!entry || entry === 'unknown') continue;
      const session = String(record.session || `record:${day}`).trim();
      const row = sessionFor(entry, session);
      const start = positive(record.sessionStart);
      const end = positive(record.lastAt);
      if (start) row.lastStartAt = Math.max(row.lastStartAt || 0, start);
      if (end) row.lastEndAt = Math.max(row.lastEndAt || 0, end);
    }
  }
  const out = new Map();
  for (const [entry, bySession] of sessions) {
    const row = { lastStartAt: null, lastEndAt: null, lastInjectAt: null, evidenceAt: null, complete: false };
    let latest = null;
    for (const item of bySession.values()) {
      row.lastStartAt = Math.max(row.lastStartAt || 0, item.lastStartAt || 0) || null;
      row.lastEndAt = Math.max(row.lastEndAt || 0, item.lastEndAt || 0) || null;
      row.lastInjectAt = row.lastStartAt;
      const at = Math.max(item.lastStartAt || 0, item.lastEndAt || 0);
      const complete = !!item.lastStartAt;
      if (at && (!latest || at > latest.at || (at === latest.at && complete && !latest.complete))) {
        latest = { at, complete };
      }
    }
    row.evidenceAt = latest?.at || null;
    row.complete = !!latest?.complete;
    out.set(entry, row);
  }
  return out;
}

export function runtimeForEntry(entry, proj, opts = {}) {
  const staleDays = opts.staleDays ?? cfgInt(proj || {}, 'runtime.receiptStaleDays');
  const base = { applicable: true, readOnly: false, staleDays, lastStartAt: null, lastEndAt: null, lastInjectAt: null, evidenceAt: null, ageDays: null };
  if (opts.readOnly) {
    return { ...base, readOnly: true, status: 'readonly', tone: 'warn', label: '只读，运行证据不可写', detail: '该宿主以只读模式注入，不伪造开场或散场时间。' };
  }
  if (!opts.installed) return { ...base, status: 'not-installed', tone: 'info', label: '未安装', detail: '尚未检测到宿主配置目录。' };
  const receipt = collectRuntimeReceipts(proj).get(entry);
  if (receipt) {
    base.lastStartAt = receipt.lastStartAt;
    base.lastEndAt = receipt.lastEndAt;
    base.lastInjectAt = receipt.lastInjectAt;
    base.evidenceAt = receipt.evidenceAt;
  }
  if (!base.evidenceAt) {
    return { ...base, status: 'unverified', tone: 'warn', label: opts.configured ? '已配置、未验证' : '未验证', detail: '没有可归属的会话回执；重开一个会话或重装钩子后复核。' };
  }
  const ageMs = Math.max(0, Date.now() - base.evidenceAt);
  base.ageDays = Math.floor(ageMs / DAY_MS);
  base.detail = `最近开场 ${iso(base.lastStartAt)} · 最近散场 ${iso(base.lastEndAt)} · 最近注入 ${iso(base.lastInjectAt)} · 证据年龄 ${base.ageDays} 天`;
  if (!receipt?.complete || !base.lastStartAt || !base.lastInjectAt) {
    return { ...base, status: 'unknown', tone: 'warn', label: '未知', detail: `${base.detail}；缺最近开场或注入，不能判运行正常。` };
  }
  if (ageMs > staleDays * DAY_MS) {
    return { ...base, status: 'stale', tone: 'bad', label: '证据过期', detail: `${base.detail}；阈值 ${staleDays} 天，重开一个会话或重装钩子。` };
  }
  return { ...base, status: 'healthy', tone: 'ok', label: '运行正常', detail: base.detail };
}
