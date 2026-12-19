// build-skill.mjs — 标准安装包：dist/skill/ 单一目录 + 清单
//
// 为什么要有它：仓库根目录有 148MB（docs、自测、.git、.scratch），而宿主真正需要的只有
// 「SKILL.md + config.defaults.json + package.json + scripts/**.mjs + references/**.md + templates/**」
// 这一小撮交付物。以前每次安装都要现场遍历仓库筛一遍，拷贝安装点还要再哈希比对一次；
// 装多了、仓库大了，这套动作既慢又容易两边口径漂移。
//
// 现在：`kom build` 把交付物铺成 dist/skill/ 一个自包含目录，并写 dist/skill.manifest.json。
// 之后的 junction / 拷贝安装都以它为源，doctor 也按它比对——「装的是哪一份」只有一个答案。
//
// 兼容：dist 不存在或与仓库不一致时，一切退回「仓库整目录」旧行为，不会让安装失败；
// 已指向仓库本体的老 junction 继续算合法接入（doctor 仍报 junction/本体）。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { SKILL_DIR, fail, info, ok, readText, warn, writeText } from './base.mjs';
import { assertReadableDeliverables, copyDeliverablesAtomically, dirManifest, listDeliverables } from './deliverable.mjs';

// 安装包根目录。KOM_DIST_DIR 只为自测/多副本场景留的口子（默认 <技能目录>/dist）。
export function distPaths() {
  const root = process.env.KOM_DIST_DIR
    ? path.resolve(process.env.KOM_DIST_DIR)
    : path.join(SKILL_DIR, 'dist');
  return { root, skill: path.join(root, 'skill'), manifest: path.join(root, 'skill.manifest.json') };
}

function repoVersion() {
  try {
    return JSON.parse(readText(path.join(SKILL_DIR, 'package.json')) || '{}').version || '';
  } catch {
    return '';
  }
}

// 清单指纹：把「相对路径 → 内容哈希」按序压成一条 sha256，两个构建是否同源一眼可辨。
function digestOf(man) {
  const h = createHash('sha256');
  for (const rel of [...man.keys()].sort()) h.update(`${rel}:${man.get(rel)}\n`);
  return h.digest('hex');
}

export function readDistManifest() {
  const { manifest } = distPaths();
  try {
    const raw = JSON.parse(readText(manifest) || 'null');
    return raw && typeof raw === 'object' && raw.files && typeof raw.files === 'object' ? raw : null;
  } catch {
    return null;
  }
}

// dist 状态：missing（没构建过）/ stale（与仓库不一致或版本对不上）/ fresh（可当基准）。
// 「fresh」的判据是逐文件比哈希，不是比时间戳：只要仓库任何一份交付物改了、多了、少了，
// 就必须重新构建，否则 junction 到 dist 的宿主会静默用旧内容（这比不构建更危险）。
export function distState() {
  const cached = distCache;
  if (cached && Date.now() - cached.at < 750) return cached.value;
  const value = computeDistState();
  distCache = { at: Date.now(), value };
  return value;
}

let distCache = null;

