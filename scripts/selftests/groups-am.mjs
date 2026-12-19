// groups-am.mjs — 2026-12-03 审计修复：CAS 拒写提示必须按当前命令的能力分支
// 背景：`tidy` 不接受 --if-ver，但拒写文案统一建议「带当前指纹 --if-ver <ver> 强写」——
// 用户照做会立刻撞上「开关 --if-ver 不适用于 tidy」，被引到死路上。真正可行的路径是
// kom recall 重读刷新缺省指纹。本组钉住两条分支，防止提示回退成「一刀切」。
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, snapShared, write } from '../selftest-harness.mjs';

// 制造「last-read 指纹已过期」：先 recall 落盘基线，再直接改记忆文件（模拟外部改动）。
function staleBaton() {
  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['recall'], s);
  const file = path.join(MEM(s), 'open-loops.md');
  write(file, `${read(file)}\n<!-- 外部改动：使 last-read 指纹过期 -->\n`);
  return s;
}

// 普通 log 只对账当日日志分片（卡 24）：过期要落在那一片上才会被拒。
function staleTodayLog() {
  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['log', '前置：让当日日志存在'], s);
  kom(['recall'], s);
  const file = path.join(MEM(s), 'log', `${TODAY}.md`);
  write(file, `${read(file)}\n<!-- 外部改动：使 last-read 指纹过期 -->\n`);
  return s;
}

function G200() {
  group('200 CAS 拒写提示按命令能力分支');

  {
    const s = staleBaton();
    const r = kom(['tidy'], s);
    const text = `${r.out}${r.err}`;
    assert('200 tidy 在不一致时拒写', r.code !== 0, text);
    assertIncludes('200 tidy 的提示仍指向 recall', text, 'kom recall');
    assert('200 tidy 的提示不再给出不可用的 --if-ver',
      !/带(当前)?指纹：--if-ver/.test(text), text);
  }

  {
    const s = staleTodayLog();
    const r = kom(['log', '测试写入'], s);
    const text = `${r.out}${r.err}`;
    assert('200 log 在不一致时拒写', r.code !== 0, text);
    assertIncludes('200 log 的提示给出 --if-ver 强写路径', text, '--if-ver');
  }

  {
    const s = staleBaton();
    const r = kom(['log', '测试写入', '--focus', '测试焦点'], s);
    const text = `${r.out}${r.err}`;
    assert('200 log --focus 在接力棒不一致时拒写', r.code !== 0, text);
    assertIncludes('200 log --focus 的提示给出 --if-ver 强写路径', text, '--if-ver');
  }
}

