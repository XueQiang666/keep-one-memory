// recall.mjs — 读侧：recall（开场清单）与 status（健康度）
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, GLOBAL_FILES, GLOBAL_HOME, PROJECT_FILES, SKILL_DIR, captureStdout, daysBetween, exists, info, isPlaceholderLine, ok, readText, sanitizeTerminalText, stripComments, todayStr, warn } from './base.mjs';
import { daysAgoLocal } from './date.mjs';
import { readOnlyMode, safeCommandToken } from './args.mjs';
import { batchFileInFlight, parseBatchState, parseCards, watermarkGap } from './batch-state.mjs';
import { gitScene, gitWorktrees, hasLinkedWorktrees } from './git.mjs';
import { logInjectCapBytes, nextInjectCap } from './limits.mjs';
import { cfgInt, configDegradeNote, readOverrides } from './config.mjs';
import { logMonthEnd, planDailyTrim, recentLogs } from './logs.mjs';
import { ITEM_LINE_RE, OPEN_CHECKBOX_RE, QUOTE_LINE_RE, SECTION_CURRENT_FOCUS_RE, SECTION_NEXT_RE, SECTION_NOTES_RE, SECTION_PENDING_RE, conflictRanges, countPendingMarks, fenceStates, firstOpenItem, isSnapshotLine, logSectionOf, searchUnits, sectionBounds } from './markdown.mjs';
import { memVersion, noteVer, crossWorktreeActivity, parallelSessionSuspected, readLastBranch } from './memory.mjs';
import { DECISIONS_ARCHIVE_FILE, OWNERS_FILE, isNavFile } from './paths.mjs';
import { CHAT_APPROVAL_TAG, PENDING_PREF_PREFIX, PREF_STALE_DAYS, chatApprovalMessage, pendingPrefMessage, scanGlobalEntries } from './prefs.mjs';
import { MEM_DIR_RELS, findProject, samePath } from './project.mjs';
import { SEARCH_STATS_FILE, relatedLayerProblems, relatedLayers } from './search.mjs';
import { lastMetric, readMetrics } from './metrics.mjs';
import { scaleStatusBlock } from './scale.mjs';
import { runSections } from './report.mjs';
import { RECALL_DEDUPE_MS, lastPresentedMs, readPresented, recordPresented } from './presented.mjs';
import { WRAPUP_DISMISS_DAYS, dismissWrapup, lessonStats, wrapupNote } from './wrapup.mjs';
import { pendingNote, unclosedNote } from './capture.mjs';
import { SESSION_WINDOW_DAYS, summarize as summarizeSessions } from './pending.mjs';
import { STALE_DISMISS_DAYS, staleDismissed } from './stale.mjs';
import { scanGlobalTimeliness, timelinessDays } from './timeliness.mjs';
import { findCrossProjectPatterns, crossSimMin, pairwiseMaxEntries } from './cross.mjs';
import { crossDismissCandidates, learnedMinProjects } from './learned.mjs';
import { evalCoverage, findMissLedger, formatReflectSummary, pendingExperienceCount, reflectLastSummary, reflectReminder } from './reflect-read.mjs';
import { collectDrift, formatDriftHead, formatDriftItem } from './drift.mjs';
import { coldFiles } from './hits.mjs';
import { formatHealthIssues, readHealth } from './health.mjs';
import { decisionsWarnBytes, loopsBudgetBytes, loopsStats } from './memory-stats.mjs';
import { PART_NAMES, fitInjectionBudget, memoryData } from './injection.mjs';
import { handoffNotices } from './handoff-read.mjs';
import { clipDecisionTitle, liveDecisions, sortDecisionsRecent } from './decisions-read.mjs';
import { projectRegistered } from './registry-read.mjs';
import { inlinePrefProblems, loadEditorEntries, pointerPathProblems } from './wire.mjs';
import { borrowHint, briefPitfalls, recentChangedPaths } from './pitfalls-read.mjs';
import { faultPoint } from './io.mjs';

// O-01 导入守卫：入口按需加载时，启动路径不应加载本模块
faultPoint('import:recall');

// ---------- recall ----------

// 姊妹工作区摘要：worktree 并发的另一边在做什么——分支 / 焦点 / MEMVER / 最后修改。
// 每个 worktree 的记忆轨随各自分支检出，互不影响；这里只读不写，供开场对分工用。
export function siblingDigests(proj) {
  const out = [];
  if (!hasLinkedWorktrees(proj.root)) return out;
  for (const w of (gitWorktrees(proj.root) || [])) {
    if (samePath(w.dir, proj.root)) continue;
    const digest = { dir: w.dir, branch: w.branch || '未知', text: '' };
    let memDir = null;
    for (const rel of MEM_DIR_RELS) {
      const cand = path.join(w.dir, rel);
      if (exists(path.join(cand, 'INDEX.md'))) { memDir = cand; break; }
    }
    if (!memDir) {
      digest.text = '记忆层未初始化（那边还没跑 kom init）';
      out.push(digest);
      continue;
    }
    const mv = memVersion({ memDir });
    const lines = (readText(path.join(memDir, 'open-loops.md')) || '').split(/\r?\n/);
    let focus = firstOpenItem(lines, SECTION_CURRENT_FOCUS_RE) || '';
    if (focus.length > 60) focus = `${focus.slice(0, 60)}…`;
    const parts = [`焦点 ${focus || '（空）'}`, `MEMVER ${mv.ver}`];
    if (mv.ver !== '-') parts.push(`最后修改 ${mv.latest}`);
    digest.text = parts.join(' · ');
    out.push(digest);
  }
  return out;
}

// 接力棒「备注 / 现场状态」中的跨机器现场声明；null = 未声明。
// 现场干净 ≠ 没有在途工作：声明（未提交改动已推远程 / 仅在另一台机器）优先于本机 SCENE 的「干净」。
// 触发词契约：只保证识别 capture-rules 两条黄金格式 + 否定形态（未推/没推）；
// 偏离格式的兜底是 agent 通读接力棒（recall 协议），不是正则——不做自然语言打地鼠
const DECL_REMOTE_RE = /已推|已推送/;
const DECL_MACHINE_RE = /仅在|另一台|别的机器|勿动|未推|没推/;

function sceneDeclaration(proj) {
  if (!proj) return null;
  const md = readText(path.join(proj.memDir, 'open-loops.md'));
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  const sec = sectionBounds(lines, SECTION_NOTES_RE);
  if (!sec) return null;
  for (const l of lines.slice(sec.start, sec.end)) {
    const m = l.match(/现场[：:]\s*(.+)$/);
    if (!m) continue;
    if (DECL_REMOTE_RE.test(m[1])) return { type: 'remote', text: l.trim() };
    if (DECL_MACHINE_RE.test(m[1])) return { type: 'machine', text: l.trim() };
  }
  return null;
}


// 摘要注入阈值：必读集里的接力棒是唯一没有天然上限的工作内存。超过 budget.batonDigestKB 时
// recall 只输出焦点 / 下一步前 budget.nextInjectItems 条 / 现场，全文按需读——摘要省的是每会话
// 全量注入的固定成本，不是把信息藏起来（路径与「全文按需」提示都在）。小棒保持原样：读全量更简单也更完整。
// 阈值与条数单点：config.defaults.json · budget.batonDigestKB / budget.nextInjectItems
// （条数曾硬编码与 config 双源，调参不生效——F-14 接回参数单点）
const BATON_DIGEST_CLIP = 120;

// 摘要截断（RC-03 C）：切在语义边界，并标注丢掉多少字。
// 原实现直接 slice(n)+'…'，实测把「下一步」第 1 条切在 `…；前…`，丢掉尾部
// 「前置已清：安装点均 0.0.121」——正是收尾要对账的闭环残留；读者也无法判断
// 省略号后面是 2 个字还是 200 个字。现在在窗口后 20% 内找最近的标点断开，
// 找不到才硬切，行尾统一带「（+N 字）」。
const CLIP_BREAK_RE = /[；。，、·]/;
export function clipLine(s, n) {
  const t = s.trim();
  if (t.length <= n) return t;
  const from = Math.floor(n * 0.8);
  const tail = t.slice(from, n);
  let cut = n;
  for (let i = tail.length - 1; i >= 0; i--) {
    if (CLIP_BREAK_RE.test(tail[i])) { cut = from + i; break; }
  }
  return `${t.slice(0, cut)}…（+${t.length - cut} 字）`;
}

