// selftest-harness.mjs — keep-one-memory 自测公共夹具（沙箱 / kom 子进程 / 断言 / 共享夹具）
// 分组代码在 scripts/selftests/*.mjs；入口只做注册与并行调度（scripts/selftest.mjs）。
// 全程在临时沙箱进行（KOM_HOME / KOM_TOOLS_HOME 均指向沙箱），不触碰真实配置。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const KOM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'kom.mjs');
export const KOM_DIR_FOR_TEST = path.resolve(path.dirname(KOM), '..');
export const ROOT = process.env.KOM_SELFTEST_GROUPS && process.env.KOM_SELFTEST_ROOT
  ? path.resolve(process.env.KOM_SELFTEST_ROOT)
  : fs.mkdtempSync(path.join(os.tmpdir(), 'kom-selftest-'));

export function safeSelftestRoot(root) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const rel = path.relative(real(os.tmpdir()), real(root));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
    && path.basename(real(root)).startsWith('kom-selftest-');
}
export const stats = { pass: 0, fail: 0, skipped: 0, skipReasons: [], failures: [], komCalls: 0, flaky: [] };
// 标准安装包隔离：仓库里可能有一份开发者自己构建的 dist/skill，漏进测试会让 kom build/doctor
// 的输出随「本机有没有构建」而变（同一条断言在别人机器上就红）。默认指向沙箱内不存在路径，
// 需要真包的用例（G164）用 KOM_DIST_DIR 显式覆盖。放在模块级，raw spawnSync 展开 process.env 也能继承。
if (!process.env.KOM_DIST_DIR) process.env.KOM_DIST_DIR = path.join(ROOT, 'dist-skill-absent');
const T0 = Date.now();
export function elapsedSecs() { return (Date.now() - T0) / 1000; }

// 现场采集（CR-11）：保留最近若干行输出，重试通过的组把首跑尾巴写进结果 JSON。
// 只包 console.log（进度点走 stdout.write，不受影响），不改变任何输出行为。
const tail = [];
const origLog = console.log.bind(console);
console.log = (...a) => {
  try {
    tail.push(a.map(x => String(x)).join(' '));
    if (tail.length > 400) tail.splice(0, tail.length - 400);
  } catch { /* 采集失败不影响输出 */ }
  origLog(...a);
};
export function tailText(n = 60) { return tail.slice(-n).join('\n'); }
// 组级快照/回滚：失败组重试一次时，首跑的计数与失败明细作废（重试通过按 flaky 记）
export function snapshot() {
  return { pass: stats.pass, fail: stats.fail, skipped: stats.skipped, skipReasons: stats.skipReasons.length, komCalls: stats.komCalls, failures: stats.failures.length };
}
export function restore(snap) {
  stats.pass = snap.pass;
  stats.fail = snap.fail;
  stats.skipped = snap.skipped;
  stats.skipReasons.length = snap.skipReasons;
  stats.komCalls = snap.komCalls;
  stats.failures.length = snap.failures;
}

// 并行分片覆盖口径（selftest.mjs 用；纯函数便于回归）：带 crashed:true 的结果与无结果文件
// 同等按崩溃计，崩溃分片的组不再进 missing（崩溃已单独记账）；ran 只认未崩溃结果里的 ran 数组。
export function crashedWorker(r) { return !r.r || r.r.crashed === true; }
export function workerCoverage(results, allNums) {
  const crashed = new Set(results.filter(crashedWorker).flatMap(r => r.groups));
  const ran = new Set(results.flatMap(r => (r.r && !r.r.crashed && Array.isArray(r.r.ran) ? r.r.ran : [])));
  return { crashed, ran, missing: allNums.filter(n => !ran.has(n) && !crashed.has(n)) };
}

// 崩溃分片补跑配对：补跑成功（未崩溃）才替换首跑结果并回调 onRecovered；补跑仍崩溃保留补跑结果。
export function resolveWorkerRetries(first, retried, onRecovered = null) {
  return first.map(r => {
    if (!crashedWorker(r)) return r;
    const again = retried.find(x => x.w === r.w);
    if (!again) return r;
    if (!crashedWorker(again)) onRecovered?.(r, again);
    return again;
  });
}

