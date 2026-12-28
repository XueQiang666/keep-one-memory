// reflect-read-extra.mjs — reflect 的检测器只读面（CR-6）
// 为什么不并进 reflect-read.mjs：缺词检测要读判噪表与跨项目学习表（learned.mjs），
// 而 learned 自身依赖 lock——并进去会让 recall 的开场面重新传递依赖写锁层。
// 本文件承接「只读但依赖面更宽」的检测器（重复 / 老化 / 缺词），供 improve 与 reflect 共用；
// 依赖面在 groups-e 组 117 的只读层表里逐条登记。
// 不写文件、不取锁：写侧应用（--apply / 判噪落盘）仍在 reflect.mjs。
// 零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { cmpStr, daysBetween, isPlaceholderLine, oneline, readForRewrite, readText, todayStr } from './base.mjs';
import { isRejectedActive, projectDismissPath, readDismissedAt, rejectedCandidateKey } from './candidates.mjs';
import { cfgInt, cfgList } from './config.mjs';
import { learnedSet, otherProjectDismissals } from './learned.mjs';
import { normalize } from './normalize.mjs';
import { SECTION_EXPERIENCE_RE, fenceStates, glossaryCollectedTerms, itemBlocks, logSectionOf, searchUnits, sectionBounds, stripDeprecatedTags, supersedesTargets, unitFingerprint } from './markdown.mjs';
import { normalizeTitle, readPitfallLibrary } from './pitfalls-read.mjs';
import { REFLECT_SCAN_FILES } from './reflect-read.mjs';
import { projectStackInfo } from './registry-read.mjs';
import { buildNoiseRules, classifyNoise } from './term-noise.mjs';

// ---------- 反思候选检测（确定性子集）----------

// 条目归一化键：剥列表标记 / 勾选框 / 日期前缀，压空白转小写。
// [已废弃] / [待确认] 标记不剥——废弃态与在效态不是重复，是替代关系。
export function reflectEntryKey(text) {
  let t = String(text).trim();
  t = t.replace(/^(?:[-+*]|\d+[.)])\s*/, '');
  t = t.replace(/^\[(?: |x|X|~)\]\s*/, '');
  t = t.replace(/^\d{4}-\d{2}-\d{2}\s*·?\s*/, '');
  return oneline(t).toLowerCase().replace(/[。\s]+$/, '');
}

function entryDate(text) {
  const m = String(text).match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

// 单文件条目盘点：fence 内、占位行、过短键（<6 码点）不算条目。
// R7-05：解析核心收成 scanFileItemsParsed（吃已解析的 md/lines/fence），快照与直读两路共用。
function scanFileItemsParsed(f, md, lines, fence, { adr = false } = {}) {
  const byKey = new Map();
  if (adr && f === 'decisions.md') {
    for (const unit of searchUnits(md, { adr: true })) {
      if (unit.type !== 'adr') continue;
      const key = reflectEntryKey(unit.text);
      if (key.length < 6) continue;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push({ file: f, idx: [unit.start - 1], line: unit.start, raw: unit.text,
        date: entryDate(unit.text), type: 'adr' });
    }
    return byKey;
  }
  for (const b of itemBlocks(lines, 0, lines.length)) {
    if (fence[b.idx[0]]) continue;
    if (isPlaceholderLine(b.text)) continue;
    const key = reflectEntryKey(b.text);
    if (key.length < 6) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ file: f, idx: b.idx, line: b.idx[0] + 1, raw: b.text, date: entryDate(b.text) });
  }
  return byKey;
}

function scanFileItems(memDir, f, { adr = false } = {}) {
  const md = readForRewrite(path.join(memDir, f));
  const lines = md.split(/\r?\n/);
  const fence = fenceStates(lines);
  return scanFileItemsParsed(f, md, lines, fence, { adr });
}

