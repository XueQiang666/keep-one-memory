// 组 214：从 groups-f / groups-z 拆出的两块断言（体积守卫 G50 的 60KB 线）。
// G50 对「单组文件」的 60KB 上限是审查性约束：一个文件大到读不完，改它的人就只能凭猜。
// 本批改动把 groups-f 与 groups-z 顶过线，所以把两块自成闭环的用例搬到这里，
// 断言与夹具原样保留——搬动只为体积，不为改口径。
// 由 scripts/selftest.mjs 注册；公共夹具见 ../selftest-harness.mjs。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

// RC-03 A：收尾判据从「文件级」改为「内容级」（原 groups-f 的 E3 段）。
// 「有今日日志」不再等于「已收尾」：写了 500 字的完成清单但一条结论都没有，
// 下一场拿不到任何过程信号——这不是收尾，只是留了痕迹。
function RC03Wrapup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['batch', 'new', 't'], s);
  kom(['batch', 'add', 'T1', '测试卡'], s);
  kom(['batch', 'start', 'T1'], s);
  kom(['log', '今天已记'], s);
  const out = kom(['status', '--metrics'], s).out;
  assert('E3 有今日日志不再报「还没有今日日志」', !out.includes('还没有今日日志'), out);
  assert('RC-03 有今日日志但结论段空仍提醒', out.includes('无「结论 / 踩坑」条目'), out);
  kom(['log', '一条真结论', '--note'], s);
  assert('RC-03 补了结论后不再提醒', !kom(['status', '--metrics'], s).out.includes('收尾提醒'), '');
}

// R7-12：库函数自主抢的锁随函数返回释放（原 groups-z 的 R7-12 段）。
// 必须在**子进程**里跑（RC-10）：进程内直调用的是 worker 进程自己解析出来的 GLOBAL_HOME，
// 而 worker 只继承 `npm test` 的环境（没有 KOM_HOME）——于是 registerProject 会把沙箱项目
// 写进真实 `~/.keep-one-memory/projects.md`，每跑一次全量自测多一行 `proj @ %TEMP%\kom-selftest-…`。
function RC10RegistryLock() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const url = (f) => pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)).href;
  const code = `const { registerProject } = await import(${JSON.stringify(url('registry.mjs'))});`
    + `const { holdsLock } = await import(${JSON.stringify(url('lock.mjs'))});`
    + `const { GLOBAL_HOME } = await import(${JSON.stringify(url('base.mjs'))});`
    + `const first = registerProject(${JSON.stringify(s.proj)}, ${JSON.stringify(MEM(s))});`
    + `const after1 = holdsLock(GLOBAL_HOME);`
    + `const second = registerProject(${JSON.stringify(s.proj)}, ${JSON.stringify(MEM(s))});`
    + `const after2 = holdsLock(GLOBAL_HOME);`
    + `process.stdout.write(JSON.stringify({ first, after1, second, after2, home: GLOBAL_HOME }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  const res = JSON.parse(r.stdout || '{}');
  assert('R7-12 登记写入成功', res.first === true, `${r.stdout}${r.stderr}`);
  assert('R7-12 调用返回后锁已释放', res.after1 === false, `${r.stdout}${r.stderr}`);
  assert('R7-12 两次串行调用不误报 busy', res.second === true && res.after2 === false, `${r.stdout}${r.stderr}`);
  // 反向证明：这条用例的登记落在沙箱登记册，不在真实 home
  assert('R7-12 登记只落沙箱登记册', !path.resolve(res.home || '').startsWith(path.join(os.homedir(), '.keep-one-memory')), res.home || '');
}


// RC-05：导航（INDEX）与知识不再同档，扩展轮救「凑齐词但没对上整句」的命中。
function RC05RankAndExpand() {
  // A. 导航分档：INDEX 的标题天然含高频词（索引/记忆/目录），旧排序把它顶到首屏
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'INDEX.md'),
      '# 记忆索引\n\n## 记忆文件清单\n\n- 记忆层文件：decisions / conventions / glossary\n- 记忆索引按用途分组\n');
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策记录\n\n### 2026-12-01 · 记忆分层\n\n- 决定：记忆 分全局层与项目层，各有不同 lifetime。\n');
    const out = kom(['search', '记忆'], s).out;
    const first = (out.match(/^1\. (.+?) · 行/m) || [])[1] || '';
    assert('RC-05 首条不再是导航文件', !!first && !first.includes('INDEX.md'), out.slice(0, 400));
    assertIncludes('RC-05 知识条目进首屏', out, 'decisions.md');
    // 导航仍可检索：收窄到 index 类别能拿到，不因为「后排」而丢
    const nav = kom(['search', '记忆', '--scope', 'index'], s);
    assert('RC-05 导航仍可检索', nav.code === 0 && nav.out.includes('INDEX.md'), nav.out.slice(0, 300));
  }

  // B. 弱命中扩展：4 条命中都只是「把两个词散在一行」，没有一条对上整句；
  //    真正想要的那条换了说法（只含词条「逆光」，不含查询词「逆光校准」）——只有扩展能捞回。
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n| 逆光 | 强逆光下的成像异常 | 2026-11-01 |\n');
    for (const d of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) {
      write(path.join(MEM(s), 'log', `${d}.md`),
        `# ${d}\n\n## 结论 / 踩坑\n\n- 本日只调 阈值，逆光校准 部分没动。\n`);
    }
    write(path.join(MEM(s), 'decisions.md'),
      `# 决策记录\n\n### 2026-12-05 · 逆光场景取参\n\n- 决定：阈值 取 0.8，逆光 时上调一档。\n`);
    const r = kom(['search', '逆光校准', '阈值'], s);
    assert('RC-05 弱命中扩展退出码 0', r.code === 0, r.err);
    assertIncludes('RC-05 弱命中触发扩展并说明', r.out, 'glossary 扩展');
    assertIncludes('RC-05 换说法的目标被扩展捞回', r.out, '2026-12-05 · 逆光场景取参');
    // 单词查询不受影响：组数 1 时「整句」就是它自己，放开等于对所有单词查询放召回
    const single = kom(['search', '逆光'], s);
    assert('RC-05 单词查询不触发扩展', !single.out.includes('glossary 扩展'), single.out.slice(0, 300));
  }
}