// 父进程聚合：把各 worker 结果并入 stats 并追加失败明细；崩溃分片只记一条崩溃、不重复报漏跑。
export function aggregateWorkerResults(results, allNums) {
  const skippedReasons = [];
  for (const r of results) {
    if (!r.r) {
      stats.fail++;
      stats.failures.push(`worker ${r.w}（组 ${r.groups.join(',')}）${r.reason || `崩溃：无结果文件（退出码 ${r.code}）`}`);
      continue;
    }
    if (r.r.crashed) {
      stats.fail++;
      stats.failures.push(`worker ${r.w}（组 ${r.groups.join(',')}）异常中断${r.reason ? `：${r.reason}` : ''}（自报通过 ${r.r.pass || 0} / 失败 ${r.r.fail || 0}）`);
      continue;
    }
    stats.pass += r.r.pass;
    stats.fail += r.r.fail;
    stats.skipped += r.r.skipped || 0;
    for (const reason of r.r.skipReasons || []) skippedReasons.push(`[w${r.w}] ${reason}`);
    stats.komCalls += r.r.komCalls || 0;
    for (const f of r.r.failures) stats.failures.push(`[w${r.w}] ${f}`);
    if (Array.isArray(r.r.flaky)) stats.flaky.push(...r.r.flaky.map(f => ({ ...f, worker: r.w })));
    if (r.reason) {
      stats.fail++;
      stats.failures.push(`worker ${r.w} ${r.reason}（自报通过 ${r.r.pass} / 失败 ${r.r.fail}）`);
    } else if (r.code !== 0 && !r.r.fail) {
      stats.fail++;
      stats.failures.push(`worker ${r.w} 退出码 ${r.code} 但自报失败 0——异常中断`);
    }
  }
  const { ran, missing } = workerCoverage(results, allNums);
  if (missing.length) {
    stats.fail++;
    stats.failures.push(`并行分片漏跑组 ${missing.join(',')}（注册 ${allNums.length} 组，实际执行 ${ran.size} 组）——检查 selftest.mjs 的分片与认领口径是否一致`);
  }
  return skippedReasons;
}

// 进度与健壮性：每组打标题、每条 spawn 打点、失败即时输出。
// 未捕获异常（如某文件缺失后的空引用）也必须打出累计汇总：assert 只记录不中断，
// 后续对 null 解引用不能让整套件无声吊死、沙箱残留
process.on('uncaughtException', (e) => {
  console.error(`\n✗ 自测异常中断：${e && e.stack || e}`);
  for (const f of stats.failures) console.error(`  ✗ ${f}`);
  console.error(`中断前累计：通过 ${stats.pass}，失败 ${stats.fail}（沙箱保留供排查：${ROOT}）`);
  if (process.env.KOM_SELFTEST_RESULT) {
    try {
      fs.writeFileSync(process.env.KOM_SELFTEST_RESULT,
        JSON.stringify({ ...stats, secs: elapsedSecs(), crashed: true }));
    } catch { /* 尽力而为 */ }
  }
  process.exit(1);
});

export function group(name) { console.log(`\n== ${name} ==`); }

// ---------- 基础工具 ----------
group('基础工具');

export function pad2(n) { return String(n).padStart(2, '0'); }
export function fmt(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export const TODAY = fmt(new Date());
export const DAYS_AGO = (n) => fmt(new Date(Date.now() - n * 86400000));

export function assert(name, cond, detail = '') {
  if (cond) { stats.pass++; return; }
  stats.fail++;
  const line = `${name}${detail ? ` — ${detail}` : ''}`;
  // 组号标签供重试逻辑定位失败组（CR-11）：失败明细必须能回答「哪一组红了」
  stats.failures.push(stats.groupN ? `G${stats.groupN} ${line}` : line);
  console.log(`\n  ✗ ${line}`); // 失败即时可见，不等收尾汇总
}

export function assertIncludes(name, haystack, needle) {
  assert(name, typeof haystack === 'string' && haystack.includes(needle),
    `期望包含「${needle}」，实际：${JSON.stringify(String(haystack).slice(0, 200))}`);
}

// OS 专属断言显式跳过（A6）：记录原因，不把平台差异伪装成通过。
export function skip(name, reason) {
  stats.skipped++;
  const tag = `${stats.groupN ? `G${stats.groupN} ` : ''}${name}：${reason}`;
  stats.skipReasons.push(tag);
  console.log(`  - 跳过 ${tag}`);
}
export function skipIf(condition, name, reason) {
  if (!condition) return false;
  skip(name, reason);
  return true;
}

export function read(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}
// 命令参考按命令族拆成 references/command-reference*.md：文档锚定统一读聚合文本，
// 不钉死某个族文件（索引页 command-reference.md 自身也在内）。
export function readCommandReference(root = KOM_DIR_FOR_TEST) {
  const dir = path.join(root, 'references');
  try {
    return fs.readdirSync(dir)
      .filter(f => /^command-reference.*\.md$/.test(f))
      .sort()
      .map(f => read(path.join(dir, f)) || '')
      .join('\n');
  } catch {
    return '';
  }
}
export function write(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, 'utf8');
}

