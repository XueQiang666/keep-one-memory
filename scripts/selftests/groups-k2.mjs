// 只读单页健康面板回归（组 95）：从 groups-k.mjs 拆出，控制单组文件体积
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, MEM, TODAY, assert, assertIncludes, group, kom, sandbox, write } from '../selftest-harness.mjs';

function G95() {
  group('只读单页健康面板（O5-01）');
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const old = DAYS_AGO(200);
  write(path.join(MEM(s), 'conventions.md'), [
    '# 本项目必须遵守的约定',
    '',
    `- ${old} 冷条目 两百天前的结论`,
    '- [待确认 2026-01-05] 需要人工裁定的条目',
    '- 注入测试 <script>alert(1)</script> & "quote"',
    '',
  ].join('\n'));
  write(path.join(MEM(s), 'open-loops.md'), [
    '# 未竟事项',
    '',
    '## 当前焦点',
    '',
    '- [ ] 焦点示例：把只读面板做出来',
    '',
    '## 下一步',
    '',
    '- 下一步示例甲：补口径说明',
    '- 下一步示例乙：看冷条目 <script>alert(1)</script> & "quote"',
    '',
    '## 现场',
    '',
    '',
  ].join('\n'));

  const out = path.join(s.dir, 'ui.html');
  const r = kom(['ui', '--out', out], s);
  assert('O5 ui 退出 0', r.code === 0, r.out + r.err);
  assert('O5 产物落盘', fs.existsSync(out), out);
  const html = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  assert('O5 是完整 HTML', /^<!doctype html>/i.test(html.trim()), html.slice(0, 80));
  assertIncludes('O5 含项目名', html, path.basename(s.proj));
  assertIncludes('O5 含 MEMVER', html, 'MEMVER');
  assertIncludes('O5 含当前焦点', html, '焦点示例：把只读面板做出来');
  assertIncludes('O5 含下一步', html, '下一步示例甲：补口径说明');
  assertIncludes('O5 冷条目入榜', html, '两百天前的结论');
  assertIncludes('O5 待确认计数', html, 'data-k="pending" data-v="1"');
  assertIncludes('O5 今日未写日志', html, '今日未写日志');
  assertIncludes('O5 活跃度空态', html, '无记录');

  // 零外链：单文件必须自包含，否则「双击能看」在离线机器上是假的
  for (const bad of ['http://', 'https://', '<script src', '<link rel="stylesheet"', 'cdn.']) {
    assert(`O5 无外链 ${bad}`, !html.includes(bad), html.slice(0, 200));
  }
  assert('O5 不引任何脚本', !/<script\b/i.test(html), html.slice(0, 200));
  // 转义：记忆正文里的标签不能变成真标签
  assert('O5 正文标签已转义', !html.includes('<script>alert(1)'), html.slice(0, 300));
  assertIncludes('O5 转义实体可见', html, '&lt;script&gt;');
  assert('O5 体积 <200KB', Buffer.byteLength(html, 'utf8') < 200 * 1024, String(Buffer.byteLength(html, 'utf8')));

  // 写日志后状态翻转（不是写死一句话）
  write(path.join(MEM(s), 'log', `${TODAY}.md`), `# ${TODAY} 工作日志\n\n## 完成\n- 写了\n`);
  const out2 = path.join(s.dir, 'ui2.html');
  const r2 = kom(['ui', '--out', out2], s);
  assert('O5 二次生成退出 0', r2.code === 0, r2.err);
  const html2 = fs.existsSync(out2) ? fs.readFileSync(out2, 'utf8') : '';
  assertIncludes('O5 今日已写日志', html2, '今日已写日志');
  assert('O5 不再提示未写', !html2.includes('今日未写日志'), html2.slice(0, 200));

  // --out -：stdout 管道
  const pipe = kom(['ui', '--out', '-'], s);
  assert('O5 --out - 退出 0', pipe.code === 0, pipe.err);
  assert('O5 --out - 直接出 HTML', /^<!doctype html>/i.test(pipe.out.trim()), pipe.out.slice(0, 60));

  // 空项目：只 init，不编造数字
  const s2 = sandbox({ git: true, name: 'empty' });
  kom(['init', '--global'], s2);
  kom(['init'], s2);
  const out3 = path.join(s2.dir, 'empty.html');
  const r3 = kom(['ui', '--out', out3], s2);
  assert('O5 空项目退出 0', r3.code === 0, r3.err);
  const html3 = fs.existsSync(out3) ? fs.readFileSync(out3, 'utf8') : '';
  assertIncludes('O5 空项目说明无记录', html3, '无记录');

  // 只读模式：只允许 --out -（stdout）；缺省与显式路径一律拒收（CR-012 owner 裁定）
  const ro = kom(['ui'], s, { env: { KOM_READ_ONLY: '1' } });
  assert('O5 只读缺省拒收', ro.code === 1, ro.out + ro.err);
  assertIncludes('O5 只读提示 --out -', ro.err, '--out -');
  const roOut = path.join(s.dir, 'ro.html');
  const ro2 = kom(['ui', '--out', roOut], s, { env: { KOM_READ_ONLY: '1' } });
  assert('O5 只读显式外部也拒收', ro2.code === 1, ro2.out + ro2.err);
  assert('O5 只读不落盘', !fs.existsSync(roOut));

  // help 可见
  assertIncludes('O5 help 有 ui', kom(['--help'], s).out, 'kom ui');
}

export const groups = [
  { n: 95, fn: G95 },
];
