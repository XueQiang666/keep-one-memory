// groups-ad.mjs — 阶段四（安全与跨机器加固）
// CR-013 脱敏扩展 / CR-016 终端净化 / CR-017 安全对象模型 / CR-008 MEMVER 外部失效 / CR-015 审批根文件
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function spawnModule(s, code, opts = {}) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: opts.cwd ?? s.proj,
    encoding: 'utf8',
    input: opts.input,
    env: {
      ...process.env,
      KOM_HOME: opts.home ?? s.home,
      KOM_TOOLS_HOME: opts.tools ?? s.tools,
    },
  });
}

// 交互终端批准（仅测试用；与 groups-z G151 同型）
function approveInTty(s, id, opts = {}) {
  const moduleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'prefs.mjs')).href;
  const code = `Object.defineProperty(process.stdin, 'isTTY', { value: true });`
    + `Object.defineProperty(process.stdout, 'isTTY', { value: true });`
    + `const { cmdPref } = await import(${JSON.stringify(moduleUrl)});`
    + `await cmdPref('', { flags: {}, options: { approve: ${JSON.stringify(id)} } });`;
  return spawnModule(s, code, { ...opts, input: `approve ${id}\n` });
}

function G176() {
  group('阶段四 CR-013：harvest 脱敏覆盖常见令牌前缀与结构化凭据');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const fakeGithub = 'ghp_' + 'FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE';
  const fakeGitlab = 'gl' + 'pat-' + 'FAKEFAKEFAKEFAKE';
  const fakeSlack = 'xoxb-' + '123456789012-123456789012-FAKEFAKEFAKE';
  const fakeAws = 'AKIA' + 'FAKEFAKEFAKE1234';
  const fakeBearer = 'Bearer FAKEFAKETOKEN1234567890ABCDEF';
  const fakeKey = [
    '-----BEGIN ' + 'FAKE PRIVATE KEY-----',
    'FAKEPRIVATEKEYBODY0123456789',
    '-----END ' + 'FAKE PRIVATE KEY-----',
  ].join('\n');
  const content = [
    '# AGENTS.md',
    '普通说明：token bucket 是限流算法，sk-learn 是机器学习库，不应脱敏。',
    `GitHub 裸令牌 ${fakeGithub}`,
    `GitLab 裸令牌 ${fakeGitlab}`,
    `Slack 裸令牌 ${fakeSlack}`,
    `AWS 访问密钥 ${fakeAws}`,
    `请求头 ${fakeBearer}`,
    fakeKey,
  ].join('\n');
  write(path.join(s.proj, 'AGENTS.md'), content);

  const r = kom(['harvest', '--days', '1'], s);
  assert('CR-013 harvest 成功', r.code === 0, r.out + r.err);
  const out = read(path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`)) || '';
  assert('CR-013 采集文件存在', out.includes('记忆采集'), out.slice(0, 200));
  for (const [name, token] of [
    ['GitHub', fakeGithub], ['GitLab', fakeGitlab], ['Slack', fakeSlack],
    ['AWS', fakeAws], ['Bearer', fakeBearer],
  ]) {
    assert(`CR-013 ${name} 裸令牌不进入候选`, !out.includes(token), out.slice(0, 300));
  }
  assert('CR-013 私钥块整段脱敏', !out.includes('FAKEPRIVATEKEYBODY') && out.includes('〔已脱敏 · 私钥块〕'), out);
  assert('CR-013 普通文本不过度脱敏', out.includes('token bucket') && out.includes('sk-learn'), out);
}

function G177() {
  group('阶段四 CR-016：终端输出净化控制序列');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const ctrl = '\x1b]52;c;Zm9v\x07\x1b[31m红色\x1b[0m\x00\x01\x9b31m\x80\x1bPqDCSHIDDEN\x1b\\\x1b^PMHIDDEN\x9c\u2028可见中文';
  const entry = `- ${TODAY} · 控制序列探针：${ctrl}\n`;
  write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md')) || ''}${entry}`);

  const r = kom(['search', '控制序列'], s);
  assert('CR-016 search 成功', r.code === 0, r.out + r.err);
  const out = r.out + r.err;
  assert('CR-016 不输出 ESC', !out.includes('\x1b'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 不输出 BEL', !out.includes('\x07'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 不输出 NUL', !out.includes('\x00'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 不输出 C1 0x9b', !out.includes('\x9b'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 不输出 C1 0x80', !out.includes('\x80'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 不泄漏 DCS 载荷', !out.includes('DCSHIDDEN'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 不泄漏 PM 载荷', !out.includes('PMHIDDEN'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 可见中文保留', out.includes('可见中文'), JSON.stringify(out.slice(0, 300)));
  const frameTexts = [...out.matchAll(/<kom-memory-data>(.*)<\/kom-memory-data>/g)].map(m => { try { return JSON.parse(m[1]).text; } catch { return ''; } }).join('\n');
  assert('CR-016 Unicode 行分隔符保留（帧内转义、JSON.parse 还原）', out.includes('\\u2028') && frameTexts.includes('\u2028'), JSON.stringify(out.slice(0, 300)));
  assert('CR-016 行分隔符两侧文字保留', out.includes('红色') && out.includes('可见中文'), out);
}

function G178() {
  group('阶段四 CR-017：判噪表与学习表安全对象模型');

  const s = sandbox({ git: true, name: 'alpha' });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const s2 = sandbox({ git: true, name: 'beta' });
  kom(['init'], s2, { home: s.home });

  const dismiss1 = kom(['reflect', '--dismiss', '__proto__', '--reason', '原型键噪声'], s);
  assert('CR-017 项目 A 可登记 __proto__', dismiss1.code === 0, dismiss1.out + dismiss1.err);
  const tableA = JSON.parse(read(path.join(MEM(s), 'local', 'reflect', 'dismissed.json')) || 'null');
  assert('CR-017 __proto__ 保存为自有属性', !!tableA && Object.hasOwn(tableA.terms, '__proto__'), JSON.stringify(tableA));
  assert('CR-017 普通对象原型未被污染', Object.getPrototypeOf(tableA.terms) === Object.prototype && !Object.hasOwn(Object.prototype, 'date'), JSON.stringify(tableA));
  const tableABefore = read(path.join(MEM(s), 'local', 'reflect', 'dismissed.json'));
  const dismissDup = kom(['reflect', '--dismiss', '__PROTO__', '--reason', '重复'], s);
  assert('CR-017 大小写重复不新增键', dismissDup.code === 0 && read(path.join(MEM(s), 'local', 'reflect', 'dismissed.json')) === tableABefore, dismissDup.out + dismissDup.err);

  const dismiss2 = kom(['reflect', '--dismiss', '__proto__', '--reason', '原型键噪声'], s2, { home: s.home });
  assert('CR-017 项目 B 可登记 __proto__', dismiss2.code === 0, dismiss2.out + dismiss2.err);
  const learn = kom(['reflect', '--learn', '__proto__', '--reason', '跨项目噪声'], s);
  assert('CR-017 学习表可持久化 __proto__', learn.code === 0, learn.out + learn.err);
  const learnedRaw = read(path.join(s.home, 'local', 'reflect', 'learned-stopwords.json')) || '';
  const learned = JSON.parse(learnedRaw || 'null');
  assert('CR-017 学习表 __proto__ 为自有属性', !!learned && Object.hasOwn(learned.terms, '__proto__'), learnedRaw);
  assert('CR-017 学习表记录两条项目来源', learned?.terms?.__proto__?.count === 2, learnedRaw);
  const list = kom(['reflect', '--list-learned'], s);
  assert('CR-017 --list-learned 正常列出', list.code === 0 && list.out.includes('__proto__'), list.out + list.err);
}

function G179() {
  group('阶段四 CR-008：MEMVER 缓存随外部变化失效，写前强制重算');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const memoryUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'memory.mjs')).href;
  const projectUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'project.mjs')).href;
  const uiUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'ui.mjs')).href;
  const code = `import fs from 'node:fs'; import path from 'node:path';`
    + `const { findProject } = await import(${JSON.stringify(projectUrl)});`
    + `const { memVersion, assertVersion } = await import(${JSON.stringify(memoryUrl)});`
    + `const { collectUiData } = await import(${JSON.stringify(uiUrl)});`
    + `const proj = findProject(process.cwd());`
    + `const before = memVersion(proj);`
    + `const ui1 = collectUiData(proj).meta.ver;`
    + `fs.appendFileSync(path.join(proj.memDir, 'decisions.md'), '\\n- ${TODAY} · 外部编辑触发的 MEMVER 变化\\n');`
    + `const after = memVersion(proj);`
    + `const ui2 = collectUiData(proj).meta.ver;`
    + `let threw = false; try { assertVersion(proj, before.ver); } catch { threw = true; }`
    + `let freshChanged = false; try { freshChanged = memVersion(proj, { fresh: true }).ver === after.ver; } catch {}`
    + `console.log(JSON.stringify({ before: before.ver, after: after.ver, ui1, ui2, threw, freshChanged }));`;
  const r = spawnModule(s, code);
  assert('CR-008 进程内探针成功', r.status === 0, (r.stdout || '') + (r.stderr || ''));
  let data = null;
  try { data = JSON.parse((r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop()); } catch { /* 下面断言会给原始输出 */ }
  assert('CR-008 外部编辑后默认指纹变化', !!data && data.before !== data.after, r.stdout);
  assert('CR-008 控制台数据使用新指纹', !!data && data.ui1 !== data.ui2 && data.ui2 === data.after, r.stdout);
  assert('CR-008 写前校验不用陈旧缓存', !!data && data.threw === true, r.stdout);
  assert('CR-008 fresh 重算结果一致', !!data && data.freshChanged === true, r.stdout);
}

