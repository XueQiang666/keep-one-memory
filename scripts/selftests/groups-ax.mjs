// groups-ax.mjs — 组 225：换防三态（UG-02）
// 1) 连续十次手工换焦点，下一步条数不增长，旧焦点全部带时间与「被新焦点取代」进当日 log「换防」区；
// 2) --keep-old 留下一步换防快照；--done 与完成态勾行进「完成」不进下一步；
// 3) 批次内部流转不触发默认换防（不写 log 换防、不留快照）；
// 4) 日志骨架含「换防」且顺序固定；recall 近 7 天摘要只摘完成/结论，不摘换防；
// 5) --keep-old / --done 指错命令、缺 --focus 或同时出现时按开关白名单拒收。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function sectionOf(md, re) {
  return md.split(re)[1]?.split(/^##\s/m)[0] ?? '';
}

function G225() {
  group('换防三态：旧焦点默认进 log「换防」区');

  // ① 连续十次 kom log --focus：下一步不增长，十条旧焦点都在当日 log「换防」
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, '# 未竟事项\n\n## 当前焦点\n\n- [ ] 起点焦点零\n\n## 下一步\n\n- 既有下一步甲\n');
    kom(['focus', '起点焦点零'], s);
    kom(['status', '--metrics'], s);
    const nextBefore = sectionOf(read(loops) || '', /^##\s*下一步.*$/m);
    assert('225 前置：初始下一步 1 条', (nextBefore.match(/^- /gm) || []).length === 1, nextBefore);
    let allOk = true;
    let detail = '';
    for (let i = 1; i <= 10; i++) {
      const r = kom(['log', `第${i}次换防记录`, '--focus', `焦点编号甲${i}`], s);
      if (r.code !== 0) { allOk = false; detail += `#${i} ${r.out}${r.err}\n`; }
    }
    assert('225 连续十次 log --focus 全部成功', allOk, detail);
    const after = read(loops) || '';
    const focusBody = sectionOf(after, /^##\s*当前焦点.*$/m);
    const nextAfter = sectionOf(after, /^##\s*下一步.*$/m);
    assert('225 连续十次后当前焦点是最后一次', focusBody.includes('焦点编号甲10'), focusBody);
    assert('225 连续十次后下一步条数不增长', (nextAfter.match(/^- /gm) || []).length === 1, nextAfter);
    assert('225 下一步不出现换防快照', !nextAfter.includes('接自焦点') && !nextAfter.includes('焦点编号甲'), nextAfter);
    const daily = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    const handoff = sectionOf(daily, /^##\s*换防.*$/m);
    const oldFocuses = ['起点焦点零', ...Array.from({ length: 9 }, (_, i) => `焦点编号甲${i + 1}`)];
    const missing = oldFocuses.filter(t => !handoff.includes(t));
    assert('225 十条旧焦点全部在当日 log「换防」区', missing.length === 0, `缺失: ${missing.join('、')}\n${daily}`);
    const stampedLines = handoff.split(/\r?\n/).filter(l => /^- (\d{2}:\d{2}) （被新焦点取代）/.test(l));
    assert('225 换防条目带时间与「被新焦点取代」标记', stampedLines.length === 10, handoff);
    assert('225 当前焦点不重复进换防区', !handoff.includes('焦点编号甲10'), handoff);
    const sr = kom(['search', '焦点编号甲3'], s);
    assert('225 旧焦点可被 kom search 检索到', sr.code === 0 && sr.out.includes('焦点编号甲3'), sr.out + sr.err);
  }

  // ② --keep-old 留下一步快照；--done 与完成态勾行进「完成」
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, '# 未竟事项\n\n## 当前焦点\n\n- [ ] 旧未竟甲\n\n## 下一步\n');
    kom(['status', '--metrics'], s);
    const r1 = kom(['focus', '新焦点乙', '--keep-old'], s);
    const next1 = sectionOf(read(loops) || '', /^##\s*下一步.*$/m);
    assert('225 --keep-old 成功', r1.code === 0, r1.err);
    assert('225 --keep-old 以换防快照进入「下一步」',
      next1.includes(`（接自焦点 ${TODAY}）旧未竟甲`), next1);
    const daily1 = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('225 --keep-old 旧焦点不进 log「换防」', !sectionOf(daily1, /^##\s*换防.*$/m).includes('旧未竟甲'), daily1);

    const r2 = kom(['focus', '新焦点丙', '--done'], s);
    assert('225 --done 成功', r2.code === 0, r2.err);
    const next2 = sectionOf(read(loops) || '', /^##\s*下一步.*$/m);
    const daily2 = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('225 --done 旧焦点不进「下一步」', !next2.includes('新焦点乙'), next2);
    assert('225 --done 旧焦点进 log「完成」区', sectionOf(daily2, /^##\s*完成.*$/m).includes('新焦点乙'), daily2);
    assert('225 --done 旧焦点不进 log「换防」区', !sectionOf(daily2, /^##\s*换防.*$/m).includes('新焦点乙'), daily2);

    write(loops, '# 未竟事项\n\n## 当前焦点\n\n- [x] 已勾旧焦丁\n\n## 下一步\n');
    kom(['status', '--metrics'], s);
    const r3 = kom(['focus', '新焦点戊'], s);
    const next3 = sectionOf(read(loops) || '', /^##\s*下一步.*$/m);
    const daily3 = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('225 完成态勾行换焦点成功', r3.code === 0, r3.err);
    assert('225 完成态勾行不进「下一步」', !next3.includes('已勾旧焦丁'), next3);
    assert('225 完成态勾行进 log「完成」区', sectionOf(daily3, /^##\s*完成.*$/m).includes('已勾旧焦丁'), daily3);
    assert('225 完成态勾行不进 log「换防」区', !sectionOf(daily3, /^##\s*换防.*$/m).includes('已勾旧焦丁'), daily3);

    const r4 = kom(['focus', '新焦点戊', '--done'], s);
    const next4 = sectionOf(read(loops) || '', /^##\s*下一步.*$/m);
    const daily4 = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('225 同文 --done 仍转存完成区',
      r4.code === 0 && sectionOf(daily4, /^##\s*完成.*$/m).includes('新焦点戊') && !next4.includes('新焦点戊'), daily4 + '\n' + next4);
  }

  // ③ 批次内部流转不受影响：不产生换防日志、不在下一步留快照
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, '# 未竟事项\n\n## 当前焦点\n\n- [ ] 批次前焦点\n\n## 下一步\n\n- 批次既有下一步\n');
    kom(['status', '--metrics'], s);
    assert('225 batch new', kom(['batch', 'new', 'B9'], s).code === 0);
    assert('225 batch add', kom(['batch', 'add', 'K1', '卡一'], s).code === 0);
    const start = kom(['batch', 'start', 'K1'], s);
    assert('225 batch start 刷新焦点', start.code === 0 && sectionOf(read(loops) || '', /^##\s*当前焦点.*$/m).includes('执行 B9 · K1'), start.out + start.err);
    const done = kom(['batch', 'done', 'K1'], s);
    assert('225 batch done 成功', done.code === 0, done.out + done.err);
    const close = kom(['batch', 'close'], s);
    assert('225 batch close 成功', close.code === 0, close.out + close.err);
    const after = read(loops) || '';
    const next = sectionOf(after, /^##\s*下一步.*$/m);
    assert('225 批次流转不在下一步留换防快照', !next.includes('接自焦点') && next.includes('批次既有下一步'), next);
    const daily = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('225 批次流转不写 log「换防」条目', !daily.includes('（被新焦点取代）'), daily);
    assert('225 批次关闭摘要仍在 log「完成」区', sectionOf(daily, /^##\s*完成.*$/m).includes('批次 B9 关闭'), daily);
  }

  // ④ 日志骨架分区顺序含「换防」；开场七日摘要不摘「换防」
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const lg = kom(['log', '骨架首条完成事项'], s);
    assert('225 首次 log 成功', lg.code === 0, lg.out + lg.err);
    const daily = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    const heads = daily.split(/\r?\n/).filter(l => /^## /.test(l)).map(l => l.trim());
    assert('225 日志骨架分区顺序为 完成→换防→结论→未竟',
      JSON.stringify(heads) === JSON.stringify(['## 完成', '## 换防', '## 结论 / 踩坑', '## 未竟（同步到 open-loops）']), JSON.stringify(heads));

    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    write(path.join(MEM(s2), 'log', `${TODAY}.md`), [
      `# ${TODAY} 工作日志`, '',
      '## 完成', '', '- 完成关键词Alpha', '',
      '## 换防', '', '- 12:00 （被新焦点取代）换防关键词Beta', '',
      '## 结论 / 踩坑', '', '- 结论关键词Gamma', '',
      '## 未竟（同步到 open-loops）', '', '- 未竟关键词Delta', '',
    ].join('\n'));
    const rec = kom(['recall'], s2);
    assert('225 recall 成功', rec.code === 0, rec.out + rec.err);
    assert('225 七日摘要摘「完成」条目', rec.out.includes('完成关键词Alpha'), rec.out);
    assert('225 七日摘要摘「结论 / 踩坑」条目', rec.out.includes('结论关键词Gamma'), rec.out);
    assert('225 七日摘要不摘「换防」条目', !rec.out.includes('换防关键词Beta'), rec.out);
  }

  // ⑤ 开关白名单：指错命令、缺 --focus、互斥组合一律拒收
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    const before = read(loops) || '';
    const bad1 = kom(['recall', '--keep-old'], s);
    assert('225 recall 拒收 --keep-old', bad1.code === 1 && (bad1.out + bad1.err).includes('不适用于 recall'), bad1.out + bad1.err);
    const bad2 = kom(['status', '--done'], s);
    assert('225 status 拒收 --done', bad2.code === 1 && (bad2.out + bad2.err).includes('不适用于 status'), bad2.out + bad2.err);
    const bad3 = kom(['focus', '新焦点', '--keep-old', '--done'], s);
    assert('225 focus 同时带两开关被拒收', bad3.code === 1 && (bad3.out + bad3.err).includes('互斥'), bad3.out + bad3.err);
    const bad4 = kom(['log', '摘要', '--keep-old'], s);
    assert('225 log 无 --focus 带 --keep-old 被拒收', bad4.code === 1 && (bad4.out + bad4.err).includes('需配合 --focus 使用'), bad4.out + bad4.err);
    const bad5 = kom(['log', '摘要', '--done'], s);
    assert('225 log 无 --focus 带 --done 被拒收', bad5.code === 1 && (bad5.out + bad5.err).includes('需配合 --focus 使用'), bad5.out + bad5.err);
    const bad6 = kom(['log', '摘要', '--focus', '新焦点', '--keep-old', '--done'], s);
    assert('225 log --focus 同时带两开关被拒收', bad6.code === 1 && (bad6.out + bad6.err).includes('互斥'), bad6.out + bad6.err);
    assert('225 拒收的写命令不改接力棒', read(loops) === before, read(loops));
    assert('225 拒收的写命令不落日志', !fs.existsSync(path.join(MEM(s), 'log', `${TODAY}.md`)), '');
  }
}

export const groups = [{ n: 225, fn: G225 }];