// ---------- R7-05：单次 reflect 的共享解析快照 ----------
// 此前同一份扫描文件被 dup / stale / supersede / lifecycle 各读一遍：4 文件 × 5 检测器
// ≈ 20 次 read + 20 次 split + 10 次 fence/块解析。快照由调用方（runProjectReflect）构建
// 一次，检测器可选传入；不传时走原直读路径（improve / 全局层 / ui 的既有调用零改动）。
// 快照契约（鸭子类型，lifecycle 不 import 本模块）：text(f) / fence(f) / items(f, adr) /
// units(f) / unreadable(f) / failed()。读取失败（权限、占用等）必须与「文件不存在」分开：
// 前者记 error 并让调用方的 scan.unreadable 可计数，后者 readForRewrite 返回 null 正常跳过。
// 旧实现把异常一并吞成 md=null，快照类检测器读到「不存在」就 continue，报告于是输出误导性的
// 「零候选」——文件根本没读到（CR-009）。
export function buildReflectSnapshot(memDir, files = REFLECT_SCAN_FILES) {
  const cache = new Map();
  const fileOf = (f) => {
    let s = cache.get(f);
    if (s === undefined) {
      let md = null;
      let error = null;
      try { md = readForRewrite(path.join(memDir, f)); } catch (e) { md = null; error = e; }
      s = {
        md,
        error,
        lines: md === null ? null : md.split(/\r?\n/), fence: null, items: null, itemsAdr: null, units: null,
      };
      cache.set(f, s);
    }
    return s;
  };
  const snap = {
    text(f) { return fileOf(f).md; },
    // 只有读取失败才算 unreadable；文件不存在（ENOENT）由 readForRewrite 返回 null，不计数。
    unreadable(f) { return !!fileOf(f).error; },
    failed() {
      return [...cache.entries()]
        .filter(([, s]) => !!s.error)
        .map(([file, s]) => ({ file, message: String(s.error && s.error.message || s.error) }));
    },
    fence(f) {
      const s = fileOf(f);
      if (s.md === null) return null;
      if (!s.fence) s.fence = fenceStates(s.lines);
      return s.fence;
    },
    items(f, adr = false) {
      const s = fileOf(f);
      if (s.md === null) return null;
      const key = adr ? 'itemsAdr' : 'items';
      if (!s[key]) s[key] = scanFileItemsParsed(f, s.md, s.lines, snap.fence(f), { adr });
      return s[key];
    },
    units(f) {
      const s = fileOf(f);
      if (s.md === null) return null;
      if (!s.units) s.units = searchUnits(s.md, { adr: f === 'decisions.md' });
      return s.units;
    },
  };
  return snap;
}

// ---------- 扫描量（M0-b）----------
// 每个检测器都要能回答「扫了多少」，否则零候选与检测器失灵在输出上完全一样。
// 统一形状 { files, entries }；由调用方建桶、检测器累加，报告无条件打印。
export function newScanBucket() {
  return { files: 0, entries: 0 };
}

// 重复结论：同文件内归一化后全文一致的条目组（≥2 条）
export function findDuplicateGroups(proj, scan = null, snapshot = null) {
  return findDuplicateGroupsIn(proj.memDir, REFLECT_SCAN_FILES, scan, snapshot);
}

// 文件列表可变版本：项目层用 REFLECT_SCAN_FILES，全局层用 GLOBAL_CONTENT_FILES
export function findDuplicateGroupsIn(memDir, files, scan = null, snapshot = null) {
  const groups = [];
  for (const f of files) {
    let byKey;
    // 读失败不静默消失（Q1-02 / F-16）：计入 scan.unreadable，「0 候选」与「文件读不到」可分；
    // 快照路径的读失败已在构建时按 readText 口径归 null（见 buildReflectSnapshot），此处走 continue
    if (snapshot) {
      byKey = snapshot.items(f, true);
      if (byKey === null) {
        if (scan && snapshot.unreadable(f)) scan.unreadable = (scan.unreadable || 0) + 1;
        continue;
      }
    } else {
      if (!readText(path.join(memDir, f))) continue;
      try { byKey = scanFileItems(memDir, f, { adr: true }); } catch { if (scan) scan.unreadable = (scan.unreadable || 0) + 1; continue; }
    }
    if (scan) {
      scan.files++;
      for (const items of byKey.values()) scan.entries += items.length;
    }
    for (const [key, items] of byKey) {
      if (items.length >= 2) groups.push({ file: f, key, items });
    }
  }
  return groups;
}

// [待确认] 老化：带日期且超过阈值天数的条目（需人工裁定，永不自动改写）
export function findStalePending(proj, scan = null, snapshot = null) {
  return findStalePendingIn(proj.memDir, REFLECT_SCAN_FILES, scan, cfgInt(proj, 'reflect.staleDays'), snapshot);
}

