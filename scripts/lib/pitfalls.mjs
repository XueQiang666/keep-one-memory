import fs from 'node:fs';
import path from 'node:path';

import {
  CWD, eolOf, info, oneline, ok, readForRewrite, readText, todayStr, userError, writeText,
} from './base.mjs';
import { cfgInt } from './config.mjs';
import { screenSecretSegments } from './defense.mjs';
import { fenceStates } from './markdown.mjs';
import { lockForCommand } from './lock.mjs';
import { assertVersionForWrite, freshVerNote, markWriter, noteVer } from './memory.mjs';
import { requireProject, samePath } from './project.mjs';
import { registryRows } from './registry-read.mjs';
import { touchActivity } from './registry.mjs';
import {
  PITFALLS_DIR, PITFALL_STATUSES, TECH_RE,
  techFileOf, normalizeTitle, listTechFiles, headerMeta, parsePitfallEntries,
  reviewedDateOf, statusOf, missingRequiredOf, isCompleteEntry, isValidTechSlug,
  isValidStatus, isActiveStatus,
  recentChangedPaths, briefPitfalls, reviewPitfalls, pitfallReportFile, reportRel,
  parseBorrowOrigin, borrowCandidates, findRegistryRow, registryNameList, readPitfallLibrary,
} from './pitfalls-read.mjs';

export * from './pitfalls-read.mjs';

export function techSlug(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) throw userError('缺少 --tech <技术>（例：--tech gpui、--tech java-vue）');
  if (!isValidTechSlug(s)) {
    throw userError(`--tech 只接受字母 / 数字 / 连字符（≤24 字符，自动转小写；例：gpui、java-vue），收到：${raw}`);
  }
  return s;
}

// 条目 ID 前缀 = 技术 slug 去连字符后大写（java-vue → JAVAVUE）
export function idPrefixOf(tech) {
  return tech.replace(/-/g, '').toUpperCase();
}

function techHeader({ tech, ver = '-', scope = '-', date = todayStr() }) {
  return [
    `# 技术踩坑库 · ${tech}`,
    '',
    '> 只记真实踩过、有证据的坑；每条按「症状 → 根因 → 正解 → 证据」四段写，不写泛泛的注意事项。',
    `> 技术：${tech}`,
    `> 版本：${ver || '-'}`,
    `> 范围：${scope || '-'}`,
    `> 最后更新：${date}`,
    '',
  ].join('\n');
}

// 改写文件头元数据行（`> 版本：x` 等）；缺失时插在最后一个表头引用行之后，不碰条目正文
function setHeaderLine(md, label, value) {
  const eol = eolOf(md);
  const lines = md.split(/\r?\n/);
  const re = new RegExp(`^>\\s*${label}[：:]`);
  const hit = lines.findIndex(l => re.test(l.trim()));
  if (hit !== -1) {
    lines[hit] = `> ${label}：${value}`;
    return lines.join(eol);
  }
  let lastQuote = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^ {0,3}#{1,2}\s/.test(lines[i])) break;
    if (/^>\s*/.test(lines[i])) lastQuote = i;
  }
  lines.splice(lastQuote === -1 ? 1 : lastQuote + 1, 0, `> ${label}：${value}`);
  return lines.join(eol);
}

export function fieldValueLines(label, value) {
  const parts = String(value ?? '').split(/\r?\n/);
  const out = [`- ${label}：${parts[0] ?? ''}`];
  for (const p of parts.slice(1)) out.push(`  ${p}`);
  return out;
}

export function renderPitfallEntry({
  id, title, status = '有效', scope = '-', date = todayStr(), reviewed = '-',
  symptom = '[待补]', cause = '[待补]', fix = '[待补]', evidence = '[待补]', origin = '',
}) {
  const lines = [
    `## ${id} ${title}`,
    '',
    `- 状态：${status}`,
    `- 范围：${scope || '-'}`,
    `- 首记：${date} · 复核：${reviewed || '-'}`,
    ...fieldValueLines('症状', symptom),
    ...fieldValueLines('根因', cause),
    ...fieldValueLines('正解', fix),
    ...fieldValueLines('证据', evidence),
  ];
  if (origin) lines.push(...fieldValueLines('来源', origin));
  return lines.join('\n');
}

function nextNumber(entries) {
  let max = 0;
  for (const e of entries) if (Number.isFinite(e.num)) max = Math.max(max, e.num);
  return max + 1;
}

function clipText(s, max = 80) {
  const chars = Array.from(String(s ?? ''));
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

// 写侧落盘尾部单点（add / import / borrow / recheck 共用）：建目录 → 写文件 → 写者登记 →
// lastver 自续 → 活跃刷新，避免各命令各写一套写后步骤而漂移。
function commitPitfallFile(proj, file, content, cmd) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeText(file, content);
  markWriter(proj, 'pitfall', 'memory');
  noteVer(proj, 'write', cmd);
  touchActivity(proj);
}

// 追加渲染好的条目块（保留原行尾，文末单个 eol）
function appendPitfallBlocks(md, blocks) {
  const eol = eolOf(md);
  let out = md.replace(/\s+$/, '');
  for (const block of blocks) out += `${eol}${eol}${block}`;
  return `${out}${eol}`;
}

// 脱敏 / 拒写统一走 defense.screenSecretSegments；这里把结果摊回 key → 文本的小读取面
function screenFields(segments, args) {
  const screened = screenSecretSegments(segments, { redact: !!args?.flags?.redact });
  const byKey = new Map(screened.segments.map(s => [s.key, s.text]));
  return { info: screened.info, get: (key) => byKey.get(key) };
}

