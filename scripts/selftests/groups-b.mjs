// 偏好 / 参数 / 历史回归（组 14–27）
// 由 scripts/selftest.mjs 拆分而来；公共夹具见 ../selftest-harness.mjs。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { KOM_END, KOM_START, readForRewrite } from '../lib/base.mjs';
import { dirManifest } from '../lib/doctor.mjs';
import { LOCK_STALE_MS, lockFileFor, tryAcquireLock } from '../lib/lock.mjs';
import { removeBlock, upsertBlock } from '../lib/wire.mjs';
import {
  KOM, KOM_DIR_FOR_TEST, ROOT, stats, TODAY, DAYS_AGO, assert, assertIncludes, group,
  sandbox, kom, approvedPref, MEM, read, write, scriptSource, claudeMd, declarationSandbox,
  editorFiles, TIDY_BATON, tidySandbox, pad2, fmt, elapsedSecs,
} from '../selftest-harness.mjs';

// ---------- 组 14：search 跨层检索 ----------
function G14() {
  group('search 跨层检索');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.home, 'profile.md'), '# 用户画像\n\n- 2026-09-28 · 偏好燃料账 FuelBudget 单源口径\n');
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n### 2026-09-28 · 燃料账口径\n\n- 燃料行数按卷分配，FuelBudget 单源\n');
    write(path.join(MEM(s), 'log', '2026-09-28.md'), '# 2026-09-28 工作日志\n\n## 完成\n- 10:00 燃料账批落地\n');
    write(path.join(MEM(s), 'open-loops-archive.md'), '# 归档\n\n- 燃料账过期快照\n');
    write(path.join(MEM(s), 'batches', '2026-09-28-燃料账.md'), '# 批次：燃料账\n\n- [x] c1 燃料行数盘点\n');
    write(path.join(MEM(s), 'local', 'harvest', 'x.md'), '燃料 候选区素材\n');
    write(path.join(s.proj, 'code.js'), 'const 燃料 = 1;\n');

    const r = kom(['search', '燃料'], s);
    assert('search 退出码 0', r.code === 0, r.err);
    assertIncludes('search 命中全局层', r.out, '全局/profile.md');
    assertIncludes('search 命中项目层决策', r.out, '.keep-memory/decisions.md');
    assertIncludes('search 命中日志', r.out, '.keep-memory/log/2026-09-28.md');
    assertIncludes('search 命中归档', r.out, 'open-loops-archive.md');
    assertIncludes('search 命中批次卡', r.out, 'batches');
    assert('search 不搜 local/ 个人层', !r.out.includes('harvest'), r.out);
    assert('search 不搜仓库代码', !r.out.includes('code.js'), r.out);
    assertIncludes('search 展开命中行原文', r.out, 'FuelBudget 单源');
    assertIncludes('search 大小写不敏感', r.out, '.keep-memory/decisions.md');

    const r2 = kom(['search', '燃料', 'FUELBUDGET'], s);
    assertIncludes('search 标题链与条目联合匹配保留所属标题', r2.out, '燃料账口径');
    assertIncludes('search 多词条目 AND（含大小写）命中正文', r2.out, '燃料行数按卷分配');
    assertIncludes('search 同时命中两个文件而非重复标题', r2.out, '共 2 处命中 / 2 个文件');

    const r3 = kom(['search', '查无此词xyz'], s);
    assert('search 无命中退出码 0', r3.code === 0, r3.out + r3.err);
    assertIncludes('search 无命中明说', r3.out, '无命中');

    assert('search 缺关键词拒收退出码 1', kom(['search'], s).code === 1);
    assert('search 不收其他命令开关', kom(['search', '燃料', '--days', '3'], s).code === 1);

    // 无项目层：只搜全局层也能用
    const r4 = kom(['search', 'FuelBudget'], s, { cwd: s.home });
    assert('search 无项目层时只搜全局层仍可用', r4.code === 0 && r4.out.includes('全局/profile.md'), r4.out + r4.err);
    assertIncludes('search 无项目层有明示', r4.out, '未找到项目层');
  }

  {
    const s = sandbox();
    write(path.join(MEM(s), 'INDEX.md'), '# 索引\n');
    const file = path.join(MEM(s), 'conventions.md');
    const ranks = out => [...out.matchAll(/^\d+\. (.+)$/gm)].map(m => m[1]);
    const top3 = (name, words, expected) => {
      const r = kom(['search', ...words], s);
      const actual = [...r.out.matchAll(/^    \d+: .*\b(TOP\d)\b/gm)].map(m => m[1]);
      assert(`${name}：固定 Top3`, r.code === 0 && JSON.stringify(actual.slice(0, 3)) === JSON.stringify(expected), r.out + r.err);
    };
    write(file, '# 规范\n\n## alpha beta\n- TOP1 正文\n\n## alpha\n- TOP2 beta\n\n## 普通\n- TOP3 alpha beta\n- TOP4 alpha 分隔 beta\n');
    top3('标题词数优先且连续短语次之', ['alpha', 'beta'], ['TOP1', 'TOP2', 'TOP3']);
    write(file, '# 规范\n\n- TOP1 listleft\n  listright\n- TOP2 listleft\n  - listright\n1. TOP3 listleft\n   listright\n');
    top3('列表缩进续行和嵌套子项', ['listleft', 'listright'], ['TOP1', 'TOP2', 'TOP3']);
    write(file, '# 规范\n\nTOP1 parleft\nparright\n\nTOP2 parleft\nparright\n\nTOP3 parleft\nparright\n');
    top3('普通段落跨行', ['parleft', 'parright'], ['TOP1', 'TOP2', 'TOP3']);
    write(file, '# 规范\n\n## 父标题 headkey\n\n### 子标题\n- bodykey 原文\n\n## 仅标题 onlytitle\n');
    const source = kom(['search', 'headkey', 'bodykey'], s);
    assertIncludes('来源包含真实绝对路径', source.out, file);
    assertIncludes('来源包含完整标题链', source.out, '规范 > 父标题 headkey > 子标题');
    assertIncludes('来源保留原文行号范围', source.out, '行 6-6');
    assertIncludes('片段保留原文行号', source.out, '6: - bodykey 原文');
    assert('单独标题仍可命中且不重复', ranks(kom(['search', 'onlytitle'], s).out).length === 1);
    assert('相同查询标准输出逐字稳定', source.out === kom(['search', 'headkey', 'bodykey'], s).out);
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n' + [1, 2, 3].map(i => `### TOP${i} ADR\n\n- 背景：adrleft\n\n- 决定：adrright\n\n- 原因：adrcause\n`).join('\n'));
    top3('ADR背景决定原因跨字段', ['adrleft', 'adrright', 'adrcause'], ['TOP1', 'TOP2', 'TOP3']);
    for (const [name, md, words, decision] of [
      ['兄弟列表隔离', '- splitleft\n- splitright\n', ['splitleft', 'splitright']],
      ['相邻段落隔离', 'splitleft\n\nsplitright\n', ['splitleft', 'splitright']],
      ['表格逐行隔离', '| splitleft | x |\n|---|---|\n| x | splitright |\n', ['splitleft', 'splitright']],
      ['HTML注释不命中', '<!-- commentsecret\n## 假标题\n-->\n- visible\n', ['commentsecret']],
      ['行内注释不伪造短语', '- before<!-- secret -->after\n', ['beforeafter']],
      ['相邻ADR隔离', '### 第一决策\n- splitleft\n\n### 第二决策\n- splitright\n', ['splitleft', 'splitright'], true],
    ]) {
      write(file, decision ? '' : md);
      write(path.join(MEM(s), 'decisions.md'), decision ? md : '');
      const r = kom(['search', ...words], s);
      assert(`${name}：固定负例`, r.code === 0 && r.out.includes('无命中'), r.out + r.err);
    }
    write(file, '- alpha\n```\nbeta\n```');
    const independentFence = kom(['search', 'alpha', 'beta'], s);
    write(file, '- alpha\n  ```\n  beta\n  ```');
    const listFence = kom(['search', 'alpha', 'beta'], s);
    assert('独立围栏不续列表且缩进所属围栏可续', independentFence.code === 0 && independentFence.out.includes('无命中') &&
      listFence.code === 0 && listFence.out.includes('共 1 处命中'), independentFence.out + listFence.out);
    write(file, 'a | b\n--- | ---\nalpha | x\nx | beta');
    const bareTable = kom(['search', 'alpha', 'beta'], s);
    const tableRow = kom(['search', 'alpha'], s);
    write(file, 'alpha | x\nx | beta');
    const pipeParagraph = kom(['search', 'alpha', 'beta'], s);
    assert('无首尾竖线表格逐行隔离且普通竖线段落不误分', bareTable.code === 0 && bareTable.out.includes('无命中') &&
      tableRow.out.includes('行 3-3') && pipeParagraph.out.includes('共 1 处命中'), bareTable.out + tableRow.out + pipeParagraph.out);
    write(file, '# 真标题 fenceparent\n\n```md\n## 假标题 fencefake\n<!-- codecomment -->\n```\n\n- afterfence\n');
    const fenced = kom(['search', 'fenceparent', 'afterfence'], s);
    assertIncludes('围栏伪标题不改变后续所属标题', fenced.out, '标题：真标题 fenceparent');
    assert('围栏伪标题不进入标题链', !fenced.out.includes('fencefake'), fenced.out);
    assertIncludes('围栏内注释是可搜索代码原文', kom(['search', 'codecomment'], s).out, '5: <!-- codecomment -->');
    write(file, '- FuelBudget\n- KOM_HOME\n- C1\n- 5f4dcc3b5aa765d61d8327deb882cf99\n- scripts/lib/search.mjs\n');
    for (const token of ['fuelbudget', 'KOM_HOME', 'C1', '5f4dcc3b5aa765d61d8327deb882cf99', 'scripts/lib/search.mjs']) {
      const r = kom(['search', token], s);
      assert(`精确标识符字面召回 ${token}`, r.code === 0 && ranks(r.out).length === 1, r.out);
    }
    assertIncludes('不进行分词或同义词推断', kom(['search', 'Fuel Budget'], s).out, '无命中');
  }

  // ---------- forget 登记册退册 ----------
}

