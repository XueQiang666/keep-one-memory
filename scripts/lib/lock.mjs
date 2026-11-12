// lock.mjs — 跨进程写锁：把「读-改-写」窗口串行化，补 CAS 的 check-then-act 竞态。
// 锁文件放系统临时目录（不进 git、不随云盘同步），按记忆层绝对路径哈希分区；
// 本机进程互相可见，跨机器仍由 MEMVER / 同步冲突人工合并兜底。
// 零依赖，Node 18+。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { fail, pidAlive, readText } from './base.mjs';

// 活进程持锁超过该时长视为异常/pid 复用：允许后来者接管（正常 kom 命令都是秒级）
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
  if (age > LOCK_STALE_MS) return true; // 活进程超时（或 pid 被复用）也允许接管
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

function makeHandle(file) {
  ensureExitHook();
  const h = {
    released: false,
    file,
    release() {
      if (h.released) return;
      h.released = true;
      active.delete(h);
      try { fs.rmSync(file, { force: true }); } catch { /* 锁文件清不掉由 stale 接管 */ }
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
  for (let attempt = 0; attempt < 2; attempt++) {
    let created = false;
    try {
      const fd = fs.openSync(file, 'wx');
      created = true;
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now(), cmd, host: os.hostname() }), 'utf8');
      } finally { fs.closeSync(fd); }
      return { ok: true, handle: makeHandle(file) };
    } catch (e) {
      // 自己建过锁文件但写内容失败：清掉，别留空档锁
      if (created) { try { fs.rmSync(file, { force: true }); } catch { /* ignore */ } }
      if (e.code !== 'EEXIST') return { ok: false, error: e };
      const h = holderOf(file);
      if (!isStale(h)) return { ok: false, holder: h };
      try { fs.rmSync(file, { force: true }); } catch { /* 另一进程先接管 */ }
    }
  }
  return { ok: false, holder: holderOf(file) };
}

// 当前进程是否已持有某把锁：供可重入调用方跳过二次抢锁（同进程二次 open 'wx' 会 EEXIST 自杀）
export function holdsLock(keyPath) {
  const file = lockFileFor(keyPath);
  for (const h of active) if (h.file === file && !h.released) return true;
  return false;
}

export function lockBusyText(holder) {
  const info = (holder && holder.info) || {};
  const ts = typeof info.ts === 'number' ? info.ts : (holder && holder.mtime) || Date.now();
  const age = Math.max(0, Math.round((Date.now() - ts) / 1000));
  const who = info.pid ? `PID ${info.pid}` : '另一进程';
  return `另一 kom 进程正在写记忆层（${who}${info.cmd ? ` · ${info.cmd}` : ''} · ${age} 秒前）：稍后重试；锁文件 ${holder.file}`;
}

// 写命令入口：抢不到锁直接拒写（fail 退出 1）；抢到后由退出钩子释放
export function lockForCommand(keyPath, cmd) {
  const got = tryAcquireLock(keyPath, cmd);
  if (got.ok) return got.handle;
  if (got.error) {
    fail(`并发锁创建失败（${got.error.code || got.error.message}）：${lockFileFor(keyPath)}\n`
      + '  锁目录不可写时不放行写入（避免并发覆盖；检查系统临时目录权限）');
  }
  fail(lockBusyText(got.holder));
}
