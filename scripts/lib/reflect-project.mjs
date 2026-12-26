// reflect-project.mjs — 项目层反思扫描、报告与机械应用
// 对外只暴露运行入口与两个既有 apply 函数；锁、快照、指标和写入顺序藏在实现内。

import path from "node:path";

import { eolOf, exists, faultPoint, info, nowTime, ok, oneline, readForRewrite, safeCommandToken, sanitizeTerminalText, todayStr, userError, warn, writeText } from "./base.mjs";
import { isRejectedKey } from "./candidates.mjs";
import { fenceStates, glossaryTerms } from "./markdown.mjs";
import { assertVersionForWrite, freshVerNote, markWriter, noteVer } from "./memory.mjs";
import { lockForCommand } from "./lock.mjs";
import { debugDegraded } from "./diagnostics.mjs";
import { aggregateDismissedTerms, learnedMinProjects, syncDismissExport } from "./learned.mjs";
import { touchActivity } from "./registry.mjs";
import { appendLog } from "./loops.mjs";
import { appendMetric, readMetrics } from "./metrics.mjs";
import { cfgInt } from "./config.mjs";
import { scanEntryLifecycle, formatLifecycleSection } from "./lifecycle.mjs";
import { findMissLedger, REFLECT_SCAN_FILES } from "./reflect-read.mjs";
import { buildReflectSnapshot, duplicateRejectKey, EXP_PHRASE_RE, filterRejectedDuplicates, findDuplicateGroups, findExperienceCandidates, findMissingTerms, findPendingPitfallCandidates, findStalePending, findSupersedeGaps, newScanBucket, readDismissed } from "./reflect-read-extra.mjs";
import { PITFALLS_DIR } from "./pitfalls-read.mjs";
import { NOISE_LABELS } from "./term-noise.mjs";

// 句式候选的预览口径：**首句给上下文 + 命中子句给信号**，不按前缀截断。
// 为什么：真教训常写在长条目的后半段，而「这条讲什么」写在开头——只给前缀，读的人看到「完成…：」
// 就判它是流水行（RC-07 的抽样正是这么把本仓最厚三条判成噪声的）；只给命中子句，又丢掉钩子
// （`…没有用兜底告警替代根因` 单独摆着，看不出这条讲的是复审路径的验收判据）。
// 子句只按中文句读（。；;）切，不切逗号：逗号会把「必须 A，否则 B」这种因果拆成两半，只剩威胁没有理由。
const PHRASE_EXCERPT_MAX = 140;
function phraseExcerpt(text) {
  const s = oneline(text);
  if (s.length <= PHRASE_EXCERPT_MAX) return s;
  const cut = (x, n) => (x.length > n ? `${x.slice(0, n)}…` : x);
  const parts = s.split(/(?<=[。；;])/).map(p => p.trim()).filter(Boolean);
  const at = parts.findIndex(p => EXP_PHRASE_RE.test(p));
  // 首句自带信号：这一句就是它，不必再拼
  if (at <= 0) return cut(parts[0] || s, PHRASE_EXCERPT_MAX);
  return `${cut(parts[0], 60)}…${cut(parts[at], 100)}`;
}

// 经验候选落地文件（RC-09 B）：日期 / 原文 / 来源 `文件:行号` / `单日|跨日` 标注，两条通道分开。
// 与终端报告的区别只在两处：给**完整原文**（文件是用来读的，不是每行都有预算），以及明确写出
// 「这里到 conventions 之间没有自动通道」——否则下一个人会以为攒着攒着就自动进经验分区了。
function pendingExperienceMarkdown(exp, date) {
  const tok = (exp && exp.items) || [];
  const ph = (exp && exp.phrases && exp.phrases.items) || [];
  const total = tok.length + ph.length;
  const lines = [
    `# 待沉淀经验候选（${date}）`,
    '',
    `- 计数：标识符 ${tok.length} / 句式 ${ph.length} / 合计 ${total} 条`,
    `- 来源：kom reflect ${date} 的报告快照（local/reflect/${date}.md）`,
    '- 纪律：本文件只供人 / agent 挑选，与 conventions.md「经验 / 反模式」之间**没有**自动通道；',
    '  经验条目要「适用 / 做法 / 边界 / 置信度」四段语义，机械写只会造噪音（`--apply` 不处理经验候选）。',
    '',
  ];
  if (!total) {
    lines.push('无候选：本次扫描没有可提名的经验行（零候选 ≠ 零扫描——扫描量见同日快照）。');
    return `${lines.join('\n')}\n`;
  }
  lines.push(`## 标识符通道（${tok.length} 条：同一标识符跨 ≥2 天重复）`, '');
  if (!tok.length) lines.push('- （本次无）');
  for (const it of tok) {
    lines.push(`- ${it.token}（${it.days.length} 天：${it.days.join('、')}）`);
    for (const e of it.evidence) lines.push(`  来源：log/${e.file}:${e.line}（${e.day}）`);
  }
  lines.push('', `## 句式通道（${ph.length} 条：中文叙述型教训，一次即列）`, '');
  if (!ph.length) lines.push('- （本次无）');
  for (const it of ph) {
    lines.push(`- [${it.count > 1 ? `跨日 ${it.count} 次` : '单日'}] ${oneline(it.text)}`);
    lines.push(`  来源：log/${it.file}:${it.line}`);
  }
  return `${lines.join('\n')}\n`;
}

