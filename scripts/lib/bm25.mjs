// bm25.mjs — 候选条目重排（纯函数，零依赖；卡 O3-02）
//
// 只回答「同样的命中集合里谁先被看到」，不改命中集合本身。
// df / avgdl 在**本次候选集**内统计：检索本来就是一次全量扫描，候选统计不额外读盘，
// 也不需要缓存全量 units；代价是 idf 只在候选之间可比——排序用途下这正是所需的相对量。
//
// 标题权重 ×2：标题 token 的词频按 2 计，但**不计入文档长度**。
// 若把标题 token 也算进 dl，标题命中的条目会同时「变长」而被长度归一反罚——
// 组 14「标题词数优先」的 Top3 就是这么被打乱的。

import { tokenCounts } from './tokenize.mjs';

export const BM25_K1 = 1.2;
export const BM25_B = 0.75;

// unit → { tf: Map, dl }：同一次检索内复用，不落盘、不跨进程
const DOCS = new WeakMap();

function docOf(unit) {
  let doc = DOCS.get(unit);
  if (doc) return doc;
  const body = tokenCounts(unit.text || '');
  const tf = new Map(body);
  let dl = 0;
  for (const n of body.values()) dl += n;
  for (const [t, n] of tokenCounts((unit.headings || []).map(h => h.title).join(' '))) {
    tf.set(t, (tf.get(t) || 0) + n * 2);
  }
  doc = { tf, dl };
  DOCS.set(unit, doc);
  return doc;
}

export function buildIndex(units) {
  const df = new Map();
  let total = 0;
  for (const unit of units) {
    const { tf, dl } = docOf(unit);
    total += dl;
    for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  }
  const n = units.length;
  return { df, n, avgdl: n ? total / n : 0 };
}

export function bm25Score(index, unit, queryTokens) {
  if (!index || !index.n || !queryTokens.length) return 0;
  const { tf, dl } = docOf(unit);
  let score = 0;
  for (const t of queryTokens) {
    const f = tf.get(t) || 0;
    if (!f) continue;
    const d = index.df.get(t) || 0;
    // idf：df 越高越不区分；加 1 保证非负
    const idf = Math.log(1 + (index.n - d + 0.5) / (d + 0.5));
    const norm = index.avgdl ? dl / index.avgdl : 0;
    score += idf * (f * (BM25_K1 + 1)) / (f + BM25_K1 * (1 - BM25_B + BM25_B * norm));
  }
  return score;
}
