// memory.mjs — 记忆层状态：MEMVER 指纹 / last-read / 写者登记 / 并行检测
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { CWD, GLOBAL_HOME, WRITE_EPOCH, envError, exists, invariantError, pidAlive, readText, todayStr, warn, writeTextQuiet } from './base.mjs';
import { readOnlyMode } from './args.mjs';
import { gitBranch, gitRun } from './git.mjs';
import { tryAcquireLock, withBestEffortLock } from './lock.mjs';
import { SECTION_CURRENT_FOCUS_RE, firstOpenItem } from './markdown.mjs';
import { debugDegraded, reportCritical } from './diagnostics.mjs';
import { ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE, LOG_ARCHIVE_DIR } from './paths.mjs';
import { lowerPath } from './platform.mjs';
import { assertMemDirInsideRoot, findProject, samePath } from './project.mjs';

// 记忆层指纹（MEMVER）：memDir 下共享工作状态的（相对路径+内容哈希）汇总哈希 + 最近修改时刻。
// 用内容而不是 mtime：云盘同步落地会改 mtime，用 mtime 会把「同步到了」误判成「并行写入」。
// 不计入：点文件（机械状态）、local/（个人层）、归档（open-loops/decisions 归档与 log/archive）——
// 归档是只增不改的历史，不是 CAS 依据；把它们算进指纹会让一次 tidy 的归档写放大成整层重算，
// 并随归档体积线性变慢。指纹语义 = 「共享工作状态是否被动过」。
// 单进程内按 WRITE_EPOCH 复用：一次命令里连续读指纹（assertVersion/freshVerNote/noteVer）
// 只真正遍历一次，共享层写入后才失效重算；机械状态写不推进纪元。
const memCache = new Map(); // memDir -> { epoch, sig, value }

// 轻量目录签名（CR-008）：只 stat 不进内容哈希。外部编辑器/另一台机器在两次命令之间改文件时，
// 目录项、mtime 或体积会变；签名不等就丢弃缓存重算，避免「控制和写前 CAS 用旧指纹」。
// 与 memVersion 共用同一套排除规则：点文件、local/、归档（含日志归档）不进签名。
function memSignature(proj) {
  const hash = createHash('md5');
  const skipRootFiles = new Set([ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE]);
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch {
      hash.update(`${rel || '.'}|UNREADABLE_DIR\n`);
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (rel === '' && e.isDirectory() && e.name === 'local') continue;
      if (rel === '' && e.isFile() && skipRootFiles.has(e.name)) continue;
      if (rel === 'log' && e.isDirectory() && e.name === LOG_ARCHIVE_DIR) continue;
      const p = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        hash.update(`${r}|DIR\n`);
        walk(p, r);
      } else if (e.isSymbolicLink()) {
        try {
          hash.update(`${r}|LINK:${fs.readlinkSync(p)}\n`);
        } catch {
          hash.update(`${r}|UNREADABLE_LINK\n`);
        }
      } else if (e.isFile()) {
        try {
          const st = fs.statSync(p);
          hash.update(`${r}|${st.size}|${Math.round(st.mtimeMs)}\n`);
        } catch {
          hash.update(`${r}|UNREADABLE_STAT\n`);
        }
      }
    }
  };
  walk(proj.memDir, '');
  return hash.digest('hex').slice(0, 12);
}

