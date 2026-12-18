// tidy.mjs — 机械瘦身：接力棒 / 决策 / 日志 / 硬预算
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { DAY_MS, eolOf, exists, faultPoint, invariantError, info, nowTime, ok, readForRewrite, readText, todayStr, userError, warn, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { recentLogs } from './logs.mjs';
import { DONE_CHECKBOX_RE, ITEM_LINE_RE, LAST_UPDATE_RE, SECTION_BOUNDARY_RE, SUBSECTION_LINE_RE, collapseBlankOutsideFences, fenceStates, isSnapshot, itemBlocks, sectionBounds, sectionTitle, snapshotDate, stripSnapshotPrefix } from './markdown.mjs';
import { appendArchiveBlock, archiveTransferId, clearArchivePending, recoverArchivePending } from './archive.mjs';
import { readOnlyMode } from './args.mjs';
import { assertVersionForWrite, freshVerNote, markWriter, noteVer, parallelSessionSuspected } from './memory.mjs';
import { ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE, LOG_ARCHIVE_DIR } from './paths.mjs';
import { findProject, requireProject } from './project.mjs';
import { reportGlobalTidy, tidyGlobal } from './global-tidy.mjs';
import { cfgInt } from './config.mjs';
import { appendLog } from './loops.mjs';
import { decisionsWarnBytes, loopsBudgetBytes, loopsStats } from './memory-stats.mjs';

// ---------- tidy（接力棒机械瘦身）----------

// 预算与阈值单点在 config.defaults.json（M5）；这里只做 KB → 字节换算。
// 棒是每个新会话全量注入的工作内存，不是档案柜：按字节而不是条数，
// 否则长条目会整批绕过硬预算（只涨不收）。
export const loopsHardBytes = (proj) => cfgInt(proj, 'budget.loopsHardKB') * 1024;
// 「下一步」单独预算：整棒超限时优先收它；新条目在顶部，从底部（最旧）起转存
export const loopsNextHardBytes = (proj) => cfgInt(proj, 'budget.loopsNextHardKB') * 1024;
// 「备注 / 现场状态」只剩最新一条有用；超预算时旧日期条目转存（无日期行保留）
export const loopsSceneHardBytes = (proj) => cfgInt(proj, 'budget.loopsSceneHardKB') * 1024;
// 至少留一条「下一步」：全搬走等于把接力棒清空，语义归并仍要收尾时做
export const LOOPS_NEXT_KEEP_MIN = 1;
// 过期阈值（tidy.days）：换防快照在写下那一刻就被当前焦点取代，默认 3 天覆盖停等节奏
// 与周末间隙；活环（待验收/待拍板）转存时留单行桩，不会因过期而失去露面权。0 = 全量转存。
export const tidyDays = (proj) => cfgInt(proj, 'tidy.days');
// 意图到期（tidy.intentDueDays）：与快照轴不同——快照是「被新焦点取代」，意图是「超过期限
// 仍未推进」。过期条目不进归档，移入 open-loops 内的「## 已过期的下一步」历史分区：
// 原文保留、可捞回，但不再进入开场注入的「下一步」计数。
export const intentDueDays = (proj) => cfgInt(proj, 'tidy.intentDueDays');
const DUE_MARK_RE = /[（(]\s*due\s*[:：]\s*(\d{4}-\d{2}-\d{2})\s*[）)]/;
// 只认「接自焦点」前缀的日期（取日期走 markdown.snapshotDate 单点）：那是 focus --keep-old 写入的换防快照，
// 日期语义明确（= 换防日）。裸的行尾日期（「（2026-11-20）」）不收——它可能来自参考资料、来源、
// 验收记录，当成意图日期会在 7 天后把活条目静默搬进「已过期的下一步」，且归因还是错的。
const EXPIRED_MARK_RE = /\[已过期\s*\d{4}-\d{2}-\d{2}\]/;
// 头部「最后更新」行的叙事上限（UG-08）：这一行是每会话注入的水位，不是日志。
// 超过就整段转存当日 log，棒上只留日期 + 指针——只搬不删，原文可检索可回捞。
export const HEADER_NARRATIVE_MAX = 200;

// 头部叙事收敛：只认「最后更新」这一行；超阈值整段转存当日 log，不裁剪、不改写措辞。
// 返回 true 表示需要/发生了转存（调用方用于报账）；dry 只改内存副本、不写 log。
function convergeHeaderNarrative(out, proj, dry = false) {
  const i = out.findIndex(l => LAST_UPDATE_RE.test(l.trim()));
  if (i === -1) return false;
  const narrative = String(out[i])
    .replace(/^>\s*最后更新[：:]\s*\d{4}-\d{2}-\d{2}/, '')
    .replace(/^[\s·・—–-]+/, '')
    .trim();
  if (narrative.length <= HEADER_NARRATIVE_MAX) return false;
  if (!dry) appendLog(proj, '## 结论 / 踩坑', `- ${nowTime()} （接力棒头部叙事转存）${narrative}`, 'tidy');
  out[i] = `> 最后更新：${todayStr()} · 头部原叙事 ${narrative.length} 字符${dry ? '（预演将转存）' : `，已转存 log/${todayStr()}.md（kom search 可检索）`}`;
  return true;
}

// 条目到期日：显式 (due:YYYY-MM-DD) 优先；其次「接自焦点」快照的换防日 + 缓冲天数；
// 两样都没有返回 null——无明确意图日期的条目机械不可判，交给语义收敛，不猜。
export function intentDueOf(line, days) {
  const t = String(line);
  const explicit = t.match(DUE_MARK_RE);
  if (explicit) return explicit[1];
  const d = snapshotDate(t);
  if (!d) return null;
  return todayStr(new Date(Date.parse(`${d}T00:00:00`) + days * DAY_MS));
}
// 活环关键词：命中即留桩。收窄到停等节奏的固定词汇，宁可漏（INDEX/焦点该兜住活环）不误桩
export const TIDY_PENDING_RE = /待(用户|真机)?验收|待拍板|待用户令|待令|待放行|待过目|待复验|等[^。；]{0,8}(放行|拍板|令)/;
// 桩降级阈值（tidy.stubDays，与 --days 无关的另一条时间轴）：留桩超期未处理降级为纯索引行——
// 桩不匹配任何转存形态会永驻棒上，处理完勾掉的纪律给了窗口就该机械兜底
export const tidyStubDays = (proj) => cfgInt(proj, 'tidy.stubDays');
// 日志双阈值（按体积，不只看天数）：
// ① 单日日志超 16KB → 「完成」分区最早条目转存 log/archive/（结论/未竟不动）；
// ② 日报总量超 512KB 或单日超过 90 天才按月合并。字节触发只选 30 天以上的日报，
//    最近一个月的日报永不合并——合并是目录卫生，不能吃掉开场要读的近期轨迹。
export const LOG_DAILY_KEEP_MIN = 3;

export const ARCHIVE_BANNER = `# 接力棒归档（open-loops-archive）

> \`kom tidy\` 的机械转存：完成态勾行、过期「接自焦点」快照、过期现场条目。
> 本文件不进开场加载（recall 不读），原文永不删；回捞 = 复制回 open-loops 对应分区并压成一行。
> 机械判定可能误转仍有价值的条目——发现即捞回，这正是转存而非删除的原因。
`;

// 活环摘要桩：>80 字在句读处收口截断，全文在归档
export function tidyStub(text, date) {
  const t = stripSnapshotPrefix(text.replace(/^(?:-|\d+\.)\s*(\[[ x~]\]\s*)?/, '')).trim();
  let s = t;
  if (s.length > 80) {
    const cut = s.slice(0, 80);
    const stop = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf('，'));
    s = (stop > 40 ? cut.slice(0, stop + 1) : cut) + '…';
  }
  return `- [ ] 待跟进（${date} 快照转存）：${s}（全文 ${ARCHIVE_FILE}）`;
}

