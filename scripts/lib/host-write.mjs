import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { randomBytes } from 'node:crypto';

import { GLOBAL_HOME, SKILL_DIR, exists, readForRewrite, realOrNull, removeLink, removeTreeSafe, userError, writeText } from './base.mjs';
import { copyDeliverablesAtomically, dirManifest, manifestsEqual } from './deliverable.mjs';
import { linkType, lowerPath } from './platform.mjs';
import { samePath } from './project.mjs';
import { classifyOverwriteTarget, pathIdentity } from './target-safety.mjs';

export { pathIdentity };

export function hostConflict(statusOrMessage, message) {
  const status = typeof statusOrMessage === 'number' ? statusOrMessage : 409;
  const err = new Error(typeof statusOrMessage === 'number' ? message : statusOrMessage);
  err.httpStatus = status;
  return err;
}

// 计划哈希口径（C3）：变更字段清单与事务结构同文件，新增字段自动进哈希。
// 核心字段固定顺序；beforeStat / changed 与备份期运行字段不进哈希（它们不是预演内容）。
const PLAN_HASH_CORE = ['type', 'target', 'before', 'after'];
const PLAN_HASH_OPTIONAL = ['backup', 'beforeLink', 'beforeReal'];
const PLAN_HASH_SKIP = new Set(['beforeStat', 'changed', 'backupLink', 'backupRoot', 'backupDir', 'backupLinks']);

export function hashChange(change) {
  const out = {};
  for (const key of PLAN_HASH_CORE) out[key] = change[key];
  out.source = change.source || null;
  for (const key of PLAN_HASH_OPTIONAL) if (change[key]) out[key] = change[key];
  for (const key of Object.keys(change).sort()) {
    if (PLAN_HASH_CORE.includes(key) || key === 'source' || PLAN_HASH_OPTIONAL.includes(key) || PLAN_HASH_SKIP.has(key)) continue;
    if (change[key] !== undefined) out[key] = change[key];
  }
  return out;
}

export function hashChanges(changes) {
  return createHash('sha256').update(JSON.stringify(changes.map(hashChange))).digest('hex');
}

function lstatOrNull(target) {
  try { return fs.lstatSync(target); } catch { return null; }
}

function readLinkOrNull(target) {
  try { return fs.readlinkSync(target); } catch { return null; }
}

