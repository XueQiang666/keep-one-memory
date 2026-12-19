// 组 128（0.0.65）：P7 严格 AND 度量通道（前置清单 §三 P7 / §四）
// 判据：度量路径（bench / --eval / --replay / --scale / --bloat AND 基线）必须量「字面严格 AND」——
// 不吃 glossary 扩展、不吃零命中降级、不吃 minCov 放宽；单点 searchStrict，禁止散写 degrade:false。
// 这里钉住：glossary 词条漂移不影响度量分数（行为探针）、用户侧扩展/降级不受影响、
// 五个度量入口全走单点（源码守卫）、strict 参数不泄漏到用户侧。
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, outsideTmpProbe, read, sandbox, write } from '../selftest-harness.mjs';
import { isDeliverable } from '../lib/doctor.mjs';
import { editorHookLinkProblem, HOOK_TARGETS } from '../lib/hooks.mjs';
import { EDITOR_REGISTRY, ERR, envError, invariantError, isDegradable, userError } from '../lib/base.mjs';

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
    // RC-05 把原来的一行三选一拆成三条带标签的分支（strict / 无备选 / 命中够）：
    // 语义没变——strict 仍是**第一条**出口，扩展轮在 strict 通道里永远不发生；
    // 守卫跟着形态走，仍然锁「strict 先返回」这件事，而不是锁某一行文本。
    assert('P7 strict 跳过扩展轮', /if \(strict\) \{ expandGate[^\n]*continue; \}/.test(search)
      && search.indexOf('if (strict) { expandGate') < search.indexOf('usedAlts = expanded.alts;'), '');
    for (const [file, name] of [['bench.mjs', 'bench'], ['reflect-eval.mjs', 'eval/replay'], ['scale.mjs', 'scale'], ['bloat.mjs', 'bloat AND 基线']]) {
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
    assertIncludes('G1 非 git 项目 status 报断链', kom(['status', '--metrics'], s).out, '收尾提醒');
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
  const r = kom(['status', '--metrics'], s);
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
    isDeliverable('.scratch/archive/x.md') === false && isDeliverable('README.md') === false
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

  // ---------- B21 行为：hook install 写临时目录外配置，护栏必须拦在写盘之前 ----------
  {
    const tools = outsideTmpProbe(`.selftest-tools-never-written-${process.pid}`);
    const probe = path.join(tools, '.workbuddy', 'settings.json');
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['hook', 'install', '--target=workbuddy'], s, { home: s.home, tools });
    assert('B21 hook install 临时目录 home 拒写退出码 1',
      r.code === 1 && (r.out + r.err).includes('拒写'), r.out + r.err);
    assertIncludes('B21 hook 拒写点名测试环境变量出路', r.out + r.err, 'unset KOM_HOME');
    assertIncludes('B21 hook 拒写给 --force 出路', r.out + r.err, '--force');
    assert('B21 拒写发生在写盘之前（目标零创建）', !fs.existsSync(tools), tools);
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

// 组 132（0.0.70）：F2-a 错误分级原语 —— 三类错误各有标记与处置口径
// 判据：库层只抛不退出，调用方按标记分流；用户输入类归入口 fail，环境读失败可登记降级，
// 内部不变量违约必须抛且带标记（禁静默吞）。本卡只立原语与分级表，不迁移调用点。
function G132() {
  group('错误分级原语：三类错误各有标记与处置口径（F2-a）');

  // ---------- 分级表在位 ----------
  assert('F2-a 分级表声明三类错误',
    ERR.USER === 'user' && ERR.ENV === 'env' && ERR.INVARIANT === 'invariant', JSON.stringify(ERR));
  // R7-06：分级表的模块头注释 grep 删除——纯文档契约无运行时语义，注释漂移不该判红；
  // 分级行为由本节与其后的 env / invariant 行为组断言。
  assert('F2-a fail 保留（仅供入口与用户输入类）',
    /^export function fail\(/m.test(libSrc('output.mjs')) && /fail\(/.test(read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs')) || ''), '');

  // ---------- user：用户输入类，不降级 ----------
  {
    const e = userError('参数 --scale 越界');
    assert('F2-a user 错误带 komUser 标记且 class=user',
      e.komClass === 'user' && e.komUser === true, String(e.komClass));
    assert('F2-a user 错误不带环境/不变量标记，也不可降级',
      !e.komEnv && !e.komInvariant && isDegradable(e) === false, '');
    assert('F2-a userError 默认实例可被原样抛出（不吞文案）',
      e instanceof Error && e.message === '参数 --scale 越界', e.message);
  }

  // ---------- env：环境读失败，按调用方登记可降级 ----------
  {
    const soft = envError('config.defaults.json 坏 JSON', { degradable: true });
    assert('F2-a env 错误带 komEnv 且沿用 komRead 契约',
      soft.komClass === 'env' && soft.komEnv === true && soft.komRead === true, String(soft.komClass));
    assert('F2-a env 降级登记后 isDegradable 为真', isDegradable(soft) === true, '');
    const hard = envError('项目 config.json 坏 JSON');
    assert('F2-a env 未登记降级时默认不可降级', isDegradable(hard) === false, '');
    assert('F2-a env 可带 cause 保留原始错误', (() => {
      const root = new Error('Unexpected token');
      return envError('坏 JSON', { degradable: true, cause: root }).cause === root;
    })(), '');
  }

  // ---------- invariant：内部不变量违约，不可降级也不得静默吞 ----------
  {
    let caught = null;
    try { throw invariantError('批次状态机：Done 之后又回 InProgress'); } catch (e) { caught = e; }
    assert('F2-a invariant 错误可被抛出且带 komInvariant 标记',
      !!caught && caught.komInvariant === true && caught.komClass === 'invariant', caught ? String(caught.komClass) : 'null');
    assert('F2-a invariant 错误不可降级', isDegradable(caught) === false, '');
    // 宽 catch 若只认 komRead/komWrite 就会漏掉不变量违约——这里钉住它必须另有标记可分流
    const wide = (() => { try { throw invariantError('x'); } catch (e) { return (e.komRead || e.komWrite) ? 'read-write' : (e.komInvariant ? 'invariant' : 'unknown'); } })();
    assert('F2-a 宽 catch 能按标记把不变量违约分流出来', wide === 'invariant', wide);
  }

  // ---------- 入口侧：用户输入仍走 fail 退出 1（中文文案） ----------
  {
    const s = fresh();
    const r = kom(['nosuchcmd-xyz'], s);
    assert('F2-a 未知命令退出码 1（入口 fail 口径未变）', r.code === 1, `code=${r.code}`);
    assert('F2-a 未知命令输出用法（非空）', (r.out + r.err).trim().length > 0, '');
  }
}

// 组 133（0.0.70）：F2-b config 读取链迁移与 boot/recall 降级
// 判据：项目 config.json 坏 JSON 是环境读失败、可降级——recall 退出 0（PROJECT 清单 + MEMVER
// + 首行结构化降级提示）、boot --format=json 的 additionalContext 首行即提示（不依赖 stderr）；
// 用户输入类（未知参数 / 值非法）不降级，照常退出 1 给中文原因；配置修好后提示自动消失。
function G133() {
  group('配置降级链：坏 config.json 降级注入、用户输入不降级（F2-b）');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const cfgFile = path.join(MEM(s), 'config.json');

    // ---------- 坏 JSON：recall 退出 0 + 首行降级提示 ----------
    write(cfgFile, '{ 坏掉的 JSON\n');
    const r = kom(['recall'], s);
    assert('F2-b 坏 config.json 下 recall 退出码 0', r.code === 0, `code=${r.code} ${r.out}${r.err}`);
    assertIncludes('F2-b recall 仍输出 PROJECT 清单', r.out, 'PROJECT');
    assertIncludes('F2-b recall 仍输出 MEMVER', r.out, 'MEMVER');
    const firstLine = r.out.split(/\r?\n/)[0];
    const firstData = firstLine.match(/^# <kom-memory-data>([\s\S]*)<\/kom-memory-data>$/);
    let firstText = '';
    try { firstText = JSON.parse(firstData?.[1] || '{}').text || ''; } catch { /* 由断言报告 */ }
    assert('F2-b recall 首行即结构化降级提示', firstLine.startsWith('# <kom-memory-data>')
      && firstText.includes('降级提示') && firstText.includes('config.json'), firstLine);
    assertIncludes('F2-b 降级提示给出修法', r.out, '修好该文件后重跑即恢复');

    // ---------- 坏 JSON：boot --format=json 的 additionalContext 首行为提示 ----------
    const b = kom(['boot', '--format=json'], s);
    assert('F2-b 坏 config.json 下 boot 退出码 0', b.code === 0, `code=${b.code} ${b.out}${b.err}`);
    let bootDoc = null;
    try { bootDoc = JSON.parse(b.out.replace(/^\uFEFF/, '')); } catch (e) { assert('F2-b boot stdout 可解析', false, String(e)); }
    const bootCtx = bootDoc && bootDoc.hookSpecificOutput && bootDoc.hookSpecificOutput.additionalContext;
    assert('F2-b boot additionalContext 存在', typeof bootCtx === 'string' && bootCtx.length > 0, String(bootCtx));
    const bootFirst = typeof bootCtx === 'string' ? bootCtx.split(/\r?\n/)[0] : '';
    const bootData = bootFirst.match(/^# <kom-memory-data>([\s\S]*)<\/kom-memory-data>$/);
    let bootText = '';
    try { bootText = JSON.parse(bootData?.[1] || '{}').text || ''; } catch { /* 由断言报告 */ }
    assert('F2-b boot 首行是结构化降级提示',
      bootFirst.startsWith('# <kom-memory-data>') && bootText.includes('降级提示'),
      bootFirst);

    // ---------- 修好配置：降级提示自动消失，不残留 ----------
    write(cfgFile, '{}\n');
    const r2 = kom(['recall'], s);
    assert('F2-b 配置修好后 recall 退出 0 且无降级提示',
      r2.code === 0 && !/降级提示/.test(r2.out), `code=${r2.code} ${r2.out}`);

    // ---------- 未知参数：向后兼容降级，退出 0 并显式提示 ----------
    write(cfgFile, '{"notAParam": 1}\n');
    const r3 = kom(['recall'], s);
    assert('F2-b 未知参数降级退出码 0', r3.code === 0, `code=${r3.code} ${r3.out}${r3.err}`);
    assertIncludes('F2-b 未知参数给中文原因', r3.out + r3.err, '未知参数 notAParam');
    assertIncludes('F2-b 未知参数忽略后继续', r3.out, '未知键已忽略');

    // ---------- 用户输入类：kom config set 值非法仍退出 1 ----------
    write(cfgFile, '{}\n');
    kom(['memver'], s);
    const r4 = kom(['config', 'set', 'budget.logDailyCapKB', '大', '--basis', '测试依据指标'], s);
    assert('F2-b config set 值非法退出码 1', r4.code === 1, `code=${r4.code} ${r4.out}${r4.err}`);
    assertIncludes('F2-b config set 值非法给中文原因', r4.out + r4.err, '整数');

    // ---------- 值合法仍可写（未误伤正常路径） ----------
    const r5 = kom(['config', 'set', 'budget.logDailyCapKB', '20', '--basis', '测试依据指标'], s);
    assert('F2-b config set 合法值退出码 0', r5.code === 0, `code=${r5.code} ${r5.out}${r5.err}`);
    assert('F2-b config set 落盘可读回', /"budget\.logDailyCapKB": 20/.test(read(cfgFile) || ''), read(cfgFile) || '');
  }
}

// 组 134（0.0.70）：F2-c 其余模块迁移与入口收口
// 判据：库层非用户输入类错误一律抛带分级标记的错误（env / invariant），入口 kom.mjs 统一 catch：
// 可降级 → 降级续跑、带标记 → 原中文文案退出 1、未标记 → 「执行失败」退出 1；
// 用户输入类（参数 / 用法）仍归 fail 退出 1，文案口径不变。
function G134() {
  group('其余模块迁移与入口收口：库层抛分级错误、入口按类分流（F2-c）');

  const komSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'kom.mjs')) || '';

  // ---------- 入口收口 ----------
  assert('F2-c 入口 catch 分流可降级错误',
    /isDegradable\(e\)/.test(komSrc) && /# 降级：/.test(komSrc), '');
  assert('F2-c 入口 catch 对带标记错误给原中文文案',
    /e\.komWrite \|\| e\.komRead \|\| e\.komUser \|\| e\.komEnv \|\| e\.komInvariant/.test(komSrc), '');
  assert('F2-c 入口 catch 未标记错误兜底「执行失败」', /执行失败：/.test(komSrc), '');
  assert('F2-c 入口导入 isDegradable',
    // 钉的是「入口必须导入 isDegradable」这一契约；导入列表随其他 base 原语增删可变（R7-18 起）
    /import \{[^}]*\bisDegradable\b[^}]*\} from '\.\/lib\/base\.mjs'/.test(komSrc), '');

  // ---------- 库层迁移：env / invariant 改抛 ----------
  // 守卫钉（R7-06 注记）：以下源码断言是 F2-c 错误分级契约的架构钉（库层只抛分级错误、
  // 退出收敛到入口），与 B21 同类——有意按源码形态钉住，重构改动即误报属预期；分级行为
  // 本身由本文件的行为组与全量 CLI 用例覆盖。
  assert('F2-c memory.mjs 指纹 / 对账改抛分级错误',
    /throw invariantError\(/.test(libSrc('memory.mjs')) && /throw envError\(/.test(libSrc('memory.mjs')), '');
  assert('F2-c project.mjs 缺记忆层改抛 env', /throw envError\(/.test(libSrc('project.mjs')), '');
  assert('F2-c lock.mjs 抢锁失败改抛 env', /throw envError\(/.test(libSrc('lock.mjs')), '');
  assert('F2-c batch.mjs 读失败 / 状态机改抛 env / invariant',
    /throw envError\(/.test(libSrc('batch.mjs')) && /throw invariantError\(/.test(libSrc('batch.mjs')), '');
  assert('F2-c loops.mjs 接力棒缺失改抛 env', /throw envError\(/.test(libSrc('loops.mjs')), '');
  assert('F2-c reflect-eval.mjs 查询集坏改抛 env', /throw envError\(/.test(libSrc('reflect-eval.mjs')), '');
  assert('F2-c search.mjs 参数类改抛 userError（库层不再裸 fail）',
    /throw userError\(/.test(libSrc('search.mjs')) && !/[^e]fail\(/.test(libSrc('search.mjs')), '');

  // ---------- 行为 A：坏 config 下 search 仍可用（降级不连坐主路径） ----------
  {
    const s = fresh();
    write(path.join(MEM(s), 'config.json'), '{ 坏掉的 JSON\n');
    const r = kom(['search', '任何词'], s);
    assert('F2-c 坏 config 下 search 退出码 0（主路径不连坐）',
      r.code === 0, `code=${r.code} ${r.out}${r.err}`);
  }

  // ---------- 行为 B：用户输入类仍退出 1 给中文原因 ----------
  {
    const s = fresh();
    const r = kom(['search'], s);
    assert('F2-c 用户输入类（缺关键词）退出码 1', r.code === 1, `code=${r.code} ${r.out}${r.err}`);
    assertIncludes('F2-c 用户输入类给原用法文案', r.out + r.err, '用法：kom search');
  }

  // ---------- 行为 C：环境读失败类退出 1 给中文原因 ----------
  {
    const s = sandbox({ git: true }); // 不 init：没有记忆层
    const r = kom(['memver'], s);
    assert('F2-c 环境类（无记忆层）退出码 1', r.code === 1, `code=${r.code} ${r.out}${r.err}`);
    assertIncludes('F2-c 环境类给原中文原因', r.out + r.err, '未找到项目记忆');
  }

  // ---------- 行为 D：取值越界属用户输入类，仍退出 1 ----------
  {
    const s = fresh();
    const r = kom(['bench', '--scale', '999999999', '--rounds', '1'], s);
    assert('F2-c 取值越界（用户输入类）退出码 1', r.code === 1, `code=${r.code} ${r.out}${r.err}`);
    assertIncludes('F2-c 取值越界给原中文原因', r.out + r.err, '超出范围');
  }
}

// 组 135（0.0.71 起，0.0.72 补导航竞态，0.0.73 补计划角标，0.0.74 补应用后视图保留）：本地部署控制台 —— 回环安全、dry-run、计划哈希、备份应用与卸载保留用户配置
function G135() {
  group('本地部署控制台：状态投影、预演、安全应用与卸载');

  // R7-06：C1 式安全断言从源码 grep 改为 C2 探针行为断言（bindLoopback / wrongToken401 /
  // noToken / badHost / badOrigin / csp / injectiveFields）——换个写法即漏检的重构脆弱面清除。
  // 探针检查项在下方经 data.checks 泛化成断言，这里不再保留源码正则。

  // R7-16：hook 关联单点——错配注入即报错，真实表关联干净；console 派生（C2 探针）消费声明
  {
    assert('R7-16 真实表 hook 关联干净', editorHookLinkProblem(EDITOR_REGISTRY, HOOK_TARGETS) === '',
      editorHookLinkProblem(EDITOR_REGISTRY, HOOK_TARGETS));
    assert('R7-16 漏声明即报错', editorHookLinkProblem([{ name: 'X' }], HOOK_TARGETS).includes('没有编辑器注册表条目声明'),
      editorHookLinkProblem([{ name: 'X' }], HOOK_TARGETS));
    assert('R7-16 重复关联即报错', editorHookLinkProblem([{ name: 'A', hook: 'dsh' }, { name: 'B', hook: 'dsh' }], HOOK_TARGETS).includes('重复'),
      editorHookLinkProblem([{ name: 'A', hook: 'dsh' }, { name: 'B', hook: 'dsh' }], HOOK_TARGETS));
    assert('R7-16 指向未知目标即报错', editorHookLinkProblem([...EDITOR_REGISTRY, { name: 'A', hook: 'ghost' }], HOOK_TARGETS).includes('未知目标'),
      editorHookLinkProblem([...EDITOR_REGISTRY, { name: 'A', hook: 'ghost' }], HOOK_TARGETS));
  }

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
  const probe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftests', 'fixtures', 'console-probe.mjs');
  const r = spawnSync(process.execPath, [probe], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* 下方报具体现场 */ }
  assert('C2 端到端探针退出 0', r.status === 0, `${r.status} ${r.stdout}\n${r.stderr}`);
  assert('C2 探针返回结构化结果', !!data && typeof data.checks === 'object', r.stdout.slice(0, 500));
  if (data) {
    for (const [name, ok] of Object.entries(data.checks)) assert(`C2 ${name}`, ok === true, String(ok));
    assert('C2 备份落全局 local 且带 manifest', String(data.paths.backup).includes(`${path.sep}local${path.sep}console-backup${path.sep}`), data.paths.backup);
  }

  const navProbe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftests', 'fixtures', 'console-navigation-probe.mjs');
  const navResult = spawnSync(process.execPath, [navProbe], { encoding: 'utf8' });
  assert('C2 首次扫描保留用户视图且计划角标同步', navResult.status === 0, `${navResult.status} ${navResult.stdout}\n${navResult.stderr}`);

  const ro = kom(['console', '--port=0', '--no-open'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('C3 KOM_READ_ONLY=1 拒收控制台', ro.code === 1 && /只读模式/.test(ro.out + ro.err), ro.out + ro.err);
  const badPort = kom(['console', '--port=99999', '--no-open'], s);
  assert('C3 非法端口拒收', badPort.code === 1 && /--port/.test(badPort.out + badPort.err), badPort.out + badPort.err);
}

// 组 136：DSH 技能目录与 Claude Code 钩子桥接插件门禁
function G136() {
  group('DSH 技能目录与钩子桥接插件门禁');

  const s = sandbox({ git: true });
  const profile = path.join(s.tools, '.dsh', 'profiles', 'desktop');
  const config = path.join(profile, 'kom-hooks.json');
  fs.mkdirSync(profile, { recursive: true });
  write(path.join(profile, 'package.json'), '{}\n');
  write(path.join(profile, 'cordis.patch.yml'), '');

  const missing = kom(['hook', 'install', '--target=dsh'], s);
  assert('D4 未安装桥接插件时拒写并提示先安装',
    missing.code === 1 && /请先安装/.test(missing.out + missing.err) && !fs.existsSync(config), missing.out + missing.err);
  const status = kom(['hook', 'status', '--target=dsh'], s);
  assert('D4 status 点名桥接插件缺失',
    status.code === 1 && /请先安装/.test(status.out + status.err), status.out + status.err);

  fs.mkdirSync(path.join(s.tools, '.qoder'), { recursive: true });
  const batch = kom(['hook', 'install'], s);
  assert('D4 批量安装跳过缺插件的 DSH 但不拖垮其他宿主',
    batch.code === 0 && /请先安装/.test(batch.out + batch.err)
    && fs.existsSync(path.join(s.tools, '.qoder', 'settings.json')) && !fs.existsSync(config), batch.out + batch.err);

  const linked = kom(['install', '--link'], s);
  const skill = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
  assert('D4 install --link 认识 DSH 技能目录（落通用根，不重复铺宿主目录）',
    linked.code === 0 && fs.existsSync(skill) && fs.lstatSync(skill).isSymbolicLink()
    && !fs.existsSync(path.join(s.tools, '.dsh', 'skills', 'keep-one-memory')), linked.out + linked.err);

  const probe = path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftests', 'fixtures', 'dsh-hook-probe.mjs');
  const r = spawnSync(process.execPath, [probe], {
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* 下方报具体现场 */ }
  assert('D4 DSH 探针退出 0', r.status === 0, `${r.status} ${r.stdout}\n${r.stderr}`);
  assert('D4 DSH 探针返回结构化结果', !!data && typeof data.checks === 'object', r.stdout.slice(0, 500));
  if (data) {
    for (const [name, ok] of Object.entries(data.checks)) assert(`D4 ${name}`, ok === true, String(ok));
  }

  // R7-09：configPath 落点校验——插件齐全但挂载指向 profile 外时拒装，口径对齐妙手越界检查；
  // 探针跑完后重设插件状态，不影响上方 D4 各前提
  {
    write(path.join(profile, 'package.json'), JSON.stringify({ dependencies: { '@deepseek-ai/dsh-hooks-claude-code': '^1.0.0' } }));
    fs.mkdirSync(path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code'), { recursive: true });
    write(path.join(profile, 'node_modules', '@deepseek-ai', 'dsh-hooks-claude-code', 'package.json'), '{}\n');
    const outside = path.join(s.dir, 'outside-kom-hooks.json');
    write(path.join(profile, 'cordis.patch.yml'),
      `- id: bridge\n  name: ${'@deepseek-ai/dsh-hooks-claude-code'}\n  configPath: ${JSON.stringify(outside)}\n`);
    const oob = kom(['hook', 'install', '--target=dsh'], s);
    assert('R7-09 configPath 越出 profile 拒装且不落盘',
      oob.code === 1 && /落在 DSH profile 目录之外/.test(oob.out + oob.err) && !fs.existsSync(outside), oob.out + oob.err);
    const oobStatus = kom(['hook', 'status', '--target=dsh'], s);
    assert('R7-09 status 点名越界 configPath', /profile 目录之外/.test(oobStatus.out + oobStatus.err), oobStatus.out + oobStatus.err);
  }
}

// 组 137（0.0.76）：RT-2 散场证据按会话归属 —— 同日多场互不覆盖、缺开场判未知、归属不明判无法归属
// 判据（排期卡 RT-2）：每场会话一条独立记录；缺本场开场不再回退别的会话或别的日期，标 unknown；
// 同日多场并存、日志 mtime 落在多条场次窗口内时标 ambiguous，不把任何一场判成已收尾；
// 未收尾率的分母只含可判定场次，unknown / ambiguous 单列。
function G137() {
  group('RT-2 散场证据按会话归属：多场不覆盖、未知与无法归属单列');

  const sessionsDir = (s) => path.join(MEM(s), 'local', 'pending', 'sessions');
  const legacyPath = (s) => path.join(MEM(s), 'local', 'pending', `${TODAY}.json`);
  const records = (s) => {
    const dir = path.join(sessionsDir(s), TODAY);
    let names = [];
    try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort(); } catch { return []; }
    return names.map(n => {
      try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { return null; }
    }).filter(Boolean);
  };
  // 每例都从「记忆层已入库」开始：capture 只认限定 memDir 的未提交变更
  const base = () => {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.keep-memory']);
    g(['commit', '-qm', 'memory baseline']);
    return s;
  };
  const touch = (s, tag) => {
    const p = path.join(MEM(s), 'open-loops.md');
    fs.writeFileSync(p, `${fs.readFileSync(p, 'utf8')}\n- 组 137 ${tag}\n`, 'utf8');
  };
  const hook = (s, args, input) => kom(args, s, { cwd: s.home, input: JSON.stringify(input) });

  // ① 同日三场先后散场：三份记录都在，入口/会话互不覆盖，且不再产生按日单槽
  {
    const s = base();
    for (const [sid, entry] of [['sess-A', 'qoder-cn'], ['sess-B', 'codebuddy'], ['sess-C', 'trae']]) {
      hook(s, ['boot', '--format=plain'], { cwd: s.proj, session_id: sid });
      touch(s, sid);
      hook(s, ['capture', '--hook', `--entry=${entry}`], { cwd: s.proj, session_id: sid });
    }
    const rs = records(s);
    assert('RT-2 同日三场各留一条记录', rs.length === 3, `实得 ${rs.length} 条：${JSON.stringify(rs.map(r => r.session))}`);
    const byId = new Map(rs.map(r => [String(r.session), r]));
    assert('RT-2 三场会话 id 互不覆盖', ['sess-A', 'sess-B', 'sess-C'].every(id => byId.has(id)),
      JSON.stringify(rs.map(r => r.session)));
    assert('RT-2 入口互不覆盖', ['qoder-cn', 'codebuddy', 'trae'].every(e => rs.some(r => r.entry === e)),
      JSON.stringify(rs.map(r => r.entry)));
    assert('RT-2 新写入不再产生按日单槽', !fs.existsSync(legacyPath(s)), legacyPath(s));
    assert('RT-2 记录带本场开场时间',
      rs.every(r => typeof r.sessionStart === 'number' && r.sessionStart > 0), JSON.stringify(rs.map(r => r.sessionStart)));
  }

  // ② 缺本场开场：判 unknown，不借别的会话或跨日旧起点
  {
    const s = base();
    hook(s, ['boot', '--format=plain'], { cwd: s.proj, session_id: 'sess-known' });
    touch(s, 'unknown-case');
    const r = hook(s, ['capture', '--hook'], { cwd: s.proj, session_id: 'sess-never-booted' });
    const rs = records(s);
    const rec = rs.find(x => x.session === 'sess-never-booted');
    assert('RT-2 缺本场开场仍落一条记录', !!rec, r.out + r.err + JSON.stringify(rs));
    assert('RT-2 缺本场开场记 sessionStart=null', rec && rec.sessionStart === null, JSON.stringify(rec));
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-2 status 把缺开场单列为未知', st.out, '未知');
  }

  // ③ 单会话：日志落在本场窗口内判已收尾；没写日志判未收尾
  {
    const s = base();
    hook(s, ['boot', '--format=plain'], { cwd: s.proj, session_id: 'sess-ok' });
    write(path.join(MEM(s), 'log', `${TODAY}.md`), '# 日志\n');
    touch(s, 'flushed');
    hook(s, ['capture', '--hook'], { cwd: s.proj, session_id: 'sess-ok' });
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-2 单会话写日志判已收尾', st.out, '已收尾 1');
    assert('RT-2 单会话无未知', !/未知 [1-9]/.test(st.out), st.out);
  }
  {
    const s = base();
    hook(s, ['boot', '--format=plain'], { cwd: s.proj, session_id: 'sess-no-log' });
    touch(s, 'unflushed');
    hook(s, ['capture', '--hook'], { cwd: s.proj, session_id: 'sess-no-log' });
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-2 单会话没写日志判未收尾', st.out, '未收尾 1');
  }

  // ④ 同日两场并存、日志无法证明属于哪一场：两场都标无法归属，谁都不判已收尾
  {
    const s = base();
    hook(s, ['boot', '--format=plain'], { cwd: s.proj, session_id: 'sess-P' });
    touch(s, 'P');
    hook(s, ['boot', '--format=plain'], { cwd: s.proj, session_id: 'sess-Q' });
    touch(s, 'Q');
    // 日志写在两场开场之后：mtime 同时落在两场窗口内
    write(path.join(MEM(s), 'log', `${TODAY}.md`), '# 日志\n');
    hook(s, ['capture', '--hook'], { cwd: s.proj, session_id: 'sess-P' });
    hook(s, ['capture', '--hook'], { cwd: s.proj, session_id: 'sess-Q' });
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-2 同日多场日志归属不明单列', st.out, '无法归属');
    assert('RT-2 归属不明时不判任何一场已收尾', !/已收尾 [1-9]/.test(st.out), st.out);
    assertIncludes('RT-2 未收尾率分母只含可判定场次', st.out, '分母');
  }

  // ⑤ 旧版按日文件仍可读：手工 capture 写旧形态，recall 照旧提示
  {
    const s = base();
    touch(s, 'legacy');
    const r = kom(['capture'], s);
    assert('RT-2 手工 capture 仍写旧形态', fs.existsSync(legacyPath(s)), r.out + r.err);
    const rc = kom(['recall'], s);
    assertIncludes('RT-2 旧形态仍被 recall 消费', rc.out, '待补证据');
  }

  // ⑥ R7-01：散场证据走原子写单点——强杀在 rename 前，目标文件保持上一版完整，
  // 不再产生被 readJson 丢成 unknown 的半截 JSON；临时件也不冒充证据记录。
  {
    const s = base();
    const modUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'pending.mjs')).href;
    const run = (payload, env) => spawnSync(process.execPath, ['--input-type=module', '-e',
      `const { writeRecord } = await import(${JSON.stringify(modUrl)});`
      + `writeRecord({ root: ${JSON.stringify(s.proj)}, memDir: ${JSON.stringify(MEM(s))} }, ${JSON.stringify(TODAY)}, 'r7-kill', ${JSON.stringify(payload)});`,
    ], { encoding: 'utf8', env: { ...process.env, ...(env || {}) } });
    const v1 = { firstAt: 1, lastAt: 2, runs: 1, files: [], commits: [], focus: 'R7V1', next: [], logExists: true };
    const first = run(v1);
    const dir = path.join(MEM(s), 'local', 'pending', 'sessions', TODAY);
    const file = path.join(dir, fs.readdirSync(dir).find(f => f.endsWith('.json')));
    assert('R7-01 首版证据完整落盘', first.status === 0 && JSON.parse(fs.readFileSync(file, 'utf8')).focus === 'R7V1', first.stderr);
    const killed = run({ ...v1, focus: 'R7V2' }, { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'atomic-mid' });
    assert('R7-01 强杀夹具成立（SIGKILL）', killed.code !== 0, `status=${killed.status} ${killed.stderr}`);
    const after = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert('R7-01 强杀后目标仍是完整上一版', after.focus === 'R7V1', JSON.stringify(after).slice(0, 200));
    assert('R7-01 临时件不冒充证据记录', fs.readdirSync(dir).filter(f => f.endsWith('.json')).length === 1, fs.readdirSync(dir).join(','));
  }
}

// 组 138（0.0.77）：RT-4 接力棒对权威状态做漂移检查
// 判据（排期卡 RT-4）：status / doctor 对可机械核对的声明做一致性检查，点名「接力棒原话」与
// 「权威现值」并给文件行号；只报告不自动改写；status 只告警恒退出 0，doctor 计入 issues 退 1；
// 误报防护只认结构化句式（版本号、`N 条`、`- [x]` 勾选），换防快照与正文 ✅ 都不作数。
function G138() {
  group('RT-4 接力棒漂移检查：版本串 / 待裁决条数 / 勾选态与权威现值对账');

  const PKG = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'package.json')) || '{}');
  const AUTHORITATIVE = String(PKG.version || '');
  const loopsPath = (s) => path.join(MEM(s), 'open-loops.md');
  const base = () => {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    return s;
  };
  // 整份重写接力棒：内容全由用例指定，避免 init 模板里的既有条目干扰判定
  const setLoops = (s, { focus = '- [ ] 焦点条目', next = ['- [ ] 下一步条目 A'], note = ['- 版本 9.9.9；HEAD abc1234'] } = {}) => {
    const md = [
      '# 未竟事项（open-loops）', '',
      `> 最后更新：${TODAY}`, '',
      '## 当前焦点', focus, '',
      '## 下一步', ...next, '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '',
      ...note, '',
    ].join('\n');
    write(loopsPath(s), md);
    return md;
  };
  const driftLine = (out, needle) => new RegExp(`接力棒原话「[^」]*${needle}`).test(out);

  // ① 版本串：接力棒写旧水位 → status 点名原话与权威现值并给行号，doctor 退出非零，且不改写原文
  {
    const s = base();
    const md0 = setLoops(s);
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-4 版本串漂移被点名', st.out, '接力棒漂移');
    assert('RT-4 点名接力棒原话', driftLine(st.out, '9\\.9\\.9'), st.out);
    assert('RT-4 点名权威现值', st.out.includes(AUTHORITATIVE), `${AUTHORITATIVE} 未出现：${st.out}`);
    assertIncludes('RT-4 给出文件行号', st.out, 'open-loops.md:');
    assert('RT-4 status 只告警不退出非零', st.code === 0, `code=${st.code} ${st.err}`);
    const dr = kom(['doctor'], s);
    assert('RT-4 doctor 对漂移退出非零', dr.code === 1, `code=${dr.code} ${dr.out}${dr.err}`);
    assertIncludes('RT-4 doctor 也点名漂移', dr.out, '接力棒漂移');
    assert('RT-4 不改写接力棒原文', read(loopsPath(s)) === md0, '接力棒被改写了');
  }

  // ② 负向探针的反面：把旧串改成权威版本 → 告警自动消失、doctor 恢复绿灯
  {
    const s = base();
    setLoops(s, { note: [`- 版本 ${AUTHORITATIVE}；HEAD abc1234`] });
    const st = kom(['status', '--metrics'], s);
    assert('RT-4 同版本后不再告警', !st.out.includes('接力棒漂移'), st.out);
    const dr = kom(['doctor'], s);
    assert('RT-4 同版本 doctor 恢复绿灯', dr.code === 0, `code=${dr.code} ${dr.out}${dr.err}`);
  }

  // ③ 待裁决条数：接力棒写 0 条，漏检账本实有 1 条自动账 → 点名「0 条 vs 1 条」
  {
    const s = base();
    setLoops(s, { note: ['- 当前账本 0 条待裁决（漏检账本口径）'] });
    write(path.join(MEM(s), 'local', 'reflect', 'misses.jsonl'),
      `${JSON.stringify({ date: TODAY, q: '漂移探针查询', src: 'search-zero' })}\n`);
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-4 待裁决条数漂移被点名', st.out, '接力棒漂移');
    assert('RT-4 点名接力棒原话 0 条', driftLine(st.out, '0 条待裁决'), st.out);
    assert('RT-4 点名权威现值 1 条', /权威现值「1 条待裁决/.test(st.out), st.out);
  }

  // ④ 勾选态：下一步里已被勾选的条目仍在未勾区 → 点名；正文出现 ✅ 但没勾的行不报
  {
    const s = base();
    setLoops(s, { next: ['- [x] 已完成的条目', '- [ ] 正文带 ✅ 但没勾的条目'] });
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-4 已勾选仍在未勾区被点名', st.out, '接力棒漂移');
    assert('RT-4 点名那条已勾选条目', driftLine(st.out, '已完成的条目'), st.out);
    assert('RT-4 正文 ✅ 不作数（B77 单点）', !/接力棒原话「[^」]*正文带 ✅/.test(st.out), st.out);
  }

  // ⑤ 已进入当日日志「完成」但仍留在未勾区 → 点名
  {
    const s = base();
    setLoops(s, { next: ['- [ ] 条目 B 已完成'] });
    write(path.join(MEM(s), 'log', `${TODAY}.md`),
      `# ${TODAY} 工作日志\n\n## 完成\n\n- 09:00 条目 B 已完成\n\n## 结论 / 踩坑\n\n## 未竟（同步到 open-loops）\n`);
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-4 日志已完成仍在未勾区被点名', st.out, '接力棒漂移');
    assert('RT-4 点名那条日志已完成条目', driftLine(st.out, '条目 B 已完成'), st.out);
  }

  // ⑥ 换防快照是历史记录，不是现值声明 → 不报。
  //    夹具要点：备注段必须写权威版本（否则它自己就构成真漂移，快照反而被淹），
  //    这样「不报」只能由「快照被跳过」解释。
  {
    const s = base();
    setLoops(s, {
      next: ['- （接自焦点 2026-11-24）旧快照：版本 9.9.9 已落档'],
      note: [`- 版本 ${AUTHORITATIVE}；HEAD abc1234`],
    });
    const st = kom(['status', '--metrics'], s);
    assert('RT-4 换防快照里的旧版本不误报', !st.out.includes('接力棒漂移'), st.out);
  }

  // ⑦ 回滚口径：单项检查可按配置关闭
  {
    const s = base();
    setLoops(s);
    const set = kom(['config', 'set', 'drift.skip', 'version', '--basis', '验证单项检查可关闭'], s);
    assert('RT-4 漂移单项可关', set.code === 0, set.out + set.err);
    const st = kom(['status', '--metrics'], s);
    assert('RT-4 关闭版本检查后不再报该项', !st.out.includes('接力棒漂移'), st.out);
  }

  // ⑧ 版本串的扫描面含「当前焦点」：焦点写着旧水位也要点名（卡片要求焦点/下一步中的版本串）
  {
    const s = base();
    setLoops(s, { focus: '- [ ] 收尾 版本 9.9.9 的遗留', note: [`- 版本 ${AUTHORITATIVE}`] });
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-4 焦点里的旧版本也被点名', st.out, '接力棒漂移');
    assert('RT-4 点名焦点那条原话', driftLine(st.out, '9\\.9\\.9'), st.out);
  }

  // ⑨ 批次卡态：焦点写「执行 <批次> · <卡>」，但该卡在批次文件里已完成 → 点名
  {
    const s = base();
    setLoops(s, { focus: '- [ ] 执行 甲批次 · W1 收尾', note: [`- 版本 ${AUTHORITATIVE}`] });
    write(path.join(MEM(s), 'batches', '2026-11-01-甲批次.md'),
      '# 批次：甲批次\n\n> 开始：2026-11-01 · 状态：进行中\n\n## 卡片\n\n- [x] W1 卡一\n- [ ] W2 卡二\n');
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RT-4 批次卡态矛盾被点名', st.out, '接力棒漂移');
    assert('RT-4 点名那张已完成的卡', /权威现值「[^」]*W1/.test(st.out), st.out);
  }

  // ⑩ 批次卡态的反面：卡仍未勾 → 不报（防止把正常在途误报成漂移）
  {
    const s = base();
    setLoops(s, { focus: '- [ ] 执行 甲批次 · W2 收尾', note: [`- 版本 ${AUTHORITATIVE}`] });
    write(path.join(MEM(s), 'batches', '2026-11-01-甲批次.md'),
      '# 批次：甲批次\n\n> 开始：2026-11-01 · 状态：进行中\n\n## 卡片\n\n- [x] W1 卡一\n- [ ] W2 卡二\n');
    const st = kom(['status', '--metrics'], s);
    assert('RT-4 在途卡不误报', !st.out.includes('接力棒漂移'), st.out);
  }
}

// 组 139（0.0.78）：RT-1 注入预算按实际渲染载荷计量
function G139() {
  group('RT-1 实际注入载荷：摘要超限负向探针 / JSON 包装分层');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(s.home, 'profile.md'), '# 全局偏好\n\n- 短偏好\n');
  write(path.join(s.home, 'coding-style.md'), '# 编码风格\n\n- 短风格\n');
  write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
  write(path.join(MEM(s), 'open-loops.md'), `# 接力棒\n\n## 当前焦点\n\n- [ ] 必保留焦点\n\n## 下一步\n\n${'- 下一步占位：必须进入大棒摘要\n'.repeat(45)}\n## 悬而未决\n\n## 备注 / 现场状态\n`);
  write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 3, 'budget.batonDigestKB': 1 }));
  for (let i = 0; i < 7; i++) {
    const day = i === 0 ? TODAY : DAYS_AGO(i);
    write(path.join(MEM(s), 'log', `${day}.md`),
      `# ${day} 日志\n\n## 完成\n\n- 09:00 ${'摘要载荷'.repeat(30)}甲${i}\n- 10:00 ${'摘要载荷'.repeat(30)}乙${i}\n\n## 结论 / 踩坑\n\n## 未竟（同步到 open-loops）\n`);
  }
  const sourceFiles = [
    path.join(s.home, 'profile.md'), path.join(s.home, 'coding-style.md'),
    path.join(MEM(s), 'INDEX.md'), path.join(MEM(s), 'open-loops.md'),
    path.join(MEM(s), 'log', `${TODAY}.md`),
  ];
  const sourceBytes = sourceFiles.reduce((n, p) => n + fs.statSync(p).size, 0);
  assert('RT-1 夹具源文件低于预算（旧口径会漏报）', sourceBytes < 3 * 1024, String(sourceBytes));

  const boot = kom(['boot', '--format=json'], s);
  let json = null;
  try { json = JSON.parse(boot.out); } catch { /* 断言里报 */ }
  const context = json?.hookSpecificOutput?.additionalContext || '';
  const metric = context.match(/INJECT  实际载荷 (\d+)B \/ 预算 (\d+)B · 必读文件 (\d+)B · 摘要 (\d+)B · 提醒 (\d+)B · 现场 (\d+)B · 数据 (\d+)B · 最大 (\S+) (\d+)B/);
  assert('RT-1 负向探针：旧实现未按实际载荷截断', boot.code === 0 && Buffer.byteLength(context, 'utf8') <= 3 * 1024,
    `实际 ${Buffer.byteLength(context, 'utf8')}B：${context.slice(-500)}${boot.err}`);
  assert('RT-1 仪表字节等于 additionalContext 实际字节', !!metric && Number(metric[1]) === Buffer.byteLength(context, 'utf8'), context.slice(-500));
  assert('RT-1 五类分解加和等于总载荷', !!metric && [3, 4, 5, 6, 7].reduce((n, i) => n + Number(metric[i]), 0) === Number(metric[1]), context.slice(-500));
  assert('RT-1 JSON 包装字节单列且不混入预算', !!json?.injection && json.injection.payloadBytes === Buffer.byteLength(context, 'utf8')
    && json.injection.wrapperBytes === Buffer.byteLength(boot.out, 'utf8') - Buffer.byteLength(context, 'utf8'), boot.out.slice(-300));
  assertIncludes('RT-1 超限压缩显式报省略数', context, '已省略');
  assertIncludes('RT-1 保留焦点', context, '必保留焦点');
  assertIncludes('RT-1 保留当前日志入口', context, `LOG    ${path.join(MEM(s), 'log', `${TODAY}.md`)}`);

  const recall = kom(['recall'], s);
  const recallMetric = recall.out.match(/INJECT  实际载荷 (\d+)B/);
  assert('RT-1 recall 仪表等于自身输出字节', !!recallMetric && Number(recallMetric[1]) === Buffer.byteLength(recall.out, 'utf8'), recall.out.slice(-500));
  const status = kom(['status', '--metrics'], s);
  assert('RT-1 status 复用同一实际载荷口径', !!recallMetric && status.out.includes(`实际注入载荷 ${recallMetric[1]}B`), status.out);

  // ② 没有摘要超限时， reminders 仍按实际字节参与预算并优先压缩。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'), `# 接力棒\n\n## 当前焦点\n\n- [ ] 提醒压缩焦点\n\n## 下一步\n\n${Array.from({ length: 20 }, (_, i) => `- 事项 ${i + 1}`).join('\n')}\n\n## 悬而未决\n\n## 备注 / 现场状态\n`);
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 2, 'budget.nextInjectItems': 1 }));
    const dead = Array.from({ length: 12 }, (_, i) => `C:/不存在的记忆路径/${String(i).padStart(2, '0')}/${'长路径'.repeat(12)}.md`).map(p => `\`${p}\``).join('\n');
    write(path.join(s.tools, '.claude', 'CLAUDE.md'), `<!-- keep-one-memory:start -->\n${dead}\n<!-- keep-one-memory:end -->\n`);
    const r = kom(['boot'], s);
    assert('RT-1 提醒超限也能压回预算', r.code === 0 && Buffer.byteLength(r.out, 'utf8') <= 2 * 1024, r.out.slice(-500));
    assert('RT-1 提醒省略显式计数', /已省略摘要 0 行 \/ 提醒 [1-9]\d* 行/.test(r.out), r.out.slice(-500));
    assert('RT-1 被压缩的提醒不再注入', !r.out.includes('「下一步」20 条超开场上限'), r.out);
    assertIncludes('RT-1 压缩后保留检索入口', r.out, 'kom search <关键词> 取回');
  }

  // ③ 必读入口本身超预算时不能静默截断，必须告警并说明剩余项。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const layers = [];
    for (let i = 0; i < 24; i++) {
      const dir = path.join(s.proj, `关联层-${String(i).padStart(2, '0')}-${'长目录名'.repeat(8)}`, '.keep-memory');
      write(path.join(dir, 'open-loops.md'), '# 关联层接力棒\n');
      layers.push(`"${path.relative(s.proj, dir).split(path.sep).join('/')}"`);
    }
    write(path.join(MEM(s), 'INDEX.md'), `# 索引\n\n关联层: ${layers.join(' ')}\n`);
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 1 }));
    const r = kom(['boot', '--verbose'], s);
    assert('RT-1 必读项超预算时显式告警', r.out.includes('无法压到预算内'), r.out.slice(-500));
    assertIncludes('RT-1 告警说明剩余项', r.out, '剩余项：必读文件 / 现场');
    assert('RT-1 无法压缩时仍保留全部关联层入口', (r.out.match(/^RELATED /gm) || []).length === 24, r.out);
    assert('RT-1 告警不冒充预算内', /INJECT  实际载荷 (\d+)B \/ 预算 1024B/.test(r.out)
      && Number(r.out.match(/INJECT  实际载荷 (\d+)B/)[1]) > 1024, r.out.slice(-300));
  }

  // ④ 当前日志尾部提示与代码围栏原文不因预算压缩而消失或被改写。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = `# 接力棒\n\n## 当前焦点\n\n- [ ] 围栏保留\n\n## 下一步\n\n## 悬而未决\n\n## 备注 / 现场状态\n\n### 调试现场\n\n\`\`\`md\n- [x] 围栏里的假完成态\n${'围栏原文不得截断'.repeat(20)}\n\`\`\`\n`;
    write(path.join(MEM(s), 'open-loops.md'), loops);
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY} 日志\n\n## 结论 / 踩坑\n\n${Array.from({ length: 200 }, (_, i) => `- 日志尾行 ${i + 1}：${'正文'.repeat(30)}`).join('\n')}\n`);
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 1, 'budget.logInjectKB': 1, 'budget.logTailLines': 10 }));
    const beforeLoops = read(path.join(MEM(s), 'open-loops.md'));
    const beforeLog = read(path.join(MEM(s), 'log', `${TODAY}.md`));
    const boot = kom(['boot'], s);
    assertIncludes('RT-1 保留当前日志有效尾部提示', boot.out, '开场只读文末最近 10 行');
    assertIncludes('RT-1 保留当前日志路径', boot.out, `LOG    ${path.join(MEM(s), 'log', `${TODAY}.md`)}`);
    const recall = kom(['recall'], s);
    assert('RT-1 预算压缩不改写围栏原文', read(path.join(MEM(s), 'open-loops.md')) === beforeLoops, 'open-loops 被改写');
    assert('RT-1 预算压缩不改写当前日志', read(path.join(MEM(s), 'log', `${TODAY}.md`)) === beforeLog, '日志被改写');
    assert('RT-1 围栏用例 recall 仍成功', recall.code === 0, recall.out + recall.err);
  }
}

export const groups = [
  { n: 128, fn: G128 },
  { n: 129, fn: G129 },
  { n: 130, fn: G130 },
  { n: 131, fn: G131 },
  { n: 132, fn: G132 },
  { n: 133, fn: G133 },
  { n: 134, fn: G134 },
  { n: 135, fn: G135 },
  { n: 136, fn: G136 },
  { n: 137, fn: G137 },
  { n: 138, fn: G138 },
  { n: 139, fn: G139 },
];