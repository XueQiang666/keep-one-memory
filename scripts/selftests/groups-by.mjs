// groups-by.mjs — 缺陷修复 B6：capture 非 git stat 容错与删除留证（组 265）
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, TODAY, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { writeRecord } from '../lib/pending.mjs';

function G265() {
  group('capture 非 git stat 容错与删除留证（B6）');

  // ① 非 git walk：readdir 后文件被删（ENOENT）→ 记 deleted:true；stat 抛其它错误 → 跳过；其余文件照常采集
  {
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const keep = path.join(MEM(s), 'keep.md');
    const vanished = path.join(MEM(s), 'vanished.md');
    const unreadable = path.join(MEM(s), 'unreadable.md');
    write(keep, '# 保留\n');
    write(vanished, '# 将被删\n');
    write(unreadable, '# 不可读\n');
    const cli = path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs');
    const code = `import fs from 'node:fs';
      const vanished = ${JSON.stringify(vanished)};
      const unreadable = ${JSON.stringify(unreadable)};
      const orig = fs.statSync;
      fs.statSync = function(p, ...args) {
        if (String(p) === vanished) {
          fs.rmSync(vanished, { force: true });
          const e = new Error('ENOENT: no such file or directory');
          e.code = 'ENOENT';
          throw e;
        }
        if (String(p) === unreadable) {
          const e = new Error('EACCES: permission denied');
          e.code = 'EACCES';
          throw e;
        }
        return orig.call(this, p, ...args);
      };
      process.argv = [process.execPath, ${JSON.stringify(cli)}, 'capture'];
      await import(${JSON.stringify(pathToFileURL(cli).href)});`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    assert('265 非 git walk 单文件 stat 失败不中断采集', r.status === 0, r.stdout + r.stderr);
    const pending = path.join(MEM(s), 'local', 'pending', `${TODAY}.json`);
    let payload = null;
    try { payload = JSON.parse(read(pending)); } catch { payload = null; }
    const files = (payload && payload.files) || [];
    const find = (p) => files.find(f => f && f.path === p);
    const keepRow = find('keep.md');
    assert('265 其余今日文件仍正常落证据', !!keepRow && typeof keepRow.mtime === 'number', JSON.stringify(files));
    const goneRow = find('vanished.md');
    assert('265 readdir 后消失的文件按 deleted:true 留证',
      !!goneRow && goneRow.deleted === true && !('mtime' in goneRow), JSON.stringify(files));
    assert('265 其它 stat 错误（EACCES）跳过不落证据', !find('unreadable.md'), JSON.stringify(files));
    assert('265 非 git 路径已落盘证据', !!payload, r.stdout + r.stderr);
  }

  // ② exists 后裸 statSync 的 TOCTOU 收口：日志存在检查通过但 stat 瞬失时，读/清理路径不抛
  {
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const day = DAYS_AGO(1);
    const logPath = path.join(MEM(s), 'log', `${day}.md`);
    write(logPath, '# 昨日日志\n\n## 完成\n\n- 已写\n');
    const proj = { root: s.proj, memDir: MEM(s) };
    writeRecord(proj, day, 'sess-unflushed', {
      firstAt: Date.now(), lastAt: Date.now(), runs: 1, files: [], commits: [],
      sessionStart: Date.now() - 10000, unflushed: true,
    });
    const captureUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'capture.mjs')).href;
    const code = `import fs from 'node:fs';
      const target = ${JSON.stringify(logPath)};
      const orig = fs.statSync;
      fs.statSync = function(p, ...args) {
        if (String(p) === target) {
          const e = new Error('EACCES: permission denied');
          e.code = 'EACCES';
          throw e;
        }
        return orig.call(this, p, ...args);
      };
      const { unclosedNote, cleanupFlushedPending } = await import(${JSON.stringify(captureUrl)});
      const proj = { root: ${JSON.stringify(s.proj)}, memDir: ${JSON.stringify(MEM(s))} };
      let note = null;
      let err = '';
      try { note = unclosedNote(proj); cleanupFlushedPending(proj); } catch (e) { err = String(e); }
      console.log(JSON.stringify({ note, err }));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    let out = null;
    try { out = JSON.parse(r.stdout.trim()); } catch { out = null; }
    assert('265 日志 stat 瞬失不抛异常', r.status === 0 && out && out.err === '', r.stdout + r.stderr);
    assert('265 日志 stat 瞬失时未收尾提醒退回缺日志口径',
      !!out && typeof out.note === 'string' && out.note.includes('散场取证之后没有当日日志'), JSON.stringify(out));
  }
}

export const groups = [{ n: 265, fn: G265 }];
