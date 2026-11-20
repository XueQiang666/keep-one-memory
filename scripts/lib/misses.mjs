// misses.mjs — 漏检账本自动记账（P1 起账通道，2026-11-20）
// 旧口径是零代码约定：靠人在日志写 `miss: <词> → <期望>`，实际账本长期 0 条——
// P1「真实漏检 ≥20 例」永远不满足，方案 A 与向量两条路都被卡住（前置清单 §三 P1）。
// 现在 search 零命中时机械起账：local/reflect/misses.jsonl（append-only，不入 git、不入 MEMVER）。
// 自动行只带查询不带期望——「该不该找到」未裁决，写期望等于替引擎定错标准
//（decisions 2026-11-20「paraphrase 题集扩容到 28」对 D 的否决同样适用于机器记账）。
// 期望由 agent 复盘时裁决补进日志 miss: 行；消费端把「同查询同日的日志 miss 行」视为已裁决，
// 自动行让位不双计。手写日志行仍是唯一自带 ground truth 的通道，本账不取代它。
import path from 'node:path';

import { daysBetween, readForRewrite, readText, todayStr, writeText } from './base.mjs';
import { cfgInt } from './config.mjs';
import { withBestEffortLock } from './lock.mjs';
import { normalize } from './normalize.mjs';

export const MISSES_FILE = 'local/reflect/misses.jsonl';

export function missesPath(proj) {
  return path.join(proj.memDir, MISSES_FILE);
}

// 读全部自动行（含超窗行——写侧去重要看全量，读侧按窗口过滤在消费端）；坏行跳过
export function readMisses(proj) {
  const raw = readText(missesPath(proj));
  if (!raw) return [];
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o && o.q && o.date) out.push(o);
  }
  return out;
}

// 记一次零命中；返回是否真的落盘。
// 去重 = 同日同查询（归一化后比较：NFKC + 小写 + 空白折叠，与检索同一把尺）——
// 逐次记账会把账本灌成调用日志（engine.jsonl 的同一理由）；隔天再犯是新行，复发信号靠它。
// 读改写走尽力而为锁（F-12 同型）：读命令不持项目写锁，无锁并发追加会互相覆盖丢行。
export function recordMiss(proj, q) {
  const query = String(q || '').trim();
  if (!query) return false;
  const key = normalize(query);
  const date = todayStr();
  return withBestEffortLock(proj.memDir, 'misses', () => {
    const p = missesPath(proj);
    // 严格读取：append-only 文件读不到时不能当空文件覆盖（丢的是历史漏检）。
    const prev = readForRewrite(p) || '';
    for (const line of prev.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      if (o && o.date === date && o.q && normalize(o.q) === key) return false;
    }
    const row = { date, q: query, src: 'search-zero' };
    let next = `${prev}${JSON.stringify(row)}\n`;
    const maxBytes = cfgInt(proj, 'budget.missesKB') * 1024;
    if (Buffer.byteLength(next, 'utf8') > maxBytes) {
      // 轮转丢的是最老的自动行（P1 判据主要看近窗），裁剪口径与 presented 同型
      const keepDays = cfgInt(proj, 'budget.missesKeepDays');
      const today = todayStr();
      let lines = next.split('\n').filter(Boolean).filter(l => {
        try { const o = JSON.parse(l); return o && o.date && daysBetween(o.date, today) <= keepDays; } catch { return false; }
      });
      while (lines.length > 1 && Buffer.byteLength(`${lines.join('\n')}\n`, 'utf8') > maxBytes) lines = lines.slice(1);
      next = `${lines.join('\n')}\n`;
    }
    writeText(p, next);
    return true;
  }) === true;
}

// 近 N 天自动账统计：{ total, pending, rows }。
// pending = 尚未裁决的行：同查询（归一化）在窗口内已有日志 miss 行的视为已裁决——
// agent 补期望的动作就是写那行日志，机械对得上，不需要另设状态文件。
// 不按同日配：自动行在 local/ 不随 git 走、日志行随 git 走，跨机器两边日期天然错开；
// 查询相同即视为同一失败样本已裁决（窗口外日志行不算——超窗即回待裁决，与账本回看口径一致）。
// logMissQueries：Set('<归一化查询>')，由消费端从窗口内日志 miss 行构造（本模块不读日志，
// 解析单点留在 reflect-read；跨模块只传键集合，避免两处各写一套 miss 行解析）。
export function missStats(proj, days = cfgInt(proj, 'reflect.missLedgerDays'), logMissQueries = new Set()) {
  const today = todayStr();
  const rows = readMisses(proj).filter(o => daysBetween(o.date, today) <= days);
  let pending = 0;
  const byQuery = new Map();
  for (const o of rows) {
    const nk = normalize(o.q);
    const adjudicated = logMissQueries.has(nk);
    if (!adjudicated) pending++;
    if (!byQuery.has(nk)) byQuery.set(nk, { q: o.q, count: 0, dates: [], pending: 0 });
    const e = byQuery.get(nk);
    e.count++;
    if (!e.dates.includes(o.date)) e.dates.push(o.date);
    if (!adjudicated) e.pending++;
  }
  return { total: rows.length, pending, rows: [...byQuery.values()].sort((a, b) => b.count - a.count || a.q.localeCompare(b.q)) };
}