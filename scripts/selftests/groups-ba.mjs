// groups-ba.mjs — 组 228：写前对账按改写范围（UG-05）
// focus / log --focus 缺省只比对接力棒文件分片；其余写命令与显式 --if-ver 保持整层；
// 非本机 lastver 仍拒写；无分片旧档回退整层；行尾/BOM 归一化不误报。
import fs from 'node:fs';
import path from 'node:path';

import { MEM, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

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
  write(p, (read(p) || '') + '\n- 2026-12-19 直接编辑决策：写前对账范围测试\n');
}
function memver(s) {
  const out = kom(['memver'], s).out;
  return (out.match(/[0-9a-f]{8}/) || [''])[0];
}

function G228() {
  group('写前对账按改写范围');

  // ① recall 后直接编辑决策与日志，再 log --focus：放行，两处写入都落盘
  {
    const s = setup();
    const rec = kom(['recall'], s);
    assert('228 recall 成功', rec.code === 0, rec.out + rec.err);
    editDecisions(s);
    const logPath = path.join(MEM(s), 'log', `${TODAY}.md`);
    write(logPath, `# ${TODAY}\n\n## 完成\n\n- 09:00 读取后直接编辑的日志行\n\n`);
    const r = kom(['log', 'UG05 收尾摘要', '--focus', 'UG05 收尾焦点'], s);
    assert('228 改决策与日志后 log --focus 放行', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assertIncludes('228 日志写入落盘', read(logPath) || '', 'UG05 收尾摘要');
    assertIncludes('228 接力棒焦点落盘', read(path.join(MEM(s), 'open-loops.md')) || '', 'UG05 收尾焦点');
    const lv = readLastver(s);
    assert('228 写后 lastver 带目标文件分片', typeof (lv.slices || {})['open-loops.md'] === 'string', JSON.stringify(lv).slice(0, 200));
    // 卡 24 起当日日志也是按范围对账的目标：分片键 = 接力棒 + 当日日志，别的文件不进分片
    assert('228 lastver 分片只记范围目标（接力棒 + 当日日志）',
      Object.keys(lv.slices || {}).sort().join(',') === [`log/${TODAY}.md`, 'open-loops.md'].sort().join(','), JSON.stringify(lv.slices));
  }

  // ② recall 后直接编辑决策，再 focus：放行
  {
    const s = setup();
    kom(['recall'], s);
    editDecisions(s);
    const r = kom(['focus', 'UG05 直接改后的焦点'], s);
    assert('228 改决策后 focus 放行', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assertIncludes('228 focus 写入落盘', read(path.join(MEM(s), 'open-loops.md')) || '', 'UG05 直接改后的焦点');
  }

  // ③ recall 后直接编辑接力棒，再 log --focus / focus：拒写并给重读路径，不落盘
  {
    const s = setup();
    kom(['recall'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    write(loops, (read(loops) || '') + '\n- 外部直改接力棒标记\n');
    const logPath = path.join(MEM(s), 'log', `${TODAY}.md`);
    const r = kom(['log', 'UG05 应被拒摘要', '--focus', 'UG05 应被拒焦点'], s);
    assert('228 改接力棒后 log --focus 拒写', r.code === 1 && r.err.includes('改写目标')
      && r.err.includes('open-loops.md') && r.err.includes('kom recall')
      && r.err.includes('git log -p') && r.err.includes('--if-ver'), `${r.code} ${r.out}${r.err}`);
    assert('228 拒写时日志未落盘', !(read(logPath) || '').includes('UG05 应被拒摘要'), read(logPath) || '');
    assert('228 拒写时接力棒未改', !(read(loops) || '').includes('UG05 应被拒焦点'), read(loops) || '');
    const rf = kom(['focus', 'UG05 应被拒焦点二'], s);
    assert('228 改接力棒后 focus 拒写', rf.code === 1 && rf.err.includes('改写目标')
      && rf.err.includes('open-loops.md') && rf.err.includes('kom recall'), `${rf.code} ${rf.out}${rf.err}`);
    // 范围对账遇分支切换同样按 git 检出分流文案
    const lv = readLastver(s);
    write(lastverPath(s), JSON.stringify({ ...lv, branch: 'feat-x' }));
    const rb = kom(['focus', 'UG05 切分支后焦点'], s);
    assert('228 接力棒被改且分支切换 → 检出恢复文案', rb.code === 1
      && rb.err.includes('分支从 feat-x 切到了 master') && rb.err.includes('kom recall')
      && !rb.err.includes('git log -p'), `${rb.code} ${rb.out}${rb.err}`);
    const rlb = kom(['log', 'UG05 分支日志摘要', '--focus', 'UG05 分支日志焦点'], s);
    assert('228 log --focus 同样按分支检出分流', rlb.code === 1
      && rlb.err.includes('改写目标') && rlb.err.includes('分支从 feat-x 切到了 master')
      && rlb.err.includes('kom recall') && !rlb.err.includes('git log -p'), `${rlb.code} ${rlb.out}${rlb.err}`);
  }

  // ④ 批次 / 发布 / 瘦身 / 参数写入：记忆层任意文件被改后仍整层拒写
  {
    const s = setup();
    kom(['recall'], s);
    editDecisions(s);
    // 不带 --focus 的 log 自卡 24 起按当日日志分片对账，不再在这张整层清单里（见组 237）
    const cases = [
      ['批次', ['batch', 'new', 'B1']],
      ['发布', ['release', '0.0.9']],
      ['瘦身', ['tidy']],
      ['参数', ['config', 'set', 'reflect.staleDays', '7', '--basis', '228 范围测试']],
    ];
    for (const [label, args] of cases) {
      const r = kom(args, s);
      assert(`228 ${label}仍整层拒写`, r.code === 1 && /MEMVER 已从|记忆层在你读取后被改过/.test(r.err)
        && !r.err.includes('改写目标'), `${r.code} ${r.out}${r.err}`);
    }
  }

  // ⑤ 显式 --if-ver 仍是整层：只改决策（接力棒未变）也会按整层旧指纹拒写；带当前整层指纹放行
  {
    const s = setup();
    const v0 = memver(s);
    assert('228 前置：取得整层指纹', /^[0-9a-f]{8}$/.test(v0), v0);
    editDecisions(s);
    const r = kom(['log', 'UG05 显式旧指纹', '--focus', 'UG05 显式旧焦点', '--if-ver', v0], s);
    assert('228 显式旧指纹整层拒写文案不变', r.code === 1
      && r.err.includes(`MEMVER 已从 ${v0}`) && r.err.includes('记忆层在你读取后被改过')
      && !r.err.includes('改写目标'), `${r.code} ${r.out}${r.err}`);
    const v1 = memver(s);
    assert('228 前置：改动后整层指纹变化', v1 && v1 !== v0, `${v0} -> ${v1}`);
    const r2 = kom(['log', 'UG05 显式新指纹', '--focus', 'UG05 显式新焦点', '--if-ver', v1], s);
    assert('228 显式当前整层指纹放行', r2.code === 0, `${r2.code} ${r2.out}${r2.err}`);
    assertIncludes('228 显式放行日志落盘', read(path.join(MEM(s), 'log', `${TODAY}.md`)) || '', 'UG05 显式新指纹');
    assertIncludes('228 显式放行焦点落盘', read(path.join(MEM(s), 'open-loops.md')) || '', 'UG05 显式新焦点');
  }

  // ⑥ 非本机落盘的读侧指纹：范围对账仍直接拒写
  {
    const s = setup();
    kom(['recall'], s);
    const lv = readLastver(s);
    assert('228 前置：lastver 含分片与本机 host', !!lv.slices && !!lv.host, JSON.stringify(lv).slice(0, 200));
    write(lastverPath(s), JSON.stringify({ ...lv, host: 'cloud-other-machine' }));
    const r = kom(['log', 'UG05 他机摘要', '--focus', 'UG05 他机焦点'], s);
    assert('228 他机 lastver 对 log --focus 仍拒写', r.code === 1
      && r.err.includes('另一台机器') && r.err.includes('cloud-other-machine'), `${r.code} ${r.out}${r.err}`);
    const rf = kom(['focus', 'UG05 他机焦点二'], s);
    assert('228 他机 lastver 对 focus 仍拒写', rf.code === 1
      && rf.err.includes('另一台机器') && rf.err.includes('cloud-other-machine'), `${rf.code} ${rf.out}${rf.err}`);
  }

  // ⑦ 升级前落盘的旧读侧记录（无分片或分片缺目标）：回退整层对账（改动拒写，未改动放行）
  {
    const s = setup();
    kom(['recall'], s);
    const lv = readLastver(s);
    delete lv.slices;
    write(lastverPath(s), JSON.stringify(lv));
    const decisionsPath = path.join(MEM(s), 'decisions.md');
    const orig = read(decisionsPath) || '';
    editDecisions(s);
    const r = kom(['log', 'UG05 旧档摘要', '--focus', 'UG05 旧档焦点'], s);
    assert('228 无分片旧档回退整层拒写', r.code === 1
      && r.err.includes('记忆层在你读取后被改过') && !r.err.includes('改写目标'), `${r.code} ${r.out}${r.err}`);
    write(decisionsPath, orig);
    const r2 = kom(['focus', 'UG05 旧档放行焦点'], s);
    assert('228 无分片旧档整层一致时放行', r2.code === 0, `${r2.code} ${r2.out}${r2.err}`);
  }
  {
    const s = setup();
    kom(['recall'], s);
    const lv = readLastver(s);
    write(lastverPath(s), JSON.stringify({ ...lv, slices: {} }));
    editDecisions(s);
    const r = kom(['log', 'UG05 空分片摘要', '--focus', 'UG05 空分片焦点'], s);
    assert('228 分片缺目标键回退整层拒写', r.code === 1
      && r.err.includes('记忆层在你读取后被改过') && !r.err.includes('改写目标'), `${r.code} ${r.out}${r.err}`);
  }

  // ⑧ 仅行尾或 BOM 变化（目标文件本身）：归一化同尺，不触发拒写
  {
    const s = setup();
    kom(['recall'], s);
    const loops = path.join(MEM(s), 'open-loops.md');
    const orig = read(loops) || '';
    const crlf = '\uFEFF' + orig.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
    write(loops, crlf);
    const r = kom(['log', 'UG05 行尾BOM摘要', '--focus', 'UG05 行尾BOM焦点'], s);
    assert('228 接力棒仅行尾/BOM 变化不拒写', r.code === 0, `${r.code} ${r.out}${r.err}`);
    assertIncludes('228 行尾/BOM 后焦点落盘', read(loops) || '', 'UG05 行尾BOM焦点');
  }

  // ⑨ 目标文件被删除：直接拒写并点明不存在，不给走不通的强写死路
  {
    const s = setup();
    kom(['recall'], s);
    fs.rmSync(path.join(MEM(s), 'open-loops.md'));
    const r = kom(['focus', 'UG05 删除目标焦点'], s);
    assert('228 目标文件被删除直接拒写并点明不存在', r.code === 1
      && r.err.includes('目标文件不存在') && r.err.includes('open-loops.md'), `${r.code} ${r.out}${r.err}`);
  }
}

export const groups = [{ n: 228, fn: G228 }];
