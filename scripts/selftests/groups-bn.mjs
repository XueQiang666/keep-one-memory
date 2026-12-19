// groups-bn.mjs — 组 252（kom-optimization 卡 01）：语义召回离线评测实验台
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const SCRIPT = path.join(KOM_DIR_FOR_TEST, 'scripts', 'semantic-bench.mjs');

function runSem(args, s, opts = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, ...(opts.env || {}) },
  });
}

function sharedSnapshot(s) {
  const out = {};
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === 'local' || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, r);
      else if (e.isFile()) out[r] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(s.home, '');
  walk(MEM(s), '');
  return JSON.stringify(out);
}

function G252() {
  group('语义召回离线评测实验台');

  // ① 基线与 bench 同口径；ngram 候选可开关；控制跑 1.000 / 0.975；不写真实记忆层
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const corpus = path.join(s.proj, 'lex.jsonl');
    write(corpus, [
      JSON.stringify({ _meta: { set: 'lex-fixture' } }),
      JSON.stringify({ id: 'p1', sessions: [{ date: '2026-10-01', text: '关闭会话前先落盘' }], q: '会话关闭', expect: '2026-10-01.md', anchor: '先落盘' }),
      JSON.stringify({ id: 'p2', sessions: [{ date: '2026-10-02', text: '部署失败要回滚到上一版' }], q: '部署 回滚', expect: '2026-10-02.md', anchor: '回滚' }),
      JSON.stringify({ id: 'n1', q: '斑马 鲸鱼 火山', neg: true }),
    ].join('\n') + '\n');

    const before = sharedSnapshot(s);
    const sem = runSem(['--from', corpus, '--json'], s);
    assert('252 实验台退出 0', sem.status === 0, (sem.stderr || '') + (sem.stdout || '').slice(0, 200));
    let sj = null;
    try { sj = JSON.parse(sem.stdout); } catch { /* 断言报 */ }
    assert('252 JSON 含 base 与 ngram 两信号', !!sj && !!sj.signals?.base && !!sj.signals?.ngram, String(sem.stdout).slice(0, 200));
    assert('252 ngram 候选开关生效（base 0.5 / ngram 1.0）',
      sj.signals.base.r5 === 0.5 && sj.signals.ngram.r5 === 1
      && sj.signals.base.mrr5 === 0.5 && sj.signals.ngram.mrr5 === 1
      && sj.signals.base.negFp === 0 && sj.signals.ngram.negFp === 0,
      JSON.stringify({ base: sj.signals.base, ngram: sj.signals.ngram }).slice(0, 400));
    assert('252 不写真实记忆层（沙箱外共享记忆逐字节不变）', sharedSnapshot(s) === before, '');

    const bench = kom(['bench', '--from', corpus, '--json'], s);
    assert('252 bench 对照跑退出 0', bench.code === 0, bench.out + bench.err);
    let bj = null;
    try { bj = JSON.parse(bench.out); } catch { /* 断言报 */ }
    assert('252 base 分数与 bench 同口径', !!bj && bj.r5 === sj.signals.base.r5 && bj.mrr5 === sj.signals.base.mrr5 && bj.negFp === sj.signals.base.negFp,
      JSON.stringify({ bench: bj && { r5: bj.r5, mrr5: bj.mrr5, negFp: bj.negFp }, base: sj.signals.base }));

    const none = runSem(['--from', corpus, '--enhance', 'none', '--json'], s);
    let nj = null;
    try { nj = JSON.parse(none.stdout); } catch { /* 断言报 */ }
    assert('252 --enhance none 关闭增强候选', none.status === 0 && !!nj && !!nj.signals?.base && !nj.signals?.ngram, none.stdout.slice(0, 200));
    assert('252 关闭增强后 base 分数不变', !!nj && nj.signals.base.r5 === sj.signals.base.r5, '');

    // 默认 kom search 行为不变：字面 AND 仍不命中逆序短语
    write(path.join(MEM(s), 'log', '2026-10-01.md'), '# 2026-10-01\n\n## 完成\n\n- 关闭会话前先落盘\n');
    const srch = kom(['search', '会话关闭'], s);
    assert('252 默认 kom search 不被实验台影响', srch.code === 0 && !srch.out.includes('关闭会话前先落盘'), srch.out + srch.err);

    // 控制跑：paraphrase-28 正例 q=anchor → 1.000 / 0.975
    const ctl = runSem(['--from', path.join(KOM_DIR_FOR_TEST, 'docs', 'quality', 'bench', 'paraphrase-28.jsonl'), '--control', '--json'], s);
    let cj = null;
    try { cj = JSON.parse(ctl.stdout); } catch { /* 断言报 */ }
    assert('252 控制跑退出 0', ctl.status === 0, (ctl.stderr || '') + (ctl.stdout || '').slice(0, 200));
    assert('252 控制跑 base R@5 1.000 / MRR@5 0.975', !!cj && cj.control === true && cj.signals.base.r5 === 1 && Math.abs(cj.signals.base.mrr5 - 0.975) < 1e-9,
      cj && JSON.stringify(cj.signals.base).slice(0, 200));
  }

  // ② 校验错误带行号；负例占比 <20% 失败
  {
    const s = sandbox({ git: true });
    const badQ = path.join(s.proj, 'bad-q.jsonl');
    write(badQ, [
      JSON.stringify({ id: 'ok', sessions: [], q: 'q', expect: 'a.md' }),
      JSON.stringify({ id: 'bad', sessions: [], expect: 'b.md' }),
    ].join('\n') + '\n');
    const rq = runSem(['--from', badQ], s);
    assert('252 缺 q 报错带行号', rq.status === 1 && /第\s*2\s*行/.test(rq.stderr || '') && (rq.stderr || '').includes('缺 q'), rq.stderr);

    const badE = path.join(s.proj, 'bad-e.jsonl');
    write(badE, [
      JSON.stringify({ id: 'ok', sessions: [], q: 'q', expect: 'a.md' }),
      JSON.stringify({ id: 'bad', sessions: [], q: 'q2' }),
    ].join('\n') + '\n');
    const re = runSem(['--from', badE], s);
    assert('252 非负例缺 expect 报错带行号', re.status === 1 && /第\s*2\s*行/.test(re.stderr || '') && (re.stderr || '').includes('缺 expect'), re.stderr);

    const fewNeg = path.join(s.proj, 'few-neg.jsonl');
    const rows = [JSON.stringify({ _meta: { set: 'few-neg' } }),
      JSON.stringify({ id: 'p1', sessions: [{ date: '2026-10-01', text: '甲的条目' }], q: '甲', expect: '2026-10-01.md' }),
      JSON.stringify({ id: 'p2', sessions: [{ date: '2026-10-02', text: '乙的条目' }], q: '乙', expect: '2026-10-02.md' })];
    for (let i = 1; i <= 7; i++) rows.push(JSON.stringify({ id: `p${i + 2}`, sessions: [{ date: `2026-10-0${i}` , text: `其他${i}` }], q: `其他${i}`, expect: `2026-10-0${i}.md` }));
    rows.push(JSON.stringify({ id: 'n1', q: '斑马', neg: true }));
    write(fewNeg, rows.join('\n') + '\n');
    const rn = runSem(['--from', fewNeg], s);
    assert('252 负例占比 <20% 直接失败', rn.status === 1 && (rn.stderr || '').includes('负例占比') && (rn.stderr || '').includes('20%'), rn.stderr);
  }

  // ③ 外部嵌入命令协议：stdin → stdout JSON 向量，可比对；非法输出报错
  {
    const s = sandbox({ git: true });
    const fake = path.join(s.proj, 'fake-embed.cjs');
    const logPath = path.join(s.proj, 'embed-calls.log');
    write(fake, [
      "const fs = require('node:fs');",
      "const t = fs.readFileSync(0, 'utf8');",
      `fs.appendFileSync(${JSON.stringify(logPath)}, t + '\\n---\\n');`,
      "if (t.includes('近义查询') || t.includes('目标条目')) process.stdout.write('[1,0]');",
      "else process.stdout.write('[0,0]');",
    ].join('\n') + '\n');
    const corpus = path.join(s.proj, 'embed.jsonl');
    write(corpus, [
      JSON.stringify({ _meta: { set: 'embed-fixture' } }),
      JSON.stringify({ id: 'p1', sessions: [{ date: '2026-10-03', text: '目标条目已落盘' }], q: '近义查询', expect: '2026-10-03.md', anchor: '已落盘' }),
      JSON.stringify({ id: 'n1', q: '无关查询', neg: true }),
    ].join('\n') + '\n');
    const cmd = `node "${fake.replace(/\\/g, '/')}"`;
    const r = runSem(['--from', corpus, '--embed-cmd', cmd, '--embed-threshold', '0.5', '--json'], s);
    let j = null;
    try { j = JSON.parse(r.stdout); } catch { /* 断言报 */ }
    assert('252 --embed-cmd 跑通', r.status === 0, (r.stderr || '') + (r.stdout || '').slice(0, 200));
    assert('252 嵌入信号存在且 base 未命中、embed 命中',
      !!j && j.signals.base.r5 === 0 && j.signals.embed?.r5 === 1 && j.signals.embed?.negFp === 0,
      j && JSON.stringify({ base: j.signals.base, embed: j.signals.embed }).slice(0, 300));
    const calls = read(logPath) || '';
    assertIncludes('252 外部命令收到查询文本', calls, '近义查询');
    assertIncludes('252 外部命令收到文档文本', calls, '目标条目已落盘');

    const badScript = path.join(s.proj, 'bad-embed.cjs');
    write(badScript, "process.stdout.write('not-json');\n");
    const rb = runSem(['--from', corpus, '--embed-cmd', `node "${badScript.replace(/\\/g, '/')}"`], s);
    assert('252 非法嵌入输出报错退出 1', rb.status === 1 && (rb.stderr || '').includes('--embed-cmd'), rb.stderr);
  }
}