// F-21：指纹取归一化内容（剥 BOM、CRLF/CR → LF）。autocrlf 重检出或编辑器批量转换行尾
// 不应被误判成并行写入；真实内容变化仍会推进指纹。读侧写侧共用这一个哈希点。
function normalizeForHash(s) {
  return s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

// fresh：绕过进程内缓存强制重算。压测要测「写命令真实付多少」，缓存命中会把成本测成 0。
export function memVersion(proj, { fresh = false } = {}) {
  const cacheKey = path.resolve(proj.memDir);
  const sig = memSignature(proj);
  const cached = memCache.get(cacheKey);
  if (!fresh && cached && cached.epoch === WRITE_EPOCH && cached.sig === sig) return cached.value;
  let hash = createHash('md5');
  let latestMs = 0;
  // 不可读文件不能从指纹里静默消失（Q1-02）：否则外部改动后 cur.ver 不变、assertVersion 放行。
  // 处理：把「不可读」本身编进指纹（可读性变化 → 指纹变化），并把清单带出去供写前拒写与回显。
  const unreadable = [];
  const links = [];
  const slices = {};
  let files = 0, bytes = 0;
  const skipRootFiles = new Set([ARCHIVE_FILE, DECISIONS_ARCHIVE_FILE]);
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch {
      const label = rel || '.';
      unreadable.push(label);
      hash.update(`${label}|UNREADABLE_DIR\n`);
      return;
    }
    // 按名排序：readdir 顺序无保证（NTFS 通常有序但不可依赖），
    // 同内容不同创建顺序的目录必须得到同一指纹，云盘重落地后才不误报并行写入
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (rel === '' && e.isDirectory() && e.name === 'local') continue; // 个人层不入指纹
      if (rel === '' && e.isFile() && skipRootFiles.has(e.name)) continue; // 归档历史不入指纹
      if (rel === 'log' && e.isDirectory() && e.name === LOG_ARCHIVE_DIR) continue; // 日志归档同
      const p = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (e.isSymbolicLink()) {
        try {
          const target = fs.readlinkSync(p);
          links.push(r);
          hash.update(`${r}|LINK:${target}\n`);
        } catch {
          unreadable.push(r);
          hash.update(`${r}|UNREADABLE_LINK\n`);
        }
      } else if (e.isFile()) {
        const content = readText(p);
        if (content == null) {
          if (fs.existsSync(p)) { unreadable.push(r); hash.update(`${r}|UNREADABLE\n`); }
          continue;
        }
        const ch = createHash('md5').update(normalizeForHash(content)).digest('hex').slice(0, 12);
        hash.update(`${r}|${ch}\n`);
        slices[r] = ch;
        files++;
        bytes += Buffer.byteLength(content, 'utf8');
        let st;
        try { st = fs.statSync(p); } catch { continue; }
        if (st.mtimeMs > latestMs) latestMs = st.mtimeMs;
      }
    }
  };
  walk(proj.memDir, '');
  let value = { ver: '-', latest: '（空）', unreadable, links, files, bytes, slices };
  if (latestMs || unreadable.length || links.length) {
    const d = new Date(latestMs);
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const latest = latestMs ? (todayStr(d) === todayStr() ? hhmm : `${todayStr(d).slice(5)} ${hhmm}`) : '（不可读）';
    value = { ver: hash.digest('hex').slice(0, 8), latest, unreadable, links, files, bytes, slices };
  }
  memCache.set(cacheKey, { epoch: WRITE_EPOCH, sig, value });
  return value;
}

// 写后回显新指纹：agent 链式写（log --focus → batch start → done）直接取用，免折返一次 memver
export function freshVerNote(proj) {
  const mv = memVersion(proj);
  return mv.ver === '-' ? '' : `（MEMVER ${mv.ver}）`;
}

// ---------- last-read 指纹（--if-ver 缺省化的落点）----------
// 读命令（recall/status/memver/search）落当前 MEMVER，写命令成功后自续新指纹；
// 写命令不带显式 --if-ver 时用它做缺省对账。点文件不入指纹（memVersion 跳过）、不入 git
// （ensureLocalIgnored / doctor 排除行），换机 clone 后缺失 = 首写放行（fail-open，与今天等价）。
// 带 host：云盘同步回灌时，他机的「写后自续」会把 lastver 指纹喂平（指纹比对拦不住），
// 缺省对账对「非本机落盘的 lastver」直接拒写（assertVersionForWrite，F-03）——重读即自愈。
// 边界（如实声明）：同机双会话双活时后写者仍会被先写者的「自续」喂饱（同 host）——
// 缺省对账主拦「读取与写入之间被人工直改 / 编辑器直接编辑 / 另一台机器同步落地插入改动」；
// 同机并行在场另靠并行提示 + 显式 --if-ver。
export const LASTVER_FILE = '.kom-lastver.json';

export function readLastVer(proj) {
  const raw = readText(path.join(proj.memDir, LASTVER_FILE));
  if (!raw) return null;
  try {
    const w = JSON.parse(raw);
    return typeof w.ver === 'string' && w.ver && w.ver !== '-' ? w.ver : null;
  } catch { return null; }
}