// 大棒摘要：只给开场恢复必需的三样——焦点、下一步前 budget.nextInjectItems 条、现场；其余计数与路径提示。
// 返回 null = 棒不存在/未超阈值（调用方沿用原 PROJECT 路径行）。
function batonDigest(proj) {
  const file = path.join(proj.memDir, 'open-loops.md');
  const md = readText(file);
  if (!md) return null;
  const bytes = Buffer.byteLength(md, 'utf8');
  if (bytes <= cfgInt(proj, 'budget.batonDigestKB') * 1024) return null;
  const lines = md.split(/\r?\n/);
  const fenced = fenceStates(lines);
  const kb = `${(bytes / 1024).toFixed(1)}KB`;
  const out = [`PROJECT ${file}（摘要注入：${kb} > ${cfgInt(proj, 'budget.batonDigestKB')}KB；全文按需读）`];
  const sectionLines = (re) => {
    const sec = sectionBounds(lines, re, fenced);
    if (!sec) return [];
    const picked = [];
    for (let i = sec.start; i < sec.end; i++) if (!fenced[i]) picked.push(lines[i]);
    return picked;
  };

  const focus = sectionLines(SECTION_CURRENT_FOCUS_RE).map(l => l.trim())
    .filter(l => l && !QUOTE_LINE_RE.test(l) && ITEM_LINE_RE.test(l))
    .map(l => clipLine(l.replace(/^(?:-|\d+\.)\s*\[(?: |x|~)\]\s*/, ''), 160));
  out.push(`  焦点：${memoryData(focus.length ? focus.join(' / ') : '（空）')}`);

  const nextAll = sectionLines(SECTION_NEXT_RE).filter(l => ITEM_LINE_RE.test(l));
  if (nextAll.length) {
    const digestNext = cfgInt(proj, 'budget.nextInjectItems');
    // 真待办优先：非快照条目先占前 N 位，换防快照排在其后（各组内部保持文件顺序），
    // 总数仍按 nextAll 统计——被挤掉的应是历史而不是待办；无快照时顺序与旧输出逐字节一致。
    const nextOrdered = [
      ...nextAll.filter(l => !isSnapshotLine(l)),
      ...nextAll.filter(l => isSnapshotLine(l)),
    ];
    out.push(`  下一步（前 ${Math.min(nextAll.length, digestNext)}/${nextAll.length} 条）：`);
    for (const l of nextOrdered.slice(0, digestNext)) out.push(`    ${memoryData(clipLine(l, BATON_DIGEST_CLIP))}`);
    if (nextAll.length > digestNext) out.push(`    …其余 ${nextAll.length - digestNext} 条与全文见同路径`);
  } else {
    out.push('  下一步：（空）');
  }

  const pending = sectionLines(SECTION_PENDING_RE).filter(l => OPEN_CHECKBOX_RE.test(l.trim())).length;
  const scene = sectionLines(SECTION_NOTES_RE).map(l => l.trim())
    .filter(l => l && ITEM_LINE_RE.test(l)).slice(-1)[0] || '';
  const debug = lines.some((l, i) => !fenced[i] && /^###\s*调试现场/.test(l.trim()));
  out.push(`  其余：悬而未决 ${pending} 条${scene ? ` · 现场 ${memoryData(clipLine(scene, 160))}` : ''}${debug ? ' · 有调试现场块（按需读全文）' : ''}`);
  out.push('# 以上为摘要：细节与旧账读全文（同路径），通常开场不必读');
  return out.join('\n');
}

// AF-2 半状态对账（recall / status 共用，只读）：start/done 都是「先写卡、后写焦点」，
// kill 在两次写之间会留下「卡已流转、焦点还停在上一态」。判定只认 batch 写过的水印形态
// （见 batch-state.watermarkGap），人手改过焦点就不判——宁可漏报，不误报。
function batchHalfState(proj) {
  const bDir = path.join(proj.memDir, 'batches');
  const curName = (readText(path.join(bDir, '.current')) || '').trim();
  if (!curName || !/\.md$/i.test(curName) || /[/\\]/.test(curName)) return null;
  const md = readText(path.join(bDir, curName));
  if (!md) return null;
  const lines = md.split(/\r?\n/);
  // 只看在途批次：.current 指向已关闭批次（close 中断在删指针前）是另一条恢复路径，
  // 这里不判——对账的是「卡态已推进、水位没跟上」，关闭批次没有水位可推。
  if (parseBatchState(lines).state !== 'inFlight') return null;
  const name = (lines.find(l => l.startsWith('# 批次：')) || '').replace(/^# 批次：/, '').trim();
  const loops = (readText(path.join(proj.memDir, 'open-loops.md')) || '').split(/\r?\n/);
  const focus = firstOpenItem(loops, SECTION_CURRENT_FOCUS_RE) || '';
  const gap = watermarkGap(name, parseCards(lines), focus);
  if (!gap) return null;
  if (gap.kind === 'exec-stale') {
    const done = gap.mark === 'x' ? '完成' : '不在途';
    if (!safeCommandToken(gap.id) || (gap.next && !safeCommandToken(gap.next))) {
      return `批次半状态：焦点还写着「执行 ${gap.id}」，但卡 ${gap.id} 已${done}——检测到不安全卡号，需人工核对后再恢复，不生成命令`;
    }
    const fix = gap.next
      ? `继续就跑 kom batch start ${gap.next}（会重推水位）`
      : '收尾就跑 kom batch close（会重推水位）';
    return `批次半状态：焦点还写着「执行 ${gap.id}」，但卡 ${gap.id} 已${done}——卡态已落盘、水位没跟上（两次写之间被中断）；${fix}`;
  }
  if (!safeCommandToken(gap.id) || !safeCommandToken(gap.prev)) {
    return `批次半状态：卡 ${gap.id} 已在途，但焦点水位含不安全卡号，需人工核对后再恢复，不生成命令`;
  }
  return `批次半状态：卡 ${gap.id} 已在途，但焦点还停在「${gap.prev} ✅ → 下一步 ${gap.id}」——start 的卡态已落盘、水位没跟上；跑 kom batch start ${gap.id} 幂等补水位`;
}

// 观测 / 教学类行的折叠标记：默认输出只保留数据层与行动层，这些行折叠为一行计数；
// --verbose 原样展开（与折叠前的全量输出逐字一致）。标记只在本模块内部流转，写 stdout 前剥离。
const FOLD_MARK = String.fromCharCode(0xE000) + 'KOMFOLD' + String.fromCharCode(0xE000);
const NL = String.fromCharCode(10);
const foldLog = (line) => console.log(`${FOLD_MARK}${line}`);

// 注入预算截断：行 + 可选尾行（分母 / 计数）合计不超 capBytes；至少保留 1 行（首行必给）。
// tailOf(k) 返回第 k 行时需要的尾行文本（不需要返回空串）。
function fitRowsByBytes(rows, capBytes, tailOf) {
  const bytes = (line) => Buffer.byteLength(line, 'utf8') + 1;
  const total = (picked, tail) => picked.reduce((n, r) => n + bytes(r), 0) + (tail ? bytes(tail) : 0);
  for (let k = rows.length; k >= 1; k--) {
    const picked = rows.slice(0, k);
    const tail = tailOf(k);
    if (total(picked, tail) <= capBytes) return { picked, tail };
  }
  const picked = rows.slice(0, 1);
  return { picked, tail: tailOf(picked.length) };
}

function foldObservational(raw, verbose) {
  const lines = String(raw || '').split(NL);
  if (verbose) return lines.map(l => (l.startsWith(FOLD_MARK) ? l.slice(FOLD_MARK.length) : l)).join(NL);
  let count = 0;
  let at = -1;
  const out = [];
  for (const line of lines) {
    if (line.startsWith(FOLD_MARK)) {
      count++;
      if (at === -1) at = out.length;
      continue;
    }
    out.push(line);
  }
  if (count) out.splice(at, 0, `# 观测/教学类 ${count} 行已折叠（--verbose 展开）`);
  return out.join(NL);
}

// 日志预算是否真的达到 tidy 可搬条件：单日看 planDailyTrim（与 tidy 同一份计划），
// 总量看是否有日报会被月度合并（>logMergeDays 或总量超限且存在 >logMergeMinAgeDays 的日报）。
// 只按文件字节会误报「→ kom tidy --dry-run 无事可做」（结论/未竟占满单日、或只有近期日报超总量）。
function logsBudgetOver(proj) {
  const dir = path.join(proj.memDir, 'log');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return false; }
  const dailies = names.filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort();
  if (!dailies.length) return false;
  const dailyCap = cfgInt(proj, 'budget.logDailyCapKB') * 1024;
  for (const f of dailies) {
    let md = '';
    try { md = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
    if (planDailyTrim(md, dailyCap)) return true;
  }
  const totalCap = cfgInt(proj, 'budget.logTotalKB') * 1024;
  const cutoff = daysAgoLocal(cfgInt(proj, 'budget.logMergeDays'));
  const minAge = daysAgoLocal(cfgInt(proj, 'budget.logMergeMinAgeDays'));
  const selected = new Set(dailies.filter(f => f.slice(0, 10) < cutoff));
  const sizeOf = (f) => { try { return fs.statSync(path.join(dir, f)).size; } catch { return 0; } };
  let total = dailies.reduce((n, f) => n + (selected.has(f) ? 0 : sizeOf(f)), 0);
  if (total > totalCap) {
    for (const f of dailies) {
      if (selected.has(f) || f.slice(0, 10) >= minAge) continue;
      selected.add(f);
      total -= sizeOf(f);
      if (total <= totalCap) break;
    }
  }
  return selected.size > 0;
}

// 开场只读治理提示（卡 03）：只列 tidy 能处理的超线项，按优先级取前 2 项，行 ≤120B；
// 待反思由独立的默认可见短行承担（指向 kom reflect），不混进 tidy 指路。
function governanceItems(proj) {
  const items = [];
  const st = loopsStats(proj);
  if (st && st.bytes > loopsBudgetBytes(proj)) items.push('接力棒超预算');
  const dec = readText(path.join(proj.memDir, 'decisions.md')) || '';
  if (Buffer.byteLength(dec, 'utf8') > decisionsWarnBytes(proj)) items.push('决策库超预警');
  if (logsBudgetOver(proj)) items.push('日志超限');
  return items;
}

export function cmdRecall(opts = {}) {
  const proj = findProject(opts.cwd || CWD);
  const verbose = !!(opts.verbose || opts.flags?.verbose);
  const ro = readOnlyMode();
  const par = proj ? parallelSessionSuspected(proj) : null;
  const captured = captureStdout(() => {
    const meta = renderRecall({ ...opts, parallel: par });
    if (proj && !ro && !opts.boot && !opts.renderOnly) {
      try {
        const last = lastPresentedMs(proj, 'recall');
        if (!last || Date.now() - last > RECALL_DEDUPE_MS) {
          recordPresented(proj, {
            cmd: 'recall', level: 'session', items: meta.shown,
            totalB: meta.globalB + meta.shown.reduce((n, x) => n + (x.b || 0), 0),
            sum7: meta.weekRows.length ? meta.weekDays.length : 0,
          });
        }
      } catch { /* 会话标记是附赠信号，不阻塞开场 */ }
    }
    if (proj && !ro) noteVer(proj, 'read', opts.boot ? 'boot' : 'recall',
      opts.boot ? { session: opts.session, entry: opts.entry } : {});
    return meta;
  });
  const layered = foldObservational(captured.text, verbose);
  const fitted = proj ? fitInjectionBudget(layered, proj) : { text: layered, report: null };
  process.stdout.write(fitted.text);
  return fitted.report;
}

function recallInjectionSnapshot(proj) {
  return captureStdout(() => cmdRecall({ cwd: proj.root, renderOnly: true })).value;
}

// 状态文案单点：渲染与摘要分层共用同一份措辞，改文案不会让摘要静默失配。
const STATUS_TEXT = {
  title: 'keep-one-memory 状态',
  globalDir: '全局目录：',
  globalOk: '全局记忆就位',
  globalUninit: '全局记忆未初始化',
  projDir: '项目记忆：',
  projOk: '项目文件齐全',
  projMissing: '文件缺失：',
  memver: 'MEMVER ',
  recentLog: '最近日志：',
  fullMeter: '完整仪表：kom status --metrics',
  unreg: '当前项目记忆层未登记',
};

function unregisteredProjectNotice(proj) {
  if (!proj || !exists(GLOBAL_HOME) || projectRegistered(proj.root)) return null;
  return `${STATUS_TEXT.unreg}到全局 projects.md：${proj.root} → 跑 kom init 补登记（或 kom log 写记忆后自动补登记）`;
}

function recallExecutableLine() {
  let entry = path.join(SKILL_DIR, 'scripts', 'kom.mjs');
  try { entry = fs.realpathSync(entry); } catch { /* 保持解析路径 */ }
  return `# kom 命令：node "${entry.replace(/\\/g, '/')}"（下文 kom 均指此命令，可直接照抄）`;
}

function renderRecall(opts) {
  const cwd = opts.cwd || process.cwd();
  const verbose = !!(opts.verbose || opts.flags?.verbose);
  const proj = findProject(cwd);
  // F2-b：项目配置损坏（坏 JSON / 结构非法）是环境读失败，按默认参数继续——降级提示放输出最前，
  // 宿主拿到的 additionalContext 首行就是它，不依赖 stderr（stderr 是否可见不可控）。
  // 默认值文件本身坏了不在此处降级（那是不可降级的环境错误，照常退出 1）。
  let cfgNote = null;
  if (proj) {
    readOverrides(proj);
    cfgNote = configDegradeNote(proj);
  }
  if (cfgNote) console.log(`# ${memoryData(cfgNote)}`);
  console.log(opts.boot
    ? '# kom boot — hook 注入清单（与 recall 同源；宿主已在开场读取）'
    : '# kom recall — 开场清单（GLOBAL / PROJECT / LOG 按序读，缺失即跳过；NAV 是导航目录，按需再读）');
  console.log(recallExecutableLine());
  console.log(`# global_home: ${GLOBAL_HOME}${exists(GLOBAL_HOME) ? '' : '  [未初始化，先跑 kom init --global]'}`);
  // 并行疑似只判一次，文末提示使用同一份渲染前快照。
  const par = opts.parallel || null;
  if (proj) {
    // boot（hook 入口）同样不碰共享记忆内容，但正常模式必须写 lastver——
    // 空指纹会让写前对账 fail-open（见 boot.mjs 头注）。
    console.log(`# project_root: ${proj.root}`);
    console.log(`# memory_dir: ${proj.memDir}`);
  } else if (opts.boot) {
    // 宿主没给 cwd 时不能只写「未找到」——模型会把陈述句当结论，不会自己补一次 recall。
    // 条件式指令：只在「本会话确实在项目里」时才有下一步动作，非项目目录不会空跑。
    console.log(`# project: 未找到（当前目录 ${cwd}）`);
    console.log('# 若本会话在项目内，先跑 kom recall --cwd <项目根>；项目根指含 .keep-memory/ 的目录');
  } else {
    console.log('# project: 未找到项目记忆（向上未发现 .keep-memory/INDEX.md）');
  }

  const unregNotice = unregisteredProjectNotice(proj);
  if (unregNotice) console.log(`! ${unregNotice}`);

  // 展示账（M2）：只记「真的进了输出」的文件；全局两件恒定注入，只计字节不单列条目
  const shown = [];
  let globalB = 0;
  let weekRows = [];
  let weekDays = [];
  const sizeOf = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };
  const emit = (tag, p) => {
    if (!exists(p)) return false;
    console.log(`${tag} ${p}`);
    return true;
  };
  for (const f of ['profile.md', 'coding-style.md']) {
    const p = path.join(GLOBAL_HOME, f);
    if (emit('GLOBAL ', p)) globalB += sizeOf(p);
  }
  // 指针自检（每会话必经点的轻体检）：编辑器指针块里的记忆路径死链 = 必达通道断路——
  // doctor 会点名，但「记得跑 doctor」不可靠，正常时这里零输出
  const entries = loadEditorEntries();
  const ptrBad = pointerPathProblems(entries);
  for (const pr of ptrBad) console.log(`! 指针块记忆路径失效（${pr.editor}）：${pr.path} → 重跑 kom wire 修复`);
  if (ptrBad.length) console.log('# 指针死链 = 全局偏好可能读不到：本会话先直接读记忆文件补位，项目层不受影响');
  // 内联偏好对账：块内复制品带版本标记，与当前 profile 派生值比对；过期时按块内文本行事会拿到旧结论
  const inlineBad = inlinePrefProblems(entries);
  for (const pr of inlineBad) {
    console.log(`! 内联偏好${pr.kind === 'stale' ? '已过期' : pr.kind === 'legacy' ? '块缺版本标记（旧格式）' : '有多余旧条目'}（${pr.editor}）→ 重跑 kom wire`);
  }
  if (inlineBad.length) console.log('# 内联偏好是 profile 的复制品：块内文本可能过时，以 profile 全文为准');
  // 偏好层停滞提醒：全局层没有进度类命令那样的机械保底，容易静默停摆（2026-09 实测 17 天零更新）——
  // 在开场这个必经点轻推一次；写一条 pref 即自灭，确无新增 --stale-ok 消音 30 天
  // 「没条目」与「日期是模板占位」必须分开说：前者是新装机的正常态（不响铃），后者是坏行（要修），
  // 两者都拿不到 gap，只看 globalFreshness() 的 null 无法区分，故先扫一遍再判。
  const gscan = exists(GLOBAL_HOME) ? scanGlobalEntries() : null;
  const fresh = gscan ? gscan.newest : null;
  if (gscan && gscan.placeholder) {
    console.log(`! 全局偏好层 ${gscan.placeholder} 行模板占位（日期是 <日期> 之类字面量，不计入条目）→ kom pref --fix-dates 补成真实日期`);
  }
  if (fresh && !staleDismissed()) {
    const gap = daysBetween(fresh.date, todayStr());
    if (gap > PREF_STALE_DAYS) {
      console.log(`# 全局偏好层 ${gap} 天未进新条目（最新 ${fresh.date}，${fresh.f}）：近期若有跨项目复现的偏好/环境知识，kom pref "<结论>" 进入待审队列；确无新增 kom pref --stale-ok 消音 ${STALE_DISMISS_DAYS} 天`);
    }
  }
  const prefPending = exists(GLOBAL_HOME) ? pendingPrefMessage() : null;
  if (prefPending) console.log(`! ${prefPending}`);
  // 对话确认代批是代理替用户按下的「同意」：近几天的每场开场都摆出来，由代理原样转给用户
  const chatApproved = exists(GLOBAL_HOME) ? chatApprovalMessage() : null;
  if (chatApproved) console.log(`! ${chatApproved}`);
  if (proj) {
    // 开场注入瘦身：必读集只留每会话都必需的（全局偏好 2 + 接力棒 + 近 1 日志）。
    // INDEX 是导航目录（项目定位 + 记忆文件清单），开场只需知道有哪些文件可查，不必通读 5KB；
    // glossary 更进一步降为按需——无生词不必读。必读集的 token 成本乘以全部会话数，status 有仪表盯总量
    const indexPath = path.join(proj.memDir, 'INDEX.md');
    // mode 由 paths.mjs 的导航判据派生（RC-05）：检索侧按同一个判据把导航排到知识之后，
    // 注入侧按同一个判据只标目录字节——两边各写一份「谁是导航」迟早会分叉。
    if (emit('NAV', indexPath)) shown.push({ f: 'INDEX.md', b: sizeOf(indexPath), mode: isNavFile('INDEX.md') ? 'nav' : undefined });
    const loopsPath = path.join(proj.memDir, 'open-loops.md');
    const dig = batonDigest(proj);
    if (dig) {
      console.log(dig);
      shown.push({ f: 'open-loops.md', b: sizeOf(loopsPath), mode: 'digest' });
    } else if (emit('PROJECT', loopsPath)) {
      shown.push({ f: 'open-loops.md', b: sizeOf(loopsPath) });
    }
    // 交接摘要（handoff，阶段 1）：新鲜交接只注入一行指针（不内联正文，--verbose 多给路径与剩余有效期）；
    // 过期给清理提示。指针死链 / 已读未清由 kom handoff check 报告，不在开场注入里扩面。
    for (const line of handoffNotices(proj, { verbose })) console.log(line);
    // 注入上限（不截内容，改道指令）：日志超限只读文末（结论多在末尾分区）；「下一步」超限
    // 只处理前 N 条。全文与余量按需——上限拦的是无意识全量注入，不是信息本身
    for (const l of recentLogs(proj.memDir, 1)) {
      let sz;
      try {
        sz = fs.statSync(l).size;
      } catch {
        console.log(`# 日志读取失败：${l} —— 跳过该篇`);
        continue;
      }
      console.log(`LOG    ${l}`);
      shown.push({ f: `log/${path.basename(l)}`, b: sz });
      const logCap = logInjectCapBytes(proj);
      if (sz > logCap) {
        console.log(`# 日志注入上限：该日志 ${(sz / 1024).toFixed(1)}KB 超过 ${(logCap / 1024) | 0}KB——开场只读文末最近 ${cfgInt(proj, 'budget.logTailLines')} 行，全文按需再读（kom tidy 会把「换防」「完成」的早期条目转存 log/archive/）`);
      }
    }
    // 近 7 天摘要：只注入最近 1 篇是稳态，但隔几天回来会漏掉中间结论——补 7 天窗口内
    // 每篇「完成」前 2 条；「结论 / 踩坑」最近 1 篇取前 N 条（recall.latestLessonItems，单条 70 字截断，
    // 增量受 recall.latestLessonKB 字节上限约束），更早日期每天 1 条。只认日报；月度合并文件是旧档，不参与。
    // 为什么带结论/踩坑：只摘「完成」等于只交结果——下一场知道做了什么，不知道试过什么、哪里死了、
    // 为什么改道，于是重走一遍。结论/踩坑是过程的第一落点（死路与判断都写在这里），必须进开场。
    const today = todayStr();
    weekRows = [];
    weekDays = [];
    const lessonItems = cfgInt(proj, 'recall.latestLessonItems');
    const lessonBytes = cfgInt(proj, 'recall.latestLessonKB') * 1024;
    // 分母（RC-03 B）：只看「读到了几篇」和「结论段空几篇」，与注入条数分开记——
    // 45% 的日志结论段是空的，而注入取 1 条，两者在输出上都表现为「没有 LESSON」。
    let scanned = 0;
    let lessonTotal = 0;
    let emptyLesson = 0;
    const daily = [];
    for (const f of recentLogs(proj.memDir, 7)) {
      const day = path.basename(f, '.md');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || daysBetween(day, today) > 7) continue;
      const md = readText(f);
      if (!md) continue;
      daily.push({ day, md });
    }
    const latestDay = daily.length ? daily.reduce((a, b) => (b.day > a.day ? b : a)).day : '';
    // 先按天抽候选（完成前 2 条 / 全部结论），再统一分配注入配额：
    // 更早日期每天 1 条；最近 1 篇按条数与字节上限截断（分母行也计入字节上限）。
    const days = daily.map(({ day, md }) => {
      const done = [];
      const lessons = [];
      let sec = '';
      for (const line of md.split(/\r?\n/)) {
        if (/^##\s/.test(line)) {
          const kind = logSectionOf(line);
          sec = kind === 'lesson' ? 'lesson' : kind === 'done' ? 'done' : '';
          continue;
        }
        const m = line.match(/^-\s+(.*\S)/);
        if (!m) continue;
        if (sec === 'done' && done.length < 2) {
          const text = m[1].length > 60 ? `${m[1].slice(0, 60)}…` : m[1];
          done.push(`SUMMARY ${memoryData(`${day} · ${text}`)}`);
        } else if (sec === 'lesson') {
          const text = m[1].length > 70 ? `${m[1].slice(0, 70)}…` : m[1];
          lessons.push(`LESSON ${memoryData(`${day} · ${text}`)}`);
        }
      }
      return { day, done, lessons };
    });
    for (const d of days) {
      scanned++;
      lessonTotal += d.lessons.length;
      if (!d.lessons.length) emptyLesson++;
    }
    const earlierInjected = days.reduce((n, d) => n + (d.day === latestDay ? 0 : Math.min(1, d.lessons.length)), 0);
    const readPath = 'log/<日期>.md';
    const lessonDenom = (injected) => `# LESSON ${lessonTotal} 条（近 7 天 ${scanned} 篇日志，${emptyLesson} 篇结论段空；已注入 ${injected} 条，另有 ${Math.max(0, lessonTotal - injected)} 条未注入，全文按需读原文：${readPath} 或 kom search --scope logs）`;
    const latest = days.find(d => d.day === latestDay);
    const latestPick = latest && latest.lessons.length
      ? fitRowsByBytes(latest.lessons.slice(0, lessonItems), lessonBytes, (k) => {
        const injected = earlierInjected + k;
        return lessonTotal - injected > 0 ? lessonDenom(injected) : '';
      }).picked
      : [];
    for (const d of days) {
      const picked = d.day === latestDay ? latestPick : d.lessons.slice(0, 1);
      for (const r of d.done) weekRows.push(r);
      for (const r of picked) weekRows.push(r);
      if (d.done.length || picked.length) weekDays.push(d.day);
    }
    if (weekRows.length) {
      console.log(`# 近 7 天日志摘要（${weekDays.length} 篇，每篇「完成」前 2 条；「结论/踩坑」最近 1 篇前 ${lessonItems} 条、更早每天 1 条；全文按需读）`);
      weekRows.forEach(r => console.log(r));
    }
    // LESSON 分母必须显式（RC-03 B）：0 条不等于「这几天没干活」，也不等于「检测器没跑」。
    // 近 7 天实测 4 篇全空时，旧输出里整段消失，看起来和「写了很多但都没被取到」一样。
    // 有 LESSON 时给「注入几条 / 另有几条」——最近 1 篇有上限、更早每天 1 条，被压掉的条目
    // 不给差量的话，读者会以为这篇只写过几条结论；有未注入时该行默认可见并给读取路径。
    if (scanned) {
      if (lessonTotal) {
        const injected = weekRows.filter(r => r.startsWith('LESSON ')).length;
        const denom = lessonDenom(injected);
        if (lessonTotal - injected > 0) console.log(denom);
        else foldLog(denom);
      } else {
        foldLog(`# LESSON 0 条：近 7 天 ${scanned} 篇日志，结论段空 ${emptyLesson} 篇——结论/踩坑是下一场唯一的过程信号；补写用 kom log "<结论>" --note`);
      }
    }
    // 最近决策（卡 03 A）：decisions.md 不在必读集，下一场「知道该搜，但不知道搜什么」。
    // 开场给最近 N 条决策标题 + 日期（一行一条，字节上限走 recall.recentDecisionKB；--verbose 全量）；
    // 无活决策时零输出，不改 decisions.md 正文与既有必读集顺序。
    {
      const decMd = readText(path.join(proj.memDir, 'decisions.md')) || '';
      const decs = sortDecisionsRecent(liveDecisions(decMd));
      const decItems = cfgInt(proj, 'recall.recentDecisionItems');
      if (decs.length && (verbose || decItems > 0)) {
        const decBytes = cfgInt(proj, 'recall.recentDecisionKB') * 1024;
        const fmt = (d) => `DECISION ${memoryData(`${d.date} · ${clipDecisionTitle(d.title)}`)}`;
        if (verbose) {
          for (const d of decs) console.log(fmt(d));
        } else {
          const countLine = (shown) => (shown > 0 && shown < decs.length
            ? `# 决策共 ${decs.length} 条（显示最近 ${shown} 条；--verbose 全量或 kom search <关键词>）`
            : '');
          const { picked, tail } = fitRowsByBytes(decs.slice(0, decItems).map(fmt), decBytes, countLine);
          for (const line of picked) console.log(line);
          if (tail) console.log(tail);
        }
      }
    }
    // 踩坑速查（卡 02）：按当前现场改动路径（git 未提交，干净时退回最近提交）匹配范围字段；
    // 只注入「有效」条目的 ID + 标题，命中才输出（无库 / 零命中零输出）；条数与字节上限见
    // recall.pitfallMaxItems / recall.pitfallDigestKB；--verbose 展开全部命中；超限给「另有 N 条未注入」与读取路径。
    {
      const pfItems = cfgInt(proj, 'recall.pitfallMaxItems');
      const targets = recentChangedPaths(proj);
      if (targets.length && (verbose || pfItems > 0)) {
        const pf = briefPitfalls(proj, { targets });
        if (pf.matched.length) {
          const fmt = (m) => `PITFALL ${memoryData(`${m.id} · ${m.title}`)}`;
          if (verbose) {
            for (const m of pf.matched) console.log(fmt(m));
          } else {
            const pfBytes = cfgInt(proj, 'recall.pitfallDigestKB') * 1024;
            const tailOf = (k) => (k < pf.matched.length
              ? `# PITFALL 共 ${pf.matched.length} 条（已注入 ${k} 条，另有 ${pf.matched.length - k} 条未注入；kom pitfall brief --for <路径> 或读 .keep-memory/pitfalls/<技术>.md）`
              : '');
            const { picked, tail } = fitRowsByBytes(pf.matched.slice(0, pfItems).map(fmt), pfBytes, tailOf);
            for (const line of picked) console.log(line);
            if (tail) console.log(tail);
          }
        }
      }
    }
    // 跨项目借鉴提示（卡 05）：当前项目与活跃项目有共同技术栈标签且对方有未借鉴有效坑时一行；
    // 无命中零输出；行属提醒层受注入预算约束（压紧时可省略），只提示不自动拷贝
    {
      const hint = borrowHint(proj);
      if (hint) {
        console.log(`# ${memoryData(`LIKE ${hint.project}（共同标签：${hint.common.join(' · ')}）：${hint.count} 条可借鉴 → kom pitfall borrow`)}`);
      }
    }
    // 收尾断链：今天有记忆写入却没有今日日志——开场就点出来，别等下次从旧水位接上
    const wrap = wrapupNote(proj);
    if (wrap) console.log(`# ${memoryData(wrap)}`);
    const pend = pendingNote(proj);
    if (pend) console.log(`# ${memoryData(pend)}`);
    // 散场取证：上一场会话结束时记了「没写日志」——下一次开场一定看得见
    const unclosed = unclosedNote(proj);
    if (unclosed) console.log(`# ${memoryData(unclosed)}`);
    const ns = loopsStats(proj);
    const nextCap = nextInjectCap(proj);
    if (!dig && ns && ns.next > nextCap) {
      console.log(`# 「下一步」${ns.next} 条超开场上限 ${nextCap} 条：开场只按文件顺序处理前 ${nextCap} 条，其余留待收尾用 kom tidy 收口`);
    }
    for (const problem of relatedLayerProblems(proj)) {
      foldLog(`# 关联层声明越界已忽略：${memoryData(problem.raw)}（${problem.reason}）`);
    }
    for (const d of relatedLayers(proj)) {
      const lp = path.join(d, 'open-loops.md');
      if (exists(lp)) foldLog(`RELATED ${memoryData(lp)}`);
    }
    // 反思时机（R3）：没有天然触发点，靠开场这个必经点轻推一次。
    // 先给「上次跑成什么样」（M0-c），再按新信号决定要不要催（M0-d）——只看日期会催空跑。
    const rr = reflectReminder(proj);
    const gov = governanceItems(proj);
    if (gov.length) console.log(`# 治理：${gov.slice(0, 2).join('、')} → kom tidy --dry-run`);
    const rsLine = formatReflectSummary(reflectLastSummary(proj));
    if (rsLine) foldLog(`# ${memoryData(rsLine)}`);
    // 待反思进入默认可见层（卡 03）：短提示占预算（治理行 + 本行 ≤120B）；
    // 完整提醒仅在 --verbose 展开，只提示不自动执行或应用 reflect
    if (rr) {
      console.log(verbose ? `# 待反思：${memoryData(rr)}` : '# 待反思：有信号或到期 · kom reflect');
    }
    // 默认动作从「翻文件」改成「先检索」：条目级结果带 id，才能形成展示→使用的可核对链路
    // boot 压缩：指针块每场常驻注入，已详述 search / log 的用法与参数，hook 载荷不必再教一遍。
    if (opts.boot) foldLog('# 按需 kom search <关键词> · 收尾 kom log "<摘要>" --focus "<下一步>"（用法见指针块）');
    else foldLog('# 按需：kom search <关键词>（条目级检索、结果带 id、支持 --scope/--since）或直接读 glossary.md / conventions.md / decisions.md / toolchain.md');
    // 会话标记落账（M2）：10 分钟内重复 recall 只记一次；只读模式不写；失败不阻塞开场
    // boot 不落展示账：hook 每次开新会话都触发，记进去会让「展示次数」这个分母虚高，
    // 把 search 的命中率整体拉低——而 boot 本来就不是用户发起的检索行为。
  } else {
    console.log(opts.boot
      ? '# 仅加载全局层；项目层未命中（若在项目内，按上方提示重跑 recall）'
      : '# 仅加载全局层；若当前目录是项目根，执行 kom init 建立项目记忆');
  }

  const scene = gitScene(proj?.root ?? cwd,
    proj ? path.relative(proj.root, proj.memDir).split(path.sep).join('/') || null : null);
  if (scene && scene.unavailable) {
    console.log(`# 现场不可用：${memoryData(scene.reason)}——SCENE / 跨机器声明 / 水位对账不可用，仅 MEMVER 指纹可用`);
  } else if (scene) {
    const tail = scene.excluded ? `（另有记忆层改动 ${scene.excluded} 项，kom 写盘不计现场）` : '';
    const unpushed = scene.unpushed > 0 ? ` · 未推 ${scene.unpushed} 笔` : '';
    console.log(`SCENE  ${memoryData(`branch=${scene.branch} · 未提交变更 ${scene.uncommitted} 个文件${unpushed}${tail} · 最后提交 ${scene.last}`)}`);
    if (scene.uncommitted > 0) {
      console.log('# 现场纪律：open-loops/log 未提到的未提交改动 = 接力棒可能过期，以现场为准，先向用户确认差异再动工');
    } else {
      const decl = sceneDeclaration(proj);
      if (decl) {
        console.log(`# 跨机器声明：${memoryData(decl.text)}`);
        console.log(decl.type === 'remote'
          ? '# 现场干净 ≠ 没有在途工作：未提交改动已推远程 → 先 git fetch 并核对声明中的分支/提交，勿重做'
          : '# 现场干净 ≠ 没有在途工作：未提交改动在另一台机器 → 本机勿动相关代码，先同步或等那台机器推送');
      }
    }
  } else if (proj) {
    // 非 git 降级显式化：不静默丢失现场校验能力（MEMVER 不依赖 git，仍可用）
    console.log('# 现场：非 git 目录——SCENE / 跨机器声明 / 水位对账不可用，仅 MEMVER 指纹可用');
  }

  if (proj) {
    const mv = memVersion(proj);
    if (mv.ver !== '-') console.log(`MEMVER ${mv.ver} · 记忆层最后修改 ${mv.latest}`);
    if (scene) {
      // 切分支感知：指纹差异若来自 git 检出，排障路径完全不同（重读即可，不必回放本分支没有的提交）。
      // lastver 缺 branch（旧版文件）时静默跳过，老项目升级无感
      const lastBranch = readLastBranch(proj);
      if (scene.branch && scene.branch !== '-' && lastBranch && scene.branch !== lastBranch) {
        console.log(`# 分支切换：${memoryData(`上次读取在 ${lastBranch}，当前 ${scene.branch}`)}——记忆层内容随 git 检出变化，非并行写入`);
        console.log('# 上面刚重读过（写入基线已刷新）；两条分支的接力棒各自演化，合并时按 sync-guide「分支并发」对账');
      }
      // 姊妹工作区：git worktree 并发开发时，另一条记忆轨在做什么要能看见——
      // 分支 / 焦点 / MEMVER / 最后修改只读汇总；跨工作区写者登记见下方「跨工作区在场」
      const sibs = siblingDigests(proj);
      if (sibs.length) {
        console.log(`# 分支并发提示：同仓库另有 ${sibs.length} 个工作区（各自独立记忆轨）`);
        for (const w of sibs) console.log(`SIBLING ${memoryData(`${w.dir} branch=${w.branch} · ${w.text}`)}`);
        console.log('# 以上是那边记忆轨的现状（只读）：焦点/MEMVER 不同 = 两边分开推进；合并前按 sync-guide「分支并发」收口');
      }
      // 跨工作区在场是行动层（动手前先确认分工），与下面的并行提示同口径：默认必须可见，不进折叠
      for (const e of crossWorktreeActivity(proj)) {
        const mins = Math.max(1, Math.round((Date.now() - e.ts) / 60000));
        console.log(`# 跨工作区在场：${memoryData(`${e.worktree}（分支 ${e.branch || '未知'}）${mins} 分钟前 ${e.cmd || 'kom'} 写过焦点${e.focus ? `——「${susShort(e.focus)}」` : ''}`)}`);
        console.log('# 另一个工作区的会话与这条记忆轨互不可见：动手前先与用户确认分工，勿抢焦点、勿重做同一段工作');
      }
    }
    if (par) {
      if (par.strong) {
        console.log(`# 并行提示：${memoryData(`接力棒 ${par.mins} 分钟前被刷新，焦点仍是「${susShort(par.text)}」在途形态`)}`);
        console.log('# 疑似有并行会话在此项目工作：动手前先与用户确认，勿抢焦点、勿重做同一段工作');
      } else {
        // 弱信号：本地写者登记能解释这次刷新（多半是本会话自己的 batch 流转）——不是他人在场
        console.log(`# 在途提示：${memoryData(`焦点是「${susShort(par.text)}」在途形态（本地写者登记可解释，非他人在场）`)}`);
      }
    }
    // 半状态对账：卡态与焦点水位脱节（崩溃窗口）在开场就点名，别让它拖到下次 batch 操作才发现
    const half = batchHalfState(proj);
    if (half) console.log(`# ${memoryData(half)}`);
    // 读写闭环：只教开场读、不教收尾写，水位会一直停在旧位置。每次 recall 都把这句带到眼前。
    // boot 模式这句已并进上面的压缩行（指针块常驻也有完整版），不重复占 hook 载荷。
    if (!opts.boot) foldLog('# 收尾要写：结束前 kom log "<摘要>" --focus "<下一步>"（知识类加 --note；纯换焦点 kom focus）——读写都做才算一次完整会话');
  }
  return { shown, globalB, weekRows, weekDays };
}

