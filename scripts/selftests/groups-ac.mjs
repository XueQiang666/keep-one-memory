// groups-ac.mjs — 阶段三（CR-006 / CR-011 / CR-012 / CR-009 / CR-014）回归组 171–175
// 纪律：每条断言都对应 docs/plan/2026-12-02-code-review.md §三 的验收条件；先红后绿。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { assert, group, KOM, kom, MEM, read, sandbox, skip, TODAY, write } from '../selftest-harness.mjs';

function jsonCommands(raw) {
  let json = null;
  try { json = JSON.parse(raw); } catch { return []; }
  const out = [];
  for (const ev of Object.keys((json && json.hooks) || {})) {
    for (const e of json.hooks[ev] || []) {
      for (const h of (e && e.hooks) || []) {
        if (h && typeof h.command === 'string') out.push(h.command);
      }
    }
  }
  return out;
}

function customizeJson(file, marker) {
  const json = JSON.parse(read(file));
  let changed = false;
  for (const ev of Object.keys(json.hooks || {})) {
    for (const e of json.hooks[ev] || []) {
      for (const h of (e && e.hooks) || []) {
        if (typeof h.command === 'string' && h.command.includes(marker)
          && h.command.includes('--format=json')) {
          // 用户在 --format 之前加参数：旧宽正则会把它当成 kom 命令删掉。
          h.command = h.command.replace('--format=json', '--cwd /custom --format=json');
          changed = true;
        }
      }
    }
  }
  write(file, JSON.stringify(json, null, 2));
  return changed;
}

