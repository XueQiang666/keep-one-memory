// sync.mjs — 全局层同步体检（只读）：git 未提交/落后、云盘冲突副本、个人层与本机状态入库卫生
// 全局层（KOM_HOME）刻意不做 MEMVER/指纹协议（写频数周级，见 references/sync-guide.md），
// 跨机同步只能靠文件系统手段；本模块只报告，不 pull / push / commit / 合并 / 写任何文件。
// 也不调 noteVer、不取锁：sync 跑完项目层 MEMVER 与 last-read 指纹不变。
// 退出码：存在阻断项（个人层已入库 / 已配对的冲突副本）退出 1；建议项（未提交、未推、缺 ignore）
// 只提示不失败——那是常态在途状态，判失败会让人不敢跑。零依赖，Node 18+。

import fs from 'node:fs';
import path from 'node:path';

import { GLOBAL_HOME, envError, exists, info, ok, realOrResolve, warn } from './base.mjs';
import { gitRun } from './git.mjs';

// 入库即污染历史的三类路径：个人层、跨工作区登记（含他机 pid / host）、原子写残留。
const UNSAFE_TRACKED = [
  { re: /^local\//, why: '个人层（待审偏好、备份、判噪与压测账本）' },
  { re: /^run\//, why: '跨工作区登记（含他机 pid / host，换机后误判并行写）' },
  { re: /(?:^|\/)\.[^/]*\.tmp-[^/]*$/, why: '原子写残留' },
];

// 建议写进全局层 .gitignore 的排除行。探针路径不需要真实存在——--no-index 按规则判定。
const IGNORE_PROBES = [
  { probe: 'local/__kom_probe__', entry: 'local/' },
  { probe: 'run/__kom_probe__.json', entry: 'run/' },
  { probe: '.__kom_probe__.tmp-0-0', entry: '.*.tmp-*' },
];

// 同步盘冲突副本的常见命名。每个模式都必须能反推出原文件名，配对存在才升级为阻断——
// 用户真名文件叫 `profile (1).md` 时不配对，只提示不误报。
const COPY_PATTERNS = [
  { kind: '序号副本', re: /^(.+?) \(\d+\)(\.[^./]+)$/, origin: m => `${m[1]}${m[2]}` },
  { kind: '中文副本', re: /^(.+?) \(副本(?:\s*\d+)?\)(\.[^./]+)$/, origin: m => `${m[1]}${m[2]}` },
  { kind: '中文副本', re: /^(.+?) - 副本(\.[^./]+)$/, origin: m => `${m[1]}${m[2]}` },
  { kind: 'Dropbox 冲突副本', re: /^(.+?) \([^)]*conflicted copy[^)]*\)(\.[^./]+)$/i, origin: m => `${m[1]}${m[2]}` },
  { kind: 'Syncthing 冲突副本', re: /^\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]+-(.+)$/, origin: m => m[1] },
  { kind: 'conflict 副本', re: /^(.+?)\.conflict(\.[^./]+)$/, origin: m => `${m[1]}${m[2]}` },
];

const SYNC_DIR_HINTS = ['onedrive', 'icloud', 'cloudstorage', 'dropbox', '坚果云', 'nutstore', 'syncthing', 'googledrive'];

// 与 repair.mjs 的 normPath 同名不同义：这里统一转 /（win32 小写），用于跨盘比较。
function normPath(p) {
  let abs = path.resolve(p).replace(/\\/g, '/');
  if (process.platform === 'win32') abs = abs.toLowerCase();
  return abs.replace(/\/+$/, '');
}

function unsafeReason(rel) {
  for (const u of UNSAFE_TRACKED) if (u.re.test(rel)) return u.why;
  return null;
}

// 与 team.mjs 的 preview 同名不同义：这里返回字符串（前 3 项 + 「另 N 个」）。
function preview(list, n = 3) {
  const shown = list.slice(0, n);
  return shown.join('、') + (list.length > n ? ` … 另 ${list.length - n} 个` : '');
}

