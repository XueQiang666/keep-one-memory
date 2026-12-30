// hooks-pi.mjs — PI Agent / PI-Desktop 全局扩展安装器（自 hooks.mjs 拆出，与 hooks-miaoshou.mjs 同形）
//
// pi（CLI / pi-web / PI-Desktop 共用 ~/.pi/agent 内核）没有文件式 hook 配置，只有 extension
// 事件系统：写 ~/.pi/agent/extensions/keep-one-memory.js（官方自动发现路径，三端共用、支持 /reload）。
// 扩展把 session_start → kom boot、before_agent_start → 首次注入 kom-boot 消息、
// session_shutdown → kom capture --hook 映射到既有 hook 输入协议（stdin {cwd, session_id}）。
// 与 JSON/TOML 宿主唯一的交点是 HOOK_TARGETS 的 pi 标记；本模块自带模板渲染、plan 与 inspect。

import path from 'node:path';

import { SKILL_DIR, TOOLS_HOME, envError, readForRewrite, readText, realOrNull } from './base.mjs';

const PI_HOOK_MARK = 'kom-hook:pi';
const PI_EXTENSION_TEMPLATE = ['templates', 'pi-extension', 'keep-one-memory.js'];

// 写入位置固定：pi CLI / pi-web / PI-Desktop 共用 ~/.pi/agent 这个 agent 根。
// 检测目录另算（~/.pi 或 ~/.pi-desktop），只装桌面版的机器也能安装。
export function piHookFile() {
  return path.join(TOOLS_HOME, '.pi', 'agent', 'extensions', 'keep-one-memory.js');
}

export function piDetectDirs() {
  return [path.join(TOOLS_HOME, '.pi'), path.join(TOOLS_HOME, '.pi-desktop')];
}

export function renderPiExtension() {
  const template = readText(path.join(SKILL_DIR, ...PI_EXTENSION_TEMPLATE));
  if (template == null) throw envError('PI 扩展模板缺失：templates/pi-extension/keep-one-memory.js');
  const script = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  return template
    .replaceAll('__KOM_NODE__', JSON.stringify(process.execPath))
    .replaceAll('__KOM_SCRIPT__', JSON.stringify(script));
}

// 扩展文件里嵌入的 node 与 kom.mjs 绝对路径（与现有 hook 命令同口径：安装时固化，
// 本体迁移 / node 升级后路径失效会被 inspect 当场点名）。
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

function inspectPiExtension(before) {
  const embedded = embeddedPaths(before);
  if (!embedded) {
    return {
      state: 'unparsed',
      detail: '扩展文件解析不出嵌入的 node / kom.mjs 路径 → 重跑 kom hook install --target=pi',
    };
  }
  const paths = [embedded.node, embedded.script];
  const volatile = paths.filter(p => /[\\/]_npx[\\/]/i.test(p));
  if (volatile.length) {
    return {
      state: 'stale',
      detail: `扩展嵌入路径指向 npx 缓存（会被清理）：${volatile.join('、')} → 重跑 kom hook install --target=pi`,
      missing: volatile,
      volatile: true,
    };
  }
  const missing = paths.filter(p => realOrNull(p) === null);
  if (missing.length) {
    return {
      state: 'stale',
      detail: `扩展嵌入路径已失效：${missing.join('、')} → 重跑 kom hook install --target=pi`,
      missing,
    };
  }
  let current = null;
  try { current = renderPiExtension(); } catch { current = null; }
  if (current !== null && before !== current) {
    return {
      state: 'stale',
      detail: '扩展文件与当前技能版本不一致（node / 技能路径或模板已变）→ 重跑 kom hook install --target=pi',
    };
  }
  return { state: 'ok' };
}

export function planPiInstall() {
  const file = piHookFile();
  const before = readForRewrite(file);
  const after = renderPiExtension();
  if (before !== null && !before.includes(PI_HOOK_MARK)) {
    return {
      file, before, after: null, changed: false, removed: 0, format: 'extension',
      blocked: `目标文件已存在且不是 kom 生成的扩展：${file}（拒绝覆盖，请先移走或改名再装）`,
    };
  }
  const changed = before !== after;
  return {
    file,
    before,
    after,
    changed,
    removed: 0,
    format: 'extension',
    blocked: '',
    changes: changed ? [{ type: 'file-write', target: file, before, after }] : [],
  };
}

export function planPiUninstall() {
  const file = piHookFile();
  const before = readForRewrite(file);
  // 只删自家扩展：没有 kom 标记的同名文件（用户自己写的）不碰。
  if (before === null || !before.includes(PI_HOOK_MARK)) {
    return { file, before, after: null, changed: false, removed: 0, changes: [] };
  }
  return {
    file,
    before,
    after: null,
    changed: true,
    removed: 1,
    changes: [{ type: 'file-delete', target: file, before }],
  };
}

export function inspectPiHook(installed) {
  const file = piHookFile();
  if (!installed) {
    return {
      applicable: true, tone: '', label: '未安装', detail: '未检测到宿主配置目录',
      path: file, start: null, end: null,
    };
  }
  const before = readForRewrite(file);
  if (before === null) {
    return {
      applicable: true, tone: 'warn', label: '待安装', detail: '未写 ~/.pi/agent/extensions/keep-one-memory.js',
      path: file, start: { state: 'none' }, end: { state: 'none' }, schema: 'Extension',
    };
  }
  if (!before.includes(PI_HOOK_MARK)) {
    return {
      applicable: true, tone: 'bad', label: '待修复', detail: '目标文件不是 kom 生成的扩展（拒绝覆盖）',
      path: file, start: { state: 'stale' }, end: { state: 'stale' }, schema: 'Extension',
    };
  }
  const state = inspectPiExtension(before);
  if (state.state !== 'ok') {
    return {
      applicable: true, tone: 'bad', label: '待修复', detail: state.detail,
      path: file, start: { state: state.state, missing: state.missing, volatile: state.volatile },
      end: { state: state.state, missing: state.missing, volatile: state.volatile }, schema: 'Extension',
    };
  }
  return {
    applicable: true, tone: 'ok', label: '已装',
    detail: '全局扩展（session_start → boot；before_agent_start 注入；session_shutdown → capture）',
    path: file, start: { state: 'ok' }, end: { state: 'ok' }, schema: 'Extension',
  };
}
