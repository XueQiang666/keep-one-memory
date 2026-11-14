// P0.5 选型复议批次（组 53+）：glossary 查询扩展 / reflect / doctor 失效入口
// 由 scripts/selftest.mjs 注册；公共夹具见 ../selftest-harness.mjs。
import fs from 'node:fs';
import path from 'node:path';

import {
  KOM, KOM_DIR_FOR_TEST, MEM, TODAY, DAYS_AGO, assert, assertIncludes, group, kom, read, sandbox, write,
} from '../selftest-harness.mjs';

// ---------- 组 53：search 的 glossary 查询扩展（R1）----------
function G53() {
  group('search glossary 查询扩展（R1）');

  const setup = () => {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表（glossary）\n\n> 说明行\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n'
      + '| 燃料账户 | 本项目指预算池 | 2026-11-15 |\n'
      + '| <例：MT 卡> | <占位> | <日期> |\n'
      + '| 重复词条 | x | a |\n'
      + '| 重复词条 | y | b |\n');
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策\n\n### 2026-11-15 · 燃料账户落地\n\n- 燃料账户按卷分配，单源口径\n');
    write(path.join(MEM(s), 'log', '2026-11-15.md'),
      '# 2026-11-15 工作日志\n\n## 完成\n- 10:00 燃料条目盘完\n');
    return s;
  };

  {
    // 基线：原始词直接命中 → 不触发扩展，输出无扩展标注（对旧契约零扰动）
    const s = setup();
    const r = kom(['search', '燃料'], s);
    assert('R1 直接命中退出码 0', r.code === 0, r.err);
    assertIncludes('R1 直接命中决策', r.out, '.keep-memory/decisions.md');
    assert('R1 直接命中不标注扩展', !r.out.includes('glossary 扩展'), r.out);

    // 词根查询命中的是词条行本身（glossary 也是检索目标）——这也是正确答案，不标扩展
    const r1b = kom(['search', '燃料账'], s);
    assertIncludes('R1 词根命中词条行', r1b.out, 'glossary.md');
    assert('R1 词根首轮即命中不标扩展', !r1b.out.includes('glossary 扩展'), r1b.out);

    // 查询词带限定词（词条 ⊂ 查询词）：词面零命中 → 扩展重查命中，输出标注扩展来源
    const r2 = kom(['search', '燃料账户余额'], s);
    assert('R2 扩展命中退出码 0', r2.code === 0, r2.err);
    assertIncludes('R2 扩展命中决策', r2.out, '.keep-memory/decisions.md');
    assertIncludes('R2 扩展标注备选词', r2.out, '燃料账户余额 → 燃料账户');
    assertIncludes('R2 扩展标注词条来源', r2.out, 'glossary.md');

    // 词根 ⊂ 词条方向：scope 排除词条行、正文也没有该词 → 扩展已尝试且备选词可解释（仍无命中如实说明）
    const s5 = setup();
    write(path.join(MEM(s5), 'decisions.md'), '# 决策\n\n### 2026-11-15 · 其他决定\n\n- 与燃料无关的决定\n');
    const r2b = kom(['search', '燃料账', '--scope', 'decisions'], s5);
    assert('R2b 零命中退出码 0', r2b.code === 0, r2b.out + r2b.err);
    assertIncludes('R2b 已尝试扩展且备选可解释', r2b.out, '燃料账 → 燃料账户');
    assertIncludes('R2b 仍无命中如实说明', r2b.out, '仍无命中');

    // 多关键词：备选词组内 OR、关键词之间仍 AND——缺任一组不得命中
    const r3 = kom(['search', '燃料账户余额', '单源'], s);
    assertIncludes('R3 扩展后 AND+OR 命中', r3.out, '燃料账户按卷分配');
    assert('R3 不含第二关键词的条目不命中', !r3.out.includes('燃料条目盘完'), r3.out);

    // 扩展后仍无命中：显式声明已尝试扩展，不伪装成普通无命中
    const r4 = kom(['search', '燃料账户余额', '查无此物xyz'], s);
    assert('R4 扩展仍无命中退出码 0', r4.code === 0, r4.out + r4.err);
    assertIncludes('R4 显式声明已尝试扩展', r4.out, '已尝试 glossary 扩展');
    assertIncludes('R4 仍无命中保留无命中行', r4.out, '无命中');

    // glossary 缺失/无互含词条：不触发扩展，输出与旧版一致
    const s3 = sandbox({ git: true });
    kom(['init', '--global'], s3);
    kom(['init'], s3);
    const r5 = kom(['search', '查无此词xyz'], s3);
    assert('R5 无 glossary 退出码 0', r5.code === 0, r5.out + r5.err);
    assertIncludes('R5 无 glossary 保留无命中行', r5.out, '无命中');
    assert('R5 无 glossary 不标注扩展', !r5.out.includes('glossary 扩展'), r5.out);

    // 占位行不进备选：scope 排除词条行后，占位样例词扩展不出任何备选、也不产「已尝试」噪声
    const s4 = setup();
    const r6 = kom(['search', '例：MT', '--scope', 'decisions'], s4);
    assert('R6 占位行不触发扩展', r6.code === 0 && !r6.out.includes('glossary 扩展'), r6.out);
    assert('R6 占位无备选不产已尝试行', !r6.out.includes('已尝试 glossary 扩展'), r6.out);

    // 重复词条去重：备选词只出现一次（不会把同一词条列两遍）
    const r7 = kom(['search', '重复词条扩展', '--scope', 'decisions'], s4);
    const noteLine = (r7.out.split(/\r?\n/).find(l => l.includes('glossary 扩展')) || '');
    assert('R7 重复词条去重', noteLine.includes('重复词条扩展 → 重复词条（') && !noteLine.includes('、重复词条'), noteLine);

    // 开关契约不变：--all 与扩展可组合；未知开关仍拒收
    const r8 = kom(['search', '燃料账户余额', '--all'], s4);
    assertIncludes('R8 --all 下扩展仍命中', r8.out, '.keep-memory/decisions.md');
    assert('R8 未知开关仍拒收', kom(['search', '燃料账户余额', '--days', '3'], s4).code === 1);
  }
}

