// groups-cp.mjs — 组 282：tidy 轴清单与运行器单点（C6）
// 1) 源码守卫：轴函数调用点只在轴表内，tidyOnWrite / cmdTidy 都经由 runTidyAxes，轴名只登记一处；
// 2) 写侧收集错误与门控矩阵：skipLoops 跳过接力棒族但照跑决策/日志、rotate 失败连带跳过其余棒轴；
// 3) CLI 行为：onError: 'throw' 遇错中止、含 decisionIndex 轴、--dry-run 不写盘。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const TIDY_URL = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'tidy.mjs')).href;
const PROJECT_URL = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'project.mjs')).href;

const loopsPath = (s) => path.join(MEM(s), 'open-loops.md');
const loopsArchive = (s) => path.join(MEM(s), 'open-loops-archive.md');
const decisionsPath = (s) => path.join(MEM(s), 'decisions.md');
const decisionsArchive = (s) => path.join(MEM(s), 'decisions-archive.md');
const indexDoc = (s) => path.join(MEM(s), 'INDEX.md');

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function seedLoops(s) {
  write(loopsPath(s), [
    '# 未竟事项', '',
    `> 最后更新：${TODAY}`, '',
    '## 当前焦点', '', '- [ ] 当前焦点甲', '',
    '## 下一步', '',
    '- [x] 已完成事项甲',
    '- [ ] 到期意图乙（due:2020-01-01）', '',
    '## 悬而未决', '',
    '## 备注 / 现场状态', '',
  ].join('\n'));
}

function seedDecisions(s) {
  write(decisionsPath(s), [
    '# 决策记录（decisions）', '',
    '### 2020-01-01 · 旧决策 [已废弃 → 见 2026-01-01 · 新决策]', '- 决定：旧方案（保留归档）', '',
    '### 2026-01-01 · 新决策（别名：新方案）', '- 决定：现行方案（活决策不动）', '',
  ].join('\n'));
}