// 列表条目行（`- ` / `N. `）的换防快照日期：剥掉列表标记后行首是快照才取；
// 非列表行、非快照或无日期返回 null（识别 / 取日期均走 markdown 单点）。
function itemSnapshotDate(line) {
  const marker = String(line).match(/^(?:-|\d+\.)\s*/);
  if (!marker) return null;
  const body = String(line).slice(marker[0].length);
  return isSnapshot(body) ? snapshotDate(body) : null;
}

// 接力棒机械瘦身：只搬不删，只认三种无歧义形态——
// ① 完成态勾行（- [x]）：模板自身契约「完成的事项勾掉或删除（结论留在当日 log）」；
// ② 过期「接自焦点」快照：换防即被当前焦点取代；含待验收/待拍板关键词的留单行「待跟进」桩；
// ③ 「备注/现场状态」带旧日期的条目：现场只有最新一条有意义，git 现场本身由 recall 打印。
// 不碰「当前焦点」（setFocus 专属）、不碰编号长条目与无日期行——语义判断交给人/agent（status 体积报告指路）。
// 缩进子行随父转存；代码围栏内的行（含顶格勾行）一律原样保留——围栏里的
// 「- [x]」是示例原文，不是待办；「### 调试现场」等子分区在排查期永不动。返回 null = 棒不存在。
export function tidyLoops(proj, opts = {}) {
  const days = opts.days ?? tidyDays(proj);
  const file = path.join(proj.memDir, 'open-loops.md');
  const pendingPath = path.join(proj.memDir, 'local', 'tidy-pending.json');
  if (!opts.dryRun) recoverArchivePending(file, pendingPath);
  const md = readText(file);
  if (!md) return null;
  const cutoff = todayStr(new Date(Date.now() - days * DAY_MS)); // ISO 日期可直接字典序比较
  const stubCutoff = todayStr(new Date(Date.now() - tidyStubDays(proj) * DAY_MS));
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const fenced = fenceStates(lines); // 围栏内的 ## / 勾行是代码原文：既不是分区边界，也不是可转存条目
  const out = [];
  const rotated = [];
  const expiredLines = [];
  let section = '';
  let doneCount = 0, snapshotCount = 0, sceneCount = 0, stubbed = 0, degraded = 0;
  let intentCount = 0, intentLive = 0;
  const today = todayStr();
  const dueDays = intentDueDays(proj);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fenced[i]) { out.push(line); continue; }
    const title = sectionTitle(line);
    if (title !== null) { section = title; out.push(line); continue; }
    if (SUBSECTION_LINE_RE.test(line)) { section = ''; out.push(line); continue; }
    if (!line.trim()) { out.push(line); continue; }
    const ind = line.match(/^\s*/)[0].length;

    let rot = '';
    let stub = null;
    let degrade = null;
    if (ind === 0 && (section.startsWith('下一步') || section.startsWith('悬而未决'))) {
      const t = line.trim();
      // 完成态勾行与焦点快照的识别同样兼容有序（N. ）写法：模板用有序号，
      // 用户把文件改成有序号后，完成态勾行若认不出来就永远转存不掉（棒只涨不收）
      if (DONE_CHECKBOX_RE.test(t)) { rot = 'done'; doneCount++; }
      else {
        const snapDate = itemSnapshotDate(t);
        if (snapDate && snapDate <= cutoff) {
          rot = 'snapshot'; snapshotCount++;
          if (TIDY_PENDING_RE.test(t)) { stub = tidyStub(t, snapDate); stubbed++; }
        } else {
          // 桩降级：tidy 自己留的「待跟进」桩不匹配任何转存形态会永驻棒上——
          // 14 天未处理降级为纯索引行（正文只在归档，转存当日已在那里）。仍是未勾态：
          // 处理完勾掉走完成态转存收尾；已降级行（含「·已降级」）不再匹配、不重复计数
          const ms = t.match(/^(?:-|\d+\.)\s*\[ \] 待跟进（(\d{4}-\d{2}-\d{2}) 快照转存）：/);
          if (ms && ms[1] <= stubCutoff) { degrade = ms[1]; degraded++; }
          else if (section.startsWith('下一步')) {
            // 意图到期（HM-01）：只判「不是快照、不是桩」的普通条目与显式 due 条目。
            // 活环（待验收/待拍板）留在原位——过期不代表失效，移走会让停等失去露面权。
            const due = intentDueOf(t, dueDays);
            if (due && due < today) {
              if (TIDY_PENDING_RE.test(t)) intentLive++;
              else { rot = 'intent'; intentCount++; }
            }
          }
        }
      }
    } else if (ind === 0 && section.startsWith('备注') && /^(?:-|\d+\.)\s/.test(line)) {
      const d = (line.match(/\d{4}-\d{2}-\d{2}/) || [])[0];
      if (d && d <= cutoff) { rot = 'scene'; sceneCount++; }
    }
    if (degrade) {
      out.push(`- [ ] 待跟进（${degrade} 快照转存·已降级）：全文见 ${ARCHIVE_FILE}`);
      continue;
    }
    if (!rot) { out.push(line); continue; }
    // 缩进子行随父转存；若块尾仍落在围栏内，整块留棒，不能把开栏搬走、闭栏留下。
    let j = i + 1;
    const idx = [i];
    while (j < lines.length && /^\s+\S/.test(lines[j])) { idx.push(j); j++; }
    if (!blockMovesWhole({ idx }, fenced)) {
      out.push(line);
      continue;
    }
    if (rot === 'intent') {
      // 过期意图：移入文件内的「## 已过期的下一步」历史分区（不写归档），
      // 行尾留过期日期，原文一字不动；缩进子行随父一起搬。
      const head = EXPIRED_MARK_RE.test(line) ? line : `${line.trimEnd()} [已过期 ${today}]`;
      expiredLines.push(head);
      for (let k = i + 1; k < j; k++) expiredLines.push(lines[k]);
      i = j - 1;
      continue;
    }
    rotated.push(line);
    for (let k = i + 1; k < j; k++) rotated.push(lines[k]);
    i = j - 1;
    if (stub) out.push(stub);
  }

  // 头部叙事收敛独立于「有没有条目要搬」：它是每会话注入的成本问题，不该等别的东西过期。
  // 先收叙事再刷日期——先刷会把「超 200 字符」的正文留下，下一轮还要再判一次。
  const headerMoved = convergeHeaderNarrative(out, proj, !!opts.dryRun);
  if (!rotated.length && !degraded && !expiredLines.length && !headerMoved) {
    return { moved: 0, doneCount: 0, snapshotCount: 0, sceneCount: 0, stubbed: 0, degraded: 0, intentCount: 0, intentLive, headerMoved: false };
  }
  if (opts.dryRun) {
    return { moved: rotated.length, doneCount, snapshotCount, sceneCount, stubbed, degraded, intentCount, intentLive, headerMoved };
  }

  // 过期意图写回文件：分区已存在则插到其末尾（下一个顶格分区标题之前），
  // 不存在则在文末新建；只搬不删，处理完可手工删或移回「下一步」。
  if (expiredLines.length) {
    const secIdx = out.findIndex(l => /^##\s*已过期的下一步/.test(l));
    if (secIdx === -1) {
      if (out.length && out[out.length - 1].trim()) out.push('');
      out.push('## 已过期的下一步', '');
      out.push('> kom tidy 机械移入：到期日已过仍留在「下一步」的意图。原文保留，不进开场注入；处理完可手工删除或移回。');
      out.push('');
      out.push(...expiredLines);
    } else {
      const fenceOut = fenceStates(out);
      let end = out.length;
      for (let i = secIdx + 1; i < out.length; i++) {
        if (!fenceOut[i] && SECTION_BOUNDARY_RE.test(out[i])) { end = i; break; }
      }
      let at = end;
      while (at > secIdx + 1 && !out[at - 1].trim()) at--;
      out.splice(at, 0, ...expiredLines);
    }
  }

  // 机械维护「最后更新」（与 setFocus 同一契约）
  const lu = out.findIndex(l => LAST_UPDATE_RE.test(l.trim()));
  if (lu !== -1) out[lu] = out[lu].replace(/最后更新[：:]\s*\d{4}-\d{2}-\d{2}/, `最后更新：${todayStr()}`);

  // 先归档后改棒：归档写失败时棒未动，重跑无重复（降级是原地重写、全文已在归档，不写归档）
  const body = out.join(eol);
  const sourceAfter = body.endsWith(eol) ? body : `${body}${eol}`;
  if (rotated.length) {
    const archivePath = path.join(proj.memDir, ARCHIVE_FILE);
    const archiveBody = rotated.join(eol);
    const id = archiveTransferId(file, archivePath, archiveBody);
    appendArchiveBlock({
      sourcePath: file, archivePath, archiveBody, pendingPath, sourceAfter,
      banner: ARCHIVE_BANNER.split('\n').join(eol),
      header: `## ${todayStr()} ${nowTime()} tidy（转出 ${rotated.length} 条：完成态 ${doneCount} · 焦点快照 ${snapshotCount} · 现场 ${sceneCount}）`,
    });
  }
  faultPoint('tidy-loops-source');
  writeText(file, sourceAfter);
  if (rotated.length) {
    faultPoint('tidy-after-source');
    const archivePath = path.join(proj.memDir, ARCHIVE_FILE);
    clearArchivePending(pendingPath, archiveTransferId(file, archivePath, rotated.join(eol)));
  }
  markWriter(proj, 'tidy', 'memory');
  return { moved: rotated.length, doneCount, snapshotCount, sceneCount, stubbed, degraded, intentCount, intentLive, headerMoved };
}