// ---------- 组 15：forget 登记册退册 ----------
function G15() {
  group('forget 登记册退册');

  {
    const s = sandbox();
    assert('forget 无登记册拒收退出码 1', kom(['forget'], s).code === 1);
    kom(['init', '--global'], s);
    kom(['init'], s);
    assertIncludes('forget 前置：init 已登记', read(path.join(s.home, 'projects.md')), '| proj |');
    const r = kom(['forget'], s);
    assert('forget 退出码 0', r.code === 0, r.err);
    const reg = read(path.join(s.home, 'projects.md'));
    assert('forget 移除标记块内登记行', !reg.includes('| proj |'), reg);
    assert('forget 保留标记块与文件其余内容', reg.includes('keep-one-memory:projects:start') && reg.includes('# 项目登记册'), reg);
    assert('forget 不删项目记忆', read(path.join(MEM(s), 'INDEX.md')) !== null);
    assert('forget 不删 AGENTS.md 指针', (read(path.join(s.proj, 'AGENTS.md')) || '').includes('keep-one-memory:start'));
    assertIncludes('forget 提示 unwire 配合彻底退出', r.out, 'unwire');
    const r2 = kom(['forget'], s);
    assert('forget 重复跑幂等且明说没有', r2.code === 0 && (r2.out + r2.err).includes('没有'), r2.out + r2.err);
  }

  {
    // --dir 按名退册（不必 cd 进目录，目录可以已不存在）；块外人工行永不碰
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.home, 'projects.md'),
      '# 登记册\n\n| 项目 | 路径 |\n|---|---|\n'
      + '<!-- keep-one-memory:projects:start -->\n| proj | X |\n| proj | Y |\n<!-- keep-one-memory:projects:end -->\n'
      + '| proj | 手写行保留 |\n');
    const r = kom(['forget', '--dir', path.join(s.dir, 'elsewhere', 'proj')], s);
    assert('forget --dir 按名退册退出码 0', r.code === 0, r.err);
    const reg = read(path.join(s.home, 'projects.md'));
    assert('forget --dir 移除块内同名多行', !reg.includes('| proj | X |') && !reg.includes('| proj | Y |'), reg);
    assert('forget 块外手工行保留', reg.includes('| proj | 手写行保留 |'), reg);
    assertIncludes('forget --dir 报告移除行数', r.out, '2 行');
  }

  {
    // 旧格式残留：同名行全在标记块外 → 默认不碰并明示 --force；--force 才连块外行退册
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.home, 'projects.md'),
      '# 登记册\n\n| 项目 | 路径 |\n|---|---|\n'
      + '<!-- keep-one-memory:projects:start -->\n<!-- keep-one-memory:projects:end -->\n'
      + '| proj | 旧格式残留 |\n| other | 手工行 |\n');
    const r = kom(['forget'], s);
    assert('forget 块外同名行默认不碰且退出码 0', r.code === 0, r.err);
    let reg = read(path.join(s.home, 'projects.md'));
    assert('forget 块外同名行默认保留', reg.includes('| proj | 旧格式残留 |'), reg);
    assertIncludes('forget 块外命中给 --force 指引', r.out + r.err, '--force');
    const r2 = kom(['forget', '--force'], s);
    assert('forget --force 退块外行退出码 0', r2.code === 0, r2.err);
    reg = read(path.join(s.home, 'projects.md'));
    assert('forget --force 移除块外同名行', !reg.includes('| proj | 旧格式残留 |'), reg);
    assert('forget --force 不碰他名手工行', reg.includes('| other | 手工行 |'), reg);
  }

  {
    // B-03：非项目目录执行 forget 不得按当前目录名退掉真实项目
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s); // 项目名 proj
    const regPath = path.join(s.home, 'projects.md');
    const before = read(regPath);
    const elsewhere = path.join(s.dir, 'other', 'proj');
    fs.mkdirSync(elsewhere, { recursive: true });
    const r = kom(['forget'], s, { cwd: elsewhere });
    assert('非项目目录 forget 退出码 1', r.code === 1, r.out + r.err);
    assert('非项目目录 forget 不改登记册', read(regPath) === before);
  }

  // ---------- pref 全局沉淀 ----------
}

