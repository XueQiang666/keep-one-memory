// 组 82：M9 条目生命周期（0.0.29，D-06 后半）
// 验收口径（评审档 §6 M9）：
//   ① 能回答「这条 90 天没被看见过」：冷判定 = ≥lifecycle.coldDays 无检索展示且未废弃
//   ② 数据全部来自既有信号区（presented.jsonl search 行 + searchUnits 同源指纹），不新建 sink
//   ③ 只列出供 agent 判断：不评分、不排序、不自动处置；冷 ≠ 无用的口径在输出里可见
//   ④ 展示账为空时诚实交代「冷 = 从未被展示」口径；不冒充实数据
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { lockFileFor } from '../lib/lock.mjs';

import { DAYS_AGO, KOM, MEM, TIDY_BATON, TODAY, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

function metricsRows(s, cmd) {
  return (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '')
    .split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(o => o && (!cmd || o.cmd === cmd));
}

// 从 search 输出拿某条目的 id（文件:指纹）。注意：search 非只读会落展示账（这正是 M9 的数据源），
// 调用方要么故意用它做「展示动作」，要么从 --cold 输出解析 fp 查询（不产生展示）。
function searchIdOf(s, kw) {
  const r = kom(['search', kw], s);
  const m = r.out.match(/id：([^\s]+):([a-f0-9]{10})/);
  return m ? `${m[1]}:${m[2]}` : null;
}

function fpsIn(out) {
  return [...out.matchAll(/fp=([a-f0-9]{10})/g)].map(m => m[1]);
}

function G82() {
  group('M9 条目生命周期（冷条目）');

  // ---------- ① 冷判定基础：满龄无展示 → 冷；未满龄 → 不冷；展示账为空要交代 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      `- ${DAYS_AGO(106)} · 旧口径甲：早就不常被引用的决策`,
      `- ${DAYS_AGO(105)} · 旧口径乙：也很久没人看了`,
      `- ${DAYS_AGO(3)} · 新口径丙：今天还在用的`,
    ].join('\n'));
    const r = kom(['reflect', '--cold'], s);
    assert('M9 退出 0', r.code === 0, `exit=${r.code} ${r.err.slice(0, 120)}`);
    assertIncludes('M9 满龄条目判冷（甲）', r.out, '旧口径甲');
    assertIncludes('M9 满龄条目判冷（乙）', r.out, '旧口径乙');
    assert('M9 未满龄条目不列', !r.out.includes('新口径丙'), r.out.slice(0, 300));
    assertIncludes('M9 展示账为空交代退化口径', r.out, '展示账为空');
    assertIncludes('M9 冷 ≠ 无用口径可见', r.out, '冷 ≠ 无用');
    assertIncludes('M9 扫描量可见（M0-b）', r.out, '扫描量');
    const row = metricsRows(s, 'cold')[0];
    assert('M9 metrics 落 cmd=cold 且冷数正确', row && row.cold === 2 && row.window === 90, JSON.stringify(row || {}));
  }

  // ---------- ② 真实链路：search 展示过 → 不再冷（指纹与 presented.jsonl 同源） ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      `- ${DAYS_AGO(100)} · 独特词丁：将被检索展示的旧条目`,
      `- ${DAYS_AGO(100)} · 独特词戊：从未被展示的旧条目`,
    ].join('\n'));
    const before = kom(['reflect', '--cold'], s);
    assertIncludes('M9 展示前两条都冷', before.out, '冷条目 2 条');
    const [fpDing, fpWu] = fpsIn(before.out);
    assert('M9 冷列表带指纹', !!fpDing && !!fpWu && fpDing !== fpWu, `${fpDing}/${fpWu}`);
    // 展示动作：search 独特词丁（非只读 → presented.jsonl 落条目级展示）
    const sid = searchIdOf(s, '独特词丁');
    assert('M9 search 拿到 id（文件:指纹）', !!sid && sid.includes('decisions.md'), String(sid));
    const after = kom(['reflect', '--cold'], s);
    assert('M9 展示后不再冷', !after.out.includes('独特词丁') && after.out.includes('独特词戊'), after.out.slice(0, 400));
    assertIncludes('M9 交代已展示条数', after.out, '已满龄但展示账有记录 1 条');
    // 单条查询（不产生展示）：被展示过的 → 不冷
    const q = kom(['reflect', '--cold', `decisions.md:${fpDing}`], s);
    assert('M9 单条查询退出 0', q.code === 0, `exit=${q.code} ${q.err.slice(0, 120)}`);
    assertIncludes('M9 单条判定：不冷（账上有展示）', q.out, '不冷：展示账最近');
    // 单条查询：从未展示的 → 冷
    const q2 = kom(['reflect', '--cold', `decisions.md:${fpWu}`], s);
    assertIncludes('M9 单条判定：冷', q2.out, '冷：创建');
    // 对不上的 id：退出 1 且指回 search，不谎报「不存在」
    const bad = kom(['reflect', '--cold', 'decisions.md:deadbeef00'], s);
    assert('M9 未命中 id 退出 1', bad.code === 1, `exit=${bad.code}`);
    assertIncludes('M9 未命中指回 search', bad.err, 'kom search');
  }

  // ---------- ②-b B45：decisions.md 必须与 search 同一 ADR 解析口径 ----------
  // 修复前 lifecycle 用非 ADR 解析：一条决策拆成标题 + 每行正文，条数虚高、指纹与
  // search 展示账对不上——search 展示过的 ADR 在冷判定里仍算「从未展示」。
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）', '',
      '> 有取舍的决定。ADR-lite 四段式：背景 / 选项 / 决定 / 原因。', '',
      `### ${DAYS_AGO(100)} · 独特词锚：ADR 决策甲`,
      '- 决定：采用甲口径',
      '- 缘由：检索性能',
      '',
      `### ${DAYS_AGO(100)} · 独特词帆：ADR 决策乙`,
      '- 决定：采用乙口径',
      '',
    ].join('\n'));
    const before = kom(['reflect', '--cold'], s);
    assertIncludes('B45 冷判定按 ADR 节计数（2 条）', before.out, '冷条目 2 条');
    const sid = searchIdOf(s, '独特词锚');
    const idm = String(sid).match(/decisions\.md:([a-f0-9]{10})$/);
    assert('B45 search 取到 ADR 的 id', !!idm, String(sid));
    const q = kom(['reflect', '--cold', `decisions.md:${idm ? idm[1] : ''}`], s);
    assert('B45 search 的 fp 能被冷判定读回（退出 0）', q.code === 0, `exit=${q.code} ${q.err.slice(0, 120)}`);
    assertIncludes('B45 展示过的 ADR 不冷', q.out, '不冷：展示账最近');
    assert('B45 不报未命中', !q.out.includes('未命中'), q.out.slice(0, 300));
    // 体检面板同一解析口径：ADR 单元（标题 + 引言 + 2 节）4 条；旧口径按行拆成 7 条
    const ui = path.join(s.dir, 'ui.html');
    const u = kom(['ui', '--out', ui], s);
    assert('B45 ui 退出 0', u.code === 0, u.out + u.err);
    const html = read(ui) || '';
    const row = html.match(/<td>decisions\.md<\/td><td class="num">(\d+)<\/td>/);
    assert('B45 体检按 ADR 单元计数（4 条）', row && row[1] === '4', String(row && row[1]));
  }

  // ---------- ③ 废弃排除 + 无日期交代 + cap / coldDays 参数真生效 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    // 清掉 init 模板的干扰：五个数据文件全部重写为可控最小态
    write(path.join(MEM(s), 'INDEX.md'), `- ${DAYS_AGO(1)} · 占位索引\n`);
    write(path.join(MEM(s), 'decisions.md'), `- ${DAYS_AGO(1)} · 占位决策\n`);
    write(path.join(MEM(s), 'open-loops.md'), `- ${DAYS_AGO(1)} · 占位接力\n`);
    write(path.join(MEM(s), 'glossary.md'), `# 术语\n\n| 术语 | 定义 | 日期 / 来源 |\n| --- | --- | --- |\n| 占位术语 | 占位定义 | ${DAYS_AGO(1)} / 测试 |\n`);
    write(path.join(MEM(s), 'conventions.md'), [
      `- ${DAYS_AGO(120)} · [已废弃 2026-09-01] 废弃约定：被替代的旧规矩`,
      `- ${DAYS_AGO(120)} · 活约定甲：无展示`,
      `- ${DAYS_AGO(120)} · 活约定乙：无展示`,
      '- 没有日期前缀的约定行',
    ].join('\n'));
    const r = kom(['reflect', '--cold'], s);
    assert('M9 废弃条目不判冷', !r.out.includes('废弃约定'), r.out.slice(0, 300));
    assertIncludes('M9 废弃数交代', r.out, '已废弃 1');
    assertIncludes('M9 无日期条目交代', r.out, '无日期条目 3 条'); // conventions 1 + glossary 表头/分隔行 2
    assertIncludes('M9 冷条目 2', r.out, '冷条目 2 条');
    // cap 生效：冷 2 只列 1（用 fp 行数计数，不受模板干扰）
    const st = kom(['config', 'set', 'lifecycle.coldCap', '1', '--basis', '试跑：冷条目太长只看第一条'], s);
    assert('M9 coldCap 可覆盖', st.code === 0, st.err.slice(0, 120));
    const r2 = kom(['reflect', '--cold'], s);
    assertIncludes('M9 cap 截断交代', r2.out, '只列前 1');
    assert('M9 cap 后只列 1 个条目', (r2.out.match(/fp=[a-f0-9]{10}/g) || []).length === 1, r2.out.slice(0, 400));
    // coldDays 生效：400 天后无满龄条目 → 冷 0
    const st2 = kom(['config', 'set', 'lifecycle.coldDays', '400', '--basis', '试跑：只想看一年以上的死条目'], s);
    assert('M9 coldDays 可覆盖', st2.code === 0, st2.err.slice(0, 120));
    const r3 = kom(['reflect', '--cold'], s);
    assertIncludes('M9 阈值调大后冷 0', r3.out, '冷 0');
  }

  // ---------- ④ 主报告集成：非零候选报告带生命周期段；零候选报告带指向行 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    // [待确认] 20 天前触发老化候选 → 报告走非零分支，生命周期段完整出现
    write(path.join(MEM(s), 'decisions.md'), [
      `- ${DAYS_AGO(20)} · [待确认] 待裁定样本：触发老化候选`,
      `- ${DAYS_AGO(100)} · 冷样本条目：主报告应列出`,
    ].join('\n'));
    const r = kom(['reflect'], s);
    assert('M9 主报告退出 0', r.code === 0, `exit=${r.code}`);
    assertIncludes('M9 主报告扫描量带冷段', r.out, '冷条目 5 文件');
    assertIncludes('M9 主报告带冷阈值', r.out, '冷阈值 90 天');
    assertIncludes('M9 主报告生命周期段', r.out, '条目生命周期');
    assertIncludes('M9 主报告列出冷条目', r.out, '冷样本条目');
    assertIncludes('M9 主报告不处置声明', r.out, '不评分不排序不处置');
    // 零候选报告：冷条目清零后指向行消失
    write(path.join(MEM(s), 'decisions.md'), `- ${DAYS_AGO(1)} · 全新条目：不满龄不冷\n`);
    const r2 = kom(['reflect'], s);
    assert('M9 无冷时零候选行不指向', !r2.out.includes('另有冷条目'), r2.out.slice(0, 400));
    // reflect 行 metrics 带 cold 字段
    const row = metricsRows(s, 'reflect').pop();
    assert('M9 reflect 行带 cold 字段', row && typeof row.cold === 'number', JSON.stringify(row || {}));
  }

  // ---------- ⑤ 只读性：memver 与正文逐字节不变；KOM_READ_ONLY 拒收 ----------
  {
    const s = sandbox({ git: true });
    kom(['init'], s);
    write(path.join(MEM(s), 'decisions.md'), `- ${DAYS_AGO(100)} · 只读性样本条目\n`);
    const before = read(path.join(MEM(s), 'decisions.md'));
    const v1 = kom(['memver'], s).out.trim();
    kom(['reflect', '--cold'], s);
    kom(['reflect'], s);
    const after = read(path.join(MEM(s), 'decisions.md'));
    const v2 = kom(['memver'], s).out.trim();
    assert('M9 冷判定不改写正文', before === after, 'decisions.md 变了');
    assert('M9 冷判定不动 memver', v1 === v2, `${v1} → ${v2}`);
    const ro = kom(['reflect', '--cold'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M9 只读模式拒收', ro.code === 1 && ro.err.includes('KOM_READ_ONLY'), `exit=${ro.code}`);
    // 互斥
    const mix = kom(['reflect', '--cold', '--apply'], s);
    assert('M9 --cold 不与 --apply 同用', mix.code === 1 && mix.err.includes('--cold'), `exit=${mix.code}`);
    const mix2 = kom(['reflect', '--assert', '--eval'], s);
    assert('M9 --assert 不与 --eval 同用', mix2.code === 1 && mix2.err.includes('--assert'), `exit=${mix2.code}`);
  }
}

// ---------- 组 83：M10 记忆断言冒烟 ----------

function G83() {
  group('M10 记忆断言冒烟');

  // ---------- ① 三类断言 × 通过/失败 + 语法容错 + 第三态建议 ----------
  // 设计：7 条断言 = 全局 profile.md 3（cmd git ✓ / VERIFY：file profile.md ✓ / cmd 幽灵 ✗）
  //                  + 项目 decisions.md 4（file 本文件 ✓ / file 幽灵 ✗ / config 键 ✓ / config 未知 ✗）
  {
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    kom(['init'], s);
    // 全局层：file 相对 global_home 解析
    write(path.join(s.home, 'profile.md'),
      `- ${DAYS_AGO(47)} · worktree 立项（首跑待验证）：git 在 PATH [verify: cmd git]、技能文件在位 [VERIFY：file profile.md]、幽灵命令 [verify: cmd zzz-ghost-cmd-42]\n`);
    // 项目层：file 相对项目根解析
    write(path.join(MEM(s), 'decisions.md'),
      `- ${DAYS_AGO(1)} · 断言样本：本文件在位 [verify: file .keep-memory/decisions.md]、幽灵文件 [verify: file docs/no-such-file.md]、配置键 [verify: config reflect.staleDays]、未知键 [verify: config no.such.key]\n`);
    const r = kom(['reflect', '--assert'], s);
    assert('M10 退出 0', r.code === 0, `exit=${r.code} ${r.err.slice(0, 120)}`);
    assertIncludes('M10 断言计数（7 条）', r.out, '断言 7 条');
    assertIncludes('M10 通过计数', r.out, '通过 4');
    assertIncludes('M10 失败计数', r.out, '失败 2'.replace('2', '3'));
    assertIncludes('M10 失败点名 cmd', r.out, 'cmd zzz-ghost-cmd-42');
    assertIncludes('M10 失败点名 file', r.out, 'file docs/no-such-file.md');
    assert('M10 通过的 cmd git 不在失败列表', !/cmd git →/.test(r.out), r.out.slice(0, 400));
    assert('M10 全角大写写法通过（不在失败列表）', !r.out.includes('VERIFY：file profile.md →'), r.out.slice(0, 400));
    assertIncludes('M10 第三态建议（断言失效）', r.out, '[断言失效');
    assertIncludes('M10 不自动标过期的理由', r.out, '悬空指针');
    assertIncludes('M10 扫描量（全局+项目）', r.out, '全局 3 文件 + 项目 5 文件');
    const rows = (read(path.join(MEM(s), 'local', 'reflect', 'metrics.jsonl')) || '').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(o => o && o.cmd === 'assert');
    assert('M10 metrics 落 cmd=assert', rows.length === 1 && rows[0].pass === 4 && rows[0].fail === 3, JSON.stringify(rows[0] || {}));
  }

  // ---------- ② 未知类型不冒充通过 + 已标记失效待复核 + fence 内不扫 ----------
  {
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'conventions.md'), [
      `- ${DAYS_AGO(2)} · 未知类型样本 [verify: wifi router-x]`,
      `- ${DAYS_AGO(2)} · 已失效样本 [断言失效 2026-09-01]（还有 [verify: cmd node] 同行不重复验证）`,
      '',
      '```',
      '代码示例里的 [verify: cmd should-not-scan] 不验证',
      '```',
    ].join('\n'));
    const r = kom(['reflect', '--assert'], s);
    assert('M10 退出 0', r.code === 0, `exit=${r.code}`);
    assertIncludes('M10 未知类型不冒充通过', r.out, '未知类型 1 条');
    assertIncludes('M10 未知类型点名', r.out, 'wifi router-x');
    assertIncludes('M10 已标记失效待复核', r.out, '已标记失效 1 条');
    assertIncludes('M10 已失效行带日期', r.out, '（2026-09-01）');
    assert('M10 已失效行的 verify 不重复验证', !/通过 1 \/ /.test(r.out), r.out.slice(0, 300));
    assert('M10 fence 内标记不扫', !r.out.includes('should-not-scan'), r.out.slice(0, 400));
    assert('M10 同行 verify 不验证（只列已失效）', !r.out.includes('cmd node →'), r.out.slice(0, 400));
  }

  // ---------- ③ 零断言交代扫描量 + 只读性 ----------
  {
    const s = sandbox({ git: false });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['reflect', '--assert'], s);
    assert('M10 零断言退出 0', r.code === 0, `exit=${r.code}`);
    assertIncludes('M10 零断言交代扫描量', r.out, '全局 3 文件 + 项目 5 文件');
    assertIncludes('M10 零断言给写法指引', r.out, '[verify: file <路径>]');
    assertIncludes('M10 零断言 ≠ 零扫描', r.out, '零断言 ≠ 零扫描');
    // 只读性：memver 与正文不变
    const before = read(path.join(MEM(s), 'decisions.md'));
    const v1 = kom(['memver'], s).out.trim();
    kom(['reflect', '--assert'], s);
    const after = read(path.join(MEM(s), 'decisions.md'));
    const v2 = kom(['memver'], s).out.trim();
    assert('M10 断言冒烟不改写正文', before === after, 'decisions.md 变了');
    assert('M10 断言冒烟不动 memver', v1 === v2, `${v1} → ${v2}`);
    const ro = kom(['reflect', '--assert'], s, { env: { KOM_READ_ONLY: '1' } });
    assert('M10 只读模式拒收', ro.code === 1 && ro.err.includes('KOM_READ_ONLY'), `exit=${ro.code}`);
  }
}