// 决策轮转：标题带 [已废弃] 的决策条目（ADR-lite 四段式整节）机械搬入 decisions-archive.md。
// 与接力棒瘦身同一哲学：只搬不删、只认标题行标记这一种无歧义形态（正文提到"废弃"不动），
// ## 分组头与在世条目原地保留，归档不进开场加载。返回 null = decisions.md 不存在。
// 决策是按需层（不乘会话数），轮转的收益是「查架构取舍时不翻尸体」，量级小于棒瘦身但同属机械可判


export const DECISIONS_ARCHIVE_BANNER = `# 决策归档（decisions-archive）

> \`kom tidy\` 的机械转存：标题带 [已废弃] 的决策条目整节搬运。
> 本文件不进开场加载（recall 不读），原文永不删；替代关系见新决策条目的注明，发现误轮转即捞回。
`;

export function tidyDecisions(proj, opts = {}) {
  const file = path.join(proj.memDir, 'decisions.md');
  const pendingPath = path.join(proj.memDir, 'local', 'tidy-pending.json');
  if (!opts.dryRun) recoverArchivePending(file, pendingPath);
  const md = readText(file);
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  const fenced = fenceStates(lines); // 围栏内的 ### / ## 是代码原文，不是条目边界
  const eol = eolOf(md);
  const keep = [];
  const moved = [];
  let cur = null; // 当前 ### 条目行集；null = 条目外（标题/引言/分组头）
  let curDeprecated = false;
  let movedCount = 0; // 按节数（### 标题数）计数，条目尾随空行不计
  const flush = () => {
    if (!cur) return;
    if (curDeprecated) { moved.push(...cur); movedCount++; }
    else keep.push(...cur);
    cur = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (fenced[i]) {
      if (cur) cur.push(l);
      else keep.push(l);
    } else if (l.startsWith('### ')) { flush(); cur = [l]; curDeprecated = l.includes('[已废弃'); }
    else if (l.startsWith('## ')) { flush(); keep.push(l); }
    else if (cur) cur.push(l);
    else keep.push(l);
  }
  flush();
  if (!movedCount) return { moved: 0, bytes: 0 };
  const bytes = Buffer.byteLength(moved.join('\n'), 'utf8');
  if (opts.dryRun) return { moved: movedCount, bytes };
  // 先归档后改主文件：归档写失败时主文件未动；归档幂等标记防崩溃重跑重复转存
  const archivePath = path.join(proj.memDir, DECISIONS_ARCHIVE_FILE);
  const archiveBody = moved.join(eol).replace(/\s*$/, '');
  const id = archiveTransferId(file, archivePath, archiveBody);
  const body = collapseBlankOutsideFences(keep.join(eol), eol);
  const sourceAfter = body.endsWith(eol) ? body : `${body}${eol}`;
  appendArchiveBlock({
    sourcePath: file, archivePath, archiveBody, pendingPath, sourceAfter,
    banner: DECISIONS_ARCHIVE_BANNER.split('\n').join(eol),
    header: `## ${todayStr()} ${nowTime()} tidy（转出 ${movedCount} 条）`,
  });
  faultPoint('tidy-source');
  writeText(file, sourceAfter);
  faultPoint('tidy-after-source');
  clearArchivePending(pendingPath, id);
  markWriter(proj, 'tidy-decisions', 'memory');
  return { moved: movedCount, bytes };
}

