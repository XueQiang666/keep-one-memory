// install.mjs — 一键接入：Node 预检 → 全局层 → 编辑器指针 → （可选）技能目录链接 → 下一步
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。
//
// 定位：把 README 里「装 skill 目录 → init --global → wire」这三步收成一条可检的命令。
// 它**不**建项目层（项目层必须由人在项目根决定），也**不**改编辑器配置以外的任何东西。
// `--link` 才动技能目录：只对「配置目录已存在」的编辑器建链接，已存在一律不覆盖。

import fs from 'node:fs';
import path from 'node:path';
import { EDITOR_REGISTRY, GLOBAL_HOME, SKILL_DIR, TOOLS_HOME, assertEditorWriteSafe, editorInstalled, editorWriteSafeProblem, editorSkillTargets, exists, invariantError, info, ok, realOrNull, warn } from './base.mjs';
import { cmdInit } from './init.mjs';
import { assertReadableDeliverables, copyDeliverablesAtomically, dirManifest, manifestsEqual } from './deliverable.mjs';
import { skillSourceDir, distState } from './build-skill.mjs';
import { samePath } from './project.mjs';
import { skillMode, skillTarget, skillTargets, skillSourceInfo, inspectSkillPath, inspectSkillInstall, deployFix, inspectDeploymentRows } from './deploy-inspect.mjs';
import { cmdInstallRepair } from './repair.mjs';

// 兼容既有调用方：部署判定已下沉 deploy-inspect.mjs，这里只再导出。
export { skillMode, skillTarget, skillTargets, skillSourceInfo, inspectSkillPath, inspectSkillInstall, deployFix, inspectDeploymentRows };

const MIN_NODE_MAJOR = 18;

// Node 版本门槛单点：package.json engines 与这里必须一致（组 103 会对着读一次）。
export function nodeMajor(ver = process.versions.node) {
  const m = String(ver).match(/^(\d+)/);
  return m ? Number(m[1]) : 0;
}


export function skillLinkPlan(e, args = { flags: {} }) {
  const targets = skillTargets(e);
  const state = inspectSkillInstall(e, editorInstalled(e));
  const safetyProblem = editorWriteSafeProblem(args, 'console apply', {
    subject: SKILL_DIR,
    head: '技能本体在临时目录',
    why: '临时目录被清理后链接会变成死链',
    out: '确认要建：kom console --force',
    verb: '拒建链接',
  });
  const rows = targets.map(file => {
    const row = inspectSkillPath(e, file, true);
    return { file, before: row.label, after: '已链接', state: row.label, changed: row.label === '待链接' };
  });
  const changed = rows.filter(row => row.changed);
  return {
    file: changed[0]?.file || rows[0]?.file || '',
    before: state.label,
    after: '已链接',
    state: state.label,
    changed: changed.length > 0,
    targets: rows,
    blocked: targets.length ? '' : '未发现妙手账号级 skills 目录，先启动妙手并登录一个账号',
    safetyProblem,
  };
}

// 拷贝型宿主的修复计划：待拷贝 / 拷贝过期 / 链接不生效 三种不健康态都要重铺真实目录。
// 「指向其他目录」（用户自己的链接）不动，避免把别人的东西覆盖掉。
export function skillCopyPlan(e, args = { flags: {} }) {
  const targets = skillTargets(e);
  const state = inspectSkillInstall(e, editorInstalled(e));
  const safetyProblem = editorWriteSafeProblem(args, 'console apply', {
    subject: SKILL_DIR,
    head: '技能本体在临时目录',
    why: '临时目录被清理后拷贝源会消失',
    out: '确认要拷：kom console --force',
    verb: '拒拷贝',
  });
  const fixable = new Set(['待拷贝', '拷贝过期', '链接不生效']);
  const rows = targets.map(file => {
    const row = inspectSkillPath(e, file, true);
    return { file, before: row.label, after: '拷贝一致', state: row.label, changed: fixable.has(row.label) };
  });
  const changed = rows.filter(row => row.changed);
  return {
    file: changed[0]?.file || rows[0]?.file || '',
    before: state.label,
    after: '拷贝一致',
    state: state.label,
    changed: changed.length > 0,
    targets: rows,
    blocked: targets.length ? '' : '未发现可接入的技能目录',
    safetyProblem,
  };
}

export function applySkillLink(e, target = skillTarget(e)) {
  if (!target) throw invariantError('未发现可接入的技能目录');
  if (exists(target)) throw invariantError(`技能路径已存在，拒绝覆盖：${target}`);
  const src = skillSourceInfo();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.symlinkSync(src.dir, target, process.platform === 'win32' ? 'junction' : 'dir');
  return target;
}

