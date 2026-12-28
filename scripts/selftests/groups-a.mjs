// 基础链路：init / wire / recall / log / focus / status / batch / search（组 1–13）
// 由 scripts/selftest.mjs 拆分而来；公共夹具见 ../selftest-harness.mjs。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  KOM, KOM_DIR_FOR_TEST, ROOT, stats, TODAY, DAYS_AGO, assert, assertIncludes, group,
  sandbox, kom, MEM, read, write, scriptSource, claudeMd, declarationSandbox,
  editorFiles, TIDY_BATON, tidySandbox, pad2, fmt, elapsedSecs,
} from '../selftest-harness.mjs';
import { customTargetOutsideRoots } from '../lib/wire.mjs';

// ---------- init --global ----------
// ---------- 组 1：init --global ----------
function G1() {
  group('init --global');

  {
    const s = sandbox();
    const r = kom(['init', '--global'], s);
    assert('init --global 退出码 0', r.code === 0, r.err);
    for (const f of ['profile.md', 'coding-style.md', 'toolchain.md', 'projects.md']) {
      assert(`init --global 脚手架 ${f}`, read(path.join(s.home, f)) !== null);
    }
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    write(path.join(s.home, 'profile.md'), 'MY EDITED PROFILE');
    const r = kom(['init', '--global'], s);
    assert('init --global 幂等：已有文件不覆盖', r.code === 0 && read(path.join(s.home, 'profile.md')) === 'MY EDITED PROFILE');
  }

  // ---------- wire ----------
}

// ---------- 组 2：wire ----------
function G2() {
  group('wire');

  {
    const s = sandbox();
    editorFiles(s);
    const r = kom(['init', '--global'], s);
    const content = read(claudeMd(s));
    assertIncludes('wire 写入编辑器指针', content, 'keep-one-memory:start');
    assertIncludes('wire 指针指向 profile.md', content, '/profile.md');
    assert('wire 指针路径用正斜杠', !content.includes('\\profile.md'), content);
    assert('wire 原有内容保留', content.includes('# .claude notes'));
    assertIncludes('wire 顺带在 init --global 执行', r.out.includes('Claude Code') && r.out, 'Claude Code');
    assertIncludes('wire 指针带 recall 命令行（能力升级）', content, 'recall');
  }

  {
    // B-07：目标文件是 CRLF 时，插入的指针块必须跟随 CRLF，不能混入 LF
    const s = sandbox();
    editorFiles(s);
    write(claudeMd(s), '# 我的规则\r\n\r\n- 第一条\r\n- 第二条\r\n');
    kom(['init', '--global'], s);
    const md = read(claudeMd(s));
    const eols = md.match(/\r?\n/g) || [];
    assert('wire 向 CRLF 文件写入后行尾保持一致', eols.length > 0 && eols.every(e => e === '\r\n'), md);
    kom(['wire'], s);
    const md2 = read(claudeMd(s));
    const eols2 = md2.match(/\r?\n/g) || [];
    assert('wire 重跑 CRLF 文件仍一致', eols2.length > 0 && eols2.every(e => e === '\r\n'), md2);
  }

  {
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    kom(['wire'], s);
    const before = read(claudeMd(s));
    kom(['wire'], s);
    const after = read(claudeMd(s));
    assert('wire 幂等：重跑后内容一致', before === after);
    assert('wire 幂等：标记块只有一对', (after.match(/keep-one-memory:/g) || []).length === 2);
  }

  {
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    const r = kom(['wire'], s);
    assertIncludes('wire 未安装的编辑器跳过且可见', r.out, '跳过 Gemini CLI（未安装）');
    assert('wire 未安装的编辑器不创建文件', !fs.existsSync(path.join(s.tools, '.gemini', 'GEMINI.md')));
  }

  {
    // 编辑器已装（配置目录在）但从未建过指令文件 → 自动创建
    const s = sandbox();
    editorFiles(s);
    fs.mkdirSync(path.join(s.tools, '.gemini'), { recursive: true });
    const r = kom(['init', '--global'], s);
    const created = read(path.join(s.tools, '.gemini', 'GEMINI.md'));
    assert('wire 目录在而文件缺时自动创建指令文件', created !== null && created.includes('keep-one-memory:start'), created ?? 'null');
    assertIncludes('wire 自动创建有输出', r.out, 'Gemini CLI 已创建 GEMINI.md 并写入指针');
    assertIncludes('wire 自动创建带标题', created, '# GEMINI.md');
  }

  {
    // Qoder CN 的用户级规则文件是 ~/.qoder-cn/AGENTS.md：注册表必须有这个入口，wire 要写得进去
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.qoder-cn'), { recursive: true });
    kom(['init', '--global'], s);
    kom(['wire'], s);
    const md = read(path.join(s.tools, '.qoder-cn', 'AGENTS.md')) || '';
    assert('wire 写入 Qoder CN 的 AGENTS.md 指针', md.includes('keep-one-memory:start') && md.includes('收尾要写'), md.slice(0, 200));
  }

  {
    // 跨工具通用入口 ~/.agents/AGENTS.md：注册表必须有这条，wire 要写得进去。
    // Kimi 内核在品牌入口之后会并列加载 realHome/.agents/AGENTS.md——两处都写就是重复注入，
    // 所以 Kimi Code 自己那份不再创建，只保留通用入口（instructionsViaAgents）。
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.agents', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(s.tools, '.kimi-code'), { recursive: true });
    kom(['init', '--global'], s);
    kom(['wire'], s);
    const md = read(path.join(s.tools, '.agents', 'AGENTS.md')) || '';
    assert('wire 写入通用 .agents/AGENTS.md 指针', md.includes('keep-one-memory:start') && md.includes('收尾要写'), md.slice(0, 200));
    assert('继承型 Kimi 不再写第二份指针', !fs.existsSync(path.join(s.tools, '.kimi-code', 'AGENTS.md')));
    // 注册表断言（从 A1 组搬来：groups-f.mjs 已到 60KB 预警线）
    const baseSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'editors.mjs')) || '';
    assert('注册表同时登记通用 .agents 与 Kimi Code 入口',
      baseSrc.includes("'.agents/AGENTS.md'") && baseSrc.includes("'.kimi-code/AGENTS.md'"), baseSrc.slice(0, 200));
  }

  {
    // Step Code：全局入口在 agent 子目录（~/.stepcode/agent/AGENTS.md），wire 要能自动建文件
    const s = sandbox();
    fs.mkdirSync(path.join(s.tools, '.stepcode', 'agent'), { recursive: true });
    kom(['init', '--global'], s);
    kom(['wire'], s);
    const md = read(path.join(s.tools, '.stepcode', 'agent', 'AGENTS.md')) || '';
    assert('wire 写入 Step Code agent/AGENTS.md 指针', md.includes('keep-one-memory:start') && md.includes('收尾要写'), md.slice(0, 200));
  }

  {
    // 目录也不存在 → 不创建（不给未安装的编辑器留文件）
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    assert('wire 目录不存在时不创建指令文件', !fs.existsSync(path.join(s.tools, '.gemini', 'GEMINI.md')));
  }

  {
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    write(path.join(s.tools, '.trae', 'TRAE.md'), '# trae\n');
    write(path.join(s.tools, '.trae', 'TRAE2.md'), '# trae2\n');
    fs.mkdirSync(path.join(s.tools, '.cursor'), { recursive: true }); // 有目录、无文件 → 应自动创建
    write(path.join(s.home, 'editors.json'), JSON.stringify({
      entries: [
        { name: 'Trae', file: '.trae/TRAE.md' },
        { name: 'Tilde', file: '~/.trae/TRAE2.md' },
        { name: 'Dup', file: '.claude/CLAUDE.md' },
        { name: 'Cursor', file: '.cursor/AGENTS.md', dir: '.cursor' },
        { name: 'Ghost', file: '.ghost/none.md' },
        { bad: 'entry' },
      ],
    }));
    const r = kom(['wire'], s);
    assertIncludes('editors.json 自定义条目被写入', read(path.join(s.tools, '.trae', 'TRAE.md')), 'keep-one-memory:start');
    assertIncludes('editors.json ~/ 路径解析到配置根', r.out, 'Tilde 指针已写入');
    assertIncludes('editors.json ~/ 目标文件确有指针', read(path.join(s.tools, '.trae', 'TRAE2.md')), 'keep-one-memory:start');
    assertIncludes('editors.json 自定义 dir 缺文件时自动创建', read(path.join(s.tools, '.cursor', 'AGENTS.md')), 'keep-one-memory:start');
    assert('editors.json 与内置同路径去重', (read(claudeMd(s)).match(/keep-one-memory:start/g) || []).length === 1);
    assertIncludes('editors.json 不存在的条目提示跳过', r.out, '跳过 Ghost');
    assertIncludes('editors.json 缺 name/file 警告', r.out, '缺少 name/file');
  }

  // R7-15：自定义条目落点在登记面之外（TOOLS_HOME 与 KOM_HOME 都不含）——照写但必须点名
  {
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    const outsideFile = path.join(s.dir, 'outside', 'CUSTOM.md');
    fs.mkdirSync(path.dirname(outsideFile), { recursive: true });
    write(outsideFile, '# 自定义外部编辑器\n'); // 已存在的落点才会被 wire 处理（未安装则跳过）
    write(path.join(s.home, 'editors.json'), JSON.stringify({
      entries: [{ name: '自定义外部', file: outsideFile }],
    }));
    const r = kom(['wire'], s);
    assert('R7-15 越界自定义落点点名', /落点在已登记编辑器目录之外/.test(r.out + r.err), r.out + r.err);
    assert('R7-15 越界落点仍按用户明示路径写入', read(outsideFile)?.includes('keep-one-memory:start'), read(outsideFile) || '');
    // 单元只钉环境无关的结构断言：非自定义条目与空输入一律不点名。越界真值分支由上面的
    // wire E2E 覆盖（子进程环境里沙箱落点与 TOOLS_HOME/GLOBAL_HOME 真实分离）——
    // Windows 上 tmpdir 在用户主目录之下，进程级“越界”路径样本造不出来。
    const unit = !customTargetOutsideRoots({ custom: false, file: path.join(os.tmpdir(), 'r715', 'AGENTS.md') })
      && !customTargetOutsideRoots({ custom: true, file: '' })
      && !customTargetOutsideRoots(null);
    assert('R7-15 落点核验单元：非自定义与空输入一律不点名', unit === true, String(unit));
  }

  {
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    write(path.join(s.home, 'editors.json'), '{broken json');
    const r = kom(['wire'], s);
    assertIncludes('editors.json 坏 JSON 警告并回退内置', r.out, '解析失败');
    assertIncludes('editors.json 回退后仍更新内置入口', r.out, 'Claude Code');
  }

  {
    const s = sandbox();
    const r = kom(['init', '--global'], s);
    const ej = read(path.join(s.home, 'editors.json'));
    assert('init --global 自动创建 editors.json', r.code === 0 && ej !== null, r.err);
    let cfg = null;
    try { cfg = JSON.parse(ej); } catch {}
    assert('editors.json 模板为合法 JSON', !!cfg && typeof cfg === 'object');
    assert('editors.json 模板 entries 为空数组', Array.isArray(cfg?.entries) && cfg.entries.length === 0);
    assert('editors.json 模板含说明与样例', !!(cfg?._说明 && Array.isArray(cfg?._样例) && cfg._样例.length > 0));
    fs.mkdirSync(path.join(s.tools, '.editor-a'), { recursive: true }); // 样例目录存在也不该被当作已装编辑器
    const w = kom(['wire'], s);
    assert('editors.json 样例不被扫描（目录存在也不建文件）', read(path.join(s.tools, '.editor-a', 'AGENTS.md')) === null);
    assert('editors.json 样例名不进 wire 输出', !w.out.includes('示例编辑器A'), w.out);
  }

  {
    const s = sandbox();
    write(path.join(s.home, 'editors.json'), '{"entries":[{"name":"Mine","file":".mine/A.md","dir":".mine"}]}');
    const r = kom(['init', '--global'], s);
    assert('init --global 已有 editors.json 不覆盖', r.code === 0 && read(path.join(s.home, 'editors.json')).includes('"Mine"'), r.err);
  }

  {
    const s = sandbox();
    const file = claudeMd(s);
    write(file, '# x\n<!-- keep-one-memory:start -->\n残缺块无结束标记\n');
    const before = read(file);
    const r = kom(['wire'], s);
    assertIncludes('wire 残缺标记块警告', r.out, '残缺');
    assert('wire 残缺标记块不动文件', read(file) === before);
  }

  // ---------- init 项目 ----------
}

