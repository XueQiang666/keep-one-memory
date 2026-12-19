// groups-bk.mjs — 复查小瑕疵批（2026-12-19，卡 25–32）
// 组 243：单日日志超限先收「换防」（卡 25）；转存计数按条不按行（卡 30）。
// 组 244：tidy.days=0 时 --keep-old 刚留的快照不当场转存（卡 26）；围栏旧焦点不留「- [ ]」残标（卡 27）；
//         旧模板日志首次换防不再报「标题可能被手工改动过」（卡 28）。
// 组 245：status 摘要标签不重复（卡 29）；预算保护名单补全（卡 31）；跨工作区在场默认可见（卡 32）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import {
  KOM_DIR_FOR_TEST, DAYS_AGO, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write,
} from '../selftest-harness.mjs';

function setup(opts = { git: true }) {
  const s = sandbox(opts);
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}
const libUrl = (name) => pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', name)).href;
// 在沙箱环境里直接调库函数（环境变量指向沙箱，不碰真实的全局层）
function inSandbox(s, code) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  try { return { json: JSON.parse(r.stdout), err: r.stderr }; } catch { return { json: null, err: `${r.stdout || ''}${r.stderr || ''}` }; }
}
const batonFile = (s) => path.join(MEM(s), 'open-loops.md');
const todayLog = (s) => path.join(MEM(s), 'log', `${TODAY}.md`);
const logArchive = (s) => path.join(MEM(s), 'log', 'archive', `${TODAY}.md`);
const loopsArchive = (s) => path.join(MEM(s), 'open-loops-archive.md');
const CAP = 16 * 1024; // budget.logDailyCapKB 默认值

// 分区（到下一个 ## 为止）里的原始行；items 只数顶格列表条目
function sectionLines(text, heading) {
  const lines = String(text || '').split(/\r?\n/);
  const start = lines.findIndex(l => l.trim() === heading);
  if (start === -1) return [];
  const out = [];
  for (let i = start + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) out.push(lines[i]);
  return out;
}
const items = (text, heading) => sectionLines(text, heading).filter(l => /^-\s/.test(l)).length;
const bytes = (text) => Buffer.byteLength(String(text || ''), 'utf8');

// 一天换很多次焦点：换防区被机械写入撑大，完成分区只有几条人写的摘要
function logWithHandover(handoverCount, doneLines) {
  const handover = Array.from({ length: handoverCount }, (_, i) =>
    `- 10:${String(i % 60).padStart(2, '0')} （被新焦点取代）换防第 ${i + 1} 次：${'旧焦点说明'.repeat(12)}`);
  return `# ${TODAY} 工作日志\n\n## 完成\n\n${doneLines.join('\n\n')}\n\n## 换防\n\n${handover.join('\n\n')}\n\n## 结论 / 踩坑\n\n- 11:00 结论一条\n`;
}

