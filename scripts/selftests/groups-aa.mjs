// 2026-12-02 审查阶段一：交付物完整性、目标类型与拷贝事务。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { assert, group, KOM, KOM_DIR_FOR_TEST, sandbox } from '../selftest-harness.mjs';
import { SKILL_DIR, removeTreeSafe } from '../lib/base.mjs';
import { copyDeliverablesAtomically, dirManifest, listDeliverables, manifestsEqual } from '../lib/deliverable.mjs';
import { buildSkillDist } from '../lib/build-skill.mjs';
import { applySkillCopy, inspectSkillInstall, skillCopyPlan } from '../lib/install.mjs';
import { assertHostChangesCurrent, applyHostChange } from '../lib/host-write.mjs';

// 宿主事务会往 GLOBAL_HOME/local 写备份：用子进程 + 沙箱 KOM_HOME 跑，避免直接 import 时
// GLOBAL_HOME 固定成真实用户目录而把测试备份写进真实全局层。
function runHostChanges(homeDir, changes) {
  const moduleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'host-write.mjs')).href;
  const code = `const { applyHostChanges } = await import(${JSON.stringify(moduleUrl)});\n`
    + `applyHostChanges(${JSON.stringify(changes)}, { plans: ['selftest'], label: 'selftest' });`;
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: KOM_DIR_FOR_TEST, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: homeDir, KOM_TOOLS_HOME: homeDir },
  });
}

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

  // P0 回归：junction 删除/重定向/回滚不抛 ERR_FS_EISDIR，递归删除不穿透链接伤外部目录；
  // 自有链接覆盖为真实目录时只拆备份链接、不清空链接指向的源目录。
  // 所有链接目标均在本沙箱内，收尾用 removeTreeSafe 清理，防止测试清理代码自身触发穿透。
  {
    const j = box('p0-junction');
    const home = path.join(j.dir, 'sandbox-home');
    fs.mkdirSync(home, { recursive: true });
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    const external = path.join(j.dir, 'external');
    fs.mkdirSync(path.join(external, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(external, 'KEEP.md'), 'external-keep');
    fs.writeFileSync(path.join(external, 'sub', 'DEEP.txt'), 'deep-keep');
    const extIntact = () => fs.readFileSync(path.join(external, 'KEEP.md'), 'utf8') === 'external-keep'
      && fs.readFileSync(path.join(external, 'sub', 'DEEP.txt'), 'utf8') === 'deep-keep';

    for (const rollback of [false, true]) {
      const tree = path.join(j.dir, rollback ? 'rollback-tree' : 'delete-tree');
      fs.mkdirSync(tree, { recursive: true });
      fs.writeFileSync(path.join(tree, 'SELF.md'), 'self');
      fs.symlinkSync(external, path.join(tree, 'LINK'), linkType);
      let threw = false;
      try {
        if (rollback) {
          const r = runHostChanges(home, [{ type: 'dir-delete', target: tree }, { type: 'unknown', target: tree }]);
          threw = r.status !== 0;
        } else {
          applyHostChange({ type: 'dir-delete', target: tree });
        }
      } catch { threw = true; }
      assert(`P0 ${rollback ? 'dir-delete 回滚触发拒收' : 'dir-delete 正常完成'}`, rollback ? threw : !threw);
      assert(`P0 ${rollback ? 'dir-delete 回滚' : 'dir-delete'} 不穿透树内 junction 删外部文件`, extIntact());
      if (rollback) {
        assert('P0 dir-delete 回滚完整恢复目录与链接', fs.lstatSync(path.join(tree, 'LINK')).isSymbolicLink()
          && fs.readFileSync(path.join(tree, 'SELF.md'), 'utf8') === 'self');
      } else {
        assert('P0 dir-delete 移除目标目录本身', !fs.existsSync(tree));
      }
    }

    const oldTarget = path.join(j.dir, 'old-target');
    const newTarget = path.join(j.dir, 'new-target');
    fs.mkdirSync(oldTarget, { recursive: true });
    fs.mkdirSync(newTarget, { recursive: true });
    fs.writeFileSync(path.join(oldTarget, 'OLD.txt'), 'old');
    const repointLink = path.join(j.dir, 'repoint-link');
    fs.symlinkSync(oldTarget, repointLink, linkType);
    const repoint = runHostChanges(home, [{ type: 'link-repoint', target: repointLink, source: newTarget, beforeLink: fs.readlinkSync(repointLink), beforeReal: oldTarget }]);
    assert('P0 link-repoint 替换 junction 且不碰旧目标', repoint.status === 0 && fs.realpathSync(repointLink) === fs.realpathSync(newTarget)
      && fs.readFileSync(path.join(oldTarget, 'OLD.txt'), 'utf8') === 'old', repoint.stderr);

    const createThenFail = path.join(j.dir, 'create-then-fail');
    const createRolledBack = runHostChanges(home, [{ type: 'link-create', target: createThenFail, source: external }, { type: 'unknown', target: j.dir }]).status !== 0;
    assert('P0 link-create 失败回滚拆掉新建 junction 不留残留', createRolledBack && !fs.existsSync(createThenFail) && extIntact());

    applyHostChange({ type: 'link-delete', target: repointLink });
    assert('P0 link-delete 只拆 junction 不删目标目录内容', !fs.existsSync(repointLink) && fs.existsSync(newTarget) && extIntact());

    const srcCopy = path.join(j.dir, 'src-skill');
    miniSource({ skill: srcCopy });
    const srcKeep = fs.readFileSync(path.join(srcCopy, 'scripts', 'kom.mjs'), 'utf8');
    const linkTarget = path.join(j.dir, 'skill-link');
    fs.symlinkSync(srcCopy, linkTarget, linkType);
    copyDeliverablesAtomically(srcCopy, linkTarget, { force: true });
    assert('P0 自有链接原地换真实目录拷贝成功', !fs.lstatSync(linkTarget).isSymbolicLink()
      && manifestsEqual(dirManifest(srcCopy), dirManifest(linkTarget)));
    assert('P0 自有链接换拷贝不清空链接指向的源目录', fs.readFileSync(path.join(srcCopy, 'scripts', 'kom.mjs'), 'utf8') === srcKeep);
    assert('P0 换入后不残留 staging 或 .old 备份', !fs.readdirSync(j.dir).some(n => n.includes('staging-') || n.endsWith('.old')));
    const roDir = path.join(j.dir, 'readonly-tree');
    fs.mkdirSync(roDir, { recursive: true });
    const roFile = path.join(roDir, 'ro.txt');
    fs.writeFileSync(roFile, 'readonly');
    fs.chmodSync(roFile, 0o444);
    applyHostChange({ type: 'dir-delete', target: roDir });
    assert('P0 dir-delete 可删除含只读文件的目录', !fs.existsSync(roDir));
    removeTreeSafe(j.dir);
  }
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

  // R2：旧副本备份清理失败不再静默——注入删除器让 .old 删不掉，断言 stderr 有提示、原语仍返回成功、目标已是新副本
  const s2 = box('r2-hint');
  miniSource(s2);
  fs.mkdirSync(path.join(s2.target, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(s2.target, 'scripts', 'kom.mjs'), '// OLD\n');
  const warns = [];
  const realErr = process.stderr.write;
  process.stderr.write = function (chunk) { warns.push(String(chunk)); return true; };
  let ok = false;
  try {
    copyDeliverablesAtomically(s2.skill, s2.target, {
      removeTree: (p) => {
        if (String(p).endsWith('.old')) { const e = new Error('EBUSY: injected 删不掉'); e.code = 'EBUSY'; throw e; }
        removeTreeSafe(p);
      },
    });
    ok = true;
  } finally { process.stderr.write = realErr; }
  const allWarn = warns.join('');
  assert('R2 旧副本清理失败走 stderr 提示', /未能清理/.test(allWarn) && allWarn.includes('.old'), allWarn);
  assert('R2 清理失败仍返回成功且新副本生效', ok && manifestsEqual(dirManifest(s2.skill), dirManifest(s2.target)));
  removeTreeSafe(s2.dir);

  // R2：`kom build` 换入前清扫同目录过期 .old（超 10 分钟阈值），未超龄的不动；无 .old 配对的残留暂存同尺清，
  // 有 .old 配对（由 .old 侧按年龄回收）的不动；构建产物完整
  const env2 = sandbox();
  const distRoot = path.join(env2.dir, 'dist');
  fs.mkdirSync(distRoot, { recursive: true });
  const oldB = path.join(distRoot, '.skill-staging-OLD1.old');
  const youngB = path.join(distRoot, '.skill-staging-YOUNG1.old');
  const orphan = path.join(distRoot, '.skill-staging-ORPHAN1');
  const paired = path.join(distRoot, '.skill-staging-PAIR1');
  const pairedOld = `${paired}.old`;
  for (const d of [oldB, youngB, orphan, paired, pairedOld]) { fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'x.txt'), 'x'); }
  const past = new Date(Date.now() - 11 * 60 * 1000);
  for (const d of [oldB, orphan, paired]) fs.utimesSync(d, past, past);
  const br = spawnSync(process.execPath, [KOM, 'build'], {
    cwd: env2.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: env2.home, KOM_TOOLS_HOME: env2.tools, KOM_DIST_DIR: distRoot },
  });
  assert('R2 build 子进程成功', br.status === 0, br.stdout + br.stderr);
  assert('R2 过期旧副本备份被清扫', !fs.existsSync(oldB));
  assert('R2 未超龄旧副本备份保留', fs.existsSync(youngB));
  assert('R2 过期无配对残留暂存被清扫', !fs.existsSync(orphan));
  assert('R2 有 .old 配对的暂存保留（由 .old 侧按年龄回收）', fs.existsSync(paired) && fs.existsSync(pairedOld));
  assert('R2 构建产物完整', fs.existsSync(path.join(distRoot, 'skill', 'scripts', 'kom.mjs')));
  removeTreeSafe(distRoot);

  // R2：换入前清扫自身失败要可见——注入删除器让过期的 .old 删不掉：stderr 提示、原语仍成功、新副本生效、.old 仍在
  const s3 = box('r2-sweep-hint');
  miniSource(s3);
  const staleOld = path.join(s3.dir, '.target-staging-EXPIRED1.old');
  fs.mkdirSync(staleOld, { recursive: true });
  fs.writeFileSync(path.join(staleOld, 'x.txt'), 'x');
  const pastSweep = new Date(Date.now() - 11 * 60 * 1000);
  fs.utimesSync(staleOld, pastSweep, pastSweep);
  const warns3 = [];
  const realErr3 = process.stderr.write;
  process.stderr.write = function (chunk) { warns3.push(String(chunk)); return true; };
  let ok3 = false;
  try {
    copyDeliverablesAtomically(s3.skill, s3.target, {
      removeTree: (p) => {
        if (path.basename(String(p)) === '.target-staging-EXPIRED1.old') {
          const e = new Error('EBUSY: injected 清扫删不掉'); e.code = 'EBUSY'; throw e;
        }
        removeTreeSafe(p);
      },
    });
    ok3 = true;
  } finally { process.stderr.write = realErr3; }
  const sweepWarn = warns3.join('');
  assert('R2 清扫失败走 stderr 提示且不中断换入',
    ok3 && /清扫/.test(sweepWarn) && sweepWarn.includes('.target-staging-EXPIRED1.old'), sweepWarn);
  assert('R2 清扫失败仍换入新副本且过期 .old 仍在',
    manifestsEqual(dirManifest(s3.skill), dirManifest(s3.target)) && fs.existsSync(staleOld), sweepWarn);
  removeTreeSafe(s3.dir);

  // R2：不注入失败时过期 .old 被正常清扫，且不出清扫失败提示
  const s4 = box('r2-sweep-ok');
  miniSource(s4);
  const staleOld4 = path.join(s4.dir, '.target-staging-EXPIRED2.old');
  fs.mkdirSync(staleOld4, { recursive: true });
  fs.writeFileSync(path.join(staleOld4, 'x.txt'), 'x');
  fs.utimesSync(staleOld4, pastSweep, pastSweep);
  const warns4 = [];
  const realErr4 = process.stderr.write;
  process.stderr.write = function (chunk) { warns4.push(String(chunk)); return true; };
  try { copyDeliverablesAtomically(s4.skill, s4.target); } finally { process.stderr.write = realErr4; }
  assert('R2 清扫成功无失败提示且 .old 被清', !warns4.join('').includes('清扫') && !fs.existsSync(staleOld4), warns4.join(''));
  removeTreeSafe(s4.dir);

  // R2：清扫不动非目录的同名暂存项；链接形态的 .old 只拆链接、不跟随到链接目标
  const env3 = sandbox();
  const distRoot3 = path.join(env3.dir, 'dist');
  fs.mkdirSync(distRoot3, { recursive: true });
  const notDir = path.join(distRoot3, '.skill-staging-FILE1');
  fs.writeFileSync(notDir, 'keep-file');
  const pastLink = new Date(Date.now() - 11 * 60 * 1000);
  fs.utimesSync(notDir, pastLink, pastLink);
  const extDir = path.join(env3.dir, 'ext-target');
  fs.mkdirSync(extDir, { recursive: true });
  fs.writeFileSync(path.join(extDir, 'keep.txt'), 'ext-keep');
  const linkOld = path.join(distRoot3, '.skill-staging-LINK1.old');
  fs.symlinkSync(extDir, linkOld, process.platform === 'win32' ? 'junction' : 'dir');
  fs.lutimesSync(linkOld, pastLink, pastLink);
  const br3 = spawnSync(process.execPath, [KOM, 'build'], {
    cwd: env3.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: env3.home, KOM_TOOLS_HOME: env3.tools, KOM_DIST_DIR: distRoot3 },
  });
  assert('R2 非目录同名暂存项不被清扫（子进程成功）',
    br3.status === 0 && fs.existsSync(notDir) && fs.readFileSync(notDir, 'utf8') === 'keep-file', br3.stdout + br3.stderr);
  assert('R2 链接形态 .old 只拆链接且不跟随清空目标',
    !fs.existsSync(linkOld) && fs.existsSync(path.join(extDir, 'keep.txt'))
    && fs.readFileSync(path.join(extDir, 'keep.txt'), 'utf8') === 'ext-keep', br3.stdout + br3.stderr);
  removeTreeSafe(distRoot3);
  removeTreeSafe(extDir);
}

export const groups = [{ n: 165, fn: G165 }, { n: 166, fn: G166 }, { n: 167, fn: G167 }];