export function findStalePendingIn(memDir, files, scan = null, days = null, snapshot = null) {
  const staleDays = days ?? cfgInt(null, 'reflect.staleDays');
  const out = [];
  for (const f of files) {
    let byKey;
    // 读失败不静默消失（Q1-02 / F-16）：计入 scan.unreadable；快照路径要区分
    // 「文件不存在」与「读取失败」，后者由 snapshot.unreadable(f) 判定（CR-009）。
    if (snapshot) {
      byKey = snapshot.items(f);
      if (byKey === null) {
        if (scan && snapshot.unreadable(f)) scan.unreadable = (scan.unreadable || 0) + 1;
        continue;
      }
    } else {
      if (!readText(path.join(memDir, f))) continue;
      try { byKey = scanFileItems(memDir, f); } catch { if (scan) scan.unreadable = (scan.unreadable || 0) + 1; continue; }
    }
    if (scan) {
      scan.files++;
      for (const items of byKey.values()) scan.entries += items.length;
    }
    for (const items of byKey.values()) {
      for (const it of items) {
        if (!it.raw.includes('[待确认')) continue;
        if (!it.date) continue;
        const days = daysBetween(it.date, todayStr());
        if (days > staleDays) {
          out.push({ file: f, line: it.line, date: it.date, days, text: oneline(it.raw).slice(0, 80) });
        }
      }
    }
  }
  return out.sort((a, b) => cmpStr(a.file, b.file) || a.line - b.line);
}

// ---------- 判噪表读侧（--dismiss / --undismiss 的消费端）----------
// 判噪表读写单点在 candidates.mjs；这里只保留读与路径别名，写侧别名留在 reflect.mjs。
export function dismissedPath(proj) {
  return projectDismissPath(proj);
}

export function readDismissed(proj) {
  return readDismissedAt(projectDismissPath(proj));
}

// ---------- 拒绝值候选键与过滤（B4b）----------
// 重复合并组的稳定内容键：组的归一化内容键（同组成员归一化后必然同文，天然不含行号 / 文件名行号，
// 组对象顺序变化不影响结果）。成员被实质编辑 / 删减后 key 变化 → 新键重新评估（预期特性）。
export function duplicateRejectKey(group) {
  return rejectedCandidateKey('merge', String((group && group.key) || ''));
}

// 过滤被 rej: 拒绝值抑制的重复组：只读 local 账本，不写文件（读路径不清理过期项）。
// ttlDays 缺省经 cfgInt(proj, 'reflect.rejectDays') 读取（调用方不写同义字面量）；
// proj 无 memDir 时按无项目表处理（不过滤）。
export function filterRejectedDuplicates(proj, dups, today = todayStr(), ttlDays = null) {
  const list = Array.isArray(dups) ? dups : [];
  if (!proj || !proj.memDir || !list.length) return list;
  const ttl = ttlDays == null ? cfgInt(proj, 'reflect.rejectDays') : ttlDays;
  const terms = readDismissedAt(projectDismissPath(proj));
  return list.filter(g => !isRejectedActive(terms, duplicateRejectKey(g), { today, ttlDays: ttl }));
}