function G243() {
  group('单日日志超限先收换防 + 转存计数按条');

  // ① 换防单独撑大日志：只收换防，完成分区一条不动
  {
    const s = setup();
    const done = ['写完甲', '写完乙', '写完丙', '写完丁'].map((t, i) => `- 09:0${i} ${t}`);
    write(todayLog(s), logWithHandover(80, done));
    assert('243 前置：换防撑大日志超过单日上限', bytes(read(todayLog(s))) > CAP, String(bytes(read(todayLog(s)))));
    const r = kom(['tidy'], s);
    assert('243 tidy 退出 0', r.code === 0, r.out + r.err);
    const after = read(todayLog(s)) || '';
    const moved = Number((r.out.match(/「换防」早期 (\d+) 条/) || [])[1]);
    assert('243 回显点名换防分区且条数对得上', moved === 80 - items(after, '## 换防'), r.out);
    assert('243 换防够收时不动完成分区', !r.out.includes('「完成」') && items(after, '## 完成') === done.length, r.out);
    assert('243 瘦身后回到单日上限内', bytes(after) <= CAP, String(bytes(after)));
    assert('243 换防区保底条数', items(after, '## 换防') >= 3, String(items(after, '## 换防')));
    assert('243 结论分区不动', after.includes('- 11:00 结论一条'), after);
    const arc = read(logArchive(s)) || '';
    assertIncludes('243 最早的换防条目进归档', arc, '换防第 1 次');
    assert('243 最近的换防条目留在主日志', after.includes('换防第 80 次') && !arc.includes('换防第 80 次'), after);
    assertIncludes('243 归档头说明来源分区', arc, '换防 / 完成分区早期条目');
    assertIncludes('243 归档块头按条记', arc, `kom tidy 转出（${moved} 条：「换防」${moved}）`);
    const r2 = kom(['tidy'], s);
    assert('243 再跑一次无可收', !r2.out.includes('日志单日超限'), r2.out);
  }

  // ② 换防收到保底后仍超限：接着按原口径收完成分区
  {
    const s = setup();
    const handover = Array.from({ length: 4 }, (_, i) => `- 10:0${i} （被新焦点取代）换防 ${i + 1}：${'说明'.repeat(40)}`);
    const done = Array.from({ length: 80 }, (_, i) => `- 09:00 完成第 ${i + 1} 件：${'做了什么'.repeat(15)}`);
    write(todayLog(s), `# ${TODAY} 工作日志\n\n## 完成\n\n${done.join('\n\n')}\n\n## 换防\n\n${handover.join('\n\n')}\n\n## 结论 / 踩坑\n\n- 11:00 结论一条\n`);
    assert('243 前置：两区合计超过单日上限', bytes(read(todayLog(s))) > CAP, String(bytes(read(todayLog(s)))));
    const r = kom(['tidy'], s);
    const after = read(todayLog(s)) || '';
    assertIncludes('243 两区都收时并报', r.out, '「换防」早期 1 条 · 「完成」早期 ');
    const doneMoved = Number((r.out.match(/「完成」早期 (\d+) 条/) || [])[1]);
    assert('243 换防收到保底即停', items(after, '## 换防') === 3, String(items(after, '## 换防')));
    assert('243 完成分区条数对得上', doneMoved === 80 - items(after, '## 完成'), r.out);
    assert('243 瘦身后回到单日上限内', bytes(after) <= CAP, String(bytes(after)));
  }

  // ③ 两区都只剩保底条数：不搬、不报，文件原样
  {
    const s = setup();
    const big = (head, n) => Array.from({ length: 3 }, (_, i) => `- ${head} ${i + 1}：${'很长的一条'.repeat(n)}`);
    const text = `# ${TODAY} 工作日志\n\n## 完成\n\n${big('完成', 330).join('\n\n')}\n\n## 换防\n\n${big('换防', 330).join('\n\n')}\n\n## 结论 / 踩坑\n\n- 11:00 结论一条\n`;
    write(todayLog(s), text);
    assert('243 前置：两区都超大', bytes(text) > CAP, String(bytes(text)));
    const r = kom(['tidy'], s);
    assert('243 都到保底时不搬也不报', !r.out.includes('日志单日超限') && read(todayLog(s)) === text, r.out);
  }

  // ④ 预演不改盘
  {
    const s = setup();
    const text = logWithHandover(80, ['- 09:00 写完甲']);
    write(todayLog(s), text);
    const r = kom(['tidy', '--dry-run'], s);
    assertIncludes('243 预演回显换防条数', r.out, '日志单日超限（预演）');
    assert('243 预演不改盘、不建归档', read(todayLog(s)) === text && read(logArchive(s)) === null, r.out);
  }

  // ⑤ 接力棒转存：条数不含缩进子行（回显与归档块头同尺）
  {
    const s = setup();
    write(batonFile(s), [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '',
      `- （接自焦点 ${DAYS_AGO(5)}）旧快照甲`, '  - 甲的子行',
      `- （接自焦点 ${DAYS_AGO(9)}）旧快照乙`, '  - 乙的子行',
      '- [x] 已完成勾行', '',
      `- （接自焦点 ${TODAY}）今天的快照保留`, '',
    ].join('\n'));
    const r = kom(['tidy'], s);
    assertIncludes('243 显式 tidy 条数不含缩进子行', r.out, '接力棒瘦身：转出 3 条（完成态 1 · 焦点快照 2 · 现场 0）');
    const arc = read(loopsArchive(s)) || '';
    assertIncludes('243 归档块头与回显同尺', arc, 'tidy（转出 3 条：完成态 1 · 焦点快照 2 · 现场 0）');
    assert('243 子行原文仍随父进归档', arc.includes('甲的子行') && arc.includes('乙的子行'), arc);
  }

  // ⑥ 写入时转存：同一把尺
  {
    const s = setup();
    write(batonFile(s), `# 未竟事项\n\n## 当前焦点\n\n- [ ] 旧焦点\n\n## 下一步\n\n- （接自焦点 ${DAYS_AGO(9)}）过期快照\n  - 它的子行\n- [ ] 留下的待办\n`);
    const r = kom(['focus', '新焦点'], s);
    assertIncludes('243 写入时转存条数不含子行', r.out, '写入时转存：转出 1 条（完成态 0 · 焦点快照 1）');
    assertIncludes('243 写入时转存归档块头', read(loopsArchive(s)) || '', '写入时转存（转出 1 条：完成态 0 · 焦点快照 1）');
  }
}

