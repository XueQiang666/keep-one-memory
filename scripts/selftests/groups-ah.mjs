// groups-ah.mjs — 2026-12-03 发布准备（组 195）：开发设施不进安装包
// 背景：以前 scripts/ 下一把收全部 .mjs，自测、基准、语法检查、质量记分、发布导出都被装进
// dist/skill 与每个宿主的技能目录——使用者永远跑不到它们，却要跟着拷贝、比对、占磁盘。
// 白名单收窄后「哪一份算交付物」只有一个答案；这组把它钉死，防止将来新增的 dev 脚本悄悄混进去。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, kom, read, sandbox } from '../selftest-harness.mjs';

const DELIVERABLE_URL = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'deliverable.mjs')).href;

// 开发设施：维护这个仓库才需要，使用者跑不到
const DEV_PATHS = [
  'scripts/selftests/groups-a.mjs',
  'scripts/selftests/groups-ah.mjs',
  'scripts/selftests/fixtures/anything.mjs',
  'scripts/selftest.mjs',
  'scripts/selftest-harness.mjs',
  'scripts/selftest-groups.mjs',
  'scripts/bench-gate.mjs',
  'scripts/bench-convert.mjs',
  'scripts/bench-continuity.mjs',
  'scripts/semantic-bench.mjs',
  'scripts/check.mjs',
  'scripts/check-actions.mjs',
  'scripts/quality-record.mjs',
  'scripts/wrapup-stats.mjs',
  'scripts/export-release.mjs',
  'scripts/release-prep.mjs',
  'scripts/lib/bench.mjs',
  'scripts/lib/bloat.mjs',
];

// 运行时：宿主与使用者真正会调用的部分
const RUNTIME_PATHS = [
  'SKILL.md',
  'LICENSE',
  'config.defaults.json',
  'package.json',
  'scripts/kom.mjs',
  'scripts/lib/base.mjs',
  'scripts/lib/build-skill.mjs',
  'scripts/lib/deliverable.mjs',
  'references/command-reference.md',
  'templates/project/INDEX.md',
  'templates/github/kom-memory-check.yml',
];

// 仓库文件：从来就不算交付物
const REPO_PATHS = [
  'README.md',
  'README.en.md',
  'CHANGELOG.md',
  '.mailmap',
  'action.yml',
  'docs/quality/history.jsonl',
  '.scratch/archive/x.md',
  '.keep-memory/INDEX.md',
  'research/whatever.md',
];

function runModule(s, code) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
}

