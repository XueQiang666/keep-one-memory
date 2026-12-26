// pitfalls-read.mjs — 项目层踩坑库只读面：解析 / 范围匹配 / 速查与复核判定
// 只依赖低层只读模块（base / markdown / git）；写命令（pitfalls.mjs）与开场注入（recall.mjs）共用同一份解析，
// 避免「命令写一套、开场读一套」口径分叉。零依赖，Node 18+。
import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, readText, todayStr } from './base.mjs';
import { fenceStates } from './markdown.mjs';
import { gitRun } from './git.mjs';
import { projectStackInfo, registryRows } from './registry-read.mjs';

export const PITFALLS_DIR = 'pitfalls';
export const PITFALL_REPORT_DIR = 'local/pitfall';
export const PITFALL_FIELDS = ['状态', '范围', '首记', '复核', '症状', '根因', '正解', '证据', '来源'];
export const PITFALL_REQUIRED = ['症状', '根因', '正解', '证据'];
export const PITFALL_STATUSES = ['有效', '待复核', '已修复', '已废弃'];
// 状态词表：有效 / 待复核 / 已修复（可带 @版本）/ 已废弃
export const PITFALL_STATUS_RE = /^(?:有效|待复核|已修复(?:@\S+)?|已废弃)$/;
export const isValidStatus = (value) => PITFALL_STATUS_RE.test(String(value ?? '').trim());
export const isActiveStatus = (value) => String(value ?? '').trim() === '有效';
export const isStaleStatus = (value) => String(value ?? '').trim() === '待复核';
export const isFixedStatus = (value) => String(value ?? '').trim().startsWith('已修复');
export const isDeprecatedStatus = (value) => String(value ?? '').trim() === '已废弃';
export const TECH_RE = /^[a-z0-9][a-z0-9-]{0,23}$/;
export const ENTRY_HEADING_RE = /^ {0,3}##\s+(.*)$/;
export const ENTRY_ID_TITLE_RE = /^([A-Z][A-Z0-9]*)-(\d+)\s+(.+)$/;
export const FIELD_LINE_RE = /^ {0,3}-\s+(状态|范围|首记|复核|症状|根因|正解|证据|来源)[：:]\s*(.*)$/;
const PLACEHOLDER_VALUES = new Set(['', '[待补]', '-', '—', '无']);

export function isValidTechSlug(tech) {
  return TECH_RE.test(String(tech ?? ''));
}

export function pitfallsDir(proj) {
  return path.join(proj.memDir, PITFALLS_DIR);
}

export function techFileOf(proj, tech) {
  return path.join(pitfallsDir(proj), `${tech}.md`);
}

export function isPlaceholderValue(v) {
  return PLACEHOLDER_VALUES.has(String(v ?? '').trim());
}

