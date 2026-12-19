// prefs.mjs — 全局偏好层：pref 写入与停滞判读
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

import { CWD, GLOBAL_HOME, eolOf, exists, info, ok, oneline, readForRewrite, readText, todayStr, userError, writeText } from './base.mjs';
import { holdsLock, lockForCommand } from './lock.mjs';
import { findProject } from './project.mjs';
import { STALE_DISMISS_DAYS, STALE_DISMISS_FILE } from './stale.mjs';

// ---------- pref（全局层沉淀）----------

// 参与新鲜度与停滞提醒的全局内容文件（projects.md 是机械登记册，不算内容）
export const GLOBAL_CONTENT_FILES = ['profile.md', 'coding-style.md', 'toolchain.md'];
// 偏好数周才变一次：14 天没进新条目就轻提醒一次，写入即自灭，不做常驻噪音
export const PREF_STALE_DAYS = 14;

// --style → coding-style.md，--tool → toolchain.md，缺省 profile.md；两者互斥
export function prefTarget(args) {
  if (args.flags.style && args.flags.tool) throw userError('--style 与 --tool 互斥：一次只落一份文件');
  if (args.flags.style) return 'coding-style.md';
  if (args.flags.tool) return 'toolchain.md';
  return 'profile.md';
}

// 从条目行提取结论本体（去日期前缀与「· 出处：…」尾注）：同文查重的比对键
export function prefClaimOf(line) {
  const m = line.match(/^- \d{4}-\d{2}-\d{2} · (.+)$/);
  return m ? m[1].replace(/\s*·\s*出处：.*$/, '').trim() : null;
}

const PREF_QUEUE_FILE = () => path.join(GLOBAL_HOME, 'local', 'pref-pending.jsonl');
// 审批证明放全局层根文件（CR-015）：local/ 只在本机，A 机批准后 B 机同步不到；
// 根文件随全局层一起同步，B 机凭同一份回执即可在审批边界内内联。
const PREF_APPROVALS_FILE = () => path.join(GLOBAL_HOME, 'pref-approvals.jsonl');
const PREF_APPROVALS_LEGACY = () => path.join(GLOBAL_HOME, 'local', 'pref-approvals.jsonl');
const PREF_APPROVALS_MIGRATED = () => path.join(GLOBAL_HOME, 'local', 'pref-approvals.migrated');
const PREF_BASELINE_FILE = () => path.join(GLOBAL_HOME, 'pref-baseline.json');

// 与 console.mjs 的 hostId 同名不同义：这里是 hostname:user（偏好审批归属）。
function hostId() {
  return `${os.hostname()}:${os.userInfo().username}`;
}

export function prefHash(line) {
  return createHash('sha256').update(String(line).trim(), 'utf8').digest('hex');
}

function readRecords(file) {
  const raw = readForRewrite(file);
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(l => l.trim()).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}

// 审批回执专用：必须带非空 file/hash 才算一条证明（CR-015 复审修复）。
// 待审队列仍用通用 readRecords（队列行在批准前没有 hash）。
function readApprovalRecords(file) {
  return readRecords(file).filter(r => typeof r.file === 'string' && r.file && typeof r.hash === 'string' && r.hash);
}

function writeRecords(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeText(file, rows.length ? `${rows.map(r => JSON.stringify(r)).join('\n')}\n` : '');
}

// 一次性迁移（CR-015）：旧回执在 local/，新回执在全局根文件。幂等：按 file+hash 去重合并，
// 写成功后删除旧文件并落迁移标记；标记只防重复写盘，不阻止旧文件再次出现时继续并入。
export function ensurePrefApprovalsMigrated() {
  const root = PREF_APPROVALS_FILE();
  const legacy = PREF_APPROVALS_LEGACY();
  const marker = PREF_APPROVALS_MIGRATED();
  if (!exists(legacy)) {
    if (!exists(marker) && exists(root)) writeText(marker, `${JSON.stringify({ migratedAt: new Date().toISOString(), reason: 'root-already-present' })}\n`);
    return;
  }
  const base = readApprovalRecords(root);
  const seen = new Set(base.map(r => `${r.file}|${r.hash}`));
  for (const row of readApprovalRecords(legacy)) {
    const key = `${row.file}|${row.hash}`;
    if (!seen.has(key)) { seen.add(key); base.push(row); }
  }
  writeRecords(root, base);
  try { fs.rmSync(legacy, { force: true }); } catch { /* 删不掉旧文件不影响新文件生效 */ }
  writeText(marker, `${JSON.stringify({ migratedAt: new Date().toISOString(), rows: base.length })}\n`);
}

