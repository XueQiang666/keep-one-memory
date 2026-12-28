// handoff-read.mjs — 会话交接摘要的只读面：落点 / 最新文件 / 新鲜度 / 指针行解析。
// 只读、无写依赖（recall / boot 开场热路径可安全引用）；写侧命令在 handoff.mjs。
// 协议与边界见 docs/plan/2026-11-18-session-handoff-design.md（阶段 1 已落地）。
import fs from 'node:fs';
import path from 'node:path';

import { HOUR_MS, readText } from './base.mjs';
import { cfgInt } from './config.mjs';
import { SECTION_NOTES_RE, fenceStates, sectionBounds } from './markdown.mjs';
import { memoryData } from './injection.mjs';
import { requireProject } from './project.mjs';
import { scanSecrets } from './defense.mjs';

// 机械净度检查：只认明确的凭据字样，不做语义判断；模板的提示语刻意避开这些词
const SENSITIVE_RE = /(?:password|passwd|token|secret|api[_-]?key|credential|private\s*key|密码|密钥|凭据|令牌)/i;

export const HANDOFF_DIR_REL = 'local/handoff';
// 接力棒「备注 / 现场状态」里的指针行：`- 交接：local/handoff/<文件>.md（…）`
export const HANDOFF_POINTER_RE = /^\s*(?:[-*]\s+)?交接[：:]\s*([^\s（(]+)/;
// `<YYYY-MM-DD-HHmm>.md`，同分钟重复调用追加 `-2` 序号
const HANDOFF_NAME_RE = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(?:-(\d+))?\.md$/;

export function handoffDir(proj) {
  return path.join(proj.memDir, 'local', 'handoff');
}

export function handoffTtlHours(proj) {
  return cfgInt(proj, 'handoff.ttlHours');
}

export function handoffMaxKB(proj) {
  return cfgInt(proj, 'handoff.maxKB');
}

// 文件名时间戳（本地时区）优先，解析不了回退 mtime——文件名是契约，复制/编辑不改它
function stampOf(name, mtimeMs) {
  const m = name.match(HANDOFF_NAME_RE);
  if (m) {
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime();
    // 同分钟的 `-N` 序号加到毫秒位（分钟级时间戳，+N 不跨分钟），保证 `-2` 排在原文件之后
    if (Number.isFinite(t)) return t + Number(m[6] || 0);
  }
  return mtimeMs;
}

// 全部未读交接（*.md；读完改名的 .md.used 不算），按时间戳新→旧
function listHandoffs(proj) {
  const dir = handoffDir(proj);
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!/\.md$/.test(name)) continue;
    const abs = path.join(dir, name);
    let st = null;
    try { st = fs.statSync(abs); } catch { continue; }
    if (!st.isFile()) continue;
    out.push({
      name,
      abs,
      rel: `${HANDOFF_DIR_REL}/${name}`,
      ts: stampOf(name, st.mtimeMs),
      bytes: st.size,
      mtimeMs: st.mtimeMs,
    });
  }
  return out.sort((a, b) => (b.ts - a.ts) || (b.name < a.name ? -1 : b.name > a.name ? 1 : 0));
}

function latestHandoff(proj) {
  return listHandoffs(proj)[0] || null;
}

// 最新交接 + 新鲜度（按 handoff.ttlHours）；没有交接返回 null
function handoffState(proj, now = Date.now()) {
  const h = latestHandoff(proj);
  if (!h) return null;
  const ttlHours = handoffTtlHours(proj);
  const ttlMs = ttlHours * HOUR_MS;
  const ageMs = Math.max(0, now - h.ts);
  return { ...h, ttlHours, ttlMs, ageMs, fresh: ageMs <= ttlMs, remainMs: ttlMs - ageMs };
}

// 接力棒「备注 / 现场状态」里的交接指针行（含目标是否存在 / 是否已改名 .used）
function handoffPointers(proj) {
  const md = readText(path.join(proj.memDir, 'open-loops.md'));
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const fenced = fenceStates(lines);
  const sec = sectionBounds(lines, SECTION_NOTES_RE, fenced);
  if (!sec) return [];
  const out = [];
  for (let i = sec.start; i < sec.end; i++) {
    if (fenced[i]) continue;
    const m = lines[i].match(HANDOFF_POINTER_RE);
    if (!m) continue;
    const rel = m[1].replace(/\\/g, '/');
    const parts = rel.split('/');
    // 只认记忆层内相对路径：绝对路径 / .. 越界一律按死链处理（不跟出记忆层）
    const safe = !rel.startsWith('/') && !/^[A-Za-z]:/.test(rel) && !parts.includes('..');
    const abs = safe ? path.join(proj.memDir, ...parts) : null;
    out.push({
      line: lines[i].trim(),
      rel,
      abs,
      exists: !!abs && fs.existsSync(abs),
      used: !!abs && fs.existsSync(`${abs}.used`),
    });
  }
  return out;
}

export function pointerLine(rel, ttlHours) {
  return `- 交接：${rel}（${ttlHours}h 内有效；读完改名 .used 或删除）`;
}

