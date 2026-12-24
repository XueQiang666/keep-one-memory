// io.mjs — 文件读写与错误原语（CR-018 拆分）
// 零依赖本仓模块；base.mjs 再导出，既有 import 路径不变。

import fs from 'node:fs';
import path from 'node:path';

export function readText(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

// 读改写场景统一入口（Q1-01 单例）：只有「不存在」返回 null；权限/占用/类型错误必须抛出，
// 否则调用方会把不可读文件当成空文件覆盖写（B-05）。readTextOrThrow 是它的历史别名
// （base 55 修复时引入，两者实现等价；新代码一律用 readForRewrite，逐处换名收敛中）。
export function readForRewrite(p) {
  try { return fs.readFileSync(p, 'utf8'); }
  catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return null;
    const err = new Error(`读取失败（拒绝读改写覆盖）：${p}\n  ${e.message}`);
    err.komRead = true;
    throw err;
  }
}
export const readTextOrThrow = readForRewrite;

// 写失败分类报错：路径/权限/磁盘三类，给 agent 可读的中文失败原因，不抛英文堆栈
export function writeErrMsg(e, p) {
  const code = e.code || '';
  if (code === 'EACCES' || code === 'EPERM') return `写入失败（权限不足或文件被占用）：${p}\n  ${e.message}`;
  if (code === 'ENOENT' || code === 'ENOTDIR') return `写入失败（路径不存在或被同名文件挡住）：${p}\n  ${e.message}`;
  if (code === 'ENOSPC') return `写入失败（磁盘空间不足）：${p}`;
  return `写入失败：${p}\n  ${e.message}`;
}

