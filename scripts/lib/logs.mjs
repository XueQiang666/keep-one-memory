// logs.mjs — 日志文件命名/排序/最近 N 篇（读侧 recall 与写侧 tidy 共用，避免互相反向依赖）
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { exists, eolOf, pad2 } from './base.mjs';
import { LOG_SECTION_RULES, blockMovesWhole, fenceStates, itemBlocks, sectionBounds } from './markdown.mjs';

// 单日裁剪保底：两分区都只剩这么多条时不再搬，防抖（tidy 与 recall 治理预判共用）。
export const LOG_DAILY_KEEP_MIN = 3;
export const LOG_TRIM_SECTIONS = [
  { re: LOG_SECTION_RULES.handover.re, key: 'handover', label: LOG_SECTION_RULES.handover.label },
  { re: LOG_SECTION_RULES.done.re, key: 'done', label: LOG_SECTION_RULES.done.label },
];

// 单日日志超预算的纯计划：只算「tidy 会搬哪些条目」，不落盘。
// 返回 { lines, eol, moved, counts }；未超限或没有可搬条目返回 null。
// 判定规则是 tidy 与 recall 治理提示的唯一一份口径：先「换防」再「完成」，
// 每区至少保留 LOG_DAILY_KEEP_MIN 条，结论/未竟分区永远不动。
export function planDailyTrim(md, capBytes) {
  if (Buffer.byteLength(md, 'utf8') <= capBytes) return null;
  let lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const moved = [];
  const counts = { handover: 0, done: 0 };
  for (let guard = 0; guard < 200; guard++) {
    if (Buffer.byteLength(lines.join(eol), 'utf8') <= capBytes) break;
    const fenced = fenceStates(lines); // 每轮重算：上一轮搬走条目后围栏归属可能整体上移
    let pick = null;
    for (const { re, key } of LOG_TRIM_SECTIONS) {
      const sec = sectionBounds(lines, re, fenced);
      if (!sec) continue;
      const blocks = itemBlocks(lines, sec.start, sec.end, fenced).filter(b => blockMovesWhole(b, fenced));
      if (blocks.length <= LOG_DAILY_KEEP_MIN) continue;
      pick = { key, first: blocks[0] };
      break;
    }
    if (!pick) break;
    moved.push(pick.first.text);
    counts[pick.key]++;
    const drop = new Set(pick.first.idx);
    const after = pick.first.idx[pick.first.idx.length - 1] + 1; // 顺带吃掉条目后的空行，免得留下空洞
    if (after < lines.length && !lines[after].trim()) drop.add(after);
    lines = lines.filter((_, i) => !drop.has(i));
  }
  if (!moved.length) return null;
  return { lines, eol, moved, counts };
}

// 日志文件排序键：日报按日；月度合并文件（YYYY-MM.md）键为 MM00，即「早于该月任何日报」。
// 为什么不是月末：月度文件是「该月已归档的较早部分」——同月若还有未合并的日报（合并窗口/
// 删除失败），最新轨迹应由日报承担；键取月末会让 recentLogs(1) 把整月归档误当最新一篇注入。
// 算龄是另一套语义（「该月最后有记录是哪天」），见 logMonthEnd：两者口径不同，各自成立。
export function logSortKey(f) {
  const m = f.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?\.md$/);
  if (!m) return null;
  return `${m[1]}${m[2]}${m[3] || '00'}`;
}

// 月度合并文件（YYYY-MM）的月末日期；非月度文件名返回 null。
// 排序键回答「谁是最新轨迹」，这里回答「这个月最后有记录是哪天」——算龄必须用后者，
// 按当月 1 日会把 30 天龄虚报成近 60 天。
export function logMonthEnd(name) {
  const m = name.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]), 0);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function recentLogs(memDir, n) {
  const dir = path.join(memDir, 'log');
  if (!exists(dir)) return [];
  return fs.readdirSync(dir)
    .map(f => ({ f, key: logSortKey(f) }))
    .filter(x => x.key)
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .slice(-n)
    .map(x => path.join(dir, x.f));
}