// RC-12：门槛状态常驻一行 + 零命中可执行下一步 + 省略点名。
// 三件事都不改任何门槛值——只是把「已经发生的判断」翻译成输出。
function RC12ThresholdExplain() {
  // ① 两词组零命中：必须说清「不是记忆里没有，是引擎不做两词放宽」，并给可执行下一步
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'),
      '# 决策记录\n\n### 2026-12-01 · 只含一个词\n\n- 决定：接力棒 只在条目里出现。\n');
    const r = kom(['search', '接力棒', '铁律'], s);
    assert('RC-12 两词零命中退出码 0', r.code === 0, r.err);
    assertIncludes('RC-12 门槛行常驻', r.out, '# 门槛：2 组');
    assertIncludes('RC-12 两词组不降级的理由', r.out, '降级 不适用（2 组 < 3');
    assertIncludes('RC-12 两词零命中给下一步', r.out, '可减为一个词重试');
  }

  // ② 单词查询 + 有备选词 + 命中够多：门槛行必须给出「为什么没扩展」（首轮命中数 ≥ 3）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表\n\n| 术语 | 含义 | 出处 / 日期 |\n|---|---|---|\n| 燃料账户 | 预算池 | 2026-11-01 |\n');
    for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      write(path.join(MEM(s), 'log', `${d}.md`), `# ${d}\n\n## 结论 / 踩坑\n\n- 燃料 记录一条。\n`);
    }
    const r = kom(['search', '燃料'], s);
    assertIncludes('RC-12 单词查询门槛行', r.out, '# 门槛：1 组');
    // 命中数含 glossary 自己的词条行（「燃料账户」也含「燃料」），故按形状断言、不锁具体条数
    assert('RC-12 扩展未触发的命中数理由', /扩展 未触发（首轮 \d+ 条 ≥ 3）/.test(r.out), r.out.slice(0, 600));
    assertIncludes('RC-12 已命中时降级不适用', r.out, '降级 不适用（已命中）');
  }

  // ③ 文件配额省略点名到文件：只说「省略 N 条」等于告诉人有东西没给看、却不说是谁的
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'),
      Array.from({ length: 8 }, (_, i) => `- 配额词 第 ${i} 条`).join('\n') + '\n');
    const r = kom(['search', '配额词'], s);
    assertIncludes('RC-12 汇总行拆分总上限与文件配额省略', r.out, '总上限省略 0 条；文件配额省略 3 条');
    assertIncludes('RC-12 文件配额省略点名文件', r.out, '文件配额省略 3 条（每文件上限 5 条）');
    assertIncludes('RC-12 文件配额省略带文件名与条数', r.out, 'conventions.md 3 条');
  }
}

