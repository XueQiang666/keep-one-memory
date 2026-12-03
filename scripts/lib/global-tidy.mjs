// global-tidy.mjs — 全局层瘦身（G2）
// 项目层的 tidy 有勾行转存 / 决策轮转 / 日志合并一整套，全局层一条都没有——
// 结果就是 profile / toolchain 只增不减，过期条目永远留在开场注入面里。
// 这里补三件机械可判的事：① [已废弃] 超量轮转到 <file>-archive.md（只搬不删）
// ② 各文件软预算预警 ③ 同主题多条列并条候选（合不合是语义判断，交 agent）。
// 全局层写契约（与 prefs.mjs 同源，改一侧必须对另一侧）：pref 只追加不改删；
// 本模块只搬不删且幂等（archiveMarker），两者共用 lockForCommand(GLOBAL_HOME)。
import path from 'node:path';

import { GLOBAL_HOME, eolOf, exists, faultPoint, info, ok, readForRewrite, todayStr, warn, writeText } from './base.mjs';
import { candidateKey, globalDismissPath, isDismissed, readDismissedAt } from './candidates.mjs';
import { entryBody } from './entries.mjs';
import { lockForCommand } from './lock.mjs';
import { appendArchiveBlock, archiveTransferId, clearArchivePending, recoverArchivePending } from './archive.mjs';
import { pairwisePairs } from './pairwise.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { grams } from './text-sim.mjs';
import { cfgInt, cfgNum } from './config.mjs';

// 单文件软预算：全局层是每会话全量注入，不是档案柜。
// 三个跨项目参数的单点都在 config.defaults.json（scope=global），项目配置不可覆盖。
export function globalBudgetBytes() {
  return cfgInt(null, 'global.budgetKB') * 1024;
}
// [已废弃] 攒够这么多条才轮转：太少就搬会让归档文件碎成一堆，也增加写风险
export function globalDeprecatedThreshold() {
  return cfgInt(null, 'global.deprecatedThreshold');
}
// 同主题并条候选：相似度取 rewrite 档（同一句话的改写），最短长度防短片段巧合
export function globalDupSim() {
  return cfgNum(null, 'global.dupSim');
}
export const GLOBAL_DUP_MIN_LEN = 20;

const ENTRY_RE = /^-\s+\d{4}-\d{2}-\d{2}\s·/;

