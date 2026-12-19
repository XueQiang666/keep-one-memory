// 批一修复卡（2026-11-18-04）：CR-1 焦点精确去重 / CR-2 冷记忆前缀单点 / CR-3 tmp 忽略行。
// 三张卡同属「路径/文本隐式假设」家族，单独成文件避免 groups-f 继续膨胀。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function insertUnder(text, headingRe, line) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex(l => headingRe.test(l));
  if (i === -1) throw new Error('夹具缺少分区：' + headingRe);
  lines.splice(i + 1, 0, line);
  return lines.join('\n');
}
function sectionOf(md, re) {
  return md.split(re)[1]?.split(/^##\s/m)[0] ?? '';
}

// ---------- 组 112：CR-1 换焦点去重改精确匹配 ----------
function G112() {
  group('CR-1 换焦点去重改精确匹配');

  // 子串情形：新焦点包含旧焦点，旧焦点仍须归档（丢的只能是重复，不能是整条存档）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '修复登录超时问题'], s);
    const r = kom(['focus', '修复登录超时问题并补充单元测试', '--keep-old'], s);
    const loops = read(path.join(MEM(s), 'open-loops.md'));
    const nextBody = sectionOf(loops, /^##\s*下一步.*$/m);
    assert('CR-1 子串情形有归档提示', /旧焦点已挪进/.test(r.out), r.out + r.err);
    assert('CR-1 子串情形旧焦点进「下一步」', nextBody.includes('接自焦点') && nextBody.includes('修复登录超时问题'), nextBody);
  }

  // 真重复情形：「下一步」已有同条时跳过，不重复插入，且提示可见
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '联调支付接口'], s);
    const p = path.join(MEM(s), 'open-loops.md');
    write(p, insertUnder(read(p), /^##\s*下一步/, '- 联调支付接口'));
    kom(['status', '--metrics'], s); // 手工改接力棒后重读指纹，否则写前对账按并行写拒绝
    const r = kom(['focus', '修复支付回调', '--keep-old'], s);
    const nextBody = sectionOf(read(p), /^##\s*下一步.*$/m);
    const count = (nextBody.match(/联调支付接口/g) || []).length;
    assert('CR-1 真重复不重复插入', count === 1, nextBody);
    assert('CR-1 真重复给出去重提示', /跳过重复归档/.test(r.out), r.out + r.err);
    assert('CR-1 跳过项不冒充已归档', !/旧焦点已挪进/.test(r.out), r.out);
  }

  // 无关分区含旧焦点子串：判重只看「下一步」，现场分区的子串不得拦住归档
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '登录超时问题'], s);
    const p = path.join(MEM(s), 'open-loops.md');
    write(p, insertUnder(read(p), /^##\s*备注 \/ 现场状态/, '- 关注登录超时问题'));
    kom(['status', '--metrics'], s);
    kom(['focus', '修复支付回调', '--keep-old'], s);
    const nextBody = sectionOf(read(p), /^##\s*下一步.*$/m);
    assert('CR-1 现场子串不拦归档', nextBody.includes('接自焦点') && nextBody.includes('登录超时问题'), nextBody);
  }

  // 完成态同条不算「仍未竟」：下一步里的 - [x] 同名条不能替代待归档的旧焦点
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '数据迁移脚本'], s);
    const p = path.join(MEM(s), 'open-loops.md');
    write(p, insertUnder(read(p), /^##\s*下一步/, '- [x] 数据迁移脚本'));
    kom(['status', '--metrics'], s);
    kom(['focus', '重构导出模块', '--keep-old'], s);
    const nextBody = sectionOf(read(p), /^##\s*下一步.*$/m);
    assert('CR-1 完成态不冒充未竟归档', nextBody.includes('接自焦点') && nextBody.includes('数据迁移脚本'), nextBody);
  }
}

// ---------- 组 113：CR-2 冷记忆前缀收敛到 relPrefix ----------
function G113() {
  group('CR-2 冷记忆前缀收敛到 relPrefix');

  // docs/memory 布局：search id 是 docs/memory/…，记账后不得再判冷，冷名单前缀也要对
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const init = kom(['init', '--dir', 'docs/memory'], s);
    assert('CR-2 前置：docs/memory 初始化成功', init.code === 0, init.out + init.err);
    const conv = path.join(s.proj, 'docs', 'memory', 'conventions.md');
    fs.appendFileSync(conv, `\n- 2026-11-18 约定条目3：${'x'.repeat(600)}\n`);
    const sr = kom(['search', '约定条目3'], s);
    const id = (sr.out.match(/id：(\S+)/) || [])[1];
    assert('CR-2 search id 带布局前缀', !!id && id.startsWith('docs/memory/conventions.md:'), sr.out);
    kom(['log', `引用约定 hit: ${id}`], s);
    const st = kom(['status', '--metrics'], s);
    const coldLine = (st.out + st.err).split('\n').filter(l => l.includes('冷记忆')).join('\n');
    assert('CR-2 前置：冷名单非空（否则前缀断言会空转）', /冷记忆 \d+ 个/.test(coldLine), coldLine);
    assert('CR-2 被引用文件不判冷', !coldLine.includes('conventions.md'), coldLine);
    assert('CR-2 冷名单前缀按实际布局', coldLine.includes('docs/memory/decisions.md') && !coldLine.includes('.keep-memory/'), coldLine);
  }

  // .keep-memory 布局回归：同一套前缀逻辑下行为不变
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.appendFileSync(path.join(MEM(s), 'conventions.md'), `\n- 2026-11-18 默认布局条目：${'y'.repeat(600)}\n`);
    const sr = kom(['search', '默认布局条目'], s);
    const id = (sr.out.match(/id：(\S+)/) || [])[1];
    assert('CR-2 默认布局 id 前缀不变', !!id && id.startsWith('.keep-memory/conventions.md:'), sr.out);
    kom(['log', `引用默认 hit: ${id}`], s);
    const st = kom(['status', '--metrics'], s);
    const coldLine = (st.out + st.err).split('\n').filter(l => l.includes('冷记忆')).join('\n');
    assert('CR-2 默认布局被引用不判冷', !coldLine.includes('conventions.md'), coldLine);
  }

  // 源码守卫：冷判定不得再硬编码 .keep-memory 前缀
  {
    const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'hits.mjs')) || '';
    assert('CR-2 hits 不硬编码 .keep-memory/ 前缀', !/`\.keep-memory\/\$\{f\}`/.test(src));
  }
}

