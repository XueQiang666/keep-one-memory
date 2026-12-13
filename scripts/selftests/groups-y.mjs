import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, tidySandbox, write } from '../selftest-harness.mjs';
import { tryAcquireLock, lockFileFor } from '../lib/lock.mjs';
import { appendMetric } from '../lib/metrics.mjs';
import { writeRecord } from '../lib/pending.mjs';

function base() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function G140() {
  group('RT-5 观测账健康面：metrics 写失败不阻塞主命令');

  const s = base();
  const metrics = path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl');
  fs.mkdirSync(metrics, { recursive: true });
  const search = kom(['search', 'RT5_NEGATIVE_UNIQUE_4061'], s);
  assert('RT-5 负向探针：metrics 目录占位时 search 仍退出 0', search.code === 0, search.out + search.err);
  assert('RT-5 metrics 失败不连累漏检账', fs.existsSync(path.join(MEM(s), 'local', 'reflect', 'misses.jsonl')), search.out);

  const status = kom(['status'], s);
  assertIncludes('RT-5 status 显示 metrics 写失败', status.out, 'metrics 写失败 1');
  assertIncludes('RT-5 目录占位同时报不可读', status.out, 'metrics 不可读 1');
  assertIncludes('RT-5 status 显示近窗健康计数', status.out, '观测健康（近 7 天）');

  const doctor = kom(['doctor'], s);
  assertIncludes('RT-5 doctor 给观测账修复指引', doctor.out, '观测健康：metrics 写失败 1');
  assert('RT-5 健康旁路不改变 doctor 退出码', doctor.code === 0, doctor.out + doctor.err);
  assertIncludes('K-D01 只有健康告警时汇总警告数', doctor.out, '问题 0 项 / 警告 1 条');
  assert('K-D01 只有健康告警时 ! 行数与警告数相等', (doctor.out.match(/^! /gm) || []).length === 1, doctor.out);

  const cleanDoctor = kom(['doctor'], base());
  assert('K-D01 无告警时仍退出 0', cleanDoctor.code === 0, cleanDoctor.out + cleanDoctor.err);
  assertIncludes('K-D01 无告警时不输出 0/0 汇总', cleanDoctor.out, '体检通过：未发现问题');
  assert('K-D01 无告警时不输出问题/警告汇总', !cleanDoctor.out.includes('问题 0 项 / 警告 0 条'), cleanDoctor.out);

  const mixed = base();
  fs.mkdirSync(path.join(MEM(mixed), 'local', 'reflect', 'metrics.jsonl'), { recursive: true });
  fs.rmSync(path.join(MEM(mixed), '.gitattributes'));
  const mixedDoctor = kom(['doctor'], mixed);
  assert('K-D01 阻断问题仍退出 1', mixedDoctor.code === 1, mixedDoctor.out + mixedDoctor.err);
  assertIncludes('K-D01 混合场景分别汇总问题与警告', mixedDoctor.out, '问题 1 项 / 警告 1 条');
  assert('K-D01 混合场景 ! 行数与两项汇总相加相等', (mixedDoctor.out.match(/^! /gm) || []).length === 2, mixedDoctor.out);

  const improve = kom(['improve'], s);
  assertIncludes('RT-5 improve 消费观测健康证据', improve.out, 'IMP-OBS-HEALTH');
  assertIncludes('RT-5 improve 证据键含账本计数时间窗', improve.out, 'ledger=metrics count=1 windowDays=7');

  // ② 五本账的坏 JSONL 行分别计数，不能把坏行当成零事件。
  {
    const s = base();
    const dir = path.join(MEM(s), 'local', 'reflect');
    const rows = {
      'metrics.jsonl': { ts: `${TODAY}T09:00:00`, cmd: 'search' },
      'presented.jsonl': { ts: `${TODAY}T09:00:00`, cmd: 'search' },
      'hits.jsonl': { date: TODAY, file: 'glossary.md' },
      'misses.jsonl': { date: TODAY, q: '坏行探针' },
      'engine.jsonl': { date: TODAY, file: 'glossary.md', why: 'glossary-expand' },
    };
    for (const [name, row] of Object.entries(rows)) write(path.join(dir, name), `${JSON.stringify(row)}\n{bad json\n`);
    const status = kom(['status'], s);
    assertIncludes('RT-5 五本账坏行汇总', status.out, '当前坏行 5');
    for (const name of Object.keys(rows)) assertIncludes(`RT-5 ${name} 坏行点名`, status.out, `${name.replace('.jsonl', '')} 坏行 1`);
    const doctor = kom(['doctor'], s);
    assert('RT-5 坏行只旁路报告，doctor 仍退出 0', doctor.code === 0 && doctor.out.includes('观测健康：'), doctor.out + doctor.err);
  }

  // ③ 锁竞争跳写与零事件分开计数。
  {
    const s = base();
    const lock = tryAcquireLock(MEM(s), 'rt5-lock-hold');
    assert('RT-5 锁夹具成功持有', lock.ok, lock.error?.message || '');
    let search = null;
    if (lock.ok) {
      search = kom(['search', 'RT5_LOCK_SKIP_UNIQUE_4062'], s);
      lock.handle.release();
    }
    assert('RT-5 锁竞争时 search 仍退出 0', !!search && search.code === 0, search?.out + search?.err);
    const status = kom(['status'], s);
    assert('RT-5 跳写计数不等于零事件', /跳写 [1-9]\d*/.test(status.out), status.out);
    assertIncludes('RT-5 metrics 锁跳写点名', status.out, 'metrics 跳写 1');
  }

  // ③-b 锁文件损坏导致的创建/接管故障是写失败，不是锁竞争跳写。
  {
    const s = base();
    const lockPath = lockFileFor(MEM(s));
    fs.mkdirSync(lockPath, { recursive: true });
    const old = new Date(Date.now() - 10_000);
    fs.utimesSync(lockPath, old, old);
    let search = null;
    try {
      search = kom(['search', 'RT5_LOCK_ERROR_UNIQUE_4063'], s);
    } finally {
      fs.rmSync(lockPath, { recursive: true, force: true });
    }
    assert('RT-5 锁故障时 search 仍退出 0', search?.code === 0, search?.out + search?.err);
    const status = kom(['status'], s);
    assertIncludes('RT-5 锁故障计入写失败', status.out, 'metrics 写失败');
    assert('RT-5 锁故障不冒充跳写', !/metrics 跳写/.test(status.out), status.out);
  }

  // ④ 健康账有体积上限，最新故障不被旧事件挤掉。
  {
    const s = base();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.healthLedgerKB': 4 }));
    for (let i = 0; i < 120; i++) appendMetric({ root: s.proj, memDir: MEM(s) }, { cmd: 'rt5-cap', i });
    const p = path.join(MEM(s), 'local', 'reflect', 'health.jsonl');
    const raw = fs.readFileSync(p, 'utf8');
    assert('RT-5 健康账不超过配置上限', Buffer.byteLength(raw, 'utf8') <= 4 * 1024, String(Buffer.byteLength(raw, 'utf8')));
    assert('RT-5 健康账保留最新事件', raw.includes('"kind":"ok"') && raw.trim().split('\n').length > 1, raw.slice(-200));
  }
}

