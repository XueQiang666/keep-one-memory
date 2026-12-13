// term-noise.mjs — 缺词候选的噪声判定（RC-02）
//
// 为什么不继续加长 reflect.stopwords：停用词表是**手工枚举的封闭集**，而噪声源
// （命令名 / 扩展名 / 分支名 / 项目名 / 记忆层文件名）是随项目变化、可机械派生的**开放集**。
// 用封闭集挡开放集永远追不上——本仓实测缺词候选前 15 名全是噪声（check/kom/mjs/doctor/hook…），
// 而 cap 恰好是 15，真术语被整批挤出榜外。
//
// 这里全部从**环境事实**派生，每类都有可复核的来源，且派生失败只降级不报错
// （取不到 git / 无 package.json / 无 projects.md 时该类跳过，绝不让 reflect 挂）。
// 只读：不写文件、不取锁（与 reflect-read-extra 同一纪律，见 groups-u 组 117）。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BATCH_SWITCHES, CMD_SWITCHES } from './args.mjs';
import { readText } from './base.mjs';
import { gitRun } from './git.mjs';
import { registryRows } from './registry-read.mjs';

// CLI 入口基名（kom）：从本文件位置反推 scripts/kom.mjs，不依赖 process.argv
// （自测里 argv[1] 是 selftest，按 argv 取会把入口名判错）。
const ENTRY_NAME = path.basename(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'kom.mjs'),
  '.mjs',
);

// 文件后缀采集：记忆层递归 2 层、项目根 1 层（够拿到 scripts/*.mjs 与根下 md/json）。
// 预算上限防止在大仓库上把 reflect 拖慢；node_modules / .git 直接跳过。
const EXT_BUDGET = 600;
function collectExts(dir, depth, out, budget) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of entries) {
    if (budget.n <= 0) return;
    if (d.name === 'node_modules' || d.name === '.git') continue;
    if (d.isDirectory()) {
      if (depth > 0) collectExts(path.join(dir, d.name), depth - 1, out, budget);
      continue;
    }
    budget.n--;
    const ext = path.extname(d.name).slice(1).toLowerCase();
    // 只收形如后缀的（md/json/mjs/yml），避免把 `.gitignore`、`.env.local` 之类切出怪词
    if (ext && /^[a-z0-9]{1,8}$/.test(ext)) out.add(ext);
  }
}

// 记忆层文件名：INDEX / decisions / glossary / open-loops…（带与不带后缀两种写法都是噪声源）
function collectMemFiles(dir, depth, out) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of entries) {
    if (d.name === 'local') continue; // 个人层（日志/账本）不是术语来源
    if (d.isDirectory()) {
      if (depth > 0) collectMemFiles(path.join(dir, d.name), depth - 1, out);
      continue;
    }
    const base = path.basename(d.name, path.extname(d.name));
    if (base && /^[A-Za-z][A-Za-z0-9_-]{1,}$/.test(base)) {
      out.add(base.toLowerCase());
      out.add(base.toLowerCase().replace(/[-_]/g, ''));
    }
  }
}

