// reflect-governance.mjs — 反思判噪、学习停用词、全局报告与提醒消音
// 这一层拥有跨项目/全局状态的锁、写入与报告；命令路由仍由 reflect.mjs 负责。

import path from "node:path";

import { GLOBAL_HOME, daysBetween, envError, exists, info, ok, oneline, todayStr, userError } from "./base.mjs";
import { globalDismissPath, isGlobalScopeKey, isRejectedActive, isRejectedDateValid, isRejectedKey, readDismissedAt, writeDismissedAt } from "./candidates.mjs";
import { aggregateDismissedTerms, crossDismissCandidates, globalMemoryReady, learnedMinProjects, syncDismissExport, writeLearnedTable, readLearned } from "./learned.mjs";
import { lockForCommand } from "./lock.mjs";
import { GLOBAL_CONTENT_FILES } from "./prefs.mjs";
import { writeDismissTimestamp } from "./state.mjs";
import { scanGlobalTimeliness, timelinessDays } from "./timeliness.mjs";
import { touchActivity } from "./registry.mjs";
import { REFLECT_DISMISS_FILE, REFLECT_REMIND_DAYS } from "./reflect-read.mjs";
import { dismissedPath, findDuplicateGroupsIn, findStalePendingIn, newScanBucket, readDismissed } from "./reflect-read-extra.mjs";
import { cfgInt } from "./config.mjs";
import { debugDegraded } from "./diagnostics.mjs";
import { safeCommandToken } from "./args.mjs";

// 候选来源是全局视野，否决也应按全局记。列表同时展示两表。
// 拒绝值键（rej:<kind>:<hash>，B4b）是项目层候选级墓碑：写项目表、有 TTL，只抑制候选不删记忆原文。
function rejectKindOf(key) {
  return String(key || '').split(':')[1] || 'candidate';
}

function rejectStateText(terms, key, v, today, ttl) {
  if (isRejectedActive(terms, key, { today, ttlDays: ttl })) {
    const days = daysBetween(String(v && v.date || ''), today);
    return `剩余抑制 ${days < 0 ? ttl : Math.max(0, ttl - days)} 天`;
  }
  return isRejectedDateValid(v && v.date) ? '已过期（下次写入清理）' : '日期无效（不抑制）';
}

