#!/usr/bin/env node
// export-release.mjs — 导出「纯 skill 发布目录」（开发者手动跑，CI 不跑；本身也不进安装包）
//
// 为什么要它：本仓库同时是「技能本体」和「开发工地」——docs/、.scratch/、.keep-memory/、
// research/、自测与基准脚本都在这里。宿主真正需要的只有交付物那 112 个文件。
// 直接把整仓推到 GitHub，使用者克隆下来会看到一半是维护记录与测试代码。
//
// 做法：以交付物白名单（scripts/lib/deliverable.mjs，构建 dist/skill 的同一份口径）为唯一来源，
// 再补一小组发布专用文件（README / CHANGELOG / action.yml / CI / .gitattributes；LICENSE 已进交付白名单，不再单独补）。
// 白名单之外的目录一律不看——不是「拷贝后删掉」，而是「根本不在清单里」，所以不存在漏删。
//
// 用法：
//   node scripts/export-release.mjs                       # 导出到 <仓库同级>/<仓库名>-release
//   node scripts/export-release.mjs --out D:\path\to\rel  # 指定目录
//   node scripts/export-release.mjs --owner <属主>         # 顺手替换 README/模板里的 <owner>
//   node scripts/export-release.mjs --force               # 覆盖上一次导出（只认带标记的目录）
//   node scripts/export-release.mjs --no-verify           # 跳过导出后的构建与体检自检
//
// 退出码：0 = 导出成功且自检通过；1 = 失败（含自检不过）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { SKILL_DIR, fail, info, ok, readText, removeTreeSafe, warn, writeText } from './lib/base.mjs';
import { isWithinDir, resolveRealPath } from './lib/io.mjs';
import { isDevOnlyDeliverable, listDeliverables } from './lib/deliverable.mjs';

const MARKER = '.kom-release.json';

// 发布专用文件：交付物白名单之外、但发布仓库需要的部分（LICENSE 已在交付物白名单内，不再列此）。
// 每一条都必须真实存在（缺了就报错，不静默跳过）——发布目录少一个文件是事故。
// 必须存在的根交付物：白名单扫描只收「存在的」文件，缺了不会报错；发布目录少一个许可文本是事故。
// 校验放在取得交付清单之后、清空旧导出之前（fail-closed），只列根交付物、不改白名单、不回到重复登记。
const REQUIRED_DELIVERABLES = ['LICENSE'];
const RELEASE_FILES = [
  { rel: 'SKILL.en.md' },
  { rel: 'README.md', transform: 'readme-zh' },
  { rel: 'README.en.md', transform: 'readme-en' },
  { rel: 'CHANGELOG.md' },
  { rel: 'action.yml' },
  // 发布仓库的 CI 与开发仓库不同：那里没有自测与基准脚本，只验「装得上、装得对」。
  { from: 'docs/release/ci.yml', rel: '.github/workflows/ci.yml' },
  // tag push 自动建 GitHub Release（读 CHANGELOG 版本段作 notes 并设为 Latest），不靠人手补。
  { from: 'docs/release/release.yml', rel: '.github/workflows/release.yml' },
  // 发布仓含 templates/hooks/*.sh：Windows 用户 clone 时 autocrlf 会转成 CRLF，
  // 装进 git hooks 后执行报「bad interpreter」。行尾约束必须随仓库走。
  { rel: '.gitattributes' },
];

// 发布目录里生成、但不入库的文件。导出标记也在其中：它只服务于「覆盖上一次导出」的判断，
// 不该出现在使用者的 git 历史里。
const RELEASE_GITIGNORE = [
  '# 发布仓库的本地产物（构建缓存 / CI 全局层 / 导出标记）',
  '/dist/',
  '/.ci-kom-home/',
  `/${MARKER}`,
  '',
].join('\n');

