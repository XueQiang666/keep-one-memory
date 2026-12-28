// groups-cs.mjs — 组 285：踩坑库卡 02（回顾）——brief / recall·boot 注入 / review / recheck / search --scope pitfalls
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, DAYS_AGO, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { fitInjectionBudget } from '../lib/injection.mjs';

function entry(o) {
  return [
    `## ${o.id} ${o.title}`,
    '',
    `- 状态：${o.status ?? '有效'}`,
    `- 范围：${o.scope ?? '-'}`,
    `- 首记：${o.created} · 复核：${o.reviewed ?? '-'}`,
    `- 症状：${o.symptom ?? '症状描述'}`,
    `- 根因：${o.cause ?? '根因描述'}`,
    `- 正解：${o.fix ?? '正解描述'}`,
    `- 证据：${o.evidence ?? '证据描述'}`,
    '',
  ].join('\n');
}

function lib(tech, entries, { ver = '0.1', scope = '-' } = {}) {
  return [
    `# 技术踩坑库 · ${tech}`,
    '',
    '> 只记真实踩过、有证据的坑；每条按「症状 → 根因 → 正解 → 证据」四段写，不写泛泛的注意事项。',
    `> 技术：${tech}`,
    `> 版本：${ver}`,
    `> 范围：${scope}`,
    `> 最后更新：${TODAY}`,
    '',
    ...entries,
  ].join('\n');
}

function setup() {
  const s = sandbox({ git: true });
  const g = kom(['init', '--global'], s);
  const p = kom(['init'], s);
  assert('285 沙箱 init 成功', g.code === 0 && p.code === 0, `${g.out}${g.err}${p.out}${p.err}`);
  return s;
}

function writePitfall(s, tech, content) {
  write(path.join(MEM(s), 'pitfalls', `${tech}.md`), content);
}

function snapshot(dir) {
  const map = new Map();
  const walk = (d) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else map.set(path.relative(dir, p).replace(/\\/g, '/'), read(p));
    }
  };
  walk(dir);
  return JSON.stringify([...map.entries()]);
}

function pfCount(out) {
  return out.split(/\r?\n/).filter(l => l.startsWith('PITFALL ')).length;
}

