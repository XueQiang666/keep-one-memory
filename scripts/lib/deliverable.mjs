// deliverable.mjs — 交付物白名单、目录清单与拷贝原语
// 从 doctor.mjs 下沉而来：host-write.mjs 需要「拷贝哪些文件」的同一份口径，而 host-write
// 不能反向 import doctor（doctor → wire → host-write 会成环）。doctor.mjs 保留再导出，
// 既有调用方（improve.mjs、自测组）不用改。

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { readText, removeTreeSafe, userError } from './base.mjs';
import { classifyOverwriteTarget } from './target-safety.mjs';

// 只收交付物：docs/、README、.gitignore 等仓库文件不是 skill 运行时内容，
// 把它们算进差异会让每次新增文档都变成「安装已过期」的误报。
// config.defaults.json 例外收进来（B42）：它是运行时读的默认配置（grep 不到就等于装了旧版默认值），
// 拷贝安装点缺了或改了它，比对必须报差异，否则默认值漂移无声无息。
// package.json 同理（0.0.100）：dist/skill 要能独立跑，version()/drift/pending 都读它；
// 少了它，装在 dist 里的技能一跑 kom 就丢版本。
// LICENSE 也收进来（R5）：SKILL.md 声明 license: MIT，稳定副本与构建产物要带许可原文，
// 否则「装的到底是哪份许可」无从对应；它原本是发布仓的显式补件，收进白名单后由同一份口径带出。
export const DELIVERABLE_DIRS = new Set(['scripts', 'references', 'templates']);
export const DELIVERABLE_FILE_RE = /^(?:SKILL\.md|LICENSE|config\.defaults\.json|package\.json|scripts\/.+\.mjs|references\/.+\.md|templates\/.+)$/;

// 开发与测试设施不进安装包。宿主装的是运行时，不是仓库的工地：
// 自测、基准、语法检查、质量记分、发布导出都是「维护这个仓库」才需要的工具，
// 使用者永远跑不到它们，却要跟着拷贝、跟着比对、跟着占磁盘。
// 用前缀判定而不是逐个列名：将来新增一个 selftest-*.mjs 会自动排除，
// 不会因为忘了登记而悄悄混进发布包（这条规则由自测组 195 守卫）。
export const DEV_ONLY_PREFIXES = [
  'scripts/selftests/',
  'scripts/selftest',
  'scripts/bench-gate.mjs',
  'scripts/bench-convert.mjs',
  'scripts/bench-continuity.mjs',
  'scripts/semantic-bench.mjs',
  'scripts/check.mjs',
  'scripts/check-actions.mjs',
  'scripts/quality-record.mjs',
  'scripts/wrapup-stats.mjs',
  'scripts/export-release.mjs',
  'scripts/release-prep.mjs',
  // 压测设施：bench（--from 语料评测）与 bloat（--bloat 候选膨胀）不随包；
  // scale / pairwise 有生产依赖（status 规模画像 / cross 聚类 / 全局并条），必须保留。
  'scripts/lib/bench.mjs',
  'scripts/lib/bloat.mjs',
];

export function isDevOnlyDeliverable(rel) {
  return DEV_ONLY_PREFIXES.some(p => rel === p || rel.startsWith(p));
}

export function isDeliverable(rel) {
  return DELIVERABLE_FILE_RE.test(rel) && !isDevOnlyDeliverable(rel);
}

// 目录清单：相对路径 → 内容哈希（前 12 位 md5）。
// 不可读的交付物必须显式上报（Q1-01）：静默漏计会让「拷贝过期 / 多余」的比对结果失真，
// 也会把「读不到」伪装成「内容一致」。调用方按 unreadable 计入失败。
export function dirManifest(root) {
  return scanDeliverables(root, { hash: true });
}

