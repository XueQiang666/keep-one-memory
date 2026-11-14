// search.mjs — 跨层检索
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, GLOBAL_FILES, GLOBAL_HOME, PROJECT_FILES, exists, fail, isPlaceholderLine, readText } from './base.mjs';
import { readOnlyMode } from './args.mjs';
import { fenceStates, markerBlock, searchUnits } from './markdown.mjs';
import { noteVer } from './memory.mjs';
import { ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE, LOG_ARCHIVE_DIR } from './paths.mjs';
import { findProject, samePath } from './project.mjs';

// ---------- 检索（search）—— 跨层找「记忆里写过什么」，替代全目录盲 grep ----------

// 检索范围 = 共享记忆层全部：全局 4 文件 + 项目 5 文件 + 全部日志 + 归档 + 批次卡。
// local/（个人笔记 + harvest 候选区）不搜——非正式层、可能含未脱敏原文，检索是找「入账的知识」。
export const SEARCH_PER_FILE_SHOWN = 5;
export const SEARCH_MAX_SHOWN = 20;
export const SEARCH_SNIPPET_LIMIT = 800;
export const SEARCH_STDOUT_LIMIT = 12000;
// 片段渲染的三个预算参数（Q3-02 具名化）：省略标记预留 / 最短可展示剩余 / 命中词前上下文
const SNIPPET_ELLIPSIS_RESERVE = 60;
const SNIPPET_MIN_REMAIN = 24;
const SNIPPET_CONTEXT_CHARS = 30;
// 截断口径（Q3-03 显式标注，不强行统一）：search 按 Unicode 码点（Array.from）裁剪，
// 保证不劈开代理对；recall 按 UTF-16 .length 做注入预算（与字节上限同量级即可）；
// tidy 按句读/条目边界搬运，保语义完整。三者服务对象不同，统一反而会引入误裁。
const SCOPES = ['all', 'decisions', 'open-loops', 'logs', 'batches', 'archive'];
const points = text => Array.from(text);
const size = text => points(text).length;
function clipped(text, limit, marker = '…[元信息省略]') {
  return size(text) <= limit ? text : points(text).slice(0, Math.max(0, limit - size(marker))).join('') + marker;
}
function targetMeta(t) {
  const name = path.basename(t.p);
  const dir = path.basename(path.dirname(t.p));
  if (dir === 'batches') return { ...t, category: 'batches', archive: false };
  const logs = ['log', LOG_ARCHIVE_DIR].includes(dir);
  const archive = logs ? dir === LOG_ARCHIVE_DIR || /^\d{4}-\d{2}\.md$/.test(name)
    : name === ARCHIVE_FILE || name === DECISIONS_ARCHIVE_FILE;
  const category = logs ? 'logs' : name === 'decisions.md' || name === DECISIONS_ARCHIVE_FILE ? 'decisions'
    : name === 'open-loops.md' || name === ARCHIVE_FILE ? 'open-loops' : 'other';
  return { ...t, category, archive };
}

// 先按命中优先选择行，再恢复原顺序；缺行与行内裁剪均显式标记。
function snippet(unit, needles) {
  const scored = unit.lines.map((line, i) => ({ ...line, i,
    score: needles.filter(k => line.text.toLowerCase().includes(k)).length }));
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const chosen = [];
  const render = rows => {
    const sorted = [...rows].sort((a, b) => a.no - b.no);
    let previous = unit.start - 1, text = '';
    for (const line of sorted) {
      if (line.no > previous + 1) text += '    …[省略原文行]\n';
      text += `    ${line.no}: ${line.display}\n`; previous = line.no;
    }
    if (previous < unit.end) text += '    …[省略原文行]\n';
    return text;
  };
  for (const line of scored) {
    const remaining = SEARCH_SNIPPET_LIMIT - size(render(chosen)) - SNIPPET_ELLIPSIS_RESERVE;
    if (remaining < SNIPPET_MIN_REMAIN) continue;
    let display = line.text;
    if (size(display) > remaining) {
      const chars = points(display);
      const lower = display.toLowerCase();
      const offsets = needles.map(k => lower.indexOf(k)).filter(n => n >= 0);
      const first = offsets.length ? Math.min(...offsets) : 0;
      let at = 0, lowerOffset = 0;
      while (at < chars.length && lowerOffset < first) {
        const width = chars[at].toLowerCase().length;
        if (lowerOffset + width > first) break;
        lowerOffset += width; at++;
      }
      const start = Math.max(0, at - SNIPPET_CONTEXT_CHARS);
      display = (start ? '…[行内省略]' : '') + chars.slice(start, start + Math.max(1, remaining - SNIPPET_MIN_REMAIN)).join('') + '…[行内省略]';
    }
    const candidate = [...chosen, { ...line, display }];
    if (size(render(candidate)) <= SEARCH_SNIPPET_LIMIT) chosen.push({ ...line, display });
  }
  return render(chosen);
}

