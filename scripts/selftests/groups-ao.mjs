// 阶段九：部署修复与指针自检（UG-05）
// 203：install --repair 的所有权守卫、--force-own 逐条确认、copy 宿主走重拷、幂等、只读拒收
// 204：wire 指针指向旧副本时报错不改写（--rewrite 才改）、doctor --fix 白名单
import fs from 'node:fs';
import path from 'node:path';

import { assert, group, kom, read, sandbox, write, KOM_DIR_FOR_TEST } from '../selftest-harness.mjs';

function staleCopy(root, text = 'stale') {
  write(path.join(root, 'scripts', 'kom.mjs'), `// ${text}\n`);
  write(path.join(root, 'SKILL.md'), `# ${text}\n`);
  write(path.join(root, 'package.json'), '{"version":"0.0.1"}\n');
}

// 站外目录：有 keep-one-memory 的形状，但不在本仓内——所有权不明的典型样本
function outsideCopy(root, text = 'outside') {
  staleCopy(root, text);
  return root;
}

function isLink(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

function realOf(p) {
  try { return fs.realpathSync(p); } catch { return null; }
}

function norm(p) {
  return process.platform === 'win32' ? String(p).toLowerCase() : String(p);
}

// 造一个宿主安装点：tools 下的 skills/keep-one-memory
function installPoint(tools, editor, sub = 'skills') {
  const p = path.join(tools, editor, sub, 'keep-one-memory');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  return p;
}

function G203() {
  group('UG-05 install --repair：所有权守卫与落盘纪律');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);

  // ① 外站链接（所有权不明）：默认必须零变更
  const outside = outsideCopy(path.join(s.dir, 'outside-copy'));
  const pCodex = installPoint(s.tools, '.codex');
  fs.symlinkSync(outside, pCodex, process.platform === 'win32' ? 'junction' : 'dir');
  // ② 自有旧拷贝：应当被重拷
  const pClaude = installPoint(s.tools, '.claude');
  staleCopy(pClaude, 'own-stale');
  // ③ copy 型宿主（华为码道）：走重拷，不建 junction
  const pCodearts = installPoint(s.tools, '.codearts');
  staleCopy(pCodearts, 'codearts-stale');
  // ④ 尚未接入：应建链接（用非原生读通用根的宿主；ZCode 已登记为原生读通用根）
  const pZcode = installPoint(s.tools, '.qoder');
  // ⑤ 未登记目录里的技能副本：只报告不动盘
  const pJoy = installPoint(s.tools, '.joycode');
  staleCopy(pJoy, 'joycode');

  // 默认形态是预演：没有 --yes 一律不写盘
  const dry = kom(['install', '--repair'], s);
  assert('203 默认是预演：外站链接零变更', norm(realOf(pCodex) || '') === norm(outside), `外站链接被改：${realOf(pCodex)}`);
  assert('203 默认是预演：自有拷贝仍是旧的', read(path.join(pClaude, 'scripts', 'kom.mjs')).includes('own-stale'), '拷贝被改');
  assert('203 默认是预演：未接入点未被创建', !fs.existsSync(pZcode), '未接入点被提前创建');
  assert('203 预演给出逐条确认的命令', /--force-own/.test(dry.out), dry.out);
  assert('203 预演报告 copy 宿主走重拷', /华为码道：将重拷/.test(dry.out), dry.out);
  assert('203 预演报告未登记目录', /未登记/.test(dry.out), dry.out);

  // ⑥ 落盘：--yes 才写盘；外站链接仍要逐条确认
  const applied = kom(['install', '--repair', '--yes'], s);
  assert('203 --yes 落盘：外站链接仍零变更', norm(realOf(pCodex) || '') === norm(outside), `外站链接被改：${realOf(pCodex)}`);
  assert('203 --yes 落盘：自有拷贝被重拷', !read(path.join(pClaude, 'scripts', 'kom.mjs')).includes('own-stale'), '自有拷贝没被重拷');
  assert('203 --yes 落盘：未接入点建了链接', isLink(pZcode), '未接入点没建链接');
  assert('203 --yes 落盘：未登记目录未被触碰', read(path.join(pJoy, 'scripts', 'kom.mjs')).includes('joycode'), '未登记目录被改了');
  assert('203 重拷有备份留痕', fs.existsSync(path.join(s.home, 'local', 'console-backup')), '备份目录不存在');
  assert('203 --yes 落盘成功', applied.code === 0, applied.out + applied.err);

  // ⑦ 显式 --force-own 只处理指定路径
  const forced = kom(['install', '--repair', '--yes', '--force-own', pCodex], s);
  assert('203 --force-own 后外站链接改指本仓', norm(realOf(pCodex) || '') === norm(realOf(KOM_DIR_FOR_TEST)), `实际 ${realOf(pCodex)}`);
  assert('203 --force-own 只处理指定路径', forced.code === 0, forced.out + forced.err);

  // ⑧ copy 宿主：重拷成真实目录，不建 junction
  assert('203 copy 宿主重拷成真实目录（不建 junction）', !isLink(pCodearts) && fs.existsSync(path.join(pCodearts, 'scripts', 'kom.mjs')), 'copy 宿主形态不对');

  // ⑨ 幂等：再跑一次零动作
  const again = kom(['install', '--repair', '--yes'], s);
  assert('203 连跑两次第二次零动作', /共 0 项待处理/.test(again.out), again.out);
}

