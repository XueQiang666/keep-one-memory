// search.mjs — 跨层检索
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, GLOBAL_FILES, GLOBAL_HOME, exists, isPlaceholderLine, readText, sanitizeTerminalText, todayStr, userError } from './base.mjs';
import { readOnlyMode } from './args.mjs';
import { debugSkipped } from './diagnostics.mjs';
import { appendMetric } from './metrics.mjs';
import { recordEngineUse } from './engine.mjs';
import { recordMiss } from './misses.mjs';
import { recordPresented } from './presented.mjs';
import { DEPRECATED_TAG_RE, entryTrust, fenceStates, glossaryTerms, searchUnits, unitFingerprint, unitValidity, validDay } from './markdown.mjs';
import { noteVer } from './memory.mjs';
import { normalize } from './normalize.mjs';
import { tokenize } from './tokenize.mjs';
import { bm25Score, buildIndex } from './bm25.mjs';
import { ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE, LOG_ARCHIVE_DIR, OWNERS_FILE, isNavFile } from './paths.mjs';
import { findProject, memRelPrefix, realPathInside, samePath } from './project.mjs';
import { registryRows, sanitizeProjectsRegistry } from './registry-read.mjs';
import { faultPoint } from './io.mjs';
import { cfg } from './config.mjs';
import { memoryData } from './injection.mjs';
import { INSTRUCTION_TAG_LABEL, instructionFlags } from './defense.mjs';

export { registryRows };

// O-01 导入守卫：入口按需加载时，启动路径不应加载本模块
faultPoint('import:search');

// ---------- 检索（search）—— 跨层找「记忆里写过什么」，替代全目录盲 grep ----------

// 检索范围 = 共享记忆层全部：全局 4 文件 + 项目 5 文件 + 全部日志 + 归档 + 批次卡。
// local/（个人笔记 + harvest 候选区）不搜——非正式层、可能含未脱敏原文，检索是找「入账的知识」。
export const SEARCH_PER_FILE_SHOWN = 5;
export const SEARCH_MAX_SHOWN = 20;
// 低命中扩展门槛（D-14）：首轮命中少于此数时也做一次 glossary 扩展，与「零命中」共用同一条路径
const LOW_HIT_MIN = 3;
// 零命中降级的生效门槛（RQ-2）：组数少于此值不放宽。n=2 时 ceil(n/2)=1 等于 OR，
// 含任一常用词的条目会被整批捞回——冻结负例「离线凭据 灰度闸」正是这种形状（两词都在语料里，
// 但没有一条同时含两词），放宽即假阳性、组 81 当场红。不是保守取舍，是实测结论：
// docs/plan/2026-11-18-recall-quality-design.md §4.7 一。
export const DEGRADE_MIN_GROUPS = 3;

// 观测账本落盘失败默认静默（附赠信号不阻塞检索）；KOM_DEBUG 开启（非空且不为 0）时由 diagnostics 留一行 stderr。
export const SEARCH_SNIPPET_LIMIT = 800;
// stdout 总预算按字节计，与 boot 的 INJECT 载荷（字节）和 config 的 budget.*KB 同一口径。
// 按码点计时中文 12000 码点可达 36KB，名义预算与实际注入差 3 倍（实测 15.8KB 输出仍报「预算省略 0 条」）。
export const SEARCH_STDOUT_LIMIT = 12000;
// BM25 打分的候选上限：超过时只重排原排序前 N 条（卡 O3-02 的性能兜底）
export const BM25_MAX_DOCS = 200;
// 片段渲染的三个预算参数（Q3-02 具名化）：省略标记预留 / 最短可展示剩余 / 命中词前上下文
const SNIPPET_ELLIPSIS_RESERVE = 60;
const SNIPPET_MIN_REMAIN = 24;
const SNIPPET_CONTEXT_CHARS = 30;
// 截断口径（Q3-03 显式标注，不强行统一）：search 按 Unicode 码点（Array.from）裁剪，
// 保证不劈开代理对；recall 按 UTF-16 .length 做注入预算（与字节上限同量级即可）；
// tidy 按句读/条目边界搬运，保语义完整。三者服务对象不同，统一反而会引入误裁。
// 记忆层文件表（RC-06 单一来源）：一个文件 → 一个 category → 一个 scope。
// 过去 layerTargets / SCOPES / targetMeta 三处各写一份，加 owners.md 时只改了一处（还漏了），
// 于是同时出现「有文件搜不到」和「搜到了收不窄」。新增文件只改这张表。
// adr / exp 是切分模式（decisions.md 的 ADR 一条一节、conventions 的经验四段一条一节），
// 跟在表里是为了让「这个文件怎么切」和「它属于哪个 scope」在同一行可读。
const FILE_META = [
  { name: 'INDEX.md', category: 'index', nav: true },
  { name: 'glossary.md', category: 'glossary' },
  { name: 'decisions.md', category: 'decisions', adr: true },
  { name: 'conventions.md', category: 'conventions', exp: true },
  { name: 'open-loops.md', category: 'open-loops' },
  { name: OWNERS_FILE, category: 'owners' },
  // 归档与正本同 category（`--scope decisions` 仍能搜到决策归档），但 archive 标记单独立
  { name: ARCHIVE_FILE, category: 'open-loops', archive: true },
  { name: DECISIONS_ARCHIVE_FILE, category: 'decisions', archive: true },
];
const FILE_META_BY_NAME = new Map(FILE_META.map(m => [m.name, m]));
// scope 的展示顺序是稳定契约（报错文案与文档都按它列），不随表内顺序漂移；
// 表里若新增了未登记的 category，追加到末尾而不是静默丢掉——丢了就又是「收不窄」。
const SCOPE_ORDER = ['decisions', 'conventions', 'glossary', 'index', 'owners', 'open-loops'];
const SCOPES = [
  'all',
  ...SCOPE_ORDER.filter(c => FILE_META.some(m => m.category === c)),
  ...FILE_META.map(m => m.category).filter((c, i, a) => !SCOPE_ORDER.includes(c) && a.indexOf(c) === i),
  'pitfalls', 'logs', 'batches', 'archive',
];
// 规模观测旧落点（local/ 个人层，不入 MEMVER）：0.0.23 起改写 metrics.jsonl，这里只保留回退读
export const SEARCH_STATS_FILE = 'local/reflect/search-stats.json';
const points = text => Array.from(text);
const size = text => points(text).length;
const bytes = text => Buffer.byteLength(text, 'utf8');
function clipped(text, limit, marker = '…[元信息省略]') {
  return size(text) <= limit ? text : points(text).slice(0, Math.max(0, limit - size(marker))).join('') + marker;
}
function targetMeta(t) {
  const name = path.basename(t.p);
  const dir = path.basename(path.dirname(t.p));
  if (dir === 'batches') return { ...t, category: 'batches', archive: false };
  if (dir === 'pitfalls') return { ...t, category: 'pitfalls', archive: false, tier: 0, nav: false, adr: false, expUnit: false, pitfall: true };
  const logs = ['log', LOG_ARCHIVE_DIR].includes(dir);
  const meta = FILE_META_BY_NAME.get(name);
  const category = logs ? 'logs' : meta ? meta.category : 'other';
  const archive = logs
    ? dir === LOG_ARCHIVE_DIR || /^\d{4}-\d{2}\.md$/.test(name)
    : meta ? !!meta.archive : false;
  // 来源层级（排序用）：知识条目 → 日志 → 批次卡 → 归档。层级高于 BM25——
  // 日志里的「miss: 查询 → 文件」会原样命中查询词，纯按分数排会把事件记录顶到知识前面。
  const tier = archive ? 3 : category === 'logs' ? 1 : category === 'batches' ? 2 : 0;
  // 导航档（RC-05）：INDEX.md 与知识条目同属「非归档」，但它是目录不是知识——
  // 排序里单独一档（navRank），标题词也不算相关性证据。判据来自 paths.mjs 的单点定义，
  // 与 recall 的 `mode: 'nav'` 同源；日志/批次/归档不接受导航标记。
  const nav = !logs && !archive && dir !== 'batches' && isNavFile(name);
  // 切分模式跟表走：decisions 的 ADR 整节、conventions 的经验整节（RC-04）
  return { ...t, category, archive, tier, nav, adr: !!(meta && meta.adr), expUnit: !!(meta && meta.exp), pitfall: false };
}

