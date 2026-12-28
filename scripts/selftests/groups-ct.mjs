// groups-ct.mjs — 组 286：踩坑库卡 03（沉淀联动）——reflect 待沉淀坑候选 / pending-pitfalls / metrics / 文档 / tidy 边界
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, readCommandReference, sandbox, write } from '../selftest-harness.mjs';

function setup() {
  const s = sandbox({ git: true });
  const g = kom(['init', '--global'], s);
  const p = kom(['init'], s);
  assert('286 沙箱 init 成功', g.code === 0 && p.code === 0, `${g.out}${g.err}${p.out}${p.err}`);
  return s;
}

function entry(id, title) {
  return [
    `## ${id} ${title}`, '',
    '- 状态：有效',
    '- 范围：-',
    `- 首记：${TODAY} · 复核：-`,
    '- 症状：症状',
    '- 根因：根因',
    '- 正解：正解',
    '- 证据：证据',
    '',
  ].join('\n');
}

function lib(tech, entries) {
  return [
    `# 技术踩坑库 · ${tech}`, '',
    `> 技术：${tech}`,
    '> 版本：0.1',
    '> 范围：-',
    `> 最后更新：${TODAY}`, '',
    ...entries,
  ].join('\n');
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

function pitSection(out) {
  const i = String(out).indexOf('待沉淀坑候选（近');
  return i >= 0 ? String(out).slice(i) : '';
}

function metricsReflect(s) {
  const raw = read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '';
  const rows = raw.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  return rows.filter(r => r.cmd === 'reflect').pop() || null;
}

function G286() {
  group('踩坑库卡 03：沉淀联动——reflect 待沉淀坑候选 / 归档纪律（组 286）');

  // ① 零候选：也打印本节（区分扫过且干净 / 没跑），pending-pitfalls.md 写「无候选」
  {
    const s = setup();
    const r = kom(['reflect'], s);
    assert('286 reflect 零候选退出 0', r.code === 0, r.out + r.err);
    assert('286 零候选也打印待沉淀坑候选本节',
      r.out.includes('待沉淀坑候选') && /待沉淀坑候选[^\n]*：0 条/.test(r.out)
      && r.out.includes('无候选：扫描 0 篇日报未发现'),
      r.out);
    assertIncludes('286 扫描量行含待沉淀坑候选计数', r.out, '待沉淀坑 0 日报/0 条候选');
    const pend = read(path.join(MEM(s), 'local', 'reflect', 'pending-pitfalls.md')) || '';
    assertIncludes('286 零候选仍写 pending-pitfalls.md', pend, '# 待沉淀坑候选');
    assertIncludes('286 零候选写明无候选', pend, '无候选：本次扫描没有带证据的踩坑结论');
    const m = metricsReflect(s);
    assert('286 metrics 单列 pitfall 计数（零候选=0，不混入 exp）',
      !!m && m.pitfall === 0 && m.exp === 0 && typeof m.missing === 'number', JSON.stringify(m));
  }

  // ② 候选识别：信号 + 证据双条件、已收录排除、非结论区/窗口外排除、来源行号、建议命令、tech 推断
  {
    const s = setup();
    const pitfallsDir = path.join(MEM(s), 'pitfalls');
    write(path.join(pitfallsDir, 'gpui.md'), lib('gpui', [entry('GPUI-1', '视图重建后上下文失效')]));
    write(path.join(pitfallsDir, 'rust.md'), lib('rust', [entry('RUST-1', '导出脚本误删目录')]));

    const lineA = '原来是因为 gpui 焦点节点在重建时被丢弃，src/ui/panel.rs 报错 ENOENT';
    const lineB = '根因在 rust 初始化顺序，命令 `kom init` 会重建目录';
    const lineC = '教训：a1b2c3d 提交把 src/export 一起删了';
    const lineD = '教训：这次构建把 dist 清空，报错 EACCES';
    const lineDup = '根因是 rust 的导出脚本漏了 .git，看到 src/export/a.rs 报错 ENOENT';
    const lineNoEv = '原来是因为这里本来就是个坑，别踩';
    const lineOtherSec = '原来是因为完成区也会写 src/x.rs 报错 ENOENT';
    const lineOld = '教训：很久以前 src/old.rs 报错 ENOENT';

    const dupAdd = kom(['pitfall', 'add', lineDup, '--tech', 'rust'], s);
    assert('286 夹具：已收录坑条目写入成功', dupAdd.code === 0, dupAdd.out + dupAdd.err);

    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`),
      '# 日志\n\n## 完成\n'
      + `- ${lineOtherSec}\n\n## 结论 / 踩坑\n\n`
      + `- ${lineA}\n- ${lineDup}\n- ${lineNoEv}\n- ${lineB}\n- ${lineC}\n- ${lineD}\n`);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(40)}.md`), `# 日志\n\n## 结论 / 踩坑\n\n- ${lineOld}\n`);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# 日志\n\n## 结论 / 踩坑\n\n- ${lineA}\n`);

    const pfBefore = read(path.join(pitfallsDir, 'gpui.md'));
    const mvBefore = kom(['memver'], s).out;
    const r = kom(['reflect'], s);
    assert('286 reflect 退出 0', r.code === 0, r.out + r.err);
    const psec = pitSection(r.out);
    assertIncludes('286 报告列出待沉淀坑候选', r.out, '待沉淀坑候选');
    assert('286 标题与信号+证据双条件命中（A 含 gpui 推断 / C 提交证据 / D 未知技术留占位）',
      psec.includes(lineA) && psec.includes(lineB) && psec.includes(lineC) && psec.includes(lineD),
      psec);
    assert('286 已收录同标题不重复提名', !psec.includes(lineDup), psec);
    assert('286 无证据信号不提名', !psec.includes(lineNoEv), psec);
    assert('286 非「结论 / 踩坑」区不提名', !psec.includes(lineOtherSec), psec);
    assert('286 窗口外旧日志不提名', !psec.includes(lineOld), psec);
    assertIncludes('286 报告给 文件:行号', psec, `log/${DAYS_AGO(1)}.md:8`);
    assertIncludes('286 同一标题跨日出现计数', psec, `log/${DAYS_AGO(1)}.md:8；证据：`);
    assertIncludes('286 tech 由已存在坑库推断（gpui）', psec, `kom pitfall add "${lineA}" --tech gpui`);
    assert('286 tech 由坑库推断（rust）',
      psec.includes('kom pitfall add "根因在 rust 初始化顺序') && psec.includes('--tech rust'), psec);
    assertIncludes('286 无法确定 tech 留 <tech>', psec, `kom pitfall add "${lineD}" --tech <tech>`);
    assertIncludes('286 报告计数 4 条候选', psec, '：4 条');
    assertIncludes('286 扫描量行含候选计数', r.out, '待沉淀坑 2 日报/4 条候选');

    const pend = read(path.join(MEM(s), 'local', 'reflect', 'pending-pitfalls.md')) || '';
    assert('286 pending-pitfalls.md 带计数 / 来源 / 证据 / 建议命令',
      pend.includes('# 待沉淀坑候选') && pend.includes('候选 4 条')
      && pend.includes(`log/${DAYS_AGO(1)}.md:8`) && pend.includes('证据：路径、报错')
      && pend.includes(`kom pitfall add "${lineA}" --tech gpui`) && !pend.includes(lineDup),
      pend);
    assert('286 不自动写踩坑库（共享记忆层不变）', (read(path.join(pitfallsDir, 'gpui.md')) || '') === pfBefore, '');
    assert('286 local/reflect/pending-pitfalls.md 不入 MEMVER', kom(['memver'], s).out === mvBefore, '');

    const m = metricsReflect(s);
    assert('286 metrics 记 pitfall 候选数与扫描量（与经验/缺词分列，不混入分母）',
      !!m && m.pitfall === 4 && typeof m.exp === 'number' && typeof m.missing === 'number'
      && m.scanned && m.scanned.pitfall === 2 && typeof m.scanned.exp === 'number',
      JSON.stringify(m));
    assert('286 扫描量行分别给待沉淀经验与待沉淀坑计数',
      /待沉淀经验 2 日报\/\d+ 条 token 结论/.test(r.out) && r.out.includes('待沉淀坑 2 日报/4 条候选'), r.out);

    // 已收录后不再提名（把 A 用建议命令落库 → 重跑 reflect 剩 3 条）
    const addA = kom(['pitfall', 'add', lineA, '--tech', 'gpui'], s);
    assert('286 把候选 A 落库成功', addA.code === 0, addA.out + addA.err);
    const r2 = kom(['reflect'], s);
    const psec2 = pitSection(r2.out);
    assert('286 已收录候选 A 重跑不再提名', r2.code === 0 && !psec2.includes(lineA)
      && psec2.includes(lineB) && psec2.includes(lineD), psec2);
    assertIncludes('286 重跑候选数变 3 条', psec2, '：3 条');
    const pend2 = read(path.join(MEM(s), 'local', 'reflect', 'pending-pitfalls.md')) || '';
    assert('286 pending-pitfalls.md 整文件覆盖而非追加', !pend2.includes(lineA) && pend2.includes(lineB), pend2);
  }

  // ③ 只读模式与既有 reflect 一致（拒收且零写入）
  {
    const s = setup();
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`), '# 日志\n\n## 结论 / 踩坑\n\n- 教训：a1b2c3d 提交把 src/export 删了\n');
    const before = snapshot(MEM(s));
    const ro = kom(['reflect'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('286 只读模式按既有 reflect 语义拒收且零写入', ro.code !== 0 && snapshot(MEM(s)) === before, ro.out + ro.err);
  }

  // ④ tidy 只搬不删：不读写 pitfalls/（不参与日志裁剪）
  {
    const s = setup();
    const pfPath = path.join(MEM(s), 'pitfalls', 'gpui.md');
    const pf = lib('gpui', [entry('GPUI-1', '视图重建后上下文失效')]);
    write(pfPath, pf);
    const big = ['# 日志', '', '## 完成', ''];
    for (let i = 0; i < 360; i++) big.push(`- ${String(i).padStart(3, '0')} 完成事项：这是一条用于把单日日志推过预算上限的较长记录 ${'x'.repeat(40)}`);
    big.push('', '## 结论 / 踩坑', '', '- 教训：a1b2c3d 提交把 src/export 删了', '');
    write(path.join(MEM(s), 'log', `${DAYS_AGO(5)}.md`), big.join('\n'));
    const t = kom(['tidy'], s);
    assert('286 tidy 退出 0', t.code === 0, t.out + t.err);
    assert('286 tidy 不改 pitfalls/（不参与日志裁剪）', (read(pfPath) || '') === pf, read(pfPath) || '');
  }

  // ⑤ 文档与 CHANGELOG 同步守卫
  {
    const d = (rel) => read(path.join(KOM_DIR_FOR_TEST, rel)) || '';
    const cap = d('references/capture-rules.md');
    assert('286 capture-rules 写明踩坑结论两个落点与待沉淀候选',
      cap.includes('踩坑结论的两个落点') && cap.includes('pitfalls/<tech>.md')
      && cap.includes('local/reflect/pending-pitfalls.md'), '');
    const arch = d('references/memory-architecture.md');
    assert('286 memory-architecture 文件职责表含 pitfalls/<tech>.md 与 pending-pitfalls.md',
      arch.includes('pitfalls/<tech>.md') && arch.includes('local/reflect/pending-pitfalls.md'), '');
    const hyg = d('references/memory-hygiene.md');
    assert('286 memory-hygiene 写明归档与复核纪律',
      hyg.includes('踩坑库的归档与复核纪律') && hyg.includes('不读写 `pitfalls/`')
      && hyg.includes('已废弃不自动搬') && hyg.includes('pitfall.reviewDays'), '');
    const zh = d('SKILL.md');
    const en = d('SKILL.en.md');
    assert('286 SKILL 中英收尾清单补 pitfall add 入口', zh.includes('kom pitfall add') && en.includes('kom pitfall add'), '');
    const ref = readCommandReference();
    assert('286 command-reference 同步待沉淀坑候选',
      ref.includes('待沉淀坑候选') && ref.includes('local/reflect/pending-pitfalls.md')
      && ref.includes('scanned.pitfall'), '');
    const cl = d('CHANGELOG.md');
    assertIncludes('286 CHANGELOG [未发布] 登记卡 03', cl, '沉淀联动卡 03');
    assertIncludes('286 CHANGELOG [未发布] 含待沉淀坑候选', cl, '待沉淀坑候选');
  }
}

export const groups = [
  { n: 286, fn: G286 },
];