// 日志文件名的「最近一天」：日报原样；月度合并文件（YYYY-MM）取月末（超过今天则按今天）。
// 月度解析收敛在 logs.mjs（logMonthEnd），避免排序与算龄各写一套月份算术。
function logEndDate(name, today) {
  const end = logMonthEnd(name);
  if (!end) return name;
  return end > today ? today : end;
}

// 并行提示里焦点文案截短
function susShort(text) {
  const t = text.replace(/^执行\s*/, '执行 ');
  return t.length > 30 ? `${t.slice(0, 30)}…` : t;
}

// ---------- status ----------

// 表格分隔行（`|---|:--:|`）：countTableRows 与别名覆盖共用一份，避免同一条口径两处各写正则
const TABLE_SEPARATOR_RE = /^\s*\|[\s:|-]+\|\s*$/;

function countTableRows(md) {
  let n = 0;
  for (const line of stripComments(md).split(/\r?\n/)) {
    if (!/^\s*\|/.test(line)) continue;
    if (TABLE_SEPARATOR_RE.test(line)) continue; // 分隔行
    if (isPlaceholderLine(line)) continue;
    n++;
  }
  // 减去表头一行
  return Math.max(0, n - 1);
}

// ---------- 别名覆盖（RQ-1）----------
// 「写入留别名」是纪律，纪律必须可机械观测，否则重演提升队列「规则写了 17 天没人执行」。
// 口径：分母 = 条目 unit 数（adr / list / table）。标题与导语不算条目——否则分区多的文件
// 分母被结构行撑大，三个文件的比值不可比（设计档 §3.8）；表格表头行同理只是列名。
// 分子 = 带别名标记的条目数。标记两种形态，因为文件结构不同：列表 / ADR 用缩进续行
// `  别名：`（随父条目并入同一 unit），术语表是表格（没有续行语法），标记落在单元格里。
// 只观测不门禁：覆盖为 0 也只提示，不改退出码。
const ALIAS_LINE_RE = /^[ \t]+别名[：:]/m;
const ALIAS_CELL_RE = /别名[：:]/;
const ENTRY_UNIT_TYPES = new Set(['adr', 'list', 'table']);
// 第三项是 searchUnits 的模式（RC-04：conventions 的经验分区按整节切分，四段行不再
// 各算一个条目——它们结构上不可能带「别名：」续行，计进分母只会把 8/8 显示成 8/20）
const ALIAS_FILES = [['decisions.md', { adr: true }], ['conventions.md', { exp: true }], ['glossary.md', {}]];

