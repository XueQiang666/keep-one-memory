// groups-p.mjs — 召回质量（RQ）：别名纪律（组 107）；RQ-2 的零命中降级（组 108）开工后加在同一文件
// 卡片：.scratch/archive/2026-11-18-03-recall-quality-backlog.md
// 设计：docs/plan/2026-11-18-recall-quality-design.md
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

// 覆盖行解析：三个文件各自的 { hit, total }
function cov(out) {
  const m = String(out).match(/别名覆盖：decisions (\d+)\/(\d+) · conventions (\d+)\/(\d+) · glossary (\d+)\/(\d+)/);
  if (!m) return null;
  const n = m.slice(1).map(Number);
  const at = (i) => ({ hit: n[i], total: n[i + 1] });
  return { decisions: at(0), conventions: at(2), glossary: at(4) };
}

// ADR-lite 条目：extra 用来挂「别名：」续行或错误写法
const ADR = (title, extra = '') => `# 决策记录\n\n### ${title}\n\n- 背景：燃料按卷分配\n- 决定：单源在 FuelBudget\n- 出处：批次日讨论\n${extra}`;

function freshSandbox() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function G107() {
  group('RQ-1 别名纪律：可检索 / 可转存 / 可观测');

  {
    // ① ADR 形态：缩进续行并入父 unit，别名查到的是同一条结论而不是独立碎片
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), ADR('2026-11-18 · 燃料账口径', '  别名：燃料账户、fuel-acct\n'));
    const r = kom(['search', '燃料账户'], s);
    assert('A1 别名命中父条目', r.code === 0 && r.out.includes('decisions.md'), r.out + r.err);
    assertIncludes('A1 展示父条目正文', r.out, '单源在 FuelBudget');
    const first = (r.out.match(/^\d+\. (.+)$/m) || [])[1] || '';
    assert('A1 别名命中即第一条', first.includes('decisions.md'), r.out);
    assertIncludes('A1 代号别名同样命中', kom(['search', 'fuel-acct'], s).out, 'decisions.md');
  }

  {
    // ①b 列表形态（conventions 的真实结构）：依据是 markdown.mjs 的 list 分支，与 ADR 分支是两段代码
    const s = freshSandbox();
    write(path.join(MEM(s), 'conventions.md'),
      '# 项目约定\n\n## 提交 / 分支\n\n- 2026-11-18 · 提交信息中文 · 出处：团队约定\n  别名：commit message、分支前缀\n');
    assertIncludes('A1b 列表续行别名可检索', kom(['search', '分支前缀'], s).out, 'conventions.md');
    const c = cov(kom(['status', '--metrics'], s).out);
    assert('A1b 列表续行计入覆盖', c && c.conventions.hit === 1 && c.conventions.total === 1, JSON.stringify(c));
  }

  {
    // ①c 表格形态（glossary）：没有续行语法，标记落单元格；表头是列名，不进分母
    const s = freshSandbox();
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n| MT 卡 | 本项目中指月卡〔别名：月卡、MTcard〕 | 2026-09-10 |\n');
    assertIncludes('A1c 单元格别名可检索', kom(['search', 'MTcard'], s).out, 'glossary.md');
    const c = cov(kom(['status', '--metrics'], s).out);
    assert('A1c 单元格标记计入且表头不进分母', c && c.glossary.hit === 1 && c.glossary.total === 1, JSON.stringify(c));
  }

  {
    // ② tidy 只搬不删：别名行随父条目转存，归档后仍可检索
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), ADR('2026-11-18 · 旧口径 [已废弃 → 见 2026-11-19 条目]', '  别名：旧口径、old-caliber\n'));
    const t = kom(['tidy'], s);
    assert('A2 tidy 退出 0', t.code === 0, t.out + t.err);
    assertIncludes('A2 归档保留别名行', read(path.join(MEM(s), 'decisions-archive.md')) || '', '别名：旧口径、old-caliber');
    assertIncludes('A2 归档后别名仍可检索', kom(['search', 'old-caliber'], s).out, 'decisions-archive.md');
  }

  {
    // ③ 口径能识别错误写法：同级 `- 别名：` 不并入父条目，因此不计入覆盖。
    // 对照组是同一位置写成缩进续行——只有形态变了，分子必须从 0 变 1。
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), ADR('2026-11-18 · 甲', '- 别名：乙丙丁\n'));
    const c = cov(kom(['status', '--metrics'], s).out);
    assert('A3 同级列表项不计入', c && c.decisions.hit === 0 && c.decisions.total > 0, JSON.stringify(c));
    write(path.join(MEM(s), 'decisions.md'), ADR('2026-11-18 · 甲', '  别名：乙丙丁\n'));
    const c2 = cov(kom(['status', '--metrics'], s).out);
    assert('A3 同一位置改缩进即计入（只差形态）', c2 && c2.decisions.hit === 1 && c2.decisions.total === c.decisions.total, JSON.stringify(c2));
  }

  {
    // ④ 模板占位不算覆盖；分母照样算得出来（空文件显示 0/0，不硬凑分母）
    const s = freshSandbox();
    const out = kom(['status', '--metrics'], s).out;
    const c = cov(out);
    assert('A4 三文件覆盖齐备', !!c, out);
    assert('A4 decisions / glossary 分母可算', c && c.decisions.total === 1 && c.glossary.total === 1, JSON.stringify(c));
    assert('A4 模板 conventions 只有分区标题 → 0/0', c && c.conventions.total === 0, JSON.stringify(c));
    assert('A4 模板占位不计入分子', c && c.decisions.hit === 0 && c.conventions.hit === 0 && c.glossary.hit === 0, JSON.stringify(c));
    assertIncludes('A4 零覆盖给提示', out, '别名覆盖为 0');
    write(path.join(MEM(s), 'decisions.md'), ADR('2026-11-18 · 有别名', '  别名：燃料账户、fuel-acct\n'));
    const c2 = cov(kom(['status', '--metrics'], s).out);
    assert('A4 写入后分子上升且分母仍可读', c && c.decisions.hit === 0 && c2 && c2.decisions.hit === 1 && c2.decisions.total > 0,
      JSON.stringify([c, c2]));
  }

  {
    // ⑤ 三个模板各有一行可照抄示例，且形态就是硬约束要求的那种（两空格、非同级列表、不隔空行）
    const dir = path.join(KOM_DIR_FOR_TEST, 'templates', 'project');
    for (const f of ['decisions.md', 'conventions.md']) {
      const md = read(path.join(dir, f)) || '';
      assert(`A5 ${f} 含缩进示例`, /^ {2}别名：/m.test(md), md);
      assert(`A5 ${f} 示例未写成同级列表项`, !/^\s*-\s+别名：/m.test(md), md);
      // 示例与上一行不隔空行——否则照抄后 tidy 会停止随父转存
      const ls = md.split(/\r?\n/);
      const i = ls.findIndex(l => /^ {2}别名：/.test(l));
      assert(`A5 ${f} 示例紧邻上一行（不插空行）`, i > 0 && ls[i - 1].trim() !== '', md);
    }
    // 术语表是表格，没有续行语法，标记只能落在单元格里
    assertIncludes('A5 glossary 示例给出单元格写法', read(path.join(dir, 'glossary.md')) || '', '别名：');
  }

  {
    // ⑥ 纪律写进 capture-rules：三条硬约束 + 必填/选填 + 覆盖范围
    const cr = read(path.join(KOM_DIR_FOR_TEST, 'references', 'capture-rules.md')) || '';
    assertIncludes('A6 含别名一节', cr, '## 条目别名');
    assertIncludes('A6 缩进硬约束', cr, '缩进 2 个空格');
    assertIncludes('A6 不插空行硬约束', cr, '不插空行');
    assertIncludes('A6 必填/选填', cr, '提问式');
    assertIncludes('A6 覆盖范围', cr, '日志、接力棒');
  }
}