function pendingPitfallsMarkdown(pit, date) {
  const lines = [
    `# 待沉淀坑候选（${date}）`,
    '',
    `- 计数：候选 ${pit.total} 条 / 已扫 ${pit.scannedFiles} 篇日报（近 ${pit.days} 天）`,
    `- 来源：kom reflect ${date} 的报告快照（local/reflect/${date}.md）`,
    `- 纪律：本文件只供人 / agent 挑选，与 ${PITFALLS_DIR}/<tech>.md 之间**没有**自动通道；`,
    '  确认后用建议命令 `kom pitfall add "…" --tech <tech>` 落库并手工补四段（症状 / 根因 / 正解 / 证据）。',
    '',
  ];
  if (!pit.total) {
    lines.push('无候选：本次扫描没有带证据的踩坑结论（零候选 ≠ 零扫描——扫描量见同日快照）。');
    return `${lines.join('\n')}\n`;
  }
  for (const it of pit.items) {
    lines.push(`- ${oneline(it.title)}`);
    lines.push(`  来源：${it.locations.join('、')}${it.count > 1 ? `（出现 ${it.count} 次）` : ''}`);
    lines.push(`  证据：${it.evidence.join('、')}`);
    lines.push(`  建议：${it.suggestion}`);
  }
  if (pit.truncated) {
    const t = pit.truncated;
    lines.push('', `截断：按「出现次数降序 + 日报日期降序 + 文件行号」取前 ${t.cap} 条，另有 ${t.dropped} 条未列（调大 reflect.missingCap 查看）。`);
  }
  return `${lines.join('\n')}\n`;
}

function pendingPitfallsSection(pit) {
  const capNote = pit.truncated ? `（列前 ${pit.items.length} 条，另有 ${pit.truncated.dropped} 条未列；调大 reflect.missingCap 查看）` : '';
  const out = [`待沉淀坑候选（近 ${pit.days} 天「结论 / 踩坑」带证据的踩坑结论，${PITFALLS_DIR}/ 未收录；只报告不写入）：${pit.total} 条${capNote}`];
  if (!pit.total) {
    out.push(`  - 无候选：扫描 ${pit.scannedFiles} 篇日报未发现（零候选 ≠ 没扫）`);
    return out;
  }
  for (const it of pit.items) {
    const times = it.count > 1 ? `；出现 ${it.count} 次` : '';
    out.push(`  - ${oneline(it.title)}（${it.locations[0]}；证据：${it.evidence.join('、')}${times}）`);
    out.push(`     ${it.suggestion}`);
  }
  return out;
}

function scanLine(scan, missDays, life = null, unreadable = null) {
  if (!scan) return null;
  const z = { files: 0, entries: 0 };
  const b = { dup: z, stale: z, missing: z, miss: z, cold: z, ...scan };
  const failed = unreadable || { files: [], logs: [] };
  const badTotal = failed.files.length + failed.logs.length;
  const bad = badTotal > 0
    ? ` · 读取失败 ${badTotal} 文件`
      + (badTotal
        ? `（${[...failed.files, ...failed.logs.map(f => `日志 ${f}`)].join('、')}）`
        : '')
    : '';
  return `扫描量：重复结论 ${b.dup.files} 文件/${b.dup.entries} 条目 · 老化 ${b.stale.files} 文件/${b.stale.entries} 条目`
    + ` · 缺词 ${b.missing.files} 日报/${b.missing.entries} 术语 · 漏检近 ${missDays} 天 ${b.miss.files} 日报/${b.miss.entries} 条 miss`
    + (b.exp ? ` · 待沉淀经验 ${b.exp.files} 日报/${b.exp.entries} 条 token 结论` : '')
    + (b.exp && b.exp.phraseEntries ? `/${b.exp.phraseEntries} 条句式候选行` : '')
    + (b.pitfall ? ` · 待沉淀坑 ${b.pitfall.files} 日报/${b.pitfall.entries} 条候选` : '')
    + (b.miss.autoPending ? `（含自动起账待裁决 ${b.miss.autoPending}）` : '')
    + (b.cold && (b.cold.files || b.cold.entries) ? ` · 冷条目 ${b.cold.files} 文件/${b.cold.entries} 条目` : '')
    + (b.supersede ? ` · supersedes ${b.supersede.files} 文件/${b.supersede.entries} 单元` : '')
    + (b.global ? ` · 全局时效 ${b.global.files} 文件/${b.global.entries} 条目` : '')
    + (life ? ` · 冷阈值 ${life.coldDays} 天` : '')
    + bad;
}

