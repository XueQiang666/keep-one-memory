// groups-bt.mjs — 卡 02：recall 放宽「结论 / 踩坑」注入（组 260）
import path from 'node:path';

import { DAYS_AGO, KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, readCommandReference, sandbox, write } from '../selftest-harness.mjs';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lessonRows = (out) => out.split(/\r?\n/).filter(l => l.startsWith('LESSON '));
const fresh = () => {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
};
const logOf = (s, day, lessons, done = []) => write(path.join(MEM(s), 'log', `${day}.md`),
  `# ${day}\n\n## 完成\n${done.map(d => `- ${d}`).join('\n')}\n\n## 结论 / 踩坑\n${lessons.map(l => `- ${l}`).join('\n')}\n`);

function G260() {
  group('recall 放宽结论/踩坑注入（卡 02）');

  // 参数默认值单点在 config.defaults.json
  {
    const defs = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'config.defaults.json')) || '{}');
    const items = defs.params?.['recall.latestLessonItems'];
    const kb = defs.params?.['recall.latestLessonKB'];
    assert('260 recall.latestLessonItems 默认 6 / latestLessonKB 默认 2（project, int）',
      items?.value === 6 && items?.scope === 'project' && items?.type === 'int'
        && kb?.value === 2 && kb?.scope === 'project' && kb?.type === 'int',
      JSON.stringify([items, kb]));
  }

  // 当日 5 条：全部注入（≤6），无「另有」
  {
    const s = fresh();
    logOf(s, DAYS_AGO(0), ['今日结论甲', '今日结论乙', '今日结论丙', '今日结论丁', '今日结论戊']);
    const r = kom(['recall'], s);
    assert('260 当日 5 条结论全部输出 5 条 LESSON',
      r.code === 0 && lessonRows(r.out).length === 5
        && ['甲', '乙', '丙', '丁', '戊'].every(x => r.out.includes(`今日结论${x}`)),
      r.out);
    assert('260 当日 5 条无「另有未注入」', !/另有 \d+ 条未注入/.test(r.out), r.out);
  }

  // 当日 8 条：输出前 6 条 + 可见的「另有 2 条未注入」与读取路径
  {
    const s = fresh();
    logOf(s, DAYS_AGO(0), Array.from({ length: 8 }, (_, i) => `结论序号${i + 1}：判断与边界`));
    const r = kom(['recall'], s);
    const rows = lessonRows(r.out);
    assert('260 当日 8 条只输出前 6 条 LESSON', rows.length === 6, r.out);
    assert('260 前 6 条按顺序取（不含第 7/8 条）',
      r.out.includes('结论序号6') && !r.out.includes('结论序号7') && !r.out.includes('结论序号8'), r.out);
    assert('260 默认可见「另有 2 条未注入」计数',
      /另有 2 条未注入/.test(r.out) && r.out.includes('# LESSON 8 条'), r.out);
    assert('260 未注入给读取路径（log/<日期>.md 或 kom search --scope logs）',
      r.out.includes('log/<日期>.md 或 kom search --scope logs'), r.out);
    const boot = kom(['boot', '--format=plain'], s);
    assert('260 boot 同源：同样 6 条 LESSON + 另有 2 条', lessonRows(boot.out).length === 6 && boot.out.includes('另有 2 条未注入'), boot.out);
  }

  // 更早日期仍每天 1 条：昨天 3 条只取第 1 条，今天 1 条全取
  {
    const s = fresh();
    logOf(s, DAYS_AGO(1), ['昨日结论甲', '昨日结论乙', '昨日结论丙']);
    logOf(s, DAYS_AGO(0), ['今日结论一条']);
    const r = kom(['recall'], s);
    assert('260 更早日期每天仍只取 1 条',
      r.out.includes('昨日结论甲') && !r.out.includes('昨日结论乙') && !r.out.includes('昨日结论丙')
        && r.out.includes('今日结论一条'), r.out);
    assert('260 更早日期被压条数计入「另有」',
      /另有 2 条未注入/.test(r.out) && r.out.includes('log/<日期>.md'), r.out);
  }

  // 单条仍 70 字截断
  {
    const s = fresh();
    const long = `${'甲'.repeat(70)}乙丙`;
    logOf(s, DAYS_AGO(0), [long]);
    const r = kom(['recall'], s);
    assert('260 单条结论仍 70 字截断',
      r.out.includes(`${'甲'.repeat(70)}…`) && !r.out.includes('乙丙'), r.out);
  }

  // 默认上限容得下 6 条 × 70 字（字节上限 2KB 不误伤默认条数）
  {
    const s = fresh();
    logOf(s, DAYS_AGO(0), Array.from({ length: 6 }, (_, i) => {
      const head = `长结论${i + 1}：`;
      return head + '字'.repeat(70 - [...head].length);
    }));
    const r = kom(['recall'], s);
    assert('260 6 条 × 70 字全部注入（默认 2KB 上限不误伤）',
      lessonRows(r.out).length === 6 && !/另有 \d+ 条未注入/.test(r.out), r.out);
  }

  // 配置覆盖：条数上限
  {
    const s = fresh();
    logOf(s, DAYS_AGO(0), Array.from({ length: 5 }, (_, i) => `覆盖条数${i + 1}`));
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.latestLessonItems': 3 }));
    const r = kom(['recall'], s);
    assert('260 recall.latestLessonItems 项目覆盖生效',
      lessonRows(r.out).length === 3 && r.out.includes('覆盖条数3') && !r.out.includes('覆盖条数4')
        && r.out.includes('另有 2 条未注入'), r.out);
  }

  // 配置覆盖：字节上限（1KB 装不下 6 条 × 70 字 → 少注入并给差量）
  {
    const s = fresh();
    logOf(s, DAYS_AGO(0), Array.from({ length: 6 }, (_, i) => `字节结论${i + 1}：${'字'.repeat(70)}`));
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.latestLessonKB': 1 }));
    const r = kom(['recall'], s);
    const n = lessonRows(r.out).length;
    assert('260 recall.latestLessonKB 项目覆盖生效（1KB 少注入且给差量）',
      n >= 1 && n < 6 && new RegExp(`另有 ${6 - n} 条未注入`).test(r.out), `n=${n}\n${r.out}`);
  }

  // 字节上限计入可见分母行：行 + 分母合计 ≤ 1KB
  {
    const s = fresh();
    logOf(s, DAYS_AGO(0), Array.from({ length: 15 }, (_, i) => `上限结论${i + 1}：${'字'.repeat(70)}`));
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.latestLessonItems': 20, 'recall.latestLessonKB': 1 }));
    const r = kom(['recall'], s);
    const rows = lessonRows(r.out);
    const denom = r.out.split(/\r?\n/).find(l => l.startsWith('# LESSON ')) || '';
    const bytes = rows.reduce((n, l) => n + Buffer.byteLength(l, 'utf8') + 1, 0) + Buffer.byteLength(denom, 'utf8') + 1;
    assert('260 LESSON 字节上限计入分母行（行 + 分母 ≤ 1KB）',
      rows.length >= 1 && rows.length < 15 && denom.includes('另有') && bytes <= 1024,
      `${rows.length} 行 ${bytes}B\n${r.out}`);
  }

  // 0 条：既有分母提示不变（verbose 可见 LESSON 0 条；默认折叠）
  {
    const s = fresh();
    logOf(s, DAYS_AGO(0), []);
    const r = kom(['recall'], s);
    assert('260 结论段空时默认不输出 LESSON 0 行', !r.out.includes('LESSON 0 条'), r.out);
    const v = kom(['recall', '--verbose'], s);
    assertIncludes('260 verbose 仍给 LESSON 0 分母提示', v.out, 'LESSON 0 条');
  }

  // 文档同步
  {
    const doc = (rel) => read(path.join(KOM_DIR_FOR_TEST, rel)) || '';
    assert('260 命令参考收录两个新参数与读取路径',
      ['recall.latestLessonItems', 'recall.latestLessonKB', 'log/<日期>.md', 'kom search --scope logs']
        .every(k => readCommandReference().includes(k)), '');
    assert('260 recall 协议同步新口径',
      ['recall.latestLessonItems', 'recall.latestLessonKB', '另有 M 条未注入'].every(k => doc('references/recall-protocol.md').includes(k)), '');
    assert('260 帮助文本同步新口径',
      doc('scripts/lib/usage.mjs').includes('recall.latestLessonItems'), '');
    assert('260 CHANGELOG 未发布段含卡 02',
      /## \[未发布\][\s\S]*recall\.latestLessonItems/.test(doc('CHANGELOG.md')), '');
  }
}

export const groups = [{ n: 260, fn: G260 }];
