// search.mjs — 跨层检索
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, GLOBAL_FILES, GLOBAL_HOME, KOM_DEBUG, PROJECT_FILES, exists, isPlaceholderLine, readText, sanitizeTerminalText, todayStr, userError } from './base.mjs';
import { readOnlyMode } from './args.mjs';
import { appendMetric } from './metrics.mjs';
import { recordEngineUse } from './engine.mjs';
import { recordMiss } from './misses.mjs';
import { recordPresented } from './presented.mjs';
import { fenceStates, glossaryTerms, searchUnits, unitFingerprint, unitValidity, validDay } from './markdown.mjs';
import { noteVer } from './memory.mjs';
import { normalize } from './normalize.mjs';
import { tokenize } from './tokenize.mjs';
import { bm25Score, buildIndex } from './bm25.mjs';
import { ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE, LOG_ARCHIVE_DIR } from './paths.mjs';
import { findProject, memRelPrefix, realPathInside, samePath } from './project.mjs';
import { registryRows, sanitizeProjectsRegistry } from './registry-read.mjs';

export { registryRows };

// ---------- 检索（search）—— 跨层找「记忆里写过什么」，替代全目录盲 grep ----------

// 检索范围 = 共享记忆层全部：全局 4 文件 + 项目 5 文件 + 全部日志 + 归档 + 批次卡。
// local/（个人笔记 + harvest 候选区）不搜——非正式层、可能含未脱敏原文，检索是找「入账的知识」。
export const SEARCH_PER_FILE_SHOWN = 5;
export const SEARCH_MAX_SHOWN = 20;
// 低命中扩展门槛（D-14）：首轮命中少于此数时也做一次 glossary 扩展，与「零命中」共用同一条路径
export const LOW_HIT_MIN = 3;
// 零命中降级的生效门槛（RQ-2）：组数少于此值不放宽。n=2 时 ceil(n/2)=1 等于 OR，
// 含任一常用词的条目会被整批捞回——冻结负例「离线凭据 灰度闸」正是这种形状（两词都在语料里，
// 但没有一条同时含两词），放宽即假阳性、组 81 当场红。不是保守取舍，是实测结论：
// docs/plan/2026-11-18-recall-quality-design.md §4.7 一。
export const DEGRADE_MIN_GROUPS = 3;

