// git.mjs — git 只读探测：现场、分支、worktree、提交
// 由 scripts/kom.mjs 拆分而来；零依赖，Node 18+。

import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { readText } from './base.mjs';

export function getGitRemote(root) {
  // 优先问 git（worktree / submodule 下 .git 是文件，直读 .git/config 拿不到）
  const viaGit = gitRun(root, ['remote', 'get-url', 'origin'])
    || gitRun(root, ['config', '--get', 'remote.origin.url']);
  if (viaGit) return viaGit;
  const cfg = readText(path.join(root, '.git', 'config'));
  if (!cfg) return '';
  const m = cfg.match(/\[remote\s+"[^"]+"\][\s\S]*?url\s*=\s*(.+)/);
  return m ? m[1].trim() : '';
}

// 最近一次 gitRun 的失败原因：区分「不是 git 仓库」与「git 不可用/超时」。
// CLI 单线程执行，不需要为并发保留历史；调用方在返回 null 后立即读取模块内变量。
let lastGitError = null;

// git 命令封装：失败/非 git 目录返回 null，stderr 不外泄。
// keepRaw：保留原始输出不 trim——`git status --porcelain` 的行首状态码可能带前导空格（" M path"），trim 会破坏解析
export function gitRun(cwd, args, keepRaw = false) {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
      maxBuffer: 16 * 1024 * 1024,
    });
    lastGitError = null;
    return keepRaw ? out : out.trim();
  } catch (e) {
    lastGitError = e;
    return null;
  }
}

// git 现场证据：分支 / 未提交变更数 / 最后提交（非 git 目录返回 null）。
// excludeRel：记忆目录相对路径（如 .keep-memory）——kom 自己写的记忆文件不算「现场脏」，
// 否则每次 recall 都被自己的接力棒触发「接力棒可能过期」误报。
export function gitScene(cwd, excludeRel) {
  const inRepo = gitRun(cwd, ['rev-parse', '--is-inside-work-tree']);
  if (inRepo !== 'true') {
    const err = lastGitError;
    const code = err && err.code;
    if (code === 'ENOENT') return { unavailable: true, reason: '未找到 git 可执行文件' };
    if (code === 'EACCES') return { unavailable: true, reason: 'git 无执行权限' };
    if (code === 'ETIMEDOUT') return { unavailable: true, reason: 'git 探测超时' };
    return null;
  }
  const branch = gitRun(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']) || '-';
  const statusOut = gitRun(cwd, ['status', '--porcelain'], true);
  // status 失败（输出超 maxBuffer、超时、权限）不能当成「工作区干净」：
  // 返回不可用态，让 recall 明说现场校验失效，而不是输出 SCENE 0 个文件。
  if (statusOut == null) return { unavailable: true, reason: 'git status 执行失败（输出过大、超时或权限不足）' };
  let uncommitted = 0;
  let excluded = 0;
  if (statusOut) {
    for (const l of statusOut.split(/\r?\n/).filter(Boolean)) {
      // porcelain 行形如 "XY <path>"（XY 两字符状态 + 空格；输出可能被 trim 掉首行前导空格，
      // 所以用正则取路径而非定长切片），rename 形如 "XY <orig> -> <path>"
      const m = l.match(/^.{2}\s+(.+)$/);
      if (!m) { uncommitted++; continue; }
      if (excludeRel) {
        const p = m[1].replace(/"/g, '').split(' -> ').pop().replace(/\\/g, '/').replace(/\/+$/, '');
        if (p === excludeRel || p.startsWith(`${excludeRel}/`)) { excluded++; continue; }
      }
      uncommitted++;
    }
  }
  const last = gitRun(cwd, ['log', '-1', '--pretty=%h %cs %s']) || '-';
  // 未推笔数：本地领先上游的提交数（只读本地引用，不 fetch；无上游/detached 静默跳过）。
  // 手抄 ahead 数会漂（接力棒上「笔数以现读为准」的自我订正止过三次），让它变成机械现场证据
  const aheadRaw = gitRun(cwd, ['rev-list', '--count', '@{u}..HEAD']);
  const unpushed = aheadRaw == null || aheadRaw === '' || Number.isNaN(Number(aheadRaw)) ? null : Number(aheadRaw);
  return { branch, uncommitted, excluded, last, unpushed };
}

// 当前分支（轻量，不带 status 开销）：detached HEAD / 非 git 返回 null。切分支感知用
export function gitBranch(cwd) {
  const b = gitRun(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return b && b !== 'HEAD' ? b : null;
}

// 写入基线：当前 HEAD 短 SHA（detached 也有值）。非 git / 无提交 / git 不可用返回 null。
// 语义是「写入时点之前最近一笔提交」，不是「本条内容所在的提交」——日志写在提交之前。
export function headShort(cwd) {
  return gitRun(cwd, ['rev-parse', '--short', 'HEAD']) || null;
}

// 同仓库的姊妹工作区（git worktree）：分支并发开发的主要载体。无 worktree 能力返回 null
export function gitWorktrees(cwd) {
  const out = gitRun(cwd, ['worktree', 'list', '--porcelain'], true);
  if (out == null) return null;
  const list = [];
  let cur = null;
  for (const l of out.split(/\r?\n/)) {
    if (l.startsWith('worktree ')) { cur = { dir: l.slice('worktree '.length).trim(), branch: '' }; list.push(cur); }
    else if (cur && l.startsWith('branch ')) cur.branch = l.slice('branch '.length).trim().replace(/^refs\/heads\//, '');
    else if (cur && l.trim() === 'detached') cur.branch = '(detached)';
    else if (cur && l.trim() === 'bare') cur.branch = '(bare)';
  }
  return list;
}
