// lock.mjs — 跨进程写锁：把「读-改-写」窗口串行化，补 CAS 的 check-then-act 竞态。
// 锁文件放系统临时目录（不进 git、不随云盘同步），按记忆层绝对路径哈希分区；
// 本机进程互相可见，跨机器仍由 MEMVER / 同步冲突人工合并兜底。
// 零依赖，Node 18+。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';

import { envError, pidAlive, readText } from './base.mjs';

// 保留超时阈值供诊断／回归使用；活进程不因年龄失去所有权（PID 复用时保守拒写）。
export const LOCK_STALE_MS = 120 * 1000;
const userKey = createHash('sha256').update([
  os.hostname(), os.userInfo().username, os.homedir(), String(process.getuid?.() ?? ''),
].join('\0')).digest('hex').slice(0, 12);
const LOCK_DIR = path.join(os.tmpdir(), `kom-locks-${userKey}`);
const active = new Set();
let hooked = false;

// 锁文件路径：记忆层/全局层绝对路径 → 稳定短哈希（Windows 大小写不敏感）
export function lockFileFor(keyPath) {
  let abs = path.resolve(keyPath);
  if (process.platform === 'win32') abs = abs.toLowerCase();
  const id = createHash('md5').update(abs).digest('hex').slice(0, 12);
  return path.join(LOCK_DIR, `kom-${id}.lock`);
}

function ensureLockDir() {
  fs.mkdirSync(LOCK_DIR, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32' && typeof process.getuid === 'function') {
    const stat = fs.statSync(LOCK_DIR);
    if (stat.uid !== process.getuid()) {
      const err = new Error(`锁目录属主不匹配：${LOCK_DIR}`);
      err.code = 'EPERM';
      throw err;
    }
  }
}

