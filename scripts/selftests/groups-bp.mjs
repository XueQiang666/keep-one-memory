// groups-bp.mjs — 阶段 4（A5/A6）：失败可见性分级与可注入平台探测（组 255/256）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, assert, group, kom, read, sandbox, skipIf, write } from '../selftest-harness.mjs';
import * as platform from '../lib/platform.mjs';
import { writeTextQuiet } from '../lib/io.mjs';

function runModule(code, env = {}) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: KOM_DIR_FOR_TEST,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

function G255() {
  group('A5 失败可见性：critical 可观测与 degradable 留痕');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-diag-'));
  try {
    const okFile = path.join(tmp, 'ok.txt');
    let cbErr = null;
    assert('255 writeTextQuiet 成功返回 true 且不调 onError',
      writeTextQuiet(okFile, 'hello', e => { cbErr = e; }) === true && cbErr === null && read(okFile) === 'hello', '');
    const occupied = path.join(tmp, 'occupied');
    fs.mkdirSync(occupied);
    let seen = null;
    assert('255 writeTextQuiet 失败返回 false 并回调错误',
      writeTextQuiet(occupied, 'x', e => { seen = e; }) === false && seen instanceof Error, String(seen));
    assert('255 onError 自身抛错不掩盖降级', writeTextQuiet(occupied, 'x', () => { throw new Error('cb'); }) === false, '');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const diagUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'diagnostics.mjs')).href;
  const crit = runModule(`import { reportCritical } from ${JSON.stringify(diagUrl)};`
    + `reportCritical('测试写入', new Error('磁盘满\\n详情\\x1b[31m红'), '主流程继续');`);
  assert('255 reportCritical 只写 stderr 且净化控制序列/换行',
    crit.status === 0 && crit.stderr.includes('! 测试写入失败：磁盘满 详情') && crit.stderr.includes('主流程继续')
      && crit.stderr.includes('! 测试写入失败') && !crit.stderr.includes('\x1b') && crit.stdout === '',
    `stdout=${JSON.stringify(crit.stdout)} stderr=${JSON.stringify(crit.stderr)}`);

  const quiet = runModule(`import { debugDegraded } from ${JSON.stringify(diagUrl)};`
    + `debugDegraded('测试降级', new Error('可跳过')); console.log('OK');`);
  assert('255 debugDegraded 默认静默',
    quiet.status === 0 && quiet.stdout.trim() === 'OK' && quiet.stderr === '',
    `stdout=${JSON.stringify(quiet.stdout)} stderr=${JSON.stringify(quiet.stderr)}`);
  const dbg = runModule(`import { debugDegraded } from ${JSON.stringify(diagUrl)};`
    + `debugDegraded('测试降级', new Error('可跳过'));`, { KOM_DEBUG: '1' });
  assert('255 debugDegraded 在 KOM_DEBUG=1 时留痕',
    dbg.status === 0 && /# 降级跳过（测试降级）：可跳过/.test(dbg.stderr), dbg.stderr);

  // T1 行为：lastver 不可写时 recall 仍成功，但 stderr 明确可见（stdout 保持干净）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.mkdirSync(path.join(MEM(s), '.kom-lastver.json'));
    const r = kom(['recall'], s);
    assert('255 lastver 写失败不阻塞 recall', r.code === 0, r.out + r.err);
    assert('255 lastver 写失败 stderr 可见', r.err.includes('读侧指纹记录失败'), r.err);
    assert('255 lastver 写失败不改 stdout', !r.out.includes('读侧指纹记录失败'), r.out);
  }

  // T1 行为：writer 登记不可写时 focus 仍成功，stderr 明确可见
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.mkdirSync(path.join(MEM(s), '.kom-writer.json'));
    const r = kom(['focus', '写者登记失败仍成功'], s);
    assert('255 writer 写失败不阻塞 focus', r.code === 0 && read(path.join(MEM(s), 'open-loops.md')).includes('写者登记失败仍成功'), r.out + r.err);
    assert('255 writer 写失败 stderr 可见', r.err.includes('写者登记失败'), r.err);
  }

  // 文档可查：分级表与出口落入仓库文档
  const doc = read(path.join(KOM_DIR_FOR_TEST, 'docs', 'error-visibility.md')) || '';
  assert('255 失败分级文档含 T1/T2/T3 与 diagnostics',
    ['T1 critical', 'T2 degradable', 'T3', 'diagnostics.mjs', 'writeTextQuiet'].every(k => doc.includes(k)),
    doc.slice(0, 200));
}

