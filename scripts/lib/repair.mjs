// repair.mjs — 部署修复（UG-05）
//
// 一条命令把「装了但指向别处 / 拷贝过期 / 根本没装」的技能安装点收敛到同一个目标目录。
// 目标目录默认是**当前运行的这份本体**（开发仓 = 仓库根，打包 = dist/skill）；
// dist/skill 只是发布产物，不作为本机安装源——本机统一指向仓库本体。
//
// 四条纪律（沿用 CR-010 的所有权守卫，不发明新语义）：
//   1) 默认只报告不动盘：--dry-run 是默认形态，--yes 才落盘；
//   2)「指向其他目录」是所有权问题：默认不碰，要处理必须显式 --force-own <路径>（逐条）
//      或 --force-own-all（只覆盖「目标确实是另一份 keep-one-memory 拷贝」的项）；
//   3) 真实目录拷贝在重拷前先备份到 <全局层>/local/console-backup/，备份失败就不动盘；
//   4) 非自有目录（不是 keep-one-memory 拷贝）与被文件占用的路径，任何开关都不碰。
//
// 只搬不删的原则同样适用：旧副本目录本身不动（只断开链接），回滚靠备份目录 + 旧副本。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import {
  EDITOR_REGISTRY, GLOBAL_HOME, TOOLS_HOME, editorInstalled, exists, info, ok, realOrNull,
  realOrResolve, nowStamp, userError, warn,
} from './base.mjs';
import { compareSkillCopies, copyDeliverablesAtomically, dirManifest, manifestsEqual } from './deliverable.mjs';
import { discoverUnregisteredEditors, redundantHostSkillLinks, skillMode, skillSourceInfo, skillTargets } from './deploy-inspect.mjs';
import { samePath } from './project.mjs';
import { loadEditorEntries, wireGlobal } from './wire.mjs';

// ---------- 目标目录 ----------

// 修复目标：--target 缺省取「当前运行这份本体」——开发仓就是仓库根，打包场景就是 dist/skill。
// 不用 dist 是否新鲜来选源：dist/skill 是发布产物，本机安装源永远是本体。
export function resolveRepairTarget(args = {}) {
  const raw = String(args.options?.target || '').trim();
  const src = skillSourceInfo();
  const dir = raw ? path.resolve(raw) : src.self;
  const real = realOrResolve(dir);
  if (!exists(dir) || !exists(path.join(dir, 'scripts', 'kom.mjs'))) {
    throw userError(`修复目标不可用：${dir}（缺 scripts/kom.mjs）——--target 要指向 keep-one-memory 的安装源目录`);
  }
  return { dir, real, explicit: !!raw };
}

// 目标目录是不是「另一份 keep-one-memory 拷贝」：有 scripts/kom.mjs 且带 SKILL.md / package.json。
// --force-own-all 只认这类目标：用户自己放的其他目录不因批量开关被改。
export function isKomCopyDir(dir) {
  if (!dir || !exists(dir)) return false;
  if (!exists(path.join(dir, 'scripts', 'kom.mjs'))) return false;
  return exists(path.join(dir, 'SKILL.md')) || exists(path.join(dir, 'package.json'));
}

// 与 sync.mjs 的 normPath 同名不同义：这里保留反斜杠，只去尾部分隔符（win32 小写）。
function normPath(p) {
  const s = path.resolve(String(p || '')).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? s.toLowerCase() : s;
}

// ---------- 安装点枚举 ----------

// 已登记宿主的安装点：link 型建 junction，copy 型铺真实目录。
export function registeredPoints() {
  const out = [];
  for (const e of Object.values(EDITOR_REGISTRY)) {
    if (!e.skillSub || !editorInstalled(e)) continue;
    for (const p of skillTargets(e)) out.push({ name: e.name, mode: skillMode(e), path: p, registered: true });
  }
  return out;
}

// 未登记目录里的技能副本：只报告，不动盘——注册（editors.json）才让 kom 接管它。
export function unregisteredPoints() {
  const customDirs = loadEditorEntries().map(e => e.dir || path.dirname(e.file));
  return discoverUnregisteredEditors(TOOLS_HOME, customDirs)
    .filter(d => d.hasSkill)
    .map(d => ({ name: `${path.basename(d.dir)}（未注册）`, mode: 'link', path: path.join(d.dir, 'skills', 'keep-one-memory'), registered: false }));
}

