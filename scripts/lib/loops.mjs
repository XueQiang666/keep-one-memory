// loops.mjs — 接力棒写侧：focus 与 log
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import path from 'node:path';

import { eolOf, envError, info, isPlaceholderLine, nowTime, ok, oneline, readText, todayStr, userError, warn, writeText } from './base.mjs';
import { debugDegraded } from './diagnostics.mjs';
import { lockForCommand } from './lock.mjs';
import { DONE_CHECKBOX_RE, QUOTE_LINE_RE, SECTION_CURRENT_FOCUS_RE, SECTION_NEXT_RE, doneState, fenceStates, lastUpdateIndex, sectionBounds, snapshotPrefix, stripSnapshotPrefix } from './markdown.mjs';
import { LOOPS_SLICE, assertVersionForWrite, freshVerNote, logSliceTarget, markWriter, memVersion, noteVer, parallelSessionSuspected, readLastVerInfo } from './memory.mjs';
import { requireProject } from './project.mjs';
import { touchActivity } from './registry.mjs';
import { recordHits } from './hits.mjs';
import { cleanupFlushedPending } from './capture.mjs';
import { appendMetric, lastMetric } from './metrics.mjs';
import { readPresented, usedFilesFromText } from './presented.mjs';
import { lessonGap } from './wrapup.mjs';
import { tidyDays } from './loops-rotate.mjs';
import { appendLog, LOG_HEADINGS, LOG_SKELETON } from './log-append.mjs';
import { summarizeWriteTidy, tidyOnWrite } from './tidy.mjs';
import { cfgInt } from './config.mjs';
import {
  redactSecretSegments, redactSecrets, scanSecretSegments, secretRedactedMessage, secretRejectMessage,
} from './defense.mjs';

export { appendLog, LOG_HEADINGS, LOG_SKELETON };

// ---------- 焦点（open-loops 当前焦点）----------

// 把 open-loops「当前焦点」分区整体替换为单行条目（机械保底：接力棒永远只有一行焦点）。
// opts.quiet：batch 内部流转（start/done/close）置真——正常接力不触发并行告警、不归档旧焦点
// （batch 文件本身就是流转真相，归档只会堆噪音）；手工换焦点（focus/log --focus）按换防三态
// 处理旧焦点：默认进当日 log「换防」区，--keep-old 以快照留「下一步」，--done/完成态进「完成」。
// 接力棒是否可写：返回 null 表示就绪，否则返回中文原因。
// 批次流转与 focus 用它做写前检查——焦点水位是批次契约的一部分，静默跳过会让
// 「卡片完成但焦点没推进」以退出码 0 混过去（B-04）。
export function setFocusReady(proj) {
  const md = readText(path.join(proj.memDir, 'open-loops.md'));
  if (!md) return 'open-loops.md 不存在';
  if (!SECTION_CURRENT_FOCUS_RE.test(md)) return 'open-loops.md 中找不到「## 当前焦点」分区';
  return null;
}

// 条目本体（归档与判重同尺）：剥列表标记/勾选框/「（接自焦点 …）」快照前缀、尾部日期与显式到期标记。
// 两边同尺后做整条相等比较——子串相等不等于同一条（CR-1）。
function itemBody(text) {
  let body = stripSnapshotPrefix(String(text).trim()
    .replace(/^(?:-|\d+\.)\s*\[(?: |x|X|~)\]\s*/, '')
    .replace(/^(?:-|\d+\.)\s+/, ''));
  // 尾部可能同时带日期与 due 标记，循环剥到底，保证判重同尺
  for (;;) {
    const next = body.replace(/\s*(?:（\d{4}-\d{2}-\d{2}）|\(due:\d{4}-\d{2}-\d{2}\))\s*$/, '');
    if (next === body) break;
    body = next;
  }
  return body.trim();
}