// 先按命中优先选择行，再恢复原顺序；缺行与行内裁剪均显式标记。
function snippet(unit, needles) {
  // 片段排序按「命中 token 数」而非子串出现次数：长行靠重复子串刷分的空间被抹平。
  // 单字 CJK 查询没有 token（tokenize 丢弃单字），退回子串计数，避免挑错行。
  const needleTokens = [...new Set(needles.flatMap(n => tokenize(n)))];
  const scored = unit.lines.map((line, i) => {
    const toks = new Set(tokenize(line.text));
    const score = needleTokens.length
      ? needleTokens.filter(t => toks.has(t)).length
      : needles.filter(k => normalize(line.text).includes(k)).length;
    return { ...line, i, score };
  });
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

// 精确层（O3-03）：2 = 归一化后的完整查询串原样出现在标题或正文；1 = 每个查询词都进了标题；0 = 其他。
// 它回答「像不像用户原话」。排序上放在来源层级之后、BM25 之前——日志里的 miss 记录
// 原样抄了查询串，若让它压过层级，事件记录会重新顶掉知识条目（组 79 的 replay 排位会从 2/3 掉到 4/5）。
function exactTierOf(hit, phrase, kws) {
  const hay = normalize([...hit.unit.headings.map(h => h.title), hit.unit.text].join('\n'));
  if (phrase && hay.includes(phrase)) return 2;
  const title = normalize(hit.heading || '');
  return kws.length && kws.every(k => title.includes(normalize(k))) ? 1 : 0;
}

// 一层记忆目录的检索目标（本项目/关联层/登记册项目共用）：prefix 决定输出标签——
// 本项目沿用相对仓库根的旧形制（.keep-memory/open-loops.md），外层带来源前缀防混淆
export function layerTargets(memDir, prefix) {
  const t = [];
  for (const m of FILE_META) t.push({ label: `${prefix}${m.name}`, p: path.join(memDir, m.name) });
  const pushDir = (d, tag) => {
    let files = [];
    try { files = fs.readdirSync(d).sort(); } catch { return; }
    for (const f of files) if (f.endsWith('.md')) t.push({ label: `${prefix}${tag}/${f}`, p: path.join(d, f) });
  };
  pushDir(path.join(memDir, 'log'), 'log');
  pushDir(path.join(memDir, 'log', LOG_ARCHIVE_DIR), 'log/archive');
  pushDir(path.join(memDir, 'batches'), 'batches');
  pushDir(path.join(memDir, 'pitfalls'), 'pitfalls');
  return t;
}

// INDEX.md「关联层:」声明（包-书两层场景）：值 = 相对项目根的记忆目录路径，空白分隔可多个。
// 目录须像记忆层（有 open-loops.md 或 INDEX.md）才收，坏路径静默跳过——声明是辅助，不阻塞主检索
function relatedLayerDeclarations(proj) {
  const md = readText(path.join(proj.memDir, 'INDEX.md'));
  if (!md) return { valid: [], problems: [] };
  const valid = [];
  const validReal = []; // 与 valid 平行：已收目录的真实路径，去重不再二次 realpathSync（A5）
  const problems = [];
  // memDir 的真实路径：读不到（竞态 / 权限）时跳过「自身重复」判定，不抛未捕获英文错（A5）
  let realMem = null;
  try { realMem = fs.realpathSync(proj.memDir); } catch { /* 读不到按未知处理 */ }
  for (const l of md.split(/\r?\n/)) {
    const m = l.match(/^\s*(?:[-*]\s*)?关联层[：:]\s*(.+)$/);
    if (!m) continue;
    for (const raw of (m[1].match(/"[^"]*"|\S+/g) || []).map(t => t.replace(/^"|"$/g, ''))) {
      if (!raw) continue;
      if (path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw)) {
        problems.push({ raw, reason: '绝对路径' });
        continue;
      }
      const dir = path.resolve(proj.root, raw);
      const rel = path.relative(proj.root, dir);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        problems.push({ raw, reason: '越出项目根' });
        continue;
      }
      let realDir = null;
      try { realDir = fs.realpathSync(dir); }
      catch {
        problems.push({ raw, reason: '目录不存在或不可读' });
        continue;
      }
      if (!realPathInside(proj.root, realDir)) {
        problems.push({ raw, reason: '真实路径越出项目根' });
        continue;
      }
      if (realMem && samePath(realDir, realMem)) continue;
      if ((exists(path.join(realDir, 'open-loops.md')) || exists(path.join(realDir, 'INDEX.md')))
        && !validReal.some(x => samePath(x, realDir))) { valid.push(dir); validReal.push(realDir); }
    }
  }
  return { valid, problems };
}

export function relatedLayerProblems(proj) {
  return relatedLayerDeclarations(proj).problems;
}

export function relatedLayers(proj) {
  return relatedLayerDeclarations(proj).valid;
}

// ---------- glossary 查询扩展（确定性，P0.5）----------
// 动机（漏检账本）：检索只做字面子串，「换了说法/加了限定词」的查询会整词漏检。
// 扩展只在词面零命中时做一次：备选词必须能在项目 glossary 表里指认，
// 不做分词、模糊匹配或同义词联想——可解释性优先于召回率。
// 词条解析 glossaryTerms 单点在 markdown.mjs（与 reflect 补词共用）。

// 备选词生成：查询词与词条双向包含（kw ⊂ 词条 或 词条 ⊂ kw，大小写不敏感）即互为备选。
// 每词最多 EXPAND_ALTS_PER_KW 个，不递归扩展；一个备选都没生成时返回 null（不触发扩展）。
const EXPAND_ALTS_PER_KW = 4;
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

// 时间过滤（D1）：日期来源按目标类型定——日志与批次用文件名日期（月报按月相交），
// 其余文件取命中条目内的第一个 YYYY-MM-DD；推不出日期的条目在带时间过滤时排除并计数。
function targetDateInfo(p) {
  const name = path.basename(p);
  const dir = path.basename(path.dirname(p));
  if (dir === 'log' || dir === LOG_ARCHIVE_DIR) {
    const d = name.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
    if (d) return { kind: 'day', day: d[1] };
    const m = name.match(/^(\d{4}-\d{2})\.md$/);
    if (m) return { kind: 'month', month: m[1] };
  }
  if (dir === 'batches') {
    const d = name.match(/^(\d{4}-\d{2}-\d{2})-/);
    if (d) return { kind: 'day', day: d[1] };
  }
  return null;
}

function unitDateInfo(unit, p) {
  const fixed = targetDateInfo(p);
  if (fixed) return fixed;
  // P1-1：`@起..止` 优先于「条目内首个日期」——否则区间起点会污染 --since/--until
  const v = unitValidity(unit);
  if (v) return { kind: 'range', from: v.from, to: v.to };
  const m = unit.text.match(/\d{4}-\d{2}-\d{2}/);
  return m ? { kind: 'day', day: m[0] } : null;
}

function inTimeRange(info, since, until) {
  if (info.kind === 'day') {
    if (since && info.day < since) return false;
    if (until && info.day > until) return false;
    return true;
  }
  if (info.kind === 'range') {
    // 区间与查询区间相交即纳入（与月报口径一致）；开口侧不制造约束
    if (since && info.to && info.to < since) return false;
    if (until && info.from && info.from > until) return false;
    return true;
  }
  // 月报：区间与该月有交集即纳入（月内条目不再细分，粗粒度可解释）
  const first = `${info.month}-01`;
  const lastDay = new Date(Number(info.month.slice(0, 4)), Number(info.month.slice(5, 7)), 0).getDate();
  const last = `${info.month}-${String(lastDay).padStart(2, '0')}`;
  if (since && last < since) return false;
  if (until && first > until) return false;
  return true;
}

