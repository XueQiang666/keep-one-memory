// groups-k.mjs — P0 优化批次的验收组（组 96 起；排期卡见 .scratch/archive/2026-11-17-00-p0-optimization-backlog.md）
// 组 96：O1-01 `kom capture` 证据落盘
// 验收口径（卡 O1-01）：
//   ① 干净项目不落文件、退出 0、说明「无可落证据」
//   ② 有未提交/今日写入时落 local/pending/<today>.json，9 个字段齐全
//   ③ 同日重跑幂等：runs 递增、firstAt 不变、lastAt 刷新；MEMVER 不变
//   ④ --drop 删除且二次执行退出 0；⑤ 只读模式拒收；⑥ 开关白名单与 help 可见
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, TIDY_BATON, TODAY, assert, assertIncludes, benchJson, group, kom, presentedLines, read, sandbox, snapShared, tidySandbox, write } from '../selftest-harness.mjs';

const g84In = (s, args, extraEnv = {}) => execFileSync('git', args, {
  cwd: s.proj, encoding: 'utf8', env: { ...process.env, ...extraEnv },
}).trim();
// 基线提交落到昨天：capture 只认「今天的提交」，init 当天创建的文件不算干过活
const YESTERDAY = new Date(Date.now() - 86400000).toISOString();
const BASELINE_ENV = { GIT_AUTHOR_DATE: YESTERDAY, GIT_COMMITTER_DATE: YESTERDAY };

// 干净基线：init 后把记忆层提交掉，让「未提交变更」只来自用例自己
function cleanSandbox() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  g84In(s, ['add', '.']);
  g84In(s, ['commit', '-qm', 'chore(memory): 基线'], BASELINE_ENV);
  return s;
}

function pendingPath(s, day = TODAY) {
  return path.join(MEM(s), 'local', 'pending', `${day}.json`);
}

function readJson(p) {
  try { return JSON.parse(read(p)); } catch { return null; }
}

