// 阶段十：状态口径统一（UG-08）
// 205：模板占位不进检索、--all 才显示并标注、status 把占位与决策分开报
// 206：tidy 收敛接力棒头部叙事（超 200 字符转存当日 log）
// 207：doctor 外链显示真实目标、projects.md 块外登记行提示、CRLF 拷贝与 LF 仓库判一致
// 208：「待确认」只数真标记（行内代码与围栏内的转述不算）
import fs from 'node:fs';
import path from 'node:path';

import { MEM, TODAY, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { dirManifest, manifestsEqual } from '../lib/deliverable.mjs';

function G205() {
  group('UG-08 模板占位不进检索、status 可见');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);

  // init 的决策模板自带占位块：status 必须把「占位」与「决策」分开报，不能只报 0 条
  const st = kom(['status', '--metrics'], s);
  assert('205 status 报出模板占位条数', /另有 \d+ 条模板占位未使用/.test(st.out), st.out.slice(0, 400));

  // 「约束」只在占位正文里出现：默认检索不该把它当命中
  const r1 = kom(['search', '约束'], s);
  assert('205 占位不进检索', !/状态：[^\n]*· 模板占位/.test(r1.out), r1.out);
  assert('205 过滤后有可见提示', /模板占位 \d+ 条未返回/.test(r1.out), r1.out);

  // --all 才显示，并逐条标注「模板占位」
  const r2 = kom(['search', '约束', '--all'], s);
  assert('205 --all 返回占位并标注', /状态：[^\n]*· 模板占位/.test(r2.out), r2.out);
  assert('205 --all 不再提示过滤', !/条未返回/.test(r2.out), r2.out);

  // 真决策照常命中；占位不参与决策计数
  const dec = path.join(MEM(s), 'decisions.md');
  write(dec, `${read(dec)}\n### 2026-12-12 · 选 zod 做校验\n\n- 背景：约束是零依赖\n- 决定：用 zod\n`);
  const r3 = kom(['search', '约束'], s);
  assert('205 真决策照常命中', /选 zod 做校验/.test(r3.out), r3.out);
  const st2 = kom(['status', '--metrics'], s);
  assert('205 决策计数只算真条目', /决策 1 条/.test(st2.out), st2.out);
}

function G206() {
  group('UG-08 tidy 收敛接力棒头部叙事');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const file = path.join(MEM(s), 'open-loops.md');
  const narrative = '这是一段很长的头部叙事'.repeat(30);
  const lines = read(file).split(/\r?\n/);
  const i = lines.findIndex(l => /^>\s*最后更新/.test(l));
  lines[i] = `> 最后更新：2026-01-01 ${narrative}`;
  write(file, lines.join('\n'));

  const r = kom(['tidy'], s);
  assert('206 报出头部收敛', /接力棒头部收敛/.test(r.out), r.out);
  const header = (read(file).split(/\r?\n/).find(l => /^>\s*最后更新/.test(l)) || '');
  assert('206 头部不再带长叙事', !header.includes('这是一段很长的头部叙事'), header);
  assert('206 头部行在阈值内', header.length <= 200, `len=${header.length}`);

  const log = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
  assert('206 叙事转存进当日 log', log.includes('头部叙事转存') && log.includes('这是一段很长的头部叙事'), log.slice(0, 400));

  // 幂等：短行不再触发，也不重复写 log
  const r2 = kom(['tidy'], s);
  assert('206 再跑不重复收敛', !/接力棒头部收敛/.test(r2.out), r2.out);
  const log2 = read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '';
  assert('206 再跑不重复写 log', (log2.match(/头部叙事转存/g) || []).length === 1, log2.slice(0, 200));
}

function G207() {
  group('UG-08 doctor 外链目标、块外登记、CRLF 拷贝');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);

  // 1) 外链能解析时必须显示真实目标（旧实现只写 detail，渲染读 st.real → 抹成「无法解析」）
  const outside = path.join(s.dir, 'outside-skill');
  fs.mkdirSync(path.join(outside, 'scripts'), { recursive: true });
  write(path.join(outside, 'scripts', 'kom.mjs'), '// outside\n');
  write(path.join(outside, 'SKILL.md'), '# outside\n');
  write(path.join(outside, 'package.json'), '{"version":"0.0.1"}\n');
  const point = path.join(s.tools, '.claude', 'skills', 'keep-one-memory');
  fs.mkdirSync(path.dirname(point), { recursive: true });
  try { fs.symlinkSync(outside, point, process.platform === 'win32' ? 'junction' : 'dir'); } catch { /* 无权限则不测这条 */ }

  const d1 = kom(['doctor'], s);
  if (fs.existsSync(point)) {
    const line = (d1.out.split(/\r?\n/).find(l => l.includes('链接指向其他目录')) || '');
    assert('207 外链展示真实目标', line.includes('链接指向其他目录（') && !line.includes('无法解析'), line);
  }

  // 2) projects.md 围栏外的登记行要报告（只报不搬）
  const reg = path.join(s.home, 'projects.md');
  write(reg, `${read(reg)}\n| 块外项目 | /tmp/kom-outside | - | .keep-memory | 手写行 | 2026-12-12 |\n`);
  const d2 = kom(['doctor'], s);
  assert('207 报告块外登记行', /块外有 1 行登记/.test(d2.out), d2.out.slice(0, 900));

  // 3) CRLF 副本与 LF 仓库内容一致 → 清单必须相等（旧实现按原始字节哈希，报 115 处差异）
  const a = path.join(s.dir, 'mf-lf');
  const b = path.join(s.dir, 'mf-crlf');
  for (const d of [a, b]) fs.mkdirSync(path.join(d, 'scripts'), { recursive: true });
  write(path.join(a, 'scripts', 'kom.mjs'), 'line1\nline2\n');
  write(path.join(a, 'SKILL.md'), '# skill\n');
  write(path.join(b, 'scripts', 'kom.mjs'), 'line1\r\nline2\r\n');
  write(path.join(b, 'SKILL.md'), '# skill\r\n');
  assert('207 CRLF 拷贝判一致', manifestsEqual(dirManifest(a), dirManifest(b)));
}

function G208() {
  group('UG-08 待确认只数真标记');

  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const gl = path.join(MEM(s), 'glossary.md');

  // 词条正文里描述机制的 `[待确认]` 是转述，不是催办（真实踩坑：glossary 把计数顶成 1 条）
  write(gl, `${read(gl)}\n| 反思 | 出重复结论 / \`[待确认]\` 老化 / 缺词 〔别名：reflect〕 | a.md / 2026-11-20 |\n`);
  const st = kom(['status', '--metrics'], s);
  assert('208 行内代码里的字面量不算标记', /待确认 0 条/.test(st.out), st.out);

  // 条目行上的真标记照数
  const lo = path.join(MEM(s), 'open-loops.md');
  write(lo, `${read(lo)}\n- [ ] 待裁定 [待确认 2026-12-01]：口径\n`);
  const st2 = kom(['status', '--metrics'], s);
  assert('208 条目行的标记照数', /待确认 1 条/.test(st2.out), st2.out);

  // 围栏内的示例不算
  write(gl, `${read(gl)}\n\`\`\`\n- [待确认] 示例\n\`\`\`\n`);
  const st3 = kom(['status', '--metrics'], s);
  assert('208 围栏内示例不算标记', /待确认 1 条/.test(st3.out), st3.out);
}

export const groups = [
  { n: 205, fn: G205 },
  { n: 206, fn: G206 },
  { n: 207, fn: G207 },
  { n: 208, fn: G208 },
];
