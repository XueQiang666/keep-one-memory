// drift.mjs — 接力棒对权威状态做漂移检查（RT-4，2026-11-24）
// 只做确定性对账：接力棒里「可机械核对的声明」vs 权威现值，点名双方并给文件行号。
// 不做语义判断、不自动改写——接力棒是人的表达，机械改写会抹掉上下文；报告出来由人决定。
// 误报防护只认结构化句式：版本号、`N 条待裁决`、`- [x]` 勾选、当日日志「完成」段的同文条目。
// 「（接自焦点 …）」开头的换防快照是历史记录不是现值声明，一律跳过；正文里的 ✅ 不作数
// （完成态单点仍是 markdown.mjs 的 doneState，本模块只复用不重写）。
import fs from 'node:fs';
import path from 'node:path';

import { readText, SKILL_DIR, todayStr } from './base.mjs';
import { batchFileInFlight, parseCards } from './batch-state.mjs';
import { cfgList } from './config.mjs';
import { gitRun } from './git.mjs';
import { SECTION_CURRENT_FOCUS_RE, SECTION_DONE_RE, SECTION_NEXT_RE, SECTION_NOTES_RE, doneState, fenceStates, isSnapshot, sectionBounds } from './markdown.mjs';
import { findMissLedger } from './reflect-read.mjs';

// 可单独关闭的检查项（drift.skip 的取值面）。新增检查项必须同时进这里与配置说明。
export const DRIFT_CHECKS = ['version', 'misses', 'checked', 'logdone', 'batch', 'anchors'];

// 版本串的扫描面：接力棒里会写「当前水位」的三个分区。换防快照在「下一步」里，
// 靠 isSnapshot 单独剔除（历史记录不是现值声明）。
const VERSION_SECTIONS = [SECTION_CURRENT_FOCUS_RE, SECTION_NEXT_RE, SECTION_NOTES_RE];

const LOOPS_FILE = 'open-loops.md';
const VERSION_LINE_RE = /版本\s*v?(\d+\.\d+\.\d+)/;
const PENDING_LINE_RE = /(\d+)\s*条待裁决/;
// 条目本体剥壳（与 loops.itemBody 同形，但本模块只用于「同文比对」，不参与归档判重）
const CHECKBOX_PREFIX_RE = /^(?:-|\d+\.)\s*\[(?: |x|X|~)\]\s*/;
// 同文比对的最小长度：太短的条目（如「修 bug」）在日志里出现纯属巧合，不判漂移
const MIN_BODY_CHARS = 6;

function authoritativeVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(SKILL_DIR, 'package.json'), 'utf8'));
    return String(pkg.version || '').trim();
  } catch {
    return '';
  }
}

// 当日日志「## 完成」段的条目文本（无日志返回空数组）
function todayDoneLines(proj) {
  const md = readText(path.join(proj.memDir, 'log', `${todayStr()}.md`));
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const fenced = fenceStates(lines);
  const sec = sectionBounds(lines, SECTION_DONE_RE, fenced);
  if (!sec) return [];
  const out = [];
  for (let i = sec.start; i < sec.end; i++) {
    if (fenced[i]) continue;
    const t = lines[i].trim();
    if (t.startsWith('-') || /^\d+\./.test(t)) out.push(t.replace(CHECKBOX_PREFIX_RE, '').replace(/^(?:-|\d+\.)\s*/, '').trim());
  }
  return out.filter(Boolean);
}

