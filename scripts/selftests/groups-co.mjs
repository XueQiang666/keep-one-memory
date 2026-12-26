// groups-co.mjs — 组 281：C3 目标安全判定与宿主写事务收成一个 module
// 1) 源码形态：pathIdentity 单点、覆盖判定共用 classifyOverwriteTarget、hooks 不再自回滚、
//    console 哈希走共享函数、wire 去重进事务；
// 2) 判定矩阵：不存在 / 自有链接 / 指向别处链接 / 非目录 / 非 kom 拷贝 / 身份不符（错误类型与文案不变）；
// 3) 事务：verify 失败走同一条回滚路径、回滚失败逐项上报、rollbackNote 定制文案；
// 4) 计划哈希：固定夹具哈希不变、新增字段自动覆盖、运行字段不进哈希。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, read, sandbox, write } from '../selftest-harness.mjs';
import { classifyOverwriteTarget, pathIdentity } from '../lib/target-safety.mjs';
import { assertHostChangesCurrent, hashChanges, pathIdentity as hostPathIdentity } from '../lib/host-write.mjs';
import { copyDeliverablesAtomically, dirManifest } from '../lib/deliverable.mjs';

const libText = (f) => read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';
const libUrl = (f) => pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)).href;
const linkDir = (target, link) => fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
const fingerprint = (dir) => {
  const scan = dirManifest(dir);
  return { unreadable: scan.unreadable.length > 0, hasEntry: scan.man.has('scripts/kom.mjs') };
};

