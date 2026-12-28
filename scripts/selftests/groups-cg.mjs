// groups-cg.mjs — 缺陷复审修复回归：围栏感知写侧 / hooks 根校验 / 自测容错 / 调参账本尾换行 /
// export-release 路径护栏 / TOML CRLF 保留（组 273）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, aggregateWorkerResults, assert, assertIncludes, crashedWorker, group, kom, read, resolveWorkerRetries, sandbox, stats, workerCoverage, write } from '../selftest-harness.mjs';
import { removeLink, removeTreeSafe } from '../lib/base.mjs';

function initProject(s) {
  kom(['init', '--global'], s);
  kom(['init'], s);
}

function G273() {
  group('缺陷复审修复回归：围栏 / hooks 根校验 / 自测容错 / 账本 / 导出 / TOML（组 273）');

  // ① P1-3：appendLog 不把围栏里的 ## 完成 当分区标题，也不删围栏内空行
  {
    const s = sandbox();
    initProject(s);
    const log = path.join(MEM(s), 'log', `${TODAY}.md`);
    write(log, [
      `# ${TODAY} 工作日志`, '',
      '## 完成', '- 已有完成条目', '',
      '```md', '## 完成', '示例第一行', '', '示例第二行', '```', '',
      '## 换防', '',
      '## 结论 / 踩坑', '',
      '## 未竟（同步到 open-loops）', '',
    ].join('\n'));
    const r = kom(['log', '围栏后新增条目'], s);
    assert('273 P1-3 appendLog 正常退出', r.code === 0, `${r.code} ${r.err}${r.out}`);
    const after = read(log) || '';
    assert('273 P1-3 围栏示例块原样保留（含内部空行与伪标题）',
      after.includes('```md\n## 完成\n示例第一行\n\n示例第二行\n```'), after);
    const lines = after.split(/\r?\n/);
    const newIdx = lines.findIndex(l => l.includes('围栏后新增条目'));
    const handIdx = lines.findIndex(l => l.trim() === '## 换防');
    assert('273 P1-3 新条目写在真实完成分区（围栏闭合后、换防前）',
      newIdx > 0 && handIdx > newIdx && lines.slice(0, handIdx).filter(l => l.trim() === '## 完成').length === 2,
      `new=${newIdx} hand=${handIdx}\n${after}`);
  }

  // ② P1-3：setFocus 不认围栏里的 ## 当前焦点 / ## 下一步 / 最后更新，归档不污染当日日志
  {
    const s = sandbox();
    initProject(s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, [
      '# 未竟事项（open-loops）', '',
      '> 最后更新：2026-01-01', '',
      '```md', '## 当前焦点', '- [ ] 示例焦点', '',
      '> 最后更新：2020-01-01', '```', '',
      '## 当前焦点', '', '- [ ] 真实旧焦点', '',
      '## 下一步', '', '- [ ] 真实下一步', '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '',
    ].join('\n'));
    const r = kom(['focus', '新焦点'], s);
    assert('273 P1-3 setFocus 正常退出', r.code === 0, `${r.code} ${r.err}${r.out}`);
    const after = read(loops) || '';
    const lines = after.split(/\r?\n/);
    const realHead = lines.lastIndexOf('## 当前焦点');
    const newIdx = lines.findIndex(l => l.includes('新焦点') && l.includes(TODAY));
    assert('273 P1-3 新焦点写在真实「当前焦点」分区（不在围栏里）',
      realHead !== -1 && newIdx > realHead && newIdx < lines.findIndex((l, i) => i > realHead && l.trim() === '## 下一步'),
      after);
    assert('273 P1-3 围栏示例块与围栏内最后更新日期原样保留',
      after.includes('```md\n## 当前焦点\n- [ ] 示例焦点\n\n> 最后更新：2020-01-01\n```'), after);
    assert('273 P1-3 真实头部最后更新已刷新', after.includes(`> 最后更新：${TODAY}`), after);
    assert('273 P1-3 围栏闭合未被破坏（``` 成对）', lines.filter(l => /^\s*```/.test(l)).length === 2, after);
    const log = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
    assert('273 P1-3 真实旧焦点进当日日志换防', log.includes('真实旧焦点'), log);
    assert('273 P1-3 围栏内示例焦点与闭合反引号未污染日志',
      !log.includes('示例焦点') && !log.includes('```'), log);
  }

  // ③ P1-3：tidy 的「最后更新」维护跳过围栏内伪行
  {
    const s = sandbox();
    initProject(s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, [
      '# 未竟事项（open-loops）', '',
      '> 最后更新：2026-01-01', '',
      '```md', '> 最后更新：2020-01-01', '```', '',
      '## 当前焦点', '', '- [ ] 进行中', '',
      '## 下一步', '', '- [x] 已完成的下一步条目', '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '',
    ].join('\n'));
    const r = kom(['tidy'], s);
    assert('273 P1-3 tidy 正常退出', r.code === 0, `${r.code} ${r.err}${r.out}`);
    const after = read(loops) || '';
    assert('273 P1-3 tidy 不改围栏内的最后更新伪行', after.includes('> 最后更新：2020-01-01'), after);
    assert('273 P1-3 tidy 刷新真实头部最后更新', after.includes(`> 最后更新：${TODAY}`), after);
  }

  // ④ P1-3：handoff 插入指针时同样跳过围栏内伪「最后更新」
  {
    const s = sandbox({ git: true });
    initProject(s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, [
      '# 未竟事项（open-loops）', '',
      '> 最后更新：2026-01-01', '',
      '```md', '> 最后更新：2020-01-01', '```', '',
      '## 当前焦点', '', '- [ ] 进行中', '',
      '## 下一步', '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '',
    ].join('\n'));
    const r = kom(['handoff', 'new'], s);
    assert('273 P1-3 handoff new 正常退出', r.code === 0, `${r.code} ${r.err}${r.out}`);
    const after = read(loops) || '';
    assert('273 P1-3 handoff 不改围栏内伪最后更新', after.includes('> 最后更新：2020-01-01'), after);
    assert('273 P1-3 handoff 刷新真实头部最后更新', after.includes(`> 最后更新：${TODAY}`), after);
  }

  // ⑤ P1-4：JSON 配置根节点非对象（[] / null）中文拒收，不假成功、不改文件
  {
    const s = sandbox();
    const file = path.join(s.tools, '.qoder', 'settings.json');
    write(file, '[]');
    const arr = kom(['hook', 'install', '--target=qoder'], s);
    const arrOut = `${arr.out}${arr.err}`;
    assert('273 P1-4 settings=[] 退出非 0', arr.code !== 0, `${arr.code} ${arrOut}`);
    assert('273 P1-4 settings=[] 中文根节点错误', /顶层必须是 JSON 对象/.test(arrOut) && !/Cannot set properties/.test(arrOut), arrOut);
    assert('273 P1-4 settings=[] 文件原样未动', read(file) === '[]', read(file));
    assert('273 P1-4 settings=[] 不打印成功横幅', !arrOut.includes('已写入 SessionStart'), arrOut);

    write(file, 'null');
    const nul = kom(['hook', 'install', '--target=qoder'], s);
    const nulOut = `${nul.out}${nul.err}`;
    assert('273 P1-4 settings=null 退出非 0', nul.code !== 0, `${nul.code} ${nulOut}`);
    assert('273 P1-4 settings=null 中文根节点错误而非英文 TypeError',
      /顶层必须是 JSON 对象/.test(nulOut) && !/Cannot set properties|TypeError/.test(nulOut), nulOut);
    assert('273 P1-4 settings=null 文件原样未动', read(file) === 'null', read(file));

    write(file, '{}');
    const good = kom(['hook', 'install', '--target=qoder'], s);
    assert('273 P1-4 合法对象仍可安装', good.code === 0 && JSON.parse(read(file)).hooks?.SessionStart?.length === 1,
      `${good.code} ${good.out}${good.err}`);

    write(file, '{"hooks":[]}');
    const arrHooks = kom(['hook', 'install', '--target=qoder'], s);
    const parsedHooks = JSON.parse(read(file));
    assert('273 P1-4 hooks 为数组时仍能安装并写成对象（不把数组当嵌套映射）',
      arrHooks.code === 0 && !!parsedHooks.hooks && !Array.isArray(parsedHooks.hooks) && parsedHooks.hooks.SessionStart?.length === 1,
      `${arrHooks.code} ${arrHooks.out}${arrHooks.err} ${read(file)}`);
  }

  // ⑥ P1-5：自测 worker 单组抛未捕获异常不拖垮分片，后续组照常执行
  {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-selftest-throw-'));
    const resFile = path.join(root, 'result.json');
    const run = spawnSync(process.execPath, [path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftest.mjs')], {
      cwd: KOM_DIR_FOR_TEST,
      encoding: 'utf8',
      env: {
        ...process.env,
        KOM_SELFTEST_ROOT: root,
        KOM_SELFTEST_GROUPS: '271||272',
        KOM_SELFTEST_RESULT: resFile,
        KOM_SELFTEST_THROW_ALWAYS: '271',
      },
    });
    let j = null;
    try { j = JSON.parse(read(resFile) || ''); } catch { /* 下面断言给原始输出 */ }
    assert('273 P1-5 单组抛错后 worker 仍完成并写结果', !!j && run.status !== 0, `${run.status} ${String(run.stderr).slice(-300)}`);
    assert('273 P1-5 单组抛错后同分片后续组仍执行',
      !!j && Array.isArray(j.ran) && j.ran.includes(271) && j.ran.includes(272) && j.pass > 0,
      JSON.stringify(j && { ran: j.ran, pass: j.pass, fail: j.fail }));
    assert('273 P1-5 抛错按失败记录且点名未捕获异常',
      !!j && j.fail >= 1 && (j.failures || []).some(f => /未捕获异常/.test(f)),
      JSON.stringify(j && j.failures));

    // 覆盖口径：带 crashed:true 的结果文件（无 ran）与无结果文件同样按崩溃计，不得误报漏跑组
    const mock = [
      { w: 0, groups: [1, 2], code: 0, r: { pass: 3, fail: 0, ran: [1, 2] } },
      { w: 1, groups: [3, 4], code: 1, r: { pass: 1, fail: 0, crashed: true } },
      { w: 2, groups: [5], code: 1, r: null },
    ];
    assert('273 P1-5 crashedWorker 识别 crashed:true 与无结果文件',
      crashedWorker(mock[1]) && crashedWorker(mock[2]) && !crashedWorker(mock[0]), '');
    const cov = workerCoverage(mock, [1, 2, 3, 4, 5]);
    assert('273 P1-5 crashed 分片的组不算漏跑组',
      cov.missing.length === 0 && cov.crashed.has(3) && cov.crashed.has(4) && cov.crashed.has(5)
        && cov.ran.has(1) && cov.ran.has(2),
      JSON.stringify({ crashed: [...cov.crashed], ran: [...cov.ran], missing: cov.missing }));
    assert('273 P1-5 真正未被认领的组仍进 missing',
      JSON.stringify(workerCoverage(mock, [1, 2, 3, 4, 5, 6]).missing) === '[6]', '');

    const recovered = [];
    const merged = resolveWorkerRetries(
      [{ w: 0, groups: [1, 2], code: 1, r: { crashed: true } }, { w: 1, groups: [3], code: 1, r: { crashed: true } }],
      [{ w: 0, groups: [1, 2], code: 0, r: { pass: 2, fail: 0, ran: [1, 2] } }],
      (a) => recovered.push(a.w));
    assert('273 P1-5 补跑成功才替换崩溃结果并触发 recovered 回调',
      !!merged[0].r && !merged[0].r.crashed && !!merged[1].r && merged[1].r.crashed === true && recovered.join(',') === '0',
      JSON.stringify(merged.map(r => r.r && r.r.crashed)));

    // 聚合记账：带 crashed:true 的结果按「异常中断」记账，不再报误导性的漏跑组
    const keep = {
      pass: stats.pass, fail: stats.fail, skipped: stats.skipped, komCalls: stats.komCalls,
      skipReasons: [...stats.skipReasons], failures: [...stats.failures], flaky: [...stats.flaky],
    };
    try {
      const reasons = aggregateWorkerResults([
        { w: 0, groups: [1, 2], code: 0, r: { pass: 2, fail: 0, ran: [1, 2], failures: [], skipReasons: [] } },
        { w: 1, groups: [3, 4], code: 1, r: { pass: 1, fail: 0, crashed: true, failures: [] } },
      ], [1, 2, 3, 4]);
      assert('273 P1-5 聚合把 crashed 结果记为异常中断而非漏跑组',
        stats.failures.some(f => /异常中断/.test(f)) && !stats.failures.some(f => /漏跑组/.test(f)) && reasons.length === 0,
        JSON.stringify({ failures: stats.failures, fail: stats.fail }));
    } finally {
      Object.assign(stats, keep);
    }
    removeTreeSafe(root);
  }

  // ⑦ P2-6：tuning.jsonl 旧文件缺尾换行时先补换行，不粘连、不丢账
  {
    const s = sandbox();
    initProject(s);
    const tuning = path.join(MEM(s), 'local', 'reflect', 'tuning.jsonl');
    write(tuning, JSON.stringify({ ts: '2026-12-01T00:00:00+08:00', date: '2026-12-01', key: 'tidy.days', from: 3, to: 4, basis: 'old' }));
    const r = kom(['config', 'set', 'tidy.days', '6', '--basis', '尾换行回归'], s);
    assert('273 P2-6 config set 成功', r.code === 0, `${r.code} ${r.err}${r.out}`);
    const raw = read(tuning) || '';
    const rows = raw.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return null; } });
    assert('273 P2-6 旧记录与新记录各占一行且都可解析',
      rows.length === 2 && rows.every(Boolean) && rows[0].basis === 'old' && rows[1].to === 6 && rows[1].basis === '尾换行回归',
      raw);
    const log = kom(['config', 'log'], s);
    assertIncludes('273 P2-6 调参账本显示两条', log.out, '（2 条）');
    assertIncludes('273 P2-6 调参账本保留旧记录', log.out, 'old');
  }

  // ⑧ P2-7：export-release 拒绝仓库祖先 / 链接指向仓库，覆盖清理不穿透 junction
  {
    const s = sandbox();
    const fake = path.join(s.dir, 'fakerepo');
    fs.mkdirSync(path.join(fake, 'scripts'), { recursive: true });
    fs.copyFileSync(path.join(KOM_DIR_FOR_TEST, 'scripts', 'export-release.mjs'), path.join(fake, 'scripts', 'export-release.mjs'));
    fs.cpSync(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib'), path.join(fake, 'scripts', 'lib'), { recursive: true });
    // 导出 fail-closed 校验根交付物 LICENSE（缺失即拒收、不清空旧导出）；本夹具只验覆盖清理，补上许可文件让流程走到清理之后
    fs.copyFileSync(path.join(KOM_DIR_FOR_TEST, 'LICENSE'), path.join(fake, 'LICENSE'));
    const ex = path.join(fake, 'scripts', 'export-release.mjs');
    const run = (args) => spawnSync(process.execPath, [ex, ...args], { cwd: s.dir, encoding: 'utf8' });

    // 祖先目录：带导出标记 + --force 也不得删掉仓库本体与同级文件
    const marker = JSON.stringify({ schema: 1, version: '0', count: 0 });
    write(path.join(s.dir, '.kom-release.json'), marker);
    write(path.join(s.dir, 'sibling-keep.txt'), 'keep');
    const anc = run(['--out', s.dir, '--force', '--no-verify']);
    const ancOut = `${anc.stdout}${anc.stderr}`;
    assert('273 P2-7 拒绝以仓库上级为导出目录', anc.status !== 0 && /上级|本体/.test(ancOut), ancOut);
    assert('273 P2-7 祖先拒收后仓库与同级文件仍在',
      fs.existsSync(path.join(fake, 'scripts', 'export-release.mjs')) && read(path.join(s.dir, 'sibling-keep.txt')) === 'keep', ancOut);

    // out 本身是指向仓库的链接：字面路径比较会被绕过，真实路径必须拦住
    const link = path.join(s.dir, 'out-link');
    fs.symlinkSync(fake, link, process.platform === 'win32' ? 'junction' : 'dir');
    const viaLink = run(['--out', link, '--force', '--no-verify']);
    assert('273 P2-7 拒绝指向仓库的链接当导出目录',
      viaLink.status !== 0 && /仓库内部|上级|本体/.test(`${viaLink.stdout}${viaLink.stderr}`),
      `${viaLink.stdout}${viaLink.stderr}`);
    assert('273 P2-7 链接拒收后仓库仍在', fs.existsSync(path.join(fake, 'scripts', 'lib', 'base.mjs')), '');
    removeLink(link);

    // 合法平级目录覆盖清理：.git 保留，内部 junction 只拆链接、不清空外部目标
    const out = path.join(s.dir, 'relout');
    const external = path.join(s.dir, 'external');
    write(path.join(external, 'KEEP.md'), 'external-keep');
    write(path.join(out, '.kom-release.json'), marker);
    write(path.join(out, 'stale.txt'), 'stale');
    write(path.join(out, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    fs.mkdirSync(path.join(out, 'old'), { recursive: true });
    fs.symlinkSync(external, path.join(out, 'old', 'LINK'), process.platform === 'win32' ? 'junction' : 'dir');
    const force = run(['--out', out, '--force', '--no-verify']);
    assert('273 P2-7 平级导出目录可进入覆盖清理', !/不能在仓库内部|上级|本体/.test(`${force.stdout}${force.stderr}`), `${force.stdout}${force.stderr}`);
    assert('273 P2-7 覆盖清理不穿透 junction 删外部文件',
      read(path.join(external, 'KEEP.md')) === 'external-keep', `${force.stdout}${force.stderr}`);
    assert('273 P2-7 覆盖清理删除旧条目但保留 .git',
      !fs.existsSync(path.join(out, 'stale.txt')) && !fs.existsSync(path.join(out, 'old')) && read(path.join(out, '.git', 'HEAD')) === 'ref: refs/heads/main\n',
      JSON.stringify(fs.readdirSync(out)));
  }

  // ⑨ P3-8：CRLF 的 config.toml 安装/卸载不引入裸 LF，删除接缝也保持 CRLF
  {
    const s = sandbox();
    const file = path.join(s.tools, '.kimi-code', 'config.toml');
    const original = 'model = "x"\r\n\r\n[[hooks]]\r\nevent = "Stop"\r\ncommand = "echo hi"\r\n';
    write(file, original);
    const inst = kom(['hook', 'install', '--target=kimi-code'], s);
    const after = read(file) || '';
    const bareLf = (t) => t.replace(/\r\n/g, '').includes('\n');
    assert('273 P3-8 CRLF config.toml 安装成功', inst.code === 0, `${inst.code} ${inst.err}${inst.out}`);
    assert('273 P3-8 安装后无裸 LF（新增块沿用 CRLF）', !bareLf(after) && after.includes('[[hooks]]\r\n'), JSON.stringify(after));

    // 把 kom 块夹在用户内容中间再卸载：删除接缝必须也是 CRLF
    write(file, `${after}\r\n[tools]\r\nfoo = 1\r\n`);
    const un = kom(['hook', 'uninstall', '--target=kimi-code'], s);
    const after2 = read(file) || '';
    assert('273 P3-8 卸载成功', un.code === 0, `${un.code} ${un.err}${un.out}`);
    assert('273 P3-8 卸载接缝无裸 LF', !bareLf(after2), JSON.stringify(after2));
    assert('273 P3-8 卸载后用户块与后续表原样保留',
      after2.includes('command = "echo hi"\r\n\r\n[tools]\r\nfoo = 1\r\n') && !after2.includes('kom.mjs'), JSON.stringify(after2));
    assert('273 P3-8 中段卸载接缝无重复 \\r', !after2.includes('\r\r\n'), JSON.stringify(after2));

    // 文件末尾的 kom 块直接卸载：尾空行被吃掉时也不能写出 \r\r\n
    write(file, original);
    const inst2 = kom(['hook', 'install', '--target=kimi-code'], s);
    const unEof = kom(['hook', 'uninstall', '--target=kimi-code'], s);
    const afterEof = read(file) || '';
    assert('273 P3-8 文件末尾删块往返成功', inst2.code === 0 && unEof.code === 0, `${inst2.err}${unEof.err}${unEof.out}`);
    assert('273 P3-8 文件末尾删块保持 CRLF 且无 \\r\\r\\n', afterEof === original && !bareLf(afterEof) && !afterEof.includes('\r\r\n'),
      JSON.stringify(afterEof));
  }

  // ⑩ P0-2 补充：回滚失败逐项上报，不再被外层裸 catch 静默吞掉
  {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-rollback-fail-'));
    const home = path.join(root, 'home');
    const target = path.join(root, 'first.md');
    fs.mkdirSync(home, { recursive: true });
    write(target, 'before\n');
    const moduleUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'host-write.mjs')).href;
    const code = `const fs = await import('node:fs');\n`
      + `const { applyHostChanges } = await import(${JSON.stringify(moduleUrl)});\n`
      + `const target = ${JSON.stringify(target)};\n`
      + `applyHostChanges([\n`
      + `  { type: 'file-write', target, before: 'before\\n', after: 'after\\n' },\n`
      + `  { type: 'file-write', target: ${JSON.stringify(path.join(root, 'second.md'))}, before: null, get after() {\n`
      + `    fs.rmSync(target); fs.mkdirSync(target); throw new Error('boom');\n`
      + `  } },\n`
      + `], { plans: ['selftest'], label: 'selftest' });\n`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: KOM_DIR_FOR_TEST, encoding: 'utf8', env: { ...process.env, KOM_HOME: home, KOM_TOOLS_HOME: home },
    });
    const out = `${r.stdout}${r.stderr}`;
    assert('273 P0-2 回滚失败时显式上报失败项与原因',
      r.status !== 0 && /已尝试回滚 1\/2 项/.test(out) && /回滚失败 1 项：file-write /.test(out) && out.includes('boom'),
      `${r.status} ${out}`);
    removeTreeSafe(root);
  }
}

export const groups = [{ n: 273, fn: G273 }];