// git 事实：子命令表 / 分支与远程引用名。任一探测失败都只是少一类排除，不报错。
function gitFacts(root) {
  const out = { available: false, subs: [], refs: [], names: [] };
  // `--list-cmds` 是 git 内部列举命令，比解析 `git help -a` 稳定且快（输出每行一个子命令）
  const subs = gitRun(root, ['--list-cmds=main,others,alias']);
  if (subs === null) return out;
  out.available = true;
  for (const line of subs.split(/\r?\n/)) {
    const t = line.trim();
    if (/^[a-z][a-z0-9-]{1,}$/.test(t)) out.subs.push(t);
  }
  const branches = gitRun(root, ['branch', '-a', '--format=%(refname:short)']);
  if (branches) {
    for (const line of branches.split(/\r?\n/)) {
      const t = line.trim().replace(/^remotes\//, '');
      if (!t) continue;
      out.refs.push(t);
      // 取末段：`origin/master` → `master`、`origin/HEAD` → `HEAD`（日报里常直接写短名）
      const tail = t.split('/').pop();
      if (tail && tail !== t) out.refs.push(tail);
    }
  }
  const remotes = gitRun(root, ['remote']);
  if (remotes) {
    for (const line of remotes.split(/\r?\n/)) if (line.trim()) out.refs.push(line.trim());
  }
  const url = gitRun(root, ['remote', 'get-url', 'origin']);
  if (url) {
    const tail = path.basename(url.trim().replace(/\/+$/, ''), '.git');
    if (tail) out.names.push(tail);
  }
  return out;
}

// 构建排除集：一次 reflect 只建一次，之后逐词查表（不重复跑 git / 不重复扫目录）。
export function buildNoiseRules(proj) {
  const cmd = new Set();
  for (const k of Object.keys(CMD_SWITCHES)) cmd.add(k.toLowerCase());
  for (const k of Object.keys(BATCH_SWITCHES)) cmd.add(k.toLowerCase());
  if (ENTRY_NAME) cmd.add(ENTRY_NAME.toLowerCase());

  const ext = new Set();
  const budget = { n: EXT_BUDGET };
  collectExts(proj.memDir, 2, ext, budget);
  collectExts(proj.root, 1, ext, budget);

  const projectNames = new Set();
  const base = path.basename(proj.root).toLowerCase();
  if (base) projectNames.add(base);
  // 登记册里的项目名（GLOBAL_HOME 未初始化时 registryRows 返回空，不抛）
  try {
    for (const row of registryRows()) {
      for (const field of [row.name, row.remote]) {
        const v = String(field || '').trim().toLowerCase();
        if (!v) continue;
        projectNames.add(v);
        const tail = v.split(/[/\\:]/).filter(Boolean).pop();
        if (tail) projectNames.add(tail.replace(/\.git$/, ''));
      }
    }
  } catch { /* 无全局层：只用目录名 */ }
  try {
    const pkg = JSON.parse(readText(path.join(proj.root, 'package.json')) || '{}');
    if (pkg.name) projectNames.add(String(pkg.name).replace(/^@[^/]+\//, '').toLowerCase());
    // npm scripts 的键是本仓被反复敲的命令（check / test / doctor），日报里出现最多也最没有术语价值。
    // 按 : _ - 切段：`test:serial` 在日报里会被切成 test 与 serial 两个 token，整串登记拦不到。
    for (const key of Object.keys(pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {})) {
      for (const seg of String(key).toLowerCase().split(/[:_-]+/)) {
        if (seg.length >= 2) cmd.add(seg);
      }
    }
  } catch { /* 无 package.json 或非法 JSON：跳过 */ }

  const ref = new Set();
  const git = gitFacts(proj.root);
  if (git.available) {
    // git 本身能被探测到 ⟹ 它是本仓工具链的一部分（日报里的 `git xxx` 不该进术语表）
    cmd.add('git');
    for (const s of git.subs) cmd.add(s);
  }
  for (const r of git.refs) ref.add(r.toLowerCase());
  for (const n of git.names) projectNames.add(n.toLowerCase());

  const memfile = new Set();
  collectMemFiles(proj.memDir, 3, memfile);

  return { cmd, ext, ref, proj: projectNames, memfile };
}

// 判定一个候选词是否为噪声。返回规则名（用于「跳过 <词>：<规则>」与过滤统计），非噪声返回 null。
// form.dotOnly：该词在全部日报里**只以 `.<词>` 形态出现**（如 `.mjs`）——按扩展名处理，
// 不依赖外部后缀表，直接由被扫描文本本身给出事实。
export function classifyNoise(token, rules, form = {}) {
  const t = String(token).toLowerCase();
  if (rules.cmd.has(t)) return 'cmd';
  if (rules.ext.has(t)) return 'ext';
  if (form.dotOnly) return 'ext';
  if (rules.ref.has(t)) return 'ref';
  if (rules.proj.has(t)) return 'proj';
  if (rules.memfile.has(t)) return 'memfile';
  return null;
}

// 规则名 → 报告里的中文标签（顺序即报告里的展示顺序）
export const NOISE_LABELS = {
  cmd: '命令名',
  ext: '扩展名',
  ref: '分支/远程名',
  proj: '项目名',
  memfile: '记忆层文件名',
};
