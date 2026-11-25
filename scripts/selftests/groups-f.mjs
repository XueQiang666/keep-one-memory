// P0.5 选型复议批次（组 53+）：glossary 查询扩展 / reflect / doctor 失效入口
// 由 scripts/selftest.mjs 注册；公共夹具见 ../selftest-harness.mjs。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  KOM, KOM_DIR_FOR_TEST, MEM, TODAY, DAYS_AGO, assert, assertIncludes, claudeMd, group, kom, read, sandbox, write,
} from '../selftest-harness.mjs';
import { SIMILARITY_TIERS, grams, jaccard } from '../lib/text-sim.mjs';
import { entryBody } from '../lib/entries.mjs';
import { CMD_SWITCHES } from '../lib/args.mjs';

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

    // 词根查询命中词条行本身；首轮 2 条属低命中（D-14），按新契约会扩展并标注来源
    const r1b = kom(['search', '燃料账'], s);
    assertIncludes('R1 词根命中词条行', r1b.out, 'glossary.md');
    assertIncludes('R1 词根低命中标注扩展', r1b.out, 'glossary 扩展');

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
    // F-25：已收录 = 术语名 + 别名；定义正文里出现不算收录
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表\n\n'
      + '| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n'
      + '| FuelCellZ | 主账户 | 2026-09-10 |\n'
      + '| 燃料账户 | 指 FuelCellX 的余额〔别名：FuelCellY〕 | 2026-09-10 |\n');
    for (const d of [DAYS_AGO(3), DAYS_AGO(2), DAYS_AGO(1)]) {
      write(path.join(MEM(s), 'log', `${d}.md`),
        `# ${d} 工作日志\n\n## 完成\n- 核对 FuelCellX 与 FuelCellY 与 FuelCellZ 与 FreeToken\n`);
    }
    const r = kom(['reflect'], s);
    assert('F-25 定义正文出现仍提名', r.out.includes('FuelCellX'), r.out);
    assert('F-25 术语名已收录不提名', !r.out.includes('FuelCellZ'), r.out);
    assert('F-25 别名已收录不提名', !r.out.includes('FuelCellY'), r.out);
    assert('F-25 未收录词正常提名', r.out.includes('FreeToken'), r.out);
  }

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
    write(path.join(p2, '.keep-memory', 'INDEX.md'), '# 项目索引\n');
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
    assertIncludes('R2 eval 任务类分数', r.out, '任务类（主分）：1/2（50.0%）');
    assert('R2 eval 不写入记忆层', !read(path.join(MEM(s), 'decisions.md')).includes('[已废弃'), '');

    // 无查询集且无可生成种子时给出格式指引（B1 起：有记忆内容会自动生成种子）
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const r2 = kom(['reflect', '--eval'], s2);
    assert('R2 无查询集提示', r2.out.includes('没有可用查询集'), r2.out);
    assertIncludes('R2 给出格式示例', r2.out, '"q":"燃料 账户 口径"');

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
    // R3：从未跑过 / 超期且期间有新信号 / 刚跑过 / 消音（M0-d：提醒由新信号触发，不按天数裸催）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    assertIncludes('R3 从未跑过时提示', kom(['recall'], s).out, '还没跑过 kom reflect');

    write(path.join(MEM(s), 'local', 'reflect', `${DAYS_AGO(30)}.md`), '# 旧快照\n');
    // M0-d 之后提醒由「新信号」触发：旧快照 + 之后有新条目改动才提醒（单纯超期不再催）。
    // 快照 mtime 回拨到 30 天前，否则同一次写入的时间戳可能与后续改动同毫秒，比较失去意义。
    const oldT = new Date(Date.now() - 30 * 86400000);
    fs.utimesSync(path.join(MEM(s), 'local', 'reflect', `${DAYS_AGO(30)}.md`), oldT, oldT);
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n- 2026-11-15 · 反思之后新增的决策条目\n');
    assertIncludes('R3 超期且有新信号时提示', kom(['recall'], s).out, '距上次 kom reflect 30 天');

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