function consoleState(s) {
  const url = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
  const code = `import { collectConsoleState } from ${JSON.stringify(url)}; console.log(JSON.stringify(collectConsoleState()));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  try { return { code: r.status, state: JSON.parse(r.stdout), err: r.stderr }; }
  catch { return { code: r.status, state: null, err: r.stdout + r.stderr }; }
}

function G141() {
  group('RT-3 宿主运行回执：配置存在不等于运行成功');

  const s = base();
  fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
  kom(['install', '--link'], s);
  kom(['wire'], s);
  kom(['hook', 'install', '--target=qoder-cn'], s);
  const session = 'rt3-session';
  const start = Date.now() - 2000;
  writeRecord({ root: s.proj, memDir: MEM(s) }, TODAY, session, {
    firstAt: start, lastAt: Date.now(), runs: 1, files: [], commits: [], focus: '', next: [], logExists: true,
    sessionStart: start, host: 'test-host', entry: 'qoder-cn', session,
  });
  const boot = kom(['boot', '--entry=qoder-cn', '--format=json'], s, {
    input: JSON.stringify({ session_id: session, cwd: s.proj }),
  });
  const lastver = JSON.parse(read(path.join(MEM(s), '.kom-lastver.json')) || '{}');
  const bootAt = lastver.boots?.[session];
  assert('RT-3 真实 boot 按宿主入口写会话回执', boot.code === 0 && Number.isFinite(bootAt)
    && lastver.bootEntries?.[session] === 'qoder-cn', boot.out + boot.err + '\n' + JSON.stringify(lastver));
  assert('RT-3 boot JSON 仍输出可注入载荷', boot.code === 0 && JSON.parse(boot.out).hookSpecificOutput.additionalContext.includes('kom'), boot.out.slice(0, 200));

  const healthy = consoleState(s);
  const host = healthy.state?.hosts.find(h => h.id === 'qoder-cn');
  assert('RT-3 有回执时控制台显示运行正常', healthy.code === 0 && host?.runtime?.status === 'healthy', JSON.stringify(host) + healthy.err);
  assert('RT-3 回执含最近开场/散场/注入时间', host?.runtime?.lastStartAt === bootAt
    && Number.isFinite(host?.runtime?.lastEndAt) && host?.runtime?.lastInjectAt === bootAt, JSON.stringify(host?.runtime));
  assert('RT-3 静态配置与运行回执均健康才算 healthy', host?.healthy === true, JSON.stringify(host));

  const doctor = kom(['doctor'], s);
  assertIncludes('RT-3 doctor 显示宿主运行回执', doctor.out, 'Qoder CN 运行回执：运行正常');

  const sessionDir = path.join(MEM(s), 'local', 'pending', 'sessions', TODAY);
  for (const name of fs.readdirSync(sessionDir)) fs.rmSync(path.join(sessionDir, name), { force: true });
  fs.rmSync(path.join(MEM(s), '.kom-lastver.json'), { force: true });
  const missing = consoleState(s);
  const unverified = missing.state?.hosts.find(h => h.id === 'qoder-cn');
  assert('RT-3 负向探针：删回执后从健康转为未验证', unverified?.runtime?.status === 'unverified'
    && unverified.runtime.label === '已配置、未验证' && unverified.healthy === false, JSON.stringify(unverified));
  const doctorMissing = kom(['doctor'], s);
  assertIncludes('RT-3 doctor 不把静态配置冒充运行成功', doctorMissing.out, 'Qoder CN 运行回执：已配置、未验证');

  const derivedStart = Date.now() - 1000;
  writeRecord({ root: s.proj, memDir: MEM(s) }, TODAY, session, {
    firstAt: derivedStart, lastAt: Date.now(), runs: 1, files: [], commits: [], focus: '', next: [], logExists: true,
    sessionStart: derivedStart, host: 'test-host', entry: 'qoder-cn', session,
  });
  const derived = consoleState(s);
  const derivedHost = derived.state?.hosts.find(h => h.id === 'qoder-cn');
  assert('RT-3 boot 映射被裁剪后仍可用会话起点证明注入', derivedHost?.runtime?.status === 'healthy'
    && derivedHost.runtime.lastStartAt === derivedStart && derivedHost.runtime.lastInjectAt === derivedStart,
  JSON.stringify(derivedHost?.runtime));

  writeRecord({ root: s.proj, memDir: MEM(s) }, TODAY, session, {
    firstAt: derivedStart, lastAt: Date.now(), runs: 1, files: [], commits: [], focus: '', next: [], logExists: true,
    sessionStart: null, host: 'test-host', entry: 'qoder-cn', session,
  });
  const partial = consoleState(s);
  const partialHost = partial.state?.hosts.find(h => h.id === 'qoder-cn');
  assert('RT-3 负向探针：只有散场证据必须显示未知', partialHost?.runtime?.status === 'unknown'
    && partialHost.runtime.label === '未知' && partialHost.healthy === false, JSON.stringify(partialHost));
  assert('RT-3 未知态不伪造开场或注入时间', partialHost?.runtime?.lastStartAt == null
    && partialHost.runtime.lastInjectAt == null && Number.isFinite(partialHost.runtime.lastEndAt), JSON.stringify(partialHost?.runtime));
  const doctorPartial = kom(['doctor'], s);
  assertIncludes('RT-3 doctor 分开显示未知回执', doctorPartial.out, 'Qoder CN 运行回执：未知');

  const ancientBoot = Date.now() - 100 * 86400000;
  write(path.join(MEM(s), '.kom-lastver.json'), JSON.stringify({
    ver: 'rt3', fmt: 2, readTs: ancientBoot, bootTs: ancientBoot,
    boots: { 'ancient-session': ancientBoot }, bootEntries: { 'ancient-session': 'qoder-cn' },
  }));
  const mixed = consoleState(s);
  const mixedHost = mixed.state?.hosts.find(h => h.id === 'qoder-cn');
  assert('RT-3 旧开场不得被今日仅散场记录洗成健康', mixedHost?.runtime?.status === 'unknown'
    && mixedHost.healthy === false, JSON.stringify(mixedHost?.runtime));
  fs.rmSync(path.join(MEM(s), '.kom-lastver.json'), { force: true });

  // ② 过期阈值可配置，过期回执给出重开/重装出口。
  const old = Date.now() - 1.5 * 86400000;
  write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'runtime.receiptStaleDays': 1 }));
  writeRecord({ root: s.proj, memDir: MEM(s) }, TODAY, session, {
    firstAt: old, lastAt: old + 1000, runs: 1, files: [], commits: [], focus: 'SECRET_FOCUS_RT3', next: [], logExists: true,
    sessionStart: old, host: 'test-host', entry: 'qoder-cn', session,
  });
  write(path.join(MEM(s), '.kom-lastver.json'), JSON.stringify({
    ver: 'rt3', fmt: 2, readTs: old, bootTs: old,
    boots: { [session]: old }, bootEntries: { [session]: 'qoder-cn' },
  }));
  const stale = consoleState(s);
  const staleHost = stale.state?.hosts.find(h => h.id === 'qoder-cn');
  assert('RT-3 过期阈值生效并显示证据过期', staleHost?.runtime?.status === 'stale'
    && staleHost.runtime.label === '证据过期' && staleHost.runtime.ageDays >= 1, JSON.stringify(staleHost?.runtime));
  assertIncludes('RT-3 过期给重开或重装出口', staleHost?.runtime?.detail || '', '重开一个会话或重装钩子');
  assert('RT-3 回执投影不含记忆正文', !JSON.stringify(staleHost?.runtime).includes('SECRET_FOCUS_RT3'), JSON.stringify(staleHost?.runtime));

  // ③ DSH 只读宿主明确标注不可写，不伪造时间戳。
  fs.mkdirSync(path.join(s.tools, '.dsh'), { recursive: true });
  const dsh = consoleState(s);
  const dshHost = dsh.state?.hosts.find(h => h.id === 'dsh');
  assert('RT-3 DSH 显示只读运行证据不可写', dshHost?.runtime?.status === 'readonly'
    && dshHost.runtime.label === '只读，运行证据不可写', JSON.stringify(dshHost?.runtime));
  assert('RT-3 DSH 只读态不计入完整接入健康', dshHost?.healthy === false && dshHost.attention === true, JSON.stringify(dshHost));
  assert('RT-3 DSH 只读态使用告警色而非成功色', dshHost?.runtime?.tone === 'warn', JSON.stringify(dshHost?.runtime));
  assert('RT-3 DSH 不伪造开场或散场时间', dshHost?.runtime?.lastStartAt == null
    && dshHost?.runtime?.lastEndAt == null && dshHost?.runtime?.lastInjectAt == null, JSON.stringify(dshHost?.runtime));
  const doctorDsh = kom(['doctor'], s);
  assertIncludes('RT-3 doctor 点名 DSH 只读状态', doctorDsh.out, 'DSH 运行回执：只读，运行证据不可写');
}

function G142() {
  group('RT-6 登记册生命周期：分母只算活跃，退册先预览');

  const s = base();
  const p2 = path.join(s.dir, 'active-two');
  const missing = path.join(s.dir, 'missing-project');
  const uninit = path.join(s.dir, 'uninitialized-project');
  const archived = path.join(s.dir, 'archived-project');
  const outside = path.join(s.dir, 'outside-missing-project');
  const sameRule = '- 2026-11-25 · 记忆层改完必须提交入库，只留在本机等于没写，换机器就读不到';
  for (const root of [p2, archived]) {
    fs.mkdirSync(path.join(root, '.keep-memory'), { recursive: true });
    write(path.join(root, '.keep-memory', 'INDEX.md'), '# 项目索引\n');
    write(path.join(root, '.keep-memory', 'conventions.md'), `# 约定\n\n${sameRule}\n`);
  }
  fs.mkdirSync(uninit, { recursive: true });
  write(path.join(MEM(s), 'conventions.md'), `# 约定\n\n${sameRule}\n`);
  const row = (name, root, pitch = '-') => `| ${name} | ${root} | - | .keep-memory | ${pitch} | ${TODAY} |`;
  const doc = (inside, out = []) => '# 项目登记\n\n| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 |\n|---|---|---|---|---|---|\n'
    + '<!-- keep-one-memory:projects:start -->\n' + inside.join('\n') + '\n<!-- keep-one-memory:projects:end -->\n'
    + (out.length ? `${out.join('\n')}\n` : '');
  const reg = path.join(s.home, 'projects.md');
  write(reg, doc([
    row(path.basename(p2), p2), row(path.basename(s.proj), s.proj), row('missing-project', missing),
    row('uninitialized-project', uninit), row('archived-project', archived, '[已归档]'),
  ], [row('outside-missing-project', outside)]));

  const cross = kom(['status', '--cross'], s);
  assert('RT-6 status --cross 报四态生命周期计数', cross.code === 0
    && cross.out.includes('活跃 2 · 存在未初始化 1 · 路径缺失 2 · 已归档 1'), cross.out + cross.err);
  assertIncludes('RT-6 缺失名单同时含块内与块外', cross.out, 'missing-project、outside-missing-project');
  assertIncludes('RT-6 跨项目分母只算活跃项目', cross.out, '已扫描 2 个项目');
  assertIncludes('RT-6 活跃项目仍正常产生跨项目候选', cross.out, '跨项目模式候选 1 组');

  write(reg, doc([
    row(path.basename(s.proj), s.proj), row('missing-project', missing),
    row('uninitialized-project', uninit), row('archived-project', archived, '[已归档]'),
  ]));
  const one = kom(['status', '--cross'], s);
  assertIncludes('RT-6 只有一个活跃项目时分母为 1', one.out, '已扫描 1 个项目');
  assertIncludes('RT-6 缺失/未初始化/归档不制造跨项目候选', one.out, '跨项目模式候选：无');

  const forgetDoc = doc([row(path.basename(s.proj), s.proj)], [row(path.basename(s.proj), path.join(s.dir, 'other-proj'))]);
  write(reg, forgetDoc);
  const before = read(reg);
  const preview = kom(['forget', '--dry-run', '--dir', s.proj], s);
  assert('RT-6 forget --dry-run 退出 0 且不写盘', preview.code === 0 && read(reg) === before, preview.out + preview.err);
  assertIncludes('RT-6 预览同时报块内与块外', preview.out, '块内 1 行');
  assertIncludes('RT-6 预览点名块外行', preview.out, '块外 1 行');
  assertIncludes('RT-6 预览给显式确认命令', preview.out, '确认执行：kom forget');
  assertIncludes('RT-6 默认预览直接给块外 --force 指引', preview.out, 'kom forget --force');

  const forcePreview = kom(['forget', '--dry-run', '--force', '--dir', s.proj], s);
  assertIncludes('RT-6 --force 预览包含块外行', forcePreview.out, '将移除 2 行');
  assert('RT-6 --force 预览也不写盘', read(reg) === before, '');
  const ro = kom(['forget', '--dry-run', '--dir', s.proj], s, { env: { KOM_READ_ONLY: '1' } });
  assert('RT-6 只读模式允许退册预演', ro.code === 0, ro.out + ro.err);

  const actual = kom(['forget', '--dir', s.proj], s);
  assert('RT-6 实际退册移除块内行', actual.code === 0 && !read(reg).includes(`| ${path.basename(s.proj)} | ${s.proj} |`), actual.out + actual.err);
  assertIncludes('RT-6 默认退册显式提示块外行仍保留', actual.out, '块外');
  assert('RT-6 退册不删项目记忆数据', fs.existsSync(path.join(MEM(s), 'INDEX.md')), '');

  write(reg, forgetDoc);
  const forced = kom(['forget', '--force', '--dir', s.proj], s);
  assert('RT-6 --force 实际退册一并移除块外行', forced.code === 0
    && !read(reg).split('\n').some(l => l.startsWith(`| ${path.basename(s.proj)} |`)), forced.out + forced.err);

  const noBlockDoc = '# 项目登记\n\n| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 |\n|---|---|---|---|---|---|\n'
    + `${row(path.basename(s.proj), s.proj)}\n`;
  write(reg, noBlockDoc);
  const noBlock = kom(['forget', '--dry-run', '--force', '--dir', s.proj], s);
  assertIncludes('RT-6 无标记块预演明示实际会拒绝', noBlock.out, '实际退册会拒绝');
  assertIncludes('RT-6 无标记块预演不伪造移除数', noBlock.out, '将移除 0 行');
  assert('RT-6 无标记块预演不写盘', read(reg) === noBlockDoc, '');
}

