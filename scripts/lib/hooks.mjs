// hooks.mjs — SessionStart 钩子安装器：把「开场读记忆」从提示词变成宿主必执行的一步。
//
// 为什么需要它：指针块只是提示词里的一行要求，模型忽略就断。三家编辑器（实测 2026-11-18）
// 都支持 SessionStart，且启动时快照配置——装完要重启宿主才生效。
//
// 协议差异决定输出格式（见 boot.mjs 注释）：
//   WorkBuddy / WorkBuddy AI（桌面）→ --format=json
//   CodeBuddy（CLI/IDE）           → --format=plain
//
// 幂等靠「命令特征」判定，不引入自定义字段：settings.json 的 schema 归宿主所有，
// 多写一个键可能被校验丢弃，反而不幂等。特征限定到「生成形态」（以 --format=json|plain 结尾）：
// 用户若在同一 hook 里加了 --cwd 等参数，视为自定义，安装/卸载都不动它，避免静默抹掉参数。
import fs from 'node:fs';
import path from 'node:path';

import { SKILL_DIR, TOOLS_HOME, exists, fail, info, ok, readForRewrite, warn, writeText } from './base.mjs';

// dir 相对 TOOLS_HOME（与 EDITOR_REGISTRY 同规则，自测可用 KOM_TOOLS_HOME 隔离）
export const HOOK_TARGETS = [
  { id: 'workbuddy', name: 'WorkBuddy', dir: '.workbuddy', format: 'json' },
  { id: 'workbuddy-ai', name: 'WorkBuddy AI', dir: '.workbuddy-ai', format: 'json' },
  { id: 'codebuddy', name: 'CodeBuddy', dir: '.codebuddy', format: 'plain' },
];

const KOM_CMD_RE = /kom\.mjs"?\s+boot\b[^\n]*--format=(?:json|plain)\s*$/;

// 存在性必须 realpath：accessSync 对悬空 junction 返回成功（0.0.39 的同款坑）。
function pathUsable(p) {
  try { fs.lstatSync(p); } catch { return false; }
  try { fs.realpathSync(p); return true; } catch { return false; }
}

function bootCommand(format) {
  const script = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  // 引号必须成对：两个路径都可能带空格（Program Files / 用户名）
  return `"${process.execPath}" "${script}" boot --format=${format}`;
}

function isKomEntry(entry) {
  const hooks = Array.isArray(entry?.hooks) ? entry.hooks : [];
  return hooks.some(h => h && h.type === 'command' && KOM_CMD_RE.test(String(h.command || '')));
}

function detectIndent(raw) {
  const m = raw.match(/\n([ \t]+)"/);
  return m ? m[1] : '  ';
}

// 「检测到宿主」只要求配置目录在，不要求 settings.json 已存在——首次安装恰恰发生在还没有配置时。
export function presentTargets() {
  return HOOK_TARGETS.filter(t => exists(path.join(TOOLS_HOME, t.dir)));
}

// init 结尾的提议：装与不装都要给出代价与出口。
// 不直接装：写别人的编辑器配置是跨工具副作用，得用户点头（init.mjs 只负责把话说到）。
export function suggestHookInstall() {
  const present = presentTargets();
  if (!present.length) {
    info('未检测到已知编辑器配置目录（.workbuddy / .workbuddy-ai / .codebuddy）：先确认宿主，再 kom hook install --target=<id>');
    return;
  }
  info(`下一步（可选）：装一次 SessionStart 钩子，开场读记忆由宿主保证，不再靠模型记得（检测到 ${present.map(t => t.name).join('、')}）`);
  info('  kom hook install            # 装完需重启编辑器（配置在启动时快照）');
  info('  不想装就忽略本提示；kom init --no-hook 可静默');
}

function settingsPath(t) {
  return path.join(TOOLS_HOME, t.dir, 'settings.json');
}

function loadSettings(t) {
  const p = settingsPath(t);
  const raw = readForRewrite(p);
  if (raw === null) return { p, raw: null, json: {} };
  if (!raw.trim()) fail(`${p} 是空文件：拒绝当作空配置覆盖（先修好或删掉再装）`);
  let json;
  try { json = JSON.parse(raw); } catch (e) {
    fail(`${p} 不是合法 JSON（${e.message}）：先修好再装，避免把原有配置写坏`);
  }
  return { p, raw, json };
}

function saveSettings(p, raw, json) {
  const indent = raw ? detectIndent(raw) : '  ';
  const tail = !raw || raw.endsWith('\n') ? '\n' : '';
  writeText(p, JSON.stringify(json, null, indent) + tail);
}

// 命令里写的是绝对路径（node 与技能本体）。本体一迁移、node 一升级，hook 就静默失效——
// 这和悬空 junction 是同一类故障，必须当场点名，而不是等「怎么没注入」再查。
function inspectEntry(entry) {
  const hooks = Array.isArray(entry?.hooks) ? entry.hooks : [];
  const cmd = hooks.find(h => h && h.type === 'command' && KOM_CMD_RE.test(String(h.command || '')));
  if (!cmd) return { state: 'none' };
  const quoted = [];
  const re = /"([^"]+)"/g;
  let m;
  while ((m = re.exec(cmd.command))) quoted.push(m[1]);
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
    fail(`未知目标 ${want}；可选：${HOOK_TARGETS.map(t => t.id).join(' / ')}`);
  }
  return hit;
}

