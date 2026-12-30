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
//   MiniMax Code                   → --format=json（全局 hooks.json；顶层 enabled=true，SessionStart/SessionEnd）
//   CodeBuddy（CLI/IDE）           → --format=plain
//   PI Agent / PI-Desktop         → 全局扩展 ~/.pi/agent/extensions/keep-one-memory.js（session_start → boot；
//                                    before_agent_start 首次注入 kom-boot 消息；session_shutdown → capture）
//   SessionEnd 一律 capture --hook：输出不被依赖（宿主多不展示），证据落 local/pending，下一次开场点名。
//   Trae 没有 SessionEnd 事件，只装 SessionStart——不拿 Stop 当替身（每次回合结束都跑会刷出噪声证据）。
//
// 幂等靠「命令特征」判定，不引入自定义字段：settings.json 的 schema 归宿主所有，
// 多写一个键可能被校验丢弃，反而不幂等。特征限定到「生成形态」（以 --format=json|plain 结尾）：
// 用户若在同一 hook 里加了 --cwd 等参数，视为自定义，安装/卸载都不动它，避免静默抹掉参数。
import path from 'node:path';

import { EDITOR_REGISTRY, GLOBAL_HOME, KOM_END, KOM_START, SKILL_DIR, TOOLS_HOME, assertEditorWriteSafe, envError, exists, info, invariantError, miaoshouProfiles, ok, readForRewrite, readText, realOrNull, userError, warn, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { applyHostChanges } from './host-write.mjs';
import { applyMiaoshouChanges, inspectMiaoshouHook, miaoshouExtensionRoots, planMiaoshouInstall, planMiaoshouUninstall } from './hooks-miaoshou.mjs';
import { inspectPiHook, piDetectDirs, piHookFile, planPiInstall, planPiUninstall } from './hooks-pi.mjs';
import { tomlAppendBlocks, tomlDropBlocks, tomlHookBlock, tomlHookBlocks } from './hooks-toml.mjs';
import { minimaxDataRoot, minimaxLegacyDataDir } from './editors.mjs';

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
  // MiniMax Code：用户 hooks 在 ~/.minimax/hooks.json，顶层 enabled:true 必填；event 组可带 matcher。
  // SessionStart 接 startup|resume；timeout 只能 1..10 秒，SessionEnd 事件总预算 3 秒。
  { id: 'minimax', name: 'MiniMax Code', dir: '.minimax', format: 'json', hooksFile: 'hooks.json', minimax: true, startMatcher: 'startup|resume', startTimeout: 10, endTimeout: 3 },
  // Codex CLI：用户级 hooks 在 ~/.codex/hooks.json（顶层 hooks）；宿主接受 Claude 风格的 matcher/hooks 结构，
  // 但处理器字段是 timeout（秒）且 schema 要求 async:false；SessionEnd 会被宿主夹到 3 秒。
  { id: 'codex', name: 'Codex CLI', dir: '.codex', format: 'json', hooksFile: 'hooks.json', codex: true, startMatcher: 'startup|resume', startTimeout: 10, endTimeout: 3 },
  // DSH 通过 Claude Code 桥接插件读 profile 级 kom-hooks.json；只支持 SessionStart，跑只读 boot。
  { id: 'dsh', name: 'DSH', dir: '.dsh', format: 'json', hooksFile: 'kom-hooks.json', sessionEnd: false, ps: true, readOnly: true, dsh: true },
  // PI Agent / PI-Desktop：没有文件式 hook 配置，只有 extension 事件系统；写全局扩展
  // ~/.pi/agent/extensions/keep-one-memory.js（CLI / pi-web / 桌面版共用 agent 根，自动发现）。
  // 检测目录认 ~/.pi 或 ~/.pi-desktop（只装桌面版也能装），写入位置固定 ~/.pi/agent。
  { id: 'pi', name: 'PI Agent / PI-Desktop', dir: '.pi', format: 'extension', pi: true },
];