function buildReport(dups, stale, missing, dismissedCount = 0, missLedger = { total: 0, top: [] }, scan = null, limits = {}) {
  const staleDays = limits.staleDays ?? cfgInt(null, 'reflect.staleDays');
  const missDays = limits.missDays ?? cfgInt(null, 'reflect.missLedgerDays');
  const rejectDays = limits.rejectDays ?? cfgInt(null, 'reflect.rejectDays');
  const rejectedSuppressed = limits.rejectedSuppressed || 0;
  const missingTerms = (missing && missing.terms) || [];
  const learnedSkipped = (missing && missing.learnedSkipped) || 0;
  // RC-02：噪声过滤与截断都要能被看见——「0 个候选」与「15 条被规则挡掉」是两件事
  const noise = (missing && missing.filtered) || null;
  const noiseNote = (() => {
    if (!noise || !noise.total) return '';
    const parts = Object.entries(NOISE_LABELS)
      .filter(([k]) => noise.byRule[k])
      .map(([k, label]) => `${label} ${noise.byRule[k]}`);
    return `过滤 ${noise.total} 条噪声（${parts.join(' / ')}）`;
  })();
  const gaps = limits.supersede || [];
  const pits = limits.pitfalls || { total: 0, items: [], scannedFiles: 0, days: cfgInt(null, 'reflect.expCandidateDays'), truncated: null };
  const lines = [`# kom reflect — 确定性反思候选（${todayStr()}）`, ''];
  const sl = scanLine(scan, missDays, limits.lifecycle, limits.unreadable);
  if (sl) lines.push(sl, '');
  const unreadableTotal = limits.unreadable
    ? limits.unreadable.files.length + limits.unreadable.logs.length
    : 0;
  if (unreadableTotal) {
    lines.push(`注意：本次有 ${unreadableTotal} 个文件读取失败，候选结果不含这些文件；`
      + '「零候选」不能证明它们没有问题，先修复权限/占用再跑。');
    lines.push('');
  }
  if (!dups.length && !stale.length && !missingTerms.length && !missLedger.total && !gaps.length
    && !(limits.experience && limits.experience.total)
    // 句式通道单独判零：只看 exp.total 会让「标识符 0 / 句式 10」落进「无候选」，
    // 而诊断的结论恰恰是标识符通道只覆盖 7% 语料——把新通道的产出算成零等于白做。
    && !(limits.experience && limits.experience.phrases && limits.experience.phrases.total)
    && !(limits.pitfalls && limits.pitfalls.total)) {
    // 被判噪 / 停用词拦下的词不是「没发现」：零候选里必须能看出「过滤掉了多少」。
    // 人工确认过的（判噪 / 已学）与规则派生的（命令名 / 扩展名…）口径不同，分开说：
    // 前者是「有人看过并判定为噪声」，后者是「机械规则拦下」——混成一句会把误杀也说成已确认。
    const suppressed = [];
    if (dismissedCount) suppressed.push(`${dismissedCount} 个已判噪`);
    if (learnedSkipped) suppressed.push(`${learnedSkipped} 个已学停用词`);
    const humanNote = suppressed.length
      ? `${suppressed.join('、')}（均已确认过，不再列出：--list-dismissed / --list-learned 查看）`
      : '';
    const noisePart = noiseNote ? `${noiseNote}（规则派生，非人工确认）` : '';
    const side = [humanNote, noisePart].filter(Boolean).join('；');
    if (rejectedSuppressed) {
      // 被拒绝值抑制的重复组不是「没发现」：零候选里要交代抑制了几组与撤销出口
      lines.push(`重复结论：${rejectedSuppressed} 组被拒绝值抑制（${rejectDays} 天内不再列出，不参与 --apply；--list-dismissed 查看 / --undismiss <键> 撤销）。`);
      lines.push(side
        ? `无候选：其余检测器均为零；缺词侧 ${side}。`
        : '无候选：其余检测器（待确认老化 / 缺词 / 漏检账本 / supersedes 对账 / 待沉淀经验 / 待沉淀坑）均为零。');
    } else {
      lines.push(side
        ? `无候选：重复结论 / 待确认老化 / 漏检账本 / supersedes 对账 / 待沉淀经验均为零；缺词侧 ${side}。`
        : '无候选：未发现可机械处理的反思项（重复结论 / 待确认老化 / 缺词 / 漏检账本 / supersedes 对账 / 待沉淀经验 / 待沉淀坑均为零）。');
    }
    lines.push('零候选 ≠ 零扫描：上面一行是本次实际扫描量；扫描量为零才是检测器没跑。');
    lines.push(...pendingPitfallsSection(pits));
    // 冷条目不是行动候选（不进「无候选」的判定），但信号要在必经路径可见：一行指向详情
    const life0 = limits.lifecycle;
    if (life0 && life0.cold.length) {
      lines.push(`另有冷条目 ${life0.cold.length} 条（≥${life0.coldDays} 天无检索展示且未废弃，供判断不处置）：kom reflect --cold 查看`);
    }
    return lines.join('\n');
  }
  lines.push(`重复结论条目：${dups.length} 组（--apply 可机械废弃旧条目：标记 [已废弃] 保留最新，不删除）${rejectedSuppressed ? `；另有 ${rejectedSuppressed} 组被拒绝值抑制（${rejectDays} 天内不再列出）` : ''}`);
  dups.slice(0, 10).forEach((g, i) => {
    const at = g.items.map(it => `行 ${it.line}${it.date ? `（${it.date}）` : ''}`).join(' 与 ');
    lines.push(`  ${i + 1}. ${g.file} ${at}：「${g.key.slice(0, 60)}」`);
    const rk = duplicateRejectKey(g);
    lines.push(safeCommandToken(rk)
      ? `     否决本组（${rejectDays} 天内不再列出）：kom reflect --dismiss ${rk} --reason "<不是同一主题>"`
      : `     否决本组候选键 ${rk}（含不安全字符，需人工核对，不生成命令）`);
  });
  if (dups.length > 10) lines.push(`  …另有 ${dups.length - 10} 组未逐条列出`);
  lines.push('');
  lines.push(`supersedes 声明对账：${gaps.length} 条（只报告，--apply 不处理）`);
  for (const g of gaps.slice(0, 10)) {
    lines.push(g.kind === 'dangling'
      ? `  - ${g.file}:${g.line} → ${g.target} 悬空（指纹找不到对应条目）：${g.text}`
      : `  - ${g.file}:${g.line} → ${g.target}（目标行 ${g.targetLine}）未标 [已废弃]：${g.text}`);
  }
  if (gaps.length > 10) lines.push(`  …另有 ${gaps.length - 10} 条未逐条列出`);
  lines.push('');
  lines.push(`[待确认] 超过 ${staleDays} 天：${stale.length} 条（需人工裁定，不自动改写）`);
  for (const s of stale.slice(0, 10)) lines.push(`  - ${s.file}:${s.line}（${s.date}，${s.days} 天前）${s.text}`);
  if (stale.length > 10) lines.push(`  …另有 ${stale.length - 10} 条未逐条列出`);
  lines.push('');
  const skipNotes = [];
  if (dismissedCount) skipNotes.push(`${dismissedCount} 个已判噪`);
  if (learnedSkipped) skipNotes.push(`${learnedSkipped} 个已学停用词`);
  lines.push(`glossary 缺词候选（供评估补词，不自动落表）：${missingTerms.length} 个${skipNotes.length ? `（另有 ${skipNotes.join('、')}，不再列出${dismissedCount ? '：--list-dismissed 查看' : ''}）` : ''}`);
  for (const m of missingTerms) {
    const other = m.elsewhere || [];
    // 别的项目判过噪还没到学习门槛：不隐藏，但也不再裸提——判噪结论至少跨项目可见
    const note = other.length
      ? `；已在 ${other.slice(0, 2).map(x => x.name).join('、')}${other.length > 2 ? ' 等' : ''} 判噪`
      : '';
    lines.push(`  - ${m.term}（${m.kind}，${m.files} 个日报文件${note}）`);
  }
  if (noiseNote) {
    lines.push(`  ${noiseNote}——命令表 / 文件后缀 / 分支与远程名 / 项目名 / 记忆层文件名均从环境事实派生，不靠加长 stopwords`);
  }
  if (missing && missing.truncated) {
    const t = missing.truncated;
    lines.push(`  截断：过滤后 ${t.total} 条按「日报文件数降序 + 词字典序」取前 ${t.cap} 条，丢弃 ${t.dropped} 条（未补齐）`);
  }
  const sd = limits.singleDismissed;
  if (sd && sd.count) {
    lines.push(`  跨项目判噪：${sd.count} 个词仅 1 个项目判噪（未达 ${sd.min} 项目门槛，不写入全局停用词表），已判噪但仍在候选里可见：${sd.terms.slice(0, 10).join('、')}${sd.terms.length > 10 ? ' 等' : ''}`);
  }
  if (limits.experience) {
    const exp = limits.experience;
    const ph = exp.phrases || { total: 0, items: [], flowCount: 0, truncated: null };
    // 两条通道恒各占一行表头，0 也写 0——块整体消失会让「扫了没找到」和「通道没跑」看起来一样。
    // 本仓实测就是标识符 0 / 句式 10，缺了这行表头，读者只会以为经验检测整个没生效。
    lines.push(`待沉淀经验候选 · 标识符通道（同一标识符跨 ≥2 天「结论 / 踩坑」重复，经验分区未收录；只报告不写入）：${exp.total} 条`);
    for (const it of exp.items) {
      lines.push(`  - ${it.token}（${it.days.length} 天：${it.days.join('、')}）`);
      for (const e of it.evidence) {
        lines.push(`    证据 ${e.day}${e.file ? `（${e.file}:${e.line}）` : ''}：${oneline(e.text).slice(0, 80)}`);
      }
    }
    // 句式通道（RC-07）单列：与标识符通道并列不替代，两条判据互不覆盖——
    // 标识符靠「同一个词反复出现」，句式靠「中文叙述里有因果/祈使信号」，
    // 混成一张表会让人以为「有 token 的才叫经验」。
    lines.push(`待沉淀经验候选 · 句式通道（中文叙述型教训，信号词取自 capture-rules；不要求跨日，只报告不写入）：${ph.total} 条`);
    for (const it of ph.items) {
      const tag = it.count > 1 ? `${it.count} 次` : '单日';
      lines.push(`  - [${tag}] ${phraseExcerpt(it.text)}（${it.file}:${it.line}）`);
      if (it.count > 1) {
        for (const e of it.evidence.slice(1)) lines.push(`    另见 ${e.day}（${e.file}:${e.line}）：${oneline(e.text).slice(0, 80)}`);
      }
    }
    if (ph.truncated) {
      const t = ph.truncated;
      lines.push(`  截断：按「出现次数降序 + 天数降序 + 原文」取前 ${t.cap} 条，丢弃 ${t.dropped} 条（未补齐）`);
    }
    if (ph.total) {
      lines.push('  写入纪律：经验条目需「适用 / 做法 / 边界 / 置信度」四段，机械写只会造噪音——挑真教训手工落 `conventions.md` 经验分区');
    }
  }
  if (missLedger.total) {
    lines.push('');
    lines.push(`漏检账本（近 ${missDays} 天）：${missLedger.total} 条${missLedger.top.length ? `；高频 Top ${missLedger.top.length}：` : ''}`);
    for (const t of missLedger.top) lines.push(`  - ${t.term}（${t.count} 次，${t.files} 天）`);
    // 自动起账（P1）：search 零命中机械落账的行没有期望，待 agent 裁决——单列，不混进热度表冒充 ground truth
    if (missLedger.autoPending) {
      lines.push(`  自动起账待裁决 ${missLedger.autoPending} 条（search 零命中自动记入，无期望）：逐条裁决“该不该找到”——`);
      for (const r of (missLedger.autoRows || []).slice(0, 5)) {
        lines.push(`  - 「${r.q}」（${r.pending} 次，${r.dates.join('、')}）`);
      }
      lines.push('    该找到 → kom log 正文写 miss: <词> → <期望> 补期望（同查询自动行随即让位）；不该找到 → 无需动作，留作负例证据');
    }
    // 重放闭环（M6）：账本是热度表，重放才回答「现在能否召回」。上次结果就地展示，不用翻账。
    const lr = limits.lastReplay;
    lines.push(lr
      ? `  ↳ 上次重放（${lr.date || String(lr.ts || '').slice(0, 10)}）：已修复 ${lr.fixed} / 仍漏 ${lr.still} / 无法重放 ${lr.unplayable} · 复发 ${lr.relapse} 个查询 —— kom reflect --replay 再验一轮`
      : '  ↳ 这些目前只是热度表：kom reflect --replay 可逐条重放，回答「现在能否召回」（补 D-05）');
    lines.push('  复盘：同一关键词反复漏 = glossary 扩展救不动，才考虑向量（重开条件见选型复议文档）');
  }
  // 条目生命周期（M9）：冷条目不是行动候选（没有可机械应用的处置），不进候选总数与零候选分支，
  // 作为信息段单独列出——判断权在 agent（冷 ≠ 无用，不评分不排序）。
  if (limits.lifecycle) lines.push(...formatLifecycleSection(limits.lifecycle), '');
  lines.push(...pendingPitfallsSection(pits));
  lines.push('');
  lines.push('本命令不调用模型；--apply 只做重复结论的 [已废弃] 标记，其余候选需 agent/用户处置。');
  return lines.join('\n');
}