// ---------- 组 3：init 项目 ----------
function G3() {
  group('init 项目');

  {
    const s = sandbox({ git: true });
    const absent = path.join(s.dir, 'absent-home');
    const rw = kom(['init'], s, { home: absent });
    assert('项目 init 全局未建退出码 0', rw.code === 0, rw.err);
    assertIncludes('项目 init 警告全局缺失', rw.out, '全局记忆不存在');
    write(path.join(MEM(s), 'INDEX.md'), 'MY INDEX');
    kom(['init', '--global'], s);
    const r = kom(['init'], s);
    assert('项目 init 幂等：INDEX 保留', read(path.join(MEM(s), 'INDEX.md')) === 'MY INDEX');
    assertIncludes('项目 init 幂等提示已存在', r.out, '已存在');
    for (const f of ['INDEX.md', 'glossary.md', 'decisions.md', 'conventions.md', 'open-loops.md']) {
      assert(`项目 init 脚手架 ${f}`, read(path.join(MEM(s), f)) !== null);
    }
    assert('项目 init 建 log 目录', fs.existsSync(path.join(MEM(s), 'log')));
    const agents = read(path.join(s.proj, 'AGENTS.md'));
    assertIncludes('项目 init 写 AGENTS.md 指针', agents, 'keep-one-memory:start');
    assertIncludes('AGENTS.md 指针指向 .keep-memory', agents, '.keep-memory/INDEX.md');
    const register = read(path.join(s.home, 'projects.md'));
    assertIncludes('项目 init 登记到全局 projects.md', register, path.basename(s.proj));
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init', '--dir', 'docs/memory'], s);
    assert('init --dir 落在自定义目录', read(path.join(s.proj, 'docs', 'memory', 'INDEX.md')) !== null);
    assertIncludes('init --dir 指针用相对路径', read(path.join(s.proj, 'AGENTS.md')), 'docs/memory/INDEX.md');
    const r = kom(['recall'], s);
    assertIncludes('recall 能发现 docs/memory', r.out, path.join('docs', 'memory'));
  }

  // ---------- recall ----------
}

