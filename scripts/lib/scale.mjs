// scale.mjs — 规模压测（P1-3 / O6-01）：合成 1k/5k/20k 条目 → 冷/热读成本与 MEMVER 写成本 → 判「该不该上索引」。
//
// 纪律（分析档 P1-3，D-18 的执行卡）：**先测后改**。本模块只产出曲线与判定，不含任何缓存实现——
// 触发值满足时按 size+mtime 失效的条目倒排缓存另起一卡，避免为假设场景提前付失效判断的复杂度。
//
// 测量口径（数字必须可解释，否则不可比）：
//   冷读   该档第 1 次 searchMemory 的墙钟耗时。读路径独占一个沙箱，memVersion 不先读；
//          OS 页缓存无法可移植清空，故冷读是真实冷启动的**下界**，不是绝对值。
//   热读   p50 / p95 取其余轮次；轮次 <3 时 p95 退化为最大值（不假装有分布）。
//   解析量 searchMemory 返回的 parsedFiles / parsedBytes（首轮实际读入量）。
//   写成本 memVersion(proj, { fresh:true }) 的全量遍历：每个写命令的 assertVersion 都会付这笔。
//          写路径也独占一个沙箱（先读一遍再量，会把写成本量成热缓存的假快）。
//   命中数 必须等于条目数——规模下漏读比慢更严重，先对功能再谈耗时。
//
// 隔离：每档独立 os.tmpdir()/kom-scale-* 沙箱，装空模板 + 合成条目，全程不碰真实记忆层；
// 唯一写真实层的是 local/reflect/scale.jsonl 账本（派生物，可整目录删）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { DAY_MS, keepOrCleanSandbox, nowStamp, readText, TEMPLATES, todayStr, userError, writeText } from './base.mjs';
import { withBestEffortLock } from './lock.mjs';
import { readJsonlLines, writeJsonlLines } from './jsonl.mjs';
import { memVersion } from './memory.mjs';
import { requireProject, scaffold } from './project.mjs';
import { pairwiseClusters, pairwisePairs } from './pairwise.mjs';
import { searchStrict } from './search.mjs';
import { SIMILARITY_TIERS, grams } from './text-sim.mjs';

// 判定单点：bench 输出、status 画像、文档口径都读这里，禁止各写一份
export const SCALE_THRESHOLDS = { n: 20000, hotP95Ms: 500, memverMs: 300 };
export const SCALE_FILE = 'local/reflect/scale.jsonl';
export const SCALE_KEYWORD = '规模词';
// 夹具配比是口径的一部分（文档写死 30/30/40），集中在这里而不是散在函数里做算术
const FIXTURE_SHARE = { list: 0.3, adr: 0.3 };
const SCALE_LOG_FILES = 30;
const SCALE_LEDGER_RUNS = 50; // 保留最近 50 次运行：按「整次运行」截断，切半会拿残档判定
const MAX_SIZE = 1000000;
const MAX_ROUNDS = 20;

export function scalePath(proj) {
  return path.join(proj.memDir, SCALE_FILE);
}

// ---------- 入参 ----------

// 每个拒收都重复用法：报错只说「错在哪」而不说「怎么用」，用户还得回去翻 help
const SCALE_USAGE = '用法：kom bench --scale <n[,n…]> [--rounds 1..20] [--json]（例如 --scale 1000,5000,20000）';

export function parseScaleSizes(raw, roundsRaw) {
  const parts = String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) throw userError(SCALE_USAGE);
  const sizes = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) throw userError(`--scale 档位必须是正整数（收到：${p}）；${SCALE_USAGE}`);
    const n = Number(p);
    if (n < 1 || n > MAX_SIZE) throw userError(`--scale 档位超出范围 1..${MAX_SIZE}（收到：${n}）；${SCALE_USAGE}`);
    if (!sizes.includes(n)) sizes.push(n);
  }
  sizes.sort((a, b) => a - b);
  const rounds = roundsRaw === undefined || String(roundsRaw).trim() === '' ? 3 : Number(String(roundsRaw).trim());
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > MAX_ROUNDS) {
    throw userError(`--rounds 必须是 1..${MAX_ROUNDS} 的整数（收到：${roundsRaw}）；${SCALE_USAGE}`);
  }
  return { sizes, rounds };
}

