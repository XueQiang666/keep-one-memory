// cross.mjs — 跨项目模式自动发现（L1）
// 动机：`[待提升]` 队列只做「列出」，标记要人手工打——recall.mjs 注释自己承认
// 「提升规则设计了 17 天没人执行」。越用越好用的核心是系统自己发现「这个偏好已在
// 2 个项目出现过」，而不是等谁想起来。
// 边界：只做字面级 2-gram 相似度聚类（不引模型、不引分词），只提名候选；
// 是否够第 3 次复现、该不该提升，仍是 agent 的语义判断。
import path from 'node:path';

import { GLOBAL_HOME, isPlaceholderLine, oneline, readText, stripComments } from './base.mjs';
import { fenceStates } from './markdown.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { registryRows } from './search.mjs';

// Jaccard 相似度下限：2-gram 对改写敏感，0.5 意味着「半数片段重合」——宁多提，人工判
export const CROSS_SIM_MIN = 0.5;
// 已在全局层的条目相似度下限（高于此视为已提升，不再提名）。
// 0.55 是「同一句话的改写」量级（实测：两条意思相同的记忆层提交约定 2-gram 相似度 0.563），
// 比跨项目聚类门槛 0.5 略高，避免把「相近但不同」误当已提升。
export const CROSS_PROMOTED_MIN = 0.55;
// 条目本体最短长度（去标点后）：太短的条目片段重合无意义
export const CROSS_MIN_LEN = 12;

const LIST_RE = /^(?:[-+*]|\d+[.)])\s+/;

// 取条目本体：剥列表标记 / 勾选框 / 日期前缀 / 出处尾注 / [待提升] 标记；废弃条目不参与
function entryBody(line) {
  let t = line.trim();
  if (!LIST_RE.test(t)) return null;
  if (isPlaceholderLine(t)) return null;
  if (t.includes('[已废弃')) return null;
  t = t.replace(LIST_RE, '');
  t = t.replace(/^\[[ xX~]\]\s*/, '');
  t = t.replace(/^\d{4}-\d{2}-\d{2}\s*·?\s*/, '');
  t = t.replace(/\s*·\s*出处：[^·]*$/, '');
  t = t.replace(/\[待提升\]/g, '');
  return oneline(t).trim();
}

// 归一化 + 连续 2 字片段集合（中文无词边界，2-gram 是最朴素的近似）
function grams(text) {
  const norm = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const set = new Set();
  for (let i = 0; i + 1 < norm.length; i++) set.add(norm.slice(i, i + 2));
  return set;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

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

// 返回 [{ projects, sample, members }]：涉及 ≥2 个项目的相似条目簇，按项目数降序
export function findCrossProjectPatterns() {
  const rows = registryRows();
  if (rows.length < 2) return [];
  const entries = [];
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.root)) continue; // 同一项目可能多行登记（worktree 除外）
    seen.add(r.root);
    const memDir = path.join(r.root, r.mem);
    appendEntries(entries, r.name, memDir, 'conventions.md', false);
    appendEntries(entries, r.name, memDir, 'decisions.md', true);
  }
  if (entries.length < 2) return [];

  // 并查集：两两比较建边，连通分量即「同一模式」
  const parent = entries.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra; };
  const pairSim = new Map();
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      if (entries[i].project === entries[j].project) continue; // 同项目内不算跨项目
      const s = jaccard(entries[i].grams, entries[j].grams);
      if (s >= CROSS_SIM_MIN) { union(i, j); pairSim.set(`${i}:${j}`, s); }
    }
  }

  const clusters = new Map();
  entries.forEach((e, i) => {
    const r = find(i);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(e);
  });

  const promoted = globalEntries();
  const result = [];
  for (const members of clusters.values()) {
    const projects = [...new Set(members.map(m => m.project))];
    if (projects.length < 2) continue;
    // 代表文本：取最短的一条（最短通常是最凝练的表述）；sample 只用于展示
    const sample = members.map(m => m.text).sort((a, b) => a.length - b.length)[0];
    // 已提升判定：簇内任一条与全局条目高度相似即跳过（避免反复提名已经进全局层的东西）。
    // 用全部成员而非代表条：代表条是「最短」，未必与全局那条是同一种改写。
    const memberGrams = members.map(m => grams(m.text));
    if (promoted.some(p => memberGrams.some(g => jaccard(g, p.grams) >= CROSS_PROMOTED_MIN))) continue;
    result.push({ projects, sample, members });
  }
  return result.sort((a, b) => b.projects.length - a.projects.length || b.members.length - a.members.length);
}