// R7-16：HOOK_TARGETS 与 EDITOR_REGISTRY 的关联单点。hook 宿主在编辑器注册表行上声明
// `hook: '<id>'`，这里双向核验：每个 HOOK_TARGETS 必须有且只有一个编辑器条目声明它，
// 每个声明必须指向存在的目标。曾经漏改一张表只表现为 console 按目录匹配不上、hook 列
// 静默降级「不适用」——现在加载即报错（invariant：表是代码的一部分，错配就是违约）。
// 纯函数导出供自测注入错配表；模块加载期用真实表跑一遍。
export function editorHookLinkProblem(editorRegistry, hookTargets) {
  const byId = new Map();
  for (const e of editorRegistry) {
    if (e.hook === undefined) continue;
    if (byId.has(e.hook)) return `编辑器注册表存在重复 hook 关联：${e.hook}`;
    byId.set(e.hook, e);
  }
  for (const t of hookTargets) {
    if (!byId.has(t.id)) return `HOOK_TARGETS.${t.id} 没有编辑器注册表条目声明 hook 关联`;
  }
  for (const id of byId.keys()) {
    if (!hookTargets.some(t => t.id === id)) return `编辑器注册表 hook 关联指向未知目标：${id}`;
  }
  return '';
}

const EDITOR_HOOK_LINK_PROBLEM = editorHookLinkProblem(EDITOR_REGISTRY, HOOK_TARGETS);
if (EDITOR_HOOK_LINK_PROBLEM) throw invariantError(`宿主注册表错配：${EDITOR_HOOK_LINK_PROBLEM}`);

const DSH_HOOK_PLUGIN = '@deepseek-ai/dsh-hooks-claude-code';

