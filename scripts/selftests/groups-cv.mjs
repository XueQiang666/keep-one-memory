// groups-cv.mjs — 组 288：PI Agent / PI-Desktop 钩子（全局 extension 事件系统）
// 1) pi 没有文件式 hook 配置：kom hook install --target=pi 写 ~/.pi/agent/extensions/keep-one-memory.js
//    （CLI / pi-web / 桌面版共用 agent 根，自动发现），带 kom 标记、幂等、无标记同名文件拒绝覆盖；
// 2) 事件映射：session_start → boot（stdin {cwd, session_id}）；before_agent_start 首次注入 kom-boot 消息；
//    session_shutdown → capture --hook；/reload 不重跑 boot、不写散场记录；
// 3) 检测目录认 ~/.pi 或 ~/.pi-desktop（只装桌面版也能装），两处都不存在时不凭空建目录；
// 4) status/inspect 判已装 / 路径失效 / 内容过期；wire 指针块随已装切换文案。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { EDITOR_REGISTRY, TOOLS_HOME } from '../lib/base.mjs';
import { HOOK_TARGETS, editorHookLinkProblem, hookConfigPath, inspectHookTarget } from '../lib/hooks.mjs';
import { piDetectDirs, piHookFile, renderPiExtension } from '../lib/hooks-pi.mjs';
import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function extPath(s) {
  return path.join(s.tools, '.pi', 'agent', 'extensions', 'keep-one-memory.js');
}

function localDay() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const PROBE = `import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [ext, proj] = process.argv.slice(2);
function makePi() {
  const map = new Map();
  return { map, pi: { on(n, fn) { if (!map.has(n)) map.set(n, []); map.get(n).push(fn); } } };
}
const entries = [];
const sid = 'kom-pi-probe-1';
const ctx = { cwd: proj, sessionManager: { getSessionId: () => sid, getEntries: () => entries } };
const first = makePi();
const mod = await import(pathToFileURL(ext).href);
mod.default(first.pi);
await first.map.get('session_start')[0]({ type: 'session_start', reason: 'startup' }, ctx);
const boot = await first.map.get('before_agent_start')[0]({ type: 'before_agent_start' }, ctx);
if (boot?.message) entries.push({ type: 'custom_message', customType: boot.message.customType, content: boot.message.content });
const boot2 = await first.map.get('before_agent_start')[0]({}, ctx);
fs.appendFileSync(path.join(proj, '.keep-memory', 'open-loops.md'), '\\n- probe touched\\n');
const lvPath = path.join(proj, '.keep-memory', '.kom-lastver.json');
const beforeReload = fs.readFileSync(lvPath, 'utf8');
const second = makePi();
const mod2 = await import(pathToFileURL(ext).href + '?reload=1');
mod2.default(second.pi);
await second.map.get('session_start')[0]({ type: 'session_start', reason: 'reload' }, ctx);
const afterReload = fs.readFileSync(lvPath, 'utf8');
const reloadInject = await second.map.get('before_agent_start')[0]({}, ctx);
await first.map.get('session_shutdown')[0]({ type: 'session_shutdown', reason: 'quit' }, ctx);
console.log(JSON.stringify({
  type: boot?.message?.customType || null,
  display: boot?.message?.display,
  len: boot?.message?.content?.length || 0,
  hasRoot: String(boot?.message?.content || '').includes('# project_root:'),
  secondInject: boot2 !== undefined,
  reloadInject: reloadInject !== undefined,
  reloadChangedLastver: beforeReload !== afterReload,
  sid,
}));
`;

