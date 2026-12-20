// decisions-index.mjs — INDEX「按问题找决策」从 decisions.md 自动派生（卡 03 B）。
// 写侧：只由 kom tidy 调用；只改 INDEX 的这一分区，不动 decisions.md 正文与 INDEX 其它分区。
// 幂等：内容没变不写盘；首次刷新会把该分区的手写段落替换为带标记的派生块（替代手写入口）。
import path from 'node:path';

import { eolOf, readText, writeText } from './base.mjs';
import { fenceStates } from './markdown.mjs';
import { liveDecisions, sortDecisionsRecent } from './decisions-read.mjs';

export const DECISION_INDEX_START = '<!-- kom:decisions-index:start -->';
export const DECISION_INDEX_END = '<!-- kom:decisions-index:end -->';
export const DECISION_INDEX_HEADING = '按问题找决策';
const HEADING_RE = new RegExp(`^###\\s*${DECISION_INDEX_HEADING}\\s*$`);

function searchTerm(d) {
  if (d.aliases && d.aliases.length) return d.aliases[0];
  const t = String(d.title || '').replace(/[`*_~]/g, '').trim();
  return t.length > 20 ? t.slice(0, 20) : t;
}

export function decisionIndexBlock(decs, eol = '\n') {
  const lines = [DECISION_INDEX_START];
  if (!decs.length) {
    lines.push('[decisions.md](decisions.md) 暂无活决策；新增后 `kom tidy` 自动刷新。');
  } else {
    lines.push(`[decisions.md](decisions.md) ${decs.length} 条活决策（自动派生；改 decisions 后 \`kom tidy\` 刷新，按主题搜比通读快）：`);
    lines.push('');
    for (const d of decs) {
      const alias = d.aliases.length ? `（别名：${d.aliases.join('、')}）` : '';
      lines.push(`- ${d.date} · ${d.title} — \`kom search ${searchTerm(d)}\`${alias}`);
    }
  }
  lines.push(DECISION_INDEX_END);
  return lines.join(eol);
}

function trimTrailingBlanks(lines) {
  const out = [...lines];
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
}

// 返回 null = INDEX.md 不存在；否则 { changed, count, dryRun? }
export function refreshDecisionIndex(proj, opts = {}) {
  const idxFile = path.join(proj.memDir, 'INDEX.md');
  const md = readText(idxFile);
  if (!md) return null;
  const decMd = readText(path.join(proj.memDir, 'decisions.md')) || '';
  const decs = sortDecisionsRecent(liveDecisions(decMd));
  const eol = eolOf(md);
  const lines = md.split(/\r?\n/);
  const fenced = fenceStates(lines);
  const block = decisionIndexBlock(decs, eol).split(eol);
  let next = null;

  const start = lines.findIndex((l, i) => !fenced[i] && l.includes(DECISION_INDEX_START));
  if (start !== -1) {
    let end = lines.findIndex((l, i) => i > start && !fenced[i] && l.includes(DECISION_INDEX_END));
    if (end === -1) {
      // 只有起始标记：吃到下一个标题或文末，避免把半截标记留成孤岛
      end = lines.length - 1;
      for (let i = start + 1; i < lines.length; i++) {
        if (!fenced[i] && /^#{2,3}\s/.test(lines[i])) { end = i - 1; break; }
      }
    }
    next = [...lines.slice(0, start), ...block, ...lines.slice(end + 1)];
  } else {
    const head = lines.findIndex((l, i) => !fenced[i] && HEADING_RE.test(l.trim()));
    if (head !== -1) {
      let end = lines.length;
      for (let i = head + 1; i < lines.length; i++) {
        if (!fenced[i] && /^#{2,3}\s/.test(lines[i])) { end = i; break; }
      }
      const tail = lines.slice(end);
      next = trimTrailingBlanks([...lines.slice(0, head + 1), '', ...block, ...(tail.length ? ['', ...tail] : [])]);
    } else {
      if (!decs.length) return { changed: false, count: 0 };
      // 新项目：挂到「## 记忆导航」分区末尾；没有该分区就追加到文末
      const nav = lines.findIndex((l, i) => !fenced[i] && /^##\s*记忆导航\s*$/.test(l.trim()));
      let at = lines.length;
      if (nav !== -1) {
        for (let i = nav + 1; i < lines.length; i++) {
          if (!fenced[i] && /^##\s/.test(lines[i])) { at = i; break; }
        }
      }
      const floor = nav === -1 ? 0 : nav + 1;
      while (at > floor && !lines[at - 1].trim()) at--;
      const tail = lines.slice(at);
      next = trimTrailingBlanks([
        ...lines.slice(0, at), '', `### ${DECISION_INDEX_HEADING}`, '', ...block,
        ...(tail.length ? ['', ...tail] : []),
      ]);
    }
  }

  const out = `${trimTrailingBlanks(next).join(eol)}${eol}`;
  if (out === md) return { changed: false, count: decs.length };
  if (!opts.dryRun) writeText(idxFile, out);
  return { changed: true, count: decs.length, dryRun: !!opts.dryRun };
}