// ---------- 组 4：recall ----------
function G4() {
  group('recall');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['recall'], s);
    assertIncludes('recall 列全局 profile', r.out, 'profile.md');
    assertIncludes('recall 列项目 INDEX', r.out, 'INDEX.md');
    assertIncludes('recall 列 open-loops', r.out, 'open-loops.md');
    assert(!r.out.includes('LOG    '), 'recall 无日志时不列 LOG');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.rmSync(path.join(MEM(s), 'open-loops.md'));
    const r = kom(['recall'], s);
    assert('recall 缺失文件跳过', !r.out.includes('PROJECT' + ' '.repeat(0) + ' ' + MEM(s)) || !r.out.split('\n').some(l => l.startsWith('PROJECT') && l.includes('open-loops.md')));
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    const r = kom(['recall'], s, { cwd: s.home });
    assertIncludes('recall 无项目时只列全局', r.out, '仅加载全局层');
    assert(!r.out.split('\n').some(l => l.startsWith('PROJECT')), 'recall 无项目时无 PROJECT 行');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    // 把记忆文件本身提交掉，制造真正干净的工作区
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'memory files']);
    const r = kom(['recall'], s);
    assertIncludes('recall SCENE 含分支', r.out, 'branch=master');
    assertIncludes('recall SCENE 含最后提交', r.out, 'memory files');
    assert(!r.out.includes('现场纪律'), 'recall 工作区干净时无现场纪律');
    write(path.join(s.proj, 'b.md'), 'dirty');
    const r2 = kom(['recall'], s);
    assertIncludes('recall 有未提交时输出现场纪律', r2.out, '现场纪律');
    assertIncludes('recall SCENE 统计未提交数', r2.out, '未提交变更 1 个文件');
  }

  {
    const s = sandbox();
    kom(['init', '--global'], s);
    const r = kom(['recall'], s, { cwd: s.home });
    assert('recall 非 git 目录无 SCENE', !r.out.includes('SCENE'));
    assert('recall 非 git 目录 stderr 干净', r.err.trim() === '', r.err);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(40)}.md`), '# 旧\n');
    write(path.join(MEM(s), 'log', `${DAYS_AGO(20)}.md`), '# 上上个日志\n');
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`), '# 昨天日志\n');
    write(path.join(MEM(s), 'log', '2025-01.md'), '# 月度合并\n');
    write(path.join(MEM(s), 'log', `${TODAY}.md`), '# 今天\n');
    const r = kom(['recall', '--verbose'], s);
    const logs = r.out.split('\n').filter(l => l.startsWith('LOG')).map(l => path.basename(l.trim().split(' ').pop()));
    assert('recall 必读只取最近 1 个日志', logs.length === 1, JSON.stringify(logs));
    assert('recall 取最新的那份日志', logs[0] === `${TODAY}.md`, JSON.stringify(logs));
    assert('recall 月度日志不进必读（旧月度不入选）', !logs.includes('2025-01.md'), JSON.stringify(logs));
    assert('recall glossary 不进必读', !r.out.split('\n').some(l => l.startsWith('PROJECT') && l.includes('glossary.md')));
    assertIncludes('recall 按需行引导检索与直接读', r.out, '按需：kom search <关键词>');
    assertIncludes('recall 按需行仍列出按需文件', r.out, 'glossary.md / conventions.md / decisions.md / toolchain.md');

    // 只剩月度 + 更旧月度：月度文件本身可被发现（近 1 = 取最新一个月）
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    write(path.join(MEM(s2), 'log', '2025-01.md'), '# 一月\n');
    write(path.join(MEM(s2), 'log', '2025-03.md'), '# 三月\n');
    const r2 = kom(['recall'], s2);
    const logs2 = r2.out.split('\n').filter(l => l.startsWith('LOG')).map(l => path.basename(l.trim().split(' ').pop()));
    assert('recall 月度文件可被发现且取最新一个月', logs2.join(',') === '2025-03.md', JSON.stringify(logs2));
  }

  // ---------- log ----------
}

// ---------- 组 5：log ----------
function G5() {
  group('log');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['log', '完成登录页', '--focus', '登录接口联调'], s);
    assert('log 退出码 0', r.code === 0, r.err);
    const daily = read(path.join(MEM(s), 'log', `${TODAY}.md`));
    assertIncludes('log 默认进完成分区', daily, '完成登录页');
    const loops = read(path.join(MEM(s), 'open-loops.md'));
    assertIncludes('log --focus 刷新当前焦点', loops, '登录接口联调');
    const focusBody = loops.split(/^##\s*当前焦点.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('当前焦点分区仅一行在途项', (focusBody.match(/^- \[ \]/gm) || []).length === 1, JSON.stringify(focusBody));
    assertIncludes('当前焦点带日期', focusBody, `（${TODAY}）`);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['log', '第一条'], s);
    kom(['log', '第二条'], s);
    kom(['log', '踩坑结论', '--note'], s);
    kom(['log', '未竟事项', '--open'], s);
    const daily = read(path.join(MEM(s), 'log', `${TODAY}.md`));
    const done = daily.split('## 完成')[1].split('## ')[0];
    const note = daily.split('## 结论 / 踩坑')[1].split('## ')[0];
    const open = daily.split('## 未竟')[1];
    assert('log --note 进结论分区', note.includes('踩坑结论') && !done.includes('踩坑结论'));
    assert('log --open 进未竟分区', open.includes('未竟事项') && !done.includes('未竟事项'));
    const logPath = path.join(MEM(s), 'log', `${TODAY}.md`);
    const beforeConflict = read(logPath);
    const conflict = kom(['log', '冲突落点', '--note', '--open'], s);
    assert('log --note 与 --open 互斥拒收', conflict.code === 1, conflict.out + conflict.err);
    assert('log 冲突拒收后日志未改', read(logPath) === beforeConflict);
    assert('log 同日多条按序保留', done.indexOf('第一条') !== -1 && done.indexOf('第一条') < done.indexOf('第二条')
      && (done.match(/第一条/g) || []).length === 1, done);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['log', '没有焦点的一条'], s);
    assertIncludes('log 不带 --focus 输出警告', r.out, '未刷新 open-loops 当前焦点');
  }

  {
    const s = sandbox({ git: true });
    kom(['init'], s); // 全局未建
    kom(['log', '自愈登记'], s);
    kom(['init', '--global'], s);
    kom(['log', '建全局后第一条'], s);
    const register = read(path.join(s.home, 'projects.md'));
    assert('log 自愈补登记到 projects.md', register.includes(`| ${path.basename(s.proj)} |`), register);
    assert('log 刷新最近活跃为今天', register.includes(`| ${TODAY} |`), register);
  }

  {
    const s = sandbox();
    const r = kom(['log', '无项目'], s);
    assert('log 无项目退出码 1', r.code === 1);
    assertIncludes('log 无项目报错', r.err, '未找到项目记忆');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['log'], s);
    assert('log 空摘要退出码 1', r.code === 1);
    assertIncludes('log 空摘要提示用法', r.out + r.err, '用法');
    const r2 = kom(['log', 'x', '--focus'], s);
    assert('log --focus 缺值报错退出码 1（不静默忽略）', r2.code === 1 && (r2.out + r2.err).includes('需要一个值'), r2.out + r2.err);
  }

  // ---------- focus ----------
}