function G244() {
  group('tidy.days=0 留住刚写的快照 / 围栏旧焦点 / 旧模板日志');

  // ① tidy.days=0：--keep-old 刚挪进「下一步」的快照不在同一次写入里转走
  {
    const s = setup();
    kom(['config', 'set', 'tidy.days', '0', '--basis', '组244：验证写入时转存不动刚留下的快照'], s);
    kom(['focus', '旧焦点甲'], s);
    const r = kom(['focus', '新焦点乙', '--keep-old'], s);
    assert('244 --keep-old 退出 0', r.code === 0, r.out + r.err);
    assertIncludes('244 回显旧焦点挪进下一步', r.out, '旧焦点已挪进「下一步」：旧焦点甲');
    assert('244 两条回显不再矛盾：刚留的快照没被当场转存', !r.out.includes('写入时转存：转出'), r.out);
    assertIncludes('244 说明 tidy.days=0 下的去向', r.out, 'tidy.days=0');
    assertIncludes('244 快照留在下一步', read(batonFile(s)) || '', `- （接自焦点 ${TODAY}）旧焦点甲`);
    assert('244 没有建归档', read(loopsArchive(s)) === null, String(read(loopsArchive(s))));
    // 下一次换焦点：按 tidy.days=0 的口径转出，两条回显仍然对得上
    const r2 = kom(['focus', '新焦点丙'], s);
    assertIncludes('244 下次换焦点时转出', r2.out, '写入时转存：转出 1 条（完成态 0 · 焦点快照 1）');
    assert('244 转出后下一步不再有快照', !(read(batonFile(s)) || '').includes('旧焦点甲'), read(batonFile(s)));
    assertIncludes('244 归档收到快照', read(loopsArchive(s)) || '', '旧焦点甲');
  }

  // ② 默认 tidy.days：不弹 tidy.days=0 的说明
  {
    const s = setup();
    kom(['focus', '旧焦点甲'], s);
    const r = kom(['focus', '新焦点乙', '--keep-old'], s);
    assertIncludes('244 默认口径下快照照常留下', read(batonFile(s)) || '', `- （接自焦点 ${TODAY}）旧焦点甲`);
    assert('244 默认口径不弹 tidy.days=0 说明', !r.out.includes('tidy.days=0') && !r.out.includes('写入时转存'), r.out);
  }

  // ③ 围栏旧焦点默认换防：落盘与回显都不带「- [ ]」残标，围栏整体挂在条目下
  {
    const s = setup();
    write(batonFile(s), [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '',
      '- [ ] 旧焦点带围栏（2026-12-18）',
      '```bash',
      'if (x) {',
      '    kom status',
      '}',
      '```',
      '',
      '## 下一步', '',
      '- [ ] 别的事项', '',
    ].join('\n'));
    const r = kom(['focus', '新焦点'], s);
    assert('244 focus 退出 0', r.code === 0, r.out + r.err);
    const log = read(todayLog(s)) || '';
    const block = sectionLines(log, '## 换防').filter(l => l.trim());
    assert('244 换防条目首行是正文，不带列表标记',
      /^- \d\d:\d\d （被新焦点取代）旧焦点带围栏$/.test(block[0] || ''), block.join('\n'));
    assert('244 日志里没有「- [ ]」残标', !log.includes('- [ ]'), log);
    assert('244 围栏随条目落盘并整体平移两格（相对缩进不变）',
      block[1] === '  ```bash' && block[2] === '  if (x) {' && block[3] === '      kom status' && block[4] === '  }' && block[5] === '  ```',
      JSON.stringify(block));
    assertIncludes('244 回显只带首行并说明随附行数', r.out, '旧焦点已转入今日 log「换防」：旧焦点带围栏（另 5 行随附）');
    assert('244 回显不含围栏正文、不带残标', !r.out.includes('kom status') && !r.out.includes('- [ ] 旧焦点'), r.out);
  }

  // ④ 围栏旧焦点 + --keep-old：快照是一条带子行的整块，tidy 整体转走、不留孤儿围栏
  {
    const s = setup();
    write(batonFile(s), [
      '# 未竟事项', '',
      '## 当前焦点', '',
      '- [ ] 旧焦点带围栏（2026-12-18）',
      '```bash',
      'kom status',
      '```',
      '',
      '## 下一步', '',
      '- [ ] 别的事项', '',
    ].join('\n'));
    const r = kom(['focus', '新焦点', '--keep-old'], s);
    const block = sectionLines(read(batonFile(s)) || '', '## 下一步').filter(l => l.trim());
    assert('244 快照带前缀且首行不带残标',
      block[0] === `- （接自焦点 ${TODAY}）旧焦点带围栏`, JSON.stringify(block));
    assert('244 快照的围栏是它的子行', block[1] === '  ```bash' && block[2] === '  kom status' && block[3] === '  ```', JSON.stringify(block));
    assertIncludes('244 回显只带首行', r.out, '旧焦点已挪进「下一步」：旧焦点带围栏（另 3 行随附）');
    const t = kom(['tidy', '--days', '0'], s);
    assert('244 tidy 退出 0', t.code === 0, t.out + t.err);
    const after = read(batonFile(s)) || '';
    assert('244 整块转走：棒上没有孤儿围栏', !after.includes('旧焦点带围栏') && !after.includes('```'), after);
    assert('244 其他待办不动', after.includes('别的事项'), after);
    const arc = read(loopsArchive(s)) || '';
    assert('244 围栏原文随快照进归档', arc.includes('旧焦点带围栏') && arc.includes('kom status'), arc);
  }

  // ⑤ 完成态 + 围栏：进「完成」而不是「换防」
  {
    const s = setup();
    write(batonFile(s), [
      '# 未竟事项', '',
      '## 当前焦点', '',
      '- [x] 旧焦点已完成（2026-12-18）',
      '```',
      '收尾命令',
      '```',
      '',
      '## 下一步', '',
      '- [ ] 别的事项', '',
    ].join('\n'));
    const r = kom(['focus', '新焦点'], s);
    const log = read(todayLog(s)) || '';
    assert('244 完成态围栏旧焦点进完成区', r.code === 0
      && sectionLines(log, '## 完成').some(l => /^- \d\d:\d\d （接自焦点·已完成）旧焦点已完成$/.test(l)), log);
    assert('244 完成态不进换防区', !sectionLines(log, '## 换防').some(l => l.includes('旧焦点已完成')), log);
  }

  // ⑥ 旧模板日志（没有换防分区）：升级后首次换防按版本差异说明，不再说成手工改动
  {
    const s = setup();
    write(batonFile(s), '# 未竟事项\n\n## 当前焦点\n\n- [ ] 旧焦点\n\n## 下一步\n\n- [ ] 别的事项\n');
    write(todayLog(s), `# ${TODAY} 工作日志\n\n## 完成\n\n- 09:00 升级前写下的一条\n\n## 结论 / 踩坑\n\n- 09:30 结论\n\n## 未竟（同步到 open-loops）\n\n- 进行中\n`);
    const r = kom(['focus', '新焦点'], s);
    assert('244 旧模板日志换焦点退出 0', r.code === 0, r.out + r.err);
    assertIncludes('244 旧模板日志按升级说明补回换防', r.out, '日志是旧模板（没有「换防」分区），已按现行骨架补回');
    assert('244 不再误导成手工改动', !r.out.includes('标题可能被手工改动过'), r.out);
    const log = read(todayLog(s)) || '';
    assert('244 换防补在完成之后、结论之前',
      log.indexOf('## 换防') > log.indexOf('## 完成') && log.indexOf('## 换防') < log.indexOf('## 结论 / 踩坑'), log);
    assertIncludes('244 旧焦点照常进换防', log, '（被新焦点取代）旧焦点');
  }

  // ⑦ 骨架别的分区也缺：仍按手工改动提示（自愈文案只在「只缺换防」时改口）
  {
    const s = setup();
    write(batonFile(s), '# 未竟事项\n\n## 当前焦点\n\n- [ ] 旧焦点\n\n## 下一步\n\n- [ ] 别的事项\n');
    write(todayLog(s), `# ${TODAY} 工作日志\n\n## 完成\n\n- 09:00 一条\n\n## 结论\n\n- 09:30 标题被改过\n`);
    const r = kom(['focus', '新焦点'], s);
    assertIncludes('244 骨架不完整时仍提示手工改动', r.out, '日志缺分区 ## 换防，已补回');
    assertIncludes('244 骨架不完整时带手工改动说明', r.out, '标题可能被手工改动过');
  }

  // ⑧ 新模板日志缺「完成」：与换防无关，照旧提示
  {
    const s = setup();
    write(todayLog(s), `# ${TODAY} 工作日志\n\n## 换防\n\n## 结论 / 踩坑\n\n- a\n\n## 未竟（同步到 open-loops）\n\n- b\n`);
    const r = kom(['log', '补一条完成'], s);
    assert('244 完成分区缺失照旧提示', r.code === 0 && (r.out + r.err).includes('日志缺分区 ## 完成，已补回')
      && (r.out + r.err).includes('标题可能被手工改动过'), r.out + r.err);
  }
}

