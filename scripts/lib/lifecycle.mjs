// lifecycle.mjs — 条目生命周期（M9 / D-06 后半，0.0.29）
// 冷判定：「最近 N 天没有被检索展示过」的在效条目。D-06 只做了文件级（recall 落会话标记），
// 这里降到条目级。数据全部来自既有信号区，不新建 sink：
//   presented.jsonl 的 search 行（M2 建的条目级展示账，f+fp 与 search 输出同源）
//   + 正文条目本身（searchUnits 枚举，指纹用同一把 unitFingerprint——否则对不上展示账）。
// 边界（评审档 §6 M9 / §9 反模式，一条都不能破）：
//   ① 只列出「≥N 天无 presented 且未废弃」的条目供 agent 判断；不评分、不排序、不自动处置——
//      冷 ≠ 无用（预防性记忆本就不常被引用），任何按 presented 排记忆价值的做法都是反模式。
//   ② 冷窗口 = lifecycle.coldDays（默认 90），与展示账保留期 presentedKeepDays（默认 90）对齐：
//      窗口内的展示必在账上，「账上没有」与「最近 90 天没展示」等价。coldDays 调大超过账期时，
//      窗口外的展示记录已被裁剪，输出必须注明这个口径差（否则误报冷）。
//   ③ 只扫项目层数据文件：log/ 是轨迹（生命周期归 tidy/merge）、归档是历史（不翻旧账）、
//      全局层恒定注入（presented 不产生区分，评审档 §13.4），都不在条目生命周期范围。
//   ④ 展示账为空时冷判定退化为「从未被展示」口径——必须显式交代，不冒充实数据。
// 零依赖，Node 18+。

import path from 'node:path';

import { PROJECT_FILES, daysBetween, isPlaceholderLine, oneline, readText, todayStr } from './base.mjs';
import { ENTRY_TRUST_STATES, entryTrust, searchUnits, unitFingerprint } from './markdown.mjs';
import { presentedPruneInfo, readPresented } from './presented.mjs';
import { cfgInt } from './config.mjs';
import { appendMetric } from './metrics.mjs';
import { memRelPrefix } from './project.mjs';

// 与 REFLECT_SCAN_FILES 的差异：多 glossary（表格词条也是可被检索展示的条目）。
// 归档与 log 不在此列（见文件头 ③）。
const LIFECYCLE_SCAN_FILES = PROJECT_FILES;

// 展示过的条目：Map('文件名|指纹' → 最近展示 ts)。只认本项目层的展示记录——
// search 行的 items.f 是带前缀的 label（全局/、关联层[..]、其他项目名），同名文件不能跨层互认。
export function presentedEntryMap(proj, rows = null) {
  const list = rows || readPresented(proj, 0);
  const relPrefix = memRelPrefix(proj).toLowerCase();
  const map = new Map();
  let searchRows = 0;
  for (const row of list) {
    if (row.cmd !== 'search') continue;
    searchRows++;
    for (const it of row.items || []) {
      const f = String(it.f || '');
      if (!f.toLowerCase().startsWith(relPrefix)) continue;
      const fp = String(it.fp || '').toLowerCase();
      if (!fp) continue;
      const key = `${path.basename(f).toLowerCase()}|${fp}`;
      const prev = map.get(key);
      const ts = String(row.ts || '');
      if (!prev || ts > prev) map.set(key, ts);
    }
  }
  return { map, searchRows };
}

