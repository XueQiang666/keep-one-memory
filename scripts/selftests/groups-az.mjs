// groups-az.mjs — 组 227：开场摘要先排真待办（UG-04）
// 1) 接力棒超摘要阈值时，「下一步」非快照条目优先占前 N 位，换防快照排后，总数照常统计；
// 2) 无论快照是 `- ` 还是 `1. ` 写法都排在真待办之后；
// 3) 没有快照的接力棒，摘要条目顺序与旧输出一致（文件顺序）；
// 4) boot 与 recall 共用同一摘要排序。
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function digestNextLines(out) {
  const lines = out.split(/\r?\n/);
  const i = lines.findIndex(l => /下一步（前 \d+\/\d+ 条）：/.test(l));
  if (i === -1) return { header: '', items: [], rest: '' };
  const items = [];
  let j = i + 1;
  let rest = '';
  for (; j < lines.length && /^    /.test(lines[j]); j++) {
    const line = lines[j].trim();
    if (line.startsWith('…其余')) { rest = line; break; }
    items.push(line);
  }
  return { header: lines[i], items, rest };
}

function G227() {
  group('开场摘要：真待办优先于换防快照');

  // ① 2 条真待办埋在 30 条快照后面：摘要前 12 条必须能看到两条真待办
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const snaps = [];
    for (let i = 1; i <= 30; i++) {
      const prefix = i === 1 ? '1. ' : '- ';
      snaps.push(`${prefix}（接自焦点 2026-12-18）快照编号${String(i).padStart(2, '0')}：${'历史'.repeat(35)}`);
    }
    const todos = [
      '- [ ] 提交 P2 审计修复（0.0.117：check-actions 引号盲区 / 意图到期只认显式 due / 经验候选词元判定），补 CHANGELOG 与 kom log',
      '- [ ] 排期文档第六节未覆盖项：Node 18／POSIX CI、断电持久性、真实并发压测、宿主真机验证（源文档已不在仓库，开工前先确认是否仍有效）',
    ];
    const baton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前焦点甲', '',
      '## 下一步', '', ...snaps, ...todos, '',
      '## 悬而未决', '', '',
      '## 备注 / 现场状态', '', '- 现场：分支 master', '',
    ].join('\n');
    assert('227 夹具超摘要阈值', Buffer.byteLength(baton, 'utf8') > 4 * 1024, String(Buffer.byteLength(baton, 'utf8')));
    write(path.join(MEM(s), 'open-loops.md'), baton);
    const r = kom(['recall'], s);
    assert('227 recall 成功', r.code === 0, r.out + r.err);
    const d = digestNextLines(r.out);
    assertIncludes('227 摘要仍走大棒摘要且总数照常统计', d.header, '下一步（前 12/32 条）');
    assert('227 摘要前 12 条含两条真待办',
      d.items.some(l => l.includes('提交 P2 审计修复')) && d.items.some(l => l.includes('排期文档第六节未覆盖项')), d.items.join('\n'));
    const iTodo1 = d.items.findIndex(l => l.includes('提交 P2 审计修复'));
    const iTodo2 = d.items.findIndex(l => l.includes('排期文档第六节未覆盖项'));
    const iSnap = d.items.findIndex(l => l.includes('快照编号'));
    assert('227 真待办排在快照之前', iTodo1 >= 0 && iTodo2 >= 0 && iSnap >= 0 && iTodo1 < iSnap && iTodo2 < iSnap && iTodo1 < iTodo2,
      JSON.stringify({ iTodo1, iTodo2, iSnap, items: d.items }));
    assertIncludes('227 其余条数口径不变', d.rest, '…其余 20 条与全文见同路径');
    const rawBaton = read(path.join(MEM(s), 'open-loops.md')) || '';
    assert('227 原文件仍保留两条真待办与全部快照',
      rawBaton.includes('提交 P2 审计修复') && rawBaton.includes('排期文档第六节未覆盖项') && rawBaton.includes('快照编号30：'), '');

    const boot = kom(['boot', '--format=plain'], s, { input: '{}' });
    const b = digestNextLines(boot.out);
    assert('227 boot 摘要同样真待办优先',
      boot.code === 0 && b.items.some(l => l.includes('提交 P2 审计修复')) && b.items.some(l => l.includes('排期文档第六节未覆盖项')), boot.out + boot.err);
  }

  // ② 没有快照：摘要顺序与文件顺序一致（保持旧输出逐字节口径）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const next = Array.from({ length: 15 }, (_, i) => `- 事项编号${String(i + 1).padStart(2, '0')}`);
    const pending = Array.from({ length: 40 }, (_, i) => `- [ ] 悬着${i + 1}：${'待办占位'.repeat(30)}`);
    const baton = [
      '# 未竟事项', '',
      '## 当前焦点', '', '- [ ] 无快照焦点', '',
      '## 下一步', '', ...next, '',
      '## 悬而未决', '', ...pending, '',
      '## 备注 / 现场状态', '', '- 现场：分支 master', '',
    ].join('\n');
    assert('227 无快照夹具超摘要阈值', Buffer.byteLength(baton, 'utf8') > 4 * 1024, String(Buffer.byteLength(baton, 'utf8')));
    write(path.join(MEM(s), 'open-loops.md'), baton);
    const r = kom(['recall'], s);
    const d = digestNextLines(r.out);
    assertIncludes('227 无快照摘要头不变', d.header, '下一步（前 12/15 条）');
    const expected = next.slice(0, 12);
    assert('227 无快照摘要按原文件顺序',
      d.items.length === expected.length && expected.every((line, i) => d.items[i].includes(line)),
      JSON.stringify({ got: d.items, expected }));
    assertIncludes('227 无快照其余计数不变', d.rest, '…其余 3 条与全文见同路径');
  }
}

export const groups = [{ n: 227, fn: G227 }];
