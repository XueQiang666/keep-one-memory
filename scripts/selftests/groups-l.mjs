// groups-l.mjs — 后续批次的验收组（组 101 起；排期卡见 .scratch/archive/2026-11-17-03-p1-3-scale-bench-backlog.md）
// 独立文件是仓库的体积契约：任一分组文件 >60KB 会被组 50 的守卫判红（组 101 让 groups-k 顶到 65KB）。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, benchJson, group, kom, presentedLines, read, sandbox, snapShared } from '../selftest-harness.mjs';
import { memVersion } from '../lib/memory.mjs';
import { SCALE_FILE } from '../lib/scale.mjs';

// ---------- 组 101：P1-3 规模压测与 status 规模画像（O6-01）----------
// 验收口径（卡 O6-01）：
//   ① `kom bench --scale` 在隔离沙箱里按档压测，命中数必须等于条目数（规模下不漏读）
//   ② stdout 在 --json 下是纯 JSON；账本落 local/reflect/scale.jsonl（不碰共享层）
//   ③ `status` 读账本，不现场压测；无记录时明说「无记录」，不编造数字
//   ④ 判定只对 @20000 生效；不覆盖就明说「未覆盖」，不拿小档冒充结论
//   ⑤ 触发值与阈值单点（bench 输出与 status 必须同一口径）
function scaleLines(s) {
  const raw = read(path.join(MEM(s), ...SCALE_FILE.split('/')));
  return raw ? raw.split(/\r?\n/).filter(Boolean) : [];
}
function appendScale(s, rows) {
  const p = path.join(MEM(s), ...SCALE_FILE.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.appendFileSync(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
}
function scaleRec(over) {
  return {
    cmd: 'bench-scale', ts: '2026-11-17T00:00:00.000Z', run: 'fake-run',
    n: 20000, files: 10, bytes: 1024, coldMs: 1, hotP50Ms: 1, hotP95Ms: 1,
    hits: 20000, memverBytes: 1024, memverMs: 1, ...over,
  };
}

function scaleBlock(out) {
  const lines = String(out || '').split('\n');
  const i = lines.findIndex(l => l.includes('规模实测'));
  if (i < 0) return '';
  return [lines[i], lines[i + 1] || ''].join('\n');
}
function G101() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);

  // ① 两档压测：功能正确 + JSON 纯净 + 账本落盘
  const before = snapShared(s);
  const presentedBefore = presentedLines(s);
  const r = kom(['bench', '--scale', '600,300', '--rounds', '2', '--json'], s);
  assert('O6 scale 退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 300)}`);
  assert('O6 scale --json 是纯 JSON', /^\s*\{/.test(r.out || ''), (r.out || '').slice(0, 200));
  const j = benchJson(r);
  assert('O6 scale JSON 可解析', !!j, (r.out || '').slice(0, 200));
  if (j) {
    assert('O6 JSON 标 kind=scale', j.kind === 'scale', String(j.kind));
    assert('O6 档位去重升序', Array.isArray(j.sizes) && j.sizes.map(x => x.n).join(',') === '300,600',
      JSON.stringify(j.sizes && j.sizes.map(x => x.n)));
    for (const row of j.sizes || []) {
      assert(`O6 ${row.n} 档命中数等于条目数`, row.hits === row.n, `hits=${row.hits} n=${row.n}`);
      for (const k of ['files', 'bytes', 'coldMs', 'hotP50Ms', 'hotP95Ms', 'memverBytes', 'memverMs']) {
        assert(`O6 ${row.n} 档有 ${k}`, typeof row[k] === 'number' && Number.isFinite(row[k]), `${k}=${row[k]}`);
      }
      assert(`O6 ${row.n} 档 p95 不小于 p50`, row.hotP95Ms >= row.hotP50Ms, `p50=${row.hotP50Ms} p95=${row.hotP95Ms}`);
      assert(`O6 ${row.n} 档解析到字节`, row.bytes > 0 && row.files > 0, `${row.files}/${row.bytes}`);
      assert(`O6 ${row.n} 档 MEMVER 遍历到字节`, row.memverBytes > 0, String(row.memverBytes));
    }
    const [a, b] = j.sizes || [];
    assert('O6 解析字节随规模增长', a && b && b.bytes > a.bytes, `${a && a.bytes} -> ${b && b.bytes}`);
    assert('O6 未覆盖 20k 不判定触发', j.judge && j.judge.covered === false && j.judge.triggered === false,
      JSON.stringify(j.judge));
    assert('O6 阈值与卡一致（500ms / 300ms）',
      j.judge && j.judge.threshold && j.judge.threshold.hotP95Ms === 500 && j.judge.threshold.memverMs === 300,
      JSON.stringify(j.judge && j.judge.threshold));
  }
  const rows = scaleLines(s);
  assert('O6 账本每档一行', rows.length === 2, String(rows.length));
  const recs = rows.map(l => { try { return JSON.parse(l); } catch { return null; } });
  assert('O6 账本行可解析且标 cmd', recs.every(o => o && o.cmd === 'bench-scale'), rows.join('|').slice(0, 200));
  assert('O6 账本同一次 run', recs.every(o => o && o.run && o.run === recs[0].run), JSON.stringify(recs.map(o => o && o.run)));
  assert('O6 账本档位与输出一致', recs.map(o => o && o.n).join(',') === '300,600', JSON.stringify(recs.map(o => o && o.n)));
  assert('O6 压测不写真实共享记忆层', snapShared(s) === before, '共享层被改动');
  assert('O6 压测不写展示账', presentedLines(s) === presentedBefore, `${presentedBefore} -> ${presentedLines(s)}`);

  // ② status 读账本：给出档位、解析量、冷热读与阈值，但不越权下结论
  // 断言必须落在「规模实测」那两行里——status 别处也有「无记录」「解析」字样，全文匹配是假绿
  const st = kom(['status', '--metrics'], s);
  const stBlock = scaleBlock(st.out);
  assertIncludes('O6 status 有规模画像', stBlock, '规模实测');
  assertIncludes('O6 status 报最大档', stBlock, '@600');
  assertIncludes('O6 status 报阈值', stBlock, '阈值');
  assert('O6 status 未覆盖 20k 时不下触发结论',
    !stBlock.includes('已触发') && !stBlock.includes('未触发'), stBlock);
  assertIncludes('O6 status 明说未覆盖', stBlock, '未覆盖');

  // ③ 判定：同一次 run 内 @20000 超阈值 → 已触发；换成低值 → 未触发
  appendScale(s, [scaleRec({ hotP95Ms: 9999 })]);
  assertIncludes('O6 热读超阈值判已触发', scaleBlock(kom(['status', '--metrics'], s).out), '已触发');
  appendScale(s, [scaleRec({ run: 'fake-low', hotP95Ms: 120, memverMs: 20 })]);
  const low = scaleBlock(kom(['status', '--metrics'], s).out);
  assertIncludes('O6 低值判未触发', low, '未触发');
  assert('O6 只看末次 run（旧的高值不残留）', !low.includes('已触发'), low);
  appendScale(s, [scaleRec({ run: 'fake-write', hotP95Ms: 120, memverMs: 421 })]);
  assertIncludes('O6 写路径超阈值也触发', scaleBlock(kom(['status', '--metrics'], s).out), '已触发');

  // 账本行缺 hotP95Ms：NaN > 阈值恒 false，若按「未触发」放行就是假阴性
  appendScale(s, [{ cmd: 'bench-scale', ts: '2026-11-17T00:00:00.000Z', run: 'fake-bad',
    n: 20000, hits: 20000, files: 1, bytes: 1, coldMs: 1, hotP50Ms: 1, memverBytes: 1 }]);
  const badRec = scaleBlock(kom(['status', '--metrics'], s).out);
  assertIncludes('O6 账本缺字段点名缺什么', badRec, '缺 hotP95Ms');
  assert('O6 账本缺字段不下触发结论', !badRec.includes('未触发') && !badRec.includes('已触发'), badRec);

  // 账本按「整次运行」截断：切半会让 status 拿残档判定
  {
    const s3 = sandbox({ git: true });
    kom(['init', '--global'], s3);
    kom(['init'], s3);
    const seed = [];
    for (let i = 1; i <= 60; i++) {
      seed.push(scaleRec({ run: `old-${i}`, n: 100, hotP95Ms: 1, memverMs: 1 }));
      seed.push(scaleRec({ run: `old-${i}`, n: 200, hotP95Ms: 1, memverMs: 1 }));
    }
    appendScale(s3, seed);
    const rb = kom(['bench', '--scale', '300', '--rounds', '1', '--json'], s3);
    assert('O6 截断场景压测成功', rb.code === 0, (rb.err || '').slice(0, 200));
    const kept = scaleLines(s3).map(l => JSON.parse(l));
    const count = new Map();
    for (const o of kept) count.set(o.run, (count.get(o.run) || 0) + 1);
    assert('O6 账本只留最近 50 次运行', count.size === 50, String(count.size));
    const oldKept = [...count.entries()].filter(([id]) => id.startsWith('old-'));
    assert('O6 旧运行整次保留（两档都在）', oldKept.length > 0 && oldKept.every(([, c]) => c === 2),
      JSON.stringify(oldKept.slice(0, 3)));
    assert('O6 截断从最老的运行开始', !count.has('old-1'), [...count.keys()].slice(0, 2).join(','));
  }

  // ④ 无账本：明说无记录，不编造
  {
    const s0 = sandbox({ git: true });
    kom(['init', '--global'], s0);
    kom(['init'], s0);
    const st0 = scaleBlock(kom(['status', '--metrics'], s0).out);
    assertIncludes('O6 无账本明说无记录', st0, '无记录');
    assert('O6 无账本不提触发', !st0.includes('已触发'), st0);
  }

  // ⑤ 非法入参：不猜意图，直接拒收
  for (const [label, argv] of [
    ['非数字档位', ['bench', '--scale', 'abc']],
    ['零档位', ['bench', '--scale', '0']],
    ['轮次为零', ['bench', '--scale', '300', '--rounds', '0']],
    ['与语料模式混用', ['bench', '--scale', '300', '--from', 'x.jsonl']],
    ['规模模式用 --verbose', ['bench', '--scale', '300', '--verbose']],
    ['语料模式用 --rounds', ['bench', '--from', 'x.jsonl', '--rounds', '2']],
  ]) {
    const bad = kom(argv, s);
    assert(`O6 ${label}退出 1`, bad.code === 1, `exit=${bad.code} ${(bad.err || '').slice(0, 200)}`);
    assert(`O6 ${label}给用法提示`, /--scale/.test(bad.err || ''), (bad.err || '').slice(0, 200));
  }

  // ⑥ memVersion 的外部变化失效（CR-008）：外部改动不推进 WRITE_EPOCH，但目录签名变化必须
  //    让默认读取看到新指纹；fresh 强制重算应与之一致，无变化时仍复用缓存。
  {
    const s2 = sandbox();
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const proj = { root: s2.dir, memDir: MEM(s2) };
    const v1 = memVersion(proj).ver;
    fs.appendFileSync(path.join(MEM(s2), 'conventions.md'), '\n- 外部追加 行\n');
    const v2 = memVersion(proj).ver;
    assert('O6 memVersion 外部改动后缓存失效', v2 !== v1, '默认读取仍返回旧指纹');
    assert('O6 memVersion fresh 重算一致', memVersion(proj, { fresh: true }).ver === v2, 'fresh 与默认读取不一致');
    assert('O6 memVersion 无变化复用缓存', memVersion(proj).ver === v2, '无变化仍重算出不同指纹');
  }

  // ⑦ help 可见
  assertIncludes('O6 help 有 --scale', kom(['--help'], s).out, '--scale');

  // ⑧ F3（批四）：150000 档曾越过 V8 spread 实参上限爆栈（Maximum call stack size exceeded）。
  //    源码守卫钉住重排不再用 spread 实参；行为探针钉住这条档位真的能跑通、命中数=条目数。
  //    150000 是实证爆栈档，不要求跑满 MAX_SIZE=1000000（本轮实测 1M 亦可跑通，但不进自测——太贵）。
  {
    const SEARCH_SRC = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'search.mjs')) || '';
    assert('F3 重排不再用 spread 实参（splice …ranked …tail）',
      !/hits\.splice\(\s*0\s*,\s*hits\.length\s*,\s*\.\.\./.test(SEARCH_SRC), '');
    assert('F3 覆盖度上限不再用 Math.max(...hits.map',
      !/Math\.max\(\s*\.\.\.hits\.map/.test(SEARCH_SRC), '');
    assert('F3 重排改为原地清空 + 逐个 push', /hits\.length = 0;/.test(SEARCH_SRC), '');

    const sF3 = sandbox({ git: true });
    kom(['init', '--global'], sF3);
    kom(['init'], sF3);
    const rF3 = kom(['bench', '--scale', '150000', '--rounds', '1', '--json'], sF3);
    assert('F3 150000 档压测退出 0（spread 上限已去）', rF3.code === 0, `exit=${rF3.code} ${(rF3.err || '').slice(0, 300)}`);
    const jF3 = benchJson(rF3);
    assert('F3 150000 档 JSON 可解析', !!jF3, (rF3.out || '').slice(0, 160));
    if (jF3) {
      const row = (jF3.sizes || [])[0] || {};
      assert('F3 150000 档命中数等于条目数', row.n === 150000 && row.hits === 150000, JSON.stringify(row));
    }
  }
}

// ---------- 组 163：华为码道（copy 型宿主）的 doctor 与 install --link 行为 ----------
// 码道桌面版列技能走 readdirSync 的 Dirent.isDirectory()，junction 对它为 false；
// 所以 doctor 必须把「指向本仓库的 junction」判成不可见，install --link 必须铺真实目录。
function G163() {
  group('华为码道：doctor 判 junction 不可见、install --link 走拷贝');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  fs.mkdirSync(path.join(s.tools, '.codearts', 'skills'), { recursive: true });
  const target = path.join(s.tools, '.codearts', 'skills', 'keep-one-memory');
  fs.symlinkSync(KOM_DIR_FOR_TEST, target, process.platform === 'win32' ? 'junction' : 'dir');

  const doctor = kom(['doctor'], s);
  assertIncludes('码道 doctor 报 junction 不被宿主识别', doctor.out, '该宿主只扫描真实目录');
  assert('码道 doctor 对不可见 junction 退出 1', doctor.code === 1, doctor.out + doctor.err);

  const inst = kom(['install', '--link'], s);
  assertIncludes('码道 install --link 拷贝真实目录', inst.out, '技能目录已拷贝');
  assert('码道 install --link 后不再是链接', fs.existsSync(target) && !fs.lstatSync(target).isSymbolicLink(), '');
  assert('码道 install --link 铺的是交付物子集', fs.existsSync(path.join(target, 'scripts', 'kom.mjs')) && !fs.existsSync(path.join(target, 'docs')), '');

  const again = kom(['doctor'], s);
  assertIncludes('码道 拷贝后 doctor 判为正常形态', again.out, '真实目录拷贝与仓库一致');
  assert('码道 拷贝后 doctor 不再报码道问题', !/✗ 华为码道：.*(只扫描真实目录|已过期)/.test(again.out), again.out);
}

// ---------- 组 164：标准安装包 dist/skill（构建 / 安装源 / 体检基准）----------
// 以前每次安装都要现场遍历 148MB 仓库筛交付物，装完还要再哈希比对一遍；现在构建一次
// dist/skill，链接与拷贝都从它取，doctor 也按它比对——「装的是哪一份」只有一个答案。
// 关键约束：dist 没构建/已过期时必须退回仓库整目录，不能把安装挡死。
function G164() {
  group('标准安装包：dist/skill 构建、安装源与体检基准');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const env = { KOM_DIST_DIR: path.join(s.dir, 'dist') };
  const distSkill = path.join(env.KOM_DIST_DIR, 'skill');
  const distManifest = path.join(env.KOM_DIST_DIR, 'skill.manifest.json');
  const claudeSkill = path.join(s.tools, '.claude', 'skills', 'keep-one-memory');
  const codeartsSkill = path.join(s.tools, '.codearts', 'skills', 'keep-one-memory');
  fs.mkdirSync(path.join(s.tools, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(s.tools, '.codearts', 'skills'), { recursive: true });

  // ① 未构建：安装源退回仓库整目录，安装照常成功（不能因为没 build 就挡住安装）
  const legacy = kom(['install', '--link'], s, { env });
  assertIncludes('未构建时安装源退回仓库整目录', legacy.out, '安装源：仓库整目录');
  assert('未构建时仍能建链接', fs.existsSync(claudeSkill), legacy.out + legacy.err);

  // ② 构建：单一目录 + 清单；交付物齐全，仓库文件（docs / .git / .scratch）不进包
  const build = kom(['build'], s, { env });
  assertIncludes('构建产出标准安装包', build.out, '已构建标准安装包：dist/skill');
  assert('安装包自带 package.json', fs.existsSync(path.join(distSkill, 'package.json')), '');
  assert('安装包自带脚本入口', fs.existsSync(path.join(distSkill, 'scripts', 'kom.mjs')), '');
  assert('安装包不含仓库文件',
    !fs.existsSync(path.join(distSkill, 'docs')) && !fs.existsSync(path.join(distSkill, '.git'))
    && !fs.existsSync(path.join(distSkill, '.scratch')), '');
  const meta = JSON.parse(read(distManifest) || 'null');
  const repoVersion = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'package.json')) || '{}').version;
  assert('清单记录版本 / 文件数 / 指纹',
    !!meta && meta.version === repoVersion && meta.count > 100 && /^[a-f0-9]{64}$/.test(meta.digest || ''),
    JSON.stringify(meta).slice(0, 200));
  assert('清单与目录文件数一致', !!meta && Object.keys(meta.files).length === meta.count, '');

  const check = kom(['build', '--check'], s, { env });
  assert('构建后 --check 通过', check.code === 0, check.out + check.err);

  // ③ 安装源切到 dist：链接指向安装包，拷贝也铺安装包（码道那条必须带 package.json）
  try { fs.rmdirSync(claudeSkill); } catch { fs.rmSync(claudeSkill, { recursive: true, force: true }); }
  const linked = kom(['install', '--link'], s, { env });
  assertIncludes('构建后安装源切到 dist/skill', linked.out, '安装源：');
  assert('链接指向标准安装包',
    fs.existsSync(claudeSkill) && fs.realpathSync(claudeSkill) === (() => { try { return fs.realpathSync(distSkill); } catch { return ''; } })(),
    linked.out + linked.err);
  assert('拷贝装的是标准安装包（自带 package.json）', fs.existsSync(path.join(codeartsSkill, 'package.json')), '');

  // ④ doctor 以安装包为基准，并认「指向安装包的链接」为正常接入
  const doctor = kom(['doctor'], s, { env });
  assertIncludes('doctor 以安装包为基准', doctor.out, '安装基准：dist/skill');
  assertIncludes('doctor 接受指向安装包的链接', doctor.out, '标准安装包 dist/skill 即时生效');

  // ⑤ 过期检测：安装包与仓库不一致必须报出来，且基准自动退回仓库（不能静默用旧包）
  fs.appendFileSync(path.join(distSkill, 'scripts', 'kom.mjs'), '\n// stale-probe\n');
  const staleCheck = kom(['build', '--check'], s, { env });
  assert('安装包过期时 --check 退出 1', staleCheck.code === 1, staleCheck.out + staleCheck.err);
  const staleDoctor = kom(['doctor'], s, { env });
  assertIncludes('doctor 点名安装包已过期', staleDoctor.out, 'dist/skill 已过期');
  assertIncludes('过期时基准退回仓库整目录', staleDoctor.out, '安装基准：仓库整目录');

  // ⑥ 重建后恢复：→ fresh，安装源回到 dist
  const rebuilt = kom(['build'], s, { env });
  assertIncludes('重建后恢复可用', rebuilt.out, '已构建标准安装包');
  assert('重建后 --check 通过', kom(['build', '--check'], s, { env }).code === 0, '');
}

export const groups = [
  // 组 101：P1-3 规模压测（O6-01）
  { n: 101, fn: G101 },
  // 组 163：华为码道 copy 型宿主的 doctor 与 install 行为
  { n: 163, fn: G163 },
  // 组 164：标准安装包 dist/skill 的构建、安装源与体检基准
  { n: 164, fn: G164 },
];
