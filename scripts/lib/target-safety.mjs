// target-safety.mjs — 目标安全判定（C3）：目录身份与覆盖目标分类单点。
// 只做只读判定（lstat / realpath / 调用方传入的指纹探针），不写盘、不依赖命令层；
// host-write（写事务）与 deliverable（拷贝安装）共用同一份「这个目标还是不是我们的、能不能盖」策略，
// 错误类型与中文文案仍由各自调用方按原有口径拼装（userError vs hostConflict 409）。

import fs from 'node:fs';

import { SKILL_DIR } from './base.mjs';
import { realOrNull, realOrResolve } from './io.mjs';
import { samePath } from './project.mjs';

// 目录身份：dev:ino:mtimeMs。目标不存在（或不可 lstat）返回 null，由调用方按场景判空。
export function pathIdentity(target) {
  try {
    const st = fs.lstatSync(target);
    return `${st.dev}:${st.ino}:${st.mtimeMs}`;
  } catch { return null; }
}

// 覆盖目标分类（纯只读）。kind 取值：
//   absent            目标不存在
//   own-link          指向来源 / 本技能目录的符号链接（悬空也算：原地换成真实拷贝正是修复动作）
//   foreign-link      指向其他位置的链接
//   file              普通文件占用
//   unreadable        目录拷贝里有读不到的内容（仅在传入 fingerprint 探针时判定）
//   not-kom           目录不是 keep-one-memory 的拷贝（仅在传入探针且未 allowIncomplete 时判定）
//   identity-mismatch 目录身份与预演时不一致（requireIdentity 时身份缺失同样算不符）
//   dir               可覆盖的真实目录
export function classifyOverwriteTarget(target, opts = {}) {
  const {
    source = SKILL_DIR,
    expectedIdentity = null,
    requireIdentity = false,
    allowIncomplete = false,
    fingerprint = null,
    allowedLinkTargets = null,
    lstatErrorsAsAbsent = false,
  } = opts;
  let stat;
  try { stat = fs.lstatSync(target); }
  catch (err) {
    // 直接安装对 lstat 失败只放行 ENOENT；宿主事务沿用 lstatOrNull 口径（任何失败都按不存在处理）。
    if (err.code === 'ENOENT' || lstatErrorsAsAbsent) return { kind: 'absent', stat: null, real: null, identity: null };
    throw err;
  }
  if (stat.isSymbolicLink()) {
    const real = realOrNull(target); // 悬空自有链接允许替换
    const allowed = allowedLinkTargets || [realOrResolve(source), realOrResolve(SKILL_DIR)];
    if (real && !allowed.some(a => samePath(real, a))) {
      return { kind: 'foreign-link', stat, real, identity: null };
    }
    return { kind: 'own-link', stat, real, identity: null };
  }
  if (!stat.isDirectory()) return { kind: 'file', stat, real: null, identity: null };
  const identity = pathIdentity(target);
  if (typeof fingerprint === 'function') {
    const fp = fingerprint(target);
    if (fp && fp.unreadable) return { kind: 'unreadable', stat, real: null, identity };
    if (fp && !allowIncomplete && !fp.hasEntry) return { kind: 'not-kom', stat, real: null, identity };
  }
  if ((expectedIdentity || requireIdentity) && (!expectedIdentity || identity !== expectedIdentity)) {
    return { kind: 'identity-mismatch', stat, real: null, identity };
  }
  return { kind: 'dir', stat, real: null, identity };
}
