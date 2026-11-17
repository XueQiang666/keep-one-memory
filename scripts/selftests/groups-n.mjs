// groups-n.mjs — P2-1 分发与本地化的验收组（组 103 起；排期卡见 docs/issue/2026-11-18-00-p2-1-distribution-backlog.md）
// 独立文件：groups-f 已 57KB、groups-m 是文档契约组，分发面用例单独放，避免把 60KB 体积契约顶破。
import fs from 'node:fs';
import path from 'node:path';

import { KOM_DIR_FOR_TEST, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { CMD_SWITCHES } from '../lib/args.mjs';
import { nodeMajor } from '../lib/install.mjs';

// 链接必须显式拆掉再让沙箱清理：Windows 的 junction 与 POSIX 的 dir symlink 用不同系统调用，
// 留到递归删除里会让「删链接」与「删链接背后的仓库」只差一个实现细节。
function removeLink(p) {
  try { fs.unlinkSync(p); } catch { try { fs.rmdirSync(p); } catch { /* 不存在 */ } }
}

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
    assert('D1 链接指向技能本体', !!real && path.resolve(real).toLowerCase() === path.resolve(self).toLowerCase(), String(real));
    assert('D1 占用路径原样保留', read(path.join(xTarget, 'README-local.md')) === 'user copy\n', '用户拷贝被动过');
    removeLink(cTarget);
    removeLink(xTarget);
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
  const verOf = (s) => ((s.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '').match(/^version:\s*(\d+\.\d+\.\d+)\s*$/m);
  const zv = verOf(zh), ev = verOf(en);
  assert('D2 英文入口与 SKILL.md 同版本', !!zv && !!ev && zv[1] === ev[1], `zh=${zv && zv[1]} en=${ev && ev[1]}`);
  assert('D2 英文入口 name 保持 keep-one-memory', /^name:\s*keep-one-memory\s*$/m.test(en), '');

  // ② 结构不缩水：标题层级、代码块数量与中文一致（少一节就是漏译，不是「精简」）
  const count = (s, re) => (s.match(re) || []).length;
  assert('D2 二级标题数量一致', count(zh, /^## /gm) === count(en, /^## /gm), `${count(zh, /^## /gm)} vs ${count(en, /^## /gm)}`);
  assert('D2 三级标题数量一致', count(zh, /^### /gm) === count(en, /^### /gm), `${count(zh, /^### /gm)} vs ${count(en, /^### /gm)}`);
  assert('D2 代码块数量一致', count(zh, /^```/gm) === count(en, /^```/gm), `${count(zh, /^```/gm)} vs ${count(en, /^```/gm)}`);
  // 数量对得上只说明「没删块」，不说明「还是那份文档」：主分区名字必须逐个点到。
  // （改标题词比删整节更难被发现，但同样会让英文用户找不到对应章节。）
  const REQUIRED = ['## Version and upgrade rules', '## Two channels', '## Two memory layers', '## Three moments',
    '## Batch mode', '## Iron rules', '## Scripts', '## Parameters', '## Harvesting existing knowledge', '## Load on demand'];
  const missingSec = REQUIRED.filter(h => !new RegExp(`^${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'm').test(en));
  assert('D2 英文入口保留全部主分区', missingSec.length === 0, `缺：${missingSec.join(' / ')}`);

  // ③ 命令面不缩水：CMD_SWITCHES 的每个命令都得在英文入口出现（与组 70 同一口径）
  const words = new Set(en.split(/[^A-Za-z0-9_-]+/));
  const missing = Object.keys(CMD_SWITCHES).filter(c => !words.has(c));
  assert('D2 英文入口无缺命令', missing.length === 0, `缺：${missing.join(',')}`);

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
  assertIncludes('D2 工作流模板引用 action', wf, 'keep-one-memory@v1');
  assertIncludes('D2 工作流模板给 command', wf, 'command: doctor');
  assertIncludes('D2 工作流模板说明钉 SHA', wf, 'SHA');

  // ⑥ README 两处文档地图都要能点到英文入口与 CI 模板
  assertIncludes('D2 README 链接英文入口', read(path.join(root, 'README.md')) || '', 'SKILL.en.md');
  assertIncludes('D2 README.en 链接英文入口', read(path.join(root, 'README.en.md')) || '', 'SKILL.en.md');
  assertIncludes('D2 README 提到 CI 模板', read(path.join(root, 'README.md')) || '', 'templates/github/kom-memory-check.yml');
}

export const groups = [
  // 组 103：kom install 一键接入（D1）
  { n: 103, fn: G103 },
  // 组 104：英文入口与可复用 Action（D2）
  { n: 104, fn: G104 },
];
