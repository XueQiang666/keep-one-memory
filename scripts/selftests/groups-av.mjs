// groups-av.mjs — 组 223：控制台接管旧接入（非自有目录 / 指向其他目录 / 文件占用）
// 1) 真实目录：改名备份 + 建链，绝不删除用户目录，回滚可移回；
// 2) 链接：只替换链接本身，原指向目录不动；
// 3) 文件占用：只给 blocked 指引卡，不生成写操作；
// 4) 预演后目录被改动：计划哈希失效，拒绝应用。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const CONSOLE_URL = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;

function inSandbox(s, code) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  try { return { code: r.status, json: JSON.parse(r.stdout), err: r.stderr }; }
  catch { return { code: r.status, json: null, err: `${r.stdout || ''}${r.stderr || ''}` }; }
}

function consoleState(s) {
  return inSandbox(s, `import { collectConsoleState } from ${JSON.stringify(CONSOLE_URL)}; console.log(JSON.stringify(collectConsoleState()));`);
}

function applyPlans(s, plans) {
  return inSandbox(s, `import { applyConsolePlans } from ${JSON.stringify(CONSOLE_URL)}; console.log(JSON.stringify(applyConsolePlans(${JSON.stringify(plans)})));`);
}

function hostState(s, id) {
  const r = consoleState(s);
  const host = r.json?.hosts.find(h => h.id === id) || null;
  const plans = r.json?.repairPlans.filter(p => p.hostId === id && p.kind === 'skill-takeover') || [];
  return { r, host, plans };
}

function installedTarget(s) {
  return path.join(s.tools, '.qoder-cn', 'skills', 'keep-one-memory');
}

function assertLinkedToSource(label, target) {
  let real = '';
  try { real = fs.realpathSync(target).toLowerCase(); } catch { /* 不存在 */ }
  const repo = path.resolve(KOM_DIR_FOR_TEST).toLowerCase();
  const packaged = path.join(repo, 'dist', 'skill');
  assert(label, real === repo || real === packaged, `${target} → ${real}`);
}

function G223() {
  group('控制台接管旧接入：备份建链 / 链接重定向 / 指引卡');

  // ① 真实目录（非自有）：改名备份 + 建链，用户文件保留
  {
    const s = sandbox();
    kom(['init'], s);
    fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
    const target = installedTarget(s);
    fs.mkdirSync(target, { recursive: true });
    write(path.join(target, 'USER.md'), 'keep-me\n');

    const before = hostState(s, 'qoder-cn');
    assert('223 控制台识别非自有目录', before.r.code === 0 && before.host?.skill?.label === '非自有目录', JSON.stringify(before.host?.skill) + before.r.err);
    const plan = before.plans[0];
    assert('223 生成接管计划（移走 + 建链）', plan?.changes?.length === 2
      && plan.changes[0].type === 'dir-move' && plan.changes[1].type === 'link-create', JSON.stringify(plan));

    const applied = applyPlans(s, [plan]);
    assert('223 应用接管计划成功', applied.code === 0 && applied.json?.ok === true, applied.err + JSON.stringify(applied.json));
    assertLinkedToSource('223 旧目录位置已变为标准链接', target);

    const backups = fs.readdirSync(path.dirname(target)).filter(name => name.startsWith('keep-one-memory.kom-backup-'));
    assert('223 旧目录改名备份且保留用户内容', backups.length === 1
      && read(path.join(path.dirname(target), backups[0], 'USER.md')) === 'keep-me\n', JSON.stringify(backups));

    const after = hostState(s, 'qoder-cn');
    assert('223 接管后控制台判定健康', after.host?.skill?.tone === 'ok', JSON.stringify(after.host?.skill));
  }

  // ② 链接指向其他目录：只重定向链接，原目标内容不动
  {
    const s = sandbox();
    kom(['init'], s);
    fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
    const target = installedTarget(s);
    const decoy = path.join(s.dir, 'decoy-skill');
    fs.mkdirSync(decoy, { recursive: true });
    write(path.join(decoy, 'KEEP.md'), 'decoy\n');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.symlinkSync(decoy, target, process.platform === 'win32' ? 'junction' : 'dir');

    const before = hostState(s, 'qoder-cn');
    assert('223 控制台识别指向其他目录', before.host?.skill?.label === '指向其他目录', JSON.stringify(before.host?.skill));
    const plan = before.plans[0];
    assert('223 生成链接重定向计划', plan?.changes?.length === 1 && plan.changes[0].type === 'link-repoint', JSON.stringify(plan));

    const applied = applyPlans(s, [plan]);
    assert('223 链接重定向应用成功', applied.code === 0 && applied.json?.ok === true, applied.err + JSON.stringify(applied.json));
    assertLinkedToSource('223 链接已指向标准安装', target);
    assert('223 原指向目录内容未被触碰', read(path.join(decoy, 'KEEP.md')) === 'decoy\n', '');
  }

  // ③ 普通文件占用：不生成写操作，只给 blocked 指引
  {
    const s = sandbox();
    kom(['init'], s);
    fs.mkdirSync(path.join(s.tools, '.qoder-cn', 'skills'), { recursive: true });
    const target = installedTarget(s);
    write(target, 'not-a-dir\n');

    const before = hostState(s, 'qoder-cn');
    assert('223 控制台识别路径被文件占用', before.host?.skill?.label === '路径被文件占用', JSON.stringify(before.host?.skill));
    const plan = before.plans[0];
    assert('223 文件占用只给指引卡（blocked 且无变更）', !!plan?.blocked && plan?.changes?.length === 0, JSON.stringify(plan));
    const applied = applyPlans(s, [plan]);
    assert('223 指引卡不可应用', applied.code !== 0 && /人工处理|占用/.test(applied.err), applied.err);
    assert('223 占用文件保持原样', read(target) === 'not-a-dir\n', '');
  }

  // ④ 预演后目录被改动：计划哈希失效
  {
    const s = sandbox();
    kom(['init'], s);
    fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
    const target = installedTarget(s);
    fs.mkdirSync(target, { recursive: true });
    write(path.join(target, 'USER.md'), 'keep\n');

    const before = hostState(s, 'qoder-cn');
    const plan = before.plans[0];
    write(path.join(target, 'LATER.md'), 'changed\n');
    const applied = applyPlans(s, [plan]);
    assert('223 预演后目录变化拒绝应用', applied.code !== 0 && /计划内容已变化|计划已失效/.test(applied.err), applied.err);
    assert('223 拒绝后用户目录未被移走', fs.lstatSync(target).isDirectory() && !fs.lstatSync(target).isSymbolicLink(), '');
  }
}

export const groups = [{ n: 223, fn: G223 }];