// lastver 全量信息（ver / branch / host 一次解析）；无记录或坏档返回 null
export function readLastVerInfo(proj) {
  const raw = readText(path.join(proj.memDir, LASTVER_FILE));
  if (!raw) return null;
  try {
    const w = JSON.parse(raw);
    if (!w || typeof w.ver !== 'string' || !w.ver || w.ver === '-') return null;
    // ts/kind/cmd 一并给出：doctor 的「读侧断电」只能靠这条记账判断，而注入内容不落会话存档。
    // fmt/readTs：读侧时间独立成字段——lastver 是单槽，写命令会把 kind 覆盖成 write，
    // 若读侧状态只能从 kind 推断，一条 log 就能把「读侧从没跑过」洗成没跑过。
    // readTs 为 null = 状态未知（旧档最后一次事件是写，读记录早被覆盖，不能断言没读过）。
    return {
      ver: w.ver,
      // 分片哈希（相对路径 → 单文件内容哈希）：写前对账按改写范围比对时用；
      // 旧档没有该字段返回 null，调用方回退整层对账。
      slices: (w.slices && typeof w.slices === 'object' && !Array.isArray(w.slices))
        ? Object.fromEntries(Object.entries(w.slices)
          .filter(([k, v]) => typeof k === 'string' && k && typeof v === 'string' && v))
        : null,
      branch: typeof w.branch === 'string' ? w.branch : null,
      host: typeof w.host === 'string' ? w.host : null,
      ts: Number(w.ts) || 0,
      kind: typeof w.kind === 'string' ? w.kind : null,
      cmd: typeof w.cmd === 'string' ? w.cmd : null,
      fmt: Number(w.fmt) || 0,
      readTs: Object.prototype.hasOwnProperty.call(w, 'readTs')
        ? (w.readTs === null ? null : Number(w.readTs) || 0)
        : null,
      readCmd: typeof w.readCmd === 'string' ? w.readCmd : null,
      // 只由 boot 写：会话中途的 recall 会刷新 readTs，拿它当「本场开场」会误报收尾。
      bootTs: Object.prototype.hasOwnProperty.call(w, 'bootTs')
        ? (w.bootTs === null ? null : Number(w.bootTs) || 0)
        : null,
      // 按会话记的开场（CR-5）：多编辑器交错开场时 capture 用自己的起点判「本场动没动过记忆」。
      boots: (w.boots && typeof w.boots === 'object' && !Array.isArray(w.boots))
        ? Object.fromEntries(Object.entries(w.boots)
          .filter(([k, v]) => typeof k === 'string' && k && Number.isFinite(Number(v)))
          .map(([k, v]) => [k, Number(v)]))
        : {},
      bootEntries: (w.bootEntries && typeof w.bootEntries === 'object' && !Array.isArray(w.bootEntries))
        ? Object.fromEntries(Object.entries(w.bootEntries)
          .filter(([k, v]) => typeof k === 'string' && k && typeof v === 'string' && v)
          .map(([k, v]) => [k, v]))
        : {},
    };
  } catch { return null; }
}

// 上次读侧落盘时的分支（旧版 lastver 无 branch 字段 → null，切分支提示静默跳过）
export function readLastBranch(proj) {
  const info = readLastVerInfo(proj);
  return info ? info.branch : null;
}

// 开场读通道只认 recall / boot：memver、status、search、reflect 也落 kind='read'，
// 但它们是会话中途的按需调用——刷掉 readTs 会让「开场从没跑过」和「N 天没跑」永远不报警。
export const CHANNEL_READ_CMDS = ['recall', 'boot'];

// 落指纹（读侧记录 / 写侧自续共用）。尽力而为：记不上就退化为「无缺省校验」，不阻塞主流程。
// 带上当时分支：指纹变了先问「是不是切过分支」——检出导致的记忆层变化不该按并行写入排障。
// 带上主机名：云盘回灌后，非本机落盘的 lastver 在缺省对账里直接拒写（F-03）
export const BOOTS_CAP = 8;
// lastver 落盘的改写范围分片：接力棒（focus / log --focus）与当日日志（不带 --focus 的 log 只追加它）。
// 当日日志按「今天」取：跨午夜后读侧记录里没有新一天的分片，那一条写入自动回退整层对账。
export const LOOPS_SLICE = 'open-loops.md';
export const logSliceTarget = () => `log/${todayStr()}.md`;
const sliceTargets = () => [LOOPS_SLICE, logSliceTarget()];
// 「读的时候这个文件还不存在」的记号：当天第一条日志写入前文件尚未创建，
// 不记下来就分不清「读后不存在、现在也不存在」和「读后被别人建出来了」。
const SLICE_ABSENT = 'absent';
const isSliceAbsent = (v) => v === SLICE_ABSENT;

