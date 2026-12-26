// RC-02 缺词/判噪降噪（组 209）
// 三条独立契约同批验证：① 噪声规则从环境事实派生（不是加长 stopwords）；② --apply --words
// 写入前设闸并逐条交代；③ 判噪回流的门槛可见。
// 单独成组而不塞进 groups-f：那个文件已贴着 60KB 红线（G50），新断言会把「文件过大」判红。
// 由 scripts/selftest.mjs 注册；公共夹具见 ../selftest-harness.mjs。
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { DAYS_AGO, KOM, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { searchUnits } from '../lib/markdown.mjs';
import { layerTargets } from '../lib/search.mjs';
import { clipLine } from '../lib/recall.mjs';
import { countLessonItems } from '../lib/wrapup.mjs';
import { isTempPath } from '../lib/registry-read.mjs';

function G209() {
  group('缺词降噪与环境事实派生（RC-02）');

  {
    // 噪声规则：命令表 / 扩展名 / 分支与远程名 / 项目名 / 记忆层文件名，逐类从事实派生。
    // 夹具把事实造齐（package.json scripts、.mjs 文件、git 分支），才能验证「派生」而不是「硬编码」。
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.proj, 'package.json'), '{"name":"noise-fixture","scripts":{"check":"node scripts/check.mjs"}}');
    write(path.join(s.proj, 'demo.mjs'), 'export const a = 1;\n');
    for (const d of [DAYS_AGO(4), DAYS_AGO(3), DAYS_AGO(2), DAYS_AGO(1)]) {
      write(path.join(MEM(s), 'log', `${d}.md`),
        `# ${d} 工作日志\n\n## 结论 / 踩坑\n`
        + '- kom status 与 doctor 与 check 都跑过，.mjs 文件正常。\n'
        + '- git commit 前先 search，config 与 decisions 未改。\n'
        + '- RealTermAlpha 阈值按 0.8 处理，NotACommandBeta 是自定义字段。\n');
    }
    const r = kom(['reflect'], s);
    const noise = ['kom', 'status', 'doctor', 'check', 'search', 'git', 'commit', 'config', 'decisions', 'mjs'];
    const leaked = noise.filter(n => new RegExp(`^  - ${n}（`, 'm').test(r.out));
    assert('RC-02 噪声一律不提名', leaked.length === 0, `残留：${leaked.join('、')}\n${r.out}`);
    assertIncludes('RC-02 真术语不误杀', r.out, 'RealTermAlpha');
    assertIncludes('RC-02 真术语二不误杀', r.out, 'NotACommandBeta');
    // 过滤不能静默：条数与分类都要在报告里可复核
    assertIncludes('RC-02 过滤条数点名', r.out, '条噪声（');
    assertIncludes('RC-02 过滤分类点名', r.out, '命令名');
    assertIncludes('RC-02 规则来源点名', r.out, '从环境事实派生');
  }

  {
    // 写入闸：过滤后 0 候选 → 明说「无可写入词条」、退出码 0、glossary 字节不变。
    // 这条挡的是不可逆污染：glossary 同时是 expandKeywords 的唯一扩展词源。
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.proj, 'package.json'), '{"name":"noise-only","scripts":{"check":"node scripts/check.mjs"}}');
    write(path.join(s.proj, 'demo.mjs'), 'x\n');
    for (const d of [DAYS_AGO(4), DAYS_AGO(3), DAYS_AGO(2), DAYS_AGO(1)]) {
      write(path.join(MEM(s), 'log', `${d}.md`),
        `# ${d}\n\n## 结论 / 踩坑\n- kom status 与 doctor 与 .mjs 正常，check 也过。\n`);
    }
    const before = read(path.join(MEM(s), 'glossary.md'));
    const r = kom(['reflect', '--apply', '--words'], s);
    assert('RC-02 零候选退出码 0', r.code === 0, r.out + r.err);
    assertIncludes('RC-02 零候选明说', r.out, '无可写入词条');
    assert('RC-02 零候选不改 glossary', read(path.join(MEM(s), 'glossary.md')) === before);
    // 逐条交代「跳过什么、为什么」：写入闸不能只报写入数
    assertIncludes('RC-02 跳过明细带规则', r.out, '：命令名（');
  }

  {
    // 判噪回流门槛可见：只有 1 个项目判噪的词够不到 2 项目门槛，既不学也不该隐身。
    // 用全局摘要夹具（不碰真实 home）：别的项目判过 commit / token，本项目没判。
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(s.home, 'local', 'reflect', 'dismiss-export.json'),
      JSON.stringify({ schema: 1, projects: { other: { name: 'Lovebird', terms: { commit: { date: '2026-11-01' }, token: { date: '2026-11-01' } } } } }));
    for (const d of [DAYS_AGO(3), DAYS_AGO(2), DAYS_AGO(1)]) {
      write(path.join(MEM(s), 'log', `${d}.md`), `# ${d}\n\n## 结论 / 踩坑\n- 提交前先自检，token 与 commit 都要看。\n`);
    }
    const r = kom(['reflect'], s);
    assertIncludes('RC-02 单项目判噪门槛可见', r.out, '仅 1 个项目判噪');
    assertIncludes('RC-02 门槛数字来自配置', r.out, '未达 2 项目门槛');
  }
}