// 枚举数据文件的检索单元：与 searchMemory 同源（searchUnits + unitFingerprint），
// 否则指纹对不上展示账。decisions.md 必须与 search 同一解析口径传 adr：决策是按
// `### 日期 · 标题` 的整节条目，不用 ADR 会把一条决策拆成标题+每行正文，条数虚高、
// 指纹与 search 展示账、search id 全对不上（B45）。created 取单元正文第一个日期。
// R7-05：snapshot 可选传入（buildReflectSnapshot 的鸭子契约：text/units），与 dup/stale/
// supersede 共享一次解析；不传时走原直读路径（ui 的既有调用零改动）。
export function enumerateEntries(proj, scan = null, snapshot = null) {
  const rows = [];
  let files = 0;
  for (const f of LIFECYCLE_SCAN_FILES) {
    const md = snapshot ? snapshot.text(f) : readText(path.join(proj.memDir, f));
    if (md == null) {
      // 读取失败与「文件不存在」分开计数（CR-009）：快照的 unreadable 只在真错误时为真。
      if (scan && snapshot && snapshot.unreadable(f)) scan.unreadable = (scan.unreadable || 0) + 1;
      continue;
    }
    files++;
    if (scan) scan.files++;
    const units = snapshot ? snapshot.units(f) : searchUnits(md, { adr: f === 'decisions.md' });
    for (const u of units) {
      // 模板示例行（如 glossary 的 `<例：…>`）不是记忆条目：计入生命周期会在每个
      // 新初始化的项目里凭空造出“冷条目”，还会占掉单条查询的前排指纹。
      if (isPlaceholderLine(u.text)) continue;
      if (scan) scan.entries++;
      const dm = u.text.match(/\d{4}-\d{2}-\d{2}/);
      rows.push({
        file: f,
        line: u.start,
        fp: unitFingerprint(u),
        date: dm ? dm[0] : null,
        deprecated: !!u.deprecated,
        trust: entryTrust(u).state,
        text: oneline(u.text).slice(0, 80),
      });
    }
  }
  return { rows, files };
}

// 冷判定主扫描。返回：
//   cold            冷条目（按文件+行号稳定序，不评分不排序）
//   undated         无日期条目数（无法判龄，不计入冷）
//   tooYoung        未满龄条目数
//   presentedHits   已满龄但展示账有记录（不冷）条目数
//   deprecatedCount 已废弃条目数（不参与冷判定）
//   entries / files 扫描量
//   searchRows      展示账条目级（search）行数；0 = 展示账为空（口径退化为「从未被展示」）
//   coldDays / cap  本次生效的阈值
export function scanEntryLifecycle(proj, scan = null, snapshot = null) {
  const coldDays = cfgInt(proj, 'lifecycle.coldDays');
  const cap = cfgInt(proj, 'lifecycle.coldCap');
  // R7-13：files 用实扫计数（只计存在的文件），不再用 LIFECYCLE_SCAN_FILES.length 常量——
  // 记忆层文件缺失时扫描量虚报，与 enumerateEntries 的 scan 桶两个口径并存。
  const { rows, files } = enumerateEntries(proj, scan, snapshot);
  const { map, searchRows } = presentedEntryMap(proj);
  const pruneInfo = presentedPruneInfo(proj);
  const prunedBefore = String(pruneInfo?.droppedBefore || '').slice(0, 10);
  const today = todayStr();
  const cold = [];
  let undated = 0, tooYoung = 0, presentedHits = 0, deprecatedCount = 0, prunedUnknown = 0;
  const trustStates = Object.fromEntries(ENTRY_TRUST_STATES.map(s => [s, 0]));
  for (const r of rows) {
    if (Object.hasOwn(trustStates, r.trust)) trustStates[r.trust]++;
    if (r.deprecated) { deprecatedCount++; continue; }
    if (!r.date) { undated++; continue; }
    const days = daysBetween(r.date, today);
    if (days < coldDays) { tooYoung++; continue; }
    if (map.has(`${r.file.toLowerCase()}|${r.fp}`)) { presentedHits++; continue; }
    if (prunedBefore && r.date <= prunedBefore) { prunedUnknown++; continue; }
    cold.push({ ...r, days });
  }
  return {
    cold, undated, tooYoung, presentedHits, deprecatedCount, prunedUnknown, trustStates,
    entries: rows.length, files,
    searchRows, shown: map.size, coldDays, cap,
    presentedKeepDays: cfgInt(proj, 'budget.presentedKeepDays'),
  };
}

