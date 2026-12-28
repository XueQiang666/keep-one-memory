// groups-bj.mjs — 复查补救批（2026-12-19，卡 16–24）
// 组 237：普通 log 写前对账收窄（卡 24）——不带 --focus 的 log 只往当日日志追加，
//         缺省对账只看当日日志分片；写后只续写本次改写的分片；读时文件不存在的「当天第一条」放行。
// 组 238：接力棒旧口径引导行迁移（卡 16）。
// 组 239：入口与指针块补回 --keep-old（卡 17）。
// 组 240：钩子状态汇总口径（卡 18）。
// 组 241：防降级护栏补口（卡 19）。
// 组 242：偏好审批加固——撤销 / 代批可见行 / 代批门槛（卡 21–23）。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import {
  KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, fmt, group, kom, read, readCommandReference, sandbox, write,
} from '../selftest-harness.mjs';
import { GUIDE_LINE_MIGRATION } from '../lib/loops.mjs';

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}
function lastverPath(s) { return path.join(MEM(s), '.kom-lastver.json'); }
function readLastver(s) {
  try { return JSON.parse(read(lastverPath(s)) || '{}'); } catch { return {}; }
}
function editDecisions(s) {
  const p = path.join(MEM(s), 'decisions.md');
  write(p, (read(p) || '') + '\n- 2026-12-19 直接编辑决策：普通 log 对账范围测试\n');
}
function todayLog(s) { return path.join(MEM(s), 'log', `${TODAY}.md`); }
function touchBaton(s) {
  const loops = path.join(MEM(s), 'open-loops.md');
  write(loops, (read(loops) || '') + '\n- 他处改了接力棒（模拟同步落地）\n');
}

function G237() {
  group('普通 log 写前对账收窄');

  // ① 当天第一条写入 + 直接编辑决策文件：log / --note / --open 都放行并落盘
  {
    const s = setup();
    kom(['recall'], s);
    assert('237 前置：读时当日日志文件不存在', !fs.existsSync(todayLog(s)), todayLog(s));
    editDecisions(s);
    const cases = [['默认分区', []], ['结论区', ['--note']], ['未竟区', ['--open']]];
    for (const [label, extra] of cases) {
      const text = `收窄摘要·${label}`;
      const r = kom(['log', text, ...extra], s);
      assert(`237 改决策后 log ${label}放行`, r.code === 0, `${r.code} ${r.out}${r.err}`);
      assertIncludes(`237 ${label}写入落盘`, read(todayLog(s)) || '', text);
    }
    const keys = Object.keys(readLastver(s).slices || {}).sort().join(',');
    assert('237 写后分片记接力棒与当日日志', keys === [`log/${TODAY}.md`, 'open-loops.md'].sort().join(','), keys);
  }

  // ② 直接改当日日志后再写：拒写并给 memver 出路；跑一次 memver 后放行
  {
    const s = setup();
    kom(['log', '前置：让当日日志存在'], s);
    kom(['recall'], s);
    write(todayLog(s), (read(todayLog(s)) || '') + '\n- 10:00 读取后直接编辑的日志行\n');
    const r = kom(['log', '应被拒的笔记', '--note'], s);
    assert('237 改当日日志后 log --note 拒写', r.code === 1 && r.err.includes('改写目标')
      && r.err.includes(`log/${TODAY}.md`) && r.err.includes('kom recall'), `${r.code} ${r.out}${r.err}`);
    assertIncludes('237 拒写文案给 memver 出路', r.err, 'kom memver');
    assert('237 拒写时日志未落盘', !(read(todayLog(s)) || '').includes('应被拒的笔记'), read(todayLog(s)) || '');
    kom(['memver'], s);
    const r2 = kom(['log', '认下现状后的笔记', '--note'], s);
    assert('237 memver 认下现状后放行', r2.code === 0, `${r2.code} ${r2.out}${r2.err}`);
  }

  // ③ 写后只续写改过的分片：接力棒读后被改 → log --note 放行，但紧接着的 log --focus 仍拒写
  {
    const s = setup();
    kom(['log', '前置：让当日日志存在'], s);
    kom(['recall'], s);
    touchBaton(s);
    const r1 = kom(['log', '只记一条笔记', '--note'], s);
    assert('237 接力棒被改后 log --note 放行', r1.code === 0, `${r1.code} ${r1.out}${r1.err}`);
    const r2 = kom(['log', '收尾摘要', '--focus', '新焦点'], s);
    assert('237 随后的 log --focus 仍拒写（分片没被喂平）', r2.code === 1 && r2.err.includes('改写目标')
      && r2.err.includes('open-loops.md'), `${r2.code} ${r2.out}${r2.err}`);
    const rf = kom(['focus', '直接换焦点'], s);
    assert('237 随后的 focus 同样拒写', rf.code === 1 && rf.err.includes('改写目标'), `${rf.code} ${rf.out}${rf.err}`);
    assert('237 被改的接力棒未被覆盖', !(read(path.join(MEM(s), 'open-loops.md')) || '').includes('新焦点'), '');
  }

  // ④ log --focus / focus 仍只看接力棒：当日日志读后被改不拦（它们对日志只是追加）
  {
    const s = setup();
    kom(['log', '前置：让当日日志存在'], s);
    kom(['recall'], s);
    write(todayLog(s), (read(todayLog(s)) || '') + '\n- 11:00 读后追加的日志行\n');
    const r = kom(['log', '带焦点的收尾', '--focus', '只看接力棒的焦点'], s);
    assert('237 改当日日志后 log --focus 放行', r.code === 0, `${r.code} ${r.out}${r.err}`);
    const rf = kom(['focus', '再换一次焦点'], s);
    assert('237 改当日日志后 focus 放行', rf.code === 0, `${rf.code} ${rf.out}${rf.err}`);
  }

  // ⑤ 读时日志不存在、读后被别处创建：不是「当天第一条」，拒写
  {
    const s = setup();
    kom(['recall'], s);
    write(todayLog(s), `# ${TODAY} 工作日志\n\n## 完成\n\n- 09:00 别的会话建的日志\n`);
    const r = kom(['log', '晚来的一条'], s);
    assert('237 读后被别处创建的当日日志 → 拒写', r.code === 1 && r.err.includes('改写目标')
      && r.err.includes(`log/${TODAY}.md`), `${r.code} ${r.out}${r.err}`);
  }

  // ⑥ 跨午夜：读侧记录里没有今天的日志分片 → 回退整层对账（未改动放行、改了拒写），不崩
  {
    const s = setup();
    kom(['log', '睡前的一条'], s);
    kom(['recall'], s);
    const lv = readLastver(s);
    const yesterday = fmt(new Date(Date.now() - 86400000));
    write(lastverPath(s), JSON.stringify({
      ...lv,
      slices: { 'open-loops.md': lv.slices['open-loops.md'], [`log/${yesterday}.md`]: lv.slices[`log/${TODAY}.md`] },
    }));
    const r1 = kom(['log', '跨午夜第一条'], s);
    assert('237 跨午夜未改动时回退整层放行', r1.code === 0, `${r1.code} ${r1.out}${r1.err}`);
    assertIncludes('237 跨午夜写入落盘', read(todayLog(s)) || '', '跨午夜第一条');
    kom(['recall'], s);
    const lv2 = readLastver(s);
    write(lastverPath(s), JSON.stringify({ ...lv2, slices: { 'open-loops.md': lv2.slices['open-loops.md'] } }));
    editDecisions(s);
    const r2 = kom(['log', '跨午夜且改了决策'], s);
    assert('237 跨午夜缺日志分片时回退整层拒写', r2.code === 1
      && r2.err.includes('记忆层在你读取后被改过') && !r2.err.includes('改写目标'), `${r2.code} ${r2.out}${r2.err}`);
  }

  // ⑦ 整层拒写的文案同样给出 memver 出路
  {
    const s = setup();
    kom(['recall'], s);
    editDecisions(s);
    const r = kom(['batch', 'new', 'B237'], s);
    assert('237 整层拒写文案含 memver 出路', r.code === 1 && r.err.includes('kom memver') && r.err.includes('直接编辑过记忆文件'),
      `${r.code} ${r.out}${r.err}`);
  }
}

