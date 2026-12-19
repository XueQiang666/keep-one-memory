// wrapup.mjs — 收尾断链提醒（D-19）：今天有共享记忆写入但没有今日日志时轻推一次。
// 判据只做机械可见：① 写者登记（.kom-writer.json，cmd 属写记忆一族）是今天；
// ② git 今天有提交触及记忆层。今日日志文件存在即视为已收尾。
// 不自动生成日志内容，只保证断链可见；可像全局停滞铃一样消音（status --wrapup-ok）。
import fs from 'node:fs';
import path from 'node:path';

import { DAY_MS, daysBetween, exists, readText, todayStr } from './base.mjs';
import { gitRun } from './git.mjs';
import { ITEM_LINE_RE, fenceStates, sectionTitle } from './markdown.mjs';
import { WRITER_FILE } from './memory.mjs';
import { readDismissTimestamp, writeDismissTimestamp } from './state.mjs';

export const WRAPUP_DISMISS_FILE = 'local/reflect/wrapup-dismiss.json';
export const WRAPUP_DISMISS_DAYS = 3;
// 旧版登记（无 kind 字段）的兜底：按命令名前缀猜。
// 新版登记一律带 kind，判据以 kind 为准（`recall-tidy` 因此不会再被误认成 tidy）。
const WRITE_CMD_RE = /^(focus|batch|tidy)/;

function isMemoryWriter(w) {
  const kind = typeof w.kind === 'string' ? w.kind : '';
  if (kind) return kind === 'memory';
  return WRITE_CMD_RE.test(String(w.cmd || ''));
}

function dayOf(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function wrapupDismissed(proj) {
  const ts = readDismissTimestamp(path.join(proj.memDir, WRAPUP_DISMISS_FILE));
  return ts != null && Date.now() - ts <= WRAPUP_DISMISS_DAYS * DAY_MS;
}

export function dismissWrapup(proj) {
  writeDismissTimestamp(path.join(proj.memDir, WRAPUP_DISMISS_FILE), 'status --wrapup-ok');
}

// 返回断链原因数组（空 = 无断链或已消音）
export function wrapupGap(proj) {
  if (!proj) return [];
  const today = todayStr();
  if (exists(path.join(proj.memDir, 'log', `${today}.md`))) return [];
  const reasons = [];
  const raw = readText(path.join(proj.memDir, WRITER_FILE));
  if (raw) {
    try {
      const w = JSON.parse(raw);
      if (typeof w.ts === 'number' && dayOf(w.ts) === today && isMemoryWriter(w)) {
        reasons.push('写者登记');
      }
    } catch { /* 登记坏了不影响主判据 */ }
  }
  const rel = path.relative(proj.root, proj.memDir).split(path.sep).join('/');
  if (rel && gitRun(proj.root, ['log', '--since', `${today} 00:00:00`, '--pretty=%h', '-1', '--', rel])) {
    reasons.push('git 提交');
  }
  return reasons;
}

export function wrapupNote(proj) {
  if (!proj || wrapupDismissed(proj)) return null;
  const reasons = wrapupGap(proj);
  if (reasons.length) {
    return `收尾提醒：今天有记忆写入（${reasons.join(' / ')}）但还没有今日日志——结束前 kom log "<摘要>" --focus "<下一步>"；本次工作已记录可 kom status --wrapup-ok 消音 ${WRAPUP_DISMISS_DAYS} 天`;
  }
  // 内容级判据（RC-03 A）：日志文件存在只说明「写过了」，不说明「留下过程」。
  // 与上面共用同一提示通道和同一消音开关，但文案另起一句——「没写日志」和「写了但没结论」
  // 是两件事，合成一句会让用户以为自己忘了写日志。
  if (lessonGap(proj)) {
    return `收尾提醒：今日日志无「结论 / 踩坑」条目——下一场只能看到「做了什么」，看不到「试过什么、哪里死了」；补一条 kom log "<结论>" --note（本次确实无需沉淀可 kom status --wrapup-ok 消音 ${WRAPUP_DISMISS_DAYS} 天）`;
  }
  return null;
}

// 「结论 / 踩坑」条目计数（RC-03）：分区内以列表标记开头的非空行才算，
// 围栏与分区边界判定走 markdown.mjs 单点（与 search / tidy / recall 同一套围栏规则）；
// 有序（`1. `）与无序（`- `）都算；分区标题取 sectionTitle，遇到下一个 `## ` 即离开该分区。
export function countLessonItems(md) {
  const lines = String(md || '').split(/\r?\n/);
  const fenced = fenceStates(lines);
  let inSec = false;
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    if (fenced[i]) continue;
    const t = lines[i].trim();
    const title = sectionTitle(t);
    if (title !== null) { inSec = title.startsWith('结论'); continue; }
    if (inSec && ITEM_LINE_RE.test(t)) n++;
  }
  return n;
}

// 今日日志在、但结论段为空。今日日志不存在时返回 false——那是 wrapupGap 的另一条路径，
// 不能让两条判据同时命中同一份「缺失」。
export function lessonGap(proj) {
  const md = readText(path.join(proj.memDir, 'log', `${todayStr()}.md`));
  if (!md) return false;
  return countLessonItems(md) === 0;
}

// 近 N 天「结论段空」统计（RC-03 B）：recall 与 status 必须同源，否则两个界面各报一套数。
// days = 读到的日志篇数（分母），empty = 结论段空篇数，items = 结论条目总数。
export function lessonStats(proj, windowDays = 7) {
  const dir = path.join(proj.memDir, 'log');
  const today = todayStr();
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)); } catch { return { days: 0, empty: 0, items: 0, windowDays }; }
  let days = 0;
  let empty = 0;
  let items = 0;
  for (const f of files) {
    const gap = daysBetween(f.slice(0, 10), today);
    if (!(gap >= 0 && gap <= windowDays)) continue;
    const md = readText(path.join(dir, f));
    if (!md) continue;
    days++;
    const n = countLessonItems(md);
    items += n;
    if (!n) empty++;
  }
  return { days, empty, items, windowDays };
}
