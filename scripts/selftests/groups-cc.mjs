// groups-cc.mjs — 缺陷修复 B10：injection 未收敛时按最终 line 重算 report（组 269）
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, kom, sandbox } from '../selftest-harness.mjs';

const libUrl = (f) => pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)).href;

function runFit(s, raw, env) {
  const code = `const { findProject } = await import(${JSON.stringify(libUrl('project.mjs'))});
    const { fitInjectionBudget } = await import(${JSON.stringify(libUrl('injection.mjs'))});
    const r = fitInjectionBudget(${JSON.stringify(raw)}, findProject(process.cwd()));
    process.stdout.write(JSON.stringify({
      bytes: r.report.bytes,
      actual: Buffer.byteLength(r.text, 'utf8'),
      over: r.report.over,
      budgetBytes: r.report.budgetBytes,
      text: r.text,
    }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, ...env },
  });
  let json = null;
  try { json = JSON.parse((r.stdout || '').trim()); } catch { json = null; }
  return { status: r.status, err: r.stderr || '', json };
}

function G269() {
  group('injection 未收敛时 report 按最终 text 重算（B10）');

  const s = sandbox({ git: false });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const raw = '# kom recall — 开场清单\n! 普通提醒行一\n! 普通提醒行二\n';

  // ① 未收敛场景：把收敛轮数压到 1，首轮后 line 已更新但轮数用尽，report 必须按最终 line 重算
  {
    const r = runFit(s, raw, { KOM_SELFTEST: '1', KOM_SELFTEST_INJECTION_ROUNDS: '1' });
    assert('269 未收敛场景子进程跑通', r.status === 0 && !!r.json, r.err);
    assert('269 未收敛时 report.bytes 等于最终 text 字节数',
      !!r.json && r.json.bytes === r.json.actual, JSON.stringify({ bytes: r.json?.bytes, actual: r.json?.actual }));
    assert('269 未收敛时 over 判定与预算一致',
      !!r.json && r.json.over === (r.json.bytes > r.json.budgetBytes), JSON.stringify(r.json));
  }

  // ② 正常收敛路径（默认 8 轮）：输出与报告字节一致且未超预算
  {
    const r = runFit(s, raw, {});
    assert('269 正常收敛场景子进程跑通', r.status === 0 && !!r.json, r.err);
    assert('269 正常收敛时 report.bytes 等于最终 text 字节数',
      !!r.json && r.json.bytes === r.json.actual, JSON.stringify({ bytes: r.json?.bytes, actual: r.json?.actual }));
    assert('269 正常收敛时未超预算', !!r.json && r.json.over === false, JSON.stringify(r.json));
    assert('269 正常收敛时输出含 INJECT 指标行', !!r.json && r.json.text.includes('INJECT  实际载荷'), r.json?.text);
  }
}

export const groups = [{ n: 269, fn: G269 }];
