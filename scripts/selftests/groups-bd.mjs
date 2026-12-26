// groups-bd.mjs — 组 231：状态输出分层（UG-08）
// 1) 缺省只输出 ≤10 行健康摘要，含「真待办 N / 历史快照 M」；
// 2) --metrics 保留全部原有仪表行，逐行口径不变；
// 3) 退出码不变；doctor 输出不受影响。
import path from 'node:path';

import { MEM, assert, assertIncludes, group, kom, read, sandbox, write } from '../selftest-harness.mjs';
import { statusSummary } from '../lib/recall.mjs';

function setup() {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
}

function G231() {
  group('状态输出分层');

  const s = setup();
  const loops = path.join(MEM(s), 'open-loops.md');
  const text = read(loops) || '';
  const next = text.replace(/## 下一步[\s\S]*?(?=## )/,
    '## 下一步\n\n- 真待办一：验证默认输出分层\n- （接自焦点 2026-12-01）历史快照：上一轮焦点\n\n');
  assert('231 夹具写入下一步区', next !== text, text.slice(0, 300));
  write(loops, next);

  // ① 缺省摘要：≤10 行，含下一步拆分，不含仪表行
  const st = kom(['status'], s);
  const lines = st.out.replace(/\r?\n$/, '').split(/\r?\n/);
  assert('231 缺省 status 退出码 0', st.code === 0, `${st.code} ${st.out}${st.err}`);
  assert('231 缺省输出不超过十行', lines.length <= 10, `${lines.length} 行：\n${st.out}`);
  assertIncludes('231 含真待办与历史快照拆分', st.out, '「下一步」2 条（真待办 1 / 历史快照 1）');
  assert('231 标签不重复（行首点过名，括号里不再写「下一步：」）', !st.out.includes('（下一步：'), st.out);
  assertIncludes('231 含接力棒体积', st.out, '接力棒 ');
  assertIncludes('231 含 MEMVER', st.out, 'MEMVER ');
  assertIncludes('231 含最近日志', st.out, '最近日志：');
  assertIncludes('231 指路 --metrics', st.out, '完整仪表：kom status --metrics');
  for (const marker of ['复用信号（', '观测健康（', '别名覆盖：', '会话收尾：', 'eval 查询集：', '实际注入载荷 ']) {
    assert(`231 缺省不含仪表行「${marker}」`, !st.out.includes(marker), st.out);
  }

  // ② --metrics：保留全部原有仪表行与口径
  const mt = kom(['status', '--metrics'], s);
  assert('231 --metrics 退出码 0', mt.code === 0, `${mt.code} ${mt.out}${mt.err}`);
  for (const marker of [
    '全局目录：', '全局记忆就位', '全局最后更新：', '已登记项目：', '全局时效：',
    '项目记忆：', '项目文件齐全', 'MEMVER ', '规模观测：', '规模实测：',
    '接力棒 ', '复用信号（近 30 天）：', '观测健康（近 7 天）：', '别名覆盖：',
    '实际注入载荷 ', 'eval 查询集：',
  ]) {
    assertIncludes(`231 --metrics 含「${marker}」`, mt.out, marker);
  }
  assert('231 --metrics 复用信号四层口径不变',
    /复用信号（近 30 天）：展示 recall \d+ 次 \/ search \d+ 次（\d+ 条目） · 提及 \d+\/\d+ 条 log · 显式 \d+\/\d+ · 引擎 \d+ 次/.test(mt.out), mt.out);
  assert('231 --metrics 观测健康口径不变',
    /观测健康（近 7 天）：跳写 \d+ · 写失败 \d+ · 连续失败最大 \d+ · 当前坏行 \d+ · 不可读 \d+/.test(mt.out), mt.out);
  assert('231 --metrics 不出现摘要专用行', !/真待办 \d+ \/ 历史快照 \d+/.test(mt.out) && !mt.out.includes('完整仪表：kom status --metrics'), mt.out);

  // ③ 退出码契约：无项目层时缺省与 --metrics 保持同一退出码
  const empty = sandbox({ git: false });
  kom(['init', '--global'], empty);
  const e1 = kom(['status'], empty);
  const e2 = kom(['status', '--metrics'], empty);
  assert('231 无项目层缺省与 --metrics 退出码一致', e1.code === e2.code, `${e1.code} vs ${e2.code}\n${e1.out}${e2.out}`);
  assert('231 无项目层缺省仍给摘要行', e1.out.includes('keep-one-memory 状态') && e1.out.includes('完整仪表：kom status --metrics'), e1.out);

  // ④ doctor 输出不受影响
  const dr = kom(['doctor'], s);
  assertIncludes('231 doctor 正常输出', dr.out, 'kom doctor — 部署与健康体检');
  assert('231 doctor 不混入状态摘要', !dr.out.includes('完整仪表：kom status --metrics'), dr.out);

  // ⑤ 摘要硬上限（B4）：合成超长输入（多条 ✓ 与告警）仍 ≤10 行，且尾行固定为完整仪表
  // C1：摘要消费结构化条目（不再喂文本），这里直接构造条目
  {
    const entries = [
      { level: 'title', text: 'keep-one-memory 状态' },
      { level: 'dir', text: '全局目录：X' },
      { level: 'ok', text: '全局记忆就位（缺失：无）' },
      { level: 'dir', text: '项目记忆：Y' },
      { level: 'ok', text: '项目文件齐全' },
      { level: 'info', text: 'MEMVER abc12345' },
      ...Array.from({ length: 8 }, (_, i) => ({ level: 'ok', text: `额外检查 ${i + 1}` })),
      ...Array.from({ length: 6 }, (_, i) => ({ level: 'warn', text: `告警 ${i + 1}` })),
    ];
    const out = statusSummary({ entries, proj: null });
    assert('231 摘要超长输入仍 ≤10 行', out.length <= 10, `${out.length} 行：\n${out.join('\n')}`);
    assert('231 摘要尾行固定为完整仪表', out[out.length - 1] === '  完整仪表：kom status --metrics', out.join('\n'));
    const oneWarn = statusSummary({ entries: [
      { level: 'title', text: 'keep-one-memory 状态' },
      { level: 'dir', text: '全局目录：X' },
      { level: 'warn', text: '唯一告警' },
    ], proj: null });
    assert('231 摘要正常输入仍带告警', oneWarn.some(l => l.includes('唯一告警')), oneWarn.join('\n'));
  }
}

export const groups = [{ n: 231, fn: G231 }];
