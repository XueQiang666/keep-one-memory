// text-sim.mjs — 字面相似度工具（零依赖）：2-gram 集合与 Jaccard
// 供 cross.mjs（跨项目模式发现）与 global-tidy.mjs（全局并条候选）共用。
// 放在独立模块是为了不让机械瘦身（tidy）经 cross 依赖到读侧 search——
// 分层方向锁：机械瘦身不依赖读侧。

// 归一化 + 连续 2 字片段集合（中文无词边界，2-gram 是最朴素的近似）
export function grams(text) {
  const norm = String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const set = new Set();
  for (let i = 0; i + 1 < norm.length; i++) set.add(norm.slice(i, i + 2));
  return set;
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}
