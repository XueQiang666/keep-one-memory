// learned.mjs — 判噪回流（M4）：项目导出匿名判噪摘要 → 中心聚合 → 人工确认成「学到的停用词」
//
// 为什么需要回流：缺词判噪原本只写项目表，同一批噪声换个项目会原样再提一次——
// 判噪结论不跨项目，等于每个项目重新踩一遍。但跨项目不能直接读别人的 local/：
// 记忆层的边界是「中心只读摘要，不读正文」。所以路径是三步，每步都只搬最小信息：
//   ① 项目在 reflect / --dismiss 时把自己的判噪词表导出到全局摘要：只有词 + 日期 + 项目名，
//      **不含 reason**（原因常是自由文本，可能带记忆正文）、不含路径；
//   ② 中心按「词 + 项目数」聚合；≥2 个项目判噪的词进候选，只报告不落笔（同判噪的语义层裁定原则）；
//   ③ 人工确认（--learn）才进学习表，此后所有项目不再提名该词（--unlearn 撤销）。
// 只写 local/（两侧都不入 git、不入 MEMVER）。摘要是缓存，删掉可再生（下次 reflect 重写）。
import path from 'node:path';
import { createHash } from 'node:crypto';

import { GLOBAL_HOME, exists, readText, todayStr, writeText } from './base.mjs';
import { cfgInt } from './config.mjs';
import { projectDismissPath, readDismissedAt } from './candidates.mjs';
import { tryAcquireLock } from './lock.mjs';

export const DISMISS_EXPORT_REL = 'local/reflect/dismiss-export.json';
export const LEARNED_REL = 'local/reflect/learned-stopwords.json';
export const LEARNED_SCHEMA = 1;
// 进候选的门槛：1 个项目判噪只是「这个项目不要」，2 个项目才说明是跨项目噪声。
// 单点在 config.defaults.json 的 learned.minProjects（scope=global，项目不可覆盖）。
export function learnedMinProjects() {
  return cfgInt(null, 'learned.minProjects');
}

export function dismissExportPath() {
  return path.join(GLOBAL_HOME, DISMISS_EXPORT_REL);
}

export function learnedPath() {
  return path.join(GLOBAL_HOME, LEARNED_REL);
}

// 「全局记忆已初始化」的判据不能只看目录存在：沙箱/新机器上 home 目录常在、记忆层未建。
// 以 profile.md 为标记（init --global 必写），否则回流会把摘要写进一个没人读的空目录。
export function globalMemoryReady() {
  return exists(GLOBAL_HOME) && exists(path.join(GLOBAL_HOME, 'profile.md'));
}

// 项目身份：路径哈希（同名不同路径的 worktree 不会被合并计数）；name 仅供人读。
// Windows 上同一目录可能因盘符大小写拼法不同（D:\ vs d:\）算出两个键——那会把一个项目
// 数成两个项目、凭空凑够「≥2 项目判噪」的门槛，所以先归一化（解析 + win32 小写）。
function projectKey(root) {
  let p = path.resolve(String(root));
  if (process.platform === 'win32') p = p.toLowerCase();
  return createHash('md5').update(p, 'utf8').digest('hex').slice(0, 10);
}

// 读 JSON 对象；缺失 / 坏内容按空表处理（摘要与学习表都是可再生缓存，读坏不该阻塞反思）。
// 返回无原型对象（CR-017）：表键可能是 `__proto__`，不能借赋值触发原型 setter。
function readObj(p) {
  const raw = readText(p);
  if (!raw) return Object.create(null);
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' && !Array.isArray(o) ? objOf(o) : Object.create(null);
  } catch { return Object.create(null); }
}

function objOf(v) {
  const out = Object.create(null);
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of Object.keys(v)) out[k] = v[k];
  }
  return out;
}

// ---------- ① 项目侧导出 ----------

export function readDismissExport() {
  const o = readObj(dismissExportPath());
  return { schema: o.schema || LEARNED_SCHEMA, updated: o.updated || '', projects: objOf(o.projects) };
}

