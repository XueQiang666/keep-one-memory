// groups-n.mjs — P2-1 分发与本地化的验收组（组 103 起；排期卡见 .scratch/archive/2026-11-18-00-p2-1-distribution-backlog.md）
// 独立文件：groups-f 已 57KB、groups-m 是文档契约组，分发面用例单独放，避免把 60KB 体积契约顶破。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, removeLink, sandbox, tidySandbox, write } from '../selftest-harness.mjs';
import { removeTreeSafe } from '../lib/base.mjs';
import { nodeMajor } from '../lib/install.mjs';

// 目录内容快照（相对路径 → 是否目录），用于证明 --dry-run 一个字节都没写
function snap(dir) {
  const out = [];
  const walk = (d, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      out.push(`${r}${e.isDirectory() ? '/' : ''}`);
      if (e.isDirectory()) walk(path.join(d, e.name), r);
    }
  };
  walk(dir, '');
  return out.join('\n');
}

function G103() {
  group('kom install 一键接入（D1）');

  // ① 裸沙箱：没有编辑器配置目录也能装完全局层，退出 0
  {
    const s = sandbox();
    write(path.join(s.tools, '.claude', 'CLAUDE.md'), '# notes\n');
    const r = kom(['install'], s);
    assert('D1 install 退出 0', r.code === 0, `exit=${r.code} ${r.err.slice(0, 200)}`);
    assertIncludes('D1 输出抬头', r.out, '一键接入');
    assertIncludes('D1 打印下一步 init', r.out, 'kom init');
    assertIncludes('D1 打印下一步 recall', r.out, 'kom recall');
    assert('D1 全局层已建立', fs.existsSync(path.join(s.home, 'profile.md')), s.home);
    assertIncludes('D1 已写指针', read(path.join(s.tools, '.claude', 'CLAUDE.md')) || '', 'keep-one-memory:start');
    assert('D1 不建项目层', !fs.existsSync(path.join(s.proj, '.keep-memory')), s.proj);
    // ② 幂等：再跑一次不重复插块、不改内容
    const before = read(path.join(s.tools, '.claude', 'CLAUDE.md'));
    const r2 = kom(['install'], s);
    const after = read(path.join(s.tools, '.claude', 'CLAUDE.md'));
    assert('D1 重跑退出 0', r2.code === 0, r2.err.slice(0, 200));
    assert('D1 重跑不重复插块', (after.match(/keep-one-memory:start/g) || []).length === 1, String((after.match(/keep-one-memory:start/g) || []).length));
    assert('D1 重跑内容不变', before === after, '指针块被改写了');
  }

  // ③ --link：只给「已装」的编辑器建链接；已有路径不覆盖；--dry-run 不写盘
  {
    const s = sandbox();
    write(path.join(s.tools, '.claude', 'CLAUDE.md'), '# notes\n');
    write(path.join(s.tools, '.codex', 'AGENTS.md'), '# notes\n');
    const cTarget = path.join(s.tools, '.claude', 'skills', 'keep-one-memory');
    const xTarget = path.join(s.tools, '.codex', 'skills', 'keep-one-memory');
    // codex 放一个「用户自己的拷贝」：install 必须点名而不覆盖
    write(path.join(xTarget, 'README-local.md'), 'user copy\n');

    const dryBefore = snap(s.dir);
    const d = kom(['install', '--link', '--dry-run'], s);
    assert('D1 dry-run 退出 0', d.code === 0, d.err.slice(0, 200));
    assertIncludes('D1 dry-run 说明未执行', d.out, '--dry-run 未执行');
    assert('D1 dry-run 不写盘', snap(s.dir) === dryBefore, '--dry-run 期间目录发生变化');
    assert('D1 dry-run 不建链接', !fs.existsSync(cTarget), cTarget);

    const r = kom(['install', '--link'], s);
    assert('D1 --link 退出 0', r.code === 0, r.err.slice(0, 200));
    assertIncludes('D1 链接已建立', r.out, '技能链接已建立');
    assertIncludes('D1 占用路径点名', r.out, '未覆盖');
    let real = null;
    try { real = fs.realpathSync(cTarget); } catch { /* 未建 */ }
    const self = (() => { try { return fs.realpathSync(KOM_DIR_FOR_TEST); } catch { return KOM_DIR_FOR_TEST; } })();
    // 链接源允许两种形态：仓库整目录（未构建）或标准安装包 dist/skill（已构建）
    const hits = (p) => !!real && path.resolve(real).toLowerCase() === path.resolve(p).toLowerCase();
    assert('D1 链接指向技能本体', hits(self) || hits(path.join(self, 'dist', 'skill')), `${real}（期望 ${self} 或 dist/skill）`);
    assert('D1 占用路径原样保留', read(path.join(xTarget, 'README-local.md')) === 'user copy\n', '用户拷贝被动过');
    removeLink(cTarget);
    removeTreeSafe(xTarget);
  }

  // ④ 只读模式：install 是写命令，必须拒收
  {
    const s = sandbox();
    const r = kom(['install'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('D1 只读模式拒收 install', r.code === 1, `exit=${r.code}`);
    assertIncludes('D1 只读拒收说明', r.err, '只读');
  }

  // ⑤ Node 门槛单点：函数与 package.json engines 必须同口径
  {
    assert('D1 nodeMajor 解析主版本', nodeMajor('18.19.0') === 18 && nodeMajor('22.22.2') === 22 && nodeMajor('') === 0, '');
    const pkg = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'package.json')) || '{}');
    const want = String(pkg.engines && pkg.engines.node || '').match(/(\d+)/);
    assert('D1 engines 与预检同口径（≥18）', !!want && Number(want[1]) === 18, String(pkg.engines && pkg.engines.node));
  }

  // ⑥ 命令面：usage 里有 install（SKILL / README / reference 由组 70 的派生对账兜底）
  {
    const s = sandbox();
    const h = kom(['--help'], s);
    assertIncludes('D1 help 有 install', h.out, 'kom install');
  }
}