function G245() {
  group('status 标签去重 / 预算保护名单 / 跨工作区在场');

  // ① 缺省摘要：标签不重复；接力棒缺失时同样
  {
    const s = setup();
    const st = kom(['status'], s);
    assert('245 摘要行标签不重复',
      /接力棒 [\d.]+KB · 「下一步」\d+ 条（真待办 \d+ \/ 历史快照 \d+）/.test(st.out) && !st.out.includes('（下一步：'), st.out);
    fs.rmSync(batonFile(s));
    const st2 = kom(['status'], s);
    assertIncludes('245 接力棒缺失时同样不重复', st2.out, '接力棒：缺失（真待办 0 / 历史快照 0）');
    assert('245 缺失行不带重复标签', !st2.out.includes('下一步：真待办'), st2.out);
  }

  // ② 预算压不进去时：命令声明行、折叠计数行、待审偏好行都不删；未受保护的提醒行照删
  {
    const s = setup();
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 1 }));
    const kept = [
      '# kom recall — 开场清单', '# kom 命令：node "/x/kom.mjs"', '# global_home: /h',
      '# 观测/教学类 3 行已折叠（--verbose 展开）', '! 待审全局偏好 1 条：甲',
    ];
    // 必读行（GLOBAL 开头）不可删，用它把载荷顶过 1KB 预算：只有提醒行是压缩对象
    const filler = Array.from({ length: 30 }, (_, i) => `GLOBAL 条目 ${i}：${'路径'.repeat(30)}`);
    const raw = [...kept.slice(0, 3), ...filler, kept[3], kept[4], '# 普通提醒行（未受保护，可删）', 'INJECT  x']
      .join('\n');
    const res = inSandbox(s, `
      const { findProject } = await import(${JSON.stringify(libUrl('project.mjs'))});
      const { fitInjectionBudget } = await import(${JSON.stringify(libUrl('injection.mjs'))});
      const r = fitInjectionBudget(${JSON.stringify(raw)}, findProject(process.cwd()));
      process.stdout.write(JSON.stringify({ text: r.text, over: r.report.over }));`);
    assert('245 夹具：压缩器在沙箱内跑通', res.json !== null, res.err);
    assert('245 夹具：预算确实压不进去', res.json && res.json.over === true, JSON.stringify(res.json));
    assert('245 未受保护的提醒行照删', res.json && !res.json.text.includes('普通提醒行'), JSON.stringify(res.json));
    for (const line of kept) {
      assert(`245 受保护行不被删：${line.slice(0, 16)}`, !!res.json && res.json.text.includes(line), JSON.stringify(res.json));
    }
  }

  // ③ 端到端：recall 在 1KB 预算下同样保住这几行，并如实告警
  {
    const s = setup();
    for (let i = 3; i >= 1; i--) {
      write(path.join(MEM(s), 'log', `${DAYS_AGO(i)}.md`),
        `# ${DAYS_AGO(i)}\n\n## 完成\n- 第 ${i} 篇干了一件事\n\n## 结论 / 踩坑\n- 第 ${i} 篇的结论\n`);
    }
    kom(['pref', '命名一律用 isXxx'], s);
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 1 }));
    const r = kom(['recall'], s);
    assertIncludes('245 夹具：recall 超预算如实告警', r.out, '# 注入预算：无法压到预算内');
    assertIncludes('245 超预算下命令声明行仍在', r.out, '# kom 命令：node "');
    assert('245 超预算下折叠计数行仍在', /^# 观测\/教学类 \d+ 行已折叠（--verbose 展开）$/m.test(r.out), r.out);
    assertIncludes('245 超预算下待审偏好行仍在', r.out, '! 待审全局偏好');
  }

  // ④ 跨工作区在场是行动层：默认 recall 可见，不用 --verbose
  {
    const s = setup();
    const wt = path.join(s.dir, 'wt');
    const g = (args, cwd = s.proj) => spawnSync('git', args, { cwd, encoding: 'utf8' });
    const add = g(['worktree', 'add', '-b', 'feat', wt]);
    assert('245 夹具：git worktree add 成功', add.status === 0, add.stderr);
    assert('245 夹具：worktree 内 init', kom(['init'], s, { cwd: wt }).code === 0);
    assert('245 夹具：worktree 内 focus', kom(['focus', '对面在写焦点'], s, { cwd: wt }).code === 0);
    const r = kom(['recall'], s);
    assertIncludes('245 默认 recall 可见跨工作区在场', r.out, '# 跨工作区在场：');
    assertIncludes('245 在场行带对方焦点', r.out, '对面在写焦点');
    assertIncludes('245 默认 recall 可见分工提醒', r.out, '另一个工作区的会话与这条记忆轨互不可见');
  }
}