function G143() {
  group('R1 recall 日志枚举后读取失败应跳过');

  const s = base();
  const log = path.join(MEM(s), 'log', `${TODAY}.md`);
  write(log, '# 当日日志\n\n## 完成\n\n- R1 夹具\n');
  const cli = path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs');
  const code = `import fs from 'node:fs';
    const target = ${JSON.stringify(log)};
    const orig = fs.statSync;
    fs.statSync = function(p, ...args) {
      if (String(p) === target) {
        fs.rmSync(target, { force: true });
        throw new Error('injected log stat failure');
      }
      return orig.call(this, p, ...args);
    };
    process.argv = [process.execPath, ${JSON.stringify(cli)}, 'recall'];
    await import(${JSON.stringify(pathToFileURL(cli).href)});`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_READ_ONLY: '1' },
  });
  assert('R1 负向探针：日志枚举后被删 recall 不崩', r.status === 0, r.stdout + r.stderr);
  assert('R1 失败日志不进入注入清单', !r.stdout.includes(`LOG    ${log}`), r.stdout);
  assertIncludes('R1 明确报告跳过失败日志', r.stdout, '日志读取失败');
}

function declaredFunctions(src) {
  const lines = String(src).split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const decl = lines[i].match(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/);
    const arrow = lines[i].match(/^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{/);
    const name = decl?.[1] || arrow?.[1];
    if (!name) continue;
    let j = i + 1;
    while (j < lines.length && !/^}\s*;?\s*(?:\/\/.*)?$/.test(lines[j])) j++;
    out.push({ name, start: i, end: Math.min(j, lines.length - 1), body: lines.slice(i, j + 1).join('\n') });
  }
  return out;
}

function tidyFenceProblems(src) {
  const lines = String(src).split(/\r?\n/);
  const fns = declaredFunctions(src);
  const calls = [];
  const problems = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trimStart().startsWith('//') || !lines[i].includes('itemBlocks(')) continue;
    const fn = fns.find(f => i >= f.start && i <= f.end);
    calls.push({ line: i + 1, fn: fn?.name || '' });
    if (!fn) problems.push(`itemBlocks 调用未归属函数（第 ${i + 1} 行）`);
    else if (!/\bfenceStates\s*\(/.test(fn.body)) problems.push(`${fn.name} 的 itemBlocks 未使用 fenceStates（第 ${i + 1} 行）`);
  }
  return { calls, problems };
}