// 返回 { files, moved, dupCandidates, truncated, cap, dryRun }
// truncated：超两两比较上限而没参与并条比对的条目 [{ f, count }]——超限降级必须可数。
export function tidyGlobal(opts = {}) {
  const dryRun = !!opts.dryRun;
  const proj = opts.proj || null;
  const cap = cfgInt(proj, 'cross.pairwiseMaxEntries');
  const report = { files: [], moved: 0, dupCandidates: [], truncated: [], cap, dryRun };
  if (!exists(GLOBAL_HOME)) return report;
  if (!dryRun) lockForCommand(GLOBAL_HOME, 'tidy --global');
  const pendingPath = path.join(GLOBAL_HOME, 'local', 'tidy-pending.json');
  // 全局判噪表：人工否决过的并条候选不再列出（键 = dup:两条正文排序后的内容哈希）
  const dismissed = readDismissedAt(globalDismissPath());
  for (const f of GLOBAL_CONTENT_FILES) {
    const p = path.join(GLOBAL_HOME, f);
    if (!dryRun) recoverArchivePending(p, pendingPath);
    // 严格读取：文件不存在跳过；权限/占用错误必须显式失败——静默跳过会让
    // 「轮转未发生」被报告成「[已废弃] 0 条」，等于说谎
    const md = readForRewrite(p);
    if (!md) continue;
    const lines = md.split(/\r?\n/);
    const eol = eolOf(md);
    const entryIdx = [];
    const deprecatedIdx = [];
    lines.forEach((line, i) => {
      if (!ENTRY_RE.test(line.trim())) return;
      entryIdx.push(i);
      if (line.includes('[已废弃')) deprecatedIdx.push(i);
    });
    report.files.push({
      f,
      bytes: Buffer.byteLength(md, 'utf8'),
      deprecated: deprecatedIdx.length,
      overBudget: Buffer.byteLength(md, 'utf8') > globalBudgetBytes(),
    });
    // ① 废弃轮转：整行搬到 <name>-archive.md（只搬不删：主文件移除该行，归档保留原文）。
    // 归档读取走严格边界：不可读时拒绝覆盖历史；同批原文已归档（归档成功、主文件没写成）
    // 则只清主文件、不再追加——与项目层 tidy 同一幂等契约。
    if (deprecatedIdx.length >= globalDeprecatedThreshold()) {
      const movedLines = deprecatedIdx.map(i => lines[i]);
      const archiveName = f.replace(/\.md$/, '-archive.md');
      const ap = path.join(GLOBAL_HOME, archiveName);
      if (!dryRun) {
        const archiveBody = movedLines.join(eol);
        const ap = path.join(GLOBAL_HOME, archiveName);
        const id = archiveTransferId(p, ap, archiveBody);
        const banner = [`# ${f} 归档`, '', `> 从 ${f} 轮转的 [已废弃] 条目（只搬不删；轮转日期 ${todayStr()}）。`, ''].join(eol);
        const keep = lines.filter((_, i) => !deprecatedIdx.includes(i));
        let rest = keep.join(eol);
        if (!rest.endsWith('\n')) rest += eol;
        appendArchiveBlock({
          sourcePath: p, archivePath: ap, archiveBody, pendingPath, sourceAfter: rest, banner,
          header: `## ${todayStr()} 全局废弃轮转（${movedLines.length} 条）`,
        });
        faultPoint('tidy-global-source');
        writeText(p, rest);
        faultPoint('tidy-after-source');
        clearArchivePending(pendingPath, id);
      }
      report.moved += movedLines.length;
      if (!report.rotated) report.rotated = [];
      report.rotated.push({ f, count: movedLines.length, to: archiveName });
    }
    // ③ 同主题并条候选：同文件内两条条目 2-gram 高相似，人工判断是否同一件事的多个版本
    const entries = entryIdx
      .filter(i => !lines[i].includes('[已废弃'))
      .map(i => ({ i, body: entryBody(lines[i]) }))
      .filter(e => e.body && e.body.length >= GLOBAL_DUP_MIN_LEN);
    if (entries.length > cap) {
      report.truncated.push({ f, count: entries.length - cap });
      entries.length = cap;
    }
    const pairs = pairwisePairs(entries.map(e => grams(e.body)), globalDupSim());
    for (const p of pairs) {
      const key = candidateKey('dup', [entries[p.a].body, entries[p.b].body].sort().join('\n'));
      if (!isDismissed(dismissed, key)) {
        report.dupCandidates.push({ f, lineA: entries[p.a].i + 1, lineB: entries[p.b].i + 1, sim: p.sim, key });
      }
    }
  }
  report.dupCandidates.sort((a, b) => b.sim - a.sim);
  return report;
}

export function reportGlobalTidy(r) {
  const dry = r.dryRun ? '（预演）' : '';
  if (r.rotated) {
    for (const x of r.rotated) ok(`全局废弃轮转${dry}：[已废弃] ${x.count} 条 ${x.f} → ${x.to}（只搬不删）`);
  } else {
    const totalDepr = r.files.reduce((n, x) => n + x.deprecated, 0);
    info(`全局 [已废弃] ${totalDepr} 条（单文件攒够 ${globalDeprecatedThreshold()} 条才轮转）`);
  }
  for (const x of r.files) {
    const kb = (x.bytes / 1024).toFixed(1);
    if (x.overBudget) warn(`${x.f}: ${kb}KB 超 ${(globalBudgetBytes() / 1024) | 0}KB 软预算：先轮转 [已废弃]、再并条，最后才考虑人工压缩`);
    else info(`${x.f}: ${kb}KB / 预算 ${(globalBudgetBytes() / 1024) | 0}KB`);
  }
  const truncated = (r.truncated || []).reduce((n, x) => n + x.count, 0);
  if (truncated) {
    warn(`全局并条比对已截断 ${truncated} 条（上限 ${r.cap}）：${r.truncated.map(x => `${x.f} ${x.count} 条`).join('、')}；调大 kom config set cross.pairwiseMaxEntries <n> --basis "<依据>"`);
  }
  if (r.dupCandidates.length) {
    warn(`全局同主题候选 ${r.dupCandidates.length} 对（相似度 ≥${globalDupSim()}）：人工判断是否同一件事的多个版本，并条或标 [已废弃]`);
    for (const d of r.dupCandidates.slice(0, 5)) info(`  ${d.f}:${d.lineA} 与 :${d.lineB}（相似度 ${d.sim.toFixed(2)}，key ${d.key}）`);
    if (r.dupCandidates.length > 5) info(`  …其余 ${r.dupCandidates.length - 5} 对见标记处`);
    info('  否决某对候选：kom reflect --dismiss <key> --reason "<不是同一主题>"');
  } else {
    info('全局同主题候选：无');
  }
}