// 多行旧焦点（焦点区带围栏）的子行：整体平移到至少两格缩进，挂在首行下——子行随父转存，
// 围栏不被块边界拆散。整体平移、不逐行补齐：逐行补齐会改变围栏内代码的相对缩进。平移基准取
// 开栏行的缩进（块以围栏开头时），否则取非空行的最小缩进；基准已够两格就原样保留。
function indentSubLines(rest, want = 2) {
  const lead = rest.find(l => l.trim()) || '';
  const base = /^ {0,3}(?:`{3,}|~{3,})/.test(lead)
    ? lead.match(/^\s*/)[0].length
    : Math.min(...rest.filter(l => l.trim()).map(l => l.match(/^\s*/)[0].length));
  const shift = Math.max(0, want - base);
  return rest.map(l => (shift && l.trim() ? `${' '.repeat(shift)}${l}` : l));
}

// 回显只带首行：多行旧焦点的子行（围栏 / 缩进附文）照常落盘随附，不把整段代码打进命令输出。
function brief(text) {
  const [first, ...rest] = String(text).split(/\r?\n/).filter(l => l.trim());
  return rest.length ? `${first}（另 ${rest.length} 行随附）` : first;
}

function runWriteTidy(proj, opts) {
  try { return tidyOnWrite(proj, opts); }
  catch (e) { return { errors: [{ axis: 'write-tidy', error: e }], touchedLoops: false }; }
}

function reportWriteTidy(res) {
  if (!res) return;
  if (res.errors?.length) {
    const seen = new Set();
    for (const er of res.errors) {
      const msg = String(er.error?.message || er.error || '');
      if (seen.has(msg)) continue;
      seen.add(msg);
      warn(`写入时转存失败：${msg}（主写入已落盘、未回滚；下次写入或 kom tidy 会重试）`);
    }
  }
  const line = summarizeWriteTidy(res);
  if (line) ok(line);
}

// 普通 log 的写前对账只比当日日志分片：若接力棒分片在读取后被外部改过（他机同步 / 直改），
// 本次写入不能顺手瘦身接力棒——否则外部改动会被静默吞进归档，且续写分片会让后续 log --focus 被喂平。
function batonSliceChangedSinceRead(proj) {
  const info = readLastVerInfo(proj);
  if (!info?.slices || typeof info.slices[LOOPS_SLICE] !== 'string') return false;
  const cur = memVersion(proj, { fresh: true });
  const now = typeof cur.slices?.[LOOPS_SLICE] === 'string' ? cur.slices[LOOPS_SLICE] : 'absent';
  return now !== info.slices[LOOPS_SLICE];
}

// 完成态判定单点（B77）在 markdown.mjs（结构契约层）定义，此处 re-export 保持旧调用点不变：
// 读侧模块（drift）复用同一把尺，不必依赖写侧 loops.mjs。改判定规则仍只有一处。
export { doneState } from './markdown.mjs';

// 旧模板留下的引导行 → 现行模板对应行。旧默认是「换焦点时把未完成的旧焦点挪到下一步」，与现行默认
// （进当日 log「换防」）相反，而引导行随接力棒每次开场注入——不迁，存量项目的代理读到的就是
// 与工具行为相反的说明。只认整行精确匹配，用户改写过的引导行不动；替换行必须与
// templates/project/open-loops.md 逐字一致（自测组守着，模板改了映射没跟上即红）。
export const GUIDE_LINE_MIGRATION = [
  ['> 换焦点时把未完成的旧焦点挪到「下一步」。',
    '> 换焦点时旧焦点默认进当日 log「换防」（--keep-old 以换防快照留在「下一步」，--done 或完成态进「完成」）。'],
  ['> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；换焦点时把未完成的旧焦点挪到「下一步」。',
    '> 只保留一行，由 `kom focus` / `kom log --focus` 机械维护；旧焦点默认进当日 log「换防」（--keep-old 留下一步，--done 进完成）。'],
];
function migrateGuideLines(lines, fenced) {
  let changed = 0;
  for (let i = 0; i < lines.length; i++) {
    if (fenced[i]) continue;
    const hit = GUIDE_LINE_MIGRATION.find(([from]) => lines[i].trimEnd() === from);
    if (!hit) continue;
    lines[i] = hit[1];
    changed++;
  }
  return changed;
}

export function setFocus(proj, text, opts = {}) {
  const trimmed = oneline(text);
  if (!trimmed) throw userError('焦点不能为空：kom focus "一句话" / kom log "摘要" --focus "一句话"');
  // 进水口告警（不拦截）：焦点一行=在哪+干什么；交付报告式焦点每次换防都会整段搬进 log/下一步，
  // 是接力棒超重的头号来源——机械瘦身（tidy）只能事后搬走，源头克制靠这条提示
  if (trimmed.length > 160) {
    warn(`焦点 ${trimmed.length} 字符偏长：一行说清「在哪+干什么+下一步」，交付细节留给当日 log/CHANGELOG/权威文档`);
  }
  const file = path.join(proj.memDir, 'open-loops.md');
  const md = readText(file);
  if (!md) {
    warn('open-loops.md 不存在，跳过焦点刷新');
    return false;
  }
  // 抢焦点告警：原焦点疑似并行会话的在途卡（「执行 …」且刚刷新 / 另一进程在场）时，替换前先提示
  const sus = opts.quiet ? null : parallelSessionSuspected(proj);
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const fenced = fenceStates(lines);
  // 旧口径引导行趁这次写入顺手迁走；批次内部流转（quiet）只动焦点，不碰别的行
  const guidesMigrated = opts.quiet ? 0 : migrateGuideLines(lines, fenced);
  const focusSec = sectionBounds(lines, SECTION_CURRENT_FOCUS_RE, fenced);
  const headIdx = focusSec ? focusSec.head : -1;
  if (headIdx === -1) {
    warn('open-loops.md 中找不到「## 当前焦点」分区，跳过焦点刷新');
    return false;
  }
  const nextIdx = focusSec ? focusSec.end : lines.length;
  // 旧焦点归档：手工换焦点时，焦点区内所有非空、非引导（>）行——不拘 checkbox/子条目/散文
  // 形态——都要有个去处，绝不静默蒸发（审计 D2）；模板占位行（<正在做的事项>）是脚手架不是内容，不归档。
  // 换防三态（UG-02）：默认被新焦点取代 → 当日 log「换防」区；--keep-old → 「下一步」换防快照；
  // --done 或旧焦点本身是完成态勾行 → 当日 log「完成」区。批次内部流转（quiet）不归档、不改道。
  const guides = [];
  const archived = [];
  // --keep-old 本次写进「下一步」的快照行：写入时转存不动它们——刚留下的东西不算过期（tidy.days=0 时尤其）
  let justKept = [];
  const focusLines = lines.slice(headIdx + 1, nextIdx);
  const hasFence = focusLines.some((_, i) => fenced[headIdx + 1 + i]);
  if (hasFence && !opts.quiet) {
    for (const [i, line] of focusLines.entries()) {
      if (!fenced[headIdx + 1 + i] && QUOTE_LINE_RE.test(line.trim())) guides.push(line);
    }
    const raw = focusLines.filter((line, i) => {
      if (fenced[headIdx + 1 + i]) return true;
      const t = line.trim();
      if (!t) return false;
      return !QUOTE_LINE_RE.test(t) && !isPlaceholderLine(t);
    });
    if (raw.length) {
      // 多行旧焦点（含围栏）整块走：首行与单行路径同尺——剥列表标记 / 勾选框 / 快照前缀与尾部日期，
      // 回显与落盘不留「- [ ]」残标；其余行平移到首行之下（子行随父转存，围栏不被拆散）
      const [first, ...rest] = raw;
      archived.push({
        text: [itemBody(first), ...indentSubLines(rest)].join(eol),
        done: doneState(first) || !!opts.oldDone,
      });
    }
  } else {
    for (let i = headIdx + 1; i < nextIdx; i++) {
      // 围栏行（含封口反引号与示例空行）原样保留：quiet 模式下焦点区若带代码块，不能按普通行丢弃
      if (fenced[i]) { guides.push(lines[i]); continue; }
      const t = lines[i].trim();
      if (!t) continue;
      if (QUOTE_LINE_RE.test(t)) { guides.push(lines[i]); continue; } // 引导注释整行保留，不是焦点
      if (!opts.quiet && !isPlaceholderLine(t)) {
        // 已完成态快照（- [x] 勾行）不进「下一步」——那里只放未竟项，完成态的结论按模板
        // 进当日 log（反馈#9）。本行是否完成只由 doneState 判（B77），正文 ✅ 不作数
        const done = doneState(t) || !!opts.oldDone;
        const stripped = itemBody(t);
        if (stripped && (stripped !== trimmed || opts.oldDone) && !/^无在途批次/.test(stripped)) archived.push({ text: stripped, done });
      }
    }
  }
  const entry = `- [${opts.done ? 'x' : ' '}] ${trimmed}（${todayStr()}）`;
  const rebuilt = [...guides, entry];
  if (nextIdx < lines.length) rebuilt.push('');
  lines.splice(headIdx + 1, nextIdx - headIdx - 1, ...rebuilt);
  if (archived.length) {
    const openArc = archived.filter(a => !a.done);
    const doneArc = archived.filter(a => a.done);
    const writer = opts.quiet ? 'batch' : 'focus';
    if (openArc.length && opts.keepOld) {
      const openTexts = openArc.map(a => a.text);
      // 焦点区刚被重写过，行号已变：按当前行集重算围栏状态再找「下一步」
      const fencedNow = fenceStates(lines);
      const nextSec = sectionBounds(lines, SECTION_NEXT_RE, fencedNow);
      const nextHead = nextSec ? nextSec.head : -1;
      // 判重只看「下一步」分区内条目本体（精确相等）。裸 includes 会让「新焦点包含旧焦点」
      // 或现场分区的偶然子串把整条旧焦点的存档静默吞掉（CR-1）。
      const nextBodies = new Set();
      if (nextSec) {
        for (let i = nextSec.start; i < nextSec.end; i++) {
          if (fencedNow[i]) continue;
          // 完成态条目不算「同条仍未竟」：它不能替代待归档的旧焦点（doneState 单点，B77）
          if (doneState(lines[i])) continue;
          const body = itemBody(lines[i]);
          if (body) nextBodies.add(body);
        }
      }
      const kept = [];
      const skipped = [];
      // 快照统一加前缀：多行旧焦点的子行已平移到首行之下，仍是一条可整体转存的快照
      const moved = openTexts
        .filter(old => {
          if (nextBodies.has(itemBody(old))) { skipped.push(old); return false; }
          kept.push(old);
          return true;
        })
        .map(old => `- ${snapshotPrefix(todayStr())}${old}`);
      if (skipped.length) info(`旧焦点已在「下一步」，跳过重复归档：${skipped.map(brief).join('；')}`);
      if (moved.length && nextHead !== -1) {
        lines.splice(nextHead + 1, 0, ...moved);
        justKept = moved;
        info(`旧焦点已挪进「下一步」：${kept.map(brief).join('；')}`);
      } else if (moved.length) {
        // 缺「下一步」分区：归档项留在焦点区末尾（entry 之后），绝不静默丢（审计 D2）
        lines.splice(headIdx + guides.length + 2, 0, ...moved);
        justKept = moved;
        warn(`open-loops 缺「## 下一步」分区，旧焦点暂留「当前焦点」区末尾：${kept.map(brief).join('；')}`);
      }
    } else if (openArc.length && !opts.quiet) {
      // 默认换防：旧焦点被新焦点取代，带时间进当日 log「换防」区（不堆进「下一步」）
      for (const a of openArc) appendLog(proj, '## 换防', `- ${nowTime()} （被新焦点取代）${a.text}`, writer);
      info(`旧焦点已转入今日 log「换防」：${openArc.map(a => brief(a.text)).join('；')}`);
    }
    if (doneArc.length) {
      for (const a of doneArc) appendLog(proj, '## 完成', `- ${nowTime()} （接自焦点·已完成）${a.text}`, writer);
      info(`已完成态旧焦点 ${doneArc.length} 条转入今日 log「完成」：${doneArc.map(a => brief(a.text)).join('；')}`);
    }
  }
  // 机械维护「最后更新」日期（模板自带该行；接力棒什么时候维护过必须可查）
  const luIdx = lastUpdateIndex(lines);
  if (luIdx !== -1) {
    lines[luIdx] = lines[luIdx].replace(/最后更新[：:]\s*\d{4}-\d{2}-\d{2}/, `最后更新：${todayStr()}`);
  }
  const out = lines.join(eol);
  // 行尾契约：尾行沿用原文件行尾（硬编码 \n 会把 CRLF 接力棒写成混合行尾，F-05）
  writeText(file, out.endsWith('\n') ? out : `${out}${eol}`);
  markWriter(proj, opts.quiet ? 'batch' : 'focus', 'memory');
  // 写入时全量机械瘦身（卡 05）：在已持有的写锁内完成，先瘦身后回显焦点指纹，保证打印的 MEMVER 是最终态；
  // 覆盖快照/完成态、意图到期、现场条目、桩降级、头部叙事、决策轮转、日志裁剪合并与棒硬预算；
  // 只搬不删，失败不回滚主写入，错误可见。
  let tidyRes = null;
  if (!opts.quiet) {
    tidyRes = runWriteTidy(proj, { protect: justKept, writer: 'focus' });
    ok(`已刷新 open-loops 当前焦点 → ${trimmed}${freshVerNote(proj)}`);
  }
  if (guidesMigrated) info(`接力棒引导行已更新为现行默认（${guidesMigrated} 行）：换焦点时旧焦点进当日 log「换防」，没做完加 --keep-old`);
  reportWriteTidy(tidyRes);
  if (justKept.length && tidyDays(proj) === 0) {
    info('tidy.days=0：刚留下的换防快照不随本次写入转存，下次换焦点或 kom tidy 时转出——要它久留把 tidy.days 调大');
  }
  if (sus && sus.strong) {
    warn(`并行告警：${sus.text}（${sus.mins} 分钟内）疑似并行会话在途——已按指令替换`);
    info('若非预期：先 kom status 对 MEMVER，git log -p -- .keep-memory 回放对方改动，再向用户确认');
  } else if (sus) {
    // 弱信号：本地写者登记（如本会话刚跑的 batch / tidy）能解释这次刷新，不是他人在场，只提示在途形态
    info(`在途提示：${sus.text}（${sus.mins} 分钟内刷新，本地写者登记能解释）——已按指令替换`);
  }
  return true;
}