function installOne(t) {
  const { p, raw, json } = loadSettings(t);
  const hooks = (json.hooks && typeof json.hooks === 'object') ? json.hooks : {};
  const list = Array.isArray(hooks.SessionStart) ? hooks.SessionStart : [];
  // 先清掉旧的自家条目再插：重复跑不会堆叠，换 node 路径也能被刷新
  const kept = list.filter(e => !isKomEntry(e));
  kept.push({
    matcher: 'startup',
    hooks: [{ type: 'command', command: bootCommand(t.format), timeout: 15 }],
  });
  json.hooks = { ...hooks, SessionStart: kept };
  saveSettings(p, raw, json);
  ok(`${t.name}：已写入 SessionStart（startup，--format=${t.format}）→ ${p}`);
  info('生效条件：多数宿主启动时快照 hooks，需重启该编辑器；新开会话不读新配置');
}

function uninstallOne(t) {
  const { p, raw, json } = loadSettings(t);
  const hooks = json.hooks;
  const list = Array.isArray(hooks?.SessionStart) ? hooks.SessionStart : [];
  const kept = list.filter(e => !isKomEntry(e));
  const removed = list.length - kept.length;
  if (removed) {
    if (kept.length) hooks.SessionStart = kept;
    else delete hooks.SessionStart;
    if (hooks && !Object.keys(hooks).length) delete json.hooks;
    saveSettings(p, raw, json);
    ok(`${t.name}：已移除 ${removed} 条 kom hook`);
  } else {
    info(`${t.name}：没有 kom hook（未安装或已移除）`);
  }
}

function statusOne(t) {
  const p = settingsPath(t);
  if (!exists(p)) {
    info(`— ${t.name}：未安装（无 ${p}）`);
    return { bad: false };
  }
  const { json } = loadSettings(t);
  const list = Array.isArray(json.hooks?.SessionStart) ? json.hooks.SessionStart : [];
  const entry = list.find(isKomEntry);
  if (!entry) {
    info(`— ${t.name}：settings 存在但没有 kom hook → kom hook install --target=${t.id}`);
    return { bad: false };
  }
  const r = inspectEntry(entry);
  if (r.state === 'unparsed') {
    info(`— ${t.name}：已装但命令里解析不出脚本路径（多为手工改写）→ 重跑 kom hook install --target=${t.id}`);
    return { bad: false };
  }
  if (r.state === 'stale') {
    console.log(`✗ ${t.name}：hook 命令里的路径已失效（${r.missing.join('、')}）→ 重跑 kom hook install --target=${t.id}`);
    return { bad: true };
  }
  ok(`${t.name}：hook 已装（SessionStart/startup，--format=${t.format}）`);
  return { bad: false };
}

export function cmdHook(args = {}) {
  const sub = args.positional[0] || '';
  const targets = pickTargets(args);
  // install/uninstall 只处理「配置目录已存在」的目标：没装这个编辑器就不该凭空造一个配置根
  const present = targets.filter(t => presentTargets().some(x => x.id === t.id));
  if (sub === 'install') {
    const skipped = targets.filter(t => !present.includes(t));
    if (!present.length) {
      warn(`未发现任何目标编辑器的配置目录（TOOLS_HOME=${TOOLS_HOME}）：${targets.map(t => t.dir).join(' / ')}`);
      return;
    }
    for (const t of present) installOne(t);
    for (const t of skipped) info(`— ${t.name}：跳过（无 ${path.join(TOOLS_HOME, t.dir)}）`);
    return;
  }
  if (sub === 'uninstall') {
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
  fail(`未知子命令 ${sub}；用法：kom hook install|status|uninstall [--target=id]`);
}