// ---------- 组 16：pref 全局沉淀：节归档 / 同文查重 / 停滞提醒 / 提升队列 ----------
function G16() {
  group('pref 全局沉淀：节归档 / 同文查重 / 停滞提醒 / 提升队列');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const prof = path.join(s.home, 'profile.md');

    assert('pref 缺结论拒收退出码 1', approvedPref(['pref'], s).code === 1);
    // 缺 --sec 不再拒收（文档与用法都把它写成可选）：落「其他偏好」中性节，并回显现有节供归类
    const r0 = approvedPref(['pref', '测试条目'], s);
    assert('pref 缺 --sec 落「其他偏好」节退出码 0', r0.code === 0, r0.err);
    assertIncludes('pref 缺 --sec 回显落点', r0.out, '其他偏好');
    assertIncludes('pref 缺 --sec 提示现有节', r0.out, '沟通与协作');
    assert('pref 缺 --sec 条目落在其他偏好节',
      (read(prof) || '').includes('## 其他偏好') && (read(prof) || '').includes(`- ${TODAY} · 测试条目`), read(prof));
    const r1 = approvedPref(['pref', '指令极简、授权度高', '--sec', '沟通与协作', '--src', '自测'], s);
    assert('pref 精确匹配现有节退出码 0', r1.code === 0, r1.err);
    assertIncludes('pref 回显落点与节名', r1.out, '→ 沟通与协作');
    const md = read(prof);
    const entryLine = `- ${TODAY} · 指令极简、授权度高 · 出处：自测`;
    assert('pref 条目落在匹配节内且日期出处格式齐全',
      md.indexOf('## 沟通与协作') !== -1 && md.indexOf(entryLine) > md.indexOf('## 沟通与协作') && md.indexOf(entryLine) < md.indexOf('## 工作方式'), md);

    const r2 = approvedPref(['pref', '指令极简、授权度高', '--sec', '工作方式'], s);
    assert('pref 同文查重拒绝（出处不同也算同文）', r2.code === 1, r2.out + r2.err);
    assertIncludes('pref 查重报出旧条目位置', r2.err + r2.out, '第 ');
    assert('pref 拒绝后文件未追加第二条', read(prof).split('指令极简、授权度高').length === 2, read(prof));

    const r3 = approvedPref(['pref', '搜索用 ripgrep', '--sec', '常用命令', '--tool'], s);
    const tc = read(path.join(s.home, 'toolchain.md'));
    assert('pref --tool 落 toolchain 且无匹配自动建节', r3.code === 0 && tc.includes('## 常用命令') && tc.includes(`- ${TODAY} · 搜索用 ripgrep`), r3.err + tc);
    {
      // 断言限定在「常用命令」节内：文件更前面的节也有注释脚手架，不能拿全文第一个 <!-- 比
      const secStart = tc.indexOf('## 常用命令');
      const secEnd = tc.indexOf('## ', secStart + 1);
      assert('pref 注释脚手架保持在条目后',
        tc.indexOf(`- ${TODAY} · 搜索用 ripgrep`) < tc.indexOf('<!--', secStart) && tc.indexOf('<!--', secStart) < secEnd, tc);
    }

    assert('pref --style 落 coding-style', approvedPref(['pref', '偏好小步快跑', '--sec', '工作方式', '--style'], s).code === 0
      && (read(path.join(s.home, 'coding-style.md')) || '').includes('偏好小步快跑'));
    assert('pref --style 与 --tool 互斥拒收', approvedPref(['pref', 'X', '--sec', 'A', '--style', '--tool'], s).code === 1);
    assert('pref 未知开关照拒', approvedPref(['pref', 'X', '--sec', 'A', '--bogus'], s).code === 1);
    assert('pref --sec 缺值拒收', approvedPref(['pref', 'X', '--sec'], s).code === 1);
    assert('pref 无项目层也可用（全局命令）', approvedPref(['pref', '条目C', '--sec', '技术倾向'], s, { cwd: s.home }).code === 0);
    assert('pref 多行结论单行化', (() => {
      approvedPref(['pref', '第一行\n第二行', '--sec', '工作方式'], s);
      return (read(prof) || '').includes('第一行 第二行');
    })());
  }

  {
    // B-05：目标文件不可读（用同名目录模拟读失败）时，pref 必须拒写而不是覆盖
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const prof = path.join(s.home, 'profile.md');
    fs.rmSync(prof);
    fs.mkdirSync(prof);
    const r = approvedPref(['pref', '不可覆盖', '--sec', '工作方式'], s);
    assert('pref 目标不可读时退出码 1', r.code === 1, r.out + r.err);
    assert('pref 目标不可读时未被替换', fs.statSync(prof).isDirectory());
  }

  {
    // 停滞提醒：按内容日期（条目行日期）算，不按 mtime（云盘同步会碰 mtime）；
    // >14 天触发、14 天整不触发；pref 写入即自灭；模板态无日期条目不误报
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const prof = path.join(s.home, 'profile.md');
    write(prof, `# 用户画像\n\n## 环境\n\n- ${DAYS_AGO(20)} · Windows 10 x64 · 出处：init\n`);

    const rs = kom(['status'], s);
    assert('status 停滞提醒 20 天触发', rs.out.includes('未进新条目') && rs.out.includes('20 天'), rs.out);
    assertIncludes('recall 停滞提醒带 kom pref 指引', kom(['recall'], s).out, 'kom pref');

    const future = new Date(Date.now() + 3600e3);
    fs.utimesSync(prof, future, future);
    assert('status 停滞提醒看内容日期不看 mtime', kom(['status'], s).out.includes('未进新条目'));

    write(prof, `# 用户画像\n\n## 环境\n\n- ${DAYS_AGO(14)} · 边界十四天 · 出处：init\n`);
    assert('status 14 天整不提醒（阈值 >14）', !kom(['status'], s).out.includes('未进新条目'));
    write(prof, `# 用户画像\n\n## 环境\n\n- ${DAYS_AGO(15)} · 边界十五天 · 出处：init\n`);
    assert('status 15 天提醒', kom(['status'], s).out.includes('未进新条目'));

    approvedPref(['pref', '今日新条目验证自灭', '--sec', '环境'], s);
    assert('pref 写入后停滞提醒自灭', !kom(['status'], s).out.includes('未进新条目'));
    // 断言的锚点从「全局偏好层」改为告警短语「未进新条目」：RC-01 让模板态也打一行
    // 「全局偏好层 0 条（模板态）」，同一个名词现在既出现在状态陈述里也出现在停滞铃里，
    // 继续拿名词当「铃响了」的代理会把状态行误判成告警（0.0.122 前这里没有状态行，所以够用）。
    // 「铃响没响」只能看告警短语，这也是本组后续断言的统一口径。

    const s2 = sandbox();
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    write(path.join(s2.home, 'profile.md'), '# 用户画像\n\n## 环境\n\n<!-- 例：占位 -->\n');
    assert('模板态无日期条目不误报停滞', !kom(['status'], s2).out.includes('未进新条目'));
    assert('模板态显式报 0 条（模板态）', kom(['status'], s2).out.includes('全局偏好层 0 条（模板态）'));

    // RC-01 回归：模板占位行（`- <日期> · …`）有真实内容但没有 ISO 日期——
    // 0.0.122 的 templates/global/profile.md 原样落盘就是这样，结果条目不算、铃永不响、且无人知道。
    // 三处输出都要点名并指向同一条可执行命令，修完要幂等。
    write(path.join(s2.home, 'profile.md'), '# 用户画像\n\n## 环境\n\n- <日期> · 语言：中文。出处：init\n');
    const phStatus = kom(['status'], s2).out;
    assert('占位行不计入条目也不再静默', phStatus.includes('0 条真条目') && phStatus.includes('kom pref --fix-dates'), phStatus);
    assert('占位行让 doctor 给出可行动告警', kom(['doctor'], s2).out.includes('kom pref --fix-dates'));
    assert('占位行让 recall 点名', kom(['recall'], s2).out.includes('模板占位'));
    kom(['pref', '--fix-dates'], s2);
    const repaired = read(path.join(s2.home, 'profile.md'));
    assert('fix-dates 补成真实日期且保留正文', /^- \d{4}-\d{2}-\d{2} · 语言：中文。出处：init$/m.test(repaired), repaired);
    assert('fix-dates 幂等（第二次无需修补）', kom(['pref', '--fix-dates'], s2).out.includes('无需修补'));
  }

  {
    // 提升队列：项目层 [待提升] 标记机械列出，只扫 conventions/decisions/glossary 三份知识文件
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'), '# 约定\n\n- 2026-09-01 · MSYS 路径写正斜杠 [待提升]\n');
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n- 2026-09-02 · 批次纪律复现 [待提升]\n');
    write(path.join(MEM(s), 'glossary.md'), '# 术语\n\n| 名 | 义 |\n|---|---|\n| X | 标 [待提升] 的行 |\n');
    write(path.join(MEM(s), 'open-loops.md'),
      (read(path.join(MEM(s), 'open-loops.md')) || '') + '\n- [ ] 焦点里的待提升不该进队列 [待提升]\n');
    const r = kom(['status'], s);
    assertIncludes('status 列出提升队列计数', r.out, '提升队列 3 条');
    assert('status 队列含 conventions 行', /conventions\.md:\d+ .*待提升/.test(r.out), r.out);
    assert('status 队列含 decisions 行', /decisions\.md:\d+ /.test(r.out), r.out);
    assert('status 队列含 glossary 行', /glossary\.md:\d+ /.test(r.out), r.out);
    assert('status 队列不扫 open-loops', !/open-loops\.md:\d+/.test(r.out), r.out);
    assertIncludes('status 队列给 kom pref 指引', r.out, 'kom pref');
  }

  {
    // 队列超过 5 条折叠：展示 5 行 + 其余计数
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    let md = '# 约定\n';
    for (let i = 1; i <= 6; i++) md += `\n- 2026-09-0${i} · 待提升条目${i} [待提升]\n`;
    write(path.join(MEM(s), 'conventions.md'), md);
    const r = kom(['status'], s);
    assert('status 队列只展示 5 行', (r.out.match(/conventions\.md:\d+/g) || []).length === 5, r.out);
    assertIncludes('status 队列超 5 条折叠并计数', r.out, '其余 1 条');
  }

  // ---------- if-ver last-read 默认化 ----------
}