// ---------- 组 6：focus ----------
function G6() {
  group('focus');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '重构登录模块'], s);
    kom(['focus', '联调支付接口'], s);
    const loops = read(path.join(MEM(s), 'open-loops.md'));
    assertIncludes('focus 可反复刷新（后者生效）', loops, '联调支付接口');
    const focusBody = loops.split(/^##\s*当前焦点.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    const nextBody = loops.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('旧焦点移出当前焦点分区', !focusBody.includes('重构登录模块'), focusBody);
    const daily = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assertIncludes('默认换防：旧焦点进当日 log「换防」区', daily, '## 换防');
    assertIncludes('换防条目带被取代标记', daily, '（被新焦点取代）重构登录模块');
    assert('旧焦点不再进「下一步」', !nextBody.includes('重构登录模块') && !nextBody.includes('接自焦点'), nextBody);
    const register = read(path.join(s.home, 'projects.md'));
    assert('focus 刷新最近活跃', register.includes(`| ${TODAY} |`), register);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['focus'], s);
    assert('focus 无参数退出码 1', r.code === 1);
    fs.rmSync(path.join(MEM(s), 'open-loops.md'));
    const r2 = kom(['focus', '没有接力棒'], s);
    assert('focus 文件缺失退出码 1（不再静默成功）', r2.code === 1 && r2.out.includes('跳过焦点刷新'), r2.out + r2.err);
  }

  // ---------- status ----------
}

// ---------- 组 7：status ----------
function G7() {
  group('status');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '真实在途事项'], s);
    write(path.join(MEM(s), 'glossary.md'), read(path.join(MEM(s), 'glossary.md'))
      + '\n| MT 卡 | 本项目指特殊卡牌 | 2026-01-01 |\n');
    write(path.join(MEM(s), 'decisions.md'), read(path.join(MEM(s), 'decisions.md'))
      + '\n### 2026-01-01 · 选 Zustand\n- 决定：Zustand\n');
    write(path.join(MEM(s), 'glossary.md'), read(path.join(MEM(s), 'glossary.md')) + '\n- 倾向 zod [待确认]\n');
    kom(['recall'], s); // 直改记忆层后按缺省对账纪律先重读，再走 kom 写
    kom(['log', '记一笔'], s);
    const r = kom(['status', '--metrics'], s);
    assertIncludes('status 术语计数过滤占位行', r.out, '术语 1 条');
    assert('status 决策行带体积', /决策 1 条（\d+\.\dKB）/.test(r.out), r.out);
    assertIncludes('status 未竟计数过滤占位行', r.out, '未竟事项 1 条');
    assertIncludes('status 待确认计数', r.out, '待确认 1 条');
    assert('status 报实际注入载荷与软预算', /实际注入载荷 \d+B（\d+\.\dKB）\/ 软预算 20KB · 必读文件 \d+B · 摘要 \d+B · 提醒 \d+B · 现场 \d+B · 数据 \d+B · 最大 (?:必读文件|摘要|提醒|现场|数据) \d+B/.test(r.out), r.out);
    assertIncludes('status 最近日志今天', r.out, `最近日志：${TODAY}（今天）`);
    assertIncludes('status 全局最后更新', r.out, '全局最后更新');
    assertIncludes('status 已登记项目数', r.out, '已登记项目：1 个');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'), '# 接力棒\n\n## 下一步\n\n' + '- 待办：内容若干，模拟超重接力棒的一行\n'.repeat(1400));
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'budget.loadKB': 1 }));
    const r = kom(['status', '--metrics'], s);
    assertIncludes('status 实际注入载荷超软预算告警', r.out, '实际注入载荷超软预算');
    assert('status 超预算点名最大分类', /最大 (?:必读文件|摘要|提醒|现场) \d+B/.test(r.out), r.out);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['log', '旧日志'], s);
    fs.renameSync(path.join(MEM(s), 'log', `${TODAY}.md`), path.join(MEM(s), 'log', `${DAYS_AGO(10)}.md`));
    const r = kom(['status', '--metrics'], s);
    assertIncludes('status 7 天无日志告警', r.out, '天没有日志');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.rmSync(path.join(s.home, 'toolchain.md'));
    const r = kom(['status', '--metrics'], s);
    assertIncludes('status 列出全局缺失文件', r.out, 'toolchain.md');
  }

  {
    const s = sandbox();
    const r = kom(['status', '--metrics'], s, { home: path.join(s.dir, 'absent-home') });
    assert('status 全局缺失且无项目退出码 1', r.code === 1, `code=${r.code}`);
    assertIncludes('status 全局缺失提示 init', r.out, 'kom init --global');
  }

  // ---------- 跨机器现场声明（recall 判读升级） ----------
}

// ---------- 组 8：跨机器现场声明（recall 判读升级） ----------
function G8() {
  group('跨机器现场声明（recall 判读升级）');

  {
    const s = sandbox({ git: true });
    declarationSandbox(s, '- 现场：origin/feat-s12 @ a1b2c3，2 commits wip 已推');
    const r = kom(['recall'], s);
    assertIncludes('recall 声明已推远程 → 回显原文', r.out, 'origin/feat-s12');
    assertIncludes('recall 声明已推远程 → 提示 fetch 勿重做', r.out, '先 git fetch');
    assert('recall 声明在场且现场干净 → 不误报接力棒过期', !r.out.includes('接力棒可能过期'));
  }

  {
    const s = sandbox({ git: true });
    declarationSandbox(s, '- 现场：未提交改动仅在办公室机，本机勿动代码');
    const r = kom(['recall'], s);
    assertIncludes('recall 声明在另一台机器 → 提示勿动', r.out, '另一台机器');
    assertIncludes('recall 声明在另一台机器 → 回显原文', r.out, '仅在办公室机');
  }

  {
    const s = sandbox({ git: true });
    declarationSandbox(s, '- 现场：origin/feat-s12 @ a1b2c3，2 commits wip 已推');
    write(path.join(s.proj, 'wip.md'), 'x'); // 本机也冒出未提交改动
    const r = kom(['recall'], s);
    assertIncludes('本机有未提交 → 现场纪律仍优先', r.out, '接力棒可能过期');
    assert('本机有未提交 → 不出跨机器提示', !r.out.includes('跨机器声明'));
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'chore(memory): init']);
    const r = kom(['recall'], s);
    assert('现场干净且无声明 → 无跨机器行', !r.out.includes('跨机器声明'));
  }

  // ---------- 快照对账：MEMVER 指纹 / 并行会话检测 ----------
}

