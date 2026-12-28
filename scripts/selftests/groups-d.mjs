// 契约 / 成本 / worktree（组 34–41）
// 由 scripts/selftest.mjs 拆分而来；公共夹具见 ../selftest-harness.mjs。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  KOM, KOM_DIR_FOR_TEST, ROOT, stats, TODAY, DAYS_AGO, assert, assertIncludes, group,
  sandbox, kom, approvedPref, MEM, read, write, scriptSource, claudeMd, declarationSandbox,
  editorFiles, TIDY_BATON, tidySandbox, pad2, fmt, elapsedSecs, outsideTmpProbe,
} from '../selftest-harness.mjs';

// ---------- 组 34：分支并发：切分支感知 / worktree 提示 / 登记册去重 / log union ----------
function G34() {
  group('分支并发：切分支感知 / worktree 提示 / 登记册去重 / log union');

  {
    // K1 切分支感知：lastver 记录分支；分支变了 recall 提示「检出非并行」；
    // 旧版 lastver 无 branch 字段静默跳过；拒写文案按分支是否变化分流
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s);
    const lvPath = path.join(MEM(s), '.kom-lastver.json');
    const lv = JSON.parse(read(lvPath));
    assert('lastver 记录读取时分支', lv.branch === 'master', JSON.stringify(lv));
    write(lvPath, JSON.stringify({ ...lv, branch: 'feat-x' }));
    const r = kom(['recall'], s);
    assertIncludes('recall 提示分支切换', r.out, '分支切换');
    assertIncludes('分支切换提示带旧分支名', r.out, 'feat-x');
    assertIncludes('分支切换提示说明非并行写入', r.out, '非并行写入');
    write(lvPath, JSON.stringify({ ver: lv.ver, ts: Date.now(), pid: 1, kind: 'read', cmd: 'recall' }));
    assert('旧版 lastver 无分支字段 → 无切换提示', !kom(['recall'], s).out.includes('分支切换'));
    // 不带分片 = 旧档回退整层，专门验证分支变化时的检出恢复路径（UG-05 起 focus 带分片走范围对账）
    write(lvPath, JSON.stringify({ ver: 'deadbeef', branch: 'feat-x', ts: Date.now(), pid: 1, kind: 'read', cmd: 'recall' }));
    const rf = kom(['focus', '测试焦点'], s);
    assertIncludes('分支不同 → 拒写给检出恢复路径', rf.out + rf.err, '分支从 feat-x 切到了 master');
    assert('分支不同 → 不教 git log 回放', !(rf.out + rf.err).includes('git log -p'), rf.out + rf.err);
    write(lvPath, JSON.stringify({ ver: 'deadbeef', branch: 'master', ts: Date.now(), pid: 1, kind: 'read', cmd: 'recall' }));
    const rf2 = kom(['focus', '测试焦点'], s);
    assertIncludes('分支相同 → 原并行写入文案', rf2.out + rf2.err, 'git log -p');
  }

  {
    // K2 worktree 提示：无姊妹工作区不提示；有则列路径与分支；worktree 侧互见；移除后提示消失
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = (args, cwd = s.proj) => spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert('无姊妹工作区 → 无分支并发提示', !kom(['recall'], s).out.includes('分支并发提示'));
    g(['worktree', 'add', '-b', 'feat-b', path.join(s.dir, 'wt-b'), 'master']);
    g(['worktree', 'add', '-b', 'feat-c', path.join(s.dir, 'wt-c'), 'master']);
    const r = kom(['recall'], s);
    assertIncludes('recall 列出姊妹工作区', r.out, '分支并发提示');
    const sibLines = r.out.split(/\r?\n/).filter(l => l.startsWith('SIBLING'));
    assert('提示带路径与分支', sibLines.some(l => l.includes('wt-b') && l.includes('branch=feat-b')), sibLines.join('\n'));
    assertIncludes('提示带第二个工作区分支', r.out, 'branch=feat-c');
    assertIncludes('提示给出合并对账指引', r.out, 'sync-guide「分支并发」收口');
    kom(['init'], s, { cwd: path.join(s.dir, 'wt-b') });
    const r2 = kom(['recall'], s, { cwd: path.join(s.dir, 'wt-b') });
    assertIncludes('worktree 侧也能看到主线工作区', r2.out, '分支并发提示');
    g(['worktree', 'remove', '--force', path.join(s.dir, 'wt-c')]);
    g(['worktree', 'remove', '--force', path.join(s.dir, 'wt-b')]);
    assert('姊妹工作区移除 → 提示消失', !kom(['recall'], s).out.includes('分支并发提示'));
  }

  {
    // K3 登记册去重：登记按名字+路径并列（同名不同路径不覆盖）；活跃只更本路径行；退册仍按名全退
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const reg = path.join(s.home, 'projects.md');
    const rowFor = (p, d) => `| proj | ${p} | - | .keep-memory | 测试 | ${d} |`;
    const otherProj = path.join(s.dir, 'other', 'proj');
    write(reg, '# 项目登记\n\n| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 |\n|---|---|---|---|---|---|\n'
      + `<!-- keep-one-memory:projects:start -->\n${rowFor(s.proj, DAYS_AGO(3))}\n${rowFor(otherProj, DAYS_AGO(9))}\n<!-- keep-one-memory:projects:end -->\n`);
    kom(['log', '活跃一笔'], s);
    let out = read(reg);
    const lineOf = (p) => out.split('\n').find(l => l.includes(p));
    assert('活跃只刷新本路径行', (lineOf(s.proj) || '').includes(TODAY), lineOf(s.proj));
    assert('同名另一路径行不被误更', (lineOf(otherProj) || '').includes(DAYS_AGO(9)), lineOf(otherProj));
    // 同名不同路径再 init → 原位更新对应行，不追加第三行
    fs.mkdirSync(otherProj, { recursive: true });
    write(path.join(otherProj, 'a.md'), 'x\n');
    const g2 = (args) => spawnSync('git', args, { cwd: otherProj, encoding: 'utf8' });
    g2(['init', '-q', '-b', 'master']);
    g2(['config', 'user.email', 't@t.local']);
    g2(['config', 'user.name', 'tester']);
    g2(['add', '.']);
    g2(['commit', '-qm', 'init']);
    kom(['init'], s, { cwd: otherProj });
    out = read(reg);
    const rows = out.split('\n').filter(l => l.startsWith('| proj |'));
    assert('同名不同路径 → 两行并存', rows.length === 2, rows.join(' / '));
    // 退册按名清理：worktree 并列的两行一起退（契约：名字是唯一查找键）
    const f = kom(['forget', '--dir', otherProj], s);
    assert('forget --dir 退出码 0', f.code === 0, f.err);
    out = read(reg);
    assert('forget 按名退掉并列行', !out.split('\n').some(l => l.startsWith('| proj |')), out);
  }

  {
    // K4 log union 合并行：init 写 .keep-memory/.gitattributes；幂等；doctor 点名缺失
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const ga = read(path.join(MEM(s), '.gitattributes'));
    assert('init 写 .keep-memory/.gitattributes', !!ga && ga.includes('log/*.md merge=union'), ga);
    kom(['init'], s);
    assert('init 幂等不重复写 union 行', (read(path.join(MEM(s), '.gitattributes')).match(/merge=union/g) || []).length === 1);
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    fs.rmSync(path.join(MEM(s2), '.gitattributes'));
    const d = kom(['doctor'], s2);
    assertIncludes('doctor 点名缺 union 行', d.out + d.err, 'union 合并行');
    const ok2 = kom(['doctor'], s);
    assert('union 行齐 → doctor 不报', !(ok2.out + ok2.err).includes('union 合并行'), ok2.out + ok2.err);
  }

}

