// 三处小修回归（组 73）：从 groups-f.mjs 拆出，控制单组文件体积
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function G73() {
  group('三处小修：close 接棒 / 省略入口 / 低命中扩展（E5）');

  // D-16
  const s1 = sandbox({ git: true });
  kom(['init', '--global'], s1);
  kom(['init'], s1);
  const lp = path.join(MEM(s1), 'open-loops.md');
  write(lp, read(lp).replace('## 下一步', '## 下一步\n- [ ] 下一步事项甲'));
  kom(['batch', 'new', 'b'], s1);
  kom(['batch', 'add', 'C1', '测试卡'], s1);
  kom(['batch', 'start', 'C1'], s1);
  kom(['batch', 'done', 'C1'], s1);
  const cl = kom(['batch', 'close'], s1);
  assertIncludes('E5 close 回显焦点来源', cl.out, '焦点已接');
  const focusSec = read(lp).slice(read(lp).indexOf('## 当前焦点'));
  assert('E5 焦点接下一步首条', focusSec.includes('下一步事项甲'), focusSec.slice(0, 300));

  // D-13
  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  write(path.join(MEM(s2), 'decisions.md'),
    `# 决策\n\n${Array.from({ length: 6 }, (_, i) => `### 2026-11-15 · 检索项${i + 1}\n\n- 决定：条目${i + 1}\n`).join('\n')}`);
  const sr = kom(['search', '检索项'], s2);
  assertIncludes('E5 省略给继续入口', sr.out, '继续查看');
  assertIncludes('E5 点名最大来源', sr.out, 'decisions.md');

  // D-14
  const s3 = sandbox({ git: true });
  kom(['init', '--global'], s3);
  kom(['init'], s3);
  // 原查询只命中 1 条；备选词来自 glossary（查询包含词条），扩展后捞回另一条并去重
  write(path.join(MEM(s3), 'glossary.md'),
    '# 术语表（glossary）\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n| 燃料账户 | 预算池 | 2026-11-15 |\n');
  write(path.join(MEM(s3), 'conventions.md'), '# 本项目必须遵守的约定\n\n- 燃料账户管理规范\n');
  write(path.join(MEM(s3), 'decisions.md'),
    '# 决策\n\n### 2026-11-15 · 燃料账户落地\n\n- 决定：备用条目\n');
  const lr = kom(['search', '燃料账户管理'], s3);
  assertIncludes('E5 低命中触发扩展', lr.out, 'glossary 扩展');
  assertIncludes('E5 扩展结果已合并', lr.out, '燃料账户落地');
  assertIncludes('E5 原命中仍在', lr.out, '燃料账户管理规范');
}

export const groups = [
  { n: 73, fn: G73 },
];