// 冷列表段（主报告用）：有冷条目才列详情；无论是否为零，扫描量行已带计数（M0-b 不变量）。
export function formatLifecycleSection(life) {
  const lines = [];
  const note = life.searchRows
    ? `展示账条目级 ${life.searchRows} 行（命中 ${life.shown} 条）`
    : '展示账条目级 0 行——search 尚无非只读调用，冷判定当前退化为「从未被展示」口径';
  if (!life.cold.length) {
    lines.push(`条目生命周期：冷条目 0（扫描 ${life.files} 文件/${life.entries} 条目；${note}）。`);
    return lines;
  }
  lines.push(`条目生命周期（≥${life.coldDays} 天无检索展示且未废弃，供判断、不评分不排序不处置）：${life.cold.length} 条`
    + `${life.cold.length > life.cap ? `（只列前 ${life.cap}）` : ''}`);
  // SKILL 承诺（L26 / 审计 A5）：coldDays 调大超过展示账保留期时必须注明口径差——
  // 展示账只留 presentedKeepDays 天，「账本里没有展示记录」不等于「从未被展示」
  if (life.presentedKeepDays && life.coldDays > life.presentedKeepDays) {
    lines.push(`  口径差注记：冷阈值 ${life.coldDays} 天 > 展示账保留期 ${life.presentedKeepDays} 天——保留期外的展示记录已按账本轮转裁剪，「无展示记录」不代表「从未被展示」`);
  }
  for (const c of life.cold.slice(0, life.cap)) {
    lines.push(`  - ${c.file}:${c.line}（${c.date}，${c.days} 天前）fp=${c.fp}「${c.text}」`);
  }
  if (life.undated) lines.push(`  无日期条目 ${life.undated} 条：无法判龄，未计入冷判定`);
  if (life.prunedUnknown) lines.push(`  展示账字节裁剪覆盖区间内的 ${life.prunedUnknown} 条：无法证明是否展示过，未计入冷判定`);
  if (life.searchRows && life.presentedHits) {
    lines.push(`  已满龄但展示账有记录 ${life.presentedHits} 条：不算冷`);
  }
  lines.push(`  ↳ 冷 ≠ 无用（${note}）；是否归并 / 废弃 / 保留由 agent 判断，脚本不处置`);
  return lines;
}

