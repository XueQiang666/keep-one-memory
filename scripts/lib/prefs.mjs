// prefs.mjs — 全局偏好层：pref 写入与停滞判读
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

import { CWD, DAY_MS, GLOBAL_HOME, HOUR_MS, eolOf, exists, info, ok, oneline, readForRewrite, readText, todayStr, userError, warn, writeText } from './base.mjs';
import { holdsLock, lockForCommand } from './lock.mjs';
import { findProject } from './project.mjs';
import { writeDismissTimestamp } from './state.mjs';
import { STALE_DISMISS_DAYS, STALE_DISMISS_FILE } from './stale.mjs';
import { redactSecrets, scanSecretSegments, secretRedactedMessage, secretRejectMessage } from './defense.mjs';

// ---------- pref（全局层沉淀）----------

// 参与新鲜度与停滞提醒的全局内容文件（projects.md 是机械登记册，不算内容）
export const GLOBAL_CONTENT_FILES = ['profile.md', 'coding-style.md', 'toolchain.md'];
// 偏好数周才变一次：14 天没进新条目就轻提醒一次，写入即自灭，不做常驻噪音
export const PREF_STALE_DAYS = 14;

// --style → coding-style.md，--tool → toolchain.md，缺省 profile.md；两者互斥
function prefTarget(args) {
  if (args.flags.style && args.flags.tool) throw userError('--style 与 --tool 互斥：一次只落一份文件');
  if (args.flags.style) return 'coding-style.md';
  if (args.flags.tool) return 'toolchain.md';
  return 'profile.md';
}