function G210() {
  group('结论段空转可见化与摘要截断（RC-03）');

  {
    // A：完成型日志 → 内容级提示；--note 之后不再提示（靠分区内容判定，不新增状态文件）
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r1 = kom(['log', '只写了完成'], s);
    assert('RC-03 提示不改退出码', r1.code === 0, r1.out + r1.err);
    assertIncludes('RC-03 完成型日志提示无结论', r1.out, '还没有「结论 / 踩坑」条目');
    assertIncludes('RC-03 recall 显式 LESSON 0 行', kom(['recall', '--verbose'], s).out, 'LESSON 0 条');
    assertIncludes('RC-03 status 同源指标', kom(['status', '--metrics'], s).out, '篇结论段空');
    kom(['log', '一条真结论', '--note'], s);
    assert('RC-03 补结论后不再提示', !kom(['log', '再写一条完成'], s).out.includes('还没有「结论 / 踩坑」条目'));
  }

  {
    // B：一篇 11 条结论 → 最近 1 篇取前 6 条（recall.latestLessonItems），分母给「另有 5 条」与读取路径
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const items = Array.from({ length: 11 }, (_, i) => `- 结论第 ${i + 1} 条：判断与边界`).join('\n');
    write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY}\n\n## 完成\n- 做了一件事\n\n## 结论 / 踩坑\n${items}\n`);
    const out = kom(['recall', '--verbose'], s).out;
    assertIncludes('RC-03 单篇 11 条给注入差量', out, '已注入 6 条，另有 5 条未注入');
    assertIncludes('RC-03 未注入给读取路径', out, 'log/<日期>.md 或 kom search --scope logs');
    assert('RC-03 单篇只注入前 6 条结论', (out.match(/结论第 \d+ 条/g) || []).length === 6, out);
  }

  {
    // C：截断切在标点并标注丢失量（旧实现 slice(n)+'…'，切在语义中间且不说丢了多少）
    const c1 = clipLine(`${'甲'.repeat(108)}；${'乙'.repeat(50)}`, 120);
    assert('RC-03 标点处断开', c1 === `${'甲'.repeat(108)}…（+51 字）`, c1);
    const c2 = clipLine('甲'.repeat(200), 120);
    assert('RC-03 无标点才硬切并标量', c2 === `${'甲'.repeat(120)}…（+80 字）`, c2);
    const c3 = clipLine('短句', 120);
    assert('RC-03 短于窗口不截', c3 === '短句', c3);
  }

  {
    // D：围栏识别与有序写法（B1）——`~~~` 里的 ``` 与伪条目不算结论，`1. ` 计入
    assert('B1 围栏内含 ``` 不翻转',
      countLessonItems('## 结论 / 踩坑\n~~~md\n```\n- 围栏里的假结论\n```\n~~~\n') === 0, '');
    assert('B1 有序结论计入', countLessonItems('## 结论 / 踩坑\n1. 结论一\n2. 结论二\n') === 2, '');
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const log = path.join(MEM(s), 'log', `${TODAY}.md`);
    write(log, `# ${TODAY}\n\n## 结论 / 踩坑\n\n~~~md\n\`\`\`\n- 围栏里的假结论\n\`\`\`\n~~~\n`);
    assertIncludes('B1 围栏伪条目不计入 status 统计',
      kom(['status', '--metrics'], s).out, '近 7 天结论：0 条（1 篇日志，1 篇结论段空）');
    write(log, `# ${TODAY}\n\n## 结论 / 踩坑\n\n1. 有序结论一\n2. 有序结论二\n`);
    assertIncludes('B1 有序写法计入 status 统计',
      kom(['status', '--metrics'], s).out, '近 7 天结论：2 条（1 篇日志，0 篇结论段空）');
  }
}

