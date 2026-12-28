// 批四～批六修复卡（2026-11-18-04）：CR-6 只读层归属表 / CR-7 两两内核压测 /
// CR-8 usage 阈值单点 / CR-9 去 shell / CR-10 真 kill 注入 / CR-11 flaky 重试。
// 从 groups-e 拆出：组 46 的架构块接近 60KB 上限，守卫本体留在调用侧，表与断言独立成组。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { KOM, KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { batchTransition } from '../lib/batch.mjs';
import { markWriter, runRegistryPath } from '../lib/memory.mjs';
import { SEARCH_MAX_SHOWN, SEARCH_PER_FILE_SHOWN, SEARCH_SNIPPET_LIMIT, SEARCH_STDOUT_LIMIT } from '../lib/search.mjs';

// ---------- 组 117：只读层归属表（CR-6）----------
// AF-1 的「禁边」只拦已知走法；这里改成表：读侧模块的全量依赖边逐条登记，多一条就红。
// 表外不等于错，等于「没人裁定过」——新依赖先登记再合入。
function G117() {
  group('架构：只读层归属表（依赖白名单）');

  const libDir = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
  const libSource = (f) => read(path.join(libDir, f)) || '';
  const all = fs.readdirSync(libDir).filter(f => f.endsWith('.mjs'));
  const edgesOf = (mod) => [...new Set([...libSource(`${mod}.mjs`).matchAll(/from\s+['"]\.\/([a-z-]+)\.mjs['"]/g)].map(m => m[1]))];

  // 读侧模块 → 允许的依赖（不含自身）。内容必须与本模块实际 import 边全等，拼错也红。
  const READ_LAYER = {
    recall: ['args', 'base', 'batch-state', 'capture', 'config', 'cross', 'date', 'decisions-read', 'drift', 'git', 'handoff-read', 'hits', 'health', 'injection', 'io', 'learned', 'limits', 'logs',
      'markdown', 'memory', 'memory-stats', 'metrics', 'paths', 'pending', 'pitfalls-read', 'prefs', 'presented', 'project', 'reflect-read', 'registry-read', 'scale',
      'report', 'search', 'stale', 'timeliness', 'wire', 'wrapup'],
    injection: ['limits'],
    // 会话交接只读面（阶段 1）：recall/boot 开场注入一行指针 + handoff check 只读校验；只读、不依赖写侧
    'handoff-read': ['base', 'config', 'defense', 'injection', 'markdown', 'project'],
    // 决策条目只读解析（卡 03）：recall 最近决策注入 / drift 锚点共用；只依赖 markdown 与 runtime（cmpStr 叶子）
    'decisions-read': ['markdown', 'runtime'],
    health: ['base', 'config', 'jsonl', 'lock'],
    receipts: ['base', 'config', 'memory', 'pending'],
    'registry-read': ['base', 'markdown', 'platform', 'stack'],
    stack: ['base'],
    search: ['args', 'base', 'config', 'defense', 'diagnostics', 'engine', 'injection', 'io', 'markdown', 'memory', 'metrics', 'misses', 'normalize', 'paths', 'presented', 'project', 'registry-read', 'tokenize'],
    defense: ['base'],
    improve: ['base', 'config', 'deploy-inspect', 'health', 'learned', 'metrics', 'project', 'reflect-read', 'reflect-read-extra'],
    bench: ['base', 'metrics', 'project', 'reflect-read', 'search'],
    // 开发压测：quantile / sizeText 单点在 scale.mjs（方向 bloat → scale，scale 有生产依赖，不得反向）
    bloat: ['base', 'jsonl', 'lock', 'project', 'scale', 'search'],
    'reflect-read': ['base', 'candidates', 'config', 'markdown', 'metrics', 'misses', 'normalize', 'state'],
    // RT-4：接力棒漂移检查（status/doctor 共用）。只读——不写接力棒，只报告。
    drift: ['base', 'batch-state', 'config', 'decisions-read', 'git', 'markdown', 'reflect-read'],
    // 卡 03：待沉淀坑候选检测器复用踩坑库只读解析与登记册技术栈（只读面）
    'reflect-read-extra': ['base', 'candidates', 'config', 'learned', 'markdown', 'normalize', 'pitfalls-read', 'reflect-read', 'registry-read', 'term-noise'],
    // RC-02：缺词噪声判定。全部从环境事实派生（命令表 / 文件后缀 / git 子命令与引用名 / 项目名 / 记忆层文件名），
    // 派生失败只降级不报错；只读面，无写侧调用。
    'term-noise': ['args', 'base', 'git', 'registry-read'],
    cross: ['base', 'candidates', 'config', 'entries', 'markdown', 'pairwise', 'prefs', 'project', 'registry-read', 'text-sim'],
    hits: ['base', 'engine', 'health', 'jsonl', 'markdown', 'paths', 'project', 'search'],
    // 观测账本落盘（engine/hits）要进尽力而为锁（E1/E2）——写侧依赖显式登记，不再靠「表外不问」
    engine: ['base', 'health', 'jsonl'],
    scale: ['base', 'jsonl', 'lock', 'memory', 'pairwise', 'project', 'search', 'text-sim'],
    wrapup: ['base', 'git', 'markdown', 'memory', 'state'],
    lifecycle: ['base', 'config', 'markdown', 'metrics', 'presented', 'project'],
    timeliness: ['base', 'config', 'markdown', 'prefs'],
    // 踩坑库只读面（卡 02）：解析 / 范围匹配 / 速查与复核判定；写命令与 recall 共用同一份
    'pitfalls-read': ['base', 'git', 'markdown', 'registry-read'],
    team: ['base', 'git', 'paths', 'project', 'text-sim'],
  };
  // 只用于报错时点名「这条边通向哪一侧」；放行判定只看白名单
  const WRITE_LAYER = new Set(['memory', 'lock', 'loops', 'registry', 'wire', 'batch', 'batch-state', 'config',
    'tidy', 'global-tidy', 'reflect', 'capture', 'init', 'install', 'hooks', 'harvest', 'ui', 'boot', 'jsonl']);

  const missingMods = Object.keys(READ_LAYER).filter(m => !all.includes(`${m}.mjs`));
  assert('只读层模块均存在', missingMods.length === 0, missingMods.join(','));
  const dead = [];
  for (const [m, allow] of Object.entries(READ_LAYER)) {
    for (const d of allow) if (!all.includes(`${d}.mjs`)) dead.push(`${m} → ${d}`);
  }
  assert('只读层白名单模块名均存在（防守卫拼错空转）', dead.length === 0, dead.join('；'));
  assert('只读层白名单采集非空', Object.values(READ_LAYER).reduce((n, a) => n + a.length, 0) > 0);

  const problems = [];
  for (const [m, allow] of Object.entries(READ_LAYER)) {
    for (const d of edgesOf(m)) {
      if (allow.includes(d)) continue;
      problems.push(`${m}.mjs → ${d}.mjs（${WRITE_LAYER.has(d) ? '写命令层' : '未登记模块'}）`);
    }
  }
  assert('读侧模块无白名单外依赖边', problems.length === 0, problems.join('；'));

  // 白名单也不许虚胖：登记了却已不存在的边只提示不判红（可为下一版预留）
  const staleEdges = [];
  for (const [m, allow] of Object.entries(READ_LAYER)) {
    const deps = edgesOf(m);
    for (const d of allow) if (!deps.includes(d)) staleEdges.push(`${m} → ${d}`);
  }
  if (staleEdges.length) console.log(`  ! 只读层白名单有 ${staleEdges.length} 条暂未使用的边：${staleEdges.slice(0, 6).join('、')}`);

  // import 白名单拦不到「经 base 写出」：只读面模块里不得出现写侧调用
  const WRITE_CALL_RE = /\b(lockForCommand|withBestEffortLock|appendLog|setFocus|writeText|writeDismissedAt|markWriter)\s*\(/;
  for (const m of ['reflect-read', 'reflect-read-extra']) {
    assert(`${m} 不含写侧调用`, !WRITE_CALL_RE.test(libSource(`${m}.mjs`)));
  }
  assert('improve/bench 走只读面而非 reflect 写侧',
    !/from\s+['"]\.\/reflect\.mjs['"]/.test(libSource('improve.mjs'))
    && !/from\s+['"]\.\/reflect\.mjs['"]/.test(libSource('bench.mjs')));
  const rowDefs = all.filter(f => /\b(?:export\s+)?const\s+isRow\s*=/.test(libSource(f)));
  assert('登记册行判定保持单点', rowDefs.length === 1 && rowDefs[0] === 'registry-read.mjs', rowDefs.join('、'));
}

// ---------- 组 118：规模护栏——两两内核压测与超限降级（CR-7 / F-26）----------
function G118() {
  group('规模护栏：两两内核压测与超限降级（CR-7）');

  // 压测档：三档 + 斜率判定；JSON 机读
  {
    const s = sandbox({});
    const r = kom(['bench', '--pairwise', '100,200,400'], s);
    const rows = (r.out.match(/^\s+\d+\s+\d+\s+\d+\s*$/gm) || []).length;
    assert('pairwise 压测三档输出', r.code === 0 && rows === 3, `code=${r.code} rows=${rows} ${r.out}${r.err}`);
    assertIncludes('pairwise 输出斜率判定', r.out, '斜率判定');
    const j = kom(['bench', '--pairwise', '100,200', '--json'], s);
    let o = null;
    try { o = JSON.parse(j.out); } catch { /* 下面断言报 */ }
    assert('pairwise JSON 可解析且含两档与斜率', j.code === 0 && !!o && o.kind === 'pairwise'
      && Array.isArray(o.sizes) && o.sizes.length === 2 && o.slope && typeof o.slope.crossRatio === 'number',
      String(j.out).slice(0, 160));
  }

  // 口径互斥：--pairwise 不得与 --scale / --from 混用
  {
    const s = sandbox({});
    const r = kom(['bench', '--pairwise', '100', '--scale', '100'], s);
    assert('pairwise 与 scale 互斥', r.code !== 0 && /不能与/.test(r.err + r.out), r.err || r.out);
  }

  // 跨项目聚类超限：两项目 6 条条目，cap=1 → 已截断 5 条
  {
    const s1 = sandbox({ name: 'p1' });
    const s2 = sandbox({ name: 'p2' });
    kom(['init', '--global'], s1);
    kom(['init'], s1);
    kom(['init'], s2, { home: s1.home });
    const entries = [
      '- 统一使用 pnpm 管理依赖，禁止 npm 混用',
      '- 提交信息中文，分支用 feat/fix 前缀',
      '- 新增组件必须同目录放样式文件',
    ];
    for (const s of [s1, s2]) {
      const p = path.join(MEM(s), 'conventions.md');
      write(p, `${read(p)}\n${entries.join('\n')}\n`);
    }
    const base = kom(['status', '--cross'], s1);
    assert('默认上限不截断（未触发降级提示）', base.code === 0 && !base.out.includes('已截断'), base.out);
    const set = kom(['config', 'set', 'cross.pairwiseMaxEntries', '1', '--basis', '自测：验证降级计数'], s1);
    assert('cap 可被项目配置覆盖', set.code === 0, set.err || set.out);
    const r = kom(['status', '--cross'], s1);
    assert('跨项目聚类超限输出「已截断 5 条」', r.code === 0 && r.out.includes('已截断 5 条'), r.out);
    assertIncludes('降级提示带上限与调大方式', r.out, 'cross.pairwiseMaxEntries');
  }

  // 全局并条超限：4 条带日期条目，cap=1 → 已截断 3 条
  {
    const s = sandbox({});
    kom(['init', '--global'], s);
    kom(['init'], s);
    const p = path.join(s.home, 'profile.md');
    const extra = [1, 2, 3, 4].map(i => `- ${TODAY} · 偏好 ${i}：先看证据再下结论，记录 ${i}。出处：自测`).join('\n');
    write(p, `${read(p)}\n${extra}\n`);
    const base = kom(['tidy', '--global', '--dry-run'], s);
    assert('全局并条默认不截断', base.code === 0 && !base.out.includes('已截断'), base.out + base.err);
    kom(['config', 'set', 'cross.pairwiseMaxEntries', '1', '--basis', '自测：验证并条降级计数'], s);
    const r = kom(['tidy', '--global', '--dry-run'], s);
    assert('全局并条超限输出「已截断 3 条」', r.code === 0 && r.out.includes('已截断 3 条'), r.out + r.err);
  }
}

// ---------- 组 119：usage 阈值接回单点（CR-8）----------
function G119() {
  group('usage 阈值接回单点（CR-8）');

  const s = sandbox({});
  const r = kom(['--help'], s);
  assert('help 退出 0', r.code === 0, r.err);
  const defs = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'config.defaults.json'))).params;
  const pairs = [
    ['usage 检索最多条数单点', `最多${SEARCH_MAX_SHOWN}条`],
    ['usage 每文件条数单点', `每文件${SEARCH_PER_FILE_SHOWN}条`],
    ['usage 片段码点单点', `片段${SEARCH_SNIPPET_LIMIT}码点`],
    ['usage 总输出字节单点', `总输出${SEARCH_STDOUT_LIMIT}字节`],
    ['usage 注入条数单点', `前 ${defs['budget.nextInjectItems'].value} 条`],
    ['usage 接力棒硬预算单点', `棒超 ${defs['budget.loopsHardKB'].value}KB`],
    ['usage 日志单日预算单点', `单日 >${defs['budget.logDailyCapKB'].value}KB`],
    ['usage 日志总量预算单点', `>${defs['budget.logTotalKB'].value}KB`],
  ];
  for (const [name, needle] of pairs) assertIncludes(name, r.out, needle);
  const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs'));
  assert('usage 不再手写检索阈值', !/最多20条|每文件5条|片段800码点|总输出12000码点/.test(src));
  assert('usage 不再手写预算字面量', !/单日 >16KB|总量 >512KB|棒超 14KB|前 12 条/.test(src));
}

// ---------- 组 120：openFile 去 shell 拼接（CR-9）----------
function G120() {
  group('openFile 去 shell 拼接（CR-9）');

  const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'ui.mjs'));
  const platformSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'platform.mjs')) || '';
  assert('ui 不再使用 shell:true', !/shell:\s*true/.test(src));
  assert('Windows 打开走 explorer 参数数组',
    /spawn\(cmd, argv,/.test(src) && /explorer\.exe/.test(platformSrc) && /openTarget\('file', p\)/.test(src));
  assert('路径不再拼进命令串', !/"\$\{p\}"/.test(src));
}

// ---------- 组 121：真 kill 注入（CR-10）----------
function G121() {
  group('真 kill 注入：半状态可检测、start 幂等自愈（CR-10）');

  const s = sandbox({ git: true });
  kom(['init'], s);
  kom(['batch', 'new', '崩溃注入'], s);
  // 两张卡：先正常收掉 F0，让焦点留下「F0 ✅ → 下一步 F1」水位——半状态判定只认 batch 写过的水印形态
  kom(['batch', 'add', 'F0', '卡零'], s);
  kom(['batch', 'add', 'F1', '卡一'], s);
  kom(['recall'], s);
  kom(['batch', 'start', 'F0'], s);
  kom(['batch', 'done', 'F0'], s);
  kom(['recall'], s);
  const k = kom(['batch', 'start', 'F1'], s, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'batch-after-card-save' } });
  const bDir = path.join(MEM(s), 'batches');
  const batchFile = fs.readdirSync(bDir).find(f => f.endsWith('-崩溃注入.md'));
  const batchText = read(path.join(bDir, batchFile || ''));
  // Windows 的 self-SIGKILL 不报 signal（退出码 1），故以「卡已置 ~、焦点未推进」为硬证据
  assert('注入 kill 后卡已在途（写卡已落盘）', k.code !== 0 && /- \[~\] F1/.test(batchText), `${k.code} ${k.err} ${batchText.slice(0, 100)}`);
  const st = kom(['status', '--metrics'], s);
  assert('半状态可检测（点名卡与补水位）', st.out.includes('批次半状态') && st.out.includes('F1'), st.out.slice(0, 300));
  const heal = kom(['batch', 'start', 'F1'], s);
  assert('重跑 start 幂等补水位', heal.code === 0 && heal.out.includes('已重推焦点水位'), heal.out + heal.err);
  const onlyFault = kom(['batch', 'start', 'F1'], s, { env: { KOM_SELFTEST: '', KOM_SELFTEST_FAULT: 'batch-after-card-save' } });
  assert('双闸：只给 FAULT 不触发', onlyFault.code === 0, onlyFault.err || onlyFault.out);
  const onlySelf = kom(['batch', 'start', 'F1'], s, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: '' } });
  assert('双闸：只给 SELFTEST 不触发', onlySelf.code === 0, onlySelf.err || onlySelf.out);

  // R7-11：batch 事务回滚把全局 run 登记中心一并还原——action 内 setFocus→markWriter→
  // writeRunEntry 会写它，不回滚的话已回滚写入的“跨 worktree 在场”信号残留最长 10 分钟。
  {
    const proj = { root: s.proj, memDir: MEM(s) };
    const runFile = runRegistryPath(proj);
    assert('R7-11 run 登记落点可解析（git 仓库）', !!runFile, String(runFile));
    const b = { file: path.join(MEM(s), 'batches', 'r711.md') };
    let threw = false;
    try {
      batchTransition(proj, b, 'start', () => {
        markWriter(proj, 'batch', 'memory'); // 模拟 setFocus 内的写者登记（写全局 run 登记）
        throw new Error('注入：登记后的失败');
      });
    } catch { threw = true; }
    assert('R7-11 action 抛错走回滚分支', threw);
    assert('R7-11 回滚移除本次写入的 run 登记（原无登记文件）', !fs.existsSync(runFile), read(runFile) || '');
    const foreign = { host: os.hostname(), worktree: path.join(s.dir, 'other-wt'), branch: '-', pid: process.pid, ts: Date.now(), cmd: 'focus', kind: 'memory', focus: '' };
    fs.mkdirSync(path.dirname(runFile), { recursive: true });
    write(runFile, JSON.stringify({ entries: [foreign] }));
    try { batchTransition(proj, b, 'start', () => { markWriter(proj, 'batch', 'memory'); throw new Error('注入'); }); } catch { /* 回滚分支 */ }
    const after = JSON.parse(read(runFile) || '{}');
    assert('R7-11 回滚保留他 worktree 条目且移除本次写入',
      Array.isArray(after.entries) && after.entries.length === 1 && after.entries[0].worktree !== s.proj,
      JSON.stringify(after));
  }
}