// 解析重解析点（junction / symlink）到真实路径。三档语义必须分开，混用会把「悬空链接」
// 当成「指向别处」或反过来（CR-019，原先 deliverable / deploy-inspect / doctor / host-write
// 各自抄了一份 try-catch，且兜底值不一致：有的 resolve、有的原样返回）。
//   realOrResolve —— 解析失败时退回 path.resolve(p)，用于「和谁比是不是同一个目录」；
//   realOrNull    —— 解析失败返回 null，用于「这条链接到底能不能解析开」；
//   resolveRealPath —— 目标可能尚不存在：沿最近存在的祖先 realpath 再拼回剩余段，
//                    避免父目录是链接时字面路径比较被绕过（导出目录护栏等）。
export function realOrResolve(p) {
  try { return fs.realpathSync(p); } catch { return path.resolve(p); }
}
export function realOrNull(p) {
  try { return fs.realpathSync(p); } catch { return null; }
}
export function resolveRealPath(p) {
  let cur = path.resolve(p);
  const tail = [];
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) return path.resolve(p);
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  try { return path.join(fs.realpathSync(cur), ...tail); } catch { return path.resolve(p); }
}
// target 是否等于 root 或位于 root 之下（含 root 本身；调用方按需排除相等）。
export function isWithinDir(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

let writeSeq = 0;
function writeTempPath(p) {
  return path.join(path.dirname(p), `.${path.basename(p)}.tmp-${process.pid}-${++writeSeq}`);
}
function sleepMs(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
  catch { const until = Date.now() + ms; while (Date.now() < until) { /* fallback 忙等 */ } }
}
// Windows 杀软/索引器/同步盘会短暂占住目标文件，rename 偶发 EPERM/EBUSY；短退避重试几次，
// 免得一次瞬时占用就让写入失败（机械状态静默失败还会连带 CAS 误判）
const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY']);
function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(from, to); return; }
    catch (e) {
      if (!RENAME_RETRY_CODES.has(e.code) || attempt >= 4) throw e;
      sleepMs(15 * (attempt + 1));
    }
  }
}
function writeAtomic(p, content) {
  let tmp = null;
  // 覆盖已存在文件时保留原 mode（0600 的偏好/记忆文件不能因原子替换掉回 0644）；
  // 新文件用显式安全默认值 0600，不再听凭进程 umask。
  let mode = 0o600;
  try { mode = fs.statSync(p).mode & 0o777; } catch { /* 新文件：用安全默认值 */ }
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    tmp = writeTempPath(p);
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode });
    // writeFileSync 的 mode 受 umask 影响；再 chmod 一次确保覆盖场景精确复刻原权限。
    // Windows 上 chmod 只影响只读位，失败不应阻塞写入（ACL 不在 Node 可移植范围内）。
    try { fs.chmodSync(tmp, mode); } catch { /* 尽力而为 */ }
    faultPoint('atomic-mid'); // 测试缝（R7-01）：强杀在 rename 前，证明目标文件不被半写
    renameWithRetry(tmp, p);
  } catch (e) {
    if (tmp) { try { fs.rmSync(tmp, { force: true, maxRetries: 3, retryDelay: 10 }); } catch { /* 临时件清理失败不掩盖主错误 */ } }
    const err = new Error(writeErrMsg(e, p));
    err.komWrite = true;
    throw err;
  }
}
// 共享记忆写入纪元：每次成功写共享层 +1，供 memVersion 在单次命令内复用指纹；
// 机械状态写（writeTextQuiet）不推进纪元——它们不进 MEMVER，不该触发重算
export let WRITE_EPOCH = 0;
export function writeText(p, content) {
  writeAtomic(p, content);
  WRITE_EPOCH++;
}
// 尽力而为的原子写（写者登记 / last-read / run 登记等机械状态）：失败不抛、不阻塞主流程。
// 返回 true=已写 / false=降级；可选 onError 让调用方按 A5 分级留痕（默认调用点仍可忽略返回值）。
// 需要成败与失败原因直接抛出的写路径用 writeText。
export function writeTextQuiet(p, content, onError = null) {
  try { writeAtomic(p, content); return true; }
  catch (e) {
    try { onError?.(e); } catch { /* 留痕失败不掩盖机械状态降级 */ }
    return false;
  }
}
export function exists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}
// 只拆符号链接 / junction 本身（unlink 失败时用 rmdir 兜底），绝不进入链接目标；
// 不存在算已拆完，其它错误抛出真实根因（不掩盖 rmdir 的失败原因）。
export function removeLink(p) {
  try { fs.unlinkSync(p); return; }
  catch (e) {
    if (e?.code === 'ENOENT') return;
    try { fs.rmdirSync(p); return; }
    catch (e2) {
      if (e2?.code === 'ENOENT') return;
      throw e2?.code === 'ENOTDIR' ? e : e2;
    }
  }
}
const REMOVE_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
// Windows 杀软/索引器/只读位会短暂挡住删除：退避重试并解除只读位，仍失败才抛错。
function removeWithRetry(target, fn, chmodMode) {
  for (let i = 0; ; i++) {
    try { fn(); return; }
    catch (e) {
      if (e?.code === 'ENOENT') return;
      if (!REMOVE_RETRY_CODES.has(e?.code) || i >= 4) throw e;
      try { fs.chmodSync(target, chmodMode); } catch { /* 尽力 */ }
      sleepMs(15 * (i + 1));
    }
  }
}
// Windows 上 fs.rmSync(recursive) 会穿透 junction 删除外部目标内容，非递归 rmSync 对 junction
// 又直接抛 ERR_FS_EISDIR；所有可能含链接的目录清理统一走这里：lstat 判类型，遇链接只拆链接，
// 目录逐项清空后 rmdir（带退避重试抗杀软/索引器瞬时占用），文件按 force 删除。
export function removeTreeSafe(target) {
  let st;
  try { st = fs.lstatSync(target); } catch (e) { if (e?.code === 'ENOENT') return; throw e; }
  if (st.isSymbolicLink()) { removeLink(target); return; }
  if (!st.isDirectory()) {
    // Windows 只读文件（如 .git 对象 0444）直接 unlink 会 EPERM，先解除只读位再重试
    removeWithRetry(target, () => fs.rmSync(target, { force: true }), 0o666);
    return;
  }
  for (const name of fs.readdirSync(target)) removeTreeSafe(path.join(target, name));
  removeWithRetry(target, () => fs.rmdirSync(target), 0o777);
}
// 仅测试环境的故障点（CR-10）：KOM_SELFTEST=1 且 KOM_SELFTEST_FAULT=<点名> 才生效，
// 命中即对自己发 SIGKILL——用来复现「两次写之间被强杀」的半状态。
// 双闸缺一即完全惰性；按点名声而非写次数，避免被无关的机械写（锁/指纹）带偏。
export function faultPoint(name) {
  if (process.env.KOM_SELFTEST !== '1') return;
  if (String(process.env.KOM_SELFTEST_FAULT || '') !== name) return;
  process.kill(process.pid, 'SIGKILL');
}
// 进程是否仍存活（EPERM = 存在但无权限发信号，按存活处理）
export function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
