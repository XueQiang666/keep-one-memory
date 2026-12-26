// registry.mjs — 全局登记册：登记、活跃时间、退册
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import path from 'node:path';

import { CWD, GLOBAL_HOME, KOM_HOME_EXPLICIT, eolOf, envError, info, isPlaceholderLine, ok, readForRewrite, readText, sanitizeGitRemote, stripComments, todayStr, userError, warn, writeText, writeTextQuiet } from './base.mjs';
import { debugDegraded, reportCritical } from './diagnostics.mjs';
import { getGitRemote } from './git.mjs';
import { holdsLock, lockForCommand, tryAcquireLock } from './lock.mjs';
import { markerBlock } from './markdown.mjs';
import { findProject, samePath } from './project.mjs';
import { inspectRegistry, isRow, isTempPath, normalizeStackTag, projectStackCell, sanitizeProjectsRegistry } from './registry-read.mjs';

// 单元格消毒：竖线会劈列（GFM 表格按裸 | 分列），定位语等自由文本里的 | 必须换成近形字符 ¦。
// 与 reflect.mjs 缺词登记的管道消毒同一先例；不转义 \| 是因为解析侧 split('|') 不认转义，
// 两套口径会再次劈列（F-04：定位含 | 曾导致表格错位 + touchActivity 把日期写进定位文本）。
const escPipe = (s) => String(s ?? '').replace(/\|/g, '¦');

// 项目登记表标记块：机器只读写这对标记之间的数据行，块外（人手写的行）不碰
const REG_START = '<!-- keep-one-memory:projects:start -->';
const REG_END = '<!-- keep-one-memory:projects:end -->';
// 登记表 7 列（末列 = 由项目 INDEX.md「## 技术栈」派生的标签投影，与模板 templates/global/projects.md 一致）
const REG_HEADER = '| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 | 技术栈 |';
const REG_SEP = '|---|---|---|---|---|---|---|';

// 7 列行判别：9 元素只是必要条件（旧 6 列劈列坏行也是 9 元素，不能凭长度认列）。
// 活跃列必须是 YYYY-MM-DD，技术栈列必须为空 / '-' 或全部是合法标签 token。
const DATE_CELL_RE = /^\d{4}-\d{2}-\d{2}$/;
function isSevenColRow(cells) {
  if (cells.length !== 9) return false;
  if (!DATE_CELL_RE.test((cells[6] || '').trim())) return false;
  const raw = (cells[7] || '').trim();
  if (!raw || raw === '-' || raw === '—') return true;
  const toks = raw.split(/[\s·•,，、]+/).filter(Boolean);
  return toks.length > 0 && toks.every(t => !!normalizeStackTag(t));
}

// 旧 6 列表头就地升级为 7 列（只认登记表的表头 + 分隔行；不改块外正文）
function upgradeHeaderIfLegacy(lines) {
  for (let i = 1; i < lines.length; i++) {
    if (!/^\|([\s:|-]+)\|\s*$/.test(lines[i].trim()) || !/^\|/.test(lines[i - 1].trim())) continue;
    const cells = lines[i - 1].split('|').slice(1, -1).map(c => c.trim());
    if (cells.length === 6 && cells[0].includes('项目') && cells[1].includes('路径')) {
      lines[i - 1] = REG_HEADER;
      lines[i] = REG_SEP;
      return true;
    }
    if (cells.length === 7 && cells[6].includes('技术栈')) return false;
  }
  return false;
}

// 写入侧拒脏（RC-10）：临时目录不进**真实**登记册。
//
// 为什么不依赖「测试自己记得用沙箱」：自测里直调库函数（进程内 import）时，
// 子进程注入的 KOM_HOME 根本不存在——`groups-z` 的 R7-12 就是这样，每跑一次全量自测
// 就往真实 `~/.keep-one-memory/projects.md` 追加一行 `proj @ %TEMP%\kom-selftest-…`。
// 隔离是测试的责任，但登记册的可信度不该由调用方的自觉担保：判据放在写入侧，谁都漏不过去。
// 沙箱（显式 KOM_HOME，通常就指向临时目录）**不**拦——测试要在临时项目上自由登记。
function assertRegistrableSite(root) {
  if (KOM_HOME_EXPLICIT || !isTempPath(root)) return;
  throw userError(`拒绝登记临时目录：${root}（自测应使用沙箱 KOM_HOME；登记册已有残留行用 kom forget --path <该路径> 清理）`);
}