// 在沙箱项目里直接调用 tidyOnWrite（不经 kom 进程），把结果压成可断言的纯 JSON
function tidyWrite(s, opts = {}) {
  const code = `import { pathToFileURL } from 'node:url';
const { tidyOnWrite } = await import(${JSON.stringify(TIDY_URL)});
const { findProject } = await import(${JSON.stringify(PROJECT_URL)});
const proj = findProject(process.cwd());
const res = tidyOnWrite(proj, ${JSON.stringify(opts)});
console.log(JSON.stringify({
  keys: Object.keys(res),
  loopsRotate: res.loopsRotate,
  loopsExtra: res.loopsExtra,
  decisions: res.decisions,
  logs: res.logs ? { merged: res.logs.merged, trimmed: (res.logs.trimmed || []).length, failed: res.logs.failed } : res.logs,
  budget: res.budget,
  errors: (res.errors || []).map(e => ({ axis: e.axis, message: String((e.error && e.error.message) || e.error) })),
  touchedLoops: res.touchedLoops,
}));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  if (r.status !== 0) throw new Error(`tidyWrite 失败：${r.stdout || ''}${r.stderr || ''}`);
  const lines = String(r.stdout || '').trim().split(/\r?\n/);
  return JSON.parse(lines[lines.length - 1]);
}

function G282() {
  group('tidy 轴清单与运行器单点（C6，组 282）');

  // ① 源码守卫：调用点只在轴表内、两入口都走同一运行器、轴名只登记一处
  {
    const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'tidy.mjs')) || '';
    const bodyOf = (name) => {
      const m = src.match(new RegExp(`(?:export )?function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
      return m ? m[0] : '';
    };
    const onWriteBody = bodyOf('tidyOnWrite');
    const cmdBody = bodyOf('cmdTidy');
    assert('282 源码守卫：tidyOnWrite 可定位', onWriteBody.length > 0, '');
    assert('282 源码守卫：cmdTidy 可定位', cmdBody.length > 0, '');
    assert('282 tidyOnWrite 经由 runTidyAxes', onWriteBody.includes('runTidyAxes('), '');
    assert('282 cmdTidy 经由 runTidyAxes', cmdBody.includes('runTidyAxes('), '');
    const AXIS_CALLS = ['tidyLoops(', 'tidyDecisions(', 'tidyLogs(', 'trimLoopsBudget(', 'rotateLoopsOnWrite(', 'refreshDecisionIndex('];
    for (const call of AXIS_CALLS) {
      assert(`282 入口不直接调用 ${call}`, !onWriteBody.includes(call) && !cmdBody.includes(call), '');
    }
    // 定义 1 次 + 轴表 1 次 = 2；导入的轴函数只在轴表调用 1 次
    assert('282 tidyLoops 调用点只在轴表', (src.match(/\btidyLoops\(/g) || []).length === 2, String((src.match(/\btidyLoops\(/g) || []).length));
    assert('282 tidyDecisions 调用点只在轴表', (src.match(/\btidyDecisions\(/g) || []).length === 2, String((src.match(/\btidyDecisions\(/g) || []).length));
    assert('282 tidyLogs 调用点只在轴表', (src.match(/\btidyLogs\(/g) || []).length === 2, String((src.match(/\btidyLogs\(/g) || []).length));
    assert('282 trimLoopsBudget 调用点只在轴表', (src.match(/\btrimLoopsBudget\(/g) || []).length === 2, String((src.match(/\btrimLoopsBudget\(/g) || []).length));
    assert('282 rotateLoopsOnWrite 调用点只在轴表', (src.match(/\brotateLoopsOnWrite\(/g) || []).length === 1, String((src.match(/\brotateLoopsOnWrite\(/g) || []).length));
    assert('282 refreshDecisionIndex 调用点只在轴表', (src.match(/\brefreshDecisionIndex\(/g) || []).length === 1, String((src.match(/\brefreshDecisionIndex\(/g) || []).length));
    // 错误上报轴名只登记一处：loops 两轴共用，budget/decisions/logs/decisionIndex 各一
    assert('282 errorAxis 只登记一处（loops 两轴）', (src.match(/errorAxis: 'loops'/g) || []).length === 2, '');
    assert('282 errorAxis 只登记一处（budget/decisions/logs/decisionIndex）',
      (src.match(/errorAxis: 'budget'/g) || []).length === 1
      && (src.match(/errorAxis: 'decisions'/g) || []).length === 1
      && (src.match(/errorAxis: 'logs'/g) || []).length === 1
      && (src.match(/errorAxis: 'decisionIndex'/g) || []).length === 1, '');
    const keyCounts = ['loopsRotate', 'loopsExtra', 'decisions', 'logs', 'budget', 'decisionIndex']
      .map(k => (src.match(new RegExp(`key: '${k}'`, 'g')) || []).length);
    assert('282 轴 key 只登记一处（各 1 次）', keyCounts.every(n => n === 1), keyCounts.join(','));
    assert('282 不再维护独立 select 轴名清单', !/TIDY_(?:WRITE|CLI)_AXES/.test(src), '');
    const scopesOf = (k) => (src.match(new RegExp(`key: '${k}'[^\\n]*scopes: (\\[[^\\]]*\\])`)) || [])[1] || '';
    assert('282 轴作用域由轴表登记（rotate 仅写侧、decisionIndex 仅 CLI、其余共用）',
      scopesOf('loopsRotate') === "['write']" && scopesOf('decisionIndex') === "['cli']"
      && ['loopsExtra', 'decisions', 'logs', 'budget'].every(k => scopesOf(k) === "['write', 'cli']"), '');
    assert('282 运行器按 ctx.scope 选轴', /axis\.scopes\.includes\(ctx\.scope\)/.test(src), '');
  }

  // ② 写侧正常路径：键顺序与返回结构不变、INDEX 不动（decisionIndex 只在 CLI 轴集合）
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    const beforeIndex = read(indexDoc(s));
    const r = tidyWrite(s, {});
    assert('282 写侧键顺序不变', r.keys.join(',') === 'loopsRotate,loopsExtra,decisions,logs,budget,errors,touchedLoops', r.keys.join(','));
    assert('282 写侧全轴无错误', r.errors.length === 0, JSON.stringify(r.errors));
    assert('282 写侧 rotate 转出完成态', !!r.loopsRotate && r.loopsRotate.moved === 1 && r.loopsRotate.doneCount === 1, JSON.stringify(r.loopsRotate));
    assert('282 写侧 decisions/logs 正常', !!r.decisions && r.decisions.moved === 1 && !!r.logs && typeof r.logs === 'object', JSON.stringify(r));
    assert('282 写侧 touchedLoops=true', r.touchedLoops === true, '');
    assert('282 写侧不跑 decisionIndex（INDEX 不变）', read(indexDoc(s)) === beforeIndex, '');
  }

  // ③ skipLoops：接力棒三轴全跳过，决策 / 日志照跑，接力棒逐字节不变
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    const beforeLoops = read(loopsPath(s));
    const r = tidyWrite(s, { skipLoops: true });
    assert('282 skipLoops：接力棒三轴全跳过', r.loopsRotate === null && r.loopsExtra === null && r.budget === null, JSON.stringify(r));
    assert('282 skipLoops：决策轴照跑', !!r.decisions && r.decisions.moved === 1, JSON.stringify(r.decisions));
    assert('282 skipLoops：日志轴照跑', !!r.logs && typeof r.logs === 'object', JSON.stringify(r.logs));
    assert('282 skipLoops：无错误', r.errors.length === 0, JSON.stringify(r.errors));
    assert('282 skipLoops：接力棒逐字节不变', read(loopsPath(s)) === beforeLoops, '');
    assert('282 skipLoops：touchedLoops=false', r.touchedLoops === false, '');
  }

  // ④ rotate 失败：记一条 axis=loops，连带跳过 loopsExtra / budget，决策 / 日志照跑
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    fs.mkdirSync(loopsArchive(s), { recursive: true });
    const beforeLoops = read(loopsPath(s));
    const r = tidyWrite(s, {});
    assert('282 rotate 失败：记一条 axis=loops', r.errors.length === 1 && r.errors[0].axis === 'loops', JSON.stringify(r.errors));
    assert('282 rotate 失败：跳过 loopsExtra/budget', r.loopsRotate === null && r.loopsExtra === null && r.budget === null, JSON.stringify(r));
    assert('282 rotate 失败：决策/日志轴照跑', !!r.decisions && r.decisions.moved === 1 && !!r.logs && typeof r.logs === 'object', JSON.stringify(r));
    assert('282 rotate 失败：接力棒未动', read(loopsPath(s)) === beforeLoops, '');
  }

  // ⑤ decisions 失败：按 errorAxis=decisions 上报，日志轴照跑
  {
    const s = setup();
    seedDecisions(s);
    fs.mkdirSync(decisionsArchive(s), { recursive: true });
    const r = tidyWrite(s, {});
    assert('282 decisions 失败：记一条 axis=decisions', r.errors.length === 1 && r.errors[0].axis === 'decisions', JSON.stringify(r.errors));
    assert('282 decisions 失败：日志轴照跑', !!r.logs && typeof r.logs === 'object', JSON.stringify(r.logs));
  }

  // ⑤b budget 失败：沿用原口径 axis=budget（不是 loops），其余轴照跑
  {
    const s = setup();
    const items = [];
    for (let i = 1; i <= 18; i++) items.push(`- [ ] 预算大条目${String(i).padStart(2, '0')}：${'预算内容'.repeat(150)}`);
    write(loopsPath(s), [
      '# 未竟事项', '', `> 最后更新：${TODAY}`, '',
      '## 当前焦点', '', '- [ ] 继续预算瘦身', '',
      '## 下一步', '', ...items, '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '',
    ].join('\n'));
    fs.mkdirSync(loopsArchive(s), { recursive: true });
    const r = tidyWrite(s, {});
    assert('282 budget 失败：记一条 axis=budget', r.errors.length === 1 && r.errors[0].axis === 'budget', JSON.stringify(r.errors));
    assert('282 budget 失败：budget 为 null 其余轴照跑',
      r.budget === null && r.loopsRotate !== null && r.decisions !== null && !!r.logs && typeof r.logs === 'object', JSON.stringify(r));
  }

  // ⑥ CLI：--dry-run 不写盘；默认落盘含 decisionIndex 轴；遇错直接抛出中止
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    const beforeLoops = read(loopsPath(s));
    const beforeDec = read(decisionsPath(s));
    const td = kom(['tidy', '--dry-run'], s);
    assert('282 CLI --dry-run 退出 0', td.code === 0, td.out + td.err);
    assert('282 CLI --dry-run 不写盘', read(loopsPath(s)) === beforeLoops && read(decisionsPath(s)) === beforeDec, '');
    const ta = kom(['tidy'], s);
    assert('282 CLI tidy 退出 0', ta.code === 0, ta.out + ta.err);
    assertIncludes('282 CLI 含 decisionIndex 轴（决策索引刷新）', ta.out, '决策索引刷新');
    assert('282 CLI 决策已轮转', !(read(decisionsPath(s)) || '').includes('[已废弃]'), '');
    assert('282 CLI INDEX 写入派生块', (read(indexDoc(s)) || '').includes('kom:decisions-index:start'), '');
  }
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    fs.mkdirSync(loopsArchive(s), { recursive: true });
    const beforeDec = read(decisionsPath(s));
    const r = kom(['tidy'], s);
    assert('282 CLI 遇错中止（非 0 退出）', r.code !== 0, `${r.code} ${r.out}${r.err}`);
    assert('282 CLI 抛错中止后决策轴未执行', read(decisionsPath(s)) === beforeDec, '');
  }
  // ⑦ 超限候选回显（countOver 分支按行切分，回归守卫：换行正则不能被改坏）
  {
    const s = setup();
    const items = [];
    for (let i = 1; i <= 14; i++) items.push(`- [ ] 超限候选${String(i).padStart(2, '0')} 待语义收敛`);
    write(loopsPath(s), [
      '# 未竟事项', '', `> 最后更新：${TODAY}`, '',
      '## 当前焦点', '', '- [ ] 当前焦点甲', '',
      '## 下一步', '', ...items, '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '',
    ].join('\n'));
    const r = kom(['tidy', '--dry-run'], s);
    assert('282 CLI 超限候选回显退出 0', r.code === 0, r.out + r.err);
    assertIncludes('282 CLI 超限候选告警', r.out, '「下一步」条数超限：14 条 > 开场上限 12 条');
    assertIncludes('282 CLI 语义收敛候选按行解析', r.out, '需语义收敛候选：');
    assertIncludes('282 CLI 候选含条目标题', r.out, '超限候选01 待语义收敛');
  }
}

export const groups = [{ n: 282, fn: G282 }];
