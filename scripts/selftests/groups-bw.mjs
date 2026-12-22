// groups-bw.mjs — 缺陷修复 B4：kom tidy 删除日报失败也刷新 lastver（组 263）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const TIDY_URL = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'tidy.mjs')).href;

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}
function lastverPath(s) { return path.join(MEM(s), '.kom-lastver.json'); }
function readLastver(s) {
  try { return JSON.parse(read(lastverPath(s)) || 'null'); } catch { return null; }
}
// 注入删除失败缝：只让指定日报的 rmSync 抛错，其余删除照常
function tidyWithDeleteFailure(s, failName) {
  const code = `import fs from 'node:fs';
const real = fs.rmSync;
fs.rmSync = (p, ...rest) => {
  if (String(p).endsWith(${JSON.stringify(failName)})) {
    throw Object.assign(new Error('模拟删除失败'), { code: 'EPERM' });
  }
  return real(p, ...rest);
};
const { cmdTidy } = await import(${JSON.stringify(TIDY_URL)});
cmdTidy({ flags: {}, options: {} });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}
const daily = (s, d) => path.join(MEM(s), 'log', `${d}.md`);
const body = (d, mark) => `# ${d} 工作日志\n\n## 结论 / 踩坑\n\n- ${mark}\n`;

function G263() {
  group('tidy 删除失败也刷新 lastver（B4）');

  // ① failed > 0 && merged = 0：日报已并入月报但删除失败，仍要推进 lastver
  {
    const s = setup();
    const d = '2026-06-01';
    write(daily(s, d), body(d, 'FAILMERGE 唯一日报'));
    const r = tidyWithDeleteFailure(s, `${d}.md`);
    assert('263 删除失败 tidy 退出 0', r.code === 0, `${r.code} ${r.out}`);
    assertIncludes('263 告警删除失败', r.out, '删除失败');
    assert('263 日报仍在盘上', fs.existsSync(daily(s, d)), '');
    assertIncludes('263 月报已写入', read(path.join(MEM(s), 'log', '2026-06.md')) || '', 'FAILMERGE 唯一日报');
    const lv = readLastver(s);
    assert('263 failed>0 且 merged=0 时刷新 lastver（cmd=tidy）',
      !!lv && lv.cmd === 'tidy' && lv.kind === 'write', JSON.stringify(lv));
  }

  // ② 零变化：不刷新 lastver（既有语义不变）
  {
    const s = setup();
    const before = read(lastverPath(s));
    const r = kom(['tidy'], s);
    assert('263 零变化 tidy 退出 0', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assert('263 零变化不写 lastver', read(lastverPath(s)) === before,
      `before=${before} after=${read(lastverPath(s))}`);
  }

  // ③ 同轮既有成功又有失败（merged > 0）：仍刷新 lastver，且失败日报留盘
  {
    const s = setup();
    write(daily(s, '2026-06-01'), body('2026-06-01', 'MIXOK 成功删除'));
    write(daily(s, '2026-06-02'), body('2026-06-02', 'MIXFAIL 删除失败'));
    const r = tidyWithDeleteFailure(s, '2026-06-02.md');
    assert('263 混合结果 tidy 退出 0', r.code === 0, `${r.code} ${r.out}`);
    assertIncludes('263 合并数只计成功删除', r.out, '1 个日报');
    assert('263 成功日报已删', !fs.existsSync(daily(s, '2026-06-01')), '');
    assert('263 失败日报仍在', fs.existsSync(daily(s, '2026-06-02')), '');
    const lv = readLastver(s);
    assert('263 merged>0 时照常刷新 lastver', !!lv && lv.cmd === 'tidy', JSON.stringify(lv));
  }
}

export const groups = [{ n: 263, fn: G263 }];
