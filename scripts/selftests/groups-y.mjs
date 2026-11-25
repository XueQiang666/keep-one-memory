import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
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

export const groups = [{ n: 140, fn: G140 }, { n: 141, fn: G141 }, { n: 142, fn: G142 }];
