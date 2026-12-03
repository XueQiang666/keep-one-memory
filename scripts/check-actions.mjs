#!/usr/bin/env node
/**
 * check-actions.mjs — 校验仓库里钉死的 action commit SHA 真实存在。
 *
 * 为什么需要它：2026-12-03 首次推 GitHub 时 CI 全红，六个 job 全部卡在 “Set up job”，
 * 报错 `Unable to resolve action actions/setup-node@49933ea5…`。原因是 0.0.84 起
 * `.github/workflows/ci.yml` 里那个 SHA 就是错的（写成了 `…8642cc1e84…`，真实是
 * `…8642d1e84…`，中间两位颠倒）。自测组 104 只断言“形如 40 位十六进制”，
 * 形似而非真实，于是 129 项语法检查、4049 条自测全绿，远端一跑就死。
 *
 * 口径：
 *   - 默认（CI 用）只做离线比对——`uses:` 里的每个 `owner/repo@sha` 必须出现在
 *     `.github/actions-lock.json` 中，未登记即失败。离线保证 CI 不依赖外网与 API 配额。
 *   - `--refresh` 才联网：逐条问 GitHub API 这个 commit 是否存在，存在则写回锁文件。
 *     这是“信任锚”的更新入口，只在人工确认后跑一次。
 *
 * 用法：
 *   node scripts/check-actions.mjs            # 离线比对（CI 默认）
 *   node scripts/check-actions.mjs --refresh  # 联网核对并更新锁文件
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// `--root <dir>`：在别的仓库/沙箱里跑同一套校验（自测需要可注入的根，否则只能对着本仓
// 的真实工作流断言，既测不了引号形态也改不了夹具）。
function resolveRoot(argv) {
  const i = argv.indexOf('--root');
  if (i < 0) return DEFAULT_ROOT;
  const v = argv[i + 1];
  if (v === undefined || !v.trim() || v.startsWith('--')) {
    console.error('✗ --root 需要一个目录');
    process.exit(1);
  }
  return path.resolve(v);
}
const ROOT = resolveRoot(process.argv.slice(2));
const LOCK = path.join(ROOT, '.github', 'actions-lock.json');
const SHA_RE = /^[0-9a-f]{40}$/;

// 扫描面：主 CI、发布仓 CI 模板、工作流模板、composite action 自身。
const SCAN = [
  path.join('.github', 'workflows'),
  path.join('docs', 'release'),
  path.join('templates'),
  'action.yml',
];

function walk(p, out = []) {
  const abs = path.join(ROOT, p);
  if (!fs.existsSync(abs)) return out;
  const st = fs.statSync(abs);
  if (st.isFile()) {
    if (/\.ya?ml$/.test(p)) out.push(p);
    return out;
  }
  for (const name of fs.readdirSync(abs).sort()) out.push(...walk(path.join(p, name), []));
  return out;
}

function readLock() {
  if (!fs.existsSync(LOCK)) return {};
  try {
    return JSON.parse(fs.readFileSync(LOCK, 'utf8')).actions || {};
  } catch {
    return {};
  }
}

// 只认 `uses: owner/repo@ref`；`./local-action` 与 docker:// 不参与。
// YAML 允许给值加引号（`uses: "actions/checkout@<sha>"`），不认引号会让该 action 整条漏出
// 校验面——校验器自己漏检比被校验的错更危险，所以引号两种都收。ref 遇到空白/引号/`#` 即止，
// 行尾注释不会被算进 SHA（否则会被误报成「未钉 40 位」）。
// 行首注释（`# uses: ...`）由 `^\s*(?:-\s*)?uses:` 天然排除：`#` 不在允许前缀内。
const USES_RE = /^\s*(?:-\s*)?uses:\s*["']?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([^"'\s#]+)["']?/gm;

function pinsIn(file) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const hits = [];
  for (const m of text.matchAll(USES_RE)) hits.push({ file, action: m[1], ref: m[2] });
  return hits;
}

async function verifyOnline(pins) {
  const map = readLock();
  // 同一 action@sha 会出现在主 CI、发布仓 CI、模板三处，联网只问一次。
  const uniq = new Map();
  for (const p of pins) uniq.set(`${p.action}@${p.ref}`, p);
  let bad = 0;
  for (const p of uniq.values()) {
    const url = `https://api.github.com/repos/${p.action}/commits/${p.ref}`;
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': 'kom-check-actions', Accept: 'application/vnd.github+json' },
      });
      if (!r.ok) {
        console.error(`✗ 无法解析：${p.action}@${p.ref}（HTTP ${r.status}）`);
        bad++;
        continue;
      }
      (map[p.action] ||= {})[p.ref] = new Date().toISOString().slice(0, 10);
      console.log(`✓ ${p.action}@${p.ref} 存在`);
    } catch (e) {
      console.error(`✗ 网络失败：${p.action}@${p.ref} · ${e.message}`);
      bad++;
    }
  }
  if (bad === 0) {
    fs.mkdirSync(path.dirname(LOCK), { recursive: true });
    fs.writeFileSync(LOCK, `${JSON.stringify({ schema: 1, actions: map }, null, 2)}\n`, 'utf8');
    console.log(`锁文件已更新：${path.relative(ROOT, LOCK)}（${Object.keys(map).length} 个 action）`);
  } else {
    console.error('✗ 有无法解析的 action，锁文件保持原样未写');
  }
  return bad;
}

async function main() {
  const refresh = process.argv.includes('--refresh');
  const files = SCAN.flatMap((p) => walk(p));
  const pins = files.flatMap(pinsIn);
  if (pins.length === 0) {
    console.error('✗ 没扫到任何 action 引用——扫描面可能写错了');
    process.exit(1);
  }

  if (refresh) {
    const bad = await verifyOnline(pins);
    if (bad) process.exit(1);
    return;
  }

  const lock = readLock();
  const problems = [];
  for (const p of pins) {
    if (!SHA_RE.test(p.ref)) {
      problems.push(`${p.file}: ${p.action}@${p.ref} 未钉成 40 位 commit SHA`);
      continue;
    }
    if (!lock[p.action] || !lock[p.action][p.ref]) {
      problems.push(`${p.file}: ${p.action}@${p.ref} 不在锁文件里（确认无误后跑 --refresh 登记）`);
    }
  }

  const unique = new Set(pins.map((p) => `${p.action}@${p.ref}`));
  if (problems.length) {
    for (const s of problems) console.error(`✗ ${s}`);
    console.error(`\n✗ action SHA 校验失败：${problems.length} 处问题`);
    process.exit(1);
  }
  console.log(`✓ action SHA 校验通过：${unique.size} 个钉死的 action 全部在锁文件内`);
}

await main();