// 开场注入用（可见行）：新鲜交接给一行指针；过期给清理提示。
// 不内联交接正文——只给指针，正文按需打开；--verbose 才多给绝对路径与剩余有效期。
export function handoffNotices(proj, opts = {}) {
  const out = [];
  const h = handoffState(proj);
  if (h && h.fresh) {
    if (opts.verbose) {
      const remain = Math.max(1, Math.ceil(h.remainMs / HOUR_MS));
      out.push(`HANDOFF  ${h.abs}（${h.ttlHours}h 内有效 · 约剩 ${remain}h · 读完改名 .used 或删除）`);
    } else {
      out.push(`HANDOFF  ${h.rel}`);
    }
  } else if (h) {
    out.push(`! 交接已过期：${memoryData(h.rel)}（超过 ${h.ttlHours}h）——读完改名 .used 或删除，并清掉接力棒「备注 / 现场状态」里的指针行`);
  }
  return out;
}

// 指针失效（目标不存在 / 已改名 .used）的单一文案；check 两处分支共用
function pointerFailure(p) {
  if (p.exists) return null;
  return {
    problem: `指针失效：${p.rel}`,
    line: `  ✗ 指针行失效：${p.rel} ${p.used ? '已改名 .used（读过了）' : '目标不存在'} → 删掉接力棒「备注 / 现场状态」里的指针行`,
  };
}

// kom handoff check：只读校验最新交接（体积 / 敏感词 / 有效期 / 指针行与死链）；通过 0，不通过 1。
// 过期 / 已读交接不自动删除（改名 .used 或删除由人 / agent 做）；过期交接也校验指针行。
export function cmdHandoffCheck() {
  const proj = requireProject();
  const h = handoffState(proj);
  const ptrs = handoffPointers(proj);
  const problems = [];
  const lines = [];
  const pushPointerFailures = () => {
    for (const p of ptrs) {
      const f = pointerFailure(p);
      if (!f) continue;
      problems.push(f.problem);
      lines.push(f.line);
    }
  };

  if (!h) {
    console.log('交接检查：没有交接文件（local/handoff/ 为空）');
    pushPointerFailures();
    if (problems.length) {
      for (const l of lines) console.log(l);
      console.log(`未通过：${problems.length} 项——${problems.join('；')}`);
      process.exitCode = 1;
      return;
    }
    console.log('通过：无交接需要检查');
    return;
  }

  const maxKB = handoffMaxKB(proj);
  const maxBytes = maxKB * 1024;
  const md = readText(h.abs) || '';

  if (h.bytes <= maxBytes) {
    lines.push(`  ✓ 体积 ${h.bytes}B ≤ ${maxKB}KB`);
  } else {
    problems.push(`体积 ${h.bytes}B 超上限 ${maxKB}KB`);
    lines.push(`  ✗ 体积 ${h.bytes}B > ${maxKB}KB（过程细节拆进 log / decisions，或把 durable 内容改成指针）`);
  }

  const hits = [];
  md.split(/\r?\n/).forEach((l, i) => {
    const m = l.match(SENSITIVE_RE);
    if (m) hits.push(`L${i + 1} ${m[0]}`);
  });
  if (!hits.length) {
    lines.push('  ✓ 未命中敏感词');
  } else {
    problems.push(`命中敏感词 ${hits.length} 处`);
    lines.push(`  ✗ 命中敏感词 ${hits.length} 处：${hits.slice(0, 3).join('、')}${hits.length > 3 ? ' …' : ''}（删掉或改写为指针）`);
  }

  // 精确密钥模式（与写侧同源：defense.mjs 单点规则）：只给行号与模式名，不打印密钥原文
  const secretHits = scanSecrets(md).hits;
  if (!secretHits.length) {
    lines.push('  ✓ 未命中疑似密钥格式');
  } else {
    problems.push(`命中疑似密钥格式 ${secretHits.length} 处`);
    const shown = secretHits.slice(0, 3).map(h => `L${h.line} ${h.rule}`).join('、');
    lines.push(`  ✗ 命中疑似密钥格式 ${secretHits.length} 处：${shown}${secretHits.length > 3 ? ' …' : ''}（删掉或改写为指针，不打印原文）`);
  }

  if (h.fresh) {
    lines.push(`  ✓ 未过期（约剩 ${Math.max(1, Math.ceil(h.remainMs / HOUR_MS))}h / ${h.ttlHours}h）`);
  } else {
    problems.push(`已过期（超过 ${h.ttlHours}h）`);
    lines.push(`  ✗ 已过期（超过 ${h.ttlHours}h）——读完改名 .used 或删除，并清掉接力棒「备注 / 现场状态」里的指针行`);
  }

  if (ptrs.some(p => p.rel === h.rel)) {
    lines.push('  ✓ 接力棒指针行存在');
  } else {
    problems.push('接力棒缺指针行');
    lines.push('  ✗ 接力棒「备注 / 现场状态」缺指向本文件的指针行（补一行 `- 交接：' + h.rel + '（…）`，或重跑 kom handoff new）');
  }

  pushPointerFailures();

  console.log(`交接检查：${h.rel}（${h.bytes}B）`);
  for (const l of lines) console.log(l);
  if (problems.length) {
    console.log(`未通过：${problems.length} 项——${problems.join('；')}`);
    process.exitCode = 1;
  } else {
    console.log('通过');
  }
}