// ---------- 组 9：快照对账：MEMVER 指纹 / 并行会话检测 ----------
function G9() {
  group('快照对账：MEMVER 指纹 / 并行会话检测');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const m1 = kom(['recall'], s).out.match(/MEMVER ([0-9a-f]{8})/);
    assert('recall 输出 MEMVER 指纹', !!m1);
    assertIncludes('status 输出 MEMVER 与最后修改时刻', kom(['status', '--metrics'], s).out, 'MEMVER');
    kom(['focus', '手工焦点A'], s);
    const m2 = kom(['recall'], s).out.match(/MEMVER ([0-9a-f]{8})/);
    assert('记忆写入后 MEMVER 随之变化', m1 && m2 && m1[1] !== m2[1], `${m1 && m1[1]} -> ${m2 && m2[1]}`);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, '# 未竟事项\n\n## 当前焦点\n\n- [ ] 执行 B1 · W9 卡九\n\n## 下一步\n');
    assertIncludes('在途焦点 + 新鲜 mtime → recall 并行提示', kom(['recall'], s).out, '疑似有并行会话');
    const old = new Date(Date.now() - 15 * 60000);
    fs.utimesSync(loops, old, old);
    assert('接力棒过期（15 分钟前）→ 无并行提示', !kom(['recall'], s).out.includes('疑似有并行会话'));
    const loops2 = path.join(MEM(s), 'open-loops.md');
    write(loops2, '# 未竟事项\n\n## 当前焦点\n\n- [ ] 普通焦点不是在途形态\n\n## 下一步\n');
    assert('普通焦点形态 → 无并行提示', !kom(['recall'], s).out.includes('疑似有并行会话'));
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'), '# 未竟事项\n\n## 当前焦点\n\n- [ ] 执行 B1 · W9 卡九\n\n## 下一步\n');
    const r = kom(['focus', '手工抢焦点'], s);
    assertIncludes('手工抢在途焦点 → 并行告警', r.out + r.err, '并行告警');
    assertIncludes('告警回显被抢的原焦点', r.out + r.err, '执行 B1 · W9 卡九');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'PB'], s);
    kom(['batch', 'add', 'W9', '卡九'], s);
    const rs = kom(['batch', 'start', 'W9'], s);
    assert('batch start 内部流转不触发并行告警', !(rs.out + rs.err).includes('并行告警'));
    const rd = kom(['batch', 'done', 'W9'], s);
    assert('batch done 紧接流转不触发并行告警', !(rd.out + rd.err).includes('并行告警'));
  }

  {
    const s = sandbox({ git: true });
    declarationSandbox(s, '- 现场：改动在办公室机，未推');
    const r = kom(['recall'], s);
    assertIncludes('否定形态（未推）→ 判为在别机勿动', r.out, '另一台机器');
    assertIncludes('否定形态声明回显原文', r.out, '未推');
    assert('否定形态不误判为已推远程', !r.out.includes('已推远程'));
  }

  {
    // 触发词契约：现场行不含任何触发词 → 不出跨机器提示（兜底是 agent 通读接力棒）
    const s = sandbox({ git: true });
    declarationSandbox(s, '- 现场：今天的进展都记在日报里了');
    assert('无触发词的现场行 → 不出跨机器提示', !kom(['recall'], s).out.includes('跨机器声明'));
  }

  // ---------- 非 git 项目降级显式化 ----------
}

// ---------- 组 10：非 git 项目降级显式化 ----------
function G10() {
  group('非 git 项目降级显式化');

  {
    const s = sandbox({}); // 无 git
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['recall'], s);
    assertIncludes('非 git 项目 recall 输出降级提示', r.out, '非 git 目录');
    assertIncludes('非 git 下 MEMVER 仍可用', r.out, 'MEMVER');
    assert('非 git 下无 SCENE 输出行', !r.out.includes('SCENE  branch'));
    write(path.join(s.proj, 'doc.md'), '- [ ] NG 卡\n');
    const d = kom(['drift', 'doc.md'], s);
    assertIncludes('非 git drift 显式警告', d.out + d.err, '无从对账');
    assert('非 git drift 不误报发现漂移', d.code === 0);
  }

  {
    // D-08：git 不可用不能伪装成「非 git 目录」或「工作区干净」
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const empty = path.join(s.dir, 'empty-bin');
    fs.mkdirSync(empty, { recursive: true });
    const r = kom(['recall'], s, { env: { PATH: empty, Path: empty } });
    assert('git 不可用时 recall 仍成功', r.code === 0, r.out + r.err);
    assertIncludes('git 不可用明说现场不可用', r.out, '现场不可用');
    assert('git 不可用不误报非 git 目录', !r.out.includes('非 git 目录'), r.out);
  }

  // ---------- batch / release / drift ----------
}