export const groups = [{ n: 252, fn: G252 }, { n: 253, fn: G253 }];

function G253() {
  group('语义召回基线对照报告与判据结论');

  const reportPath = path.join(KOM_DIR_FOR_TEST, 'docs', 'quality', 'semantic-recall-baseline-2026-12-19.md');
  const report = read(reportPath);
  assert('253 报告存在', !!report && report.length > 1000, String(report && report.length));
  const must = [
    'R@5', 'MRR@5', 'negFp',
    '0 / 20 = 0.0%', '5 / 20 = 25.0%', '12.5%', '0.975',
    'base', 'ngram', 'embed',
    '未运行', '真实漏检账本', '语义型漏检', '≥ 20', 'glossary 扩展补救率', '三条必须同时满足才立项', '仅满足第 2 条',
    '维持向量冻结', '种子集', '派生缓存', '.keep-memory/local/', '默认关闭', 'Markdown 仍是唯一事实源',
  ];
  for (const s of must) assertIncludes(`253 报告含：${s}`, report || '', s);

  const decisions = read(path.join(KOM_DIR_FOR_TEST, '.keep-memory', 'decisions.md')) || '';
  assertIncludes('253 decisions 记录对照结论', decisions, '语义召回离线对照结论');
  assertIncludes('253 decisions 结论维持冻结', decisions, '维持向量冻结');
  assertIncludes('253 decisions 列三条判据', decisions, 'glossary 扩展补救率');
  const design = read(path.join(KOM_DIR_FOR_TEST, 'docs', 'plan', '2026-11-18-recall-quality-design.md')) || '';
  assert('253 既有重开条件文本未改动',
    design.includes('语义型漏检（字面零重叠）≥ 20 例') && design.includes('paraphrase 题集 R@5 < 70%') && design.includes('glossary 扩展补救率 < 30%。')
    && decisions.includes('向量 = 漏检账本攒出成批案例且 glossary 扩展救不动'),
    '原有条件文本丢失');

  const qualityReadme = read(path.join(KOM_DIR_FOR_TEST, 'docs', 'quality', 'README.md')) || '';
  assertIncludes('253 质量 README 链接报告', qualityReadme, 'semantic-recall-baseline-2026-12-19.md');
  assertIncludes('253 质量 README 摘要冻结结论', qualityReadme, '维持向量冻结');
}

