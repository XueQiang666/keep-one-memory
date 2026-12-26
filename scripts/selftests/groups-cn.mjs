// groups-cn.mjs — 组 280：C1 status 计算返回结构化条目（渲染与摘要共用同一份，不再回读自己的文本）
// 1) 源码形态：cmdStatus 不再 captureStdout(renderStatus) + statusSummary(text)；status 路径不再读冻结 CWD；
// 2) 行为：摘要直接由条目驱动（告警优先级、重复行跳过语义、条目内换行不会被重新解析成告警行）；
// 3) 行为：import 之后再 chdir，cmdStatus 仍按 process.cwd() 找到项目（冻结 CWD 会指错目录）。
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { KOM_DIR_FOR_TEST, assert, group, kom, read, sandbox } from '../selftest-harness.mjs';
import { statusSummary } from '../lib/recall.mjs';

const libText = (f) => read(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)) || '';
const libUrl = (f) => pathToFileURL(path.join(KOM_DIR_FOR_TEST, 'scripts', 'lib', f)).href;

function G280() {
  group('C1 status 结构化条目：摘要与渲染同源');

  // ① 源码形态
  const recall = libText('recall.mjs');
  assert('280 不再 captureStdout(() => renderStatus)', !recall.includes('captureStdout(() => renderStatus'), '');
  assert('280 不再 statusSummary(cap.text)', !recall.includes('statusSummary(cap.text'), '');
  assert('280 cmdStatus 一次计算、两种消费',
    /const res = collectStatus\(args\)/.test(recall) && /statusSummary\(res\)/.test(recall) && /renderStatusEntries\(res\.entries\)/.test(recall), '');
  assert('280 statusSummary 只接结构化参数',
    /export function statusSummary\(status\)/.test(recall) && !/statusSummary\(capturedText/.test(recall), '');
  assert('280 status 路径不再读冻结 CWD',
    /findProject\(process\.cwd\(\)\)/.test(recall) && !/findProject\(CWD\)/.test(recall), '');

  // ② 条目直接驱动摘要：优先级排序、重复行跳过语义、不重新解析文本
  const sum = statusSummary({
    proj: null,
    entries: [
      { level: 'title', text: 'keep-one-memory 状态' },
      { level: 'dir', text: '全局目录：X' },
      { level: 'ok', text: '全局记忆就位（缺失：无）' },
      { level: 'info', text: '第一行\n! 伪造告警' },
      { level: 'warn', text: '冷记忆 2 个（近 30 天零引用）' },
      { level: 'warn', text: '冷记忆 2 个（近 30 天零引用）' },
      { level: 'warn', text: '收尾提醒：今日日志无结论' },
      { level: 'warn', text: '文件缺失：INDEX.md' },
      { level: 'warn', text: '文件缺失：INDEX.md' },
    ],
  });
  assert('280 摘要 ≤10 行且尾行完整仪表',
    sum.length <= 10 && sum[sum.length - 1] === '  完整仪表：kom status --metrics', sum.join('\n'));
  assert('280 告警按优先级排序（收尾提醒先于冷记忆）',
    sum.findIndex(l => l.includes('收尾提醒')) < sum.findIndex(l => l.includes('冷记忆')), sum.join('\n'));
  assert('280 未跳过告警按条目各出现一次（重复两条都在）',
    sum.filter(l => l.startsWith('! 冷记忆')).length === 2, sum.join('\n'));
  assert('280 被摘要收编的告警按文本整体跳过（两条文件缺失都不再以 ! 行出现）',
    !sum.some(l => l.startsWith('! 文件缺失')) && sum.some(l => l.includes('  文件缺失：INDEX.md')), sum.join('\n'));
  assert('280 条目内换行不会被重新解析成告警行',
    !sum.some(l => l.startsWith('! 伪造告警')), sum.join('\n'));
  assert('280 字符串输入不再被当文本解析',
    !statusSummary('keep-one-memory 状态\n! 唯一告警').join('\n').includes('唯一告警'), '');

  // ③ CLI：缺省摘要与 --metrics 全量来自同一次计算
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  const st = kom(['status'], s);
  const mt = kom(['status', '--metrics'], s);
  assert('280 CLI 摘要 ≤10 行', st.out.replace(/\r?\n$/, '').split(/\r?\n/).length <= 10, st.out);
  assert('280 摘要全局行与全量同项合并',
    st.out.includes('  全局目录：') && st.out.includes('全局记忆就位（缺失：无）') && mt.out.includes('✓ 全局记忆就位'),
    `${st.out}\n---\n${mt.out}`);
  assert('280 摘要项目行带 MEMVER', /项目记忆：.*MEMVER /.test(st.out), st.out);
  assert('280 全量输出仍逐行独立', mt.out.includes('  全局目录：') && mt.out.split(/\r?\n/).length > 10, mt.out);

  // ④ CWD 不冻结：import 之后再 chdir，cmdStatus 按 process.cwd() 找到项目
  const code = `const { cmdStatus } = await import(${JSON.stringify(libUrl('recall.mjs'))});`
    + `process.chdir(${JSON.stringify(s.proj)});`
    + `cmdStatus({ flags: {} });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: s.dir,
    encoding: 'utf8',
    env: { ...process.env, KOM_HOME: s.home, KOM_TOOLS_HOME: s.tools },
  });
  assert('280 chdir 后 cmdStatus 找到项目',
    r.status === 0 && r.stdout.includes('项目记忆：') && !r.stdout.includes('未找到项目记忆'),
    `${r.status}\n${r.stdout}${r.stderr}`);
}

export const groups = [{ n: 280, fn: G280 }];
