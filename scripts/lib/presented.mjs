// presented.mjs — 展示信号账（M2）
// 记「这次调用把哪些记忆端到了 agent 面前」，只写 local/（不入 git、不入 MEMVER）。
// 两种行：
//   recall = 会话标记 + 注入成本（文件级；注入集恒为必读集，不参与使用率分母）
//   search = 条目级（带指纹），是唯一能算「展示了但没被引用」的信号源
// 边界：只记「端上来」这个事实，不推断「有没有用」——使用信号仍由 kom log 的
//       显式 hit 与文件级匹配给出；条目级语义匹配不做（无 ground truth，假阳性会污染指标）。
import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, nowStamp, readText, todayStr, writeText } from './base.mjs';
import { cfgInt } from './config.mjs';
import { observeLedgerWrite } from './health.mjs';
import { parseJsonl, readJsonl, readJsonlLines, writeJsonlLines } from './jsonl.mjs';

export const PRESENTED_FILE = 'local/reflect/presented.jsonl';
// 双阈值（budget.presentedKeepDays / budget.presentedKB，项目参数）：
// 单行 recall ≈300B、search ≤1KB，正常使用远达不到；local/ 没有别的轮转机制，必须自带裁剪。
// 连续 recall 的落账间隔：开场可能被反复调用（压缩后重读、换焦点重看），
// 10 分钟内只记一次，避免把会话数灌成调用数。
export const RECALL_DEDUPE_MS = 10 * 60 * 1000;

export function presentedPath(proj) {
  return path.join(proj.memDir, PRESENTED_FILE);
}

function parseRows(raw) {
  return parseJsonl(raw, o => o && !!o.cmd && !!o.ts).rows;
}

// 近 N 天；days <= 0 表示全量（调用方自己按 ts 过滤）
export function readPresented(proj, days = 30) {
  const rows = readJsonl(presentedPath(proj), { valid: o => o && !!o.cmd && !!o.ts }).rows;
  if (days <= 0) return rows;
  const today = todayStr();
  return rows.filter(r => daysBetween(String(r.ts).slice(0, 10), today) <= days);
}

// 最近一次某类展示的时间戳（毫秒）；没有返回 0
export function lastPresentedMs(proj, cmd) {
  const rows = readPresented(proj, 0);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (cmd && rows[i].cmd !== cmd) continue;
    const ms = Date.parse(String(rows[i].ts));
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

// 裁剪：先按天数丢旧行；仍超字节上限时按平均行宽估算保留条数，再从最旧丢起
// （append-only 的截头是安全的：丢的是最早的历史，最新一行永远保留）
function pruneText(raw, keepDays, maxBytes) {
  const today = todayStr();
  let kept = parseRows(raw).filter(r => daysBetween(String(r.ts).slice(0, 10), today) <= keepDays);
  const render = (arr) => (arr.length ? `${arr.map(r => JSON.stringify(r)).join('\n')}\n` : '');
  let text = render(kept);
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return { text, droppedBefore: '' };
  const avg = Buffer.byteLength(text, 'utf8') / Math.max(1, kept.length);
  const keep = Math.max(1, Math.floor(maxBytes / avg));
  const droppedBefore = kept.length > keep ? String(kept[kept.length - keep - 1]?.ts || kept[0]?.ts || '') : '';
  kept = kept.slice(-keep);
  text = render(kept);
  while (Buffer.byteLength(text, 'utf8') > maxBytes && kept.length > 1) {
    droppedBefore = String(kept[0]?.ts || droppedBefore);
    kept = kept.slice(1);
    text = render(kept);
  }
  return { text, droppedBefore };
}

export function presentedPruneInfo(proj) {
  const file = path.join(proj.memDir, 'local', 'reflect', 'presented-pruned.json');
  try { return JSON.parse(readText(file) || 'null'); } catch { return null; }
}

// 追加一行；返回写入后的字节数（抢不到锁跳过时返回 undefined——附赠信号语义，F-12）。
// 读改写用严格读取（读不到不能当空文件覆盖历史）；追加进尽力而为锁，理由同 metrics（F-12）。
export function recordPresented(proj, row) {
  return observeLedgerWrite(proj, 'presented', () => {
    const p = presentedPath(proj);
    const line = `${JSON.stringify({ ts: nowStamp(), ...row })}\n`;
    const lines = readJsonlLines(p);
    lines.push(line.trimEnd());
    let next = `${lines.join('\n')}\n`;
    const maxBytes = cfgInt(proj, 'budget.presentedKB') * 1024;
    if (Buffer.byteLength(next, 'utf8') > maxBytes) {
      const pruned = pruneText(next, cfgInt(proj, 'budget.presentedKeepDays'), maxBytes);
      next = pruned.text;
      if (pruned.droppedBefore) {
        const prev = presentedPruneInfo(proj);
        const droppedBefore = !prev?.droppedBefore || pruned.droppedBefore < prev.droppedBefore
          ? pruned.droppedBefore : prev.droppedBefore;
        writeText(path.join(proj.memDir, 'local', 'reflect', 'presented-pruned.json'),
          `${JSON.stringify({ droppedBefore, at: nowStamp() })}\n`);
      }
    }
    writeJsonlLines(p, next.trimEnd().split('\n').filter(Boolean));
    return Buffer.byteLength(next, 'utf8');
  });
}

// 从展示行里取「检索展示过的文件」：只认 search 行，recall 注入集不参与使用率
export function searchPresented(rows) {
  const files = new Set();
  let entries = 0;
  for (const r of rows) {
    if (r.cmd !== 'search') continue;
    entries += Number(r.shown) || 0;
    for (const it of r.items || []) {
      const name = path.basename(String(it.f || '')).toLowerCase();
      if (name) files.add(name);
    }
  }
  return { files, entries };
}

// 文件级「用过」匹配：只看 log 摘要里出现的记忆文件名，且该文件必须出现在检索展示里。
// 不做条目级相似度——短日志对长条目没有可信阈值。
// 字符类含 CJK（\w 不含中文，「术语表.md」类文件名曾静默漏配，F-10）；贪婪回溯保证
// 尾随中文（「术语表.md附注」）不并入匹配。含空格的文件名在自由文本里与分词歧义不可分，
// 命中记账走 hit: 显式通道（hits.mjs 已支持空格 label），此处不放开。
const MD_NAME_RE = /([\w\u4e00-\u9fff.-]+\.md)/gi;

export function usedFilesFromText(rows, text) {
  const { files, entries } = searchPresented(rows);
  const mentioned = new Set();
  for (const m of String(text || '').matchAll(MD_NAME_RE)) mentioned.add(m[1].toLowerCase());
  const used = [...mentioned].filter(n => files.has(n));
  return { presented: entries, presentedFiles: files.size, used: used.sort() };
}