function G288() {
  group('PI Agent / PI-Desktop：全局扩展钩子（session_start → boot / before_agent_start 注入 / session_shutdown → capture）');

  // ① 注册表与目标
  {
    const row = EDITOR_REGISTRY.find(e => /PI Agent/.test(e.name));
    assert('288 PI 注册表行声明 hook 关联', row?.hook === 'pi', JSON.stringify(row));
    const t = HOOK_TARGETS.find(x => x.id === 'pi');
    assert('288 HOOK_TARGETS 含 pi 且为扩展形态',
      !!t && t.pi === true && t.format === 'extension' && t.dir === '.pi', JSON.stringify(t));
    assert('288 编辑器注册表与钩子目标双向核验通过',
      editorHookLinkProblem(EDITOR_REGISTRY, HOOK_TARGETS) === '', editorHookLinkProblem(EDITOR_REGISTRY, HOOK_TARGETS));
    assert('288 扩展文件落 ~/.pi/agent/extensions/keep-one-memory.js',
      hookConfigPath(t) === piHookFile()
        && piHookFile() === path.join(TOOLS_HOME, '.pi', 'agent', 'extensions', 'keep-one-memory.js'), hookConfigPath(t));
    assert('288 检测目录含 ~/.pi 与 ~/.pi-desktop',
      piDetectDirs().join('|') === [path.join(TOOLS_HOME, '.pi'), path.join(TOOLS_HOME, '.pi-desktop')].join('|'),
      piDetectDirs().join('|'));
  }

  // ② 安装 / 状态 / 幂等 / 卸载
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi'), { recursive: true });
    const r = kom(['hook', 'install', '--target=pi'], s);
    assert('288 hook install --target=pi 退出 0', r.code === 0, r.out + r.err);
    const file = extPath(s);
    const body = read(file) || '';
    assert('288 写入扩展文件并带 kom 标记', body.startsWith('// kom-hook:pi'), body.slice(0, 60));
    assert('288 扩展含事件映射与 entry=pi',
      body.includes('session_start') && body.includes('before_agent_start') && body.includes('session_shutdown')
        && body.includes('--entry=pi') && body.includes('capture') && body.includes('--hook'), '');
    assert('288 扩展嵌入安装时的 node 与 kom.mjs 绝对路径',
      body.includes(JSON.stringify(process.execPath))
        && body.includes(JSON.stringify(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs'))), '');
    assertIncludes('288 安装提示生效条件', r.out, '/reload');

    const st = kom(['hook', 'status', '--target=pi'], s);
    assert('288 status 退出 0 且报已装', st.code === 0 && st.out.includes('扩展已装'), st.out + st.err);

    const again = kom(['hook', 'install', '--target=pi'], s);
    assert('288 二次安装幂等（内容不变）', again.code === 0 && read(file) === body, again.out + again.err);

    const un = kom(['hook', 'uninstall', '--target=pi'], s);
    assert('288 uninstall 删除扩展文件', un.code === 0 && !fs.existsSync(file) && un.out.includes('已移除 kom 扩展'), un.out + un.err);
    const un2 = kom(['hook', 'uninstall', '--target=pi'], s);
    assert('288 再次 uninstall 报没有扩展', un2.code === 0 && un2.out.includes('没有 kom 扩展'), un2.out + un2.err);
  }

  // ③ 只装桌面版（~/.pi-desktop 存在、~/.pi 不存在）：也装，写入仍落 ~/.pi/agent
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi-desktop'), { recursive: true });
    const r = kom(['hook', 'install', '--target=pi'], s);
    assert('288 只装桌面版也 present 并安装', r.code === 0 && fs.existsSync(extPath(s)), r.out + r.err);
  }

  // ④ 两个检测目录都不存在：不凭空建 ~/.pi
  {
    const s = sandbox();
    const r = kom(['hook', 'install', '--target=pi'], s);
    assert('288 两目录都不存在时不凭空建 ~/.pi',
      r.code === 0 && !fs.existsSync(path.join(s.tools, '.pi')) && r.out.includes('未发现任何目标编辑器'), r.out + r.err);
  }

  // ⑤ 无标记同名文件拒绝覆盖
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi'), { recursive: true });
    const file = extPath(s);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    write(file, '// user own extension\n');
    const r = kom(['hook', 'install', '--target=pi'], s);
    assert('288 无标记同名文件拒绝覆盖', r.code !== 0 && (r.out + r.err).includes('拒绝覆盖') && read(file) === '// user own extension\n', r.out + r.err);
  }

  // ⑥ 路径失效与内容过期 → status 非 0
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi'), { recursive: true });
    kom(['hook', 'install', '--target=pi'], s);
    const file = extPath(s);
    const body = read(file) || '';
    const broken = body.replace(/const SCRIPT = ".*";/, 'const SCRIPT = "D:\\\\nonexistent\\\\kom.mjs";');
    write(file, broken);
    const st = kom(['hook', 'status', '--target=pi'], s);
    assert('288 嵌入路径失效判失效', st.code === 1 && st.out.includes('路径已失效'), st.out + st.err);

    kom(['hook', 'install', '--target=pi'], s);
    write(file, `${read(file) || ''}// edited\n`);
    const st2 = kom(['hook', 'status', '--target=pi'], s);
    assert('288 内容与当前技能版本不一致判待修复', st2.code === 1 && st2.out.includes('与当前技能版本不一致'), st2.out + st2.err);
  }

  // ⑦ 模板渲染后语法合法
  {
    const s = sandbox();
    const rendered = renderPiExtension();
    assert('288 模板占位符已替换', !rendered.includes('__KOM_NODE__') && !rendered.includes('__KOM_SCRIPT__'), '');
    const mjs = path.join(s.dir, 'ext-check.mjs');
    write(mjs, rendered);
    const chk = spawnSync(process.execPath, ['--check', mjs], { encoding: 'utf8' });
    assert('288 渲染后的扩展 node --check 通过', chk.status === 0, chk.stderr || chk.error?.message || '');
  }

  // ⑧ 扩展行为端到端：boot 注入 / 同会话只注入一次 / reload 不重跑 boot / shutdown 落取证
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi'), { recursive: true });
    kom(['hook', 'install', '--target=pi'], s);
    kom(['init', '--no-hook'], s);
    const extMjs = path.join(s.dir, 'ext-probe.mjs');
    write(extMjs, read(extPath(s)) || '');
    const probe = path.join(s.dir, 'probe.mjs');
    write(probe, PROBE);
    const r = spawnSync(process.execPath, [probe, extMjs, s.proj], {
      cwd: s.proj,
      encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    assert('288 probe 退出 0', r.status === 0, (r.stderr || '') + (r.stdout || ''));
    let out = null;
    try { out = JSON.parse(String(r.stdout || '').trim().split('\n').pop() || 'null'); } catch { out = null; }
    assert('288 before_agent_start 返回 kom-boot 消息（display:false、含项目层）',
      !!out && out.type === 'kom-boot' && out.display === false && out.hasRoot && out.len > 0, JSON.stringify(out));
    assert('288 同一会话第二次 run 不重复注入', !!out && out.secondInject === false, JSON.stringify(out));
    assert('288 /reload 后不重复注入且不重跑 boot（lastver 不变）',
      !!out && out.reloadInject === false && out.reloadChangedLastver === false, JSON.stringify(out));

    const bootLog = read(path.join(s.home, 'run', 'boot.jsonl')) || '';
    assert('288 boot 账本记 entry=pi 且项目层命中',
      bootLog.includes('"entry":"pi"') && bootLog.includes('"hit":true') && bootLog.includes('"cwdSource":"stdin"'), bootLog);
    const lv = JSON.parse(read(path.join(s.proj, '.keep-memory', '.kom-lastver.json')) || '{}');
    assert('288 按 session_id 记本场开场（boots/bootEntries）',
      typeof lv.boots?.['kom-pi-probe-1'] === 'number' && lv.bootEntries?.['kom-pi-probe-1'] === 'pi', JSON.stringify(lv));

    const pendingDir = path.join(s.proj, '.keep-memory', 'local', 'pending', 'sessions', localDay());
    const records = fs.existsSync(pendingDir)
      ? fs.readdirSync(pendingDir).filter(n => n.endsWith('.json')).map(n => JSON.parse(read(path.join(pendingDir, n)) || '{}'))
      : [];
    const rec = records.find(x => x.entry === 'pi' && x.session === 'kom-pi-probe-1');
    assert('288 session_shutdown 跑 capture --hook 并落本场证据',
      !!rec && rec.unflushed === true && typeof rec.sessionStart === 'number' && rec.sessionStart > 0, JSON.stringify(records));
  }

  // ⑨ wire 文案与 doctor --hooks 随已装切换
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.pi'), { recursive: true });
    kom(['hook', 'install', '--target=pi'], s);
    kom(['wire'], s);
    const agents = read(path.join(s.tools, '.pi', 'agent', 'AGENTS.md')) || '';
    assert('288 装好 hook 后 wire 指针块切到「已在开场注入」', agents.includes('已在开场注入记忆清单'), agents.slice(0, 400));
    const doc = kom(['doctor', '--hooks'], s);
    assert('288 doctor --hooks 列出 PI 且配置为是',
      doc.code === 0 && /PI Agent \/ PI-Desktop \| 配置 是/.test(doc.out), doc.out + doc.err);
    const inspProbe = path.join(s.dir, 'inspect.mjs');
    write(inspProbe, `import { HOOK_TARGETS, inspectHookTarget } from ${JSON.stringify(pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'hooks.mjs')).href)};\n`
      + `const t = HOOK_TARGETS.find(x => x.id === 'pi');\n`
      + `console.log(JSON.stringify(inspectHookTarget(t, true)));\n`);
    const inspRun = spawnSync(process.execPath, [inspProbe], {
      encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    let insp = null;
    try { insp = JSON.parse(String(inspRun.stdout || '').trim()); } catch { insp = null; }
    assert('288 inspectHookTarget(pi) 报已装',
      inspRun.status === 0 && insp?.tone === 'ok' && insp?.start?.state === 'ok' && insp?.schema === 'Extension',
      String(inspRun.stderr || '') + JSON.stringify(insp));
  }
}

export const groups = [{ n: 288, fn: G288 }];