function processStartMs(pid) {
  if (pid === process.pid) return Date.now() - process.uptime() * 1000;
  let result = null;
  try {
    if (process.platform === 'linux') {
      const raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const fields = raw.slice(raw.lastIndexOf(')') + 2).trim().split(/\s+/);
      const ticks = Number(fields[19]);
      const hz = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).trim()) || 100;
      const boot = Number(fs.readFileSync('/proc/stat', 'utf8').match(/^btime (\d+)/m)?.[1]);
      if (Number.isFinite(ticks) && Number.isFinite(boot)) result = boot * 1000 + ticks * 1000 / hz;
    } else if (process.platform === 'win32') {
      const raw = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToFileTimeUtc()`],
      { encoding: 'utf8', timeout: 3000 }).trim();
      const fileTime = Number(raw);
      if (Number.isFinite(fileTime)) result = fileTime / 10000 - 11644473600000;
    } else {
      const raw = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000 }).trim();
      const ms = new Date(raw).getTime();
      if (Number.isFinite(ms)) result = ms;
    }
  } catch { /* 取不到进程启动时间时保守不接管活 PID */ }
  return result;
}

function holderOf(file) {
  const raw = readText(file);
  let info = null;
  try { const w = JSON.parse(raw || ''); if (w && typeof w === 'object') info = w; } catch { /* 空档/坏档 */ }
  let mtime = 0;
  try { mtime = fs.statSync(file).mtimeMs; } catch { /* 已被别人清掉 */ }
  return { file, info, mtime };
}

function isStale(h) {
  const info = h.info || {};
  if (info.host && info.host !== os.hostname()) return true;
  const ts = typeof info.ts === 'number' ? info.ts : h.mtime;
  const pid = typeof info.pid === 'number' ? info.pid : null;
  const age = Date.now() - ts;
  // 无 pid：刚 open 还没写入的窗口视为持锁中（2 秒后仍无内容才算坏档）
  if (!pid) return age > 2000;
  if (!pidAlive(pid)) return true;
  // 新锁先按年龄快速判活，避免 Windows 高频竞争为每次等待启动 PowerShell；
  // 超过窗口仍核对进程起点，PID 复用不会因短缓存被永久放行。
  if (age <= 2000) return false;
  const startedAt = typeof info.startedAt === 'number' ? info.startedAt : null;
  const actualStart = startedAt == null ? null : processStartMs(pid);
  return actualStart != null && Math.abs(actualStart - startedAt) > 5000;
}

function ensureExitHook() {
  if (hooked) return;
  hooked = true;
  // fail() 走 process.exit 不执行 finally：退出钩子兜底释放，避免留下假锁
  process.on('exit', () => {
    for (const h of [...active]) { try { h.release(); } catch { /* ignore */ } }
  });
}

// 门闩删除失败的可容忍错误码：ENOENT＝已被别人清掉（等价成功）；EPERM/EACCES/EBUSY/
// ENOTEMPTY＝Windows 杀软/索引器/占用。其余错误照抛，不拿「容错」掩盖真实故障。
export function isTolerableGateError(code) {
  return ['ENOENT', 'EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'].includes(code);
}

// 创建、接管和释放都经过同一短临界区，防止复核后 unlink 删除了新锁。
// 强杀残留门闩在超过 LOCK_STALE_MS 且锁文件不存在或已 stale 时自动接管。
// 导出供自测在 action 内构造「门闩删不掉」场景（ENOTEMPTY）。
export function withGate(file, action) {
  const gate = `${file}.gate`;
  try { fs.mkdirSync(gate, { mode: 0o700 }); }
  catch (e) { return { ok: false, error: e }; }
  try { return action(); }
  finally {
    try { fs.rmdirSync(gate); }
    catch (e) {
      // 杀软/索引器短暂占住目录会让门闩删不掉；旧实现裸抛会把「释放失败」伪装成命令失败。
      // 门闩残留不影响正确性：下次抢锁 mkdir 得到 EEXIST → 保守拒写并提示人工清理（见 lockBusyText）。
      if (!isTolerableGateError(e.code)) throw e;
      // 走 stderr：本原语被 bench 等 --json 命令间接使用，stdout 必须保持可解析。
      process.stderr.write(`! 锁门闩残留（${e.code}）：${gate}；确认无 kom 写进程后可人工移除\n`);
    }
  }
}

function makeHandle(file, token) {
  ensureExitHook();
  const h = {
    released: false,
    file,
    token,
    // R7-02：释放失败必须显式报账（返回 { ok:false } + stderr 警告），不再静默 return。
    // 失败时句柄保留在 active 且不置 released——一次性 CLI 靠退出钩子重试，长驻进程
    // （kom console）靠 tryAcquireLock 的僵尸自愈复用句柄，不再被自己的活 PID 挡死。
    release() {
      if (h.released) return { ok: true };
      let lastError = null;
      for (let attempt = 0; attempt < 100; attempt++) {
        let result = null;
        try {
          result = withGate(file, () => {
            if (holderOf(file).info?.token === token) fs.rmSync(file, { force: true });
            h.released = true;
            active.delete(h);
            return { ok: true };
          });
        } catch (e) {
          result = { ok: false, error: e }; // 非容忍错误也不从 finally 里抛出（不掩盖主流程结果）
        }
        if (result.ok) return result;
        lastError = result.error || null;
        if (lastError?.code !== 'EEXIST') break;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
      }
      if (!h.released) {
        const code = lastError?.code || 'EEXIST';
        process.stderr.write(`! 锁释放失败（${code}）：${file}\n`
          + `  本进程句柄保留，下次抢锁自动复用（R7-02 自愈）；确认无他进程写入后可人工清理 ${file}.gate\n`);
        return { ok: false, error: lastError || new Error(`锁门闩持续不可进入：${file}.gate`) };
      }
      return { ok: true };
    },
  };
  active.add(h);
  return h;
}

function takeStaleGate(file) {
  const gate = `${file}.gate`;
  const sentinel = `.takeover-${process.pid}-${randomUUID()}`;
  let pinned = false;
  let before = null;
  let sameIdentity = true;
  try {
    // 先取旧门闩身份与时间；写入 sentinel 会刷新目录 mtime，不能钉完再判年龄。
    before = fs.lstatSync(gate);
    if (Date.now() - before.mtimeMs <= LOCK_STALE_MS) return false;
    const currentHolder = holderOf(file);
    if (currentHolder.mtime && !isStale(currentHolder)) return false;
    const fd = fs.openSync(path.join(gate, sentinel), 'wx', 0o600);
    fs.closeSync(fd);
    pinned = true;
    const after = fs.lstatSync(gate);
    sameIdentity = after.dev === before.dev && after.ino === before.ino;
  } catch (e) {
    if (isTolerableGateError(e.code)) return false;
    throw e;
  }
  let moved = false;
  try {
    if (!sameIdentity || Date.now() - before.mtimeMs <= LOCK_STALE_MS) return false;
    const holder = holderOf(file);
    if (holder.mtime && !isStale(holder)) return false;
    const quarantine = `${gate}.stale-${process.pid}-${randomUUID()}`;
    fs.renameSync(gate, quarantine);
    moved = true;
    // sentinel 证明被移走的是我们钉住的旧门闩；即使路径被替换，也不会误删新门闩。
    if (!fs.existsSync(path.join(quarantine, sentinel))) {
      try { if (!fs.existsSync(gate)) fs.renameSync(quarantine, gate); } catch { /* 保守拒写 */ }
      moved = false;
      return false;
    }
    try { fs.rmSync(quarantine, { recursive: true, force: true }); }
    catch (e) {
      if (!isTolerableGateError(e.code)) throw e;
      process.stderr.write(`! 陈旧门闩已移出但清理失败：${quarantine}\n`);
    }
    return true;
  } catch (e) {
    if (isTolerableGateError(e.code)) return false;
    throw e;
  } finally {
    if (pinned && !moved) {
      try { fs.rmSync(path.join(gate, sentinel), { force: true }); } catch { /* 保守拒写 */ }
    }
  }
}

// 非阻塞抢锁：{ ok:true, handle } / { ok:false, holder } / { ok:false, error }
export function tryAcquireLock(keyPath, cmd) {
  const file = lockFileFor(keyPath);
  try { ensureLockDir(); }
  catch (e) { return { ok: false, error: e }; }
  // R7-02 自愈：本进程上次 release 静默失败留下的僵尸锁——锁文件仍挂着自己的 token、
  // 句柄仍在 active。直接复用该句柄（调用方 finally 再 release 一次即可），不再被
  // 自己的活 PID 挡到重启；门闩若被孤儿挡住先清自己的路——锁文件持有人是本进程活
  // PID，此刻持续存在的门闩不可能属于还能成功的并发抢锁者，强删只影响其 finally
  // 的 ENOENT 容错路径。
  const zombie = [...active].find(h => h.file === file && !h.released);
  if (zombie && holderOf(file).info?.token === zombie.token) {
    try { fs.rmSync(`${file}.gate`, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
    return { ok: true, handle: zombie };
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = withGate(file, () => {
      const holder = holderOf(file);
      if (holder.mtime) {
        if (!isStale(holder)) return { ok: false, holder };
        try { fs.unlinkSync(file); }
        catch (e) { return { ok: false, error: e }; }
      }
      let created = false;
      try {
        const token = randomUUID();
        const fd = fs.openSync(file, 'wx', 0o600);
        created = true;
        try {
          fs.writeFileSync(fd, JSON.stringify({ token, pid: process.pid, ts: Date.now(), cmd,
            host: os.hostname(), startedAt: Date.now() - process.uptime() * 1000 }), 'utf8');
        } finally { fs.closeSync(fd); }
        return { ok: true, handle: makeHandle(file, token) };
      } catch (e) {
        if (created) { try { fs.rmSync(file, { force: true }); } catch { /* 保守拒写 */ } }
        return { ok: false, error: e };
      }
    });
    if (result.error?.code === 'EEXIST') {
      if (attempt < 2 && takeStaleGate(file)) continue;
      return { ok: false, holder: { ...holderOf(file), gate: `${file}.gate` } };
    }
    return result;
  }
}

// 当前进程是否已持有某把锁：供可重入调用方跳过二次抢锁（同进程二次 open 'wx' 会 EEXIST 自杀）
export function holdsLock(keyPath) {
  const file = lockFileFor(keyPath);
  for (const h of active) {
    if (h.file === file && !h.released && holderOf(file).info?.token === h.token) return true;
  }
  return false;
}

export function lockBusyText(holder) {
  const info = (holder && holder.info) || {};
  const ts = typeof info.ts === 'number' ? info.ts : (holder && holder.mtime) || Date.now();
  const age = Math.max(0, Math.round((Date.now() - ts) / 1000));
  const who = info.pid ? `PID ${info.pid}` : '另一进程';
  return `另一 kom 进程正在写记忆层（${who}${info.cmd ? ` · ${info.cmd}` : ''} · ${age} 秒前）：稍后重试；锁文件 ${holder.file}`
    + (holder.gate ? `\n  锁门闩忙：${holder.gate}；若持续存在，先确认本层无 kom 写进程，再人工移除此门闩目录` : '');
}

// 写命令入口：抢不到锁抛 env 级错误（入口收口后退出 1）；抢到后由退出钩子释放
export function lockForCommand(keyPath, cmd) {
  const got = tryAcquireLock(keyPath, cmd);
  if (got.ok) return got.handle;
  if (got.error) {
    throw envError(`并发锁创建失败（${got.error.code || got.error.message}）：${lockFileFor(keyPath)}\n`
      + '  锁目录不可写时不放行写入（避免并发覆盖；检查系统临时目录权限）');
  }
  throw envError(lockBusyText(got.holder));
}

// 附赠信号（metrics/presented 等指标账追加）的尽力而为锁：调用方已持锁（同进程主命令内联
// 调用）直接执行；抢不到（他人在写共享账本）按「本轮不记」跳过——指标账不值得阻塞主流程，
// 但跳过必须发生在锁内，否则并发追加仍是「全文件读-改-写互相覆盖」丢行（F-12）。
export function withBestEffortLock(keyPath, cmd, fn, opts = {}) {
  if (holdsLock(keyPath)) return fn();
  const deadline = Date.now() + Math.max(0, Number(opts.waitMs) || 0);
  for (;;) {
    const got = tryAcquireLock(keyPath, cmd);
    if (got.ok) {
      try { return fn(); } finally { got.handle.release(); }
    }
    if (Date.now() >= deadline) {
      try {
        if (got.error) opts.onError?.(got.error);
        else opts.onSkip?.(got.holder);
      } catch { /* 上报失败不改变主流程 */ }
      return undefined;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  }
}
