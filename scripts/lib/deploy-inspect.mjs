// deploy-inspect.mjs — 技能部署状态单点（CR-010）
// install / doctor / console / improve 共用这一份判定与修复建议：
//   * 目标每次都通过 live editorSkillTargets 重新枚举（妙手多账号根不冻结）
//   * 接入方式只看 skillMode（copy = 真实目录，link = junction）
//   * 状态文案由 inspectSkillPath 产出，消费者只渲染，不再各写一套 junction/拷贝比对

import fs from 'node:fs';
import path from 'node:path';

import { EDITOR_REGISTRY, SKILL_DIR, TOOLS_HOME, agentsSkillTarget, editorDirs, editorInstalled, editorSkillTargets, exists, legacySkillTargets, realOrNull, realOrResolve } from './base.mjs';
import { assertReadableDeliverables, dirManifest, manifestsEqual } from './deliverable.mjs';
import { skillSourceDir } from './build-skill.mjs';
import { linkRepairCommand } from './platform.mjs';
import { samePath } from './project.mjs';

// 技能接入方式：link（junction，即时生效）/ copy（真实目录拷贝）。
// 目前只有华为码道是 copy：它靠 readdirSync 的 Dirent.isDirectory() 列技能目录，junction 的
// isDirectory() 是 false，链接装进去列表里不会出现（2026-12-01 asar 逆向 + 实测确认）。
export function skillMode(e) {
  return e && e.skillMode === 'copy' ? 'copy' : 'link';
}

export function skillTargets(e) {
  return editorSkillTargets(e);
}

export function skillTarget(e) {
  return skillTargets(e)[0] || '';
}

// 安装源与「合法接入」的判定基准：
//   src    —— dist/skill（标准安装包，构建且新鲜时）或仓库整目录（未构建时的旧行为）
//   self   —— 仓库本体
// 老 junction 指向仓库本体的仍算已接入（兼容），新装的指向 src。
export function skillSourceInfo() {
  const dir = skillSourceDir();
  const real = realOrResolve(dir);
  const self = realOrResolve(SKILL_DIR);
  return { dir, real, self, packaged: !samePath(real, self) };
}

export function inspectSkillPath(e, target, installed) {
  const mode = skillMode(e);
  if (!installed) return { tone: '', label: '未安装', detail: '未检测到宿主配置目录', path: target };
  let lst = null;
  try { lst = fs.lstatSync(target); } catch { /* 不存在 */ }
  if (!lst) {
    return mode === 'copy'
      ? { tone: 'warn', label: '待拷贝', detail: '技能目录尚未拷贝到宿主（该宿主只扫描真实目录）', path: target }
      : { tone: 'warn', label: '待链接', detail: '技能目录尚未接入', path: target };
  }
  // 拷贝型宿主：junction 就算指向本仓库也不显示（Dirent.isDirectory() 为 false），
  // 所以「已链接」在这里不是健康态，而是「装了但宿主看不见」——必须报出来。
  if (mode === 'copy' && lst.isSymbolicLink()) {
    return { tone: 'warn', label: '链接不生效', detail: '该宿主只扫描真实目录，junction 不会出现在技能列表', path: target };
  }
  const real = realOrNull(target);
  if (!real) return { tone: 'bad', label: '链接失效', detail: '技能链接目标不存在', path: target };
  const src = skillSourceInfo();
  if (samePath(real, src.self)) {
    return { tone: 'ok', label: '已链接', detail: 'junction / symlink 指向当前仓库本体', path: target, real };
  }
  if (samePath(real, src.real) && src.packaged) {
    return { tone: 'ok', label: '已链接', detail: 'junction 指向标准安装包 dist/skill', path: target, real };
  }
  if (!lst.isSymbolicLink()) {
    if (!lst.isDirectory()) {
      return { tone: 'bad', label: '路径被文件占用', detail: '技能路径是普通文件，拒绝删除或覆盖', path: target };
    }
    const sourceScan = dirManifest(src.dir);
    const targetScan = dirManifest(target);
    if (sourceScan.unreadable.length || targetScan.unreadable.length) {
      return { tone: 'bad', label: '无法校验', detail: '交付物或安装点存在不可读内容，拒绝自动覆盖', path: target, unreadable: [...sourceScan.unreadable, ...targetScan.unreadable] };
    }
    if (!targetScan.man.has('scripts/kom.mjs')) {
      return { tone: 'bad', label: '非自有目录', detail: '目标目录不是 keep-one-memory 的拷贝，拒绝覆盖', path: target };
    }
    const diffs = [];
    for (const [rel, h] of sourceScan.man) if (targetScan.man.get(rel) !== h) diffs.push(rel);
    for (const rel of targetScan.man.keys()) if (!sourceScan.man.has(rel)) diffs.push(`${rel}（多余）`);
    const same = manifestsEqual(sourceScan, targetScan);
    return same
      ? { tone: 'ok', label: '拷贝一致', detail: mode === 'copy' ? '真实目录拷贝与当前仓库交付物一致' : '普通拷贝与当前仓库交付物一致', path: target }
      : { tone: 'warn', label: '拷贝过期', detail: '普通拷贝与当前仓库存在差异', path: target, diffs };
  }
  // 能解析的链接必须把真实目标带出去：doctor 渲染读的是 st.real，
  // 只在 detail 里写路径会让合法外链显示成「（无法解析）」（UG-08）。
  return { tone: 'warn', label: '指向其他目录', detail: `链接指向 ${real}`, path: target, real };
}

