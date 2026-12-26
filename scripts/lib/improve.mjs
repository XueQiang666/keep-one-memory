// improve.mjs — kom improve 只读改进提案（M7）
// 汇总五个证据面（metrics / reflect 候选 / 判噪回流 / 漏检 / 部署体检），
// 生成「证据 → 建议 → 验收 → 回滚」四段式提案。铁律：**每条建议必须引用证据键**，
// 否则模板拒收（emit() 的硬检查）——没有证据就没有建议，宁缺毋滥。
// 只读：不改写任何记忆、不动版本；只落 metrics（与 eval/replay 同类，只读模式拒收）。
import fs from 'node:fs';
import path from 'node:path';

import { safeCommandToken, todayStr } from './base.mjs';
import { cfgInt, readTuning } from './config.mjs';
import { appendMetric, readMetrics } from './metrics.mjs';
import { crossDismissCandidates } from './learned.mjs';
import { requireProject } from './project.mjs';
import { deployFix, inspectDeploymentRows } from './deploy-inspect.mjs';
import { findMissLedger } from './reflect-read.mjs';
import { readHealth } from './health.mjs';
import {
  duplicateRejectKey,
  filterRejectedDuplicates,
  findDuplicateGroups,
  findMissingTerms,
  findStalePending,
} from './reflect-read-extra.mjs';

// ---------- 证据面 ----------

// 部署新鲜度（doctor 维度的只读子集）：状态一律来自共享 deploy-inspect.mjs，
// 与 doctor／console／install 同源；这里只把未生效的安装点转成提案证据。
function deployDrift() {
  const out = [];
  for (const row of inspectDeploymentRows()) {
    if (!row.installed) continue;
    for (const st of row.targets) {
      if (!st.path || !fs.existsSync(st.path)) continue;
      if (st.tone !== 'warn' && st.tone !== 'bad') continue;
      out.push({
        name: row.name,
        inst: st.path,
        mode: row.mode,
        label: st.label,
        diffs: (st.diffs || []).length,
      });
    }
  }
  return out;
}

// eval 分数趋势：同 set 相邻两行（total 相同才是同一套题），任务类下降即退化
function evalTrends(rows) {
  const bySet = new Map();
  for (const r of rows) {
    if (r.cmd !== 'eval' || !r.set) continue;
    if (!bySet.has(r.set)) bySet.set(r.set, []);
    bySet.get(r.set).push(r);
  }
  const out = [];
  for (const [set, list] of bySet) {
    if (list.length < 2) continue;
    const prev = list[list.length - 2];
    const cur = list[list.length - 1];
    if (prev.taskT !== cur.taskT || cur.taskT === 0) continue;
    if (cur.taskP < prev.taskP) out.push({ set, prev, cur });
  }
  return out;
}

// ---------- 规则（证据 → 建议，无证据返回 []）----------
// 每条建议四段：evidence（带键）/ action / accept / rollback。

const ruleEvalDrop = (ev) => ev.evalDrops.map(d => ({
  id: 'IMP-EVAL-DROP',
  title: `eval 同套题任务类分数下降（set=${d.set}）`,
  evidence: `metrics cmd=eval set=${d.set}：任务类 ${d.prev.taskP}/${d.prev.taskT}（${String(d.prev.ts).slice(0, 10)}）→ ${d.cur.taskP}/${d.cur.taskT}（${String(d.cur.ts).slice(0, 10)}）`,
  action: `先查调参账本：kom config log —— 若 ${String(d.prev.ts).slice(0, 10)} 之后改过阈值，先 kom config unset <键> 复测；没改参数则回忆该日期前后的记忆层改动（删条目 / 改写 / 判噪）`,
  accept: `重跑 kom reflect --eval：同 set 任务类分数回到 ${d.prev.taskP}/${d.prev.taskT} 或以上`,
  rollback: '调参引起的用 kom config unset <键> --basis "<原因>"（账本已记，可追溯）；记忆内容引起的按 kom drift 找回',
}));