function parseArgs(argv) {
  const o = { out: '', owner: '', force: false, verify: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') o.force = true;
    else if (a === '--no-verify') o.verify = false;
    else if (a === '--out' || a === '--owner') {
      const key = a.slice(2);
      const v = argv[++i];
      if (v === undefined || !v.trim() || v.startsWith('--')) fail(`--${key} 需要一个值`);
      o[key] = v;
    } else if (a.startsWith('--out=')) o.out = a.slice(6);
    else if (a.startsWith('--owner=')) o.owner = a.slice(8);
    else fail(`未知参数 ${a}。合法：--out <目录> / --owner <属主> / --force / --no-verify`);
  }
  return o;
}

function repoVersion() {
  try { return JSON.parse(readText(path.join(SKILL_DIR, 'package.json')) || '{}').version || ''; }
  catch { return ''; }
}

function gitHead() {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: SKILL_DIR, encoding: 'utf8' });
  return r.status === 0 ? (r.stdout || '').trim() : '';
}

function gitDirty() {
  const r = spawnSync('git', ['status', '--porcelain'], { cwd: SKILL_DIR, encoding: 'utf8' });
  return r.status === 0 ? (r.stdout || '').trim().length > 0 : false;
}

// ---------- 文本变换 ----------
// 发布仓库里没有自测与基准脚本，README 的「开发与自测」整节会把使用者引到不存在的命令上。
// 这里按分区标题切掉，而不是正则零散删行：README 结构一改就报错，不会静默漏删。
function cutSection(text, fromHead, toHead, label) {
  const a = text.indexOf(fromHead);
  const b = text.indexOf(toHead);
  if (a < 0 || b < 0 || b < a) throw new Error(`README 结构与预期不符：找不到「${fromHead}」到「${toHead}」（${label}）`);
  return text.slice(0, a) + text.slice(b);
}