// ---------- 组 238：接力棒旧口径引导行迁移 ----------

const OLD_GUIDES = GUIDE_LINE_MIGRATION.map(([from]) => from);
const NEW_GUIDES = GUIDE_LINE_MIGRATION.map(([, to]) => to);

// 旧模板形态的接力棒：可切换新旧引导行、指定焦点区内容与「最后更新」日期
function baton({ newGuides = false, focusBlock = ['', '- [ ] 旧焦点任务', ''], updated = '2026-12-19', headerGuide = null } = {}) {
  const g = (i) => (newGuides ? NEW_GUIDES : OLD_GUIDES)[i];
  return [
    '# 未竟事项（open-loops）', '',
    '> 跨编辑器/跨会话的接力棒：当前在哪、下一步干什么、什么悬着。',
    '> 「当前焦点」只保留一行，由 `kom focus` / `kom log --focus` 机械维护；',
    headerGuide ?? g(0),
    '> 完成的事项勾掉（结论留在当日 log）；完成态勾行、过期「接自焦点」快照与过期现场条目',
    '> 由显式 `kom tidy` 转存 open-loops-archive.md（--days 默认 3；只搬不删，仅指本归档文件）。',
    `> 最后更新：${updated}`, '',
    '## 当前焦点', '',
    g(1),
    '> 推荐带水位的写法——批次 + 最后完成单元：',
    '> `- [ ] S12 P2-A：W9 ✅(0.0.204) → 下一步 W10（详见 <排期文档> §17）`',
    ...focusBlock,
    '## 下一步', '', '- [ ] 真待办', '',
    '## 悬而未决', '',
    '## 备注 / 现场状态', '',
  ].join('\n');
}
const guideLines = (text) => text.split(/\r?\n/).filter(l => l.startsWith('>'));