// 缺词候选：ASCII 标识符（≥3 个日报文件）与「」引用术语（≥2 个日报文件），
// 且尚未出现在 glossary.md 中。纯候选清单，供 agent 评估补词，不自动落表。
//
// M4 判噪回流在这里落两点（都只读全局摘要，不读别的项目 local/）：
//   ① 已学停用词直接不提名（跨项目确认过的噪声，本项目不必再踩一次）；
//   ② 未达学习门槛但已被别的项目判噪的，候选行标注「已在 X 判噪」——不隐藏，只是不再裸提。
// 返回 { terms, learnedSkipped }：skipped 是本次扫描里被学习表拦下的候选数（截断前），供报告与指标记账。
//
// RC-02：噪声过滤在 **cap 之前**执行，且规则从环境事实派生（term-noise.mjs）。
// 过滤与截断都不静默——返给调用方的 filtered / truncated 必须进报告：
// 只把 15 条噪声换成「0 个候选」而不说为什么，等于把「没找到真术语」和「被规则挡掉了」混成一件事。
export function findMissingTerms(proj, scan = null) {
  const logDir = path.join(proj.memDir, 'log');
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return emptyMissing(); }
  if (scan) scan.files = files.length;
  const dismissed = new Set(Object.keys(readDismissed(proj)).map(k => k.toLowerCase()));
  const stopwords = new Set(cfgList(proj, 'reflect.stopwords').map(x => String(x).toLowerCase()));
  const tokenMin = cfgInt(proj, 'reflect.tokenMinFiles');
  const quotedMin = cfgInt(proj, 'reflect.quotedMinFiles');
  const cap = cfgInt(proj, 'reflect.missingCap');
  const learned = learnedSet();
  const elsewhere = otherProjectDismissals(proj);
  // 噪声规则一次建好（内部会跑 git 探测与两处目录扫描），逐词查表，不重复探测
  const rules = buildNoiseRules(proj);
  const form = new Map(); // lower -> { bare, dot }：判断「只以 .xxx 形态出现」
  const filtered = { total: 0, byRule: { cmd: 0, ext: 0, ref: 0, proj: 0, memfile: 0 }, rows: [] };
  // A1：键一律小写——同一标识符在不同日志里大小写混写时不拆桶（否则文件数被拆开、漏提名或同词两形各列一条）；
  // 展示形另存首次出现的原始写法（文件按日期升序、行序稳定，展示形确定）。
  const asciiFiles = new Map(); // lower -> Set(日报文件)
  const asciiForm = new Map(); // lower -> 展示形（首次出现的原始大小写）
  const quotedFiles = new Map();
  for (const f of files) {
    const md = readText(path.join(logDir, f));
    // 目录里列出的文件读不到（权限/占用）不是「不存在」：计入 unreadable（CR-009 直读类路径）。
    // 同时留下文件名：日志会被缺词与漏检两条路径各读一次，汇总时必须去重，不能算成两份。
    // readText 返回 null 才表示读失败；空文件是合法的零条日志，不算不可读。
    if (md === null) {
      if (scan) {
        scan.unreadable = (scan.unreadable || 0) + 1;
        (scan.unreadableFiles ||= []).push(f);
      }
      continue;
    }
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    const ascii = new Set();
    const quoted = new Set();
    lines.forEach((line, i) => {
      if (fence[i]) return;
      for (const m of line.matchAll(/[A-Za-z][A-Za-z0-9_-]{2,}/g)) {
        const lower = m[0].toLowerCase();
        if (stopwords.has(lower)) continue;
        ascii.add(lower);
        if (!asciiForm.has(lower)) asciiForm.set(lower, m[0]);
        // 形态记账：前邻字符是 `.` 记为扩展名形态，否则记为裸词形态
        const fs0 = form.get(lower) || { bare: 0, dot: 0 };
        if (m.index > 0 && line[m.index - 1] === '.') fs0.dot++; else fs0.bare++;
        form.set(lower, fs0);
      }
      for (const m of line.matchAll(/[「『]([^」』\n]{2,12})[」』]/g)) {
        const t = m[1].trim();
        if (t && !isPlaceholderLine(t)) quoted.add(t);
      }
    });
    for (const t of ascii) {
      if (!asciiFiles.has(t)) asciiFiles.set(t, new Set());
      asciiFiles.get(t).add(f);
    }
    for (const t of quoted) {
      if (!quotedFiles.has(t)) quotedFiles.set(t, new Set());
      quotedFiles.get(t).add(f);
    }
  }
  // F-25：已收录 = 术语名 + 别名；定义正文里偶然出现的词不算收录（否则短词会被永久抑制）。
  const collected = glossaryCollectedTerms(proj);
  if (scan) scan.entries = asciiFiles.size + quotedFiles.size;
  const out = [];
  let learnedSkipped = 0;
  const push = (t, set, kind, shown = t) => {
    const lower = t.toLowerCase();
    if (collected.has(lower) || dismissed.has(lower)) return;
    if (learned.has(lower)) { learnedSkipped++; return; }
    const f = form.get(lower) || {};
    const rule = classifyNoise(shown, rules, { dotOnly: f.dot > 0 && !f.bare });
    if (rule) {
      filtered.total++;
      filtered.byRule[rule] = (filtered.byRule[rule] || 0) + 1;
      filtered.rows.push({ term: shown, rule, files: set.size });
      return;
    }
    out.push({ term: shown, files: set.size, kind, elsewhere: elsewhere.get(lower) || [] });
  };
  for (const [t, set] of asciiFiles) {
    if (set.size >= tokenMin) push(t, set, '标识符', asciiForm.get(t) || t);
  }
  for (const [t, set] of quotedFiles) {
    if (set.size >= quotedMin) push(t, set, '引用术语');
  }
  const sorted = out.sort((a, b) => b.files - a.files || cmpStr(a.term, b.term));
  // 截断必须点名：过滤后仍超 cap 时，被丢掉的候选数与排序依据要能被读报告的人复原
  const truncated = sorted.length > cap
    ? { dropped: sorted.length - cap, cap, total: sorted.length }
    : null;
  return { terms: sorted.slice(0, cap), learnedSkipped, filtered, truncated };
}

function emptyMissing() {
  return {
    terms: [], learnedSkipped: 0, truncated: null,
    filtered: { total: 0, byRule: { cmd: 0, ext: 0, ref: 0, proj: 0, memfile: 0 }, rows: [] },
  };
}