function G104() {
  group('英文入口与可复用 Action（D2）');
  const root = KOM_DIR_FOR_TEST;
  const zh = read(path.join(root, 'SKILL.md')) || '';
  const en = read(path.join(root, 'SKILL.en.md')) || '';

  // ① 英文入口存在且与中文同版本（两处分叉会让「英文用户看到的能力」悄悄落后）
  assert('D2 SKILL.en.md 存在且非空', en.length > 4096, `${en.length}B`);
  assert('D2 SKILL.en.md 体积在预算内（≤8KB）', Buffer.byteLength(en) <= 8 * 1024, `${Buffer.byteLength(en)}B`);
  // R6：变更历史指针不再声称安装副本里有 CHANGELOG.md——指向发布仓并注明安装副本不含，中英对应。
  assert('D2 SKILL.md 变更指针指向发布仓并注明安装副本不含', /发布仓\s*`CHANGELOG\.md`（安装副本不含）/.test(zh), '');
  assert('D2 SKILL.en.md 变更指针对应注明发布仓与安装副本不含', /`CHANGELOG\.md`\s*\(release repo; not in installed copy\)/.test(en), '');
  const verOf = (s) => {
    const fm = (s.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
    if (/^version:/m.test(fm)) return null; // 顶层 version 违反 Agent Skills 规范
    const lines = [];
    let inMeta = false;
    for (const line of fm.split(/\r?\n/)) {
      if (/^metadata:\s*$/.test(line)) { inMeta = true; continue; }
      if (inMeta && /^\s+\S/.test(line)) lines.push(line);
      else if (inMeta) break;
    }
    return lines.join('\n').match(/^\s+version:\s*["']?(\d+\.\d+\.\d+)["']?\s*$/m);
  };
  const zv = verOf(zh), ev = verOf(en);
  assert('D2 英文入口与 SKILL.md 同版本', !!zv && !!ev && zv[1] === ev[1], `zh=${zv && zv[1]} en=${ev && ev[1]}`);
  assert('D2 英文入口 name 保持 keep-one-memory', /^name:\s*keep-one-memory\s*$/m.test(en), '');
  assert('D2 英文入口 allowed-tools 与中文一致', /^allowed-tools:\s*Bash\(node:\*\)\s*$/m.test(en), '');
  const firstZh = (zh.match(/## 首次加载自检[\s\S]*?(?=\n## )/) || [''])[0];
  const firstEn = (en.match(/## First-load check[\s\S]*?(?=\n## )/) || [''])[0];
  for (const [label, sec] of [['SKILL.md', firstZh], ['SKILL.en.md', firstEn]]) {
    assert(`D2 ${label} 首载自检写明 setup 会改哪些文件`,
      ['~/.agents/skills/keep-one-memory', 'settings.json', 'hooks.json', 'setup'].every(k => sec.includes(k)), sec.slice(0, 120));
  }

  // ② 结构不缩水：标题层级、代码块数量与中文一致（少一节就是漏译，不是「精简」）
  const count = (s, re) => (s.match(re) || []).length;
  assert('D2 二级标题数量一致', count(zh, /^## /gm) === count(en, /^## /gm), `${count(zh, /^## /gm)} vs ${count(en, /^## /gm)}`);
  assert('D2 三级标题数量一致', count(zh, /^### /gm) === count(en, /^### /gm), `${count(zh, /^### /gm)} vs ${count(en, /^### /gm)}`);
  assert('D2 代码块数量一致', count(zh, /^```/gm) === count(en, /^```/gm), `${count(zh, /^```/gm)} vs ${count(en, /^```/gm)}`);
  // 数量对得上只说明「没删块」，不说明「还是那份文档」：主分区名字必须逐个点到。
  // （改标题词比删整节更难被发现，但同样会让英文用户找不到对应章节。）
  // 0.0.61 起入口按技能标准骨架组织：何时使用 → 执行清单 → 输出标准 → 按需指针（进阶机制归 references）。
  const REQUIRED = ['## When to use', '## Load on demand', '## Execution checklist', '## Output standards',
    '## Iron rules', '## Scripts', '## Advanced (on demand)'];
  const missingSec = REQUIRED.filter(h => !new RegExp(`^${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'm').test(en));
  assert('D2 英文入口保留全部主分区', missingSec.length === 0, `缺：${missingSec.join(' / ')}`);

  // ③ 入口只留五个高频命令（UG-07）：整段命令清单归 command-reference，入口不再逐命令铺开
  const words = new Set(en.split(/[^A-Za-z0-9_-]+/));
  const highFreq = ['recall', 'search', 'focus', 'log', 'init'];
  const missing = highFreq.filter(c => !words.has(c));
  assert('D2 英文入口保留五个高频命令', missing.length === 0, `缺：${missing.join(',')}`);

  // ④ Action 本体：composite / 命令白名单 / 不把 input 直接拼进 shell
  const action = read(path.join(root, 'action.yml')) || '';
  assert('D2 action.yml 存在', action.length > 512, `${action.length}B`);
  assertIncludes('D2 action 是 composite', action, 'using: composite');
  assertIncludes('D2 action 用 GITHUB_ACTION_PATH 定位脚本', action, '$GITHUB_ACTION_PATH/scripts/kom.mjs');
  for (const c of ['doctor', 'status', 'recall', 'memver']) {
    assertIncludes(`D2 action 白名单含 ${c}`, action, c);
  }
  assert('D2 action 默认 doctor', /default:\s*doctor/.test(action), '');
  // 注入防护：input 只能经 env 传，不能出现在 run: 行里
  const runLines = action.split(/\r?\n/).filter(l => /^\s*run:/.test(l));
  assert('D2 action 不把 input 拼进 run', runLines.every(l => !/\$\{\{\s*inputs\./.test(l)), runLines.filter(l => /\$\{\{\s*inputs\./.test(l)).join(' | '));
  assert('D2 action 设只读模式', /KOM_READ_ONLY:\s*'1'/.test(action), '');

  // ⑤ 可复用工作流模板：引用 action 并给 command
  const wf = read(path.join(root, 'templates', 'github', 'kom-memory-check.yml')) || '';
  assertIncludes('D2 工作流模板引用 action', wf, 'keep-one-memory@<sha>');
  assertIncludes('D2 工作流模板给 command', wf, 'command: doctor');
  assertIncludes('D2 工作流模板说明钉 SHA', wf, 'SHA');
  assert('D2 工作流模板权限最小化', /permissions:\s*\n\s+contents:\s*read/.test(wf), wf);
  assert('D2 工作流模板 actions 钉 commit SHA', !/uses: actions\/[^\n]+@v\d/.test(wf)
    && /actions\/checkout@[0-9a-f]{40}/.test(wf) && /actions\/setup-node@[0-9a-f]{40}/.test(wf), wf);
  const ci = read(path.join(root, '.github', 'workflows', 'ci.yml')) || '';
  assert('D2 主 CI 权限最小化', /permissions:\s*\n\s+contents:\s*read/.test(ci), ci);
  assert('D2 主 CI actions 钉 commit SHA', !/uses: actions\/[^\n]+@v\d/.test(ci)
    && /actions\/checkout@[0-9a-f]{40}/.test(ci) && /actions\/setup-node@[0-9a-f]{40}/.test(ci), ci);

  // ⑥ README 两处文档地图都要能点到英文入口与 CI 模板
  assertIncludes('D2 README 链接英文入口', read(path.join(root, 'README.md')) || '', 'SKILL.en.md');
  assertIncludes('D2 README.en 链接英文入口', read(path.join(root, 'README.en.md')) || '', 'SKILL.en.md');
  assertIncludes('D2 README 提到 CI 模板', read(path.join(root, 'README.md')) || '', 'templates/github/kom-memory-check.yml');
}

// ---------- 组 105：团队最小面（P2-2：冲突报告 / owners / doctor --team）----------
function G105() {
  group('团队最小面：冲突报告 / owners / doctor --team');

  const BOX = (ours, theirs) => ['<<<<<<< HEAD', ...ours, '=======', ...theirs, '>>>>>>> feature/team'];
  const conflictFile = (blocks) => ['# 约定', '', '## 硬规则', '', ...blocks, ''].join('\n');
  const git = (s, args) => spawnSync('git', args, { cwd: s.proj, encoding: 'utf8' });
  const commitAll = (s, msg = 'mem') => {
    git(s, ['add', '.']);
    return git(s, ['commit', '-qm', msg]);
  };

  {
    // ① 无冲突：退出 0，明确说没有——「没冲突」与「没检查」不能长得一样
    const s = tidySandbox('# 未竟事项\n\n## 当前焦点\n\n- [ ] x\n');
    const r = kom(['merge'], s);
    assert('M1 无冲突退出 0', r.code === 0, r.out + r.err);
    assertIncludes('M1 明说无未解决冲突', r.out, '无未解决冲突');
  }

  {
    // ② 并列新增：两侧各自加条目，判「可叠加」
    const s = tidySandbox('# 未竟事项\n');
    write(path.join(MEM(s), 'conventions.md'), conflictFile([
      ...BOX(['- 2026-11-17 · 提交前先跑 check'], ['- 2026-11-18 · 冲突标记必须进 CI 卡点']),
    ]));
    const before = read(path.join(MEM(s), 'conventions.md'));
    const r = kom(['merge'], s);
    assert('M2 有冲突退出 1', r.code === 1, r.out + r.err);
    assertIncludes('M2 点名文件', r.out, 'conventions.md');
    assertIncludes('M2 判为并列新增', r.out, '并列新增');
    assertIncludes('M2 列出 ours 内容', r.out, '提交前先跑 check');
    assertIncludes('M2 列出 theirs 内容', r.out, '冲突标记必须进 CI 卡点');
    assertIncludes('M2 明说不写盘', r.out, '未写入任何文件');
    assert('M2 只读：文件原样未动', read(path.join(MEM(s), 'conventions.md')) === before);
  }

  {
    // ③ 同键改写：两侧改了同一句的不同数字，字面相似度高
    const s = tidySandbox('# 未竟事项\n');
    write(path.join(MEM(s), 'conventions.md'), conflictFile([
      ...BOX(['- 2026-11-14 · 记忆层瘦身阈值 3 天，超过自动转存'], ['- 2026-11-14 · 记忆层瘦身阈值 5 天，超过自动转存']),
    ]));
    const r = kom(['merge'], s);
    assertIncludes('M3 判为同键改写', r.out, '同键改写');
    assertIncludes('M3 给出裁决口径', r.out, '人工选定');
  }

  {
    // ④ 一方删除
    const s = tidySandbox('# 未竟事项\n');
    write(path.join(MEM(s), 'conventions.md'), conflictFile([
      ...BOX(['- 2026-11-10 · 保留这条'], []),
    ]));
    const r = kom(['merge'], s);
    assertIncludes('M4 判为对方删除', r.out, '对方删除');
  }

  {
    // ⑤ --json：机器可读，分类/行号都可判
    const s = tidySandbox('# 未竟事项\n');
    write(path.join(MEM(s), 'conventions.md'), conflictFile([...BOX(['- a 条目'], ['- b 条目'])]));
    const r = kom(['merge', '--json'], s);
    let j = null;
    try { j = JSON.parse(r.out); } catch { /* 断言里看原文 */ }
    assert('M5 --json 可解析', !!j, r.out.slice(0, 200));
    assert('M5 --json total=1', j && j.total === 1, r.out.slice(0, 200));
    assert('M5 --json 分类为 append', j && j.files[0].blocks[0].kind === 'append');
    assert('M5 --json 带行号范围', j && j.files[0].blocks[0].startLine > 0 && j.files[0].blocks[0].endLine > j.files[0].blocks[0].startLine);
    assert('M5 --json 有冲突仍退出 1', r.code === 1);
  }

  {
    // ⑥ owners：表格解析 + 多 glob 合并去重，报告里带归属
    const s = tidySandbox('# 未竟事项\n');
    write(path.join(MEM(s), 'owners.md'), [
      '# 记忆层归属', '',
      '| 路径 glob | owner |', '|---|---|',
      '| `.keep-memory/conventions.md` | @alice |',
      '| `.keep-memory/*.md` | @bob |', '',
    ].join('\n'));
    write(path.join(MEM(s), 'conventions.md'), conflictFile([...BOX(['- a'], ['- b'])]));
    const r = kom(['merge'], s);
    assertIncludes('M6 报告带精确 glob 的 owner', r.out, '@alice');
    assertIncludes('M6 报告带通配 glob 的 owner', r.out, '@bob');
  }

  {
    // ⑦ owners 写错（没有 @）：写错的归属表比没有更危险，必须点名
    const s = tidySandbox('# 未竟事项\n');
    commitAll(s);
    write(path.join(MEM(s), 'owners.md'), [
      '# 归属', '', '| 路径 glob | owner |', '|---|---|', '| `.keep-memory/INDEX.md` | alice |', '',
    ].join('\n'));
    const r = kom(['doctor', '--team'], s);
    assert('M7 owners 写错退出 1', r.code === 1, r.out + r.err);
    assertIncludes('M7 点名缺 @owner', r.out, '没有 @owner');
  }

  {
    // ⑧ 干净仓库：记忆层已入库、无冲突、无 owners（只是提示不是问题）
    const s = tidySandbox('# 未竟事项\n');
    const g = commitAll(s);
    assert('M8 夹具提交成功', g.status === 0, g.stderr);
    const r = kom(['doctor', '--team'], s);
    assert('M8 干净仓库退出 0', r.code === 0, r.out + r.err);
    assertIncludes('M8 报告记忆层已入库', r.out, '记忆层已入库');
    assertIncludes('M8 无阻断项', r.out, '无阻断项');
    // init 现在自带空 owners.md 模板，所以这里是「有文件没归属行」而不是「文件不存在」
    assertIncludes('M8 owners 空表只是提示', r.out, '还没有归属行');
  }

  {
    // ⑨ 个人层被跟踪：git add -f 越过 .gitignore，必须阻断
    const s = tidySandbox('# 未竟事项\n');
    commitAll(s);
    const p = path.join(MEM(s), 'local', 'reflect', 'probe.json');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    write(p, '{}\n');
    const rel = path.relative(s.proj, p).split(path.sep).join('/');
    const g = git(s, ['add', '-f', rel]);
    assert('M9 夹具强制入库成功', g.status === 0, g.stderr);
    const r = kom(['doctor', '--team'], s);
    assert('M9 个人层入库退出 1', r.code === 1, r.out + r.err);
    assertIncludes('M9 点名个人层', r.out, '个人层被 git 跟踪');
  }

  {
    // ⑩ 冲突标记：doctor 指向 merge，不让体检结论停在「不健康」
    const s = tidySandbox('# 未竟事项\n');
    commitAll(s);
    write(path.join(MEM(s), 'conventions.md'), conflictFile([...BOX(['- a'], ['- b'])]));
    const r = kom(['doctor', '--team'], s);
    assert('M10 冲突退出 1', r.code === 1, r.out + r.err);
    assertIncludes('M10 指向 kom merge', r.out, 'kom merge');
    assertIncludes('M10 报告冲突处数', r.out, '1 处冲突标记');
  }

  {
    // ⑪ 开关适用性：merge 不接 --team，指错命令要报错而不是静默忽略
    const s = tidySandbox('# 未竟事项\n');
    const r = kom(['merge', '--team'], s);
    assert('M11 merge 拒收 --team', r.code !== 0 && (r.out + r.err).includes('--team'), r.out + r.err);
  }

  {
    // ⑫ 只读模式放行（CI 卡点用）：merge 不许写盘，所以它在白名单里
    const s = tidySandbox('# 未竟事项\n');
    const r = kom(['merge'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M12 只读模式放行 merge', r.code === 0, r.out + r.err);
  }
}

export const groups = [
  // 组 103：kom install 一键接入（D1）
  { n: 103, fn: G103 },
  // 组 104：英文入口与可复用 Action（D2）
  { n: 104, fn: G104 },
  // 组 105：团队最小面（P2-2）
  { n: 105, fn: G105 },
];
