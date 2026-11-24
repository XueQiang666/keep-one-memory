// ui.mjs — kom ui：只读单页健康面板（静态单文件 HTML）
//
// 设计红线（卡 O5-01）：
//   1. 单文件、零网络：内联 CSS + 内联 SVG，不引脚本 / 外链 / CDN / 外部字体
//   2. 只读：不改写记忆条目、不写 MEMVER、不抢锁；产物落 local/reports/（local/ 不入指纹）
//   3. 不新增采集：只用 metrics.jsonl / presented.jsonl / MEMVER / open-loops.md / 条目解析
//   4. 每个数字可解释：页脚列口径；空数据写「无记录」，不画假曲线
//
// 版式取向（用户 2026-11-17 拍板）：自用健康度面板，信息密度优先。

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { CWD, PROJECT_FILES, envError, exists, nowStamp, oneline, readText, todayStr, userError, writeText } from './base.mjs';
import { readOnlyMode } from './args.mjs';
import { findProject } from './project.mjs';
import { memVersion } from './memory.mjs';
import { enumerateEntries, presentedEntryMap, scanEntryLifecycle } from './lifecycle.mjs';
import { readMetrics } from './metrics.mjs';
import { readPresented } from './presented.mjs';
import { fenceStates, itemBlocks, sectionBounds } from './markdown.mjs';
import { latestRecord, legacyDays, legacyPath, readDayRecords, sessionDays } from './pending.mjs';
import { wrapupGap } from './wrapup.mjs';

const ACTIVE_DAYS = 30;
const COLD_SHOWN = 30;
const NEXT_SHOWN = 8;
const PENDING_FILE = 'local/pending';

// HTML 转义：记忆正文是「不可信输入」，任何位置都不得裸拼
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function listItems(lines, titleRe) {
  const sec = sectionBounds(lines, titleRe);
  if (!sec) return [];
  return itemBlocks(lines, sec.start, sec.end)
    .map(b => b.text.split('\n')[0].trim())
    .map(t => t.replace(/^(?:[-*+]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s*/, '').trim())
    .filter(Boolean);
}

// 只数共享记忆层里的 [待确认]（围栏内不算：代码示例不应触发提醒）
function pendingCount(proj) {
  let n = 0;
  for (const f of PROJECT_FILES) {
    const md = readText(path.join(proj.memDir, f));
    if (!md) continue;
    const lines = md.split(/\r?\n/);
    const fences = fenceStates(lines);
    for (let i = 0; i < lines.length; i++) {
      if (fences[i]) continue;
      if (/\[待确认/.test(lines[i])) n++;
    }
  }
  return n;
}

// 最近一次散场证据：新形态（按会话一文件）优先，旧按日文件只作回退。
// 视图字段保持不变（date/files/commits/runs/firstAt/lastAt），另加 session/entry 便于排障。
function pendingSnapshot(proj) {
  const rec = latestRecord(proj);
  if (rec) {
    return {
      date: String(rec.date || ''),
      files: Array.isArray(rec.files) ? rec.files.length : 0,
      commits: Array.isArray(rec.commits) ? rec.commits.length : 0,
      runs: Number(rec.runs || 0),
      firstAt: String(rec.firstAt || ''),
      lastAt: String(rec.lastAt || ''),
      session: rec.session ? String(rec.session) : '',
      entry: rec.entry ? String(rec.entry) : '',
      sessions: sessionDays(proj).reduce((n, d) => n + readDayRecords(proj, d).length, 0),
    };
  }
  const days = legacyDays(proj);
  if (!days.length) return null;
  const day = days.at(-1);
  let o = null;
  try { o = JSON.parse(readText(legacyPath(proj, day)) || ''); } catch { o = null; }
  if (!o) return { date: day, files: 0, runs: 0, firstAt: '', lastAt: '' };
  return {
    date: String(o.date || day),
    files: Array.isArray(o.files) ? o.files.length : 0,
    commits: Array.isArray(o.commits) ? o.commits.length : 0,
    runs: Number(o.runs || 0),
    firstAt: String(o.firstAt || ''),
    lastAt: String(o.lastAt || ''),
    legacy: true,
  };
}

function fileHealth(proj) {
  const rows = enumerateEntries(proj);
  const life = scanEntryLifecycle(proj);
  const { map } = presentedEntryMap(proj);
  const coldKeys = new Set(life.cold.map(r => `${r.file}|${r.line}`));
  const out = PROJECT_FILES.map(name => ({
    name, entries: 0, deprecated: 0, cold: 0, undated: 0, lastPresented: '', bytes: 0,
  }));
  const byName = new Map(out.map(r => [r.name, r]));
  for (const r of rows) {
    const row = byName.get(r.file);
    if (!row) continue;
    row.entries++;
    if (r.deprecated) row.deprecated++;
    if (!r.date) row.undated++;
    if (coldKeys.has(`${r.file}|${r.line}`)) row.cold++;
    const ts = map.get(`${path.basename(r.file).toLowerCase()}|${r.fp}`);
    if (ts && String(ts).slice(0, 10) > row.lastPresented) row.lastPresented = String(ts).slice(0, 10);
    row.bytes += Buffer.byteLength(r.text, 'utf8');
  }
  for (const r of out) {
    const p = path.join(proj.memDir, r.name);
    if (exists(p)) r.bytes = fs.statSync(p).size;
  }
  return out;
}

function activeSeries(proj) {
  const rows = readMetrics(proj, ACTIVE_DAYS);
  const days = [];
  for (let i = ACTIVE_DAYS - 1; i >= 0; i--) days.push(todayStr(new Date(Date.now() - i * 86400000)));
  const map = new Map(days.map(d => [d, { day: d, total: 0, search: 0 }]));
  for (const r of rows) {
    const d = String(r.ts || '').slice(0, 10);
    const e = map.get(d);
    if (!e) continue;
    e.total++;
    if (r.cmd === 'search') e.search++;
  }
  return { days: [...map.values()], rows };
}

function lastSearch(proj) {
  const rows = readMetrics(proj, 0);
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.cmd !== 'search') continue;
    return { date: String(r.ts || '').slice(0, 10), files: Number(r.files || 0), bytes: Number(r.bytes || 0), hits: Number(r.hits || 0) };
  }
  return null;
}

