// project.mjs — 项目层：记忆层发现 / 脚手架 / 项目根判定
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { CWD, exists, fail, info, writeText } from './base.mjs';

// 从 start 向上查找项目记忆目录（.keep-memory 优先，其次 docs/memory）
export function findProject(start) {
  let dir = path.resolve(start);
  while (true) {
    const dot = path.join(dir, '.keep-memory', 'INDEX.md');
    if (exists(dot)) return { root: dir, memDir: path.join(dir, '.keep-memory') };
    const docs = path.join(dir, 'docs', 'memory', 'INDEX.md');
    if (exists(docs)) return { root: dir, memDir: path.join(dir, 'docs', 'memory') };
    // git 仓库根是项目根的上限：嵌套仓库/独立子仓库不能向上继承外层记忆层。
    // 先查记忆层再查 .git，保证仓库根自己的记忆层仍能命中；非 git 目录维持原行为。
    if (exists(path.join(dir, '.git'))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// 复制模板目录（.md，跳过 _ 前缀文件如 _template.md），替换占位符，不覆盖已存在文件
export function scaffold(srcDir, destDir, vars) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith('_')) continue;
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      scaffold(src, dest, vars);
      continue;
    }
    if (!entry.name.endsWith('.md') && !entry.name.endsWith('.json')) continue;
    if (exists(dest)) continue;
    let content = fs.readFileSync(src, 'utf8');
    for (const [k, v] of Object.entries(vars)) {
      content = content.replaceAll(`{{${k}}}`, v);
    }
    writeText(dest, content);
    info(`创建 ${path.relative(CWD, dest) || dest}`);
  }
}

// 盘符大小写与工作区检出路径的书写差异不应拆成两行登记
export function samePath(a, b) {
  const norm = (p) => { try { return path.resolve(String(p || '')); } catch { return String(p || ''); } };
  const na = norm(a);
  const nb = norm(b);
  return na === nb || (process.platform === 'win32' && na.toLowerCase() === nb.toLowerCase());
}

// 受支持的记忆层位置。同一项目根只允许存在一层：两种位置都在自动发现范围内，
// 同时存在时按 .keep-memory 优先——另一层会永远读不到（init 因此拒绝同根双层）。
export const MEM_DIR_RELS = ['.keep-memory', 'docs/memory'];

// 同根「另一层」：有 INDEX.md 才算一层（空目录只是残留，不参与遮蔽）
export function shadowedMemDirs(root, activeMemDir) {
  return MEM_DIR_RELS
    .map(rel => path.resolve(root, rel))
    .filter(dir => !samePath(dir, activeMemDir) && exists(path.join(dir, 'INDEX.md')));
}

// 向上找「有记忆目录但没 INDEX.md」的孤儿层：区分「未初始化」与「锚文件被误删」
export function findOrphanMemDir(start) {
  let dir = path.resolve(start);
  while (true) {
    for (const d of ['.keep-memory', path.join('docs', 'memory')]) {
      const cand = path.join(dir, d);
      let isDir = false;
      try { isDir = fs.statSync(cand).isDirectory(); } catch { continue; }
      if (isDir && !exists(path.join(cand, 'INDEX.md'))) return cand;
    }
    // 与 findProject 同一边界：孤儿层也不能从嵌套仓库里越界向上认领
    if (exists(path.join(dir, '.git'))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function requireProject() {
  const proj = findProject(CWD);
  if (proj) return proj;
  const orphan = findOrphanMemDir(CWD);
  if (orphan) {
    fail(`发现记忆目录 ${orphan} 但缺 INDEX.md（锚文件可能被误删）：`
      + `跑 kom init 可从模板补回 INDEX（已有文件不覆盖）`);
  }
  fail('未找到项目记忆，请先在项目根执行 kom init');
}
