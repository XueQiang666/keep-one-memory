// 架构收口与 A6 自检（组 42–50）
// 由 scripts/selftest.mjs 拆分而来；公共夹具见 ../selftest-harness.mjs。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { searchUnits, itemBlocks, sectionBounds } from '../lib/markdown.mjs';
import { lockFileFor } from '../lib/lock.mjs';
import { readTextOrThrow, writeText } from '../lib/base.mjs';
import { samePath } from '../lib/project.mjs';
import {
  KOM, KOM_DIR_FOR_TEST, ROOT, stats, TODAY, DAYS_AGO, assert, assertIncludes, group,
  sandbox, kom, approvedPref, MEM, read, write, scriptSource, claudeMd, declarationSandbox,
  editorFiles, TIDY_BATON, tidySandbox, pad2, fmt, elapsedSecs,
} from '../selftest-harness.mjs';

// ---------- 组 42：worktree 兼容：SIBLING 摘要 / 跨工作区在场 ----------
// 两个并行 worktree 各有一条记忆轨：主工作区 recall 必须看得见另一边的分支、焦点、MEMVER，
// 且另一工作区刚写过焦点时给出在场提示；自己写的不算「另一边」。
function G42() {
  group('worktree 兼容：SIBLING 摘要 / 跨工作区在场');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const wt = path.join(s.dir, 'wt');
    const g = (args, cwd = s.proj) => spawnSync('git', args, { cwd, encoding: 'utf8' });
    const add = g(['worktree', 'add', '-b', 'feat', wt]);
    assert('夹具：git worktree add 成功', add.status === 0, add.stderr);
    const iw = kom(['init'], s, { cwd: wt });
    assert('worktree 内 init 建出独立记忆层',
      iw.code === 0 && fs.existsSync(path.join(wt, '.keep-memory', 'INDEX.md'))
      && fs.existsSync(path.join(s.proj, '.keep-memory', 'INDEX.md')), iw.err);
    const fw = kom(['focus', '跨区在写焦点乙'], s, { cwd: wt });
    assert('worktree 内 focus 成功', fw.code === 0, fw.err);

    const r = kom(['recall'], s);
    const sibLine = r.out.split(/\r?\n/).find(l => l.startsWith('SIBLING') && l.includes('wt')) || '';
    assertIncludes('主工作区 recall 列出 SIBLING', r.out, 'SIBLING');
    assert('SIBLING 行指向另一工作区', sibLine.includes('/wt') || sibLine.includes('\\wt'), sibLine);
    assertIncludes('SIBLING 带对方分支', sibLine, 'branch=feat');
    assertIncludes('SIBLING 带对方焦点', sibLine, '跨区在写焦点乙');
    assert('SIBLING 带对方 MEMVER', /MEMVER [0-9a-f]{8}/.test(sibLine), sibLine);
    assertIncludes('主工作区看到跨工作区在场', r.out, '跨工作区在场');
    assert('在场行带对方命令与焦点', r.out.split(/\r?\n/).some(l => l.includes('跨工作区在场') && l.includes('跨区在写焦点乙')), r.out);

    const rw = kom(['recall'], s, { cwd: wt });
    assert('worktree 自己 recall 不把自己当跨工作区在场', !rw.out.includes('跨工作区在场'), rw.out);
    assertIncludes('worktree 侧 SIBLING 指回主工作区', rw.out, 'SIBLING');
  }
}

// ---------- 组 43：审计修复：init 记忆层继承 / recall 只读 ----------
// S1：已有 docs/memory 的项目再跑 init，必须沿用原位置，不能另造 .keep-memory 把旧层遮蔽。
// S2：recall 不搬共享记忆、不登记写者；机械瘦身只由显式 tidy 执行。
function G43() {
  group('审计修复：init 记忆层继承 / recall 只读');

  // ---------- S1：docs/memory 层被再次 init 遮蔽 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const first = kom(['init', '--dir', 'docs/memory'], s);
    assert('夹具：docs/memory 初始化成功', first.code === 0, first.out + first.err);
    kom(['focus', 'docs 层焦点'], s);

    const re = kom(['init'], s);
    assert('docs/memory 项目再次 init 退出码 0', re.code === 0, re.out + re.err);
    assert('再次 init 不新建 .keep-memory', !fs.existsSync(path.join(s.proj, '.keep-memory')));
    assertIncludes('再次 init 报告沿用现有层', re.out, '项目记忆已存在');
    assert('旧层接力棒与焦点仍在', (read(path.join(s.proj, 'docs', 'memory', 'open-loops.md')) || '').includes('docs 层焦点'));
    assertIncludes('AGENTS 指针仍指 docs/memory', read(path.join(s.proj, 'AGENTS.md')) || '', 'docs/memory/open-loops.md');
    const rec = kom(['recall'], s);
    assertIncludes('recall 仍指向 docs/memory', rec.out.replace(/\\/g, '/'), 'docs/memory');
    const reg = read(path.join(s.home, 'projects.md')) || '';
    assertIncludes('登记册记忆目录仍是 docs/memory', reg, 'docs/memory');
  }

  // ---------- S1：子目录 init 同样沿用上级 docs/memory ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init', '--dir', 'docs/memory'], s);
    const sub = path.join(s.proj, 'sub');
    fs.mkdirSync(sub, { recursive: true });
    const r = kom(['init'], s, { cwd: sub });
    assert('子目录 init 退出码 0', r.code === 0, r.out + r.err);
    assert('子目录 init 不在根另建 .keep-memory', !fs.existsSync(path.join(s.proj, '.keep-memory')));
    assertIncludes('子目录 init 提示沿用上层', r.out, '上层项目记忆');
    const rec = kom(['recall'], s);
    assertIncludes('子目录 init 后 recall 仍指 docs/memory', rec.out.replace(/\\/g, '/'), 'docs/memory');
  }

  // ---------- S1：同根双层检测（显式拒绝 / 默认点名 / doctor 体检） ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const bad = kom(['init', '--dir', 'docs/memory'], s);
    assert('同根已有 .keep-memory 时 --dir docs/memory 拒绝', bad.code === 1, bad.out + bad.err);
    assertIncludes('拒绝文案点明遮蔽', bad.out + bad.err, '遮蔽');
    assert('拒绝不落新层', read(path.join(s.proj, 'docs', 'memory', 'INDEX.md')) === null);
    assert('拒绝不改 AGENTS 指针', !(read(path.join(s.proj, 'AGENTS.md')) || '').includes('docs/memory'));

    // 模拟旧版 init 留下的双层：默认路径同样点名（不阻塞修复）
    write(path.join(s.proj, 'docs', 'memory', 'INDEX.md'), '# docs shadow\n');
    const again = kom(['init'], s);
    assertIncludes('同根双层时 init 点名被遮蔽层', again.out, '遮蔽');
    const doc = kom(['doctor'], s);
    assertIncludes('doctor 点名被遮蔽层', doc.out, '遮蔽');
  }

  // ---------- S1：嵌套 git 仓库不继承外层记忆层（D-07） ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const outer = path.join(s.dir, 'outer');
    const outerMem = path.join(outer, '.keep-memory');
    fs.mkdirSync(outerMem, { recursive: true });
    write(path.join(outerMem, 'INDEX.md'), '# OUTER\n');
    write(path.join(outerMem, 'open-loops.md'), '# 未竟事项\n\n## 当前焦点\n\n- [ ] OUTERFOCUS\n');
    const child = path.join(outer, 'repo');
    fs.mkdirSync(path.join(child, '.git'), { recursive: true });
    const r = kom(['focus', 'CHILDFOCUS'], s, { cwd: child });
    assert('嵌套 git 仓库不继承外层记忆层', r.code === 1, r.out + r.err);
    assert('外层接力棒未被写入', !(read(path.join(outerMem, 'open-loops.md')) || '').includes('CHILDFOCUS'));
  }

  // ---------- S2：recall 零写入 → 显式 tidy 才执行瘦身 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    const baton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 执行 demo · A1 描述', '',
      '## 下一步', '', '- [x] 已完成事项', '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '', '- 现场无改动', '',
    ].join('\n');
    write(loops, baton);
    const old = new Date(Date.now() - 20 * 60000);
    fs.utimesSync(loops, old, old);
    const writerPath = path.join(MEM(s), '.kom-writer.json');
    const arcPath = path.join(MEM(s), 'open-loops-archive.md');

    const rec = kom(['recall'], s);
    assert('recall 退出 0', rec.code === 0, rec.out + rec.err);
    assert('recall 不改共享接力棒', read(loops) === baton);
    assert('recall 不登记写者', read(writerPath) === null);
    assert('recall 不建归档', read(arcPath) === null);
    assert('recall 不宣称自动瘦身', !rec.out.includes('自动瘦身'), rec.out);

    const t = kom(['tidy'], s);
    assert('显式 tidy 退出 0', t.code === 0, t.out + t.err);
    assert('显式 tidy 才转存完成项', !(read(loops) || '').includes('已完成事项'));
    assert('显式 tidy 才建归档', read(arcPath) !== null);

    const f = kom(['focus', '后续焦点'], s);
    assert('tidy 后手工 focus 不报并行告警', !(f.out + f.err).includes('并行告警'), f.out + f.err);
    assertIncludes('弱信号只提示在途形态', f.out + f.err, '在途提示');
  }

  // ---------- S2：弱信号存在时 recall 仍保持只读 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 执行 demo · A1 描述', '',
      '## 下一步', '', '- [x] 已完成事项', '',
      '## 悬而未决', '',
      '## 备注 / 现场状态', '', '- 现场无改动', '',
    ].join('\n'));
    const before = read(loops);
    write(path.join(MEM(s), '.kom-writer.json'),
      JSON.stringify({ pid: 0, ts: Date.now(), cmd: 'batch' }));

    const rec = kom(['recall'], s);
    assertIncludes('弱信号只报在途提示', rec.out, '在途提示');
    assert('弱信号不报他人在场', !rec.out.includes('疑似有并行会话'), rec.out);
    assert('弱信号下 recall 仍零写入', read(loops) === before);
  }
}