// ---------- 单点判定 ----------

// 判定一个安装点该做什么。只读，不动盘。
// 返回 kind：link / copy / relink / recopy / unlink-copy / none / skip
export function analyzePoint(point, mode, target, force) {
  const forceSet = force?.set || new Set();
  const forceAll = !!force?.all;
  let lst = null;
  try { lst = fs.lstatSync(point); } catch { /* 不存在 */ }
  if (!lst) {
    return { kind: mode === 'copy' ? 'copy' : 'link', reason: '尚未接入' };
  }
  if (lst.isSymbolicLink()) {
    const real = realOrNull(point);
    if (!real) {
      // 悬空链接：目标已经不存在，没有所有权争议，可以直接重建
      return { kind: mode === 'copy' ? 'unlink-copy' : 'relink', reason: '链接失效（目标不存在）', linkTarget: null };
    }
    if (samePath(real, target.real)) return { kind: 'none', reason: '已指向目标' };
    const explicit = forceSet.has(normPath(point));
    const bulk = forceAll && isKomCopyDir(real);
    // 改指 / 改拷贝也是一次换版本：链接现指的那份比来源新，就是降级
    const cmp = isKomCopyDir(real) ? compareSkillCopies(target.dir, real) : null;
    return {
      kind: mode === 'copy' ? 'unlink-copy' : 'relink',
      reason: cmp?.downgrade
        ? `链接指向其他目录（${real}），现指 v${cmp.tgtVer} 比来源 v${cmp.srcVer} 新，改指即降级`
        : `链接指向其他目录（${real}）`,
      linkTarget: real,
      needsForce: !explicit && !bulk,
      forceKind: explicit ? 'explicit' : (bulk ? 'bulk' : null),
      downgrade: !!cmp?.downgrade,
      srcVer: cmp?.srcVer ?? null,
      pointVer: cmp?.tgtVer ?? null,
    };
  }
  if (!lst.isDirectory()) return { kind: 'skip', reason: '路径被普通文件占用', permanent: true };
  if (!exists(path.join(point, 'scripts', 'kom.mjs'))) {
    return { kind: 'skip', reason: '不是 keep-one-memory 的拷贝（用户自己的目录）', permanent: true };
  }
  const a = dirManifest(target.dir);
  const b = dirManifest(point);
  if (a.unreadable.length || b.unreadable.length) {
    return { kind: 'skip', reason: '存在不可读内容，拒绝覆盖', permanent: true };
  }
  if (manifestsEqual(a, b)) return { kind: 'none', reason: '拷贝与目标一致' };
  // 差异说明带上双方版本：同版本只说内容不同（版本分不出先后），跨版本写明升降
  const cmp = compareSkillCopies(target.dir, point);
  const detail = cmp.downgrade
    ? `安装点 v${cmp.tgtVer} 比来源 v${cmp.srcVer} 新，重拷即降级`
    : cmp.sameVersionDiff
      ? `同版本 v${cmp.tgtVer}，内容不同 ${cmp.sameVersionDiff.count} 处`
      : cmp.srcVer && cmp.tgtVer ? `v${cmp.tgtVer} → v${cmp.srcVer}，内容不同` : '';
  return {
    kind: 'recopy',
    reason: detail ? `拷贝过期（与目标有差异；${detail}）` : '拷贝过期（与目标有差异）',
    downgrade: !!cmp.downgrade, srcVer: cmp.srcVer, pointVer: cmp.tgtVer,
  };
}

// ---------- 计划 ----------

export function planRepair(args = {}) {
  const target = resolveRepairTarget(args);
  const forceSet = new Set((Array.isArray(args.options?.['force-own'])
    ? args.options['force-own']
    : (args.options?.['force-own'] ? [args.options['force-own']] : []))
    .map(v => normPath(v)));
  const force = { set: forceSet, all: !!args.flags?.['force-own-all'] };
  const items = [];
  for (const point of registeredPoints()) {
    const verdict = analyzePoint(point.path, point.mode, target, force);
    items.push({ ...point, ...verdict });
  }
  for (const dup of redundantHostSkillLinks()) {
    items.push({
      name: dup.name, mode: 'link', path: dup.path, registered: true, kind: 'prune',
      reason: '宿主根链接与通用根指向同一本体（冗余，仅移除链接，本体不动）',
      linkTarget: dup.real,
    });
  }
  const unregistered = unregisteredPoints();
  // 降级覆盖是另一道确认门：安装点比来源新时，预演标出来，--force 才动。
  const downgradeForce = !!args.flags?.force;
  const needsConfirm = i => !!i.needsForce || (!!i.downgrade && !downgradeForce);
  return {
    target,
    force,
    downgradeForce,
    items,
    unregistered,
    actions: items.filter(i => i.kind !== 'none' && i.kind !== 'skip'),
    blocked: items.filter(needsConfirm),
    skipped: items.filter(i => i.kind === 'skip'),
  };
}