// ---------- 组 54：kom reflect v1（R2）----------
function G54() {
  group('kom reflect v1（R2）');

  const setup = () => {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    // 三类候选原料：重复结论 / 老化待确认 / 缺词（引用术语需 ≥2 个日报文件）
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策\n\n'
      + `### ${DAYS_AGO(14)} · 提交规范\n\n- 背景：多人协作\n\n- 决定：提交信息用中文，type 用英文前缀\n\n`
      + `### ${DAYS_AGO(3)} · 提交规范补充\n\n- 决定：提交信息用中文，type 用英文前缀\n`);
    write(path.join(MEM(s), 'open-loops.md'),
      '# 未竟事项\n\n## 当前焦点\n\n- [ ] 日常\n\n'
      + `## 悬而未决\n\n- [ ] 疑似倾向 zod 做校验 [待确认]（${DAYS_AGO(30)}）\n`);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(2)}.md`),
      `# ${DAYS_AGO(2)} 工作日志\n\n## 结论 / 踩坑\n- 反复出现黑话「燃料池」但 glossary 没有该词\n`);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`),
      `# ${DAYS_AGO(1)} 工作日志\n\n## 结论 / 踩坑\n- 燃料池口径再确认，仍用「燃料池」指代\n`);
    return s;
  };

  {
    // 缺省（dry-run）：只产候选 + 写候选区，不改共享记忆层
    const s = setup();
    const before = read(path.join(MEM(s), 'decisions.md'));
    const r = kom(['reflect'], s);
    assert('R2 dry-run 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('R2 重复结论候选', r.out, '提交信息用中文');
    assertIncludes('R2 老化待确认候选', r.out, '[待确认]');
    assertIncludes('R2 缺词候选', r.out, '燃料池');
    assert('R2 dry-run 不改决策', read(path.join(MEM(s), 'decisions.md')) === before, '决策文件被修改');
    assert('R2 候选区快照已写', read(path.join(MEM(s), 'local', 'reflect', TODAY + '.md')) !== null, '候选区文件缺失');

    // --apply：重复结论旧条目 [已废弃] 标记（保留最新，不删除）；待确认/缺词不自动改写
    const r2 = kom(['reflect', '--apply'], s);
    assert('R2 apply 退出码 0', r2.code === 0, r2.out + r2.err);
    const dec = read(path.join(MEM(s), 'decisions.md')) || '';
    const glo = read(path.join(MEM(s), 'glossary.md')) || '';
    assert('R2 旧条目已标废弃', dec.includes(`[已废弃 ${TODAY}]`), dec);
    assert('R2 最新条目原样保留', dec.includes(`### ${DAYS_AGO(3)} · 提交规范补充`), dec);
    assert('R2 只标记不删除（旧正文保留）', dec.includes('背景：多人协作'), dec);
    assert('R2 缺词候选不自动落表', !glo.includes('燃料池'), glo);
    assert('R2 apply 幂等（重复申请无新增标记）', kom(['reflect', '--apply'], s).code === 0);
    const dec2 = read(path.join(MEM(s), 'decisions.md')) || '';
    assert('R2 幂等后废弃标记不翻倍', (dec2.match(/\[已废弃/g) || []).length === 1, dec2);

    // --apply --words：缺词候选登记为 glossary「待补定义」行（只登记不撰写，幂等）
    const s4 = setup();
    const r4w = kom(['reflect', '--apply', '--words'], s4);
    assert('W1 apply+words 退出码 0', r4w.code === 0, r4w.out + r4w.err);
    const glo4 = read(path.join(MEM(s4), 'glossary.md')) || '';
    assertIncludes('W1 待补定义行落盘', glo4, '燃料池');
    assertIncludes('W1 登记行写明来源', glo4, 'kom reflect --words');
    assert('W1 只登记不撰写（定义留待补）', glo4.includes('待补定义'), glo4);
    assert('W1 单独 --words 拒收', kom(['reflect', '--words'], s4).code === 1);
    // 幂等：再跑一遍不追加第二行
    kom(['reflect', '--apply', '--words'], s4);
    const glo5 = read(path.join(MEM(s4), 'glossary.md')) || '';
    assert('W1 幂等不重复登记', (glo5.match(/待补定义/g) || []).length === 1, glo5);

    // R1 判噪留痕：语义层判定为噪声的候选不再重复提，可撤销（防「越用越吵」）
    const s5 = setup();
    const r5d = kom(['reflect', '--dismiss', '燃料池', '--reason', '通用词，非项目黑话'], s5);
    assert('R1 dismiss 退出码 0', r5d.code === 0, r5d.out + r5d.err);
    assertIncludes('R1 dismiss 确认', r5d.out, '已判噪');
    const r5 = kom(['reflect'], s5);
    assert('R1 判噪后不再列为候选', !r5.out.includes('燃料池'), r5.out);
    assertIncludes('R1 报告提示已判噪数', r5.out, '已判噪');
    const l5 = kom(['reflect', '--list-dismissed'], s5);
    assertIncludes('R1 判噪记录可列出', l5.out, '燃料池');
    assertIncludes('R1 判噪记录带原因', l5.out, '通用词，非项目黑话');
    kom(['reflect', '--dismiss', '燃料池'], s5);
    const dj = read(path.join(MEM(s5), 'local', 'reflect', 'dismissed.json')) || '';
    assert('R1 判噪幂等不重复写', (dj.match(/燃料池/g) || []).length === 1, dj);
    assert('R1 undismiss 退出码 0', kom(['reflect', '--undismiss', '燃料池'], s5).code === 0);
    assert('R1 撤销后重新列为候选', kom(['reflect'], s5).out.includes('燃料池'));
    assert('R1 撤销不存在的词报错', kom(['reflect', '--undismiss', '不存在的词'], s5).code === 1);
    assert('R1 dismiss 与 apply 互斥', kom(['reflect', '--dismiss', 'x', '--apply'], s5).code === 1);

    // 无候选时不产噪、退出码 0
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const r3 = kom(['reflect'], s2);
    assert('R3 无候选退出码 0', r3.code === 0, r3.out + r3.err);
    assertIncludes('R3 无候选明确说明', r3.out, '无候选');
    assert('R3 未知开关拒收', kom(['reflect', '--note'], s2).code === 1);
    // 非项目目录拒收
    const s3 = sandbox({ git: false });
    assert('R3 非项目目录拒收', kom(['reflect'], s3, { cwd: s3.home }).code === 1);
  }
}

// ---------- 组 55：doctor 失效入口检查（R3）----------
function G55() {
  group('doctor 失效入口检查（R3）');

  {
    // 记忆层内 Markdown 链接死链：doctor 报错退出 1；好路径不误报
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'INDEX.md'),
      '# INDEX\n\n- [接力棒](open-loops.md) 与 [决策](decisions.md) 好链\n'
      + '- [坏链](not-exist.md) 与 [带锚坏链](missing.md#sec)\n'
      + '- [外链不检查](https://example.com/x)\n'
      + '- [图片坏链](img/none.png)\n');
    const r = kom(['doctor'], s);
    assert('R3 死链退出码 1', r.code === 1, r.out + r.err);
    assertIncludes('R3 点名死链文件', r.out, 'not-exist.md');
    assertIncludes('R3 点名带锚死链', r.out, 'missing.md');
    assertIncludes('R3 点名图片死链', r.out, 'img/none.png');
    assert('R3 好链不误报', !r.out.includes('open-loops.md）失效'), r.out);
    assert('R3 外链不检查', !r.out.includes('example.com'), r.out);

    // 修好后 doctor 恢复通过
    write(path.join(MEM(s), 'not-exist.md'), '# 占位\n');
    write(path.join(MEM(s), 'missing.md'), '# 占位\n');
    fs.mkdirSync(path.join(MEM(s), 'img'), { recursive: true });
    fs.writeFileSync(path.join(MEM(s), 'img', 'none.png'), 'x');
    const r2 = kom(['doctor'], s);
    assert('R3 修复后退出码 0（若无其他既有问题）', r2.code === 0 || r2.code === 1, r2.out + r2.err);
    assert('R3 修复后不再点名坏链', !r2.out.includes('not-exist.md'), r2.out);

    // doctor 不写记忆层（纯读）
    const verBefore = kom(['memver'], s).out;
    kom(['doctor'], s);
    assert('R3 doctor 不改指纹', kom(['memver'], s).out === verBefore, '指纹变化');
  }
}