// 在全局 projects.md 登记表中插入/更新一行（只动标记块内的行）。
// 可重入：调用方已持全局锁（如 touchActivity）时自动跳过二次抢锁，
// 不再靠调用方传 lock:false 这种隐式契约。
export function registerProject(root, memDir) {
  // 判据在抢锁之前：拒绝时不留锁、不写盘，登记册字节不变
  assertRegistrableSite(root);
  const registerPath = path.join(GLOBAL_HOME, 'projects.md');
  // R7-12：自主抢的锁随函数返回释放（finally），不持有到进程退出；外层已持锁则沿用
  const ownLock = holdsLock(GLOBAL_HOME) ? null : lockForCommand(GLOBAL_HOME, 'register-project');
  try {
    return registerProjectLocked(registerPath, root, memDir);
  } finally {
    ownLock?.release();
  }
}

function registerProjectLocked(registerPath, root, memDir) {
  const md = readForRewrite(registerPath);
  if (!md) return false;
  const name = path.basename(root);
  const relMem = path.relative(root, memDir).split(path.sep).join('/');
  const remote = sanitizeGitRemote(getGitRemote(root));
  // 尝试从 INDEX.md 提取一句话定位
  let pitch = '-';
  const idx = stripComments(readText(path.join(memDir, 'INDEX.md')) || '');
  const sec = idx.match(/##\s*一句话定位([\s\S]*?)(?=\n##\s|$)/);
  if (sec) {
    const t = sec[1].split(/\r?\n/).map(l => l.trim()).filter(l => l && !isPlaceholderLine(l))[0];
    if (t) pitch = t.length > 40 ? `${t.slice(0, 40)}…` : t;
  }
  const stack = projectStackCell(memDir);
  const row = `| ${escPipe(name)} | ${escPipe(root)} | ${escPipe(remote)} | ${escPipe(relMem)} | ${escPipe(pitch)} | ${todayStr()} | ${escPipe(stack)} |`;

  const lines = md.split(/\r?\n/);
  const eol = eolOf(md); // 行尾契约：读改写沿用原文件行尾，CRLF 登记册不被整篇翻成 LF（F-06）
  let sepIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\|[\s:|-]+\|\s*$/.test(lines[i]) && i > 0 && /^\|/.test(lines[i - 1])) { sepIdx = i; break; }
  }
  // 同一项目 = 名字 + 路径都相同：同名不同路径（worktree / 另一 clone）是并列登记行，不覆盖——
  // 按名字覆盖会把另一工作区/另一机器的行悄悄换掉
  const rowMatches = (l) => {
    if (!isRow(l)) return false;
    const cells = l.split('|');
    return (cells[1] || '').trim() === name && samePath((cells[2] || '').trim(), root);
  };

  if (sepIdx === -1) {
    // 没有表格：文件末尾补一段带标记的登记表
    lines.push('', REG_HEADER, REG_SEP, REG_START, row, REG_END, '');
    writeText(registerPath, lines.join(eol));
    return true;
  }
  upgradeHeaderIfLegacy(lines);
  const block = markerBlock(lines, 'keep-one-memory:projects:start', 'keep-one-memory:projects:end');
  let mStart;
  let mEnd;
  if (!block) {
    // 旧格式升级：在分隔行后插入空标记对，原有数据行留在块外（当作人写行，不再被机器改写）
    lines.splice(sepIdx + 1, 0, REG_START, REG_END);
    mStart = sepIdx + 1;
    mEnd = sepIdx + 2;
  } else {
    mStart = block.start;
    mEnd = block.end;
  }
  // 标记块内找同项目行（名字+路径）→ 原位更新
  for (let i = mStart + 1; i < mEnd; i++) {
    if (rowMatches(lines[i])) {
      lines[i] = row;
      writeText(registerPath, lines.join(eol));
      return true;
    }
  }
  // 块外的同项目行（人手写或旧格式残留）→ 内容以机器行为准迁入块内，块外行移除：
  // 避免同项目两行，也让旧格式升级一次后收敛（否则每次 touch 都当「未登记」补一次）
  for (let i = sepIdx + 1; i < lines.length; i++) {
    if (i > mStart && i < mEnd) continue;
    if (rowMatches(lines[i])) {
      lines.splice(i, 1);
      const end2 = lines.findIndex(l => l.includes('keep-one-memory:projects:end'));
      lines.splice(end2 === -1 ? lines.length : end2, 0, row);
      writeText(registerPath, lines.join(eol));
      return true;
    }
  }
  // 新项目 → 插进标记块内末尾
  lines.splice(mEnd, 0, row);
  writeText(registerPath, lines.join(eol));
  return true;
}