// ---------- 待沉淀经验候选（HM-03）----------
// 同一标识符在 ≥ expMinDays 个不同日期的「结论 / 踩坑」里重复出现，且 conventions 的
// 「经验 / 反模式」分区尚未收录 → 列候选。只报告不写入：经验条目需要「适用/做法/边界/置信度」
// 四段语义，机械写只会造噪音（与 assertions 第三态同一纪律：不知道内容就不落盘）。
// 标识符只认反引号里的文件名/字段/模块与裸错误码：普通英文词不进城（否则全是「test」「build」）。
const EXP_TOKEN_RE = /^[A-Za-z][A-Za-z0-9_.-]{2,}$/;
const expTokenWorthy = (v) => EXP_TOKEN_RE.test(v) && (/[._-]/.test(v) || /[A-Z]/.test(v.slice(1)) || /^E[A-Z]+$/.test(v));

// 句式通道（RC-07）：识别「中文叙述型教训」，与标识符通道并列、不替代。
// 信号词与 references/capture-rules.md 的「信号清单」逐条对应，不另造判据（两处口径分叉比不识别更糟）：
//   原来是因为 / 根因 / 排查后定位 ← 「踩坑结论」行原文；
//   不要 ← 「纠正/否定」（"不要用 X，要用 Y"）与「项目内约定」（"别动 XX"）；
//   必须 / 应当 ← 「项目内约定」「明确指令」的祈使写法；
//   坑 / 教训 ← 「踩坑结论」的口语指代（与「原来是因为」同一条信号）。
// 前三个是复盘专用词，后四个会被汇报句式借用——流水行判读（见下）就是为后者补的。
// 为什么需要它：72 条结论里只有 6 行含反引号、5 行能提出 worthy token，93% 的语料在第一步就被丢掉；
// 而按 capture-rules 写的中文结论（「原来是因为…」「排查后定位的根因是…」）恰恰是最该沉淀的。
export const EXP_PHRASE_RE = /原来是因为|根因|排查后定位|必须|不要|坑|教训|应当/;
// 行长下限：太短的「必须做」不是教训，只是待办。12 个字符是「一句话说得完一件事」的下限。
const EXP_PHRASE_MIN_LEN = 12;

// 曾试过「流水行判读」——标题段（剥时间戳后、首个 `：` 前）以完成态动作（完成 / 收尾 / 已推送）
// 作谓词的判为过程记录、排到末尾。**在本仓语料上精度为 0，已撤**：被判流水的 3 条恰好是最厚的三条——
// `2026-12-03:22`（尾部「教训：①…④」四条教训）、`2026-11-26:21`（三个深模块建议 + 明确反对的做法）、
// `2026-11-24:20`（四类根因 + 修复顺序）。误判来源是判读时只看前 160 字，恰好切在「完成…：」之后——
// 教训不在标题段而在后半段。这暴露的是**展示口径**的问题，不是候选质量的问题：
// 预览若只给前缀，读的人（和写这个判据的人）都会按「像不像汇报」下结论。修法见 reflect-project.mjs
// 的 phraseExcerpt（预览改为「含信号的子句」），不再对候选本身加形态门槛。

// 两条通道的空形状必须同构：调用方（报告渲染 / 指标）无条件读 exp.phrases，
// 只在正常路径给 phrases、异常路径给裸 { total, items } 会让「日志目录不存在」变成渲染期崩溃。
function emptyExperience() {
  return {
    total: 0, items: [],
    phrases: { total: 0, items: [], truncated: null },
  };
}

