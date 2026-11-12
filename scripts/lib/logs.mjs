// logs.mjs — 日志文件命名/排序/最近 N 篇（读侧 recall 与写侧 tidy 共用，避免互相反向依赖）
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { exists, pad2 } from './base.mjs';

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