// ---------- 组 11：batch / release / drift ----------
function G11() {
  group('batch / release / drift');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['batch', 'new', 'S12P2A', '--doc', 'doc/audit/排期.md §17'], s);
    assert('batch new 退出码 0', r.code === 0, r.err);
    const files = fs.readdirSync(path.join(MEM(s), 'batches'));
    assert('batch new 生成批次文件', files.some(f => f.endsWith('-S12P2A.md')), files.join(','));
    assert('batch new 二次建立被拒', kom(['batch', 'new', '另一个'], s).code === 1);
    assert('batch add W9', kom(['batch', 'add', 'W9', '连接生命周期三收口'], s).code === 0);
    assert('batch add W10', kom(['batch', 'add', 'W10', '会话超时收敛'], s).code === 0);
    assert('batch 卡号重复退出码 1', kom(['batch', 'add', 'W9', '重复'], s).code === 1);
    assert('batch start 成功', kom(['batch', 'start', 'W9'], s).code === 0);
    assertIncludes('batch start 刷新焦点', read(path.join(MEM(s), 'open-loops.md')), '执行 S12P2A · W9');
    assert('batch 一次一卡：start 第二卡退出码 1', kom(['batch', 'start', 'W10'], s).code === 1);
    assert('batch done 未在途卡退出码 1', kom(['batch', 'done', 'W10'], s).code === 1);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'B1', '--doc', 'doc/schedule.md'], s);
    kom(['batch', 'add', 'W9', '卡九'], s);
    kom(['batch', 'add', 'W10', '卡十'], s);
    kom(['batch', 'start', 'W9'], s);
    const r = kom(['batch', 'done', 'W9', '--ver', '0.0.204', '--residue', '排期回写待补'], s);
    assert('batch done 成功', r.code === 0, r.err);
    const loops = read(path.join(MEM(s), 'open-loops.md'));
    assertIncludes('batch done 水位自动推进（版本+残留）', loops, 'W9 ✅(0.0.204，排期回写待补) → 下一步 W10');
    const bf = fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('-B1.md'));
    const content = read(path.join(MEM(s), 'batches', bf));
    assertIncludes('batch done 记录闭环残留', content, '- W9：排期回写待补');
    kom(['batch', 'start', 'W10'], s);
    kom(['batch', 'done', 'W10'], s);
    assertIncludes('batch 最后一卡完成播报', read(path.join(MEM(s), 'open-loops.md')), '全部 2 卡完成 ✅（残留 1 条待清');
    const close = kom(['batch', 'close'], s);
    assert('batch close 带残留仍成功（警告不阻塞）', close.code === 0 && close.out.includes('残留 1 条'), close.out + close.err);
    assert('batch close 移除当前指针', !fs.existsSync(path.join(MEM(s), 'batches', '.current')));
    assertIncludes('batch close 摘要入日志', read(path.join(MEM(s), 'log', `${TODAY}.md`)), '批次 B1 关闭');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'B2'], s);
    kom(['batch', 'add', 'K1', '卡一'], s);
    kom(['batch', 'residue', 'K1', '等依赖'], s);
    const list = kom(['batch', 'list'], s);
    assertIncludes('batch list 显示残留', list.out, '- K1：等依赖');
    kom(['batch', 'residue', 'K1', '--clear'], s);
    assert('batch residue --clear 生效', !kom(['batch', 'list'], s).out.includes('等依赖'));
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['tag', 'v0.0.1']);
    write(path.join(s.proj, 'f.md'), 'x');
    g(['add', '.']);
    g(['commit', '-qm', 'feat: 新功能X']);
    const r = kom(['release', '0.0.205', '--doc', 'doc/排期.md'], s);
    assert('release 成功', r.code === 0, r.err);
    const bf = fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.includes('release-0.0.205'));
    const content = read(path.join(MEM(s), 'batches', bf));
    assertIncludes('release --doc 写入权威文档行', content, '> 权威文档：doc/排期.md');
    assertIncludes('release 预填标准卡 changelog', content, '- [ ] changelog');
    assertIncludes('release 预填标准卡 writeback', content, '- [ ] writeback');
    assertIncludes('release 变更区自上一 tag', content, '## 变更（自 v0.0.1）');
    assertIncludes('release 变更区预填提交', content, 'feat: 新功能X');
    assertIncludes('release 批次为当前批次', kom(['batch', 'list'], s).out, 'release-0.0.205');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const doc = path.join(s.proj, 'doc', 'audit', '排期.md');
    write(doc, '# 排期\n\n## 17\n\n- [ ] W9 连接生命周期\n- [ ] W10 会话超时\n- [x] W8 已完成\n');
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'docs: 排期']);
    write(path.join(s.proj, 'w9.md'), 'x');
    g(['add', '.']);
    g(['commit', '-qm', 'fix: W9 连接生命周期三收口完成']);
    const r = kom(['drift', 'doc/audit/排期.md'], s);
    assert('drift 发现半空卡退出码 2（待回写，非错误）', r.code === 2, `code=${r.code}\nout=${r.out}`);
    assertIncludes('drift 点名 W9', r.out, '疑似已落地未回写：W9');
    assert('drift 已勾选卡不报', !r.out.includes('W8'));
    write(path.join(s.proj, 'doc', 'audit', '排期2.md'), '# 排期2\n\n- [x] W9 完成\n');
    g(['add', '.']);
    g(['commit', '-qm', 'docs: 排期2']);
    assert('drift 无未勾卡退出码 0', kom(['drift', 'doc/audit/排期2.md'], s).code === 0);
    kom(['batch', 'new', 'DR', '--doc', 'doc/audit/排期.md'], s);
    const r3 = kom(['drift'], s);
    assert('drift 默认取批次权威文档', r3.code === 2 && r3.out.includes('疑似已落地未回写：W9'), `code=${r3.code}`);
  }

  {
    // --doc 带人类注释（"路径 §17"）时 drift 仍能解析
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const doc = path.join(s.proj, 'doc', '排期.md');
    write(doc, '# 排期 §17\n\n- [ ] W9 连接生命周期\n');
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'docs: 排期']);
    write(path.join(s.proj, 'w9.md'), 'x');
    g(['add', '.']);
    g(['commit', '-qm', 'fix: W9 落地']);
    kom(['batch', 'new', 'ANNO', '--doc', 'doc/排期.md §17'], s);
    const r = kom(['drift'], s);
    assert('drift 容忍 --doc 中的节注解', r.code === 2 && r.out.includes('疑似已落地未回写：W9'), `code=${r.code}\nout=${r.out}`);
  }

  {
    // 基线 = 最后一次勾选态变化的提交：无关文档 touch（改注释）不重置基线，更早的半空卡不漏检
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const doc = path.join(s.proj, 'd.md');
    write(doc, '# d\n\n- [ ] W9 卡九\n');
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'docs: 排期']);
    write(path.join(s.proj, 'w9.js'), 'x');
    g(['add', '.']);
    g(['commit', '-qm', 'fix: W9 落地']);
    write(doc, '# d\n\n> 改个错别字注释\n\n- [ ] W9 卡九\n');
    g(['add', '.']);
    g(['commit', '-qm', 'docs: 注释（不动勾选态）']);
    const r = kom(['drift', 'd.md'], s);
    assert('drift 基线不受无关文档 touch 影响', r.code === 2 && r.out.includes('疑似已落地未回写：W9'), `code=${r.code}\nout=${r.out}`);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    assert('drift 无参数无批次退出码 1', kom(['drift'], s).code === 1);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const victim = path.join(s.proj, 'VICTIM.md');
    write(victim, '# 受害文件\n\n> 状态：进行中\n\n正文\n');
    const before = read(victim);
    const r = kom(['batch', 'adopt', path.join('..', '..', 'VICTIM.md')], s);
    assert('batch adopt 拒绝路径穿越', r.code === 1, r.out + r.err);
    assert('batch adopt 拒收后外部文件未改', read(victim) === before);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const victim = path.join(s.proj, 'VICTIM2.md');
    write(victim, '# 受害文件\n\n> 状态：进行中\n');
    kom(['batch', 'new', 'REAL'], s);
    write(path.join(MEM(s), 'batches', '.current'), '../../VICTIM2.md\n');
    const before = read(victim);
    const r = kom(['batch', 'list'], s);
    assert('非法 .current 被忽略并自愈到真实批次', r.code === 0 && r.out.includes('批次：REAL') && !r.out.includes('批次：VICTIM2'), r.out + r.err);
    assert('非法 .current 未让外部文件被改写', read(victim) === before);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['batch', 'new', 'X\n- [x] INJECTED'], s);
    assert('batch new 多行名称退出码 0', r.code === 0, r.out + r.err);
    const bf = fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('.md'));
    const content = read(path.join(MEM(s), 'batches', bf));
    assert('batch new 多行名称不注入伪卡片', !content.split(/\r?\n/).some(l => l === '- [x] INJECTED'), content);
    assertIncludes('batch new 名称单行化', content, '# 批次：X - [x] INJECTED');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['release', '1.0\n- [x] FAKE'], s);
    assert('release 多行版本退出码 0', r.code === 0, r.out + r.err);
    const bf = fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.includes('release-1.0'));
    const content = read(path.join(MEM(s), 'batches', bf));
    assert('release 多行版本不注入伪卡片', !content.split(/\r?\n/).some(l => l === '- [x] FAKE'), content);
    assertIncludes('release 版本单行化进 tag 卡', content, '打 tag 1.0 - [x] FAKE 并推送');
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'NB'], s);
    kom(['batch', 'add', 'K1', '卡一'], s);
    kom(['batch', 'start', 'K1'], s);
    fs.rmSync(path.join(MEM(s), 'open-loops.md'));
    kom(['recall'], s); // 删除后重读，刷新 last-read 基线，让 CAS 放行以测试焦点前置检查
    const r = kom(['batch', 'done', 'K1'], s);
    assert('接力棒缺失时 batch done 退出码 1', r.code === 1, r.out + r.err);
    const bf = fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('-NB.md'));
    assertIncludes('batch done 拒写后卡片仍在途', read(path.join(MEM(s), 'batches', bf)), '- [~] K1');
    assert('接力棒缺失时 batch close 也拒写', kom(['batch', 'close', '--force'], s).code === 1);
  }

  // R10/R11/R03：子进程内注入一次性 I/O 故障，不污染真实 HOME 或其它组。
  const runInjected = (s, args, hook = '', direct = '') => {
    const code = `import fs from 'node:fs'; ${hook}
      process.argv = [process.execPath, ${JSON.stringify(KOM)}, ...${JSON.stringify(args)}];
      ${direct || `await import(${JSON.stringify(pathToFileURL(KOM).href)});`}`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
  };
  const setup = () => {
    const s = sandbox();
    kom(['init'], s);
    kom(['batch', 'new', 'TX'], s);
    kom(['batch', 'add', 'K1', '卡一'], s);
    return s;
  };
  const paths = s => {
    const dir = path.join(MEM(s), 'batches');
    return [path.join(dir, read(path.join(dir, '.current')).trim()),
      path.join(MEM(s), 'open-loops.md'), path.join(MEM(s), 'log', `${TODAY}.md`),
      path.join(dir, '.current'), path.join(MEM(s), '.kom-writer.json'), path.join(MEM(s), '.kom-lastver.json')];
  };
  for (const id of ['', ' ', 'A B', 'A\tB', 'A\n- [x] EVIL', '\u00a0A']) {
    const s = setup();
    const p = paths(s);
    fs.rmSync(p[3]);
    const before = read(p[0]);
    const r = runInjected(s, [], '', `const { batchAddCard } = await import(${JSON.stringify(pathToFileURL(path.join(path.dirname(KOM), 'lib', 'batch.mjs')).href)});
      batchAddCard({ root: process.cwd(), memDir: ${JSON.stringify(MEM(s))} }, ${JSON.stringify(id)}, '描述');`);
    assert(`R10 API 拒绝非法卡号 ${JSON.stringify(id)} 且不认领`, r.code === 1 && read(p[0]) === before && read(p[3]) === null, r.out + r.err);
    const cli = kom(['batch', 'add', id, '描述'], s);
    assert(`R10 CLI 拒绝非法卡号 ${JSON.stringify(id)} 且不认领`, cli.code === 1 && read(p[0]) === before && read(p[3]) === null, cli.out + cli.err);
  }
  {
    const s = setup();
    const p = paths(s);
    write(p[0], read(p[0]).replace('- [ ] K1 卡一', '- [ ] K1\t卡一'));
    kom(['memver'], s);
    assert('R10 读取卡号按非空白 token', kom(['batch', 'start', 'K1'], s).code === 0);
  }
  for (const header of ['> 状态：进行中', '> 开始：某日 · 状态：进行中 · 备注：保留']) {
    const s = setup();
    const p = paths(s);
    write(p[0], read(p[0]).replace(/^> 开始：.*$/m, header));
    kom(['memver'], s);
    const r = kom(['batch', 'close', '--force'], s);
    assert(`R11 可关闭兼容头 ${header}`, r.code === 0 && read(p[0]).includes('状态：已关闭') && !read(p[0]).includes('状态：进行中'), r.out + r.err);
    if (header.includes('备注')) assertIncludes('R11 关闭保留行内备注', read(p[0]), '备注：保留');
  }
  for (const header of ['> 状态：进行中\n> 状态：已关闭', '> 状态：未知', '> 状态：已关闭\n> 状态：已关闭', '> 状态：进行中 状态：进行中']) {
    const s = setup();
    const p = paths(s);
    write(p[0], read(p[0]).replace(/^> 开始：.*$/m, header));
    kom(['memver'], s);
    const before = p.map(read);
    const r = kom(['batch', 'close', '--force'], s);
    assert(`R11 异常状态拒绝且不清指针 ${header}`, r.code === 1 && p.slice(0, 4).every((f, i) => read(f) === before[i]), r.out + r.err);
  }
  {
    // R11：关闭后 list 不能再把已关闭批次当成在途；外部还原旧指针也会被忽略并清除
    const s = setup();
    const p = paths(s);
    kom(['memver'], s);
    assert('R11 close 成功', kom(['batch', 'close', '--force'], s).code === 0);
    const list = kom(['batch', 'list'], s);
    assert('R11 close 后 list 不复活已关闭批次', list.code === 1 && read(p[3]) === null, list.out + list.err);
    write(p[3], `${path.basename(p[0])}\n`);
    const stale = kom(['batch', 'list'], s);
    assert('R11 已关闭指针被忽略并自愈', stale.code === 1 && read(p[3]) === null, stale.out + stale.err);
    write(p[3], `${path.basename(p[0])}\n`);
    const add = kom(['batch', 'add', 'K9', '复活卡'], s);
    assert('R11 已关闭批次不能被写入复活', add.code === 1 && !read(p[0]).includes('K9'), add.out + add.err);
  }
  for (const sub of ['start', 'done', 'close']) {
    for (const existingLog of sub === 'close' ? [false, true] : [false]) {
      const points = sub === 'close' ? ['batch', 'log1', ...(existingLog ? [] : ['log2']), 'loops', 'pointer'] : ['batch', 'loops'];
      for (const point of points) {
        const s = setup();
        if (sub === 'done') kom(['batch', 'start', 'K1'], s);
        const p = paths(s);
        if (existingLog) write(p[2], '# 当日\n\n## 完成\n\n- 既有摘要\n');
        kom(['memver'], s);
        const before = p.map(read);
        const target = point === 'batch' ? p[0] : point === 'loops' ? p[1] : point === 'pointer' ? p[3] : p[2];
        const hook = point === 'pointer'
          ? `const orig = fs.rmSync; let hit = false; fs.rmSync = function(f, ...a) { if (!hit && String(f) === ${JSON.stringify(target)}) { hit = true; throw new Error('injected pointer'); } return orig.call(this, f, ...a); };`
          : `const orig = fs.renameSync; let count = 0; fs.renameSync = function(a, b) { if (String(b) === ${JSON.stringify(target)} && ++count === ${point === 'log2' ? 2 : 1}) throw new Error('injected rename'); return orig.call(this, a, b); };`;
        const args = ['batch', sub, ...(sub === 'close' ? ['--force'] : ['K1']), ...(sub === 'done' ? ['--residue', '只记一次'] : [])];
        const r = runInjected(s, args, hook);
        const label = `R03 ${sub}/${point}/日志${existingLog}`;
        assert(`${label} 故障拒绝`, r.code === 1, r.out + r.err);
        assert(`${label} 全文件严格回滚`, p.every((f, i) => read(f) === before[i]), p.filter((f, i) => read(f) !== before[i]).join(','));
        assert(`${label} 无成功回显`, !/已刷新 open-loops|批次已关闭/.test(r.out), r.out);
        const retry = kom(args, s);
        assert(`${label} 原命令可重试`, retry.code === 0, retry.out + retry.err);
        if (sub === 'close') assert(`${label} 关闭摘要恰一次`, (read(p[2])?.match(/批次 TX 关闭/g) || []).length === 1);
        if (sub === 'done') assert(`${label} 残留恰一次`, (read(p[0])?.match(/- K1：只记一次/g) || []).length === 1);
      }
    }
  }

  // ---------- harvest：现成知识采集 ----------
}