export function findExperienceCandidates(proj, scan = null) {
  const logDir = path.join(proj.memDir, 'log');
  const days = cfgInt(proj, 'reflect.expCandidateDays');
  const minDays = cfgInt(proj, 'reflect.expMinDays');
  const cap = 10;
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return emptyExperience(); }
  const today = todayStr();
  const recent = files.filter(f => daysBetween(f.slice(0, 10), today) <= days);
  if (scan) scan.files = recent.length;

  // 已收录判定与提取同尺：经验分区正文做归一化后包含该 token 即算收录。
  // 同名分区可能不止一个（模板样例 + 后来追加），逐段收集，只认第一个会漏判。
  const conv = readText(path.join(proj.memDir, 'conventions.md'));
  const expText = (() => {
    if (!conv) return '';
    const lines = conv.split(/\r?\n/);
    const parts = [];
    for (let i = 0; i < lines.length; i++) {
      if (!SECTION_EXPERIENCE_RE.test(lines[i])) continue;
      const sec = sectionBounds(lines.slice(i), SECTION_EXPERIENCE_RE);
      if (!sec) continue;
      parts.push(lines.slice(i + sec.start, i + sec.end).join('\n'));
      i += Math.max(sec.end - 1, 0);
    }
    return parts.join('\n');
  })();
  // 收录判定按「词元」而非子串：`includes` 会让 `prefs` 命中 `prefs.mjs` 的收录，
  // 把同名短标识符永久判成「已收录」。经验正文里 token 两侧多是中文（无空格），
  // 所以用「非 token 字符」切分（中文即分隔符），而不是按空白切。
  const collected = new Set(
    normalize(expText).split(/[^a-z0-9_.-]+/).filter(Boolean),
  );
  // 句式通道的「已收录」按 **unit 级归一化文本** 比对（RC-04 后经验一条 = 一个整节 unit）：
  // 按行比对会让一条已收录经验的四段各自成为新候选——正是「按行切分」这个老毛病换个位置复发。
  const expUnits = conv
    ? searchUnits(conv, { exp: true }).filter(u => u.type === 'exp').map(u => normalize(u.text))
    : [];

  const map = new Map(); // token(lower) -> { token, dates:Set, evidence:[{day,text}] }
  const phraseMap = new Map(); // 归一化整行 -> { text, count, days:Set, evidence }
  let scanned = 0;
  let phraseScanned = 0;
  for (const f of recent) {
    const md = readText(path.join(logDir, f));
    if (md === null) continue;
    const day = f.slice(0, 10);
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    let sec = '';
    lines.forEach((line, i) => {
      if (fence[i]) return;
      if (/^##\s/.test(line)) { sec = logSectionOf(line) === 'lesson' ? 'lesson' : ''; return; }
      if (sec !== 'lesson') return;
      const m = line.match(/^-\s+(.*\S)/);
      if (!m) return;
      const text = m[1];
      // 句式候选：整行原文为单位（不以 token 为单位），同一行归一化后去重
      const nline = normalize(text);
      if (nline.length >= EXP_PHRASE_MIN_LEN && EXP_PHRASE_RE.test(text)) {
        const covered = expUnits.some(u => u.includes(nline));
        if (!covered) {
          const ev = { day, file: f, line: i + 1, text };
          const prev = phraseMap.get(nline);
          if (prev) {
            prev.count++;
            prev.days.add(day);
            if (prev.evidence.length < 2 && !prev.evidence.some(x => x.text === text)) prev.evidence.push(ev);
          } else {
            phraseMap.set(nline, { text, count: 1, days: new Set([day]), evidence: [ev] });
          }
        }
        phraseScanned++;
      }
      const tokens = new Set();
      for (const t of text.matchAll(/`([^`\n]{2,60})`/g)) {
        const v = t[1].trim();
        if (expTokenWorthy(v)) tokens.add(v);
      }
      for (const t of text.matchAll(/\bE[A-Z]{2,}\b/g)) tokens.add(t[0]);
      if (!tokens.size) return;
      scanned++;
      for (const t of tokens) {
        // 已收录只跳过这一个 token，不能 return：同一行里常并列多个标识符，
        // 提前退出会把「已收录一个」放大成「整行的新信号全丢」。
        if (collected.has(normalize(t))) continue;
        const key = t.toLowerCase();
        if (!map.has(key)) map.set(key, { token: t, dates: new Set(), evidence: [] });
        const e = map.get(key);
        e.dates.add(day);
        if (e.evidence.length < 2 && !e.evidence.some(x => x.text === text)) e.evidence.push({ day, file: f, line: i + 1, text });
      }
    });
  }
  if (scan) {
    scan.entries = scanned;
    // 句式候选的扫描量与命中量分开记：混进 entries 会让「worthy token 行数 = 5」这条基线漂移
    scan.phraseEntries = phraseScanned;
  }
  const items = [...map.values()]
    .filter(x => x.dates.size >= minDays)
    .sort((a, b) => b.dates.size - a.dates.size || cmpStr(a.token, b.token))
    .slice(0, cap)
    .map(x => ({ token: x.token, days: [...x.dates].sort(), evidence: x.evidence }));
  // 句式通道不要求跨日：一次踩坑 → 一条教训在中文项目里是常态（本仓 72 条结论跨日重复 0 次），
  // 拿「同一坑踩两次」当必要条件等于把通道关死。`expMinDays` 在这里改为**排序信号**而非门槛：
  // 出现次数多的排前面（≥2 次说明是真模式），单日的照样列出但标 `单日`，由人判读。
  const phrasesAll = [...phraseMap.values()]
    .sort((a, b) => b.count - a.count || b.days.size - a.days.size || cmpStr(a.text, b.text));
  // cap 复用 missingCap 的同源配置（不新增键）；截断必须点名，与缺词通道同一纪律
  const phraseCap = cfgInt(proj, 'reflect.missingCap');
  const phrases = phrasesAll.slice(0, phraseCap).map(x => ({
    text: x.text, count: x.count, days: [...x.days].sort(), single: x.days.size < 2,
    file: x.evidence[0].file, line: x.evidence[0].line, evidence: x.evidence,
  }));
  return {
    total: items.length, items,
    phrases: {
      total: phrasesAll.length, items: phrases,
      truncated: phrasesAll.length > phraseCap ? { dropped: phrasesAll.length - phraseCap, cap: phraseCap } : null,
    },
  };
}

// ---------- 待沉淀坑候选（卡 03）----------
// 从近 `reflect.expCandidateDays` 天的日志「结论 / 踩坑」里捞「带证据的踩坑结论」：
// 踩坑信号（原来是因为 / 根因 / 排查后定位 / 坑 / 教训）与证据信号（提交短哈希 / 路径 /
// 命令 / 报错串）同时命中才算候选——只有一句感慨没有证据不是可复用坑。
// 已收录（同标题归一化后已在 pitfalls/*.md 条目标题里）不再提名；只报告不写入，
// 建议命令给 `kom pitfall add "<标题>" --tech <tech>`，tech 能确定时填上，否则留 `<tech>`。
const PITFALL_CAND_SIGNAL_RE = /原来是因为|根因|排查后定位|坑|教训/;
const PITFALL_EVIDENCE_RULES = [
  ['提交', /\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/],
  ['路径', /(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+|\b[A-Za-z0-9_-]+\.(?:mjs|cjs|js|jsx|ts|tsx|vue|rs|py|go|java|json|jsonl|ya?ml|toml|sh|ps1|md|css|html)\b/],
  ['命令', /`(?:kom|node|npm|pnpm|yarn|git|python3?|cargo|rustc|go|java|mvn|gradle|docker|make|bash|sh|curl|rg|grep|sed|awk|find|ls|cd|mkdir|rm|cp|mv|export|set)\b[^`]*`/i],
  ['报错', /\b(?:E[A-Z]{2,}|[A-Z][A-Za-z]*(?:Error|Exception))\b|\berror\s*[:：]|报错/],
];
const PITFALL_CAND_TITLE_MAX = 120;

function emptyPitfalls(extra = {}) {
  return { total: 0, items: [], scannedFiles: 0, days: 0, truncated: null, ...extra };
}

function pitfallCandidateTitle(text) {
  const s = oneline(String(text || ''))
    .replace(/^\[(?: |x|X)\]\s*/, '')
    .replace(/^\d{4}-\d{2}-\d{2}[：:\s]+/, '')
    .replace(/^\d{1,2}:\d{2}(?::\d{2})?\s+/, '')
    .trim();
  return s.length > PITFALL_CAND_TITLE_MAX ? `${s.slice(0, PITFALL_CAND_TITLE_MAX)}…` : s;
}

function shellDoubleQuote(s) {
  return `"${String(s).replace(/([\\"`$])/g, '\\$1')}"`;
}