// ---------- 组 35：P0 护栏：wire 临时目录拒写 / doctor+recall 指针路径体检 ----------
function G35() {
  group('P0 护栏：wire 临时目录拒写 / doctor+recall 指针路径体检');

  {
    // wire 护栏：KOM_HOME 指向临时目录而编辑器配置根是真实目录 → 拒写且真实文件零改动
    const s = sandbox();
    kom(['init', '--global'], s);
    const tools = outsideTmpProbe(`.selftest-tools-never-written-${process.pid}`);
    const r = kom(['wire'], s, { home: s.home, tools });
    assert('wire 临时目录 home 拒写退出码 1', r.code === 1 && (r.out + r.err).includes('拒写'), r.out + r.err);
    assertIncludes('拒写文案点名测试环境变量出路', r.out + r.err, 'unset KOM_HOME');
    assertIncludes('拒写文案给 --force 出路', r.out + r.err, '--force');
    assert('拒写时真实路径零创建', !fs.existsSync(tools), tools);
  }

  {
    // 两边都在临时目录（自测沙箱常规形态）→ 不误拦；--force 是 wire 的合法开关
    const s = sandbox();
    editorFiles(s);
    const r = kom(['init', '--global'], s);
    assert('沙箱两边都在临时目录 → wire 不误拦', r.code === 0, r.err);
    assert('wire --force 合法开关不误拒', kom(['wire', '--force'], s).code === 0);
  }

  {
    // doctor：记忆路径死链点名（脚本路径有效、记忆路径死链的 P0 事故形态）
    const s = sandbox({ git: true });
    editorFiles(s);
    kom(['init', '--global'], s);
    kom(['init'], s);
    assert('记忆路径健康时 doctor 不报死链', kom(['doctor'], s).code === 0);
    write(claudeMd(s),
      '# CLAUDE.md\n\n<!-- keep-one-memory:start -->\n'
      + '- 每次会话开始，先读全局记忆（存在才读）：`C:/definitely/not/here/profile.md` 与 `C:/definitely/not/here/coding-style.md`，遵循其中的用户偏好与编码习惯。\n'
      + `- 有 Node 时先跑一次 \`node ${KOM} recall\`：开场恢复\n<!-- keep-one-memory:end -->\n`);
    const r = kom(['doctor'], s);
    assert('doctor 点名死链记忆路径退出码 1', r.code === 1, r.out);
    assertIncludes('doctor 死链路径原文可见', r.out, 'definitely/not/here/profile.md');
    assertIncludes('doctor 给重跑 wire 指引', r.out, '重跑 kom wire');
  }

  {
    // C-01：脚本路径存在但指向旧副本时必须点名，不能只看 exists
    const s = sandbox({ git: true });
    editorFiles(s);
    kom(['init', '--global'], s);
    kom(['init'], s);
    const stale = path.join(s.dir, 'old-skill', 'scripts', 'kom.mjs');
    fs.mkdirSync(path.dirname(stale), { recursive: true });
    write(stale, '// 旧副本\n');
    write(claudeMd(s),
      '# CLAUDE.md\n\n<!-- keep-one-memory:start -->\n'
      + `- 每次会话开始，先读全局记忆（存在才读）：\`${path.join(s.home, 'profile.md')}\` 与 \`${path.join(s.home, 'coding-style.md')}\`，遵循其中的用户偏好与编码习惯。\n`
      + `- 有 Node 时先跑一次 \`node ${stale} recall\`：开场恢复\n<!-- keep-one-memory:end -->\n`);
    const r = kom(['doctor'], s);
    assert('doctor 点名指向旧副本的脚本路径退出码 1', r.code === 1, r.out + r.err);
    assertIncludes('doctor 旧副本路径原文可见', r.out, 'old-skill');
    assertIncludes('doctor 旧副本给重跑 wire 指引', r.out, '重跑 kom wire');
    // UG-05：wire 指向别处时报错不改写（静默改写会让「指针指向哪份代码」不可审计），
    // 改写要显式 --rewrite——因此 doctor 恢复绿灯的路径是 wire --rewrite，不是裸 wire。
    const w = kom(['wire'], s);
    assert('wire 指向别处时退出码 1 且不改写', w.code === 1 && (read(claudeMd(s)) || '').includes('old-skill'),
      w.out + w.err);
    assert('wire 报错时给出改写开关', /kom wire --rewrite/.test(w.out + w.err), w.out + w.err);
    assert('wire --rewrite 后 doctor 恢复绿灯', kom(['wire', '--rewrite'], s).code === 0 && kom(['doctor'], s).code === 0);
  }

  {
    // recall 指针自检：死链每会话必经点轻报（退出码不变），健康时零输出
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    assert('recall 指针健康零新增输出', !kom(['recall'], s).out.includes('指针块记忆路径失效'));
    write(claudeMd(s),
      '# CLAUDE.md\n\n<!-- keep-one-memory:start -->\n'
      + '- 每次会话开始，先读全局记忆（存在才读）：`C:/definitely/not/here/profile.md` 与 `C:/definitely/not/here/coding-style.md`，遵循其中的用户偏好与编码习惯。\n'
      + `- 有 Node 时先跑一次 \`node ${KOM} recall\`：开场恢复\n<!-- keep-one-memory:end -->\n`);
    const r = kom(['recall'], s);
    assertIncludes('recall 点名死链记忆路径', r.out, '指针块记忆路径失效');
    assertIncludes('recall 死链给重跑 wire 指引', r.out, '重跑 kom wire');
    assert('recall 死链不算失败（退出码 0）', r.code === 0, r.err);
  }

  {
    // D-06：wire 遇到残缺指针块必须汇总并让退出码反映失败
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    write(claudeMd(s), '# CLAUDE.md\n\n<!-- keep-one-memory:start -->\n- 残缺块\n');
    const r = kom(['wire'], s);
    assert('wire 遇到残缺块退出码 1', r.code === 1, r.out + r.err);
    assertIncludes('wire 汇总残缺入口', r.out, '残缺');
    assertIncludes('wire 点名残缺编辑器', r.out, 'Claude Code');
  }

  {
    // D-06：项目指针残缺时 init / unwire --project 不得静默成功
    const s = sandbox({ git: true });
    editorFiles(s);
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'AGENTS.md'), '# AGENTS.md\n\n<!-- keep-one-memory:start -->\n- 残缺块\n');
    const r = kom(['init'], s);
    assert('init 遇到残缺 AGENTS 退出码 1', r.code === 1, r.out + r.err);
    assertIncludes('init 点名残缺项目指针', r.out, '残缺');
    const u = kom(['unwire', '--project'], s);
    assert('unwire --project 遇到残缺块退出码 1', u.code === 1, u.out + u.err);
  }
}