function requireTechOption(args) {
  return techSlug(args?.options?.tech);
}

function requireRegistryRow(rows, name) {
  const row = findRegistryRow(rows, name);
  if (!row) throw userError(`来源项目不在全局登记册：${name}（已登记：${registryNameList(rows)}；全局 projects.md）`);
  return row;
}

// ---------- add ----------

function addPitfall(args) {
  const proj = requireProject();
  const tech = requireTechOption(args);
  const rawTitle = args.positional.slice(1).join(' ');
  if (/\r|\n/.test(rawTitle)) throw userError('标题须单行：把换行改成空格或写进「症状」字段');
  let title = oneline(rawTitle);
  if (!title) throw userError('用法：kom pitfall add "<症状标题>" --tech <slug> [--scope "<范围>"] [--ver "<版本>"]');
  let scope = oneline(args.options.scope ?? '');
  let ver = oneline(args.options.ver ?? '');
  const screened = screenFields([
    { key: '标题', text: title },
    ...(scope ? [{ key: '--scope', text: scope }] : []),
    ...(ver ? [{ key: '--ver', text: ver }] : []),
  ], args);
  title = screened.get('标题');
  if (scope) scope = screened.get('--scope') ?? scope;
  if (ver) ver = screened.get('--ver') ?? ver;

  lockForCommand(proj.memDir, 'pitfall add');
  assertVersionForWrite(proj, args?.options?.['if-ver'], { canForce: args?.canForce });

  const file = techFileOf(proj, tech);
  const rel = `${PITFALLS_DIR}/${tech}.md`;
  const existing = readForRewrite(file);
  const hadHeader = !!(existing && existing.trim());
  const md = hadHeader ? existing : techHeader({ tech, ver: ver || '-', scope: scope || '-', date: todayStr() });
  const entries = parsePitfallEntries(md);
  const norm = normalizeTitle(title);
  const dup = entries.find(e => normalizeTitle(e.title) === norm);
  if (dup) {
    throw userError(`同标题踩坑条目已存在：${rel}#${dup.id ?? dup.title}（${dup.line} 行）——补证据或复核请直接改该条，确需另立请换一个能区分的标题`);
  }
  const prefix = idPrefixOf(tech);
  const id = `${prefix}-${nextNumber(entries)}`;
  const date = todayStr();
  let base = md;
  if (hadHeader) {
    base = setHeaderLine(base, '最后更新', date);
    if (ver) base = setHeaderLine(base, '版本', ver);
    if (scope) base = setHeaderLine(base, '范围', scope);
  }
  const entryText = renderPitfallEntry({ id, title, scope: scope || '-', date });
  commitPitfallFile(proj, file, appendPitfallBlocks(base, [entryText]), 'pitfall');
  if (screened.info) info(screened.info);
  ok(`${hadHeader ? '已追加' : '已创建'}踩坑条目：${rel}#${id}（状态 有效）${freshVerNote(proj)}`);
  info('下一步：按 症状 → 根因 → 正解 → 证据 补全四段（[待补] 占位），再跑 kom pitfall check');
}

// ---------- list ----------

function listPitfalls(args) {
  const proj = requireProject();
  const onlyTech = args.options.tech !== undefined ? techSlug(args.options.tech) : '';
  let files = listTechFiles(proj);
  if (onlyTech) files = files.filter(f => f.tech === onlyTech);
  if (!files.length) {
    if (onlyTech) {
      console.log(`# 踩坑库（.keep-memory/${PITFALLS_DIR}）：未找到技术「${onlyTech}」的踩坑文件（已有：${listTechFiles(proj).map(f => f.tech).join('、') || '无'}）`);
    } else {
      console.log(`# 踩坑库（.keep-memory/${PITFALLS_DIR}）：尚无踩坑记录（kom pitfall add "<症状标题>" --tech <技术> 起步）`);
    }
    return;
  }
  const parsed = files.map(f => {
    const md = readText(f.abs) || '';
    return { ...f, entries: parsePitfallEntries(md) };
  });
  const total = parsed.reduce((n, f) => n + f.entries.length, 0);
  console.log(`# 踩坑库（.keep-memory/${PITFALLS_DIR}）：${parsed.length} 文件 / ${total} 条`);
  for (const f of parsed) {
    console.log(`${f.tech}.md · ${f.entries.length} 条`);
    for (const e of f.entries) {
      const tag = e.validHeading ? (isCompleteEntry(e) ? (statusOf(e) || '有效') : '[待补]') : '[标题无效]';
      console.log(`  ${e.id ?? `L${e.line}`} · ${tag} · ${clipText(e.title, 70)}`);
    }
  }
}

// ---------- show ----------

function showPitfall(args) {
  const proj = requireProject();
  const want = String(args.positional[1] ?? '').trim().toUpperCase();
  if (!want) throw userError('用法：kom pitfall show <ID>（例：kom pitfall show GPUI-1）');
  const ids = [];
  for (const f of listTechFiles(proj)) {
    const entries = parsePitfallEntries(readText(f.abs) || '');
    for (const e of entries) {
      if (!e.validHeading) continue;
      ids.push(e.id);
      if (e.id === want) {
        const status = statusOf(e) || '-';
        const incomplete = isCompleteEntry(e) ? '' : ' · [待补]';
        console.log(`# ${f.rel} · L${e.line} · ${e.id} · ${status}${incomplete}`);
        console.log(e.block.join('\n'));
        return;
      }
    }
  }
  const head = ids.slice(0, 8).join('、');
  throw userError(`踩坑条目不存在：${want}（已有：${head || '无'}${ids.length > 8 ? ' 等' : ''}；用 kom pitfall list 查看）`);
}

