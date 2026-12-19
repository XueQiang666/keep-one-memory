// groups-af.mjs — 2026-12-02 复审修复
// CR-016 统一终端净化 / doctor 外站链接诊断 / build 损坏 dist 自愈 / 空日志读取失败误报 / 审批回执校验
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function spawnModule(s, code) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
}

function G185() {
  group('复审 CR-016：终端输出层统一净化所有命令');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['batch', 'new', 'review'], s);
  kom(['batch', 'add', 'CR-016', '终端净化'], s);
  const probe = '前文\x1b]52;c;SECRET\x07中段\x1b[31m红\x00后文\u009b尾';
  const residue = kom(['batch', 'residue', 'CR-016', probe.replace('\x00', '')], s);
  assert('G185 残留写入成功', residue.code === 0, residue.err);
  // NUL 不能进 argv（Windows spawn 限制），写到批次文件里，确保 list 有真实的 NUL 可净化。
  const batchFile = fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('.md'));
  const batchPath = path.join(MEM(s), 'batches', batchFile);
  const batchRaw = read(batchPath) || '';
  write(batchPath, batchRaw.replace('尾（', '\x00尾（'));

  const listed = kom(['batch', 'list'], s);
  assert('G185 batch list 退出 0', listed.code === 0, listed.err);
  assert('G185 batch list 不输出 ESC', !listed.out.includes('\x1b'), JSON.stringify(listed.out.slice(0, 200)));
  assert('G185 batch list 不输出 BEL', !listed.out.includes('\x07'), JSON.stringify(listed.out.slice(0, 200)));
  assert('G185 batch list 不输出 NUL', !listed.out.includes('\x00'));
  assert('G185 batch list 不输出 C1', !/[\u0080-\u009f]/.test(listed.out));
  assert('G185 batch list 保留可见文本', listed.out.includes('前文') && listed.out.includes('中段') && listed.out.includes('后文'));
}

function G186() {
  group('复审 CR-010：doctor 不把外站链接误诊为普通拷贝');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  const outside = path.join(s.dir, 'outside-skill');
  fs.mkdirSync(outside, { recursive: true });
  write(path.join(outside, 'README.md'), 'outside\n');
  fs.mkdirSync(path.join(s.tools, '.claude', 'skills'), { recursive: true });
  fs.symlinkSync(outside, path.join(s.tools, '.claude', 'skills', 'keep-one-memory'), process.platform === 'win32' ? 'junction' : 'dir');

  const doctor = kom(['doctor'], s);
  assert('G186 doctor 退出码为 0/1', doctor.code === 0 || doctor.code === 1, doctor.err);
  assert('G186 明确识别外站链接', doctor.out.includes('链接指向其他目录'), JSON.stringify(doctor.out.slice(0, 400)));
  assert('G186 不误报普通拷贝过期', !doctor.out.includes('普通拷贝且已过期（与仓库差异 0 处'), JSON.stringify(doctor.out.slice(0, 400)));
}

function G187() {
  group('复审 CR-004：build 可以重建自身损坏的 dist/skill');

  const s = sandbox({ git: true });
  const dist = path.join(s.dir, 'dist-test');
  const first = kom(['build'], s, { env: { KOM_DIST_DIR: dist } });
  assert('G187 首次构建成功', first.code === 0, first.err);
  const komFile = path.join(dist, 'skill', 'scripts', 'kom.mjs');
  assert('G187 首次构建含 kom.mjs', fs.existsSync(komFile));
  fs.rmSync(komFile, { force: true });

  const second = kom(['build'], s, { env: { KOM_DIST_DIR: dist } });
  assert('G187 损坏后重建成功', second.code === 0, second.err);
  assert('G187 重建后 kom.mjs 恢复', fs.existsSync(komFile));
}

function G188() {
  group('复审 CR-009：空日志不是读取失败');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'log', `${TODAY}.md`), '');
  const reflect = kom(['reflect'], s);
  assert('G188 reflect 退出 0', reflect.code === 0, reflect.err);
  assert('G188 空日志不报读取失败', !reflect.out.includes('读取失败'), JSON.stringify(reflect.out.slice(0, 400)));
}

function G189() {
  group('复审 CR-015：审批回执按字段校验，不用字符串哨兵');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  const legacy = path.join(s.home, 'local', 'pref-approvals.jsonl');
  const hash = 'a'.repeat(64);
  const rows = [
    { id: 'a1', file: 'profile.md', hash, approvedAt: '2026-12-02T00:00:00Z', sourceProject: '/p', host: 'h1' },
    { id: 'a2', file: 'undefined-note.md', hash, approvedAt: '2026-12-02T00:00:00Z', sourceProject: '/p', host: 'h1' },
    { id: 'a3', file: 'profile.md', approvedAt: '2026-12-02T00:00:00Z', sourceProject: '/p', host: 'h1' },
  ];
  write(legacy, `${rows.map(r => JSON.stringify(r)).join('\n')}\n`);
  const moduleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'prefs.mjs')).href;
  const r = spawnModule(s, `const { ensurePrefApprovalsMigrated } = await import(${JSON.stringify(moduleUrl)});`
    + `ensurePrefApprovalsMigrated();`);
  assert('G189 迁移执行成功', r.status === 0, r.stderr);
  const rootRaw = read(path.join(s.home, 'pref-approvals.jsonl')) || '';
  const migrated = rootRaw.split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
  assert('G189 合法含 undefined 的文件名保留', migrated.some(x => x.file === 'undefined-note.md'), rootRaw);
  assert('G189 缺 hash 的坏行被丢弃', !migrated.some(x => !x.hash), rootRaw);
  assert('G189 迁移后行数为 2', migrated.length === 2, String(migrated.length));
}

export const groups = [
  { n: 185, fn: G185 },
  { n: 186, fn: G186 },
  { n: 187, fn: G187 },
  { n: 188, fn: G188 },
  { n: 189, fn: G189 },
];