// ---------- 组 84：批一审计修复回归（2026-11-16，F-01/F-02/F-04/F-11） ----------
// 审计档：.scratch/archive/2026-11-15-00-deep-audit.md
//   F-01 config set/unset 无写锁（与其他写侧同契约：锁 → 对账 → 写 → 自续）
//   F-02 config 写 config.json（入 MEMVER）后不自续指纹 → 下一次 log 自伤型误报
//   F-04 登记册定位列含 | 劈列损坏（消毒 ¦ + 列数精确守卫 + 整行重建修复）
//   F-11 reflect --apply 两阶段窗口内文件被改 → 盲改行（现场首行比对守卫）
function G84() {
  group('批一审计修复回归：config 写侧契约 / registry 竖线 / reflect TOCTOU');

  // F-02：config set / unset 写后自续指纹，链式写入不再被误拒
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s); // 落 last-read 指纹
    // reflect.staleDays 无参数关系约束（loopsKB 与 loopsHardKB 有 hard≥soft 关系，不适合当测试值）
    const set = kom(['config', 'set', 'reflect.staleDays', '20', '--basis', '自测：调参依据充分'], s);
    assert('F-02 config set 退出 0 且回显新指纹', set.code === 0 && set.out.includes('MEMVER'), `${set.code} ${set.out}${set.err}`);
    const log = kom(['log', '调参后的链式写入'], s);
    assert('F-02 config set 后紧接 log 不误报', log.code === 0, `${log.code} ${log.out}${log.err}`);
    assert('F-02 无自伤型误报文案', !log.err.includes('记忆层在你读取后被改过'), log.err);
    const unset = kom(['config', 'unset', 'reflect.staleDays', '--basis', '自测：撤销覆盖'], s);
    assert('F-02 config unset 退出 0', unset.code === 0, `${unset.code} ${unset.out}${unset.err}`);
    const log2 = kom(['log', '撤销覆盖后的链式写入'], s);
    assert('F-02 config unset 后紧接 log 不误报', log2.code === 0, `${log2.code} ${log2.out}${log2.err}`);
  }

  // F-01：config set 持锁时必须拒写（预置锁文件，pid=本进程=活进程）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    // 使用生产 lockFileFor，避免测试手抄哈希与锁目录分叉
    const lockFile = lockFileFor(MEM(s));
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    try {
      fs.writeFileSync(lockFile, JSON.stringify({ token: 'selftest', pid: process.pid, ts: Date.now(), cmd: 'selftest' }));
      const r = kom(['config', 'set', 'reflect.staleDays', '20', '--basis', '自测：持锁应拒写'], s);
      assert('F-01 持锁时 config set 拒写退出 1', r.code === 1, `${r.code} ${r.out}${r.err}`);
      assertIncludes('F-01 拒写给出锁占用原因', r.err, '另一 kom 进程');
    } finally {
      fs.rmSync(lockFile, { force: true });
    }
  }

  // F-01：config 接受显式 --if-ver（旧指纹拒写 / 正确指纹放行）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s);
    const bad = kom(['config', 'set', 'reflect.staleDays', '20', '--basis', '自测：旧指纹', '--if-ver', 'deadbeef00'], s);
    assert('F-01 config 旧指纹拒写', bad.code === 1 && bad.err.includes('MEMVER'), `${bad.code} ${bad.err}`);
    // memver 输出带装饰（MEMVER xxxx · 记忆层最后修改 …），--if-ver 要纯指纹
    const v = (kom(['memver'], s).out.match(/[0-9a-f]{8}/) || [''])[0];
    const okWrite = kom(['config', 'set', 'reflect.staleDays', '20', '--basis', '自测：正确指纹', '--if-ver', v], s);
    assert('F-01 config 正确指纹放行', okWrite.code === 0, `${okWrite.code} ${okWrite.out}${okWrite.err}`);
  }

  // F-04：定位列含 | → 消毒为 ¦ 不劈列；touchActivity 只刷新日期列，不改错单元格
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const idx = path.join(MEM(s), 'INDEX.md');
    write(idx, read(idx).replace('<这个项目是什么、解决什么问题>', '跨编辑器的 | 记忆 | 工具'));
    kom(['init'], s); // 重跑 init：registerProject 原位更新行，带入新定位
    kom(['focus', '竖线定位回归'], s); // touchActivity 走 9 元素精确守卫的活跃刷新
    const reg = read(path.join(s.home, 'projects.md'));
    // 只认登记表数据行（表头「| 项目 |」与分隔行排除；文件标题也含 proj，不能 includes 裸匹配）
    const isDataRow = (l) => /^\|/.test(l.trim()) && !l.startsWith('| 项目') && !l.startsWith('|---');
    const row = reg.split(/\r?\n/).find(l => isDataRow(l) && l.includes(path.basename(s.proj)));
    assert('F-04 登记行存在', !!row, reg);
    const cells = row.split('|');
    assert('F-04 定位含竖线不劈列（恰 7 列 9 元素）', cells.length === 9, row);
    assertIncludes('F-04 竖线消毒为 ¦', row, '¦');
    assert('F-04 定位文本未被日期覆盖', (cells[5] || '').includes('¦') && !(cells[5] || '').includes(TODAY), row);
    assert('F-04 日期在活跃列', (cells[6] || '').includes(TODAY) && !(cells[7] || '').includes(TODAY), row);
  }

  // F-04：旧版本遗留的劈列坏行（列数异常，项目唯一登记行）不被 cells[6] 盲改，登记/活跃时整行重建修复
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const reg = path.join(s.home, 'projects.md');
    // 模拟旧版本（未消毒时代）写入的唯一登记行：定位列含 | 劈出碎列。
    // 真实遗留场景：坏行就是该项目的登记行；登记（init）与活跃（touchActivity）都走修复。
    const bad = `| ${path.basename(s.proj)} | ${s.proj} | - | .keep-memory | - 是 A | B 的工具 | 2026-11-15 |`;
    write(reg, read(reg).replace('<!-- keep-one-memory:projects:end -->', `${bad}\n<!-- keep-one-memory:projects:end -->`));
    const isDataRow2 = (l) => /^\|/.test(l.trim()) && !l.startsWith('| 项目') && !l.startsWith('|---');
    const dataRows = () => read(reg).split(/\r?\n/).filter(l => isDataRow2(l) && l.includes(path.basename(s.proj)));
    const init2 = kom(['init'], s); // 项目登记：rowMatches 宽松匹配坏行 → 整行重建
    const rowsInit = dataRows();
    assert('F-04 init 登记即重建坏行（恰 7 列 9 元素）', init2.code === 0 && rowsInit.length === 1 && rowsInit[0].split('|').length === 9, rowsInit.join('\n'));
    const f = kom(['focus', '坏行重建回归'], s); // touchActivity：干净行走 9 元素守卫正常刷新
    const rows = dataRows();
    assert('F-04 focus 后仍单行且日期为今日', f.code === 0 && rows.length === 1 && (rows[0].split('|')[6] || '').includes(TODAY), rows.join('\n'));
    assert('F-04 坏行碎列不再存在', !read(reg).includes('是 A | B 的工具'), read(reg));
  }

  // F-11：reflect --apply 两阶段窗口内文件被改 → 现场首行与扫描原文不符就跳过，不盲改
  {
    const runApply = (projMemDir, decPath, mutate, marker, env) => {
      const code = `import fs from 'node:fs';
        const { applyMergeDuplicates } = await import(${JSON.stringify(pathToFileURL(path.join(path.dirname(KOM), 'lib', 'reflect.mjs')).href)});
        const p = ${JSON.stringify(decPath)};
        const lines = fs.readFileSync(p, 'utf8').split(/\\r?\\n/);
        const i1 = lines.findIndex(l => l.includes('2026-01-01 重复条目${marker}'));
        const i2 = lines.findIndex(l => l.includes('2026-01-02 重复条目${marker}'));
        const dups = [{ file: 'conventions.md', key: 'dup', items: [
          { file: 'conventions.md', idx: [i1], line: i1 + 1, raw: lines[i1], date: '2026-01-01' },
          { file: 'conventions.md', idx: [i2], line: i2 + 1, raw: lines[i2], date: '2026-01-02' },
        ]}];
        ${mutate ? `fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('重复条目${marker}：先写缓存再写库\\n- 2026-01-02', '重复条目${marker}：窗口内被人改了\\n- 2026-01-02'));` : ''}
        const r = applyMergeDuplicates({ memDir: ${JSON.stringify(projMemDir)} }, dups, ${JSON.stringify(TODAY)});
        console.log('MARKED=' + r.marked);`;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
        cwd: path.dirname(decPath), encoding: 'utf8',
        env: { ...process.env, KOM_HOME: env.home, KOM_TOOLS_HOME: env.tools },
      });
      return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
    };
    // 窗口内被改：守卫跳过 → 零标记、被改行保持人工内容、未改行不被误标
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const conv = path.join(MEM(s), 'conventions.md');
    write(conv, `${read(conv)}\n- 2026-01-01 重复条目甲：先写缓存再写库\n- 2026-01-02 重复条目甲：先写缓存再写库\n`);
    const stale = runApply(MEM(s), conv, true, '甲', { home: s.home, tools: s.tools });
    const after = read(conv);
    assert('F-11 窗口内被改时不盲改（MARKED=0）', stale.code === 0 && stale.out.includes('MARKED=0'), `${stale.code} ${stale.out}${stale.err}`);
    // 行级断言（模板头部本身含「[已废弃 → 见日期]」字样，不能整文 includes 判）
    const l1 = after.split('\n').find(l => l.includes('2026-01-01 重复条目甲'));
    const l2 = after.split('\n').find(l => l.includes('2026-01-02 重复条目甲'));
    assert('F-11 被改行保持人工内容', l1 && l1.includes('窗口内被人改了') && !l1.includes('[已废弃') && l2 && !l2.includes('[已废弃'), after);
    // 无窗口编辑：正常路径不受守卫影响（标记旧条目，保留最新）
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    const conv2 = path.join(MEM(s2), 'conventions.md');
    write(conv2, `${read(conv2)}\n- 2026-01-01 重复条目乙：先写缓存再写库\n- 2026-01-02 重复条目乙：先写缓存再写库\n`);
    const normal = runApply(MEM(s2), conv2, false, '乙', { home: s2.home, tools: s2.tools });
    const after2 = read(conv2);
    assert('F-11 正常路径仍标记旧条目（MARKED=1）', normal.code === 0 && normal.out.includes('MARKED=1'), `${normal.code} ${normal.out}${normal.err}`);
    assert('F-11 旧条目带 [已废弃]、最新条目保留', after2.split('\n').some(l => l.includes('2026-01-01 重复条目乙') && l.includes('[已废弃'))
      && after2.split('\n').some(l => l.includes('2026-01-02 重复条目乙') && !l.includes('[已废弃')), after2);
  }
}

