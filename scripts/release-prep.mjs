#!/usr/bin/env node
// release-prep.mjs — 发版前的机器准备（开发者手动跑，不进安装包）。
// 把最容易漏的手工步骤收进一个脚本：三处版本号（package.json / SKILL.md / SKILL.en.md）、
// CHANGELOG 的 `[未发布]` 并入新版本段并留新的空段、README / quickstart 里钉死的安装 tag、
// 以及质量闸记分。发布仓的 GitHub Release 由 tag push 触发的 Actions 工作流创建，不靠人记住。
//
// 用法：
//   node scripts/release-prep.mjs <version> [--note "<质量闸备注>"] [--dry-run] [--skip-quality] [--root <目录>]
//
// 退出码：0 = 成功（或预演通过）；1 = 校验不过（不写任何文件）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

function parseSemver(v) {
  return /^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : null;
}

function cmpSemver(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseArgs(argv) {
  const o = { version: '', note: '', dryRun: false, skipQuality: false, root: DEFAULT_ROOT };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--skip-quality') o.skipQuality = true;
    else if (a === '--note' || a === '--root') {
      const v = argv[++i];
      if (v === undefined || !v.trim() || v.startsWith('--')) fail(`${a} 需要一个值`);
      if (a === '--note') o.note = v;
      else o.root = path.resolve(v);
    } else if (a.startsWith('--note=')) o.note = a.slice(7);
    else if (a.startsWith('--root=')) o.root = path.resolve(a.slice(7));
    else if (a.startsWith('-')) fail(`未知参数 ${a}。合法：<version> / --note <备注> / --dry-run / --skip-quality / --root <目录>`);
    else if (!o.version) o.version = a.trim();
    else fail(`多余参数 ${a}`);
  }
  if (!o.version) fail('缺目标版本号。用法：node scripts/release-prep.mjs <version> [--note "..."] [--dry-run]');
  return o;
}

function readRequired(file, label) {
  if (!fs.existsSync(file)) fail(`${label}缺失：${file}`);
  return fs.readFileSync(file, 'utf8');
}

