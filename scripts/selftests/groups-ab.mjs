// 2026-12-02 审查阶段二：配置严格读取、写入恢复与记忆层边界。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { assert, group, KOM, KOM_DIR_FOR_TEST, MEM, read, removeLink, sandbox, write } from '../selftest-harness.mjs';
import { assertVersionForWrite } from '../lib/memory.mjs';

function G168() {
  group('CR-002 不可读配置不得按空配置覆盖');

  const s = sandbox({ git: true });
  KOM_INIT: {
    const g = spawnSync(process.execPath, [KOM, 'init', '--global'], { env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools }, encoding: 'utf8' });
    assert('CR-002 前置全局层初始化', g.status === 0, g.stdout + g.stderr);
    const p = spawnSync(process.execPath, [KOM, 'init'], { cwd: s.proj, env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools }, encoding: 'utf8' });
    assert('CR-002 前置项目层初始化', p.status === 0, p.stdout + p.stderr);
  }
  const cfg = path.join(MEM(s), 'config.json');
  const original = '{\n  "reflect.staleDays": 30\n}\n';
  write(cfg, original);
  const probe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftests', 'fixtures', 'config-read-failure.cjs');
  const run = (args) => spawnSync(process.execPath, ['--require', probe, KOM, ...args], {
    cwd: s.proj,
    encoding: 'utf8',
    env: {
      ...process.env,
      KOM_HOME: s.home,
      KOM_TOOLS_HOME: s.tools,
      KOM_TEST_CONFIG_PATH: cfg,
      KOM_DIST_DIR: path.join(s.dir, 'absent-dist'),
    },
  });

  const denied = run(['config', 'set', 'reflect.missingCap', '7', '--basis', 'CR-002 权限失败回归']);
  assert('CR-002 EACCES 时 config set 非零退出', denied.status !== 0, denied.stdout + denied.stderr);
  assert('CR-002 EACCES 原配置逐字保留', read(cfg) === original, read(cfg) || '');

  fs.rmSync(cfg, { force: true });
  fs.mkdirSync(cfg);
  const dir = run(['config', 'set', 'reflect.missingCap', '7', '--basis', 'CR-002 目录占位回归']);
  assert('CR-002 EISDIR 时 config set 非零退出', dir.status !== 0, dir.stdout + dir.stderr);
  assert('CR-002 目录占位不被替换', fs.statSync(cfg).isDirectory());

  fs.rmSync(cfg, { recursive: true });
  write(cfg, original);
  const recall = spawnSync(process.execPath, [KOM, 'recall'], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_DIST_DIR: path.join(s.dir, 'absent-dist') },
  });
  assert('CR-002 正常路径前置重读成功', recall.status === 0, recall.stdout + recall.stderr);
  const ok = spawnSync(process.execPath, [KOM, 'config', 'set', 'reflect.missingCap', '7', '--basis', 'CR-002 正常路径回归'], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_DIST_DIR: path.join(s.dir, 'absent-dist') },
  });
  assert('CR-002 正常配置仍可写', ok.status === 0, ok.stdout + ok.stderr);
  assert('CR-002 正常写入保留旧参数', (read(cfg) || '').includes('"reflect.staleDays": 30'), read(cfg) || '');
}

function G169() {
  group('CR-005 配置与调参账本失败可恢复');

  const s = sandbox({ git: true });
  const env = { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_DIST_DIR: path.join(s.dir, 'absent-dist') };
  const init = (args, cwd = s.proj) => spawnSync(process.execPath, [KOM, ...args], { cwd, env, encoding: 'utf8' });
  assert('CR-005 前置全局层初始化', init(['init', '--global'], s.home).status === 0);
  assert('CR-005 前置项目层初始化', init(['init']).status === 0);
  const cfg = path.join(MEM(s), 'config.json');
  const tuning = path.join(MEM(s), 'local', 'reflect', 'tuning.jsonl');
  const original = '{\n  "reflect.staleDays": 30\n}\n';
  write(cfg, original);

  const writeFailProbe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftests', 'fixtures', 'config-txn-write-failure.cjs');
  const failTuning = (args) => spawnSync(process.execPath, ['--require', writeFailProbe, KOM, ...args], {
    cwd: s.proj, env: { ...env, KOM_TEST_TUNING_PATH: tuning }, encoding: 'utf8',
  });
  const setFail = failTuning(['config', 'set', 'reflect.staleDays', '20', '--basis', 'CR-005 账本失败回归']);
  assert('CR-005 账本写入失败时 set 非零退出', setFail.status !== 0, setFail.stdout + setFail.stderr);
  assert('CR-005 set 失败恢复原配置', read(cfg) === original, read(cfg) || '');

  const unsetFail = failTuning(['config', 'unset', 'reflect.staleDays', '--basis', 'CR-005 撤销失败回归']);
  assert('CR-005 账本写入失败时 unset 非零退出', unsetFail.status !== 0, unsetFail.stdout + unsetFail.stderr);
  assert('CR-005 unset 失败恢复原配置', read(cfg) === original, read(cfg) || '');
  assert('CR-005 重试前重读成功', init(['recall']).status === 0);
  const retry = init(['config', 'set', 'reflect.staleDays', '20', '--basis', 'CR-005 重试成功回归']);
  assert('CR-005 重试成功', retry.status === 0, retry.stdout + retry.stderr);
  const rows = (read(tuning) || '').split('\n').filter(Boolean).map(line => JSON.parse(line));
  assert('CR-005 重试只记一条且旧值正确', rows.length === 1 && rows[0].from === 30 && rows[0].to === 20, JSON.stringify(rows));

  // 进程在配置提交后、账本写入前被杀：下一次写命令必须先从 journal 恢复。
  write(cfg, original);
  fs.rmSync(tuning, { force: true });
  assert('CR-005 崩溃前重读成功', init(['recall']).status === 0);
  const crashProbe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftests', 'fixtures', 'config-txn-crash.cjs');
  const crashed = spawnSync(process.execPath, ['--require', crashProbe, KOM, 'config', 'set', 'reflect.staleDays', '25', '--basis', 'CR-005 进程中断回归'], {
    cwd: s.proj, env: { ...env, KOM_TEST_CONFIG_PATH: cfg }, encoding: 'utf8',
  });
  assert('CR-005 注入进程中断', crashed.signal != null || crashed.status !== 0, crashed.stdout + crashed.stderr);
  const recovered = init(['config', 'set', 'reflect.staleDays', '22', '--basis', 'CR-005 中断后重试回归']);
  assert('CR-005 中断后重试成功', recovered.status === 0, recovered.stdout + recovered.stderr);
  const recoveredRows = (read(tuning) || '').split('\n').filter(Boolean).map(line => JSON.parse(line));
  assert('CR-005 中断恢复后仅保留重试账目', recoveredRows.length === 1 && recoveredRows[0].from === 30 && recoveredRows[0].to === 22, JSON.stringify(recoveredRows));
}