// ---------- 组 114：CR-3 tmp 忽略行 + doctor 清单 ----------
function G114() {
  group('CR-3 tmp 残留忽略（F-19）');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = args => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '-A']);
    g(['commit', '-qm', 'memory layer']);
    write(path.join(MEM(s), '.open-loops.md.tmp-12345-1'), 'leftover\n');
    const st = g(['status', '--porcelain']);
    assert('CR-3 已提交仓库 tmp 不外露', st.stdout.trim() === '', st.stdout);
    const gi = read(path.join(s.proj, '.gitignore')) || '';
    assert('CR-3 .gitignore 含 tmp 通配', gi.includes('.*.tmp-*'), gi);
    const dr = kom(['doctor'], s);
    assert('CR-3 doctor 不再报缺排除行', !/缺 kom 排除行/.test(dr.out + dr.err), dr.out + dr.err);
  }

  // 无 .gitignore 的仓库：init 创建时就带 tmp 通配（创建路径与补行路径同源）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const gi = read(path.join(s.proj, '.gitignore')) || '';
    assert('CR-3 init 创建即含 tmp 通配', gi.split(/\r?\n/).some(l => l.trim() === '.*.tmp-*'), gi);
    assert('CR-3 init 仍含原有四项', ['.keep-memory/local/', '.keep-memory/.kom-writer.json',
      '.keep-memory/.kom-lastver.json', '.keep-memory/batches/.current'].every(x => gi.includes(x)), gi);
  }
}

