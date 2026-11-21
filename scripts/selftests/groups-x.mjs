// 组 128（0.0.65）：P7 严格 AND 度量通道（前置清单 §三 P7 / §四）
// 判据：度量路径（bench / --eval / --replay / --scale / --bloat AND 基线）必须量「字面严格 AND」——
// 不吃 glossary 扩展、不吃零命中降级、不吃 minCov 放宽；单点 searchStrict，禁止散写 degrade:false。
// 这里钉住：glossary 词条漂移不影响度量分数（行为探针）、用户侧扩展/降级不受影响、
// 五个度量入口全走单点（源码守卫）、strict 参数不泄漏到用户侧。
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { isDeliverable } from '../lib/doctor.mjs';

const LIB = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
const libSrc = (f) => read(path.join(LIB, f)) || '';

function fresh() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

// 夹具：正文只有短写法「燃料账户」，查询用加了限定的「燃料账户口径」——
// glossary 有互含词条时用户侧扩展能捞回，严格通道必须仍零命中（组 58 R2 同型）
const DEC = '# 决策\n\n### 2026-11-15 · 结算口径\n\n- 决定：燃料账户按卷分配\n';
const GLO = '# 术语表（glossary）\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n| 燃料账户 | 本项目指预算池 | 2026-11-15 |\n';