function G96() {
  // ① 干净项目：不落文件，说明无可落证据
  {
    const s = cleanSandbox();
    const r = kom(['capture'], s);
    assert('capture 干净项目退出 0', r.code === 0, `exit=${r.code} err=${r.err.slice(0, 200)}`);
    assertIncludes('capture 干净项目说明无可落证据', r.out, '无可落证据');
    assert('capture 干净项目不落文件', !fs.existsSync(pendingPath(s)), pendingPath(s));
  }

  // ② 有未提交写入：落盘 9 字段，files 指向被改的文件
  {
    const s = cleanSandbox();
    write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md'))}\n- 2026-11-17 用例写入\n`);
    const r = kom(['capture'], s);
    assert('capture 有写入退出 0', r.code === 0, `exit=${r.code} err=${r.err.slice(0, 200)}`);
    const j = readJson(pendingPath(s));
    assert('capture 落盘为合法 JSON', !!j, read(pendingPath(s)) || '(无文件)');
    const keys = ['date', 'firstAt', 'lastAt', 'runs', 'files', 'commits', 'focus', 'next', 'logExists'];
    const missing = keys.filter(k => !(j && Object.prototype.hasOwnProperty.call(j, k)));
    assert('capture 9 个字段齐全', missing.length === 0, `缺 ${missing.join(',')}`);
    assert('capture date 为今天', j && j.date === TODAY, j && j.date);
    assert('capture logExists=false（尚无今日日志）', j && j.logExists === false, j && String(j.logExists));
    const paths = (j && j.files || []).map(f => f.path);
    assert('capture files 含 decisions.md', paths.some(p => p.endsWith('decisions.md')), paths.join(','));
    assert('capture files 带 mtime', (j && j.files || []).every(f => typeof f.mtime === 'number'), JSON.stringify(j && j.files));
    assert('capture commits 为数组', Array.isArray(j && j.commits), typeof (j && j.commits));
    assert('capture 不写当日日志', !fs.existsSync(path.join(MEM(s), 'log', `${TODAY}.md`)), '出现日志文件');
  }

  // ③ 同日重跑：幂等 + MEMVER 不变
  {
    const s = cleanSandbox();
    write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md'))}\n- 幂等用例\n`);
    const v1 = kom(['memver'], s).out.trim();
    const first = kom(['capture'], s);
    const a = readJson(pendingPath(s));
    const second = kom(['capture'], s);
    const b = readJson(pendingPath(s));
    const v2 = kom(['memver'], s).out.trim();
    assert('capture 重跑退出 0', first.code === 0 && second.code === 0, `${first.code}/${second.code}`);
    assert('capture 重跑 runs 递增', a && b && b.runs === a.runs + 1, `${a && a.runs} → ${b && b.runs}`);
    assert('capture 重跑 firstAt 不变', a && b && b.firstAt === a.firstAt, `${a && a.firstAt} → ${b && b.firstAt}`);
    assert('capture 重跑 lastAt 不倒退', a && b && b.lastAt >= a.lastAt, `${a && a.lastAt} → ${b && b.lastAt}`);
    assert('capture 不改 MEMVER', v1 === v2, `${v1} → ${v2}`);
  }

  // ④ --drop：删除 + 二次执行幂等
  {
    const s = cleanSandbox();
    write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md'))}\n- drop 用例\n`);
    kom(['capture'], s);
    assert('capture --drop 前置文件存在', fs.existsSync(pendingPath(s)), pendingPath(s));
    const d1 = kom(['capture', '--drop'], s);
    assert('capture --drop 退出 0', d1.code === 0, `exit=${d1.code} err=${d1.err.slice(0, 200)}`);
    assert('capture --drop 删除文件', !fs.existsSync(pendingPath(s)), pendingPath(s));
    const d2 = kom(['capture', '--drop'], s);
    assert('capture --drop 二次退出 0', d2.code === 0, `exit=${d2.code}`);
    assertIncludes('capture --drop 二次说明无待补证据', d2.out, '无待补证据');
  }

  // ⑤ 只读模式拒收
  {
    const s = cleanSandbox();
    write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md'))}\n- 只读用例\n`);
    const r = kom(['capture'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('capture 只读模式退出 1', r.code === 1, `exit=${r.code}`);
    assertIncludes('capture 只读模式报 KOM_READ_ONLY', r.err, 'KOM_READ_ONLY');
    assert('capture 只读模式不落文件', !fs.existsSync(pendingPath(s)), pendingPath(s));
  }

  // ⑥ 命令面：help 可见 + 开关白名单
  {
    const s = cleanSandbox();
    const h = kom(['--help'], s);
    assertIncludes('help 列出 kom capture', h.out, 'kom capture');
    const bad = kom(['capture', '--days', '3'], s);
    assert('capture 不适用开关退出 1', bad.code === 1, `exit=${bad.code}`);
    assertIncludes('capture 不适用开关给合法清单', bad.err, 'capture 合法开关');
    const badDay = kom(['capture', '--drop', '2026-13-99'], s);
    assert('capture --drop 非法日期退出 1', badDay.code === 1, `exit=${badDay.code}`);
    assertIncludes('capture --drop 非法日期报格式', badDay.err, 'YYYY-MM-DD');
  }
}

// 组 97：O1-02 钩子模板 + recall 待补提示
function snapshotDir(dir) {
  const out = [];
  const walk = (d, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { out.push(`${r}/`); walk(path.join(d, e.name), r); } else out.push(r);
    }
  };
  walk(dir, '');
  return out.join('\n');
}

function G97() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  g84In(s, ['add', '.']);
  g84In(s, ['commit', '-qm', 'chore(memory): 基线'], BASELINE_ENV);
  write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md'))}
- 待补提示用例
`);
  kom(['capture'], s);
  const logFile = path.join(MEM(s), 'log', `${TODAY}.md`);

  // ① 有 pending 且无日志：提示 + 出口
  const r1 = kom(['recall'], s);
  assertIncludes('recall 提示待补证据', r1.out, '待补证据');
  assertIncludes('recall 提示给 --drop 出口', r1.out, 'kom capture --drop');

  // ② 有当日日志：不提示
  write(logFile, `# ${TODAY}

## 完成
- 已收尾
`);
  const r2 = kom(['recall'], s);
  assert('recall 有今日日志不提示待补', !r2.out.includes('待补证据'), '仍出现待补证据');

  // ③ --drop 后不再提示
  fs.rmSync(logFile, { force: true });
  kom(['capture', '--drop'], s);
  const r3 = kom(['recall'], s);
  assert('recall drop 后不提示待补', !r3.out.includes('待补证据'), '仍出现待补证据');

  // ④ status --wrapup-ok 消音期内不提示
  kom(['capture'], s);
  const okr = kom(['status', '--wrapup-ok'], s);
  assert('status --wrapup-ok 退出 0', okr.code === 0, `exit=${okr.code}`);
  const r4 = kom(['recall'], s);
  assert('recall 消音期内不提示待补', !r4.out.includes('待补证据'), '消音失效');

  // ⑤ init 不写宿主编辑器配置；0.0.124 起通用 .agents 指针是唯一例外
  {
    const s2 = sandbox();
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const after = snapshotDir(s2.tools);
    const rows = after ? after.split(/\r?\n/) : [];
    const allowed = new Set(['.agents/', '.agents/AGENTS.md']);
    assert('init 只写通用 .agents 指针、不写宿主配置', rows.every(r => allowed.has(r)), after || '(空)');
    const pointer = read(path.join(s2.tools, '.agents', 'AGENTS.md')) || '';
    assert('init 通用指针含 kom 块', pointer.includes('keep-one-memory:start') && pointer.includes('recall'), pointer.slice(0, 200));
  }

  // ⑥ 模板三件存在且不写死绝对路径
  {
    const hooks = path.join(KOM_DIR_FOR_TEST, 'templates', 'hooks');
    for (const f of ['claude-code-session-end.json', 'git-post-commit.sh', 'README.md']) {
      assert(`钩子模板存在 ${f}`, fs.existsSync(path.join(hooks, f)), path.join(hooks, f));
    }
    const sh = read(path.join(hooks, 'git-post-commit.sh')) || '';
    assertIncludes('git 钩子调用 kom capture', sh, 'capture');
    const json = read(path.join(hooks, 'claude-code-session-end.json')) || '';
    assert('Claude Code 钩子为合法 JSON', (() => { try { JSON.parse(json); return true; } catch { return false; } })(), json.slice(0, 120));
    assert('钩子模板不含绝对盘符路径', !/[A-Za-z]:\\/.test(sh + json), '出现盘符路径');
    assert('git 钩子不再静默吞错', !sh.includes('|| true') && sh.includes('capture 失败'), sh);
    assert('Claude Code 模板与安装器同为 hook 形态', json.includes('capture --entry=claude-code --hook'), json);
    const attrs = read(path.join(KOM_DIR_FOR_TEST, '.gitattributes')) || '';
    assert('shell 模板固定 LF', /\*\.sh text eol=lf/.test(attrs), attrs);
  }
}

// 组 98：O1-03 wrapup 判据事实化 + 30 天基线
// 验收口径（卡 O1-03）：
//   ① reflect --apply 登记 cmd=reflect / kind=memory，status 据此报断链
//   ② config set 登记 kind=config，不据此报断链
//   ③ 读命令（batch list / config list）不动写者登记
//   ④ recall 保持只读，不登记写者、不改共享记忆
//   ⑤ wrapup-stats --days 30 可解析、可复现；--days 0 报错退出 1
function writerOf(s) {
  const raw = read(path.join(MEM(s), '.kom-writer.json'));
  try { return JSON.parse(raw || '{}') || {}; } catch { return {}; }
}
function writerBytes(s) {
  try { return fs.readFileSync(path.join(MEM(s), '.kom-writer.json'), 'utf8'); } catch { return null; }
}
// 基线提交压到昨天：今天的 init 提交不该冒充「今天干过活」
function baseSandbox() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  g84In(s, ['add', '.']);
  g84In(s, ['commit', '-qm', 'chore(memory): 基线'], BASELINE_ENV);
  return s;
}
function statsRun(s, days) {
  return spawnSync(process.execPath, [path.join(KOM_DIR_FOR_TEST, 'scripts', 'wrapup-stats.mjs'), '--days', String(days)], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
}

function G98() {
  // ① 真实改写共享记忆：reflect --apply 在写盘点登记
  {
    const s = baseSandbox();
    write(path.join(MEM(s), 'conventions.md'),
      '# 约定\n\n- 2026-11-01 · 重复偏好甲 · 出处：test\n- 2026-11-02 · 重复偏好甲 · 出处：test\n');
    kom(['memver'], s);
    const r = kom(['reflect', '--apply'], s);
    assert('reflect --apply 退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 140)}`);
    const w = writerOf(s);
    assert('reflect 登记 cmd=reflect', w.cmd === 'reflect', JSON.stringify(w));
    assert('reflect 登记 kind=memory', w.kind === 'memory', JSON.stringify(w));
    const st = kom(['status'], s);
    assert('reflect apply 已写今日日志，不报断链', !st.out.includes('写者登记'), st.out.slice(-300));
  }

  // ② 零改动不得仅凭 --apply 开关制造写者信号
  {
    const s = baseSandbox();
    const r = kom(['reflect', '--apply'], s);
    assert('零重复 reflect --apply 退出 0', r.code === 0, r.out + r.err);
    assert('零重复 reflect --apply 不登记写者', writerBytes(s) === null, String(writerBytes(s)));
    assert('零重复 reflect --apply 不报断链', !kom(['status'], s).out.includes('写者登记'), '');
  }

  // ② 只改配置不算「干过活」：config set → kind=config → 不报断链
  {
    const s = baseSandbox();
    const r = kom(['config', 'set', 'budget.logMergeDays', '45', '--basis', '组86 验证'], s);
    assert('config set 退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 140)}`);
    const w = writerOf(s);
    assert('config set 登记 cmd=config', w.cmd === 'config', JSON.stringify(w));
    assert('config set 登记 kind=config', w.kind === 'config', JSON.stringify(w));
    const st = kom(['status'], s);
    assert('config 类登记不报写者断链', !st.out.includes('写者登记'), st.out.slice(-200));
  }

  // ③ config unset 无覆盖时不写盘，也不得登记
  {
    const s = baseSandbox();
    const r = kom(['config', 'unset', 'budget.logMergeDays', '--basis', '无覆盖清理验证'], s);
    assert('config unset 无覆盖退出 0', r.code === 0, r.out + r.err);
    assert('config unset 无覆盖不登记写者', writerBytes(s) === null, String(writerBytes(s)));
  }

  // ④ log 不带 focus 也是共享记忆写入，必须登记
  {
    const s = baseSandbox();
    const r = kom(['log', '仅写日志'], s);
    const w = writerOf(s);
    assert('log 无焦点退出 0', r.code === 0, r.out + r.err);
    assert('log 无焦点登记 cmd=log / kind=memory', w.cmd === 'log' && w.kind === 'memory', JSON.stringify(w));
  }

  // ⑤ dismiss/learn 只写 local/，不得冒充项目共享记忆写入
  {
    const s = baseSandbox();
    const first = kom(['reflect', '--dismiss', '噪声词', '--reason', '测试'], s);
    const second = kom(['reflect', '--dismiss', '噪声词', '--reason', '测试'], s);
    assert('dismiss 首次与重复均退出 0', first.code === 0 && second.code === 0, first.out + first.err + second.out + second.err);
    assert('dismiss 不登记项目写者', writerBytes(s) === null, String(writerBytes(s)));
  }

  // ⑥ 部分写入失败仍保留已写文件的信号
  {
    const s = baseSandbox();
    write(path.join(MEM(s), 'INDEX.md'), `${read(path.join(MEM(s), 'INDEX.md'))}\n- 部分失败甲\n- 部分失败甲\n`);
    write(path.join(MEM(s), 'conventions.md'),
      '# 约定\n\n- 2026-11-01 · 部分失败乙 · 出处：test\n- 2026-11-02 · 部分失败乙 · 出处：test\n');
    kom(['memver'], s);
    const r = kom(['reflect', '--apply'], s, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'reflect-after-file' } });
    const w = writerOf(s);
    assert('reflect 部分写入故障夹具成立', r.code !== 0, r.out + r.err);
    assert('reflect 部分失败仍登记已写文件', w.cmd === 'reflect' && w.kind === 'memory', JSON.stringify(w));
  }

  // ⑦ 入口只分发，不再维护第二套写者规则
  {
    const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs')) || '';
    assert('kom 入口不再出现 WRITER_RULES/recordWriter', !/WRITER_RULES|recordWriter/.test(src), src.slice(0, 1200));
    assert('kom 入口不再直接登记写者', !/\bmarkWriter\s*\(/.test(src), src.slice(0, 1200));
  }

  // ⑧ 读命令不得制造写者信号
  {
    const s = baseSandbox();
    kom(['reflect', '--apply'], s);
    const before = writerBytes(s);
    kom(['batch', 'list'], s);
    assert('batch list 不登记写者', writerBytes(s) === before, `${before} -> ${writerBytes(s)}`);
    kom(['config', 'list'], s);
    assert('config list 不登记写者', writerBytes(s) === before, `${before} -> ${writerBytes(s)}`);
  }

  // ④ recall 是读取命令，不登记写者、不改共享记忆
  {
    const s = tidySandbox(TIDY_BATON);
    const loopsPath = path.join(MEM(s), 'open-loops.md');
    const before = read(loopsPath);
    const r = kom(['recall'], s);
    assert('recall 退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 140)}`);
    assert('recall 不改共享接力棒', read(loopsPath) === before);
    assert('recall 不登记写者', writerBytes(s) === null);
    const st = kom(['status'], s);
    assert('recall 不产生写者断链', !st.out.includes('写者断链'), st.out.slice(-200));
  }

  // ⑤ 30 天基线：只读回溯、可复现
  {
    const s = baseSandbox();
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`), `# ${DAYS_AGO(1)}\n\n## 完成\n- 昨天\n`);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(2)}.md`), `# ${DAYS_AGO(2)}\n\n## 完成\n- 前天\n`);
    const before = writerBytes(s);
    const r1 = statsRun(s, 30);
    assert('wrapup-stats 退出 0', r1.status === 0, `exit=${r1.status} ${(r1.stderr || '').slice(0, 160)}`);
    let j = null;
    try { j = JSON.parse(r1.stdout); } catch { /* 下一条断言报 */ }
    assert('wrapup-stats 输出可解析 JSON', !!j, (r1.stdout || '').slice(0, 160));
    if (j) {
      const keys = ['days', 'daysWithWrite', 'daysWithLog', 'daysWithBoth', 'rate'];
      assert('wrapup-stats 五字段齐全', keys.every(k => k in j), Object.keys(j).join(','));
      assert('wrapup-stats days 回显 30', j.days === 30, String(j.days));
      assert('wrapup-stats 统计到日志天数', j.daysWithLog >= 2, String(j.daysWithLog));
      assert('wrapup-stats rate 为 0..1 小数', typeof j.rate === 'number' && j.rate >= 0 && j.rate <= 1, String(j.rate));
    }
    const r2 = statsRun(s, 30);
    assert('wrapup-stats 两次结果一致', r1.stdout === r2.stdout, `${(r1.stdout || '').trim()} vs ${(r2.stdout || '').trim()}`);
    assert('wrapup-stats 只读不改写者登记', writerBytes(s) === before, '写者登记被改动');
    const bad = statsRun(s, 0);
    assert('wrapup-stats --days 0 退出 1', bad.status === 1, `exit=${bad.status}`);
  }
}

// 组 99：O2-01 `kom bench` 语料装载器（沙箱隔离 / 合并 / --with / 非法行）
// 组 100：O2-02 R@5·MRR@5 共享打分与 metrics 落账
const G88_DECISIONS = [
  '# 决策', '',
  '## 预算 甲', '- 预算 复核 通过', '',
  '## 预算 乙', '- 预算 复核 通过', '',
  '## 预算 丙', '- 预算 复核 通过', '',
].join('\n');

function jsonl(s, name, rows) {
  const p = path.join(s.dir, name);
  write(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  return p;
}

function G99() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const withDir = path.join(s.dir, 'with87');
  write(path.join(withDir, 'decisions.md'), G88_DECISIONS);
  const fixture = jsonl(s, 'bench87.jsonl', [
    { _meta: { set: 't87', builtAt: '2026-11-17' } },
    { id: 'q1', sessions: [{ date: '2026-10-01', text: '燃料 账户 口径 统一 折算' }], q: '燃料 账户 口径', expect: '2026-10-01.md' },
    { id: 'q2', sessions: [{ date: '2026-10-01', text: '燃料 批次 夜间 执行' }, { date: '2026-10-02', text: '预算 复核 通过' }], q: '燃料 批次', expect: '2026-10-01.md' },
    { id: 'q3', q: '量子纠缠 退相干 实验', neg: true },
  ]);

  const before = snapShared(s);
  const presentedBefore = presentedLines(s);
  const r = kom(['bench', '--from', fixture, '--json'], s);
  assert('bench 退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 200)}`);
  const j = benchJson(r);
  assert('bench --json 可解析', !!j, (r.out || '').slice(0, 200));
  if (j) {
    assert('bench set 取自 _meta', j.set === 't87', JSON.stringify(j.set));
    assert('bench n 为题数（不含 _meta / 负例计入）', j.n === 3, String(j.n));
    assert('bench cases 与输入一一对应', Array.isArray(j.cases) && j.cases.map(c => c.id).join(',') === 'q1,q2,q3', JSON.stringify(j.cases));
  }
  assert('bench 不写真实共享记忆层', snapShared(s) === before, '共享层被改动');
  assert('bench 不写 presented 展示账', presentedLines(s) === presentedBefore, `${presentedBefore} -> ${presentedLines(s)}`);

  // 沙箱内部：同日合并 / --with 覆盖 / 未提供的保持模板
  const r2 = kom(['bench', '--from', fixture, '--with', withDir, '--json'], s, { env: { KOM_BENCH_KEEP: '1' } });
  const m = (r2.err || '').match(/沙箱[:：]\s*(\S+)/);
  const box = m ? m[1] : '';
  assert('KOM_BENCH_KEEP 保留沙箱并报路径', !!box && fs.existsSync(box), (r2.err || '').slice(0, 200));
  if (box) {
    const day1 = read(path.join(box, 'proj', '.keep-memory', 'log', '2026-10-01.md')) || '';
    assert('同日多条 sessions 合并进同一日志', day1.includes('燃料 账户 口径') && day1.includes('燃料 批次 夜间'), day1.slice(0, 200));
    const day2 = read(path.join(box, 'proj', '.keep-memory', 'log', '2026-10-02.md')) || '';
    assert('不同日期分开落日志', day2.includes('预算 复核 通过') && !day2.includes('燃料 批次'), day2.slice(0, 200));
    const dec = read(path.join(box, 'proj', '.keep-memory', 'decisions.md')) || '';
    assert('--with 覆盖 decisions.md', dec.includes('## 预算 丙'), dec.slice(0, 120));
    const loops = read(path.join(box, 'proj', '.keep-memory', 'open-loops.md')) || '';
    assert('未提供的文件保持模板内容', loops.includes('当前焦点'), loops.slice(0, 120));
    // 确定性：同一夹具两次运行的 log 字节一致
    const r3 = kom(['bench', '--from', fixture, '--json'], s, { env: { KOM_BENCH_KEEP: '1' } });
    const m3 = (r3.err || '').match(/沙箱[:：]\s*(\S+)/);
    const box3 = m3 ? m3[1] : '';
    const day1b = box3 ? (read(path.join(box3, 'proj', '.keep-memory', 'log', '2026-10-01.md')) || '') : '';
    assert('两次装载的日志字节一致', day1 !== '' && day1 === day1b, '两次内容不同');
  }

  // 非法行：报错 + 行号，不静默跳过
  const bad = jsonl(s, 'bench87-bad.jsonl', [
    { id: 'ok1', sessions: [{ date: '2026-10-01', text: '甲' }], q: '甲', expect: '2026-10-01.md' },
    { id: 'bad1', sessions: [{ date: '2026-10-01', text: '乙' }], expect: '2026-10-01.md' },
  ]);
  const rb = kom(['bench', '--from', bad, '--json'], s);
  assert('缺 q 的行退出 1', rb.code === 1, `exit=${rb.code}`);
  assert('缺 q 报行号', /第\s*2\s*行|:2:/.test(rb.err || ''), (rb.err || '').slice(0, 200));

  const badDate = jsonl(s, 'bench87-date.jsonl', [
    { id: 'd1', sessions: [{ date: '2026/10/01', text: '丙' }], q: '丙', expect: 'x.md' },
  ]);
  const rd = kom(['bench', '--from', badDate, '--json'], s);
  assert('日期格式错退出 1', rd.code === 1, `exit=${rd.code}`);

  const empty = jsonl(s, 'bench87-empty.jsonl', [{ _meta: { set: 'empty' } }]);
  const re = kom(['bench', '--from', empty, '--json'], s);
  assert('空语料退出 1', re.code === 1, `exit=${re.code}`);
}

function G100() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const withDir = path.join(s.dir, 'with88');
  write(path.join(withDir, 'decisions.md'), G88_DECISIONS);
  const fixture = jsonl(s, 'bench88.jsonl', [
    { _meta: { set: 't88' } },
    { id: 'r1', q: '预算 复核', expect: 'decisions.md', anchor: '甲' },
    { id: 'r2', q: '预算 复核', expect: 'decisions.md', anchor: '丙' },
    { id: 'r3', q: '预算 复核', expect: 'decisions.md', anchor: '不存在的锚点' },
    { id: 'n1', q: '量子纠缠 退相干', neg: true },
  ]);
  const metrics = path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl');
  const before = read(metrics) ? read(metrics).split(/\r?\n/).filter(Boolean).length : 0;

  const r = kom(['bench', '--from', fixture, '--with', withDir, '--json'], s);
  assert('bench 打分退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 200)}`);
  const j = benchJson(r);
  assert('打分 JSON 可解析', !!j, (r.out || '').slice(0, 200));
  if (j) {
    const keys = ['cases', 'mrr5', 'negFp', 'n', 'r5', 'set'];
    assert('--json 字段齐全', keys.every(k => k in j), Object.keys(j).join(','));
    assert('R@5 = 2/3（rank 1 与 3 命中，第 3 题未命中）', Math.abs(j.r5 - 2 / 3) < 1e-9, String(j.r5));
    assert('MRR@5 = (1 + 1/3)/3', Math.abs(j.mrr5 - 4 / 9) < 1e-9, String(j.mrr5));
    assert('negFp = 0（负例零命中）', j.negFp === 0, String(j.negFp));
    const ranks = Object.fromEntries((j.cases || []).map(c => [c.id, c.rank]));
    assert('rank 逐题正确（1 / 3 / 0 / 负例）', ranks.r1 === 1 && ranks.r2 === 3 && ranks.r3 === 0, JSON.stringify(ranks));
    assert('负例不计入 R@5 分母', j.n === 4, String(j.n));
  }
  const after = read(metrics) ? read(metrics).split(/\r?\n/).filter(Boolean).length : 0;
  assert('bench 只追加一行 metrics', after === before + 1, `${before} -> ${after}`);
  const last = (read(metrics) || '').split(/\r?\n/).filter(Boolean).pop() || '';
  let mo = null;
  try { mo = JSON.parse(last); } catch { /* 下一条断言报 */ }
  assert('metrics 行为 cmd=bench 且含指标', !!mo && mo.cmd === 'bench' && mo.set === 't88'
    && typeof mo.r5 === 'number' && typeof mo.mrr5 === 'number', last.slice(0, 200));

  // 负例占比不足 20% 直接失败
  const noNeg = jsonl(s, 'bench88-noneg.jsonl', [
    { id: 'a', q: '预算 复核', expect: 'decisions.md', anchor: '甲' },
    { id: 'b', q: '预算 复核', expect: 'decisions.md', anchor: '乙' },
  ]);
  const rn = kom(['bench', '--from', noNeg, '--with', withDir, '--json'], s);
  assert('负例占比不足退出 1', rn.code === 1, `exit=${rn.code}`);
  assert('负例占比文案给实际值与要求', /20%/.test(rn.err || ''), (rn.err || '').slice(0, 200));
}

// 组 89：O2-03 seed-300 基准集 + 确定性 + CI 闸
function G89() {
  const root = KOM_DIR_FOR_TEST;
  const seedFile = path.join(root, 'docs', 'quality', 'bench', 'seed-300.jsonl');
  const baseFile = path.join(root, 'docs', 'quality', 'bench', 'baseline.json');
  assert('seed-300 存在', fs.existsSync(seedFile), seedFile);
  assert('baseline 存在', fs.existsSync(baseFile), baseFile);

  const raw = read(seedFile) || '';
  const rows = raw.split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } });
  assert('seed-300 每行都是合法 JSON', rows.every(Boolean), '有坏行');
  const meta = rows.find(r => r && r._meta);
  const cases = rows.filter(r => r && !r._meta);
  assert('seed-300 有效题 ≥300', cases.length >= 300, String(cases.length));
  const ids = cases.map(c => String(c.id || ''));
  assert('seed-300 id 全非空且唯一', ids.every(Boolean) && new Set(ids).size === ids.length, `${ids.length} 条 / 唯一 ${new Set(ids).size}`);
  const negs = cases.filter(c => c.neg === true).length;
  assert('seed-300 负例占比 ≥20%', negs / cases.length >= 0.2, `${negs}/${cases.length}`);
  assert('seed-300 题面全非空', cases.every(c => String(c.q || '').trim()), '有空 q');
  assert('seed-300 _meta.set 正确', !!meta && meta._meta.set === 'seed-300', JSON.stringify(meta && meta._meta));

  const base = (() => { try { return JSON.parse(read(baseFile) || 'null'); } catch { return null; } })();
  assert('baseline 含 set/r5/mrr5', !!base && base.set === 'seed-300' && typeof base.r5 === 'number' && typeof base.mrr5 === 'number', JSON.stringify(base));

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const r1 = kom(['bench', '--from', seedFile, '--json'], s);
  assert('seed-300 首跑退出 0', r1.code === 0, `exit=${r1.code} ${(r1.err || '').slice(0, 200)}`);
  const r2 = kom(['bench', '--from', seedFile, '--json'], s);
  assert('同 commit 两次 --json 字节一致', r1.out === r2.out && r1.out.length > 0, '两次输出不同');
  const j = benchJson(r1);
  if (j) {
    assert('seed-300 分数与 baseline 一致（改题/改引擎要同步记账）',
      Math.abs(j.r5 - base.r5) < 1e-9 && Math.abs(j.mrr5 - base.mrr5) < 1e-9,
      `实测 r5=${j.r5} mrr5=${j.mrr5}，基线 r5=${base.r5} mrr5=${base.mrr5}`);
    assert('seed-300 negFp 为 0', j.negFp === 0, String(j.negFp));
  }

  // CI 闸脚本：本地直接跑通（CI 里是同一入口）
  const gate = spawnSync(process.execPath, [path.join(root, 'scripts', 'bench-gate.mjs')], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  assert('bench-gate 通过', gate.status === 0, `exit=${gate.status} ${(gate.stderr || '').slice(0, 200)}`);
  const ci = read(path.join(root, '.github', 'workflows', 'ci.yml')) || '';
  assert('CI 含 bench-gate 步骤', ci.includes('bench-gate.mjs'), 'ci.yml 未接入');

  // 转换器：最小样例可产出合法 JSONL；缺字段报错带行号
  const convIn = jsonl(s, 'conv-in.jsonl', [
    { question: '燃料 账户 口径', file: 'decisions.md', ctx: '燃料 账户 口径 统一 折算', date: '2026-10-01' },
    { q: '量子 退相干', neg: true },
  ]);
  const convOut = path.join(s.dir, 'conv-out.jsonl');
  const cv = spawnSync(process.execPath, [path.join(root, 'scripts', 'bench-convert.mjs'), '--from', convIn, '--out', convOut, '--set', 'conv'], {
    cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  assert('bench-convert 退出 0', cv.status === 0, `exit=${cv.status} ${(cv.stderr || '').slice(0, 200)}`);
  const outRows = (read(convOut) || '').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } });
  assert('bench-convert 产出 _meta + 2 题', outRows.length === 3 && outRows[0]._meta && outRows[0]._meta.set === 'conv', `${outRows.length} 行`);
  assert('bench-convert 别名归一（question→q / file→expect / ctx→sessions）',
    !!outRows[1] && outRows[1].q === '燃料 账户 口径' && outRows[1].expect === 'decisions.md'
    && Array.isArray(outRows[1].sessions) && outRows[1].sessions[0].date === '2026-10-01', JSON.stringify(outRows[1]));

  const convBad = jsonl(s, 'conv-bad.jsonl', [
    { q: '甲', expect: 'x.md' },
    { expect: 'x.md' },
  ]);
  const cb = spawnSync(process.execPath, [path.join(root, 'scripts', 'bench-convert.mjs'), '--from', convBad, '--out', path.join(s.dir, 'conv-bad-out.jsonl')], {
    cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  assert('bench-convert 缺 q 退出 1', cb.status === 1, `exit=${cb.status}`);
  assert('bench-convert 缺 q 报行号', /第\s*2\s*行/.test(cb.stderr || ''), (cb.stderr || '').slice(0, 160));
}

// 组 90：O3-01 归一化与令牌化
// 验收口径（卡 O3-01）：
//   ① normalize：NFKC + 小写 + 空白折叠（全角字母数字、全角空格、连续空格）
//   ② tokenize：ASCII 标识符整串（v0.0.29 / kom.mjs / src/lib），CJK 2-gram + 整串，单字不作 token
//   ③ 检索：全角空格、全角字母、多空格不再漏检；查询词本身也可全角
//   ④ 输出仍用原文：片段里的全角字符不被归一化改写
//   ⑤ 已知限制：繁体「記憶」不被简体「记忆」命中（锁定行为，防以后误以为已支持）
function moduleProbe(root) {
  // 子进程探针：模块缺失时退出码非 0，整组变红而不是让 import 失败拖垮全部组
  const code = [
    "import { pathToFileURL } from 'node:url';",
    'const n = await import(pathToFileURL(process.env.NORM_MOD).href);',
    'const t = await import(pathToFileURL(process.env.TOK_MOD).href);',
    'console.log(JSON.stringify({',
    "  fw: n.normalize('ＡＢＣ１２３'),",
    "  id: n.normalize('KOM.MJS'),",
    "  fwSpace: n.normalize('燃料　账户'),",
    "  spaces: n.normalize('  燃料   账户  '),",
    "  tokens: t.tokenize('v0.0.29'),",
    "  dot: t.tokenize('kom.mjs'),",
    "  slash: t.tokenize('src/lib/search.mjs'),",
    "  cjk: t.tokenize('燃料账户'),",
    "  mixed: t.tokenize('用 kom.mjs 跑 v0.0.29'),",
    '}));',
  ].join('\n');
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: root, encoding: 'utf8',
    env: {
      ...process.env,
      NORM_MOD: path.join(root, 'scripts', 'lib', 'normalize.mjs'),
      TOK_MOD: path.join(root, 'scripts', 'lib', 'tokenize.mjs'),
    },
  });
}