function syncPinnedTags(text, version) {
  return version ? text.replace(/(keep-one-memory[#@]v)\d+\.\d+\.\d+/g, `$1${version}`) : text;
}

function transformReadme(text, lang) {
  const cut = lang === 'zh'
    ? cutSection(text, '## 开发与自测', '## 文档', 'zh')
    : cutSection(text, '## Development', '## Docs', 'en');
  // 文档列表里那句「组 104 守卫」是维护者的自测约定，发布仓库没有自测组。
  // 目录（Contents）里指向被切掉两节的锚点一并摘掉，不留死链。
  const stripNav = lang === 'zh'
    ? (s) => s.replace(/\[开发与自测\]\(#开发与自测\)\s*·\s*/g, '').replace(/\[发布\]\(#发布\)\s*·\s*/g, '')
    : (s) => s.replace(/\[Development\]\(#development\)\s*·\s*/g, '').replace(/\[Release\]\(#release\)\s*·\s*/g, '');
  const pinned = stripNav(cut)
    .replace(/\n*（与 SKILL\.md 同版本，组 104 守卫）/g, '')
    .replace(/\n*\(same version as SKILL\.md, guarded by group 104\)/g, '');
  // 发布仓的安装示例 tag 始终跟当前版本走：dev 侧由组 102 V8 守卫把关，这里再兜一层，
  // 即使开发仓 README 漏改，导出的入口也不会教人装旧版。
  return syncPinnedTags(pinned, repoVersion());
}

// 发布仓库的 package.json 只保留使用者能跑的脚本：check / test / quality:record 指向的
// 文件不在交付物白名单里，留着就是必然失败的入口。
// private 必须去掉：npm 从 git 安装/打包时 private 会挡住 npx github:<owner>/<repo> 的常规流程；
// bin / files 原样保留（npx 靠 bin 启动引导器，files 限制 npm pack 只带运行时文件）。
function transformPackageJson(text) {
  const pkg = JSON.parse(text);
  const keep = {};
  for (const [k, v] of Object.entries(pkg.scripts || {})) if (k === 'doctor') keep[k] = v;
  pkg.scripts = keep;
  delete pkg.private;
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

// --owner 只该替换“引用位”，不该把旁边的说明文字一起改歪。说明句里提到 <owner> 的那半句
// 在替换后就成了废话（“把某账号换成实际属主”），所以先整段摘掉再替换。
const OWNER_HINT_PATTERNS = [
  [/`<owner>` 换成实际仓库属主，/g, ''],
  [/Replace `<owner>` with the actual repository owner and /g, 'Replace '],
  [/把 <owner> 换成托管本仓库的账号\/组织。/g, '把 `<sha>` 换成该版本的 40 位 commit SHA。'],
];

function applyOwner(text, owner) {
  if (!owner) return text;
  let out = text;
  for (const [re, to] of OWNER_HINT_PATTERNS) out = out.replace(re, to);
  return out.split('<owner>').join(owner);
}

// 导出目录护栏与真实路径比较：目标可能尚不存在，沿最近存在的祖先解析真实路径后再比，
// 否则 out 本身或父目录是链接时字面路径比较会被绕过。
function main() {
  const o = parseArgs(process.argv.slice(2));
  const repoName = path.basename(SKILL_DIR);
  const out = path.resolve(o.out || path.join(path.dirname(SKILL_DIR), `${repoName}-release`));

  // 发布目录不能落在仓库内部，也不能是仓库的祖先/本体：那样它会被本仓 git 看见、被体检扫到，
  // 更糟的是覆盖清理（--force）会把仓库本体与同级目录一起删掉。两侧都按真实路径比较。
  const realSkill = resolveRealPath(SKILL_DIR);
  const realOut = resolveRealPath(out);
  if (isWithinDir(realSkill, realOut)) {
    fail(`导出目录不能在仓库内部：${out}\n  发布目录只该放交付物，混进仓库树会被 git 与体检扫到；换个仓库外的路径`);
  }
  if (isWithinDir(realOut, realSkill)) {
    fail(`导出目录不能是仓库的上级或本体：${out}\n  覆盖清理会连仓库本体与同级目录一起删掉；换一个与仓库平级的独立目录`);
  }

  // 覆盖保护：只覆盖「上一次导出的目录」（带标记）。手滑指到用户目录时不该删东西。
  let existed = false;
  if (fs.existsSync(out)) {
    const entries = fs.readdirSync(out);
    if (entries.length) {
      const marked = fs.existsSync(path.join(out, MARKER));
      if (!marked) fail(`目标目录非空且不是上一次的导出（缺 ${MARKER}）：${out}\n  拒绝覆盖。确认要清空请手动处理，或换一个目录`);
      if (!o.force) fail(`目标目录已存在上一次导出：${out}\n  加 --force 覆盖，或换一个目录`);
      existed = true;
    }
  }

  const version = repoVersion();
  const deliverables = listDeliverables(SKILL_DIR);
  const missingDeliverables = REQUIRED_DELIVERABLES.filter(rel => !deliverables.includes(rel));
  if (missingDeliverables.length) {
    fail(`交付物缺失：${missingDeliverables.join('、')}（白名单扫描会跳过缺失文件；发布目录少一个许可文本是事故）\n  未清空上一次导出：${out}`);
  }
  const head = gitHead();
  const dirty = gitDirty();

  // 重导出时保留 .git：发布目录本身就是个 git 仓（首次导出后 git init 过），
  // 整目录 rm 会连版本历史一起删掉，下次提交就成了孤儿仓。
  if (existed) {
    for (const name of fs.readdirSync(out)) {
      if (name === '.git') continue;
      removeTreeSafe(path.join(out, name));
    }
  }
  fs.mkdirSync(out, { recursive: true });

  // ① 交付物：与 kom build 同一份白名单，逐个拷贝（不含 dev 设施）
  for (const rel of deliverables) {
    const to = path.join(out, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    let body = readText(path.join(SKILL_DIR, ...rel.split('/')));
    if (body == null) fail(`交付物不可读：${rel}`);
    if (rel === 'package.json') body = transformPackageJson(body);
    else if (rel === 'references/quickstart.md') body = syncPinnedTags(body, version);
    else if (o.owner) body = applyOwner(body, o.owner);
    writeText(to, body);
  }

  // ② 发布专用文件
  for (const f of RELEASE_FILES) {
    const src = path.join(SKILL_DIR, ...(f.from || f.rel).split('/'));
    const raw = readText(src);
    if (raw == null) fail(`发布文件缺失或不可读：${f.from || f.rel}`);
    let body = raw;
    if (f.transform === 'readme-zh') body = transformReadme(body, 'zh');
    else if (f.transform === 'readme-en') body = transformReadme(body, 'en');
    body = applyOwner(body, o.owner);
    const to = path.join(out, ...f.rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    writeText(to, body);
  }

  // ③ 生成 .gitignore 与导出标记
  writeText(path.join(out, '.gitignore'), RELEASE_GITIGNORE);

  // ④ 落地前自查：发布目录里不该出现任何开发设施路径。
  // dev 设施判定直接复用交付物白名单的同一份前缀（单点来源），这里只列仓库侧路径。
  const banned = ['docs/', '.scratch/', '.keep-memory/', 'research/', '.mailmap', '.github/ISSUE_TEMPLATE'];
  const leaked = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (isDevOnlyDeliverable(r) || banned.some(b => r === b || r.startsWith(b))) leaked.push(r);
    }
  };
  walk(out, '');
  if (leaked.length) fail(`发布目录混进了开发内容：${leaked.slice(0, 6).join('、')}${leaked.length > 6 ? ' …' : ''}`);

  const count = deliverables.length + RELEASE_FILES.length + 1; // + .gitignore
  writeText(path.join(out, MARKER), `${JSON.stringify({
    schema: 1, version, exportedAt: new Date().toISOString(), sourceCommit: head, sourceDirty: dirty, count,
  }, null, 2)}\n`);

  ok(`已导出发布目录：${out}`);
  info(`版本 v${version || '?'} · ${count} 个文件（交付物 ${deliverables.length} + 发布文件 ${RELEASE_FILES.length} + .gitignore）`);
  info(`来源提交 ${head || '（非 git 仓库）'}${dirty ? ' · 工作区有未提交改动（导出的是工作区现状）' : ''}`);
  if (o.owner) info(`已把 <owner> 替换为 ${o.owner}`);
  if (dirty) warn('工作区不干净：发布前建议先提交，否则导出内容无法用 commit 复现');

  if (!o.verify) {
    info('已跳过自检（--no-verify）');
    return;
  }
  verify(out);
}

// 自检：发布目录必须能独立构建、构建产物与源码一致、干净环境体检通过。
// 这三条正是发布仓库 CI 跑的东西，本地先跑一遍，别等 push 上去才发现缺文件。
function verify(out) {
  const env = { ...process.env, KOM_HOME: path.join(os.tmpdir(), `kom-release-home-${process.pid}`) };
  fs.mkdirSync(env.KOM_HOME, { recursive: true });
  for (const f of ['profile.md', 'coding-style.md', 'toolchain.md', 'projects.md']) {
    fs.writeFileSync(path.join(env.KOM_HOME, f), `# ${f}\n`);
  }
  env.KOM_TOOLS_HOME = path.join(os.tmpdir(), `kom-release-tools-${process.pid}`);
  fs.mkdirSync(env.KOM_TOOLS_HOME, { recursive: true });

  const run = (args) => spawnSync(process.execPath, [path.join(out, 'scripts', 'kom.mjs'), ...args], {
    cwd: out, encoding: 'utf8', env,
  });
  try {
    const build = run(['build']);
    if (build.status !== 0) fail(`发布目录构建失败：\n${build.stdout || ''}${build.stderr || ''}`);
    const check = run(['build', '--check']);
    if (check.status !== 0) fail(`发布目录 build --check 未通过：\n${check.stdout || ''}${check.stderr || ''}`);
    const doctor = run(['doctor']);
    if (doctor.status !== 0) fail(`发布目录体检未通过：\n${doctor.stdout || ''}${doctor.stderr || ''}`);
    ok('自检通过：构建 / 安装包一致性 / 干净环境体检');
  } finally {
    for (const d of [env.KOM_HOME, env.KOM_TOOLS_HOME]) {
      try { removeTreeSafe(d); } catch { /* 临时目录清不掉无妨 */ }
    }
    // 构建产物是本地缓存，不属于发布内容
    try { removeTreeSafe(path.join(out, 'dist')); } catch { /* 同上 */ }
  }
}

try {
  main();
} catch (e) {
  fail(e && e.message ? e.message : String(e));
}