// 观测账本落盘失败默认静默：附赠信号不阻塞检索（既有哲学）；KOM_DEBUG=1 时留一行 stderr，
// 好让「账本坏了」这件事在需要定位时看得见（B10：坏一本账不许连累其余账）。
function debugObsFail(label, e) {
  if (!KOM_DEBUG) return;
  console.error(`# 观测落盘跳过（${label}）：${(e && e.message) || e}`);
}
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
const SCOPES = ['all', 'decisions', 'open-loops', 'logs', 'batches', 'archive'];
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
  const logs = ['log', LOG_ARCHIVE_DIR].includes(dir);
  const archive = logs ? dir === LOG_ARCHIVE_DIR || /^\d{4}-\d{2}\.md$/.test(name)
    : name === ARCHIVE_FILE || name === DECISIONS_ARCHIVE_FILE;
  const category = logs ? 'logs' : name === 'decisions.md' || name === DECISIONS_ARCHIVE_FILE ? 'decisions'
    : name === 'open-loops.md' || name === ARCHIVE_FILE ? 'open-loops' : 'other';
  // 来源层级（排序用）：知识条目 → 日志 → 批次卡 → 归档。层级高于 BM25——
  // 日志里的「miss: 查询 → 文件」会原样命中查询词，纯按分数排会把事件记录顶到知识前面。
  const tier = archive ? 3 : category === 'logs' ? 1 : category === 'batches' ? 2 : 0;
  return { ...t, category, archive, tier };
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
function relatedLayerDeclarations(proj) {
  const md = readText(path.join(proj.memDir, 'INDEX.md'));
  if (!md) return { valid: [], problems: [] };
  const valid = [];
  const problems = [];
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
      if (samePath(realDir, fs.realpathSync(proj.memDir))) continue;
      if ((exists(path.join(realDir, 'open-loops.md')) || exists(path.join(realDir, 'INDEX.md')))
        && !valid.some(x => samePath(fs.realpathSync(x), realDir))) valid.push(dir);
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
export function searchMemory({ proj, kws, scope = 'all', all = false, since = '', until = '', asOf = '', globalHome = GLOBAL_HOME, degrade = true, minCovOverride = null, strict = false }) {
  const related = proj ? relatedLayers(proj) : [];
  const targets = [];
  for (const f of GLOBAL_FILES) targets.push({ label: `全局/${f}`, p: path.join(globalHome, f) });
  if (proj) {
    const relPrefix = memRelPrefix(proj);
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
  const unique = [];
  for (const target of targets) {
    if (!unique.some(t => samePath(t.p, target.p))) unique.push(targetMeta(target));
  }
  const hits = [];
  let skippedUnreadable = 0;
  // 模板占位被过滤掉的条数（只算首轮，扩展/降级轮不重复报同一批）
  let placeholders = 0;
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
  const isTemplateUnit = u => {
    if ((u.text || '').includes('<!-- template -->')) return true;
    if (!u.headings.some(h => isPlaceholderLine(h.title))) return false;
    return !/\b\d{4}-\d{2}-\d{2}\b/.test(String(u.text || '').replace(/<[^>]*>/g, ''));
  };
  const today = todayStr();
  // 规模观测（D-18）：首轮实际读入的解析量，由 cmdSearch 落盘、status 展示
  let parsedFiles = 0, parsedBytes = 0;
  // 扩展重查用到的备选词（首轮命中或未生成备选时为 null，输出不标注）
  let usedAlts = null;
  // 降级真正生效时的口径（未生效为 null）：总组数与入列阈值，供输出标注与 metrics 记账
  let degradation = null;
  // 首轮用原始关键词；词面零命中时用 glossary 备选词扩展重查一次（R1）。
  // 扩展是「备选词之间 OR、关键词之间仍 AND」：原始词永远在场，扩展词只负责捞回换了说法的条目。
  const expanded = expandKeywords(kws, glossaryTerms(proj));
  // 组的两种形态各归一化、去重一次，三轮按需取用——不在每轮里重造再各归一化一遍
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
      // 低命中扩展（D-14）：首轮命中够多就不扫第二遍；没生成备选也不产噪
      // P7 严格通道：度量不吃 glossary 扩展——词条增删不该让跨版本分数漂移
      if (strict || !expanded || hits.length >= LOW_HIT_MIN) continue;
      usedAlts = expanded.alts;
      // 低命中扩展是「合并」而不是重扫替换：首轮已命中的条目不重复入列
      seen = new Set(hits.map(h => `${h.t.p}|${h.unit.start}|${h.unit.type}`));
      groups = altGroups;
    } else if (attempt === 2) {
      // 度量路径不吃降级（P7 起统一经 searchStrict 单点：degrade:false + strict + 无 minCov 放宽）
      if (!degrade) break;
      // 前两轮只要有结果就不降级：主路径与扩展的精确性优先于召回。
      // 这一轮已是最后一轮，跳过即终止——用 break 而不是 continue，免得「跳过本轮」和「没有下一轮」靠位置去猜。
      if (hits.length) break;
      // 组复用扩展实际用过的集合（有扩展则含备选词），不另造第四套表述。
      // 分支有组 108 的 B8 锁着：只靠备选词才命中的条目，若这里退回原词就一条也捞不到。
      groups = altGroups ?? kwGroups;
      if (groups.length < DEGRADE_MIN_GROUPS) break;
      degradation = { total: groups.length, minCov: Math.ceil(groups.length / 2) };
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
      for (const unit of searchUnits(md, { adr: t.category === 'decisions' })) {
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
        const deprecated = /\[已废弃[^\]\r\n]*\]/.test(heading) || unit.deprecated;
        // 标题覆盖数（几个查询组进了标题）：既有契约「标题词数优先、连续短语次之」的第一档，
        // 组 14 的 Top3 锁着它——exactTier 只能在覆盖数相同的条目之间再分高下。
        const title = normalize(heading);
        const titleHits = groups.filter(group => group.some(k => title.includes(k))).length;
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
  const phrase = normalize(kws.join(' '));
  for (const h of ranked) { h.exactTier = exactTierOf(h, phrase, kws); h.bm25 = bm25Score(index, h.unit, queryTokens); }
  for (const h of tail) { h.exactTier = 0; h.bm25 = 0; }
  ranked.sort((a, b) => stateRank(a) - stateRank(b) ||
    a.t.tier - b.t.tier ||
    b.cov - a.cov ||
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
  return { hits, expanded, usedAlts, degradation, skippedUnreadable, undated, asOfUnmarked, placeholders, parsedFiles, parsedBytes, targets: unique, related, bm25Tail: tail.length };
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

export function cmdSearch(args) {
  const kws = args.positional.map(w => w.trim()).filter(Boolean);
  if (!kws.length) throw userError('用法：kom search <关键词> [更多关键词…] [--all] [--scope all|decisions|open-loops|logs|batches|archive] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--as-of YYYY-MM-DD]（标题链＋条目内 AND；≥3 词零命中时自动放宽为部分匹配并标注；不区分大小写）');
  const contentScope = args.options?.scope ?? 'all';
  if (!SCOPES.includes(contentScope)) throw userError(`--scope 必须是 ${SCOPES.join('|')}（收到：${contentScope}）`);
  const since = String(args.options?.since || '').trim();
  const until = String(args.options?.until || '').trim();
  const asOf = String(args.options?.['as-of'] || '').trim();
  for (const [k, v] of [['since', since], ['until', until]]) {
    if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !validDay(v))) throw userError(`--${k} 需要真实日历日期 YYYY-MM-DD（收到：${v}）`);
  }
  if (since && until && since > until) throw userError(`--since ${since} 晚于 --until ${until}：区间为空`);
  // as-of 是「回到某一天」：形状合法但日历不存在（如 2026-02-30）会让结果静默变空，必须拒收
  if (asOf && !validDay(asOf)) throw userError(`--as-of 需要 YYYY-MM-DD 格式的有效日期（收到：${asOf}）`);
  const all = !!args.flags.all;
  const proj = findProject(CWD);
  const { hits, expanded, usedAlts, degradation, skippedUnreadable, undated, asOfUnmarked, placeholders, parsedFiles, parsedBytes, related } =
    searchMemory({ proj, kws, scope: contentScope, all, since, until, asOf });
  // 漏检账本记账资格（P1）：真零命中 + 全类别（scope=all）+ 无读取失败（读不到 ≠ 没有）+ 无时间过滤。
  // scope 收窄的零命中不算——那问的是「这一类里有没有」，条目可能在别的类别（如 conventions），
  // 不是「记忆里有没有」的语义漏检；时间过滤同理。只读模式与无项目层不记，与 metrics / presented 同一守卫；
  // eval / replay 走 searchMemory 不经过这里。
  const missEligible = !!proj && !readOnlyMode() && !hits.length && contentScope === 'all'
    && !skippedUnreadable && !since && !until && !asOf;
  const scope = `全局层${proj ? ' + 项目层（含日志/归档/批次卡）' : '（未找到项目层）'}${related.length ? ` + 关联层 ${related.length} 个` : ''}${all ? ' + 登记册全部项目层' : ''}`;
  const timeNote = since || until || asOf
    ? ` · 时间 ${since || '…'}..${until || '…'}${asOf ? ` · as-of ${asOf}` : ''}`
    : '';

  let output = `# kom search「${clipped(kws.join(' '), 400)}」· 标题链＋条目 AND · scope=${contentScope}${timeNote} · 范围：${scope}\n`;
  output += `# 全局层：${clipped(GLOBAL_HOME, 500)}${proj ? ` · 项目层：${clipped(proj.memDir, 500)}` : ''}\n`;
  if (usedAlts) output += `! glossary 扩展：${clipped(expanded.note.join('；'), 400)}（备选词 OR、原关键词 AND；词条来源 项目层 glossary.md）\n`;
  // 降级必须显式标注（RQ-2）：静默放宽会让用户把部分匹配当成全部命中，比漏检更难发现
  if (degradation) {
    const top = hits.length ? hits.reduce((m, h) => (h.cov > m ? h.cov : m), 0) : 0;
    output += hits.length
      ? `! 原查询零命中，已放宽为部分匹配（命中 ${top}/${degradation.total} 组）；入列阈值 ${degradation.minCov}/${degradation.total} 组，各条标注自己的覆盖度\n`
      : `! 原查询零命中，已放宽为部分匹配（入列阈值 ${degradation.minCov}/${degradation.total} 组）仍无命中——比严格 AND 更强的「记忆里没有」证据，可减词或换成 glossary 里已有的说法\n`;
  }
  const perFile = new Map();
  let shown = 0, limitOmitted = 0, budgetOmitted = 0;
  // 展示账（M2）：只记真正进了输出的条目——被上限/预算省掉的没端到眼前，不能算「展示过」
  const shownItems = [];
  // 结尾预留独立预算；所有输出一次提交，包含 console.log 的末尾换行。
  const bodyLimit = SEARCH_STDOUT_LIMIT - 400;
  // 同一文件的多条命中（每文件上限 5 条）路径完全相同：只在首次出现时给一次，
  // 后续同文件命中沿用上面那条，代理读文件不需要重复的绝对路径。
  const seenPaths = new Set();
  for (let rank = 0; rank < hits.length; rank++) {
    const hit = hits[rank];
    if (shown >= SEARCH_MAX_SHOWN || (perFile.get(hit.t.p) || 0) >= SEARCH_PER_FILE_SHOWN) {
      limitOmitted++; continue;
    }
    const state = `${hit.deprecated ? '已废弃'
      : hit.expired ? `已过期（止于 ${hit.validity.to}）`
        : hit.notYet ? `未生效（起于 ${hit.validity.from}）`
          : '当前/未标记废弃'}${hit.t.archive ? ' · 归档' : ''}${hit.exp ? ' · 经验' : ''}${hit.placeholder ? ' · 模板占位' : ''}`;
    // 降级轮的每条命中都标自己的覆盖度：汇总行给的是最高值，个体可能只是刚过阈值
    const covTag = degradation ? ` · 部分匹配 ${hit.cov}/${degradation.total} 组` : '';
    const pathLine = seenPaths.has(hit.t.p) ? '' : `   路径：${clipped(hit.t.p, 400)}\n`;
    const block = `\n${rank + 1}. ${clipped(hit.t.label, 220)} · 行 ${hit.unit.start}-${hit.unit.end} · 状态：${state}${covTag}\n`
      + `   id：${hit.t.label}:${unitFingerprint(hit.unit)}\n`
      + pathLine
      + `   标题：${clipped(hit.heading || '（无标题）', 320)}\n`
      + snippet(hit.unit, (usedAlts ?? kws.map(k => [k.toLowerCase()])).flat());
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
  // 过滤掉什么必须说：静默减少命中会让「零命中」看起来像记忆里真没有（UG-08）
  if (placeholders) {
    output += `\n# 模板占位 ${placeholders} 条未返回（模板还没填的条目不算记忆）：加 --all 可见（同时纳入登记册全部项目层）\n`;
  }
  if (!hits.length) {
    output += skippedUnreadable
      ? `未找到命中，但有 ${skippedUnreadable} 个文件读不到——不能据此判定「记忆里没有」\n`
      : `无命中：${clipped(kws.join('、'), 400)}（检索只覆盖共享记忆层，local/ 个人层与仓库代码不在范围内）\n`;
    if (!skippedUnreadable && expanded) {
      output += `已尝试 glossary 扩展（${clipped(expanded.note.join('；'), 400)}）仍无命中；词条不匹配可先补进 glossary.md\n`;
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
  output += `共 ${hits.length} 处命中 / ${filesHit} 个文件；实际展示 ${shown} 条；上限省略 ${limitOmitted} 条；预算省略 ${budgetOmitted} 条（最多 ${SEARCH_MAX_SHOWN} 条，每文件 ${SEARCH_PER_FILE_SHOWN} 条）`;
  // 省略结果给继续入口（D-13）：至少点名最大来源，并给出不用改代码就能收窄的下一步
  if (limitOmitted || budgetOmitted) {
    const byFile = new Map();
    for (const h of hits) byFile.set(h.t.label, (byFile.get(h.t.label) || 0) + 1);
    const top = [...byFile.entries()].sort((a, b) => b[1] - a[1])[0];
    output += `\n# 继续查看：用 --scope decisions|logs|batches|archive 收窄类别、增减关键词重试，或直接打开各条「路径」；本次最大来源 ${top ? `${top[0]}（${top[1]} 条）` : '无'}`;
  }
  output += '\n# 引用某条记忆后，在 kom log 正文写 hit: <id 的文件:指纹> 即记一次命中（status 据此区分活记忆/冷记忆；旧行号写法仍认）';
  console.log(sanitizeTerminalText(output));
  // 观测落盘（M1/M2）：聚合进 metrics、明细进 presented；两者都是附赠信号，不阻塞检索。
  // 只读模式不写（与既有契约一致）；eval 走 searchMemory 不经过这里，因此不会污染展示账。
  if (proj && !readOnlyMode()) {
    // 观测落盘（M1/M2）：四本账各自独立 try（B10）——任何一本账读坏（komRead）或抢锁失败，
    // 都不许连累其余账与主命令；旧实现共用一个 try，metrics 一坏 presented/engine/misses 全被跳过
    // （零命中时就等于漏检账本该起账却没起）。默认静默，KOM_DEBUG=1 才留痕。
    const observe = (label, fn) => { try { fn(); } catch (e) { debugObsFail(label, e); } };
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