// ---------- 组 36：读侧治理：桩降级 / 棒硬预算 / log 月度合并 ----------
function G36() {
  group('读侧治理：桩降级 / 棒硬预算 / log 月度合并');

  {
    // 桩降级：14 天前的「待跟进（…快照转存）」桩降级为纯索引行；新鲜桩与已降级行不动
    const baton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '',
      `- [ ] 待跟进（${DAYS_AGO(20)} 快照转存）：二十年前的旧桩该降级了（全文 open-loops-archive.md）`,
      `- [ ] 待跟进（${DAYS_AGO(2)} 快照转存）：刚留的桩还在处理窗口内`,
      '- [ ] 待跟进（2026-01-01 快照转存·已降级）：全文见 open-loops-archive.md',
      '', '## 悬而未决', '',
    ].join('\n');
    const s = tidySandbox(baton);
    const r = kom(['tidy'], s);
    const loops = () => read(path.join(MEM(s), 'open-loops.md')) || '';
    assertIncludes('桩降级回显', r.out, '桩降级');
    assertIncludes('过期桩降级为纯索引行', loops(), `待跟进（${DAYS_AGO(20)} 快照转存·已降级）：全文见 open-loops-archive.md`);
    assert('降级丢掉截断正文', !loops().includes('二十年前的旧桩该降级了'));
    assert('新鲜桩不动', loops().includes('刚留的桩还在处理窗口内'));
    assert('已降级行不重复降级', (loops().match(/已降级/g) || []).length === 2, loops());
    assert('降级不写归档（全文本来就在归档）', !(read(path.join(MEM(s), 'open-loops-archive.md')) || '').includes('二十年前的旧桩'));
    const r2 = kom(['tidy'], s);
    assert('二次 tidy 降级幂等', !r2.out.includes('桩降级'), r2.out);
  }

  {
    // 棒硬预算：按字节（14KB），不做条数截断。40 条长条目（整棒 ~72KB）→ 只留顶部最新 1 条，
    // 其余整块转存归档；焦点/悬而未决/备注不机械搬
    const big = (n) => `条目${n}：${'内容'.repeat(300)}`;
    const entries = [];
    for (let i = 1; i <= 40; i++) entries.push(`- ${big(i)}`);
    const baton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '', ...entries, '',
      '## 悬而未决', '',
      '- [ ] 悬而未决的事不碰', '',
      '## 备注 / 现场状态', '',
      '- 现场备注也不碰', '',
    ].join('\n');
    assert('硬截夹具本身超 14KB 硬预算', Buffer.byteLength(baton, 'utf8') > 14 * 1024);
    const s = tidySandbox(baton);
    const r = kom(['tidy'], s);
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    const nextBody = loops.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assertIncludes('硬截回显', r.out, '硬预算');
    assert('「下一步」按字节预算只留最新 1 条', (nextBody.match(/^- 条目/gm) || []).length === 1,
      String((nextBody.match(/^- 条目/gm) || []).length));
    assert('留下的「下一步」不超过 8KB 分区预算', Buffer.byteLength(nextBody, 'utf8') <= 8 * 1024,
      String(Buffer.byteLength(nextBody, 'utf8')));
    assert('焦点不碰', loops.includes('当前事项'));
    assert('悬而未决不碰', loops.includes('悬而未决的事不碰'));
    assert('备注不碰', loops.includes('现场备注也不碰'));
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    assertIncludes('归档标注硬预算截断', arc, '硬预算');
    assert('只搬不删：条目2 与条目40 全文在归档', arc.includes('条目2：') && arc.includes('条目40：'));
    assert('留下的是最新条目（条目1 未转存）', loops.includes('条目1：') && !arc.includes('条目1：'));
  }

  {
    // log 月度合并：>90 天日报并入 YYYY-MM.md 并删除日报，search 命中不变，近日报不动
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', '2026-06-01.md'), '# 2026-06-01 工作日志\n\n## 完成\n- 09:00 OLDMERGEKEY 六月一笔\n');
    write(path.join(MEM(s), 'log', '2026-06-20.md'), '# 2026-06-20 工作日志\n\n## 完成\n- 10:00 六月第二笔\n');
    write(path.join(MEM(s), 'log', '2026-07-05.md'), '# 2026-07-05 工作日志\n\n## 结论 / 踩坑\n- 七月一笔\n');
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY} 工作日志\n\n## 完成\n- 今天的不合并 NEWMERGEKEY\n`);
    const r = kom(['tidy'], s);
    const dir = path.join(MEM(s), 'log');
    assertIncludes('月度合并回显', r.out, '月度合并');
    assert('旧日报已删除', !fs.existsSync(path.join(dir, '2026-06-01.md'))
      && !fs.existsSync(path.join(dir, '2026-06-20.md')) && !fs.existsSync(path.join(dir, '2026-07-05.md')));
    assert('近日报保留', fs.existsSync(path.join(dir, `${TODAY}.md`)));
    const june = read(path.join(dir, '2026-06.md')) || '';
    const july = read(path.join(dir, '2026-07.md')) || '';
    assertIncludes('六月合并文件含第一笔', june, 'OLDMERGEKEY 六月一笔');
    assertIncludes('六月合并文件逐字保留第二笔', june, '六月第二笔');
    assertIncludes('七月单开一个月度文件', july, '七月一笔');
    assertIncludes('search 命中月度合并文件', kom(['search', 'OLDMERGEKEY'], s).out, '2026-06.md');
    assert('recall 必读仍是近日报', kom(['recall'], s).out.includes(`${TODAY}.md`));
  }

  {
    // 备注体积口径：备注本体未超 2KB、仅「### 调试现场」超限时，不得误转备注条目。
    // 判断「备注是否超限」与「能转什么」必须同一口径——调试现场在排查期永不动，
    // 把它算进备注预算会让 50 字节的备注因 8KB 调试现场被误判超限。
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const debugBulk = Array.from({ length: 20 },
      (_, i) => `- ${DAYS_AGO(1)} 调试记录${i}：${'排查'.repeat(60)}`);
    const baton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '', '- 下一动作', '',
      '## 悬而未决', '',
      '- [ ] 悬着的事', '',
      '## 备注 / 现场状态', '',
      `- ${DAYS_AGO(1)} 前一天现场保留`,
      `- ${TODAY} 最新现场保留`, '',
      '### 调试现场（排查进行中才保留，解决后转入当日 log）', '',
      ...debugBulk, '',
    ].join('\n');
    assert('备注口径夹具：整棒在 14KB 硬预算内', Buffer.byteLength(baton, 'utf8') < 14 * 1024,
      String(Buffer.byteLength(baton, 'utf8')));
    write(path.join(MEM(s), 'open-loops.md'), baton);
    kom(['tidy'], s);
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    assert('调试现场超 2KB 不误转备注本体', loops.includes('前一天现场保留'), loops.slice(0, 400));
    assert('调试现场本身永不动', loops.includes('调试记录0'));
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    assert('备注本体未进归档', !arc.includes('前一天现场保留'), arc.slice(0, 300));
  }
}