// --keep-old / --done 只作用于被取代的旧焦点：互斥，且必须真的换焦点（log 需带 --focus）
function checkOldFocusFlags(flags = {}, hasFocus = true) {
  if (flags['keep-old'] && flags.done) {
    throw userError('--keep-old 与 --done 互斥：旧焦点未完成留「下一步」，已完成进「完成」，请二选一');
  }
  if (!hasFocus && (flags['keep-old'] || flags.done)) {
    throw userError('--keep-old / --done 只作用于被取代的旧焦点，需配合 --focus 使用');
  }
}

export function cmdFocus(text, args) {
  if (!text || !text.trim()) throw userError('用法：kom focus "当前正在做的事，一句话" [--keep-old|--done] [--if-ver <指纹>]');
  checkOldFocusFlags(args?.flags || {});
  // 写侧密钥扫描（进锁/写盘前）：命中已知密钥格式默认整笔拒写，--redact 显式脱敏后再写
  let redactInfo = null;
  {
    const hits = scanSecretSegments([{ name: '正文', text }]);
    if (hits.length) {
      if (!args?.flags?.redact) throw userError(secretRejectMessage(hits));
      const r = redactSecrets(text);
      text = r.text;
      redactInfo = secretRedactedMessage(r.count, r.labels);
    }
  }
  const proj = requireProject();
  lockForCommand(proj.memDir, 'focus'); // 跨进程写锁：CAS 的 check-then-act 窗口由锁串行化
  // 空指纹（--if-ver=）视为未提供：走写侧入口（非本机 lastver 先过 host 闸，F-03）
  assertVersionForWrite(proj, args?.options?.['if-ver'], { canForce: args?.canForce, target: LOOPS_SLICE });
  if (!setFocus(proj, text, { keepOld: !!args?.flags?.['keep-old'], oldDone: !!args?.flags?.done })) {
    throw envError('焦点未写入：open-loops.md 缺失或缺少「## 当前焦点」分区；先恢复接力棒（或重跑 kom init）再试');
  }
  touchActivity(proj);
  // 换防 / 完成条目会追加当日日志：两处都算本次改写
  noteVer(proj, 'write', 'focus', { wrote: [LOOPS_SLICE, logSliceTarget()] });
  if (redactInfo) info(redactInfo);
}