export function cmdDismiss(args, proj, opts = {}) {
  const dismiss = (args.options.dismiss || '').trim();
  const undismiss = (args.options.undismiss || '').trim();
  if (args.flags['list-dismissed']) {
    if (dismiss || undismiss) throw userError('--list-dismissed 不与 --dismiss/--undismiss 同用');
    const projectTerms = proj ? readDismissed(proj) : {};
    const globalTerms = readDismissedAt(globalDismissPath());
    const pKeys = Object.keys(projectTerms).sort();
    const gKeys = Object.keys(globalTerms).sort();
    if (!pKeys.length && !gKeys.length) { info('判噪记录为空：还没有候选被判定为噪声'); return; }
    const today = todayStr();
    const ttl = cfgInt(proj, 'reflect.rejectDays');
    ok(`已判噪 ${pKeys.length + gKeys.length} 条（这些候选不会再被提名）：`);
    for (const k of pKeys) {
      const v = projectTerms[k] || {};
      if (isRejectedKey(k)) {
        console.log(`  - [项目] ${k}（类型 ${rejectKindOf(k)}，${v.date || '无日期'}，${rejectStateText(projectTerms, k, v, today, ttl)}${v.reason ? `，${v.reason}` : ''}）`);
        continue;
      }
      console.log(`  - [项目] ${k}（${v.date || '无日期'}${v.reason ? `，${v.reason}` : ''}）`);
    }
    for (const k of gKeys) {
      const v = globalTerms[k] || {};
      console.log(`  - [全局] ${k}（${v.date || '无日期'}${v.reason ? `，${v.reason}` : ''}）`);
    }
    return;
  }
  if (dismiss && undismiss) throw userError('--dismiss 与 --undismiss 互斥：一次只处理一条');
  const term = dismiss || undismiss;
  if (!term) throw userError('用法：kom reflect --dismiss <词条或候选键> [--reason <原因>] | --undismiss <…> | --list-dismissed');
  if (/[\x00-\x1f\x7f]/.test(term)) throw userError('--dismiss/--undismiss 的键不能包含控制字符（换行、制表符等）');
  if (isRejectedKey(term) && !/^rej:[a-z]+:[0-9a-f]{10}$/.test(term)) {
    throw userError(`拒绝值候选键格式应为 rej:<类型>:<10位十六进制指纹>（收到：${term}）；请从 kom reflect 报告的候选行复制`);
  }
  if (dismiss && (args.flags.apply || args.flags.words)) throw userError('--dismiss 是判噪登记，不与 --apply/--words 同用');
  const rejKey = isRejectedKey(term);
  const globalScope = opts.globalScope || isGlobalScopeKey(term);
  if (globalScope) {
    if (!exists(GLOBAL_HOME)) throw envError(`全局记忆未初始化（${GLOBAL_HOME}）：先跑 kom init --global 再记录全局候选判噪`);
    lockForCommand(GLOBAL_HOME, 'reflect --dismiss');
  } else {
    if (!proj) throw userError('缺词判噪需要项目记忆：请在项目内执行；全局候选（cross:/dup: 开头）可在任意目录判噪；拒绝值候选（rej: 开头）属项目层，同样需要项目记忆');
    lockForCommand(proj.memDir, 'reflect --dismiss');
  }
  const tablePath = globalScope ? globalDismissPath() : dismissedPath(proj);
  const terms = readDismissedAt(tablePath);
  const today = todayStr();
  const ttl = cfgInt(proj, 'reflect.rejectDays');
  // 写路径清理纪律（B4b）：只在 --dismiss 写入时顺带清掉已过期的 rej: 项再落盘；
  // 读路径（reflect / improve / --list-dismissed）不清理，只读模式下也零写入。
  if (dismiss) {
    for (const k of Object.keys(terms)) {
      if (isRejectedKey(k) && !isRejectedActive(terms, k, { today, ttlDays: ttl })) delete terms[k];
    }
  }
  const existing = Object.keys(terms).find(k => k.toLowerCase() === term.toLowerCase());
  if (dismiss) {
    if (existing) {
      info(`「${existing}」已在判噪记录中（${terms[existing].date || '无日期'}），未重复写入；要改原因先 --undismiss`);
      return;
    }
    const reason = oneline(args.options.reason || '').trim();
    terms[term] = rejKey
      ? { date: today, reason, scope: 'project', kind: rejectKindOf(term), fp: term }
      : { date: today, reason, scope: globalScope ? String(term).split(':')[0] : 'term' };
    writeDismissedAt(tablePath, terms);
    if (rejKey) {
      ok(`已判噪：「${term}」${reason ? `（${reason}）` : ''}；${rejectKindOf(term)} 候选 ${ttl} 天内不再列出、也不被 --apply 机械合并（--undismiss 可撤销）`);
    } else {
      ok(`已判噪：「${term}」${reason ? `（${reason}）` : ''}；下次对应候选不再列出（--undismiss 可撤销）`);
    }
  } else {
    if (!existing) throw userError(`判噪记录里没有「${term}」；--list-dismissed 查看`);
    delete terms[existing];
    writeDismissedAt(tablePath, terms);
    ok(`已撤销判噪：「${existing}」，下次会重新列为候选`);
  }
  // 缺词判噪立刻回流到全局摘要（M4）：下一次任何项目跑 reflect 就能看到「已在 X 判噪」
  if (!globalScope && proj) {
    try {
      const ex = syncDismissExport(proj);
      if (ex && ex.ok === false && ex.reason && ex.reason !== 'no-global') {
        debugDegraded('判噪摘要回流', new Error(`跳过：${ex.reason}`));
      }
    } catch (e) { debugDegraded('判噪摘要回流', e); }
  }
  if (proj) touchActivity(proj);
}