// ---------- check ----------

export function checkPitfalls(proj, { tech = '' } = {}) {
  let files = listTechFiles(proj);
  if (tech) files = files.filter(f => f.tech === tech);
  const problems = [];
  const add = (f, line, id, msg) => problems.push({ file: f.rel, line, id, msg });
  let total = 0;
  const seenIds = new Map();
  for (const f of files) {
    if (!TECH_RE.test(f.tech)) add(f, 1, null, `文件名不是合法技术 slug（${f.name}；应为小写字母 / 数字 / 连字符）`);
    const prefix = idPrefixOf(f.tech);
    const entries = parsePitfallEntries(readText(f.abs) || '');
    total += entries.length;
    const titles = new Map();
    for (const e of entries) {
      const where = e.line;
      if (!e.validHeading) {
        add(f, where, null, '标题缺少稳定 ID（应为 ## <TECH>-<N> <标题>）');
        continue;
      }
      if (e.prefix !== prefix) add(f, where, e.id, `ID 前缀 ${e.prefix} 与文件技术 ${f.tech} 不一致（应为 ${prefix}）`);
      if (seenIds.has(e.id)) {
        const prev = seenIds.get(e.id);
        add(f, where, e.id, `ID 重复（已在 ${prev.file}:${prev.line} 出现）`);
      } else {
        seenIds.set(e.id, { file: f.rel, line: where });
      }
      const st = statusOf(e);
      if (!st) add(f, where, e.id, '缺少必填字段：状态');
      else if (!isValidStatus(st)) add(f, where, e.id, `状态「${st}」不在 ${PITFALL_STATUSES.join('|')}`);
      const missing = missingRequiredOf(e);
      if (missing.length) add(f, where, e.id, `四段未补全：${missing.join('、')}`);
      const norm = normalizeTitle(e.title);
      if (titles.has(norm)) add(f, where, e.id, `标题与 ${titles.get(norm)} 重复`);
      else titles.set(norm, e.id);
    }
  }
  return { files: files.length, entries: total, problems };
}

function checkCommand(args) {
  const proj = requireProject();
  const tech = args.options.tech !== undefined ? techSlug(args.options.tech) : '';
  const r = checkPitfalls(proj, { tech });
  console.log(`# 踩坑检查（.keep-memory/${PITFALLS_DIR}）：${r.files} 文件 / ${r.entries} 条 · 问题 ${r.problems.length} 项`);
  if (!r.problems.length) {
    console.log(`✓ 通过：四段齐全、状态与 ID 合法${r.entries === 0 ? '（当前 0 条）' : ''}`);
    return;
  }
  for (const p of r.problems) {
    console.log(`! ${p.file}:${p.line} · ${p.id ?? '—'} · ${p.msg}`);
  }
  console.log(`未通过：${r.problems.length} 项——补全字段 / 修正状态或标题后重跑 kom pitfall check`);
  process.exitCode = 1;
}

// ---------- import ----------

const SOURCE_HEADING_RE = /^ {0,3}##\s+(?:#\s*)?(\d+)\s*[.、:：)）]\s*(.+)$/;

// 解析「## 1. 标题 + **症状/根因/正解/证据**：」格式（cloudisle docs/gpui-pitfalls.md 同形）。
export function parsePitfallSource(text) {
  const lines = String(text || '').split(/\r?\n/);
  const fenced = fenceStates(lines);
  let scope = '';
  for (let i = 0; i < lines.length; i++) {
    if (fenced[i]) continue;
    const m = lines[i].match(/^>\s*适用范围[：:]\s*(.+)$/);
    if (m) { scope = m[1].trim(); break; }
  }
  const collected = [];
  let cur = null;
  let field = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fenced[i]) {
      if (cur && field) cur.values[field].push(line.replace(/^\s+/, ''));
      continue;
    }
    if (/^ {0,3}##(?!#)/.test(line)) {
      const m = line.match(SOURCE_HEADING_RE);
      if (m) {
        cur = {
          num: Number(m[1]),
          title: oneline(m[2].replace(/[ \t]+#+$/, '')),
          values: { 症状: [], 根因: [], 正解: [], 证据: [] },
        };
        collected.push(cur);
      } else {
        cur = null;
      }
      field = null;
      continue;
    }
    if (!cur) continue;
    const fm = line.match(/^\s*(?:\*\*)?(症状|根因|正解|证据)(?:\*\*)?\s*[：:]\s*(.*)$/);
    if (fm) {
      field = fm[1];
      if (fm[2].trim()) cur.values[field].push(fm[2].trim());
      continue;
    }
    if (field) {
      const t = line.trim();
      if (!t || /^---+$/.test(t)) continue;
      cur.values[field].push(t);
    }
  }
  const entries = [];
  for (const c of collected) {
    if (!c.title) continue;
    entries.push({
      num: c.num,
      title: c.title,
      symptom: c.values.症状.join('\n').trim(),
      cause: c.values.根因.join('\n').trim(),
      fix: c.values.正解.join('\n').trim(),
      evidence: c.values.证据.join('\n').trim(),
    });
  }
  return { scope, entries };
}

// 来源字段写源路径：项目内写相对路径；项目外写规范化绝对路径（保留 `来源` 可追溯出处，
// 不只留 basename 丢目录）；分隔符统一 `/`。
function provenanceOf(proj, abs) {
  const rel = path.relative(proj.root, abs).split(path.sep).join('/');
  const inside = !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  return inside ? rel : abs.split(path.sep).join('/');
}