function G211() {
  group('经验分区整节成检索单元（RC-04）');

  const CONV = [
    '# 项目约定（conventions）', '',
    '## 代码组织', '',
    '- 2026-11-01 · src 按领域分 · 出处：团队',
    '  别名：目录分层', '',
    '## 经验 / 反模式', '',
    '### 发布仓重导出会连 .git 一起删', '',
    '- 适用：往已 git init 的导出目录重跑 export-release',
    '- 做法：覆盖导出前逐项删除并跳过 .git；整目录 rmSync 等于抹掉历史',
    '- 边界：仅覆盖带标记的自有导出目录',
    '- 置信度：高', '',
    '### 钉死的 action SHA 形似不等于真实', '',
    '- 适用：改工作流时核对离线校验',
    '- 做法：用 check:actions 校验 SHA',
    '- 边界：仅对 workflows',
    '- 置信度：中', '',
  ].join('\n');

  {
    // 切分：整节模式把一条经验收成一个 unit，四段全在 text 里；不开模式按行拆成 5 个（对照组）
    const merged = searchUnits(CONV, { exp: true }).filter(u => u.type === 'exp');
    assert('RC-04 经验整节成一个 unit', merged.length === 2, String(merged.length));
    assert('RC-04 合并 unit 含跨段全文',
      !!merged[0] && merged[0].text.includes('导出目录') && merged[0].text.includes('rmSync'),
      merged[0] && merged[0].text);
    const byLine = searchUnits(CONV).filter(u => u.type === 'list');
    assert('RC-04 不开模式仍按行切分（对照组）', byLine.length === 9, String(byLine.length));
  }

  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'), CONV);
    // 两词分属适用段与做法段：按行切分时永不命中（诊断 R-A1 的失效形态）
    assertIncludes('RC-04 跨段查询命中', kom(['search', '导出目录', 'rmSync'], s).out, 'conventions.md');
    // 一条经验只占一个命中位：原来是 5 个 unit 吃 5 个名额
    const r2 = kom(['search', '经验'], s);
    assert('RC-04 一条经验只占一个命中位', (r2.out.match(/^[0-9]+\. .*conventions\.md/gm) || []).length === 2, r2.out);
    // 经验四段结构上不可能带「别名：」续行，不该计进分母
    assertIncludes('RC-04 别名覆盖按整节算', kom(['status', '--metrics'], s).out, 'conventions 1/1');
  }
}

