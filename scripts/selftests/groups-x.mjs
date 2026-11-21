// 组 128（0.0.65）：P7 严格 AND 度量通道（前置清单 §三 P7 / §四）
// 判据：度量路径（bench / --eval / --replay / --scale / --bloat AND 基线）必须量「字面严格 AND」——
// 不吃 glossary 扩展、不吃零命中降级、不吃 minCov 放宽；单点 searchStrict，禁止散写 degrade:false。
// 这里钉住：glossary 词条漂移不影响度量分数（行为探针）、用户侧扩展/降级不受影响、
// 五个度量入口全走单点（源码守卫）、strict 参数不泄漏到用户侧。
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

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

export const groups = [
  { n: 128, fn: G128 },
];