function G170() {
  group('CR-003 项目外记忆层一律 fail closed');

  const s = sandbox({ git: true });
  const env = { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_DIST_DIR: path.join(s.dir, 'absent-dist') };
  const run = (args) => spawnSync(process.execPath, [KOM, ...args], { cwd: s.proj, env, encoding: 'utf8' });
  assert('CR-003 前置项目层初始化', run(['init']).status === 0);
  const mem = path.join(s.proj, '.keep-memory');
  const outside = path.join(s.dir, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  write(path.join(outside, 'INDEX.md'), '# 外部索引\n');
  const baton = '# 接力棒\n\n## 当前焦点\n\n- [ ] 外部原焦点\n\n## 下一步\n\n## 悬而未决\n\n## 备注 / 现场状态\n';
  write(path.join(outside, 'open-loops.md'), baton);
  fs.rmSync(mem, { recursive: true, force: true });
  fs.symlinkSync(outside, mem, process.platform === 'win32' ? 'junction' : 'dir');

  const focus = run(['focus', '不应写到项目外']);
  assert('CR-003 项目外链接 focus 非零退出', focus.status !== 0, focus.stdout + focus.stderr);
  assert('CR-003 项目外链接给出迁移提示', /项目外|迁移/.test(focus.stdout + focus.stderr), focus.stdout + focus.stderr);
  assert('CR-003 项目外接力棒未被修改', read(path.join(outside, 'open-loops.md')) === baton);

  let writeBlocked = false;
  try { assertVersionForWrite({ root: s.proj, memDir: mem }); } catch { writeBlocked = true; }
  assert('CR-003 写前再次校验拒绝已替换的记忆层', writeBlocked);

  // 合法项目内链接不应被误伤。
  removeLink(mem);
  const inside = path.join(s.proj, '.mem-real');
  fs.mkdirSync(inside, { recursive: true });
  write(path.join(inside, 'INDEX.md'), '# 内部索引\n');
  write(path.join(inside, 'open-loops.md'), baton);
  fs.symlinkSync(inside, mem, process.platform === 'win32' ? 'junction' : 'dir');
  const ok = run(['focus', '项目内链接可写']);
  assert('CR-003 项目内链接 focus 成功', ok.status === 0, ok.stdout + ok.stderr);
  assert('CR-003 项目内链接内容已更新', (read(path.join(inside, 'open-loops.md')) || '').includes('项目内链接可写'));

  // init 的显式 --dir 也不能沿项目外链接写脚手架。
  removeLink(mem);
  fs.rmSync(inside, { recursive: true, force: true });
  const initOutside = path.join(s.dir, 'init-outside');
  fs.mkdirSync(initOutside, { recursive: true });
  write(path.join(initOutside, 'USER.md'), 'keep');
  fs.symlinkSync(initOutside, mem, process.platform === 'win32' ? 'junction' : 'dir');
  const init = run(['init', '--dir', '.keep-memory']);
  assert('CR-003 init 拒绝项目外链接', init.status !== 0, init.stdout + init.stderr);
  assert('CR-003 init 未向项目外写脚手架', !fs.existsSync(path.join(initOutside, 'log')) && read(path.join(initOutside, 'USER.md')) === 'keep');
}

export const groups = [{ n: 168, fn: G168 }, { n: 169, fn: G169 }, { n: 170, fn: G170 }];