// 命令形态只认安装器当前生成的精确参数集（CR-006）：
//   boot    [--entry=<已知宿主>] --format=json|plain
//   capture [--entry=<已知宿主>] --hook
// 可选 --entry 是为旧版（0.0.79 之前）装下的 hook 留迁移路径；用户在 boot 之后加 --cwd 等任何
// 参数都视为自定义命令，安装/卸载/status 一律不碰。宽正则 `[^\n]*--format` 会把自定义命令
// 当成 kom 的删掉，注释与行为曾经相反。
const HOOK_ENTRY_IDS = HOOK_TARGETS
  .map(t => String(t.id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');
const KOM_CMD_RE = new RegExp(
  `kom\\.mjs['"]?\\s+boot\\s+(?:--entry=(${HOOK_ENTRY_IDS})\\s+)?--format=(?:json|plain)\\s*$`,
);
// 散场取证：SessionEnd 调 capture --hook（读 stdin 的 cwd，记「这一场没写日志」）。
// SessionEnd 不能阻塞也不能唤醒模型，所以输出一概不依赖宿主展示——证据落 pending，下一次开场点名。
const CAPTURE_CMD_RE = new RegExp(
  `kom\\.mjs['"]?\\s+capture\\s+(?:--entry=(${HOOK_ENTRY_IDS})\\s+)?--hook\\s*$`,
);

// 存在性必须 realpath：accessSync 对悬空 junction 返回成功（0.0.39 的同款坑）。
// realOrNull 一次性覆盖「不存在」与「悬空」两种不可用（CR-019 单点）。
function pathUsable(p) {
  return realOrNull(p) !== null;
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

// MiniMax 的数据根可被桌面配置迁走，钩子配置必须跟着活跃数据根走而不是静态 ~/.minimax。
function hookRootDir(t) {
  if (t?.minimax) return minimaxDataRoot().dir;
  return path.join(TOOLS_HOME, t.dir);
}

export function minimaxRootNotice() {
  const { dir, source } = minimaxDataRoot();
  return `MiniMax Code 数据根：${dir}（来源：${source}）`;
}

function hooksHaveKom(file) {
  const raw = readText(file);
  if (!raw) return false;
  try {
    const json = JSON.parse(raw);
    const hooks = json?.hooks && typeof json.hooks === 'object' ? json.hooks : {};
    return ['SessionStart', 'SessionEnd'].some(event =>
      (Array.isArray(hooks[event]) ? hooks[event] : []).some(entry => isKomEntry(entry) || isCaptureEntry(entry)));
  } catch { return false; }
}

function pointerHasKom(file) {
  const raw = readText(file);
  return !!raw && raw.includes(KOM_START) && raw.includes(KOM_END);
}

// 旧数据根残留体检：数据根迁移后，旧 ~/.minimax 仍可能留着上次安装的 kom hooks / 指针块，
// 而活跃数据根没有。只报告不自动改（避免误删用户配置），由 hook status / doctor 引用。
export function minimaxRootResidues(toolsHome = TOOLS_HOME, env = process.env) {
  const activeDir = minimaxDataRoot(toolsHome, env).dir;
  const legacyDir = minimaxLegacyDataDir(toolsHome, env);
  if (!legacyDir) return [];
  const out = [];
  const legacyHooks = path.join(legacyDir, 'hooks.json');
  const activeHooks = path.join(activeDir, 'hooks.json');
  if (exists(legacyHooks) && hooksHaveKom(legacyHooks) && !hooksHaveKom(activeHooks)) {
    out.push({
      kind: 'hooks',
      legacyPath: legacyHooks,
      activePath: activeHooks,
      command: 'kom hook install --target=minimax',
      message: `MiniMax Code：检测到旧数据根残留 hooks（${legacyHooks} 有 kom 配置，活跃数据根 ${activeHooks} 未安装）→ 重新运行 kom hook install --target=minimax`,
    });
  }
  const legacyAgents = path.join(legacyDir, 'AGENTS.md');
  const activeAgents = path.join(activeDir, 'AGENTS.md');
  if (exists(legacyAgents) && pointerHasKom(legacyAgents) && !pointerHasKom(activeAgents)) {
    out.push({
      kind: 'pointer',
      legacyPath: legacyAgents,
      activePath: activeAgents,
      command: 'kom wire',
      message: `MiniMax Code：检测到旧数据根残留指令指针（${legacyAgents} 有 kom 指针块，活跃数据根 ${activeAgents} 未写入）→ 重新运行 kom wire`,
    });
  }
  return out;
}

// 「检测到宿主」只要求配置目录在，不要求 settings.json 已存在——首次安装恰恰发生在还没有配置时。
export function presentTargets() {
  return HOOK_TARGETS.filter(t => {
    if (t.miaoshou) return exists(path.join(TOOLS_HOME, t.dir)) || miaoshouProfiles(TOOLS_HOME).length > 0;
    if (t.pi) return piDetectDirs().some(dir => exists(dir));
    return exists(hookRootDir(t));
  });
}

// init 结尾的提议：装与不装都要给出代价与出口。
// 不直接装：写别人的编辑器配置是跨工具副作用，得用户点头（init.mjs 只负责把话说到）。
export function suggestHookInstall() {
  const present = presentTargets();
  if (!present.length) {
    info('未检测到已知编辑器配置目录（.workbuddy / .workbuddy-ai / .codebuddy / .qoder / .qoder-cn / .trae / .trae-cn / .kimi-code / .catpaw / .dsh / .minimax / .codex / .pi）：先确认宿主，再 kom hook install --target=<id>');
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

function dshAggregateMount(matches) {
  const enabled = matches.filter(mount => !mount.disabled);
  if (!enabled.length) return { mounted: true, disabled: true, configPath: '' };
  if (new Set(enabled.map(mount => mount.configPath)).size > 1) {
    return { mounted: true, ambiguous: true, configPath: '' };
  }
  return { mounted: true, disabled: false, configPath: enabled[0].configPath };
}

// DSH 安装器既可以把插件挂在 profile 的 cordis.patch.yml，也可以由 bundle 自带
// cordis.patch.yml；profile 层优先，未命中时按 profile bundles 声明顺序找 bundle 层。
function dshMountConfig(profile, pkg) {
  const profileMounts = dshMountEntries(readForRewrite(path.join(profile, 'cordis.patch.yml')))
    .filter(mount => mount.name === DSH_HOOK_PLUGIN);
  if (profileMounts.length) return dshAggregateMount(profileMounts);
  const bundles = Array.isArray(pkg?.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : [];
  const bundleMounts = [];
  for (const bundle of bundles) {
    if (typeof bundle !== 'string' || !bundle.trim()) continue;
    const patch = readForRewrite(path.join(profile, 'node_modules', ...bundle.split('/'), 'cordis.patch.yml'));
    if (patch === null) continue;
    bundleMounts.push(...dshMountEntries(patch).filter(mount => mount.name === DSH_HOOK_PLUGIN));
  }
  if (!bundleMounts.length) return { mounted: false, configPath: '' };
  return dshAggregateMount(bundleMounts);
}

function dshBundleDeclares(pkg, profile) {
  const bundles = Array.isArray(pkg?.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : [];
  for (const bundle of bundles) {
    if (typeof bundle !== 'string' || !bundle.trim()) continue;
    const raw = readForRewrite(path.join(profile, 'node_modules', ...bundle.split('/'), 'package.json'));
    if (raw === null) continue;
    try {
      const manifest = JSON.parse(raw);
      if (manifest.dependencies?.[DSH_HOOK_PLUGIN] || manifest.devDependencies?.[DSH_HOOK_PLUGIN]) return bundle;
    } catch { /* 坏 bundle 清单按未声明处理 */ }
  }
  return '';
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
  const direct = pkg.dependencies?.[DSH_HOOK_PLUGIN] || pkg.devDependencies?.[DSH_HOOK_PLUGIN];
  const bundle = direct ? '' : dshBundleDeclares(pkg, profile);
  const physical = exists(path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code', 'package.json'));
  if (!physical) {
    if (!direct && !bundle) return { state: 'missing', profile, problem: `请先安装 ${DSH_HOOK_PLUGIN} 插件，再为 DSH 安装会话钩子` };
    const where = direct ? 'profile 清单' : `bundle ${bundle}`;
    return { state: 'missing', profile, problem: `${DSH_HOOK_PLUGIN} 已在 ${where} 声明，但 node_modules 里找不到：请重装该插件` };
  }
  if (!direct && !bundle) {
    return { state: 'missing', profile, problem: `${DSH_HOOK_PLUGIN} 已存在于 node_modules，但未在 profile 或 bundle 依赖中声明：请在 DSH 中正式安装该插件` };
  }
  const mount = dshMountConfig(profile, pkg);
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
  // configPath 是实际写入落点：profile 内始终允许；profile 外只接受挂载配置显式声明、
  // 且仍在用户主目录内的绝对路径（不再强制搬进 profile）。
  const profileRoot = path.resolve(profile);
  const configAbs = path.resolve(mount.configPath);
  const inside = (root, target) => target === root || target.startsWith(`${root}${path.sep}`);
  if (!inside(profileRoot, configAbs) && !inside(path.resolve(TOOLS_HOME), configAbs)) {
    return { state: 'unmounted', profile, problem: `${DSH_HOOK_PLUGIN} 的 configPath 落在 DSH profile 目录之外（${mount.configPath}）：只允许 profile 内或用户主目录内的绝对路径，请先在 DSH 挂载配置中修正` };
  }
  return { state: 'ready', profile, configPath: path.normalize(mount.configPath), problem: '' };
}

function hookInstallProblem(t) {
  if (t?.miaoshou) return miaoshouExtensionRoots().length ? '' : '未发现妙手账号目录，先启动妙手并登录一个账号';
  return t?.dsh ? dshPluginState().problem : '';
}

export function hookConfigPath(t) {
  if (!t) return '无';
  if (t.miaoshou) return miaoshouExtensionRoots()[0] || path.join(TOOLS_HOME, '.meituan-catpaw');
  if (t.pi) return piHookFile();
  if (t.minimax) return path.join(hookRootDir(t), t.hooksFile || 'hooks.json');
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
  // 根节点必须是普通对象：数组 / null / 字符串等无法承载 hooks，写回时会被 JSON.stringify
  // 静默丢弃（数组的非索引属性）或抛英文 TypeError，必须在开工前按中文错误契约拒收。
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    const kind = json === null ? 'null' : Array.isArray(json) ? '数组' : typeof json;
    throw envError(`${p} 顶层必须是 JSON 对象（当前是${kind}）：先修好再装，避免把原有配置写坏`);
  }
  return { p, raw, json };
}

function settingsText(p, raw, json) {
  const indent = raw ? detectIndent(raw) : '  ';
  const tail = !raw || raw.endsWith('\n') ? '\n' : '';
  return JSON.stringify(json, null, indent) + tail;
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
  // npx 缓存目录随时会被清理：装成「指向 _npx」的 hook 当下能跑、过几天静默失效。
  // 这条与「路径不存在」分开报，给出可执行的迁移出路。
  const volatile = paths.filter(p => /[\\/]_npx[\\/]/i.test(p));
  if (volatile.length) return { state: 'stale', command: cmd.command, missing: volatile, volatile: true };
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

function tomlUninstallText(t, text) {
  const dropped = tomlDropBlocks(text, b => !tomlIsKomBlock(b));
  return { text: dropped.removed ? dropped.text : text, removed: dropped.removed };
}

// 装完的提醒：TOML 宿主只有一处配置根，跟 JSON 宿主的分支条件不一样，单独说清楚
function noteToml(t) {
  info(`${t.name} 的 hook 写在 ${settingsPath(t)}，stdout 会追加进开场上下文（kom boot 输出即注入体）`);
  info('生效条件：Kimi Code 在启动时读 config.toml，装完需重启该客户端；字段只认 event/matcher/command/timeout，别手加');
}

function commandHandler(t, command, timeout = 15) {
  const handler = { type: 'command', command, timeout };
  if ((t.minimax || t.codex) && process.platform === 'win32') handler.commandWindows = command;
  if (t.codex) handler.async = false;
  return handler;
}

function jsonHookNested(json) {
  return !!(json && json.hooks && typeof json.hooks === 'object' && !Array.isArray(json.hooks));
}

const DSH_FLAT_EVENTS = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SubagentStop', 'Notification'];

function jsonHasFlatHooks(json) {
  return !!json && DSH_FLAT_EVENTS.some(key => Object.prototype.hasOwnProperty.call(json, key));
}

// DSH 桥接文件既可能是 Claude 式 { hooks: {…} }，也可能是顶层平铺 { SessionStart: […] }；
// 桥接插件优先读 hooks，平铺文件一旦被补出 hooks 层，原有顶层条目会被静默遮蔽。
function jsonHookMap(json, t) {
  if (jsonHookNested(json)) return json.hooks;
  return t?.dsh ? (json || {}) : {};
}

function jsonInstallText(t, loaded) {
  const json = loaded.json;
  if (t.version && json.version == null) json.version = 1;
  if (t.minimax) json.enabled = true;
  const nested = jsonHookNested(json);
  const flat = !!t.dsh && !nested && jsonHasFlatHooks(json);
  const hooks = nested ? json.hooks : (flat ? json : {});
  const list = Array.isArray(hooks.SessionStart) ? hooks.SessionStart : [];
  const kept = list.filter(e => !isKomEntry(e));
  const startHooks = [commandHandler(t, bootCommand(t), t.startTimeout ?? 15)];
  const startGroup = t.startMatcher
    ? { matcher: t.startMatcher, hooks: startHooks }
    : (t.hooksFile ? { hooks: startHooks } : { matcher: 'startup', hooks: startHooks });
  kept.push(startGroup);
  const endList = Array.isArray(hooks.SessionEnd) ? hooks.SessionEnd : [];
  const endKept = endList.filter(e => !isCaptureEntry(e));
  if (t.sessionEnd !== false) {
    endKept.push({ hooks: [commandHandler(t, captureCommand(t), t.endTimeout ?? 15)] });
  }
  const next = { ...hooks, SessionStart: kept };
  if (endKept.length || t.sessionEnd !== false) next.SessionEnd = endKept;
  else delete next.SessionEnd;
  if (flat) {
    json.SessionStart = next.SessionStart;
    if (next.SessionEnd === undefined) delete json.SessionEnd;
    else json.SessionEnd = next.SessionEnd;
  } else {
    json.hooks = next;
  }
  return settingsText(loaded.p, loaded.raw, json);
}

export function planHookInstall(t) {
  if (t?.miaoshou) return planMiaoshouInstall();
  if (t?.pi) return planPiInstall();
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
  if (t?.pi) return planPiUninstall();
  const loaded = loadSettings(t);
  if (t.toml) {
    if (loaded.raw === null) return { file: loaded.p, before: null, after: null, changed: false, removed: 0 };
    const next = tomlUninstallText(t, loaded.text || '');
    return { file: loaded.p, before: loaded.raw, after: next.text, changed: loaded.raw !== next.text, removed: next.removed };
  }
  const json = loaded.json;
  const nested = jsonHookNested(json);
  const hooks = jsonHookMap(json, t);
  const list = Array.isArray(hooks.SessionStart) ? hooks.SessionStart : [];
  const kept = list.filter(e => !isKomEntry(e));
  const endList = Array.isArray(hooks.SessionEnd) ? hooks.SessionEnd : [];
  const endKept = endList.filter(e => !isCaptureEntry(e));
  const removed = (list.length - kept.length) + (endList.length - endKept.length);
  if (!removed) return { file: loaded.p, before: loaded.raw, after: loaded.raw, changed: false, removed: 0 };
  if (kept.length) hooks.SessionStart = kept;
  else delete hooks.SessionStart;
  if (endKept.length) hooks.SessionEnd = endKept;
  else delete hooks.SessionEnd;
  if (nested && !Object.keys(hooks).length && !t.hooksFile) delete json.hooks;
  const after = settingsText(loaded.p, loaded.raw, json);
  return { file: loaded.p, before: loaded.raw, after, changed: loaded.raw !== after, removed };
}

export function inspectHookTarget(t, installed = true) {
  const file = hookConfigPath(t);
  if (!t) return { applicable: false, tone: 'info', label: '不适用', detail: '该宿主没有已知钩子协议', path: '无', start: null, end: null };
  if (!installed) return { applicable: true, tone: '', label: '未安装', detail: '未检测到宿主配置目录', path: file, start: null, end: null };
  if (t.miaoshou) return inspectMiaoshouHook(true);
  if (t.pi) return inspectPiHook(true);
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
    : (Array.isArray(jsonHookMap(loaded.json, t)?.SessionStart) ? jsonHookMap(loaded.json, t).SessionStart : []).find(isKomEntry);
  const endEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionEnd')
    : (Array.isArray(jsonHookMap(loaded.json, t)?.SessionEnd) ? jsonHookMap(loaded.json, t).SessionEnd : []).find(isCaptureEntry);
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
  const changes = plan.changed
    ? (plan.changes || [{ type: 'file-write', target: plan.file, before: plan.before, after: plan.after }])
    : [];
  // 回读校验作为事务的附加复核：失败由 applyHostChanges 统一回滚，不再由调用方自己回滚。
  const parseHint = `，请检查宿主命令解析：${plan.file}`;
  const readbackFailure = () => {
    if (t.dsh) return null;
    const check = inspectHookTarget(t, true);
    if (check.start?.state === 'ok') return null;
    return `${t.name}：安装后回读校验未通过（${check.start?.state || 'unknown'}）——配置未按预期生效`;
  };
  const lock = plan.changed ? lockForCommand(GLOBAL_HOME, `hook install ${t.id}`) : null;
  try {
    if (plan.changed) {
      applyHostChanges(changes, {
        plans: [t.id],
        label: 'hook',
        verify: () => {
          const msg = readbackFailure();
          if (msg) throw userError(msg);
        },
        // 文案沿用原口径：回滚成功写「已恢复原配置」，失败逐项列出。
        rollbackNote: ({ failed }) => (failed.length
          ? `；回滚旧配置失败：${failed.map(f => `${f.target}（${f.error}）`).join('；')}`
          : '；已恢复原配置') + parseHint,
      });
    } else {
      const msg = readbackFailure();
      if (msg) throw userError(`${msg}${parseHint}`);
    }
  } finally { if (lock) lock.release(); }
  if (process.platform === 'win32' && !t.ps && /[%!]/.test(`${process.execPath} ${SKILL_DIR}`)) {
    warn(`${t.name}：Node 或技能路径含 cmd 元字符 % / !，已保留双引号但无法保证 cmd 不展开；请改用不含元字符的路径`);
  }
  const endText = t.sessionEnd === false ? '' : ' + SessionEnd（capture --hook）';
  const startDesc = t.startMatcher || (t.hooksFile ? '无 matcher' : 'startup');
  if (t.pi) {
    ok(`${t.name}：已写入全局扩展（session_start → boot；before_agent_start 注入；session_shutdown → capture）→ ${plan.file}`);
  } else {
    ok(`${t.name}：已写入 SessionStart（${startDesc}，--format=${t.format}）${endText} → ${plan.file}`);
  }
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
  if (t.id === 'minimax') {
    info(`MiniMax Code 的 hooks 写在 ${plan.file}（顶层 enabled=true；改动从下一回合生效）`);
    info('SessionStart 注入记忆清单（startup|resume），SessionEnd 跑 capture --hook 落取证');
  } else if (t.id === 'codex') {
    info(`Codex CLI 的 hooks 写在 ${plan.file}（顶层 hooks；SessionStart startup|resume / timeout 10，SessionEnd timeout 3）`);
    info('生效条件：在 Codex 设置 > Hooks 里信任这些 hooks 后才会执行；改动后点 Refreshed hooks 或重启 Codex');
  } else if (t.id === 'qoder-cn') {
    info('实测（2026-11-18）：Qoder CN 新开会话即生效，无需重启；若没注入再重启');
  } else if (t.pi) {
    info('生效条件：/reload 或重启 pi 后新开会话生效；扩展由 pi 自动发现（~/.pi/agent/extensions/），不改 settings.json');
  } else {
    info('生效条件：多数宿主启动时快照 hooks，需重启该编辑器；新开会话不读新配置');
  }
}

function uninstallOne(t) {
  if (t.minimax) info(minimaxRootNotice());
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
      applyHostChanges(plan.changes || [{ type: 'file-write', target: plan.file, before: plan.before, after: plan.after }],
        { plans: [t.id], label: 'hook' });
    } finally { lock.release(); }
  }
  if (t.pi) {
    if (plan.removed) ok(`${t.name}：已移除 kom 扩展（${plan.file}）`);
    else info(`${t.name}：没有 kom 扩展（未安装或已移除）`);
    return;
  }
  if (plan.removed) ok(`${t.name}：已移除 ${plan.removed} 条 kom hook（${plan.file} 里其余配置原样保留）`);
  else info(`${t.name}：没有 kom hook（未安装或已移除）`);
}

function statusOne(t) {
  if (t.miaoshou) {
    const state = inspectMiaoshouHook(true);
    if (state.tone === 'ok') ok(`${t.name}：App Extension 已装（${state.detail}）`);
    else warn(`${t.name}：${state.label}（${state.detail}）→ kom hook install --target=miaoshou`);
    const cls = (st) => st?.state === 'ok' ? 'ok' : (st?.state === 'stale' ? 'bad' : (st?.state === 'na' ? 'na' : 'none'));
    return { start: cls(state.start), end: cls(state.end) };
  }
  if (t.dsh) {
    const problem = hookInstallProblem(t);
    if (problem) {
      warn(`— ${t.name}：${problem}`);
      return { start: 'bad', end: 'na' };
    }
  }
  if (t.pi) {
    const state = inspectPiHook(true);
    if (state.tone === 'ok') ok(`${t.name}：扩展已装（${state.detail}）`);
    else warn(`${t.name}：${state.label}（${state.detail}）→ kom hook install --target=pi`);
    const cls = (st) => st?.state === 'ok' ? 'ok' : (st?.state === 'stale' ? 'bad' : (st?.state === 'unparsed' ? 'unparsed' : 'none'));
    return { start: cls(state.start), end: cls(state.end) };
  }
  const p = settingsPath(t);
  if (!exists(p)) {
    info(`— ${t.name}：未安装（无 ${p}）`);
    return { start: 'none', end: t.sessionEnd === false ? 'na' : 'none' };
  }
  const loaded = loadSettings(t);
  const startEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionStart')
    : (Array.isArray(jsonHookMap(loaded.json, t)?.SessionStart) ? jsonHookMap(loaded.json, t).SessionStart : []).find(isKomEntry);
  const endEntry = t.toml
    ? tomlHookBlocks(loaded.text || '').find(b => tomlIsKomBlock(b) && b.event === 'SessionEnd')
    : (Array.isArray(jsonHookMap(loaded.json, t)?.SessionEnd) ? jsonHookMap(loaded.json, t).SessionEnd : []).find(isCaptureEntry);
  // 事件分类四值（汇总行与退出码都从这两个字段来，不另设一份 bad 标志）：
  //   ok = 已装且路径可用；none = 未装；bad = 已装但路径失效（退出码非 0）；
  //   unparsed = 已装但命令里解析不出脚本路径（多为手工改写），判不了死活，只报不计失效。
  let startCls = 'none';
  if (!startEntry) {
    info(`— ${t.name}：SessionStart 未装 → kom hook install --target=${t.id}`);
  } else {
    const r = inspectEntry(startEntry);
    if (r.state === 'unparsed') {
      info(`— ${t.name}：SessionStart 已装但命令里解析不出脚本路径（多为手工改写）→ 重跑 kom hook install --target=${t.id}`);
      startCls = 'unparsed';
    } else if (r.state === 'stale') {
      const why = r.volatile ? '指向 npx 缓存（会被清理）' : '路径已失效';
      console.log(`✗ ${t.name}：SessionStart 命令${why}（${r.missing.join('、')}）→ 重跑 kom hook install --target=${t.id}`);
      startCls = 'bad';
    } else {
      ok(`${t.name}：SessionStart 已装（${t.startMatcher || 'startup'}，--format=${t.format}）`);
      startCls = 'ok';
    }
  }
  let endCls = t.sessionEnd === false ? 'na' : 'none';
  if (t.sessionEnd === false) {
    info(`— ${t.name}：SessionEnd 不适用（无此事件，散场取证不可用）`);
  } else if (!endEntry) {
    info(`— ${t.name}：SessionEnd（散场取证）未装 → 重跑 kom hook install --target=${t.id}`);
  } else {
    const r = inspectEntry(endEntry, CAPTURE_CMD_RE);
    if (r.state === 'unparsed') {
      info(`— ${t.name}：SessionEnd 已装但命令里解析不出脚本路径 → 重跑 kom hook install --target=${t.id}`);
      endCls = 'unparsed';
    } else if (r.state === 'stale') {
      const why = r.volatile ? '指向 npx 缓存（会被清理）' : '路径已失效';
      console.log(`✗ ${t.name}：SessionEnd 命令${why}（${r.missing.join('、')}）→ 重跑 kom hook install --target=${t.id}`);
      endCls = 'bad';
    } else {
      ok(`${t.name}：SessionEnd 已装（capture --hook）`);
      endCls = 'ok';
    }
  }
  return { start: startCls, end: endCls };
}

// install/uninstall 只处理「配置目录已存在」的目标：没装这个编辑器就不该凭空造一个配置根
function installTargets(targets, args) {
  const present = targets.filter(t => presentTargets().some(x => x.id === t.id));
  // B21：hook 写的是真实编辑器配置（settings.json / hooks.json / config.toml），护栏与 wire 同源
  assertEditorWriteSafe(args, 'hook install');
  const skipped = targets.filter(t => !present.includes(t));
  if (present.some(t => t.minimax) || String(args.options?.target || '').trim() === 'minimax') info(minimaxRootNotice());
  if (!present.length) {
    warn(`未发现任何目标编辑器的配置目录（TOOLS_HOME=${TOOLS_HOME}）：${targets.map(t => t.minimax ? hookRootDir(t) : t.dir).join(' / ')}`);
    return { installed: 0, skipped };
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
  const installed = present.filter(t => !blockedIds.has(t.id));
  for (const t of installed) installOne(t);
  for (const t of skipped) info(`— ${t.name}：跳过（无 ${hookRootDir(t)}）`);
  return { installed: installed.length, skipped: skipped.length + blocked.length };
}

// 一键安装（install --hook / npx 引导器）用：对全部已检测到的宿主装钩子，
// 与 kom hook install 不带 --target 完全同一条路径，避免两套口径。
export function installHooksForDetected(args = {}) {
  return installTargets(HOOK_TARGETS, args);
}

export function cmdHook(args = {}) {
  const sub = args.positional[0] || '';
  const targets = pickTargets(args);
  const present = targets.filter(t => presentTargets().some(x => x.id === t.id));
  if (sub === 'install') {
    installTargets(targets, args);
    return;
  }
  if (sub === 'uninstall') {
    // 卸载同样会改真实编辑器配置：护栏与 install 同口径（KOM_HOME 在临时目录而配置根真实时拒写）
    assertEditorWriteSafe(args, 'hook uninstall');
    for (const t of present) uninstallOne(t);
    for (const t of targets.filter(x => !present.includes(x))) info(`— ${t.name}：跳过（无 ${hookRootDir(t)}）`);
    return;
  }
  if (sub === 'status' || sub === '') {
    let bad = 0;
    let discovered = 0;
    const start = { ok: 0, none: 0, bad: 0, unparsed: 0 };
    const end = { ok: 0, none: 0, bad: 0, unparsed: 0 };
    const minimaxSelected = targets.some(t => t.minimax);
    if (minimaxSelected && (present.some(t => t.minimax) || String(args.options?.target || '').trim() === 'minimax')) {
      info(minimaxRootNotice());
    }
    const installed = new Set(presentTargets().map(x => x.id));
    for (const t of targets) {
      if (!installed.has(t.id)) { info(`— ${t.name}：未安装（无配置目录）`); continue; }
      discovered++;
      const res = statusOne(t);
      // 退出码只认失效：解析不出是「判不了」不是「已坏」，沿用改动前的退出码契约
      if (res.start === 'bad' || res.end === 'bad') bad++;
      if (res.start !== 'na') start[res.start]++;
      if (res.end !== 'na') end[res.end]++;
    }
    if (minimaxSelected) {
      for (const item of minimaxRootResidues()) warn(item.message);
    }
    // 汇总与逐事件行同一套口径。散场的失效 / 解析不出、开场的解析不出只在非零时追加：
    // 健康态那一行保持原样，不给没出问题的宿主添噪声。
    console.log(`钩子状态汇总：发现 ${discovered} 个宿主 · 开场已装 ${start.ok} / 未装 ${start.none} / 失效 ${start.bad}`
      + `${start.unparsed ? ` / 解析不出 ${start.unparsed}` : ''}`
      + ` · 散场已装 ${end.ok} / 未装 ${end.none}${end.bad ? ` / 失效 ${end.bad}` : ''}${end.unparsed ? ` / 解析不出 ${end.unparsed}` : ''}`);
    if (bad) process.exitCode = 1;
    return;
  }
  throw userError(`未知子命令 ${sub}；用法：kom hook install|status|uninstall [--target=id]`);
}