// 备选词序不影响命中的去重：同一表述写两遍不重复计组——`燃料 燃料 谐振腔` 否则会凑出三组、
// 让「至少留一个词不匹配」的不变式失效（一个词被两个同组命中即够阈值）。
function dedupeGroups(groups) {
  const seen = new Set();
  return groups.filter(g => {
    const key = g.join('\u0000');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// 检索核心：目标枚举 + 标题链/条目 AND 匹配 + glossary 扩展重查（可选时间过滤）。
// 抽成纯读函数供 cmdSearch 渲染与 reflect --eval 复用——eval 必须与真实检索同源，
// 另写一套「近似匹配」会让度量结果与用户实际看到的检索脱节。
// globalHome：全局层根目录（默认真实 KOM_HOME）。bench 传沙箱空层，避免真实偏好污染评测。
// degrade：零命中降级开关。用户侧 `kom search` 恒开；度量路径（bench / reflect --eval / --replay）
// 传 false——它们量的是严格 AND 的引擎，放宽属于用户侧兜底，混进度量会让漏检账本
// 把「放宽后捞到」记成「已修复」，也会让跨版本分数不可比（组 108 的 B10 锁着这条）。
// minCovOverride：**仅评测用**（P6 候选膨胀压测）——把主路径入列阈值压到指定组数，
// 模拟方案 A（全局放宽 AND，minCov=ceil(n/2)）的候选集；用户侧命令不暴露此参数，
// 默认 null 时行为与原来逐字节一致。传值时跳过扩展与降级轮（A 的语义就是主路径直接放宽，
// 三轮兜底不存在），保证量到的就是 A 单独的候选面。
// strict：**仅度量用**（P7 严格 AND 通道，经 searchStrict 单点注入）——跳过扩展轮，
// 与 degrade:false 合起来保证度量只量字面严格 AND（glossary 词条漂移不影响分数）。
function collectSearchTargets(proj, all, globalHome = GLOBAL_HOME) {
  const related = proj ? relatedLayers(proj) : [];
  const targets = [];
  for (const f of GLOBAL_FILES) targets.push({ label: `全局/${f}`, p: path.join(globalHome, f) });
  if (proj) {
    const relPrefix = memRelPrefix(proj);
    targets.push(...layerTargets(proj.memDir, relPrefix));
  }
  for (const d of related) targets.push(...layerTargets(d, `关联层[${path.basename(path.dirname(d))}]/`));
  // 登记册里路径不存在的行（测试残留、已删目录）在读之前就摘出来点名（RC-10）：
  // 靠 readText 失败去计数只能得到一个总数，「哪几个项目没了」才是可行动的信息。
  const registrySkipped = [];
  if (all) {
    for (const row of registryRows()) {
      const dir = path.join(row.root, row.mem);
      if (proj && samePath(dir, proj.memDir)) continue;
      if (row.status === 'missing') {
        registrySkipped.push({ name: row.name, root: row.root, temp: row.temp === true });
        continue;
      }
      targets.push(...layerTargets(dir, `${row.name}/${row.mem}/`));
    }
  }
  const unique = [];
  for (const target of targets) {
    if (!unique.some(t => samePath(t.p, target.p))) unique.push(targetMeta(target));
  }
  return { unique, related, registrySkipped };
}

export function searchMemory({ proj, kws, scope = 'all', all = false, since = '', until = '', asOf = '', globalHome = GLOBAL_HOME, degrade = true, minCovOverride = null, strict = false }) {
  const { unique, related, registrySkipped } = collectSearchTargets(proj, all, globalHome);
  const hits = [];
  let skippedUnreadable = 0;
  // 模板占位被过滤掉的条数（只算首轮，扩展/降级轮不重复报同一批）
  let placeholders = 0;
  // 未裁决冲突块（RC-06）：`<<<<<<<` 区间里的 unit 是 fork 的两侧表述，不是记忆；
  // 不静默丢——文件与条数都要报，否则「少了几条」会被当成记忆里本来就没有
  let conflictSkipped = 0;
  const conflictFiles = new Set();
  let undated = 0;
  // as-of 下无有效期条目的计数：它们仍返回（默认语义不变），但必须让人看见「这条没有时间依据」
  let asOfUnmarked = 0;
  // 有效期解析按 unit 缓存：同一 unit 会在过滤与入列各查一次
  const validityCache = new Map();
  const validityOf = u => {
    if (!validityCache.has(u)) validityCache.set(u, unitValidity(u));
    return validityCache.get(u);
  };
  // 模板占位 unit（UG-08）：块内带 `<!-- template -->` 标记，或标题是占位示例且正文没有真实日期。
  // 为什么不只看标题：标题链会被后续条目继承——用户在模板下面接着写一条真决策时，
  // 若只认「标题是占位」就会把真条目一起当模板滤掉（组 177 锁着这条）。
  // 也不看正文措辞：「背景 / 决定 / 原因」是模板词，不是判据。
  const today = todayStr();
  // 规模观测（D-18）：首轮实际读入的解析量，由 cmdSearch 落盘、status 展示
  let parsedFiles = 0, parsedBytes = 0;
  // 扩展重查用到的备选词（首轮命中或未生成备选时为 null，输出不标注）
  let usedAlts = null;
  // 扩展轮的判定事实（RC-05）：是否触发、为什么没触发。文案归 RC-12 统一输出，
  // 这里只保证「触发 / 未触发」不靠读源码才知道——reason 取值：
  // strict（度量通道）| no-alts（无备选词）| enough（命中够且不弱）| low-hits | weak-only
  let expandGate = { triggered: false, reason: 'skipped', hits: 0 };
  // 降级轮的判定事实（RC-12）：与 expandGate 同构，供「门槛」行直说为什么放宽/为什么没放宽。
  // reason 取值：not-reached（度量通道提前 break）| off | hits（已命中）| few-groups | degraded
  let degradeGate = { triggered: false, reason: 'not-reached', groups: 0 };
  // 降级真正生效时的口径（未生效为 null）：总组数与入列阈值，供输出标注与 metrics 记账
  let degradation = null;
  // 首轮用原始关键词；词面零命中时用 glossary 备选词扩展重查一次（R1）。
  // 扩展是「备选词之间 OR、关键词之间仍 AND」：原始词永远在场，扩展词只负责捞回换了说法的条目。
  const expanded = expandKeywords(kws, glossaryTerms(proj));
  // 组的两种形态各归一化、去重一次，三轮按需取用——不在每轮里重造再各归一化一遍
  // 整句短语（exactTier 与「弱命中」判定共用）：先算一次，两处不各拼一遍
  const phrase = normalize(kws.join(' '));
  const kwGroups = dedupeGroups(kws.map(k => [normalize(k)]));
  const altGroups = expanded ? dedupeGroups(expanded.alts.map(g => g.map(normalize))) : null;
  // 轮次顺序（RQ-2）：原词 AND → 扩展词 AND → 覆盖度降级。降级必须是最后一招：
  // 反过来会让弱相关结果先填满命中集，扩展从此不再触发（设计档 §4.2）。
  for (let attempt = 0; attempt < 3; attempt++) {
    let seen = null;
    let groups;
    // 评测专用放宽（P6）：只跑主路径一轮，扩展/降级轮都不存在——量的是 A 单独的候选面
    if (minCovOverride != null && attempt > 0) break;
    if (attempt === 1) {
      // 低命中扩展（D-14 + RC-05）：两扇门，任一成立就扩一次。
      // ① 命中数不足 LOW_HIT_MIN；
      // ② **命中够多但没有一条对上整句**：每条都只是把查询词散在不同位置（exactTier = 0），
      //    没有一条真的对上短语。这是 R-A3 的漏口——命中够了就不再找，可「换了说法的那条」
      //    （只含词条、不含查询词原文）只有扩展轮能捞回。逐词命中不等于答上了问题。
      //    不用 cov 判：主路径的入列条件就是「所有组都命中」，cov 恒为 n/n（R-S4 已实测），
      //    拿它当「弱」的判据永远为假，是死代码。整句短语是唯一能区分「对上整句」与「凑齐词」的信号。
      // 单词查询不在此列：一条词的「整句」就是它自己，判定恒为真，放开等于对所有单词查询放召回。
      // P7 严格通道：度量不吃 glossary 扩展——词条增删不该让跨版本分数漂移
      const weakOnly = kwGroups.length >= 2 && hits.length > 0
        && hits.every(h => exactTierOf(h, phrase, kws) === 0);
      if (strict) { expandGate = { triggered: false, reason: 'strict', hits: hits.length }; continue; }
      if (!expanded) { expandGate = { triggered: false, reason: 'no-alts', hits: hits.length }; continue; }
      if (hits.length >= LOW_HIT_MIN && !weakOnly) {
        expandGate = { triggered: false, reason: 'enough', hits: hits.length };
        continue;
      }
      expandGate = { triggered: true, reason: weakOnly ? 'weak-only' : 'low-hits', hits: hits.length };
      usedAlts = expanded.alts;
      // 低命中扩展是「合并」而不是重扫替换：首轮已命中的条目不重复入列
      seen = new Set(hits.map(h => `${h.t.p}|${h.unit.start}|${h.unit.type}`));
      groups = altGroups;
    } else if (attempt === 2) {
      // 度量路径不吃降级（P7 起统一经 searchStrict 单点：degrade:false + strict + 无 minCov 放宽）
      if (!degrade) { degradeGate = { triggered: false, reason: 'off', groups: kwGroups.length }; break; }
      // 前两轮只要有结果就不降级：主路径与扩展的精确性优先于召回。
      // 这一轮已是最后一轮，跳过即终止——用 break 而不是 continue，免得「跳过本轮」和「没有下一轮」靠位置去猜。
      if (hits.length) { degradeGate = { triggered: false, reason: 'hits', groups: kwGroups.length }; break; }
      // 组复用扩展实际用过的集合（有扩展则含备选词），不另造第四套表述。
      // 分支有组 108 的 B8 锁着：只靠备选词才命中的条目，若这里退回原词就一条也捞不到。
      groups = altGroups ?? kwGroups;
      if (groups.length < DEGRADE_MIN_GROUPS) { degradeGate = { triggered: false, reason: 'few-groups', groups: groups.length }; break; }
      degradation = { total: groups.length, minCov: Math.ceil(groups.length / 2) };
      degradeGate = { triggered: true, reason: 'degraded', groups: groups.length };
    } else {
      groups = kwGroups;
    }
    // 每词一组备选：组内任一命中即算（OR），组数达标才入列。
    // 主路径的 minCov = 组数，等价于原来的 groups.every(...) —— 旧排序与旧断言不受影响。
    // minCovOverride（评测专用）夹在 1..组数：越界值静默夹取，不给「传 0 变全量」留暗门。
    const minCov = minCovOverride != null
      ? Math.min(groups.length, Math.max(1, Math.floor(minCovOverride)))
      : degradation ? degradation.minCov : groups.length;
    for (let order = 0; order < unique.length; order++) {
      const t = unique[order];
      if (scope !== 'all' && !(scope === 'archive' ? t.archive : t.category === scope)) continue;
      const rawMd = readText(t.p);
      if (rawMd == null) {
        // 目标来自目录枚举，读不到只可能是权限/占用（Q1-02）：静默跳过会让「无命中」说谎。
        // 只在首轮计数：同一个文件三轮都读不到，按三次报会把「跳过了几个文件」放大
        if (attempt === 0 && exists(t.p)) skippedUnreadable++;
        continue;
      }
      const md = path.basename(t.p) === 'projects.md' ? sanitizeProjectsRegistry(rawMd) : rawMd;
      if (attempt === 0) { parsedFiles++; parsedBytes += Buffer.byteLength(md, 'utf8'); }
      // 命中判定与覆盖度同源：cov 一次算出、同时决定入列与排序，不给「算了但没记」留缝
      let matching = [];
      for (const unit of searchUnits(md, { adr: t.adr === true || t.category === 'decisions', exp: !!t.expUnit, pitfall: t.category === 'pitfalls' })) {
        if (unit.conflict) {
          if (attempt === 0) {
            conflictSkipped++;
            conflictFiles.add(t.label || path.basename(t.p));
          }
          continue;
        }
        const hay = normalize([...unit.headings.map(h => h.title), unit.text].join('\n'));
        const cov = groups.filter(group => group.some(k => hay.includes(k))).length;
        if (cov >= minCov) matching.push({ unit, cov, ph: isTemplateUnit(unit) });
      }
      // 占位默认不返回，--all 才显示（UG-08）。计数只认首轮：
      // 扩展/降级轮会重新命中同一批占位，累加会把「3 条占位」报成 9 条。
      if (!all) {
        const phCount = matching.filter(m => m.ph).length;
        if (phCount) {
          if (attempt === 0) placeholders += phCount;
          matching = matching.filter(m => !m.ph);
        }
      }
      if (since || until) {
        matching = matching.filter(({ unit }) => {
          const di = unitDateInfo(unit, t.p);
          if (!di) { if (attempt === 0) undated++; return false; }
          return inTimeRange(di, since, until);
        });
      }
      if (asOf) {
        matching = matching.filter(({ unit }) => {
          const v = validityOf(unit);
          if (!v) { if (attempt === 0) asOfUnmarked++; return true; }
          if (v.from && asOf < v.from) return false;
          if (v.to && asOf > v.to) return false;
          return true;
        });
      }
      // 一个标题已有命中的后代正文时，不再单独重复展示该标题。
      const covered = new Set(matching.filter(({ unit }) => unit.type !== 'heading')
        .flatMap(({ unit }) => unit.headings.map(h => h.id)));
      for (const { unit, cov, ph } of matching) {
        if (unit.type === 'heading' && covered.has(unit.start)) continue;
        const heading = unit.headings.map(h => h.title).join(' > ');
        const deprecated = DEPRECATED_TAG_RE.test(heading) || unit.deprecated;
        // 标题覆盖数（几个查询组进了标题）：既有契约「标题词数优先、连续短语次之」的第一档，
        // 组 14 的 Top3 锁着它——exactTier 只能在覆盖数相同的条目之间再分高下。
        const title = normalize(heading);
        // 导航单元的标题词不算相关性证据（RC-05）：INDEX 的标题天然由高频词组成（索引 / 目录 / 记忆），
        // 给它加分等于「越像目录越相关」。非导航 unit 的算法逐字节不变。
        const titleHits = t.nav ? 0 : groups.filter(group => group.some(k => title.includes(k))).length;
        const key = `${t.p}|${unit.start}|${unit.type}`;
        if (seen && seen.has(key)) continue;
        if (seen) seen.add(key);
        // 有效期状态（P1-1）：默认仍返回，只标注 + 同档降权；这里给出排序与渲染要用的三态
        const validity = validityOf(unit);
        const expired = !!(validity && validity.to && validity.to < today);
        const notYet = !!(validity && validity.from && validity.from > today);
        const exp = path.basename(t.p) === 'conventions.md'
          && unit.headings.some(h => /^经验(?:\s*\/|$)/.test(h.title));
        hits.push({ t, unit, heading, order, deprecated, titleHits, cov, validity, expired, notYet, exp, placeholder: ph });
      }
    }
  }
  // 排序键（O3-03 定型）：废弃态 → 来源层级 → 覆盖度 → 标题覆盖数 → 精确层 → BM25 → 文件顺序 → 条目起始行。
  // 「来源层级」是状态/类别而不是相关性：归档与日志不该靠分数压过知识条目——
  // 组 43（归档）与组 79（miss 账本自命中）都锁着这条契约。
  // 覆盖度（RQ-2）只在降级轮有区分度：主路径入列即全组命中，cov 恒为 n/n，故旧排序结果不变。
  // 末两级保证同分时同输入同输出。
  const stateRank = h => Number(h.deprecated || h.expired || h.notYet);
  // 导航档（RC-05）：目录排在知识之后。位置在废弃态之后、来源层级之前——
  // 废弃/过期的状态语义务必压过类别，否则一条过期知识会排到导航前面再被降权，读起来自相矛盾。
  const navRank = h => (h.t.nav ? 1 : 0);
  const legacy = (a, b) => stateRank(a) - stateRank(b) ||
    Number(a.t.archive) - Number(b.t.archive) || b.cov - a.cov ||
    a.order - b.order || a.unit.start - b.unit.start;
  // 性能兜底（卡 O3-02）：候选超过 BM25_MAX_DOCS 时只给「原排序前 N 条」打分，其余保持原排序垫底。
  // 实测 5k 命中全量打分把 P95 从 185ms 拉到 298ms（> ×1.15 预算），故按卡里写好的退化开关执行。
  let ranked = hits;
  let tail = [];
  if (hits.length > BM25_MAX_DOCS) {
    const byLegacy = [...hits].sort(legacy);
    ranked = byLegacy.slice(0, BM25_MAX_DOCS);
    tail = byLegacy.slice(BM25_MAX_DOCS);
  }
  const queryTokens = tokenize([...new Set((usedAlts || kws.map(normalize)).flat())].join(' '));
  const index = buildIndex(ranked.map(h => h.unit));
  for (const h of ranked) { h.exactTier = exactTierOf(h, phrase, kws); h.bm25 = bm25Score(index, h.unit, queryTokens); }
  for (const h of tail) { h.exactTier = 0; h.bm25 = 0; }
  ranked.sort((a, b) => stateRank(a) - stateRank(b) ||
    navRank(a) - navRank(b) ||
    a.t.tier - b.t.tier ||
    // 覆盖度只降级轮有区分度（主路径入列即全组命中，cov 恒为 n/n）：不进主路径比较，
    // 免得后来读代码的人以为主路径也按覆盖度分档（RC-05）
    (degradation ? b.cov - a.cov : 0) ||
    b.titleHits - a.titleHits || b.exactTier - a.exactTier || b.bm25 - a.bm25 ||
    a.order - b.order || a.unit.start - b.unit.start);
  if (tail.length) {
    // F3：不用 `hits.splice(0, n, ...ranked, ...tail)`——spread 实参有上限（约 12 万，
    // 越界抛「Maximum call stack size exceeded」），压测到 150000 档位时整个 search 崩在这里。
    // 原地清空再逐个 push，语义与 splice 等价（同一个数组对象、同样的元素顺序）。
    hits.length = 0;
    for (const h of ranked) hits.push(h);
    for (const h of tail) hits.push(h);
  }
  // bm25Tail：尾部降级真的生效时留在返回值里（候选总数 - 打分数），压测据此算触发率；
  // 未触发恒为 0，既有调用方解构不受影响。
  return { hits, expanded, usedAlts, degradation, skippedUnreadable, undated, asOfUnmarked, placeholders, conflictSkipped, conflictFiles: [...conflictFiles], registrySkipped, expandGate, degradeGate, parsedFiles, parsedBytes, targets: unique, related, bm25Tail: tail.length };
}

// ---------- P7 严格 AND 度量通道（0.0.65）----------
// 度量路径（bench / reflect --eval / --replay / bench --scale / --bloat 的 AND 基线）
// 必须量「字面严格 AND」的引擎：不吃 glossary 扩展、不吃零命中降级、不吃 minCov 放宽。
// 现状只有 degrade:false 一道闸（设计档 §4.7 八），扩展轮仍会跑——glossary 有互含词条时
// 度量结果随词条漂移，跨版本分数不可比；未来若重开 A（主路径放宽），degrade:false 也拦不住。
// 单点在这里：所有度量调用一律走 searchStrict，禁止散写 searchMemory({degrade:false})
//（组 128 源码守卫 + 行为探针锁着）。用户侧 kom search 不受影响（仍走 searchMemory 全兜底）。
// 语义三条：① 主路径 minCov=组数（全组命中才入列）；② 无扩展轮（glossary 不参与）；
// ③ 无降级轮。排序键与用户侧同一套（tier→cov→titleHits→exactTier→bm25→order→start），
// 保证「严格通道量到的排位」与「用户侧主路径命中时的排位」同口径。
export function searchStrict(opts) {
  return searchMemory({ ...opts, degrade: false, minCovOverride: null, strict: true });
}

function isTemplateUnit(u) {
  if ((u.text || '').includes('<!-- template -->')) return true;
  if (!u.headings.some(h => isPlaceholderLine(h.title))) return false;
  return !/\b\d{4}-\d{2}-\d{2}\b/.test(String(u.text || '').replace(/<[^>]*>/g, ''));
}

// ---------- search 渐进披露（--index / --show / --around） ----------
// 估算 token 口径（零依赖确定性公式）：CJK（常用汉字、CJK 标点、日文假名、全角形式）每码点 1 token，
// 其余字符按码点累计后 ceil(非CJK/4)。只用于 --index 行预算收口，不改动检索引擎打分。
function estTokens(text) {
  let cjk = 0, other = 0;
  for (const ch of String(text ?? '')) {
    if (/[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/u.test(ch)) cjk++;
    else other++;
  }
  return cjk + Math.ceil(other / 4);
}

function clipPlain(text, limit) {
  const chars = points(text);
  if (chars.length <= limit) return String(text);
  return chars.slice(0, Math.max(1, limit - 1)).join('') + '…';
}

function hitExpFlag(unit, t) {
  return path.basename(t.p) === 'conventions.md' && unit.headings.some(h => /^经验(?:\s*\/|$)/.test(h.title));
}

function progressiveState(unit, t, heading, today, instructionTagOn) {
  return `${entryTrust(unit, { today, heading }).label}${t.archive ? ' · 归档' : ''}${hitExpFlag(unit, t) ? ' · 经验' : ''}${isTemplateUnit(unit) ? ' · 模板占位' : ''}${instructionTagOn && instructionFlags(`${heading || ''}\n${unit.text}`).length ? INSTRUCTION_TAG_LABEL : ''}`;
}

function idCandidateRows(proj, contentScope, all) {
  const { unique } = collectSearchTargets(proj, all);
  const rows = [];
  for (const t of unique) {
    if (contentScope !== 'all' && !(contentScope === 'archive' ? t.archive : t.category === contentScope)) continue;
    const rawMd = readText(t.p);
    if (rawMd == null) continue;
    const md = path.basename(t.p) === 'projects.md' ? sanitizeProjectsRegistry(rawMd) : rawMd;
    const units = searchUnits(md, { adr: t.adr === true || t.category === 'decisions', exp: !!t.expUnit, pitfall: t.category === 'pitfalls' });
    for (const unit of units) {
      if (unit.conflict) continue;
      const fp = unitFingerprint(unit);
      rows.push({ t, unit, units, fp, id: `${t.label}:${fp}`, heading: unit.headings.map(h => h.title).join(' > ') });
    }
  }
  return rows;
}

function locateById(rows, rawId) {
  const input = String(rawId || '').trim();
  const ci = input.lastIndexOf(':');
  const listIds = list => list.slice(0, 5).map(r => `  ${r.id}（行 ${r.unit.start}-${r.unit.end}）`).join('\n');
  const notFound = () => { throw userError(`未找到该 id（条目可能已修改或删除），请重新运行 kom search 获取最新 id（收到：${input}）`); };
  if (!input || ci === input.length - 1) return notFound();
  if (ci > 0) {
    const label = input.slice(0, ci), fp = input.slice(ci + 1);
    const exact = rows.filter(r => r.t.label === label && r.fp === fp);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) throw userError(`id 歧义：${input} 在同一文件命中 ${exact.length} 处相同正文，请核对行号或先用 kom search 精确定位：\n${listIds(exact)}`);
    // 文件被改名场景：同 fp 在别的 label 唯一命中则允许命中并展示实际 label
    const sameFp = rows.filter(r => r.fp === fp);
    if (sameFp.length === 1) return { ...sameFp[0], renamedFrom: label };
    return notFound();
  }
  const matches = rows.filter(r => r.fp === input);
  if (!matches.length) return notFound();
  if (matches.length > 1) {
    throw userError(`id 歧义：裸指纹 ${input} 命中 ${matches.length} 个不同条目，请改用完整 <label>:<fp>（最多列 5 个）：\n${listIds(matches)}`);
  }
  return matches[0];
}

function indexRowLine(t, unit, heading) {
  const fullId = `${t.label}:${unitFingerprint(unit)}`;
  const prefix = `INDEX id=${fullId} `;
  const di = unitDateInfo(unit, t.p);
  const day = di?.kind === 'day' ? di.day : di?.kind === 'month' ? di.month : di?.kind === 'range' ? (di.from || '-') : '-';
  const titleFull = (heading || unit.text.split('\n')[0] || '（无标题）').replace(/\s+/g, ' ').trim();
  const labelFull = String(t.label);
  const render = (tLen, lLen) => `${prefix}${memoryData(`${day} · ${clipPlain(labelFull, lLen)} · ${clipPlain(titleFull, tLen)}`)}`;
  const shrink = (cur, min, fits) => {
    let n = cur;
    while (n > min && !fits(n)) n = Math.max(min, n - Math.max(1, Math.ceil(n / 4)));
    while (n > min && !fits(n)) n--;
    return n;
  };
  let tLen = Math.min(size(titleFull), 80), lLen = size(labelFull);
  tLen = shrink(tLen, 16, tl => estTokens(render(tl, lLen)) <= 60);
  lLen = shrink(lLen, 4, ll => estTokens(render(tLen, ll)) <= 60);
  tLen = shrink(tLen, 1, tl => estTokens(render(tl, lLen)) <= 60);
  lLen = shrink(lLen, 1, ll => estTokens(render(tLen, ll)) <= 60);
  return render(tLen, lLen);
}

function bodyFrameText(unit) {
  return memoryData(sanitizeTerminalText(unit.text));
}

// --show 单条正文不套 800 码点摘要截断；只有单条大到顶破 SEARCH_STDOUT_LIMIT 时才按 UTF-8 安全码点边界截断并显式报字节数
function renderShowOutput(anchor, today, instructionTagOn) {
  const trust = entryTrust(anchor.unit, { today, heading: anchor.heading });
  const tags = Array.isArray(trust.tags) ? trust.tags : [];
  const renamed = anchor.renamedFrom && anchor.renamedFrom !== anchor.t.label
    ? `   说明：文件标签已变更（原 ${anchor.renamedFrom}，现 ${anchor.t.label}）\n` : '';
  const head = `# kom search --show\n   id：${anchor.id}\n   路径：${anchor.t.p} · 行 ${anchor.unit.start}-${anchor.unit.end}\n`
    + `   标题：${memoryData(sanitizeTerminalText(anchor.heading || '（无标题）'))}\n`
    + (tags.length ? `   标签：${memoryData(sanitizeTerminalText(tags.join(' ')))}\n` : '')
    + renamed
    + `   状态：${progressiveState(anchor.unit, anchor.t, anchor.heading, today, instructionTagOn)}\n`;
  const v = unitValidity(anchor.unit);
  const meta = v ? `   有效期：@${v.from || ''}..${v.to || ''}\n` : '';
  const tail = `\nhit: 引用某条记忆后，在 kom log 正文写 hit: ${anchor.id} 即记一次命中（status 据此区分活记忆/冷记忆）\n`;
  const full = `${head}${meta}   正文：${bodyFrameText(anchor.unit)}${tail}`;
  if (bytes(full) <= SEARCH_STDOUT_LIMIT) return full;
  const fixedBytes = bytes(`${head}${meta}   正文：${tail}`) + bytes(memoryData(''));
  const budget = Math.max(64, SEARCH_STDOUT_LIMIT - fixedBytes - 200);
  const raw = sanitizeTerminalText(anchor.unit.text);
  const chars = points(raw);
  const totalRawBytes = bytes(raw);
  const fit = (n) => bytes(memoryData(chars.slice(0, n).join('')));
  let lo = 0, hi = chars.length;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fit(mid) <= budget) lo = mid; else hi = mid - 1; }
  const kept = chars.slice(0, lo).join('');
  const omittedBytes = totalRawBytes - bytes(kept);
  return `${head}${meta}   正文：${memoryData(kept)}\n! 已按输出预算截断（省略 ${omittedBytes} 字节）${tail}`;
}

function renderAroundOutput(anchor, n, today, instructionTagOn) {
  const list = anchor.units;
  let idx = list.indexOf(anchor.unit);
  if (idx < 0) idx = list.findIndex(u => unitFingerprint(u) === anchor.fp);
  if (idx < 0) throw userError(`未找到锚点所在文件的相邻条目，请重新运行 kom search 获取最新 id`);
  const lo = Math.max(0, idx - n), hi = Math.min(list.length - 1, idx + n);
  let pickedIdx = [];
  for (let i = lo; i <= hi; i++) pickedIdx.push(i);
  const requestedWide = 2 * n + 1 > 10;
  if (pickedIdx.length > 10) {
    const out = [idx];
    for (let d = 1; out.length < 10 && (idx - d >= 0 || idx + d < list.length); d++) {
      if (idx - d >= 0 && out.length < 10) out.push(idx - d);
      if (idx + d < list.length && out.length < 10) out.push(idx + d);
    }
    pickedIdx = out.sort((a, b) => a - b);
  }
  const renamed = anchor.renamedFrom && anchor.renamedFrom !== anchor.t.label
    ? `# 说明：文件标签已变更（原 ${anchor.renamedFrom}，现 ${anchor.t.label}）\n` : '';
  const header = `# kom search --around（窗口前后各 ${n} 条，单轮硬顶 10 条）\n${renamed}`;
  const tailNotes = [];
  if (requestedWide) tailNotes.push(`已按单轮上限 10 条裁剪（请求 --n ${n}，实际展示 ${pickedIdx.length} 条）`);
  const bodyLimit = SEARCH_STDOUT_LIMIT - 400 - bytes(header);
  const renderBlock = (k, i, unit, body, extraNote = '') => {
    const fp = unitFingerprint(unit), isAnchor = i === idx;
    const heading = unit.headings.map(h => h.title).join(' > ');
    const id = `${anchor.t.label}:${fp}`;
    return `\n${k + 1}. ${clipped(anchor.t.label, 180)} · 行 ${unit.start}-${unit.end} · 状态：${progressiveState(unit, anchor.t, heading, today, instructionTagOn)}${isAnchor ? ' · ← 锚点' : ''}\n`
      + `   id：${id}\n`
      + `   正文：${body}${extraNote}\n`;
  };
  const anchorNotePlaceholder = '\n! 已按输出预算截断（省略 0000000000 字节）';
  const anchorPos = pickedIdx.indexOf(idx);
  const anchorReserve = anchorPos >= 0
    ? bytes(renderBlock(anchorPos, idx, list[idx], memoryData(''), anchorNotePlaceholder))
    : 0;
  let out = header, shown = 0, budgetOmitted = 0, anchorShown = false;
  for (let k = 0; k < pickedIdx.length; k++) {
    const i = pickedIdx[k], unit = list[i];
    const isAnchor = i === idx;
    // 锚点前为锚点预留最小块预算：超大邻接块不挤掉锚点（锚点按需截断，其它块直接省略并计数）
    const limit = isAnchor || anchorShown ? bodyLimit : bodyLimit - anchorReserve;
    let block = renderBlock(k, i, unit, bodyFrameText(unit));
    if (bytes(out) + bytes(block) > limit) {
      if (!isAnchor) { budgetOmitted++; continue; }
      const budget = Math.max(64, bodyLimit - bytes(out) - bytes(renderBlock(k, i, unit, memoryData(''), anchorNotePlaceholder)) - 16);
      const raw = sanitizeTerminalText(unit.text);
      const chars = points(raw);
      const totalRawBytes = bytes(raw);
      const fit = (n) => bytes(memoryData(chars.slice(0, n).join(''))) <= budget;
      let lo = 0, hi = chars.length;
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fit(mid)) lo = mid; else hi = mid - 1; }
      const kept = chars.slice(0, lo).join('');
      const omittedBytes = totalRawBytes - bytes(kept);
      block = renderBlock(k, i, unit, memoryData(kept), `\n! 已按输出预算截断（省略 ${omittedBytes} 字节）`);
    }
    out += block; shown++;
    if (isAnchor) anchorShown = true;
  }
  if (budgetOmitted) tailNotes.push(`预算省略 ${budgetOmitted} 条（stdout ${SEARCH_STDOUT_LIMIT} 字节预算上限）`);
  if (tailNotes.length) out += `\n# ${tailNotes.join('；')}\n`;
  out += `# 展开单条：kom search --show <id>（锚点：${anchor.id}）\n`;
  return out;
}