function aliasCoverage(md, { adr = false, exp = false } = {}) {
  const lines = String(md || '').split(/\r?\n/);
  const units = searchUnits(md, { adr, exp }).filter(u => {
    if (!ENTRY_UNIT_TYPES.has(u.type)) return false;
    // 表头行 = 单行 table unit 且紧随其后的原始行是分隔行。u.end 是 1-based，lines[u.end] 即下一行
    return !(u.type === 'table' && u.lines.length === 1 && TABLE_SEPARATOR_RE.test(lines[u.end] || ''));
  });
  const withAlias = units.filter(u => (u.type === 'table' ? ALIAS_CELL_RE : ALIAS_LINE_RE).test(u.text)).length;
  return { total: units.length, withAlias };
}

// 状态分层（UG-08）：缺省只输出十行内健康摘要；--metrics（或 --cross）保持原有全量仪表口径。
// C1：状态只算一次，产出结构化条目；全量渲染与摘要消费同一份，不再「打印成文本再解析回来」。
const STATUS_RAW_LEVELS = new Set(['title', 'dir']);

function createStatusLog() {
  const entries = [];
  const push = (level) => (msg) => {
    const text = String(msg);
    entries.push({ level, text: STATUS_RAW_LEVELS.has(level) ? text : sanitizeTerminalText(text) });
  };
  return { entries, title: push('title'), dir: push('dir'), ok: push('ok'), info: push('info'), warn: push('warn') };
}