function releaseFixture() {
  const s = sandbox({ git: false });
  const root = path.join(s.dir, 'repo');
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  write(path.join(root, 'package.json'), `${JSON.stringify({ name: 'x', version: '0.1.2', private: true }, null, 2)}\n`);
  write(path.join(root, 'SKILL.md'), '---\nname: x\nmetadata:\n  version: "0.1.2"\n---\n# body\n');
  write(path.join(root, 'SKILL.en.md'), '---\nname: x\nmetadata:\n  version: "0.1.2"\n---\n# body\n');
  write(path.join(root, 'CHANGELOG.md'), [
    '# 更新日志', '',
    '## [未发布]', '',
    '### 修复', '',
    '- **修了一条**：细节', '',
    '## 0.1.2 — 2026-12-19', '',
    '### 新增', '',
    '- 旧版本条目', '',
  ].join('\n'));
  const readme = [
    '# x', '',
    '`npx -y github:XueQiang666/keep-one-memory#v0.1.2`',
    '`npx skills@latest add XueQiang666/keep-one-memory@v0.1.2 -g`', '',
  ].join('\n');
  write(path.join(root, 'README.md'), readme);
  write(path.join(root, 'README.en.md'), readme);
  write(path.join(root, 'references', 'quickstart.md'), [
    '# quickstart', '',
    '`npx -y github:XueQiang666/keep-one-memory#v0.1.2`', '',
  ].join('\n'));
  return root;
}
const runPrep = (args) => {
  const r = spawnSync(process.execPath,
    [path.join(KOM_DIR_FOR_TEST, 'scripts', 'release-prep.mjs'), ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
};

function G246() {
  group('发版机器流程：release-prep 同步 + Release 工作流');

  // ① 预演不写盘
  {
    const root = releaseFixture();
    const before = read(path.join(root, 'package.json'));
    const r = runPrep(['0.2.0', '--root', root, '--skip-quality', '--dry-run']);
    assert('246 预演退出 0', r.code === 0, r.out + r.err);
    assertIncludes('246 预演列出 README 同步', r.out, 'README.md：2 处钉死 tag → v0.2.0');
    assertIncludes('246 预演列出 quickstart 同步', r.out, 'references/quickstart.md：1 处钉死 tag → v0.2.0');
    assert('246 预演不改任何文件', read(path.join(root, 'package.json')) === before
      && read(path.join(root, 'README.md')) === read(path.join(root, 'README.en.md')), '');
  }

  // ② 实跑：三处版本号 + CHANGELOG 段 + README tag 一次到位
  {
    const root = releaseFixture();
    const r = runPrep(['0.2.0', '--root', root, '--skip-quality']);
    assert('246 release-prep 退出 0', r.code === 0, r.out + r.err);
    assert('246 package.json 版本更新', JSON.parse(read(path.join(root, 'package.json'))).version === '0.2.0', read(path.join(root, 'package.json')));
    assert('246 SKILL.md / SKILL.en.md 版本更新',
      (read(path.join(root, 'SKILL.md')) || '').includes('version: "0.2.0"')
      && (read(path.join(root, 'SKILL.en.md')) || '').includes('version: "0.2.0"'), '');
    const cl = read(path.join(root, 'CHANGELOG.md')) || '';
    assert('246 CHANGELOG 顶部留新的空 [未发布]', cl.startsWith(`# 更新日志\n\n## [未发布]\n\n（暂无）\n\n## 0.2.0 — ${TODAY}\n\n### 修复`), cl);
    assert('246 CHANGELOG 旧版本段保留在后', cl.includes('## 0.1.2 — 2026-12-19\n\n### 新增\n\n- 旧版本条目'), cl);
    for (const f of ['README.md', 'README.en.md', 'references/quickstart.md']) {
      const txt = read(path.join(root, f)) || '';
      assert(`246 ${f} 钉死 tag 全部同步 v0.2.0`,
        txt.includes('keep-one-memory#v0.2.0') && !txt.includes('v0.1.2')
        && (f === 'references/quickstart.md' || txt.includes('keep-one-memory@v0.2.0')), txt);
    }
  }

  // ③ 校验失败不写盘：目标版本不高于当前 / [未发布] 为空 / 三处版本不一致
  {
    const root = releaseFixture();
    const before = read(path.join(root, 'package.json'));
    const low = runPrep(['0.1.1', '--root', root, '--skip-quality']);
    assert('246 低版本被拒', low.code !== 0 && (low.out + low.err).includes('必须高于当前版本'), low.out + low.err);
    assert('246 低版本拒收后文件不变', read(path.join(root, 'package.json')) === before, '');
    const emptyRoot = releaseFixture();
    write(path.join(emptyRoot, 'CHANGELOG.md'), '# 更新日志\n\n## [未发布]\n\n（暂无）\n\n## 0.1.2 — 2026-12-19\n\n- 旧\n');
    const empty = runPrep(['0.2.0', '--root', emptyRoot, '--skip-quality']);
    assert('246 空 [未发布] 被拒', empty.code !== 0 && (empty.out + empty.err).includes('是空的'), empty.out + empty.err);
    const mism = releaseFixture();
    write(path.join(mism, 'SKILL.md'), '---\nname: x\nmetadata:\n  version: "0.1.0"\n---\n');
    const bad = runPrep(['0.2.0', '--root', mism, '--skip-quality']);
    assert('246 版本号不一致被拒', bad.code !== 0 && (bad.out + bad.err).includes('版本号不一致'), bad.out + bad.err);
  }

  // ④ Release 工作流与导出接线：tag push 自动建 Release 并设 Latest
  {
    const wf = read(path.join(KOM_DIR_FOR_TEST, 'docs', 'release', 'release.yml')) || '';
    for (const piece of ["tags: ['v*']", 'contents: write', 'CHANGELOG.md', 'gh release create', 'gh release edit', '--latest']) {
      assertIncludes('246 release.yml 含 ' + piece, wf, piece);
    }
    const ex = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'export-release.mjs')) || '';
    assertIncludes('246 导出接线 release.yml', ex, "from: 'docs/release/release.yml'");
    assertIncludes('246 导出兜底同步 README tag', ex, 'keep-one-memory[#@]v');
    assertIncludes('246 导出兜底同步 quickstart tag', ex, 'references/quickstart.md');
  }
}

export const groups = [
  { n: 243, fn: G243 },
  { n: 244, fn: G244 },
  { n: 245, fn: G245 },
  { n: 246, fn: G246 },
];
