// groups-cr.mjs — 组 284：登记册技术栈（卡 04）
// 1) 模板 / init：INDEX「栈标签」投影到 projects.md 末列（归一化、去重、限 4 个），无标签降级或 -；
// 2) 旧 6 列行：可读、doctor 报列数异常、touchActivity 就地升级 7 列（保留定位 / 日期不串列）并补技术栈；
// 3) doctor：列数异常 / 技术栈为空 / INDEX 栈标签与登记册漂移，重跑 init 后收敛；
// 4) registry-read：旧 6 列按 stack: []、新 7 列解析 stack 数组与原串。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const regPath = (s) => path.join(s.home, 'projects.md');
const idxPath = (s) => path.join(MEM(s), 'INDEX.md');
const rowOf = (s, name = 'proj') => (read(regPath(s)) || '').split(/\r?\n/).find(l => l.startsWith(`| ${name} |`)) || '';
const stackOf = (s, name = 'proj') => (rowOf(s, name).split('|')[7] || '').trim();

function setup() {
  const s = sandbox({ git: true });
  const g = kom(['init', '--global'], s);
  assert('284 init --global 成功', g.code === 0, g.out + g.err);
  const p = kom(['init'], s);
  assert('284 init 成功', p.code === 0, p.out + p.err);
  return s;
}

function setIndexLine(s, re, line) {
  const md = read(idxPath(s)) || '';
  write(idxPath(s), md.replace(re, line));
}

