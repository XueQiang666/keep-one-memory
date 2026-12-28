// groups-bu.mjs — 卡 03：decisions 的「为什么」进开场可见面（A 最近决策注入 + B INDEX 派生，组 261）
import path from 'node:path';

import { KOM_DIR_FOR_TEST, MEM, assert, assertIncludes, group, kom, read, readCommandReference, sandbox, write } from '../selftest-harness.mjs';

const decisionBlock = (date, title, aliases = [], extra = '') => [
  `### ${date} · ${title}`,
  '',
  '- 背景：测试背景',
  '- 选项：A / B',
  '- 决定：A',
  '- 原因：测试',
  ...(extra ? [extra] : []),
  ...(aliases.length ? [`  别名：${aliases.join('、')}`] : []),
  '',
].join('\n');

const fresh = () => {
  const s = sandbox({ git: true });
  kom(['init', '--global'], s);
  kom(['init'], s);
  return s;
};
const decLines = (out) => out.split(/\r?\n/).filter(l => l.startsWith('DECISION '));
const decText = (line) => { try { return JSON.parse(line.match(/<kom-memory-data>(.*)<\/kom-memory-data>/)[1]).text; } catch { return ''; } };

function G261() {
  group('decisions 可见性：最近决策注入 + INDEX 自动派生（卡 03）');

  // 参数默认值单点在 config.defaults.json
  {
    const defs = JSON.parse(read(path.join(KOM_DIR_FOR_TEST, 'config.defaults.json')) || '{}');
    const items = defs.params?.['recall.recentDecisionItems'];
    const kb = defs.params?.['recall.recentDecisionKB'];
    assert('261 recall.recentDecisionItems 默认 3 / recentDecisionKB 默认 1（project, int）',
      items?.value === 3 && items?.scope === 'project' && items?.type === 'int'
        && kb?.value === 1 && kb?.scope === 'project' && kb?.type === 'int',
      JSON.stringify([items, kb]));
  }

  // A：默认注入最近 3 条（按日期新→旧），[已废弃] 不进；超出给计数行；--verbose 全量
  {
    const s = fresh();
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）', '',
      decisionBlock('2026-12-01', '最旧决策标题甲', ['旧别名甲']),
      decisionBlock('2026-12-05', '最新决策标题戊', ['戊别名一', '戊别名二']),
      decisionBlock('2026-12-03', '第三新决策标题丙', ['丙别名']),
      decisionBlock('2026-12-04', '第二新决策标题丁', ['丁别名']),
      decisionBlock('2026-12-02', '已被否的决策乙 [已废弃 → 见 2026-12-05]', ['乙别名']),
    ].join('\n'));
    const r = kom(['recall'], s);
    const rows = decLines(r.out);
    assert('261 默认注入 3 条 DECISION 行', rows.length === 3, r.out);
    assert('261 按日期新→旧取前 3 条（含标题 + 日期）',
      decText(rows[0]) === '2026-12-05 · 最新决策标题戊'
        && decText(rows[1]) === '2026-12-04 · 第二新决策标题丁'
        && decText(rows[2]) === '2026-12-03 · 第三新决策标题丙', rows.join('\n'));
    assert('261 更旧决策与 [已废弃] 默认不注入',
      !r.out.includes('最旧决策标题甲') && !r.out.includes('已被否的决策乙'), r.out);
    assertIncludes('261 被截断时给计数与全量/检索指路', r.out, '# 决策共 4 条（显示最近 3 条；--verbose 全量或 kom search <关键词>）');
    const v = kom(['recall', '--verbose'], s);
    assert('261 --verbose 全量输出活决策且不含已废弃',
      decLines(v.out).length === 4 && v.out.includes('最旧决策标题甲') && !v.out.includes('已被否的决策乙')
        && !v.out.includes('# 决策共'), v.out);
    const boot = kom(['boot', '--format=plain'], s);
    assert('261 boot 同源注入 DECISION 行', decLines(boot.out).length === 3 && boot.out.includes('最新决策标题戊'), boot.out);
  }

  // A：注入增量 ≤ 0.5KB（默认 3 条 × 截 36 字标题 + 计数行）；标题截断
  {
    const s = fresh();
    const longTitle = '这是一个非常长的决策标题用于验证开场注入的标题截断与字节上限行为是否正确生效';
    write(path.join(MEM(s), 'decisions.md'), ['# 决策记录（decisions）', '',
      decisionBlock('2026-12-05', longTitle, ['长标题']),
      decisionBlock('2026-12-04', '标题二', ['二']),
      decisionBlock('2026-12-03', '标题三', ['三']),
      decisionBlock('2026-12-02', '标题四', ['四']),
    ].join('\n'));
    const r = kom(['recall'], s);
    const rows = decLines(r.out);
    const hint = r.out.split(/\r?\n/).find(l => l.startsWith('# 决策共 ')) || '';
    const added = rows.reduce((n, l) => n + Buffer.byteLength(l, 'utf8') + 1, 0) + Buffer.byteLength(hint, 'utf8') + 1;
    assert('261 标题超 36 字截断加省略号', decText(rows[0]).includes('…') && !decText(rows[0]).includes('正确生效'), rows[0]);
    assert('261 默认注入增量含帧包装 ≤ 640B', added > 0 && added <= 640, `${added}B\n${rows.join('\n')}\n${hint}`);
  }

  // A：解析按节收尾——末尾 `## 备注` / 非决策 `###` 不并进最后一条，不误判废弃 / 误挂别名
  {
    const s = fresh();
    write(path.join(MEM(s), 'decisions.md'), [
      '# 决策记录（decisions）', '',
      decisionBlock('2026-12-05', '节边界决策甲', ['甲别名']),
      '## 备注', '',
      '- 这里提到 [已废弃 → 见 2026-12-05] 但只是备注',
      '  别名：误挂别名',
      '',
      '### 其它小节', '',
      '- 非决策小节里的 [已废弃] 不应影响上一条',
    ].join('\n'));
    const r = kom(['recall'], s);
    assert('261 末尾非决策小节不并进最后一条决策（仍注入且不误判废弃）',
      decLines(r.out).length === 1 && r.out.includes('节边界决策甲') && !r.out.includes('误挂别名'), r.out);
    kom(['tidy'], s);
    const idx = read(path.join(MEM(s), 'INDEX.md')) || '';
    assert('261 派生索引包含该决策且别名未被备注误挂',
      idx.includes('- 2026-12-05 · 节边界决策甲 — `kom search 甲别名`（别名：甲别名）')
        && !idx.includes('误挂别名'), idx);
  }

  // A：无 decisions / 全是 [已废弃] → 零输出
  {
    const s = fresh();
    const r0 = kom(['recall'], s);
    assert('261 模板态 decisions 零 DECISION 输出', !r0.out.includes('DECISION ') && !r0.out.includes('# 决策共'), r0.out);
    write(path.join(MEM(s), 'decisions.md'), ['# 决策记录（decisions）', '',
      decisionBlock('2026-12-01', '旧决策 [已废弃]', ['旧']),
    ].join('\n'));
    const r1 = kom(['recall'], s);
    assert('261 全是已废弃时零输出', !r1.out.includes('DECISION ') && !r1.out.includes('# 决策共'), r1.out);
  }

  // A：项目覆盖条数（1 / 0=关闭）
  {
    const s = fresh();
    write(path.join(MEM(s), 'decisions.md'), ['# 决策记录（decisions）', '',
      decisionBlock('2026-12-05', '决策甲', ['甲']),
      decisionBlock('2026-12-04', '决策乙', ['乙']),
      decisionBlock('2026-12-03', '决策丙', ['丙']),
    ].join('\n'));
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.recentDecisionItems': 1 }));
    const r1 = kom(['recall'], s);
    assert('261 recentDecisionItems 项目覆盖生效（1 条 + 计数）',
      decLines(r1.out).length === 1 && r1.out.includes('决策甲') && r1.out.includes('# 决策共 3 条（显示最近 1 条'), r1.out);
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.recentDecisionItems': 0 }));
    const r0 = kom(['recall'], s);
    assert('261 recentDecisionItems=0 关闭注入（零 DECISION 行）',
      !r0.out.includes('DECISION ') && !r0.out.includes('# 决策共'), r0.out);
  }

  // A：DECISION 字节上限计入计数行（行 + 计数 ≤ 1KB）
  {
    const s = fresh();
    const title = '很长很长的决策标题用于撑爆一KB字节上限验证计数行也计入预算';
    const blocks = Array.from({ length: 20 }, (_, i) => decisionBlock(
      `2026-12-${String(20 - i).padStart(2, '0')}`, `${i + 1}号${title}`, [`别名${i + 1}`]));
    write(path.join(MEM(s), 'decisions.md'), ['# 决策记录（decisions）', '', ...blocks].join('\n'));
    write(path.join(MEM(s), 'config.json'), JSON.stringify({ 'recall.recentDecisionItems': 20, 'recall.recentDecisionKB': 1 }));
    const r = kom(['recall'], s);
    const rows = decLines(r.out);
    const hint = r.out.split(/\r?\n/).find(l => l.startsWith('# 决策共 ')) || '';
    const bytes = rows.reduce((n, l) => n + Buffer.byteLength(l, 'utf8') + 1, 0) + Buffer.byteLength(hint, 'utf8') + 1;
    assert('261 DECISION 字节上限计入计数行（行 + 计数 ≤ 1KB）',
      rows.length >= 1 && rows.length < 20 && hint.includes('显示最近') && bytes <= 1024,
      `${rows.length} 行 ${bytes}B\n${rows.join('\n')}\n${hint}`);
  }

  // B：kom tidy --dry-run 预演不写盘；tidy 刷新 INDEX「按问题找决策」
  {
    const s = fresh();
    const idxPath = path.join(MEM(s), 'INDEX.md');
    write(idxPath, [
      '# proj · 记忆索引', '',
      '## 一句话定位', '',
      '定位正文不动。', '',
      '## 记忆导航', '',
      '- [decisions.md](decisions.md) — 历史决策', '',
      '### 按问题找决策', '',
      '手写入口 5 条：kom search 旧入口（应被派生块替代）。', '',
      '## 排期', '',
      '- 排期正文不动。', '',
    ].join('\n'));
    write(path.join(MEM(s), 'decisions.md'), ['# 决策记录（decisions）', '',
      decisionBlock('2026-12-05', '最新决策标题戊', ['戊别名一', '戊别名二']),
      decisionBlock('2026-12-03', '第三新决策标题丙', ['丙别名']),
      decisionBlock('2026-12-02', '已被否的决策乙 [已废弃]', ['乙别名']),
    ].join('\n'));
    kom(['recall'], s);
    const before = read(idxPath);
    const dry = kom(['tidy', '--dry-run'], s);
    assert('261 tidy --dry-run 预演决策索引刷新',
      dry.code === 0 && dry.out.includes('决策索引刷新（预演）') && dry.out.includes('2 条活决策'), dry.out + dry.err);
    assert('261 tidy --dry-run 不写 INDEX', read(idxPath) === before, '');
    const t = kom(['tidy'], s);
    assert('261 tidy 输出决策索引刷新', t.code === 0 && t.out.includes('决策索引刷新') && t.out.includes('2 条活决策'), t.out + t.err);
    const after = read(idxPath) || '';
    assert('261 INDEX 含派生标记与活决策条数',
      after.includes('<!-- kom:decisions-index:start -->') && after.includes('<!-- kom:decisions-index:end -->')
        && after.includes('[decisions.md](decisions.md) 2 条活决策'), after);
    assert('261 INDEX 派生条目带标题 / 首别名检索 / 别名列表',
      after.includes('- 2026-12-05 · 最新决策标题戊 — `kom search 戊别名一`（别名：戊别名一、戊别名二）')
        && after.includes('- 2026-12-03 · 第三新决策标题丙 — `kom search 丙别名`（别名：丙别名）'), after);
    assert('261 INDEX 排除 [已废弃] 且手写旧入口被替代',
      !after.includes('已被否的决策乙') && !after.includes('手写入口 5 条'), after);
    assert('261 INDEX 其它分区原样保留',
      after.includes('定位正文不动。') && after.includes('排期正文不动。') && after.includes('- [decisions.md](decisions.md) — 历史决策'), after);
    // 幂等：再 tidy 不改 INDEX 字节、不再报刷新
    const t2 = kom(['tidy'], s);
    assert('261 再次 tidy 幂等（INDEX 字节不变、无刷新行）',
      read(idxPath) === after && !t2.out.includes('决策索引刷新'), t2.out);
    // 新增决策后再 tidy 自动出现
    write(path.join(MEM(s), 'decisions.md'), `${read(path.join(MEM(s), 'decisions.md'))}${decisionBlock('2026-12-06', '新增决策标题己', ['己别名'])}\n`);
    kom(['recall'], s);
    const t3 = kom(['tidy'], s);
    const after3 = read(idxPath) || '';
    assert('261 新增决策后 tidy 自动刷新进 INDEX',
      t3.code === 0 && after3.includes('- 2026-12-06 · 新增决策标题己 — `kom search 己别名`（别名：己别名）')
        && after3.includes('3 条活决策'), t3.out + t3.err + '\n' + after3);
  }

  // B：新项目（INDEX 模板无该分区）→ 追加到「## 记忆导航」末尾；无决策时不加空段
  {
    const s = fresh();
    const idxPath = path.join(MEM(s), 'INDEX.md');
    kom(['recall'], s);
    const t0 = kom(['tidy'], s);
    assert('261 无活决策且无该分区时不加空段',
      !(read(idxPath) || '').includes('按问题找决策') && !t0.out.includes('决策索引刷新'), t0.out);
    write(path.join(MEM(s), 'decisions.md'), ['# 决策记录（decisions）', '',
      decisionBlock('2026-12-05', '新项目第一条决策', ['新项目别名']),
    ].join('\n'));
    kom(['recall'], s);
    const t1 = kom(['tidy'], s);
    const after = read(idxPath) || '';
    assert('261 新项目 tidy 在记忆导航分区末尾挂出「按问题找决策」',
      t1.code === 0 && after.includes('### 按问题找决策')
        && after.includes('- 2026-12-05 · 新项目第一条决策 — `kom search 新项目别名`（别名：新项目别名）')
        && after.indexOf('### 按问题找决策') > after.indexOf('## 记忆导航'), after);
  }

  // 文档同步
  {
    const doc = (rel) => read(path.join(KOM_DIR_FOR_TEST, rel)) || '';
    assert('261 命令参考收录最近决策与索引派生',
      ['DECISION', 'recall.recentDecisionItems', 'recall.recentDecisionKB', '按问题找决策'].every(k => readCommandReference().includes(k)), '');
    assert('261 recall 协议收录 DECISION 与索引派生',
      ['DECISION', 'recall.recentDecisionItems', '按问题找决策'].every(k => doc('references/recall-protocol.md').includes(k)), '');
    assert('261 帮助文本收录最近决策参数', doc('scripts/lib/usage.mjs').includes('recall.recentDecisionItems'), '');
    assert('261 CHANGELOG 未发布段含卡 03',
      /## \[未发布\][\s\S]*recall\.recentDecisionItems/.test(doc('CHANGELOG.md')), '');
  }
}

export const groups = [{ n: 261, fn: G261 }];