function inferPitfallTech(title, { fileTechs = [], stackTags = [] } = {}) {
  const has = (slug) => {
    if (!slug) return false;
    const esc = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9-])${esc}(?:$|[^a-z0-9-])`, 'i').test(title);
  };
  const inFile = fileTechs.filter(has);
  if (inFile.length === 1) return inFile[0];
  const inStack = stackTags.filter(has);
  if (inStack.length === 1) return inStack[0];
  return '';
}

export function findPendingPitfallCandidates(proj, scan = null) {
  const logDir = path.join(proj.memDir, 'log');
  const days = cfgInt(proj, 'reflect.expCandidateDays');
  const cap = cfgInt(proj, 'reflect.missingCap');
  const today = todayStr();
  let files = [];
  try { files = fs.readdirSync(logDir).filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return emptyPitfalls({ days }); }
  const recent = files.filter(f => daysBetween(f.slice(0, 10), today) <= days);
  if (scan) scan.files = recent.length;

  const lib = readPitfallLibrary(proj);
  const collected = new Set();
  for (const f of lib) {
    for (const e of f.entries) {
      if (!e.validHeading) continue;
      const k = normalizeTitle(e.title);
      if (k) collected.add(k);
    }
  }
  let stackTags = [];
  try { stackTags = projectStackInfo(proj.memDir).tags || []; } catch { /* 无 INDEX / 读失败：只少一层 tech 推断 */ }
  const fileTechs = lib.map(f => f.tech);

  const map = new Map();
  for (const f of recent) {
    const md = readText(path.join(logDir, f));
    if (md === null) continue;
    const day = f.slice(0, 10);
    const lines = md.split(/\r?\n/);
    const fence = fenceStates(lines);
    let sec = '';
    for (let i = 0; i < lines.length; i++) {
      if (fence[i]) continue;
      const line = lines[i];
      if (/^##\s/.test(line)) { sec = logSectionOf(line) === 'lesson' ? 'lesson' : ''; continue; }
      if (sec !== 'lesson') continue;
      const m = line.match(/^-\s+(.*\S)/);
      if (!m) continue;
      const text = m[1];
      if (!PITFALL_CAND_SIGNAL_RE.test(text)) continue;
      const evidence = PITFALL_EVIDENCE_RULES.filter(([, re]) => re.test(text)).map(([kind]) => kind);
      if (!evidence.length) continue;
      const title = pitfallCandidateTitle(text);
      const key = normalizeTitle(title);
      if (!key) continue;
      const fullKey = normalizeTitle(text);
      if (collected.has(key) || collected.has(fullKey)) continue;
      const loc = `log/${f}:${i + 1}`;
      const prev = map.get(key);
      if (prev) {
        prev.count++;
        prev.evidence = [...new Set([...prev.evidence, ...evidence])];
        if (prev.locations.length < 3) prev.locations.push(loc);
        continue;
      }
      map.set(key, {
        title, key, file: f, line: i + 1, day, evidence, count: 1, locations: [loc],
      });
    }
  }
  const all = [...map.values()].sort((a, b) => b.count - a.count
    || (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)
    || cmpStr(a.file, b.file) || a.line - b.line);
  if (scan) scan.entries = all.length;
  const items = all.slice(0, cap).map(it => {
    const tech = inferPitfallTech(it.title, { fileTechs, stackTags });
    return { ...it, tech: tech || '<tech>', suggestion: `kom pitfall add ${shellDoubleQuote(it.title)} --tech ${tech || '<tech>'}` };
  });
  return {
    total: all.length,
    items,
    scannedFiles: recent.length,
    days,
    truncated: all.length > cap ? { dropped: all.length - cap, cap } : null,
  };
}

// ---------- supersedes 声明对账（P1-1）----------
// 声明了「我替代谁」，但目标条目没标 [已废弃]（或指纹不存在）→ 只报告。
// 指纹按 searchUnits 计算，与 kom search 的 id 同源；decisions 用 ADR 模式（整节为单元），
// 否则同一份文件会解析出两种指纹，粘贴的 id 对不上。
// 目标一旦被标 [已废弃]，原指纹会变，所以再按「剥掉废弃标记后」的文本比一次——
// 否则按建议标记反而把声明变成悬空。
function looseFingerprint(text) {
  return unitFingerprint({ text: stripDeprecatedTags(text) });
}

export function findSupersedeGaps(proj, scan = null, snapshot = null) {
  const byFile = new Map();
  for (const f of REFLECT_SCAN_FILES) {
    const md = snapshot ? snapshot.text(f) : readText(path.join(proj.memDir, f));
    if (!md) {
      if (scan && snapshot && snapshot.unreadable(f)) scan.unreadable = (scan.unreadable || 0) + 1;
      continue;
    }
    const units = (snapshot ? snapshot.units(f) : searchUnits(md, { adr: f === 'decisions.md' })).map(u => ({
      file: f, fp: unitFingerprint(u), loose: looseFingerprint(u.text), line: u.start, raw: u.text, unit: u,
    }));
    byFile.set(f, units);
    if (scan) { scan.files++; scan.entries += units.length; }
  }
  const gaps = [];
  for (const [f, units] of byFile) {
    for (const u of units) {
      for (const target of supersedesTargets(u.unit)) {
        const file = target.file ? path.basename(target.file) : '';
        // 裸指纹 = 同项目层内唯一：在全部扫描文件里找（写全文件名则只查那份）
        const pool = file ? (byFile.get(file) || []) : [...byFile.values()].flat();
        const hit = pool.find(x => x.fp === target.fp || x.loose === target.fp);
        if (!hit) {
          gaps.push({ kind: 'dangling', file: f, line: u.line, target: `${file || '（未指定文件）'}:${target.fp}`, text: oneline(u.raw).slice(0, 80) });
        } else if (!hit.raw.includes('[已废弃')) {
          gaps.push({ kind: 'undeclared', file: f, line: u.line, target: `${hit.file}:${target.fp}`, targetLine: hit.line, text: oneline(u.raw).slice(0, 80) });
        }
      }
    }
  }
  return gaps.sort((a, b) => cmpStr(a.file, b.file) || a.line - b.line);
}
