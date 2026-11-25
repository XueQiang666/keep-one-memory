// 组 80：M7 kom improve 只读改进提案（0.0.28）
// 验收口径（评审档 §6 M7）：
//   ① 一次运行产出可评审提案（证据 → 建议 → 验收 → 回滚四段齐备）
//   ② 每条建议必须引用一条指标或候选 key，否则模板拒收（零证据 → 零提案，交代扫描量）
//   ③ 只读：不改写任何记忆、不动 memver；只落 metrics
//   ④ 规则门槛真生效（staleMin 可调）、eval 退化可检出、只读模式拒收
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const ROOT = KOM_DIR_FOR_TEST;

function metricsRows(s, cmd) {
  return (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
    .split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(o => o && (!cmd || o.cmd === cmd));
}

function proposalBlocks(out) {
  return out.split(/\r?\n/).filter(l => /^## 提案 \d+/.test(l));
}

function hasFourSections(blockRange) {
  return blockRange.includes('- 证据：') && blockRange.includes('- 建议：')
    && blockRange.includes('- 验收：') && blockRange.includes('- 回滚：');
}

// nowStamp 同格式（本地时间 YYYY-MM-DDTHH:MM:SS，字典序可比）：构造「调参之后」的 metrics ts。
// 调参行 ts 由 config set 写入当下时刻，所以后测行必须严格晚于它——用秒级偏移而不是天数。
function stampAfter(secs) {
  const d = new Date(Date.now() + secs * 1000);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}

// 提案块头是「## 提案 N · IMP-XXX：标题」；零提案交代清单里也会出现同名 id（「  - IMP-XXX：…」），
// 所以判「是否出了提案」必须用块头正则，不能 includes(id)。
function propBlock(out, id) {
  return new RegExp(`^## 提案 \\d+ · ${id}[：:]`, 'm').test(out);
}

function G80() {
  group('M7 kom improve 只读提案');

  // ---------- ① 零证据：零提案 + 交代扫描量 + metrics 留痕 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    const r = kom(['improve'], s);
    assert('M7 零证据退出 0', r.code === 0, `exit=${r.code} ${r.err.slice(0, 120)}`);
    assert('M7 零证据零提案', !r.out.includes('## 提案'), r.out.slice(0, 200));
    for (const id of ['IMP-EVAL-DROP', 'IMP-GLOSSARY', 'IMP-MISS-REPEAT', 'IMP-REPLAY-STILL',
      'IMP-LEARNED', 'IMP-DUP', 'IMP-STALE', 'IMP-TUNING-UNMEASURED', 'IMP-DEPLOY']) {
      assertIncludes(`M7 零提案交代 ${id}`, r.out, id);
    }
    assertIncludes('M7 零提案声明零扫描语义', r.out, '零提案 ≠ 零扫描');
    const rows = metricsRows(s, 'improve');
    assert('M7 零提案也落 metrics（suggestions=0）', rows.length === 1 && rows[0].suggestions === 0, JSON.stringify(rows[0] || {}));
  }

  // ---------- ② 缺词候选 / miss 复发 / 待确认积压 → 三类提案 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    for (const d of [DAYS_AGO(3), DAYS_AGO(2), DAYS_AGO(1)]) {
      write(path.join(MEM(s), 'log', `${d}.md`), `# ${d} 日报\n\n## 结论\n\n- 记录 FuelCellX 与 燃料池 口径\n- miss: 燃料池 → decisions.md\n`);
    }
    const r = kom(['improve'], s);
    assert('M7 有证据退出 0', r.code === 0, `exit=${r.code}`);
    assert('M7 缺词触发 IMP-GLOSSARY（带证据键）', r.out.includes('IMP-GLOSSARY') && r.out.includes('term=FuelCellX'), r.out.slice(0, 300));
    assert('M7 miss 复发触发 IMP-MISS-REPEAT（带计数）', r.out.includes('IMP-MISS-REPEAT') && r.out.includes('term=燃料池') && r.out.includes('count=3'), '');
    const blocks = proposalBlocks(r.out);
    assert('M7 提案块生成', blocks.length >= 3, `${blocks.length} 块`);
    // 四段结构：把输出按提案块切开，每块都齐
    const parts = r.out.split(/^## 提案 \d+/m).slice(1);
    assert('M7 每条提案四段齐备', parts.length === blocks.length && parts.every(hasFourSections), `${parts.length}/${blocks.length}`);
  }

  // ---------- ③ [待确认] 积压门槛真生效（staleMin 可调） ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), `# decisions\n\n- ${DAYS_AGO(20)} · [待确认] 待裁定甲：很早的口径\n- ${DAYS_AGO(19)} · [待确认] 待裁定乙：也很早\n`);
    const r1 = kom(['improve'], s);
    // 零提案交代段也会列规则 id；判定口径是「无提案块、无证据行」
    assert('M7 待确认 2 条（默认门槛 3）不提案', !r1.out.includes('## 提案') && !r1.out.includes('- 证据：reflect [待确认]'), r1.out.slice(0, 200));
    const st = kom(['config', 'set', 'improve.staleMin', '1', '--basis', '试跑：想让 1 条也进提案'], s);
    assert('M7 staleMin 可覆盖', st.code === 0, st.err.slice(0, 120));
    const r2 = kom(['improve'], s);
    assert('M7 staleMin=1 后 2 条即提案', r2.out.includes('IMP-STALE'), r2.out.slice(0, 200));
    assert('M7 staleMin 提案带证据键', r2.out.includes('decisions.md:'), r2.out.slice(0, 400));
  }

  // ---------- ④ 调参未度量 + eval 退化可检出 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    const st = kom(['config', 'set', 'reflect.staleDays', '10', '--basis', '试跑收窄'], s);
    assert('M7 前置：set 成功', st.code === 0, st.err.slice(0, 120));
    const r1 = kom(['improve'], s);
    assert('M7 调参未度量触发 IMP-TUNING-UNMEASURED', r1.out.includes('IMP-TUNING-UNMEASURED') && r1.out.includes('tuning.jsonl date=') && r1.out.includes('reflect.staleDays'), r1.out.slice(0, 400));
    // 构造同 set 相邻两行、任务类下降
    const mdir = path.join(MEM(s), 'local', 'reflect');
    fs.mkdirSync(mdir, { recursive: true });
    const fake = [
      { ts: `${DAYS_AGO(2)}T10:00:00`, cmd: 'eval', date: DAYS_AGO(2), source: 'q.json', set: 'fakegate', total: 4, taskP: 4, taskT: 4, canaryP: 1, canaryT: 1, negP: 1, negT: 1, holdP: 2, holdT: 2 },
      { ts: `${DAYS_AGO(1)}T10:00:00`, cmd: 'eval', date: DAYS_AGO(1), source: 'q.json', set: 'fakegate', total: 4, taskP: 3, taskT: 4, canaryP: 1, canaryT: 1, negP: 1, negT: 1, holdP: 1, holdT: 2 },
    ];
    fs.appendFileSync(path.join(mdir, 'metrics.jsonl'), `${fake.map(o => JSON.stringify(o)).join('\n')}\n`);
    const r2 = kom(['improve'], s);
    assert('M7 eval 退化触发 IMP-EVAL-DROP', r2.out.includes('IMP-EVAL-DROP') && r2.out.includes('set=fakegate') && r2.out.includes('4/4') && r2.out.includes('3/4'), r2.out.slice(0, 500));
    assert('M7 退化验收段指回同 set 分数', /同 set 任务类分数回到 4\/4/.test(r2.out), '');
    // B33：上面两行 fake eval 的 ts 都早于 config set 那一刻——只判「存在 eval 行」的旧实现会
    // 误把它们当后测证据，新实现按 ts 比较必须仍出提案（负向探针）。
    assert('B33 仅有早于调参的 eval 行时仍出调参提案',
      propBlock(r2.out, 'IMP-TUNING-UNMEASURED'), r2.out.slice(0, 400));
    assert('B33 调参提案证据带 ts 口径', r1.out.includes('其后 metrics 无 ts >'), r1.out.slice(0, 400));
    // 再补一行「调参之后」的 eval：规则不再出提案（提案列表里不应出现该块）
    fs.appendFileSync(path.join(mdir, 'metrics.jsonl'),
      `${JSON.stringify({ ts: stampAfter(2), cmd: 'eval', date: DAYS_AGO(0), source: 'q.json', set: 'fakegate', total: 4, taskP: 4, taskT: 4, canaryP: 1, canaryT: 1, negP: 1, negT: 1, holdP: 2, holdT: 2 })}\n`);
    const r3 = kom(['improve'], s);
    assert('B33 调参之后有 eval 行则不再提 IMP-TUNING-UNMEASURED',
      !propBlock(r3.out, 'IMP-TUNING-UNMEASURED'), r3.out.slice(0, 500));
  }

  // ---------- ④-b B33 零提案分支与主路径同口径（ts 比较，不是「存在任意 eval 行」） ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    const st = kom(['config', 'set', 'reflect.staleDays', '10', '--basis', '试跑收窄'], s);
    assert('B33 零提案分支前置：set 成功', st.code === 0, st.err.slice(0, 120));
    const mdir = path.join(MEM(s), 'local', 'reflect');
    fs.mkdirSync(mdir, { recursive: true });
    const row = (ts) => JSON.stringify({ ts, cmd: 'eval', date: DAYS_AGO(1), source: 'q.json', set: 'solo', total: 4, taskP: 4, taskT: 4, canaryP: 1, canaryT: 1, negP: 1, negT: 1 });
    // 先只放一行「调参之前」的 eval：仍欠度量，提案照出（规则会命中，零提案分支不该出现）
    fs.appendFileSync(path.join(mdir, 'metrics.jsonl'), `${row(`${DAYS_AGO(2)}T10:00:00`)}\n`);
    const rEarly = kom(['improve'], s);
    assert('B33 零提案分支：只有调参前的 eval 行时仍出提案',
      propBlock(rEarly.out, 'IMP-TUNING-UNMEASURED'), rEarly.out.slice(0, 400));
    // 再补一行「调参之后」的 eval：规则不再命中，零提案交代段必须说「其后已有 eval 行」
    fs.appendFileSync(path.join(mdir, 'metrics.jsonl'), `${row(stampAfter(2))}\n`);
    const rLate = kom(['improve'], s);
    assert('B33 零提案分支措辞与主路径同口径（其后已有 eval 行）',
      !propBlock(rLate.out, 'IMP-TUNING-UNMEASURED') && rLate.out.includes('其后已有 eval 行'), rLate.out.slice(0, 600));
  }

  // ---------- ⑤ 只读性：memver 与正文逐字节不变 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    for (const d of [DAYS_AGO(3), DAYS_AGO(2)]) {
      write(path.join(MEM(s), 'log', `${d}.md`), `# ${d} 日报\n\n## 结论\n\n- 记录 FuelCellX 口径\n- miss: FuelCellX → decisions.md\n`);
    }
    const before = read(path.join(MEM(s), 'decisions.md'));
    const v1 = kom(['memver'], s).out.trim();
    kom(['improve'], s);
    const after = read(path.join(MEM(s), 'decisions.md'));
    const v2 = kom(['memver'], s).out.trim();
    assert('M7 提案不改写记忆正文', before === after, 'decisions.md 变了');
    assert('M7 提案不动 memver', v1 === v2, `${v1} → ${v2}`);
    const ro = kom(['improve'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M7 只读模式拒收', ro.code === 1 && ro.err.includes('KOM_READ_ONLY'), `exit=${ro.code}`);
  }

  // ---------- ⑥ 非项目目录报错 ----------
  {
    const s = sandbox({ git: false });
    const r = kom(['improve'], s);
    assert('M7 非项目目录报错', r.code === 1 && (r.err.includes('keep-memory') || r.err.includes('init')), `exit=${r.code} ${r.err.slice(0, 120)}`);
  }

  // ---------- ⑦ B32 判噪回流证据行必须用 sources 里的项目名 ----------
  // 回流行结构是 { term, sources: [{ name, date }], count }，旧实现读不存在的 r.projects，
  // 证据行永远渲染成空列表（「2 个项目判噪：」后面什么都没有），人没法复核是哪两个项目。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.home, 'local', 'reflect', 'dismiss-export.json'), JSON.stringify({
      schema: 1,
      updated: DAYS_AGO(1),
      projects: {
        aaaa111111: { name: 'proj-alpha', terms: { noisewordx: { date: DAYS_AGO(2) } } },
        bbbb222222: { name: 'proj-beta', terms: { noisewordx: { date: DAYS_AGO(1) } } },
      },
    }));
    const r = kom(['improve'], s);
    assert('B32 两项目判噪触发 IMP-LEARNED', propBlock(r.out, 'IMP-LEARNED'), r.out.slice(0, 400));
    const ev = r.out.split(/\r?\n/).find(l => l.startsWith('- 证据：跨项目判噪回流')) || '';
    assert('B32 证据行列出两个项目名',
      ev.includes('proj-alpha') && ev.includes('proj-beta'), ev || '(无证据行)');
    assert('B32 证据行不出现 undefined / 空项目列表', ev && !/：\s*）/.test(ev) && !ev.includes('undefined'), ev);
  }
}