// ---------- 组 37：实战缺口：SCENE 未推笔数 / 停滞提醒消音 ----------
function G37() {
  group('实战缺口：SCENE 未推笔数 / 停滞提醒消音');

  {
    // SCENE 未推笔数：本地领先上游 1 笔 → SCENE 自带；无上游仓库不输出
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    assert('无上游仓库无未推提示', !kom(['recall'], s).out.includes('未推'));
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    write(path.join(s.proj, 'b.md'), 'b\n');
    g(['add', '.']);
    g(['commit', '-qm', 'feat: second']);
    const base = (g(['rev-parse', 'HEAD~1']).stdout || '').trim();
    g(['update-ref', 'refs/remotes/origin/master', base]);
    // @{u} 解析需要 remote 定义与 fetch refspec（只设 branch.*.merge 会报 not stored as remote-tracking）
    g(['remote', 'add', 'origin', 'https://example.invalid/x.git']);
    g(['config', 'branch.master.remote', 'origin']);
    g(['config', 'branch.master.merge', 'refs/heads/master']);
    const r = kom(['recall'], s);
    assertIncludes('SCENE 自带未推笔数', r.out, '未推 1 笔');
    assertIncludes('未推笔数在 SCENE 行内', r.out, '个文件 · 未推 1 笔');
  }

  {
    // 停滞提醒消音：老偏好层触发提醒 → --stale-ok 消音 30 天；带正文拒收
    const s = sandbox();
    kom(['init', '--global'], s);
    write(path.join(s.home, 'profile.md'), '# 用户画像\n\n## 沟通与协作\n\n- 2026-09-01 · 旧偏好一条 · 出处：t\n');
    const r1 = kom(['recall'], s, { cwd: s.dir });
    assertIncludes('停滞提醒出现', r1.out, '未进新条目');
    assertIncludes('提醒带消音出口', r1.out, '--stale-ok');
    const bad = kom(['pref', '不该带正文', '--stale-ok'], s, { cwd: s.dir });
    assert('带正文的 --stale-ok 拒收', bad.code === 1 && (bad.out + bad.err).includes('--stale-ok'), bad.out + bad.err);
    const okr = kom(['pref', '--stale-ok'], s, { cwd: s.dir });
    assert('消音退出码 0', okr.code === 0, okr.err);
    assertIncludes('消音回显天数', okr.out, '30 天');
    assert('消音后 recall 不再提醒', !kom(['recall'], s, { cwd: s.dir }).out.includes('未进新条目'));
    assert('消音后 status 不再提醒', !kom(['status', '--metrics'], s, { cwd: s.dir }).out.includes('未进新条目'));
    // D-05：写入新 pref 必须清掉消音，恢复正常提醒周期
    const pref = approvedPref(['pref', '新偏好一条'], s, { cwd: s.dir });
    assert('写入新 pref 成功', pref.code === 0, pref.err);
    assert('写 pref 清掉消音文件', !fs.existsSync(path.join(s.home, '.stale-dismiss.json')));
    const profile = path.join(s.home, 'profile.md');
    write(profile, (read(profile) || '').replace(TODAY, DAYS_AGO(20)));
    assert('消音清除后提醒恢复', kom(['recall'], s, { cwd: s.dir }).out.includes('未进新条目'));
  }

  {
    // A-01：KOM_READ_ONLY=1 时读命令不写任何文件，写命令统一拒收
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, `${read(loops) || ''}\n- [x] READONLYTIDY 只读模式完成项\n`);
    const before = read(loops);
    const lastver = path.join(MEM(s), '.kom-lastver.json');
    const r = kom(['recall'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('只读 recall 成功', r.code === 0, r.out + r.err);
    assert('只读 recall 不宣称自动瘦身', !r.out.includes('自动瘦身'), r.out);
    assert('只读 recall 不改接力棒', read(loops) === before);
    assert('只读 recall 不写 lastver', !fs.existsSync(lastver));
    const bl = kom(['batch', 'list'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('只读 batch list 成功', bl.code === 0, bl.out + bl.err);
    const w = kom(['focus', '只读写入应被拒'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('只读模式拒收写命令', w.code === 1, w.out + w.err);
    assertIncludes('只读拒收提示', w.out + w.err, 'KOM_READ_ONLY');

    // S7：声明式只读子命令表——纯读子模式放行，写子模式与写 metrics 的命令仍拒收
    const roEnv = { env: { KOM_READ_ONLY: '1' } };
    for (const [label, argv] of [
      ['reflect --list-dismissed', ['reflect', '--list-dismissed']],
      ['reflect --list-learned', ['reflect', '--list-learned']],
      ['pref --approvals', ['pref', '--approvals']],
      ['editors list', ['editors', 'list']],
      ['editors（默认 list）', ['editors']],
      ['install --dry-run', ['install', '--dry-run']],
    ]) {
      const r2 = kom(argv, s, roEnv);
      assert(`只读放行 ${label}`, r2.code === 0, r2.out + r2.err);
    }
    const bc = kom(['build', '--check'], s, roEnv);
    assert('只读放行 build --check（不按只读拒收）', !(bc.out + bc.err).includes('KOM_READ_ONLY'), bc.out + bc.err);
    for (const [label, argv] of [
      ['reflect --dismiss', ['reflect', '--dismiss', '某词']],
      ['reflect --list-dismissed 与 --dismiss 同用', ['reflect', '--list-dismissed', '--dismiss', '某词']],
      ['pref 写偏好', ['pref', '只读写入应被拒']],
      ['editors register', ['editors', 'register', s.tools]],
      ['install --repair', ['install', '--repair', '--yes']],
      ['build', ['build']],
      ['improve（写 metrics）', ['improve']],
    ]) {
      const r2 = kom(argv, s, roEnv);
      assert(`只读拒收 ${label}`, r2.code === 1 && (r2.out + r2.err).includes('KOM_READ_ONLY'), r2.out + r2.err);
    }
  }
}

// ---------- 组 38：跨层检索：search --all / INDEX 关联层 ----------
function G38() {
  group('跨层检索：search --all / INDEX 关联层');

  {
    // --all：登记册里另一个项目层的关键词也能命中；不带 --all 命中不到
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const other = path.join(s.proj, 'other-proj');
    fs.mkdirSync(other, { recursive: true });
    write(path.join(other, 'x.md'), 'x\n');
    const g2 = (args) => spawnSync('git', args, { cwd: other, encoding: 'utf8' });
    g2(['init', '-q', '-b', 'master']);
    g2(['config', 'user.email', 't@t.local']);
    g2(['config', 'user.name', 'tester']);
    g2(['add', '.']);
    g2(['commit', '-qm', 'init']);
    kom(['init'], s, { cwd: other });
    write(path.join(other, '.keep-memory', 'open-loops.md'), '# 未竟事项\n\n## 当前焦点\n\n- [ ] ALLKW 只在另一个项目的棒上\n');
    const r0 = kom(['search', 'ALLKW'], s);
    assert('默认范围不含登记册其他项目', !r0.out.includes('ALLKW 只在'), r0.out);
    const r1 = kom(['search', '--all', 'ALLKW'], s);
    assertIncludes('--all 命中登记册其他项目', r1.out, 'ALLKW 只在另一个项目的棒上');
    assertIncludes('--all 标签带项目名', r1.out, 'other-proj');
    assert('--all 退出码 0', r1.code === 0, r1.err);
    assertIncludes('--all 与 scope=open-loops 正交组合', kom(['search', 'ALLKW', '--all', '--scope=open-loops'], s).out, 'ALLKW 只在');
    assertIncludes('--all 不绕过 scope=decisions', kom(['search', 'ALLKW', '--all', '--scope', 'decisions'], s).out, '无命中');
    write(path.join(MEM(s), 'INDEX.md'), '# 索引\n\n- 关联层: other-proj/.keep-memory other-proj/.keep-memory .keep-memory\n');
    const dedup = kom(['search', 'ALLKW', '--all', '--scope', 'open-loops'], s);
    assertIncludes('关联层与登记册重复路径只展示一次', dedup.out, '共 1 处命中 / 1 个文件');
    assertIncludes('重复路径保留首次发现关联层标签', dedup.out, '关联层[other-proj]/open-loops.md');
    assert('同一路径不追加登记册标签', !/^\d+\. other-proj\//m.test(dedup.out), dedup.out);
  }

  {
    // 关联层：INDEX「关联层:」声明的书侧棒进 search 与 recall；坏路径静默跳过
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const book = path.join(s.proj, 'book');
    write(path.join(book, '.keep-memory', 'open-loops.md'), '# 未竟事项\n\n## 当前焦点\n\n- [ ] RELKW 书侧棒上的焦点\n');
    let idx = read(path.join(MEM(s), 'INDEX.md')) || '';
    idx += '\n- 关联层: book/.keep-memory\n';
    write(path.join(MEM(s), 'INDEX.md'), idx);
    const r1 = kom(['search', 'RELKW'], s);
    assertIncludes('关联层进检索范围', r1.out, 'RELKW 书侧棒上的焦点');
    assertIncludes('关联层标签可辨认', r1.out, '关联层[book]');
    const r2 = kom(['recall', '--verbose'], s);
    assertIncludes('recall 列出关联层接力棒', r2.out, 'RELATED');
    assertIncludes('RELATED 指向书侧', r2.out, 'book');
    idx += '\n- 关联层: ../no-such-layer\n';
    write(path.join(MEM(s), 'INDEX.md'), idx);
    const r3 = kom(['search', 'RELKW'], s);
    assert('坏关联层路径静默跳过不崩', r3.code === 0 && r3.out.includes('RELKW'), r3.out + r3.err);
    assertIncludes('关联层遵守内容scope', kom(['search', 'RELKW', '--scope', 'decisions'], s).out, '无命中');
  }

  {
    const s = sandbox();
    write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
    const fixtures = [
      ['decisions.md', 'decisions'], ['decisions-archive.md', 'decisions'],
      ['open-loops.md', 'open-loops'], ['open-loops-archive.md', 'open-loops'],
      ['log/2026-11-12.md', 'logs'], ['log/2026-10.md', 'logs'], ['log/archive/2026-09-01.md', 'logs'],
      ['batches/card.md', 'batches'], ['conventions.md', 'other'],
    ];
    for (const [f] of fixtures) write(path.join(MEM(s), f), '- SCOPEKEY\n');
    write(path.join(s.home, 'profile.md'), '- SCOPEKEY\n');
    for (const [scope, count] of [['all', 10], ['decisions', 2], ['open-loops', 2], ['logs', 3], ['batches', 1], ['archive', 4]]) {
      const r = kom(['search', 'SCOPEKEY', '--scope', scope], s);
      const results = [...r.out.matchAll(/^\d+\. (.+?) · 行/gm)].map(m => m[1]);
      assert(`scope=${scope} 有效且精确过滤`, r.code === 0 && results.length === count, r.out + r.err);
      for (const [f, category] of fixtures) {
        const archived = f.includes('archive') || f === 'log/2026-10.md';
        const expected = scope === 'all' || (scope === 'archive' ? archived : category === scope);
        assert(`scope=${scope} ${expected ? '包含' : '排除'} ${f}`, results.includes(`.keep-memory/${f}`) === expected, results.join('\n'));
      }
      assert(`scope=${scope} 全局偏好仅all可见`, results.includes('全局/profile.md') === (scope === 'all'), r.out);
    }
    const batchNames = ['decisions.md', 'open-loops.md', 'decisions-archive.md', 'open-loops-archive.md', 'archive.md'];
    for (const name of batchNames) write(path.join(MEM(s), 'batches', name), '- BATCHNAMEKEY\n');
    const batchMatches = kom(['search', 'BATCHNAMEKEY', '--scope=batches'], s);
    const batchResults = [...batchMatches.out.matchAll(/^\d+\. (.+?) · 行.*状态：(.+)$/gm)];
    const excluded = ['decisions', 'open-loops', 'archive'].map(scope => kom(['search', 'BATCHNAMEKEY', '--scope', scope], s));
    assert('批次目录优先于同名决策接力棒及归档文件且不标归档', batchMatches.code === 0 && batchResults.length === batchNames.length &&
      batchResults.every(m => m[1].includes('/batches/') && !m[2].includes('归档')) &&
      excluded.every(r => r.code === 0 && r.out.includes('无命中')), batchMatches.out + excluded.map(r => r.out).join('\n'));
    assert('缺省scope等同显式all', kom(['search', 'SCOPEKEY'], s).out === kom(['search', 'SCOPEKEY', '--scope=all'], s).out);
    for (const args of [
      ['search', 'SCOPEKEY', '--scope', 'invalid'], ['search', 'SCOPEKEY', '--scope'],
      ['search', 'SCOPEKEY', '--scope='], ['search', 'SCOPEKEY', '--scope', ''],
      ['search', 'SCOPEKEY', '--scope', '--all'], ['recall', '--scope', 'all'],
      ['search', 'SCOPEKEY', '--dir', s.proj], ['search', 'SCOPEKEY', '--unknown'],
    ]) {
      const r = kom(args, s);
      assert(`非法search参数拒收 ${JSON.stringify(args)}`, r.code === 1, r.out + r.err);
    }
  }
}

// ---------- 组 39：必达偏好内联：wire 把 profile 协作节带进指针块 ----------
function G39() {
  group('必达偏好内联：wire 把 profile 协作节带进指针块');

  {
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    const prof = [
      '# 用户画像（profile）', '',
      '## 沟通与协作', '',
      '- 2026-09-11 · 偏好A 中文沟通 · 出处：init',
      '- 2026-09-11 · 偏好B 授权度高 · 出处：t',
      '- 2026-09-11 · 偏好C `带反引号` 的条目 · 出处：t',
      '- 2026-09-11 · 偏好D · 出处：t',
      '- 2026-09-11 · 偏好E · 出处：t',
      '- 2026-09-11 · 偏好F 第六条不内联 · 出处：t',
      '',
      '## 工作方式', '',
      '- 2026-09-11 · 工作方式节不内联 · 出处：t',
      '',
    ].join('\n');
    write(path.join(s.home, 'profile.md'), prof);
    fs.rmSync(path.join(s.home, 'pref-baseline.json'), { force: true });
    kom(['wire'], s);
    const c = read(claudeMd(s)) || '';
    assertIncludes('内联节标题出现', c, '内联自全局 profile「沟通与协作」');
    assertIncludes('内联第 1 条', c, '偏好A 中文沟通');
    assertIncludes('内联第 5 条', c, '偏好E');
    assert('第 6 条不内联', !c.includes('偏好F'), c);
    assert('其他节不内联', !c.includes('工作方式节不内联'));
    assert('内联剥反引号（不干扰指针路径体检）', !c.includes('`带反引号`'), c);
    assert('内联保持条目格式', c.includes('- 2026-09-11 · 偏好A 中文沟通 · 出处：init'));
    const before = read(claudeMd(s));
    kom(['wire'], s);
    assert('带内联的 wire 幂等', read(claudeMd(s)) === before);
  }

  {
    // profile 无协作节/文件缺失 → 不内联、不崩
    const s = sandbox();
    editorFiles(s);
    kom(['init', '--global'], s);
    fs.rmSync(path.join(s.home, 'profile.md'));
    const r = kom(['wire'], s);
    assert('profile 缺失 wire 照常', r.code === 0, r.err);
    const c = read(claudeMd(s)) || '';
    assert('无协作节不内联', !c.includes('内联自全局 profile'), c);
  }
}

// ---------- 组 40：模板 ↔ 代码契约一致性 + 本轮修复回归 ----------
// 这一组是「契约测试」：拿真实模板与真实代码互相对账，防止二者再次漂移。
// 漂移过一次的后果是接力棒体积防线整片失效（模板用有序号、代码只认无序列表），
// 而 644 项黑盒自测全绿也照样漏掉它——黑盒测的是「脚本行为」，不是「模板与脚本是否对得上」。
function G40() {
  group('模板 ↔ 代码契约一致性 + 本轮修复回归');

  // ---------- 契约 1：模板的「下一步」写法必须被代码认得 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const tpl = read(path.join(KOM_DIR_FOR_TEST, 'templates', 'project', 'open-loops.md')) || '';
    // 模板本身：用脚本自己的列表格式识别法去数，模板里的条目必须被认出来
    const nextBody = tpl.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    const itemRe = /^(?:-|\d+\.)\s+/;
    const tplItems = nextBody.split(/\r?\n/).filter(l => itemRe.test(l)).length;
    assert('模板「下一步」至少有一条示例条目', tplItems >= 1, JSON.stringify(nextBody));
    // init 落地后的真实文件同样被 status 计数认出来
    const st = kom(['status', '--metrics'], s);
    assertIncludes('init 后 status 能报「下一步」条数', st.out, '「下一步」');
    // 模板里所有分区标题都要被代码找得到（setFocus/tidy 按标题定位分区）
    for (const h of ['## 当前焦点', '## 下一步', '## 悬而未决', '## 备注 / 现场状态']) {
      assert(`模板含分区标题 ${h}`, tpl.includes(h), tpl.slice(0, 200));
    }
    assert('模板含「### 调试现场」子分区', tpl.includes('### 调试现场'), tpl.slice(0, 200));
  }

  // ---------- 契约 2：有序写法与无序写法等价（计数 / 硬预算 / 瘦身）----------
  {
    const mk = (numbered) => {
      const s = sandbox({ git: true });
      kom(['init', '--global'], s);
      kom(['init'], s);
      const items = [];
      for (let i = 1; i <= 40; i++) {
        items.push(`${numbered ? `${i}.` : '-'} 条目${i}：${'内容'.repeat(300)}`);
      }
      const baton = [
        '# 未竟事项', '',
        '> 最后更新：2026-01-01', '',
        '## 当前焦点', '', '- [ ] 当前事项', '',
        '## 下一步', '', ...items, '',
        '## 悬而未决', '', '- [ ] 悬而未决的事不碰', '',
        '## 备注 / 现场状态', '', '- 现场备注也不碰', '',
      ].join('\n');
      write(path.join(MEM(s), 'open-loops.md'), baton);
      return s;
    };
    for (const numbered of [false, true]) {
      const label = numbered ? '有序写法' : '无序写法';
      const s = mk(numbered);
      const st = kom(['status', '--metrics'], s);
      assertIncludes(`${label}：status 数出 40 条下一步`, st.out, '「下一步」40 条');
      const r = kom(['tidy'], s);
      assertIncludes(`${label}：超 14KB 触发硬预算`, r.out, '硬预算');
      const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
      const nextBody = loops.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
      const kept = nextBody.split(/\r?\n/).filter(l => /^(?:-|\d+\.)\s/.test(l)).length;
      // 字节预算：40 条 × ~1.8KB 的整棒远超 14KB，溢出量吃光「下一步」预算 → 只留最新 1 条
      assert(`${label}：硬预算后按字节只留 1 条`, kept === 1, `kept=${kept}`);
      assert(`${label}：留下分区不超过 8KB`, Buffer.byteLength(nextBody, 'utf8') <= 8 * 1024,
        `bytes=${Buffer.byteLength(nextBody, 'utf8')}`);
      assert(`${label}：焦点分区不碰`, loops.includes('当前事项'), loops.slice(0, 200));
      assert(`${label}：悬而未决不碰`, loops.includes('悬而未决的事不碰'));
      assert(`${label}：备注不碰`, loops.includes('现场备注也不碰'));
      const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
      assert(`${label}：转出条目全文在归档`, arc.includes('条目2：') && arc.includes('条目40：'), arc.slice(0, 200));
    }
  }

  // ---------- 回归 S1：有序写法下的完成态勾行也能被瘦身转存 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'), [
      '# 未竟事项', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '', '1. [x] 有序写法的已完成勾行', '',
      '## 悬而未决', '', '',
    ].join('\n'));
    const r = kom(['tidy'], s);
    assertIncludes('有序写法的完成态勾行也被转存', r.out, '完成态');
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    assert('有序完成态勾行已离开棒', !loops.includes('有序写法的已完成勾行'), loops);
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    assert('有序完成态勾行全文在归档', arc.includes('有序写法的已完成勾行'), arc);
  }

  // ---------- 回归 S3：init --dir 只接受受支持的记忆层位置 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const bad = kom(['init', '--dir', 'custom/mem'], s);
    assert('init --dir 非法路径拒收退出码 1', bad.code === 1, bad.out + bad.err);
    assertIncludes('init --dir 非法路径说明支持哪些', bad.err, '.keep-memory');
    assert('init --dir 非法路径不落盘', read(path.join(s.proj, 'custom', 'mem', 'INDEX.md')) === null);
    const okDir = kom(['init', '--dir', 'docs/memory'], s);
    assert('init --dir docs/memory 仍可用', okDir.code === 0, okDir.err);
    assert('docs/memory 落地', read(path.join(s.proj, 'docs', 'memory', 'INDEX.md')) !== null);
    // 关键回归：建出来的记忆层必须能被后续命令发现（此前任意路径都能建，导致项目层彻底失联）
    const rec = kom(['recall'], s);
    assert('docs/memory 记忆层可被 recall 发现', !rec.out.includes('未找到项目记忆'), rec.out);
    assertIncludes('recall 指向 docs/memory 记忆层', (rec.out || '').replace(/\\/g, '/'), 'docs/memory');
    const fo = kom(['focus', 'docs/memory 下的焦点'], s);
    assert('docs/memory 记忆层可被 focus 写入', fo.code === 0, fo.err);
  }

  // ---------- 回归 M2：drift 不漏检「落地早于最后一次勾选态变化」的卡 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = (args, date) => {
      const env = date ? { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : process.env;
      spawnSync('git', args, { cwd: s.proj, encoding: 'utf8', env });
    };
    const doc = path.join(s.proj, 'd.md');
    write(doc, '# 排期\n\n- [ ] WA 早期落地卡\n- [ ] WB 另一张卡\n');
    g(['add', '.']);
    g(['commit', '-qm', 'docs: 建排期'], '2026-10-01T10:00:00');
    write(path.join(s.proj, 'wa.txt'), 'x');
    g(['add', '-A']);
    g(['commit', '-qm', 'feat: 落地 WA'], '2026-10-02T10:00:00');
    write(path.join(s.proj, 'wb.txt'), 'x');
    g(['add', '-A']);
    g(['commit', '-qm', 'feat: 落地 WB'], '2026-10-03T10:00:00');
    // 有人勾了 WB —— 勾选态最后变化推到 10-04，WA 的落地（10-02）早于它
    write(doc, '# 排期\n\n- [ ] WA 早期落地卡\n- [x] WB 另一张卡\n');
    g(['add', '-A']);
    g(['commit', '-qm', 'docs: 勾选 WB'], '2026-10-04T10:00:00');
    const r = kom(['drift', 'd.md'], s);
    assert('drift 捞出落地早于勾选态变化的卡', r.code === 2 && r.out.includes('WA'), `code=${r.code}\n${r.out}`);
    assert('drift 已勾选的卡不报', !r.out.includes('疑似已落地未回写：WB'), r.out);
  }

  // ---------- 回归 M3：batch 流转后 tidy 不被自己挡住 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'AUDIT'], s);
    kom(['batch', 'add', 'C1', '第一张卡'], s);
    kom(['batch', 'start', 'C1'], s);
    // 本会话刚 batch start：写者登记能解释这次刷新，tidy 不该被自己拦下
    const t = kom(['tidy'], s);
    assert('batch start 后 tidy 不被自己阻断', t.code === 0, t.out + t.err);
    assert('batch start 后 tidy 不报对撞拒写', !(t.out + t.err).includes('疑有另一 kom 进程'), t.out + t.err);
    const rec = kom(['recall'], s);
    assert('batch start 后 recall 不误报他人在场', !rec.out.includes('疑似有并行会话'), rec.out);
    // 另一 kom 进程确实在跑（PID 活着）→ 仍须阻断
    write(path.join(MEM(s), '.kom-writer.json'),
      JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'focus' }));
    const t2 = kom(['tidy'], s);
    assert('另一 kom 进程在跑时 tidy 仍阻断', t2.code === 1, `code=${t2.code}\n${t2.out}`);
    assertIncludes('阻断文案说明对撞', t2.err, '对撞');
  }

  // ---------- 回归 M1：forget --dir 兼容直接指向记忆层目录 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['forget', '--dir', path.join(MEM(s))], s);
    assert('forget --dir 指向记忆层目录也能退册', r.code === 0, r.err);
    const reg = read(path.join(s.home, 'projects.md')) || '';
    assert('forget --dir 指向记忆层目录已移除登记行', !reg.includes('| proj |'), reg);
  }

  // ---------- 回归 M4：status 未竟计数认有序勾选写法 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'), [
      '# 未竟事项', '',
      '## 当前焦点', '', '- [ ] 焦点事项', '',
      '## 下一步', '', '1. <占位不计数>', '',
      '## 悬而未决', '', '2. [ ] 有序写法的未竟项', '',
    ].join('\n'));
    const r = kom(['status', '--metrics'], s);
    assertIncludes('status 认有序写法的勾选条目', r.out, '未竟事项 2 条');
  }

  // ---------- 契约 3：templates/ 与 references/ 里的分区/标题必须与代码一致 ----------
  {
    const tplLog = read(path.join(KOM_DIR_FOR_TEST, 'templates', 'project', 'log', '_template.md')) || '';
    const markdownUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'markdown.mjs')).href;
    const headsRun = spawnSync(process.execPath, ['--input-type=module', '-e',
      `const { LOG_SECTION_RULES, LOG_HEADING_ORDER } = await import(${JSON.stringify(markdownUrl)});`
      + `console.log(JSON.stringify(LOG_HEADING_ORDER.map(k => LOG_SECTION_RULES[k].heading)));`],
    { encoding: 'utf8' });
    assert('分区标题契约模块可加载', headsRun.status === 0, headsRun.stderr);
    const heads = headsRun.status === 0 ? JSON.parse(headsRun.stdout) : [];
    assert('日志分区标题含四个分区', heads.length === 4, JSON.stringify(heads));
    for (const h of heads) {
      assert(`日志模板含分区 ${h}`, tplLog.includes(h), tplLog);
    }
    // 项目模板的五个文件必须齐备（PROJECT_FILES 声明的）
    for (const f of ['INDEX.md', 'glossary.md', 'decisions.md', 'conventions.md', 'open-loops.md']) {
      assert(`templates/project 存在 ${f}`, read(path.join(KOM_DIR_FOR_TEST, 'templates', 'project', f)) !== null);
    }
    // 全局模板的四个文件必须齐备（GLOBAL_FILES 声明的）
    for (const f of ['profile.md', 'coding-style.md', 'toolchain.md', 'projects.md']) {
      assert(`templates/global 存在 ${f}`, read(path.join(KOM_DIR_FOR_TEST, 'templates', 'global', f)) !== null);
    }
    // projects.md 表头列数必须与 registerProject 写入的行一致（7 列：末列技术栈）
    const tplReg = read(path.join(KOM_DIR_FOR_TEST, 'templates', 'global', 'projects.md')) || '';
    const hdr = tplReg.split(/\r?\n/).find(l => /^\|\s*项目\s*\|/.test(l));
    assert('projects.md 表头存在', !!hdr, tplReg);
    if (hdr) {
      assert('projects.md 表头是 7 列', hdr.split('|').filter(x => x.trim()).length === 7, hdr);
      assertIncludes('projects.md 表头末列是技术栈', hdr, '技术栈');
    }
  }
}

