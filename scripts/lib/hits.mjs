// hits.mjs — 记忆命中反馈（L2）
// 现状：search / recall 返回结果后没有任何「这条记忆被用上了」的信号，无法区分
// 「活记忆」（反复支撑判断）与「死记忆」（写进去再没人看）。这里做最轻的闭环：
//   约定：kom log 正文写 `hit: <文件>[:<指纹>]` 即记一次命中（文件相对记忆层根）；
//         指纹 = search 输出的条目内容哈希（10 位 hex），行号写法仍兼容旧记录
//   落盘：local/reflect/hits.jsonl（append-only，不入 git、不入 MEMVER）
//   消费：status 统计近 30 天命中分布 + 冷记忆（知识文件近 30 天零命中且零引擎消费、非必读集）
// 边界：只做机械计数，不评分、不自动降级——价值判断归 agent。
import fs from 'node:fs';
import path from 'node:path';

import { daysBetween, readForRewrite, readText, todayStr, writeText } from './base.mjs';
import { engineStats } from './engine.mjs';
import { withBestEffortLock } from './lock.mjs';
import { searchUnits, unitFingerprint } from './markdown.mjs';
import { ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE, OWNERS_FILE } from './paths.mjs';
import { relatedLayers, registryRows } from './search.mjs';
import { memRelPrefix } from './project.mjs';


const HITS_FILE = 'local/reflect/hits.jsonl';
// 10 位 hex 认作内容指纹（纯数字的 10 位也按指纹判，10 位行号不现实）；其余纯数字认作旧行号。
const HIT_RE = /hit\s*[:：]\s*([^\s，。；、）)]+?\.md)(?:[:：]([0-9a-fA-F]{10}|\d+)(?![0-9a-fA-F]))?/gi;
// 宽容版（F-09）：label 可含空格（search id 的关联层/跨项目前缀可带空格目录名，
// 照抄 id 记账曾被空格截断整条丢失）。止于首个 .md；只补 strict 未覆盖的区间，
// 与 strict 重叠的同一引用不双计，「hit: 参见 glossary.md」类散文前导也不会因宽容版变 invalid。
const HIT_RE_SP = /hit\s*[:：]\s*([^，。；、）)\n]+?\.md)(?:[:：]([0-9a-fA-F]{10}|\d+)(?![0-9a-fA-F]))?/gi;
// 冷记忆门槛：太小的文件（模板残留）不参与，避免「空文件也算冷」的噪声
export const COLD_MIN_BYTES = 512;
// 必读集不参与冷记忆：它们每会话都读，没有「被引用」的需求
const HOT_ALWAYS = new Set(['INDEX.md', 'open-loops.md']);
// 非知识类文件：归档是机械转存的旧接力棒（永不删、不进开场加载），owners.md 是可选声明
// （只在 kom merge 报告与 doctor --team 按需读）。三者天生不会被 hit 引用，判冷属设计性误报——
// 新建项目一 init 就会因为 owners.md 模板 618B 超过门槛而立刻报冷。
const NON_KNOWLEDGE = new Set([ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE, OWNERS_FILE]);

export function hitsPath(proj) {
  return path.join(proj.memDir, HITS_FILE);
}

// 记忆层内的目标解析：hit 的 file 可能带 <记忆层>/ 或 .keep-memory/ 前缀，也可能直接相对记忆层根。
// 只认落在记忆层内且存在的文件，返回绝对路径供指纹校验。
// 跨层 label（search id 照抄，F-09）：`关联层[<层目录名>]/<rel>` 与 `<项目名>/<记忆层目录>/<rel>`
// （--all 登记册行）——按层目录名 / 登记册行对号解析到实际路径，允许落在本项目记忆层之外；
// 命中账按 label 原样记账，冷记忆只看本层文件，不受影响。「全局/」label 指向全局层，
// 不入项目命中账（file 字段口径是记忆层内文件），维持 invalid。
function hitTarget(proj, file) {
  let rel = String(file).replace(/\\/g, '/').replace(/^\.\//, '');
  const related = rel.match(/^关联层\[([^\]]*)\]\/(.+)$/);
  if (related) {
    const dir = relatedLayers(proj).find(d => path.basename(path.dirname(d)) === related[1]);
    if (!dir) return null;
    const abs = path.resolve(dir, related[2]);
    try { return fs.statSync(abs).isFile() ? abs : null; } catch { return null; }
  }
  const rowHit = rel.match(/^([^/]+)\/(\.keep-memory|docs\/memory)\/(.+)$/);
  if (rowHit) {
    const row = registryRows().find(r => r.name === rowHit[1] && r.mem === rowHit[2]);
    if (row) {
      const abs = path.resolve(row.root, row.mem, rowHit[3]);
      try { return fs.statSync(abs).isFile() ? abs : null; } catch { return null; }
    }
  }
  const memRel = path.relative(proj.root, proj.memDir).split(path.sep).join('/').replace(/\/$/, '');
  if (memRel && rel.startsWith(`${memRel}/`)) rel = rel.slice(memRel.length + 1);
  else if (rel.startsWith('.keep-memory/')) rel = rel.slice('.keep-memory/'.length);
  const abs = path.resolve(proj.memDir, rel);
  const inside = path.relative(proj.memDir, abs);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return null;
  try { return fs.statSync(abs).isFile() ? abs : null; } catch { return null; }
}