// 路径是否落在系统临时目录内（与 scripts/lib/base.mjs 的 underTmp 同口径；夹具这里独立实现，
// 不依赖被测代码，避免护栏写坏时连夹具一起失灵）。
export function underTmpPath(p) {
  const real = (q) => { try { return fs.realpathSync(q); } catch { return path.resolve(q); } };
  const rel = path.relative(real(os.tmpdir()), real(p));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// B21 写入护栏用例需要一个「不在临时目录内的真实目录」：home 在 tmp、tools 不在，护栏才触发。
// 仓库在 tmp 外（正常开发、CI 检出目录）时用仓库旁的探针目录；仓库本身被克隆进 tmp 时退到
// 用户主目录——否则两边都在 tmp，护栏按设计不触发，用例会变成环境依赖的假红。
export function outsideTmpProbe(name) {
  const beside = path.join(KOM_DIR_FOR_TEST, name);
  return underTmpPath(beside) ? path.join(os.homedir(), name) : beside;
}

// 链接删除统一复用 lib/io 的单点实现（Windows junction：unlink 失败回退 rmdir，不碰链接目标）
export { removeLink } from './lib/io.mjs';

// 脚本源码全文：入口 kom.mjs + lib/ 子模块（拆分后的源码级契约断言要跟着实现走，
// 不能钉死在某个文件上；没有 lib/ 目录时退化为只读入口）
export function scriptSource() {
  let out = read(KOM) || '';
  const lib = path.join(path.dirname(KOM), 'lib');
  try {
    for (const f of fs.readdirSync(lib).sort()) {
      if (f.endsWith('.mjs')) out += `\n${read(path.join(lib, f)) || ''}`;
    }
  } catch { /* 未拆分 */ }
  return out;
}

// 每例一个独立沙箱：home=全局记忆、tools=编辑器配置根、proj=git 项目
// name 可换项目目录名：跨项目用例需要同一全局层下几个可区分的项目名（默认都叫 proj）
export function sandbox({ git = false, name = 'proj' } = {}) {
  const dir = fs.mkdtempSync(path.join(ROOT, 't-'));
  const s = {
    dir,
    home: path.join(dir, 'home'),
    tools: path.join(dir, 'tools'),
    proj: path.join(dir, name),
  };
  fs.mkdirSync(s.home, { recursive: true });
  fs.mkdirSync(s.tools, { recursive: true });
  fs.mkdirSync(s.proj, { recursive: true });
  if (git) {
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['init', '-q', '-b', 'master']);
    g(['config', 'user.email', 't@t.local']);
    g(['config', 'user.name', 'tester']);
    write(path.join(s.proj, 'a.md'), 'a\n');
    g(['add', '.']);
    g(['commit', '-qm', 'init commit']);
  }
  return s;
}

// 运行 kom.mjs：不抛异常，返回 { code, out, err }
export function kom(args, s, opts = {}) {
  stats.komCalls++;
  process.stdout.write('·'); // 心跳打点：组内也有推进感
  const r = spawnSync(process.execPath, [KOM, ...args], {
    cwd: opts.cwd ?? s.proj,
    encoding: 'utf8',
    // hook 入口从 stdin 读事件 JSON（含 cwd）：测试必须能喂管道，否则 B7 只能靠 --cwd 近似
    input: opts.input,
    env: {
      ...process.env,
      KOM_HOME: opts.home ?? s.home,
      KOM_TOOLS_HOME: opts.tools ?? s.tools,
      // 宿主环境变量会把沙箱里的 MiniMax 根指向真实数据目录；默认清空，用例要测时经 opts.env 覆盖。
      MINIMAX_DATA_DIR: '',
      MAVIS_DATA_DIR: '',
      ...(opts.env || {}),
    },
  });
  const errParts = [r.stderr ?? ''];
  // spawn 失败 / 信号终止时 status=null：把原因拼进 err，否则失败用例只剩「退出码 null」
  if (r.error) errParts.push(`[spawn 失败] ${r.error.code || ''} ${r.error.message}`);
  if (r.signal) errParts.push(`[被信号终止] ${r.signal}`);
  return { code: r.status, out: r.stdout ?? '', err: errParts.filter(Boolean).join('\n') };
}