function G212() {
  group('检索覆盖与收窄出口（RC-06）');

  const CONV = ['# 项目约定（conventions）', '', '## 经验 / 反模式', '',
    '### 发布仓重导出会连 .git 一起删', '', '- 适用：重跑 export-release', '- 做法：跳过 .git', ''].join('\n');
  const DEC = ['# 决策', '',
    '### 2026-12-01 · 选型', '', '- 决定：采用 ZebraCache 做本地缓存', '',
    '### 2026-12-02 · 待裁决', '',
    '<<<<<<< HEAD', '', '- 决定：QuokkaTimeout 设为 30 秒', '',
    '=======', '', '- 决定：QuokkaTimeout 设为 60 秒', '',
    '>>>>>>> feature/timeout', ''].join('\n');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  write(path.join(MEM(s), 'conventions.md'), CONV);
  write(path.join(MEM(s), 'decisions.md'), DEC);

  // A：目标枚举与 scope / category 同源，owners.md 可见
  const targets = layerTargets(MEM(s), '');
  assert('RC-06 owners.md 进检索目标', targets.some(t => t.label.endsWith('owners.md')), targets.map(t => t.label).join(','));
  // 沙箱没有日志/批次卡，只有记忆层 8 个文件；本仓因有日志所以是 36 项
  assert('RC-06 目标表覆盖全部记忆层文件', targets.length === 8, targets.map(t => t.label).join(','));

  // B：收窄出口补齐——「能检索到但收不窄」也是不可用
  assertIncludes('RC-06 --scope owners 命中正本', kom(['search', 'owners', '--scope', 'owners'], s).out, 'owners.md');
  assertIncludes('RC-06 --scope conventions 命中经验', kom(['search', '经验', '--scope', 'conventions'], s).out, 'conventions.md');
  const badScope = kom(['search', 'x', '--scope', 'owner'], s);
  assertIncludes('RC-06 非法 scope 列出全部取值', badScope.out + badScope.err,
    'all|decisions|conventions|glossary|index|owners|open-loops|pitfalls|logs|batches|archive');

  // C：未裁决冲突不静默返回双侧
  const conflictOut = kom(['search', 'QuokkaTimeout'], s).out;
  assert('RC-06 冲突段不入列', !/^1\. .*decisions\.md/m.test(conflictOut), conflictOut);
  assertIncludes('RC-06 冲突跳过点名', conflictOut, '未裁决冲突块');
  assertIncludes('RC-06 块外条目仍命中', kom(['search', 'ZebraCache'], s).out, 'decisions.md');
  assertIncludes('RC-06 status 提示冲突', kom(['status', '--metrics'], s).out, '未裁决冲突块');
  // 裁决后同查询恢复
  write(path.join(MEM(s), 'decisions.md'), DEC.split('\n').filter(l => !/^(<{7}|={7}|>{7})/.test(l)).join('\n'));
  assertIncludes('RC-06 裁决后恢复命中', kom(['search', 'QuokkaTimeout'], s).out, 'decisions.md');
}