// ---------- 组 201：kom sync 全局层同步体检（只读） ----------
// 覆盖：非 git / git 干净 / 上游领先落后 / 未提交 / 个人层已入库 / ignore 覆盖 /
// 冲突副本五种命名与配对判定 / 父仓库不误报 / 只读模式放行 / 零写副作用 / 开关适用性。
function gitIn(dir) {
  return (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
}

function globalGitSandbox() {
  const s = sandbox();
  kom(['init', '--global'], s);
  const g = gitIn(s.home);
  g(['init', '-q', '-b', 'master']);
  g(['config', 'user.email', 't@t.local']);
  g(['config', 'user.name', 'tester']);
  return { s, g };
}

function commitAll(g, msg = 'init') {
  g(['add', '.']);
  g(['commit', '-qm', msg]);
}

function G201() {
  group('201 kom sync 全局层同步体检（只读）');

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    const r = kom(['sync'], s);
    const text = `${r.out}${r.err}`;
    assert('201 非 git 全局层退出 0', r.code === 0, `${r.code} ${text}`);
    assertIncludes('201 非 git 如实报不是仓库', r.out, '不是 git 仓库');
    assert('201 非 git 无阻断项', !r.out.includes('阻断：'), r.out);
  }

  {
    const { s, g } = globalGitSandbox();
    commitAll(g);
    const r = kom(['sync'], s);
    const text = `${r.out}${r.err}`;
    assert('201 git 干净退出 0', r.code === 0, `${r.code} ${text}`);
    assertIncludes('201 无上游如实说明', r.out, '未设置上游分支');
    assertIncludes('201 缺 .gitignore 给建议', r.out, '缺 .gitignore');
  }

  {
    const { s, g } = globalGitSandbox();
    commitAll(g);
    const bare = path.join(s.dir, 'remote.git');
    spawnSync('git', ['init', '-q', '--bare', bare], { encoding: 'utf8' });
    g(['remote', 'add', 'origin', bare]);
    g(['push', '-q', '-u', 'origin', 'master']);

    const other = path.join(s.dir, 'other');
    spawnSync('git', ['clone', '-q', bare, other], { encoding: 'utf8' });
    const go = gitIn(other);
    go(['config', 'user.email', 't@t.local']);
    go(['config', 'user.name', 'tester']);
    write(path.join(other, 'note.md'), 'remote side\n');
    go(['add', '.']);
    go(['commit', '-qm', 'remote side']);
    go(['push', '-q', 'origin', 'master']);

    const toolchain = path.join(s.home, 'toolchain.md');
    write(toolchain, `${read(toolchain)}\n- 本地新增一行\n`);
    g(['add', '.']);
    g(['commit', '-qm', 'local side']);
    g(['fetch', '-q', 'origin']);

    const r = kom(['sync'], s);
    assertIncludes('201 报领先与落后', r.out, '领先上游 1 笔 / 落后 1 笔');
    assertIncludes('201 声明未 fetch 口径', r.out, '未 fetch');
    assert('201 未推不判失败', r.code === 0, `${r.code} ${r.out}${r.err}`);
  }

  {
    const { s, g } = globalGitSandbox();
    commitAll(g);
    const profile = path.join(s.home, 'profile.md');
    write(profile, `${read(profile)}\n- 未提交的新条目\n`);
    write(path.join(s.home, 'local', 'pref-pending.jsonl'), '{}\n');
    const r = kom(['sync'], s);
    assertIncludes('201 报未提交的记忆内容', r.out, '记忆内容未提交 1 个');
    assertIncludes('201 报未提交的个人层', r.out, '未提交的个人层/本机状态');
  }

  {
    const { s, g } = globalGitSandbox();
    write(path.join(s.home, 'local', 'pref-pending.jsonl'), '{}\n');
    write(path.join(s.home, 'run', 'abcd1234.json'), '{"entries":[]}\n');
    commitAll(g);
    const r = kom(['sync'], s);
    const text = `${r.out}${r.err}`;
    assert('201 个人层已入库退出 1', r.code === 1, `${r.code} ${text}`);
    assertIncludes('201 报已入库并说明后果', r.out, '已入库');
    const j = JSON.parse(kom(['sync', '--json'], s).out);
    assert('201 JSON 阻断计数为 1', j.summary.bad === 1, JSON.stringify(j.summary));
    assert('201 JSON 列出两个已入库文件', j.git.trackedUnsafe.length === 2, JSON.stringify(j.git.trackedUnsafe));
    assert('201 JSON 标 git 模式', j.mode === 'git', j.mode);
  }

  {
    const { s, g } = globalGitSandbox();
    write(path.join(s.home, '.gitignore'), 'local/\nrun/\n');
    commitAll(g);
    let r = kom(['sync'], s);
    assertIncludes('201 ignore 未覆盖原子写残留', r.out, '.*.tmp-*');
    write(path.join(s.home, '.gitignore'), 'local/\nrun/\n.*.tmp-*\n');
    r = kom(['sync'], s);
    assert('201 ignore 补齐后不再报未覆盖', !r.out.includes('未覆盖'), r.out);
  }

  {
    const { s, g } = globalGitSandbox();
    commitAll(g);
    write(path.join(s.home, 'profile (1).md'), 'copy\n');
    write(path.join(s.home, 'toolchain (副本).md'), 'copy\n');
    write(path.join(s.home, '.sync-conflict-20240101-120000-ABCDEFG-coding-style.md'), 'copy\n');
    write(path.join(s.home, "projects (Someone's conflicted copy 2024-01-01).md"), 'copy\n');
    write(path.join(s.home, 'nonexistent (1).md'), 'copy\n');
    write(path.join(s.home, 'local', 'reflect (1).jsonl'), '{}\n');
    const r = kom(['sync'], s);
    const text = `${r.out}${r.err}`;
    assert('201 配对冲突副本退出 1', r.code === 1, `${r.code} ${text}`);
    assertIncludes('201 文案点名两侧文件', r.out, 'profile (1).md ↔ profile.md');
    const j = JSON.parse(kom(['sync', '--json'], s).out);
    const paired = j.cloud.copies.filter(c => c.paired && !c.inLocal);
    assert('201 配对副本 4 个', paired.length === 4, JSON.stringify(j.cloud.copies));
    assert('201 不配对只提示', j.cloud.copies.some(c => !c.paired && !c.inLocal), JSON.stringify(j.cloud.copies));
    assert('201 个人层副本只提示', j.cloud.copies.some(c => c.inLocal), JSON.stringify(j.cloud.copies));
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    const g = gitIn(s.dir);
    g(['init', '-q', '-b', 'master']);
    g(['config', 'user.email', 't@t.local']);
    g(['config', 'user.name', 'tester']);
    const r = kom(['sync'], s);
    assertIncludes('201 父仓库不误报 git 面', r.out, '不在自己的 git 仓库里');
    assert('201 父仓库退出 0', r.code === 0, `${r.code} ${r.out}${r.err}`);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s);
    const verBefore = kom(['memver'], s).out;
    const lastverBefore = read(path.join(MEM(s), '.kom-lastver.json'));
    const sharedBefore = snapShared(s);
    const r = kom(['sync'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('201 只读模式放行 sync', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assert('201 sync 不写 last-read 指纹', read(path.join(MEM(s), '.kom-lastver.json')) === lastverBefore, 'lastver 被改');
    assert('201 sync 不改共享记忆层', snapShared(s) === sharedBefore, '共享层被改');
    assert('201 sync 不改 MEMVER', kom(['memver'], s).out === verBefore, 'MEMVER 变了');
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    const r = kom(['sync', '--days', '3'], s);
    const text = `${r.out}${r.err}`;
    assert('201 指错命令的开关被拒', r.code !== 0 && text.includes('--days'), `${r.code} ${text}`);
  }
}

export const groups = [
  { n: 200, fn: G200 },
  { n: 201, fn: G201 },
];
