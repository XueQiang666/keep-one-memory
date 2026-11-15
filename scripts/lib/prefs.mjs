// prefs.mjs — 全局偏好层：pref 写入与停滞判读
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { GLOBAL_HOME, eolOf, exists, fail, info, ok, oneline, readText, readTextOrThrow, todayStr, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { sectionTitle } from './markdown.mjs';
import { STALE_DISMISS_DAYS, STALE_DISMISS_FILE } from './stale.mjs';

// ---------- pref（全局层沉淀）----------

// 参与新鲜度与停滞提醒的全局内容文件（projects.md 是机械登记册，不算内容）
export const GLOBAL_CONTENT_FILES = ['profile.md', 'coding-style.md', 'toolchain.md'];
// 偏好数周才变一次：14 天没进新条目就轻提醒一次，写入即自灭，不做常驻噪音
export const PREF_STALE_DAYS = 14;

// --style → coding-style.md，--tool → toolchain.md，缺省 profile.md；两者互斥
export function prefTarget(args) {
  if (args.flags.style && args.flags.tool) fail('--style 与 --tool 互斥：一次只落一份文件');
  if (args.flags.style) return 'coding-style.md';
  if (args.flags.tool) return 'toolchain.md';
  return 'profile.md';
}

// 从条目行提取结论本体（去日期前缀与「· 出处：…」尾注）：同文查重的比对键
export function prefClaimOf(line) {
  const m = line.match(/^- \d{4}-\d{2}-\d{2} · (.+)$/);
  return m ? m[1].replace(/\s*·\s*出处：.*$/, '').trim() : null;
}

// 全局层写契约（与 global-tidy.mjs 同源，改一侧必须对另一侧）：pref 只追加、不改不删；
// 机械轮转由 tidy --global 负责（只搬不删、幂等），两者共用 lockForCommand(GLOBAL_HOME)。
// 推翻标 [已废弃]、语义合并仍是 agent 直接编辑。
// 全局层刻意不做 MEMVER/last-read 对账（写频数周级，云盘冲突副本人工合并，见 sync-guide）。
export function cmdPref(text, args) {
  text = (text || '').trim();
  // 消音出口：不落条目、只落状态点文件——「确无新增」的会话不再被同一句提醒天天敲门
  if (args.flags['stale-ok']) {
    if (text) fail('--stale-ok 单独使用：消音不落偏好条目；要记偏好请去掉 --stale-ok');
    if (!exists(GLOBAL_HOME)) fail(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
    // 全局层是跨项目共享状态：读改写必须在锁内（同机多项目并发时不再互相覆盖）
    lockForCommand(GLOBAL_HOME, 'pref --stale-ok');
    writeText(path.join(GLOBAL_HOME, STALE_DISMISS_FILE), JSON.stringify({ ts: Date.now(), cmd: 'pref --stale-ok' }));
    ok(`全局偏好层停滞提醒已消音 ${STALE_DISMISS_DAYS} 天（写入新 pref 自然恢复提醒周期）`);
    return;
  }
  if (!text) fail('用法：kom pref "<结论>" [--src <出处>] [--sec <节名>] [--style|--tool]\n'
    + '  只放跨项目稳定的内容：偏好/习惯/工具约定；项目专属走项目层（conventions / log）');
  if (!exists(GLOBAL_HOME)) fail(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
  const file = prefTarget(args);
  // 查重 + 追加是读改写：全局层无项目层那样的天然单写者，必须在锁内串行化
  lockForCommand(GLOBAL_HOME, 'pref');
  const p = path.join(GLOBAL_HOME, file);
  const sec = (args.options.sec || '').trim();
  // 读改写用严格读取：文件存在但不可读时拒绝覆盖（B-05）
  const raw = readTextOrThrow(p) || '';
  const eol = eolOf(raw);
  const lines = raw.split(/\r?\n/);
  // --sec 省略时落「其他偏好」节：文档与用法都把它写成可选，代码强制必填会让
  // agent 按速查表调用必然失败。归类仍是 agent 的语义判断——落到中性节即可，
  // 需要归到具体节时补 --sec（同文查重、日期格式等机械行为一律不变）。
  const DEFAULT_SEC = '其他偏好';
  const targetSec = sec || DEFAULT_SEC;
  if (!sec) {
    const secs = lines.filter(l => l.startsWith('## ')).map(l => sectionTitle(l)).filter(Boolean);
    info(`未指定 --sec：本次落「${DEFAULT_SEC}」节（${file} 现有节：${secs.length ? secs.join(' / ') : '（无）'}）`);
  }
  const claim = oneline(text);
  const dupIdx = lines.findIndex(l => prefClaimOf(l) === claim);
  if (dupIdx !== -1) fail(`已有同文条目（${file} 第 ${dupIdx + 1} 行）：${lines[dupIdx].trim()}\n`
    + '  kom pref 只追加不合并；要补充证据请直接编辑该条目（沿用「第 N 个项目复现」的并条写法）');
  const src = (args.options.src || '').trim();
  const entry = `- ${todayStr()} · ${claim}${src ? ` · 出处：${oneline(src)}` : ''}`;
  const hi = lines.findIndex(l => l.startsWith('## ') && l.slice(3).toLowerCase().includes(targetSec.toLowerCase()));
  if (hi === -1) {
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    lines.push('', `## ${targetSec}`, '', entry);
  } else {
    // 追加位置：内容在上、模板注释（例：…）脚手架在下——节内有 HTML 注释先插到注释前，
    // 否则接在节内最后一个非空行后（旧条目在前，按时间自然序）；空节补齐标题后的空行
    let j = hi + 1;
    while (j < lines.length && !lines[j].startsWith('## ')) j++;
    let ins = null;
    for (let t = hi + 1; t < j; t++) {
      if (lines[t].trimStart().startsWith('<!--')) { ins = t; break; }
    }
    if (ins !== null) {
      lines.splice(ins, 0, entry, '');
    } else {
      let k = j - 1;
      while (k > hi && lines[k].trim() === '') k--;
      lines.splice(k + 1, 0, entry);
      if (k === hi && lines[hi + 1] !== '') lines.splice(hi + 1, 0, '');
    }
  }
  writeText(p, lines.join(eol) + eol);
  // 写入新 pref = 偏好层确实有新增：清掉停滞消音，恢复正常的 14 天提醒周期。
  // 消音文件只是机械状态，清不掉不应让已成功的偏好写入失败。
  try { fs.rmSync(path.join(GLOBAL_HOME, STALE_DISMISS_FILE), { force: true }); } catch { /* ignore */ }
  ok(`已记入 ${p} → ${targetSec}`);
  info(`条目：${entry}`);
}

// 全局层新鲜度按内容日期（条目行 `- YYYY-MM-DD ·`）取最大值，不用 mtime——
// KOM_HOME 常在云盘，同步会碰 mtime 不碰内容（MEMVER 改内容哈希同理）；无条目的模板态文件不参与
export function globalFreshness() {
  let newest = null;
  for (const f of GLOBAL_CONTENT_FILES) {
    const md = readText(path.join(GLOBAL_HOME, f));
    if (!md) continue;
    for (const m of md.matchAll(/^- (\d{4}-\d{2}-\d{2}) ·/gm)) {
      if (!newest || m[1] > newest.date) newest = { date: m[1], f };
    }
  }
  return newest;
}