// ---------- 组 17：if-ver last-read 默认化：读侧落指纹 / 写侧缺省对账 / 写后自续 ----------
function G17() {
  group('if-ver last-read 默认化：读侧落指纹 / 写侧缺省对账 / 写后自续');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const loops = path.join(MEM(s), 'open-loops.md');

    // 读取落指纹：recall 之后记忆层被直改 → 不带 --if-ver 的写必须被缺省对账拦下
    kom(['recall'], s);
    write(loops, `${read(loops)}\n<!-- 会话中途的人工直改 -->\n`);
    const rj = kom(['log', '缺省对账应拒这笔'], s);
    assert('last-read 缺省对账：读取后被直改即拒写退出码 1', rj.code === 1, rj.out + rj.err);
    assertIncludes('拒写给重读恢复路径', rj.out + rj.err, 'recall');
    assert('拒写未改动接力棒', !read(loops).includes('缺省对账应拒这笔'));

    // 恢复路径：重读刷新缺省指纹 → 重写放行
    kom(['recall'], s);
    const ro = kom(['log', '重读后写通过', '--focus', '直改后的续写'], s);
    assert('重读后缺省对账放行', ro.code === 0, ro.out + ro.err);

    // 写后自续：自己链上的下一笔不被上一笔拒
    assert('写后自续：紧接的 focus 不被刚才的 log 拒', kom(['focus', '自续焦点'], s).code === 0);
    assert('写后自续：batch new 也不被拒', kom(['batch', 'new', '自续批次'], s).code === 0);

    // 显式指纹永远优先：过期显式指纹照拒，不因 last-read 新鲜而放行
    assert('显式过期指纹仍拒写', kom(['log', '显式过期', '--if-ver', 'deadbeef'], s).code === 1);
    // 空值显式（--if-ver=）仍视为未提供 → 走缺省对账，此时 last-read 与当前一致 → 放行
    assert('显式空指纹视为未提供走缺省', kom(['focus', '空指纹写', '--if-ver='], s).code === 0);
  }

  {
    // fail-open 与指纹纯净：clone/无 lastver 文件首写放行；lastver 缺失/写坏不掺 MEMVER
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.rmSync(path.join(MEM(s), '.kom-lastver.json'), { force: true });
    // init 产物（AGENTS.md/.gitignore）先入库存档，SCENE 才能验证「记忆层点文件不计未提交」
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'init artifacts']);
    assert('无 lastver 首写放行（fail-open）', kom(['log', '裸首写'], s).code === 0);
    const v1 = kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    write(path.join(MEM(s), '.kom-lastver.json'), '{broken json');
    assert('lastver 写坏不掺指纹', kom(['memver'], s).out.includes(v1));
    assert('memver 读侧刷新重写 lastver', kom(['log', '坏档后照写'], s).code === 0);
    // lastver 必须被 .gitignore 排除（新 init 直接写入）
    assert('.gitignore 含 lastver 排除行', (read(path.join(s.proj, '.gitignore')) || '').includes('.kom-lastver.json'));
    // git 仓库现场不受 lastver 影响（点文件不进 SCENE 未提交计数）
    const sc = kom(['recall'], s);
    assert('lastver 不进 SCENE 未提交计数', !/未提交变更 [1-9]/.test(sc.out), sc.out);
  }

  // ---------- 参数层：--key=value / 空焦点 ----------
}

// ---------- 组 18：参数层：--key=value / 空焦点 ----------
function G18() {
  group('参数层：--key=value / 空焦点');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['log', '等号传参', '--focus=联调X'], s);
    assert('log --focus=值 等号形式生效', r.code === 0 && read(path.join(MEM(s), 'open-loops.md')).includes('联调X'), r.out + r.err);
    const r2 = kom(['log', '空焦点', '--focus='], s);
    assert('空焦点拒写退出码 1', r2.code === 1, r2.out + r2.err);
    assertIncludes('空焦点提示需要一个值', r2.out + r2.err, '需要一个值');
    assert('空焦点不写日志（写前拒收）', !(read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '').includes('空焦点'));
    const r3 = kom(['focus', '正常焦点', '--if-ver='], s);
    assert('focus --if-ver= 空值视为未提供', r3.code === 0, r3.out + r3.err);
  }

  {
    // --help/-h/help：用法查询先于严格解析拦截，退出 0；普通文本参数含 help 不误触发
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['--help'], s);
    assert('--help 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('--help 输出用法（含 recall 行）', r.out, 'recall');
    assert('-h 同效退出 0', kom(['-h'], s).code === 0);
    assert('help 子命令同效退出 0', kom(['help'], s).code === 0);
    assert('焦点文本含 help 不误触发用法', kom(['focus', 'help 词汇研究'], s).code === 0);
    assert('batch 名称含 help 不误触发', kom(['batch', 'new', 'help测试'], s).code === 0);
  }

  // ---------- init 项目根探测 ----------
}

// ---------- 组 19：init 项目根探测 ----------
function G19() {
  group('init 项目根探测');

  {
    const s = sandbox({ git: true });
    fs.mkdirSync(path.join(s.proj, 'sub'), { recursive: true });
    const r = kom(['init'], s, { cwd: path.join(s.proj, 'sub') });
    assert('init 子目录探测 git 根：记忆落在仓库根', read(path.join(MEM(s), 'INDEX.md')) !== null);
    assert('init 子目录不在 sub 造嵌套层', !fs.existsSync(path.join(s.proj, 'sub', '.keep-memory')));
    assertIncludes('init 子目录 AGENTS.md 写在仓库根', read(path.join(s.proj, 'AGENTS.md')), 'keep-one-memory:start');
    assert('init 子目录提示探测结果', r.out.includes('git 仓库根'), r.out);
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.mkdirSync(path.join(s.proj, 'sub'), { recursive: true });
    const r = kom(['init'], s, { cwd: path.join(s.proj, 'sub') });
    assert('init 子目录沿用上层记忆层', r.out.includes('上层项目记忆'), r.out);
    assert('init 子目录沿用上层不另立', !fs.existsSync(path.join(s.proj, 'sub', '.keep-memory')));
  }

  // ---------- SCENE 排除记忆层自身 ----------
}

// ---------- 组 20：SCENE 排除记忆层自身 ----------
function G20() {
  group('SCENE 排除记忆层自身');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'all in']);
    kom(['log', 'kom 写盘一条', '--focus', '现场排除验证'], s);
    const r = kom(['recall'], s);
    assertIncludes('记忆层写盘不计入现场脏', r.out, '未提交变更 0 个文件');
    assertIncludes('现场行注明 kom 写盘排除', r.out, 'kom 写盘不计现场');
    write(path.join(s.proj, 'w.md'), 'x');
    const r2 = kom(['recall'], s);
    assertIncludes('真实工作文件仍计入现场', r2.out, '未提交变更 1 个文件');
  }

  // ---------- projects.md 标记块：机器只动块内 ----------
}

// ---------- 组 21：projects.md 标记块：机器只动块内 ----------
function G21() {
  group('projects.md 标记块：机器只动块内');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const reg = path.join(s.home, 'projects.md');
    write(reg, read(reg).replace('<!-- keep-one-memory:projects:end -->',
      '<!-- keep-one-memory:projects:end -->\n| 手写项目 | /somewhere | - | - | 人写 | 2000-01-01 |'));
    kom(['init'], s);
    const md = read(reg);
    assert('register 写入标记块内', (md.split('projects:start')[1] || '').includes(path.basename(s.proj)), md);
    assert('标记块外人写行原样保留', md.includes('| 手写项目 | /somewhere | - | - | 人写 | 2000-01-01 |'));
    kom(['focus', '标记块验证'], s);
    const md2 = read(reg);
    assert('touchActivity 不改块外人写行', md2.includes('| 人写 | 2000-01-01 |'), md2);
    assert('touchActivity 刷新块内最近活跃', md2.includes(`| ${TODAY} |`), md2);
  }

  // ---------- 旧格式 projects.md 自动升级收敛 ----------
}