export function collectUiData(proj) {
  const today = todayStr();
  const mv = memVersion(proj);
  const life = scanEntryLifecycle(proj);
  const { searchRows } = presentedEntryMap(proj);
  const presented = readPresented(proj, ACTIVE_DAYS);
  const logPath = path.join(proj.memDir, 'log', `${today}.md`);
  const hasLogToday = exists(logPath);
  const gap = hasLogToday ? [] : wrapupGap(proj);
  const loopsMd = readText(path.join(proj.memDir, 'open-loops.md')) || '';
  const loopLines = loopsMd.split(/\r?\n/);
  const focus = listItems(loopLines, /^##\s*当前焦点/)[0] || '';
  const next = listItems(loopLines, /^##\s*下一步/);
  const active = activeSeries(proj);
  const life80 = {
    entries: life.entries,
    cold: life.cold.length,
    undated: life.undated,
    tooYoung: life.tooYoung,
    presentedHits: life.presentedHits,
    deprecated: life.deprecatedCount,
    coldDays: life.coldDays,
    searchRows,
  };
  return {
    meta: {
      project: path.basename(proj.root),
      root: proj.root,
      memDir: path.relative(proj.root, proj.memDir).split(path.sep).join('/') || '.',
      today,
      generatedAt: nowStamp(),
      ver: mv.ver,
      memFiles: mv.files,
      memBytes: mv.bytes,
      unreadable: (mv.unreadable || []).length,
    },
    life: life80,
    files: fileHealth(proj),
    cold: life.cold
      .slice()
      .sort((a, b) => b.days - a.days || a.file.localeCompare(b.file) || a.line - b.line)
      .slice(0, COLD_SHOWN)
      .map(r => ({ file: r.file, line: r.line, days: r.days, text: oneline(r.text).slice(0, 96) })),
    health: {
      pending: pendingCount(proj),
      hasLogToday,
      gap,
      focus,
      next: next.slice(0, NEXT_SHOWN),
      nextMore: Math.max(0, next.length - NEXT_SHOWN),
      capture: pendingSnapshot(proj),
      recallRows: presented.filter(r => r.cmd === 'recall').length,
      tidyRows: presented.filter(r => r.cmd === 'tidy').length,
    },
    active: { days: active.days, lastSearch: lastSearch(proj), metricRows: active.rows.length },
  };
}

function barChart(days) {
  const W = 640, H = 110, PAD = 4;
  const max = Math.max(1, ...days.map(d => d.total));
  const bw = (W - PAD * 2) / days.length;
  const bars = days.map((d, i) => {
    const h = Math.round((d.total / max) * (H - 24));
    const x = (PAD + i * bw).toFixed(1);
    const y = H - 18 - h;
    const title = `${d.day}：${d.total} 次（search ${d.search}）`;
    return `<rect x="${x}" y="${y.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h}" rx="1.5" class="bar"><title>${esc(title)}</title></rect>`;
  }).join('');
  const labels = [0, 9, 19, 29].filter(i => days[i]).map(i => {
    const x = (PAD + i * bw + bw / 2).toFixed(1);
    return `<text x="${x}" y="${H - 4}" class="axis" text-anchor="middle">${esc(days[i].day.slice(5))}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="近 ${days.length} 天命令活跃度">${bars}${labels}</svg>`;
}

function table(rows, cols) {
  const head = cols.map(c => `<th${c.num ? ' class="num"' : ''}>${esc(c.title)}</th>`).join('');
  const body = rows.map(r => `<tr>${cols.map(c => `<td${c.num ? ' class="num"' : ''}>${c.cell(r)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}" class="muted">无记录</td></tr>`}</tbody></table>`;
}

export function renderHtml(d) {
  const m = d.meta;
  const h = d.health;
  const coldPct = d.life.entries ? Math.round((d.life.cold / d.life.entries) * 100) : 0;
  const stat = (label, value, note = '', key = '') => `<div class="stat"${key ? ` data-k="${esc(key)}" data-v="${esc(value)}"` : ''}><div class="v">${esc(value)}</div><div class="k">${esc(label)}</div>${note ? `<div class="n">${esc(note)}</div>` : ''}</div>`;
  const fileRows = table(d.files, [
    { title: '文件', cell: r => esc(r.name) },
    { title: '条目', num: true, cell: r => esc(r.entries) },
    { title: '冷', num: true, cell: r => `<span class="${r.cold ? 'hot' : ''}">${esc(r.cold)}</span>` },
    { title: '废弃', num: true, cell: r => esc(r.deprecated) },
    { title: '无日期', num: true, cell: r => esc(r.undated) },
    { title: '最近命中', cell: r => esc(r.lastPresented || '未展示') },
  ]);
  const coldHtml = d.cold.length
    ? `<ol class="cold">${d.cold.map(r => `<li><span class="days">${esc(r.days)} 天</span> <code>${esc(r.file)}:${esc(r.line)}</code> ${esc(r.text)}</li>`).join('')}</ol>`
    : `<p class="muted">无冷条目（阈值 ${esc(d.life.coldDays)} 天；无日期条目无法判龄，未计入）。</p>`;
  const nextHtml = h.next.length
    ? `<ol class="next">${h.next.map(t => `<li>${esc(t)}</li>`).join('')}</ol>${h.nextMore ? `<p class="muted">…另有 ${esc(h.nextMore)} 条未列出</p>` : ''}`
    : '<p class="muted">下一步为空</p>';
  const cap = h.capture;
  const capHtml = cap
    ? `<div class="kv"><span>最新快照</span><b>${esc(cap.date)}</b></div>
       <div class="kv"><span>重跑次数</span><b>${esc(cap.runs)}</b></div>
       <div class="kv"><span>变更文件 / 提交</span><b>${esc(cap.files)} / ${esc(cap.commits ?? 0)}</b></div>
       <div class="kv"><span>最后刷新</span><b>${esc(cap.lastAt || '—')}</b></div>`
    : '<p class="muted">无 capture 快照（收尾兜底未跑过）</p>';
  const last = d.active.lastSearch;
  const lastHtml = last
    ? `<div class="kv"><span>最近一次 search</span><b>${esc(last.date)}</b></div>
       <div class="kv"><span>解析规模</span><b>${esc(last.files)} 文件 / ${(last.bytes / 1024).toFixed(1)}KB</b></div>
       <div class="kv"><span>命中条数</span><b>${esc(last.hits)}</b></div>`
    : '<p class="muted">近 30 天无 search 记录</p>';
  const gapText = h.hasLogToday
    ? '今日已写日志'
    : `今日未写日志${h.gap.length ? `（检测到${h.gap.join('、')}，但日志缺失）` : ''}`;
  const activeHtml = d.active.metricRows
    ? barChart(d.active.days)
    : `<p class="muted">近 ${ACTIVE_DAYS} 天无记录（metrics.jsonl 为空：跑过 search / recall / tidy 后才有曲线）</p>`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>kom 记忆面板 · ${esc(m.project)}</title>
<style>
:root{--bg:#f6f7f9;--panel:#fff;--ink:#1b1f24;--muted:#6b7280;--line:#e5e7eb;--accent:#2563eb;--warn:#b45309;--hot:#b91c1c}
@media (prefers-color-scheme:dark){:root{--bg:#0f1216;--panel:#171c22;--ink:#e6e9ee;--muted:#9aa4b2;--line:#2a313a;--accent:#7aa2f7;--warn:#fbbf24;--hot:#f87171}}
*{box-sizing:border-box}
body{margin:0;padding:24px;background:var(--bg);color:var(--ink);font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:1180px;margin:0 auto}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:baseline;justify-content:space-between;margin-bottom:16px}
h1{font-size:18px;margin:0;letter-spacing:.2px}
h2{font-size:13px;margin:0 0 10px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.meta{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:10px;margin-bottom:14px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.stat .v{font-size:24px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.15}
.stat .k{font-size:12px;color:var(--muted);margin-top:2px}
.stat .n{font-size:11px;color:var(--muted);margin-top:4px}
.grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:14px}
@media (max-width:860px){.grid{grid-template-columns:1fr}}
section{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin-bottom:14px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
th{color:var(--muted);font-weight:500;font-size:12px}
tr:last-child td{border-bottom:0}
.num{text-align:right;font-variant-numeric:tabular-nums}
.hot{color:var(--hot);font-weight:600}
.muted{color:var(--muted)}
code{font:12px ui-monospace,SFMono-Regular,Consolas,monospace;background:rgba(127,127,127,.12);padding:1px 4px;border-radius:3px}
ol.cold,ol.next{margin:0;padding-left:22px}
ol.cold li,ol.next li{margin:5px 0}
.days{display:inline-block;min-width:62px;color:var(--warn);font-variant-numeric:tabular-nums;font-weight:600}
.kv{display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px dashed var(--line);font-size:13px}
.kv:last-child{border-bottom:0}
.kv span{color:var(--muted)}
.kv b{font-variant-numeric:tabular-nums;font-weight:600}
.badge{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px;border:1px solid var(--line)}
.badge.ok{color:#047857;border-color:#a7f3d0}
.badge.bad{color:var(--hot);border-color:#fecaca}
svg{width:100%;height:auto;display:block}
.bar{fill:var(--accent);opacity:.85}
.axis{fill:var(--muted);font-size:10px}
footer{color:var(--muted);font-size:12px;line-height:1.7;padding:6px 2px 20px}
footer b{color:var(--ink)}
</style>
</head>
<body><div class="wrap">
<header>
  <div><h1>kom 记忆面板 · ${esc(m.project)}</h1>
  <div class="meta">${esc(m.memDir)} · MEMVER ${esc(m.ver)} · ${esc(m.memFiles)} 文件 / ${(m.memBytes / 1024).toFixed(1)}KB${m.unreadable ? ` · ${esc(m.unreadable)} 个文件不可读` : ''}</div></div>
  <div class="meta">生成于 ${esc(m.generatedAt)}</div>
</header>

<div class="stats">
  ${stat('条目总数', d.life.entries, `${esc(d.life.coldDays)} 天冷阈值`, 'entries')}
  ${stat('冷条目', d.life.cold, `占 ${coldPct}%`, 'cold')}
  ${stat('已废弃', d.life.deprecated, '同档降权', 'deprecated')}
  ${stat('待确认', h.pending, '需人工裁定', 'pending')}
  ${stat('今日收尾', h.hasLogToday ? '已写' : '未写', h.hasLogToday ? '日志已落' : '用 kom log 补', 'log-today')}
  ${stat('展示账行', d.life.searchRows, `近 30 天 recall ${h.recallRows}`, 'search-rows')}
</div>

<div class="grid">
  <div>
    <section><h2>文件健康</h2>${fileRows}</section>
    <section><h2>冷条目（≥${esc(d.life.coldDays)} 天未被检索）· 前 ${esc(d.cold.length)} 条</h2>${coldHtml}</section>
    <section><h2>近 ${ACTIVE_DAYS} 天活跃度</h2>${activeHtml}${lastHtml}</section>
  </div>
  <div>
    <section><h2>未收口</h2>
      <div class="kv"><span>今日收尾</span><b><span class="badge ${h.hasLogToday ? 'ok' : 'bad'}">${esc(gapText)}</span></b></div>
      <div class="kv"><span>当前焦点</span><b>${esc(h.focus || '（空）')}</b></div>
      <div class="kv"><span>待确认条目</span><b>${esc(h.pending)}</b></div>
      <div class="kv"><span>无日期条目</span><b>${esc(d.life.undated)}（无法判龄）</b></div>
      <h2 style="margin-top:14px">下一步</h2>${nextHtml}
    </section>
    <section><h2>Capture 快照</h2>${capHtml}</section>
    <section><h2>口径</h2>
      <div class="kv"><span>冷条目</span><b>≥阈值且展示账无记录</b></div>
      <div class="kv"><span>展示账</span><b>search 命中明细（近 30 天）</b></div>
      <div class="kv"><span>已废弃</span><b>[已废弃] 标记条目</b></div>
      <div class="kv"><span>待确认</span><b>[待确认] 行（围栏外）</b></div>
    </section>
  </div>
</div>

<footer>
  <b>只读面板</b>：本页不写记忆层、不入 MEMVER，可随时删除后重生成。<br>
  数据源：MEMVER 指纹、条目解析（与 search 同源）、<code>local/reflect/presented.jsonl</code>、<code>local/reflect/metrics.jsonl</code>、<code>open-loops.md</code>。<br>
  冷条目只在「有条目内日期且未满阈值 / 未被检索」时判定；无日期条目不参与，避免把「没写日期」误报成「很久没用」。
</footer>
</div></body></html>
`;
}

// 打开产物（CR-9）：一律参数数组、不开 shell——路径里的引号/空格/特殊字符不再进命令解释器。
// Windows 的 `start` 把第一个引号参数当窗口标题，故参数表里留一个空标题位。
function openFile(p) {
  const [cmd, argv] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '', p]]
    : process.platform === 'darwin' ? ['open', [p]] : ['xdg-open', [p]];
  try {
    const child = spawn(cmd, argv, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => { /* 打不开只影响便利性 */ });
    child.unref();
  } catch { /* 同上 */ }
}

export function cmdUi(args) {
  const proj = findProject(CWD);
  if (!proj) throw envError('当前位置向上未找到项目记忆 → 在项目根执行 kom init');
  const outArg = String(args.options?.out ?? '').trim();
  const readonly = readOnlyMode();
  const defaultOut = path.join(proj.memDir, 'local', 'reports', `kom-ui-${todayStr()}.html`);
  let target = outArg === '-' ? '-' : path.resolve(outArg || defaultOut);

  if (readonly && target !== '-') {
    const inside = target === path.resolve(proj.memDir) || target.startsWith(`${path.resolve(proj.memDir)}${path.sep}`);
    if (inside) {
      throw userError('KOM_READ_ONLY=1：ui 默认产物在记忆层内，只读模式请用 --out 指到项目外（或 --out - 打 stdout）');
    }
  }

  const t0 = Date.now();
  const data = collectUiData(proj);
  const html = renderHtml(data);
  const ms = Date.now() - t0;
  const bytes = Buffer.byteLength(html, 'utf8');
  if (target === '-') {
    process.stdout.write(html);
    return;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeText(target, html);
  console.log(`✓ 已生成记忆面板：${target}（${(bytes / 1024).toFixed(1)}KB，${ms}ms）`);
  console.log(`  ${data.life.entries} 条目 · 冷 ${data.life.cold} · 已废弃 ${data.life.deprecated} · 待确认 ${data.health.pending} · ${data.health.hasLogToday ? '今日已写日志' : '今日未写日志'}`);
  if (args.flags?.open) openFile(target);
}