export function assertHostChangesCurrent(changes) {
  // 接管计划形如 [dir-move, link-create|dir-copy]：后一步的目标就是刚被移走的目录，
  // 断言必须按「移动前」的状态核对，不能当成被外部占用。
  const keyOf = (p) => lowerPath(path.resolve(p));
  const moves = new Map();
  for (const change of changes) if (change.type === 'dir-move') moves.set(keyOf(change.target), change);
  for (const change of changes) {
    if (change.type === 'file-write' || change.type === 'file-delete') {
      if (readForRewrite(change.target) !== change.before) {
        throw hostConflict(`目标在预演后被外部修改，已拒绝应用：${change.target}`);
      }
      continue;
    }
    const current = lstatOrNull(change.target);
    if (change.type === 'dir-copy') {
      const move = moves.get(keyOf(change.target));
      if (move) {
        if (!current || current.isSymbolicLink() || !current.isDirectory()
          || !move.beforeStat || pathIdentity(change.target) !== move.beforeStat) {
          throw hostConflict(`接管目标在预演后已不是约定的普通目录，已拒绝：${change.target}`);
        }
        continue;
      }
      // 目录拷贝的可覆盖判定与直接安装（deliverable）共用 classifyOverwriteTarget：
      // 只接受「预演时不存在 / 自有链接 / 与预演同一身份的普通目录」，其余一律冲突，不静默覆盖用户自己的目录。
      const cls = classifyOverwriteTarget(change.target, {
        source: change.source || SKILL_DIR,
        expectedIdentity: change.beforeStat || null,
        requireIdentity: true,
        allowedLinkTargets: [change.source || SKILL_DIR],
        lstatErrorsAsAbsent: true,
      });
      if (cls.kind === 'absent') {
        if (change.beforeStat) throw hostConflict(`拷贝目标在预演后已被外部移除，已拒绝应用：${change.target}`);
        continue;
      }
      if (cls.kind === 'own-link' || cls.kind === 'dir') continue;
      if (cls.kind === 'foreign-link') {
        throw hostConflict(`拷贝目标在预演后变成了指向其他位置的链接，已拒绝覆盖：${change.target}`);
      }
      if (cls.kind === 'file') throw hostConflict(`拷贝目标被普通文件占用，已拒绝覆盖：${change.target}`);
      if (cls.kind === 'identity-mismatch') {
        throw hostConflict(`拷贝目标在预演后被外部创建或替换，已拒绝覆盖：${change.target}`);
      }
      throw hostConflict(`拷贝目标状态无法识别（${cls.kind}），已拒绝覆盖：${change.target}`);
    }
    if (change.type === 'link-create' && current) {
      const move = moves.get(keyOf(change.target));
      if (!move) throw hostConflict(`链接目标在预演后被外部创建，已拒绝应用：${change.target}`);
      if (current.isSymbolicLink() || !current.isDirectory()
        || !move.beforeStat || pathIdentity(change.target) !== move.beforeStat) {
        throw hostConflict(`接管目标在预演后已不是约定的普通目录，已拒绝：${change.target}`);
      }
    }
    // 接管类：预演后目标被换成别的东西就拒绝——重定向只动链接本身，目录接管只改名不删除。
    if (change.type === 'link-repoint') {
      if (!current || !current.isSymbolicLink()) {
        throw hostConflict(`重定向目标在预演后已不是符号链接，已拒绝：${change.target}`);
      }
      const currentReal = realOrNull(change.target);
      const unchanged = change.beforeReal
        ? Boolean(currentReal && samePath(currentReal, change.beforeReal))
        : !currentReal && readLinkOrNull(change.target) === change.beforeLink;
      if (!unchanged) throw hostConflict(`链接目标在预演后已变化，已拒绝重定向：${change.target}`);
      continue;
    }
    if (change.type === 'dir-move') {
      if (!current || current.isSymbolicLink() || !current.isDirectory()) {
        throw hostConflict(`接管目标在预演后已不是普通目录，已拒绝：${change.target}`);
      }
      if (!change.beforeStat || pathIdentity(change.target) !== change.beforeStat) {
        throw hostConflict(`接管目标在预演后被替换，已拒绝：${change.target}`);
      }
      if (!change.backup || path.dirname(change.backup) !== path.dirname(change.target)) {
        throw userError('目录接管的备份必须与目标同目录（rename 语义）');
      }
      if (exists(change.backup)) {
        throw hostConflict(`备份路径在预演后已被占用，已拒绝：${change.backup}`);
      }
      continue;
    }
    if (change.type === 'link-delete' && current && !current.isSymbolicLink()) {
      throw hostConflict(`删除目标在预演后已不是符号链接，已拒绝应用：${change.target}`);
    }
    if ((change.type === 'link-delete' || change.type === 'dir-delete') && !current) {
      throw hostConflict(`删除目标在预演后已被外部移除，已拒绝应用：${change.target}`);
    }
    if (change.type === 'dir-delete' && change.beforeStat && pathIdentity(change.target) !== change.beforeStat) {
      throw hostConflict(`目录目标在预演后已被替换，已拒绝递归删除：${change.target}`);
    }
  }
}