// ---------- 组 122：flaky 重试与现场采集（CR-11）----------
function G122() {
  group('自测器：flaky 重试与现场采集（CR-11）');

  const selftest = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftest.mjs');
  const runNested = (env) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-flaky-'));
    const res = path.join(root, 'r.json');
    const r = spawnSync(process.execPath, [selftest], {
      cwd: KOM_DIR_FOR_TEST,
      encoding: 'utf8',
      env: { ...process.env, KOM_SELFTEST_ROOT: root, KOM_SELFTEST_GROUPS: '117', KOM_SELFTEST_RESULT: res, ...env },
    });
    let j = null;
    try { j = JSON.parse(read(res)); } catch { /* 下面断言报 */ }
    return { r, j, root };
  };

  const once = runNested({ KOM_SELFTEST_FLAKY_ONCE: '117' });
  assert('一次性失败：重试通过后整体退出 0', once.r.status === 0 && !!once.j && once.j.fail === 0,
    `${once.r.status} ${String(once.r.stderr).slice(-200)}`);
  assert('flaky 记录含组号 / 现场路径 / 首跑尾巴',
    !!once.j && Array.isArray(once.j.flaky) && once.j.flaky.length === 1
    && once.j.flaky[0].group === 117 && !!once.j.flaky[0].sandbox
    && String(once.j.flaky[0].tail).includes('模拟组 117'),
    JSON.stringify(once.j && once.j.flaky).slice(0, 200));

  const always = runNested({ KOM_SELFTEST_FLAKY_ALWAYS: '117' });
  assert('持续失败：重试一次仍红', always.r.status !== 0 && !!always.j && always.j.fail > 0, String(always.r.status));
  assert('持续失败不产生 flaky 记录', !!always.j && Array.isArray(always.j.flaky) && always.j.flaky.length === 0);

  // 负向探针：关掉重试后，同一次模拟 flake 必须照常判红（重试不是装饰）
  const off = runNested({ KOM_SELFTEST_FLAKY_ONCE: '117', KOM_SELFTEST_NO_RETRY: '1' });
  assert('关掉重试：模拟 flake 必须红', off.r.status !== 0 && !!off.j && off.j.fail > 0, String(off.r.status));

  for (const x of [once, always, off]) {
    try { fs.rmSync(x.root, { recursive: true, force: true }); } catch { /* 尽力而为 */ }
  }
}

