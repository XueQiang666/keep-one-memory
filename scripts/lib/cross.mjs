// cross.mjs — 跨项目模式自动发现（L1）
// 动机：`[待提升]` 队列只做「列出」，标记要人手工打——recall.mjs 注释自己承认
// 「提升规则设计了 17 天没人执行」。越用越好用的核心是系统自己发现「这个偏好已在
// 2 个项目出现过」，而不是等谁想起来。
// 边界：只做字面级 2-gram 相似度聚类（不引模型、不引分词），只提名候选；
// 是否够第 3 次复现、该不该提升，仍是 agent 的语义判断。
import path from 'node:path';

import { GLOBAL_HOME, readText, stripComments } from './base.mjs';
import { candidateKey, globalDismissPath, isDismissed, readDismissedAt } from './candidates.mjs';
import { entryBody } from './entries.mjs';
import { fenceStates } from './markdown.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { registryRows } from './search.mjs';
import { grams, jaccard } from './text-sim.mjs';
import { cfgNum } from './config.mjs';

// 跨项目聚类取 related 档（不同措辞表达同一原则；宁多提，人工判）。
// 单点在 config.defaults.json（scope=global）：默认值必须等于 SIMILARITY_TIERS.related，
// 组 78 有断言守住漂移；项目配置不能覆盖它。
export function crossSimMin() {
  return cfgNum(null, 'cross.simMin');
}
// 已在全局层的条目取 rewrite 档（同一句话的改写量级，避免把「相近但不同」误当已提升）。
export function crossPromotedMin() {
  return cfgNum(null, 'cross.promotedMin');
}
// 条目本体最短长度（去标点后）：太短的条目片段重合无意义
export const CROSS_MIN_LEN = 12;

// 归一化 + 连续 2 字片段集合（中文无词边界，2-gram 是最朴素的近似）
// 算法单点在 text-sim.mjs（global-tidy 的并条候选共用；避免 tidy 经 cross 依赖读侧）
export { grams, jaccard } from './text-sim.mjs';

function appendEntries(out, project, memDir, file, decisionsOnly) {
  const md = readText(path.join(memDir, file));
  if (!md) return;
  const lines = stripComments(md).split(/\r?\n/);
  const fence = fenceStates(lines);
  lines.forEach((line, i) => {
    if (fence[i]) return;
    if (decisionsOnly && !/^-\s*决定[：:]/.test(line.trim())) return;
    const body = entryBody(line);
    if (!body || body.length < CROSS_MIN_LEN) return;
    out.push({ project, file, line: i + 1, text: body, grams: grams(body) });
  });
}

// 全局层已有的条目：用于排除「已提升」的重复提名
function globalEntries() {
  const out = [];
  for (const f of GLOBAL_CONTENT_FILES) {
    const md = readText(path.join(GLOBAL_HOME, f));
    if (!md) continue;
    for (const line of stripComments(md).split(/\r?\n/)) {
      const body = entryBody(line);
      if (!body || body.length < CROSS_MIN_LEN) continue;
      out.push({ text: body, grams: grams(body) });
    }
  }
  return out;
}

// 返回 { patterns: [{ projects, sample, members }], scanned: { projects, entries } }
export function findCrossProjectPatterns() {
  const rows = registryRows();
  const scanned = { projects: 0, entries: 0 };
  if (rows.length < 2) return { patterns: [], scanned };
  const entries = [];
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.root)) continue; // 同一项目可能多行登记（worktree 除外）
    seen.add(r.root);
    const memDir = path.join(r.root, r.mem);
    appendEntries(entries, r.name, memDir, 'conventions.md', false);
    appendEntries(entries, r.name, memDir, 'decisions.md', true);
  }
  scanned.projects = seen.size;
  scanned.entries = entries.length;
  if (entries.length < 2) return { patterns: [], scanned };

  // 并查集：两两比较建边，连通分量即「同一模式」
  const parent = entries.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra; };
  const pairSim = new Map();
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      if (entries[i].project === entries[j].project) continue; // 同项目内不算跨项目
      const s = jaccard(entries[i].grams, entries[j].grams);
      if (s >= crossSimMin()) { union(i, j); pairSim.set(`${i}:${j}`, s); }
    }
  }

  const clusters = new Map();
  entries.forEach((e, i) => {
    const r = find(i);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(e);
  });

  const promoted = globalEntries();
  // 全局判噪表：人工否决过的候选不再提名。键 = cross:内容哈希（条目行号会漂移，不能进键）。
  const dismissed = readDismissedAt(globalDismissPath());
  const result = [];
  for (const members of clusters.values()) {
    const projects = [...new Set(members.map(m => m.project))];
    if (projects.length < 2) continue;
    // 代表文本：取最短的一条（最短通常是最凝练的表述）；sample 只用于展示
    const sample = members.map(m => m.text).sort((a, b) => a.length - b.length)[0];
    // 已提升判定：簇内任一条与全局条目高度相似即跳过（避免反复提名已经进全局层的东西）。
    // 用全部成员而非代表条：代表条是「最短」，未必与全局那条是同一种改写。
    const memberGrams = members.map(m => grams(m.text));
    if (promoted.some(p => memberGrams.some(g => jaccard(g, p.grams) >= crossPromotedMin()))) continue;
    const key = candidateKey('cross', sample);
    if (isDismissed(dismissed, key)) continue;
    result.push({ key, projects, sample, members });
  }
  return { patterns: result.sort((a, b) => b.projects.length - a.projects.length || b.members.length - a.members.length), scanned };
}
