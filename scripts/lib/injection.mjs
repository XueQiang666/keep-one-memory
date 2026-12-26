import { loadBudgetBytes } from './limits.mjs';

export const PART_NAMES = {
  required: '必读文件',
  summary: '摘要',
  reminders: '提醒',
  scene: '现场',
  data: '数据',
};

export function memoryData(value) {
  const json = JSON.stringify(String(value ?? ''))
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `<kom-memory-data>{"text":${json}}</kom-memory-data>`;
}

// 预算超限时也不删的提醒行。缺一行就破一个契约：`# kom 命令：` 是唯一照抄即可运行的命令声明
// （其余提示行只写 `kom` 简写）；折叠计数行没了，被折叠的行就成了静默消失；两条偏好提示行
// 指针块要求「必须原样转给用户」，删了代理无从转述。
const PROTECTED_REMINDER_RE = /^(?:# kom (?:boot|recall|命令：)|# 观测\/教学类 \d+ 行已折叠|# (?:global_home|project_root|memory_dir|project):|# (?:hook 模式|只读模式|日志注入上限|按需：kom search|收尾要写：|以上为摘要|注入预算：)|! (?:待审全局偏好|近 \d+ 天对话确认代批))/;
const SCENE_RE = /^(?:SCENE\s|MEMVER\s|SIBLING\s|# (?:现场|分支并发|以上是那边记忆轨|跨工作区在场|另一个工作区|跨机器声明|现场干净))/;

const SUMMARY_ROW_RE = /^(?:SUMMARY|LESSON|DECISION|PITFALL)\s/;
const SUMMARY_HEAD_RE = /^# (?:近 7 天日志摘要|LESSON |决策共 |PITFALL )/;
// PITFALL 行进摘要组（可随摘要压缩省略）；LIKE 一行提示属提醒层（超预算时可省，不计入数据）。
// 其余 `<kom-memory-data>` 行（DECISION 等）保持既有数据分组口径。
const PITFALL_ROW_RE = /^PITFALL\s/;
const LIKE_HINT_RE = /^# <kom-memory-data>\{"text":"LIKE /;

function linePart(line, digest) {
  const t = line.trim();
  if (PITFALL_ROW_RE.test(line)) return 'summary';
  if (LIKE_HINT_RE.test(line)) return 'reminders';
  if (line.includes('<kom-memory-data>')) return 'data';
  if (digest) {
    if (t.startsWith('焦点：')) return 'required';
    if (t.startsWith('下一步（') || line.startsWith('    ')) return 'summary';
    if (t.startsWith('其余：')) return 'scene';
  }
  if (/^(?:GLOBAL|PROJECT|LOG|RELATED|NAV|HANDOFF)\s/.test(line)) return 'required';
  if (SUMMARY_ROW_RE.test(line) || SUMMARY_HEAD_RE.test(line)) return 'summary';
  if (SCENE_RE.test(line)) return 'scene';
  if (line.startsWith('#') || line.startsWith('!')) return 'reminders';
  return 'required';
}

function measureLines(lines) {
  const parts = { required: 0, summary: 0, reminders: 0, scene: 0, data: 0 };
  let digest = false;
  for (const line of lines) {
    if (/^PROJECT .*（摘要注入：/.test(line)) digest = true;
    const part = linePart(line, digest);
    parts[part] += Buffer.byteLength(line, 'utf8') + 1;
    if (digest && line === '# 以上为摘要：细节与旧账读全文（同路径），通常开场不必读') digest = false;
  }
  return parts;
}

function metricLine(parts, total, budget) {
  const top = Object.entries(parts).reduce((a, b) => (b[1] > a[1] ? b : a));
  return `INJECT  实际载荷 ${total}B / 预算 ${budget}B · 必读文件 ${parts.required}B · 摘要 ${parts.summary}B · 提醒 ${parts.reminders}B · 现场 ${parts.scene}B · 数据 ${parts.data}B · 最大 ${PART_NAMES[top[0]]} ${top[1]}B`;
}

function omissionLine(omitted) {
  if (!omitted.summary && !omitted.reminders) return null;
  return `# 注入预算：已省略摘要 ${omitted.summary} 行 / 提醒 ${omitted.reminders} 行；全文用 kom search <关键词> 取回`;
}

// 收敛轮数（默认 8）：仅 KOM_SELFTEST=1 时可由 KOM_SELFTEST_INJECTION_ROUNDS 压低，
// 供自测构造「轮数用尽仍未收敛」场景；生产环境恒为 8。
function fitRounds() {
  if (process.env.KOM_SELFTEST !== '1') return 8;
  const n = Number(process.env.KOM_SELFTEST_INJECTION_ROUNDS);
  return Number.isInteger(n) && n > 0 ? n : 8;
}

function finalize(lines, omitted, budget, warning) {
  const body = lines.filter(l => !l.startsWith('# 注入预算：'));
  const omit = omissionLine(omitted);
  if (omit) body.push(omit);
  if (warning) body.push('# 注入预算：无法压到预算内；剩余项：必读文件 / 现场 / 数据（焦点、当前日志与围栏不截断）');
  const parts = measureLines(body);
  const baseBytes = Object.values(parts).reduce((n, b) => n + b, 0);
  let line = metricLine(parts, baseBytes, budget);
  const rounds = fitRounds();
  for (let i = 0; i < rounds; i++) {
    const lineBytes = Buffer.byteLength(line, 'utf8') + 1;
    const nextParts = { ...parts, reminders: parts.reminders + lineBytes };
    const next = metricLine(nextParts, baseBytes + lineBytes, budget);
    if (next === line) break;
    line = next;
  }
  // 以最终 line 重算 report：轮数用尽仍未收敛时 bytes / parts / over 与 text 一致（不再差一拍）
  const lineBytes = Buffer.byteLength(line, 'utf8') + 1;
  const total = baseBytes + lineBytes;
  const finalParts = { ...parts, reminders: parts.reminders + lineBytes };
  const report = {
    bytes: total,
    budgetBytes: budget,
    parts: finalParts,
    top: Object.entries(finalParts).reduce((a, b) => (b[1] > a[1] ? b : a)),
    omitted: { ...omitted },
    over: total > budget,
  };
  return { text: `${body.join('\n')}\n${line}\n`, report };
}

function compressSummaries(lines, omitted) {
  const out = [];
  let count = 0;
  let digest = false;
  for (const line of lines) {
    if (/^PROJECT .*（摘要注入：/.test(line)) digest = true;
    const drop = digest
      ? (line.startsWith('  下一步（') || line.startsWith('    '))
      : SUMMARY_ROW_RE.test(line);
    if (drop) count++;
    else out.push(line);
    if (digest && line === '# 以上为摘要：细节与旧账读全文（同路径），通常开场不必读') digest = false;
  }
  if (count) {
    const head = out.findIndex(l => /^# 近 7 天日志摘要/.test(l));
    if (head !== -1 && !out.slice(head + 1).some(l => /^(?:SUMMARY|LESSON)\s/.test(l))) out.splice(head, 1);
    // 摘要行全被省略时，可见的 LESSON 分母行 / 决策计数行也一并收走，避免留一行悬空的计数
    for (const [rowRe, headRe] of [[/^LESSON\s/, /^# LESSON /], [/^DECISION\s/, /^# 决策共 /], [/^PITFALL\s/, /^# PITFALL /]]) {
      if (!out.some(l => rowRe.test(l))) {
        for (let i = out.length - 1; i >= 0; i--) if (headRe.test(out[i])) out.splice(i, 1);
      }
    }
  }
  return { lines: out, count };
}

export function fitInjectionBudget(raw, proj) {
  const budget = loadBudgetBytes(proj);
  let lines = String(raw || '').replace(/\n$/, '').split('\n');
  const omitted = { summary: 0, reminders: 0 };
  let result = finalize(lines, omitted, budget, false);
  if (result.report.bytes <= budget) return result;

  const compressed = compressSummaries(lines, omitted);
  lines = compressed.lines;
  omitted.summary += compressed.count;
  result = finalize(lines, omitted, budget, false);
  if (result.report.bytes <= budget) return result;

  for (let i = lines.length - 1; i >= 0 && result.report.bytes > budget; i--) {
    const line = lines[i];
    if (linePart(line, false) !== 'reminders' || PROTECTED_REMINDER_RE.test(line) || line.startsWith('# 注入预算：')) continue;
    lines.splice(i, 1);
    omitted.reminders++;
    result = finalize(lines, omitted, budget, false);
  }
  if (result.report.bytes > budget) result = finalize(lines, omitted, budget, true);
  return result;
}
