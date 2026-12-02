// deploy-inspect.mjs — 技能部署状态单点（CR-010）
// install / doctor / console / improve 共用这一份判定与修复建议：
//   * 目标每次都通过 live editorSkillTargets 重新枚举（妙手多账号根不冻结）
//   * 接入方式只看 skillMode（copy = 真实目录，link = junction）
//   * 状态文案由 inspectSkillPath 产出，消费者只渲染，不再各写一套 junction/拷贝比对

import fs from 'node:fs';
import path from 'node:path';

import { EDITOR_REGISTRY, SKILL_DIR, TOOLS_HOME, editorInstalled, editorSkillTargets } from './base.mjs';
import { assertReadableDeliverables, dirManifest, manifestsEqual } from './deliverable.mjs';
import { skillSourceDir } from './build-skill.mjs';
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
  const real = (() => { try { return fs.realpathSync(dir); } catch { return path.resolve(dir); } })();
  const self = (() => { try { return fs.realpathSync(SKILL_DIR); } catch { return path.resolve(SKILL_DIR); } })();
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
  let real = null;
  try { real = fs.realpathSync(target); } catch { /* 悬空 */ }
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
  return { tone: 'warn', label: '指向其他目录', detail: `链接指向 ${real}`, path: target };
}

export function inspectSkillInstall(e, installed = true) {
  if (!e.skillSub) return { tone: 'info', label: '不适用', detail: '该宿主没有已知技能目录', path: '无' };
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

// 部署行：一次调用返回所有已登记宿主的 live 状态，供 doctor 渲染、improve 取证、
// console 修复计划使用。targets 为逐安装点明细，overall 为聚合状态。
export function inspectDeploymentRows() {
  const rows = [];
  for (const e of EDITOR_REGISTRY) {
    if (!e.skillSub) continue;
    const installed = editorInstalled(e);
    const targets = editorSkillTargets(e).map(target => inspectSkillPath(e, target, installed));
    const overall = inspectSkillInstall(e, installed);
    rows.push({
      entry: e,
      name: e.name,
      mode: skillMode(e),
      installed,
      targets,
      overall,
      attention: installed && (overall.tone === 'warn' || overall.tone === 'bad'),
    });
  }
  return rows;
}

// 统一修复建议（CR-010）：copy 宿主只给拷贝命令，link 宿主才给 junction 命令。
// 「指向其他目录」是所有权问题：不能靠 mklink 覆盖，必须人工确认后删除再重装。
export function deployFix(target, mode = 'link', label = '') {
  if (label === '指向其他目录') {
    return `保留不动；确认不再需要后手工删除，再执行 kom install --link`;
  }
  if (mode === 'copy') {
    return `重新拷贝：kom install --link，或在 kom console 应用「拷贝 keep-one-memory 技能目录」`;
  }
  return `删除该目录后重建 junction：cmd /c mklink /J "${target || '<目标>'}" "${SKILL_DIR}"`;
}
