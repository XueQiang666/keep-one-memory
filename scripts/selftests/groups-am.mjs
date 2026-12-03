// groups-am.mjs — 2026-12-03 审计修复：CAS 拒写提示必须按当前命令的能力分支
// 背景：`tidy` 不接受 --if-ver，但拒写文案统一建议「带当前指纹 --if-ver <ver> 强写」——
// 用户照做会立刻撞上「开关 --if-ver 不适用于 tidy」，被引到死路上。真正可行的路径是
// kom recall 重读刷新缺省指纹。本组钉住两条分支，防止提示回退成「一刀切」。
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

// 制造「last-read 指纹已过期」：先 recall 落盘基线，再直接改记忆文件（模拟外部改动）。
function staleBaton() {
  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['recall'], s);
  const file = path.join(MEM(s), 'open-loops.md');
  write(file, `${read(file)}\n<!-- 外部改动：使 last-read 指纹过期 -->\n`);
  return s;
}

function G200() {
  group('200 CAS 拒写提示按命令能力分支');

  {
    const s = staleBaton();
    const r = kom(['tidy'], s);
    const text = `${r.out}${r.err}`;
    assert('200 tidy 在不一致时拒写', r.code !== 0, text);
    assertIncludes('200 tidy 的提示仍指向 recall', text, 'kom recall');
    assert('200 tidy 的提示不再给出不可用的 --if-ver',
      !/带(当前)?指纹：--if-ver/.test(text), text);
  }

  {
    const s = staleBaton();
    const r = kom(['log', '测试写入'], s);
    const text = `${r.out}${r.err}`;
    assert('200 log 在不一致时拒写', r.code !== 0, text);
    assertIncludes('200 log 的提示给出 --if-ver 强写路径', text, '--if-ver');
  }
}

export const groups = [
  { n: 200, fn: G200 },
];
