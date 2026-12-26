// groups-cu.mjs — 组 287：踩坑库卡 05（跨项目借鉴）——borrow 列表 / 拷贝 / 上游修复提示 / recall LIKE
import fs from 'node:fs';
import path from 'node:path';

import { MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function entry({ id, title, status = '有效', scope = '-', created = TODAY, reviewed = '-',
  symptom = '症状', cause = '根因', fix = '正解', evidence = '证据', origin = '' }) {
  const lines = [
    `## ${id} ${title}`, '',
    `- 状态：${status}`,
    `- 范围：${scope}`,
    `- 首记：${created} · 复核：${reviewed}`,
    `- 症状：${symptom}`,
    `- 根因：${cause}`,
    `- 正解：${fix}`,
    `- 证据：${evidence}`,
  ];
  if (origin) lines.push(`- 来源：${origin}`);
  return `${lines.join('\n')}\n`;
}

function techLib(tech, entries, { ver = '0.1', scope = '-' } = {}) {
  return [
    `# 技术踩坑库 · ${tech}`, '',
    `> 技术：${tech}`,
    `> 版本：${ver}`,
    `> 范围：${scope}`,
    `> 最后更新：${TODAY}`, '',
    ...entries.map(e => e),
  ].join('\n');
}

function writeLib(s, tech, entries, opts) {
  write(path.join(MEM(s), 'pitfalls', `${tech}.md`), techLib(tech, entries, opts));
}

function setStack(s, tags) {
  const idx = path.join(MEM(s), 'INDEX.md');
  const md = read(idx) || '';
  write(idx, md.replace(/^- 栈标签：.*$/m, `- 栈标签：${tags}`));
  const r = kom(['init'], s);
  assert(`287 项目栈标签写入成功（${tags}）`, r.code === 0, r.out + r.err);
  return s;
}

function world() {
  const a = sandbox({ name: 'alpha' });
  const g = kom(['init', '--global'], a);
  const i = kom(['init'], a);
  assert('287 沙箱 init 成功', g.code === 0 && i.code === 0, `${g.out}${g.err}${i.out}${i.err}`);
  const home = a.home;
  const tools = a.tools;
  const mk = (name, tags) => {
    const s = sandbox({ name });
    s.home = home;
    s.tools = tools;
    const r = kom(['init'], s);
    assert(`287 项目 ${name} init 成功`, r.code === 0, r.out + r.err);
    if (tags !== undefined) setStack(s, tags);
    return s;
  };
  return { home, tools, alpha: a, mk };
}

function appendRegistryRow(home, rowText) {
  const reg = path.join(home, 'projects.md');
  const before = read(reg) || '';
  const lines = before.split('\n');
  const end = lines.findIndex(l => l.includes('keep-one-memory:projects:end'));
  lines.splice(end === -1 ? lines.length : end, 0, rowText);
  write(reg, lines.join('\n'));
  return before;
}

function G287() {
  group('踩坑库卡 05：跨项目借鉴——borrow 列表 / 拷贝 / 上游修复提示 / recall LIKE（组 287）');

  // ① 列表：共同标签可见、不共同标签不出现、排除 待复核?（列示）/已修复/已废弃、--tech / --from / 缺失跳过计数
  {
    const w = world();
    const alpha = setStack(w.alpha, 'rust · gpui');
    const beta = w.mk('beta', 'rust · gpui');
    const gamma = w.mk('gamma', 'java · vue');
    writeLib(beta, 'gpui', [
      entry({ id: 'GPUI-1', title: '初始化顺序导致渲染空白', scope: 'src/ui', fix: '先调 rust init' }),
      entry({ id: 'GPUI-2', title: '焦点丢失后快捷键失效', status: '待复核', fix: '重挂焦点' }),
      entry({ id: 'GPUI-3', title: '已修复的旧坑', status: '已修复@0.2' }),
      entry({ id: 'GPUI-4', title: '已废弃的老坑', status: '已废弃' }),
    ]);
    writeLib(beta, 'rust', [entry({ id: 'RUST-1', title: '日志句柄跨线程死锁', scope: 'src/net', fix: '用通道排队' })]);
    writeLib(beta, 'vue', [entry({ id: 'VUE-1', title: '响应式丢失', fix: 'toRef' })]);
    writeLib(gamma, 'vue', [entry({ id: 'VUE-1', title: '响应式丢失', fix: 'toRef' })]);

    const r = kom(['pitfall', 'borrow'], alpha);
    assert('287 列表退出 0', r.code === 0, r.out + r.err);
    assertIncludes('287 列表可借鉴计数（同栈有效+待复核，排除已修复/已废弃/非共同标签）', r.out, '可借鉴 3 条');
    assertIncludes('287 相似项目计数', r.out, '相似项目 1 个');
    assertIncludes('287 跳过计数为 0', r.out, '跳过 0 个登记项目（路径缺失 0 / 未初始化 0）');
    assertIncludes('287 列出当前技术栈', r.out, '当前技术栈：rust · gpui');
    assertIncludes('287 相似项目行带共同标签与计数', r.out, '相似项目 beta（共同标签：rust · gpui）：3 条可借鉴');
    assertIncludes('287 候选行格式（项目/ID · 状态 · 标题 · 正解一句）', r.out, 'beta/GPUI-1 · 有效 · 初始化顺序导致渲染空白 · 正解：先调 rust init');
    assertIncludes('287 待复核条目也列出状态', r.out, 'beta/GPUI-2 · 待复核 · 焦点丢失后快捷键失效');
    assertIncludes('287 共同标签另一技术文件条目也可见', r.out, 'beta/RUST-1 · 有效 · 日志句柄跨线程死锁');
    assert('287 排除已修复 / 已废弃 / 非共同标签 / 非相似项目',
      !r.out.includes('GPUI-3') && !r.out.includes('GPUI-4') && !r.out.includes('VUE-1')
      && !r.out.includes('响应式丢失') && !r.out.includes('gamma'), r.out);

    const rt = kom(['pitfall', 'borrow', '--tech', 'gpui'], alpha);
    assert('287 --tech 收窄技术', rt.code === 0 && rt.out.includes('可借鉴 2 条')
      && rt.out.includes('技术筛选 gpui') && rt.out.includes('beta/GPUI-1')
      && rt.out.includes('beta/GPUI-2') && !rt.out.includes('beta/RUST-1'), rt.out + rt.err);
    const rv = kom(['pitfall', 'borrow', '--tech', 'vue'], alpha);
    assert('287 --tech 不在共同标签则 0 条', rv.code === 0 && rv.out.includes('可借鉴 0 条')
      && rv.out.includes('0 条可借鉴') && !rv.out.includes('VUE-1'), rv.out + rv.err);

    const rf = kom(['pitfall', 'borrow', '--from', 'gamma'], alpha);
    assert('287 --from 显式来源不受共同标签限制', rf.code === 0 && rf.out.includes('显式来源 gamma')
      && rf.out.includes('相似项目 gamma（共同标签：无（显式 --from））：1 条可借鉴')
      && rf.out.includes('gamma/VUE-1 · 有效 · 响应式丢失') && !rf.out.includes('beta/GPUI-1'), rf.out + rf.err);
    const rfm = kom(['pitfall', 'borrow', '--from', 'nope'], alpha);
    assert('287 --from 不在登记册报错退出 1', rfm.code !== 0 && (rfm.out + rfm.err).includes('来源项目不在全局登记册：nope'), rfm.out + rfm.err);

    // 缺失路径 / 未初始化项目只跳过并计数
    const ghostPath = path.join(w.alpha.dir, 'ghost-not-exist');
    const uninitDir = path.join(w.alpha.dir, 'uninit-dir');
    fs.mkdirSync(uninitDir, { recursive: true });
    const savedReg = appendRegistryRow(w.home,
      `| ghost | ${ghostPath} | - | .keep-memory | - | 2026-12-01 | rust · gpui |\n`
      + `| uninitp | ${uninitDir} | - | .keep-memory | - | 2026-12-01 | rust · gpui |`);
    const rs = kom(['pitfall', 'borrow'], alpha);
    assert('287 缺失/未初始化项目跳过并计数', rs.code === 0
      && rs.out.includes('相似项目 1 个') && rs.out.includes('可借鉴 3 条')
      && rs.out.includes('跳过 2 个登记项目（路径缺失 1 / 未初始化 1）')
      && !rs.out.includes('ghost/') && !rs.out.includes('uninitp/'), rs.out + rs.err);
    write(path.join(w.home, 'projects.md'), savedReg);

    // 当前项目未登记技术栈：0 条并提示；--from 仍可用
    const nomark = w.mk('nomark', undefined);
    const rn = kom(['pitfall', 'borrow'], nomark);
    assert('287 未登记技术栈提示且 0 条', rn.code === 0 && rn.out.includes('当前技术栈：未登记')
      && rn.out.includes('可借鉴 0 条') && rn.out.includes('当前项目未登记技术栈标签'), rn.out + rn.err);
    const rnf = kom(['pitfall', 'borrow', '--from', 'beta'], nomark);
    assert('287 未登记技术栈仍可显式 --from', rnf.code === 0 && rnf.out.includes('显式来源 beta')
      && rnf.out.includes('beta/GPUI-1 · 有效'), rnf.out + rnf.err);
  }

  // ② 拷贝：新 ID + 来源 + 四段完整；重复拷贝拒绝；来源项目字节与 MEMVER 不变；错误路径
  {
    const w = world();
    const alpha = setStack(w.alpha, 'rust · gpui');
    const beta = w.mk('beta', 'rust · gpui');
    writeLib(beta, 'gpui', [
      entry({
        id: 'GPUI-1', title: '初始化顺序导致渲染空白', scope: 'src/ui',
        symptom: '窗口打开一片空白', cause: '未先初始化 GPU 上下文',
        fix: '先调 rust init 再开窗口', evidence: 'commit abc1234 src/ui/panel.rs',
      }),
      entry({ id: 'GPUI-2', title: '待复核条目不收', status: '待复核' }),
      entry({ id: 'GPUI-3', title: '已修复条目不收', status: '已修复@0.2' }),
    ]);
    writeLib(beta, 'rust', [entry({ id: 'RUST-1', title: '日志句柄跨线程死锁', scope: 'src/net', fix: '用通道排队' })]);
    const betaGpui = path.join(MEM(beta), 'pitfalls', 'gpui.md');
    const betaBefore = read(betaGpui);
    const betaMemBefore = kom(['memver'], beta).out;
    const alphaGpui = path.join(MEM(alpha), 'pitfalls', 'gpui.md');

    const badVer = kom(['pitfall', 'borrow', 'beta/GPUI-1', '--if-ver', '0123456789'], alpha);
    assert('287 写前指纹不符拒写且不创建文件', badVer.code !== 0 && /MEMVER|指纹/.test(badVer.out + badVer.err)
      && !fs.existsSync(alphaGpui), badVer.out + badVer.err);

    const cp = kom(['pitfall', 'borrow', 'beta/GPUI-1'], alpha);
    assert('287 拷贝成功退出 0', cp.code === 0, cp.out + cp.err);
    assertIncludes('287 拷贝输出目标路径与新 ID', cp.out, '已借鉴 beta/GPUI-1 → pitfalls/gpui.md#GPUI-1');
    const amd = read(alphaGpui) || '';
    assert('287 拷贝条目带新 ID 与 来源（项目 ID @日期）', amd.includes('## GPUI-1 初始化顺序导致渲染空白')
      && amd.includes(`- 来源：beta GPUI-1 @${TODAY}`), amd);
    assert('287 拷贝保留四段内容与范围', amd.includes('- 状态：有效') && amd.includes('- 范围：src/ui')
      && amd.includes(`- 首记：${TODAY} · 复核：-`) && amd.includes('- 症状：窗口打开一片空白')
      && amd.includes('- 根因：未先初始化 GPU 上下文') && amd.includes('- 正解：先调 rust init 再开窗口')
      && amd.includes('- 证据：commit abc1234 src/ui/panel.rs'), amd);
    assert('287 拷贝后 check 通过', kom(['pitfall', 'check'], alpha).code === 0, kom(['pitfall', 'check'], alpha).out);
    assert('287 来源项目字节不变', read(betaGpui) === betaBefore, '');
    assert('287 来源项目 MEMVER 不变（只读不抢锁）', kom(['memver'], beta).out === betaMemBefore, '');

    const dup = kom(['pitfall', 'borrow', 'beta/GPUI-1'], alpha);
    assert('287 重复拷贝拒绝并指向本项目 ID', dup.code !== 0 && (dup.out + dup.err).includes('不重复拷贝')
      && (dup.out + dup.err).includes('pitfalls/gpui.md#GPUI-1') && read(alphaGpui) === amd, dup.out + dup.err);

    // 第二条（另一技术文件自动新建头部；ID 大小写归一化）
    const cp2 = kom(['pitfall', 'borrow', 'beta/rust-1'], alpha);
    assert('287 拷贝第二条并新建技术文件', cp2.code === 0 && cp2.out.includes('pitfalls/rust.md#RUST-1')
      && (read(path.join(MEM(alpha), 'pitfalls', 'rust.md')) || '').includes(`- 来源：beta RUST-1 @${TODAY}`), cp2.out + cp2.err);
    assert('287 第二条后 check 通过', kom(['pitfall', 'check'], alpha).code === 0, kom(['pitfall', 'check'], alpha).out);

    // 状态非有效拒收
    const badStale = kom(['pitfall', 'borrow', 'beta/GPUI-2'], alpha);
    assert('287 待复核条目 COPY 拒收', badStale.code !== 0 && (badStale.out + badStale.err).includes('不适合借鉴')
      && (badStale.out + badStale.err).includes('待复核'), badStale.out + badStale.err);
    const badFixed = kom(['pitfall', 'borrow', 'beta/GPUI-3'], alpha);
    assert('287 已修复条目 COPY 拒收', badFixed.code !== 0 && (badFixed.out + badFixed.err).includes('不适合借鉴')
      && (badFixed.out + badFixed.err).includes('已修复@0.2'), badFixed.out + badFixed.err);

    // 参数/来源错误
    const badRef = kom(['pitfall', 'borrow', 'beta'], alpha);
    assert('287 缺 <项目>/<ID> 报错', badRef.code !== 0 && (badRef.out + badRef.err).includes('借鉴目标应形如 <项目>/<ID>'), badRef.out + badRef.err);
    const badId = kom(['pitfall', 'borrow', 'beta/GPUI-99'], alpha);
    assert('287 来源 ID 不存在报错并列已有', badId.code !== 0 && (badId.out + badId.err).includes('来源条目不存在')
      && (badId.out + badId.err).includes('beta/GPUI-99') && (badId.out + badId.err).includes('GPUI-1'), badId.out + badId.err);
    const badProj = kom(['pitfall', 'borrow', 'nope/GPUI-1'], alpha);
    assert('287 来源项目不存在报错', badProj.code !== 0 && (badProj.out + badProj.err).includes('来源项目不在全局登记册：nope'), badProj.out + badProj.err);
    const self = kom(['pitfall', 'borrow', 'alpha/GPUI-1'], alpha);
    assert('287 来源为当前项目自身报错', self.code !== 0 && (self.out + self.err).includes('来源不能是当前项目自身'), self.out + self.err);

    // 同标题拒绝（另一相似项目的同标题条目）
    const delta = w.mk('delta', 'rust · gpui');
    writeLib(delta, 'gpui', [entry({ id: 'GPUI-1', title: '初始化顺序导致渲染空白', fix: '别处的正解' })]);
    const dupTitle = kom(['pitfall', 'borrow', 'delta/GPUI-1'], alpha);
    assert('287 同标题重复拒绝（同标题）', dupTitle.code !== 0 && (dupTitle.out + dupTitle.err).includes('（同标题）')
      && (dupTitle.out + dupTitle.err).includes('pitfalls/gpui.md#GPUI-1'), dupTitle.out + dupTitle.err);

    // 同来源拒绝（把本项目条目标题改掉后仍按 来源：<项目> <ID> 判重）
    write(alphaGpui, amd.replace('## GPUI-1 初始化顺序导致渲染空白', '## GPUI-1 已改名但来源相同'));
    kom(['memver'], alpha);
    const editedAlpha = read(alphaGpui);
    const dupOrigin = kom(['pitfall', 'borrow', 'beta/GPUI-1'], alpha);
    assert('287 同来源重复拒绝（同来源）', dupOrigin.code !== 0 && (dupOrigin.out + dupOrigin.err).includes('（同来源）')
      && read(alphaGpui) === editedAlpha, dupOrigin.out + dupOrigin.err);

    // 来源路径缺失 / 未初始化
    const ghostPath = path.join(w.alpha.dir, 'ghost-copy');
    const uninitDir = path.join(w.alpha.dir, 'uninit-copy');
    fs.mkdirSync(uninitDir, { recursive: true });
    const savedReg = appendRegistryRow(w.home,
      `| ghostc | ${ghostPath} | - | .keep-memory | - | 2026-12-01 | rust · gpui |\n`
      + `| uninitc | ${uninitDir} | - | .keep-memory | - | 2026-12-01 | rust · gpui |`);
    const miss = kom(['pitfall', 'borrow', 'ghostc/GPUI-1'], alpha);
    assert('287 来源项目路径缺失报错', miss.code !== 0 && (miss.out + miss.err).includes('来源项目路径缺失'), miss.out + miss.err);
    const uninit = kom(['pitfall', 'borrow', 'uninitc/GPUI-1'], alpha);
    assert('287 来源项目未初始化报错', uninit.code !== 0 && (uninit.out + uninit.err).includes('未初始化'), uninit.out + uninit.err);
    write(path.join(w.home, 'projects.md'), savedReg);

    // 只读模式：列表放行，拷贝拒收且不改盘
    const roList = kom(['pitfall', 'borrow'], alpha, { env: { KOM_READ_ONLY: '1' } });
    assert('287 KOM_READ_ONLY 放行 borrow 列表', roList.code === 0 && roList.out.includes('跨项目踩坑借鉴'), roList.out + roList.err);
    const beforeRo = read(alphaGpui);
    const roCopy = kom(['pitfall', 'borrow', 'beta/GPUI-2'], alpha, { env: { KOM_READ_ONLY: '1' } });
    assert('287 KOM_READ_ONLY 拒收 borrow 拷贝且文件不变', roCopy.code !== 0
      && (roCopy.out + roCopy.err).includes('KOM_READ_ONLY') && read(alphaGpui) === beforeRo, roCopy.out + roCopy.err);
    assert('287 来源项目全程字节不变', read(betaGpui) === betaBefore, '');
  }

  // ③ 上游修复提示：带 来源 的条目，来源项目同 ID 已标 已修复 → review 列待复核（上游已修复：…）
  {
    const w = world();
    const alpha = setStack(w.alpha, 'rust · gpui');
    const beta = w.mk('beta', 'rust · gpui');
    writeLib(beta, 'gpui', [entry({ id: 'GPUI-1', title: '上游坑会修复', fix: '先初始化' })]);
    const cp = kom(['pitfall', 'borrow', 'beta/GPUI-1'], alpha);
    assert('287 上游测试准备：拷贝成功', cp.code === 0, cp.out + cp.err);

    const r1 = kom(['pitfall', 'review'], alpha);
    assert('287 上游未修复时 review 不出现提示', r1.code === 0
      && !r1.out.includes('上游已修复') && !r1.out.includes('待复核（上游已修复'), r1.out + r1.err);

    const bfile = path.join(MEM(beta), 'pitfalls', 'gpui.md');
    write(bfile, (read(bfile) || '').replace('- 状态：有效', '- 状态：已修复@9.9'));
    const betaBefore = read(bfile);
    const alphaFile = path.join(MEM(alpha), 'pitfalls', 'gpui.md');
    const alphaBefore = read(alphaFile);
    const r2 = kom(['pitfall', 'review'], alpha);
    assert('287 上游已修复后 review 列出提示', r2.code === 0 && r2.out.includes('上游已修复 1 条')
      && r2.out.includes('待复核（上游已修复：beta GPUI-1）') && r2.out.includes('GPUI-1'), r2.out + r2.err);
    const report = read(path.join(MEM(alpha), 'local', 'pitfall', `${TODAY}.md`)) || '';
    assert('287 复核报告含上游修复分区', report.includes('## 上游已修复（1）')
      && report.includes('待复核（上游已修复：beta GPUI-1）'), report);
    assert('287 上游提示只读（两端文件均不变）', read(alphaFile) === alphaBefore && read(bfile) === betaBefore, '');

    const r3 = kom(['pitfall', 'review', '--tech', 'rust'], alpha);
    assert('287 --tech 不匹配时不列上游提示', r3.code === 0 && !r3.out.includes('上游已修复：beta GPUI-1'), r3.out + r3.err);
    const r3b = kom(['pitfall', 'review', '--tech', 'gpui'], alpha);
    assert('287 --tech 匹配时列上游提示', r3b.code === 0 && r3b.out.includes('待复核（上游已修复：beta GPUI-1）'), r3b.out + r3b.err);

    const rc = kom(['pitfall', 'recheck', 'GPUI-1', '--fixed', '1.0'], alpha);
    assert('287 本项目条目 recheck 已修复', rc.code === 0, rc.out + rc.err);
    const r4 = kom(['pitfall', 'review'], alpha);
    assert('287 本项目已处理（已修复）后不再提示上游修复', r4.code === 0 && !r4.out.includes('待复核（上游已修复：beta GPUI-1）'), r4.out + r4.err);
  }

  // ④ recall LIKE：有共同标签且对方有未借鉴有效坑才输出一行；无命中零输出；借用后计数下降直至消失
  {
    const w = world();
    const alpha = setStack(w.alpha, 'rust · gpui');
    const beta = w.mk('beta', 'rust · gpui');
    writeLib(beta, 'gpui', [
      entry({ id: 'GPUI-1', title: '借阅用坑一', fix: '正解一' }),
      entry({ id: 'GPUI-2', title: '借阅用坑二', fix: '正解二' }),
      entry({ id: 'GPUI-3', title: '待复核不算可借鉴', status: '待复核' }),
    ]);
    const r1 = kom(['recall'], alpha);
    assert('287 recall 输出 LIKE 一行提示', r1.code === 0
      && r1.out.includes(`LIKE beta（共同标签：rust · gpui）：2 条可借鉴 → kom pitfall borrow`), r1.out + r1.err);
    const rv = kom(['recall', '--verbose'], alpha);
    assert('287 recall --verbose 也含 LIKE', rv.code === 0 && rv.out.includes('LIKE beta（共同标签：rust · gpui）：2 条可借鉴'), rv.out + rv.err);

    const cp1 = kom(['pitfall', 'borrow', 'beta/GPUI-1'], alpha);
    assert('287 LIKE 测试借用第一条', cp1.code === 0, cp1.out + cp1.err);
    const r2 = kom(['recall'], alpha);
    assert('287 借用后 LIKE 计数下降', r2.code === 0 && r2.out.includes('LIKE beta（共同标签：rust · gpui）：1 条可借鉴'), r2.out + r2.err);
    const cp2 = kom(['pitfall', 'borrow', 'beta/GPUI-2'], alpha);
    assert('287 LIKE 测试借用第二条', cp2.code === 0, cp2.out + cp2.err);
    const r3 = kom(['recall'], alpha);
    assert('287 无未借鉴有效坑后 LIKE 零输出', r3.code === 0 && !r3.out.includes('LIKE '), r3.out + r3.err);
  }

  // ⑤ 不同技术栈 / 无共同标签：LIKE 零输出、borrow 不列对方
  {
    const w = world();
    const alpha = setStack(w.alpha, 'rust · gpui');
    const gamma = w.mk('gamma', 'java · vue');
    writeLib(gamma, 'vue', [entry({ id: 'VUE-1', title: '响应式丢失', fix: 'toRef' })]);
    const r = kom(['recall'], alpha);
    assert('287 不同栈 recall 无 LIKE 行', r.code === 0 && !r.out.includes('LIKE '), r.out + r.err);
    const rb = kom(['pitfall', 'borrow'], alpha);
    assert('287 不同栈 borrow 不列对方条目', rb.code === 0 && rb.out.includes('可借鉴 0 条')
      && !rb.out.includes('VUE-1') && !rb.out.includes('gamma'), rb.out + rb.err);
  }
}

export const groups = [{ n: 287, fn: G287 }];