function replaceSkillVersion(text, target, label) {
  const re = /^(  version:\s*["']?)(\d+\.\d+\.\d+)(["']?\s*)$/m;
  const hits = text.match(new RegExp(re.source, 'gm')) || [];
  if (hits.length !== 1) fail(`${label} 里 version 行应恰好 1 处，实际 ${hits.length} 处`);
  return text.replace(re, `$1${target}$3`);
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  const root = o.root;
  const target = parseSemver(o.version);
  if (!target) fail(`版本号格式不对（要 x.y.z）：${o.version}`);

  const pkgFile = path.join(root, 'package.json');
  const pkgRaw = readRequired(pkgFile, 'package.json ');
  let pkg;
  try { pkg = JSON.parse(pkgRaw); } catch { fail('package.json 不是合法 JSON'); }
  const cur = parseSemver(String(pkg.version || ''));
  if (!cur) fail(`package.json 当前版本号不合法：${pkg.version}`);
  if (cmpSemver(target, cur) <= 0) fail(`目标版本 ${o.version} 必须高于当前版本 ${pkg.version}`);

  const skillZhFile = path.join(root, 'SKILL.md');
  const skillEnFile = path.join(root, 'SKILL.en.md');
  const skillZh = readRequired(skillZhFile, 'SKILL.md ');
  const skillEn = readRequired(skillEnFile, 'SKILL.en.md ');
  const verIn = (t) => (t.match(/^  version:\s*["']?(\d+\.\d+\.\d+)["']?\s*$/m) || [])[1] || '';
  if (verIn(skillZh) !== pkg.version || verIn(skillEn) !== pkg.version) {
    fail(`发版前版本号不一致：package.json=${pkg.version} SKILL.md=${verIn(skillZh)} SKILL.en.md=${verIn(skillEn)}（先把三处对齐再跑）`);
  }

  const changelogFile = path.join(root, 'CHANGELOG.md');
  const changelogRaw = readRequired(changelogFile, 'CHANGELOG.md ');
  const clEol = changelogRaw.includes('\r\n') ? '\r\n' : '\n';
  const cl = changelogRaw.replace(/\r\n/g, '\n');
  if (new RegExp(`^## ${o.version.replace(/\./g, '\\.')} — `, 'm').test(cl)) fail(`CHANGELOG 已存在 ${o.version} 版本段`);
  const head = /^## \[未发布\][ \t]*$/m.exec(cl);
  if (!head) fail('CHANGELOG 顶部缺少 `## [未发布]` 段');
  const afterHead = cl.slice(head.index + head[0].length);
  const nextIdx = afterHead.search(/^## /m);
  const body = (nextIdx === -1 ? afterHead : afterHead.slice(0, nextIdx)).trim();
  if (!body || body === '（暂无）') fail('CHANGELOG 的 `[未发布]` 段是空的——先把本批变更写进去再发版');
  if (!/^### (新增|变更|修复)\s*$/m.test(body)) fail('CHANGELOG 的 `[未发布]` 段缺 `### 新增 / 变更 / 修复` 分类');
  const restIdx = head.index + head[0].length + (nextIdx === -1 ? afterHead.length : nextIdx);
  const clNew = `${cl.slice(0, head.index)}## [未发布]\n\n（暂无）\n\n## ${o.version} — ${today()}\n\n${body}\n\n${cl.slice(restIdx)}`;

  const tagFiles = ['README.md', 'README.en.md', 'references/quickstart.md'].map(rel => ({ rel, file: path.join(root, ...rel.split('/')) }));
  const tagEdits = [];
  for (const { rel, file } of tagFiles) {
    const raw = readRequired(file, `${rel} `);
    let count = 0;
    const next = raw.replace(/(keep-one-memory[#@]v)(\d+\.\d+\.\d+)/g, (_, pre) => { count++; return `${pre}${o.version}`; });
    if (!count) fail(`${rel} 里没找到钉死的安装 tag（keep-one-memory#vX.Y.Z / keep-one-memory@vX.Y.Z）`);
    tagEdits.push({ rel, file, next, count });
  }

  if (o.dryRun) {
    console.log(`预演（未写盘）：`);
    console.log(`  版本 ${pkg.version} → ${o.version}：package.json / SKILL.md / SKILL.en.md`);
    console.log(`  CHANGELOG：[未发布] 并入 ${o.version} — ${today()}，顶部留新的空 [未发布]`);
    for (const e of tagEdits) console.log(`  ${e.rel}：${e.count} 处钉死 tag → v${o.version}`);
    if (!o.skipQuality) console.log(`  质量闸记分：scripts/quality-record.mjs --force（${o.note || `发版 ${o.version}`}）`);
    return;
  }

  pkg.version = o.version;
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  fs.writeFileSync(skillZhFile, replaceSkillVersion(skillZh, o.version, 'SKILL.md'));
  fs.writeFileSync(skillEnFile, replaceSkillVersion(skillEn, o.version, 'SKILL.en.md'));
  fs.writeFileSync(changelogFile, clNew.replace(/\n/g, clEol));
  for (const e of tagEdits) fs.writeFileSync(e.file, e.next);

  console.log(`✓ 版本号已改为 ${o.version}：package.json / SKILL.md / SKILL.en.md`);
  console.log(`✓ CHANGELOG：[未发布] 并入 ${o.version} — ${today()}，顶部留新的空 [未发布]`);
  for (const e of tagEdits) console.log(`✓ ${e.rel}：${e.count} 处钉死 tag 已同步 v${o.version}`);

  if (!o.skipQuality) {
    const qr = path.join(root, 'scripts', 'quality-record.mjs');
    if (!fs.existsSync(qr)) fail('找不到 scripts/quality-record.mjs；可加 --skip-quality');
    const r = spawnSync(process.execPath, [qr, '--force', '--note', o.note || `发版 ${o.version}`], { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) fail('质量闸记分失败（文件改动已落盘；修好后可手工补跑 quality-record 或回滚）');
  } else {
    console.log('· 已跳过质量闸记分（--skip-quality）');
  }

  console.log(`\n接下来：npm run check && npm test → node scripts/kom.mjs build → 提交推送开发仓 →`);
  console.log(`node scripts/export-release.mjs --out ../keep-one-memory-release --owner <owner> --force →`);
  console.log(`发布仓提交 + git tag v${o.version} + push（tag push 会触发 Release 工作流自动建 GitHub Release）`);
}

main();
