// editors-cmd.mjs — 编辑器目录登记（kom editors register / list）
//
// 用途：把「装了技能副本但没登记」的编辑器目录纳入 kom 维护面。
// 登记只是让 wire 顺带维护指针、并让 repair 有权收敛它的技能副本——
// 登记本身不移动任何文件，技能副本的修复仍要走 kom install --repair。
//
// 登记口径：指令文件在登记目录里探测（AGENTS.md / CLAUDE.md / GEMINI.md / QWEN.md / RULE.mdc），
// 都没有就用 AGENTS.md（wire 会创建）。目录名取 basename 作为显示名。

import fs from 'node:fs';
import path from 'node:path';

import { GLOBAL_HOME, TOOLS_HOME, exists, info, ok, readText, userError, warn, writeText } from './base.mjs';
import { discoverUnregisteredEditors } from './deploy-inspect.mjs';

const CANDIDATE_FILES = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'QWEN.md', 'RULE.mdc'];

function editorsFile() {
  return path.join(GLOBAL_HOME, 'editors.json');
}

function readEditors() {
  const raw = readText(editorsFile());
  if (raw == null) {
    throw userError(`全局层还没有 editors.json（${editorsFile()}）——先跑 kom init --global`);
  }
  try {
    const cfg = JSON.parse(raw);
    if (!cfg || typeof cfg !== 'object') throw new Error('不是对象');
    if (!Array.isArray(cfg.entries)) cfg.entries = [];
    return cfg;
  } catch (e) {
    throw userError(`editors.json 解析失败：${e.message}`);
  }
}

// 相对用户主目录写回：绝对路径在本机之外时原样保留。
function relToTools(p) {
  const rel = path.relative(TOOLS_HOME, p);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return p;
  return rel.split(path.sep).join('/');
}

function detectInstructionFile(dir) {
  for (const name of CANDIDATE_FILES) {
    if (exists(path.join(dir, name))) return name;
  }
  return 'AGENTS.md';
}

function cmdRegister(args) {
  const raw = String(args.positional[1] || '').trim();
  if (!raw) throw userError('用法：kom editors register <目录>');
  const dir = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(TOOLS_HOME, raw.replace(/^~(?=[/\\]|$)/, ''));
  if (!exists(dir) || !fs.statSync(dir).isDirectory()) {
    throw userError(`目录不存在：${dir}`);
  }
  const cfg = readEditors();
  const relDir = relToTools(dir);
  const already = cfg.entries.find(e => String(e.dir || '').replace(/\\/g, '/') === String(relDir).replace(/\\/g, '/')
    || String(e.file || '').replace(/\\/g, '/').startsWith(`${String(relDir).replace(/\\/g, '/')}/`));
  if (already) {
    info(`已在登记册：${already.name}（${already.file}）——未重复添加`);
    return;
  }
  const file = detectInstructionFile(dir);
  const entry = {
    name: path.basename(dir),
    file: relToTools(path.join(dir, file)),
    dir: relDir,
  };
  cfg.entries.push(entry);
  writeText(editorsFile(), `${JSON.stringify(cfg, null, 2)}\n`);
  ok(`已登记编辑器目录：${entry.name}（${entry.file}）`);
  info('接下来：kom wire 维护指针；kom install --repair 收敛它的技能副本');
}

function cmdList() {
  const cfg = readEditors();
  console.log('kom editors list — 登记册与未登记目录');
  for (const e of cfg.entries) {
    ok(`${e.name}：${e.file}${e.dir ? `（目录 ${e.dir}）` : ''}`);
  }
  const extraDirs = cfg.entries.map(e => e.dir).filter(Boolean);
  const missing = discoverUnregisteredEditors(TOOLS_HOME, extraDirs);
  for (const d of missing) {
    warn(`未登记：${d.dir}（${d.via}）——登记：kom editors register "${d.dir}"`);
  }
  if (!missing.length) info('没有发现未登记的编辑器目录');
}

export function cmdEditors(args = {}) {
  const sub = String(args.positional[0] || 'list').trim();
  if (sub === 'register') { cmdRegister(args); return; }
  if (sub === 'list') { cmdList(); return; }
  throw userError(`未知子命令 ${sub}。用法：kom editors register <目录> | kom editors list`);
}