export function noteVer(proj, kind, cmd, extra = {}) {
  const reportFail = (e) => reportCritical('读侧指纹记录', e, '缺省写前对账将退化；修好路径后读一次即可自愈');
  try {
    const mv = memVersion(proj);
    if (mv.ver === '-') return;
    const ts = Date.now();
    withBestEffortLock(proj.memDir, 'lastver', () => {
      const prev = readLastVerInfo(proj);
      // 写命令只续写自己改过的分片：没碰的文件沿用读时的记录。否则一次按范围的放行会把别处的改动
      // 「喂平」——他机同步改了接力棒 → 本机 log --note 放行 → 紧接着的 log --focus 也放行，对方的焦点被静默盖掉。
      // extra.wrote 没给（批次 / 发布 / 瘦身 / 参数写入走的是整层对账）时照旧全量取当前值。
      const wrote = kind === 'write' && Array.isArray(extra.wrote) ? new Set(extra.wrote) : null;
      const slices = {};
      for (const f of sliceTargets()) {
        const cur = typeof mv.slices?.[f] === 'string' ? mv.slices[f] : SLICE_ABSENT;
        const kept = wrote && !wrote.has(f) && typeof prev?.slices?.[f] === 'string' ? prev.slices[f] : null;
        slices[f] = kept ?? cur;
      }
      const rec = { ver: mv.ver, slices, ts, pid: process.pid, kind, cmd, branch: gitBranch(proj.root), host: os.hostname() };
      // 读侧时间单独记：写命令会覆盖整份 lastver（单槽），读侧活跃度不能跟着被刷掉。
      // 三种来源：新档直接带；旧档最后一次事件是开场读 → 用那次的 ts；其余旧档 → 未知（null）。
      // 「未知」必须原样传下去：把「不知道」当成「没读过」会当场冤枉老用户。
      const channelRead = kind === 'read' && CHANNEL_READ_CMDS.includes(cmd);
      if (channelRead) {
        rec.fmt = 2;
        rec.readTs = ts;
        rec.readCmd = cmd;
      } else if (prev && prev.fmt === 2) {
        rec.fmt = 2;
        rec.readTs = prev.readTs;
        rec.readCmd = prev.readCmd;
      } else if (prev && CHANNEL_READ_CMDS.includes(prev.cmd)) {
        rec.fmt = 2;
        rec.readTs = Number(prev.ts) || 0;
        rec.readCmd = prev.cmd;
      } else {
        rec.fmt = 2;
        rec.readTs = prev ? null : 0; // 无档 = 确认没跑过开场读；旧档被写覆盖 = 不知道
        rec.readCmd = null;
      }
      // 本场开场时间只认 boot：recall 可能在任何时候跑，不能当作会话起点
      const prevBoot = prev && Object.prototype.hasOwnProperty.call(prev, 'bootTs') ? prev.bootTs : null;
      const boots = prev ? { ...prev.boots } : {};
      const bootEntries = prev ? { ...prev.bootEntries } : {};
      if (kind === 'read' && cmd === 'boot') {
        rec.bootTs = ts;
        // 带 session_id 的 boot 额外记一条按会话的开场：bootTs 单槽会被后开场的宿主覆盖（CR-5）。
        const sid = String(extra.session || '').trim();
        if (sid) {
          boots[sid] = ts;
          bootEntries[sid] = String(extra.entry || '').trim() || 'unknown';
          const oldest = Object.keys(boots).sort((a, b) => boots[a] - boots[b]);
          while (oldest.length > BOOTS_CAP) {
            const old = oldest.shift();
            delete boots[old];
            delete bootEntries[old];
          }
        }
      } else if (prevBoot != null) rec.bootTs = prevBoot;
      if (Object.keys(boots).length) rec.boots = boots;
      if (Object.keys(bootEntries).length) rec.bootEntries = bootEntries;
      writeTextQuiet(path.join(proj.memDir, LASTVER_FILE), JSON.stringify(rec), reportFail);
    }, {
      waitMs: 3000,
      onSkip: () => debugDegraded('读侧指纹记录（写锁被占）', new Error('本轮跳过落盘')),
      onError: reportFail,
    });
  } catch (e) { reportFail(e); }
}

// 并行会话疑似在跑：① 另一个 kom 进程 PARALLEL_WINDOW_MIN 分钟内写过焦点且仍存活（同机最强信号，
// 比锁文件安全：会话猝死进程即死，不留死锁）；② 跨机器/写者不可判时，退回启发式——
// 接力棒刚刷新 + 焦点是「执行 …」在途形态（batch start 的产物）。
export const PARALLEL_WINDOW_MIN = 10;
export const WRITER_FILE = '.kom-writer.json';

