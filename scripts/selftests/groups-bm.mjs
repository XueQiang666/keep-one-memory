// groups-bm.mjs — 组 248/249/250（kom-optimization 卡 03 / 04 / 06）
// 248：开场只读治理提示（超线才出现、优先级前 2、≤120B）+ 待反思进入默认可见层
// 249：单条日志超长写入警告（配置项 budget.logEntryWarnKB，只警告不拒写）
// 250：无 SessionEnd 宿主在 doctor --hooks 可见性提示
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

const loopsPath = (s) => path.join(MEM(s), 'open-loops.md');
const decisionsPath = (s) => path.join(MEM(s), 'decisions.md');
const logPath = (s, day = TODAY) => path.join(MEM(s), 'log', `${day}.md`);

function sharedSnapshot(s) {
  const out = {};
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === 'local' || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, r);
      else if (e.isFile()) out[r] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(MEM(s), '');
  return JSON.stringify(out);
}

function govLine(out) {
  return out.split(/\r?\n/).find(l => l.startsWith('# 治理：')) || '';
}

function G248() {
  group('开场体积/治理提示与待反思可见');

  // ① 未超线：默认 recall / boot 无治理行、无待反思；只读
  {
    const s = setup();
    const before = sharedSnapshot(s);
    const rec = kom(['recall'], s);
    assert('248 未超线 recall 成功', rec.code === 0, rec.out + rec.err);
    assert('248 未超线无治理行', !rec.out.includes('# 治理：'), rec.out);
    assert('248 未超线无待反思行', !rec.out.includes('# 待反思：'), rec.out);
    const boot = kom(['boot', '--format=plain'], s);
    assert('248 未超线 boot 无治理行', boot.code === 0 && !boot.out.includes('# 治理：'), boot.out + boot.err);
    assert('248 recall/boot 共享记忆逐字节不变', sharedSnapshot(s) === before, '');
  }

  // ② 超线项：按优先级取前 2 项并含 kom tidy --dry-run；行增量 ≤120B；boot 同源；只读
  {
    const s = setup();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({
      'budget.loopsKB': 1, 'budget.decisionsWarnKB': 1, 'budget.logDailyCapKB': 1,
    }));
    const filler = '超线内容'.repeat(120);
    write(loopsPath(s), `# 未竟事项\n\n## 当前焦点\n\n- [ ] 焦点 ${filler}\n\n## 下一步\n\n## 悬而未决\n\n## 备注 / 现场状态\n`);
    write(decisionsPath(s), `# 决策记录\n\n### 2026-01-01 · 活决策\n- 决定：${filler}\n`);
    write(logPath(s), `# ${TODAY}\n\n## 完成\n\n- ${filler}\n`);
    const before = sharedSnapshot(s);
    const rec = kom(['recall'], s);
    assert('248 超线 recall 成功', rec.code === 0, rec.out + rec.err);
    const line = govLine(rec.out);
    assert('248 治理行优先级前 2 项', line === '# 治理：接力棒超预算、决策库超预警 → kom tidy --dry-run', rec.out);
    assert('248 治理行不含第 3 项', !line.includes('日志超限') && !line.includes('待反思'), line);
    assert('248 治理行 UTF-8 ≤120B', Buffer.byteLength(line, 'utf8') <= 120, `${Buffer.byteLength(line, 'utf8')} ${line}`);
    assert('248 recall 前后共享记忆逐字节不变', sharedSnapshot(s) === before, '');
    const boot = kom(['boot', '--format=plain'], s);
    assert('248 boot 同源输出治理行', boot.code === 0 && govLine(boot.out) === line, boot.out + boot.err);
  }

  // ③ 日志总量超限（单日未超阈）独立触发日志项
  {
    const s = setup();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.logTotalKB': 16 }));
    const body = '日志体积内容'.repeat(400);
    write(logPath(s, DAYS_AGO(1)), `# ${DAYS_AGO(1)}\n\n## 完成\n\n- ${body}\n`);
    write(logPath(s, DAYS_AGO(2)), `# ${DAYS_AGO(2)}\n\n## 完成\n\n- ${body}\n- ${body}\n`);
    const rec = kom(['recall'], s);
    assert('248 日志总量超限出现治理行', rec.code === 0 && govLine(rec.out).includes('日志超限'), rec.out + rec.err);
  }

  // ④ reflectReminder 命中：待反思进入默认可见层（带 kom reflect），治理行可列待反思，不自动 apply
  {
    const s = setup();
    for (let i = 1; i <= 4; i++) {
      write(logPath(s, DAYS_AGO(i)), `# ${DAYS_AGO(i)}\n\n## 完成\n\n- 第 ${i} 篇做了一件事\n\n## 结论 / 踩坑\n\n- 第 ${i} 篇结论\n`);
    }
    const before = sharedSnapshot(s);
    const rec = kom(['recall'], s);
    assert('248 待反思 recall 成功', rec.code === 0, rec.out + rec.err);
    assertIncludes('248 默认可见待反思提示', rec.out, '# 待反思：');
    assert('248 待反思行带 kom reflect 指路', /^# 待反思：.*kom reflect/m.test(rec.out), rec.out);
    assert('248 治理行含待反思', /^# 治理：待反思 → kom tidy --dry-run$/m.test(rec.out), rec.out);
    assert('248 待反思不自动写共享记忆', sharedSnapshot(s) === before, '');
    const boot = kom(['boot', '--format=plain'], s);
    assert('248 boot 默认可见待反思', boot.code === 0 && /^# 待反思：/m.test(boot.out) && boot.out.includes('kom reflect'), boot.out + boot.err);
    assert('248 boot 前后共享记忆逐字节不变', sharedSnapshot(s) === before, '');
    const verb = kom(['recall', '--verbose'], s);
    assert('248 verbose 也可见待反思且不折叠重复', verb.code === 0 && (verb.out.match(/^# 待反思：/gm) || []).length === 1, verb.out);
  }
}

function G249() {
  group('单条日志超长写入警告');

  // ① 配置项可见且默认值在 config.defaults.json
  {
    const s = setup();
    const list = kom(['config', 'list'], s);
    assert('249 config list 成功', list.code === 0, list.out + list.err);
    assertIncludes('249 config list 含 budget.logEntryWarnKB', list.out, 'budget.logEntryWarnKB');
    const dir = process.env.KOM_DIR_FOR_TEST || path.resolve('.');
    const defs = JSON.parse(read(path.join(dir, 'config.defaults.json')) || '{}');
    assert('249 默认值为 2 且 scope=project int', defs.params?.['budget.logEntryWarnKB']?.value === 2
      && defs.params?.['budget.logEntryWarnKB']?.scope === 'project' && defs.params?.['budget.logEntryWarnKB']?.type === 'int', JSON.stringify(defs.params?.['budget.logEntryWarnKB']));
  }

  // ② 未超阈值无警告；四入口超阈值均只警告不拒写（exit 0，正文落盘）
  {
    const s = setup();
    const short = kom(['log', '短摘要不告警'], s);
    assert('249 短日志退出 0 无警告', short.code === 0 && !short.out.includes('单条日志'), short.out + short.err);
    const big = `BIG_${'超长正文'.repeat(300)}`;
    const cases = [
      ['默认', [], '## 完成', 'BIG_LOG_DONE'],
      ['--note', ['--note'], '## 结论 / 踩坑', 'BIG_LOG_NOTE'],
      ['--open', ['--open'], '## 未竟（同步到 open-loops）', 'BIG_LOG_OPEN'],
      ['--focus', ['--focus', '超长日志后的焦点'], '## 完成', 'BIG_LOG_FOCUS'],
    ];
    for (const [label, extra, heading, token] of cases) {
      const r = kom(['log', `${big}${token}`, ...extra], s);
      assert(`249 ${label} 超长日志退出 0`, r.code === 0, r.out + r.err);
      assertIncludes(`249 ${label} 有拆分警告`, r.out, 'budget.logEntryWarnKB');
      assertIncludes(`249 ${label} 警告含拆分建议`, r.out, '拆分');
      const md = read(logPath(s)) || '';
      assertIncludes(`249 ${label} 正文照常落盘`, md, token);
      const idx = md.indexOf(heading);
      assert(`249 ${label} 落到对应分区`, idx >= 0, md.slice(0, 300));
    }
    assert('249 --focus 路径焦点正常刷新', (read(loopsPath(s)) || '').includes('超长日志后的焦点'), '');
  }

  // ③ 配置覆盖阈值生效（证明未写死字面量）
  {
    const s = setup();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.logEntryWarnKB': 4 }));
    const mid = `MID_${'中等正文'.repeat(300)}`;
    const r = kom(['log', mid], s);
    assert('249 调高阈值后 3.6KB 不告警', r.code === 0 && !r.out.includes('budget.logEntryWarnKB'), r.out + r.err);
    assertIncludes('249 调高阈值日志仍落盘', read(logPath(s)) || '', 'MID_');
  }
}

function G250() {
  group('无 SessionEnd 宿主收尾兜底可见性');

  // ① 无此类宿主：零输出；有 Trae/Trae CN：doctor --hooks 点名 + 手动 capture 指路
  {
    const s = setup();
    const base = kom(['doctor', '--hooks'], s);
    assert('250 doctor --hooks 基线成功', base.code === 0, base.out + base.err);
    assert('250 无无 SessionEnd 宿主时零点名', !base.out.includes('无 SessionEnd 宿主'), base.out);

    fs.mkdirSync(path.join(s.tools, '.trae'), { recursive: true });
    fs.mkdirSync(path.join(s.tools, '.trae-cn'), { recursive: true });
    const r = kom(['doctor', '--hooks'], s);
    assert('250 doctor --hooks 成功退出 0', r.code === 0, r.out + r.err);
    const line = r.out.split(/\r?\n/).find(l => l.includes('无 SessionEnd 宿主')) || '';
    assert('250 点名无 SessionEnd 宿主', line.includes('Trae') && line.includes('Trae CN'), r.out);
    assert('250 给出手动 kom capture 指路', line.includes('kom capture'), line);
    assert('250 提示散场取证不可用', line.includes('散场取证不可用'), line);
  }

  // ② kom hook status 既有逐宿主与汇总行零回归
  {
    const s = setup();
    fs.mkdirSync(path.join(s.tools, '.trae-cn'), { recursive: true });
    const inst = kom(['hook', 'install', '--target=trae-cn'], s);
    assert('250 沙箱安装 trae-cn hook 成功', inst.code === 0, inst.out + inst.err);
    const hs = kom(['hook', 'status', '--target=trae-cn'], s);
    assert('250 hook status 成功', hs.code === 0, hs.out + hs.err);
    assertIncludes('250 hook status 保留 SessionEnd 不适用提示', hs.out, 'SessionEnd 不适用');
    assertIncludes('250 hook status 保留汇总行', hs.out, '钩子状态汇总：发现 1 个宿主');
    const d = kom(['doctor', '--hooks'], s);
    assert('250 安装后 doctor --hooks 仍点名', d.code === 0 && d.out.includes('无 SessionEnd 宿主：Trae CN'), d.out + d.err);
  }

  // ③ 文档结论已落：无钩子/无 SessionEnd 不会产生 pending 证据，需手动 kom capture
  {
    const dir = process.env.KOM_DIR_FOR_TEST || path.resolve('.');
    const hs = read(path.join(dir, 'references', 'host-support.md')) || '';
    assert('250 宿主文档写清无 SessionEnd 与手动 capture', hs.includes('SessionEnd') && hs.includes('kom capture'), '');
    assert('250 宿主文档写清 pending 证据来源', /pending|unclosed|待补证据/.test(hs), '');
  }
}

export const groups = [
  { n: 248, fn: G248 },
  { n: 249, fn: G249 },
  { n: 250, fn: G250 },
];