// ---------- 组 85：批二审计修复回归（2026-11-16，F-03/F-22） ----------
// 审计档：.scratch/archive/2026-11-15-00-deep-audit.md
//   F-03 云盘回灌：lastver 无 host → 他机「写后自续」把指纹喂平，缺省对账 fail-open 静默放行
//   F-22 写者登记无 host → 云盘回灌他机登记 + 本机同号 pid 撞上时误报「另一 kom 进程仍在运行」
function G85() {
  group('批二审计修复回归：非本机自续拒写 / 写者登记 host');

  // F-03：他机落盘的 lastver（云盘回灌形态）→ 缺省对账拒写；重读自愈；显式 --if-ver 可强写
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['recall'], s); // 本机落盘 lastver
    const v = (kom(['memver'], s).out.match(/[0-9a-f]{8}/) || [''])[0];
    // 模拟云盘回灌：整层被另一台机器写过并「写后自续」——lastver 指纹与本机当前一致（被喂平），但 host 是他机
    write(path.join(MEM(s), '.kom-lastver.json'),
      JSON.stringify({ ver: v, ts: Date.now(), pid: 999999, kind: 'write', cmd: 'focus', branch: 'master', host: 'cloud-other-machine' }));
    const r = kom(['focus', '云盘回灌后的写入'], s);
    assert('F-03 他机 lastver 缺省对账拒写', r.code === 1 && r.err.includes('另一台机器'), `${r.code} ${r.out}${r.err}`);
    // 自愈路径：recall 重读 → lastver 刷新为本机落盘 → 照常写入
    kom(['recall'], s);
    const r2 = kom(['focus', '重读自愈后的写入'], s);
    assert('F-03 重读后自愈放行', r2.code === 0, `${r2.code} ${r2.out}${r2.err}`);
    // 显式 --if-ver：确认无冲突的强写不受 host 闸拦截（显式意图优先）
    const s2 = sandbox({ git: true });
    kom(['init', '--global'], s2);
    kom(['init'], s2);
    kom(['recall'], s2);
    const v2 = (kom(['memver'], s2).out.match(/[0-9a-f]{8}/) || [''])[0];
    write(path.join(MEM(s2), '.kom-lastver.json'),
      JSON.stringify({ ver: v2, ts: Date.now(), pid: 999999, kind: 'write', cmd: 'focus', branch: 'master', host: 'cloud-other-machine' }));
    const r3 = kom(['focus', '显式指纹强写', '--if-ver', v2], s2);
    assert('F-03 显式 --if-ver 绕过 host 闸放行', r3.code === 0, `${r3.code} ${r3.out}${r3.err}`);
  }

  // F-22：他机写者登记不触发假「另一 kom 进程仍在运行」；同机登记照常告警；旧版无 host 字段保持兼容
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    // 他机登记（云盘回灌）+ 本机活进程 pid（自测进程自身）——修复前会误报「仍在运行」
    write(path.join(MEM(s), '.kom-writer.json'),
      JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'focus', host: 'cloud-other-machine' }));
    const r = kom(['focus', '他机写者登记不误报'], s);
    assert('F-22 他机登记不报假在场', r.code === 0 && !r.out.includes('另一 kom 进程'), `${r.code} ${r.out}${r.err}`);
    // 同机登记 + 活进程 pid：照常强告警（原行为不回归）
    write(path.join(MEM(s), '.kom-writer.json'),
      JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'focus', host: os.hostname() }));
    const r2 = kom(['focus', '同机写者登记照常告警'], s);
    assert('F-22 同机登记仍报在场', r2.code === 0 && r2.out.includes('另一 kom 进程'), `${r2.code} ${r2.out}${r2.err}`);
    // 旧版登记无 host 字段：按本机处理，保持向后兼容（照常告警）
    write(path.join(MEM(s), '.kom-writer.json'),
      JSON.stringify({ pid: process.pid, ts: Date.now(), cmd: 'focus' }));
    const r3 = kom(['focus', '旧版登记向后兼容'], s);
    assert('F-22 无 host 字段按本机处理', r3.code === 0 && r3.out.includes('另一 kom 进程'), `${r3.code} ${r3.out}${r3.err}`);
  }
}