function importPitfalls(args) {
  const proj = requireProject();
  const tech = requireTechOption(args);
  const rawSrc = args.positional[1];
  if (!rawSrc) throw userError('用法：kom pitfall import <文件> --tech <slug> [--ver "<版本>"] [--if-ver <指纹>] [--redact]');
  const abs = path.resolve(CWD, rawSrc);
  const srcText = readText(abs);
  if (!srcText) throw userError(`导入源不存在或不可读：${abs}`);
  const parsed = parsePitfallSource(srcText);
  if (!parsed.entries.length) {
    throw userError(`未从 ${rawSrc} 识别到条目：需要 \`## 1. 标题\` + \`**症状**：\` / \`**根因**：\` / \`**正解**：\` / \`**证据**：\` 格式`);
  }
  let ver = oneline(args.options.ver ?? '');
  const srcRel = provenanceOf(proj, abs);
  const segs = [];
  if (ver) segs.push({ key: '--ver', text: ver });
  if (parsed.scope) segs.push({ key: '适用范围', text: parsed.scope });
  parsed.entries.forEach((src, i) => {
    segs.push({ key: `条目 ${i + 1} 标题`, text: src.title });
    if (src.symptom) segs.push({ key: `条目 ${i + 1} 症状`, text: src.symptom });
    if (src.cause) segs.push({ key: `条目 ${i + 1} 根因`, text: src.cause });
    if (src.fix) segs.push({ key: `条目 ${i + 1} 正解`, text: src.fix });
    if (src.evidence) segs.push({ key: `条目 ${i + 1} 证据`, text: src.evidence });
  });
  const screened = screenFields(segs, args);
  if (ver) ver = screened.get('--ver') ?? ver;
  if (parsed.scope) parsed.scope = screened.get('适用范围') ?? parsed.scope;
  parsed.entries.forEach((src, i) => {
    src.title = screened.get(`条目 ${i + 1} 标题`) ?? src.title;
    if (src.symptom) src.symptom = screened.get(`条目 ${i + 1} 症状`) ?? src.symptom;
    if (src.cause) src.cause = screened.get(`条目 ${i + 1} 根因`) ?? src.cause;
    if (src.fix) src.fix = screened.get(`条目 ${i + 1} 正解`) ?? src.fix;
    if (src.evidence) src.evidence = screened.get(`条目 ${i + 1} 证据`) ?? src.evidence;
  });

  lockForCommand(proj.memDir, 'pitfall import');
  assertVersionForWrite(proj, args?.options?.['if-ver'], { canForce: args?.canForce });

  const file = techFileOf(proj, tech);
  const rel = `${PITFALLS_DIR}/${tech}.md`;
  const existing = readForRewrite(file);
  const hadHeader = !!(existing && existing.trim());
  const md = hadHeader ? existing : techHeader({ tech, ver: ver || '-', scope: parsed.scope || '-', date: todayStr() });
  const entries = parsePitfallEntries(md);
  const prefix = idPrefixOf(tech);
  const usedNums = new Set(entries.map(e => e.num).filter(Number.isFinite));
  const seenTitles = new Set(entries.map(e => normalizeTitle(e.title)));
  let nextN = nextNumber(entries);
  const date = todayStr();
  const added = [];
  let skipped = 0;
  for (const src of parsed.entries) {
    const norm = normalizeTitle(src.title);
    if (seenTitles.has(norm)) { skipped++; continue; }
    let n = (src.num >= nextN && !usedNums.has(src.num)) ? src.num : nextN;
    while (usedNums.has(n)) n++;
    usedNums.add(n);
    nextN = Math.max(nextN, n + 1);
    const id = `${prefix}-${n}`;
    added.push({
      id,
      text: renderPitfallEntry({
        id,
        title: src.title,
        scope: '-',
        date,
        symptom: src.symptom || '[待补]',
        cause: src.cause || '[待补]',
        fix: src.fix || '[待补]',
        evidence: src.evidence || '[待补]',
        origin: srcRel,
      }),
    });
    seenTitles.add(norm);
  }
  if (!added.length) {
    ok(`未导入：${parsed.entries.length} 条全部已收录（跳过重复 ${skipped} 条）→ ${rel}`);
    return;
  }
  let out = md;
  if (hadHeader) {
    out = setHeaderLine(out, '最后更新', date);
    if (ver) out = setHeaderLine(out, '版本', ver);
    if (parsed.scope && headerMeta(out).scope === '-') out = setHeaderLine(out, '范围', parsed.scope);
  }
  commitPitfallFile(proj, file, appendPitfallBlocks(out, added.map(a => a.text)), 'pitfall');
  const range = added.length === 1 ? added[0].id : `${added[0].id}…${added[added.length - 1].id}`;
  if (screened.info) info(screened.info);
  ok(`已导入 ${added.length} 条${skipped ? `（跳过重复 ${skipped} 条）` : ''}：${rel}（${range}）${freshVerNote(proj)}`);
  info('下一步：对 [待补] 字段补齐或跑 kom pitfall check 核对结构');
}

// ---------- brief ----------

function flattenOptionValues(v) {
  if (v === undefined || v === null) return [];
  return (Array.isArray(v) ? v : [v])
    .flatMap(x => String(x ?? '').split(',').map(t => t.trim()).filter(Boolean));
}