function G256() {
  group('A6 平台探测可注入：进程启动/路径/链接/打开命令与 OS 条件标注');

  assert('256 平台探测助手可用', typeof platform.lowerPath === 'function' && typeof platform.linkType === 'function'
    && typeof platform.openTarget === 'function' && typeof platform.linkRepairCommand === 'function'
    && typeof skipIf === 'function', '');

  assert('256 lowerPath Windows 小写 / POSIX 保持',
    platform.lowerPath('C:/Work/A', 'win32') === 'c:/work/a' && platform.lowerPath('/Work/A', 'linux') === '/Work/A', '');
  assert('256 linkType Windows junction / POSIX dir',
    platform.linkType('win32') === 'junction' && platform.linkType('linux') === 'dir' && platform.linkType('darwin') === 'dir', '');

  const winFile = platform.openTarget('file', 'C:/a.txt', 'win32');
  const winUrl = platform.openTarget('url', 'http://x', 'win32');
  const mac = platform.openTarget('file', '/tmp/a', 'darwin');
  const lin = platform.openTarget('url', 'http://x', 'linux');
  assert('256 openTarget 分平台命令',
    winFile.cmd === 'explorer.exe' && winFile.argv[0] === 'C:/a.txt'
      && winUrl.cmd === 'cmd' && winUrl.argv.join(' ') === '/c start  http://x'
      && mac.cmd === 'open' && mac.argv[0] === '/tmp/a'
      && lin.cmd === 'xdg-open' && lin.argv[0] === 'http://x', JSON.stringify({ winFile, winUrl, mac, lin }));

  const winFix = platform.linkRepairCommand('C:/t', 'C:/s', 'win32');
  const linFix = platform.linkRepairCommand('/t', '/s', 'linux');
  assert('256 linkRepairCommand 分平台',
    winFix.includes('cmd /c mklink /J "C:/t" "C:/s"') && linFix.includes('ln -s "/s" "/t"'),
    JSON.stringify({ winFix, linFix }));

  const linuxStart = platform.processStartMs(123, {
    platform: 'linux',
    readFile(p) {
      if (p === '/proc/123/stat') return `123 (kom) R ${Array(18).fill('0').join(' ')} 500 rest\n`;
      if (p === '/proc/stat') return 'cpu 0 0\nbtime 1000\n';
      throw new Error(`unexpected ${p}`);
    },
    execFile(cmd) { if (cmd === 'getconf') return '100\n'; throw new Error(cmd); },
  });
  assert('256 processStartMs Linux 注入计算',
    linuxStart === 1000 * 1000 + 500 * 1000 / 100, String(linuxStart));

  const fileTime = 133500000000000000;
  const winStart = platform.processStartMs(456, {
    platform: 'win32',
    execFile(cmd, args) {
      if (cmd === 'powershell.exe' && args.some(a => a.includes('Get-Process -Id 456'))) return `${fileTime}\n`;
      throw new Error(cmd);
    },
  });
  assert('256 processStartMs Windows 注入计算',
    winStart === fileTime / 10000 - 11644473600000, String(winStart));

  const psWhen = 'Mon Jan  1 00:00:00 2024';
  const macStart = platform.processStartMs(789, {
    platform: 'darwin',
    execFile(cmd, args) {
      if (cmd === 'ps' && args.includes('789')) return `${psWhen}\n`;
      throw new Error(cmd);
    },
  });
  assert('256 processStartMs POSIX ps 注入计算', macStart === new Date(psWhen).getTime(), String(macStart));

  assert('256 processStartMs 失败返回 null 不抛',
    platform.processStartMs(999, {
      platform: 'linux',
      readFile() { throw new Error('no /proc'); },
      execFile() { throw new Error('no getconf'); },
    }) === null, '');
  assert('256 processStartMs 自身 pid 走进程 uptime',
    Math.abs(platform.processStartMs(process.pid) - (Date.now() - process.uptime() * 1000)) < 50, '');

  const lockSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'lock.mjs')) || '';
  assert('256 lock.mjs 不再自带进程启动探测',
    !/function\s+processStartMs\s*\(/.test(lockSrc) && !/execFileSync/.test(lockSrc)
      && /from\s+['"]\.\/platform\.mjs['"]/.test(lockSrc), '');
  for (const f of ['host-write.mjs', 'install.mjs', 'repair.mjs', 'deploy-inspect.mjs', 'console.mjs', 'ui.mjs']) {
    const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';
    assert(`256 ${f} 使用 platform helper`, /from\s+['"]\.\/platform\.mjs['"]/.test(src), '');
  }
  const hostSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'host-write.mjs')) || '';
  assert('256 host-write 不再内联平台链接类型三目', !/process\.platform === 'win32' \? 'junction' : 'dir'/.test(hostSrc), '');

  const doc = read(path.join(KOM_DIR_FOR_TEST, 'docs', 'cross-platform-test-baseline.md')) || '';
  assert('256 跨平台测试基线文档可查',
    ['Windows', 'Linux', 'skipIf', 'platform.mjs', 'dsh', 'skip'].every(k => doc.includes(k)), doc.slice(0, 200));
}

export const groups = [
  { n: 255, fn: G255 },
  { n: 256, fn: G256 },
];
