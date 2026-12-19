// groups-bl.mjs — 组 247：收尾写入触发全量机械瘦身（kom-optimization 卡 05）
// 1) kom log / kom focus 写入成功后自动执行全部机械、只搬不删的瘦身轴：
//    到期意图、接力棒硬预算/现场条目、[已废弃] 决策轮转、日志单日超限转存、日志按月合并、头部叙事收敛；
// 2) 一次写入只回显一行汇总（含条数与去向），零变化不输出、第二次写入幂等；
// 3) 活决策 / 当前焦点正文不被改动；recall / boot 保持只读；显式 tidy 契约不回归。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const CAP = 16 * 1024;

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

const loopsPath = (s) => path.join(MEM(s), 'open-loops.md');
const todayLog = (s) => path.join(MEM(s), 'log', `${TODAY}.md`);
const loopsArchive = (s) => path.join(MEM(s), 'open-loops-archive.md');
const decisionsArchive = (s) => path.join(MEM(s), 'decisions-archive.md');

function seedLoops(s) {
  const guided = [
    '# 未竟事项', '',
    `> 最后更新：2020-01-01 ${'头部叙事'.repeat(60)}`, '',
    '## 当前焦点', '', '- [ ] 旧焦点事项', '',
    '## 下一步', '',
    '- [ ] 到期意图甲（due:2020-01-01）',
    `- [ ] 普通待办乙（${TODAY}）`, '',
    '## 悬而未决', '',
    '## 备注 / 现场状态', '',
    '- 2020-01-01 旧现场甲：很久以前的现场',
    `- ${TODAY} 今日现场留存`, '',
  ].join('\n');
  write(loopsPath(s), guided);
  fs.utimesSync(loopsPath(s), new Date(Date.now() - 20 * 60000), new Date(Date.now() - 20 * 60000));
}

function seedDecisions(s) {
  write(path.join(MEM(s), 'decisions.md'), [
    '# 决策记录（decisions）', '',
    '### 2020-01-01 · 旧决策 [已废弃 → 见 2026-01-01 · 新决策]', '- 决定：旧方案（保留归档）', '',
    '### 2026-01-01 · 新决策', '- 决定：现行方案（活决策不动）', '',
  ].join('\n'));
}

function seedTodayLog(s) {
  const parts = [`# ${TODAY} 工作日志`, '', '## 完成', ''];
  for (let i = 1; i <= 30; i++) parts.push(`- 09:00 DONE${String(i).padStart(2, '0')} ${'流水记录'.repeat(120)}`);
  parts.push('', '## 换防', '', `- 10:00 （被新焦点取代）旧换防甲 ${'旧焦点'.repeat(120)}`, '');
  parts.push('## 结论 / 踩坑', '', '- 保留结论 KEEP_CONCLUSION', '');
  parts.push('## 未竟（同步到 open-loops）', '', '');
  write(todayLog(s), parts.join('\n'));
}

function seedOldMonth(s) {
  const dir = path.join(MEM(s), 'log');
  write(path.join(dir, '2020-02-01.md'), '# 2020-02-01 工作日志\n\n## 完成\n\n- OLD_FEB_ONE 旧月内容一\n');
  write(path.join(dir, '2020-02-02.md'), '# 2020-02-02 工作日志\n\n## 完成\n\n- OLD_FEB_TWO 旧月内容二\n');
}

function seedAll(s) {
  seedLoops(s);
  seedDecisions(s);
  seedTodayLog(s);
  seedOldMonth(s);
}