// ---------- 跨工作区在场（git worktree）----------
// 每个 worktree 的 .kom-writer.json 是工作区局部的：B 刚在写焦点时 A 的 recall 探不到。
// 仓库身份用 git common dir（同一仓库的所有 worktree 共享）的哈希，登记中心放全局层
// run/<repoId>.json；只认同主机——全局层可能随云盘同步，别的机器上的 PID 判断在本机无意义。
export const RUN_TTL_MIN = 24 * 60;

// 常见仓库形态直接读文件系统得 common dir，省一个 git 子进程；非常见形态（环境变量改写、
// submodule、无 .git 的父仓库等）返回 null 交回 git rev-parse，保证等价。
function commonDirFast(root) {
  if (process.env.GIT_DIR || process.env.GIT_WORK_TREE || process.env.GIT_COMMON_DIR) return null;
  const dotGit = path.join(root, '.git');
  let st;
  try { st = fs.lstatSync(dotGit); } catch { return null; }
  if (st.isDirectory()) return '.git';
  if (!st.isFile()) return null;
  const raw = readText(dotGit) || '';
  const m = raw.match(/^gitdir:\s*(.+)$/m);
  if (!m) return null;
  const gitdir = path.resolve(root, m[1].trim());
  if (path.basename(path.dirname(gitdir)).toLowerCase() !== 'worktrees') return null;
  return path.dirname(path.dirname(gitdir));
}

export function repoId(root) {
  const common = commonDirFast(root) || gitRun(root, ['rev-parse', '--git-common-dir']);
  if (!common) return null;
  const abs = lowerPath(path.resolve(root, common).replace(/\\/g, '/'));
  return createHash('md5').update(abs).digest('hex').slice(0, 8);
}

function runFile(id) { return path.join(GLOBAL_HOME, 'run', `${id}.json`); }

// R7-11：run 登记中心在本仓库的落点——batch 事务的回滚快照要把它一并纳入
// （action 内 setFocus→markWriter→writeRunEntry 会写它，回滚不还原就会留下
// 已回滚写入的“跨 worktree 在场”残留信号）。非 git 项目没有 repoId，返回 null。
export function runRegistryPath(proj) {
  const id = proj && proj.root ? repoId(proj.root) : null;
  return id ? runFile(id) : null;
}

function readRunEntries(id) {
  try {
    const w = JSON.parse(readText(runFile(id)) || '{}');
    return Array.isArray(w.entries) ? w.entries : [];
  } catch { return []; }
}

function batonFocus(proj) {
  const lines = (readText(path.join(proj.memDir, 'open-loops.md')) || '').split(/\r?\n/);
  return (firstOpenItem(lines, SECTION_CURRENT_FOCUS_RE) || '').slice(0, 80);
}

function writeRunEntry(id, entry) {
  // run 登记中心是跨 worktree 共享的全局文件：读-合并-写必须在锁内，
  // 否则并发写者各读旧快照、后写者覆盖先写者（跨工作区在场提示丢条目）
  const got = tryAcquireLock(GLOBAL_HOME, 'run-registry');
  if (!got.ok) {
    if (got.error) reportCritical('跨工作区在场登记', got.error, '锁创建失败，本轮跳过');
    else debugDegraded('跨工作区在场登记', new Error('写锁被占，本轮跳过'));
    return;
  }
  try {
    const now = Date.now();
    const keep = readRunEntries(id).filter(e => e && typeof e.ts === 'number'
      && now - e.ts <= RUN_TTL_MIN * 60000 && !samePath(e.worktree, entry.worktree));
    keep.push(entry);
    // 原子写：并发读不会看到半截 JSON
    writeTextQuiet(runFile(id), JSON.stringify({ entries: keep }),
      e => reportCritical('跨工作区在场登记', e, '其他 worktree 可能看不到本次写者'));
  } finally {
    got.handle.release();
  }
}