// 一层记忆目录的检索目标（本项目/关联层/登记册项目共用）：prefix 决定输出标签——
// 本项目沿用相对仓库根的旧形制（.keep-memory/open-loops.md），外层带来源前缀防混淆
export function layerTargets(memDir, prefix) {
  const t = [];
  for (const f of PROJECT_FILES) t.push({ label: `${prefix}${f}`, p: path.join(memDir, f) });
  t.push({ label: `${prefix}${ARCHIVE_FILE}`, p: path.join(memDir, ARCHIVE_FILE) });
  // 决策归档与接力棒归档同属「只搬不删」：不进开场加载，但必须能被检索，否则轮转即失联
  t.push({ label: `${prefix}${DECISIONS_ARCHIVE_FILE}`, p: path.join(memDir, DECISIONS_ARCHIVE_FILE) });
  const pushDir = (d, tag) => {
    let files = [];
    try { files = fs.readdirSync(d).sort(); } catch { return; }
    for (const f of files) if (f.endsWith('.md')) t.push({ label: `${prefix}${tag}/${f}`, p: path.join(d, f) });
  };
  pushDir(path.join(memDir, 'log'), 'log');
  pushDir(path.join(memDir, 'log', LOG_ARCHIVE_DIR), 'log/archive');
  pushDir(path.join(memDir, 'batches'), 'batches');
  return t;
}

// INDEX.md「关联层:」声明（包-书两层场景）：值 = 相对项目根的记忆目录路径，空白分隔可多个。
// 目录须像记忆层（有 open-loops.md 或 INDEX.md）才收，坏路径静默跳过——声明是辅助，不阻塞主检索
export function relatedLayers(proj) {
  const md = readText(path.join(proj.memDir, 'INDEX.md'));
  if (!md) return [];
  const out = [];
  for (const l of md.split(/\r?\n/)) {
    const m = l.match(/^\s*(?:[-*]\s*)?关联层[：:]\s*(.+)$/);
    if (!m) continue;
    for (const raw of m[1].split(/\s+/)) {
      if (!raw) continue;
      const dir = path.resolve(proj.root, raw);
      if (samePath(dir, proj.memDir)) continue;
      if ((exists(path.join(dir, 'open-loops.md')) || exists(path.join(dir, 'INDEX.md')))
        && !out.some(x => samePath(x, dir))) out.push(dir);
    }
  }
  return out;
}

// projects.md 登记表标记块内的数据行（--all 跨项目检索用）：块外人手写行不参与（与登记/退册同一契约）
export function registryRows() {
  const md = readText(path.join(GLOBAL_HOME, 'projects.md'));
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const block = markerBlock(lines, 'keep-one-memory:projects:start', 'keep-one-memory:projects:end');
  if (!block) return [];
  const out = [];
  for (let i = block.start + 1; i < block.end; i++) {
    if (!/^\s*\|/.test(lines[i]) || /^\|[\s:|-]+\|\s*$/.test(lines[i])) continue;
    const cells = lines[i].split('|');
    const root = (cells[2] || '').trim();
    if (!root) continue;
    out.push({ name: (cells[1] || '').trim(), root, mem: (cells[4] || '').trim() || '.keep-memory' });
  }
  return out;
}

// ---------- glossary 查询扩展（确定性，P0.5）----------
// 动机（漏检账本）：检索只做字面子串，「换了说法/加了限定词」的查询会整词漏检。
// 扩展只在词面零命中时做一次：备选词必须能在项目 glossary 表里指认，
// 不做分词、模糊匹配或同义词联想——可解释性优先于召回率。