function G90() {
  const root = KOM_DIR_FOR_TEST;

  // ① 纯函数层
  const pr = moduleProbe(root);
  assert('normalize/tokenize 模块可加载', pr.status === 0, `exit=${pr.status} ${(pr.stderr || '').slice(0, 220)}`);
  let m = null;
  try { m = JSON.parse(pr.stdout); } catch { /* 下一条断言报细节 */ }
  assert('归一化探针输出可解析', !!m, (pr.stdout || '').slice(0, 160));
  if (m) {
    assert('normalize 全角字母数字 → 半角小写', m.fw === 'abc123', String(m.fw));
    assert('normalize 大写标识符 → 小写', m.id === 'kom.mjs', String(m.id));
    assert('normalize 全角空格 → 半角空格', m.fwSpace === '燃料 账户', JSON.stringify(m.fwSpace));
    assert('normalize 折叠连续空白并去首尾', m.spaces === '燃料 账户', JSON.stringify(m.spaces));
    assert('tokenize 保留版本号整串', Array.isArray(m.tokens) && m.tokens.includes('v0.0.29'), JSON.stringify(m.tokens));
    assert('tokenize 保留文件名整串', Array.isArray(m.dot) && m.dot.includes('kom.mjs'), JSON.stringify(m.dot));
    assert('tokenize 保留路径整串', Array.isArray(m.slash) && m.slash.includes('src/lib/search.mjs'), JSON.stringify(m.slash));
    assert('tokenize 汉字切 2-gram', ['燃料', '料账', '账户'].every(x => m.cjk.includes(x)), JSON.stringify(m.cjk));
    assert('tokenize 汉字整串也入表', m.cjk.includes('燃料账户'), JSON.stringify(m.cjk));
    assert('tokenize 单字不作 token', !m.mixed.includes('用') && !m.mixed.includes('跑'), JSON.stringify(m.mixed));
  }

  // ② 检索层：改造前会漏检的三种写法
  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'decisions.md'), [
    '# 决策记录（decisions）',
    '',
    '### 2026-11-17 · 全角用例',
    '',
    '- 燃料　账户 的口径：按季度对账（全角空格）',
    '- 多空格   账户 也在这里（连续空格）',
    '- 用　ＫＯＭ．ＭＪＳ　跑检索（全角字母与全角句点）',
    '',
  ].join('\n'));

  const spaced = kom(['search', '燃料 账户', '--scope', 'decisions'], s);
  assert('全角空格条目可被半角空格查询命中', spaced.out.includes('燃料　账户'), spaced.out.slice(0, 300));

  const multi = kom(['search', '多空格 账户', '--scope', 'decisions'], s);
  assert('连续空格条目可被单空格查询命中', multi.out.includes('多空格   账户'), multi.out.slice(0, 300));

  const ascii = kom(['search', 'kom.mjs', '--scope', 'decisions'], s);
  assert('全角字母条目可被半角查询命中', ascii.out.includes('ＫＯＭ．ＭＪＳ'), ascii.out.slice(0, 300));
  assert('片段保留原文全角字符', ascii.out.includes('用　ＫＯＭ．ＭＪＳ　跑检索'), ascii.out.slice(0, 300));

  const fwQuery = kom(['search', 'ＫＯＭ', '--scope', 'decisions'], s);
  assert('全角查询词也能命中', fwQuery.out.includes('ＫＯＭ．ＭＪＳ'), fwQuery.out.slice(0, 300));

  // ③ 已知限制：繁简不互通（锁行为）
  const t = sandbox();
  kom(['init', '--global'], t);
  kom(['init'], t);
  write(path.join(MEM(t), 'decisions.md'), '# 决策记录（decisions）\n\n### 2026-11-17 · 繁体\n\n- 記憶 的寫法（繁体）\n');
  const trad = kom(['search', '记忆', '--scope', 'decisions'], t);
  assert('简体查询不命中繁体条目（已知限制）', trad.out.includes('无命中'), trad.out.slice(0, 300));
  const tradSelf = kom(['search', '記憶', '--scope', 'decisions'], t);
  assert('繁体查询可命中繁体条目（说明文件本身可搜）', tradSelf.out.includes('記憶 的寫法'), tradSelf.out.slice(0, 300));
}

