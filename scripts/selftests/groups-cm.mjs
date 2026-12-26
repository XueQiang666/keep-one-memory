// groups-cm.mjs — 竞品 P0 卡 06：被否候选拒绝值墓碑账 rej:（组 279）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { isGlobalScopeKey, isRejectedActive, isRejectedKey, rejectedCandidateKey } from '../lib/candidates.mjs';
import { duplicateRejectKey } from '../lib/reflect-read-extra.mjs';
import { safeCommandToken } from '../lib/args.mjs';

function fresh() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

// 本地日历日偏移（按年月日字段平移，跨 DST 不偏一天；与 todayStr 同口径）
function dayAgo(n) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12);
  const p2 = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

const DUP_TEXT = '重复结论甲：先写缓存再写库';
const DUP_A = '2026-01-01 重复结论甲：先写缓存再写库';
const DUP_B = '2026-01-02 重复结论甲：先写缓存再写库';

function writeDups(s, extraLines = []) {
  write(path.join(MEM(s), 'conventions.md'),
    `# 本项目必须遵守的约定\n\n${[...extraLines, `- ${DUP_A}`, `- ${DUP_B}`].join('\n')}\n`);
}

function extractRejKey(out) {
  return (String(out).match(/rej:merge:[0-9a-f]{10}/) || [])[0] || '';
}