// ---------- 机械应用（--apply）----------

// 旧重复条目标记 [已废弃 <today>]，保留最新一条不动；只标记不删除，幂等（已标记的组跳过）。
function deprecateLine(raw, today) {
  const m = raw.match(/^(\s*(?:[-+*]|\d+[.)])\s+)/);
  if (!m) return null;
  return `${m[1]}[已废弃 ${today}] ${raw.slice(m[1].length)}`;
}

export function applyMergeDuplicates(proj, dups, today) {
  let marked = 0;
  let skipped = 0;
  const touched = [];
  // 纵深防御（B4b）：直接函数级调用也过滤被 rej: 拒绝值抑制的组（只读 local 账本，不写文件）；
  // 入口 runProjectReflect 已过滤过一次，这里是幂等重放。
  const active = filterRejectedDuplicates(proj, dups, today);
  for (const f of [...new Set(active.map(g => g.file))]) {
    const groups = active.filter(g => g.file === f);
    if (f === 'decisions.md') { skipped += groups.length; continue; }
    const md = readForRewrite(path.join(proj.memDir, f));
    const lines = md.split(/\r?\n/);
    const eol = eolOf(md);
    let fileChanged = false;
    for (const g of groups) {
      if (g.items.some(it => it.raw.includes('[已废弃'))) continue; // 已处置过：幂等跳过
      const sorted = [...g.items].sort((a, b) => {
        const ad = a.date || '', bd = b.date || '';
        return ad < bd ? -1 : ad > bd ? 1 : 0;
      });
      const losers = sorted.slice(0, -1); // 无日期视为最旧；最新一条（日期最大）保留
      let groupMarked = false;
      for (const loser of losers) {
        // TOCTOU 护栏：扫描与应用之间文件可能被手工编辑，行号已漂移——现场首行与扫描时
        // 原文首行不符（或行号越界）就跳过该条，绝不盲改；标错行是静默数据损坏（F-11）。
        // raw 是条目块全文（首行 + 缩进子行 join('\n')），首行比对才对齐。
        if (lines[loser.idx[0]] !== loser.raw.split('\n')[0]) continue;
        const markedLine = deprecateLine(lines[loser.idx[0]], today);
        if (markedLine == null) continue;
        lines[loser.idx[0]] = markedLine;
        groupMarked = true;
      }
      if (groupMarked) { marked++; fileChanged = true; }
    }
    if (!fileChanged) continue;
    let out = lines.join(eol);
    if (!out.endsWith('\n')) out += eol;
    writeText(path.join(proj.memDir, f), out);
    markWriter(proj, 'reflect', 'memory');
    faultPoint('reflect-after-file');
    touched.push(f);
  }
  return { marked, touched, skipped };
}