// 单条查询（--cold <id>）：id = 指纹（≥6 位前缀）或 `文件名:指纹`。指纹随内容变——
// 对不上时指回 kom search 拿最新 id，而不是报「不存在」（条目可能还在，只是变了）。
export function cmdCold(proj, args) {
  const life = scanEntryLifecycle(proj);
  const query = String(args.positional[0] || '').trim();
  if (!query) {
    const out = [`# kom reflect --cold — 条目生命周期（冷判定：≥${life.coldDays} 天无检索展示且未废弃，${todayStr()}）`];
    out.push(`# 扫描量：${life.files} 文件 / ${life.entries} 条目 · 展示账条目级 ${life.searchRows} 行（命中 ${life.shown} 条）· 冷 ${life.cold.length} · 未满龄 ${life.tooYoung} · 已废弃 ${life.deprecatedCount} · 无日期 ${life.undated}`);
    out.push('# 口径：冷 ≠ 无用（预防性记忆本就不常被引用）；只列出供判断，不评分、不排序、不自动处置');
    if (!life.searchRows) {
      out.push('! 展示账为空：search 尚无非只读调用，「冷」当前等价于「从未被展示」——先 kom search <关键词> 积累展示账再判冷更准');
    }
    if (life.cold.length) {
      out.push(`冷条目 ${life.cold.length} 条${life.cold.length > life.cap ? `（只列前 ${life.cap}，lifecycle.coldCap）` : ''}：`);
      for (const c of life.cold.slice(0, life.cap)) {
        out.push(`  - ${c.file}:${c.line}（${c.date}，${c.days} 天前）fp=${c.fp}「${c.text}」`);
      }
    } else {
      out.push(life.presentedHits
        ? `冷条目 0：满龄条目都有展示记录（${life.presentedHits} 条在账）。`
        : '冷条目 0：当前没有满龄（≥' + life.coldDays + ' 天）且未废弃的条目。');
    }
    if (life.searchRows && life.presentedHits) out.push(`已满龄但展示账有记录 ${life.presentedHits} 条：不算冷`);
    if (life.undated) out.push(`无日期条目 ${life.undated} 条：无法判龄，未计入冷判定`);
    console.log(out.join('\n'));
    try {
      appendMetric(proj, {
        cmd: 'cold', window: life.coldDays, cold: life.cold.length, undated: life.undated,
        entries: life.entries, searchRows: life.searchRows, shown: life.shown,
      });
    } catch { /* 指标落盘失败不阻塞查询 */ }
    return;
  }
  const { rows } = enumerateEntries(proj);
  const { map } = presentedEntryMap(proj);
  const today = todayStr();
  let file = null, fpQuery = query;
  const ci = query.indexOf(':');
  if (ci > 0) {
    file = query.slice(0, ci).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
    const memRel = path.relative(proj.root, proj.memDir).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
    if (memRel && file.startsWith(`${memRel}/`)) file = file.slice(memRel.length + 1);
    fpQuery = query.slice(ci + 1);
  }
  if (fpQuery.length < 6) {
    console.error(`id 至少要 6 位指纹前缀（收到「${query}」）：完整 id 在 kom search 结果的「id：」行`);
    process.exitCode = 1;
    return;
  }
  const hits = rows.filter(r => r.fp.startsWith(fpQuery.toLowerCase()) && (!file || r.file.toLowerCase() === file));
  if (!hits.length) {
    console.error(`id「${query}」未命中任何条目：指纹随内容改变而变，用 kom search <关键词> 取最新 id 再查`);
    process.exitCode = 1;
    return;
  }
  const out = [`# kom reflect --cold ${query} — 条目判定（阈值 ≥${life.coldDays} 天无检索展示）`];
  out.push(`# 扫描量：${life.files} 文件 / ${rows.length} 条目 · 展示账条目级 ${life.searchRows} 行 · 命中 ${life.shown} 条 · 冷 ${life.cold.length}`);
  for (const r of hits) {
    const shownTs = map.get(`${r.file.toLowerCase()}|${r.fp}`);
    const verdict = r.deprecated
      ? '已废弃：不参与冷判定'
      : !r.date
        ? '无法判龄（条目无日期）'
        : `${daysBetween(r.date, today) < life.coldDays
          ? `不冷：创建 ${r.date}，未满 ${life.coldDays} 天`
          : shownTs
            ? `不冷：展示账最近 ${String(shownTs).slice(0, 10)} 有展示`
            : `冷：创建 ${r.date}（${daysBetween(r.date, today)} 天前），展示账无记录`}`;
    out.push(`- ${r.file}:${r.line} fp=${r.fp}${r.date ? `（${r.date}）` : ''}${r.deprecated ? ' [已废弃]' : ''}`);
    out.push(`  判定：${verdict}`);
    out.push(`  「${r.text}」`);
  }
  if (hits.length > 1) out.push(`（${hits.length} 个条目共享该指纹前缀，已全部列出）`);
  out.push('冷 ≠ 无用：预防性记忆本就不常被引用；是否归并/废弃/保留由 agent 判断，脚本不处置。');
  console.log(out.join('\n'));
  // 与 --replay 同类：只读 + 只落指标账（KOM_READ_ONLY 在入口拒收）。
  try {
    appendMetric(proj, {
      cmd: 'cold', window: life.coldDays, cold: life.cold.length, undated: life.undated,
      entries: rows.length, searchRows: life.searchRows, shown: life.shown,
    });
  } catch { /* 指标落盘失败不阻塞查询 */ }
}