// ---------- 夹具 ----------

// 三类切分各占一份（列表 / ADR 节 / 日志列表）：只测一种切分等于只测一条代码路径。
// 每条都含同一个词，命中数必须等于条目数——这是「规模下没漏读」的唯一硬证据。
export function buildScaleFixture(memDir, n, today = todayStr()) {
  const convN = Math.floor(n * FIXTURE_SHARE.list);
  const decN = Math.floor(n * FIXTURE_SHARE.adr);
  const logN = n - convN - decN;

  const conv = ['# 本项目必须遵守的约定', ''];
  for (let i = 1; i <= convN; i++) {
    conv.push(`- ${SCALE_KEYWORD} 约定${i}：口径 ${'填充'.repeat(i % 5)} 记录${i}`, '');
  }
  writeText(path.join(memDir, 'conventions.md'), conv.join('\n'));

  const dec = ['# 决策记录（decisions）', ''];
  for (let i = 1; i <= decN; i++) {
    dec.push(`### 决策${i} ${SCALE_KEYWORD}`, '', `- ${SCALE_KEYWORD} 决策正文 ${'填充'.repeat(i % 4)} 记录${i}`, '');
  }
  writeText(path.join(memDir, 'decisions.md'), dec.join('\n'));

  if (logN > 0) {
    fs.mkdirSync(path.join(memDir, 'log'), { recursive: true });
    const dayCount = Math.min(SCALE_LOG_FILES, logN);
    const per = Math.floor(logN / dayCount);
    let rest = logN - per * dayCount;
    const base = Date.parse(`${today}T00:00:00Z`);
    for (let d = 0; d < dayCount; d++) {
      const day = new Date(base - d * DAY_MS).toISOString().slice(0, 10);
      const count = per + (rest-- > 0 ? 1 : 0);
      const lines = [`# ${day}`, '', '## 完成', ''];
      for (let i = 1; i <= count; i++) {
        lines.push(`- ${SCALE_KEYWORD} 日志${d}-${i}：${'填充'.repeat(i % 3)} 记录${d}-${i}`);
      }
      writeText(path.join(memDir, 'log', `${day}.md`), `${lines.join('\n')}\n`);
    }
  }
  return { convN, decN, logN };
}

// ---------- 测量 ----------

// 与 bloat.mjs 共用：单点在此（依赖方向 bloat → scale，不得反向）
export function quantile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i];
}

// 每档独立沙箱：写路径与读路径各用一个，避免「先量哪个」改变另一个的数字。
// 同一个沙箱里先跑 memVersion 会把全部文件读进页缓存，之后的「冷读」就名不副实。
// 与 bloat.mjs 的同名沙箱骨架有意保持两处：形参名／临时目录前缀／fixture 构造函数／keepOrCleanSandbox 标签都不同，参数化后不比现状短。
function withSandbox(size, fn) {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-scale-'));
  const home = path.join(box, 'home');
  const projRoot = path.join(box, 'proj');
  const memDir = path.join(projRoot, '.keep-memory');
  try {
    scaffold(path.join(TEMPLATES, 'global'), home, { DATE: todayStr() }, [], { quiet: true });
    scaffold(path.join(TEMPLATES, 'project'), memDir,
      { PROJECT_NAME: path.basename(projRoot), DATE: todayStr() }, [], { quiet: true });
    buildScaleFixture(memDir, size);
    return fn({ root: projRoot, memDir }, home);
  } finally {
    keepOrCleanSandbox('SCALE', box);
  }
}