function G195() {
  group('发布准备：开发设施不进安装包');

  const s = sandbox({ git: true });

  // ① 纯函数口径：dev 前缀判定的行为边界（逐个路径，而不是只看总数）
  const mod = runModule(s, `const m = await import(${JSON.stringify(DELIVERABLE_URL)});`
    + `const dev = ${JSON.stringify(DEV_PATHS)}; const run = ${JSON.stringify(RUNTIME_PATHS)}; const repo = ${JSON.stringify(REPO_PATHS)};`
    + `console.log(JSON.stringify({ dev: dev.map(r => [r, m.isDeliverable(r), m.isDevOnlyDeliverable(r)]),`
    + ` prefixes: m.DEV_ONLY_PREFIXES,`
    + ` run: run.map(r => [r, m.isDeliverable(r)]), repo: repo.map(r => [r, m.isDeliverable(r)]) }));`);
  assert('195 白名单模块可加载', mod.status === 0, mod.stderr);
  const parsed = JSON.parse(mod.stdout);

  for (const [rel, isDel, isDev] of parsed.dev) {
    assert(`195 dev 不是交付物：${rel}`, isDel === false, String(isDel));
    assert(`195 dev 被前缀判定认出：${rel}`, isDev === true, String(isDev));
  }
  for (const [rel, isDel] of parsed.run) assert(`195 运行时是交付物：${rel}`, isDel === true, String(isDel));
  for (const [rel, isDel] of parsed.repo) assert(`195 仓库文件不是交付物：${rel}`, isDel === false, String(isDel));

  // ② 前缀判定而非逐个列名：将来新增的 selftests/ 文件必须自动排除
  assert('195 未登记的 selftests 文件也排除',
    parsed.dev.some(([rel, , isDev]) => rel === 'scripts/selftests/fixtures/anything.mjs' && isDev === true),
    '未登记路径没被判成 dev');

  // ③ 行为级：仓库里真实的交付物清单不含任何 dev 路径
  const listed = runModule(s, `const m = await import(${JSON.stringify(DELIVERABLE_URL)});`
    + `console.log(JSON.stringify(m.listDeliverables(${JSON.stringify(KOM_DIR_FOR_TEST)})));`);
  assert('195 清单模块可加载', listed.status === 0, listed.stderr);
  const files = JSON.parse(listed.stdout);
  const leaked = files.filter(rel => rel.startsWith('scripts/selftests/') || rel.startsWith('scripts/selftest')
    || ['scripts/bench-gate.mjs', 'scripts/bench-convert.mjs', 'scripts/bench-continuity.mjs', 'scripts/semantic-bench.mjs', 'scripts/check.mjs',
      'scripts/quality-record.mjs', 'scripts/wrapup-stats.mjs', 'scripts/export-release.mjs', 'scripts/release-prep.mjs',
      'scripts/lib/bench.mjs', 'scripts/lib/bloat.mjs'].includes(rel));
  assert('195 仓库交付物清单不含 dev 文件', leaked.length === 0, leaked.slice(0, 5).join('、'));
  assert('195 清单含运行时入口', files.includes('scripts/kom.mjs'), '');
  assert('195 清单含 LICENSE', files.includes('LICENSE'), '');
  assert('195 清单不含仓库文档',
    !files.includes('README.md') && !files.includes('CHANGELOG.md') && !files.some(r => r.startsWith('docs/')), '');

  // ④ 端到端：构建出的安装包里也没有 dev 文件（dist 是宿主要装的那一份）
  const env = { KOM_DIST_DIR: path.join(s.dir, 'dist') };
  const built = kom(['build'], s, { env });
  assert('195 构建成功', built.code === 0, built.out + built.err);
  const distSkill = path.join(env.KOM_DIST_DIR, 'skill');
  const devInDist = DEV_PATHS.filter(rel => fs.existsSync(path.join(distSkill, ...rel.split('/'))));
  assert('195 安装包不含 dev 文件', devInDist.length === 0, devInDist.slice(0, 5).join('、'));
  assert('195 安装包不含 selftests 目录', !fs.existsSync(path.join(distSkill, 'scripts', 'selftests')), '');
  const meta = JSON.parse(read(path.join(env.KOM_DIST_DIR, 'skill.manifest.json')) || 'null');
  assert('195 清单文件数与交付物清单一致', !!meta && meta.count === files.length,
    `${meta && meta.count} vs ${files.length}`);
  assert('195 安装包含 LICENSE', fs.existsSync(path.join(distSkill, 'LICENSE')), '');
  assert('195 安装包 LICENSE 与仓库一致',
    read(path.join(distSkill, 'LICENSE')) === read(path.join(KOM_DIR_FOR_TEST, 'LICENSE')), '');

  // ⑤ npm 打包白名单（B6）：package.json files 的正/负向模式覆盖运行时、排除全部 dev 设施
  {
    const pkg = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'package.json')) || '{}');
    const patterns = Array.isArray(pkg.files) ? pkg.files : [];
    const globToRe = (p) => {
      const body = p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
      return new RegExp(`^${body}${p.endsWith('/') ? '.*' : ''}$`);
    };
    const pos = patterns.filter(p => !p.startsWith('!')).map(globToRe);
    const neg = patterns.filter(p => p.startsWith('!')).map(p => globToRe(p.slice(1)));
    const included = (rel) => pos.some(re => re.test(rel)) && !neg.some(re => re.test(rel));
    for (const rel of DEV_PATHS) assert(`195 npm 打包排除 dev：${rel}`, !included(rel), rel);
    assert('195 npm 打包自动排除新增 selftests 文件', !included('scripts/selftests/fixtures/new-case.mjs'), '');
    // 守卫与交付物白名单同一份前缀：每个 DEV_ONLY_PREFIXES 对应的未登记新文件也必须被排除
    for (const p of parsed.prefixes || []) {
      const probe = p.endsWith('/') ? `${p}new-prefix-probe.mjs`
        : p.endsWith('.mjs') ? p : `${p}-new-probe.mjs`;
      assert(`195 npm 打包排除 dev 前缀 ${p}`, !included(probe), probe);
    }
    const notPacked = files.filter(rel => !included(rel));
    assert('195 npm 打包白名单覆盖全部运行时交付物', notPacked.length === 0, notPacked.slice(0, 5).join('、'));
    const ex = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'export-release.mjs')) || '';
    assert('195 export-release 复用交付白名单判定',
      ex.includes('isDevOnlyDeliverable') && !ex.includes("'scripts/selftests/'"), 'export-release 未复用单点前缀');
  }

  // ⑥ 发布导出 fail-closed：缺 LICENSE 非零退出并指名文件，且不清空上一次导出；LICENSE 在位时计数与现状一致
  {
    const listed = runModule(s, `const m = await import(${JSON.stringify(DELIVERABLE_URL)});`
      + `console.log(JSON.stringify(m.listDeliverables(${JSON.stringify(KOM_DIR_FOR_TEST)})));`);
    const deliverables = JSON.parse(listed.stdout || '[]');
    assert('195 导出夹具：交付物清单非空', deliverables.length > 100, String(deliverables.length));
    const fake = path.join(s.dir, 'relrepo');
    const copyRel = (rel, from = rel) => {
      const to = path.join(fake, ...rel.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(KOM_DIR_FOR_TEST, ...from.split('/')), to);
    };
    for (const rel of deliverables) copyRel(rel);
    for (const rel of ['SKILL.en.md', 'README.md', 'README.en.md', 'CHANGELOG.md', 'action.yml', '.gitattributes']) copyRel(rel);
    copyRel('.github/workflows/ci.yml', 'docs/release/ci.yml');
    copyRel('.github/workflows/release.yml', 'docs/release/release.yml');
    copyRel('docs/release/ci.yml');
    copyRel('docs/release/release.yml');
    copyRel('scripts/export-release.mjs');
    fs.cpSync(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib'), path.join(fake, 'scripts', 'lib'), { recursive: true });
    const exPath = path.join(fake, 'scripts', 'export-release.mjs');
    const out = path.join(s.dir, 'relout');
    const runEx = (args) => spawnSync(process.execPath, [exPath, ...args], { cwd: s.dir, encoding: 'utf8' });
    const good = runEx(['--out', out, '--no-verify']);
    assert('195 导出（LICENSE 在位）成功', good.status === 0, `${good.stdout}${good.stderr}`);
    const marker = JSON.parse(read(path.join(out, '.kom-release.json')) || '{}');
    assert('195 导出计数 = 交付物 + 发布文件 + .gitignore',
      marker.count === deliverables.length + 8 + 1, `count=${marker.count} 交付物=${deliverables.length}`);
    assert('195 导出目录含 LICENSE', fs.existsSync(path.join(out, 'LICENSE')), '');
    fs.unlinkSync(path.join(fake, 'LICENSE'));
    const sentinel = path.join(out, 'prev-export-keep.txt');
    fs.writeFileSync(sentinel, 'keep');
    const bad = runEx(['--out', out, '--force', '--no-verify']);
    const badOut = `${bad.stdout}${bad.stderr}`;
    assert('195 缺 LICENSE 导出非零退出并指名 LICENSE', bad.status !== 0 && badOut.includes('LICENSE') && /缺失/.test(badOut), badOut);
    assert('195 缺 LICENSE 导出不清空上一次导出',
      fs.existsSync(sentinel) && read(sentinel) === 'keep' && fs.existsSync(path.join(out, 'SKILL.md')), badOut);
  }
}

export const groups = [
  { n: 195, fn: G195 },
];