// RC-07：句式通道。钉住四件事——①不含反引号的「叙述型教训」也能被提出（标识符通道对它零响应）；
// ②两通道在报告里各占表头、各自给来源文件与行号；③一次踩坑即列（不要求跨日），跨日重复只作排序；
// ④已收录抑制按**整节 unit** 比对（RC-04 的复用点），否则一条已收录经验会按四段各报一次。
function RC07PhraseChannel() {
  const LESSON = '终端净化必须落在进程输出边界，逐点改日志输出会漏掉直接写入';
  const REAL = '根因是锁只在 worker 里取，进程内直调绕过了它';
  // 长条目：钩子在首句（「排期卡已收尾」是过程汇报的口吻），教训在尾段。前缀截断会把教训切掉，
  // 正是 RC-07 抽样误判的直接原因——所以预览要同时给钩子与命中子句。
  const LONG = '09:01 R6 排期卡已收尾：状态改为 0.0.89 已推送，基线更新为并行 / 串行 3600/0、'
    + '无 flaky，公共验收仅保留 Ubuntu CI 环境待验，本轮只评审未改生产代码、未提交，'
    + '改动清单与评审依据见附录第二节末段。必须更新 groups-y ADR 守卫，否则新模块会被静默放过。';
  assert('夹具 LONG 足够长以触发预览逻辑', LONG.length > 140, String(LONG.length));

  const s = sandbox();
  kom(['init', '--global'], s);
  kom(['init'], s);
  const logDir = path.join(MEM(s), 'log');
  const d1 = DAYS_AGO(2);
  const d2 = DAYS_AGO(1);
  write(path.join(logDir, `${d1}.md`),
    `# 日志\n\n## 完成\n\n- 写代码\n\n## 结论 / 踩坑\n\n- ${LESSON}\n- 必须做\n`);
  write(path.join(logDir, `${d2}.md`),
    `# 日志\n\n## 完成\n\n- 收尾\n\n## 结论 / 踩坑\n\n- ${REAL}\n- ${LONG}\n`);

  const r = kom(['reflect'], s);
  assert('RC-07 reflect 退出 0', r.code === 0, r.out + r.err);
  // ① 无 token 的教训被提出：LESSON 不含反引号、不含裸错误码，标识符通道对它必须零响应
  assert('RC-07 无 token 的教训进入句式候选', r.out.includes('终端净化必须落在进程输出边界'), r.out);
  assert('RC-07 标识符通道对同一行零响应', /待沉淀经验候选 · 标识符通道[^\n]*：0 条/.test(r.out), r.out);
  // ② 两通道分列 + 各自给来源
  const iTok = r.out.indexOf('待沉淀经验候选 · 标识符通道');
  const iPh = r.out.indexOf('待沉淀经验候选 · 句式通道');
  assert('RC-07 两通道各占表头且标识符在前', iTok >= 0 && iPh > iTok, r.out);
  assert('RC-07 句式候选计数含三条', /待沉淀经验候选 · 句式通道[^\n]*：3 条/.test(r.out), r.out);
  const realLine = read(path.join(logDir, `${d1}.md`)).split(/\r?\n/)
    .findIndex(l => l.includes(LESSON)) + 1;
  assertIncludes('RC-07 候选带来源文件与行号', r.out, `（${d1}.md:${realLine}）`);
  assert('RC-07 扫描量单列句式行', r.out.includes('条句式候选行'), r.out);
  // ③ 不要求跨日：单条即列，标「单日」
  assert('RC-07 单日候选照样列出', r.out.includes('[单日]'), r.out);
  // 行长下限：三个字的「必须做」是待办不是教训
  assert('RC-07 过短行不入候选', !r.out.includes('必须做'), r.out);
  // 预览口径：钩子（首句）与命中子句都要在，否则长条目的教训会被前缀截断吞掉
  assert('RC-07 长条目预览保留钩子', r.out.includes('R6 排期卡已收尾'), r.out);
  assert('RC-07 长条目预览给命中子句', r.out.includes('必须更新 groups-y ADR 守卫'), r.out);
  assert('RC-07 长条目预览不再是整行截断',
    !r.out.includes('无 flaky，公共验收仅保留 Ubuntu CI 环境待验，本轮只评审'), r.out);
  assert('RC-07 短条目原样显示', r.out.includes(`[单日] ${REAL}（`), r.out);

  // ④ 已收录抑制按整节 unit：把教训写进经验分区（四段式），该行必须从候选消失
  const convPath = path.join(MEM(s), 'conventions.md');
  write(convPath, `${read(convPath) || ''}\n## 经验 / 反模式\n\n### 终端净化边界\n\n`
    + '- 适用：任何往 stdout 写内容的命令\n'
    + `- 做法：${LESSON}\n`
    + '- 边界：仅本地 CLI\n'
    + '- 置信度：高 · 验证于 2026-12-02\n');
  const r2 = kom(['reflect'], s);
  assert('RC-07 收录后不再列为候选', !r2.out.includes('终端净化必须落在进程输出边界'), r2.out);
  assert('RC-07 收录只消掉那一条', /待沉淀经验候选 · 句式通道[^\n]*：2 条/.test(r2.out), r2.out);

  // ⑤ cap 与截断点名：句式通道复用 reflect.missingCap（15），超出的必须说清丢了几条、按什么序丢的
  {
    const s2 = sandbox();
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const many = Array.from({ length: 17 }, (_, i) => `- 必须先在 ${i + 1} 号闸上验证再推进，否则后面全靠猜`);
    write(path.join(MEM(s2), 'log', `${DAYS_AGO(1)}.md`),
      `# 日志\n\n## 结论 / 踩坑\n\n${many.join('\n')}\n`);
    const r3 = kom(['reflect'], s2);
    assert('RC-07 超 cap 时只列 cap 条', /待沉淀经验候选 · 句式通道[^\n]*：17 条/.test(r3.out), r3.out);
    assertIncludes('RC-07 截断点名丢弃条数与排序依据', r3.out, '取前 15 条，丢弃 2 条（未补齐）');
  }
}