function briefCommand(args) {
  const proj = requireProject();
  const tech = args.options.tech !== undefined ? techSlug(args.options.tech) : '';
  const explicit = [...flattenOptionValues(args.options.for), ...args.positional.slice(1).map(x => String(x).trim()).filter(Boolean)];
  const targets = explicit.length ? explicit : recentChangedPaths(proj);
  const { totalValid, matched, targets: normTargets } = briefPitfalls(proj, { tech, targets });
  const scopeNote = tech ? `技术 ${tech}` : '全部技术';
  if (!matched.length) {
    const targetNote = normTargets.length ? `目标 ${clipText(normTargets.join('、'), 120)}` : '未指定路径';
    console.log(`# 踩坑速查（.keep-memory/${PITFALLS_DIR}）：0 条命中 / 有效 ${totalValid} 条（${scopeNote}；${targetNote}）`);
    if (!totalValid) console.log('# 尚无有效踩坑条目：kom pitfall add "<症状标题>" --tech <技术> 起步；已有条目可用 kom pitfall list 查看');
    return;
  }
  const targetNote = normTargets.length ? `目标 ${clipText(normTargets.join('、'), 120)}` : '全部有效条目';
  console.log(`# 踩坑速查（.keep-memory/${PITFALLS_DIR}）：命中 ${matched.length} 条 / 有效 ${totalValid} 条（${targetNote}）`);
  for (const m of matched) console.log(`${m.id} · ${clipText(m.title, 80)} · 正解：${m.solution}`);
  console.log('# 全文：kom pitfall show <ID>；按范围 / 技术再筛：kom pitfall brief --for "<路径>" [--tech <slug>]');
}

// ---------- review / recheck ----------

// 改写条目字段（状态 / 复核日期）：条目内原地改行，不重建其它字段；返回 { text, changed }
function updateEntryFields(md, id, { status = '', reviewDate = '' } = {}) {
  const entries = parsePitfallEntries(md);
  const idx = entries.findIndex(e => e.validHeading && e.id === String(id).toUpperCase());
  if (idx === -1) return { text: md, changed: false };
  const e = entries[idx];
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const start = e.line - 1;
  const end = idx + 1 < entries.length ? entries[idx + 1].line - 1 : lines.length;
  const block = lines.slice(start, end);
  let changed = false;
  if (status) {
    if (e.fieldLines['状态']) {
      const off = e.fieldLines['状态'] - e.line;
      const m = String(block[off] || '').match(/^(\s*-\s*状态[：:]\s*).*$/);
      if (m && block[off] !== `${m[1]}${status}`) { block[off] = `${m[1]}${status}`; changed = true; }
    } else {
      const at = block[1] !== undefined && !block[1].trim() ? 2 : 1;
      block.splice(at, 0, `- 状态：${status}`); changed = true;
    }
  }
  if (reviewDate) {
    if (e.fieldLines['复核']) {
      const off = e.fieldLines['复核'] - e.line;
      const m = String(block[off] || '').match(/^(\s*-\s*复核[：:]\s*).*$/);
      if (m) {
        const rep = `${m[1]}${reviewDate}`;
        if (block[off] !== rep) { block[off] = rep; changed = true; }
      }
    } else if (e.fieldLines['首记']) {
      const off = e.fieldLines['首记'] - e.line;
      const line = String(block[off] || '');
      const rep = /复核\s*[：:]/.test(line)
        ? line.replace(/复核\s*[：:]\s*[^\s·]+/, `复核：${reviewDate}`)
        : `${line.replace(/\s+$/, '')} · 复核：${reviewDate}`;
      if (rep !== line) { block[off] = rep; changed = true; }
    } else {
      block.push(`- 复核：${reviewDate}`); changed = true;
    }
  }
  if (!changed) return { text: md, changed: false };
  lines.splice(start, end - start, ...block);
  return { text: lines.join(eol), changed: true };
}

function renderReviewReport(r, { tech, ver, reviewDays, today, marked }) {
  const lines = [`# 踩坑复核报告 · ${today}`, ''];
  lines.push(`> 范围：${tech ? `技术 ${tech}` : '全部技术'}${ver ? ` · 目标版本 ${ver}` : ''} · 复核阈值 ${reviewDays} 天（pitfall.reviewDays）`);
  lines.push(`> 扫描 ${r.files} 个文件 / ${r.total} 条目；只报告不删除条目（local/ 个人层：不入 git / MEMVER）。`, '');
  const section = (title, arr, fmt) => {
    lines.push(`## ${title}（${arr.length}）`, '');
    if (!arr.length) lines.push('- 无');
    else for (const it of arr) lines.push(`- ${fmt(it)}`);
    lines.push('');
  };
  section('超期未复核', r.overdue, it => `${it.id} · ${it.title}（${it.rel} L${it.line}；首记/复核 ${it.anchor}${it.days != null ? `，${it.days} 天前` : '，无日期'}；超 ${reviewDays} 天）`);
  section('待复核', r.stale, it => `${it.id} · ${it.title}（${it.rel} L${it.line}）`);
  section('已修复', r.fixed, it => `${it.id} · ${it.title}（${it.rel} L${it.line}；状态：${it.status}）`);
  section('已废弃', r.deprecated, it => `${it.id} · ${it.title}（${it.rel} L${it.line}；状态：${it.status}；归档策略：留原文件不自动搬）`);
  section('四段未补全', r.incomplete, it => `${it.id} · ${it.title}（${it.rel} L${it.line}；缺：${it.missing.join('、')}）`);
  if (ver) section(`版本复核（≠ ${ver}）`, r.version, it => `${it.id} · ${it.title}（${it.rel} L${it.line}；文件版本 ${it.fileVer}）`);
  if (r.upstream && r.upstream.length) {
    section('上游已修复', r.upstream, it => `待复核（上游已修复：${it.upstream.project} ${it.upstream.id}）· ${it.id} · ${it.title}（${it.rel} L${it.line}）`);
  }
  if (marked) {
    lines.push(`## 本次标记（${marked.length}）`, '');
    if (!marked.length) lines.push('- 无');
    else for (const id of marked) lines.push(`- ${id} → 待复核`);
    lines.push('');
  }
  return lines.join('\n');
}