function G281() {
  group('C3 目标安全判定与宿主写事务');

  // ① 源码形态
  const libDir = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
  const libFiles = fs.readdirSync(libDir).filter(f => f.endsWith('.mjs'));
  const pathIdDefs = libFiles.filter(f => /(?:^|\n)\s*(?:export\s+)?function\s+pathIdentity\s*\(/.test(libText(f)));
  assert('281 pathIdentity 只有一份实现（target-safety）',
    pathIdDefs.length === 1 && pathIdDefs[0] === 'target-safety.mjs', pathIdDefs.join('、'));
  const hostSrc = libText('host-write.mjs');
  const deliverableSrc = libText('deliverable.mjs');
  const consoleSrc = libText('console.mjs');
  const hooksSrc = libText('hooks.mjs');
  const wireSrc = libText('wire.mjs');
  const safetySrc = libText('target-safety.mjs');
  assert('281 host-write 保留 pathIdentity 导出兼容',
    /export\s*\{\s*pathIdentity\s*\}/.test(hostSrc) && /from\s+['"]\.\/target-safety\.mjs['"]/.test(hostSrc), '');
  assert('281 覆盖判定共用 classifyOverwriteTarget',
    /classifyOverwriteTarget\(/.test(hostSrc) && /classifyOverwriteTarget\(/.test(deliverableSrc)
      && !/function\s+pathIdentity\s*\(/.test(deliverableSrc)
      && !/function\s+classifyOverwriteTarget\s*\(/.test(hostSrc + deliverableSrc), '');
  assert('281 target-safety 不依赖命令层/交付物模块（无环）',
    !/from\s+['"]\.\/(deliverable|host-write|console|hooks|wire)\.mjs['"]/.test(safetySrc), '');
  assert('281 hooks 不再自己回滚，回读校验走 verify',
    !/rollbackHostChanges\s*\(/.test(hooksSrc) && /verify:\s*\(\)\s*=>/.test(hooksSrc) && /rollbackNote/.test(hooksSrc)
      && hooksSrc.includes('；已恢复原配置') && hooksSrc.includes('；回滚旧配置失败：'), '');
  assert('281 console 只调用共享计划哈希',
    !/function\s+hashChanges\s*\(/.test(consoleSrc)
      && /import\s*\{[^}]*\bhashChanges\b[^}]*\}\s*from\s*['"]\.\/host-write\.mjs['"]/.test(consoleSrc), '');
  assert('281 wire 去重写入逐项并入宿主事务',
    /applyHostChanges\(\[change\], \{ plans: \['wire-dedup'\]/.test(wireSrc)
      && /type: 'file-delete', target: e\.file/.test(wireSrc)
      && /type: 'file-write', target: e\.file/.test(wireSrc)
      && !wireSrc.includes('fs.rmSync(e.file, { force: true })')
      && !wireSrc.includes('writeText(e.file, next.text)'), '');
  assert('281 rollbackNote 经 opts 传入（不挂错误对象）',
    /rollbackNote:/.test(hooksSrc) && !/err\.rollbackNote/.test(hooksSrc + hostSrc), '');

  // ② 判定矩阵
  const s = sandbox();
  const src = path.join(s.dir, 'src');
  write(path.join(src, 'scripts', 'kom.mjs'), '// kom\n');
  const other = path.join(s.dir, 'other');
  fs.mkdirSync(other, { recursive: true });
  assert('281 不存在 → absent',
    classifyOverwriteTarget(path.join(s.dir, 'missing'), { source: src }).kind === 'absent', '');
  const own = path.join(s.dir, 'own-link');
  linkDir(src, own);
  assert('281 自有链接 → own-link',
    classifyOverwriteTarget(own, { source: src }).kind === 'own-link', '');
  const foreign = path.join(s.dir, 'foreign-link');
  linkDir(other, foreign);
  const fcls = classifyOverwriteTarget(foreign, { source: src });
  assert('281 指向别处链接 → foreign-link', fcls.kind === 'foreign-link' && !!fcls.real, JSON.stringify(fcls));
  const file = path.join(s.dir, 'plain.txt');
  write(file, 'x\n');
  assert('281 非目录 → file', classifyOverwriteTarget(file, { source: src }).kind === 'file', '');
  const notKom = path.join(s.dir, 'not-kom');
  write(path.join(notKom, 'SKILL.md'), '# x\n');
  assert('281 非 kom 拷贝 → not-kom',
    classifyOverwriteTarget(notKom, { source: src, fingerprint }).kind === 'not-kom', '');
  assert('281 allowIncomplete 放行非 kom 拷贝',
    classifyOverwriteTarget(notKom, { source: src, fingerprint, allowIncomplete: true }).kind === 'dir', '');
  const copy = path.join(s.dir, 'copy');
  write(path.join(copy, 'scripts', 'kom.mjs'), '// kom\n');
  const id = pathIdentity(copy);
  assert('281 kom 拷贝 + 身份一致 → dir',
    classifyOverwriteTarget(copy, { source: src, expectedIdentity: id, fingerprint }).kind === 'dir', '');
  assert('281 身份不符 → identity-mismatch',
    classifyOverwriteTarget(copy, { source: src, expectedIdentity: '0:0:0', fingerprint }).kind === 'identity-mismatch', '');
  assert('281 requireIdentity 且预演无身份 → identity-mismatch',
    classifyOverwriteTarget(copy, { source: src, expectedIdentity: null, requireIdentity: true, fingerprint }).kind === 'identity-mismatch', '');
  assert('281 pathIdentity 缺失返回 null 且 host-write 导出同实现',
    pathIdentity(path.join(s.dir, 'nope')) === null && hostPathIdentity(path.join(s.dir, 'nope')) === null
      && hostPathIdentity(copy) === id, '');

  // ③ host-write dir-copy：错误类型（hostConflict 409）与文案不变
  const conflictOf = (changes) => { try { assertHostChangesCurrent(changes); return null; } catch (e) { return e; } };
  const change = (target, extra = {}) => ({ type: 'dir-copy', target, source: src, before: '', after: '', ...extra });
  const missingTarget = path.join(s.dir, 'missing-copy');
  assert('281 目录拷贝：不存在且无身份放行', conflictOf([change(missingTarget)]) === null, '');
  const removed = conflictOf([change(missingTarget, { beforeStat: '1:1:1' })]);
  assert('281 目录拷贝：预演后移除拒绝 409',
    removed && removed.httpStatus === 409 && /拷贝目标在预演后已被外部移除，已拒绝应用/.test(removed.message),
    String(removed && removed.message));
  const fileBusy = conflictOf([change(file)]);
  assert('281 目录拷贝：普通文件占用拒绝 409',
    fileBusy && fileBusy.httpStatus === 409 && /拷贝目标被普通文件占用，已拒绝覆盖/.test(fileBusy.message),
    String(fileBusy && fileBusy.message));
  const foreignLink = conflictOf([change(foreign)]);
  assert('281 目录拷贝：指向别处链接拒绝 409',
    foreignLink && foreignLink.httpStatus === 409 && /拷贝目标在预演后变成了指向其他位置的链接，已拒绝覆盖/.test(foreignLink.message),
    String(foreignLink && foreignLink.message));
  const unexpectedDir = conflictOf([change(copy)]);
  assert('281 目录拷贝：预演时不存在但现在是目录拒绝 409',
    unexpectedDir && unexpectedDir.httpStatus === 409 && /拷贝目标在预演后被外部创建或替换，已拒绝覆盖/.test(unexpectedDir.message),
    String(unexpectedDir && unexpectedDir.message));
  const wrongId = conflictOf([change(copy, { beforeStat: '0:0:0' })]);
  assert('281 目录拷贝：身份不符拒绝 409',
    wrongId && wrongId.httpStatus === 409 && /拷贝目标在预演后被外部创建或替换，已拒绝覆盖/.test(wrongId.message),
    String(wrongId && wrongId.message));
  assert('281 目录拷贝：身份一致 / 自有链接放行',
    conflictOf([change(copy, { beforeStat: id })]) === null && conflictOf([change(own)]) === null, '');

  // ④ deliverable 直接安装：userError 文案不变
  const userErr = (fn) => { try { fn(); return null; } catch (e) { return e; } };
  const dFile = userErr(() => copyDeliverablesAtomically(KOM_DIR_FOR_TEST, file));
  assert('281 安装：普通文件占用 userError',
    dFile && dFile.komUser === true && dFile.message === `技能路径被普通文件占用，拒绝覆盖：${file}`,
    String(dFile && dFile.message));
  const dNotKom = userErr(() => copyDeliverablesAtomically(KOM_DIR_FOR_TEST, notKom));
  assert('281 安装：非 kom 拷贝 userError',
    dNotKom && dNotKom.komUser === true && dNotKom.message === `目标目录不是 keep-one-memory 的拷贝，拒绝覆盖：${notKom}`,
    String(dNotKom && dNotKom.message));
  const dForeign = userErr(() => copyDeliverablesAtomically(KOM_DIR_FOR_TEST, foreign));
  assert('281 安装：外站链接 userError',
    dForeign && dForeign.komUser === true
      && dForeign.message === `目标是指向其他目录的链接，拒绝覆盖：${foreign} → ${fcls.real}`,
    String(dForeign && dForeign.message));

  // ⑤ 事务：verify 失败回滚、rollbackNote 文案、回滚失败逐项上报
  const mod = JSON.stringify(libUrl('host-write.mjs'));
  const runHost = (code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  const parseOut = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };

  const targetA = path.join(s.dir, 'verify-rollback.txt');
  write(targetA, 'before\n');
  const rA = runHost(`const { applyHostChanges } = await import(${mod});\n`
    + `try {\n`
    + `  applyHostChanges([{ type: 'file-write', target: ${JSON.stringify(targetA)}, before: 'before\\n', after: 'after\\n' }],`
    + ` { plans: ['selftest'], label: 'selftest', verify: () => { throw new Error('回读复核失败注入'); } });\n`
    + `} catch (e) { process.stdout.write(JSON.stringify({ message: e.message, rollback: e.rollback })); }\n`);
  const outA = parseOut(rA);
  assert('281 verify 失败走同一回滚路径',
    !!outA && outA.message.includes('回读复核失败注入') && outA.message.includes('已尝试回滚 1/1 项')
      && outA.message.includes('备份保留在：') && read(targetA) === 'before\n',
    rA.stdout + rA.stderr);
  assert('281 回滚结果挂在错误上（applied/total/failures/backupDir）',
    !!outA && outA.rollback && outA.rollback.applied === 1 && outA.rollback.total === 1
      && outA.rollback.failures.length === 0 && fs.existsSync(path.join(outA.rollback.backupDir, 'manifest.json')),
    JSON.stringify(outA && outA.rollback));

  const targetB = path.join(s.dir, 'rollback-note-ok.txt');
  write(targetB, 'before\n');
  const rB = runHost(`const { applyHostChanges } = await import(${mod});\n`
    + `try {\n`
    + `  applyHostChanges([{ type: 'file-write', target: ${JSON.stringify(targetB)}, before: 'before\\n', after: 'after\\n' }],`
    + ` { plans: ['selftest'], label: 'selftest',\n`
    + `   verify: () => { throw new Error('hooks 回读失败注入'); },\n`
    + `   rollbackNote: ({ failed }) => failed.length ? '；回滚旧配置失败：' + failed.map(f => f.target + '（' + f.error + '）').join('；') : '；已恢复原配置' });\n`
    + `} catch (e) { process.stdout.write(JSON.stringify({ message: e.message, rollback: e.rollback })); }\n`);
  const outB = parseOut(rB);
  assert('281 rollbackNote 定制回滚成功文案',
    !!outB && outB.message.includes('hooks 回读失败注入') && outB.message.endsWith('；已恢复原配置')
      && read(targetB) === 'before\n',
    rB.stdout + rB.stderr);

  const targetC = path.join(s.dir, 'rollback-note-fail.txt');
  write(targetC, 'before\n');
  const rC = runHost(`const fs = await import('node:fs');\n`
    + `const { applyHostChanges } = await import(${mod});\n`
    + `try {\n`
    + `  applyHostChanges([{ type: 'file-write', target: ${JSON.stringify(targetC)}, before: 'before\\n', after: 'after\\n' }],`
    + ` { plans: ['selftest'], label: 'selftest',\n`
    + `   verify: () => {\n`
    + `     fs.rmSync(${JSON.stringify(targetC)}, { force: true }); fs.mkdirSync(${JSON.stringify(targetC)});\n`
    + `     throw new Error('hooks 回读失败注入');\n`
    + `   },\n`
    + `   rollbackNote: ({ failed }) => failed.length ? '；回滚旧配置失败：' + failed.map(f => f.target + '（' + f.error + '）').join('；') : '；已恢复原配置' });\n`
    + `} catch (e) { process.stdout.write(JSON.stringify({ message: e.message, rollback: e.rollback })); }\n`);
  const outC = parseOut(rC);
  assert('281 回滚失败逐项上报且不吞错',
    !!outC && outC.message.includes('；回滚旧配置失败：') && outC.message.includes(targetC)
      && outC.rollback && outC.rollback.failures.length === 1
      && outC.rollback.failures[0].type === 'file-write' && outC.rollback.failures[0].target === targetC
      && !!outC.rollback.failures[0].error,
    rC.stdout + rC.stderr);

  // ⑥ 计划哈希：固定夹具与改造前一致；新增字段自动覆盖；运行字段不进哈希
  const fixture = [
    { type: 'file-write', target: '/tmp/a.md', before: 'old', after: 'new' },
    { type: 'dir-move', target: '/tmp/skills/foo', backup: '/tmp/skills/foo.kom-backup-1', beforeStat: '1:2:3', before: '真实目录', after: '改名备份' },
    { type: 'dir-copy', target: '/tmp/skills/foo', source: '/src', beforeStat: null, before: '（已移走）', after: '拷贝' },
    { type: 'link-repoint', target: '/tmp/link', source: '/src', beforeStat: null, beforeLink: '/old', beforeReal: null, before: '链接', after: '链接' },
    { type: 'link-create', target: '/tmp/l2', source: '/src', before: null, after: 'link' },
  ];
  assert('281 计划哈希口径与改造前一致',
    hashChanges(fixture) === '0478215b2848a21c952f9afdbe1df521f9d20208e0d9a3ea056e9aa132d1e60b', hashChanges(fixture));
  assert('281 计划哈希不随运行字段变化',
    hashChanges([{ ...fixture[1], beforeStat: '9:9:9' }]) === hashChanges([fixture[1]])
      && hashChanges([{ ...fixture[0], changed: false }]) === hashChanges([fixture[0]])
      && hashChanges([{ ...fixture[0], backupLinks: [{ rel: 'x', target: 'y', type: 'file' }] }]) === hashChanges([fixture[0]]), '');
  assert('281 新增变更字段自动进入计划哈希',
    hashChanges([{ ...fixture[0], futureField: 'x' }]) !== hashChanges([fixture[0]]), '');
}

export const groups = [{ n: 281, fn: G281 }];
