#!/usr/bin/env node
// cli.mjs — npx 引导器：把技能自举到稳定位置，再从稳定副本执行 kom。
//
// 为什么不能原地跑：npx github:owner/repo 会把包解到 ~/.npm/_npx/<hash>/ 并可能回收。
// 指针块与钩子命令里写的是绝对路径，指向缓存 = 装完当场可用、几天后静默失效。
// 所以这里先做原子复制（只拷交付物）到 ~/.agents/skills/keep-one-memory，
// 再 spawn 稳定副本自己的 scripts/kom.mjs；后面的指针 / 链接 / 钩子全部以稳定路径为准。
//
// 用法：
//   npx -y github:owner/keep-one-memory#v0.0.127                    # 默认：安装（--link --hook）
//   npx -y github:owner/keep-one-memory#v0.0.127 --dry-run          # 只预演
//   npx -y github:owner/keep-one-memory#v0.0.127 --no-hook          # 不装会话钩子
//   npx -y github:owner/keep-one-memory#v0.0.127 --no-console       # 首装后不自动打开控制台
//   npx -y github:owner/keep-one-memory#v0.0.127 doctor             # 自举后转交任意 kom 子命令
//
// 环境变量：
//   KOM_SKILL_HOME  覆盖稳定落点（默认 <TOOLS_HOME>/.agents/skills/keep-one-memory；测试用）
//   KOM_TOOLS_HOME  编辑器配置根（默认用户主目录，与 kom 同口径）

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { SKILL_DIR, TOOLS_HOME, agentsSkillTarget, realOrResolve } from './lib/base.mjs';
import { compareSkillCopies, copyDeliverablesAtomically, sameVersionNotice } from './lib/deliverable.mjs';
import { shouldAutoConsole } from './lib/args.mjs';

const argv = process.argv.slice(2);

function version() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'package.json'), 'utf8'));
    return pkg.version || 'unknown';
  } catch { return 'unknown'; }
}

function help() {
  console.log(`keep-one-memory ${version()} — npx 引导器
  npx -y github:XueQiang666/<repo>#<tag>            安装到 ~/.agents/skills/keep-one-memory
                                                （--link 技能接入 + --hook 会话钩子 + 全局指针）
  npx -y github:XueQiang666/<repo>#<tag> --dry-run  只预演，不写盘
  npx -y github:XueQiang666/<repo>#<tag> --no-hook  不装会话钩子
  npx -y github:XueQiang666/<repo>#<tag> --no-console  首装后不自动打开控制台
  npx -y github:XueQiang666/<repo>#<tag> <命令…>    自举后转交任意 kom 子命令（如 doctor / recall）
环境变量：KOM_HOME（记忆层）/ KOM_TOOLS_HOME（编辑器配置根）/ KOM_SKILL_HOME（稳定落点）`);
}

if (argv.includes('--help') || argv.includes('-h') || argv[0] === 'help') {
  help();
  process.exit(0);
}
if (argv.includes('--version') || argv.includes('-v')) {
  console.log(version());
  process.exit(0);
}

const stable = process.env.KOM_SKILL_HOME
  ? path.resolve(process.env.KOM_SKILL_HOME)
  : agentsSkillTarget(TOOLS_HOME);

// 显式给了 kom 子命令（install 以外）时，整串参数原样转交，不再按引导器的开关白名单解析。
const firstPositional = argv.find(a => !a.startsWith('-'));
const passthroughMode = !!firstPositional && firstPositional !== 'install';

// 允许的开关：其余一律拒绝，避免 --no-hok 这类拼错被静默忽略。
const ALLOWED = new Set(['--dry-run', '--force', '--no-hook', '--no-console']);
const installArgs = [];
const unknown = [];
let noHook = false;
let noConsole = false;
let dry = false;
if (!passthroughMode) {
  for (const a of argv) {
    if (a.startsWith('--')) {
      if (!ALLOWED.has(a)) { unknown.push(a); continue; }
      if (a === '--no-hook') noHook = true;
      else if (a === '--no-console') noConsole = true;
      else if (a === '--dry-run') dry = true;
      else installArgs.push(a);
    } else if (a !== 'install') {
      unknown.push(a);
    }
  }
}
if (unknown.length) {
  console.error(`✗ 未知参数 ${unknown.join(' ')}；支持：--dry-run --force --no-hook --no-console（其余请直接给 kom 子命令）`);
  process.exit(1);
}

const alreadyStable = realOrResolve(SKILL_DIR) === realOrResolve(stable);
const readOnly = process.env.KOM_READ_ONLY === '1';
// 首装判据要在自举前取：npx 每次都在缓存目录里跑，alreadyStable 恒为 false，不能用来判断“首次”。
const firstInstall = !dry && !readOnly && !fs.existsSync(path.join(stable, 'scripts', 'kom.mjs'));
if (!alreadyStable && !dry && !readOnly) {
  // 稳定副本与当前来源同版本但内容不同：先说清差异，再覆盖（版本分不出先后，差异要摆到明处）
  const notice = sameVersionNotice(stable, compareSkillCopies(SKILL_DIR, stable));
  if (notice) console.log(`  ${notice}`);
  try {
    copyDeliverablesAtomically(SKILL_DIR, stable, { force: installArgs.includes('--force') });
    console.log(`✓ 已自举到稳定位置：${stable}（v${version()}）`);
  } catch (err) {
    console.error(`✗ 自举失败：${err && (err.message || err.code) || err}`);
    console.error(`  源：${SKILL_DIR}`);
    console.error(`  目标：${stable}`);
    process.exit(1);
  }
} else if (!alreadyStable) {
  console.log(`  ${readOnly ? 'KOM_READ_ONLY=1' : '--dry-run'}：将自举到 ${stable}（未写入）`);
}

// 只读模式不写盘：稳定副本已存在就直接用它（否则 doctor 会把稳定指针误报成「指向旧副本」）。
const useStable = alreadyStable
  || (!alreadyStable && !dry && !readOnly)
  || (readOnly && fs.existsSync(path.join(stable, 'scripts', 'kom.mjs')));
const kom = path.join(useStable ? stable : SKILL_DIR, 'scripts', 'kom.mjs');
if (!fs.existsSync(kom)) {
  console.error(`✗ 稳定副本不完整：${kom} 不存在`);
  process.exit(1);
}

// 默认动作是安装；显式给其他子命令（doctor / recall …）时原样转交。
const childArgs = passthroughMode
  ? argv
  : ['install', '--link', ...(noHook ? [] : ['--hook']), ...(dry ? ['--dry-run'] : []), ...installArgs];

const r = spawnSync(process.execPath, [kom, ...childArgs], {
  cwd: process.cwd(),
  stdio: 'inherit',
  env: { ...process.env, KOM_BOOTSTRAPPED: '1' },
});
if (r.error) {
  console.error(`✗ 执行稳定副本失败：${r.error.message}`);
  process.exit(1);
}

// 首装收尾：终端可交互时直接把控制台拉起来（装完就能看宿主状态与变更计划）。
// 只在安装成功、首次自举、TTY 下触发；控制台是前台进程，Ctrl+C 停止，不驻留后台。
const tty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
if (!passthroughMode && r.status === 0 && shouldAutoConsole({ firstInstall, dry, readOnly, noConsole, tty })) {
  console.log('# 首次安装完成：正在打开控制台（Ctrl+C 停止；以后用 kom console 单独启动）');
  spawnSync(process.execPath, [kom, 'console'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: { ...process.env, KOM_BOOTSTRAPPED: '1' },
  });
}
process.exit(r.status == null ? 1 : r.status);