export function inspectSkillInstall(e, installed = true) {
  if (!e.skillSub) return { tone: 'info', label: '不适用', detail: '该宿主没有已知技能目录', path: '无' };
  // 宿主内核自己会扫 ~/.agents/skills：只认通用根，宿主目录不再铺第二份。
  // 通用根自身（canonical）不走这条分支，它就是被继承的那个安装点。
  if (e.skillsViaAgents && !e.canonical) {
    const target = agentsSkillTarget();
    if (!installed) return { tone: '', label: '未安装', detail: '未检测到宿主配置目录', path: target };
    const state = inspectSkillPath({ ...e, skillsViaAgents: false, skillSub: 'skills' }, target, true);
    if (state.tone === 'ok') {
      return { ...state, label: '经 .agents 覆盖', detail: '技能由通用入口提供（宿主会扫描 ~/.agents/skills）' };
    }
    return { tone: 'warn', label: '待接入 .agents', detail: '通用技能目录尚未接入 → kom install --link', path: target };
  }
  const targets = skillTargets(e);
  if (!targets.length) {
    return e.dynamic === 'miaoshou'
      ? { tone: 'warn', label: '待检测账号', detail: '未发现妙手账号级 skills 目录', path: '无' }
      : { tone: 'warn', label: '待链接', detail: '技能目录尚未接入', path: '无' };
  }
  if (!installed) return inspectSkillPath(e, targets[0], false);
  const candidates = Array.isArray(e.skillRoots) && e.skillRoots.length
    ? e.skillRoots.map(root => path.join(path.isAbsolute(root) ? root : path.join(TOOLS_HOME, root), 'keep-one-memory'))
    : targets;
  const states = candidates.map(target => inspectSkillPath(e, target, true));
  if (Array.isArray(e.skillRoots) && e.skillRoots.length) return states.find(state => state.tone === 'ok') || states[0];
  if (states.every(state => state.tone === 'ok')) {
    return { ...states[0], detail: states.length > 1 ? `${states.length} 个账号均已接入` : states[0].detail };
  }
  if (states.some(state => state.tone === 'ok')) {
    return { tone: 'warn', label: '部分待链接', detail: `${states.filter(x => x.tone === 'ok').length}/${states.length} 个账号已接入`, path: states.find(x => x.tone !== 'ok').path };
  }
  return states.find(state => state.tone === 'bad') || states[0];
}

// 冗余链接：原生读通用根的宿主，其旧技能根链接与通用根解析到同一本体时，同一技能会被
// 两个入口各扫一次（ZCode 实测技能列表出现两条）。doctor 只报告，repair 在确认后才移除。
export function redundantHostSkillLinks() {
  const out = [];
  const generic = agentsSkillTarget();
  const genericReal = realOrNull(generic);
  if (!genericReal) return out;
  for (const e of EDITOR_REGISTRY) {
    if (!e.skillsViaAgents || e.canonical || !e.skillSub || !editorInstalled(e)) continue;
    for (const p of legacySkillTargets(e)) {
      let lst = null;
      try { lst = fs.lstatSync(p); } catch { continue; }
      if (!lst.isSymbolicLink()) continue;
      const real = realOrNull(p);
      if (real && samePath(real, genericReal)) out.push({ name: e.name, entry: e, path: p, real, generic });
    }
  }
  return out;
}

