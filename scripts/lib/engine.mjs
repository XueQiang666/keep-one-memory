// engine.mjs — 引擎侧消费账（L2 补充）
// 显式命中（hits.jsonl）记的是「agent 说它用了这条记忆」；这里记的是「引擎自己用了这个文件」——
// 目前唯一一档：search 的 glossary 同义扩展真的生成了备选词并据此重查（usedAlts 非空）。
// 两本账分开存，因为回答的是两个问题：显式命中答「哪条记忆支撑了判断」，引擎消费答
// 「哪个文件还在被读取」。混进一本会让 status 的「命中 N 次」同时含 agent 引用与机器行为，
// 数字就不可解释了（CR-12 的同一理由：口径不同不合并）。
// 落盘 local/reflect/engine.jsonl（append-only，不入 git、不入 MEMVER）；同日同文件同原因只记一次。
import path from 'node:path';

import { daysBetween, readForRewrite, readText, todayStr, writeText } from './base.mjs';
import { withBestEffortLock } from './lock.mjs';

export const ENGINE_FILE = 'local/reflect/engine.jsonl';

export function enginePath(proj) {
  return path.join(proj.memDir, ENGINE_FILE);
}

// 记一次引擎消费；返回是否真的落盘（同日同文件同原因去重）。
// why 是消费原因（当前只有 'glossary-expand'）：扩展在每次 search 都可能触发，
// 逐次记账会把账本灌成调用日志，反而看不出「哪天开始不再被读」——按天去重才留下趋势。
// 与 metrics 同一契约（F-12/E1）：读命令不持项目写锁，读-改-写必须进尽力而为锁；
// 主命令已持锁直接执行，抢不到按「本轮不记」跳过（附赠信号不值得阻塞检索）。
export function recordEngineUse(proj, file, why) {
  return withBestEffortLock(proj.memDir, 'engine', () => {
    const p = enginePath(proj);
    // 严格读取：append-only 文件读不到时不能当空文件覆盖（丢的是历史消费）。
    const prev = readForRewrite(p) || '';
    const line = JSON.stringify({ date: todayStr(), file, why });
    if (prev.split(/\r?\n/).some(l => l.trim() === line)) return false;
    writeText(p, `${prev}${line}\n`);
    return true;
  }) === true;
}

// 近 N 天引擎消费统计：{ total, byFile: [{ file, count, last, why }] }
export function engineStats(proj, days = 30) {
  const raw = readText(enginePath(proj));
  if (!raw) return { total: 0, byFile: [] };
  const today = todayStr();
  const map = new Map();
  let total = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || !o.file) continue;
    if (o.date && daysBetween(o.date, today) > days) continue;
    total++;
    if (!map.has(o.file)) map.set(o.file, { file: o.file, count: 0, last: o.date, why: o.why || '' });
    const e = map.get(o.file);
    e.count++;
    if (o.date > e.last) e.last = o.date;
  }
  return { total, byFile: [...map.values()].sort((a, b) => b.count - a.count) };
}
