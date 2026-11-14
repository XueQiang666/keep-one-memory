// timeliness.mjs — 全局记忆时效标注：扫描 [待验证] / [已验证] / [已过期] 三种标记
// 动机（2026-11-15 全局记忆复议）：全局层只增不减，过期结论无标记会误导未来会话
// （实测：toolchain.md 里 doctor 盲区那条第 0.0.12 已修，但记忆仍写「建议改成」）。
// 只做确定性统计，语义判断（哪条真的过期了）仍归 agent。零依赖，Node 18+。

import path from 'node:path';

import { GLOBAL_HOME, daysBetween, exists, oneline, readText, todayStr } from './base.mjs';
import { fenceStates } from './markdown.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';

// [待验证] 超过此天数未闭环就提醒：一个月是一次自然的复核周期
export const GLOBAL_TIMELINESS_DAYS = 30;

const PENDING_MARK = '[待验证]';
const VERIFIED_RE = /\[已验证\s+(\d{4}-\d{2}-\d{2})\]/;
// 方括号可选：约定写 `[已过期 → 见 X]`，但手写常漏方括号——漏了就检测不到等于无声失效，
// 所以两种写法都认（target 截到 `]` 或行尾）
const EXPIRED_RE = /\[?已过期\s*(?:→|->)\s*见\s*([^\]\n]*)/;

// 「已过期 → 见 X」的悬空判定：X 像文件就查文件存在；像日期就查全局层出现过该日期；
// 纯文字描述无法机械判定，一律不报（宁漏不误报——误报会让提醒变狼来了）
function danglingTarget(target, allText) {
  if (!target) return true;
  const fileM = target.match(/([^\s，。、；]+\.md)/i);
  if (fileM) return !exists(path.join(GLOBAL_HOME, fileM[1]));
  const dateM = target.match(/\d{4}-\d{2}-\d{2}/);
  if (dateM) return !allText.includes(dateM[0]);
  return false;
}

// 返回 { pending, expired, verified }：
//   pending  = [待验证] 超期条目（按条目行首日期起算）
//   expired  = [已过期 → 见 X] 中 X 悬空的条目
//   verified = [已验证 YYYY-MM-DD] 条目数（纯信息）
export function scanGlobalTimeliness() {
  const out = { pending: [], expired: [], verified: 0 };
  if (!exists(GLOBAL_HOME)) return out;
  const texts = new Map();
  for (const f of GLOBAL_CONTENT_FILES) {
    const md = readText(path.join(GLOBAL_HOME, f));
    if (md) texts.set(f, md);
  }
  const allText = [...texts.values()].join('\n');
  for (const [f, md] of texts) {
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    lines.forEach((line, i) => {
      if (fence[i]) return;
      const trimmed = line.trim();
      // 只认条目行：模板注释、标题、正文段落都不算
      const dateM = trimmed.match(/^-\s+(\d{4}-\d{2}-\d{2})\s·/);
      if (!dateM) return;
      if (VERIFIED_RE.test(trimmed)) out.verified++;
      if (trimmed.includes(PENDING_MARK)) {
        const days = daysBetween(dateM[1], todayStr());
        if (days > GLOBAL_TIMELINESS_DAYS) {
          out.pending.push({ file: f, line: i + 1, date: dateM[1], days, text: oneline(trimmed).slice(0, 90) });
        }
      }
      const e = trimmed.match(EXPIRED_RE);
      if (e && danglingTarget(e[1].trim(), allText)) {
        out.expired.push({ file: f, line: i + 1, target: e[1].trim(), text: oneline(trimmed).slice(0, 90) });
      }
    });
  }
  return out;
}
