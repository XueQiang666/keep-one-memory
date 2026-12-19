// 组 74：M0 观测可信度（0.0.22）——容错解析 / 扫描量不变量 / 开场摘要 / 事件化提醒
// 组 75：M1/M2 指标账与展示账（0.0.23）；组 76：M3 eval 冻结与可证伪（0.0.24）
// 权威文档 docs/plan/2026-11-15-self-reflection-capability-review.md。
// 这四张卡解决的是同一件事：让「没有异常」与「没在检查」在输出上可分。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, TODAY, DAYS_AGO, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function rowsOf(s, name) {
  return (read(path.join(MEM(s), 'local', 'reflect', name)) || '')
    .split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}
const metricsRows = (s) => rowsOf(s, 'metrics.jsonl');
const presentedRows = (s) => rowsOf(s, 'presented.jsonl');

// 回拨目录内 .md 的 mtime（模拟「很久没改动」）；信号区 local/ 不动
function backdate(dir, days, stopAt) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (stopAt && p.startsWith(stopAt)) continue;
    if (e.isDirectory()) { backdate(p, days, stopAt); continue; }
    if (!e.name.endsWith('.md')) continue;
    const t = new Date(Date.now() - days * 86400000);
    fs.utimesSync(p, t, t);
  }
}

function G74() {
  group('M0 观测可信度：容错解析 / 扫描量 / 摘要 / 事件提醒');

  // ---------- M0-a：待验证标记容错 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const g = s.home;
    write(path.join(g, 'toolchain.md'),
      '# 工具链\n\n'
      + `- ${DAYS_AGO(40)} · 旧结论待复核 [待验证]\n`
      + `- ${DAYS_AGO(5)} · 新结论还没到期 [待验证]\n`);
    // 方括号漏写 / 全角括号 / 带冒号都要认；讲「标记用法」的条目不算待验证结论
    write(path.join(g, 'coding-style.md'),
      '# 编码偏好\n\n'
      + `- ${DAYS_AGO(45)} · 首跑待验证（无方括号）\n`
      + `- ${DAYS_AGO(45)} · 【待验证】全角括号\n`
      + `- ${DAYS_AGO(45)} · 待验证：带冒号写法\n`
      + `- ${DAYS_AGO(45)} · 不确定的结论标 [待验证]，一个月后复核\n`
      + `- ${DAYS_AGO(10)} · 未到期结论待验证\n`);
    const r = kom(['status', '--metrics'], s);
    assert('M0-a status 退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('M0-a 基准：[待验证] 超期提醒仍在', r.out, '[待验证] 超 30 天');
    assert('M0-a 无方括号的待验证被识别', r.out.includes('首跑待验证'), r.out);
    assert('M0-a 全角括号的待验证被识别', r.out.includes('全角括号'), r.out);
    assert('M0-a 带冒号的待验证被识别', r.out.includes('带冒号写法'), r.out);
    assert('M0-a 讲标记用法的条目不算待验证', !r.out.includes('不确定的结论标'), r.out);
    assert('M0-a 未到期的待验证不报', !r.out.includes('未到期结论待验证'), r.out);

    // M0-b：全局时效零候选时也要报扫描量（「没超期」与「没扫」可分）
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const r2 = kom(['status', '--metrics'], s2);
    assertIncludes('M0-b 全局零候选报扫描量', r2.out, '全局时效：扫描');
    assert('M0-b 全局扫描量非零', /全局时效：扫描 [1-9]\d* 文件 \/ \d+ 条目/.test(r2.out), r2.out);
    assert('M0-b 零候选不触发提醒文案', !r2.out.includes('[待验证] 超'), r2.out);
  }

  // ---------- M0-b 扫描量 / M0-c 开场摘要 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策\n\n'
      + `### ${DAYS_AGO(14)} · 提交规范\n\n- 决定：提交信息用中文\n\n`
      + `### ${DAYS_AGO(3)} · 提交规范补充\n\n- 决定：提交信息用中文\n`);
    write(path.join(MEM(s), 'open-loops.md'),
      `# 未竟事项\n\n## 悬而未决\n\n- [ ] 疑似倾向 zod 做校验 [待确认]（${DAYS_AGO(30)}）\n`);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(2)}.md`),
      `# ${DAYS_AGO(2)} 工作日志\n\n## 结论 / 踩坑\n- 反复出现黑话「燃料池」但 glossary 没有该词\n`);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`),
      `# ${DAYS_AGO(1)} 工作日志\n\n## 结论 / 踩坑\n- 燃料池口径再确认，仍用「燃料池」指代\n- miss: 燃料池 → 期望命中 glossary 词条\n`);

    const r = kom(['reflect'], s);
    assert('M0-b reflect 退出码 0', r.code === 0, r.out + r.err);
    assert('M0-b 四类检测器都报扫描量',
      /扫描量：重复结论 \d+ 文件\/\d+ 条目 · 老化 \d+ 文件\/\d+ 条目 · 缺词 \d+ 日报\/\d+ 术语 · 漏检近 \d+ 天 \d+ 日报\/\d+ 条 miss/.test(r.out),
      (r.out.split('\n')[2] || '').slice(0, 200));

    // R7-13：冷条目扫描量按实存文件计——删掉一份记忆层文件后不再虚报常量 5 文件
    {
      const s2 = sandbox({ git: true });
      kom(['init', '--global'], s2);
      kom(['init'], s2);
      fs.rmSync(path.join(MEM(s2), 'conventions.md'));
      write(path.join(MEM(s2), 'log', `${TODAY}.md`), '# 日志\n\n- miss: 冷扫描量夹具词 → 期望命中 INDEX.md\n');
      const rc = kom(['reflect'], s2);
      const coldScan = (rc.out.match(/冷条目 (\d+) 文件\/(\d+) 条目/) || [])[1];
      assert('R7-13 冷条目扫描量按实存文件计（缺 conventions.md 报 4）', coldScan === '4',
        (rc.out.split('\n')[2] || '') + ` coldFiles=${coldScan}`);
    }
    const live = r.out.match(/缺词 (\d+) 日报\/(\d+) 术语/);
    assert('M0-b 扫描量真实（有日报有术语）', !!live && Number(live[1]) > 0 && Number(live[2]) > 0, r.out);
    // 每段都要有真数：任一检测器漏统计只会得到 0，这里按段卡住
    const core = r.out.match(/重复结论 (\d+) 文件\/(\d+) 条目 · 老化 (\d+) 文件\/(\d+) 条目/);
    assert('M0-b 重复/老化扫描量为真', !!core && Number(core[1]) > 0 && Number(core[2]) > 0 && Number(core[4]) > 0, r.out);
    const missSeg = r.out.match(/漏检近 \d+ 天 (\d+) 日报\/(\d+) 条 miss/);
    assert('M0-b 漏检扫描量为真', !!missSeg && Number(missSeg[1]) > 0 && Number(missSeg[2]) > 0, r.out);
    assert('M0-b 有候选时仍列候选', r.out.includes('燃料池'), r.out);

    // 零候选：仍报扫描量，且明确写出「零候选 ≠ 零扫描」
    const z = sandbox({ git: true });
    kom(['init', '--global'], z);
    kom(['init'], z);
    const r3 = kom(['reflect'], z);
    assertIncludes('M0-b 零候选也报扫描量', r3.out, '扫描量：重复结论');
    const zero = r3.out.match(/扫描量：重复结论 (\d+) 文件\/(\d+) 条目/);
    assert('M0-b 零候选扫描量非零', !!zero && Number(zero[1]) > 0, r3.out);
    assertIncludes('M0-b 零候选不等于零扫描', r3.out, '零候选 ≠ 零扫描');

    // M0-c：开场必经点能看到日期 / 候选明细 / 扫描量
    const rc = kom(['recall', '--verbose'], s);
    assertIncludes('M0-c recall 显示上次反思', rc.out, '上次反思');
    assert('M0-c 摘要含候选明细与扫描量',
      /上次反思 \d{4}-\d{2}-\d{2}（\d+ 天前）· 候选 \d+（重复 \d+ \/ 老化 \d+ \/ 缺词 \d+ \/ 漏检 \d+） · 扫描 \d+ 文件\/\d+ 条目/.test(rc.out), rc.out);
    const st = kom(['status', '--metrics'], s);
    assertIncludes('M0-c status 同样显示上次反思', st.out, '上次反思');
  }

  // ---------- M0-d：提醒事件化 ----------
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['reflect'], s);
    const snapDir = path.join(MEM(s), 'local', 'reflect');
    const oldSnap = path.join(snapDir, `${DAYS_AGO(20)}.md`);
    fs.renameSync(path.join(snapDir, `${TODAY}.md`), oldSnap);
    // 「20 天前跑过反思，之后记忆层一字未动」：正文回拨到快照之前
    backdate(MEM(s), 25, path.join(MEM(s), 'local'));
    const oldT = new Date(Date.now() - 20 * 86400000);
    fs.utimesSync(oldSnap, oldT, oldT);

    const quiet = kom(['recall', '--verbose'], s);
    assert('M0-d 无新信号不按天数催', !quiet.out.includes('距上次 kom reflect'), quiet.out);
    assertIncludes('M0-d 摘要仍可见（不催不等于不可见）', quiet.out, '上次反思');

    // 新 miss 行 = 强信号：当天也要提醒
    write(path.join(MEM(s), 'log', `${TODAY}.md`),
      `# ${TODAY} 工作日志\n\n## 结论 / 踩坑\n- miss: 燃料池 → 期望命中 glossary 词条\n`);
    const noisy = kom(['recall', '--verbose'], s);
    assertIncludes('M0-d 新 miss 触发提醒', noisy.out, '新增 miss 1 条');

    // 消音仍然有效
    assert('M0-d 消音退出码 0', kom(['reflect', '--stale-ok'], s).code === 0);
    assert('M0-d 消音后不再提醒', !kom(['recall', '--verbose'], s).out.includes('距上次 kom reflect'), '');
  }
}