function reviewCommand(args) {
  const proj = requireProject();
  const tech = args.options.tech !== undefined ? techSlug(args.options.tech) : '';
  const ver = oneline(args.options.ver ?? '');
  const mark = !!args.flags.mark;
  const today = todayStr();
  const reviewDays = cfgInt(proj, 'pitfall.reviewDays');
  const ifVer = args?.options?.['if-ver'];
  const r = reviewPitfalls(proj, { tech, ver, reviewDays, today });
  let marked = null;
  let writeChecked = false;
  if (mark) {
    marked = [];
    if (r.overdue.length) {
      // 只有 --mark 且确有到期项才会改写共享记忆层（pitfalls/*.md）：锁与写前对账收进写路径。
      // 纯报告只写 local/pitfall/<日期>.md（local 层，不入 MEMVER），不该被 MEMVER 对账误拒（A2）。
      lockForCommand(proj.memDir, 'pitfall review');
      writeChecked = true;
      assertVersionForWrite(proj, ifVer, { canForce: args?.canForce });
      const byRel = new Map();
      for (const it of r.overdue) {
        if (!byRel.has(it.rel)) byRel.set(it.rel, []);
        byRel.get(it.rel).push(it.id);
      }
      let anySharedWrite = false;
      for (const [rel, ids] of byRel) {
        const abs = path.join(proj.memDir, rel);
        const before = readForRewrite(abs);
        if (!before) continue;
        let out = before;
        for (const id of ids) {
          const next = updateEntryFields(out, id, { status: '待复核' });
          if (next.changed) { out = next.text; marked.push(id); }
        }
        if (out !== before) {
          writeText(abs, out);
          anySharedWrite = true;
        }
      }
      if (anySharedWrite) {
        markWriter(proj, 'pitfall', 'memory');
        noteVer(proj, 'write', 'pitfall review');
        touchActivity(proj);
      }
    }
  }
  // 显式给了 --if-ver：即使纯报告也按调用方要求核对版本前提（缺省对账只在写路径生效）
  if (!writeChecked && ifVer !== undefined) {
    assertVersionForWrite(proj, ifVer, { canForce: args?.canForce });
  }
  const reportPath = pitfallReportFile(proj, today);
  const reportText = renderReviewReport(r, { tech, ver, reviewDays, today, marked });
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  writeText(reportPath, reportText);
  if (!marked || !marked.length) noteVer(proj, 'read', 'pitfall review');
  console.log(`# 踩坑复核（.keep-memory/${PITFALLS_DIR}）：${r.files} 文件 / ${r.total} 条 · 阈值 ${reviewDays} 天${tech ? ` · 技术 ${tech}` : ''}${ver ? ` · 目标版本 ${ver}` : ''}`);
  console.log(`超期未复核 ${r.overdue.length} · 待复核 ${r.stale.length} · 已修复 ${r.fixed.length} · 四段未补全 ${r.incomplete.length}${ver ? ` · 版本漂移 ${r.version.length}` : ''} · 已废弃 ${r.deprecated.length}`);
  for (const it of r.overdue.slice(0, 5)) console.log(`! 超期：${it.id} · ${clipText(it.title, 70)}（${it.rel} L${it.line}）`);
  if (r.overdue.length > 5) console.log(`  …其余 ${r.overdue.length - 5} 条超期见报告`);
  if (r.upstream.length) {
    console.log(`! 上游已修复 ${r.upstream.length} 条 → 待复核（用 kom pitfall recheck <本项目ID> --ok|--stale|--fixed 处理）：`);
    for (const it of r.upstream) {
      console.log(`  待复核（上游已修复：${it.upstream.project} ${it.upstream.id}）· ${it.id} · ${clipText(it.title, 70)}（${it.rel} L${it.line}）`);
    }
  }
  if (marked) console.log(marked.length ? `✓ 已标记 ${marked.length} 条为待复核：${marked.join('、')}` : '已到期条目无需标记（0 条）');
  console.log(`报告：${reportRel(today)}（不入 git / MEMVER；只报告不删条目）`);
  console.log('# 复核后用 kom pitfall recheck <ID> --ok|--stale|--fixed [版本] 记复核日期与状态');
}

