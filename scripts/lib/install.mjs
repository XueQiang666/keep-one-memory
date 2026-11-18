// install.mjs — 一键接入：Node 预检 → 全局层 → 编辑器指针 → （可选）技能目录链接 → 下一步
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。
//
// 定位：把 README 里「装 skill 目录 → init --global → wire」这三步收成一条可检的命令。
// 它**不**建项目层（项目层必须由人在项目根决定），也**不**改编辑器配置以外的任何东西。
// `--link` 才动技能目录：只对「配置目录已存在」的编辑器建链接，已存在一律不覆盖。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { EDITOR_REGISTRY, GLOBAL_HOME, SKILL_DIR, TOOLS_HOME, exists, fail, info, ok, warn } from './base.mjs';
import { cmdInit } from './init.mjs';

const MIN_NODE_MAJOR = 18;

// Node 版本门槛单点：package.json engines 与这里必须一致（组 103 会对着读一次）。
export function nodeMajor(ver = process.versions.node) {
  const m = String(ver).match(/^(\d+)/);
  return m ? Number(m[1]) : 0;
}

function samePath(a, b) {
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

function underTmp(p) {
  const real = (x) => { try { return fs.realpathSync(x); } catch { return path.resolve(x); } };
  const rel = path.relative(real(os.tmpdir()), real(p));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// 技能目录链接：只处理注册表里「有 skillSub + 配置目录已存在」的编辑器。
// 不做的事（写清楚，避免下一个人以为是漏实现）：
// - 不覆盖已存在路径（可能是用户自己放的拷贝或另一个版本的 junction）；
// - 不给没装编辑器的目录凭空建 ~/.xxx；
// - 不在「技能本体在临时目录」时往真实配置目录建链接（临时目录随时被清，链接会变死链）。
function linkSkillDirs(args) {
  const dry = !!args.flags['dry-run'];
  const rows = [];
  if (underTmp(SKILL_DIR) && !underTmp(TOOLS_HOME) && !args.flags.force) {
    fail(`拒建链接：技能本体在临时目录（${SKILL_DIR}），而编辑器配置根（${TOOLS_HOME}）是真实目录——`
      + '临时目录被清理后链接会变成死链。确认要建：kom install --link --force');
  }
  const self = (() => { try { return fs.realpathSync(SKILL_DIR); } catch { return path.resolve(SKILL_DIR); } })();
  for (const e of EDITOR_REGISTRY.filter(x => x.skillSub)) {
    const editorDir = path.join(TOOLS_HOME, e.dir);
    if (!exists(editorDir)) continue; // 没装这个编辑器，不建目录
    const target = path.join(editorDir, e.skillSub, 'keep-one-memory');
    if (exists(target)) {
      let real = null;
      try { real = fs.realpathSync(target); } catch { /* 读不到按「不指向本体」处理 */ }
      if (real && samePath(real, self)) rows.push({ name: e.name, state: 'linked', target });
      else rows.push({ name: e.name, state: 'occupied', target });
      continue;
    }
    if (dry) { rows.push({ name: e.name, state: 'would-link', target }); continue; }
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.symlinkSync(SKILL_DIR, target, process.platform === 'win32' ? 'junction' : 'dir');
      rows.push({ name: e.name, state: 'linked-now', target });
    } catch (err) {
      rows.push({ name: e.name, state: 'failed', target, reason: err && (err.code || err.message) });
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
    if (r.state === 'linked') ok(`${r.name}：技能链接已存在 → ${r.target}`);
    else if (r.state === 'linked-now') ok(`${r.name}：技能链接已建立 → ${r.target}`);
    else if (r.state === 'would-link') info(`${r.name}：将建立技能链接 → ${r.target}（--dry-run 未执行）`);
    else if (r.state === 'occupied') warn(`${r.name}：${r.target} 已存在但不指向本仓库，未覆盖——先自行移走再重跑（kom doctor 会比对拷贝漂移）`);
    else warn(`${r.name}：建链接失败（${r.reason}）→ ${r.target}`);
  }
  void dry;
}

export function cmdInstall(args) {
  const dry = !!args.flags['dry-run'];
  console.log('kom install — 一键接入（全局记忆层 + 编辑器指针 + 可选技能链接）');

  // 1) 预检：版本 / 本体完整性 / 路径回显。失败直接退出 1，不半途写一半。
  const major = nodeMajor();
  if (major < MIN_NODE_MAJOR) {
    fail(`Node 版本过低：当前 ${process.versions.node}，要求 ≥${MIN_NODE_MAJOR}（kom 用到 fs.rmSync / structuredClone 等 18+ 能力）`);
  }
  ok(`Node ${process.versions.node}（要求 ≥${MIN_NODE_MAJOR}）`);
  if (!exists(path.join(SKILL_DIR, 'scripts', 'kom.mjs'))) {
    fail(`技能本体不完整：${path.join(SKILL_DIR, 'scripts', 'kom.mjs')} 不存在——重新解压/克隆后再装`);
  }
  ok(`技能目录：${SKILL_DIR}`);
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
    cmdInit({ flags: { global: true, 'no-hook': true }, options: {} });
  }

  // 3) 可选：技能目录链接（--link）
  if (args.flags.link) {
    console.log('# 技能目录链接（--link）');
    printLinkRows(linkSkillDirs(args), dry);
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