// ---------- 组 86：批三审计修复回归（2026-11-16，F-05/F-06/F-07 行尾契约） ----------
// base.mjs 明文契约「读改写时沿用原文件行尾」；此前 registry / batch saveBatch / setFocus 尾行
// 三处绕过 eolOf 把 CRLF 文件整篇翻成 LF 或写成混合行尾。断言口径：文件里每个 \n 都必须
// 属于 \r\n（去 CRLF 后不应再有 \n）。
function crlf(s) { return String(s || '').replace(/\r?\n/g, '\r\n'); }
function allCrlf(s) { return !String(s || '').replace(/\r\n/g, '').includes('\n'); }

function G86() {
  group('批三审计修复回归：行尾契约（registry / saveBatch / setFocus 尾行）');

  // F-05：CRLF 接力棒经 setFocus 后不得变成混合行尾
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const baton = path.join(MEM(s), 'open-loops.md');
    write(baton, crlf(read(baton)));
    const r = kom(['focus', 'CRLF 行尾回归'], s);
    const after = read(baton);
    assert('F-05 setFocus 退出 0', r.code === 0, `${r.code} ${r.err}`);
    assert('F-05 CRLF 接力棒无混合行尾', allCrlf(after), JSON.stringify(after.slice(0, 200)));
    assert('F-05 焦点已写入', after.includes('CRLF 行尾回归'), '');
  }

  // F-06：CRLF projects.md 经登记（registerProject）与活跃刷新（touchActivity）后仍全 CRLF
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    const reg = path.join(s.home, 'projects.md');
    write(reg, crlf(read(reg)));
    kom(['init'], s); // registerProject：插入/更新行
    const r1 = kom(['focus', 'CRLF 登记册回归'], s); // touchActivity：活跃列刷新
    const after = read(reg);
    assert('F-06 init/touch 后仍全 CRLF', allCrlf(after), JSON.stringify(after.slice(0, 300)));
    assert('F-06 登记行存在', after.includes(path.basename(s.proj)), '');
    assert('F-06 focus 正常', r1.code === 0, `${r1.code} ${r1.err}`);
  }

  // F-07：CRLF 批次卡经 saveBatch（add / done / close）后仍全 CRLF
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'EOL'], s);
    kom(['batch', 'add', 'K1', '卡一'], s);
    const bf = path.join(MEM(s), 'batches', read(path.join(MEM(s), 'batches', '.current')).trim());
    write(bf, crlf(read(bf)));
    kom(['memver'], s); // 手工改行尾后刷新 last-read（memDir 内容确实变了，CAS 拒写是正确行为，重读放行）
    kom(['batch', 'add', 'K2', '卡二'], s); // saveBatch 追加卡
    const after1 = read(bf);
    assert('F-07 batch add 后仍全 CRLF', allCrlf(after1) && after1.includes('K2'), `CRLF 断裂或 K2 缺失：${JSON.stringify(after1.slice(0, 160))}`);
    kom(['batch', 'start', 'K1'], s);
    kom(['batch', 'done', 'K1'], s); // saveBatch 勾卡 + batch-state 原位替换
    const after2 = read(bf);
    assert('F-07 batch done 后仍全 CRLF', allCrlf(after2) && after2.includes('[x] K1'), `done 失败或行尾断裂：${JSON.stringify(after2.slice(0, 160))}`);
    kom(['batch', 'close', '--force'], s); // closeBatchState 原位替换经 saveBatch 落盘
    const after3 = read(bf);
    assert('F-07 batch close 后仍全 CRLF', allCrlf(after3) && after3.includes('已关闭'), `close 失败或行尾断裂：${JSON.stringify(after3.slice(0, 160))}`);
  }
}