// ---------- 组 22：旧格式 projects.md 自动升级收敛 ----------
function G22() {
  group('旧格式 projects.md 自动升级收敛');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const reg = path.join(s.home, 'projects.md');
    // 退化成旧格式：无标记块、数据行裸露
    write(reg, read(reg).replace(/<!-- keep-one-memory:projects:(start|end) -->\n/g, ''));
    kom(['focus', '升级一'], s);
    const md1 = read(reg);
    assert('旧格式升级：同名行迁入标记块内', (md1.split('projects:start')[1] || '').includes(path.basename(s.proj)), md1);
    assert('旧格式升级：块外无残留同名行', !(md1.split('projects:end')[1] || '').includes(`| ${path.basename(s.proj)} |`), md1);
    const r2 = kom(['focus', '升级二'], s);
    assert('升级后 touch 收敛，不再重复补登记', !(r2.out + r2.err).includes('已补登记'), r2.out + r2.err);
    assert('升级后最近活跃仍刷新', read(reg).includes(`| ${TODAY} |`));
  }

  // ---------- batch new --force 覆盖已归档同名批次 ----------
}

// ---------- 组 23：batch new --force 覆盖已归档同名批次 ----------
function G23() {
  group('batch new --force 覆盖已归档同名批次');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'FB'], s);
    kom(['batch', 'close'], s);
    const r1 = kom(['batch', 'new', 'FB'], s);
    assert('同名已归档批次默认拒绝', r1.code === 1, r1.out + r1.err);
    const r2 = kom(['batch', 'new', 'FB', '--force'], s);
    assert('batch new --force 覆盖重建', r2.code === 0, r2.err);
    const bf = fs.readdirSync(path.join(MEM(s), 'batches')).find(f => f.endsWith('-FB.md'));
    assertIncludes('--force 重建后是新骨架', read(path.join(MEM(s), 'batches', bf)), '# 批次：FB');
    const backups = fs.readdirSync(path.join(MEM(s), 'local', 'batch-backup'));
    assert('--force 覆盖前保留原批次备份', backups.length === 1 && read(path.join(MEM(s), 'local', 'batch-backup', backups[0])).includes('已关闭'), backups.join(','));
  }

  // ---------- 写侧 PID 在场检测 ----------
}

// ---------- 组 24：写侧 PID 在场检测 ----------
function G24() {
  group('写侧 PID 在场检测');

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    // 模拟另一个活着的 kom 进程刚写过焦点（写者 = 本自测进程，必然存活且非子进程）
    write(path.join(MEM(s), '.kom-writer.json'), JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'focus' }));
    const r = kom(['focus', '抢一个普通焦点'], s);
    assertIncludes('写者进程仍存活 → PID 并行告警', r.out + r.err, 'PID');
    assertIncludes('PID 告警带自愈指引', r.out + r.err, 'MEMVER');
  }

  // ---------- 第二批审计修复：MEMVER 顺序不敏感 / init 幂等 / batch CAS / 多行归档 / 最后更新 ----------
}

