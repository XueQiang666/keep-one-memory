// log-append.mjs — 当日日志追加写的低层模块（focus / tidy / batch / reflect 共用）
// 从 loops.mjs 抽出：tidy 需要追加日志（头部叙事转存），loops 需要调用 tidy 的写入时
// 全量机械瘦身——appendLog 留在 loops 会形成 loops ↔ tidy 循环依赖。

import path from 'node:path';

import { eolOf, escapeRe, exists, info, readForRewrite, todayStr, warn, writeText } from './base.mjs';
import { fenceStates, LOG_HEADING_ORDER, LOG_SECTION_RULES, SECTION_BOUNDARY_RE, sectionBounds } from './markdown.mjs';
import { markWriter } from './memory.mjs';
import { headShort } from './git.mjs';

export const LOG_HEADINGS = LOG_HEADING_ORDER.map(k => LOG_SECTION_RULES[k].heading);

export const LOG_SKELETON = (date) => `# ${date} 工作日志

${LOG_SECTION_RULES.done.heading}

${LOG_SECTION_RULES.handover.heading}

${LOG_SECTION_RULES.lesson.heading}

${LOG_SECTION_RULES.pending.heading}
`;

// 向当日日志的指定分区追加一条（batch close 等内部复用）
export function appendLog(proj, heading, entry, writerCmd = null) {
  const file = path.join(proj.memDir, 'log', `${todayStr()}.md`);
  if (!exists(file)) {
    writeText(file, LOG_SKELETON(todayStr()));
  }
  // 严格读取（F-23）：exists→read 窗口被删/权限异常时给 komRead 中文收口，不再抛英文堆栈
  const rawLog = readForRewrite(file) || '';
  const eol = eolOf(rawLog);
  const lines = rawLog.split(/\r?\n/);
  // 围栏里的 `## 完成` / 空行是示例原文：围栏内的伪标题不算分区边界，
  // 分区重写也不能把围栏内的空行当尾部空行删掉。
  const headingRe = new RegExp(`^${escapeRe(heading)}\\s*$`);
  let fenced = fenceStates(lines);
  let sec = sectionBounds(lines, headingRe, fenced);
  let headIdx = sec ? sec.head : -1;
  let nextIdx = sec ? sec.end : lines.length;
  if (headIdx === -1) {
    // 分区标题被手工改坏/删除时自愈补回，而不是让此后所有写入永久失败；
    // 补回位置按骨架顺序（插在骨架序靠后的第一个分区之前），没有更靠后的就补在文末
    const want = LOG_HEADINGS.indexOf(heading);
    let insertAt = lines.length;
    if (want !== -1) {
      for (let i = 0; i < lines.length; i++) {
        if (fenced[i] || !SECTION_BOUNDARY_RE.test(lines[i].trim())) continue;
        if (LOG_HEADINGS.indexOf(lines[i].trim()) > want) { insertAt = i; break; }
      }
    }
    const atEnd = insertAt >= lines.length;
    lines.splice(insertAt, 0, heading, '');
    fenced = fenceStates(lines);
    sec = sectionBounds(lines, headingRe, fenced);
    // 旧模板日志没有「换防」分区（UG-02 才加）：升级后首次换防补回是版本差异，不是有人改坏标题。
    // 只在其余骨架分区都在位时才这么判；别的分区缺失仍按手工改动提示。
    const othersInPlace = LOG_HEADINGS.every(h => h === heading || lines.some((l, i) => !fenced[i] && l.trim() === h));
    if (heading === LOG_SECTION_RULES.handover.heading && othersInPlace) {
      info('日志是旧模板（没有「换防」分区），已按现行骨架补回——升级后的正常现象，无需处理');
    } else {
      warn(`日志缺分区 ${heading}，已补回${atEnd ? '（文末）' : ''}——标题可能被手工改动过`);
    }
    headIdx = sec ? sec.head : insertAt;
    nextIdx = sec ? sec.end : lines.length;
  }
  // 收集分区内已有条目，丢弃尾部空行，再以统一格式重写该区间；围栏内行（含空行）原样保留
  const items = [];
  for (let i = headIdx + 1; i < nextIdx; i++) {
    if (fenced[i] || lines[i].trim()) items.push(lines[i]);
  }
  items.push(entry);
  // 写入基线锚点（HM-04）：子行缩进随父条目，tidy 搬移与 drift 的「完成」段同文比对只认父行，
  // 不受影响。非 git / 无提交时省略该行，不报错。
  const base = headShort(proj.root);
  if (base) items.push(`  commit:${base}`);
  const rebuilt = [...items];
  if (nextIdx < lines.length) rebuilt.push(''); // 与下一个分区之间留一个空行
  lines.splice(headIdx + 1, nextIdx - headIdx - 1, ...rebuilt);
  const out = lines.join(eol);
  writeText(file, out.endsWith('\n') ? out : `${out}${eol}`);
  if (writerCmd) markWriter(proj, writerCmd, 'memory');
  return file;
}
