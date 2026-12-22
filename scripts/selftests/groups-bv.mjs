// groups-bv.mjs — 缺陷修复 B3：kom reflect 子模式互斥矩阵（组 262）
import { assert, group, kom, sandbox } from '../selftest-harness.mjs';

function G262() {
  group('reflect 子模式互斥矩阵（B3）');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const rejects = [
    ['--eval', ['--dismiss', '噪声词']],
    ['--eval', ['--undismiss', '噪声词']],
    ['--eval', ['--list-dismissed']],
    ['--eval', ['--learn', '噪声词']],
    ['--eval', ['--unlearn', '噪声词']],
    ['--eval', ['--list-learned']],
    ['--stale-ok', ['--eval']],
    ['--stale-ok', ['--dismiss', '噪声词']],
    ['--stale-ok', ['--undismiss', '噪声词']],
    ['--stale-ok', ['--list-dismissed']],
    ['--stale-ok', ['--learn', '噪声词']],
    ['--stale-ok', ['--unlearn', '噪声词']],
    ['--stale-ok', ['--list-learned']],
    ['--stale-ok', ['--cold']],
    ['--stale-ok', ['--assert']],
    ['--global', ['--stale-ok']],
    ['--global', ['--cold']],
    ['--global', ['--assert']],
    // 既有拒收不回退
    ['--replay', ['--apply']],
    ['--replay', ['--eval']],
    ['--replay', ['--dismiss', '噪声词']],
    ['--cold', ['--apply']],
    ['--cold', ['--eval']],
    ['--cold', ['--global']],
    ['--assert', ['--eval']],
    ['--assert', ['--cold']],
    ['--assert', ['--global']],
  ];
  for (const [mode, conflict] of rejects) {
    const r = kom(['reflect', mode, ...conflict], s);
    assert(`B3 ${mode} 拒收 ${conflict[0]}`,
      r.code === 1 && r.err.includes(mode) && r.err.includes(conflict[0]), `${r.code} ${r.out}${r.err}`);
  }
  for (const legal of [
    ['--global'], ['--stale-ok'], ['--cold'], ['--assert'], ['--eval'], ['--replay'],
    ['--list-dismissed'], ['--list-learned'], ['--apply', '--words'], ['--dismiss', '噪声词'],
  ]) {
    const r = kom(['reflect', ...legal], s);
    assert(`B3 合法组合 ${legal.join(' ')} 照常`, r.code === 0, `${r.code} ${r.out}${r.err}`);
  }
}

export const groups = [{ n: 262, fn: G262 }];
