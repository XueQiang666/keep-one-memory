// groups-br.mjs — Codex CLI hook 适配器：用户级 hooks.json schema、幂等安装与状态（组 258）
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, group, kom, read, readCommandReference, sandbox, write } from '../selftest-harness.mjs';
import { EDITOR_REGISTRY } from '../lib/base.mjs';
import { HOOK_TARGETS } from '../lib/hooks.mjs';

function G258() {
  group('Codex CLI hook 适配器：hooks.json schema、幂等安装与状态');

  const row = EDITOR_REGISTRY.find(e => e.name === 'Codex CLI');
  assert('258 Codex 注册行声明 hook 关联',
    !!row && row.dir === '.codex' && row.file === '.codex/AGENTS.md' && row.hook === 'codex',
    JSON.stringify(row));

  const ht = HOOK_TARGETS.find(t => t.id === 'codex');
  assert('258 HOOK_TARGETS 含 codex 且按宿主 schema 配置',
    !!ht && ht.dir === '.codex' && ht.format === 'json' && ht.hooksFile === 'hooks.json'
      && ht.codex === true && ht.startMatcher === 'startup|resume'
      && ht.startTimeout === 10 && ht.endTimeout === 3,
    JSON.stringify(ht));

  const hooksOf = (json, event) => (json?.hooks?.[event] || []).flatMap(g => (g.hooks || []));
  const komHandlers = (json, event) => hooksOf(json, event)
    .filter(h => String(h.command || '').includes('kom.mjs'));
  const userCommandCount = (json, event, needle) => hooksOf(json, event)
    .filter(h => String(h.command || '').includes(needle)).length;

  // 首次安装：顶层 hooks、无 enabled；SessionStart startup|resume / timeout 10；SessionEnd timeout 3；async:false。
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.codex'), { recursive: true });
    const p = path.join(s.tools, '.codex', 'hooks.json');
    const r = kom(['hook', 'install', '--target=codex'], s);
    assert('258 首次安装成功并创建 ~/.codex/hooks.json',
      r.code === 0 && fs.existsSync(p), r.out + r.err);
    const j = (() => { try { return JSON.parse(read(p) || '{}'); } catch { return {}; } })();
    assert('258 顶层为 hooks 且不写 MiniMax 式 enabled',
      !!j.hooks && typeof j.hooks === 'object' && !Object.prototype.hasOwnProperty.call(j, 'enabled'),
      JSON.stringify(j));
    const sg = j.hooks?.SessionStart?.[0] || {};
    const sh = sg.hooks?.[0] || {};
    assert('258 SessionStart 匹配 startup|resume 且命令带 --entry=codex --format=json',
      sg.matcher === 'startup|resume'
        && String(sh.command || '').includes('boot --entry=codex --format=json')
        && sh.timeout === 10,
      JSON.stringify(sg));
    assert('258 SessionStart 处理器带 type:command、async:false 与 timeout 10',
      sh.type === 'command' && sh.async === false && Number.isInteger(sh.timeout) && sh.timeout === 10,
      JSON.stringify(sh));
    if (process.platform === 'win32') {
      assert('258 Windows 生成 commandWindows（与 command 一致）',
        typeof sh.commandWindows === 'string' && sh.commandWindows === sh.command, JSON.stringify(sh));
    } else {
      assert('258 非 Windows 不写 commandWindows',
        !Object.prototype.hasOwnProperty.call(sh, 'commandWindows'), JSON.stringify(sh));
    }
    const eg = j.hooks?.SessionEnd?.[0] || {};
    const eh = eg.hooks?.[0] || {};
    assert('258 SessionEnd 写 capture --entry=codex --hook、timeout 3 且无 matcher',
      eh.type === 'command' && eh.async === false && eh.timeout === 3
        && String(eh.command || '').includes('capture --entry=codex --hook')
        && !Object.prototype.hasOwnProperty.call(eg, 'matcher'),
      JSON.stringify(eg));
    assert('258 install 输出提示 Codex 信任与刷新',
      r.out.includes('Codex 设置 > Hooks') && r.out.includes('Refreshed hooks'), r.out + r.err);

    const st = kom(['hook', 'status', '--target=codex'], s);
    assert('258 status 报告两只事件已装',
      st.code === 0 && /Codex CLI：SessionStart 已装（startup\|resume，--format=json）/.test(st.out)
        && /Codex CLI：SessionEnd 已装/.test(st.out), st.out + st.err);
  }

  // 保留用户已有 hooks 与未知字段、重复安装幂等、卸载只删 kom 条目。
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.codex'), { recursive: true });
    const p = path.join(s.tools, '.codex', 'hooks.json');
    const userGroup = { matcher: 'write|edit', hooks: [{ type: 'command', command: 'echo user-tool', timeout: 5 }] };
    const userStart = { matcher: 'startup', hooks: [{ type: 'command', command: 'echo user-start', timeout: 5 }] };
    const userEnd = { hooks: [{ type: 'command', command: 'echo user-end', timeout: 2 }] };
    write(p, `${JSON.stringify({
      note: 'keep',
      hooks: { PreToolUse: [userGroup], SessionStart: [userStart], SessionEnd: [userEnd] },
    }, null, 2)}\n`);
    const r1 = kom(['hook', 'install', '--target=codex'], s);
    const r2 = kom(['hook', 'install', '--target=codex'], s);
    const j = JSON.parse(read(p) || '{}');
    assert('258 重复安装成功且幂等（SessionStart/SessionEnd 各 1 条 kom handler）',
      r1.code === 0 && r2.code === 0
        && komHandlers(j, 'SessionStart').length === 1 && komHandlers(j, 'SessionEnd').length === 1,
      r1.out + r2.out + r1.err + r2.err);
    assert('258 保留用户已有 hooks 与未知顶层字段',
      JSON.stringify(j.hooks?.PreToolUse) === JSON.stringify([userGroup])
        && userCommandCount(j, 'SessionStart', 'user-start') === 1
        && userCommandCount(j, 'SessionEnd', 'user-end') === 1
        && j.note === 'keep',
      JSON.stringify(j));
    assert('258 kom handler 均带 async:false',
      [...komHandlers(j, 'SessionStart'), ...komHandlers(j, 'SessionEnd')].every(h => h.async === false),
      JSON.stringify(j.hooks));

    const un = kom(['hook', 'uninstall', '--target=codex'], s);
    const j2 = JSON.parse(read(p) || '{}');
    assert('258 卸载只删 kom 条目并保留用户 hooks',
      un.code === 0
        && komHandlers(j2, 'SessionStart').length === 0 && komHandlers(j2, 'SessionEnd').length === 0
        && JSON.stringify(j2.hooks?.PreToolUse) === JSON.stringify([userGroup])
        && userCommandCount(j2, 'SessionStart', 'user-start') === 1
        && userCommandCount(j2, 'SessionEnd', 'user-end') === 1
        && j2.note === 'keep',
      un.out + JSON.stringify(j2));
  }

  // 入口 ID 已进入 boot 白名单，--entry=codex 输出仍是宿主认的 additionalContext。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const b = kom(['boot', '--entry=codex', '--format=json'], s);
    let bj = null;
    try { bj = JSON.parse(b.out); } catch { /* 断言里报原文 */ }
    assert('258 boot --entry=codex --format=json 输出 hookSpecificOutput',
      b.code === 0 && bj?.hookSpecificOutput?.hookEventName === 'SessionStart'
        && typeof bj.hookSpecificOutput.additionalContext === 'string',
      b.out.slice(0, 300) + b.err);
  }

  // 探测结论落入文档：宿主支持、命令参考与 README。
  {
    const doc = (rel) => read(path.join(KOM_DIR_FOR_TEST, rel)) || '';
    const hs = doc('references/host-support.md');
    assert('258 宿主文档写清 Codex hooks.json schema、信任与刷新',
      ['Codex CLI', 'hooks.json', 'startup|resume', 'async', 'trustStatus', 'Refreshed hooks'].every(k => hs.includes(k)),
      hs.slice(0, 200));
    const cr = readCommandReference();
    assert('258 命令参考列出 --target=codex、hooks.json 与字段约束',
      cr.includes('codex') && cr.includes('hooks.json') && cr.includes('async: false') && cr.includes('commandWindows'),
      cr.slice(0, 200));
    assert('258 README 中英文都写清 Codex hooks.json 入口',
      doc('README.md').includes('~/.codex/hooks.json') && doc('README.en.md').includes('~/.codex/hooks.json'), '');
  }
}

export const groups = [
  { n: 258, fn: G258 },
];