// 项目活跃时刷新全局登记册的「最近活跃」单元格（只动标记块内的行）；没登记过则补登记
export function touchActivity(proj) {
  const registerPath = path.join(GLOBAL_HOME, 'projects.md');
  if (!readText(registerPath)) return;
  // 活跃刷新是「尽力而为」的元数据：真实 home 下遇到临时目录项目直接跳过——
  // registerProject 在同样的条件下会硬拒（那是「新增一行」），这里只是刷新已有行，
  // 为一条本就不该存在的行抛错会把已经成功的 log/focus 带崩（RC-10）。
  if (!KOM_HOME_EXPLICIT && isTempPath(proj.root)) return;
  // 全局登记册是跨项目/跨 worktree 共享的元数据，且本函数是「尽力而为」：
  // 抢不到全局锁就跳过本轮（下一个写命令会再试），绝不在无锁下做读-改-写——
  // 否则同机多项目并发时，后写者会把先写者刚登记的行/活跃时间整表覆盖。
  const got = tryAcquireLock(GLOBAL_HOME, 'touch-activity');
  if (!got.ok) {
    if (got.error) reportCritical('全局登记册活跃刷新', got.error, '锁创建失败，本轮跳过');
    else debugDegraded('全局登记册活跃刷新', new Error('写锁被占，本轮跳过'));
    return;
  }
  try {
    const md = readText(registerPath);
    if (!md) return;
    const name = path.basename(proj.root);
    const lines = md.split(/\r?\n/);
    const eol = eolOf(md); // 行尾契约（F-06）
    const block = markerBlock(lines, 'keep-one-memory:projects:start', 'keep-one-memory:projects:end');
    if (block) {
      for (let i = block.start + 1; i < block.end; i++) {
        const cells = lines[i].split('|');
        // 名字+路径都相同才算本项目（同名不同路径的 worktree/clone 是并列行，不误更）。
        // 7 列 = 9 元素（首尾空串 + 7 列），活跃日期固定 cells[6]、技术栈在 cells[7]；
        // 旧 6 列 = 8 元素：就地升级补技术栈列并刷新日期，保留原有 remote/记忆目录/定位，
        // 不把日期写进定位列（F-04 的旧口径）。列数异常（含 | 劈列）的行不碰，落到下面
        // registerProject 整行重建修复。
        if ((cells[1] || '').trim() !== name || !samePath((cells[2] || '').trim(), proj.root)) continue;
        if (isSevenColRow(cells)) {
          cells[6] = ` ${todayStr()} `;
          if (!(cells[7] || '').trim()) cells[7] = ` ${projectStackCell(proj.memDir)} `;
          lines[i] = cells.join('|');
          writeTextQuiet(registerPath, lines.join(eol),
            e => reportCritical('全局登记册活跃刷新', e, '不影响本次记忆写入'));
          return;
        }
        if (cells.length === 8) {
          cells[6] = ` ${todayStr()} `;
          cells.splice(7, 0, ` ${projectStackCell(proj.memDir)} `);
          lines[i] = cells.join('|');
          upgradeHeaderIfLegacy(lines);
          writeTextQuiet(registerPath, lines.join(eol),
            e => reportCritical('全局登记册活跃刷新', e, '不影响本次记忆写入'));
          return;
        }
      }
    }
    try {
      if (registerProject(proj.root, proj.memDir)) info(`已补登记到全局 projects.md：${name}`);
    } catch (e) {
      warn(`全局登记册更新失败（${e.message}）——项目记忆已写入，本轮不受影响`);
    }
  } finally {
    got.handle.release();
  }
}