// ---------- memver（轻量指纹）----------

// ---------- log ----------

export function cmdLog(text, args) {
  const proj = requireProject();
  let summary = oneline(text);
  if (!summary) throw userError('用法：kom log "摘要" [--note|--open] [--focus "当前焦点"] [--keep-old|--done] [--if-ver <指纹>]');
  // 两个落点互斥：--note 进「结论 / 踩坑」，--open 进「未竟」；同时给会静默丢一个（B-06）
  if (args.flags.note && args.flags.open) {
    throw userError('--note 与 --open 互斥：知识类记「结论 / 踩坑」，未竟类记「未竟（同步到 open-loops）」，请二选一');
  }
  checkOldFocusFlags(args.flags, args.options.focus !== undefined);
  // 焦点先校验再写日志：旧顺序是先 appendLog 再 setFocus，空焦点会在日志落盘后才报错退 1
  if (args.options.focus !== undefined && !oneline(args.options.focus)) {
    throw userError('焦点不能为空：kom log "摘要" --focus "一句话"');
  }
  // --focus 需要接力棒：先验存在与分区，避免日志已写、焦点却没刷新（B-04）
  if (args.options.focus !== undefined) {
    const notReady = setFocusReady(proj);
    if (notReady) throw envError(`${notReady}，未写入日志（--focus 需要接力棒）；先恢复 open-loops.md 或重跑 kom init`);
  }
  // 写侧密钥扫描（进锁/写盘前）：正文与 --focus 任一处命中即整体拒写，保证日志与焦点两处
  // 都还没动笔（原子无半写）；--redact 显式启用时两处分别脱敏后再进入原写入流程。
  let focusText = args.options.focus;
  let redactInfo = null;
  {
    const segs = [{ key: 'summary', name: '正文', text }];
    if (focusText !== undefined) segs.push({ key: 'focus', name: '--focus', text: String(focusText) });
    const hits = scanSecretSegments(segs.map(s => ({ name: s.name, text: s.text })));
    if (hits.length) {
      if (!args.flags.redact) throw userError(secretRejectMessage(hits));
      const red = redactSecretSegments(segs);
      summary = oneline(red.texts.summary);
      if (focusText !== undefined) focusText = red.texts.focus;
      redactInfo = secretRedactedMessage(red.count, red.labels);
    }
  }
  lockForCommand(proj.memDir, 'log');
  // 缺省对账只看本次真正改写的文件：带 --focus 是接力棒；不带时只往当日日志追加一段，
  // 不碰接力棒——整层对账对它没有保护作用，只剩「逼你重读」的副作用（直接编辑决策文件后收尾被拒）。
  const hasFocus = args.options.focus !== undefined;
  assertVersionForWrite(proj, args.options['if-ver'], {
    canForce: args.canForce,
    target: hasFocus ? LOOPS_SLICE : logSliceTarget(),
  });
  const heading = args.flags.note ? '## 结论 / 踩坑'
    : args.flags.open ? '## 未竟（同步到 open-loops）'
      : '## 完成';
  const file = appendLog(proj, heading, `- ${nowTime()} ${summary}`, 'log');
  const warnKB = cfgInt(proj, 'budget.logEntryWarnKB');
  const entryBytes = Buffer.byteLength(summary, 'utf8');
  if (entryBytes > warnKB * 1024) {
    warn(`单条日志 ${(entryBytes / 1024).toFixed(1)}KB 超 ${warnKB}KB 预警（budget.logEntryWarnKB）：建议拆分——过程留 log，结论/取舍进 decisions.md（不拒写，写入照常完成）`);
  }
  try { cleanupFlushedPending(proj); } catch (e) { debugDegraded('证据清理', e); }
  // 命中反馈（L2）：正文里的 hit: <文件>[:指纹|行号] 记一次引用，供 status 区分活记忆/冷记忆。
  // 目标不存在或指纹失效的不入统计（避免死记忆被误判成活记忆）；记录失败不让已成功的日志写入报错。
  let explicitHits = 0;
  // 被拒条数单独留：显式层的分母是「尝试数」（生效 + 被拒），只报生效数会把
  // 「没人写 hit:」和「写了但指纹全失效」显示成同一个 0。
  let hitInvalid = 0;
  try {
    const hit = recordHits(proj, summary);
    explicitHits = hit.recorded;
    hitInvalid = hit.invalid.length;
    if (hit.invalid.length) {
      warn(`命中记账跳过 ${hit.invalid.length} 条（目标不存在或条目指纹未命中）：${hit.invalid.slice(0, 3).map(h => h.file).join('、')}——hit: 后写记忆层内相对路径 + search 输出的指纹`);
    }
  } catch (e) { debugDegraded('命中记账', e); }
  // 展示-使用派生（M2）：窗口取「上次 log 之后」与「24 小时内」的较晚者——
  // 一次工作里先检索后收尾，展示账才有资格被这次日志认领。文件级匹配只认检索展示过的文件，
  // recall 的必读集恒在注入，不参与使用率；条目级不做自动匹配。
  try {
    const prevLog = lastMetric(proj, 'log');
    const floor = Math.max(prevLog ? Date.parse(prevLog.ts) || 0 : 0, Date.now() - 24 * 3600e3);
    const rows = readPresented(proj, 0).filter(r => (Date.parse(r.ts) || 0) >= floor);
    const used = usedFilesFromText(rows, summary);
    appendMetric(proj, {
      cmd: 'log', presented: used.presented, presentedFiles: used.presentedFiles,
      usedExplicit: explicitHits, usedAuto: used.used.length, usedFiles: used.used,
      // RC-08：提及层按「log 行」计分子，与 usedAuto（提及到的文件数）同存一行可对照——
      // 旧字段保留一个版本周期（历史行只有它，新行两者都有）。
      usedMention: used.mentioned ? 1 : 0,
      // 指纹失效的尝试数：显式层的分母是「尝试数」，不是「生效数」。缺了它就分不清
      // 「没人写 hit:」与「写了但全被拒」，而这两种情况该做的动作完全相反。
      hitInvalid: hitInvalid,
    });
  } catch (e) { debugDegraded('展示-使用派生记账', e); }
  // 收尾判据在瘦身前判：机械轴可能给今日日志补「头部叙事转存」条目，那不算用户写了结论。
  const lessonMissing = !args.flags.note && lessonGap(proj);
  // 不带 --focus 时也执行写入时全量机械瘦身（卡 05）：普通 log / --note / --open 同属收尾写入。
  // 带 --focus 时由 setFocus 内部统一执行一次，避免重复。
  let tidyRes = null;
  if (!hasFocus) {
    const skipLoops = batonSliceChangedSinceRead(proj);
    tidyRes = runWriteTidy(proj, { writer: 'log', skipLoops });
    if (skipLoops) info('接力棒读后被外部改动：本次 log 跳过接力棒机械瘦身（不吞外部改动），重读或对账后再写');
  }
  // 带 --focus 时指纹由 setFocus 回显（那才是链上最后一次写入）
  ok(`已记入 ${path.relative(proj.root, file)} → ${heading.replace('## ', '')}${hasFocus ? '' : freshVerNote(proj)}`);
  if (args.flags.open) info('记得同步更新 open-loops.md 的下一步与现场状态');
  reportWriteTidy(tidyRes);

  if (hasFocus) {
    if (!setFocus(proj, focusText, { keepOld: !!args.flags['keep-old'], oldDone: !!args.flags.done })) {
      warn('日志已写入，但焦点未刷新：open-loops.md 缺失或缺少当前焦点分区（主写入已落盘、未回滚；修复接力棒后跑 kom focus 补刷）');
    }
  } else if (!args.flags.note) {
    // 进度类日志（完成/未竟）该带焦点；知识类（--note）与焦点无关，不催——避免狼来了
    warn('本次 log 未刷新 open-loops 当前焦点：需要时加 --focus "当前在做…"，或跑 kom focus "…"');
  }
  if (redactInfo) info(redactInfo);
  // 内容级收尾判据（RC-03 A）：文件写过了 ≠ 留下过程。只在「今日仍无结论条目」时提一句，
  // 不阻断、不改退出码；带 --note 时今日已有结论，自然不命中（不新增状态文件，靠分区内容判定）。
  if (lessonMissing) {
    info('今日日志还没有「结论 / 踩坑」条目——试过什么、哪里死了、为什么改道，写进去才传得下去：kom log "<结论>" --note');
  }
  touchActivity(proj);
  // 不带 --focus 的 log 只对账当日日志分片；写入时瘦身实际改过接力棒时把接力棒分片一并续写，
  // 否则下一次 log --focus 会把本命令自己的机械转存误判成外部改动；没改过就不续写（不喂平分片）。
  const wrote = hasFocus
    ? [LOOPS_SLICE, logSliceTarget()]
    : (tidyRes?.touchedLoops ? [LOOPS_SLICE, logSliceTarget()] : [logSliceTarget()]);
  noteVer(proj, 'write', 'log', { wrote });
}