// 把本项目的判噪词表写进全局摘要（幂等：内容没变不写盘）。
// 摘要只搬「词 + 日期」：reason 是自由文本，可能含记忆正文，跨项目不搬。
// 全局未初始化 / 抢不到锁时静默跳过——判噪本身已落项目表，回流失败不该让判噪报错。
export function syncDismissExport(proj) {
  if (!proj || !globalMemoryReady()) return { ok: false, reason: 'no-global' };
  const own = readDismissedAt(projectDismissPath(proj));
  const terms = Object.create(null);
  for (const k of Object.keys(own).sort()) {
    const v = own[k] || {};
    // cross:/dup: 是跨项目模式与并条候选的键，不是缺词，不进回流
    if (v.scope && v.scope !== 'term') continue;
    terms[k] = { date: String(v.date || '') };
  }
  const key = projectKey(proj.root);
  const name = path.basename(proj.root);
  const got = tryAcquireLock(GLOBAL_HOME, 'dismiss-export');
  if (!got.ok) return { ok: false, reason: 'locked' };
  try {
    const doc = readDismissExport();
    const prev = doc.projects[key];
    const unchanged = prev && prev.name === name && JSON.stringify(prev.terms || {}) === JSON.stringify(terms);
    if (unchanged) return { ok: true, changed: false, terms: Object.keys(terms).length };
    // 本项目从没判噪过（无词、无历史切片）：不建空壳，免得第一次 reflect 就在全局留一份噪音
    if (!Object.keys(terms).length && !prev) return { ok: true, changed: false, terms: 0 };
    const projects = { ...doc.projects };
    if (Object.keys(terms).length) projects[key] = { name, exported: todayStr(), terms };
    else delete projects[key]; // 全部撤销 → 摘要里也不再保留空壳
    writeText(dismissExportPath(), `${JSON.stringify({ schema: LEARNED_SCHEMA, updated: todayStr(), projects }, null, 2)}\n`);
    return { ok: true, changed: true, terms: Object.keys(terms).length };
  } finally {
    got.handle.release();
  }
}

// ---------- ② 中心聚合 ----------

// 按词聚合多项目判噪摘要。scanned 供报告回答「扫了多少」——零候选与没导出过在输出上必须可分。
export function aggregateDismissedTerms() {
  const doc = readDismissExport();
  const map = new Map();
  let projects = 0;
  let entries = 0;
  for (const [pkey, slice] of Object.entries(doc.projects)) {
    const terms = objOf((slice && slice.terms) || {});
    const keys = Object.keys(terms);
    if (!keys.length) continue;
    projects++;
    entries += keys.length;
    const name = (slice && slice.name) || pkey;
    for (const t of keys) {
      const k = String(t).trim().toLowerCase();
      if (!k) continue;
      if (!map.has(k)) map.set(k, { term: String(t).trim(), sources: [] });
      map.get(k).sources.push({ name, date: String((terms[t] || {}).date || '') });
    }
  }
  const rows = [...map.values()]
    .map(r => ({ term: r.term, sources: r.sources.sort((a, b) => a.name.localeCompare(b.name)), count: r.sources.length }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term));
  return { rows, scanned: { projects, entries } };
}

// ---------- ③ 学到的停用词 ----------

export function readLearned() {
  const o = readObj(learnedPath());
  return { schema: o.schema || LEARNED_SCHEMA, updated: o.updated || '', terms: objOf(o.terms) };
}

// 小写集合：判噪与 glossary 的比对一直是不区分大小写的，学习表沿用同一口径
export function learnedSet() {
  return new Set(Object.keys(readLearned().terms).map(t => t.toLowerCase()));
}

// 写学习表（调用方负责持全局锁）
export function writeLearnedTable(terms) {
  writeText(learnedPath(), `${JSON.stringify({ schema: LEARNED_SCHEMA, updated: todayStr(), terms }, null, 2)}\n`);
}

// 跨项目判噪候选：≥2 项目判噪且尚未学习。只报告，不自动落表。
// reached = 达到门槛的词数（含已学的），用来说明「0 个待确认」是学完了还是根本没人判噪。
export function crossDismissCandidates() {
  const agg = aggregateDismissedTerms();
  const learned = learnedSet();
  const reached = agg.rows.filter(r => r.count >= learnedMinProjects());
  const rows = reached.filter(r => !learned.has(r.term.toLowerCase()));
  return { rows, reached: reached.length, scanned: agg.scanned, learnedCount: learned.size };
}

// 本项目视角的「已在别处判噪」标注：词 → 其他项目的判噪来源（不含自己）
export function otherProjectDismissals(proj) {
  const own = projectKey(proj.root);
  const doc = readDismissExport();
  const map = new Map();
  for (const [pkey, slice] of Object.entries(doc.projects)) {
    if (pkey === own) continue;
    const name = (slice && slice.name) || pkey;
    for (const [t, meta] of Object.entries(objOf((slice && slice.terms) || {}))) {
      const k = String(t).trim().toLowerCase();
      if (!k) continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push({ name, date: String((meta && meta.date) || '') });
    }
  }
  return map;
}
