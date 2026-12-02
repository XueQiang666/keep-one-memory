// 2026-12-02 审查阶段一：交付物完整性、目标类型与拷贝事务。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { assert, group, KOM, KOM_DIR_FOR_TEST, sandbox } from '../selftest-harness.mjs';
import { SKILL_DIR } from '../lib/base.mjs';
import { copyDeliverablesAtomically, dirManifest, listDeliverables, manifestsEqual } from '../lib/deliverable.mjs';
import { buildSkillDist } from '../lib/build-skill.mjs';
import { applySkillCopy, inspectSkillInstall, skillCopyPlan } from '../lib/install.mjs';
import { assertHostChangesCurrent, applyHostChange } from '../lib/host-write.mjs';

function box(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kom-${prefix}-`));
  return { dir, skill: path.join(dir, 'skill'), target: path.join(dir, 'target'), dist: path.join(dir, 'dist') };
}

function miniSource(s) {
  fs.mkdirSync(path.join(s.skill, 'scripts', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(s.skill, 'scripts', 'kom.mjs'), '// kom\n');
  fs.writeFileSync(path.join(s.skill, 'scripts', 'lib', 'x.mjs'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(s.skill, 'SKILL.md'), '# skill\n');
}

function failReaddirOn(match, fn) {
  const real = fs.readdirSync;
  fs.readdirSync = function (p, ...rest) {
    if (String(p).replace(/\\/g, '/').includes(match)) {
      const err = new Error(`EIO: ${match}`);
      err.code = 'EIO';
      throw err;
    }
    return real.call(fs, p, ...rest);
  };
  try { return fn(); } finally { fs.readdirSync = real; }
}

function G165() {
  group('CR-007 交付物目录读取失败不得漏计');

  const s = box('cr007');
  miniSource(s);
  const scan = failReaddirOn('/scripts/lib', () => dirManifest(s.skill));
  assert('CR-007 子目录读取失败进入 unreadable', scan.unreadable.includes('scripts/lib'), scan.unreadable.join(','));
  const missing = box('cr007-missing');
  miniSource(missing);
  fs.rmSync(path.join(missing.skill, 'scripts', 'lib'), { recursive: true });
  assert('CR-007 不可读目录不能与缺失目录判等', !manifestsEqual(scan, dirManifest(missing.skill)));

  let listed = false;
  try { failReaddirOn('/scripts/lib', () => { listed = listDeliverables(s.skill); }); } catch { /* 严格清单应抛错 */ }
  assert('CR-007 listDeliverables 遇目录失败必须抛错', listed === false);

  fs.mkdirSync(s.dist, { recursive: true });
  fs.mkdirSync(path.join(s.dist, 'skill'), { recursive: true });
  fs.writeFileSync(path.join(s.dist, 'skill', 'old.txt'), 'old');
  const oldDist = process.env.KOM_DIST_DIR;
  process.env.KOM_DIST_DIR = s.dist;
  let built = false;
  try {
    failReaddirOn(`${SKILL_DIR.replace(/\\/g, '/')}/scripts/lib`, () => { built = buildSkillDist(); });
  } catch { /* 旧实现会吞错并成功 */ } finally {
    if (oldDist === undefined) delete process.env.KOM_DIST_DIR;
    else process.env.KOM_DIST_DIR = oldDist;
  }
  assert('CR-007 源目录不可读时构建失败', built === false);
  assert('CR-007 构建失败保留旧安装包', fs.existsSync(path.join(s.dist, 'skill', 'old.txt')));
  fs.rmSync(s.dir, { recursive: true, force: true });
  fs.rmSync(missing.dir, { recursive: true, force: true });
}

function G166() {
  group('CR-001 普通文件占用不得被控制台覆盖');

  const s = box('cr001');
  miniSource(s);
  fs.mkdirSync(s.target, { recursive: true });
  fs.rmSync(s.target, { recursive: true });
  fs.writeFileSync(s.target, 'USER DATA');
  const host = { dir: s.dir, skillSub: 'skills', skillMode: 'copy' };
  const target = path.join(s.dir, 'skills', 'keep-one-memory');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.rmSync(s.target, { force: true });
  fs.writeFileSync(target, 'USER DATA');

  const state = inspectSkillInstall(host, true);
  assert('CR-001 普通文件占用判为 bad', state.tone === 'bad', JSON.stringify(state));
  const plan = skillCopyPlan(host);
  assert('CR-001 普通文件占用不生成修复', !plan.changed && plan.targets.every(row => !row.changed), JSON.stringify(plan));

  const change = { type: 'dir-copy', target, source: s.skill, beforeStat: 'identity' };
  let blocked = false;
  try { assertHostChangesCurrent([change]); } catch { blocked = true; }
  assert('CR-001 应用前拒绝普通文件', blocked);
  blocked = false;
  try { applyHostChange(change); } catch { blocked = true; }
  assert('CR-001 应用层拒绝普通文件', blocked);
  assert('CR-001 普通文件内容保持不变', fs.readFileSync(target, 'utf8') === 'USER DATA');

  // 目录读取失败同样不是“拷贝过期”，不能生成覆盖计划。
  fs.rmSync(target, { force: true });
  fs.mkdirSync(path.join(target, 'scripts', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(target, 'scripts', 'kom.mjs'), '// old\n');
  const old = fs.readdirSync;
  fs.readdirSync = function (p, ...rest) {
    if (String(p).replace(/\\/g, '/') === `${target.replace(/\\/g, '/')}/scripts/lib`) throw new Error('EIO');
    return old.call(fs, p, ...rest);
  };
  let unreadableState;
  try { unreadableState = inspectSkillInstall(host, true); } finally { fs.readdirSync = old; }
  assert('CR-007 安装点不可读不得判为拷贝过期', unreadableState.tone === 'bad' && unreadableState.label !== '拷贝过期', JSON.stringify(unreadableState));
  fs.rmSync(s.dir, { recursive: true, force: true });
}

function G167() {
  group('CR-004 拷贝暂存失败保留旧副本且可重试');

  const s = box('cr004');
  miniSource(s);
  fs.mkdirSync(path.join(s.target, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(s.target, 'scripts', 'kom.mjs'), '// OLD\n');
  const realCopy = fs.copyFileSync;
  fs.copyFileSync = function (from, to, ...rest) {
    if (String(to).includes('target-staging-')) {
      const err = new Error('EIO: injected copy failure');
      err.code = 'EIO';
      throw err;
    }
    return realCopy.call(fs, from, to, ...rest);
  };
  let failed = false;
  try { copyDeliverablesAtomically(s.skill, s.target); } catch { failed = true; } finally { fs.copyFileSync = realCopy; }
  assert('CR-004 复制失败向上抛出', failed);
  assert('CR-004 复制失败旧副本可用', fs.readFileSync(path.join(s.target, 'scripts', 'kom.mjs'), 'utf8') === '// OLD\n');

  const realRename = fs.renameSync;
  fs.renameSync = function (from, to) {
    if (String(from).includes('target-staging-') && !String(from).endsWith('.old') && String(to) === s.target) throw new Error('EEXIST: injected rename failure');
    return realRename.call(fs, from, to);
  };
  failed = false;
  try { copyDeliverablesAtomically(s.skill, s.target); } catch { failed = true; } finally { fs.renameSync = realRename; }
  assert('CR-004 换入失败向上抛出', failed);
  assert('CR-004 换入失败恢复旧副本', fs.readFileSync(path.join(s.target, 'scripts', 'kom.mjs'), 'utf8') === '// OLD\n');

  copyDeliverablesAtomically(s.skill, s.target);
  assert('CR-004 重试成功且内容完整', manifestsEqual(dirManifest(s.skill), dirManifest(s.target)));
  assert('CR-004 不残留暂存目录', !fs.readdirSync(s.dir).some(name => name.includes('staging-')));

  const host = { dir: s.dir, skillSub: 'skills', skillMode: 'copy' };
  applySkillCopy(host, s.target);
  assert('CR-004 直接安装复用原子原语', manifestsEqual(dirManifest(SKILL_DIR), dirManifest(s.target)));
  fs.rmSync(s.dir, { recursive: true, force: true });

  const env = sandbox();
  fs.mkdirSync(path.join(env.tools, '.codearts'), { recursive: true });
  const target = path.join(env.tools, '.codearts', 'skills', 'keep-one-memory');
  fs.mkdirSync(path.join(target, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(target, 'scripts', 'kom.mjs'), '// OLD INSTALL\n');
  const probe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftests', 'fixtures', 'install-copy-failure.cjs');
  const result = spawnSync(process.execPath, ['--require', probe, KOM, 'install', '--link'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      KOM_HOME: env.home,
      KOM_TOOLS_HOME: env.tools,
      KOM_TEST_FAIL_COPY_TARGET: 'keep-one-memory-staging-',
      KOM_DIST_DIR: path.join(env.dir, 'absent-dist'),
    },
  });
  assert('CR-004 install 任一目标失败退出非零', result.status !== 0, result.stdout + result.stderr);
  assert('CR-004 install 汇总失败目标', (result.stdout + result.stderr).includes('技能目标接入失败'), result.stdout + result.stderr);
  assert('CR-004 install 失败保留旧副本', fs.readFileSync(path.join(target, 'scripts', 'kom.mjs'), 'utf8') === '// OLD INSTALL\n');
}

export const groups = [{ n: 165, fn: G165 }, { n: 166, fn: G166 }, { n: 167, fn: G167 }];
