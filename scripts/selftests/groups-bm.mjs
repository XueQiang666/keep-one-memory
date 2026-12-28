// groups-bm.mjs — 组 248/249/250（kom-optimization 卡 03 / 04 / 06）
// 248：开场只读治理提示（超线才出现、优先级前 2、≤120B）+ 待反思进入默认可见层
// 249：单条日志超长写入警告（配置项 budget.logEntryWarnKB，只警告不拒写）
// 250：无 SessionEnd 宿主在 doctor --hooks 可见性提示
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, MEM, TODAY, assert, assertIncludes, group, kom, read, readCommandReference, sandbox, write } from '../selftest-harness.mjs';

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

  // ③ 日志总量超限且存在可合并日报（>30 天）独立触发日志项
  {
    const s = setup();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.logTotalKB': 16 }));
    const body = '日志体积内容'.repeat(400);
    write(logPath(s, DAYS_AGO(40)), `# ${DAYS_AGO(40)}\n\n## 完成\n\n- ${body}\n`);
    write(logPath(s, DAYS_AGO(41)), `# ${DAYS_AGO(41)}\n\n## 完成\n\n- ${body}\n- ${body}\n`);
    const rec = kom(['recall'], s);
    assert('248 日志总量超限且有可合并日报出现治理行', rec.code === 0 && govLine(rec.out).includes('日志超限'), rec.out + rec.err);
  }

  // ③b 治理提示对齐 tidy 实际可搬条件：近期日志超总量、或超单日但只有结论分区，均不误报
  {
    const s = setup();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.logTotalKB': 16 }));
    const body = '日志体积内容'.repeat(400);
    write(logPath(s, DAYS_AGO(1)), `# ${DAYS_AGO(1)}\n\n## 完成\n\n- ${body}\n`);
    write(logPath(s, DAYS_AGO(2)), `# ${DAYS_AGO(2)}\n\n## 完成\n\n- ${body}\n- ${body}\n`);
    const recent = kom(['recall'], s);
    assert('248 近期日志超总量不误报治理行', recent.code === 0 && !govLine(recent.out), recent.out + recent.err);
    const tidyRecent = kom(['tidy', '--dry-run'], s);
    assert('248 近期日志超总量 tidy 预演无日志动作', tidyRecent.code === 0 && !tidyRecent.out.includes('日志月度合并'), tidyRecent.out + tidyRecent.err);

    const s2 = setup();
    write(path.join(MEM(s2), 'config.json'), JSON.stringify({ 'budget.logDailyCapKB': 1 }));
    write(logPath(s2), `# ${TODAY}\n\n## 结论 / 踩坑\n\n${Array.from({ length: 5 }, (_, i) => `- 结论 ${i} ${body}`).join('\n')}\n`);
    const concl = kom(['recall'], s2);
    assert('248 单日仅结论分区超限不误报治理行', concl.code === 0 && !govLine(concl.out), concl.out + concl.err);
    const tidyConcl = kom(['tidy', '--dry-run'], s2);
    assert('248 单日仅结论分区超限 tidy 预演无裁剪', tidyConcl.code === 0 && !tidyConcl.out.includes('日志单日超限'), tidyConcl.out + tidyConcl.err);

    write(logPath(s2), `# ${TODAY}\n\n## 完成\n\n${Array.from({ length: 5 }, (_, i) => `- 完成 ${i} ${body}`).join('\n')}\n`);
    const done = kom(['recall'], s2);
    assert('248 单日完成分区有可搬条目时出现治理行', done.code === 0 && govLine(done.out).includes('日志超限'), done.out + done.err);
  }

  // ④ reflectReminder 命中：默认短提示（带 kom reflect），完整正文只在 --verbose 展开，不自动 apply
  {
    const s = setup();
    for (let i = 1; i <= 4; i++) {
      write(logPath(s, DAYS_AGO(i)), `# ${DAYS_AGO(i)}\n\n## 完成\n\n- 第 ${i} 篇做了一件事\n\n## 结论 / 踩坑\n\n- 第 ${i} 篇结论\n`);
    }
    const before = sharedSnapshot(s);
    const rec = kom(['recall'], s);
    assert('248 待反思 recall 成功', rec.code === 0, rec.out + rec.err);
    assert('248 待反思不混入治理行', !govLine(rec.out), rec.out);
    const rline = rec.out.split(/\r?\n/).find(l => l.startsWith('# 待反思：')) || '';
    assert('248 默认可见待反思短提示', rline === '# 待反思：有信号或到期 · kom reflect', rec.out);
    assert('248 默认待反思短提示 ≤120B', Buffer.byteLength(rline, 'utf8') <= 120, `${Buffer.byteLength(rline, 'utf8')} ${rline}`);
    assert('248 默认待反思不展开完整正文', !rec.out.includes('还没跑过 kom reflect'), rec.out);
    assert('248 待反思不自动写共享记忆', sharedSnapshot(s) === before, '');
    const boot = kom(['boot', '--format=plain'], s);
    assert('248 boot 默认可见待反思短提示', boot.code === 0 && boot.out.split(/\r?\n/).some(l => l === '# 待反思：有信号或到期 · kom reflect'), boot.out + boot.err);
    assert('248 boot 前后共享记忆逐字节不变', sharedSnapshot(s) === before, '');
    const verb = kom(['recall', '--verbose'], s);
    assert('248 verbose 展开完整待反思且不重复', verb.code === 0
      && (verb.out.match(/^# 待反思：/gm) || []).length === 1
      && verb.out.includes('还没跑过 kom reflect'), verb.out);
  }

  // ⑤ 预算超线 + 待反思并存：治理行不含待反思，两行合计增量 ≤120B
  {
    const s = setup();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({
      'budget.loopsKB': 1, 'budget.decisionsWarnKB': 1,
    }));
    const filler = '超线内容'.repeat(120);
    write(loopsPath(s), `# 未竟事项\n\n## 当前焦点\n\n- [ ] 焦点 ${filler}\n\n## 下一步\n\n## 悬而未决\n\n## 备注 / 现场状态\n`);
    write(decisionsPath(s), `# 决策记录\n\n### 2026-01-01 · 活决策\n- 决定：${filler}\n`);
    for (let i = 1; i <= 4; i++) {
      write(logPath(s, DAYS_AGO(i)), `# ${DAYS_AGO(i)}\n\n## 完成\n\n- 第 ${i} 篇做了一件事\n\n## 结论 / 踩坑\n\n- 第 ${i} 篇结论\n`);
    }
    const rec = kom(['recall'], s);
    const line = govLine(rec.out);
    const rline = rec.out.split(/\r?\n/).find(l => l.startsWith('# 待反思：')) || '';
    assert('248 并存时治理行仍为预算前 2 项', line === '# 治理：接力棒超预算、决策库超预警 → kom tidy --dry-run', rec.out);
    assert('248 并存时治理行不含待反思', !line.includes('待反思'), line);
    assert('248 并存时待反思为独立短行', rline === '# 待反思：有信号或到期 · kom reflect', rec.out);
    const total = Buffer.byteLength(line, 'utf8') + Buffer.byteLength(rline, 'utf8');
    assert('248 治理行 + 待反思短行合计 ≤120B', total <= 120, `${total} ${line} | ${rline}`);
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

function G251() {
  group('首次走查与入口/度量文档');

  const dir = process.env.KOM_DIR_FOR_TEST || path.resolve('.');
  const readDoc = (rel) => read(path.join(dir, rel)) || '';

  // ① 首次走查：存在、覆盖全流程、沙箱按序可跑通、相对链接有效
  {
    const qs = readDoc('references/quickstart.md');
    assert('251 quickstart 存在且非空', qs.length > 1200, `${qs.length}B`);
    for (const kw of ['init --global', 'kom.mjs init', 'recall', 'pref ', 'log ', '--focus', 'search']) {
      assert(`251 quickstart 覆盖步骤：${kw}`, qs.includes(kw), kw);
    }
    const dead = [];
    for (const m of qs.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      const target = m[1].split('#')[0];
      if (!target || /^https?:/.test(target)) continue;
      if (!fs.existsSync(path.resolve(path.dirname(path.join(dir, 'references', 'quickstart.md')), target))) dead.push(target);
    }
    assert('251 quickstart 相对链接无死链', dead.length === 0, dead.join('、'));

    const s = setup();
    const g = kom(['init', '--global'], s);
    assert('251 走查 init --global 可跑', g.code === 0, g.out + g.err);
    const p = kom(['init'], s);
    assert('251 走查项目 init 可跑', p.code === 0, p.out + p.err);
    const rec = kom(['recall'], s);
    assert('251 走查 recall 可跑', rec.code === 0 && rec.out.includes('PROJECT') && rec.out.includes('MEMVER'), rec.out + rec.err);
    const q = kom(['pref', '首次走查偏好：提交信息用中文', '--sec', '沟通与协作', '--src', '首次走查'], s);
    const id = q.out.match(/待审队列：([a-f0-9]{12})/)?.[1];
    assert('251 走查 pref 入队返回编号', q.code === 0 && !!id, q.out + q.err);
    const ap = kom(['pref', '--approve', id, '--confirm', '同意这条偏好，写进去'], s);
    assert('251 走查 pref 批准可跑', ap.code === 0, ap.out + ap.err);
    assert('251 走查批准后偏好落盘', (read(path.join(s.home, 'profile.md')) || '').includes('首次走查偏好'), '');
    const lr = kom(['log', '完成首次走查：确认开场恢复与偏好落盘可用', '--focus', '下一步：在真实项目记录第一条决策', '--note'], s);
    assert('251 走查 log --focus 可跑', lr.code === 0 && lr.out.includes('已刷新 open-loops 当前焦点'), lr.out + lr.err);
    assert('251 走查 log 落盘', (read(logPath(s)) || '').includes('完成首次走查'), '');
    assert('251 走查焦点落盘', (read(loopsPath(s)) || '').includes('记录第一条决策'), '');
    const sr = kom(['search', '首次走查'], s);
    assert('251 走查 search 可检索到', sr.code === 0 && sr.out.includes('完成首次走查') && /id：/.test(sr.out), sr.out + sr.err);
  }

  // ② SKILL 入口重排：≤8KB、进阶压成指针、正文可在 references 查到、中英对齐
  {
    const zh = readDoc('SKILL.md');
    const en = readDoc('SKILL.en.md');
    assert('251 SKILL 中英均 ≤8KB', Buffer.byteLength(zh) <= 8 * 1024 && Buffer.byteLength(en) <= 8 * 1024, `${Buffer.byteLength(zh)}/${Buffer.byteLength(en)}`);
    for (const [label, text, adv] of [['SKILL.md', zh, '## 进阶（按需）'], ['SKILL.en.md', en, '## Advanced (on demand)']]) {
      assertIncludes(`251 ${label} 含首次走查链接`, text, 'references/quickstart.md');
      assertIncludes(`251 ${label} 含进阶指针节`, text, adv);
      for (const ref of ['references/memory-architecture.md', 'references/batch-mode.md', 'references/command-reference.md', 'references/harvest.md']) {
        assertIncludes(`251 ${label} 进阶指针指向 ${ref}`, text, ref);
      }
      for (const old of ['## 双通道：指令走', '## 批次模式', '## 参数（config）', '## 现成知识采集（harvest）']) {
        assert(`251 ${label} 已移除进阶独立章节 ${old}`, !text.includes(old), old);
      }
    }
    assert('251 SKILL.en 移除进阶独立章节', !/^## (?:Two channels|Two memory layers|Batch mode|Parameters|Harvesting existing knowledge)/m.test(en), '');
    const h2 = (t) => (t.match(/^## /gm) || []).length;
    assert('251 SKILL 中英二级标题数量一致', h2(zh) === h2(en), `${h2(zh)} vs ${h2(en)}`);

    assertIncludes('251 memory-architecture 承接双通道正文', readDoc('references/memory-architecture.md'), '通道分工');
    assertIncludes('251 batch-mode 承接批次正文', readDoc('references/batch-mode.md'), '批次模式');
    assertIncludes('251 command-reference 承接参数正文', readCommandReference(), '## 参数（config）');
    assertIncludes('251 harvest 承接采集正文', readDoc('references/harvest.md'), '采什么');
  }

  // ③ README 首屏重排：为什么 → 最小默认路径 → 首次走查 → 按需文档；命令速查保留；中英同步
  {
    for (const [label, file, markers] of [
      ['README.md', 'README.md', ['## 为什么用它', '## 快速开始', '### 三步启用', '### 首次走查', '### 按需文档', '## 目录', '## 命令速查']],
      ['README.en.md', 'README.en.md', ['## Why use it', '## Quick start', '### Three steps to start', '### First walkthrough', '### On-demand docs', '## Contents', '## Command quick reference']],
    ]) {
      const t = readDoc(file);
      for (const m of markers) assertIncludes(`251 ${label} 含章节 ${m}`, t, m);
      const order = markers.slice(0, 5).map(m => t.indexOf(m));
      assert(`251 ${label} 首屏顺序 为什么→快速开始→三步→走查→按需文档`, order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), JSON.stringify(order));
      assert(`251 ${label} 首次走查链接存在`, t.includes('references/quickstart.md'), '');
      assertIncludes(`251 ${label} 保留命令速查/指针`, t, 'references/command-reference.md');
    }
    assertIncludes('251 README.md 文档清单含 quickstart', readDoc('README.md'), '- [references/quickstart.md]');
    assertIncludes('251 README.en.md 文档清单含 quickstart', readDoc('README.en.md'), '- [references/quickstart.md]');
  }

  // ④ 卡 09：外部可复现验证文档（中英 README + docs/quality）
  {
    const q = readDoc('docs/quality/README.md');
    for (const kw of ['外部可复现验证', 'bench-convert.mjs', 'bench --from', '不随安装包', '种子集', '不单独构成向量立项依据']) {
      assertIncludes(`251 quality 文档含：${kw}`, q, kw);
    }
    for (const [label, file, kws] of [
      ['README.md', 'README.md', ['## 外部可复现验证', 'bench-convert.mjs', 'bench --from', '种子集', '不单独构成向量立项依据']],
      ['README.en.md', 'README.en.md', ['## External reproducibility', 'bench-convert.mjs', 'bench --from', 'seed set', 'not by itself a reason to unfreeze vectors']],
    ]) {
      const t = readDoc(file);
      for (const kw of kws) assertIncludes(`251 ${label} 含：${kw}`, t, kw);
      assertIncludes(`251 ${label} 指向 quality 文档`, t, 'docs/quality/README.md');
    }
  }
}

export const groups = [
  { n: 248, fn: G248 },
  { n: 249, fn: G249 },
  { n: 250, fn: G250 },
  { n: 251, fn: G251 },
];
