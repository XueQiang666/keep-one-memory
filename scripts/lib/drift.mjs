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
import { doneState, fenceStates, sectionBounds } from './markdown.mjs';
import { findMissLedger } from './reflect-read.mjs';

// 可单独关闭的检查项（drift.skip 的取值面）。新增检查项必须同时进这里与配置说明。
export const DRIFT_CHECKS = ['version', 'misses', 'checked', 'logdone', 'batch'];

// 版本串的扫描面：接力棒里会写「当前水位」的三个分区。换防快照在「下一步」里，
// 靠 SNAPSHOT_PREFIX_RE 单独剔除（历史记录不是现值声明）。
const VERSION_SECTIONS = [/^##\s*当前焦点/, /^##\s*下一步/, /^##\s*备注/];

const LOOPS_FILE = 'open-loops.md';
const VERSION_LINE_RE = /版本\s*v?(\d+\.\d+\.\d+)/;
const PENDING_LINE_RE = /(\d+)\s*条待裁决/;
// 换防快照：tidy/focus 把旧焦点挪进「下一步」时加的前缀，是历史不是现值
const SNAPSHOT_PREFIX_RE = /^（接自焦点/;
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
  const sec = sectionBounds(lines, /^##\s*完成/, fenced);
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
          if (!body || SNAPSHOT_PREFIX_RE.test(body)) continue;
          const m = body.match(VERSION_LINE_RE);
          if (!m || m[1] === want) continue;
          push('version', i, body, `${want}（package.json）`);
        }
      }
    }
  }

  // ② 待裁决条数：接力棒写死的条数 vs 漏检账本实有（复用 findMissLedger，不另算口径）
  if (!skip.has('misses')) {
    const sec = sectionBounds(lines, /^##\s*备注/, fenced);
    if (sec) {
      let pending = null;
      for (let i = sec.start; i < sec.end; i++) {
        if (fenced[i]) continue;
        const body = claimOf(lines[i]);
        if (!body || SNAPSHOT_PREFIX_RE.test(body)) continue;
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
    const sec = sectionBounds(lines, /^##\s*下一步/, fenced);
    if (sec) {
      for (let i = sec.start; i < sec.end; i++) {
        if (fenced[i]) continue;
        const t = lines[i].trim();
        if (!t || SNAPSHOT_PREFIX_RE.test(t) || !doneState(t)) continue;
        push('checked', i, claimOf(t), '应已移出「下一步」或删除（完成的事项勾掉后归档）');
      }
    }
  }

  // ④ 日志已完成：当日日志「## 完成」段写了的条目，仍挂在「下一步」未勾区。
  //    只做同文包含比对（去列表标记后 ≥MIN_BODY_CHARS），不做语义相似——宁可漏报不可误报。
  if (!skip.has('logdone')) {
    const sec = sectionBounds(lines, /^##\s*下一步/, fenced);
    const doneLines = todayDoneLines(proj);
    if (sec && doneLines.length) {
      for (let i = sec.start; i < sec.end; i++) {
        if (fenced[i]) continue;
        const t = lines[i].trim();
        if (!t || SNAPSHOT_PREFIX_RE.test(t) || doneState(t)) continue;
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
    const focusSec = sectionBounds(lines, /^##\s*当前焦点/, fenced);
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