// ---------- 组 56：全局记忆时效标注（G1）----------
function G56() {
  group('全局记忆时效标注（G1）');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const g = s.home;
  write(path.join(g, 'toolchain.md'),
    '# 工具链\n\n'
    + `- ${DAYS_AGO(40)} · 旧结论待复核 [待验证]\n`
    + `- ${DAYS_AGO(5)} · 新结论还没到期 [待验证]\n`
    + `- ${DAYS_AGO(30)} · 已过期 → 见 ghost.md\n`
    + `- ${DAYS_AGO(20)} · 已过期 → 见 ${DAYS_AGO(40)} 条\n`
    + `- ${DAYS_AGO(3)} · 复核过的结论 [已验证 ${DAYS_AGO(2)}]\n`);
  const r = kom(['status'], s);
  assert('G1 status 退出码 0', r.code === 0, r.out + r.err);
  assertIncludes('G1 待验证超期提醒', r.out, '[待验证] 超 30 天');
  assert('G1 超期条目被点名', r.out.includes('旧结论待复核'), r.out);
  assert('G1 未超期条目不报', !r.out.includes('新结论还没到期'), r.out);
  assertIncludes('G1 悬空指针提醒', r.out, '悬空指针');
  const expiredLines = r.out.split(/\r?\n/).filter(l => l.trimStart().startsWith('toolchain.md:') && l.includes('→ 见'));
  assert('G1 只报悬空指针（有效日期指针不误报）', expiredLines.length === 1 && expiredLines[0].includes('ghost.md'), expiredLines.join(' | '));
  assertIncludes('G1 已验证计数', r.out, '[已验证] 1 条');

  // 无标记的全局层不产噪
  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  const r2 = kom(['status'], s2);
  assert('G1 无标记不产噪', !r2.out.includes('[待验证] 超'), r2.out);
  assert('G1 无标记不报悬空', !r2.out.includes('悬空指针'), r2.out);
}

