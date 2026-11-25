// hooks.mjs — SessionStart / SessionEnd 钩子安装器：把开场读记忆与散场取证从「模型记得」变成宿主必执行的一步。
//
// 为什么需要它：指针块只是提示词里的一行要求，模型忽略就断。已知宿主（实测 2026-11-18）
// 都支持 SessionStart，且启动时快照配置——装完要重启宿主才生效。
// SessionEnd 不保证实时生效（部分宿主启动时快照），但它只做取证，晚一场生效不影响正确性。
//
// 协议差异决定输出格式（见 boot.mjs 注释）：
//   WorkBuddy / WorkBuddy AI（桌面）→ --format=json
//   Qoder / Qoder CN               → --format=json（settings.json 的 hooks，SessionStart 读 additionalContext）
//   Trae / Trae CN                 → --format=json（全局 hooks.json；六类事件里没有 SessionEnd）
//   CodeBuddy（CLI/IDE）           → --format=plain
//   SessionEnd 一律 capture --hook：输出不被依赖（宿主多不展示），证据落 local/pending，下一次开场点名。
//   Trae 没有 SessionEnd 事件，只装 SessionStart——不拿 Stop 当替身（每次回合结束都跑会刷出噪声证据）。
//
// 幂等靠「命令特征」判定，不引入自定义字段：settings.json 的 schema 归宿主所有，
// 多写一个键可能被校验丢弃，反而不幂等。特征限定到「生成形态」（以 --format=json|plain 结尾）：
// 用户若在同一 hook 里加了 --cwd 等参数，视为自定义，安装/卸载都不动它，避免静默抹掉参数。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { GLOBAL_HOME, SKILL_DIR, TOOLS_HOME, assertEditorWriteSafe, envError, exists, info, miaoshouProfiles, ok, readForRewrite, readText, userError, warn, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { applyHostChanges, pathIdentity } from './host-write.mjs';

// dir 相对 TOOLS_HOME（与 EDITOR_REGISTRY 同规则，自测可用 KOM_TOOLS_HOME 隔离）
export const HOOK_TARGETS = [
  { id: 'workbuddy', name: 'WorkBuddy', dir: '.workbuddy', format: 'json' },
  { id: 'workbuddy-ai', name: 'WorkBuddy AI', dir: '.workbuddy-ai', format: 'json' },
  { id: 'codebuddy', name: 'CodeBuddy', dir: '.codebuddy', format: 'plain' },
  { id: 'qoder', name: 'Qoder', dir: '.qoder', format: 'json' },
  { id: 'qoder-cn', name: 'Qoder CN', dir: '.qoder-cn', format: 'json' },
  // hooksFile：Trae 的全局配置是独立的 hooks.json（不是 settings.json），顶层带 version；
  // sessionEnd:false：官方六类事件（SessionStart/UserPromptSubmit/PreToolUse/PostToolUse/Stop/Notification）没有 SessionEnd。
  // ps：Trae 在 Windows 下用 PowerShell 执行 hook；命令以引号路径开头必须加调用符 &（实测 2026-11-18）。
  { id: 'trae', name: 'Trae', dir: '.trae', format: 'json', hooksFile: 'hooks.json', sessionEnd: false, ps: true, version: true },
  { id: 'trae-cn', name: 'Trae CN', dir: '.trae-cn', format: 'json', hooksFile: 'hooks.json', sessionEnd: false, ps: true, version: true },
  // Kimi Code 的 hook 写在 config.toml 的 [[hooks]] 数组里（TOML，不是 JSON）：走块级文本增删分支。
  // 它同时支持 SessionStart（matcher=startup|resume）与 SessionEnd（matcher=exit|archive），
  // 且 stdout 会追加进开场上下文——与 kom boot --format=json 同构，所以 format 仍是 json。
  { id: 'kimi-code', name: 'Kimi Code', dir: '.kimi-code', format: 'json', hooksFile: 'config.toml', toml: true },
  { id: 'miaoshou', name: '美团妙手', dir: '.catpaw', format: 'json', miaoshou: true },
  // DSH 通过 Claude Code 桥接插件读 profile 级 kom-hooks.json；只支持 SessionStart，跑只读 boot。
  { id: 'dsh', name: 'DSH', dir: '.dsh', format: 'json', hooksFile: 'kom-hooks.json', sessionEnd: false, ps: true, readOnly: true, dsh: true },
];

const DSH_HOOK_PLUGIN = '@deepseek-ai/dsh-hooks-claude-code';

