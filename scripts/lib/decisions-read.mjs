// decisions-read.mjs — 决策条目的只读解析（recall 最近决策注入 / INDEX 派生 / drift 锚点共用）。
// 只认 `### YYYY-MM-DD · 标题` 整节条目；[已废弃] 条目标记 deprecated；别名行 `别名：a、b、c`。
import { fenceStates } from './markdown.mjs';

export const DECISION_HEAD_RE = /^###\s+(\d{4}-\d{2}-\d{2})\s*(?:[·:：]\s*)?(.*)$/;
export const DECISION_DEPRECATED_RE = /\[已废弃/;
const ALIAS_LINE_RE = /^\s*别名\s*[：:]\s*(.+)$/;

export function parseDecisions(md) {
  const lines = String(md || '').split(/\r?\n/);
  const fenced = fenceStates(lines);
  const out = [];
  let cur = null;
  const push = () => {
    if (!cur) return;
    cur.deprecated = DECISION_DEPRECATED_RE.test(cur.title) || cur.body.some(l => DECISION_DEPRECATED_RE.test(l));
    out.push(cur);
    cur = null;
  };
  lines.forEach((line, i) => {
    if (fenced[i]) return;
    const m = line.match(DECISION_HEAD_RE);
    if (m) {
      push();
      cur = { date: m[1], title: m[2].trim(), body: [], line: i + 1, aliases: [], deprecated: false };
      return;
    }
    // 决策条目到下一个 1–3 级标题即收尾：后面的 `## 备注` / 非决策 `###` 小节不能并进最后一条
    if (/^#{1,3}\s/.test(line)) {
      push();
      return;
    }
    if (!cur) return;
    cur.body.push(line);
    const a = line.match(ALIAS_LINE_RE);
    if (a) {
      for (const seg of a[1].split(/[、,，;；]/)) {
        const t = seg.trim().replace(/^`+|`+$/g, '').trim();
        if (t) cur.aliases.push(t);
      }
    }
  });
  push();
  return out;
}

// 活决策（排除 [已废弃] 标题或正文标记）
export function liveDecisions(md) {
  return parseDecisions(md).filter(d => !d.deprecated);
}

// 按日期新→旧（同日保持文件顺序：decisions.md 新条目通常在上）
export function sortDecisionsRecent(decs) {
  return decs
    .map((d, i) => ({ d, i }))
    .sort((a, b) => (b.d.date.localeCompare(a.d.date)) || (a.i - b.i))
    .map(x => x.d);
}

// 开场注入的单条标题窗口：压成一行、截断加省略号
export function clipDecisionTitle(title, max = 36) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}