function prefSection(args) {
  const raw = args.options.sec;
  if (raw != null && /[\r\n]/.test(raw)) throw userError('--sec 不能包含换行');
  const sec = oneline(raw || '').trim();
  if (sec.length > 80) throw userError('--sec 不能超过 80 个字符');
  return sec || '其他偏好';
}

function prefEntry(text, src) {
  const claim = oneline(text);
  const source = oneline(src || '');
  return `- ${todayStr()} · ${claim}${source ? ` · 出处：${source}` : ''}`;
}

function appendPrefEntry(file, entry, targetSec) {
  const p = path.join(GLOBAL_HOME, file);
  const raw = readForRewrite(p) || '';
  const eol = eolOf(raw);
  const lines = raw.split(/\r?\n/);
  const claim = prefClaimOf(entry);
  const dupIdx = lines.findIndex(l => prefClaimOf(l) === claim);
  if (dupIdx !== -1) throw userError(`已有同文条目（${file} 第 ${dupIdx + 1} 行）：${lines[dupIdx].trim()}\n`
    + '  kom pref 只追加不合并；要补充证据请直接编辑该条目');
  const hi = lines.findIndex(l => l.startsWith('## ') && l.slice(3).trim().toLowerCase() === targetSec.toLowerCase());
  if (hi === -1) {
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    lines.push('', `## ${targetSec}`, '', entry);
  } else {
    let j = hi + 1;
    while (j < lines.length && !lines[j].startsWith('## ')) j++;
    let ins = null;
    for (let t = hi + 1; t < j; t++) {
      if (lines[t].trimStart().startsWith('<!--')) { ins = t; break; }
    }
    if (ins != null) {
      lines.splice(ins, 0, entry, '');
    } else {
      let k = j - 1;
      while (k > hi && !lines[k].trim()) k--;
      lines.splice(k + 1, 0, entry);
      if (k === hi && lines[hi + 1] !== '') lines.splice(hi + 1, 0, '');
    }
  }
  writeText(p, lines.join(eol) + eol);
}

function clearStaleDismiss() {
  try { fs.rmSync(path.join(GLOBAL_HOME, STALE_DISMISS_FILE), { force: true }); } catch { /* ignore */ }
}

export function pendingPrefQueue() {
  return readRecords(PREF_QUEUE_FILE()).filter(r => r && typeof r.id === 'string' && typeof r.claim === 'string');
}

// 开场与状态摘要共用：条数、编号、首行（太长截断）；非空才输出
export function pendingPrefMessage() {
  const rows = pendingPrefQueue();
  if (!rows.length) return null;
  const first = (text) => {
    const line = String(text).split(/[\r\n]/)[0].trim();
    return line.length > 80 ? `${line.slice(0, 80)}…` : line;
  };
  const shown = rows.slice(0, 5).map(r => `${r.id}「${first(r.claim)}」`).join('；');
  const more = rows.length > 5 ? `；…其余 ${rows.length - 5} 条` : '';
  return `待审全局偏好 ${rows.length} 条：${shown}${more} → 向用户复述并取得确认后：kom pref --approve <编号> --confirm "<用户确认原话>"`;
}