// ---------- 组 87：批三审计修复回归（F-08/F-09/F-10 空格与中文路径） ----------
//   F-08 INDEX 关联层裸空白拆分把含空格层路径劈碎静默丢弃（引号包起后修复）
//   F-09 hit: label 含空格被截断整条丢账（宽容版正则 + search id 跨层前缀解析）
//   F-10 展示-使用派生 \w 不含中文（术语表.md 类文件名漏配）
function G87() {
  group('批三审计修复回归：关联层引号路径 / hit 空格 label / 中文文件名');

  const makeRelatedLayer = (s, layerName) => {
    const layer = path.join(s.proj, layerName, '.keep-memory');
    fs.mkdirSync(layer, { recursive: true });
    write(path.join(layer, 'INDEX.md'), '# 层索引\n\n## 一句话定位\n\n- 书-包两层实验层\n');
    write(path.join(layer, 'decisions.md'), '## 决策记录（decisions）\n\n- 2026-01-01 层外独有词QWXYZ：选了甲方案\n');
  };
  const declareLayer = (s, layerName) => {
    const idx = path.join(MEM(s), 'INDEX.md');
    write(idx, read(idx).replace('## 技术栈', `关联层: "${layerName}/.keep-memory"\n\n## 技术栈`));
  };
  const readHits = (s) => read(path.join(MEM(s), 'local', 'reflect', 'hits.jsonl')) || '';

  // F-08：带空格层目录名 + 引号声明 → search 纳入关联层并命中
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    makeRelatedLayer(s, 'rel layer');
    declareLayer(s, 'rel layer');
    const r = kom(['search', '层外独有词QWXYZ'], s);
    assert('F-08 引号空格路径进关联层', r.code === 0 && r.out.includes('关联层[rel layer]'), `${r.code} ${r.out.slice(0, 300)}${r.err}`);
  }

  // F-09a：本地空格文件名 hit 不再整条丢失
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'my notes.md'), '# 笔记\n\n- 内容占位，凑过空文件校验\n');
    const r = kom(['log', '查阅了资料 hit: .keep-memory/my notes.md', '--note'], s);
    const hits = readHits(s);
    assert('F-09a 空格文件名命中入账', r.code === 0 && hits.includes('my notes.md'), `${r.code} ${r.out}${r.err} | ${hits}`);
  }

  // F-09b：关联层 label（含空格目录名）照抄 search id 记账
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    makeRelatedLayer(s, 'rel layer');
    declareLayer(s, 'rel layer');
    const r = kom(['log', '引用层外结论 hit: 关联层[rel layer]/decisions.md', '--note'], s);
    const hits = readHits(s);
    assert('F-09b 关联层 label 入账', r.code === 0 && hits.includes('关联层[rel layer]/decisions.md'), `${r.code} ${r.out}${r.err} | ${hits}`);
  }

  // R6-02：hit 目标词法位于记忆层、真实路径逃到外部时不得入账
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const outside = path.join(s.dir, 'outside-hit');
    write(path.join(outside, 'decisions.md'), '# 外部决策\n\n- 2026-01-01 外部私有词QWXYZ\n');
    const linked = path.join(MEM(s), 'linked-dir');
    fs.symlinkSync(outside, linked, process.platform === 'win32' ? 'junction' : 'dir');
    const r = kom(['log', '引用 hit: .keep-memory/linked-dir/decisions.md', '--note'], s);
    const hits = readHits(s);
    assert('R6-02 hit 真实路径越界不入账', r.code === 0 && !hits.includes('linked-dir/decisions.md')
      && r.out.includes('命中记账跳过'), `${r.code} ${r.out}${r.err} | ${hits}`);
  }

  // F-09c：散文前导不回归（strict 优先，宽容版不制造 invalid）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['log', 'hit: glossary.md 然后做了补充说明', '--note'], s);
    const hits = readHits(s);
    assert('F-09c 散文前导照常入账', r.code === 0 && hits.includes('glossary.md') && !r.out.includes('命中记账跳过'), `${r.code} ${r.out}${r.err} | ${hits}`);
  }

  // F-10：中文文件名进展示-使用派生（直接调 usedFilesFromText）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const code = `const { usedFilesFromText } = await import(${JSON.stringify(pathToFileURL(path.join(path.dirname(KOM), 'lib', 'presented.mjs')).href)});
      const rows = [{ cmd: 'search', ts: ${JSON.stringify(`${TODAY}T10:00:00`)}, items: [{ f: '.keep-memory/术语表.md' }] }];
      const r = usedFilesFromText(rows, '查阅了 术语表.md 做决定');
      console.log('USED=' + r.used.join(','));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    assert('F-10 中文文件名计入 used', r.status === 0 && (r.stdout || '').includes('USED=术语表.md'), `${r.status} ${r.stdout}${r.stderr}`);
  }
}