function G285() {
  group('踩坑库卡 02：回顾——brief / 注入 / review / recheck / search --scope pitfalls（组 285）');

  // 参数默认值单点
  {
    const defs = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'config.defaults.json')) || '{}').params || {};
    assert('285 新参数默认值：reviewDays=30 / pitfallMaxItems=5 / pitfallDigestKB=2',
      defs['pitfall.reviewDays'] && defs['pitfall.reviewDays'].value === 30
      && defs['recall.pitfallMaxItems'] && defs['recall.pitfallMaxItems'].value === 5
      && defs['recall.pitfallDigestKB'] && defs['recall.pitfallDigestKB'].value === 2,
      JSON.stringify({ rd: defs['pitfall.reviewDays'], mi: defs['recall.pitfallMaxItems'], kb: defs['recall.pitfallDigestKB'] }));
  }

  // ① brief：按范围匹配有效条目 / 可重复 --for / --tech / 位置参数 / 缺省 git 改动路径 / 只读放行
  {
    const s = setup();
    const rustEntries = [
      entry({ id: 'RUST-1', title: '导出会连 .git 一起删', scope: 'src/export/', created: TODAY, fix: '排除 .git 后再打包' }),
      entry({ id: 'RUST-2', title: '界面重绘时输入框失焦', scope: 'src/ui/', created: TODAY, fix: '保留焦点节点后重建' }),
      entry({ id: 'RUST-3', title: '待复核的旧坑不应速查', scope: 'src/export/', status: '待复核', created: TODAY }),
      entry({ id: 'RUST-4', title: '已修复的旧坑不应速查', scope: 'src/export/', status: '已修复@0.2', created: TODAY }),
    ];
    writePitfall(s, 'rust', lib('rust', rustEntries));
    writePitfall(s, 'gpui', lib('gpui', [entry({ id: 'GPUI-1', title: '视图重建后上下文失效', scope: 'crates/view/', created: TODAY })]));

    const r1 = kom(['pitfall', 'brief', '--for', 'src/export/release.rs'], s);
    assert('285 brief 按路径命中有效条目且只列 ID/标题/正解', r1.code === 0 && r1.out.includes('RUST-1')
      && r1.out.includes('导出会连 .git 一起删') && r1.out.includes('排除 .git 后再打包')
      && !r1.out.includes('RUST-2') && !r1.out.includes('RUST-3') && !r1.out.includes('RUST-4') && !r1.out.includes('GPUI-1'),
      r1.out + r1.err);
    assertIncludes('285 brief 命中汇总计数', r1.out, '命中 1 条 / 有效 3 条');

    const r2 = kom(['pitfall', 'brief', '--for', 'src/export/a.rs', '--for', 'src/ui/panel.rs'], s);
    assert('285 brief --for 可重复累加目标', r2.code === 0 && r2.out.includes('RUST-1') && r2.out.includes('RUST-2')
      && !r2.out.includes('RUST-3') && !r2.out.includes('RUST-4'), r2.out + r2.err);

    const r3 = kom(['pitfall', 'brief', '--for', 'src/export/release.rs', '--tech', 'gpui'], s);
    assert('285 brief 无命中给一行计数并退出 0', r3.code === 0 && r3.out.includes('0 条命中 / 有效 1 条')
      && !r3.out.includes('GPUI-1'), r3.out + r3.err);

    const r4 = kom(['pitfall', 'brief', '--for', 'src/export/a.rs', '--for', 'src/ui/panel.rs', '--tech', 'rust'], s);
    assert('285 brief --tech 不按路径时列该技术全部有效条目', r4.code === 0 && r4.out.includes('RUST-1')
      && r4.out.includes('RUST-2') && !r4.out.includes('RUST-3') && !r4.out.includes('RUST-4'), r4.out + r4.err);

    const r5 = kom(['pitfall', 'brief', 'src/ui/panel.rs'], s);
    assert('285 brief 位置参数也当目标', r5.code === 0 && r5.out.includes('RUST-2') && !r5.out.includes('RUST-1'), r5.out + r5.err);

    write(path.join(s.proj, 'src', 'export', 'new.rs'), 'fn main() {}\n');
    const r6 = kom(['pitfall', 'brief'], s);
    assert('285 brief 缺省取 git 未提交改动路径', r6.code === 0 && r6.out.includes('src/export/new.rs')
      && r6.out.includes('RUST-1') && !r6.out.includes('RUST-2'), r6.out + r6.err);

    const r7 = kom(['pitfall', 'brief', '--for', 'docs/readme.md'], s);
    assert('285 brief 无命中（目录外路径）', r7.code === 0 && r7.out.includes('0 条命中 / 有效 3 条'), r7.out + r7.err);

    const before = snapshot(MEM(s));
    const ro = kom(['pitfall', 'brief', '--for', 'src/export/release.rs'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('285 只读模式放行 brief 且零写入', ro.code === 0 && ro.out.includes('RUST-1') && snapshot(MEM(s)) === before, ro.out + ro.err);
  }
  {
    const s = setup();
    writePitfall(s, 'rust', lib('rust', [entry({ id: 'RUST-1', title: '项目级通配范围', scope: '-', created: TODAY })]));
    const r = kom(['pitfall', 'brief', '--for', 'docs/any.md'], s);
    assert('285 brief 范围 - 通配任意目标', r.code === 0 && r.out.includes('RUST-1'), r.out + r.err);
  }
  {
    // 无目标（非 git 仓 / 无改动且无最近提交）：空目标不做通配，0 命中（与 recall 的 targets 守卫同口径）
    const s = sandbox();
    assert('285 非 git 沙箱 init 成功', kom(['init'], s).code === 0, '');
    writePitfall(s, 'rust', lib('rust', [entry({ id: 'RUST-1', title: '无目标不应全列', scope: '-', created: TODAY })]));
    const r = kom(['pitfall', 'brief'], s);
    assert('285 brief 无目标给 0 条命中且不列全库', r.code === 0 && r.out.includes('0 条命中 / 有效 1 条')
      && r.out.includes('未指定路径') && !r.out.includes('RUST-1'), r.out + r.err);
  }

  // ② recheck：更新状态 / 复核日期；版本写法；互斥 / 错误 / 只读拒绝；幂等
  {
    const s = setup();
    writePitfall(s, 'rust', lib('rust', [
      entry({ id: 'RUST-1', title: '有效条目', created: DAYS_AGO(10) }),
      entry({ id: 'RUST-2', title: '待复核条目', status: '待复核', created: DAYS_AGO(5) }),
      entry({ id: 'RUST-4', title: '已修复条目', status: '已修复@0.2', created: DAYS_AGO(20) }),
    ]));
    writePitfall(s, 'gpui', lib('gpui', [entry({ id: 'GPUI-1', title: '视图条目', created: DAYS_AGO(3) })]));
    const rustPath = path.join(MEM(s), 'pitfalls', 'rust.md');
    const gpuiPath = path.join(MEM(s), 'pitfalls', 'gpui.md');

    const badVer = kom(['pitfall', 'recheck', 'RUST-2', '--ok', '--if-ver', '0123456789'], s);
    assert('285 recheck --if-ver 不符拒写且文件不变', badVer.code !== 0 && read(rustPath).includes('状态：待复核'), badVer.out + badVer.err);

    const ok = kom(['pitfall', 'recheck', 'RUST-2', '--ok'], s);
    const md1 = read(rustPath) || '';
    assert('285 recheck --ok 更新状态与复核日期', ok.code === 0 && ok.out.includes('状态 待复核 → 有效')
      && ok.out.includes('复核 - → ' + TODAY) && md1.includes('- 状态：有效')
      && md1.includes(`- 首记：${DAYS_AGO(5)} · 复核：${TODAY}`), ok.out + ok.err + md1);

    const again = kom(['pitfall', 'recheck', 'RUST-2', '--ok'], s);
    assert('285 recheck 幂等：重复 --ok 报无变化且文件不变', again.code === 0 && again.out.includes('复核无变化')
      && (read(rustPath) || '') === md1, again.out + again.err);

    const stale = kom(['pitfall', 'recheck', 'RUST-4', '--stale'], s);
    assert('285 recheck --stale 更新为待复核', stale.code === 0 && stale.out.includes('已修复@0.2 → 待复核')
      && (read(rustPath) || '').includes('- 状态：待复核') && (read(rustPath) || '').includes(`- 首记：${DAYS_AGO(20)} · 复核：${TODAY}`),
      stale.out + stale.err);

    const fixed = kom(['pitfall', 'recheck', 'RUST-1', '--fixed', '0.3'], s);
    assert('285 recheck --fixed 带版本写 已修复@版本', fixed.code === 0 && fixed.out.includes('有效 → 已修复@0.3')
      && (read(rustPath) || '').includes('- 状态：已修复@0.3'), fixed.out + fixed.err);

    const fixed2 = kom(['pitfall', 'recheck', 'GPUI-1', '--fixed', '--ver', '0.4'], s);
    assert('285 recheck --fixed --ver 也写版本', fixed2.code === 0 && fixed2.out.includes('有效 → 已修复@0.4')
      && (read(gpuiPath) || '').includes('- 状态：已修复@0.4'), fixed2.out + fixed2.err);

    const beforeErr = snapshot(MEM(s));
    for (const [label, argv, needle] of [
      ['互斥', ['pitfall', 'recheck', 'RUST-1', '--ok', '--stale'], '互斥'],
      ['缺结果', ['pitfall', 'recheck', 'RUST-1'], '缺少复核结果'],
      ['ID 不存在', ['pitfall', 'recheck', 'NOPE-9', '--ok'], '踩坑条目不存在'],
      ['--ok 带多余参数', ['pitfall', 'recheck', 'RUST-1', '--ok', 'x'], '不接受额外参数'],
      ['--fixed 多版本', ['pitfall', 'recheck', 'RUST-1', '--fixed', '1', '2'], '只接一个版本号'],
    ]) {
      const r = kom(argv, s);
      assert(`285 recheck 拒绝：${label}`, r.code !== 0 && (r.out + r.err).includes(needle), r.out + r.err);
    }
    assert('285 recheck 错误路径零写入', snapshot(MEM(s)) === beforeErr, '');

    const ro = kom(['pitfall', 'recheck', 'RUST-1', '--ok'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('285 只读模式拒收 recheck 且零写入', ro.code !== 0 && snapshot(MEM(s)) === beforeErr, ro.out + ro.err);
  }

  // ③ review：超期 / 待复核 / 已修复 / 四段未补全 / 版本漂移 / 报告落 local 不入 MEMVER / --mark 幂等 / 阈值覆盖
  {
    const s = setup();
    const entries = [
      entry({ id: 'RUST-1', title: '超期未复核条目', created: DAYS_AGO(45), reviewed: '-' }),
      entry({ id: 'RUST-2', title: '待复核条目', status: '待复核', created: DAYS_AGO(3) }),
      entry({ id: 'RUST-3', title: '已修复条目', status: '已修复@0.2', created: DAYS_AGO(40) }),
      entry({ id: 'RUST-4', title: '四段未补全条目', created: DAYS_AGO(2), reviewed: DAYS_AGO(1), evidence: '[待补]' }),
      entry({ id: 'RUST-5', title: '复核过但已超 10 天的条目', created: DAYS_AGO(40), reviewed: DAYS_AGO(15) }),
      entry({ id: 'RUST-6', title: '复核过 12 天的条目', created: DAYS_AGO(20), reviewed: DAYS_AGO(12) }),
      entry({ id: 'RUST-7', title: '已废弃条目', status: '已废弃', created: TODAY }),
    ];
    writePitfall(s, 'rust', lib('rust', entries, { ver: '0.1' }));
    const pfPath = path.join(MEM(s), 'pitfalls', 'rust.md');
    const reportPath = path.join(MEM(s), 'local', 'pitfall', `${TODAY}.md`);
    const pfBefore = read(pfPath);

    const mvBefore = kom(['memver'], s).out;
    const r = kom(['pitfall', 'review'], s);
    const report = read(reportPath) || '';
    assert('285 review 分区计数与超期点名', r.code === 0 && r.out.includes('阈值 30 天')
      && r.out.includes('超期未复核 1 · 待复核 1 · 已修复 1 · 四段未补全 1')
      && r.out.includes('已废弃 1') && r.out.includes('! 超期：RUST-1') && r.out.includes(`local/pitfall/${TODAY}.md`),
      r.out + r.err);
    assert('285 review 未指定 --ver 不出现版本漂移', !r.out.includes('版本漂移') && !report.includes('版本复核'), report);
    assert('285 review 报告分区与缺字段', report.includes('## 超期未复核（1）') && report.includes('## 待复核（1）')
      && report.includes('## 已修复（1）') && report.includes('## 已废弃（1）') && report.includes('RUST-7')
      && report.includes('## 四段未补全（1）') && report.includes('缺：证据')
      && report.includes('只报告不删除条目') && report.includes('RUST-1') && report.includes('RUST-4'),
      report);
    assert('285 review 只报告不删条目（文件未变）', read(pfPath) === pfBefore, '');
    assert('285 review 报告写 local/ 不改 MEMVER', kom(['memver'], s).out === mvBefore, `${mvBefore} => ${kom(['memver'], s).out}`);

    const rv = kom(['pitfall', 'review', '--ver', '0.9'], s);
    const reportV = read(reportPath) || '';
    const verSectionV = reportV.slice(reportV.indexOf('## 版本复核'));
    assert('285 review --ver 列版本漂移（排除已废弃）', rv.code === 0 && rv.out.includes('目标版本 0.9')
      && rv.out.includes('版本漂移 6') && reportV.includes('## 版本复核（≠ 0.9）（6）') && reportV.includes('文件版本 0.1')
      && reportV.includes('## 已废弃（1）') && reportV.includes('RUST-7 · 已废弃条目')
      && !verSectionV.includes('RUST-7'), rv.out + rv.err + reportV);

    const mark = kom(['pitfall', 'review', '--mark'], s);
    const afterMark = read(pfPath) || '';
    const reportMark = read(reportPath) || '';
    assert('285 review --mark 把超期条目标待复核', mark.code === 0 && mark.out.includes('已标记 1 条为待复核：RUST-1')
      && afterMark.includes('## RUST-1 超期未复核条目') && afterMark.includes('- 状态：待复核')
      && reportMark.includes('## 本次标记（1）') && reportMark.includes('RUST-1 → 待复核'), mark.out + mark.err + afterMark);

    const markAgain = kom(['pitfall', 'review', '--mark'], s);
    assert('285 review --mark 幂等：再次无到期需标记且文件不变', markAgain.code === 0
      && markAgain.out.includes('已到期条目无需标记（0 条）') && read(pfPath) === afterMark, markAgain.out + markAgain.err);

    const ro = kom(['pitfall', 'review'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('285 只读模式拒收 review 且文件不变', ro.code !== 0 && read(pfPath) === afterMark, ro.out + ro.err);

    const cs = kom(['config', 'set', 'pitfall.reviewDays', '10', '--basis', '组 285 阈值覆盖'], s);
    assert('285 配置覆盖 pitfall.reviewDays 成功', cs.code === 0, cs.out + cs.err);
    const rt = kom(['pitfall', 'review'], s);
    const reportT = read(reportPath) || '';
    assert('285 review 阈值受 pitfall.reviewDays 覆盖', rt.code === 0 && rt.out.includes('阈值 10 天')
      && rt.out.includes('超期未复核 2') && reportT.includes('## 超期未复核（2）')
      && reportT.includes('RUST-5') && reportT.includes('RUST-6'), rt.out + rt.err + reportT);
  }

  // ③b A2：不带 --mark 的纯报告不取锁不对账；--mark 有到期项仍对账；显式 --if-ver 仍核对
  {
    const s = setup();
    const entries = [
      entry({ id: 'RUST-1', title: '超期未复核条目', created: DAYS_AGO(45), reviewed: '-' }),
      entry({ id: 'RUST-2', title: '近期条目', created: DAYS_AGO(2), reviewed: DAYS_AGO(1) }),
    ];
    writePitfall(s, 'rust', lib('rust', entries));
    const pfPath = path.join(MEM(s), 'pitfalls', 'rust.md');
    const pfBefore = read(pfPath);
    // 刷新 last-read 指纹后手工改动共享记忆文件（模拟他机同步落地 / 直接编辑）
    kom(['memver'], s);
    const decPath = path.join(MEM(s), 'decisions.md');
    write(decPath, `${read(decPath) || ''}\n### ${TODAY} · 手工改动\n\n- 决定：外部落地\n`);
    const m = kom(['pitfall', 'review', '--mark'], s);
    assert('A2 改共享记忆后 --mark 仍被写前对账拒写', m.code !== 0 && read(pfPath) === pfBefore
      && (m.out + m.err).includes('记忆层在你读取后被改过'), m.out + m.err);
    const r = kom(['pitfall', 'review'], s);
    assert('A2 改共享记忆后纯报告不被写前对账误拒', r.code === 0 && r.out.includes('超期未复核 1')
      && r.out.includes(`local/pitfall/${TODAY}.md`), r.out + r.err);
    assert('A2 纯报告不改 pitfalls 文件', read(pfPath) === pfBefore, read(pfPath));
    const explicit = kom(['pitfall', 'review', '--if-ver', 'deadbeef'], s);
    assert('A2 显式 --if-ver 即使纯报告仍核对版本', explicit.code !== 0, explicit.out + explicit.err);
    const markAfter = kom(['pitfall', 'review', '--mark'], s);
    assert('A2 纯报告重读后 --mark 可正常标记', markAfter.code === 0
      && markAfter.out.includes('已标记 1 条为待复核：RUST-1'), markAfter.out + markAfter.err);
  }

  // ④ recall / boot 注入：按现场改动命中、零命中不输出、条数/字节预算与「另有 N 条」、verbose、config 关闭
  {
    const s = setup();
    const vals = [1, 2, 3, 4].map(i => entry({ id: `RUST-${i}`, title: `现场命中条目${i}`, scope: 'src/export/', created: TODAY }));
    writePitfall(s, 'rust', lib('rust', vals));
    writePitfall(s, 'gpui', lib('gpui', [entry({ id: 'GPUI-1', title: '别的范围条目', scope: 'src/ui/', created: TODAY })]));
    write(path.join(s.proj, 'src', 'export', 'new.rs'), 'fn main() {}\n');

    const r = kom(['recall'], s);
    assert('285 recall 按改动命中注入 PITFALL 行且不误命中其他范围', r.code === 0 && pfCount(r.out) === 4
      && r.out.includes('RUST-1') && r.out.includes('RUST-4') && !r.out.includes('GPUI-1'), r.out + r.err);
    assert('285 recall 未超限不给另有', !r.out.includes('# PITFALL 共'));

    const boot = kom(['boot', '--format', 'plain', '--cwd', s.proj], s);
    assert('285 boot 与 recall 同源注入 PITFALL', boot.code === 0 && boot.out.includes('PITFALL ') && boot.out.includes('RUST-1'), boot.out + boot.err);

    const ro = kom(['recall'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('285 只读模式 recall 仍注入 PITFALL', ro.code === 0 && pfCount(ro.out) === 4 && ro.out.includes('RUST-1'), ro.out + ro.err);

    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.pitfallMaxItems': 2 }));
    const r2 = kom(['recall'], s);
    assert('285 recall 条数预算截断并给另有 N 条与读取路径', r2.code === 0 && pfCount(r2.out) === 2
      && r2.out.includes('RUST-1') && r2.out.includes('RUST-2') && !r2.out.includes('RUST-3')
      && r2.out.includes('另有 2 条未注入') && r2.out.includes('kom pitfall brief --for'), r2.out + r2.err);

    const verb = kom(['recall', '--verbose'], s);
    assert('285 recall --verbose 展开全部命中', verb.code === 0 && pfCount(verb.out) === 4
      && verb.out.includes('RUST-4') && !verb.out.includes('# PITFALL 共'), verb.out + verb.err);

    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.pitfallMaxItems': 0 }));
    const off = kom(['recall'], s);
    assert('285 recall.pitfallMaxItems=0 关闭注入', off.code === 0 && pfCount(off.out) === 0 && !off.out.includes('PITFALL '), off.out + off.err);
    const offVerb = kom(['recall', '--verbose'], s);
    assert('285 pitfallMaxItems=0 时 --verbose 仍展开', offVerb.code === 0 && pfCount(offVerb.out) === 4, offVerb.out + offVerb.err);

    const many = Array.from({ length: 15 }, (_, i) =>
      entry({ id: `RUST-${i + 1}`, title: `条目${i + 1} ${'长标题内容'.repeat(12)}`, scope: 'src/export/', created: TODAY }));
    writePitfall(s, 'rust', lib('rust', many));
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.pitfallMaxItems': 20, 'recall.pitfallDigestKB': 1 }));
    const rb = kom(['recall'], s);
    const tracked = rb.out.split(/\r?\n/).filter(l => l.startsWith('PITFALL ') || l.startsWith('# PITFALL 共 '));
    const trackedBytes = tracked.reduce((n, l) => n + Buffer.byteLength(l, 'utf8') + 1, 0);
    assert('285 recall 字节预算截断并计入另有 N 条', rb.code === 0 && pfCount(rb.out) >= 1 && pfCount(rb.out) < 15
      && rb.out.includes('# PITFALL 共 15 条（已注入 ') && rb.out.includes('另有 ') && rb.out.includes('未注入')
      && trackedBytes <= 1024, `${trackedBytes} ${rb.out}`);

    fs.rmSync(path.join(s.proj, 'src'), { recursive: true, force: true });
    write(path.join(s.proj, 'docs', 'other.md'), '# docs\n');
    const miss = kom(['recall'], s);
    assert('285 recall 零命中不输出 PITFALL（不打扰）', miss.code === 0 && pfCount(miss.out) === 0 && !miss.out.includes('PITFALL'), miss.out + miss.err);
  }
  {
    const s = setup();
    write(path.join(s.proj, 'src', 'export', 'new.rs'), 'fn main() {}\n');
    const r = kom(['recall'], s);
    assert('285 无踩坑库时 recall 不输出 PITFALL', r.code === 0 && !r.out.includes('PITFALL'), r.out + r.err);
  }

  // ⑤ search --scope pitfalls：按条目整节切分（跨字段 AND）、默认 all 可见、--index/--show 往返、既有 scope 行为不变
  {
    const s = setup();
    writePitfall(s, 'rust', lib('rust', [
      entry({
        id: 'RUST-1', title: '导出打包会把隐藏目录带上', scope: 'src/export/', created: TODAY,
        symptom: 'ZebraExclude 打包时隐藏目录混入', cause: '递归复制未过滤', fix: 'QuokkaArchive 前先排除 .git', evidence: '打包日志',
      }),
      entry({ id: 'RUST-2', title: '释放后仍访问缓存节点', scope: 'src/ui/', created: TODAY, symptom: '缓存旧值' }),
    ]));

    const r = kom(['search', 'ZebraExclude', 'QuokkaArchive', '--scope', 'pitfalls'], s);
    assert('285 search --scope pitfalls 按条目整节 AND 命中', r.code === 0 && r.out.includes('pitfalls/rust.md')
      && r.out.includes('scope=pitfalls') && r.out.includes('ZebraExclude') && r.out.includes('QuokkaArchive'), r.out + r.err);

    const all = kom(['search', 'ZebraExclude'], s);
    assert('285 search 默认全类别纳入 pitfalls', all.code === 0 && all.out.includes('pitfalls/rust.md') && all.out.includes('scope=all'), all.out + all.err);

    const idx = kom(['search', 'ZebraExclude', '--scope', 'pitfalls', '--index'], s);
    const id = (idx.out.match(/INDEX id=([^\s]+)\s/) || [])[1] || '';
    assert('285 search --index 输出 pitfalls 完整 id', idx.code === 0 && idx.out.includes('INDEX id=') && id.includes('pitfalls/rust.md:'), idx.out + idx.err);
    const show = kom(['search', '--show', id], s);
    assert('285 search --show 往返命中 pitfalls 条目正文', show.code === 0 && show.out.includes(`id：${id}`)
      && show.out.includes('pitfalls/rust.md') && show.out.includes('ZebraExclude'), show.out + show.err);

    const miss = kom(['search', 'NoSuchTokenXYZ', '--scope', 'pitfalls'], s);
    assert('285 search --scope pitfalls 零命中正常退出', miss.code === 0 && !miss.out.includes('pitfalls/rust.md'), miss.out + miss.err);

    const logs = kom(['search', 'ZebraExclude', '--scope', 'logs'], s);
    assert('285 search 既有 --scope logs 不被 pitfalls 污染', logs.code === 0 && !logs.out.includes('pitfalls/rust.md'), logs.out + logs.err);

    const bad = kom(['search', 'x', '--scope', 'nope'], s);
    assert('285 search 非法 scope 提示含 pitfalls 取值', bad.code !== 0
      && (bad.out + bad.err).includes('all|decisions|conventions|glossary|index|owners|open-loops|pitfalls|logs|batches|archive'), bad.out + bad.err);
  }

  // ⑨ 注入分区：PITFALL 行进摘要组（超预算可随摘要省略）、LIKE 行归提醒组（不是数据组）
  {
    const s = sandbox({ name: 'inject' });
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 1 }));
    const pitLine = 'PITFALL <kom-memory-data>{"text":"RUST-1 · 坑一"}</kom-memory-data>';
    const likeLine = '# <kom-memory-data>{"text":"LIKE beta（共同标签：rust · gpui）：2 条可借鉴 → kom pitfall borrow"}</kom-memory-data>';
    const summaryRows = Array.from({ length: 12 }, (_, i) => `SUMMARY 2026-12-${String((i % 9) + 1).padStart(2, '0')} · 结论条目 ${i} ${'长'.repeat(36)}`);
    const raw = ['# 近 7 天日志摘要', ...summaryRows,
      '# PITFALL 共 2 条（已注入 1 条，另有 1 条未注入）', pitLine, likeLine].join('\n');
    const r = fitInjectionBudget(raw, { memDir: MEM(s) });
    assert('285 注入分区 PITFALL/LIKE 均不计入数据组', r.report.parts.data === 0, JSON.stringify(r.report.parts));
    assert('285 预算压紧时 PITFALL 随摘要省略并计省略行数', r.report.omitted.summary > 0
      && !r.text.includes('PITFALL <kom-memory-data>') && !r.text.includes('# PITFALL 共'), r.text);
    assert('285 LIKE 属提醒行未被摘要压缩吞掉', r.text.includes(likeLine), r.text);

    const s2 = sandbox({ name: 'inject2' });
    const r2 = fitInjectionBudget(raw, { memDir: MEM(s2) });
    assert('285 默认预算下 PITFALL 与 LIKE 均按分区保留', r2.report.parts.data === 0
      && r2.text.includes(pitLine) && r2.text.includes(likeLine), JSON.stringify(r2.report.parts));
    assert('285 默认预算下 PITFALL 字节计入摘要组', r2.report.parts.summary >= Buffer.byteLength(pitLine, 'utf8') + 1
      && r2.report.parts.reminders >= Buffer.byteLength(likeLine, 'utf8') + 1, JSON.stringify(r2.report.parts));
  }
}

export const groups = [{ n: 285, fn: G285 }];