// RC-10 登记册与 --all 卫生：写侧拒脏 / 死行可见 / 同名多行按路径退册。
// 关键的一条是「真实 home + 临时目录 → 拒登记」：它证明防线在写入侧，不依赖测试自己记得用沙箱。
function G213() {
  group('登记册卫生与 --all 点名（RC-10）');

  // 临时目录判据：系统 tmp 下为真、仓库路径为假（两侧都 realpath，win 上才有意义）
  assert('RC-10 临时路径判真', isTempPath(os.tmpdir()) === true, os.tmpdir());
  assert('RC-10 仓库路径判假', isTempPath(path.join(KOM, '..', '..')) === false, KOM);

  // A. 真实 home + 临时目录项目 → 拒登记、退出码非 0、登记册字节不变
  {
    const s = sandbox({ git: true });
    const realHome = process.env.KOM_HOME ? '' : path.join(os.homedir(), '.keep-one-memory');
    if (!realHome) {
      // 本次运行本身就在沙箱 KOM_HOME 下：无法构造「真实 home」现场，跳过并明示（不静默跳过）
      assert('RC-10 真实 home 拒登记（本次运行在 KOM_HOME 下，跳过）', true, '');
    } else {
      // 只摘掉 KOM_HOME，保留 KOM_TOOLS_HOME：否则 init 的编辑器接线会落到真实 ~/.claude
      const env = { ...process.env, KOM_TOOLS_HOME: s.tools };
      delete env.KOM_HOME;
      const before = read(path.join(realHome, 'projects.md')) || '';
      const r = spawnSync(process.execPath, [KOM, 'init'], { cwd: s.proj, encoding: 'utf8', env });
      const after = read(path.join(realHome, 'projects.md')) || '';
      assert('RC-10 真实 home 拒登记退出码非 0', r.status !== 0, `${r.status} ${r.stdout || ''}${r.stderr || ''}`);
      assertIncludes('RC-10 拒绝文案点名临时目录', `${r.stdout || ''}${r.stderr || ''}`, '拒绝登记临时目录');
      assert('RC-10 拒绝后登记册字节不变', before === after, `${before.length} -> ${after.length}`);
      assert('RC-10 拒绝后真实登记册无该沙箱路径', !after.includes(path.basename(s.dir)), after.slice(0, 200));
    }
  }

  // B. 沙箱 home + 临时目录项目 → 放行（测试路径不受影响，这是本卡最大的回归风险面）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const r = kom(['init'], s);
    assert('RC-10 沙箱 home 允许登记临时项目', r.code === 0 && (read(path.join(s.home, 'projects.md')) || '').includes('| proj |'), `${r.code} ${r.out}${r.err}`);
  }

  // 死行可见：doctor 报告 + --all 点名（不静默计入 skippedUnreadable）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const reg = path.join(s.home, 'projects.md');
    const ghosts = `| ghostA | C:/No/Such/ghostA | - | .keep-memory | - | ${TODAY} |\n| ghostB | C:/No/Such/ghostB | - | .keep-memory | - | ${TODAY} |`;
    write(reg, (read(reg) || '').replace('<!-- keep-one-memory:projects:end -->', `${ghosts}\n<!-- keep-one-memory:projects:end -->`));
    const doc = kom(['doctor'], s);
    assertIncludes('RC-10 doctor 报路径缺失条数', doc.out, '2 行路径缺失');
    assertIncludes('RC-10 doctor 给出清理命令', doc.out, 'kom forget --path');
    const all = kom(['search', '接力棒', '--all'], s);
    assertIncludes('RC-10 --all 点名跳过条数', all.out, '跳过 2 个登记项');
    assertIncludes('RC-10 --all 点名具体项目', all.out, 'ghostA');
  }

  // 无死行时不留噪声：同一条 --all 查询不该出现跳过行
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    assert('RC-10 无死行时 --all 无跳过行', !kom(['search', '接力棒', '--all'], s).out.includes('个登记项'), '');
  }

  // C. 同名多行按路径退册：只删路径相同的那一行
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const reg = path.join(s.home, 'projects.md');
    const twins = `| proj | C:/No/Such/twinA | - | .keep-memory | - | ${TODAY} |\n| proj | C:/No/Such/twinB | - | .keep-memory | - | ${TODAY} |`;
    write(reg, (read(reg) || '').replace('<!-- keep-one-memory:projects:end -->', `${twins}\n<!-- keep-one-memory:projects:end -->`));
    const gone = kom(['forget', '--path', 'C:/No/Such/twinA'], s);
    assert('RC-10 forget --path 退出码 0', gone.code === 0, gone.out + gone.err);
    const after = read(reg) || '';
    assert('RC-10 forget --path 只删指定路径', !after.includes('twinA') && after.includes('twinB'), after);
    assert('RC-10 forget --path 保留项目自己的行', after.includes(path.basename(s.dir)), after);
    const miss = kom(['forget', '--path', 'C:/No/Such/nope'], s);
    assertIncludes('RC-10 未命中按路径说明', miss.out, '没有路径');
  }

  // C2. 同用 --dir + --path：名字取 --dir、行取 --path（B2）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const reg = path.join(s.home, 'projects.md');
    const rows = `| proj | C:/No/Such/twinA | - | .keep-memory | - | ${TODAY} |\n`
      + `| proj | C:/No/Such/twinB | - | .keep-memory | - | ${TODAY} |\n`
      + `| other | C:/No/Such/twinA | - | .keep-memory | - | ${TODAY} |`;
    write(reg, (read(reg) || '').replace('<!-- keep-one-memory:projects:end -->', `${rows}\n<!-- keep-one-memory:projects:end -->`));
    const r = kom(['forget', '--dir', path.join(s.dir, 'elsewhere', 'proj'), '--path', 'C:/No/Such/twinA'], s);
    assert('B2 forget 同用退出码 0', r.code === 0, r.out + r.err);
    const after = read(reg) || '';
    assert('B2 同用只删 --dir 名下且 --path 匹配的行',
      !after.includes('| proj | C:/No/Such/twinA |')
        && after.includes('| proj | C:/No/Such/twinB |')
        && after.includes('| other | C:/No/Such/twinA |'), after);
    const miss = kom(['forget', '--dir', path.join(s.dir, 'elsewhere', 'proj'), '--path', 'C:/No/Such/nope'], s);
    assertIncludes('B2 同用未命中说明按名与路径匹配', miss.out, '没有「proj」且路径为');
  }
}

export const groups = [
  { n: 209, fn: G209 },
  { n: 210, fn: G210 },
  { n: 211, fn: G211 },
  { n: 212, fn: G212 },
  { n: 213, fn: G213 },
];