export function measureScale(size, rounds = 3) {
  // 写路径：写命令每次 assertVersion 都要付一次全量遍历，必须绕过进程内指纹缓存
  const write = withSandbox(size, (proj) => {
    const w0 = performance.now();
    const mv = memVersion(proj, { fresh: true });
    return { memverBytes: mv.bytes, memverMs: Math.round(performance.now() - w0) };
  });

  // 读路径：第一个 searchMemory 就是该沙箱的第一次全量读，冷读才成立
  const read = withSandbox(size, (proj, home) => {
    const times = [];
    let files = 0, bytes = 0, hits = 0;
    for (let i = 0; i < rounds; i++) {
      const t0 = performance.now();
      const r = searchStrict({ proj, kws: [SCALE_KEYWORD], scope: 'all', all: false, globalHome: home });
      times.push(Math.round(performance.now() - t0));
      if (i === 0) { files = r.parsedFiles; bytes = r.parsedBytes; }
      hits = r.hits.length;
    }
    const coldMs = times[0];
    const hot = times.slice(1).length ? times.slice(1) : times.slice();
    const hotSorted = [...hot].sort((a, b) => a - b);
    return {
      files, bytes, coldMs,
      hotP50Ms: quantile(hotSorted, 0.5),
      hotP95Ms: quantile(hotSorted, 0.95),
      hits,
    };
  });

  return { n: size, rounds, ...read, ...write };
}

// ---------- 多项目登记册压测档（CR-7 / F-26）----------
// 只量两两内核（pairwise.mjs）：文件读取是 O(n)，斜率由比较面决定；
// 夹具纯内存合成，不建沙箱、不碰真实记忆层，比单项目档隔离得更彻底。
export const PAIRWISE_MAX_SIZE = 5000;
const PAIRWISE_PROJECTS = 10;

export function buildPairwiseFixture(n) {
  const gramsList = [];
  const projects = [];
  for (let i = 0; i < n; i++) {
    const body = `统一口径 ${i % 37}：${'填充'.repeat(i % 5)} 记录${i}`;
    gramsList.push(grams(body));
    projects.push(`p${i % PAIRWISE_PROJECTS}`);
  }
  return { gramsList, projects };
}

export function measurePairwise(size, rounds = 3) {
  const { gramsList, projects } = buildPairwiseFixture(size);
  const time = (fn) => {
    const t = [];
    for (let i = 0; i < rounds; i++) {
      const t0 = performance.now();
      fn();
      t.push(performance.now() - t0);
    }
    return Math.round(Math.min(...t));
  };
  // 档位与默认阈值同源：cross.simMin 默认 = related，global.dupSim 默认 = rewrite
  const crossMs = time(() => pairwiseClusters(gramsList, projects, SIMILARITY_TIERS.related));
  const dupMs = time(() => pairwisePairs(gramsList, SIMILARITY_TIERS.rewrite));
  return { n: size, rounds, crossMs, dupMs };
}

// 斜率判定：末档/首档耗时比 ÷ (档位比)²。≈1 即 n²；判据只描述形状，不设通过线。
export function judgePairwiseSlope(rows) {
  if (!rows || rows.length < 2) return { ok: false, growth: 0, crossRatio: 0, dupRatio: 0, verdict: '档位不足两档，无法判定斜率' };
  const a = rows[0];
  const b = rows[rows.length - 1];
  const growth = (Number(b.n) / Number(a.n)) ** 2;
  const ratio = (x, y) => Number((x / Math.max(0.05, y)).toFixed(2));
  const crossRatio = ratio(b.crossMs / growth, a.crossMs);
  const dupRatio = ratio(b.dupMs / growth, a.dupMs);
  const shape = (x) => (x >= 0.5 && x <= 2 ? '≈n²' : (x < 0.5 ? '低于 n²' : '高于 n²'));
  return {
    ok: true, growth: Number(growth.toFixed(1)), crossRatio, dupRatio,
    verdict: `跨项目聚类 ${shape(crossRatio)}（实测/预测 ${crossRatio}）· 并条候选 ${shape(dupRatio)}（实测/预测 ${dupRatio}）`,
  };
}