// 部署行：一次调用返回所有已登记宿主的 live 状态，供 doctor 渲染、improve 取证、
// console 修复计划使用。targets 为逐安装点明细，overall 为聚合状态。
export function inspectDeploymentRows() {
  const rows = [];
  for (const e of EDITOR_REGISTRY) {
    if (!e.skillSub) continue;
    const installed = editorInstalled(e);
    const inherited = !!e.skillsViaAgents && !e.canonical;
    // 继承型宿主的「安装点」就是通用根：doctor / console 用它渲染「经 .agents 覆盖」，
    // 不能退回宿主目录（那份已经不写了）。canonical 自己仍按通用根正常检查。
    const targets = inherited
      ? [inspectSkillPath(e, agentsSkillTarget(), installed)]
      : editorSkillTargets(e).map(target => inspectSkillPath(e, target, installed));
    const overall = inspectSkillInstall(e, installed);
    rows.push({
      entry: e,
      name: e.name,
      mode: skillMode(e),
      installed,
      inherited,
      targets,
      overall,
      attention: installed && (overall.tone === 'warn' || overall.tone === 'bad'),
    });
  }
  return rows;
}

// 统一修复建议（CR-010 / UG-05）：copy 宿主只给拷贝命令，link 宿主才给 junction 命令。
// 「指向其他目录」是所有权问题：不能靠 mklink 覆盖，必须人工确认后删除再重装——
// 现在有 `kom install --repair` 这条通道：默认只预演，处理它要显式 --force-own <路径>。
export function deployFix(target, mode = 'link', label = '') {
  if (label === '指向其他目录') {
    return `保留不动；确认后可改指：kom install --repair --yes --force-own "${target || '<目标>'}"（默认只预演）；`
      + `或手工删除后执行 kom install --link`;
  }
  if (mode === 'copy') {
    return `重新拷贝：kom install --repair --yes，或在 kom console 应用「拷贝 keep-one-memory 技能目录」`;
  }
  return `修复：kom install --repair --yes（默认只预演）；或删除该目录后重建 junction：${linkRepairCommand(target, SKILL_DIR)}`;
}

// ---------- 未登记编辑器目录（doctor 与 repair 共用同一份发现口径） ----------
//
// 已知指令文件名：注册表里出现过的文件名 + 项目内常见契约名。
// 未注册检测只认这些特征，不按目录名硬编码——新增编辑器不需要先改探测表。
const KNOWN_INSTRUCTION_FILES = [...new Set([
  ...EDITOR_REGISTRY.filter(e => e.file).map(e => path.basename(e.file)),
  'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'QWEN.md',
])];

// 未注册的编辑器配置目录：扫 TOOLS_HOME 的点目录与 .config 一层，发现「像编辑器配置」
// 但不在注册表里的目录。只提示不阻断——接入新编辑器可以走 editors.json，不必改代码。
// hasSkill 单独给出而不是让调用方从 via 文案里猜：两者都命中时 via 只报指令文件，
// 技能副本仍需比对（「未注册」只说明没进 wire 的指针维护，不说明可以不检查）。
// extraDirs = editors.json 自定义条目已解析的配置目录（自定义注册同样算「已注册」）。
export function discoverUnregisteredEditors(toolsHome, extraDirs = []) {
  const out = [];
  const registered = new Set([
    ...EDITOR_REGISTRY.flatMap(e => {
      const dirs = editorDirs(e, toolsHome);
      // MiniMax 数据根迁移后旧的 ~/.minimax 仍可能留有技能链接；那是同一宿主的旧落点，不算未注册。
      if (e.dynamic === 'minimax') dirs.push(path.join(toolsHome, '.minimax'));
      return dirs;
    }).map(dir => path.resolve(dir)),
    path.resolve(toolsHome, '.meituan-catpaw'),
    ...extraDirs.map(d => path.resolve(d)),
  ]);
  const candidates = [];
  try {
    for (const e of fs.readdirSync(toolsHome, { withFileTypes: true })) {
      if (e.isDirectory() && e.name.startsWith('.')) candidates.push(path.join(toolsHome, e.name));
    }
  } catch { return out; }
  try {
    const cfg = path.join(toolsHome, '.config');
    for (const e of fs.readdirSync(cfg, { withFileTypes: true })) {
      if (e.isDirectory()) candidates.push(path.join(cfg, e.name));
    }
  } catch { /* 无 .config：只有点目录候选 */ }
  for (const dir of candidates) {
    if (registered.has(path.resolve(dir))) continue;
    const hit = KNOWN_INSTRUCTION_FILES.find(f => exists(path.join(dir, f)));
    const hasSkill = exists(path.join(dir, 'skills', 'keep-one-memory'));
    if (hit || hasSkill) out.push({ dir, via: hit ? `含 ${hit}` : '含 skills/keep-one-memory', hasSkill });
  }
  return out;
}