// ---------- 组 41：成本治理：字节预算补漏 / 大棒摘要注入 / 日志字节双阈值 ----------
// 旧防线的两个洞：① 硬预算按条数（12 条长条目整棒 21KB 也放过）；② 日志只看天数（单日 73KB
// 照样整文件注入）。这一组钉住按字节的机械下限，同时确认小棒与近日报的既有行为不变。
function G41() {
  group('成本治理：字节预算补漏 / 大棒摘要注入 / 日志字节双阈值');

  {
    // ① 12 条长条目：整棒 21KB（<旧 32KB 阈值，按条数也「合规」）→ 字节预算仍须裁
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const items = [];
    for (let i = 1; i <= 12; i++) items.push(`- 长条目${i}：${'内容'.repeat(300)}`);
    const baton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '', ...items, '',
      '## 悬而未决', '', '- [ ] 悬而未决的事不碰', '',
      '## 备注 / 现场状态', '', '- 现场备注也不碰', '',
    ].join('\n');
    const bytes = Buffer.byteLength(baton, 'utf8');
    assert('12 条长条目整棒超 14KB 硬预算', bytes > 14 * 1024, String(bytes));
    assert('12 条长条目整棒仍低于旧 32KB 阈值（旧防线漏洞）', bytes < 32 * 1024, String(bytes));
    write(path.join(MEM(s), 'open-loops.md'), baton);
    assertIncludes('status 数出 12 条（旧防线会整批放过）', kom(['status', '--metrics'], s).out, '「下一步」12 条');
    const r = kom(['tidy'], s);
    assertIncludes('12 条长条目也触发字节硬预算', r.out, '棒硬预算');
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    const nextBody = loops.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('长条目只留最新 1 条', (nextBody.match(/^- 长条目/gm) || []).length === 1,
      String((nextBody.match(/^- 长条目/gm) || []).length));
    assert('留下分区不超过 8KB', Buffer.byteLength(nextBody, 'utf8') <= 8 * 1024,
      String(Buffer.byteLength(nextBody, 'utf8')));
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    assert('长条目2 与长条目12 全文在归档', arc.includes('长条目2：') && arc.includes('长条目12：'), arc.slice(0, 200));
  }

  {
    // ② 大棒摘要注入：>6KB 但未到硬预算 → recall 只注入 焦点 / 下一步前 12 条 / 现场
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const next = [];
    for (let i = 1; i <= 12; i++) next.push(`- 事项${i}：${'启动'.repeat(60)}尾部标记${i}`);
    const pending = [];
    for (let i = 1; i <= 20; i++) pending.push(`- [ ] 悬着${i}：${'未竟'.repeat(70)}`);
    const baton = [
      '# 未竟事项', '',
      '> 最后更新：2026-01-01', '',
      '## 当前焦点', '', '- [ ] 当前事项', '',
      '## 下一步', '', ...next, '',
      '## 悬而未决', '', ...pending, '',
      '## 备注 / 现场状态', '', '- 现场：分支 master', '',
    ].join('\n');
    const bytes = Buffer.byteLength(baton, 'utf8');
    assert('摘要夹具超 6KB 摘要阈值', bytes > 6 * 1024, String(bytes));
    assert('摘要夹具整棒在 14KB 内（不先被硬预算裁）', bytes <= 14 * 1024, String(bytes));
    write(path.join(MEM(s), 'open-loops.md'), baton);
    const r = kom(['recall'], s);
    assertIncludes('大棒 recall 摘要注入', r.out, '摘要注入');
    assertIncludes('摘要给焦点', r.out, '当前事项');
    assertIncludes('摘要给下一步前 12 条', r.out, '下一步（前 12/12 条）');
    assertIncludes('摘要给悬而未决计数', r.out, '悬而未决 20 条');
    assertIncludes('摘要给全文按需指引', r.out, '全文按需读');
    assert('长条目被截断（尾部标记不进注入）', !r.out.includes('尾部标记1'), r.out.slice(0, 300));
    const projLine = r.out.split(/\r?\n/).find(l => l.startsWith('PROJECT') && l.includes('open-loops.md')) || '';
    assert('摘要行取代整文件路径行', projLine.includes('摘要注入'), projLine);
    // 小棒保持原样：默认模板棒直接给整文件路径（不走摘要）
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const small = kom(['recall'], s2).out;
    const smallLine = small.split(/\r?\n/).find(l => l.startsWith('PROJECT') && l.includes('open-loops.md')) || '';
    assert('小棒 recall 仍给整文件路径（无摘要）', smallLine !== '' && !smallLine.includes('摘要注入'), smallLine);
  }

  {
    // ③ 单日日志 >16KB：只搬「完成」分区最早条目 → log/archive/；结论/未竟不动、search 可命中、幂等
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const logFile = path.join(MEM(s), 'log', `${TODAY}.md`);
    let body = `# ${TODAY} 工作日志\n\n## 完成\n\n`;
    for (let i = 1; i <= 40; i++) body += `- 09:00 OLDLOG${pad2(i)} ${'流水'.repeat(150)}\n`;
    body += '\n## 结论 / 踩坑\n\n- 关键结论 KEEPCONCL\n\n## 未竟事项\n\n- 未竟 STILLOPEN\n';
    write(logFile, body);
    assert('单日日志夹具超 16KB', Buffer.byteLength(body, 'utf8') > 16 * 1024, String(Buffer.byteLength(body, 'utf8')));
    const lastverPath = path.join(MEM(s), '.kom-lastver.json');
    const lastverBefore = read(lastverPath);
    const r = kom(['tidy'], s);
    assertIncludes('单日日志超限回显', r.out, '日志单日超限');
    const after = read(logFile) || '';
    assert('主日志回落到 16KB 内', Buffer.byteLength(after, 'utf8') <= 16 * 1024, String(Buffer.byteLength(after, 'utf8')));
    assert('最新完成条目保留', after.includes('OLDLOG40'));
    assert('最早完成条目搬出主日志', !after.includes('OLDLOG01'));
    assert('结论分区不动', after.includes('KEEPCONCL'));
    assert('未竟分区不动', after.includes('STILLOPEN'));
    const doneBody = after.split(/^##\s*完成.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    const keptItems = doneBody.split(/\r?\n/).filter(l => /^-\s/.test(l)).length;
    assert('完成分区至少留 3 条（防连续 tidy 搬空）', keptItems >= 3, `kept=${keptItems}`);
    const arcPath = path.join(MEM(s), 'log', 'archive', `${TODAY}.md`);
    const arc = read(arcPath) || '';
    assertIncludes('搬出的早期条目在 log/archive', arc, 'OLDLOG01');
    assertIncludes('归档带横幅', arc, '完成分区早期条目');
    assertIncludes('search 命中 log/archive', kom(['search', 'OLDLOG01'], s).out, 'log/archive');
    // D-04：在归档已写、主日志未写时真实 kill，重跑不得再追加一份归档
    const crashSandbox = sandbox({ git: true });
    kom(['init', '--global'], crashSandbox);
    kom(['init'], crashSandbox);
    const crashLog = path.join(MEM(crashSandbox), 'log', `${TODAY}.md`);
    const crashArc = path.join(MEM(crashSandbox), 'log', 'archive', `${TODAY}.md`);
    write(crashLog, body);
    const killed = kom(['tidy'], crashSandbox, { env: { KOM_SELFTEST: '1', KOM_SELFTEST_FAULT: 'tidy-source' } });
    assert('崩溃窗口 kill 发生在主日志写入前', killed.code !== 0 && read(crashLog) === body && read(crashArc)?.includes('OLDLOG01'), killed.out + killed.err);
    const rCrash = kom(['tidy'], crashSandbox);
    assertIncludes('崩溃窗口重跑仍清理主日志', rCrash.out, '日志单日超限');
    const arc2 = read(crashArc) || '';
    assert('崩溃窗口重跑不重复归档', (arc2.match(/OLDLOG01\b/g) || []).length === 1, arc2.slice(0, 200));
    const before = read(crashLog);
    const r2 = kom(['tidy'], crashSandbox);
    assert('二次 tidy 不再裁同一天', !r2.out.includes('日志单日超限'), r2.out + r2.err);
    assert('二次 tidy 主日志不变（幂等）', read(crashLog) === before);
  }

  {
    // ④ 日报总量 >512KB：只并最旧的 30 天以上日报；最近 30 天与近日报不动
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const dir = path.join(MEM(s), 'log');
    const bulkDays = [];
    for (let i = 0; i <= 44; i++) bulkDays.push(DAYS_AGO(89 - i)); // 89 天前 ~ 45 天前，均 >30 天
    for (const d of bulkDays) {
      const lines = [`# ${d} 工作日志`, '', '## 完成', ''];
      for (let i = 1; i <= 15; i++) lines.push(`- 08:00 BULK${d.replace(/-/g, '')} ${'日志'.repeat(140)}`);
      write(path.join(dir, `${d}.md`), `${lines.join('\n')}\n`);
    }
    const recent = DAYS_AGO(5);
    write(path.join(dir, `${recent}.md`), `# ${recent} 工作日志\n\n## 完成\n\n- RECENTKEY 近日流水\n`);
    const totalBytes = fs.readdirSync(dir)
      .filter(f => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
      .reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
    assert('日报总量夹具超 512KB', totalBytes > 512 * 1024, String(totalBytes));
    const r = kom(['tidy'], s);
    assertIncludes('日报总量超限触发月度合并', r.out, '日志月度合并');
    const oldest = bulkDays[0];
    const oldestMonth = `${oldest.slice(0, 7)}.md`;
    assert('最旧日报已合并删除', !fs.existsSync(path.join(dir, `${oldest}.md`)));
    assertIncludes('合并文件保留最早条目原文', read(path.join(dir, oldestMonth)) || '', `BULK${oldest.replace(/-/g, '')}`);
    assert('45 天前的日报仍在（只并最旧）', fs.existsSync(path.join(dir, `${bulkDays[44]}.md`)));
    assert('30 天内的日报不动', fs.existsSync(path.join(dir, `${recent}.md`)));
  }
}

export const groups = [
  { n: 34, fn: G34 },
  { n: 35, fn: G35 },
  { n: 36, fn: G36 },
  { n: 37, fn: G37 },
  { n: 38, fn: G38 },
  { n: 39, fn: G39 },
  { n: 40, fn: G40 },
  { n: 41, fn: G41 },
];