export function cmdSearch(args) {
  const opt = args.options || {};
  const flg = args.flags || {};
  const showId = opt.show !== undefined ? String(opt.show).trim() : '';
  const aroundId = opt.around !== undefined ? String(opt.around).trim() : '';
  const indexMode = !!flg.index;
  const hasN = opt.n !== undefined;
  const directMode = !!(showId || aroundId);
  if (indexMode && directMode) throw userError('--index 与 --show/--around 互斥：索引模式看列表，直取模式按 id 展开单条');
  if (showId && aroundId) throw userError('--show 与 --around 互斥：请只选一种展开方式');
  if (hasN && !aroundId) throw userError('--n 只与 --around <id> 同用（控制前后邻接条数 1..10，默认 2）');
  let nWidth = 2;
  if (hasN) {
    const rawN = String(opt.n).trim();
    if (!/^\d+$/.test(rawN)) throw userError(`--n 需要 1..10 的十进制正整数（收到：${rawN}）`);
    nWidth = Number(rawN);
    if (!Number.isInteger(nWidth) || nWidth < 1 || nWidth > 10) throw userError(`--n 需要 1..10 的十进制正整数（收到：${rawN}）`);
  }
  const kws = args.positional.map(w => w.trim()).filter(Boolean);
  if (!kws.length && !directMode) throw userError('用法：kom search <关键词> [更多关键词…] [--all] [--scope all|decisions|conventions|glossary|index|owners|open-loops|pitfalls|logs|batches|archive] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--as-of YYYY-MM-DD] [--index] [--show <id>] [--around <id> --n 1..10]（标题链＋条目内 AND；≥3 词零命中时自动放宽为部分匹配并标注；不区分大小写）');
  if (directMode && kws.length) throw userError('--show/--around 按 id 直取，不需要关键词');
  const contentScope = opt.scope ?? 'all';
  if (!SCOPES.includes(contentScope)) throw userError(`--scope 必须是 ${SCOPES.join('|')}（收到：${contentScope}）`);
  const since = String(opt.since || '').trim();
  const until = String(opt.until || '').trim();
  const asOf = String(opt['as-of'] || '').trim();
  for (const [k, v] of [['since', since], ['until', until]]) {
    if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !validDay(v))) throw userError(`--${k} 需要真实日历日期 YYYY-MM-DD（收到：${v}）`);
  }
  if (since && until && since > until) throw userError(`--since ${since} 晚于 --until ${until}：区间为空`);
  // as-of 是「回到某一天」：形状合法但日历不存在（如 2026-02-30）会让结果静默变空，必须拒收
  if (asOf && !validDay(asOf)) throw userError(`--as-of 需要 YYYY-MM-DD 格式的有效日期（收到：${asOf}）`);
  if (directMode && (since || until || asOf)) throw userError('--show/--around 按 id 直取，不支持 --since/--until/--as-of（可用 --scope 收窄定位范围）');
  const all = !!flg.all;
  const proj = findProject(CWD);
  if (directMode) {
    const rows = idCandidateRows(proj, contentScope, all);
    const anchor = locateById(rows, showId || aroundId);
    const today = todayStr();
    const instructionTagOn = cfg(proj, 'security.instructionTag');
    const out = showId ? renderShowOutput(anchor, today, instructionTagOn) : renderAroundOutput(anchor, nWidth, today, instructionTagOn);
    console.log(sanitizeTerminalText(out));
    if (proj && !readOnlyMode()) noteVer(proj, 'read', 'search');
    return;
  }
  const { hits, expanded, usedAlts, degradation, skippedUnreadable, undated, asOfUnmarked, placeholders, conflictSkipped, conflictFiles, registrySkipped, expandGate, degradeGate, parsedFiles, parsedBytes, related } =
    searchMemory({ proj, kws, scope: contentScope, all, since, until, asOf });
  // 漏检账本记账资格（P1）：真零命中 + 全类别（scope=all）+ 无读取失败（读不到 ≠ 没有）+ 无时间过滤。
  // scope 收窄的零命中不算——那问的是「这一类里有没有」，条目可能在别的类别（如 conventions），
  // 不是「记忆里有没有」的语义漏检；时间过滤同理。只读模式与无项目层不记，与 metrics / presented 同一守卫；
  // eval / replay 走 searchMemory 不经过这里。
  const missEligible = !!proj && !readOnlyMode() && !hits.length && contentScope === 'all'
    && !skippedUnreadable && !since && !until && !asOf;
  const scope = `全局层${proj ? ' + 项目层（含日志/归档/批次卡/踩坑库）' : '（未找到项目层）'}${related.length ? ` + 关联层 ${related.length} 个` : ''}${all ? ' + 登记册全部项目层' : ''}`;
  const timeNote = since || until || asOf
    ? ` · 时间 ${since || '…'}..${until || '…'}${asOf ? ` · as-of ${asOf}` : ''}`
    : '';

  let shown = 0, totalLimitOmitted = 0, fileLimitOmitted = 0, budgetOmitted = 0;
  const searchToday = todayStr();
  const instructionTagOn = cfg(proj, 'security.instructionTag');
  const shownItems = [];
  let output = '';
  if (indexMode) {
    output = `# kom search --index「${clipped(kws.join(' '), 400)}」· scope=${contentScope}${timeNote} · 范围：${scope}\n`;
    output += '# 紧凑索引：每行含完整 id 与帧内标题摘要（估算 ≤60 token）；展开单条：kom search --show <id>\n';
    const perFileIdx = new Map();
    const bodyLimit = SEARCH_STDOUT_LIMIT - 400;
    for (let rank = 0; rank < hits.length; rank++) {
      const hit = hits[rank];
      const c = perFileIdx.get(hit.t.p) || 0;
      if (shown >= SEARCH_MAX_SHOWN || c >= SEARCH_PER_FILE_SHOWN) {
        if (shown >= SEARCH_MAX_SHOWN) totalLimitOmitted++;
        else fileLimitOmitted++;
        continue;
      }
      const block = `${indexRowLine(hit.t, hit.unit, hit.heading)}\n`;
      if (bytes(output) + bytes(block) > bodyLimit) { budgetOmitted++; continue; }
      output += block; shown++; perFileIdx.set(hit.t.p, c + 1);
      shownItems.push({ f: hit.t.label, fp: unitFingerprint(hit.unit), r: rank + 1 });
    }
    if (!hits.length) output += `无命中：${clipped(kws.join('、'), 400)}（检索只覆盖共享记忆层，local/ 个人层与仓库代码不在范围内）\n`;
    output += `共 ${hits.length} 处命中，展示 ${shown} 条；展开：kom search --show <id>`;
    if (totalLimitOmitted || fileLimitOmitted || budgetOmitted) {
      output += `\n# 省略：总上限 ${totalLimitOmitted} 条 / 文件配额 ${fileLimitOmitted} 条 / 预算 ${budgetOmitted} 条（最多 ${SEARCH_MAX_SHOWN} 条，每文件 ${SEARCH_PER_FILE_SHOWN} 条）`;
    }
  } else {
  output = `# kom search「${clipped(kws.join(' '), 400)}」· 标题链＋条目 AND · scope=${contentScope}${timeNote} · 范围：${scope}\n`;
  output += `# 全局层：${clipped(GLOBAL_HOME, 500)}${proj ? ` · 项目层：${clipped(proj.memDir, 500)}` : ''}\n`;
  // 门槛行（RC-12）：机制都写对了，但用户看不到「为什么放宽 / 为什么没放宽」——
  // 两词零命中与三词降级后零命中在旧输出里长得一模一样，只能自己减词试。
  // 固定一行、不随命中数增长：它是状态说明，不是噪声。数值全部取自本轮实际判定，不重算。
  const gateGroups = degradeGate.groups || kws.length;
  const glCount = glossaryTerms(proj).length;
  const expTxt = expandGate.triggered
    ? `触发（备选词 ${(usedAlts || []).flat().length} 个）`
    : expandGate.reason === 'enough' ? `未触发（首轮 ${expandGate.hits} 条 ≥ ${LOW_HIT_MIN}）`
      : expandGate.reason === 'no-alts' ? `未触发（glossary ${glCount} 条无可扩词条）`
        : expandGate.reason === 'strict' ? '未触发（严格模式）' : '未进入（度量通道）';
  const degTxt = degradeGate.triggered ? `已降级（入列 ${degradation.minCov}/${degradation.total} 组）`
    : degradeGate.reason === 'hits' ? '不适用（已命中）'
      : degradeGate.reason === 'few-groups'
        ? (gateGroups === 1 ? '不适用（单词查询：无覆盖度可放宽）'
          : `不适用（${gateGroups} 组 < ${DEGRADE_MIN_GROUPS}：放宽等于 OR，会引入假阳性）`)
        : degradeGate.reason === 'off' ? '关闭（度量通道）' : '未进入';
  output += `# 门槛：${gateGroups} 组 · 入列需全组命中 · 扩展 ${expTxt} · 降级 ${degTxt}\n`;
  if (usedAlts) output += `! glossary 扩展：${clipped(expanded.note.join('；'), 400)}（备选词 OR、原关键词 AND；词条来源 项目层 glossary.md）\n`;
  // 降级必须显式标注（RQ-2）：静默放宽会让用户把部分匹配当成全部命中，比漏检更难发现
  if (degradation) {
    const top = hits.length ? hits.reduce((m, h) => (h.cov > m ? h.cov : m), 0) : 0;
    output += hits.length
      ? `! 原查询零命中，已放宽为部分匹配（命中 ${top}/${degradation.total} 组）；入列阈值 ${degradation.minCov}/${degradation.total} 组，各条标注自己的覆盖度\n`
      : `! 原查询零命中，已放宽为部分匹配（入列阈值 ${degradation.minCov}/${degradation.total} 组）仍无命中——比严格 AND 更强的「记忆里没有」证据，可减词或换成 glossary 里已有的说法\n`;
  }
  const perFile = new Map();
  // 被每文件上限省掉的是「哪些文件」（RC-12）：只报总数等于告诉人「有东西没给你看」却不说是谁的
  const limitOmittedBy = new Map();
  // 展示账（M2）：只记真正进了输出的条目——被上限/预算省掉的没端到眼前，不能算「展示过」
  // 结尾预留独立预算；所有输出一次提交，包含 console.log 的末尾换行。
  const bodyLimit = SEARCH_STDOUT_LIMIT - 400;
  // 同一文件的多条命中（每文件上限 5 条）路径完全相同：只在首次出现时给一次，
  // 后续同文件命中沿用上面那条，代理读文件不需要重复的绝对路径。
  const seenPaths = new Set();
  for (let rank = 0; rank < hits.length; rank++) {
    const hit = hits[rank];
    const perFileCount = perFile.get(hit.t.p) || 0;
    if (shown >= SEARCH_MAX_SHOWN || perFileCount >= SEARCH_PER_FILE_SHOWN) {
      // 两种省略分别计数、不重复计：先判总上限（≥20 条后一律归总上限），
      // 未触达总上限时再由每文件配额截下的才归文件配额并点名文件。
      if (shown >= SEARCH_MAX_SHOWN) totalLimitOmitted++;
      else {
        fileLimitOmitted++;
        limitOmittedBy.set(hit.t.label, (limitOmittedBy.get(hit.t.label) || 0) + 1);
      }
      continue;
    }
    const state = progressiveState(hit.unit, hit.t, hit.heading, searchToday, instructionTagOn);
    // 降级轮的每条命中都标自己的覆盖度：汇总行给的是最高值，个体可能只是刚过阈值
    const covTag = degradation ? ` · 部分匹配 ${hit.cov}/${degradation.total} 组` : '';
    const pathLine = seenPaths.has(hit.t.p) ? '' : `   路径：${clipped(hit.t.p, 400)}\n`;
    const block = `\n${rank + 1}. ${clipped(hit.t.label, 220)} · 行 ${hit.unit.start}-${hit.unit.end} · 状态：${state}${covTag}\n`
      + `   id：${hit.t.label}:${unitFingerprint(hit.unit)}\n`
      + pathLine
      + `   标题：${memoryData(sanitizeTerminalText(clipped(hit.heading || '（无标题）', 320)))}\n`
      + `   片段：${memoryData(sanitizeTerminalText(snippet(hit.unit, (usedAlts ?? kws.map(k => [k.toLowerCase()])).flat())))}\n`;
    if (bytes(output) + bytes(block) > bodyLimit) { budgetOmitted++; continue; }
    output += block; shown++; perFile.set(hit.t.p, (perFile.get(hit.t.p) || 0) + 1);
    seenPaths.add(hit.t.p);
    // 逐条覆盖度是明细，归 presented；metrics 只存聚合（分工见 metrics.mjs 头注）
    const shownItem = { f: hit.t.label, fp: unitFingerprint(hit.unit), r: rank + 1 };
    if (degradation) shownItem.cov = hit.cov;
    shownItems.push(shownItem);
  }
  const filesHit = new Set(hits.map(h => h.t.p)).size;
  if (skippedUnreadable) {
    output += `\n! 读取失败：跳过 ${skippedUnreadable} 个文件（权限不足或被占用），结果可能不完整\n`;
  }
  if (registrySkipped.length) {
    const names = registrySkipped.slice(0, 3).map(r => `${r.name} @ ${clipped(r.root, 120)}`).join('；');
    const temps = registrySkipped.filter(r => r.temp).length;
    output += `\n! 跳过 ${registrySkipped.length} 个登记项（路径不存在${temps ? `，其中 ${temps} 条为临时目录残留` : ''}）：${names}${registrySkipped.length > 3 ? ' 等' : ''}`
      + '——--all 的跨项目统计不含它们；清理：kom forget --path <上面某行的路径>\n';
  }
  // 过滤掉什么必须说：静默减少命中会让「零命中」看起来像记忆里真没有（UG-08）
  if (placeholders) {
    output += `\n# 模板占位 ${placeholders} 条未返回（模板还没填的条目不算记忆）：加 --all 可见（同时纳入登记册全部项目层）\n`;
  }
  if (conflictSkipped) {
    const names = conflictFiles.slice(0, 3).join('、');
    output += `\n! 跳过 ${conflictSkipped} 条：${names}${conflictFiles.length > 3 ? ' 等' : ''} 有未裁决冲突块（\`<<<<<<<\` 标记还在）——两侧表述都不是记忆，先裁决再搜；协作面冲突看 kom doctor --team\n`;
  }
  if (!hits.length) {
    output += skippedUnreadable
      ? `未找到命中，但有 ${skippedUnreadable} 个文件读不到——不能据此判定「记忆里没有」\n`
      : `无命中：${clipped(kws.join('、'), 400)}（检索只覆盖共享记忆层，local/ 个人层与仓库代码不在范围内）\n`;
    if (!skippedUnreadable && expanded) {
      output += `已尝试 glossary 扩展（${clipped(expanded.note.join('；'), 400)}）仍无命中；词条不匹配可先补进 glossary.md\n`;
    }
    // 两词组零命中：旧输出只说「没有」，用户分不清「记忆里真没有」与「引擎故意不做两词放宽」（R-A4）
    if (!skippedUnreadable && degradeGate.reason === 'few-groups' && gateGroups === 2) {
      output += `两词组不做覆盖度放宽（放宽等于 OR，会引入假阳性）；可减为一个词重试，或换成 glossary 里已有的说法（本层词条 ${glCount} 条）\n`;
    }
    // 漏检自动起账（P1）：全类别真零命中即机械落账，不再靠人记得写 miss: 行。
    // 措辞描述机制而非本次结果：记账是尽力而为（锁忙跳过），且同日重复查询去重后不再新增行——
    // 两种情况下这行提示都必须逐字稳定（相同查询标准输出稳定是既有契约）。
    if (missEligible) {
      output += '# 零命中自动起账：local/reflect/misses.jsonl（同日同查询去重）；裁决“该不该找到”后在 kom log 正文写 miss: <词> → <期望> 补期望，status / reflect 提示待裁决\n';
    }
  }
  if (since || until) {
    output += undated
      ? `时间过滤排除无日期命中 ${undated} 条（只有日志/批次文件名或条目内 YYYY-MM-DD 可判区间；日条按日、月报与区间相交算）\n`
      : `时间过滤：所有命中均带可判日期\n`;
  }
  if (asOf) {
    // 无命中时不能说「所有命中都带有效期」——零命中要能区分「筛掉了」与「本来没有」
    output += !hits.length
      ? `as-of ${asOf}：无命中（去掉 --as-of 可看默认检索；确认条目是否写了 @起..止，或该日是否落在区间外）\n`
      : asOfUnmarked
        ? `as-of ${asOf}：未标注时间 ${asOfUnmarked} 条仍列出（无 @起..止 的条目视为全程有效，不代表当时成立）\n`
        : `as-of ${asOf}：所有命中都带有效期\n`;
  }
  output += `共 ${hits.length} 处命中 / ${filesHit} 个文件；实际展示 ${shown} 条；总上限省略 ${totalLimitOmitted} 条；文件配额省略 ${fileLimitOmitted} 条；预算省略 ${budgetOmitted} 条（最多 ${SEARCH_MAX_SHOWN} 条，每文件 ${SEARCH_PER_FILE_SHOWN} 条）`;
  // 省略结果给继续入口（D-13）：至少点名最大来源，并给出不用改代码就能收窄的下一步
  if (totalLimitOmitted || fileLimitOmitted || budgetOmitted) {
    const byFile = new Map();
    for (const h of hits) byFile.set(h.t.label, (byFile.get(h.t.label) || 0) + 1);
    const top = [...byFile.entries()].sort((a, b) => b[1] - a[1])[0];
    output += `\n# 继续查看：用 --scope decisions|logs|batches|archive 收窄类别、增减关键词重试，或直接打开各条「路径」；本次最大来源 ${top ? `${top[0]}（${top[1]} 条）` : '无'}`;
  }
  // 省略必须点名（RC-12）：总上限、文件配额、输出预算三种原因分别计数、分别说明，
  // 用户才知道该收窄关键词还是放宽单文件配额，也知道下次少给点摘要能不能多看到一条。
  if (totalLimitOmitted) {
    output += `\n! 总上限省略 ${totalLimitOmitted} 条（最多 ${SEARCH_MAX_SHOWN} 条）：命中超全局展示上限，可用 --scope 或关键词收窄`;
  }
  if (fileLimitOmitted) {
    const rows = [...limitOmittedBy.entries()].sort((a, b) => b[1] - a[1]);
    const named = rows.slice(0, 5).map(([f, c]) => `${f} ${c} 条`).join(' · ');
    const restCount = rows.slice(5).reduce((s, row) => s + row[1], 0);
    output += `\n! 文件配额省略 ${fileLimitOmitted} 条（每文件上限 ${SEARCH_PER_FILE_SHOWN} 条）：${named}${rows.length > 5 ? ` · 其余 ${rows.length - 5} 个文件 ${restCount} 条` : ''}`;
  }
  if (budgetOmitted) {
    output += `\n! 预算省略 ${budgetOmitted} 条（stdout ${SEARCH_STDOUT_LIMIT} 字节预算先于 ${SEARCH_MAX_SHOWN} 条上限生效：单条摘要越长，装得下的条数越少）`;
  }
  output += '\n# 引用某条记忆后，在 kom log 正文写 hit: <id 的文件:指纹> 即记一次命中（status 据此区分活记忆/冷记忆；旧行号写法仍认）';
  }
  console.log(sanitizeTerminalText(output));
  // 观测落盘（M1/M2）：聚合进 metrics、明细进 presented；两者都是附赠信号，不阻塞检索。
  // 只读模式不写（与既有契约一致）；eval 走 searchMemory 不经过这里，因此不会污染展示账。
  if (proj && !readOnlyMode()) {
    // 观测落盘（M1/M2）：四本账各自独立 try（B10）——任何一本账读坏（komRead）或抢锁失败，
    // 都不许连累其余账与主命令；旧实现共用一个 try，metrics 一坏 presented/engine/misses 全被跳过
    // （零命中时就等于漏检账本该起账却没起）。默认静默，KOM_DEBUG 开启（非空且不为 0）才留痕。
    const observe = (label, fn) => { try { fn(); } catch (e) { debugSkipped(label, e); } };
    observe('metrics', () => appendMetric(proj, {
      cmd: 'search', q: kws.join(' '), files: parsedFiles, bytes: parsedBytes,
      hits: hits.length, shown,
      // 降级轮的口径（RQ-2）：degraded 与最高覆盖度是日后裁决「要不要做全局放宽」的唯一数据来源。
      // 只记「命中几条」等于什么都没记——零命中降级后仍为 0 条的那种也要留下痕迹。
      // 逐条覆盖度不进这里（metrics 存聚合、presented 存明细，分工见 metrics.mjs 头注）。
      ...(degradation
        ? {
          degraded: true, minCov: degradation.minCov,
          covMax: hits.length ? hits.reduce((m, h) => (h.cov > m ? h.cov : m), 0) : 0,
        }
        : {}),
    }));
    observe('presented', () => recordPresented(proj, {
      cmd: 'search', level: 'entry', q: kws.join(' '),
      hits: hits.length, shown, items: shownItems,
    }));
    // 引擎侧消费（L2 补充）：glossary 扩展真的生成了备选词并据此重查过，说明 glossary.md
    // 被引擎读过且改变了结果集——它不会出现在 hit: 账里（agent 没引用它），但显然不是死文件。
    // 只在 usedAlts 非空时记：读了一遍却没生成备选词（无词条可扩）不算「用了」。
    observe('engine', () => {
      if (usedAlts) recordEngineUse(proj, `${memRelPrefix(proj)}glossary.md`, 'glossary-expand');
    });
    // 漏检账本（P1）：全类别真零命中自动起账，资格判定在 missEligible（scope=all、无读取失败、无时间过滤）
    observe('misses', () => {
      if (missEligible) recordMiss(proj, kws.join(' '));
    });
    noteVer(proj, 'read', 'search');
  }
}