function G279() {
  group('被否候选拒绝值墓碑账 rej:（B4b，组 279）');

  // 1. 纯函数层：键格式 / 路由 / TTL 边界 / 坏日期 / 永久语义
  {
    const k1 = rejectedCandidateKey('merge', DUP_TEXT);
    const k2 = rejectedCandidateKey('merge', DUP_TEXT);
    const k3 = rejectedCandidateKey('merge', '别的内容');
    assert('279 rejectedCandidateKey 同内容同键、不同内容不同键', k1 === k2 && k1 !== k3, `${k1} ${k3}`);
    assert('279 rej 键格式纯 ASCII 安全 token',
      /^rej:merge:[0-9a-f]{10}$/.test(k1) && safeCommandToken(k1), k1);
    assert('279 isRejectedKey 只认 rej: 前缀',
      isRejectedKey(k1) && !isRejectedKey('cross:0123456789') && !isRejectedKey('噪声词'), '');
    assert('279 isGlobalScopeKey 不把 rej: 当全局键',
      isGlobalScopeKey('cross:0123456789') && isGlobalScopeKey('dup:0123456789') && !isGlobalScopeKey(k1), '');
    assert('279 duplicateRejectKey 只取组归一化内容 key（不含行号）',
      duplicateRejectKey({ key: DUP_TEXT, items: [{ line: 1 }, { line: 99 }] }) === k1
      && duplicateRejectKey({ key: DUP_TEXT, items: [{ line: 7 }, { line: 8 }] }) === k1, '');

    const active = (date, ttl = 30) => isRejectedActive(
      { [k1]: { date, reason: 'x', scope: 'project', kind: 'merge', fp: k1 } }, k1, { today: TODAY, ttlDays: ttl });
    assert('279 TTL 当天与第 30 天仍抑制', active(TODAY) && active(dayAgo(30)), '');
    assert('279 TTL 第 31 天失效', !active(dayAgo(31)), '');
    assert('279 坏日期一律不抑制（缺失/乱码/不存在的日期）',
      !active('') && !active('not-a-date') && !active('2026-02-30') && !active(`${dayAgo(0)}x`), '');
    assert('279 未来日期保守视为有效', active(dayAgo(-1)), '');
    assert('279 未登记键不抑制', !isRejectedActive({}, k1, { today: TODAY, ttlDays: 30 }), '');
    assert('279 非 rej 键回落永久 isDismissed（999 天前仍有效）',
      isRejectedActive({ 噪声词: { date: dayAgo(999) } }, '噪声词', { today: TODAY, ttlDays: 30 })
      && isRejectedActive({ 'cross:0123456789': { date: dayAgo(999) } }, 'cross:0123456789', { today: TODAY, ttlDays: 30 })
      && !isRejectedActive({}, '噪声词', { today: TODAY, ttlDays: 30 }), '');
    assert('279 ttlDays 缺失不抑制（不写默认字面量）',
      !isRejectedActive({ [k1]: { date: TODAY } }, k1, { today: TODAY }), '');
    const custom = { [k1]: { date: dayAgo(15) } };
    assert('279 ttlDays 参数生效（15 天前：ttl 10 失效 / ttl 20 有效）',
      !isRejectedActive(custom, k1, { today: TODAY, ttlDays: 10 })
      && isRejectedActive(custom, k1, { today: TODAY, ttlDays: 20 }), '');
  }

  // 2. 完整生命周期：报告给键 → dismiss 写项目表 → 报告/apply/improve 抑制 → 过期复出 → 写时清理 → undismiss 恢复
  {
    const s = fresh();
    const conv = path.join(MEM(s), 'conventions.md');
    writeDups(s);
    const convBefore = read(conv);
    const memverBefore = kom(['memver'], s).out.trim();

    const r1 = kom(['reflect'], s);
    assert('279 reflect 列出重复组', r1.code === 0 && r1.out.includes('重复结论条目：1 组'), r1.out.slice(0, 600));
    const key = extractRejKey(r1.out);
    assert('279 报告给出可复制的 rej:merge 否决命令',
      !!key && r1.out.includes(`kom reflect --dismiss ${key} --reason "<不是同一主题>"`), r1.out.slice(0, 800));
    assertIncludes('279 报告写明 30 天抑制窗口', r1.out, '否决本组（30 天内不再列出）');
    const r1b = kom(['reflect'], s);
    assert('279 重跑报告键稳定', extractRejKey(r1b.out) === key, r1b.out.slice(0, 400));

    const imp0 = kom(['improve'], s);
    assert('279 dismiss 前 improve 出 IMP-DUP 并带同键否决提示',
      imp0.code === 0 && /^## 提案 \d+ · IMP-DUP[：:]/m.test(imp0.out)
      && imp0.out.includes(`kom reflect --dismiss ${key}`), imp0.out.slice(0, 800));

    const d = kom(['reflect', '--dismiss', key, '--reason', '暂不合'], s);
    assert('279 dismiss 退出码 0 且说明 30 天窗口',
      d.code === 0 && d.out.includes('已判噪') && d.out.includes('30 天内不再列出'), d.out + d.err);
    const projTable = JSON.parse(read(path.join(MEM(s), 'local', 'reflect', 'dismissed.json')) || 'null') || {};
    const rec = (projTable.terms || {})[key] || {};
    assert('279 项目表记 kind/reason/date/scope/fp',
      rec.kind === 'merge' && rec.reason === '暂不合' && rec.date === TODAY
      && rec.scope === 'project' && rec.fp === key, JSON.stringify(rec));
    const globalTableRaw = read(path.join(s.home, 'local', 'reflect', 'dismissed.json')) || '';
    assert('279 全局表不含 rej 键', !globalTableRaw.includes('rej:'), globalTableRaw);
    assert('279 dismiss 不改 MEMVER', kom(['memver'], s).out.trim() === memverBefore, '');
    const exportRaw = read(path.join(s.home, 'local', 'reflect', 'dismiss-export.json')) || '';
    assert('279 判噪回流摘要不含 rej 键', !exportRaw.includes('rej:'), exportRaw);

    const r2 = kom(['reflect'], s);
    assert('279 否决后报告不再列该组', r2.code === 0 && !r2.out.includes(DUP_TEXT), r2.out);
    assertIncludes('279 报告交代拒绝值抑制计数', r2.out, '重复结论：1 组被拒绝值抑制（30 天内不再列出，不参与 --apply');
    assert('279 拒绝值不混进缺词已判噪计数', !r2.out.includes('1 个已判噪'), r2.out);
    const ap = kom(['reflect', '--apply'], s);
    assert('279 --apply 对全被抑制组零改动', ap.code === 0 && ap.out.includes('无重复结论条目可合并'), ap.out + ap.err);
    assert('279 --apply 后原文逐字节未变', read(conv) === convBefore, read(conv));

    const imp1 = kom(['improve'], s);
    assert('279 improve 不再拿该组出 IMP-DUP 提案',
      imp1.code === 0 && !/^## 提案 \d+ · IMP-DUP[：:]/m.test(imp1.out) && !imp1.out.includes(DUP_TEXT), imp1.out.slice(0, 600));
    assertIncludes('279 improve 证据面交代拒绝值抑制', imp1.out, '重复结论 0 组（拒绝值抑制 1 组）');

    // 过期：改 date 为 31 天前 → 组复出；只读报告不清理磁盘；再 dismiss 别的记录时顺带清理
    const disPath = path.join(MEM(s), 'local', 'reflect', 'dismissed.json');
    const t1 = JSON.parse(read(disPath));
    t1.terms[key].date = dayAgo(31);
    write(disPath, `${JSON.stringify(t1, null, 2)}\n`);
    const r3 = kom(['reflect'], s);
    assert('279 过期后该组重新出现',
      r3.code === 0 && r3.out.includes(DUP_TEXT) && r3.out.includes('重复结论条目：1 组'), r3.out.slice(0, 800));
    assert('279 只读报告不清理过期键', (read(disPath) || '').includes(key), read(disPath));
    const dOther = kom(['reflect', '--dismiss', '噪声词', '--reason', '别的记录'], s);
    assert('279 再 dismiss 别的记录成功', dOther.code === 0, dOther.out + dOther.err);
    const t2 = JSON.parse(read(disPath));
    assert('279 写路径顺带清理过期 rej 键', !(t2.terms || {})[key] && !!(t2.terms || {})['噪声词'], JSON.stringify(t2.terms));
    const exp2 = read(path.join(s.home, 'local', 'reflect', 'dismiss-export.json')) || '';
    assert('279 普通词回流正常且不含 rej 键', exp2.includes('噪声词') && !exp2.includes('rej:'), exp2);

    const d2 = kom(['reflect', '--dismiss', key, '--reason', '暂不合'], s);
    assert('279 过期后可重新 dismiss', d2.code === 0, d2.out + d2.err);
    assert('279 重新 dismiss 后不再列出', !kom(['reflect'], s).out.includes(DUP_TEXT), '');
    const u = kom(['reflect', '--undismiss', key], s);
    assert('279 undismiss 退出码 0', u.code === 0 && u.out.includes('已撤销判噪'), u.out + u.err);
    const r4 = kom(['reflect'], s);
    assert('279 undismiss 后立即重新列出',
      r4.code === 0 && r4.out.includes(DUP_TEXT) && r4.out.includes('重复结论条目：1 组'), r4.out.slice(0, 800));
  }

  // 3. 边界与旧契约回归：互斥 / 无项目层 / 只读模式 / 混列 / 永久语义
  {
    const s = fresh();
    writeDups(s);
    const r = kom(['reflect'], s);
    const key = extractRejKey(r.out);
    assert('279 夹具拿到 rej 键', !!key, r.out.slice(0, 400));

    assert('279 --dismiss 与 --apply 互斥（rej 键）', kom(['reflect', '--dismiss', key, '--apply'], s).code === 1, '');
    assert('279 --dismiss 与 --undismiss 同传拒收', kom(['reflect', '--dismiss', key, '--undismiss', key], s).code === 1, '');

    const badCtrl = kom(['reflect', '--dismiss', 'bad\tkey', '--reason', 'x'], s);
    assert('279 --dismiss 拒绝含控制字符的键',
      badCtrl.code !== 0 && (badCtrl.out + badCtrl.err).includes('控制字符'), badCtrl.out + badCtrl.err);
    const badRej = kom(['reflect', '--dismiss', 'rej:merge:xyz', '--reason', 'x'], s);
    assert('279 --dismiss 校验 rej: 键格式（rej:<类型>:<10位hex>）',
      badRej.code !== 0 && (badRej.out + badRej.err).includes('拒绝值候选键格式'), badRej.out + badRej.err);
    assert('279 非法键不落盘',
      !(read(path.join(MEM(s), 'local', 'reflect', 'dismissed.json')) || '').includes('rej:merge:xyz'), '');

    const solo = path.join(s.dir, 'solo');
    fs.mkdirSync(solo, { recursive: true });
    const noProj = kom(['reflect', '--dismiss', key, '--reason', 'x'], s, { cwd: solo });
    assert('279 无项目层 dismiss rej 键非零中文报错',
      noProj.code === 1 && (noProj.out + noProj.err).includes('未找到项目记忆'), noProj.out + noProj.err);
    assert('279 无项目层不写全局表',
      !(read(path.join(s.home, 'local', 'reflect', 'dismissed.json')) || '').includes('rej:'), '');

    const roD = kom(['reflect', '--dismiss', key], s, { env: { KOM_READ_ONLY: '1' } });
    assert('279 KOM_READ_ONLY 下 --dismiss 拒写',
      roD.code === 1 && (roD.out + roD.err).includes('只读模式'), roD.out + roD.err);
    assert('279 只读拒写未落盘',
      !(read(path.join(MEM(s), 'local', 'reflect', 'dismissed.json')) || '').includes(key), '');

    kom(['reflect', '--dismiss', key, '--reason', '暂不合'], s);
    const roU = kom(['reflect', '--undismiss', key], s, { env: { KOM_READ_ONLY: '1' } });
    assert('279 KOM_READ_ONLY 下 --undismiss 拒写',
      roU.code === 1 && (roU.out + roU.err).includes('只读模式'), roU.out + roU.err);
    assert('279 只读拒写后项目表仍保留该键',
      (read(path.join(MEM(s), 'local', 'reflect', 'dismissed.json')) || '').includes(key), '');

    // --list-dismissed 混列：普通词条 + 有效 rej + 过期 rej
    const disPath = path.join(MEM(s), 'local', 'reflect', 'dismissed.json');
    const doc = JSON.parse(read(disPath));
    doc.terms['噪声词'] = { date: dayAgo(40), reason: '老词条', scope: 'term' };
    const expiredKey = rejectedCandidateKey('merge', '过期组内容');
    doc.terms[expiredKey] = { date: dayAgo(31), reason: '过期否决', scope: 'project', kind: 'merge', fp: expiredKey };
    write(disPath, `${JSON.stringify(doc, null, 2)}\n`);
    const list = kom(['reflect', '--list-dismissed'], s);
    assert('279 list-dismissed 混列普通词条与 rej 项',
      list.code === 0 && list.out.includes('噪声词') && list.out.includes('老词条')
      && list.out.includes(key) && list.out.includes(expiredKey), list.out + list.err);
    assertIncludes('279 list 显示 rej 类型', list.out, '类型 merge');
    assertIncludes('279 list 有效项显示剩余抑制 30 天', list.out, '剩余抑制 30 天');
    assertIncludes('279 list 过期项标注已过期（下次写入清理）', list.out, '已过期（下次写入清理）');
    assert('279 list 不清理磁盘过期项', (read(disPath) || '').includes(expiredKey), '');

    // 普通词条 / cross: / dup: 旧日期仍按永久语义列出（不标过期/剩余天数）
    const globalPath = path.join(s.home, 'local', 'reflect', 'dismissed.json');
    write(globalPath, `${JSON.stringify({
      updated: TODAY,
      terms: {
        'cross:0123456789': { date: dayAgo(90), reason: '老', scope: 'cross' },
        'dup:0123456789': { date: dayAgo(90), reason: '老', scope: 'dup' },
      },
    }, null, 2)}\n`);
    const list2 = kom(['reflect', '--list-dismissed'], s);
    const crossLine = list2.out.split(/\r?\n/).find(l => l.includes('cross:0123456789')) || '';
    const dupLine = list2.out.split(/\r?\n/).find(l => l.includes('dup:0123456789')) || '';
    assert('279 全局键旧日期仍按原格式永久列出',
      list2.code === 0 && crossLine.includes('[全局]') && dupLine.includes('[全局]')
      && !crossLine.includes('已过期') && !crossLine.includes('剩余抑制'), list2.out);
  }

  // 4. 严格读边界：dismissed.json 目录占位时读侧报错、绝不覆盖
  {
    const s = fresh();
    writeDups(s);
    const disPath = path.join(MEM(s), 'local', 'reflect', 'dismissed.json');
    fs.rmSync(disPath, { recursive: true, force: true });
    fs.mkdirSync(disPath, { recursive: true });
    const r = kom(['reflect'], s);
    assert('279 dismissed.json 目录占位时 reflect 严格报错',
      r.code === 1 && (r.out + r.err).includes('读取失败'), r.out + r.err);
    assert('279 目录占位未被当空表覆盖', fs.statSync(disPath).isDirectory(), '');
    const l = kom(['reflect', '--list-dismissed'], s);
    assert('279 dismissed.json 不可读时 list 同样报错不覆盖',
      l.code === 1 && (l.out + l.err).includes('读取失败') && fs.statSync(disPath).isDirectory(), l.out + l.err);
    const imp = kom(['improve'], s);
    assert('279 dismissed.json 不可读时 improve 同样严格报错',
      imp.code === 1 && (imp.out + imp.err).includes('读取失败'), imp.out + imp.err);
  }

  // 5. 行号偏移同键 + applyMergeDuplicates 函数级纵深防御
  {
    const s = fresh();
    writeDups(s);
    const k1 = extractRejKey(kom(['reflect'], s).out);
    writeDups(s, ['', '无关条目：这是一条完全无关的约定', '']);
    const k2 = extractRejKey(kom(['reflect'], s).out);
    assert('279 上方插行/无关条目后同组键不变', !!k1 && k1 === k2, `${k1} vs ${k2}`);

    const s2 = fresh();
    const conv = path.join(MEM(s2), 'conventions.md');
    write(conv, `${read(conv)}\n- 2026-01-01 重复条目丙：先写缓存再写库\n- 2026-01-02 重复条目丙：先写缓存再写库\n`);
    const before = read(conv);
    const libUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'reflect.mjs')).href;
    const extraUrl = pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', 'reflect-read-extra.mjs')).href;
    const code = `import fs from 'node:fs';
      const path = await import('node:path');
      const { applyMergeDuplicates } = await import(${JSON.stringify(libUrl)});
      const { duplicateRejectKey } = await import(${JSON.stringify(extraUrl)});
      const p = ${JSON.stringify(conv)};
      const lines = fs.readFileSync(p, 'utf8').split(/\\r?\\n/);
      const i1 = lines.findIndex(l => l.includes('2026-01-01 重复条目丙'));
      const i2 = lines.findIndex(l => l.includes('2026-01-02 重复条目丙'));
      const dups = [{ file: 'conventions.md', key: '重复条目丙：先写缓存再写库', items: [
        { file: 'conventions.md', idx: [i1], line: i1 + 1, raw: lines[i1], date: '2026-01-01' },
        { file: 'conventions.md', idx: [i2], line: i2 + 1, raw: lines[i2], date: '2026-01-02' },
      ]}];
      const memDir = ${JSON.stringify(MEM(s2))};
      const key = duplicateRejectKey(dups[0]);
      const dir = path.join(memDir, 'local', 'reflect');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'dismissed.json'), JSON.stringify({
        updated: ${JSON.stringify(TODAY)},
        terms: { [key]: { date: ${JSON.stringify(TODAY)}, reason: 't', scope: 'project', kind: 'merge', fp: key } },
      }, null, 2));
      const r = applyMergeDuplicates({ memDir }, dups, ${JSON.stringify(TODAY)});
      console.log('MARKED=' + r.marked + ' KEY=' + key);`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s2.proj, encoding: 'utf8',
      env: { ...process.env, KOM_HOME: s2.home, KOM_TOOLS_HOME: s2.tools },
    });
    assert('279 applyMergeDuplicates 函数级过滤被否组（MARKED=0）',
      r.status === 0 && (r.stdout || '').includes('MARKED=0'), `${r.status} ${r.stdout || ''}${r.stderr || ''}`);
    assert('279 函数级过滤后原文逐字节未变', read(conv) === before, read(conv));
  }

  // 6. reflect.rejectDays 覆盖生效 + 默认值声明
  {
    const s = fresh();
    writeDups(s);
    const key = extractRejKey(kom(['reflect'], s).out);
    kom(['reflect', '--dismiss', key, '--reason', '暂不合'], s);
    const set = kom(['config', 'set', 'reflect.rejectDays', '10', '--basis', '279 回归：缩短拒绝值抑制窗口'], s);
    assert('279 config set reflect.rejectDays 成功', set.code === 0, set.out + set.err);
    const disPath = path.join(MEM(s), 'local', 'reflect', 'dismissed.json');
    const doc = JSON.parse(read(disPath));
    doc.terms[key].date = dayAgo(15);
    write(disPath, `${JSON.stringify(doc, null, 2)}\n`);
    const r15 = kom(['reflect'], s);
    assert('279 ttl=10 时 15 天前的否决失效（组复出）',
      r15.code === 0 && r15.out.includes(DUP_TEXT), r15.out.slice(0, 800));
    const doc2 = JSON.parse(read(disPath));
    doc2.terms[key].date = dayAgo(5);
    write(disPath, `${JSON.stringify(doc2, null, 2)}\n`);
    const r5 = kom(['reflect'], s);
    assert('279 ttl=10 时 5 天前的否决仍抑制',
      r5.code === 0 && !r5.out.includes(DUP_TEXT) && r5.out.includes('1 组被拒绝值抑制'), r5.out.slice(0, 800));
    const list = kom(['reflect', '--list-dismissed'], s);
    assertIncludes('279 list 剩余抑制天数按覆盖后的 ttl 计算', list.out, '剩余抑制 5 天');

    const defs = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'config.defaults.json')) || '{}');
    const p = defs.params?.['reflect.rejectDays'];
    assert('279 reflect.rejectDays 默认 30 / int / project / 1–365',
      p && p.value === 30 && p.type === 'int' && p.scope === 'project'
      && p.min === 1 && p.max === 365 && !!p.label && !!p.why, JSON.stringify(p));
  }

  // 7. 文档与 CHANGELOG 锚定
  {
    const doc = read(path.join(KOM_DIR_FOR_TEST, 'references', 'command-reference.md')) || '';
    assert('279 command-reference 写明 rej: 拒绝值账与 TTL/撤销/只抑制候选',
      ['rej:', 'reflect.rejectDays', '--undismiss', '--list-dismissed', '只抑制候选', 'IMP-DUP'].every(k => doc.includes(k)), '');
    const hyg = read(path.join(KOM_DIR_FOR_TEST, 'references', 'memory-hygiene.md')) || '';
    assert('279 memory-hygiene 写明拒绝值墓碑账边界',
      ['拒绝值墓碑账', '30 天', '只抑制候选，不删原文', '不按规则号整体判噪', 'promote'].every(k => hyg.includes(k)), '');
    const cl = read(path.join(KOM_DIR_FOR_TEST, 'CHANGELOG.md')) || '';
    // 顶部说明里也提到 `## [未发布]`（带反引号），这里只认真正的二级标题行
    const unreleased = (cl.split('\n## [未发布]')[1] || '').split(/\n## \d/)[0];
    assert('279 CHANGELOG 未发布新增段记录拒绝值墓碑抑制',
      /### 新增[\s\S]*rej:[\s\S]*### 变更/.test(unreleased), unreleased.slice(0, 400));
    const groupsReg = read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'selftest-groups.mjs')) || '';
    assert('279 自测组 279 已注册',
      groupsReg.includes('groups-cm.mjs') && groupsReg.includes('...groupsCM'), '');
  }
}

export const groups = [{ n: 279, fn: G279 }];
