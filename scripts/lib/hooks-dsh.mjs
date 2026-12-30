// hooks-dsh.mjs — DSH 原生插件安装器（自 hooks.mjs 拆出，与 hooks-pi.mjs 同形）
//
// DSH 是 cordis 插件树：kom 自己写一个原生插件（零宿主包依赖），落在
// ~/.dsh/profiles/<profile>/plugins/keep-one-memory/index.mjs，并在该 profile 的
// cordis.patch.yml 里 insert 一条相对 specifier 挂载（cordis-plugin-loader 按配置文件 URL 解析，
// 不进 node_modules / 不改 package.json / 不跑 pnpm）。插件把 agent/created → kom boot、
// agent/disposed → kom capture 映射到既有 hook 输入协议（stdin {cwd, session_id}）——
// 不再依赖 @deepseek-ai/dsh-hooks-claude-code 桥接插件，也不再只读。
// 旧桥接（hooks-claude-code 读的 hooks.json）里若还有 kom 条目，安装/卸载只删 kom 条目，
// 保留用户其他 hooks 与桥接挂载（避免双注入）。

import path from 'node:path';

import { SKILL_DIR, TOOLS_HOME, envError, exists, readForRewrite, readText, realOrNull } from './base.mjs';

const DSH_PLUGIN_MARK = 'kom-hook:dsh';
const DSH_BRIDGE_PLUGIN = '@deepseek-ai/dsh-hooks-claude-code';
const DSH_PLUGIN_ID = 'keep-one-memory';
const DSH_PLUGIN_SPEC = './plugins/keep-one-memory/index.mjs';
const DSH_PLUGIN_TEMPLATE = ['templates', 'dsh-plugin', 'keep-one-memory.mjs'];
const PATCH_START = '# kom-hook:dsh:start';
const PATCH_END = '# kom-hook:dsh:end';
// 与 hooks.mjs 的命令所有权正则同口径：只认安装器精确形态（带 --cwd 等自定义参数的不碰）。
const KOM_BOOT_RE = /kom\.mjs['"]?\s+boot\s+(?:--entry=[A-Za-z0-9-]+\s+)?--format=(?:json|plain)\s*$/;
const KOM_CAPTURE_RE = /kom\.mjs['"]?\s+capture\s+(?:--entry=[A-Za-z0-9-]+\s+)?--hook\s*$/;

export function dshProfileDir() {
  const root = path.join(TOOLS_HOME, '.dsh', 'profiles');
  const explicit = String(process.env.KOM_DSH_PROFILE || '').trim();
  return path.join(root, explicit || 'desktop');
}

export function dshPluginFile() {
  return path.join(dshProfileDir(), 'plugins', 'keep-one-memory', 'index.mjs');
}

export function dshPatchFile() {
  return path.join(dshProfileDir(), 'cordis.patch.yml');
}

export function renderDshPlugin() {
  const template = readText(path.join(SKILL_DIR, ...DSH_PLUGIN_TEMPLATE));
  if (template == null) throw envError('DSH 插件模板缺失：templates/dsh-plugin/keep-one-memory.mjs');
  const script = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  return template
    .replaceAll('__KOM_NODE__', JSON.stringify(process.execPath))
    .replaceAll('__KOM_SCRIPT__', JSON.stringify(script));
}

// 插件文件里嵌入的 node 与 kom.mjs 绝对路径（安装时固化；本体迁移 / node 升级后失效会被点名）。
function embeddedPaths(text) {
  const pick = (name) => {
    const m = new RegExp(`const\\s+${name}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*")\\s*;`).exec(text);
    if (!m) return '';
    try {
      const value = JSON.parse(m[1]);
      return typeof value === 'string' ? value : '';
    } catch { return ''; }
  };
  const node = pick('NODE');
  const script = pick('SCRIPT');
  return node && script ? { node, script } : null;
}

function yamlScalar(raw) {
  return String(raw || '').trim().replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
}

// 轻量解析 cordis.patch.yml 的挂载条目（id/name/disabled；够用来找 kom 插件与旧桥接）。
function dshMountEntries(raw) {
  const mounts = [];
  let current = null;
  for (const line of String(raw || '').split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const item = line.match(/^(\s*)-\s+(id|name):\s*(.*)$/);
    if (item) {
      if (current) mounts.push(current);
      current = { indent: item[1].length, id: '', name: '', configPath: '', disabled: false };
      current[item[2]] = yamlScalar(item[3]);
      continue;
    }
    if (!current) continue;
    if (line.match(/^\s*/)[0].length <= current.indent) {
      mounts.push(current);
      current = null;
      continue;
    }
    const prop = line.match(/^\s*(id|name|configPath|disabled):\s*(.*)$/);
    if (!prop) continue;
    const value = yamlScalar(prop[2]);
    if (prop[1] === 'disabled') current.disabled = value === 'true';
    else current[prop[1]] = value;
  }
  if (current) mounts.push(current);
  return mounts;
}

function isKomMount(mount) {
  const name = String(mount?.name || '').replace(/\\/g, '/');
  return mount?.id === DSH_PLUGIN_ID
    || name === DSH_PLUGIN_SPEC.slice(2)
    || name === DSH_PLUGIN_SPEC
    || name.endsWith('/plugins/keep-one-memory/index.mjs');
}

function mountState(patchText) {
  const ours = dshMountEntries(patchText).filter(isKomMount);
  if (!ours.length) return { mounted: false, disabled: false };
  return { mounted: true, disabled: ours.every(mount => mount.disabled) };
}

function markedBlock() {
  return [
    PATCH_START,
    '- insert:',
    `    - id: ${DSH_PLUGIN_ID}`,
    `      name: '${DSH_PLUGIN_SPEC}'`,
    PATCH_END,
  ].join('\n');
}

function stripMarkedBlock(text) {
  const s = String(text || '');
  const start = s.indexOf(PATCH_START);
  if (start < 0) return { text: s, removed: false };
  const endIdx = s.indexOf(PATCH_END, start);
  if (endIdx < 0) return { text: s, removed: false };
  const afterEnd = endIdx + PATCH_END.length;
  const before = s.slice(0, start).replace(/\n+$/, '');
  const after = s.slice(afterEnd).replace(/^\n+/, '');
  const joined = [before, after].filter(part => part.trim()).join('\n');
  return { text: joined ? `${joined}\n` : '', removed: true };
}

function ensurePatchMount(patchText) {
  const s = String(patchText || '');
  const block = markedBlock();
  if (s.includes(PATCH_START)) {
    const start = s.indexOf(PATCH_START);
    const endIdx = s.indexOf(PATCH_END, start);
    if (endIdx >= 0) {
      const replaced = `${s.slice(0, start)}${block}${s.slice(endIdx + PATCH_END.length)}`;
      return replaced;
    }
  }
  // 已有非标记的自家挂载（用户手工挂载/旧版）：不重复追加，视为已挂载。
  if (mountState(s).mounted) return s;
  const base = s.replace(/\n*$/, '');
  return `${base ? `${base}\n` : ''}${block}\n`;
}

function removePatchMount(patchText) {
  const stripped = stripMarkedBlock(patchText);
  if (stripped.removed) return { text: stripped.text, changed: stripped.text !== String(patchText || '') };
  return { text: String(patchText || ''), changed: false };
}

function isKomCommand(command) {
  const text = String(command || '');
  return KOM_BOOT_RE.test(text) || KOM_CAPTURE_RE.test(text);
}

// 旧桥接 hooks.json 清理：只删 kom 的命令条目，保留用户其他 hooks 与其他事件；
// 支持嵌套 { hooks: { Event: [group...] } } 与平铺 { Event: [entry...] } 两种形态。
function cleanupLegacyHooks(raw) {
  let json;
  try { json = JSON.parse(raw); } catch { return { text: raw, removed: 0 }; }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { text: raw, removed: 0 };
  const nested = !!(json.hooks && typeof json.hooks === 'object' && !Array.isArray(json.hooks));
  const map = nested ? json.hooks : json;
  let removed = 0;
  for (const key of Object.keys(map)) {
    const list = map[key];
    if (!Array.isArray(list)) continue;
    const kept = [];
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') { kept.push(entry); continue; }
      if (Array.isArray(entry.hooks)) {
        const inner = entry.hooks.filter(h => {
          if (!h || typeof h !== 'object') return true;
          if (isKomCommand(h.command)) { removed++; return false; }
          return true;
        });
        if (!inner.length) continue;
        kept.push(inner.length === entry.hooks.length ? entry : { ...entry, hooks: inner });
        continue;
      }
      if (typeof entry.command === 'string' && isKomCommand(entry.command)) { removed++; continue; }
      kept.push(entry);
    }
    if (kept.length) map[key] = kept;
    else if (list.length) delete map[key];
  }
  if (nested && !Object.keys(json.hooks).length) delete json.hooks;
  if (!removed) return { text: raw, removed: 0 };
  const indentMatch = raw.match(/\n([ \t]+)"/);
  const indent = indentMatch ? indentMatch[1] : '  ';
  const tail = raw.endsWith('\n') ? '\n' : '';
  return { text: JSON.stringify(json, null, indent) + tail, removed };
}

// 旧桥接配置路径：profile 的 cordis.patch.yml 或 bundles 自带 patch 里
// name === '@deepseek-ai/dsh-hooks-claude-code' 的启用挂载的 configPath。
function bridgeConfigPaths(profile) {
  const out = [];
  const seen = new Set();
  const add = (raw) => {
    const value = String(raw || '').trim();
    if (!value) return;
    const abs = path.isAbsolute(value) ? path.normalize(value) : path.resolve(profile, value);
    if (!seen.has(abs)) { seen.add(abs); out.push(abs); }
  };
  const profilePatch = readForRewrite(path.join(profile, 'cordis.patch.yml')) || '';
  for (const mount of dshMountEntries(profilePatch)) {
    if (mount.name === DSH_BRIDGE_PLUGIN && !mount.disabled) add(mount.configPath);
  }
  let pkg = {};
  try { pkg = JSON.parse(readForRewrite(path.join(profile, 'package.json')) || '{}'); } catch { pkg = {}; }
  const bundles = Array.isArray(pkg?.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : [];
  for (const bundle of bundles) {
    if (typeof bundle !== 'string' || !bundle.trim()) continue;
    const patch = readForRewrite(path.join(profile, 'node_modules', ...bundle.split('/'), 'cordis.patch.yml'));
    if (patch == null) continue;
    for (const mount of dshMountEntries(patch)) {
      if (mount.name === DSH_BRIDGE_PLUGIN && !mount.disabled) add(mount.configPath);
    }
  }
  // 旧版可能落在 profile 级 kom-hooks.json；一并作为候选（存在才清）。
  add(path.join(profile, 'kom-hooks.json'));
  return out;
}

function legacyCleanupChanges(profile) {
  const changes = [];
  let removed = 0;
  for (const file of bridgeConfigPaths(profile)) {
    const raw = readForRewrite(file);
    if (raw == null) continue;
    const cleaned = cleanupLegacyHooks(raw);
    if (cleaned.removed > 0 && cleaned.text !== raw) {
      changes.push({ type: 'file-write', target: file, before: raw, after: cleaned.text });
      removed += cleaned.removed;
    }
  }
  return { changes, removed };
}

export function planDshInstall() {
  const profile = dshProfileDir();
  const file = dshPluginFile();
  const patchFile = dshPatchFile();
  const blocked = !exists(profile)
    ? `未发现 DSH profile 目录：${profile}（先启动一次 DSH 生成 profile，再装钩子）`
    : '';
  if (blocked) return { file, before: null, after: null, changed: false, changes: [], removed: 0, format: 'plugin', blocked };
  const before = readForRewrite(file);
  const after = renderDshPlugin();
  if (before !== null && !before.includes(DSH_PLUGIN_MARK)) {
    return {
      file, before, after: null, changed: false, changes: [], removed: 0, format: 'plugin',
      blocked: `目标文件已存在且不是 kom 生成的插件：${file}（拒绝覆盖，请先移走或改名再装）`,
    };
  }
  const changes = [];
  if (before !== after) changes.push({ type: 'file-write', target: file, before, after });
  const patchBefore = readForRewrite(patchFile);
  const patchText = patchBefore ?? '';
  const patchAfter = ensurePatchMount(patchText);
  if (patchAfter !== patchText) changes.push({ type: 'file-write', target: patchFile, before: patchBefore, after: patchAfter });
  const legacy = legacyCleanupChanges(profile);
  changes.push(...legacy.changes);
  return {
    file,
    before,
    after,
    changed: changes.length > 0,
    changes,
    removed: legacy.removed,
    format: 'plugin',
    blocked: '',
  };
}

export function planDshUninstall() {
  const profile = dshProfileDir();
  const file = dshPluginFile();
  const patchFile = dshPatchFile();
  const changes = [];
  let removed = 0;
  const before = readForRewrite(file);
  if (before !== null && before.includes(DSH_PLUGIN_MARK)) {
    changes.push({ type: 'file-delete', target: file, before });
    removed++;
  }
  const patchBefore = readForRewrite(patchFile);
  if (patchBefore != null) {
    const unmounted = removePatchMount(patchBefore);
    if (unmounted.changed) changes.push({ type: 'file-write', target: patchFile, before: patchBefore, after: unmounted.text });
  }
  const legacy = legacyCleanupChanges(profile);
  changes.push(...legacy.changes);
  removed += legacy.removed;
  return {
    file,
    before,
    after: null,
    changed: changes.length > 0,
    changes,
    removed,
  };
}

function inspectPlugin(before) {
  const embedded = embeddedPaths(before);
  if (!embedded) {
    return {
      state: 'unparsed',
      detail: '插件文件解析不出嵌入的 node / kom.mjs 路径 → 重跑 kom hook install --target=dsh',
    };
  }
  const paths = [embedded.node, embedded.script];
  const volatile = paths.filter(p => /[\\/]_npx[\\/]/i.test(p));
  if (volatile.length) {
    return {
      state: 'stale',
      detail: `插件嵌入路径指向 npx 缓存（会被清理）：${volatile.join('、')} → 重跑 kom hook install --target=dsh`,
      missing: volatile,
      volatile: true,
    };
  }
  const missing = paths.filter(p => realOrNull(p) === null);
  if (missing.length) {
    return {
      state: 'stale',
      detail: `插件嵌入路径已失效：${missing.join('、')} → 重跑 kom hook install --target=dsh`,
      missing,
    };
  }
  let current = null;
  try { current = renderDshPlugin(); } catch { current = null; }
  if (current !== null && before !== current) {
    return {
      state: 'stale',
      detail: '插件文件与当前技能版本不一致（node / 技能路径或模板已变）→ 重跑 kom hook install --target=dsh',
    };
  }
  return { state: 'ok' };
}

export function inspectDshHook(installed) {
  const profile = dshProfileDir();
  const file = dshPluginFile();
  if (!installed) {
    return {
      applicable: true, tone: '', label: '未安装', detail: '未检测到宿主配置目录',
      path: file, start: null, end: null,
    };
  }
  if (!exists(profile)) {
    return {
      applicable: true, tone: 'bad', label: '待修复', detail: `未发现 DSH profile 目录：${profile}`,
      path: file, start: { state: 'stale' }, end: { state: 'stale' }, schema: 'Plugin',
    };
  }
  const before = readForRewrite(file);
  if (before === null) {
    return {
      applicable: true, tone: 'warn', label: '待安装', detail: '未写 plugins/keep-one-memory/index.mjs',
      path: file, start: { state: 'none' }, end: { state: 'none' }, schema: 'Plugin',
    };
  }
  if (!before.includes(DSH_PLUGIN_MARK)) {
    return {
      applicable: true, tone: 'bad', label: '待修复', detail: '目标文件不是 kom 生成的插件（拒绝覆盖）',
      path: file, start: { state: 'stale' }, end: { state: 'stale' }, schema: 'Plugin',
    };
  }
  const state = inspectPlugin(before);
  if (state.state !== 'ok') {
    return {
      applicable: true, tone: 'bad', label: '待修复', detail: state.detail,
      path: file, start: { state: state.state, missing: state.missing, volatile: state.volatile },
      end: { state: state.state, missing: state.missing, volatile: state.volatile }, schema: 'Plugin',
    };
  }
  const patchText = readForRewrite(dshPatchFile()) || '';
  const mount = mountState(patchText);
  if (!mount.mounted || mount.disabled) {
    return {
      applicable: true, tone: 'bad', label: '待修复',
      detail: mount.disabled
        ? 'cordis.patch.yml 里 kom 插件挂载被禁用 → 启用或重跑 kom hook install --target=dsh'
        : 'cordis.patch.yml 未挂载 kom 插件 → 重跑 kom hook install --target=dsh',
      path: file, start: { state: 'stale' }, end: { state: 'stale' }, schema: 'Plugin',
    };
  }
  const legacy = legacyCleanupChanges(profile);
  if (legacy.removed > 0) {
    return {
      applicable: true, tone: 'bad', label: '待修复',
      detail: `旧桥接 hooks.json 仍有 ${legacy.removed} 条 kom 条目（会双注入）→ 重跑 kom hook install --target=dsh`,
      path: file, start: { state: 'stale' }, end: { state: 'stale' }, schema: 'Plugin',
    };
  }
  return {
    applicable: true, tone: 'ok', label: '已装',
    detail: 'DSH 原生插件（agent/created → boot；agent/disposed → capture）',
    path: file, start: { state: 'ok' }, end: { state: 'ok' }, schema: 'Plugin',
  };
}
