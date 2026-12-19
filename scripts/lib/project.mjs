// project.mjs — 项目层：记忆层发现 / 脚手架 / 项目根判定
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, envError, exists, info, writeText } from './base.mjs';
import { lowerPath } from './platform.mjs';

// 受支持的记忆层位置（唯一定义）：发现 / 孤儿检测 / init --dir / 姊妹工作区都从这里取。
// 同一项目根只允许存在一层：两种位置都在自动发现范围内，同时存在时按 .keep-memory 优先——
// 另一层会永远读不到（init 因此拒绝同根双层）。
export const MEM_DIR_RELS = ['.keep-memory', 'docs/memory'];

// 记忆层相对仓库根的前缀（含结尾斜杠，如 `.keep-memory/` / `docs/memory/`）。
// search 的 label、hits 的冷判定、lifecycle 的展示账比对共用这一处——记忆层位置可换，
// 前缀不能各写一份（CR-2）。
export function memRelPrefix(proj) {
  return `${path.relative(proj.root, proj.memDir).split(path.sep).join('/') || '.'}/`;
}

function realPathAllowMissing(target) {
  const suffix = [];
  let cur = path.resolve(target);
  while (true) {
    try { return path.join(fs.realpathSync(cur), ...suffix.reverse()); }
    catch (e) {
      if (e.code !== 'ENOENT') throw e;
      // 悬空链接无法证明目标仍在项目内，必须 fail closed，不能按“不存在”放行。
      let st = null;
      try { st = fs.lstatSync(cur); } catch (lerr) { if (lerr.code !== 'ENOENT') throw lerr; }
      if (st && st.isSymbolicLink()) throw e;
      const parent = path.dirname(cur);
      if (parent === cur) throw e;
      suffix.push(path.basename(cur));
      cur = parent;
    }
  }
}

// 项目层只允许落在项目根内；链接/junction 也必须解析到项目内。
export function assertMemDirInsideRoot(root, memDir) {
  let rootReal;
  let memReal;
  try {
    rootReal = fs.realpathSync(root);
    memReal = realPathAllowMissing(memDir);
  } catch (e) {
    throw envError(`无法校验记忆层路径边界：${memDir}\n  ${e.message}\n  请修复链接或把记忆目录迁回项目内后重试`, { cause: e });
  }
  const rel = path.relative(rootReal, memReal);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw envError(`拒绝项目外记忆层：${memDir} → ${memReal}（项目根 ${rootReal}）\n`
      + '  kom 不支持项目外记忆层；请把记忆目录迁回项目内的 .keep-memory 或 docs/memory 后重试');
  }
  return true;
}

// 从 start 向上查找项目记忆目录（.keep-memory 优先，其次 docs/memory）
export function findProject(start) {
  let dir = path.resolve(start);
  while (true) {
    for (const rel of MEM_DIR_RELS) {
      const memDir = path.join(dir, rel);
      if (exists(path.join(memDir, 'INDEX.md'))) {
        assertMemDirInsideRoot(dir, memDir);
        return { root: dir, memDir };
      }
    }
    // git 仓库根是项目根的上限：嵌套仓库/独立子仓库不能向上继承外层记忆层。
    // 先查记忆层再查 .git，保证仓库根自己的记忆层仍能命中；非 git 目录维持原行为。
    if (exists(path.join(dir, '.git'))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// 复制模板目录（.md，跳过 _ 前缀文件如 _template.md），替换占位符，不覆盖已存在文件。
// 返回本次实际创建的文件路径：已有层用它报告「补齐」数量，重复 init 仍为 0 个。
// opts.quiet：不打印「创建 …」。压测/评测的 stdout 必须是纯 JSON，脚手架不能插话
export function scaffold(srcDir, destDir, vars, created = [], opts = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith('_')) continue;
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      scaffold(src, dest, vars, created, opts);
      continue;
    }
    if (!entry.name.endsWith('.md') && !entry.name.endsWith('.json')) continue;
    if (exists(dest)) continue;
    let content = fs.readFileSync(src, 'utf8');
    for (const [k, v] of Object.entries(vars)) {
      content = content.replaceAll(`{{${k}}}`, v);
    }
    writeText(dest, content);
    created.push(dest);
    if (!opts.quiet) info(`创建 ${path.relative(CWD, dest) || dest}`);
  }
  return created;
}