// RC-08：复用四层。钉住「0 与 0 不同」——没跑过 search 的 0、跑了但没人点名的 0、
// 点名了但指纹失效被拒的 0，读的人必须能分开；另外钉住无扩展名等价（读完照做不写 `.md` 是常态）。
function RC08ReuseLayers() {
  const logRowsOf = (s) => (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
    .split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(x => x && x.cmd === 'log');

  // ① 一条数据都没有：四层全 0 + 归因行（不是三行互不相关的「无记录 / 0 / 无」）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const st = kom(['status', '--metrics'], s);
    assert('RC-08 空账四层同段', st.out.includes('展示 recall 0 次 / search 0 次') && st.out.includes('提及 0/0 条 log')
      && st.out.includes('显式 0/0') && st.out.includes('引擎 0 次'), st.out);
    assertIncludes('RC-08 空账带归因', st.out, '归因：search 0 次');
    assert('RC-08 旧的无归因零已消失',
      !st.out.includes('命中反馈：近 30 天无记录') && !st.out.includes('展示信号：近 30 天无记录'), st.out);
  }

  // ② 无扩展名与带 `.md` 等价：两种写法都算一次提及（旧口径只认 `.md`，把「读完照做」整类漏掉）
  for (const [tag, text] of [['裸名', '看了 conventions 的约定并照做'], ['带后缀', '看了 conventions.md 的约定并照做']]) {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'),
      `# 约定\n\n- 提交信息用中文：这条约定在检索里要能命中\n${'- 补充行。\n'.repeat(30)}`);
    kom(['search', '提交信息'], s);
    kom(['log', text, '--note'], s);
    const row = logRowsOf(s).pop() || {};
    assert(`RC-08 ${tag}计入提及`, row.usedAuto === 1 && row.usedMention === 1, JSON.stringify(row));
    const st = kom(['status', '--metrics'], s);
    assertIncludes(`RC-08 ${tag}进 status 提及层`, st.out, '提及 1/1 条 log');
  }

  // ③ 只有 recall 行、没有 search：提及层分子恒 0，且归因要说清是「没有 search 展示」而不是「没复用」
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'), '# 约定\n\n- 提交信息用中文\n');
    kom(['recall'], s);
    kom(['log', '看了 conventions 的约定', '--note'], s);
    const row = logRowsOf(s).pop() || {};
    assert('RC-08 recall 展示不算复用', row.usedAuto === 0, JSON.stringify(row));
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RC-08 提及层分母仍按 log 行', st.out, '提及 0/1 条 log');
    assertIncludes('RC-08 归因指向没有检索展示', st.out, '检索侧无展示，提及层分子恒 0');
  }

  // ④ 指纹失效：显式层分母是「尝试数」，被拒的要在同一行里点名，且不入 hits 账
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), '# 决策\n\n### 2026-11-01 · 燃料账户口径\n\n- 决定：燃料账户按卷分配\n');
    kom(['log', '按 hit: decisions.md:deadbeef00 的决策执行', '--note'], s);
    const row = logRowsOf(s).pop() || {};
    assert('RC-08 被拒的命中单独计数', row.usedExplicit === 0 && row.hitInvalid === 1, JSON.stringify(row));
    assert('RC-08 被拒的命中不入账', !(read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '').includes('deadbeef00'), '');
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RC-08 显式层报分母与被拒数', st.out, '显式 0/1（1 条因指纹失效被拒）');
  }

  // ⑤ 同查询跑两次：展示账按次累积，提及层按 log 行计（不会被第二次 search 重复放大）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'),
      `# 约定\n\n- 提交信息用中文：这条约定在检索里要能命中\n${'- 补充行。\n'.repeat(30)}`);
    kom(['search', '提交信息'], s);
    kom(['search', '提交信息'], s);
    kom(['log', '看了 conventions 的约定', '--note'], s);
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RC-08 两次检索计两次', st.out, '/ search 2 次');
    assertIncludes('RC-08 提及按 log 行不重复计数', st.out, '提及 1/1 条 log');
  }
}