// 从条目行提取结论本体（去日期前缀与「· 出处：…」尾注）：同文查重的比对键
function prefClaimOf(line) {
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

function pendingPrefQueue() {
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
  return `${PENDING_PREF_PREFIX} ${rows.length} 条：${shown}${more} → 向用户复述并取得确认后：kom pref --approve <编号> --confirm "<用户确认原话>"`;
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

// ---------- 代批门槛（只卡 --confirm 这条路）----------

const CONFIRM_CLAIM_MAX = 200;
// 可执行片段的三种形态。诚实的偏好几乎不会是这些，而注入载荷几乎必然是——
// 对话确认通道挡不住「代理谎报用户同意」，至少挡住最坏的那类正文。
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/i;
const PIPE_SHELL_RE = /\|\s*(?:ba|z|da|k|c|tc|qi)?sh\b/i;
const CMD_HEAD_RE = /^(?:npm|npx|pnpm|yarn|node|deno|bun|git|curl|wget|ssh|scp|sudo|sh|bash|zsh|powershell|pwsh|cmd|invoke-webrequest|iwr|iex|python3?|pip3?|rm|rmdir|del|chmod|chown|kill|pkill|taskkill|net|setx|export|open|start)\b/i;
const SCRIPT_PATH_RE = /\.(?:mjs|cjs|js|sh|ps1|exe|cmd|bat)\b/i;
function executableSnippet(claim) {
  if (URL_RE.test(claim)) return ' URL';
  if (PIPE_SHELL_RE.test(claim)) return '管道执行（如 | sh）';
  for (const m of claim.matchAll(/`([^`]+)`/g)) {
    const body = m[1].trim();
    if (!body) continue;
    // 反引号里是「命令」才拦：以已知命令开头，或带 shell 连接符 / 脚本路径；
    // `isXxx`、`feat(scope): 说明` 这类命名与格式约定不是命令，照常代批
    if (CMD_HEAD_RE.test(body) || /[|;&]|>>/.test(body) || SCRIPT_PATH_RE.test(body)) return `命令片段 \`${body}\``;
  }
  return '';
}
function assertConfirmAllowed(claim) {
  const text = String(claim);
  const chars = [...text].length;
  if (chars > CONFIRM_CLAIM_MAX) {
    throw userError(`代批门槛：正文 ${chars} 字，超过 ${CONFIRM_CLAIM_MAX} 字上限——偏好一行说清；`
      + '确需保留长文，请本人在交互终端执行 kom pref --approve（口令路径不受此限）');
  }
  const hit = executableSnippet(text);
  if (hit) {
    throw userError(`代批门槛：正文含${hit}——可执行内容不进对话确认通道，只能本人在交互终端口令批准`);
  }
}

// ---------- 批准回执查询 ----------

// 一个编号的全部批准回执（全局根文件 + 迁移前的旧位置），按「文件 + 哈希」去重。
function approvalReceiptsOf(id) {
  const seen = new Set();
  const out = [];
  for (const f of [PREF_APPROVALS_FILE(), PREF_APPROVALS_LEGACY()]) {
    if (!exists(f)) continue;
    for (const r of readApprovalRecords(f)) {
      if (r.id !== id) continue;
      const key = `${r.file}|${r.hash}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
    }
  }
  return out;
}

// 队列里找不到编号有两种情况，出路完全不同：批准过（可撤销）还是编号写错（去核对）。
function approveMissMessage(id) {
  const done = approvalReceiptsOf(id);
  if (!done.length) return `待审队列不存在编号 ${id}（kom pref --approvals 可核对已批准编号）`;
  const how = done[0].method === 'chat-confirm' ? '对话确认' : done[0].method === 'terminal' ? '终端口令' : '方式未记录';
  return `编号 ${id} 已于 ${done[0].approvedAt || '（时间未知）'} 批准过（${how}），无需重复；`
    + `要撤回请本人在交互终端执行 kom pref --revoke ${id}`;
}

// ---------- 撤销 ----------

// 撤销回执只增不删：可见行据此不再提示已撤销的代批，重复撤销也有据可查。
const PREF_REVOCATIONS_FILE = () => path.join(GLOBAL_HOME, 'pref-revocations.jsonl');

// 条目写进全局文件时不带编号，批准回执里存了整行哈希——撤销就按哈希在目标文件里定位那一行。
// 只允许交互终端：撤销同样是对全局层的写入，不给代理代撤的通道。
function revokePref(id) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw userError('偏好撤销必须在交互终端执行；agent 或非交互环境不得代撤——不认可某条代批时，请用户本人在终端运行');
  }
  if (!exists(GLOBAL_HOME)) throw userError(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
  if (!/^[a-f0-9]{12}$/.test(id)) throw userError('待审编号必须是 12 位小写十六进制');
  lockForCommand(GLOBAL_HOME, 'pref revoke');
  ensurePrefApprovalsMigrated();
  const revocations = readRecords(PREF_REVOCATIONS_FILE()).filter(v => v && v.file && v.hash);
  const receipts = approvalReceiptsOf(id);
  const live = receipts.filter(r => !revocations.some(v => v.file === r.file && v.hash === r.hash));
  if (!receipts.length) {
    throw userError(`没有编号 ${id} 的批准回执：旧版本批准的条目不带编号，无法按编号定位——`
      + '请直接编辑对应的全局偏好文件（kom pref --approvals 可核对已有编号）');
  }
  if (!live.length) throw userError(`编号 ${id} 的偏好已撤销，无需重复`);
  const removed = [];
  const kept = [];
  for (const r of live) {
    const p = path.join(GLOBAL_HOME, r.file);
    const raw = readForRewrite(p);
    const lines = raw == null ? [] : raw.split(/\r?\n/);
    const idx = lines.findIndex(l => prefHash(l) === r.hash);
    if (idx === -1) { kept.push(r); continue; }
    const [line] = lines.splice(idx, 1);
    // 条目原本独占一段时，把它留下的空行收掉，避免节尾越撤越空
    if (lines[idx] === '' && (idx === 0 || lines[idx - 1].trim() === '' || lines[idx - 1].startsWith('## '))) lines.splice(idx, 1);
    writeText(p, lines.join(eolOf(raw)));
    removed.push({ r, line });
  }
  if (!removed.length) {
    throw userError(`编号 ${id} 对应的条目已不在文件里（被手工改动或移除），未做任何改动；`
      + `原文见 kom pref --approvals`);
  }
  writeRecords(PREF_REVOCATIONS_FILE(), [...revocations, ...removed.map(({ r }) => ({
    id, file: r.file, hash: r.hash, host: hostId(), revokedAt: new Date().toISOString(),
    sourceProject: r.sourceProject || '-', method: r.method || null,
  }))]);
  for (const { r, line } of removed) ok(`已撤销：${r.file} 删除一行 → ${line}`);
  for (const r of kept) warn(`${r.file} 里找不到与批准回执一致的条目（已被手工改动或移除），未动`);
}

// ---------- 过目确认（--ack）----------

// 过目回执只增不删：可见行据此不再提示已确认的代批；放全局根文件，随全局层同步。
const PREF_ACKS_FILE = () => path.join(GLOBAL_HOME, 'pref-acks.jsonl');

function readAckRecords() {
  return readRecords(PREF_ACKS_FILE()).filter(r => r && typeof r.file === 'string' && r.file && typeof r.hash === 'string' && r.hash);
}

const ackKey = (r) => `${r.id || ''}|${r.file}|${r.hash}`;

// 用户在对话里过目认可某条代批后记一次：代批可见行不再每场重复提醒这一条。
// 与撤销不同，对话里可用（代理原样转达后按用户认可执行），不要求交互终端。
function ackPref(id) {
  if (!/^[a-f0-9]{12}$/.test(id)) throw userError('待审编号必须是 12 位小写十六进制');
  if (!exists(GLOBAL_HOME)) throw userError(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
  const receipts = approvalReceiptsOf(id);
  if (!receipts.length) {
    throw userError(`没有编号 ${id} 的批准回执：kom pref --approvals 可核对已批准编号`);
  }
  const revocations = readRecords(PREF_REVOCATIONS_FILE()).filter(v => v && v.file && v.hash);
  const live = receipts.filter(r => !revocations.some(v => v.file === r.file && v.hash === r.hash));
  if (!live.length) throw userError(`编号 ${id} 的偏好已撤销，无需确认`);
  lockForCommand(GLOBAL_HOME, 'pref ack');
  const acks = readAckRecords();
  const seen = new Set(acks.map(ackKey));
  const fresh = live.filter(r => !seen.has(ackKey(r)));
  if (!fresh.length) throw userError(`编号 ${id} 已确认过目，无需重复`);
  writeRecords(PREF_ACKS_FILE(), [...acks, ...fresh.map(r => ({
    id, file: r.file, hash: r.hash, host: hostId(), ackedAt: new Date().toISOString(),
  }))]);
  ok(`已确认过目：${id}（开场不再提示这条代批）`);
}

// ---------- 对话确认代批的可见行 ----------

// 通道放宽的是「谁能批准」，代价是代理可能把一句含糊的回应当成同意，或被注入后谎报同意。
// 谎报挡不住，就让每场开场都看得见：近 N 天且未过目确认的代批在 recall / status 各提示一次，由代理原样转给用户。
const CHAT_APPROVAL_VISIBLE_DAYS = 7;
export const PENDING_PREF_PREFIX = '待审全局偏好';
export const CHAT_APPROVAL_TAG = '天对话确认代批';

// 回执对应的条目正文：新回执自带，旧回执按哈希回查目标文件。
// 返回 null = 条目已不在文件里（撤销或手工删过）。
function receiptClaim(r) {
  const line = (readText(path.join(GLOBAL_HOME, r.file)) || '').split(/\r?\n/).find(l => prefHash(l) === r.hash);
  if (!line) return null;
  if (typeof r.claim === 'string' && r.claim.trim()) return r.claim.trim();
  return prefClaimOf(line) ?? line.replace(/^- \d{4}-\d{2}-\d{2} · /, '').trim();
}

function recentChatApprovals(now = Date.now()) {
  if (!exists(GLOBAL_HOME)) return [];
  const cutoff = now - CHAT_APPROVAL_VISIBLE_DAYS * DAY_MS;
  const revocations = readRecords(PREF_REVOCATIONS_FILE()).filter(v => v && v.file && v.hash);
  const acked = new Set(readAckRecords().map(ackKey));
  const out = [];
  for (const f of [PREF_APPROVALS_FILE(), PREF_APPROVALS_LEGACY()]) {
    if (!exists(f)) continue;
    for (const r of readApprovalRecords(f)) {
      const ts = Date.parse(r.approvedAt);
      if (r.method !== 'chat-confirm' || !Number.isFinite(ts) || ts < cutoff) continue;
      if (revocations.some(v => v.file === r.file && v.hash === r.hash)) continue;
      if (acked.has(ackKey(r))) continue;
      if (out.some(x => x.file === r.file && x.hash === r.hash)) continue;
      const claim = receiptClaim(r);
      if (claim === null) continue;
      out.push({ ...r, claim });
    }
  }
  return out.sort((a, b) => Date.parse(b.approvedAt) - Date.parse(a.approvedAt));
}

export function chatApprovalMessage(now = Date.now()) {
  const rows = recentChatApprovals(now);
  if (!rows.length) return null;
  const first = (text) => {
    const line = String(text).split(/[\r\n]/)[0].trim();
    return line.length > 60 ? `${line.slice(0, 60)}…` : line;
  };
  const ago = (iso) => {
    const hours = Math.max(1, Math.round((now - Date.parse(iso)) / HOUR_MS));
    return hours < 24 ? `${hours} 小时前` : `${Math.round(hours / 24)} 天前`;
  };
  const shown = rows.slice(0, 3)
    .map(r => `${r.id}「${first(r.claim)}」（${ago(r.approvedAt)}${r.sourceProject && r.sourceProject !== '-' ? ` · ${path.basename(r.sourceProject)}` : ''}）`)
    .join('；');
  const more = rows.length > 3 ? `；…其余 ${rows.length - 3} 条见 kom pref --approvals` : '';
  return `近 ${CHAT_APPROVAL_VISIBLE_DAYS} 天${CHAT_APPROVAL_TAG} ${rows.length} 条（原样转给用户过目；不认可的由用户本人在终端执行 kom pref --revoke <编号>）：${shown}${more}`;
}

// 待审条目兜底扫描（审批写入正式偏好前）：命中疑似密钥一律拒写、不自动脱敏；
// 文案只给片段名/行号/模式名，绝不拼接待审原文。
function rejectDirtyPending(record) {
  const hits = scanSecretSegments([
    { name: '待审正文', text: String(record?.claim || '') },
    { name: '待审条目', text: String(record?.entry || '') },
  ]);
  if (!hits.length) return;
  const first = hits[0];
  const more = hits.length > 1 ? `等 ${hits.length} 处` : '';
  throw userError(`检测到疑似敏感凭据（${first.seg}，第 ${first.line} 行命中「${first.rule}」${more}），已拒绝写入正式偏好；请先人工清理待审条目后再批准`);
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
  if (!pending) throw userError(approveMissMessage(id));
  rejectDirtyPending(pending);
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
  rejectDirtyPending(current);
  // 代批门槛只卡 --confirm 这条路：终端口令是人看过全文后亲手输入的，不设限
  if (hasConfirm) assertConfirmAllowed(current.claim);
  appendPrefEntry(current.file, entry, current.sec);
  const receipt = {
    id, file: current.file, hash: prefHash(entry), host: hostId(),
    approvedAt: new Date().toISOString(), sourceProject: current.sourceProject,
    method: hasConfirm ? 'chat-confirm' : 'terminal',
    // 正文入回执：可见行与撤销提示要用；没有它就只能按哈希回查目标文件
    claim: current.claim,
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
  const acked = new Set(readAckRecords().map(ackKey));
  for (const r of rows) {
    const method = r.method === 'chat-confirm' ? '对话确认' : r.method === 'terminal' ? '终端口令' : '未记录方式';
    const quote = typeof r.confirmQuote === 'string' && r.confirmQuote.trim() ? r.confirmQuote.trim() : '（无）';
    const ackedMark = acked.has(ackKey(r)) ? ' · 已过目' : '';
    info(`${r.approvedAt || '时间未知'} · ${method} · ${r.file} · 来源项目 ${r.sourceProject || '-'} · 编号 ${r.id || '-'}${ackedMark} · 确认原话：${quote}`);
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
    if (text || args.options.approve || args.options.ack !== undefined || args.flags['stale-ok']) {
      throw userError('--fix-dates 单独使用：只修补模板占位日期，不带偏好正文、不与 --ack / --approve / --stale-ok 同用');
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
    if (text || args.options.approve || args.options.ack !== undefined) throw userError('--stale-ok 单独使用：消音不落偏好条目；要记偏好请去掉 --stale-ok');
    if (!exists(GLOBAL_HOME)) throw userError(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
    lockForCommand(GLOBAL_HOME, 'pref --stale-ok');
    writeDismissTimestamp(path.join(GLOBAL_HOME, STALE_DISMISS_FILE), 'pref --stale-ok');
    ok(`全局偏好层停滞提醒已消音 ${STALE_DISMISS_DAYS} 天（写入新 pref 自然恢复提醒周期）`);
    return;
  }
  if (args.options.revoke !== undefined) {
    if (text || args.options.approve || args.options.confirm !== undefined || args.options.ack !== undefined || args.flags.approvals
      || args.flags['stale-ok'] || args.flags.style || args.flags.tool || args.options.sec || args.options.src) {
      throw userError('--revoke 单独使用：kom pref --revoke <编号>，不带偏好正文或其他动作');
    }
    revokePref(String(args.options.revoke));
    return;
  }
  if (args.flags.approvals) {
    if (text || args.options.approve || args.options.confirm !== undefined || args.options.revoke !== undefined || args.options.ack !== undefined || args.flags['stale-ok']) {
      throw userError('--approvals 单独使用：只列已批准记录，不带偏好正文或其他动作');
    }
    listApprovals();
    return;
  }
  if (args.options.ack !== undefined) {
    if (text || args.options.approve || args.options.confirm !== undefined || args.options.revoke !== undefined || args.flags.approvals
      || args.flags['stale-ok'] || args.flags.style || args.flags.tool || args.options.sec || args.options.src) {
      throw userError('--ack 单独使用：kom pref --ack <编号>，不带偏好正文或其他动作');
    }
    ackPref(String(args.options.ack));
    return;
  }
  if (args.options.confirm !== undefined && !args.options.approve) {
    throw userError('--confirm 仅配合 --approve <编号> 使用：确认原话是已批准记录的审计依据');
  }
  if (args.options.approve) {
    if (text) throw userError('--approve 不能同时带偏好正文');
    if (args.flags.redact) {
      throw userError('--approve 与 --redact 不能同用：审批路径不做自动脱敏，命中疑似密钥的待审条目一律拒写；请先人工清理待审文本后再批准');
    }
    await approvePref(String(args.options.approve), args.options.confirm ?? null);
    return;
  }
  if (!text) throw userError('用法：kom pref "<结论>" [--sec <节名>] [--src <出处>] [--style|--tool] [--redact]\n'
    + '  只放跨项目稳定的内容：偏好/习惯/工具约定；项目专属走项目层（conventions / log）\n'
    + '  批准：kom pref --approve <编号>（交互终端）；或带用户确认原话：kom pref --approve <编号> --confirm "<原话>"\n'
    + '  过目确认：kom pref --ack <编号>（用户认可后执行，之后不再提示这条代批）\n'
    + '  撤销：kom pref --revoke <编号>（仅交互终端）\n'
    + '  查看已批准记录：kom pref --approvals\n'
    + '  --redact：命中已知密钥格式时脱敏后再写（默认整笔拒写；审批路径不做自动脱敏）');
  // 写侧密钥扫描（进待审队列前）：命中默认整笔拒写，--redact 显式脱敏后再写入待审队列
  let redactInfo = null;
  {
    const hits = scanSecretSegments([{ name: '正文', text }]);
    if (hits.length) {
      if (!args.flags.redact) throw userError(secretRejectMessage(hits));
      const r = redactSecrets(text);
      text = r.text;
      redactInfo = secretRedactedMessage(r.count, r.labels);
    }
  }
  queuePref(text, args);
  if (redactInfo) info(redactInfo);
}

// 全局层新鲜度按内容日期（条目行 `- YYYY-MM-DD ·`）取最大值，不用 mtime——
// KOM_HOME 常在云盘，同步会碰 mtime 不碰内容（MEMVER 改内容哈希同理）；无条目的模板态文件不参与

// 未替换的日期占位（模板 `- <日期> ·` / `- {{DATE}} ·`）：这类行**带真实内容**
// （如「沟通语言：中文」），所以 isPlaceholderLine 的 stripTags 判据认不出；但它没有 ISO 日期，
// 按内容日期看待会让停滞铃永远拿不到基线。单点判据放这里，prefs / recall / doctor 共用。
const UNFILLED_DATE_RE = /^-\s*(?:<[^>]*>|\{\{[^}]*\}\})\s*·/;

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
function repairUnfilledDates() {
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