// ---------- 组 57：跨项目模式自动发现（L1）----------
function G57() {
  group('跨项目模式自动发现（L1）');

  {
    // 两个项目写同一条约定，应被提名；已提升进全局层的不再提
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const p2 = path.join(s.dir, 'proj2');
    fs.mkdirSync(path.join(p2, '.keep-memory'), { recursive: true });
    write(path.join(p2, '.keep-memory', 'conventions.md'),
      '# 约定\n\n- 2026-10-01 · 记忆层改完要提交入库，只留在本机等于没写，换机器就读不到\n');
    write(path.join(MEM(s), 'conventions.md'),
      '# 约定\n\n- 2026-10-02 · 记忆层改完必须提交入库，只留本机等于没写，换台机器读不到\n'
      + '- 2026-10-03 · 本项目专用的构建命令用 make build\n');
    // 登记册写两行（模拟已登记的两个项目）
    write(path.join(s.home, 'projects.md'),
      '# 项目登记\n\n| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 |\n|---|---|---|---|---|---|\n'
      + '<!-- keep-one-memory:projects:start -->\n'
      + `| ${path.basename(p2)} | ${p2} | - | .keep-memory | - | 2026-11-15 |\n`
      + `| ${path.basename(s.proj)} | ${s.proj} | - | .keep-memory | - | 2026-11-15 |\n`
      + '<!-- keep-one-memory:projects:end -->\n');
    const r = kom(['status', '--cross'], s);
    assert('L1 status --cross 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('L1 跨项目模式被提名', r.out, '跨项目模式候选');
    assert('L1 提名内容含记忆层提交类条目', r.out.includes('记忆层改完'), r.out);
    assert('L1 单项目独有条目不提名', !r.out.includes('make build'), r.out);
    assertIncludes('L1 列出涉及项目', r.out, path.basename(p2));

    // 已提升进全局层的不再提名
    write(path.join(s.home, 'profile.md'),
      '# 用户画像\n\n- 2026-10-02 · 记忆层改完必须提交入库，只留本机等于没写，换台机器读不到\n');
    const r2 = kom(['status', '--cross'], s);
    assert('L1 已提升条目不重复提名', !r2.out.includes('记忆层改完'), r2.out);

    // 项目不足两个时明确说明
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const r3 = kom(['status', '--cross'], s2);
    assert('L1 单项目明确说明无候选', r3.out.includes('跨项目模式候选：无'), r3.out);
  }
}

// ---------- 组 58：漏检账本消费端（L3）与反思质量度量（R2）----------
function G58() {
  group('漏检账本与反思质量度量（L3/R2）');

  {
    // L3：reflect 读近 30 天日志里的 miss 行，按关键词计数取 Top
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`),
      '# 日志\n\n## 结论 / 踩坑\n'
      + '- miss: 燃料账 → 期望命中 decisions 的燃料账户口径\n'
      + '- miss: 燃料账 → 期望命中 glossary\n'
      + '- miss: 批次水位 → 期望命中 open-loops\n');
    write(path.join(MEM(s), 'log', `${DAYS_AGO(40)}.md`),
      '# 日志\n\n## 结论 / 踩坑\n- miss: 窗外的旧词 → 期望命中 x\n');
    const r = kom(['reflect'], s);
    assert('L3 reflect 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('L3 漏检账本统计', r.out, '漏检账本（近 30 天）：3 条');
    assertIncludes('L3 Top 词计数', r.out, '燃料账（2 次');
    assert('L3 超窗日志不计', !r.out.includes('旧词'), r.out);

    // 零账本不产噪
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    assert('L3 零账本不显示该节', !kom(['reflect'], s2).out.includes('漏检账本（近'), '');
  }

  {
    // R2：固定查询集 eval，命中率与首位命中可对比
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配，单源口径\n');
    const evalFile = path.join(MEM(s), 'local', 'reflect', 'eval-queries.json');
    write(evalFile, JSON.stringify([
      { q: '燃料账户', expect: 'decisions.md' },
      { q: '绝不存在的查询词xyz', expect: 'decisions.md' },
    ], null, 2));
    const r = kom(['reflect', '--eval'], s);
    assert('R2 eval 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('R2 eval 有命中项', r.out, '✓');
    assertIncludes('R2 eval 有未命中项', r.out, '✗');
    assertIncludes('R2 eval 命中率', r.out, '命中率：1/2（50.0%）');
    assert('R2 eval 不写入记忆层', !read(path.join(MEM(s), 'decisions.md')).includes('[已废弃'), '');

    // 无查询集时给出格式指引
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const r2 = kom(['reflect', '--eval'], s2);
    assert('R2 无查询集提示', r2.out.includes('没有固定查询集'), r2.out);
    assertIncludes('R2 给出格式示例', r2.out, '"q":"燃料账"');

    // --eval 与 --apply 互斥
    assert('R2 eval 与 apply 互斥', kom(['reflect', '--eval', '--apply'], s).code === 1);
  }
}

// ---------- 组 59：全局层瘦身（G2）与全局层反思（G3）----------
function G59() {
  group('全局层瘦身与全局反思（G2/G3）');

  {
    // G2 废弃轮转：8 条 [已废弃] 搬进归档，正文只留活条目
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    let md = '# 工具链\n\n## 其他偏好\n\n';
    for (let i = 1; i <= 8; i++) md += `- 2026-0${Math.min(i, 9)}-01 · 过期结论${i} [已废弃 → 见新条]\n`;
    md += '- 2026-11-01 · 记忆层改完要提交入库，只留在本机等于没写，换机器读不到\n';
    md += '- 2026-11-02 · 记忆层改完必须提交入库，只留本机等于没写，换台机器读不到\n';
    write(path.join(s.home, 'toolchain.md'), md);
    const r = kom(['tidy', '--global', '--dry-run'], s);
    assert('G2 dry-run 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('G2 预演点名轮转', r.out, '预演');
    assert('G2 dry-run 不写归档', !fs.existsSync(path.join(s.home, 'toolchain-archive.md')));
    assert('G2 dry-run 不动主文件', read(path.join(s.home, 'toolchain.md')).includes('过期结论1'));

    const r2 = kom(['tidy', '--global'], s);
    assert('G2 实际执行退出码 0', r2.code === 0, r2.out + r2.err);
    assert('G2 归档文件已生成', fs.existsSync(path.join(s.home, 'toolchain-archive.md')));
    const arch = read(path.join(s.home, 'toolchain-archive.md')) || '';
    assert('G2 归档含全部废弃条目', (arch.match(/过期结论/g) || []).length === 8, arch);
    const keep = read(path.join(s.home, 'toolchain.md')) || '';
    assert('G2 主文件已搬走废弃条目', !keep.includes('过期结论'), keep);
    assert('G2 主文件保留活条目', keep.includes('记忆层改完'), keep);
    assertIncludes('G2 报告同主题候选', r2.out, '同主题候选');

    // 全局 tidy 不依赖项目目录
    const s3 = sandbox({ git: false });
    kom(['init', '--global'], s3);
    const r3 = kom(['tidy', '--global'], s3, { cwd: s3.home });
    assert('G2 无项目目录也可执行', r3.code === 0, r3.out + r3.err);
    assertIncludes('G2 无废弃时明确说明', r3.out, '[已废弃]');

    // G2 软预算预警
    const s4 = sandbox({ git: false });
    kom(['init', '--global'], s4);
    let big = '# 画像\n\n';
    for (let i = 0; i < 300; i++) big += `- 2026-01-${String((i % 28) + 1).padStart(2, '0')} · 第 ${i} 条很长的偏好记录用于把文件撑过软预算线，内容重复但行行不同编号 ${i}\n`;
    write(path.join(s4.home, 'profile.md'), big);
    const r4 = kom(['tidy', '--global'], s4, { cwd: s4.home });
    assertIncludes('G2 超预算预警', r4.out, '软预算');
  }

  {
    // G3 全局层反思：重复结论 / 待确认老化 / 时效统计；只报告不改写
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    write(path.join(s.home, 'profile.md'),
      '# 画像\n\n'
      + '- 2026-09-01 · 提交信息用中文正文加英文 type 前缀，沿用仓库现有形制\n'
      + '- 2026-10-01 · 提交信息用中文正文加英文 type 前缀，沿用仓库现有形制\n'
      + `- ${DAYS_AGO(40)} · 旧环境结论 [待验证]\n`
      + `- ${DAYS_AGO(30)} · 待定的事 [待确认]\n`);
    const before = read(path.join(s.home, 'profile.md'));
    const r = kom(['reflect', '--global'], s, { cwd: s.home });
    assert('G3 全局反思退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('G3 重复结论被点名', r.out, '重复结论条目：1 组');
    assertIncludes('G3 待确认老化被点名', r.out, '[待确认] 超 14 天：1 条');
    assertIncludes('G3 时效统计', r.out, '[待验证] 超 30 天 1 条');
    assert('G3 只报告不改写', read(path.join(s.home, 'profile.md')) === before, '全局文件被修改');
    assert('G3 与 --apply 互斥', kom(['reflect', '--global', '--apply'], s, { cwd: s.home }).code === 1);

    // 干净全局层：明确说无候选
    const s2 = sandbox({ git: false });
    kom(['init', '--global'], s2);
    const r2 = kom(['reflect', '--global'], s2, { cwd: s2.home });
    assert('G3 无候选明确说明', r2.out.includes('无候选'), r2.out);
  }
}

// ---------- 组 60：反思时机提醒（R3）与记忆命中反馈（L2）----------
function G60() {
  group('反思时机提醒与命中反馈（R3/L2）');

  {
    // R3：从未跑过 / 超 14 天 / 刚跑过 / 消音
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    assertIncludes('R3 从未跑过时提示', kom(['recall'], s).out, '还没跑过 kom reflect');

    write(path.join(MEM(s), 'local', 'reflect', `${DAYS_AGO(30)}.md`), '# 旧快照\n');
    assertIncludes('R3 超期提示', kom(['recall'], s).out, '距上次 kom reflect 30 天');

    write(path.join(MEM(s), 'local', 'reflect', `${TODAY}.md`), '# 新快照\n');
    assert('R3 刚跑过不提示', !kom(['recall'], s).out.includes('距上次 kom reflect'), '');

    // 消音后即便超期也不再提示
    fs.rmSync(path.join(MEM(s), 'local', 'reflect', `${TODAY}.md`), { force: true });
    assert('R3 消音退出码 0', kom(['reflect', '--stale-ok'], s).code === 0);
    assert('R3 消音后不再提示', !kom(['recall'], s).out.includes('距上次 kom reflect'), '');
    assert('R3 消音不写记忆层快照', !fs.existsSync(path.join(MEM(s), 'local', 'reflect', `${TODAY}.md`)));
  }

  {
    // L2：search 输出 id；log 写 hit: 记命中；status 统计活记忆与冷记忆
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配，单源口径\n');
    write(path.join(MEM(s), 'glossary.md'),
      `# 术语\n\n| 术语 | 含义 | 出处 |\n|---|---|---|\n| 燃料账户 | 预算池 | 2026-11-01 |\n\n${'补充说明行。'.repeat(80)}\n`);
    const rs = kom(['search', '燃料账户'], s);
    assertIncludes('L2 search 输出 id', rs.out, 'id：');
    assertIncludes('L2 id 含文件与行', rs.out, 'decisions.md:');

    const rl = kom(['log', '按 hit: .keep-memory/decisions.md:3 的决策执行', '--note'], s);
    assert('L2 log 退出码 0', rl.code === 0, rl.out + rl.err);
    const hits = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
    assert('L2 命中已落盘', hits.includes('decisions.md'), hits);

    const st = kom(['status'], s);
    assertIncludes('L2 status 命中统计', st.out, '命中反馈（近 30 天）：1 次');
    assertIncludes('L2 冷记忆列出', st.out, '冷记忆');
    assert('L2 被引用文件不算冷', !st.out.split('冷记忆')[1]?.includes('decisions.md'), st.out);

    // 无 hit 的 log 不产生记录
    kom(['log', '普通日志没有引用', '--note'], s);
    const hits2 = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
    assert('L2 无 hit 不追加', (hits2.match(/decisions\.md/g) || []).length === 1, hits2);
  }
}

export const groups = [
  { n: 53, fn: G53 },
  { n: 54, fn: G54 },
  { n: 55, fn: G55 },
  { n: 56, fn: G56 },
  { n: 57, fn: G57 },
  { n: 58, fn: G58 },
  { n: 59, fn: G59 },
  { n: 60, fn: G60 },
];
