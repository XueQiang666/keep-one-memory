// groups-cw.mjs — 组 289：DSH 原生插件钩子（不再依赖 @deepseek-ai/dsh-hooks-claude-code）
// 1) kom hook install --target=dsh 写 profile 下 plugins/keep-one-memory/index.mjs（零宿主 import，
//    带 kom-hook:dsh 标记、嵌入 node/kom.mjs 路径），并在 cordis.patch.yml insert 相对路径挂载；
// 2) 旧桥接 hooks.json 只清 kom 条目（保留用户其他 hooks 与 hooks-claude-code 挂载），避免双注入；
// 3) 无 profile 目录 blocked；无标记同名文件拒绝覆盖；路径失效 / 内容过期 / 挂载禁用由 status 点名；
// 4) 端到端：agent/created → kom boot 注入（agent.inject 收到冻结消息）；agent/disposed → capture 落证据（entry=dsh，不再只读）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { EDITOR_REGISTRY, TOOLS_HOME } from '../lib/base.mjs';
import { HOOK_TARGETS, editorHookLinkProblem, hookConfigPath } from '../lib/hooks.mjs';
import { dshPluginFile, renderDshPlugin } from '../lib/hooks-dsh.mjs';
import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function localDay() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function setupProfile(s) {
  const profile = path.join(s.tools, '.dsh', 'profiles', 'desktop');
  fs.mkdirSync(profile, { recursive: true });
  write(path.join(profile, 'package.json'), `${JSON.stringify({ name: 'dsh-profile-desktop' })}\n`);
  write(path.join(profile, 'cordis.patch.yml'), '# patch\n');
  return profile;
}

const PROBE = `import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [ext, proj] = process.argv.slice(2);
const handlers = new Map();
const ctx = {
  on(n, fn) { if (!handlers.has(n)) handlers.set(n, []); handlers.get(n).push(fn); },
  get(s) { if (s === 'workingDirectory') return { ensure: async () => proj, get: () => proj }; return null; },
};
const mod = await import(pathToFileURL(ext).href);
mod.apply(ctx);
const sid = 'dsh-probe-1';
const injected = [];
const agent = { session: { header: { id: sid } }, inject(m) { injected.push(m); } };
await handlers.get('agent/created')[0]({ agent, source: 'startup' });
fs.appendFileSync(path.join(proj, '.keep-memory', 'open-loops.md'), '\\n- probe touched\\n');
handlers.get('agent/disposed')[0]({ agent });
const day = new Date();
const dayStr = day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
const dir = path.join(proj, '.keep-memory', 'local', 'pending', 'sessions', dayStr);
const deadline = Date.now() + 8000;
let rec = null;
while (Date.now() < deadline && !rec) {
  await new Promise(r => setTimeout(r, 100));
  if (!fs.existsSync(dir)) continue;
  for (const n of fs.readdirSync(dir)) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
      if (j.entry === 'dsh' && j.session === sid) { rec = j; break; }
    } catch { /* ignore */ }
  }
}
const m = injected[0];
console.log(JSON.stringify({
  count: injected.length,
  idType: typeof m?.id,
  role: m?.role,
  textHasRoot: String(m?.content?.[0]?.text || '').includes('# project_root:'),
  frozen: Object.isFrozen(m) && Object.isFrozen(m?.content) && Object.isFrozen(m?.source),
  source: m?.source?.kind,
  pending: !!rec,
  unflushed: rec?.unflushed,
  sessionStart: typeof rec?.sessionStart,
}));
`;