// ---------- 组 81：M8 版本质量闸（fixture + history + 变异测试） ----------

function fixturePaths() {
  return {
    queries: path.join(ROOT, 'docs', 'quality', 'fixture', 'eval-queries.json'),
    memory: path.join(ROOT, 'docs', 'quality', 'fixture', 'memory'),
    history: path.join(ROOT, 'docs', 'quality', 'history.jsonl'),
  };
}

// 沙箱装载 fixture：init → 删内容文件与 log → 拷 fixture 记忆层
function loadFixture(s, fp) {
  kom(['init'], s);
  for (const f of ['decisions.md', 'glossary.md', 'open-loops.md']) {
    fs.rmSync(path.join(MEM(s), f), { force: true });
  }
  fs.rmSync(path.join(MEM(s), 'log'), { recursive: true, force: true });
  fs.cpSync(fp.memory, MEM(s), { recursive: true });
  fs.mkdirSync(path.join(MEM(s), 'local', 'reflect'), { recursive: true });
  fs.copyFileSync(fp.queries, path.join(MEM(s), 'local', 'reflect', 'eval-queries.json'));
}

function lastEvalRow(s) {
  const rows = (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
    .split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(o => o && o.cmd === 'eval');
  return rows.length ? rows[rows.length - 1] : null;
}

function G81() {
  group('M8 版本质量闸（fixture + history）');
  const fp = fixturePaths();

  // ---------- ① fixture 结构自洽 ----------
  {
    let q = null;
    try { q = JSON.parse(read(fp.queries) || ''); } catch { /* 下面断言报 */ }
    assert('M8 fixture 查询集可解析', !!q, String(read(fp.queries)).slice(0, 120));
    assert('M8 schema 2 + 冻结 + set 固定', q.schema === 2 && !!q.frozenAt && q.set === 'quality-fixture-v1', `set=${q.set}`);
    const task = (q.cases || []).filter(c => c && !c.neg && !c.canary && c.expect);
    const canary = (q.cases || []).filter(c => c && c.canary);
    const neg = (q.cases || []).filter(c => c && c.neg);
    assert('M8 三桶齐备（任务 3 / canary 1 / neg 1）', task.length === 3 && canary.length === 1 && neg.length === 1, `task=${task.length} canary=${canary.length} neg=${neg.length}`);
    for (const f of ['decisions.md', 'glossary.md', 'open-loops.md', path.join('log', '2026-11-01.md')]) {
      assert(`M8 fixture 记忆文件存在 ${f}`, !!read(path.join(fp.memory, f)), '');
    }
    // neg 判定语料：两个 token 从未同现于任何 fixture 文件
    let both = false;
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else {
          const md = read(p) || '';
          if (md.includes('离线凭据') && md.includes('灰度闸')) both = true;
        }
      }
    };
    walk(fp.memory);
    assert('M8 neg 用例两词从未同现（负例可失败的前提）', !both, '');
  }

  // ---------- ② history 记录自洽 ----------
  {
    const rows = (read(fp.history) || '').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    assert('M8 history 至少 1 行', rows.length >= 1, `${rows.length} 行`);
    const last = rows[rows.length - 1];
    assert('M8 末行字段齐备', last && last.version && last.date && last.set
      && Number.isInteger(last.taskP) && Number.isInteger(last.taskT)
      && Number.isInteger(last.canaryP) && Number.isInteger(last.canaryT)
      && Number.isInteger(last.negP) && Number.isInteger(last.negT), JSON.stringify(last || {}));
    const q = JSON.parse(read(fp.queries) || '');
    assert('M8 末行 set 与 fixture 一致', last.set === q.set, `${last.set} vs ${q.set}`);
    assert('M8 quality-record 脚本就位', !!read(path.join(ROOT, 'scripts', 'quality-record.mjs'))
      && (JSON.parse(read(path.join(ROOT, 'package.json')) || '{}').scripts || {})['quality:record'], '');
  }

  // ---------- ③ 闸主体：沙箱复现分数必须等于 history 末行 ----------
  {
    const s = sandbox({ git: false });
    loadFixture(s, fp);
    const r = kom(['reflect', '--eval', '--eval-file', 'local/reflect/eval-queries.json'], s);
    assert('M8 fixture eval 退出 0', r.code === 0, `exit=${r.code} ${r.err.slice(0, 150)}`);
    const row = lastEvalRow(s);
    const last = (read(fp.history) || '').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).pop();
    assert('M8 闸：任务类分数与 history 末行一致', row && row.taskP === last.taskP && row.taskT === last.taskT,
      `metrics ${row && row.taskP}/${row && row.taskT} vs history ${last.taskP}/${last.taskT}`);
    assert('M8 闸：canary 分数一致', row && row.canaryP === last.canaryP && row.canaryT === last.canaryT,
      `canary ${row && row.canaryP}/${row && row.canaryT} vs ${last.canaryP}/${last.canaryT}`);
    assert('M8 闸：neg 分数一致', row && row.negP === last.negP && row.negT === last.negT, '');
    assert('M8 闸：set 一致', row && row.set === last.set, `${row && row.set}`);
  }

  // ---------- ④ 变异测试：删 fixture glossary 一行 → 闸必红 ----------
  {
    const s = sandbox({ git: false });
    loadFixture(s, fp);
    // 模拟「故意删一条 glossary 行」的回归：分数必须偏离 history（CI 红）
    const gl = read(path.join(MEM(s), 'glossary.md')).split('\n')
      .filter(l => !l.includes('灰度闸'));
    write(path.join(MEM(s), 'glossary.md'), gl.join('\n'));
    kom(['memver'], s);
    kom(['reflect', '--eval', '--eval-file', 'local/reflect/eval-queries.json'], s);
    const row = lastEvalRow(s);
    const last = (read(fp.history) || '').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).pop();
    const drifted = !row || row.taskP !== last.taskP || row.taskT !== last.taskT
      || row.canaryP !== last.canaryP || row.canaryT !== last.canaryT;
    assert('M8 删词后分数漂移（闸会红）', drifted, `metrics ${row && row.taskP}/${row && row.taskT}`);
    assert('M8 删词后任务类确实下降（不是误报）', row && row.taskP < last.taskP, `${row && row.taskP}/${row && row.taskT} vs ${last.taskP}/${last.taskT}`);
  }

  // ---------- ⑤ 题面漂移防护：改 expect → set 不变但分数变，闸也红 ----------
  {
    const s = sandbox({ git: false });
    loadFixture(s, fp);
    // 把第一条 expect 改成不存在的文件：分数必须下降
    const q = JSON.parse(read(fp.queries) || '');
    q.cases[0].expect = 'no-such-file.md';
    const broken = path.join(MEM(s), 'local', 'reflect', 'broken-queries.json');
    write(broken, `${JSON.stringify(q, null, 2)}\n`);
    kom(['reflect', '--eval', '--eval-file', 'local/reflect/broken-queries.json'], s);
    const row = lastEvalRow(s);
    const last = (read(fp.history) || '').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).pop();
    assert('M8 改题面后分数漂移（闸会红）', row && (row.taskP !== last.taskP || row.taskT !== last.taskT),
      `metrics ${row && row.taskP}/${row && row.taskT} vs history ${last.taskP}/${last.taskT}`);
  }
}

export const groups = [
  { n: 80, fn: G80 },
  { n: 81, fn: G81 },
];