// 收集漂移项：{ check, line, claim, actual }
// claim = 接力棒原文（去掉列表标记，便于整句引述）；actual = 权威现值的人话表述
export function collectDrift(proj, opts = {}) {
  const skip = new Set(opts.skip || cfgList(proj, 'drift.skip'));
  const md = readText(path.join(proj.memDir, LOOPS_FILE));
  const out = { file: LOOPS_FILE, items: [], skipped: [...skip].filter(s => DRIFT_CHECKS.includes(s)) };
  if (!md) return out;
  const lines = md.split(/\r?\n/);
  const fenced = fenceStates(lines);
  const claimOf = (line) => line.trim().replace(CHECKBOX_PREFIX_RE, '').replace(/^(?:-|\d+\.)\s*/, '').trim();
  const push = (check, idx, claim, actual) => out.items.push({ check, line: idx + 1, claim, actual });

  // ① 版本串：扫「当前焦点 / 下一步 / 备注」三段里出现的版本号 vs package.json。
  //    换防快照（`（接自焦点 …）`）是历史记录，剥掉列表标记后再判前缀、逐行剔除。
  if (!skip.has('version')) {
    const want = authoritativeVersion();
    if (want) {
      for (const re of VERSION_SECTIONS) {
        const sec = sectionBounds(lines, re, fenced);
        if (!sec) continue;
        for (let i = sec.start; i < sec.end; i++) {
          if (fenced[i]) continue;
          const body = claimOf(lines[i]);
          if (!body || isSnapshot(body)) continue;
          const m = body.match(VERSION_LINE_RE);
          if (!m || m[1] === want) continue;
          push('version', i, body, `${want}（package.json）`);
        }
      }
    }
  }

  // ② 待裁决条数：接力棒写死的条数 vs 漏检账本实有（复用 findMissLedger，不另算口径）
  if (!skip.has('misses')) {
    const sec = sectionBounds(lines, SECTION_NOTES_RE, fenced);
    if (sec) {
      let pending = null;
      for (let i = sec.start; i < sec.end; i++) {
        if (fenced[i]) continue;
        const body = claimOf(lines[i]);
        if (!body || isSnapshot(body)) continue;
        const m = body.match(PENDING_LINE_RE);
        if (!m) continue;
        if (pending === null) pending = findMissLedger(proj).autoPending;
        const claimN = Number(m[1]);
        if (claimN === pending) continue;
        push('misses', i, body, `${pending} 条待裁决（漏检账本近窗自动账）`);
      }
    }
  }

  // ③ 勾选态：已完成（- [x]）的条目仍留在「下一步」未勾区——卡态落盘了、水位没回写。
  //    完成态判定复用 loops.doneState 单点（B77）：正文里出现 ✅ 不改变判定。
  if (!skip.has('checked')) {
    const sec = sectionBounds(lines, SECTION_NEXT_RE, fenced);
    if (sec) {
      for (let i = sec.start; i < sec.end; i++) {
        if (fenced[i]) continue;
        const t = lines[i].trim();
        if (!t || isSnapshot(t) || !doneState(t)) continue;
        push('checked', i, claimOf(t), '应已移出「下一步」或删除（完成的事项勾掉后归档）');
      }
    }
  }

  // ④ 日志已完成：当日日志「## 完成」段写了的条目，仍挂在「下一步」未勾区。
  //    只做同文包含比对（去列表标记后 ≥MIN_BODY_CHARS），不做语义相似——宁可漏报不可误报。
  if (!skip.has('logdone')) {
    const sec = sectionBounds(lines, SECTION_NEXT_RE, fenced);
    const doneLines = todayDoneLines(proj);
    if (sec && doneLines.length) {
      for (let i = sec.start; i < sec.end; i++) {
        if (fenced[i]) continue;
        const t = lines[i].trim();
        if (!t || isSnapshot(t) || doneState(t)) continue;
        if (!/^(?:-|\d+\.)\s*\[\s*\]/.test(t)) continue;
        const body = claimOf(t);
        if (body.length < MIN_BODY_CHARS) continue;
        if (!doneLines.some(d => d.includes(body))) continue;
        push('logdone', i, body, `当日日志「完成」段已记这条（log/${todayStr()}.md）`);
      }
    }
  }

  // ⑤ 批次卡态：焦点写着「执行 <批次> · <卡>」，但该卡在批次文件里已完成/不在途，或该批次根本不在途。
  //    现有 batchHalfState 只认 .current 那一个文件；这里扫全部自称「进行中」的批次，覆盖换防后遗留的水位。
  if (!skip.has('batch')) {
    const focusSec = sectionBounds(lines, SECTION_CURRENT_FOCUS_RE, fenced);
    let focusLine = -1;
    let focusText = '';
    if (focusSec) {
      for (let i = focusSec.start; i < focusSec.end; i++) {
        if (fenced[i]) continue;
        const t = lines[i].trim();
        if (!t || !/^(?:-|\d+\.)\s*\[\s*\]/.test(t)) continue;
        focusLine = i;
        focusText = claimOf(t);
        break;
      }
    }
    const fm = focusText.match(/执行\s*(\S+)\s*[·:：]\s*(\S+)/);
    if (fm) {
      const [, batchName, cardId] = fm;
      const bDir = path.join(proj.memDir, 'batches');
      let files = [];
      try { files = fs.readdirSync(bDir).filter(f => f.endsWith('.md')); } catch { /* 无批次目录 */ }
      const claimed = files.filter(f => batchFileInFlight(path.join(bDir, f)));
      // 找到该批次文件：文件名含批次名，或头部 `# 批次：<名>`
      const matchFile = claimed.find((f) => {
        if (f.includes(batchName)) return true;
        const head = readText(path.join(bDir, f)) || '';
        return head.split(/\r?\n/).some(l => l.startsWith('# 批次：') && l.includes(batchName));
      });
      if (!matchFile) {
        if (focusLine >= 0) {
          push('batch', focusLine, `执行 ${batchName} · ${cardId}`,
            claimed.length ? `批次 ${batchName} 不在途（在途：${claimed.join('、')}）` : '没有在途批次');
        }
      } else {
        const cards = parseCards((readText(path.join(bDir, matchFile)) || '').split(/\r?\n/));
        const card = cards.find(c => c.id === cardId);
        if (focusLine >= 0 && card && card.mark !== ' ') {
          push('batch', focusLine, `执行 ${batchName} · ${cardId}`,
            `卡 ${cardId} 在 ${matchFile} 里已${card.mark === 'x' ? '完成' : '挂起'}（${card.desc}）`);
        } else if (focusLine >= 0 && !card) {
          push('batch', focusLine, `执行 ${batchName} · ${cardId}`, `${matchFile} 里没有这张卡`);
        }
      }
    }
  }

  out.items.sort((a, b) => a.line - b.line);
  return out;
}

