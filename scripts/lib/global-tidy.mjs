// global-tidy.mjs — 全局层瘦身（G2）
// 项目层的 tidy 有勾行转存 / 决策轮转 / 日志合并一整套，全局层一条都没有——
// 结果就是 profile / toolchain 只增不减，过期条目永远留在开场注入面里。
// 这里补三件机械可判的事：① [已废弃] 超量轮转到 <file>-archive.md（只搬不删）
// ② 各文件软预算预警 ③ 同主题多条列并条候选（合不合是语义判断，交 agent）。
// 全局层是跨项目共享状态：所有写操作走 lockForCommand(GLOBAL_HOME)。
import path from 'node:path';

import { GLOBAL_HOME, eolOf, exists, info, ok, readText, todayStr, warn, writeText } from './base.mjs';
import { lockForCommand } from './lock.mjs';
import { GLOBAL_CONTENT_FILES } from './prefs.mjs';
import { grams, jaccard } from './text-sim.mjs';

// 单文件软预算：全局层是每会话全量注入，不是档案柜
export const GLOBAL_BUDGET_BYTES = 12 * 1024;
// [已废弃] 攒够这么多条才轮转：太少就搬会让归档文件碎成一堆，也增加写风险
export const GLOBAL_DEPRECATED_THRESHOLD = 8;
// 同主题并条候选：2-gram 相似度下限与最短长度（太短的条目片段重合无意义）
export const GLOBAL_DUP_SIM = 0.55;
export const GLOBAL_DUP_MIN_LEN = 20;

const ENTRY_RE = /^-\s+\d{4}-\d{2}-\d{2}\s·/;

// 返回 { files, moved, dupCandidates, dryRun }
export function tidyGlobal(opts = {}) {
  const dryRun = !!opts.dryRun;
  const report = { files: [], moved: 0, dupCandidates: [], dryRun };
  if (!exists(GLOBAL_HOME)) return report;
  if (!dryRun) lockForCommand(GLOBAL_HOME, 'tidy --global');
  for (const f of GLOBAL_CONTENT_FILES) {
    const p = path.join(GLOBAL_HOME, f);
    const md = readText(p);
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
      overBudget: Buffer.byteLength(md, 'utf8') > GLOBAL_BUDGET_BYTES,
    });
    // ① 废弃轮转：整行搬到 <name>-archive.md，原文删除该行（目标文件只追加）
    if (deprecatedIdx.length >= GLOBAL_DEPRECATED_THRESHOLD) {
      const movedLines = deprecatedIdx.map(i => lines[i]);
      const archiveName = f.replace(/\.md$/, '-archive.md');
      const ap = path.join(GLOBAL_HOME, archiveName);
      if (!dryRun) {
        const prev = readText(ap) || `# ${f} 归档\n\n> 从 ${f} 轮转的 [已废弃] 条目（只搬不删；轮转日期 ${todayStr()}）。\n\n`;
        const out = `${prev.replace(/\s*$/, '')}\n\n${movedLines.join(eol)}${eol}`;
        writeText(ap, out);
        const keep = lines.filter((_, i) => !deprecatedIdx.includes(i));
        let rest = keep.join(eol);
        if (!rest.endsWith('\n')) rest += eol;
        writeText(p, rest);
      }
      report.moved += movedLines.length;
      if (!report.rotated) report.rotated = [];
      report.rotated.push({ f, count: movedLines.length, to: archiveName });
    }
    // ③ 同主题并条候选：同文件内两条条目 2-gram 高相似，人工判断是否同一件事的多个版本
    const entries = entryIdx
      .map(i => ({ i, body: lines[i].trim().replace(ENTRY_RE, '').replace(/\s*·\s*出处：.*$/, '').trim() }))
      .filter(e => e.body.length >= GLOBAL_DUP_MIN_LEN && !lines[e.i].includes('[已废弃') && !/<[^>\n]{2,}>/.test(e.body));
    for (let a = 0; a < entries.length; a++) {
      for (let b = a + 1; b < entries.length; b++) {
        const sim = jaccard(grams(entries[a].body), grams(entries[b].body));
        if (sim >= GLOBAL_DUP_SIM) {
          report.dupCandidates.push({ f, lineA: entries[a].i + 1, lineB: entries[b].i + 1, sim });
        }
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
    info(`全局 [已废弃] ${totalDepr} 条（单文件攒够 ${GLOBAL_DEPRECATED_THRESHOLD} 条才轮转）`);
  }
  for (const x of r.files) {
    const kb = (x.bytes / 1024).toFixed(1);
    if (x.overBudget) warn(`${x.f}: ${kb}KB 超 ${(GLOBAL_BUDGET_BYTES / 1024) | 0}KB 软预算：先轮转 [已废弃]、再并条，最后才考虑人工压缩`);
    else info(`${x.f}: ${kb}KB / 预算 ${(GLOBAL_BUDGET_BYTES / 1024) | 0}KB`);
  }
  if (r.dupCandidates.length) {
    warn(`全局同主题候选 ${r.dupCandidates.length} 对（相似度 ≥${GLOBAL_DUP_SIM}）：人工判断是否同一件事的多个版本，并条或标 [已废弃]`);
    for (const d of r.dupCandidates.slice(0, 5)) info(`  ${d.f}:${d.lineA} 与 :${d.lineB}（相似度 ${d.sim.toFixed(2)}）`);
    if (r.dupCandidates.length > 5) info(`  …其余 ${r.dupCandidates.length - 5} 对见标记处`);
  } else {
    info('全局同主题候选：无');
  }
}