function G180() {
  group('阶段四 CR-015：审批证明根文件跨机同步与一次迁移');

  const s = sandbox({ git: true, name: 'alpha' });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const profile = path.join(s.home, 'profile.md');
  const queued = kom(['pref', '跨机批准偏好', '--sec', '沟通与协作', '--src', '跨机测试'], s);
  const id = queued.out.match(/待审队列：([a-f0-9]{12})/)?.[1];
  assert('CR-015 偏好进入待审队列', queued.code === 0 && !!id, queued.out + queued.err);
  const approved = approveInTty(s, id);
  assert('CR-015 交互批准成功', approved.status === 0, approved.stdout + approved.stderr);
  const rootFile = path.join(s.home, 'pref-approvals.jsonl');
  const rootRows = read(rootFile) || '';
  assert('CR-015 审批回执写到全局根文件', rootRows.includes('"hash"') && rootRows.includes('"host"'), rootRows);
  assert('CR-015 不再写 local 回执', !fs.existsSync(path.join(s.home, 'local', 'pref-approvals.jsonl')), 'local 回执不应新生');

  // 旧安装：回执只在 local/，根文件缺失 → wire 时一次性迁移并继续内联
  const legacy = path.join(s.home, 'local', 'pref-approvals.jsonl');
  write(legacy, rootRows);
  write(path.join(s.tools, '.claude', 'CLAUDE.md'), '# CLAUDE.md\n');
  fs.rmSync(rootFile, { force: true });
  fs.rmSync(path.join(s.home, 'local', 'pref-approvals.migrated'), { force: true });
  // 纯读派生（recall／doctor 的 inlinePrefProblems 路径）只识别旧回执，不得触发迁移写盘
  const wireUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'wire.mjs')).href;
  const readDerive = spawnModule(s,
    `const { profileInlinePrefs } = await import(${JSON.stringify(wireUrl)});`
    + `console.log(JSON.stringify({ prefs: profileInlinePrefs() }));`);
  assert('CR-015 纯读派生不迁移旧回执', readDerive.status === 0 && fs.existsSync(legacy) && !fs.existsSync(rootFile),
    (readDerive.stdout || '') + (readDerive.stderr || '') + ` legacy=${fs.existsSync(legacy)} root=${fs.existsSync(rootFile)}`);
  assert('CR-015 纯读派生仍识别旧回执', (readDerive.stdout || '').includes('跨机批准偏好'), readDerive.stdout + readDerive.stderr);
  const wired = kom(['wire'], s);
  assert('CR-015 迁移后 wire 成功', wired.code === 0, wired.out + wired.err);
  assert('CR-015 迁移生成根文件', !!read(rootFile) && read(rootFile).includes('"hash"'), read(rootFile) || '');
  assert('CR-015 迁移标记落盘', !!read(path.join(s.home, 'local', 'pref-approvals.migrated')), '缺少迁移标记');
  const pointer = read(path.join(s.tools, '.claude', 'CLAUDE.md')) || '';
  assert('CR-015 迁移后已批准条目仍内联', pointer.includes('跨机批准偏好'), pointer);

  // B 机：同步 A 的 profile / 基线 / 根回执，未批准条目仍不得内联
  const b = sandbox({ git: true, name: 'beta' });
  kom(['init', '--global'], b);
  kom(['init'], b);
  const bProfile = path.join(b.home, 'profile.md');
  write(bProfile, `${read(profile)}\n- 2026-12-02 · 未批准跨机条目 [必达]\n`);
  fs.copyFileSync(path.join(s.home, 'pref-baseline.json'), path.join(b.home, 'pref-baseline.json'));
  write(path.join(b.home, 'pref-approvals.jsonl'), rootRows);
  write(path.join(b.tools, '.claude', 'CLAUDE.md'), '# CLAUDE.md\n');
  const bWire = kom(['wire'], b);
  assert('CR-015 B 机 wire 成功', bWire.code === 0, bWire.out + bWire.err);
  const bPointer = read(path.join(b.tools, '.claude', 'CLAUDE.md')) || '';
  assert('CR-015 B 机跨主机回执仍内联', bPointer.includes('跨机批准偏好'), bPointer);
  assert('CR-015 B 机未批准条目不内联', !bPointer.includes('未批准跨机条目'), bPointer);
}

export const groups = [
  { n: 176, fn: G176 },
  { n: 177, fn: G177 },
  { n: 178, fn: G178 },
  { n: 179, fn: G179 },
  { n: 180, fn: G180 },
];