// ---------- 组 44：审计修复：参数空值/吞开关 · 残留下次写 · 日志合并 · 决策归档检索 ----------
function G44() {
  group('审计修复：参数空值/吞开关 · 残留下次写 · 日志合并 · 决策归档检索');

  // M1/M2/M4：值开关不吞下一个开关、空值拒收、--if-ver= 走 last-read 兜底
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const logFile = () => path.join(MEM(s), 'log', `${TODAY}.md`);

    const swallow = kom(['log', '吞开关正文', '--focus', '--note'], s);
    assert('值开关不吞下一个开关', swallow.code === 1, swallow.out + swallow.err);
    assertIncludes('吞开关文案点明下一个是开关', swallow.out + swallow.err, '是开关');
    assert('吞开关失败不写日志', !(read(logFile()) || '').includes('吞开关正文'));
    assert('吞开关失败不改焦点', !(read(path.join(MEM(s), 'open-loops.md')) || '').includes('--note'));

    const daysEmpty = kom(['tidy', '--days='], s);
    assert('--days= 空值拒收', daysEmpty.code === 1, daysEmpty.out + daysEmpty.err);
    assertIncludes('空值文案说明危险后果', daysEmpty.out + daysEmpty.err, '全量转存');

    // --if-ver= 空值 = 未提供：外部改过记忆后必须按 last-read 拒写，而不是静默跳过校验
    kom(['recall'], s);
    fs.appendFileSync(path.join(MEM(s), 'INDEX.md'), '\n手改一行\n');
    const stale = kom(['focus', '空指纹写', '--if-ver='], s);
    assert('--if-ver= 走 last-read 兜底，过期即拒', stale.code === 1, stale.out + stale.err);
    assertIncludes('空指纹拒写仍给指纹文案', stale.out + stale.err, 'MEMVER 已从');
    kom(['recall'], s);
    assert('--if-ver= 重读后放行', kom(['focus', '空指纹新鲜', '--if-ver='], s).code === 0);
  }

  // M3：batch residue --clear 也是一次写，必须续指纹，下一次写不被自己拒
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'CLEARB'], s);
    kom(['batch', 'add', 'C1', '第一张'], s);
    kom(['batch', 'start', 'C1'], s);
    kom(['batch', 'residue', 'C1', '有残留'], s);
    assert('清残留成功', kom(['batch', 'residue', 'C1', '--clear'], s).code === 0);
    const next = kom(['batch', 'add', 'C2', '第二张'], s);
    assert('clear 后的下一次写不被自己拒', next.code === 0, next.out + next.err);
  }

  // M5：>90 天日报已判定要移走时不能再计入 512KB 总量，否则会多并 30–90 天日报
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const dir = path.join(MEM(s), 'log');
    const old = DAYS_AGO(120);
    const mid = DAYS_AGO(55);
    const fill = (d, bytes) => write(path.join(dir, `${d}.md`),
      `# ${d} 工作日志\n\n## 完成\n\n（无列表条目）\n\n## 结论 / 踩坑\n\n- ${d} 标记\n${'x'.repeat(bytes)}\n`);
    fill(old, 400 * 1024);
    fill(mid, 200 * 1024);
    const r = kom(['tidy'], s);
    assert('>90 天日报合并删除', !fs.existsSync(path.join(dir, `${old}.md`)));
    assert('55 天日报不被多并', fs.existsSync(path.join(dir, `${mid}.md`)));
    assertIncludes('只合并 1 个日报', r.out, '1 个日报');
  }

  // M6：月报已有该日标记而日报仍在（删除失败/中断）→ 下轮只补删、不重复并入
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const dir = path.join(MEM(s), 'log');
    const d = '2026-06-01';
    write(path.join(dir, '2026-06.md'),
      `# 2026-06 工作日志（由 kom tidy 按月合并）\n\n<!-- kom-merge:${d}.md -->\n# ${d} 工作日志\n\n- UNIQMERGE 已并入\n`);
    write(path.join(dir, `${d}.md`), `# ${d} 工作日志\n\n- UNIQMERGE 已并入\n`);
    const r = kom(['tidy'], s);
    assert('已并入日报只补删', !fs.existsSync(path.join(dir, `${d}.md`)));
    assert('月报不重复并入', ((read(path.join(dir, '2026-06.md')) || '').match(/UNIQMERGE/g) || []).length === 1);
    assertIncludes('补删计入合并数', r.out, '1 个日报');
  }

  // R-01：日期标记／标题不是当前日报全文已保存的证据。
  for (const entry of ['tidy', 'recall']) {
    for (const existing of ['changed', 'quoted']) {
      const s = sandbox();
      const d = DAYS_AGO(120);
      const dir = path.join(MEM(s), 'log');
      write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
      const body = `# ${d} 工作日志\n\n- ORIGINAL_BODY\n- ADDED_AFTER_MERGE\n`;
      const month = path.join(dir, `${d.slice(0, 7)}.md`);
      write(month, existing === 'changed'
        ? `# 月报\n\n<!-- kom-merge:${d}.md -->\n# ${d} 工作日志\n\n- ORIGINAL_BODY\n`
        : `# 月报\n\nExample: # ${d} 工作日志\n`);
      const daily = path.join(dir, `${d}.md`);
      write(daily, body);
      const monthBefore = read(month);
      const r = kom([entry], s);
      assert(`R-01 ${entry}/${existing} 成功`, r.code === 0, r.out + r.err);
      if (entry === 'recall') {
        assert(`R-01 recall/${existing} 不自动合并或删日报`, read(month) === monthBefore && fs.existsSync(daily));
        assertIncludes(`R-01 recall/${existing} 新内容仍可检索`, kom(['search', 'ADDED_AFTER_MERGE'], s).out, '共 1 处命中');
        continue;
      }
      assert(`R-01 ${entry}/${existing} 全文已保存才删源`,
        (read(month) || '').includes(body.trimEnd()) && !fs.existsSync(daily), read(month));
      assertIncludes(`R-01 ${entry}/${existing} 新内容可检索`, kom(['search', 'ADDED_AFTER_MERGE'], s).out, '共 1 处命中');
      const before = read(month);
      // 模拟月报写成、日报未删；当前全文完全相同，不应再追加一版。
      write(daily, body);
      fs.rmSync(path.join(MEM(s), '.kom-lastver.json'), { force: true });
      const again = kom([entry], s);
      assert(`R-01 ${entry}/${existing} 重跑幂等`, again.code === 0 && read(month) === before && !fs.existsSync(daily), again.out + again.err);
    }
  }

  // R-01：月报写入失败不得先删日报。
  {
    const s = sandbox();
    const d = DAYS_AGO(120);
    write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
    const dir = path.join(MEM(s), 'log');
    const daily = path.join(dir, `${d}.md`);
    const body = `# ${d} 工作日志\n\n- R01_WRITE_FAIL\n`;
    write(daily, body);
    const code = `import fs from 'node:fs'; import {pathToFileURL} from 'node:url';
      const rename = fs.renameSync;
      fs.renameSync = function(a, b) {
        if (String(b).endsWith(${JSON.stringify(`${d.slice(0, 7)}.md`)})) { const e = new Error('R01 ENOSPC'); e.code = 'ENOSPC'; throw e; }
        return rename.call(this, a, b);
      };
      process.argv = [process.execPath, ${JSON.stringify(KOM)}, 'tidy'];
      await import(pathToFileURL(${JSON.stringify(KOM)}).href);`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_READ_ONLY: '0' },
    });
    assert('R-01 月报写失败保留日报', r.status === 1 && read(daily) === body, r.stdout + r.stderr);
  }

  // M8：决策轮转后仍可被 search 命中（归档不是失联）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.appendFileSync(path.join(MEM(s), 'decisions.md'), '\n### [已废弃] 旧方案 ARCHKEY\n\n- 结论：旧接口下线\n');
    kom(['tidy'], s);
    assert('决策归档已生成', read(path.join(MEM(s), 'decisions-archive.md')) !== null);
    const r = kom(['search', 'ARCHKEY'], s);
    assert('search 命中决策归档', r.code === 0 && r.out.includes('decisions-archive.md'), r.out);
  }

  {
    const s = sandbox();
    write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
    write(path.join(MEM(s), 'decisions.md'), '### [已废弃：替换] STATEKEY\n- 高标题相关性旧方案\n\n### 普通\n- STATEKEY CURRENT\n- 完成不等于失效\n\n### 普通二\n- STATEKEY 自然语言已废弃但无明确标记 NATURAL\n');
    write(path.join(MEM(s), 'open-loops.md'), '- [x] STATEKEY DONE\n- STATEKEY [已废弃] ITEMOLD\n');
    write(path.join(MEM(s), 'decisions-archive.md'), '### 历史\n- STATEKEY ARCHIVED\n');
    const r = kom(['search', 'STATEKEY'], s);
    const results = r.out.split(/\n(?=\d+\. )/).slice(1);
    assert('明确废弃即使标题更相关仍排在所有非废弃之后', results.length === 6 && results.slice(0, 4).every(b => b.includes('状态：当前/未标记废弃')) && results.slice(4).every(b => b.includes('状态：已废弃')), r.out);
    assert('同相关性当前文件排在归档之前', r.out.indexOf('CURRENT') < r.out.indexOf('ARCHIVED'), r.out);
    assert('归档明确标记且不等同废弃', results.some(b => b.includes('ARCHIVED') && b.includes('当前/未标记废弃 · 归档')), r.out);
    assert('完成勾选不是废弃', results.some(b => b.includes('DONE') && b.includes('状态：当前/未标记废弃')), r.out);
    assert('自然语言废弃不作状态推断', results.some(b => b.includes('NATURAL') && b.includes('状态：当前/未标记废弃')), r.out);
    const historical = kom(['search', 'ARCHIVED', '--scope=archive'], s);
    assertIncludes('只有历史内容时仍召回', historical.out, '共 1 处命中');
    write(path.join(MEM(s), 'decisions-archive.md'), '### 历史ADR\n- 背景：oldbackground\n- 决定：olddecision\n');
    assertIncludes('决策归档同样跨字段AND', kom(['search', 'oldbackground', 'olddecision', '--scope=decisions'], s).out, '共 1 处命中');
  }

  // 硬预算提示与实际体积一致：不可机械搬的大块内容不能宣称「在硬预算内」
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, (read(loops) || '').replace(
      '- [ ] <待确认的问题 / 等依赖 / 等决定 · 提出于 YYYY-MM-DD>',
      `- [ ] 超长悬案 ${'长'.repeat(8000)}`));
    const r = kom(['tidy'], s);
    assert('大块悬而未决不被机械搬', (read(loops) || '').includes('超长悬案'));
    assertIncludes('tidy 如实点名仍超硬预算', r.out, '仍超');
    assert('不再谎报在硬预算内', !r.out.includes('体积在 14KB 硬预算内'), r.out);
  }
}