// ---------- 学到的停用词维护（M4：--learn / --unlearn / --list-learned）----------
// 学习表是全局共享状态，写操作必须在全局锁内。三条硬规矩：
//   ① 只能学「已在 ≥N 个项目被判噪」的词——学习不是手写停用词表的后门；
//   ② 学习表不随项目撤销自动失效（人工确认高于自动汇总），但 --list-learned 会显示当前判噪项目数，
//      掉到 0 时明说「可撤销」——不替人做决定，也不让人忘了它为什么还在；
//   ③ 只存词 + 日期 + 来源项目 + 原因（原因由人写，不搬记忆正文）。
export function cmdLearned(args) {
  const learn = (args.options.learn || '').trim();
  const unlearn = (args.options.unlearn || '').trim();
  if (!globalMemoryReady()) throw envError(`全局记忆未初始化（${GLOBAL_HOME} 缺 profile.md）：先跑 kom init --global`);
  if (args.flags['list-learned']) {
    if (learn || unlearn) throw userError('--list-learned 不与 --learn/--unlearn 同用');
    const doc = readLearned();
    const keys = Object.keys(doc.terms).sort();
    if (!keys.length) {
      info('学到的停用词为空：缺词候选在 ≥2 个项目被判噪后，kom reflect --global 会列出可确认项');
      return;
    }
    const current = new Map(aggregateDismissedTerms().rows.map(r => [r.term.toLowerCase(), r]));
    ok(`已学停用词 ${keys.length} 个（所有项目都不再提名这些缺词候选）：`);
    for (const k of keys) {
      const v = doc.terms[k] || {};
      const cur = current.get(k.toLowerCase());
      const now = cur ? `${cur.count} 个项目` : '0 个项目（判噪已撤销，可 --unlearn）';
      console.log(`  - ${k}（学于 ${v.date || '无日期'}；来源 ${(v.projects || []).join('、') || '-'}；当前判噪 ${now}）`);
    }
    return;
  }
  if (learn && unlearn) throw userError('--learn 与 --unlearn 互斥：一次只处理一条');
  const term = learn || unlearn;
  if (!term) throw userError('用法：kom reflect --learn <词> [--reason <原因>] | --unlearn <词> | --list-learned');
  lockForCommand(GLOBAL_HOME, 'reflect --learn');
  const doc = readLearned();
  const existing = Object.keys(doc.terms).find(k => k.toLowerCase() === term.toLowerCase());
  if (learn) {
    const hit = aggregateDismissedTerms().rows.find(r => r.term.toLowerCase() === term.toLowerCase());
    if (!hit) throw userError(`「${term}」不在判噪摘要里：只有被项目判噪过的词才能学成停用词（先在项目里 kom reflect --dismiss <词>）`);
    if (hit.count < learnedMinProjects()) {
      throw userError(`「${hit.term}」只有 ${hit.count} 个项目判噪（需 ≥${learnedMinProjects()}）：单项目噪声留在项目表即可，不跨项目生效`);
    }
    if (existing) {
      info(`「${existing}」已在学习表中（${doc.terms[existing].date || '无日期'}），未重复写入；要改原因先 --unlearn`);
      return;
    }
    const reason = oneline(args.options.reason || '').trim();
    const projects = hit.sources.map(s => s.name);
    doc.terms[hit.term] = { date: todayStr(), projects, count: hit.count, reason };
    writeLearnedTable(doc.terms);
    ok(`已学停用词：「${hit.term}」（${hit.count} 个项目判噪：${projects.join('、')}）`);
    info('此后所有项目的 reflect 不再提名该缺词候选；撤销：kom reflect --unlearn <词>');
    return;
  }
  if (!existing) throw userError(`学习表里没有「${term}」；kom reflect --list-learned 查看`);
  delete doc.terms[existing];
  writeLearnedTable(doc.terms);
  ok(`已撤销学习停用词：「${existing}」，缺词候选会重新提名（若仍有项目判噪）`);
}

export function dismissReflectRemind(proj) {
  writeDismissTimestamp(path.join(proj.memDir, 'local', 'reflect', REFLECT_DISMISS_FILE), 'reflect --stale-ok');
}

// 全局层反思（--global，G3）：把项目层三检测器作用于 profile / coding-style / toolchain。
// 只报告不自动改写——全局层是跨项目共享状态、写频数周级，自动改比漏改危险；
// 语义层口径也不同：只认跨项目稳定的知识，项目专属内容应降级回项目层。
// 跨项目判噪回流段（M4）：扫了多少必须写出来——「没有要回流的词」与「一个项目都没导出」是两件事
function crossDismissLines(cross) {
  const { rows, reached = 0, scanned, learnedCount } = cross;
  const out = [
    `跨项目判噪回流：${rows.length} 个词在 ≥${learnedMinProjects()} 个项目被判噪`
    + `（已导出 ${scanned.projects} 个项目摘要 / ${scanned.entries} 条判噪记录；确认后进学习停用词，所有项目不再提名）`,
  ];
  if (!rows.length) {
    if (reached) out.push(`  （无待确认项：${reached} 个词已达门槛，已全部学过——--list-learned 查看）`);
    else if (scanned.projects) out.push(`  （无：单项目判噪留在项目表，够 ${learnedMinProjects()} 个项目才回流）`);
    else out.push('  （无：还没有项目导出判噪摘要——先在各项目跑一次 kom reflect）');
  }
  for (const r of rows.slice(0, 10)) {
    const src = r.sources.map(s => `${s.name}${s.date ? ` ${s.date}` : ''}`).join('、');
    out.push(`  - ${r.term}（${r.count} 个项目：${src}）`);
    out.push(`    确认噪声：${safeCommandToken(r.term) ? `kom reflect --learn ${r.term} --reason "<为什么是噪声>"` : '需人工核对，不生成命令'}`);
  }
  if (rows.length > 10) out.push(`  …另有 ${rows.length - 10} 个未逐条列出`);
  if (learnedCount) out.push(`已学停用词 ${learnedCount} 个（kom reflect --list-learned 查看；--unlearn <词> 撤销）`);
  return out.join('\n');
}