const ruleGlossary = (ev) => ev.missing.slice(0, 3).map(m => ({
  id: 'IMP-GLOSSARY',
  title: `补 glossary 词条「${m.term}」`,
  evidence: `reflect 缺词候选 term=${m.term}（${m.kind}，${m.files} 个日报文件）——glossary 未收录、未判噪`,
  action: `glossary.md 补一行：「${m.term}」<一句定义>（${todayStr()}，别名：<…>）——判定检索靠词面，别名写查询里真正会出现的那种写法`,
  accept: `补词后 kom reflect --eval 同 set 任务类分数不降；下次 kom reflect 不再提名 term=${m.term}`,
  rollback: '删除 glossary 该行（memver 变化属预期，不算事故）',
}));

const ruleMissRepeat = (ev) => ev.missTop.filter(t => t.count >= 2).slice(0, 3).map(t => ({
  id: 'IMP-MISS-REPEAT',
  title: `复发关键词「${t.term}」进 glossary（比缺词候选证据更强：已真实漏过 ${t.count} 次）`,
  evidence: `miss 账本 term=${t.term} count=${t.count} files=${t.files}`,
  action: `glossary.md 补词条或别名；然后 kom reflect --replay 验证修复`,
  accept: `下次 kom reflect --replay：term=${t.term} 相关查询从仍漏变为已修复`,
  rollback: '删除 glossary 该行',
}));

const ruleReplayStill = (ev) => {
  const r = ev.lastReplay;
  if (!r || !r.still || r.source !== 'miss') return [];
  return [{
    id: 'IMP-REPLAY-STILL',
    title: `上次重放仍有 ${r.still} 条漏检未修复`,
    evidence: `metrics cmd=replay source=miss 仍漏=${r.still}（${String(r.ts).slice(0, 10)}）`,
    action: `kom reflect --replay 看仍漏明细（带「缺词：X」归因）→ 按归因补词条/别名 → 再重放验证`,
    accept: '下次 kom reflect --replay：仍漏归零（或至少比上一次少）',
    rollback: '补错的词条删掉即可；重放本身不改写记忆',
  }];
};

const ruleLearned = (ev) => ev.crossRows.slice(0, 2).map(r => ({
  id: 'IMP-LEARNED',
  title: `跨项目判噪回流：确认学习停用词「${r.term}」`,
  evidence: `跨项目判噪回流 term=${r.term}（${r.count} 个项目判噪：${(r.sources || []).map(s => s.name).join('、')}）`,
  action: safeCommandToken(r.term)
    ? `kom reflect --learn ${r.term} --reason "<为什么是噪声>"——一次学习，所有项目不再提名`
    : '候选词含不安全字符，需人工核对后再决定是否学习，不生成命令',
  accept: `下次 kom reflect --global 不再列出 term=${r.term}`,
  rollback: safeCommandToken(r.term)
    ? `kom reflect --unlearn ${r.term}（账本留痕，可撤销）`
    : '不生成撤销命令；如需撤销请人工核对候选词',
}));

const ruleDup = (ev) => ev.dups.slice(0, 3).map(g => {
  const rk = duplicateRejectKey(g);
  const safe = safeCommandToken(rk);
  const rejectHint = safe
    ? `；若这组不是同一主题：kom reflect --dismiss ${rk} --reason "<不是同一主题>"（${ev.rejectDays} 天内不再列出，也不被 --apply 合并）`
    : '';
  return {
    id: 'IMP-DUP',
    title: '重复结论并条',
    evidence: `reflect 重复结论 ${g.file}：${g.items.map(it => `行${it.line}${it.date ? `(${it.date})` : ''}`).join(' 与 ')}——「${String(g.key).slice(0, 40)}」`,
    action: `kom reflect --apply（机械废弃旧条目：标 [已废弃] 保留最新，不删除）${rejectHint}`,
    accept: '下次 kom reflect：重复结论 0 组',
    rollback: `--apply 只做标记不删除；误废弃手工把该行 [已废弃] 前缀去掉即恢复${safe ? `；已判噪候选撤销：kom reflect --undismiss ${rk}` : ''}`,
  };
});