// ---------- 组 115：CR-4 门闩容错（F-20） ----------
function G115() {
  group('CR-4 门闩容错（F-20）');

  {
    const s = sandbox({ git: true });
    const lockUrl = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'lock.mjs');
    const script = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { withGate, tryAcquireLock, lockFileFor, isTolerableGateError } = await import(pathToFileURL(${JSON.stringify(lockUrl)}).href);
const key = ${JSON.stringify(path.join(s.proj, '.keep-memory'))};
const file = lockFileFor(key);
const gate = file + '.gate';
let threw = false, msg = '';
try {
  withGate(file, () => {
    fs.writeFileSync(path.join(gate, 'sentinel'), 'x');
    return { ok: true };
  });
} catch (e) { threw = true; msg = String(e.code || e.message); }
const again = tryAcquireLock(key, 'test2');
const out = { threw, msg, gateExists: fs.existsSync(gate),
  reacquireOk: again.ok, gateHint: (again.holder && again.holder.gate) || '',
  tolerable: ['ENOENT', 'EPERM', 'ENOTEMPTY', 'EIO', 'ENOSPC'].map(c => [c, isTolerableGateError(c)]) };
try { fs.rmSync(gate, { recursive: true, force: true }); } catch {}
try { fs.rmSync(file, { force: true }); } catch {}
console.log('RESULT:' + JSON.stringify(out));
`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    const line = (r.stdout || '').split('\n').find(l => l.startsWith('RESULT:'));
    assert('CR-4 前置：门闩场景可构造', !!line, r.stdout + r.err);
    const out = line ? JSON.parse(line.slice(7)) : {};
    const tol = Object.fromEntries(out.tolerable || []);
    assert('CR-4 门闩残留时释放不抛', out.threw === false, JSON.stringify(out));
    assert('CR-4 容错码含 ENOENT/EPERM/ENOTEMPTY', tol.ENOENT === true && tol.EPERM === true && tol.ENOTEMPTY === true, JSON.stringify(tol));
    assert('CR-4 白名单外错误照抛（EIO/ENOSPC 不容错）', tol.EIO === false && tol.ENOSPC === false, JSON.stringify(tol));
    assert('CR-4 残留门闩下保守拒写并给路径', out.reacquireOk === false && out.gateHint.endsWith('.gate'), JSON.stringify(out));
    assert('CR-4 释放给出中文提示（stderr，不污染 stdout）', /锁门闩残留/.test(r.stderr) && !/锁门闩残留/.test(r.stdout), r.stdout + r.stderr);
  }
}

// ---------- 组 116：CR-5 散场取证按会话归属 ----------
function G116() {
  group('CR-5 散场取证按会话归属');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  // 记忆层先入库：capture 只认「限定 memDir 的未提交变更 / 今日触及 memDir 的提交」；
  // 当日日志也要预置成已跟踪文件（init 不建 log/，首次 log 会留下未跟踪目录条目）。
  write(path.join(MEM(s), 'log', `${TODAY}.md`), '# 当日轨迹\n');
  const git = args => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
  git(['add', '-A']);
  git(['commit', '-qm', 'memory layer']);
  const runHook = (args, input) => kom(args, s, { input: JSON.stringify(input) });
  const lastver = () => JSON.parse(read(path.join(MEM(s), '.kom-lastver.json')) || '{}');
  // RT-2 起：带 session_id 的散场落「一场一文件」；无 session_id 的老宿主与手工 capture 仍写按日单槽
  const legacy = () => {
    const raw = read(path.join(MEM(s), 'local', 'pending', `${TODAY}.json`));
    return raw ? JSON.parse(raw) : null;
  };
  const bySession = (sid) => {
    const dir = path.join(MEM(s), 'local', 'pending', 'sessions', TODAY);
    let names = [];
    try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return null; }
    for (const n of names) {
      try {
        const o = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
        if (String(o.session || '') === sid) return o;
      } catch { /* 坏文件跳过 */ }
    }
    return null;
  };

  // A 场开场 → A 场写入 → B 场开场（bootTs 被覆盖）→ A 场关闭
  runHook(['boot', '--format=plain'], { cwd: s.proj, session_id: 'sess-A' });
  const bootA = lastver().boots?.['sess-A'];
  kom(['log', 'A 场写入'], s);
  runHook(['boot', '--format=plain'], { cwd: s.proj, session_id: 'sess-B' });
  const bootB = lastver().boots?.['sess-B'];
  assert('CR-5 两场开场分别记账', typeof bootA === 'number' && typeof bootB === 'number' && bootB > bootA,
    JSON.stringify(lastver().boots));

  const capA = runHook(['capture', '--hook', '--entry=qoder-cn'], { cwd: s.proj, session_id: 'sess-A' });
  const p1 = bySession('sess-A');
  assert('CR-5 先开场的后关闭仍落证据', !!p1 && p1.runs === 1, capA.out + capA.err);
  assert('CR-5 A 用自己的开场判断', p1 && p1.sessionStart === bootA, JSON.stringify({ p: p1?.sessionStart, bootA, bootB }));
  assert('CR-5 证据带 host/入口/会话', p1 && p1.host === os.hostname() && p1.entry === 'qoder-cn' && p1.session === 'sess-A', JSON.stringify(p1));

  // B 场写入后关闭：用自己的起点，不串 A 的账；两场各自一条记录，runs 互不继承
  kom(['log', 'B 场写入'], s);
  runHook(['capture', '--hook', '--entry=codebuddy'], { cwd: s.proj, session_id: 'sess-B' });
  const p2 = bySession('sess-B');
  assert('CR-5 B 用自己的开场判断', p2 && p2.sessionStart === bootB, JSON.stringify({ p: p2?.sessionStart, bootA, bootB }));
  assert('CR-5 B 归属可区分', p2 && p2.entry === 'codebuddy' && p2.session === 'sess-B', JSON.stringify(p2));
  assert('CR-5 同日两场各一条记录、runs 不互相继承',
    p1 && p2 && p1.runs === 1 && p2.runs === 1 && !fs.existsSync(path.join(MEM(s), 'local', 'pending', `${TODAY}.json`)),
    JSON.stringify({ a: p1?.runs, b: p2?.runs }));

  // 老宿主无 session_id：退回单槽 bootTs，并给出提示（行为与旧版一致，仍写按日单槽）
  runHook(['boot', '--format=plain'], { cwd: s.proj });
  const bootC = lastver().bootTs;
  kom(['log', 'C 场写入'], s);
  const capC = runHook(['capture', '--hook'], { cwd: s.proj });
  const p3 = legacy();
  assert('CR-5 无 session_id 退回单槽', p3 && p3.runs === 1 && p3.sessionStart === bootC, JSON.stringify({ p: p3?.sessionStart, bootC }));
  assert('CR-5 无 session_id 给出提示', /session_id/.test(capC.out + capC.err), capC.out + capC.err);
  assert('CR-5 无入口信息记 unknown', p3 && p3.entry === 'unknown', JSON.stringify(p3));

  // 手工 capture 的 --entry 不能被静默吞掉（不是一场会话的散场：不写 session）
  kom(['capture', '--entry=manual-x'], s);
  const p4 = legacy();
  assert('CR-5 手工 capture 记入口', p4 && p4.entry === 'manual-x' && p4.host === os.hostname(), JSON.stringify(p4));
  assert('CR-5 手工 capture 不冒充会话散场', p4 && !Object.prototype.hasOwnProperty.call(p4, 'session'), JSON.stringify(p4));

  // boots 上限：第 9 场挤掉最旧的一场
  {
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    for (let i = 1; i <= 9; i++) {
      kom(['boot', '--format=plain'], s2, { input: JSON.stringify({ cwd: s2.proj, session_id: `cap-${i}` }) });
    }
    const boots = JSON.parse(read(path.join(MEM(s2), '.kom-lastver.json')) || '{}').boots || {};
    assert('CR-5 boots 上限 8 条', Object.keys(boots).length === 8, JSON.stringify(boots));
    assert('CR-5 最旧开场被淘汰、最新保留', !boots['cap-1'] && typeof boots['cap-9'] === 'number', JSON.stringify(boots));
  }
}

export const groups = [
  { n: 112, fn: G112 },
  { n: 113, fn: G113 },
  { n: 114, fn: G114 },
  { n: 115, fn: G115 },
  { n: 116, fn: G116 },
];