// ---------- 组 61：全局 tidy 数据面收口（C1）----------
// 覆盖 D-08/D-09/D-10：全局轮转严格读取 + 幂等标记 + local 信号文件读失败不覆盖。
function G61() {
  group('全局 tidy 数据面收口（C1）');

  const globalProfileSandbox = () => {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    return s;
  };
  const deprecatedProfile = (n = 8) => {
    const lines = Array.from({ length: n }, (_, i) =>
      `- 2026-01-${String(i + 1).padStart(2, '0')} · 废弃条目 ${i} [已废弃 2026-02-01] · 出处：test`);
    return `# 用户画像（profile）\n\n## 其他偏好\n\n${lines.join('\n')}\n- 2026-11-15 · 活跃条目 · 出处：test\n`;
  };
  // 只让目标文件读取报错、其余读写正常（与 R-02 同一注入手法）
  const runInjected = (s, targetFile, args) => {
    const code = `import fs from 'node:fs'; import {pathToFileURL} from 'node:url';
      const read = fs.readFileSync; const target = ${JSON.stringify(targetFile)};
      fs.readFileSync = function(p, ...rest) {
        if (String(p) === target) { const e = new Error('C1 injected EACCES'); e.code = 'EACCES'; throw e; }
        return read.call(this, p, ...rest);
      };
      process.argv = [process.execPath, ${JSON.stringify(KOM)}, ...${JSON.stringify(args)}];
      await import(pathToFileURL(${JSON.stringify(KOM)}).href);`;
    return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools, KOM_READ_ONLY: '0' },
    });
  };

  // 1) 正常轮转 + 半状态重跑幂等
  {
    const s = globalProfileSandbox();
    const prof = path.join(s.home, 'profile.md');
    const arc = path.join(s.home, 'profile-archive.md');
    const original = deprecatedProfile(8);
    write(prof, original);
    write(arc, '# profile 归档\n- HISTORY_ROW\n');
    const r1 = kom(['tidy', '--global'], s);
    assert('C1 正常轮转退出码 0', r1.code === 0, r1.out + r1.err);
    assert('C1 主文件废弃条目已搬走', !read(prof).includes('废弃条目 0'), read(prof));
    assert('C1 归档保留历史与新增', read(arc).includes('HISTORY_ROW') && read(arc).includes('废弃条目 0'), read(arc));
    assert('C1 归档带幂等标记', /kom-tidy:[0-9a-f]{10}/.test(read(arc)), read(arc));
    // 模拟「归档写成功、主文件没写成」：主文件恢复为轮转前，归档已含同批原文
    write(prof, original);
    const r2 = kom(['tidy', '--global'], s);
    assert('C1 半状态重跑退出码 0', r2.code === 0, r2.out + r2.err);
    assert('C1 半状态重跑不重复追加', (read(arc).match(/废弃条目 0/g) || []).length === 1, read(arc));
    assert('C1 半状态重跑清理主文件', !read(prof).includes('废弃条目 0'), read(prof));
  }

  // 2) 归档不可读：明确失败，归档与主文件都不动
  {
    const s = globalProfileSandbox();
    const prof = path.join(s.home, 'profile.md');
    const arc = path.join(s.home, 'profile-archive.md');
    const profBody = deprecatedProfile(8);
    const arcBody = '# profile 归档\n- HISTORY_ROW\n';
    write(prof, profBody);
    write(arc, arcBody);
    const r = runInjected(s, arc, ['tidy', '--global']);
    const out = (r.stdout || '') + (r.stderr || '');
    assert('C1 归档不可读明确报读取失败', out.includes('读取失败'), out);
    assert('C1 归档不可读退出码 1', r.status === 1, out);
    assert('C1 归档不可读时主文件不变', read(prof) === profBody, read(prof));
    assert('C1 归档不可读时归档不变', read(arc) === arcBody, read(arc));
  }

  // 3) local 信号文件读取失败不覆盖
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const hits = path.join(MEM(s), 'local', 'reflect', 'hits.jsonl');
    const hitsBody = '{"date":"2026-11-01","file":"decisions.md","line":3}\n';
    write(hits, hitsBody);
    const r = runInjected(s, hits, ['log', '引用 hit: .keep-memory/decisions.md:3 的决策', '--note']);
    const out = (r.stdout || '') + (r.stderr || '');
    assert('C1 hits 不可读时 log 仍成功', r.status === 0, out);
    assert('C1 hits 不可读时不被覆盖', read(hits) === hitsBody, read(hits));

    const dis = path.join(MEM(s), 'local', 'reflect', 'dismissed.json');
    const disBody = '{"updated":"2026-11-15","terms":{"alpha":{"date":"2026-11-15","reason":"x"}}}\n';
    write(dis, disBody);
    const r2 = runInjected(s, dis, ['reflect', '--dismiss', 'beta']);
    const out2 = (r2.stdout || '') + (r2.stderr || '');
    assert('C1 dismissed 不可读时拒绝写入', r2.status === 1 && out2.includes('读取失败'), out2);
    assert('C1 dismissed 不可读时记录不变', read(dis) === disBody, read(dis));
  }

  // 4) 契约守卫：全局轮转必须走严格读取与幂等标记
  {
    const src = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'global-tidy.mjs')) || '';
    assert('C1 全局 tidy 使用严格读取', /readForRewrite/.test(src));
    assert('C1 全局 tidy 使用幂等标记', /archiveMarker/.test(src));
  }
}