// ---------- 组 25：第二批审计修复：MEMVER 顺序不敏感 / init 幂等 / batch CAS / 多行归档 / 最后更新 ----------
function G25() {
  group('第二批审计修复：MEMVER 顺序不敏感 / init 幂等 / batch CAS / 多行归档 / 最后更新');

  {
    // P1-1：同内容不同创建顺序 → 同一指纹（云盘重落地不误报）
    const a = sandbox({ git: true });
    kom(['init', '--global'], a);
    kom(['init'], a);
    write(path.join(MEM(a), 'zz.md'), '同内容');
    write(path.join(MEM(a), 'aa.md'), '同内容2');
    const b = sandbox({ git: true });
    kom(['init', '--global'], b);
    kom(['init'], b);
    write(path.join(MEM(b), 'aa.md'), '同内容2');
    write(path.join(MEM(b), 'zz.md'), '同内容');
    const va = kom(['memver'], a).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    const vb = kom(['memver'], b).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    assert('memver 与目录项创建顺序无关', va === vb, `${va} ≠ ${vb}`);
  }

  {
    // P1-2：重复 init 不再重复追加 harvest 小节
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'AGENTS.md'), '# 项目说明\n\n- 提交信息用中文\n');
    kom(['init'], s);
    kom(['init'], s);
    const rep = path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`);
    const c = read(rep);
    assert('重复 init 不重复采集', c !== null && (c.match(/采集 · 来源文件/g) || []).length === 1,
      c ? JSON.stringify(c.slice(0, 300)) : 'null');
  }

  {
    // P1-3：batch / release 写前 CAS；list 只读不受限
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const v1 = kom(['memver'], s).out.match(/MEMVER ([0-9a-f]{8})/)[1];
    kom(['focus', '挪动指纹'], s);
    assert('batch new 过期指纹拒写', kom(['batch', 'new', 'CAS', '--if-ver', v1], s).code === 1);
    kom(['batch', 'new', 'RO'], s);
    assert('batch list --if-ver 拒收（list 只读无开关可用）', kom(['batch', 'list', '--if-ver', v1], s).code === 1);
    assert('release 过期指纹拒写', kom(['release', '9.9.9', '--if-ver', v1], s).code === 1);
    assertIncludes('release 拒写提示对账', kom(['release', '9.9.9', '--if-ver', v1], s).out + kom(['release', '9.9.9', '--if-ver', v1], s).err, 'MEMVER 已从');
  }

  {
    // P1-4：焦点区多行时全部归档，不静默删除
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'open-loops.md'),
      '# 未竟事项\n\n> 最后更新：2026-01-01\n\n## 当前焦点\n\n- [ ] 在途甲（2026-01-01）\n- [ ] 在途乙\n\n## 下一步\n\n1. 旧计划\n');
    const r = kom(['focus', '新焦点'], s);
    assert('多行焦点换焦点成功', r.code === 0, r.err);
    const loops = read(path.join(MEM(s), 'open-loops.md'));
    const focusBody = loops.split(/^##\s*当前焦点.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    const nextBody = loops.split(/^##\s*下一步.*$/m)[1]?.split(/^##\s/m)[0] ?? '';
    assert('新焦点单行在途', (focusBody.match(/^- \[ \]/gm) || []).length === 1, focusBody);
    assertIncludes('在途甲归档进下一步', nextBody, '在途甲');
    assertIncludes('在途乙归档进下一步', nextBody, '在途乙');
    // P1-5：最后更新日期被机械维护
    assertIncludes('setFocus 维护最后更新日期', loops, `> 最后更新：${TODAY}`);
  }

  // ---------- doctor：部署与健康体检 ----------
}

// ---------- 组 26：doctor：部署与健康体检 ----------
function G26() {
  group('doctor：部署与健康体检');

  {
    const s = sandbox({ git: true });
    editorFiles(s);
    kom(['init', '--global'], s);
    kom(['init'], s);
    // 健康基线：双行指针、无候选区、gitignore 不存在只提示
    const ok0 = kom(['doctor'], s);
    assert('doctor 健康基线退出码 0', ok0.code === 0, ok0.out + ok0.err);
    assertIncludes('doctor 确认双行指针', ok0.out, '双行版');

    // 过期普通拷贝 → 报问题 + 给 junction 修复命令
    write(path.join(s.tools, '.workbuddy', 'skills', 'keep-one-memory', 'scripts', 'kom.mjs'), '// stale old copy');
    const stale = kom(['doctor'], s);
    assert('doctor 发现过期拷贝退出码 1', stale.code === 1, stale.out);
    assertIncludes('doctor 点名过期拷贝', stale.out, '普通拷贝且已过期');
    assertIncludes('doctor 给出 mklink 修复命令', stale.out, 'mklink /J');

    // junction → 即时生效
    const jn = path.join(s.tools, '.claude', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(jn), { recursive: true });
    try { fs.symlinkSync(KOM_DIR_FOR_TEST, jn, 'junction'); } catch {}
    if (fs.existsSync(path.join(jn, 'SKILL.md'))) {
      assertIncludes('doctor 识别 junction 即时生效', kom(['doctor'], s).out, 'junction/本体');
    } else {
      fs.rmSync(jn, { force: true, recursive: true });
    }

    // 旧单行指针块 → 报需重 wire
    write(path.join(s.tools, '.codex', 'AGENTS.md'),
      '# AGENTS.md\n\n<!-- keep-one-memory:start -->\n- 每次会话开始，先读全局记忆\n<!-- keep-one-memory:end -->\n');
    assertIncludes('doctor 识别旧单行指针', kom(['doctor'], s).out, '旧单行版');

    // 旧候选区 + 最后更新停滞 → 报问题
    write(path.join(MEM(s), 'harvest', 'x.md'), '# 旧候选区\n');
    write(path.join(MEM(s), 'open-loops.md'), '# 未竟事项\n\n> 最后更新：2026-01-01\n\n## 当前焦点\n\n- [ ] X\n');
    const r = kom(['doctor'], s);
    assertIncludes('doctor 发现旧版候选区', r.out, '挪到 .keep-memory/local/harvest/');
    assertIncludes('doctor 发现最后更新停滞', r.out, '停在 2026-01-01');
    assert('doctor 多问题累计退出码 1', r.code === 1, r.out);
  }

  // ---------- P3 收尾批：unwire / 写失败报错 / drift 比对数 / 孤儿锚 ----------
}

// ---------- 组 27：P3 收尾批：unwire / 写失败报错 / drift 比对数 / 孤儿锚 ----------
function G27() {
  group('P3 收尾批：unwire / 写失败报错 / drift 比对数 / 孤儿锚');

  {
    // unwire 全局层：移除指针块保留其余内容；wire 自动创建的文件整个删除；幂等
    const s = sandbox();
    editorFiles(s); // 手写的 "# .claude notes" 会被 wire 保留
    fs.mkdirSync(path.join(s.tools, '.gemini'), { recursive: true }); // 触发 wire 自动创建
    kom(['init', '--global'], s);
    const r = kom(['unwire'], s);
    assert('unwire 退出码 0', r.code === 0, r.err);
    const claude = read(claudeMd(s));
    assert('unwire 移除指针块', !claude.includes('keep-one-memory'), claude ?? 'null');
    assert('unwire 保留文件其余内容', claude !== null && claude.includes('# .claude notes'));
    assert('unwire 删除 wire 自动创建的空文件', !fs.existsSync(path.join(s.tools, '.gemini', 'GEMINI.md')));
    const r2 = kom(['unwire'], s);
    assert('unwire 幂等：再跑无块可卸仍成功', r2.code === 0 && r2.out.includes('没有 keep-one-memory 指针块'), r2.out);
  }

  {
    // unwire --project：自定义 AGENTS.md 保留正文，纯指针文件删除
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'AGENTS.md'), '# 项目自述\n\n- 自有内容\n');
    kom(['init'], s);
    const r = kom(['unwire', '--project'], s);
    assert('unwire --project 退出码 0', r.code === 0, r.err);
    const agents = read(path.join(s.proj, 'AGENTS.md'));
    assert('unwire --project 保留正文', agents !== null && agents.includes('自有内容') && !agents.includes('keep-one-memory'), agents ?? 'null');
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2); // AGENTS.md 由 init 创建，纯指针
    kom(['unwire', '--project'], s2);
    assert('unwire --project 删除纯指针 AGENTS.md', !fs.existsSync(path.join(s2.proj, 'AGENTS.md')));
  }

  {
    // 写失败走友好报错：log 目录被同名文件挡住 → 写入失败 + 中文原因，不抛英文堆栈
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.rmSync(path.join(MEM(s), 'log'), { recursive: true });
    write(path.join(MEM(s), 'log'), 'i am a file');
    const r = kom(['log', '写不进去的一条'], s);
    assert('写失败退出码 1', r.code === 1, r.out + r.err);
    assertIncludes('写失败友好报错', r.out + r.err, '写入失败');
    assert('写失败无英文堆栈', !(r.out + r.err).includes('at Object.'), r.err);
  }

  {
    // drift 输出比对条数；孤儿锚区分「未初始化」并给恢复指引
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.proj, 'd.md'), '# d\n\n- [ ] W1 卡一\n');
    const g = (args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
    g(['add', '.']);
    g(['commit', '-qm', 'docs: d']);
    assertIncludes('drift 输出已比对条数', kom(['drift', 'd.md'], s).out, '已比对最近');

    fs.rmSync(path.join(MEM(s), 'INDEX.md'));
    const r = kom(['focus', '孤儿层测试'], s);
    assert('孤儿锚：focus 报锚文件丢失', r.code === 1 && (r.out + r.err).includes('INDEX.md'), r.out + r.err);
    assertIncludes('孤儿锚：给 kom init 恢复指引', r.out + r.err, 'kom init');
    const d = kom(['doctor'], s);
    assertIncludes('doctor 点名孤儿锚', d.out, '锚文件丢失');
    kom(['init'], s);
    assert('kom init 从模板补回 INDEX', read(path.join(MEM(s), 'INDEX.md')) !== null);
  }

  // ---------- Q1 批（2026-11-14）：读改写严格化 / 快照契约 / 目录清单不可读 ----------
  {
    // readForRewrite：不存在返回 null；不可读（目录占位 = EISDIR）必须抛 komRead
    const dir = path.join(ROOT, 'q1-readforrewrite');
    fs.mkdirSync(dir, { recursive: true });
    assert('readForRewrite：缺失返回 null', readForRewrite(path.join(dir, 'nope.md')) === null);
    let komRead = false;
    try { readForRewrite(dir); } catch (e) { komRead = !!e.komRead; }
    assert('readForRewrite：不可读抛 komRead', komRead);

    // dirManifest：不可读交付物进 unreadable 清单，而不是静默漏计成「内容一致」
    const fake = path.join(ROOT, 'q1-dirmanifest');
    write(path.join(fake, 'scripts', 'kom.mjs'), 'x\n');
    write(path.join(fake, 'docs', 'ignored.md'), 'y\n');
    const realRead = fs.readFileSync;
    fs.readFileSync = function (p, ...rest) {
      const norm = String(p).replace(/\\/g, '/');
      if (norm.endsWith('scripts/kom.mjs')) { const e = new Error('EACCES: denied'); e.code = 'EACCES'; throw e; }
      return realRead.call(fs, p, ...rest);
    };
    let scan;
    try { scan = dirManifest(fake); } finally { fs.readFileSync = realRead; }
    assert('dirManifest 上报不可读交付物', scan.unreadable.includes('scripts/kom.mjs'), scan.unreadable.join(','));
    assert('dirManifest 不把不可读当一致', !scan.man.has('scripts/kom.mjs'));
  }

  {
    // harvest 候选区不可读 → 退出 1、原文（目录占位）不被覆盖
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const cand = path.join(MEM(s), 'local', 'harvest', `${TODAY}.md`);
    fs.rmSync(cand, { force: true });
    fs.mkdirSync(cand, { recursive: true });
    const h = kom(['harvest'], s);
    assert('harvest 候选区不可读退出 1', h.code === 1, h.out + h.err);
    assertIncludes('harvest 候选区不可读报读取失败', h.out + h.err, '读取失败');
    assert('harvest 不覆盖不可读候选区', fs.statSync(cand).isDirectory());
  }

  {
    // wire 指令文件不可读 → 退出 1、不整文件覆盖
    const s = sandbox();
    kom(['init', '--global'], s);
    const cm = claudeMd(s);
    fs.rmSync(cm, { force: true });
    fs.mkdirSync(cm, { recursive: true });
    const w = kom(['wire'], s);
    assert('wire 指令文件不可读退出 1', w.code === 1, w.out + w.err);
    assertIncludes('wire 指令文件不可读报读取失败', w.out + w.err, '读取失败');
    assert('wire 不覆盖不可读指令文件', fs.statSync(cm).isDirectory());
  }

  {
    // forget 登记册不可读 → 退出 1，不谎报「无从退册」
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const reg = path.join(s.home, 'projects.md');
    fs.rmSync(reg, { force: true });
    fs.mkdirSync(reg, { recursive: true });
    const f = kom(['forget'], s);
    assert('forget 登记册不可读退出 1', f.code === 1, f.out + f.err);
    assertIncludes('forget 报读取失败', f.out + f.err, '读取失败');
    assert('forget 不谎报无从退册', !(f.out + f.err).includes('无从退册'), f.out + f.err);
  }

  {
    // 源码契约：快照必须走严格读取；回滚文案不得默认「已回滚」；MEMVER 把不可读编进指纹
    const src = scriptSource();
    assert('batch done 快照改用严格读取',
      // 钉的是「快照必须走 readTextOrThrow」；签名到快照行之间允许注释与快照清单扩容（R7-11 起）
      /function batchTransition[\s\S]{0,900}?readTextOrThrow\(file\)/.test(src));
    assert('batch done 回滚文案不再默认已回滚', !/let rolledBack = true/.test(src));
    assert('MEMVER 不可读编入指纹', /UNREADABLE/.test(src));
    assert('recall 命令链不再包含自动瘦身入口', !/autoTidyAtRecall/.test(src));
  }

  {
    // Q1-04：写锁 token 归属——被 stale 接管后，旧持有者退出不得删掉接管者的锁
    const dir = path.join(ROOT, 'q1-locktoken');
    fs.mkdirSync(dir, { recursive: true });
    const file = lockFileFor(dir);
    const got = tryAcquireLock(dir, 'q1-test');
    assert('锁 token：抢锁成功', got.ok === true, JSON.stringify(got));
    const mine = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert('锁文件含唯一 token', typeof mine.token === 'string' && mine.token.length > 8, mine.token);
    const other = JSON.stringify({ pid: 999999, ts: Date.now(), token: 'other-holder', cmd: 'other' });
    fs.writeFileSync(file, other, 'utf8'); // 模拟 B 判 stale 接管并重建锁
    got.handle.release();
    assert('旧持有者退出不删接管者的锁', fs.existsSync(file) && fs.readFileSync(file, 'utf8') === other);
    fs.rmSync(file, { force: true });
    const got2 = tryAcquireLock(dir, 'q1-test-2');
    got2.handle.release();
    assert('正常释放清除自己的锁', !fs.existsSync(file));
    const legacy = JSON.stringify({ pid: 999999, ts: Date.now() - LOCK_STALE_MS - 1000, cmd: 'legacy' });
    fs.writeFileSync(file, legacy, 'utf8');
    const got3 = tryAcquireLock(dir, 'q1-test-3');
    assert('无 token 旧锁可被接管（不死锁）', got3.ok === true, JSON.stringify(got3));
    if (got3.ok) got3.handle.release();
    fs.rmSync(file, { force: true });
  }

  {
    // Q1-03：伪合并标记（只有标记没有正文）不构成已并入证据——先把全文补进月报，再删日报
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const dir = path.join(MEM(s), 'log');
    write(path.join(dir, '2026-06-01.md'), '# 2026-06-01 工作日志\n\n## 完成\n- FAKEMARKDAY 原文\n');
    write(path.join(dir, '2026-06.md'), '# 2026-06 工作日志（由 kom tidy 按月合并）\n\n<!-- kom-merge:2026-06-01.md -->\n');
    const r = kom(['tidy'], s);
    assert('伪标记：补全正文后日报才删', !fs.existsSync(path.join(dir, '2026-06-01.md')), r.out + r.err);
    assertIncludes('伪标记：原文已补进月报', read(path.join(dir, '2026-06.md')) || '', 'FAKEMARKDAY 原文');
  }

  {
    // Q1-03：引用行「> # 日期 工作日志」不构成「已并入」→ 正常合并，正文只出现一次
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const dir = path.join(MEM(s), 'log');
    write(path.join(dir, '2026-06-02.md'), '# 2026-06-02 工作日志\n\n## 完成\n- QUOTEDAY 正文\n');
    write(path.join(dir, '2026-06.md'), '# 2026-06 工作日志（由 kom tidy 按月合并）\n\n> # 2026-06-02 工作日志\n\n（引用示例，不是并入正文）\n');
    kom(['tidy'], s);
    const june = read(path.join(dir, '2026-06.md')) || '';
    assert('引用行：日报已正常合并删除', !fs.existsSync(path.join(dir, '2026-06-02.md')));
    assert('引用行：正文只出现一次', (june.match(/QUOTEDAY 正文/g) || []).length === 1, june);
  }

  {
    // Q1-03：旧版无标记月报（原文已在月报）→ 不重复追加、日报补删（迁移路径）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const dir = path.join(MEM(s), 'log');
    const body = '# 2026-06-03 工作日志\n\n## 完成\n- LEGACYDAY 一条\n';
    write(path.join(dir, '2026-06-03.md'), body);
    write(path.join(dir, '2026-06.md'), `# 2026-06 工作日志（由 kom tidy 按月合并）\n\n${body}\n`);
    kom(['tidy'], s);
    const june = read(path.join(dir, '2026-06.md')) || '';
    assert('旧月报：日报已补删', !fs.existsSync(path.join(dir, '2026-06-03.md')));
    assert('旧月报：正文不重复', (june.match(/LEGACYDAY 一条/g) || []).length === 1, june);
  }

  {
    // Q1-03：归档侧伪标记（无正文）→ 主文件不被清空、原文进归档（只搬不删）
    const baton = TIDY_BATON.replace('- [x] 已完成勾行', '- [x] FORGEARC 待转存条目');
    const s = tidySandbox(baton);
    write(path.join(MEM(s), 'open-loops-archive.md'), '# 接力棒归档（open-loops-archive）\n\n<!-- kom-tidy:deadbeef00 -->\n');
    kom(['tidy'], s);
    const arc = read(path.join(MEM(s), 'open-loops-archive.md')) || '';
    const loops = read(path.join(MEM(s), 'open-loops.md')) || '';
    assert('伪归档标记：原文已进归档', arc.includes('FORGEARC 待转存条目'), arc);
    assert('伪归档标记：主文件不再保留已转存条目', !loops.includes('FORGEARC 待转存条目'));
  }

  {
    // Q3-05：指针块含 recall 但命令行格式不符 → doctor 必须退出 1 并提示重跑 wire（不能静默跳过）
    const s = sandbox();
    kom(['init', '--global'], s);
    const cm = claudeMd(s);
    fs.mkdirSync(path.dirname(cm), { recursive: true });
    write(cm, `${KOM_START}\n- 每次会话开始，先读全局记忆并 \`recall\`（手写格式，不是生成格式）\n${KOM_END}\n`);
    const d = kom(['doctor'], s);
    assert('doctor 指针格式异常退出 1', d.code === 1, d.out + d.err);
    assertIncludes('doctor 提示重跑 wire', d.out, '重跑 kom wire');
    assertIncludes('doctor 点名命令行格式无法识别', d.out, '格式无法识别');
  }

  {
    // Q3-03：CRLF 读改写必须保持行尾（prefs / loops / tidy 全域，不只 wire）
    const s = sandbox();
    kom(['init', '--global'], s);
    kom(['init'], s);
    const prof = path.join(s.home, 'profile.md');
    write(prof, (read(prof) || '').replace(/\r?\n/g, '\r\n'));
    approvedPref(['pref', 'CRLF 偏好保持', '--sec', '沟通', '--src', '自测'], s);
    const prof2 = read(prof) || '';
    assert('Q3-03 pref 保持 CRLF', prof2.includes('\r\n') && !/[^\r]\n/.test(prof2), JSON.stringify(prof2.slice(-100)));

    const ol = path.join(MEM(s), 'open-loops.md');
    write(ol, (read(ol) || '').replace(/\r?\n/g, '\r\n'));
    kom(['focus', 'CRLF 焦点'], s);
    const ol2 = read(ol) || '';
    assert('Q3-03 focus 保持 CRLF', ol2.includes('\r\n') && !/[^\r]\n/.test(ol2), JSON.stringify(ol2.slice(-100)));

    // tidy 的接力棒写路径：预置一条完成态旧项
    const ol3 = ol2.replace(/(## 当前焦点[^\r\n]*\r\n)/, '$1\r\n- [x] 旧完成项 2026-01-01\r\n');
    write(ol, ol3);
    kom(['tidy'], s);
    const ol4 = read(ol) || '';
    assert('Q3-03 tidy 保持 CRLF', ol4.includes('\r\n') && !/[^\r]\n/.test(ol4), JSON.stringify(ol4.slice(-100)));
  }

  {
    // Q3-04：重复指针块不可猜测合并——上游策略是整文件判残并拒写；关键是绝不覆盖丢正文
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kom-wire-'));
    const one = `${KOM_START}\n旧指针行\n${KOM_END}`;
    const f = path.join(dir, 'NOTES.md');
    write(f, `# 用户标题\n\n${one}\n\n中间正文\n\n${one}\n`);
    const st = upsertBlock(f, ['新指针行'], '# NOTES.md');
    const txt = read(f) || '';
    assert('Q3-04 多块视为残缺并拒写', st === 'broken' && (txt.match(/keep-one-memory:start/g) || []).length === 2, txt);
    assert('Q3-04 拒写保留全部正文', txt.includes('中间正文') && txt.includes('用户标题'));
    const g = path.join(dir, 'USER.md');
    write(g, `# USER.md\n\n${one}\n`);
    const st2 = removeBlock(g);
    assert('Q3-04 用户同名标题文件 unwire 保留', st2 === 'removed' && fs.existsSync(g) && !(read(g) || '').includes('keep-one-memory'), st2);
    const h = path.join(dir, 'AUTO.md');
    write(h, `# AUTO.md\n\n<!-- kom:auto-created -->\n\n${one}\n`);
    const st3 = removeBlock(h);
    assert('Q3-04 自动创建空壳 unwire 仍删除', st3 === 'deleted' && !fs.existsSync(h), st3);
  }

  {
    // 读写闭环：指针块与 recall 输出都必须有「收尾要写」，不能只教开场读（用户反馈的断链）
    const s = sandbox({});
    kom(['init', '--global'], s);
    kom(['init'], s);
    fs.mkdirSync(path.join(s.tools, '.claude'), { recursive: true });
    kom(['wire'], s);
    const globalMd = read(claudeMd(s)) || '';
    const projectMd = read(path.join(s.proj, 'AGENTS.md')) || '';
    assert('全局指针块含收尾要写', globalMd.includes('收尾要写') && globalMd.includes('log "<摘要>" --focus'), globalMd.slice(-200));
    assert('项目 AGENTS 含收尾要写', projectMd.includes('收尾要写') && projectMd.includes('kom log'), projectMd.slice(-200));
    assert('全局指针块含检索引导', globalMd.includes('search <关键词'), globalMd.slice(-400));
    assert('项目 AGENTS 含检索引导', projectMd.includes('kom search'), projectMd.slice(-400));
    assertIncludes('recall 末尾提示收尾要写', kom(['recall'], s).out, '收尾要写');
    assertIncludes('recall 提示 log/focus 命令', kom(['recall'], s).out, 'kom log "<摘要>" --focus');
  }

  // ---------- 审计修复批：参数白名单 / focus 不蒸发内容 / MEMVER 排除 local/ / gitignore 创建 / harvest 脱敏 / drift 标签 / 文档锚定 ----------
}

// ---------- 组 51：第四阶段初始化恢复（R-07 / R-12） ----------
function G51() {
  group('第四阶段初始化恢复：孤儿层原位恢复 / 歧义拒建 / 无覆盖补齐');

  // R-07：docs/memory 的 INDEX 丢失后，默认 init 必须回原位置恢复，不能另建遮蔽层
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init', '--dir', 'docs/memory'], s);
    kom(['focus', '孤儿恢复焦点'], s);
    const docsMem = path.join(s.proj, 'docs', 'memory');
    fs.rmSync(path.join(docsMem, 'INDEX.md'));

    const r = kom(['init'], s);
    assert('R-07 默认 init 恢复孤儿层退出码 0', r.code === 0, r.out + r.err);
    assert('R-07 不在根另建 .keep-memory', !fs.existsSync(path.join(s.proj, '.keep-memory')));
    assert('R-07 在原位置补回 INDEX', read(path.join(docsMem, 'INDEX.md')) !== null);
    assert('R-07 旧进度保留', (read(path.join(docsMem, 'open-loops.md')) || '').includes('孤儿恢复焦点'));
    assertIncludes('R-07 回显原位恢复', r.out, '原位置');
    const rec = kom(['recall'], s);
    assertIncludes('R-07 recall 仍读 docs/memory', rec.out.replace(/\\/g, '/'), 'docs/memory');
  }

  // R-07：两处都有残留时拒绝自动选层，并给出合并 / 指定恢复方向
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, '.keep-memory', 'open-loops.md'), '# 旧棒\n\n- [ ] KEEPOLD\n');
    write(path.join(s.proj, 'docs', 'memory', 'decisions.md'), '# 旧决策\n\n### 旧\n- 决定：OLD\n');

    const r = kom(['init'], s);
    const out = (r.out + r.err).replace(/\\/g, '/');
    assert('R-07 双层孤儿拒绝自动选择', r.code === 1, r.out + r.err);
    assert('R-07 拒绝时不写 INDEX', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null
      && read(path.join(s.proj, 'docs', 'memory', 'INDEX.md')) === null);
    assertIncludes('R-07 点名 .keep-memory 残留', out, '.keep-memory');
    assertIncludes('R-07 点名 docs/memory 残留', out, 'docs/memory');
    assertIncludes('R-07 给合并指引', out, '合并');
    assertIncludes('R-07 给指定恢复指引', out, '--dir');

    // 显式选中其中一层 = 用户已决定合并方向，必须能真正完成恢复
    const pick = kom(['init', '--dir', 'docs/memory'], s);
    assert('R-07 显式指定候选可恢复', pick.code === 0, pick.out + pick.err);
    assert('R-07 指定恢复补回 INDEX', read(path.join(s.proj, 'docs', 'memory', 'INDEX.md')) !== null);
    assert('R-07 另一处残留原样保留', (read(path.join(s.proj, '.keep-memory', 'open-loops.md')) || '').includes('KEEPOLD'));
    assert('R-07 指定恢复不碰另一处 INDEX', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null);
    assertIncludes('R-07 提示另一处残留未读', (pick.out + pick.err).replace(/\\/g, '/'), '另一处残留');
  }

  // R-07：体检提示与实际恢复层一致（空目录不挡含文件残留）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    fs.mkdirSync(path.join(s.proj, '.keep-memory'), { recursive: true });
    write(path.join(s.proj, 'docs', 'memory', 'decisions.md'), '# 旧决策\n');

    const d = kom(['doctor'], s);
    assertIncludes('R-07 体检指向实际恢复层', d.out.replace(/\\/g, '/'), 'docs/memory');
    const r = kom(['init'], s);
    assertIncludes('R-07 init 恢复体检所指层', r.out.replace(/\\/g, '/'), 'docs/memory');
    assert('R-07 空 .keep-memory 不落 INDEX', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null);
  }

  // R-07：显式 --dir 也不能在另一处残留之上另建遮蔽层
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.proj, 'docs', 'memory', 'open-loops.md'), '# 旧棒\n\n- [ ] DOCSOLD\n');
    const r = kom(['init', '--dir', '.keep-memory'], s);
    assert('R-07 显式 --dir 遇另一处残留拒绝', r.code === 1, r.out + r.err);
    assert('R-07 显式拒绝不落新层', read(path.join(s.proj, '.keep-memory', 'INDEX.md')) === null);
    assertIncludes('R-07 显式拒绝指向原位置', (r.out + r.err).replace(/\\/g, '/'), 'docs/memory');
  }

  // R-12：已有 INDEX 时无覆盖补齐缺失模板与目录，自定义文件保持原样
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const mem = MEM(s);
    write(path.join(mem, 'INDEX.md'), '# 自定义索引\n\nKEEPINDEX\n');
    write(path.join(mem, 'decisions.md'), '# 自定义决策\n\nKEEPDECISION\n');
    fs.rmSync(path.join(mem, 'open-loops.md'));
    fs.rmSync(path.join(mem, 'log'), { recursive: true, force: true });

    const r = kom(['init'], s);
    assert('R-12 补齐退出码 0', r.code === 0, r.out + r.err);
    assert('R-12 补齐缺失接力棒', read(path.join(mem, 'open-loops.md')) !== null);
    assert('R-12 补建 log 目录', fs.existsSync(path.join(mem, 'log')));
    assertIncludes('R-12 自定义 INDEX 原样保留', read(path.join(mem, 'INDEX.md')), 'KEEPINDEX');
    assertIncludes('R-12 自定义决策原样保留', read(path.join(mem, 'decisions.md')), 'KEEPDECISION');
    assertIncludes('R-12 回显补齐缺失', r.out, '补齐');
    assertIncludes('R-12 回显补建 log 目录', r.out, '补建 log 目录');
  }
}

export const groups = [
  { n: 14, fn: G14 },
  { n: 15, fn: G15 },
  { n: 16, fn: G16 },
  { n: 17, fn: G17 },
  { n: 18, fn: G18 },
  { n: 19, fn: G19 },
  { n: 20, fn: G20 },
  { n: 21, fn: G21 },
  { n: 22, fn: G22 },
  { n: 23, fn: G23 },
  { n: 24, fn: G24 },
  { n: 25, fn: G25 },
  { n: 26, fn: G26 },
  { n: 27, fn: G27 },
  { n: 51, fn: G51 },
];