// 指纹必须能在该文件里解析出来：decisions 按 ADR 双解析（普通分区与 `###` 条目各认一遍），
// 与 search 的 unitFingerprint 同一把尺——内容改过则指纹失效，不入账。
function fingerprintExists(abs, fp) {
  const md = readText(abs);
  if (md == null) return false;
  return [false, true].some(adr => searchUnits(md, { adr }).some(u => unitFingerprint(u) === fp));
}

// 从 log 正文解析 hit: 引用并追加记录；返回 { recorded, invalid }。
// 目标不存在或指纹对不上的不入统计（拼错路径/已删文件/内容已改会让死记忆被误判成活记忆），
// 由 cmdLog 回显提示。行号写法不校验行（编辑后行号会漂移），只为兼容旧记录。
export function recordHits(proj, text) {
  const out = [];
  const invalid = [];
  const s = String(text);
  // 两遍解析（F-09）：strict 先扫；宽容版只补 strict 未覆盖的区间
  // （同一 hit: 锚点的宽匹配与 strict 重叠即丢弃——不双计，也不把散文前导变 invalid）
  const strict = [...s.matchAll(HIT_RE)];
  const ranges = strict.map(m => [m.index, m.index + m[0].length]);
  const loose = [...s.matchAll(HIT_RE_SP)]
    .filter(m => !ranges.some(([a, b]) => m.index < b && m.index + m[0].length > a));
  for (const m of [...strict, ...loose]) {
    const file = m[1].replace(/\\/g, '/').replace(/^\.\//, '');
    const ref = m[2] || '';
    const fp = /^[0-9a-f]{10}$/i.test(ref) ? ref.toLowerCase() : null;
    const line = !fp && /^\d+$/.test(ref) ? Number(ref) : null;
    const abs = hitTarget(proj, file);
    if (!abs || (fp && !fingerprintExists(abs, fp))) { invalid.push({ file, ref }); continue; }
    out.push({ date: todayStr(), file, ...(fp ? { fp } : line != null ? { line } : {}) });
  }
  if (out.length) {
    // 读-改-写进尽力而为锁（E2，与 metrics/engine 同契约 F-12）：唯一调用方 cmdLog 已持项目写锁，
    // holdsLock 可重入直接执行；将来若出现无锁调用方，抢不到按「本轮不记」跳过而不是覆盖丢行。
    const wrote = withBestEffortLock(proj.memDir, 'hits', () => {
      const p = hitsPath(proj);
      // 严格读取：append-only 文件读不到时不能当空文件覆盖（丢的是历史命中）。
      // 失败抛 komRead，由 cmdLog 的反馈兜底吞掉——日志写入不受影响。
      const prev = readForRewrite(p) || '';
      writeText(p, `${prev}${out.map(o => JSON.stringify(o)).join('\n')}\n`);
      return true;
    }) === true;
    return { recorded: wrote ? out.length : 0, invalid };
  }
  return { recorded: out.length, invalid };
}

// 近 N 天命中统计：{ total, byFile: [{file,count,last}] }
export function hitStats(proj, days = 30) {
  const raw = readText(hitsPath(proj));
  if (!raw) return { total: 0, byFile: [] };
  const map = new Map();
  let total = 0;
  const today = todayStr();
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || !o.file) continue;
    if (o.date && daysBetween(o.date, today) > days) continue;
    total++;
    if (!map.has(o.file)) map.set(o.file, { file: o.file, count: 0, last: o.date });
    const e = map.get(o.file);
    e.count++;
    if (o.date > e.last) e.last = o.date;
  }
  return { total, byFile: [...map.values()].sort((a, b) => b.count - a.count) };
}

// 冷记忆：记忆层顶层知识文件里，近 N 天零命中且零引擎消费、非必读集、非归档/声明类、体积过门槛
export function coldFiles(proj) {
  const stats = hitStats(proj);
  const hitSet = new Set(stats.byFile.map(x => x.file));
  // 引擎侧消费（engine.jsonl）也算「用过」：search 的 glossary 扩展真的生成备选词并据此重查时，
  // glossary.md 已被引擎读过、且改变了结果——它没被 agent 写 hit:，但不能因此判成死文件。
  // 与 CR-12 的口径一致：不把「展示过」并进来（那是 presented 的事），只并「引擎确实用了」。
  const engine = engineStats(proj);
  for (const e of engine.byFile) hitSet.add(e.file);
  const relPrefix = memRelPrefix(proj);
  let files = [];
  try { files = fs.readdirSync(proj.memDir).filter(f => f.endsWith('.md')).sort(); } catch { return { stats, cold: [], engine }; }
  const cold = [];
  for (const f of files) {
    if (HOT_ALWAYS.has(f)) continue;
    if (NON_KNOWLEDGE.has(f)) continue;
    const p = path.join(proj.memDir, f);
    let sz = 0;
    try { sz = fs.statSync(p).size; } catch { continue; }
    if (sz < COLD_MIN_BYTES) continue;
    const rel = `${relPrefix}${f}`;
    if (hitSet.has(rel) || hitSet.has(f)) continue;
    cold.push({ file: rel, kb: (sz / 1024).toFixed(1) });
  }
  return { stats, cold, engine };
}