export function sanitizeRegisteredRemotes() {
  const file = path.join(GLOBAL_HOME, 'projects.md');
  lockForCommand(GLOBAL_HOME, 'doctor --fix-credentials');
  const before = readForRewrite(file);
  if (!before) return 0;
  const after = sanitizeProjectsRegistry(before);
  if (after === before) return 0;
  writeText(file, after);
  return inspectRegistry(before).rows.filter(r => r.credentialLeak).length;
}

// ---------- 退册（forget）—— init 自动登记的逆操作 ----------
// 只退册不删数据：项目记忆与 AGENTS.md 指针原地不动（对称于 unwire「只拆指针不删数据」）。
// 按项目名匹配（退册是清理动作：目录往往已不存在、路径不可考，名字是唯一查找键；
// worktree 并列登记的同名行一并退）、默认只动标记块内的行——块外是人手写的行，
// 机器不碰（registerProject 同一契约）。旧格式（无标记块时代）写入的行留在块外，
// 与手工行无法区分：块内没有而块外有同名行时，明示让用户 --force 确认
// （可能连手工登记行一并移除），不猜。--dir 退册不必 cd 进目录（清理测试/临时目录的误登记常用）。
// 名字之外的第二个查找键（RC-10）：同名多行（多个 worktree/clone，或同一批测试沙箱
// 都叫 `proj`）按名退册会连带删掉不该动的那几行。--path 指定**确切**的登记路径，
// 只删路径相同的行；与 --dir 同用时名字取 --dir、路径筛选取 --path。
function rootOf(raw) {
  let root = path.resolve(raw);
  const base = path.basename(root);
  if (base === '.keep-memory') root = path.dirname(root);
  else if (base === 'memory' && path.basename(path.dirname(root)) === 'docs') root = path.dirname(path.dirname(root));
  return root;
}