// 同仓库其他工作区在窗口内写过记忆：只做可见性提示，不参与本工作区的 tidy 跳闸——
// 那边写的是另一条记忆轨，不会改本工作区的文件。
export function crossWorktreeActivity(proj) {
  if (!proj) return [];
  const id = repoId(proj.root);
  if (!id) return [];
  const now = Date.now();
  return readRunEntries(id)
    .filter(e => e && e.host === os.hostname() && typeof e.ts === 'number'
      && !samePath(e.worktree, proj.root) && now - e.ts <= PARALLEL_WINDOW_MIN * 60000)
    .sort((a, b) => b.ts - a.ts);
}



// setFocus 落盘后登记写者（PID + 时刻 + 命令），供并行检测做在场判断。
// 局部文件保留（无 git / 全局层不可写时兜底）；同仓库另存一条到全局 run 登记中心，
// 让别的 worktree 的 recall 看得见「那边刚写过焦点」。
// 写者类型由真实写盘点显式声明：wrapup 的断链判据只认 memory。
// config 只改配置，不算「干过活没记」。
export function markWriter(proj, cmd, kind) {
  const ts = Date.now();
  const k = kind;
  // 尽力而为：写不进不影响主流程（原子写，避免并行检测读到半截 JSON）。
  // 带 host：云盘同步回灌他机的写者登记后，本机 pidAlive 误判会报假「另一 kom 进程仍在运行」（F-22）
  writeTextQuiet(path.join(proj.memDir, WRITER_FILE),
    JSON.stringify({ pid: process.pid, ts, cmd, kind: k, host: os.hostname() }),
    e => reportCritical('写者登记', e, '并行/收尾归属判断可能失真'));
  const id = proj && proj.root ? repoId(proj.root) : null;
  if (!id || !exists(GLOBAL_HOME)) return;
  writeRunEntry(id, {
    host: os.hostname(),
    worktree: path.resolve(proj.root),
    branch: gitBranch(proj.root) || '-',
    pid: process.pid,
    ts,
    cmd,
    kind: k,
    focus: batonFocus(proj),
  });
}

// 写者登记与接力棒 mtime 的容忍窗口：markWriter 在写盘后跑，正常应有几毫秒到几百毫秒差，
// 2 秒足够覆盖；超过说明登记来自更早的另一次写，不能解释这次刷新。
const WRITER_TOLERANCE_MS = 2000;

// 接力棒的这次刷新能否由本地写者登记解释——能解释说明是本地 kom 进程（多半就是本会话
// 刚跑的 batch 流转）写的，不是外部并发写者，既不必告警也不必阻断。
// 判据：登记时刻不早于接力棒写入时刻（markWriter 在写盘之后跑），且在窗口内。
// 跨机器同步落地时本地登记不会更新（写者登记是工作区局部、不随 git 走）→ 解释不了 → 照常告警。
export function batonWriteExplainedLocally(proj, batonMtimeMs) {
  const wf = readText(path.join(proj.memDir, WRITER_FILE));
  if (!wf) return false;
  try {
    const w = JSON.parse(wf);
    if (typeof w.ts !== 'number') return false;
    return w.ts >= batonMtimeMs - WRITER_TOLERANCE_MS && (Date.now() - w.ts) / 60000 <= PARALLEL_WINDOW_MIN;
  } catch { return false; }
}

export function parallelSessionSuspected(proj) {
  if (!proj) return null;
  const wf = readText(path.join(proj.memDir, WRITER_FILE));
  if (wf) {
    try {
      const w = JSON.parse(wf);
      const mins = (Date.now() - w.ts) / 60000;
      // pidAlive 只对同主机写者有意义：云盘回灌的他机登记里 PID 是他机的，
      // 本机恰好有同号进程时会误报「仍在运行」（F-22）。host 缺失（旧版登记）按本机处理保持兼容。
      const sameHost = !w.host || w.host === os.hostname();
      if (sameHost && w.pid && w.pid !== process.pid && mins <= PARALLEL_WINDOW_MIN && pidAlive(w.pid)) {
        return {
          mins: Math.max(1, Math.round(mins)),
          text: `另一 kom 进程（PID ${w.pid}）${w.cmd || ''} 写过焦点，仍在运行`,
          strong: true,
        };
      }
    } catch { /* 坏文件按无写者处理 */ }
  }
  const file = path.join(proj.memDir, 'open-loops.md');
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const mins = (Date.now() - st.mtimeMs) / 60000;
  if (mins > PARALLEL_WINDOW_MIN) return null;
  const lines = (readText(file) || '').split(/\r?\n/);
  const focus = firstOpenItem(lines, SECTION_CURRENT_FOCUS_RE);
  if (!focus || !/^执行\s/.test(focus)) return null;
  // 启发式信号（接力棒刚刷新 + 焦点是「执行 …」在途形态）分两种强弱：
  // strong=false 表示本地写者登记能解释这次刷新——多半是本会话刚跑的 batch 流转，
  // 此时不得阻断本会话的后续命令（自己拦自己：batch start 后 tidy 会被自己挡住）。
  // 解释不了的（跨机器同步落地 / 外部直改）才是真·他人在场，照常告警并阻断。
  const explained = batonWriteExplainedLocally(proj, st.mtimeMs);
  return {
    mins: Math.max(1, Math.round(mins)),
    text: focus,
    strong: !explained,
  };
}
function changeForceHint(cur, canForce = true) {
  return canForce
    ? `确认要按当前内容强写，带指纹：--if-ver ${cur.ver}`
    : `本条命令不接受 --if-ver 强写：按上面的 recall 路径重读后重跑即可`;
}
function branchSwitchOf(proj) {
  const lastBranch = readLastBranch(proj);
  const curBranch = proj ? gitBranch(proj.root) : null;
  return lastBranch && curBranch && lastBranch !== curBranch ? { lastBranch, curBranch } : null;
}