// ---------- 组 123：冷记忆不把归档/声明类文件判冷（CR-12）----------
// owners.md 与两个归档天生不会被 hit: 引用：前者只在 kom merge 报告与 doctor --team 按需读，
// 后者是机械转存的旧接力棒（永不删、不进开场加载）。旧实现只排除 INDEX/open-loops，
// 且 owners.md 模板 618B 已过 512B 门槛——新建项目一 init 就报冷，属设计性误报。
function G123() {
  group('冷记忆不把归档/声明类文件判冷（CR-12）');

  const pad = (n) => `${'- 2026-11-01 · 条目：'.padEnd(20, 'x')}${'填充'.repeat(n)}\n`;
  // 每条 pad(200) 约 1.2KB，确保撑过 COLD_MIN_BYTES（512B）——否则断言会因体积不达标而空转

  // 新建项目：init 自带 owners.md 模板（618B，已过 512B 门槛），status 不得报它冷
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const ownersSz = fs.statSync(path.join(MEM(s), 'owners.md')).size;
    assert('CR-12 前置：owners.md 模板已过冷记忆门槛', ownersSz >= 512, String(ownersSz));
    // 制造一次命中，否则 status 走「近 30 天无记录」分支、冷记忆根本不打印
    fs.appendFileSync(path.join(MEM(s), 'decisions.md'), `\n${pad(40)}`);
    kom(['log', '按 hit: .keep-memory/decisions.md:3 执行', '--note'], s);
    const st = kom(['status', '--metrics'], s);
    const out = st.out + st.err;
    const coldLine = out.split('\n').filter(l => l.includes('冷记忆')).join('\n');
    assert('CR-12 新建项目不因 owners.md 报冷', !coldLine.includes('owners.md'), coldLine || out);
    assert('CR-12 真冷知识文件仍照报', coldLine.includes('decisions.md') || coldLine.includes('glossary.md'), coldLine);
  }

  // 归档文件：超过门槛且零引用，也不判冷；真冷的知识文件必须同场出现（防「一律不报」空转）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops-archive.md'), `# 接力棒归档\n\n${pad(200)}`);
    write(path.join(MEM(s), 'decisions-archive.md'), `# 决策归档\n\n${pad(200)}`);
    write(path.join(MEM(s), 'glossary.md'), `# 术语\n\n${pad(200)}`);
    fs.appendFileSync(path.join(MEM(s), 'decisions.md'), `\n${pad(40)}`);
    kom(['log', '按 hit: .keep-memory/decisions.md:3 执行', '--note'], s);
    const st = kom(['status', '--metrics'], s);
    const coldLine = (st.out + st.err).split('\n').filter(l => l.includes('冷记忆')).join('\n');
    assert('CR-12 接力棒归档不判冷', !coldLine.includes('open-loops-archive.md'), coldLine);
    assert('CR-12 决策归档不判冷', !coldLine.includes('decisions-archive.md'), coldLine);
    assert('CR-12 同场仍报真冷文件', coldLine.includes('glossary.md'), coldLine);
  }

  // 源码守卫：排除集合由 paths.mjs 单点提供，不在 hits.mjs 里散写文件名字面量
  {
    const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'hits.mjs')) || '';
    const pathsSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'paths.mjs')) || '';
    assert('CR-12 hits 从 paths 引入归档/声明常量',
      /from\s+['"]\.\/paths\.mjs['"]/.test(src) && /ARCHIVE_FILE/.test(src) && /OWNERS_FILE/.test(src), src.slice(0, 900));
    assert('CR-12 owners.md 常量单点在 paths.mjs', /export const OWNERS_FILE = 'owners\.md'/.test(pathsSrc), pathsSrc);
    assert('CR-12 team 复用 paths 的 OWNERS_FILE（不再自行定义）',
      !/export const OWNERS_FILE = 'owners\.md'/.test(read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'team.mjs')) || ''));
  }
}