function G284() {
  group('登记册技术栈：INDEX 栈标签 + projects.md 技术栈列（卡 04，组 284）');

  // ① 模板与 init：7 列表头、栈标签占位、默认 -（不阻断）
  {
    const tplReg = read(path.join(KOM_DIR_FOR_TEST, 'templates', 'global', 'projects.md')) || '';
    const hdr = tplReg.split(/\r?\n/).find(l => /^\|\s*项目\s*\|/.test(l)) || '';
    assert('284 模板表头 7 列且末列为技术栈', hdr.split('|').filter(x => x.trim()).length === 7 && hdr.trim().endsWith('技术栈 |'), hdr);
    assertIncludes('284 模板说明技术栈来源', tplReg, 'INDEX.md');
    const tplIdx = read(path.join(KOM_DIR_FOR_TEST, 'templates', 'project', 'INDEX.md')) || '';
    assert('284 INDEX 模板技术栈节含栈标签占位', /## 技术栈[\s\S]*?- 栈标签：</.test(tplIdx), tplIdx);

    const s = setup();
    const reg = read(regPath(s)) || '';
    assertIncludes('284 新 init 登记行含 7 列技术栈表头', reg, '| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 | 技术栈 |');
    const row = rowOf(s);
    const cells = row.split('|');
    assert('284 新 init 登记行恰 7 列 9 元素', cells.length === 9, row);
    assert('284 活跃日期仍在 cells[6]', (cells[6] || '').includes(TODAY), row);
    assert('284 模板占位不泄漏为标签，技术栈为 -', (cells[7] || '').trim() === '-', row);
  }

  // ② 显式栈标签投影：小写化 / 去重 / 最多 4 个 / 重跑 init 原位更新不重复登记
  {
    const s = setup();
    setIndexLine(s, /^- 栈标签：.*$/m, '- 栈标签：Rust · GPUI · SQLite · GTK · extra');
    const r1 = kom(['init'], s);
    assert('284 栈标签 init 退出 0', r1.code === 0, r1.out + r1.err);
    assert('284 显式标签精确投影且限 4 个（小写化）', stackOf(s) === 'rust · gpui · sqlite · gtk', rowOf(s));

    setIndexLine(s, /^- 栈标签：.*$/m, '- 栈标签：`Vue` · vue · Java-Vue · node');
    kom(['init'], s);
    assert('284 标签去重且剥离反引号', stackOf(s) === 'vue · java-vue · node', rowOf(s));
    const rows = (read(regPath(s)) || '').split(/\r?\n/).filter(l => l.startsWith('| proj |'));
    assert('284 重跑 init 仍是单行', rows.length === 1, rows.join('\n'));
    assertIncludes('284 重跑 init 表头仍为 7 列', read(regPath(s)) || '', '| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 | 技术栈 |');
  }

  // ③ 无栈标签降级：语言首词 + 框架反引号标识符；全占位则 -
  {
    const s = setup();
    let md = read(idxPath(s)) || '';
    md = md.replace(/^- 栈标签：.*\r?\n/m, '');
    md = md.replace(/^- 语言 \/ 运行时：.*$/m, '- 语言 / 运行时：Rust 1.80');
    md = md.replace(/^- 框架 \/ 关键依赖：.*$/m, '- 框架 / 关键依赖：`gpui`、`sqlite`、`serde`、`tokio`、`extra`');
    write(idxPath(s), md);
    const r = kom(['init'], s);
    assert('284 降级解析 init 退出 0', r.code === 0, r.out + r.err);
    assert('284 降级解析取语言首词 + 框架反引号（限 4 个）', stackOf(s) === 'rust · gpui · sqlite · serde', rowOf(s));

    const s2 = setup();
    let md2 = read(idxPath(s2)) || '';
    md2 = md2.replace(/^- 栈标签：.*\r?\n/m, '');
    write(idxPath(s2), md2);
    kom(['init'], s2);
    assert('284 语言/框架全占位时技术栈为 -', stackOf(s2) === '-', rowOf(s2));
  }

  // ④ 旧 6 列行：doctor 报列数异常；touchActivity 就地升级 7 列并保留原定位 / 补技术栈
  {
    const s = setup();
    setIndexLine(s, /^- 栈标签：.*$/m, '- 栈标签：Go · Gin');
    const legacy = [
      '# 项目登记', '',
      '| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 |',
      '|---|---|---|---|---|---|',
      '<!-- keep-one-memory:projects:start -->',
      `| proj | ${s.proj} | - | .keep-memory | 旧定位 | 2020-01-01 |`,
      '<!-- keep-one-memory:projects:end -->', '',
    ].join('\n');
    write(regPath(s), legacy);
    const d0 = kom(['doctor'], s);
    assertIncludes('284 旧 6 列行 doctor 报列数异常', d0.out, '列数异常');
    assertIncludes('284 列数异常点名 6 列与行号', d0.out, '6 列');
    assertIncludes('284 列数异常点名 projects.md 行', d0.out, 'projects.md:6');
    assertIncludes('284 列数异常给出升级出口', d0.out, '重跑 kom init 升级该行');

    const f = kom(['focus', '旧行升级'], s);
    assert('284 旧 6 列行 focus 退出 0', f.code === 0, f.out + f.err);
    const reg = read(regPath(s)) || '';
    const row = rowOf(s);
    const cells = row.split('|');
    assert('284 focus 后旧行升级为 7 列 9 元素', cells.length === 9, row);
    assert('284 升级保留原定位、日期不写进定位列', (cells[4] || '').trim() === '.keep-memory' && (cells[5] || '').trim() === '旧定位' && !(cells[5] || '').includes(TODAY), row);
    assert('284 升级刷新活跃日期到 cells[6]', (cells[6] || '').includes(TODAY) && !(cells[6] || '').includes('2020-01-01'), row);
    assert('284 升级补出技术栈列（取当前 INDEX 栈标签）', (cells[7] || '').trim() === 'go · gin', row);
    assertIncludes('284 旧 6 列表头同步升级为 7 列', reg, '| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 | 技术栈 |');
    assert('284 升级后行数不变', (reg.split(/\r?\n/).filter(l => l.startsWith('| proj |'))).length === 1, reg);
    const d1 = kom(['doctor'], s);
    assert('284 升级后 doctor 不再报列数异常', !d1.out.includes('列数异常'), d1.out);
    assert('284 升级后 doctor 不再报技术栈为空/漂移', !d1.out.includes('技术栈为空') && !d1.out.includes('全局登记册漂移'), d1.out);
  }

  // ⑤ doctor：技术栈为空 / 漂移 -> 重跑 init 收敛
  {
    const s = setup();
    const ds = kom(['doctor'], s);
    assertIncludes('284 空技术栈 doctor 报技术栈为空', ds.out, '技术栈为空');
    assertIncludes('284 空技术栈提示补栈标签', ds.out, '栈标签');
    assertIncludes('284 空技术栈点名登记行', ds.out, 'projects.md:');
    assert('284 空技术栈只提示不计警告', !ds.out.split(/\r?\n/).some(l => l.startsWith('! ') && l.includes('技术栈为空')), ds.out);

    setIndexLine(s, /^- 栈标签：.*$/m, '- 栈标签：rust · gpui');
    kom(['init'], s);
    assert('284 补栈标签后登记行投影', stackOf(s) === 'rust · gpui', rowOf(s));
    const dh = kom(['doctor'], s);
    assert('284 投影后 doctor 无技术栈告警', !dh.out.includes('技术栈为空') && !dh.out.includes('技术栈「'), dh.out);

    setIndexLine(s, /^- 栈标签：.*$/m, '- 栈标签：go · gin');
    const dd = kom(['doctor'], s);
    assertIncludes('284 改 INDEX 栈标签未 init → doctor 报漂移', dd.out, '全局登记册漂移');
    assertIncludes('284 漂移文案带登记册旧值', dd.out, 'rust · gpui');
    assertIncludes('284 漂移文案带 INDEX 新值', dd.out, 'go · gin');
    assertIncludes('284 漂移指向 projects.md 行', dd.out, 'projects.md:');

    kom(['init'], s);
    assert('284 重跑 init 刷新登记册技术栈', stackOf(s) === 'go · gin', rowOf(s));
    const dd2 = kom(['doctor'], s);
    assert('284 重跑 init 后 drift 收敛', !dd2.out.includes('全局登记册漂移') && !dd2.out.includes('技术栈为空'), dd2.out);
  }

  // ⑥ registry-read 解析：旧 6 列 stack: []、新 7 列 stack 数组与 stackRaw
  {
    const url = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'registry-read.mjs')).href;
    const md = [
      '| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 | 技术栈 |',
      '|---|---|---|---|---|---|---|',
      '<!-- keep-one-memory:projects:start -->',
      '| old | C:/No/Such/a | - | .keep-memory | - | 2026-01-01 |',
      '| fresh | C:/No/Such/b | - | .keep-memory | - | 2026-01-02 | rust · gpui |',
      '<!-- keep-one-memory:projects:end -->',
      '',
    ].join('\n');
    const code = `const { inspectRegistry, parseStackCell } = await import(${JSON.stringify(url)});`
      + `const r = inspectRegistry(${JSON.stringify(md)});`
      + `console.log(JSON.stringify({ rows: r.rows.map(x => ({ name: x.name, cols: x.cols, stack: x.stack, stackRaw: x.stackRaw, activity: x.activity })),`
      + ` parsed: parseStackCell('Rust · GPUI · rust') }));`;
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
    assert('284 registry-read 模块可加载', out.status === 0, out.stderr);
    const data = JSON.parse((out.stdout || '{}').trim().split(/\r?\n/).pop() || '{}');
    const oldRow = (data.rows || []).find(r => r.name === 'old') || {};
    const freshRow = (data.rows || []).find(r => r.name === 'fresh') || {};
    assert('284 旧 6 列行读作 cols=6 / stack=[]', oldRow.cols === 6 && Array.isArray(oldRow.stack) && oldRow.stack.length === 0 && oldRow.stackRaw === '', JSON.stringify(oldRow));
    assert('284 新 7 列行读出 stack 数组', freshRow.cols === 7 && JSON.stringify(freshRow.stack) === JSON.stringify(['rust', 'gpui']) && freshRow.stackRaw === 'rust · gpui', JSON.stringify(freshRow));
    assert('284 新 7 列行活跃日期仍在 cells[6]', freshRow.activity === '2026-01-02', JSON.stringify(freshRow));
    assert('284 parseStackCell 规范化去重', JSON.stringify(data.parsed) === JSON.stringify(['rust', 'gpui']), JSON.stringify(data.parsed));
  }

  // ⑦ INDEX 缺失：init 按模板补回（已有文件不覆盖），随后写记忆活跃刷新不阻断
  {
    const s = setup();
    fs.rmSync(idxPath(s));
    const i2 = kom(['init'], s);
    assert('284 INDEX 缺失后 init 补回模板', i2.code === 0 && /## 技术栈/.test(read(idxPath(s)) || ''), i2.out + i2.err);
    const r = kom(['log', '补回 INDEX 后写日志'], s);
    assert('284 补回后活跃刷新不阻断且行仍 7 列', r.code === 0 && rowOf(s).split('|').length === 9 && stackOf(s) === '-', r.out + r.err + rowOf(s));
  }

  // ⑧ 9 元素劈列坏行（旧 6 列行内嵌 |）：touchActivity 不按 7 列写日期，落 registerProject 整行重建
  {
    const s = setup();
    setIndexLine(s, /^- 栈标签：.*$/m, '- 栈标签：rust · gpui');
    const broken = [
      '# 项目登记', '',
      '| 项目 | 路径 | remote | 记忆目录 | 定位 | 最近活跃 | 技术栈 |',
      '|---|---|---|---|---|---|---|',
      '<!-- keep-one-memory:projects:start -->',
      `| proj | ${s.proj} | - | .keep-memory | 定|位 | 2020-01-01 |`,
      '<!-- keep-one-memory:projects:end -->', '',
    ].join('\n');
    write(regPath(s), broken);
    assert('284 劈列坏行确为 9 元素', rowOf(s).split('|').length === 9, rowOf(s));

    const f = kom(['focus', '劈列坏行回归'], s);
    assert('284 劈列坏行 focus 退出 0', f.code === 0, f.out + f.err);
    const reg = read(regPath(s)) || '';
    const rows = reg.split(/\r?\n/).filter(l => l.startsWith('| proj |'));
    assert('284 劈列坏行重建后仍单行', rows.length === 1, reg);
    const cells = rows[0].split('|');
    assert('284 劈列坏行重建为 7 列 9 元素', cells.length === 9, rows[0]);
    assert('284 重建后活跃日期在 cells[6] 且为今日', (cells[6] || '').trim() === TODAY, rows[0]);
    assert('284 重建后技术栈在 cells[7] 且未串列', (cells[7] || '').trim() === 'rust · gpui', rows[0]);
    assert('284 重建后路径保留且日期未写进定位列', (cells[2] || '').trim() === s.proj && !(cells[5] || '').includes(TODAY), rows[0]);

    const f2 = kom(['focus', '劈列坏行重建后再刷新'], s);
    assert('284 重建后再次 focus 仍单行且技术栈不变', f2.code === 0
      && (read(regPath(s)) || '').split(/\r?\n/).filter(l => l.startsWith('| proj |')).length === 1
      && stackOf(s) === 'rust · gpui', f2.out + f2.err + rowOf(s));
  }
}

export const groups = [{ n: 284, fn: G284 }];