// --if-ver 写前乐观校验：带上读侧拿到的 MEMVER，不一致 = 记忆层在读取后被改过，拒绝写入。
// expected 缺席时由调用方兜底 last-read 指纹（readLastVer），所以这里的 expected 可能来自
// 落盘的读侧记录。拒写文案按成因分流：分支变了 = 检出替换，重读即可（git log -p 回放不到——
// 变化根本不在当前分支历史里）；分支没变才是并行写入路径（回放 + 显式强写）
// canForce：当前命令是否接受 --if-ver。false 时（如 tidy）不得建议「带指纹强写」——
// 那条建议会立刻撞上「开关不适用于本命令」，把用户引到死路上；改给唯一可行的路径。
export function assertVersion(proj, expected, { canForce = true } = {}) {
  // 空串/空白一律视为「未提供」：--if-ver= 由调用方用 last-read 兜底；这里再兜一次，
  // 防止空白值被当成期望指纹而静默跳过校验（写保护无声失效）
  const want = String(expected || '').trim();
  if (!want) return;
  const cur = memVersion(proj, { fresh: true });
  // 有文件读不到时指纹本身不完整，「没变」不能作为放行依据（Q1-02）
  if (cur.unreadable && cur.unreadable.length) {
    throw envError(`无法校验 MEMVER：记忆层有 ${cur.unreadable.length} 个文件读取失败（${cur.unreadable.slice(0, 4).join('、')}${cur.unreadable.length > 4 ? ' …' : ''}）——`
      + `先修复权限/占用后 kom recall 重读，再执行写入`);
  }
  if (cur.ver !== want) {
    const forceHint = changeForceHint(cur, canForce);
    const sw = branchSwitchOf(proj);
    if (sw) {
      throw invariantError(`MEMVER 已从 ${want} 变为 ${cur.ver}——分支从 ${sw.lastBranch} 切到了 ${sw.curBranch}，`
        + `差异来自 git 检出而非并行写入：直接 kom recall 重读即可（缺省指纹随之刷新），无需回放提交；`
        + forceHint);
    }
    throw invariantError(`MEMVER 已从 ${want} 变为 ${cur.ver}——记忆层在你读取后被改过`
      + `（并行会话、另一台机器同步落地、或对记忆文件的直接编辑）：`
      + `先 kom recall 重读（缺省指纹随之刷新）再重写；git log -p -- .keep-memory 可精确回放改了什么；`
      + `${SELF_EDIT_HINT}${forceHint}`);
  }
}

// 拒写文案共用的出路：收尾清单允许直接编辑记忆文件，那种「读后被改过」只需要认下现状，不必重读。
// 限定「没有别的会话在写」，免得被当成跳过重读的捷径。
const SELF_EDIT_HINT = '若是自己刚直接编辑过记忆文件（没有别的会话在写）：跑 kom memver 认下现状即可（一行输出，不必重读）；';

