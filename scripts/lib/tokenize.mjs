// tokenize.mjs — 检索令牌化（纯函数，零依赖）
// 目标：英文标识符不被切碎，中文不依赖词典也能成词（卡 O3-01）。
//   - ASCII 标识符整串保留：kom.mjs / v0.0.29 / src/lib 都算一个词
//   - CJK 连续串切 2-gram，并把整串也作为一个 token
//   - 单字 CJK 不作 token（噪声过大），仍留在 hay 里供 includes 兜底

import { normalize } from './normalize.mjs';

// 一条正则同时扫 ASCII 与 CJK：两遍扫描在 5k 条目上是可见开销（卡 O3-02 的性能预算）
const TOKEN = /[a-z0-9_$.:/#@-]+|[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;

// 带词频的令牌化：BM25 需要真实 tf（重复出现要计数），检索匹配只需要去重后的集合
export function tokenCounts(text) {
  const s = normalize(text);
  const counts = new Map();
  const bump = t => counts.set(t, (counts.get(t) || 0) + 1);
  for (const m of s.matchAll(TOKEN)) {
    const run = m[0];
    // ASCII 分支首字符必 < 128（两个分支互斥，不会把汉字误判）
    if (run.charCodeAt(0) < 128) {
      // 纯标点（"-" "/" "." 等）不算词：这些字符只在标识符内部有意义，
      // 单独成词会把列表符号算进文档长度，反而惩罚带列表的条目（组 14 的 Top3 曾因此错位）
      if (!/[a-z0-9]/.test(run)) continue;
      bump(run); continue;
    }
    if (run.length < 2) continue;
    bump(run);
    for (let i = 0; i + 1 < run.length; i++) bump(run.slice(i, i + 2));
  }
  return counts;
}

export function tokenize(text) {
  return [...tokenCounts(text).keys()];
}