// 拷贝型宿主：目标可以是三种形态——不存在（新建）、指向本仓库的 junction（摘链接后重建）、
// 旧版本拷贝（整目录重铺）。只认这三种，用户自己的目录/其他链接一律拒绝覆盖。
export function applySkillCopy(e, target = skillTarget(e)) {
  if (!target) throw invariantError('未发现可接入的技能目录');
  return copyDeliverablesAtomically(skillSourceInfo().dir, target);
}

function skillUnlinkAt(e, target) {
  let lst = null;
  try { lst = fs.lstatSync(target); } catch { /* 不存在 */ }
  if (!lst) return { file: target, before: '缺失', after: '缺失', changed: false, kind: 'link' };
  // 拷贝型宿主：真实目录里能读到 scripts/kom.mjs 才认作「自有拷贝」，否则是用户自己的目录，不删。
  if (!lst.isSymbolicLink()) {
    const man = dirManifest(target).man;
    const own = man.has('scripts/kom.mjs');
    return { file: target, before: own ? '自有拷贝' : '其他目录', after: own ? '缺失' : '其他目录', changed: own, kind: 'dir' };
  }
  const real = realOrNull(target); // 悬空链接也允许移除
  const src = skillSourceInfo();
  const own = !real || samePath(real, src.self) || (src.packaged && samePath(real, src.real));
  return { file: target, before: own ? '自有链接' : '其他链接', after: '缺失', changed: own, kind: 'link' };
}

export function skillUnlinkPlan(e) {
  const rows = skillTargets(e).map(target => skillUnlinkAt(e, target));
  const changed = rows.filter(row => row.changed);
  return {
    file: changed[0]?.file || rows[0]?.file || '',
    before: changed.length ? (changed[0].kind === 'dir' ? '自有拷贝' : '自有链接') : '非自有',
    after: '缺失',
    changed: changed.length > 0,
    targets: rows,
  };
}

// 技能目录接入：只处理注册表里「有 skillSub + 配置目录已存在」的编辑器。
// 按宿主的 skillMode 分流：link 建 junction，copy 铺真实目录拷贝（码道只认真实目录）。
// 不做的事（写清楚，避免下一个人以为是漏实现）：
// - 不覆盖别人的路径（用户自己放的目录/指向其他位置的链接一律拒绝）；
// - 不给没装编辑器的目录凭空建 ~/.xxx；
// - 不在「技能本体在临时目录」时往真实配置目录写（临时目录随时被清，链接/拷贝源会消失）。
function linkSkillDirs(args) {
  const dry = !!args.flags['dry-run'];
  const rows = [];
  assertEditorWriteSafe(args, 'install --link', {
    subject: SKILL_DIR,
    head: '技能本体在临时目录',
    why: '临时目录被清理后链接会变成死链',
    out: '确认要建：kom install --link --force',
    verb: '拒建链接',
  });
  for (const e of EDITOR_REGISTRY.filter(x => x.skillSub)) {
    if (!editorInstalled(e)) continue;
    const mode = skillMode(e);
    const plan = mode === 'copy' ? skillCopyPlan(e, args) : skillLinkPlan(e, args);
    if (!plan.targets.length) {
      rows.push({ name: e.name, state: 'unavailable', target: plan.file, reason: plan.blocked });
      continue;
    }
    for (const target of plan.targets) {
      if (!target.changed) {
        rows.push({ name: e.name, state: target.before === '已链接' || target.before === '拷贝一致' ? 'linked' : 'occupied', target: target.file });
        continue;
      }
      const verb = mode === 'copy' ? 'copied-now' : 'linked-now';
      if (dry) { rows.push({ name: e.name, state: mode === 'copy' ? 'would-copy' : 'would-link', target: target.file }); continue; }
      try {
        if (mode === 'copy') applySkillCopy(e, target.file);
        else applySkillLink(e, target.file);
        rows.push({ name: e.name, state: verb, target: target.file });
      } catch (err) {
        rows.push({ name: e.name, state: 'failed', target: target.file, reason: err && (err.code || err.message) });
      }
    }
  }
  return rows;
}

function printLinkRows(rows, dry) {
  if (!rows.length) {
    info('--link：没有「已安装且带 skills 目录」的编辑器，未建链接（装了编辑器后重跑本命令即可）');
    return;
  }
  for (const r of rows) {
    if (r.state === 'linked') ok(`${r.name}：技能接入已存在 → ${r.target}`);
    else if (r.state === 'linked-now') ok(`${r.name}：技能链接已建立 → ${r.target}`);
    else if (r.state === 'copied-now') ok(`${r.name}：技能目录已拷贝 → ${r.target}（该宿主只认真实目录）`);
    else if (r.state === 'would-link') info(`${r.name}：将建立技能链接 → ${r.target}（--dry-run 未执行）`);
    else if (r.state === 'would-copy') info(`${r.name}：将拷贝技能目录 → ${r.target}（--dry-run 未执行）`);
    else if (r.state === 'occupied') warn(`${r.name}：${r.target} 已存在但不是本仓库的接入，未覆盖——先自行移走再重跑（kom doctor 会比对拷贝漂移）`);
    else if (r.state === 'unavailable') warn(`${r.name}：${r.reason}`);
    else warn(`${r.name}：技能接入失败（${r.reason}）→ ${r.target}`);
  }
  void dry;
}