// ---------- 组 75：M1/M2 指标账本与展示账 ----------
// M1：一次事件一行聚合、追加不覆盖，status 读最后一条（旧 search-stats / eval-last 回退）。
// M2：recall 记会话标记与注入成本，search 记条目级展示；used 只做显式与文件级两档。
function G75() {
  group('M1/M2 指标账本与展示账');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'decisions.md'),
    '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配\n');

  const st0 = kom(['status', '--metrics'], s);
  // RC-08：一条都没有时不再是「近 30 天无记录」这种无归因的零——四层各写 0，并点明为什么是 0
  assertIncludes('M2 基线：复用四层全零', st0.out, '复用信号（近 30 天）：展示 recall 0 次 / search 0 次');
  assertIncludes('M2 基线：零带归因', st0.out, '归因：search 0 次');

  // ---------- M2-a：recall 落账 / 去重 / 只读不写 / 不改指纹 ----------
  const rc = kom(['recall', '--verbose'], s);
  assert('M2 recall 退出码 0', rc.code === 0, rc.out + rc.err);
  assertIncludes('M2 开场引导检索而非翻文件', rc.out, 'kom search <关键词>');
  let pr = presentedRows(s);
  assert('M2 recall 落一行展示账', pr.length === 1 && pr[0].cmd === 'recall', JSON.stringify(pr));
  assert('M2 recall 记了文件与字节',
    !!pr[0] && Array.isArray(pr[0].items) && pr[0].items.some(i => i.f === 'INDEX.md' && i.b > 0) && pr[0].totalB > 0,
    JSON.stringify(pr[0]));
  const mvBefore = kom(['memver'], s).out.trim();
  kom(['recall'], s);
  assert('M2 10 分钟内重复 recall 不灌水', presentedRows(s).length === 1, JSON.stringify(presentedRows(s).map(r => r.ts)));
  kom(['recall'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('M2 只读模式不写展示账', presentedRows(s).length === 1, '');
  assert('M2 recall 不改 MEMVER', kom(['memver'], s).out.trim() === mvBefore, `${mvBefore} → ${kom(['memver'], s).out.trim()}`);

  // ---------- M2-b：search 条目级展示 + M1 聚合 ----------
  kom(['search', '燃料'], s);
  assert('M1 旧 search-stats 不再生成', !read(path.join(MEM(s), 'local', 'reflect', 'search-stats.json')), '');
  pr = presentedRows(s);
  const sr = pr.filter(r => r.cmd === 'search').pop();
  assert('M2 search 落条目级展示账',
    !!sr && sr.items.length >= 1 && !!sr.items[0].fp && sr.items[0].r >= 1, JSON.stringify(sr));
  const sm = metricsRows(s).filter(r => r.cmd === 'search').pop();
  assert('M1 search 聚合落账（文件/字节/命中/展示）',
    !!sm && sm.files > 0 && sm.bytes > 0 && sm.hits >= 1 && sm.shown >= 1, JSON.stringify(sm));
  const st1 = kom(['status', '--metrics'], s);
  assert('M1 status 读到检索解析量（带日期）', /最近 search 解析 \d{4}-\d{2}-\d{2} · \d+ 文件/.test(st1.out), st1.out);
  assertIncludes('M2 status 汇总展示信号', st1.out, '复用信号（近 30 天）：展示 recall');

  // ---------- M2-c：文件级自动命中（两个沙箱，避免「同一秒二次 log」把窗口清空）----------
  const hitS = sandbox({ git: true });
  kom(['init', '--global'], hitS);
  kom(['init'], hitS);
  write(path.join(MEM(hitS), 'decisions.md'), '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配\n');
  kom(['search', '燃料'], hitS);
  kom(['log', '按 decisions.md 的燃料账户口径落地', '--note'], hitS);
  const lm = metricsRows(hitS).filter(r => r.cmd === 'log').pop();
  assert('M2 log 派生 usedAuto（展示过且提到）',
    !!lm && lm.usedAuto === 1 && lm.usedFiles.includes('decisions.md'), JSON.stringify(lm));

  const missS = sandbox({ git: true });
  kom(['init', '--global'], missS);
  kom(['init'], missS);
  write(path.join(MEM(missS), 'decisions.md'), '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配\n');
  kom(['search', '燃料'], missS);
  kom(['log', '顺手看了 conventions.md 的约定', '--note'], missS);
  const lm2 = metricsRows(missS).filter(r => r.cmd === 'log').pop();
  assert('M2 未展示过的文件不算命中', !!lm2 && lm2.usedAuto === 0, JSON.stringify(lm2));

  // ---------- M1：eval / reflect 进账本，落点唯一 ----------
  // 0.0.24 起 eval 只从任务侧出题：没有点过记忆文件的日志就不产查询集，也不会落账
  write(path.join(MEM(s), 'log', `${TODAY}.md`),
    `# ${TODAY} 工作日志\n\n## 结论\n- 按 decisions.md 收口：燃料账户 / 按卷分配\n`);
  kom(['reflect', '--eval'], s);
  const em = metricsRows(s).filter(r => r.cmd === 'eval').pop();
  assert('M1 eval 分数进账本', !!em && em.total >= 1 && typeof em.taskT === 'number', JSON.stringify(em));
  assert('M1 eval 不再写 eval-last.json', !read(path.join(MEM(s), 'local', 'reflect', 'eval-last.json')), '');
  kom(['reflect'], s);
  const rm = metricsRows(s).filter(r => r.cmd === 'reflect').pop();
  assert('M1 reflect 候选数与扫描量进账本',
    !!rm && typeof rm.dup === 'number' && rm.scanned && typeof rm.scanned.dup === 'number', JSON.stringify(rm));

  // ---------- M1：只读 status 不写账 ----------
  const count = () => (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '').split('\n').filter(Boolean).length;
  const before = count();
  kom(['status', '--metrics'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('M1 只读 status 不写指标账', count() === before, `${before} → ${count()}`);

  // ---------- 裁剪：超 256KB 截头，最新一行保留 ----------
  const big = [];
  for (let i = 0; i < 4000; i++) {
    big.push(JSON.stringify({
      ts: `${TODAY}T10:00:00`, cmd: 'search', level: 'entry', q: '填充', hits: 1, shown: 1,
      items: [{ f: '.keep-memory/decisions.md', fp: '0123456789', r: 1 }],
    }));
  }
  write(path.join(MEM(s), 'local', 'reflect', 'presented.jsonl'), `${big.join('\n')}\n`);
  kom(['search', '燃料'], s);
  const raw = read(path.join(MEM(s), 'local', 'reflect', 'presented.jsonl')) || '';
  assert('M2 展示账超限自动裁剪', Buffer.byteLength(raw, 'utf8') <= 256 * 1024, String(Buffer.byteLength(raw, 'utf8')));
  assert('M2 裁剪保留最新一行', (presentedRows(s).slice(-1)[0] || {}).cmd === 'search', JSON.stringify((presentedRows(s).slice(-1)[0] || {}).ts));
}


// ---------- 组 76：M3 度量可证伪（0.0.24）----------
// 0.0.23 的 eval 是让记忆自己考自己：查询取条目正文、每次重生成、没有负例。
// 这里四条验收逐一落到断言上：冻结复用 / 负例能失败 / 删内容会掉分 / 主分与来源分列。
function G76() {
  group('eval 冻结与可证伪（M3）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'decisions.md'),
    '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配，单源口径\n\n'
    + '### 2026-11-02 · 批次水位\n\n- 决定：done 自动推进焦点水位\n\n'
    + '### 2026-11-03 · 归档策略\n\n- 决定：归档只搬不删，原文永不改写\n');
  write(path.join(MEM(s), 'conventions.md'),
    '# 本项目必须遵守的约定\n\n- 2026-11-01 · 记忆事实源只用 Markdown · 出处：test\n');
  write(path.join(MEM(s), 'log', `${TODAY}.md`),
    `# ${TODAY} 工作日志\n\n## 结论 / 踩坑\n- 今天按 decisions.md 收口：燃料账户 / 单源口径\n`);

  const genPath = path.join(MEM(s), 'local', 'reflect', 'eval-queries.generated.json');
  const r1 = kom(['reflect', '--eval'], s);
  assert('M3 eval 退出码 0', r1.code === 0, r1.out + r1.err);
  const g1 = JSON.parse(read(genPath) || 'null');
  assert('M3 生成 v2 结构（schema/frozenAt/set/cases）',
    !!g1 && g1.schema === 2 && !!g1.frozenAt && /^[0-9a-f]{8}$/.test(g1.set || '') && Array.isArray(g1.cases),
    read(genPath));
  assert('M3 日志原话成为任务类用例',
    g1.cases.some(c => c.src === 'log' && !c.neg && !c.canary), JSON.stringify(g1.cases));
  assertIncludes('M3 报告分主分', r1.out, '任务类（主分）');
  assertIncludes('M3 报告带来源', r1.out, '按来源：');
  assertIncludes('M3 报告带留出集', r1.out, '留出集 holdout');

  // 冻结：再跑一次不重生成；改了记忆也不换题
  const snap1 = read(genPath);
  kom(['reflect', '--eval'], s);
  assert('M3 第二次运行复用冻结集（文件一字未动）', read(genPath) === snap1, 'generated.json 被重写');
  write(path.join(MEM(s), 'assets.md'), '# 资产\n\n- 2026-11-04 · 新条目：归档策略复核\n');
  const r3 = kom(['reflect', '--eval'], s);
  assert('M3 记忆变动不换题面', JSON.parse(read(genPath) || 'null').set === g1.set, r3.out);

  // 只有 --regen 才重建；与 --eval-file 互斥
  assert('M3 --regen 与 --eval-file 互斥', kom(['reflect', '--eval', '--regen', '--eval-file', 'x.json'], s).code === 1);
  write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`),
    `# ${DAYS_AGO(1)} 工作日志\n\n## 结论\n- 复核 decisions.md：批次水位 / 焦点水位\n`);
  const r4 = kom(['reflect', '--eval', '--regen'], s);
  const g2 = JSON.parse(read(genPath) || 'null');
  assert('M3 --regen 重建查询集', r4.code === 0 && g2.set !== g1.set, `${g1.set} → ${g2 && g2.set}`);

  // 负例是护栏：本来零命中，一旦有单元同时含两段就红
  const qPath = path.join(MEM(s), 'local', 'reflect', 'eval-queries.json');
  write(qPath, JSON.stringify([{ q: '燃料账户 归档策略', neg: true, src: 'neighbor' }], null, 2));
  const rn1 = kom(['reflect', '--eval'], s);
  assert('M3 负例初始通过', rn1.out.includes('零命中（应零命中）') && rn1.out.includes('负例（应零命中）：1/1'), rn1.out);
  write(path.join(MEM(s), 'decisions.md'),
    '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配，单源口径\n\n'
    + '### 2026-11-02 · 批次水位\n\n- 决定：done 自动推进焦点水位\n\n'
    + '### 2026-11-03 · 归档策略\n\n- 决定：归档只搬不删，原文永不改写\n\n'
    + '### 2026-11-05 · 联合校验\n\n- 决定：燃料账户与归档策略同批核对\n');
  const rn2 = kom(['reflect', '--eval'], s);
  assert('M3 负例能失败（同段同现即报错）', rn2.out.includes('负例（应零命中）：0/1'), rn2.out);

  // 可证伪：删掉被期望的条目，分数必须掉
  write(qPath, JSON.stringify([{ q: '归档策略', expect: 'decisions.md', anchor: '只搬不删' }], null, 2));
  const rp1 = kom(['reflect', '--eval'], s);
  assert('M3 条目在时命中', rp1.out.includes('任务类（主分）：1/1'), rp1.out);
  write(path.join(MEM(s), 'decisions.md'),
    '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配，单源口径\n');
  const rp2 = kom(['reflect', '--eval'], s);
  assert('M3 删条目后掉分', rp2.out.includes('任务类（主分）：0/1'), rp2.out);
  assert('M3 未命中给出归因', rp2.out.includes('缺词：归档策略 不在 decisions.md'), rp2.out);

  // 落账：主分/负例/留出集分开记，带查询集标识
  const em = metricsRows(s).filter(r => r.cmd === 'eval').pop() || {};
  assert('M3 指标分列主分与负例', typeof em.taskT === 'number' && typeof em.negT === 'number' && typeof em.holdT === 'number', JSON.stringify(em));
  assert('M3 指标带查询集标识', /^[0-9a-f]{8}$/.test(em.set || ''), JSON.stringify(em));

  // status：显示任务类分数；换了查询集就明说「不与上次比」，而不是拿两套题的分硬减
  write(qPath, JSON.stringify([{ q: '批次水位', expect: 'decisions.md' }], null, 2));
  kom(['reflect', '--eval'], s);
  const st = kom(['status', '--metrics'], s);
  assertIncludes('M3 status 显示任务类分数', st.out, '任务类');
  assert('M3 status 换题后明说不比', st.out.includes('查询集已换'), st.out);
}

// ---------- 组 77：M4 判噪回流（0.0.25）----------
// 判噪原本只写项目表：A 项目判过的噪声，B 项目会原样再提一次。回流把「词 + 项目数」聚到全局，
// 但中心不读别的项目 local/——项目只导出匿名摘要（词 + 日期 + 项目名，不含 reason 与路径）。
function G77() {
  group('M4 判噪回流：跨项目学习停用词');

  // 三个项目共用一个全局记忆（KOM_HOME 都指向 alpha 的 home），才谈得上「跨项目」
  const a = sandbox({ git: true, name: 'alpha' });
  const b = sandbox({ git: true, name: 'beta' });
  const c = sandbox({ git: true, name: 'gamma' });
  const HOME = a.home;
  const run = (x, args) => kom(args, x, { home: HOME });
  const seed = (x, term) => {
    for (const d of [DAYS_AGO(3), DAYS_AGO(2), DAYS_AGO(1)]) {
      write(path.join(MEM(x), 'log', `${d}.md`),
        `# ${d} 工作日志\n\n## 结论\n- 记录 ${term} 口径\n`);
    }
  };
  run(a, ['init', '--global']);
  for (const x of [a, b, c]) run(x, ['init']);
  for (const x of [a, b, c]) seed(x, 'FuelCellX');

  // 基线：B 项目裸提（没有回流时同一噪声每项目各提一次）
  const base = run(b, ['reflect']);
  assert('M4 基线：B 项目裸提缺词', base.out.includes('FuelCellX'), base.out);
  assert('M4 基线：未标注别的项目判噪', !base.out.includes('已在'), base.out);

  // A 判噪 → 摘要导出到全局，且只搬词与日期
  const dr = run(a, ['reflect', '--dismiss', 'FuelCellX', '--reason', '内部代号，涉及秘密项目']);
  assert('M4 A 判噪成功', dr.code === 0, dr.out + dr.err);
  const expPath = path.join(HOME, 'local', 'reflect', 'dismiss-export.json');
  const expRaw = read(expPath) || '';
  assert('M4 判噪导出全局摘要', expRaw.includes('FuelCellX'), expRaw);
  assert('M4 摘要是匿名的：不含原因正文', !expRaw.includes('秘密项目'), expRaw);
  assert('M4 摘要是匿名的：不含项目路径', !expRaw.includes(a.proj), expRaw);
  assert('M4 摘要带项目名与日期', expRaw.includes('alpha') && expRaw.includes(TODAY), expRaw);

  // B 仍列出，但已标注「已在 alpha 判噪」——不隐藏，也不再裸提
  const r1 = run(b, ['reflect']);
  assert('M4 单项目判噪：B 仍列出', r1.out.includes('FuelCellX'), r1.out);
  assert('M4 单项目判噪：B 带来源标注', r1.out.includes('已在 alpha 判噪'), r1.out);

  // B 也判噪 → 达到 2 项目门槛，--global 列候选并给确认命令
  run(b, ['reflect', '--dismiss', 'FuelCellX']);
  run(a, ['reflect', '--dismiss', 'OnlyHere']);
  const g1 = run(a, ['reflect', '--global']);
  assertIncludes('M4 全局出现回流候选', g1.out, '跨项目判噪回流：1 个词在 ≥2 个项目被判噪');
  assert('M4 候选写出两个来源项目', g1.out.includes('alpha') && g1.out.includes('beta'), g1.out);
  assertIncludes('M4 候选给确认命令', g1.out, '--learn FuelCellX');
  assert('M4 未达门槛的词不进候选', !g1.out.includes('OnlyHere'), g1.out);
  assert('M4 单项目词不能学习（门槛）', run(a, ['reflect', '--learn', 'OnlyHere']).code === 1);
  assert('M4 没判噪过的词不能学习', run(a, ['reflect', '--learn', 'NeverDismissed']).code === 1);

  // 人工确认 → 学习表（可追溯：日期 + 来源项目）
  const lr = run(a, ['reflect', '--learn', 'FuelCellX', '--reason', '内部代号']);
  assert('M4 学习成功', lr.code === 0, lr.out + lr.err);
  const learnedRaw = read(path.join(HOME, 'local', 'reflect', 'learned-stopwords.json')) || '';
  let learned = {};
  try { learned = JSON.parse(learnedRaw); } catch { /* 断言里报 */ }
  const rec = (learned.terms || {}).FuelCellX || null;
  assert('M4 学习表带日期、来源项目与原因',
    !!rec && rec.date === TODAY && Array.isArray(rec.projects) && rec.projects.length === 2 && rec.reason === '内部代号',
    learnedRaw);

  // C 项目从没判噪过，也不再提名（这是「A 判噪的词 B 不再裸提」的正面验收）
  const r2 = run(c, ['reflect']);
  assert('M4 C 项目不再提名已学停用词', !r2.out.includes('FuelCellX'), r2.out);
  assertIncludes('M4 零候选仍交代过滤量', r2.out, '已学停用词');
  assertIncludes('M4 零候选指路学习表', r2.out, '--list-learned');
  const cm = metricsRows(c).filter(r => r.cmd === 'reflect').pop() || {};
  assert('M4 过滤量进指标账', cm.learnedSkipped === 1, JSON.stringify(cm));

  // A/B 自己判过噪，同样不再出现
  assert('M4 A 项目不再提名', !run(a, ['reflect']).out.includes('FuelCellX'), '');
  // 可追溯：列出学习表能看到来源与当前判噪数
  const ls = run(a, ['reflect', '--list-learned']);
  assert('M4 学习表可列出（词 + 日期 + 来源）',
    ls.out.includes('FuelCellX') && ls.out.includes(TODAY) && ls.out.includes('alpha') && ls.out.includes('beta'), ls.out);
  // 全局报告：0 个待确认 ≠ 没跑过
  const g3 = run(a, ['reflect', '--global']);
  assertIncludes('M4 全局不再把已学的算候选', g3.out, '跨项目判噪回流：0 个词');
  assertIncludes('M4 全局说明已达门槛的词已学过', g3.out, '已全部学过');
  assertIncludes('M4 全局报判噪摘要扫描量', g3.out, '判噪摘要 2 项目');

  // 幂等：重复反射不重写摘要
  const expBefore = read(expPath);
  run(b, ['reflect']);
  assert('M4 摘要导出幂等（内容未变不写盘）', read(expPath) === expBefore, '');

  // 撤销学习 → 重新提名（仍有 2 项目判噪）
  assert('M4 撤销学习成功', run(a, ['reflect', '--unlearn', 'FuelCellX']).code === 0);
  assert('M4 撤销后重新提名', run(c, ['reflect']).out.includes('FuelCellX'), '');
  // 撤销 B 的判噪 → 摘要收缩，门槛不再满足
  run(b, ['reflect', '--undismiss', 'FuelCellX']);
  const exp2 = read(expPath) || '';
  assert('M4 撤销判噪后摘要同步收缩', !exp2.includes('beta'), exp2);
  assert('M4 只剩 1 项目时学习被拒', run(a, ['reflect', '--learn', 'FuelCellX']).code === 1);

  // 互斥与守卫
  assert('M4 learn 与 dismiss 互斥', run(a, ['reflect', '--learn', 'x', '--dismiss', 'y']).code === 1);
  assert('M4 learn 与 apply 互斥', run(a, ['reflect', '--learn', 'x', '--apply']).code === 1);
  assert('M4 global 不与 learn 同用', run(a, ['reflect', '--global', '--learn', 'x']).code === 1);
  assert('M4 list-learned 不与 learn 同用', run(a, ['reflect', '--list-learned', '--learn', 'x']).code === 1);
  assert('M4 unlearn 不存在的词报错', run(a, ['reflect', '--unlearn', 'Nope']).code === 1);

  // 没有全局层：判噪照常、回流跳过、学习明确报错（不静默失效）
  const solo = sandbox({ git: true, name: 'solo' });
  kom(['init'], solo);
  seed(solo, 'LonelyTerm');
  const sr = kom(['reflect'], solo);
  assert('M4 无全局层：reflect 照常', sr.code === 0 && sr.out.includes('LonelyTerm'), sr.out + sr.err);
  assert('M4 无全局层：判噪照常', kom(['reflect', '--dismiss', 'LonelyTerm'], solo).code === 0);
  const sl = kom(['reflect', '--learn', 'LonelyTerm'], solo);
  assert('M4 无全局层：学习报错并指路 init', sl.code === 1 && sl.err.includes('init --global'), sl.out + sl.err);
}

export const groups = [
  { n: 74, fn: G74 },
  { n: 75, fn: G75 },
  { n: 76, fn: G76 },
  { n: 77, fn: G77 },
];