export function cmdBenchPairwise(args) {
  const raw = String(args.options?.pairwise || '').trim();
  if (args.options?.from || args.options?.with || String(args.options?.scale || '').trim()) {
    throw userError('--pairwise 不能与 --from/--with/--scale 同用：口径互斥（语料质量 / 单项目规模 / 两两内核）');
  }
  if (String(args.options?.bloat || '').trim()) {
    throw userError('--pairwise 不能与 --bloat 同用：口径互斥（两两内核 / 候选膨胀）');
  }
  const sizes = parseScaleSizes(raw, undefined).sizes;
  const tooBig = sizes.filter(n => n > PAIRWISE_MAX_SIZE);
  if (tooBig.length) throw userError(`--pairwise 档位上限 ${PAIRWISE_MAX_SIZE}（O(n²) 会更慢，压测本身成了负担）：${tooBig.join(',')}`);
  const rows = sizes.map(n => measurePairwise(n));
  const slope = judgePairwiseSlope(rows);
  if (args.flags?.json) {
    console.log(JSON.stringify({ kind: 'pairwise', sizes: rows, slope }, null, 2));
    return;
  }
  const head = ['条目', '跨项目聚类ms', '并条候选ms'];
  const body = rows.map(r => [String(r.n), String(r.crossMs), String(r.dupMs)]);
  console.log(renderTable(head, body));
  console.log(`斜率判定（首档→末档，n² 应放大 ${slope.growth} 倍）：${slope.verdict}`);
  console.log('  说明：只量两两内核，不含文件读取（O(n)）；超限降级的计数在 status --cross / tidy --global 输出。');
}

// ---------- 判定 ----------

// 只对 >= 20k 的记录下结论：拿 5k 的数字冒充 20k 的判定，比不判定更糟。
export function judgeScale(rows) {
  const covered = (rows || []).filter(r => r && Number(r.n) >= SCALE_THRESHOLDS.n);
  if (!covered.length) {
    return { threshold: SCALE_THRESHOLDS, covered: false, n: null, triggered: false, invalid: false, reasons: [] };
  }
  const top = covered.reduce((a, b) => (Number(b.n) > Number(a.n) ? b : a));
  // 账本缺字段时不能按「0ms」放行：NaN > 阈值恒为 false，会静默判成「未触发」（假阴性）
  const missing = ['hotP95Ms', 'memverMs'].filter(k => top[k] == null || !Number.isFinite(Number(top[k])));
  if (missing.length) {
    return { threshold: SCALE_THRESHOLDS, covered: true, n: Number(top.n), triggered: false, invalid: true,
      reasons: [`账本行缺 ${missing.join(' / ')}，无法判定`] };
  }
  const reasons = [];
  if (Number(top.hotP95Ms) > SCALE_THRESHOLDS.hotP95Ms) {
    reasons.push(`热读 p95 ${top.hotP95Ms}ms > ${SCALE_THRESHOLDS.hotP95Ms}ms`);
  }
  if (Number(top.memverMs) > SCALE_THRESHOLDS.memverMs) {
    reasons.push(`MEMVER 写 ${top.memverMs}ms > ${SCALE_THRESHOLDS.memverMs}ms`);
  }
  return { threshold: SCALE_THRESHOLDS, covered: true, n: Number(top.n), triggered: reasons.length > 0, invalid: false, reasons };
}

// ---------- 账本 ----------