// 组 91：O3-02 BM25 排序
// 验收口径（卡 O3-02）：
//   ① 同词频下短条目排在长条目前（长度归一有效）——改造前按文件顺序，长条目在前，必红
//   ② 已废弃条目无论分数多高都排在当前条目之后（沿用现状，不得回退）
//   ③ 同输入连续两次运行排序完全一致（浮点分数不得引入抖动）
//   ④ 输出字段与格式不变（只有排序变）
//   ⑤ 5k 条目仍可用（命中数正确、耗时有上限）；P95 实测值写卡尾
function headingsOf(out) {
  return [...out.matchAll(/^   标题：(.+)$/gm)].map(m => m[1]);
}

function G91() {
  // ① 长度归一：长条目在文件里排前面，BM25 必须把短条目提到前面
  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）',
      '',
      '### 长条目 zzz',
      '',
      `- bm25key 关键词 ${'填充内容'.repeat(40)}`,
      '',
      '### 短条目 zzz',
      '',
      '- bm25key 关键词',
      '',
    ].join('\n'));
    const r = kom(['search', 'bm25key', '关键词', '--scope', 'decisions'], s);
    const hs = headingsOf(r.out);
    assert('同词频时短条目排前（长度归一）', /短条目 zzz$/.test(hs[0] || '') && /长条目 zzz$/.test(hs[1] || ''), JSON.stringify(hs));
  }

  // ② 废弃态优先级高于分数
  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）',
      '',
      '### 旧方案 [已废弃 → 见 2026-11-01]',
      '',
      '- depkey depkey depkey depkey depkey 反复出现',
      '',
      '### 当前方案',
      '',
      '- depkey 只出现一次',
      '',
    ].join('\n'));
    const r = kom(['search', 'depkey', '--scope', 'decisions'], s);
    const hs = headingsOf(r.out);
    assert('已废弃条目排在当前条目之后', /当前方案$/.test(hs[0] || ''), JSON.stringify(hs));
  }

  // ③ 确定性 + ④ 输出结构
  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    const lines = ['# 决策记录（decisions）', ''];
    for (let i = 1; i <= 12; i++) {
      lines.push(`### 条目${i} bm25key`, '', `- bm25key 关键词 ${'填充'.repeat(i % 5)} 记录${i}`, '');
    }
    write(path.join(MEM(s), 'decisions.md'), lines.join('\n'));
    const a = kom(['search', 'bm25key', '关键词', '--scope', 'decisions'], s);
    const b = kom(['search', 'bm25key', '关键词', '--scope', 'decisions'], s);
    assert('同输入两次排序完全一致', a.out === b.out, '两次输出不同');
    assert('输出仍带 id', /^   id：/m.test(a.out), a.out.slice(0, 200));
    assert('输出仍带路径与标题', /^   路径：/m.test(a.out) && /^   标题：/m.test(a.out), a.out.slice(0, 200));
    assert('输出不泄漏打分字段', !/bm25=|score=|分数：/i.test(a.out), a.out.slice(0, 300));
  }

  // ⑤ 5k 条目：功能与耗时上限（绝对上限只防病理退化，目标值靠卡尾实测对照）
  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    const lines = ['# 决策记录（decisions）', ''];
    for (let i = 1; i <= 5000; i++) {
      lines.push(`### 条目${String(i).padStart(4, '0')} 通用词`, '', `- 通用词 与 填充词 的组合 ${'填充'.repeat(i % 7)} 记录${i}`, '');
    }
    write(path.join(MEM(s), 'decisions.md'), lines.join('\n'));
    const times = [];
    let hits = 0;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      const r = kom(['search', '通用词', '填充词', '--scope', 'decisions'], s);
      times.push(Date.now() - t0);
      const m = r.out.match(/共 (\d+) 处命中/);
      hits = m ? Number(m[1]) : -1;
    }
    assert('5k 条目命中数正确', hits === 5000, String(hits));
    const p95 = Math.max(...times);
    assert('5k 条目 P95 未超病理上限 1500ms', p95 < 1500, `p95=${p95}ms times=${times.join(',')}`);
  }
}