// ---------- 组 124：引擎侧消费账（glossary 扩展真被用上时记账）----------
// 显式命中（hits.jsonl）记「agent 引用过这条记忆」；engine.jsonl 记「引擎自己读了这个文件并据此改了结果」。
// 没有这一档时，glossary.md 每次 search 都被 expandKeywords 读、却永远进不了命中账，会被判成冷记忆——
// 那是代理失真，不是过期。两本账分列（CR-12 同一理由：口径不同不合并）。
function G124() {
  group('引擎侧消费账：glossary 扩展真被用上时记账');

  const pad = (n) => `${'- 2026-11-01 · 条目：'.padEnd(20, 'x')}${'填充'.repeat(n)}\n`;
  const engineFile = (s) => path.join(MEM(s), 'local', 'reflect', 'engine.jsonl');
  const engineLines = (s) => {
    const raw = read(engineFile(s)) || '';
    return raw.split(/\r?\n/).filter(Boolean);
  };
  // 词条 ⊂ 查询词 → 词面零命中 → 扩展重查命中（groups-f R2 已验证该路径）
  const setup = () => {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表（glossary）\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n'
      + `| 燃料账户 | 本项目指预算池 | 2026-11-15 |\n\n${pad(200)}`);
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策\n\n### 2026-11-15 · 燃料账户落地\n\n- 燃料账户按卷分配，单源口径\n');
    return s;
  };

  {
    const s = setup();
    const r = kom(['search', '燃料账户余额'], s);
    assertIncludes('E1 扩展确实触发（前置）', r.out, 'glossary 扩展');
    const lines = engineLines(s);
    assert('E1 扩展触发后落一笔引擎消费', lines.length === 1, lines.join(' | '));
    const row = lines.length ? JSON.parse(lines[0]) : {};
    assert('E1 记的是 glossary.md', String(row.file || '').endsWith('glossary.md'), JSON.stringify(row));
    assert('E1 原因是 glossary-expand', row.why === 'glossary-expand', JSON.stringify(row));

    // 同日同文件同原因去重：再跑一次不应堆成两行（否则账本退化成调用日志）
    kom(['search', '燃料账户余额'], s);
    assert('E2 同日同因不重复记账', engineLines(s).length === 1, engineLines(s).join(' | '));

    // 直接命中不扩展 → 不记账（读了一遍却没生成备选词不算「用了」）
    kom(['search', '燃料账户按卷'], s);
    assert('E3 未触发扩展不记账', engineLines(s).length === 1, engineLines(s).join(' | '));

    // status 要能看见这一档，且 glossary.md 因引擎消费不再被判冷
    const st = kom(['status', '--metrics'], s);
    const out = st.out + st.err;
    assertIncludes('E4 status 列出引擎消费', out, '引擎消费（近 30 天）：1 次');
    const coldLine = out.split('\n').filter(l => l.includes('冷记忆')).join('\n');
    assert('E4 引擎用过的 glossary 不判冷', !coldLine.includes('glossary.md'), coldLine || out);
  }

  // 源码守卫：接线只在 usedAlts 非空时记；冷判定确实并入了引擎账
  {
    const searchSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'search.mjs')) || '';
    const hitsSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'hits.mjs')) || '';
    const engineSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'engine.mjs')) || '';
    assert('E5 search 只在 usedAlts 非空时记账',
      /if\s*\(usedAlts\)\s*recordEngineUse\(/.test(searchSrc), searchSrc.slice(0, 900));
    assert('E5 hits 冷判定并入引擎账',
      /engineStats\(proj\)/.test(hitsSrc) && /for\s*\(const e of engine\.byFile\)\s*hitSet\.add/.test(hitsSrc));
    assert('E5 engine 账本与命中账分开存',
      /export const ENGINE_FILE = 'local\/reflect\/engine\.jsonl'/.test(engineSrc)
      && /const HITS_FILE = 'local\/reflect\/hits\.jsonl'/.test(hitsSrc));
  }

  // E1/E2（批三）：读命令不持项目写锁，观测账本的读-改-写必须进尽力而为锁（F-12 同契约）。
  // 源码守卫钉住「锁包住了读改写」；并发夹具只保证账本行始终可解析、同日同因仍去重。
  {
    const hitsSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'hits.mjs')) || '';
    const engineSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'engine.mjs')) || '';
    const healthSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'health.mjs')) || '';
    assert('E1 engine 读改写进尽力而为锁',
      /observeLedgerWrite\(proj,\s*'engine'[\s\S]*?(?:readJsonlLines\([\s\S]*?appendJsonl\(|appendJsonlUnique\()/.test(engineSrc)
      && /withBestEffortLock\(proj\.memDir,\s*ledger/.test(healthSrc),
      engineSrc.slice(0, 400));
    assert('E2 hits 读改写进尽力而为锁',
      /observeLedgerWrite\(proj,\s*'hits'[\s\S]*?appendJsonl\(/.test(hitsSrc)
      && /withBestEffortLock\(proj\.memDir,\s*ledger/.test(healthSrc),
      hitsSrc.slice(-900));

    // 双进程夹具：4 个真进程同时 search；尽力而为锁允许全跳写，但账本不得损坏或重复
    const s = setup();
    const probe = path.join(s.proj, 'probe-concurrent.mjs');
    write(probe, 'import { spawn } from \'node:child_process\';\n'
      + 'const [komPath, cwd, q] = process.argv.slice(2);\n'
      + 'const run = () => new Promise(res => {\n'
      + '  const c = spawn(process.execPath, [komPath, \'search\', q], { cwd, stdio: \'ignore\' });\n'
      + '  c.on(\'exit\', code => res(code === 0 ? 0 : 1));\n'
      + '  c.on(\'error\', () => res(-1));\n'
      + '});\n'
      + 'const codes = await Promise.all([run(), run(), run(), run()]);\n'
      + 'process.stdout.write(JSON.stringify(codes));\n');
    const pr = spawnSync(process.execPath, [probe, KOM, s.proj, '燃料账户余额'], {
      encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    let codes = null;
    try { codes = JSON.parse(pr.stdout || 'null'); } catch { /* 下面断言报 */ }
    assert('E1 双进程并发 search 均退出 0',
      Array.isArray(codes) && codes.length === 4 && codes.every(c => c === 0),
      `${pr.status} ${pr.stdout} ${(pr.stderr || '').slice(0, 200)}`);
    const lines = engineLines(s);
    const bad = lines.filter(l => { try { JSON.parse(l); return false; } catch { return true; } });
    assert('E1 并发后账本每行仍是合法 JSON', lines.length <= 1 && bad.length === 0, lines.join(' | '));
    assert('E1 并发后同日同因最多 1 行', lines.length <= 1, lines.join(' | '));
    const health = read(path.join(MEM(s), 'local', 'reflect', 'health.jsonl')) || '';
    assert('E1 并发全跳写时有健康证据', lines.length === 1 || health.includes('"ledger":"engine","kind":"skip"'), health);
  }
}

// ---------- 组 125：过程进开场（结论/踩坑摘要 + 依据指针）----------
// 只摘「完成」等于只交结果：下一场知道做了什么，不知道试过什么、哪条死了、为什么改道。
// 这里钉住三件事：摘要带当日全部结论（上限内）、完成仍限 2 条、SKILL 双语与 conventions 同口径。
function G125() {
  group('过程进开场：结论/踩坑摘要与依据指针');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'log', `${TODAY}.md`),
    `# ${TODAY} 工作日志\n\n## 完成\n- 09:00 DONEMARK 甲\n- 10:00 DONEMARK 乙\n- 11:00 DONEMARK 丙\n\n`
    + '## 结论 / 踩坑\n- 12:00 LESSONMARK1 试过 A 失败改走 B\n- 13:00 LESSONMARK2 第二条也进摘要（最近 1 篇上限内）\n\n'
    + '## 未竟（同步到 open-loops）\n- 待办\n');
  const r = kom(['recall'], s);
  assert('125 摘要标题写明结论/踩坑', /近 7 天日志摘要[^\n]*结论\/踩坑/.test(r.out), r.out);
  assertIncludes('125 结论进开场摘要', r.out, 'LESSONMARK1');
  assertIncludes('125 当日结论上限内全部进摘要', r.out, 'LESSONMARK2');
  assertIncludes('125 LESSON 前缀可区分', r.out, 'LESSON ');
  assert('125 完成仍限 2 条', !r.out.includes('DONEMARK 丙'), r.out);
  const skill = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.md'));
  const skillEn = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.en.md'));
  assert('125 SKILL 收尾要求留路径与依据指针',
    skill.includes('必须留路径') && skill.includes('依据指针'), skill.slice(0, 300));
  assert('125 SKILL.en 同口径',
    skillEn.includes('keep the path') && skillEn.includes('evidence pointer'), skillEn.slice(0, 300));
}

export const groups = [
  { n: 117, fn: G117 },
  { n: 118, fn: G118 },
  { n: 119, fn: G119 },
  { n: 120, fn: G120 },
  { n: 121, fn: G121 },
  { n: 122, fn: G122 },
  { n: 123, fn: G123 },
  { n: 124, fn: G124 },
  { n: 125, fn: G125 },
];
