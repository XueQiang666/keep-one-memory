// groups-bx.mjs — 缺陷修复 B5：search 总上限省略与文件配额省略分家（组 264）
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const setup = () => {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
};

function G264() {
  group('search 总上限省略与文件配额省略分家（B5）');

  // ① 总上限省略：21 个文件各 1 条命中，每文件均未满 5 条，limitOmittedBy 为空
  {
    const s = setup();
    for (let i = 1; i <= 21; i++) {
      const d = `2026-11-${String(i).padStart(2, '0')}`;
      write(path.join(MEM(s), 'log', `${d}.md`),
        `# ${d} 工作日志\n\n## 结论 / 踩坑\n\n- TOTALONLYUNIQ 第 ${i} 条\n`);
    }
    const r = kom(['search', 'TOTALONLYUNIQ'], s);
    assert('264 总上限场景退出 0', r.code === 0, r.out + r.err);
    assertIncludes('264 总上限省略计数与文件配额 0', r.out, '总上限省略 1 条；文件配额省略 0 条');
    assertIncludes('264 总上限省略单独点名', r.out, '! 总上限省略 1 条');
    assert('264 无文件级明细时不再输出占位且无文件配额段',
      !r.out.includes('无文件级明细') && !r.out.includes('! 文件配额省略'), r.out);
  }

  // ② 文件配额省略：单文件 8 条命中，未触达总上限
  {
    const s = setup();
    write(path.join(MEM(s), 'conventions.md'),
      Array.from({ length: 8 }, (_, i) => `- FILEONLYUNIQ 第 ${i} 条`).join('\n') + '\n');
    const r = kom(['search', 'FILEONLYUNIQ'], s);
    assert('264 文件配额场景退出 0', r.code === 0, r.out + r.err);
    assertIncludes('264 文件配额省略计数与总上限 0', r.out, '总上限省略 0 条；文件配额省略 3 条');
    assertIncludes('264 文件配额省略段头', r.out, '! 文件配额省略 3 条（每文件上限 5 条）：');
    assertIncludes('264 文件配额省略点名文件与条数', r.out, 'conventions.md 3 条');
    assert('264 未触达总上限时不输出总上限段', !r.out.includes('! 总上限省略'), r.out);
  }

  // ③ 双条件同时命中：5 文件 × 6 条 = 30 条，前 20 条占满后既有总上限也有文件配额省略
  {
    const s = setup();
    write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
    const files = ['conventions.md', 'glossary.md', 'open-loops.md', 'decisions.md', 'batches/budget.md'];
    for (const f of files) {
      write(path.join(MEM(s), f), Array.from({ length: 6 }, (_, i) => `- BOTHCONDUNIQ item${i}`).join('\n'));
    }
    const r = kom(['search', 'BOTHCONDUNIQ'], s);
    assert('264 双条件场景退出 0', r.code === 0, r.out + r.err);
    const m = r.out.match(/总上限省略 (\d+) 条；文件配额省略 (\d+) 条；预算省略 0 条/);
    assert('264 双条件两计数合计等于省略总数（不重复计数）',
      !!m && Number(m[1]) + Number(m[2]) === 10 && Number(m[1]) > 0 && Number(m[2]) > 0, r.out);
    assertIncludes('264 双条件输出总上限明细段', r.out, '! 总上限省略');
    assertIncludes('264 双条件输出文件配额明细段', r.out, '! 文件配额省略');
    assert('264 双条件不复现无文件级明细占位', !r.out.includes('无文件级明细'), r.out);
    assertIncludes('264 双条件结果仍保留 20 条展示', r.out, '实际展示 20 条');
  }
}

export const groups = [{ n: 264, fn: G264 }];