// 一行式摘要（status 与 doctor 共用同一句，避免两处各说一套）
export function formatDriftItem(item, file = LOOPS_FILE) {
  return `接力棒漂移：接力棒原话「${item.claim}」（${file}:${item.line}）≠ 权威现值「${item.actual}」`;
}

// 汇总头（只在有漂移时出现）：数量 + 处置口径
export function formatDriftHead(n) {
  return `接力棒漂移 ${n} 项：接力棒里的声明与权威现值不一致（只报告，不改写；对完再 kom focus 回写）`;
}

// ---------- 决策锚点检查（HM-04）----------
// 决策条目可带一行 `- 锚点：path#symbol, path2`。检查三件事：代码/配置类决策缺锚点、
// 锚点路径失效、锚点文件在条目日期后被提交改过。只提示——热文件会频繁报警，是否废弃由人判断；
// 也不自动推断 diff 属于哪条决策（那需要语义判断，本卡刻意不碰）。
const DECISION_HEAD_RE = /^###\s+(\d{4}-\d{2}-\d{2})\s*(?:[·:：]\s*)?(.*)$/;
const ANCHOR_LINE_RE = /^[-*]\s*锚点\s*[：:]\s*(.+)$/;
const CODE_PATH_RE = /^[A-Za-z0-9_./-]+\.(?:mjs|js|json|ya?ml|ps1|sh|bat|cmd)$/;
const CODE_INLINE_RE = /(?:^|[\s(（])(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.(?:mjs|js|json|ya?ml|ps1|sh|bat|cmd)\b/;
const DEPRECATED_TAG_RE = /\[已废弃/;

function parseDecisions(md) {
  const lines = md.split(/\r?\n/);
  const fenced = fenceStates(lines);
  const out = [];
  let cur = null;
  lines.forEach((line, i) => {
    if (fenced[i]) return;
    const m = line.match(DECISION_HEAD_RE);
    if (m) {
      if (cur) out.push(cur);
      cur = { date: m[1], title: m[2].trim(), body: [], line: i + 1 };
      return;
    }
    if (cur) cur.body.push(line);
  });
  if (cur) out.push(cur);
  return out;
}

function anchorPaths(body) {
  const paths = [];
  for (const line of body) {
    const m = line.match(ANCHOR_LINE_RE);
    if (!m) continue;
    for (const seg of m[1].split(/[,，、]/)) {
      const p = seg.trim().replace(/`/g, '').replace(/#.*$/, '').trim().replace(/\\/g, '/');
      if (p) paths.push(p);
    }
  }
  return [...new Set(paths)];
}

// 代码/配置类判据走反引号里的文件路径（扩展名白名单）与裸路径；URL 因含冒号不会被反引号分支收进，
// 裸路径分支要求以字母开头的多段路径，不会把 `https://` 当锚点要求对象。
function isCodeDecision(body) {
  for (const line of body) {
    for (const t of line.matchAll(/`([^`\n]{2,120})`/g)) {
      if (CODE_PATH_RE.test(t[1].trim())) return true;
    }
    if (CODE_INLINE_RE.test(line)) return true;
  }
  return false;
}

// 一次 git log 拉全量「提交 → 文件」，避免每条决策 spawn 一次 git。
function fileHistory(root, since) {
  const out = gitRun(root, ['log', `--since=${since}`, '--name-only', '--no-merges', '--format=%h|%cs']);
  if (out == null) return null;
  const commits = [];
  let cur = null;
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(/^([0-9a-f]{7,40})\|(\d{4}-\d{2}-\d{2})$/);
    if (m) { cur = { hash: m[1], date: m[2], files: [] }; commits.push(cur); continue; }
    if (cur) cur.files.push(line.trim().replace(/\\/g, '/'));
  }
  return commits;
}

export function collectAnchorDrift(proj) {
  const out = {
    file: 'decisions.md', code: 0, anchored: 0,
    missing: [], stale: [], changed: [], git: undefined,
  };
  const md = readText(path.join(proj.memDir, out.file));
  if (!md) return out;
  const live = parseDecisions(md).filter(d => !DEPRECATED_TAG_RE.test(d.title)
    && !d.body.some(l => DEPRECATED_TAG_RE.test(l)));
  const withAnchors = [];
  for (const d of live) {
    const anchors = anchorPaths(d.body);
    const code = isCodeDecision(d.body);
    if (code) out.code++;
    if (!anchors.length) {
      if (code) out.missing.push({ date: d.date, title: d.title, line: d.line });
      continue;
    }
    out.anchored++;
    withAnchors.push({ d, anchors });
    for (const p of anchors) {
      if (!fs.existsSync(path.join(proj.root, p))) {
        out.stale.push({ date: d.date, title: d.title, path: p, line: d.line });
      }
    }
  }
  if (withAnchors.length) {
    const since = withAnchors.map(x => x.d.date).sort()[0];
    out.git = fileHistory(proj.root, since);
    if (out.git) {
      for (const { d, anchors } of withAnchors) {
        for (const p of anchors) {
          const hit = out.git.find(c => c.date > d.date && c.files.includes(p));
          if (hit) out.changed.push({ date: d.date, title: d.title, path: p, commit: hit.hash, commitDate: hit.date, line: d.line });
        }
      }
    }
  }
  return out;
}

export function formatAnchorReport(r, cap = 5) {
  const lines = [`决策锚点检查：代码/配置类决策 ${r.code} 条 · 带锚点 ${r.anchored} 条 · 缺锚点 ${r.missing.length} 条`];
  const list = (title, items, fmt, max) => {
    if (!items.length) return;
    lines.push(title);
    for (const it of items.slice(0, max)) lines.push(fmt(it));
    if (items.length > max) lines.push(`  …另有 ${items.length - max} 条`);
  };
  list('缺锚点（建议补一行 `- 锚点：<文件路径>`，只提示）：', r.missing,
    it => `  - ${it.date} ${it.title}（decisions.md:${it.line}）`, cap);
  list('锚点失效（路径不存在，可能已改名/删除）：', r.stale,
    it => `  - ${it.date} ${it.title} → ${it.path}`, cap);
  list('锚点后可能被修改（只提示，是否废弃由人判断）：', r.changed,
    it => `  - ${it.date} ${it.title} → ${it.path} 被 ${it.commit}（${it.commitDate}）改过`, 10);
  if (r.git === null) lines.push('非 git 项目：无法检查锚点后的修改（只做了路径存在性检查）');
  if (!r.missing.length && !r.stale.length && !r.changed.length) lines.push('锚点检查无漂移。');
  return lines.join('\n');
}