// ---------- 落盘 ----------

function backupRoot() {
  return path.join(GLOBAL_HOME, 'local', 'console-backup');
}

// 删除链接：Windows junction 要 rmdir，POSIX 符号链接要 unlink；只拆链接，不碰目标。
function removeLinkAt(p) {
  try { fs.unlinkSync(p); return; } catch { /* junction 需要 rmdir */ }
  try { fs.rmdirSync(p); } catch { /* 已经不在了 */ }
}

// 自有真实目录在重拷前先备份：备份失败就不动盘（宁可留着过期拷贝，也不留下半坏状态）。
// 备份目录名带宿主名与路径指纹：不同宿主的安装点同名（…/skills/keep-one-memory），
// 只按 basename 命名会互相覆盖。
function backupDirCopy(point, stamp, label = '') {
  const root = backupRoot();
  fs.mkdirSync(root, { recursive: true });
  const safeLabel = String(label || path.basename(path.dirname(path.dirname(point)))).replace(/[^\w.-]+/g, '_').slice(0, 24);
  const fingerprint = createHash('sha1').update(path.resolve(point)).digest('hex').slice(0, 8);
  const dest = path.join(root, `${stamp}-${safeLabel}-${fingerprint}`);
  fs.cpSync(point, dest, { recursive: true, force: true });
  return dest;
}

function linkKind() {
  return process.platform === 'win32' ? 'junction' : 'dir';
}

function applyLink(target, point) {
  fs.mkdirSync(path.dirname(point), { recursive: true });
  fs.symlinkSync(target, point, linkKind());
}

// 执行一个动作。返回 { ok, detail }。
function applyOne(item, target, stamp, record) {
  try {
    if (item.kind === 'prune') {
      removeLinkAt(item.path);
      record.push({ path: item.path, kind: 'prune', linkTarget: item.linkTarget || null });
      return { ok: true, detail: '已移除冗余链接（本体未动）' };
    }
    if (item.kind === 'link' || item.kind === 'relink') {
      if (item.kind === 'relink') removeLinkAt(item.path);
      applyLink(target.real, item.path);
      record.push({ path: item.path, kind: item.kind, linkTarget: item.linkTarget || null });
      return { ok: true, detail: item.kind === 'link' ? '已建立链接' : '已重建链接' };
    }
    if (item.kind === 'copy' || item.kind === 'unlink-copy') {
      if (item.kind === 'unlink-copy') removeLinkAt(item.path);
      copyDeliverablesAtomically(target.dir, item.path, { force: item.downgrade === true });
      record.push({ path: item.path, kind: item.kind, linkTarget: item.linkTarget || null });
      return { ok: true, detail: item.kind === 'copy' ? '已拷贝' : '已由链接改为真实目录拷贝' };
    }
    if (item.kind === 'recopy') {
      const backup = backupDirCopy(item.path, stamp, item.name);
      copyDeliverablesAtomically(target.dir, item.path, { force: item.downgrade === true });
      record.push({ path: item.path, kind: item.kind, backup });
      return { ok: true, detail: `已重拷（旧副本备份：${backup}）` };
    }
    return { ok: false, detail: '未执行的动作' };
  } catch (err) {
    return { ok: false, detail: err && (err.message || err.code) || String(err) };
  }
}

// 落盘执行。只做计划里已经判定好的动作，不重新判定（避免预演与执行之间口径漂移）。
export function applyRepair(plan) {
  const stamp = nowStamp().replace(/[:T]/g, '-');
  const record = [];
  const results = [];
  for (const item of plan.actions) {
    if (item.needsForce || (item.downgrade && !plan.downgradeForce)) {
      results.push({ item, ok: false, skipped: true, detail: item.needsForce ? '需显式确认（--force-own）' : '降级覆盖需显式确认（--force）' });
      continue;
    }
    const r = applyOne(item, plan.target, stamp, record);
    results.push({ item, ...r });
  }
  // 回执落盘：删了什么、备份在哪，30 天内可回滚
  const root = backupRoot();
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, `repair-${stamp}.json`),
      `${JSON.stringify({ at: stamp, target: plan.target.dir, record }, null, 2)}\n`, 'utf8');
  } catch { /* 回执写不了不影响修复结果 */ }
  return { results, record, stamp };
}

