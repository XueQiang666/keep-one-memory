// lock.mjs — 跨进程写锁：把「读-改-写」窗口串行化，补 CAS 的 check-then-act 竞态。
// 锁文件放系统临时目录（不进 git、不随云盘同步），按记忆层绝对路径哈希分区；
// 本机进程互相可见，跨机器仍由 MEMVER / 同步冲突人工合并兜底。
// 零依赖，Node 18+。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

import { envError, pidAlive, readText } from './base.mjs';

// 保留超时阈值供诊断／回归使用；活进程不因年龄失去所有权（PID 复用时保守拒写）。
export const LOCK_STALE_MS = 120 * 1000;
const LOCK_DIR = path.join(os.tmpdir(), 'kom-locks');
const active = new Set();
let hooked = false;

// 锁文件路径：记忆层/全局层绝对路径 → 稳定短哈希（Windows 大小写不敏感）
export function lockFileFor(keyPath) {
  let abs = path.resolve(keyPath);
  if (process.platform === 'win32') abs = abs.toLowerCase();
  const id = createHash('md5').update(abs).digest('hex').slice(0, 12);
  return path.join(LOCK_DIR, `kom-${id}.lock`);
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
  const ts = typeof info.ts === 'number' ? info.ts : h.mtime;
  const pid = typeof info.pid === 'number' ? info.pid : null;
  const age = Date.now() - ts;
  // 无 pid：刚 open 还没写入的窗口视为持锁中（2 秒后仍无内容才算坏档）
  if (!pid) return age > 2000;
  return !pidAlive(pid);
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
// 门闩不按时间自动删除：强杀恰好发生在此窗口时保守拒写，确认无写者后人工清理。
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
    release() {
      if (h.released) return;
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = withGate(file, () => {
          if (holderOf(file).info?.token === token) fs.rmSync(file, { force: true });
          h.released = true;
          active.delete(h);
          return { ok: true };
        });
        if (result.ok) return;
        if (result.error?.code !== 'EEXIST') return;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
      }
    },
  };
  active.add(h);
  return h;
}

// 非阻塞抢锁：{ ok:true, handle } / { ok:false, holder } / { ok:false, error }
export function tryAcquireLock(keyPath, cmd) {
  const file = lockFileFor(keyPath);
  try { fs.mkdirSync(LOCK_DIR, { recursive: true, mode: 0o700 }); }
  catch (e) { return { ok: false, error: e }; }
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
        fs.writeFileSync(fd, JSON.stringify({ token, pid: process.pid, ts: Date.now(), cmd, host: os.hostname() }), 'utf8');
      } finally { fs.closeSync(fd); }
      return { ok: true, handle: makeHandle(file, token) };
    } catch (e) {
      if (created) { try { fs.rmSync(file, { force: true }); } catch { /* 保守拒写 */ } }
      return { ok: false, error: e };
    }
  });
  if (result.error?.code === 'EEXIST') {
    return { ok: false, holder: { ...holderOf(file), gate: `${file}.gate` } };
  }
  return result;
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
    + (holder.gate ? `\n  锁门闩忙：${holder.gate}；若持续存在，先确认本层无 kom 写进程，再人工移除此门闩目录（强杀残留不会按年龄自动清理）` : '');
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
  const got = tryAcquireLock(keyPath, cmd);
  if (!got.ok) {
    try {
      if (got.error) opts.onError?.(got.error);
      else opts.onSkip?.();
    } catch { /* 上报失败不改变主流程 */ }
    return undefined;
  }
  try { return fn(); } finally { got.handle.release(); }
}
