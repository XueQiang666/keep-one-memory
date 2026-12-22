// groups-bz.mjs — 缺陷修复 B2：log --focus 检查 setFocus 返回值（组 266）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox } from '../selftest-harness.mjs';

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function G266() {
  group('log --focus 检查 setFocus 返回值（B2）');

  // ① 正常路径：日志与焦点都写入，无警告
  {
    const s = setup();
    const r = kom(['log', '正常收尾摘要', '--focus', '正常新焦点'], s);
    assert('266 正常 log --focus 退出 0', r.code === 0, r.out + r.err);
    assert('266 正常路径不输出未刷新警告', !(r.out + r.err).includes('焦点未刷新'), r.out + r.err);
    assertIncludes('266 日志已落盘', read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '', '正常收尾摘要');
    assertIncludes('266 焦点已刷新', read(path.join(MEM(s), 'open-loops.md')) || '', '正常新焦点');
  }

  // ② 预检路径：open-loops 缺失先报错退出，不写日志
  {
    const s = setup();
    fs.rmSync(path.join(MEM(s), 'open-loops.md'), { force: true });
    const r = kom(['log', '预检拒写摘要', '--focus', '预检焦点'], s);
    assert('266 缺接力棒预检退出 1', r.code === 1, r.out + r.err);
    assertIncludes('266 缺接力棒预检报未写入日志', r.err, '未写入日志');
    assert('266 预检拒写不落日志', !fs.existsSync(path.join(MEM(s), 'log', `${TODAY}.md`)), '');
  }

  // ③ 写锁内 TOCTOU：日志已落盘后接力棒消失（setFocus 返回 false）→ 警告且不静默
  {
    const s = setup();
    const cli = path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs');
    const logFile = path.join(MEM(s), 'log', `${TODAY}.md`);
    const loops = path.join(MEM(s), 'open-loops.md');
    const code = `import fs from 'node:fs';
      const logFile = ${JSON.stringify(logFile)};
      const loops = ${JSON.stringify(loops)};
      const origRename = fs.renameSync;
      let logWritten = false;
      fs.renameSync = function(from, to) {
        const out = origRename.call(this, from, to);
        if (String(to) === logFile) logWritten = true;
        return out;
      };
      const origRead = fs.readFileSync;
      fs.readFileSync = function(p, ...args) {
        if (logWritten && String(p) === loops) {
          const e = new Error('ENOENT: simulated TOCTOU');
          e.code = 'ENOENT';
          throw e;
        }
        return origRead.call(this, p, ...args);
      };
      process.argv = [process.execPath, ${JSON.stringify(cli)}, 'log', 'TOCTOU 摘要', '--focus', 'TOCTOU 焦点'];
      await import(${JSON.stringify(pathToFileURL(cli).href)});`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    assert('266 TOCTOU 场景退出 0', r.status === 0, out);
    assertIncludes('266 焦点未刷新时输出明确警告', out,
      '日志已写入，但焦点未刷新：open-loops.md 缺失或缺少当前焦点分区');
    assertIncludes('266 TOCTOU 场景日志已落盘', read(logFile) || '', 'TOCTOU 摘要');
    assert('266 TOCTOU 场景焦点未写入', !(read(loops) || '').includes('TOCTOU 焦点'), read(loops) || '');
  }
}

export const groups = [{ n: 266, fn: G266 }];