// 词条来源：项目层 glossary.md 的数据表格行；模板占位行（<…>）与围栏内行不算，去重后上限 200。
export function glossaryTerms(proj) {
  if (!proj) return [];
  const md = readText(path.join(proj.memDir, 'glossary.md'));
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  const out = [];
  const seen = new Set();
  for (let i = 0; i < lines.length && out.length < 200; i++) {
    if (fence[i]) continue;
    const line = lines[i].trim();
    if (!line.startsWith('|') || /^\|[\s:|-]+\|\s*$/.test(line)) continue;
    const term = (line.split('|')[1] || '').trim();
    if (!term || term === '术语' || isPlaceholderLine(term)) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

// 备选词生成：查询词与词条双向包含（kw ⊂ 词条 或 词条 ⊂ kw，大小写不敏感）即互为备选。
// 每词最多 EXPAND_ALTS_PER_KW 个，不递归扩展；一个备选都没生成时返回 null（不触发扩展）。
export const EXPAND_ALTS_PER_KW = 4;
export function expandKeywords(kws, terms) {
  if (!terms.length) return null;
  let changed = false;
  const note = [];
  const alts = kws.map(kw => {
    const lower = kw.toLowerCase();
    const extra = terms.filter(t => {
      const lt = t.toLowerCase();
      return lt !== lower && (lt.includes(lower) || lower.includes(lt));
    }).slice(0, EXPAND_ALTS_PER_KW).map(t => t.toLowerCase());
    if (extra.length) { changed = true; note.push(`${kw} → ${extra.join('、')}`); return [lower, ...extra]; }
    return [lower];
  });
  return changed ? { alts, note } : null;
}

export function cmdSearch(args) {
  const kws = args.positional.map(w => w.trim()).filter(Boolean);
  if (!kws.length) fail('用法：kom search <关键词> [更多关键词…] [--all] [--scope all|decisions|open-loops|logs|batches|archive]（标题链＋条目内 AND；不区分大小写）');
  const contentScope = args.options?.scope ?? 'all';
  if (!SCOPES.includes(contentScope)) fail(`--scope 必须是 ${SCOPES.join('|')}（收到：${contentScope}）`);
  const all = !!args.flags.all;
  const proj = findProject(CWD);
  const related = proj ? relatedLayers(proj) : [];
  const targets = [];
  for (const f of GLOBAL_FILES) targets.push({ label: `全局/${f}`, p: path.join(GLOBAL_HOME, f) });
  if (proj) {
    const relPrefix = `${path.relative(proj.root, proj.memDir).split(path.sep).join('/') || '.'}/`;
    targets.push(...layerTargets(proj.memDir, relPrefix));
  }
  for (const d of related) targets.push(...layerTargets(d, `关联层[${path.basename(path.dirname(d))}]/`));
  if (all) {
    for (const row of registryRows()) {
      const dir = path.join(row.root, row.mem);
      if (proj && samePath(dir, proj.memDir)) continue;
      targets.push(...layerTargets(dir, `${row.name}/${row.mem}/`));
    }
  }
  const scope = `全局层${proj ? ' + 项目层（含日志/归档/批次卡）' : '（未找到项目层）'}${related.length ? ` + 关联层 ${related.length} 个` : ''}${all ? ' + 登记册全部项目层' : ''}`;
  const unique = [];
  for (const target of targets) {
    if (!unique.some(t => samePath(t.p, target.p))) unique.push(targetMeta(target));
  }
  const hits = [];
  let skippedUnreadable = 0;
  // 扩展重查用到的备选词（首轮命中或未生成备选时为 null，输出不标注）
  let usedAlts = null;
  // 首轮用原始关键词；词面零命中时用 glossary 备选词扩展重查一次（R1）。
  // 扩展是「备选词之间 OR、关键词之间仍 AND」：原始词永远在场，扩展词只负责捞回换了说法的条目。
  const expanded = expandKeywords(kws, glossaryTerms(proj));
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt === 1) {
      if (!expanded) break; // 没生成任何备选：维持首轮结果，不产噪
      usedAlts = expanded.alts;
    }
    // 每个查询词一组备选：组内任一命中即算（OR），组间全部满足才命中（AND）
    const groups = attempt === 0 ? kws.map(k => [k.toLowerCase()]) : usedAlts;
    const flat = groups.flat();
    for (let order = 0; order < unique.length; order++) {
      const t = unique[order];
      if (contentScope !== 'all' && !(contentScope === 'archive' ? t.archive : t.category === contentScope)) continue;
      const md = readText(t.p);
      if (md == null) {
        // 目标来自目录枚举，读不到只可能是权限/占用（Q1-02）：静默跳过会让「无命中」说谎
        if (exists(t.p)) skippedUnreadable++;
        continue;
      }
      const matching = searchUnits(md, { adr: t.category === 'decisions' }).filter(unit => {
        const hay = [...unit.headings.map(h => h.title), unit.text].join('\n').toLowerCase();
        return groups.every(group => group.some(k => hay.includes(k)));
      });
      // 一个标题已有命中的后代正文时，不再单独重复展示该标题。
      const covered = new Set(matching.filter(u => u.type !== 'heading').flatMap(u => u.headings.map(h => h.id)));
      for (const unit of matching) {
        if (unit.type === 'heading' && covered.has(unit.start)) continue;
        const heading = unit.headings.map(h => h.title).join(' > ');
        const title = heading.toLowerCase();
        const hay = [...unit.headings.map(h => h.title), unit.text].join('\n').toLowerCase();
        const deprecated = /\[已废弃[^\]\r\n]*\]/.test(heading) || unit.deprecated;
        hits.push({ t, unit, heading, order, deprecated,
          titleHits: groups.filter(group => group.some(k => title.includes(k))).length,
          phrase: hay.includes(flat.join(' ')) ? 1 : 0 });
      }
    }
    if (attempt === 0 && hits.length) break;
  }
  hits.sort((a, b) => Number(a.deprecated) - Number(b.deprecated) || b.titleHits - a.titleHits ||
    b.phrase - a.phrase || Number(a.t.archive) - Number(b.t.archive) || a.order - b.order || a.unit.start - b.unit.start);

  let output = `# kom search「${clipped(kws.join(' '), 400)}」· 标题链＋条目 AND · scope=${contentScope} · 范围：${scope}\n`;
  output += `# 全局层：${clipped(GLOBAL_HOME, 500)}${proj ? ` · 项目层：${clipped(proj.memDir, 500)}` : ''}\n`;
  if (usedAlts) output += `! glossary 扩展：${clipped(expanded.note.join('；'), 400)}（备选词 OR、原关键词 AND；词条来源 项目层 glossary.md）\n`;
  const perFile = new Map();
  let shown = 0, limitOmitted = 0, budgetOmitted = 0;
  // 结尾预留独立预算；所有输出一次提交，包含 console.log 的末尾换行。
  const bodyLimit = SEARCH_STDOUT_LIMIT - 400;
  for (let rank = 0; rank < hits.length; rank++) {
    const hit = hits[rank];
    if (shown >= SEARCH_MAX_SHOWN || (perFile.get(hit.t.p) || 0) >= SEARCH_PER_FILE_SHOWN) {
      limitOmitted++; continue;
    }
    const state = `${hit.deprecated ? '已废弃' : '当前/未标记废弃'}${hit.t.archive ? ' · 归档' : ''}`;
    const block = `\n${rank + 1}. ${clipped(hit.t.label, 220)} · 行 ${hit.unit.start}-${hit.unit.end} · 状态：${state}\n`
      + `   路径：${clipped(hit.t.p, 400)}\n   标题：${clipped(hit.heading || '（无标题）', 320)}\n`
      + snippet(hit.unit, (usedAlts ?? kws.map(k => [k.toLowerCase()])).flat());
    if (size(output) + size(block) > bodyLimit) { budgetOmitted++; continue; }
    output += block; shown++; perFile.set(hit.t.p, (perFile.get(hit.t.p) || 0) + 1);
  }
  const filesHit = new Set(hits.map(h => h.t.p)).size;
  if (skippedUnreadable) {
    output += `\n! 读取失败：跳过 ${skippedUnreadable} 个文件（权限不足或被占用），结果可能不完整\n`;
  }
  if (!hits.length) {
    output += skippedUnreadable
      ? `未找到命中，但有 ${skippedUnreadable} 个文件读不到——不能据此判定「记忆里没有」\n`
      : `无命中：${clipped(kws.join('、'), 400)}（检索只覆盖共享记忆层，local/ 个人层与仓库代码不在范围内）\n`;
    if (!skippedUnreadable && expanded) {
      output += `已尝试 glossary 扩展（${clipped(expanded.note.join('；'), 400)}）仍无命中；词条不匹配可先补进 glossary.md\n`;
    }
  }
  output += `共 ${hits.length} 处命中 / ${filesHit} 个文件；实际展示 ${shown} 条；上限省略 ${limitOmitted} 条；预算省略 ${budgetOmitted} 条（最多 ${SEARCH_MAX_SHOWN} 条，每文件 ${SEARCH_PER_FILE_SHOWN} 条）`;
  console.log(output);
  // 命中与无命中均属于读，保留版本基线刷新契约。
  if (proj && !readOnlyMode()) noteVer(proj, 'read', 'search');
}