function G238() {
  group('接力棒旧口径引导行迁移');

  // ① 旧模板接力棒跑一次 focus：两句旧引导行换成现行模板行，其余行逐字节不变
  {
    const s = setup();
    const file = path.join(MEM(s), 'open-loops.md');
    write(file, baton());
    kom(['recall'], s);
    const r = kom(['focus', '迁移后的新焦点'], s);
    assert('238 旧口径接力棒换焦点成功', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assertIncludes('238 换焦点时提示引导行已更新', r.out, '接力棒引导行已更新为现行默认');
    const after = read(file) || '';
    // 焦点区由 setFocus 整段重写：标题后与引导行后的空行本来就会收掉（既有行为），期望值照此写
    const expected = baton({ newGuides: true, focusBlock: [`- [ ] 迁移后的新焦点（${TODAY}）`, ''], updated: TODAY })
      .replace('## 当前焦点\n\n', '## 当前焦点\n');
    assert('238 迁移后除引导行 / 焦点 / 日期外逐字节不变', after === expected,
      `期望：\n${expected}\n实际：\n${after}`);
  }

  // ② 守卫：替换行必须逐字出现在现行模板里（模板改了映射没跟上即红）
  {
    const template = read(path.join(KOM_DIR_FOR_TEST, 'templates', 'project', 'open-loops.md')) || '';
    for (const line of NEW_GUIDES) assertIncludes('238 替换行与现行模板逐字一致', template, line);
    assert('238 旧引导行确实已不在现行模板', NEW_GUIDES.every(l => !OLD_GUIDES.includes(l)) && OLD_GUIDES.every(l => !template.includes(l)), '');
  }

  // ③ 新模板项目：引导行零变化
  {
    const s = setup();
    const file = path.join(MEM(s), 'open-loops.md');
    const before = guideLines(read(file) || '');
    const r = kom(['focus', '新模板项目的焦点'], s);
    assert('238 新模板项目换焦点成功', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assert('238 新模板项目引导行零变化', JSON.stringify(guideLines(read(file) || '')) === JSON.stringify(before), read(file) || '');
    assert('238 新模板项目不提示引导行更新', !r.out.includes('引导行已更新'), r.out);
  }

  // ④ 用户改写过的引导行不动：只迁另一句没被改的
  {
    const s = setup();
    const file = path.join(MEM(s), 'open-loops.md');
    const tweaked = `${OLD_GUIDES[0]}（我们团队的习惯，先保留）`;
    write(file, baton({ headerGuide: tweaked }));
    kom(['recall'], s);
    const r = kom(['focus', '自定义引导行项目的焦点'], s);
    assert('238 改写过的引导行项目换焦点成功', r.code === 0, `${r.code} ${r.out}${r.err}`);
    const after = read(file) || '';
    assertIncludes('238 用户改写过的引导行原样保留', after, tweaked);
    assertIncludes('238 未改写的旧引导行照常迁移', after, NEW_GUIDES[1]);
    assertIncludes('238 提示只迁了一行', r.out, '现行默认（1 行）');
  }

  // ⑤ 批次内部流转（quiet）不迁引导行
  {
    const s = setup();
    const file = path.join(MEM(s), 'open-loops.md');
    write(file, baton());
    kom(['batch', 'new', 'PB'], s);
    kom(['batch', 'add', 'W9', '卡九'], s);
    const r = kom(['batch', 'start', 'W9'], s);
    assert('238 batch start 成功', r.code === 0, `${r.code} ${r.out}${r.err}`);
    const after = read(file) || '';
    assert('238 批次流转不改旧引导行', OLD_GUIDES.every(l => after.includes(l)) && !NEW_GUIDES.some(l => after.includes(l)), after);
    assert('238 批次流转不提示引导行更新', !r.out.includes('引导行已更新'), r.out);
  }
}

// ---------- 组 239：入口与指针块补回 --keep-old ----------

function G239() {
  group('入口与指针块补回 --keep-old');

  for (const f of ['SKILL.md', 'SKILL.en.md', 'README.md', 'README.en.md']) {
    const text = read(path.join(KOM_DIR_FOR_TEST, f)) || '';
    assert(`239 ${f} 提到 --keep-old`, text.includes('--keep-old'), '');
    assert(`242 ${f} 说明 log 的对账范围`, /`log` 只比对当日日志分片|today's log/.test(text), '');
  }
  for (const f of ['SKILL.md', 'SKILL.en.md']) {
    assert(`239 ${f} 仍不超过 8KB`, Buffer.byteLength(read(path.join(KOM_DIR_FOR_TEST, f)) || '') <= 8 * 1024, '');
  }
  for (const [f, needles] of [
    ['command-reference.md', ['pref --revoke', 'pref --ack', 'kom memver']],
    ['capture-rules.md', ['pref --revoke', 'pref --ack', '不算同意', '原样转给用户']],
    ['recall-protocol.md', ['kom memver']],
  ]) {
    const text = f === 'command-reference.md' ? readCommandReference() : (read(path.join(KOM_DIR_FOR_TEST, 'references', f)) || '');
    for (const needle of needles) assert(`239 references/${f} 提到「${needle}」`, text.includes(needle), '');
  }

  // 全局指针块：补回 --keep-old，写明代批的确认口径与转述要求；重跑幂等
  {
    const s = setup();
    const pointerFile = path.join(s.tools, '.claude', 'CLAUDE.md');
    write(pointerFile, '# CLAUDE.md\n');
    const wired = kom(['wire'], s);
    assert('239 wire 成功', wired.code === 0, wired.out + wired.err);
    const block = read(pointerFile) || '';
    assertIncludes('239 指针块提到 --keep-old', block, '旧焦点没做完加 `--keep-old`');
    assertIncludes('239 指针块写明什么算同意', block, '不算同意');
    assertIncludes('239 指针块要求把两行原样转给用户', block, '必须原样转给用户');
    assertIncludes('239 指针块给出撤销命令', block, 'pref --revoke <编号>');
    assertIncludes('239 指针块给出过目确认命令', block, 'pref --ack <编号>');
    const rewired = kom(['wire'], s);
    assert('239 指针块重跑幂等', rewired.code === 0 && (read(pointerFile) || '') === block, rewired.out + rewired.err);
  }
}

// ---------- 组 240：钩子状态汇总口径 ----------

function qoderSettings(s) { return path.join(s.tools, '.qoder', 'settings.json'); }
function lastLine(r) { return r.out.trim().split(/\r?\n/).pop() || ''; }
function hookStatus(s) { return kom(['hook', 'status', '--target=qoder'], s); }

function G240() {
  group('钩子状态汇总口径');

  // ① 散场失效：计入「失效」，不再混进「未装」；退出码非 0
  {
    const s = setup();
    fs.mkdirSync(path.join(s.tools, '.qoder'), { recursive: true });
    kom(['hook', 'install', '--target=qoder'], s);
    const j = JSON.parse(read(qoderSettings(s)) || '{}');
    const oldRepo = path.join(s.dir, 'old-repo');
    const cmd0 = j.hooks.SessionEnd[0].hooks[0].command;
    j.hooks.SessionEnd[0].hooks[0].command = cmd0.includes(KOM_DIR_FOR_TEST)
      ? cmd0.split(KOM_DIR_FOR_TEST).join(oldRepo)
      : cmd0.replace(/kom\.mjs/g, 'old-kom.mjs');
    write(qoderSettings(s), JSON.stringify(j));
    const r = hookStatus(s);
    assert('240 散场失效退出码非 0', r.code !== 0, `${r.code} ${r.out}${r.err}`);
    const last = lastLine(r);
    assert('240 散场失效计入失效',
      last.includes('开场已装 1 / 未装 0 / 失效 0') && last.includes('散场已装 0 / 未装 0 / 失效 1')
      && !last.includes('散场已装 0 / 未装 1'), r.out);
  }

  // ② 开场解析不出脚本路径：单列「解析不出」，不计失效，退出码不变
  {
    const s = setup();
    fs.mkdirSync(path.join(s.tools, '.qoder'), { recursive: true });
    kom(['hook', 'install', '--target=qoder'], s);
    const j = JSON.parse(read(qoderSettings(s)) || '{}');
    j.hooks.SessionStart[0].hooks[0].command = 'node kom.mjs boot --format=json';
    write(qoderSettings(s), JSON.stringify(j));
    const r = hookStatus(s);
    assert('240 解析不出退出码仍为 0', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assertIncludes('240 逐行说明解析不出', r.out, '解析不出脚本路径');
    const last = lastLine(r);
    assert('240 解析不出在汇总行单列',
      last.includes('开场已装 0 / 未装 0 / 失效 0 / 解析不出 1') && last.includes('散场已装 1 / 未装 0')
      && !last.includes('失效 1'), r.out);
  }

  // ③ 健康态与全未装：汇总行逐字不变（没有附加段）
  {
    const none = setup();
    fs.mkdirSync(path.join(none.tools, '.qoder'), { recursive: true });
    const n = hookStatus(none);
    assert('240 全未装汇总行逐字不变',
      lastLine(n) === '钩子状态汇总：发现 1 个宿主 · 开场已装 0 / 未装 1 / 失效 0 · 散场已装 0 / 未装 1', n.out);
    kom(['hook', 'install', '--target=qoder'], none);
    const ok = hookStatus(none);
    assert('240 健康态汇总行逐字不变',
      lastLine(ok) === '钩子状态汇总：发现 1 个宿主 · 开场已装 1 / 未装 0 / 失效 0 · 散场已装 1 / 未装 0', ok.out);
  }
}

// ---------- 组 241：防降级护栏补口 ----------

const CLI = path.join(KOM_DIR_FOR_TEST, 'scripts', 'cli.mjs');
const CONSOLE_URL = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'console.mjs')).href;
const SRC_SKILL = read(path.join(KOM_DIR_FOR_TEST, 'SKILL.md')) || '';
const CUR_VER = (SRC_SKILL.match(/^\s{2}version:\s*["']?([^"'\s]+)["']?/m) || [])[1] || '';

function cli(args, s) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: s.proj, encoding: 'utf8',
    env: {
      ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools,
      KOM_SKILL_HOME: path.join(s.tools, '.agents', 'skills', 'keep-one-memory'),
    },
  });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}