// 日志类预算：同时被 tidyLogs / status 报告使用，数值单点在 config.defaults.json
const logDailyCapBytes = (proj) => cfgInt(proj, 'budget.logDailyCapKB') * 1024;
const logTotalBytes = (proj) => cfgInt(proj, 'budget.logTotalKB') * 1024;
const logMergeDays = (proj) => cfgInt(proj, 'budget.logMergeDays');
const logMergeMinAgeDays = (proj) => cfgInt(proj, 'budget.logMergeMinAgeDays');

// 转存块的围栏完整性（F1/F4）：块内可以包含围栏（代码示例常挂在条目下），但围栏必须
// 整段落在块内——块尾之后仍是围栏行，说明块边界把围栏截断了，宁可整块不搬也不拆散原文。
// 起始行本身在围栏内的情况由 itemBlocks(…, fenced) 直接跳过，不会进到这里。
function blockMovesWhole(b, fenced) {
  const last = b.idx[b.idx.length - 1];
  return !(last + 1 < fenced.length && fenced[last + 1]);
}

// 单日日志超预算：只搬「完成」分区最早的条目（结论/未竟/现场不动）。
// 日志按时间追加，最早条目在最上面；保留最近的（结论多在文末分区，近期流水才有现场价值）。
// 一直搬到文件 ≤ logDailyCapBytes(proj) 或只剩 LOG_DAILY_KEEP_MIN 条——后者防抖，
// 连续几次 tidy 不会把完成分区搬空。返回 null = 未超限/无条目可搬。
function trimDailyLog(dir, name, opts, capBytes) {
  const file = path.join(dir, name);
  const pendingPath = path.join(path.dirname(dir), 'local', 'tidy-pending.json');
  if (!opts.dryRun) recoverArchivePending(file, pendingPath);
  const md = readText(file);
  if (!md) return null;
  if (Buffer.byteLength(md, 'utf8') <= capBytes) return null;
  let lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const moved = [];
  for (let guard = 0; guard < 200; guard++) {
    if (Buffer.byteLength(lines.join(eol), 'utf8') <= capBytes) break;
    const fenced = fenceStates(lines); // 每轮重算：上一轮搬走条目后围栏归属可能整体上移
    const sec = sectionBounds(lines, /^##\s*完成/, fenced);
    if (!sec) break;
    const blocks = itemBlocks(lines, sec.start, sec.end, fenced).filter(b => blockMovesWhole(b, fenced));
    if (blocks.length <= LOG_DAILY_KEEP_MIN) break;
    const first = blocks[0];
    moved.push(first.text);
    const drop = new Set(first.idx);
    const after = first.idx[first.idx.length - 1] + 1; // 顺带吃掉条目后的空行，免得留下空洞
    if (after < lines.length && !lines[after].trim()) drop.add(after);
    lines = lines.filter((_, i) => !drop.has(i));
  }
  if (!moved.length) return null;
  const date = name.slice(0, 10);
  if (opts.dryRun) return { date, moved: moved.length };
  // 先归档后改主日志：归档写失败时主日志未动，重跑无重复；
  // 与 relay/decisions 同一幂等标记：归档成功、主日志没写成（崩溃/rename 失败）时，
  // 重跑只清主日志，不再追加第二份。
  const arcDir = path.join(dir, LOG_ARCHIVE_DIR);
  const arcFile = path.join(arcDir, name);
  const banner = `# ${date} 工作日志归档（完成分区早期条目，由 kom tidy 搬出）${eol}${eol}`
    + `> 只搬不删：search 仍可命中；这些条目按时间早于主日志保留的条目。${eol}${eol}`;
  const archiveBody = moved.join(eol + eol);
  const id = archiveTransferId(file, arcFile, archiveBody);
  const body = collapseBlankOutsideFences(lines.join(eol), eol);
  const sourceAfter = body.endsWith(eol) ? body : `${body}${eol}`;
  appendArchiveBlock({
    sourcePath: file, archivePath: arcFile, archiveBody, pendingPath, sourceAfter, banner,
    header: `## ${nowTime()} kom tidy 转出（${moved.length} 条）`,
  });
  faultPoint('tidy-source');
  writeText(file, sourceAfter);
  faultPoint('tidy-after-source');
  clearArchivePending(pendingPath, id);
  return { date, moved: moved.length };
}

// 月度合并标记记录来源日期；删除前另核对全文。相同内容重跑只补删，
// 日报后来补写则追加完整新版本，宁可保留历史重复也不丢原文。
export function mergeMarker(name) { return `<!-- kom-merge:${name} -->`; }

// 判重以「原文逐字在不在月报里」为准（Q1-03），标记只作可读线索：
// 月报正文里出现同名注释（引用、示例、手工抄录）或只剩半截标记时，原文并未并入，
// 此时若删日报就是「只删不搬」。日报首行含唯一日期标题，整段包含判断不会跨日误命中；
// 旧版无标记月报同样命中，天然覆盖迁移路径，无需单独分支。
export function monthlyHasDay(prev, raw) {
  if (!prev) return false;
  const body = String(raw || '').replace(/\s*$/, '');
  return !!body && prev.includes(body);
}

// 日志双阈值：① 单日超 16KB → 完成分区旧条目转存 log/archive/；
// ② 单日 >90 天或日报总量 >512KB → 按月合并（字节触发只选 30 天以上，近期日报永不合并）。
// 逐行原文保留 = search 命中集不变（行号随位置漂移属预期）；recall/status 的 logSortKey
// 本就识别 YYYY-MM 月度文件；.gitattributes union 合并同样盖 log/*.md
export function tidyLogs(proj, opts = {}) {
  const dir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return { merged: 0, trimmed: [], failed: 0 }; }
  const dailiesAll = files.filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort();

  // ① 单日裁剪（先剪后并：合并后的月度文件不再开场加载，但单日日志是当天的必读件）
  const trimmed = [];
  for (const f of dailiesAll) {
    const t = trimDailyLog(dir, f, opts, logDailyCapBytes(proj));
    if (t) trimmed.push(t);
  }

  // ② 月度合并
  const cutoff = todayStr(new Date(Date.now() - logMergeDays(proj) * DAY_MS));
  const minAge = todayStr(new Date(Date.now() - logMergeMinAgeDays(proj) * DAY_MS));
  const dailies = dailiesAll.filter(f => exists(path.join(dir, f)));
  const sizeOf = (f) => { try { return fs.statSync(path.join(dir, f)).size; } catch { return 0; } };
  const selected = new Set(dailies.filter(f => f.slice(0, 10) < cutoff));
  // >90 天日报本来就要移走，不能计入「剩余体积」——否则会为了凑 512KB 多并 30–90 天的日报，
  // 而并掉 >90 天后实际体积早已回落到阈值内
  let total = dailies.reduce((n, f) => n + (selected.has(f) ? 0 : sizeOf(f)), 0);
  if (total > logTotalBytes(proj)) {
    for (const f of dailies) {
      if (selected.has(f) || f.slice(0, 10) >= minAge) continue;
      selected.add(f);
      total -= sizeOf(f);
      if (total <= logTotalBytes(proj)) break;
    }
  }
  if (!selected.size) {
    if (!opts.dryRun && trimmed.length) markWriter(proj, 'tidy-logs', 'memory');
    return { merged: 0, trimmed, failed: 0 };
  }
  if (opts.dryRun) return { merged: selected.size, trimmed, failed: 0 };
  const byMonth = new Map();
  for (const f of selected) {
    const month = `${f.slice(0, 7)}.md`;
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(f);
  }
  let merged = 0;
  let failed = 0;
  for (const [month, list] of byMonth) {
    const mp = path.join(dir, month);
    // 月度文件存在但不可读时绝不能当成空文件重建（B-05）
    const prev = readForRewrite(mp);
    let eol = prev ? eolOf(prev) : '\n';
    const parts = [];
    let added = false;
    if (!prev) parts.push(`# ${month.replace(/\.md$/, '')} 工作日志（由 kom tidy 按月合并）`, '');
    // 删除名单拆两支（Q1-03）：本轮新并入的，写完月报才能删；月报已确认有正文的，只补删。
    // 未确认「正文真的在月报里」的日报一律不删——宁可留一天，也不能只删不搬。
    const newlyMerged = [];
    const alreadyMerged = [];
    for (const f of list.sort()) {
      const raw = readText(path.join(dir, f));
      if (raw == null) {
        // 读不到就不删：宁可留一天给下轮，也不能把没并进来的原文删掉
        warn(`日志合并：${f} 读取失败，本轮跳过（不删除，原文仍在）`);
        continue;
      }
      if (!prev && !added) eol = eolOf(raw); // 新建月报沿用首份日报的行尾
      const marker = mergeMarker(f);
      const body = raw.replace(/\s*$/, '');
      if (monthlyHasDay(prev, raw)) {
        alreadyMerged.push(f);
        continue;
      }
      if (!body) {
        // 空日报没有可并入的正文：删了就是净损失，留给人处理
        warn(`日志合并：${f} 无有效正文，本轮跳过（不删除）`);
        continue;
      }
      // 完整正文已补进月报后，日报即可删除；月报里只有标记/半截正文时，
      // 上面的全文包含判断已保证会追加完整新版本（R-01），不会丢内容。
      parts.push(marker, body, '');
      added = true;
      newlyMerged.push(f);
    }
    if (added) {
      const out = (prev ? `${prev.replace(/\s*$/, '')}${eol}${eol}` : '') + parts.join(eol).replace(/\s*$/, '');
      writeText(mp, `${out}${eol}`);
    }
    // 先写月报后删日报（写失败时 fail 退出、日报未动）；删除失败只告警，下轮凭标记只补删
    const deletable = added ? [...alreadyMerged, ...newlyMerged] : alreadyMerged;
    for (const f of deletable) {
      try {
        fs.rmSync(path.join(dir, f), { force: true });
        merged++;
      } catch (e) {
        failed++;
        warn(`日志合并：${f} 已并入 ${month}，但删除失败（${e.code || e.message}）——下轮只补删，不会重复并入`);
      }
    }
  }
  // 有变更才登记写者（F-27）：零合并零裁剪也刷新 WRITER_FILE 会稀释 10 分钟并行检测窗口，
  // 让真正的并行写入被「本地写者登记」错误解释掉。failed>0 也算变更（动过但删失败）。
  if (merged || trimmed || failed) markWriter(proj, 'tidy-logs', 'memory');
  return { merged, trimmed, failed };
}

