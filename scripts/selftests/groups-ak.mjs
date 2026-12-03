// groups-ak.mjs — 2026-12-03 决策/日志 commit 锚点（HM-04）
// 钉四件事：日志条目自动带写入基线；非 git 静默省略；drift --anchors 能报缺锚点 / 失效 / 后续修改；
// 业务类决策不参与（不产生噪音）。
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { DAYS_AGO, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const git = (s, args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });

function G198() {
  group('HM-04 决策/日志 commit 锚点');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const head = git(s, ['rev-parse', '--short', 'HEAD']).stdout.trim();
    const r = kom(['log', '完成一条带锚点的日志'], s);
    assert('198 log 退出 0', r.code === 0, r.out + r.err);
    const log = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assertIncludes('198 日志条目带写入基线', log, `  commit:${head}`);
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['log', '非 git 环境写日志'], s);
    assert('198 非 git log 退出 0', r.code === 0, r.out + r.err);
    const log = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('198 非 git 不写锚点', !log.includes('commit:'), log);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.proj, 'scripts', 'lib', 'demo.mjs'), 'export const x = 1;\n');
    git(s, ['add', '.']);
    git(s, ['commit', '-qm', 'add demo']);
    const decPath = path.join(MEM(s), 'decisions.md');
    const dec = read(decPath) || '';
    write(decPath, `${dec}\n### ${DAYS_AGO(1)} · 决策甲\n\n- 决定：沿用 \`scripts/lib/demo.mjs\` 的写法。\n- 锚点：scripts/lib/demo.mjs#x\n\n`
      + `### ${DAYS_AGO(1)} · 决策乙\n\n- 决定：改 \`scripts/lib/missing.mjs\` 的导出。\n- 锚点：scripts/lib/missing.mjs\n\n`
      + `### ${DAYS_AGO(2)} · 决策丙\n\n- 决定：调 \`scripts/lib/demo.mjs\` 的返回值。\n\n`
      + `### ${DAYS_AGO(2)} · 选 MIT\n\n- 决定：许可证用 MIT。\n`);
    write(path.join(s.proj, 'scripts', 'lib', 'demo.mjs'), 'export const x = 2;\n');
    git(s, ['add', '.']);
    git(s, ['commit', '-qm', 'touch demo']);
    const sha = git(s, ['rev-parse', '--short', 'HEAD']).stdout.trim();
    const r = kom(['drift', '--anchors'], s);
    assert('198 锚点检查退出 2（疑似漂移）', r.code === 2, `${r.code} ${r.out}${r.err}`);
    assertIncludes('198 报缺锚点', r.out, '缺锚点');
    assertIncludes('198 缺锚点点名决策丙', r.out, '决策丙');
    assertIncludes('198 报锚点失效', r.out, '锚点失效');
    assertIncludes('198 失效点名 missing.mjs', r.out, 'scripts/lib/missing.mjs');
    assertIncludes('198 报后续修改并给提交号', r.out, `被 ${sha}（${TODAY}）改过`);
    assert('198 业务类决策不参与', !r.out.includes('选 MIT'), r.out);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.proj, 'scripts', 'lib', 'demo.mjs'), 'export const x = 1;\n');
    git(s, ['add', '.']);
    git(s, ['commit', '-qm', 'add demo']);
    write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md')) || ''}\n### ${DAYS_AGO(1)} · 决策甲\n\n- 决定：沿用 \`scripts/lib/demo.mjs\`。\n- 锚点：scripts/lib/demo.mjs\n`);
    write(path.join(s.proj, 'scripts', 'lib', 'demo.mjs'), 'export const x = 2;\n');
    git(s, ['add', '.']);
    git(s, ['commit', '-qm', 'touch demo']);
    const r = kom(['drift', '--anchors'], s);
    assert('198 覆盖前退出 2', r.code === 2, `${r.code} ${r.out}`);
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'drift.skip': ['anchors'] }));
    const off = kom(['drift', '--anchors'], s);
    assert('198 drift.skip 可关闭锚点检查', off.code === 0 && off.out.includes('drift.skip'), `${off.code} ${off.out}`);
  }
}

export const groups = [
  { n: 198, fn: G198 },
];