// ---------- 组 45：审计修复 A3：原子写 / 写失败收口 / 批次指针自愈 ----------
function G45() {
  group('审计修复 A3：原子写 / 写失败收口 / 批次指针自愈');

  const tempFiles = (root) => {
    const out = [];
    const walk = (d) => {
      let es = [];
      try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tmp-\d+-\d+$/.test(e.name)) out.push(p);
      }
    };
    walk(root);
    return out;
  };

  // 原子写成功：覆盖写内容完整，不残留临时文件
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['focus', '第一次焦点'], s);
    kom(['focus', '第二次焦点'], s);
    kom(['log', '原子写一笔'], s);
    const leftovers = tempFiles(s.dir);
    assert('原子写不残留临时文件', leftovers.length === 0, leftovers.join('、'));
    assert('覆盖写保留最新焦点', (read(path.join(MEM(s), 'open-loops.md')) || '').includes('第二次焦点'));
  }

  // D-09：原子替换保留原 mode；新建文件用显式 0600（POSIX 才有可移植语义）
  if (process.platform !== 'win32') {
    {
      const s = sandbox({ git: true });
      kom(['init', '--global'], s);
      const p = path.join(s.home, 'profile.md');
      fs.chmodSync(p, 0o600);
      const r = approvedPref(['pref', '权限保持测试'], s);
      assert('覆盖写成功', r.code === 0, r.err);
      assert('覆盖写保留 0600', (fs.statSync(p).mode & 0o777) === 0o600, (fs.statSync(p).mode & 0o777).toString(8));
    }
    {
      const s = sandbox();
      kom(['init', '--global'], s);
      const q = path.join(s.home, 'profile.md');
      assert('新建记忆文件默认 0600', (fs.statSync(q).mode & 0o777) === 0o600, (fs.statSync(q).mode & 0o777).toString(8));
    }
  }

  // 读失败：读改写路径必须拒绝覆盖（B-05），给中文原因且目标保持原状
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const target = path.join(s.home, 'profile.md');
    fs.rmSync(target);
    fs.mkdirSync(target);
    const r = approvedPref(['pref', '原子写失败测试'], s);
    assert('读失败退出码 1', r.code === 1, r.out + r.err);
    assertIncludes('读失败给中文原因', r.out + r.err, '读取失败');
    assert('读失败不吐英文堆栈', !(r.out + r.err).includes('at Object.'), r.err);
    assert('读失败不残留临时文件', tempFiles(s.home).length === 0, tempFiles(s.home).join('、'));
  }

  // 写失败（ENOTDIR）：目标父路径是普通文件 → 中文原因 + komWrite 标记 + 无临时件
  {
    const dir = path.join(ROOT, 'write-strict');
    fs.mkdirSync(dir, { recursive: true });
    const blocker = path.join(dir, 'blocker');
    write(blocker, 'x');
    let err = null;
    try { writeText(path.join(blocker, 'x.md'), 'y'); } catch (e) { err = e; }
    assert('写失败给中文原因', !!err && err.message.includes('写入失败'), err && err.message);
    assert('写失败带 komWrite 标记', !!err && err.komWrite === true);
    assert('写失败不残留临时文件', fs.readdirSync(dir).join(',') === 'blocker', fs.readdirSync(dir).join(','));
  }

  // R-02：只让归档读取报错、写入仍可用；tidy 必须拒写，recall 保持只读。
  for (const kind of ['loops', 'decisions', 'daily', 'budget']) {
    for (const entry of ['tidy', 'recall']) {
      const s = sandbox();
      write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
      let source, archive, body;
      if (kind === 'decisions') {
        source = path.join(MEM(s), 'decisions.md');
        archive = path.join(MEM(s), 'decisions-archive.md');
        body = '### [已废弃] R02_SOURCE\n- 保存原文\n';
      } else if (kind === 'daily') {
        source = path.join(MEM(s), 'log', `${TODAY}.md`);
        archive = path.join(MEM(s), 'log', 'archive', `${TODAY}.md`);
        body = `# ${TODAY} 工作日志\n\n## 完成\n\n` + Array.from({ length: 30 }, (_, i) => `- R02_SOURCE${i} ${'长'.repeat(400)}\n`).join('');
      } else {
        source = path.join(MEM(s), 'open-loops.md');
        archive = path.join(MEM(s), 'open-loops-archive.md');
        body = '# 未竟事项\n\n## 当前焦点\n- [ ] 普通焦点\n\n## 下一步\n' + (kind === 'loops'
          ? '- [x] R02_SOURCE\n'
          : Array.from({ length: 30 }, (_, i) => `- R02_SOURCE${i} ${'长'.repeat(400)}\n`).join(''));
      }
      write(source, body);
      write(archive, '# 历史归档\n- R02_OLD_HISTORY\n');
      const old = read(archive);
      const code = `import fs from 'node:fs'; import {pathToFileURL} from 'node:url';
        const read = fs.readFileSync; const target = ${JSON.stringify(archive)};
        fs.readFileSync = function(p, ...args) {
          if (String(p) === target) { const e = new Error('R02 injected EACCES'); e.code = 'EACCES'; throw e; }
          return read.call(this, p, ...args);
        };
        process.argv = [process.execPath, ${JSON.stringify(KOM)}, ${JSON.stringify(entry)}];
        await import(pathToFileURL(${JSON.stringify(KOM)}).href);`;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
        cwd: s.proj, encoding: 'utf8',
        env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_READ_ONLY: '0' },
      });
      const output = (r.stdout || '') + (r.stderr || '');
      if (entry === 'recall') {
        assert(`R-02 recall/${kind} 不读取或改写归档`, r.status === 0 && !output.includes('读取失败'), output);
        assert(`R-02 recall/${kind} 保留历史与来源`, read(source) === body && read(archive) === old);
        assertIncludes(`R-02 ${kind} recall 仍给清单`, output, 'PROJECT');
        continue;
      }
      assert(`R-02 ${entry}/${kind} 明确报读取失败`, output.includes('读取失败'), output);
      assert(`R-02 ${entry}/${kind} 保留历史与来源`, read(source) === body && read(archive) === old);
      assert(`R-02 ${entry}/${kind} 退出码符合入口契约`, r.status === 1, output);
    }
  }

  // 多文件流转：归档写失败时接力棒不动（先归档后改棒 + 原子替换）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, (read(loops) || '')
      .replace('- <下次开工第一个动作>', '- [x] 待转存的完成项')
      .replace('- [ ] <正在做的事项 —— 一句话说清完成形态>', '- [ ] 普通焦点'));
    fs.mkdirSync(path.join(MEM(s), 'open-loops-archive.md'));
    const r = kom(['tidy'], s);
    assert('归档写失败退出码 1', r.code === 1, r.out + r.err);
    assertIncludes('归档目标为目录时先拒绝读取', r.out + r.err, '读取失败');
    assert('归档写失败不动接力棒', (read(loops) || '').includes('- [x] 待转存的完成项'));
    assert('归档写失败不残留临时文件', tempFiles(MEM(s)).length === 0, tempFiles(MEM(s)).join('、'));
  }

  // 归档幂等：归档成功、主文件没写成（崩溃窗口）后重跑，不追加第二份
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    const arcPath = path.join(MEM(s), 'open-loops-archive.md');
    const item = '- [x] ROTATEKEY 待转存';
    write(loops, (read(loops) || '').replace('- <下次开工第一个动作>', item));
    kom(['tidy'], s);
    assert('首次归档写入原文', (read(arcPath) || '').includes('ROTATEKEY'));
    // 真实 kill 在归档已写、主文件未写时；pending marker 保留，重跑只清理主文件
    const crash = sandbox({ git: true });
    kom(['init', '--global'], crash);
    kom(['init'], crash);
    const crashLoops = path.join(MEM(crash), 'open-loops.md');
    const crashArc = path.join(MEM(crash), 'open-loops-archive.md');
    write(crashLoops, (read(crashLoops) || '').replace('- <下次开工第一个动作>', item));
    const killed = kom(['tidy'], crash, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'tidy-loops-source' } });
    assert('归档崩溃 kill 发生在主文件写入前', killed.code !== 0 && read(crashLoops)?.includes('ROTATEKEY') && read(crashArc)?.includes('ROTATEKEY'), killed.out + killed.err);
    kom(['tidy'], crash);
    assert('重跑后主文件仍被清理', !(read(crashLoops) || '').includes('ROTATEKEY'));
    assert('归档不重复追加', ((read(crashArc) || '').match(/ROTATEKEY/g) || []).length === 1);
  }

  // 机械状态写失败只降级：last-read 目标被目录占住时 recall 仍应成功
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.mkdirSync(path.join(MEM(s), '.kom-lastver.json'));
    const r = kom(['recall'], s);
    assert('机械状态写失败不阻塞 recall', r.code === 0, r.out + r.err);
  }

  // 批次指针自愈：close 改完状态行但没删掉 .current 时，后续 batch new 不被挡
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'STALE'], s);
    kom(['batch', 'add', 'C1', '卡一'], s);
    assert('close --force 成功', kom(['batch', 'close', '--force'], s).code === 0);
    const dir = path.join(MEM(s), 'batches');
    const closed = fs.readdirSync(dir).find(f => f.endsWith('.md'));
    write(path.join(dir, '.current'), `${closed}\n`);
    const r = kom(['batch', 'new', 'NEXT'], s);
    assert('已关闭指针不挡新批次', r.code === 0, r.out + r.err);
    assertIncludes('自愈时点名已关闭批次', r.out, '已关闭');
    const cur = (read(path.join(dir, '.current')) || '').trim();
    assert('.current 指向新批次', cur.includes('NEXT'), cur);
  }

  // drift 是对账只读命令：存在唯一在途批次时只借它的 doc，不认领、不写 .current
  // （loadBatch 的自动认领有写副作用，无锁的 drift 必须走 readOnly）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const bDir = path.join(MEM(s), 'batches');
    write(path.join(bDir, '2026-09-01-只读批次.md'),
      '# 批次：只读批次\n\n> 开始：2026-09-01 · 状态：进行中\n> 权威文档：doc/schedule.md\n\n'
      + '## 卡片\n\n- [ ] D1 卡一\n');
    kom(['drift'], s);
    assert('drift 不认领在途批次（.current 未被写）', !fs.existsSync(path.join(bDir, '.current')));
    assert('drift 不改写批次文件', read(path.join(bDir, '2026-09-01-只读批次.md')).includes('状态：进行中'));
  }
}