// 清单与拷贝共用一个遍历器：目录失败也必须是显式证据，不能伪装成空目录。
function scanDeliverables(root, { hash }) {
  const man = new Map();
  const files = [];
  const unreadable = [];
  const walk = (dir, rel) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch { unreadable.push(rel || '.'); return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const p = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!rel && !DELIVERABLE_DIRS.has(e.name)) continue;
        walk(p, r);
      } else if (e.isFile() && isDeliverable(r)) {
        files.push(r);
        if (!hash) continue;
        // 行尾归一（UG-08）：Windows 上拷出来的副本常是 CRLF、仓库是 LF，按原始字节算哈希
        // 会把「内容完全一致」报成上百处过期，并给出 install --repair 的噪声建议。
        // 只改哈希输入，不改文件本身——读改写路径（readForRewrite）仍保留原换行。
        const c = readText(p);
        if (c == null) unreadable.push(r);
        else man.set(r, createHash('md5').update(c.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12));
      }
    }
  };
  walk(root, '');
  return { man, files, unreadable };
}

// 交付物读取失败的唯一错误构造：目录遍历（doctor/构建）与单文件拷贝（install）
// 共用同一份截断与文案，避免两处各自拼一份、一处改一处漏。
export function deliverableReadError(root, unreadable, { dir = false } = {}) {
  const list = (unreadable || []).slice(0, 4).join('、');
  const tail = (unreadable || []).length > 4 ? ' …' : '';
  return new Error(`${dir ? '交付物目录无法完整读取' : '交付物无法完整读取'}：${root}（${list}${tail}）`);
}

export function assertReadableDeliverables(root) {
  const scan = dirManifest(root);
  if (scan.unreadable.length) throw deliverableReadError(root, scan.unreadable);
  return scan;
}

