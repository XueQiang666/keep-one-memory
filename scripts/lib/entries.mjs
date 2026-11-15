// entries.mjs — 行级条目本体提取（单点）：cross（跨项目模式）与 global-tidy（并条候选）共用。
// 只做机械归一：剥列表标记 / 勾选框 / 日期前缀 / 出处尾注 / [待提升] 标记；
// 占位行、废弃条目、含 <…> 模板占位的行一律不算条目。块级解析（reflect 的 itemBlocks /
// search 的 searchUnits）服务不同结构，各自保留；行级提取从这里取，避免两处各写一种。
import { isPlaceholderLine, oneline } from './base.mjs';

const LIST_RE = /^(?:[-+*]|\d+[.)])\s+/;

export function entryBody(line) {
  let t = String(line).trim();
  if (!LIST_RE.test(t)) return null;
  if (isPlaceholderLine(t)) return null;
  if (t.includes('[已废弃')) return null;
  t = t.replace(LIST_RE, '');
  t = t.replace(/^\[[ xX~]\]\s*/, '');
  t = t.replace(/^\d{4}-\d{2}-\d{2}\s*·?\s*/, '');
  t = t.replace(/\s*·\s*出处：.*$/, '');
  t = t.replace(/\[待提升\]/g, '');
  // 模板占位行（如 `- 背景：<面临什么问题>`）剥掉标签后仍剩「背景」二字，isPlaceholderLine
  // 判不出来；含 <…> 占位符的条目一律不算——真实条目不会用尖括号
  if (/<[^>\n]{2,}>/.test(t)) return null;
  return oneline(t).trim();
}