export function approvedPref(args, s, opts = {}) {
  const queued = kom(args, s, opts);
  if (queued.code !== 0 || args.includes('--stale-ok')) return queued;
  const id = queued.out.match(/待审队列：([a-f0-9]{12})/)?.[1];
  if (!id) return { ...queued, code: 1, err: `${queued.err}\n未拿到待审编号` };
  const moduleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'prefs.mjs')).href;
  const code = `Object.defineProperty(process.stdin, 'isTTY', { value: true });`
    + `Object.defineProperty(process.stdout, 'isTTY', { value: true });`
    + `const { cmdPref } = await import(${JSON.stringify(moduleUrl)});`
    + `await cmdPref('', { flags: {}, options: { approve: ${JSON.stringify(id)} } });`;
  const approved = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: opts.cwd ?? s.proj,
    input: `approve ${id}\n`,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: opts.home ?? s.home, KOM_TOOLS_HOME: opts.tools ?? s.tools },
  });
  return approved.status === 0 ? { ...queued, out: `${queued.out}${approved.stdout}` } : { ...queued, code: approved.status, err: approved.stderr || queued.err };
}

export const MEM = (s) => path.join(s.proj, '.keep-memory');
export const claudeMd = (s) => path.join(s.tools, '.claude', 'CLAUDE.md');

// 沙箱准备：init + 记忆文件全部提交（SCENE 干净），open-loops 换成带声明的版本后提交
// （提升到顶层：跨机器现场声明与快照对账两组共用）
export function declarationSandbox(s, declLine) {
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'open-loops.md'),
    `# 未竟事项\n\n## 当前焦点\n\n- [ ] S12 收尾\n\n## 备注 / 现场状态\n\n${declLine}\n`);
  const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
  g(['add', '.']);
  g(['commit', '-qm', 'chore(memory): 接力棒']);
}

export function editorFiles(s, names = [['.claude', 'CLAUDE.md'], ['.codex', 'AGENTS.md']]) {
  for (const [dir, file] of names) {
    write(path.join(s.tools, dir, file), `# ${dir} notes\n`);
  }
}

// tidy 组夹具（提升到顶层：tidy 主组与决策轮转组共用）
export const TIDY_BATON = [
  '# 未竟事项', '',
  '> 最后更新：2026-01-01', '',
  '## 当前焦点', '', '- [ ] 当前事项', '',
  '## 下一步', '',
  `- （接自焦点 ${DAYS_AGO(1)}）昨天的快照仍新鲜`,
  `- （接自焦点 ${DAYS_AGO(5)}）待真机验收：MP-2 档案销毁与残骸恢复全落，gate 10/10 七百测试通过，destroying 状态机 markDestroying 提交点先落、启动巡检续删、DELETE 端点幂等四分支、空闲卸载与切回懒加载、验收脚本见 reviews 文档第三节六项与截图四张`,
  '  - 缩进子行随父转存',
  `- （接自焦点 ${DAYS_AGO(9)}）很久以前的快照`,
  '- [x] 已完成勾行',
  `- （接自焦点 ${TODAY}）今天的快照保留`,
  '1. 编号长条目：语义判断不归机械管', '',
  '## 悬而未决', '',
  '- [x] ~~已拍板~~ ✅ 闭环', '',
  '## 备注 / 现场状态', '',
  `- 分支 master；${DAYS_AGO(2)} 最新现场保留`,
  `- 分支 master；${DAYS_AGO(9)} 旧现场应转存`,
  '  - 旧现场的缩进备注',
  '- 无日期的备注行不动', '',
  '### 调试现场（排查进行中才保留，解决后转入当日 log）', '',
  `- ${DAYS_AGO(9)} 在途排查不转存`, '',
].join('\n');

// ---------- 跨分组共用：共享层快照 / 展示账行数 / JSON 输出解析 ----------
// 放在 harness 而不是某个 groups-*.mjs：groups-k 与 groups-l 都要用，
// 复制一份会让「不写共享层」这条契约在两个文件里各判一次、迟早漂移。

// 共享记忆层快照（排除 local/：metrics / presented / scale 是观测层，评测与压测允许写）
export function snapShared(s) {
  const out = [];
  const walk = (d, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (!rel && e.name === 'local') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { out.push(`${r}/`); walk(abs, r); }
      else { try { out.push(`${r}:${fs.readFileSync(abs, 'utf8')}`); } catch { out.push(`${r}:?`); } }
    }
  };
  walk(MEM(s), '');
  return out.join('\n');
}

export function presentedLines(s) {
  const raw = read(path.join(MEM(s), 'local', 'reflect', 'presented.jsonl'));
  return raw ? raw.split(/\r?\n/).filter(Boolean).length : 0;
}

export function benchJson(r) {
  try { return JSON.parse(r.out); } catch { return null; }
}

export function tidySandbox(baton) {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'open-loops.md'), baton);
  return s;
}
