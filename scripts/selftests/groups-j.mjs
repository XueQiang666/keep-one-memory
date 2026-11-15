// 组 82：M9 条目生命周期（0.0.29，D-06 后半）
// 验收口径（评审档 §6 M9）：
//   ① 能回答「这条 90 天没被看见过」：冷判定 = ≥lifecycle.coldDays 无检索展示且未废弃
//   ② 数据全部来自既有信号区（presented.jsonl search 行 + searchUnits 同源指纹），不新建 sink
//   ③ 只列出供 agent 判断：不评分、不排序、不自动处置；冷 ≠ 无用的口径在输出里可见
//   ④ 展示账为空时诚实交代「冷 = 从未被展示」口径；不冒充实数据
import fs from 'node:fs';
import path from 'node:path';

import { DAYS_AGO, MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';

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

export const groups = [
  { n: 82, fn: G82 },
  { n: 83, fn: G83 },
];
