// groups-ch.mjs — 卡 01：统一信任状态 entryTrust 六态单点与读侧复用（组 274）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import * as md from '../lib/markdown.mjs';
import * as decisionsRead from '../lib/decisions-read.mjs';

const libSource = (f) => read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';

function G274() {
  group('统一信任状态 entryTrust 六态单点与读侧复用（组 274）');
  const { entryTrust } = md;
  const TODAY_T = '2026-12-26';

  // ① 纯函数表驱动：六态优先级、notYet 正交、防误报、标签词区分
  {
    const cases = [
      ['[已废弃]+[已验证] → superseded', '- 2026-12-01 · 结论 [已废弃] [已验证 2026-12-20]', {}, 'superseded', '已废弃'],
      ['[已废弃]+过期区间 → superseded', '- 2026-12-01 · 结论 [已废弃] @2026-01-01..2026-06-01', {}, 'superseded', '已废弃'],
      ['@过期+[待验证] → expired', '- 2026-12-01 · 结论 [待验证] @2026-01-01..2026-06-01', {}, 'expired', '已过期（止于 2026-06-01）'],
      ['[待确认] → candidate', '- 2026-12-01 · 结论 [待确认]', {}, 'candidate', '待确认'],
      ['[待验证] → candidate', '- 2026-12-01 · 结论 [待验证]', {}, 'candidate', '待验证'],
      ['[待核实] → candidate', '- 2026-12-01 · 结论 [待核实]', {}, 'candidate', '待核实'],
      ['[待确认]+[已验证] → candidate', '- 2026-12-01 · 结论 [待确认] [已验证 2026-12-01]', {}, 'candidate', '待确认'],
      ['[待复核]+[已验证] → stale', '- 2026-12-01 · 结论 [待复核] [已验证 2026-12-01]', {}, 'stale', '待复核'],
      ['仅 [已验证] → verified', '- 2026-12-01 · 结论 [已验证 2026-12-01]', {}, 'verified', '已验证（2026-12-01）'],
      ['完全无标记 → active', '- 2026-12-01 · 普通未标记结论', {}, 'active', '当前/未标记废弃'],
      ['反引号内 [待验证] → active', '- 2026-12-01 · 说明 `` `[待验证]` `` 用法', {}, 'active', '当前/未标记废弃'],
      ['行内反引号 [待验证] → active', '- 2026-12-01 · 说明 `[待验证]` 用法', {}, 'active', '当前/未标记废弃'],
      ['元说明「写成 [待验证]」→ active', '写成 [待验证] 表示待复核', {}, 'active', '当前/未标记废弃'],
      ['元说明「标 [待确认]」→ active', '- 约定：低置信就标 [待确认]', {}, 'active', '当前/未标记废弃'],
      ['[待提升] → 非 candidate（active）', '- 2026-12-01 · 跨项目习惯 [待提升]', {}, 'active', '当前/未标记废弃'],
      ['全角【待验证】不算规范 candidate', '- 2026-12-01 · 结论【待验证】', {}, 'active', '当前/未标记废弃'],
      ['围栏内 [待验证] → active', '- 示例：\n```md\n- [待验证]\n```', {}, 'active', '当前/未标记废弃'],
      ['[已过期] 无 @止 → expired 不伪造日期', '- 2026-12-01 · 旧结论 [已过期]', {}, 'expired', '已过期'],
      ['@未到期 → active 且 notYet', '- 结论 @2027-01-01..2027-12-31', {}, 'active', `未生效（起于 2027-01-01）`],
      ['同行「标 [待确认]；本条 [待确认]」取第二处真标记', '说明标 [待确认]；本条 [待确认]', {}, 'candidate', '待确认'],
      ['HTML 注释内 [待验证] → active', '<!-- [待验证] -->\n- 普通条目', {}, 'active', '当前/未标记废弃'],
      ['[待复核] 带前缀日期返回 since', '- 2026-12-05 · 结论 [待复核]', {}, 'stale', '待复核'],
    ];
    for (const [name, input, opts, wantState, wantLabel] of cases) {
      const r = entryTrust(input, { today: TODAY_T, ...opts });
      assert(`274 纯函数 ${name}`, r.state === wantState && r.label === wantLabel, JSON.stringify(r));
    }
    const v = entryTrust('- [已验证 2026-12-01]', { today: TODAY_T });
    assert('274 verified 的 since 为验证日期', v.since === '2026-12-01', JSON.stringify(v));
    const sup = entryTrust('### 2026-11-03 · 旧方案 [已废弃 → 见 新方案甲]', { today: TODAY_T });
    assert('274 superseded 解析 by 与 since', sup.by === '新方案甲' && sup.since === '2026-11-03', JSON.stringify(sup));
    const staleR = entryTrust('- 2026-12-05 · 结论 [待复核]', { today: TODAY_T });
    assert('274 stale 的 since 取条目日期', staleR.since === '2026-12-05', JSON.stringify(staleR));
    const supTargetOnly = entryTrust('旧方案 [已废弃 → 见 2026-12-20 条目]', { today: TODAY_T });
    assert('274 superseded 无前缀日期时不误取指向里的日期', supTargetOnly.since === undefined, JSON.stringify(supTargetOnly));
    const ny = entryTrust('- 候选 [待验证] @2027-02-01..2027-12-31', { today: TODAY_T });
    assert('274 notYet 正交：candidate 不吞、notYet:true 且后缀保留',
      ny.state === 'candidate' && ny.notYet === true && ny.label.includes('待验证') && ny.label.includes('未生效（起于 2027-02-01）'),
      JSON.stringify(ny));
    const unit = md.searchUnits('- 2026-12-01 · 单元对象 [待核实]\n')[0];
    const ur = entryTrust(unit, { today: TODAY_T });
    assert('274 兼容 search unit 对象', ur.state === 'candidate' && ur.label === '待核实', JSON.stringify(ur));
    assert('274 未标日期时 label 仍稳定且不误标 verified',
      (() => { const r = entryTrust('随便一句普通结论', { today: TODAY_T }); return r.state === 'active' && r.label === '当前/未标记废弃'; })());
  }

  // ② 共享正则单点：VERIFIED_RE 从 markdown 导出，timeliness 不再私有定义字面正则
  {
    const timelinessSrc = libSource('timeliness.mjs');
    assert('274 markdown 导出 VERIFIED_RE 且 timeliness 复用',
      md.VERIFIED_RE instanceof RegExp
        && /import\s*\{[^}]*\bVERIFIED_RE\b[^}]*\}\s*from\s*['"]\.\/markdown\.mjs['"]/.test(timelinessSrc)
        && !/const\s+VERIFIED_RE\s*=\s*\//.test(timelinessSrc),
      timelinessSrc.slice(0, 900));
  }

  // ③ search CLI 默认输出：状态段由 entryTrust 驱动，后缀与排序降权契约不变
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'), [
      '# 约定', '',
      '- 2026-12-01 · kwtrust01 普通未标记条目',
      '- 2026-12-01 · kwtrust02 候选确认 [待确认]',
      '- 2026-12-01 · kwtrust03 候选验证 [待验证]',
      '- 2026-12-01 · kwtrust04 候选核实 [待核实]',
      '- 2026-12-01 · kwtrust05 显式待复核 [待复核] [已验证 2026-12-20]',
      '- 2026-12-01 · kwtrust06 已验证条目 [已验证 2026-12-01]',
      '- 2026-12-01 · kwtrust07 废弃条目 [已废弃] [已验证 2026-12-20]',
      '- 2026-12-01 · kwtrust08 区间过期 @2026-01-01..2026-06-01 [待验证]',
      '- 2026-12-01 · kwtrust09 标签过期 [已过期]',
      '- 2026-12-01 · kwtrust10 未到期条目 @2099-01-01..2099-12-31',
      '- 2026-12-01 · kwtrust11 候选未到期 [待确认] @2099-01-01..2099-12-31',
      '',
    ].join('\n'));
    const r = kom(['search', 'kwtrust'], s);
    assert('274 search kwtrust 退出 0', r.code === 0, r.out + r.err);
    const got = {};
    for (let i = 1; i <= 11; i++) {
      const kw = `kwtrust${String(i).padStart(2, '0')}`;
      const sub = kom(['search', kw], s);
      const sm = sub.out.match(/ · 状态：([^\n]+)/);
      got[kw] = sm ? sm[1] : undefined;
    }
    const want = {
      kwtrust01: '当前/未标记废弃',
      kwtrust02: '待确认',
      kwtrust03: '待验证',
      kwtrust04: '待核实',
      kwtrust05: '待复核',
      kwtrust06: '已验证（2026-12-01）',
      kwtrust07: '已废弃',
      kwtrust08: '已过期（止于 2026-06-01）',
      kwtrust09: '已过期',
      kwtrust10: '未生效（起于 2099-01-01）',
      kwtrust11: '待确认 · 未生效（起于 2099-01-01）',
    };
    for (const [k, label] of Object.entries(want)) {
      assert(`274 search ${k} 状态段为「${label}」`, got[k] === label, `${got[k]} 全文：${r.out}`);
    }
    // 排序契约用独立前缀 kwrank（open-loops 2 条 + conventions 4 条）：普通/候选在前，已废弃/已过期垫底
    write(path.join(MEM(s), 'open-loops.md'), [
      '# 未竟事项（open-loops）', '',
      '## 当前焦点', '- [ ] kwrankA 普通焦点', '',
      '## 下一步', '',
      '- [ ] kwrankB 候选焦点 [待验证]', '',
    ].join('\n'));
    write(path.join(MEM(s), 'conventions.md'), [
      '# 约定', '',
      '- kwrankC 普通条目', '- kwrankD 候选条目 [待验证]',
      '- kwrankE 废弃条目 [已废弃]', '- kwrankF 过期条目 @2026-01-01..2026-06-01', '',
    ].join('\n'));
    const rkOut = kom(['search', 'kwrank', '--scope', 'all'], s).out;
    const states = [...rkOut.matchAll(/^\d+\. .*? · 状态：([^\n]+)$/gm)].map(m => m[1]);
    assert('274 已废弃与区间过期排在普通/候选之后（降权与 top5 口径不变）',
      states.length === 6 && states.slice(0, 4).every(st => st === '当前/未标记废弃' || st === '待验证')
        && states.slice(4).every(st => st === '已废弃' || st.startsWith('已过期（止于')),
      states.join(' | '));
  }

  // ④ liveDecisions 只排 superseded：candidate / expired 条目仍算活决策
  {
    const mdText = [
      '# 决策记录', '',
      '### 2026-12-20 · 活决策候选甲', '- 决定：甲 [待确认]', '',
      '### 2026-12-21 · 活决策过期区间乙', '- 决定：乙 @2026-01-01..2026-06-01', '',
      '### 2026-12-22 · 废决策标签丙 [已废弃 → 见 2026-12-20]', '- 原因：被替代', '',
      '### 2026-12-23 · 废决策正文丁', '- 决定：丁', '- 后续标 [已废弃]', '',
    ].join('\n');
    const live = decisionsRead.liveDecisions ? decisionsRead.liveDecisions(mdText).map(d => d.title) : [];
    assert('274 liveDecisions 只排除 superseded（candidate / expired 保留）',
      live.length === 2 && live.some(t => t.includes('活决策候选甲')) && live.some(t => t.includes('活决策过期区间乙')),
      JSON.stringify(live));
  }

  // ⑤ ui 数据层信任状态分布复用 entryTrust（不改已废弃统计口径与 HTML 版式）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'), [
      '# 约定', '',
      '- 2026-12-01 · ui 信任夹具普通条目',
      '- 2026-12-01 · ui 信任夹具候选 [待验证]',
      '- 2026-12-01 · ui 信任夹具已验证 [已验证 2026-12-10]',
      '- 2026-12-01 · ui 信任夹具废弃 [已废弃]',
      '',
    ].join('\n'));
    const code = [
      `const { findProject } = await import(${JSON.stringify(pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts/lib/project.mjs')).href)});`,
      `const { collectUiData } = await import(${JSON.stringify(pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts/lib/ui.mjs')).href)});`,
      'const proj = findProject(process.cwd());',
      'console.log("__TRUST__" + JSON.stringify(collectUiData(proj).life.trustStates || null));',
    ].join('\n');
    const pr = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    const line = (pr.stdout || '').split(/\r?\n/).find(l => l.startsWith('__TRUST__'));
    const dist = line ? JSON.parse(line.slice('__TRUST__'.length)) : null;
    assert('274 ui life.trustStates 分布来自 entryTrust 且废弃总数口径不变',
      dist && dist.candidate >= 1 && dist.verified >= 1 && dist.superseded >= 1 && dist.active >= 1,
      `${pr.stderr || ''} ${line || '(无输出)'}`);
    const uiSrc = libSource('ui.mjs');
    const lcSrc = libSource('lifecycle.mjs');
    assert('274 ui 数据层源码不出现私有已废弃正则副本', !/\\\[已废弃/.test(uiSrc), uiSrc.slice(0, 300));
    assert('274 信任分布由 lifecycle 经 entryTrust 单点产出',
      /import\s*\{[^}]*\bentryTrust\b[^}]*\}\s*from\s*['"]\.\/markdown\.mjs['"]/.test(lcSrc)
        && /entryTrust\(u\)\.state/.test(lcSrc), lcSrc.slice(0, 600));
  }
}

export const groups = [{ n: 274, fn: G274 }];
