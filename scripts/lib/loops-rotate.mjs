// loops-rotate.mjs — 接力棒机械转存引擎：tidy（全轴）与 focus/log 写入时（快照轴 + 完成态轴）共用
// 只搬不删，判定与落盘走同一份扫描。写入时转存只走快照轴与完成态轴，
// 不触碰意图到期 / 现场条目 / 桩降级 / 头部叙事与最后更新日期（这些仍归显式 tidy 或 setFocus）。

import path from 'node:path';

import { DAY_MS, eolOf, faultPoint, nowTime, readText, todayStr, writeText } from './base.mjs';
import { DONE_CHECKBOX_RE, SUBSECTION_LINE_RE, fenceStates, isSnapshot, sectionTitle, snapshotDate, stripSnapshotPrefix } from './markdown.mjs';
import { appendArchiveBlock, archiveTransferId, clearArchivePending, recoverArchivePending } from './archive.mjs';
import { ARCHIVE_FILE } from './paths.mjs';
import { cfgInt } from './config.mjs';
import { markWriter } from './memory.mjs';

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

export const ARCHIVE_BANNER = `# 接力棒归档（open-loops-archive）

> \`kom tidy\` 与 \`focus\` / \`log --focus\` 的机械转存：完成态勾行、过期「接自焦点」快照、过期现场条目。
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
export function itemSnapshotDate(line) {
  const marker = String(line).match(/^(?:-|\d+\.)\s*/);
  if (!marker) return null;
  const body = String(line).slice(marker[0].length);
  return isSnapshot(body) ? snapshotDate(body) : null;
}

// 转存块的围栏完整性（F1/F4）：块内可以包含围栏（代码示例常挂在条目下），但围栏必须
// 整段落在块内——块尾之后仍是围栏行，说明块边界把围栏截断了，宁可整块不搬也不拆散原文。
// 起始行本身在围栏内的情况由 itemBlocks(…, fenced) 直接跳过，不会进到这里。
export function blockMovesWhole(b, fenced) {
  const last = b.idx[b.idx.length - 1];
  return !(last + 1 < fenced.length && fenced[last + 1]);
}

// 扫描接力棒行，产出转存计划（不写盘）。
// opts.writeTime=true：只走快照轴（过期换防快照 + 待跟进桩）与完成态轴；
// 意图到期、现场条目、桩降级一律不碰（仍归显式 tidy）。
// opts.protect：本次写入刚留下的快照行（原样字符串）——不算过期，不转；tidy.days=0 时当天快照
// 本会当场命中截止日，--keep-old 刚挪进「下一步」就会被同一次写入转走、两条回显互相矛盾。
export function planLoopsRotation(proj, lines, fenced, opts = {}) {
  const writeTime = !!opts.writeTime;
  const protect = Array.isArray(opts.protect) && opts.protect.length ? new Set(opts.protect) : null;
  const days = opts.days ?? tidyDays(proj);
  const cutoff = todayStr(new Date(Date.now() - days * DAY_MS)); // ISO 日期可直接字典序比较
  const stubCutoff = todayStr(new Date(Date.now() - tidyStubDays(proj) * DAY_MS));
  const today = todayStr();
  const dueDays = intentDueDays(proj);
  const out = [];
  const rotated = [];
  const expiredLines = [];
  let section = '';
  let doneCount = 0, snapshotCount = 0, sceneCount = 0, stubbed = 0, degraded = 0;
  let intentCount = 0, intentLive = 0;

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
          if (protect && protect.has(line)) { out.push(line); continue; }
          rot = 'snapshot'; snapshotCount++;
          if (TIDY_PENDING_RE.test(t)) { stub = tidyStub(t, snapDate); stubbed++; }
        } else if (!writeTime) {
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
    } else if (!writeTime && ind === 0 && section.startsWith('备注') && /^(?:-|\d+\.)\s/.test(line)) {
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
  // rotated 是行（含缩进子行），对外一律报「条」：完成态 / 快照 / 现场各数各的条目，加起来就是条数。
  // 早先回显拿行数当条数，括号里又按条分类，带子行的转存会对不上账（「转出 7 条」实为 5 条）。
  return {
    out, rotated, expiredLines, doneCount, snapshotCount, sceneCount, stubbed, degraded, intentCount, intentLive,
    entryCount: doneCount + snapshotCount + sceneCount,
  };
}

// 落盘一次转存：先归档后改棒（归档写失败时棒未动，重跑无重复）；空 rotated 只写主文件。
export function commitLoopsRotation(proj, file, out, rotated, meta, opts = {}) {
  const { eol, pendingPath, writer, label } = opts;
  const body = out.join(eol);
  const sourceAfter = body.endsWith(eol) ? body : `${body}${eol}`;
  let id = null;
  if (rotated.length) {
    const archivePath = path.join(proj.memDir, ARCHIVE_FILE);
    const archiveBody = rotated.join(eol);
    id = archiveTransferId(file, archivePath, archiveBody);
    const entries = meta.doneCount + meta.snapshotCount + (meta.sceneCount || 0);
    const detail = `完成态 ${meta.doneCount} · 焦点快照 ${meta.snapshotCount}`
      + (meta.sceneCount !== undefined ? ` · 现场 ${meta.sceneCount}` : '');
    appendArchiveBlock({
      sourcePath: file, archivePath, archiveBody, pendingPath, sourceAfter,
      banner: ARCHIVE_BANNER.split('\n').join(eol),
      header: `## ${todayStr()} ${nowTime()} ${label}（转出 ${entries} 条：${detail}）`,
    });
  }
  faultPoint('tidy-loops-source');
  writeText(file, sourceAfter);
  if (rotated.length) {
    faultPoint('tidy-after-source');
    clearArchivePending(pendingPath, id);
  }
  markWriter(proj, writer, 'memory');
}

// 写入时转存（UG-03）：focus / log --focus 成功写入接力棒后，在已持有的写锁内执行；
// 只搬过期换防快照（活环留桩）与完成态勾行，不取锁、不做并行检查、不写回显。
// opts.protect：本次写入刚留下的快照行，不转（见 planLoopsRotation）。
export function rotateLoopsOnWrite(proj, opts = {}) {
  const file = path.join(proj.memDir, 'open-loops.md');
  const pendingPath = path.join(proj.memDir, 'local', 'tidy-pending.json');
  recoverArchivePending(file, pendingPath);
  const md = readText(file);
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const fenced = fenceStates(lines);
  const plan = planLoopsRotation(proj, lines, fenced, { writeTime: true, protect: opts.protect });
  const result = {
    moved: plan.entryCount,
    doneCount: plan.doneCount,
    snapshotCount: plan.snapshotCount,
    stubbed: plan.stubbed,
    dest: ARCHIVE_FILE,
  };
  if (!plan.rotated.length) return result;
  commitLoopsRotation(proj, file, plan.out, plan.rotated, {
    doneCount: plan.doneCount, snapshotCount: plan.snapshotCount,
  }, { eol, pendingPath, writer: opts.writer || 'focus', label: '写入时转存' });
  return result;
}