function computeDistState() {
  const { skill } = distPaths();
  const meta = readDistManifest();
  let skillExists = false;
  try { skillExists = fs.statSync(skill).isDirectory(); } catch { /* 未构建 */ }
  if (!meta || !skillExists) {
    return { status: 'missing', detail: meta ? '清单在但目录缺失（重建：kom build）' : '尚未构建（kom build）', meta: null, dir: skill, version: repoVersion() };
  }
  const repo = dirManifest(SKILL_DIR);
  const dist = dirManifest(skill);
  const problems = [];
  if (repo.unreadable.length) problems.push(`仓库有 ${repo.unreadable.length} 个交付物不可读`);
  if (dist.unreadable.length) problems.push(`安装包有 ${dist.unreadable.length} 个交付物不可读`);
  const missing = [...repo.man.keys()].filter(rel => !dist.man.has(rel));
  const extra = [...dist.man.keys()].filter(rel => !repo.man.has(rel));
  const differ = [...repo.man.keys()].filter(rel => dist.man.has(rel) && dist.man.get(rel) !== repo.man.get(rel));
  if (missing.length) problems.push(`缺 ${missing.length} 个（${missing.slice(0, 3).join('、')}${missing.length > 3 ? ' …' : ''}）`);
  if (extra.length) problems.push(`多 ${extra.length} 个（${extra.slice(0, 3).join('、')}${extra.length > 3 ? ' …' : ''}）`);
  if (differ.length) problems.push(`异 ${differ.length} 个（${differ.slice(0, 3).join('、')}${differ.length > 3 ? ' …' : ''}）`);
  const want = repoVersion();
  if (meta.version !== want) problems.push(`版本 v${meta.version || '?'} ≠ 仓库 v${want || '?'}`);
  if (problems.length) {
    return { status: 'stale', detail: problems.join('；'), meta, dir: skill, version: want, counts: { missing: missing.length, extra: extra.length, differ: differ.length } };
  }
  return { status: 'fresh', detail: '', meta, dir: skill, version: want, counts: { missing: 0, extra: 0, differ: 0 } };
}

export function invalidateDistCache() {
  distCache = null;
}

// 构建：暂存后整目录换入（不做增量——增量会留下仓库已删掉的旧文件；换入失败保留旧包）。
export function buildSkillDist() {
  const { root, skill, manifest } = distPaths();
  assertReadableDeliverables(SKILL_DIR);
  fs.mkdirSync(root, { recursive: true });
  copyDeliverablesAtomically(SKILL_DIR, skill, { allowIncomplete: true, force: true });
  const scan = dirManifest(skill);
  const count = scan.man.size;
  if (scan.unreadable.length) {
    throw new Error(`构建后仍有 ${scan.unreadable.length} 个交付物不可读：${scan.unreadable.slice(0, 4).join('、')}`);
  }
  const meta = {
    schema: 1,
    version: repoVersion(),
    builtAt: new Date().toISOString(),
    count: scan.man.size,
    digest: digestOf(scan.man),
    files: Object.fromEntries([...scan.man.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))),
  };
  writeText(manifest, `${JSON.stringify(meta, null, 2)}\n`);
  invalidateDistCache();
  return { root, dir: skill, manifest, meta, count };
}

// 安装源：dist 新鲜就用它，否则退回仓库整目录（旧行为，保证 dist 没建也能装）。
// 注意：调用方不要在两个地方各调一次再比较——构建后清单会变，同一次命令里应取一次。
export function skillSourceDir() {
  return distState().status === 'fresh' ? distPaths().skill : SKILL_DIR;
}

export function cmdBuild(args) {
  const check = !!args.flags.check;
  const state = distState();
  if (check) {
    if (state.status === 'fresh') {
      ok(`dist/skill 可用于安装（${state.meta.count} 个交付物 · v${state.meta.version} · ${String(state.meta.digest).slice(0, 12)}）`);
      return;
    }
    fail(`dist/skill 不可用：${state.detail} → 先跑 kom build`);
  }
  const built = buildSkillDist();
  ok(`已构建标准安装包：dist/skill（${built.count} 个交付物 · v${built.meta.version || '?'}）`);
  info(`清单：${path.relative(SKILL_DIR, built.manifest) || built.manifest}（指纹 ${built.meta.digest.slice(0, 12)}）`);
  const files = listDeliverables(SKILL_DIR);
  info(`覆盖 ${files.length} 个交付物；仓库其余文件（docs / 自测 / .git / .scratch）不进安装包`);
  const after = distState();
  if (after.status !== 'fresh') warn(`构建后复查未通过：${after.detail}`);
  else info('接下来：kom install --link 与 kom console 的链接/拷贝计划都以 dist/skill 为源，kom doctor 也按它比对');
}
