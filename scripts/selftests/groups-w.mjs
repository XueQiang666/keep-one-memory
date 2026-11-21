// 组 127（0.0.64）：P6 候选膨胀压测（方案 A 前置清单 §三 P6 / §四）
// 判据：A（minCov=ceil(n/2)）任一档触发 BM25_MAX_DOCS=200 尾部降级 → 「一放宽就撞降级」，A 出局。
// 这里钉住：评测专用放宽参数的语义与夹取、双模式对照的候选数/膨胀/降级标记、
// 判定单点、账本落盘与隔离（不碰共享层）、四口径互斥、默认行为逐字节不变。
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, benchJson, group, kom, read, sandbox, snapShared, write, presentedLines } from '../selftest-harness.mjs';
import { BM25_MAX_DOCS } from '../lib/search.mjs';
import { judgeBloat, parseBloatSizes } from '../lib/bloat.mjs';

const bloatLines = (s) => (read(path.join(MEM(s), 'local', 'reflect', 'bloat.jsonl')) || '')
  .split(/\r?\n/).filter(Boolean);

function fresh() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function G127() {
  group('P6 候选膨胀压测：严格 AND vs 方案 A 的候选面与尾部降级');

  // ---------- ① 小档功能：双模式对照 + 膨胀倍数 + JSON 纯净 + 账本 ----------
  {
    const s = fresh();
    const before = snapShared(s);
    const presentedBefore = presentedLines(s);
    const r = kom(['bench', '--bloat', '120,60', '--rounds', '2', '--json'], s);
    assert('P6 bloat 退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 300)}`);
    const j = benchJson(r);
    assert('P6 --json 纯 JSON 且 kind=bloat', !!j && j.kind === 'bloat', (r.out || '').slice(0, 200));
    if (j) {
      assert('P6 档位去重升序', j.sizes.map(x => x.n).join(',') === '60,120', JSON.stringify(j.sizes.map(x => x.n)));
      for (const row of j.sizes) {
        assert(`P6 @${row.n} 两个查询组（n=3/n=4）`, row.queries.length === 2 && row.queries.map(q => q.groups).join(',') === '3,4',
          JSON.stringify(row.queries.map(q => q.groups)));
        const q3 = row.queries[0];
        // 夹具口径：every=全部含第 2 词，half=前一半含第 3 词 → AND 命中 half，A 命中 every
        assert(`P6 @${row.n} n=3 AND 候选 = half`, q3.and.hits === Math.ceil(row.n / 2), `and=${q3.and.hits}`);
        assert(`P6 @${row.n} n=3 A 候选 = every`, q3.a.hits === row.n, `a=${q3.a.hits}`);
        assert(`P6 @${row.n} n=3 膨胀 ×2`, q3.inflation === 2, String(q3.inflation));
        assert(`P6 @${row.n} n=3 minCov 口径`, q3.and.minCov === 3 && q3.a.minCov === 2, `${q3.and.minCov}/${q3.a.minCov}`);
        const q4 = row.queries[1];
        assert(`P6 @${row.n} n=4 AND 零命中（生僻词全语料不出现）`, q4.and.hits === 0, String(q4.and.hits));
        assert(`P6 @${row.n} n=4 A 捞回 every（ceil(4/2)=2）`, q4.a.hits === row.n, String(q4.a.hits));
        assert(`P6 @${row.n} AND 零命中膨胀记 null 不假造倍数`, q4.inflation === null, String(q4.inflation));
        assert(`P6 @${row.n} 小档不触发尾部降级`, !q3.a.degraded && !q3.and.degraded && q3.a.bm25Tail === 0,
          JSON.stringify({ a: q3.a.bm25Tail, and: q3.and.bm25Tail }));
        for (const m of [q3.and, q3.a]) {
          assert(`P6 @${row.n} 耗时字段齐备且 p95≥p50`, ['coldMs', 'hotP50Ms', 'hotP95Ms'].every(k => Number.isFinite(m[k])) && m.hotP95Ms >= m.hotP50Ms,
            JSON.stringify(m));
        }
      }
      assert('P6 小档判定不出局', j.judge.aDegrades === false && j.judge.andDegrades === false, JSON.stringify(j.judge));
      assert('P6 判定带 BM25 上限单点', j.judge.bm25MaxDocs === BM25_MAX_DOCS, String(j.judge.bm25MaxDocs));
    }
    const rows = bloatLines(s);
    assert('P6 账本每档一行', rows.length === 2, String(rows.length));
    const recs = rows.map(l => { try { return JSON.parse(l); } catch { return null; } });
    assert('P6 账本标 cmd 且同 run', recs.every(o => o && o.cmd === 'bench-bloat' && o.run === recs[0].run), rows.join('|').slice(0, 200));
    assert('P6 压测不写共享记忆层', snapShared(s) === before, '共享层被改动');
    assert('P6 压测不写展示账', presentedLines(s) === presentedBefore, `${presentedBefore} -> ${presentedLines(s)}`);
  }

  // ---------- ② 大档触发：A 撞 BM25_MAX_DOCS 尾部降级 → 出局判据 ----------
  {
    const s = fresh();
    // 300 文档：n=3 AND 候选 150（不超限）、A 候选 300（超限 100）——恰好隔离出「A 才撞」
    const r = kom(['bench', '--bloat', '300', '--rounds', '2', '--json'], s);
    assert('P6 大档退出 0', r.code === 0, `exit=${r.code} ${(r.err || '').slice(0, 300)}`);
    const j = benchJson(r);
    if (j) {
      const q3 = j.sizes[0].queries[0];
      assert('P6 @300 AND 不降级（150 ≤ 200）', !q3.and.degraded && q3.and.hits === 150, JSON.stringify(q3.and));
      assert('P6 @300 A 降级（300 > 200，尾部 100）', q3.a.degraded && q3.a.bm25Tail === 100, JSON.stringify(q3.a));
      assert('P6 判定：一放宽就撞降级', j.judge.aDegrades === true && /一放宽就撞降级/.test(j.judge.verdict), JSON.stringify(j.judge));
      assert('P6 出局判定点名档位与尾部数', j.judge.aDegradeAt.some(x => x.includes('@300') && x.includes('100')), JSON.stringify(j.judge.aDegradeAt));
      assert('P6 AND 基线自身未降级（对照成立）', j.judge.andDegrades === false, JSON.stringify(j.judge));
    }
    const plain = kom(['bench', '--bloat', '300', '--rounds', '2'], s);
    assertIncludes('P6 文本输出带出局判定', plain.out, '一放宽就撞降级');
    assertIncludes('P6 文本输出带尾部降级标注', plain.out, '尾部降级');
  }

  // ---------- ③ 判定单点：AND 自身超限时不冒充 A 的出局证据 ----------
  {
    const rows = [{ n: 500, queries: [{ groups: 3, and: { hits: 250, degraded: true, bm25Tail: 50 }, a: { hits: 500, degraded: true, bm25Tail: 300 }, inflation: 2 }] }];
    const j = judgeBloat(rows);
    assert('P6 AND 基线也降级时如实标注', j.andDegrades === true && j.aDegrades === true, JSON.stringify(j));
    const clean = [{ n: 100, queries: [{ groups: 3, and: { hits: 50, degraded: false, bm25Tail: 0 }, a: { hits: 100, degraded: false, bm25Tail: 0 }, inflation: 2 }] }];
    assert('P6 全绿档不出局', judgeBloat(clean).aDegrades === false, '');
    assert('P6 空输入不崩', judgeBloat([]).aDegrades === false && judgeBloat(null).aDegrades === false, '');
  }

  // ---------- ④ 入参与互斥 ----------
  {
    const s = fresh();
    assert('P6 档位解析去重升序', parseBloatSizes('200,100,200', undefined).sizes.join(',') === '100,200', '');
    assert('P6 默认轮次 5', parseBloatSizes('100', undefined).rounds === 5, '');
    for (const [args, name] of [
      [['bench', '--bloat', '100', '--scale', '100'], 'scale'],
      [['bench', '--bloat', '100', '--pairwise', '100'], 'pairwise'],
      [['bench', '--bloat', '100', '--from', 'x.jsonl'], 'from'],
    ]) {
      const r = kom(args, s);
      assert(`P6 bloat 与 ${name} 互斥`, r.code === 1 && /不能与|互斥/.test(r.err + r.out), r.err || r.out);
    }
    const bad = kom(['bench', '--bloat', 'abc'], s);
    assert('P6 非整数档位拒收', bad.code === 1 && /正整数/.test(bad.err), bad.err);
    const zero = kom(['bench', '--bloat', '0'], s);
    assert('P6 零档拒收', zero.code === 1 && /范围/.test(zero.err), zero.err);
    const rounds = kom(['bench', '--bloat', '100', '--rounds', '21'], s);
    assert('P6 轮次越界拒收', rounds.code === 1 && /1\.\.20/.test(rounds.err), rounds.err);
    const verbose = kom(['bench', '--bloat', '100', '--verbose'], s);
    assert('P6 verbose 不适用拒收', verbose.code === 1 && /--from/.test(verbose.err), verbose.err);
  }

  // ---------- ⑤ 评测参数不泄漏到用户侧 + 默认行为不变 ----------
  {
    const s = fresh();
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n### 2026-11-15 · 燃料账户\n\n- 燃料账户按卷分配\n');
    const r1 = kom(['search', '燃料账户'], s);
    const r2 = kom(['search', '燃料账户'], s);
    assert('P6 用户侧 search 输出逐字稳定（放宽参数未泄漏）', r1.out === r2.out && r1.code === 0, r1.out.slice(0, 200));
    assert('P6 用户侧命中语义不变（AND 全组）', r1.out.includes('共 1 处命中'), r1.out);
    const leak = kom(['search', '燃料账户', '--min-cov', '1'], s);
    assert('P6 用户侧不暴露 minCov 开关', leak.code === 1 && /未知开关|不适用/.test(leak.err), leak.err);
    // 源码守卫：override 只在评测参数里，主路径默认 null；夹取在 1..组数
    const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'search.mjs')) || '';
    assert('P6 searchMemory 签名带评测专用参数且默认 null', /minCovOverride = null/.test(src), '');
    assert('P6 夹取不给传 0 变全量留暗门', /Math\.min\(groups\.length, Math\.max\(1, Math\.floor\(minCovOverride\)\)\)/.test(src), '');
    assert('P6 override 时跳过扩展与降级轮', /minCovOverride != null && attempt > 0\) break/.test(src), '');
    assert('P6 bm25Tail 进返回值（压测据此算触发率）', /bm25Tail: tail\.length/.test(src), '');
  }
}

export const groups = [
  { n: 127, fn: G127 },
];