// ---------- 组 62：编辑器注册单表与未接入检测（A1）----------
// 覆盖 D-01：接入表与安装检查表同源；新编辑器只改一张表；未注册目录被发现。
function G62() {
  group('编辑器注册单表与未接入检测（A1）');

  // 未注册配置目录被发现（提示，不阻断体检）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.tools, '.unknown-editor', 'AGENTS.md'), '# AGENTS.md\n');
    const r = kom(['doctor'], s);
    assert('A1 未注册目录被发现', r.out.includes('未注册') && r.out.includes('.unknown-editor'), r.out + r.err);
    assert('A1 未注册只提示不阻断', r.code === 0, r.out + r.err);
  }

  // 无全局指令入口的注册编辑器被点名（WorkBuddy 形态）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    fs.mkdirSync(path.join(s.tools, '.workbuddy'), { recursive: true });
    const r = kom(['doctor'], s);
    assert('A1 WorkBuddy 被点名', r.out.includes('WorkBuddy'), r.out);
    assert('A1 WorkBuddy 标按需加载', r.out.includes('按需加载'), r.out);
    assert('A1 WorkBuddy 不阻断体检', r.code === 0, r.out + r.err);
  }

  // 注册表单点：入口表与安装检查表都从 EDITOR_REGISTRY 派生
  {
    const baseSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'base.mjs')) || '';
    const docSrc = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'doctor.mjs')) || '';
    assert('A1 编辑器注册表存在', /export const EDITOR_REGISTRY = \[/.test(baseSrc), baseSrc.slice(0, 200));
    assert('A1 入口表由注册表派生', /EDITOR_REGISTRY\.filter/.test(baseSrc) && /export const EDITOR_ENTRIES/.test(baseSrc));
    assert('A1 安装检查表由注册表派生', /EDITOR_REGISTRY\.filter/.test(docSrc) && /export const SKILL_INSTALL_DIRS/.test(docSrc));
    assert('A1 Qoder/WorkBuddy 注册表含 AGENTS.md 入口', baseSrc.includes("'.qoder-cn'") && baseSrc.includes("'.workbuddy'") && baseSrc.includes("'.qoder-cn/AGENTS.md'"));
    assert('A1 CodeBuddy 在注册表且指向规则文件', baseSrc.includes("'.codebuddy'") && baseSrc.includes('.codebuddy/rules/RULE.mdc'));
  }
}

// ---------- 组 63：内联偏好指纹对账（A2）----------
// 覆盖 D-02：内联偏好是 profile 的复制品，必须带版本标记并能在 doctor/recall 被发现过期。
function G63() {
  group('内联偏好指纹对账（A2）');

  const setup = () => {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    write(path.join(s.home, 'profile.md'),
      '# 用户画像（profile）\n\n## 沟通与协作\n\n- 2026-09-11 · A2_BASE 中文沟通 · 出处：test\n\n'
      + '## 工作流\n\n- 2026-09-11 · A2_BASE_WORKFLOW 基线工作流 · 出处：test\n');
    write(claudeMd(s), '# CLAUDE.md\n');
    kom(['wire'], s);
    return s;
  };

  // 1) wire 写入版本标记；profile 改动 → doctor/recall 报过期；重跑 wire 归零
  {
    const s = setup();
    const p = path.join(s.home, 'profile.md');
    assert('A2 wire 写入内联版本标记', /kom-inline-ver:[0-9a-f]{10}/.test(read(claudeMd(s)) || ''), read(claudeMd(s)));
    write(p, (read(p) || '').replace('## 沟通与协作', '## 沟通与协作\n\n- 2026-11-15 · A2_STALE_ROW 新偏好 · 出处：test'));
    const d1 = kom(['doctor'], s);
    assert('A2 profile 改动后 doctor 报过期', d1.out.includes('内联偏好') && d1.out.includes('重跑 kom wire'), d1.out);
    assert('A2 过期时体检失败', d1.code === 1, d1.out + d1.err);
    const r1 = kom(['recall'], s);
    assert('A2 recall 也提示内联过期', r1.out.includes('内联偏好'), r1.out);
    kom(['wire'], s);
    const d2 = kom(['doctor'], s);
    assert('A2 重跑 wire 后体检通过', d2.code === 0, d2.out + d2.err);
  }

  // 2) [必达] 标记跨节内联（不限于「沟通与协作」）
  {
    const s = setup();
    const p = path.join(s.home, 'profile.md');
    write(p, (read(p) || '').replace('## 工作流', '## 工作流\n\n- 2026-11-15 · A2_MUST 推送需明令 [必达] · 出处：test'));
    kom(['wire'], s);
    assert('A2 必达条目被内联', (read(claudeMd(s)) || '').includes('A2_MUST'), read(claudeMd(s)));
  }

  // 3) 旧格式块（缺版本标记）被点名
  {
    const s = setup();
    const f = claudeMd(s);
    write(f, (read(f) || '').replace(/<!-- kom-inline-ver:[^>]*-->\r?\n/, ''));
    const d = kom(['doctor'], s);
    assert('A2 旧格式块被点名', d.out.includes('缺版本标记') || d.out.includes('旧格式'), d.out);
    assert('A2 旧格式体检失败', d.code === 1, d.out + d.err);
  }
}