// 盘符大小写与工作区检出路径的书写差异不应拆成两行登记
export function samePath(a, b) {
  if (!a || !b) return false;
  const norm = (p) => { try { return path.resolve(String(p)); } catch { return String(p); } };
  const na = norm(a);
  const nb = norm(b);
  return na === nb || lowerPath(na) === lowerPath(nb);
}

export function realPathInside(root, target) {
  try {
    const rel = path.relative(fs.realpathSync(root), fs.realpathSync(target));
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch { return false; }
}

// 同根「另一层」：有 INDEX.md 才算一层（空目录只是残留，不参与遮蔽）
export function shadowedMemDirs(root, activeMemDir) {
  return MEM_DIR_RELS
    .map(rel => path.resolve(root, rel))
    .filter(dir => !samePath(dir, activeMemDir) && exists(path.join(dir, 'INDEX.md')));
}

// 目录里是否已有文件（递归）：空目录只是残留，不构成需要保护的数据
export function memDirHasFiles(dir) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (memDirHasFiles(path.join(dir, e.name))) return true;
    } else if (e.isFile()) return true;
  }
  return false;
}

// 同根「另一处缺 INDEX 且已有文件」的残留层：显式 --dir 不能跨它另建遮蔽层
export function orphanMemDirs(root, activeMemDir) {
  return MEM_DIR_RELS
    .map(rel => path.resolve(root, rel))
    .filter(dir => !samePath(dir, activeMemDir)
      && !exists(path.join(dir, 'INDEX.md'))
      && memDirHasFiles(dir));
}

// 向上查找可作为恢复目标的孤儿层（与 findProject 同一 .git 边界）：
// 恰好一处带文件 → 返回它；两处以上带文件 → all 供调用方点名并拒绝自动选择；
// 全是空目录时仅当恰好一处才采用（旧 init 的残留，恢复不丢数据）。
export function findOrphanMemProject(start) {
  let dir = path.resolve(start);
  const candidates = [];
  while (true) {
    for (const rel of MEM_DIR_RELS) {
      const cand = path.join(dir, rel);
      let isDir = false;
      try { isDir = fs.statSync(cand).isDirectory(); } catch { continue; }
      if (!isDir || exists(path.join(cand, 'INDEX.md'))) continue;
      assertMemDirInsideRoot(dir, cand);
      candidates.push({ root: dir, memDir: cand, hasFiles: memDirHasFiles(cand) });
    }
    if (exists(path.join(dir, '.git'))) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const withFiles = candidates.filter(c => c.hasFiles);
  // 多处带文件：返回候选让调用方点名并拒绝自动选择，不能静默挑一处
  if (withFiles.length > 1) return { root: withFiles[0].root, memDir: withFiles[0].memDir, all: withFiles };
  if (withFiles.length === 1) return { root: withFiles[0].root, memDir: withFiles[0].memDir, all: withFiles };
  if (candidates.length === 1) return { root: candidates[0].root, memDir: candidates[0].memDir, all: [] };
  return null;
}

// 向上找「有记忆目录但没 INDEX.md」的孤儿层：与 init 共用同一选择器，
// 体检提示、requireProject 报错和实际恢复目标必须指向同一层。
export function findOrphanMemDir(start) {
  const found = findOrphanMemProject(start);
  return found ? found.memDir : null;
}

// start 缺省取进程启动目录；hook 进程的 cwd 不可靠，由调用方传入事件里的项目根
export function requireProject(start) {
  const base = start || CWD;
  const proj = findProject(base);
  if (proj) return proj;
  const orphan = findOrphanMemDir(base);
  if (orphan) {
    throw envError(`发现记忆目录 ${orphan} 但缺 INDEX.md（锚文件可能被误删）：\n`
      + '  跑 kom init 会在原位置补回 INDEX（已有文件不覆盖）；多层残留时 init 会先要求合并');
  }
  throw envError('未找到项目记忆，请先在项目根执行 kom init');
}