// 版本单点：SKILL.md frontmatter metadata.version 优先（仓库 AGENTS.md 规定的唯一来源），
// 回退 package.json；用于安装防降级与体检版本比对。
export function skillVersionOf(dir) {
  try {
    const md = readText(path.join(dir, 'SKILL.md'));
    const fm = (md || '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const m = fm && fm[1].match(/^\s{2}version:\s*["']?([^"'\s]+)["']?/m);
    if (m) return m[1];
  } catch { /* 回退 package.json */ }
  try {
    const pkg = JSON.parse(readText(path.join(dir, 'package.json')) || '{}');
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : null;
  } catch { return null; }
}

export function parseSemver(v) {
  const m = String(v || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// a > b → 1，a === b → 0，a < b → -1；任一不可解析返回 null。
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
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

// 清单差异（来源 a 对目标 b）：新增 / 改动 / 多余三类相对路径，顺序稳定。
function manifestDiff(a, b) {
  const changed = [], added = [], removed = [];
  for (const [rel, h] of a.man) {
    if (!b.man.has(rel)) added.push(rel);
    else if (b.man.get(rel) !== h) changed.push(rel);
  }
  for (const rel of b.man.keys()) if (!a.man.has(rel)) removed.push(rel);
  return { changed, added, removed, count: changed.length + added.length + removed.length };
}

// 来源与现有目标的只读比对——防降级护栏、修复预演、同版覆盖提示共用这一份口径。
// downgrade = 目标版本更高；sameVersionDiff = 版本相同但交付物内容不同（只对真实目录拷贝算，
// 链接型目标的内容就是它指向的本体）。任一侧版本读不出时两项都不判，交回原有护栏。
export function compareSkillCopies(source, target) {
  const srcVer = skillVersionOf(source);
  let lst = null;
  try { lst = fs.lstatSync(target); } catch { /* 不存在 */ }
  if (!lst) return { exists: false, srcVer, tgtVer: null, downgrade: false, sameVersionDiff: null };
  const tgtVer = skillVersionOf(target);
  const cmp = srcVer && tgtVer ? compareSemver(tgtVer, srcVer) : null;
  let sameVersionDiff = null;
  if (cmp === 0 && !lst.isSymbolicLink() && lst.isDirectory()) {
    const a = dirManifest(source);
    const b = dirManifest(target);
    if (!a.unreadable.length && !b.unreadable.length && !manifestsEqual(a, b)) sameVersionDiff = manifestDiff(a, b);
  }
  return { exists: true, srcVer, tgtVer, downgrade: cmp === 1, sameVersionDiff };
}

// 同版本、内容不同的覆盖提示。版本号在这里分不出先后（未发布修复不升版是常态），
// 所以不拦——把差异摆到明处，由操作者确认「以当前来源为准」是本意。正常自举每次都走这条路。
export function sameVersionNotice(target, cmp) {
  if (!cmp || !cmp.sameVersionDiff) return '';
  const d = cmp.sameVersionDiff;
  const sample = [...d.added, ...d.changed, ...d.removed].slice(0, 4).join('、');
  return `同版本 v${cmp.tgtVer} 但内容不同（${d.count} 处：${sample}${d.count > 4 ? ' …' : ''}）→ 以当前来源为准覆盖：${target}`;
}

// 交付物相对路径清单（POSIX 分隔符），顺序稳定，便于日志与断言。
export function listDeliverables(root) {
  const scan = scanDeliverables(root, { hash: false });
  if (scan.unreadable.length) throw deliverableReadError(root, scan.unreadable, { dir: true });
  return scan.files;
}

// 直接安装与控制台共用的目标保护：普通文件、用户目录和外站链接都不可覆盖。
// 分类策略单点在 target-safety.classifyOverwriteTarget；这里只负责把判定结果翻成 userError 文案。
function assertSkillCopyTarget(source, target, expectedIdentity = null, { allowIncomplete = false } = {}) {
  const cls = classifyOverwriteTarget(target, {
    source,
    expectedIdentity,
    allowIncomplete,
    fingerprint: (dir) => {
      const scan = dirManifest(dir);
      return { unreadable: scan.unreadable.length > 0, hasEntry: scan.man.has('scripts/kom.mjs') };
    },
  });
  if (cls.kind === 'absent') return null;
  if (cls.kind === 'own-link' || cls.kind === 'dir') return cls.stat;
  if (cls.kind === 'foreign-link') throw userError(`目标是指向其他目录的链接，拒绝覆盖：${target} → ${cls.real}`);
  if (cls.kind === 'file') throw userError(`技能路径被普通文件占用，拒绝覆盖：${target}`);
  if (cls.kind === 'unreadable') throw userError(`目标拷贝存在不可读内容，拒绝覆盖：${target}`);
  // build 重建自身损坏的 dist 时允许缺 scripts/kom.mjs；install 仍要求完整指纹。
  if (cls.kind === 'not-kom') throw userError(`目标目录不是 keep-one-memory 的拷贝，拒绝覆盖：${target}`);
  if (cls.kind === 'identity-mismatch') throw userError(`拷贝目标在预演后被外部创建或替换，拒绝覆盖：${target}`);
  throw userError(`目标状态无法识别（${cls.kind}），拒绝覆盖：${target}`);
}

// 换入前清扫阈值：必须明显大于一次构建的耗时（暂存拷贝 + 清单校验），避免误删并行构建的在途暂存；
// 又远小于「一周残留」的堆积节奏，让历史旧副本备份在下一次构建即被回收。取 10 分钟。
const STAGING_SWEEP_MIN_AGE_MS = 10 * 60 * 1000;

// 换入前清扫同目录下过期的旧副本备份（`.<name>-staging-*.old`）与残留暂存目录：
// 只匹配命名前缀、年龄超过阈值才动；类型与时间一律 lstat（不跟随链接，链接按链接自身判定）；
// 残留暂存只清真实目录（`.old` 侧可为链接：覆盖自有链接时备份就是被改名的旧链接）；
// 删除一律走安全删除原语（不跟随链接）；单个失败尽力而为、不阻断本次换入，但把未清理项返回给调用方提示。
// 计龄口径：`.old` 备份由旧副本改名而来（改名不刷新目录 mtime），按自身 mtime 计龄；10 分钟阈值只保护
// 在途暂存目录（正在拷贝的暂存目录很新），保护不了并发对端处于换入窗口的备份（已登记不改）。
function sweepStaleStaging(dir, baseName, removeTree) {
  const prefix = `.${baseName}-staging-`;
  const failed = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return failed; }
  const now = Date.now();
  for (const ent of entries) {
    const name = ent.name;
    if (!name.startsWith(prefix)) continue;
    const isOldBackup = name.endsWith('.old');
    // 非 .old 的暂存目录若存在同名 .old 配对（`<name>.old`），说明是一对、由 .old 侧按年龄回收，跳过；
    // 只有「无 .old 配对」的残留暂存才按年龄清。
    if (!isOldBackup && fs.existsSync(path.join(dir, `${name}.old`))) continue;
    const full = path.join(dir, name);
    let st;
    try { st = fs.lstatSync(full); } catch { continue; }
    if (!isOldBackup && !st.isDirectory()) continue;
    if (now - st.mtimeMs <= STAGING_SWEEP_MIN_AGE_MS) continue;
    try { removeTree(full); } catch { failed.push(name); }
  }
  return failed;
}

// 同文件系统暂存 → 校验 → 换入。暂存或换入失败时旧副本保持原状；成功后才清理备份。
export function copyDeliverablesAtomically(source, target, opts = {}) {
  assertReadableDeliverables(source);
  assertSkillCopyTarget(source, target, opts.expectedIdentity, { allowIncomplete: opts.allowIncomplete === true });
  // 防降级只看版本串；版本相同的先后由调用方的 sameVersionNotice 摆到明处，这里不拦。
  const cmp = compareSkillCopies(source, target);
  if (!opts.force && cmp.downgrade) {
    throw userError(`目标位置已有更高版本，拒绝覆盖（防降级）：${target}（v${cmp.tgtVer}）> 当前来源（v${cmp.srcVer}）\n`
      + '  确需回退到旧版请显式加 --force；不强制则保留目标不动');
  }
  // 可注入删除器：缺省为安全删除原语；仅供自测构造「删不掉」场景，不新增环境变量或命令行开关。
  const removeTree = typeof opts.removeTree === 'function' ? opts.removeTree : removeTreeSafe;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // 换入前清扫同目录里过期的旧副本备份与残留暂存（只动命名前缀匹配且足够老者，保护并行构建在途暂存）。
  // 清扫自身失败不阻断换入，但必须可见（口径同旧副本备份清理失败提示：stdout 保持可解析，走 stderr）。
  const sweepFailed = sweepStaleStaging(path.dirname(target), path.basename(target), removeTree);
  if (sweepFailed.length) {
    process.stderr.write(`! 换入前清扫旧暂存未完成（${sweepFailed.length} 项）：${sweepFailed.join('、')}；新副本照常换入，下次构建会再试\n`);
  }
  const stage = fs.mkdtempSync(path.join(path.dirname(target), `.${path.basename(target)}-staging-`));
  const backup = `${stage}.old`;
  let movedOld = false;
  let installed = false;
  try {
    copyDeliverables(source, stage);
    const src = dirManifest(source);
    if (!manifestsEqual(src, dirManifest(stage))) throw new Error(`暂存拷贝校验失败：${target}`);
    // 暂存期间目标可能被替换，换入前必须重新过同一道所有权与身份检查。
    const hadTarget = !!assertSkillCopyTarget(source, target, opts.expectedIdentity, { allowIncomplete: opts.allowIncomplete === true });
    if (hadTarget) {
      fs.renameSync(target, backup);
      movedOld = true;
    }
    try {
      fs.renameSync(stage, target);
      installed = true;
    } catch (err) {
      if (movedOld) {
        try { fs.renameSync(backup, target); movedOld = false; }
        catch (restoreErr) { err.message += `；恢复旧副本失败，保留在 ${backup}：${restoreErr.message}`; }
      }
      throw err;
    }
  } finally {
    // backup 在覆盖自有链接时是「改名而来的旧链接本身」：普通 rmSync(recursive) 在 Windows 会穿透
    // junction 清空链接目标；removeTree（缺省 removeTreeSafe）对链接只拆链接，对目录也不跟随内部链接。
    try { removeTree(stage); } catch { /* 尽力清理 */ }
    if (installed && movedOld) {
      try { removeTree(backup); }
      catch (e) {
        // 新副本已生效，旧副本备份删不掉只占磁盘：不再静默——走 stderr 提示（stdout 须保持可解析，
        // 口径同锁门闩残留提示），并说明下次构建会自动清扫过期的 .old 备份。
        process.stderr.write(`! 技能拷贝旧副本备份未能清理（${(e && e.message) || e}）：${backup}；新副本已生效，下次构建会自动清扫过期的 .old 备份\n`);
      }
    }
  }
  return target;
}

// 只把交付物铺到目标目录：宿主技能目录里多出来的仓库文件（docs、.git、测试样例）
// 既没用又会拖慢宿主扫描，148MB 的仓库更不能整目录复制。
function copyDeliverables(src, dest) {
  const files = listDeliverables(src);
  for (const rel of files) {
    const from = path.join(src, ...rel.split('/'));
    const to = path.join(dest, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
  return files.length;
}