// 按改写范围对账（UG-05）：只看本次要改写的目标文件分片，读后被改过才拒写。
// 读侧记录没有分片（旧档）或不覆盖目标文件时回退整层对账，升级无感。
function assertVersionForTarget(proj, info, target, opts = {}) {
  const recorded = info.slices;
  if (!recorded || typeof recorded[target] !== 'string') {
    return assertVersion(proj, info.ver, opts);
  }
  const cur = memVersion(proj, { fresh: true });
  if (cur.unreadable && cur.unreadable.includes(target)) {
    throw envError(`无法校验 MEMVER：目标文件读取失败（${target}）——`
      + `先修复权限/占用后 kom recall 重读，再执行写入`);
  }
  const curSlice = typeof cur.slices[target] === 'string' ? cur.slices[target] : SLICE_ABSENT;
  // 读时不在、现在也不在：当天第一条日志（文件由本次写入创建），没有可冲突的东西
  if (recorded[target] === curSlice) return;
  if (curSlice === SLICE_ABSENT && !isSliceAbsent(recorded[target])) {
    throw envError(`无法校验 MEMVER：目标文件不存在（${target}）——`
      + `先恢复该文件或 kom recall 重读，再执行写入`);
  }
  const forceHint = changeForceHint(cur, opts.canForce);
  const sw = branchSwitchOf(proj);
  if (sw) {
    throw invariantError(`改写目标 \`${target}\` 已在你读取后被改过（MEMVER 已从 ${info.ver} 变为 ${cur.ver}）——`
      + `分支从 ${sw.lastBranch} 切到了 ${sw.curBranch}，差异来自 git 检出而非并行写入：直接 kom recall 重读即可（缺省指纹随之刷新），无需回放提交；`
      + forceHint);
  }
  throw invariantError(`改写目标 \`${target}\` 已在你读取后被改过（MEMVER 已从 ${info.ver} 变为 ${cur.ver}）——`
    + `并行会话、另一台机器同步落地、或对目标文件的直接编辑：`
    + `先 kom recall 重读（缺省指纹随之刷新）再重写；git log -p -- .keep-memory 可精确回放改了什么；`
    + `${SELF_EDIT_HINT}${forceHint}`);
}

// 写侧统一入口：显式 --if-ver 走纯指纹比对（显式意图优先，不做 host 判断）；
// 缺省（last-read）对账先过「非本机自续」闸（F-03）——lastver 由另一台机器落盘时直接拒写：
// 云盘同步回灌后他机的「写后自续」会把指纹喂平（expected == current），单靠指纹比对是 fail-open。
// host 缺失（旧版本点文件 / 首次落盘前）按本机处理，保持向后兼容。
// opts.target：本次改写的目标文件（相对 memDir）；给了就按分片对账（UG-05），
// 显式 --if-ver 与未给 target 的命令仍走整层。
export function assertVersionForWrite(proj, explicitVer, opts = {}) {
  assertMemDirInsideRoot(proj.root, proj.memDir);
  const want = String(explicitVer || '').trim();
  if (!want) {
    const info = readLastVerInfo(proj);
    if (info && info.host && info.host !== os.hostname()) {
      const forceHint = opts.canForce === false
        ? `本条命令不接受 --if-ver 强写：按上面的 recall 路径重读后重跑即可`
        : `或确认无冲突时带显式 --if-ver <指纹> 强写`;
      throw invariantError(`缺省对账拒绝写入：last-read 指纹由另一台机器（${info.host}）落盘——`
        + `云盘同步回灌后他机的写后自续会把指纹喂平，指纹比对拦不住这类改动：`
        + `先 kom recall 重读本机记忆（缺省指纹随之刷新为本机落盘，自愈），`
        + forceHint);
    }
    if (info && typeof opts.target === 'string' && opts.target) {
      return assertVersionForTarget(proj, info, opts.target, opts);
    }
    return assertVersion(proj, info ? info.ver : '', opts);
  }
  return assertVersion(proj, want, opts);
}

export function cmdMemver() {
  const proj = findProject(CWD);
  if (!proj) throw envError('未找到项目记忆，请先在项目根执行 kom init');
  const mv = memVersion(proj);
  if (mv.ver === '-') throw invariantError('记忆层为空，无指纹');
  console.log(`MEMVER ${mv.ver} · 记忆层最后修改 ${mv.latest}`);
  if (mv.unreadable && mv.unreadable.length) {
    warn(`读取失败：${mv.unreadable.length} 个文件无法读取（${mv.unreadable.slice(0, 4).join('、')}${mv.unreadable.length > 4 ? ' …' : ''}），指纹不完整`);
  }
  if (!readOnlyMode()) noteVer(proj, 'read', 'memver'); // 跑过 memver 即完成一次对账，随后的写可凭它缺省校验
}