export function cmdReflectGlobal() {
  if (!exists(GLOBAL_HOME)) throw envError(`全局记忆未初始化（${GLOBAL_HOME} 不存在）：先跑 kom init --global`);
  const files = GLOBAL_CONTENT_FILES;
  const scan = { dup: newScanBucket(), stale: newScanBucket(), global: newScanBucket() };
  const dups = findDuplicateGroupsIn(GLOBAL_HOME, files, scan.dup);
  const stale = findStalePendingIn(GLOBAL_HOME, files, scan.stale, cfgInt(null, 'reflect.staleDays'));
  const tl = scanGlobalTimeliness(scan.global);
  const cross = crossDismissCandidates();
  const scanText = `扫描量：重复结论 ${scan.dup.files} 文件/${scan.dup.entries} 条目 · 待确认老化 ${scan.stale.files}/${scan.stale.entries}`
    + ` · 全局时效 ${scan.global.files} 文件/${scan.global.entries} 条目`
    + ` · 判噪摘要 ${cross.scanned.projects} 项目/${cross.scanned.entries} 词`;
  const lines = [`# kom reflect --global — 全局层反思候选（${todayStr()}）`, '', `全局目录：${GLOBAL_HOME}`, scanText];
  if (!dups.length && !stale.length && !tl.pending.length && !tl.expired.length && !cross.rows.length) {
    // 零候选时也要交代回流账（导出过多少 / 学了多少）——否则「全都学过了」与「没跑」长得一样
    if (cross.learnedCount || cross.scanned.projects) {
      lines.push('');
      lines.push(crossDismissLines(cross));
    }
    lines.push('');
    lines.push('无候选：全局层未发现重复结论 / 待确认老化 / 时效问题 / 跨项目判噪回流（零候选 ≠ 零扫描，见上行扫描量）。');
    console.log(lines.join('\n'));
    return;
  }
  lines.push('');
  lines.push(`重复结论条目：${dups.length} 组（人工并条：同文多条保留最新一条，旧条目标 [已废弃]）`);
  for (const g of dups.slice(0, 10)) {
    lines.push(`  - ${g.file} ${g.items.map(it => `行 ${it.line}${it.date ? `（${it.date}）` : ''}`).join(' 与 ')}：「${g.key.slice(0, 60)}」`);
  }
  lines.push(`[待确认] 超 ${cfgInt(null, 'reflect.staleDays')} 天：${stale.length} 条`);
  for (const s of stale.slice(0, 10)) lines.push(`  - ${s.file}:${s.line}（${s.date}，${s.days} 天前）${s.text}`);
  lines.push(`时效：[待验证] 超 ${timelinessDays()} 天 ${tl.pending.length} 条；[已过期] 悬空 ${tl.expired.length} 条；[已验证] ${tl.verified} 条`);
  for (const p of tl.pending.slice(0, 5)) lines.push(`  - 待验证 ${p.file}:${p.line}（${p.date}，${p.days} 天前）`);
  for (const e of tl.expired.slice(0, 5)) lines.push(`  - 悬空 ${e.file}:${e.line} → 见 ${e.target || '（空）'}`);
  lines.push('');
  lines.push(crossDismissLines(cross));
  lines.push('');
  lines.push('全局层只报告不自动改写（跨项目共享状态）：重复条目人工并条；过期条目按 memory-hygiene 补 [已过期 → 见 X]；项目专属内容降级回项目层');
  console.log(lines.join('\n'));
}


export function cmdReflectStaleOk(proj) {
  lockForCommand(proj.memDir, "reflect --stale-ok");
  dismissReflectRemind(proj);
  ok(`反思提醒已消音 ${REFLECT_REMIND_DAYS} 天（写入新快照自然恢复提醒周期）`);
}
