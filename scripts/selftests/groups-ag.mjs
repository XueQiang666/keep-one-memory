// groups-ag.mjs — 2026-12-02 复审遗留低风险项（CR-019）
// 五项收敛：闭环残留分区单点 / doctor 渲染表 / status 分节返回值 / 配置恢复单点 / realpath 兜底单点
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, assert, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

const libUrl = (f) => pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)).href;

function spawnModule(s, code) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.proj,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
}

function libText(f) {
  return read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';
}

// 组 190：CR-019 —— 「闭环残留」分区边界三处实现收敛成 residueSection 单点
function G190() {
  group('CR-019 闭环残留分区单点');

  const batch = libText('batch.mjs');
  assert('190 残留分区单点已导出', batch.includes('export function residueSection'), batch.slice(0, 200));
  assert('190 残留分区走 sectionBounds', /residueSection\(b\)\s*\{\s*return sectionBounds\(b\.lines, RESIDUE_HEAD_RE\)/.test(batch), '未复用 sectionBounds');
  assert('190 不再手抄分区边界正则', !batch.includes('SECTION_BOUNDARY_RE'), 'batch.mjs 仍在直接使用 SECTION_BOUNDARY_RE');
  assert('190 残留标题精确匹配', /export const SECTION_RESIDUE_RE = \/\^##\\s\*闭环残留\\s\*\$\/m?;/.test(libText('markdown.mjs')), '标题正则不是精确匹配');
  assert('190 batch 复用单点标题常量', /const RESIDUE_HEAD_RE = SECTION_RESIDUE_RE;/.test(batch), '未复用 SECTION_RESIDUE_RE');

  // 模块级：无分区 → null；有分区 → 区间只覆盖到下一个 ## 为止。
  const s = sandbox({ git: true });
  const mod = spawnModule(s, `const { residueSection } = await import(${JSON.stringify(libUrl('batch.mjs'))});`
    + `const none = residueSection({ lines: ['# 批次', '- [ ] CR-1 卡'] });`
    + `const sec = residueSection({ lines: ['# 批次', '- [ ] CR-1 卡', '## 闭环残留', '- CR-1：a', '', '## 其他', '- CR-1：b'] });`
    + `const variant = residueSection({ lines: ['## 闭环残留（旧）', '- CR-1：c'] });`
    + `console.log(JSON.stringify({ none, sec, variant }));`);
  assert('190 模块可加载', mod.status === 0, mod.stderr);
  const parsed = JSON.parse(mod.stdout);
  assert('190 无分区返回 null', parsed.none === null, JSON.stringify(parsed.none));
  assert('190 分区区间正确', parsed.sec && parsed.sec.head === 2 && parsed.sec.start === 3 && parsed.sec.end === 5, JSON.stringify(parsed.sec));
  assert('190 标题变体不算本分区', parsed.variant === null, JSON.stringify(parsed.variant));

  // 行为级：残留落在精确分区内、卡片插在分区头之前、清除只动本分区。
  kom(['init', '--global'], s);
  kom(['init'], s);
  kom(['batch', 'new', 'cr019'], s);
  const cur = read(path.join(MEM(s), 'batches', '.current')).trim();
  const file = path.join(MEM(s), 'batches', cur);
  kom(['batch', 'add', 'CR-1', '第一张'], s);
  kom(['batch', 'residue', 'CR-1', '甲'], s);

  const before = read(file);
  write(file, `${before}\n## 闭环残留（旧）\n\n- CR-1：旧分区同名行\n`);
  assert('190 手工改后重读', kom(['recall'], s).code === 0);

  kom(['batch', 'add', 'CR-2', '第二张'], s);
  kom(['batch', 'residue', 'CR-2', '乙'], s);
  const after = read(file);
  const lines = after.split(/\r?\n/);
  const exactHead = lines.findIndex(l => l.trim() === '## 闭环残留');
  const variantHead = lines.findIndex(l => l.trim() === '## 闭环残留（旧）');
  const cardIdx = lines.findIndex(l => l.trim().startsWith('- [ ] CR-2'));
  const residueIdx = lines.findIndex(l => l.trim().startsWith('- CR-2：乙'));
  assert('190 卡片插在分区头之前', cardIdx !== -1 && cardIdx < exactHead, JSON.stringify(lines));
  assert('190 残留落在精确分区内', residueIdx > exactHead && (variantHead === -1 || residueIdx < variantHead), JSON.stringify(lines));
  assert('190 标题变体不被当作本分区', variantHead === -1 || exactHead < variantHead, JSON.stringify(lines));

  const cleared = kom(['batch', 'residue', 'CR-1', '--clear'], s);
  assert('190 清除退出 0', cleared.code === 0, cleared.err || cleared.out);
  const clearedText = read(file);
  assert('190 清除只动精确分区', !clearedText.includes('- CR-1：甲') && clearedText.includes('- CR-1：旧分区同名行'), clearedText);
}

// 组 191：CR-019 —— doctor 安装状态渲染从 if 级联收敛成 状态 → 渲染函数表
function G191() {
  group('CR-019 doctor 渲染表驱动');

  const doc = libText('doctor.mjs');
  assert('191 静默态显式列出', /const SILENT_LABELS = new Set\(\[[^\]]*'未安装'/.test(doc), '未找到 SILENT_LABELS');
  const labels = ['已链接', '拷贝一致', '链接失效', '链接不生效', '无法校验', '路径被文件占用', '非自有目录', '指向其他目录', '拷贝过期'];
  const renderers = doc.slice(doc.indexOf('const RENDERERS = {'));
  for (const label of labels) {
    assert(`191 渲染表含「${label}」`, renderers.includes(`'${label}'`), renderers.slice(0, 200));
  }
  const body = doc.slice(doc.indexOf('const renderInstall = '), doc.indexOf('for (const row of inspectDeploymentRows())'));
  assert('191 renderInstall 只剩查表', body.split(/\r?\n/).filter(l => l.trim()).length <= 5, body);
  assert('191 未知状态落兜底', /RENDERERS\[st\.label\] \|\| RENDERERS\['拷贝过期'\]/.test(doc), '未找到兜底分支');

  // 行为级：junction 装到仓库本体 → 渲染「已链接」。
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  fs.mkdirSync(path.join(s.tools, '.claude', 'skills'), { recursive: true });
  fs.symlinkSync(KOM_DIR_FOR_TEST, path.join(s.tools, '.claude', 'skills', 'keep-one-memory'), process.platform === 'win32' ? 'junction' : 'dir');
  const out = kom(['doctor'], s);
  assert('191 doctor 退出码 0/1', out.code === 0 || out.code === 1, out.err);
  assert('191 渲染已链接', /Claude Code：junction\/本体 → 仓库内容即时生效/.test(out.out), out.out.slice(0, 600));
  assert('191 未把已链接渲染成过期', !out.out.includes('是普通拷贝且已过期'), out.out.slice(0, 600));
}

// 组 192：CR-019 —— status 各节 return 自己算出的东西，runSections 统一并入 ctx
function G192() {
  group('CR-019 status 分节返回值');

  const report = libText('report.mjs');
  const recall = libText('recall.mjs');
  assert('192 runSections 合并返回值', /Object\.assign\(context, produced\)/.test(report), report);
  assert('192 statusGlobal 返回 today', /return \{ today \};/.test(recall), '未找到 statusGlobal 返回值');
  assert('192 statusProject 返回统计', /return \{ mv, terms, decisions, decPlaceholders, deprCount, decKB, loops, pending, logs \};/.test(recall), '未找到 statusProject 返回值');
  const cmdStatus = recall.split('export function cmdStatus')[1].split('\n}')[0];
  assert('192 cmdStatus 不再就地挂字段', !/ctx\.today =|Object\.assign\(ctx,/.test(cmdStatus), cmdStatus);

  const s = sandbox({ git: true });
  const mod = spawnModule(s, `const { runSections } = await import(${JSON.stringify(libUrl('report.mjs'))});`
    + `const ctx = { args: {} };`
    + `runSections([c => ({ a: 1 }), c => { c.b = c.a + 1; return { c: 3 }; }, c => { c.seen = [c.a, c.b, c.c]; }], ctx);`
    + `console.log(JSON.stringify(ctx));`);
  assert('192 模块可加载', mod.status === 0, mod.stderr);
  const ctx = JSON.parse(mod.stdout);
  assert('192 前节返回值供后节使用', ctx.seen && ctx.seen[0] === 1 && ctx.seen[1] === 2 && ctx.seen[2] === 3, JSON.stringify(ctx));

  // 行为级：statusSignals 依赖 statusGlobal 算出的 today，输出必须仍有展示信号行。
  kom(['init', '--global'], s);
  kom(['init'], s);
  const st = kom(['status', '--metrics'], s);
  assert('192 status 退出 0', st.code === 0, st.out + st.err);
  assert('192 全局段在前、统计段在后', st.out.indexOf('全局目录') < st.out.indexOf('复用信号'), st.out);
  assert('192 跨节取到 today', st.out.includes('复用信号') && !st.out.includes('undefined'), st.out);
}

// 组 193：CR-019 —— 未完成事务恢复只在命令入口做一次
function G193() {
  group('CR-019 配置恢复单点');

  const cfg = libText('config.mjs');
  const calls = cfg.match(/recoverConfigTransaction\(proj\);/g) || []; // 带分号＝调用点，定义处是 `{`
  assert('193 恢复调用点为 3 处', calls.length === 3, `实际 ${calls.length} 处`);
  const setBody = cfg.split('export function setParam')[1].split('export function unsetParam')[0];
  const unsetBody = cfg.split('export function unsetParam')[1].split('export function cmdConfig')[0];
  assert('193 setParam 内不再恢复', !setBody.includes('recoverConfigTransaction'), setBody.slice(0, 400));
  assert('193 unsetParam 内不再恢复', !unsetBody.includes('recoverConfigTransaction'), unsetBody.slice(0, 400));
  assert('193 回滚语义保留', /catch \(err\) \{\s*try \{ recoverConfigTransaction\(proj\); \}/.test(cfg), 'commitConfigChange 的 catch 恢复被删');

  // 行为级：崩溃残留的事务记录仍由下一次 config set 在入口恢复。
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const configFile = path.join(MEM(s), 'config.json');
  const original = '{\n  "reflect.staleDays": 30\n}\n';
  write(configFile, original);
  // 真实崩溃序列是「读侧先读到 30 → 某次写入提交了配置却在记账前被杀」：读侧指纹必须落在崩溃之前，
  // 否则重读到的只是半状态（25）——那本就不是任何一次提交后的现场，恢复回 30 反而与读侧指纹打架。
  assert('193 崩溃前重读', kom(['recall'], s).code === 0);
  const txnFile = path.join(MEM(s), 'local', 'reflect', 'config-txn.json');
  fs.mkdirSync(path.dirname(txnFile), { recursive: true });
  write(txnFile, `${JSON.stringify({ schema: 1, key: 'reflect.staleDays', row: {}, configBefore: original, tuningBefore: null })}\n`);
  // 半状态：配置已被改成 25 但账本没写。
  write(configFile, '{\n  "reflect.staleDays": 25\n}\n');

  const set = kom(['config', 'set', 'reflect.staleDays', '22', '--basis', 'CR-019 入口恢复回归'], s);
  assert('193 入口恢复后写入成功', set.code === 0, set.out + set.err);
  assert('193 事务记录已清理', !fs.existsSync(txnFile));
  const tuning = path.join(MEM(s), 'local', 'reflect', 'tuning.jsonl');
  const rows = (read(tuning) || '').split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert('193 恢复后旧值取事务前现场', rows.length === 1 && rows[0].from === 30 && rows[0].to === 22, JSON.stringify(rows));
}

// 组 194：CR-019 —— realpath 兜底收敛成 realOrResolve / realOrNull 两档
function G194() {
  group('CR-019 realpath 兜底单点');

  for (const f of ['deliverable.mjs', 'deploy-inspect.mjs', 'doctor.mjs', 'host-write.mjs', 'base.mjs', 'install.mjs', 'wire.mjs', 'hooks.mjs']) {
    const text = libText(f);
    assert(`194 ${f} 不再手抄 realpath 兜底`, !text.includes('realpathSync('), `${f} 仍含 realpathSync`);
  }
  const io = libText('io.mjs');
  assert('194 两档语义都在 io', io.includes('export function realOrResolve') && io.includes('export function realOrNull'), io.slice(0, 200));

  const s = sandbox({ git: true });
  const missing = path.join(s.dir, 'nope');
  const real = path.join(s.dir, 'real');
  fs.mkdirSync(real, { recursive: true });
  const dangling = path.join(s.dir, 'dangling');
  fs.symlinkSync(path.join(s.dir, 'gone'), dangling, process.platform === 'win32' ? 'junction' : 'dir');
  const mod = spawnModule(s, `const { realOrResolve, realOrNull } = await import(${JSON.stringify(libUrl('io.mjs'))});`
    + `const r = { missingNull: realOrNull(${JSON.stringify(missing)}), missingResolve: realOrResolve(${JSON.stringify(missing)}),`
    + ` realNull: realOrNull(${JSON.stringify(real)}), danglingNull: realOrNull(${JSON.stringify(dangling)}),`
    + ` danglingResolve: realOrResolve(${JSON.stringify(dangling)}) };`
    + `console.log(JSON.stringify(r));`);
  assert('194 模块可加载', mod.status === 0, mod.stderr);
  const r = JSON.parse(mod.stdout);
  assert('194 不存在 → null', r.missingNull === null, JSON.stringify(r.missingNull));
  assert('194 不存在 → resolve 兜底', r.missingResolve === path.resolve(missing), r.missingResolve);
  assert('194 真实目录可解析', typeof r.realNull === 'string' && r.realNull.length > 0, JSON.stringify(r.realNull));
  assert('194 悬空链接 → null', r.danglingNull === null, JSON.stringify(r.danglingNull));
  assert('194 悬空链接 → resolve 兜底不抛', r.danglingResolve === path.resolve(dangling), r.danglingResolve);
}

export const groups = [
  { n: 190, fn: G190 },
  { n: 191, fn: G191 },
  { n: 192, fn: G192 },
  { n: 193, fn: G193 },
  { n: 194, fn: G194 },
];