export function cmdInstall(args) {
  // --repair 独立成一条修复通道：不重跑 init --global（全局层已在），只收敛技能安装点 + 指针。
  if (args.flags.repair) {
    cmdInstallRepair(args);
    return;
  }
  const dry = !!args.flags['dry-run'];
  console.log('kom install — 一键接入（全局记忆层 + 编辑器指针 + 可选技能链接）');

  // 1) 预检：版本 / 本体完整性 / 路径回显。失败直接退出 1，不半途写一半。
  const major = nodeMajor();
  if (major < MIN_NODE_MAJOR) {
    throw invariantError(`Node 版本过低：当前 ${process.versions.node}，要求 ≥${MIN_NODE_MAJOR}（kom 用到 fs.rmSync / structuredClone 等 18+ 能力）`);
  }
  ok(`Node ${process.versions.node}（要求 ≥${MIN_NODE_MAJOR}）`);
  if (!exists(path.join(SKILL_DIR, 'scripts', 'kom.mjs'))) {
    throw invariantError(`技能本体不完整：${path.join(SKILL_DIR, 'scripts', 'kom.mjs')} 不存在——重新解压/克隆后再装`);
  }
  ok(`技能目录：${SKILL_DIR}`);
  // 安装源先说清楚：dist 新鲜就装标准包，否则退回整仓筛交付物（旧行为）。
  // 写在这里而不是 --link 里，是因为拷贝计划/控制台也走同一个源，说一次就够。
  const source = skillSourceInfo();
  assertReadableDeliverables(source.dir);
  if (source.packaged) {
    const st = distState();
    info(`安装源：${source.dir}（标准安装包，${st.meta.count} 个交付物 · v${st.meta.version}）`);
  } else {
    const st = distState();
    info(`安装源：仓库整目录（dist/skill ${st.status === 'stale' ? `已过期：${st.detail}` : '未构建'}；跑 kom build 可产出标准安装包）`);
  }
  // 「目录在」不等于「已初始化」：空目录也会 exists，按目录判会把「将初始化」说成「已存在」。
  const hadGlobal = exists(GLOBAL_HOME);
  const globalReady = exists(path.join(GLOBAL_HOME, 'profile.md'));
  info(`全局记忆：${GLOBAL_HOME}（${globalReady ? '已初始化，保留未覆盖'
    : hadGlobal ? '目录已存在，将补齐缺失模板' : '将初始化'}）`);

  // 2) 全局层 + 指针。init --global 内部就是 scaffold + wire，指针护栏/锁都在那里单点。
  if (dry) {
    info('--dry-run：跳过初始化与指针写入（以下只报告将发生什么）');
    if (!globalReady) info(`将初始化全局层：${GLOBAL_HOME}`);
    info('将向已安装编辑器的全局指令文件写入指针（kom wire）');
  } else {
    // 一键安装有自己的「下一步」清单，这里关掉 init 的 hook 提议，避免同一段建议出现两次
    cmdInit({ flags: { global: true, 'no-hook': true, ...(args.flags.force ? { force: true } : {}) }, options: {} });
  }

  // 3) 可选：技能目录链接（--link）
  if (args.flags.link) {
    console.log('# 技能目录链接（--link）');
    const rows = linkSkillDirs(args);
    printLinkRows(rows, dry);
    const failed = rows.filter(row => row.state === 'failed');
    if (failed.length) {
      throw invariantError(`${failed.length} 个技能目标接入失败：${failed.map(row => row.target).join('、')}`);
    }
  } else {
    info('未加 --link：技能目录需自行放/链接到编辑器的 skills 目录（见 README「安装」）');
  }

  // 4) 下一步：把「装完之后干什么」写死，避免装完就停在这儿。
  console.log('# 下一步');
  console.log('  1) 在项目根执行：kom init     （建立项目记忆层 + 仓库 AGENTS.md 指针）');
  console.log('  2) 每次开场执行：kom recall   （必读集 + git 现场 + MEMVER 指纹）');
  console.log('  3) 深度体检：kom doctor       （安装一致性 / 指针版本 / 候选区）');
  console.log('  4) 装开场钩子：kom hook install（宿主在每个新会话自动跑 kom boot，不再靠模型记得）');
  if (dry) info('--dry-run：本次没有写入任何文件');
}
