// batch.mjs — 批次执行：batch / release / drift
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { BATCH_SWITCHES, assertSwitches, readOnlyMode, safeCommandToken } from './args.mjs';
import { eolOf, escapeRe, envError, exists, faultPoint, invariantError, info, isPlaceholderLine, nowTime, ok, oneline, readText, readTextOrThrow, todayStr, userError, warn, writeText } from './base.mjs';
import { batchFileInFlight, closeBatchState, parseBatchState, parseCards } from './batch-state.mjs';
import { cfgList } from './config.mjs';
import { collectAnchorDrift, formatAnchorReport } from './drift.mjs';
import { gitRun } from './git.mjs';
import { lockForCommand, tryAcquireLock } from './lock.mjs';
import { appendLog, setFocus, setFocusReady } from './loops.mjs';
import { QUOTE_LINE_RE, SECTION_NEXT_RE, SECTION_RESIDUE_RE, sectionBounds, stripSnapshotPrefix } from './markdown.mjs';
import { assertVersionForWrite, freshVerNote, markWriter, noteVer, runRegistryPath } from './memory.mjs';
import { requireProject } from './project.mjs';
import { touchActivity } from './registry.mjs';

// ---------- 批次（batch）—— 轻量批量执行：一次一卡、完成推水位、残留记跨源状态 ----------

function batchesDir(proj) { return path.join(proj.memDir, 'batches'); }

function batchSkeleton(name, doc) {
  const title = oneline(name) || 'batch';
  const docLine = oneline(doc || '');
  return `# 批次：${title}

> 开始：${todayStr()} · 状态：进行中
${docLine ? `> 权威文档：${docLine}\n` : ''}> 纪律：一次一卡在途；卡做完、验完才 done（done 会自动推进焦点水位）；闭环不全的用 batch residue 记残留。

## 卡片

## 闭环残留

<!-- 格式：- <卡号>：<残留说明>（<日期>）；解决后删除该行 -->
`;
}

// 批次文件名只允许 batches/ 下的裸文件名：adopt 与手改 .current 都可能带入路径，
// 不设边界会把记忆层外的任意 Markdown 当批次读写（B-01）。
function isBareBatchName(name) {
  return !!name && name !== '.' && name !== '..' && !/[/\\]/.test(name)
    && /\.md$/i.test(name) && path.basename(name) === name;
}

function assertBatchFilename(name) {
  if (!isBareBatchName(name)) {
    throw userError(`批次文件名必须是 batches/ 下的裸 .md 文件名（不含目录）：${name}`);
  }
}

function requireFocusReady(proj, action) {
  const notReady = setFocusReady(proj);
  if (notReady) {
    throw userError(`${notReady}，未执行 ${action}（避免批次状态推进但焦点水位没变）；先恢复 open-loops.md 或重跑 kom init`);
  }
}

function setCurrentBatch(proj, filename) {
  assertBatchFilename(filename);
  writeText(path.join(batchesDir(proj), '.current'), `${filename}\n`);
}

function batchCreate(proj, name, doc, force = false, writerCmd = 'batch') {
  const safe = oneline(name).trim().replace(/[^\w\u4e00-\u9fa5.-]+/g, '-') || 'batch';
  const filename = `${todayStr()}-${safe}.md`;
  const file = path.join(batchesDir(proj), filename);
  if (exists(file)) {
    if (!force) throw userError(`批次文件已存在：${filename}（同名批次已 close 归档时，--force 覆盖重建）`);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = path.join(proj.memDir, 'local', 'batch-backup', `${stamp}-${filename}`);
    writeText(backup, readTextOrThrow(file));
    warn(`覆盖已归档批次文件：${filename}（原文件已备份到 ${path.relative(proj.root, backup)}）`);
  }
  writeText(file, batchSkeleton(name.trim(), doc || ''));
  markWriter(proj, writerCmd, 'memory');
  setCurrentBatch(proj, filename);
  return filename;
}