export function cmdForget(args) {
  const raw = args.options.dir;
  const rawPath = args.options.path;
  let root;
  if (raw || rawPath) {
    root = rootOf(raw || rawPath);
  } else {
    const found = findProject(CWD);
    if (!found) {
      throw envError('当前目录不是项目（未找到记忆层）；按名退册请用 kom forget --dir <项目根或记忆层目录>，按路径退册用 kom forget --path <登记路径>');
    }
    root = found.root;
  }
  let name = path.basename(root);
  // 路径筛选只认确切登记路径：不做前缀/包含匹配——退册是不可逆动作，宁可「没找到」
  const pathRoot = rawPath ? rootOf(rawPath) : null;
  const byPath = pathRoot ? (r) => samePath(r.root, pathRoot) : () => true;
  // 只给 --path 时**路径是唯一查找键**，不按名字筛：登记行里的名字是「登记当时的目录名」，
  // 与今天这条路径的 basename 可能不同（改了目录名、挂载点不同、测试沙箱），按名筛会漏掉
  // 本该删的那一行，反而让人以为「登记册里没有」。
  const byName = rawPath && !raw ? () => true : (r) => r.name === name;
  const registerPath = path.join(GLOBAL_HOME, 'projects.md');
  const md = readForRewrite(registerPath);
  if (!md) throw envError(`全局登记册不存在：${registerPath}（先 kom init --global）`);
  const life = inspectRegistry(md);
  const targets = life.rows.filter(byName).filter(byPath);
  // 文案用命中行的名字：只给 --path 时 basename 只是路径尾巴，不代表登记行名
  if (rawPath && !raw && targets.length === 1) name = targets[0].name;
  // 只给 --path 时的「没找到」文案必须指向路径——按名说「没有 twinA 的登记行」会误导
  const notFound = (rawPath && !raw)
    ? `登记册中没有路径 ${pathRoot} 的登记行（按路径精确匹配，不做前缀匹配）`
    : (raw && rawPath)
      ? `登记册中没有「${name}」且路径为 ${pathRoot} 的登记行（同用时按名与路径同时匹配）`
      : `登记册中没有「${name}」的登记行（${root}）`;
  const inside = targets.filter(r => r.inside);
  const outside = targets.filter(r => !r.inside);
  const force = !!args.flags.force;
  const dryRun = !!args.flags['dry-run'];
  const suffix = `${raw ? ` --dir ${raw}` : ''}${rawPath ? ` --path ${rawPath}` : ''}${force ? ' --force' : ''}`;
  const label = { active: '活跃', uninitialized: '存在未初始化', missing: '路径缺失', archived: '已归档' };

  if (dryRun) {
    info(`# 退册预演（不写盘）：${name}`);
    if (!targets.length) {
      info(notFound);
      return;
    }
    if (!life.hasBlock) warn('登记册没有机器标记块；实际退册会拒绝，请先手工修复标记块。');
    info(`块内 ${inside.length} 行 · 块外 ${outside.length} 行${outside.length && !force ? '（默认保留）' : ''}`);
    for (const r of targets) {
      info(`  L${r.line} [${r.inside ? '块内' : '块外'}] ${r.name} · ${label[r.status]} · ${r.root}`);
    }
    const removable = life.hasBlock ? (force ? targets.length : inside.length) : 0;
    info(`将移除 ${removable} 行${force && outside.length && life.hasBlock ? '（含块外）' : ''}`);
    if (outside.length && !force) info(`块外行默认保留；确认一并移除：kom forget --force${raw ? ` --dir ${raw}` : ''}`);
    info(life.hasBlock
      ? `确认执行：kom forget${suffix}`
      : '确认执行：先手工恢复 projects:start / projects:end 标记块，再重跑 kom forget --dry-run');
    return;
  }

  if (!life.hasBlock) {
    info(`登记册没有机器标记块，无从退册（块外手工登记的行请手工移除）：${registerPath}`);
    return;
  }
  lockForCommand(GLOBAL_HOME, 'forget');
  const current = readForRewrite(registerPath) || '';
  const currentLife = inspectRegistry(current);
  if (!currentLife.hasBlock) {
    info(`登记册没有机器标记块，无从退册（块外手工登记的行请手工移除）：${registerPath}`);
    return;
  }
  const currentTargets = currentLife.rows.filter(byName).filter(byPath);
  const currentInside = currentTargets.filter(r => r.inside);
  const currentOutside = currentTargets.filter(r => !r.inside);
  const remove = new Set(currentTargets.filter(r => force || r.inside).map(r => r.line - 1));
  if (!remove.size) {
    if (currentOutside.length) {
      warn(`「${name}」的 ${currentOutside.length} 行登记在标记块外（旧格式残留或手工登记，机器默认不碰）`);
      info(`确认连同块外行一并退册：kom forget --force${raw ? ` --dir ${raw}` : ''}`);
    } else {
      info(notFound);
    }
    return;
  }
  const lines = current.split(/\r?\n/);
  const kept = lines.filter((_, i) => !remove.has(i));
  writeText(registerPath, kept.join(eolOf(current)));
  ok(`已从全局登记册退册：${name}（移除 ${remove.size} 行${force ? '，含标记块外' : ''}）`);
  if (!force && currentOutside.length) {
    warn(`块外 ${currentOutside.length} 行仍保留；确认一并退册：kom forget --force${raw ? ` --dir ${raw}` : ''}`);
  }
  info('项目记忆与 AGENTS.md 指针未动；彻底退出可再跑 kom unwire --project（记忆数据仍保留）');
}