// ---------- 组 12：harvest：现成知识采集 ----------
function G12() {
  group('harvest：现成知识采集');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'AGENTS.md'),
      '# 项目说明\n\n<!-- keep-one-memory:start -->\n- 指针块内容不该被采集\n<!-- keep-one-memory:end -->\n\n- 提交信息用中文\n- 用 pnpm 不用 npm\n');
    write(path.join(s.proj, '.cursorrules'), '组件放 src/components\n');
    // 夹具日期必须相对当下计算：硬编码日历日期会随时间滚出 7 天窗口（2026-09-18 实测翻车）
    write(path.join(s.proj, '.workbuddy', 'memory', `${DAYS_AGO(3)}.md`), '# 工具记忆\n\n- jdoot 分析的关键结论在本文件\n');
    write(path.join(s.proj, '.workbuddy', 'memory', '2026-01-01.md'), '# 太旧的工具记忆不该被采集\n');
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    write(path.join(s.proj, 'x.ts'), 'x');
    g(['add', '.']);
    g(['commit', '-qm', 'feat: 首个功能落地']);
    kom(['init'], s);
    const r = kom(['harvest'], s);
    assert('harvest 退出码 0', r.code === 0, r.err);
    const rep = path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`);
    const c = read(rep);
    assert('harvest 生成候选区报告', c !== null);
    assertIncludes('采集 AGENTS.md 自有内容', c, '提交信息用中文');
    assert('剔除 kom 指针块', !c.includes('指针块内容不该被采集'));
    assertIncludes('采集 .cursorrules', c, '组件放 src/components');
    assertIncludes('采集工具记忆目录（窗口内）', c, 'jdoot 分析的关键结论在本文件');
    assert('窗口外的工具记忆被过滤', !c.includes('太旧的工具记忆不该被采集'));
    assertIncludes('采集 git 近史提交主题', c, 'feat: 首个功能落地');
    assertIncludes('报告标明候选区属性', c, '候选区');
  }

  {
    // init 自动轻量采集：装 kom 前已存在的 CLAUDE.md 被收进候选区；候选区默认不入 git
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'CLAUDE.md'), '# 旧工具留下的约定\n\n- 缩进统一两格\n');
    write(path.join(s.proj, '.gitignore'), 'node_modules\n');
    kom(['init'], s);
    const c = read(path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`));
    assert('init 自动采集生成报告', c !== null);
    assertIncludes('采集既有 CLAUDE.md', c, '缩进统一两格');
    assertIncludes('报告里有 git 近史分区', c, 'git 近 7 天');
    assertIncludes('init 自动把候选区加进 .gitignore', read(path.join(s.proj, '.gitignore')), '.keep-memory/local/');
    assertIncludes('status 提醒候选区待提炼', kom(['status', '--metrics'], s).out, '待提炼');
  }

  {
    // 旧版候选区位置（.keep-memory/harvest/）→ status 提示迁移
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'harvest', '2026-09-01.md'), '# 旧候选区\n');
    assertIncludes('status 发现旧版候选区提示迁移', kom(['status', '--metrics'], s).out, '挪到');
  }

  {
    // A5：候选区位置被同名文件占位（ENOTDIR）→ status 按无候选跳过，不抛未捕获英文错
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.rmSync(path.join(MEM(s), 'local', 'harvest'), { recursive: true, force: true });
    write(path.join(MEM(s), 'local', 'harvest'), '同名文件占位\n');
    write(path.join(MEM(s), 'harvest'), '旧版位置同名文件\n');
    const r = kom(['status'], s);
    assert('A5 harvest 同名文件不抛英文错且退出 0', r.code === 0
      && !/ENOTDIR|EISDIR|Error:/.test(r.out + r.err), r.out + r.err);
  }

  {
    // 无可采集（无指令文件、无 git）→ 不建报告
    const s = sandbox({});
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['harvest'], s);
    assert('无可采集退出码 0', r.code === 0, r.err);
    assertIncludes('无可采集时明确说明', r.out, '没有可采集');
    assert('无可采集不建报告文件', !fs.existsSync(path.join(MEM(s), 'local', 'harvest')));
  }

  // ---------- memver / --if-ver 写前校验 ----------
}

