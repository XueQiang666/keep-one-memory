// groups-cd.mjs — 缺陷修复 B11：kom batch list 显式释放 list 锁（组 270）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, sandbox } from '../selftest-harness.mjs';
import { holdsLock, lockFileFor, tryAcquireLock } from '../lib/lock.mjs';

const libUrl = (f) => pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)).href;

function setup(withBatch) {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  if (withBatch) kom(['batch', 'new', '锁释放测试'], s);
  return s;
}

function runListInProcess(s) {
  const code = `const { cmdBatch } = await import(${JSON.stringify(libUrl('batch.mjs'))});
    const { holdsLock } = await import(${JSON.stringify(libUrl('lock.mjs'))});
    const memDir = ${JSON.stringify(MEM(s))};
    let error = '';
    try { cmdBatch({ positional: ['list'], flags: {}, options: {} }); } catch (e) { error = String(e.message || e); }
    console.log('__RESULT__' + JSON.stringify({ error, held: holdsLock(memDir) }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  const marker = (r.stdout || '').split(/\r?\n/).find(l => l.startsWith('__RESULT__'));
  let out = null;
  try { out = marker ? JSON.parse(marker.slice('__RESULT__'.length)) : null; } catch { out = null; }
  return { status: r.status, err: r.stderr || '', out, stdout: r.stdout || '' };
}

function G270() {
  group('kom batch list 显式释放锁（B11）');

  // ① 正常 list 路径：同进程返回后锁已释放，不再等 process exit
  {
    const s = setup(true);
    const r = runListInProcess(s);
    assert('270 list 正常路径子进程跑通', r.status === 0 && !!r.out, r.stdout + r.err);
    assert('270 list 无错误', r.out && r.out.error === '', JSON.stringify(r.out));
    assert('270 list 返回后锁已显式释放', r.out && r.out.held === false, JSON.stringify(r.out));
    assert('270 list 后锁文件未残留', !fs.existsSync(lockFileFor(MEM(s))), '');
  }

  // ② loadBatch 抛错路径：早退异常也释放锁
  {
    const s = setup(false);
    const r = runListInProcess(s);
    assert('270 无批次路径子进程跑通', r.status === 0 && !!r.out, r.stdout + r.err);
    assert('270 无批次路径抛预期错误', r.out && r.out.error.includes('没有可列的当前批次'), JSON.stringify(r.out));
    assert('270 抛错后锁已显式释放', r.out && r.out.held === false, JSON.stringify(r.out));
  }

  // ③ 抢锁失败退化只读：不动他人锁、list 仍成功
  {
    const s = setup(true);
    const hold = tryAcquireLock(MEM(s), 'parent-hold');
    assert('270 夹具：父进程成功持有锁', hold.ok, hold.error?.message || '');
    try {
      const r = kom(['batch', 'list'], s);
      assert('270 抢锁失败时 list 仍退出 0（只读退化）', r.code === 0, r.out + r.err);
      assertIncludes('270 抢锁失败时 list 仍列出批次', r.out, '锁释放测试');
      assert('270 抢锁失败不释放他人锁', holdsLock(MEM(s)) && fs.existsSync(lockFileFor(MEM(s))), '');
    } finally {
      if (hold.ok) hold.handle.release();
    }
  }
}

export const groups = [{ n: 270, fn: G270 }];
