// 组 126（0.0.63）：漏检账本自动记账（P1 起账通道）
// 背景：miss 账本原是零代码约定（人手写日志 miss: 行），至今 0 条 → P1「真实漏检 ≥20 例」
// 永远不满足，方案 A 与向量都被卡住（docs/plan/2026-11-20-option-a-preconditions.md §三 P1）。
// 验收（open-loops 下一步 ①）：JSONL 落行、重复不重记、reflect 显示条数、新增自测组。
// 边界一并钉住：时间过滤/读取失败/只读/eval 不记；已裁决让位不双计；待裁决行无期望不进重放。
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const MISS_FILE = (s) => path.join(MEM(s), 'local', 'reflect', 'misses.jsonl');
const missRows = (s) => (read(MISS_FILE(s)) || '').split(/\r?\n/).filter(Boolean)
  .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

function fresh() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function G126() {
  group('漏检账本自动记账（P1：search 零命中机械起账）');

  // ---------- ① 落行 / 去重 / 归一化 / 提示 ----------
  {
    const s = fresh();
    const mv = kom(['memver'], s).out.trim();
    const r = kom(['search', '查无此词甲'], s);
    assert('P1 零命中退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('P1 输出带起账提示', r.out, '零命中自动起账');
    let rows = missRows(s);
    assert('P1 零命中落一行 JSONL', rows.length === 1, JSON.stringify(rows));
    assert('P1 行结构：日期 + 查询 + 来源', rows[0] && rows[0].date === TODAY && rows[0].q === '查无此词甲'
      && rows[0].src === 'search-zero', JSON.stringify(rows[0] || {}));
    assert('P1 自动行不带期望（裁决前不替引擎定标准）', rows[0] && rows[0].expect === undefined, JSON.stringify(rows[0] || {}));
    assert('P1 local/ 账本不入 MEMVER', kom(['memver'], s).out.trim() === mv, mv);

    // 同日同查询去重：再查不重记，输出提示逐字稳定（既有「相同查询输出稳定」契约）
    const r2 = kom(['search', '查无此词甲'], s);
    assert('P1 同日同查询不重记', missRows(s).length === 1, JSON.stringify(missRows(s)));
    assert('P1 重复查询输出逐字稳定', r2.out === r.out, '');
    // 归一化去重：全角/多空格写法与半角是同一查询（与检索同一把尺）
    kom(['search', '查无此词甲', '多余空格'], s);
    kom(['search', '查无此词甲  多余空格'], s);
    assert('P1 空白折叠后同查询去重', missRows(s).length === 2, JSON.stringify(missRows(s).map(x => x.q)));
    // 命中不记
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n### 2026-11-15 · 燃料账户\n\n- 燃料账户按卷分配\n');
    kom(['search', '燃料账户'], s);
    assert('P1 有命中不记账', missRows(s).length === 2, JSON.stringify(missRows(s).map(x => x.q)));
  }

  // ---------- ①-b B10：一本观测账坏掉不许连累其余账（尤其漏检起账）----------
  {
    const s = fresh();
    const metrics = path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl');
    fs.mkdirSync(metrics, { recursive: true }); // 目录占位：metrics 的读-改-写必抛
    const r = kom(['search', '坏账本零命中甲'], s);
    assert('B10 metrics 坏掉 search 仍退出 0', r.code === 0, r.out + r.err);
    assertIncludes('B10 起账提示照旧输出', r.out, '零命中自动起账');
    const rows = missRows(s);
    assert('B10 metrics 坏掉仍落漏检账（旧实现被同一个 try 吃掉）',
      rows.length === 1 && rows[0].q === '坏账本零命中甲', JSON.stringify(rows));
    assert('B10 默认静默（不打 stderr 噪音）', !/观测落盘跳过/.test(r.err), r.err);
    const dbg = kom(['search', '坏账本零命中乙'], s, { env: { KOM_DEBUG: '1' } });
    assert('B10 KOM_DEBUG=1 时才留痕', /观测落盘跳过（metrics）/.test(dbg.err), dbg.err || dbg.out);
    assert('B10 留痕轮漏检账照落', missRows(s).length === 2, JSON.stringify(missRows(s).map(x => x.q)));
  }

  // ---------- ② 记账资格边界：scope 收窄 / 时间过滤 / as-of / 只读 / 无项目层 ----------
  {
    const s = fresh();
    kom(['search', '类别性零命中甲', '--scope', 'decisions'], s);
    kom(['search', '时间性零命中乙', '--since', DAYS_AGO(3)], s);
    kom(['search', '时间性零命中丙', '--until', DAYS_AGO(1)], s);
    kom(['search', '回到过去丁', '--as-of', DAYS_AGO(10)], s);
    assert('P1 scope 收窄与时间过滤零命中不记（问的不是「记忆里有没有」）', missRows(s).length === 0, JSON.stringify(missRows(s)));
    // 同查询全类别检索才起账（真实案例：conventions 条目用 --scope decisions 查零命中，不是语义漏检）
    kom(['search', '类别性零命中甲'], s);
    assert('P1 同查询 scope=all 零命中起账', missRows(s).length === 1, JSON.stringify(missRows(s)));
    kom(['search', '只读零命中戊'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('P1 只读模式不记账', missRows(s).length === 1, JSON.stringify(missRows(s)));
    const bare = sandbox({ git: false });
    const rb = kom(['search', '无项目层己'], bare);
    assert('P1 无项目层不记账不报错', rb.code === 0 && !rb.out.includes('零命中自动起账'), rb.out + rb.err);
  }

  // ---------- ③ reflect：条数可见 + 待裁决单列 + 已裁决让位 ----------
  {
    const s = fresh();
    kom(['search', '孤儿层'], s);
    kom(['search', '复审', 'final_review'], s);
    const r = kom(['reflect'], s);
    assert('P1 reflect 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('P1 reflect 漏检段计 2 条', r.out, '漏检账本（近 30 天）：2 条');
    assertIncludes('P1 待裁决单列', r.out, '自动起账待裁决 2 条');
    assertIncludes('P1 待裁决行带查询原文', r.out, '「孤儿层」');
    assertIncludes('P1 扫描量带待裁决数', r.out, '（含自动起账待裁决 2）');
    assertIncludes('P1 裁决指引指向 miss: 行', r.out, 'miss: <词> → <期望>');
    // metrics 的 miss 与报告同口径
    const mrows = (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
      .split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(o => o && o.cmd === 'reflect');
    assert('P1 metrics miss=2', mrows.length === 1 && mrows[0].miss === 2, JSON.stringify(mrows[0] || {}));

    // 裁决：写日志 miss: 行补期望 → 自动行让位不双计（总数不变，待裁决减一）
    const lg0 = kom(['log', 'miss: 孤儿层 → decisions.md', '--note'], s);
    assert('P1 裁决日志写入成功（孤儿层）', lg0.code === 0, lg0.out + lg0.err);
    const r2 = kom(['reflect'], s);
    assertIncludes('P1 裁决后总数不双计', r2.out, '漏检账本（近 30 天）：2 条');
    assertIncludes('P1 裁决后待裁决减一', r2.out, '自动起账待裁决 1 条');
    assert('P1 已裁决查询不再列待裁决明细', !/自动起账待裁决[\s\S]*「孤儿层」/.test(r2.out), r2.out);

    // status 必经点可见
    const st = kom(['status', '--metrics'], s);
    assertIncludes('P1 status 报漏检账本与待裁决', st.out + st.err, '自动起账待裁决 1 条');
  }

  // ---------- ④ replay：待裁决行不能重放（无期望），单列不冒充 ground truth ----------
  {
    const s = fresh();
    kom(['search', '未裁决查询庚'], s);
    const r = kom(['reflect', '--replay'], s);
    assert('P1 replay 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('P1 待裁决行单列为自动账', r.out, '自动漏检账');
    assertIncludes('P1 明示无期望不能重放', r.out, '无期望不能重放');
    assert('P1 不把待裁决行判成已修复/仍漏', !r.out.includes('已修复「未裁决查询庚」') && !r.out.includes('仍漏「未裁决查询庚」'), r.out);
    const mrows = (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
      .split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(o => o && o.cmd === 'replay');
    assert('P1 replay metrics source=auto', mrows.length === 1 && mrows[0].source === 'auto', JSON.stringify(mrows[0] || {}));
    // 裁决后走正常 miss 重放（ground truth 通道不被自动账替代）
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n### 2026-11-15 · 庚口径\n\n- 未裁决查询庚的答案在此\n');
    // 外部直改共享层后先落读侧指纹，否则 log 的写前对账会拒写（这是契约不是缺陷）
    kom(['memver'], s);
    const lg = kom(['log', 'miss: 未裁决查询庚 → decisions.md', '--note'], s);
    assert('P1 裁决日志写入成功', lg.code === 0, lg.out + lg.err);
    const r2 = kom(['reflect', '--replay'], s);
    assertIncludes('P1 裁决后走 miss 账本重放', r2.out, 'miss 账本');
    assertIncludes('P1 裁决后可判已修复', r2.out, '已修复「未裁决查询庚」');
  }

  // ---------- ⑤ 复发信号：隔天再犯是新行；日志与自动行同查询合并计数 ----------
  {
    const s = fresh();
    const p = MISS_FILE(s);
    write(p, `${JSON.stringify({ date: DAYS_AGO(2), q: '复发词辛', src: 'search-zero' })}\n`);
    kom(['search', '复发词辛'], s);
    assert('P1 隔天再犯记新行（复发信号）', missRows(s).length === 2, JSON.stringify(missRows(s).map(x => x.date)));
    const r = kom(['reflect'], s);
    assertIncludes('P1 同查询跨日合并计数', r.out, '复发词辛（2 次');
    // improve 证据面同步
    const imp = kom(['improve'], s);
    assert('P1 improve 退出码 0', imp.code === 0, imp.out + imp.err);
    assertIncludes('P1 improve 报 miss 账本含待裁决', imp.out, 'miss 账本 2 条（自动起账待裁决 2）');
  }

  // ---------- ⑥ 轮转：超体积裁旧行，最新行保留 ----------
  {
    const s = fresh();
    const big = [];
    for (let i = 0; i < 1200; i++) big.push(JSON.stringify({ date: DAYS_AGO(200), q: `旧漏检词${i}`, src: 'search-zero' }));
    write(MISS_FILE(s), `${big.join('\n')}\n`);
    kom(['search', 'newest 零命中壬'], s);
    const raw = read(MISS_FILE(s)) || '';
    assert('P1 超预算自动裁剪', Buffer.byteLength(raw, 'utf8') <= 64 * 1024, String(Buffer.byteLength(raw, 'utf8')));
    const rows = missRows(s);
    assert('P1 裁剪保留最新一行', rows.length > 0 && rows[rows.length - 1].q === 'newest 零命中壬', JSON.stringify(rows[rows.length - 1] || {}));
    assert('P1 超保留期的旧行被裁掉', rows.every(o => o.date !== DAYS_AGO(200)), JSON.stringify(rows.slice(0, 2)));
  }

  // ---------- ⑦ 度量路径不污染：eval / bench 不写自动账 ----------
  {
    const s = fresh();
    write(path.join(MEM(s), 'local', 'reflect', 'eval-queries.json'),
      JSON.stringify({ schema: 2, cases: [{ q: '评测零命中癸', expect: 'decisions.md' }] }));
    kom(['reflect', '--eval'], s);
    assert('P1 eval 零命中不写自动账', missRows(s).length === 0, JSON.stringify(missRows(s)));
  }

  // ---------- ⑧ 源码守卫：资格判定与消费端接线 ----------
  {
    const searchSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'search.mjs')) || '';
    const readSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'reflect-read.mjs')) || '';
    const missSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'misses.mjs')) || '';
    assert('P1 记账资格排除 scope 收窄、读取失败与时间过滤',
      /missEligible\s*=[\s\S]*?contentScope === 'all'[\s\S]*?!skippedUnreadable\s*&&\s*!since\s*&&\s*!until\s*&&\s*!asOf/.test(searchSrc), searchSrc.slice(0, 600));
    assert('P1 记账在只读守卫内', /if\s*\(missEligible\)\s*recordMiss\(/.test(searchSrc), '');
    assert('P1 消费端合并自动账且已裁决让位',
      /missStats\(proj,\s*days,\s*logQueries\)/.test(readSrc) && /if\s*\(!r\.pending\)\s*continue/.test(readSrc), '');
    assert('P1 账本落 local/（不入 git、不入 MEMVER）',
      /export const MISSES_FILE = 'local\/reflect\/misses\.jsonl'/.test(missSrc), '');
    assert('P1 写侧走尽力而为锁（F-12 同型）', /observeLedgerWrite\(proj,\s*'misses'/.test(missSrc), '');
  }
}

export const groups = [
  { n: 126, fn: G126 },
];