export function scanConflictCopies(home) {
  const out = [];
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { walk(path.join(dir, e.name), r); continue; }
      if (!e.isFile()) continue;
      for (const p of COPY_PATTERNS) {
        const m = e.name.match(p.re);
        if (!m) continue;
        const origin = p.origin(m);
        const originRel = rel ? `${rel}/${origin}` : origin;
        out.push({
          path: r,
          origin: originRel,
          paired: exists(path.join(home, originRel)),
          kind: p.kind,
          inLocal: r.startsWith('local/'),
        });
        break;
      }
    }
  };
  walk(home, '');
  return out;
}

export function gitFace(home) {
  const face = {
    repo: false,
    unavailable: null,
    parentRepo: null,
    statusFailed: false,
    lsFilesFailed: false,
    uncommitted: [],
    uncommittedUnsafe: [],
    ahead: null,
    behind: null,
    upstream: false,
    lastCommit: null,
    trackedUnsafe: [],
    gitignore: { exists: false, missing: [] },
  };
  // git 不可用必须与「不是仓库」分开报：把前者说成后者会让人去建仓库，方向就错了。
  if (gitRun(home, ['--version']) === null) {
    face.unavailable = 'git 不可用（未找到可执行文件或无执行权限）';
    return face;
  }
  if (gitRun(home, ['rev-parse', '--is-inside-work-tree']) !== 'true') return face;
  // 全局层落在父仓库里（KOM_HOME 指向某个已跟踪目录）时，父仓库的 status / ahead 与全局层无关，
  // 按非 git 模式处理并说明，否则会把别的项目的脏状态报成记忆层问题。
  const top = gitRun(home, ['rev-parse', '--show-toplevel']);
  if (!top || normPath(realOrResolve(top)) !== normPath(realOrResolve(home))) {
    face.parentRepo = top || null;
    return face;
  }
  face.repo = true;

  const statusOut = gitRun(home, ['status', '--porcelain'], true);
  if (statusOut === null) face.statusFailed = true;
  else {
    for (const l of statusOut.split(/\r?\n/).filter(Boolean)) {
      const m = l.match(/^.{2}\s+(.+)$/);
      const p = (m ? m[1] : l).replace(/"/g, '').split(' -> ').pop().replace(/\\/g, '/');
      if (unsafeReason(p)) face.uncommittedUnsafe.push(p);
      else face.uncommitted.push(p);
    }
  }

  // left = 上游独有（落后），right = 本地独有（未推）。只读本地引用，不 fetch——
  // 落后数只反映上次 fetch，输出里必须照实说明，不能冒充远端实况。
  const counts = gitRun(home, ['rev-list', '--left-right', '--count', '@{u}...HEAD']);
  if (counts) {
    const [behind, ahead] = counts.split(/\s+/).map(Number);
    if (Number.isFinite(behind) && Number.isFinite(ahead)) {
      face.behind = behind;
      face.ahead = ahead;
      face.upstream = true;
    }
  }

  face.lastCommit = gitRun(home, ['log', '-1', '--pretty=%h %cs %s']) || null;

  const tracked = gitRun(home, ['ls-files']);
  if (tracked === null) face.lsFilesFailed = true;
  else {
    for (const p of tracked.split(/\r?\n/).filter(Boolean)) {
      const rel = p.replace(/\\/g, '/');
      if (unsafeReason(rel)) face.trackedUnsafe.push(rel);
    }
  }

  face.gitignore.exists = exists(path.join(home, '.gitignore'));
  // 不读 .gitignore 文本猜（用户可能用全局 ignore / info/exclude）：直接问 git。
  for (const { probe, entry } of IGNORE_PROBES) {
    if (gitRun(home, ['check-ignore', '-q', '--no-index', probe]) === null) face.gitignore.missing.push(entry);
  }
  return face;
}

function syncDirHint(home) {
  const low = home.replace(/\\/g, '/').toLowerCase();
  return SYNC_DIR_HINTS.find(h => low.includes(h)) || null;
}

export function syncChecks(home = GLOBAL_HOME) {
  const issues = [];
  const add = (level, msg) => issues.push({ level, msg });
  const git = gitFace(home);
  const copies = scanConflictCopies(home);
  const hint = syncDirHint(home);

  if (git.unavailable) {
    add('warn', `${git.unavailable}：git 面跳过，只做云盘/文件系统面`);
  } else if (git.repo) {
    if (git.statusFailed) {
      add('warn', 'git status 执行失败（输出过大、超时或权限不足）：未提交状态未知');
    } else {
      if (git.uncommitted.length) add('warn', `记忆内容未提交 ${git.uncommitted.length} 个：${preview(git.uncommitted)}`);
      if (git.uncommittedUnsafe.length) {
        add('warn', `未提交的个人层/本机状态 ${git.uncommittedUnsafe.length} 个（提交前先补 .gitignore）：${preview(git.uncommittedUnsafe)}`);
      }
    }
    if (!git.upstream) {
      add('info', '未设置上游分支：无法判断落后 / 未推（未 fetch）');
    } else if (git.ahead || git.behind) {
      add('warn', `领先上游 ${git.ahead} 笔 / 落后 ${git.behind} 笔（未 fetch，落后数只反映上次 fetch）`);
    }
    if (git.lsFilesFailed) add('warn', 'git ls-files 执行失败：已入库文件未核对');
    if (git.trackedUnsafe.length) {
      add('bad', `个人层/本机状态已入库 ${git.trackedUnsafe.length} 个：${preview(git.trackedUnsafe)}`
        + '——历史里已带 pid / host 与个人待审内容；git rm --cached 只是停止跟踪，彻底清除要重写历史');
    }
    if (!git.gitignore.exists) {
      add('warn', `全局层缺 .gitignore：git add . 会把 ${IGNORE_PROBES.map(p => p.entry).join('、')} 一并入库`);
    } else if (git.gitignore.missing.length) {
      add('warn', `.gitignore 未覆盖：${git.gitignore.missing.join('、')}`);
    }
  } else if (git.parentRepo) {
    add('info', `全局层不在自己的 git 仓库里（落在父仓库 ${git.parentRepo} 内）：git 面不适用，只做云盘/文件系统面`);
  } else {
    add('info', '全局层不是 git 仓库：同步依赖云盘或手动拷贝（见 references/sync-guide.md）');
  }

  for (const c of copies) {
    if (c.inLocal) add('info', `个人层副本 ${c.path}（不影响共享，未处理）`);
    else if (c.paired) add('bad', `冲突副本 ${c.path} ↔ ${c.origin}（${c.kind}）：两侧需人工比对后合并，保留日期新的一侧`);
    else add('info', `疑似副本 ${c.path}（${c.kind}）但找不到配对原文件 ${c.origin}：可能只是文件名带括号，未处理`);
  }
  if (hint) add('info', `KOM_HOME 路径含「${hint}」：云盘模式下冲突副本由本命令兜底`);

  const summary = { bad: 0, warn: 0, info: 0 };
  for (const it of issues) summary[it.level]++;
  return {
    home,
    mode: git.repo ? 'git' : 'plain',
    git,
    cloud: { copies, syncDirHint: hint },
    issues,
    summary,
  };
}

export function cmdSync(args = {}) {
  const home = GLOBAL_HOME;
  if (!exists(home)) throw envError(`全局记忆不存在（${home}）→ kom init --global`);
  const rep = syncChecks(home);

  if (args.flags && args.flags.json) {
    console.log(JSON.stringify(rep, null, 2));
    if (rep.summary.bad) process.exitCode = 1;
    return;
  }

  console.log('kom sync — 全局层同步体检（只读，不写任何文件）');
  console.log(`全局层：${home}`);
  if (!rep.issues.length) ok('无任何发现');
  for (const it of rep.issues) {
    if (it.level === 'bad') warn(`阻断：${it.msg}`);
    else if (it.level === 'warn') warn(it.msg);
    else info(it.msg);
  }
  if (!rep.summary.bad) ok('无阻断项');
  console.log('');
  warn(`合计：阻断 ${rep.summary.bad} / 建议 ${rep.summary.warn} / 提示 ${rep.summary.info} · 未写入任何文件`);
  info('本命令不 pull / push / commit / 合并，也不写 .gitignore；处理完重跑确认归零');
  if (rep.summary.bad) process.exitCode = 1;
}