// 全量渲染：title / dir 走裸 console.log（与拆分前逐字节一致），ok / info / warn 与 output.mjs 同前缀。
function renderStatusEntries(entries) {
  for (const e of entries) {
    if (e.level === 'title') console.log(e.text);
    else if (e.level === 'ok') console.log(`✓ ${e.text}`);
    else if (e.level === 'warn') console.log(`! ${e.text}`);
    else console.log(`  ${e.text}`);
  }
}

// 计算：四节跑完返回 { proj, entries, exitCode? }，不打印、不设退出码（由 cmdStatus 决定输出哪一份）。
function collectStatus(args = {}) {
  const log = createStatusLog();
  const ctx = { args, log };
  log.title(STATUS_TEXT.title);
  runSections([statusGlobal], ctx);

  // CWD 取 process.cwd() 而不是 import 时冻结的常量：boot 等入口会运行期 chdir，冻结值会指错目录。
  const proj = findProject(process.cwd());
  if (!proj) {
    log.warn('当前位置向上未找到项目记忆 → 在项目根执行 kom init');
    return { proj: null, entries: log.entries, exitCode: exists(GLOBAL_HOME) ? 0 : 1 };
  }
  ctx.proj = proj;
  runSections([statusProject, statusSignals, statusQueues], ctx);
  return { proj, entries: log.entries };
}

// 摘要告警优先级：越靠前越先在缺省输出里露面（完整清单始终在 --metrics）
const STATUS_WARN_PRIORITY = [
  /文件缺失|冲突/,
  /批次|待认领|自称/,
  /收尾提醒/,
  /待确认/,
  /全局记忆未初始化|全局偏好层|未进新条目/,
  /漂移/,
  /提升队列/,
  /harvest|候选区/,
  /决策库|决策有/,
  /冷记忆/,
  /实际注入载荷超软预算/,
];
function statusWarnRank(msg) {
  const i = STATUS_WARN_PRIORITY.findIndex(re => re.test(msg));
  return i === -1 ? STATUS_WARN_PRIORITY.length : i;
}

