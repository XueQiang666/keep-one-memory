// metrics.mjs — 指标账本（M1）
// 一次事件一行**聚合**摘要（search 的解析量 / eval 的命中率 / reflect 的候选数 / log 的展示-使用计数），
// append-only、带时间戳：history 留着才能回答「新版本比旧版本好吗」，覆盖写只能回答「上次怎样」。
// 与 presented.jsonl 的分工：这里存聚合（status 每次读最后一条），那里存原始明细（只供分析）。
// 只写 local/（不入 git、不入 MEMVER）。
import path from 'node:path';

import { daysBetween, nowStamp, readForRewrite, readText, todayStr, writeText } from './base.mjs';
import { cfgInt } from './config.mjs';
import { withBestEffortLock } from './lock.mjs';

export const METRICS_FILE = 'local/reflect/metrics.jsonl';
// 保留行数是项目参数（budget.metricsLines）：每行 ≈120B，默认 5000 行 ≈600KB

export function metricsPath(proj) {
  return path.join(proj.memDir, METRICS_FILE);
}

export function appendMetric(proj, obj) {
  // 指标账是无锁读改写曾会互相覆盖丢行（F-12）：读命令（search 等）不持项目写锁，
  // 追加必须进尽力而为锁——主命令已持锁直接执行，抢不到按「本轮不记」跳过（附赠语义）。
  withBestEffortLock(proj.memDir, 'metrics', () => {
    const p = metricsPath(proj);
    const prev = readForRewrite(p) || '';
    let next = `${prev}${JSON.stringify({ ts: nowStamp(), ...obj })}\n`;
    const lines = next.split('\n').filter(Boolean);
    const maxLines = cfgInt(proj, 'budget.metricsLines');
    if (lines.length > maxLines) next = `${lines.slice(-maxLines).join('\n')}\n`;
    writeText(p, next);
  });
}

// 最近一条（可按 cmd 过滤）；坏行跳过
export function lastMetric(proj, cmd) {
  const raw = readText(metricsPath(proj));
  if (!raw) return null;
  const lines = raw.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (!l) continue;
    let o;
    try { o = JSON.parse(l); } catch { continue; }
    if (!cmd || o.cmd === cmd) return o;
  }
  return null;
}

// 近 N 天（days <= 0 全量）
export function readMetrics(proj, days = 30) {
  const raw = readText(metricsPath(proj));
  if (!raw) return [];
  const today = todayStr();
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || !o.ts) continue;
    if (days > 0 && daysBetween(String(o.ts).slice(0, 10), today) > days) continue;
    out.push(o);
  }
  return out;
}