// 棒硬预算：按字节，不按条数。软预算只告警的实战结果是只涨不收，超硬预算时：
// ① 「下一步」从最旧（底部）起整块转存，保留顶部最新条目直到预算；整棒超限时优先压低它；
// ② 「备注 / 现场状态」超 2KB 时只留最新一天的现场行（无日期行与「### 调试现场」不动）；
// ③ 焦点与悬而未决不机械搬——语义判断交 agent，status 点名体积。
// 只搬不删，归档可捞回；这是语义压缩的机械下限，不是替代。
export function trimLoopsBudget(proj, opts = {}) {
  const file = path.join(proj.memDir, 'open-loops.md');
  const pendingPath = path.join(proj.memDir, 'local', 'tidy-pending.json');
  if (!opts.dryRun) recoverArchivePending(file, pendingPath);
  const md = readText(file);
  if (!md) return { moved: 0 };
  const total = Buffer.byteLength(md, 'utf8');
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const fenced = fenceStates(lines); // 围栏内的伪标题/伪条目都不是可搬对象（F4）
  const nextSec = sectionBounds(lines, /^##\s*下一步/, fenced);
  const sceneSec = sectionBounds(lines, /^##\s*备注/, fenced);
  // 「备注」体积只算可转存部分（### 调试现场子分区在排查期永不动）：
  // 判断是否超限与能转什么必须同一口径，否则备注本体未超限也会因调试现场而误触发转存
  let sceneEnd = sceneSec ? sceneSec.end : 0;
  if (sceneSec) {
    for (let i = sceneSec.start; i < sceneEnd; i++) {
      if (!fenced[i] && SUBSECTION_LINE_RE.test(lines[i])) { sceneEnd = i; break; }
    }
  }
  const secBytes = (s) => (s ? Buffer.byteLength(lines.slice(s.start, s.end).join('\n'), 'utf8') : 0);
  const nextBytes = secBytes(nextSec);
  const sceneBytes = sceneSec ? Buffer.byteLength(lines.slice(sceneSec.start, sceneEnd).join('\n'), 'utf8') : 0;
  const over = Math.max(0, total - loopsHardBytes(proj));
  if (!over && nextBytes <= loopsNextHardBytes(proj) && sceneBytes <= loopsSceneHardBytes(proj)) {
    return { moved: 0, nextMoved: 0, sceneMoved: 0 };
  }

  const moveIdx = new Set();
  const movedText = [];
  let nextMoved = 0;
  let sceneMoved = 0;

  // ① 「下一步」：顶部最新、底部最旧。按累计字节留最新，超预算的底部条目整块转存。
  // 条目行兼容有序（N. ）与无序（- ）；缩进子行随父，空行与散文行原位保留。
  if (nextSec && nextBytes > 0) {
    const budget = over > 0
      ? Math.max(1024, loopsNextHardBytes(proj) - over) // 整棒超限：先按溢出量压低下一步预算
      : loopsNextHardBytes(proj);
    const blocks = itemBlocks(lines, nextSec.start, nextSec.end, fenced);
    let acc = 0;
    let keep = 0;
    for (const b of blocks) {
      const bBytes = Buffer.byteLength(b.text, 'utf8') + 1;
      if (keep >= LOOPS_NEXT_KEEP_MIN && acc + bBytes > budget) break;
      acc += bBytes;
      keep++;
    }
    for (const b of blocks.slice(keep)) {
      if (!blockMovesWhole(b, fenced)) continue; // 围栏跨块边界：整块留棒，不拆散代码原文
      nextMoved++;
      for (const i of b.idx) moveIdx.add(i);
      movedText.push(b.text);
    }
  }

  // ② 「备注」：超 2KB 只留最新一天的带日期行（同一天多条都保留）；无日期行不搬。
  // 「### 调试现场」子分区在排查期永不动。
  if (sceneSec && sceneBytes > loopsSceneHardBytes(proj)) {
    const dated = itemBlocks(lines, sceneSec.start, sceneEnd, fenced)
      .filter(b => blockMovesWhole(b, fenced))
      .map(b => ({ b, d: (b.text.match(/\d{4}-\d{2}-\d{2}/) || [])[0] }))
      .filter(x => x.d);
    const newest = dated.reduce((m, x) => (m && m >= x.d ? m : x.d), null);
    let removed = 0;
    for (const x of dated) {
      if (sceneBytes - removed <= loopsSceneHardBytes(proj)) break;
      if (x.d === newest) continue; // 最新一天整个批次都算现场
      sceneMoved++;
      removed += Buffer.byteLength(x.b.text, 'utf8') + 1;
      for (const i of x.b.idx) moveIdx.add(i);
      movedText.push(x.b.text);
    }
  }

  if (!moveIdx.size) return { moved: 0, nextMoved: 0, sceneMoved: 0 };
  if (opts.dryRun) return { moved: nextMoved + sceneMoved, nextMoved, sceneMoved, lines: moveIdx.size };

  const archivePath = path.join(proj.memDir, ARCHIVE_FILE);
  const detail = `「下一步」${nextMoved} 条 · 「备注」${sceneMoved} 条`;
  const archiveBody = movedText.join(eol + eol).replace(/\s*$/, '');
  const id = archiveTransferId(file, archivePath, archiveBody);
  const keep = lines.filter((_, i) => !moveIdx.has(i));
  const lu = keep.findIndex(l => LAST_UPDATE_RE.test(l.trim()));
  if (lu !== -1) keep[lu] = keep[lu].replace(/最后更新[：:]\s*\d{4}-\d{2}-\d{2}/, `最后更新：${todayStr()}`);
  const body = collapseBlankOutsideFences(keep.join(eol), eol);
  const sourceAfter = body.endsWith(eol) ? body : `${body}${eol}`;
  appendArchiveBlock({
    sourcePath: file, archivePath, archiveBody, pendingPath, sourceAfter,
    banner: ARCHIVE_BANNER.split('\n').join(eol),
    header: `## ${todayStr()} ${nowTime()} tidy（棒超 ${(loopsHardBytes(proj) / 1024) | 0}KB 硬预算 / 下一步 ${(loopsNextHardBytes(proj) / 1024)}KB：转出 ${detail}）`,
  });
  faultPoint('tidy-source');
  writeText(file, sourceAfter);
  faultPoint('tidy-after-source');
  clearArchivePending(pendingPath, id);
  markWriter(proj, 'tidy-budget', 'memory');
  return { moved: nextMoved + sceneMoved, nextMoved, sceneMoved, lines: moveIdx.size };
}

export function cmdTidy(args) {
  const dry = !!args.flags['dry-run'];
  // 全局层瘦身（G2）：不依赖项目层，故在 requireProject 之前分流
  if (args.flags.global) {
    // 项目参数（两两比较上限）只在能从 CWD 认出项目时生效；认不出就用默认值。
    const g = tidyGlobal({ dryRun: dry, proj: findProject(process.cwd()) });
    if (!g.files.length) {
      warn('全局记忆未初始化或无内容文件 → kom init --global');
      return;
    }
    reportGlobalTidy(g);
    return;
  }
  const proj = requireProject();
  let days = tidyDays(proj);
  if (args.options.days !== undefined) {
    days = Number(args.options.days);
    if (!Number.isInteger(days) || days < 0) {
      throw userError(`--days 需要 ≥0 的整数（0 = 全量转存），收到：${args.options.days}`);
    }
  }
  if (readOnlyMode() && dry) console.log('# 只读模式：tidy 按 --dry-run 执行');
  // 写锁：dry-run 只读不加锁；真实瘦身与其他写命令串行化（跨机器仍靠在场信号 + MEMVER）
  if (!dry) {
    lockForCommand(proj.memDir, 'tidy');
    // 写前对账：tidy 会搬走内容并刷新基线，必须先确认记忆层没有在读取后被改过；
    // 否则外部改动会被「瘦身成功」顺手消费，后续写命令再也看不到冲突。
    // 走写侧入口：非本机落盘的 lastver（云盘回灌）先过 host 闸（F-03）
    assertVersionForWrite(proj, args?.options?.['if-ver'], { canForce: args?.canForce });
  }
  // 并行对撞阻断：只在「强信号」时拒写——另一 kom 进程仍在跑，或接力棒的刷新无法由本地
  // 写者登记解释（跨机器同步落地 / 外部直改）。本地写者能解释的（多半是本会话刚跑的
  // batch 流转）只提示不阻断：否则 batch start 后 tidy 会被本会话自己挡住，流程走不下去。
  if (!dry) {
    const par = parallelSessionSuspected(proj);
    if (par && par.strong) {
      throw invariantError('疑有另一 kom 进程正在写记忆层（写者 10 分钟窗口内仍活跃）：确认分工后再 tidy，避免对撞');
    } else if (par) {
      warn(`接力棒刚被刷新且焦点是在途形态（${par.text}），但本地写者登记能解释这次刷新——按本会话自己的在途工作处理，继续 tidy`);
    }
  }
  const r = tidyLoops(proj, { days, dryRun: dry });
  const d = tidyDecisions(proj, { dryRun: dry });
  const lg = tidyLogs(proj, { dryRun: dry });
  const tb = trimLoopsBudget(proj, { dryRun: dry, label: 'tidy' });
  if (!r) warn('open-loops.md 不存在，无棒可瘦');
  const st = loopsStats(proj);
  const nextCap = cfgInt(proj, 'budget.nextInjectItems');
  const countOver = !!st && st.next > nextCap;
  if (countOver) {
    warn(`「下一步」条数超限：${st.next} 条 > 开场上限 ${nextCap} 条；条数超限本身不自动转存，需语义收敛`);
    const md = readText(path.join(proj.memDir, 'open-loops.md')) || '';
    const lines = md.split(/\r?\n/);
    const fenced = fenceStates(lines);
    const sec = sectionBounds(lines, /^##\s*下一步/, fenced);
    const cutoff = todayStr(new Date(Date.now() - tidyDays(proj) * DAY_MS));
    const candidates = sec
      ? itemBlocks(lines, sec.start, sec.end, fenced)
        .filter(b => {
          const first = b.text.split(/\r?\n/)[0].trim();
          if (DONE_CHECKBOX_RE.test(first)) return false;
          const snapDate = itemSnapshotDate(first);
          return !(snapDate && snapDate <= cutoff);
        })
        .slice(0, 5).map(b => b.text.split(/\r?\n/)[0].trim())
      : [];
    if (candidates.length) info(`需语义收敛候选：${candidates.join('；')}`);
  }
  if (r && !r.moved && !r.degraded && !r.intentCount && !r.intentLive && !r.headerMoved && !tb.moved) {
    if (st && st.bytes > loopsHardBytes(proj)) {
      // 焦点 / 悬而未决 / 单条超预算的大条目不在机械可搬范围：如实点名，不能宣称「在硬预算内」
      warn(`接力棒无需机械瘦身，但 ${(st.bytes / 1024).toFixed(1)}KB 仍超 ${(loopsHardBytes(proj) / 1024) | 0}KB 硬预算：剩余在「当前焦点 / 悬而未决」或不可机械搬的大条目，语义压缩放在收尾`);
    } else if (!countOver) {
      info(`接力棒无需瘦身：完成态勾行、超 ${days} 天的「接自焦点」快照、超 ${intentDueDays(proj)} 天未推进的意图与现场条目均无，体积在 ${(loopsHardBytes(proj) / 1024) | 0}KB 硬预算内`);
    }
    if (st) info(`当前体积 ${(st.bytes / 1024).toFixed(1)}KB · 「下一步」${st.next} 条（${(st.nextBytes / 1024).toFixed(1)}KB）`);
  }
  if (r && r.moved) {
    const dest = dry ? '（预演，未写盘）' : `${ARCHIVE_FILE}${freshVerNote(proj)}`;
    ok(`接力棒瘦身${dry ? '预演' : ''}：转出 ${r.moved} 条（完成态 ${r.doneCount} · 焦点快照 ${r.snapshotCount} · 现场 ${r.sceneCount}）→ ${dest}`);
    if (r.stubbed) info(`其中 ${r.stubbed} 条含待验收/待拍板 → 已留单行「待跟进」桩：处理完勾掉，下次 tidy 自动归档`);
  }
  if (r && r.headerMoved) {
    ok(`接力棒头部收敛${dry ? '（预演）' : ''}：超 ${HEADER_NARRATIVE_MAX} 字符的「最后更新」叙事${dry ? '将' : '已'}转存 log/${todayStr()}.md（棒上只留日期与指针）`);
  }
  if (r && r.intentCount) {
    ok(`意图过期${dry ? '（预演）' : ''}：${r.intentCount} 条超过 ${intentDueDays(proj)} 天未推进 → ${dry ? '（预演，未写盘）' : '「## 已过期的下一步」（原文保留，不再计入开场注入）'}`);
  }
  if (r && r.intentLive) {
    info(`${r.intentLive} 条含待验收/待拍板关键词：虽过期仍在「下一步」保留露面权，处理完勾掉即归档`);
  }
  if (r && r.degraded) info(`桩降级${dry ? '（预演）' : ''}：${r.degraded} 条「待跟进」桩超 ${tidyStubDays(proj)} 天未处理 → 降级为纯索引行（全文见归档）`);
  if (d && d.moved) {
    ok(`决策轮转${dry ? '预演' : ''}：${d.moved} 条 [已废弃] 整节（${(d.bytes / 1024).toFixed(1)}KB）→ ${dry ? '（预演，未写盘）' : DECISIONS_ARCHIVE_FILE}`);
  } else if (d) {
    info('决策无 [已废弃] 条目待轮转');
  }
  for (const x of lg.trimmed || []) {
    ok(`日志单日超限${dry ? '（预演）' : ''}：${x.date} 「完成」分区早期 ${x.moved} 条 → ${dry ? '（预演，未写盘）' : `log/${LOG_ARCHIVE_DIR}/${x.date}.md`}`);
  }
  if (lg.merged) ok(`日志月度合并${dry ? '预演' : ''}：${lg.merged} 个日报 → log/YYYY-MM.md（>${logMergeDays(proj)} 天或总量超 ${(logTotalBytes(proj) / 1024) | 0}KB；search 命中不变）`);
  if (tb.moved) ok(`棒硬预算${dry ? '（预演）' : ''}：超 ${(loopsHardBytes(proj) / 1024) | 0}KB，转出「下一步」${tb.nextMoved} 条 · 「备注」${tb.sceneMoved} 条${dry ? '' : ` → ${ARCHIVE_FILE}`}（只搬不删，归档可捞回）`);
  if (!dry && r && (r.moved || r.degraded || tb.moved)) {
    const st = loopsStats(proj);
    if (st && st.bytes > loopsHardBytes(proj)) {
      warn(`瘦身后接力棒 ${(st.bytes / 1024).toFixed(1)}KB 仍超 ${(loopsHardBytes(proj) / 1024) | 0}KB 硬预算：剩余大条目 / 焦点 / 悬而未决不被机械搬，收尾时做语义压缩`);
    }
  }
  if (!dry && ((r && (r.moved || r.degraded || r.intentCount || r.headerMoved)) || (d && d.moved) || (lg.trimmed || []).length || lg.merged || tb.moved)) noteVer(proj, 'write', 'tidy');
}
