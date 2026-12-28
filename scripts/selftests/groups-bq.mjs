// groups-bq.mjs — MiniMax Code 适配器：动态数据根、技能根、全局指令指针与 User Hooks schema（组 257）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, kom, read, readCommandReference, sandbox, write } from '../selftest-harness.mjs';
import { EDITOR_REGISTRY, editorSkillTargets } from '../lib/base.mjs';
import {
  editorDirs, editorEntries, editorInstalled, editorInstructionFile, minimaxConfigDirs,
  minimaxDataDir, minimaxDataRoot, minimaxLegacyDataDir,
} from '../lib/editors.mjs';
import { HOOK_TARGETS, minimaxRootResidues } from '../lib/hooks.mjs';
import { discoverUnregisteredEditors } from '../lib/deploy-inspect.mjs';

function relocateMinimax(s) {
  const parent = path.join(s.dir, 'minimax-data');
  const dataDir = path.join(parent, '.minimax');
  const configFile = path.join(minimaxConfigDirs(s.tools)[0], 'minimax-agent-cn-config.json');
  fs.mkdirSync(dataDir, { recursive: true });
  write(configFile, JSON.stringify({ config: { localRuntimeDataParentDir: parent } }));
  return { parent, dataDir, configFile };
}

function G257() {
  group('MiniMax Code 适配器：动态数据根、全局指令指针与 User Hooks schema');

  // 探测结论：MiniMax Code 的数据根可被桌面配置 localRuntimeDataParentDir 迁走；
  // 活跃数据根下同时有 skills/、AGENTS.md（全局指令）与 hooks.json（用户级钩子）。
  const row = EDITOR_REGISTRY.find(e => e.name === 'MiniMax Code');
  assert('257 注册 MiniMax Code（动态数据根 + AGENTS.md 全局入口）',
    !!row && row.dir === '.minimax' && row.file === '.minimax/AGENTS.md' && row.header === '# AGENTS.md'
      && row.skillSub === 'skills' && row.hook === 'minimax' && row.dynamic === 'minimax',
    JSON.stringify(row));
  {
    const s0 = sandbox();
    const target = row ? editorSkillTargets(row, s0.tools)[0] : '';
    assert('257 默认技能根落 ~/.minimax/skills/keep-one-memory',
      target === path.join(s0.tools, '.minimax', 'skills', 'keep-one-memory'), target);
    assert('257 默认数据根回落 ~/.minimax',
      minimaxDataDir(s0.tools, {}) === path.join(s0.tools, '.minimax'), minimaxDataDir(s0.tools, {}));
    const defaultRoot = minimaxDataRoot(s0.tools, {});
    assert('257 解析器返回默认目录与来源 default',
      defaultRoot.dir === path.join(s0.tools, '.minimax') && defaultRoot.source === 'default', JSON.stringify(defaultRoot));
    assert('257 默认根没有旧根差异', minimaxLegacyDataDir(s0.tools, {}) === '');
    assert('257 MINIMAX_DATA_DIR 绝对路径优先，相对路径忽略',
      minimaxDataDir(s0.tools, { MINIMAX_DATA_DIR: path.join(s0.dir, 'env-root') }) === path.join(s0.dir, 'env-root')
        && minimaxDataRoot(s0.tools, { MINIMAX_DATA_DIR: path.join(s0.dir, 'env-root') }).source === 'env:MINIMAX_DATA_DIR'
        && minimaxDataRoot(s0.tools, { MAVIS_DATA_DIR: path.join(s0.dir, 'mavis-root') }).source === 'env:MAVIS_DATA_DIR'
        && minimaxDataDir(s0.tools, { MINIMAX_DATA_DIR: 'relative-root' }) === path.join(s0.tools, '.minimax'),
      minimaxDataDir(s0.tools, { MINIMAX_DATA_DIR: 'relative-root' }));

    const s = sandbox();
    const parent = path.join(s.dir, 'moved-parent');
    const configFile = path.join(minimaxConfigDirs(s.tools)[0], 'minimax-agent-cn-config.json');
    write(configFile, JSON.stringify({ config: { localRuntimeDataParentDir: parent } }));
    const active = path.join(parent, '.minimax');
    const rootInfo = minimaxDataRoot(s.tools, {});
    assert('257 桌面配置 localRuntimeDataParentDir 推出活跃数据根',
      minimaxDataDir(s.tools, {}) === active, minimaxDataDir(s.tools, {}));
    assert('257 解析器返回桌面配置来源与旧根路径',
      rootInfo.dir === active && rootInfo.source === `desktop-config:${configFile}`
        && minimaxLegacyDataDir(s.tools, {}) === path.join(s.tools, '.minimax'),
      JSON.stringify(rootInfo));
    assert('257 技能根 / 全局指令 / 入口目录跟随活跃数据根',
      !!row && editorSkillTargets(row, s.tools)[0] === path.join(active, 'skills', 'keep-one-memory')
        && editorInstructionFile(row, s.tools) === path.join(active, 'AGENTS.md')
        && editorDirs(row, s.tools).length === 1 && editorDirs(row, s.tools)[0] === active,
      JSON.stringify({ dirs: row ? editorDirs(row, s.tools) : [], file: row ? editorInstructionFile(row, s.tools) : null }));
    const entry = editorEntries(s.tools).find(e => e.name === 'MiniMax Code');
    assert('257 入口表条目同样落到活跃数据根 AGENTS.md',
      !!entry && entry.dir === active && entry.file === path.join(active, 'AGENTS.md'), JSON.stringify(entry));
    assert('257 活跃数据根不存在时不算已安装（旧默认目录不冒充）',
      !!row && editorInstalled(row, s.tools) === false, JSON.stringify(row ? editorInstalled(row, s.tools) : null));
    fs.mkdirSync(active, { recursive: true });
    assert('257 活跃数据根存在才算已安装', !!row && editorInstalled(row, s.tools) === true);
  }

  const ht = HOOK_TARGETS.find(t => t.id === 'minimax');
  assert('257 HOOK_TARGETS 含 minimax 且按宿主文档配置',
    !!ht && ht.dir === '.minimax' && ht.format === 'json' && ht.hooksFile === 'hooks.json'
      && ht.minimax === true && ht.startMatcher === 'startup|resume'
      && ht.startTimeout === 10 && ht.endTimeout === 3,
    JSON.stringify(ht));

  const hooksOf = (json, event) => (json?.hooks?.[event] || []).flatMap(g => (g.hooks || []));
  const komCount = (json, event, needle) => hooksOf(json, event)
    .filter(h => String(h.command || '').includes(needle)).length;

  // 首次安装：enabled:true、SessionStart startup|resume / timeout 10、SessionEnd timeout 3。
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.minimax'), { recursive: true });
    const p = path.join(s.tools, '.minimax', 'hooks.json');
    const r = kom(['hook', 'install', '--target=minimax'], s);
    assert('257 首次安装成功并创建 ~/.minimax/hooks.json',
      r.code === 0 && fs.existsSync(p), r.out + r.err);
    const j = (() => { try { return JSON.parse(read(p) || '{}'); } catch { return {}; } })();
    assert('257 顶层 enabled 必须为 true', j.enabled === true, JSON.stringify(j));
    const sg = j.hooks?.SessionStart?.[0] || {};
    const sh = sg.hooks?.[0] || {};
    assert('257 SessionStart 匹配 startup|resume 且命令带 --entry=minimax --format=json',
      sg.matcher === 'startup|resume'
        && String(sh.command || '').includes('boot --entry=minimax --format=json')
        && sh.timeout === 10,
      JSON.stringify(sg));
    assert('257 SessionStart 处理器带 type:command 与 timeout<=10',
      sh.type === 'command' && Number.isInteger(sh.timeout) && sh.timeout >= 1 && sh.timeout <= 10, JSON.stringify(sh));
    if (process.platform === 'win32') {
      assert('257 Windows 生成 commandWindows（不依赖默认 shell）',
        typeof sh.commandWindows === 'string' && sh.commandWindows === sh.command, JSON.stringify(sh));
    } else {
      assert('257 非 Windows 不写 commandWindows',
        !Object.prototype.hasOwnProperty.call(sh, 'commandWindows'), JSON.stringify(sh));
    }
    const eg = j.hooks?.SessionEnd?.[0] || {};
    const eh = eg.hooks?.[0] || {};
    assert('257 SessionEnd 写 capture --hook 且 timeout 3',
      eh.type === 'command'
        && String(eh.command || '').includes('capture --entry=minimax --hook')
        && eh.timeout === 3
        && !Object.prototype.hasOwnProperty.call(eg, 'matcher'),
      JSON.stringify(eg));
  }

  // 桌面配置迁走数据根后：hooks 必须写进活跃数据根，而不是静态 ~/.minimax；输出带数据根与来源。
  {
    const s = sandbox();
    const { dataDir: active, configFile } = relocateMinimax(s);
    const oldDefault = path.join(s.tools, '.minimax');
    fs.mkdirSync(oldDefault, { recursive: true });
    const r = kom(['hook', 'install', '--target=minimax'], s);
    const jp = path.join(active, 'hooks.json');
    assert('257 数据根迁移后 hooks 写活跃数据根而非 ~/.minimax',
      r.code === 0 && fs.existsSync(jp) && !fs.existsSync(path.join(oldDefault, 'hooks.json')),
      r.out + r.err);
    const expectedRootLine = `MiniMax Code 数据根：${active}（来源：desktop-config:${configFile}）`;
    assert('257 hook install 打印活跃数据根与桌面配置来源', r.out.includes(expectedRootLine), r.out + r.err);
    const j = (() => { try { return JSON.parse(read(jp) || '{}'); } catch { return {}; } })();
    assert('257 迁移目录的 hooks 同样是 enabled + SessionStart/SessionEnd',
      j.enabled === true && komCount(j, 'SessionStart', 'kom.mjs') === 1 && komCount(j, 'SessionEnd', 'kom.mjs') === 1,
      JSON.stringify(j));
    const st = kom(['hook', 'status', '--target=minimax'], s);
    assert('257 status 读活跃数据根的安装态',
      st.code === 0 && /MiniMax Code：SessionStart 已装/.test(st.out) && /MiniMax Code：SessionEnd 已装/.test(st.out),
      st.out + st.err);
    assert('257 hook status 打印数据根与来源且无旧根残留告警',
      st.out.includes(expectedRootLine) && !st.out.includes('检测到旧数据根残留'), st.out + st.err);
    const un = kom(['hook', 'uninstall', '--target=minimax'], s);
    const after = read(jp) || '';
    assert('257 uninstall 从活跃数据根移除 kom 条目',
      un.code === 0 && !after.includes('kom.mjs'), un.out + after.slice(0, 200));
  }

  // MINIMAX_DATA_DIR 环境变量与宿主 data-dir.js 同优先级。
  {
    const s = sandbox();
    const envRoot = path.join(s.dir, 'env-minimax');
    fs.mkdirSync(envRoot, { recursive: true });
    const r = kom(['hook', 'install', '--target=minimax'], s, { env: { MINIMAX_DATA_DIR: envRoot } });
    assert('257 MINIMAX_DATA_DIR 覆盖时 hooks 落该目录',
      r.code === 0 && fs.existsSync(path.join(envRoot, 'hooks.json'))
        && !fs.existsSync(path.join(s.tools, '.minimax', 'hooks.json')),
      r.out + r.err);
    assert('257 hook install 展示环境变量来源',
      r.out.includes(`MiniMax Code 数据根：${envRoot}（来源：env:MINIMAX_DATA_DIR）`), r.out + r.err);
  }

  // 旧数据根残留、活跃数据根缺失：status / doctor 明确报警并给重装命令，不自动改任何文件。
  {
    const s = sandbox();
    const { dataDir: active, configFile } = relocateMinimax(s);
    const legacy = path.join(s.tools, '.minimax');
    fs.mkdirSync(legacy, { recursive: true });
    const oldInstall = kom(['hook', 'install', '--target=minimax'], s, { env: { MINIMAX_DATA_DIR: legacy } });
    const legacyHooks = path.join(legacy, 'hooks.json');
    const legacyAgents = path.join(legacy, 'AGENTS.md');
    const legacyPointer = '# legacy\n\n<!-- keep-one-memory:start -->\n- old\n<!-- keep-one-memory:end -->\n';
    write(legacyAgents, legacyPointer);
    const activeHooks = path.join(active, 'hooks.json');
    const activeAgents = path.join(active, 'AGENTS.md');
    write(activeAgents, '中文回复\n');
    assert('257 残留前置：旧根有 kom hooks 与指针、活跃根没有',
      oldInstall.code === 0 && fs.existsSync(legacyHooks) && !fs.existsSync(activeHooks)
        && !!read(legacyAgents)?.includes('keep-one-memory:start') && !String(read(activeAgents)).includes('keep-one-memory:start'),
      oldInstall.out + oldInstall.err);

    const residues = minimaxRootResidues(s.tools, {});
    assert('257 残留检测返回 hooks 与 pointer 两类', residues.length === 1 + 1
      && residues.some(x => x.kind === 'hooks' && x.command.includes('hook install --target=minimax'))
      && residues.some(x => x.kind === 'pointer' && x.command === 'kom wire'),
      JSON.stringify(residues));
    const expectedRootLine = `MiniMax Code 数据根：${active}（来源：desktop-config:${configFile}）`;
    const st = kom(['hook', 'status', '--target=minimax'], s);
    assert('257 hook status 报警旧 hooks 残留并指路重装',
      st.code === 0 && st.out.includes('检测到旧数据根残留 hooks')
        && st.out.includes(legacyHooks) && st.out.includes(activeHooks)
        && st.out.includes('kom hook install --target=minimax'), st.out + st.err);
    assert('257 hook status 报警旧 AGENTS 残留并指路 kom wire',
      st.out.includes('检测到旧数据根残留指令指针')
        && st.out.includes(legacyAgents) && st.out.includes(activeAgents) && st.out.includes('kom wire'),
      st.out + st.err);
    assert('257 hook status 仍展示活跃数据根与来源', st.out.includes(expectedRootLine), st.out + st.err);

    const d = kom(['doctor'], s);
    assert('257 doctor 展示活跃数据根与来源并报警两类残留',
      d.out.includes(expectedRootLine)
        && d.out.includes('检测到旧数据根残留 hooks') && d.out.includes('kom hook install --target=minimax')
        && d.out.includes('检测到旧数据根残留指令指针') && d.out.includes('kom wire'),
      d.out.slice(-1200) + d.err);
    assert('257 残留告警只报告不自动清理/改写旧文件与活跃文件',
      read(legacyAgents) === legacyPointer && fs.existsSync(legacyHooks)
        && !fs.existsSync(activeHooks) && read(activeAgents) === '中文回复\n', '');
  }

  // doctor / console 也展示实际数据根与来源。
  {
    const s = sandbox({ git: true });
    const { dataDir: active, configFile } = relocateMinimax(s);
    kom(['init', '--global'], s);
    kom(['init'], s);
    const expectedRootLine = `MiniMax Code 数据根：${active}（来源：desktop-config:${configFile}）`;
    const d = kom(['doctor'], s);
    assert('257 doctor 展示 MiniMax 活跃数据根与来源',
      d.out.includes(expectedRootLine), d.out.slice(0, 1200) + d.err);
    const consoleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
    const c = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import { collectConsoleState } from ${JSON.stringify(consoleUrl)}; console.log(JSON.stringify(collectConsoleState()));`,
    ], {
      cwd: s.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, MINIMAX_DATA_DIR: '', MAVIS_DATA_DIR: '' },
    });
    let state = null;
    try { state = JSON.parse(c.stdout); } catch { /* 下面断言给原文 */ }
    const host = state?.hosts?.find(h => h.name === 'MiniMax Code');
    assert('257 console 展示 MiniMax 活跃根、来源、指针与钩子路径',
      c.status === 0 && host?.dir === active
        && host?.dataRoot?.dir === active && host?.dataRoot?.source === `desktop-config:${configFile}`
        && host?.pointer?.path === path.join(active, 'AGENTS.md')
        && host?.hook?.path === path.join(active, 'hooks.json'),
      `status=${c.status} ${c.stdout.slice(0, 500)} ${c.stderr}`);
  }

  // 保留用户已有 hooks、自动开启 enabled、重复安装不堆叠。
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.minimax'), { recursive: true });
    const p = path.join(s.tools, '.minimax', 'hooks.json');
    const userGroup = { matcher: 'write|edit', hooks: [{ type: 'command', command: 'echo user-hook', timeout: 5 }] };
    write(p, `${JSON.stringify({ enabled: false, hooks: { PreToolUse: [userGroup] }, note: 'keep' })}\n`);
    const r1 = kom(['hook', 'install', '--target=minimax'], s);
    const r2 = kom(['hook', 'install', '--target=minimax'], s);
    const j = JSON.parse(read(p) || '{}');
    assert('257 重复安装成功且把 enabled 打开',
      r1.code === 0 && r2.code === 0 && j.enabled === true, r1.out + r2.out + r1.err + r2.err);
    assert('257 保留用户已有 hooks 与未知顶层键',
      JSON.stringify(j.hooks?.PreToolUse) === JSON.stringify([userGroup]) && j.note === 'keep',
      JSON.stringify(j));
    assert('257 SessionStart/SessionEnd 各仅一条 kom handler（幂等）',
      komCount(j, 'SessionStart', 'kom.mjs') === 1 && komCount(j, 'SessionEnd', 'kom.mjs') === 1,
      JSON.stringify(j.hooks));

    const st = kom(['hook', 'status', '--target=minimax'], s);
    assert('257 status 报告两只事件已装且带 matcher 标签',
      st.code === 0 && /SessionStart 已装（startup\|resume，--format=json）/.test(st.out)
        && /SessionEnd 已装/.test(st.out), st.out + st.err);
    const un = kom(['hook', 'uninstall', '--target=minimax'], s);
    const j2 = JSON.parse(read(p) || '{}');
    assert('257 卸载只删 kom 条目并保留用户 hooks',
      un.code === 0 && JSON.stringify(j2.hooks?.PreToolUse) === JSON.stringify([userGroup])
        && komCount(j2, 'SessionStart', 'kom.mjs') === 0 && komCount(j2, 'SessionEnd', 'kom.mjs') === 0,
      un.out + JSON.stringify(j2));
  }

  // 指针与技能：迁移后的全局指令是 <dataDir>/AGENTS.md；旧 ~/.minimax 不写指针也不算未注册。
  {
    const s = sandbox({ git: true });
    const { dataDir: active } = relocateMinimax(s);
    write(path.join(active, 'AGENTS.md'), '中文回复\n');
    const oldDefault = path.join(s.tools, '.minimax');
    fs.mkdirSync(path.join(oldDefault, 'skills'), { recursive: true });
    kom(['init', '--global'], s);
    const w = kom(['wire'], s);
    const md = read(path.join(active, 'AGENTS.md')) || '';
    assert('257 wire 写活跃数据根 AGENTS.md 并保留已有内容',
      w.code === 0 && md.includes('keep-one-memory:start') && md.includes('中文回复'), w.out + w.err + md.slice(0, 200));
    assert('257 wire 不往静态 ~/.minimax 写 AGENTS.md',
      !fs.existsSync(path.join(oldDefault, 'AGENTS.md')));
    const unregistered = discoverUnregisteredEditors(s.tools, []);
    assert('257 旧 ~/.minimax 目录不被当成未注册宿主',
      !unregistered.some(d => path.resolve(d.dir) === path.resolve(oldDefault)),
      JSON.stringify(unregistered));

    const hi = kom(['hook', 'install', '--target=minimax'], s);
    const w2 = kom(['wire'], s);
    const md2 = read(path.join(active, 'AGENTS.md')) || '';
    assert('257 活跃数据根装好 SessionStart hook 后 wire 才改口走宿主注入',
      hi.code === 0 && w2.code === 0 && md2.includes('宿主 SessionStart hook 已在开场注入记忆清单'),
      hi.out + w2.out + w2.err + md2.slice(0, 300));
  }

  // 入口 ID 已进入 boot 白名单，--entry=minimax 输出仍是宿主认的 additionalContext。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const b = kom(['boot', '--entry=minimax', '--format=json'], s);
    let bj = null;
    try { bj = JSON.parse(b.out); } catch { /* 断言里报 */ }
    assert('257 boot --entry=minimax --format=json 输出 hookSpecificOutput',
      b.code === 0 && bj?.hookSpecificOutput?.hookEventName === 'SessionStart'
        && typeof bj.hookSpecificOutput.additionalContext === 'string',
      b.out.slice(0, 300) + b.err);
  }

  // 探测结论落入文档：宿主支持、命令参考与 README。
  {
    const doc = (rel) => read(path.join(KOM_DIR_FOR_TEST, rel)) || '';
    const hs = doc('references/host-support.md');
    assert('257 宿主文档写清 MiniMax 动态数据根、全局指令与 hooks schema',
      ['MiniMax Code', 'localRuntimeDataParentDir', 'MINIMAX_DATA_DIR', 'MAVIS_DATA_DIR', 'AGENTS.md',
        'hooks.json', 'enabled', 'startup|resume'].every(k => hs.includes(k)), hs.slice(0, 200));
    const cr = readCommandReference();
    assert('257 命令参考列出 --target=minimax、动态数据根与 hooks.json 约束',
      cr.includes('minimax') && cr.includes('hooks.json') && cr.includes('localRuntimeDataParentDir'), cr.slice(0, 200));
    assert('257 README 中英文都提到 MiniMax Code',
      doc('README.md').includes('MiniMax Code') && doc('README.en.md').includes('MiniMax Code'), '');
  }
}

export const groups = [
  { n: 257, fn: G257 },
];