// ---------- 组 88：批四审计修复回归（F-14/F-17/F-18/F-24/F-27） ----------
function G88() {
  group('批四审计修复回归：摘要条数接参数 / 围栏表不收词条 / 死链解码 / 残留分区自愈 / 零变更不抢写者位');

  // F-14：大棒摘要「下一步前 N 条」接 budget.nextInjectItems（曾硬编码 12 调参不生效）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const items = [];
    for (let i = 1; i <= 12; i++) {
      // 普通事项行（不带「（接自焦点 旧日期）」快照前缀——否则会被显式 tidy 转存，摘要就没料了）
      items.push(`- 事项${i}：${'占位内容'.repeat(50)}使棒体超过摘要阈值`);
    }
    write(path.join(MEM(s), 'open-loops.md'),
      `# 接力棒\n\n## 当前焦点\n\n- [ ] 摘要条数验证\n\n## 下一步\n\n${items.join('\n')}\n\n## 悬而未决\n\n## 备注 / 现场状态\n`);
    const big = read(path.join(MEM(s), 'open-loops.md'));
    assert('F-14 夹具超 6KB', Buffer.byteLength(big, 'utf8') > 6 * 1024, String(Buffer.byteLength(big, 'utf8')));
    kom(['memver'], s); // 手工改棒后刷新 last-read
    const def = kom(['recall'], s);
    assertIncludes('F-14 默认仍取 12 条', def.out, '下一步（前 12/12');
    const setr = kom(['config', 'set', 'budget.nextInjectItems', '5', '--basis', '自测：摘要条数调参应生效'], s);
    assert('F-14 config set 退出 0', setr.code === 0, `${setr.code} ${setr.err}`);
    const r = kom(['recall'], s);
    assertIncludes('F-14 调参后摘要只取 5 条', r.out, '下一步（前 5/12');
  }

  // F-17：glossary 表后有围栏示例表时，「待补定义」行插主表尾而非围栏里
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'glossary.md'),
      '# 术语表（glossary）\n\n| 词条 | 定义 | 登记 |\n|---|---|---|\n| 已有词 | 一个定义 | - |\n\n```md\n| 假词条 | 假定义 |\n|---|---|\n```\n');
    const code = `const { applyAppendMissingTerms } = await import(${JSON.stringify(pathToFileURL(path.join(path.dirname(KOM), 'lib', 'reflect.mjs')).href)});
      const r = applyAppendMissingTerms({ memDir: ${JSON.stringify(MEM(s))} },
        [{ term: '测试缺词XYZ', kind: 'token', files: 3 }], ${JSON.stringify(TODAY)});
      console.log('ADDED=' + r.added);`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    const after = read(path.join(MEM(s), 'glossary.md'));
    const lines = after.split('\n');
    const at = lines.findIndex(l => l.includes('测试缺词XYZ'));
    const fence = lines.findIndex(l => l.startsWith('```'));
    assert('F-17 词条登记成功', r.status === 0 && (r.stdout || '').includes('ADDED=1'), `${r.status} ${r.stdout}${r.stderr}`);
    assert('F-17 词条在围栏之前的主表尾', at !== -1 && fence !== -1 && at === lines.findIndex(l => l.includes('已有词')) + 1 && at < fence, JSON.stringify(lines));
    assert('F-17 围栏示例原样保留', after.includes('| 假词条 | 假定义 |'), '');
  }

  // F-18：doctor 死链检查认 URL 编码与尖括号目标（不再按字面误报），真死链仍报
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    write(path.join(MEM(s), 'my notes.md'), '# 笔记\n');
    write(path.join(MEM(s), 'INDEX.md'),
      read(path.join(MEM(s), 'INDEX.md'))
        + '\n- [尖括号链](<glossary.md>)\n- [编码链](my%20notes.md)\n- [真死链](不存在文件.md)\n');
    const code = `const { deadLocalLinks } = await import(${JSON.stringify(pathToFileURL(path.join(path.dirname(KOM), 'lib', 'doctor.mjs')).href)});
      const out = deadLocalLinks(${JSON.stringify(MEM(s))}, ['INDEX.md']);
      console.log('DEAD=' + JSON.stringify(out.map(o => o.target)));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: s.proj, encoding: 'utf8', env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
    });
    assert('F-18 只报真死链（尖括号/编码链不误报）',
      r.status === 0 && (r.stdout || '').includes('DEAD=["不存在文件.md"]'), `${r.status} ${r.stdout}${r.stderr}`);
  }

  // F-24：「闭环残留」分区被手工删除后 residue 自愈重建分区（不再插到「卡片」上方）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    kom(['batch', 'new', 'RES'], s);
    kom(['batch', 'add', 'K1', '卡一'], s);
    const bf = path.join(MEM(s), 'batches', read(path.join(MEM(s), 'batches', '.current')).trim());
    write(bf, (read(bf) || '').split('\n').filter(l => !l.startsWith('## 闭环残留') && l.trim() !== '').join('\n'));
    assert('F-24 夹具已无残留分区', !read(bf).includes('## 闭环残留'), '');
    kom(['memver'], s); // 手工改批次文件后刷新 last-read
    const r = kom(['batch', 'residue', 'K1', '手工删除分区后的残留'], s);
    const after = read(bf);
    const cardAt = after.indexOf('## 卡片');
    const resAt = after.indexOf('## 闭环残留');
    assert('F-24 residue 退出 0 且分区已重建', r.code === 0 && resAt !== -1 && after.includes('手工删除分区后的残留'), `${r.code} ${r.out}${r.err}`);
    assert('F-24 重建分区在卡片之后', cardAt !== -1 && resAt > cardAt, after);
  }

  // F-27：零变更的 tidy 不登记写者（不再稀释 10 分钟并行检测窗口）
  {
    const s = sandbox({ git: true });
    kom(['init', '--global'], s);
    kom(['init'], s);
    const r = kom(['tidy'], s);
    assert('F-27 空棒 tidy 退出 0 且无写者登记', r.code === 0 && read(path.join(MEM(s), '.kom-writer.json')) === null, `${r.code} ${r.out}${r.err}`);
    // 对照：有变更时仍登记（棒里放一条过期完成态触发转存）
    write(path.join(MEM(s), 'open-loops.md'), TIDY_BATON);
    kom(['memver'], s);
    const r2 = kom(['tidy'], s);
    const w = read(path.join(MEM(s), '.kom-writer.json'));
    assert('F-27 有变更仍登记写者', r2.code === 0 && w && w.includes('tidy'), `${r2.code} ${r2.out}${r2.err} | ${w}`);
  }
}

export const groups = [
  { n: 82, fn: G82 },
  { n: 83, fn: G83 },
  { n: 84, fn: G84 },
  { n: 85, fn: G85 },
  { n: 86, fn: G86 },
  { n: 87, fn: G87 },
  { n: 88, fn: G88 },
];