// RC-09：触发点与候选可见性。钉住三件事——①「从未跑过」不再是一句随时的常驻话术，改成带数字的
// 逾期判据（日志不够篇数就不开口）；②候选从「一次性 stdout」落到 local 可读文件，条数在 status 里
// 与文件一致（读文件，不重跑检测器）；③落地文件与 conventions 的经验分区之间没有自动通道。
function RC09TriggerAndVisibility() {
  const PEND = (s) => path.join(MEM(s), 'local', 'reflect', 'pending-experience.md');

  // ① 逾期：8 天前跑过 + 期间 1 篇日志 → 提示带天数与新增篇数
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'local', 'reflect', `${DAYS_AGO(8)}.md`), '# 旧快照\n');
    write(path.join(MEM(s), 'log', `${DAYS_AGO(2)}.md`), '# 日志\n\n## 结论 / 踩坑\n\n- 一条别的结论\n');
    const rc = kom(['recall', '--verbose'], s);
    assertIncludes('RC-09 逾期提示带天数', rc.out, '距上次 kom reflect 8 天');
    assertIncludes('RC-09 逾期提示带新增篇数', rc.out, '之后新增 1 篇日志');
  }

  // ② 昨天跑过、期间无新日志 → 不提示（时间线单独不足以催：没有新素材，催了也只会看到同样的候选）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const snap = path.join(MEM(s), 'local', 'reflect', `${DAYS_AGO(1)}.md`);
    write(snap, '# 昨天快照\n');
    // kom init 刚刚写过记忆层，若不回拨 mtime，新信号判定会把它们全算成「快照之后改动」
    const oldT = new Date(Date.now() - 25 * 86400000);
    for (const f of fs.readdirSync(MEM(s))) {
      if (f === 'local') continue;
      try { fs.utimesSync(path.join(MEM(s), f), oldT, oldT); } catch { /* 目录跳过 */ }
    }
    const snapT = new Date(Date.now() - 26 * 3600 * 1000);
    fs.utimesSync(snap, snapT, snapT);
    const rc = kom(['recall', '--verbose'], s);
    assert('RC-09 昨天跑过且无新日志不催', !rc.out.includes('kom reflect'), rc.out);
  }

  // ③ 从未跑过：日志不足 3 篇不催；够 3 篇才催，并带上篇数
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`), '# 日志\n\n- 一篇\n');
    assert('RC-09 日志不足 3 篇不催', !kom(['recall', '--verbose'], s).out.includes('kom reflect'), '');
    for (let i = 2; i <= 3; i++) {
      write(path.join(MEM(s), 'log', `${DAYS_AGO(i)}.md`), `# 日志\n\n- 第 ${i} 篇\n`);
    }
    assertIncludes('RC-09 够 3 篇才提示从未跑过', kom(['recall', '--verbose'], s).out, '还没跑过 kom reflect（已有 3 篇日志');
  }

  // ④ 候选落地：文件存在、条数与报告一致、status 读同一数字、共享记忆层一字未动
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const convBefore = read(path.join(MEM(s), 'conventions.md')) || '';
    write(path.join(MEM(s), 'log', `${DAYS_AGO(1)}.md`),
      '# 日志\n\n## 结论 / 踩坑\n\n- 必须先把进程输出边界包起来，否则逐点改日志会漏掉直接写入\n'
      + '- 根因是锁只在 worker 里取，进程内直调绕过了它\n');
    const r = kom(['reflect'], s);
    assert('RC-09 reflect 退出 0', r.code === 0, r.out + r.err);
    const pend = read(PEND(s)) || '';
    assert('RC-09 落地文件已生成', pend.includes('# 待沉淀经验候选'), pend);
    assertIncludes('RC-09 落地文件带计数行', pend, '合计 2 条');
    assertIncludes('RC-09 落地文件带来源行号', pend, '来源：log/');
    assertIncludes('RC-09 落地文件带单日标注', pend, '[单日]');
    assert('RC-09 落地文件保留完整原文', pend.includes('根因是锁只在 worker 里取，进程内直调绕过了它'), pend);
    const st = kom(['status', '--metrics'], s);
    assertIncludes('RC-09 status 显示同一数字', st.out, '待沉淀经验候选 2 条');
    assert('RC-09 不自动写共享记忆层', (read(path.join(MEM(s), 'conventions.md')) || '') === convBefore, '');
    // 连跑两次：覆盖而非追加，同一候选不重复累积
    kom(['reflect'], s);
    const pend2 = read(PEND(s)) || '';
    const hits = pend2.split('\n').filter(l => l.includes('根因是锁只在 worker 里取')).length;
    assert('RC-09 二次运行覆盖不追加', hits === 1, `出现 ${hits} 次`);
  }

  // ⑤ 无候选也写文件（「跑过且为空」与「没跑过」可分）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['reflect'], s);
    const pend = read(PEND(s)) || '';
    assertIncludes('RC-09 无候选也写文件', pend, '合计 0 条');
    assertIncludes('RC-09 无候选写明原因', pend, '无候选：本次扫描没有可提名的经验行');
    assertIncludes('RC-09 status 显示 0 条', kom(['status', '--metrics'], s).out, '待沉淀经验候选 0 条');
  }
}

function G219() {
  group('reflect 触发点与候选可见性（RC-09）');
  RC09TriggerAndVisibility();
}

function G218() {
  group('复用观测口径（RC-08）');
  RC08ReuseLayers();
}

function G217() {
  group('经验沉淀句式通道（RC-07）');
  RC07PhraseChannel();
}

function G216() {
  group('门槛可解释性（RC-12）');
  RC12ThresholdExplain();
}

function G215() {
  group('排序导航分档与弱命中扩展（RC-05）');
  RC05RankAndExpand();
}

function G214() {
  group('收尾判据与库函数持锁（RC-03 / RC-10）');
  RC03Wrapup();
  RC10RegistryLock();
}

export const groups = [{ n: 214, fn: G214 }, { n: 215, fn: G215 }, { n: 216, fn: G216 }, { n: 217, fn: G217 }, { n: 218, fn: G218 }, { n: 219, fn: G219 }];
