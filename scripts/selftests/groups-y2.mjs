// tidy 与开场上限条数口径（组 161）：从 groups-y.mjs 拆出，控制单组文件体积
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, tidySandbox } from '../selftest-harness.mjs';

function G161() {
  group('K-D02 tidy 与开场上限条数口径');

  const withNext = (items) => tidySandbox([
    '# 未竟事项', '', '## 当前焦点', '', '- [ ] 当前事项', '',
    '## 下一步', '', ...items, '', '## 悬而未决', '',
  ].join('\n'));

  {
    const s = withNext(Array.from({ length: 23 }, (_, i) => `- [ ] 短待办 ${i + 1}`));
    const before = read(path.join(MEM(s), 'open-loops.md'));
    const r = kom(['tidy', '--dry-run'], s);
    assert('K-D02 短条目多数仍退出 0', r.code === 0, r.out + r.err);
    assertIncludes('K-D02 报告下一步条数超限', r.out, '条数超限：23 条 > 开场上限 12 条');
    assertIncludes('K-D02 给出语义收敛候选', r.out, '需语义收敛候选');
    assert('K-D02 不再无条件报告无需瘦身', !r.out.includes('接力棒无需瘦身：'), r.out);
    assert('K-D02 预演不改接力棒', read(path.join(MEM(s), 'open-loops.md')) === before);
    assert('K-D02 预演不建归档', read(path.join(MEM(s), 'open-loops-archive.md')) === null);
  }

  {
    const items = ['- [x] 已完成待办', ...Array.from({ length: 22 }, (_, i) => `- [ ] 短待办 ${i + 1}`)];
    const r = kom(['tidy', '--dry-run'], withNext(items));
    assertIncludes('K-D02 有机械转存候选时仍报原始条数超限', r.out, '条数超限：23 条 > 开场上限 12 条');
    assertIncludes('K-D02 机械转存与条数告警同时存在', r.out, '转出 1 条');
    const candidateLine = r.out.split(/\r?\n/).find(l => l.includes('需语义收敛候选')) || '';
    assert('K-D02 语义候选排除已完成项', !candidateLine.includes('已完成待办'), candidateLine);
  }

  {
    const r = kom(['tidy', '--dry-run'], withNext(Array.from({ length: 12 }, (_, i) => `- [ ] 短待办 ${i + 1}`)));
    assertIncludes('K-D02 12 条以内仍报告无需瘦身', r.out, '接力棒无需瘦身：');
    assert('K-D02 12 条以内不报条数超限', !r.out.includes('条数超限'), r.out);
  }
}

export const groups = [
  { n: 161, fn: G161 },
];