function ledgerLockProblems(sources) {
  const candidates = [];
  const problems = [];
  for (const [file, src] of Object.entries(sources)) {
    if (!/['"`]local\/[^'"`]+\.jsonl['"`]/.test(src)) continue;
    for (const fn of declaredFunctions(src)) {
      const writes = /\b(?:writeText|writeJsonlLines|appendJsonl|updateJsonl)\s*\(/.test(fn.body);
      const reads = /\b(?:readForRewrite|readJsonlLines|updateJsonl)\s*\(/.test(fn.body);
      if (!writes || (!reads && !/\bappendJsonl\s*\(/.test(fn.body))) continue;
      candidates.push(`${file}:${fn.name}`);
      if (!/\b(?:withBestEffortLock|holdsLock|observeLedgerWrite)\s*\(/.test(fn.body)) {
        problems.push(`${file}:${fn.name} 追加 local 账本未进锁`);
      }
    }
  }
  const wrapped = candidates.some(c => /^(?:metrics|presented|misses|engine|hits)\.mjs:/.test(c));
  const wrapper = declaredFunctions(sources['health.mjs'] || '').find(f => f.name === 'observeLedgerWrite');
  if (wrapped && (!wrapper || !/\bwithBestEffortLock\s*\(/.test(wrapper.body))) {
    problems.push('observeLedgerWrite wrapper 本身未进 withBestEffortLock');
  }
  return { candidates, problems };
}

function editorGuardProblems(sources) {
  const modules = ['wire.mjs', 'install.mjs', 'hooks.mjs'];
  const guarded = modules.filter(file => /\bassertEditorWriteSafe\s*\(/.test(sources[file] || ''));
  const problems = modules.filter(file => !guarded.includes(file))
    .map(file => `${file} 写编辑器配置未过 assertEditorWriteSafe`);
  const defs = Object.entries(sources).filter(([, src]) => /^(?:export\s+)?function\s+underTmp\s*\(/m.test(src)).map(([file]) => file);
  if (defs.length !== 1 || defs[0] !== 'base.mjs') problems.push(`underTmp 定义不唯一：${defs.join('、') || '无'}`);
  return { count: guarded.length + (defs.length === 1 && defs[0] === 'base.mjs' ? 1 : 0), problems };
}

const ADR_GUARDS = [
  // RC-04 起 search 的 searchUnits 多传 exp 模式；RC-06 起 adr 判定改由记忆层文件表派生
  // （`t.adr`）并保留 category 兜底。守卫语义没变：decisions 的检索必须带 adr 模式。
  { file: 'search.mjs', patterns: [/searchUnits\(md,\s*\{\s*adr:\s*t\.adr === true \|\| t\.category === 'decisions',\s*exp:\s*!!t\.expUnit\s*\}\)/], mutate: s => s.replace(/adr:\s*t\.adr === true \|\| t\.category === 'decisions'/, 'adr: false') },
  { file: 'lifecycle.mjs', patterns: [/searchUnits\(md,\s*\{\s*adr:\s*f === 'decisions\.md'\s*\}\)/], mutate: s => s.replace(/adr:\s*f === 'decisions\.md'/, 'adr: false') },
  { file: 'reflect-read-extra.mjs', patterns: [/searchUnits\(md,\s*\{\s*adr:\s*f === 'decisions\.md'\s*\}\)/], mutate: s => s.replace(/adr:\s*f === 'decisions\.md'/, 'adr: false') },
  { file: 'hits.mjs', patterns: [/\[false,\s*true\]\.some\(adr => searchUnits\(md,\s*\{\s*adr\s*\}\)\.some\(/], mutate: s => s.replace(/\[false,\s*true\]\.some\(adr => searchUnits\(md,\s*\{\s*adr\s*\}\)\.some\(/, 'searchUnits(md).some(') },
  // ADR 的 readText 走 adr 模式、conventions 走 exp 模式：两条都要登记，否则别名覆盖率会
  // 拿错切分口径（RC-04 前是 8/20，之后是 8/8）
  { file: 'recall.mjs', patterns: [/ALIAS_FILES = \[\['decisions\.md',\s*\{\s*adr:\s*true\s*\}\]/, /aliasCoverage\([^\n]*,\s*mode\s*\)/], mutate: s => s.replace(/\['decisions\.md',\s*\{\s*adr:\s*true\s*\}\]/, "['decisions.md', {}]") },
];

function adrGuardProblems(sources) {
  const collected = ADR_GUARDS.filter(rule => rule.patterns.every(re => re.test(sources[rule.file] || '')));
  const problems = ADR_GUARDS.filter(rule => !collected.includes(rule))
    .map(rule => `${rule.file} 的 decisions 消费未传 adr 或双解析`);
  return { count: collected.length, problems };
}

function G144() {
  group('ARCH-1 表驱动源码守卫：四族不变量非零采集且移除即红');

  const libDir = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
  const sources = Object.fromEntries(fs.readdirSync(libDir).filter(f => f.endsWith('.mjs')).map(f => [f, read(path.join(libDir, f)) || '']));
  const guards = [
    {
      id: 'tidy-fence', file: 'tidy.mjs',
      count: () => tidyFenceProblems(sources['tidy.mjs']).calls.length,
      problems: src => tidyFenceProblems(src).problems,
      mutate: src => src.replace('const fenced = fenceStates(lines); // 每轮重算：上一轮搬走条目后围栏归属可能整体上移', 'const fenced = [];'),
    },
    {
      id: 'ledger-lock', file: 'metrics.mjs',
      count: () => ledgerLockProblems(sources).candidates.length,
      problems: src => ledgerLockProblems({ ...sources, 'metrics.mjs': src }).problems,
      mutate: src => src.replace(/\bobserveLedgerWrite\s*\(/g, 'unlockedLedgerWrite('),
    },
    {
      id: 'editor-write', file: 'install.mjs',
      count: () => editorGuardProblems(sources).count,
      problems: src => editorGuardProblems({ ...sources, 'install.mjs': src }).problems,
      mutate: src => src.replace(/\bassertEditorWriteSafe\s*\(/g, 'uncheckedEditorWrite('),
    },
    {
      id: 'decisions-adr', file: 'lifecycle.mjs',
      count: () => adrGuardProblems(sources).count,
      problems: src => adrGuardProblems({ ...sources, 'lifecycle.mjs': src }).problems,
      mutate: ADR_GUARDS.find(rule => rule.file === 'lifecycle.mjs').mutate,
    },
  ];

  for (const guard of guards) {
    assert(`ARCH-1 ${guard.id} 非零采集`, guard.count() > 0, '0');
    assert(`ARCH-1 ${guard.id} 当前源码通过`, guard.problems(sources[guard.file]).length === 0,
      guard.problems(sources[guard.file]).join('；'));
    const mutated = guard.mutate(sources[guard.file]);
    assert(`ARCH-1 ${guard.id} 移除守卫后必红`, mutated !== sources[guard.file]
      && guard.problems(mutated).length > 0, '变异未被守卫检出');
  }
}

function G145() {
  group('ARCH-2 ADR 指纹往返：search id 可被 cold 与 hit 读回');

  const s = base();
  write(path.join(MEM(s), 'decisions.md'), [
    '# 决策记录（decisions）', '',
    `### ${DAYS_AGO(100)} · 往返锚点甲`,
    '- 背景：验证 search 与生命周期、命中账使用同一 ADR 单元',
    '- 决定：往返唯一词甲按内容指纹认条',
    '',
    `### ${DAYS_AGO(100)} · 往返锚点乙`,
    '- 决定：另一条决策不共享指纹',
    '',
  ].join('\n'));

  const search = kom(['search', '往返唯一词甲'], s);
  const fullId = search.out.match(/id：((?:\.keep-memory\/)?decisions\.md:[a-f0-9]{10})/)?.[1];
  const id = fullId?.split(':').pop();
  assert('ARCH-2 search 输出 ADR id', search.code === 0 && !!fullId, search.out + search.err);

  const cold = kom(['reflect', '--cold', fullId], s);
  assert('ARCH-2 search 完整 id 可被 reflect --cold 读回', cold.code === 0 && !cold.out.includes('未命中'), cold.out + cold.err);
  assertIncludes('ARCH-2 已展示 ADR 不判冷', cold.out, '不冷：展示账最近');

  const logged = kom(['log', `ARCH-2 往返验证 hit: ${fullId}`, '--note'], s);
  assert('ARCH-2 search 完整 id 可被 hit 读回且不报无效', logged.code === 0 && !logged.out.includes('命中记账跳过'), logged.out + logged.err);
  const hits = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
  assert('ARCH-2 hit 账保留同一 ADR 指纹', hits.includes(`"file":"${fullId.slice(0, fullId.lastIndexOf(':'))}"`) && hits.includes(`"fp":"${id}"`), hits);

  const changed = read(path.join(MEM(s), 'decisions.md')).replace('往返唯一词甲', '往返唯一词甲已改');
  write(path.join(MEM(s), 'decisions.md'), changed);
  kom(['memver'], s);
  const stale = kom(['log', `ARCH-2 过期指纹 hit: ${fullId}`, '--note'], s);
  assertIncludes('ARCH-2 负向探针：ADR 内容变化后旧 id 被拒', stale.out, '命中记账跳过');
  const hitsAfter = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
  assert('ARCH-2 过期 id 不污染命中账', (hitsAfter.match(/往返唯一词甲/g) || []).length === 0
    && (hitsAfter.match(/"fp":"/g) || []).length === 1, hitsAfter);
}

function miaoshouSandbox() {
  const s = base();
  fs.mkdirSync(path.join(s.tools, '.catpaw'), { recursive: true });
  for (const account of ['acct-a', 'acct-b']) {
    fs.mkdirSync(path.join(s.tools, '.meituan-catpaw', account, 'skills'), { recursive: true });
    fs.mkdirSync(path.join(s.tools, '.meituan-catpaw', account, 'app-extensions'), { recursive: true });
  }
  return s;
}

function G146() {
  group('妙手宿主接入：稳定规则入口、账号级技能与 App Extension 钩子');

  const s = miaoshouSandbox();
  const agents = path.join(s.tools, '.catpaw', 'AGENTS.md');
  const wire = kom(['wire'], s);
  assert('妙手 wire 创建稳定全局规则入口', wire.code === 0 && fs.existsSync(agents), wire.out + wire.err);
  assertIncludes('妙手指针块可被规则加载器识别', read(agents), 'keep-one-memory:start');

  const link = kom(['install', '--link'], s);
  assert('妙手 install --link 退出 0', link.code === 0, link.out + link.err);
  for (const account of ['acct-a', 'acct-b']) {
    const target = path.join(s.tools, '.meituan-catpaw', account, 'skills', 'keep-one-memory');
    let real = '';
    try { real = fs.realpathSync(target); } catch { /* 缺失 */ }
    // 源的两种合法形态：仓库整目录，或构建后的标准安装包 dist/skill
    const body = path.resolve(KOM_DIR_FOR_TEST).toLowerCase();
    const packaged = path.join(body, 'dist', 'skill');
    assert(`妙手技能链接进入账号 ${account}`, real.toLowerCase() === body || real.toLowerCase() === packaged, `${target} → ${real}`);
  }
  assert('妙手不把技能链到错误的稳定目录', !fs.existsSync(path.join(s.tools, '.catpaw', 'skills', 'keep-one-memory')), '');

  const occupied = path.join(s.tools, '.meituan-catpaw', 'acct-a', 'skills', 'keep-one-memory');
  fs.rmSync(occupied, { force: true });
  fs.mkdirSync(occupied, { recursive: true });
  write(path.join(occupied, 'USER.md'), 'keep');
  const again = kom(['install', '--link'], s);
  assert('妙手技能链接不覆盖用户占用路径', again.code === 0 && read(path.join(occupied, 'USER.md')) === 'keep', again.out + again.err);

  fs.rmSync(path.join(occupied, 'USER.md'), { force: true });
  fs.rmdirSync(occupied);
  const hook = kom(['hook', 'install', '--target=miaoshou'], s);
  assert('妙手 hook install 退出 0', hook.code === 0, hook.out + hook.err);
  for (const account of ['acct-a', 'acct-b']) {
    const root = path.join(s.tools, '.meituan-catpaw', account, 'app-extensions');
    const registry = JSON.parse(read(path.join(root, 'installed', 'extensions.json')) || '[]');
    const state = JSON.parse(read(path.join(root, 'state.json')) || '{}');
    const row = registry.find(x => x.identifier?.id === 'kom.keep-one-memory');
    assert(`妙手 ${account} 扩展登记存在`, !!row && row.metadata?.source === 'local', JSON.stringify(registry));
    assert(`妙手 ${account} 扩展默认启用`, state.enabled?.['kom.keep-one-memory'] === true, JSON.stringify(state));
    const pkg = row ? path.join(root, 'installed', row.relativeLocation) : '';
    const manifest = pkg ? JSON.parse(read(path.join(pkg, 'extension.json')) || '{}') : {};
    const code = pkg ? read(path.join(pkg, 'extension.js')) || '' : '';
    assert(`妙手 ${account} 扩展声明 chat.hooks`, manifest.capabilities?.includes('chat.hooks'), JSON.stringify(manifest));
    assertIncludes(`妙手 ${account} 开场钩子调用 boot`, code, '"boot", "--entry=miaoshou", "--format=json"');
    assertIncludes(`妙手 ${account} 散场钩子调用 capture`, code, '"capture", "--entry=miaoshou", "--hook"');
    const syntax = spawnSync(process.execPath, ['--check', path.join(pkg, 'extension.js')], { encoding: 'utf8' });
    assert(`妙手 ${account} 生成扩展语法有效`, syntax.status === 0, syntax.stderr);
  }

  const root = path.join(s.tools, '.meituan-catpaw', 'acct-a', 'app-extensions');
  const statePath = path.join(root, 'state.json');
  const state = JSON.parse(read(statePath) || '{}');
  state.version = 2;
  state.enabled['kom.keep-one-memory'] = false;
  write(statePath, `${JSON.stringify(state, null, '\t').replace(/\n/g, '\r\n')}\r\n`);
  const reinstalled = kom(['hook', 'install', '--target=miaoshou'], s);
  const stateAfter = JSON.parse(read(statePath) || '{}');
  assert('妙手安装保留宿主 state version', reinstalled.code === 0 && stateAfter.version === 2, reinstalled.out + reinstalled.err + read(statePath));
  assert('妙手安装保留宿主缩进与 CRLF', read(statePath).includes('\t') && read(statePath).includes('\r\n'), read(statePath));

  const registryPath = path.join(root, 'installed', 'extensions.json');
  const registryBefore = read(registryPath);
  const stateBefore = read(statePath);
  const second = kom(['hook', 'install', '--target=miaoshou'], s);
  assert('妙手 hook 重复安装幂等', second.code === 0 && read(registryPath) === registryBefore && read(statePath) === stateBefore, second.out + second.err);
  const status = kom(['hook', 'status', '--target=miaoshou'], s);
  assert('妙手 hook status 识别扩展已装', status.code === 0 && /妙手.*已装/.test(status.out), status.out + status.err);

  write(registryPath, '{bad json');
  const broken = kom(['hook', 'install', '--target=miaoshou'], s);
  assert('妙手负向探针：损坏登记册拒写且不覆盖', broken.code !== 0 && read(registryPath) === '{bad json', broken.out + broken.err);
  write(registryPath, registryBefore);
  write(statePath, stateBefore);

  const uninstall = kom(['hook', 'uninstall', '--target=miaoshou'], s);
  assert('妙手 hook uninstall 退出 0', uninstall.code === 0, uninstall.out + uninstall.err);
  for (const account of ['acct-a', 'acct-b']) {
    const extRoot = path.join(s.tools, '.meituan-catpaw', account, 'app-extensions');
    const registry = JSON.parse(read(path.join(extRoot, 'installed', 'extensions.json')) || '[]');
    const state = JSON.parse(read(path.join(extRoot, 'state.json')) || '{}');
    assert(`妙手 ${account} 卸载移除登记`, !registry.some(x => x.identifier?.id === 'kom.keep-one-memory'), JSON.stringify(registry));
    assert(`妙手 ${account} 卸载移除启用位`, state.enabled?.['kom.keep-one-memory'] === undefined, JSON.stringify(state));
  }

  const noAccount = sandbox({ git: true });
  kom(['init', '--global'], noAccount);
  fs.mkdirSync(path.join(noAccount.tools, '.catpaw'), { recursive: true });
  const missing = kom(['hook', 'install', '--target=miaoshou'], noAccount);
  assert('妙手负向探针：无账号目录不凭空安装扩展', missing.code !== 0 && /账号/.test(missing.err + missing.out), missing.out + missing.err);
}

function applyConsoleInSandbox(s, plans) {
  const url = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
  const code = `import { applyConsolePlans } from ${JSON.stringify(url)}; console.log(JSON.stringify(applyConsolePlans(${JSON.stringify(plans)})));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  try { return { code: r.status, result: JSON.parse(r.stdout), err: r.stderr }; }
  catch { return { code: r.status, result: null, err: r.stdout + r.stderr }; }
}

function G147() {
  group('妙手配置后台：多账号预演、备份应用与卸载');

  const s = miaoshouSandbox();
  const before = consoleState(s);
  const host = before.state?.hosts.find(h => h.id === 'miaoshou');
  assert('控制台识别妙手宿主', before.code === 0 && host?.installed === true, JSON.stringify(host) + before.err);
  assert('控制台妙手指针待写入', host?.pointer?.label === '待写入', JSON.stringify(host?.pointer));
  assert('控制台妙手技能待链接', host?.skill?.label === '待链接', JSON.stringify(host?.skill));
  assert('控制台妙手钩子待安装', host?.hook?.tone === 'warn', JSON.stringify(host?.hook));
  const plans = before.state?.repairPlans.filter(p => p.hostId === 'miaoshou') || [];
  assert('控制台为妙手生成三类修复计划', ['pointer-wire', 'skill-link', 'hook-install'].every(kind => plans.some(p => p.kind === kind)), JSON.stringify(plans));
  const skillPlan = plans.find(p => p.kind === 'skill-link');
  assert('妙手技能预演覆盖全部账号', skillPlan?.changes?.length === 2, JSON.stringify(skillPlan));

  const applied = applyConsoleInSandbox(s, plans);
  assert('控制台应用妙手计划成功', applied.code === 0 && applied.result?.ok === true, applied.err + JSON.stringify(applied.result));
  assert('控制台应用返回备份路径', typeof applied.result?.backup === 'string' && applied.result.backup.includes('console-backup'), JSON.stringify(applied.result));
  const after = consoleState(s);
  const healthy = after.state?.hosts.find(h => h.id === 'miaoshou');
  assert('控制台应用后妙手静态接入健康', healthy?.pointer?.tone === 'ok' && healthy?.skill?.tone === 'ok' && healthy?.hook?.tone === 'ok', JSON.stringify(healthy));

  const stalePreview = { ...plans[0], hash: '0'.repeat(64) };
  const stale = applyConsoleInSandbox(s, [stalePreview]);
  assert('控制台负向探针：过期计划哈希拒绝应用', stale.code !== 0 && /计划内容已变化|计划已失效/.test(stale.err), stale.err);

  const uninstallUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
  const code = `import { getHostUninstallPlan, applyConsolePlans } from ${JSON.stringify(uninstallUrl)}; const p=getHostUninstallPlan('miaoshou'); console.log(JSON.stringify({p, r:applyConsolePlans([p])}));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  assert('控制台妙手卸载计划可应用', r.status === 0, r.stdout + r.stderr);
  const removed = consoleState(s).state?.hosts.find(h => h.id === 'miaoshou');
  assert('控制台卸载后妙手恢复待接入', removed?.pointer?.label === '待写入' && removed?.skill?.label === '待链接' && removed?.hook?.tone === 'warn', JSON.stringify(removed));
}

function G148() {
  group('妙手复审修复：宿主 API 降级、登记完整性与控制台原子性');

  {
    const s = miaoshouSandbox();
    kom(['hook', 'install', '--target=miaoshou'], s);
    const root = path.join(s.tools, '.meituan-catpaw', 'acct-a', 'app-extensions');
    const registry = JSON.parse(read(path.join(root, 'installed', 'extensions.json')) || '[]');
    const pkg = path.join(root, 'installed', registry[0].relativeLocation);
    const mock = path.join(s.tools, 'mock-host');
    const mockModule = path.join(mock, 'node_modules', 'catpaw');
    fs.mkdirSync(mockModule, { recursive: true });
    write(path.join(mock, 'extension.mjs'), read(path.join(pkg, 'extension.js')));
    write(path.join(mockModule, 'package.json'), JSON.stringify({ name: 'catpaw', type: 'module', exports: './index.js' }));
    write(path.join(mockModule, 'index.js'), 'export const state={session:{experts:[],prompt:""},hooks:null};export const chat={getCurrentSession:async()=>state.session,hooks:{register(value){state.hooks=value;return{dispose(){}}}}};');
    const extensionUrl = pathToFileURL(path.join(mock, 'extension.mjs')).href;
    const stateUrl = pathToFileURL(path.join(mockModule, 'index.js')).href;
    const code = `const extension=await import(${JSON.stringify(extensionUrl)});const {state}=await import(${JSON.stringify(stateUrl)});extension.activate({subscriptions:[]});const signal=new AbortController().signal;const before=await state.hooks.before({sessionId:"no-cwd"},signal);const after=await state.hooks.after({sessionId:"no-cwd"},signal);console.log(JSON.stringify({before,after:after??null}));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: mock, encoding: 'utf8' });
    let result = null;
    try { result = JSON.parse(r.stdout); } catch { /* 下方报现场 */ }
    assert('妙手当前 API 无 cwd 时仍注入 recall/log 指令', r.status === 0 && /recall/.test(result?.before?.appendPrompt || '') && /log/.test(result?.before?.appendPrompt || ''), r.stdout + r.stderr);
    assert('妙手当前 API 无 cwd 时散场不伪造项目证据', r.status === 0 && result?.after === null, r.stdout + r.stderr);
  }

  {
    const s = miaoshouSandbox();
    kom(['hook', 'install', '--target=miaoshou'], s);
    const root = path.join(s.tools, '.meituan-catpaw', 'acct-a', 'app-extensions');
    const file = path.join(root, 'installed', 'extensions.json');
    const original = read(file);
    const rows = JSON.parse(original);
    write(file, `${JSON.stringify([...rows, rows[0]], null, 2)}\n`);
    const duplicate = kom(['hook', 'install', '--target=miaoshou'], s);
    assert('妙手负向探针：重复扩展 ID 拒写', duplicate.code !== 0 && read(file).includes('kom.keep-one-memory'), duplicate.out + duplicate.err);
    write(file, original);
    const tampered = JSON.parse(original);
    tampered[0].metadata.artifactDigest = '0'.repeat(64);
    write(file, `${JSON.stringify(tampered, null, 2)}\n`);
    const stale = kom(['hook', 'status', '--target=miaoshou'], s);
    assert('妙手负向探针：摘要篡改不再显示已装', !/妙手.*已装/.test(stale.out), stale.out + stale.err);
    const repaired = kom(['hook', 'install', '--target=miaoshou'], s);
    const fixed = JSON.parse(read(file) || '[]')[0];
    assert('妙手摘要篡改可由安装修复', repaired.code === 0 && fixed?.metadata?.artifactDigest !== '0'.repeat(64), repaired.out + repaired.err + read(file));
  }

  {
    const s = miaoshouSandbox();
    kom(['hook', 'install', '--target=miaoshou'], s);
    const root = path.join(s.tools, '.meituan-catpaw', 'acct-a', 'app-extensions');
    const registry = JSON.parse(read(path.join(root, 'installed', 'extensions.json')) || '[]');
    const pkg = path.join(root, 'installed', registry[0].relativeLocation);
    const external = path.join(s.dir, 'external-package');
    write(path.join(external, 'KEEP.md'), 'keep');
    fs.rmSync(pkg, { recursive: true, force: true });
    fs.symlinkSync(external, pkg, process.platform === 'win32' ? 'junction' : 'dir');
    const uninstall = kom(['hook', 'uninstall', '--target=miaoshou'], s);
    assert('妙手负向探针：根 junction 拒删', uninstall.code !== 0 && read(path.join(external, 'KEEP.md')) === 'keep', uninstall.out + uninstall.err);
  }

  {
    const s = miaoshouSandbox();
    kom(['hook', 'install', '--target=miaoshou'], s);
    const root = path.join(s.tools, '.meituan-catpaw', 'acct-b', 'app-extensions');
    const registryFile = path.join(root, 'installed', 'extensions.json');
    const stateFile = path.join(root, 'state.json');
    const rows = JSON.parse(read(registryFile) || '[]');
    rows[0].metadata.source = 'market';
    write(registryFile, `${JSON.stringify(rows, null, 2)}\n`);
    const state = JSON.parse(read(stateFile) || '{}');
    state.enabled['kom.keep-one-memory'] = true;
    write(stateFile, `${JSON.stringify(state, null, 2)}\n`);
    const uninstall = kom(['hook', 'uninstall', '--target=miaoshou'], s);
    const afterRegistry = JSON.parse(read(registryFile) || '[]');
    const afterState = JSON.parse(read(stateFile) || '{}');
    assert('妙手卸载不删除非本地扩展登记', uninstall.code === 0 && afterRegistry.some(x => x.identifier?.id === 'kom.keep-one-memory'), uninstall.out + uninstall.err);
    assert('妙手卸载不禁用非本地扩展启用位', afterState.enabled?.['kom.keep-one-memory'] === true, JSON.stringify(afterState));
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const account = path.join(s.tools, '.meituan-catpaw', 'only-account');
    fs.mkdirSync(path.join(account, 'skills'), { recursive: true });
    fs.mkdirSync(path.join(account, 'app-extensions'), { recursive: true });
    const state = consoleState(s).state;
    const host = state?.hosts.find(h => h.id === 'miaoshou');
    assert('妙手仅账号目录时控制台仍识别已安装', host?.installed === true, JSON.stringify(host));
    assert('妙手仅账号目录时仍生成修复计划', (state?.repairPlans.filter(p => p.hostId === 'miaoshou') || []).length === 3, JSON.stringify(state?.repairPlans));
    const linked = kom(['install', '--link'], s);
    assert('妙手仅账号目录时 install 仍建立技能链接', linked.code === 0 && fs.existsSync(path.join(account, 'skills', 'keep-one-memory')), linked.out + linked.err);
  }

  {
    const s = miaoshouSandbox();
    const plan = consoleState(s).state?.repairPlans.find(p => p.hostId === 'miaoshou' && p.kind === 'pointer-wire');
    const target = plan?.changes?.[0]?.target || '';
    const consoleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
    const code = `import fs from "node:fs";import path from "node:path";const target=${JSON.stringify(target)};const original=fs.readFileSync;let fired=false;fs.readFileSync=function(p,...args){let value,error;try{value=original.call(this,p,...args)}catch(e){error=e}if(!fired&&path.resolve(String(p))===path.resolve(target)){fired=true;fs.writeFileSync(target,"external-change\\n")}if(error)throw error;return value};const {applyConsolePlans}=await import(${JSON.stringify(consoleUrl)});try{applyConsolePlans([${JSON.stringify(plan)}]);console.log(JSON.stringify({ok:true}))}catch(e){console.log(JSON.stringify({ok:false,error:e.message}))}`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools } });
    let result = null;
    try { result = JSON.parse(r.stdout); } catch { /* 下方报现场 */ }
    assert('控制台负向探针：锁内复核拒绝并发外部修改', r.status === 0 && result?.ok === false && read(target) === 'external-change\n', r.stdout + r.stderr);
  }

  {
    const s = miaoshouSandbox();
    const plan = consoleState(s).state?.repairPlans.find(p => p.hostId === 'miaoshou' && p.kind === 'hook-install');
    const stateTarget = plan?.changes?.find(c => c.target.endsWith('state.json'))?.target || '';
    const packageTarget = plan?.changes?.find(c => c.target.endsWith('extension.json'))?.target || '';
    const consoleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
    const code = `import fs from "node:fs";import path from "node:path";const target=${JSON.stringify(stateTarget)};const original=fs.renameSync;fs.renameSync=function(from,to,...args){if(path.resolve(String(to))===path.resolve(target))throw new Error("injected-state-write-failure");return original.call(this,from,to,...args)};const {applyConsolePlans}=await import(${JSON.stringify(consoleUrl)});try{applyConsolePlans([${JSON.stringify(plan)}]);console.log(JSON.stringify({ok:true}))}catch(e){console.log(JSON.stringify({ok:false,error:e.message}))}`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools } });
    let result = null;
    try { result = JSON.parse(r.stdout); } catch { /* 下方报现场 */ }
    assert('控制台负向探针：首次安装失败进入回滚', r.status === 0 && result?.ok === false && /injected-state-write-failure/.test(result?.error || ''), r.stdout + r.stderr);
    assert('控制台回滚删除本轮新建扩展文件而非留空壳', !fs.existsSync(packageTarget) && !fs.existsSync(stateTarget), JSON.stringify({ packageTarget, stateTarget }));
  }
}

function G160() {
  group('K-D03 登记册 remote/定位漂移对账');

  const s = base();
  const actualRemote = 'https://example.invalid/actual.git';
  spawnSync('git', ['remote', 'add', 'origin', actualRemote], { cwd: s.proj, encoding: 'utf8' });
  write(path.join(MEM(s), 'INDEX.md'), '# 项目索引\n\n## 一句话定位\n\n- 登记册漂移测试项目\n');
  const reg = path.join(s.home, 'projects.md');
  const insertRow = (lines, row) => {
    lines.splice(lines.findIndex(l => l.includes('keep-one-memory:projects:end')), 0, row);
    return lines;
  };
  let lines = (read(reg) || '').split(/\r?\n/);
  const lineNo = lines.findIndex(l => l.includes(`| ${path.basename(s.proj)} |`)) + 1;
  const doctor = kom(['doctor'], s);
  assert('K-D03 登记册漂移只告警不阻断', doctor.code === 0, doctor.out + doctor.err);
  assertIncludes('K-D03 点名登记册行号', doctor.out, `projects.md:${lineNo}`);
  assertIncludes('K-D03 对比登记 remote 与实际 remote', doctor.out, actualRemote);
  assertIncludes('K-D03 定位缺失给建议值', doctor.out, '定位缺失');
  assertIncludes('K-D03 建议值来自 INDEX', doctor.out, '登记册漂移测试项目');

  const cells = lines[lineNo - 1].split('|');
  cells[3] = ` ${actualRemote} `;
  cells[5] = ' 登记册漂移测试项目 ';
  lines[lineNo - 1] = cells.join('|');
  write(reg, lines.join('\n'));
  const fixed = kom(['doctor'], s);
  assert('K-D03 修正登记册后告警消失', !fixed.out.includes('全局登记册漂移'), fixed.out);

  const uninit = path.join(s.dir, 'uninitialized-drift-project');
  const uninitRemote = 'https://example.invalid/uninitialized.git';
  fs.mkdirSync(path.join(uninit, '.keep-memory'), { recursive: true });
  spawnSync('git', ['init', '-q'], { cwd: uninit, encoding: 'utf8' });
  spawnSync('git', ['remote', 'add', 'origin', uninitRemote], { cwd: uninit, encoding: 'utf8' });
  lines = insertRow((read(reg) || '').split(/\r?\n/),
    `| uninitialized-drift-project | ${uninit} | - | .keep-memory | - | ${TODAY} |`);
  write(reg, lines.join('\n'));
  const uninitDoctor = kom(['doctor'], s);
  assertIncludes('K-D03 路径存在但未初始化仍核对 remote', uninitDoctor.out, uninitRemote);

  lines = lines.map(l => l.includes('| uninitialized-drift-project |')
    ? l.replace(/\| - \| \.keep-memory \| - \|/, `| ${uninitRemote} | .keep-memory | - |`)
    : l);
  const nested = path.join(s.proj, 'nested-drift-project');
  fs.mkdirSync(path.join(nested, '.keep-memory'), { recursive: true });
  write(path.join(nested, '.keep-memory', 'INDEX.md'), '# 嵌套项目索引\n');
  lines = insertRow(lines, `| nested-drift-project | ${nested} | - | .keep-memory | - | ${TODAY} |`);
  write(reg, lines.join('\n'));
  const nestedDoctor = kom(['doctor'], s);
  assert('K-D03 嵌套目录不继承父仓库 remote', !nestedDoctor.out.includes('nested-drift-project'), nestedDoctor.out);

  spawnSync('git', ['remote', 'remove', 'origin'], { cwd: s.proj, encoding: 'utf8' });
  lines = lines.map(l => l.includes(`| ${path.basename(s.proj)} |`)
    ? l.replace(/\| [^|]+ \| \.keep-memory \|/, '| - | .keep-memory |')
    : l);
  const missing = path.join(s.dir, 'missing-drift-project');
  lines = insertRow(lines,
    `| missing-drift-project | ${missing} | https://example.invalid/missing.git | .keep-memory | - | ${TODAY} |`);
  const nonGit = path.join(s.dir, 'non-git-drift-project');
  fs.mkdirSync(path.join(nonGit, '.keep-memory'), { recursive: true });
  write(path.join(nonGit, '.keep-memory', 'INDEX.md'), '# 非 Git 项目索引\n');
  lines = insertRow(lines,
    `| non-git-drift-project | ${nonGit} | https://example.invalid/non-git.git | .keep-memory | - | ${TODAY} |`);
  write(reg, lines.join('\n'));
  const noFalse = kom(['doctor'], s);
  assert('K-D03 无 remote、路径缺失与非 Git 项目不误报', !noFalse.out.includes('全局登记册漂移'), noFalse.out);
}

function G161() {
  group('K-D02 tidy 与开场上限条数口径');

  const withNext = (items) => tidySandbox([
    '# 未竟事项', '', '## 当前焦点', '', '- [ ] 当前事项', '',
    '## 下一步', '', ...items, '', '## 悬而未决', '',
  ].join('\n'));

  {
    const s = withNext(Array.from({ length: 23 }, (_, i) => `- [ ] 短待办 ${i + 1}`));
    const before = read(path.join(MEM(s), 'open-loops.md'));
    const r = kom(['tidy', '--dry-run'], s);
    assert('K-D02 短条目多数仍退出 0', r.code === 0, r.out + r.err);
    assertIncludes('K-D02 报告下一步条数超限', r.out, '条数超限：23 条 > 开场上限 12 条');
    assertIncludes('K-D02 给出语义收敛候选', r.out, '需语义收敛候选');
    assert('K-D02 不再无条件报告无需瘦身', !r.out.includes('接力棒无需瘦身：'), r.out);
    assert('K-D02 预演不改接力棒', read(path.join(MEM(s), 'open-loops.md')) === before);
    assert('K-D02 预演不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null);
  }

  {
    const items = ['- [x] 已完成待办', ...Array.from({ length: 22 }, (_, i) => `- [ ] 短待办 ${i + 1}`)];
    const r = kom(['tidy', '--dry-run'], withNext(items));
    assertIncludes('K-D02 有机械转存候选时仍报原始条数超限', r.out, '条数超限：23 条 > 开场上限 12 条');
    assertIncludes('K-D02 机械转存与条数告警同时存在', r.out, '转出 1 条');
    const candidateLine = r.out.split(/\r?\n/).find(l => l.includes('需语义收敛候选')) || '';
    assert('K-D02 语义候选排除已完成项', !candidateLine.includes('已完成待办'), candidateLine);
  }

  {
    const r = kom(['tidy', '--dry-run'], withNext(Array.from({ length: 12 }, (_, i) => `- [ ] 短待办 ${i + 1}`)));
    assertIncludes('K-D02 12 条以内仍报告无需瘦身', r.out, '接力棒无需瘦身：');
    assert('K-D02 12 条以内不报条数超限', !r.out.includes('条数超限'), r.out);
  }
}

function G162() {
  group('华为码道宿主识别与目录拷贝修复');

  const s = base();
  fs.mkdirSync(path.join(s.tools, '.codearts', 'skills'), { recursive: true });
  const before = consoleState(s);
  const host = before.state?.hosts.find(h => h.name === '华为码道');
  assert('华为码道进入控制台宿主清单', before.code === 0 && host?.installed === true, JSON.stringify(host) + before.err);
  assert('华为码道无全局指令入口按需加载', host?.pointer?.label === '按需加载' && host.pointer.tone === 'info', JSON.stringify(host?.pointer));
  assert('华为码道技能待拷贝进入健康检查', host?.skill?.label === '待拷贝' && host.attention === true, JSON.stringify(host?.skill));

  const target = path.join(s.tools, '.codearts', 'skills', 'keep-one-memory');
  const plan = before.state?.repairPlans.find(p => p.hostName === '华为码道');
  assert('华为码道生成目录拷贝计划', plan?.kind === 'skill-copy' && plan?.changes?.length === 1
    && plan.changes[0].type === 'dir-copy' && plan.changes[0].target === target, JSON.stringify(plan));
  assert('华为码道预演说明真实目录拷贝', (plan?.changes?.[0]?.diff || []).some(r => String(r.text).includes('真实目录拷贝')), JSON.stringify(plan?.changes));

  const applied = applyConsoleInSandbox(s, plan ? [plan] : []);
  assert('华为码道拷贝计划应用成功', applied.code === 0 && applied.result?.ok === true, applied.err + JSON.stringify(applied.result));
  const st = fs.lstatSync(target);
  assert('华为码道安装结果是真实目录而非链接', st.isDirectory() && !st.isSymbolicLink(), `symlink=${st.isSymbolicLink()}`);
  assert('华为码道拷贝包含技能入口', fs.existsSync(path.join(target, 'SKILL.md')) && fs.existsSync(path.join(target, 'scripts', 'kom.mjs')) && fs.existsSync(path.join(target, 'config.defaults.json')), '');
  assert('华为码道拷贝不携带仓库噪音', !fs.existsSync(path.join(target, '.git')) && !fs.existsSync(path.join(target, 'docs')) && !fs.existsSync(path.join(target, '.scratch')), '');
  const after = consoleState(s).state?.hosts.find(h => h.name === '华为码道');
  assert('华为码道拷贝后健康', after?.skill?.label === '拷贝一致' && after?.healthy === true, JSON.stringify(after));

  // 拷贝过期：改一处交付物，控制台必须重新生成计划并整目录重铺。
  write(path.join(target, 'SKILL.md'), `${read(path.join(target, 'SKILL.md'))}\n<!-- stale -->\n`);
  const staleState = consoleState(s);
  const staleHost = staleState.state?.hosts.find(h => h.name === '华为码道');
  const stalePlan = staleState.state?.repairPlans.find(p => p.hostName === '华为码道' && p.kind === 'skill-copy');
  assert('华为码道识别拷贝过期', staleHost?.skill?.label === '拷贝过期' && staleHost?.attention === true, JSON.stringify(staleHost?.skill));
  const reapplied = applyConsoleInSandbox(s, stalePlan ? [stalePlan] : []);
  assert('华为码道拷贝过期可重铺', reapplied.code === 0 && reapplied.result?.ok === true, reapplied.err + JSON.stringify(reapplied.result));
  assert('华为码道重铺后内容与仓库一致', !read(path.join(target, 'SKILL.md')).includes('<!-- stale -->'), '');

  // junction 装进去不显示：控制台要识别成不健康，应用后原地换成真实目录。
  const j = base();
  fs.mkdirSync(path.join(j.tools, '.codearts', 'skills'), { recursive: true });
  const jTarget = path.join(j.tools, '.codearts', 'skills', 'keep-one-memory');
  fs.symlinkSync(KOM_DIR_FOR_TEST, jTarget, 'junction');
  const jState = consoleState(j);
  const jHost = jState.state?.hosts.find(h => h.name === '华为码道');
  assert('华为码道识别 junction 不生效', jHost?.skill?.label === '链接不生效' && jHost?.attention === true, JSON.stringify(jHost?.skill));
  const jPlan = jState.state?.repairPlans.find(p => p.hostName === '华为码道' && p.kind === 'skill-copy');
  assert('华为码道为 junction 生成拷贝计划', jPlan?.changes?.length === 1 && jPlan.changes[0].type === 'dir-copy', JSON.stringify(jPlan));
  const jApplied = applyConsoleInSandbox(j, jPlan ? [jPlan] : []);
  assert('华为码道 junction 可原地换成真实目录', jApplied.code === 0 && jApplied.result?.ok === true
    && !fs.lstatSync(jTarget).isSymbolicLink() && fs.existsSync(path.join(jTarget, 'scripts', 'kom.mjs')), jApplied.err + JSON.stringify(jApplied.result));

  // 卸载：拷贝型宿主走 dir-delete，只删自有拷贝。
  const url = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
  const code = `import { getHostUninstallPlan, applyConsolePlans } from ${JSON.stringify(url)}; const p=getHostUninstallPlan(${JSON.stringify(host.id)}); console.log(JSON.stringify({p, r:applyConsolePlans([p])}));`;
  const un = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  assert('华为码道卸载计划可应用', un.status === 0, un.stdout + un.stderr);
  assert('华为码道卸载移除自有拷贝目录', !fs.existsSync(target), fs.existsSync(target) ? '目录仍在' : '');
  const removed = consoleState(s).state?.hosts.find(h => h.name === '华为码道');
  assert('华为码道卸载后回到待拷贝', removed?.skill?.label === '待拷贝' && removed?.skill?.tone === 'warn', JSON.stringify(removed?.skill));
}

export const groups = [
  { n: 140, fn: G140 }, { n: 141, fn: G141 }, { n: 142, fn: G142 }, { n: 143, fn: G143 },
  { n: 144, fn: G144 }, { n: 145, fn: G145 }, { n: 146, fn: G146 }, { n: 147, fn: G147 },
  { n: 148, fn: G148 }, { n: 160, fn: G160 }, { n: 161, fn: G161 }, { n: 162, fn: G162 },
];