// ---------- 组 13：memver / --if-ver 写前校验 ----------
function G13() {
  group('memver / --if-ver 写前校验');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const mv = kom(['memver'], s);
    const v1 = mv.out.match(/MEMVER ([0-9a-f]{8})/)?.[1];
    assert('memver 子命令输出指纹', !!v1, mv.out + mv.err);
    const loops = path.join(MEM(s), 'open-loops.md');
    // 云盘同步只改 mtime、不改内容 → 指纹必须纹丝不动
    const old = new Date(Date.now() - 3600 * 1000);
    fs.utimesSync(loops, old, old);
    const vSame = kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    assert('memver 用内容哈希：mtime 漂移不换指纹', vSame === v1, `${v1} -> ${vSame}`);
    // 机械状态文件不掺指纹
    write(path.join(MEM(s), '.kom-writer.json'), JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'focus' }));
    assert('memver 不掺机械状态文件', kom(['memver'], s).out.includes(v1));
    // --if-ver 写前校验（CAS）
    const rf = kom(['focus', 'F1', '--if-ver', v1], s);
    assert('focus --if-ver 匹配时写入成功', rf.code === 0, rf.err);
    const rf2 = kom(['focus', 'F2', '--if-ver', v1], s);
    assert('focus --if-ver 过期指纹拒写退出码 1', rf2.code === 1, rf2.out + rf2.err);
    assertIncludes('拒写时说明指纹变化', rf2.out + rf2.err, 'MEMVER 已从');
    assert('拒写未改动接力棒', !read(loops).includes('F2'));
    const v2 = kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    assert('memver 指纹随写入变化', v2 !== v1);
    const rl = kom(['log', '对账后一笔', '--if-ver', v2], s);
    assert('log --if-ver 匹配时成功', rl.code === 0, rl.err);
  }

  // ---------- search 跨层检索 ----------
}

export const groups = [
  { n: 1, fn: G1 },
  { n: 2, fn: G2 },
  { n: 3, fn: G3 },
  { n: 4, fn: G4 },
  { n: 5, fn: G5 },
  { n: 6, fn: G6 },
  { n: 7, fn: G7 },
  { n: 8, fn: G8 },
  { n: 9, fn: G9 },
  { n: 10, fn: G10 },
  { n: 11, fn: G11 },
  { n: 12, fn: G12 },
  { n: 13, fn: G13 },
];