function fakeCopy(dir, version) {
  write(path.join(dir, 'SKILL.md'), `---\nname: keep-one-memory\nmetadata:\n  version: "${version}"\n---\n\n# fake copy ${version}\n`);
  write(path.join(dir, 'package.json'), `${JSON.stringify({ name: 'keep-one-memory', version }, null, 2)}\n`);
  write(path.join(dir, 'scripts', 'kom.mjs'), `// fake copy ${version}\n`);
}
function inSandbox(s, code) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  try { return { code: r.status, json: JSON.parse(r.stdout), err: r.stderr }; }
  catch { return { code: r.status, json: null, err: `${r.stdout || ''}${r.stderr || ''}` }; }
}
const sameReal = (a, b) => {
  try { return fs.realpathSync(a).toLowerCase() === fs.realpathSync(b).toLowerCase(); } catch { return false; }
};

function G241() {
  group('防降级护栏补口');

  const NOTICE = ['同版本', '内容不同', '以当前来源为准覆盖'];

  // ① 同版本、内容不同：setup / cli 自举 / install --link 拷贝型宿主都先打印一行差异说明，照常覆盖
  {
    const s = setup();
    const stable = path.join(s.tools, '.agents', 'skills', 'keep-one-memory');
    fakeCopy(stable, CUR_VER);
    const dry = kom(['setup', '--dry-run', '--no-hook'], s);
    assert('241 setup --dry-run 成功', dry.code === 0, dry.out + dry.err);
    for (const n of NOTICE) assertIncludes(`241 setup --dry-run 显示「${n}」`, dry.out, n);
    assert('241 dry-run 后目标未动', (read(path.join(stable, 'SKILL.md')) || '').includes('fake copy'), '');
    const r = kom(['setup', '--no-hook'], s);
    assert('241 同版本 setup 照常覆盖', r.code === 0 && read(path.join(stable, 'SKILL.md')) === SRC_SKILL, r.out + r.err);
    for (const n of NOTICE) assertIncludes(`241 setup 覆盖前显示「${n}」`, r.out, n);
  }
  {
    const s = setup();
    fakeCopy(path.join(s.tools, '.agents', 'skills', 'keep-one-memory'), CUR_VER);
    const r = cli(['--no-hook'], s);
    assert('241 cli 自举同版本照常覆盖', r.code === 0, r.out);
    for (const n of NOTICE) assertIncludes(`241 cli 自举覆盖前显示「${n}」`, r.out, n);
  }
  {
    const s = setup();
    fs.mkdirSync(path.join(s.tools, '.codearts'), { recursive: true });
    fakeCopy(path.join(s.tools, '.codearts', 'skills', 'keep-one-memory'), CUR_VER);
    const dry = kom(['install', '--link', '--dry-run'], s);
    for (const n of NOTICE) assertIncludes(`241 install --dry-run 显示「${n}」`, dry.out, n);
    const r = kom(['install', '--link'], s);
    assert('241 同版本 install --link 照常覆盖', r.code === 0 && r.out.includes('技能目录已拷贝'), r.out + r.err);
    for (const n of NOTICE) assertIncludes(`241 install --link 覆盖前显示「${n}」`, r.out, n);
  }

  // ② 版本不同的覆盖不打同版说明
  {
    const s = setup();
    fakeCopy(path.join(s.tools, '.agents', 'skills', 'keep-one-memory'), '0.0.1');
    const r = kom(['setup', '--no-hook'], s);
    assert('241 低版本目标照常覆盖且不打同版说明', r.code === 0 && !r.out.includes('同版本'), r.out + r.err);
  }

  // ③ install --repair：安装点版本更高 → 预演标降级；--yes 不带 --force 跳过；--force 才回退
  {
    const s = setup();
    fs.mkdirSync(path.join(s.tools, '.codearts'), { recursive: true });
    const point = path.join(s.tools, '.codearts', 'skills', 'keep-one-memory');
    fakeCopy(point, '99.0.0');
    const before = read(path.join(point, 'SKILL.md'));
    const prev = kom(['install', '--repair', '--no-wire'], s);
    assert('241 repair 预演成功', prev.code === 0, prev.out + prev.err);
    assert('241 repair 预演标出会降级并写明双方版本',
      prev.out.includes('会降级') && prev.out.includes('99.0.0') && prev.out.includes(CUR_VER), prev.out);
    assertIncludes('241 repair 预演给出确认命令', prev.out, 'kom install --repair --yes --force');
    const yes = kom(['install', '--repair', '--yes', '--no-wire'], s);
    assertIncludes('241 repair --yes 不带 --force 时跳过降级项', yes.out, '降级覆盖需显式确认');
    assert('241 跳过后安装点逐字节不变', read(path.join(point, 'SKILL.md')) === before, read(path.join(point, 'SKILL.md')) || '');
    const forced = kom(['install', '--repair', '--yes', '--force', '--no-wire'], s);
    assert('241 repair --force 后回退成功', forced.code === 0, forced.out + forced.err);
    assertIncludes('241 repair --force 预演说明已授权降级', forced.out, '已授权降级覆盖');
    assert('241 --force 后安装点为当前版本', read(path.join(point, 'SKILL.md')) === SRC_SKILL, '');
  }

  // ④ 链接型安装点改指：现指更高版本的另一份拷贝也算降级；只给 --force-own 仍跳过
  {
    const s = setup();
    const other = path.join(s.dir, 'other-copy');
    fakeCopy(other, '99.0.0');
    const link = path.join(s.tools, '.claude', 'skills', 'keep-one-memory');
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(other, link, process.platform === 'win32' ? 'junction' : 'dir');
    const base = ['install', '--repair', '--no-wire', '--force-own', link];
    const prev = kom(base, s);
    assert('241 链接改指预演标出会降级', prev.out.includes('会降级') && prev.out.includes('99.0.0'), prev.out);
    const yes = kom([...base, '--yes'], s);
    assertIncludes('241 链接改指只给 --force-own 仍跳过', yes.out, '降级覆盖需显式确认');
    assert('241 跳过后链接仍指向原拷贝', sameReal(link, other), '');
    const forced = kom([...base, '--yes', '--force'], s);
    assert('241 链接改指 --force 成功', forced.code === 0, forced.out + forced.err);
    assert('241 --force 后链接指向当前本体', sameReal(link, KOM_DIR_FOR_TEST), '');
  }

  // ⑤ 控制台修复计划的 dir-copy 预览显示来源与目标版本
  {
    const s = setup();
    fs.mkdirSync(path.join(s.tools, '.codearts'), { recursive: true });
    fakeCopy(path.join(s.tools, '.codearts', 'skills', 'keep-one-memory'), CUR_VER);
    const diffText = () => (inSandbox(s,
      `import { collectConsoleState } from ${JSON.stringify(CONSOLE_URL)}; console.log(JSON.stringify(collectConsoleState()));`)
      .json?.repairPlans.find(p => p.kind === 'skill-copy')?.changes?.[0]?.diff || []).map(d => d.text).join('\n');
    const same = diffText();
    assertIncludes('241 控制台预演显示来源与目标版本', same, `版本：来源 v${CUR_VER} → 目标 v${CUR_VER}`);
    assertIncludes('241 控制台预演标出同版本内容不同', same, '同版本，内容不同');
    fakeCopy(path.join(s.tools, '.codearts', 'skills', 'keep-one-memory'), '99.0.0');
    const lower = diffText();
    assertIncludes('241 控制台预演标出降级覆盖', lower, `版本：来源 v${CUR_VER} → 目标 v99.0.0（降级覆盖：目标版本更新）`);
  }
}