export function normalizeTitle(title) {
  return String(title ?? '').toLowerCase().replace(/[\s`'"“”‘’()（）[\]【】·,，.。:：;；!?！？—\-_/\\]+/g, '');
}

export function listTechFiles(proj) {
  const dir = pitfallsDir(proj);
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!/\.md$/.test(name)) continue;
    const abs = path.join(dir, name);
    let st;
    try { st = fs.statSync(abs); } catch { continue; }
    if (!st.isFile()) continue;
    out.push({ tech: name.replace(/\.md$/, ''), name, abs, rel: `${PITFALLS_DIR}/${name}` });
  }
  return out.sort((a, b) => (a.tech < b.tech ? -1 : a.tech > b.tech ? 1 : 0));
}

export function headerMeta(md) {
  const text = String(md || '');
  const pick = (label) => {
    const m = text.match(new RegExp(`^>\\s*${label}[：:]\\s*(.*)$`, 'm'));
    return m ? m[1].trim() : '';
  };
  return {
    tech: pick('技术'),
    ver: pick('版本'),
    scope: pick('范围'),
    updated: pick('最后更新'),
  };
}

function appendContinuation(entry, line) {
  const cont = line.replace(/^\s+/, '');
  const prev = entry.fields[entry.lastField];
  entry.fields[entry.lastField] = prev ? `${prev}\n${cont}` : cont;
}

// 解析条目：跳过围栏内的伪标题；字段行后的缩进续行归并到上一字段。
// 返回条目数组，每项含 { id, prefix, num, title, validHeading, fields, fieldLines, line, block }。
export function parsePitfallEntries(md) {
  const lines = String(md || '').split(/\r?\n/);
  const fenced = fenceStates(lines);
  const entries = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fenced[i]) {
      if (cur) {
        cur.block.push(line);
        if (cur.lastField) appendContinuation(cur, line);
      }
      continue;
    }
    const head = line.match(ENTRY_HEADING_RE);
    if (head) {
      const raw = head[1].trim().replace(/[ \t]+#+$/, '');
      const m = raw.match(ENTRY_ID_TITLE_RE);
      cur = {
        id: m ? `${m[1]}-${m[2]}` : null,
        prefix: m ? m[1] : null,
        num: m ? Number(m[2]) : null,
        title: m ? m[3].trim() : raw,
        validHeading: !!m,
        fields: {},
        fieldLines: {},
        line: i + 1,
        block: [line],
        lastField: null,
      };
      entries.push(cur);
      continue;
    }
    if (!cur) continue;
    cur.block.push(line);
    const f = line.match(FIELD_LINE_RE);
    if (f) {
      cur.fields[f[1]] = f[2].trim();
      cur.fieldLines[f[1]] = i + 1;
      cur.lastField = f[1];
      continue;
    }
    if (cur.lastField && /^\s{2,}\S/.test(line)) {
      appendContinuation(cur, line);
      continue;
    }
    if (line.trim()) cur.lastField = null;
  }
  for (const e of entries) {
    while (e.block.length && !e.block[e.block.length - 1].trim()) e.block.pop();
    delete e.lastField;
  }
  return entries;
}

export function createdDateOf(entry) {
  const v = entry.fields['首记'] || '';
  const m = v.match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : '';
}

// `复核` 可能写在独立字段行，也可能与首记同行（`- 首记：DATE · 复核：DATE`）
export function reviewedDateOf(entry) {
  if (entry.fields['复核'] !== undefined) {
    const m = String(entry.fields['复核']).match(/\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : '';
  }
  const inline = String(entry.fields['首记'] || '').match(/复核\s*[：:]\s*(\d{4}-\d{2}-\d{2})/);
  return inline ? inline[1] : '';
}

export function statusOf(entry) {
  return String(entry.fields['状态'] ?? '').trim();
}

export function missingRequiredOf(entry) {
  return PITFALL_REQUIRED.filter(f => isPlaceholderValue(entry.fields[f]));
}

export function isCompleteEntry(entry) {
  return entry.validHeading && missingRequiredOf(entry).length === 0;
}

// 读整库：每条 entry 附带所属文件信息，便于速查 / 复核 / 检索共同消费
export function readPitfallLibrary(proj) {
  if (!proj) return [];
  return listTechFiles(proj).map(f => {
    const md = readText(f.abs) || '';
    return { ...f, md, meta: headerMeta(md), entries: parsePitfallEntries(md) };
  });
}

// ---------- 范围匹配（确定性，不做语义打分） ----------

export function normalizeTargetPath(raw, root = '') {
  let s = String(raw ?? '').trim().replace(/\\/g, '/');
  if (!s) return '';
  if (/^[A-Za-z]:\//.test(s) || s.startsWith('/')) {
    if (root) {
      const rel = path.relative(root, path.resolve(s)).split(path.sep).join('/');
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) s = rel;
      else s = s.replace(/^\/+/, '');
    } else {
      s = s.replace(/^\/+/, '');
    }
  }
  return s.replace(/^\.\//, '').replace(/\/+$/, '');
}

// 范围字段拆成路径前缀 / 模块名 token；`-` / 空 / 占位表示项目级（`-` 通配）
export function scopeTokensOf(entry, meta = {}) {
  const field = String(entry.fields['范围'] ?? '').trim();
  const effective = isPlaceholderValue(field) ? String(meta.scope ?? '').trim() : field;
  if (isPlaceholderValue(effective)) return ['-'];
  const parts = String(effective)
    .split(/\s+(?:与|和|或)\s+|[,，、;；·|]|\s+|(?:与|和|或)/)
    .map(x => x.replace(/^`+|`+$/g, '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').trim())
    .filter(Boolean);
  if (!parts.length || parts.some(p => p === '-' || p === '*')) return ['-'];
  return parts;
}

export function scopeMatchesPath(token, target) {
  if (token === '-' || token === '*') return true;
  if (!target) return false;
  const t = token.toLowerCase().replace(/\/?\*+$/, '').replace(/\/+$/, '');
  const p = target.toLowerCase().replace(/\/+$/, '');
  if (!t) return true;
  if (p === t || p.startsWith(`${t}/`)) return true;
  if (p.split('/').includes(t)) return true;
  return p.includes(`/${t}/`) || p.endsWith(`/${t}`);
}

// 工作区未提交改动；干净时退回最近一次提交触及的路径（排除记忆层自身）
export function recentChangedPaths(proj) {
  if (!proj) return [];
  const root = proj.root;
  const memRel = path.relative(root, proj.memDir).split(path.sep).join('/').replace(/\/+$/, '');
  const skip = (p) => !!memRel && memRel !== '.' && (p === memRel || p.startsWith(`${memRel}/`));
  const set = new Set();
  const add = (raw) => {
    let p = String(raw ?? '').trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
    p = p.split(' -> ').pop().replace(/^\.\//, '').replace(/\/+$/, '').trim();
    if (!p || skip(p)) return;
    set.add(p);
  };
  const st = gitRun(root, ['status', '--porcelain', '-uall'], true);
  if (st) {
    for (const line of st.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const m = line.match(/^.{2}\s+(.+)$/);
      add(m ? m[1] : line.slice(3));
    }
  }
  if (!set.size) {
    const log = gitRun(root, ['log', '-1', '--name-only', '--pretty=format:']);
    if (log) for (const line of log.split(/\r?\n/)) if (line.trim()) add(line);
  }
  return [...set];
}

function matchesScope(entry, meta, targets) {
  if (!targets.length) return false;
  const tokens = scopeTokensOf(entry, meta);
  if (tokens.includes('-')) return true;
  return tokens.some(t => targets.some(target => scopeMatchesPath(t, target)));
}

export function solutionSummary(entry, max = 80) {
  const raw = String(entry.fields['正解'] ?? '').trim();
  if (isPlaceholderValue(raw)) return '[待补]';
  const first = raw.split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
  const chars = Array.from(first);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : first;
}

// 速查：只列「有效」条目；targets 为空（非 git / 无改动且无最近提交）= 无路径目标 → 0 命中，
// 不把空目标当通配列全库（与 recall 的 targets.length 守卫同口径）；无命中仍统计 totalValid
export function briefPitfalls(proj, { tech = '', targets = [] } = {}) {
  const lib = readPitfallLibrary(proj);
  const normTargets = targets.map(t => normalizeTargetPath(t, proj?.root || '')).filter(Boolean);
  let totalValid = 0;
  const matched = [];
  for (const f of lib) {
    if (tech && f.tech !== tech) continue;
    for (const e of f.entries) {
      if (!e.validHeading) continue;
      if (!isActiveStatus(statusOf(e))) continue;
      totalValid++;
      if (!normTargets.length || !matchesScope(e, f.meta, normTargets)) continue;
      matched.push({
        id: e.id, title: e.title, tech: f.tech, rel: f.rel, line: e.line,
        solution: solutionSummary(e),
      });
    }
  }
  return { totalValid, matched, targets: normTargets };
}

// 来源字段：borrow 写入 `<项目> <ID> @<日期>`；import 写的是相对路径（不匹配，返回 null）
export function parseBorrowOrigin(value) {
  const v = String(value ?? '').trim();
  if (!v || isPlaceholderValue(v)) return null;
  const m = v.match(/^(.*\S)\s+([A-Z][A-Z0-9]*-\d+)(?:\s+@(\S+))?$/);
  if (!m) return null;
  return { project: m[1].trim(), id: m[2], date: m[3] || '' };
}

// 登记册按项目名查行（精确优先，忽略大小写回退）；查名文案单点
export function findRegistryRow(rows, name) {
  const want = String(name ?? '').trim();
  const list = Array.isArray(rows) ? rows : [];
  if (!want) return null;
  return list.find(r => r.name === want)
    || list.find(r => r.name.toLowerCase() === want.toLowerCase())
    || null;
}

export function registryNameList(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return list.map(r => r.name).slice(0, 8).join('、') || '无';
}

// 复核判定：超期 / 待复核 / 已修复 / 已废弃 / 四段未补全 / 版本漂移 / 上游已修复（只报告不删条目）
export function reviewPitfalls(proj, { tech = '', ver = '', reviewDays = 30, today = todayStr() } = {}) {
  const lib = readPitfallLibrary(proj);
  const out = { overdue: [], stale: [], fixed: [], deprecated: [], incomplete: [], version: [], upstream: [], total: 0, files: 0 };
  for (const f of lib) {
    if (tech && f.tech !== tech) continue;
    out.files++;
    const fileVer = f.meta.ver || '-';
    const versionMismatch = !!ver && fileVer !== ver;
    for (const e of f.entries) {
      if (!e.validHeading) continue;
      out.total++;
      const st = statusOf(e);
      const base = { id: e.id, title: e.title, tech: f.tech, rel: f.rel, line: e.line, status: st };
      if (isStaleStatus(st)) out.stale.push(base);
      if (isFixedStatus(st)) out.fixed.push(base);
      if (isDeprecatedStatus(st)) out.deprecated.push(base);
      const missing = missingRequiredOf(e);
      if (missing.length) out.incomplete.push({ ...base, missing });
      if (isActiveStatus(st)) {
        const anchor = reviewedDateOf(e) || createdDateOf(e);
        const days = anchor ? daysBetween(anchor, today) : null;
        const overdue = !anchor || (Number.isFinite(days) && days > reviewDays);
        if (overdue) out.overdue.push({ ...base, anchor: anchor || '-', days });
      }
      if (versionMismatch && !isDeprecatedStatus(st)) {
        out.version.push({ ...base, fileVer, wantVer: ver });
      }
    }
  }
  // 上游修复提示（卡 05）：带 `来源：<项目> <ID> @<日期>` 的条目，
  // 若来源项目同 ID 已标「已修复」，列出来催复核（只读对方项目，不抢锁不改文件）
  let rows = null;
  const srcLibs = new Map();
  for (const f of lib) {
    if (tech && f.tech !== tech) continue;
    for (const e of f.entries) {
      if (!e.validHeading) continue;
      const st = statusOf(e);
      if (isFixedStatus(st) || isDeprecatedStatus(st)) continue;
      const origin = parseBorrowOrigin(e.fields['来源']);
      if (!origin) continue;
      if (rows === null) {
        try { rows = registryRows(); } catch { rows = []; }
      }
      const row = findRegistryRow(rows, origin.project);
      if (!row || row.status !== 'active') continue;
      if (!srcLibs.has(row.name)) {
        srcLibs.set(row.name, readPitfallLibrary({ memDir: path.join(row.root, row.mem), root: row.root }));
      }
      let upstreamStatus = '';
      for (const sf of srcLibs.get(row.name)) {
        for (const se of sf.entries) {
          if (se.validHeading && se.id === origin.id) upstreamStatus = statusOf(se);
        }
      }
      if (!isFixedStatus(upstreamStatus)) continue;
      out.upstream.push({
        id: e.id, title: e.title, tech: f.tech, rel: f.rel, line: e.line, status: st,
        upstream: { project: row.name, id: origin.id, status: upstreamStatus },
      });
    }
  }
  return out;
}

// ---------- 跨项目借鉴（卡 05）：按登记册技术栈标签找相似项目、只读列候选 ----------

function normRootPath(p) {
  let r = String(p || '');
  try { r = fs.realpathSync(r); } catch { /* 路径不存在按原值比 */ }
  return r.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function stackTagsOfRow(row) {
  if (Array.isArray(row.stack) && row.stack.length) return row.stack;
  try {
    return projectStackInfo(path.join(row.root, row.mem)).tags || [];
  } catch { return []; }
}

// 枚举可借鉴条目（只读）：
// - 相似项目 = 登记册 active 且与当前项目有共同技术栈标签；显式 from 直接指定来源（不限共同标签）
// - 候选 = 对方 pitfalls/*.md 中技术文件 slug 在共同标签内（显式 from 时不限），
//   排除 已修复 / 已废弃、当前项目已收录同标题或已带同来源（`<项目> <ID>`）
// - 路径缺失 / 未初始化 / 已归档项目只跳过并计数（from 指定却不在登记册时 fromMissing=true）
export function borrowCandidates(proj, { tech = '', from = '' } = {}) {
  const lib = readPitfallLibrary(proj);
  const selfTags = proj ? (projectStackInfo(proj.memDir).tags || []) : [];
  const collectedTitles = new Set();
  const collectedOrigins = new Set();
  for (const f of lib) {
    for (const e of f.entries) {
      if (!e.validHeading) continue;
      collectedTitles.add(normalizeTitle(e.title));
      const o = parseBorrowOrigin(e.fields['来源']);
      if (o) collectedOrigins.add(`${o.project.toLowerCase()} ${o.id}`);
    }
  }
  const techFilter = String(tech ?? '').trim().toLowerCase();
  const fromRaw = String(from ?? '').trim();
  const fromLower = fromRaw.toLowerCase();
  const out = {
    selfTags, tech: techFilter, from: fromRaw, similar: [], candidates: [],
    skipped: 0, skippedMissing: 0, skippedUninitialized: 0, fromMissing: false,
  };
  if (!proj) return out;
  const selfRoot = normRootPath(proj.root);
  let rows = [];
  try { rows = registryRows(); } catch { rows = []; }
  let matchedFrom = false;
  const relevant = [];
  for (const row of rows) {
    if (selfRoot && normRootPath(row.root) === selfRoot) continue;
    if (fromLower && row.name.toLowerCase() !== fromLower) continue;
    if (fromLower) matchedFrom = true;
    if (row.status === 'archived') continue;
    if (row.status === 'missing') { out.skipped++; out.skippedMissing++; continue; }
    if (row.status === 'uninitialized') { out.skipped++; out.skippedUninitialized++; continue; }
    const otherTags = stackTagsOfRow(row);
    const common = selfTags.filter(t => otherTags.includes(t));
    const explicit = !!fromLower;
    if (!explicit && !common.length) continue;
    relevant.push({ row, common, explicit });
  }
  if (fromLower && !matchedFrom) out.fromMissing = true;
  relevant.sort((a, b) => (a.row.name < b.row.name ? -1 : a.row.name > b.row.name ? 1 : 0));
  for (const { row, common, explicit } of relevant) {
    const otherProj = { memDir: path.join(row.root, row.mem), root: row.root };
    const otherLib = readPitfallLibrary(otherProj);
    const mine = [];
    for (const f of otherLib) {
      if (!explicit && !common.includes(f.tech)) continue;
      if (techFilter && f.tech !== techFilter) continue;
      for (const e of f.entries) {
        if (!e.validHeading) continue;
        const st = statusOf(e);
        if (isDeprecatedStatus(st) || isFixedStatus(st)) continue;
        const keyTitle = normalizeTitle(e.title);
        // 只排除当前项目已收录（同标题 / 同来源）；不同相似项目的同名条目各自可见，不做跨项目去重
        if (collectedTitles.has(keyTitle)) continue;
        if (collectedOrigins.has(`${row.name.toLowerCase()} ${e.id}`)) continue;
        mine.push({
          project: row.name, id: e.id, status: st || '-', title: e.title, solution: solutionSummary(e),
        });
      }
    }
    out.similar.push({
      project: row.name, common, count: mine.length,
      validCount: mine.filter(x => isActiveStatus(x.status)).length,
    });
    out.candidates.push(...mine);
  }
  return out;
}

// recall 一行提示：只取可借鉴「有效」条目最多的相似项目；无命中返回 null（零输出）
export function borrowHint(proj) {
  let r;
  try { r = borrowCandidates(proj, {}); } catch { return null; }
  const list = r.similar.filter(x => x.validCount > 0);
  if (!list.length) return null;
  list.sort((a, b) => (b.validCount - a.validCount) || (a.project < b.project ? -1 : a.project > b.project ? 1 : 0));
  return { project: list[0].project, common: list[0].common, count: list[0].validCount };
}

// 报告落盘路径（local/ 个人层：不入 MEMVER、不进 git；只报告不删条目）
export function pitfallReportFile(proj, date = todayStr()) {
  return path.join(proj.memDir, 'local', 'pitfall', `${date}.md`);
}

export function reportRel(date = todayStr()) {
  return `${PITFALL_REPORT_DIR}/${date}.md`;
}