// ---------- 命令入口 ----------

// 缺词候选登记为 glossary「待补定义」词条（--words）：只登记不撰写定义——定义必须 agent 补。
// 追加到表格末尾，管道字符消毒（| 会劈列），幂等（已有同名词条跳过），登记行写明机械来源。
export function applyAppendMissingTerms(proj, missing, today) {
  if (!missing.length) return { added: 0 };
  const p = path.join(proj.memDir, 'glossary.md');
  const md = readForRewrite(p);
  if (!md) throw userError('glossary.md 不存在，无法登记缺词候选');
  const lines = md.split(/\r?\n/);
  const eol = eolOf(md);
  const existing = new Set(glossaryTerms(proj).map(t => t.toLowerCase()));
  const rows = [];
  for (const m of missing) {
    const term = m.term.replace(/\|/g, '¦').replace(/\r?\n/g, ' ').trim();
    if (!term || existing.has(term.toLowerCase())) continue;
    rows.push(`| ${term} | （待补定义：${m.kind}，${m.files} 个日报文件出现；${today} 反思登记） | ${today} / kom reflect --words |`);
  }
  if (!rows.length) return { added: 0 };
  // 追加位置：glossary 主表（第一张表）的最后一条数据行之后，保持表格连续；找不到则退化为文末。
  // 围栏内行不是真表（示例代码块），跳过——曾把「待补定义」行插进围栏示例里（F-17）；
  // 只认第一张表而非全文件最后一个 | 行，避免插进文件后部的其他表。
  const fence = fenceStates(lines);
  let sepIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (fence[i]) continue;
    if (/^\|[\s:|-]+\|\s*$/.test(lines[i].trim()) && i > 0 && /^\s*\|/.test(lines[i - 1])) { sepIdx = i; break; }
  }
  let at = -1;
  if (sepIdx !== -1) {
    at = sepIdx;
    for (let i = sepIdx + 1; i < lines.length; i++) {
      if (fence[i]) break;
      if (lines[i].trim().startsWith('|')) at = i; else break;
    }
  }
  const insert = rows;
  if (at >= 0) lines.splice(at + 1, 0, ...insert);
  else { lines.push(...insert); }
  let out = lines.join(eol);
  if (!out.endsWith('\n')) out += eol;
  writeText(p, out);
  markWriter(proj, 'reflect', 'memory');
  return { added: rows.length };
}