const KOM_CMD_RE = /kom\.mjs['"]?\s+boot\b[^\n]*--format=(?:json|plain)\s*$/;
// 散场取证：SessionEnd 调 capture --hook（读 stdin 的 cwd，记「这一场没写日志」）。
// SessionEnd 不能阻塞也不能唤醒模型，所以输出一概不依赖宿主展示——证据落 pending，下一次开场点名。
const CAPTURE_CMD_RE = /kom\.mjs['"]?\s+capture\b[^\n]*--hook\s*$/;

// 存在性必须 realpath：accessSync 对悬空 junction 返回成功（0.0.39 的同款坑）。
function pathUsable(p) {
  try { fs.lstatSync(p); } catch { return false; }
  try { fs.realpathSync(p); return true; } catch { return false; }
}

function quoteHookArg(value, t) {
  const text = String(value);
  if (t.ps) return `'${text.replace(/'/g, "''")}'`;
  if (process.platform === 'win32') return `"${text.replace(/"/g, '\\"')}"`;
  return `'${text.replace(/'/g, "'\"'\"'")}'`;
}

function bootCommand(t) {
  const script = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  // 引号必须成对：两个路径都可能含空格；PowerShell 用单引号，避免 $ / 反引号展开。
  const prefix = t.ps ? '& ' : '';
  const readOnly = t.readOnly ? (process.platform === 'win32' ? "$env:KOM_READ_ONLY='1'; " : 'KOM_READ_ONLY=1 ') : '';
  return `${readOnly}${prefix}${quoteHookArg(process.execPath, t)} ${quoteHookArg(script, t)} boot --entry=${t.id} --format=${t.format}`;
}

// 入口名进命令：散场证据要能回答「哪个编辑器那一场」（--entry 放在 --hook 前，
// 保持既有「命令形态以 --hook 结尾」的幂等特征）。
function captureCommand(t) {
  return `${quoteHookArg(process.execPath, t)} ${quoteHookArg(path.join(SKILL_DIR, 'scripts', 'kom.mjs'), t)} capture --entry=${t.id} --hook`;
}

function findKomHook(entry, re) {
  if (!entry) return null;
  // TOML 块先被归一成 { event, matcher, command } 再喂进来；JSON 条目仍是 { type, hooks: [...] }
  if (typeof entry.command === 'string') return re.test(entry.command) ? entry : null;
  const hooks = Array.isArray(entry.hooks) ? entry.hooks : [];
  return hooks.find(h => h && h.type === 'command' && re.test(String(h.command || ''))) || null;
}

function isKomEntry(entry) {
  return !!findKomHook(entry, KOM_CMD_RE);
}

function isCaptureEntry(entry) {
  return !!findKomHook(entry, CAPTURE_CMD_RE);
}

function detectIndent(raw) {
  const m = raw.match(/\n([ \t]+)"/);
  return m ? m[1] : '  ';
}

// 「检测到宿主」只要求配置目录在，不要求 settings.json 已存在——首次安装恰恰发生在还没有配置时。
export function presentTargets() {
  return HOOK_TARGETS.filter(t => t.miaoshou
    ? exists(path.join(TOOLS_HOME, t.dir)) || miaoshouProfiles(TOOLS_HOME).length > 0
    : exists(path.join(TOOLS_HOME, t.dir)));
}

// init 结尾的提议：装与不装都要给出代价与出口。
// 不直接装：写别人的编辑器配置是跨工具副作用，得用户点头（init.mjs 只负责把话说到）。
export function suggestHookInstall() {
  const present = presentTargets();
  if (!present.length) {
    info('未检测到已知编辑器配置目录（.workbuddy / .workbuddy-ai / .codebuddy / .qoder / .qoder-cn / .trae / .trae-cn / .kimi-code / .catpaw / .dsh）：先确认宿主，再 kom hook install --target=<id>');
    return;
  }
  info(`下一步（可选）：装一次 SessionStart + SessionEnd 钩子，开场读记忆、散场落取证都由宿主保证（检测到 ${present.map(t => t.name).join('、')}）`);
  info('  kom hook install            # 装完需重启编辑器（配置在启动时快照）');
  info('  不想装就忽略本提示；kom init --no-hook 可静默');
}

function dshProfileDir() {
  const root = path.join(TOOLS_HOME, '.dsh', 'profiles');
  const explicit = String(process.env.KOM_DSH_PROFILE || '').trim();
  return path.join(root, explicit || 'desktop');
}

function yamlScalar(raw) {
  return String(raw || '').trim().replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
}

function dshMountConfig(raw) {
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
  const matches = mounts.filter(mount => mount.name === DSH_HOOK_PLUGIN);
  if (!matches.length) return { mounted: false, configPath: '' };
  const enabled = matches.filter(mount => !mount.disabled);
  if (!enabled.length) return { mounted: true, disabled: true, configPath: '' };
  if (new Set(enabled.map(mount => mount.configPath)).size > 1) {
    return { mounted: true, ambiguous: true, configPath: '' };
  }
  return { mounted: true, disabled: false, configPath: enabled[0].configPath };
}

function dshPluginState() {
  const profile = dshProfileDir();
  const packagePath = path.join(profile, 'package.json');
  const rawPackage = readForRewrite(packagePath);
  let pkg = {};
  if (rawPackage !== null) {
    try { pkg = JSON.parse(rawPackage); }
    catch (e) { throw envError(`${packagePath} 不是合法 JSON（${e.message}）：先修好再安装 DSH 钩子`); }
  }
  const declared = !!(pkg.dependencies?.[DSH_HOOK_PLUGIN] || pkg.devDependencies?.[DSH_HOOK_PLUGIN]);
  const physical = exists(path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code', 'package.json'));
  if (!declared || !physical) {
    return { state: 'missing', profile, problem: `请先安装 ${DSH_HOOK_PLUGIN} 插件，再为 DSH 安装会话钩子` };
  }
  const mount = dshMountConfig(readForRewrite(path.join(profile, 'cordis.patch.yml')));
  if (mount.disabled) {
    return { state: 'unmounted', profile, problem: `${DSH_HOOK_PLUGIN} 已挂载但已禁用；请先在 DSH 中启用插件，再安装会话钩子` };
  }
  if (mount.ambiguous) {
    return { state: 'unmounted', profile, problem: `${DSH_HOOK_PLUGIN} 有多个启用项且 configPath 不一致；请先整理 DSH 挂载配置` };
  }
  if (!mount.mounted || !mount.configPath) {
    return { state: 'unmounted', profile, problem: `${DSH_HOOK_PLUGIN} 已安装但未挂载或未配置 configPath；请先在 DSH 中挂载插件，再安装会话钩子` };
  }
  if (!path.isAbsolute(mount.configPath)) {
    return { state: 'unmounted', profile, problem: `${DSH_HOOK_PLUGIN} 的 configPath 必须是绝对路径；请先在 DSH 中修正，再安装会话钩子` };
  }
  return { state: 'ready', profile, configPath: path.normalize(mount.configPath), problem: '' };
}

const MIAOSHOU_EXTENSION_ID = 'kom.keep-one-memory';

function miaoshouExtensionRoots() {
  return miaoshouProfiles(TOOLS_HOME).map(profile => path.join(profile, 'app-extensions'));
}

function komVersion() {
  try { return JSON.parse(readText(path.join(SKILL_DIR, 'package.json'))).version; }
  catch { throw envError('package.json 不可读，无法生成妙手扩展'); }
}

function renderMiaoshouPackage() {
  const version = komVersion();
  const script = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  const fallback = `请在处理用户请求前运行 node ${JSON.stringify(process.execPath)} ${JSON.stringify(script)} recall；任务完成或会话收尾时运行同脚本 log 写入摘要与下一步。`;
  const manifest = readText(path.join(SKILL_DIR, 'templates', 'miaoshou-extension', 'extension.json'));
  const code = readText(path.join(SKILL_DIR, 'templates', 'miaoshou-extension', 'extension.js'));
  if (manifest == null || code == null) throw envError('妙手扩展模板缺失');
  return {
    version,
    manifest: manifest.replaceAll('__KOM_VERSION__', version),
    code: code
      .replaceAll('__KOM_NODE__', JSON.stringify(process.execPath))
      .replaceAll('__KOM_SCRIPT__', JSON.stringify(script))
      .replaceAll('__KOM_FALLBACK__', JSON.stringify(fallback)),
  };
}

function miaoshouDigest(files) {
  const hash = createHash('sha256');
  for (const rel of Object.keys(files).sort((a, b) => a.localeCompare(b))) {
    const data = Buffer.from(files[rel], 'utf8');
    hash.update(JSON.stringify([rel.replace(/\\/g, '/'), data.length, false]));
    hash.update('\0');
    hash.update(data);
    hash.update('\0');
  }
  return hash.digest('hex');
}

function readMiaoshouJson(file, fallback, label) {
  const raw = readForRewrite(file);
  if (raw == null) return { raw: null, value: fallback };
  let value;
  try { value = JSON.parse(raw); }
  catch (e) { throw userError(`${label} 不是合法 JSON：${file}（${e.message}）`); }
  return { raw, value };
}

function miaoshouRegistry(root) {
  const loaded = readMiaoshouJson(path.join(root, 'installed', 'extensions.json'), [], '妙手扩展登记册');
  if (!Array.isArray(loaded.value)) throw userError(`妙手扩展登记册必须是数组：${path.join(root, 'installed', 'extensions.json')}`);
  return loaded;
}

function miaoshouState(root) {
  const loaded = readMiaoshouJson(path.join(root, 'state.json'), { version: 1, enabled: {} }, '妙手扩展状态');
  if (!loaded.value || typeof loaded.value !== 'object' || Array.isArray(loaded.value)
    || !loaded.value.enabled || typeof loaded.value.enabled !== 'object' || Array.isArray(loaded.value.enabled)) {
    throw userError(`妙手扩展状态缺少 enabled 对象：${path.join(root, 'state.json')}`);
  }
  return loaded;
}

function miaoshouRows(registry) {
  const rows = registry.value.filter(row => row?.identifier?.id === MIAOSHOU_EXTENSION_ID);
  if (rows.length > 1) throw userError(`妙手扩展登记册存在重复 ID：${MIAOSHOU_EXTENSION_ID}`);
  return rows;
}

function miaoshouMetadataMatches(row, version, digest) {
  return row?.version === version
    && row.metadata?.source === 'local'
    && row.metadata?.snapshotFormat === 'sha256-tree-v1'
    && row.metadata?.artifactDigest === digest
    && row.metadata?.targetPlatform === `${process.platform}-${process.arch}`
    && row.metadata?.installationRevision === createHash('sha256').update(`${MIAOSHOU_EXTENSION_ID}:${version}:${digest}`).digest('hex');
}

function safeMiaoshouRelative(row) {
  return typeof row?.relativeLocation === 'string'
    && path.basename(row.relativeLocation) === row.relativeLocation
    && row.relativeLocation.startsWith(`${MIAOSHOU_EXTENSION_ID}-`);
}

function hookFileChange(target, before, after) {
  return { type: after === null ? 'file-delete' : 'file-write', target, before, after };
}

function jsonText(value, raw) {
  const indent = raw?.match(/^[\t ]+(?=")/m)?.[0] || '  ';
  const eol = raw?.includes('\r\n') ? '\r\n' : '\n';
  return `${JSON.stringify(value, null, indent).replace(/\n/g, eol)}${eol}`;
}

function filesUnder(dir) {
  let stat = null;
  try { stat = fs.lstatSync(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  if (stat.isSymbolicLink()) throw userError(`妙手扩展包禁止符号链接：${dir}`);
  if (!stat.isDirectory()) throw userError(`妙手扩展包路径不是目录：${dir}`);
  const out = [];
  const walk = current => {
    for (const row of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, row.name);
      if (row.isSymbolicLink()) throw userError(`妙手扩展包禁止符号链接：${file}`);
      if (row.isDirectory()) walk(file);
      else if (row.isFile()) out.push(file);
    }
  };
  walk(dir);
  return out.sort();
}

function planMiaoshouInstall() {
  const roots = miaoshouExtensionRoots();
  if (!roots.length) {
    return { file: path.join(TOOLS_HOME, '.meituan-catpaw'), before: null, after: null, changed: false, changes: [], blocked: '未发现妙手账号目录，先启动妙手并登录一个账号' };
  }
  const pkg = renderMiaoshouPackage();
  const files = { 'extension.json': pkg.manifest, 'extension.js': pkg.code };
  const digest = miaoshouDigest(files);
  const relative = `${MIAOSHOU_EXTENSION_ID}-${pkg.version}-local-${digest}`;
  const changes = [];
  let primary = null;
  let removed = 0;
  for (const root of roots) {
    const registry = miaoshouRegistry(root);
    const state = miaoshouState(root);
    const rowsForId = miaoshouRows(registry);
    const old = rowsForId[0] || null;
    if (old && old.metadata?.source !== 'local') throw userError(`扩展 ID 已被非本地来源占用：${MIAOSHOU_EXTENSION_ID}`);
    const installed = path.join(root, 'installed');
    const packageDir = path.join(installed, relative);
    if (old?.relativeLocation && old.relativeLocation !== relative) {
      if (!safeMiaoshouRelative(old)) throw userError(`妙手扩展旧包路径不安全：${old.relativeLocation}`);
      const oldDir = path.join(installed, old.relativeLocation);
      for (const file of filesUnder(oldDir)) changes.push(hookFileChange(file, readForRewrite(file), null));
      changes.push({ type: 'dir-delete', target: oldDir, before: '旧扩展包', after: '缺失', beforeStat: pathIdentity(oldDir) });
      removed++;
    }
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(packageDir, name);
      const before = readForRewrite(file);
      if (before !== content) changes.push(hookFileChange(file, before, content));
    }
    let rows = registry.value;
    if (!old || old.relativeLocation !== relative || !miaoshouMetadataMatches(old, pkg.version, digest)) {
      const installedTimestamp = old?.metadata?.installedTimestamp
        ?? Math.floor(fs.statSync(path.join(SKILL_DIR, 'package.json')).mtimeMs);
      const row = {
        identifier: { id: MIAOSHOU_EXTENSION_ID },
        version: pkg.version,
        relativeLocation: relative,
        metadata: {
          source: 'local',
          snapshotFormat: 'sha256-tree-v1',
          installationRevision: createHash('sha256').update(`${MIAOSHOU_EXTENSION_ID}:${pkg.version}:${digest}`).digest('hex'),
          artifactDigest: digest,
          installedTimestamp,
          targetPlatform: `${process.platform}-${process.arch}`,
        },
      };
      rows = old ? registry.value.map(item => item === old ? row : item) : [...registry.value, row];
      const after = jsonText(rows, registry.raw);
      const file = path.join(installed, 'extensions.json');
      if (registry.raw !== after) changes.push(hookFileChange(file, registry.raw, after));
      primary ||= { file, before: registry.raw, after };
    }
    if (state.value.enabled[MIAOSHOU_EXTENSION_ID] !== true) {
      const afterValue = { ...state.value, ...(state.value.version == null ? { version: 1 } : {}), enabled: { ...state.value.enabled, [MIAOSHOU_EXTENSION_ID]: true } };
      const after = jsonText(afterValue, state.raw);
      const file = path.join(root, 'state.json');
      changes.push(hookFileChange(file, state.raw, after));
      primary ||= { file, before: state.raw, after };
    }
  }
  return { ...(primary || { file: path.join(roots[0], 'state.json'), before: null, after: null }), changed: changes.length > 0, changes, removed, blocked: '' };
}

function planMiaoshouUninstall() {
  const roots = miaoshouExtensionRoots();
  const changes = [];
  let primary = null;
  let removed = 0;
  for (const root of roots) {
    const registry = miaoshouRegistry(root);
    const state = miaoshouState(root);
    const row = miaoshouRows(registry)[0] || null;
    if (row?.metadata?.source === 'local') {
      if (!safeMiaoshouRelative(row)) throw userError(`妙手扩展包路径不安全：${row.relativeLocation}`);
      const packageDir = path.join(root, 'installed', row.relativeLocation);
      for (const file of filesUnder(packageDir)) changes.push(hookFileChange(file, readForRewrite(file), null));
      changes.push({ type: 'dir-delete', target: packageDir, before: '本地扩展包', after: '缺失', beforeStat: pathIdentity(packageDir) });
      const rows = registry.value.filter(item => item !== row);
      const file = path.join(root, 'installed', 'extensions.json');
      const after = jsonText(rows, registry.raw);
      if (registry.raw !== after) {
        changes.push(hookFileChange(file, registry.raw, after));
        primary ||= { file, before: registry.raw, after };
      }
      if (Object.prototype.hasOwnProperty.call(state.value.enabled, MIAOSHOU_EXTENSION_ID)) {
        const enabled = { ...state.value.enabled };
        delete enabled[MIAOSHOU_EXTENSION_ID];
        const afterValue = { ...state.value, ...(state.value.version == null ? { version: 1 } : {}), enabled };
        const file = path.join(root, 'state.json');
        const after = jsonText(afterValue, state.raw);
        changes.push(hookFileChange(file, state.raw, after));
        primary ||= { file, before: state.raw, after };
      }
      removed++;
    }
  }
  return { ...(primary || { file: path.join(TOOLS_HOME, '.meituan-catpaw'), before: null, after: null }), changed: changes.length > 0, changes, removed, blocked: '' };
}

function applyMiaoshouChanges(changes) {
  const roots = miaoshouExtensionRoots();
  for (const change of changes) {
    const target = path.resolve(change.target);
    if (!roots.some(root => target === path.resolve(root) || target.startsWith(`${path.resolve(root)}${path.sep}`))) {
      throw userError(`妙手扩展变更越出账号目录：${change.target}`);
    }
  }
  const lock = lockForCommand(GLOBAL_HOME, 'hook miaoshou');
  try {
    applyHostChanges(changes, { plans: ['miaoshou'], label: 'hook-miaoshou' });
  } finally {
    lock.release();
  }
}

function inspectMiaoshouHook(installed) {
  const roots = miaoshouExtensionRoots();
  const pathLabel = roots[0] || path.join(TOOLS_HOME, '.meituan-catpaw');
  if (!installed) return { applicable: true, tone: '', label: '未安装', detail: '未检测到妙手配置目录', path: pathLabel, start: null, end: null };
  if (!roots.length) {
    return { applicable: true, tone: 'warn', label: '待检测账号', detail: '未发现妙手账号目录', path: pathLabel, start: { state: 'none' }, end: { state: 'none' }, schema: 'App Extension' };
  }
  const pkg = renderMiaoshouPackage();
  const files = { 'extension.json': pkg.manifest, 'extension.js': pkg.code };
  const relative = `${MIAOSHOU_EXTENSION_ID}-${pkg.version}-local-${miaoshouDigest(files)}`;
  const states = [];
  for (const root of roots) {
    try {
      const registry = miaoshouRegistry(root);
      const state = miaoshouState(root);
      const row = miaoshouRows(registry)[0] || null;
      const safePath = safeMiaoshouRelative(row);
      const packageDir = safePath ? path.join(root, 'installed', row.relativeLocation) : '';
      const ok = !!row && miaoshouMetadataMatches(row, pkg.version, miaoshouDigest(files))
        && safePath && row.relativeLocation === relative
        && readForRewrite(path.join(packageDir, 'extension.json')) === pkg.manifest
        && readForRewrite(path.join(packageDir, 'extension.js')) === pkg.code
        && state.value.enabled[MIAOSHOU_EXTENSION_ID] === true;
      states.push({ ok, row, root });
    } catch (e) {
      states.push({ ok: false, error: e.message, root });
    }
  }
  const okCount = states.filter(state => state.ok).length;
  const tone = okCount === states.length ? 'ok' : (okCount === 0 && states.every(state => !state.row) ? 'warn' : 'bad');
  const label = tone === 'ok' ? '已装' : (okCount === 0 && states.every(state => !state.row) ? '待安装' : '待修复');
  const detail = tone === 'ok' ? `${states.length} 个账号扩展已启用（无 cwd 时注入 recall/log 指令）`
    : states.find(state => state.error)?.error || `${okCount}/${states.length} 个账号与当前技能版本一致`;
  return {
    applicable: true, tone, label, detail, path: pathLabel,
    start: { state: tone === 'ok' ? 'ok' : (states.some(state => state.row) ? 'stale' : 'none') },
    end: { state: tone === 'ok' ? 'na' : (states.some(state => state.row) ? 'stale' : 'none') },
    schema: 'App Extension',
  };
}

function hookInstallProblem(t) {
  if (t?.miaoshou) return miaoshouExtensionRoots().length ? '' : '未发现妙手账号目录，先启动妙手并登录一个账号';
  return t?.dsh ? dshPluginState().problem : '';
}

export function hookConfigPath(t) {
  if (!t) return '无';
  if (t.miaoshou) return miaoshouExtensionRoots()[0] || path.join(TOOLS_HOME, '.meituan-catpaw');
  if (!t.dsh) return path.join(TOOLS_HOME, t.dir, t.hooksFile || 'settings.json');
  try {
    const plugin = dshPluginState();
    return plugin.configPath || path.join(plugin.profile, t.hooksFile || 'kom-hooks.json');
  } catch {
    return path.join(dshProfileDir(), t.hooksFile || 'kom-hooks.json');
  }
}

function settingsPath(t) {
  return hookConfigPath(t);
}

// ---------- TOML 宿主（Kimi Code）：整块增删，不做通用 TOML 解析 ----------
// 为什么不引 TOML 库：只为一个宿主的 hooks 数组引入解析器，会把零依赖与 8KB 体积一起打破；
// 而 hooks 是「块」级结构，按 [[hooks]] 切块做文本增删，既不碰用户其他配置，也不需要理解整个
// TOML。代价是只认规则化的块（见 tomlHookBlocks），非规则的块一律不认——install 会追加自己的
// 块，uninstall 也不会误删它，最坏情况是留下一条 user 手写的重复块，不会把配置写坏。
const TOML_BLOCK_HEAD = /^\s*\[\[hooks\]\]\s*$/;

// 按 [[hooks]] 切块，返回 [起始行, 结束行(不含)] 区间；块结束于下一个 [[ / [ 表头或文件尾
function tomlBlockRanges(lines) {
  const ranges = [];
  for (let i = 0; i < lines.length; i++) {
    if (!TOML_BLOCK_HEAD.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length) {
      const s = lines[j].trim();
      if (s.startsWith('[')) break;
      j++;
    }
    ranges.push([i, j]);
  }
  return ranges;
}

// 块内取一个简单键值：只认单行字符串，但要先「反转义」再说——TOML 里 Windows 路径写成
// "C:\\a\\kom.mjs"，不解出来就带着双反斜杠，匹配不到按单反斜杠写的命令特征。
function tomlField(blockLines, key) {
  const re = new RegExp(`^\\s*${key}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)')`);
  for (const l of blockLines) {
    const m = l.match(re);
    if (m) {
      const v = m[1] !== undefined ? m[1] : m[2];
      return v.replace(/\\(["\\nrt])/g, (_, c) => ({ '"': '"', '\\': '\\', n: '\n', r: '\r', t: '\t' }[c]));
    }
  }
  return null;
}

// 块 → 可用的 hook 描述（与 JSON 宿主的 entry 同形，复用 installOne/statusOne 的判定）
function tomlHookBlocks(raw) {
  const lines = raw.split('\n');
  return tomlBlockRanges(lines).map(([a, b]) => {
    const body = lines.slice(a, b);
    const command = tomlField(body, 'command');
    return { start: a, end: b, event: tomlField(body, 'event'), command };
  });
}

function tomlQuote(v) {
  return `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// 一个要写的块：字段顺序固定（event → matcher → command → timeout），与官方示例一致
function tomlHookBlock(fields) {
  const out = ['[[hooks]]'];
  for (const k of ['event', 'matcher', 'command', 'timeout']) {
    if (fields[k] === undefined || fields[k] === null) continue;
    out.push(`${k} = ${typeof fields[k] === 'number' ? fields[k] : tomlQuote(fields[k])}`);
  }
  return out;
}

// 从块列表里摘掉 keep 返回 false 的块（连同块前紧邻的空行），返回改写后的全文与删除条数。
function tomlDropBlocks(raw, keep) {
  const lines = raw.split('\n');
  const blocks = tomlHookBlocks(raw);
  const drop = blocks.filter(b => !keep(b));
  if (!drop.length) return { text: raw, removed: 0 };
  // 用「标记后过滤」而不是游标切片：多个块被删时游标容易串位，逐行打标记最直白
  const kill = new Set();
  for (const b of drop) {
    for (let i = b.start; i < b.end; i++) kill.add(i);
    // 块前紧邻的空行一并删：否则删完会在原位留下双空行
    let k = b.start - 1;
    while (k >= 0 && lines[k].trim() === '') { kill.add(k); k--; }
  }
  const out = lines.filter((_, i) => !kill.has(i));
  // 只压我们自己删出来的多余空行，并重写恰好一个文件尾换行；
  // 没有删块时原样返回，绝不过滤/重排用户原有格式
  let text = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '');
  return { text: text ? text + '\n' : '', removed: drop.length };
}

function tomlAppendBlocks(text, blocks) {
  const add = blocks.map(b => b.join('\n')).join('\n\n');
  if (!text.trim()) return add + '\n';
  const sep = text.endsWith('\n') ? '' : '\n';
  return text + sep + '\n' + add + '\n';
}

function loadSettings(t) {
  const p = settingsPath(t);
  const raw = readForRewrite(p);
  if (raw === null) return { p, raw: null, ...(t.toml ? { text: '' } : { json: {} }) };
  if (!raw.trim()) throw envError(`${p} 是空文件：拒绝当作空配置覆盖（先修好或删掉再装）`);
  if (t.toml) return { p, raw, text: raw };
  let json;
  try { json = JSON.parse(raw); } catch (e) {
    throw envError(`${p} 不是合法 JSON（${e.message}）：先修好再装，避免把原有配置写坏`);
  }
  return { p, raw, json };
}

function settingsText(p, raw, json) {
  const indent = raw ? detectIndent(raw) : '  ';
  const tail = !raw || raw.endsWith('\n') ? '\n' : '';
  return JSON.stringify(json, null, indent) + tail;
}

function saveSettings(p, raw, json) {
  writeText(p, settingsText(p, raw, json));
}

// 命令里写的是绝对路径（node 与技能本体）。本体一迁移、node 一升级，hook 就静默失效——
// 这和悬空 junction 是同一类故障，必须当场点名，而不是等「怎么没注入」再查。
function inspectEntry(entry, cmdRe = KOM_CMD_RE) {
  const cmd = entry && typeof entry.command === 'string'
    ? (cmdRe.test(entry.command) ? { command: entry.command } : null)
    : findKomHook(entry, cmdRe);
  if (!cmd) return { state: 'none' };
  const quoted = [];
  const quotedRe = /"([^"]+)"|'([^']+)'/g;
  let m;
  while ((m = quotedRe.exec(cmd.command))) quoted.push(m[1] ?? m[2]);
  // 只把脚本/可执行类引号项当路径：--note "稍后补" 这类参数不该被判死链
  const paths = quoted.filter(p => /\.(?:exe|cmd|mjs|js)$/i.test(p));
  if (!paths.length) return { state: 'unparsed', command: cmd.command };
  const missing = paths.filter(p => !pathUsable(p));
  if (missing.length) return { state: 'stale', command: cmd.command, missing };
  return { state: 'ok', command: cmd.command };
}

function pickTargets(args = {}) {
  const want = String(args.options?.target || '').trim();
  if (!want) return HOOK_TARGETS;
  const hit = HOOK_TARGETS.filter(t => t.id === want);
  if (!hit.length) {
    throw userError(`未知目标 ${want}；可选：${HOOK_TARGETS.map(t => t.id).join(' / ')}`);
  }
  return hit;
}

// TOML 宿主的块判定与写盘：块级描述 { event, matcher, command } 直接喂给同一条命令正则，
// 幂等特征与 JSON 宿主保持一致（不另外发明一套「这是不是 kom 装的」判据）。
function tomlIsKomBlock(b) {
  return (b.event === 'SessionStart' && !!b.command && KOM_CMD_RE.test(b.command))
    || (b.event === 'SessionEnd' && !!b.command && CAPTURE_CMD_RE.test(b.command));
}

function tomlInstallText(t, text) {
  const dropped = tomlDropBlocks(text, b => !tomlIsKomBlock(b));
  const blocks = [tomlHookBlock({ event: 'SessionStart', matcher: 'startup', command: bootCommand(t), timeout: 15 })];
  if (t.sessionEnd !== false) {
    blocks.push(tomlHookBlock({ event: 'SessionEnd', command: captureCommand(t), timeout: 15 }));
  }
  return { text: tomlAppendBlocks(dropped.text, blocks), removed: dropped.removed };
}

function installToml(t, text) {
  const next = tomlInstallText(t, text);
  writeText(settingsPath(t), next.text);
  return next;
}

function tomlUninstallText(t, text) {
  const dropped = tomlDropBlocks(text, b => !tomlIsKomBlock(b));
  return { text: dropped.removed ? dropped.text : text, removed: dropped.removed };
}

function uninstallToml(t, text) {
  const next = tomlUninstallText(t, text);
  if (next.removed) writeText(settingsPath(t), next.text);
  return next.removed;
}

// 装完的提醒：TOML 宿主只有一处配置根，跟 JSON 宿主的分支条件不一样，单独说清楚
function noteToml(t) {
  info(`${t.name} 的 hook 写在 ${settingsPath(t)}，stdout 会追加进开场上下文（kom boot 输出即注入体）`);
  info('生效条件：Kimi Code 在启动时读 config.toml，装完需重启该客户端；字段只认 event/matcher/command/timeout，别手加');
}

function jsonInstallText(t, loaded) {
  const json = loaded.json;
  if (t.version && json.version == null) json.version = 1;
  const hooks = (json.hooks && typeof json.hooks === 'object') ? json.hooks : {};
  const list = Array.isArray(hooks.SessionStart) ? hooks.SessionStart : [];
  const kept = list.filter(e => !isKomEntry(e));
  const startHooks = [{ type: 'command', command: bootCommand(t), timeout: 15 }];
  kept.push(t.hooksFile ? { hooks: startHooks } : { matcher: 'startup', hooks: startHooks });
  const endList = Array.isArray(hooks.SessionEnd) ? hooks.SessionEnd : [];
  const endKept = endList.filter(e => !isCaptureEntry(e));
  if (t.sessionEnd !== false) {
    endKept.push({ hooks: [{ type: 'command', command: captureCommand(t), timeout: 15 }] });
  }
  const next = { ...hooks, SessionStart: kept };
  if (endKept.length || t.sessionEnd !== false) next.SessionEnd = endKept;
  else delete next.SessionEnd;
  json.hooks = next;
  return settingsText(loaded.p, loaded.raw, json);
}

export function planHookInstall(t) {
  if (t?.miaoshou) return planMiaoshouInstall();
  const loaded = loadSettings(t);
  const tomlNext = t.toml ? tomlInstallText(t, loaded.text || '') : null;
  const after = t.toml ? tomlNext.text : jsonInstallText(t, loaded);
  return {
    file: loaded.p,
    before: loaded.raw,
    after,
    changed: loaded.raw !== after,
    removed: tomlNext ? tomlNext.removed : 0,
    format: t.toml ? 'toml' : 'json',
    blocked: hookInstallProblem(t),
  };
}

export function planHookUninstall(t) {
  if (t?.miaoshou) return planMiaoshouUninstall();
  const loaded = loadSettings(t);
  if (t.toml) {
    if (loaded.raw === null) return { file: loaded.p, before: null, after: null, changed: false, removed: 0 };
    const next = tomlUninstallText(t, loaded.text || '');
    return { file: loaded.p, before: loaded.raw, after: next.text, changed: loaded.raw !== next.text, removed: next.removed };
  }
  const json = loaded.json;
  const hooks = json.hooks;
  const list = Array.isArray(hooks?.SessionStart) ? hooks.SessionStart : [];
  const kept = list.filter(e => !isKomEntry(e));
  const endList = Array.isArray(hooks?.SessionEnd) ? hooks.SessionEnd : [];
  const endKept = endList.filter(e => !isCaptureEntry(e));
  const removed = (list.length - kept.length) + (endList.length - endKept.length);
  if (!removed) return { file: loaded.p, before: loaded.raw, after: loaded.raw, changed: false, removed: 0 };
  if (kept.length) hooks.SessionStart = kept;
  else delete hooks.SessionStart;
  if (endKept.length) hooks.SessionEnd = endKept;
  else delete hooks.SessionEnd;
  if (hooks && !Object.keys(hooks).length && !t.hooksFile) delete json.hooks;
  const after = settingsText(loaded.p, loaded.raw, json);
  return { file: loaded.p, before: loaded.raw, after, changed: loaded.raw !== after, removed };
}

export function inspectHookTarget(t, installed = true) {
  const file = hookConfigPath(t);
  if (!t) return { applicable: false, tone: 'info', label: '不适用', detail: '该宿主没有已知钩子协议', path: '无', start: null, end: null };
  if (!installed) return { applicable: true, tone: '', label: '未安装', detail: '未检测到宿主配置目录', path: file, start: null, end: null };
  if (t.miaoshou) return inspectMiaoshouHook(true);
  if (t.dsh) {
    let plugin;
    try { plugin = dshPluginState(); }
    catch (e) {
      return {
        applicable: true, tone: 'bad', label: '插件状态不可读', detail: e.message,
        path: file, start: null, end: { state: 'na' }, schema: 'JSON',
      };
    }
    if (plugin.problem) {
      return {
        applicable: true,
        tone: 'bad',
        label: plugin.state === 'missing' ? '需安装插件' : '需挂载插件',
        detail: plugin.problem,
        path: file,
        start: null,
        end: { state: 'na' },
        schema: 'JSON',
        dsh: { state: plugin.state, profile: plugin.profile },
      };
    }
  }
  let loaded;
  try { loaded = loadSettings(t); }
  catch (e) { return { applicable: true, tone: 'bad', label: '配置不可读', detail: e.message, path: file, start: null, end: null }; }
  const startEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionStart')
    : (Array.isArray(loaded.json.hooks?.SessionStart) ? loaded.json.hooks.SessionStart : []).find(isKomEntry);
  const endEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionEnd')
    : (Array.isArray(loaded.json.hooks?.SessionEnd) ? loaded.json.hooks.SessionEnd : []).find(isCaptureEntry);
  const start = startEntry ? inspectEntry(startEntry) : { state: 'none' };
  const end = t.sessionEnd === false ? { state: 'na' } : (endEntry ? inspectEntry(endEntry, CAPTURE_CMD_RE) : { state: 'none' });
  const tone = start.state === 'ok' && (end.state === 'ok' || end.state === 'na') ? 'ok' : (start.state === 'none' && end.state === 'none' ? 'warn' : 'bad');
  const label = tone === 'ok' ? '已装' : (start.state === 'stale' || end.state === 'stale' ? '路径失效' : '待修复');
  return {
    applicable: true,
    tone,
    label,
    detail: t.sessionEnd === false ? '该宿主没有 SessionEnd 事件' : 'SessionStart / SessionEnd',
    path: file,
    start,
    end,
    schema: t.toml ? 'TOML' : 'JSON',
  };
}

function installOne(t) {
  const plan = planHookInstall(t);
  if (plan.blocked) throw userError(plan.blocked);
  if (t.miaoshou) {
    applyMiaoshouChanges(plan.changes);
    ok(`${t.name}：App Extension chat.hooks 已安装并启用（无 cwd 时注入 recall/log 指令）`);
    info('当前妙手事件不提供项目 cwd：自动 boot/capture 仅在宿主返回 cwd 时执行；否则由注入指令在项目内 recall/log');
    info('生效条件：重启妙手并新开会话；不要修改 Desktop 内部 catdesk-session-hooks.json');
    return;
  }
  if (plan.changed) {
    const lock = lockForCommand(GLOBAL_HOME, `hook install ${t.id}`);
    try {
      applyHostChanges([{ type: 'file-write', target: plan.file, before: plan.before, after: plan.after }],
        { plans: [t.id], label: 'hook' });
    } finally { lock.release(); }
  }
  if (!t.dsh) {
    const check = inspectHookTarget(t, true);
    if (check.start?.state !== 'ok') warn(`${t.name}：安装后回读校验未通过（${check.start?.state || 'unknown'}），请检查宿主命令解析`);
  }
  if (process.platform === 'win32' && !t.ps && /[%!]/.test(`${process.execPath} ${SKILL_DIR}`)) {
    warn(`${t.name}：Node 或技能路径含 cmd 元字符 % / !，已保留双引号但无法保证 cmd 不展开；请改用不含元字符的路径`);
  }
  const endText = t.sessionEnd === false ? '' : ' + SessionEnd（capture --hook）';
  const startDesc = t.hooksFile ? '无 matcher' : 'startup';
  ok(`${t.name}：已写入 SessionStart（${startDesc}，--format=${t.format}）${endText} → ${plan.file}`);
  if (t.toml) noteToml(t);
  if (t.id === 'dsh') {
    info(`DSH hook 写在 ${plan.file}，仅安装 SessionStart；命令以 KOM_READ_ONLY=1 运行 kom boot`);
    info('生效条件：桥接插件须已安装并在 cordis.patch.yml 挂载；配置在 DSH 启动时只读一次，需重启 DSH');
  }
  if (plan.removed) info(`同时替换了 ${plan.removed} 条自家旧块（重复安装不堆叠；换 node 路径会被刷新）`);
  if (t.sessionEnd === false) {
    info(`${t.name} 没有 SessionEnd 事件：散场取证装不了；收尾请手动 kom capture，下一场开场会点名未收尾`);
  }
  if (t.id === 'trae' || t.id === 'trae-cn') {
    info('Trae 侧要确认两处：设置 > Hooks 里「全局」Hook 已启用；运行方式若为「沙箱运行」，boot 读写 .keep-memory 会被拦，需切「本地自动运行」');
  }
  if (t.id === 'qoder-cn') {
    info('实测（2026-11-18）：Qoder CN 新开会话即生效，无需重启；若没注入再重启');
  } else {
    info('生效条件：多数宿主启动时快照 hooks，需重启该编辑器；新开会话不读新配置');
  }
}

function uninstallOne(t) {
  const plan = planHookUninstall(t);
  if (t.miaoshou) {
    applyMiaoshouChanges(plan.changes);
    if (plan.removed) ok(`${t.name}：已移除 ${plan.removed} 个账号的 kom App Extension`);
    else info(`${t.name}：没有 kom App Extension`);
    return;
  }
  if (plan.changed) {
    const lock = lockForCommand(GLOBAL_HOME, `hook uninstall ${t.id}`);
    try {
      applyHostChanges([{ type: 'file-write', target: plan.file, before: plan.before, after: plan.after }],
        { plans: [t.id], label: 'hook' });
    } finally { lock.release(); }
  }
  if (plan.removed) ok(`${t.name}：已移除 ${plan.removed} 条 kom hook（${plan.file} 里其余配置原样保留）`);
  else info(`${t.name}：没有 kom hook（未安装或已移除）`);
}

function statusOne(t) {
  if (t.miaoshou) {
    const state = inspectMiaoshouHook(true);
    if (state.tone === 'ok') ok(`${t.name}：App Extension 已装（${state.detail}）`);
    else warn(`${t.name}：${state.label}（${state.detail}）→ kom hook install --target=miaoshou`);
    return { bad: state.tone === 'bad' };
  }
  if (t.dsh) {
    const problem = hookInstallProblem(t);
    if (problem) {
      warn(`— ${t.name}：${problem}`);
      return { bad: true };
    }
  }
  const p = settingsPath(t);
  if (!exists(p)) {
    info(`— ${t.name}：未安装（无 ${p}）`);
    return { bad: false };
  }
  const loaded = loadSettings(t);
  const startEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionStart')
    : (Array.isArray(loaded.json.hooks?.SessionStart) ? loaded.json.hooks.SessionStart : []).find(isKomEntry);
  const endEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionEnd')
    : (Array.isArray(loaded.json.hooks?.SessionEnd) ? loaded.json.hooks.SessionEnd : []).find(isCaptureEntry);
  let bad = false;
  if (!startEntry) {
    info(`— ${t.name}：SessionStart 未装 → kom hook install --target=${t.id}`);
  } else {
    const r = inspectEntry(startEntry);
    if (r.state === 'unparsed') {
      info(`— ${t.name}：SessionStart 已装但命令里解析不出脚本路径（多为手工改写）→ 重跑 kom hook install --target=${t.id}`);
    } else if (r.state === 'stale') {
      console.log(`✗ ${t.name}：SessionStart 命令里的路径已失效（${r.missing.join('、')}）→ 重跑 kom hook install --target=${t.id}`);
      bad = true;
    } else {
      ok(`${t.name}：SessionStart 已装（startup，--format=${t.format}）`);
    }
  }
  if (t.sessionEnd === false) {
    info(`— ${t.name}：SessionEnd 不适用（无此事件，散场取证不可用）`);
  } else if (!endEntry) {
    info(`— ${t.name}：SessionEnd（散场取证）未装 → 重跑 kom hook install --target=${t.id}`);
  } else {
    const r = inspectEntry(endEntry, CAPTURE_CMD_RE);
    if (r.state === 'unparsed') {
      info(`— ${t.name}：SessionEnd 已装但命令里解析不出脚本路径 → 重跑 kom hook install --target=${t.id}`);
    } else if (r.state === 'stale') {
      console.log(`✗ ${t.name}：SessionEnd 命令里的路径已失效（${r.missing.join('、')}）→ 重跑 kom hook install --target=${t.id}`);
      bad = true;
    } else {
      ok(`${t.name}：SessionEnd 已装（capture --hook）`);
    }
  }
  return { bad };
}

export function cmdHook(args = {}) {
  const sub = args.positional[0] || '';
  const targets = pickTargets(args);
  // install/uninstall 只处理「配置目录已存在」的目标：没装这个编辑器就不该凭空造一个配置根
  const present = targets.filter(t => presentTargets().some(x => x.id === t.id));
  if (sub === 'install') {
    // B21：hook 写的是真实编辑器配置（settings.json / hooks.json / config.toml），护栏与 wire 同源
    assertEditorWriteSafe(args, 'hook install');
    const skipped = targets.filter(t => !present.includes(t));
    if (!present.length) {
      warn(`未发现任何目标编辑器的配置目录（TOOLS_HOME=${TOOLS_HOME}）：${targets.map(t => t.dir).join(' / ')}`);
      return;
    }
    const blocked = present.map(t => {
      let problem = '';
      try { problem = hookInstallProblem(t); } catch (e) { problem = e.message; }
      return problem ? { target: t, problem } : null;
    }).filter(Boolean);
    if (targets.length === 1 && (targets[0].id === 'dsh' || targets[0].id === 'miaoshou') && blocked.length) {
      throw userError(`钩子前置检查未通过：\n${blocked.map(x => x.problem).join('\n')}`);
    }
    for (const item of blocked) warn(`— ${item.target.name}：${item.problem}（跳过）`);
    const blockedIds = new Set(blocked.map(item => item.target.id));
    for (const t of present.filter(t => !blockedIds.has(t.id))) installOne(t);
    for (const t of skipped) info(`— ${t.name}：跳过（无 ${path.join(TOOLS_HOME, t.dir)}）`);
    return;
  }
  if (sub === 'uninstall') {
    // 卸载同样会改真实编辑器配置：护栏与 install 同口径（KOM_HOME 在临时目录而配置根真实时拒写）
    assertEditorWriteSafe(args, 'hook uninstall');
    for (const t of present) uninstallOne(t);
    for (const t of targets.filter(x => !present.includes(x))) info(`— ${t.name}：跳过（无 ${path.join(TOOLS_HOME, t.dir)}）`);
    return;
  }
  if (sub === 'status' || sub === '') {
    let bad = 0;
    const installed = new Set(presentTargets().map(x => x.id));
    for (const t of targets) {
      if (!installed.has(t.id)) { info(`— ${t.name}：未安装（无配置目录）`); continue; }
      if (statusOne(t).bad) bad++;
    }
    if (bad) process.exitCode = 1;
    return;
  }
  throw userError(`未知子命令 ${sub}；用法：kom hook install|status|uninstall [--target=id]`);
}