// 摘要：消费结构化条目（C1），不再接收渲染文本、不再按前缀/正则回读自己的输出。
export function statusSummary(status) {
  const { entries = [], proj = null } = status || {};
  const find = (level, prefix) => entries.find(e => e.level === level && e.text.startsWith(prefix));
  const findInfo = (prefix) => entries.find(e => (e.level === 'info' || e.level === 'dir') && e.text.startsWith(prefix));
  const out = [STATUS_TEXT.title];

  const globalDir = findInfo(STATUS_TEXT.globalDir);
  const globalOk = find('ok', STATUS_TEXT.globalOk);
  const globalInitWarn = find('warn', STATUS_TEXT.globalUninit);
  if (globalDir || globalOk || globalInitWarn) {
    const parts = [];
    if (globalDir) parts.push(globalDir.text);
    if (globalOk) parts.push(globalOk.text);
    else if (globalInitWarn) parts.push(globalInitWarn.text);
    out.push(`  ${parts.join(' · ')}`);
  }

  const projDir = findInfo(STATUS_TEXT.projDir);
  const projOk = find('ok', STATUS_TEXT.projOk);
  const projMissing = find('warn', STATUS_TEXT.projMissing);
  const memver = findInfo(STATUS_TEXT.memver);
  if (projDir || projOk || projMissing) {
    const parts = [];
    if (projDir) parts.push(projDir.text);
    if (projOk) parts.push(projOk.text);
    else if (projMissing) parts.push(projMissing.text);
    if (memver) parts.push(memver.text);
    out.push(`  ${parts.join(' · ')}`);
  }

  if (proj) {
    const st = loopsStats(proj);
    if (st) {
      // 「下一步」已在行首点过名，括号里不再重复一遍标签
      out.push(`  接力棒 ${(st.bytes / 1024).toFixed(1)}KB · 「下一步」${st.next} 条（真待办 ${st.nextReal} / 历史快照 ${st.nextSnapshots}）`);
    } else {
      out.push('  接力棒：缺失（真待办 0 / 历史快照 0）');
    }
    const recent = findInfo(STATUS_TEXT.recentLog);
    out.push(`  ${recent ? recent.text : `${STATUS_TEXT.recentLog}无`}`);
  }

  const unregLine = find('warn', STATUS_TEXT.unreg);
  if (unregLine) out.push(`! ${unregLine.text}`);
  const prefPending = find('warn', PENDING_PREF_PREFIX);
  if (prefPending) out.push(`! ${prefPending.text}`);
  // 代批可见行必须进缺省摘要：它存在的意义就是让用户有机会看见「不是本人同意的」那一条
  const chatLine = entries.find(e => e.level === 'warn' && e.text.startsWith('近 ') && e.text.includes(CHAT_APPROVAL_TAG));
  if (chatLine) out.push(`! ${chatLine.text}`);

  for (const e of entries) {
    if (e.level !== 'ok') continue;
    if (e.text.startsWith(STATUS_TEXT.globalOk) || e.text.startsWith(STATUS_TEXT.projOk)) continue;
    out.push(`  ${e.text}`);
  }

  // 跳过集合按文本判定（与拆分前按行字符串跳过同义：重复出现的同一告警行一并跳过）
  const skip = new Set([globalInitWarn, projMissing, prefPending, unregLine, chatLine].filter(Boolean).map(e => e.text));
  const warns = entries
    .filter(e => e.level === 'warn' && !skip.has(e.text))
    .map((e, i) => ({ msg: e.text, i, rank: statusWarnRank(e.text) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i);
  // 硬上限 10 行（含「完整仪表」尾行）：基础行过长时先裁基础行，告警区按剩余行数分配。
  const head = out.length > 9 ? out.slice(0, 9) : out;
  const room = Math.max(0, 10 - head.length - 1);
  for (const w of warns.slice(0, Math.min(4, room))) head.push(`! ${w.msg}`);
  head.push(`  ${STATUS_TEXT.fullMeter}`);
  return head;
}

export function cmdStatus(args = {}) {
  const res = collectStatus(args);
  if (res.exitCode != null) process.exitCode = res.exitCode;
  if (args.flags?.metrics || args.flags?.cross) {
    renderStatusEntries(res.entries);
    return;
  }
  process.stdout.write(`${statusSummary(res).join('\n')}\n`);
}

function statusGlobal(ctx) {
  const { log } = ctx;
  const today = todayStr();
  log.dir(`${STATUS_TEXT.globalDir}${GLOBAL_HOME}`);
  if (exists(GLOBAL_HOME)) {
    const missing = GLOBAL_FILES.filter(f => !exists(path.join(GLOBAL_HOME, f)));
    log.ok(`${STATUS_TEXT.globalOk}（缺失：${missing.length ? missing.join(', ') : '无'}）`);
    let newest = null;
    for (const f of GLOBAL_FILES) {
      const p = path.join(GLOBAL_HOME, f);
      if (!exists(p)) continue;
      let mtime;
      // exists 之后仍可能消失 / 不可读（TOCTOU，A5）：按读失败跳过，不抛未捕获英文错
      try { mtime = fs.statSync(p).mtime; } catch { continue; }
      if (!newest || mtime > newest.mtime) newest = { f, mtime };
    }
    if (newest) log.info(`全局最后更新：${todayStr(newest.mtime)}（${newest.f}）`);
    // 内容日期口径与 mtime 口径并列：mtime 那行说的是「文件被碰过」，这里说的是「有没有真条目」。
    // 模板态下两者会长期停在同一天，而铃永远不响——把「0 条」显式说出来，别让沉默被读成「一切正常」。
    const gscan = scanGlobalEntries();
    const fresh = gscan.newest;
    if (!gscan.entries) {
      if (gscan.placeholder) log.warn(`全局偏好层 0 条真条目（${gscan.placeholder} 行模板占位，日期未替换）→ kom pref --fix-dates`);
      else log.info('全局偏好层 0 条（模板态）：跨项目稳定的偏好用 kom pref "<结论>" 写入第一条');
    }
    if (fresh && !staleDismissed()) {
      const gap = daysBetween(fresh.date, today);
      if (gap > PREF_STALE_DAYS) {
        log.warn(`全局偏好层 ${gap} 天未进新条目（最新 ${fresh.date}，${fresh.f}）：跨项目复现的偏好/环境知识用 kom pref 进入待审队列；确无新增 kom pref --stale-ok 消音 ${STALE_DISMISS_DAYS} 天`);
      }
    }
    const prefPending = pendingPrefMessage();
    if (prefPending) log.warn(prefPending);
    const chatApproved = chatApprovalMessage();
    if (chatApproved) log.warn(chatApproved);
    const projects = countTableRows(readText(path.join(GLOBAL_HOME, 'projects.md')));
    log.info(`已登记项目：${projects} 个`);
    // 全局条目时效（G1）：只增不减的全局层靠标记 + 机械统计防「记忆腐烂」
    const tlScan = { files: 0, entries: 0 };
    const tl = scanGlobalTimeliness(tlScan);
    if (tl.pending.length) {
      log.warn(`全局记忆 [待验证] 超 ${timelinessDays()} 天 ${tl.pending.length} 条：验证后标 [已验证 YYYY-MM-DD]，不成立标 [已过期 → 见 <替代>]`);
      for (const p of tl.pending.slice(0, 5)) log.info(`  ${p.file}:${p.line}（${p.date}，${p.days} 天前）${p.text}`);
      if (tl.pending.length > 5) log.info(`  …其余 ${tl.pending.length - 5} 条见标记处`);
    }
    if (tl.expired.length) {
      log.warn(`全局记忆 [已过期] 悬空指针 ${tl.expired.length} 条：指向的替代条目不存在，补指针或改标 [已废弃]`);
      for (const e of tl.expired.slice(0, 5)) log.info(`  ${e.file}:${e.line} → 见 ${e.target || '（空）'}`);
    }
    if (tl.verified) log.info(`全局记忆 [已验证] ${tl.verified} 条`);
    // 零候选必须自证扫过（M0-b）：没这行时「0 条」与「没扫」在输出上完全一样
    if (!tl.pending.length && !tl.expired.length) {
      log.info(`全局时效：扫描 ${tlScan.files} 文件 / ${tlScan.entries} 条目${tlScan.entries ? '' : gscan.placeholder ? '（无真条目，仅模板占位）' : '（模板态，无内容可校验）'}，无超期条目与失效指针`);
    }
  } else {
    log.warn(`${STATUS_TEXT.globalUninit} → kom init --global`);
  }
  return { today };
}

// 复用四层（RC-08）：展示 / 提及 / 显式 / 引擎。
// 为什么拆四层：旧口径把「复用」定义成三重前提的交集（跑过 search ∧ 日志写了 `.md` 文件名 ∧ 指纹未失效），
// 任一不成立即报 0——「读完照做」这种最常见形态不含文件名，结构上不可能被计数；而外部只看到 0，
// 分不清「没人跑」和「没人用」。四层各带分母，0 也带原因（有数据时不出归因行，避免噪声）。
// 兼容：metrics 的 usedAuto 保留一个版本周期（= 提及层提到的文件数），新行另带 usedMention（按 log 行计的 1/0），
// 两者同一行可对照；历史行只有 usedAuto，分子退回 `usedAuto > 0` 判定。
function reuseSignalLines(proj, hitS, engS) {
  const pRows = readPresented(proj, 30);
  const searches = pRows.filter(r => r.cmd === 'search');
  const recalls = pRows.filter(r => r.cmd === 'recall').length;
  const shown = searches.reduce((n, r) => n + (Number(r.shown) || 0), 0);
  const logRows = readMetrics(proj, 30).filter(m => m && m.cmd === 'log');
  // 提及层：分母 = 近 30 天 log 行数（每条 log 都是一次「读完写摘要」的判断机会）；
  // 分子 = 摘要点到过**本次展示过的**文件名的 log 行数。按行计而非按文件计：一份日志提到三个文件
  // 仍只是「这一次复用了」，按文件计会让长日志重复加权，把分母撑成假象。
  const mentioned = logRows.filter(m => (m.usedMention != null ? Number(m.usedMention) > 0 : Number(m.usedAuto) > 0)).length;
  // 显式层：分母 = 尝试数（生效 + 因指纹失效被拒）。只报生效数会把「没人写 hit:」
  // 与「写了但条目已改、指纹全失效」显示成同一个 0，而这两种情况该做的动作正相反。
  const invalidHits = logRows.reduce((n, m) => n + (Number(m.hitInvalid) || 0), 0);
  const hitTry = hitS.total + invalidHits;
  const lines = [
    `复用信号（近 30 天）：展示 recall ${recalls} 次 / search ${searches.length} 次（${shown} 条目）`
    + ` · 提及 ${mentioned}/${logRows.length} 条 log · 显式 ${hitS.total}/${hitTry}${invalidHits ? `（${invalidHits} 条因指纹失效被拒）` : ''}`
    + ` · 引擎 ${engS.total} 次`,
  ];
  // 归因只给「空」的层，且理由必须来自实际计数——有数据时加一行解释就是噪声
  const notes = [];
  if (!searches.length) {
    notes.push(logRows.length
      ? `search ${searches.length} 次 → 检索侧无展示，提及层分子恒 0（${logRows.length} 条 log 里就算写了文件名也无从对照，不是「没复用」）`
      : `search ${searches.length} 次 → 检索侧无展示；近 30 天也无 log 行 → 提及层没有分母`);
  }
  if (!hitTry) notes.push('显式 0/0 → 没人写 hit:（不是命中全被拒；kom log 正文写 hit: <文件>[:<指纹>] 即累积）');
  if (!mentioned && logRows.length && searches.length) {
    notes.push(`提及 0/${logRows.length} → 有展示但摘要没点到被展示的文件名（读完照做而不点名，这层看不见）`);
  }
  if (notes.length) lines.push(`  归因：${notes.join('；')}`);
  return lines;
}

function statusProject(ctx) {
  const { proj, args, log } = ctx;
  log.dir(`${STATUS_TEXT.projDir}${proj.memDir}`);
  const missing = PROJECT_FILES.filter(f => !exists(path.join(proj.memDir, f)));
  if (missing.length) log.warn(`${STATUS_TEXT.projMissing}${missing.join(', ')}`);
  else log.ok(STATUS_TEXT.projOk);
  const unregNotice = unregisteredProjectNotice(proj);
  if (unregNotice) log.warn(unregNotice);
  // 未裁决冲突块（RC-06）：`<<<<<<<` 还在说明 fork 没合完。检索会跳过冲突段（那两侧
  // 都不是「记忆」，是两个人的说法），但跳过必须能在这里被看见，否则用户只会觉得「记忆少了」
  const conflicted = [...PROJECT_FILES, OWNERS_FILE].filter(f => {
    const md = readText(path.join(proj.memDir, f));
    return !!md && conflictRanges(md).length > 0;
  });
  if (conflicted.length) {
    log.warn(`未裁决冲突块：${conflicted.join('、')} 含 <<<<<<< 标记——search 会跳过冲突段（不计入命中），裁决后再搜；协作面冲突看 kom doctor --team`);
  }
  const mv = memVersion(proj);
  if (mv.ver !== '-') log.info(`${STATUS_TEXT.memver}${mv.ver} · 记忆层最后修改 ${mv.latest}`);
  // 规模观测（D-18）：先让「每次遍历/解析多少」可见，实测触发阈值再谈缓存优化
  // M1：优先读指标账本最后一条；旧 search-stats.json 保留一个版本做回退（老项目没跑过新版 search）
  let searchStat = null;
  const mSearch = lastMetric(proj, 'search');
  if (mSearch && typeof mSearch.files === 'number' && typeof mSearch.bytes === 'number') searchStat = mSearch;
  else {
    try {
      const o = JSON.parse(readText(path.join(proj.memDir, SEARCH_STATS_FILE)) || '');
      if (o && typeof o.files === 'number' && typeof o.bytes === 'number') searchStat = o;
    } catch { /* 两个账都没有：按无记录展示 */ }
  }
  log.info(`规模观测：MEMVER 遍历 ${mv.files || 0} 文件 / ${((mv.bytes || 0) / 1024).toFixed(1)}KB；`
    + `最近 search 解析 ${searchStat ? `${searchStat.date || String(searchStat.ts || '').slice(0, 10) || '?'} · ${searchStat.files} 文件 / ${(searchStat.bytes / 1024).toFixed(1)}KB` : '无记录'}`);
  // 规模画像（P1-3）：只读账本、不现场压测——status 必须快，压测是显式动作（kom bench --scale）
  const scaleInfo = scaleStatusBlock(proj);
  if (scaleInfo.triggered) log.warn(scaleInfo.text);
  else log.info(scaleInfo.text);
  if (args.flags && args.flags['wrapup-ok']) {
    if (readOnlyMode()) log.warn('只读模式下不写消音标记（KOM_READ_ONLY=1）');
    else {
      dismissWrapup(proj);
      log.ok(`收尾提醒已消音 ${WRAPUP_DISMISS_DAYS} 天（今日日志出现后自然不再提）`);
    }
  }
  if (!readOnlyMode()) noteVer(proj, 'read', 'status');
  // harvest 候选区待提炼提醒（旧版位置的 harvest/ 也认，提示迁移）。
  // 处置行：候选文件头（前 10 行）写 `> 处置：已提炼 <日期>` 或 `> 处置：已丢弃 <日期> <原因>` 后
  // 不再计数——「看过、没价值、保留原文」是合法终态，删文件不是唯一出口。
  const disposed = (p) => {
    const md = readText(p) || '';
    return md.split(/\r?\n/).slice(0, 10).some(l => /^>\s*处置[：:]\s*(?:已提炼|已丢弃)/.test(l.trim()));
  };
  let cand = 0;
  let legacy = false;
  for (const d of ['local/harvest', 'harvest']) {
    const abs = path.join(proj.memDir, d);
    if (!exists(abs)) continue;
    let names = [];
    // exists 之后仍可能消失 / 是同名文件（ENOTDIR）（TOCTOU，A5）：按无候选跳过，不抛英文错
    try { names = fs.readdirSync(abs); } catch { continue; }
    const n = names.filter(f => f.endsWith('.md') && !disposed(path.join(abs, f))).length;
    if (d === 'harvest') { legacy = true; continue; }
    cand += n;
  }
  if (legacy) log.warn('发现旧版候选区 .keep-memory/harvest/：请整体挪到 .keep-memory/local/harvest/（默认不入 git），提炼后归档或删除');
  if (cand) log.warn(`harvest 候选区 ${cand} 个文件待提炼（local/harvest/）：按 capture-rules 提炼进记忆层后归档或删除`);

  const terms = countTableRows(readText(path.join(proj.memDir, 'glossary.md')));
  const decMd = readText(path.join(proj.memDir, 'decisions.md')) || '';
  const decHeads = stripComments(decMd).match(/^###\s+./gm) || [];
  const decisions = decHeads.filter(h => !h.includes('{{') && !isPlaceholderLine(h)).length;
  // 占位不进决策计数，但必须可见（UG-08）：文件里那几块模板不是决策，
  // 只报「决策 0 条」会让用户以为文件是空的，而实际是「模板还没填」。
  const decPlaceholders = decHeads.length - decisions;
  const deprCount = (stripComments(decMd).match(/^###.*\[已废弃/gm) || []).length;
  const decKB = (Buffer.byteLength(decMd, 'utf8') / 1024).toFixed(1);
  // 决策库预警线（B4）：按需层不乘会话数，但每次查证取舍的读档成本随体积线性涨；
  // 轮转只收 [已废弃]，活决策的语义归并/年代归档是收尾时的人肉活——先让水位可见
  if (Buffer.byteLength(decMd, 'utf8') > decisionsWarnBytes(proj)) {
    log.warn(`决策库 ${decKB}KB 超 ${(decisionsWarnBytes(proj) / 1024) | 0}KB 预警线：[已废弃] 交 kom tidy 轮转；活决策的归并/年代归档在收尾时做`);
  }
  // 未竟事项计数：勾选框条目（`- [ ]` 或有序写法 `1. [ ]`），过滤模板占位行。
  // 列表格式识别与 tidyLoops / trimLoopsBudget 保持一致（NEXT_ITEM_RE 同族）——
  // 用户把某分区改成有序写法时，计数不能与瘦身/硬预算各认一种，否则「数出来的」与「管的」不是同一批条目。
  // 注：「当前焦点」那行计入未竟是有意的——整个接力棒文件的主题就是「未竟事项」，
  // 焦点是其中一条，不是独立于未竟之外的东西。
  const loops = (stripComments(readText(path.join(proj.memDir, 'open-loops.md')) || '')
    .split(/\r?\n/).filter(l => OPEN_CHECKBOX_RE.test(l.trim()) && !isPlaceholderLine(l))).length;

  // 「待确认」只数真标记：围栏/反引号内的转述与正文顺嘴提到都不算（口径单点在 markdown.mjs，
  // 与 ui 面板共用；两处各写一套正则时同一份记忆会给出两个数字）
  let pending = 0;
  for (const f of PROJECT_FILES) pending += countPendingMarks(readText(path.join(proj.memDir, f)) || '');

  const logs = recentLogs(proj.memDir, 100);
  // 体积盘点（机械转存只归显式 tidy，这里只报告）：棒是每会话全量注入的工作内存，不是档案柜

  const st = loopsStats(proj);
  if (st) {
    log.info(`接力棒 ${(st.bytes / 1024).toFixed(1)}KB · 「下一步」${st.next} 条`);
    if (st.bytes > loopsBudgetBytes(proj)) {
      log.warn(`接力棒 ${(st.bytes / 1024).toFixed(0)}KB 超预算（≈${Math.round(loopsBudgetBytes(proj) / 1024)}KB）：交付报告的归宿是 CHANGELOG/log/reviews，棒上留一行水位与指针；kom tidy 只搬机械可判的，语义压缩交 agent 在收尾时做`);
    }
  }
  const { stats: hitS, cold, engine: engS } = coldFiles(proj);
  // 引擎侧消费（L2 补充）：与显式命中分开列——它答的是「哪个文件还在被引擎读」，
  // 不是「哪条记忆支撑了判断」；合并成单一命中率会让两个口径都失真（CR-12 同理）。
  if (engS.total) {
    log.info(`引擎消费（近 30 天）：${engS.total} 次 / ${engS.byFile.length} 个文件（${engS.byFile.slice(0, 3).map(e => `${e.file}·${e.why}`).join('、')}）——search 的 glossary 扩展真生成备选词时记账，无需 hit:`);
  }
  if (cold.length && (hitS.total || engS.total)) {
    log.warn(`冷记忆 ${cold.length} 个（近 30 天零引用且零引擎消费）：${cold.slice(0, 5).map(c => `${c.file}（${c.kb}KB）`).join('、')}——确认是否过期、该并条或该补索引`);
  }
  // 漏检账本（P1 自动起账）：search 零命中机械落账后，待裁决数必须在必经点可见——
  // 否则账攒了没人裁决，P1「真实漏检 ≥20 例」依旧凑不齐（旧零代码约定失败的同一形态）。
  const missLedgerS = findMissLedger(proj);
  if (missLedgerS.total) {
    log.info(`漏检账本（近 ${cfgInt(proj, 'reflect.missLedgerDays')} 天）：${missLedgerS.total} 条`
      + (missLedgerS.autoPending ? `，其中自动起账待裁决 ${missLedgerS.autoPending} 条（search 零命中，无期望）——kom reflect 看明细，裁决后 kom log 写 miss: <词> → <期望>` : ''));
  }
  // 复用信号（RC-08）：一个「用上了吗」的问题过去被压成一个 usedAuto 数，三处前提任一不成立即 0，
  // 而 0 不带原因——读者无法区分「没人跑」「没人用」「写了但被拒」。四层各报各的分母，不再合成率。
  for (const line of reuseSignalLines(proj, hitS, engS)) log.info(line);
  // 展示-使用账本（M1/M2）已并入上面的复用段（RC-08）：分母与四层分子必须同段出现，
  // 分开两行时「展示 0 条」与「自动命中 0 次」看起来是两个无关的 0。
  const obsHealth = readHealth(proj);
  log.info(`观测健康（近 ${obsHealth.days} 天）：跳写 ${obsHealth.totals.skipped} · 写失败 ${obsHealth.totals.writeFailures} · 连续失败最大 ${obsHealth.maxStreak} · 当前坏行 ${obsHealth.totals.badLines} · 不可读 ${obsHealth.totals.readFailures}`);
  if (obsHealth.issues.length) log.warn(`观测健康明细：${formatHealthIssues(obsHealth)}——修复账本权限/锁竞争/坏行后，删除 local/reflect/health.jsonl 可清空观测`);
  return { mv, terms, decisions, decPlaceholders, deprCount, decKB, loops, pending, logs };
}

function statusSignals(ctx) {
  const { proj, today, terms, decisions, decPlaceholders, deprCount, decKB, loops, pending, logs, log } = ctx;
  log.info(`术语 ${terms} 条 · 决策 ${decisions} 条（${decKB}KB）${decPlaceholders ? ` · 另有 ${decPlaceholders} 条模板占位未使用` : ''} · 未竟事项 ${loops} 条 · 待确认 ${pending} 条`);
  // 别名覆盖（RQ-1）：只观测不门禁——让「没写」在输出里出现，剩下的靠纪律
  const aliasCov = ALIAS_FILES.map(([f, mode]) => ({
    name: f.replace(/\.md$/, ''),
    ...aliasCoverage(readText(path.join(proj.memDir, f)) || '', mode),
  }));
  log.info(`别名覆盖：${aliasCov.map(c => `${c.name} ${c.withAlias}/${c.total}`).join(' · ')}`);
  // 空文件（total=0）不提示：没有条目就没有可覆盖的对象，报了只会制造噪音
  const uncovered = aliasCov.filter(c => c.total > 0 && !c.withAlias).map(c => c.name);
  if (uncovered.length) {
    log.info(`别名覆盖为 0：${uncovered.join(' / ')}（新条目按 capture-rules 补「别名：」行，换说法才搜得到）`);
  }
  // 开场注入仪表：与 recall/boot 共用最终渲染载荷，不把源文件大小冒充模型收到的字节。
  const injection = recallInjectionSnapshot(proj);
  if (injection) {
    const p = injection.parts;
    log.info(`实际注入载荷 ${injection.bytes}B（${(injection.bytes / 1024).toFixed(1)}KB）/ 软预算 ${Math.round(injection.budgetBytes / 1024)}KB`
      + ` · 必读文件 ${p.required}B · 摘要 ${p.summary}B · 提醒 ${p.reminders}B · 现场 ${p.scene}B · 数据 ${p.data}B`
      + ` · 最大 ${PART_NAMES[injection.top[0]]} ${injection.top[1]}B`);
    if (injection.over) log.warn(`实际注入载荷超软预算 ${injection.bytes - injection.budgetBytes}B：补充摘要与提醒已压到下限，剩余必读文件 / 现场保留不截断`);
  }
  if (logs.length) {
    const last = path.basename(logs[logs.length - 1], '.md');
    // 月度合并文件（YYYY-MM）按月末算龄：按当月 1 日会把 30 天龄虚报成 ~59 天
    const lastDay = logEndDate(last, today);
    const gap = daysBetween(lastDay, today);
    log.info(`${STATUS_TEXT.recentLog}${last}${gap === 0 ? '（今天）' : gap > 0 ? `（${gap} 天前）` : ''}`);
    // 结论段空转（RC-03 B）：与 recall 同源（lessonStats），两个界面不各报一套数。
    // 「写了日志」不等于「留下过程」——没有结论的日志，下一场只能看到做完了什么。
    const ls = lessonStats(proj, 7);
    if (ls.days) {
      log.info(`近 ${ls.windowDays} 天结论：${ls.items} 条（${ls.days} 篇日志，${ls.empty} 篇结论段空）`
        + `${ls.empty ? '——结论/踩坑是下一场唯一的过程信号，kom log "<结论>" --note 补写' : ''}`);
    }
    if (gap > 7) log.warn(`已 ${gap} 天没有日志，记忆可能过时；若项目已搁置可忽略`);
  } else {
    log.warn('还没有任何日志，完成任务后用 kom log "摘要" 记录');
  }
  if (pending > 0) log.warn('存在 [待确认] 条目，下次对话应向用户确认或删除');
  const wrap = wrapupNote(proj);
  if (wrap) log.warn(wrap);
  // 会话收尾率（RT-2）：分母只含「可归属且能判定」的场次（已收尾 + 未收尾），
  // unknown（本场开场没记到）与 ambiguous（同日多场，日志证明不了是谁写的）单列、不进分母。
  // 混进分母会把「不知道」算成「做得好」——这正是旧口径报喜的原因。
  const sess = summarizeSessions(proj, { days: SESSION_WINDOW_DAYS, today });
  if (sess.total) {
    const rate = sess.rate == null ? '—' : `${sess.rate}%`;
    log.info(`会话收尾：近 ${SESSION_WINDOW_DAYS} 天 ${sess.total} 场 · 已收尾 ${sess.flushed} · 未收尾 ${sess.unflushed} · 未知 ${sess.unknown} · 无法归属 ${sess.ambiguous}（未收尾率 ${rate}，分母 ${sess.judged} 场 = 已收尾 + 未收尾）`);
    if (sess.unknown) log.info(`  未知 ${sess.unknown} 场：本场开场时间没记到（宿主没给 session_id 或开场未落 boots），不计入分母`);
    if (sess.ambiguous) log.info(`  无法归属 ${sess.ambiguous} 场：同日多场都有开场记录，日志只能证明「有人写过」，不能证明是哪一场`);
    if (sess.legacy) log.info(`  另有 ${sess.legacy} 份旧按日待补证据（只读兼容；kom capture --drop <日期> 可清）`);
  }
  // 反思质量度量覆盖：查询集条数与最近一次分数。只报总命中率会把 canary 混进主分，
  // 所以 v2 指标拆成任务类 / 负例；查询集换了（set 变了）就不与上次比。
  const ev = evalCoverage(proj);
  if (ev) {
    let tail = '；还没跑过（kom reflect --eval）';
    if (ev.last) {
      const l = ev.last;
      const v2 = typeof l.taskT === 'number';
      let delta = '';
      if (v2 && ev.prev && typeof ev.prev.taskT === 'number') {
        if (ev.prev.set && l.set && ev.prev.set !== l.set) delta = '（查询集已换，不与上次比）';
        else {
          const d = l.taskP - ev.prev.taskP;
          if (d !== 0) delta = `（较上次 ${d > 0 ? '+' : ''}${d}）`;
        }
      }
      const neg = v2 && l.negT ? ` · 负例 ${l.negP}/${l.negT}` : '';
      const main = v2 ? `任务类 ${l.taskP}/${l.taskT}` : `${l.pass}/${l.total}（旧口径）`;
      tail = `；最近 ${l.date} ${main}${delta}${neg}`;
    }
    log.info(`eval 查询集：自建 ${ev.user} 条 / 自动生成 ${ev.generated} 条${tail}`);
  } else {
    log.info('eval 查询集：无（kom reflect --eval 会从任务侧信号生成并冻结一套）');
  }
  const rsLine = formatReflectSummary(reflectLastSummary(proj));
  if (rsLine) log.info(rsLine);
  // 经验候选落地文件（RC-09 B）：条数从文件读、不重跑检测器——两处各算一次会出现两个数字。
  // 文件不在（没跑过 reflect）就不显示：这一行是「有东西可处置」的提示，不是「你还没跑」的催促。
  const pendingExp = pendingExperienceCount(proj);
  if (pendingExp !== null) {
    log.info(`待沉淀经验候选 ${pendingExp} 条（local/reflect/pending-experience.md，只报告不写入：${pendingExp ? '挑真教训手工落经验分区' : '本次无可提名'}）`);
  }
  const rrem = reflectReminder(proj);
  if (rrem) log.warn(rrem);
  if (deprCount) log.warn(`决策有 ${deprCount} 条 [已废弃] 未轮转：kom tidy 机械搬入 ${DECISIONS_ARCHIVE_FILE}（查取舍时不必翻尸体，原文永不删）`);
}

function statusQueues(ctx) {
  const { proj, args, log } = ctx;
  // 提升队列：项目层标 [待提升] 的条目机械列出。「是否同一模式、够不够第 3 次复现」是语义判断，
  // 交给 agent；这里只保证队列跨会话可见、不靠记忆（2026-09 实测：提升规则设计了 17 天没人执行）
  const promo = [];
  for (const f of ['conventions.md', 'decisions.md', 'glossary.md']) {
    const md = readText(path.join(proj.memDir, f));
    if (!md) continue;
    md.split(/\r?\n/).forEach((l, i) => {
      if (l.includes('[待提升]')) promo.push(`${f}:${i + 1} ${l.trim()}`);
    });
  }
  if (promo.length) {
    log.warn(`提升队列 ${promo.length} 条（[待提升]）：复现够数后用 kom pref "<结论>" 进入待审队列，再由本人在交互终端批准`);
    for (const l of promo.slice(0, 5)) log.info(memoryData(l.length > 110 ? `${l.slice(0, 110)}…` : l));
    if (promo.length > 5) log.info(`…其余 ${promo.length - 5} 条见标记处`);
  }

  // 接力棒漂移（RT-4）：接力棒里可机械核对的声明 vs 权威现值。
  // 只报告不改写——接力棒是用户的现场记录，改写权在用户（kom focus 回写）。
  // 退出码契约：status 恒 0（漂移是待回写，不是命令失败）；doctor 才把它计入 issues。
  {
    const drift = collectDrift(proj);
    if (drift.items.length) {
      log.warn(formatDriftHead(drift.items.length));
      for (const it of drift.items) log.info(formatDriftItem(it, drift.file));
    }
  }

  // 跨项目模式自动发现（L1）：不等 [待提升] 手工标记，主动扫已登记项目的条目簇。
  // 语义门槛（够不够第 3 次复现、该不该提升）仍是 agent 判断——这里只保证「候选不靠谁想起来」。
  if (args.flags && args.flags.cross) {
    const { patterns, scanned, registry } = findCrossProjectPatterns(proj);
    log.info(`登记册生命周期：活跃 ${registry.active} · 存在未初始化 ${registry.uninitialized} · 路径缺失 ${registry.missing} · 已归档 ${registry.archived}`);
    const missing = registry.rows.filter(r => r.status === 'missing');
    if (missing.length) log.info(`路径缺失：${missing.slice(0, 20).map(r => r.name).join('、')}${missing.length > 20 ? `…其余 ${missing.length - 20} 个` : ''}（不参与跨项目分母；可用 kom forget --dir <路径> --dry-run 预览）`);
    const uninitialized = registry.rows.filter(r => r.status === 'uninitialized');
    if (uninitialized.length) log.info(`存在未初始化：${uninitialized.slice(0, 20).map(r => r.name).join('、')}${uninitialized.length > 20 ? `…其余 ${uninitialized.length - 20} 个` : ''}`);
    if (registry.outside) log.info(`块外登记 ${registry.outside} 行（默认不参与跨项目扫描；kom forget --dry-run 会一并预览）`);
    if (scanned.truncated) {
      log.warn(`跨项目聚类已截断 ${scanned.truncated} 条（上限 ${pairwiseMaxEntries(proj)}）：只比较前 ${scanned.entries} 条；调大 kom config set cross.pairwiseMaxEntries <n> --basis "<依据>"`);
    }
    if (!patterns.length) {
      log.info(`跨项目模式候选：无（已扫描 ${scanned.projects} 个项目 / ${scanned.entries} 条条目，未发现 ≥${crossSimMin()} 相似度的跨项目模式）`);
    } else {
      log.warn(`跨项目模式候选 ${patterns.length} 组（同一模式 ≥2 项目出现；已扫描 ${scanned.projects} 个项目 / ${scanned.entries} 条）：复现够数就 kom pref 提升并摘标`);
      patterns.slice(0, 5).forEach((p, i) => {
        log.info(`  ${i + 1}. ${p.projects.join(' / ')}：「${p.sample.length > 60 ? `${p.sample.slice(0, 60)}…` : p.sample}」`);
        for (const m of p.members.slice(0, 4)) log.info(`     ${m.project}/${m.file}:${m.line}`);
        log.info(`     key ${memoryData(p.key)}（否决：${safeCommandToken(p.key) ? `kom reflect --dismiss ${p.key} --reason "<原因>"` : '需人工核对，不生成命令'}）`);
      });
      if (patterns.length > 5) log.info(`  …其余 ${patterns.length - 5} 组未逐条列出`);
    }
    // 判噪回流候选（M4）：跨项目判过的噪声不该等人想起来跑 --global 才看见
    try {
      const cd = crossDismissCandidates();
      if (cd.rows.length) {
        log.warn(`跨项目判噪回流 ${cd.rows.length} 个词（≥${learnedMinProjects()} 个项目判噪）：kom reflect --global 查看，确认后 --learn <词> 让所有项目不再提名`);
      }
    } catch { /* 摘要读不到不影响跨项目模式 */ }
  }

  // 批次接力体检：.current 不入 git，clone 后可能缺失；多个批次自称在途 = 需要人工裁决。
  // 指针有效时，非当前批次的「自称在途」是历史存档撒谎（旧版 close 不落笔），降为提示
  const bDir = path.join(proj.memDir, 'batches');
  let bFiles = [];
  try { bFiles = fs.readdirSync(bDir).filter(f => f.endsWith('.md')); } catch { /* 无批次目录 */ }
  const inFlight = bFiles.filter(f => batchFileInFlight(path.join(bDir, f)));
  const curName = readText(path.join(bDir, '.current'))?.trim() || '';
  const liars = inFlight.filter(f => f !== curName);
  if (!curName && liars.length > 1) {
    log.warn(`有 ${liars.length} 个批次文件自称「进行中」（${memoryData(liars.join('、'))}）：确认唯一在途后 kom batch adopt <文件名>，其余把头部改为已关闭`);
  } else if (!curName && liars.length === 1) {
    log.info(`进行中批次 ${memoryData(liars[0])} 待认领（.current 缺失，跨机器 clone 后常见）：跑 kom batch list 会自动认领`);
  } else if (curName && liars.length) {
    log.info(`批次文件 ${memoryData(liars.join('、'))} 自称「进行中」但不是当前批次（.current=${memoryData(curName)}）：多为旧版 close 未落笔的存档，把头部改为「已关闭」可消除提示`);
  }
  const half = curName ? batchHalfState(proj) : null;
  if (half) log.warn(memoryData(half));
}
