// wrapup.mjs — 收尾断链提醒（D-19）：今天有共享记忆写入但没有今日日志时轻推一次。
// 判据只做机械可见：① 写者登记（.kom-writer.json，cmd 属写记忆一族）是今天；
// ② git 今天有提交触及记忆层。今日日志文件存在即视为已收尾。
// 不自动生成日志内容，只保证断链可见；可像全局停滞铃一样消音（status --wrapup-ok）。
import path from 'node:path';

import { DAY_MS, exists, readText, todayStr, writeText } from './base.mjs';
import { gitRun } from './git.mjs';
import { WRITER_FILE } from './memory.mjs';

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
  const raw = readText(path.join(proj.memDir, WRAPUP_DISMISS_FILE));
  if (!raw) return false;
  try {
    const w = JSON.parse(raw);
    return typeof w.ts === 'number' && Date.now() - w.ts <= WRAPUP_DISMISS_DAYS * DAY_MS;
  } catch { return false; }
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
  if (!reasons.length) return null;
  return `收尾提醒：今天有记忆写入（${reasons.join(' / ')}）但还没有今日日志——结束前 kom log "<摘要>" --focus "<下一步>"；本次工作已记录可 kom status --wrapup-ok 消音 ${WRAPUP_DISMISS_DAYS} 天`;
}