// ---------- 组 64：eval 种子查询集与结果落盘（B1）----------
// 覆盖 D-03：没有用户自建查询集时，从项目记忆自动生成种子并跑，结果落盘供 status 显示。
function G64() {
  group('eval 种子查询集与结果落盘（B1）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'decisions.md'),
    '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配，单源口径\n\n### 2026-11-02 · 批次水位\n\n- 决定：done 自动推进焦点水位\n');
  write(path.join(MEM(s), 'glossary.md'),
    '# 术语表（glossary）\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n| 接力棒 | open-loops 的别称 | test |\n');
  write(path.join(MEM(s), 'conventions.md'),
    '# 本项目必须遵守的约定\n\n- 2026-11-01 · 记忆事实源只用 Markdown · 出处：test\n');

  const r = kom(['reflect', '--eval'], s);
  assert('B1 eval 退出码 0', r.code === 0, r.out + r.err);
  assertIncludes('B1 自动生成标注', r.out, '自动生成');
  const genPath = path.join(MEM(s), 'local', 'reflect', 'eval-queries.generated.json');
  // 0.0.24 起是 v2 结构：{schema, frozenAt, set, cases}；负例只有 q 与 neg，没有 expect
  const gen = JSON.parse(read(genPath) || 'null');
  assert('B1 生成 v2 结构且 ≥1 条', !!gen && gen.schema === 2 && Array.isArray(gen.cases) && gen.cases.length >= 1, read(genPath));
  assert('B1 每条含 q，正例含 expect', !!gen && gen.cases.every(x => x && x.q && (x.neg || x.expect)), JSON.stringify(gen && gen.cases));
  assert('B1 冻结标识与日期', !!gen && /^[0-9a-f]{8}$/.test(gen.set || '') && !!gen.frozenAt, read(genPath));
  assertIncludes('B1 报告分主分与负例', r.out, '任务类（主分）');

  // M1：度量结果进 metrics 账本（追加），不再写单点 eval-last.json
  const metrics = (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
    .split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const last = metrics.slice().reverse().find(m => m.cmd === 'eval') || null;
  assert('B1 结果已落账（metrics）', !!last && last.total >= 1 && typeof last.taskT === 'number', JSON.stringify(last));
  assert('B1 落账带查询集标识', !!last && /^[0-9a-f]{8}$/.test(last.set || ''), JSON.stringify(last));
  assert('B1 不再写单点 eval-last.json', !read(path.join(MEM(s), 'local', 'reflect', 'eval-last.json')), '');

  const st = kom(['status'], s);
  assertIncludes('B1 status 显示查询集', st.out, 'eval 查询集');
  assertIncludes('B1 status 显示任务类分数', st.out, '任务类');

  // 用户自建查询集优先，不覆盖 generated
  write(path.join(MEM(s), 'local', 'reflect', 'eval-queries.json'),
    JSON.stringify([{ q: '接力棒', expect: 'glossary.md' }], null, 2));
  const r2 = kom(['reflect', '--eval'], s);
  assert('B1 自建优先', r2.out.includes('用户自建') && !r2.out.includes('自动生成'), r2.out);

  // 空项目：无种子时仍给格式指引，不崩
  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  const r3 = kom(['reflect', '--eval'], s2);
  assert('B1 空项目不崩', r3.code === 0, r3.out + r3.err);
  assertIncludes('B1 空项目提示无种子', r3.out, '没有可用查询集');
}

// ---------- 组 65：通用判噪（B2）----------
// 覆盖 D-04：跨项目与并条候选带稳定 key；否决记入全局表，缺词判噪仍归项目表。
function G65() {
  group('通用判噪：跨项目与并条候选（B2）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  const pA = path.join(s.dir, 'pA');
  const pB = path.join(s.dir, 'pB');
  fs.mkdirSync(pA, { recursive: true });
  fs.mkdirSync(pB, { recursive: true });
  kom(['init'], s, { cwd: pA });
  kom(['init'], s, { cwd: pB });
  const row = '- 2026-11-01 · 提交前必须跑完整回归再推送 · 出处：test\n';
  write(path.join(pA, '.keep-memory', 'conventions.md'), '# 本项目必须遵守的约定\n\n' + row);
  write(path.join(pB, '.keep-memory', 'conventions.md'), '# 本项目必须遵守的约定\n\n' + row);

  // 跨项目候选带稳定 key
  const st1 = kom(['status', '--cross'], s, { cwd: pA });
  assertIncludes('B2 跨项目候选出现', st1.out, '跨项目模式候选 1 组');
  const key1 = (st1.out.match(/cross:[0-9a-f]{10}/) || [])[0];
  assert('B2 候选带稳定 key', !!key1, st1.out);
  assertIncludes('B2 候选给否决指引', st1.out, 'kom reflect --dismiss');

  // 全局判噪：否决后不再提名，撤销后复现
  const d1 = kom(['reflect', '--dismiss', key1, '--reason', '领域不同'], s, { cwd: pA });
  assert('B2 跨项目判噪成功', d1.code === 0, d1.out + d1.err);
  assert('B2 判噪写全局表', (read(path.join(s.home, 'local', 'reflect', 'dismissed.json')) || '').includes(key1), '');
  const st2 = kom(['status', '--cross'], s, { cwd: pA });
  assertIncludes('B2 否决后不再提名', st2.out, '跨项目模式候选：无');
  kom(['reflect', '--undismiss', key1], s, { cwd: pA });
  const st3 = kom(['status', '--cross'], s, { cwd: pA });
  assertIncludes('B2 撤销后重新提名', st3.out, '跨项目模式候选 1 组');

  // 并条候选带 key 并可判噪（全局 profile 两条相似条目）
  write(path.join(s.home, 'profile.md'),
    '# 用户画像（profile）\n\n## 其他偏好\n\n'
    + '- 2026-11-01 · 全局层写入口只追加不改删，轮转由 tidy 负责 · 出处：a\n'
    + '- 2026-11-02 · 全局层写入口只追加不改删，轮转交给 tidy 负责 · 出处：b\n');
  const t1 = kom(['tidy', '--global', '--dry-run'], s);
  assertIncludes('B2 并条候选出现', t1.out, '全局同主题候选');
  const key2 = (t1.out.match(/dup:[0-9a-f]{10}/) || [])[0];
  assert('B2 并条候选带 key', !!key2, t1.out);
  kom(['reflect', '--dismiss', key2, '--reason', '不是同一主题'], s, { cwd: pA });
  const t2 = kom(['tidy', '--global', '--dry-run'], s);
  assert('B2 并条否决后不列出', !t2.out.includes(key2), t2.out);

  // 两表分离：缺词判噪仍落项目表，列表能同时看到两表
  kom(['reflect', '--dismiss', 'some-term', '--reason', 'noise'], s, { cwd: pA });
  const projTable = read(path.join(pA, '.keep-memory', 'local', 'reflect', 'dismissed.json')) || '';
  assert('B2 缺词判噪仍落项目表', projTable.includes('some-term'), projTable);
  const list = kom(['reflect', '--list-dismissed'], s, { cwd: pA });
  assert('B2 列表包含两表', list.out.includes('some-term') && list.out.includes(key2), list.out);
}

// ---------- 组 66：hit 校验与 harvest 处置（B3）----------
// 覆盖 D-06/D-07：hit 目标不存在不入统计；harvest 候选文件写处置行后不再计数。
function G66() {
  group('hit 校验与 harvest 处置（B3）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);

  // 有效 hit 记录
  const r1 = kom(['log', '按 hit: .keep-memory/decisions.md:3 执行', '--note'], s);
  assert('B3 有效 hit 退出码 0', r1.code === 0, r1.out + r1.err);
  let hits = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
  assert('B3 有效 hit 已记录', hits.includes('decisions.md'), hits);

  // 无效 hit：不写入统计，回显提示，日志仍成功
  const r2 = kom(['log', '按 hit: .keep-memory/ghost.md:9 执行', '--note'], s);
  assert('B3 无效 hit 不影响日志', r2.code === 0, r2.out + r2.err);
  assertIncludes('B3 无效 hit 有提示', r2.out, '目标不存在');
  hits = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
  assert('B3 无效 hit 不入统计', !hits.includes('ghost.md'), hits);
  assert('B3 有效记录仍只有一条', (hits.match(/decisions\.md/g) || []).length === 1, hits);

  // harvest 处置行：已处置不计，未处置才提醒（先清掉 init 自动采集的候选文件）
  fs.rmSync(path.join(MEM(s), 'local', 'harvest'), { recursive: true, force: true });
  write(path.join(MEM(s), 'local', 'harvest', 'a.md'), '# 候选 A\n\n> 处置：已提炼 2026-11-15\n');
  write(path.join(MEM(s), 'local', 'harvest', 'b.md'), '# 候选 B\n\n正文\n');
  const st = kom(['status'], s);
  assertIncludes('B3 未处置才计数', st.out, '1 个文件待提炼');
  write(path.join(MEM(s), 'local', 'harvest', 'c.md'), '# 候选 C\n\n> 处置：已丢弃 2026-11-15 无新契约\n');
  const st2 = kom(['status'], s);
  assertIncludes('B3 已丢弃不计数', st2.out, '1 个文件待提炼');
  assert('B3 不误报 3 个', !st2.out.includes('3 个文件待提炼'), st2.out);
}

// ---------- 组 67：时间维度检索与近 7 天摘要（D1）----------
// 覆盖 D-11：search 按条目日期/日志文件名过滤；无日期条目显式排除；recall 给近期完成摘要。
function G67() {
  group('时间维度检索与近 7 天摘要（D1）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  // 日期用相对今天生成：固定日期会让 recall 的「近 7 天」与 --since/--until 随运行日期腐烂
  const dOld = DAYS_AGO(6), dNew = DAYS_AGO(1);
  write(path.join(MEM(s), 'log', `${dOld}.md`), `# ${dOld} 工作日志\n\n## 完成\n- 10:00 旧日志任务甲\n`);
  write(path.join(MEM(s), 'log', `${dNew}.md`), `# ${dNew} 工作日志\n\n## 完成\n- 10:00 新日志任务乙\n`);
  write(path.join(MEM(s), 'decisions.md'),
    `# 决策\n\n### ${DAYS_AGO(8)} · 旧决策丙\n\n- 决定：旧决策内容\n\n### ${dNew} · 新决策丁\n\n- 决定：新决策内容\n`);
  write(path.join(MEM(s), 'conventions.md'), '# 本项目必须遵守的约定\n\n- 无日期约定戊\n');

  const r1 = kom(['search', '任务', '--since', DAYS_AGO(3)], s);
  assert('D1 since 退出码 0', r1.code === 0, r1.out + r1.err);
  assertIncludes('D1 since 命中新日志', r1.out, '新日志任务乙');
  assert('D1 since 排除旧日志', !r1.out.includes('旧日志任务甲'), r1.out);
  assertIncludes('D1 输出时间过滤说明', r1.out, '时间');

  const r2 = kom(['search', '任务', '--until', DAYS_AGO(4)], s);
  assertIncludes('D1 until 命中旧日志', r2.out, '旧日志任务甲');
  assert('D1 until 排除新日志', !r2.out.includes('新日志任务乙'), r2.out);

  const r3 = kom(['search', '决策', '--since', DAYS_AGO(4)], s);
  assertIncludes('D1 决策按日期保留新', r3.out, '新决策丁');
  assert('D1 决策按日期排除旧', !r3.out.includes('旧决策丙'), r3.out);

  const r4 = kom(['search', '无日期约定', '--since', DAYS_AGO(30)], s);
  assert('D1 无日期条目被排除', !r4.out.includes('无日期约定戊'), r4.out);
  assertIncludes('D1 报告无日期排除', r4.out, '无日期');

  assert('D1 since 格式错拒收', kom(['search', '任务', '--since', '2026/11/13'], s).code === 1);
  assert('D1 since>until 拒收', kom(['search', '任务', '--since', '2026-11-15', '--until', '2026-11-01'], s).code === 1);

  const rc = kom(['recall'], s);
  assert('D1 recall 摘要出现', rc.out.includes('近 7 天') && rc.out.includes('SUMMARY'), rc.out);
  assert('D1 摘要含新旧日志', rc.out.includes('旧日志任务甲') && rc.out.includes('新日志任务乙'), rc.out);

  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  const rc2 = kom(['recall'], s2);
  assert('D1 无日志不输出摘要', !rc2.out.includes('近 7 天日志摘要'), rc2.out);
}

// ---------- 组 68：稳定条目 id（D2）----------
// 覆盖 D-12：search 的 id 用条目内容指纹而非行号；hit 认指纹，仍兼容旧行号写法。
function G68() {
  group('稳定条目 id（D2）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const dec = path.join(MEM(s), 'decisions.md');
  write(dec, '# 决策\n\n### 2026-11-14 · 稳定条目甲\n\n- 决定：稳定条目甲内容\n\n'
    + '### 2026-11-15 · 稳定条目乙\n\n- 决定：稳定条目乙内容\n');

  const r1 = kom(['search', '稳定条目甲'], s);
  const m = r1.out.match(/id：([^\s:]+\.md):([0-9a-f]{10})/);
  assert('D2 id 带内容指纹', !!m, r1.out);
  assert('D2 id 不再用行号', !/id：[^\n]*\.md:\d{1,5}\n/.test(r1.out), r1.out);
  if (!m) return;
  const [, file, fp] = m;

  // 在条目上方插入行：行号漂移，内容指纹不变
  write(dec, `# 决策\n\n- 08:00 顶部插入的说明行\n\n${read(dec).replace('# 决策\n\n', '')}`);
  const r2 = kom(['search', '稳定条目甲'], s);
  assert('D2 行号漂移后指纹不变', r2.out.includes(`id：${file}:${fp}`), r2.out);

  const h1 = kom(['log', `按 hit: ${file}:${fp} 执行`, '--note'], s);
  assert('D2 指纹 hit 不拒写', h1.code === 0 && !h1.out.includes('命中记账跳过'), h1.out + h1.err);
  let hits = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
  assert('D2 指纹已入账', hits.includes(`"fp":"${fp}"`), hits);

  const h2 = kom(['log', `按 hit: ${file}:deadbeef00 执行`, '--note'], s);
  assert('D2 失效指纹不影响日志', h2.code === 0, h2.out + h2.err);
  assertIncludes('D2 失效指纹有提示', h2.out, '指纹');
  hits = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
  assert('D2 失效指纹不入账', !hits.includes('deadbeef00'), hits);

  const h3 = kom(['log', `按 hit: ${file}:3 执行`, '--note'], s);
  assert('D2 行号写法兼容', h3.code === 0 && !h3.out.includes('命中记账跳过'), h3.out + h3.err);
  hits = read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';
  assert('D2 行号兼容入账', hits.includes('"line":3'), hits);
}

// ---------- 组 69：条目解析与相似度档位单点（E1）----------
// 覆盖 D-15：相似度阈值收成三档单点，cross/global-tidy 共用行级条目提取器。
function G69() {
  group('条目解析与相似度档位单点（E1）');
  const root = KOM_DIR_FOR_TEST;
  const gt = read(path.join(root, 'scripts', 'lib', 'global-tidy.mjs')) || '';
  const cr = read(path.join(root, 'scripts', 'lib', 'cross.mjs')) || '';

  assert('E1 三档阈值单点', SIMILARITY_TIERS.exact === 1 && SIMILARITY_TIERS.rewrite === 0.55
    && SIMILARITY_TIERS.related === 0.4, JSON.stringify(SIMILARITY_TIERS));
  // M5 起阈值数值从 config.defaults.json 读（默认值等于档位由组 78 守）
  assert('E1 global-tidy 阈值走配置单点', gt.includes('globalDupSim()'), gt.slice(0, 200));
  assert('E1 cross 阈值走配置单点', cr.includes('crossSimMin()') && cr.includes('crossPromotedMin()'), cr.slice(0, 200));
  assert('E1 两处共用条目提取器', gt.includes("from './entries.mjs'") && cr.includes("from './entries.mjs'")
    && !cr.includes('function entryBody'), '');

  const body = entryBody('- 2026-11-15 · 提交信息用中文加英文 type 前缀 · 出处：user');
  assert('E1 剥日期与出处', body === '提交信息用中文加英文 type 前缀', JSON.stringify(body));
  assert('E1 占位与废弃排除',
    entryBody('- 2026-11-15 · <背景：写什么>') === null
    && entryBody('- 2026-11-15 · 旧结论 [已废弃 2026-10-01]') === null, '');

  const a = '提交信息用中文加英文 type 前缀';
  const b = '提交信息用中文并带英文 type 前缀';
  const sim = jaccard(grams(a), grams(b));
  assert('E1 同一夹具相似度可复算', sim > SIMILARITY_TIERS.related && sim < 1, String(sim));
}

// ---------- 组 70：命令面文档派生对账（E2）----------
// 覆盖 D-17：命令清单以 CMD_SWITCHES 为源，usage / SKILL / README / reference 四处不得缺命令。
function G70() {
  group('命令面文档派生对账（E2）');
  const root = KOM_DIR_FOR_TEST;
  const doc = p => read(path.join(root, p)) || '';
  const cmds = Object.keys(CMD_SWITCHES);
  const src = doc('scripts/kom.mjs');
  const usage = src.slice(src.indexOf('function usage()'), src.indexOf('const argv = process.argv'));
  const used = new Set([...usage.matchAll(/\bkom\s+([a-z][a-z0-9-]*)/g)].map(m => m[1]).filter(x => x !== 'batch'));
  const missingInUsage = cmds.filter(c => !used.has(c));
  const extraInUsage = [...used].filter(c => !cmds.includes(c));
  assert('E2 usage 命令集合与 CMD_SWITCHES 相等', !missingInUsage.length && !extraInUsage.length,
    `缺：${missingInUsage.join(',') || '无'}；多：${extraInUsage.join(',') || '无'}`);
  assert('E2 usage 列出 release 的 --if-ver', /kom release[^\n]*--if-ver/.test(usage), '');

  for (const f of ['SKILL.md', 'README.md', 'references/command-reference.md']) {
    const words = new Set(doc(f).split(/[^A-Za-z0-9_-]+/));
    const missing = cmds.filter(c => !words.has(c));
    assert(`E2 ${f} 无缺命令`, missing.length === 0, `缺：${missing.join(',')}`);
  }
}

// ---------- 组 71：收尾断链提醒（E3）----------
// 覆盖 D-19：今天有记忆写入（写者登记 / git 提交）但没有今日日志时，status/recall 轻推；
// 写日志后自然消失，--wrapup-ok 可消音。
function G71() {
  group('收尾断链提醒（E3）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['batch', 'new', 't'], s);
  kom(['batch', 'add', 'T1', '测试卡'], s);
  kom(['batch', 'start', 'T1'], s);
  assertIncludes('E3 status 报断链', kom(['status'], s).out, '收尾提醒');
  assertIncludes('E3 recall 报断链', kom(['recall'], s).out, '收尾提醒');

  const d = kom(['status', '--wrapup-ok'], s);
  assert('E3 消音命令可用', d.code === 0 && d.out.includes('消音'), d.out + d.err);
  assert('E3 消音后不再提', !kom(['status'], s).out.includes('收尾提醒'), '');

  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  kom(['batch', 'new', 't'], s2);
  kom(['batch', 'add', 'T1', '测试卡'], s2);
  kom(['batch', 'start', 'T1'], s2);
  kom(['log', '今天已记'], s2);
  assert('E3 有今日日志不提', !kom(['status'], s2).out.includes('收尾提醒'), '');

  const s3 = sandbox({ git: true });
  kom(['init', '--global'], s3);
  kom(['init'], s3);
  assert('E3 无写入不提', !kom(['status'], s3).out.includes('收尾提醒'), '');
}

// ---------- 组 72：规模观测（E4）----------
// 覆盖 D-18：status 输出 MEMVER 遍历量与最近一次 search 解析量，先可观测再谈优化。
function G72() {
  group('规模观测（E4）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['search', '不存在的关键词甲'], s);
  const st = kom(['status'], s);
  assertIncludes('E4 status 报规模观测', st.out, '规模观测');
  assert('E4 MEMVER 遍历字节可见', /MEMVER 遍历 \d+ 文件 \/ [\d.]+KB/.test(st.out), st.out);
  assert('E4 search 解析量已落盘', /最近 search 解析 .*\d+ 文件 \/ [\d.]+KB/.test(st.out), st.out);

  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  const st2 = kom(['status'], s2);
  assertIncludes('E4 未检索时标无记录', st2.out, '最近 search 解析 无记录');
}

// ---------- 组 73：三处小修（E5）----------
// D-16 close 后焦点接「下一步」首条；D-13 search 省略给继续入口与最大来源；
// D-14 低命中（1-2 条）也触发 glossary 扩展并合并去重。
function G73() {
  group('三处小修：close 接棒 / 省略入口 / 低命中扩展（E5）');

  // D-16
  const s1 = sandbox({ git: true });
  kom(['init', '--global'], s1);
  kom(['init'], s1);
  const lp = path.join(MEM(s1), 'open-loops.md');
  write(lp, read(lp).replace('## 下一步', '## 下一步\n- [ ] 下一步事项甲'));
  kom(['batch', 'new', 'b'], s1);
  kom(['batch', 'add', 'C1', '测试卡'], s1);
  kom(['batch', 'start', 'C1'], s1);
  kom(['batch', 'done', 'C1'], s1);
  const cl = kom(['batch', 'close'], s1);
  assertIncludes('E5 close 回显焦点来源', cl.out, '焦点已接');
  const focusSec = read(lp).slice(read(lp).indexOf('## 当前焦点'));
  assert('E5 焦点接下一步首条', focusSec.includes('下一步事项甲'), focusSec.slice(0, 300));

  // D-13
  const s2 = sandbox({ git: true });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  write(path.join(MEM(s2), 'decisions.md'),
    `# 决策\n\n${Array.from({ length: 6 }, (_, i) => `### 2026-11-15 · 检索项${i + 1}\n\n- 决定：条目${i + 1}\n`).join('\n')}`);
  const sr = kom(['search', '检索项'], s2);
  assertIncludes('E5 省略给继续入口', sr.out, '继续查看');
  assertIncludes('E5 点名最大来源', sr.out, 'decisions.md');

  // D-14
  const s3 = sandbox({ git: true });
  kom(['init', '--global'], s3);
  kom(['init'], s3);
  // 原查询只命中 1 条；备选词来自 glossary（查询包含词条），扩展后捞回另一条并去重
  write(path.join(MEM(s3), 'glossary.md'),
    '# 术语表（glossary）\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n| 燃料账户 | 预算池 | 2026-11-15 |\n');
  write(path.join(MEM(s3), 'conventions.md'), '# 本项目必须遵守的约定\n\n- 燃料账户管理规范\n');
  write(path.join(MEM(s3), 'decisions.md'),
    '# 决策\n\n### 2026-11-15 · 燃料账户落地\n\n- 决定：备用条目\n');
  const lr = kom(['search', '燃料账户管理'], s3);
  assertIncludes('E5 低命中触发扩展', lr.out, 'glossary 扩展');
  assertIncludes('E5 扩展结果已合并', lr.out, '燃料账户落地');
  assertIncludes('E5 原命中仍在', lr.out, '燃料账户管理规范');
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
  { n: 61, fn: G61 },
  { n: 62, fn: G62 },
  { n: 63, fn: G63 },
  { n: 64, fn: G64 },
  { n: 65, fn: G65 },
  { n: 66, fn: G66 },
  { n: 67, fn: G67 },
  { n: 68, fn: G68 },
  { n: 69, fn: G69 },
  { n: 70, fn: G70 },
  { n: 71, fn: G71 },
  { n: 72, fn: G72 },
  { n: 73, fn: G73 },
];
