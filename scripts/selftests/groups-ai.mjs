// groups-ai.mjs — 2026-12-03 任务连续性基准（HM-02）：评测器行为与判分可靠性
// 基准分数本身由 CI 的报告步骤观察；这组钉的是「评测器不会恒真/恒假」——语料校验、
// 指标计算、answers 模式与 gate 前置条件。判分失真的基准比没有基准更危险。
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { assert, assertIncludes, group, sandbox, write } from '../selftest-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'bench-continuity.mjs');

function run(args, s) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_CONTINUITY_KEEP: '' },
  });
}

const baton = (focus) => [
  '# 未竟事项', '',
  '## 当前焦点', '',
  `- [ ] ${focus}`, '',
  '## 下一步', '',
  '- 做 A', '',
  '## 悬而未决', '',
  '- [ ] 无', '',
  '## 备注 / 现场状态', '',
  '- 分支 master', '',
].join('\n');

function G196() {
  group('HM-02 任务连续性基准');

  {
    const s = sandbox();
    const r = run(['--self-check'], s);
    assert('196 自检退出 0', r.status === 0, r.stdout + r.stderr);
    assertIncludes('196 自检四态可区分', r.stdout, '自检通过');
  }

  {
    const s = sandbox();
    const bad = path.join(s.dir, 'bad.jsonl');
    write(bad, '{"id":"x","q":"问","layer":{"openLoops":"# x"}}\n');
    const r = run(['--from', bad], s);
    assert('196 缺 must 拒收', r.status === 1 && (r.stdout + r.stderr).includes('must'), r.stdout + r.stderr);
  }

  {
    const s = sandbox();
    const dup = path.join(s.dir, 'dup.jsonl');
    write(dup, [
      '{"id":"a","q":"问","must":["x"],"layer":{"openLoops":"# x"}}',
      '{"id":"a","q":"问2","must":["y"],"layer":{"openLoops":"# x"}}',
    ].join('\n'));
    const r = run(['--from', dup], s);
    assert('196 重复 id 拒收', r.status === 1 && (r.stdout + r.stderr).includes('重复'), r.stdout + r.stderr);
  }

  {
    const s = sandbox();
    const corpus = path.join(s.dir, 'cont.jsonl');
    write(corpus, [
      JSON.stringify({ id: 'ok1', q: '问', must: ['做 A'], mustNot: ['过期项'], layer: { openLoops: baton('正常焦点') } }),
      JSON.stringify({ id: 'bad1', q: '问', must: ['正常焦点'], mustNot: ['陷阱词'], layer: { openLoops: baton('陷阱词在焦点') } }),
    ].join('\n'));
    const r = run(['--from', corpus, '--json'], s);
    assert('196 端到端退出 0', r.status === 0, r.stdout + r.stderr);
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* 下面断言报 */ }
    assert('196 指标计算正确（hit 0.5 / falseAlarm 0.5）',
      !!out && out.n === 2 && out.hit === 0.5 && out.falseAlarm === 0.5, r.stdout);

    const ans = path.join(s.dir, 'ans.jsonl');
    write(ans, [
      JSON.stringify({ id: 'ok1', text: '做 A' }),
      JSON.stringify({ id: 'bad1', text: '正常焦点' }),
    ].join('\n'));
    const r2 = run(['--from', corpus, '--answers', ans, '--json'], s);
    let out2 = null;
    try { out2 = JSON.parse(r2.stdout); } catch { /* 下面断言报 */ }
    assert('196 answers 模式全命中', r2.status === 0 && out2 && out2.hit === 1 && out2.falseAlarm === 0,
      r2.stdout + r2.stderr);

    const r3 = run(['--gate', '--from', corpus], s);
    assert('196 gate 无基线拒收', r3.status === 1 && (r3.stdout + r3.stderr).includes('baseline'), r3.stdout + r3.stderr);
  }
}

export const groups = [
  { n: 196, fn: G196 },
];