// 组 171：CR-006 —— hook 只认安装器生成的精确参数集
function G171() {
  group('171 CR-006 hook 只认安装器精确形态');
  const s = sandbox();
  const q = path.join(s.tools, '.qoder', 'settings.json');
  const t = path.join(s.tools, '.trae', 'hooks.json');
  const k = path.join(s.tools, '.kimi-code', 'config.toml');
  const d = path.join(s.tools, '.dsh', 'profiles', 'desktop', 'kom-hooks.json');
  write(q, JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }, null, 2));
  write(t, JSON.stringify({ version: 1, hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }, null, 2));
  write(k, '[[hooks]]\nevent = "SessionStart"\ncommand = "echo mine"\n');
  // DSH 钩子只在桥接插件就绪时安装：profile 里声明依赖、装有物理包、cordis 挂载指向 profile 内的 configPath。
  const profile = path.dirname(d);
  const pluginDir = path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code');
  fs.mkdirSync(pluginDir, { recursive: true });
  write(path.join(profile, 'package.json'), JSON.stringify({
    dependencies: { '@deepseek-ai/dsh-hooks-claude-code': '*' },
  }, null, 2));
  write(path.join(pluginDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-hooks-claude-code', version: '1.0.0' }, null, 2));
  write(path.join(profile, 'cordis.patch.yml'),
    `plugins:\n  - name: '@deepseek-ai/dsh-hooks-claude-code'\n    configPath: '${d}'\n`);
  write(d, '{}');

  const ins = kom(['hook', 'install'], s);
  assert('四宿主 hook 安装成功', ins.code === 0, ins.err || ins.out);

  const qBoot = jsonCommands(read(q)).filter(c => c.includes('boot'));
  const tBoot = jsonCommands(read(t)).filter(c => c.includes('boot'));
  const dBoot = jsonCommands(read(d)).filter(c => c.includes('boot'));
  assert('qoder 生成精确入口命令', qBoot.length === 1 && qBoot[0].includes('boot --entry=qoder --format=json'), qBoot.join(' | '));
  assert('trae 生成精确入口命令', tBoot.length === 1 && tBoot[0].includes('boot --entry=trae --format=json'), tBoot.join(' | '));
  assert('kimi TOML 生成精确入口命令', read(k).includes('boot --entry=kimi-code --format=json'), read(k));
  if (process.platform === 'win32') {
    assert('dsh PowerShell 生成只读入口命令',
      dBoot.length === 1 && dBoot[0].includes("KOM_READ_ONLY='1'; &")
        && dBoot[0].includes('boot --entry=dsh --format=json'), dBoot.join(' | '));
  } else {
    assert('dsh POSIX 生成只读入口命令',
      dBoot.length === 1 && dBoot[0].includes('KOM_READ_ONLY=1')
        && dBoot[0].includes('boot --entry=dsh --format=json'), dBoot.join(' | '));
  }
  assert('用户 JSON 命令安装后保留', read(q).includes('echo mine') && read(t).includes('echo mine'));
  assert('用户 TOML 命令安装后保留', read(k).includes('echo mine'));
  assert('qoder 安装同时写散场 capture 命令',
    jsonCommands(read(q)).some(c => c.includes('capture --entry=qoder --hook')), read(q));

  assert('qoder 自定义命令改写成功', customizeJson(q, 'boot --entry=qoder'), '未找到 qoder 生成命令');
  assert('trae 自定义命令改写成功', customizeJson(t, 'boot --entry=trae'), '未找到 trae 生成命令');
  const kCustom = read(k).replace(
    'boot --entry=kimi-code --format=json',
    'boot --cwd /custom --entry=kimi-code --format=json',
  );
  write(k, kCustom);
  assert('kimi 自定义命令改写成功', kCustom.includes('--cwd /custom'));

  // capture 与 boot 各有一条所有权正则：散场命令同样不能被误删。
  const qCaptureCustom = read(q).replace(
    'capture --entry=qoder --hook',
    'capture --cwd /custom --entry=qoder --hook',
  );
  write(q, qCaptureCustom);
  assert('qoder 散场命令可加自定义参数', qCaptureCustom.includes('capture --cwd /custom'));

  const dCustom = read(d).replace(
    'boot --entry=dsh --format=json',
    'boot --cwd /custom --entry=dsh --format=json',
  );
  write(d, dCustom);
  assert('dsh 自定义命令改写成功', dCustom.includes('--cwd /custom'));

  const un = kom(['hook', 'uninstall'], s);
  assert('hook 卸载成功', un.code === 0, un.err || un.out);
  assert('qoder 带 --cwd 的自定义命令不被误删', read(q).includes('--cwd /custom') && read(q).includes('echo mine'), read(q));
  assert('trae 带 --cwd 的自定义命令不被误删', read(t).includes('--cwd /custom') && read(t).includes('echo mine'), read(t));
  assert('kimi 带 --cwd 的自定义命令不被误删', read(k).includes('--cwd /custom') && read(k).includes('echo mine'), read(k));
  assert('dsh 带 --cwd 的自定义命令不被误删', read(d).includes('--cwd /custom'), read(d));

  // 旧版（0.0.79 之前）无 --entry 的 hook 仍要能被 install 识别并替换，否则迁移会留下两条。
  const legacy = `"${process.execPath}" "${KOM}" boot --format=plain`;
  const legacyCapture = `"${process.execPath}" "${KOM}" capture --hook`;
  write(q, JSON.stringify({
    hooks: {
      SessionStart: [
        { hooks: [{ type: 'command', command: 'echo mine' }] },
        { hooks: [{ type: 'command', command: legacy }] },
      ],
      SessionEnd: [
        { hooks: [{ type: 'command', command: legacyCapture }] },
      ],
    },
  }, null, 2));
  const re = kom(['hook', 'install'], s);
  assert('旧版无 --entry 命令可被安装器替换', re.code === 0, re.err || re.out);
  const after = jsonCommands(read(q)).filter(c => c.includes('boot'));
  assert('替换后只剩一条带 --entry 的入口', after.length === 1 && after[0].includes('boot --entry=qoder --format=json'), after.join(' | '));
  assert('旧版 boot --format 不再残留', !read(q).includes('boot --format=plain'), read(q));
  assert('旧版 capture --hook 也被替换',
    !read(q).includes('capture --hook')
      || jsonCommands(read(q)).filter(c => c.includes('capture')).length === 1
      && jsonCommands(read(q)).find(c => c.includes('capture')).includes('--entry=qoder'),
    read(q));
  assert('替换保留用户命令', read(q).includes('echo mine'));

  // 旧版 TOML 同样要能迁移，否则 kimi-code 会留下两条 SessionStart。
  write(k, '[[hooks]]\nevent = "SessionStart"\ncommand = "echo mine"\n'
    + `\n[[hooks]]\nevent = "SessionStart"\ncommand = ${JSON.stringify(legacy)}\n`);
  const rt = kom(['hook', 'install', '--target=kimi-code'], s);
  assert('旧版 TOML 命令可被安装器替换', rt.code === 0, rt.err || rt.out);
  const tomlAfter = read(k);
  assert('TOML 替换后只剩当前入口', tomlAfter.includes('--entry=kimi-code') && !tomlAfter.includes('boot --format=plain'), tomlAfter);
  assert('TOML 替换保留用户命令', tomlAfter.includes('echo mine'), tomlAfter);
}

// 组 172：CR-011 —— batch residue --clear 只清「闭环残留」分区
function G172() {
  group('172 CR-011 batch residue 只清目标分区');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  assert('批次建立', kom(['batch', 'new', 'cr011'], s).code === 0);
  const cur = read(path.join(MEM(s), 'batches', '.current')).trim();
  const file = path.join(MEM(s), 'batches', cur);
  kom(['batch', 'add', 'CR-006', '修复'], s);
  kom(['batch', 'residue', 'CR-006', '目标残留'], s);
  kom(['batch', 'residue', 'CR-006', '目标残留'], s);
  kom(['batch', 'residue', 'CR-007', '其他卡残留'], s);

  const before = read(file);
  // 其他分区里放一条同前缀行：旧实现整份过滤会把它一起删掉。
  write(file, `${before}\n## 其他分区\n\n- CR-006：分区外同名行\n`);
  // 直接改共享记忆后必须让读侧指纹追上，否则 --clear 的写前对账会按「被外部改过」拒写。
  const rc = kom(['recall'], s);
  assert('直接编辑后可重新读账', rc.code === 0, rc.err || rc.out);
  const r = kom(['batch', 'residue', 'CR-006', '--clear'], s);
  assert('清除命令退出码 0', r.code === 0, r.err || r.out);
  const after = read(file);
  assert('目标卡残留已清除', !after.includes('CR-006：目标残留'), after);
  assert('分区外同前缀行保留', after.includes('CR-006：分区外同名行'), after);
  assert('其他卡残留保留', after.includes('CR-007：其他卡残留'), after);
  assert('闭环残留分区仍在', after.includes('## 闭环残留'), after);
}

// 组 173：CR-012 —— 只读模式 ui 只允许 --out -
function G173() {
  group('173 CR-012 只读 ui 只允许 stdout');
  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);

  const outside = path.join(s.dir, 'outside', 'ui.html');
  const rOut = kom(['ui', '--out', outside], s, { env: { KOM_READ_ONLY: '1' } });
  assert('项目外 --out 被拒', rOut.code !== 0 && !fs.existsSync(outside), rOut.err || rOut.out);
  assert('拒绝原因说明只允许 --out -', /只允许 --out -/i.test(rOut.err || rOut.out), rOut.err || rOut.out);

  const reports = path.join(MEM(s), 'local', 'reports');
  const rDefault = kom(['ui'], s, { env: { KOM_READ_ONLY: '1' } });
  const defaultFiles = fs.existsSync(reports) ? fs.readdirSync(reports) : [];
  assert('只读默认产物不落盘', rDefault.code !== 0 && defaultFiles.length === 0, rDefault.err || rDefault.out);

  const rStdout = kom(['ui', '--out', '-'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('--out - 仍可用', rStdout.code === 0 && rStdout.out.includes('<html lang="zh-CN">'), rStdout.err || rStdout.out.slice(0, 120));
}

// 组 174：CR-009 —— reflect 快照读失败要显式计数，不输出误导性零候选
function G174() {
  group('174 CR-009 reflect 读取失败计数');
  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  const fixture = path.join(path.dirname(KOM), 'selftests', 'fixtures', 'read-failure.cjs');
  const nodeOpts = `--require ${fixture}`;

  const decisions = path.join(MEM(s), 'decisions.md');
  // 环境前置：打包版 Electron 等运行时可能忽略 NODE_OPTIONS，注入夹具没加载时会全红假象；
  // 先探针确认 --require 真的生效，不生效就显式跳过而不是产出 6 条环境假红。
  const probe = spawnSync(process.execPath, ['-e', `try { require('node:fs').readFileSync(${JSON.stringify(decisions)}); } catch { process.stdout.write('INJECTED'); }`], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: nodeOpts, KOM_TEST_UNREADABLE: decisions },
  });
  if (!String(probe.stdout).includes('INJECTED')) {
    skip('G174 读取失败注入', '当前运行时未加载 NODE_OPTIONS 预加载夹具（如打包版 Electron），跳过环境相关用例');
    return;
  }
  const r1 = kom(['reflect'], s, {
    env: { NODE_OPTIONS: nodeOpts, KOM_TEST_UNREADABLE: decisions },
  });
  const all1 = `${r1.out}${r1.err}`;
  assert('部分不可读：exit 0 但报告有计数', r1.code === 0 && all1.includes('读取失败 1 文件'), all1);
  assert('部分不可读：点名 decisions.md', all1.includes('decisions.md'), all1);
  assert('部分不可读：扫描量仍打印', all1.includes('扫描量：重复结论'), all1);

  const files = ['INDEX.md', 'decisions.md', 'conventions.md', 'open-loops.md']
    .map(f => path.join(MEM(s), f)).join('|');
  const r2 = kom(['reflect'], s, {
    env: { NODE_OPTIONS: nodeOpts, KOM_TEST_UNREADABLE: files },
  });
  const all2 = `${r2.out}${r2.err}`;
  assert('全部不可读：报告计数 4 文件', r2.code === 0 && all2.includes('读取失败 4 文件'), all2);
  assert('全部不可读：明确零候选不含这些文件', all2.includes('不能证明它们没有问题'), all2);
  assert('全部不可读：仍打印扫描量', all2.includes('扫描量：重复结论'), all2);

  // 同一份日志会被缺词与漏检两条路径各读一次；汇总必须按文件名去重（CR-009 计数准确）。
  const logFile = path.join(MEM(s), 'log', `${TODAY}.md`);
  write(logFile, '- 测试日志：读取失败去重\n');
  const r3 = kom(['reflect'], s, {
    env: { NODE_OPTIONS: nodeOpts, KOM_TEST_UNREADABLE: logFile },
  });
  const all3 = `${r3.out}${r3.err}`;
  assert('日志不可读只算一次', r3.code === 0 && all3.includes('读取失败 1 文件'), all3);
  assert('日志不可读点名文件名', all3.includes(`日志 ${path.basename(logFile)}`), all3);
}