// 组 92：O3-03 精确通道 + 片段打分 + 质量闸记账
// 验收口径（卡 O3-03）：
//   ① exactTier=2（完整查询串原样出现）压过 BM25 更高的分词命中
//   ② exactTier=1（查询词全进标题）压过 0
//   ③ 长行重复同一子串不再靠刷分挤掉真正该看的行
//   ④ docs/quality/history.jsonl 末行记到 0.0.29 + note 含 P0-3
function snippetBlock(out, heading) {
  const at = out.indexOf(`标题：${heading}`);
  if (at < 0) return '';
  const rest = out.slice(at);
  const end = rest.search(/\n\n\d+\. /);
  return end < 0 ? rest : rest.slice(0, end);
}

function G92() {
  // ① 短语命中压过更高的 BM25：短条目分词命中、长条目原样短语
  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）',
      '',
      '### 短条目 pkey',
      '',
      '- pkey 检索 的 排序 说明',
      '',
      '### 长条目 pkey',
      '',
      `- pkey 检索 排序 ${'填充'.repeat(80)}`,
      '',
    ].join('\n'));
    const r = kom(['search', 'pkey', '检索', '排序', '--scope', 'decisions'], s);
    const hs = [...r.out.matchAll(/^   标题：(.+)$/gm)].map(m => m[1]);
    assert('完整短语命中排在分词命中之前', /长条目 pkey$/.test(hs[0] || ''), JSON.stringify(hs));
  }

  // ② 标题全词覆盖压过 0（且标题条目正文更长、BM25 更低）
  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）',
      '',
      '### 检索 排序 用法',
      '',
      `- pkey2 ${'填充'.repeat(80)}`,
      '',
      '### 普通',
      '',
      '- pkey2 检索 的 排序',
      '',
    ].join('\n'));
    const r = kom(['search', 'pkey2', '检索', '排序', '--scope', 'decisions'], s);
    const hs = [...r.out.matchAll(/^   标题：(.+)$/gm)].map(m => m[1]);
    assert('标题全词覆盖排在仅正文命中之前', /检索 排序 用法$/.test(hs[0] || ''), JSON.stringify(hs));
  }

  // ③ 片段打分：长行重复同一子串不再靠次数挤掉首行
  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）',
      '',
      '### 片段',
      '',
      '- 唯一词 重复词 命中行',
      `- ${'重复词'.repeat(300)}`,
      '',
    ].join('\n'));
    const r = kom(['search', '重复词', '--scope', 'decisions'], s);
    assert('片段首行未被长行挤出', r.out.includes('唯一词'), r.out.slice(0, 600));
    assert('超长行按预算截断', r.out.includes('行内省略'), r.out.slice(-300));
  }

  // ④ 质量闸记账：末行必须是本版本、且写明本版改动（不绑定某一批次名——
  //    绑定 P0-3 会让下一次升级必然误报，契约应锁「有说明」而不是「说明里恰好有这个串」）
  {
    const root = KOM_DIR_FOR_TEST;
    const file = path.join(root, 'docs', 'quality', 'history.jsonl');
    const rows = (read(file) || '').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } });
    assert('history.jsonl 每行都是合法 JSON', rows.every(Boolean), '有坏行');
    const last = rows.filter(Boolean).at(-1) || {};
    const version = JSON.parse(read(path.join(root, 'package.json')) || '{}').version;
    assert('质量闸末行版本与 package.json 一致', last.version === version, `${last.version} vs ${version}`);
    assert('质量闸末行 note 说明本版改动', String(last.note || '').trim().length >= 8,
      String(last.note || ''));
    assert('质量闸末行带日期', /^\d{4}-\d{2}-\d{2}$/.test(String(last.date || '')), String(last.date || ''));
  }
}

