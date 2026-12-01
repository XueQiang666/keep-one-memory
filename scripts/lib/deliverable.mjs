// deliverable.mjs — 交付物白名单、目录清单与拷贝原语
// 从 doctor.mjs 下沉而来：host-write.mjs 需要「拷贝哪些文件」的同一份口径，而 host-write
// 不能反向 import doctor（doctor → wire → host-write 会成环）。doctor.mjs 保留再导出，
// 既有调用方（improve.mjs、自测组）不用改。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { readText } from './base.mjs';

// 只收交付物：docs/、README、.gitignore 等仓库文件不是 skill 运行时内容，
// 把它们算进差异会让每次新增文档都变成「安装已过期」的误报。
// config.defaults.json 例外收进来（B42）：它是运行时读的默认配置（grep 不到就等于装了旧版默认值），
// 拷贝安装点缺了或改了它，比对必须报差异，否则默认值漂移无声无息。
// package.json 同理（0.0.100）：dist/skill 要能独立跑，version()/drift/pending 都读它；
// 少了它，装在 dist 里的技能一跑 kom 就丢版本。
export const DELIVERABLE_DIRS = new Set(['scripts', 'references', 'templates']);
export const DELIVERABLE_FILE_RE = /^(?:SKILL\.md|config\.defaults\.json|package\.json|scripts\/.+\.mjs|references\/.+\.md|templates\/.+)$/;

export function isDeliverable(rel) {
  return DELIVERABLE_FILE_RE.test(rel);
}

// 目录清单：相对路径 → 内容哈希（前 12 位 md5）。
// 不可读的交付物必须显式上报（Q1-01）：静默漏计会让「拷贝过期 / 多余」的比对结果失真，
// 也会把「读不到」伪装成「内容一致」。调用方按 unreadable 计入失败。
export function dirManifest(root) {
  const man = new Map();
  const unreadable = [];
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const p = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!rel && !DELIVERABLE_DIRS.has(e.name)) continue;
        walk(p, r);
      } else if (e.isFile()) {
        if (!isDeliverable(r)) continue;
        const c = readText(p);
        if (c == null) { unreadable.push(r); continue; }
        man.set(r, createHash('md5').update(c).digest('hex').slice(0, 12));
      }
    }
  };
  walk(root, '');
  return { man, unreadable };
}

// 两份清单是否完全一致（含「都读得全」这一条）：读不全就不算一致，
// 否则「读不到」会被当成「没差异」放过去。
export function manifestsEqual(a, b) {
  if (!a || !b) return false;
  if (a.unreadable.length || b.unreadable.length) return false;
  if (a.man.size !== b.man.size) return false;
  for (const [rel, hash] of a.man) if (b.man.get(rel) !== hash) return false;
  return true;
}

// 交付物相对路径清单（POSIX 分隔符），顺序稳定，便于日志与断言。
export function listDeliverables(root) {
  const out = [];
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const p = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!rel && !DELIVERABLE_DIRS.has(e.name)) continue;
        walk(p, r);
      } else if (e.isFile() && isDeliverable(r)) out.push(r);
    }
  };
  walk(root, '');
  return out;
}

// 只把交付物铺到目标目录：宿主技能目录里多出来的仓库文件（docs、.git、测试样例）
// 既没用又会拖慢宿主扫描，148MB 的仓库更不能整目录复制。
export function copyDeliverables(src, dest) {
  const files = listDeliverables(src);
  for (const rel of files) {
    const from = path.join(src, ...rel.split('/'));
    const to = path.join(dest, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
  return files.length;
}