function G128() {
  group('P7 严格 AND 度量通道：searchStrict 单点与 glossary 漂移免疫');

  // ---------- ① 行为探针：glossary 词条让扩展命中，但 eval/bench/replay 分数不漂移 ----------
  {
    const s = fresh();
    write(path.join(MEM(s), 'decisions.md'), DEC);
    write(path.join(MEM(s), 'glossary.md'), GLO);
    // 用户侧：扩展捞回（前置成立）
    const u = kom(['search', '燃料账户口径'], s);
    assertIncludes('P7 用户侧扩展确实捞回（前置）', u.out, 'glossary 扩展');
    assertIncludes('P7 用户侧命中', u.out, 'decisions.md');

    // eval：同一查询必须仍记未命中（严格通道不吃扩展）
    write(path.join(MEM(s), 'local', 'reflect', 'eval-queries.json'),
      JSON.stringify({ schema: 2, cases: [{ q: '燃料账户口径', expect: 'decisions.md' }] }));
    const ev = kom(['reflect', '--eval'], s);
    assertIncludes('P7 eval 不吃 glossary 扩展（任务类 0/1）', ev.out, '任务类（主分）：0/1');

    // replay：miss 行同查询必须仍漏（不把扩展捞回记成已修复）
    kom(['memver'], s);
    kom(['log', 'miss: 燃料账户口径 → decisions.md', '--note'], s);
    const rp = kom(['reflect', '--replay'], s);
    assertIncludes('P7 replay 不吃扩展（仍漏）', rp.out, '仍漏「燃料账户口径」');
    assert('P7 replay 不记已修复', !rp.out.includes('已修复「燃料账户口径」'), rp.out);

    // 删掉 glossary 词条再跑 eval：分数不变（漂移免疫的直接证据）
    write(path.join(MEM(s), 'glossary.md'), '# 术语表（glossary）\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n');
    const ev2 = kom(['reflect', '--eval'], s);
    assertIncludes('P7 删词条后 eval 分数不变', ev2.out, '任务类（主分）：0/1');
  }

  // ---------- ② bench 语料模式同口径：扩展词条不影响 R@5 ----------
  {
    const s = fresh();
    const corpus = path.join(s.proj, 'corpus.jsonl');
    write(corpus, [
      JSON.stringify({ _meta: { set: 'p7-strict' } }),
      JSON.stringify({ id: 'p1', sessions: [{ date: '2026-11-01', text: '决定：燃料账户按卷分配' }], q: '燃料账户口径', expect: '2026-11-01.md' }),
      JSON.stringify({ id: 'n1', q: '斑马 鲸鱼 火山', neg: true }),
    ].join('\n') + '\n');
    const withDir = path.join(s.proj, 'with');
    write(path.join(withDir, 'glossary.md'), GLO);
    const r1 = kom(['bench', '--from', corpus, '--json'], s);
    const r2 = kom(['bench', '--from', corpus, '--with', withDir, '--json'], s);
    assert('P7 bench 两次退出 0', r1.code === 0 && r2.code === 0, `${r1.code}/${r2.code} ${(r1.err || r2.err || '').slice(0, 200)}`);
    const j1 = JSON.parse(r1.out); const j2 = JSON.parse(r2.out);
    assert('P7 bench 带词条与不带词条分数逐字节一致（漂移免疫）', r1.out === r2.out, `${j1.r5} vs ${j2.r5}`);
    assert('P7 bench 严格通道零命中（扩展词条在场也不捞）', j1.r5 === 0, String(j1.r5));
  }

  // ---------- ③ 用户侧不受影响：扩展与降级照旧 ----------
  {
    const s = fresh();
    write(path.join(MEM(s), 'decisions.md'), DEC);
    write(path.join(MEM(s), 'glossary.md'), GLO);
    const u = kom(['search', '燃料账户口径'], s);
    assertIncludes('P7 用户侧扩展仍在', u.out, 'glossary 扩展');
    const d = kom(['search', '燃料', '账户', '谐振腔'], s);
    assertIncludes('P7 用户侧三词降级仍在', d.out, '部分匹配 2/3');
    const leak = kom(['search', '燃料', '--strict'], s);
    assert('P7 用户侧不暴露 strict 开关', leak.code === 1 && /未知开关|不适用/.test(leak.err), leak.err);
  }

  // ---------- ④ 源码守卫：五个度量入口全走 searchStrict，无散写 degrade:false ----------
  {
    const search = libSrc('search.mjs');
    assert('P7 searchStrict 单点存在且三闸齐注入',
      /export function searchStrict\(opts\)[\s\S]*?degrade: false, minCovOverride: null, strict: true/.test(search), '');
    assert('P7 strict 跳过扩展轮', /if \(strict \|\| !expanded \|\| hits\.length >= LOW_HIT_MIN\) continue/.test(search), '');
    for (const [file, name] of [['bench.mjs', 'bench'], ['reflect.mjs', 'eval/replay'], ['scale.mjs', 'scale'], ['bloat.mjs', 'bloat AND 基线']]) {
      const src = libSrc(file);
      assert(`P7 ${name} 走 searchStrict`, /searchStrict\b/.test(src), file);
      assert(`P7 ${name} 无散写 searchMemory({degrade:false})`,
        !/searchMemory\(\{[^}]*degrade: false/.test(src), file);
    }
    // bloat 的 A 模式是评测专用放宽，允许 searchMemory + minCovOverride（语义自带无兜底轮）
    const bloat = libSrc('bloat.mjs');
    assert('P7 bloat A 模式保留 minCovOverride 评测口', /minCovOverride: Math\.ceil/.test(bloat), '');
    // reflect 写侧仍可用 searchMemory（用户侧语义），但度量三处必须已换——上面已断言无散写
  }

  // ---------- ⑤ 严格通道排序与用户侧主路径同口径 ----------
  {
    const s = fresh();
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策\n\n### 2026-11-15 · 燃料账户口径\n\n- 燃料账户按卷分配，单源口径\n');
    // 全组命中的查询：严格通道与用户侧主路径结果一致（扩展不触发、降级不触发）
    write(path.join(MEM(s), 'local', 'reflect', 'eval-queries.json'),
      JSON.stringify({ schema: 2, cases: [{ q: '燃料账户 单源', expect: 'decisions.md' }] }));
    const ev = kom(['reflect', '--eval'], s);
    assertIncludes('P7 全组命中时严格通道正常召回', ev.out, '任务类（主分）：1/1');
    const u = kom(['search', '燃料账户', '单源'], s);
    assertIncludes('P7 用户侧同查询也命中', u.out, '共 1 处命中');
  }
}

// 组 129（0.0.67）：批三 G1 —— batch new/add/residue 也写记忆层，必须自己登记写者。
// 判据：非 git 项目里“今天有记忆写入却没写日志”只能靠 .kom-writer.json 的今天登记证明；
// 旧实现 batch 三个子命令只 touchActivity + noteVer，收尾断链提醒永不响（只剩 git 提交那一支兜底）。
// 这里钉住：new/add/residue 各自登记 kind=memory / cmd=batch，且 status 报断链提醒。
function G129() {
  group('批次写者登记：batch new/add/residue 各自登记写者（G1）');

  // ---------- ① 非 git 项目 batch new 必须登记写者并触发收尾提醒 ----------
  {
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const bn = kom(['batch', 'new', '无 git 批次'], s);
    assert('G1 非 git 项目 batch new 成功', bn.code === 0, bn.out + bn.err);
    const wf = (() => { try { return JSON.parse(read(path.join(MEM(s), '.kom-writer.json')) || '{}'); } catch { return {}; } })();
    assert('G1 batch new 登记写者 kind=memory / cmd=batch',
      wf.kind === 'memory' && wf.cmd === 'batch', JSON.stringify(wf));
    assertIncludes('G1 非 git 项目 status 报断链', kom(['status'], s).out, '收尾提醒');
  }

  // ---------- ② add/residue 同契约：删掉登记再跑，文件必须被重新写出来 ----------
  {
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', '无 git 批次'], s);
    const writerFile = path.join(MEM(s), '.kom-writer.json');
    fs.rmSync(writerFile, { force: true });
    kom(['batch', 'add', 'N1', '卡一'], s);
    const wfAdd = (() => { try { return JSON.parse(read(writerFile) || '{}'); } catch { return {}; } })();
    assert('G1 batch add 自己登记写者 kind=memory',
      wfAdd.kind === 'memory' && wfAdd.cmd === 'batch', JSON.stringify(wfAdd));
    fs.rmSync(writerFile, { force: true });
    kom(['batch', 'residue', 'N1', '残留说明'], s);
    const wfRes = (() => { try { return JSON.parse(read(writerFile) || '{}'); } catch { return {}; } })();
    assert('G1 batch residue 自己登记写者 kind=memory',
      wfRes.kind === 'memory' && wfRes.cmd === 'batch', JSON.stringify(wfRes));
  }
}

// 组 130（0.0.68）：B79 —— 「已过期 → 见 <日期>」的悬空判定必须排除本行自身。
// 判据：目标日期常常就写在「已过期 → 见 …」这一行里；旧实现拿含本行的全文 includes 判定，
// 任何日期都能自我证明存在，悬空提醒永不响（宁漏不误报的哲学被反过来用成了「永不报」）。
// 这里钉住：只在本行出现的日期必须报；他行真实存在的日期不许误报。
function G130() {
  group('全局时效：悬空日期指针排除本行（B79）');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const g = s.home;
  write(path.join(g, 'toolchain.md'),
    '# 工具链\n\n'
    + `- ${DAYS_AGO(30)} · 已过期 → 见 ghost.md\n`
    + `- ${DAYS_AGO(20)} · 已过期 → 见 ${DAYS_AGO(40)} 条\n`
    + `- ${DAYS_AGO(40)} · 旧结论待复核 [待验证]\n`
    + `- ${DAYS_AGO(10)} · 已过期 → 见 2099-12-31 条\n`
    + `- ${DAYS_AGO(7)} · 已过期 → 见 ${DAYS_AGO(7)} 条（自指日期）\n`);
  const r = kom(['status'], s);
  assert('B79 status 退出码 0', r.code === 0, r.out + r.err);
  const lines = r.out.split(/\r?\n/).filter(l => l.trimStart().startsWith('toolchain.md:') && l.includes('→ 见'));
  assert('B79 指向不存在日期的悬空指针被报', lines.some(l => l.includes('2099-12-31')), lines.join(' | '));
  assert('B79 目标日期只在本行出现时被报（不自证存在）',
    lines.some(l => l.includes(DAYS_AGO(7))), lines.join(' | '));
  assert('B79 他行真实存在的日期不误报', !lines.some(l => l.includes(DAYS_AGO(40))), lines.join(' | '));
  assert('B79 悬空指针计数 = 3 条', /悬空指针 3 条/.test(r.out), r.out.slice(0, 400));
}

// 组 131（0.0.69）：B42 交付物清单收 config.defaults.json；B21 编辑器写入护栏单点
// 判据：默认配置是运行时读的交付物，拷贝安装点缺了/改了它必须报差异；写真实编辑器配置的
// 入口（wire / install / hooks）统一过 base.mjs 的 assertEditorWriteSafe，underTmp 只此一份。
function G131() {
  group('部署护栏：交付物清单与编辑器写入护栏单点（B42/B21）');

  // ---------- B42：config.defaults.json 计入交付物 ----------
  assert('B42 config.defaults.json 计入交付物', isDeliverable('config.defaults.json') === true, '');
  assert('B42 非交付物仍被排除',
    isDeliverable('docs/issue/x.md') === false && isDeliverable('README.md') === false
    && isDeliverable('CHANGELOG.md') === false, '');
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const copyDir = path.join(s.tools, '.workbuddy', 'skills', 'keep-one-memory');
    fs.cpSync(KOM_DIR_FOR_TEST, copyDir, { recursive: true });
    assert('B42 完整拷贝 doctor 干净', kom(['doctor'], s).code === 0);
    fs.rmSync(path.join(copyDir, 'config.defaults.json'), { force: true });
    const r = kom(['doctor'], s);
    assert('B42 拷贝缺 config.defaults.json → doctor 报差异',
      r.code === 1 && (r.out + r.err).includes('config.defaults.json'), r.out + r.err);
  }

  // ---------- B21：护栏与临时目录判定单点 ----------
  const libFiles = fs.readdirSync(LIB).filter(f => f.endsWith('.mjs'));
  const defsOf = (re) => libFiles.filter(f => re.test(libSrc(f)));
  assert('B21 underTmp 只在 base.mjs 定义',
    JSON.stringify(defsOf(/^export function underTmp|^function underTmp/m)) === JSON.stringify(['base.mjs']),
    defsOf(/^export function underTmp|^function underTmp/m).join(','));
  assert('B21 assertEditorWriteSafe 只在 base.mjs 定义',
    JSON.stringify(defsOf(/^export function assertEditorWriteSafe|^function assertEditorWriteSafe/m)) === JSON.stringify(['base.mjs']),
    defsOf(/^export function assertEditorWriteSafe|^function assertEditorWriteSafe/m).join(','));
  for (const f of ['wire.mjs', 'install.mjs', 'hooks.mjs']) {
    assert(`B21 ${f} 引用共享护栏而非自带一份`, /assertEditorWriteSafe\(/.test(libSrc(f)), f);
  }

  // ---------- B21 行为：hook install 写真实编辑器配置，护栏必须拦在写盘之前 ----------
  {
    let homedirUnderTmp = false;
    try {
      const rel = path.relative(fs.realpathSync(os.tmpdir()), fs.realpathSync(os.homedir()));
      homedirUnderTmp = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
    } catch { /* 保守按不在临时目录处理 */ }
    const probe = path.join(os.homedir(), '.workbuddy', 'settings.json');
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    if (!homedirUnderTmp) {
      const before = read(probe);
      const r = kom(['hook', 'install', '--target=workbuddy'], s, { home: s.home, tools: os.homedir() });
      assert('B21 hook install 临时目录 home 拒写退出码 1',
        r.code === 1 && (r.out + r.err).includes('拒写'), r.out + r.err);
      assertIncludes('B21 hook 拒写点名测试环境变量出路', r.out + r.err, 'unset KOM_HOME');
      assertIncludes('B21 hook 拒写给 --force 出路', r.out + r.err, '--force');
      assert('B21 拒写发生在写盘之前（真实配置零改动）', read(probe) === before, probe);
    } else {
      assert('B21 homedir 在临时目录 → 护栏形态不适用（跳过）', true, '');
    }
  }

  // ---------- B21 行为：沙箱两边都在临时目录时不得误拦，hook 照常安装 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const conf = path.join(s.tools, '.workbuddy', 'settings.json');
    write(conf, '{}\n');
    const r = kom(['hook', 'install', '--target=workbuddy'], s);
    assert('B21 沙箱两边临时目录 → hook install 不误拦',
      r.code === 0 && !/拒写/.test(r.out + r.err), r.out + r.err);
    assert('B21 hook 正常安装仍落进配置', /kom\.mjs/.test(read(conf) || ''), read(conf) || '');
  }
}

export const groups = [
  { n: 128, fn: G128 },
  { n: 129, fn: G129 },
  { n: 130, fn: G130 },
  { n: 131, fn: G131 },
];