// timeliness.mjs — 全局记忆时效标注：扫描 [待验证] / [已验证] / [已过期] 三种标记
// 动机（2026-11-15 全局记忆复议）：全局层只增不减，过期结论无标记会误导未来会话
// （实测：toolchain.md 里 doctor 盲区那条第 0.0.12 已修，但记忆仍写「建议改成」）。
// 只做确定性统计，语义判断（哪条真的过期了）仍归 agent。零依赖，Node 18+。

import path from 'node:path';

import { GLOBAL_HOME, daysBetween, exists, oneline, readText, todayStr } from './base.mjs';
import { VERIFIED_RE, fenceStates } from './markdown.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { cfgInt } from './config.mjs';

// [待验证] 超过此天数未闭环就提醒：一个月是一次自然的复核周期。
// 单点在 config.defaults.json 的 global.timelinessDays（跨项目参数，项目不可覆盖）。
export function timelinessDays() {
  return cfgInt(null, 'global.timelinessDays');
}

// 「待验证」标记的容错解析（M0-a）：约定写 `[待验证]`，但手写会漏方括号（`（首跑待验证）`）、
// 用全角括号 `【待验证】`、或写成 `待验证：`。漏认等于无声失效——profile.md 那条挂了 47 天
// 没被扫出来，就是因为它没写方括号。这里只认「词」本身，形状交给上下文。
const PENDING_WORD = '待验证';
// VERIFIED_RE 单点在 markdown.mjs（与 entryTrust 共用同一规范方括号定义）

// 讲「标记用法」的条目不算待验证结论（例：`写记忆时不确定就标 [待验证]`）：
// 标记词紧跟在「标 / 写成」之后时跳过，避免把约定本身当成待验证项反复提醒。
function hasPendingWord(line) {
  const i = line.indexOf(PENDING_WORD);
  if (i < 0) return false;
  const before = line.slice(Math.max(0, i - 6), i);
  return !/(?:标|写成|记为)\s*[\[【（(]?$/.test(before);
}
// 方括号可选：约定写 `[已过期 → 见 X]`，但手写常漏方括号——漏了就检测不到等于无声失效，
// 所以两种写法都认（target 截到 `]` 或行尾）
const EXPIRED_RE = /\[?已过期\s*(?:→|->)\s*见\s*([^\]\n]*)/;

// 「已过期 → 见 X」的悬空判定：X 像文件就查文件存在；像日期就查全局层出现过该日期；
// 纯文字描述无法机械判定，一律不报（宁漏不误报——误报会让提醒变狼来了）
function danglingTarget(target, allText, selfLine = '') {
  if (!target) return true;
  const fileM = target.match(/([^\s，。、；]+\.md)/i);
  if (fileM) return !exists(path.join(GLOBAL_HOME, fileM[1]));
  const dateM = target.match(/\d{4}-\d{2}-\d{2}/);
  if (dateM) {
    // B79：必须排除本行自身——目标日期常常就写在「已过期 → 见 …」这一行里，
    // 把本行计进 allText 时任何日期都能自我证明存在，悬空提醒永不响。
    const count = (s) => s.split(dateM[0]).length - 1;
    return count(allText) - (selfLine ? count(selfLine) : 0) <= 0;
  }
  return false;
}

// 返回 { pending, expired, verified }：
//   pending  = [待验证] 超期条目（按条目行首日期起算）
//   expired  = [已过期 → 见 X] 中 X 悬空的条目
//   verified = [已验证 YYYY-MM-DD] 条目数（纯信息）
// scan（可选，M0-b）：累计 { files, entries }，让「零候选」能证明自己确实扫过——
// 静默与失灵在输出上不可分，是错误零与真空零的根因。
export function scanGlobalTimeliness(scan = null) {
  const out = { pending: [], expired: [], verified: 0 };
  if (!exists(GLOBAL_HOME)) return out;
  const texts = new Map();
  for (const f of GLOBAL_CONTENT_FILES) {
    const md = readText(path.join(GLOBAL_HOME, f));
    if (md) texts.set(f, md);
  }
  if (scan) scan.files = texts.size;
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
      if (scan) scan.entries++;
      if (VERIFIED_RE.test(trimmed)) out.verified++;
      if (hasPendingWord(trimmed)) {
        const days = daysBetween(dateM[1], todayStr());
        if (days > timelinessDays()) {
          out.pending.push({ file: f, line: i + 1, date: dateM[1], days, text: oneline(trimmed).slice(0, 90) });
        }
      }
      const e = trimmed.match(EXPIRED_RE);
      if (e && danglingTarget(e[1].trim(), allText, trimmed)) {
        out.expired.push({ file: f, line: i + 1, target: e[1].trim(), text: oneline(trimmed).slice(0, 90) });
      }
    });
  }
  return out;
}