// 跨机器接力：.current 是机械状态不入 git，clone/换机后缺失而批次文件随 git 还在。
// 唯一自称在途的批次自动认领（幂等）；多个都自称在途 = 状态可疑，要求人工 adopt——
// 不猜，认领错了批次会把两份在途状态搅在一起。
function adoptInFlightBatch(proj) {
  const dir = batchesDir(proj);
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort(); } catch { return null; }
  const inFlight = files.filter(f => batchFileInFlight(path.join(dir, f)));
  if (!inFlight.length) return null;
  if (inFlight.length === 1) {
    setCurrentBatch(proj, inFlight[0]);
    info(`跨机器接力：.current 缺失，已自动认领进行中批次 ${inFlight[0]}（如非预期：kom batch list 核对）`);
    return inFlight[0];
  }
  throw invariantError(`发现 ${inFlight.length} 个批次文件都自称「进行中」：${inFlight.join('、')}\n`
    + `  .current 指针缺失（clone/换机后常见），无法判定哪份是在途真相。确认唯一在途后：\n`
    + `  kom batch adopt <文件名> 认领；其余文件把头部「状态：进行中」改成「已关闭」`);
}

export function loadBatch(proj, opts = {}) {
  const dir = batchesDir(proj);
  const cur = readText(path.join(dir, '.current'));
  const curName = cur ? cur.trim() : '';
  const curValid = isBareBatchName(curName);
  let file = curValid ? path.join(dir, curName) : null;
  if (curName && !curValid) {
    // 手改/恶意 .current 可能带 ../ 逃出 batches/：读侧一律忽略，写侧顺手清掉（B-01）
    if (!opts.readOnly) {
      warn(`.current 内容不是合法批次文件名，已忽略并清除：${curName}`);
      try { fs.rmSync(path.join(dir, '.current'), { force: true }); }
      catch { warn('清除非法 .current 失败：下轮继续忽略'); }
    }
  }
  // readOnly：本函数有两处写副作用（清除失效指针 / 自动认领重建指针），
  // 无锁的读命令传 true 退化为纯只读——有写副作用就必须在锁内，不能边读边无锁写共享状态
  let state = null;
  if (file && exists(file)) {
    let text;
    try { text = readTextOrThrow(file); } catch (e) { throw envError(e.message); }
    state = parseBatchState(text.split(/\r?\n/)).state;
  }
  if (state === 'invalid') throw invariantError('批次头部状态缺失、重复或异常，拒绝操作（保留 .current）');
  if (state === 'closed') {
    // 旧版/中断的 close 可能在改完状态行后没来得及删指针：指向已关闭批次时自愈，
    // 否则 batch new / release 会被一个已归档批次永久挡在门外
    if (!opts.readOnly) {
      warn(`当前批次指针指向已关闭的 ${curName}：按无在途批次处理（清除 .current）`);
      try { fs.rmSync(path.join(dir, '.current'), { force: true }); }
      catch { warn('清除 .current 失败：下轮继续自愈'); }
    }
    file = null;
  }
  if (!file || !exists(file)) {
    if (opts.readOnly) {
      // 只读兜底：不认领也不写盘；唯一自称在途的批次照常展示，多个则不猜
      let names = [];
      try { names = fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort(); } catch { return null; }
      const inFlight = names.filter(f => batchFileInFlight(path.join(dir, f)));
      if (inFlight.length !== 1) return null;
      file = path.join(dir, inFlight[0]);
    } else {
      // 指针缺失或指向已消失的文件：尝试从批次文件头恢复（跨机器 clone 后的常规路径）
      const adopted = adoptInFlightBatch(proj);
      if (!adopted) return null;
      file = path.join(dir, adopted);
    }
  }
  let content;
  try { content = readTextOrThrow(file); } catch (e) { throw envError(e.message); }
  const lines = content.split(/\r?\n/);
  const nameLine = lines.find(l => l.startsWith('# 批次：'));
  const name = (nameLine ? nameLine.replace(/^# 批次：/, '') : path.basename(file, '.md')).trim();
  const docLine = lines.find(l => l.startsWith('> 权威文档：'));
  const doc = docLine ? docLine.replace(/^> 权威文档：/, '').trim() : '';
  const cards = parseCards(lines);
  return { file, lines, name, doc, cards };
}

export function saveBatch(b) {
  // 行尾契约：沿用原文件行尾（CRLF 批次卡不被整篇翻成 LF，F-07）；新批次文件尚不存在时按 LF
  const eol = eolOf(readText(b.file) || '');
  const out = b.lines.join(eol);
  writeText(b.file, out.endsWith('\n') ? out : `${out}${eol}`);
}

function cardLineIndex(b, id) {
  return b.lines.findIndex(l => {
    const m = l.match(/^- \[( |x|~)\] (\S+)/);
    return m && m[2] === id;
  });
}

function setCardMark(b, id, mark) {
  const i = cardLineIndex(b, id);
  b.lines[i] = b.lines[i].replace(/^- \[( |x|~)\]/, `- [${mark}]`);
}

// 「闭环残留」分区边界单点（CR-019）：residueLines / addResidueLine / batch residue --clear
// 原先各自手抄「找分区头 + 向后找下一个分区」，三份实现一旦有一份漏了围栏或标题变体就会
// 互相打架（写入与清除落在不同区间）。标题判定必须保持精确匹配：`## 闭环残留（旧）` 不是本分区。
const RESIDUE_HEAD_RE = SECTION_RESIDUE_RE;
export function residueSection(b) {
  return sectionBounds(b.lines, RESIDUE_HEAD_RE);
}

// 「闭环残留」分区内的条目行
function residueLines(b) {
  const sec = residueSection(b);
  if (!sec) return [];
  return b.lines.slice(sec.start, sec.end).filter(l => l.trim().startsWith('- '));
}

function addResidueLine(b, id, text) {
  const sec = residueSection(b);
  if (!sec) {
    // 分区被手工删除时自愈重建（与 appendLog 缺分区补回同一哲学）：退化成插在第一个分区标题
    // 之前会把残留甩到「卡片」上方（F-24），宁可补回分区头。
    b.lines.push('', '## 闭环残留', '', `- ${id}：${oneline(text)}（${todayStr()}）`);
    return;
  }
  b.lines.splice(sec.end, 0, `- ${id}：${oneline(text)}（${todayStr()}）`);
}

// 批次流转内的焦点刷新：setFocus 缺失接力棒时只返回 false，事务里必须当成写失败回滚，
// 否则会出现「卡片已流转、焦点水位没变」的假成功。
function focusWatermark(proj, text, opts = {}) {
  if (!setFocus(proj, text, { quiet: true, ...opts })) {
    throw new Error('接力棒刷新失败（open-loops.md 缺失或缺少当前焦点分区）');
  }
}

// 关批后接棒（D-16）：「下一步」首条未勾事项提升为焦点，省掉收尾再跑一次 focus。
// 跳过引导行、占位行与已完成勾行；剥掉「接自焦点」与日期尾注，焦点只留事项本体。
function firstNextAction(proj) {
  const lines = (readText(path.join(proj.memDir, 'open-loops.md')) || '').split(/\r?\n/);
  const sec = sectionBounds(lines, SECTION_NEXT_RE);
  if (!sec) return null;
  for (let i = sec.start; i < sec.end; i++) {
    const t = lines[i].trim();
    if (!t || QUOTE_LINE_RE.test(t) || isPlaceholderLine(t)) continue;
    if (/^-\s*\[x\]/i.test(t)) continue;
    const text = stripSnapshotPrefix(
      t.replace(/^(?:-|\d+\.)\s*\[( |x|~)\]\s*/, '').replace(/^(?:-|\d+\.)\s+/, '')
    ).replace(/（\d{4}-\d{2}-\d{2}）\s*$/, '').trim();
    if (text) return text;
  }
  return null;
}

function assertCardId(id) {
  if (!safeCommandToken(id)) throw userError('卡号必须是 1 至 128 个字符，且只含字母、数字、中文、下划线、点或短横线；首字符不能为短横线');
}

// 供自测构造 action 内失败场景（与 lock.mjs 导出 withGate 同例）；CLI 只经 batchSub* 走这里
export function batchTransition(proj, b, sub, action) {
  const files = [b.file, path.join(proj.memDir, 'open-loops.md'),
    path.join(proj.memDir, 'log', `${todayStr()}.md`), path.join(batchesDir(proj), '.current'),
    path.join(proj.memDir, '.kom-writer.json'), path.join(proj.memDir, '.kom-lastver.json')];
  // R7-11：action 内 setFocus→markWriter→writeRunEntry 会写全局 run 登记中心——
  // 不进快照的话，回滚后会留下已回滚写入的“跨 worktree 在场”残留信号（最长 10 分钟）。
  // 非 git 项目没有 run 登记文件，跳过。
  const runRegistry = runRegistryPath(proj);
  if (runRegistry) files.push(runRegistry);
  let snapshots;
  try { snapshots = files.map(file => readTextOrThrow(file)); }
  catch (e) { throw envError(`batch ${sub} 读取失败，未写入任何文件：${e.message}`); }
  try {
    action();
  } catch (e) {
    const failed = [];
    files.forEach((file, i) => {
      try {
        if (snapshots[i] === null) fs.rmSync(file, { force: true });
        else writeText(file, snapshots[i]);
      } catch { failed.push(file); }
    });
    throw envError(`batch ${sub} 写入失败${failed.length ? `，回滚未完全成功，请手工核对：${failed.join('、')}` : '，已回滚批次、接力棒、日志与机械状态'}：${e.message}`);
  }
}

export function batchAddCard(proj, id, desc) {
  assertCardId(id);
  const b = loadBatch(proj);
  if (!b) throw userError('没有进行中的批次，先 kom batch new <名称>');
  if (b.cards.some(c => c.id === id)) throw userError(`卡号重复：${id}`);
  const d = oneline(desc);
  const sec = residueSection(b);
  b.lines.splice(sec ? sec.head : b.lines.length, 0, `- [ ] ${id}${d ? ` ${d}` : ''}`);
  saveBatch(b);
}

// ---------- batch 子命令处理器（cmdBatch 只做锁/CAS 与分发）----------

function batchSubNew(proj, args) {
  if (loadBatch(proj)) throw userError('已有进行中的批次（kom batch list 查看），先 close 再开新批次');
  const name = args.positional[0];
  if (!name || !name.trim()) throw userError('用法：kom batch new <名称> [--doc <权威文档>] [--force 覆盖同名已归档批次]');
  const filename = batchCreate(proj, name, args.options.doc, args.flags.force);
  ok(`批次已建立并设为当前：${filename}${freshVerNote(proj)}`);
  if (args.options.doc) info(`权威文档：${args.options.doc}`);
  info('kom batch add <卡号> <描述> 添加卡片；start → done 自动推进焦点水位');
  touchActivity(proj);
  noteVer(proj, 'write', 'batch new');
  // 写者登记（G1）：new 也写了记忆层（批次文件 + .current），但既没推焦点也没登记写者——
  // 非 git 项目里「今天有记忆写入却没写日志」就没有任何机械证据，收尾断链提醒不会响。
  markWriter(proj, 'batch', 'memory');
}

function batchSubAdopt(proj, args) {
  // 跨机器接力的显式路径：.current 缺失且多个批次自称在途时人工指定认领哪个
  const name = args.positional[0];
  if (!name) throw userError('用法：kom batch adopt <批次文件名.md>（.current 缺失且多个批次自称在途时人工指定）');
  assertBatchFilename(name);
  const curNow = readText(path.join(batchesDir(proj), '.current'));
  const curName = curNow ? curNow.trim() : '';
  const curValid = isBareBatchName(curName);
  if (curValid && exists(path.join(batchesDir(proj), curName))) {
    throw userError(`已有当前批次 ${curName}（.current 有效），adopt 会把它静默清掉。`
      + 'adopt 只用于指针缺失/失效的接力场景；要换批次先 close 当前批次');
  }
  const file = path.join(batchesDir(proj), name);
  if (!exists(file)) throw userError(`批次文件不存在：${name}（批次文件在 ${path.join(path.relative(proj.root, proj.memDir), 'batches')} 下）`);
  if (!batchFileInFlight(file)) throw userError(`${name} 头部不是「状态：进行中」，已关闭的批次不可认领`);
  setCurrentBatch(proj, name);
  ok(`已认领当前批次：${name}`);
}

function batchSubAdd(proj, b, args) {
  const id = args.positional[0];
  const desc = oneline(args.positional.slice(1).join(' '));
  if (!id) throw userError('用法：kom batch add <卡号> <描述>');
  batchAddCard(proj, id, desc);
  ok(`已加卡：${id}${desc ? ` ${desc}` : ''}${freshVerNote(proj)}`);
  noteVer(proj, 'write', 'batch add');
  markWriter(proj, 'batch', 'memory'); // 写者登记同 new（G1）
}

function batchSubStart(proj, b, args) {
  const id = args.positional[0];
  if (!id) throw userError('用法：kom batch start <卡号>');
  const card = b.cards.find(c => c.id === id);
  if (!card) throw userError(`找不到卡片：${id}`);
  const inFlight = b.cards.find(c => c.mark === '~');
  if (inFlight && inFlight.id === id) {
    // AF-2 自愈入口：start 是「先写卡、后写焦点」，两步之间被 kill 会留下卡在途、焦点没跟上。
    // 重跑同一条命令只补水位（卡态已是最新，不重复写），让崩溃恢复有机械路径而不是手改焦点。
    requireFocusReady(proj, `batch start ${id}`);
    batchTransition(proj, b, 'start', () => {
      focusWatermark(proj, `执行 ${b.name} · ${id} ${card.desc}`.trimEnd());
    });
    touchActivity(proj);
    noteVer(proj, 'write', 'batch start');
    ok(`${id} 已在途：已重推焦点水位（上次 start 可能中断在写卡与写焦点之间）${freshVerNote(proj)}`);
    return;
  }
  if (inFlight) throw userError(`一次一卡：${inFlight.id} 仍在途，先 batch done ${inFlight.id}`);
  if (card.mark === 'x') throw userError(`${id} 已完成`);
  requireFocusReady(proj, `batch start ${id}`);
  batchTransition(proj, b, 'start', () => {
    setCardMark(b, id, '~');
    saveBatch(b);
    faultPoint('batch-after-card-save'); // 测试缝（CR-10）：卡已在途、焦点水位未推进
    focusWatermark(proj, `执行 ${b.name} · ${id} ${card.desc}`.trimEnd());
  });
  touchActivity(proj);
  noteVer(proj, 'write', 'batch start');
}

function batchSubDone(proj, b, args) {
  const id = args.positional[0];
  if (!id) throw userError('用法：kom batch done <卡号> [--ver <版本>] [--residue "<残留>"]');
  const card = b.cards.find(c => c.id === id);
  if (!card) throw userError(`找不到卡片：${id}`);
  if (card.mark !== '~') throw userError(`${id} 不在途（先 batch start ${id}）`);
  requireFocusReady(proj, `batch done ${id}`);
  let next;
  batchTransition(proj, b, 'done', () => {
    setCardMark(b, id, 'x');
    if (args.options.residue) addResidueLine(b, id, args.options.residue);
    saveBatch(b);
    // 水位自动推进：done 的卡 + 版本/残留 → 下一步
    const detail = [args.options.ver, args.options.residue].filter(Boolean).join('，');
    const seg = `${id} ✅${detail ? `(${detail})` : ''}`;
    next = b.cards.find(c => c.mark === ' ');
    const residues = residueLines(b);
    focusWatermark(proj, next
      ? `${b.name}：${seg} → 下一步 ${next.id} ${next.desc}`.trim()
      : `${b.name}：全部 ${b.cards.length} 卡完成 ✅${residues.length ? `（残留 ${residues.length} 条待清，见批次文件）` : ''}`,
      next ? {} : { done: true }); // 全完成水位行勾成 [x]：换防时按完成态进 log（B77）
  });
  if (args.options.residue) info(`已记残留：${id} → ${args.options.residue}`);
  info(next ? `下一卡：${next.id} ${next.desc}`.trim() : '批次卡片已全部完成，可 kom batch close');
  touchActivity(proj);
  noteVer(proj, 'write', 'batch done');
}

function batchSubResidue(proj, b, args) {
  const id = args.positional[0];
  const text = oneline(args.positional.slice(1).join(' '));
  if (!id) throw userError('用法：kom batch residue <卡号> "<说明>"（或 --clear 清除）');
  if (args.flags.clear) {
    // 只清「闭环残留」分区内、目标卡号前缀的条目（CR-011）。旧实现过滤整份 b.lines，
    // 会把其他分区里同前缀的行一起删掉；分区外一行都不动。
    const sec = residueSection(b);
    let removed = 0;
    if (sec) {
      const prefix = `- ${id}：`;
      const kept = b.lines.slice(sec.start, sec.end).filter(l => {
        if (!l.trim().startsWith(prefix)) return true;
        removed++;
        return false;
      });
      b.lines.splice(sec.start, sec.end - sec.start, ...kept);
    }
    saveBatch(b);
    // 与其它写子命令同一契约：清残留也是一次写——刷新活跃时间并续 last-read 指纹，
    // 否则紧随其后的 batch add/done 会因指纹未续而被自己拒写
    touchActivity(proj);
    noteVer(proj, 'write', 'batch residue');
    markWriter(proj, 'batch', 'memory'); // 写者登记同 new（G1）
    ok(`已清除 ${id} 的残留 ${removed} 条（仅「闭环残留」分区）${freshVerNote(proj)}`);
    return;
  }
  if (!text) throw userError('用法：kom batch residue <卡号> "<说明>"（或 --clear 清除）');
  addResidueLine(b, id, text);
  saveBatch(b);
  ok(`已记残留：${id} → ${text}${freshVerNote(proj)}`);
  touchActivity(proj);
  noteVer(proj, 'write', 'batch residue');
  markWriter(proj, 'batch', 'memory'); // 写者登记同 new（G1）
}

function batchSubList(b) {
  console.log(`批次：${b.name}${b.doc ? `\n权威文档：${b.doc}` : ''}`);
  for (const c of b.cards) {
    const mark = c.mark === 'x' ? '✅' : c.mark === '~' ? '🔄' : '·';
    console.log(`  ${mark} ${c.id}  ${c.desc}`);
  }
  const residues = residueLines(b);
  if (residues.length) {
    console.log('闭环残留：');
    for (const l of residues) console.log(`  ${l}`);
  } else {
    console.log('闭环残留：无');
  }
}

function batchSubClose(proj, b, args) {
  const inFlight = b.cards.find(c => c.mark === '~');
  if (inFlight) throw userError(`一次一卡：${inFlight.id} 仍在途，先 done 或明确放弃`);
  const unchecked = b.cards.filter(c => c.mark === ' ');
  if (unchecked.length && !args.flags.force) {
    throw userError(`还有 ${unchecked.length} 卡未完成（${unchecked.map(c => c.id).join(' ')}）；确认放弃加 --force`);
  }
  requireFocusReady(proj, 'batch close');
  const residues = residueLines(b);
  let promoted = null;
  batchTransition(proj, b, 'close', () => {
    closeBatchState(b.lines, todayStr());
    saveBatch(b);
    appendLog(proj, '## 完成',
      `- ${nowTime()} 批次 ${b.name} 关闭（${b.cards.length - unchecked.length}/${b.cards.length} 卡${residues.length ? `，残留 ${residues.length} 条` : ''}）`, 'batch');
    fs.rmSync(path.join(batchesDir(proj), '.current'), { force: true });
    promoted = firstNextAction(proj);
    focusWatermark(proj, promoted ? `${promoted}（接自 open-loops「下一步」）` : '无在途批次 → 见 open-loops「下一步」');
  });
  ok(`批次已关闭：${b.name}（摘要已记入今日日志）`);
  if (promoted) info(`焦点已接「下一步」首条：${promoted}`);
  if (residues.length) warn(`残留 ${residues.length} 条未清，明细见批次文件 ${path.basename(b.file)}`);
  touchActivity(proj);
  noteVer(proj, 'write', 'batch close');
}

export function cmdBatch(args) {
  const proj = requireProject();
  const sub = args.positional.shift();
  if (!sub) throw userError('用法：kom batch <new|add|start|done|residue|list|close> …');
  assertSwitches(`batch ${sub}`, args, Object.hasOwn(BATCH_SWITCHES, sub) ? BATCH_SWITCHES[sub] : undefined);
  // list 名义只读，但 .current 缺失时自动认领会写点文件——有写副作用就进锁：
  // 抢到锁按既有自愈行为跑（跨机器接力入口不变），抢不到锁退化为纯只读（本轮不认领）。
  // 其余子命令（含 adopt 的 .current 写入）一律强锁串行化。
  let listLock = null;
  if (sub !== 'list') lockForCommand(proj.memDir, `batch ${sub}`);
  else if (!readOnlyMode()) {
    const got = tryAcquireLock(proj.memDir, 'batch list');
    if (got.ok) listLock = got.handle;
  }
  // 显式释放 list 锁：所有早返回与 loadBatch 抛错路径都走 finally，不再只依赖 process.on('exit') 兜底
  try {
    // 写前 CAS：缺省用 last-read 指纹（非本机落盘的 lastver 先过 host 闸），显式 --if-ver 优先；list 只读不校验，adopt 只动点文件不校验
    if (sub !== 'list' && sub !== 'adopt') assertVersionForWrite(proj, args.options['if-ver'], { canForce: args.canForce });

    if (sub === 'new') return batchSubNew(proj, args);
    if (sub === 'adopt') return batchSubAdopt(proj, args);

    if (['add', 'start', 'done', 'residue'].includes(sub)) assertCardId(args.positional[0]);

    // list 抢到锁时保持既有自愈（含自动认领）；抢不到锁只读，不无锁写 .current
    const b = loadBatch(proj, { readOnly: sub === 'list' && (readOnlyMode() || !listLock) });
    if (!b) {
      if (sub === 'list' && readOnlyMode()) {
        info('只读模式：没有可列的当前批次（不自动认领 .current）');
        return;
      }
      throw userError(sub === 'list'
        ? '没有可列的当前批次（.current 缺失，或指向已关闭批次）：kom batch adopt <文件名> 认领在途批次'
        : '没有进行中的批次，先 kom batch new <名称>');
    }

    if (sub === 'add') return batchSubAdd(proj, b, args);
    if (sub === 'start') return batchSubStart(proj, b, args);
    if (sub === 'done') return batchSubDone(proj, b, args);
    if (sub === 'residue') return batchSubResidue(proj, b, args);
    if (sub === 'list') return batchSubList(b);
    if (sub === 'close') return batchSubClose(proj, b, args);

    throw userError(`未知子命令：batch ${sub}`);
  } finally {
    if (listLock) { try { listLock.release(); } catch { /* 退出钩子兜底 */ } }
  }
}

// ---------- 发布（release）—— 发布就是一个标准批次的实例 ----------

export function cmdRelease(args) {
  const proj = requireProject();
  const ver = oneline((args.positional[0] || '').trim());
  if (!ver) throw userError('用法：kom release <版本号> [--if-ver <指纹>]（例：kom release 0.0.205）');
  lockForCommand(proj.memDir, 'release');
  assertVersionForWrite(proj, args.options['if-ver'], { canForce: args.canForce });
  const cur = loadBatch(proj);
  if (cur) throw userError(`已有进行中的批次：${cur.name}（发布前先 batch close）`);
  batchCreate(proj, `release-${ver}`, args.options.doc, false, 'release');
  for (const [id, desc] of [
    ['changelog', '整理变更日志（批次文件「变更」区已按 git log 预填）'],
    ['regression', '回归清单执行并记录结果'],
    ['tag', `打 tag ${ver} 并推送`],
    ['writeback', '文档 / 排期 / 记忆回写（顺带清上一版残留）'],
  ]) batchAddCard(proj, id, desc);
  const lastTag = gitRun(proj.root, ['describe', '--tags', '--abbrev=0']);
  const range = lastTag ? `refs/tags/${lastTag}..HEAD` : 'HEAD';
  const out = gitRun(proj.root, ['log', range, '--format=- %h %s', '-n', '100']) || '';
  const b = loadBatch(proj);
  b.lines.push('', `## 变更（自 ${lastTag || '仓库起点'}）`, '', ...(out ? out.split('\n') : ['（无提交）']));
  saveBatch(b);
  markWriter(proj, 'release', 'memory');
  ok(`发布批次已就绪：release-${ver}（4 张标准卡，变更区预填 ${out ? out.split('\n').length : 0} 条）${freshVerNote(proj)}`);
  info('kom batch start changelog 开始执行');
  touchActivity(proj);
  noteVer(proj, 'write', 'release');
}

// ---------- 漂移（drift）—— 卡片勾选态 vs git 提交对账，揪「已落地未回写」的半空卡 ----------

// 每张卡的下界 = 该卡首次出现在文档里的提交日期。
// 做法：扫文档的补丁历史（git log -p -- <doc>，按提交从旧到新），遇到某卡号首次出现的
// 那个提交即它的下界——「卡在文档里存在多久」，就比对它存在期间的提交。
// 为什么不用全局下界（最后一次勾选态变化）：那会把「代码早于那次变化落地」的卡整片漏掉，
// 落地越早的卡越先被漏，而它们恰恰是最该回写的长期欠账——漏检方向与工具目的相反。
// 只认「- [ ] <卡号>」形态的引入行（未勾选的卡才需要下界）；已勾选的卡不参与 drift 对账。
function driftCardBaselines(root, docRel) {
  const map = new Map();
  const out = gitRun(root, ['log', '--reverse', '--format=%x00%cs', '-p', '--', docRel]);
  if (!out) return map;
  for (const rec of out.split('\x00')) {
    if (!rec) continue;
    const nl = rec.indexOf('\n');
    if (nl === -1) continue;
    const date = rec.slice(0, nl).trim();
    for (const line of rec.slice(nl + 1).split(/\r?\n/)) {
      if (!line.startsWith('+')) continue; // 只看新增行（卡被引入的那一次）
      const m = line.match(/^\+\s*-\s*\[\s\]\s+(\S+)/);
      if (!m) continue;
      const id = m[1];
      if (!map.has(id)) map.set(id, date);
    }
  }
  return map;
}

export function cmdDrift(args) {
  const proj = requireProject();
  // 决策锚点检查（HM-04）与批次卡对账是两种对账：--anchors 走独立分支，不需要文档参数
  if (args.flags.anchors) {
    if (cfgList(proj, 'drift.skip').includes('anchors')) {
      ok('已按 drift.skip 关闭锚点检查（config.json 的 drift.skip 含 anchors）');
      return;
    }
    const r = collectAnchorDrift(proj);
    console.log(formatAnchorReport(r));
    if (r.stale.length || r.changed.length) process.exitCode = 2;
    return;
  }
  // drift 是对账只读命令：不认领、不改写 .current——doc 取唯一在途批次即可
  const target = args.positional[0] || (loadBatch(proj, { readOnly: true }) || {}).doc;
  if (!target) throw userError('用法：kom drift <文档路径>（或 batch new --doc 指定权威文档后省略参数）');
  // --doc 允许带人类注释（如 "doc/排期.md §17"）：整串解析不到时回退第一个空白段
  let abs = path.resolve(proj.root, target);
  if (!exists(abs) && /\s/.test(target.trim())) abs = path.resolve(proj.root, target.trim().split(/\s+/)[0]);
  const text = readText(abs);
  if (text == null) throw userError(`文档不存在：${abs}`);
  const cards = [];
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(/^\s*-\s*\[\s\]\s+(\S+)\s*(.*)$/);
    if (m) cards.push({ id: m[1], desc: m[2] || '' });
  }
  if (!cards.length) {
    ok('文档中没有未勾选卡片（- [ ] <卡号> …），无漂移可言');
    return;
  }
  const docRel = path.relative(proj.root, abs).split(path.sep).join('/');
  if (gitRun(proj.root, ['rev-parse', '--is-inside-work-tree']) !== 'true') {
    warn('非 git 项目：drift 无从对账，恒报「无漂移」——此结果不代表核过');
  }
  // 基线 = 最后一次「勾选态变化」的提交（-G 匹配 checkbox 行的增删改）：
  // 文档被无关内容 touch（改错别字、加注释）不会重置基线
  const docLast = gitRun(proj.root,
    ['log', '-G^\\s*-\\s*\\[.\\]', '--format=%cs', '-n', '1', '--', docRel]);
  const commits = (gitRun(proj.root, ['log', '--format=%h|%cs|%s', '-n', '400']) || '')
    .split('\n').filter(Boolean)
    .map(l => {
      const [hash, date, ...rest] = l.split('|');
      return { hash, date, subject: rest.join('|') };
    });
  // 每张卡各自的下界 = 该卡首次出现在文档里的提交（一次性扫文档补丁历史得出）。
  // 用全局下界（最后一次勾选态变化）会把「落地早于那次变化」的卡整片漏掉：
  // 落地越早的卡越先被漏，而它们恰恰是最该回写的长期欠账——漏检方向与工具目的相反。
  const cardBase = driftCardBaselines(proj.root, docRel);
  let drift = 0;
  console.log(`漂移检查：${docRel}${docLast ? `（勾选态最后变化 ${docLast}）` : '（文档未提交，按全部历史比对）'} · 已比对最近 ${commits.length} 条提交`);
  if (commits.length >= 400) {
    warn('已触比对上限（400 条）：更早的提交不参与对账，超长仓库请人工补查更早区间');
  }
  for (const c of cards) {
    const re = new RegExp(`(^|[^A-Za-z0-9])${escapeRe(c.id)}([^A-Za-z0-9]|$)`);
    // 该卡自己的下界；查不到（文档无历史/该卡未进过 git）则退回全局下界，两处都无则不设限
    const base = cardBase.get(c.id) ?? docLast ?? null;
    const hits = commits.filter(x => (!base || x.date >= base) && re.test(x.subject));
    if (hits.length) {
      drift++;
      console.log(`! 疑似已落地未回写：${c.id} ${c.desc}`);
      for (const h of hits.slice(0, 3)) console.log(`    ${h.hash} ${h.date} ${h.subject}`);
    } else {
      console.log(`  无相关提交：${c.id} ${c.desc}`);
    }
  }
  if (drift) {
    warn(`发现 ${drift} 张疑似「代码已落地、文档未回写」的半空卡`);
    process.exitCode = 2; // 2 = 待回写（不是脚本错误，错误仍是 1）
  } else {
    ok('未发现漂移');
  }
}