function recheckCommand(args) {
  const proj = requireProject();
  const want = String(args.positional[1] ?? '').trim().toUpperCase();
  if (!want) throw userError('用法：kom pitfall recheck <ID> [--ok|--stale|--fixed [<版本>]]');
  const modes = [args.flags.ok && 'ok', args.flags.stale && 'stale', args.flags.fixed && 'fixed'].filter(Boolean);
  if (!modes.length) throw userError('缺少复核结果：--ok（有效）/ --stale（待复核）/ --fixed [<版本>]（已修复）');
  if (modes.length > 1) throw userError('--ok / --stale / --fixed 互斥：一次只给一个复核结果');
  const mode = modes[0];
  const extra = args.positional.slice(2).map(x => String(x).trim()).filter(Boolean);
  let status = mode === 'ok' ? '有效' : mode === 'stale' ? '待复核' : '已修复';
  if (mode === 'fixed') {
    if (extra.length > 1) throw userError(`--fixed 只接一个版本号（收到：${extra.join(' ')}）`);
    const rawVer = String(extra[0] ?? args.options.ver ?? '').trim();
    if (rawVer) {
      if (/\s/.test(rawVer) || /\r|\n/.test(rawVer)) throw userError(`--fixed 版本号不能含空白：${rawVer}`);
      status = `已修复@${rawVer}`;
    }
  } else if (extra.length) {
    throw userError(`--${mode} 不接受额外参数（收到：${extra.join(' ')}）`);
  }
  const today = todayStr();
  lockForCommand(proj.memDir, 'pitfall recheck');
  assertVersionForWrite(proj, args?.options?.['if-ver'], { canForce: args?.canForce });
  let found = null;
  for (const f of listTechFiles(proj)) {
    const md = readForRewrite(f.abs);
    if (!md) continue;
    const e = parsePitfallEntries(md).find(x => x.validHeading && x.id === want);
    if (e) { found = { f, md, e }; break; }
  }
  if (!found) {
    const ids = [];
    for (const f of listTechFiles(proj)) {
      for (const e of parsePitfallEntries(readText(f.abs) || '')) if (e.validHeading) ids.push(e.id);
    }
    throw userError(`踩坑条目不存在：${want}（已有：${ids.slice(0, 8).join('、') || '无'}${ids.length > 8 ? ' 等' : ''}；用 kom pitfall list 查看）`);
  }
  const { f, md, e } = found;
  const oldStatus = statusOf(e) || '-';
  const oldReview = reviewedDateOf(e) || '-';
  const updated = updateEntryFields(md, want, { status, reviewDate: today });
  if (!updated.changed) {
    ok(`复核无变化：${f.rel}#${want}（状态 ${status} · 复核 ${today}）`);
    return;
  }
  commitPitfallFile(proj, f.abs, updated.text, 'pitfall recheck');
  ok(`已复核 ${f.rel}#${want}：状态 ${oldStatus} → ${status} · 复核 ${oldReview} → ${today}${freshVerNote(proj)}`);
  info('下一步：kom pitfall check 校验结构；完整复核报告用 kom pitfall review 生成 local/pitfall/<日期>.md');
}

// ---------- borrow（跨项目借鉴，卡 05） ----------

function borrowCommand(args) {
  const proj = requireProject();
  const rest = args.positional.slice(1).map(x => String(x).trim()).filter(Boolean);
  if (rest.length) return borrowCopy(args, proj, rest.join(' '));
  if (args.options.from !== undefined && !String(args.options.from).trim()) throw userError('--from 需要项目名（例：--from cloudisle）');
  const tech = args.options.tech !== undefined ? techSlug(args.options.tech) : '';
  const from = oneline(args.options.from ?? '');
  const r = borrowCandidates(proj, { tech, from });
  if (r.fromMissing) requireRegistryRow(registryRows(), from);
  const selfNotes = r.selfTags.length ? r.selfTags.join(' · ') : '未登记（在 INDEX.md「## 技术栈」写「- 栈标签：…」）';
  console.log(`# 跨项目踩坑借鉴（.keep-memory/${PITFALLS_DIR}）：可借鉴 ${r.candidates.length} 条 · 相似项目 ${r.similar.length} 个 · 跳过 ${r.skipped} 个登记项目（路径缺失 ${r.skippedMissing} / 未初始化 ${r.skippedUninitialized}）`);
  console.log(`> 当前技术栈：${selfNotes}${r.tech ? ` · 技术筛选 ${r.tech}` : ''}${r.from ? ` · 显式来源 ${r.from}` : ''}`);
  if (!r.similar.length) {
    console.log(r.selfTags.length
      ? '# 无相似项目：全局登记册里没有共同技术栈标签的 active 项目（kom doctor 查看各项目技术栈；或 kom pitfall borrow --from <项目> 显式指定）'
      : '# 当前项目未登记技术栈标签：在 INDEX.md「## 技术栈」写「- 栈标签：…」后重试，或 kom pitfall borrow --from <项目> 显式指定');
    return;
  }
  for (const p of r.similar) {
    const tagText = p.common.length ? p.common.join(' · ') : '无（显式 --from）';
    console.log(`相似项目 ${p.project}（共同标签：${tagText}）：${p.count} 条可借鉴`);
  }
  if (!r.candidates.length) {
    console.log('# 0 条可借鉴：对方有效坑库没有未收录 / 未排除的条目（已收录同标题或同来源、已修复、已废弃均已排除）');
    return;
  }
  for (const c of r.candidates) {
    console.log(`${c.project}/${c.id} · ${c.status} · ${clipText(c.title, 80)} · 正解：${c.solution}`);
  }
  console.log('# 借鉴：kom pitfall borrow <项目>/<ID>（拷贝进本项目对应技术文件，新 ID + 来源：<项目> <ID> @<日期>；来源项目只读）');
}