function createHostBackup(changes, plans, label = 'host') {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(GLOBAL_HOME, 'local', `${label}-backup`, `${stamp}-${randomBytes(4).toString('hex')}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const manifest = { createdAt: new Date().toISOString(), plans: plans.map(p => p.id || String(p)), targets: [] };
  let seq = 0;
  const backupTree = (target, dest, rel, links) => {
    for (const row of fs.readdirSync(target, { withFileTypes: true })) {
      const src = path.join(target, row.name);
      const out = path.join(dest, row.name);
      const childRel = rel ? `${rel}/${row.name}` : row.name;
      if (row.isSymbolicLink()) {
        let type = 'file';
        try {
          if (fs.statSync(src).isDirectory()) type = linkType();
        } catch {
          throw userError(`目录删除包含悬空符号链接，无法安全备份：${src}`);
        }
        links.push({ rel: childRel, target: fs.readlinkSync(src), type });
      } else if (row.isDirectory()) {
        fs.mkdirSync(out, { recursive: true });
        backupTree(src, out, childRel, links);
      } else if (row.isFile()) {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.copyFileSync(src, out);
      }
    }
  };
  try {
    for (const change of changes) {
      if (change.type.startsWith('file')) {
        const name = `${String(++seq).padStart(2, '0')}-${createHash('sha1').update(change.target).digest('hex').slice(0, 10)}-${path.basename(change.target)}`;
        if (change.before !== null) writeText(path.join(dir, name), change.before);
        manifest.targets.push({ type: change.type, target: change.target, backup: change.before === null ? null : name });
      } else if (change.type === 'dir-delete' && exists(change.target)) {
        const name = `${String(++seq).padStart(2, '0')}-dir-${createHash('sha1').update(change.target).digest('hex').slice(0, 10)}`;
        const dest = path.join(dir, name);
        fs.mkdirSync(dest, { recursive: true });
        change.backupLinks = [];
        backupTree(change.target, dest, '', change.backupLinks);
        change.backupRoot = dir;
        change.backupDir = name;
        manifest.targets.push({ type: change.type, target: change.target, backup: name, links: change.backupLinks });
      } else if (change.type === 'dir-copy') {
        // 覆盖已有目标前先留退路：自有链接只记 readlink（几字节），普通目录整树备份。
        const cur = lstatOrNull(change.target);
        if (cur && cur.isSymbolicLink()) {
          let type = 'file';
          try { if (fs.statSync(change.target).isDirectory()) type = linkType(); } catch { /* 悬空：按 file 记 */ }
          change.backupLink = { target: fs.readlinkSync(change.target), type };
          manifest.targets.push({ type: change.type, target: change.target, link: change.backupLink });
        } else if (cur && cur.isDirectory()) {
          const name = `${String(++seq).padStart(2, '0')}-dir-${createHash('sha1').update(change.target).digest('hex').slice(0, 10)}`;
          const dest = path.join(dir, name);
          fs.mkdirSync(dest, { recursive: true });
          change.backupLinks = [];
          backupTree(change.target, dest, '', change.backupLinks);
          change.backupRoot = dir;
          change.backupDir = name;
          manifest.targets.push({ type: change.type, target: change.target, backup: name, links: change.backupLinks });
        } else {
          manifest.targets.push({ type: change.type, target: change.target, source: change.source || SKILL_DIR });
        }
      } else if (change.type === 'link-repoint') {
        // 重定向只动链接：整树备份没有意义，记下原链接即可回滚。
        manifest.targets.push({
          type: change.type, target: change.target,
          beforeLink: change.beforeLink || null, beforeReal: change.beforeReal || null,
        });
      } else if (change.type === 'dir-move') {
        // 改名本身就是备份：不复制整树，只记录落点。
        manifest.targets.push({ type: change.type, target: change.target, movedTo: change.backup });
      } else {
        manifest.targets.push({ type: change.type, target: change.target, source: change.source || SKILL_DIR });
      }
    }
  } catch (err) {
    // R7-10：备份半途失败（悬空符号链接 / 备份盘写失败）——半成品目录没有 manifest，
    // 回滚审计链断裂且 GLOBAL_HOME/local/ 会积累孤儿目录；尽力清理（带重试：刚写入的
    // 文件会被杀软/索引器短暂占住，与 base.mjs 临时件清理同口径），失败不掩盖主错误。
    try { removeTreeSafe(dir); } catch { /* 尽力而为 */ }
    err.message = `${err.message}\n备份创建失败，已清理半成品目录：${dir}`;
    throw err;
  }
  writeText(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { dir, manifest };
}

export function applyHostChange(change) {
  if (change.type === 'file-write') writeText(change.target, change.after);
  else if (change.type === 'file-delete') fs.rmSync(change.target, { force: true });
  else if (change.type === 'link-create') {
    fs.mkdirSync(path.dirname(change.target), { recursive: true });
    fs.symlinkSync(change.source, change.target, linkType());
  } else if (change.type === 'link-delete') removeLink(change.target);
  else if (change.type === 'link-repoint') {
    removeLink(change.target);
    fs.mkdirSync(path.dirname(change.target), { recursive: true });
    fs.symlinkSync(change.source, change.target, linkType());
  } else if (change.type === 'dir-move') fs.renameSync(change.target, change.backup);
  else if (change.type === 'dir-delete') removeTreeSafe(change.target);
  else if (change.type === 'dir-copy') {
    copyDeliverablesAtomically(change.source || SKILL_DIR, change.target, { expectedIdentity: change.beforeStat || null, force: true });
  } else throw userError(`未知变更类型：${change.type}`);
}

function verifyHostChange(change) {
  if (change.type === 'file-write') {
    if (readForRewrite(change.target) !== change.after) throw new Error(`写入复核失败：${change.target}`);
  } else if (change.type === 'file-delete') {
    if (exists(change.target)) throw new Error(`删除复核失败：${change.target}`);
  } else if (change.type === 'link-create' || change.type === 'link-repoint') {
    const real = realOrNull(change.target);
    if (!real || !samePath(real, change.source)) throw new Error(`链接复核失败：${change.target}`);
  } else if (change.type === 'dir-move') {
    const moved = lstatOrNull(change.backup);
    if (!moved || !moved.isDirectory() || moved.isSymbolicLink()) {
      throw new Error(`旧目录备份复核失败：${change.backup}`);
    }
    const now = lstatOrNull(change.target);
    if (now && now.isDirectory() && !now.isSymbolicLink()) {
      throw new Error(`接管后目标仍是普通目录（旧目录未移走）：${change.target}`);
    }
  } else if (change.type === 'link-delete') {
    try { fs.lstatSync(change.target); throw new Error(`链接删除复核失败：${change.target}`); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  } else if (change.type === 'dir-delete') {
    if (exists(change.target)) throw new Error(`目录删除复核失败：${change.target}`);
  } else if (change.type === 'dir-copy') {
    const cur = lstatOrNull(change.target);
    // 宿主列表只认真实目录：复核必须确认它不是重解析点，否则「应用成功但宿主仍看不见」。
    if (!cur || !cur.isDirectory() || cur.isSymbolicLink()) throw new Error(`拷贝复核失败（不是真实目录）：${change.target}`);
    const src = dirManifest(change.source || SKILL_DIR);
    const dst = dirManifest(change.target);
    if (!manifestsEqual(src, dst)) {
      const miss = [...src.man.keys()].filter(k => !dst.man.has(k)).length;
      const diff = [...src.man].filter(([k, v]) => dst.man.has(k) && dst.man.get(k) !== v).length;
      const extra = [...dst.man.keys()].filter(k => !src.man.has(k)).length;
      throw new Error(`拷贝复核失败（缺 ${miss} · 异 ${diff} · 多 ${extra}）：${change.target}`);
    }
  }
}

export function rollbackHostChanges(changes) {
  const failures = [];
  for (const change of [...changes].reverse()) {
    try {
      if (change.type === 'file-write' || change.type === 'file-delete') {
        if (change.before === null) fs.rmSync(change.target, { force: true });
        else writeText(change.target, change.before);
      } else if (change.type === 'link-create') removeLink(change.target);
      else if (change.type === 'link-repoint') {
        removeLink(change.target);
        const back = change.beforeReal || change.beforeLink;
        if (back) {
          fs.mkdirSync(path.dirname(change.target), { recursive: true });
          fs.symlinkSync(back, change.target, linkType());
        }
      } else if (change.type === 'dir-move') {
        // 反向改名：只有备份还在、目标又空出来时才动，避免覆盖别人后来放下的内容。
        if (exists(change.backup) && !exists(change.target)) fs.renameSync(change.backup, change.target);
      } else if (change.type === 'link-delete') {
        fs.mkdirSync(path.dirname(change.target), { recursive: true });
        fs.symlinkSync(change.source, change.target, linkType());
      } else if (change.type === 'dir-delete' || change.type === 'dir-copy') {
        if (lstatOrNull(change.target)) removeTreeSafe(change.target);
        if (change.backupLink) {
          fs.mkdirSync(path.dirname(change.target), { recursive: true });
          fs.symlinkSync(change.backupLink.target, change.target, change.backupLink.type);
        } else if (change.backupRoot && change.backupDir) {
          fs.mkdirSync(change.target, { recursive: true });
          fs.cpSync(path.join(change.backupRoot, change.backupDir), change.target, { recursive: true });
          for (const link of change.backupLinks || []) {
            const out = path.join(change.target, ...link.rel.split('/'));
            fs.mkdirSync(path.dirname(out), { recursive: true });
            fs.symlinkSync(link.target, out, link.type);
          }
        }
      }
    } catch (e) {
      // 回滚失败不终止其余项回滚，但必须逐项上报（不再静默吞错让用户只看到「0/N」）
      failures.push({ type: change.type, target: change.target, error: String(e && e.message || e) });
    }
  }
  return failures;
}

export function applyHostChanges(changes, opts = {}) {
  assertHostChangesCurrent(changes);
  // 只新建文件（before === null）不需要备份：回滚就是删掉它。否则每次首次写
  // ~/.agents/AGENTS.md 都会在全局层留下一个只有 manifest 的备份目录（还会被误当个人数据）。
  const needsBackup = changes.some(change => !(change.type === 'file-write' && (change.before === null || change.before === undefined)));
  const backup = needsBackup
    ? createHostBackup(changes, opts.plans || [], opts.label || 'host')
    : { dir: null, manifest: null };
  const applied = [];
  try {
    for (const change of changes) {
      applyHostChange(change);
      applied.push(change);
    }
    for (const change of changes) verifyHostChange(change);
    // 调用方附加复核（如 hooks 安装后的宿主回读）：与内置复核同一条回滚路径。
    if (typeof opts.verify === 'function') opts.verify({ changes, backup });
    return backup;
  } catch (err) {
    const failed = rollbackHostChanges(applied);
    const failNote = failed.length
      ? `（回滚失败 ${failed.length} 项：${failed.slice(0, 3).map(f => `${f.type} ${f.target}（${f.error}）`).join('；')}${failed.length > 3 ? ' …' : ''}）`
      : '';
    // 调用方可在 opts 上传 rollbackNote 定制「复核失败后怎么说明回滚结果」；缺省沿用统一文案。
    const note = typeof opts.rollbackNote === 'function'
      ? opts.rollbackNote({ applied: applied.length, total: changes.length, failed, backupDir: backup.dir })
      : `\n已尝试回滚 ${applied.length}/${changes.length} 项${failNote}；`
        + (backup.dir ? `备份保留在：${backup.dir}` : '本次只新建文件，回滚即删除，无旧内容需要备份');
    err.message = `${err.message}${note}`;
    err.rollback = { applied: applied.length, total: changes.length, failures: failed, backupDir: backup.dir };
    throw err;
  }
}