function queuePref(text, args) {
  if (!exists(GLOBAL_HOME)) throw userError(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
  const file = prefTarget(args);
  const sec = prefSection(args);
  const src = oneline(args.options.src || '');
  const claim = oneline(text);
  const source = findProject(CWD);
  lockForCommand(GLOBAL_HOME, 'pref queue');
  const raw = readForRewrite(path.join(GLOBAL_HOME, file)) || '';
  const rawLines = raw.split(/\r?\n/);
  const dupIdx = rawLines.findIndex(l => prefClaimOf(l) === claim);
  if (dupIdx !== -1) throw userError(`已有同文条目（${file} 第 ${dupIdx + 1} 行）：${rawLines[dupIdx].trim()}\n`
    + '  kom pref 只追加不合并；要补充证据请直接编辑该条目');
  const secs = raw.split(/\r?\n/).filter(l => l.startsWith('## ')).map(l => l.slice(3).trim()).filter(Boolean);
  info(`目标：${file} → ${sec}（现有节：${secs.length ? secs.join(' / ') : '（无）'}）`);
  const queueFile = PREF_QUEUE_FILE();
  const rows = readRecords(queueFile);
  if (rows.some(r => r.file === file && r.claim === claim && r.sec === sec && r.src === src)) {
    throw userError('同一偏好已在待审队列中');
  }
  const id = randomBytes(6).toString('hex');
  const entry = prefEntry(claim, src);
  const record = {
    id, file, claim, sec, src, entry, entryHash: prefHash(entry),
    sourceProject: source ? source.root : '-',
    createdAt: new Date().toISOString(),
    host: hostId(),
  };
  writeRecords(queueFile, [...rows, record]);
  ok(`偏好已进入待审队列：${id}`);
  info(`来源项目：${record.sourceProject}`);
  info(`条目：${claim}`);
  info(`批准：交互终端 kom pref --approve ${id}；或向用户复述并取得确认原话后 kom pref --approve ${id} --confirm "<用户确认原话>"`);
}

async function approvePref(id, rawConfirm = null) {
  const hasConfirm = rawConfirm !== null;
  let quote = '';
  if (hasConfirm) {
    quote = String(rawConfirm).trim();
    if (quote.length < 2) {
      throw userError('确认原话过短：至少保留用户明确的同意原话（2 个字以上），例如 --confirm "同意，按这个记"');
    }
  } else if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw userError('偏好批准必须在交互终端执行；agent 或非交互环境不得代批');
  }
  if (!/^[a-f0-9]{12}$/.test(id)) throw userError('待审编号必须是 12 位小写十六进制');
  const queueFile = PREF_QUEUE_FILE();
  const pending = readRecords(queueFile).find(r => r.id === id);
  if (!pending) throw userError(`待审队列不存在编号 ${id}`);
  if (!hasConfirm) {
    process.stdout.write(`
待批准全局偏好
  来源项目：${pending.sourceProject}
  目标文件：${pending.file}
  分类：${pending.sec}
  原文：${pending.claim}${pending.src ? `
  出处：${pending.src}` : ''}
`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    let answer = '';
    try { answer = (await rl.question(`输入 approve ${id} 确认：`)).trim(); }
    finally { rl.close(); }
    if (answer !== `approve ${id}`) throw userError('批准口令不匹配，未写入全局偏好');
  }

  lockForCommand(GLOBAL_HOME, 'pref approve');
  ensurePrefApprovalsMigrated();
  const rows = readRecords(queueFile);
  const current = rows.find(r => r.id === id);
  if (!current || current.claim !== pending.claim || current.file !== pending.file || current.entryHash !== pending.entryHash) throw userError('待审条目在确认期间已变化，请重新查看');
  const entry = current.entry;
  appendPrefEntry(current.file, entry, current.sec);
  const receipt = {
    id, file: current.file, hash: prefHash(entry), host: hostId(),
    approvedAt: new Date().toISOString(), sourceProject: current.sourceProject,
    method: hasConfirm ? 'chat-confirm' : 'terminal',
  };
  if (hasConfirm) receipt.confirmQuote = quote;
  writeRecords(PREF_APPROVALS_FILE(), [...readApprovalRecords(PREF_APPROVALS_FILE()), receipt]);
  writeRecords(queueFile, rows.filter(r => r.id !== id));
  clearStaleDismiss();
  ok(`已批准并记入 ${current.file} → ${current.sec}`);
  info(`条目：${entry}`);
  if (hasConfirm) info(`批准方式：对话确认 · 确认原话：${quote}`);
}

function listApprovals() {
  const files = [PREF_APPROVALS_FILE(), PREF_APPROVALS_LEGACY()].filter(f => exists(f));
  const seen = new Set();
  const rows = [];
  for (const f of files) {
    for (const r of readApprovalRecords(f)) {
      const key = `${r.id || ''}|${r.file}|${r.hash}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(r);
    }
  }
  if (!rows.length) {
    info('暂无已批准全局偏好记录');
    return;
  }
  ok(`已批准全局偏好 ${rows.length} 条`);
  for (const r of rows) {
    const method = r.method === 'chat-confirm' ? '对话确认' : r.method === 'terminal' ? '终端口令' : '未记录方式';
    const quote = typeof r.confirmQuote === 'string' && r.confirmQuote.trim() ? r.confirmQuote.trim() : '（无）';
    info(`${r.approvedAt || '时间未知'} · ${method} · ${r.file} · 来源项目 ${r.sourceProject || '-'} · 编号 ${r.id || '-'} · 确认原话：${quote}`);
  }
}

export function ensurePrefBaseline() {
  const file = PREF_BASELINE_FILE();
  if (exists(file)) return;
  // R7-12：自主抢的锁随函数返回释放（finally），不持有到进程退出；外层已持锁则沿用
  const ownLock = holdsLock(GLOBAL_HOME) ? null : lockForCommand(GLOBAL_HOME, 'pref baseline');
  try {
    if (exists(file)) return;
    const hashes = {};
    for (const name of GLOBAL_CONTENT_FILES) {
      const md = readForRewrite(path.join(GLOBAL_HOME, name)) || '';
      hashes[name] = md.split(/\r?\n/).map(l => l.trim())
        .filter(l => /^- \d{4}-\d{2}-\d{2} · /.test(l)).map(prefHash);
    }
    writeText(file, `${JSON.stringify({ version: 1, createdAt: new Date().toISOString(), host: hostId(), hashes }, null, 2)}\n`);
  } finally {
    ownLock?.release();
  }
}

export function approvedPrefHashes(file) {
  const out = new Set();
  try {
    const baseline = JSON.parse(readText(PREF_BASELINE_FILE()) || 'null');
    if (baseline?.version === 1) for (const hash of baseline.hashes?.[file] || []) out.add(hash);
  } catch { /* 坏基线按零批准处理，不扩大内联面 */ }
  // 纯读路径（recall／doctor 的派生比对）不得触发迁移：根文件缺失时回退读旧 local 回执，
  // 迁移只在 wire／审批等写路径执行。两边同时存在时合并识别，按集合自然去重。
  const sources = [PREF_APPROVALS_FILE()];
  if (exists(PREF_APPROVALS_LEGACY())) sources.push(PREF_APPROVALS_LEGACY());
  for (const src of sources) {
    const raw = readText(src);
    for (const line of (raw || '').split(/\r?\n/).filter(l => l.trim())) {
      try {
        const row = JSON.parse(line);
        // 审批证明是全局证明（CR-015）：不再要求 host 等于本机；回执同步到 B 机后仍按审批边界内联。
        if (row.file === file && typeof row.hash === 'string' && row.hash) out.add(row.hash);
      } catch { /* 坏回执不扩大内联面 */ }
    }
  }
  return out;
}

export async function cmdPref(text, args) {
  text = (text || '').trim();
  // 存量占位修补（RC-01）：模板 `- <日期> ·` 曾被原样落盘，这类行有真实内容但没有日期，
  // 不进新鲜度统计、也不该被悄悄删掉。--fix-dates 只把日期字段补成今天。
  if (args.flags['fix-dates']) {
    if (text || args.options.approve || args.flags['stale-ok']) {
      throw userError('--fix-dates 单独使用：只修补模板占位日期，不带偏好正文、不与 --approve / --stale-ok 同用');
    }
    if (!exists(GLOBAL_HOME)) throw userError(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
    const { fixed, changed } = repairUnfilledDates();
    if (!fixed) {
      ok('全局偏好层无未替换的日期占位（无需修补）');
      return;
    }
    ok(`已修补 ${fixed} 行模板占位日期（内容原样保留，只换日期字段）`);
    for (const line of changed) info(`  ${line}`);
    info('日期取今天：KOM_HOME 在云盘时 mtime 会被同步改动，不如「今天」可信；想改回原日期请直接编辑该行');
    return;
  }
  if (args.flags['stale-ok']) {
    if (text || args.options.approve) throw userError('--stale-ok 单独使用：消音不落偏好条目；要记偏好请去掉 --stale-ok');
    if (!exists(GLOBAL_HOME)) throw userError(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
    lockForCommand(GLOBAL_HOME, 'pref --stale-ok');
    writeText(path.join(GLOBAL_HOME, STALE_DISMISS_FILE), JSON.stringify({ ts: Date.now(), cmd: 'pref --stale-ok' }));
    ok(`全局偏好层停滞提醒已消音 ${STALE_DISMISS_DAYS} 天（写入新 pref 自然恢复提醒周期）`);
    return;
  }
  if (args.flags.approvals) {
    if (text || args.options.approve || args.options.confirm !== undefined || args.flags['stale-ok']) {
      throw userError('--approvals 单独使用：只列已批准记录，不带偏好正文或其他动作');
    }
    listApprovals();
    return;
  }
  if (args.options.confirm !== undefined && !args.options.approve) {
    throw userError('--confirm 仅配合 --approve <编号> 使用：确认原话是已批准记录的审计依据');
  }
  if (args.options.approve) {
    if (text) throw userError('--approve 不能同时带偏好正文');
    await approvePref(String(args.options.approve), args.options.confirm ?? null);
    return;
  }
  if (!text) throw userError('用法：kom pref "<结论>" [--sec <节名>] [--src <出处>] [--style|--tool]\n'
    + '  只放跨项目稳定的内容：偏好/习惯/工具约定；项目专属走项目层（conventions / log）\n'
    + '  批准：kom pref --approve <编号>（交互终端）；或带用户确认原话：kom pref --approve <编号> --confirm "<原话>"\n'
    + '  查看已批准记录：kom pref --approvals');
  queuePref(text, args);
}

// 全局层新鲜度按内容日期（条目行 `- YYYY-MM-DD ·`）取最大值，不用 mtime——
// KOM_HOME 常在云盘，同步会碰 mtime 不碰内容（MEMVER 改内容哈希同理）；无条目的模板态文件不参与

// 未替换的日期占位（模板 `- <日期> ·` / `- {{DATE}} ·`）：这类行**带真实内容**
// （如「沟通语言：中文」），所以 isPlaceholderLine 的 stripTags 判据认不出；但它没有 ISO 日期，
// 按内容日期看待会让停滞铃永远拿不到基线。单点判据放这里，prefs / recall / doctor 共用。
export const UNFILLED_DATE_RE = /^-\s*(?:<[^>]*>|\{\{[^}]*\}\})\s*·/;

// 全局内容层逐行扫描。三件事必须同时给出，否则输出分不清坏法：
// entries=0 且 placeholder=0 → 模板态（新装机，正常）；entries=0 且 placeholder>0 → 占位没替换（坏）。
export function scanGlobalEntries() {
  const out = { entries: 0, placeholder: 0, files: 0, newest: null, unfilled: [] };
  for (const f of GLOBAL_CONTENT_FILES) {
    const md = readText(path.join(GLOBAL_HOME, f));
    if (!md) continue;
    let hit = 0;
    md.split(/\r?\n/).forEach((line, i) => {
      if (UNFILLED_DATE_RE.test(line)) {
        out.placeholder++;
        out.unfilled.push({ f, line: i + 1, text: line.trim() });
        return;
      }
      const m = /^- (\d{4}-\d{2}-\d{2}) ·/.exec(line);
      if (!m) return;
      out.entries++;
      hit++;
      if (!out.newest || m[1] > out.newest.date) out.newest = { date: m[1], f };
    });
    if (hit) out.files++;
  }
  return out;
}

// 兼容入口：只要最新条目。无真条目时返回 null——调用方要看「为什么是 null」必须走 scanGlobalEntries()，
// 单看这个返回值区分不了「没写过」与「日期是占位」。
export function globalFreshness() {
  return scanGlobalEntries().newest;
}

// 存量坏行修补：把未替换的日期占位补成真实日期（内容原样保留，只换日期字段）。
// 日期取今天而非文件 mtime——KOM_HOME 常在云盘，同步会碰 mtime 不碰内容，mtime 比「今天」更不可信。
// 每条改动都打印，用户想改回原日期可手改；只动日期字段，不删行、不动分区。
export function repairUnfilledDates() {
  const scan = scanGlobalEntries();
  const changed = [];
  if (!scan.placeholder) return { fixed: 0, changed };
  lockForCommand(GLOBAL_HOME, 'pref --fix-dates');
  const today = todayStr();
  for (const f of GLOBAL_CONTENT_FILES) {
    const p = path.join(GLOBAL_HOME, f);
    const raw = readForRewrite(p);
    if (!raw || !raw.split(/\r?\n/).some(l => UNFILLED_DATE_RE.test(l))) continue;
    const eol = eolOf(raw);
    const lines = raw.split(/\r?\n/);
    lines.forEach((l, i) => {
      if (!UNFILLED_DATE_RE.test(l)) return;
      changed.push(`${f}:${i + 1} 日期补为 ${today}：${l.trim()}`);
      // 只替换行首的占位段，` · ` 之后的正文与出处原样保留
      lines[i] = l.replace(/^-\s*(?:<[^>]*>|\{\{[^}]*\}\})\s*·/, `- ${today} ·`);
    });
    writeText(p, lines.join(eol));
  }
  return { fixed: changed.length, changed };
}
