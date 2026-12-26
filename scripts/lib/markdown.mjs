// markdown.mjs — Markdown 结构解析：结构契约（单点定义）/ 分区边界 / 顶层条目块 / 取首个未勾项 / 机器标记块
// 从 recall / tidy / memory / registry / search 的重复实现收敛而来；零依赖，Node 18+。

import { NEXT_ITEM_RE, isPlaceholderLine, readText, todayStr } from './base.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// ---------- 结构契约（单点定义）----------
// 分区的「边界」与「标题提取」拆成两条常量。边界认 `##` 后跟任意空白或不跟空白（`##下一步` 也算
// 分区标题，Q2-02 口径统一），但排除 `###` 及更深；允许 Markdown 规定的 ≤3 个前导空格
// （4 空格是代码块）。各模块的标题匹配一律作为 `sectionBounds(lines, /^##\s*<标题>/)` 的入参，
// 边界判定只用本常量——模板格式微调时只有一个改动点，status 计数与瘦身转存不会各认一种。
export const SECTION_BOUNDARY_RE = /^ {0,3}##(?!#)\s*/;
export const SECTION_TITLE_RE = /^ {0,3}##(?!#)[ \t]*(.*)$/;
export const SUBSECTION_LINE_RE = /^###\s+/;
// 常用分区标题匹配（单点定义）：各消费方一律引用这些常量，不手写标题正则。
export const SECTION_CURRENT_FOCUS_RE = /^##\s*当前焦点/m;
export const SECTION_NEXT_RE = /^##\s*下一步/m;
export const SECTION_NOTES_RE = /^##\s*备注/m;
export const SECTION_DONE_RE = /^##\s*完成/m;
export const SECTION_PENDING_RE = /^##\s*悬而未决/m;
export const SECTION_EXPIRED_NEXT_RE = /^##\s*已过期的下一步/m;
export const SECTION_EXPERIENCE_RE = /^##\s*经验/m;
export const SECTION_RESIDUE_RE = /^##\s*闭环残留\s*$/m;
export const ITEM_LINE_RE = NEXT_ITEM_RE;
export const OPEN_CHECKBOX_RE = /^(?:-|\d+\.)\s*\[\s*\]/;
export const DONE_CHECKBOX_RE = /^(?:-|\d+\.)\s*\[x\]/;
export const QUOTE_LINE_RE = /^>/;
export const LAST_UPDATE_RE = /^>\s*最后更新[：:]/;

// 「最后更新」行定位单点（loops / handoff / tidy 共用）：围栏或 HTML 注释里的同名行是示例原文，
// 不是机械维护目标；按当前行集现算围栏状态，splice 之后的调用点也安全。
export function lastUpdateIndex(lines) {
  const fenced = fenceStates(lines);
  return lines.findIndex((l, i) => !fenced[i] && LAST_UPDATE_RE.test(l.trim()));
}