function G289() {
  group('DSH：原生 cordis 插件钩子（agent/created → boot 注入 / agent/disposed → capture）');

  // ① 注册表与目标
  {
    const row = EDITOR_REGISTRY.find(e => e.name === 'DSH');
    assert('289 DSH 注册表行声明 hook 关联', row?.hook === 'dsh', JSON.stringify(row));
    const t = HOOK_TARGETS.find(x => x.id === 'dsh');
    assert('289 HOOK_TARGETS 含 dsh 且为插件形态（非只读、有散场）',
      !!t && t.dsh === true && t.format === 'extension' && t.readOnly !== true && t.sessionEnd !== false, JSON.stringify(t));
    assert('289 编辑器注册表与钩子目标双向核验通过',
      editorHookLinkProblem(EDITOR_REGISTRY, HOOK_TARGETS) === '', editorHookLinkProblem(EDITOR_REGISTRY, HOOK_TARGETS));
    assert('289 插件文件落 ~/.dsh/profiles/desktop/plugins/keep-one-memory/index.mjs',
      hookConfigPath(t) === dshPluginFile()
        && dshPluginFile() === path.join(TOOLS_HOME, '.dsh', 'profiles', 'desktop', 'plugins', 'keep-one-memory', 'index.mjs'),
      hookConfigPath(t));
    assert('289 模板零宿主包 import（不依赖 @deepseek-ai/*）', !renderDshPlugin().includes('@deepseek-ai/'), '');
  }

  // ② 安装 / 旧桥接清理 / 幂等 / 卸载
  {
    const s = sandbox();
    const profile = setupProfile(s);
    const oldHooks = path.join(s.dir, 'old-hooks.json');
    write(oldHooks, `${JSON.stringify({
      hooks: {
        SessionStart: [
          { matcher: '*', hooks: [{ type: 'command', command: 'echo user-hook-start' }] },
          { hooks: [{ type: 'command', command: "$env:KOM_READ_ONLY='1'; & 'node' 'kom.mjs' boot --entry=dsh --format=json", timeout: 15 }] },
        ],
        PreToolUse: [{ hooks: [{ type: 'command', command: 'echo user-pre-tool' }] }],
      },
    }, null, 2)}\n`);
    const patchFile = path.join(profile, 'cordis.patch.yml');
    write(patchFile, `# patch\n- insert:\n    - id: hooks-claude-code\n      name: '@deepseek-ai/dsh-hooks-claude-code'\n      config:\n        configPath: '${oldHooks.replace(/\\/g, '/')}'\n`);

    const r = kom(['hook', 'install', '--target=dsh'], s);
    assert('289 hook install --target=dsh 退出 0', r.code === 0, r.out + r.err);
    const pluginFile = path.join(profile, 'plugins', 'keep-one-memory', 'index.mjs');
    const body = read(pluginFile) || '';
    assert('289 写入插件并带 kom 标记', body.startsWith('// kom-hook:dsh'), body.slice(0, 60));
    assert('289 插件含事件映射与 entry=dsh、零宿主 import',
      body.includes('agent/created') && body.includes('agent/disposed') && body.includes('--entry=dsh')
        && body.includes('capture') && body.includes('--hook') && !body.includes('@deepseek-ai/'), '');
    assert('289 插件嵌入安装时的 node 与 kom.mjs 绝对路径',
      body.includes(JSON.stringify(process.execPath))
        && body.includes(JSON.stringify(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs'))), '');
    const patch = read(patchFile) || '';
    assert('289 cordis.patch.yml insert 相对路径挂载',
      patch.includes('# kom-hook:dsh:start') && patch.includes('- id: keep-one-memory')
        && patch.includes("name: './plugins/keep-one-memory/index.mjs'"), patch);
    assert('289 不写 kom-hooks.json（不再走桥接协议）', !fs.existsSync(path.join(profile, 'kom-hooks.json')), '');
    const cleaned = JSON.parse(read(oldHooks) || '{}');
    const startCmds = (cleaned.hooks?.SessionStart || []).flatMap(g => (g.hooks || []).map(h => h.command));
    assert('289 旧桥接 hooks.json 只清 kom 条目、保留用户其他 hooks',
      !startCmds.some(c => String(c).includes('kom.mjs')) && startCmds.includes('echo user-hook-start')
        && JSON.stringify(cleaned.hooks?.PreToolUse || []).includes('echo user-pre-tool'), JSON.stringify(cleaned));
    assert('289 hooks-claude-code 挂载保留', patch.includes('@deepseek-ai/dsh-hooks-claude-code'), patch);
    assertIncludes('289 安装提示清理旧桥接条目', r.out, '已清理旧桥接 hooks.json 里的 1 条 kom 条目');

    const st = kom(['hook', 'status', '--target=dsh'], s);
    assert('289 status 退出 0 且报插件已装', st.code === 0 && st.out.includes('插件已装'), st.out + st.err);
    const again = kom(['hook', 'install', '--target=dsh'], s);
    assert('289 二次安装幂等', again.code === 0 && read(pluginFile) === body && read(patchFile) === patch, again.out + again.err);

    const doc = kom(['doctor', '--hooks'], s);
    assert('289 doctor --hooks 列出 DSH 且配置为是',
      doc.code === 0 && /DSH \| 配置 是/.test(doc.out), doc.out + doc.err);

    const un = kom(['hook', 'uninstall', '--target=dsh'], s);
    const patchAfter = read(patchFile) || '';
    assert('289 uninstall 删插件并移除挂载（保留桥接挂载）',
      un.code === 0 && !fs.existsSync(pluginFile) && !patchAfter.includes('keep-one-memory')
        && patchAfter.includes('@deepseek-ai/dsh-hooks-claude-code'), un.out + un.err);
    const un2 = kom(['hook', 'uninstall', '--target=dsh'], s);
    assert('289 再次 uninstall 报没有', un2.code === 0 && un2.out.includes('没有 kom DSH 插件'), un2.out + un2.err);
  }

  // ③ 无 profile 目录：blocked 不写盘
  {
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.dsh'), { recursive: true });
    const r = kom(['hook', 'install', '--target=dsh'], s);
    assert('289 无 profile 目录时 blocked 不写盘',
      r.code !== 0 && (r.out + r.err).includes('未发现 DSH profile 目录')
        && !fs.existsSync(path.join(s.tools, '.dsh', 'profiles')), r.out + r.err);
  }

  // ④ 无标记同名插件文件拒绝覆盖
  {
    const s = sandbox();
    const profile = setupProfile(s);
    const pluginFile = path.join(profile, 'plugins', 'keep-one-memory', 'index.mjs');
    fs.mkdirSync(path.dirname(pluginFile), { recursive: true });
    write(pluginFile, '// user own plugin\n');
    const r = kom(['hook', 'install', '--target=dsh'], s);
    assert('289 无标记同名插件文件拒绝覆盖',
      r.code !== 0 && (r.out + r.err).includes('拒绝覆盖') && read(pluginFile) === '// user own plugin\n', r.out + r.err);
  }

  // ⑤ 路径失效 / 内容过期 / 挂载被禁用 → status 非 0
  {
    const s = sandbox();
    const profile = setupProfile(s);
    kom(['hook', 'install', '--target=dsh'], s);
    const pluginFile = path.join(profile, 'plugins', 'keep-one-memory', 'index.mjs');
    const patchFile = path.join(profile, 'cordis.patch.yml');
    const body = read(pluginFile) || '';
    write(pluginFile, body.replace(/const SCRIPT = ".*";/, 'const SCRIPT = "D:\\\\nonexistent\\\\kom.mjs";'));
    const st = kom(['hook', 'status', '--target=dsh'], s);
    assert('289 嵌入路径失效判失效', st.code === 1 && st.out.includes('已失效'), st.out + st.err);

    kom(['hook', 'install', '--target=dsh'], s);
    write(pluginFile, `${read(pluginFile) || ''}// edited\n`);
    const st2 = kom(['hook', 'status', '--target=dsh'], s);
    assert('289 内容过期判待修复', st2.code === 1 && st2.out.includes('与当前技能版本不一致'), st2.out + st2.err);

    kom(['hook', 'install', '--target=dsh'], s);
    write(patchFile, `- insert:\n    - id: keep-one-memory\n      name: './plugins/keep-one-memory/index.mjs'\n      disabled: true\n`);
    const st3 = kom(['hook', 'status', '--target=dsh'], s);
    assert('289 挂载被禁用判待修复', st3.code === 1 && st3.out.includes('禁用'), st3.out + st3.err);
  }

  // ⑥ 端到端：agent/created 注入 + agent/disposed 落取证
  {
    const s = sandbox();
    const profile = setupProfile(s);
    kom(['hook', 'install', '--target=dsh'], s);
    kom(['init', '--no-hook'], s);
    const pluginFile = path.join(profile, 'plugins', 'keep-one-memory', 'index.mjs');
    const probe = path.join(s.dir, 'dsh-probe.mjs');
    write(probe, PROBE);
    const r = spawnSync(process.execPath, [probe, pluginFile, s.proj], {
      cwd: s.proj,
      encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    assert('289 probe 退出 0', r.status === 0, (r.stderr || '') + (r.stdout || ''));
    let out = null;
    try { out = JSON.parse(String(r.stdout || '').trim().split('\n').pop() || 'null'); } catch { out = null; }
    assert('289 agent/created 注入冻结 UserMessage（含项目层、source 标记）',
      !!out && out.count === 1 && out.idType === 'string' && out.role === 'user' && out.textHasRoot
        && out.frozen === true && out.source === 'plugin:keep-one-memory', JSON.stringify(out));
    assert('289 agent/disposed 落本场证据（entry=dsh、unflushed、有 sessionStart）',
      !!out && out.pending === true && out.unflushed === true && out.sessionStart === 'number', JSON.stringify(out));

    const bootLog = read(path.join(s.home, 'run', 'boot.jsonl')) || '';
    assert('289 boot 账本记 entry=dsh 且项目层命中',
      bootLog.includes('"entry":"dsh"') && bootLog.includes('"hit":true') && bootLog.includes('"cwdSource":"stdin"'), bootLog);
    const lv = JSON.parse(read(path.join(s.proj, '.keep-memory', '.kom-lastver.json')) || '{}');
    assert('289 按 session_id 记本场开场（boots/bootEntries）',
      typeof lv.boots?.['dsh-probe-1'] === 'number' && lv.bootEntries?.['dsh-probe-1'] === 'dsh', JSON.stringify(lv));

    const pendingDir = path.join(s.proj, '.keep-memory', 'local', 'pending', 'sessions', localDay());
    const records = fs.existsSync(pendingDir)
      ? fs.readdirSync(pendingDir).filter(n => n.endsWith('.json')).map(n => JSON.parse(read(path.join(pendingDir, n)) || '{}'))
      : [];
    const rec = records.find(x => x.entry === 'dsh' && x.session === 'dsh-probe-1');
    assert('289 pending 记录含本场归属与 sessionStart',
      !!rec && rec.unflushed === true && typeof rec.sessionStart === 'number' && rec.sessionStart > 0, JSON.stringify(records));
  }
}

export const groups = [{ n: 289, fn: G289 }];