// ---------- 命令层 ----------

const KIND_LABEL = {
  link: '建链接', copy: '拷贝', relink: '改链接', recopy: '重拷', 'unlink-copy': '改为拷贝', prune: '移除冗余链接',
};

export function cmdInstallRepair(args = {}, opts = {}) {
  const plan = planRepair(args);
  const dry = !args.flags?.yes || !!args.flags?.['dry-run'];
  console.log(opts.title || 'kom install --repair — 部署修复（把技能安装点收敛到同一个目标）');
  ok(`修复目标：${plan.target.dir}${plan.target.explicit ? '（--target 指定）' : '（当前运行这份本体）'}`);
  if (plan.force.set.size || plan.force.all) {
    info(`已授权强制处理：${plan.force.all ? '全部「另一份 keep-one-memory 拷贝」指向项' : `${plan.force.set.size} 条指定路径`}`);
  }
  if (plan.downgradeForce) info('已授权降级覆盖（--force）：安装点比来源新的项会被回退到当前来源的版本');
  if (!plan.items.length) {
    info('没有已登记宿主的安装点需要处理');
  }
  for (const item of plan.items) {
    if (item.kind === 'none') { info(`${item.name}：无需处理（${item.reason}）→ ${item.path}`); continue; }
    if (item.kind === 'skip') { warn(`${item.name}：跳过（${item.reason}）→ ${item.path}`); continue; }
    if (item.needsForce) {
      warn(`${item.name}：${KIND_LABEL[item.kind]}需显式确认${item.downgrade ? '，且会降级' : ''}（${item.reason}）→ ${item.path}`);
      info(`  确认后可执行：kom install --repair --yes --force-own "${item.path}"${item.downgrade ? ' --force' : ''}`);
      continue;
    }
    if (item.downgrade && !plan.downgradeForce) {
      warn(`${item.name}：${KIND_LABEL[item.kind]}会降级（${item.reason}）→ ${item.path}`);
      info('  确认回退旧版可执行：kom install --repair --yes --force');
      continue;
    }
    info(`${item.name}：将${KIND_LABEL[item.kind]}（${item.reason}）→ ${item.path}`);
  }
  for (const point of plan.unregistered) {
    warn(`${point.name}：未登记目录里的技能副本，只报告不动盘 → ${point.path}`);
    info(`  如需纳入维护：kom editors register "${path.dirname(path.dirname(point.path))}"，再重跑本命令`);
  }
  if (plan.blocked.length) {
    console.log(`# 共 ${plan.actions.length} 项待处理，其中 ${plan.blocked.length} 项需逐条确认`);
  } else {
    console.log(`# 共 ${plan.actions.length} 项待处理`);
  }
  if (dry) {
    info('--dry-run（未加 --yes）：本次没有写入任何文件');
    return { plan, applied: false };
  }
  const { results } = applyRepair(plan);
  const failed = results.filter(r => !r.ok && !r.skipped);
  for (const r of results) {
    if (r.skipped) { warn(`${r.item.name}：未处理（${r.detail}）`); continue; }
    if (r.ok) ok(`${r.item.name}：${r.detail} → ${r.item.path}`);
    else warn(`${r.item.name}：失败（${r.detail}）→ ${r.item.path}`);
  }
  console.log(`# 落盘完成：成功 ${results.filter(r => r.ok).length} 项，失败 ${failed.length} 项`);
  if (failed.length) process.exitCode = 1;
  // 指针同步：修完链接、指针还指旧脚本等于白修——repair 默认带 wire（--no-wire 是逃生口）。
  if (!args.flags?.['no-wire']) {
    console.log('# 指针（wire）');
    wireGlobal({ flags: { ...(args.flags || {}) } }, { cliDir: plan.target.dir, rewrite: true });
  } else {
    info('--no-wire：未改写指针块（指针可能仍指向旧脚本）');
  }
  return { plan, applied: true, results };
}