// ---------- 组 93：条目有效期 @起..止 + 过期态 + --as-of（O4-01）----------
// 验收口径（卡 O4-01）：默认语义不变（过期仍返回、只标注 + 同档降权）；
// @起..止 优先于「条目内首个日期」；--as-of 只排除明确不在区间内的条目。
function blockOf(out, needle) {
  const lines = out.split('\n');
  const starts = [];
  lines.forEach((l, i) => { if (/^\d+\. /.test(l)) starts.push(i); });
  for (let k = 0; k < starts.length; k++) {
    const end = k + 1 < starts.length ? starts[k + 1] : lines.length;
    const seg = lines.slice(starts[k], end);
    if (seg.some(l => l.includes(needle))) return seg.join('\n');
  }
  return '';
}

function G93() {
  group('条目有效期与 as-of（O4-01）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const ago = DAYS_AGO;
  const dFrom = ago(20), dTo = ago(10), dNow = ago(9), dFuture = ago(-10), dCut = ago(5);
  write(path.join(MEM(s), 'conventions.md'), [
    '# 本项目必须遵守的约定',
    '',
    `- 旧口径 唯一词 过期甲 @${dFrom}..${dTo}`,
    `- 当前口径 唯一词 当前乙 @${dNow}..`,
    `- 未来口径 唯一词 未来丙 @${dFuture}..`,
    '- 无区间 唯一词 无期丁',
    `- 废弃旧口径 [已废弃 ${ago(1)}] 过期段 废弃戊 @${dFrom}..${dTo}`,
    `- 截断口径 截断段 截断己 @..${dCut}`,
    '',
    '## 代码围栏',
    '',
    '- 代码示例 代码段 代码庚',
    '',
    '```js',
    '@2020-01-01..2020-01-02',
    '```',
    '',
    '## 非法标记',
    '',
    '- 非法标记 非法段 非法辛 @someone 与 @.. 都不算区间',
    '',
  ].join('\n'));
  // decisions 的 ADR 模式以 `###` 节为检索单元：区间是节级（一节一个有效期）
  write(path.join(MEM(s), 'decisions.md'), [
    '# 决策记录（decisions）',
    '',
    '### 阶段结论',
    '',
    `- 决定：节级词 决策壬 @${dFrom}..${dTo}`,
    '',
  ].join('\n'));

  // ① 默认检索：过期仍返回、状态可解释、同档降权
  const r = kom(['search', '唯一词'], s);
  assert('O4 默认检索退出 0', r.code === 0, r.out + r.err);
  assertIncludes('O4 过期条目默认仍返回', r.out, '过期甲');
  assertIncludes('O4 过期状态标注', blockOf(r.out, '过期甲'), `已过期（止于 ${dTo}）`);
  assertIncludes('O4 未生效状态标注', blockOf(r.out, '未来丙'), `未生效（起于 ${dFuture}）`);
  assertIncludes('O4 无区间标当前', blockOf(r.out, '无期丁'), '当前/未标记废弃');
  assertIncludes('O4 当前口径标当前', blockOf(r.out, '当前乙'), '当前/未标记废弃');
  assert('O4 过期条目排在当前之后', r.out.indexOf('过期甲') > r.out.indexOf('当前乙'),
    `expired=${r.out.indexOf('过期甲')} current=${r.out.indexOf('当前乙')}`);

  // ② 状态优先级与语法边界（各自独立查询，避开每文件 5 条展示上限）
  const depBlock = blockOf(kom(['search', '废弃戊'], s).out, '废弃戊');
  assert('O4 废弃态优先于过期态', depBlock.includes('已废弃') && !depBlock.includes('已过期'), depBlock);
  assert('O4 围栏内区间不参与有效期', !blockOf(kom(['search', '代码庚'], s).out, '代码庚').includes('已过期'));
  assert('O4 非法标记不判过期', !blockOf(kom(['search', '非法辛'], s).out, '非法辛').includes('已过期'));
  assertIncludes('O4 ADR 节级区间', blockOf(kom(['search', '节级词'], s).out, '决策壬'), `已过期（止于 ${dTo}）`);

  // ③ as-of：区间内命中、区间后不命中、两侧开口各验一次
  const a1 = kom(['search', '唯一词', '--as-of', ago(15)], s);
  assert('O4 as-of 退出 0', a1.code === 0, a1.out + a1.err);
  assertIncludes('O4 as-of 区间内命中过期条目', a1.out, '过期甲');
  assert('O4 as-of 排除未生效条目', !a1.out.includes('当前乙'), a1.out);
  assertIncludes('O4 as-of 保留无区间条目', a1.out, '无期丁');
  assertIncludes('O4 as-of 报告未标注时间', a1.out, '未标注时间');

  const a2 = kom(['search', '唯一词', '--as-of', dCut], s);
  assert('O4 as-of 区间终点后排除', !a2.out.includes('过期甲'), a2.out);
  assertIncludes('O4 as-of 右开口区间内命中', a2.out, '当前乙');
  assert('O4 as-of 未来条目起点前排除', !a2.out.includes('未来丙'), a2.out);

  const a3 = kom(['search', '唯一词', '--as-of', ago(25)], s);
  assert('O4 as-of 区间起点前排除', !a3.out.includes('过期甲'), a3.out);
  assertIncludes('O4 as-of 保留无区间条目（更早日期）', a3.out, '无期丁');

  const a4 = kom(['search', '唯一词', '--as-of', ago(-5)], s);
  assertIncludes('O4 as-of 右开口覆盖更晚日期', a4.out, '当前乙');
  assert('O4 as-of 未来条目起点前排除（未来视角）', !a4.out.includes('未来丙'), a4.out);

  // 左开口：@..D 在 D 之前一直有效
  assert('O4 as-of 左开口区间外排除', kom(['search', '截断己', '--as-of', ago(2)], s).out.includes('无命中'),
    kom(['search', '截断己', '--as-of', ago(2)], s).out);
  const cutIn = kom(['search', '截断己', '--as-of', dCut], s).out;
  assert('O4 as-of 左开口区间内命中', !cutIn.includes('无命中') && cutIn.includes('1. '), cutIn.slice(0, 200));
  const cutOld = kom(['search', '截断己', '--as-of', ago(25)], s).out;
  assert('O4 as-of 左开口覆盖更早日期', !cutOld.includes('无命中') && cutOld.includes('1. '), cutOld.slice(0, 200));

  // 零命中也要说清是「筛掉了」而不是「没有」
  const aNone = kom(['search', '过期甲', '--as-of', ago(2)], s).out;
  assert('O4 as-of 无命中不谎报', aNone.includes('无命中') && !aNone.includes('所有命中都带有效期'), aNone.slice(0, 300));

  // as-of 与 since 叠加：两者都生效（无日期条目仍会被 since 排除）
  const mix = kom(['search', '唯一词', '--as-of', ago(15), '--since', ago(12)], s).out;
  assert('O4 as-of 与 since 叠加命中', !mix.includes('无命中') && mix.includes('过期甲'), mix.slice(0, 200));
  assert('O4 as-of 与 since 叠加排除无日期', !mix.includes('无期丁'), mix);

  // ④ --since/--until：区间相交（不是区间起点）
  // 注意不能只断言包含查询词：无命中提示「无命中：过期甲」也会包含它（假绿）
  const sinceHit = kom(['search', '过期甲', '--since', ago(15)], s).out;
  assert('O4 since 与区间相交即命中', !sinceHit.includes('无命中') && sinceHit.includes('1. '), sinceHit.slice(0, 200));
  assert('O4 until 早于区间起点则排除', kom(['search', '过期甲', '--until', ago(25)], s).out.includes('无命中'));
  assert('O4 左开口条目在 since 晚于终点时排除', kom(['search', '截断己', '--since', ago(2)], s).out.includes('无命中'));
  assert('O4 右开口条目在 until 早于起点时排除', kom(['search', '未来丙', '--until', ago(8)], s).out.includes('无命中'));

  // ⑤ 开关校验与可见性
  const bad1 = kom(['search', '唯一词', '--as-of', '2026-02-30'], s);
  assert('O4 as-of 非法日历日拒收', bad1.code === 1, bad1.out + bad1.err);
  assertIncludes('O4 as-of 非法日提示', bad1.err, '--as-of');
  assert('O4 as-of 格式错拒收', kom(['search', '唯一词', '--as-of', '2026/11/17'], s).code === 1);
  assert('O4 as-of 空值拒收', kom(['search', '唯一词', '--as-of='], s).code === 1);
  assert('O4 recall 不适用 as-of', kom(['recall', '--as-of', TODAY], s).code === 1);
  const help = kom(['--help'], s);
  assertIncludes('O4 help 有 as-of', help.out, '--as-of');
  assertIncludes('O4 help 有区间语法', help.out, '@起..止');
}

// ---------- 组 94：supersedes 声明 + reflect 未废弃/悬空候选（O4-02）----------
// 验收口径（卡 O4-02）：只报告不改写；目标已标 [已废弃] 幂等；指纹找不到报悬空；
// 裸指纹/跨文件可解析；短指纹与围栏内不算声明（宁漏不误报）。
const DEC_BASE = (oldTitle = '### 旧结论') => [
  '# 决策记录（decisions）',
  '',
  oldTitle,
  '',
  '- 决定：旧方案 A 保留',
  '',
  '### 新结论',
  '',
  '- 决定：新方案 B 替代',
  '',
].join('\n');

function fpFrom(out) {
  const m = out.match(/id：[^\n]*?:([0-9a-f]{10})/);
  return m ? m[1] : '';
}

function G94() {
  group('supersedes 声明对账（O4-02）');

  // ① 未废弃 → 报候选；标记废弃后幂等；只报告不改写
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const p = path.join(MEM(s), 'decisions.md');
  write(p, DEC_BASE());
  const fp = fpFrom(kom(['search', '旧方案'], s).out);
  assert('O4-2 取到旧条目指纹', /^[0-9a-f]{10}$/.test(fp), fp);
  const withDecl = DEC_BASE().replace('- 决定：新方案 B 替代', `- 决定：新方案 B 替代\n- supersedes: .keep-memory/decisions.md:${fp}`);
  write(p, withDecl);
  const r1 = kom(['reflect'], s);
  assert('O4-2 reflect 退出 0', r1.code === 0, r1.out + r1.err);
  assertIncludes('O4-2 报告未标废弃', r1.out, '未标 [已废弃]');
  assertIncludes('O4-2 扫描量含 supersedes', r1.out, 'supersedes');
  const before = read(p);
  kom(['reflect'], s);
  assert('O4-2 只报告不改写', read(p) === before);

  // 标记废弃后指纹变了：声明仍应视为已落地（剥标记后比对），不报未废弃、不误报悬空
  write(p, withDecl.replace('### 旧结论', '### 旧结论 [已废弃 2026-11-17]'));
  const r2 = kom(['reflect'], s);
  assert('O4-2 目标已废弃不再报', !r2.out.includes('未标 [已废弃]'), r2.out);
  assert('O4-2 标记废弃后不误报悬空', !r2.out.includes('悬空'), r2.out);

  // ② 悬空 + 裸指纹 + 跨文件
  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  write(path.join(MEM(s2), 'decisions.md'), DEC_BASE());
  const fp2 = fpFrom(kom(['search', '旧方案'], s2).out);
  write(path.join(MEM(s2), 'open-loops.md'), [
    '# 未竟事项',
    '',
    '## 当前焦点',
    '',
    '- 裸指纹声明（替代旧结论）',
    `  supersedes: ${fp2}`,
    '- 悬空声明（替代不存在条目）',
    '  supersedes: decisions.md:ffffffffff',
    '',
  ].join('\n'));
  const r3 = kom(['reflect'], s2);
  assertIncludes('O4-2 裸指纹跨文件命中未标废弃', r3.out, '未标 [已废弃]');
  assertIncludes('O4-2 指纹不存在报悬空', r3.out, '悬空');

  // ③ 非法声明不误报（短指纹 / 围栏内）
  const s3 = sandbox({ git: true });
  kom(['init', '--global'], s3);
  kom(['init'], s3);
  write(path.join(MEM(s3), 'conventions.md'), [
    '# 本项目必须遵守的约定',
    '',
    '- 短指纹声明（应忽略）',
    '  supersedes: abc123',
    '',
    '```',
    'supersedes: decisions.md:ffffffffff',
    '```',
    '',
  ].join('\n'));
  const r4 = kom(['reflect'], s3);
  assert('O4-2 非法声明不报', !r4.out.includes('supersedes 声明'), r4.out);
  assertIncludes('O4-2 零候选仍有扫描量', r4.out, '扫描量');
}

// ---------- 组 95：kom ui 只读单页健康面板（O5-01）----------
// 验收口径（卡 O5-01）：单文件零外链、五区块有数、转义、空项目、只读模式、体积。
function G95() {
  group('只读单页健康面板（O5-01）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const old = DAYS_AGO(200);
  write(path.join(MEM(s), 'conventions.md'), [
    '# 本项目必须遵守的约定',
    '',
    `- ${old} 冷条目 两百天前的结论`,
    '- [待确认 2026-01-05] 需要人工裁定的条目',
    '- 注入测试 <script>alert(1)</script> & "quote"',
    '',
  ].join('\n'));
  write(path.join(MEM(s), 'open-loops.md'), [
    '# 未竟事项',
    '',
    '## 当前焦点',
    '',
    '- [ ] 焦点示例：把只读面板做出来',
    '',
    '## 下一步',
    '',
    '- 下一步示例甲：补口径说明',
    '- 下一步示例乙：看冷条目 <script>alert(1)</script> & "quote"',
    '',
    '## 现场',
    '',
    '',
  ].join('\n'));

  const out = path.join(s.dir, 'ui.html');
  const r = kom(['ui', '--out', out], s);
  assert('O5 ui 退出 0', r.code === 0, r.out + r.err);
  assert('O5 产物落盘', fs.existsSync(out), out);
  const html = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  assert('O5 是完整 HTML', /^<!doctype html>/i.test(html.trim()), html.slice(0, 80));
  assertIncludes('O5 含项目名', html, path.basename(s.proj));
  assertIncludes('O5 含 MEMVER', html, 'MEMVER');
  assertIncludes('O5 含当前焦点', html, '焦点示例：把只读面板做出来');
  assertIncludes('O5 含下一步', html, '下一步示例甲：补口径说明');
  assertIncludes('O5 冷条目入榜', html, '两百天前的结论');
  assertIncludes('O5 待确认计数', html, 'data-k="pending" data-v="1"');
  assertIncludes('O5 今日未写日志', html, '今日未写日志');
  assertIncludes('O5 活跃度空态', html, '无记录');

  // 零外链：单文件必须自包含，否则「双击能看」在离线机器上是假的
  for (const bad of ['http://', 'https://', '<script src', '<link rel="stylesheet"', 'cdn.']) {
    assert(`O5 无外链 ${bad}`, !html.includes(bad), html.slice(0, 200));
  }
  assert('O5 不引任何脚本', !/<script\b/i.test(html), html.slice(0, 200));
  // 转义：记忆正文里的标签不能变成真标签
  assert('O5 正文标签已转义', !html.includes('<script>alert(1)'), html.slice(0, 300));
  assertIncludes('O5 转义实体可见', html, '&lt;script&gt;');
  assert('O5 体积 <200KB', Buffer.byteLength(html, 'utf8') < 200 * 1024, String(Buffer.byteLength(html, 'utf8')));

  // 写日志后状态翻转（不是写死一句话）
  write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY} 工作日志\n\n## 完成\n- 写了\n`);
  const out2 = path.join(s.dir, 'ui2.html');
  const r2 = kom(['ui', '--out', out2], s);
  assert('O5 二次生成退出 0', r2.code === 0, r2.err);
  const html2 = fs.existsSync(out2) ? fs.readFileSync(out2, 'utf8') : '';
  assertIncludes('O5 今日已写日志', html2, '今日已写日志');
  assert('O5 不再提示未写', !html2.includes('今日未写日志'), html2.slice(0, 200));

  // --out -：stdout 管道
  const pipe = kom(['ui', '--out', '-'], s);
  assert('O5 --out - 退出 0', pipe.code === 0, pipe.err);
  assert('O5 --out - 直接出 HTML', /^<!doctype html>/i.test(pipe.out.trim()), pipe.out.slice(0, 60));

  // 空项目：只 init，不编造数字
  const s2 = sandbox({ git: true, name: 'empty' });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  const out3 = path.join(s2.dir, 'empty.html');
  const r3 = kom(['ui', '--out', out3], s2);
  assert('O5 空项目退出 0', r3.code === 0, r3.err);
  const html3 = fs.existsSync(out3) ? fs.readFileSync(out3, 'utf8') : '';
  assertIncludes('O5 空项目说明无记录', html3, '无记录');

  // 只读模式：只允许 --out -（stdout）；缺省与显式路径一律拒收（CR-012 owner 裁定）
  const ro = kom(['ui'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('O5 只读缺省拒收', ro.code === 1, ro.out + ro.err);
  assertIncludes('O5 只读提示 --out -', ro.err, '--out -');
  const roOut = path.join(s.dir, 'ro.html');
  const ro2 = kom(['ui', '--out', roOut], s, { env: { KOM_READ_ONLY: '1' } });
  assert('O5 只读显式外部也拒收', ro2.code === 1, ro2.out + ro2.err);
  assert('O5 只读不落盘', !fs.existsSync(roOut));

  // help 可见
  assertIncludes('O5 help 有 ui', kom(['--help'], s).out, 'kom ui');
}

export const groups = [
  // 组 89–92：O2-03 / O3-01 / O3-02 / O3-03（原编号，未撞车）
  { n: 89, fn: G89 },
  { n: 90, fn: G90 },
  { n: 91, fn: G91 },
  { n: 92, fn: G92 },
  // 组 93–95：P1-1 时间有效性、P1-2 只读面板
  { n: 93, fn: G93 },
  { n: 94, fn: G94 },
  { n: 95, fn: G95 },
  // 组 96–100：O1-01 / O1-02 / O1-03 / O2-01 / O2-02
  // 原为 84–88，与深度审计修复批（groups-j，0.0.30 已推送）撞号；
  // 组号是并行分片与 KOM_SELFTEST_GROUPS 的唯一定位符，晚落地的一方让号。
  { n: 96, fn: G96 },
  { n: 97, fn: G97 },
  { n: 98, fn: G98 },
  { n: 99, fn: G99 },
  { n: 100, fn: G100 },
];