function borrowCopy(args, proj, rawRef) {
  const slash = rawRef.lastIndexOf('/');
  const srcName = slash > 0 ? rawRef.slice(0, slash).trim() : '';
  const srcId = slash > 0 ? rawRef.slice(slash + 1).trim().toUpperCase() : '';
  if (!srcName || !/^[A-Z][A-Z0-9]*-\d+$/.test(srcId)) {
    throw userError(`借鉴目标应形如 <项目>/<ID>（例：cloudisle/GPUI-3），收到：${rawRef}`);
  }
  const rows = registryRows();
  const row = requireRegistryRow(rows, srcName);
  if (samePath(row.root, proj.root)) throw userError(`来源不能是当前项目自身：${row.name}/${srcId}`);
  if (row.status === 'missing') throw userError(`来源项目路径缺失：${row.name}（${row.root}）`);
  if (row.status === 'uninitialized') throw userError(`来源项目记忆层未初始化：${row.name}（${row.root}）`);
  if (row.status === 'archived') throw userError(`来源项目已归档：${row.name}（定位列含 [已归档]）`);
  const srcLib = readPitfallLibrary({ memDir: path.join(row.root, row.mem), root: row.root });
  const ids = [];
  let src = null;
  for (const f of srcLib) {
    for (const e of f.entries) {
      if (!e.validHeading) continue;
      ids.push(e.id);
      if (e.id === srcId && !src) src = { f, e };
    }
  }
  if (!src) {
    throw userError(`来源条目不存在：${row.name}/${srcId}（该项目已有：${ids.slice(0, 8).join('、') || '无'}${ids.length > 8 ? ' 等' : ''}）`);
  }
  const srcStatus = statusOf(src.e) || '-';
  if (!isActiveStatus(srcStatus)) {
    throw userError(`来源条目不适合借鉴：${row.name}/${srcId} 状态为「${srcStatus}」（只借鉴 有效 条目；待复核 / 已修复 / 已废弃 不收）`);
  }
  const tech = src.f.tech;
  if (!isValidTechSlug(tech)) throw userError(`来源技术文件名不是合法 slug：${src.f.name}（应为小写字母 / 数字 / 连字符）`);

  const rawField = (label) => {
    const v = src.e.fields[label];
    return v === undefined ? '[待补]' : String(v);
  };
  const screened = screenFields([
    { key: '标题', text: src.e.title },
    { key: '范围', text: src.e.fields['范围'] ?? '-' },
    { key: '症状', text: rawField('症状') },
    { key: '根因', text: rawField('根因') },
    { key: '正解', text: rawField('正解') },
    { key: '证据', text: rawField('证据') },
  ], args);
  const val = screened.get;
  const title = oneline(val('标题'));
  if (!title) throw userError(`来源条目标题为空：${row.name}/${srcId}（先在来源项目修好该条目）`);
  const scope = oneline(val('范围')) || '-';
  const date = todayStr();

  lockForCommand(proj.memDir, 'pitfall borrow');
  assertVersionForWrite(proj, args?.options?.['if-ver'], { canForce: args?.canForce });

  // 加锁后重读当前项目：同标题 / 同来源（`<项目> <ID>`）都算已收录，不重复拷贝
  const norm = normalizeTitle(title);
  const dups = [];
  for (const f of listTechFiles(proj)) {
    for (const e of parsePitfallEntries(readText(f.abs) || '')) {
      if (!e.validHeading) continue;
      if (normalizeTitle(e.title) === norm) dups.push(`${f.rel}#${e.id}（同标题）`);
      const o = parseBorrowOrigin(e.fields['来源']);
      if (o && o.project.toLowerCase() === row.name.toLowerCase() && o.id === srcId) dups.push(`${f.rel}#${e.id}（同来源）`);
    }
  }
  if (dups.length) {
    throw userError(`已收录/已借鉴：${row.name}/${srcId} 已在本项目 ${[...new Set(dups)].join('、')}，不重复拷贝（确需另立请用 kom pitfall add 换标题）`);
  }
  const file = techFileOf(proj, tech);
  const rel = `${PITFALLS_DIR}/${tech}.md`;
  const existing = readForRewrite(file);
  const had = !!(existing && existing.trim());
  const base = had ? existing : techHeader({ tech, date });
  const id = `${idPrefixOf(tech)}-${nextNumber(parsePitfallEntries(base))}`;
  const updatedHeader = had ? setHeaderLine(base, '最后更新', date) : base;
  const entryText = renderPitfallEntry({
    id, title, scope, date,
    symptom: val('症状'), cause: val('根因'), fix: val('正解'), evidence: val('证据'),
    origin: `${row.name} ${srcId} @${date}`,
  });
  commitPitfallFile(proj, file, appendPitfallBlocks(updatedHeader, [entryText]), 'pitfall borrow');
  if (screened.info) info(screened.info);
  ok(`已借鉴 ${row.name}/${srcId} → ${rel}#${id}（来源：${row.name} ${srcId} @${date} · 状态 有效）${freshVerNote(proj)}`);
  info('下一步：按本项目情况复核 范围 / 正解，再跑 kom pitfall check；来源项目只读，未改对方文件与 MEMVER');
}

// ---------- 命令入口 ----------

const USAGE = '用法：kom pitfall add "<症状标题>" --tech <slug> [--scope "<范围>"] [--ver "<版本>"] [--if-ver <指纹>] [--redact]\n'
  + '      kom pitfall list [--tech <slug>]\n'
  + '      kom pitfall show <ID>\n'
  + '      kom pitfall check [--tech <slug>]\n'
  + '      kom pitfall import <文件> --tech <slug> [--ver "<版本>"] [--if-ver <指纹>] [--redact]\n'
  + '      kom pitfall brief [--for "<路径或模块>"]... [--tech <slug>]\n'
  + '      kom pitfall review [--tech <slug>] [--ver "<版本>"] [--mark]\n'
  + '      kom pitfall recheck <ID> [--ok|--stale|--fixed [<版本>]]\n'
  + '      kom pitfall borrow [--tech <slug>] [--from <项目>]\n'
  + '      kom pitfall borrow <项目>/<ID>';

export function cmdPitfall(args = {}) {
  const sub = args.positional[0] || '';
  if (sub === 'add') return addPitfall(args);
  if (sub === 'list') return listPitfalls(args);
  if (sub === 'show') return showPitfall(args);
  if (sub === 'check') return checkCommand(args);
  if (sub === 'import') return importPitfalls(args);
  if (sub === 'brief') return briefCommand(args);
  if (sub === 'review') return reviewCommand(args);
  if (sub === 'recheck') return recheckCommand(args);
  if (sub === 'borrow') return borrowCommand(args);
  throw userError(sub ? `未知 pitfall 子命令：${sub}\n${USAGE}` : USAGE);
}