// 日志分区契约（单点）：写入骨架、单日裁剪、摘要注入与反思解析共用同一份标题与匹配规则。
export const LOG_SECTION_RULES = {
  done: { heading: '## 完成', re: SECTION_DONE_RE, label: '完成' },
  handover: { heading: '## 换防', re: /^##\s*换防/m, label: '换防' },
  lesson: { heading: '## 结论 / 踩坑', re: /^##\s*结论/m, label: '结论 / 踩坑' },
  pending: { heading: '## 未竟（同步到 open-loops）', re: /^##\s*未竟/m, label: '未竟' },
};
export const LOG_HEADING_ORDER = ['done', 'handover', 'lesson', 'pending'];
export function logSectionOf(line) {
  for (const key of LOG_HEADING_ORDER) if (LOG_SECTION_RULES[key].re.test(line)) return key;
  return null;
}

// 完成态判定单点（B77）：只认复选框契约——模板规定「完成的事项勾掉或删除」，
// 正文里出现 ✅ 只说明某个交付单元做完了（batch 水位行、交付报告都是这种形态），
// 不代表整条焦点事项已完结。`… W1 ✅ → 下一步 W2 …` 由 setFocus 写成 `- [ ]`，天然判未竟。
// 定义在结构契约层（而不是 loops 写侧）：接力棒漂移检查（drift）等只读消费方要复用它，
// 读侧依赖写侧会把分层方向锁打穿；判定规则与 DONE_CHECKBOX_RE 同处，改一处即全改。
export function doneState(line) {
  return DONE_CHECKBOX_RE.test(String(line).trim());
}

// 换防快照单点：focus --keep-old 把旧焦点留在「下一步」时在行首加的前缀 `（接自焦点 YYYY-MM-DD）`。
// 识别 / 取换防日期 / 剥前缀三件事只在此定义——接力棒写侧（loops）、机械瘦身（tidy）、
// 批次水位解析（batch）与漂移检查（drift）一律引用；与 doneState 同处结构契约层，
// 读侧（drift）不必反向依赖写侧。
//   识别：剥掉列表标记/勾选框后行首是 `（接自焦点…）`（只看前缀，日期另取）；
//   取日期：行内首个带日期的「接自焦点」前缀（intentDueOf 用它兼容行中段的旧写法）；
//   剥前缀：行首可叠多层，每层括号内任意备注一并剥掉（沿用 loops 旧口径）。
const SNAPSHOT_START_RE = /^（接自焦点/;
const SNAPSHOT_DATE_RE = /（接自焦点\s*(\d{4}-\d{2}-\d{2})/;
const SNAPSHOT_STRIP_RE = /^(?:（接自焦点[^）]*）\s*)+/;

// 行首是不是换防快照（调用方先剥掉列表标记/勾选框，或用 isSnapshotLine 处理整行）
export function isSnapshot(text) {
  return SNAPSHOT_START_RE.test(String(text));
}

// 整行判定：剥掉列表标记/勾选框（`- ` / `1. ` / `- [ ] `）后走 isSnapshot（摘要按行识别用）
export function isSnapshotLine(line) {
  return isSnapshot(String(line).trim().replace(/^(?:-|\d+\.)\s*(?:\[[ x~]\]\s*)?/, ''));
}

// 取换防日期（YYYY-MM-DD）；不是快照或无日期返回 null
export function snapshotDate(text) {
  const m = String(text).match(SNAPSHOT_DATE_RE);
  return m ? m[1] : null;
}

// 剥掉行首的「（接自焦点 …）」快照前缀（可叠多层），返回剩余正文
export function stripSnapshotPrefix(text) {
  return String(text).replace(SNAPSHOT_STRIP_RE, '');
}

// 写侧生成快照前缀（形制与上面的识别/取日期/剥前缀同源）
export function snapshotPrefix(date) {
  return `（接自焦点 ${date}）`;
}

// 分区标题文本（`## 下一步` → `下一步`）；非分区行返回 null
export function sectionTitle(line) {
  const m = String(line).match(SECTION_TITLE_RE);
  return m ? m[1].trimEnd().replace(/[ \t]+#+$/, '').trimEnd() : null;
}

function parseHeading(raw) {
  const text = String(raw).trimEnd().replace(/[ \t]+#+$/, '');
  const m = text.match(/^ {0,3}(#{1,6})[ \t]+(.*)$/);
  return m ? { level: m[1].length, title: m[2] } : null;
}

// 分区边界（## 标题定位）：head = 标题行，start = 正文首行，end = 下一个 ## 或文末。
// 第三参 fenced（fenceStates 结果）可选：传入后围栏内的 `##` 不算边界——代码原文里的
// 伪标题不能截短分区，否则围栏后的真实条目整体落在扫描区间外（F1/F4）。
export function sectionBounds(lines, re, fenced = null) {
  const head = lines.findIndex((l, i) => !(fenced && fenced[i]) && re.test(l.trim()));
  if (head === -1) return null;
  let end = lines.length;
  for (let i = head + 1; i < lines.length; i++) {
    if (SECTION_BOUNDARY_RE.test(lines[i]) && !(fenced && fenced[i])) { end = i; break; }
  }
  return { head, start: head + 1, end };
}

// 顶层列表条目 → 行下标组（缩进子行随父）；兼容有序（N. ）与无序（- ）。
// 第三参 fenced 可选：围栏内的 `- [x]` 是示例原文，不是条目起点，不能当块搬走（否则拆散围栏）。
export function itemBlocks(lines, start, end, fenced = null) {
  const out = [];
  for (let i = start; i < end; i++) {
    if (fenced && fenced[i]) continue;
    if (!ITEM_LINE_RE.test(lines[i])) continue;
    const idx = [i];
    let j = i + 1;
    while (j < end && /^\s+\S/.test(lines[j])) { idx.push(j); j++; }
    out.push({ idx, text: idx.map(k => lines[k]).join('\n') });
    i = j - 1;
  }
  return out;
}

// 条目携带的缩进子行是否整块都在围栏外；围栏跨块边界时整块留棒，不拆散代码原文。
export function blockMovesWhole(b, fenced) {
  const last = b.idx[b.idx.length - 1];
  return !(last + 1 < fenced.length && fenced[last + 1]);
}

// 某分区内第一条未勾选项的正文（不含 checkbox 前缀）；无则 null。
// 条目形态兼容有序（N. [ ]）与无序（- [ ]），方括号内允许空白——与 status 的未竟计数共用
// OPEN_CHECKBOX_RE，避免「数出来的」与「管的」各认一种写法。
export function firstOpenItem(lines, sectionRe) {
  const fenced = fenceStates(lines);
  const sec = sectionBounds(lines, sectionRe, fenced);
  if (!sec) return null;
  for (let i = sec.start; i < sec.end; i++) {
    if (fenced[i]) continue;
    const t = lines[i].trim();
    if (OPEN_CHECKBOX_RE.test(t)) return t.replace(OPEN_CHECKBOX_RE, '').trim();
  }
  return null;
}

// 围栏状态推进（search 与 tidy 共用同一套规则，避免两份解析器各认一种边界）：
// ≤3 空格缩进、```/~~~ 至少 3 个；反引号围栏的 info 串不能再含反引号；
// 关闭必须是同字符、长度不短于开启、行尾无其他内容（CommonMark 口径）。
function fenceStep(fence, text, indent = 0) {
  const mark = String(text).match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if (fence) {
    if (mark && mark[1][0] === fence.char && mark[1].length >= fence.length && !mark[2].trim()) return null;
    return fence;
  }
  if (mark && !(mark[1][0] === '`' && mark[2].includes('`'))) {
    return { char: mark[1][0], length: mark[1].length, indent };
  }
  return null;
}

// HTML 注释剥离（逐行推进，comment 供下一行续用）：围栏内不调用——
// 围栏里的注释是代码原文，不是 Markdown 注释。
function stripHtmlComments(raw, comment) {
  let text = '';
  let pos = 0;
  while (pos < raw.length) {
    if (comment) {
      const end = raw.indexOf('-->', pos);
      if (end < 0) break;
      comment = false;
      pos = end + 3;
    } else {
      const start = raw.indexOf('<!--', pos);
      if (start < 0) { text += raw.slice(pos); break; }
      text += raw.slice(pos, start) + ' ';
      comment = true;
      pos = start + 4;
    }
  }
  return { text, comment };
}

// 逐行围栏归属：开闭行与围栏内行均为 true；行内代码、缩进代码块不算围栏。
// 与 searchUnits 一样先剥离 HTML 注释，避免注释里的孤立围栏吞掉后续真实标题。
export function fenceStates(lines) {
  let fence = null;
  let comment = false;
  return lines.map(raw => {
    const was = !!fence;
    let text = raw;
    if (!fence) {
      const stripped = stripHtmlComments(raw, comment);
      text = stripped.text;
      comment = stripped.comment;
    }
    fence = fenceStep(fence, text, fence?.indent ?? 0);
    return was || !!fence;
  });
}

// 「待确认」标记计数单点（UG-08）：recall 的 status 行与 ui 面板共用，禁止各写一套正则。
// 两条排除是实测踩出来的（glossary.md 里描述反思周期的词条把计数顶成 1 条）：
//   1) 围栏与 HTML 注释内的字面量是代码/示例，不是标记（fenceStates 已含注释态）；
//   2) 反引号 span 内是「转述」（`[待确认]` 三个字在讲机制），不是标记；
//   3) 只认条目行（列表 / 有序 / 标题）——正文顺嘴提到不算催办。
const PENDING_ENTRY_RE = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s)/;
export function countPendingMarks(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const fences = fenceStates(lines);
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    if (fences[i]) continue;
    const bare = lines[i].replace(/`[^`]*`/g, '');
    if (!PENDING_ENTRY_RE.test(bare)) continue;
    n += (bare.match(/\[待确认/g) || []).length;
  }
  return n;
}

// 未裁决冲突块的行区间（1-based，闭区间）。git 冲突标记只认行首七字符 + 空白/行尾：
// `<<<<<<< HEAD`、`>>>>>>> branch` 都成立，正文里居中出现的七个尖括号不算。
const CONFLICT_START_RE = /^<{7}(?:\s|$)/;
const CONFLICT_END_RE = /^>{7}(?:\s|$)/;
export function conflictRanges(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  const out = [];
  let from = -1;
  for (let i = 0; i < lines.length; i++) {
    if (from < 0) {
      if (CONFLICT_START_RE.test(lines[i])) from = i + 1;
      continue;
    }
    if (CONFLICT_END_RE.test(lines[i])) { out.push([from, i + 1]); from = -1; }
  }
  if (from > 0) out.push([from, lines.length]);
  return out;
}

// 检索专用解析：不改变上方共享的条目/分区契约。行号始终对应输入原文。
// adr：「### 整节」模式（decisions.md 的 ADR 一条即一节）。
// exp：「经验整节」模式（RC-04）：conventions 的「经验 / 反模式」分区里，一条经验的
//   适用 / 做法 / 边界 / 置信度四段是同级 `-` 行，按行切分会把一条经验拆成 5 个 unit，
//   而 AND 命中判定不跨 unit 累计——「导出目录」在适用段、「rmSync」在做法段，两词永远
//   凑不到同一个 hay 里。四段式的意义就是四个面互相约束，拆开就只剩碎片。
//   只在**分区标题**匹配时生效（判定复用既有的 `经验` 标题识别，不新造分区枚举）。
const EXP_SECTION_RE = /^经验(?:\s*\/|$)/;

// 废弃标记 [已废弃 …] 单点定义：判定用非全局常量；剥离用 stripDeprecatedTags（逐行全剥）。
export const DEPRECATED_TAG_RE = /\[已废弃[^\]\r\n]*\]/;
// 已验证标签 [已验证 YYYY-MM-DD] 单点：entryTrust 与 timeliness 共用同一规范方括号定义。
export const VERIFIED_RE = /\[已验证\s+(\d{4}-\d{2}-\d{2})\]/;
const DEPRECATED_TAG_STRIP_RE = new RegExp(DEPRECATED_TAG_RE.source, 'g');
export function stripDeprecatedTags(text) {
  return String(text).split(/\r?\n/).map(l => l.replace(DEPRECATED_TAG_STRIP_RE, '').trim()).join('\n');
}

export function searchUnits(markdown, { adr = false, exp = false, pitfall = false } = {}) {
  let comment = false, fence = null;
  const rows = String(markdown).split(/\r?\n/).map((raw, i) => {
    let text = raw;
    // 围栏内的 HTML 注释是代码原文，而不是 Markdown 注释。
    if (!fence) {
      const stripped = stripHtmlComments(raw, comment);
      text = stripped.text;
      comment = stripped.comment;
    }
    const wasFence = !!fence;
    const codeIndent = fence?.indent ?? text.match(/^ */)[0].length;
    fence = fenceStep(fence, text, codeIndent);
    const code = wasFence || !!fence;
    const parsedHeading = !code ? parseHeading(text) : null;
    const heading = parsedHeading;
    const list = !code && text.match(/^(\s*)(?:[-+*]|\d+[.)])\s+/);
    return { no: i + 1, text, code, codeIndent, heading: heading ? { level: heading.level, title: heading.title, id: i + 1 } : null,
      indent: list ? list[1].replace(/\t/g, '    ').length : null,
      table: false };
  });
  const cells = text => text.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  for (let i = 1; i < rows.length; i++) {
    const header = rows[i - 1], separator = rows[i];
    const columns = cells(separator.text);
    if (header.code || header.heading || separator.code || !header.text.includes('|') || columns.length < 2 ||
        !columns.every(c => /^:?-{3,}:?$/.test(c)) || cells(header.text).length !== columns.length) continue;
    header.table = separator.table = true;
    separator.separator = true;
    for (let j = i + 1; j < rows.length && !rows[j].code && !rows[j].heading &&
        rows[j].text.includes('|') && cells(rows[j].text).length === columns.length; j++) rows[j].table = true;
  }
  const out = [], chain = [];
  // 未裁决冲突块（RC-06）：`<<<<<<<` 到 `>>>>>>>` 之间是 fork 的两侧表述，不是记忆正文。
  // 标记还在就说明没人裁决过——把两侧都当命中返回，等于把「互相矛盾的两句话」当两条记忆，
  // 而且输出里没有任何标记，读者看不出这是冲突态。未闭合的 `<<<<<<<` 一直算到文件尾：
  // 不能因为少了收尾标记，就让后半份文件变成「正常正文」。
  const conflicts = conflictRanges(markdown);
  const inConflict = no => conflicts.some(([a, b]) => no >= a && no <= b);
  const add = (part, type, headings = chain) => {
    const content = part.filter(r => r.text.trim());
    if (!content.length) return;
    out.push({ type, headings: headings.map(h => ({ ...h })), start: content[0].no,
      end: content.at(-1).no, lines: content.map(r => ({ no: r.no, text: r.text, code: r.code })),
      text: content.map(r => r.text).join('\n'),
      conflict: content.some(r => inConflict(r.no)),
      deprecated: content.some(r => !r.code && DEPRECATED_TAG_RE.test(r.text)) });
  };
  for (let i = 0; i < rows.length;) {
    const row = rows[i];
    if (row.heading) {
      while (chain.length && chain.at(-1).level >= row.heading.level) chain.pop();
      chain.push(row.heading);
      // 整节合并：只有 `###` 级才合并（`##` 是分区本身），且经验模式要求当前处在经验分区内。
      // pitfall：踩坑库文件一条就是一节（`## <ID> <标题>` + 四段字段行），按 `##` 整节合并，
      // 避免 `- 症状 / - 根因 / - 正解` 被拆成各自独立的列表单元导致 AND 跨段失效。
      const mergeExp = exp && row.heading.level === 3 && chain.some(h => EXP_SECTION_RE.test(h.title));
      if (pitfall && row.heading.level === 2) {
        let end = i + 1;
        while (end < rows.length && !(rows[end].heading && rows[end].heading.level <= 2)) end++;
        add(rows.slice(i, end), 'pitfall'); i = end;
      } else if ((adr || mergeExp) && row.heading.level === 3) {
        let end = i + 1;
        while (end < rows.length && !(rows[end].heading && rows[end].heading.level <= 3)) end++;
        add(rows.slice(i, end), adr ? 'adr' : 'exp'); i = end;
      } else { add([row], 'heading'); i++; }
      continue;
    }
    if (!row.text.trim()) { i++; continue; }
    if (row.table) {
      if (!row.separator) add([row], 'table');
      i++; continue;
    }
    let end = i + 1;
    if (row.indent !== null) {
      while (end < rows.length) {
        const next = rows[end];
        if (next.heading || next.table) break;
        if (next.code) {
          if (next.codeIndent <= row.indent) break;
          end++; continue;
        }
        if (!next.text.trim()) {
          let after = end + 1;
          while (after < rows.length && !rows[after].text.trim()) after++;
          const continuation = rows[after];
          if (!continuation || continuation.heading || continuation.table ||
              (continuation.text.match(/^\s*/)[0].replace(/\t/g, '    ').length <= row.indent)) break;
          end = after; continue;
        }
        if (next.text.match(/^\s*/)[0].replace(/\t/g, '    ').length <= row.indent) break;
        end++;
      }
    } else {
      while (end < rows.length && !rows[end].heading && !rows[end].table && rows[end].indent === null &&
          (rows[end].text.trim() || rows[end].code)) end++;
    }
    add(rows.slice(i, end), row.indent !== null ? 'list' : 'paragraph'); i = end;
  }
  return out;
}

// 条目内容指纹（搜索 id / hit 记账共用）：只哈希条目正文，行号漂移不影响；
// 内容一改指纹即变——id 失效是「这行记忆变了」的诚实信号，而不是误报。
export function unitFingerprint(unit) {
  return createHash('md5').update(String(unit?.text ?? ''), 'utf8').digest('hex').slice(0, 10);
}

// ---------- 条目有效期（P1-1 单点）----------
// 语法只有一种：`@YYYY-MM-DD..YYYY-MM-DD`，任一端可省略（`@起..` / `@..止`），闭区间。
// `@` 必须紧邻日期或 `..`，所以 `@someone`、单个 `@..` 不算——宁漏不误报。
// 只认条目内第一处合法区间；代码围栏内不算（围栏里的示例不是记忆本身）。
const VALIDITY_RE = /@(?:(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})?|\.\.(\d{4}-\d{2}-\d{2}))/;

// 真实日历校验：`2026-02-30` 形状合法但不存在，静默当成日期会让 as-of 说谎
export function validDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const [y, m, d] = String(s).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

// 返回 { from, to }（空串 = 该侧开口）；无合法区间返回 null。
// 起晚于止视为写法有误：不猜、不纠正，按无区间处理（宁漏不误报）。
export function unitValidity(unit) {
  const rows = Array.isArray(unit?.lines) && unit.lines.length
    ? unit.lines.filter(r => !r.code)
    : [{ text: String(unit?.text ?? '') }];
  for (const r of rows) {
    const m = String(r.text).match(VALIDITY_RE);
    if (!m) continue;
    const from = m[1] || '';
    const to = m[2] || m[3] || '';
    if (!from && !to) continue;
    if ((from && !validDay(from)) || (to && !validDay(to))) continue;
    if (from && to && from > to) continue;
    return { from, to };
  }
  return null;
}

// ---------- 条目信任状态（entryTrust 单点）----------
// 六态优先级（高 → 低，命中即停）：superseded > expired > candidate > stale > verified > active。
// active 是「未标记」而不是「已验证」——普通条目没有核实证据，绝不冒充 verified。
// notYet（@起..止 起日未到）是正交标记：统一返回 notYet: true；label 在「当前/未标记废弃」位置替换，
// candidate/stale/verified 另附「 · 未生效（起于 …）」，superseded/expired 保持「已废弃」「已过期…」优先字样（spec §5）。
// 与 timeliness 的分工：entryTrust 只认规范方括号 [待确认]/[待验证]/[待核实]（候选）与显式 [待复核]，
// [待提升] 是流程提名不算 candidate；timeliness 的超期提醒保留全角/无括号宽松口径，两者刻意不合并。
export const ENTRY_TRUST_STATES = Object.freeze(['superseded', 'expired', 'candidate', 'stale', 'verified', 'active']);
const EXPIRED_TAG_RE = /\[已过期[^\]\r\n]*\]/;
const CANDIDATE_WORDS = ['待确认', '待验证', '待核实'];
const STALE_TAG_RE = /\[待复核\]/;
const META_PREFIX_RE = /(?:标|写成|记为)\s*$/;
const ENTRY_PREFIX_DATE_RE = /^\s*(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+)?(\d{4}-\d{2}-\d{2})/m;

export function entryTrust(input, opts = {}) {
  const today = opts.today && validDay(opts.today) ? opts.today : todayStr();
  let nonCodeLines, validityUnit;
  if (input && typeof input === 'object' && Array.isArray(input.lines) && input.lines.length) {
    nonCodeLines = input.lines.filter(r => !r.code).map(r => String(r.text ?? ''));
    validityUnit = input;
  } else {
    const raw = typeof input === 'string' ? input
      : input && typeof input === 'object' ? String(input.text ?? '')
        : String(input ?? '');
    const rawLines = raw.split(/\r?\n/);
    const fenced = fenceStates(rawLines);
    let commentOpen = false;
    const rows = rawLines.map((line, i) => {
      let text = line;
      if (!fenced[i]) {
        const c = stripHtmlComments(line, commentOpen);
        text = c.text;
        commentOpen = c.comment;
      }
      return { text, code: fenced[i] };
    });
    nonCodeLines = rows.filter(r => !r.code).map(r => r.text);
    validityUnit = { lines: rows };
  }
  const headingText = stripHtmlComments(String(opts.heading || ''), false).text;
  // 反引号行内代码是「转述 / 示例」，不是本条目的标签标记（与 countPendingMarks 同理）；
  // superseded 仍按非代码行判定（与 searchUnits 的 unit.deprecated 保持同一口径，排序与展示不分叉）。
  const unquotedText = nonCodeLines.map(l => l.replace(/`[^`]*`/g, '')).join('\n');
  const entryDateM = unquotedText.match(ENTRY_PREFIX_DATE_RE);
  const entryDate = entryDateM ? entryDateM[1] : '';
  const validity = unitValidity(validityUnit);
  const notYet = !!(validity && validity.from && validity.from > today);
  const notYetPart = notYet ? `未生效（起于 ${validity.from}）` : '';
  const withNotYet = (label) => (notYetPart ? `${label} · ${notYetPart}` : label);
  const candidateHits = CANDIDATE_WORDS.filter((word) => {
    const re = new RegExp(`\\[${word}\\]`, 'g');
    return unquotedText.split('\n').some(l =>
      [...l.matchAll(re)].some(m => !META_PREFIX_RE.test(l.slice(Math.max(0, m.index - 10), m.index))));
  });
  // 显式信任标签列表（--show 元数据用；与状态判定同源，只收规范方括号标签，按优先级去重）
  const tagList = [];
  const pushTag = (t) => { if (t && !tagList.includes(t)) tagList.push(t); };
  const depTagM = (nonCodeLines.find(l => DEPRECATED_TAG_RE.test(l)) || headingText).match(DEPRECATED_TAG_RE);
  if (depTagM) pushTag(depTagM[0]);
  const expTagM = unquotedText.match(EXPIRED_TAG_RE);
  if (expTagM) pushTag(expTagM[0]);
  for (const word of candidateHits) pushTag(`[${word}]`);
  if (STALE_TAG_RE.test(unquotedText)) pushTag('[待复核]');
  const verTagM = unquotedText.match(VERIFIED_RE);
  if (verTagM) pushTag(verTagM[0]);
  const pack = (state, label, extra = {}) => ({
    state, ...extra, ...(notYet ? { notYet: true } : {}), label, tags: tagList,
  });

  const headingDep = DEPRECATED_TAG_RE.test(headingText);
  if (headingDep || nonCodeLines.some(l => DEPRECATED_TAG_RE.test(l))) {
    const depLine = nonCodeLines.find(l => DEPRECATED_TAG_RE.test(l)) || headingText;
    const byM = depLine.match(/\[已废弃[^\]\r\n]*?(?:→|->)\s*见\s*([^\]\r\n]+?)\s*\]/);
    return pack('superseded', '已废弃', {
      ...(entryDate ? { since: entryDate } : {}),
      ...(byM && byM[1].trim() ? { by: byM[1].trim() } : {}),
    });
  }
  if ((validity && validity.to && validity.to < today) || EXPIRED_TAG_RE.test(unquotedText)) {
    const to = validity?.to || '';
    const since = to || entryDate;
    return pack('expired', to ? `已过期（止于 ${to}）` : '已过期', {
      ...(since ? { since } : {}),
    });
  }
  if (candidateHits.length) return pack('candidate', withNotYet(candidateHits[0]));
  if (STALE_TAG_RE.test(unquotedText)) {
    return pack('stale', withNotYet('待复核'), entryDate ? { since: entryDate } : {});
  }
  const verM = unquotedText.match(VERIFIED_RE);
  if (verM) return pack('verified', withNotYet(`已验证（${verM[1]}）`), { since: verM[1] });
  return pack('active', notYetPart || '当前/未标记废弃');
}

// ---------- supersedes 声明（P1-1 单点）----------
// 条目内独立一行 `supersedes: <id> [<id>…]`；id = 文件名:指纹 或裸指纹。
// 只认 10 位小写 hex（与 unitFingerprint 同长）：写错长度不算声明——宁漏不误报。
const SUPERSEDES_RE = /^ {0,3}(?:(?:[-+*]|\d+[.)])\s+)?supersedes\s*:\s*(.+)$/i;
const SUPERSEDE_ID_RE = /^(?:([^\s:,]+\.md):)?([0-9a-f]{10})$/;

export function supersedesTargets(unit) {
  const rows = Array.isArray(unit?.lines) && unit.lines.length
    ? unit.lines.filter(r => !r.code)
    : [{ text: String(unit?.text ?? '') }];
  const out = [];
  for (const r of rows) {
    const m = String(r.text).match(SUPERSEDES_RE);
    if (!m) continue;
    for (const raw of m[1].split(/[\s,，、;；]+/)) {
      const t = raw.trim();
      if (!t) continue;
      const id = t.match(SUPERSEDE_ID_RE);
      if (id) out.push({ file: id[1] || '', fp: id[2] });
    }
  }
  return out;
}

// 归档幂等标记（内容哈希）：归档写完、主文件没写成（进程被杀 / rename 失败）后重跑时，
// 同一批原文不再追加第二份；原文已在归档里，主文件照常清理。
// 项目层 tidy 与全局层 tidy 共用同一标记形制（单点，防两处各写一种）。
export function archiveMarker(text, nonce = '') {
  const normalized = String(text).replace(/\r\n?/g, '\n');
  return `<!-- kom-tidy:${createHash('md5').update(normalized, 'utf8').digest('hex').slice(0, 10)}${nonce ? `-${nonce}` : ''} -->`;
}

export function archiveHasMarker(markdown, marker) {
  return String(markdown || '').split(/\r?\n/).some(line => line.trim() === marker);
}

export function collapseBlankOutsideFences(text, eol = '\n') {
  const lines = String(text || '').split(/\r?\n/);
  const fenced = fenceStates(lines);
  const out = [];
  let blanks = 0;
  for (let i = 0; i < lines.length; i++) {
    if (fenced[i]) {
      out.push(lines[i]);
      blanks = 0;
      continue;
    }
    if (!lines[i].trim()) {
      blanks++;
      if (blanks <= 2) out.push(lines[i]);
      continue;
    }
    blanks = 0;
    out.push(lines[i]);
  }
  return out.join(eol);
}

// 机器标记块（`<!-- xxx:start -->` … `<!-- xxx:end -->`）在行数组中的边界；
// 缺失或倒序返回 null。块外的人写行不参与。
export function markerBlock(lines, startToken, endToken) {
  const start = lines.findIndex(l => l.includes(startToken));
  const end = lines.findIndex(l => l.includes(endToken));
  if (start === -1 || end === -1 || end < start) return null;
  return { start, end };
}

// ---------- glossary 词条解析（公共单点：search 扩展与 reflect 补词共用） ----------

// 词条来源：项目层 glossary.md 的数据表格行；模板占位行（<…>）与围栏内行不算，去重后上限 200。
export function glossaryTerms(proj) {
  if (!proj) return [];
  const md = readText(path.join(proj.memDir, 'glossary.md'));
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  const out = [];
  const seen = new Set();
  for (let i = 0; i < lines.length && out.length < 200; i++) {
    if (fence[i]) continue;
    const line = lines[i].trim();
    if (!line.startsWith('|') || /^\|[\s:|-]+\|\s*$/.test(line)) continue;
    const term = (line.split('|')[1] || '').trim();
    if (!term || term === '术语' || isPlaceholderLine(term)) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

// F-25：glossary「已收录」口径 = 术语名（表格首列）+ 含义单元格里的〔别名：…〕。
// 定义正文里偶然出现的词不算收录——否则短词（如 log）会被永久抑制，永远进不了缺词候选。
// 与上面的 glossaryTerms 分开：那个是检索扩展用的词条表，这个只回答「这个词收没收录」。
export function glossaryCollectedTerms(proj) {
  if (!proj) return new Set();
  const md = readText(path.join(proj.memDir, 'glossary.md'));
  if (!md) return new Set();
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  const out = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (fence[i]) continue;
    const line = lines[i].trim();
    if (!line.startsWith('|') || /^\|[\s:|-]+\|\s*$/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map(c => c.trim());
    const term = cells[0] || '';
    if (term && term !== '术语' && !isPlaceholderLine(term)) out.add(term.toLowerCase());
    for (const c of cells.slice(1)) {
      for (const m of c.matchAll(/〔别名：([^〕]+)〕/g)) {
        for (const a of m[1].split(/[、,，]/)) {
          const v = a.trim();
          if (v) out.add(v.toLowerCase());
        }
      }
    }
  }
  return out;
}