const ruleStale = (ev) => {
  if (ev.stale.length < ev.staleMin) return [];
  return [{
    id: 'IMP-STALE',
    title: `[待确认] 积压 ${ev.stale.length} 条（超 ${ev.staleDays} 天），该裁定了`,
    evidence: `reflect [待确认] ${ev.stale.slice(0, 3).map(s => `${s.file}:${s.line}(${s.days}天)`).join('、')}${ev.stale.length > 3 ? ` 等 ${ev.stale.length} 条` : ''}`,
    action: '逐条裁定：仍有效 → 补 [已验证 YYYY-MM-DD]；失效 → 改写或标 [已过期 → 见 X]；说不清 → 判噪期约定',
    accept: `下次 kom reflect：[待确认] 数量 ≤ improve.staleMin（${ev.staleMin}）`,
    rollback: '裁定只改标记不改事实；写错可手工改回',
  }];
};

const ruleTuningUnmeasured = (ev) => {
  const last = ev.lastTuning;
  if (!last || last.unset) return [];
  // B33：只有「ts 严格晚于这次调参」的 eval 行才算量化过效果。只判存在性（`some(r => r.cmd==='eval')`）
  // 会把调参之前的旧 eval 行当成后测证据——调完没复测也不再提醒，等于账实不符。
  // tuning 行与 metrics 行都带 ts（nowStamp，字典序可比），缺失 ts 时保守出提案。
  if (last.ts && ev.metricsRows.some(r => r.cmd === 'eval' && r.ts > last.ts)) return [];
  return [{
    id: 'IMP-TUNING-UNMEASURED',
    title: `参数 ${last.key} 调过但没量化过效果`,
    evidence: `tuning.jsonl date=${last.date} key=${last.key} ${JSON.stringify(last.from)}→${JSON.stringify(last.to)}（依据：${String(last.basis).slice(0, 40)}）——其后 metrics 无 ts > ${last.ts || last.date} 的 eval 行`,
    action: 'kom reflect --eval 跑一次同套题，把分数落进 metrics',
    accept: `metrics 出现 ts > ${last.ts || last.date} 的 cmd=eval 行；下次提案能对比调参前后`,
    rollback: '度量本身无回滚；若复测退化，用 IMP-EVAL-DROP 的路径回滚参数',
  }];
};

const ruleDeploy = (ev) => ev.deploy.map(d => ({
  id: 'IMP-DEPLOY',
  title: `${d.name} 部署未生效：${d.label}`,
  evidence: `共享部署检查：${d.inst} 状态=${d.label}${d.diffs ? `，与仓库 manifest 差异 ${d.diffs} 处` : ''}`,
  action: deployFix(d.inst, d.mode, d.label),
  accept: 'kom doctor 输出无该安装点的未生效告警',
  rollback: '—（部署修复无回滚需求）',
}));

const ruleObsHealth = (ev) => ev.health.issues
  .filter(i => i.count >= ev.healthThreshold).slice(0, 3).map(i => {
    const current = i.kind === '坏行' || i.kind === '不可读';
    return {
      id: 'IMP-OBS-HEALTH',
      title: `观测账 ${i.ledger} 出现${i.kind} ${i.count} 次`,
      evidence: `health ledger=${i.ledger} count=${i.count} windowDays=${ev.health.days} kind=${i.kind}${current ? ' scope=current' : ''}`,
      action: `检查 local/reflect/${i.ledger === 'health' ? 'health.jsonl' : `${i.ledger}.jsonl`} 的权限、目录占位、并发锁与坏行；跳写/写失败修复后可删除 health.jsonl 清空事件，坏行/不可读须修原账本`,
      accept: `kom status 的${current ? '当前账本' : `近 ${ev.health.days} 天`}观测健康中，${i.ledger} ${i.kind} 计数不再增长`,
      rollback: '删除健康账只清空跳写/写失败事件；坏行/不可读随原账本修复消失，不触碰共享记忆',
    };
  });