// 组 175：CR-014 —— capture 的 git 状态证据覆盖删除 / 重命名 / 新增 / 混合
function G175() {
  group('175 CR-014 capture 删除与重命名证据');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
  g(['add', '.']);
  g(['commit', '-qm', 'memory']);

  const decisions = path.join(MEM(s), 'decisions.md');
  const conventions = path.join(MEM(s), 'conventions.md');
  const renamed = path.join(MEM(s), 'conventions-2.md');
  const added = path.join(MEM(s), 'new-file.md');
  const index = path.join(MEM(s), 'INDEX.md');
  fs.rmSync(decisions);
  fs.renameSync(conventions, renamed);
  write(added, '# 新文件\n');
  write(index, `${read(index)}\n<!-- 改动 -->\n`);
  g(['add', '-A']);

  const cap = kom(['capture'], s);
  assert('capture 成功', cap.code === 0, cap.err || cap.out);
  const pendingFile = path.join(MEM(s), 'local', 'pending', `${TODAY}.json`);
  let payload = null;
  try { payload = JSON.parse(read(pendingFile)); } catch { payload = null; }
  assert('pending 证据已落盘', !!payload && Array.isArray(payload.files), cap.out);
  const files = (payload && payload.files) || [];
  const find = (p) => files.find(f => f && f.path === p);

  assert('删除态记录 deleted:true', !!find('decisions.md') && find('decisions.md').deleted === true, JSON.stringify(files));
  const ren = find('conventions-2.md');
  assert('重命名目标有 mtime', !!ren && typeof ren.mtime === 'number', JSON.stringify(files));
  assert('重命名记录 renamedFrom', !!ren && ren.renamedFrom === 'conventions.md', JSON.stringify(files));
  const add = find('new-file.md');
  assert('纯新增有 mtime', !!add && typeof add.mtime === 'number', JSON.stringify(files));
  const mix = find('INDEX.md');
  assert('混合状态（修改）有 mtime', !!mix && typeof mix.mtime === 'number', JSON.stringify(files));
}

export const groups = [
  { n: 171, fn: G171 },
  { n: 172, fn: G172 },
  { n: 173, fn: G173 },
  { n: 174, fn: G174 },
  { n: 175, fn: G175 },
];
