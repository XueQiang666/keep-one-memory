// 初始化恢复回归（组 51）：从 groups-b.mjs 拆出，控制单组文件体积
import fs from 'node:fs';
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function G51() {
  group('第四阶段初始化恢复：孤儿层原位恢复 / 歧义拒建 / 无覆盖补齐');

  // R-07：docs/memory 的 INDEX 丢失后，默认 init 必须回原位置恢复，不能另建遮蔽层
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init', '--dir', 'docs/memory'], s);
    kom(['focus', '孤儿恢复焦点'], s);
    const docsMem = path.join(s.proj, 'docs', 'memory');
    fs.rmSync(path.join(docsMem, 'INDEX.md'));

    const r = kom(['init'], s);
    assert('R-07 默认 init 恢复孤儿层退出码 0', r.code === 0, r.out + r.err);
    assert('R-07 不在根另建 .keep-memory', !fs.existsSync(path.join(s.proj, '.keep-memory')));
    assert('R-07 在原位置补回 INDEX', read(path.join(docsMem, 'INDEX.md')) !== null);
    assert('R-07 旧进度保留', (read(path.join(docsMem, 'open-loops.md')) || '').includes('孤儿恢复焦点'));
    assertIncludes('R-07 回显原位恢复', r.out, '原位置');
    const rec = kom(['recall'], s);
    assertIncludes('R-07 recall 仍读 docs/memory', rec.out.replace(/\\/g, '/'), 'docs/memory');
  }

  // R-07：两处都有残留时拒绝自动选层，并给出合并 / 指定恢复方向
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, '.keep-memory', 'open-loops.md'), '# 旧棒\n\n- [ ] KEEPOLD\n');
    write(path.join(s.proj, 'docs', 'memory', 'decisions.md'), '# 旧决策\n\n### 旧\n- 决定：OLD\n');

    const r = kom(['init'], s);
    const out = (r.out + r.err).replace(/\\/g, '/');
    assert('R-07 双层孤儿拒绝自动选择', r.code === 1, r.out + r.err);
    assert('R-07 拒绝时不写 INDEX', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null
      && read(path.join(s.proj, 'docs', 'memory', 'INDEX.md')) === null);
    assertIncludes('R-07 点名 .keep-memory 残留', out, '.keep-memory');
    assertIncludes('R-07 点名 docs/memory 残留', out, 'docs/memory');
    assertIncludes('R-07 给合并指引', out, '合并');
    assertIncludes('R-07 给指定恢复指引', out, '--dir');

    // 显式选中其中一层 = 用户已决定合并方向，必须能真正完成恢复
    const pick = kom(['init', '--dir', 'docs/memory'], s);
    assert('R-07 显式指定候选可恢复', pick.code === 0, pick.out + pick.err);
    assert('R-07 指定恢复补回 INDEX', read(path.join(s.proj, 'docs', 'memory', 'INDEX.md')) !== null);
    assert('R-07 另一处残留原样保留', (read(path.join(s.proj, '.keep-memory', 'open-loops.md')) || '').includes('KEEPOLD'));
    assert('R-07 指定恢复不碰另一处 INDEX', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null);
    assertIncludes('R-07 提示另一处残留未读', (pick.out + pick.err).replace(/\\/g, '/'), '另一处残留');
  }

  // R-07：体检提示与实际恢复层一致（空目录不挡含文件残留）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    fs.mkdirSync(path.join(s.proj, '.keep-memory'), { recursive: true });
    write(path.join(s.proj, 'docs', 'memory', 'decisions.md'), '# 旧决策\n');

    const d = kom(['doctor'], s);
    assertIncludes('R-07 体检指向实际恢复层', d.out.replace(/\\/g, '/'), 'docs/memory');
    const r = kom(['init'], s);
    assertIncludes('R-07 init 恢复体检所指层', r.out.replace(/\\/g, '/'), 'docs/memory');
    assert('R-07 空 .keep-memory 不落 INDEX', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null);
  }

  // R-07：显式 --dir 也不能在另一处残留之上另建遮蔽层
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'docs', 'memory', 'open-loops.md'), '# 旧棒\n\n- [ ] DOCSOLD\n');
    const r = kom(['init', '--dir', '.keep-memory'], s);
    assert('R-07 显式 --dir 遇另一处残留拒绝', r.code === 1, r.out + r.err);
    assert('R-07 显式拒绝不落新层', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null);
    assertIncludes('R-07 显式拒绝指向原位置', (r.out + r.err).replace(/\\/g, '/'), 'docs/memory');
  }

  // R-12：已有 INDEX 时无覆盖补齐缺失模板与目录，自定义文件保持原样
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const mem = MEM(s);
    write(path.join(mem, 'INDEX.md'), '# 自定义索引\n\nKEEPINDEX\n');
    write(path.join(mem, 'decisions.md'), '# 自定义决策\n\nKEEPDECISION\n');
    fs.rmSync(path.join(mem, 'open-loops.md'));
    fs.rmSync(path.join(mem, 'log'), { recursive: true, force: true });

    const r = kom(['init'], s);
    assert('R-12 补齐退出码 0', r.code === 0, r.out + r.err);
    assert('R-12 补齐缺失接力棒', read(path.join(mem, 'open-loops.md')) !== null);
    assert('R-12 补建 log 目录', fs.existsSync(path.join(mem, 'log')));
    assertIncludes('R-12 自定义 INDEX 原样保留', read(path.join(mem, 'INDEX.md')), 'KEEPINDEX');
    assertIncludes('R-12 自定义决策原样保留', read(path.join(mem, 'decisions.md')), 'KEEPDECISION');
    assertIncludes('R-12 回显补齐缺失', r.out, '补齐');
    assertIncludes('R-12 回显补建 log 目录', r.out, '补建 log 目录');
  }
}

export const groups = [
  { n: 51, fn: G51 },
];