function G247() {
  group('收尾写入触发全量机械瘦身');

  // ① kom log --focus 一次触发全部机械轴
  {
    const s = setup();
    seedAll(s);
    assert('247 前置：今日日志超单日上限', Buffer.byteLength(read(todayLog(s)) || '', 'utf8') > CAP, String(Buffer.byteLength(read(todayLog(s)) || '', 'utf8')));
    const r = kom(['log', '收尾触发摘要', '--focus', '新焦点事项'], s);
    assert('247 log --focus 成功', r.code === 0, r.out + r.err);
    assertIncludes('247 回显汇总行', r.out, '写入时转存：');
    assert('247 汇总只回显一行', (r.out.match(/写入时转存：/g) || []).length === 1, r.out);
    assertIncludes('247 回显含过期意图', r.out, '过期意图 1 条');
    assertIncludes('247 回显含决策轮转', r.out, '决策轮转 1 条');
    assertIncludes('247 回显含日志裁剪', r.out, '日志单日超限');
    assertIncludes('247 回显含月度合并', r.out, '日志月度合并');
    assertIncludes('247 回显含头部叙事', r.out, '头部叙事');

    const loops = read(loopsPath(s)) || '';
    const nextSec = (loops.split(/^##\s*下一步.*$/m)[1] || '').split(/^##\s/m)[0] || '';
    const expiredSec = loops.split(/^##\s*已过期的下一步.*$/m)[1] || '';
    assert('247 到期意图移出「下一步」', !nextSec.includes('到期意图甲'), loops);
    assert('247 到期意图进入「已过期的下一步」', expiredSec.includes('到期意图甲') && expiredSec.includes('[已过期 '), loops);
    assert('247 活待办留在下一步', nextSec.includes('普通待办乙'), loops);
    assert('247 旧现场条目移出棒', !loops.includes('旧现场甲'), loops);
    assert('247 今日现场保留', loops.includes('今日现场留存'), loops);
    assertIncludes('247 旧现场进归档', read(loopsArchive(s)) || '', '旧现场甲');
    assert('247 当前焦点为新值', loops.includes('- [ ] 新焦点事项'), loops);
    assertIncludes('247 头部叙事转存进日志', read(todayLog(s)) || '', '接力棒头部叙事转存');

    const dec = read(path.join(MEM(s), 'decisions.md')) || '';
    assert('247 废弃决策移出主文件', !dec.includes('[已废弃'), dec);
    assert('247 活决策原地保留', dec.includes('新决策') && dec.includes('现行方案（活决策不动）'), dec);
    const decArc = read(decisionsArchive(s)) || '';
    assertIncludes('247 废弃决策进归档', decArc, '旧决策');
    assertIncludes('247 归档保留废弃决策正文', decArc, '旧方案（保留归档）');

    const logAfter = read(todayLog(s)) || '';
    assert('247 单日日志回落到上限内', Buffer.byteLength(logAfter, 'utf8') <= CAP, String(Buffer.byteLength(logAfter, 'utf8')));
    assertIncludes('247 今日写入摘要保留', logAfter, '收尾触发摘要');
    assertIncludes('247 结论分区不动', logAfter, '保留结论 KEEP_CONCLUSION');
    const logArc = read(path.join(MEM(s), 'log', 'archive', `${TODAY}.md`)) || '';
    assertIncludes('247 最早条目进 log/archive', logArc, 'DONE01');
    assert('247 最近条目留在主日志', logAfter.includes('DONE30'), logAfter.slice(0, 200));

    const dir = path.join(MEM(s), 'log');
    assert('247 超 90 天日报已按月合并', fs.existsSync(path.join(dir, '2020-02.md'))
      && !fs.existsSync(path.join(dir, '2020-02-01.md')) && !fs.existsSync(path.join(dir, '2020-02-02.md')), '');
    assertIncludes('247 月报保留原文', read(path.join(dir, '2020-02.md')) || '', 'OLD_FEB_ONE');
    assertIncludes('247 月报保留第二篇原文', read(path.join(dir, '2020-02.md')) || '', 'OLD_FEB_TWO');

    const shown = r.out.match(/MEMVER ([0-9a-f]{8})/)?.[1];
    const mv = kom(['memver'], s);
    assert('247 回显 MEMVER 是机械瘦身后的最终态', !!shown && mv.out.includes(`MEMVER ${shown}`), r.out + mv.out);

    // ② 第二次写入：无机械可搬，不再回显、归档与决策文件不动
    const loopsBefore = read(loopsPath(s));
    const decBefore = read(path.join(MEM(s), 'decisions.md'));
    const decArcBefore = read(decisionsArchive(s));
    const loopsArcBefore = read(loopsArchive(s));
    const monthBefore = read(path.join(dir, '2020-02.md'));
    const r2 = kom(['log', '第二次写入'], s);
    assert('247 第二次写入成功', r2.code === 0, r2.out + r2.err);
    assert('247 第二次零变化不回显转存行', !r2.out.includes('写入时转存：'), r2.out);
    assert('247 第二次接力棒逐字节不变', read(loopsPath(s)) === loopsBefore, '');
    assert('247 第二次决策主文件不变', read(path.join(MEM(s), 'decisions.md')) === decBefore, '');
    assert('247 第二次决策归档不变', read(decisionsArchive(s)) === decArcBefore, '');
    assert('247 第二次接力棒归档不变', read(loopsArchive(s)) === loopsArcBefore, '');
    assert('247 第二次月报不变', read(path.join(dir, '2020-02.md')) === monthBefore, '');
    assertIncludes('247 第二次日志仍正常写入', read(todayLog(s)) || '', '第二次写入');
  }

  // ③ kom focus 也触发全部机械轴（不只 log --focus）
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    const r = kom(['focus', '单独换焦点'], s);
    assert('247 focus 成功', r.code === 0, r.out + r.err);
    assertIncludes('247 focus 回显汇总行', r.out, '写入时转存：');
    const loops = read(loopsPath(s)) || '';
    assert('247 focus 后到期意图已移出下一步', !loops.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0]?.includes('到期意图甲'), loops);
    assert('247 focus 后废弃决策已轮转', !(read(path.join(MEM(s), 'decisions.md')) || '').includes('[已废弃]'), '');
  }

  // ④ 不带 --focus 的普通 log / log --note 同样触发（收尾写入的两种入口）
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    const r = kom(['log', '知识类收尾', '--note'], s);
    assert('247 log --note 成功', r.code === 0, r.out + r.err);
    assertIncludes('247 log --note 也回显汇总行', r.out, '写入时转存：');
    assert('247 log --note 后到期意图已移出下一步', !(read(loopsPath(s)) || '').split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0]?.includes('到期意图甲'), read(loopsPath(s)) || '');
    assert('247 log --note 后废弃决策已轮转', !(read(path.join(MEM(s), 'decisions.md')) || '').includes('[已废弃]'), '');

    const s2 = setup();
    seedLoops(s2);
    const ro = kom(['log', '未竟也收尾', '--open'], s2);
    assert('247 log --open 成功', ro.code === 0, ro.out + ro.err);
    assertIncludes('247 log --open 也回显汇总行', ro.out, '写入时转存：');
    assert('247 log --open 后到期意图已移出下一步', !(read(loopsPath(s2)) || '').split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0]?.includes('到期意图甲'), read(loopsPath(s2)) || '');
  }

  // ⑤ recall / boot 保持只读：不触发任何机械轴
  {
    const s = setup();
    seedAll(s);
    const before = {
      loops: read(loopsPath(s)), dec: read(path.join(MEM(s), 'decisions.md')),
      log: read(todayLog(s)), old1: read(path.join(MEM(s), 'log', '2020-02-01.md')),
    };
    const rec = kom(['recall'], s);
    assert('247 recall 成功', rec.code === 0, rec.out + rec.err);
    const boot = kom(['boot', '--format=plain'], s, { input: '{}' });
    assert('247 boot 成功', boot.code === 0, boot.out + boot.err);
    assert('247 recall/boot 后接力棒逐字节不变', read(loopsPath(s)) === before.loops, '');
    assert('247 recall/boot 后决策主文件逐字节不变', read(path.join(MEM(s), 'decisions.md')) === before.dec, '');
    assert('247 recall/boot 后今日日志逐字节不变', read(todayLog(s)) === before.log, '');
    assert('247 recall/boot 后旧日报未被合并', read(path.join(MEM(s), 'log', '2020-02-01.md')) === before.old1, '');
    assert('247 recall/boot 不建任何归档', read(loopsArchive(s)) === null && read(decisionsArchive(s)) === null
      && read(path.join(MEM(s), 'log', 'archive', `${TODAY}.md`)) === null, '');
  }

  // ⑥ 显式 tidy 契约不被写入触发改变：--dry-run 只预演不写盘，默认仍落盘
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    const beforeLoops = read(loopsPath(s));
    const beforeDec = read(path.join(MEM(s), 'decisions.md'));
    const td = kom(['tidy', '--dry-run'], s);
    assert('247 显式 tidy --dry-run 退出 0', td.code === 0, td.out + td.err);
    assertIncludes('247 显式 tidy --dry-run 回显预演口径', td.out, '（预演');
    assert('247 显式 tidy --dry-run 不写盘', read(loopsPath(s)) === beforeLoops && read(path.join(MEM(s), 'decisions.md')) === beforeDec, '');
    const ta = kom(['tidy'], s);
    assert('247 显式 tidy 默认落盘退出 0', ta.code === 0, ta.out + ta.err);
    assertIncludes('247 显式 tidy 默认落盘轮转决策', ta.out, '决策轮转：1 条 [已废弃] 整节');
    assert('247 显式 tidy 后废弃决策已搬走', !(read(path.join(MEM(s), 'decisions.md')) || '').includes('[已废弃]'), '');
  }

  // ⑦ 写入时轴：桩降级与接力棒硬预算（tidyLoops + trimLoopsBudget）
  {
    const s = setup();
    const longItems = [];
    for (let i = 1; i <= 18; i++) longItems.push(`- [ ] 硬预算条目${String(i).padStart(2, '0')}：${'预算内容'.repeat(150)}`);
    write(loopsPath(s), [
      '# 未竟事项', '', `> 最后更新：${TODAY}`, '',
      '## 当前焦点', '', '- [ ] 继续预算瘦身', '',
      '## 下一步', '',
      ...longItems, '',
      '## 悬而未决', '',
      '- [ ] 待跟进（2020-01-01 快照转存）：旧桩内容', '',
      '## 备注 / 现场状态', '',
    ].join('\n'));
    const beforeBytes = Buffer.byteLength(read(loopsPath(s)) || '', 'utf8');
    assert('247 前置：接力棒超硬预算', beforeBytes > 14 * 1024, String(beforeBytes));
    const r = kom(['log', '预算轴收尾'], s);
    assert('247 硬预算写入成功', r.code === 0, r.out + r.err);
    assertIncludes('247 回显含桩降级', r.out, '桩降级 1 条');
    assertIncludes('247 回显含硬预算转出', r.out, '棒硬预算转出');
    const loops = read(loopsPath(s)) || '';
    assert('247 桩降级标记落盘', loops.includes('快照转存·已降级') && !loops.includes('旧桩内容'), loops.slice(0, 500));
    assert('247 硬预算后棒回落', Buffer.byteLength(loops, 'utf8') <= 14 * 1024, String(Buffer.byteLength(loops, 'utf8')));
    assert('247 顶部最新长条目保留', loops.includes('硬预算条目01'), '');
    assertIncludes('247 底部旧长条目进归档', read(loopsArchive(s)) || '', '硬预算条目18');
  }

  // ⑧ 普通 log 发现接力棒读后被外部改动：跳过全部棒轴（不吞外部改动），其余轴照跑；后续 log --focus 仍拒写
  {
    const s = setup();
    seedLoops(s);
    seedDecisions(s);
    assert('247 外部改动前 recall 成功', kom(['recall'], s).code === 0, '');
    const external = `${read(loopsPath(s)) || ''}\n- [ ] 外部并行改动条目\n`;
    write(loopsPath(s), external);
    const r = kom(['log', '外部改动后记笔记', '--note'], s);
    assert('247 外部改动后 log --note 放行', r.code === 0, r.out + r.err);
    assertIncludes('247 回显跳过棒瘦身', r.out, '跳过接力棒机械瘦身');
    assert('247 外部改动后的接力棒未被瘦身、逐字节不变', read(loopsPath(s)) === external, read(loopsPath(s)) || '');
    assert('247 棒上的过期意图未被吞', (read(loopsPath(s)) || '').includes('到期意图甲'), '');
    assertIncludes('247 决策轴照常轮转进归档', read(decisionsArchive(s)) || '', '旧决策');
    assert('247 决策轴照常轮转', !(read(path.join(MEM(s), 'decisions.md')) || '').includes('[已废弃]'), '');
    const rf = kom(['log', '随后抢焦点', '--focus', '不该被放行'], s);
    assert('247 外部改棒后 log --focus 仍拒写', rf.code === 1 && rf.err.includes('改写目标'), `${rf.code} ${rf.out}${rf.err}`);
    assert('247 拒写后外部接力棒仍未被覆盖', read(loopsPath(s)) === external, '');
  }
}

export const groups = [{ n: 247, fn: G247 }];