export function appendScaleRecords(proj, run, ts, rows) {
  withBestEffortLock(proj.memDir, 'scale', () => {
    const p = scalePath(proj);
    const prev = readJsonlLines(p);
    const all = [...prev, ...rows.map(r => JSON.stringify({ cmd: 'bench-scale', ts, run, ...r }))];
    // 按「整次运行」截断：切在半次运行中间，status 会拿残档判定（例如只剩 20000 之外的小档 → 谎报「未覆盖」）
    const order = [];
    const byRun = new Map();
    for (const line of all) {
      let o;
      try { o = JSON.parse(line); } catch { continue; } // 坏行丢弃：账本是观测层，不阻塞写入
      const id = o.run || `no-run@${o.ts || ''}`;
      if (!byRun.has(id)) { byRun.set(id, []); order.push(id); }
      byRun.get(id).push(line);
    }
    const kept = order.slice(-SCALE_LEDGER_RUNS).flatMap(id => byRun.get(id));
    writeJsonlLines(p, kept);
  });
}

export function readScaleRecords(proj) {
  const raw = readText(scalePath(proj));
  if (!raw) return [];
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* 坏行跳过：账本是观测层，不阻塞 status */ }
  }
  return out;
}

// 末次运行 = 文件里最后一条的 run；同一 run 的多档必须一起看，否则「最大档」会取到上一次的
export function lastScaleRun(proj) {
  const rows = readScaleRecords(proj);
  if (!rows.length) return [];
  const last = rows[rows.length - 1];
  const run = last.run || '';
  if (!run) return [last];
  return rows.filter(r => (r.run || '') === run);
}

// ---------- 展示 ----------

