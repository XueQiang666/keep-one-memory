// pairwise.mjs — 两两相似度内核（cross 聚类 / global-tidy 并条候选 / bench --pairwise 压测共用）
// 纯计算：不读文件、不取锁、不看配置。O(n²) 是这两处命令的真实成本，
// 压测档直接量这里（文件读取是 O(n)，不随档位改变斜率）。
import { jaccard } from './text-sim.mjs';

// 跨项目聚类：同项目对跳过（同项目内的相似不是「跨项目模式」）；
// 返回连通分量（每个分量是下标数组，顺序与输入一致）。
export function pairwiseClusters(gramsList, projects, simMin) {
  const n = gramsList.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra; };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (projects[i] === projects[j]) continue;
      if (jaccard(gramsList[i], gramsList[j]) >= simMin) union(i, j);
    }
  }
  const clusters = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(i);
  }
  return [...clusters.values()];
}

// 同来源并条候选：两两比较，返回 [{ a, b, sim }]（a < b）。
export function pairwisePairs(gramsList, simMin) {
  const out = [];
  for (let a = 0; a < gramsList.length; a++) {
    for (let b = a + 1; b < gramsList.length; b++) {
      const sim = jaccard(gramsList[a], gramsList[b]);
      if (sim >= simMin) out.push({ a, b, sim });
    }
  }
  return out;
}