const RULES = [
  ruleEvalDrop, ruleGlossary, ruleMissRepeat, ruleReplayStill,
  ruleLearned, ruleDup, ruleStale, ruleTuningUnmeasured, ruleDeploy, ruleObsHealth,
];

// 模板拒收：没有证据键的建议不成文（防御性检查，规则函数理应保证）
function emit(list, s) {
  if (!s || !s.id || !s.evidence || !s.action || !s.accept || !s.rollback) return list;
  list.push(s);
  return list;
}

// ---------- 主命令 ----------

export function cmdImprove() {
  const proj = requireProject();
  const windowDays = cfgInt(proj, 'improve.windowDays');
  const staleMin = cfgInt(proj, 'improve.staleMin');
  const staleDays = cfgInt(proj, 'reflect.staleDays');
  const healthThreshold = cfgInt(proj, 'health.failureThreshold');

  const scan = {
    metrics: { files: 0, entries: 0 },
    dup: {}, stale: {}, missing: {}, miss: {},
  };
  const metricsRows = readMetrics(proj, windowDays);
  scan.metrics.entries = metricsRows.length;
  const allDups = findDuplicateGroups(proj, scan.dup);
  // 拒绝值墓碑账（B4b）：被 rej: 否决且未过期的重复组不再作为 IMP-DUP 证据（只读 local，不写盘）
  const dups = filterRejectedDuplicates(proj, allDups);
  const dupSuppressed = allDups.length - dups.length;
  const stale = findStalePending(proj, scan.stale);
  const missInfo = findMissingTerms(proj, scan.missing);
  const missing = (missInfo && missInfo.terms) || [];
  const missLedger = findMissLedger(proj, undefined, scan.miss);
  let crossRows = [];
  try { crossRows = crossDismissCandidates().rows; } catch { /* 无全局层：回流维度跳过 */ }
  const deploy = deployDrift();
  const health = readHealth(proj);

  const evidence = {
    metricsRows,
    evalDrops: evalTrends(metricsRows),
    missing,
    missTop: missLedger.top,
    lastReplay: [...metricsRows].reverse().find(r => r.cmd === 'replay') || null,
    crossRows,
    dups,
    rejectDays: cfgInt(proj, 'reflect.rejectDays'),
    stale,
    staleMin,
    staleDays,
    lastTuning: (() => { const t = readTuning(proj); return t.length ? t[t.length - 1] : null; })(),
    deploy,
    health,
    healthThreshold,
  };

  const suggestions = RULES.reduce((list, rule) => {
    for (const s of rule(evidence) || []) emit(list, s);
    return list;
  }, []);

  const lines = [`# kom improve — 改进提案（${todayStr()}）`, ''];
  lines.push(`证据面：metrics ${windowDays} 天 ${metricsRows.length} 行（eval ${metricsRows.filter(r => r.cmd === 'eval').length}`
    + ` · replay ${metricsRows.filter(r => r.cmd === 'replay').length} · reflect ${metricsRows.filter(r => r.cmd === 'reflect').length}）`
    + ` · 缺词候选 ${missing.length} · 重复结论 ${dups.length} 组${dupSuppressed ? `（拒绝值抑制 ${dupSuppressed} 组）` : ''} · [待确认] ${stale.length} 条（门槛 ${staleMin}）`
    + ` · miss 账本 ${missLedger.total} 条${missLedger.autoPending ? `（自动起账待裁决 ${missLedger.autoPending}）` : ''} · 判噪回流 ${crossRows.length} · 调参账本 ${evidence.lastTuning ? '有' : '无'} · 安装漂移 ${deploy.length} 处`
    + ` · 观测健康 跳写 ${health.totals.skipped} / 写失败 ${health.totals.writeFailures} / 当前坏行 ${health.totals.badLines} / 不可读 ${health.totals.readFailures}（近 ${health.days} 天，门槛 ${healthThreshold}）`);
  if (!suggestions.length) {
    lines.push('');
    lines.push('提案 0 条：所有规则都跑过、门槛未达。下面交代每条规则的证据量与门槛——零提案 ≠ 零扫描：');
    lines.push(`  - IMP-EVAL-DROP：同套题相邻对比需要每个 set ≥2 行 eval——当前 eval 行 ${metricsRows.filter(r => r.cmd === 'eval').length} 条`);
    lines.push(`  - IMP-GLOSSARY：缺词候选 ${missing.length} 个（reflect.tokenMinFiles 门槛未达的不列）`);
    lines.push(`  - IMP-MISS-REPEAT：miss 账本 ${missLedger.total} 条（复发需同词 ≥2 天；自动起账行未裁决也计入热度）`);
    lines.push(`  - IMP-REPLAY-STILL：需要一次 cmd=replay 且 still>0 的 metrics 行——当前 ${metricsRows.filter(r => r.cmd === 'replay' && r.still > 0).length} 条`);
    lines.push(`  - IMP-LEARNED：跨项目判噪回流 ${crossRows.length} 个（需 ≥2 项目判噪）`);
    lines.push(`  - IMP-DUP：重复结论 ${dups.length} 组（≥1 组即提案${dupSuppressed ? `；另有 ${dupSuppressed} 组被拒绝值抑制` : ''}）`);
    lines.push(`  - IMP-STALE：[待确认] ${stale.length} 条，门槛 ${staleMin} 条`);
    // B33：零提案分支与主路径同口径——「其后有 eval 行」指 ts 严格晚于这次调参，
    // 不是「metrics 里存在任意 eval 行」（那会把调参前的旧后测算进来）。
    lines.push('  - IMP-TUNING-UNMEASURED：调参账本' + (evidence.lastTuning
      ? `最新一笔 ${evidence.lastTuning.ts || evidence.lastTuning.date} ${evidence.lastTuning.key}——其后${evidence.lastTuning.ts && metricsRows.some(r => r.cmd === 'eval' && r.ts > evidence.lastTuning.ts) ? '已有' : '无'} eval 行`
      : '为空（没调过参就不欠度量）'));
    lines.push(`  - IMP-DEPLOY：安装漂移 ${deploy.length} 处`);
    lines.push(`  - IMP-OBS-HEALTH：观测健康问题 ${health.issues.length} 项（门槛 ${healthThreshold}；跳写/写失败/坏行分开计数）`);
    console.log(lines.join('\n'));
    appendImproveMetric(proj, RULES.length, 0, {});
    return;
  }
  lines.push(`提案 ${suggestions.length} 条（每条自带证据键；执行前先读证据，别按标题直接动手）：`, '');
  suggestions.forEach((s, i) => {
    lines.push(`## 提案 ${i + 1} · ${s.id}：${s.title}`);
    lines.push(`- 证据：${s.evidence}`);
    lines.push(`- 建议：${s.action}`);
    lines.push(`- 验收：${s.accept}`);
    lines.push(`- 回滚：${s.rollback}`);
    lines.push('');
  });
  lines.push('提案只读不改：逐条评审后由人执行；证据行里的键（term= / set= / file: / date=）都能在对应账本里复核。');
  console.log(lines.join('\n'));
  const byRule = {};
  for (const s of suggestions) byRule[s.id] = (byRule[s.id] || 0) + 1;
  appendImproveMetric(proj, RULES.length, suggestions.length, byRule);
}

function appendImproveMetric(proj, rules, suggestions, byRule) {
  try {
    appendMetric(proj, { cmd: 'improve', rules, suggestions, byRule });
  } catch { /* 指标落盘失败不阻塞提案输出 */ }
}