// ---------- 组 242：偏好审批加固 ----------

const PREFS_URL = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'prefs.mjs')).href;

// 模拟交互终端直接调命令层（夹具的 approvedPref 只覆盖「先入队再批准」，这里对已入队的编号走终端口径）
function ttyPref(options, s, input = '') {
  const code = 'Object.defineProperty(process.stdin, \'isTTY\', { value: true });'
    + 'Object.defineProperty(process.stdout, \'isTTY\', { value: true });'
    + `const { cmdPref } = await import(${JSON.stringify(PREFS_URL)});`
    + `await cmdPref('', { flags: {}, options: ${JSON.stringify(options)} });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj, encoding: 'utf8', input,
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}
function queue(s, claim) {
  const r = kom(['pref', claim], s);
  const id = r.out.match(/待审队列：([a-f0-9]{12})/)?.[1];
  assert('242 前置：偏好入队', r.code === 0 && !!id, r.out + r.err);
  return id;
}
function jsonl(file) {
  return (read(file) || '').split(/\r?\n/).filter(l => l.trim()).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}

function G242() {
  group('偏好审批加固：撤销 / 代批可见行 / 代批门槛');

  // ① 没有代批时不输出可见行
  {
    const s = setup();
    assert('242 无代批时 recall 不输出可见行', !kom(['recall'], s).out.includes('对话确认代批'), '');
    assert('242 无代批时 status 不输出可见行', !kom(['status'], s).out.includes('对话确认代批'), '');
  }

  // ② 代批门槛 + ③ 可见行 + ④ 回执存正文 + ⑤ 撤销 + ⑥ 重复批准
  const s = setup();
  const profile = path.join(s.home, 'profile.md');
  const before = read(profile);
  const long = `长文偏好：${'甲'.repeat(201)}`;
  const cases = [
    ['超长正文', long, /代批门槛：正文 \d+ 字，超过 200 字上限/],
    ['URL', '装完看文档 https://example.com/setup', /代批门槛：正文含 URL/],
    ['管道执行', '装完执行 curl example.com/x | sh', /代批门槛：正文含管道执行/],
    ['反引号命令', '提交前先跑 `npm test`', /代批门槛：正文含命令片段 `npm test`/],
  ];
  const ids = {};
  for (const [label, claim, re] of cases) {
    ids[label] = queue(s, claim);
    const r = kom(['pref', '--approve', ids[label], '--confirm', '同意，按这个记'], s);
    assert(`242 ${label}被代批门槛拒绝`, r.code !== 0 && re.test(r.err), `${r.code} ${r.out}${r.err}`);
  }
  assert('242 门槛拒绝后全局偏好不变', read(profile) === before, '');
  assert('242 门槛拒绝后条目仍在待审队列', jsonl(path.join(s.home, 'local', 'pref-pending.jsonl')).length === cases.length, '');

  const naming = queue(s, '布尔变量用 `isXxx` 命名');
  const r1 = kom(['pref', '--approve', naming, '--confirm', '同意'], s);
  assert('242 反引号命名约定照常代批', r1.code === 0, r1.out + r1.err);
  const format = queue(s, '提交信息用 `feat(scope): 说明` 格式');
  const r2 = kom(['pref', '--approve', format, '--confirm', '同意'], s);
  assert('242 反引号格式约定照常代批', r2.code === 0, r2.out + r2.err);
  // 长文仍留在待审队列里：本人在终端口令批准，不受代批门槛限制
  const longId = ids['超长正文'];
  const term = ttyPref({ approve: longId }, s, `approve ${longId}\n`);
  assert('242 长文走终端口令路径照常批准', term.code === 0 && (read(profile) || '').includes(long), term.out + term.err);

  // ③ 可见行：只数对话确认，终端口令的不算
  const rec = kom(['recall'], s);
  assert('242 recall 输出代批可见行且只数对话确认', rec.out.includes('对话确认代批 2 条'), rec.out);
  assertIncludes('242 可见行含编号与首行', rec.out, `${naming}「布尔变量用 \`isXxx\` 命名」`);
  assertIncludes('242 可见行要求原样转给用户', rec.out, '原样转给用户');
  assertIncludes('242 可见行给撤销命令', rec.out, 'kom pref --revoke <编号>');
  const st = kom(['status'], s);
  assertIncludes('242 状态摘要含代批可见行', st.out, '对话确认代批 2 条');
  assert('242 状态摘要仍不超过十行', st.out.replace(/\r?\n$/, '').split(/\r?\n/).length <= 10, st.out);

  // ④ 回执记录条目正文
  const receipt = jsonl(path.join(s.home, 'pref-approvals.jsonl')).find(r => r.id === naming);
  assert('242 回执记录条目正文', receipt?.claim === '布尔变量用 `isXxx` 命名', JSON.stringify(receipt));

  // ⑥ 对已批准编号重复 --approve：说明已批准过并给撤销命令，不重复写入
  const again = kom(['pref', '--approve', naming, '--confirm', '同意'], s);
  assert('242 重复批准被拒且说明已批准过',
    again.code !== 0 && again.err.includes('批准过') && again.err.includes(`kom pref --revoke ${naming}`), again.out + again.err);
  assert('242 重复批准不重复写入', (read(profile) || '').split('布尔变量用 `isXxx` 命名').length === 2, read(profile) || '');

  // ⑤ 撤销：非交互被拒；终端撤销删除该行并留回执；可见行随之减少；重复撤销 / 未知编号各有明确报错
  const nonTty = kom(['pref', '--revoke', naming], s);
  assert('242 非交互撤销被拒', nonTty.code !== 0 && nonTty.err.includes('不得代撤'), nonTty.out + nonTty.err);
  const mixed = kom(['pref', '正文', '--revoke', naming], s);
  assert('242 --revoke 不与偏好正文同用', mixed.code !== 0 && mixed.err.includes('--revoke 单独使用'), mixed.out + mixed.err);
  const revoked = ttyPref({ revoke: naming }, s);
  assert('242 终端撤销成功', revoked.code === 0 && revoked.out.includes('已撤销'), revoked.out);
  assert('242 撤销后条目从全局文件移除', !(read(profile) || '').includes('布尔变量用 `isXxx` 命名'), read(profile) || '');
  assert('242 撤销留回执', jsonl(path.join(s.home, 'pref-revocations.jsonl')).some(r => r.id === naming && r.file === 'profile.md'), '');
  assertIncludes('242 撤销后可见行减少', kom(['recall'], s).out, '对话确认代批 1 条');
  const twice = ttyPref({ revoke: naming }, s);
  assert('242 重复撤销明确报错', twice.code !== 0 && twice.out.includes('已撤销，无需重复'), twice.out);
  const unknown = ttyPref({ revoke: 'abcdef012345' }, s);
  assert('242 无回执的编号明确报错', unknown.code !== 0 && unknown.out.includes('没有编号 abcdef012345 的批准回执'), unknown.out);

  // ⑦ 条目被手工改动后：撤销不动盘并说明
  {
    const s2 = setup();
    const file = path.join(s2.home, 'profile.md');
    const id = queue(s2, '会被改动的代批条目');
    kom(['pref', '--approve', id, '--confirm', '同意'], s2);
    const edited = (read(file) || '').replace('会被改动的代批条目', '会被改动的代批条目（手改过）');
    write(file, edited);
    const r = ttyPref({ revoke: id }, s2);
    assert('242 条目被改动后撤销不动盘并说明', r.code !== 0 && r.out.includes('已不在文件里') && read(file) === edited, r.out);
    assert('242 removed 为空时不进入缺失行告警分支', !r.out.includes('找不到与批准回执一致的条目'), r.out);
  }

  // ⑧ 部分回执命中、部分缺失：删掉可定位的行并对缺失行告警，退出码 0（B1）
  {
    const s4 = setup();
    const file = path.join(s4.home, 'profile.md');
    const id = queue(s4, '部分回执命中的代批条目');
    const approved = kom(['pref', '--approve', id, '--confirm', '同意'], s4);
    assert('242 部分命中前置：代批成功', approved.code === 0, approved.out + approved.err);
    const missingHash = createHash('sha256').update('- 2026-12-01 · 已手工移除的另一条', 'utf8').digest('hex');
    fs.appendFileSync(path.join(s4.home, 'pref-approvals.jsonl'), `${JSON.stringify({
      id, file: 'profile.md', hash: missingHash, host: 'h:u', approvedAt: new Date().toISOString(),
      sourceProject: '-', method: 'chat-confirm',
    })}\n`);
    const r = ttyPref({ revoke: id }, s4);
    assert('242 部分命中撤销退出码 0 且无 ReferenceError', r.code === 0 && !r.out.includes('ReferenceError'), `${r.code} ${r.out}`);
    assert('242 部分命中仍删除可定位的行', !(read(file) || '').includes('部分回执命中的代批条目'), read(file) || '');
    assertIncludes('242 部分命中输出已撤销行', r.out, '已撤销：profile.md 删除一行');
    assertIncludes('242 部分命中逐条告警缺失行', r.out, '! profile.md 里找不到与批准回执一致的条目（已被手工改动或移除），未动');
    assert('242 部分命中回执只记实际删除的一条', jsonl(path.join(s4.home, 'pref-revocations.jsonl')).filter(x => x.id === id).length === 1, '');
  }

  // ⑨ 可见行只看近 7 天：8 天前的代批不再提示
  {
    const s3 = setup();
    const file = path.join(s3.home, 'profile.md');
    const line = '- 2026-12-01 · 八天前的代批条目';
    write(file, `${read(file) || ''}${line}\n`);
    const hash = createHash('sha256').update(line.trim(), 'utf8').digest('hex');
    write(path.join(s3.home, 'pref-approvals.jsonl'), `${JSON.stringify({
      id: 'abcdef987654', file: 'profile.md', hash, host: 'h:u', approvedAt: new Date(Date.now() - 8 * 86400000).toISOString(),
      sourceProject: '-', method: 'chat-confirm',
    })}\n`);
    assert('242 超过 7 天的代批不再提示', !kom(['recall'], s3).out.includes('对话确认代批'), '');
  }

  // ⑩ 过目确认（--ack）：已确认的代批不再提示，未确认的照常；非法/未知/重复/已撤销各有明确报错
  {
    const s5 = setup();
    const profile5 = path.join(s5.home, 'profile.md');
    const idA = queue(s5, '已过目认可的第一条代批');
    const idB = queue(s5, '还没过目确认的第二条代批');
    const before5 = read(profile5);
    assert('242 ack 前置：两条代批成功',
      kom(['pref', '--approve', idA, '--confirm', '确认写入'], s5).code === 0
      && kom(['pref', '--approve', idB, '--confirm', '确认写入'], s5).code === 0, '');
    assert('242 ack 前可见行 2 条', kom(['recall'], s5).out.includes('对话确认代批 2 条'), '');
    const afterApprove5 = read(profile5);
    const ack = kom(['pref', '--ack', idA], s5);
    assert('242 非交互 --ack 成功', ack.code === 0 && ack.out.includes('已确认过目'), ack.out + ack.err);
    assert('242 ack 不改全局偏好文件', read(profile5) === afterApprove5 && afterApprove5 !== before5, '');
    assert('242 ack 落回执文件', jsonl(path.join(s5.home, 'pref-acks.jsonl')).some(r => r.id === idA && r.file === 'profile.md' && /^[a-f0-9]{64}$/.test(r.hash)), '');
    const recA = kom(['recall'], s5);
    assert('242 ack 后可见行只列未确认的', recA.out.includes('对话确认代批 1 条') && recA.out.includes(idB) && !recA.out.includes(idA), recA.out);
    assertIncludes('242 ack 后状态摘要同样减少', kom(['status'], s5).out, '对话确认代批 1 条');
    assert('242 --approvals 标出已过目', kom(['pref', '--approvals'], s5).out.includes('已过目'), '');
    assert('242 第二条 ack 成功', kom(['pref', '--ack', idB], s5).code === 0, '');
    assert('242 全部 ack 后 recall 不输出可见行', !kom(['recall'], s5).out.includes('对话确认代批'), '');
    assert('242 全部 ack 后 status 不输出可见行', !kom(['status'], s5).out.includes('对话确认代批'), '');
    const twiceAck = kom(['pref', '--ack', idA], s5);
    assert('242 重复 ack 报错且说明已确认', twiceAck.code !== 0 && twiceAck.err.includes('已确认过目'), twiceAck.out + twiceAck.err);
    const unknownAck = kom(['pref', '--ack', 'abcdef012345'], s5);
    assert('242 未知编号 ack 报错', unknownAck.code !== 0 && unknownAck.err.includes('没有编号 abcdef012345'), unknownAck.out + unknownAck.err);
    const badAck = kom(['pref', '--ack', 'XYZ'], s5);
    assert('242 非法编号 ack 报错', badAck.code !== 0 && badAck.err.includes('12 位小写十六进制'), badAck.out + badAck.err);
    const mixedAck = kom(['pref', '正文', '--ack', idA], s5);
    assert('242 --ack 不与偏好正文同用', mixedAck.code !== 0 && mixedAck.err.includes('--ack 单独使用'), mixedAck.out + mixedAck.err);
    const revokeAck = kom(['pref', '--ack', idA, '--revoke', idA], s5);
    assert('242 --ack 不与 --revoke 同用', revokeAck.code !== 0 && revokeAck.err.includes('--revoke 单独使用'), revokeAck.out + revokeAck.err);
    const idC = queue(s5, '先撤销再过目确认的代批条目');
    assert('242 ack 撤销前置批准', kom(['pref', '--approve', idC, '--confirm', '确认写入'], s5).code === 0, '');
    assert('242 ack 撤销前置撤销成功', ttyPref({ revoke: idC }, s5).code === 0, '');
    const revokedAck = kom(['pref', '--ack', idC], s5);
    assert('242 已撤销编号 ack 报错', revokedAck.code !== 0 && revokedAck.err.includes('已撤销'), revokedAck.out + revokedAck.err);
  }
}

export const groups = [
  { n: 237, fn: G237 },
  { n: 238, fn: G238 },
  { n: 239, fn: G239 },
  { n: 240, fn: G240 },
  { n: 241, fn: G241 },
  { n: 242, fn: G242 },
];