// ---------- 组 46：架构：模块依赖无环 / 公共解析单点 ----------
function G46() {
  group('架构：模块依赖无环 / 公共解析单点');

  const libDir = path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib');
  const libSource = (f) => read(path.join(libDir, f)) || '';
  const files = fs.readdirSync(libDir).filter(f => f.endsWith('.mjs'));
  const deps = new Map();
  for (const f of files) {
    const set = new Set();
    for (const m of libSource(f).matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)) set.add(m[1]);
    deps.set(f, set);
  }
  const missing = [];
  for (const [f, set] of deps) for (const d of set) if (!files.includes(d)) missing.push(`${f} → ${d}`);
  assert('本地 import 均指向存在的模块', missing.length === 0, missing.join('、'));
  // Q2-03：守卫自身不能 0 采集——依赖边必须有非零下界
  const edgeCount = [...deps.values()].reduce((n, s) => n + s.size, 0);
  assert('依赖边采集非空', edgeCount > 0, `采集到 ${edgeCount} 条（文件 ${files.length}）`);

  const state = new Map(); // 1 = 访问中，2 = 已完成
  const cycles = [];
  const dfs = (f, trail) => {
    const st = state.get(f) || 0;
    if (st === 2) return;
    if (st === 1) { cycles.push([...trail, f].join(' → ')); return; }
    state.set(f, 1);
    for (const d of deps.get(f) || []) dfs(d, [...trail, f]);
    state.set(f, 2);
  };
  for (const f of files) dfs(f, []);
  assert('模块依赖无环', cycles.length === 0, cycles.slice(0, 3).join(' | '));

  assert('公共解析模块存在', fs.existsSync(path.join(libDir, 'markdown.mjs')));
  assert('markdown 四件套齐全', ['sectionBounds', 'itemBlocks', 'firstOpenItem', 'markerBlock']
    .every(n => new RegExp(`export function ${n}\\(`).test(libSource('markdown.mjs'))));
  assert('公共常量模块齐全', ['ARCHIVE_FILE', 'DECISIONS_ARCHIVE_FILE', 'LOG_ARCHIVE_DIR']
    .every(n => new RegExp(`export const ${n}\\b`).test(libSource('paths.mjs'))));
  // Q3-03：记忆层位置单点 / 登记册行判定单点 / 路径同一性单点
  assert('记忆层位置常量单点定义', /export const MEM_DIR_RELS = \['\.keep-memory', 'docs\/memory'\]/.test(libSource('project.mjs'))
    && /for \(const rel of MEM_DIR_RELS\)/.test(libSource('project.mjs')), 'findProject 未用 MEM_DIR_RELS');
  assert('findOrphanMemDir 使用 MEM_DIR_RELS', /for \(const rel of MEM_DIR_RELS\)/.test(libSource('project.mjs')));
  assert('recall 使用 MEM_DIR_RELS', /MEM_DIR_RELS/.test(libSource('recall.mjs')));
  const rowDefs = files.filter(f => /\b(?:export\s+)?const\s+isRow\s*=/.test(libSource(f)));
  assert('registry isRow 只有一处定义', rowDefs.length === 1 && rowDefs[0] === 'registry-read.mjs', rowDefs.join('、'));
  assert('registry 复用共享 isRow', /import\s*\{[^}]*\bisRow\b[^}]*\}\s*from\s*['"]\.\/registry-read\.mjs['"]/.test(libSource('registry.mjs')));
  assert('samePath 大小写不敏感（Windows）', process.platform !== 'win32' || samePath('C:\\Temp\\A', 'c:\\temp\\a'));

  // 分层方向锁：读侧不反向依赖写侧命令层，机械瘦身不依赖读侧
  assert('tidy 不反向依赖 recall', !/from\s+['"]\.\/recall\.mjs['"]/.test(libSource('tidy.mjs')));
  assert('search 不依赖写侧 tidy', !/from\s+['"]\.\/tidy\.mjs['"]/.test(libSource('search.mjs')));
  assert('recall 不依赖 batch 命令层', !/from\s+['"]\.\/batch\.mjs['"]/.test(libSource('recall.mjs')));
  // AF-1：分层守护从「三条禁边」升级为「read 侧只许碰只读面」——
  // 禁边拦不住没列进清单的边（recall → reflect 就是这么漏的），所以对 reflect 单独加正向规则。
  assert('AF-1 recall 不 import reflect 写侧', !/from\s+['"]\.\/reflect\.mjs['"]/.test(libSource('recall.mjs')));
  assert('AF-1 recall 走 reflect 只读面', /from\s+['"]\.\/reflect-read\.mjs['"]/.test(libSource('recall.mjs')));
  assert('AF-1 reflect 仍 re-export 只读面（旧调用点不破）', /export \* from '\.\/reflect-read\.mjs'/.test(libSource('reflect.mjs')));
  // 只读层的依赖面白名单在组 117（表驱动，覆盖 recall 之外的读侧模块）
  assert('分区解析单点（tidy）', !/function\s+(sectionBounds|itemBlocks)\s*\(/.test(libSource('tidy.mjs')));
  assert('分区解析单点（recall）', !/function\s+batonSection\s*\(/.test(libSource('recall.mjs')));

  // 结构契约单点：分区边界 / 子分区 / 条目 / 勾选框 / 最后更新只在 markdown.mjs 定义
  const mdSrc = libSource('markdown.mjs');
  assert('结构契约常量在 markdown.mjs 单点定义',
    ['SECTION_BOUNDARY_RE', 'SECTION_TITLE_RE', 'SUBSECTION_LINE_RE', 'ITEM_LINE_RE',
      'OPEN_CHECKBOX_RE', 'DONE_CHECKBOX_RE', 'QUOTE_LINE_RE', 'LAST_UPDATE_RE']
      .every(k => new RegExp(`export const ${k} =`).test(mdSrc)));
  assert('各模块不内联分区边界正则（markdown.mjs 之外）',
    files.filter(f => f !== 'markdown.mjs').every(f => !/\^##\\s\+/.test(libSource(f))));
  const inlineTitleMatchers = files.filter(f => f !== 'markdown.mjs' && /\^##\\s\*/.test(libSource(f)));
  assert('分区标题匹配变体已被采集（防守卫 0 采集）', inlineTitleMatchers.length > 0, inlineTitleMatchers.join(','));
  assert('firstOpenItem 与 status 计数共用 checkbox 规则',
    /OPEN_CHECKBOX_RE/.test((mdSrc.split('export function firstOpenItem')[1] || '').slice(0, 500)));

  {
    const md = '# 根\r\n\r\n## 分区\r\n- parent\r\n  child\r\n- sibling\r\n';
    const units = searchUnits(md);
    const lists = units.filter(u => u.type === 'list');
    assert('纯解析CRLF列表范围对应原文行', lists.length === 2 && lists[0].start === 4 && lists[0].end === 5 && lists[1].start === 6, JSON.stringify(lists));
    assert('纯解析标题链按层级保存', lists[0]?.headings.map(h => h.title).join('/') === '根/分区');
    const lines = md.split(/\r?\n/);
    assert('旧itemBlocks解析行为保持不变', JSON.stringify(itemBlocks(lines, 3, 6).map(b => b.idx)) === '[[3,4],[5]]');
    assert('旧sectionBounds解析行为保持不变', JSON.stringify(sectionBounds(lines, /^## 分区/)) === JSON.stringify({ head: 2, start: 3, end: 7 }));
    const adr = searchUnits('### ADR\n- 背景\n#### 原因\n- 原因正文\n## 上级终止\n- 另一正文\n', { adr: true }).filter(u => u.type === 'adr');
    assert('ADR下级标题不截断但上级标题终止', adr.length === 1 && adr[0].start === 1 && adr[0].end === 4, JSON.stringify(adr));
    assert('search依赖公共searchUnits解析', /import\s*\{[^}]*searchUnits[^}]*\}\s*from\s*['"]\.\/markdown\.mjs['"]/.test(libSource('search.mjs')));
  }

  // firstOpenItem 兼容有序：焦点写成 1. [ ] 时并行启发式仍能读到——否则有序写法静默失效
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'),
      '# 未竟事项\n\n## 当前焦点\n\n1. [ ] 执行 有序写法的在途任务\n\n## 下一步\n');
    const r = kom(['recall'], s);
    assertIncludes('firstOpenItem 识别有序焦点（并行启发式生效）', r.out, '执行 有序写法的在途任务');
  }
}

// ---------- 组 47：架构 A5：MEMVER 只计工作状态 / 写入纪元缓存 ----------
function G47() {
  group('架构 A5：MEMVER 只计工作状态 / 写入纪元缓存');

  const libSource = (f) => read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';
  const verOf = (s) => (kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/) || [])[1];

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const v1 = verOf(s);
    assert('夹具 MEMVER 可得', !!v1, String(v1));

    // 归档是历史不是工作状态：只改归档，指纹不动
    write(path.join(MEM(s), 'open-loops-archive.md'), '# 归档\n\n- 旧条目\n');
    write(path.join(MEM(s), 'decisions-archive.md'), '# 决策归档\n\n- 旧决策\n');
    write(path.join(MEM(s), 'log', 'archive', '2026-01-01.md'), '# 2026-01-01 归档\n');
    const v2 = verOf(s);
    assert('归档变化不计入 MEMVER', v1 === v2, `${v1} -> ${v2}`);

    // 工作状态变化仍推进指纹
    fs.appendFileSync(path.join(MEM(s), 'open-loops.md'), '\n<!-- work change -->\n');
    const v3 = verOf(s);
    assert('工作状态变化推进 MEMVER', v3 !== v2, `${v2} -> ${v3}`);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s); // 落 last-read 基线
    // 只改归档：缺省 CAS 不应把这次变化误判成工作状态被改
    write(path.join(MEM(s), 'open-loops-archive.md'), '# 归档\n\n- 只动归档\n');
    const okWrite = kom(['focus', '归档变化后写'], s);
    assert('归档变化不触发 CAS 误拒', okWrite.code === 0, okWrite.out + okWrite.err);
    // 工作状态变化照旧拒写
    fs.appendFileSync(path.join(MEM(s), 'open-loops.md'), '\n<!-- work change -->\n');
    const rej = kom(['focus', '工作状态变化后写'], s);
    assert('工作状态变化仍触发 CAS 拒写', rej.code === 1, rej.out + rej.err);
    assertIncludes('拒写仍给指纹文案', rej.out + rej.err, 'MEMVER 已从');
  }

  // 源码契约：缓存按写入纪元失效；机械状态写不推进纪元（避免无谓重算）
  assert('MEMVER 缓存按 WRITE_EPOCH 失效', /WRITE_EPOCH/.test(libSource('memory.mjs')) && /memCache/.test(libSource('memory.mjs')));
  const baseSrc = libSource('base.mjs');
  const quietBody = (baseSrc.split('export function writeTextQuiet')[1] || '').slice(0, 200);
  assert('机械状态写不推进写入纪元', !/WRITE_EPOCH\+\+/.test(quietBody), quietBody);
}

// ---------- 组 48：架构 A4：跨进程写锁 ----------
function G48() {
  group('架构 A4：跨进程写锁');

  const libSource = (f) => read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';

  // 持锁：focus / tidy / batch 拒写；recall 保持只读；dry-run 不抢锁
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const lock = lockFileFor(MEM(s));
    write(lock, JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'hold' }));

    const f = kom(['focus', '持锁时写焦点'], s);
    assert('持锁时 focus 拒写', f.code === 1, f.out + f.err);
    assertIncludes('拒写点名持锁进程', f.out + f.err, 'PID');
    assertIncludes('拒写给锁文件路径', f.out + f.err, 'kom-');

    const t = kom(['tidy'], s);
    assert('持锁时 tidy 拒写', t.code === 1, t.out + t.err);
    const td = kom(['tidy', '--dry-run'], s);
    assert('dry-run 不抢写锁', td.code === 0, td.out + td.err);
    const b = kom(['batch', 'new', 'LOCKB'], s);
    assert('持锁时 batch 拒写', b.code === 1, b.out + b.err);

    const rec = kom(['recall'], s);
    assert('持锁时 recall 仍成功且保持只读', rec.code === 0, rec.out + rec.err);
    assert('recall 不尝试自动瘦身', !rec.out.includes('自动瘦身跳过'), rec.out);
    assert('持锁时 recall 不创建写者登记', read(path.join(MEM(s), '.kom-writer.json')) === null);

    fs.rmSync(lock, { force: true });
    const ok = kom(['focus', '解锁后写焦点'], s);
    assert('解锁后 focus 放行', ok.code === 0, ok.out + ok.err);
    assert('命令正常退出后锁已释放', !fs.existsSync(lock));
  }

  // D-02：显式 tidy 写失败只降级；recall 始终只读，失败清理后 tidy 可恢复
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const logFile = path.join(MEM(s), 'log', `${TODAY}.md`);
    let body = `# ${TODAY} 工作日志\n\n## 完成\n\n`;
    for (let i = 1; i <= 40; i++) body += `- 09:00 SKIPLOG${pad2(i)} ${'流水'.repeat(150)}\n`;
    write(logFile, body);
    const before = read(logFile);
    const arcPath = path.join(MEM(s), 'log', 'archive', `${TODAY}.md`);
    fs.mkdirSync(arcPath, { recursive: true }); // 归档路径被目录占住 → 写失败
    const lock = lockFileFor(MEM(s));
    const rec = kom(['recall'], s);
    assert('归档不可写时 recall 仍只读成功', rec.code === 0, rec.out + rec.err);
    assert('recall 不改主日志', read(logFile) === before);
    assertIncludes('recall 仍输出项目根', rec.out, 'project_root');
    assert('recall 不抢写锁', !fs.existsSync(lock));
    const failed = kom(['tidy'], s);
    assert('显式 tidy 归档失败退出非 0', failed.code !== 0, failed.out + failed.err);
    assert('tidy 失败后锁已释放', !fs.existsSync(lock));
    fs.rmSync(arcPath, { recursive: true, force: true });
    const r2 = kom(['tidy'], s);
    assert('移除失败条件后 tidy 恢复', r2.code === 0, r2.out + r2.err);
    assertIncludes('恢复后日志瘦身执行', r2.out, '日志单日超限');
  }

  // 陈旧锁（坏档 + 超时）可接管，接管后正常释放
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const lock = lockFileFor(MEM(s));
    write(lock, '{broken');
    const old = new Date(Date.now() - 5 * 60000);
    fs.utimesSync(lock, old, old);
    const f = kom(['focus', '接管陈旧锁'], s);
    assert('坏档超时锁可接管', f.code === 0, f.out + f.err);
    assert('接管后锁已释放', !fs.existsSync(lock));
  }

  // fail() 走 process.exit 时退出钩子仍释放锁（CAS 拒绝路径）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s);
    fs.appendFileSync(path.join(MEM(s), 'open-loops.md'), '\n<!-- work change -->\n');
    const lock = lockFileFor(MEM(s));
    const f = kom(['focus', 'CAS 失败后退出'], s);
    assert('CAS 失败退出 1', f.code === 1, f.out + f.err);
    assert('fail 退出也释放锁', !fs.existsSync(lock));
  }

  // 全局层（KOM_HOME）写锁：pref / forget / wire 持锁拒写；
  // touchActivity 与 run 登记是尽力而为的元数据，抢不到锁只跳过，不阻塞主流程
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const lock = lockFileFor(s.home);
    write(lock, JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'hold-global' }));

    const p = approvedPref(['pref', '持全局锁时的新偏好'], s);
    assert('持全局锁时 pref 拒写', p.code === 1, p.out + p.err);
    assertIncludes('pref 拒写点名持锁进程', p.out + p.err, 'PID');

    const fg = kom(['forget'], s);
    assert('持全局锁时 forget 拒写', fg.code === 1, fg.out + fg.err);

    const w = kom(['wire'], s);
    assert('持全局锁时 wire 拒写', w.code === 1, w.out + w.err);

    const u = kom(['unwire'], s);
    assert('持全局锁时 unwire 拒写', u.code === 1, u.out + u.err);

    // 登记册刷新是尽力而为：抢不到全局锁只跳过，focus 本身照常成功
    const f = kom(['focus', '全局锁被占时的焦点'], s);
    assert('全局锁被占不阻塞 focus', f.code === 0, f.out + f.err);
    assert('全局锁被占仍写入接力棒',
      (read(path.join(MEM(s), 'open-loops.md')) || '').includes('全局锁被占时的焦点'));

    fs.rmSync(lock, { force: true });
    assert('解锁后 pref 放行', approvedPref(['pref', '解锁后的新偏好'], s).code === 0);
    assert('全局锁正常退出后已释放', !fs.existsSync(lock));
  }

  // B-05：严格读取只把「不存在」当空；其余读错误必须抛出，供读改写路径拒绝覆盖
  {
    const dir = path.join(ROOT, 'readtext-strict');
    fs.mkdirSync(dir, { recursive: true });
    assert('readTextOrThrow：缺失文件返回 null', readTextOrThrow(path.join(dir, 'nope.md')) === null);
    let threw = false;
    try { readTextOrThrow(dir); } catch (e) { threw = !!e.komRead; }
    assert('readTextOrThrow：不可读路径抛 komRead 错误', threw);
  }

  // 模块接入契约：写命令模块必须经过写锁
  assert('写命令模块均接入写锁', ['loops.mjs', 'batch.mjs', 'tidy.mjs']
    .every(f => /from\s+['"]\.\/lock\.mjs['"]/.test(libSource(f))));
  assert('全局层写模块均接入写锁', ['prefs.mjs', 'registry.mjs', 'memory.mjs', 'wire.mjs']
    .every(f => /from\s+['"]\.\/lock\.mjs['"]/.test(libSource(f))));
  assert('lock 模块只用低层依赖', !/from\s+['"]\.\/(recall|tidy|batch|search)\.mjs['"]/.test(libSource('lock.mjs')));
}

// ---------- 组 49：低级清理：search 无命中落指纹 / 月报龄 / init 参数 / 死代码 ----------
function G49() {
  group('低级清理：search 无命中落指纹 / 月报龄 / init 参数 / 死代码');

  const libSource = (f) => read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';

  // search 无命中也是读：落 last-read，随后写不被更早的基线误拒
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s);
    fs.appendFileSync(path.join(MEM(s), 'INDEX.md'), '\n<!-- external edit -->\n');
    const q = kom(['search', '绝对不存在的词ZZ'], s);
    assert('无命中搜索退出码 0', q.code === 0, q.out + q.err);
    assertIncludes('无命中搜索给出提示', q.out, '无命中');
    const f = kom(['focus', '搜索后写焦点'], s);
    assert('无命中搜索后写不被误拒', f.code === 0, f.out + f.err);
    fs.appendFileSync(path.join(MEM(s), 'conventions.md'), '\n- HITBASELINE 唯一正文\n');
    const hit = kom(['search', 'HITBASELINE', '--scope=all'], s);
    assertIncludes('命中搜索先确认真实命中', hit.out, '共 1 处命中');
    assert('命中搜索也刷新last-read基线', kom(['focus', '命中搜索后续写'], s).code === 0);
  }

  {
    const s = sandbox();
    write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
    const files = ['conventions.md', 'glossary.md', 'open-loops.md', 'decisions.md', 'batches/budget.md'];
    const resultBlocks = out => out.split(/\n(?=\d+\. )/).slice(1).map(b => b.split('\n共 ')[0]);
    for (const f of files) write(path.join(MEM(s), f), Array.from({ length: 6 }, (_, i) => `- BUDGETKEY item${i}`).join('\n'));
    const limited = kom(['search', 'BUDGETKEY'], s);
    const blocks = resultBlocks(limited.out);
    assert('全局最多20条且统计全部30处命中', blocks.length === 20 && limited.out.includes('共 30 处命中') && limited.out.includes('实际展示 20 条'), limited.out);
    assertIncludes('上限省略数准确', limited.out, '上限省略 10 条；预算省略 0 条');
    const counts = new Map();
    for (const b of blocks) {
      const label = b.split(' · 行')[0].replace(/^\d+\. /, '');
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    assert('每文件5条上限并继续搜索后续文件', counts.size === 4 && [...counts.values()].every(n => n === 5), JSON.stringify([...counts]));
    assert('排名保留全局排序而非文件内重编号', blocks.some(b => b.startsWith('7. ')) && !blocks.some(b => b.startsWith('6. ')), limited.out);
    assert('预算查询输出重复稳定', limited.out === kom(['search', 'BUDGETKEY'], s).out);

    for (const f of files) write(path.join(MEM(s), f), Array.from({ length: 5 }, (_, i) => `- UNICODEKEY ${i} ${String.fromCodePoint(0x1f680).repeat(1400)}`).join('\n'));
    const unicode = kom(['search', 'UNICODEKEY'], s);
    const unicodeBlocks = resultBlocks(unicode.out);
    assert('标准输出含元信息统计换行不超过12000码点', Array.from(unicode.out).length <= 12000, String(Array.from(unicode.out).length));
    assert('长Unicode片段触发输出预算而非只受条数上限', /预算省略 [1-9]\d* 条/.test(unicode.out), unicode.out.slice(-250));
    assert('非BMP字符按码点而非UTF16单位计数', unicode.out.length > Array.from(unicode.out).length && unicode.out.includes(String.fromCodePoint(0x1f680)));
    assert('Unicode输出没有截断产生的孤立代理项', !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(unicode.out));
    assert('每条渲染片段含省略标记仍不超过800码点', unicodeBlocks.length > 0 && unicodeBlocks.every(b => Array.from(b.split('\n').filter(l => l.startsWith('    ')).join('\n') + '\n').length <= 800));
    assertIncludes('长行裁剪有明确省略标记', unicode.out, '[行内省略]');
    for (const f of files) write(path.join(MEM(s), f), '');
    const long = '- ' + '前'.repeat(1600) + 'TAILMATCH' + '后'.repeat(1600) + '\n';
    write(path.join(MEM(s), 'conventions.md'), long);
    const tail = kom(['search', 'TAILMATCH'], s);
    assertIncludes('先匹配后截断且优先展示长行尾部关键词', tail.out, 'TAILMATCH');
    assertIncludes('长行尾部关键词确实命中而非仅查询头', tail.out, '共 1 处命中');
    write(path.join(MEM(s), 'conventions.md'), 'İ'.repeat(450) + 'TARGET' + 'x'.repeat(1200) + '\n');
    const expanded = kom(['search', 'target'], s);
    const expandedSnippet = expanded.out.split('\n').filter(line => /^    \d+: /.test(line)).join('\n');
    assert('小写展开后裁剪按原始码点定位且片段保留关键词', expanded.code === 0 && expanded.out.includes('共 1 处命中') &&
      expandedSnippet.includes('TARGET'), expanded.out + expanded.err);
    write(path.join(MEM(s), 'decisions.md'), '### 省略测试\n- firstneedle\n' + Array.from({ length: 120 }, () => '  不相关填充内容').join('\n') + '\n- lastneedle\n');
    write(path.join(MEM(s), 'conventions.md'), '');
    const gap = kom(['search', 'firstneedle', 'lastneedle'], s);
    assertIncludes('跨字段片段保留首个查询词原文', gap.out, ': - firstneedle');
    assertIncludes('跨字段片段保留末个查询词原文', gap.out, ': - lastneedle');
    assertIncludes('非连续原文行明确省略而不制造连续短语', gap.out, '[省略原文行]');
    const meta = kom(['search', '超长查询'.repeat(1500)], s);
    assert('超长查询元信息同样受12000码点限制', Array.from(meta.out).length <= 12000);
    assertIncludes('元信息截断明示', meta.out, '[元信息省略]');
  }

  // 月度合并文件按月末算龄（按当月 1 日会把 30 天虚报成 59 天）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const now = new Date();
    const prevEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    const name = `${prevEnd.getFullYear()}-${pad2(prevEnd.getMonth() + 1)}`;
    write(path.join(MEM(s), 'log', `${name}.md`), `# ${name} 工作日志\n\n- 月度合并\n`);
    const st = kom(['status'], s);
    const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const gap = Math.round((today0 - prevEnd) / 86400000);
    assertIncludes('月报按月末算龄', st.out, `最近日志：${name}（${gap} 天前）`);
  }

  // 月度排序键：归档排在同月未合并日报之前——最新轨迹是日报，归档不能被当成「最近日志」注入
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const now = new Date();
    const prevEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    const month = `${prevEnd.getFullYear()}-${pad2(prevEnd.getMonth() + 1)}`;
    const day = `${month}-${pad2(prevEnd.getDate())}`;
    write(path.join(MEM(s), 'log', `${month}.md`), `# ${month} 工作日志\n\n## 完成\n- 月度归档条目\n`);
    write(path.join(MEM(s), 'log', `${day}.md`), `# ${day} 工作日志\n\n## 完成\n- 当日最新条目\n`);
    const r = kom(['recall'], s);
    const logLines = r.out.split(/\r?\n/).filter(l => l.startsWith('LOG '));
    assert('同月并存时 recall 注入日报而非月度归档',
      logLines.length === 1 && logLines[0].includes(`${day}.md`), logLines.join(' / '));
    const st = kom(['status'], s);
    assertIncludes('同月并存时最近日志取日报', st.out, `最近日志：${day}`);
  }

  // --global 与 --dir 互斥：全局位置由 KOM_HOME 指定
  {
    const s = sandbox({ git: true });
    const r = kom(['init', '--global', '--dir', 'docs/memory'], s);
    assert('init --global --dir 拒收', r.code === 1, r.out + r.err);
    assertIncludes('拒收文案说明全局位置由 KOM_HOME 指定', r.out + r.err, '不接受 --dir');
    assert('拒收后不建全局层', read(path.join(s.home, 'profile.md')) === null);
  }

  // 死代码/残注释清理的源码契约
  assert('NEXT_ITEM_ANY_RE 已清', !/NEXT_ITEM_ANY_RE/.test(libSource('base.mjs')));
  assert('scaffold forceFiles 已清', !/forceFiles/.test(libSource('project.mjs')));
  assert('git.mjs 尾部残注释已清', !/登记册路径列比较/.test(libSource('git.mjs')));
}

// ---------- 组 50：架构 A6：自测拆分 / 组注册完整 ----------
function G50() {
  group('架构 A6：自测拆分 / 组注册完整');

  const scripts = path.join(KOM_DIR_FOR_TEST, 'scripts');
  const entry = read(path.join(scripts, 'selftest.mjs')) || '';
  assert('入口文件已瘦身', Buffer.byteLength(entry) < 10 * 1024, `${Buffer.byteLength(entry)}B`);
  assert('入口不再内联分组', !/function G\d+\(\) \{/.test(entry));

  const harness = read(path.join(scripts, 'selftest-harness.mjs')) || '';
  assert('公共夹具模块存在', /export function assert\(/.test(harness) && /export function sandbox\(/.test(harness));
  // Q2-05：worker 必须有 error/timeout 兜底，沙箱清理必须 finally + KEEP 开关，失败信息含 spawn/信号
  assert('worker 有 error 与超时监听', /ch\.on\('error'/.test(entry) && /KOM_SELFTEST_WORKER_TIMEOUT_MS/.test(entry), '缺少 worker 兜底');
  assert('沙箱清理走 KEEP 开关', /KOM_SELFTEST_KEEP/.test(entry), '缺少 KEEP 开关');
  assert('kom 失败信息含 spawn/信号原因', /\[spawn 失败\]/.test(harness) && /\[被信号终止\]/.test(harness));

  const dir = path.join(scripts, 'selftests');
  let mods = [];
  try { mods = fs.readdirSync(dir).filter(f => f.endsWith('.mjs')).sort(); } catch { /* 未拆分 */ }
  assert('分组文件已拆分', mods.length >= 4, mods.join(','));
  const all = mods.map(f => read(path.join(dir, f)) || '').join('\n');
  const regs = [...all.matchAll(/\{ n: (\d+), fn: G(\d+) \}/g)];
  // Q2-03：组注册改棘轮（≥50），新增组不再报错
  assert('分组注册数不低于 50（棘轮，新增组不报错）', regs.length >= 50, String(regs.length));
  // 注册表按 n 排序后才交给入口执行；跨文件书写顺序不构成契约，这里同样排序后校验
  const nums = regs.map(m => ({ n: Number(m[1]), fn: Number(m[2]) })).sort((a, b) => a.n - b.n);
  assert('组号连续且函数名一致', nums.every((r, i) => r.n === i + 1 && r.fn === r.n),
    nums.slice(0, 8).map(r => r.n).join(','));
  const sizeOfMod = (f) => Buffer.byteLength(read(path.join(dir, f)) || '');
  const big = mods.filter(f => sizeOfMod(f) > 60 * 1024);
  assert('单组文件不再超 60KB', big.length === 0, big.join(','));
  // Q2-03 预警线：55KB 起提示拆分（不判失败）
  const warnBig = mods.filter(f => sizeOfMod(f) > 55 * 1024);
  if (warnBig.length) console.log(`  ! 分组文件预警：${warnBig.map(f => `${f} ${(sizeOfMod(f) / 1024).toFixed(1)}KB`).join('、')}（>55KB，计划拆分）`);
}

export const groups = [
  { n: 42, fn: G42 },
  { n: 43, fn: G43 },
  { n: 44, fn: G44 },
  { n: 45, fn: G45 },
  { n: 46, fn: G46 },
  { n: 47, fn: G47 },
  { n: 48, fn: G48 },
  { n: 49, fn: G49 },
  { n: 50, fn: G50 },
];