// 与 bloat.mjs 共用：单点在此（依赖方向 bloat → scale）
export function sizeText(b) {
  const n = Number(b) || 0;
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${(n / 1024).toFixed(1)}KB`;
}

// status 的两行画像：只读账本，不现场压测（status 必须快，压测是显式动作）
export function scaleStatusBlock(proj) {
  const rows = lastScaleRun(proj);
  if (!rows.length) {
    return { text: `规模实测：无记录（kom bench --scale 1000,5000,20000 生成曲线）`, triggered: false };
  }
  const top = rows.reduce((a, b) => (Number(b.n) > Number(a.n) ? b : a));
  const judge = judgeScale(rows);
  let verdict;
  if (judge.invalid) verdict = `不判定（${judge.reasons.join('；')}）`;
  else if (judge.triggered) verdict = `已触发索引（${judge.reasons.join('；')}）——按分析档 P1-3，索引另起 1 卡`;
  else if (!judge.covered) verdict = `未覆盖 ${SCALE_THRESHOLDS.n}，不判定（本次最高 @${top.n}）`;
  else verdict = '未触发索引';
  const line1 = `规模实测：@${top.n} 解析 ${sizeText(top.bytes)}/${top.files} 文件 · 冷读 ${top.coldMs}ms · `
    + `热读 p50 ${top.hotP50Ms}ms / p95 ${top.hotP95Ms}ms`;
  const line2 = `          MEMVER ${sizeText(top.memverBytes)}/${top.memverMs}ms`
    + `（阈值 ${SCALE_THRESHOLDS.hotP95Ms}/${SCALE_THRESHOLDS.memverMs}ms）→ ${verdict}`
    + `（${String(top.ts || '').slice(0, 10) || '?'}，kom bench --scale）`;
  return { text: `${line1}\n${line2}`, triggered: !!(judge.covered && judge.triggered) };
}

// ---------- 命令 ----------

// 终端列宽：CJK 与全角字符占两格，padEnd 只数码点会把表头整行挤歪
function dispWidth(s) {
  let w = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    const wide = (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6);
    w += wide ? 2 : 1;
  }
  return w;
}

function renderTable(head, body) {
  const widths = head.map((h, i) => Math.max(dispWidth(h), ...body.map(row => dispWidth(row[i]))) + 2);
  const line = cells => `  ${cells.map((c, i) => c + ' '.repeat(Math.max(0, widths[i] - dispWidth(c)))).join('')}`;
  return [line(head), ...body.map(line)].join('\n');
}

function renderReport(rows, judge) {
  const head = ['条目', '文件', '解析', '冷读ms', '热p50', '热p95', '命中', 'MEMVER', '写ms'];
  const body = rows.map(r => [String(r.n), String(r.files), sizeText(r.bytes), String(r.coldMs),
    String(r.hotP50Ms), String(r.hotP95Ms), String(r.hits), sizeText(r.memverBytes), String(r.memverMs)]);
  const lines = [`规模压测：${rows.length} 档 × ${rows[0]?.rounds ?? '?'} 轮（沙箱隔离，不碰真实记忆层）`,
    renderTable(head, body)];
  const badHits = rows.filter(r => r.hits !== r.n);
  if (badHits.length) {
    // 漏读比慢严重：这条不能只打印，否则 CI 里「命中 0 但耗时 5ms」会被当好消息
    lines.push(`! 命中数不等于条目数：${badHits.map(r => `@${r.n} 命中 ${r.hits}`).join('，')}——先查漏读，再谈耗时`);
  }
  if (judge.invalid) {
    lines.push(`判定：${judge.reasons.join('；')}——账本行不完整，不判定`);
  } else if (!judge.covered) {
    lines.push(`判定：本次未覆盖 ${SCALE_THRESHOLDS.n} 档，不给结论（至少跑一次 --scale ${SCALE_THRESHOLDS.n} 才能判定）`);
  } else if (judge.triggered) {
    lines.push(`判定（@${judge.n}，阈值 热读p95 ${SCALE_THRESHOLDS.hotP95Ms}ms / 写 ${SCALE_THRESHOLDS.memverMs}ms）：⚠ 已触发索引`);
    lines.push(`  ${judge.reasons.join('；')}`);
    lines.push('  按分析档 P1-3，索引另起 1 卡：按 size+mtime 失效的条目倒排缓存，落 local/、可一键删除、不引 sqlite');
  } else {
    const top = rows.find(r => r.n === judge.n) || {};
    lines.push(`判定（@${judge.n}，阈值 热读p95 ${SCALE_THRESHOLDS.hotP95Ms}ms / 写 ${SCALE_THRESHOLDS.memverMs}ms）：未触发索引`);
    lines.push(`  @${judge.n} 热读 p95 ${top.hotP95Ms}ms、写 ${top.memverMs}ms 均在阈值内`);
  }
  return lines.join('\n');
}

export function cmdBenchScale(args) {
  const rawScale = String(args.options?.scale || '').trim();
  if (args.options?.from || args.options?.with) {
    throw userError('--scale 不能与 --from/--with 同用：前者压测合成的规模夹具，后者跑真实语料（两种口径不能混）');
  }
  if (String(args.options?.pairwise || '').trim()) {
    throw userError('--scale 不能与 --pairwise 同用：一个量单项目规模，一个量两两内核（两种口径不能混）');
  }
  if (String(args.options?.bloat || '').trim()) {
    throw userError('--scale 不能与 --bloat 同用：一个量单项目规模，一个量候选膨胀（两种口径不能混）');
  }
  if (args.flags?.verbose) throw userError('--verbose 只用于 --from 语料模式：--scale 规模压测的输出已经逐档给全字段');
  const { sizes, rounds } = parseScaleSizes(rawScale, args.options?.rounds);
  const json = !!args.flags?.json;
  const proj = requireProject(); // 账本落真实项目的 local/；夹具本身在沙箱

  const rows = sizes.map(n => measureScale(n, rounds));
  const judge = judgeScale(rows);
  const run = new Date().toISOString();
  const ts = nowStamp();
  try { appendScaleRecords(proj, run, ts, rows); } catch { /* 账本写不进不改变本次测量结果 */ }

  if (json) {
    console.log(JSON.stringify({ kind: 'scale', run, sizes: rows, judge }, null, 2));
  } else {
    console.log(renderReport(rows, judge));
  }
  if (rows.some(r => r.hits !== r.n)) process.exitCode = 1;
}