export function runProjectReflect(proj, args) {
  const apply = !!args.flags.apply;
  const words = !!args.flags.words;
  if (apply) {
    // 写路径：与 focus/log 同一写锁 + 写前对账契约（非本机 lastver 先过 host 闸，F-03）
    lockForCommand(proj.memDir, 'reflect');
    assertVersionForWrite(proj, args.options['if-ver'], { canForce: args.canForce });
  }
  const scan = {
    dup: newScanBucket(), stale: newScanBucket(), missing: newScanBucket(), miss: newScanBucket(),
    cold: newScanBucket(), supersede: newScanBucket(), exp: newScanBucket(), pitfall: newScanBucket(),
  };
  // R7-05：四个检测器共享一次解析快照（lifecycle 还要扫 glossary.md，故并入快照清单）；
  // 4 文件 × 5 检测器的重复读与重复解析收敛为一次。日志类（missing / miss）各有独立
  // 文件集与解析口径，不在快照范围。
  const snapshot = buildReflectSnapshot(proj.memDir, [...REFLECT_SCAN_FILES, "glossary.md"]);
  const allDups = findDuplicateGroups(proj, scan.dup, snapshot);
  // 拒绝值墓碑账（B4b）：被 rej: 否决且未过期的重复组从报告与 --apply 的共用候选集中滤掉；
  // 只读 local 账本，读路径不清理过期项。
  const dups = filterRejectedDuplicates(proj, allDups, todayStr());
  const rejectedSuppressed = allDups.length - dups.length;
  const stale = findStalePending(proj, scan.stale, snapshot);
  const missing = findMissingTerms(proj, scan.missing);
  const missed = findMissLedger(proj, undefined, scan.miss);
  const supersede = findSupersedeGaps(proj, scan.supersede, snapshot);
  // 待沉淀经验（HM-03）：只报告，不自动写入——经验条目要四段语义，机械写只会造噪音
  const experience = findExperienceCandidates(proj, scan.exp);
  // 待沉淀坑候选（卡 03）：只报告不写入踩坑库，独立计数，不混进经验 / 缺词分母
  const pitCandidates = findPendingPitfallCandidates(proj, scan.pitfall);
  // 条目生命周期（M9）：冷条目是信息段不是行动候选，不进零候选分支与候选总数
  const life = scanEntryLifecycle(proj, scan.cold, snapshot);
  const ownDismissed = Object.keys(readDismissed(proj));
  // 缺词判噪口径：rej: 拒绝值键单列为「被拒绝值抑制的合并组」，不混进「N 个已判噪」
  const dismissedCount = ownDismissed.filter(k => !isRejectedKey(k)).length;
  // 判噪回流门槛可见（RC-02 C）：只有 1 个项目判噪的词够不到学习门槛，既不进全局停用词表，
  // 也不该在报告里隐身——否则「跨项目判噪 0 个待确认」会被读成「没人判过噪」。
  // 本项目自己判过的词要排除：它们已在「N 个已判噪」里交代，再列一遍会让
  // 「判噪后不再列为候选」这类断言与阅读都失真。
  let singleDismissed = null;
  try {
    const own = new Set(ownDismissed.map(k => k.toLowerCase()));
    const single = aggregateDismissedTerms().rows
      .filter(r => r.count === 1 && !own.has(r.term.toLowerCase()));
    if (single.length) {
      singleDismissed = { count: single.length, terms: single.map(r => r.term), min: learnedMinProjects() };
    }
  } catch { /* 无全局判噪摘要：本机房未回流过，跳过 */ }
  // 重放闭环（M6）：报告漏检段带上次重放结果（无则提示命令）
  const lastReplay = readMetrics(proj, 0).filter(o => o && o.cmd === 'replay').pop() || null;
  // 判噪回流（M4）：把本项目判噪词表刷新进全局摘要（中心聚合只读这份摘要，不读别人的 local/）。
  // 尽力而为：全局未初始化或抢不到锁都只是本轮不回流，判噪本身已落项目表。
  try { syncDismissExport(proj); } catch { /* 回流失败不影响反思 */ }
  // 读取失败不静默消失（F-16 / CR-009）：快照按文件去重后的失败清单 + 日志直读失败清单。
  // 同一文件被四个检测器各读一次只报一次；缺词与漏检两条路径扫同一批日志，按文件名取并集，
  // 否则一份坏日志会被算成两份。
  const failedFiles = snapshot.failed();
  const logFailures = new Set([
    ...(scan.missing.unreadableFiles || []),
    ...(scan.miss.unreadableFiles || []),
  ]);
  const unreadable = { files: failedFiles.map(x => x.file), logs: [...logFailures] };
  const report = buildReport(dups, stale, missing, dismissedCount, missed, scan, {
    staleDays: cfgInt(proj, 'reflect.staleDays'),
    missDays: cfgInt(proj, 'reflect.missLedgerDays'),
    rejectDays: cfgInt(proj, 'reflect.rejectDays'),
    rejectedSuppressed,
    lastReplay,
    lifecycle: life,
    supersede,
    experience,
    pitfalls: pitCandidates,
    unreadable,
    singleDismissed,
  });
  console.log(sanitizeTerminalText(report));
  // 读取失败不静默消失（F-16）：有跳过的文件时显式交代，「0 候选」与「没读到」可分
  const unreadableScanned = unreadable.files.length + unreadable.logs.length;
  if (unreadableScanned) {
    const names = [...unreadable.files, ...unreadable.logs.map(f => `日志 ${f}`)].join('、');
    warn(`反思扫描跳过 ${unreadableScanned} 个读取失败的文件（${names}）——「0 候选」不含这些文件，先修复权限/占用再跑`);
  }
  // 指标账本（M1）：候选数与扫描量都要留史——只留当日快照答不了「这一版比上一版好吗」
  try {
    appendMetric(proj, {
      cmd: 'reflect',
      dup: dups.length, stale: stale.length, missing: missing.terms.length, miss: missed.total,
      cold: life.cold.length, supersede: supersede.length, exp: experience.total,
      // 句式通道单独记账：两条通道的产出混成一个数，答不了「这一版比上一版好」——
      // 标识符是存量（跨日重复才提），句式是增量（每次新写的结论都可能提）。
      expPhrase: (experience.phrases && experience.phrases.total) || 0,
      // 待沉淀坑候选独立记数（卡 03）：不混进 exp / missing 分母
      pitfall: pitCandidates.total,
      learnedSkipped: missing.learnedSkipped,
      scanned: {
        dup: scan.dup.files || 0, stale: scan.stale.files || 0,
        missing: scan.missing.files || 0, miss: scan.miss.files || 0,
        supersede: scan.supersede.files || 0, exp: scan.exp.files || 0,
        pitfall: scan.pitfall.files || 0, unreadable: unreadableScanned,
      },
    });
  } catch { /* 指标落盘失败不阻塞反思 */ }

  // 候选区快照（local/ 不入 git、不入 MEMVER；当日重跑覆盖刷新）
  const reflectDir = path.join(proj.memDir, 'local', 'reflect');
  writeText(path.join(reflectDir, `${todayStr()}.md`), `${report}\n`);
  // 经验候选落地（RC-09 B）：候选过去只活在一次 stdout 里，会话一结束就没了——下一个 agent
  // 既不知道有候选，也无处可读。落地为可读文件只是「看得见」，与 conventions 的经验分区之间
  // 没有任何自动通道：四段语义必须人 / agent 写。
  // 每次运行整文件覆盖（不是追加）：同一候选在两次运行里重复累积，等于把「攒量」当「进展」。
  try {
    writeText(path.join(reflectDir, 'pending-experience.md'), pendingExperienceMarkdown(experience, todayStr()));
  } catch (e) {
    debugDegraded('待沉淀经验候选落盘', e);
  }
  // 待沉淀坑候选落地（卡 03）：与经验同口径——只报告不自动写踩坑库；无候选也写「无候选」，
  // 让「跑过且干净」与「没跑过」可分；整文件覆盖，不累积。
  try {
    writeText(path.join(reflectDir, 'pending-pitfalls.md'), pendingPitfallsMarkdown(pitCandidates, todayStr()));
  } catch (e) {
    debugDegraded('待沉淀坑候选落盘', e);
  }

  if (!apply) {
    noteVer(proj, 'read', 'reflect');
    return;
  }
  if (!dups.length && !words) {
    ok('无重复结论条目可合并（--apply 未做任何改动）');
    return;
  }
  // 缺词登记前先做全量预检：glossary 缺失时不能在重复条目已写盘后才失败。
  if (words && missing.terms.length && !exists(path.join(proj.memDir, 'glossary.md'))) {
    throw userError('glossary.md 不存在，无法执行 --apply --words；未写入任何重复条目标记');
  }
  // 写入前设闸（RC-02 B）：被噪声规则拦下的词逐条交代「为什么不写」。
  // 这条命令的产物是不可逆的术语表污染源（glossary 同时是 expandKeywords 的唯一词源），
  // 只打印「写入 N 条」而不说「跳过 M 条及其规则」，等于让用户无从发现规则错杀。
  if (words) {
    for (const r of ((missing.filtered && missing.filtered.rows) || [])) {
      info(`跳过 ${r.term}：${NOISE_LABELS[r.rule] || r.rule}（${r.files} 个日报文件）`);
    }
  }
  // 无跨文件事务（与 tidy 同边界）：逐文件原子写，中途失败已落盘的标记不回滚，重跑幂等
  const { marked, touched, skipped } = applyMergeDuplicates(proj, dups, todayStr());
  const wordsNote = words ? applyAppendMissingTerms(proj, missing.terms, todayStr()) : { added: 0 };
  if (marked > 0) {
    appendLog(proj, '## 完成', `- ${nowTime()} kom reflect --apply 废弃重复结论 ${marked} 组（${touched.join('、')}，保留各组最新一条）`, 'reflect');
  }
  ok(`已废弃 ${marked} 组重复结论的旧条目：${touched.join('、')}${freshVerNote(proj)}`);
  if (skipped) info(`${skipped} 组 ADR 重复候选未做机械废弃：decisions.md 必须按整节语义判断`);
  if (words) {
    if (wordsNote.added > 0) ok(`glossary 已登记 ${wordsNote.added} 个「待补定义」词条（定义需 agent 撰写补全）`);
    else if (!missing.terms.length) info('无可写入词条：过滤后候选为 0，glossary 未改动');
    else info('缺词候选均已在 glossary 中，未追加');
  } else if (missing.terms.length) {
    info(`另有 ${missing.terms.length} 个缺词候选，需补词时跑 kom reflect --apply --words`);
  }
  if (stale.length) info(`另有 ${stale.length} 条 [待确认] 超 ${cfgInt(proj, 'reflect.staleDays')} 天，需人工裁定（未自动改写）`);
  touchActivity(proj);
  noteVer(proj, 'write', 'reflect');
}
