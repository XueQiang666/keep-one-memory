// hooks-miaoshou.mjs — 美团妙手 App Extension 打包器（R7-04 自 hooks.mjs 拆出）
//
// 妙手不走 settings.json / hooks.json 协议，而是把 kom 作为 App Extension 装进每个账号目录：
// 渲染模板 → sha256 树摘要 → 写 installed/extensions.json 登记册 + state.json 启用位。
// 与 JSON/TOML 宿主唯一的交点是 HOOK_TARGETS 的 miaoshou 标记；本模块自成一体（自带锁与
// 事务写），hooks.mjs 只消费 roots / plan install / plan uninstall / apply / inspect 五个入口。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { GLOBAL_HOME, SKILL_DIR, TOOLS_HOME, cmpStr, envError, miaoshouProfiles, readForRewrite, readText, userError } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { applyHostChanges, pathIdentity } from './host-write.mjs';

const MIAOSHOU_EXTENSION_ID = 'kom.keep-one-memory';

export function miaoshouExtensionRoots() {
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
  for (const rel of Object.keys(files).sort((a, b) => cmpStr(a, b))) {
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

export function planMiaoshouInstall() {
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

export function planMiaoshouUninstall() {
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

export function applyMiaoshouChanges(changes) {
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

export function inspectMiaoshouHook(installed) {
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