// ---------- 组 108：RQ-2 零命中降级 ----------
// 条目最小形态：一个 ADR 标题 + 正文行，正文决定覆盖度落在几组
const ADR_BLOCK = (title, body) => `### ${title}\n\n${body.join('\n')}`;
const DEC_MD = (...blocks) => `# 决策记录\n\n${blocks.join('\n\n')}\n`;

// 降级提示行的公开口径：最高覆盖度 / 总组数
function degrade(out) {
  const m = String(out).match(/已放宽为部分匹配（命中 (\d+)\/(\d+) 组）/);
  return m ? { top: Number(m[1]), total: Number(m[2]) } : null;
}

function G108() {
  group('RQ-2 零命中降级：覆盖度放宽 / 阈值 / 排序 / 记账');

  const FUEL = ADR_BLOCK('2026-11-18 · 燃料账口径', [
    '- 背景：燃料账户按卷分配',
    '- 决定：单源在 FuelBudget',
    '- 出处：批次日讨论',
  ]);

  {
    // ① 三词查询丢一个：AND 整条归零，降级后按 2/3 入列。放宽必须显式标注——
    // 静默放宽比漏检更危险，用户会以为这就是全部命中。
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), DEC_MD(FUEL));
    const r = kom(['search', '燃料', '账户', '谐振腔'], s);
    assert('B1 退出 0', r.code === 0, r.out + r.err);
    assertIncludes('B1 降级后命中父条目', r.out, 'decisions.md');
    const d = degrade(r.out);
    assert('B1 汇总行标注 2/3 组', d && d.top === 2 && d.total === 3, `${JSON.stringify(d)} ${r.out}`);
    assert('B1 汇总行给出入列阈值', r.out.includes('入列阈值 2/3 组'), r.out);

    // ② 每条命中标各自覆盖度；主路径（两词全中）不许带这个标注——否则「部分」二字失去信息
    assertIncludes('B2 每条标 部分匹配 2/3', r.out, '部分匹配 2/3');
    const plain = kom(['search', '燃料', '账户'], s);
    assertIncludes('B2 两词全中仍走主路径', plain.out, 'decisions.md');
    assert('B2 主路径不带部分匹配标注',
      !plain.out.includes('部分匹配') && !plain.out.includes('已放宽'), plain.out);

    // ⑨ 时间过滤照样管着降级轮：放宽不是绕开 --since 的后门
    const later = kom(['search', '燃料', '账户', '谐振腔', '--since', '2030-01-01'], s);
    assert('B9 降级不绕开 --since', later.out.includes('无命中'), later.out);
  }

  {
    // ③ 单词零命中：无组可放宽，零命中即真无——不能顺手放宽成「全库都算部分匹配」
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), DEC_MD(FUEL));
    const one = kom(['search', '谐振腔'], s);
    assert('B3 单词零命中仍无命中', one.out.includes('无命中'), one.out);
    assert('B3 单词不进入降级', !one.out.includes('已放宽') && !one.out.includes('部分匹配'), one.out);
  }

  {
    // ④ 三词全不相关：cov = 0 < 2，降级扫过一遍但不能产噪。文案要区分
    // 「放宽后仍无」与「严格 AND 无」——前者是更强的「记忆里没有」证据。
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), DEC_MD(FUEL));
    const none = kom(['search', '斑马', '鲸鱼', '火山'], s);
    assert('B4 三词全不相关仍零命中', none.out.includes('无命中'), none.out);
    assert('B4 放宽后仍无命中给独立口径',
      none.out.includes('仍无命中') && !degrade(none.out), none.out);
    assert('B4 零命中时也报出阈值', none.out.includes('入列阈值 2/3 组'), none.out);
  }

  {
    // ⑤ 两词不降级：n=2 时 ceil(n/2)=1 等于 OR，含任一常用词的条目会被整批捞回。
    // 冻结负例「离线凭据 灰度闸」正是这种形状（两词都在语料里、但没有一条同时含两词），
    // 降级会把它变成假阳性——这不是题面失效，是精度回归。设计档 §六 的预案即「仅在 n≥3 时降级」。
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), DEC_MD(FUEL));
    const two = kom(['search', '燃料', '谐振腔'], s);
    assert('B5 两词不全中不降级', two.out.includes('无命中') && !two.out.includes('已放宽'), two.out);
    // 同一个词写两遍不能凑出「三组」的放宽资格（组先按表述去重）
    const dup = kom(['search', '燃料', '燃料', '谐振腔'], s);
    assert('B5b 重复词不凑出放宽资格', dup.out.includes('无命中') && !dup.out.includes('已放宽'), dup.out);
  }

  {
    // ⑥ 排序：cov 插在 titleHits 之前，覆盖度高的排前面。
    // 夹具刻意让两个键打架——首条（标题含「燃料 批次」）titleHits=2 但只覆盖 2/4，
    // 次条「甲」标题一个查询词都不占（titleHits=0）却覆盖 3/4。不比这个，BM25 会顺手把顺序摆对，
    // 断言就变成「排序没坏」而不是「cov 这个键在起作用」（P3 探针实测过这一点）。
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), DEC_MD(
      ADR_BLOCK('2026-11-18 · 燃料 批次 对账记录', ['- 决定：按周结算']),
      ADR_BLOCK('2026-11-19 · 甲', ['- 决定：燃料账户与批次同源，按卷分配']),
    ));
    const r = kom(['search', '燃料', '账户', '批次', '谐振腔'], s);
    const d = degrade(r.out);
    assert('B6 四词降级按 3/4 标注', d && d.top === 3 && d.total === 4, JSON.stringify(d));
    const titles = [...r.out.matchAll(/^ {3}标题：<kom-memory-data>(.*)<\/kom-memory-data>$/gm)].map(m => JSON.parse(m[1]).text);
    assert('B6 覆盖度高者压过标题命中数',
      titles.length >= 2 && titles[0].includes('甲') && titles[1].includes('对账记录'),
      JSON.stringify(titles));

    // ⑦ 指标记账：degraded 与 cov 是日后裁决「要不要做全局放宽」的唯一数据来源，
    // 只写「命中 2 条」等于什么都没记。刻意再跑一次主路径，用来验证两种行可区分。
    const plain = kom(['search', '燃料', '账户'], s);
    assert('B7 主路径在同沙箱内仍命中', plain.out.includes('decisions.md'), plain.out);
    const raw = read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '';
    const searches = raw.split(/\r?\n/).filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(o => o && o.cmd === 'search');
    const deg = searches.filter(o => o.degraded === true);
    assert('B7 只有降级那次写 degraded', deg.length === 1, JSON.stringify(searches));
    const last = deg[deg.length - 1] || {};
    // metrics 存聚合（最高覆盖度 + 阈值），逐条明细归 presented——分工写死在 metrics.mjs 头注里
    assert('B7 聚合口径落账且不塞逐条数组',
      last.covMax === 3 && last.minCov === 2 && last.cov === undefined, JSON.stringify(last));
    const pRows = (read(path.join(MEM(s), 'local', 'reflect', 'presented.jsonl')) || '')
      .split(/\r?\n/).filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(o => o && o.q === '燃料 账户 批次 谐振腔');
    const shownCov = (pRows[pRows.length - 1]?.items || []).map(i => i.cov);
    assert('B7 逐条覆盖度进 presented 明细', shownCov.join(',') === '3,2', JSON.stringify(shownCov));
    assert('B7 主路径行不带 degraded 字段',
      searches.filter(o => o.degraded === undefined).length === 1, JSON.stringify(searches));
  }

  {
    // ⑧ 降级复用扩展词（设计档 §4.3）：只在 glossary 短写法里存在的措辞，若降级轮退回原词就一条也捞不到。
    // 夹具把「全称」全部避开：正文只写「燃料账户」「批次结算」，查询用的是加了限定的
    // 「燃料账户口径」「批次结算周期」——扩展前两轮零命中，第三轮靠备选词才够 2 组。
    const s = freshSandbox();
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n'
      + '| 燃料账户 | 燃料配额的记账口径 | 2026-11-18 |\n| 批次结算 | 按批次轧账 | 2026-11-18 |\n');
    write(path.join(MEM(s), 'decisions.md'), DEC_MD(
      ADR_BLOCK('2026-11-18 · 结算口径', ['- 决定：燃料账户按卷分配，批次结算按周出账']),
    ));
    const r = kom(['search', '燃料账户口径', '批次结算周期', '谐振腔'], s);
    assertIncludes('B8 靠备选词的降级仍能命中', r.out, 'decisions.md');
    assertIncludes('B8 标注扩展来源', r.out, 'glossary 扩展');
    const d = degrade(r.out);
    assert('B8 覆盖度按备选组算 2/3', d && d.top === 2 && d.total === 3, `${JSON.stringify(d)} ${r.out}`);
  }

  {
    // ⑩ 度量不吃降级（设计档 §4.7）：eval / replay / bench 量的是严格 AND 的引擎。
    // 若混进放宽，「放宽后捞到」会被记成「已修复」，跨版本分数也不再可比。
    // 同一查询用两种口子跑：用户侧必须降级命中，eval 必须仍记未命中。
    const s = freshSandbox();
    write(path.join(MEM(s), 'decisions.md'), DEC_MD(FUEL));
    write(path.join(MEM(s), 'local', 'reflect', 'eval-queries.json'),
      JSON.stringify({ schema: 2, cases: [{ q: '燃料 账户 谐振腔', expect: 'decisions.md' }] }));
    assertIncludes('B10 用户侧同一查询会降级', kom(['search', '燃料', '账户', '谐振腔'], s).out, '部分匹配 2/3');
    const ev = kom(['reflect', '--eval'], s);
    assertIncludes('B10 eval 不把降级结果算命中', ev.out, '任务类（主分）：0/1');
  }
}

export const groups = [
  // 组 107：RQ-1 别名纪律 + status 覆盖统计
  { n: 107, fn: G107 },
  // 组 108：RQ-2 零命中降级
  { n: 108, fn: G108 },
];