function G204() {
  group('UG-05 wire 自检与 doctor --fix 白名单');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);

  // 指针块指向「旧副本」：wire 默认报错不改写
  const claude = path.join(s.tools, '.claude', 'CLAUDE.md');
  fs.mkdirSync(path.dirname(claude), { recursive: true });
  const oldCopy = path.join(s.dir, 'old-copy');
  fs.mkdirSync(oldCopy, { recursive: true });
  write(path.join(oldCopy, 'kom.mjs'), '// old\n');
  const block = [
    '<!-- keep-one-memory:start -->',
    '- 有 Node 时先跑一次 `node ' + path.join(oldCopy, 'kom.mjs').split(path.sep).join('/') + ' recall`：读记忆。',
    '<!-- keep-one-memory:end -->',
    '',
  ].join('\n');
  write(claude, block);

  const wire = kom(['wire'], s);
  assert('204 wire 指向别处时报错且退出码 1', wire.code === 1, wire.out + wire.err);
  assert('204 wire 默认不改写指针', read(claude).includes(oldCopy.split(path.sep).join('/')), '指针被静默改写');
  assert('204 wire 给出改写开关', /kom wire --rewrite/.test(wire.out + wire.err), wire.out + wire.err);

  const rewrite = kom(['wire', '--rewrite'], s);
  assert('204 wire --rewrite 才改写', rewrite.code === 0 && !read(claude).includes(oldCopy.split(path.sep).join('/')), rewrite.out + rewrite.err);

  // 只读模式：doctor --fix 拒收
  const ro = kom(['doctor', '--fix', '--yes'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('204 只读模式拒收 doctor --fix', ro.code === 1 && /KOM_READ_ONLY/.test(ro.out + ro.err), ro.out + ro.err);
  const ro2 = kom(['install', '--repair', '--yes'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('204 只读模式拒收 install --repair', ro2.code === 1 && /KOM_READ_ONLY/.test(ro2.out + ro2.err), ro2.out + ro2.err);

  // doctor --fix 走白名单：预演 + 落盘
  const fixDry = kom(['doctor', '--fix'], s);
  assert('204 doctor --fix 默认预演', /未加 --yes/.test(fixDry.out), fixDry.out);
  const fix = kom(['doctor', '--fix', '--yes'], s);
  assert('204 doctor --fix 落盘成功', fix.code === 0, fix.out + fix.err);
}

export const groups = [
  { n: 203, fn: G203 },
  { n: 204, fn: G204 },
];
